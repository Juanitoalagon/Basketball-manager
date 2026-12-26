/**
 * Mercado de traspasos (v0.6): ventanas, negociación con contraoferta y paciencia, cláusulas de rescisión,
 * ofertas de la IA por tus jugadores, intercambios y traspasos entre clubes de la IA.
 *
 * Todo es determinista a partir de la semilla del universo y del día.
 */
import { awaySalaryF, bondNow, bondSalaryF, bondStepF, hostOf } from './bond';
import { traitSalaryF } from './personality';
import { leagueRoundPlayed } from './calendar';
import { Rng, mixSeed } from './rng';
import { fansOnMove } from './fans';
import { imbalance, squadValue } from './squadfit';
import type { Pos } from './attributes';
import { type Db, bumpRevision, transaction, cashReason } from './schema';
import { getUniverse, freeNumber } from './season';
import { aiRefillNationals, canRefillNationals, cupoAllowsIn, cupoAllowsOut, cupoCounts } from './world';
import { cupoOf, CUPO_RULES } from './names';
import { NBA, NCAA, NCAA_MSG, isNcaaClub } from './leagues';
import { tieOf, tieSalaryF } from './legends';
import { expInClub, pirContexts } from './context';
import { type PromiseTerms, effectiveDiscount } from './promises';
import { ROSTER_MAX, ROSTER_MIN, addNews, askSalary, econOf, marketValue, payroll, wageLimit, type MarketResult } from './market';

const round = (x: number, step: number) => Math.max(step, Math.round(x / step) * step);
const eur = (x: number) => (Math.abs(x) >= 1e6 ? `${(x / 1e6).toLocaleString('es-ES', { maximumFractionDigits: 2 })} M€` : `${Math.round(x / 1000).toLocaleString('es-ES')} mil €`);
const clubName = (db: Db, id: number | null) => (id ? db.rows<{ name: string }>('SELECT name FROM club WHERE id = ?', [id])[0]?.name ?? '¿?' : 'agente libre');
const rosterSize = (db: Db, clubId: number) => Number(db.rows<{ n: number }>('SELECT COUNT(*) AS n FROM player WHERE club_id = ? AND retired = 0', [clubId])[0]!.n);

export const clubComp = (db: Db, id: number) => db.rows<{ c: number | null }>('SELECT competition_id AS c FROM club WHERE id = ?', [id])[0]?.c ?? null;

/* ───────────── Ventanas ───────────── */

export interface WindowState { open: boolean; name: 'verano' | 'temporada' | null; label: string }
/**
 * Mercado de traspasos: abierto en verano (temporada terminada) y durante la liga regular hasta jugar
 * la jornada 31, como en la ACB, donde se puede fichar hasta poco antes de los playoffs.
 * Los agentes libres se pueden fichar siempre, salvo en playoffs.
 */
export const MARKET_DEADLINE = 30;
export function windowState(db: Db): WindowState {
  const u = getUniverse(db)!;
  if (u.phase === 'fin' || u.phase === 'eleccion' || (u.phase === 'regular' && u.game_day === 0)) return { open: true, name: 'verano', label: 'Mercado de verano abierto' };
  if (u.phase === 'regular' && leagueRoundPlayed(db, u.game_season) < MARKET_DEADLINE) return { open: true, name: 'temporada', label: `Mercado abierto hasta la jornada ${MARKET_DEADLINE} (cierra al jugar la ${MARKET_DEADLINE + 1})` };
  if (u.phase === 'regular') return { open: false, name: null, label: 'Mercado de traspasos cerrado hasta el verano (cerró tras la jornada 30)' };
  return { open: false, name: null, label: 'Mercado cerrado durante los playoffs' };
}
const closedMsg = (w: WindowState): MarketResult => ({ ok: false, message: `${w.label}. Los agentes libres sí se pueden fichar.` });

/* ───────────── Negociación ───────────── */

/** Atractivo de un club para un jugador: reputación y competición europea. */
export function attractiveness(db: Db, clubId: number | null): number {
  if (!clubId) return 0.9;
  const u = getUniverse(db)!;
  const c = db.rows<{ reputation: number }>('SELECT reputation FROM club WHERE id = ?', [clubId])[0];
  const euro = db.rows<{ c: number }>('SELECT competition_id AS c FROM comp_group WHERE club_id = ? AND season = ?', [clubId, u.game_season])[0]?.c;
  const nbae = db.rows('SELECT 1 FROM comp_group WHERE club_id = ? AND season = ? AND competition_id = 14', [clubId, u.game_season]).length > 0;
  return 1 + ((c?.reputation ?? 60) - 70) / 200 + (nbae ? 0.1 : euro === 4 ? 0.06 : euro === 5 ? 0.03 : euro === 6 ? 0.02 : 0);
}
/**
 * v0.16: nivel de un club para un jugador = reputación + competición europea de esta temporada
 * (EuroLeague +10, EuroCup +4, Champions League +2). La NBA y la NCAA van por su lado (outlook.ts).
 */
export function clubLevel(db: Db, clubId: number | null, cache?: Map<number, number>): number | null {
  if (!clubId) return null;
  const hit = cache?.get(clubId);
  if (hit !== undefined) return hit;
  const u = getUniverse(db)!;
  const rep = db.rows<{ reputation: number }>('SELECT reputation FROM club WHERE id = ?', [clubId])[0]?.reputation ?? 60;
  const euro = db.rows<{ c: number }>('SELECT competition_id AS c FROM comp_group WHERE club_id = ? AND season = ?', [clubId, u.game_season])[0]?.c;
  const v = rep + (euro === 4 ? 10 : euro === 5 ? 4 : euro === 6 ? 2 : 0);
  cache?.set(clubId, v);
  return v;
}
/** Nivel de club que espera un jugador por su media: 70 → 65, 80 → 90. v0.33: como mucho 100 (no hay clubes por encima). */
export const ovrLevel = (ovr: number) => Math.min(100, 65 + 2.5 * (ovr - 70));
/**
 * v0.16: bajar de categoría. Un jugador compara el nivel del club que le quiere con el suyo: la mitad el de su club
 * actual y la mitad el que le corresponde por su media (si juega menos de 15 minutos, 10 menos: quiere jugar; un agente
 * libre, solo el de su media). Si el club que le quiere está más de 6 por debajo, pide un 2 % más por cada punto de
 * diferencia, hasta un 35 % más. Prometerle ser titular le convence: cuenta el 60 % de la diferencia.
 */
export function stepDownFactor(fromLevel: number | null, toLevel: number, ovr: number, mpg: number | null, promise: PromiseTerms['kind'] | null = null): number {
  const own = ovrLevel(ovr);
  const from = fromLevel === null ? own : 0.5 * fromLevel + 0.5 * own - (mpg !== null && mpg < 15 ? 10 : 0);
  const gap = (from - toLevel) * (promise === 'titular' ? 0.6 : 1);
  // v0.33: un 2 % por punto y hasta un 35 % (antes 3 % y 60 %).
  return gap <= 6 ? 1 : Math.min(1.35, 1 + 0.02 * (gap - 6));
}
export type Interest = 'quiere' | 'convencer' | 'dificil';
export const interestOf = (f: number): Interest => (f <= 1.06 ? 'quiere' : f <= 1.25 ? 'convencer' : 'dificil');
export const INTEREST_LABEL: Record<Interest, string> = { quiere: 'Quiere venir', convencer: 'Hay que convencerle', dificil: 'No le interesa' };
/** Minutos por partido de un jugador esta temporada (null si no ha jugado). */
export function mpgThisSeason(db: Db, playerId: number): number | null {
  const u = getUniverse(db)!;
  const r = db.rows<{ m: number | null }>("SELECT CAST(SUM(sec) AS REAL) / 60 / NULLIF(SUM(gp), 0) AS m FROM player_season_stats WHERE player_id = ? AND season = ? AND source = 'sim'", [playerId, u.game_season])[0];
  return r?.m === null || r?.m === undefined ? null : Number(r.m);
}
/** Lo que pide de más por bajar de categoría para ir a un club (1 = nada). */
export function playerStepDown(db: Db, playerId: number, clubId: number, promise: PromiseTerms | null = null): number {
  const e = econOf(db, playerId);
  // v0.37: si está (o ha estado) cedido en ese club y a gusto, bajar de nivel le importa menos.
  const bond = bondNow(db, playerId, clubId, e.season, e.club_id === null);
  if (e.club_id === clubId && !bond) return 1;
  if (bond) return bondStepF(bond, stepDownFactor(null, clubLevel(db, clubId) ?? 60, e.econ.ovr, null, promise?.kind ?? null));
  if (e.club_id !== null && (clubComp(db, e.club_id) === NBA || isNcaaClub(db, e.club_id))) return 1;
  const f = stepDownFactor(clubLevel(db, e.club_id), clubLevel(db, clubId) ?? 60, e.econ.ovr, mpgThisSeason(db, playerId), promise?.kind ?? null);
  // v0.28: quien ha pedido el traspaso quiere irse: bajar de nivel le importa la mitad.
  const out = e.club_id !== null && Number(db.rows<{ w: number }>('SELECT wants_out AS w FROM player WHERE id = ?', [playerId])[0]?.w ?? 0) > 0;
  return out ? 1 + (f - 1) * 0.5 : f;
}
/** Años que prefiere firmar según su edad. */
export const preferredYears = (age: number) => (age < 24 ? 4 : age < 29 ? 3 : age < 33 ? 2 : 1);

interface Mood { attempts: number; mood: number; give: number }
function moodKey(db: Db, playerId: number, party: number): Mood {
  const u = getUniverse(db)!;
  return db.rows<Mood>('SELECT attempts, mood, give FROM negotiation WHERE player_id = ? AND club_id = ? AND season = ?', [playerId, party, u.game_season])[0] ?? { attempts: 0, mood: 100, give: 0 };
}
function setMood(db: Db, playerId: number, party: number, m: Mood) {
  const u = getUniverse(db)!;
  db.exec('INSERT OR REPLACE INTO negotiation (player_id, club_id, season, attempts, mood, give) VALUES (?,?,?,?,?,?)', [playerId, party, u.game_season, m.attempts, m.mood, m.give]);
}
/** Lo que ya ha cedido en esta negociación (fracción de su cifra inicial). */
export function given(db: Db, playerId: number, party: number): number {
  return moodKey(db, playerId, party).give ?? 0;
}
/**
 * Regateo: si la oferta no está lejos (falta menos de un 30 %), la otra parte cede algo hacia ella:
 * cede += 0,35·lo que falta + 2 %, hasta un máximo. Si la oferta ofende, no cede nada.
 */
function haggle(m: Mood, short: number, maxGive: number) {
  m.attempts += 1;
  m.mood = Math.max(0, m.mood - (short > 0.3 ? 40 : short > 0.12 ? 22 : 14));
  if (short <= 0.3) m.give = Math.min(maxGive, m.give + 0.35 * short + 0.02);
}
/** v0.37: el mismo regateo, para la salida pactada. */
export function haggleOn(db: Db, playerId: number, party: number, short: number, maxGive: number): void {
  const m = moodKey(db, playerId, party);
  haggle(m, short, maxGive);
  setMood(db, playerId, party, m);
}
/** Paciencia del jugador (party = club que negocia) o del club vendedor (party = −club que compra). */
export function patience(db: Db, playerId: number, party: number): number {
  return moodKey(db, playerId, party).mood;
}

/** Cómo le va al jugador cedido en otro club (null si no está cedido o es el mismo club). */
function hostBond(db: Db, playerId: number, owner: number, season: number) {
  const b = hostOf(db, playerId, season);
  return b && b.club !== owner ? b : null;
}

export interface Terms { salary: number; years: number; clause: number | null; promise?: PromiseTerms | null; /** v0.14: multiplicador propio (precontratos NBA/NCAA, ver outlook.ts) en lugar del de la NBA. */ factor?: number }
/**
 * Lo que necesita un jugador para firmar con un club: sueldo pedido ajustado por el atractivo del club,
 * los años ofrecidos frente a los que prefiere, su moral y la cláusula.
 *   necesario = pide · moral / (atractivo · encaje de años) · efecto de la cláusula
 */
export function requiredSalary(db: Db, playerId: number, clubId: number, years: number, clause: number | null, renewal = false, promise: PromiseTerms | null = null, factor?: number): number {
  const e = econOf(db, playerId);
  const pref = preferredYears(e.econ.age);
  const fit = 1 - 0.05 * Math.abs(years - pref);
  // v0.33: la poca reputación ya cuenta en «bajar de categoría»: aquí encarece como mucho un 5 % (antes contaba dos veces).
  const att = renewal ? Math.max(1.02, attractiveness(db, clubId)) : Math.max(0.95, attractiveness(db, clubId));
  const moodF = e.econ.morale < 40 ? 1.12 : e.econ.morale >= 75 && renewal ? 0.96 : 1;
  const value = Math.max(e.value, 120_000);
  const clauseF = clause === null ? 1 : clause < value * 1.5 ? 0.96 : clause > value * 4 ? 1.06 : 1;
  // Al renovar, el contrato nuevo empieza la temporada que viene: cuenta ya con un año más (los veteranos piden menos).
  const ask = renewal ? askSalary({ ...e.econ, age: e.econ.age + 1 }) : e.ask;
  // Un jugador de la NBA solo la deja si le pagan bastante más (×1,6).
  const nbaF = factor !== undefined ? factor : !renewal && e.club_id !== null && clubComp(db, e.club_id) === NBA && clubComp(db, clubId) !== NBA ? 1.6 : 1;
  // Una promesa de papel (titular, rotación, minutos) le hace pedir menos, si todavía se fía de ti.
  const promiseF = 1 - effectiveDiscount(db, playerId, clubId, promise);
  // v0.16: si tu club está por debajo del suyo, pide más (salvo que le convenza el papel que le prometes).
  // v0.17: y menos si vuelve a un club con el que tiene vínculo (leyenda o exjugador); entonces no cuenta bajar de categoría.
  const tie = renewal ? null : tieOf(db, playerId, clubId);
  const stepF = renewal || factor !== undefined || tie ? 1 : playerStepDown(db, playerId, clubId, promise);
  const tieF = tieSalaryF(tie);
  // v0.20: carácter (leal pide menos al renovar; mercenario, más siempre).
  const traitF = traitSalaryF(e.traits, renewal);
  // v0.37: un cedido a gusto pide menos por quedarse en el club donde juega, y algo más por volver con el dueño.
  const bondF = renewal ? awaySalaryF(hostBond(db, playerId, clubId, e.season)) : bondSalaryF(bondNow(db, playerId, clubId, e.season, e.club_id === null));
  return round((bondF * ask * moodF * clauseF * nbaF * promiseF * stepF * tieF * traitF) / (att * fit), 5_000);
}

/**
 * v0.33: renovar con tu club. ¿Ha firmado o renovado contigo desde el último verano? (los intercambios no cuentan: ahí
 * no negoció contigo).
 */
function dealSinceSummer(db: Db, playerId: number, clubId: number): boolean {
  const u = getUniverse(db)!;
  const lastDay = (s: number) => Number(db.rows<{ d: number | null }>("SELECT MAX(day) AS d FROM game WHERE season = ? AND (competition_id <= 6 OR competition_id = 14)", [s])[0]?.d ?? 999);
  const now = u.phase === 'fin' ? u.game_season + 1 : u.game_season;
  return db.rows<{ season: number; day: number }>("SELECT season, day FROM transfer WHERE player_id = ? AND to_club = ? AND kind IN ('libre', 'renovacion', 'traspaso', 'clausula') AND season >= ?", [playerId, clubId, now - 1])
    .some((t) => (t.season >= now ? true : t.day >= lastDay(t.season)));
}
/** Por qué no se puede renovar ahora (null = sí) y cuántos años como mucho: ningún contrato pasa de cinco temporadas. */
export function renewLimits(db: Db, playerId: number, clubId: number): { block: string | null; maxYears: number } {
  const e = econOf(db, playerId);
  if (e.until === null) return { block: 'No tiene contrato.', maxYears: 0 };
  const last = e.season + 4 + (e.phase === 'fin' ? 1 : 0);
  const maxYears = Math.min(4, last - e.until);
  if (e.yearsLeft > 0 && dealSinceSummer(db, playerId, clubId)) return { block: `${e.name} ya ha negociado contigo esta temporada: no vuelve a hacerlo hasta el verano.`, maxYears };
  if (maxYears < 1) return { block: `${e.name} ya tiene contrato hasta ${e.until + 1}: de momento no se puede ampliar más.`, maxYears: 0 };
  return { block: null, maxYears };
}
/**
 * v0.33: lo mínimo que acepta cobrar al renovar. Con años de contrato por delante: un 10 % menos de lo que cobra por
 * cada año que le amplías (hasta un 30 %). Si acaba contrato pero ha firmado contigo esta temporada: un 10 % menos.
 */
export function renewFloor(db: Db, playerId: number, clubId: number, years: number): number {
  const e = econOf(db, playerId);
  if (e.salary === null || e.until === null || e.until_date) return 0;
  if (e.yearsLeft > 0) return Math.round((e.salary * (1 - Math.min(0.3, 0.1 * Math.max(1, Math.round(years))))) / 5_000) * 5_000;
  return dealSinceSummer(db, playerId, clubId) ? Math.round((e.salary * 0.9) / 5_000) * 5_000 : 0;
}

/** Cuánto puede llegar a ceder un jugador: los veteranos y los contentos, más; en una renovación, un poco más. */
const playerMaxGive = (age: number, morale: number, renewal: boolean) => (age >= 32 ? 0.18 : morale >= 70 ? 0.12 : 0.1) + (renewal ? 0.03 : 0);

/**
 * v0.24: extras de la negociación (tu club): prima por objetivos y opción de salida.
 *  - Prima: se cobra al final de la temporada si el club cumple el objetivo de la directiva. El jugador la valora al
 *    60 % (no es segura): la oferta cuenta como sueldo + 0,6 × prima. Como mucho, la mitad del sueldo.
 *  - Opción de salida: puede irse libre al final de cualquier temporada si en el mercado le pagarían un 15 % más.
 *    Le gusta: pide un 6 % menos.
 * Se fijan durante la llamada (withExtras) para no cambiar la firma de todas las funciones de fichaje.
 */
export interface Extras { bonus: number; optOut: boolean }
let EXTRAS: Extras | null = null;
export function withExtras<T>(x: Extras | null | undefined, fn: () => T): T {
  EXTRAS = x && (x.bonus > 0 || x.optOut) ? { bonus: Math.max(0, Math.round(x.bonus / 5_000) * 5_000), optOut: !!x.optOut } : null;
  try { return fn(); } finally { EXTRAS = null; }
}
export const currentExtras = () => EXTRAS;
export const BONUS_VALUE = 0.6;
export const OPTOUT_DISCOUNT = 0.06;

/** El jugador decide. Si no acepta, cede algo si la oferta no está lejos, contraoferta y pierde paciencia. */
export function playerDecision(db: Db, playerId: number, clubId: number, t: Terms, renewal = false): MarketResult & { counter?: number; patience?: number } {
  const e = econOf(db, playerId);
  const party = clubId;
  const m = moodKey(db, playerId, party);
  if (m.mood <= 0) return { ok: false, message: `${e.name} no quiere seguir negociando contigo esta temporada.`, patience: 0 };
  const x = EXTRAS;
  if (x && x.bonus > t.salary * 0.5) return { ok: false, message: 'La prima por objetivos no puede pasar de la mitad del sueldo.' };
  const base = requiredSalary(db, playerId, clubId, t.years, t.clause, renewal, t.promise ?? null, t.factor) * (x?.optOut ? 1 - OPTOUT_DISCOUNT : 1);
  const floor = renewal ? renewFloor(db, playerId, clubId, t.years) : 0;
  const need = Math.max(floor, round(base * (1 - m.give), 5_000));
  // Lo que vale para él la oferta: el sueldo más la prima (que no es segura).
  const offered = t.salary + (x ? BONUS_VALUE * x.bonus : 0);
  if (offered >= need) return { ok: true, message: 'Acepta.' };
  const short = (need - offered) / need;
  const before = m.give;
  haggle(m, short, playerMaxGive(e.econ.age, e.econ.morale, renewal));
  setMood(db, playerId, party, m);
  // La contraoferta, en sueldo fijo (con la prima que ya ofreces).
  const counter = Math.max(round(Math.max(floor, base * (1 - m.give)) - (x ? BONUS_VALUE * x.bonus : 0), 5_000), t.salary + 5_000);
  const pref = preferredYears(e.econ.age);
  const hint = t.years !== pref ? ` Prefiere ${pref} ${pref === 1 ? 'temporada' : 'temporadas'}.` : '';
  const moved = m.give > before + 0.001;
  const tone = short > 0.3 ? 'Se siente ofendido por la oferta y no baja nada.' : moved ? (m.give >= playerMaxGive(e.econ.age, e.econ.morale, renewal) - 0.001 ? 'Baja otra vez, pero dice que es su última palabra.' : 'Le parece poco, pero baja su petición.') : 'Está cerca.';
  return {
    ok: false,
    counter,
    patience: m.mood,
    message: m.mood <= 0
      ? `${e.name} rompe las negociaciones: no volverá a escucharte esta temporada.`
      : `${tone} ${e.name} firmaría por ${eur(counter)} por temporada${floor > 0 && counter <= floor + 5_000 && counter >= floor ? ' (ya no baja más de lo que cobra)' : ''}.${hint} Paciencia: ${m.mood} %.`,
  };
}

/** Lo que pide ahora mismo (con lo que haya cedido ya en esta negociación). */
export function currentNeed(db: Db, playerId: number, clubId: number, years: number, clause: number | null, renewal = false): number {
  return Math.max(renewal ? renewFloor(db, playerId, clubId, years) : 0, round(requiredSalary(db, playerId, clubId, years, clause, renewal) * (1 - given(db, playerId, clubId)), 5_000));
}

/**
 * v0.16: ¿llegó a su club hace menos de una temporada (esta temporada o el verano pasado)? Si es así, su club no
 * quiere venderlo tan pronto, salvo que no cuente para él (juega menos de 10 minutos), esté descontento (moral por
 * debajo de 45), quiera salir o esté en la lista de transferibles.
 */
export function recentArrival(db: Db, playerId: number): { recent: boolean; settled: boolean } {
  const u = getUniverse(db)!;
  const p = db.rows<{ club_id: number | null; morale: number; wants_out: number; listed: number }>('SELECT club_id, morale, wants_out, listed FROM player WHERE id = ?', [playerId])[0];
  if (!p?.club_id) return { recent: false, settled: false };
  const t = db.rows<{ season: number; day: number }>('SELECT season, day FROM transfer WHERE player_id = ? AND to_club = ? AND kind <> \'renovacion\' ORDER BY season DESC, day DESC LIMIT 1', [playerId, p.club_id])[0];
  if (!t) return { recent: false, settled: false };
  const lastDay = t.season === u.game_season - 1 ? Number(db.rows<{ d: number | null }>('SELECT MAX(day) AS d FROM game WHERE season = ?', [t.season])[0]?.d ?? 999) : 0;
  const recent = t.season === u.game_season || (t.season === u.game_season - 1 && t.day >= lastDay);
  if (!recent) return { recent: false, settled: false };
  const st = db.rows<{ gp: number; sec: number }>("SELECT SUM(gp) AS gp, SUM(sec) AS sec FROM player_season_stats WHERE player_id = ? AND season = ? AND source = 'sim'", [playerId, u.game_season])[0];
  const mpg = st && Number(st.gp) >= 5 ? Number(st.sec) / 60 / Number(st.gp) : null;
  const unwanted = p.morale < 45 || p.wants_out > 0 || p.listed > 0 || (mpg !== null && mpg < 10);
  return { recent: !unwanted, settled: !unwanted };
}

/** Lo que quiere el club vendedor. Si hay cláusula y la pagas, no puede negarse. */
export function sellerWants(db: Db, playerId: number): { wanted: number; clause: number | null; key: boolean; recent?: boolean } {
  const e = econOf(db, playerId);
  const rank = db.rows<{ id: number }>(
    'SELECT p.id FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ? WHERE p.club_id = ? AND p.retired = 0 ORDER BY a.ovr DESC',
    [e.season, e.club_id],
  ).findIndex((x) => x.id === playerId);
  const clause = db.rows<{ clause: number | null }>('SELECT clause FROM contract WHERE player_id = ?', [playerId])[0]?.clause ?? null;
  const key = rank >= 0 && rank < 3;
  const recent = recentArrival(db, playerId).recent;
  // v0.19: si le deja con el mínimo de nacionales (o por debajo), pide un 25 % más (tendrá que buscar otro).
  const nacShort = e.club_id !== null && cupoOf(e.nationality) === 'NAC' && cupoCounts(db, e.club_id).NAC <= CUPO_RULES.minNac;
  // v0.28: si pide salir o está en la lista de transferibles, su club lo deja ir un 20 % más barato (y no es intocable).
  const st = db.rows<{ w: number; l: number }>('SELECT wants_out AS w, listed AS l FROM player WHERE id = ?', [playerId])[0];
  const out = !!st && (st.w > 0 || st.l > 0);
  return { wanted: round(e.value * (key && !out ? 1.3 : 1) * (e.yearsLeft >= 2 ? 1.05 : 1) * (recent ? 1.6 : 1) * (nacShort ? 1.25 : 1) * (out ? 0.8 : 1), 5_000), clause, key: key && !out, recent };
}
export function clubDecision(db: Db, playerId: number, buyer: number, fee: number): MarketResult & { counter?: number; patience?: number; byClause?: boolean } {
  const e = econOf(db, playerId);
  const w = sellerWants(db, playerId);
  if (w.clause !== null && fee >= w.clause) return { ok: true, message: `Pagas la cláusula de rescisión (${eur(w.clause)}).`, byClause: true };
  const party = -buyer;
  const m = moodKey(db, playerId, party);
  if (m.mood <= 0) return { ok: false, message: `${clubName(db, e.club_id)} no quiere hablar más contigo de ${e.name} esta temporada.`, patience: 0 };
  const want = round(w.wanted * (1 - m.give), 5_000);
  if (fee >= want) return { ok: true, message: 'El club acepta.' };
  const short = (want - fee) / want;
  const before = m.give;
  haggle(m, short, w.key || w.recent ? 0.08 : 0.15);
  setMood(db, playerId, party, m);
  const counter = Math.max(round(w.wanted * (1 - m.give), 5_000), fee + 5_000);
  const moved = m.give > before + 0.001;
  return {
    ok: false,
    counter,
    patience: m.mood,
    message: m.mood <= 0
      ? `${clubName(db, e.club_id)} da por cerradas las negociaciones por ${e.name}.`
      : `${clubName(db, e.club_id)} rechaza ${eur(fee)}${short > 0.3 ? ' y no rebaja nada' : moved ? ' pero rebaja su precio' : ''}.${w.recent ? ' Acaba de ficharlo y no quiere venderlo tan pronto.' : ''} Lo dejaría ir por ${eur(counter)}${w.clause ? ` (cláusula: ${eur(w.clause)})` : ''}. Paciencia: ${m.mood} %.`,
  };
}

/** Lo que pide ahora el club vendedor (con lo que haya rebajado ya). */
export function currentSellerWants(db: Db, playerId: number, buyer: number): number {
  return round(sellerWants(db, playerId).wanted * (1 - given(db, playerId, -buyer)), 5_000);
}

/** Cláusula por defecto de un contrato de la IA: entre 2,4 y 4 veces su valor. */
export function defaultClause(value: number, rng: Rng) {
  return round(Math.max(350_000, value) * (2.4 + rng.next() * 1.6), 10_000);
}

/* ───────────── Movimiento de un jugador entre clubes ───────────── */

function movePlayer(db: Db, playerId: number, from: number, to: number, fee: number, kind: string, refill = true) {
  const u = getUniverse(db)!;
  fansOnMove(db, playerId, from, to);
  cashReason(db, 'Traspaso');
  db.exec('UPDATE club SET cash = cash + ? WHERE id = ?', [fee, from]);
  db.exec('UPDATE club SET cash = cash - ? WHERE id = ?', [fee, to]);
  db.exec('DELETE FROM lineup WHERE player_id = ?', [playerId]);
  db.exec('DELETE FROM player_tendency WHERE player_id = ?', [playerId]);
  db.exec('DELETE FROM promise WHERE player_id = ?', [playerId]);
  db.exec('UPDATE player SET wants_out = 0, unhappy = 0, listed = 0 WHERE id = ?', [playerId]);
  const nums = new Set(db.rows<{ number: number }>('SELECT number FROM player WHERE club_id = ? AND number IS NOT NULL AND id <> ?', [to, playerId]).map((x) => x.number));
  const cur = db.rows<{ number: number | null }>('SELECT number FROM player WHERE id = ?', [playerId])[0]?.number ?? null;
  db.exec('UPDATE player SET club_id = ?, number = ? WHERE id = ?', [to, cur === null || nums.has(cur) ? freeNumber(new Rng(playerId + u.game_day), nums) : cur, playerId]);
  db.exec('UPDATE contract SET club_id = ? WHERE player_id = ?', [to, playerId]);
  const c = db.rows<{ salary: number; until: number }>('SELECT salary, until FROM contract WHERE player_id = ?', [playerId])[0];
  db.exec('INSERT INTO transfer (season, day, player_id, from_club, to_club, fee, salary, until, kind) VALUES (?,?,?,?,?,?,?,?,?)', [u.game_season, u.game_day, playerId, from, to, fee, c?.salary ?? null, c?.until ?? null, kind]);
  if (refill) aiRefillNationals(db, from);
}

/* ───────────── Ofertas de la IA por tus jugadores ───────────── */

export interface IncomingOffer { id: number; player_id: number; player: string; from_club: number; club: string; fee: number; expires_day: number; note: string | null; status: string; value: number; clause: number | null }
export function incomingOffers(db: Db): IncomingOffer[] {
  const u = getUniverse(db)!;
  return db.rows<Omit<IncomingOffer, 'value'>>(
    `SELECT o.id, o.player_id, p.name AS player, o.from_club, c.name AS club, o.fee, o.expires_day, o.note, o.status, k.clause
     FROM market_offer o JOIN player p ON p.id = o.player_id JOIN club c ON c.id = o.from_club LEFT JOIN contract k ON k.player_id = o.player_id
     WHERE o.to_club = ? AND o.season = ? AND o.status = 'pendiente' ORDER BY o.fee DESC`,
    [u.user_club_id, u.game_season],
  ).map((o) => ({ ...o, value: econOf(db, o.player_id).value }));
}

function canBuy(db: Db, buyer: number, playerId: number, fee: number, salary: number): boolean {
  const c = db.rows<{ cash: number; budget: number }>('SELECT cash, budget FROM club WHERE id = ?', [buyer])[0]!;
  const e = econOf(db, playerId);
  return fee <= c.cash && payroll(db, buyer) + salary <= c.budget * 1.05 && rosterSize(db, buyer) < 15 && !cupoAllowsIn(db, buyer, e.nationality);
}
/** Media del n-ésimo mejor jugador de un club (para saber si alguien le mejora). */
function nthBest(db: Db, clubId: number, n: number, season: number): number {
  return db.rows<{ ovr: number }>(
    'SELECT a.ovr FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ? WHERE p.club_id = ? AND p.retired = 0 ORDER BY a.ovr DESC LIMIT 1 OFFSET ?',
    [season, clubId, n - 1],
  )[0]?.ovr ?? 0;
}

/**
 * Con la ventana abierta, cada día la IA puede pujar por tus jugadores (o pagar su cláusula si es baja).
 * Devuelve noticias para el resumen del día.
 */
export function aiMarketDay(db: Db, seed: number): string[] {
  const w = windowState(db);
  const u = getUniverse(db)!;
  const ev: string[] = [];
  // Caducan las ofertas viejas o las de una ventana cerrada.
  db.exec("UPDATE market_offer SET status = 'caducada' WHERE status = 'pendiente' AND (season <> ? OR expires_day < ?)", [u.game_season, u.game_day]);
  if (!w.open) {
    db.exec("UPDATE market_offer SET status = 'caducada' WHERE status = 'pendiente'");
    return ev;
  }
  const rng = new Rng(mixSeed(seed, u.game_season * 977 + u.game_day * 13));
  if (u.user_club_id) {
    const mine = db.rows<{ id: number; ovr: number; listed: number }>(
      'SELECT p.id, a.ovr, p.listed FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ? WHERE p.club_id = ? AND p.retired = 0 AND p.id NOT IN (SELECT player_id FROM loan) ORDER BY a.ovr DESC',
      [u.game_season, u.user_club_id],
    );
    const pending = db.rows<{ n: number }>("SELECT COUNT(*) AS n FROM market_offer WHERE status = 'pendiente' AND to_club = ?", [u.user_club_id])[0]!.n;
    // En verano hay más movimiento; durante la temporada, alguna oferta suelta.
    const anyListed = mine.some((p) => p.listed);
    if (pending < 4 && rng.chance((w.name === 'verano' ? 0.45 : 0.16) * (anyListed ? 1.8 : 1))) {
      const clubs = rng.shuffle(db.rows<{ id: number; name: string; cash: number }>('SELECT id, name, cash FROM club WHERE id <> ? ORDER BY id', [u.user_club_id]));
      for (const c of clubs.slice(0, 12)) {
        const free = (p: { id: number }) => !db.rows("SELECT 1 FROM market_offer WHERE status = 'pendiente' AND player_id = ?", [p.id]).length;
        // Los transferibles interesan a más clubes (basta con que entren en su rotación).
        const target = mine.find((p) => p.listed && p.ovr >= nthBest(db, c.id, 9, u.game_season) && free(p)) ?? mine.find((p, i) => i < 9 && p.ovr >= nthBest(db, c.id, 5, u.game_season) && free(p));
        if (!target) continue;
        const e = econOf(db, target.id);
        // v0.23: nadie paga por un jugador con un contrato temporal de pocas semanas.
        if (e.tempDaysLeft !== null && e.tempDaysLeft < 60) continue;
        if (!canBuy(db, c.id, target.id, e.value * 0.8, e.salary ?? e.ask)) continue;
        const clause = db.rows<{ clause: number | null }>('SELECT clause FROM contract WHERE player_id = ?', [target.id])[0]?.clause ?? null;
        // Cláusula baja y club con dinero: la pagan y se lo llevan.
        if (clause !== null && clause <= e.value * 2.2 && clause <= c.cash * 0.9 && rng.chance(0.35) && mine.length > ROSTER_MIN && !cupoAllowsOut(db, u.user_club_id, e.nationality)) {
          transaction(db, () => {
            movePlayer(db, target.id, u.user_club_id!, c.id, clause, 'clausula');
            addNews(db, 'venta', `${c.name} paga la cláusula de ${e.name} (${eur(clause)}) y se lo lleva.`, u.user_club_id, target.id);
          });
          ev.push(`${c.name} paga la cláusula de rescisión de ${e.name} (${eur(clause)}). Ya no es tu jugador.`);
          break;
        }
        const fee = round(e.value * (0.8 + rng.next() * 0.35) * (target.listed ? 0.9 : 1), 5_000);
        if (fee > c.cash) continue;
        db.exec("INSERT INTO market_offer (season, day, player_id, from_club, to_club, fee, status, expires_day, note) VALUES (?,?,?,?,?,?, 'pendiente', ?, ?)", [
          u.game_season, u.game_day, target.id, c.id, u.user_club_id, fee, u.game_day + 6, String(round(fee * (1.08 + rng.next() * 0.14), 5_000)),
        ]);
        addNews(db, 'oferta', `${c.name} ofrece ${eur(fee)} por ${e.name}. Responde en su ficha.`, u.user_club_id, target.id, { type: 'player', id: target.id });
        ev.push(`Oferta: ${c.name} ofrece ${eur(fee)} por ${e.name}. Responde en Jugadores › Ofertas o en su ficha.`);
        break;
      }
    }
  }
  if (u.phase === 'fin' || u.game_day <= 2) ev.push(...aiTransfers(db, rng, 2));
  else if (u.game_day % 4 === 0) ev.push(...aiTransfers(db, rng, 1));
  if (u.phase === 'fin' || u.game_day % 8 === 0) ev.push(...aiBalanceTrades(db, rng, u.phase === 'fin' ? 6 : 2));
  return ev;
}

/** Responder a una oferta recibida: aceptar, rechazar o pedir más (una vez). */
export function respondOffer(db: Db, offerId: number, action: 'aceptar' | 'rechazar' | 'subir', ask?: number): MarketResult {
  const u = getUniverse(db)!;
  const o = db.rows<{ id: number; player_id: number; from_club: number; to_club: number; fee: number; status: string; note: string | null }>('SELECT * FROM market_offer WHERE id = ?', [offerId])[0];
  if (!o || o.status !== 'pendiente' || o.to_club !== u.user_club_id) return { ok: false, message: 'Esa oferta ya no está disponible.' };
  const e = econOf(db, o.player_id);
  const club = clubName(db, o.from_club);
  if (action === 'rechazar') {
    db.exec("UPDATE market_offer SET status = 'rechazada' WHERE id = ?", [offerId]);
    bumpRevision(db);
    return { ok: true, message: `Rechazas la oferta de ${club} por ${e.name}.` };
  }
  const max = Number(o.note ?? o.fee);
  let fee = o.fee;
  if (action === 'subir') {
    const want = Math.round(ask ?? 0);
    if (want <= o.fee) return { ok: false, message: 'Pide más de lo que ofrecen.' };
    if (want > max) {
      db.exec("UPDATE market_offer SET status = 'rechazada' WHERE id = ?", [offerId]);
      bumpRevision(db);
      return { ok: false, message: `${club} no llega a ${eur(want)} y se retira. (Habrían pagado hasta unos ${eur(max)}.)` };
    }
    fee = want;
  }
  if (!windowState(db).open) return closedMsg(windowState(db));
  if (rosterSize(db, o.to_club) <= ROSTER_MIN) return { ok: false, message: `No puedes quedarte con menos de ${ROSTER_MIN} jugadores.` };
  const out = cupoAllowsOut(db, o.to_club, e.nationality);
  if (out) return { ok: false, message: out };
  if (cupoAllowsIn(db, o.from_club, e.nationality) || rosterSize(db, o.from_club) >= ROSTER_MAX) return { ok: false, message: `${club} ya no puede inscribirlo.` };
  transaction(db, () => {
    movePlayer(db, o.player_id, o.to_club, o.from_club, fee, 'traspaso');
    db.exec("UPDATE market_offer SET status = 'aceptada', fee = ? WHERE id = ?", [fee, offerId]);
    db.exec("UPDATE market_offer SET status = 'caducada' WHERE status = 'pendiente' AND player_id = ?", [o.player_id]);
    addNews(db, 'venta', `${clubName(db, o.to_club)} vende a ${e.name} a ${club} por ${eur(fee)}.`, o.to_club, o.player_id);
    bumpRevision(db);
  });
  return { ok: true, message: `${e.name} se marcha a ${club}. Ingresas ${eur(fee)}.` };
}

/* ───────────── Traspasos entre clubes de la IA ───────────── */

function aiTransfers(db: Db, rng: Rng, max: number): string[] {
  const u = getUniverse(db)!;
  const ev: string[] = [];
  const buyers = rng.shuffle(db.rows<{ id: number; name: string; cash: number; budget: number }>("SELECT id, name, cash, budget FROM club WHERE id IS NOT ? AND country = 'ES' ORDER BY id", [u.user_club_id]));
  let done = 0;
  for (const b of buyers) {
    if (done >= max) break;
    if (!rng.chance(0.25)) continue;
    // Su puesto más flojo: el mejor que tiene en cada posición.
    const best: Record<string, number> = {};
    for (const r of db.rows<{ pos1: string; ovr: number }>('SELECT p.pos1, a.ovr FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ? WHERE p.club_id = ? AND p.retired = 0', [u.game_season, b.id])) best[r.pos1] = Math.max(best[r.pos1] ?? 0, r.ovr);
    const pos = (['PG', 'SG', 'SF', 'PF', 'C'] as const).reduce((a, p) => ((best[p] ?? 0) < (best[a] ?? 0) ? p : a), 'PG' as string);
    const cands = db.rows<{ id: number; club_id: number; ovr: number }>(
      `SELECT p.id, p.club_id, a.ovr FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ?
       WHERE p.pos1 = ? AND p.club_id IS NOT NULL AND p.club_id NOT IN (?, ?) AND p.club_id NOT IN (SELECT id FROM club WHERE competition_id IN (12, 13)) AND p.retired = 0 AND p.injury_games = 0 AND a.ovr >= ? AND p.id NOT IN (SELECT player_id FROM loan) ORDER BY a.ovr ASC LIMIT 8`,
      [u.game_season, pos, b.id, u.user_club_id ?? -1, (best[pos] ?? 0) + 3],
    );
    for (const c of cands) {
      const e = econOf(db, c.id);
      const w = sellerWants(db, c.id);
      if (w.key || w.recent) continue;
      const fee = round(w.wanted * (1 + rng.next() * 0.1), 5_000);
      if (!canBuy(db, b.id, c.id, fee, e.salary ?? e.ask) || fee > b.cash * 0.6) continue;
      if (rosterSize(db, c.club_id) <= 11 || cupoAllowsOut(db, c.club_id, e.nationality)) continue;
      transaction(db, () => {
        movePlayer(db, c.id, c.club_id, b.id, fee, 'traspaso');
        addNews(db, 'fichaje', `${b.name} ficha a ${e.name} (${clubName(db, c.club_id)}) por ${eur(fee)}.`, b.id, c.id);
      });
      ev.push(`${b.name} ficha a ${e.name} por ${eur(fee)}.`);
      done++;
      break;
    }
  }
  return ev;
}

/**
 * v0.36: dos clubes de la IA de la misma liga arreglan sus plantillas con un cambio: a uno le sobra gente en un puesto
 * (cuatro o más) y le falta en otro (menos de dos), y al otro le viene bien. Los dos tienen que ganar (squadfit.ts), con
 * medias parecidas (3 puntos o menos), sitio en el presupuesto y cupos.
 */
export function aiBalanceTrades(db: Db, rng: Rng, max: number): string[] {
  const u = getUniverse(db)!;
  const out: string[] = [];
  const rows = db.rows<{ id: number; club_id: number; comp: number; name: string; pos1: string; pos2: string | null; ovr: number; salary: number; nationality: string; birth_year: number }>(
    `SELECT p.id, p.club_id, c.competition_id AS comp, p.name, p.pos1, p.pos2, a.ovr, COALESCE(k.salary, 0) AS salary, p.nationality, p.birth_year FROM player p JOIN club c ON c.id = p.club_id JOIN player_attributes a ON a.player_id = p.id AND a.season = ? LEFT JOIN contract k ON k.player_id = p.id
     WHERE p.retired = 0 AND p.club_id IS NOT ? AND c.competition_id IS NOT NULL AND c.competition_id NOT IN (12, 13, 15) AND p.injury_games = 0 AND p.id NOT IN (SELECT player_id FROM loan) AND p.id NOT IN (SELECT player_id FROM precontract)`, [u.game_season, u.user_club_id]);
  const clubs = new Map<number, typeof rows>();
  for (const r of rows) (clubs.get(r.club_id) ?? clubs.set(r.club_id, []).get(r.club_id)!).push(r);
  const room = new Map(db.rows<{ id: number; b: number }>('SELECT id, budget AS b FROM club').map((c) => [c.id, c.b]));
  const pay = (id: number) => (clubs.get(id) ?? []).reduce((a, p) => a + p.salary, 0);
  const moved = new Set<number>();
  const needy = rng.shuffle([...clubs.keys()]).filter((id) => imbalance(clubs.get(id)!).short.length > 0);
  for (const id of needy) {
    if (out.length >= max) break;
    const mine = clubs.get(id)!;
    const { short } = imbalance(mine);
    if (!short.length || moved.has(id)) continue;
    let best: { give: (typeof rows)[number]; get: (typeof rows)[number]; other: number; v: number } | null = null;
    const v0 = squadValue(mine);
    for (const [oid, theirs] of clubs) {
      if (oid === id || moved.has(oid) || theirs[0]!.comp !== mine[0]!.comp) continue;
      const w0 = squadValue(theirs);
      for (const get of theirs) {
        if (!short.includes(get.pos1 as Pos) || theirs.filter((p) => p.pos1 === get.pos1).length < 3) continue;
        for (const give of mine) {
          if (Math.abs(give.ovr - get.ovr) > 3 || give.pos1 === get.pos1 || mine.filter((p) => p.pos1 === give.pos1).length < 3) continue;
          const dv = squadValue([...mine.filter((p) => p !== give), get]) - v0, dw = squadValue([...theirs.filter((p) => p !== get), give]) - w0;
          if (dv < 0.8 || dw < 0 || (best && dv + dw <= best.v)) continue;
          const d = get.salary - give.salary;
          if (d > 0 ? pay(id) + d > (room.get(id) ?? 0) : pay(oid) - d > (room.get(oid) ?? 0)) continue;
          if (give.nationality !== get.nationality && (cupoAllowsOut(db, id, give.nationality) || cupoAllowsOut(db, oid, get.nationality) || cupoAllowsIn(db, id, get.nationality) || cupoAllowsIn(db, oid, give.nationality))) continue;
          best = { give, get, other: oid, v: dv + dw };
        }
      }
    }
    if (!best) continue;
    const { give, get, other } = best;
    transaction(db, () => {
      movePlayer(db, get.id, other, id, 0, 'cambio', false);
      movePlayer(db, give.id, id, other, 0, 'cambio', false);
      addNews(db, 'cambio', `Intercambio: ${get.name} se va a ${clubName(db, id)} y ${give.name}, a ${clubName(db, other)}. A los dos les sobraba gente en su puesto.`, id, get.id);
    });
    moved.add(id); moved.add(other);
    out.push(`${clubName(db, id)} y ${clubName(db, other)} cambian a ${give.name} por ${get.name}.`);
  }
  return out;
}

/* ───────────── Intercambios ───────────── */

/**
 * `cash`: lo que pones tú (en negativo, lo que te dan ellos). v0.38: `deal`, contrato nuevo que firma contigo el que llega.
 */
export interface TradeProposal { give: number[]; get: number; cash: number; deal?: { salary: number; years: number } | null }
/**
 * v0.38: contrato nuevo en un intercambio. Subirle el sueldo lo acepta siempre. Para bajárselo tiene que compensarle: como mucho un
 * 10 % menos, más un 5 % por cada temporada que le añadas (hasta un 15 %), un 12 % si quería irse de su club y un 5 % si el tuyo le
 * atrae más. Nunca por debajo de lo que pediría para firmar contigo desde cero; si eso es más de lo que cobra, no baja, y alargarle
 * el contrato cuesta lo que pediría.
 */
export function tradeDeal(db: Db, playerId: number, clubId: number, years: number): { now: number; left: number; need: number; until: number; why: string } {
  const e = econOf(db, playerId);
  const now = e.salary ?? 0;
  const left = Math.max(1, e.yearsLeft + 1);
  const y = Math.max(1, Math.min(5, Math.round(years)));
  const base = Math.round(requiredSalary(db, playerId, clubId, y, null) * (1 - given(db, playerId, clubId)));
  const p = db.rows<{ wants_out: number; listed: number }>('SELECT wants_out, listed FROM player WHERE id = ?', [playerId])[0]!;
  const out = p.wants_out > 0 || p.listed > 0 || e.econ.morale < 40;
  const better = e.club_id !== null && attractiveness(db, clubId) > attractiveness(db, e.club_id) + 0.03;
  const cut = 0.1 + Math.min(0.15, 0.05 * Math.max(0, y - left)) + (out ? 0.12 : 0) + (better ? 0.05 : 0);
  const need = base >= now ? (y > left ? base : now) : Math.max(base, now * (1 - cut));
  const why = base >= now ? (y > left ? 'Por alargarle el contrato quiere lo que pediría en el mercado' : 'En el mercado ya pediría más de lo que cobra: no baja')
    : `Puede bajar hasta un ${Math.round(cut * 100)} %${out ? ', porque quería salir de su club' : better ? ', porque tu club le atrae más' : ''}${y < 5 && y - left < 3 ? '; con más años, algo más' : ''}`;
  const u = getUniverse(db)!;
  return { now, left, need: Math.round(need / 5_000) * 5_000, until: u.game_season + (u.phase === 'fin' ? 1 : 0) + y - 1, why };
}
/**
 * v0.18: lo que vale un jugador en un intercambio para un club que compite (no su precio de venta). Manda lo que
 * rinde ahora: 1 M€ con 65 de media y el doble por cada 4 puntos más (los buenos valen mucho más que dos normales).
 * La edad pesa poco: ≤ 23 años ×1,25 más un extra por su margen de mejora; 24-29 ×1,1; 30-32 ×1; 33-34 ×0,85;
 * 35 o más ×0,7. Con un año o menos de contrato, ×0,9.
 */
export function tradeWorth(e: ReturnType<typeof econOf>, db?: Db): number {
  const { age, potential_est: pot } = e.econ;
  let ovr = e.econ.ovr;
  // Lo que está rindiendo esta temporada (con 300 minutos o más): valoración por minuto frente a la esperada para
  // su media, hasta ±4 puntos (un veterano que sigue rindiendo vale lo que rinde, no lo que dice su edad).
  if (db) {
    const r = db.rows<{ sec: number | null; pir: number | null; pos1: string }>(
      `SELECT SUM(s.sec) AS sec, SUM(s.pts + s.orb + s.drb + s.ast + s.stl + s.blk + s.fd - (s.fga2 + s.fga3 - s.fgm2 - s.fgm3) - (s.fta - s.ftm) - s.tov - s.blka - s.pf) AS pir,
         (SELECT pos1 FROM player WHERE id = ?) AS pos1
       FROM player_season_stats s WHERE s.player_id = ? AND s.season = ? AND s.source = 'sim'`,
      [e.id, e.id, e.season],
    )[0];
    if (r?.sec && r.sec >= 18_000 && r.pir !== null) {
      const ratio = r.pir / (r.sec / 60) / Math.max(0.05, expInClub(pirContexts(db, e.season), e.club_id, ovr, r.pos1));
      ovr += Math.max(-4, Math.min(4, (ratio - 1) * 8));
    }
  }
  const base = 1_000_000 * 2 ** ((ovr - 65) / 4);
  const ageF = age <= 23 ? 1.25 + 0.03 * Math.max(0, pot - ovr) : age <= 29 ? 1.1 : age <= 32 ? 1 : age <= 34 ? 0.85 : 0.7;
  return base * ageF * (e.yearsLeft <= 1 ? 0.9 : 1);
}

/**
 * Cómo valora el otro club lo que le das (v0.18): el mejor de los que le das cuenta entero, el segundo la mitad y
 * el resto un cuarto (dos jugadores normales no hacen uno bueno); el que no entraría en su rotación de 8, la mitad.
 * Lo que pide por el suyo: su valor ×1,15, ×1,3 si es de sus 3 mejores y ×1,6 si acaba de llegar.
 */
export function tradeValue(db: Db, p: TradeProposal) {
  const u = getUniverse(db)!;
  const target = econOf(db, p.get);
  const other = target.club_id!;
  const eighth = nthBest(db, other, 8, u.game_season);
  const parts = p.give
    .map((id) => {
      const e = econOf(db, id);
      return { id, name: e.name, worth: tradeWorth(e, db) * (e.econ.ovr >= eighth ? 1 : 0.5), salary: e.salary ?? 0 };
    })
    .sort((a, b) => b.worth - a.worth)
    .map((x, i) => ({ id: x.id, name: x.name, value: round(x.worth, 5_000), counted: round(x.worth * (i === 0 ? 1 : i === 1 ? 0.5 : 0.25), 5_000), salary: x.salary }));
  const w = sellerWants(db, p.get);
  // v0.33: nadie cambia a un jugador por otro claramente peor solo porque tenga mejor contrato: +7 % por punto de media que pierde.
  const bestGiven = Math.max(0, ...p.give.map((id) => econOf(db, id).econ.ovr));
  const worse = p.give.length ? Math.max(0, target.econ.ovr - bestGiven) : 0;
  const wantedWorth = tradeWorth(target, db) * 1.15 * (w.key ? 1.3 : 1) * (w.recent ? 1.6 : 1) * (1 + 0.07 * Math.min(8, worse));
  const worthGiven = parts.reduce((a, x) => a + x.counted, 0);
  // v0.27: todo en el mismo dinero que un fichaje normal. Lo que pide es lo que te pediría por venderlo (con lo que
  // ya haya rebajado y nunca más que su cláusula); tus jugadores descuentan la parte de su valor que cubren.
  // Antes se medía con otra escala y a veces un intercambio salía más caro que comprarlo.
  const me = u.user_club_id ?? 0;
  const direct = Math.min(currentSellerWants(db, p.get, me), w.clause ?? Infinity);
  const share = Math.min(1, worthGiven / Math.max(1, wantedWorth));
  const wanted = round(direct, 5_000);
  const scaled = parts.map((x) => ({ ...x, value: round((x.value / Math.max(1, wantedWorth)) * direct, 5_000), counted: round((x.counted / Math.max(1, wantedWorth)) * direct, 5_000) }));
  // v0.38: si lo que das vale bastante más de lo que piden, te pueden compensar con dinero (un 70 % de lo que sobra).
  const over = p.give.length ? Math.max(0, worthGiven / Math.max(1, wantedWorth) - 1) : 0;
  const back = over > 0.1 ? Math.floor((0.7 * (over - 0.1) * direct) / 10_000) * 10_000 : 0;
  const offered = round(direct * share, 5_000) + p.cash + (p.cash < 0 ? Math.min(-p.cash, back) : 0);
  return { back, other, parts: scaled, offered, wanted, target: { id: target.id, name: target.name, value: wanted, salary: target.salary ?? 0 } };
}

/** Por qué no se puede hacer un cambio, sin entrar en si les compensa (null = se puede). */
function tradeBlock(db: Db, p: TradeProposal): MarketResult | null {
  const u = getUniverse(db)!;
  const me = u.user_club_id!;
  const w = windowState(db);
  if (!w.open) return closedMsg(w);
  if (!p.give.length && p.cash <= 0) return { ok: false, message: 'Ofrece al menos un jugador o dinero.' };
  const target = econOf(db, p.get);
  if (target.club_id === null || target.club_id === me) return { ok: false, message: 'Elige un jugador de otro club.' };
  if (isNcaaClub(db, target.club_id)) return { ok: false, message: NCAA_MSG };
  const other = target.club_id;
  for (const id of p.give) {
    const g = econOf(db, id);
    if (g.club_id !== me) return { ok: false, message: 'Solo puedes ofrecer jugadores tuyos.' };
    if (g.tempDaysLeft !== null && g.tempDaysLeft < 60) return { ok: false, message: `${g.name} tiene un contrato temporal de pocas semanas: no se puede traspasar.` };
  }
  const cash = Math.round(p.cash);
  const myCash = db.rows<{ cash: number; budget: number }>('SELECT cash, budget FROM club WHERE id = ?', [me])[0]!;
  if (cash > myCash.cash) return { ok: false, message: `No tienes esa caja: dispones de ${eur(myCash.cash)}.` };
  if (cash < 0 && -cash > Number(db.rows<{ cash: number }>('SELECT cash FROM club WHERE id = ?', [other])[0]!.cash)) return { ok: false, message: `${clubName(db, other)} no tiene ese dinero en caja.` };
  // Plantillas y cupos después del cambio.
  const mySize = rosterSize(db, me) - p.give.length + 1;
  const otherSize = rosterSize(db, other) + p.give.length - 1;
  if (mySize > ROSTER_MAX || otherSize > ROSTER_MAX) return { ok: false, message: 'Alguna plantilla pasaría de 16 jugadores.' };
  if (mySize < ROSTER_MIN || otherSize < ROSTER_MIN) return { ok: false, message: `Alguna plantilla bajaría de ${ROSTER_MIN} jugadores.` };
  const nat = (id: number) => econOf(db, id).nationality;
  const cupoAfter = (clubId: number, out: number[], inn: number[]) => {
    const ids = db.rows<{ id: number }>('SELECT id FROM player WHERE club_id = ? AND retired = 0', [clubId]).map((x) => x.id).filter((x) => !out.includes(x));
    const all = [...ids.map(nat), ...inn.map(nat)].map(cupoOf);
    return { nac: all.filter((x) => x === 'NAC').length, ext: all.filter((x) => x === 'EXT').length };
  };
  const mine = cupoAfter(me, p.give, [p.get]);
  // v0.33: si das un nacional y recibes otro no empeoras, aunque estés en el mínimo (o por debajo).
  const mineNow = cupoAfter(me, [], []);
  if (mine.nac < CUPO_RULES.minNac && mine.nac < mineNow.nac) return { ok: false, message: `Te quedarías con menos de ${CUPO_RULES.minNac} nacionales. Pide a cambio un nacional, ficha a uno libre o sube a un canterano antes.` };
  // v0.16: como al fichar, puedes tener más extracomunitarios (en Liga y Copa solo se convocan 2).
  const isEs = db.rows<{ country: string }>('SELECT country FROM club WHERE id = ?', [other])[0]?.country === 'ES';
  if (isEs) {
    const theirs = cupoAfter(other, [p.get], p.give);
    // v0.33: el otro club puede quedarse corto de nacionales si tiene cómo reponerlo (sube a un canterano o ficha a uno
    // libre, como cuando vende); y los extracomunitarios, con el mismo tope que al fichar (3; 5 si juega la EuroLeague).
    const now = cupoAfter(other, [], []);
    const big = db.rows("SELECT 1 FROM comp_group WHERE club_id = ? AND competition_id IN (4, 14) AND season = ?", [other, u.game_season]).length > 0;
    const maxExt = CUPO_RULES.maxExt + (big ? 3 : 1);
    if (theirs.ext > maxExt && theirs.ext > now.ext) return { ok: false, message: `${clubName(db, other)} no puede: tendría ${theirs.ext} extracomunitarios y su máximo es ${maxExt}.` };
    if (theirs.nac < Math.min(CUPO_RULES.minNac, now.nac) && !canRefillNationals(db, other)) return { ok: false, message: `${clubName(db, other)} se quedaría con ${theirs.nac} nacionales y no tiene canteranos ni agentes libres nacionales para reponerlo. Ofrécele un nacional.` };
  }
  // Sueldos: los dos clubes tienen que poder pagar lo que entra.
  const salIn = p.deal ? p.deal.salary : target.salary ?? 0;
  const salTheirs = target.salary ?? 0;
  const salOut = p.give.reduce((a, id) => a + (econOf(db, id).salary ?? 0), 0);
  if (payroll(db, me) - salOut + salIn > wageLimit(db, me)) return { ok: false, message: `Con ese cambio te pasas del presupuesto salarial${p.deal ? '' : ': prueba a negociar un contrato nuevo más bajo con él'}.` };
  const theirBudget = db.rows<{ budget: number }>('SELECT budget FROM club WHERE id = ?', [other])[0]!.budget;
  if (payroll(db, other) - salTheirs + salOut > theirBudget * 1.05) return { ok: false, message: `${clubName(db, other)} no puede asumir esos sueldos.` };
  return null;
}

export function proposeTrade(db: Db, p0: TradeProposal): MarketResult & { counter?: number; needSalary?: number } {
  const u = getUniverse(db)!;
  const me = u.user_club_id!;
  const cash = Math.round(p0.cash);
  const p: TradeProposal = { ...p0, cash, deal: p0.deal ? { salary: Math.max(0, Math.round(p0.deal.salary / 5_000) * 5_000), years: Math.max(1, Math.min(5, Math.round(p0.deal.years))) } : null };
  const block = tradeBlock(db, p);
  if (block) return block;
  const target = econOf(db, p.get);
  const other = target.club_id!;
  const party = -me;
  if (patience(db, p.get, party) <= 0) return { ok: false, message: `${clubName(db, other)} no quiere hablar más de ${target.name} esta temporada.` };
  const v = tradeValue(db, p);
  if (v.offered < v.wanted) {
    const m = moodKey(db, p.get, party);
    m.attempts += 1;
    m.mood = Math.max(0, m.mood - ((v.wanted - v.offered) / v.wanted > 0.3 ? 40 : 18));
    setMood(db, p.get, party, m);
    const left = m.mood;
    return {
      ok: false,
      counter: v.wanted - v.offered + cash,
      message: left <= 0
        ? `${clubName(db, other)} da por cerradas las negociaciones por ${target.name}.`
        : `${clubName(db, other)} lo rechaza: valora lo que ofreces en ${eur(v.offered)} y quiere ${eur(v.wanted)}. ${cash < 0 ? 'Pidiendo menos dinero' : `Añadiendo ${eur(v.wanted - v.offered)} en dinero`}, aceptaría. Paciencia: ${left} %.`,
    };
  }
  // v0.38: el contrato nuevo lo tiene que aceptar él.
  const deal = p.deal ? { ...p.deal, ...tradeDeal(db, p.get, me, p.deal.years) } : null;
  if (deal) {
    if (patience(db, p.get, me) <= 0) return { ok: false, message: `${target.name} no quiere hablar de su contrato contigo esta temporada. Aún puedes hacer el cambio con el que tiene.` };
    if (deal.salary < deal.need) {
      haggleOn(db, p.get, me, (deal.need - deal.salary) / Math.max(1, deal.need), 0.08);
      const again = tradeDeal(db, p.get, me, deal.years);
      return { ok: false, needSalary: again.need, message: `${clubName(db, other)} acepta el cambio, pero ${target.name} no firma por ${eur(deal.salary)}: por ${deal.years} ${deal.years === 1 ? 'temporada' : 'temporadas'} pide ${eur(again.need)} (cobra ${eur(deal.now)}). ${again.why}.` };
    }
  }
  transaction(db, () => {
    movePlayer(db, p.get, other, me, 0, 'cambio', false);
    for (const id of p.give) movePlayer(db, id, me, other, 0, 'cambio', false);
    aiRefillNationals(db, other);
    if (deal) {
      db.exec('UPDATE contract SET salary = ?, until = ?, until_date = NULL WHERE player_id = ?', [deal.salary, deal.until, p.get]);
      db.exec("INSERT INTO transfer (season, day, player_id, from_club, to_club, fee, salary, until, kind) VALUES (?,?,?,?,?,0,?,?,'renovacion')", [u.game_season, u.game_day, p.get, me, me, deal.salary, deal.until]);
      // Un aumento se agradece; una rebaja, no.
      const up = deal.now ? deal.salary / deal.now - 1 : 0;
      db.exec('UPDATE player SET morale = MAX(0, MIN(100, morale + ?)) WHERE id = ?', [Math.round(Math.max(-6, Math.min(8, 30 * up))), p.get]);
    }
    if (cash) {
      cashReason(db, 'Intercambio');
      db.exec('UPDATE club SET cash = cash - ? WHERE id = ?', [cash, me]);
      db.exec('UPDATE club SET cash = cash + ? WHERE id = ?', [cash, other]);
    }
    db.exec('UPDATE player SET morale = MAX(0, morale - 6) WHERE id IN (' + [p.get, ...p.give].join(',') + ')');
    const names = p.give.map((id) => econOf(db, id).name).join(' y ');
    addNews(db, 'cambio', `Intercambio: ${target.name} llega desde ${clubName(db, other)}${names ? ` a cambio de ${names}` : ''}${cash > 0 ? ` y ${eur(cash)}` : cash < 0 ? `; además te pagan ${eur(-cash)}` : ''}${deal ? `. Firma por ${eur(deal.salary)} hasta ${deal.until + 1}` : ''}.`, me, p.get);
    bumpRevision(db);
  });
  return { ok: true, message: `¡Hecho! ${target.name} es tu jugador.` };
}

/** Datos para la pantalla de mercado. */
export function marketOverview(db: Db) {
  return { window: windowState(db), offers: incomingOffers(db) };
}

export { marketValue, askSalary };

/**
 * v0.16: buscar intercambio. Jugadores de otros clubes (no NBA ni NCAA, no cedidos) por los que su club aceptaría
 * a tu jugador, con sueldos, plantillas y cupos que cuadran.
 * v0.33: antes salían casi siempre veteranos (son los que menos valen en el mercado y la lista iba solo por media).
 * Ahora hay tres grupos de hasta 5: rinden ya (por media, hasta 31 años y como mucho 2 veteranos), en su mejor edad o
 * jóvenes con futuro (24 o menos, por lo que valdrán) y «poniendo algo de dinero» (hasta un 40 % de lo que piden, si
 * tienes caja). Como mucho 2 por club en cada grupo.
 */
export type SwapGroup = 'ya' | 'futuro' | 'dinero';
export function tradeSearch(db: Db, playerId: number) {
  const u = getUniverse(db)!;
  const me = u.user_club_id!;
  const mine = econOf(db, playerId);
  if (mine.club_id !== me) return [];
  const myPay = payroll(db, me);
  const limit = wageLimit(db, me);
  const cash = db.rows<{ cash: number }>('SELECT cash FROM club WHERE id = ?', [me])[0]!.cash;
  const cands = db.rows<{ id: number; club_id: number; ovr: number; pot: number; name: string; pos1: string; pos2: string | null; club: string; age: number; nationality: string }>(
    `SELECT p.id, p.club_id, a.ovr, p.potential_est AS pot, p.name, p.pos1, p.pos2, c.name AS club, ? - p.birth_year AS age, p.nationality FROM player p
     JOIN player_attributes a ON a.player_id = p.id AND a.season = ? JOIN club c ON c.id = p.club_id
     WHERE p.club_id <> ? AND p.retired = 0 AND p.youth = 0 AND c.competition_id NOT IN (?, ?) AND p.id NOT IN (SELECT player_id FROM loan)
       AND (a.ovr BETWEEN ? AND ? OR (? - p.birth_year <= 24 AND a.ovr BETWEEN ? AND ? AND p.potential_est >= ?)) ORDER BY a.ovr DESC, p.id LIMIT 500`,
    [u.game_season, u.game_season, me, NBA, NCAA, mine.econ.ovr - 5, mine.econ.ovr + 6, u.game_season, mine.econ.ovr - 14, mine.econ.ovr + 6, mine.econ.ovr - 2],
  );
  const out: { group: SwapGroup; id: number; name: string; pos: string; ovr: number; pot: number; age: number; club: string; club_id: number; salary: number; nationality: string; margin: number; cash: number }[] = [];
  const bud = new Map<number, { b: number; pay: number }>();
  const all: typeof out = [];
  for (const c of cands) {
    if (isNcaaClub(db, c.club_id)) continue;
    const e = econOf(db, c.id);
    const salIn = e.salary ?? 0;
    if (myPay - (mine.salary ?? 0) + salIn > limit) continue;
    const t = bud.get(c.club_id) ?? { b: db.rows<{ budget: number }>('SELECT budget FROM club WHERE id = ?', [c.club_id])[0]!.budget, pay: payroll(db, c.club_id) };
    bud.set(c.club_id, t);
    if (t.pay - salIn + (mine.salary ?? 0) > t.b * 1.05) continue;
    const v = tradeValue(db, { give: [playerId], get: c.id, cash: 0 });
    const gap = Math.max(0, v.wanted - v.offered);
    if (gap > 0 && (gap > v.wanted * 0.4 || gap > cash)) continue;
    const group: SwapGroup = gap > 0 ? 'dinero' : c.age <= 24 || (c.age <= 27 && c.pot >= c.ovr + 3) ? 'futuro' : 'ya';
    all.push({ group, id: c.id, name: c.name, pos: c.pos2 ? `${c.pos1}/${c.pos2}` : c.pos1, ovr: c.ovr, pot: c.pot, age: c.age, club: c.club, club_id: c.club_id, salary: salIn, nationality: c.nationality, margin: v.offered - v.wanted, cash: Math.ceil(gap / 5_000) * 5_000 });
  }
  // Lo que ganas con el cambio: la media de ahora, menos lo que caerá con la edad y más lo que le queda por crecer.
  const score = (x: (typeof all)[number]) => x.ovr - 0.9 * Math.max(0, x.age - 30) + (x.group === 'futuro' ? 0.6 : 0.3) * Math.max(0, x.pot - x.ovr) * (x.age <= 24 ? 1 : 0.5) - x.cash / 2_000_000;
  for (const g of ['ya', 'futuro', 'dinero'] as const) {
    const perClub = new Map<number, number>();
    let old = 0;
    let n = 0;
    for (const x of all.filter((y) => y.group === g).sort((a, b) => score(b) - score(a))) {
      if (n >= 5) break;
      if ((perClub.get(x.club_id) ?? 0) >= 2 || (x.age >= 32 && old >= 2)) continue;
      perClub.set(x.club_id, (perClub.get(x.club_id) ?? 0) + 1);
      if (x.age >= 32) old++;
      out.push(x);
      n++;
    }
  }
  return out;
}

/**
 * v0.38: qué querría su club por un jugador. Mira tu plantilla con los ojos del otro club (lo que rinden, si entrarían en su
 * rotación y si les falta gente en su puesto) y devuelve los que más les gustan y cambios que aceptaría hoy, ya comprobados
 * (plantillas, cupos y sueldos): uno por uno, uno más dinero, dos por uno, o solo dinero.
 */
export interface AskPlayer { id: number; name: string; pos: string; ovr: number; age: number; salary: number; nationality: string }
export interface AskOffer { kind: 'uno' | 'dinero' | 'dos' | 'caja'; give: AskPlayer[]; cash: number; note: string | null }
export function tradeAsk(db: Db, targetId: number): { name: string; club: string; block: string | null; wanted: number; like: AskPlayer[]; offers: AskOffer[]; needs: string[]; /** Por qué no salen otros que les valdrían (sueldos, cupos, plantilla). */ hurdles: string[] } {
  const u = getUniverse(db)!;
  const me = u.user_club_id!;
  const t = econOf(db, targetId);
  const none = (block: string) => ({ name: t.name, club: t.club_id ? clubName(db, t.club_id) : '', block, wanted: 0, like: [], offers: [], needs: [], hurdles: [] });
  if (t.club_id === null || t.club_id === me) return none('Elige un jugador de otro club.');
  if (isNcaaClub(db, t.club_id)) return none(NCAA_MSG);
  if (patience(db, targetId, -me) <= 0) return none(`${clubName(db, t.club_id)} no quiere hablar más de ${t.name} esta temporada.`);
  const other = t.club_id;
  const cashMine = db.rows<{ cash: number }>('SELECT cash FROM club WHERE id = ?', [me])[0]!.cash;
  const mine = db.rows<{ id: number; name: string; pos1: string; pos2: string | null; ovr: number; b: number; nationality: string }>(
    `SELECT p.id, p.name, p.pos1, p.pos2, a.ovr, p.birth_year AS b, p.nationality FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ?
     WHERE p.club_id = ? AND p.retired = 0 AND p.youth = 0 AND p.id NOT IN (SELECT player_id FROM loan) ORDER BY a.ovr DESC`, [u.game_season, me]);
  // Lo que les falta: puestos con menos de dos jugadores de su nivel (ya sin el que se iría).
  const eighth = nthBest(db, other, 8, u.game_season);
  const theirs = db.rows<{ pos1: string; ovr: number }>('SELECT p.pos1, a.ovr FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ? WHERE p.club_id = ? AND p.retired = 0 AND p.youth = 0 AND p.id <> ?', [u.game_season, other, targetId]);
  const depth = (pos: string) => theirs.filter((x) => x.pos1 === pos && x.ovr >= eighth - 3).length;
  const needs = ['PG', 'SG', 'SF', 'PF', 'C'].filter((p) => depth(p) < 2);
  const NAME: Record<string, string> = { PG: 'un base', SG: 'un escolta', SF: 'un alero', PF: 'un ala-pívot', C: 'un pívot' };
  const view = (x: (typeof mine)[number]): AskPlayer => ({ id: x.id, name: x.name, pos: x.pos2 ? `${x.pos1}/${x.pos2}` : x.pos1, ovr: x.ovr, age: u.game_season - x.b, salary: econOf(db, x.id).salary ?? 0, nationality: x.nationality });
  const rows = mine.map((x) => {
    const v = tradeValue(db, { give: [x.id], get: targetId, cash: 0 });
    const cover = v.parts[0]!.counted; // lo que cubre él solo, en el dinero que piden
    return { x, v, cover, need: needs.includes(x.pos1) || (x.pos2 !== null && needs.includes(x.pos2)) };
  });
  const wanted = rows[0]?.v.wanted ?? tradeValue(db, { give: [], get: targetId, cash: 1 }).wanted;
  const hurdles = new Map<string, number>();
  const fits = (p: TradeProposal) => { const b = tradeBlock(db, p); if (b) hurdles.set(b.message, (hurdles.get(b.message) ?? 0) + 1); return b === null; };
  const interest = (r: (typeof rows)[number]) => Math.min(1.6, r.cover / Math.max(1, wanted)) * (r.need ? 1.3 : 1);
  // Les encantaría tu estrella por un suplente, pero eso no es una respuesta: primero los que están en el mismo mundo que el suyo.
  const sane = rows.filter((r) => r.cover <= 2.2 * wanted && r.cover >= 0.35 * wanted);
  const like = [...(sane.length ? sane : rows)].sort((a, b) => (sane.length ? interest(b) - interest(a) || b.cover - a.cover : Math.abs(a.cover - wanted) - Math.abs(b.cover - wanted))).slice(0, 3).map((r) => view(r.x));
  const offers: AskOffer[] = [];
  const noteOf = (r: (typeof rows)[number]) => (r.need ? `Les falta ${NAME[needs.includes(r.x.pos1) ? r.x.pos1 : r.x.pos2!]}` : null);
  // Uno por uno: los que lo cubren solos, del que menos te cuesta al que más (y si sobra mucho, lo que te darían).
  for (const r of rows.filter((r) => r.v.offered >= wanted && r.cover <= 2.5 * wanted).sort((a, b) => a.cover - (a.need ? 0.15 * wanted : 0) - (b.cover - (b.need ? 0.15 * wanted : 0)))) {
    if (offers.length >= 3) break;
    const theirCash = db.rows<{ cash: number }>('SELECT cash FROM club WHERE id = ?', [other])[0]!.cash;
    const back = -Math.min(r.v.back, Math.max(0, Math.floor((0.5 * theirCash) / 10_000) * 10_000));
    const cash = back < 0 && fits({ give: [r.x.id], get: targetId, cash: back }) ? back : 0;
    if (cash < 0 || fits({ give: [r.x.id], get: targetId, cash: 0 })) offers.push({ kind: 'uno', give: [view(r.x)], cash, note: noteOf(r) });
  }
  // Uno y dinero: los que más les interesan.
  let n = 0;
  for (const r of rows.filter((r) => r.v.offered < wanted).sort((a, b) => interest(b) - interest(a))) {
    if (n >= 4) break;
    const cash = Math.ceil((wanted - r.v.offered) / 5_000) * 5_000;
    if (cash > cashMine || r.cover < 0.12 * wanted || !fits({ give: [r.x.id], get: targetId, cash })) continue;
    offers.push({ kind: 'dinero', give: [view(r.x)], cash, note: noteOf(r) });
    n++;
  }
  // Dos por uno: parejas que lo cubren sin que sobre demasiado.
  const pairs: { a: (typeof rows)[number]; b: (typeof rows)[number]; sum: number }[] = [];
  const less = rows.filter((r) => r.v.offered < wanted && r.cover > 0.1 * wanted);
  for (let i = 0; i < less.length; i++) for (let j = i + 1; j < less.length; j++) { const a = less[i]!, b = less[j]!; const sum = Math.max(a.cover, b.cover) + 0.5 * Math.min(a.cover, b.cover); if (sum >= 0.6 * wanted) pairs.push({ a, b, sum }); }
  n = 0;
  const used = new Map<number, number>();
  for (const { a, b } of pairs.sort((p, q) => Math.abs(p.sum - wanted) - Math.abs(q.sum - wanted))) {
    if (n >= 3) break;
    if ((used.get(a.x.id) ?? 0) >= 2 || (used.get(b.x.id) ?? 0) >= 2) continue;
    const v = tradeValue(db, { give: [a.x.id, b.x.id], get: targetId, cash: 0 });
    const cash = Math.max(0, Math.ceil((v.wanted - v.offered) / 5_000) * 5_000);
    if (cash > Math.min(cashMine, 0.5 * wanted) || !fits({ give: [a.x.id, b.x.id], get: targetId, cash })) continue;
    for (const id of [a.x.id, b.x.id]) used.set(id, (used.get(id) ?? 0) + 1);
    offers.push({ kind: 'dos', give: [view(a.x), view(b.x)], cash, note: noteOf(a) ?? noteOf(b) });
    n++;
  }
  if (wanted <= cashMine && fits({ give: [], get: targetId, cash: wanted })) offers.push({ kind: 'caja', give: [], cash: wanted, note: null });
  return { name: t.name, club: clubName(db, other), block: null, wanted, like, offers, needs: needs.map((p) => NAME[p]!), hurdles: [...hurdles].sort((a, b) => b[1] - a[1]).slice(0, 2).map((x) => x[0]) };
}
