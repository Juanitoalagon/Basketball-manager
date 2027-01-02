/**
 * v0.43: entrenadores. Cada club tiene un entrenador principal con nombre, cinco apartados (0-99), contrato e historia; los
 * que se quedan sin equipo van al mercado y los jóvenes se pueden formar en la cantera de tu club.
 *
 * Qué hace cada apartado:
 *  - Ataque y Defensa: en los partidos, (apartado − 74) × 0,0011 de logit en cada tiro propio (ataque) o del rival
 *    (defensa). Entre un 92 y un 74 en las dos cosas hay unos 2 puntos por partido.
 *  - Desarrollo: progresión en los entrenamientos, +8 % por cada 9 puntos por encima de 80 (y −8 % por debajo; entre −16 y +16 %).
 *  - Partido: cuánto acierta al elegir la defensa y el ataque (él y el «Según el rival»): su error es ×(1 − (apartado − 74)/50).
 *  - Vestuario: cada semana, la moral de la plantilla sube o baja (apartado − 74)/12, entre −2 y +2.
 * Media = 27 % ataque + 27 % defensa + 18 % partido + 14 % desarrollo + 14 % vestuario.
 *
 * Los nombres de coaches043.ts son reales; las medias son estimaciones del juego. El resto de nombres son inventados y la
 * ficha lo dice.
 */
import { type Db, bumpRevision, cashReason, getSetting, transaction } from './schema';
import { DEF_SYS, type DefSystem, OFF_SYS, type OffSystem } from './engine';
import { FREE_COACHES, COACH_SOURCES, type CoachSeed, REAL_COACHES } from '../data/coaches043';
import { addNews, type MarketResult } from './market';
import { makeName } from './names';
import { Rng, mixSeed } from './rng';
import { standings } from './season';

export const SKILLS = ['atk', 'def', 'dev', 'game', 'man'] as const;
export type Skill = (typeof SKILLS)[number];
export const SKILL_INFO: Record<Skill, { label: string; short: string; hint: string }> = {
  atk: { label: 'Ataque', short: 'ATQ', hint: 'Su equipo saca mejores tiros' },
  def: { label: 'Defensa', short: 'DEF', hint: 'El rival tira peor' },
  dev: { label: 'Desarrollo', short: 'DES', hint: 'Los jugadores mejoran más entrenando' },
  game: { label: 'Partido', short: 'PAR', hint: 'Acierta más al elegir y cambiar la defensa y el ataque' },
  man: { label: 'Vestuario', short: 'VES', hint: 'Mantiene la moral' },
};
const WGT: Record<Skill, number> = { atk: 0.27, def: 0.27, game: 0.18, dev: 0.14, man: 0.14 };
export type Skills = Record<Skill, number>;
export const coachOvr = (s: Skills): number => Math.round(SKILLS.reduce((a, k) => a + WGT[k] * s[k], 0));

export interface Coach extends Skills {
  id: number; name: string; nat: string; birth_year: number | null; club_id: number | null; role: 'jefe' | 'cantera' | 'libre';
  ovr: number; pot: number; off_sys: OffSystem | null; def_sys: DefSystem | null; salary: number; until: number | null;
  since_season: number | null; since_day: number; origin: string; source: string | null; note: string | null; player_id: number | null; retired: number;
}
const NBA = 12, NCAA = 13, GL = 15;
const cl = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
const r5 = (x: number) => Math.round(x / 5_000) * 5_000;
const uni = (db: Db) => db.rows<{ season: number; day: number; seed: number; club: number | null; phase: string }>('SELECT game_season AS season, game_day AS day, seed, user_club_id AS club, phase FROM universe')[0];

/** Media normal del entrenador de un club. */
export const clubLevel = (rep: number, comp: number | null): number => (comp === NBA ? 84 : comp === GL ? 68 : comp === NCAA ? 80 : Math.round(45 + 0.43 * rep));
/** Lo que cobra al año un entrenador en Europa según su media (en la NBA y la NCAA, más). */
export const coachWage = (ovr: number, comp: number | null = null): number => r5(Math.max(20_000, 30_000 * Math.exp((ovr - 58) * 0.1)) * (comp === NBA ? 6 : comp === NCAA ? 4 : 1));
/** Parte del presupuesto base que ya va en los gastos fijos para el entrenador. */
export const COACH_SHARE = 0.03;
export const YOUNG_MAX = 3;
/** Hasta qué edad y media se puede meter a alguien en la cantera. */
export const YOUNG_AGE = 40;
export const YOUNG_OVR = 70;

export const headCoach = (db: Db, clubId: number | null): Coach | null => (clubId ? db.rows<Coach>("SELECT * FROM coach WHERE club_id = ? AND role = 'jefe' LIMIT 1", [clubId])[0] ?? null : null);
/** Lo que cuesta al año el banquillo por encima (o por debajo) de lo que ya va en los gastos fijos. */
export function coachExtraCost(db: Db, clubId: number, base: number): number {
  const r = db.rows<{ s: number | null; n: number }>('SELECT SUM(salary) AS s, COUNT(*) AS n FROM coach WHERE club_id = ?', [clubId])[0];
  return r?.n ? Math.round(Number(r.s ?? 0) - COACH_SHARE * base) : 0;
}
/** Lo que el motor necesita del entrenador. */
export interface CoachBoost { atk: number; def: number; game: number }
export function coachBoost(db: Db, clubId: number): CoachBoost | undefined {
  const c = headCoach(db, clubId);
  return c ? { atk: c.atk, def: c.def, game: c.game } : undefined;
}

/* ───────────── Crear entrenadores ───────────── */

const OFFS = Object.keys(OFF_SYS) as OffSystem[];
const DEFS = Object.keys(DEF_SYS) as DefSystem[];
const around = (rng: Rng, target: number, spread = 7): Skills => {
  const s = Object.fromEntries(SKILLS.map((k) => [k, target + (rng.next() + rng.next() - 1) * spread])) as Skills;
  return centre(s, target);
};
/** Mueve los cinco apartados a la vez para que la media sea la que toca. */
function centre(s: Skills, target: number): Skills {
  const out = { ...s };
  for (let i = 0; i < 4; i++) {
    const d = target - SKILLS.reduce((a, k) => a + WGT[k] * out[k], 0);
    for (const k of SKILLS) out[k] = cl(out[k] + d, 25, 99);
  }
  for (const k of SKILLS) out[k] = Math.round(out[k]);
  return out;
}
interface NewCoach { name: string; nat: string; birth: number | null; s: Skills; pot: number; origin: string; source?: string | null; note?: string | null; player?: number | null }
function insertCoach(db: Db, rng: Rng, c: NewCoach): number {
  db.exec(
    'INSERT INTO coach (name, nat, birth_year, atk, def, dev, game, man, ovr, pot, off_sys, def_sys, origin, source, note, player_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
    [c.name, c.nat, c.birth, c.s.atk, c.s.def, c.s.dev, c.s.game, c.s.man, coachOvr(c.s), Math.max(c.pot, coachOvr(c.s)), rng.chance(0.55) ? rng.pick(OFFS) : null, rng.chance(0.5) ? rng.pick(DEFS) : null, c.origin, c.source ?? null, c.note ?? null, c.player ?? null],
  );
  return Number(db.rows<{ id: number }>('SELECT MAX(id) AS id FROM coach')[0]!.id);
}
const NATS: [string, number][] = [['ES', 30], ['RS', 9], ['IT', 9], ['GR', 9], ['FR', 8], ['DE', 6], ['TR', 6], ['LT', 6], ['HR', 5], ['SI', 4], ['US', 8]];
const anyNat = (rng: Rng) => { let r = rng.next() * NATS.reduce((a, x) => a + x[1], 0); return NATS.find((x) => (r -= x[1]) < 0)?.[0] ?? 'ES'; };
/** Un entrenador inventado. Los jóvenes llegan con menos media y más margen. */
function invent(db: Db, rng: Rng, used: Set<string>, season: number, target: number, nat: string, young = false): number {
  const age = young ? rng.int(26, 36) : rng.int(36, 62);
  const ovr = cl(Math.round(target), 42, 92);
  const pot = young ? cl(ovr + rng.int(5, 30), ovr, 93) : cl(ovr + Math.max(0, Math.round((46 - age) * 0.5) + rng.int(0, 4)), ovr, 94);
  return insertCoach(db, rng, { name: makeName(rng, nat, used), nat, birth: season - age, s: around(rng, ovr), pot, origin: 'generado' });
}
const fromSeed = (c: CoachSeed): Skills => centre({ atk: c.ovr + c.d[0]!, def: c.ovr + c.d[1]!, dev: c.ovr + c.d[2]!, game: c.ovr + c.d[3]!, man: c.ovr + c.d[4]! }, c.ovr);
/** Margen de mejora de uno real: poco desde los 45 años. Sin edad conocida se toma 48. */
const realPot = (c: CoachSeed, season: number) => { const age = c.birth ? season - c.birth : 48; return cl(c.ovr + Math.max(0, Math.round((46 - age) * 0.9)), c.ovr, 96); };

function seat(db: Db, coachId: number, clubId: number, season: number, day: number, until: number, salary: number, log = true): void {
  db.exec("UPDATE coach SET club_id = ?, role = 'jefe', since_season = ?, since_day = ?, until = ?, salary = ? WHERE id = ?", [clubId, season, day, until, salary, coachId]);
  if (log) db.exec("INSERT INTO coach_log (coach_id, season, day, club_id, competition_id, kind) VALUES (?,?,?,?,(SELECT competition_id FROM club WHERE id = ?),'fichaje')", [coachId, season, day, clubId, clubId]);
}

/** Crea los entrenadores que falten: los reales en los mundos con plantillas reales y, en el resto de clubes, inventados. */
export function ensureCoaches(db: Db): void {
  const u = uni(db);
  if (!u) return;
  const rng = new Rng(mixSeed(u.seed, 4343));
  const used = new Set(db.rows<{ name: string }>('SELECT name FROM player UNION SELECT name FROM coach').map((x) => x.name));
  const first = !db.rows('SELECT 1 FROM coach LIMIT 1').length;
  const clubs = db.rows<{ id: number; short: string; country: string; competition_id: number | null; reputation: number; budget: number; budget_extra: number; staff: string | null }>(
    "SELECT id, short, country, competition_id, reputation, budget, budget_extra, staff FROM club WHERE id NOT IN (SELECT club_id FROM coach WHERE role = 'jefe' AND club_id IS NOT NULL) ORDER BY id",
  );
  if (!clubs.length) return;
  const real = first && !getSetting(db, 'pack.custom') && db.rows("SELECT 1 FROM player WHERE origin = 'real' LIMIT 1").length > 0;
  const seeds = new Map(real ? REAL_COACHES.map((c) => [c.club, c]) : []);
  for (const c of clubs) {
    const s = seeds.get(c.short);
    const base = Math.max(0, c.budget - c.budget_extra);
    let id: number;
    if (s) { id = insertCoach(db, rng, { name: s.name, nat: s.nat, birth: s.birth, s: fromSeed(s), pot: realPot(s, u.season), origin: 'real', source: COACH_SOURCES[s.src] ?? null, note: s.note || null }); used.add(s.name); }
    else {
      const nat = c.competition_id === NBA || c.competition_id === NCAA || c.competition_id === GL ? 'US' : rng.chance(0.7) ? c.country : anyNat(rng);
      id = invent(db, rng, used, u.season, clubLevel(c.reputation, c.competition_id) + rng.int(-5, 4), nat);
    }
    const ovr = db.rows<{ o: number }>('SELECT ovr AS o FROM coach WHERE id = ?', [id])[0]!.o;
    const wage = coachWage(ovr, c.competition_id);
    // Al empezar, cerca de lo que ya va en los gastos fijos: que nadie se encuentre un agujero en las cuentas.
    const salary = base > 0 && c.competition_id !== NBA && c.competition_id !== NCAA ? r5(Math.sqrt(wage * Math.max(20_000, COACH_SHARE * base))) : wage;
    // Lo que tu club ya había pagado por subir al «segundo entrenador» se queda en el apartado de desarrollo.
    const paid = c.staff ? (JSON.parse(c.staff) as { assistant?: number }).assistant : undefined;
    if (paid && paid > 3) db.exec('UPDATE coach SET dev = MAX(dev, ?) WHERE id = ?', [Math.min(96, 80 + 9 * (paid - 3)), id]);
    db.exec('UPDATE coach SET ovr = ? WHERE id = ?', [coachOvr(db.rows<Skills>('SELECT atk, def, dev, game, man FROM coach WHERE id = ?', [id])[0]!), id]);
    seat(db, id, c.id, u.season - rng.int(0, 2), 0, u.season + rng.int(0, 2), salary, false);
  }
  if (!first) return;
  if (real) for (const s of FREE_COACHES) insertCoach(db, rng, { name: s.name, nat: s.nat, birth: s.birth, s: fromSeed(s), pot: realPot(s, u.season), origin: 'real', source: COACH_SOURCES[s.src] ?? null, note: s.note || null });
  for (let i = 0; i < (real ? 14 : 24); i++) invent(db, rng, used, u.season, 58 + rng.next() * 18, i < 9 ? 'ES' : anyNat(rng));
  for (let i = 0; i < 12; i++) invent(db, rng, used, u.season, 47 + rng.next() * 12, i < 6 ? 'ES' : anyNat(rng), true);
}

/* ───────────── Balance e historia ───────────── */

/** Victorias y derrotas de un club en una temporada, desde un día. */
export function clubRecord(db: Db, clubId: number, season: number, from = 0): { w: number; l: number } {
  const r = db.rows<{ w: number | null; n: number }>(
    "SELECT SUM(CASE WHEN (home_id = ? AND home_pts > away_pts) OR (away_id = ? AND away_pts > home_pts) THEN 1 ELSE 0 END) AS w, COUNT(*) AS n FROM game WHERE season = ? AND status = 'jugado' AND day >= ? AND (home_id = ? OR away_id = ?)",
    [clubId, clubId, season, from, clubId, clubId],
  )[0]!;
  return { w: Number(r.w ?? 0), l: Number(r.n) - Number(r.w ?? 0) };
}
const fromDay = (c: Pick<Coach, 'since_season' | 'since_day'>, season: number) => (c.since_season === season ? c.since_day : 0);
/** Cierra su etapa en el club (o la temporada) y apunta su balance. */
function logStint(db: Db, c: Coach, season: number, day: number, kind: 'temporada' | 'salida' | 'destitucion' | 'retirada'): void {
  if (!c.club_id || c.role !== 'jefe') return;
  const { w, l } = clubRecord(db, c.club_id, season, fromDay(c, season));
  const comp = db.rows<{ c: number | null }>('SELECT competition_id AS c FROM club WHERE id = ?', [c.club_id])[0]?.c ?? null;
  const titles = kind === 'temporada' ? db.rows<{ n: string }>('SELECT k.short AS n FROM season_result r JOIN competition k ON k.id = r.competition_id WHERE r.season = ? AND r.champion_id = ? ORDER BY r.competition_id', [season, c.club_id]).map((x) => x.n).join(', ') : '';
  if (kind !== 'temporada' || w + l > 0) db.exec('INSERT INTO coach_log (coach_id, season, day, club_id, competition_id, kind, w, l, title) VALUES (?,?,?,?,?,?,?,?,?)', [c.id, season, day, c.club_id, comp, kind, w, l, titles || null]);
}
function leave(db: Db, c: Coach, season: number, day: number, kind: 'salida' | 'destitucion' | 'retirada', logged = false): void {
  if (!logged) logStint(db, c, season, day, kind);
  else if (c.club_id) db.exec('INSERT INTO coach_log (coach_id, season, day, club_id, competition_id, kind) VALUES (?,?,?,?,(SELECT competition_id FROM club WHERE id = ?),?)', [c.id, season, day, c.club_id, c.club_id, kind]);
  db.exec(`UPDATE coach SET club_id = NULL, role = 'libre', salary = 0, until = NULL${kind === 'retirada' ? ', retired = 1' : ''} WHERE id = ?`, [c.id]);
}

/* ───────────── Lo que hace la IA ───────────── */

const clubName = (db: Db, id: number) => db.rows<{ n: string }>('SELECT name AS n FROM club WHERE id = ?', [id])[0]?.n ?? '';
/** ¿Se cuenta en la bandeja? Los clubes españoles y los grandes de Europa. */
const isNews = (comp: number | null, rep: number) => comp === 1 || comp === 2 || (rep >= 90 && comp !== NBA && comp !== NCAA);
const american = (c: Pick<Coach, 'nat' | 'club_id'>, comp: number | null) => ['US', 'CA', 'AU'].includes(c.nat) || comp === NBA || comp === NCAA || comp === GL;

/** El mejor recambio para un club: libres, jóvenes y los de clubes menores. */
function candidate(db: Db, rng: Rng, club: { id: number; country: string; competition_id: number | null; reputation: number }, summer: boolean, userClub: number | null, not: Set<number>): Coach | null {
  const lvl = clubLevel(club.reputation, club.competition_id);
  const us = club.competition_id === NBA || club.competition_id === NCAA || club.competition_id === GL;
  const rows = db.rows<Coach & { crep: number | null; ccomp: number | null; ccountry: string | null }>(
    "SELECT k.*, c.reputation AS crep, c.competition_id AS ccomp, c.country AS ccountry FROM coach k LEFT JOIN club c ON c.id = k.club_id WHERE k.retired = 0 AND k.ovr BETWEEN ? AND ? AND (k.club_id IS NULL OR (? = 1 AND k.club_id IS NOT ?))",
    [lvl - 9, lvl + 5, summer ? 1 : 0, club.id],
  );
  let best: Coach | null = null, bv = -Infinity;
  for (const k of rows) {
    if (not.has(k.id)) continue;
    if (k.club_id !== null) {
      // En verano se ficha a los de clubes claramente menores. Al entrenador de tu club no se lo llevan; a uno de tu cantera, sí.
      if (k.club_id === userClub && k.role === 'jefe') continue;
      if (k.role === 'jefe' && (k.ccomp === NBA || clubLevel(k.crep ?? 60, k.ccomp) > lvl - 4)) continue;
    }
    const v = k.ovr + rng.next() * 7 + (us === american(k, k.ccomp) ? 0 : us ? -18 : -13) - (club.competition_id === NBA && k.ccomp === NCAA ? 11 : 0) + (k.nat === club.country ? 3 : 0) - (k.club_id !== null ? 2.5 : 0) + 0.1 * Math.max(0, k.pot - k.ovr);
    if (v > bv) { bv = v; best = k; }
  }
  return best;
}
function appoint(db: Db, rng: Rng, clubId: number, season: number, day: number, summer: boolean, userClub: number | null, events: string[], used: Set<string>, depth = 0): void {
  const club = db.rows<{ id: number; name: string; country: string; competition_id: number | null; reputation: number }>('SELECT id, name, country, competition_id, reputation FROM club WHERE id = ?', [clubId])[0]!;
  const old = db.rows<{ coach_id: number }>('SELECT coach_id FROM coach_log WHERE club_id = ? AND season >= ? AND kind IN (\'destitucion\', \'salida\')', [clubId, season - 1]).map((x) => x.coach_id);
  const pick = depth < 4 ? candidate(db, rng, club, summer, userClub, new Set(old)) : null;
  const us = club.competition_id === NBA || club.competition_id === NCAA || club.competition_id === GL;
  const id = pick?.id ?? invent(db, rng, used, season, clubLevel(club.reputation, club.competition_id) + rng.int(-7, 1), us ? 'US' : rng.chance(0.7) ? club.country : anyNat(rng));
  const from = pick?.club_id ?? null;
  if (pick && from !== null) {
    if (from === userClub) {
      const fee = r5(Math.max(40_000, coachWage(pick.ovr) * 0.8));
      cashReason(db, 'Traspaso de un entrenador de la cantera');
      db.exec('UPDATE club SET cash = cash + ? WHERE id = ?', [fee, from]);
      addNews(db, 'club', `${pick.name}, de tu cantera de entrenadores, se va a dirigir a ${club.name}: te pagan ${Math.round(fee / 1000)} mil €.`, from);
      db.exec("INSERT INTO coach_log (coach_id, season, day, club_id, kind) VALUES (?,?,?,?,'salida')", [pick.id, season, day, from]);
    } else leave(db, pick, season, day, 'salida', summer);
  }
  const ovr = db.rows<{ o: number; n: string }>('SELECT ovr AS o, name AS n FROM coach WHERE id = ?', [id])[0]!;
  seat(db, id, clubId, season, day, season + rng.int(summer ? 1 : 0, 2), coachWage(ovr.o, club.competition_id));
  if (isNews(club.competition_id, club.reputation)) {
    const t = `${ovr.n} es el nuevo entrenador de ${club.name}${from !== null && from !== userClub ? ` (llega de ${clubName(db, from)})` : ''}.`;
    events.push(t);
    addNews(db, 'prensa', t, null);
  }
  if (from !== null && from !== userClub) appoint(db, rng, from, season, day, summer, userClub, events, used, depth + 1);
}

/** Cuánto peor de lo esperado va un club: puestos por debajo del que le toca por reputación (positivo = mal). */
function below(db: Db, season: number): Map<number, { gap: number; gp: number; n: number }> {
  const out = new Map<number, { gap: number; gp: number; n: number }>();
  for (const { id } of db.rows<{ id: number }>('SELECT DISTINCT competition_id AS id FROM club WHERE competition_id IS NOT NULL')) {
    const t = standings(db, season, id) as unknown as { club_id: number; w: number; l: number }[];
    const rep = new Map(db.rows<{ id: number; reputation: number; lv: number | null }>(
      `SELECT c.id, c.reputation, (SELECT AVG(ovr) FROM (SELECT a.ovr FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ? WHERE p.club_id = c.id AND p.retired = 0 ORDER BY a.ovr DESC LIMIT 8)) AS lv FROM club c WHERE c.competition_id = ?`, [season, id],
    ).map((c) => [c.id, c.reputation * 0.5 + (c.lv ?? 60)]));
    const order = [...rep].sort((a, b) => b[1] - a[1]).map((x) => x[0]);
    t.forEach((r, i) => out.set(r.club_id, { gap: (i - order.indexOf(r.club_id)) / Math.max(1, t.length), gp: Number(r.w) + Number(r.l), n: t.length }));
  }
  return out;
}

/**
 * ¿Es culpa del entrenador? De los 10 últimos partidos, cuántos ha perdido contra equipos peores que el suyo, y cuánto lo explican
 * las bajas (de sus 8 mejores) o que sus jugadores estén rindiendo muy por debajo de su nivel (`perf`, ver waivers.ts).
 */
export function blameOf(db: Db, clubId: number, season: number, perf: Map<number, number>, str: Map<number, number>): { bad: number; lost: number; n: number; excuse: number; players: boolean } {
  const gs = db.rows<{ o: number; w: number }>(
    "SELECT CASE WHEN home_id = ? THEN away_id ELSE home_id END AS o, CASE WHEN home_id = ? THEN home_pts > away_pts ELSE away_pts > home_pts END AS w FROM game WHERE season = ? AND status = 'jugado' AND (home_id = ? OR away_id = ?) ORDER BY day DESC, id DESC LIMIT 10",
    [clubId, clubId, season, clubId, clubId]);
  const me = str.get(clubId) ?? 60;
  const lost = gs.filter((g) => !g.w).length;
  const bad = gs.filter((g) => !g.w && (str.get(g.o) ?? 60) < me - 0.7).length;
  const top = db.rows<{ id: number; injury_games: number }>('SELECT p.id, p.injury_games FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ? WHERE p.club_id = ? AND p.retired = 0 ORDER BY a.ovr DESC LIMIT 8', [season, clubId]);
  const hurt = top.filter((p) => p.injury_games > 0).length;
  const zs = top.map((p) => perf.get(p.id)).filter((z): z is number => z !== undefined);
  const low = zs.length >= 4 ? zs.reduce((a, z) => a + z, 0) / zs.length : 0;
  const fault = cl((-low - 0.35) * 1.3, 0, 0.75);
  return { bad, lost, n: gs.length, excuse: cl(0.2 * hurt + fault, 0, 0.85), players: fault >= 0.3 };
}
/** Nivel de cada club: la media de sus 8 mejores. */
export const strengths = (db: Db, season: number): Map<number, number> => new Map(db.rows<{ c: number; m: number }>(
  `SELECT c, AVG(ovr) AS m FROM (SELECT p.club_id AS c, a.ovr, ROW_NUMBER() OVER (PARTITION BY p.club_id ORDER BY a.ovr DESC) AS rn FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ? WHERE p.club_id IS NOT NULL AND p.retired = 0 AND p.youth = 0) WHERE rn <= 8 GROUP BY c`, [season]).map((x) => [x.c, x.m]));

/** Cada seis días de juego: moral del vestuario y ceses. Como mucho un cese por liga cada vez y uno por club y temporada. `guilty`: los equipos en que fallan los jugadores. */
export function coachWeek(db: Db, season: number, day: number, seed: number, perf: Map<number, number> = new Map(), guilty: Set<number> = new Set()): string[] {
  const u = uni(db)!;
  const rng = new Rng(mixSeed(seed, season * 977 + day * 43));
  const ev: string[] = [];
  for (const c of db.rows<{ club_id: number; man: number }>("SELECT k.club_id, k.man FROM coach k JOIN club c ON c.id = k.club_id WHERE k.role = 'jefe' AND (c.competition_id <= 2 OR c.competition_id IS NULL OR c.competition_id BETWEEN 7 AND 11)")) {
    const d = cl(Math.round((c.man - 74) / 12), -2, 2);
    if (d > 0) db.exec('UPDATE player SET morale = MIN(85, morale + ?) WHERE club_id = ? AND retired = 0 AND morale < 85', [d, c.club_id]);
    else if (d < 0) db.exec('UPDATE player SET morale = MAX(30, morale + ?) WHERE club_id = ? AND retired = 0 AND morale > 30', [d, c.club_id]);
  }
  const st = below(db, season);
  const used = new Set<string>();
  const done = new Set<number>();
  const rows = db.rows<Coach & { comp: number; rep: number }>("SELECT k.*, c.competition_id AS comp, c.reputation AS rep FROM coach k JOIN club c ON c.id = k.club_id WHERE k.role = 'jefe' AND c.competition_id IS NOT NULL AND c.competition_id NOT IN (?, ?) ORDER BY k.id", [NCAA, GL]);
  const str = strengths(db, season);
  for (const c of rng.shuffle(rows)) {
    const mine = c.club_id === u.club;
    const s = st.get(c.club_id!);
    if (!s || s.gp < 8 || s.gap < 0.12) continue;
    const b = blameOf(db, c.club_id!, season, perf, str);
    if (b.players && b.lost >= 6) guilty.add(c.club_id!);
    // Va mucho peor de lo que toca, o no para de perder partidos que no debería.
    if (s.gap < 0.28 && b.bad < 4) continue;
    if (c.since_season === season && c.since_day > 0) continue;
    if (mine) {
      // Al tuyo no lo echa nadie por ti, pero la directiva lo dice (una vez por temporada).
      const key = `co.doubt.${season}`;
      if (b.bad >= 5 && b.excuse < 0.35 && !db.rows('SELECT 1 FROM settings WHERE key = ?', [key]).length) {
        db.exec('INSERT INTO settings (key, value) VALUES (?, ?)', [key, '1']);
        addNews(db, 'directiva', `La directiva duda de ${c.name}: de los ${b.n} últimos partidos habéis perdido ${b.lost}, ${b.bad} de ellos contra equipos peores. Puedes cambiarlo en Mercado › Entrenadores.`, c.club_id);
      }
      continue;
    }
    if (done.has(c.comp)) continue;
    if (!rng.chance((c.comp === NBA ? 0.012 : 0.05) * (Math.max(0.1, s.gap) / 0.3) * (0.7 + 0.35 * b.bad) * (1 - b.excuse))) continue;
    done.add(c.comp);
    const name = clubName(db, c.club_id!);
    leave(db, c, season, day, 'destitucion');
    if (isNews(c.comp, c.rep)) { const t = `${name} destituye a ${c.name}${b.lost >= 5 ? ` tras perder ${b.lost} de los ${b.n} últimos partidos` : ''}.`; ev.push(t); addNews(db, 'prensa', t, null); }
    appoint(db, rng, c.club_id!, season, day, false, u.club, ev, used);
  }
  return ev;
}

/** Cada verano: balance de la temporada, evolución, retiradas, contratos, ceses y nuevos entrenadores jóvenes. */
export function coachSummer(db: Db, old: number, season: number, retiredPlayers: number[], events: string[]): void {
  const u = uni(db)!;
  const rng = new Rng(mixSeed(u.seed, season * 4127));
  const used = new Set(db.rows<{ name: string }>('SELECT name FROM coach').map((x) => x.name));
  const st = below(db, old);
  const mineDev = headCoach(db, u.club)?.dev ?? 74;
  for (const c of db.rows<Coach>('SELECT * FROM coach WHERE retired = 0 ORDER BY id')) {
    logStint(db, c, old, 999, 'temporada');
    const age = c.birth_year ? season - c.birth_year : 50;
    const gap = c.club_id && c.role === 'jefe' ? st.get(c.club_id)?.gap ?? 0 : 0;
    // Los jóvenes crecen hacia su techo: más si dirigen o están en tu cantera (y más cuanto mejor forme tu entrenador).
    const room = c.pot - c.ovr;
    let d = 0;
    if (age <= 45 && room > 0) d = Math.min(room, room * (c.role === 'cantera' ? 0.3 + 0.006 * (mineDev - 74) : c.role === 'jefe' ? 0.24 : 0.12) + rng.next() * 2);
    else if (age >= 64) d = -rng.next() * 1.6;
    else d = (rng.next() - 0.5) * 1.6;
    if (c.role === 'jefe') d += cl(-gap * 2.2, -1, 1);
    d = Math.round(d);
    if (d) {
      const s = Object.fromEntries(SKILLS.map((k) => [k, cl(c[k] + d + rng.int(-1, 1), 25, 98)])) as Skills;
      const ovr = coachOvr(s);
      db.exec('UPDATE coach SET atk = ?, def = ?, dev = ?, game = ?, man = ?, ovr = ?, pot = MAX(pot, ?) WHERE id = ?', [s.atk, s.def, s.dev, s.game, s.man, ovr, ovr, c.id]);
    }
    if (c.birth_year && age >= 66 && c.club_id !== u.club && rng.chance(age >= 78 ? 0.6 : (age - 64) * 0.045)) {
      const t = c.club_id ? `${c.name} (${age} años), entrenador de ${clubName(db, c.club_id)}, se retira.` : '';
      const comp = c.club_id ? db.rows<{ c: number | null; r: number }>('SELECT competition_id AS c, reputation AS r FROM club WHERE id = ?', [c.club_id])[0] : undefined;
      leave(db, c, old, 999, 'retirada', true);
      db.exec('UPDATE coach SET retired = 1 WHERE id = ?', [c.id]);
      if (t && comp && isNews(comp.c, comp.r)) { events.push(t); addNews(db, 'prensa', t, null); }
    }
  }
  // Jugadores que cuelgan las botas y quieren entrenar: los que mejor leían el juego.
  for (const pid of retiredPlayers) {
    const p = db.rows<{ name: string; nationality: string; birth_year: number; iq: number; vis: number; lead: number; exp: number; perd: number; intd: number; pas: number; ovr: number; origin: string }>(
      'SELECT p.name, p.nationality, p.birth_year, p.origin, a.iq, a.vis, a.lead, a.exp, a.perd, a.intd, a.pas, a.ovr FROM player p JOIN player_attributes a ON a.player_id = p.id WHERE p.id = ? ORDER BY a.season DESC LIMIT 1', [pid])[0];
    if (!p) continue;
    const head = 0.4 * p.iq + 0.3 * p.lead + 0.15 * p.vis + 0.15 * p.exp;
    const mine = u.club !== null && db.rows('SELECT 1 FROM player_season_stats WHERE player_id = ? AND club_id = ? LIMIT 1', [pid, u.club]).length > 0;
    if (head < (mine ? 62 : 72) || !rng.chance(mine ? 0.75 : 0.25)) continue;
    const ovr = cl(Math.round(48 + (head - 62) * 0.35 + rng.int(-2, 4)), 45, 64);
    const d = Math.max(p.perd, p.intd) >= Math.max(p.pas, p.vis) ? 4 : -4;
    const s = centre({ atk: ovr - d, def: ovr + d, dev: ovr + rng.int(-4, 4), game: ovr + rng.int(-5, 2), man: ovr + 6 }, ovr);
    insertCoach(db, rng, { name: p.name, nat: p.nationality.split('+')[0]!, birth: p.birth_year, s, pot: cl(ovr + rng.int(10, 32), ovr, 94), origin: 'exjugador', note: `Exjugador: se retiró en ${season}${mine ? ', pasó por tu club' : ''}`, player: pid });
    used.add(p.name);
    if (mine) { const t = `${p.name} cuelga las botas y quiere ser entrenador: puedes meterlo en la cantera de tu cuerpo técnico (Mercado › Entrenadores).`; events.push(t); addNews(db, 'club', t, u.club, pid); }
  }
  // Contratos y ceses de los clubes de la IA; el tuyo se renueva solo si se acaba (puedes cambiarlo cuando quieras).
  const open: number[] = [];
  for (const c of db.rows<Coach & { comp: number | null; rep: number }>("SELECT k.*, c.competition_id AS comp, c.reputation AS rep FROM coach k JOIN club c ON c.id = k.club_id WHERE k.role = 'jefe' AND k.retired = 0 ORDER BY c.reputation DESC, k.id")) {
    const s = st.get(c.club_id!);
    const gap = s?.gap ?? 0;
    const ends = (c.until ?? old) <= old;
    if (c.club_id === u.club) {
      if (ends) {
        const pay = Math.max(r5(c.salary * 0.9), Math.min(coachWage(c.ovr, c.comp), r5(c.salary * 1.35)));
        db.exec('UPDATE coach SET until = ?, salary = ? WHERE id = ?', [season, pay, c.id]);
        addNews(db, 'contrato', `${c.name} renueva un año como entrenador por ${Math.round(pay / 1000)} mil €. Si prefieres a otro: Mercado › Entrenadores.`, c.club_id);
      }
      continue;
    }
    const low = c.ovr < clubLevel(c.rep, c.comp) - 8;
    const high = c.ovr > clubLevel(c.rep, c.comp) + 9;
    const out = ends ? rng.chance(cl(0.18 + gap * 1.6 + (low ? 0.3 : 0) + (high ? 0.35 : 0), 0.05, 0.95)) : gap > 0.25 && rng.chance(gap * (c.comp === NCAA || c.comp === GL ? 0.35 : 0.8));
    if (!out) { if (ends) db.exec('UPDATE coach SET until = ?, salary = ? WHERE id = ?', [season + rng.int(0, 2), coachWage(c.ovr, c.comp), c.id]); continue; }
    if (isNews(c.comp, c.rep)) { const t = `${clubName(db, c.club_id!)} y ${c.name} separan sus caminos.`; events.push(t); addNews(db, 'prensa', t, null); }
    leave(db, c, old, 999, ends ? 'salida' : 'destitucion', true);
    open.push(c.club_id!);
  }
  for (const c of db.rows<{ id: number }>("SELECT id FROM club WHERE id NOT IN (SELECT club_id FROM coach WHERE role = 'jefe' AND club_id IS NOT NULL) AND id IS NOT ?", [u.club])) if (!open.includes(c.id)) open.push(c.id);
  for (const id of open) if (!headCoach(db, id)) appoint(db, rng, id, season, 0, true, u.club, events, used);
  // Savia nueva y una bolsa de un tamaño razonable.
  for (let i = 0; i < 7; i++) invent(db, rng, used, season, 46 + rng.next() * 12, rng.chance(0.5) ? 'ES' : anyNat(rng), true);
  db.exec(`UPDATE coach SET retired = 1 WHERE id IN (SELECT id FROM coach WHERE club_id IS NULL AND retired = 0 AND origin = 'generado' ORDER BY ovr + 0.5 * (pot - ovr) DESC LIMIT -1 OFFSET 55)`);
  db.exec('DELETE FROM coach WHERE retired = 1 AND id NOT IN (SELECT coach_id FROM coach_log)');
  if (u.club && !headCoach(db, u.club)) appoint(db, rng, u.club, season, 0, true, null, events, used);
}

/* ───────────── Tu club ───────────── */

/** ¿Vendría a tu club? Con lo que pide al año y lo que hay que pagarle a su club. */
export function coachTerms(db: Db, c: Coach, clubId: number): { ok: boolean; why: string; ask: number; fee: number } {
  const u = uni(db)!;
  const club = db.rows<{ competition_id: number | null; reputation: number }>('SELECT competition_id, reputation FROM club WHERE id = ?', [clubId])[0]!;
  const lvl = clubLevel(club.reputation, club.competition_id);
  const his = c.club_id ? db.rows<{ competition_id: number | null; reputation: number }>('SELECT competition_id, reputation FROM club WHERE id = ?', [c.club_id])[0] : undefined;
  const hisLvl = his ? clubLevel(his.reputation, his.competition_id) : 0;
  const gap = Math.max(0, c.ovr - lvl);
  const ask = r5(coachWage(c.ovr) * (1 + 0.06 * gap) * (c.role === 'libre' ? 1 : 1.1));
  const left = Math.max(0.5, (c.until ?? u.season) - u.season + (u.phase === 'fin' ? 0 : 0.6));
  const fee = c.club_id && c.club_id !== clubId ? r5(Math.max(c.salary, coachWage(c.ovr)) * left * (u.phase === 'fin' ? 1 : 2)) : 0;
  if (c.club_id === clubId) return { ok: true, why: 'Ya está en tu club', ask: Math.max(ask, 0), fee: 0 };
  if (his && (his.competition_id === NBA || his.competition_id === NCAA)) return { ok: false, why: 'No se plantea dejar Estados Unidos', ask, fee };
  if (c.club_id && hisLvl >= lvl - 1) return { ok: false, why: 'Su club es igual o mejor que el tuyo', ask, fee };
  if (gap > (c.club_id ? 6 : 11)) return { ok: false, why: 'Tu club se le queda pequeño', ask, fee };
  return { ok: true, why: c.club_id ? `Vendría: hay que pagar ${Math.round(fee / 1000)} mil € a su club` : 'Está libre y vendría', ask, fee };
}
/** Lo que cuesta cesar a tu entrenador: el 60 % de lo que le queda de contrato. */
export function severance(db: Db, c: Coach): number {
  const u = uni(db)!;
  return r5(0.6 * c.salary * Math.max(0, (c.until ?? u.season) - u.season + (u.phase === 'fin' ? 0 : 0.5)));
}
const eurK = (x: number) => (x >= 1e6 ? `${(x / 1e6).toLocaleString('es-ES', { maximumFractionDigits: 2 })} M€` : `${Math.round(x / 1000)} mil €`);
const myClub = (db: Db) => { const u = uni(db)!; if (!u.club) throw new Error('No diriges ningún club.'); return { ...u, club: u.club, cash: db.rows<{ cash: number }>('SELECT cash FROM club WHERE id = ?', [u.club])[0]!.cash }; };
const coachById = (db: Db, id: number) => db.rows<Coach>('SELECT * FROM coach WHERE id = ?', [id])[0];

export function hireCoach(db: Db, id: number, years = 2): MarketResult {
  const u = myClub(db);
  const c = coachById(db, id);
  if (!c || c.retired) return { ok: false, message: 'Ese entrenador ya no está disponible.' };
  const mine = headCoach(db, u.club);
  if (mine?.id === id) return { ok: false, message: 'Ya es tu entrenador.' };
  const own = c.club_id === u.club;
  const t = coachTerms(db, c, u.club);
  if (!t.ok) return { ok: false, message: `${c.name}: ${t.why.toLowerCase()}.` };
  const pay = own ? Math.max(c.salary, r5(coachWage(c.ovr) * 0.7)) : t.ask;
  const cost = t.fee + (mine ? severance(db, mine) : 0);
  if (cost > u.cash) return { ok: false, message: `Hacen falta ${eurK(cost)} de caja${mine ? ` (${eurK(severance(db, mine))} son el finiquito de ${mine.name})` : ''}.` };
  const from = c.club_id;
  const until = (u.phase === 'fin' ? u.season : u.season - 1) + cl(Math.round(years), 1, 4);
  return transaction(db, () => {
    cashReason(db, 'Cambio de entrenador');
    if (cost) db.exec('UPDATE club SET cash = cash - ? WHERE id = ?', [cost, u.club]);
    if (t.fee && from) db.exec('UPDATE club SET cash = cash + ? WHERE id = ?', [t.fee, from]);
    if (mine) leave(db, mine, u.season, u.day, 'destitucion');
    if (from && !own) leave(db, c, u.season, u.day, 'salida');
    seat(db, id, u.club, u.season, u.phase === 'fin' ? 999 : u.day, until, pay);
    const ev: string[] = [];
    if (from && !own) appoint(db, new Rng(mixSeed(u.seed, u.season * 31 + id)), from, u.season, u.day, false, u.club, ev, new Set());
    addNews(db, 'club', `${c.name} es tu nuevo entrenador: ${eurK(pay)} al año hasta ${until + 1}${mine ? `. ${mine.name} se marcha` : ''}.`, u.club);
    bumpRevision(db);
    return { ok: true, message: `${c.name} es tu nuevo entrenador${cost ? ` (${eurK(cost)} de caja)` : ''}.` };
  });
}
export function renewCoach(db: Db, years = 2): MarketResult {
  const u = myClub(db);
  const c = headCoach(db, u.club);
  if (!c) return { ok: false, message: 'No tienes entrenador.' };
  const until = Math.min(u.season + 3, Math.max(u.season, c.until ?? u.season) + cl(Math.round(years), 1, 3));
  if (until <= (c.until ?? 0)) return { ok: false, message: 'Ya tiene contrato hasta esa fecha.' };
  const pay = Math.max(r5(c.salary * 0.95), Math.min(coachTerms(db, c, u.club).ask, r5(c.salary * 1.5)));
  db.exec('UPDATE coach SET until = ?, salary = ? WHERE id = ?', [until, pay, c.id]);
  bumpRevision(db);
  return { ok: true, message: `${c.name} renueva hasta ${until + 1} por ${eurK(pay)} al año.` };
}
/** Sueldo de uno de la cantera: un cuarto de lo que cobraría como principal. */
export const youngWage = (c: Pick<Coach, 'ovr'>) => r5(Math.max(15_000, coachWage(c.ovr) * 0.5));
export const canBeYoung = (c: Coach, season: number) => c.club_id === null && !c.retired && c.birth_year !== null && season - c.birth_year <= YOUNG_AGE && c.ovr <= YOUNG_OVR;
export function signYoung(db: Db, id: number): MarketResult {
  const u = myClub(db);
  const c = coachById(db, id);
  if (!c || !canBeYoung(c, u.season)) return { ok: false, message: `A la cantera solo van entrenadores libres de hasta ${YOUNG_AGE} años y ${YOUNG_OVR} de media.` };
  if (db.rows<{ n: number }>("SELECT COUNT(*) AS n FROM coach WHERE club_id = ? AND role = 'cantera'", [u.club])[0]!.n >= YOUNG_MAX) return { ok: false, message: `Ya tienes ${YOUNG_MAX}: suelta o asciende a uno antes.` };
  db.exec("UPDATE coach SET club_id = ?, role = 'cantera', salary = ?, until = NULL, since_season = ?, since_day = ? WHERE id = ?", [u.club, youngWage(c), u.season, u.day, id]);
  bumpRevision(db);
  return { ok: true, message: `${c.name} entra en tu cantera de entrenadores por ${eurK(youngWage(c))} al año.` };
}
export function releaseYoung(db: Db, id: number): MarketResult {
  const u = myClub(db);
  const c = coachById(db, id);
  if (!c || c.club_id !== u.club || c.role !== 'cantera') return { ok: false, message: 'No está en tu cantera.' };
  db.exec("UPDATE coach SET club_id = NULL, role = 'libre', salary = 0 WHERE id = ?", [id]);
  bumpRevision(db);
  return { ok: true, message: `${c.name} deja la cantera.` };
}

/* ───────────── Para las pantallas ───────────── */

/** Estrellas de margen (1-5) de los jóvenes: es una estimación, no el dato exacto. */
const stars = (c: Coach) => cl(Math.round((c.pot - 55) / 8 + ((c.id % 3) - 1) * 0.4), 1, 5);
export interface CoachRow {
  id: number; name: string; nat: string; age: number | null; club_id: number | null; club: string | null; comp: number | null; compName: string | null; role: Coach['role'];
  atk: number; def: number; dev: number; game: number; man: number; ovr: number; pot: number | null; w: number; l: number; titles: number; salary: number; until: number | null; real: boolean;
  ok: boolean; why: string; ask: number; fee: number; young: boolean;
}
export function coachList(db: Db): { rows: CoachRow[]; myClub: number | null; cash: number } {
  const u = uni(db)!;
  const cur = new Map(db.rows<{ id: number; w: number; n: number }>(
    `SELECT id, SUM(w) AS w, COUNT(*) AS n FROM (SELECT home_id AS id, home_pts > away_pts AS w FROM game WHERE season = ? AND status = 'jugado' UNION ALL SELECT away_id, away_pts > home_pts FROM game WHERE season = ? AND status = 'jugado') GROUP BY id`, [u.season, u.season]).map((r) => [r.id, { w: Number(r.w), l: r.n - Number(r.w) }]));
  const past = new Map(db.rows<{ id: number; w: number; l: number; t: number }>('SELECT coach_id AS id, SUM(w) AS w, SUM(l) AS l, SUM(CASE WHEN title IS NULL THEN 0 ELSE 1 + LENGTH(title) - LENGTH(REPLACE(title, \',\', \'\')) END) AS t FROM coach_log GROUP BY coach_id').map((r) => [r.id, r]));
  const logged = new Set(db.rows<{ id: number }>("SELECT coach_id AS id FROM coach_log WHERE season = ? AND kind = 'temporada'", [u.season]).map((x) => x.id));
  const rows = db.rows<Coach & { club: string | null; comp: number | null; kn: string | null }>(
    'SELECT k.*, c.name AS club, c.competition_id AS comp, q.short AS kn FROM coach k LEFT JOIN club c ON c.id = k.club_id LEFT JOIN competition q ON q.id = c.competition_id WHERE k.retired = 0 ORDER BY k.ovr DESC, k.name',
  ).map((c): CoachRow => {
    const now = c.role === 'jefe' && c.club_id && !logged.has(c.id) ? (c.since_season === u.season && c.since_day > 0 ? clubRecord(db, c.club_id, u.season, c.since_day) : cur.get(c.club_id) ?? { w: 0, l: 0 }) : { w: 0, l: 0 };
    const p = past.get(c.id);
    const t = u.club ? coachTerms(db, c, u.club) : { ok: false, why: '', ask: 0, fee: 0 };
    return {
      id: c.id, name: c.name, nat: c.nat, age: c.birth_year ? u.season - c.birth_year : null, club_id: c.club_id, club: c.club, comp: c.comp, compName: c.kn, role: c.role,
      atk: c.atk, def: c.def, dev: c.dev, game: c.game, man: c.man, ovr: c.ovr, pot: c.birth_year && u.season - c.birth_year <= 42 && c.pot > c.ovr + 2 ? stars(c) : null,
      w: now.w + Number(p?.w ?? 0), l: now.l + Number(p?.l ?? 0), titles: Number(p?.t ?? 0), salary: c.salary, until: c.until, real: c.origin !== 'generado', ...t, young: canBeYoung(c, u.season),
    };
  });
  return { rows, myClub: u.club, cash: u.club ? db.rows<{ cash: number }>('SELECT cash FROM club WHERE id = ?', [u.club])[0]!.cash : 0 };
}
export function coachDetail(db: Db, id: number) {
  const u = uni(db)!;
  const c = coachById(db, id);
  if (!c) return null;
  const club = c.club_id ? db.rows<{ name: string; short: string }>('SELECT name, short FROM club WHERE id = ?', [c.club_id])[0] ?? null : null;
  const now = c.role === 'jefe' && c.club_id ? clubRecord(db, c.club_id, u.season, fromDay(c, u.season)) : null;
  const log = db.rows<{ season: number; day: number; kind: string; w: number; l: number; title: string | null; club: string | null; club_id: number | null }>(
    'SELECT g.season, g.day, g.kind, g.w, g.l, g.title, c.name AS club, g.club_id FROM coach_log g LEFT JOIN club c ON c.id = g.club_id WHERE g.coach_id = ? ORDER BY g.season DESC, g.day DESC, g.id DESC LIMIT 40', [id]);
  const mine = headCoach(db, u.club);
  return {
    ...c, age: c.birth_year ? u.season - c.birth_year : null, clubName: club?.name ?? null, now, log, potStars: c.birth_year && u.season - c.birth_year <= 42 && c.pot > c.ovr + 2 ? stars(c) : null,
    offLabel: c.off_sys ? OFF_SYS[c.off_sys].label : null, defLabel: c.def_sys ? DEF_SYS[c.def_sys].label : null,
    terms: u.club ? coachTerms(db, c, u.club) : null, severance: mine && mine.id !== c.id ? severance(db, mine) : 0, mineName: mine?.name ?? null, isMine: mine?.id === c.id,
    canYoung: canBeYoung(c, u.season), youngPay: youngWage(c), season: u.season, cash: u.club ? db.rows<{ cash: number }>('SELECT cash FROM club WHERE id = ?', [u.club])[0]!.cash : 0,
  };
}
/** Tu banquillo: el principal y la cantera, y los últimos movimientos de los demás. */
export function myBench(db: Db) {
  const u = uni(db)!;
  const head = headCoach(db, u.club);
  const young = u.club ? db.rows<Coach>("SELECT * FROM coach WHERE club_id = ? AND role = 'cantera' ORDER BY ovr DESC", [u.club]).map((c) => ({ ...c, age: c.birth_year ? u.season - c.birth_year : null, stars: stars(c) })) : [];
  const moves = db.rows<{ id: number; coach_id: number; name: string; kind: string; club: string | null; club_id: number | null; season: number; day: number; w: number; l: number }>(
    `SELECT g.id, g.coach_id, k.name, g.kind, c.name AS club, g.club_id, g.season, g.day, g.w, g.l FROM coach_log g JOIN coach k ON k.id = g.coach_id JOIN club c ON c.id = g.club_id
     WHERE g.kind IN ('fichaje', 'destitucion', 'retirada') AND (c.competition_id IN (1, 2) OR c.reputation >= 84) ORDER BY g.season DESC, CASE WHEN g.day = 999 THEN 0 ELSE g.day END DESC, g.id DESC LIMIT 40`);
  const b = u.club ? db.rows<{ budget: number; budget_extra: number }>('SELECT budget, budget_extra FROM club WHERE id = ?', [u.club])[0]! : { budget: 0, budget_extra: 0 };
  return { headId: head?.id ?? null, head: head?.name ?? null, young, moves, max: YOUNG_MAX, season: u.season, share: Math.round(COACH_SHARE * (b.budget - b.budget_extra)), extra: u.club ? coachExtraCost(db, u.club, b.budget - b.budget_extra) : 0 };
}
/** El entrenador de un club, para su ficha y la previa. */
export function clubCoach(db: Db, clubId: number): { id: number; name: string; ovr: number; until: number | null } | null {
  const c = headCoach(db, clubId);
  return c ? { id: c.id, name: c.name, ovr: c.ovr, until: c.until } : null;
}
/** Nombre de tu entrenador, para los textos de la táctica y los partidos. */
export const coachNameOf = (db: Db, clubId?: number | null): string | null => headCoach(db, clubId ?? uni(db)?.club ?? null)?.name ?? null;
