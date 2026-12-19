/**
 * Pasaportes y selecciones (v0.19).
 *
 * Reglas (simplificadas pero con la lógica real):
 *  - FIBA: cada selección puede tener un solo jugador nacionalizado (que obtuvo el pasaporte después de los 16 años).
 *    Si ese hueco está ocupado (por alguien en activo), esa selección no nacionaliza a nadie más.
 *  - Solo se nacionaliza a extracomunitarios de 22 a 32 años que mejoren a la selección: cada país pide una media
 *    mínima (España 72; Turquía, Croacia, Eslovenia 68; el resto, 64).
 *  - España además exige haber jugado al menos 2 temporadas en clubes españoles (residencia).
 *  - Con un pasaporte europeo cuenta como comunitario en la ACB (no como nacional de formación).
 *  - Pedirlo cuesta 120 mil € (abogados y trámites) y se resuelve en la siguiente ventana FIBA (o en verano):
 *    probabilidad = 25 % + 6 % por punto de media por encima del mínimo (entre 10 % y 85 %).
 *  - En cada ventana, cada selección con el hueco libre puede ofrecer el pasaporte (30 %) al mejor candidato; si es
 *    tuyo, decides tú; si no, lo acepta.
 *  - En las ventanas, los mejores de cada país (los 12 de más media) van con su selección: +0,1 de cansancio y un 1,5 %
 *    de lesión (los nacionalizados, igual).
 *
 * v0.25, más difícil:
 *  - Cuesta 300 mil € y la probabilidad es 15 % + 5 % por punto por encima del mínimo (entre 5 % y 70 %).
 *  - El hueco de una selección solo está ocupado si su nacionalizado le sirve: en activo, con 34 años o menos, con
 *    media de al menos 6 por debajo de lo que pide y fuera de la NBA (los de la NBA no van a las ventanas). Si no, la
 *    selección puede buscar otro.
 *  - Como mucho 2 jugadores con pasaporte conseguido en la partida en el mismo club (también para la IA).
 *  - Pasaporte por raíces (Cotonú): algunos estadounidenses y canadienses tienen padres o abuelos de un país del
 *    acuerdo de Cotonú (Nigeria, Jamaica, Bahamas…). Pueden pedir ese pasaporte (80 mil €, 60 %) desde los 20 años:
 *    no ocupa el hueco de nacionalizado y no cuenta para el límite de 2. Las raíces son inventadas (fijas para cada
 *    jugador, un 12 %); en la ficha se ve si las tiene.
 */
import { type Db, getSetting, setSetting, cashReason } from './schema';
import { cupoOf } from './names';
import { qualifierWindow, summerTournament } from './nationals';
import { addNews } from './market';
import { Rng, mixSeed } from './rng';

export interface Nation { code: string; name: string; min: number; residence?: boolean }
export const NATIONS: Nation[] = [
  { code: 'ES', name: 'España', min: 72, residence: true }, { code: 'TR', name: 'Turquía', min: 68 }, { code: 'HR', name: 'Croacia', min: 68 },
  { code: 'SI', name: 'Eslovenia', min: 68 }, { code: 'ME', name: 'Montenegro', min: 64 }, { code: 'BA', name: 'Bosnia y Herzegovina', min: 64 },
  { code: 'GE', name: 'Georgia', min: 64 }, { code: 'BG', name: 'Bulgaria', min: 64 }, { code: 'MK', name: 'Macedonia del Norte', min: 64 },
  { code: 'HU', name: 'Hungría', min: 64 }, { code: 'PL', name: 'Polonia', min: 64 }, { code: 'CZ', name: 'Chequia', min: 64 },
  { code: 'IS', name: 'Islandia', min: 64 }, { code: 'UA', name: 'Ucrania', min: 64 }, { code: 'RO', name: 'Rumanía', min: 64 },
];
export const PASSPORT_COST = 300_000;
export const ROOTS_COST = 80_000;
/** Probabilidad de que salga (60 %). */
export const ROOTS_CHANCE = 0.6;
const ROOTS: { code: string; name: string; w: number }[] = [
  { code: 'NG', name: 'Nigeria', w: 40 }, { code: 'JM', name: 'Jamaica', w: 15 }, { code: 'BS', name: 'Bahamas', w: 10 }, { code: 'DO', name: 'República Dominicana', w: 10 },
  { code: 'HT', name: 'Haití', w: 10 }, { code: 'CV', name: 'Cabo Verde', w: 5 }, { code: 'SN', name: 'Senegal', w: 5 }, { code: 'CM', name: 'Camerún', w: 5 },
];
/** Raíces de un jugador (inventadas pero fijas): país del acuerdo de Cotonú de sus padres o abuelos. */
export function rootsOf(pid: number, nationality: string): { code: string; name: string } | null {
  const base = nationality.split('+')[0]!;
  if (base !== 'US' && base !== 'CA') return null;
  const h = ((pid * 2654435761) >>> 0) % 1000;
  // 12 de cada 100 estadounidenses o canadienses (v0.26.1: se vuelve a esto a petición del usuario).
  if (h >= 120) return null;
  let x = ((pid * 40503 + 7) >>> 0) % 100;
  for (const r of ROOTS) { if ((x -= r.w) < 0) return { code: r.code, name: r.name }; }
  return ROOTS[0]!;
}
const MAX_PER_CLUB = 2;
const naturalizedAt = (db: Db, clubId: number | null) => {
  if (clubId === null) return 0;
  const ids = Object.entries(reg(db)).filter(([, c]) => !c.startsWith('R:')).map(([id]) => Number(id));
  if (!ids.length) return 0;
  return db.rows<{ n: number }>(`SELECT COUNT(*) AS n FROM player WHERE club_id = ? AND retired = 0 AND id IN (${ids.join(',')})`, [clubId])[0]!.n;
};

type Req = { pid: number; code: string; club: number; day: number; season: number };
type Offer = { pid: number; code: string; season: number };
const reg = (db: Db): Record<number, string> => JSON.parse(getSetting(db, 'natz') ?? '{}') as Record<number, string>;
const reqs = (db: Db): Req[] => JSON.parse(getSetting(db, 'natz.req') ?? '[]') as Req[];
const offers = (db: Db): Offer[] => JSON.parse(getSetting(db, 'natz.offer') ?? '[]') as Offer[];
const save = (db: Db, k: string, v: unknown) => setSetting(db, k, JSON.stringify(v));

/**
 * Selecciones con el hueco de nacionalizado ocupado. v0.25: solo si ese jugador le sirve todavía (en activo, 34 años o
 * menos, media de al menos 6 por debajo de lo que pide la selección y fuera de la NBA).
 */
function taken(db: Db): Set<string> {
  const r = reg(db);
  const ids = Object.entries(r).filter(([, c]) => !c.startsWith('R:')).map(([id]) => Number(id));
  if (!ids.length) return new Set();
  const season = db.rows<{ s: number }>('SELECT game_season AS s FROM universe')[0]?.s ?? 0;
  const ok = new Set(db.rows<{ id: number; ovr: number | null; birth_year: number; comp: number | null }>(
    `SELECT p.id, a.ovr, p.birth_year, c.competition_id AS comp FROM player p LEFT JOIN player_attributes a ON a.player_id = p.id AND a.season = ? LEFT JOIN club c ON c.id = p.club_id WHERE p.retired = 0 AND p.id IN (${ids.join(',')})`,
    [season],
  ).filter((x) => {
    const n = NATIONS.find((k) => k.code === r[x.id]);
    return season - x.birth_year <= 34 && (x.ovr ?? 0) >= (n?.min ?? 64) - 6 && x.comp !== 12;
  }).map((x) => x.id));
  return new Set(Object.entries(r).filter(([id, c]) => ok.has(Number(id)) && !c.startsWith('R:')).map(([, c]) => c));
}
/** País del pasaporte conseguido en la partida (si lo tiene). */
export function passportOf(db: Db, playerId: number): string | null {
  const c = reg(db)[playerId];
  if (!c) return null;
  if (c.startsWith('R:')) return ROOTS.find((r) => r.code === c.slice(2))?.name ?? c.slice(2);
  return NATIONS.find((n) => n.code === c)?.name ?? c;
}

type P = { id: number; name: string; nationality: string; birth_year: number; club_id: number | null; ovr: number };
function spanishSeasons(db: Db, pid: number): number {
  return db.rows<{ n: number }>(
    "SELECT COUNT(DISTINCT s.season) AS n FROM player_season_stats s JOIN club c ON c.id = s.club_id WHERE s.player_id = ? AND c.country = 'ES' AND s.gp > 0",
    [pid],
  )[0]!.n;
}
/**
 * v0.20: con menos de 22 años no se puede pedir; una selección sí puede ofrecérselo desde los 20 si ya tiene 3 puntos
 * más de la media que pide (las federaciones se adelantan con los jóvenes que destacan).
 */
function eligible(db: Db, p: P, n: Nation, season: number, viaOffer = false): string | null {
  if (cupoOf(p.nationality) !== 'EXT') return 'Ya no es extracomunitario.';
  if (reg(db)[p.id]) return 'Ya tiene un pasaporte conseguido en la partida.';
  const age = season - p.birth_year;
  const young = viaOffer && age >= 20 && age < 22 && p.ovr >= n.min + 3;
  if ((age < 22 && !young) || age > 32) return age < 22 ? 'Con menos de 22 años no se puede pedir.' : 'Solo se nacionaliza a jugadores de 22 a 32 años.';
  if (taken(db).has(n.code)) return `${n.name} ya tiene a su nacionalizado.`;
  if (naturalizedAt(db, p.club_id) >= MAX_PER_CLUB) return `Su club ya tiene ${MAX_PER_CLUB} nacionalizados: no se permiten más.`;
  if (p.ovr < n.min) return `${n.name} solo nacionaliza a jugadores de ${n.min} o más de media.`;
  if (n.residence && spanishSeasons(db, p.id) < 2) return 'España pide haber jugado al menos 2 temporadas en clubes españoles.';
  return null;
}
const chanceOf = (ovr: number, n: Nation) => Math.max(0.05, Math.min(0.7, 0.15 + 0.05 * (ovr - n.min)));

function playerRow(db: Db, pid: number, season: number): P | undefined {
  return db.rows<P>('SELECT p.id, p.name, p.nationality, p.birth_year, p.club_id, a.ovr FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ? WHERE p.id = ?', [season, pid])[0];
}

/** Para la ficha: a qué selecciones se puede pedir, con su probabilidad, y lo pendiente. */
export function passportInfo(db: Db, pid: number) {
  const u = db.rows<{ s: number }>('SELECT game_season AS s FROM universe')[0]!;
  const p = playerRow(db, pid, u.s);
  if (!p) return null;
  const has = passportOf(db, pid);
  const pending = reqs(db).find((r) => r.pid === pid) ?? null;
  const offer = offers(db).filter((o) => o.pid === pid).map((o) => ({ code: o.code, name: NATIONS.find((n) => n.code === o.code)?.name ?? o.code }));
  const ext = cupoOf(p.nationality) === 'EXT';
  const young = u.s - p.birth_year < 22;
  const options = ext && !has && !young ? NATIONS.map((n) => ({ code: n.code, name: n.name, why: eligible(db, p, n, u.s), chance: chanceOf(p.ovr, n), cost: PASSPORT_COST })) : [];
  // v0.25: por raíces (Cotonú).
  const roots = rootsOf(pid, p.nationality);
  if (ext && !has && roots) {
    const age = u.s - p.birth_year;
    options.unshift({ code: `R:${roots.code}`, name: `${roots.name} (por sus raíces: Cotonú)`, why: age < 20 ? 'Con menos de 20 años no se puede pedir.' : null, chance: ROOTS_CHANCE, cost: ROOTS_COST });
  }
  const pend = pending ? (pending.code.startsWith('R:') ? ROOTS.find((r) => r.code === pending.code.slice(2))?.name ?? pending.code : NATIONS.find((n) => n.code === pending.code)?.name ?? pending.code) : null;
  return { has, ext, young: young && !roots, roots: roots?.name ?? null, pending: pend, offers: offer, options, cost: PASSPORT_COST };
}

export function requestPassport(db: Db, clubId: number, pid: number, code: string): { ok: boolean; message: string } {
  const u = db.rows<{ s: number; d: number }>('SELECT game_season AS s, game_day AS d FROM universe')[0]!;
  const p = playerRow(db, pid, u.s);
  if (!p || p.club_id !== clubId) return { ok: false, message: 'Solo para jugadores de tu plantilla.' };
  if (reqs(db).some((r) => r.pid === pid)) return { ok: false, message: 'Ya tiene una solicitud en marcha.' };
  let cost = PASSPORT_COST;
  let label = '';
  if (code.startsWith('R:')) {
    const roots = rootsOf(pid, p.nationality);
    if (!roots || roots.code !== code.slice(2)) return { ok: false, message: 'No tiene raíces en ese país.' };
    if (cupoOf(p.nationality) !== 'EXT' || reg(db)[pid]) return { ok: false, message: 'Ya no es extracomunitario.' };
    if (u.s - p.birth_year < 20) return { ok: false, message: 'Con menos de 20 años no se puede pedir.' };
    cost = ROOTS_COST;
    label = roots.name;
  } else {
    const n = NATIONS.find((x) => x.code === code);
    if (!n) return { ok: false, message: 'Esa selección no existe.' };
    const why = eligible(db, p, n, u.s);
    if (why) return { ok: false, message: why };
    label = n.name;
  }
  const cash = db.rows<{ cash: number }>('SELECT cash FROM club WHERE id = ?', [clubId])[0]!.cash;
  if (cash < cost) return { ok: false, message: `No tienes caja para los trámites (${Math.round(cost / 1000)} mil €).` };
  cashReason(db, 'Pasaporte');
  db.exec('UPDATE club SET cash = cash - ? WHERE id = ?', [cost, clubId]);
  save(db, 'natz.req', [...reqs(db), { pid, code, club: clubId, day: u.d, season: u.s }]);
  return { ok: true, message: `Solicitud enviada a ${label}. Se resuelve en la próxima ventana FIBA (o en verano).` };
}

function grant(db: Db, p: P, n: Nation | { code: string }): void {
  const base = p.nationality.split('+')[0]!;
  db.exec('UPDATE player SET nationality = ? WHERE id = ?', [`${base}+COM`, p.id]);
  save(db, 'natz', { ...reg(db), [p.id]: n.code });
}

export function answerOffer(db: Db, clubId: number, pid: number, code: string, accept: boolean): { ok: boolean; message: string } {
  const u = db.rows<{ s: number }>('SELECT game_season AS s FROM universe')[0]!;
  const o = offers(db).find((x) => x.pid === pid && x.code === code);
  const p = playerRow(db, pid, u.s);
  const n = NATIONS.find((x) => x.code === code);
  if (!o || !p || !n || p.club_id !== clubId) return { ok: false, message: 'Esa oferta ya no está.' };
  save(db, 'natz.offer', offers(db).filter((x) => x.pid !== pid));
  if (!accept) return { ok: true, message: `${p.name} rechaza la oferta de ${n.name}.` };
  if (taken(db).has(n.code)) return { ok: false, message: `${n.name} ya ha nacionalizado a otro.` };
  grant(db, p, n);
  return { ok: true, message: `${p.name} obtiene el pasaporte de ${n.name}: ya cuenta como comunitario.` };
}

/** Ventana FIBA (parón de noviembre, de febrero o el verano): convocatorias, solicitudes y ofertas. */
export function fibaWindow(db: Db, season: number, tag: string, seed: number, userClub: number | null): string[] {
  const ev: string[] = [];
  const rng = new Rng(mixSeed(seed, season * 101 + tag.length * 7 + (tag.charCodeAt(0) ?? 0)));
  const label = tag === 'verano' ? 'ventana de verano' : 'ventana FIBA';
  // Convocatorias: los 12 de más media de cada país (sin contar a los nacionalizados en su país de origen).
  const r = reg(db);
  const rows = db.rows<{ id: number; name: string; nationality: string; club_id: number | null; ovr: number }>(
    'SELECT p.id, p.name, p.nationality, p.club_id, a.ovr FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ? WHERE p.retired = 0 AND p.youth = 0 AND p.club_id IS NOT NULL ORDER BY a.ovr DESC',
    [season],
  );
  const byNat = new Map<string, typeof rows>();
  for (const p of rows) {
    const rc = r[p.id];
    const nat = rc ? (rc.startsWith('R:') ? rc.slice(2) : rc) : p.nationality.split('+')[0]!;
    const l = byNat.get(nat) ?? [];
    if (l.length < 12) { l.push(p); byNat.set(nat, l); }
  }
  const mine: string[] = [];
  if (tag !== 'verano') {
    for (const l of byNat.values()) for (const p of l) {
      db.exec('UPDATE player SET fatigue = MIN(1, fatigue + 0.1) WHERE id = ?', [p.id]);
      if (rng.chance(0.015)) {
        const games = rng.int(1, 4);
        db.exec('UPDATE player SET injury_games = MAX(injury_games, ?), injury = COALESCE(injury, ?) WHERE id = ?', [games, 'Lesión con la selección', p.id]);
        if (p.club_id === userClub) addNews(db, 'lesion', `${p.name} vuelve lesionado de la selección: ${games} ${games === 1 ? 'partido' : 'partidos'} de baja.`, userClub, p.id, { type: 'player', id: p.id });
      }
      if (p.club_id === userClub) mine.push(p.name);
    }
    if (mine.length && userClub) addNews(db, 'club', `Parón de selecciones (${label}): ${mine.join(', ')} ${mine.length === 1 ? 'se va' : 'se van'} con su selección.`, userClub);
  }
  // v0.20: partidos de las selecciones (clasificación en los parones; torneo en verano si toca).
  ev.push(...(tag === 'verano' ? summerTournament(db, season, seed, userClub) : qualifierWindow(db, season, tag, seed, userClub)));
  // Solicitudes pendientes.
  for (const q of reqs(db)) {
    const p = playerRow(db, q.pid, season);
    if (!p) continue;
    if (q.code.startsWith('R:')) {
      // v0.25: por raíces.
      const name = ROOTS.find((r) => r.code === q.code.slice(2))?.name ?? q.code.slice(2);
      if (cupoOf(p.nationality) !== 'EXT') continue;
      if (rng.chance(ROOTS_CHANCE)) {
        grant(db, p, { code: q.code });
        if (p.club_id === userClub) { addNews(db, 'club', `🛂 ${p.name} obtiene el pasaporte de ${name} por sus raíces (Cotonú): ya cuenta como comunitario.`, userClub, p.id, { type: 'player', id: p.id }); ev.push(`${p.name} obtiene el pasaporte de ${name}.`); }
      } else if (p.club_id === userClub) addNews(db, 'club', `${name} todavía no reconoce las raíces de ${p.name}. Puedes volver a pedirlo.`, userClub, p.id, { type: 'player', id: p.id });
      continue;
    }
    const n = NATIONS.find((x) => x.code === q.code)!;
    const why = eligible(db, p, n, season);
    if (why) { if (p.club_id === userClub) addNews(db, 'club', `${n.name} no tramita el pasaporte de ${p.name}: ${why}`, userClub, p.id); continue; }
    if (rng.chance(chanceOf(p.ovr, n))) {
      grant(db, p, n);
      if (p.club_id === userClub) { addNews(db, 'club', `🛂 ${p.name} obtiene el pasaporte de ${n.name}: desde ya cuenta como comunitario.`, userClub, p.id, { type: 'player', id: p.id }); ev.push(`${p.name} obtiene el pasaporte de ${n.name}.`); }
    } else if (p.club_id === userClub) addNews(db, 'club', `${n.name} rechaza por ahora el pasaporte de ${p.name}. Puedes volver a pedirlo.`, userClub, p.id, { type: 'player', id: p.id });
  }
  save(db, 'natz.req', []);
  // Ofertas de las selecciones con el hueco libre.
  const off = offers(db).filter((o) => o.season === season);
  for (const n of NATIONS) {
    if (taken(db).has(n.code) || off.some((o) => o.code === n.code) || !rng.chance(0.3)) continue;
    const pool = db.rows<P>(
      'SELECT p.id, p.name, p.nationality, p.birth_year, p.club_id, a.ovr FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ? WHERE p.retired = 0 AND p.club_id IS NOT NULL AND a.ovr >= ? ORDER BY a.ovr DESC LIMIT 60',
      [season, n.min],
    );
    const best = pool.find((p) => !eligible(db, p, n, season, true) && !off.some((o) => o.pid === p.id));
    if (!best) continue;
    if (best.club_id === userClub) {
      off.push({ pid: best.id, code: n.code, season });
      addNews(db, 'club', `🛂 ${n.name} ofrece el pasaporte a ${best.name} (contaría como comunitario). Decide en su ficha.`, userClub, best.id, { type: 'player', id: best.id });
    } else {
      grant(db, best, n);
      const club = db.rows<{ country: string }>('SELECT country FROM club WHERE id = ?', [best.club_id])[0];
      if (club?.country === 'ES') ev.push(`${best.name} se nacionaliza: pasaporte de ${n.name}.`);
    }
  }
  save(db, 'natz.offer', off);
  return ev;
}
