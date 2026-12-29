/**
 * Mercado, contratos y economía.
 *
 * Cada club tiene:
 *  - presupuesto salarial (club.budget): lo máximo que puede pagar en sueldos por temporada;
 *  - caja (club.cash): dinero para traspasos e indemnizaciones.
 * Sueldo pedido y valor de mercado dependen de media, edad, potencial y moral (fórmulas en FORMULAS.md).
 * Las decisiones de la IA son deterministas a partir de la semilla del universo.
 */
import { bondNow, bondSalaryF, hostOf } from './bond';
import { generatePlayer, POSITIONS } from './attributes';
import { NBAE_TV, isPermanent, nbaeMembers } from './nbaeurope';
import { makeName, pickNationality } from './names';
import { addValue } from './squadfit';
import { Rng, mixSeed } from './rng';
import { dateOfDay } from './calendar';
import { fansOnMove } from './fans';
import { type Db, bumpRevision, getSetting, setSetting, transaction, cashReason } from './schema';
import { getUniverse, insertPlayer, freeNumber, standings } from './season';
import { aiRefillNationals, cupoAllowsIn, cupoAllowsOut, cupoCounts } from './world';
import { loanBlocker as loanBlockerFn, objectiveDelta, optionFee as optionFeeFn } from './club';
import { seasonIncome } from './finance';
import { GLEAGUE, NBA, NCAA, NCAA_MSG, isNcaaClub } from './leagues';
import { outlookOf } from './outlook';
import { freeAgencyRound, poachRound } from './freeagency';
import { type PromiseTerms, makePromise, trustsPromises } from './promises';
import { renewLimits, clubComp, clubDecision, currentNeed, currentSellerWants, defaultClause, patience, playerDecision, playerStepDown, preferredYears, requiredSalary, windowState, given, haggleOn } from './transfers';

export const ROSTER_MAX = 16;
export const ROSTER_MIN = 10;
const round = (x: number, step: number) => Math.max(step, Math.round(x / step) * step);

/**
 * Sueldo de mercado de un jugador según su media (escala v0.9, con presupuestos ACB de 4 a 13 M€):
 * 72.000 € con 45, ~210.000 € con 55, ~1,1 M€ con 70, ~3,4 M€ con 80, ~10 M€ con 90.
 * v0.33: por encima de 90 sube a la mitad de ritmo (contrato máximo): ~12 M€ con 93, ~16,7 M€ con 99 (antes, 14 y 27).
 */
export const salaryForOvr = (ovr: number) => 72_000 * Math.exp((Math.min(ovr, 90) - 45) * 0.11 + Math.max(0, ovr - 90) * 0.055);
/** Escala anterior (hasta la v0.8), solo para convertir partidas antiguas. */
const oldSalaryForOvr = (ovr: number) => 50_000 * Math.exp((ovr - 45) * 0.085);
/** Sueldo mínimo de un profesional y de un joven de cantera. */
export const MIN_SALARY = 75_000;
export const ROOKIE_SALARY = 50_000;
/**
 * Contrato de formación (v0.10): el 35 % de lo que valdría en el mercado con su media más un 30 % de lo que le
 * queda hasta su potencial estimado, nunca menos de 50.000 €. Así una promesa no cobra lo mismo que un relleno,
 * y el salto al renovar es menor.
 */
export function rookieSalary(ovr: number, potEst: number): number {
  return Math.max(ROOKIE_SALARY, round(0.35 * salaryForOvr(ovr + Math.max(0, potEst - ovr) * 0.3), 5_000));
}
export function rookieSalaryOf(db: Db, playerId: number, season: number): number {
  const r = db.rows<{ ovr: number; potential_est: number }>('SELECT a.ovr, p.potential_est FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ? WHERE p.id = ?', [season, playerId])[0];
  return r ? rookieSalary(r.ovr, r.potential_est) : ROOKIE_SALARY;
}

export interface PlayerEcon { ovr: number; age: number; potential_est: number; morale: number }

/**
 * Factor de edad del sueldo: a partir de los 30, cada año pide un 9 % menos de lo que marcaría su media
 * (sabe que va a bajar y que pocos clubes le quieren): 31 → 0,91, 33 → 0,73, 35 → 0,55, mínimo 0,35.
 */
export const ageSalaryFactor = (age: number) => (age <= 30 ? 1 : Math.max(0.35, 1 - 0.09 * (age - 30)));

/**
 * v0.33: un agente libre con la temporada empezada va bajando lo que pide: hasta un 30 % menos a los 90 días de
 * competición (cada vez quedan menos clubes con sitio). En verano pide lo suyo.
 */
export function faWaitFactor(db: Db, season: number): number {
  const u = getUniverse(db);
  if (!u || u.game_season !== season || u.phase !== 'regular') return 1;
  return 1 - 0.3 * Math.min(1, u.game_day / 90);
}

/** Lo que pide por temporada para firmar o renovar. */
export function askSalary(p: PlayerEcon): number {
  const level = p.age < 25 ? p.ovr + (p.potential_est - p.ovr) * 0.4 : p.ovr;
  const ageF = ageSalaryFactor(p.age);
  const moodF = p.morale < 40 ? 1.1 : 1;
  return round(salaryForOvr(level) * ageF * moodF, 5_000);
}

/** Valor de traspaso. Un contrato que termina esta temporada vale bastante menos. */
export function marketValue(p: PlayerEcon, yearsLeft: number): number {
  const ageF = p.age <= 21 ? 3 : p.age <= 24 ? 2.5 : p.age <= 27 ? 2 : p.age <= 30 ? 1.5 : p.age <= 32 ? 0.9 : 0.4;
  const contractF = yearsLeft <= 0 ? 0.5 : yearsLeft === 1 ? 0.8 : 1;
  return round(askSalary({ ...p, morale: 70 }) * ageF * contractF, 10_000);
}

/** Masa salarial: contratos propios (menos la parte que paga el club donde está cedido) más la parte de los cedidos que recibe. */
export function payroll(db: Db, clubId: number): number {
  const own = db.rows<{ s: number | null }>(
    'SELECT SUM(CASE WHEN l.player_id IS NULL THEN c.salary ELSE c.salary * (1 - l.share) END) AS s FROM contract c LEFT JOIN loan l ON l.player_id = c.player_id WHERE c.club_id = ?',
    [clubId],
  )[0]?.s ?? 0;
  const loanedIn = db.rows<{ s: number | null }>('SELECT SUM(c.salary * l.share) AS s FROM loan l JOIN contract c ON c.player_id = l.player_id WHERE l.club_id = ?', [clubId])[0]?.s ?? 0;
  return Math.round(Number(own) + Number(loanedIn));
}
function rosterSize(db: Db, clubId: number): number {
  return Number(db.rows<{ n: number }>('SELECT COUNT(*) AS n FROM player WHERE club_id = ? AND retired = 0', [clubId])[0]!.n);
}

export function econOf(db: Db, playerId: number) {
  const u = getUniverse(db)!;
  const r = db.rows<{ id: number; name: string; club_id: number | null; birth_year: number; potential_est: number; morale: number; ovr: number; salary: number | null; until: number | null; until_date: string | null; retired: number; injury_games: number; nationality: string; youth: number; traits: string | null }>(
    `SELECT p.id, p.name, p.club_id, p.birth_year, p.potential_est, p.morale, p.retired, p.injury_games, p.nationality, p.youth, p.traits, a.ovr, c.salary, c.until, c.until_date
     FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ? LEFT JOIN contract c ON c.player_id = p.id WHERE p.id = ?`,
    [u.game_season, playerId],
  )[0];
  if (!r) throw new Error('Jugador no encontrado.');
  const e: PlayerEcon = { ovr: r.ovr, age: u.game_season - r.birth_year, potential_est: r.potential_est, morale: r.morale };
  const yearsLeft = r.until === null ? 0 : r.until - u.game_season;
  // v0.23: con un contrato temporal vale muy poco (cualquiera lo ficharía gratis al acabar): × 0,6 × días que le quedan
  // ÷ 240 (una temporada). Con menos de 60 días no se puede traspasar.
  const tempDaysLeft = r.until_date ? Math.max(0, Math.round((Date.parse(r.until_date) - Date.parse(todayDate(u.game_season, u.game_day))) / 86_400_000)) : null;
  const base = marketValue(e, yearsLeft);
  const value = tempDaysLeft === null ? base : round(base * 0.6 * Math.min(1, tempDaysLeft / 240), 5_000);
  const ask = r.club_id === null && !r.youth ? round(askSalary(e) * faWaitFactor(db, u.game_season), 5_000) : askSalary(e);
  return { ...r, econ: e, ask, value, yearsLeft, tempDaysLeft, season: u.game_season, day: u.game_day, phase: u.phase, userClub: u.user_club_id };
}

export function addNews(db: Db, kind: string, text: string, clubId: number | null = null, playerId: number | null = null, action: Record<string, unknown> | null = null) {
  const u = getUniverse(db)!;
  db.exec('INSERT INTO news (season, day, club_id, player_id, kind, text, action) VALUES (?,?,?,?,?,?,?)', [u.game_season, u.game_day, clubId, playerId, kind, text, action ? JSON.stringify(action) : null]);
}
function logTransfer(db: Db, playerId: number, from: number | null, to: number | null, fee: number, salary: number | null, until: number | null, kind: string) {
  const u = getUniverse(db)!;
  db.exec('INSERT INTO transfer (season, day, player_id, from_club, to_club, fee, salary, until, kind) VALUES (?,?,?,?,?,?,?,?,?)', [u.game_season, u.game_day, playerId, from, to, fee, salary, until, kind]);
  if (from !== null) aiRefillNationals(db, from);
}
const clubName = (db: Db, id: number | null) => (id ? db.rows<{ name: string }>('SELECT name FROM club WHERE id = ?', [id])[0]?.name ?? '¿?' : 'agente libre');
// v0.38: «6.450.000 €» y no «6450.000 €» (el español no separa por defecto los números de cuatro cifras).
export const eur = (x: number) => `${Math.round(x / 1000).toLocaleString('es-ES', { useGrouping: 'always' } as unknown as Intl.NumberFormatOptions)}.000 €`;

/**
 * Crea contratos, presupuestos y caja donde falten (universos nuevos o partidas de versiones anteriores).
 * No abre transacción: la abre quien lo llama.
 */
export function ensureEconomy(db: Db): void {
  const u = getUniverse(db);
  if (!u) return;
  const amateur = `AND p.club_id NOT IN (SELECT id FROM club WHERE competition_id = ${NCAA})`;
  const missing = db.rows<{ n: number }>(`SELECT COUNT(*) AS n FROM player p LEFT JOIN contract c ON c.player_id = p.id WHERE p.club_id IS NOT NULL AND p.retired = 0 AND c.player_id IS NULL ${amateur}`)[0]!.n;
  if (!missing) return;
  const rng = new Rng(mixSeed(u.seed, 4242));
  const rows = db.rows<{ id: number; club_id: number; birth_year: number; potential_est: number; morale: number; ovr: number }>(
    `SELECT p.id, p.club_id, p.birth_year, p.potential_est, p.morale, a.ovr FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ?
     LEFT JOIN contract c ON c.player_id = p.id WHERE p.club_id IS NOT NULL AND p.retired = 0 AND c.player_id IS NULL ${amateur}`,
    [u.game_season],
  );
  const touched = new Set(rows.map((r) => r.club_id));
  for (const r of rows) {
    const ask = askSalary({ ovr: r.ovr, age: u.game_season - r.birth_year, potential_est: r.potential_est, morale: r.morale });
    db.exec('INSERT INTO contract (player_id, club_id, salary, until) VALUES (?,?,?,?)', [r.id, r.club_id, round(ask * (0.85 + rng.next() * 0.3), 5_000), u.game_season + rng.int(0, 3)]);
  }
  // Presupuesto: lo que ya paga más un margen; caja: entre un 40 % y un 70 % del presupuesto.
  // Solo los clubes que no tenían contratos (en una partida antigua, los clubes europeos recién añadidos).
  for (const c of db.rows<{ id: number; competition_id: number }>('SELECT id, competition_id FROM club')) {
    if (!touched.has(c.id)) continue;
    const pay = payroll(db, c.id);
    const budget = round(pay * (1.04 + rng.next() * 0.1), 50_000);
    db.exec('UPDATE club SET budget = ?, cash = ? WHERE id = ?', [budget, round(budget * (0.4 + rng.next() * 0.3), 10_000), c.id]);
  }
  // Un mercado de agentes libres con el que empezar.
  if (db.rows<{ n: number }>('SELECT COUNT(*) AS n FROM player WHERE club_id IS NULL AND retired = 0 AND youth = 0')[0]!.n < 10) addFreeAgents(db, rng, 30);
  assignClauses(db);
}

/**
 * v0.13: además de los agentes libres reales, siempre hay un mercado de jugadores generados (marcados como
 * simulados). Antes, en «Mundo real» solo quedaban los reales y había muy poco donde elegir.
 */
export function ensureFreeAgentPool(db: Db, min = 30): void {
  const u = getUniverse(db);
  if (!u) return;
  const n = db.rows<{ n: number }>("SELECT COUNT(*) AS n FROM player WHERE club_id IS NULL AND retired = 0 AND youth = 0 AND COALESCE(origin, '') <> 'real'")[0]!.n;
  if (n < min) addFreeAgents(db, new Rng(mixSeed(u.seed, 777 + u.game_day)), min - n);
}

/**
 * Partidas anteriores a la v0.9: pasa sueldos, cláusulas, presupuestos y caja a la escala nueva
 * (cada contrato según la media del jugador; cada club en la proporción de su masa salarial).
 */
export function rescaleEconomy(db: Db): void {
  if (getSetting(db, 'econ') === '2') return;
  const u = getUniverse(db);
  if (u) {
    const before = new Map(db.rows<{ id: number }>('SELECT id FROM club').map((c) => [c.id, payroll(db, c.id)]));
    for (const k of db.rows<{ player_id: number; salary: number; clause: number | null; ovr: number }>(
      'SELECT c.player_id, c.salary, c.clause, a.ovr FROM contract c JOIN player_attributes a ON a.player_id = c.player_id AND a.season = ?',
      [u.game_season],
    )) {
      const f = salaryForOvr(k.ovr) / oldSalaryForOvr(k.ovr);
      db.exec('UPDATE contract SET salary = ?, clause = ? WHERE player_id = ?', [round(k.salary * f, 5_000), k.clause === null ? null : round(k.clause * f, 10_000), k.player_id]);
    }
    for (const [id, old] of before) {
      if (!old) continue;
      const f = payroll(db, id) / old;
      db.exec('UPDATE club SET budget = ROUND(budget * ?), cash = ROUND(cash * ?), budget_extra = ROUND(budget_extra * ?) WHERE id = ?', [f, f, f, id]);
    }
  }
  setSetting(db, 'econ', '2');
}

/** Cláusulas de rescisión para los contratos de la IA que no tienen (entre 2,4 y 4 veces su valor). */
export function assignClauses(db: Db) {
  const u = getUniverse(db);
  if (!u) return;
  const rng = new Rng(mixSeed(u.seed, u.game_season * 71 + 9));
  for (const c of db.rows<{ player_id: number }>('SELECT player_id FROM contract WHERE clause IS NULL AND club_id IS NOT ?', [u.user_club_id])) {
    db.exec('UPDATE contract SET clause = ? WHERE player_id = ?', [defaultClause(econOf(db, c.player_id).value, rng), c.player_id]);
  }
}

/** Agentes libres generados: veteranos, jugadores de rotación y jóvenes. */
export function addFreeAgents(db: Db, rng: Rng, n: number, seasonArg?: number) {
  const season = seasonArg ?? getUniverse(db)!.game_season;
  const used = new Set(db.rows<{ name: string }>('SELECT name FROM player').map((p) => p.name));
  for (let i = 0; i < n; i++) {
    const nat = pickNationality(rng);
    const age = rng.int(20, 34);
    const p = generatePlayer(rng, { pos: rng.pick(POSITIONS), quality: 44 + rng.next() * 18 + (rng.chance(0.15) ? 6 : 0), age, season, nationality: nat, name: makeName(rng, nat, used) });
    insertPlayer(db, p, null, null, season);
  }
}

const loaned = (db: Db, playerId: number) => db.rows('SELECT 1 FROM loan WHERE player_id = ?', [playerId]).length > 0;
const LOAN_MSG = { ok: false, message: 'Está cedido: hasta que termine la cesión no se puede traspasar, rescindir ni renovar.' } as const;
export type MarketResult = { ok: boolean; message: string; counter?: number; patience?: number };
function blockedWindow(phase: string): string | null {
  return phase === 'playoffs' ? 'El mercado está cerrado durante los playoffs.' : null;
}

/** Fichar a un agente libre. */
export function signFreeAgent(db: Db, clubId: number, playerId: number, salary: number, years: number, clause: number | null = null, promise: PromiseTerms | null = null): MarketResult {
  const e = econOf(db, playerId);
  const closed = blockedWindow(e.phase);
  if (closed) return { ok: false, message: closed };
  if (e.club_id !== null || e.retired || e.youth) return { ok: false, message: 'No es agente libre.' };
  const cupoIn = cupoAllowsIn(db, clubId, e.nationality);
  if (cupoIn) return { ok: false, message: cupoIn };
  if (rosterSize(db, clubId) >= ROSTER_MAX) return { ok: false, message: `Tu plantilla ya tiene ${ROSTER_MAX} jugadores.` };
  if (e.phase === 'fin') {
    // v0.16: en verano se ficha para la temporada que viene: cuenta su presupuesto (el previsto) y los que siguen.
    const nm = nextSeasonMoney(db, clubId);
    if (salary > nm.room) return { ok: false, message: `No cabe en el presupuesto de la temporada que viene (${eur(nm.budget)}${nm.withCash ? ` más ${eur(nm.cash)} de caja` : ''}): te quedan ${eur(Math.max(0, nm.room))}.` };
  } else {
    const budget = wageLimit(db, clubId);
    if (payroll(db, clubId) + salary > budget) return { ok: false, message: `No cabe en tu presupuesto salarial${cashAuto(db) ? ' (ni con la caja)' : ''}: te quedan ${eur(Math.max(0, budget - payroll(db, clubId)))}.` };
  }
  years = Math.max(1, Math.min(4, Math.round(years)));
  const say = playerDecision(db, playerId, clubId, { salary, years, clause, promise });
  if (!say.ok) return say;
  const until = e.season + years - 1 + (e.phase === 'fin' ? 1 : 0);
  transaction(db, () => {
    fansOnMove(db, playerId, null, clubId);
    if (promise) makePromise(db, playerId, clubId, promise);
    db.exec('UPDATE player SET club_id = ?, morale = MAX(morale, 70) WHERE id = ?', [clubId, playerId]);
    const nums = new Set(db.rows<{ number: number }>('SELECT number FROM player WHERE club_id = ? AND number IS NOT NULL', [clubId]).map((x) => x.number));
    db.exec('UPDATE player SET number = ? WHERE id = ?', [freeNumber(new Rng(playerId), nums), playerId]);
    db.exec('INSERT OR REPLACE INTO contract (player_id, club_id, salary, until, clause) VALUES (?,?,?,?,?)', [playerId, clubId, salary, until, clause]);
    logTransfer(db, playerId, null, clubId, 0, salary, until, 'libre');
    addNews(db, 'fichaje', `${clubName(db, clubId)} ficha a ${e.name} (agente libre) hasta ${until + 1}: ${eur(salary)} por temporada.`, clubId, playerId);
    bumpRevision(db);
  });
  return { ok: true, message: `${e.name} firma hasta el final de la temporada ${until}-${String((until + 1) % 100).padStart(2, '0')}.` };
}

/* ───────────── Contratos temporales (v0.16) ───────────── */

/** Duraciones posibles (días de calendario). */
export const TEMP_DAYS = [14, 30, 60, 90] as const;
/**
 * Coste total de un contrato temporal: la parte del sueldo anual que corresponde a esos días (una temporada son unos
 * 240 días) con un 15 % más por la poca seguridad que le das. Mínimo 10 mil €.
 */
export const tempCost = (annual: number, days: number) => Math.max(10_000, Math.round((annual * (days / 240) * 1.15) / 5_000) * 5_000);
/** Fecha de hoy en la temporada (en pretemporada, el día antes del primer partido). */
function todayDate(season: number, day: number): string {
  const d = dateOfDay(season, Math.max(1, day));
  if (!d) return `${season}-10-01`;
  if (day > 0) return d;
  const t = new Date(`${d}T12:00:00Z`);
  t.setUTCDate(t.getUTCDate() - 1);
  return t.toISOString().slice(0, 10);
}
const plusDays = (iso: string, n: number) => { const t = new Date(`${iso}T12:00:00Z`); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };

/**
 * Fichar a un agente libre unas semanas (para cubrir lesiones o probarle). Solo durante la temporada. Al terminar,
 * queda libre otra vez (puedes renovarle antes desde su ficha). Lo que cobra sale del presupuesto de esta temporada.
 */
export function signTemporary(db: Db, clubId: number, playerId: number, total: number, days: number): MarketResult {
  const e = econOf(db, playerId);
  if (e.phase !== 'regular') return { ok: false, message: 'Los contratos temporales son solo durante la temporada regular.' };
  if (e.club_id !== null || e.retired || e.youth) return { ok: false, message: 'Solo a agentes libres.' };
  if (!TEMP_DAYS.includes(days as (typeof TEMP_DAYS)[number])) return { ok: false, message: 'Duración no válida.' };
  const cupoIn = cupoAllowsIn(db, clubId, e.nationality);
  if (cupoIn) return { ok: false, message: cupoIn };
  if (rosterSize(db, clubId) >= ROSTER_MAX) return { ok: false, message: `Tu plantilla ya tiene ${ROSTER_MAX} jugadores.` };
  const budget = wageLimit(db, clubId);
  if (payroll(db, clubId) + total > budget) return { ok: false, message: `No cabe en tu presupuesto salarial: te quedan ${eur(Math.max(0, budget - payroll(db, clubId)))}.` };
  // El jugador decide como si fuera un sueldo anual: lo que ofreces, pasado a una temporada entera.
  // (con un 3 % de margen por el redondeo de la cifra que se le enseña)
  const annual = Math.round((total / ((days / 240) * 1.15)) * 1.03);
  const say = playerDecision(db, playerId, clubId, { salary: annual, years: preferredYears(e.econ.age), clause: null, promise: null });
  if (!say.ok) return { ...say, counter: say.counter ? tempCost(say.counter, days) : undefined, message: say.message.replace(/firmaría por ([^.]+) por temporada/, `firmaría estos ${days} días por ${eur(say.counter ? tempCost(say.counter, days) : total)}`) };
  const end = plusDays(todayDate(e.season, e.day), days);
  transaction(db, () => {
    db.exec('UPDATE player SET club_id = ?, morale = MAX(morale, 65) WHERE id = ?', [clubId, playerId]);
    const nums = new Set(db.rows<{ number: number }>('SELECT number FROM player WHERE club_id = ? AND number IS NOT NULL AND id <> ?', [clubId, playerId]).map((x) => x.number));
    db.exec('UPDATE player SET number = ? WHERE id = ?', [freeNumber(new Rng(playerId), nums), playerId]);
    db.exec('INSERT OR REPLACE INTO contract (player_id, club_id, salary, until, clause, until_date) VALUES (?,?,?,?,NULL,?)', [playerId, clubId, total, e.season, end]);
    logTransfer(db, playerId, null, clubId, 0, total, e.season, 'temporal');
    addNews(db, 'temporal', `${clubName(db, clubId)} ficha a ${e.name} con un contrato temporal de ${days} días (hasta el ${end.slice(8, 10)}/${end.slice(5, 7)}) por ${eur(total)}.`, clubId, playerId);
    bumpRevision(db);
  });
  return { ok: true, message: `${e.name} firma un contrato temporal hasta el ${end.slice(8, 10)}/${end.slice(5, 7)}. Si te convence, renuévale desde su ficha antes de que acabe.` };
}

/** Terminan los contratos temporales: el jugador queda libre y lo que cobró se descuenta de la caja. */
export function expireTemporary(db: Db, today: string, userClub: number | null): string[] {
  const ev: string[] = [];
  for (const c of db.rows<{ player_id: number; club_id: number; salary: number; name: string }>(
    'SELECT k.player_id, k.club_id, k.salary, p.name FROM contract k JOIN player p ON p.id = k.player_id WHERE k.until_date IS NOT NULL AND k.until_date <= ?', [today])) {
    cashReason(db, 'Contrato temporal');
    db.exec('UPDATE club SET cash = cash - ? WHERE id = ?', [c.salary, c.club_id]);
    db.exec('DELETE FROM contract WHERE player_id = ?', [c.player_id]);
    db.exec('DELETE FROM lineup WHERE player_id = ?', [c.player_id]);
    db.exec('DELETE FROM promise WHERE player_id = ?', [c.player_id]);
    db.exec('UPDATE player SET club_id = NULL WHERE id = ?', [c.player_id]);
    if (c.club_id === userClub) {
      addNews(db, 'contrato', `Termina el contrato temporal de ${c.name}: queda libre. Si quieres que siga, vuelve a ficharle desde su ficha.`, userClub, c.player_id, { type: 'player', id: c.player_id });
      ev.push(`Termina el contrato temporal de ${c.name}: queda libre.`);
    }
  }
  return ev;
}

/** Comprar a un jugador de otro club: el club decide por el traspaso y el jugador por el sueldo. */
export function buyPlayer(db: Db, buyer: number, playerId: number, fee: number, salary: number, years: number, clause: number | null = null, promise: PromiseTerms | null = null): MarketResult {
  if (loaned(db, playerId)) return { ...LOAN_MSG };
  const e = econOf(db, playerId);
  if (e.club_id === null) return signFreeAgent(db, buyer, playerId, salary, years, clause, promise);
  if (isNcaaClub(db, e.club_id)) return { ok: false, message: NCAA_MSG };
  const w = windowState(db);
  if (!w.open) return { ok: false, message: `${w.label}. Los agentes libres sí se pueden fichar.` };
  if (e.club_id === buyer) return { ok: false, message: 'Ya es tu jugador.' };
  const seller = e.club_id;
  if (rosterSize(db, buyer) >= ROSTER_MAX) return { ok: false, message: `Tu plantilla ya tiene ${ROSTER_MAX} jugadores.` };
  if (rosterSize(db, seller) <= ROSTER_MIN + 1) return { ok: false, message: `${clubName(db, seller)} no vende: se quedaría sin jugadores suficientes.` };
  const cupoIn = cupoAllowsIn(db, buyer, e.nationality);
  if (cupoIn) return { ok: false, message: cupoIn };
  if (cupoAllowsOut(db, seller, e.nationality)) return { ok: false, message: `${clubName(db, seller)} no vende: se quedaría sin el mínimo de nacionales.` };
  const cash = db.rows<{ cash: number; budget: number }>('SELECT cash, budget FROM club WHERE id = ?', [buyer])[0]!;
  if (fee > cash.cash) return { ok: false, message: `No tienes caja suficiente: dispones de ${eur(cash.cash)}.` };
  const lim = wageLimit(db, buyer, fee);
  if (payroll(db, buyer) + salary > lim) return { ok: false, message: `El sueldo no cabe en tu presupuesto${cashAuto(db) ? ' (ni con lo que te queda en caja)' : ''}: te quedan ${eur(Math.max(0, lim - payroll(db, buyer)))}.` };
  years = Math.max(1, Math.min(4, Math.round(years)));
  // Primero el club (traspaso o cláusula), después el jugador (contrato).
  const club = clubDecision(db, playerId, buyer, fee);
  if (!club.ok) return club;
  const say = playerDecision(db, playerId, buyer, { salary, years, clause, promise });
  if (!say.ok) return { ...say, message: `El club acepta ${eur(fee)}, pero falta el jugador. ${say.message}` };
  const until = e.season + years - 1 + (e.phase === 'fin' ? 1 : 0);
  transaction(db, () => {
    fansOnMove(db, playerId, seller, buyer);
    cashReason(db, 'Traspaso (compra)');
    db.exec('UPDATE club SET cash = cash - ? WHERE id = ?', [fee, buyer]);
    db.exec('UPDATE club SET cash = cash + ? WHERE id = ?', [fee, seller]);
    db.exec('DELETE FROM lineup WHERE player_id = ?', [playerId]);
    db.exec('UPDATE player SET wants_out = 0, unhappy = 0, listed = 0 WHERE id = ?', [playerId]);
    db.exec('DELETE FROM promise WHERE player_id = ?', [playerId]);
    if (promise) makePromise(db, playerId, buyer, promise);
    db.exec('UPDATE player SET club_id = ?, morale = MAX(morale, 72) WHERE id = ?', [buyer, playerId]);
    const nums = new Set(db.rows<{ number: number }>('SELECT number FROM player WHERE club_id = ? AND number IS NOT NULL AND id <> ?', [buyer, playerId]).map((x) => x.number));
    if (nums.has(Number(db.rows<{ number: number }>('SELECT number FROM player WHERE id = ?', [playerId])[0]!.number))) {
      db.exec('UPDATE player SET number = ? WHERE id = ?', [freeNumber(new Rng(playerId), nums), playerId]);
    }
    db.exec('INSERT OR REPLACE INTO contract (player_id, club_id, salary, until, clause) VALUES (?,?,?,?,?)', [playerId, buyer, salary, until, clause]);
    db.exec('DELETE FROM player_tendency WHERE player_id = ?', [playerId]);
    db.exec('DELETE FROM player_actions WHERE player_id = ?', [playerId]);
    logTransfer(db, playerId, seller, buyer, fee, salary, until, club.byClause ? 'clausula' : 'traspaso');
    addNews(db, 'fichaje', `${clubName(db, buyer)} compra a ${e.name} a ${clubName(db, seller)} por ${eur(fee)}.`, buyer, playerId);
    bumpRevision(db);
  });
  return { ok: true, message: `¡Fichado! ${e.name} llega por ${eur(fee)} y cobrará ${eur(salary)} por temporada.` };
}

/** Ofertas de otros clubes por un jugador (deterministas para el mismo día). */
export function offersFor(db: Db, playerId: number): { club_id: number; club: string; fee: number }[] {
  const e = econOf(db, playerId);
  if (e.club_id === null) return [];
  const u = getUniverse(db)!;
  const rng = new Rng(mixSeed(u.seed, playerId * 1000 + u.game_season * 50 + u.game_day));
  const clubs = db.rows<{ id: number; name: string; cash: number; budget: number }>('SELECT id, name, cash, budget FROM club WHERE id <> ?', [e.club_id]);
  const out: { club_id: number; club: string; fee: number }[] = [];
  for (const c of clubs) {
    if (rosterSize(db, c.id) >= 15) continue;
    if (cupoAllowsIn(db, c.id, e.nationality)) continue;
    if (payroll(db, c.id) + (e.salary ?? e.ask) > c.budget * 1.05) continue;
    // Solo pujan si el jugador estaría entre sus 9 mejores.
    const ninth = db.rows<{ ovr: number }>(
      'SELECT a.ovr FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ? WHERE p.club_id = ? AND p.retired = 0 ORDER BY a.ovr DESC LIMIT 1 OFFSET 8',
      [u.game_season, c.id],
    )[0]?.ovr ?? 0;
    if (e.econ.ovr < ninth) continue;
    const fee = round(e.value * (0.72 + rng.next() * 0.4), 5_000);
    if (fee > c.cash) continue;
    out.push({ club_id: c.id, club: c.name, fee });
  }
  return out.sort((a, b) => b.fee - a.fee).slice(0, 3);
}

export function sellPlayer(db: Db, playerId: number, toClub: number): MarketResult {
  if (loaned(db, playerId)) return { ...LOAN_MSG };
  const e = econOf(db, playerId);
  const w = windowState(db);
  if (!w.open) return { ok: false, message: w.label };
  const offer = offersFor(db, playerId).find((o) => o.club_id === toClub);
  if (!offer) return { ok: false, message: 'Esa oferta ya no está disponible.' };
  if (rosterSize(db, e.club_id!) <= ROSTER_MIN) return { ok: false, message: `No puedes quedarte con menos de ${ROSTER_MIN} jugadores.` };
  const cupoOut = cupoAllowsOut(db, e.club_id!, e.nationality);
  if (cupoOut) return { ok: false, message: cupoOut };
  const from = e.club_id!;
  transaction(db, () => {
    fansOnMove(db, playerId, from, toClub);
    cashReason(db, 'Traspaso (venta)');
    db.exec('UPDATE club SET cash = cash + ? WHERE id = ?', [offer.fee, from]);
    db.exec('UPDATE club SET cash = cash - ? WHERE id = ?', [offer.fee, toClub]);
    db.exec('DELETE FROM lineup WHERE player_id = ?', [playerId]);
    db.exec('UPDATE player SET club_id = ?, wants_out = 0, unhappy = 0, listed = 0 WHERE id = ?', [toClub, playerId]);
    db.exec('DELETE FROM promise WHERE player_id = ?', [playerId]);
    db.exec('UPDATE contract SET club_id = ? WHERE player_id = ?', [toClub, playerId]);
    logTransfer(db, playerId, from, toClub, offer.fee, e.salary, e.until, 'traspaso');
    addNews(db, 'venta', `${clubName(db, from)} vende a ${e.name} a ${offer.club} por ${eur(offer.fee)}.`, from, playerId);
    bumpRevision(db);
  });
  return { ok: true, message: `${e.name} se marcha a ${offer.club}. Ingresas ${eur(offer.fee)}.` };
}

/**
 * v0.24: caja común (solo tu club, activada por defecto). La caja también paga sueldos: si un fichaje o una renovación
 * no cabe en el presupuesto salarial pero sí con la caja, se pasa sola la diferencia (lo mismo que hacías con ⇄).
 * Al empezar cada temporada, si los sueldos superan el presupuesto nuevo, también se cubre con la caja.
 */
export const CASH_AUTO = 'cash.auto';
export function cashAuto(db: Db): boolean {
  return getSetting(db, CASH_AUTO) !== '0';
}
/** v0.25: lo que la caja común ha pasado sola al presupuesto esta temporada (para deshacerlo al separar). */
const autoKey = (db: Db) => `cash.autoMoved.${getUniverse(db)?.game_season ?? 0}`;
export function setCashAuto(db: Db, on: boolean): MarketResult {
  if (cashAuto(db) === on) return { ok: true, message: on ? 'La caja común ya estaba activada.' : 'Ya estaban separadas.' };
  setSetting(db, CASH_AUTO, on ? '1' : '0');
  if (on) {
    settleWages(db);
    return { ok: true, message: 'Caja común: la caja cubrirá sola lo que no quepa en el presupuesto salarial.' };
  }
  // v0.25: al separar, lo que pasó la caja común vuelve a la caja (como si nunca se hubiera juntado): el margen puede
  // quedar en negativo y entonces eres tú quien decide cuánto pasar con «Pasar a salarios».
  const u = getUniverse(db);
  const moved = Number(getSetting(db, autoKey(db)) ?? '0');
  if (u?.user_club_id && moved > 0) {
    const extra = db.rows<{ budget_extra: number }>('SELECT budget_extra FROM club WHERE id = ?', [u.user_club_id])[0]?.budget_extra ?? 0;
    const back = Math.max(0, Math.min(moved, extra));
    cashReason(db, 'Caja común: vuelve a la caja');
    if (back > 0) db.exec('UPDATE club SET cash = cash + ?, budget = budget - ?, budget_extra = budget_extra - ? WHERE id = ?', [back, back, back, u.user_club_id]);
    setSetting(db, autoKey(db), '0');
  }
  return { ok: true, message: 'Caja y presupuesto salarial separados: lo que había pasado la caja común vuelve a la caja. Pasa tú el dinero con «Pasar a salarios».' };
}
const isUserClub = (db: Db, clubId: number) => getUniverse(db)?.user_club_id === clubId;
/** Lo máximo que puede sumar en sueldos un club ahora (tu club con caja común: presupuesto + caja). */
export function wageLimit(db: Db, clubId: number, feeFromCash = 0): number {
  const c = db.rows<{ budget: number; cash: number }>('SELECT budget, cash FROM club WHERE id = ?', [clubId])[0]!;
  return c.budget + (isUserClub(db, clubId) && cashAuto(db) ? Math.max(0, c.cash - feeFromCash) : 0);
}
/** Si los sueldos de tu club pasan del presupuesto, la caja cubre la diferencia (con caja común). */
export function settleWages(db: Db): void {
  const u = getUniverse(db);
  if (!u?.user_club_id || !cashAuto(db)) return;
  const c = db.rows<{ budget: number; cash: number }>('SELECT budget, cash FROM club WHERE id = ?', [u.user_club_id])[0];
  if (!c) return;
  const over = payroll(db, u.user_club_id) - c.budget;
  if (over <= 0 || c.cash <= 0) return;
  const amount = Math.min(Math.ceil(over / 5_000) * 5_000, Math.floor(c.cash / 5_000) * 5_000);
  if (amount > 0) {
    cashReason(db, 'Caja común: sueldos');
    db.exec('UPDATE club SET cash = cash - ?, budget = budget + ?, budget_extra = budget_extra + ? WHERE id = ?', [amount, amount, amount, u.user_club_id]);
    setSetting(db, autoKey(db), String(Number(getSetting(db, autoKey(db)) ?? '0') + amount));
  }
}

/** v0.33: lo que falta para pagar los sueldos de esta temporada (sueldos − presupuesto − caja, con caja común). */
export function wageGap(db: Db, clubId: number): number {
  const c = db.rows<{ budget: number; cash: number }>('SELECT budget, cash FROM club WHERE id = ?', [clubId])[0];
  if (!c) return 0;
  return Math.max(0, payroll(db, clubId) - c.budget - Math.max(0, c.cash));
}

/**
 * Pasar dinero de la caja (traspasos) al presupuesto salarial de esta temporada, o devolver a la caja
 * lo que se pasó y no se está usando. Al acabar la temporada, lo que sobra del presupuesto vuelve a la caja
 * y el presupuesto de la siguiente parte del base (sin lo añadido).
 */
export function moveCash(db: Db, clubId: number, amount: number): MarketResult {
  const c = db.rows<{ cash: number; budget: number; budget_extra: number }>('SELECT cash, budget, budget_extra FROM club WHERE id = ?', [clubId])[0];
  if (!c) return { ok: false, message: 'Club no encontrado.' };
  amount = Math.round(amount / 5_000) * 5_000;
  if (!amount) return { ok: false, message: 'Indica una cantidad.' };
  if (amount > 0 && amount > c.cash) return { ok: false, message: `Solo tienes ${eur(Math.max(0, c.cash))} en caja.` };
  if (amount < 0) {
    const back = Math.min(c.budget_extra, c.budget - payroll(db, clubId));
    if (-amount > back) return { ok: false, message: back > 0 ? `Solo puedes devolver ${eur(back)} (lo que pasaste y no estás usando).` : 'No hay nada que devolver: o no pasaste dinero o ya lo usas en sueldos.' };
  }
  transaction(db, () => {
    cashReason(db, 'Pasar a salarios');
    db.exec('UPDATE club SET cash = cash - ?, budget = budget + ?, budget_extra = budget_extra + ? WHERE id = ?', [amount, amount, amount, clubId]);
    bumpRevision(db);
  });
  return { ok: true, message: amount > 0 ? `Pasas ${eur(amount)} de la caja a salarios para esta temporada.` : `Devuelves ${eur(-amount)} a la caja.` };
}

/**
 * v0.37: salida pactada (buyout). Quien quiere irse perdona parte de lo que le queda: si ha pedido salir, pide el 50 % de lo
 * que costaría rescindir; muy descontento (moral < 35), el 65 %; en la lista de transferibles, el 75 %; descontento
 * (moral < 45), el 80 %. Si en el mercado le pagarían casi lo mismo, un 10 % menos. Quien está a gusto no perdona nada.
 */
export interface Buyout { full: number; ask: number; why: string | null }
export function buyoutInfo(db: Db, playerId: number): Buyout {
  const full = releaseCost(db, playerId);
  const p = db.rows<{ w: number; l: number; m: number }>('SELECT wants_out AS w, listed AS l, morale AS m FROM player WHERE id = ?', [playerId])[0];
  if (!p || !full) return { full, ask: full, why: null };
  const [f, why] = p.w ? [0.5, 'quiere irse'] : p.m < 35 ? [0.65, 'está muy descontento'] : p.l ? [0.75, 'está en la lista de transferibles'] : p.m < 45 ? [0.8, 'está descontento'] : [1, null];
  if (!why) return { full, ask: full, why: null };
  const e = econOf(db, playerId);
  const market = e.salary && e.ask >= 0.85 * e.salary ? 0.9 : 1;
  return { full, ask: Math.max(5_000, round(full * (f as number) * market * (1 - given(db, playerId, BUYOUT_PARTY)), 5_000)), why: why as string };
}
const BUYOUT_PARTY = -999_999; // la negociación de la salida va aparte de la del contrato
/** Proponerle una cantidad por irse. Si no le llega pero está cerca, baja algo (dos veces como mucho); si le ofende, no habla más. */
export function agreeBuyout(db: Db, playerId: number, amount: number): MarketResult {
  const e = econOf(db, playerId);
  if (e.club_id === null || e.club_id !== e.userClub) return { ok: false, message: 'No es jugador tuyo.' };
  if (loaned(db, playerId)) return { ...LOAN_MSG };
  const b = buyoutInfo(db, playerId);
  if (!b.why) return { ok: false, message: `${e.name} está a gusto: solo se va si le pagas la rescisión entera (${eur(b.full)}).`, counter: b.full };
  amount = Math.max(0, Math.round(amount / 5_000) * 5_000);
  const mood = patience(db, playerId, BUYOUT_PARTY);
  if (mood <= 0 && amount < b.ask) return { ok: false, message: `${e.name} ya no negocia más: ${eur(b.ask)} o nada.`, counter: b.ask };
  if (amount < b.ask) {
    const short = (b.ask - amount) / b.ask;
    haggleOn(db, playerId, BUYOUT_PARTY, short, 0.12);
    const now = buyoutInfo(db, playerId).ask;
    return { ok: false, counter: now, message: short > 0.3 ? `${e.name} se ofende: por menos de ${eur(now)} no se va.` : `${e.name} no acepta, pero se iría por ${eur(now)}.` };
  }
  return releasePlayer(db, playerId, Math.min(amount, b.full));
}

/** Rescindir: se paga la mitad de lo que queda de contrato y el jugador queda libre (o lo pactado, en `agreed`). */
export function releaseCost(db: Db, playerId: number): number {
  const e = econOf(db, playerId);
  return e.salary ? round(0.5 * e.salary * Math.max(1, e.yearsLeft + 1), 5_000) : 0;
}
export function releasePlayer(db: Db, playerId: number, agreed?: number): MarketResult {
  if (loaned(db, playerId)) return { ...LOAN_MSG };
  const e = econOf(db, playerId);
  if (e.club_id === null) return { ok: false, message: 'No tiene contrato.' };
  if (rosterSize(db, e.club_id) <= ROSTER_MIN) return { ok: false, message: `No puedes quedarte con menos de ${ROSTER_MIN} jugadores.` };
  const cupoOut = cupoAllowsOut(db, e.club_id, e.nationality);
  if (cupoOut) return { ok: false, message: cupoOut };
  const cost = agreed ?? releaseCost(db, playerId);
  const from = e.club_id;
  transaction(db, () => {
    fansOnMove(db, playerId, from, null);
    cashReason(db, 'Rescisión');
    db.exec('UPDATE club SET cash = cash - ? WHERE id = ?', [cost, from]);
    db.exec('DELETE FROM lineup WHERE player_id = ?', [playerId]);
    db.exec('DELETE FROM contract WHERE player_id = ?', [playerId]);
    db.exec('UPDATE player SET club_id = NULL, number = NULL, wants_out = 0, unhappy = 0, listed = 0 WHERE id = ?', [playerId]);
    db.exec('DELETE FROM promise WHERE player_id = ?', [playerId]);
    logTransfer(db, playerId, from, null, cost, null, null, 'rescision');
    addNews(db, 'rescision', `${clubName(db, from)} rescinde el contrato de ${e.name} (indemnización: ${eur(cost)}).`, from, playerId);
    bumpRevision(db);
  });
  return { ok: true, message: agreed === undefined ? `Contrato rescindido. Indemnización pagada: ${eur(cost)}.` : `Salida pactada: ${e.name} se va libre por ${eur(cost)}.` };
}

/** Renovar: solo en el último año de contrato. Si está descontento, pide más. */
export function renewPlayer(db: Db, playerId: number, salary: number, years: number, clause: number | null = null, promise: PromiseTerms | null = null): MarketResult {
  // v0.16: a un cedido lo renueva el club dueño de su contrato (no el de la cesión).
  const lo = db.rows<{ owner_id: number }>('SELECT owner_id FROM loan WHERE player_id = ?', [playerId])[0];
  const e0 = econOf(db, playerId);
  if (lo && e0.userClub !== null && lo.owner_id !== e0.userClub) return { ok: false, message: 'Está cedido en tu club: solo puede renovarle el club dueño de su contrato.' };
  const e = lo ? { ...e0, club_id: lo.owner_id } : e0;
  if (e.club_id === null || e.until === null) return { ok: false, message: 'No tiene contrato.' };
  if (retiringNow(db, playerId)) return { ok: false, message: `${e.name} ha anunciado que se retira al final de la temporada.` };
  // v0.16: también antes del último año (ampliar y subir el sueldo a uno que despunta, o bajárselo a un veterano a
  // cambio de más años). Bajarle el sueldo: acepta un 10 % menos por cada año que le amplías (hasta un 30 %), nunca
  // por debajo de lo que pediría en el mercado.
  // v0.33: ese mínimo ya va dentro de lo que pide (renewFloor), así que la ficha y la contraoferta dicen lo mismo; y
  // solo se negocia una vez por temporada y hasta 5 temporadas en total (antes se podía renovar varias veces seguidas,
  // bajando el sueldo cada vez y con contratos hasta 2040).
  const lim = renewLimits(db, playerId, e.club_id);
  if (lim.block) return { ok: false, message: lim.block };
  if (Math.round(years) > lim.maxYears) return { ok: false, message: `Como mucho puede ampliar ${lim.maxYears} ${lim.maxYears === 1 ? 'año' : 'años'}: ningún contrato pasa de cinco temporadas.` };
  const budget = wageLimit(db, e.club_id);
  // v0.41: si no cobra más que ahora, siempre cabe: ese dinero ya se lo estás pagando (aunque vayas pasado de presupuesto).
  const rest = payroll(db, e.club_id) - (e.salary ?? 0);
  if (salary > (e.salary ?? 0) && rest + salary > budget * 1.02) {
    const top = Math.max(e.salary ?? 0, Math.floor((budget * 1.02 - rest) / 5_000) * 5_000);
    return { ok: false, message: `Esa subida no cabe en tu presupuesto salarial: como mucho puedes pagarle ${eur(top)}${top === (e.salary ?? 0) ? ', lo que cobra ahora' : ''}.` };
  }
  years = Math.max(1, Math.min(4, Math.round(years)));
  const say = playerDecision(db, playerId, e.club_id, { salary, years, clause, promise }, true);
  if (!say.ok) return say;
  const until = e.until + years;
  transaction(db, () => {
    if (promise) makePromise(db, playerId, e.club_id!, promise);
    db.exec('UPDATE contract SET salary = ?, until = ?, clause = ?, until_date = NULL WHERE player_id = ?', [salary, until, clause, playerId]);
    db.exec('UPDATE player SET morale = MIN(100, morale + 8) WHERE id = ?', [playerId]);
    logTransfer(db, playerId, e.club_id, e.club_id, 0, salary, until, 'renovacion');
    addNews(db, 'renovacion', `${e.name} renueva con ${clubName(db, e.club_id)} hasta ${until}-${String((until + 1) % 100).padStart(2, '0')}.`, e.club_id, playerId);
    bumpRevision(db);
  });
  return { ok: true, message: `${e.name} renueva hasta ${until}-${String((until + 1) % 100).padStart(2, '0')} por ${eur(salary)} por temporada.` };
}

/** v0.16: ¿ha anunciado que se retira al final de esta temporada? */
export function retiringNow(db: Db, playerId: number): boolean {
  const u = getUniverse(db)!;
  return db.rows<{ r: number | null }>('SELECT retiring AS r FROM player WHERE id = ?', [playerId])[0]?.r === u.game_season;
}

export function preInfo(db: Db, playerId: number) {
  const e = econOf(db, playerId);
  if (!e.userClub || e.club_id === null || e.retired || e.youth) return null;
  // v0.37: a un cedido en tu club que acaba contrato también se le puede fichar para la temporada que viene.
  const lo = db.rows<{ owner_id: number; club_id: number }>('SELECT owner_id, club_id FROM loan WHERE player_id = ?', [playerId])[0];
  const guest = !!lo && lo.club_id === e.userClub && lo.owner_id !== e.userClub;
  if (e.club_id === e.userClub && !guest) return null;
  const ncaa = isNcaaClub(db, e.club_id);
  if (!ncaa && (e.until === null || e.until > e.season)) return null;
  if (lo && !guest) return null;
  if (retiringNow(db, playerId)) return { ok: false, label: 'Se retira', detail: 'Ha anunciado que se retira al final de la temporada.', ask: 0, years: 1, ncaa: false, now: false, mine: false };
  const has = db.rows<{ club_id: number }>('SELECT club_id FROM precontract WHERE player_id = ?', [playerId])[0]?.club_id ?? null;
  const o = outlookOf(db, playerId, e.userClub, e.season);
  const years = preferredYears(e.econ.age + 1);
  const ask = o.ok ? requiredSalary(db, playerId, e.userClub, years, null, false, null, o.kind === 'europa' ? undefined : o.factor) : 0;
  const bond = bondNow(db, playerId, e.userClub, e.season, false);
  return {
    ok: o.ok && has === null, label: bond ? bond.label : o.label, detail: has === null ? (bond ? `Ha jugado ${Math.round(bond.mpg)} minutos por partido contigo${bond.h >= 0.3 ? ': pide menos por seguir' : ''}.` : o.detail) : has === e.userClub ? 'Ya tienes un acuerdo con él para la temporada que viene.' : 'Ya tiene un acuerdo con otro club para la temporada que viene.',
    ask, years, ncaa, now: ncaa && e.phase === 'regular' && e.day === 0, mine: has === e.userClub,
  };
}

export function marketInfo(db: Db, playerId: number) {
  const e = econOf(db, playerId);
  return {
    club_id: e.club_id, youth: e.youth, hs: e.retired === 2, nationality: e.nationality, salary: e.salary, until: e.until, ask: e.ask, value: e.value, yearsLeft: e.yearsLeft,
    releaseCost: e.club_id ? releaseCost(db, playerId) : 0, buyout: e.club_id && e.club_id === e.userClub ? buyoutInfo(db, playerId) : null,
    listed: Number(db.rows<{ l: number }>('SELECT listed AS l FROM player WHERE id = ?', [playerId])[0]?.l ?? 0) > 0, morale: e.econ.morale, injury_games: e.injury_games,
    canRenew: e.club_id !== null && !retiringNow(db, playerId), marketOpen: blockedWindow(e.phase) === null, phase: e.phase,
    window: windowState(db),
    loan: db.rows<{ owner_id: number; club_id: number; owner: string; club: string; share: number; option_fee: number | null }>(
      'SELECT l.owner_id, l.club_id, o.name AS owner, c.name AS club, l.share, l.option_fee FROM loan l JOIN club o ON o.id = l.owner_id JOIN club c ON c.id = l.club_id WHERE l.player_id = ?',
      [playerId],
    )[0] ?? null,
    clause: db.rows<{ clause: number | null }>('SELECT clause FROM contract WHERE player_id = ?', [playerId])[0]?.clause ?? null,
    bonus: db.rows<{ bonus: number }>('SELECT bonus FROM contract WHERE player_id = ?', [playerId])[0]?.bonus ?? 0,
    optOut: (db.rows<{ opt_out: number }>('SELECT opt_out FROM contract WHERE player_id = ?', [playerId])[0]?.opt_out ?? 0) === 1,
    age: e.econ.age,
    preferredYears: preferredYears(e.econ.age),
    /** v0.33: por qué no se puede renovar ahora, cuántos años como mucho y lo que pide según los años. */
    renew: e.club_id !== null ? renewLimits(db, playerId, e.club_id) : null,
    needBy: e.userClub ? [1, 2, 3, 4].map((y) => currentNeed(db, playerId, e.userClub!, y, null, e.club_id === e.userClub)) : null,
    /** v0.32: cómo queda tu temporada que viene (para avisar al fichar o renovar). */
    nextPlan: e.userClub ? nextSeasonPlan(db, e.userClub) : null,
    /** v0.33: cuentas de los próximos años (sin este contrato). */
    plan: e.userClub ? moneyPlan(db, e.userClub) : null,
    patience: e.userClub ? patience(db, playerId, e.userClub) : 100,
    clubPatience: e.userClub ? patience(db, playerId, -e.userClub) : 100,
    need: e.userClub && e.club_id !== e.userClub ? currentNeed(db, playerId, e.userClub, preferredYears(e.econ.age), null) : e.userClub && e.club_id === e.userClub ? currentNeed(db, playerId, e.userClub, preferredYears(e.econ.age), null, true) : e.ask,
    sellerWants: e.club_id !== null && e.club_id !== e.userClub && e.userClub ? currentSellerWants(db, playerId, e.userClub) : null,
    trusts: e.userClub ? trustsPromises(db, playerId, e.userClub) : true,
    /** v0.16: cuánto pide de más por bajar de categoría para venir a tu club, y si le interesa. */
    stepDown: e.userClub && e.club_id !== e.userClub ? playerStepDown(db, playerId, e.userClub) : 1,
    /** v0.16: el dueño de un cedido (para renovarle desde su ficha). */
    ncaa: e.club_id !== null && isNcaaClub(db, e.club_id),
    nba: e.club_id !== null && clubComp(db, e.club_id) === NBA,
    /** v0.24: por qué su club no lo cedería (null si lo cede). */
    loanBlock: e.userClub && e.club_id !== null && e.club_id !== e.userClub ? loanBlockerFn(db, playerId) : null,
    /** v0.31: precio de la opción de compra si se pide cedido (o se cede) con opción. */
    optionFee: e.club_id !== null ? optionFeeFn(db, playerId) : null,
    /** v0.16: contrato temporal (fecha de fin) y si se puede ofrecer uno (agente libre en temporada regular). */
    untilDate: db.rows<{ d: string | null }>('SELECT until_date AS d FROM contract WHERE player_id = ?', [playerId])[0]?.d ?? null,
    tempOk: e.club_id === null && e.phase === 'regular',
    tempCosts: e.userClub && e.club_id === null ? TEMP_DAYS.map((d) => ({ days: d, cost: tempCost(currentNeed(db, playerId, e.userClub!, preferredYears(e.econ.age), null), d) })) : [],
    /** v0.16: cupos de tu plantilla (para ver si cabe un extracomunitario más). */
    myCupo: e.userClub ? cupoCounts(db, e.userClub) : null,
    loanOwner: db.rows<{ owner_id: number }>('SELECT owner_id FROM loan WHERE player_id = ?', [playerId])[0]?.owner_id ?? null,
    /** v0.16: precontrato para la temporada que viene desde la ficha (acaba contrato, NBA en su último año o NCAA). */
    pre: preInfo(db, playerId),
    stepDownStarter: e.userClub && e.club_id !== e.userClub ? playerStepDown(db, playerId, e.userClub, { kind: 'titular', minutes: 25 }) : 1,
    offers: db.rows<{ id: number; club: string; fee: number; expires_day: number }>("SELECT o.id, c.name AS club, o.fee, o.expires_day FROM market_offer o JOIN club c ON c.id = o.from_club WHERE o.player_id = ? AND o.status = 'pendiente'", [playerId]),
  };
}

export function finances(db: Db, clubId: number) {
  const u = getUniverse(db)!;
  const club = db.rows<{ id: number; name: string; budget: number; cash: number; gate: number; budget_extra: number }>('SELECT id, name, budget, cash, gate, budget_extra FROM club WHERE id = ?', [clubId])[0]!;
  const income = { gate: club.gate, ...seasonIncome(db, clubId, u.game_season, club.budget - club.budget_extra) };
  const contracts = db.rows<{ id: number; name: string; pos1: string; ovr: number; birth_year: number; potential_est: number; morale: number; salary: number; until: number; injury_games: number }>(
    `SELECT p.id, p.name, p.pos1, a.ovr, p.birth_year, p.potential_est, p.morale, p.injury_games, c.salary, c.until FROM contract c JOIN player p ON p.id = c.player_id
     JOIN player_attributes a ON a.player_id = p.id AND a.season = ? WHERE c.club_id = ? ORDER BY c.salary DESC`,
    [u.game_season, clubId],
  ).map((r) => {
    const econ = { ovr: r.ovr, age: u.game_season - r.birth_year, potential_est: r.potential_est, morale: r.morale };
    return { ...r, age: econ.age, ask: askSalary(econ), value: marketValue(econ, r.until - u.game_season) };
  });
  const history = db.rows('SELECT * FROM club_season_finance WHERE club_id = ? ORDER BY season DESC', [clubId]);
  const transfers = db.rows<{ season: number; day: number; name: string; from_club: string | null; to_club: string | null; fee: number; kind: string }>(
    `SELECT t.season, t.day, p.name, cf.name AS from_club, ct.name AS to_club, t.fee, t.kind FROM transfer t JOIN player p ON p.id = t.player_id
     LEFT JOIN club cf ON cf.id = t.from_club LEFT JOIN club ct ON ct.id = t.to_club WHERE t.from_club = ? OR t.to_club = ? ORDER BY t.id DESC LIMIT 30`,
    [clubId, clubId],
  );
  // v0.27: de dónde entra y a dónde va la caja (movimientos de tu club).
  const cashLog = db.rows<{ season: number; day: number; delta: number; cash_after: number; reason: string | null }>('SELECT season, day, delta, cash_after, reason FROM cash_log WHERE season = ? ORDER BY id DESC LIMIT 60', [u.game_season]);
  const cashBy = db.rows<{ reason: string | null; total: number; n: number }>("SELECT COALESCE(reason, 'Otros') AS reason, SUM(delta) AS total, COUNT(*) AS n FROM cash_log WHERE season = ? GROUP BY COALESCE(reason, 'Otros') ORDER BY ABS(SUM(delta)) DESC", [u.game_season]);
  return { club, income, season: u.game_season, payroll: payroll(db, clubId), contracts, history, transfers, cashLog, cashBy, next: nextSeasonPlan(db, clubId), ...(() => { const plan = moneyPlan(db, clubId); return { plan, sales: salesHabit(db, clubId, u.game_season), cover: coverSale(db, clubId, -(plan[1]?.cashEnd ?? 0)), merit: seasonForecast(db, clubId, u.game_season).merit }; })() };
}

/**
 * v0.32: la temporada que viene, para planificar: presupuesto previsto (sin la caja que pases a sueldos), lo que ya
 * tienes comprometido (contratos que siguen y precontratos firmados) y el margen que te queda. La caja pasada a
 * sueldos solo vale para la temporada en que se pasa.
 */
export function nextSeasonPlan(db: Db, clubId: number) {
  const u = getUniverse(db)!;
  const f = seasonForecast(db, clubId, u.game_season);
  const committed = Number(db.rows<{ s: number | null }>('SELECT SUM(salary) AS s FROM contract WHERE club_id = ? AND until > ?', [clubId, u.game_season])[0]!.s ?? 0)
    + Number(db.rows<{ s: number | null }>('SELECT SUM(salary) AS s FROM precontract WHERE club_id = ?', [clubId])[0]!.s ?? 0);
  const players = db.rows<{ n: number }>('SELECT COUNT(*) AS n FROM contract WHERE club_id = ? AND until > ?', [clubId, u.game_season])[0]!.n
    + db.rows<{ n: number }>('SELECT COUNT(*) AS n FROM precontract WHERE club_id = ?', [clubId])[0]!.n;
  return { season: u.game_season + 1, budget: f.nextBudget, committed, room: f.nextBudget - committed, players, cashEnd: f.cashEnd };
}

/**
 * v0.33: cuentas de los próximos años si no cambias nada. Cada temporada:
 *   caja al cerrar = caja anterior + presupuesto − sueldos + taquilla + patrocinio − gastos fijos (sin premios ni traspasos)
 * El presupuesto de los años siguientes es el previsto para la temporada que viene (sin lo que pones desde la caja) y la
 * taquilla, la de esta temporada llevada a todos los partidos en casa.
 */
export interface MoneyYear { season: number; budget: number; fromCash: number; wages: number; other: number; cashEnd: number; /** v0.38: lo que habrías sacado hasta entonces vendiendo al ritmo de siempre (no está sumado en la caja). */ habit: number }
export function moneyPlan(db: Db, clubId: number): MoneyYear[] {
  const u = getUniverse(db)!;
  const s0 = u.game_season;
  const f = seasonForecast(db, clubId, s0);
  const c = db.rows<{ budget: number; budget_extra: number; gate: number }>('SELECT budget, budget_extra, gate FROM club WHERE id = ?', [clubId])[0]!;
  const rows = [
    ...db.rows<{ s: number; u: number }>('SELECT salary AS s, until AS u FROM contract WHERE club_id = ?', [clubId]),
    ...db.rows<{ s: number; u: number }>('SELECT salary AS s, ? + years AS u FROM precontract WHERE club_id = ?', [s0, clubId]),
  ];
  const h = db.rows<{ n: number; d: number | null }>('SELECT COUNT(*) AS n, SUM(home_pts IS NOT NULL) AS d FROM game WHERE season = ? AND home_id = ?', [s0, clubId])[0]!;
  const last = db.rows<{ g: number | null }>('SELECT gate AS g FROM club_season_finance WHERE club_id = ? ORDER BY season DESC LIMIT 1', [clubId])[0]?.g ?? 0;
  const gate = Math.round(u.phase === 'fin' ? c.gate : (h.d ?? 0) >= 3 ? Math.max(c.gate, (c.gate * h.n) / h.d!) : Math.max(c.gate, last));
  const scale = f.base > 0 ? f.nextBudget / f.base : 1;
  const next = Math.round(gate + (f.sponsor - f.costs) * scale);
  let cash = f.cashEnd + gate - c.gate;
  const out: MoneyYear[] = [{ season: s0, budget: c.budget - c.budget_extra, fromCash: c.budget_extra, wages: f.wages, other: gate + f.sponsor - f.costs, cashEnd: Math.round(cash), habit: 0 }];
  const sell = salesHabit(db, clubId, s0);
  for (let s = s0 + 1; s <= s0 + 4; s++) {
    const wages = rows.filter((r) => r.u >= s).reduce((a, r) => a + r.s, 0);
    cash += f.nextBudget - wages + next;
    out.push({ season: s, budget: f.nextBudget, fromCash: 0, wages, other: next, cashEnd: Math.round(cash), habit: sell * (s - s0) });
  }
  return out;
}

/**
 * v0.38: lo que el club saca al año con traspasos (ventas menos compras), de media en las tres últimas temporadas contando esta. Un
 * club que vive de vender no está en números rojos por deber sueldos que va a pagar vendiendo, como todos los años: la previsión lo dice
 * aparte. Hace falta al menos una temporada cerrada, y como mucho cuenta el 35 % de lo que vale la plantilla.
 */
export function salesHabit(db: Db, clubId: number, season: number): number {
  const years = 1 + db.rows<{ n: number }>('SELECT COUNT(*) AS n FROM club_season_finance WHERE club_id = ? AND season BETWEEN ? AND ?', [clubId, season - 2, season - 1])[0]!.n;
  if (years < 2) return 0;
  const net = Number(db.rows<{ s: number | null }>('SELECT SUM(CASE WHEN from_club = ? THEN fee ELSE -fee END) AS s FROM transfer WHERE fee > 0 AND (from_club = ? OR to_club = ?) AND season BETWEEN ? AND ?', [clubId, clubId, clubId, season - years + 1, season])[0]!.s ?? 0);
  if (net <= 0) return 0;
  const squad = squadValues(db, clubId, season).reduce((a, p) => a + p.value, 0);
  return Math.round(Math.min(net / years, 0.35 * squad) / 50_000) * 50_000;
}
export interface SquadValue { id: number; name: string; pos1: string; ovr: number; salary: number; until: number; value: number }
function squadValues(db: Db, clubId: number, season: number): SquadValue[] {
  return db.rows<{ id: number; name: string; pos1: string; ovr: number; b: number; pot: number; morale: number; salary: number; until: number }>(
    `SELECT p.id, p.name, p.pos1, a.ovr, p.birth_year AS b, p.potential_est AS pot, p.morale, k.salary, k.until FROM contract k JOIN player p ON p.id = k.player_id
     JOIN player_attributes a ON a.player_id = p.id AND a.season = ? WHERE k.club_id = ? AND p.club_id = ? AND p.retired = 0`, [season, clubId, clubId])
    .map((r) => ({ id: r.id, name: r.name, pos1: r.pos1, ovr: r.ovr, salary: r.salary, until: r.until, value: marketValue({ ovr: r.ovr, age: season - r.b, potential_est: r.pot, morale: r.morale }, r.until - season) }));
}
/**
 * v0.38: a quién vender para cubrir lo que falte el año que viene: uno, dos o tres jugadores con contrato que lo tapan entre lo que
 * valen (al 85 %) y el sueldo que te ahorras, perdiendo la menor calidad posible.
 */
export function coverSale(db: Db, clubId: number, gap: number): SquadValue[] | null {
  if (gap <= 0) return null;
  const s = getUniverse(db)!.game_season;
  const men = squadValues(db, clubId, s).filter((p) => p.until > s && p.value > 0).map((p) => ({ ...p, relief: 0.85 * p.value + p.salary, loss: Math.pow(2, (p.ovr - 60) / 5) })).sort((a, b) => b.relief - a.relief).slice(0, 14);
  let best: typeof men | null = null, bl = Infinity;
  const go = (from: number, pick: typeof men, relief: number, loss: number) => {
    if (loss >= bl) return;
    if (relief >= gap) { best = pick; bl = loss; return; }
    if (pick.length === 3) return;
    for (let i = from; i < men.length; i++) go(i + 1, [...pick, men[i]!], relief + men[i]!.relief, loss + men[i]!.loss);
  };
  go(0, [], 0, 0);
  return best && (best as typeof men).map(({ relief: _r, loss: _l, ...p }) => p);
}
/**
 * v0.38: tu club crece con lo que gana en la pista. Antes su presupuesto fijo solo podía subir un poco cada año y un equipo que
 * peleaba arriba seguía cobrando como uno de media tabla. Cada verano recorre, como poco, un 25 % de lo que le falta para el presupuesto
 * medio de los clubes de ese puesto (el tuyo, el de arriba y el de abajo, ordenados por presupuesto). `next` es a lo que ya subía solo:
 * `raise` es lo que se añade para llegar a ese mínimo.
 */
export function meritRaise(db: Db, clubId: number, season: number, base: number, next: number): { rank: number; target: number; raise: number } | null {
  if (base <= 0 || getUniverse(db)?.user_club_id !== clubId) return null;
  const comp = db.rows<{ c: number }>("SELECT competition_id AS c FROM game WHERE season = ? AND home_id = ? AND stage = 'regular' AND competition_id IN (1, 2) LIMIT 1", [season, clubId])[0]?.c;
  if (!comp) return null;
  const table = standings(db, season, comp);
  const at = table.findIndex((r) => r.club_id === clubId);
  if (at < 0 || table[at]!.gp < 8) return null;
  const sizes = db.rows<{ b: number }>(`SELECT budget - budget_extra AS b FROM club WHERE id IN (${table.map((r) => r.club_id).join(',')}) AND id <> ? ORDER BY b DESC`, [clubId]).map((r) => r.b);
  const near = [at - 1, at, at + 1].map((i) => sizes[i]).filter((x): x is number => x !== undefined);
  if (!near.length) return null;
  const target = near.reduce((a, b) => a + b, 0) / near.length;
  return { rank: at + 1, target, raise: Math.max(0, Math.round((base + 0.25 * Math.max(0, target - base) - next) / 50_000) * 50_000) };
}

/** Premios en metálico de una temporada: título y final de cada competición y 350.000 € por jugar los playoffs ACB. */
export function seasonPrizes(db: Db, season: number): Map<number, number> {
  const results = db.rows<{ competition_id: number; champion_id: number | null; runner_up_id: number | null }>('SELECT competition_id, champion_id, runner_up_id FROM season_result WHERE season = ?', [season]);
  const prize = new Map<number, number>();
  const PRIZE: Record<number, [number, number]> = { 1: [2_000_000, 750_000], 2: [600_000, 0], 3: [1_000_000, 400_000], 4: [4_000_000, 1_500_000], 5: [1_500_000, 600_000], 6: [1_200_000, 500_000], 14: [6_000_000, 2_000_000], 16: [300_000, 100_000] };
  for (const r of results) {
    const [win, fin] = PRIZE[r.competition_id] ?? [0, 0];
    if (r.champion_id) prize.set(r.champion_id, (prize.get(r.champion_id) ?? 0) + win);
    if (r.runner_up_id) prize.set(r.runner_up_id, (prize.get(r.runner_up_id) ?? 0) + fin);
  }
  for (const s of db.rows<{ high_id: number; low_id: number }>('SELECT high_id, low_id FROM playoff_series WHERE season = ? AND round = 1 AND competition_id = 1', [season])) {
    for (const id of [s.high_id, s.low_id]) prize.set(id, (prize.get(id) ?? 0) + 350_000);
  }
  // v0.21: derechos de televisión de NBA Europe (12 M€ los permanentes, 6 M€ los de méritos).
  for (const id of nbaeMembers(db, season)) prize.set(id, (prize.get(id) ?? 0) + (isPermanent(db, id) ? NBAE_TV.permanent : NBAE_TV.merit));
  return prize;
}

/**
 * Cuentas de la temporada que acaba (antes de cerrarla): lo mismo que hará el verano, para el resumen.
 * El presupuesto previsto no incluye aún el efecto del objetivo si no se ha evaluado.
 */
/**
 * v0.16: dinero de la temporada que viene. Con la temporada terminada (verano), el presupuesto previsto (el que
 * tendrás al empezarla) y la masa salarial de los que siguen más los precontratos firmados; durante la temporada,
 * el presupuesto actual frente a los contratos que siguen el año que viene.
 */
export function nextSeasonMoney(db: Db, clubId: number) {
  const u = getUniverse(db)!;
  const next = u.game_season + 1;
  const budget = u.phase === 'fin' ? seasonForecast(db, clubId, u.game_season).nextBudget : db.rows<{ budget: number }>('SELECT budget FROM club WHERE id = ?', [clubId])[0]!.budget;
  const staying = Number(db.rows<{ s: number | null }>('SELECT SUM(salary) AS s FROM contract WHERE club_id = ? AND until >= ?', [clubId, next])[0]!.s ?? 0);
  const pre = Number(db.rows<{ s: number | null }>('SELECT SUM(salary) AS s FROM precontract WHERE club_id = ?', [clubId])[0]!.s ?? 0);
  // v0.24: con caja común, también cuenta la caja (la que tendrás al cerrar la temporada, o la de ahora).
  const withCash = isUserClub(db, clubId) && cashAuto(db);
  const cash = withCash ? Math.max(0, u.phase === 'fin' ? seasonForecast(db, clubId, u.game_season).cashEnd : db.rows<{ cash: number }>('SELECT cash FROM club WHERE id = ?', [clubId])[0]!.cash) : 0;
  return { budget, cash, withCash, payroll: staying + pre, room: budget + cash - staying - pre, forecast: u.phase === 'fin' };
}

/**
 * v0.20: el presupuesto vuelve poco a poco al tamaño natural del club (el de su primera temporada en la partida o el
 * que tenga al subir o bajar de categoría): cada año se recorta un 35 % de la diferencia, entre 0,6 y 1,8 veces ese
 * tamaño. Antes crecía sin freno (×1,16 al año de media en la prueba de 10 temporadas) y los sueldos no.
 */
export function budgetAnchor(db: Db, clubId: number, base: number): number {
  const a = JSON.parse(getSetting(db, 'budget.anchor') ?? '{}') as Record<number, number>;
  if (a[clubId] === undefined && base > 0) {
    a[clubId] = base;
    setSetting(db, 'budget.anchor', JSON.stringify(a));
  }
  return a[clubId] ?? base;
}
export function setBudgetAnchor(db: Db, clubId: number, value: number): void {
  const a = JSON.parse(getSetting(db, 'budget.anchor') ?? '{}') as Record<number, number>;
  a[clubId] = value;
  setSetting(db, 'budget.anchor', JSON.stringify(a));
}
export function nextBase(db: Db, clubId: number, base: number, factor: number): number {
  const anchor = budgetAnchor(db, clubId, base);
  const raw = base * factor;
  if (anchor <= 0) return raw;
  const r = Math.max(0.6, Math.min(1.8, raw / anchor));
  return anchor * (1 + (r - 1) * 0.65);
}

/**
 * v0.21: el tamaño natural del club crece con lo que hace (si no, un club que gana se quedaba estancado):
 *   cambio = 8 % × (% de victorias − 0,5) + competición europea jugada (NBA Europe +6 %, EuroLeague +3 %, EuroCup +1,5 %,
 *   Champions +1 %) + 3 % por un título (liga, Copa o europeo) + la mitad del objetivo de la directiva
 *   (entre −8 % y +10 % al año).
 */
export function growAnchor(db: Db, clubId: number, season: number, base: number): void {
  const anchor = budgetAnchor(db, clubId, base);
  const games = db.rows<{ c: number; n: number; w: number }>(
    `SELECT competition_id AS c, COUNT(*) AS n, SUM(CASE WHEN (home_id = ? AND home_pts > away_pts) OR (away_id = ? AND away_pts > home_pts) THEN 1 ELSE 0 END) AS w
     FROM game WHERE season = ? AND status = 'jugado' AND (home_id = ? OR away_id = ?) GROUP BY competition_id`,
    [clubId, clubId, season, clubId, clubId],
  );
  const n = games.reduce((a, g) => a + g.n, 0);
  if (!n) return;
  const wp = games.reduce((a, g) => a + g.w, 0) / n;
  const comps = new Set(games.map((g) => g.c));
  const euro = comps.has(14) ? 0.06 : comps.has(4) ? 0.03 : comps.has(5) ? 0.015 : comps.has(6) ? 0.01 : 0;
  const title = db.rows('SELECT 1 FROM season_result WHERE season = ? AND champion_id = ? AND competition_id IN (1, 2, 3, 4, 5, 6, 14)', [season, clubId]).length ? 0.03 : 0;
  let g = Math.max(-0.08, Math.min(0.1, 0.08 * (wp - 0.5) + euro + title + objectiveDelta(db, season, clubId) * 0.5));
  // v0.34: un club de la IA que no gasta ni el 60 % de lo que tiene no recibe más: baja un 5 %.
  const mine = db.rows<{ c: number | null }>('SELECT user_club_id AS c FROM universe')[0]?.c === clubId;
  if (!mine && !comps.has(NBA) && payroll(db, clubId) < 0.6 * base) g = Math.min(g, -0.05);
  // v0.34: cuanto más grande es el club, menos sigue creciendo (un club francés pasaba de 36 a 69 M€ en cuatro años):
  // a partir de 12,5 M€ se va frenando y con 62 M€ ya no crece. La NBA tiene su propia escala.
  const nba = comps.has(NBA);
  const brake = nba || g <= 0 ? 1 : Math.max(0, Math.min(1, 1.25 - anchor / 50_000_000));
  setBudgetAnchor(db, clubId, anchor * (1 + g * brake));
}

export function seasonForecast(db: Db, clubId: number, season: number) {
  const c = db.rows<{ budget: number; cash: number; budget_extra: number; gate: number }>('SELECT budget, cash, budget_extra, gate FROM club WHERE id = ?', [clubId])[0]!;
  const base = c.budget - c.budget_extra;
  const wages = payroll(db, clubId);
  const pz = seasonPrizes(db, season).get(clubId) ?? 0;
  const inc = seasonIncome(db, clubId, season, base);
  const cash = c.cash + (c.budget - wages) + pz + inc.sponsor - inc.costs;
  const obj = objectiveDelta(db, season, clubId);
  const net = c.gate + inc.sponsor + pz - inc.costs;
  const factor = Math.max(0.82, Math.min(1.25, 1 + (net / Math.max(1, base)) * 0.5 + obj + (cash > base * 0.9 ? 0.05 : 0) + (cash < 0 ? -0.1 : 0)));
  const merit = meritRaise(db, clubId, season, base, nextBase(db, clubId, base, factor));
  return { budget: c.budget, base, wages, gate: c.gate, sponsor: inc.sponsor, costs: inc.costs, prizes: pz, cashNow: c.cash, cashEnd: cash, nextBudget: Math.round(nextBase(db, clubId, base, factor) / 50_000) * 50_000 + (merit?.raise ?? 0), merit, objective: obj };
}

/**
 * Pretemporada de los clubes de la IA y paso de la economía a la temporada nueva.
 * Se llama dentro de la transacción de startNewSeason, con la temporada nueva ya fijada.
 */
export function offseason(db: Db, oldSeason: number, newSeason: number, userClub: number | null, events: string[]): void {
  const u = getUniverse(db)!;
  const rng = new Rng(mixSeed(u.seed, newSeason * 31337));
  const ovrOf = (id: number) => db.rows<{ ovr: number }>('SELECT ovr FROM player_attributes WHERE player_id = ? AND season = ?', [id, newSeason])[0]?.ovr ?? 40;

  // 1. Economía de la temporada que termina: sueldos pagados, premios, caja y presupuesto nuevo.
  const prize = seasonPrizes(db, oldSeason);
  for (const c0 of db.rows<{ id: number; budget: number; cash: number; budget_extra: number; gate: number; competition_id: number | null }>('SELECT id, budget, cash, budget_extra, gate, competition_id FROM club')) {
    const c = { ...c0, base: c0.budget - (c0.budget_extra ?? 0) };
    const wages = payroll(db, c.id);
    const tIn = Number(db.rows<{ s: number | null }>("SELECT SUM(fee) AS s FROM transfer WHERE season = ? AND to_club = ? AND kind = 'traspaso'", [oldSeason, c.id])[0]!.s ?? 0);
    const tOut = Number(db.rows<{ s: number | null }>("SELECT SUM(fee) AS s FROM transfer WHERE season = ? AND from_club = ? AND kind = 'traspaso'", [oldSeason, c.id])[0]!.s ?? 0);
    const pz = prize.get(c.id) ?? 0;
    // Ingresos y gastos: la taquilla ya entró en la caja partido a partido; el patrocinio y los gastos fijos, ahora.
    const inc = seasonIncome(db, c.id, oldSeason, c.base);
    let cash = c.cash + (c.budget - wages) + pz + inc.sponsor - inc.costs;
    db.exec(
      'INSERT OR REPLACE INTO club_season_finance (season, club_id, budget, wages, prizes, transfers_in, transfers_out, cash_end, gate, sponsor, costs) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
      [oldSeason, c.id, c.budget, wages, pz, tIn, tOut, cash, c.gate ?? 0, inc.sponsor, inc.costs],
    );
    // Presupuesto nuevo: lo que el club ha generado (taquilla, patrocinio y premios menos gastos), el objetivo
    // de la directiva, las deudas y la caja de sobra que se reinvierte.
    const obj = objectiveDelta(db, oldSeason, c.id);
    const reinvest = cash > c.base * 0.9 ? 0.05 : 0;
    const net = (c.gate ?? 0) + inc.sponsor + pz - inc.costs;
    const factor = Math.max(0.82, Math.min(1.25, 1 + (net / Math.max(1, c.base)) * 0.5 + obj + reinvest + (cash < 0 ? -0.1 : 0)));
    // La caja pasada a salarios solo vale para la temporada en que se pasó: el presupuesto nuevo parte del base.
    // v0.20: los clubes de la IA no acumulan caja sin fin: lo que pase de medio presupuesto se lo queda la propiedad
    // (deudas, pabellón, otras secciones). Tu club guarda todo lo que ahorres.
    if (c.id !== userClub && c.base > 0) cash = Math.min(cash, c.base * 0.5);
    // v0.34: la propiedad no deja que un club de la IA deba más de un 30 % de su presupuesto.
    if (c.id !== userClub && c.base > 0) cash = Math.max(cash, -0.3 * c.base);
    // v0.33: el impuesto de lujo de la NBA lo cubre la propiedad, y el déficit de la G League, su franquicia.
    if (c.id !== userClub && (c.competition_id === NBA || c.competition_id === GLEAGUE)) cash = Math.max(cash, 0);
    // v0.21: el tamaño natural también crece (o mengua) con la temporada (ver growAnchor).
    if (c.base > 0) growAnchor(db, c.id, oldSeason, c.base);
    cashReason(db, 'Cierre de temporada (patrocinio, premios, gastos y lo que sobró del presupuesto)');
    // v0.38: y, si es el tuyo, con el sitio en el que acaba (ver meritRaise).
    const merit = c.id === userClub ? meritRaise(db, c.id, oldSeason, c.base, nextBase(db, c.id, c.base, factor)) : null;
    const up = merit?.raise ?? 0;
    db.exec('UPDATE club SET cash = ?, budget = ?, budget_extra = 0, gate = 0 WHERE id = ?', [cash, c.base > 0 ? round(nextBase(db, c.id, c.base, factor), 50_000) + up : 0, c.id]);
    if (merit && up > 0) {
      setBudgetAnchor(db, c.id, budgetAnchor(db, c.id, c.base) + up);
      if (up >= 200_000) {
        const text = `El club crece: acabar ${merit.rank}.º trae socios y patrocinadores, y el presupuesto fijo sube ${eur(up)} más al año.`;
        addNews(db, 'finanzas', text, c.id, null, { type: 'club' });
        events.push(text);
      }
    }
  }

  // 1b. v0.13: precontratos firmados durante la temporada: el jugador llega a su nuevo club.
  for (const pc of db.rows<{ player_id: number; club_id: number; salary: number; years: number; name: string; retired: number; bonus: number; opt_out: number }>('SELECT x.player_id, x.club_id, x.salary, x.years, x.bonus, x.opt_out, p.name, p.retired FROM precontract x JOIN player p ON p.id = x.player_id')) {
    if (pc.retired) continue;
    const until = newSeason + pc.years - 1;
    const from = db.rows<{ club_id: number | null }>('SELECT club_id FROM player WHERE id = ?', [pc.player_id])[0]?.club_id ?? null;
    db.exec('DELETE FROM loan WHERE player_id = ?', [pc.player_id]);
    db.exec('DELETE FROM lineup WHERE player_id = ?', [pc.player_id]);
    db.exec('UPDATE player SET club_id = ?, number = NULL, morale = MAX(morale, 70) WHERE id = ?', [pc.club_id, pc.player_id]);
    const nums = new Set(db.rows<{ number: number }>('SELECT number FROM player WHERE club_id = ? AND number IS NOT NULL', [pc.club_id]).map((x) => x.number));
    db.exec('UPDATE player SET number = ? WHERE id = ?', [freeNumber(rng, nums), pc.player_id]);
    db.exec('INSERT OR REPLACE INTO contract (player_id, club_id, salary, until, clause, bonus, opt_out) VALUES (?,?,?,?,NULL,?,?)', [pc.player_id, pc.club_id, pc.salary, until, pc.bonus ?? 0, pc.opt_out ?? 0]);
    db.exec('INSERT INTO transfer (season, day, player_id, from_club, to_club, fee, salary, until, kind) VALUES (?,?,?,?,?,?,?,?,?)', [newSeason, 0, pc.player_id, from, pc.club_id, 0, pc.salary, until, 'libre']);
    if (pc.club_id === userClub) events.push(`${pc.name} llega por el precontrato firmado: ${eur(pc.salary)} por temporada hasta ${until + 1}.`);
  }
  db.exec('DELETE FROM precontract');

  // 2. Contratos que terminan: la IA renueva a los que le sirven; el resto, y los del usuario no renovados, quedan libres.
  // v0.33: primero los mejores y contando solo a los que siguen (antes contaban también los sueldos que terminaban, en
  // cualquier orden, y una franquicia se quedaba sin sitio para su estrella). En la NBA, a sus tres mejores les puede
  // renovar pasándose un 20 % del presupuesto (derechos Bird).
  const expiring = db.rows<{ player_id: number; club_id: number; salary: number; comp: number | null }>(
    `SELECT k.player_id, k.club_id, k.salary, c.competition_id AS comp FROM contract k JOIN club c ON c.id = k.club_id
     LEFT JOIN player_attributes a ON a.player_id = k.player_id AND a.season = ? WHERE k.until < ? ORDER BY COALESCE(a.ovr, 0) DESC, k.player_id`, [newSeason, newSeason]);
  let freed = 0;
  for (const c of expiring) {
    const p = db.rows<{ name: string; birth_year: number; potential_est: number; morale: number }>('SELECT name, birth_year, potential_est, morale FROM player WHERE id = ?', [c.player_id])[0]!;
    const econ = { ovr: ovrOf(c.player_id), age: newSeason - p.birth_year, potential_est: p.potential_est, morale: p.morale };
    let renew = false;
    if (c.club_id !== userClub) {
      const median = db.rows<{ ovr: number }>(
        'SELECT a.ovr FROM player x JOIN player_attributes a ON a.player_id = x.id AND a.season = ? WHERE x.club_id = ? AND x.retired = 0 ORDER BY a.ovr DESC LIMIT 1 OFFSET 6',
        [newSeason, c.club_id],
      )[0]?.ovr ?? 0;
      const better = db.rows<{ n: number }>('SELECT COUNT(*) AS n FROM player x JOIN player_attributes a ON a.player_id = x.id AND a.season = ? WHERE x.club_id = ? AND x.retired = 0 AND a.ovr > ?', [newSeason, c.club_id, econ.ovr])[0]!.n;
      const committed = Number(db.rows<{ s: number | null }>('SELECT SUM(salary) AS s FROM contract WHERE club_id = ? AND until >= ?', [c.club_id, newSeason])[0]!.s ?? 0);
      const budget = db.rows<{ budget: number }>('SELECT budget FROM club WHERE id = ?', [c.club_id])[0]!.budget;
      const ask = askSalary(econ);
      const cap = budget * (c.comp === NBA && better < 3 ? 1.2 : 1);
      // v0.36: no renueva a otro del mismo puesto si ya tiene tres iguales o mejores con contrato.
      const same = db.rows<{ n: number }>('SELECT COUNT(*) AS n FROM player x JOIN player_attributes a ON a.player_id = x.id AND a.season = ? JOIN contract k ON k.player_id = x.id WHERE x.club_id = ? AND x.retired = 0 AND k.until >= ? AND a.ovr >= ? AND x.pos1 = (SELECT pos1 FROM player WHERE id = ?)', [newSeason, c.club_id, newSeason, econ.ovr, c.player_id])[0]!.n;
      renew = econ.ovr >= median && (econ.age <= 33 || econ.ovr >= median + 5) && committed + ask <= cap && same < 3;
      if (renew) db.exec('UPDATE contract SET salary = ?, until = ? WHERE player_id = ?', [ask, newSeason + (better < 3 && econ.age <= 31 ? rng.int(1, 3) : rng.int(0, 2)), c.player_id]);
    }
    // v0.37: si ha estado cedido y a gusto, y ese club le quiere (entre sus 10 mejores) y le puede pagar, se queda allí.
    const host = hostOf(db, c.player_id, oldSeason);
    if (host && host.club !== userClub && host.club !== c.club_id && host.h >= 0.3 && (!renew || rng.chance(0.25 + 0.5 * host.h))) {
      const hc = db.rows<{ name: string; budget: number }>('SELECT name, budget FROM club WHERE id = ?', [host.club])[0];
      const above = db.rows<{ n: number }>('SELECT COUNT(*) AS n FROM player x JOIN player_attributes a ON a.player_id = x.id AND a.season = ? WHERE x.club_id = ? AND x.retired = 0 AND a.ovr > ?', [newSeason, host.club, econ.ovr])[0]!.n;
      const committed = Number(db.rows<{ s: number | null }>('SELECT SUM(salary) AS s FROM contract WHERE club_id = ? AND until >= ?', [host.club, newSeason])[0]!.s ?? 0);
      const pay = round(askSalary(econ) * bondSalaryF(host), 5_000);
      if (hc && above < 10 && committed + pay <= hc.budget && rosterSize(db, host.club) < ROSTER_MAX && !cupoAllowsIn(db, host.club, db.rows<{ n: string }>('SELECT nationality AS n FROM player WHERE id = ?', [c.player_id])[0]!.n)) {
        const until = newSeason + rng.int(1, 2);
        db.exec('DELETE FROM lineup WHERE player_id = ?', [c.player_id]);
        db.exec('UPDATE player SET club_id = ?, number = NULL WHERE id = ?', [host.club, c.player_id]);
        const nums = new Set(db.rows<{ number: number }>('SELECT number FROM player WHERE club_id = ? AND number IS NOT NULL', [host.club]).map((x) => x.number));
        db.exec('UPDATE player SET number = ? WHERE id = ?', [freeNumber(rng, nums), c.player_id]);
        db.exec('INSERT OR REPLACE INTO contract (player_id, club_id, salary, until) VALUES (?,?,?,?)', [c.player_id, host.club, pay, until]);
        db.exec('INSERT INTO transfer (season, day, player_id, from_club, to_club, fee, salary, until, kind) VALUES (?,?,?,?,?,?,?,?,?)', [newSeason, 0, c.player_id, c.club_id, host.club, 0, pay, until, 'libre']);
        if (c.club_id === userClub) events.push(`${p.name} acaba contrato contigo y se queda en ${hc.name}, donde estaba cedido y a gusto.`);
        continue;
      }
    }
    if (!renew) {
      db.exec('DELETE FROM contract WHERE player_id = ?', [c.player_id]);
      db.exec('DELETE FROM lineup WHERE player_id = ?', [c.player_id]);
      db.exec('UPDATE player SET club_id = NULL, number = NULL WHERE id = ?', [c.player_id]);
      freed++;
      if (c.club_id === userClub) events.push(`${p.name} termina contrato y deja tu club.`);
    }
  }
  if (freed) events.push(`${freed} jugadores acaban contrato y salen al mercado.`);

  // 3. Nuevos agentes libres generados para que el mercado no se seque.
  addFreeAgents(db, rng, 24, newSeason);

  // 3b. v0.33: los mejores agentes libres encuentran equipo (freeagency.ts).
  poachRound(db, newSeason, userClub, rng, 12);
  freeAgencyRound(db, newSeason, userClub, rng, { max: 60, minOvr: 78 });

  // 4. La IA completa plantillas con agentes libres (mejor media que quepa en su presupuesto).
  const freeAgents = () =>
    db.rows<{ id: number; name: string; ovr: number; birth_year: number; potential_est: number; morale: number; nationality: string; pos1: string; pos2: string | null }>(
      `SELECT p.id, p.name, a.ovr, p.birth_year, p.potential_est, p.morale, p.nationality, p.pos1, p.pos2 FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ?
       WHERE p.club_id IS NULL AND p.retired = 0 AND p.youth = 0 ORDER BY a.ovr DESC`,
      [newSeason],
    );
  let signed = 0;
  const pool = freeAgents(); // v0.34: una lista para todos, de la que se van quitando los que firman
  for (const c of db.rows<{ id: number; name: string; budget: number; country: string }>(`SELECT id, name, budget, country FROM club WHERE id IS NOT ? AND competition_id IS NOT ${NCAA} ORDER BY reputation DESC`, [userClub])) {
    let n = rosterSize(db, c.id);
    let guard = 0;
    while (n < 12 && guard++ < 6) {
      const room = c.budget - payroll(db, c.id);
      const nac = db.rows<{ nationality: string }>('SELECT nationality FROM player WHERE club_id = ? AND retired = 0', [c.id]).filter((x) => x.nationality === 'ES').length;
      const needNac = c.country === 'ES' && nac < 4 + Math.max(0, n - 11);
      // v0.36: de los 40 mejores que puede pagar, el que más le aporta a la plantilla que le queda (squadfit.ts).
      const squad = db.rows<{ pos1: string; pos2: string | null; ovr: number }>('SELECT p.pos1, p.pos2, a.ovr FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ? WHERE p.club_id = ? AND p.retired = 0', [newSeason, c.id]);
      const can: typeof pool = [];
      for (const f of pool) { if (can.length >= 40) break; if (askSalary({ ovr: f.ovr, age: newSeason - f.birth_year, potential_est: f.potential_est, morale: f.morale }) <= Math.max(room, MIN_SALARY) && !cupoAllowsIn(db, c.id, f.nationality) && (!needNac || f.nationality === 'ES')) can.push(f); }
      const val = new Map(can.map((f) => [f.id, addValue(squad, f)]));
      const fa = can.sort((a, b) => val.get(b.id)! - val.get(a.id)! || b.ovr - a.ovr)[0];
      if (!fa) break;
      pool.splice(pool.indexOf(fa), 1);
      const ask = askSalary({ ovr: fa.ovr, age: newSeason - fa.birth_year, potential_est: fa.potential_est, morale: fa.morale });
      const until = newSeason + rng.int(0, 2);
      db.exec('UPDATE player SET club_id = ? WHERE id = ?', [c.id, fa.id]);
      const nums = new Set(db.rows<{ number: number }>('SELECT number FROM player WHERE club_id = ? AND number IS NOT NULL', [c.id]).map((x) => x.number));
      db.exec('UPDATE player SET number = ? WHERE id = ?', [freeNumber(rng, nums), fa.id]);
      db.exec('INSERT OR REPLACE INTO contract (player_id, club_id, salary, until) VALUES (?,?,?,?)', [fa.id, c.id, ask, until]);
      db.exec('INSERT INTO transfer (season, day, player_id, from_club, to_club, fee, salary, until, kind) VALUES (?,?,?,?,?,?,?,?,?)', [newSeason, 0, fa.id, null, c.id, 0, ask, until, 'libre']);
      if (fa.ovr >= 62) db.exec('INSERT INTO news (season, day, club_id, player_id, kind, text) VALUES (?,?,?,?,?,?)', [newSeason, 0, c.id, fa.id, 'fichaje', `${c.name} ficha a ${fa.name} (agente libre).`]);
      n++;
      signed++;
    }
  }
  if (signed) events.push(`Los clubes firman a ${signed} agentes libres en pretemporada.`);
}

/** Contrato mínimo para los jóvenes de cantera y los fichajes de relleno. */
export function rookieContract(db: Db, playerId: number, clubId: number, season: number) {
  db.exec('INSERT OR REPLACE INTO contract (player_id, club_id, salary, until) VALUES (?,?,?,?)', [playerId, clubId, rookieSalaryOf(db, playerId, season), season + 2]);
}

/* ───────────── Precontratos (v0.13; NCAA y NBA, v0.14) ───────────── */

/**
 * Fichar para la temporada siguiente a un jugador al que le acaba el contrato: se negocia como un fichaje libre
 * (el jugador decide por el sueldo y los años) y llega al empezar la temporada nueva, sin traspaso. Su club actual
 * ya no puede renovarle. v0.14: también universitarios (les queden o no años de NCAA; el acuerdo se anula si salen
 * en la primera ronda del draft, y en pretemporada se incorporan ya) y jugadores NBA en su último año a los que su
 * equipo no renovaría (ver outlook.ts).
 */
export function signPrecontract(db: Db, clubId: number, playerId: number, salary: number, years: number): MarketResult {
  const e = econOf(db, playerId);
  if (e.retired || e.youth) return { ok: false, message: 'No se puede.' };
  if (e.club_id === null) return { ok: false, message: 'Es agente libre: fíchalo directamente.' };
  const guest = e.club_id === clubId && db.rows('SELECT 1 FROM loan WHERE player_id = ? AND club_id = ? AND owner_id <> ?', [playerId, clubId, clubId]).length > 0;
  if (e.club_id === clubId && !guest) return { ok: false, message: 'Ya es tu jugador: renuévale.' };
  const ncaa = isNcaaClub(db, e.club_id);
  if (!ncaa && (e.until === null || e.until > e.season)) return { ok: false, message: `${e.name} tiene contrato más allá de esta temporada.` };
  if (retiringNow(db, playerId)) return { ok: false, message: `${e.name} ha anunciado que se retira al final de la temporada.` };
  const ol = outlookOf(db, playerId, clubId, e.season);
  if (!ol.ok) return { ok: false, message: `${e.name}: ${ol.detail}` };
  const prev = db.rows<{ club_id: number }>('SELECT club_id FROM precontract WHERE player_id = ?', [playerId])[0];
  if (prev && prev.club_id !== clubId) return { ok: false, message: `${e.name} ya tiene un acuerdo con otro club para la temporada que viene.` };
  if (prev) return { ok: false, message: `Ya tienes un acuerdo con ${e.name}.` };
  const cupoIn = cupoAllowsIn(db, clubId, e.nationality);
  if (cupoIn) return { ok: false, message: cupoIn };
  years = Math.max(1, Math.min(4, Math.round(years)));
  const factor = ol.kind === 'europa' ? undefined : ol.factor;
  // Universitario en pretemporada (la NCAA aún no ha empezado): deja la universidad y se incorpora ya.
  if (ncaa && e.phase === 'regular' && e.day === 0) {
    if (rosterSize(db, clubId) >= ROSTER_MAX) return { ok: false, message: `Tu plantilla ya tiene ${ROSTER_MAX} jugadores.` };
    const budget = wageLimit(db, clubId);
    if (payroll(db, clubId) + salary > budget) return { ok: false, message: `No cabe en tu presupuesto salarial${cashAuto(db) ? ' (ni con la caja)' : ''}: te quedan ${eur(Math.max(0, budget - payroll(db, clubId)))}.` };
    const say = playerDecision(db, playerId, clubId, { salary, years, clause: null, promise: null, factor });
    if (!say.ok) return say;
    const until = e.season + years - 1;
    const from = e.club_id;
    transaction(db, () => {
      db.exec('DELETE FROM lineup WHERE player_id = ?', [playerId]);
      db.exec('UPDATE player SET club_id = ?, morale = MAX(morale, 72) WHERE id = ?', [clubId, playerId]);
      const nums = new Set(db.rows<{ number: number }>('SELECT number FROM player WHERE club_id = ? AND number IS NOT NULL', [clubId]).map((x) => x.number));
      db.exec('UPDATE player SET number = ? WHERE id = ?', [freeNumber(new Rng(playerId), nums), playerId]);
      db.exec('INSERT OR REPLACE INTO contract (player_id, club_id, salary, until, clause) VALUES (?,?,?,?,NULL)', [playerId, clubId, salary, until]);
      logTransfer(db, playerId, from, clubId, 0, salary, until, 'universidad');
      addNews(db, 'fichaje', `${e.name} deja la universidad (${clubName(db, from)}) y ficha por ${clubName(db, clubId)} hasta ${until + 1}: ${eur(salary)} por temporada.`, clubId, playerId, { type: 'player', id: playerId });
      bumpRevision(db);
    });
    return { ok: true, message: `${e.name} deja la universidad y se incorpora ya a tu equipo.` };
  }
  // Plantilla y sueldos de la temporada que viene: contratos que siguen más los precontratos ya firmados.
  const next = e.season + 1;
  const staying = db.rows<{ n: number; s: number | null }>('SELECT COUNT(*) AS n, SUM(salary) AS s FROM contract WHERE club_id = ? AND until >= ?', [clubId, next])[0]!;
  const pre = db.rows<{ n: number; s: number | null }>('SELECT COUNT(*) AS n, SUM(salary) AS s FROM precontract WHERE club_id = ?', [clubId])[0]!;
  if (staying.n + pre.n >= ROSTER_MAX) return { ok: false, message: `La temporada que viene ya tendrías ${ROSTER_MAX} jugadores.` };
  const nm = nextSeasonMoney(db, clubId);
  if (salary > nm.room) return { ok: false, message: `Con el presupuesto ${nm.forecast ? 'de la temporada que viene' : 'actual'} (${eur(nm.budget)}${nm.withCash ? ` más ${eur(nm.cash)} de caja` : ''}), para la temporada que viene te quedan ${eur(Math.max(0, nm.room))}.` };
  const say = playerDecision(db, playerId, clubId, { salary, years, clause: null, promise: null, factor });
  if (!say.ok) return say;
  transaction(db, () => {
    db.exec('INSERT INTO precontract (player_id, club_id, salary, years, season, day, cond) VALUES (?,?,?,?,?,?,?)', [playerId, clubId, salary, years, e.season, e.day, ol.cond]);
    addNews(db, 'fichaje', `${clubName(db, clubId)} cierra el fichaje de ${e.name} para la temporada que viene: ${eur(salary)} por temporada durante ${years} ${years === 1 ? 'año' : 'años'}${ol.cond === 'draft' ? ' (si no sale en la primera ronda del draft)' : ''}.`, clubId, playerId, { type: 'player', id: playerId });
    bumpRevision(db);
  });
  return { ok: true, message: `Acuerdo cerrado: ${e.name} llegará al empezar la temporada que viene${ol.cond === 'draft' ? ', salvo que le elijan en la primera ronda del draft' : ''}.` };
}

export function cancelPrecontract(db: Db, clubId: number, playerId: number): MarketResult {
  const r = db.rows<{ name: string }>('SELECT p.name FROM precontract x JOIN player p ON p.id = x.player_id WHERE x.player_id = ? AND x.club_id = ?', [playerId, clubId])[0];
  if (!r) return { ok: false, message: 'No hay acuerdo.' };
  transaction(db, () => {
    db.exec('DELETE FROM precontract WHERE player_id = ?', [playerId]);
    bumpRevision(db);
  });
  return { ok: true, message: `Acuerdo con ${r.name} anulado.` };
}

/**
 * Mis acuerdos y candidatos: los 120 mejores a los que les acaba el contrato fuera de tu club (Europa y España),
 * los jugadores NBA en su último año y los 80 mejores universitarios (v0.14), con lo que piden y su situación.
 */
export function precontractView(db: Db, clubId: number) {
  const u = getUniverse(db)!;
  const mine = db.rows<{ id: number; name: string; pos1: string; ovr: number; age: number; club: string | null; salary: number; years: number; cond: string | null }>(
    `SELECT p.id, p.name, p.pos1, a.ovr, ? - p.birth_year AS age, c.name AS club, x.salary, x.years, x.cond FROM precontract x JOIN player p ON p.id = x.player_id
     JOIN player_attributes a ON a.player_id = p.id AND a.season = ? LEFT JOIN club c ON c.id = p.club_id WHERE x.club_id = ? ORDER BY a.ovr DESC`,
    [u.game_season, u.game_season, clubId],
  );
  type T = { id: number; name: string; pos1: string; pos2: string | null; ovr: number; age: number; club: string; club_id: number; salary: number | null; nationality: string; potential_est: number; morale: number; comp: number | null };
  const cols = `p.id, p.name, p.pos1, p.pos2, a.ovr, ? - p.birth_year AS age, c.name AS club, c.id AS club_id, k.salary, p.nationality, p.potential_est, p.morale, c.competition_id AS comp`;
  const notPre = `AND p.id NOT IN (SELECT player_id FROM precontract) AND (p.retiring IS NULL OR p.retiring <> ${u.game_season})`;
  const europe = db.rows<T>(
    `SELECT ${cols} FROM contract k JOIN player p ON p.id = k.player_id JOIN club c ON c.id = k.club_id JOIN player_attributes a ON a.player_id = p.id AND a.season = ?
     WHERE k.until <= ? AND k.club_id <> ? AND p.retired = 0 AND p.youth = 0 AND c.competition_id IS NOT ${NCAA} AND c.competition_id IS NOT ${NBA} ${notPre} ORDER BY a.ovr DESC LIMIT 120`,
    [u.game_season, u.game_season, u.game_season, clubId],
  );
  const nba = db.rows<T>(
    `SELECT ${cols} FROM contract k JOIN player p ON p.id = k.player_id JOIN club c ON c.id = k.club_id JOIN player_attributes a ON a.player_id = p.id AND a.season = ?
     WHERE k.until <= ? AND p.retired = 0 AND c.competition_id = ${NBA} ${notPre} ORDER BY a.ovr DESC LIMIT 120`,
    [u.game_season, u.game_season, u.game_season],
  );
  const ncaa = db.rows<T>(
    `SELECT ${cols} FROM player p JOIN club c ON c.id = p.club_id AND c.competition_id = ${NCAA} JOIN player_attributes a ON a.player_id = p.id AND a.season = ?
     LEFT JOIN contract k ON k.player_id = p.id WHERE p.retired = 0 ${notPre} ORDER BY a.ovr + 0.5 * (p.potential_est - a.ovr) DESC LIMIT 80`,
    [u.game_season, u.game_season],
  );
  const ask = (t: T) => askSalary({ ovr: t.ovr, age: t.age + 1, potential_est: t.potential_est, morale: t.morale });
  const withOutlook = (rows: T[]) => rows.map((t) => {
    const o = outlookOf(db, t.id, clubId, u.game_season);
    return { ...t, ask: Math.round((ask(t) * (o.kind === 'europa' ? 1 : o.factor)) / 10_000) * 10_000, outlook: { ok: o.ok, label: o.label, detail: o.detail, kind: o.kind } };
  }).sort((a, b) => Number(b.outlook.ok) - Number(a.outlook.ok)); // primero los que escuchan ofertas
  return {
    season: u.game_season,
    phase: u.phase,
    /** En pretemporada los universitarios se incorporan ya. */
    ncaaNow: u.phase === 'regular' && u.game_day === 0,
    mine,
    targets: europe.map((t) => ({ ...t, ask: Math.round((ask(t) * playerStepDown(db, t.id, clubId)) / 10_000) * 10_000, outlook: { ok: true, label: '', detail: '', kind: 'europa' as const } })),
    nba: withOutlook(nba),
    ncaa: withOutlook(ncaa),
  };
}


/** v0.24: guarda la prima y la opción de salida de un acuerdo de tu club (contrato o precontrato). */
export function applyDealExtras(db: Db, playerId: number, x: { bonus: number; optOut: boolean } | null): void {
  const u = getUniverse(db);
  if (!u?.user_club_id) return;
  const bonus = Math.max(0, Math.round((x?.bonus ?? 0) / 5_000) * 5_000);
  const opt = x?.optOut ? 1 : 0;
  if (db.rows('SELECT 1 FROM precontract WHERE player_id = ? AND club_id = ?', [playerId, u.user_club_id]).length) db.exec('UPDATE precontract SET bonus = ?, opt_out = ? WHERE player_id = ?', [bonus, opt, playerId]);
  else if (db.rows('SELECT 1 FROM contract WHERE player_id = ? AND club_id = ?', [playerId, u.user_club_id]).length) db.exec('UPDATE contract SET bonus = ?, opt_out = ? WHERE player_id = ?', [bonus, opt, playerId]);
}

/**
 * v0.24: al cerrar la temporada, primas por objetivos (si la directiva da el objetivo por cumplido o superado, salen
 * de la caja) y opciones de salida (el jugador se va libre si en el mercado le pagarían un 15 % más).
 */
export function closeSeasonDeals(db: Db, season: number, userClub: number | null): string[] {
  if (!userClub) return [];
  const out: string[] = [];
  const res = db.rows<{ result: string | null }>('SELECT result FROM objective WHERE season = ? AND club_id = ?', [season, userClub])[0]?.result ?? null;
  const bon = db.rows<{ player_id: number; name: string; bonus: number }>('SELECT c.player_id, p.name, c.bonus FROM contract c JOIN player p ON p.id = c.player_id WHERE c.club_id = ? AND c.bonus > 0', [userClub]);
  if (bon.length) {
    const total = bon.reduce((a, b) => a + b.bonus, 0);
    if (res === 'cumplido' || res === 'superado') {
      cashReason(db, 'Primas por objetivos');
      db.exec('UPDATE club SET cash = cash - ? WHERE id = ?', [total, userClub]);
      const msg = `Objetivo cumplido: pagas ${eur(total)} en primas (${bon.map((b) => b.name).join(', ')}).`;
      addNews(db, 'finanzas', msg, userClub, null, { type: 'finanzas' });
      out.push(msg);
    } else out.push(`Sin objetivo cumplido no hay primas: te ahorras ${eur(total)}.`);
  }
  for (const c of db.rows<{ player_id: number; name: string; salary: number; until: number }>('SELECT c.player_id, p.name, c.salary, c.until FROM contract c JOIN player p ON p.id = c.player_id WHERE c.club_id = ? AND c.opt_out = 1 AND c.until > ? AND p.retired = 0', [userClub, season])) {
    const e = econOf(db, c.player_id);
    const market = askSalary({ ...e.econ, age: e.econ.age + 1 });
    if (market > c.salary * 1.15) {
      db.exec('UPDATE contract SET until = ? WHERE player_id = ?', [season, c.player_id]);
      const msg = `${c.name} ejerce su opción de salida: en el mercado le pagarían unos ${eur(market)} y se irá libre este verano si no le renuevas.`;
      addNews(db, 'contrato', msg, userClub, c.player_id, { type: 'player', id: c.player_id });
      out.push(msg);
    }
  }
  return out;
}
