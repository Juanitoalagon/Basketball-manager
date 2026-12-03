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
import { ATTRS, type Attrs, type NewPlayer, type Pos, generatePlayer, makePotential, overall } from './attributes';
import { cupoOf } from './names';
import { Rng } from './rng';
import type { Db } from './schema';
import { insertPlayer, freeNumber } from './season';
import { ACB_ROSTERS, ACB_ROW_SOURCES, ACB_SOURCE, type RealProf, type RealRow } from '../data/acb2026';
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
  const bump = (keys: (keyof Attrs)[], d: number) => { for (const k of keys) a[k] = clamp(Math.round(a[k] + d * w), 1, 99); };
  if (pr.t3 === null || pr.t3 === undefined) bump(['sht3'], -10);
  else bump(['sht3'], clamp((pr.t3 - 0.34) * 110, -12, 12));
  if (pr.ft !== null && pr.ft !== undefined) bump(['ft'], clamp((pr.ft - 0.75) * 80, -14, 12));
  bump(['dreb', 'oreb'], clamp((pr.r - e.r) * 2.2, -12, 12));
  bump(['pas', 'vis'], clamp((pr.a - e.a) * 2.5, -12, 12));
  bump(['stl', 'ant'], clamp((pr.s - e.s) * 7, -10, 10));
  bump(['blk', 'intim'], clamp((pr.b - e.b) * 7, -10, 12));
  bump(['cre', 'drive'], clamp((pr.p - e.p) * 0.6, -8, 8));
}

const EST_LABEL: Record<string, string> = { h: 'altura', n: 'nacionalidad', a: 'edad', p: 'puesto' };
/** Crea la plantilla real de un club. Devuelve cuántos jugadores ha creado. */
export function insertRealRoster(db: Db, rng: Rng, clubId: number | null, rows: RealRow[], season: number, used: Set<string>, source: string): number {
  const nums = new Set<number>();
  for (const [num, name, pos, height, country, age, lic, ovr0, pos2, est, prof] of rows) {
    const target = Math.max(35, Math.min(97, ovr0 + REAL_OFFSET));
    const np: NewPlayer = generatePlayer(rng, { pos, quality: target, age, season, nationality: nationalityWithCupo(country, lic), name });
    np.heightCm = height || np.heightCm;
    np.pos2 = pos2 === undefined ? pos2For(pos, np.heightCm) : pos2;
    if (prof) applyProfile(np.attrs, pos, prof);
    // 'd': buen defensor exterior (criterio indicado a mano). Sube la defensa; el ajuste fino mantiene la media.
    const keep = new Set<string>();
    if ((est ?? '').includes('d')) {
      for (const [k, v] of [['perd', 16], ['pnr', 13], ['ant', 10], ['hlpd', 10], ['stl', 6]] as const) {
        np.attrs[k] = Math.min(99, Math.max(np.attrs[k] + 6, target + v));
        keep.add(k);
      }
    }
    // Ajuste fino: la media del jugador es exactamente la del paquete.
    // Pasos amortiguados (la media no es lineal cerca de 99) y nos quedamos con el intento más cercano.
    let best = { ...np.attrs };
    let bestErr = Infinity;
    for (let it = 0; it < 16; it++) {
      np.ovr = overall(np.attrs, np.pos1, np.heightCm);
      const d = target - np.ovr;
      if (Math.abs(d) < bestErr) { bestErr = Math.abs(d); best = { ...np.attrs }; }
      if (!d) break;
      const step = Math.sign(d) * Math.max(1, Math.round(Math.abs(d) * 0.6));
      // Cerca del objetivo se mueven solo algunos atributos para no pasarse.
      const fine = Math.abs(d) <= 2;
      ATTRS.forEach((a, i) => {
        if (a.group === 'men' || keep.has(a.key) || (fine && i % 3 !== it % 3)) return;
        np.attrs[a.key] = Math.max(1, Math.min(99, np.attrs[a.key] + step));
      });
    }
    np.attrs = best;
    np.ovr = overall(np.attrs, np.pos1, np.heightCm);
    Object.assign(np, makePotential(rng, np.ovr, age));
    // Jugadores reales: sin «joyas» al azar; el margen de crecimiento depende solo de la edad.
    const cap = np.ovr + (age <= 19 ? 14 : age <= 21 ? 10 : age <= 23 ? 5 : age <= 26 ? 2 : 0);
    np.potential = Math.min(np.potential, cap);
    np.potentialEst = Math.min(np.potentialEst, cap + 2);
    used.add(name);
    const number = num > 0 && !nums.has(num) ? (nums.add(num), num) : freeNumber(rng, nums);
    const pid = insertPlayer(db, np, clubId, number, season);
    const extra = [...(est ?? '')].map((c) => EST_LABEL[c]).filter((x): x is string => !!x);
    if (!(num > 0)) extra.push('dorsal');
    db.exec("UPDATE player SET origin = 'real', ext_ids = ?, estimated = ? WHERE id = ?", [
      JSON.stringify({ fuente: ROW_SOURCES[name] ?? source, cupo: lic || licenseCupo('', country), stats: prof ? 1 : 0 }),
      JSON.stringify(['media', 'atributos', 'potencial', 'peso', 'envergadura', 'mano', ...extra]),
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
  for (const c of db.rows<{ id: number; short: string }>("SELECT id, short FROM club WHERE country <> 'ES'")) {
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
