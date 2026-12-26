/**
 * v0.38: inversores y eventos de patrocinadores para tu club. Todo es inventado (grupos, marcas y cantidades) y todo tiene su precio:
 *  - Inversor: una vez por temporada, a mitad de camino, puede llamar uno a la puerta. La probabilidad sube con las victorias, la
 *    reputación, la afición, jugar en Europa y haber ganado un título. Pone dinero en la caja y sube el presupuesto fijo; a cambio pide
 *    un objetivo en tres temporadas y que no vendas a tu estrella. Si cumples, la subida se queda para siempre; si no, se la lleva.
 *  - Reto de un patrocinador: cobrar poco y seguro, o bastante más si ganas varios de los cinco próximos partidos.
 *  - Amistoso de exhibición: dinero a cambio de cansancio (y a veces una lesión leve).
 *  - Nombre del pabellón: dinero fijo cinco temporadas, y a la afición no le hace gracia.
 * Las cantidades van en fracción del presupuesto fijo del club. Ver FORMULAS.md, «Inversores y eventos».
 */
import { Rng, mixSeed } from './rng';
import { type Db, cashReason, getSetting, setSetting, transaction } from './schema';
import { budgetAnchor, eur, setBudgetAnchor } from './market';

export type Goal = 'titulo' | 'euroliga' | 'final' | 'playoffs' | 'ascenso';
interface Star { id: number; name: string }
export interface InvestorOffer { kind: 'inversor'; id: string; name: string; big: boolean; raise: number; entry: number; goal: Goal; star: Star; expires: number }
export interface DareOffer { kind: 'reto'; id: string; name: string; safe: number; prize: number; need: number; of: number; expires: number }
export interface FriendlyOffer { kind: 'amistoso'; id: string; name: string; pay: number; expires: number }
export interface NamingOffer { kind: 'nombre'; id: string; name: string; perYear: number; years: number; expires: number }
export type Offer = InvestorOffer | DareOffer | FriendlyOffer | NamingOffer;
interface State {
  club: number;
  offer: Offer | null;
  investor: (Omit<InvestorOffer, 'expires'> & { since: number; until: number }) | null;
  dare: { name: string; prize: number; need: number; of: number; won: number; played: number } | null;
  naming: { name: string; perYear: number; until: number } | null;
  /** Temporada en la que ya se tiró el dado del inversor, eventos de esta temporada y partidos desde el último. */
  rolled: number; season: number; count: number; since: number; lastInvestor: number;
}
const KEY = 'investors.state';
const EURO = [4, 14], TITLES = [1, 2, 3, 4, 5, 6, 14];
/** Inventados: ni los grupos ni las marcas existen. */
const GROUPS = ['Grupo Altavera', 'Meridiana Capital', 'Fondo Ribaflecha', 'Inversiones Costaluz', 'Northgate Sports', 'Familia Arrizabal', 'Boreal Partners', 'Grupo Sotomonte'];
const BRANDS = ['Norvalia', 'Termasur', 'Ondaval', 'Valtria', 'Aurenza', 'Cerdial', 'Marvento', 'Solaria Norte'];
const PLACES = ['Dubái', 'Shanghái', 'Ciudad de México', 'Buenos Aires', 'Manila', 'Estambul', 'Miami', 'Tel Aviv'];
export const GOALS: Record<Goal, string> = { titulo: 'ganar un título', euroliga: 'jugar la EuroLeague o NBA Europe', final: 'llegar a la final de la ACB', playoffs: 'jugar los playoffs de la ACB', ascenso: 'subir a la ACB' };

const blank = (club: number, season: number): State => ({ club, offer: null, investor: null, dare: null, naming: null, rolled: -1, season, count: 0, since: 99, lastInvestor: -9 });
function load(db: Db, club: number, season: number): State {
  const raw = getSetting(db, KEY);
  let s = raw ? (JSON.parse(raw) as State) : blank(club, season);
  if (s.club !== club) s = blank(club, season); // al cambiar de club, el inversor se queda con el anterior
  if (s.season !== season) { s.season = season; s.count = 0; }
  return s;
}
const save = (db: Db, s: State) => setSetting(db, KEY, JSON.stringify(s));
const round = (x: number, k = 10_000) => Math.round(x / k) * k;
const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
const uni = (db: Db) => db.rows<{ user_club_id: number | null; game_season: number; game_day: number; seed: number; phase: string }>('SELECT user_club_id, game_season, game_day, seed, phase FROM universe')[0]!;
const news = (db: Db, club: number, text: string) => { const u = uni(db); db.exec("INSERT INTO news (season, day, club_id, player_id, kind, text, action) VALUES (?,?,?,NULL,'finanzas',?,?)", [u.game_season, u.game_day, club, text, JSON.stringify({ type: 'club' })]); };
const clubOf = (db: Db, id: number) => db.rows<{ reputation: number; fans: number; budget: number; budget_extra: number; comp: number | null }>('SELECT reputation, fans, budget, budget_extra, competition_id AS comp FROM club WHERE id = ?', [id])[0]!;
const baseOf = (c: { budget: number; budget_extra: number }) => Math.max(0, c.budget - c.budget_extra);
function record(db: Db, club: number, season: number): { n: number; w: number; comps: Set<number> } {
  const rows = db.rows<{ c: number; n: number; w: number }>(
    `SELECT competition_id AS c, COUNT(*) AS n, SUM(CASE WHEN (home_id = ? AND home_pts > away_pts) OR (away_id = ? AND away_pts > home_pts) THEN 1 ELSE 0 END) AS w
     FROM game WHERE season = ? AND status = 'jugado' AND (home_id = ? OR away_id = ?) GROUP BY 1`, [club, club, season, club, club]);
  return { n: rows.reduce((a, r) => a + r.n, 0), w: rows.reduce((a, r) => a + r.w, 0), comps: new Set(rows.map((r) => r.c)) };
}
const wonTitle = (db: Db, club: number, season: number) => db.rows(`SELECT 1 FROM season_result WHERE season = ? AND champion_id = ? AND competition_id IN (${TITLES.join(',')})`, [season, club]).length > 0;

/** Probabilidad de que aparezca un inversor esta temporada, y de qué sale. */
export function investorChance(db: Db, club: number): { p: number; why: string[] } {
  const u = uni(db), c = clubOf(db, club), s = load(db, club, u.game_season);
  if (s.investor) return { p: 0, why: ['ya tienes un inversor'] };
  if (u.game_season - s.lastInvestor < 2) return { p: 0, why: ['el último se fue hace poco'] };
  const r = record(db, club, u.game_season), prev = r.n < 6 ? record(db, club, u.game_season - 1) : r;
  const wp = prev.n ? prev.w / prev.n : 0.5;
  const euro = [...r.comps, ...prev.comps].some((x) => EURO.includes(x)), title = wonTitle(db, club, u.game_season - 1);
  const parts: [string, number][] = [['victorias', 0.35 * (wp - 0.5)], ['reputación', (0.12 * (c.reputation - 60)) / 30], ['afición', (0.06 * (c.fans - 50)) / 50], ['Europa', euro ? 0.05 : 0], ['título del año pasado', title ? 0.08 : 0]];
  return { p: clamp(0.12 + parts.reduce((a, x) => a + x[1], 0), 0.05, 0.45), why: parts.filter((x) => Math.abs(x[1]) >= 0.02).map((x) => `${x[1] > 0 ? '+' : '−'}${Math.round(Math.abs(100 * x[1]))} % por ${x[0]}`) };
}
function starOf(db: Db, club: number, season: number): Star | null {
  return db.rows<Star>(`SELECT p.id, p.name FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ? JOIN contract k ON k.player_id = p.id
    WHERE p.club_id = ? AND k.club_id = ? AND p.retired = 0 AND p.youth = 0 AND k.until > ? ORDER BY a.ovr DESC, p.id LIMIT 1`, [season, club, club, season])[0] ?? null;
}
function goalFor(db: Db, club: number, comps: Set<number>, wp: number): Goal {
  if (clubOf(db, club).comp === 2) return 'ascenso';
  if (wp >= 0.68) return 'titulo';
  if (wp >= 0.55) return [...comps].some((x) => EURO.includes(x)) ? 'final' : 'euroliga';
  return 'playoffs';
}
/** Los números de una oferta de inversor para un presupuesto fijo. Uno de cada cinco es de los grandes. */
export function investorTerms(rng: Rng, base: number): { big: boolean; raise: number; entry: number } {
  const big = rng.chance(0.2);
  return { big, raise: round(base * (big ? 0.5 + 0.4 * rng.next() : 0.15 + 0.15 * rng.next()), 50_000), entry: round(base * (big ? 0.6 + 0.4 * rng.next() : 0.3 + 0.3 * rng.next()), 50_000) };
}
/** Lo que cansa un amistoso a toda la plantilla (0-1). */
export const FRIENDLY_TIRED = 0.3;

/** Después de cada día con partido tuyo: caducan ofertas, avanza el reto y puede salir algo nuevo. */
export function investorsDay(db: Db, club: number | null, results: boolean[]): string[] {
  if (!club) return [];
  const u = uni(db), season = u.game_season, day = u.game_day;
  const s = load(db, club, season), out: string[] = [];
  const say = (t: string) => { out.push(t); news(db, club, t); };
  const c = clubOf(db, club), base = baseOf(c);
  if (base <= 0) return [];
  if (s.offer && day > s.offer.expires) { out.push(`Caduca la oferta de ${s.offer.name}.`); s.offer = null; }
  // El inversor se va si vendes a su jugador.
  if (s.investor) starGone(db, s, club, say);
  for (const won of results) {
    s.since++;
    if (!s.dare) continue;
    s.dare.played++; if (won) s.dare.won++;
    if (s.dare.won >= s.dare.need) {
      cashReason(db, 'Reto de un patrocinador');
      db.exec('UPDATE club SET cash = cash + ? WHERE id = ?', [s.dare.prize, club]);
      say(`¡Reto cumplido! ${s.dare.name} paga ${eur(s.dare.prize)} por ganar ${s.dare.won} de ${s.dare.played} partidos.`); s.dare = null;
    } else if (s.dare.need - s.dare.won > s.dare.of - s.dare.played) { say(`Reto de ${s.dare.name} perdido: ${s.dare.won} de ${s.dare.played} y hacían falta ${s.dare.need} de ${s.dare.of}.`); s.dare = null; }
  }
  if (results.length && !s.offer && u.phase === 'regular') {
    const rng = new Rng(mixSeed(u.seed, season * 9173 + day * 31 + club));
    const r = record(db, club, season), wp = r.n ? r.w / r.n : 0.5;
    const turn = 8 + (mixSeed(u.seed, season * 557 + club) % 23); // en qué partido se decide lo del inversor
    if (s.rolled !== season && r.n >= turn) {
      s.rolled = season;
      const star = starOf(db, club, season);
      if (star && rng.chance(investorChance(db, club).p)) {
        const t = investorTerms(rng, base);
        s.offer = { kind: 'inversor', id: `i${season}`, name: rng.pick(GROUPS), ...t, goal: goalFor(db, club, r.comps, wp), star, expires: day + 21 };
        say(`${s.offer.name} quiere invertir en el club: ${eur(t.entry)} ahora y ${eur(t.raise)} más de presupuesto al año. Decide en Inicio.`);
      }
    } else if (s.count < 3 && s.since >= 5 && r.n >= 4 && rng.chance(0.08)) {
      const x = rng.next();
      const name = rng.pick(BRANDS), id = `e${season}.${day}`;
      if (x < 0.5 && !s.dare) {
        const need = wp >= 0.85 ? 5 : wp >= 0.65 ? 4 : wp >= 0.45 ? 3 : 2;
        s.offer = { kind: 'reto', id, name, safe: round(0.012 * base), prize: round(0.05 * base), need, of: 5, expires: day + 7 };
        say(`${name} te propone un reto: ${eur(s.offer.prize)} si ganas ${need} de los próximos 5 partidos, o ${eur(s.offer.safe)} seguros.`);
      } else if (x < 0.8 || s.naming) {
        const place = rng.pick(PLACES);
        s.offer = { kind: 'amistoso', id, name: place, pay: round((0.03 + 0.02 * rng.next()) * base), expires: day + 7 };
        say(`Te ofrecen ${eur(s.offer.pay)} por un amistoso en ${place}. Cansa.`);
      } else {
        s.offer = { kind: 'nombre', id, name, perYear: round(0.035 * clamp(0.85 + (0.35 * (c.reputation - 40)) / 50, 0.85, 1.2) * base), years: 5, expires: day + 14 };
        say(`${name} quiere dar nombre al pabellón: ${eur(s.offer.perYear)} al año durante 5 temporadas.`);
      }
      s.count++; s.since = 0;
    }
  }
  save(db, s);
  return out;
}
/** Si su jugador ya no está, el inversor se va; y si lo has vendido, cambiado o cedido tú, además recupera lo que puso al entrar. */
function starGone(db: Db, s: State, club: number, say: (t: string) => void): void {
  const inv = s.investor!;
  const p = db.rows<{ club_id: number | null; retired: number }>('SELECT club_id, retired FROM player WHERE id = ?', [inv.star.id])[0];
  if (!p || p.club_id === club) return;
  if (p.retired) { inv.star = { id: 0, name: '' }; return; }
  const how = db.rows<{ kind: string }>('SELECT kind FROM transfer WHERE player_id = ? AND from_club = ? ORDER BY id DESC LIMIT 1', [inv.star.id, club])[0]?.kind;
  const mine = how !== undefined && how !== 'libre' && how !== 'clausula';
  leave(db, s, club);
  if (mine) { cashReason(db, 'El inversor recupera su dinero'); db.exec('UPDATE club SET cash = cash - ? WHERE id = ?', [inv.entry, club]); }
  say(`${inv.name} deja el club porque ${inv.star.name} ya no está: se va su subida de presupuesto (${eur(inv.raise)} al año)${mine ? ` y recupera los ${eur(inv.entry)} que puso` : ''}.`);
}
function leave(db: Db, s: State, club: number): void {
  const inv = s.investor!;
  const c = clubOf(db, club), base = baseOf(c);
  const cut = Math.min(inv.raise, Math.max(0, base - 0.4 * base));
  db.exec('UPDATE club SET budget = budget - ? WHERE id = ?', [cut, club]);
  setBudgetAnchor(db, club, Math.max(0.4 * base, budgetAnchor(db, club, base) - cut));
  s.investor = null; s.lastInvestor = uni(db).game_season;
}
/** Tu respuesta a lo que haya sobre la mesa. */
export function answerOffer(db: Db, club: number, id: string, choice: 'si' | 'no' | 'seguro'): { ok: boolean; message: string } {
  return transaction(db, () => answer(db, club, id, choice));
}
function answer(db: Db, club: number, id: string, choice: 'si' | 'no' | 'seguro'): { ok: boolean; message: string } {
  const u = uni(db), s = load(db, club, u.game_season), o = s.offer;
  if (u.user_club_id !== club || !o || o.id !== id) return { ok: false, message: 'Esa oferta ya no está.' };
  s.offer = null;
  if (choice === 'no') { if (o.kind === 'inversor') s.lastInvestor = u.game_season - 1; save(db, s); return { ok: true, message: `Le dices que no a ${o.name}.` }; }
  const pay = (n: number, why: string) => { cashReason(db, why); db.exec('UPDATE club SET cash = cash + ? WHERE id = ?', [n, club]); };
  let message = '';
  if (o.kind === 'inversor') {
    if (db.rows('SELECT 1 FROM player WHERE id = ? AND club_id = ?', [o.star.id, club]).length === 0) { save(db, s); return { ok: false, message: `${o.star.name} ya no está y ${o.name} se echa atrás.` }; }
    const base = baseOf(clubOf(db, club));
    budgetAnchor(db, club, base);
    pay(o.entry, 'Entra un inversor');
    db.exec('UPDATE club SET budget = budget + ? WHERE id = ?', [o.raise, club]);
    setBudgetAnchor(db, club, budgetAnchor(db, club, base) + o.raise);
    const { expires: _e, ...rest } = o;
    s.investor = { ...rest, since: u.game_season, until: u.game_season + 2 };
    message = `${o.name} entra en el club: ${eur(o.entry)} en la caja y ${eur(o.raise)} más de presupuesto al año.`;
  } else if (o.kind === 'reto') {
    if (choice === 'seguro') { pay(o.safe, 'Patrocinador puntual'); message = `Cobras ${eur(o.safe)} de ${o.name}.`; }
    else { s.dare = { name: o.name, prize: o.prize, need: o.need, of: o.of, won: 0, played: 0 }; message = `Reto aceptado: ${o.need} victorias en los próximos ${o.of} partidos.`; }
  } else if (o.kind === 'amistoso') {
    pay(o.pay, 'Amistoso');
    db.exec('UPDATE player SET fatigue = MIN(1, fatigue + ?) WHERE club_id = ? AND retired = 0 AND youth = 0', [FRIENDLY_TIRED, club]);
    message = `Cobras ${eur(o.pay)} por el amistoso en ${o.name}. La plantilla vuelve cansada.`;
    const rng = new Rng(mixSeed(u.seed, u.game_season * 77 + u.game_day));
    if (rng.chance(0.12)) {
      const ps = db.rows<Star>('SELECT id, name FROM player WHERE club_id = ? AND retired = 0 AND youth = 0 AND injury_games = 0 ORDER BY id', [club]);
      if (ps.length) { const p = rng.pick(ps), g = rng.int(2, 4); db.exec("UPDATE player SET injury_games = ?, injury = 'Sobrecarga muscular' WHERE id = ?", [g, p.id]); message += ` ${p.name} se ha tocado: baja de ${g} partidos.`; }
    }
  } else {
    s.naming = { name: o.name, perYear: o.perYear, until: u.game_season + o.years - 1 };
    db.exec('UPDATE club SET fans = MAX(0, fans - 5) WHERE id = ?', [club]);
    message = `El pabellón llevará el nombre de ${o.name} cinco temporadas: ${eur(o.perYear)} al cerrar cada una.`;
  }
  save(db, s); news(db, club, message);
  return { ok: true, message };
}
/** Lo que paga cada temporada el nombre del pabellón (entra con el patrocinio). */
export function namingIncome(db: Db, club: number, season: number): number {
  const raw = getSetting(db, KEY);
  if (!raw) return 0;
  const s = JSON.parse(raw) as State;
  return s.club === club && s.naming && season <= s.naming.until ? s.naming.perYear : 0;
}
function reached(db: Db, goal: Goal, club: number, season: number): boolean {
  if (goal === 'titulo') return wonTitle(db, club, season);
  if (goal === 'euroliga') return [...record(db, club, season).comps].some((x) => EURO.includes(x));
  if (goal === 'final') return db.rows('SELECT 1 FROM season_result WHERE season = ? AND competition_id = 1 AND (champion_id = ? OR runner_up_id = ?)', [season, club, club]).length > 0;
  if (goal === 'playoffs') return db.rows('SELECT 1 FROM playoff_series WHERE season = ? AND competition_id = 1 AND (high_id = ? OR low_id = ?)', [season, club, club]).length > 0;
  return clubOf(db, club).comp === 1;
}
/** Al empezar la temporada nueva: ¿ha cumplido el club lo que pidió el inversor? */
export function investorsSummer(db: Db, oldSeason: number, club: number | null, events: string[]): void {
  if (!club || !getSetting(db, KEY)) return;
  const s = load(db, club, oldSeason + 1);
  const say = (t: string) => { events.push(t); news(db, club, t); };
  s.offer = null; s.dare = null;
  if (s.naming && oldSeason >= s.naming.until) { say(`Acaba el acuerdo con ${s.naming.name} por el nombre del pabellón.`); s.naming = null; }
  if (s.investor) starGone(db, s, club, say);
  const inv = s.investor;
  if (inv) {
    if (reached(db, inv.goal, club, oldSeason)) { say(`${inv.name} está encantado: objetivo cumplido (${GOALS[inv.goal]}). Sus ${eur(inv.raise)} de más al año se quedan para siempre.`); s.investor = null; s.lastInvestor = oldSeason; }
    else if (oldSeason >= inv.until) { leave(db, s, club); say(`${inv.name} se va: en tres temporadas no has conseguido ${GOALS[inv.goal]}. El presupuesto fijo baja ${eur(inv.raise)}.`); }
  }
  save(db, s);
}
/** Para la pantalla: lo que hay sobre la mesa, lo firmado y la probabilidad de esta temporada. */
export function investorsView(db: Db, club: number) {
  const u = uni(db), s = load(db, club, u.game_season);
  const offer = s.offer && u.game_day <= s.offer.expires ? s.offer : null;
  return { offer, days: offer ? offer.expires - u.game_day : 0, goal: offer?.kind === 'inversor' ? GOALS[offer.goal] : null, investor: s.investor ? { ...s.investor, goalText: GOALS[s.investor.goal] } : null, dare: s.dare, naming: s.naming, rolled: s.rolled === u.game_season, chance: investorChance(db, club) };
}
