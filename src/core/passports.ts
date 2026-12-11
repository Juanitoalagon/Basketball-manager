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
 */
import { type Db, getSetting, setSetting } from './schema';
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
export const PASSPORT_COST = 120_000;

type Req = { pid: number; code: string; club: number; day: number; season: number };
type Offer = { pid: number; code: string; season: number };
const reg = (db: Db): Record<number, string> => JSON.parse(getSetting(db, 'natz') ?? '{}') as Record<number, string>;
const reqs = (db: Db): Req[] => JSON.parse(getSetting(db, 'natz.req') ?? '[]') as Req[];
const offers = (db: Db): Offer[] => JSON.parse(getSetting(db, 'natz.offer') ?? '[]') as Offer[];
const save = (db: Db, k: string, v: unknown) => setSetting(db, k, JSON.stringify(v));

/** Selecciones con el hueco de nacionalizado ocupado (por un jugador en activo). */
function taken(db: Db): Set<string> {
  const r = reg(db);
  const ids = Object.keys(r).map(Number);
  if (!ids.length) return new Set();
  const alive = new Set(db.rows<{ id: number }>(`SELECT id FROM player WHERE retired = 0 AND id IN (${ids.join(',')})`).map((x) => x.id));
  return new Set(Object.entries(r).filter(([id]) => alive.has(Number(id))).map(([, c]) => c));
}
/** País del pasaporte conseguido en la partida (si lo tiene). */
export function passportOf(db: Db, playerId: number): string | null {
  const c = reg(db)[playerId];
  return c ? NATIONS.find((n) => n.code === c)?.name ?? c : null;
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
  if (p.ovr < n.min) return `${n.name} solo nacionaliza a jugadores de ${n.min} o más de media.`;
  if (n.residence && spanishSeasons(db, p.id) < 2) return 'España pide haber jugado al menos 2 temporadas en clubes españoles.';
  return null;
}
const chanceOf = (ovr: number, n: Nation) => Math.max(0.1, Math.min(0.85, 0.25 + 0.06 * (ovr - n.min)));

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
  const options = ext && !has && !young ? NATIONS.map((n) => ({ code: n.code, name: n.name, why: eligible(db, p, n, u.s), chance: chanceOf(p.ovr, n) })) : [];
  return { has, ext, young, pending: pending ? NATIONS.find((n) => n.code === pending.code)?.name ?? pending.code : null, offers: offer, options, cost: PASSPORT_COST };
}

export function requestPassport(db: Db, clubId: number, pid: number, code: string): { ok: boolean; message: string } {
  const u = db.rows<{ s: number; d: number }>('SELECT game_season AS s, game_day AS d FROM universe')[0]!;
  const p = playerRow(db, pid, u.s);
  const n = NATIONS.find((x) => x.code === code);
  if (!p || !n || p.club_id !== clubId) return { ok: false, message: 'Solo para jugadores de tu plantilla.' };
  if (reqs(db).some((r) => r.pid === pid)) return { ok: false, message: 'Ya tiene una solicitud en marcha.' };
  const why = eligible(db, p, n, u.s);
  if (why) return { ok: false, message: why };
  const cash = db.rows<{ cash: number }>('SELECT cash FROM club WHERE id = ?', [clubId])[0]!.cash;
  if (cash < PASSPORT_COST) return { ok: false, message: 'No tienes caja para los trámites (120 mil €).' };
  db.exec('UPDATE club SET cash = cash - ? WHERE id = ?', [PASSPORT_COST, clubId]);
  save(db, 'natz.req', [...reqs(db), { pid, code, club: clubId, day: u.d, season: u.s }]);
  return { ok: true, message: `Solicitud enviada a ${n.name}. Se resuelve en la próxima ventana FIBA (o en verano).` };
}

function grant(db: Db, p: P, n: Nation): void {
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
    const nat = r[p.id] ?? p.nationality.split('+')[0]!;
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
    const n = NATIONS.find((x) => x.code === q.code)!;
    if (!p) continue;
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
