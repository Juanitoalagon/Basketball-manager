/**
 * Competiciones europeas con el formato real de la temporada 2026-27 (v0.17). Fuentes: Eurohoops (EuroLeague:
 * 20 equipos a doble vuelta, 38 jornadas; EuroCup: 32 equipos en 4 grupos de 8, octavos a final al mejor de 3) y
 * FIBA (Champions League: 32 equipos en 8 grupos de 4, play-in de segundos y terceros, grupos de octavos y Final
 * Four). Qué clubes extranjeros juega cada una es orientativo (sus plantillas son inventadas salvo las reales del
 * paquete incluido) y no reproduce exactamente la temporada.
 *
 *  - EuroLeague: liga de 20. Del 1º al 6º, a cuartos; play-in: 7º-8º (el ganador es 7º) y 9º-10º; el perdedor del
 *    7-8 contra el ganador del 9-10 (el ganador es 8º). Cuartos al mejor de 5 (1-8, 4-5, 2-7, 3-6) y Final Four a
 *    partido único.
 *  - EuroCup: los 4 primeros de cada grupo a octavos (A1-B4, B2-A3, …). Todo al mejor de 3.
 *  - Champions League: los primeros de grupo pasan directos a los grupos de octavos; segundos y terceros juegan el
 *    play-in al mejor de 3 (A2-B3, B2-A3, …). Grupos de octavos I-L (4 de 4, ida y vuelta); los dos primeros a
 *    cuartos al mejor de 3 (I1-J2, J1-I2, K1-L2, L1-K2) y Final Four a partido único.
 *
 * Las partidas guardadas antes de la v0.17 siguen con el formato antiguo hasta acabar esa temporada.
 */
import { type Db, getSetting, setSetting } from './schema';
import { seasonCalendar, setEuroV3From, setFibaFrom, euroV3 } from './calendar';
import { Rng, mixSeed } from './rng';
import { COMP_INFO, EURO_FROM_LEAGUES, FOREIGN_CLUBS, hasNamePool, makeName } from './names';
import { generateRoster } from './generate';
import { freeNumber, insertPlayer, roundRobin, standings, type StandingRow } from './season';
import { NBAE, NBAE_START, isPermanent, nbaeMembers, nbaeOffer } from './nbaeurope';

const KEY = 'euro.v3from';

/** Carga (o fija, en partidas anteriores a la v0.17) la primera temporada con el formato nuevo. */
export function initEuroFormat(db: Db): void {
  initFiba(db);
  const v = getSetting(db, KEY);
  if (v) { setEuroV3From(Number(v)); return; }
  const u = db.rows<{ s: number }>('SELECT game_season AS s FROM universe')[0];
  if (!u) { setEuroV3From(Infinity); return; }
  const started = db.rows('SELECT 1 FROM comp_group WHERE season = ? LIMIT 1', [u.s]).length > 0 || db.rows("SELECT 1 FROM game WHERE season = ? AND stage = 'grupos' LIMIT 1", [u.s]).length > 0;
  const from = started ? u.s + 1 : u.s;
  setSetting(db, KEY, String(from));
  setEuroV3From(from);
}
/** v0.19: parones de selecciones desde la temporada siguiente en partidas ya empezadas (desde el principio en las nuevas). */
function initFiba(db: Db): void {
  const v = getSetting(db, 'cal.fibafrom');
  if (v) { setFibaFrom(Number(v)); return; }
  const u = db.rows<{ s: number; day: number }>('SELECT game_season AS s, game_day AS day FROM universe')[0];
  if (!u) { setFibaFrom(Infinity); return; }
  const started = db.rows("SELECT 1 FROM game WHERE season = ? LIMIT 1", [u.s]).length > 0;
  const from = started ? u.s + 1 : u.s;
  setSetting(db, 'cal.fibafrom', String(from));
  setFibaFrom(from);
}
/** Partida nueva: el formato real desde su primera temporada. */
export function newUniverseEuroFormat(db: Db, season: number): void {
  if (!getSetting(db, 'cal.fibafrom')) setSetting(db, 'cal.fibafrom', String(season));
  setFibaFrom(Number(getSetting(db, 'cal.fibafrom')));
  if (!getSetting(db, KEY)) setSetting(db, KEY, String(season));
  setEuroV3From(Number(getSetting(db, KEY)));
}

/** Clubes extranjeros que faltan en partidas creadas con la lista antigua (plantillas generadas). */
export function ensureEuroClubs(db: Db, season: number, seed: number): void {
  const have = new Set(db.rows<{ short: string; country: string }>("SELECT short, country FROM club WHERE country NOT IN ('ES', 'US')").map((c) => `${c.short}|${c.country}`));
  const missing = FOREIGN_CLUBS.filter((f) => !have.has(`${f.short}|${f.country}`));
  if (!missing.length) return;
  const rng = new Rng(mixSeed(seed, 17017 + season));
  const used = new Set(db.rows<{ name: string }>('SELECT name FROM player').map((p) => p.name));
  let id = Number(db.rows<{ m: number }>('SELECT MAX(id) AS m FROM club')[0]!.m);
  for (const f of missing) {
    id++;
    db.exec('INSERT INTO club (id, name, short, city, country, reputation, budget, competition_id, cash, colors, facilities, scouting, training) VALUES (?,?,?,?,?,?,?,NULL,0,?,?,?,?)', [
      id, f.name, f.short, f.city, f.country, Math.round(60 + f.strength * 6), 0, JSON.stringify(f.colors), Math.max(2, Math.min(5, 3 + Math.round(f.strength / 2))), 3, '{"focus":"equilibrado","intensity":"normal"}',
    ]);
    genRoster(db, id, f, season, rng, used);
  }
}

function genRoster(db: Db, id: number, f: (typeof FOREIGN_CLUBS)[number], season: number, rng: Rng, used: Set<string>) {
  const nums = new Set<number>();
  const roster = generateRoster(rng, { tier: 1, season, strength: f.strength, used });
  const local = hasNamePool(f.country) ? f.country : null;
  for (const p of roster) {
    if (local && rng.chance(0.5)) {
      used.delete(p.name);
      p.nationality = local;
      p.name = makeName(rng, local, used);
    }
  }
  for (const p of roster) insertPlayer(db, p, id, freeNumber(rng, nums), season);
}

/**
 * v0.18: en la 0.17 el FC Porto se llamaba «POR» como los Portland Trail Blazers y, en partidas nuevas con plantillas
 * reales, se quedaba una copia de la plantilla de los Blazers. Se cambia el nombre corto y, si es así, se le da una
 * plantilla inventada.
 */
export function fixPorto(db: Db): void {
  const c = db.rows<{ id: number }>("SELECT id FROM club WHERE short = 'POR' AND country = 'PT'")[0];
  if (!c) return;
  db.exec("UPDATE club SET short = 'FCP' WHERE id = ?", [c.id]);
  const dup = db.rows<{ id: number }>(
    "SELECT p.id FROM player p WHERE p.club_id = ? AND p.name IN (SELECT q.name FROM player q JOIN club k ON k.id = q.club_id WHERE k.short = 'POR' AND k.country = 'US')",
    [c.id],
  );
  if (dup.length < 4) return;
  const u = db.rows<{ s: number; seed: number }>('SELECT game_season AS s, seed FROM universe')[0]!;
  const ids = db.rows<{ id: number }>('SELECT id FROM player WHERE club_id = ?', [c.id]).map((r) => r.id);
  // Las copias se retiran (se queda su historial de partidos).
  for (const id of ids) {
    for (const t of ['contract', 'lineup', 'precontract']) db.exec(`DELETE FROM ${t} WHERE player_id = ?`, [id]);
    db.exec('UPDATE player SET club_id = NULL, retired = 1 WHERE id = ?', [id]);
  }
  const f = FOREIGN_CLUBS.find((x) => x.short === 'FCP')!;
  const used = new Set(db.rows<{ name: string }>('SELECT name FROM player').map((p) => p.name));
  genRoster(db, c.id, f, u.s, new Rng(mixSeed(u.seed, 4242)), used);
}

const LICENSES = ['RMA', 'FCB', 'BAS', 'VBC'];
/** Equipos de cada competición: 4 españoles con licencia en la EuroLeague, los 4 siguientes de la ACB a la EuroCup y otros 4 a la Champions. */
function members(db: Db, season: number, prevAcb: number[]): Record<number, number[]> {
  const acb = db.rows<{ id: number; short: string; reputation: number }>('SELECT id, short, reputation FROM club WHERE competition_id = 1 ORDER BY reputation DESC');
  const order = [...acb].sort((a, b) => {
    const ia = prevAcb.indexOf(a.id);
    const ib = prevAcb.indexOf(b.id);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || b.reputation - a.reputation;
  });
  const el = acb.filter((c) => LICENSES.includes(c.short)).map((c) => c.id);
  for (const c of acb) if (el.length < 4 && !el.includes(c.id)) el.push(c.id);
  const rest = order.filter((c) => !el.includes(c.id)).map((c) => c.id);
  const out: Record<number, number[]> = { 4: el, 5: rest.slice(0, 4), 6: rest.slice(4, 8) };
  // Por nombre corto y país (en las ligas extranjeras hay clubes con el mismo nombre corto que uno de la NBA).
  for (const f of db.rows<{ id: number; short: string; name: string; country: string }>("SELECT id, short, name, country FROM club WHERE country NOT IN ('ES', 'US')")) {
    const def = FOREIGN_CLUBS.find((x) => x.short === f.short && x.country === f.country) ?? EURO_FROM_LEAGUES.find((x) => x.name === f.name && x.country === f.country);
    if (def && !out[def.comp]!.includes(f.id)) out[def.comp]!.push(f.id);
  }
  const move = (id: number, to: number | null) => {
    for (const k of [4, 5, 6]) out[k] = out[k]!.filter((x) => x !== id);
    if (to) out[to]!.push(id);
  };
  // v0.21: el campeón de la EuroCup juega la EuroLeague la temporada siguiente.
  const ec = db.rows<{ c: number | null }>('SELECT champion_id AS c FROM season_result WHERE season = ? AND competition_id = 5', [season - 1])[0]?.c;
  if (ec) move(ec, 4);
  // v0.21: los clubes de NBA Europe dejan las competiciones de la EuroLeague y de la FIBA.
  for (const id of nbaeMembers(db, season)) move(id, null);
  // v0.21: tu elección al acabar la temporada (entre las que te correspondían).
  const u = db.rows<{ u: number | null }>('SELECT user_club_id AS u FROM universe')[0]?.u ?? null;
  const ch = getSetting(db, `euro.choice.${season}`);
  if (u && ch !== null && !nbaeMembers(db, season).includes(u)) move(u, Number(ch) || null);
  return out;
}

/** Plazas protegidas de la EuroLeague (licencias, campeón de la EuroCup y tu club si la eligió). */
function elKeep(db: Db, season: number, ids: number[]): Set<number> {
  const lic = new Set(db.rows<{ id: number }>(`SELECT id FROM club WHERE short IN (${LICENSES.map(() => '?').join(',')}) AND competition_id = 1`, LICENSES).map((r) => r.id));
  const ec = db.rows<{ c: number | null }>('SELECT champion_id AS c FROM season_result WHERE season = ? AND competition_id = 5', [season - 1])[0]?.c;
  const u = db.rows<{ u: number | null }>('SELECT user_club_id AS u FROM universe')[0]?.u ?? null;
  return new Set(ids.filter((id) => lic.has(id) || id === ec || id === u));
}

/**
 * v0.21: competiciones europeas que puede jugar tu club la temporada que viene, según sus resultados:
 *  - EuroLeague: licencia, campeón de la EuroCup o invitación (2 primeros de la liga regular de la ACB).
 *  - EuroCup: hasta el 10º de la ACB o campeón de la Champions.
 *  - Champions (FIBA): hasta el 14º de la ACB.
 *  - Ninguna: siempre.
 */
export function euroOptions(db: Db, clubId: number, season: number): { comp: number; name: string; why: string }[] {
  const acb = standings(db, season, 1).map((r) => r.club_id);
  const pos = acb.indexOf(clubId) + 1;
  const short = db.rows<{ s: string; c: number | null }>('SELECT short AS s, competition_id AS c FROM club WHERE id = ?', [clubId])[0];
  if (!short || short.c !== 1 || pos === 0) return [];
  const champ = (comp: number) => db.rows<{ c: number | null }>('SELECT champion_id AS c FROM season_result WHERE season = ? AND competition_id = ?', [season, comp])[0]?.c === clubId;
  const out: { comp: number; name: string; why: string }[] = [];
  if (LICENSES.includes(short.s)) out.push({ comp: 4, name: 'EuroLeague', why: 'tienes licencia' });
  else if (champ(5)) out.push({ comp: 4, name: 'EuroLeague', why: 'campeón de la EuroCup' });
  else if (pos <= 2) out.push({ comp: 4, name: 'EuroLeague', why: `invitación por acabar ${pos}º en la ACB` });
  if (pos <= 10 || champ(6)) out.push({ comp: 5, name: 'EuroCup', why: champ(6) ? 'campeón de la Champions' : `${pos}º en la ACB` });
  if (pos <= 14) out.push({ comp: 6, name: 'Basketball Champions League (FIBA)', why: `${pos}º en la ACB; la vía de la FIBA (y de NBA Europe)` });
  out.push({ comp: 0, name: 'Ninguna', why: 'solo Liga y Copa' });
  return out;
}
/** Para la portada al acabar la temporada: lo que puedes elegir y lo ya elegido. */
export function euroChoiceInfo(db: Db, clubId: number) {
  const u = db.rows<{ s: number; phase: string }>('SELECT game_season AS s, phase FROM universe')[0]!;
  if (u.phase !== 'fin') return null;
  const ch = getSetting(db, `euro.choice.${u.s + 1}`);
  const offer = nbaeOffer(db, clubId, u.s);
  const acc = getSetting(db, `nbae.accept.${u.s + 1}`);
  return { options: euroOptions(db, clubId, u.s), chosen: ch === null ? null : Number(ch), nbae: offer, nbaeAnswer: acc === null ? null : acc === '1', permanent: isPermanent(db, clubId) && u.s + 1 >= NBAE_START };
}
export function chooseEuro(db: Db, clubId: number, comp: number): { ok: boolean; message: string } {
  const u = db.rows<{ s: number; phase: string }>('SELECT game_season AS s, phase FROM universe')[0]!;
  if (u.phase !== 'fin') return { ok: false, message: 'Se elige al acabar la temporada.' };
  const opt = euroOptions(db, clubId, u.s).find((o) => o.comp === comp);
  if (!opt) return { ok: false, message: 'Esa competición no te corresponde por resultados.' };
  setSetting(db, `euro.choice.${u.s + 1}`, String(comp));
  return { ok: true, message: comp ? `La temporada que viene jugarás la ${opt.name}.` : 'La temporada que viene no jugarás en Europa.' };
}

export function clubLevel(db: Db, clubId: number, season: number): number {
  return Number(db.rows<{ l: number | null }>(
    `SELECT AVG(ovr) AS l FROM (SELECT a.ovr FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ?
     WHERE p.club_id = ? AND p.retired = 0 ORDER BY a.ovr DESC LIMIT 8)`,
    [season, clubId],
  )[0]?.l ?? 50);
}

/** Reparte por bombos (serpiente) en n grupos con nombre. */
function draw(db: Db, season: number, teams: number[], names: string[]): Record<string, number[]> {
  const sorted = [...teams].sort((a, b) => clubLevel(db, b, season) - clubLevel(db, a, season));
  const g: Record<string, number[]> = Object.fromEntries(names.map((n) => [n, []]));
  sorted.forEach((t, i) => {
    const row = Math.floor(i / names.length);
    const k = i % names.length;
    g[names[row % 2 ? names.length - 1 - k : k]!]!.push(t);
  });
  return g;
}

function insertGroupGames(db: Db, season: number, comp: number, ids: number[], days: number[], roundOffset: number, rng: Rng) {
  for (const [d, h, a] of roundRobin(ids, rng)) {
    const r = d + roundOffset;
    db.exec("INSERT INTO game (season, competition_id, stage, day, round, home_id, away_id, seed, status) VALUES (?,?, 'grupos', ?,?,?,?,?, 'pendiente')", [season, comp, days[r]!, r, h, a, rng.int(1, 2 ** 31 - 1)]);
  }
}

/** Sorteo y calendario de la fase regular de las tres competiciones con el formato real. */
export function scheduleEuropeV3(db: Db, season: number, seed: number, prevAcb: number[]): void {
  ensureEuroClubs(db, season, seed);
  const cal = seasonCalendar(season).v3!;
  const rng = new Rng(mixSeed(seed, season * 13 + 5));
  const m = members(db, season, prevAcb);
  const spec: Record<number, { groups: string[]; size: number }> = { 4: { groups: ['A'], size: 20 }, 5: { groups: ['A', 'B', 'C', 'D'], size: 32 }, 6: { groups: ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'], size: 32 } };
  // v0.21: si sobran equipos en la EuroLeague, bajan a la EuroCup los de menos nivel (sin tocar las plazas protegidas).
  if (m[4]!.length > spec[4]!.size) {
    const keep = elKeep(db, season, m[4]!);
    const rest = m[4]!.filter((x) => !keep.has(x)).sort((a, b) => clubLevel(db, b, season) - clubLevel(db, a, season));
    const room = spec[4]!.size - keep.size;
    m[5] = [...rest.slice(room), ...m[5]!];
    m[4] = [...keep, ...rest.slice(0, room)];
  }
  const me = db.rows<{ u: number | null }>('SELECT user_club_id AS u FROM universe')[0]?.u ?? null;
  // v0.21: si faltan equipos en la EuroLeague (se han ido a NBA Europe), entran los mejores de la EuroCup (tu club no,
  // salvo que la hayas elegido).
  if (m[4]!.length < spec[4]!.size) {
    const up = m[5]!.filter((x) => x !== me).sort((a, b) => clubLevel(db, b, season) - clubLevel(db, a, season)).slice(0, spec[4]!.size - m[4]!.length);
    m[4] = [...m[4]!, ...up];
    m[5] = m[5]!.filter((x) => !up.includes(x));
  }
  // v0.23: y los huecos de la EuroCup se cubren con los mejores de la Champions, y los de la Champions con los mejores
  // clubes de las ligas europeas (y la ACB) que no juegan ninguna competición europea ni NBA Europe.
  if (m[5]!.length < spec[5]!.size) {
    const up = m[6]!.filter((x) => x !== me).sort((a, b) => clubLevel(db, b, season) - clubLevel(db, a, season)).slice(0, spec[5]!.size - m[5]!.length);
    m[5] = [...m[5]!, ...up];
    m[6] = m[6]!.filter((x) => !up.includes(x));
  }
  if (m[6]!.length < spec[6]!.size) {
    const taken = new Set([...m[4]!, ...m[5]!, ...m[6]!, ...nbaeMembers(db, season)]);
    if (me !== null) taken.add(me);
    const free = db.rows<{ id: number }>('SELECT id FROM club WHERE competition_id IN (1, 7, 8, 9, 10, 11)').map((r) => r.id).filter((x) => !taken.has(x))
      .sort((a, b) => clubLevel(db, b, season) - clubLevel(db, a, season)).slice(0, spec[6]!.size - m[6]!.length);
    m[6] = [...m[6]!, ...free];
  }
  // v0.21: NBA Europe.
  const nb = nbaeMembers(db, season);
  if (nb.length >= 4 && cal[NBAE]) {
    for (const id of nb) db.exec('INSERT INTO comp_group VALUES (?,?,?,?)', [season, NBAE, id, 'A']);
    insertGroupGames(db, season, NBAE, nb, cal[NBAE]!.groups, 0, rng);
  }
  for (const comp of [4, 5, 6]) {
    const sp = spec[comp]!;
    // Tu club nunca se queda fuera por sorteo.
    const pool = m[comp]!;
    const teams = [...pool.filter((x) => x === me), ...rng.shuffle(pool.filter((x) => x !== me))].slice(0, sp.size);
    if (teams.length < sp.groups.length * 2) continue;
    const groups = draw(db, season, teams, sp.groups);
    for (const [g, ids] of Object.entries(groups)) {
      for (const id of ids) db.exec('INSERT INTO comp_group VALUES (?,?,?,?)', [season, comp, id, g]);
      insertGroupGames(db, season, comp, ids, cal[comp]!.groups, 0, rng);
    }
  }
}

/* ───────────── Clasificaciones ───────────── */

/** Grupos de octavos de la Champions (no caben en comp_group: cada club está una vez por competición). */
export function phase2Groups(db: Db, season: number, comp: number): Record<string, number[]> | null {
  const v = getSetting(db, `euro.g2.${season}.${comp}`);
  return v ? (JSON.parse(v) as Record<string, number[]>) : null;
}
/** Jornadas de la primera fase de la Champions con el formato nuevo. */
export const BCL_P1_ROUNDS = 6;

export function tableOf(db: Db, season: number, comp: number, ids: number[], minRound: number, maxRound: number): StandingRow[] {
  if (!ids.length) return [];
  const ph = ids.map(() => '?').join(',');
  return db.rows<StandingRow>(
    `SELECT c.id AS club_id, c.name, c.short,
       COUNT(g.id) AS gp,
       COALESCE(SUM(CASE WHEN (g.home_id = c.id AND g.home_pts > g.away_pts) OR (g.away_id = c.id AND g.away_pts > g.home_pts) THEN 1 ELSE 0 END), 0) AS w,
       COALESCE(SUM(CASE WHEN (g.home_id = c.id AND g.home_pts < g.away_pts) OR (g.away_id = c.id AND g.away_pts < g.home_pts) THEN 1 ELSE 0 END), 0) AS l,
       COALESCE(SUM(CASE WHEN g.home_id = c.id THEN g.home_pts ELSE g.away_pts END), 0) AS pf,
       COALESCE(SUM(CASE WHEN g.home_id = c.id THEN g.away_pts ELSE g.home_pts END), 0) AS pa
     FROM club c
     LEFT JOIN game g ON g.season = ? AND g.competition_id = ? AND g.stage = 'grupos' AND g.status = 'jugado' AND (g.home_id = c.id OR g.away_id = c.id) AND g.round BETWEEN ? AND ?
     WHERE c.id IN (${ph})
     GROUP BY c.id ORDER BY w DESC, (pf - pa) DESC, pf DESC`,
    [season, comp, minRound, maxRound, ...ids],
  );
}

/* ───────────── Eliminatorias ───────────── */

type S = { id: number; round: number; slot: number; high_id: number; low_id: number; high_seed: number; low_seed: number; best_of: number; high_wins: number; low_wins: number; winner_id: number | null };
const BEST_OF: Record<number, number[]> = { 4: [1, 1, 5, 1, 1], 5: [3, 3, 3, 3], 6: [3, 3, 1, 1], 14: [5, 1, 1] };

/** Nombre de cada ronda con el formato real. */
export function roundNameV3(comp: number, round: number): string {
  if (comp === 4) return ['Play-in', 'Play-in (2º partido)', 'Cuartos', 'Semifinales', 'Final'][round - 1] ?? `Ronda ${round}`;
  if (comp === 5) return ['Octavos', 'Cuartos', 'Semifinales', 'Final'][round - 1] ?? `Ronda ${round}`;
  if (comp === 14) return ['Cuartos', 'Semifinales', 'Final'][round - 1] ?? `Ronda ${round}`;
  return ['Play-in', 'Cuartos', 'Semifinales', 'Final'][round - 1] ?? `Ronda ${round}`;
}
export const ROUNDS_V3: Record<number, number> = { 4: 5, 5: 4, 6: 4, 14: 3 };

function addSeries(db: Db, season: number, comp: number, round: number, pairs: [number, number, number, number][]) {
  pairs.forEach(([hi, hs, lo, ls], slot) => {
    db.exec('INSERT INTO playoff_series (season, competition_id, round, slot, high_id, low_id, high_seed, low_seed, best_of) VALUES (?,?,?,?,?,?,?,?,?)', [season, comp, round, slot, hi, lo, hs, ls, BEST_OF[comp]![round - 1] ?? 1]);
  });
}

/** Partidos que faltan de las series vivas: el partido g de la ronda k va el día ko[k][g]. */
function scheduleGames(db: Db, season: number, comp: number, after: number, seed: number) {
  const cal = seasonCalendar(season).v3![comp]!;
  const all = db.rows<S>('SELECT * FROM playoff_series WHERE season = ? AND competition_id = ? AND winner_id IS NULL', [season, comp]);
  const rng = new Rng(mixSeed(seed, season * 100 + after + comp * 7));
  for (const s of all) {
    if (db.rows('SELECT 1 FROM game WHERE series_id = ? AND status = ?', [s.id, 'pendiente']).length) continue;
    const played = s.high_wins + s.low_wins;
    const days = cal.ko[s.round - 1] ?? [];
    const day = days[played] ?? days.find((d) => d > after) ?? after + 1;
    const highHome = s.best_of === 3 ? played !== 1 : s.best_of === 5 ? played <= 1 || played === 4 : true;
    db.exec("INSERT INTO game (season, competition_id, stage, day, series_id, home_id, away_id, seed, status) VALUES (?,?, 'eliminatoria', ?,?,?,?,?, 'pendiente')", [
      season, comp, Math.max(day, after + 1), s.id, highHome ? s.high_id : s.low_id, highHome ? s.low_id : s.high_id, rng.int(1, 2 ** 31 - 1),
    ]);
  }
}

const pending = (db: Db, season: number, comp: number, where: string) => db.rows<{ n: number }>(`SELECT COUNT(*) AS n FROM game WHERE season = ? AND competition_id = ? AND status = 'pendiente' AND ${where}`, [season, comp])[0]!.n;

/** Lo que pasa en Europa después de jugar un día (formato real). Devuelve noticias. */
export function afterDayEuroV3(db: Db, season: number, day: number, seed: number): string[] {
  const ev: string[] = [];
  const names = new Map(db.rows<{ id: number; name: string }>("SELECT id, name FROM club WHERE country <> 'ES' OR competition_id IN (1, 2)").map((c) => [c.id, c.name]));
  for (const comp of [4, 5, 6, 14]) {
    const anyGroup = db.rows("SELECT 1 FROM game WHERE season = ? AND competition_id = ? AND stage = 'grupos' LIMIT 1", [season, comp]).length > 0;
    if (!anyGroup) continue;
    if (db.rows('SELECT 1 FROM season_result WHERE season = ? AND competition_id = ? AND champion_id IS NOT NULL', [season, comp]).length) continue;
    const all = db.rows<S>('SELECT * FROM playoff_series WHERE season = ? AND competition_id = ? ORDER BY round, slot', [season, comp]);
    const cname = COMP_INFO[comp]!.name;
    if (!all.length) {
      // Primera fase terminada: primeras eliminatorias.
      if (pending(db, season, comp, "stage = 'grupos'")) continue;
      const grp = (g: string) => {
        const ids = db.rows<{ club_id: number }>('SELECT club_id FROM comp_group WHERE season = ? AND competition_id = ? AND grp = ?', [season, comp, g]).map((r) => r.club_id);
        return tableOf(db, season, comp, ids, 0, comp === 6 ? BCL_P1_ROUNDS : 99).map((r) => r.club_id);
      };
      if (comp === 14) {
        const t = grp('A');
        if (t.length < 8) continue;
        db.exec('INSERT OR REPLACE INTO season_result (season, competition_id, regular_first_id) VALUES (?,?,?)', [season, comp, t[0]!]);
        addSeries(db, season, comp, 1, [[t[0]!, 1, t[7]!, 8], [t[3]!, 4, t[4]!, 5], [t[1]!, 2, t[6]!, 7], [t[2]!, 3, t[5]!, 6]]);
        ev.push(`${cname}: termina la liga regular; ${names.get(t[0]!)} acaba primero y los 8 primeros juegan los cuartos.`);
      } else if (comp === 4) {
        const t = grp('A');
        if (t.length < 10) continue;
        db.exec('INSERT OR REPLACE INTO season_result (season, competition_id, regular_first_id) VALUES (?,?,?)', [season, comp, t[0]!]);
        addSeries(db, season, comp, 1, [[t[6]!, 7, t[7]!, 8], [t[8]!, 9, t[9]!, 10]]);
        ev.push(`${cname}: termina la liga regular. ${names.get(t[0]!)} acaba primero; ${t.slice(6, 10).map((x) => names.get(x)).join(', ')} van al play-in.`);
      } else if (comp === 5) {
        const g = ['A', 'B', 'C', 'D'].map(grp);
        if (g.some((x) => x.length < 4)) continue;
        const [A, B, C, D] = g as [number[], number[], number[], number[]];
        addSeries(db, season, comp, 1, [[A[0]!, 1, B[3]!, 8], [B[1]!, 4, A[2]!, 5], [C[0]!, 1, D[3]!, 8], [D[1]!, 4, C[2]!, 5], [B[0]!, 1, A[3]!, 8], [A[1]!, 4, B[2]!, 5], [D[0]!, 1, C[3]!, 8], [C[1]!, 4, D[2]!, 5]]);
        ev.push(`${cname}: se cierra la fase de grupos; 16 equipos a octavos.`);
      } else {
        const g = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'].map(grp);
        if (g.some((x) => x.length < 3)) continue;
        const pairs: [number, number, number, number][] = [];
        for (let k = 0; k < 8; k += 2) {
          const [X, Y] = [g[k]!, g[k + 1]!];
          pairs.push([X[1]!, 2, Y[2]!, 3], [Y[1]!, 2, X[2]!, 3]);
        }
        addSeries(db, season, comp, 1, pairs);
        setSetting(db, `euro.w1.${season}.${comp}`, JSON.stringify(g.map((x) => x[0]!)));
        ev.push(`${cname}: se cierra la primera fase; los primeros de grupo, directos a los grupos de octavos; segundos y terceros, al play-in.`);
      }
      scheduleGames(db, season, comp, day, seed);
      continue;
    }
    if (pending(db, season, comp, "stage = 'eliminatoria'")) continue;
    const round = Math.max(...all.map((s) => s.round));
    const cur = all.filter((s) => s.round === round);
    if (!cur.every((s) => s.winner_id)) { scheduleGames(db, season, comp, day, seed); continue; }
    const W = (s: S) => s.winner_id!;
    const L = (s: S) => (s.winner_id === s.high_id ? s.low_id : s.high_id);
    const seedOf = (s: S) => (s.winner_id === s.high_id ? s.high_seed : s.low_seed);
    if (round >= ROUNDS_V3[comp]!) {
      const f = cur[0]!;
      db.exec('INSERT OR IGNORE INTO season_result (season, competition_id) VALUES (?,?)', [season, comp]);
      db.exec('UPDATE season_result SET champion_id = ?, runner_up_id = ? WHERE season = ? AND competition_id = ?', [W(f), L(f), season, comp]);
      ev.push(`${names.get(W(f))} gana la ${cname}.`);
      continue;
    }
    // Ronda siguiente.
    if (comp === 4 && round === 1) {
      const [s78, s910] = cur as [S, S];
      addSeries(db, season, comp, 2, [[L(s78), 8, W(s910), seedOf(s910)]]);
    } else if (comp === 4 && round === 2) {
      const t = tableOf(db, season, comp, db.rows<{ club_id: number }>('SELECT club_id FROM comp_group WHERE season = ? AND competition_id = ?', [season, comp]).map((r) => r.club_id), 0, 99).map((r) => r.club_id);
      const s78 = all.find((s) => s.round === 1 && s.slot === 0)!;
      const seven = W(s78);
      const eight = W(cur[0]!);
      addSeries(db, season, comp, 3, [[t[0]!, 1, eight, 8], [t[3]!, 4, t[4]!, 5], [t[1]!, 2, seven, 7], [t[2]!, 3, t[5]!, 6]]);
      ev.push(`${cname}: ${names.get(seven)} y ${names.get(eight)} superan el play-in.`);
    } else if (comp === 6 && round === 1) {
      // Grupos de octavos.
      const g2 = phase2Groups(db, season, comp);
      if (!g2) {
        const w1 = JSON.parse(getSetting(db, `euro.w1.${season}.${comp}`) ?? '[]') as number[];
        const p = cur.map(W);
        const groups: Record<string, number[]> = { I: [w1[0]!, w1[6]!, p[2]!, p[5]!], J: [w1[1]!, w1[7]!, p[3]!, p[4]!], K: [w1[2]!, w1[4]!, p[6]!, p[1]!], L: [w1[3]!, w1[5]!, p[7]!, p[0]!] };
        setSetting(db, `euro.g2.${season}.${comp}`, JSON.stringify(groups));
        const rng = new Rng(mixSeed(seed, season * 29 + 6));
        const days = seasonCalendar(season).v3![comp]!.groups2;
        for (const ids of Object.values(groups)) insertGroupGames(db, season, comp, ids.filter((x) => x !== undefined), days, BCL_P1_ROUNDS, rng);
        ev.push(`${cname}: sorteados los grupos de octavos.`);
        continue;
      }
      if (pending(db, season, comp, "stage = 'grupos'")) continue;
      const t = (k: string) => tableOf(db, season, comp, g2[k]!, BCL_P1_ROUNDS + 1, 99).map((r) => r.club_id);
      const [I, J, K, Lg] = ['I', 'J', 'K', 'L'].map(t) as [number[], number[], number[], number[]];
      addSeries(db, season, comp, 2, [[I[0]!, 1, J[1]!, 2], [J[0]!, 1, I[1]!, 2], [K[0]!, 1, Lg[1]!, 2], [Lg[0]!, 1, K[1]!, 2]]);
      ev.push(`${cname}: se cierran los grupos de octavos.`);
    } else {
      const w = cur.map((s) => ({ id: W(s), seed: seedOf(s) }));
      const pairs: [number, number, number, number][] = [];
      for (let k = 0; k < w.length / 2; k++) {
        const [a, b] = [w[2 * k]!, w[2 * k + 1]!].sort((x, y) => x.seed - y.seed);
        pairs.push([a!.id, a!.seed, b!.id, b!.seed]);
      }
      addSeries(db, season, comp, round + 1, pairs);
      if (round + 1 === ROUNDS_V3[comp]) ev.push(`${cname}: final entre ${pairs.map((p) => names.get(p[0])).concat(pairs.map((p) => names.get(p[2]))).join(' y ')}.`);
    }
    scheduleGames(db, season, comp, day, seed);
  }
  return ev;
}

/** v0.42: qué competición europea juega un club esta temporada y si ya está eliminado (null: ninguna). */
export interface EuroStatus { comp: number; name: string; out: boolean; champion: boolean }
export function euroStatus(db: Db, clubId: number, season: number): EuroStatus | null {
  const g = db.rows<{ comp: number; pend: number }>(
    `SELECT competition_id AS comp, SUM(status = 'pendiente') AS pend FROM game
     WHERE season = ? AND competition_id IN (4, 5, 6, 14) AND (home_id = ? OR away_id = ?) GROUP BY competition_id ORDER BY pend DESC, comp LIMIT 1`,
    [season, clubId, clubId],
  )[0];
  if (!g) return null;
  const { comp } = g;
  const res = (out: boolean, champion = false): EuroStatus => ({ comp, name: COMP_INFO[comp]!.name.replace('Basketball ', ''), out, champion });
  const champ = db.rows<{ c: number | null }>('SELECT champion_id AS c FROM season_result WHERE season = ? AND competition_id = ?', [season, comp])[0]?.c ?? null;
  if (champ) return res(champ !== clubId, champ === clubId);
  if (g.pend > 0) return res(false);
  const all = db.rows<S>('SELECT * FROM playoff_series WHERE season = ? AND competition_id = ? ORDER BY round, slot', [season, comp]);
  if (!all.length) return res(false);
  const round = Math.max(...all.map((s) => s.round));
  const mine = all.filter((s) => s.high_id === clubId || s.low_id === clubId).at(-1);
  if (mine) {
    // Quien pierde el 7.º-8.º del play-in de la EuroLeague tiene otro partido.
    if (mine.winner_id && mine.winner_id !== clubId) return res(!(comp === 4 && round === 1 && mine.slot === 0));
    // Ganó su eliminatoria: sigue, salvo en la Champions si ya se han jugado los grupos de octavos y no pasó.
    return res(comp === 6 && mine.round === 1 && round > 1);
  }
  // Sin eliminatoria: solo siguen los que entran más tarde (los 6 primeros de la EuroLeague y los primeros de grupo de la Champions).
  if (comp === 4 && round < 3) {
    const ids = db.rows<{ club_id: number }>('SELECT club_id FROM comp_group WHERE season = ? AND competition_id = 4', [season]).map((r) => r.club_id);
    return res(tableOf(db, season, 4, ids, 0, 99).findIndex((r) => r.club_id === clubId) > 5);
  }
  if (comp === 6 && round < 2) return res(!(JSON.parse(getSetting(db, `euro.w1.${season}.6`) ?? '[]') as number[]).includes(clubId));
  return res(true);
}

export { euroV3 };
