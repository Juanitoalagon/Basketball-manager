/**
 * Plantillas reales: crea los jugadores de un club a partir de filas
 * [dorsal, nombre, puesto, altura, país, edad, cupo, media, puesto 2?, estimados?, perfil?].
 *
 * Paquete incluido (v0.11): Liga Endesa (acb.com) y, fuera de la ACB, Primera FEB (feb.es), los clubes de EuroLeague y
 * EuroCup que existen en el juego y la NBA (basketball-reference.com). También se puede importar uno propio en JSON.
 *
 * Reales: nombre, club y lo que diga cada fuente (en la ACB, dorsal, puesto, altura, país, edad y cupo).
 * Estimados (marcados en la ficha): media, atributos, potencial, peso, envergadura y mano siempre; además, los campos
 * que marque la fila (h altura, n nacionalidad, a edad, p puesto). Las estadísticas reales de la temporada (perfil por
 * 36 minutos) solo dan forma a los atributos: más tiro de tres a quien lo mete, más rebote a quien rebotea, etc.
 * v0.11: la media del paquete ya está en la escala del juego (antes se restaban 2 puntos).
 */
import { tidyLight, uniqueNames } from './tidy';
import { assignLongevity } from './longevity';
import { assignTraits } from './personality';
import { REAL_YOUTH } from '../data/youth2026';
import { LIGAU, LIGAU_KNOWN, LIGAU_SOURCE } from '../data/ligau2026';
import { assignAcademies } from './academy';
import { nbaeFixups } from './nbaeurope';
import { addSkill, ATTRS, ATTR_KEYS, PROFILE, type AttrKey, type Attrs, type NewPlayer, type Pos, generatePlayer, makePotential, nudgeOverall, overall, overallFit } from './attributes';
import { cupoOf } from './names';
import { Rng, mixSeed } from './rng';
import { type Db, getSetting, setSetting } from './schema';
import { insertPlayer, freeNumber } from './season';
import { NCAA, ensureNcaaClubs, fundGLeague, repairGLeague } from './leagues';
import { applyImportV031 } from './import1219';
import { applyRostersV032 } from './import1219b';
import { applyFixesV043 } from './fixes043';
import { ensureCoaches } from './coaches';
import { addPlayersV041, fixNationalityV041 } from './fixes041';
import { applyImportV039 } from './import1226';
import { applyWorldScale, refit } from './worldscale';
import { addPlayersV037, keepRatingsV037 } from './fixes037';
import { addPlayersV038 } from './fixes038';
import { realDraft } from './draftinfo';
import { ACB_ROSTERS, ACB_ROW_SOURCES, ACB_SOURCE, NCAA_ES_OVR, NCAA_REAL_SOURCE, NCAA_REAL_V027, REAL_MOVES_V026, REAL_MOVES_V027, REAL_MOVES_V029, REAL_MOVES_V038, RATING_REVIEW_V030, FREE_AGENTS_V030, USER_TWEAKS, USER_TWEAKS_V016, USER_TWEAKS_V023, type RealProf, type RealRow } from '../data/acb2026';
import { askSalary, setBudgetAnchor } from './market';
import { freeAgencyRound } from './freeagency';
import { budgetRep } from './organization';
import { FREE_AGENTS, FREE_AGENTS_SOURCE, FREE_ROW_SOURCES, WORLD_ROSTERS, WORLD_SOURCE } from '../data/world2026';
/** Fuente propia de algunos jugadores (fichajes y agentes libres comprobados aparte). */
const ROW_SOURCES: Record<string, string> = { ...ACB_ROW_SOURCES, ...FREE_ROW_SOURCES };

export const REAL_OFFSET = 0;
export type RosterPack = { source: string; date: string; clubs: Record<string, RealRow[]>; sources?: Record<string, string>; free?: RealRow[]; freeSource?: string };
const NBA_SHORTS = new Set(['ATL', 'BOS', 'BKN', 'CHA', 'CHI', 'CLE', 'DAL', 'DEN', 'DET', 'GSW', 'HOU', 'IND', 'LAC', 'LAL', 'MEM', 'MIA', 'MKE', 'MIN', 'NOP', 'NYK', 'OKC', 'ORL', 'PHI', 'PHX', 'POR', 'SAC', 'SPU', 'TOR', 'UTA', 'WAS']);
const FEB_SHORTS = new Set(['GCA', 'GRA', 'EST', 'PAL', 'FUE', 'OVI', 'GBC', 'MEN', 'TIZ', 'OUR', 'ALI', 'CTB', 'ZAM', 'PMB', 'FIB', 'COT', 'C87', 'ALB']);
function sourceOf(short: string): string {
  if (ACB_ROSTERS[short]) return ACB_SOURCE.name;
  if (FEB_SHORTS.has(short)) return 'feb.es (plantillas oficiales de la Primera FEB)';
  if (NBA_SHORTS.has(short)) return 'basketball-reference.com (NBA)';
  return 'basketball-reference.com (EuroLeague y EuroCup)';
}
export const BUILTIN_PACK: RosterPack = {
  source: `${ACB_SOURCE.name}; ${WORLD_SOURCE.name}`,
  date: WORLD_SOURCE.date,
  clubs: { ...WORLD_ROSTERS, ...ACB_ROSTERS },
  sources: Object.fromEntries(Object.keys({ ...WORLD_ROSTERS, ...ACB_ROSTERS }).map((k) => [k, sourceOf(k)])),
  free: FREE_AGENTS,
  freeSource: FREE_AGENTS_SOURCE,
};

/** Segundo puesto por altura (si la fila no lo trae). */
export function pos2For(pos: Pos, h: number): Pos | null {
  if (pos === 'PG') return h >= 191 ? 'SG' : null;
  if (pos === 'SG') return h <= 190 ? 'PG' : h >= 198 ? 'SF' : null;
  if (pos === 'SF') return h <= 198 ? 'SG' : h >= 203 ? 'PF' : null;
  if (pos === 'PF') return h >= 208 ? 'C' : h <= 202 ? 'SF' : null;
  return h <= 208 ? 'PF' : null;
}
/** Cupo de licencia → cupo del juego: JFL nacional; EXT extracomunitario; vacío, el del país; el resto comunitario. */
export function licenseCupo(lic: string, country = ''): 'NAC' | 'COM' | 'EXT' {
  const l = (lic ?? '').toUpperCase();
  if (!l) return cupoOf(country);
  return l === 'JFL' || l === 'NAC' ? 'NAC' : l === 'EXT' ? 'EXT' : 'COM';
}
/**
 * v0.17: segundo pasaporte de jugadores fuera de la ACB (en la ACB manda la licencia de acb.com). Fuente: RealGM
 * (listado de jugadores de la Copa de Serbia, copia guardada consultada el 8-12-2026). Con un pasaporte comunitario o
 * de FIBA Europa cuentan como comunitarios.
 */
export const DUAL_PASSPORTS: Record<string, string> = {
  'Codi Miller-McIntyre': 'BG', 'Kyle Allman Jr.': 'ME', 'Duane Washington Jr.': 'DE', 'Dylan Osetkowski': 'DE',
};
export const DUAL_SOURCE = 'segundo pasaporte según RealGM (8-12-2026)';
export function dualNationality(name: string, nationality: string): string | null {
  const second = DUAL_PASSPORTS[name];
  if (!second || nationality.includes('+') || cupoOf(nationality) !== 'EXT' || cupoOf(second) === 'EXT') return null;
  return `${nationality}+COM`;
}
/** País + cupo: si el cupo real no es el que sale del país, se guarda pegado («CD+NAC»). */
export function nationalityWithCupo(country: string, lic: string): string {
  const c = licenseCupo(lic, country);
  return cupoOf(country) === c ? country : `${country}+${c}`;
}

/** Valida un paquete importado (JSON). Devuelve un mensaje de error o null. */
export function checkPack(p: unknown): string | null {
  const x = p as RosterPack;
  if (!x || typeof x !== 'object' || !x.clubs || typeof x.clubs !== 'object') return 'El fichero no tiene la forma esperada: { "source", "date", "clubs": { "RMA": [[dorsal, nombre, puesto, altura, país, edad, cupo, media], …] } }.';
  for (const [club, rows] of Object.entries(x.clubs)) {
    if (!Array.isArray(rows)) return `El club ${club} no tiene una lista de jugadores.`;
    for (const r of rows) {
      if (!Array.isArray(r) || r.length < 8) return `Un jugador de ${club} no tiene los 8 campos.`;
      if (!['PG', 'SG', 'SF', 'PF', 'C'].includes(String(r[2]))) return `Puesto no válido en ${club}: ${r[2]} (usa PG, SG, SF, PF o C).`;
      if (!(Number(r[7]) >= 30 && Number(r[7]) <= 99)) return `Media fuera de rango en ${club}: ${r[1]}.`;
    }
  }
  return null;
}

/** Valores típicos por 36 minutos de cada puesto: rebotes, asistencias, robos, tapones y puntos. */
const EXPECT: Record<Pos, { r: number; a: number; s: number; b: number; p: number }> = {
  PG: { r: 4.5, a: 6, s: 1.3, b: 0.2, p: 16 },
  SG: { r: 5, a: 3.5, s: 1.2, b: 0.3, p: 17 },
  SF: { r: 6.5, a: 2.5, s: 1.1, b: 0.5, p: 16 },
  PF: { r: 8, a: 2, s: 0.9, b: 0.8, p: 15 },
  C: { r: 10, a: 1.8, s: 0.8, b: 1.4, p: 15 },
};
const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));
/** Da forma a los atributos con el perfil real (sin tocar la media, que se reajusta después). */
export function applyProfile(a: Attrs, pos: Pos, pr: RealProf): void {
  const e = EXPECT[pos];
  const w = clamp(pr.w, 0, 1);
  const bump = (keys: (keyof Attrs)[], d: number) => { for (const k of keys) a[k] = addSkill(a[k], d * w); };
  if (pr.t3 === null || pr.t3 === undefined) bump(['sht3'], -10);
  else bump(['sht3'], clamp((pr.t3 - 0.34) * 110, -12, 12));
  if (pr.ft !== null && pr.ft !== undefined) bump(['ft'], clamp((pr.ft - 0.75) * 80, -14, 12));
  bump(['dreb', 'oreb'], clamp((pr.r - e.r) * 2.2, -12, 12));
  bump(['pas', 'vis'], clamp((pr.a - e.a) * 2.5, -12, 12));
  bump(['stl', 'ant'], clamp((pr.s - e.s) * 7, -10, 10));
  bump(['blk', 'intim'], clamp((pr.b - e.b) * 7, -10, 12));
  bump(['cre', 'drive'], clamp((pr.p - e.p) * 0.6, -8, 8));
}

/**
 * Ajuste fino: deja la media del jugador exactamente en la del paquete moviendo los atributos que no se han fijado.
 * Pasos amortiguados (la media no es lineal cerca de 99) y nos quedamos con el intento más cercano.
 */
export function fitAttrs(attrs: Attrs, pos1: Pos, height: number, target: number, keep: Set<string>): Attrs {
  const a0 = { ...attrs };
  let best = { ...a0 };
  let bestErr = Infinity;
  for (let it = 0; it < 16; it++) {
    const d = target - overallFit(a0, pos1, height);
    if (Math.abs(d) < bestErr) { bestErr = Math.abs(d); best = { ...a0 }; }
    if (!d) break;
    const step = Math.sign(d) * Math.max(1, Math.round(Math.abs(d) * 0.6));
    // Cerca del objetivo se mueven solo algunos atributos para no pasarse.
    const fine = Math.abs(d) <= 2;
    ATTRS.forEach((a, i) => {
      if (a.group === 'men' || keep.has(a.key) || (fine && i % 3 !== it % 3)) return;
      a0[a.key] = Math.max(1, Math.min(99, a0[a.key] + step));
    });
  }
  return best;
}

/** Un atributo ajustado por el usuario: media + v (y al menos 3 más, o 3 menos, que antes). */
const tweakAttr = (cur: number, target: number, v: number) =>
  Math.max(1, Math.min(99, v >= 0 ? Math.max(cur + 3, target + v) : Math.min(cur - 3, target + v)));

const EST_LABEL: Record<string, string> = { h: 'altura', n: 'nacionalidad', a: 'edad', p: 'puesto' };
/** Crea la plantilla real de un club. Devuelve cuántos jugadores ha creado. */
export function insertRealRoster(db: Db, rng: Rng, clubId: number | null, rows: RealRow[], season: number, used: Set<string>, source: string): number {
  const nums = new Set<number>();
  for (const [num, name, pos, height, country, age, lic, ovr0, pos2, est, prof] of rows) {
    const target = Math.max(35, Math.min(97, ovr0 + REAL_OFFSET));
    const nat0 = nationalityWithCupo(country, lic);
    const np: NewPlayer = generatePlayer(rng, { pos, quality: target, age, season, nationality: (!lic && dualNationality(name, nat0)) || nat0, name });
    np.heightCm = height || np.heightCm;
    np.pos2 = pos2 === undefined ? pos2For(pos, np.heightCm) : pos2;
    if (prof) applyProfile(np.attrs, pos, prof);
    // v0.17: sin estadísticas reales, el pase y la visión no se dejan tanto al azar (la mitad de la desviación): así
    // no salen interiores muy pasadores sin que lo diga ningún dato.
    else for (const k of ['pas', 'vis'] as const) { const base = target + (PROFILE[pos][k] ?? 0); np.attrs[k] = Math.max(1, Math.min(99, Math.round(base + (np.attrs[k] - base) * 0.5))); }
    // 'd': buen defensor exterior (criterio indicado a mano). Sube la defensa; el ajuste fino mantiene la media.
    const keep = new Set<string>();
    if ((est ?? '').includes('d')) {
      for (const [k, v] of [['perd', 16], ['pnr', 13], ['ant', 10], ['hlpd', 10], ['stl', 6]] as const) {
        np.attrs[k] = Math.min(99, Math.max(np.attrs[k] + 6, target + v));
        keep.add(k);
      }
    }
    np.attrs = fitAttrs(np.attrs, np.pos1, np.heightCm, target, keep);
    // v0.15: perfil indicado por el usuario (más creación, más pase, más defensa, más tiro…). Se aplica después del
    // ajuste: su media sube o baja con esos cambios (el usuario dice que es mejor o peor en eso que lo que da la media).
    for (const [k, v] of Object.entries(USER_TWEAKS[name]?.attrs ?? {})) np.attrs[k as AttrKey] = tweakAttr(np.attrs[k as AttrKey], target, v);
    np.ovr = overall(np.attrs, np.pos1, np.heightCm);
    Object.assign(np, makePotential(rng, np.ovr, age));
    // Jugadores reales: sin «joyas» al azar; el margen de crecimiento depende solo de la edad.
    const cap = np.ovr + (age <= 19 ? 14 : age <= 21 ? 10 : age <= 23 ? 5 : age <= 26 ? 2 : 0);
    np.potential = Math.min(np.potential, cap);
    np.potentialEst = Math.min(np.potentialEst, cap + 2);
    if (POTENTIAL_OVERRIDE[name]) { np.potential = Math.max(np.potential, POTENTIAL_OVERRIDE[name]!); np.potentialEst = Math.max(np.potentialEst, POTENTIAL_OVERRIDE[name]!); }
    used.add(name);
    const number = num > 0 && !nums.has(num) ? (nums.add(num), num) : freeNumber(rng, nums);
    const pid = insertPlayer(db, np, clubId, number, season);
    const extra = [...(est ?? '')].map((c) => EST_LABEL[c]).filter((x): x is string => !!x);
    if (!(num > 0)) extra.push('dorsal');
    // v0.31: envergadura desconocida → la media para su altura (×1,03), no un sorteo que pueda dejar a un pívot de 2,20
    // con brazos de 2,12. Si se conoce, la pone luego la tabla de datos reales.
    db.exec("UPDATE player SET origin = 'real', ext_ids = ?, estimated = ?, wingspan_cm = ? WHERE id = ?", [
      JSON.stringify({ fuente: `${ROW_SOURCES[name] ?? source}${!lic && DUAL_PASSPORTS[name] ? `; ${DUAL_SOURCE}` : ''}`, cupo: lic || licenseCupo('', country), stats: prof ? 1 : 0 }),
      JSON.stringify(['media', 'atributos', 'potencial', 'peso', 'envergadura', 'mano', ...extra]),
      Math.round(np.heightCm * 1.03),
      pid,
    ]);
    if ((est ?? '').includes('i')) db.exec('UPDATE player SET injury_games = 18 WHERE id = ?', [pid]);
  }
  return rows.length;
}

/**
 * Tras crear el mundo: sustituye las plantillas inventadas de los clubes extranjeros (y de la NBA) que trae el paquete.
 * Si una plantilla real se queda corta, se completa con jóvenes inventados del país del club hasta 12.
 */
export function applyPackAbroad(db: Db, rng: Rng, pack: RosterPack, season: number, used: Set<string>, topUp: (clubId: number, n: number) => void): number {
  let n = 0;
  for (const c of db.rows<{ id: number; short: string; country: string }>("SELECT id, short, country FROM club WHERE country <> 'ES'")) {
    // v0.18: un club europeo con el mismo nombre corto que uno de la NBA (el FC Porto y los Portland) no se queda su plantilla.
    if (NBA_SHORTS.has(c.short) && c.country !== 'US') continue;
    const rows = pack.clubs[c.short];
    if (!rows || rows.length < 6) continue;
    db.exec('DELETE FROM player_attributes WHERE player_id IN (SELECT id FROM player WHERE club_id = ?)', [c.id]);
    db.exec('DELETE FROM player WHERE club_id = ?', [c.id]);
    n += insertRealRoster(db, rng, c.id, rows, season, used, pack.sources?.[c.short] ?? pack.source);
    if (rows.length < 12) topUp(c.id, 12 - rows.length);
  }
  // Agentes libres reales (sin club).
  if (pack.free?.length) {
    const fresh = pack.free.filter((r) => !used.has(r[1]));
    n += insertRealRoster(db, rng, null, fresh, season, used, pack.freeSource ?? pack.source);
  }
  return n;
}

/** Exporta las plantillas actuales con jugadores reales (y las de los clubes españoles) en el mismo formato. */
export function exportPack(db: Db): RosterPack {
  const season = db.rows<{ s: number }>('SELECT game_season AS s FROM universe')[0]?.s ?? 2026;
  const clubs: Record<string, RealRow[]> = {};
  for (const c of db.rows<{ id: number; short: string }>("SELECT id, short FROM club WHERE country = 'ES' OR id IN (SELECT DISTINCT club_id FROM player WHERE origin = 'real' AND club_id IS NOT NULL) ORDER BY id")) {
    clubs[c.short] = db.rows<{ number: number | null; name: string; pos1: Pos; pos2: Pos | null; height_cm: number; nationality: string; birth_year: number; ovr: number }>(
      'SELECT p.number, p.name, p.pos1, p.pos2, p.height_cm, p.nationality, p.birth_year, a.ovr FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ? WHERE p.club_id = ? AND p.retired = 0 ORDER BY a.ovr DESC',
      [season, c.id],
    ).map((p) => {
      const [country, forced] = p.nationality.split('+');
      const cupo = forced ?? cupoOf(country!);
      return [p.number ?? 0, p.name, p.pos1, p.height_cm, country!, season - p.birth_year, cupo === 'NAC' ? 'JFL' : cupo === 'EXT' ? 'EXT' : 'EUR', p.ovr - REAL_OFFSET, p.pos2];
    });
  }
  return { source: 'Exportado de Basketball Manager', date: new Date().toISOString().slice(0, 10), clubs };
}
void Rng;

/**
 * v0.14: correcciones de datos reales para partidas ya empezadas en 2026-27 con el mundo real (una sola vez):
 * añade los agentes libres reales nuevos que falten (los gemelos Díaz Graham) y pone la nacionalidad española,
 * con su fuente, a Aday Mara y Baba Miller (estaba estimada).
 */
/**
 * v0.21: perlas reales de las canteras (ver data/youth2026.ts). Se añaden una vez, como juveniles de su club, si la
 * partida tiene las plantillas reales y aún no ha pasado la temporada 2027-28.
 */
export function addRealYouth(db: Db): void {
  if (getSetting(db, 'datafix.v021youth')) return;
  const u = db.rows<{ s: number; seed: number }>('SELECT game_season AS s, seed FROM universe')[0];
  if (!u) return;
  setSetting(db, 'datafix.v021youth', '1');
  if (u.s > 2027 || !db.rows("SELECT 1 FROM player WHERE origin = 'real' LIMIT 1").length) return;
  const rng = new Rng(mixSeed(u.seed, 21021));
  for (const [name, short, pos, by, h, nat, since, src] of REAL_YOUTH) {
    if (db.rows('SELECT 1 FROM player WHERE name = ?', [name]).length) continue;
    const club = db.rows<{ id: number; academy: number }>("SELECT id, academy FROM club WHERE short = ? AND country = 'ES'", [short])[0];
    if (!club) continue;
    const age = u.s - by;
    // Perlas: nivel algo por encima de su edad y potencial alto (estimado).
    const np = generatePlayer(rng, { pos, quality: 36 + 3.2 * (age - 15) + 6, age, season: u.s, nationality: nat, name });
    if (h > 0) np.heightCm = h;
    np.birthYear = by;
    np.ovr = overall(np.attrs, pos, np.heightCm);
    np.potential = Math.min(92, Math.max(np.ovr + 12, 78 + rng.int(0, 8)));
    np.potentialEst = np.potential + rng.int(-3, 3);
    const pid = insertPlayer(db, np, null, null, u.s);
    db.exec("UPDATE player SET youth = ?, youth_since = ?, origin = 'real', ext_ids = ?, estimated = ? WHERE id = ?", [
      club.id, since, JSON.stringify({ fuente: src, cupo: cupoOf(nat), stats: 0 }), JSON.stringify(['media', 'atributos', 'potencial', 'peso', 'envergadura', 'mano', ...(h > 0 ? [] : ['altura']), 'dorsal']), pid,
    ]);
  }
}

const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
/** Puesto estimado por sus números (si la fuente no lo da). */
function posFromStats(reb: number, ast: number, blk: number): Pos {
  if (blk >= 1.2 || reb >= 7.5) return 'C';
  if (reb >= 5.5) return 'PF';
  if (ast >= 4.5) return 'PG';
  if (ast >= 2.8) return 'SG';
  return 'SF';
}
/**
 * v0.22: los jugadores de la Liga U (ver data/ligau2026.ts) como juveniles de su club. Los que ya están en el juego
 * (por ejemplo Matija Lukic, Pau Torrens o Pablo Mera) no se duplican. Media ≈ 44 + 0,55 × valoración en la Liga U;
 * potencial = media + 2,5 por año por debajo de 21 (mínimo 6) + 0,25 × valoración, como mucho 90. Los atributos siguen
 * sus números (triples, rebotes, asistencias, robos y tapones). Todo lo que no da la fuente queda marcado como estimado.
 */
export function addLigaU(db: Db): void {
  if (getSetting(db, 'datafix.v022ligau')) return;
  const u = db.rows<{ s: number; seed: number }>('SELECT game_season AS s, seed FROM universe')[0];
  if (!u) return;
  setSetting(db, 'datafix.v022ligau', '1');
  if (u.s > 2027 || !db.rows("SELECT 1 FROM player WHERE origin = 'real' LIMIT 1").length) return;
  const have = new Set(db.rows<{ name: string }>("SELECT name FROM player WHERE origin = 'real'").map((r) => norm(r.name)));
  const rng = new Rng(mixSeed(u.seed, 22022));
  for (const [name, short, gp, pts, reb, ast, stl, blk, tov, val, t3] of LIGAU) {
    const t = norm(name).split(/\s+/);
    if (have.has(norm(name)) || have.has(`${t[0]} ${t[1]}`) || have.has(`${t[0]} ${t[t.length - 1]}`)) continue;
    const club = db.rows<{ id: number }>("SELECT id FROM club WHERE short = ? AND country = 'ES'", [short])[0];
    if (!club) continue;
    const k = LIGAU_KNOWN[name];
    const by = k?.by ?? u.s - 18;
    const age = u.s - by;
    const pos = k?.pos ?? posFromStats(reb, ast, blk);
    // Nacionalidad estimada (sin fuente): dos apellidos al estilo español → España; si no, comunitario genérico.
    const nat = k?.nat ?? (t.length >= 3 && !t.some((w) => /(ou|kh|dj|kp|gb|yi|sz|ws)/.test(w)) ? 'ES' : 'UE');
    const ovr0 = Math.round(44 + 0.55 * val);
    const np = generatePlayer(rng, { pos, quality: ovr0, age, season: u.s, nationality: nat, name });
    if (k?.h) np.heightCm = k.h;
    np.birthYear = by;
    const a = np.attrs;
    const bump = (key: AttrKey, d: number) => { a[key] = Math.max(1, Math.min(99, Math.round(a[key] + d))); };
    if (t3 > 0) bump('sht3', Math.max(-8, Math.min(8, (t3 - 32) * 0.4)));
    bump('pas', (ast - 2) * 2); bump('vis', (ast - 2) * 1.5);
    bump('dreb', (reb - 4) * 1.5); bump('oreb', (reb - 4) * 1);
    bump('stl', (stl - 1) * 4); bump('blk', (blk - 0.4) * 5); bump('hdl', -(tov - 2) * 1.5);
    // La media sigue a su rendimiento: se ajustan todos los atributos (salvo la experiencia) hasta acercarla al objetivo.
    for (let it = 0; it < 4; it++) {
      const d = ovr0 - overall(a, pos, np.heightCm);
      if (Math.abs(d) < 0.5) break;
      for (const key of ATTR_KEYS) if (key !== 'exp') a[key] = Math.max(1, Math.min(99, Math.round(a[key] + d)));
    }
    np.ovr = overall(a, pos, np.heightCm);
    np.potential = Math.min(90, Math.round(np.ovr + Math.max(6, (21 - age) * 2.5) + 0.25 * val));
    np.potentialEst = Math.max(np.ovr, np.potential + rng.int(-3, 3));
    const pid = insertPlayer(db, np, null, null, u.s);
    const est = ['media', 'atributos', 'potencial', 'peso', 'envergadura', 'mano', 'dorsal', ...(k?.by ? [] : ['edad']), ...(k?.pos ? [] : ['puesto']), ...(k?.h ? [] : ['altura']), ...(k?.nat ? [] : ['nacionalidad'])];
    const line = `${gp} partidos: ${pts} pts, ${reb} reb, ${ast} ast, ${val} de valoración`;
    db.exec("UPDATE player SET youth = ?, youth_since = ?, origin = 'real', ext_ids = ?, estimated = ? WHERE id = ?", [
      club.id, u.s - 2, JSON.stringify({ fuente: `${LIGAU_SOURCE}: ${line}${k ? `; ${k.src}` : ''}`, cupo: cupoOf(nat), stats: 0 }), JSON.stringify(est), pid,
    ]);
    have.add(norm(name));
  }
}

export function applyDataFixes(db: Db): void {
  applyDataFixesV034(db);
  applyImportV039(db); // v0.39: plantillas, fichajes y medias a 26-12-2026 (antes de la escala: en una partida nueva la usa)
  applyWorldScale(db); // v0.35: escala mundial de atributos, con todos ya en la partida
  addSimmons(db);
  keepRatingsV037(db); // v0.37: medias fijas por puesto
  addPlayersV037(db); // v0.37: Porziņģis, libre, y Rioux, a la universidad
  addPlayersV038(db); // v0.38: James Nnaji, libre
  fixNationalityV041(db); // v0.41: españoles y demás universitarios de fuera, con su nacionalidad en cualquier temporada
  addPlayersV041(db); // v0.41: Diagne, Shannon Evans, Weidemann y Brimah
  applyFixesV043(db); // v0.43: Homesley, Zhao, Lima y Pablo Aguilar
  realDraft(db); // v0.38: puesto real en el draft
  ensureCoaches(db); // v0.43: un entrenador por club
  repairGLeague(db); // v0.43: la G League, en su sitio del calendario
}
/**
 * v0.35: Ben Simmons, agente libre en cualquier temporada y sano (decisión del usuario). En la realidad firmó un año con
 * Sacramento en septiembre de 2026 y está de baja todo el curso por el tendón de Aquiles.
 * No tiene estadísticas de 2026-27: sus atributos son una estimación del juego a partir de cómo juega (pase, bote, defensa,
 * rebote y físico; casi sin tiro). La altura de 2,08 como base es la real.
 */
export function addSimmons(db: Db): void {
  if (getSetting(db, 'datafix.v035simmons')) return;
  const u = db.rows<{ s: number }>('SELECT game_season AS s FROM universe')[0];
  if (!u) return;
  setSetting(db, 'datafix.v035simmons', '1');
  const name = 'Ben Simmons';
  if (!db.rows("SELECT 1 FROM player WHERE origin = 'real' LIMIT 1").length || db.rows('SELECT 1 FROM player WHERE name = ?', [name]).length) return;
  const later = Math.max(0, u.s - 2026);
  const target = 71 - later;
  insertRealRoster(db, new Rng(0x2508), null, [[25, name, 'PG', 208, 'AU', 30 + later, '', target, 'PF', '', null]], u.s, new Set(), SIMMONS_SOURCE);
  const id = db.rows<{ id: number }>('SELECT id FROM player WHERE name = ?', [name])[0]!.id;
  const row = db.rows<Record<string, number>>('SELECT * FROM player_attributes WHERE player_id = ? AND season = ?', [id, u.s])[0]!;
  const base = { ...(Object.fromEntries(ATTR_KEYS.map((k) => [k, row[k]!])) as Attrs), ...SIMMONS };
  const a = refit(base, 'PG', 208, target, new Set(['sht3', 'ft', 'sht2']));
  const o = overall(a, 'PG', 208);
  db.exec(`UPDATE player_attributes SET ${ATTR_KEYS.map((k) => `${k} = ?`).join(', ')}, ovr = ? WHERE player_id = ? AND season = ?`, [...ATTR_KEYS.map((k) => a[k]), o, id, u.s]);
  db.exec("UPDATE player SET hand = 'L', weight_kg = 108, potential = ?, potential_est = ? WHERE id = ?", [o, o, id]);
}
const SIMMONS_SOURCE = 'ESPN, Wikipedia y CBS Sports (12-2026): 2,08 m, 108 kg, nacido el 20-7-1996. En la realidad está en Sacramento, de baja toda la 2026-27 (tendón de Aquiles); en el juego sale libre y sano';
const SIMMONS: Partial<Attrs> = {
  drive: 74, fin: 76, sht2: 45, sht3: 20, ft: 40, hdl: 80, vis: 84, pas: 84, cre: 56, post: 64, offb: 56, oreb: 64, perd: 80, intd: 72, hlpd: 78, ant: 76, stl: 78, blk: 62,
  dreb: 74, pnr: 74, intim: 68, str: 78, spd: 72, agi: 70, jmp: 68, sta: 58, exp: 78, iq: 72, lead: 54, cons: 52, clutch: 44, disc: 60,
};
function applyDataFixesV034(db: Db): void {
  applyUserTweaks(db);
  nbaeFixups(db);
  recomputeOvrV018(db);
  // v0.19: la altura deja de inflar la media fuera de su puesto (de nuevo, una vez).
  recomputeOvrV018(db, 'datafix.v019ovr');
  const uu = db.rows<{ s: number }>('SELECT game_season AS s FROM universe')[0];
  if (uu) assignLongevity(db, uu.s);
  // v0.20: personalidad y nivel de las canteras en las partidas que aún no los tienen.
  assignTraits(db);
  assignAcademies(db);
  addRealYouth(db);
  addLigaU(db);
  if (getSetting(db, 'datafix.v014')) return;
  const u = db.rows<{ s: number; seed: number }>('SELECT game_season AS s, seed FROM universe')[0];
  if (!u) return;
  setSetting(db, 'datafix.v014', '1');
  if (u.s !== 2026 || !db.rows("SELECT 1 FROM player WHERE origin = 'real' AND name = 'Vincent Poirier'").length) return;
  const used = new Set(db.rows<{ name: string }>('SELECT name FROM player').map((p) => p.name));
  const fresh = FREE_AGENTS.filter((r) => !used.has(r[1]) && FREE_ROW_SOURCES[r[1]]);
  if (fresh.length) insertRealRoster(db, new Rng(u.seed ^ 0x140), null, fresh, u.s, used, FREE_AGENTS_SOURCE);
  for (const name of ['Aday Mara', 'Baba Miller']) {
    const p = db.rows<{ id: number; nationality: string; ext_ids: string | null; estimated: string | null }>("SELECT id, nationality, ext_ids, estimated FROM player WHERE name = ? AND origin = 'real'", [name])[0];
    if (!p || p.nationality === 'ES') continue;
    const ext = p.ext_ids ? (JSON.parse(p.ext_ids) as Record<string, unknown>) : {};
    const est = p.estimated ? (JSON.parse(p.estimated) as string[]).filter((x) => x !== 'nacionalidad') : [];
    db.exec('UPDATE player SET nationality = ?, ext_ids = ?, estimated = ? WHERE id = ?', ['ES', JSON.stringify({ ...ext, fuente: ROW_SOURCES[name] }), JSON.stringify(est), p.id]);
  }
}


/** v0.18: potencial indicado por el usuario (Alocén: muchas lesiones, pero sigue siendo un buen base). */
export const POTENTIAL_OVERRIDE: Record<string, number> = { 'Carlos Alocén': 66 };

/**
 * v0.18: medias con la fórmula nueva en partidas ya empezadas (la media de cada puesto sale solo de los atributos).
 * Si a alguien le sube la media, su potencial sube lo mismo, para que no se quede sin margen por el cambio de fórmula.
 */
export function recomputeOvrV018(db: Db, key = 'datafix.v018ovr'): void {
  if (getSetting(db, key)) return;
  setSetting(db, key, '1');
  const u = db.rows<{ s: number }>('SELECT game_season AS s FROM universe')[0];
  if (!u) return;
  const rows = db.rows<Record<string, number | string>>(
    'SELECT p.id, p.pos1, p.height_cm, p.potential, p.potential_est, a.* FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ? WHERE p.retired = 0',
    [u.s],
  );
  for (const r of rows) {
    const attrs = Object.fromEntries(ATTR_KEYS.map((k) => [k, Number(r[k])])) as Attrs;
    const nv = overall(attrs, r.pos1 as Pos, Number(r.height_cm));
    const d = nv - Number(r.ovr);
    if (!d) continue;
    db.exec('UPDATE player_attributes SET ovr = ? WHERE player_id = ? AND season = ?', [nv, Number(r.id), u.s]);
    if (d > 0) db.exec('UPDATE player SET potential = MIN(99, potential + ?), potential_est = MIN(99, potential_est + ?) WHERE id = ?', [d, d, Number(r.id)]);
  }
}

/**
 * v0.15: en partidas ya empezadas con jugadores reales, aplica una vez los ajustes de puesto y perfil que indicó el
 * usuario (USER_TWEAKS): cambia esos atributos (su media se recalcula) y lo apunta en su ficha.
 */
/** v0.31: envergaduras reales conocidas (con fuente). */
export const WINGSPANS_V031: [string, number, string][] = [
  ['Edy Tavares', 236, 'Wikipedia y Olympics.com: 2,21 m de altura y 2,36 m de envergadura'],
  ['Victor Wembanyama', 244, 'ESPN (vía Sports Illustrated): 8 pies de envergadura'],
];
/**
 * v0.31: las envergaduras sin fuente de los jugadores reales eran un sorteo (altura × 1,03 ± 2,5 %), y a algunos les
 * tocaba muy poca (Tavares, 2,12 con 2,20 de altura). Ahora: la media para su altura, salvo las conocidas.
 */
export function fixWingspansV031(db: Db): void {
  if (getSetting(db, 'datafix.v031wing')) return;
  db.exec("UPDATE player SET wingspan_cm = CAST(ROUND(height_cm * 1.03) AS INTEGER) WHERE origin = 'real' AND estimated LIKE '%\"envergadura\"%'");
  for (const [name, w, src] of WINGSPANS_V031) {
    for (const p of db.rows<{ id: number; ext_ids: string | null; estimated: string | null }>("SELECT id, ext_ids, estimated FROM player WHERE name = ? AND origin = 'real'", [name])) {
      const ext = p.ext_ids ? (JSON.parse(p.ext_ids) as Record<string, unknown>) : {};
      ext.fuente = `${ext.fuente ?? ''}; envergadura: ${src}`.replace(/^; /, '');
      const est = (p.estimated ? (JSON.parse(p.estimated) as string[]) : []).filter((x) => x !== 'envergadura');
      db.exec('UPDATE player SET wingspan_cm = ?, ext_ids = ?, estimated = ? WHERE id = ?', [w, JSON.stringify(ext), JSON.stringify(est), p.id]);
    }
  }
  setSetting(db, 'datafix.v031wing', '1');
}

/** v0.34: arreglos de datos de la auditoría (una vez por partida). */
export function fixDataV034(db: Db, season: number): void {
  tidyLight(db, season);
  uniqueNames(db, season);
  // Dubai, Hapoel Tel Aviv y otros sin liga en el juego: su presupuesto no se ajustó al darles su plantilla real y
  // acumulaban deudas de más de 20 M€.
  for (const c of db.rows<{ id: number; budget: number; pay: number }>(
    'SELECT c.id, c.budget, (SELECT COALESCE(SUM(salary), 0) FROM contract k WHERE k.club_id = c.id) AS pay FROM club c WHERE c.competition_id IS NULL AND c.budget > 0')) {
    if (c.pay <= c.budget * 1.1) {
      db.exec('UPDATE club SET cash = 0 WHERE id = ? AND cash < 0', [c.id]);
      continue;
    }
    const b = Math.round((c.pay * 1.08) / 50_000) * 50_000;
    db.exec('UPDATE club SET budget = ?, cash = MAX(cash, ?) WHERE id = ?', [b, Math.round(b * 0.1), c.id]);
    setBudgetAnchor(db, c.id, b);
  }
  db.exec('UPDATE club SET cash = 0 WHERE cash < 0 AND competition_id = 15 AND id IS NOT (SELECT user_club_id FROM universe)');
}
export function fixMarketV033(db: Db): string[] {
  const u = db.rows<{ s: number; seed: number; c: number | null; d: number }>('SELECT game_season AS s, seed, user_club_id AS c, game_day AS d FROM universe')[0];
  if (!u) return [];
  db.exec('UPDATE contract SET until = ? WHERE until > ?', [u.s + 4, u.s + 4]);
  // Partida recién creada: no hay nada más que arreglar.
  if (u.s === 2026 && u.d === 0) return [];
  for (const c of db.rows<{ id: number; reputation: number; budget: number; comp: number | null }>('SELECT id, reputation, budget, competition_id AS comp FROM club')) {
    const gap = budgetRep(c.budget, c.comp) - c.reputation;
    if (gap > 4) db.exec('UPDATE club SET reputation = ? WHERE id = ?', [Math.round(c.reputation + gap * 0.5), c.id]);
  }
  return freeAgencyRound(db, u.s, u.c, new Rng(u.seed ^ 0x330), { max: 60, minOvr: 78 });
}

export function applyUserTweaks(db: Db): void {
  const u = db.rows<{ s: number }>('SELECT game_season AS s FROM universe')[0];
  if (!u) return;
  const tweak = (name: string, attrsTw: Record<string, number>, pos: { pos1?: Pos; pos2?: Pos | null }, skipIf: string) => {
    const p = db.rows<Record<string, unknown>>(
      "SELECT p.id, p.pos1, p.pos2, p.height_cm, p.ext_ids, a.* FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ? WHERE p.name = ? AND p.origin = 'real' AND p.retired = 0",
      [u.s, name],
    )[0];
    if (!p) return;
    const ext = p.ext_ids ? (JSON.parse(String(p.ext_ids)) as Record<string, unknown>) : {};
    // Creado ya con estos ajustes (partida nueva): no se aplican dos veces.
    if (String(ext.fuente ?? '').includes(skipIf)) return;
    const attrs = Object.fromEntries(ATTR_KEYS.map((k) => [k, Number(p[k])])) as Attrs;
    const target = Number(p.ovr);
    const pos1 = (pos.pos1 ?? p.pos1) as Pos;
    const pos2 = pos.pos2 === undefined ? ((p.pos2 as Pos | null) ?? null) : pos.pos2;
    for (const [k, v] of Object.entries(attrsTw)) attrs[k as AttrKey] = tweakAttr(attrs[k as AttrKey], target, v);
    db.exec(`UPDATE player_attributes SET ${ATTR_KEYS.map((k) => `${k} = ?`).join(', ')}, ovr = ? WHERE player_id = ? AND season = ?`,
      [...ATTR_KEYS.map((k) => attrs[k]), overall(attrs, pos1, Number(p.height_cm)), Number(p.id), u.s]);
    db.exec('UPDATE player SET pos1 = ?, pos2 = ?, ext_ids = ? WHERE id = ?', [pos1, pos2, JSON.stringify({ ...ext, fuente: ROW_SOURCES[name] ?? ext.fuente }), Number(p.id)]);
  };
  if (!getSetting(db, 'datafix.v015')) {
    setSetting(db, 'datafix.v015', '1');
    for (const [name, tw] of Object.entries(USER_TWEAKS)) {
      // Todos los ajustes (también los de la 0.16): su ficha queda con la fuente nueva y abajo ya no se repiten.
      tweak(name, tw.attrs ?? {}, { pos1: tw.pos1, pos2: tw.pos2 }, 'criterio del usuario');
    }
  }
  // v0.17: segundos pasaportes (comunitarios) en partidas ya empezadas.
  if (!getSetting(db, 'datafix.v017')) {
    setSetting(db, 'datafix.v017', '1');
    for (const name of Object.keys(DUAL_PASSPORTS)) {
      const p = db.rows<{ id: number; nationality: string; ext_ids: string | null }>("SELECT id, nationality, ext_ids FROM player WHERE name = ? AND origin = 'real'", [name])[0];
      const nn = p ? dualNationality(name, p.nationality) : null;
      if (!p || !nn) continue;
      const ext = p.ext_ids ? (JSON.parse(p.ext_ids) as Record<string, unknown>) : {};
      db.exec('UPDATE player SET nationality = ?, ext_ids = ? WHERE id = ?', [nn, JSON.stringify({ ...ext, fuente: `${String(ext.fuente ?? '')}; ${DUAL_SOURCE}` }), p.id]);
    }
  }
  // v0.17: cambios de plantilla reales de noviembre y diciembre de 2026 en partidas de esa temporada (solo si el
  // jugador sigue en el club de origen; si la partida ya lo ha movido, manda la partida).
  if (!getSetting(db, 'datafix.v017roster')) {
    setSetting(db, 'datafix.v017roster', '1');
    if (u.s === 2026) {
      const moves: [string, string, string, number][] = [['Melvin Ejim', 'ILE', 'ZAR', 2026], ['Zach Perrin', 'ILE', 'BAS', 2029]];
      for (const [name, from, to, until] of moves) {
        const p = db.rows<{ id: number; club_id: number | null; ext_ids: string | null }>("SELECT id, club_id, ext_ids FROM player WHERE name = ? AND origin = 'real' AND retired = 0", [name])[0];
        const cf = db.rows<{ id: number }>("SELECT id FROM club WHERE short = ? AND country = 'ES'", [from])[0];
        const ct = db.rows<{ id: number; name: string }>("SELECT id, name FROM club WHERE short = ? AND country = 'ES'", [to])[0];
        if (!p || !cf || !ct || p.club_id !== cf.id) continue;
        if (db.rows('SELECT 1 FROM loan WHERE player_id = ?', [p.id]).length) continue;
        const ext = p.ext_ids ? (JSON.parse(p.ext_ids) as Record<string, unknown>) : {};
        db.exec('UPDATE player SET club_id = ?, number = NULL, ext_ids = ? WHERE id = ?', [ct.id, JSON.stringify({ ...ext, fuente: ROW_SOURCES[name] ?? ext.fuente }), p.id]);
        db.exec('UPDATE contract SET club_id = ?, until = ?, until_date = NULL WHERE player_id = ?', [ct.id, until, p.id]);
        db.exec('DELETE FROM lineup WHERE player_id = ?', [p.id]);
        db.exec('DELETE FROM precontract WHERE player_id = ?', [p.id]);
        const nums = new Set(db.rows<{ number: number }>('SELECT number FROM player WHERE club_id = ? AND number IS NOT NULL', [ct.id]).map((x) => x.number));
        let n = 1; while (nums.has(n)) n++;
        db.exec('UPDATE player SET number = ? WHERE id = ?', [n, p.id]);
        const day = db.rows<{ d: number }>('SELECT game_day AS d FROM universe')[0]!.d;
        db.exec("INSERT INTO transfer (season, day, player_id, from_club, to_club, fee, salary, until, kind) VALUES (?,?,?,?,?,0,NULL,?,'libre')", [u.s, day, p.id, cf.id, ct.id, until]);
        db.exec("INSERT INTO news (season, day, kind, text, club_id, player_id) VALUES (?,?,?,?,?,?)", [u.s, day, 'fichaje', `Mercado real: ${name} ficha por ${ct.name} (dato real: ${ROW_SOURCES[name] ?? ''}).`, ct.id, p.id]);
      }
    }
  }
  // v0.18: potencial de Alocén.
  if (!getSetting(db, 'datafix.v018pot')) {
    setSetting(db, 'datafix.v018pot', '1');
    for (const [name, pot] of Object.entries(POTENTIAL_OVERRIDE)) db.exec("UPDATE player SET potential = MAX(potential, ?), potential_est = MAX(potential_est, ?) WHERE name = ? AND origin = 'real' AND retired = 0", [pot, pot, name]);
  }
  // v0.23: Isaac Nogués, especialista defensivo.
  if (!getSetting(db, 'datafix.v023nogues')) {
    setSetting(db, 'datafix.v023nogues', '1');
    for (const [name, at] of Object.entries(USER_TWEAKS_V023)) tweak(name, at, {}, '12-12-2026');
  }
  // v0.26: fichajes, cesiones y bajas reales de diciembre de 2026.
  if (!getSetting(db, 'datafix.v026moves')) {
    setSetting(db, 'datafix.v026moves', '1');
    if (u.s === 2026) realMovesV026(db, u.s);
  }
  // v0.31: base de datos del usuario del 19-12-2026 y plantillas reales de Dubai y Hapoel Tel Aviv.
  applyImportV031(db);
  fixWingspansV031(db);
  applyRostersV032(db);
  // v0.34: el nivel de partida de esta partida, para que las medias dejen de subir año tras año (level.ts).
  if (!getSetting(db, 'datafix.v034')) {
    setSetting(db, 'datafix.v034', '1');
    fixDataV034(db, u.s);
  }
  // v0.33: estrellas sin equipo, contratos de más de cinco temporadas y reputación de los clubes que han crecido.
  if (!getSetting(db, 'datafix.v033')) {
    setSetting(db, 'datafix.v033', '1');
    // Andrej Stojakovic tiene pasaporte griego (por su madre) y serbio (por su padre, Peja), además del de EE. UU.
    // (BasketNews 2025, Eurohoops 13-5-2026 y 20-11-2026): cuenta como comunitario y es seleccionable por Serbia.
    db.exec("UPDATE player SET nationality = 'RS+COM' WHERE name = 'Andrej Stojakovic' AND origin = 'real' AND nationality = 'US'");
    fixMarketV033(db);
  }
  // v0.30: revisión de medias con la valoración real de 2026-27 (solo en partidas de esa temporada) y Bol Bol libre.
  if (!getSetting(db, 'datafix.v030')) {
    setSetting(db, 'datafix.v030', '1');
    if (u.s === 2026) for (const [name, ovr, pot] of RATING_REVIEW_V030) setOvrTarget(db, name, u.s, ovr, pot);
    // Agentes libres con pasado NBA o Euroliga (en cualquier temporada, si no estaban; con la edad que toque).
    for (const r0 of FREE_AGENTS_V030) {
      if (db.rows('SELECT 1 FROM player WHERE name = ?', [r0[1]]).length) continue;
      const row = [...r0] as RealRow;
      row[5] = r0[5] + Math.max(0, u.s - 2026);
      insertRealRoster(db, new Rng(0xb01b01 ^ row[1].length), null, [row], u.s, new Set(), ROW_SOURCES[row[1]] ?? '');
    }
    db.exec("UPDATE player SET potential = MAX(potential, 68), potential_est = MAX(potential_est, 68) WHERE name = 'Bol Bol'");
  }
  // v0.29: Killian Hayes al Barça.
  if (!getSetting(db, 'datafix.v029moves')) { setSetting(db, 'datafix.v029moves', '1'); if (u.s === 2026) realMovesV026(db, u.s, REAL_MOVES_V029); }
  // v0.38: Kassius Robertson, de Andorra al Bilbao Basket.
  if (!getSetting(db, 'datafix.v038moves')) { setSetting(db, 'datafix.v038moves', '1'); if (u.s === 2026) realMovesV026(db, u.s, REAL_MOVES_V038); }
  // v0.28: la G League sin presupuesto (se iba a números rojos).
  if (!getSetting(db, 'datafix.v028gl')) { setSetting(db, 'datafix.v028gl', '1'); fundGLeague(db); }
  // v0.27: Valtonen, Tobey y Doumbouya; Joksimovic sube; españoles y promesas del draft de 2027 en la NCAA.
  if (!getSetting(db, 'datafix.v027moves')) {
    setSetting(db, 'datafix.v027moves', '1');
    if (u.s === 2026) realMovesV026(db, u.s, REAL_MOVES_V027);
    const jk = db.rows<{ id: number; ovr: number; pos1: string; height_cm: number; potential: number }>("SELECT p.id, a.ovr, p.pos1, p.height_cm, p.potential FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ? WHERE p.name = 'Stefan Joksimovic' AND p.retired = 0", [u.s])[0];
    if (jk && jk.ovr < 68) {
      let a = db.rows<Record<string, number>>('SELECT * FROM player_attributes WHERE player_id = ? AND season = ?', [jk.id, u.s])[0]!;
      let attrs = Object.fromEntries(ATTR_KEYS.map((k) => [k, a[k]!])) as Attrs;
      for (let i = 0; i < 20 && overall(attrs, jk.pos1 as Pos, jk.height_cm) < 68; i++) attrs = nudgeOverall(attrs, jk.pos1 as Pos, jk.height_cm, 1);
      const o = overall(attrs, jk.pos1 as Pos, jk.height_cm);
      db.exec(`UPDATE player_attributes SET ${ATTR_KEYS.map((k) => `${k} = ?`).join(', ')}, ovr = ? WHERE player_id = ? AND season = ?`, [...ATTR_KEYS.map((k) => attrs[k]), o, jk.id, u.s]);
      a = a; void a;
    }
    if (jk) db.exec('UPDATE player SET potential = MAX(potential, 90), potential_est = MAX(potential_est, 88) WHERE id = ?', [jk.id]);
    ncaaRealV027(db, u.s);
  }
  // v0.16: Miguel González, algo más de tiro exterior.
  if (!getSetting(db, 'datafix.v016')) {
    setSetting(db, 'datafix.v016', '1');
    for (const [name, at] of Object.entries(USER_TWEAKS_V016)) tweak(name, at, {}, '6-12-2026');
  }
}

/**
 * v0.26: aplica el mercado real de diciembre (REAL_MOVES_V026). No toca a tu club: si el jugador es tuyo o el destino
 * es tu club, no se mueve (y si es un fichaje de fuera, queda como agente libre para que puedas ficharlo tú).
 */
function realMovesV026(db: Db, season: number, moves = REAL_MOVES_V026) {
  const uc = db.rows<{ c: number | null; d: number; seed: number }>('SELECT user_club_id AS c, game_day AS d, seed FROM universe')[0]!;
  const clubOf = (short: string | null) => (short ? db.rows<{ id: number; name: string }>("SELECT id, name FROM club WHERE short = ? AND competition_id IN (1, 2) ORDER BY country = 'ES' DESC", [short])[0] ?? null : null);
  const rng = new Rng(uc.seed ^ 0x2626);
  for (const [name, fromS, toS, kind, row] of moves) {
    const from = clubOf(fromS), to = clubOf(toS);
    let p = db.rows<{ id: number; club_id: number | null }>("SELECT id, club_id FROM player WHERE name = ? AND retired = 0", [name])[0];
    if (!p && row) {
      const used = new Set<string>();
      insertRealRoster(db, rng, null, [row], season, used, ROW_SOURCES[name] ?? '');
      p = db.rows<{ id: number; club_id: number | null }>('SELECT id, club_id FROM player WHERE name = ? AND retired = 0', [name])[0];
    }
    if (!p) continue;
    if (p.club_id !== null && p.club_id === uc.c) continue;
    if (from && p.club_id !== from.id) continue;
    if (db.rows('SELECT 1 FROM loan WHERE player_id = ?', [p.id]).length) continue;
    const src = ROW_SOURCES[name] ?? '';
    db.exec('DELETE FROM lineup WHERE player_id = ?', [p.id]);
    db.exec('DELETE FROM precontract WHERE player_id = ?', [p.id]);
    if (kind === 'baja' || !to || to.id === uc.c) {
      db.exec('DELETE FROM contract WHERE player_id = ?', [p.id]);
      db.exec('UPDATE player SET club_id = NULL, number = NULL WHERE id = ?', [p.id]);
      if (from) db.exec("INSERT INTO transfer (season, day, player_id, from_club, to_club, fee, salary, until, kind) VALUES (?,?,?,?,NULL,0,NULL,NULL,'rescision')", [season, uc.d, p.id, from.id]);
      if (kind === 'baja' && from) db.exec('INSERT INTO news (season, day, kind, text, club_id, player_id) VALUES (?,?,?,?,?,?)', [season, uc.d, 'fichaje', `Mercado real: ${name} deja ${from.name} y queda libre.`, from.id, p.id]);
      continue;
    }
    const nums = new Set(db.rows<{ number: number }>('SELECT number FROM player WHERE club_id = ? AND number IS NOT NULL', [to.id]).map((x) => x.number));
    let n = 1; while (nums.has(n)) n++;
    if (kind === 'cesion' && from) {
      db.exec('INSERT INTO loan (player_id, owner_id, club_id, season, share, day) VALUES (?,?,?,?,?,?)', [p.id, from.id, to.id, season, 0.75, uc.d]);
      db.exec('UPDATE player SET club_id = ?, number = ? WHERE id = ?', [to.id, n, p.id]);
      db.exec("INSERT INTO transfer (season, day, player_id, from_club, to_club, fee, salary, until, kind) VALUES (?,?,?,?,?,0,NULL,NULL,'cesion')", [season, uc.d, p.id, from.id, to.id]);
      db.exec('INSERT INTO news (season, day, kind, text, club_id, player_id) VALUES (?,?,?,?,?,?)', [season, uc.d, 'cesion', `Mercado real: ${name} se va cedido de ${from.name} a ${to.name} hasta final de temporada (${src}).`, to.id, p.id]);
      continue;
    }
    const a = db.rows<{ ovr: number; birth_year: number; potential_est: number }>('SELECT a.ovr, p.birth_year, p.potential_est FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ? WHERE p.id = ?', [season, p.id])[0];
    const salary = a ? Math.round(askSalary({ ovr: a.ovr, age: season - a.birth_year, potential_est: a.potential_est, morale: 70 }) / 5000) * 5000 : 100_000;
    db.exec('UPDATE player SET club_id = ?, number = ? WHERE id = ?', [to.id, n, p.id]);
    db.exec('INSERT OR REPLACE INTO contract (player_id, club_id, salary, until) VALUES (?,?,?,?)', [p.id, to.id, salary, season]);
    db.exec("INSERT INTO transfer (season, day, player_id, from_club, to_club, fee, salary, until, kind) VALUES (?,?,?,?,?,0,?,?,'libre')", [season, uc.d, p.id, from?.id ?? null, to.id, salary, season]);
    db.exec('INSERT INTO news (season, day, kind, text, club_id, player_id) VALUES (?,?,?,?,?,?)', [season, uc.d, 'fichaje', `Mercado real: ${name} ficha por ${to.name} hasta final de temporada (${src}).`, to.id, p.id]);
  }
}

/**
 * v0.27: promesas del draft de 2027 y españoles en sus universidades de la NCAA (las que están en el juego).
 * Media estimada: 67 − 0,25 × (puesto − 1), +0,5 por año por encima de 19; potencial 92 − 0,4 × (puesto − 1).
 */
export function ncaaRealV027(db: Db, season: number): number {
  const u = db.rows<{ seed: number }>('SELECT seed FROM universe')[0];
  if (!u) return 0;
  ensureNcaaClubs(db);
  const rng = new Rng(u.seed ^ 0x2727);
  const used = new Set<string>();
  let n = 0;
  for (const [rank, name, pos, h, nat, age, school, est] of NCAA_REAL_V027) {
    if (db.rows('SELECT 1 FROM player WHERE name = ?', [name]).length) continue;
    const club = db.rows<{ id: number }>('SELECT id FROM club WHERE name = ? AND competition_id = ?', [school, NCAA])[0];
    if (!club) continue;
    const [ovr, pot] = rank ? [Math.round(67 - 0.25 * (rank - 1) + 0.5 * (age - 19)), Math.round(92 - 0.4 * (rank - 1))] : NCAA_ES_OVR[name] ?? [55, 70];
    insertRealRoster(db, rng, club.id, [[0, name, pos as Pos, h, nat, age, '', ovr, null, `r${est}`, null]], season, used, NCAA_REAL_SOURCE);
    const pid = db.rows<{ id: number }>('SELECT id FROM player WHERE name = ?', [name])[0]?.id;
    if (pid) db.exec('UPDATE player SET potential = MAX(potential, ?), potential_est = MAX(potential_est, ?) WHERE id = ?', [pot, pot - 2, pid]);
    n++;
  }
  return n;
}

/** v0.30: lleva la media de un jugador real a la indicada (subiendo o bajando sus atributos) y su potencial a un mínimo. */
function setOvrTarget(db: Db, name: string, season: number, target: number, potMin: number): void {
  const p = db.rows<{ id: number; pos1: string; height_cm: number }>('SELECT id, pos1, height_cm FROM player WHERE name = ? AND retired = 0', [name])[0];
  if (!p) return;
  const a = db.rows<Record<string, number>>('SELECT * FROM player_attributes WHERE player_id = ? AND season = ?', [p.id, season])[0];
  if (!a) return;
  let attrs = Object.fromEntries(ATTR_KEYS.map((k) => [k, a[k]!])) as Attrs;
  for (let i = 0; i < 25; i++) {
    const o = overall(attrs, p.pos1 as Pos, p.height_cm);
    if (o === target) break;
    attrs = nudgeOverall(attrs, p.pos1 as Pos, p.height_cm, o < target ? 1 : -1);
  }
  const o = overall(attrs, p.pos1 as Pos, p.height_cm);
  db.exec(`UPDATE player_attributes SET ${ATTR_KEYS.map((k) => `${k} = ?`).join(', ')}, ovr = ? WHERE player_id = ? AND season = ?`, [...ATTR_KEYS.map((k) => attrs[k]), o, p.id, season]);
  db.exec('UPDATE player SET potential = MAX(potential, ?, ?), potential_est = MAX(potential_est, ?, ?) WHERE id = ?', [o, potMin, o, potMin - 1, p.id]);
}
