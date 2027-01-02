/**
 * El mundo alrededor de la liga: Copa del Rey, competiciones europeas, clubes extranjeros, cupos,
 * cantera, ojeadores, entrenamiento, instalaciones y fichajes de la IA durante la temporada.
 *
 * Calendario de una temporada ("día" = semana):
 *  - Liga ACB y Primera FEB: jornadas 1 a 34 (día = jornada).
 *  - Competiciones europeas: dos grupos de 8 a doble vuelta en los días pares 2-28; cuartos el 30, semifinales el 32 y final el 33.
 *  - Copa del Rey: los 8 primeros de la ACB al acabar la jornada 17; cuartos el día 18, semifinales el 19 y final el 20.
 *  - Playoffs ACB: desde el día 35.
 */
import { tidyLight } from './tidy';
import { ACADEMY_LABEL, academyCost, applyLocalFormation, assignAcademies, ncaaOffers, ncaaSchools, newYouth, saveNcaaOffers, sendToNcaa, YOUTH_LEAVE_AGE } from './academy';
import { type StyleKey, STYLE_ATTRS, clubStyleAttrs } from './style';
import type { OffSystem, Tactics } from './engine';
import { addValue, styleBonus } from './squadfit';
import { addSkill, ATTRS, type AttrKey, type Attrs, POSITIONS, generatePlayer, overall, type Pos } from './attributes';
import { generateRoster } from './generate';
import { CLUB_COLORS, COMP_INFO, CUPO_RULES, FOREIGN_CLUBS, type Cupo, cupoOf, makeName, pickNationality } from './names';
import { Rng, mixSeed } from './rng';
import { type Db, bumpRevision, getSetting, setSetting, transaction, cashReason } from './schema';
import { coachWeek } from './coaches';
import { transferHeat } from './rivalry';
import { cutRound, perfIndex } from './waivers';
import { COMP, getUniverse, insertPlayer, refreshAiTactics, freeNumber, roundRobin, scheduleKnockout, standings, type StandingRow } from './season';
import { faWaitFactor, MIN_SALARY, rookieSalaryOf, addFreeAgents, addNews, askSalary, payroll, type MarketResult } from './market';
import { aiMarketDay, windowState } from './transfers';
import { agentOffersDay, agentPitchDay } from './agents';
import { aiLoans, assistantReport, updateChemistry } from './club';
import { euroV3, nextKoDay, seasonCalendar } from './calendar';
import { BCL_P1_ROUNDS, afterDayEuroV3, phase2Groups, scheduleEuropeV3, tableOf } from './europe';
import { freeAgencyRound, poachRound } from './freeagency';
import { NCAA, gleagueMoves, setupLeagues } from './leagues';
import { copaHost } from './cups';

export const EURO = [4, 5, 6] as const;
const EUROLEAGUE_LICENSES = ['RMA', 'FCB', 'BAS', 'VBC'];

/* ───────────── Cupos ───────────── */

export function cupoCounts(db: Db, clubId: number): Record<Cupo, number> {
  const out: Record<Cupo, number> = { NAC: 0, COM: 0, EXT: 0 };
  for (const p of db.rows<{ nationality: string }>('SELECT nationality FROM player WHERE club_id = ? AND retired = 0', [clubId])) out[cupoOf(p.nationality)]++;
  return out;
}
export function isSpanishClub(db: Db, clubId: number): boolean {
  return db.rows<{ country: string }>('SELECT country FROM club WHERE id = ?', [clubId])[0]?.country === 'ES';
}
/**
 * ¿Puede entrar este jugador sin romper los cupos? Desde la v0.9 se pueden fichar más de 2 extracomunitarios:
 * el límite es de convocatoria (2 por partido en ACB, FEB y Copa; sin límite en Europa). Para no llenar la
 * plantilla de jugadores que no pueden jugar en la liga, la IA no pasa de 3.
 */
export function cupoAllowsIn(db: Db, clubId: number, nationality: string): string | null {
  if (!isSpanishClub(db, clubId)) return null;
  const c = cupoCounts(db, clubId);
  const user = db.rows<{ u: number | null }>('SELECT user_club_id AS u FROM universe')[0]?.u ?? null;
  // v0.21: en la ACB solo se convocan 2, pero quien juega la EuroLeague o NBA Europe (sin límite allí) tiene más en la
  // plantilla, como en la realidad: la IA llega a 5; el resto de clubes, a 3. Tu club decide sin tope.
  const big = db.rows("SELECT 1 FROM comp_group WHERE club_id = ? AND competition_id IN (4, 14) AND season = (SELECT game_season FROM universe)", [clubId]).length > 0;
  if (cupoOf(nationality) === 'EXT' && clubId !== user && c.EXT >= CUPO_RULES.maxExt + (big ? 3 : 1)) return 'Ya tiene suficientes extracomunitarios.';
  return null;
}
const nationalKid = (db: Db, clubId: number, season: number) => db.rows<{ id: number; nationality: string }>(
  'SELECT p.id, p.nationality FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ? WHERE p.youth = ? AND p.club_id IS NULL AND p.retired = 0 AND ? - p.birth_year >= 17 ORDER BY a.ovr DESC',
  [season, clubId, season]).find((x) => cupoOf(x.nationality) === 'NAC')?.id ?? null;
/** v0.33: ¿podría reponer a un nacional (canterano o agente libre)? */
export function canRefillNationals(db: Db, clubId: number): boolean {
  const u = getUniverse(db)!;
  if (nationalKid(db, clubId, u.game_season)) return true;
  return db.rows<{ nationality: string }>('SELECT nationality FROM player WHERE club_id IS NULL AND retired = 0 AND youth = 0').some((x) => cupoOf(x.nationality) === 'NAC');
}
/**
 * v0.19: un club de la IA que se queda por debajo del mínimo de nacionales (por vender o ceder a uno) ficha enseguida
 * al mejor nacional libre que pueda pagar. Así puede vender nacionales como en la realidad (el mínimo es para jugar).
 */
export function aiRefillNationals(db: Db, clubId: number): string | null {
  const u = getUniverse(db)!;
  if (clubId === u.user_club_id || !isSpanishClub(db, clubId)) return null;
  if (cupoCounts(db, clubId).NAC >= CUPO_RULES.minNac) return null;
  // v0.33: primero, el mejor canterano nacional de 17 años o más.
  const kid = nationalKid(db, clubId, u.game_season);
  if (kid) { const r = promoteYouth(db, kid, clubId); if (r.ok) return r.message; }
  const msg = aiSignFreeAgent(db, clubId, u.game_season, u.game_season + 1, new Rng(mixSeed(u.seed, clubId * 31 + u.game_day)), true);
  if (msg) addNews(db, 'fichaje', msg, clubId);
  return msg;
}
/** ¿Puede salir este jugador sin quedarse por debajo del mínimo de nacionales? (v0.19: solo se aplica a tu club.) */
export function cupoAllowsOut(db: Db, clubId: number, nationality: string): string | null {
  if (!isSpanishClub(db, clubId)) return null;
  if (clubId !== (db.rows<{ u: number | null }>('SELECT user_club_id AS u FROM universe')[0]?.u ?? null)) return null;
  const c = cupoCounts(db, clubId);
  if (cupoOf(nationality) === 'NAC' && c.NAC <= CUPO_RULES.minNac) return `Necesitas al menos ${CUPO_RULES.minNac} jugadores nacionales.`;
  return null;
}
/** Ajusta una plantilla generada para que cumpla los cupos: cambia nacionalidad (y nombre) a los que sobran. */
export function fixRosterCupos<T extends { nationality: string; name: string }>(rng: Rng, roster: T[], used: Set<string>): void {
  let ext = 0;
  for (const p of roster) {
    if (cupoOf(p.nationality) === 'EXT') {
      ext++;
      if (ext > CUPO_RULES.maxExt) {
        used.delete(p.name);
        p.nationality = rng.chance(0.5) ? 'ES' : rng.pick(['FR', 'LT', 'IT', 'SN']);
        p.name = makeName(rng, p.nationality, used);
      }
    }
  }
  let nac = roster.filter((p) => p.nationality === 'ES').length;
  for (const p of [...roster].reverse()) {
    if (nac >= CUPO_RULES.minNac + 1) break;
    if (p.nationality !== 'ES') {
      used.delete(p.name);
      p.nationality = 'ES';
      p.name = makeName(rng, 'ES', used);
      nac++;
    }
  }
}

/* ───────────── Clubes extranjeros, competiciones y colores ───────────── */

/**
 * Prepara lo que falte del mundo (también en partidas de versiones anteriores): competiciones nuevas,
 * colores, instalaciones, ojeadores, clubes extranjeros con plantilla y cantera. Sin transacción propia.
 */
export function setupWorld(db: Db): void {
  const u = getUniverse(db);
  if (!u) return;
  for (const [id, c] of Object.entries(COMP_INFO)) {
    db.exec('INSERT OR IGNORE INTO competition (id, name, short, kind, country, tier) VALUES (?,?,?,?,?,?)', [Number(id), c.name, c.short, c.kind, Number(id) <= 3 ? 'ES' : null, null]);
  }
  for (const c of db.rows<{ id: number; short: string; reputation: number; colors: string | null }>('SELECT id, short, reputation, colors FROM club')) {
    if (!c.colors) db.exec('UPDATE club SET colors = ? WHERE id = ?', [JSON.stringify(CLUB_COLORS[c.short] ?? ['#444444', '#ffffff', '#999999']), c.id]);
  }
  db.exec("UPDATE club SET facilities = MAX(1, MIN(5, CAST(reputation / 20 AS INTEGER))), scouting = MAX(1, MIN(4, CAST(reputation / 30 AS INTEGER))) WHERE training IS NULL");
  db.exec(`UPDATE club SET training = '{"focus":"equilibrado","intensity":"normal"}' WHERE training IS NULL`);
  const foreign = db.rows<{ n: number }>("SELECT COUNT(*) AS n FROM club WHERE country <> 'ES'")[0]!.n;
  if (!foreign) {
    const rng = new Rng(mixSeed(u.seed, 777));
    const used = new Set(db.rows<{ name: string }>('SELECT name FROM player').map((p) => p.name));
    let id = Number(db.rows<{ m: number }>('SELECT MAX(id) AS m FROM club')[0]!.m);
    for (const f of FOREIGN_CLUBS) {
      id++;
      db.exec('INSERT INTO club (id, name, short, city, country, reputation, budget, competition_id, cash, colors, facilities, scouting, training) VALUES (?,?,?,?,?,?,?,NULL,0,?,?,?,?)', [
        id, f.name, f.short, f.city, f.country, Math.round(60 + f.strength * 6), 0, JSON.stringify(f.colors), Math.max(2, Math.min(5, 3 + Math.round(f.strength / 2))), 3, '{"focus":"equilibrado","intensity":"normal"}',
      ]);
      const nums = new Set<number>();
      const roster = generateRoster(rng, { tier: 1, season: u.game_season, strength: f.strength, used });
      // Mitad de la plantilla del país del club; el resto, internacional.
      for (const p of roster) {
        if (rng.chance(0.5)) {
          used.delete(p.name);
          p.nationality = f.country;
          p.name = makeName(rng, f.country, used);
        }
      }
      for (const p of roster) insertPlayer(db, p, id, freeNumber(rng, nums), u.game_season);
    }
  }
  // Ligas extranjeras, NBA y NCAA (simulación rápida).
  setupLeagues(db);
  // Cantera inicial de los clubes españoles (v0.20: de 15 a 19 años, según el nivel de su cantera).
  assignAcademies(db);
  if (!db.rows<{ n: number }>('SELECT COUNT(*) AS n FROM player WHERE youth > 0')[0]!.n) {
    const rng = new Rng(mixSeed(u.seed, 991));
    for (const c of db.rows<{ id: number; scouting: number; competition_id: number; academy: number }>("SELECT id, scouting, competition_id, academy FROM club WHERE country = 'ES'")) {
      const n = 2 + Math.ceil((c.academy || 2) / 2);
      for (let k = 0; k < n; k++) addYouth(db, rng, c.id, c.competition_id ?? 2, c.scouting, u.game_season, rng.int(15, 19));
    }
  }
}

/** Equipos de cada competición europea: licencias fijas en la EuroLeague y el resto según la última clasificación de la ACB. */
function euroMembers(db: Db, season: number): Record<number, number[]> {
  const prev = standings(db, season - 1, COMP.ACB).map((r) => r.club_id);
  const acb = db.rows<{ id: number; short: string; reputation: number }>('SELECT id, short, reputation FROM club WHERE competition_id = 1 ORDER BY reputation DESC');
  const order = [...acb].sort((a, b) => {
    const ia = prev.indexOf(a.id);
    const ib = prev.indexOf(b.id);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || b.reputation - a.reputation;
  });
  const el = acb.filter((c) => EUROLEAGUE_LICENSES.includes(c.short)).map((c) => c.id);
  // Si los nombres cortos no coinciden (universo importado), las licencias van a los de más reputación.
  for (const c of acb) if (el.length < 4 && !el.includes(c.id)) el.push(c.id);
  const rest = order.filter((c) => !el.includes(c.id)).map((c) => c.id);
  const out: Record<number, number[]> = { 4: el, 5: rest.slice(0, 4), 6: rest.slice(4, 8) };
  for (const f of db.rows<{ id: number; short: string; country: string }>("SELECT id, short, country FROM club WHERE country NOT IN ('ES', 'US')")) {
    const def = FOREIGN_CLUBS.find((x) => x.short === f.short && x.country === f.country);
    if (def) out[def.comp]!.push(f.id);
  }
  return out;
}

/** Grupos y calendario de las tres competiciones europeas (días pares 2-28). */
export function scheduleEurope(db: Db, season: number, seed: number): void {
  if (db.rows<{ n: number }>('SELECT COUNT(*) AS n FROM comp_group WHERE season = ?', [season])[0]!.n) return;
  // v0.17: formato real.
  if (euroV3(season)) { scheduleEuropeV3(db, season, seed, standings(db, season - 1, COMP.ACB).map((r) => r.club_id)); return; }
  const rng = new Rng(mixSeed(seed, season * 13 + 5));
  const members = euroMembers(db, season);
  const cal = seasonCalendar(season);
  for (const comp of EURO) {
    const teams = rng.shuffle([...members[comp]!]).slice(0, 16);
    if (teams.length < 16) continue;
    // Bombos: los dos grupos con nivel parecido.
    teams.sort((a, b) => clubLevel(db, b, season) - clubLevel(db, a, season));
    const groups: Record<string, number[]> = { A: [], B: [] };
    teams.forEach((t, i) => groups[i % 4 === 0 || i % 4 === 3 ? 'A' : 'B']!.push(t));
    for (const [g, ids] of Object.entries(groups)) {
      for (const id of ids) db.exec('INSERT INTO comp_group VALUES (?,?,?,?)', [season, comp, id, g]);
      for (const [d, h, a] of roundRobin(ids, rng)) {
        db.exec("INSERT INTO game (season, competition_id, stage, day, round, home_id, away_id, seed, status) VALUES (?,?, 'grupos', ?,?,?,?,?, 'pendiente')", [season, comp, cal.euro[d], d, h, a, rng.int(1, 2 ** 31 - 1)]);
      }
    }
  }
}

function clubLevel(db: Db, clubId: number, season: number): number {
  return Number(db.rows<{ l: number | null }>(
    `SELECT AVG(ovr) AS l FROM (SELECT a.ovr FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ?
     WHERE p.club_id = ? AND p.retired = 0 ORDER BY a.ovr DESC LIMIT 8)`,
    [season, clubId],
  )[0]?.l ?? 50);
}

export function groupStandings(db: Db, season: number, comp: number, grp: string): StandingRow[] {
  // v0.17: grupos de octavos de la Champions y primera fase (jornadas 1-6) con el formato real.
  if (euroV3(season)) {
    const g2 = phase2Groups(db, season, comp);
    if (g2?.[grp]) return tableOf(db, season, comp, g2[grp]!, BCL_P1_ROUNDS + 1, 99);
    const ids = db.rows<{ club_id: number }>('SELECT club_id FROM comp_group WHERE season = ? AND competition_id = ? AND grp = ?', [season, comp, grp]).map((r) => r.club_id);
    return tableOf(db, season, comp, ids, 0, comp === 6 ? BCL_P1_ROUNDS : 99);
  }
  return db.rows<StandingRow>(
    `SELECT c.id AS club_id, c.name, c.short,
       COUNT(g.id) AS gp,
       COALESCE(SUM(CASE WHEN (g.home_id = c.id AND g.home_pts > g.away_pts) OR (g.away_id = c.id AND g.away_pts > g.home_pts) THEN 1 ELSE 0 END), 0) AS w,
       COALESCE(SUM(CASE WHEN (g.home_id = c.id AND g.home_pts < g.away_pts) OR (g.away_id = c.id AND g.away_pts < g.home_pts) THEN 1 ELSE 0 END), 0) AS l,
       COALESCE(SUM(CASE WHEN g.home_id = c.id THEN g.home_pts ELSE g.away_pts END), 0) AS pf,
       COALESCE(SUM(CASE WHEN g.home_id = c.id THEN g.away_pts ELSE g.home_pts END), 0) AS pa
     FROM comp_group k JOIN club c ON c.id = k.club_id
     LEFT JOIN game g ON g.season = k.season AND g.competition_id = k.competition_id AND g.stage = 'grupos' AND g.status = 'jugado' AND (g.home_id = c.id OR g.away_id = c.id)
     WHERE k.season = ? AND k.competition_id = ? AND k.grp = ?
     GROUP BY c.id ORDER BY w DESC, (pf - pa) DESC, pf DESC`,
    [season, comp, grp],
  );
}

function createSeries(db: Db, season: number, comp: number, pairs: [StandingRow, number, StandingRow, number][]) {
  pairs.forEach(([hi, hs, lo, ls], slot) => {
    db.exec('INSERT INTO playoff_series (season, competition_id, round, slot, high_id, low_id, high_seed, low_seed, best_of) VALUES (?,?,1,?,?,?,?,?,1)', [season, comp, slot, hi.club_id, lo.club_id, hs, ls]);
  });
}

/**
 * Lo que pasa después de jugar un día: Copa tras la jornada 17, cruces europeos tras la fase de grupos,
 * avance de eliminatorias, fichajes de urgencia de la IA. Devuelve noticias para el resumen.
 */
export function afterDay(db: Db, season: number, day: number, seed: number, stagesPlayed: Set<string>, compsPlayed: Set<number>): string[] {
  const ev: string[] = [];
  const has = (comp: number) => db.rows<{ n: number }>('SELECT COUNT(*) AS n FROM playoff_series WHERE season = ? AND competition_id = ?', [season, comp])[0]!.n > 0;
  // Copa del Rey: los 8 primeros al acabar la primera vuelta.
  const cal = seasonCalendar(season);
  if (day >= cal.league[17]! && !has(3) && db.rows<{ n: number }>("SELECT COUNT(*) AS n FROM game WHERE season = ? AND competition_id = 1 AND stage = 'regular' AND round <= 17 AND status = 'pendiente'", [season])[0]!.n === 0) {
    const t = standings(db, season, COMP.ACB);
    if (t.length >= 8) {
      createSeries(db, season, 3, [[t[0]!, 1, t[7]!, 8], [t[3]!, 4, t[4]!, 5], [t[1]!, 2, t[6]!, 7], [t[2]!, 3, t[5]!, 6]]);
      scheduleKnockout(db, season, 3, cal.copa.find((d) => d > day) ?? day + 1, seed);
      const host = copaHost(db, season, seed);
      ev.push(`Copa del Rey: ${t.slice(0, 8).map((r) => r.short).join(', ')} se clasifican para los cuartos.${host ? ` Se juega en ${host.city} (sede: ${host.name}).` : ''}`);
      if (host) { cashReason(db, 'Sede de la Copa del Rey'); db.exec('UPDATE club SET cash = cash + 250000 WHERE id = ?', [host.id]); }
    }
  }
  if (stagesPlayed.has('copa')) ev.push(...scheduleKnockout(db, season, 3, nextKoDay(season, 3, day), seed, day).events);
  // Europa: cruces al acabar los grupos.
  if (cal.v3) ev.push(...afterDayEuroV3(db, season, day, seed));
  else for (const comp of EURO) {
    const groupsDone = db.rows<{ n: number }>("SELECT COUNT(*) AS n FROM game WHERE season = ? AND competition_id = ? AND stage = 'grupos' AND status = 'pendiente'", [season, comp])[0]!.n === 0;
    const anyGroup = db.rows<{ n: number }>("SELECT COUNT(*) AS n FROM game WHERE season = ? AND competition_id = ? AND stage = 'grupos'", [season, comp])[0]!.n > 0;
    if (compsPlayed.has(comp) && anyGroup && groupsDone && !has(comp)) {
      const A = groupStandings(db, season, comp, 'A');
      const B = groupStandings(db, season, comp, 'B');
      createSeries(db, season, comp, [[A[0]!, 1, B[3]!, 8], [B[1]!, 4, A[2]!, 5], [B[0]!, 2, A[3]!, 7], [A[1]!, 3, B[2]!, 6]]);
      scheduleKnockout(db, season, comp, nextKoDay(season, comp, day), seed);
      ev.push(`${COMP_INFO[comp]!.name}: se cierra la fase de grupos.`);
    } else if (compsPlayed.has(comp) && has(comp)) {
      ev.push(...scheduleKnockout(db, season, comp, nextKoDay(season, comp, day), seed, day).events);
    }
  }
  if (day % 6 === 0) {
    aiInSeason(db, season, mixSeed(seed, day * 101));
    updateChemistry(db, season);
    const u = getUniverse(db)!;
    refreshAiTactics(db, season, u.user_club_id, new Rng(mixSeed(seed, day * 313)));
    if (u.user_club_id) assistantReport(db, u.user_club_id);
    const perf = perfIndex(db, season), guilty = new Set<number>();
    ev.push(...coachWeek(db, season, day, seed, perf, guilty));
    // v0.43: cortes y salidas pactadas (después de los fichajes de la semana: los cortados están libres al menos hasta la siguiente).
    if (day >= 10) ev.push(...cutRound(db, season, day, new Rng(mixSeed(seed, day * 719)), u.user_club_id, perf, guilty));
    transferHeat(db);
  }
  // Paciencia nueva a mitad de temporada (tras la primera vuelta).
  if (day === cal.league[17]) db.exec('DELETE FROM negotiation WHERE season = ?', [season]);
  ev.push(...aiMarketDay(db, seed));
  ev.push(...agentOffersDay(db, seed));
  ev.push(...agentPitchDay(db, seed));
  return ev;
}

/* ───────────── IA durante la temporada ───────────── */

function freeAgentsByOvr(db: Db, season: number) {
  return db.rows<{ id: number; name: string; ovr: number; birth_year: number; potential_est: number; morale: number; nationality: string; pos1: Pos; pos2: Pos | null }>(
    `SELECT p.id, p.name, a.ovr, p.birth_year, p.potential_est, p.morale, p.nationality, p.pos1, p.pos2 FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ?
     WHERE p.club_id IS NULL AND p.retired = 0 AND p.youth = 0 ORDER BY a.ovr DESC`,
    [season],
  );
}

/** Fichajes de urgencia: un club con menos de 10 jugadores sanos ficha al mejor agente libre que pueda pagar y le quepa en el cupo. */
export function aiSignFreeAgent(db: Db, clubId: number, season: number, until: number, rng: Rng, onlyNac = false): string | null {
  const c = db.rows<{ name: string; budget: number }>('SELECT name, budget FROM club WHERE id = ?', [clubId])[0]!;
  // v0.34: con menos de 11 jugadores siempre puede pagar un sueldo modesto (había clubes con 9 toda la temporada).
  const size = db.rows<{ n: number }>('SELECT COUNT(*) AS n FROM player WHERE club_id = ? AND retired = 0', [clubId])[0]!.n;
  const room = Math.max(size < 11 ? 250_000 : 0, c.budget - payroll(db, clubId));
  const needs = positionNeeds(db, clubId);
  const wait = faWaitFactor(db, season);
  const ok = (f: ReturnType<typeof freeAgentsByOvr>[number]) =>
    askSalary({ ovr: f.ovr, age: season - f.birth_year, potential_est: f.potential_est, morale: f.morale }) * wait <= Math.max(room, MIN_SALARY) && !cupoAllowsIn(db, clubId, f.nationality) && (!onlyNac || cupoOf(f.nationality) === 'NAC');
  const fas = freeAgentsByOvr(db, season);
  // v0.36: entre los que puede pagar, el que más le aporta a esta plantilla (antes, el de más media); si falta gente en un
  // puesto, primero ese.
  const squad = squadOf(db, clubId, season);
  const sys = clubSystem(db, clubId);
  const can = fas.filter(ok).slice(0, 40);
  const list = needs.length && can.some((f) => needs.includes(f.pos1)) ? can.filter((f) => needs.includes(f.pos1)) : can;
  const val = new Map(list.map((f) => [f.id, addValue(squad, f) + 0.3 * styleBonus(sys, f.pos1, attrsOf(db, f.id, season), f.ovr)]));
  const fa = list.sort((a, b) => val.get(b.id)! - val.get(a.id)! || b.ovr - a.ovr)[0];
  if (!fa) return null;
  const ask = Math.round((askSalary({ ovr: fa.ovr, age: season - fa.birth_year, potential_est: fa.potential_est, morale: fa.morale }) * wait) / 5_000) * 5_000;
  const nums = new Set(db.rows<{ number: number }>('SELECT number FROM player WHERE club_id = ? AND number IS NOT NULL', [clubId]).map((x) => x.number));
  db.exec('UPDATE player SET club_id = ?, number = ? WHERE id = ?', [clubId, freeNumber(rng, nums), fa.id]);
  db.exec('INSERT OR REPLACE INTO contract (player_id, club_id, salary, until) VALUES (?,?,?,?)', [fa.id, clubId, Math.min(ask, Math.max(room, MIN_SALARY)), until]);
  db.exec('INSERT INTO transfer (season, day, player_id, from_club, to_club, fee, salary, until, kind) VALUES (?, (SELECT game_day FROM universe), ?, NULL, ?, 0, ?, ?, ?)', [season, fa.id, clubId, ask, until, 'libre']);
  return `${c.name} ficha a ${fa.name} (agente libre).`;
}

export function aiInSeason(db: Db, season: number, seed: number) {
  const u = getUniverse(db)!;
  const rng = new Rng(seed);
  for (const c of db.rows<{ id: number }>(`SELECT id FROM club WHERE id IS NOT ? AND competition_id IS NOT ${NCAA}`, [u.user_club_id])) {
    const healthy = db.rows<{ n: number }>('SELECT COUNT(*) AS n FROM player WHERE club_id = ? AND retired = 0 AND injury_games = 0', [c.id])[0]!.n;
    const total = db.rows<{ n: number }>('SELECT COUNT(*) AS n FROM player WHERE club_id = ? AND retired = 0', [c.id])[0]!.n;
    if ((healthy < 10 || total < 11 || positionNeeds(db, c.id).length > 0) && total < 16) {
      const msg = aiSignFreeAgent(db, c.id, season, season, rng);
      if (msg) addNews(db, 'fichaje', msg, c.id);
    }
  }
  // v0.33: los agentes libres con nivel para ser de los 8 mejores de un club encuentran equipo (unos pocos por semana).
  freeAgencyRound(db, season, u.user_club_id, rng, { max: 4, minOvr: 74 });
  // v0.26: las franquicias NBA suben y bajan jugadores de su equipo de G League.
  gleagueMoves(db, season, u.user_club_id);
  // v0.26: la IA también cede a sus jóvenes sin minutos (con el mercado abierto).
  if (windowState(db).open) {
    aiLoans(db, rng, u.user_club_id);
    poachRound(db, season, u.user_club_id, rng, 1);
  }
  // v0.25: siempre hay jugadores sin equipo (de ligas menores, que vuelven de lesión…): la bolsa no baja de 30.
  // Antes, a mitad de temporada quedaban uno o dos agentes libres porque la IA los fichaba a todos.
  const left = db.rows<{ n: number }>('SELECT COUNT(*) AS n FROM player WHERE club_id IS NULL AND retired = 0 AND youth = 0')[0]!.n;
  if (left < 30) addFreeAgents(db, rng, 30 - left, season);
  tidyLight(db, season);
}

/** La plantilla de un club para squadfit.ts, su sistema de ataque y los atributos de un jugador. */
export const squadOf = (db: Db, clubId: number, season: number) => db.rows<{ id: number; pos1: Pos; pos2: Pos | null; ovr: number }>('SELECT p.id, p.pos1, p.pos2, a.ovr FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ? WHERE p.club_id = ? AND p.retired = 0', [season, clubId]);
export const clubSystem = (db: Db, clubId: number): OffSystem | undefined => { const r = db.rows<{ data: string }>('SELECT data FROM tactics WHERE club_id = ?', [clubId])[0]; return r ? (JSON.parse(r.data) as { offense?: OffSystem }).offense : undefined; };
const attrsOf = (db: Db, id: number, season: number) => db.rows<Attrs>('SELECT * FROM player_attributes WHERE player_id = ? AND season = ?', [id, season])[0] ?? null;

/** Puestos con menos de dos jugadores en plantilla (por posición principal; los lesionados cuentan). */
export function positionNeeds(db: Db, clubId: number): Pos[] {
  const n: Record<string, number> = { PG: 0, SG: 0, SF: 0, PF: 0, C: 0 };
  for (const r of db.rows<{ pos1: string }>('SELECT pos1 FROM player WHERE club_id = ? AND retired = 0', [clubId])) n[r.pos1] = (n[r.pos1] ?? 0) + 1;
  return POSITIONS.filter((p) => n[p]! < 2);
}

/** En pretemporada: cada club de la IA cubre los puestos que le faltan (hasta 16 jugadores). */
export function aiFillNeeds(db: Db, season: number, userClub: number | null, rng: Rng, events: string[]) {
  for (const c of db.rows<{ id: number }>(`SELECT id FROM club WHERE id IS NOT ? AND competition_id IS NOT ${NCAA}`, [userClub])) {
    for (let k = 0; k < 3 && positionNeeds(db, c.id).length; k++) {
      if (db.rows<{ n: number }>('SELECT COUNT(*) AS n FROM player WHERE club_id = ? AND retired = 0', [c.id])[0]!.n >= 16) break;
      const msg = aiSignFreeAgent(db, c.id, season, season + 1, rng);
      if (!msg) break;
      addNews(db, 'fichaje', msg, c.id);
    }
  }
  void events;
}

/* ───────────── Cantera y ojeadores ───────────── */

/** Ruido del potencial estimado según el nivel de los ojeadores (1-5): de ±8 a ±2 puntos. */
export const scoutNoise = (level: number) => 9.5 - level * 1.5;

export function addYouth(db: Db, rng: Rng, clubId: number, tier: number, scouting: number, season: number, age?: number): number {
  const used = new Set<string>();
  // v0.20: según el nivel de la cantera del club (ver academy.ts).
  const level = db.rows<{ a: number }>('SELECT academy AS a FROM club WHERE id = ?', [clubId])[0]?.a ?? 2;
  const p = newYouth(rng, { level, tier, season, age, nameOf: (nat) => makeName(rng, nat, used) });
  p.potentialEst = Math.max(p.ovr, Math.round(p.potential + (rng.next() + rng.next() - 1) * scoutNoise(scouting)));
  const id = insertPlayer(db, p, null, null, season);
  db.exec('UPDATE player SET youth = ?, youth_since = ? WHERE id = ?', [clubId, season - (age !== undefined ? Math.max(0, age - 15) : 0), id]);
  return id;
}

export function promoteYouth(db: Db, playerId: number, clubId: number): MarketResult {
  const p = db.rows<{ name: string; youth: number; nationality: string }>('SELECT name, youth, nationality FROM player WHERE id = ?', [playerId])[0];
  if (!p || p.youth !== clubId) return { ok: false, message: 'No es de tu cantera.' };
  const n = db.rows<{ n: number }>('SELECT COUNT(*) AS n FROM player WHERE club_id = ? AND retired = 0', [clubId])[0]!.n;
  if (n >= 16) return { ok: false, message: 'Tu plantilla ya tiene 16 jugadores.' };
  const cupo = cupoAllowsIn(db, clubId, p.nationality);
  if (cupo) return { ok: false, message: cupo };
  const u = getUniverse(db)!;
  transaction(db, () => {
    const nums = new Set(db.rows<{ number: number }>('SELECT number FROM player WHERE club_id = ? AND number IS NOT NULL', [clubId]).map((x) => x.number));
    db.exec('UPDATE player SET youth = 0, club_id = ?, number = ?, morale = 80 WHERE id = ?', [clubId, freeNumber(new Rng(playerId), nums), playerId]);
    db.exec('INSERT OR REPLACE INTO contract (player_id, club_id, salary, until) VALUES (?,?,?,?)', [playerId, clubId, rookieSalaryOf(db, playerId, u.game_season), u.game_season + 3]);
    addNews(db, 'cantera', `${p.name} sube de la cantera al primer equipo.`, clubId, playerId);
    bumpRevision(db);
  });
  return { ok: true, message: `${p.name} sube al primer equipo con un contrato de formación de 4 temporadas.` };
}

export function releaseYouth(db: Db, playerId: number, clubId: number): MarketResult {
  const p = db.rows<{ name: string; youth: number }>('SELECT name, youth FROM player WHERE id = ?', [playerId])[0];
  if (!p || p.youth !== clubId) return { ok: false, message: 'No es de tu cantera.' };
  transaction(db, () => {
    db.exec('UPDATE player SET youth = 0 WHERE id = ?', [playerId]);
    bumpRevision(db);
  });
  return { ok: true, message: `${p.name} deja la cantera y queda libre.` };
}

/**
 * En cada pretemporada (v0.20): nuevos juveniles según el nivel de la cantera, becas NCAA, jugadores de formación local
 * y decisión sobre los que cumplen 20 (ver academy.ts).
 */
export function youthOffseason(db: Db, season: number, userClub: number | null, rng: Rng, events: string[]) {
  const schools = ncaaSchools(db);
  // Becas ofrecidas el verano pasado a los tuyos: si siguen en la cantera, se van.
  const pending = ncaaOffers(db);
  for (const o of pending) {
    const y = db.rows<{ name: string; youth: number }>('SELECT name, youth FROM player WHERE id = ? AND retired = 0', [o.pid])[0];
    const sc = schools.find((x) => x.name === o.school) ?? schools[0];
    if (y && y.youth > 0 && sc) {
      sendToNcaa(db, o.pid, sc.id);
      events.push(`${y.name} deja tu cantera y se marcha a la NCAA (${sc.name}).`);
    }
  }
  const offers: { pid: number; season: number; school: string }[] = [];
  for (const c of db.rows<{ id: number; scouting: number; competition_id: number | null; academy: number }>("SELECT id, scouting, competition_id, academy FROM club WHERE country = 'ES'")) {
    const lv = c.academy || 2;
    // v0.23: la IA sube como mucho 1 juvenil por verano (2 con cantera de élite) y no llena la plantilla de
    // chavales: tope de jóvenes de 21 o menos en el primer equipo (2, o 3 con cantera 5; en clubes grandes, 2 siempre).
    let promoted = 0;
    const maxPromo = lv >= 5 ? 2 : 1;
    const rep = db.rows<{ reputation: number }>('SELECT reputation FROM club WHERE id = ?', [c.id])[0]?.reputation ?? 50;
    const maxYoung = rep >= 75 ? 2 : lv >= 5 ? 3 : 2;
    const youngOnRoster = () => db.rows<{ n: number }>('SELECT COUNT(*) AS n FROM player WHERE club_id = ? AND retired = 0 AND ? - birth_year <= 21', [c.id, season])[0]!.n;
    const n = c.id === userClub ? 1 + Math.ceil(lv / 2) : rng.int(1, 1 + Math.floor(lv / 2));
    for (let k = 0; k < n; k++) addYouth(db, rng, c.id, c.competition_id ?? 2, c.scouting, season);
    for (const y of db.rows<{ id: number; name: string; birth_year: number; potential_est: number; potential: number; nationality: string }>('SELECT id, name, birth_year, potential_est, potential, nationality FROM player WHERE youth = ? AND retired = 0', [c.id])) {
      const age = season - y.birth_year;
      // Becas NCAA a los 18.
      if (age === 18 && schools.length && cupoOf(y.nationality) === 'NAC') {
        const school = rng.pick(schools);
        if (c.id === userClub) {
          if (y.potential_est >= 60 && rng.chance(0.3)) {
            offers.push({ pid: y.id, season, school: school.name });
            events.push(`${y.name} tiene una beca de ${school.name} (NCAA). Si no lo subes al primer equipo antes del verano, se irá.`);
            addNews(db, 'cantera', `${y.name} recibe una beca de ${school.name} (NCAA): se irá el verano que viene si no lo subes al primer equipo.`, userClub, y.id, { type: 'player', id: y.id });
          }
        } else if (y.potential >= 58 && rng.chance(0.12)) {
          sendToNcaa(db, y.id, school.id);
          continue;
        }
      }
      if (age < YOUTH_LEAVE_AGE) continue;
      if (c.id === userClub) {
        db.exec('UPDATE player SET youth = 0 WHERE id = ?', [y.id]);
        events.push(`${y.name} cumple ${YOUTH_LEAVE_AGE} años sin subir al primer equipo y deja tu cantera.`);
      } else if (y.potential_est >= 64 && promoted < maxPromo && youngOnRoster() < maxYoung && db.rows<{ n: number }>('SELECT COUNT(*) AS n FROM player WHERE club_id = ? AND retired = 0', [c.id])[0]!.n < 14) {
        promoted++;
        // La IA solo sube a los que prometen de verdad (potencial estimado 64 o más) y si tiene sitio.
        db.exec('UPDATE player SET youth = 0, club_id = ? WHERE id = ?', [c.id, y.id]);
        db.exec('INSERT OR REPLACE INTO contract (player_id, club_id, salary, until) VALUES (?,?,?,?)', [y.id, c.id, rookieSalaryOf(db, y.id, season), season + 2]);
      } else if (y.potential >= 58) db.exec('UPDATE player SET youth = 0 WHERE id = ?', [y.id]);
      // Los que no llegan se van a categorías que no simulamos (EBA, Liga U, ligas autonómicas).
      else {
        db.exec('UPDATE player SET youth = 0, retired = 1 WHERE id = ?', [y.id]);
        db.exec('DELETE FROM player_attributes WHERE player_id = ? AND season = ?', [y.id, season]);
      }
    }
  }
  saveNcaaOffers(db, offers);
  const formed = applyLocalFormation(db, season);
  const mine = userClub ? new Set(db.rows<{ name: string }>('SELECT name FROM player WHERE (club_id = ? OR youth = ?) AND retired = 0', [userClub, userClub]).map((r) => r.name)) : new Set<string>();
  for (const f of formed) if (mine.has(f)) events.push(`${f} ya cuenta como jugador de formación local (3 temporadas formándose en España).`);
}

/** Mejorar la cantera (más y mejores juveniles, más captación internacional). */
export function upgradeAcademy(db: Db, clubId: number): MarketResult {
  const c = db.rows<{ cash: number; academy: number }>('SELECT cash, academy FROM club WHERE id = ?', [clubId])[0]!;
  const lv = c.academy || 2;
  if (lv >= 5) return { ok: false, message: 'La cantera ya es de élite.' };
  const cost = academyCost(lv);
  if (c.cash < cost) return { ok: false, message: `Hace falta ${Math.round(cost / 1000)} mil € de caja.` };
  transaction(db, () => {
    cashReason(db, 'Cantera');
    db.exec('UPDATE club SET cash = cash - ?, academy = ? WHERE id = ?', [cost, lv + 1, clubId]);
    bumpRevision(db);
  });
  return { ok: true, message: `Cantera mejorada: ${ACADEMY_LABEL[lv + 1]!.toLowerCase()} (nivel ${lv + 1}).` };
}

/** Mejorar instalaciones (más desarrollo) u ojeadores (mejor estimación del potencial). */
export function upgradeClub(db: Db, clubId: number, what: 'facilities' | 'scouting'): MarketResult {
  const c = db.rows<{ cash: number; facilities: number; scouting: number }>('SELECT cash, facilities, scouting FROM club WHERE id = ?', [clubId])[0]!;
  const level = what === 'facilities' ? c.facilities : c.scouting;
  if (level >= 5) return { ok: false, message: 'Ya está al máximo nivel.' };
  const cost = upgradeCost(what, level);
  if (c.cash < cost) return { ok: false, message: `Hace falta ${Math.round(cost / 1000)} mil € de caja.` };
  transaction(db, () => {
    cashReason(db, 'Instalaciones');
    db.exec(`UPDATE club SET cash = cash - ?, ${what} = ${what} + 1 WHERE id = ?`, [cost, clubId]);
    bumpRevision(db);
  });
  return { ok: true, message: what === 'facilities' ? `Instalaciones mejoradas al nivel ${level + 1}.` : `Ojeadores mejorados al nivel ${level + 1}.` };
}
export const upgradeCost = (what: 'facilities' | 'scouting', level: number) => (what === 'facilities' ? 1_200_000 : 350_000) * level;

/* ───────────── Entrenamiento ───────────── */

export type Focus = 'equilibrado' | 'tiro' | 'creacion' | 'interior' | 'defensa' | 'fisico' | 'estilo' | `st_${StyleKey}`;
export type Intensity = 'suave' | 'normal' | 'duro';
export interface Training { focus: Focus; intensity: Intensity }
export const FOCUS_ATTRS: Record<'equilibrado' | 'tiro' | 'creacion' | 'interior' | 'defensa' | 'fisico', AttrKey[]> = {
  equilibrado: [],
  tiro: ['sht2', 'sht3', 'ft', 'offb'],
  creacion: ['drive', 'hdl', 'vis', 'pas', 'cre'],
  interior: ['fin', 'post', 'oreb', 'dreb', 'str'],
  defensa: ['perd', 'intd', 'hlpd', 'ant', 'stl', 'blk', 'pnr', 'intim'],
  fisico: ['str', 'spd', 'agi', 'jmp', 'sta'],
};
export const INTENSITY = { suave: { dev: 0.7, injury: 0.8, morale: 0.2 }, normal: { dev: 1, injury: 1, morale: 0 }, duro: { dev: 1.4, injury: 1.3, morale: -0.4 } } as const;

export function getTraining(db: Db, clubId: number | null): Training {
  if (!clubId) return { focus: 'equilibrado', intensity: 'normal' };
  const t = db.rows<{ training: string | null }>('SELECT training FROM club WHERE id = ?', [clubId])[0]?.training;
  return t ? (JSON.parse(t) as Training) : { focus: 'equilibrado', intensity: 'normal' };
}
export function setTraining(db: Db, clubId: number, t: Training) {
  transaction(db, () => {
    db.exec('UPDATE club SET training = ? WHERE id = ?', [JSON.stringify(t), clubId]);
    bumpRevision(db);
  });
}

/**
 * Efecto del entrenamiento y las instalaciones en la evolución anual:
 *  - con foco: +6 (≤ 24 años), +3,5 (25-29) o +1,2 (30+) al año en los atributos del foco (v0.29; antes 1,5 / 0,8 / 0,3);
 *  - equilibrado: +1,6 (≤ 24), +0,93 o +0,32 en todos los ofensivos, defensivos y físicos;
 *  - todo × intensidad (0,7 / 1 / 1,4) × (1 + 0,15 · (instalaciones − 3)).
 */
/**
 * v0.17: foco en un estilo (o en «tu estilo», el de tu táctica): sus atributos como un foco normal y el resto un poco
 * (15 % de eso), para que la plantilla se vaya pareciendo a tu forma de jugar sin dejar lo demás.
 */
export function focusAttrs(t: Training, tactics?: Tactics): { main: AttrKey[]; rest: number } {
  if (t.focus === 'equilibrado') return { main: ATTRS.filter((x) => x.group !== 'men').map((x) => x.key), rest: 0 };
  if (t.focus === 'estilo') return { main: clubStyleAttrs(tactics), rest: 0.15 };
  if (t.focus.startsWith('st_')) return { main: STYLE_ATTRS[t.focus.slice(3) as StyleKey] ?? [], rest: 0.15 };
  return { main: FOCUS_ATTRS[t.focus as keyof typeof FOCUS_ATTRS] ?? [], rest: 0 };
}
export function trainingBonus(a: Attrs, age: number, t: Training, facilities: number, rng: Rng, staff = 1, tactics?: Tactics, share = 1): Attrs {
  // v0.29: el entrenamiento se nota de verdad en una temporada (antes 1,5 / 0,8 / 0,3, casi nada).
  const base = age <= 24 ? 6 : age <= 29 ? 3.5 : 1.2;
  // v0.19: share = la parte del año que toca (verano 0,4; cada semana de temporada 0,6 / 32).
  const k = INTENSITY[t.intensity].dev * (1 + 0.15 * (facilities - 3)) * staff * share;
  const out = { ...a };
  const f = focusAttrs(t, tactics);
  const amount = t.focus === 'equilibrado' ? 0.4 * (base / 1.5) * k : base * k;
  // Redondeo al azar para que 0,4 puntos no se pierdan: 40 % de probabilidad de +1.
  // v0.35: arriba cada punto cuesta más (addSkill).
  const add = (key: AttrKey, x: number) => { out[key] = addSkill(out[key], x, rng); };
  for (const key of f.main) add(key, amount);
  if (f.rest > 0) for (const x of ATTRS) if (x.group !== 'men' && !f.main.includes(x.key)) add(x.key, amount * f.rest);
  return out;
}
export function ovrOf(a: Attrs, pos: Pos, height: number) {
  return overall(a, pos, height);
}

/**
 * Partidas anteriores a la v0.10: los juveniles tenían demasiado potencial (hasta 90 casi en cada club).
 * Una sola vez, a los menores de 24 se les limita el potencial a lo que ahora permite su edad
 * (≤19 años: media + 18; ≤21: + 12; ≤23: + 6), salvo a un 5 % de joyas (elegidas por su id), que conservan 10 más.
 * Las medias actuales no se tocan.
 */
export function rebalanceYouth(db: Db): void {
  if (getSetting(db, 'youth') === '2') return;
  const u = getUniverse(db);
  if (u) {
    for (const p of db.rows<{ id: number; birth_year: number; potential: number; potential_est: number; ovr: number }>(
      'SELECT p.id, p.birth_year, p.potential, p.potential_est, a.ovr FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ? WHERE p.retired = 0 AND ? - p.birth_year <= 23',
      [u.game_season, u.game_season],
    )) {
      const age = u.game_season - p.birth_year;
      const gem = (p.id * 2654435761) % 100 < 5 ? 10 : 0;
      const cap = Math.min(88, p.ovr + (age <= 19 ? 18 : age <= 21 ? 12 : 6) + gem);
      if (p.potential <= cap) continue;
      db.exec('UPDATE player SET potential = ?, potential_est = MIN(potential_est, ?) WHERE id = ?', [Math.max(p.ovr, cap), Math.max(p.ovr, cap + 2), p.id]);
    }
  }
  setSetting(db, 'youth', '2');
}
