/**
 * Universo, calendario, simulación de jornadas, playoffs y paso de temporada.
 * Cada jornada se confirma en UNA transacción: si la app se cierra a mitad, la jornada se repite entera.
 */
import { markNewScale } from './worldscale';
import { pruneOld, tidyLight, uniqueNames } from './tidy';
import { deflateSync, strToU8 } from 'fflate';
import { academyDev } from './academy';
import { nbaeDecide, nbaeHandover, nbaeSetup } from './nbaeurope';
import { bloomChance, bloomScores } from './bloom';
import { setBudgetAnchor } from './market';
import { workEthic, clutchOf, assignTraits, revealSeason, revealAfterGame } from './personality';
import { ATTR_KEYS, type Attrs, type NewPlayer, type Pos, developAttrs, generatePlayer, overall, makePotential, capToPotential, nudgeOverall } from './attributes';
import { BOX_FIELDS, type DefSystem, type EngineTeam, type OffSystem, type Intervention, type Level, type Role, type Tactics, type TendKey, simulateGame } from './engine';
import { ROSTER_SIZE, TIER_QUALITY, generateProspect, generateRoster } from './generate';
import { CUPO_RULES, REAL_CLUBS, cupoOf, makeName } from './names';
import { computeAwards, gameMvp, monthlyAwards } from './awards';
import { activateNewClubs } from './import1219b';
import { graduateProspects } from './import1219';
import { progressCups } from './cups';
import { nextForm, pirOf } from './rotation';
import { expInClub, pirContexts } from './context';
import { ACTION_KEYS, type ActionKey } from './actions';
import { aiGamePlan, addFatigue, aiTactics, endLoans, evaluateObjectives, individualBonus, recoverFatigue, setObjectives, updateChemistry, updateMorale } from './club';
import { autoArenas, creditGate, winPct } from './finance';
import { memoOf } from './memory';
import { saveRecap } from './recap';
import { afterRivalGame, coolRivalries, crowdOf, seriesHeat } from './rivalry';
import { pressAfterDay } from './press';
import { unitBonusOf } from './scouting';
import { welcomeHome } from './legends';
import { investorsDay, investorsSummer } from './investors';
import { anniversary, clubRecordNews, crowdBoost, devFactor, evolveWorld, inductRetired, injuryFactor, injuryLength, recoveryBase, staffOf, updateFans } from './organization';
import { type RosterPack, addLigaU, addRealYouth, applyPackAbroad, insertRealRoster } from './realpack';
import { talentClass } from './talent';
import { rankTop } from './worldscale';
import { myPatch, patchFull } from './mypatch';
import { NBA, NCAA, collegeExit, gleagueRefill, leaguesRefill, progressFast, scheduleFast } from './leagues';
import { addFreeAgents, addNews, assignClauses, ensureEconomy, ensureFreeAgentPool, expireTemporary, offseason, rookieContract, settleWages, closeSeasonDeals } from './market';
import { INTENSITY, aiFillNeeds, aiSignFreeAgent, isSpanishClub, positionNeeds, afterDay, fixRosterCupos, getTraining, scheduleEurope, setupWorld, trainingBonus, youthOffseason } from './world';
import { Rng, mixSeed } from './rng';
import { type Db, ENGINE_VERSION, GAME_TABLES, analyzeDb, myBoost, myId, bumpRevision, getSetting, setSetting, transaction, type RatingKind, logRating } from './schema';
import { dateOfDay, euroV3, nextKoDay, seasonCalendar } from './calendar';
import { newUniverseEuroFormat } from './europe';
import { revertAdviceOnce } from './scouting';
import { assignLongevity } from './longevity';
import { fibaWindow } from './passports';
import { coachBoost, coachSummer, ensureCoaches } from './coaches';
import { NO_TEAM_GAIN, SUMMER_SHARE, effectiveIntensities, weeklyTraining } from './training';

export const FIRST_SEASON = 2026;
export const COMP = { ACB: 1, FEB: 2 } as const;
export const REGULAR_DAYS = 34;
export type Phase = 'eleccion' | 'regular' | 'playoffs' | 'fin';

export interface UniverseInfo {
  id: string;
  name: string;
  seed: number;
  created_at: string;
  game_season: number;
  game_day: number;
  phase: Phase;
  user_club_id: number | null;
  engine_version: string;
}

export function getUniverse(db: Db): UniverseInfo | null {
  return db.rows<UniverseInfo>('SELECT * FROM universe LIMIT 1')[0] ?? null;
}

const BOX_COLS = BOX_FIELDS.join(', ');

export function insertPlayer(db: Db, p: NewPlayer, clubId: number | null, number: number | null, season: number): number {
  db.exec(
    `INSERT INTO player (name, nationality, birth_year, height_cm, weight_kg, wingspan_cm, hand, pos1, pos2, club_id, number, potential, potential_est, origin)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?, 'generado')`,
    [p.name, p.nationality, p.birthYear, p.heightCm, p.weightKg, p.wingspanCm, p.hand, p.pos1, p.pos2, clubId, number, p.potential, p.potentialEst],
  );
  const id = Number(db.rows<{ id: number }>('SELECT last_insert_rowid() AS id')[0]!.id);
  saveAttrs(db, id, season, p.attrs, p.ovr);
  return id;
}

function saveAttrs(db: Db, playerId: number, season: number, a: Attrs, ovr: number) {
  db.exec(
    `INSERT OR REPLACE INTO player_attributes (player_id, season, ovr, ${ATTR_KEYS.join(', ')}) VALUES (?,?,?,${ATTR_KEYS.map(() => '?').join(',')})`,
    [playerId, season, ovr, ...ATTR_KEYS.map((k) => a[k])],
  );
}

/** Completa una plantilla real corta con jóvenes inventados (marcados como generados). */
export function topUpRoster(db: Db, rng: Rng, clubId: number, n: number, quality: number, country: string, season: number, used: Set<string>) {
  const nums = new Set(db.rows<{ n: number | null }>('SELECT number AS n FROM player WHERE club_id = ?', [clubId]).map((r) => r.n).filter((x): x is number => x !== null));
  const have = db.rows<{ pos1: Pos }>('SELECT pos1 FROM player WHERE club_id = ?', [clubId]).map((r) => r.pos1);
  for (let k = 0; k < n; k++) {
    // El puesto que menos jugadores tiene.
    const pos = (['PG', 'SG', 'SF', 'PF', 'C'] as Pos[]).sort((a, b) => have.filter((x) => x === a).length - have.filter((x) => x === b).length)[0]!;
    have.push(pos);
    const nat = rng.chance(0.75) ? country : 'US';
    const p = generatePlayer(rng, { pos, quality: quality + rng.int(-3, 3), age: rng.int(19, 23), season, nationality: nat, name: makeName(rng, nat, used) });
    insertPlayer(db, p, clubId, freeNumber(rng, nums), season);
  }
}

export function freeNumber(rng: Rng, used: Set<number>): number {
  for (let i = 0; i < 50; i++) {
    const n = rng.chance(0.6) ? rng.int(0, 25) : rng.int(0, 99);
    if (!used.has(n)) {
      used.add(n);
      return n;
    }
  }
  return 99;
}

/** Calendario a doble vuelta por el método del círculo. Devuelve [jornada, local, visitante]. */
export function roundRobin(clubIds: number[], rng: Rng): [number, number, number][] {
  const ids = rng.shuffle([...clubIds]);
  if (ids.length % 2) ids.push(-1);
  const n = ids.length;
  const out: [number, number, number][] = [];
  const arr = [...ids];
  for (let r = 0; r < n - 1; r++) {
    for (let i = 0; i < n / 2; i++) {
      const a = arr[i]!;
      const b = arr[n - 1 - i]!;
      if (a < 0 || b < 0) continue;
      const flip = (r + i) % 2 === 0;
      out.push([r + 1, flip ? a : b, flip ? b : a]);
    }
    arr.splice(1, 0, arr.pop()!);
  }
  const first = out.length;
  for (let k = 0; k < first; k++) {
    const [d, h, a] = out[k]!;
    out.push([d + n - 1, a, h]);
  }
  return out;
}

export function scheduleSeason(db: Db, season: number, seed: number) {
  newUniverseEuroFormat(db, season);
  const rng = new Rng(mixSeed(seed, season));
  for (const comp of [COMP.ACB, COMP.FEB]) {
    const clubs = db.rows<{ id: number }>('SELECT id FROM club WHERE competition_id = ? ORDER BY id', [comp]).map((c) => c.id);
    const cal = seasonCalendar(season);
    for (const [round, h, a] of roundRobin(clubs, rng)) {
      db.exec("INSERT INTO game (season, competition_id, stage, day, round, home_id, away_id, seed, status) VALUES (?,?, 'regular', ?,?,?,?,?, 'pendiente')", [
        season, comp, cal.league[round], round, h, a, rng.int(1, 2 ** 31 - 1),
      ]);
    }
  }
  db.exec("INSERT OR REPLACE INTO season (year, status) VALUES (?, 'en curso')", [season]);
  setSetting(db, 'calendar', '2');
}

/** Crea un universo generado: Liga ACB y Primera FEB con 18 clubes ficticios cada una. */
export function createUniverse(db: Db, opts: { name: string; seed: number; id: string; pack?: RosterPack | null }): UniverseInfo {
  const rng = new Rng(opts.seed);
  const season = FIRST_SEASON;
  transaction(db, () => {
    for (const t of GAME_TABLES) db.exec(`DELETE FROM ${t}`);
    db.exec("DELETE FROM settings WHERE key <> 'lastExport'");
    db.exec("INSERT INTO universe VALUES (?,?,?,?,?,0,'eleccion',NULL,?)", [opts.id, opts.name, opts.seed, new Date().toISOString(), season, ENGINE_VERSION]);
    db.exec("INSERT INTO competition VALUES (1, 'Liga ACB', 'ACB', 'liga', 'ES', 1), (2, 'Primera FEB', 'FEB', 'liga', 'ES', 2)");
    const used = new Set<string>();
    REAL_CLUBS.forEach((c, i) => {
      const strength = c.strength * 0.8 + (rng.next() + rng.next() - 1) * 2.5;
      const id = i + 1;
      db.exec('INSERT INTO club (id, name, short, city, country, reputation, budget, competition_id, cash) VALUES (?,?,?,?,?,?,?,?,?)', [
        id, c.name, c.short, c.city, 'ES', Math.round(50 + c.strength * 5 + (c.tier === 1 ? 20 : 0)), 0, c.tier, 0,
      ]);
      // Plantilla real (si hay paquete y trae este club) o inventada.
      const real = opts.pack?.clubs[c.short];
      if (real && real.length >= 8) {
        insertRealRoster(db, rng, id, real, season, used, opts.pack!.sources?.[c.short] ?? opts.pack!.source);
        if (real.length < 12) topUpRoster(db, rng, id, 12 - real.length, c.tier === 1 ? 56 : 47, 'ES', season, used);
        return;
      }
      const nums = new Set<number>();
      const roster = generateRoster(rng, { tier: c.tier, season, strength, used });
      fixRosterCupos(rng, roster, used);
      for (const p of roster) insertPlayer(db, p, id, freeNumber(rng, nums), season);
    });
    scheduleSeason(db, season, opts.seed);
    setupWorld(db);
    // v0.11: plantillas reales también fuera de España (Europa y NBA) si el paquete las trae.
    if (opts.pack) {
      const r2 = new Rng(mixSeed(opts.seed, 3131));
      applyPackAbroad(db, r2, opts.pack, season, used, (clubId, n) => {
        const c = db.rows<{ country: string; nba: number }>('SELECT country, competition_id = ? AS nba FROM club WHERE id = ?', [NBA, clubId])[0]!;
        topUpRoster(db, r2, clubId, n, c.nba ? 64 : 58, c.country, season, used);
      });
    }
    scheduleEurope(db, season, opts.seed);
    assignLongevity(db, season);
    assignTraits(db);
    if (opts.pack) { addRealYouth(db); addLigaU(db); }
    ensureEconomy(db);
    ensureFreeAgentPool(db);
    seasonSetup(db, season, null, new Rng(mixSeed(opts.seed, 4711)));
    db.exec("INSERT INTO settings(key, value) VALUES ('revision', '0') ON CONFLICT(key) DO UPDATE SET value = '0'");
    markNewScale(db);
    setSetting(db, 'econ', '2');
    setSetting(db, 'youth', '2');
  });
  return getUniverse(db)!;
}

/** Quinteto y roles del club del usuario. starters: un jugador por hueco (PG..C) o null = automático. */
export type PosMinutes = Partial<Record<Pos, number>>;
export function setLineup(db: Db, clubId: number, starters: (number | null)[], roles: Record<number, Role>, shoot: Record<number, Level> = {}, tactics?: Tactics, minutes: Record<number, number | null> = {}, posMinutes: Record<number, PosMinutes | null> = {}) {
  const ids = starters.filter((x): x is number => x !== null);
  if (new Set(ids).size !== ids.length) throw new Error('Un jugador no puede ocupar dos huecos del quinteto.');
  transaction(db, () => {
    db.exec('DELETE FROM lineup WHERE club_id = ?', [clubId]);
    const roster = db.rows<{ id: number }>('SELECT id FROM player WHERE club_id = ? AND retired = 0', [clubId]).map((r) => r.id);
    for (const pid of roster) {
      const slot = starters.indexOf(pid);
      const role = roles[pid] ?? 'rot';
      const sh = shoot[pid] ?? 'normal';
      const pm = posMinutes[pid] ?? null;
      const pmClean = pm ? Object.fromEntries(Object.entries(pm).filter(([, v]) => Number(v) > 0)) : null;
      const min = pm ? Object.values(pm).reduce((a, v) => a + (Number(v) || 0), 0) : (minutes[pid] ?? null);
      if (slot >= 0 || role !== 'rot' || sh !== 'normal' || min !== null) {
        db.exec('INSERT INTO lineup (club_id, player_id, slot, role, shoot, minutes, pos_minutes) VALUES (?,?,?,?,?,?,?)', [clubId, pid, slot >= 0 ? slot : null, role, sh, min, pmClean ? JSON.stringify(pmClean) : null]);
      }
    }
    if (tactics) db.exec('INSERT OR REPLACE INTO tactics (club_id, data) VALUES (?,?)', [clubId, JSON.stringify(tactics)]);
    bumpRevision(db);
  });
}

export function chooseClub(db: Db, clubId: number) {
  transaction(db, () => {
    db.exec("UPDATE universe SET user_club_id = ?, phase = CASE WHEN phase = 'eleccion' THEN 'regular' ELSE phase END", [clubId]);
    bumpRevision(db);
  });
}

/** Objetivos, tácticas de la IA y química: al crear un universo y en partidas de versiones anteriores. */
export function seasonSetup(db: Db, season: number, userClub: number | null, rng: Rng) {
  setObjectives(db, season);
  refreshAiTactics(db, season, userClub, rng);
  updateChemistry(db, season);
}

/** La IA revisa su sistema de juego según su plantilla (al empezar la temporada y cada pocas semanas). */
export function refreshAiTactics(db: Db, season: number, userClub: number | null, rng: Rng) {
  for (const c of db.rows<{ id: number }>('SELECT id FROM club WHERE id IS NOT ?', [userClub])) {
    const t = loadTeam(db, c.id, season);
    if (!t.players.length) continue;
    db.exec('INSERT OR REPLACE INTO tactics (club_id, data) VALUES (?,?)', [c.id, JSON.stringify(aiTactics(t.players, rng, db.rows<{ off: OffSystem | null; def: DefSystem | null }>("SELECT off_sys AS off, def_sys AS def FROM coach WHERE club_id = ? AND role = 'jefe'", [c.id])[0]))]);
  }
}

/**
 * Jugadores convocables de un club para un partido. En las competiciones españolas (ACB, FEB y Copa) un club
 * español solo puede convocar a 2 extracomunitarios: entran los que el entrenador no ha dejado fuera, primero
 * los titulares elegidos y después por media. En Europa no hay límite.
 */
export function convocados(db: Db, clubId: number, season: number, comp: number | null): Record<string, number | string | null>[] {
  let rows = db.rows<Record<string, number | string | null>>(
    `SELECT p.id, p.pos1, p.pos2, p.height_cm, p.wingspan_cm, p.morale, p.fatigue, p.form, p.nationality, p.wants_out, p.traits, a.* FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ?
     WHERE p.club_id = ? AND p.retired = 0 AND p.injury_games = 0 ORDER BY a.ovr DESC LIMIT 18`,
    [season, clubId],
  );
  const lu = new Map(db.rows<{ player_id: number; slot: number | null; role: string }>('SELECT player_id, slot, role FROM lineup WHERE club_id = ?', [clubId]).map((l) => [l.player_id, l]));
  const pri = (r: Record<string, number | string | null>) => {
    const l = lu.get(Number(r.id));
    return (l?.role === 'fuera' ? 0 : 100) + (l?.slot !== null && l?.slot !== undefined ? 50 : 0) + Number(r.ovr) / 10;
  };
  if (comp !== null && comp <= 3 && isSpanishClub(db, clubId)) {
    const ext = rows.filter((r) => cupoOf(String(r.nationality)) === 'EXT');
    const keep = new Set(ext.sort((a, b) => pri(b) - pri(a)).slice(0, CUPO_RULES.maxExt).map((r) => Number(r.id)));
    rows = rows.filter((r) => cupoOf(String(r.nationality)) !== 'EXT' || keep.has(Number(r.id)));
  }
  // v0.13: como en la ACB y la FIBA, 12 convocados: primero los titulares elegidos, luego por media; los que
  // dejas «fuera» solo si faltan jugadores.
  return [...rows].sort((a, b) => pri(b) - pri(a)).slice(0, MAX_CONVOCADOS);
}
export const MAX_CONVOCADOS = 12;

/** v0.20: los dos equipos de un partido, con el plan de partido de la IA según el rival (no en tu club). */
export function matchTeams(db: Db, g: { id?: number; home_id: number; away_id: number; competition_id: number; stage?: string; series_id?: number | null }, season: number, userClub: number | null): [EngineTeam, EngineTeam] {
  // v0.43: el público de ese partido empuja al de casa y cada entrenador llega con lo que recuerda del otro.
  const crowd = crowdOf(db, season, g, winPct(db, g.home_id, season)).push;
  const h = { ...withInjuryRisk(db, g.home_id, loadTeam(db, g.home_id, season, g.competition_id)), crowd, memo: memoOf(db, g.home_id, g.away_id, season, g.series_id ?? null) };
  const a = { ...withInjuryRisk(db, g.away_id, loadTeam(db, g.away_id, season, g.competition_id)), memo: memoOf(db, g.away_id, g.home_id, season, g.series_id ?? null) };
  // v0.27: partidos importantes (playoffs, eliminatorias, Copa): los mejores juegan más.
  const st = (g as { stage?: string }).stage;
  const big = st !== undefined && st !== 'regular' && st !== 'grupos';
  // v0.36: el tuyo también, si has elegido la defensa «Según el rival».
  const plan = (t: EngineTeam, o: EngineTeam) => (t.clubId === userClub && !t.tactics?.defAuto && !t.tactics?.atkAuto ? t : aiGamePlan(t, o));
  return [{ ...plan(h, a), big }, { ...plan(a, h), big }];
}
/**
 * v0.24: riesgo de lesión de cada uno en 30 minutos de juego (el mismo que antes se tiraba después del partido):
 * 1,5 % × intensidad con la que entrena × fisioterapeuta × (1,25 − resistencia/200) × (1 + 1,2 × cansancio).
 * Ahora la lesión ocurre durante el partido: el jugador se retira y no vuelve.
 */
function withInjuryRisk(db: Db, clubId: number, t: EngineTeam): EngineTeam {
  const inten = INTENSITY[getTraining(db, clubId).intensity];
  const effI = effectiveIntensities(db, clubId);
  const k = injuryFactor(staffOf(db, clubId));
  const my = myBoost(db);
  return { ...t, players: t.players.map((p) => ({ ...p, injRisk: (my && my.id === p.id ? my.inj : 1) * 0.015 * (effI[p.id] ? INTENSITY[effI[p.id]!].injury : inten.injury) * k * (1.25 - p.attrs.sta / 200) * (1 + 1.2 * (p.fatigue ?? 0)) })) };
}
export function loadTeam(db: Db, clubId: number, season: number, comp: number | null = null): EngineTeam {
  const rows = convocados(db, clubId, season, comp);
  const lu = db.rows<{ player_id: number; slot: number | null; role: Role; shoot: Level; minutes: number | null; pos_minutes: string | null }>('SELECT player_id, slot, role, shoot, minutes, pos_minutes FROM lineup WHERE club_id = ?', [clubId]);
  const isUser = db.rows<{ u: number | null }>('SELECT user_club_id AS u FROM universe')[0]?.u === clubId;
  const chemistry = db.rows<{ c: number }>('SELECT chemistry AS c FROM club WHERE id = ?', [clubId])[0]?.c ?? 50;
  const tac = db.rows<{ data: string }>('SELECT data FROM tactics WHERE club_id = ?', [clubId])[0];
  const ids = new Set(rows.map((r) => Number(r.id)));
  const mine = lu.filter((l) => ids.has(l.player_id));
  const starters: (number | null)[] = [null, null, null, null, null];
  for (const l of mine) if (l.slot !== null && l.slot >= 0 && l.slot < 5) starters[l.slot] = l.player_id;
  // Tendencias ajustadas por el entrenador.
  const tend = new Map<number, Partial<Record<TendKey, number>>>();
  for (const t of db.rows<{ player_id: number; key: TendKey; value: number }>(
    'SELECT t.player_id, t.key, t.value FROM player_tendency t JOIN player p ON p.id = t.player_id WHERE p.club_id = ?',
    [clubId],
  )) (tend.get(t.player_id) ?? tend.set(t.player_id, {}).get(t.player_id)!)[t.key] = t.value;
  // v0.15: acciones de ataque elegidas por el entrenador (las que faltan, automáticas).
  const acts = new Map<number, (ActionKey | null)[]>();
  for (const a of db.rows<{ player_id: number; a1: ActionKey | null; a2: ActionKey | null; a3: ActionKey | null }>(
    'SELECT x.player_id, x.a1, x.a2, x.a3 FROM player_actions x JOIN player p ON p.id = x.player_id WHERE p.club_id = ?',
    [clubId],
  )) acts.set(a.player_id, [a.a1, a.a2, a.a3]);
  const impact = impactOf(db, clubId, season);
  const unit = isUser ? unitBonusOf(db, clubId, season) : new Map<number, number>();
  const my = myBoost(db);
  return {
    clubId,
    // El club del usuario siempre lleva «lineup» (aunque sea todo automático): así el motor sabe que no es la IA.
    lineup: mine.length || isUser
      ? {
          starters,
          roles: Object.fromEntries(mine.map((l) => [l.player_id, l.role])),
          shoot: Object.fromEntries(mine.map((l) => [l.player_id, l.shoot])),
          minutes: Object.fromEntries(mine.filter((l) => l.minutes !== null).map((l) => [l.player_id, l.minutes!])),
          posMinutes: Object.fromEntries(mine.filter((l) => l.pos_minutes).map((l) => [l.player_id, JSON.parse(l.pos_minutes!) as PosMinutes])),
        }
      : undefined,
    chemistry,
    coach: coachBoost(db, clubId),
    crowd: crowdBoost(db.rows<{ fans: number }>('SELECT fans FROM club WHERE id = ?', [clubId])[0]?.fans ?? 50),
    tactics: tac ? (JSON.parse(tac.data) as Tactics) : undefined,
    players: rows.map((r) => ({
      id: Number(r.id),
      pos1: r.pos1 as Pos,
      pos2: (r.pos2 as Pos | null) ?? null,
      height_cm: Number(r.height_cm),
      wingspan_cm: r.wingspan_cm ? Number(r.wingspan_cm) : undefined,
      morale: Number(r.morale),
      // Quien ha pedido salir rinde algo menos (−3 en todo).
      attrs: Object.fromEntries(ATTR_KEYS.map((k) => [k, Number(r[k]) - (Number(r.wants_out ?? 0) ? 3 : 0)])) as Attrs,
      tend: tend.get(Number(r.id)),
      fatigue: Number(r.fatigue ?? 0),
      form: Number(r.form ?? 0),
      impact: (impact.get(Number(r.id)) ?? 0) + (my && my.id === Number(r.id) ? my.imp : 0),
      actions: acts.get(Number(r.id)),
      unit: unit.get(Number(r.id)) ?? 0,
      clutchTrait: clutchOf(r.traits as string | null),
    })),
  };
}

/**
 * v0.14: impacto de cada jugador esta temporada con su club: su ±/40 menos el del equipo (lo que mejora o empeora
 * al equipo cuando está en pista), suavizado con 300 minutos «neutros» para que pocos minutos no cuenten mucho.
 */
export function impactOf(db: Db, clubId: number, season: number): Map<number, number> {
  const rows = db.rows<{ player_id: number; sec: number; pm: number }>(
    "SELECT player_id, SUM(sec) AS sec, SUM(pm) AS pm FROM player_season_stats WHERE season = ? AND club_id = ? AND source = 'sim' GROUP BY player_id",
    [season, clubId],
  );
  const out = new Map<number, number>();
  const S = rows.reduce((a, r) => a + Number(r.sec), 0);
  if (S <= 0) return out;
  const team = (rows.reduce((a, r) => a + Number(r.pm), 0) * 2400) / S;
  for (const r of rows) {
    const sec = Number(r.sec);
    if (sec <= 0) continue;
    out.set(r.player_id, Math.round(((Number(r.pm) * 2400) / sec - team) * (sec / (sec + 18_000)) * 10) / 10);
  }
  return out;
}

export interface DayReport {
  season: number;
  day: number;
  stage: string;
  games: number;
  userGame: { id: number; home: string; away: string; homePts: number; awayPts: number; comp: number } | null;
  userGames?: { id: number; home: string; away: string; homePts: number; awayPts: number; comp: number }[];
  events: string[];
  seasonOver: boolean;
}

/**
 * Partido en directo: el próximo partido del usuario si se juega en la siguiente jornada.
 * Devuelve las mismas plantillas y semilla que usará advanceDay, así el resultado coincide.
 */
export function prepareLive(db: Db, gameId?: number) {
  const u = getUniverse(db);
  if (!u || !u.user_club_id || (u.phase !== 'regular' && u.phase !== 'playoffs')) return null;
  const next = db.rows<{ d: number | null }>("SELECT MIN(day) AS d FROM game WHERE season = ? AND status = 'pendiente'", [u.game_season])[0]?.d ?? null;
  if (next === null) return null;
  const options = db.rows<{ id: number; seed: number; home_id: number; away_id: number; stage: string; day: number; competition_id: number; series_id: number | null }>(
    "SELECT id, seed, home_id, away_id, stage, day, competition_id, series_id FROM game WHERE season = ? AND day = ? AND status = 'pendiente' AND (home_id = ? OR away_id = ?) ORDER BY competition_id",
    [u.game_season, next, u.user_club_id, u.user_club_id],
  );
  const g = options.find((x) => x.id === gameId) ?? options[0];
  if (!g) return null;
  const [home, away] = matchTeams(db, g, u.game_season, u.user_club_id);
  const ids = [...home.players, ...away.players].map((p) => p.id);
  const people = db.rows<{ id: number; name: string; number: number | null; pos1: string; ovr: number; nationality: string; birth_year: number; origin: string }>(
    `SELECT p.id, p.name, p.number, p.pos1, a.ovr, p.nationality, p.birth_year, p.origin FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ? WHERE p.id IN (${ids.join(',') || 0})`,
    [u.game_season],
  );
  const clubs = db.rows<{ id: number; name: string; short: string; colors: string | null }>('SELECT id, name, short, colors FROM club WHERE id IN (?, ?)', [g.home_id, g.away_id]);
  return { options: options.map((o) => o.id), game: g, seed: mixSeed(u.seed, g.seed), home, away, userSide: (g.home_id === u.user_club_id ? 0 : 1) as 0 | 1, people, clubs };
}

/** Simula la siguiente jornada con partidos pendientes (creando playoffs cuando toca). */
export function advanceDay(db: Db, opts: { interventions?: Intervention[]; liveGameId?: number; liveTeams?: { home: EngineTeam; away: EngineTeam; seed: number } } = {}): DayReport {
  const u = getUniverse(db);
  if (!u) throw new Error('No hay partida.');
  if (u.phase === 'eleccion') throw new Error('Primero elige tu club.');
  if (u.phase === 'fin') throw new Error('La temporada ha terminado. Empieza la siguiente desde Inicio.');
  const season = u.game_season;
  const events: string[] = [];

  return transaction(db, () => {
    let next = db.rows<{ d: number | null }>("SELECT MIN(day) AS d FROM game WHERE season = ? AND status = 'pendiente'", [season])[0]?.d ?? null;
    if (next === null && u.phase === 'regular') {
      events.push(...closeRegularSeason(db, season));
      db.exec("UPDATE universe SET phase = 'playoffs'");
      next = db.rows<{ d: number | null }>("SELECT MIN(day) AS d FROM game WHERE season = ? AND status = 'pendiente'", [season])[0]?.d ?? null;
    }
    if (next === null) throw new Error('No quedan partidos pendientes.');
    settleWages(db);
    // v0.24: el día avanza antes de jugar: así todo lo que pasa hoy (lesiones, fichajes, avisos) queda con la fecha
    // de hoy, y no con la del partido anterior (salía en la bandeja como si hubiera pasado antes del partido).
    db.exec('UPDATE universe SET game_day = ?', [next]);
    // Recuperación del cansancio por los días de calendario que pasan.
    const prevDate = u.game_day ? dateOfDay(season, u.game_day) : null;
    const nextDate = dateOfDay(season, next);
    if (prevDate && nextDate) {
      const days = Math.round((Date.parse(nextDate) - Date.parse(prevDate)) / 86_400_000);
      recoverFatigue(db, days);
      // Preparador físico: los clubes con uno mejor (o peor) que el normal se recuperan algo más (o menos).
      if (days > 0) {
        for (const c of db.rows<{ id: number }>('SELECT id FROM club WHERE competition_id IS NULL OR competition_id <= 2')) {
          const k = recoveryBase(staffOf(db, c.id)) / 0.72;
          if (Math.abs(k - 1) > 0.001) db.exec('UPDATE player SET fatigue = MIN(1, fatigue * ?) WHERE club_id = ? AND fatigue > 0.005', [Math.pow(k, days), c.id]);
        }
      }
    }

    const games = db.rows<{ id: number; competition_id: number; stage: string; home_id: number; away_id: number; seed: number; series_id: number | null }>(
      "SELECT id, competition_id, stage, home_id, away_id, seed, series_id FROM game WHERE season = ? AND day = ? AND status = 'pendiente' ORDER BY id",
      [season, next],
    );
    let userGame: DayReport['userGame'] = null;
    const userGames: NonNullable<DayReport['userGame']>[] = [];
    const names = new Map(db.rows<{ id: number; name: string }>('SELECT id, name FROM club').map((c) => [c.id, c.name]));
    const stagesPlayed = new Set<string>();
    const compsPlayed = new Set<number>();
    // Las órdenes en directo solo valen para el partido que se jugó en directo.
    // v0.34: en «Mi jugador», los partidos de su club guardan el relato aunque los lleve la IA.
    const myClub = u.user_club_id === null && myId(db) > 0 ? db.rows<{ c: number | null }>('SELECT club_id AS c FROM player WHERE id = ?', [myId(db)])[0]?.c ?? null : null;
    const liveId = opts.liveGameId ?? games.find((g) => g.home_id === u.user_club_id || g.away_id === u.user_club_id)?.id;
    for (const g of games) {
      const isUser = g.home_id === u.user_club_id || g.away_id === u.user_club_id;
      // v0.13: el partido jugado en directo se guarda con los mismos equipos y la misma semilla que viste
      // (antes se volvían a cargar después de la recuperación del cansancio y el resultado podía cambiar).
      const lt = opts.liveTeams && g.id === opts.liveGameId ? opts.liveTeams : null;
      const r = lt
        ? simulateGame(lt.home, lt.away, lt.seed, { pbp: true, interventions: opts.interventions })
        : simulateGame(...matchTeams(db, g, season, u.user_club_id), mixSeed(u.seed, g.seed), { pbp: isUser || (myClub !== null && (g.home_id === myClub || g.away_id === myClub)), interventions: isUser && g.id === liveId ? opts.interventions : undefined });
      // v0.35 «Mi jugador»: lo que cambiaron las jugadas que jugaste tú.
      if (myClub !== null && (g.home_id === myClub || g.away_id === myClub)) { const mp = myPatch(db, g.id); if (mp) patchFull(r, mp, g.home_id === mp.club ? 0 : 1); }
      const people = crowdOf(db, season, g, winPct(db, g.home_id, season)).people;
      saveGame(db, g, season, r);
      db.exec('UPDATE game SET crowd = ? WHERE id = ?', [people, g.id]);
      afterGame(db, g, r, u.user_club_id, mixSeed(u.seed, g.seed + 17));
      // v0.24: tus lesionados del partido, en el resumen del día.
      if (isUser && r.injuries.length) {
        for (const x of db.rows<{ name: string; injury: string; injury_games: number }>(`SELECT name, injury, injury_games FROM player WHERE club_id = ? AND id IN (${r.injuries.join(',')})`, [u.user_club_id]))
          events.push(`${x.name} se lesionó durante el partido (${(x.injury ?? 'lesión').toLowerCase()}): baja de ${x.injury_games} ${x.injury_games === 1 ? 'partido' : 'partidos'}.`);
      }
      addFatigue(db, r.box);
      stagesPlayed.add(g.stage);
      compsPlayed.add(g.competition_id);
      const derby = afterRivalGame(db, g, r.score, Math.max(0, r.ot ?? 0), u.user_club_id);
      if (derby) events.push(derby);
      if (isUser && u.user_club_id) events.push(...clubRecordNews(db, g.id, u.user_club_id));
      if (isUser) {
        userGame = { id: g.id, home: names.get(g.home_id)!, away: names.get(g.away_id)!, homePts: r.score[0], awayPts: r.score[1], comp: g.competition_id };
        userGames.push(userGame);
      }
      if (g.series_id) updateSeries(db, g.series_id, r.score[0] > r.score[1] ? g.home_id : g.away_id);
    }
    const stage = games.find((g) => g.competition_id <= 2)?.stage ?? games[0]?.stage ?? 'regular';
    let seasonOver = false;
    events.push(...afterDay(db, season, next, u.seed, stagesPlayed, compsPlayed));
    pressAfterDay(db, season, next, userGames.map((x) => x.id), u.user_club_id);
    anniversary(db, season, next, u.user_club_id);
    events.push(...investorsDay(db, u.user_club_id, userGames.map((x) => (x.homePts > x.awayPts) === (names.get(u.user_club_id!) === x.home))));
    // Ligas extranjeras, NBA y NCAA: lo que toque hasta la fecha de hoy.
    if (nextDate) events.push(...progressFast(db, season, nextDate).slice(0, 4));
    // v0.27: copas de las otras ligas, Copa de la NBA y Supercopa.
    if (nextDate) events.push(...progressCups(db, season, nextDate));
    // v0.16: «Jugar para» solo para el próximo partido: después se quita.
    if (userGames.length && u.user_club_id) {
      const tr = db.rows<{ data: string }>('SELECT data FROM tactics WHERE club_id = ?', [u.user_club_id])[0];
      const tt = tr ? (JSON.parse(tr.data) as Tactics) : null;
      if (tt?.focusOnce) db.exec('UPDATE tactics SET data = ? WHERE club_id = ?', [JSON.stringify({ ...tt, focus: null, focus2: null, focusOnce: false }), u.user_club_id]);
      revertAdviceOnce(db, u.user_club_id);
      // v0.20: con los partidos se va conociendo el carácter de los tuyos.
      const played = db.rows<{ player_id: number }>(`SELECT player_id FROM game_player_box WHERE game_id IN (${userGames.map((x) => x.id).join(',')}) AND club_id = ? AND sec > 0`, [u.user_club_id]).map((x) => x.player_id);
      revealAfterGame(db, u.user_club_id, played, mixSeed(u.seed, season * 1000 + next));
    }
    // v0.19: parón de selecciones (ventana FIBA): convocatorias, pasaportes.
    // (los días sin partidos se saltan, así que se mira si entre el día anterior y hoy había un parón)
    for (const sl of seasonCalendar(season).slots) if (sl.kind === 'fiba' && sl.day > u.game_day && sl.day <= next) events.push(...fibaWindow(db, season, `fiba${sl.round}`, u.seed, u.user_club_id));
    // v0.19: entrenamiento de la semana (cada lunes).
    if (u.phase === 'regular' || u.phase === 'playoffs') weeklyTraining(db, season, next, u.seed);
    // v0.27: jugador del mes al cambiar de mes.
    {
      const prevM = (dateOfDay(season, u.game_day) ?? '').slice(0, 7);
      const curM = (nextDate ?? '').slice(0, 7);
      if (prevM && curM && prevM !== curM) events.push(...monthlyAwards(db, season, prevM, u.user_club_id));
    }
    // v0.17: vuelve a casa (leyendas y exjugadores que llegan a su club).
    events.push(...welcomeHome(db, u.user_club_id));
    // v0.16: terminan los contratos temporales.
    if (nextDate) events.push(...expireTemporary(db, nextDate, u.user_club_id));
    // v0.16: en febrero se anuncian las retiradas de final de temporada.
    if (nextDate && nextDate >= `${season + 1}-02-01`) events.push(...announceRetirements(db, season, u.seed, u.user_club_id));
    if (stagesPlayed.has('playoffs')) {
      const res = scheduleKnockout(db, season, COMP.ACB, nextKoDay(season, COMP.ACB, next), u.seed, next);
      events.push(...res.events);
      if (res.finished) {
        // Lo que quede de las ligas rápidas se juega antes de cerrar la temporada.
        events.push(...progressFast(db, season, '9999-12-31'));
        events.push(...progressCups(db, season, '9999-12-31'));
        db.exec("UPDATE universe SET phase = 'fin'");
        // Verano: tres meses sin partidos curan casi todas las lesiones (cada mes ≈ 13 partidos).
        const healed = db.rows<{ id: number; name: string }>('SELECT id, name FROM player WHERE club_id = ? AND injury_games > 0 AND injury_games <= 40', [u.user_club_id]);
        db.exec('UPDATE player SET injury_games = MAX(0, injury_games - 40)');
        db.exec('UPDATE player SET injury = NULL WHERE injury_games = 0');
        if (healed.length) events.push(`El verano cura las lesiones de ${healed.map((h) => h.name).join(', ')}.`);
        db.exec("UPDATE season SET status = 'cerrada' WHERE year = ?", [season]);
        events.push(...computeAwards(db, season));
        events.push(...evaluateObjectives(db, season, u.user_club_id));
        events.push(...closeSeasonDeals(db, season, u.user_club_id));
        saveRecap(db, season, u.user_club_id);
        events.push(...autoArenas(db, season, u.user_club_id));
        if (u.user_club_id) {
          const exp = db.rows<{ name: string }>('SELECT p.name FROM contract c JOIN player p ON p.id = c.player_id WHERE c.club_id = ? AND c.until <= ?', [u.user_club_id, season]).map((x) => x.name);
          if (exp.length) addNews(db, 'contrato', `Terminan contrato: ${exp.join(', ')}. Renueva en Equipo › Finanzas a quien quieras conservar antes de empezar la temporada.`, u.user_club_id, null, { type: 'finanzas' });
        }
        seasonOver = true;
      }
    }
    db.exec('UPDATE universe SET game_day = ?', [next]);
    bumpRevision(db);
    return { season, day: next, stage, games: games.length, userGame, userGames, events, seasonOver };
  });
}

/**
 * v0.16: retiradas anunciadas. En febrero (o al acabar la temporada, si aún no se había hecho) se decide quién se
 * retira al final: con 38 años o más, todos; de 34 a 37, del 25 % al 70 %; con 31 o más y nivel bajo, un 30 %. Se
 * avisa de los tuyos en la bandeja y del resto en las noticias, para poder buscar recambio a tiempo.
 */
/**
 * Probabilidad de retirarse al acabar la temporada. v0.19: con la edad «efectiva» (edad − longevidad) y la mitad si
 * sigue siendo bueno (66 o más de media); a los 46 se retira cualquiera.
 */
export const retireChance = (age: number, ovr: number, longevity = 0) => {
  const a = age - Math.max(0, longevity);
  if (age >= 43) return 1; // v0.34: antes 46 (había quien jugaba con 45)
  const p = a >= 38 ? 1 : a >= 34 ? 0.25 + (a - 34) * 0.15 : a >= 31 && ovr < TIER_QUALITY[2]! - 8 ? 0.3 : 0;
  return ovr >= 66 && a < 40 ? p * 0.5 : p;
};
export function announceRetirements(db: Db, season: number, seed: number, userClub: number | null): string[] {
  if (db.rows("SELECT 1 FROM player WHERE retiring = ? LIMIT 1", [season]).length || getSetting(db, 'retire.announced') === String(season)) return [];
  setSetting(db, 'retire.announced', String(season));
  const rng = new Rng(mixSeed(seed, season * 7919 + 3));
  const rows = db.rows<{ id: number; name: string; birth_year: number; club_id: number | null; ovr: number; comp: number | null; longevity: number }>(
    `SELECT p.id, p.name, p.birth_year, p.club_id, a.ovr, c.competition_id AS comp, p.longevity FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ?
     LEFT JOIN club c ON c.id = p.club_id WHERE p.retired = 0 AND p.youth = 0 ORDER BY p.id`,
    [season],
  );
  const going: typeof rows = [];
  for (const r of rows) if (rng.chance(retireChance(season + 1 - r.birth_year, r.ovr, r.longevity))) going.push(r);
  for (const r of going) db.exec('UPDATE player SET retiring = ? WHERE id = ?', [season, r.id]);
  const ev: string[] = [];
  const mine = going.filter((r) => r.club_id === userClub);
  for (const r of mine) {
    addNews(db, 'contrato', `${r.name} anuncia que se retirará al final de la temporada (${season + 1 - r.birth_year} años). Busca recambio: Mercado › Próxima temporada.`, userClub, r.id, { type: 'player', id: r.id });
    ev.push(`${r.name} anuncia que se retirará al final de la temporada.`);
  }
  const spain = going.filter((r) => r.club_id !== userClub && (r.comp === 1 || r.comp === 2)).sort((a, b) => b.ovr - a.ovr);
  if (spain.length) {
    const names = spain.slice(0, 8).map((r) => r.name);
    addNews(db, 'retirada', `Anuncian su retirada al final de la temporada: ${names.join(', ')}${spain.length > 8 ? ` y ${spain.length - 8} más` : ''}.`, null, null);
    ev.push(`${going.length} jugadores anuncian que se retirarán al final de la temporada (en España: ${names.slice(0, 4).join(', ')}${spain.length > 4 ? '…' : ''}).`);
  }
  return ev;
}

type GameRow = { id: number; competition_id: number; stage: string; home_id: number; away_id: number };

const INJURIES: [number, number, string][] = [
  // [peso, partidos de baja máximos, nombre]
  [30, 1, 'Molestias musculares'], [22, 2, 'Esguince de tobillo leve'], [15, 4, 'Sobrecarga en el gemelo'],
  [12, 6, 'Rotura fibrilar'], [8, 10, 'Esguince de tobillo grave'], [6, 14, 'Lesión de rodilla'],
  [4, 22, 'Fractura en la mano'], [3, 34, 'Rotura de ligamento'],
];

/**
 * Lesiones y moral tras cada partido.
 * Lesión: probabilidad por partido = 1,5 % · (minutos / 30) · (1,25 − resistencia/200).
 * Moral: +3 al ganar, −3 al perder, ±2 según minutos frente a lo que espera por su nivel en el club,
 * y vuelve poco a poco a 70.
 */
function afterGame(db: Db, g: GameRow, r: ReturnType<typeof simulateGame>, userClub: number | null, seed: number) {
  const rng = new Rng(seed);
  const gs = getUniverse(db)!.game_season;
  // v0.17: la EuroLeague de 20 da 19 partidos en casa (antes 7): cada uno deja menos taquilla para que el total no se dispare.
  gameMvp(db, g.id);
  creditGate(db, gs, g.home_id, g.away_id, g.stage === 'grupos' && g.competition_id === 4 && euroV3(gs) ? 'grupos_el' : g.stage);
  const pirCtx = pirContexts(db, gs);
  for (const [side, club] of [[0, g.home_id], [1, g.away_id]] as const) {
    const inten = INTENSITY[getTraining(db, club).intensity];
    // Los que ya estaban lesionados cumplen un partido de baja.
    for (const p of db.rows<{ id: number; name: string; injury_games: number }>('SELECT id, name, injury_games FROM player WHERE club_id = ? AND injury_games > 0', [club])) {
      db.exec('UPDATE player SET injury_games = injury_games - 1, injury = CASE WHEN injury_games - 1 = 0 THEN NULL ELSE injury END WHERE id = ?', [p.id]);
      if (p.injury_games === 1 && club === userClub) addNews(db, 'alta', `${p.name} recibe el alta y vuelve a estar disponible.`, club, p.id);
    }
    const won = r.score[side] > r.score[1 - side]!;
    const roster = db.rows<{ id: number; name: string; morale: number; sta: number; ovr: number; pos1: string }>(
      `SELECT p.id, p.name, p.morale, p.pos1, a.sta, a.ovr FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = (SELECT game_season FROM universe)
       WHERE p.club_id = ? AND p.retired = 0 ORDER BY a.ovr DESC`,
      [club],
    );
    // v0.15: usos y puntos de cada acción de ataque.
    for (const p of roster) {
      const a = r.acts?.get(p.id);
      if (!a) continue;
      ACTION_KEYS.forEach((k, i) => {
        if (!a[2 * i]) return;
        db.exec(
          `INSERT INTO player_action_stats (player_id, season, club_id, action, uses, pts) VALUES (?,?,?,?,?,?)
           ON CONFLICT(player_id, season, club_id, action) DO UPDATE SET uses = uses + excluded.uses, pts = pts + excluded.pts`,
          [p.id, getUniverse(db)!.game_season, club, k, a[2 * i]!, a[2 * i + 1]!],
        );
      });
    }
    // v0.14: estado de forma (valoración frente a la esperada por su media); quien no juega vuelve poco a poco a 0.
    for (const p of roster) {
      const b = r.box.get(p.id);
      const cur = db.rows<{ form: number }>('SELECT form FROM player WHERE id = ?', [p.id])[0]?.form ?? 0;
      const nf = b ? nextForm(Number(cur), pirOf(b), b[0]! / 60, p.ovr, p.pos1, expInClub(pirCtx, club, p.ovr, p.pos1)) : Math.round(Number(cur) * 0.95 * 100) / 100;
      if (nf !== cur) db.exec('UPDATE player SET form = ? WHERE id = ?', [nf, p.id]);
    }
    // v0.33: lo que da cada sistema de ataque en la temporada (tu club).
    if (club === userClub && r.sys) {
      const k = `sys.${gs}`;
      const cur = JSON.parse(getSetting(db, k) ?? '[]') as number[];
      setSetting(db, k, JSON.stringify(r.sys[side]!.map((x, i) => x + (cur[i] ?? 0))));
    }
    updateMorale(db, club, won, inten.morale, userClub);
    if (side === 0) updateFans(db, g.home_id, g.away_id, r.score[0] > r.score[1]);
    const staff = staffOf(db, club);
    // v0.24: las lesiones ya no se sortean después: son las que han ocurrido durante el partido (el motor retira al
    // jugador). Aquí solo se decide qué es y cuánto dura.
    roster.forEach((p) => {
      if (!r.injuries?.includes(p.id)) return;
      const total = INJURIES.reduce((a, x) => a + x[0], 0);
      let x = rng.next() * total;
      const inj = INJURIES.find((i) => (x -= i[0]) < 0) ?? INJURIES[0]!;
      const games = Math.max(1, Math.round(rng.int(Math.max(1, Math.ceil(inj[1] / 2)), inj[1]) * injuryLength(staff)));
      db.exec('UPDATE player SET injury_games = ?, injury = ? WHERE id = ?', [games, inj[2], p.id]);
      if (club === userClub || games >= 10) {
        const cname = db.rows<{ name: string }>('SELECT name FROM club WHERE id = ?', [club])[0]!.name;
        addNews(db, 'lesion', `${p.name} (${cname}): ${inj[2].toLowerCase()} durante el partido. Baja de ${games} ${games === 1 ? 'partido' : 'partidos'}.`, club, p.id, { type: 'player', id: p.id });
      }
    });
  }
}

function saveGame(db: Db, g: GameRow, season: number, r: ReturnType<typeof simulateGame>) {
  db.exec("UPDATE game SET home_pts = ?, away_pts = ?, ot = ?, engine_version = ?, status = 'jugado' WHERE id = ?", [r.score[0], r.score[1], r.ot, ENGINE_VERSION, g.id]);
  const clubOf = (side: 0 | 1) => (side === 0 ? g.home_id : g.away_id);
  // Quintetos del usuario: minutos y puntos a favor y en contra de cada cinco que ha estado en pista.
  const userClub = db.rows<{ u: number | null }>('SELECT user_club_id AS u FROM universe')[0]?.u ?? null;
  for (const sd of [0, 1] as const) {
    if (clubOf(sd) !== userClub || !r.units) continue;
    for (const [five, [sec, pf, pa]] of r.units[sd]) {
      if (sec! < 5) continue;
      db.exec(
        'INSERT INTO lineup_unit (season, club_id, five, sec, pf, pa, games) VALUES (?,?,?,?,?,?,1) ON CONFLICT(season, club_id, five) DO UPDATE SET sec = sec + excluded.sec, pf = pf + excluded.pf, pa = pa + excluded.pa, games = games + 1',
        [season, clubOf(sd), five, Math.round(sec!), pf, pa],
      );
    }
  }
  // v0.26: puntos a favor y en contra con cada jugador en pista (para su net rating).
  for (const sd of [0, 1] as const) {
    if (!r.units) break;
    const acc = new Map<number, [number, number, number]>();
    let tot = 0;
    for (const [five, [sec, pf, pa]] of r.units[sd]) {
      tot += sec!;
      for (const id of five.split(',')) {
        const a = acc.get(Number(id)) ?? [0, 0, 0];
        a[0] += sec!; a[1] += pf!; a[2] += pa!;
        acc.set(Number(id), a);
      }
    }
    if (tot <= 0) continue;
    for (const [pid, [sec, pf, pa]] of acc) {
      // v0.27: más los segundos en cada puesto (PG..C).
      const ps = r.slotSec.get(pid) ?? [0, 0, 0, 0, 0];
      const prev = db.rows<{ pos_sec: string | null }>('SELECT pos_sec FROM player_onoff WHERE season = ? AND competition_id = ? AND player_id = ? AND club_id = ?', [season, g.competition_id, pid, clubOf(sd)])[0]?.pos_sec;
      const old = prev ? (JSON.parse(prev) as number[]) : [0, 0, 0, 0, 0];
      const merged = JSON.stringify(old.map((x, i) => Math.round(x + (ps[i] ?? 0))));
      db.exec(
        `INSERT INTO player_onoff (season, competition_id, player_id, club_id, sec, poss, pf, pa, pos_sec) VALUES (?,?,?,?,?,?,?,?,?)
         ON CONFLICT(season, competition_id, player_id, club_id) DO UPDATE SET sec = sec + excluded.sec, poss = poss + excluded.poss, pf = pf + excluded.pf, pa = pa + excluded.pa, pos_sec = excluded.pos_sec`,
        [season, g.competition_id, pid, clubOf(sd), sec, (r.poss[sd] * sec) / tot, pf, pa, merged],
      );
    }
  }
  const team: [number[], number[]] = [new Array(BOX_FIELDS.length).fill(0), new Array(BOX_FIELDS.length).fill(0)];
  for (const [pid, b] of r.box) {
    const side = r.side.get(pid)!;
    b.forEach((v, i) => (team[side][i]! += v));
    // No jugó (v0.17: salvo que haga algo con 0 segundos, p. ej. un tiro que entra justo al acabar el cuarto).
    const PM = BOX_FIELDS.indexOf('pm');
    if (b[0]! <= 0 && b.every((v, i) => i === 0 || i === PM || !v)) continue;
    const gs = r.starters.has(pid) ? 1 : 0;
    db.exec(`INSERT INTO game_player_box (game_id, player_id, club_id, gs, ${BOX_COLS}) VALUES (?,?,?,?,${BOX_FIELDS.map(() => '?').join(',')})`, [g.id, pid, clubOf(side), gs, ...b]);
    db.exec(
      `INSERT INTO player_season_stats (season, competition_id, stage, player_id, club_id, source, gp, gs, ${BOX_COLS})
       VALUES (?,?,?,?,?, 'sim', 1, ?, ${BOX_FIELDS.map(() => '?').join(',')})
       ON CONFLICT(season, competition_id, stage, player_id, club_id, source) DO UPDATE SET
       gp = gp + 1, gs = gs + excluded.gs, ${BOX_FIELDS.map((f) => `${f} = ${f} + excluded.${f}`).join(', ')}`,
      [season, g.competition_id, g.stage, pid, clubOf(side), gs, ...b],
    );
  }
  for (const side of [0, 1] as const) {
    team[side][BOX_FIELDS.indexOf('pm')] = (side === 0 ? 1 : -1) * (r.score[0] - r.score[1]);
    db.exec(`INSERT INTO game_team_box (game_id, club_id, poss, ${BOX_COLS}) VALUES (?,?,?,${BOX_FIELDS.map(() => '?').join(',')})`, [g.id, clubOf(side), r.poss[side], ...team[side]]);
  }
  // v0.38: lo que hace cada uno en los finales igualados.
  for (const [pid, v] of r.late) db.exec('INSERT INTO player_late (season, player_id, gp, pts, fga, fgm, fta, ftm) VALUES (?,?,1,?,?,?,?,?) ON CONFLICT(season, player_id) DO UPDATE SET gp = gp + 1, pts = pts + excluded.pts, fga = fga + excluded.fga, fgm = fgm + excluded.fgm, fta = fta + excluded.fta, ftm = ftm + excluded.ftm', [season, pid, ...v]);
  const shotData = new Int32Array(r.shots);
  db.exec('INSERT INTO game_shots (game_id, n, data) VALUES (?,?,?)', [g.id, r.shots.length / 4, new Uint8Array(shotData.buffer)]);
  const zones = new Map<string, [number, number]>();
  for (let i = 0; i < r.shots.length; i += 4) {
    const key = `${r.shots[i]}:${r.shots[i + 3]! & 15}`;
    const z = zones.get(key) ?? zones.set(key, [0, 0]).get(key)!;
    z[0] += 1;
    if (r.shots[i + 3]! & 16) z[1] += 1;
  }
  for (const [key, [fga, fgm]] of zones) {
    const [pid, zone] = key.split(':').map(Number);
    db.exec(
      'INSERT INTO shot_zone_stats VALUES (?,?,?,?,?,?) ON CONFLICT(season, competition_id, player_id, zone) DO UPDATE SET fga = fga + excluded.fga, fgm = fgm + excluded.fgm',
      [season, g.competition_id, pid, zone, fga, fgm],
    );
  }
  if (r.pbp) db.exec('INSERT INTO game_pbp (game_id, data) VALUES (?,?)', [g.id, deflateSync(strToU8(JSON.stringify(r.pbp)))]);
}

export interface StandingRow {
  club_id: number;
  name: string;
  short: string;
  gp: number;
  w: number;
  l: number;
  pf: number;
  pa: number;
}

/** Clasificación de la fase regular: victorias, después diferencia de puntos. */
export function standings(db: Db, season: number, comp: number): StandingRow[] {
  return db.rows<StandingRow>(
    `SELECT c.id AS club_id, c.name, c.short,
       COUNT(g.id) AS gp,
       COALESCE(SUM(CASE WHEN (g.home_id = c.id AND g.home_pts > g.away_pts) OR (g.away_id = c.id AND g.away_pts > g.home_pts) THEN 1 ELSE 0 END), 0) AS w,
       COALESCE(SUM(CASE WHEN (g.home_id = c.id AND g.home_pts < g.away_pts) OR (g.away_id = c.id AND g.away_pts < g.home_pts) THEN 1 ELSE 0 END), 0) AS l,
       COALESCE(SUM(CASE WHEN g.home_id = c.id THEN g.home_pts ELSE g.away_pts END), 0) AS pf,
       COALESCE(SUM(CASE WHEN g.home_id = c.id THEN g.away_pts ELSE g.home_pts END), 0) AS pa
     FROM club c
     LEFT JOIN game g ON g.season = ? AND g.competition_id = ? AND g.stage = 'regular' AND g.status = 'jugado' AND (g.home_id = c.id OR g.away_id = c.id)
     WHERE c.id IN (SELECT home_id FROM game WHERE season = ? AND competition_id = ? AND stage = 'regular')
     GROUP BY c.id ORDER BY w DESC, (pf - pa) DESC, pf DESC`,
    [season, comp, season, comp],
  );
}

/** Al acabar la fase regular: campeón de la FEB y cruces de cuartos de la ACB (1-8, 4-5, 2-7, 3-6). */
function closeRegularSeason(db: Db, season: number): string[] {
  const ev: string[] = [];
  const feb = standings(db, season, COMP.FEB);
  db.exec('INSERT OR REPLACE INTO season_result (season, competition_id, champion_id, regular_first_id) VALUES (?,?,?,?)', [season, COMP.FEB, feb[0]!.club_id, feb[0]!.club_id]);
  ev.push(`${feb[0]!.name} gana la Primera FEB; sube a la ACB junto a ${feb[1]?.name ?? '—'}.`);
  const acb = standings(db, season, COMP.ACB);
  db.exec('INSERT OR REPLACE INTO season_result (season, competition_id, regular_first_id) VALUES (?,?,?)', [season, COMP.ACB, acb[0]!.club_id]);
  ev.push(`${acb[0]!.name} acaba líder de la fase regular de la ACB. Empiezan los playoffs.`);
  const pairs = [[1, 8], [4, 5], [2, 7], [3, 6]];
  pairs.forEach(([hi, lo], slot) => {
    db.exec('INSERT INTO playoff_series (season, competition_id, round, slot, high_id, low_id, high_seed, low_seed, best_of) VALUES (?,?,1,?,?,?,?,?,3)', [
      season, COMP.ACB, slot, acb[hi! - 1]!.club_id, acb[lo! - 1]!.club_id, hi, lo,
    ]);
  });
  const lastDay = db.rows<{ d: number }>('SELECT MAX(day) AS d FROM game WHERE season = ? AND (competition_id <= 6 OR competition_id = 14)', [season])[0]!.d;
  const firstPo = seasonCalendar(season).playoffs.find((d) => d > lastDay) ?? lastDay + 1;
  const u = getUniverse(db)!;
  scheduleKnockout(db, season, COMP.ACB, firstPo, u.seed);
  return ev;
}

function updateSeries(db: Db, seriesId: number, winnerClub: number) {
  const s = db.rows<{ high_id: number; best_of: number; high_wins: number; low_wins: number; low_id: number; round: number; competition_id: number }>('SELECT * FROM playoff_series WHERE id = ?', [seriesId])[0]!;
  const hw = s.high_wins + (winnerClub === s.high_id ? 1 : 0);
  const lw = s.low_wins + (winnerClub === s.low_id ? 1 : 0);
  const need = Math.ceil(s.best_of / 2);
  db.exec('UPDATE playoff_series SET high_wins = ?, low_wins = ?, winner_id = ? WHERE id = ?', [hw, lw, hw >= need ? s.high_id : lw >= need ? s.low_id : null, seriesId]);
  if (hw >= need || lw >= need) seriesHeat(db, s, hw, lw);
}

const ROUND_NAME: Record<number, string> = { 1: 'cuartos de final', 2: 'semifinales', 3: 'final' };
const KO_STAGE: Record<number, string> = { 1: 'playoffs', 3: 'copa', 4: 'eliminatoria', 5: 'eliminatoria', 6: 'eliminatoria' };
const COMP_NAME: Record<number, string> = { 1: 'la Liga ACB', 3: 'la Copa del Rey', 4: 'la EuroLeague', 5: 'la EuroCup', 6: 'la Basketball Champions League' };
/** Día del siguiente partido de una eliminatoria: la ACB y la Copa juegan días seguidos; Europa, días 30, 32 y 33. */
export function koNextDay(comp: number, day: number, season = 0): number {
  return nextKoDay(season, comp, day);
}

/**
 * Eliminatorias (playoffs ACB, Copa y fases finales europeas): programa los partidos del día `day`
 * y crea la ronda siguiente cuando se cierra una. `playedDay` es el día que se acaba de jugar.
 */
export function scheduleKnockout(db: Db, season: number, comp: number, day: number, seed: number, playedDay = day - 1): { finished: boolean; events: string[] } {
  const events: string[] = [];
  type S = { id: number; round: number; slot: number; high_id: number; low_id: number; high_seed: number; low_seed: number; best_of: number; high_wins: number; low_wins: number; winner_id: number | null };
  const all = db.rows<S>('SELECT * FROM playoff_series WHERE season = ? AND competition_id = ? ORDER BY round, slot', [season, comp]);
  if (!all.length) return { finished: false, events };
  const round = Math.max(...all.map((s) => s.round));
  const current = all.filter((s) => s.round === round);
  const names = new Map(db.rows<{ id: number; name: string }>('SELECT id, name FROM club').map((c) => [c.id, c.name]));
  const rng = new Rng(mixSeed(seed, season * 100 + day + comp * 7));
  const decidedToday = (s: S) => db.rows<{ n: number }>('SELECT COUNT(*) AS n FROM game WHERE series_id = ? AND day = ?', [s.id, playedDay])[0]!.n > 0;
  if (current.every((s) => s.winner_id)) {
    if (round === 3) {
      const f = current[0]!;
      const loser = f.winner_id === f.high_id ? f.low_id : f.high_id;
      db.exec('INSERT OR IGNORE INTO season_result (season, competition_id) VALUES (?,?)', [season, comp]);
      db.exec('UPDATE season_result SET champion_id = ?, runner_up_id = ? WHERE season = ? AND competition_id = ?', [f.winner_id, loser, season, comp]);
      if (decidedToday(f)) {
        events.push(`${names.get(f.winner_id!)} gana ${COMP_NAME[comp]}.`);
        // v0.32: las competiciones que acaban antes que la liga dan sus premios al terminar.
        if (comp !== COMP.ACB) events.push(...computeAwards(db, season, [comp]));
      }
      return { finished: true, events };
    }
    for (const s of current) if (decidedToday(s)) events.push(`${names.get(s.winner_id!)} pasa ${round === 1 ? 'a semifinales' : 'a la final'} de ${COMP_NAME[comp]}.`);
    const winners = current.map((s) => ({ id: s.winner_id!, seed: s.winner_id === s.high_id ? s.high_seed : s.low_seed }));
    const bo = comp === 1 ? 5 : 1;
    for (let k = 0; k < winners.length / 2; k++) {
      const [a, b] = [winners[2 * k]!, winners[2 * k + 1]!].sort((x, y) => x.seed - y.seed);
      db.exec('INSERT INTO playoff_series (season, competition_id, round, slot, high_id, low_id, high_seed, low_seed, best_of) VALUES (?,?,?,?,?,?,?,?,?)', [
        season, comp, round + 1, k, a!.id, b!.id, a!.seed, b!.seed, bo,
      ]);
    }
    return { finished: false, events: [...events, ...scheduleKnockout(db, season, comp, day, seed, -1).events] };
  }
  for (const s of current) {
    if (s.winner_id) {
      if (decidedToday(s) && comp === 1) events.push(`${names.get(s.winner_id)} gana su eliminatoria de ${ROUND_NAME[round]}.`);
      continue;
    }
    const played = s.high_wins + s.low_wins;
    // Mejor de 3: 1º y 3º en casa del mejor clasificado. Mejor de 5: 1º, 2º y 5º. A partido único: casa del mejor (Copa: sede neutral).
    const highHome = s.best_of === 3 ? played !== 1 : s.best_of === 5 ? played <= 1 || played === 4 : true;
    const exists = db.rows<{ n: number }>("SELECT COUNT(*) AS n FROM game WHERE series_id = ? AND status = 'pendiente'", [s.id])[0]!.n;
    if (exists) continue;
    db.exec('INSERT INTO game (season, competition_id, stage, day, series_id, home_id, away_id, seed, status) VALUES (?,?,?,?,?,?,?,?, \'pendiente\')', [
      season, comp, KO_STAGE[comp], day, s.id, highHome ? s.high_id : s.low_id, highHome ? s.low_id : s.high_id, rng.int(1, 2 ** 31 - 1),
    ]);
  }
  return { finished: false, events };
}

/** Nueva temporada: evolución, retiradas, cantera, ascenso y descenso, y calendario nuevo. */
/** Clubes que suben de la Primera FEB a la ACB (y bajan de la ACB) cada temporada. */
export const PROMOTED = 2;

/** v0.30: qué se queda en verano de la forma de la temporada (medias dinámicas) y cuánto sube el potencial. */
export function formCarry(form: number, age: number): { keep: number; pot: number } {
  // v0.35: simétrico. Lo malo se recupera a medias, y desde los 30 menos: una mala temporada a esa edad ya se queda.
  const keep = form > 0 ? Math.ceil(form / 2) : age >= 30 ? -Math.ceil(-form / 2) || 0 : Math.trunc(form / 2) || 0;
  return { keep, pot: form >= 2 && age <= 31 ? (form >= 3 ? 2 : 1) : form <= -3 && age <= 25 ? -1 : 0 };
}

export function startNewSeason(db: Db): { season: number; retired: number; prospects: number; events: string[] } {
  const u = getUniverse(db)!;
  if (u.phase !== 'fin') throw new Error('La temporada todavía no ha terminado.');
  const old = u.game_season;
  const season = old + 1;
  const rng = new Rng(mixSeed(u.seed, season * 7919));
  const events: string[] = [];
  let retired = 0;
  let prospects = 0;
  return transaction(db, () => {
    // Ascensos y descensos: los dos últimos de la ACB por los dos primeros de la Primera FEB.
    const acb = standings(db, old, COMP.ACB);
    const feb = standings(db, old, COMP.FEB);
    const downs = acb.slice(-PROMOTED);
    const ups = feb.slice(0, PROMOTED);
    for (const d of downs) db.exec('UPDATE club SET competition_id = ? WHERE id = ?', [COMP.FEB, d.club_id]);
    for (const up of ups) db.exec('UPDATE club SET competition_id = ? WHERE id = ?', [COMP.ACB, up.club_id]);
    events.push(`${ups.map((x) => x.name).join(' y ')} suben a la ACB; ${downs.map((x) => x.name).join(' y ')} bajan a la Primera FEB.`);
    // Los cedidos vuelven a su club antes de la evolución y de los contratos.
    endLoans(db, u.user_club_id, events);
    // v0.31: la reserva de instituto que acaba su promoción pasa a la universidad antes de la evolución.
    events.push(...graduateProspects(db, season, u.seed));
    // Minutos por partido de la temporada que acaba (para el desarrollo de los jóvenes).
    const bloomZ = bloomScores(db, old);
    const academyOf = new Map(db.rows<{ id: number; academy: number }>('SELECT id, academy FROM club').map((c) => [c.id, c.academy]));
    const mpgOf = new Map(db.rows<{ player_id: number; m: number }>('SELECT player_id, SUM(sec) / 60.0 / MAX(1, SUM(gp)) AS m FROM player_season_stats WHERE season = ? GROUP BY player_id', [old]).map((x) => [x.player_id, x.m]));
    const plans = new Map(db.rows<{ player_id: number; plan: string }>('SELECT player_id, plan FROM player_training').map((x) => [x.player_id, x.plan]));

    const tacOf = (id: number) => { const r = db.rows<{ data: string }>('SELECT data FROM tactics WHERE club_id = ?', [id])[0]; return r ? (JSON.parse(r.data) as Tactics) : undefined; };
    const clubTraining = new Map(db.rows<{ id: number; facilities: number }>('SELECT id, facilities FROM club').map((c) => { const t = getTraining(db, c.id); return [c.id, { t, facilities: c.facilities, dev: devFactor(staffOf(db, c.id)), tac: t.focus === 'estilo' ? tacOf(c.id) : undefined }]; }));
    const retiredIds: number[] = [];
    const retiredNames: { name: string; ovr: number; mine: boolean }[] = [];
    // v0.16: se retiran los que lo anunciaron (si no se anunció, se decide ahora con la misma regla).
    assignLongevity(db, old);
    assignTraits(db);
    if (u.user_club_id) revealSeason(db, u.user_club_id, old);
    announceRetirements(db, old, u.seed, u.user_club_id);
    const players = db.rows<Record<string, number | string | null>>(
      `SELECT p.id, p.birth_year, p.pos1, p.height_cm, p.potential, p.club_id, p.youth, p.retiring, p.name, p.longevity, p.traits, a.* FROM player p
       JOIN player_attributes a ON a.player_id = p.id AND a.season = ? WHERE p.retired = 0`,
      [old],
    );
    const dynOld = JSON.parse(getSetting(db, `dyn.${old}`) ?? '{}') as Record<number, number>;
    for (const r of players) {
      const age = season - Number(r.birth_year);
      let ovr = Number(r.ovr);
      const tier = Number(db.rows<{ t: number | null }>('SELECT competition_id AS t FROM club WHERE id = ?', [r.club_id])[0]?.t ?? 2);
      if (Number(r.retiring) === old) {
        db.exec('UPDATE player SET retired = 1, club_id = NULL WHERE id = ?', [r.id]);
        db.exec('DELETE FROM lineup WHERE player_id = ?', [r.id]);
        db.exec('DELETE FROM contract WHERE player_id = ?', [r.id]);
        retired++;
        retiredIds.push(Number(r.id));
        retiredNames.push({ name: String(r.name), ovr, mine: r.club_id !== null && Number(r.club_id) === u.user_club_id });
        continue;
      }
      void tier;
      let attrs = Object.fromEntries(ATTR_KEYS.map((k) => [k, Number(r[k])])) as Attrs;
      // v0.30: la forma de la temporada (medias dinámicas) se asienta en verano. De una subida se queda más de la mitad
      // (+3 → +2, +2 → +1, +1 → +1) y, si fue de +2 o más, el potencial sube 1 o 2 (hasta 30 años). De una bajada se
      // queda solo un tercio (−3 → −1; −2 y −1 se recuperan del todo): nadie se hunde por una mala temporada.
      const form = Number(dynOld[Number(r.id)] ?? 0);
      let potForm = 0;
      const start = ovr;
      const why: [RatingKind, number, string | null][] = [];
      if (form !== 0) {
        const fc = formCarry(form, age);
        const back = fc.keep - form; // pasos que se devuelven (signo contrario a la forma)
        for (let i = 0; i < Math.abs(back); i++) attrs = nudgeOverall(attrs, r.pos1 as Pos, Number(r.height_cm), back > 0 ? 1 : -1);
        ovr = overall(attrs, r.pos1 as Pos, Number(r.height_cm));
        why.push(['asienta', ovr - start, form > 0 ? 'parte de la buena temporada se pierde' : 'recupera parte de la mala temporada']);
        potForm = fc.pot;
      }
      // v0.20: los juveniles de 18-19 juegan en el vinculado (como unos 20 minutos); la cantera buena forma mejor.
      const isYouth = r.club_id === null && Number(r.youth ?? 0) > 0;
      const mpg = r.club_id !== null ? (mpgOf.get(Number(r.id)) ?? 0) : isYouth && age >= 18 ? 20 : null;
      const work = workEthic(r.traits as string | null) * (isYouth ? academyDev(academyOf.get(Number(r.youth)) ?? 2) : 1);
      // v0.20: explosiones tardías (25-30 años) según cómo ha jugado (ver bloom.ts).
      let potIn = Math.min(95, Number(r.potential) + potForm);
      const bloom = r.club_id !== null && rng.chance(bloomChance(age, mpg ?? 0, bloomZ.get(Number(r.id)) ?? 0, r.traits as string | null));
      if (bloom) potIn = Math.min(95, Math.max(potIn, ovr) + rng.int(3, 8));
      let next = developAttrs(rng, attrs, age, ovr, potIn, Number(r.longevity ?? 0), { mpg, work, bloom });
      const grown = overall(next, r.pos1 as Pos, Number(r.height_cm));
      // Entrenamiento e instalaciones del club (o de la cantera).
      const ct = clubTraining.get(Number(r.club_id ?? r.youth ?? 0));
      // v0.19: en verano, el 40 % de lo que da el entrenamiento al año (el resto, semana a semana en la temporada).
      if (ct) next = trainingBonus(next, age, ct.t, ct.facilities, rng, ct.dev, ct.tac, SUMMER_SHARE);
      // Plan individual (si lo tiene) y desarrollo según los minutos jugados.
      const plan = plans.get(Number(r.id));
      if (plan && ct) {
        next = individualBonus(next, plan, age, INTENSITY[ct.t.intensity].dev * (1 + 0.15 * (ct.facilities - 3)) * SUMMER_SHARE, rng);
        if (plan.startsWith('pos:')) {
          const target = plan.slice(4) as Pos;
          if (target !== r.pos1) db.exec('UPDATE player SET pos2 = ? WHERE id = ?', [target, r.id]);
        }
      }
      // El potencial es el techo: entrenar hace llegar antes, no pasarlo (margen de 1 punto).
      next = capToPotential(attrs, next, r.pos1 as Pos, Number(r.height_cm), ovr, potIn, plan ? 1 : 0);
      // v0.35: desde los 29, lo que da el grupo en verano compensa la edad pero no sube la media; con plan individual, sí.
      if (age >= NO_TEAM_GAIN && !plan && !bloom) next = capToPotential(attrs, next, r.pos1 as Pos, Number(r.height_cm), ovr, ovr, 0);
      // v0.32: tope de subida en un verano (los universitarios saltaban de 66 a 82 en un año): +6 hasta los 20 años,
      // +5 a los 21-22, +4 a los 23-25 y +3 después. Las explosiones tardías (bloom) pueden llegar a +8.
      // v0.33: y arriba del todo cuesta más: +2 desde 86 y +1 desde 90 (había cada vez más jugadores de 90 o más: de 15 a
      // más de 140 en seis temporadas, y con ellos subía todo el mercado).
      const maxUp0 = bloom ? 8 : age <= 20 ? 6 : age <= 22 ? 5 : age <= 25 ? 4 : 3;
      const maxUp = ovr >= 90 ? 1 : ovr >= 86 ? Math.min(2, maxUp0) : Math.min(maxUp0, Math.max(2, 90 - ovr));
      next = capToPotential(attrs, next, r.pos1 as Pos, Number(r.height_cm), ovr, ovr + maxUp, 0);
      const nOvr = overall(next, r.pos1 as Pos, Number(r.height_cm));
      if (bloom && nOvr - ovr >= 2 && r.club_id !== null) {
        const txt = `${String(r.name)} (${age} años) da un salto este verano: de ${ovr} a ${nOvr} de media.`;
        if (Number(r.club_id) === u.user_club_id) { events.push(txt); addNews(db, 'club', txt, u.user_club_id, Number(r.id), { type: 'player', id: Number(r.id) }); }
        else if (nOvr >= 68) addNews(db, 'prensa', txt, null, Number(r.id), { type: 'player', id: Number(r.id) });
      }
      saveAttrs(db, Number(r.id), season, next, nOvr);
      // v0.35: por qué ha cambiado su media este verano (se ve en su ficha).
      if (!isYouth && nOvr !== start) {
        const own = nOvr - ovr;
        const nat = own > 0 ? Math.max(0, Math.min(own, grown - ovr)) : own;
        if (bloom && own > 0) why.push(['explota', own, null]);
        else if (own > 0) { why.push(['crece', nat, age >= 29 ? 'buen año' : null]); why.push([plan ? 'plan' : 'entreno', own - nat, null]); }
        else why.push([age >= 28 ? 'edad' : 'crece', own, age >= 28 ? null : 'un verano flojo']);
        for (const [k, d, t] of why) logRating(db, Number(r.id), season, 0, k, d, t);
      }
      // v0.20: algunos se destapan tarde (7 %: +2 a +6 de potencial) y otros se estancan (6 %: −2 a −5), de 20 a 25 años.
      let potNow = potIn;
      if (age >= 20 && age <= 25) {
        if (rng.chance(0.06)) potNow += rng.int(2, 6);
        else if (rng.chance(0.08)) potNow -= rng.int(2, 5);
      }
      const pot = age >= NO_TEAM_GAIN ? nOvr : Math.min(99, Math.max(nOvr, potNow));
      const est = makePotential(rng, nOvr, age);
      const potEst = Math.max(nOvr, Math.round((est.potentialEst + pot) / 2));
      db.exec('UPDATE player SET potential = ?, potential_est = ? WHERE id = ?', [pot, potEst, r.id]);
    }
    // Los motivos de hace más de tres temporadas ya no se enseñan.
    db.exec('DELETE FROM rating_log WHERE season < ?', [season - 3]);
    // Salón de la fama y dorsales retirados de los que se acaban de retirar.
    inductRetired(db, old, retiredIds, u.user_club_id, events);
    // v0.43: entrenadores: balance, evolución, contratos, ceses y fichajes.
    coolRivalries(db);
    coachSummer(db, old, season, retiredIds, events);
    // Universitarios que acaban: draft NBA y agentes libres.
    collegeExit(db, old, season, rng, events);
    // Lesiones: el verano cura casi todo.
    db.exec('UPDATE player SET injury_games = MAX(0, injury_games - 40)');
    db.exec('UPDATE player SET injury = NULL WHERE injury_games = 0');
    // Agentes libres que siguen sin equipo también evolucionan (ya lo hicieron arriba si tenían atributos).
    offseason(db, old, season, u.user_club_id, events);
    investorsSummer(db, old, u.user_club_id, events);
    settleWages(db);
    // Presupuesto de los que cambian de categoría: el recién ascendido recibe algo menos que el más modesto
    // de la ACB (y nunca menos de lo que ya tenía); el que baja pierde un 40 %.
    const minAcb = db.rows<{ m: number | null }>(`SELECT MIN(budget) AS m FROM club WHERE competition_id = 1 AND id NOT IN (${ups.map((x) => x.club_id).join(',') || 0})`)[0]?.m ?? 0;
    for (const up of ups) db.exec('UPDATE club SET budget = MAX(budget, ?) WHERE id = ?', [Math.round((Number(minAcb) * 0.85) / 50_000) * 50_000, up.club_id]);
    for (const d of downs) db.exec('UPDATE club SET budget = ROUND(budget * 0.6 / 50000) * 50000 WHERE id = ?', [d.club_id]);
    // v0.20: al cambiar de categoría cambia el tamaño natural del club.
    for (const x of [...ups, ...downs]) setBudgetAnchor(db, x.club_id, db.rows<{ b: number }>('SELECT budget AS b FROM club WHERE id = ?', [x.club_id])[0]!.b);
    leaguesRefill(db, season, rng);
    talentClass(db, season, rng);
    rankTop(db, season);
    gleagueRefill(db, season, rng);
    youthOffseason(db, season, u.user_club_id, rng, events);
    aiFillNeeds(db, season, u.user_club_id, rng, events);
    // v0.20: antes de inventar jóvenes, los clubes de la IA con menos de 12 fichan agentes libres (antes se rellenaba
    // primero con jóvenes generados y la bolsa de libres no paraba de crecer).
    for (const c of db.rows<{ id: number }>(`SELECT id FROM club WHERE id IS NOT ? AND (competition_id IS NULL OR competition_id NOT IN (${NBA}, ${NCAA}))`, [u.user_club_id])) {
      for (let k = 0; k < 6; k++) {
        if (db.rows<{ n: number }>('SELECT COUNT(*) AS n FROM player WHERE club_id = ? AND retired = 0', [c.id])[0]!.n >= ROSTER_SIZE) break;
        const msg = aiSignFreeAgent(db, c.id, season, season + 1, rng);
        if (!msg) break;
      }
    }
    // Rellenar plantillas con jóvenes de cantera.
    const used = new Set(db.rows<{ name: string }>('SELECT name FROM player').map((p) => p.name));
    for (const c of db.rows<{ id: number; competition_id: number }>(`SELECT id, competition_id FROM club WHERE competition_id IS NULL OR competition_id NOT IN (${NBA}, ${NCAA})`)) {
      const nums = new Set(db.rows<{ number: number }>('SELECT number FROM player WHERE club_id = ? AND retired = 0', [c.id]).map((x) => x.number));
      let n = db.rows<{ n: number }>('SELECT COUNT(*) AS n FROM player WHERE club_id = ? AND retired = 0', [c.id])[0]!.n;
      while (n < ROSTER_SIZE) {
        const need = positionNeeds(db, c.id)[0];
        const pid = insertPlayer(db, generateProspect(rng, { tier: c.competition_id ?? 1, season, used, pos: need }), c.id, freeNumber(rng, nums), season);
        rookieContract(db, pid, c.id, season);
        n++;
        prospects++;
      }
    }
    // v0.20: los agentes libres que sobran (más de 150) se van a ligas que no simulamos: primero los de menos media
    // con 21 años o más (en la prueba de 10 temporadas la bolsa llegaba a 340 sin que nadie los fichara).
    // v0.32: no se van los jóvenes (23 o menos), los que sigues, los que acaban de salir de tu club ni los que tienen
    // una negociación u oferta abierta. Se van antes los inventados que los reales (aunque tengan peor media) y, dentro
    // de cada grupo, los de menos media más lo que les queda por crecer (así se marchaba gente como Isaac Nogués).
    // Ya no se marcan como retirados sino «en una liga no simulada» (retired = 3).
    const extra = db.rows<{ id: number }>(
      `SELECT p.id FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ?
       WHERE p.club_id IS NULL AND p.youth = 0 AND p.retired = 0
         AND (? - p.birth_year >= 24 OR (p.origin = 'generado' AND p.potential_est < 72)) -- v0.33: también los jóvenes inventados sin futuro
       AND p.id NOT IN (SELECT player_id FROM precontract) AND p.id NOT IN (SELECT player_id FROM watch)
       AND p.id NOT IN (SELECT player_id FROM negotiation) AND p.id NOT IN (SELECT player_id FROM market_offer)
       AND NOT EXISTS (SELECT 1 FROM transfer t WHERE t.player_id = p.id AND t.from_club = ? AND t.season >= ?)
       ORDER BY (p.origin = 'real') DESC, a.ovr + 0.5 * MAX(0, p.potential_est - a.ovr) DESC LIMIT -1 OFFSET 150`,
      [season, season, u.user_club_id ?? -1, old],
    );
    // v0.26: si no tiene atributos de otra temporada, se queda con los de esta (antes su ficha daba error).
    for (const x of extra) {
      db.exec('UPDATE player SET retired = 3 WHERE id = ?', [x.id]);
      db.exec('DELETE FROM player_attributes WHERE player_id = ? AND season = ? AND EXISTS (SELECT 1 FROM player_attributes WHERE player_id = ? AND season < ?)', [x.id, season, x.id, season]);
    }
    if (extra.length) events.push(`${extra.length} agentes libres sin equipo se marchan a ligas que no se simulan (nunca los que sigues).`);
    // Que siempre quede un mercado de agentes libres con el que trabajar.
    const left = db.rows<{ n: number }>('SELECT COUNT(*) AS n FROM player WHERE club_id IS NULL AND retired = 0 AND youth = 0')[0]!.n;
    if (left < 35) addFreeAgents(db, rng, 35 - left, season);
    // v0.32: universidades y equipos de G League nuevos que esperaban a la temporada siguiente.
    activateNewClubs(db);
    ensureCoaches(db);
    tidyLight(db, season);
    uniqueNames(db, u.seed + season);
    pruneOld(db, season, u.user_club_id);
    scheduleSeason(db, season, u.seed);
    setupWorld(db);
    analyzeDb(db);
    // v0.21: NBA Europe (los candidatos deciden en el verano de 2029; desde 2030, miembros de cada temporada).
    events.push(...nbaeDecide(db, season, u.seed, u.user_club_id), ...nbaeHandover(db), ...nbaeSetup(db, season, u.user_club_id));
    scheduleEurope(db, season, u.seed);
    scheduleFast(db, season, u.seed);
    db.exec("UPDATE universe SET game_season = ?, game_day = 0, phase = 'regular'", [season]);
    db.exec('UPDATE player SET fatigue = 0, unhappy = 0');
    // Las promesas valen una temporada; las rotas se recuerdan (ya no se fía) durante la temporada siguiente
    // (v0.16: después se olvida y vuelve a creerte).
    db.exec('DELETE FROM promise WHERE season < ? AND broken = 0', [season]);
    db.exec('DELETE FROM promise WHERE season < ? AND broken = 1', [season - 1]);
    setObjectives(db, season);
    ensureCoaches(db);
    refreshAiTactics(db, season, u.user_club_id, rng);
    updateChemistry(db, season);
    assignClauses(db);
    evolveWorld(db, old, season, u.seed, u.user_club_id, events);
    if (u.user_club_id) addNews(db, 'club', 'Nuevas ofertas de patrocinio para esta temporada: elige principal y secundarios en Inicio o en Club › Finanzas.', u.user_club_id, null, { type: 'finanzas' });
    // v0.19: ventana de verano (solicitudes y ofertas de pasaporte).
    events.push(...fibaWindow(db, season, 'verano', u.seed, u.user_club_id));
    bumpRevision(db);
    const top = [...retiredNames].sort((a, b) => Number(b.mine) - Number(a.mine) || b.ovr - a.ovr).slice(0, 8).map((x) => x.name);
    events.push(`${retired} jugadores se retiran${top.length ? ` (entre ellos ${top.join(', ')})` : ''} y ${prospects} jóvenes suben de las canteras.`);
    return { season, retired, prospects, events };
  });
}
