/** Consultas de lectura para las pantallas. Devuelven objetos simples listos para pintar. */
import { winPct } from './finance';
import { metBefore } from './memory';
import { crowdOf, rivalryOf } from './rivalry';
import { newsRows } from './newsview';
import { knownTraits } from './personality';
import { playerNational } from './nationals';
import { playerAppeal } from './marketing';
import { cupoOf } from './names';
import { ACADEMY_LABEL, academyCost, ncaaOffers, youthCategory, YOUTH_LEAVE_AGE } from './academy';
import { inflateSync, strFromU8 } from 'fflate';
import { ATTR_KEYS, type Attrs, naturalPenalty, overallAt, type Pos, POSITIONS } from './attributes';
import { BOX_FIELDS, DEFAULT_TACTICS, MARKS, type Tactics, ratings, shotTendencies } from './engine';
import { COMP, type StandingRow, getUniverse, impactOf, loadTeam, matchTeams, standings } from './season';
import { type Db, getSetting } from './schema';
import { sameScale } from './worldscale';
import { askSalary, marketValue } from './market';
import { COMP_INFO } from './names';
import { FAST_COMPS, gleagueAffiliates } from './leagues';
import { promiseOf } from './promises';
import { dateOfDay, leagueRoundPlayed } from './calendar';
import { expectedRole } from './club';
import { archetype, archetypes } from './archetype';
import { cupoCounts, getTraining, groupStandings, scoutNoise, upgradeCost } from './world';
import { ROUNDS_V3, phase2Groups, roundNameV3 } from './europe';
import { euroV3 } from './calendar';
import { type League, type Line, type TeamTotals, winsAdded, astPct, drtg, efg, fourFactors, ortg, pace, pir, rebPct, tovPct, ts, usg, winShares, mergeOnCourt } from './stats';
import { type FormGame, formReasons } from './rotation';
import { expInClub, pirContexts } from './context';
import { type Grade, type GradeLine, avgGrade, gameGrade } from './grade';
import { unitBonusOf } from './scouting';
import { tiesOf } from './legends';
import { impacts, shotOver } from './metrics';
import { ZONES } from './court';

/** Fase de una competición; 'all' suma todas (útil en Copa y Europa). */
export type Stage = 'regular' | 'playoffs' | 'copa' | 'grupos' | 'eliminatoria' | 'all';
const SUMS = BOX_FIELDS.map((f) => `SUM(${f}) AS ${f}`).join(', ');
const toLine = (r: Record<string, unknown>): Line => {
  const o: Record<string, number> = {};
  for (const f of BOX_FIELDS) o[f] = Number(r[f] ?? 0);
  o.gp = Number(r.gp ?? 0);
  o.gs = Number(r.gs ?? 0);
  return o as unknown as Line;
};

export function compOfClub(db: Db, clubId: number): number {
  const c = db.rows<{ c: number | null }>('SELECT competition_id AS c FROM club WHERE id = ?', [clubId])[0]?.c;
  if (c) return c;
  // Clubes extranjeros: su competición europea.
  return db.rows<{ c: number }>('SELECT competition_id AS c FROM comp_group WHERE club_id = ? ORDER BY season DESC LIMIT 1', [clubId])[0]?.c ?? COMP.ACB;
}

/** Totales por equipo (y de su rival) y de la liga, para una temporada, competición y fase. */
export function teamTotals(db: Db, season: number, comp: number, stage: Stage): { teams: Map<number, TeamTotals>; league: League } {
  const rows = db.rows<Record<string, number>>(
    `SELECT t.club_id, COUNT(*) AS gp, SUM(t.poss) AS poss, ${BOX_FIELDS.map((f) => `SUM(t.${f}) AS ${f}`).join(', ')},
       SUM(o.poss) AS o_poss, ${BOX_FIELDS.map((f) => `SUM(o.${f}) AS o_${f}`).join(', ')}
     FROM game g JOIN game_team_box t ON t.game_id = g.id JOIN game_team_box o ON o.game_id = g.id AND o.club_id <> t.club_id
     WHERE g.season = ? AND g.competition_id = ? AND (? = 'all' OR g.stage = ?) AND g.status = 'jugado'
     GROUP BY t.club_id`,
    [season, comp, stage, stage],
  );
  const teams = new Map<number, TeamTotals>();
  const league: League = { pts: 0, poss: 0, teamGames: 0, sec: 0 };
  for (const r of rows) {
    const opp: Record<string, number> = { gp: r.gp!, poss: r.o_poss! };
    for (const f of BOX_FIELDS) opp[f] = r[`o_${f}`]!;
    const t = { ...toLine(r), poss: r.poss!, opp: opp as unknown as Line & { poss: number } };
    teams.set(r.club_id!, t);
    league.pts += t.pts;
    league.poss += t.poss;
    league.teamGames += t.gp;
    league.sec += t.sec;
  }
  return { teams, league };
}

export interface PlayerLine extends Line {
  id: number;
  name: string;
  club_id: number;
  club: string;
  pos1: string;
  age: number;
  ovr: number;
  usg: number | null;
  ts: number | null;
  efg: number | null;
  pir: number;
  astPct: number | null;
  rebPct: number | null;
  tovPct: number | null;
  ows: number;
  dws: number;
  ws: number;
  ws40: number;
  va: number;
  /** v0.26: con él en pista, puntos por 100 posesiones a favor (ORtg), en contra (DRtg) y la diferencia (net). */
  onOrtg: number | null;
  onDrtg: number | null;
  onNet: number | null;
  /** v0.33: posesiones con él en pista (para sumar competiciones). */
  onPoss: number;
  /** v0.35: impacto por 100 posesiones frente a un jugador medio de su liga (metrics.ts), y sus posesiones. */
  oimp: number | null;
  dimp: number | null;
  imp: number | null;
  impPoss: number;
  /** v0.35: puntos por 100 tiros por encima de lo que mete la liga desde sus mismas zonas. */
  sov: number | null;
}

/** Líneas de temporada de todos los jugadores de una competición, con estadísticas avanzadas. */
export function playerLines(db: Db, season: number, comp: number, stage: Stage, clubId?: number): PlayerLine[] {
  const { teams, league } = teamTotals(db, season, comp, stage);
  const rows = db.rows<Record<string, unknown>>(
    `SELECT s.player_id AS id, s.club_id, p.name, p.pos1, p.birth_year, c.short AS club, COALESCE(a.ovr, 0) AS ovr,
       SUM(s.gp) AS gp, SUM(s.gs) AS gs, ${BOX_FIELDS.map((f) => `SUM(s.${f}) AS ${f}`).join(', ')}
     FROM player_season_stats s JOIN player p ON p.id = s.player_id JOIN club c ON c.id = s.club_id
     LEFT JOIN player_attributes a ON a.player_id = s.player_id AND a.season = s.season
     WHERE s.season = ? AND s.competition_id = ? AND (? = 'all' OR s.stage = ?) AND s.source = 'sim'
     GROUP BY s.player_id, s.club_id`,
    [season, comp, stage, stage],
  );
  const byTeam = new Map<number, (Line & { id: number })[]>();
  const base = rows.map((r) => {
    const l = { ...toLine(r), id: Number(r.id) };
    const club = Number(r.club_id);
    (byTeam.get(club) ?? byTeam.set(club, []).get(club)!).push(l);
    return { r, l, club };
  });
  const onoff = new Map<string, { poss: number; pf: number; pa: number }>();
  for (const o of db.rows<{ player_id: number; club_id: number; poss: number; pf: number; pa: number }>('SELECT player_id, club_id, poss, pf, pa FROM player_onoff WHERE season = ? AND competition_id = ?', [season, comp])) onoff.set(`${o.player_id}|${o.club_id}`, o);
  const ws = new Map<number, { ows: number; dws: number; ws: number }>();
  for (const [club, ls] of byTeam) {
    const t = teams.get(club);
    if (t) for (const [id, v] of winShares(ls, t, league)) ws.set(id, v);
  }
  const imps = impacts(new Map([...byTeam].filter(([c]) => teams.has(c)).map(([c, ls]) => [c, { t: teams.get(c)!, ls }])), league);
  const zonesOf = new Map<number, { zone: number; fga: number; fgm: number }[]>();
  const zoneL = new Map<number, { fga: number; fgm: number }>();
  for (const z of db.rows<{ player_id: number; zone: number; fga: number; fgm: number }>('SELECT player_id, zone, fga, fgm FROM shot_zone_stats WHERE season = ? AND competition_id = ?', [season, comp])) {
    (zonesOf.get(z.player_id) ?? zonesOf.set(z.player_id, []).get(z.player_id)!).push(z);
    const l = zoneL.get(z.zone) ?? { fga: 0, fgm: 0 };
    l.fga += z.fga; l.fgm += z.fgm;
    zoneL.set(z.zone, l);
  }
  // Las ligas de simulación rápida no guardan zonas: se comparan los tiros de dos y de tres.
  const flat = zoneL.size ? null : new Map([[2, { fga: 0, fgm: 0 }], [3, { fga: 0, fgm: 0 }]]);
  if (flat) for (const { l } of base) { flat.get(2)!.fga += l.fga2; flat.get(2)!.fgm += l.fgm2; flat.get(3)!.fga += l.fga3; flat.get(3)!.fgm += l.fgm3; }
  const sovOf = (l: Line & { id: number }) => (flat
    ? shotOver([{ zone: 2, fga: l.fga2, fgm: l.fgm2 }, { zone: 3, fga: l.fga3, fgm: l.fgm3 }], flat, (z) => z)
    : shotOver(zonesOf.get(l.id) ?? [], zoneL, (z) => (ZONES[z]?.pts ?? 2)));
  return base
    .filter((b) => clubId === undefined || b.club === clubId)
    .map(({ r, l, club }) => {
      const t = teams.get(club);
      const w = ws.get(l.id) ?? { ows: 0, dws: 0, ws: 0 };
      return {
        ...l,
        name: String(r.name),
        club_id: club,
        club: String(r.club),
        pos1: String(r.pos1),
        age: season - Number(r.birth_year),
        ovr: Number(r.ovr),
        usg: t ? usg(l, t) : null,
        ts: ts(l),
        efg: efg(l),
        pir: pir(l),
        astPct: t ? astPct(l, t) : null,
        rebPct: t ? rebPct(l, t) : null,
        tovPct: tovPct(l),
        ...w,
        ws40: l.sec > 0 ? (w.ws * 2400) / l.sec : 0,
        va: t ? winsAdded(w.ws, l.sec, t.gp, t.sec) : 0,
        ...(() => { const i = imps.get(`${l.id}|${club}`); return { oimp: i?.oimp ?? null, dimp: i?.dimp ?? null, imp: i?.imp ?? null, impPoss: i?.poss ?? 0 }; })(),
        sov: sovOf(l),
        ...(() => {
          const o = onoff.get(`${l.id}|${club}`);
          if (!o || o.poss < 20) return { onOrtg: null, onDrtg: null, onNet: null, onPoss: 0 };
          return { onOrtg: (100 * o.pf) / o.poss, onDrtg: (100 * o.pa) / o.poss, onNet: (100 * (o.pf - o.pa)) / o.poss, onPoss: o.poss };
        })(),
      };
    });
}

export function tactics(db: Db, clubId: number): Tactics {
  const r = db.rows<{ data: string }>('SELECT data FROM tactics WHERE club_id = ?', [clubId])[0];
  if (!r) return DEFAULT_TACTICS;
  const t = JSON.parse(r.data) as Tactics;
  return { ...DEFAULT_TACTICS, ...t, shot: { ...DEFAULT_TACTICS.shot, ...t.shot }, defense: { ...DEFAULT_TACTICS.defense!, ...t.defense }, autoTimeout: { ...DEFAULT_TACTICS.autoTimeout!, ...t.autoTimeout } };
}

/** Plantilla con la media de cada jugador en cada hueco, para elegir quinteto y roles. */
export function lineup(db: Db, clubId: number) {
  const u = getUniverse(db)!;
  const comp = compOfClub(db, clubId);
  const lines = new Map(playerLines(db, u.game_season, comp, 'regular', clubId).map((l) => [l.id, l]));
  const rows = db.rows<Record<string, unknown>>(
    `SELECT p.id, p.name, p.number, p.pos1, p.pos2, p.height_cm, p.birth_year, p.nationality, p.origin, p.injury_games, p.morale, p.mood_note, p.fatigue, p.form, p.accept_min, p.accept_left, p.last_talk, (SELECT colors FROM club WHERE id = p.club_id) AS colors, a.*, l.slot, l.role, l.shoot, l.minutes, l.pos_minutes
     FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ?
     LEFT JOIN lineup l ON l.player_id = p.id AND l.club_id = p.club_id
     WHERE p.club_id = ? AND p.retired = 0 ORDER BY a.ovr DESC`,
    [u.game_season, clubId],
  );
  const impact = impactOf(db, clubId, u.game_season);
  const unitB = unitBonusOf(db, clubId, u.game_season);
  const grades = seasonGrades(db, u.game_season, { club: clubId });
  return rows.map((r) => {
    const attrs = Object.fromEntries(ATTR_KEYS.map((k) => [k, Number(r[k])])) as Attrs;
    const who = { pos1: r.pos1 as Pos, pos2: (r.pos2 as Pos | null) ?? null, height_cm: Number(r.height_cm) };
    const l = lines.get(Number(r.player_id));
    return {
      id: Number(r.player_id), name: String(r.name), number: r.number as number | null, pos1: who.pos1, pos2: who.pos2,
      age: u.game_season - Number(r.birth_year), ovr: Number(r.ovr), nationality: String(r.nationality), origin: String(r.origin), colors: (r.colors as string | null) ?? null,
      injury: Number(r.injury_games) > 0, archetype: archetype(attrs, who.pos1, who.height_cm),
      atPos: POSITIONS.map((p) => overallAt(attrs, who, p)),
      pick: POSITIONS.map((p) => overallAt(attrs, who, p) - naturalPenalty(who, p)),
      /** v0.16: lo que suma por sus quintetos (para el titular automático). */
      unit: unitB.get(Number(r.player_id)) ?? 0,
      slot: r.slot === null || r.slot === undefined ? null : Number(r.slot),
      role: (r.role as string | null) ?? 'rot',
      shoot: (r.shoot as string | null) ?? 'normal',
      tend: shotTendencies(attrs, Number(r.height_cm)),
      min: l && l.gp ? l.sec / 60 / l.gp : null,
      gp: l?.gp ?? 0,
      grade: grades.get(Number(r.player_id)) ?? null,
      target: r.minutes === null || r.minutes === undefined ? null : Number(r.minutes),
      targetPos: r.pos_minutes ? (JSON.parse(String(r.pos_minutes)) as Partial<Record<Pos, number>>) : null,
      morale: Number(r.morale), mood: (r.mood_note as string | null) ?? null, fatigue: Number(r.fatigue ?? 0),
      // v0.14: lo que usa el entrenador para repartir minutos.
      nat: POSITIONS.map((p) => naturalPenalty(who, p)),
      sta: attrs.sta,
      form: Number(r.form ?? 0),
      impact: impact.get(Number(r.player_id)) ?? 0,
      pm40: l && l.sec >= 600 ? (l.pm * 2400) / l.sec : null,
      acceptMin: r.accept_min === null || r.accept_min === undefined || !Number(r.accept_left) ? null : Number(r.accept_min),
      talkIn: r.last_talk === null || r.last_talk === undefined ? 0 : Math.max(0, 6 - (u.game_day - Number(r.last_talk))),
    };
  }).map((p, rank, all) => ({ ...p, expected: expectedRole(all.filter((x) => x.ovr > p.ovr).length, p.age) }));
}

/** Todos los jugadores en activo (con club o libres), con su temporada y su situación de mercado. */
export function allPlayers(db: Db) {
  const u = getUniverse(db)!;
  const lines = new Map<number, PlayerLine>();
  for (const comp of [COMP.ACB, COMP.FEB]) {
    for (const l of playerLines(db, u.game_season, comp, 'regular')) {
      const prev = lines.get(l.id);
      if (!prev || l.gp > prev.gp) lines.set(l.id, l);
    }
  }
  // Ligas extranjeras, NBA y NCAA (simulación rápida): su liga regular.
  for (const comp of FAST_COMPS) for (const l of playerLines(db, u.game_season, comp, 'regular')) if (!lines.has(l.id)) lines.set(l.id, l);
  // Jugadores de clubes extranjeros sin partidos de liga todavía: sus números en Europa.
  for (const comp of [4, 5, 6, 14]) for (const l of playerLines(db, u.game_season, comp, 'all')) if (!lines.has(l.id)) lines.set(l.id, l);
  const rows = db.rows<{ id: number; name: string; club_id: number | null; club: string | null; comp: number | null; country: string | null; pos1: string; pos2: string | null; birth_year: number; height_cm: number; nationality: string; potential_est: number; morale: number; injury_games: number; ovr: number; salary: number | null; until: number | null }>(
    `SELECT p.id, p.name, p.club_id, c.short AS club, c.competition_id AS comp, c.country, p.pos1, p.pos2, p.birth_year, p.height_cm, p.nationality, p.potential_est, p.morale, p.injury_games,
       k.salary, k.until, k.clause, (k.two_way IS NOT NULL) AS two, tw.short AS tws, (w.player_id IS NOT NULL) AS watched, p.wants_out, p.listed, p.retired AS hs, p.draft_no, p.draft_year, a.*
     FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ? LEFT JOIN club c ON c.id = p.club_id LEFT JOIN contract k ON k.player_id = p.id LEFT JOIN club tw ON tw.id = k.two_way
     LEFT JOIN watch w ON w.player_id = p.id
     WHERE p.retired IN (0, 2) AND p.youth = 0`,
    [u.game_season],
  );
  return rows.map((r0) => {
    const r = r0 as typeof r0 & Record<string, number> & { clause: number | null; two: number; tws: string | null; watched: number; wants_out: number; listed: number; hs: number; draft_no: number | null; draft_year: number | null };
    const out = r.club_id !== null && (r.wants_out > 0 || r.listed > 0);
    const attrs = Object.fromEntries(ATTR_KEYS.map((k) => [k, Number(r[k])])) as Attrs;
    const econ = { ovr: r.ovr, age: u.game_season - r.birth_year, potential_est: r.potential_est, morale: r.morale };
    return {
      id: r.id, name: r.name, club_id: r.club_id, club: r.club, comp: r.comp, country: r.country, pos1: r.pos1, pos2: r.pos2, birth_year: r.birth_year,
      height_cm: r.height_cm, nationality: r.nationality, potential_est: r.potential_est, morale: r.morale, injury_games: r.injury_games, ovr: r.ovr,
      salary: r.salary, until: r.until, clause: r.clause, watched: !!r.watched,
      archetype: archetype(attrs, r.pos1 as Pos, r.height_cm).label,
      archs: archetypes(attrs, r.pos1 as Pos, r.height_cm).map((x) => x.key),
      attrs,
      age: econ.age, ask: askSalary(econ), value: Math.round(marketValue(econ, r.until === null ? 0 : r.until - u.game_season) * (out ? 0.8 : 1) / 10_000) * 10_000, line: lines.get(r.id) ?? null,
      // v0.28: 1 = pide el traspaso; 2 = su club lo ha puesto en la lista de transferibles.
      out: (r.wants_out > 0 ? 1 : r.listed > 0 ? 2 : 0) as 0 | 1 | 2,
      // v0.31: reserva de instituto (no se puede fichar; solo se ve en la pestaña Instituto).
      hs: Number(r.hs) === 2,
      // v0.43: contrato doble con un club de la NBA (juega en la G League).
      two: r.two ? r.tws : null,
      // v0.38: puesto en el draft de la NBA (0 = no elegido; null = sin dato).
      draftNo: r.draft_no, draftYear: r.draft_year,
    };
  });
}

export function news(db: Db, clubId: number | null, limit = 15) {
  return db.rows<{ id: number; season: number; day: number; club_id: number | null; player_id: number | null; kind: string; text: string }>(
    'SELECT * FROM news WHERE (? IS NULL OR club_id = ? OR kind IN (\'fichaje\', \'venta\') AND club_id IS NOT NULL OR kind = \'retirada\') ORDER BY id DESC LIMIT ?',
    [clubId, clubId, limit],
  );
}

export function listClubs(db: Db) {
  const season = getUniverse(db)?.game_season ?? 0;
  return db.rows<{ id: number; name: string; short: string; city: string; country: string; colors: string | null; competition_id: number | null; reputation: number; budget: number; level: number; euro: number | null }>(
    `SELECT c.id, c.name, c.short, c.city, c.country, c.colors, c.competition_id, c.reputation, c.budget,
       (SELECT competition_id FROM comp_group g WHERE g.club_id = c.id AND g.season = ?) AS euro,
       (SELECT ROUND(AVG(ovr)) FROM (SELECT a.ovr FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ?
          WHERE p.club_id = c.id AND p.retired = 0 ORDER BY a.ovr DESC LIMIT 8)) AS level
     FROM club c ORDER BY c.competition_id IS NULL, c.competition_id, level DESC`,
    [season, season],
  );
}

export function home(db: Db) {
  const u = getUniverse(db);
  if (!u) return null;
  const clubId = u.user_club_id;
  if (!clubId) return { universe: u, club: null };
  const club = db.rows<{ id: number; name: string; short: string; colors: string | null; chemistry: number; competition_id: number; comp: string }>(
    'SELECT c.id, c.name, c.short, c.colors, c.chemistry, c.competition_id, k.name AS comp FROM club c JOIN competition k ON k.id = c.competition_id WHERE c.id = ?',
    [clubId],
  )[0]!;
  const table = standings(db, u.game_season, club.competition_id);
  const pos = table.findIndex((r) => r.club_id === clubId) + 1;
  const games = db.rows<GameListRow>(GAME_LIST_SQL + ' WHERE g.season = ? AND (g.home_id = ? OR g.away_id = ?) ORDER BY g.day', [u.game_season, clubId, clubId]);
  const next = games.find((g) => g.status === 'pendiente') ?? null;
  const last = games.filter((g) => g.status === 'jugado').slice(-5).reverse();
  const nextDay = db.rows<{ d: number | null }>("SELECT MIN(day) AS d FROM game WHERE season = ? AND status = 'pendiente'", [u.game_season])[0]?.d ?? null;
  // v0.16: con el nombre de la competición y si es una de las tuyas (las demás, solo si quieres verlas).
  const myComps = new Set(clubCompetitions(db, clubId, u.game_season));
  const result = db.rows<{ competition_id: number; comp: string; champion: string | null; first: string | null }>(
    `SELECT r.competition_id, m.name AS comp, c1.name AS champion, c2.name AS first FROM season_result r JOIN competition m ON m.id = r.competition_id
     LEFT JOIN club c1 ON c1.id = r.champion_id LEFT JOIN club c2 ON c2.id = r.regular_first_id WHERE r.season = ? ORDER BY r.competition_id`,
    [u.game_season],
  ).map((r) => ({ ...r, mine: myComps.has(r.competition_id) }));
  // v0.16: balance en la competición europea (fase de grupos y eliminatorias jugadas).
  const eg = db.rows<{ c: number; grp: string; name: string; short: string | null }>(
    'SELECT k.competition_id AS c, k.grp, m.name, m.short FROM comp_group k JOIN competition m ON m.id = k.competition_id WHERE k.club_id = ? AND k.season = ?', [clubId, u.game_season])[0];
  let euro: { comp: string; w: number; l: number; pos: number | null; groupSize: number } | null = null;
  if (eg) {
    const gs = groupStandings(db, u.game_season, eg.c, eg.grp);
    const all = games.filter((g) => g.competition_id === eg.c && g.status === 'jugado' && g.home_pts !== null);
    const won = (g: GameListRow) => (g.home_id === clubId ? g.home_pts! > g.away_pts! : g.away_pts! > g.home_pts!);
    euro = { comp: eg.short ?? eg.name, w: all.filter(won).length, l: all.filter((g) => !won(g)).length, pos: all.some((g) => g.stage === 'grupos') ? gs.findIndex((r) => r.club_id === clubId) + 1 : null, groupSize: gs.length };
  }
  // v0.18: patrocinadores sin firmar esta temporada (se eligen en Inicio o en Club › Finanzas).
  const spRaw = db.rows<{ value: string }>('SELECT value FROM settings WHERE key = ?', [`sponsors.${u.game_season}.${clubId}`])[0]?.value;
  const sponsorPending = u.phase !== 'fin' && !(spRaw && (JSON.parse(spRaw) as { locked: boolean }).locked);
  // v0.33: comparación rápida con el próximo rival: balance y diferencia si está en tu liga, y la media de los 8 mejores.
  const rival = next ? (next.home_id === clubId ? next.away_id : next.home_id) : null;
  const top8 = (id: number) => Number(db.rows<{ m: number | null }>('SELECT AVG(ovr) AS m FROM (SELECT a.ovr FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ? WHERE p.club_id = ? AND p.retired = 0 AND p.injury_games <= 0 ORDER BY a.ovr DESC LIMIT 8)', [u.game_season, id])[0]?.m ?? 0);
  const row = (id: number) => table.find((r) => r.club_id === id);
  const duel: { label: string; a: string; b: string; pct: number }[] = [];
  let rivalPos: { pos: number; w: number; l: number } | null = null;
  const rv = next ? rivalryOf(db, next.home_id, next.away_id) : null;
  if (rival) {
    const n1 = (x: number, sign = false) => `${sign && x > 0 ? '+' : ''}${x.toFixed(1).replace('.', ',').replace('-', '−')}`;
    const a = row(clubId);
    const b = row(rival);
    const bar = (x: number) => Math.round(Math.max(8, Math.min(92, x)));
    if (b) rivalPos = { pos: table.indexOf(b) + 1, w: b.w, l: b.l };
    if (a && b && a.w + a.l > 0 && b.w + b.l > 0) {
      const pa = a.w / (a.w + a.l);
      const pb = b.w / (b.w + b.l);
      duel.push({ label: 'Balance', a: `${a.w}-${a.l}`, b: `${b.w}-${b.l}`, pct: bar(pa + pb ? (100 * pa) / (pa + pb) : 50) });
      const da = (a.pf - a.pa) / (a.w + a.l);
      const db2 = (b.pf - b.pa) / (b.w + b.l);
      duel.push({ label: 'Diferencia por partido', a: n1(da, true), b: n1(db2, true), pct: bar(50 + 1.6 * (da - db2)) });
    }
    const la = top8(clubId);
    const lb = top8(rival);
    if (la && lb) duel.push({ label: 'Media de los 8 mejores', a: n1(la), b: n1(lb), pct: bar(50 + 3.5 * (la - lb)) });
  }
  return {
    universe: u, club, position: pos, table, next, last, nextDay, result, euro, sponsorPending, duel, rivalPos, rivalry: rv?.level ? rv : null,
    rival: rival ? db.rows<{ id: number; short: string; colors: string | null }>('SELECT id, short, colors FROM club WHERE id = ?', [rival])[0] ?? null : null,
    star: hotPlayer(db, clubId, u.game_season),
    round: leagueRoundPlayed(db, u.game_season),
    nextDate: next ? dateOfDay(u.game_season, next.day) : null,
    today: u.game_day ? dateOfDay(u.game_season, u.game_day) : null,
  };
}

/** v0.35: el jugador de tu equipo que mejor está (nota de sus últimos partidos), para la portada. */
function hotPlayer(db: Db, clubId: number, season: number) {
  const gs = db.rows<{ id: number }>("SELECT id FROM game WHERE season = ? AND status = 'jugado' AND (home_id = ? OR away_id = ?) ORDER BY day DESC, id DESC LIMIT 5", [season, clubId, clubId]).map((x) => x.id);
  if (gs.length < 2) return null;
  const r = db.rows<{ id: number; name: string; nat: string; by: number; pos: string; origin: string; ovr: number; n: number; pts: number; reb: number; ast: number; val: number }>(
    `SELECT p.id, p.name, p.nationality AS nat, p.birth_year AS by, p.pos1 AS pos, p.origin, a.ovr, COUNT(*) AS n, AVG(b.pts) AS pts, AVG(b.orb + b.drb) AS reb, AVG(b.ast) AS ast,
       AVG(b.pts + b.orb + b.drb + b.ast + b.stl + b.blk + b.fd - (b.fga2 + b.fga3 - b.fgm2 - b.fgm3) - (b.fta - b.ftm) - b.tov - b.blka - b.pf) AS val
     FROM game_player_box b JOIN player p ON p.id = b.player_id JOIN player_attributes a ON a.player_id = p.id AND a.season = ?
     WHERE b.game_id IN (${gs.join(',')}) AND b.club_id = ? AND p.club_id = ? GROUP BY p.id HAVING COUNT(*) >= 2 ORDER BY val DESC LIMIT 1`, [season, clubId, clubId])[0];
  return r ? { ...r, age: season - r.by } : null;
}

export interface GameListRow {
  id: number; season: number; day: number; stage: string; competition_id: number; home_id: number; away_id: number;
  home: string; away: string; home_short: string; away_short: string; home_pts: number | null; away_pts: number | null;
  ot: number; status: string; series_id: number | null; round: number | null; crowd?: number | null; home_colors?: string | null; away_colors?: string | null;
}
const GAME_LIST_SQL = `SELECT g.id, g.season, g.day, g.stage, g.competition_id, g.home_id, g.away_id, h.name AS home, a.name AS away,
  h.short AS home_short, a.short AS away_short, h.colors AS home_colors, a.colors AS away_colors, g.home_pts, g.away_pts, g.ot, g.status, g.series_id, g.round, g.crowd, g.date AS gdate
  FROM game g JOIN club h ON h.id = g.home_id JOIN club a ON a.id = g.away_id`;

export function clubSchedule(db: Db, clubId: number, season: number): (GameListRow & { date: string | null })[] {
  return db.rows<GameListRow>(GAME_LIST_SQL + ' WHERE g.season = ? AND (g.home_id = ? OR g.away_id = ?) ORDER BY g.day', [season, clubId, clubId]).map((g) => ({ ...g, date: (g as { gdate?: string | null }).gdate ?? dateOfDay(season, g.day) }));
}

export function dayGames(db: Db, season: number, comp: number, day: number): GameListRow[] {
  return db.rows<GameListRow>(GAME_LIST_SQL + ' WHERE g.season = ? AND g.competition_id = ? AND g.day = ? ORDER BY g.id', [season, comp, day]);
}

export function compDays(db: Db, season: number, comp: number): { day: number; stage: string; played: number; total: number; round: number | null; date: string | null }[] {
  return db.rows<{ day: number; stage: string; played: number; total: number; round: number | null }>(
    "SELECT day, MIN(stage) AS stage, SUM(status = 'jugado') AS played, COUNT(*) AS total, MIN(round) AS round, MIN(date) AS gdate FROM game WHERE season = ? AND competition_id = ? GROUP BY day ORDER BY day",
    [season, comp],
  ).map((d) => ({ ...d, round: d.stage === 'regular' || d.stage === 'grupos' ? d.round : null, date: (d as { gdate?: string | null }).gdate ?? dateOfDay(season, d.day) }));
}

type PL = ReturnType<typeof playerLines>[number];
/** v0.24: suma las líneas de un jugador en varias competiciones (los porcentajes, ponderados por minutos). */
function mergeLines(ls: PL[]): PL {
  if (ls.length === 1) return ls[0]!;
  const out = { ...ls[0]! } as PL & Record<string, number>;
  const SUM = ['gp', 'gs', ...BOX_FIELDS, 'ows', 'dws', 'ws', 'va'] as const;
  for (const k of SUM) (out as Record<string, number>)[k] = ls.reduce((a, l) => a + Number((l as unknown as Record<string, number>)[k] ?? 0), 0);
  const sec = out.sec || 1;
  for (const k of ['usg', 'astPct', 'rebPct'] as const) {
    const xs = ls.filter((l) => l[k] !== null);
    (out as Record<string, unknown>)[k] = xs.length ? xs.reduce((a, l) => a + (l[k] ?? 0) * l.sec, 0) / Math.max(1, xs.reduce((a, l) => a + l.sec, 0)) : null;
  }
  const line = out as unknown as Line;
  out.ts = ts(line); out.efg = efg(line); out.pir = pir(line); out.tovPct = tovPct(line);
  out.ws40 = (out.ws * 2400) / sec;
  Object.assign(out, mergeOnCourt(ls));
  const wi = ls.filter((l) => l.imp !== null);
  const pi = wi.reduce((a, l) => a + l.impPoss, 0);
  for (const k of ['oimp', 'dimp', 'imp'] as const) out[k] = pi ? wi.reduce((a, l) => a + l[k]! * l.impPoss, 0) / pi : null;
  out.impPoss = pi;
  const ws2 = ls.filter((l) => l.sov !== null);
  const na = ws2.reduce((a, l) => a + l.fga2 + l.fga3, 0);
  out.sov = na ? ws2.reduce((a, l) => a + l.sov! * (l.fga2 + l.fga3), 0) / na : null;
  return out;
}

/** v0.24: competiciones en las que ha jugado un club esta temporada (para filtrar sus estadísticas). */
export function clubComps(db: Db, clubId: number, season: number) {
  return db.rows<{ id: number; short: string }>(
    "SELECT DISTINCT s.competition_id AS id, k.short FROM player_season_stats s JOIN competition k ON k.id = s.competition_id WHERE s.club_id = ? AND s.season = ? AND s.source = 'sim' ORDER BY s.competition_id",
    [clubId, season],
  );
}

export function squad(db: Db, clubId: number, season: number, filter: 'all' | 'liga' | 'po' | number = 'all') {
  const comp = compOfClub(db, clubId);
  // v0.24: por defecto, todas las competiciones juntas (antes solo la fase regular de la liga).
  const comps = clubComps(db, clubId, season);
  const parts: PL[] = filter === 'liga' ? playerLines(db, season, comp, 'regular', clubId)
    : filter === 'po' ? playerLines(db, season, comp, 'playoffs', clubId)
    : filter === 'all' ? comps.flatMap((c) => playerLines(db, season, c.id, 'all', clubId))
    : playerLines(db, season, filter, 'all', clubId);
  const byId = new Map<number, PL[]>();
  for (const l of parts) (byId.get(l.id) ?? byId.set(l.id, []).get(l.id)!).push(l);
  const lines = new Map([...byId].map(([id, ls]) => [id, mergeLines(ls)]));
  const grades = seasonGrades(db, season, { club: clubId, filter, comp });
  const players = db.rows<{ id: number; name: string; number: number | null; nationality: string; birth_year: number; youth: number; origin: string; height_cm: number; pos1: Pos; pos2: Pos | null; potential_est: number; ovr: number; morale: number; injury_games: number; injury: string | null; salary: number | null; until: number | null; wants_out: number; listed: number }>(
    `SELECT p.id, p.name, p.number, p.nationality, p.birth_year, p.youth, p.origin, a.*, p.height_cm, p.pos1, p.pos2, p.potential_est, a.ovr, p.morale, p.injury_games, p.injury, k.salary, k.until, p.wants_out, p.listed
     FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ? LEFT JOIN contract k ON k.player_id = p.id
     WHERE p.club_id = ? AND p.retired = 0 ORDER BY a.ovr DESC`,
    [season, clubId],
  );
  const club = db.rows<{ id: number; name: string; short: string; comp: string; competition_id: number; country: string; colors: string | null }>(
    'SELECT c.id, c.name, c.short, COALESCE(k.name, ?) AS comp, COALESCE(c.competition_id, ?) AS competition_id, c.country, c.colors FROM club c LEFT JOIN competition k ON k.id = c.competition_id WHERE c.id = ?',
    [COMP_INFO[comp]?.name ?? '', comp, clubId],
  )[0]!;
  // v0.26: equipo afiliado (NBA ↔ G League).
  const aff = gleagueAffiliates(db);
  const affId = aff.get(clubId) ?? [...aff.entries()].find(([, n]) => n === clubId)?.[0] ?? null;
  const affiliate = affId ? db.rows<{ id: number; name: string }>('SELECT id, name FROM club WHERE id = ?', [affId])[0] ?? null : null;
  return {
    club, season, cupo: cupoCounts(db, clubId), comps, filter, affiliate,
    players: players.map((p) => {
      const r = p as unknown as Record<string, number>;
      const attrs = Object.fromEntries(ATTR_KEYS.map((k) => [k, Number(r[k])])) as Attrs;
      const o: Record<string, unknown> = { id: p.id, name: p.name, number: p.number, nationality: p.nationality, birth_year: p.birth_year, youth: p.youth, origin: p.origin, height_cm: p.height_cm, pos1: p.pos1, pos2: p.pos2, potential_est: p.potential_est, ovr: p.ovr, morale: p.morale, injury_games: p.injury_games, injury: p.injury, salary: p.salary, until: p.until, wants_out: p.wants_out, listed: p.listed };
      return { ...(o as typeof p), age: season - p.birth_year, archetype: archetype(attrs, p.pos1, p.height_cm), line: lines.get(p.id) ?? null, grade: grades.get(p.id) ?? null };
    }),
  };
}

export function playerDetail(db: Db, id: number) {
  const u = getUniverse(db)!;
  const p = db.rows<Record<string, unknown>>(
    `SELECT p.*, c.name AS club, c.short AS club_short, c.competition_id, c.colors AS club_colors, y.name AS youth_club, tw.name AS two_way_club FROM player p LEFT JOIN club y ON y.id = p.youth LEFT JOIN club c ON c.id = p.club_id
     LEFT JOIN contract k ON k.player_id = p.id LEFT JOIN club tw ON tw.id = k.two_way WHERE p.id = ?`,
    [id],
  )[0];
  if (!p) throw new Error('Jugador no encontrado.');
  const attrRows = db.rows<Record<string, number>>('SELECT * FROM player_attributes WHERE player_id = ? ORDER BY season', [id]);
  const toAttrs = (r: Record<string, number>) => Object.fromEntries(ATTR_KEYS.map((k) => [k, r[k]])) as Attrs;
  // v0.26: un retirado sin atributos guardados (los agentes libres que se van) no rompe la ficha.
  const current = attrRows[attrRows.length - 1] ?? ({ ...Object.fromEntries(ATTR_KEYS.map((k) => [k, 40])), ovr: 0 } as Record<string, number>);
  const previous = attrRows.length > 1 ? attrRows[attrRows.length - 2]! : null;
  const attrs = toAttrs(current);
  const posOvr = POSITIONS.map((pos) => ({ pos, ovr: Math.max(1, overallAt(attrs, { height_cm: Number(p.height_cm) }, pos)) }));

  // Temporadas: una fila por temporada, competición, fase y club.
  const seasonsRows = db.rows<{ season: number; competition_id: number; stage: Stage; club_id: number }>(
    'SELECT DISTINCT season, competition_id, stage, club_id FROM player_season_stats WHERE player_id = ? ORDER BY season, stage DESC',
    [id],
  );
  const career = seasonsRows.map((s) => {
    const l = playerLines(db, s.season, s.competition_id, s.stage, s.club_id).find((x) => x.id === id)!;
    const comp = db.rows<{ short: string }>('SELECT short FROM competition WHERE id = ?', [s.competition_id])[0]!.short;
    const club = db.rows<{ name: string; short: string; colors: string | null }>('SELECT name, short, colors FROM club WHERE id = ?', [s.club_id])[0];
    return { season: s.season, comp, competition_id: s.competition_id, stage: s.stage, source: 'sim' as const, line: l, club_id: s.club_id, club: club?.name ?? '¿?', club_short: club?.short ?? '', club_colors: club?.colors ?? null };
  });
  // Trayectoria: cada movimiento registrado (fichajes, traspasos, cesiones, rescisiones, renovaciones).
  const moves = db.rows<{ season: number; day: number; kind: string; fee: number; from_club: number | null; to_club: number | null; from_name: string | null; to_name: string | null }>(
    `SELECT t.season, t.day, t.kind, t.fee, t.from_club, t.to_club, cf.name AS from_name, ct.name AS to_name FROM transfer t
     LEFT JOIN club cf ON cf.id = t.from_club LEFT JOIN club ct ON ct.id = t.to_club WHERE t.player_id = ? ORDER BY t.id`,
    [id],
  );
  const gameLog = db.rows<Record<string, unknown>>(
    `SELECT g.id AS game_id, g.day, g.stage, g.round, g.competition_id, k.short AS comp_short, g.home_id, g.away_id, g.home_pts, g.away_pts, h.short AS home_short, a.short AS away_short, b.*
     FROM game_player_box b JOIN game g ON g.id = b.game_id JOIN club h ON h.id = g.home_id JOIN club a ON a.id = g.away_id JOIN competition k ON k.id = g.competition_id
     WHERE b.player_id = ? AND g.season = ? ORDER BY g.day DESC`,
    [id, u.game_season],
  ).map((r) => {
    const line = { ...toLine({ ...r, gp: 1 }) };
    return { ...r, line, grade: gradeOf(line, current.ovr!, String(p.pos1), (Number(r.home_pts) - Number(r.away_pts)) * (Number(r.club_id) === Number(r.home_id) ? 1 : -1)) };
  });
  // Tendencias: reparto natural según atributos y reparto real de sus tiros esta temporada.
  const areaOf = (z: number) => (z === 0 ? 'rim' : z <= 3 ? 'paint' : z <= 8 ? 'mid' : 'three');
  const real: Record<string, number> = { rim: 0, paint: 0, mid: 0, three: 0 };
  for (const z of db.rows<{ zone: number; fga: number }>('SELECT zone, SUM(fga) AS fga FROM shot_zone_stats WHERE player_id = ? AND season = ? GROUP BY zone', [id, u.game_season])) real[areaOf(z.zone)]! += z.fga;
  const realTotal = Object.values(real).reduce((a, b) => a + b, 0);
  return {
    archetypes: archetypes(attrs, p.pos1 as Pos, Number(p.height_cm)),
    watched: db.rows('SELECT 1 FROM watch WHERE player_id = ?', [id]).length > 0,
    promise: promiseOf(db, id),
    mine: p.club_id !== null && Number(p.club_id) === u.user_club_id,
    awards: db.rows<{ season: number; competition_id: number; award: string; rank: number }>('SELECT season, competition_id, award, rank FROM award WHERE player_id = ? ORDER BY season DESC', [id]),
    /** v0.27: jugador del mes y veces MVP del partido. */
    months: db.rows<{ season: number; competition_id: number; month: string }>('SELECT season, competition_id, month FROM month_award WHERE player_id = ? ORDER BY season DESC, month DESC', [id]),
    gameMvps: db.rows<{ n: number }>('SELECT COUNT(*) AS n FROM game_mvp WHERE player_id = ?', [id])[0]?.n ?? 0,
    tendencies: { natural: shotTendencies(attrs, Number(p.height_cm)), real: realTotal ? Object.fromEntries(Object.entries(real).map(([k, v]) => [k, v / realTotal])) : null, shots: realTotal },
    player: p,
    season: u.game_season,
    day: u.game_day,
    age: u.game_season - Number(p.birth_year),
    ovr: current.ovr,
    prevOvr: previous?.ovr ?? null,
    attrs,
    prevAttrs: previous && sameScale(db, Number(previous.season), u.game_season) ? toAttrs(previous) : null,
    posOvr,
    career,
    moves,
    gameLog,
    /** v0.26: dónde fue elegido en el draft (si lo fue en esta partida). */
    draft: db.rows<{ season: number; pick: number; club: string; club_id: number }>('SELECT d.season, d.pick, c.name AS club, d.club_id FROM draft_pick d JOIN club c ON c.id = d.club_id WHERE d.player_id = ?', [id])[0] ?? null,
    /** v0.17: vínculos con clubes (leyenda o exjugador). */
    ties: tiesOf(db, id),
    /** v0.19: longevo (solo se ve desde los 32 años). */
    national: playerNational(db, id),
    marketing: playerAppeal(db, id, getUniverse(db)!.game_season),
    character: (() => {
      const t = db.rows<{ t: string | null; k: number }>('SELECT traits AS t, traits_known AS k FROM player WHERE id = ?', [id])[0];
      return knownTraits(t?.t ?? null, t?.k ?? 0);
    })(),
    longevo: (db.rows<{ l: number; b: number }>('SELECT longevity AS l, birth_year AS b FROM player WHERE id = ?', [id])[0] ?? { l: 0, b: 0 }),
    /** v0.16: por qué está en esa forma. */
    formWhy: formReasons(gameLog as unknown as FormGame[], current.ovr, Number(p.form ?? 0), {
      fatigue: Number(p.fatigue ?? 0), morale: Number(p.morale ?? 60), pos1: String(p.pos1), expMin: expInClub(pirContexts(db, getUniverse(db)!.game_season), p.club_id === null ? null : Number(p.club_id), current.ovr, String(p.pos1)),
      seasonMpg: gameLog.length ? gameLog.reduce((a, r) => a + Number((r as Record<string, unknown>).sec ?? 0), 0) / 60 / gameLog.length : null,
    }),
    shotSeasons: db.rows<{ season: number }>('SELECT DISTINCT season FROM shot_zone_stats WHERE player_id = ? ORDER BY season DESC', [id]).map((r) => r.season),
  };
}

/** Tiros por zona de un jugador y media de la liga en las mismas zonas. */
export function shotZones(db: Db, playerId: number, season: number, lastGames?: number) {
  let mine: { zone: number; fga: number; fgm: number }[];
  let comp: number;
  if (lastGames) {
    const games = db.rows<{ id: number; competition_id: number }>(
      'SELECT g.id, g.competition_id FROM game_player_box b JOIN game g ON g.id = b.game_id WHERE b.player_id = ? AND g.season = ? ORDER BY g.day DESC LIMIT ?',
      [playerId, season, lastGames],
    );
    comp = games[0]?.competition_id ?? COMP.ACB;
    const acc = new Map<number, { zone: number; fga: number; fgm: number }>();
    for (const g of games) for (const s of decodeShots(db, g.id)) {
      if (s.player !== playerId) continue;
      const z = acc.get(s.zone) ?? acc.set(s.zone, { zone: s.zone, fga: 0, fgm: 0 }).get(s.zone)!;
      z.fga++;
      if (s.made) z.fgm++;
    }
    mine = [...acc.values()];
  } else {
    mine = db.rows('SELECT zone, SUM(fga) AS fga, SUM(fgm) AS fgm FROM shot_zone_stats WHERE player_id = ? AND season = ? GROUP BY zone', [playerId, season]);
    comp = db.rows<{ c: number }>('SELECT competition_id AS c FROM shot_zone_stats WHERE player_id = ? AND season = ? LIMIT 1', [playerId, season])[0]?.c ?? COMP.ACB;
  }
  const league = db.rows<{ zone: number; fga: number; fgm: number }>(
    'SELECT zone, SUM(fga) AS fga, SUM(fgm) AS fgm FROM shot_zone_stats WHERE season = ? AND competition_id = ? GROUP BY zone',
    [season, comp],
  );
  return { mine, league };
}

export interface Shot { player: number; x: number; y: number; zone: number; made: boolean; assisted: boolean; blocked: boolean; period: number }
export function decodeShots(db: Db, gameId: number): Shot[] {
  const row = db.rows<{ data: Uint8Array }>('SELECT data FROM game_shots WHERE game_id = ?', [gameId])[0];
  if (!row) return [];
  const bytes = new Uint8Array(row.data);
  const a = new Int32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4);
  const out: Shot[] = [];
  for (let i = 0; i < a.length; i += 4) {
    const k = a[i + 3]!;
    out.push({ player: a[i]!, x: a[i + 1]!, y: a[i + 2]!, zone: k & 15, made: !!(k & 16), assisted: !!(k & 32), blocked: !!(k & 64), period: k >> 8 });
  }
  return out;
}

const gradeOf = (l: Line, ovr: number, pos1: string, margin: number) => gameGrade(l as unknown as GradeLine, ovr, pos1, margin);
/** v0.33: nota media de la temporada (y de los últimos 5 partidos) de un jugador o de todos los de un club. */
export function seasonGrades(db: Db, season: number, w: { player?: number; club?: number; filter?: 'all' | 'liga' | 'po' | number; comp?: number }) {
  const cond: string[] = [];
  const args: (number | string)[] = [season, season];
  if (w.player !== undefined) { cond.push('b.player_id = ?'); args.push(w.player); }
  if (w.club !== undefined) { cond.push('b.club_id = ?'); args.push(w.club); }
  if (w.filter === 'liga' || w.filter === 'po') { cond.push('g.competition_id = ? AND g.stage = ?'); args.push(w.comp ?? 1, w.filter === 'liga' ? 'regular' : 'playoffs'); }
  else if (typeof w.filter === 'number') { cond.push('g.competition_id = ?'); args.push(w.filter); }
  const by = new Map<number, { g: Grade | null; sec: number }[]>();
  for (const r of db.rows<Record<string, number | string>>(
    `SELECT b.*, p.pos1, COALESCE(a.ovr, 65) AS ovr, g.home_id, g.home_pts, g.away_pts FROM game_player_box b JOIN game g ON g.id = b.game_id JOIN player p ON p.id = b.player_id
     LEFT JOIN player_attributes a ON a.player_id = p.id AND a.season = ? WHERE g.season = ?${cond.map((c) => ` AND ${c}`).join('')} ORDER BY g.day DESC`,
    args,
  )) {
    const margin = (Number(r.home_pts) - Number(r.away_pts)) * (r.club_id === r.home_id ? 1 : -1);
    const id = Number(r.player_id);
    (by.get(id) ?? by.set(id, []).get(id)!).push({ g: gameGrade(r as unknown as GradeLine, Number(r.ovr), String(r.pos1), margin), sec: Number(r.sec) });
  }
  return new Map([...by].map(([id, gs]) => [id, { season: avgGrade(gs), last5: avgGrade(gs.filter((x) => x.g).slice(0, 5)) }]));
}

export function gameDetail(db: Db, id: number) {
  const g = db.rows<GameListRow & { comp: string }>(GAME_LIST_SQL.replace('FROM game g', ', k.short AS comp FROM game g JOIN competition k ON k.id = g.competition_id') + ' WHERE g.id = ?', [id])[0] as (GameListRow & { comp: string; date?: string | null }) | undefined;
  if (!g) throw new Error('Partido no encontrado.');
  g.date = (g as { gdate?: string | null }).gdate ?? dateOfDay(g.season, g.day);
  const teams = db.rows<Record<string, number>>('SELECT * FROM game_team_box WHERE game_id = ?', [id]);
  const players = db.rows<Record<string, unknown>>(
    'SELECT b.*, p.name, p.number, p.pos1, COALESCE(a.ovr, 65) AS ovr FROM game_player_box b JOIN player p ON p.id = b.player_id LEFT JOIN player_attributes a ON a.player_id = p.id AND a.season = ? WHERE b.game_id = ? ORDER BY b.gs DESC, b.sec DESC',
    [g.season, id],
  ).map((r) => ({ id: Number(r.player_id), club_id: Number(r.club_id), name: String(r.name), number: r.number as number | null, pos1: String(r.pos1), gs: Number(r.gs), ovr: Number(r.ovr), line: toLine({ ...r, gp: 1 }) }))
    // v0.33: nota del partido (grade.ts).
    .map((r) => ({ ...r, grade: gradeOf(r.line, r.ovr, r.pos1, (Number(g.home_pts ?? 0) - Number(g.away_pts ?? 0)) * (r.club_id === g.home_id ? 1 : -1)) }));
  const pbpRow = db.rows<{ data: Uint8Array }>('SELECT data FROM game_pbp WHERE game_id = ?', [id])[0];
  const pbp = pbpRow ? (JSON.parse(strFromU8(inflateSync(new Uint8Array(pbpRow.data)))) as number[][]) : null;
  const names: Record<number, string> = {};
  if (pbp) {
    for (const p of players) names[p.id] = p.name;
    const ids = [...new Set(pbp.flatMap((e) => [e[4]!, e[5]!]).filter((x) => x > 0 && !names[x]))];
    if (ids.length) for (const r of db.rows<{ id: number; name: string }>(`SELECT id, name FROM player WHERE id IN (${ids.join(',')})`)) names[r.id] = r.name;
  }
  let series: Record<string, unknown> | null = null;
  if (g.series_id) series = db.rows('SELECT * FROM playoff_series WHERE id = ?', [g.series_id])[0] ?? null;
  return {
    game: g,
    teams: teams.map((t) => ({ club_id: t.club_id!, poss: t.poss!, line: toLine({ ...t, gp: 1 }) })),
    players,
    shots: decodeShots(db, id),
    pbp,
    names,
    series,
    // v0.27: MVP del partido.
    mvp: db.rows<{ player_id: number; name: string; value: number }>('SELECT m.player_id, p.name, m.value FROM game_mvp m JOIN player p ON p.id = m.player_id WHERE m.game_id = ?', [id])[0] ?? null,
  };
}

export function leagueTable(db: Db, season: number, comp: number) {
  const table: StandingRow[] = standings(db, season, comp);
  const { teams } = teamTotals(db, season, comp, 'regular');
  return table.map((r) => {
    const t = teams.get(r.club_id);
    return { ...r, ortg: t ? ortg(t) : null, drtg: t ? drtg(t) : null, pace: t ? pace(t) : null, ff: t ? fourFactors(t) : null };
  });
}

export function playoffs(db: Db, season: number, comp: number) {
  return db.rows<{ id: number; round: number; slot: number; high: string; low: string; high_id: number; low_id: number; high_seed: number; low_seed: number; high_wins: number; low_wins: number; winner_id: number | null; best_of: number }>(
    `SELECT s.*, h.name AS high, l.name AS low FROM playoff_series s JOIN club h ON h.id = s.high_id JOIN club l ON l.id = s.low_id
     WHERE s.season = ? AND s.competition_id = ? ORDER BY s.round, s.slot`,
    [season, comp],
  );
}

export function history(db: Db) {
  return db.rows<{ season: number; competition: string; champion: string | null; runner_up: string | null; first: string | null }>(
    `SELECT r.season, k.name AS competition, c1.name AS champion, c2.name AS runner_up, c3.name AS first FROM season_result r
     JOIN competition k ON k.id = r.competition_id LEFT JOIN club c1 ON c1.id = r.champion_id LEFT JOIN club c2 ON c2.id = r.runner_up_id
     LEFT JOIN club c3 ON c3.id = r.regular_first_id ORDER BY r.season DESC, r.competition_id`,
  );
}

/** Resumen de una competición: grupos (Europa), cruces y campeón. */
export function competitionView(db: Db, season: number, comp: number) {
  const groups: Record<string, StandingRow[]> = {};
  for (const g of db.rows<{ grp: string }>('SELECT DISTINCT grp FROM comp_group WHERE season = ? AND competition_id = ? ORDER BY grp', [season, comp])) {
    groups[g.grp] = groupStandings(db, season, comp, g.grp);
  }
  const champion = db.rows<{ champion: string | null; runner: string | null }>(
    'SELECT c1.name AS champion, c2.name AS runner FROM season_result r LEFT JOIN club c1 ON c1.id = r.champion_id LEFT JOIN club c2 ON c2.id = r.runner_up_id WHERE r.season = ? AND r.competition_id = ?',
    [season, comp],
  )[0] ?? null;
  const games = db.rows<{ series_id: number; id: number; home_id: number; home_pts: number | null; away_pts: number | null; status: string; day: number }>(
    'SELECT series_id, id, home_id, home_pts, away_pts, status, day FROM game WHERE season = ? AND competition_id = ? AND series_id IS NOT NULL ORDER BY day',
    [season, comp],
  );
  const series = playoffs(db, season, comp).map((s) => ({ ...s, games: games.filter((g) => g.series_id === s.id) }));
  // v0.17: formato real (rondas con nombre, grupos de octavos de la Champions y cortes de cada clasificación).
  const v3 = comp >= 4 && euroV3(season);
  const g2 = v3 ? phase2Groups(db, season, comp) : null;
  if (g2) for (const k of Object.keys(g2)) groups[k] = groupStandings(db, season, comp, k);
  const nRounds = v3 ? ROUNDS_V3[comp]! : 3;
  const rounds = Array.from({ length: nRounds }, (_, i) => ({ round: i + 1, name: v3 ? roundNameV3(comp, i + 1) : (['Cuartos', 'Semifinales', 'Final'][i] ?? '') }));
  const cut = (g: string) => (!v3 ? { ok: 4, mid: 0 } : comp === 4 ? { ok: 6, mid: 10 } : comp === 5 ? { ok: 4, mid: 0 } : g >= 'I' ? { ok: 2, mid: 0 } : { ok: 1, mid: 3 });
  const cuts = Object.fromEntries(Object.keys(groups).map((g) => [g, cut(g)]));
  const desc = !v3 ? null : comp === 4
    ? 'Liga de 20 a doble vuelta (38 jornadas, martes y jueves). Del 1º al 6º, a cuartos; del 7º al 10º, play-in. Cuartos al mejor de 5 y Final Four a partido único.'
    : comp === 5
      ? '32 equipos en 4 grupos de 8 a doble vuelta (14 jornadas). Los 4 primeros de cada grupo, a octavos. Octavos, cuartos, semifinales y final al mejor de 3.'
      : '32 equipos en 8 grupos de 4 (6 jornadas). Los primeros, directos a los grupos de octavos (I-L); segundos y terceros, play-in al mejor de 3. Los 2 primeros de cada grupo de octavos, a cuartos (al mejor de 3) y Final Four.';
  // v0.27: sede (Copa del Rey).
  const hostId = getSetting(db, `host.${comp}.${season}`);
  const host = hostId ? db.rows<{ name: string; city: string }>('SELECT name, city FROM club WHERE id = ?', [Number(hostId)])[0] ?? null : null;
  return { comp, info: COMP_INFO[comp]!, groups, series, champion, rounds, cuts, desc, host };
}

/** Competiciones en las que juega un club esta temporada (para el selector de Liga y la portada). */
export function clubCompetitions(db: Db, clubId: number, season: number): number[] {
  return db.rows<{ c: number }>(
    'SELECT DISTINCT competition_id AS c FROM game WHERE season = ? AND (home_id = ? OR away_id = ?) ORDER BY competition_id',
    [season, clubId, clubId],
  ).map((r) => r.c);
}

/** Despacho del club: entrenamiento, instalaciones, ojeadores, cupos y cantera. */
export function office(db: Db, clubId: number) {
  const u = getUniverse(db)!;
  const c = db.rows<{ id: number; name: string; cash: number; facilities: number; scouting: number; colors: string | null; academy: number }>(
    'SELECT id, name, cash, facilities, scouting, colors, academy FROM club WHERE id = ?',
    [clubId],
  )[0]!;
  const ncaa = new Map(ncaaOffers(db).map((o) => [o.pid, o.school]));
  const youth = db.rows<{ id: number; name: string; nationality: string; birth_year: number; height_cm: number; pos1: Pos; pos2: Pos | null; potential_est: number; ovr: number; youth_since: number | null }>(
    `SELECT p.id, p.name, p.nationality, p.birth_year, p.height_cm, p.pos1, p.pos2, p.potential_est, a.ovr, p.youth_since
     FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ?
     WHERE p.youth = ? AND p.retired = 0 ORDER BY p.potential_est DESC`,
    [u.game_season, clubId],
  ).map((y) => {
    const age = u.game_season - y.birth_year;
    const cupo = cupoOf(y.nationality);
    // Temporadas que le faltan para ser jugador de formación (solo comunitarios; null si no aplica).
    const toLocal = cupo === 'COM' && y.youth_since !== null ? Math.max(0, 3 - (u.game_season - y.youth_since)) : null;
    return { ...y, age, category: youthCategory(age), toLocal: toLocal !== null && age + toLocal <= 21 ? toLocal : null, ncaa: ncaa.get(y.id) ?? null, leaves: YOUTH_LEAVE_AGE - age };
  });
  return {
    club: c,
    season: u.game_season,
    training: getTraining(db, clubId),
    cupo: cupoCounts(db, clubId),
    roster: db.rows<{ n: number }>('SELECT COUNT(*) AS n FROM player WHERE club_id = ? AND retired = 0', [clubId])[0]!.n,
    upgrade: {
      facilities: c.facilities < 5 ? upgradeCost('facilities', c.facilities) : null,
      scouting: c.scouting < 5 ? upgradeCost('scouting', c.scouting) : null,
      academy: (c.academy || 2) < 5 ? academyCost(c.academy || 2) : null,
    },
    academy: { level: c.academy || 2, label: ACADEMY_LABEL[c.academy || 2] },
    scoutError: scoutNoise(c.scouting),
    youth,
  };
}

/** Informe previo de un partido: cómo llegan los dos equipos, sus mejores jugadores y cómo juegan. */
export function preview(db: Db, gameId?: number) {
  const u = getUniverse(db)!;
  const g = gameId
    ? db.rows<GameListRow>(GAME_LIST_SQL + ' WHERE g.id = ?', [gameId])[0]
    : db.rows<GameListRow>(GAME_LIST_SQL + " WHERE g.season = ? AND g.status = 'pendiente' AND (g.home_id = ? OR g.away_id = ?) ORDER BY g.day, g.competition_id LIMIT 1", [u.game_season, u.user_club_id, u.user_club_id])[0];
  if (!g) return null;
  const team = (clubId: number) => {
    const comp = compOfClub(db, clubId);
    // Muestra: su liga (o su competición europea si es extranjero), toda la temporada.
    const stage: Stage = 'all';
    const { teams, league } = teamTotals(db, u.game_season, comp, stage);
    const t = teams.get(clubId);
    const lg = [...teams.values()];
    const lgAvg = (f: (x: TeamTotals) => number | null) => {
      const xs = lg.map(f).filter((x): x is number => x !== null);
      return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
    };
    const lines = playerLines(db, u.game_season, comp, stage, clubId);
    const roster = db.rows<{ id: number; name: string; pos1: Pos; pos2: Pos | null; height_cm: number; ovr: number; injury_games: number; injury: string | null; nationality: string; birth_year: number; origin: string } & Record<string, number>>(
      `SELECT p.id, p.name, p.pos1, p.pos2, p.height_cm, p.injury_games, p.injury, p.nationality, p.birth_year, p.origin, a.* FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ?
       WHERE p.club_id = ? AND p.retired = 0 ORDER BY a.ovr DESC`,
      [u.game_season, clubId],
    );
    const byId = new Map(roster.map((r) => [r.id, r]));
    const per = (l: PlayerLine, k: 'pts' | 'ast') => (l.gp ? l[k] / l.gp : 0);
    const rebPg = (l: PlayerLine) => (l.gp ? (l.orb + l.drb) / l.gp : 0);
    const played = lines.filter((l) => l.gp >= 1 && byId.has(l.id));
    const top = (played.length >= 3
      ? [...played].sort((a, b) => b.pir / b.gp - a.pir / a.gp).slice(0, 3).map((l) => l.id)
      : roster.slice(0, 3).map((r) => r.id)
    ).map((id) => {
      const r = byId.get(id)!;
      const l = lines.find((x) => x.id === id) ?? null;
      const attrs = Object.fromEntries(ATTR_KEYS.map((k) => [k, Number(r[k])])) as Attrs;
      return {
        id, name: r.name, pos1: r.pos1, ovr: r.ovr, nationality: r.nationality, age: u.game_season - r.birth_year, origin: r.origin,
        archetype: archetype(attrs, r.pos1, r.height_cm).label,
        gp: l?.gp ?? 0, pts: l ? per(l, 'pts') : null, reb: l ? rebPg(l) : null, ast: l ? per(l, 'ast') : null, ts: l?.ts ?? null, injured: r.injury_games > 0,
      };
    });
    // v0.16: quinteto inicial probable: los titulares fijos (si los hay) y, en cada puesto libre, el que mejor rinde ahí.
    const fixed = new Map(db.rows<{ player_id: number; slot: number }>('SELECT player_id, slot FROM lineup WHERE club_id = ? AND slot IS NOT NULL', [clubId]).map((x) => [x.slot, x.player_id]));
    const avail = roster.filter((r) => r.injury_games <= 0);
    const used = new Set<number>();
    const five: ({ id: number; name: string; pos: Pos; ovr: number } | null)[] = POSITIONS.map(() => null);
    POSITIONS.forEach((pos, k) => { const id = fixed.get(k); const r = id !== undefined ? avail.find((x) => x.id === id) : undefined; if (r) { five[k] = { id: r.id, name: r.name, pos, ovr: r.ovr }; used.add(r.id); } });
    const pairs: { r: (typeof avail)[number]; k: number; v: number }[] = [];
    for (const r of avail) {
      const attrs = Object.fromEntries(ATTR_KEYS.map((k) => [k, Number(r[k])])) as Attrs;
      POSITIONS.forEach((pos, k) => pairs.push({ r, k, v: overallAt(attrs, r, pos) - naturalPenalty({ pos1: r.pos1, pos2: r.pos2 }, pos) }));
    }
    for (const x of pairs.sort((a, b) => b.v - a.v)) if (!five[x.k] && !used.has(x.r.id)) { five[x.k] = { id: x.r.id, name: x.r.name, pos: POSITIONS[x.k]!, ovr: x.r.ovr }; used.add(x.r.id); }
    const leader = (f: (l: PlayerLine) => number) => {
      const l = [...played].sort((a, b) => f(b) - f(a))[0];
      return l ? { id: l.id, name: l.name, value: f(l) } : null;
    };
    const ff = t ? fourFactors(t) : null;
    const club = db.rows<{ id: number; name: string; short: string; colors: string | null }>('SELECT id, name, short, colors FROM club WHERE id = ?', [clubId])[0]!;
    const recent = db.rows<{ home_id: number; home_pts: number; away_pts: number }>(
      "SELECT home_id, home_pts, away_pts FROM game WHERE season = ? AND status = 'jugado' AND (home_id = ? OR away_id = ?) ORDER BY day DESC, id DESC LIMIT 5",
      [u.game_season, clubId, clubId],
    ).map((x) => ((x.home_id === clubId) === (x.home_pts > x.away_pts) ? 'G' : 'P'));
    const st = standings(db, u.game_season, comp);
    const pos = st.findIndex((r) => r.club_id === clubId);
    return {
      club,
      five,
      compName: COMP_INFO[comp]?.name ?? '',
      record: pos >= 0 ? { w: st[pos]!.w, l: st[pos]!.l, pos: pos + 1 } : null,
      recent,
      stats: t
        ? {
            ortg: ortg(t), drtg: drtg(t), pace: pace(t), efg: ff?.efg ?? null, tov: ff?.tov ?? null, orb: ff?.orb ?? null, ftr: ff?.ftr ?? null,
            threeRate: t.fga2 + t.fga3 > 0 ? t.fga3 / (t.fga2 + t.fga3) : null,
            ppg: t.gp ? t.pts / t.gp : null, oppg: t.gp ? t.opp.pts / t.gp : null,
          }
        : null,
      league: {
        ortg: lgAvg(ortg), drtg: lgAvg(drtg), pace: lgAvg(pace), threeRate: lgAvg((x) => (x.fga2 + x.fga3 > 0 ? x.fga3 / (x.fga2 + x.fga3) : null)),
        efg: lgAvg((x) => fourFactors(x).efg), tov: lgAvg((x) => fourFactors(x).tov), orb: lgAvg((x) => fourFactors(x).orb),
      },
      teamGames: league.teamGames,
      top,
      leaders: { pts: leader((l) => per(l, 'pts')), reb: leader(rebPg), ast: leader((l) => per(l, 'ast')) },
      injured: roster.filter((r) => r.injury_games > 0).map((r) => ({ id: r.id, name: r.name, games: r.injury_games, injury: r.injury })),
    };
  };
  const h2h = db.rows<{ id: number; home_id: number; home_pts: number; away_pts: number; day: number }>(
    "SELECT id, home_id, home_pts, away_pts, day FROM game WHERE season = ? AND status = 'jugado' AND ((home_id = ? AND away_id = ?) OR (home_id = ? AND away_id = ?)) ORDER BY day",
    [u.game_season, g.home_id, g.away_id, g.away_id, g.home_id],
  );
  // v0.21: lo que va a hacer el rival contra ti (plan de partido de la IA, ver club.ts aiGamePlan).
  const rivalPlan = (() => {
    const side = g.home_id === u.user_club_id ? 0 : g.away_id === u.user_club_id ? 1 : null;
    if (side === null) return [] as string[];
    const opp = side === 0 ? g.away_id : g.home_id;
    const [h, a] = matchTeams(db, g, u.game_season, u.user_club_id);
    const plan = (side === 0 ? a : h).tactics;
    const base = loadTeam(db, opp, u.game_season, g.competition_id).tactics;
    const out: string[] = [];
    const f = plan?.defense?.focus;
    if (f && f !== base?.defense?.focus) out.push(f === 'pintura' ? 'cerrará la pintura' : f === 'perimetro' ? 'saldrá fuerte a tus tiradores' : 'defenderá equilibrado');
    const sp = plan?.defense?.special;
    if (sp && sp.id !== base?.defense?.special?.id) out.push(`marcará a ${db.rows<{ name: string }>('SELECT name FROM player WHERE id = ?', [sp.id])[0]?.name ?? 'tu estrella'} (${MARKS[sp.mode].label.toLowerCase()})`);
    if (plan?.pace && plan.pace !== base?.pace && plan.pace === 'lento') out.push('bajará el ritmo para jugar menos posesiones');
    return out;
  })();
  // v0.43: el ambiente que se espera y lo que recuerda el entrenador rival del último cruce.
  const c = crowdOf(db, u.game_season, g, winPct(db, g.home_id, u.game_season));
  const crowd = { people: c.people, pct: c.pct, label: c.rivalry.label, why: c.rivalry.why, level: c.rivalry.level };
  const memory = (() => {
    const me = g.home_id === u.user_club_id ? g.home_id : g.away_id === u.user_club_id ? g.away_id : null;
    const last = me ? metBefore(db, g.home_id, g.away_id, u.game_season, 1)[0] : undefined;
    if (!me || !last) return null;
    const mine = last.home_id === me ? last.home_pts : last.away_pts, his = last.home_id === me ? last.away_pts : last.home_pts;
    const b = db.rows<{ name: string; pts: number; m3: number; a3: number }>('SELECT p.name, b.pts, b.fgm3 AS m3, b.fga3 AS a3 FROM game_player_box b JOIN player p ON p.id = b.player_id WHERE b.game_id = ? AND b.club_id = ? ORDER BY b.pts DESC', [last.id, me]);
    const m3 = b.reduce((a, x) => a + x.m3, 0), a3 = b.reduce((a, x) => a + x.a3, 0);
    const hurt = [m3 >= 11 && m3 / Math.max(1, a3) >= 0.37 ? `tus ${m3} triples` : null, b[0] && b[0].pts >= 17 ? `los ${b[0].pts} puntos de ${b[0].name}` : null].filter(Boolean).join(' y ');
    return { mine, his, hurt: hurt || null };
  })();
  return { crowd, memory, game: g, compName: COMP_INFO[g.competition_id]?.name ?? '', userSide: g.home_id === u.user_club_id ? 0 : g.away_id === u.user_club_id ? 1 : null, home: team(g.home_id), away: team(g.away_id), h2h, rivalPlan };
}

/** Análisis ofensivo y defensivo de un jugador en una temporada (todas las competiciones). */
export function playerAnalysis(db: Db, id: number, season: number) {
  const sums = db.rows<Record<string, number>>(`SELECT SUM(gp) AS gp, ${SUMS} FROM player_season_stats WHERE player_id = ? AND season = ? AND source = 'sim'`, [id, season])[0] ?? {};
  const line = toLine(sums);
  const lg = db.rows<Record<string, number>>(`SELECT SUM(gp) AS gp, ${SUMS} FROM player_season_stats WHERE season = ? AND source = 'sim' AND competition_id IN (1, 2)`, [season])[0] ?? {};
  const L = toLine(lg);
  const areaOf = (z: number) => (z === 0 ? 'aro' : z <= 3 ? 'pintura' : z <= 8 ? 'media' : 'triple');
  const area: Record<string, { fga: number; fgm: number; lga: number; lgm: number }> = { aro: { fga: 0, fgm: 0, lga: 0, lgm: 0 }, pintura: { fga: 0, fgm: 0, lga: 0, lgm: 0 }, media: { fga: 0, fgm: 0, lga: 0, lgm: 0 }, triple: { fga: 0, fgm: 0, lga: 0, lgm: 0 } };
  for (const z of db.rows<{ zone: number; fga: number; fgm: number }>('SELECT zone, SUM(fga) AS fga, SUM(fgm) AS fgm FROM shot_zone_stats WHERE player_id = ? AND season = ? GROUP BY zone', [id, season])) {
    area[areaOf(z.zone)]!.fga += z.fga;
    area[areaOf(z.zone)]!.fgm += z.fgm;
  }
  for (const z of db.rows<{ zone: number; fga: number; fgm: number }>('SELECT zone, SUM(fga) AS fga, SUM(fgm) AS fgm FROM shot_zone_stats WHERE season = ? GROUP BY zone', [season])) {
    area[areaOf(z.zone)]!.lga += z.fga;
    area[areaOf(z.zone)]!.lgm += z.fgm;
  }
  // Canastas asistidas: se leen los tiros de sus partidos de la temporada.
  let made = 0;
  let assisted = 0;
  let putbacks = 0;
  for (const g of db.rows<{ game_id: number }>('SELECT b.game_id FROM game_player_box b JOIN game g ON g.id = b.game_id WHERE b.player_id = ? AND g.season = ?', [id, season])) {
    for (const sh of decodeShots(db, g.game_id)) {
      if (sh.player !== id || !sh.made) continue;
      made++;
      if (sh.assisted) assisted++;
    }
  }
  void putbacks;
  const fga = line.fga2 + line.fga3;
  const min = line.sec / 60;
  const per36 = (x: number) => (min > 0 ? (x * 36) / min : null);
  const verdict = playerVerdict(db, id, season, line, L);
  const grades = seasonGrades(db, season, { player: id }).get(id) ?? null;
  // v0.23: la defensa se compara con los de su mismo puesto (liga ACB y Primera FEB) y se añade la nota de los
  // ojeadores (atributos defensivos), que no depende de la muestra.
  const pos = db.rows<{ pos1: Pos }>('SELECT pos1 FROM player WHERE id = ?', [id])[0]?.pos1 ?? 'SF';
  const lp = toLine(db.rows<Record<string, number>>(
    `SELECT SUM(s.gp) AS gp, ${SUMS.replace(/SUM\((\w+)\)/g, 'SUM(s.$1)')} FROM player_season_stats s JOIN player p ON p.id = s.player_id WHERE s.season = ? AND s.source = 'sim' AND s.competition_id IN (1, 2) AND p.pos1 = ?`,
    [season, pos],
  )[0] ?? {});
  const lp36 = (x: number) => (lp.sec ? (x * 36 * 60) / lp.sec : null);
  const scout = defenseScout(db, id, season, pos);
  return {
    verdict,
    grades,
    gp: line.gp,
    min,
    offense: {
      area,
      assistedShare: made ? assisted / made : null,
      ftRate: fga ? line.fta / fga : null,
      ptsPerShot: fga ? (line.pts - line.ftm) / fga : null,
      lgPtsPerShot: L.fga2 + L.fga3 ? (L.pts - L.ftm) / (L.fga2 + L.fga3) : null,
      tovPer36: per36(line.tov),
      astPer36: per36(line.ast),
      ptsPer36: per36(line.pts),
      astTov: line.tov ? line.ast / line.tov : null,
    },
    defense: {
      dfga: line.dfga,
      dfgm: line.dfgm,
      oppPct: line.dfga ? line.dfgm / line.dfga : null,
      lgOppPct: L.dfga ? L.dfgm / L.dfga : null,
      stlPer36: per36(line.stl),
      blkPer36: per36(line.blk),
      drbPer36: per36(line.drb),
      pfPer36: per36(line.pf),
      lgStl36: L.sec ? (L.stl * 36 * 60) / L.sec : null,
      lgBlk36: L.sec ? (L.blk * 36 * 60) / L.sec : null,
      lgDrb36: L.sec ? (L.drb * 36 * 60) / L.sec : null,
      pos,
      posStl36: lp36(lp.stl),
      posBlk36: lp36(lp.blk),
      posDrb36: lp36(lp.drb),
      posOppPct: lp.dfga ? lp.dfgm / lp.dfga : null,
      dfga36: per36(line.dfga),
      posDfga36: lp36(lp.dfga),
      scout,
    },
  };
}

const DEF_W: Record<Pos, [number, number, number, number]> = { PG: [0.55, 0.05, 0.05, 0.35], SG: [0.5, 0.1, 0.05, 0.35], SF: [0.4, 0.25, 0.1, 0.25], PF: [0.2, 0.4, 0.25, 0.15], C: [0.1, 0.4, 0.4, 0.1] };
/**
 * v0.23: nota defensiva de los ojeadores: mezcla de defensa exterior, interior, protección del aro y robo (las mismas
 * cuentas que usa el motor), con pesos según el puesto; y su percentil entre los de su puesto de la liga ACB.
 */
function defenseScout(db: Db, id: number, season: number, pos: Pos) {
  const score = (r: Record<string, number>, p: Pos) => {
    const a = Object.fromEntries(ATTR_KEYS.map((k) => [k, r[k]!])) as Attrs;
    const R = ratings(a, r.height_cm!, 0, r.wingspan_cm);
    const w = DEF_W[p];
    return w[0] * R.perD + w[1] * R.intD + w[2] * R.rimProt + w[3] * R.steal;
  };
  const me = db.rows<Record<string, number>>('SELECT a.*, p.height_cm, p.wingspan_cm FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ? WHERE p.id = ?', [season, id])[0];
  if (!me) return null;
  const mine = score(me, pos);
  const peers = db.rows<Record<string, number>>(
    'SELECT a.*, p.height_cm, p.wingspan_cm FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ? JOIN club c ON c.id = p.club_id WHERE c.competition_id = 1 AND p.retired = 0 AND p.pos1 = ?',
    [season, pos],
  ).map((r) => score(r, pos));
  const pct = peers.length ? peers.filter((x) => x < mine).length / peers.length : null;
  return { value: Math.round(mine), pct };
}

/**
 * v0.16: ¿aporta al equipo? Un veredicto directo con lo que hace en ataque (valoración por minuto frente a la
 * esperada por su media y puesto, acierto real frente a la liga), en defensa (acierto de su par frente a la liga,
 * robos y tapones) y el +/- del equipo con él en pista frente a sin él; y qué se puede hacer.
 */
function playerVerdict(db: Db, id: number, season: number, line: Line, L: Line) {
  const p = db.rows<{ pos1: string; club_id: number | null; ovr: number }>('SELECT p.pos1, p.club_id, a.ovr FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ? WHERE p.id = ?', [season, id])[0];
  if (!p || line.sec < 600) return null;
  const min = line.sec / 60;
  const fga = line.fga2 + line.fga3;
  const tsOf = (l: Line) => { const a = l.fga2 + l.fga3 + 0.44 * l.fta; return a > 0 ? l.pts / (2 * a) : null; };
  const ts = tsOf(line);
  const lgTs = tsOf(L);
  const pirMin = pir(line) / min;
  const usePerSec = (fga + 0.44 * line.fta + line.tov) / line.sec;
  const ctx = pirContexts(db, season);
  const expMin = expInClub(ctx, p.club_id, p.ovr, p.pos1, usePerSec);
  const off = pirMin / Math.max(0.05, expMin);
  const oppPct = line.dfga >= 25 ? line.dfgm / line.dfga : null;
  const lgOpp = L.dfga ? L.dfgm / L.dfga : null;
  const defDiff = oppPct !== null && lgOpp !== null ? lgOpp - oppPct : null; // > 0: su par mete menos
  const usage36 = ((fga + 0.44 * line.fta + line.tov) * 36) / min;
  // +/- con él en pista frente a sin él (partidos de su club esta temporada).
  let onOff: number | null = null;
  if (p.club_id !== null && min >= 150) {
    const g = db.rows<{ d: number | null; n: number }>(
      "SELECT SUM(CASE WHEN home_id = ? THEN home_pts - away_pts ELSE away_pts - home_pts END) AS d, COUNT(*) AS n FROM game WHERE season = ? AND status = 'jugado' AND (home_id = ? OR away_id = ?) AND id IN (SELECT game_id FROM game_player_box WHERE club_id = ?)",
      [p.club_id, season, p.club_id, p.club_id, p.club_id],
    )[0];
    const teamSec = Number(g?.n ?? 0) * 2400;
    const offSec = teamSec - line.sec;
    if (offSec > 1200) onOff = (line.pm * 2400) / line.sec - ((Number(g?.d ?? 0) - line.pm) * 2400) / offSec;
  }
  const tips: string[] = [];
  const pcs = (x: number) => `${Math.round(x * 100)} %`;
  if (defDiff !== null && defDiff >= 0.03) tips.push(`Defiende muy bien: su par mete un ${pcs(oppPct!)} (la liga, ${pcs(lgOpp!)}).${off < 0.85 ? ' Aunque en ataque aporte poco, merece minutos: ponle a defender al mejor rival de su puesto y que tire poco.' : ''}`);
  if (defDiff !== null && defDiff <= -0.04) tips.push(`Sufre en defensa: su par mete un ${pcs(oppPct!)} (la liga, ${pcs(lgOpp!)}). Evita que defienda al mejor rival.`);
  if (ts !== null && lgTs !== null && ts >= lgTs + 0.04 && usage36 < 14) tips.push(`Anota con mucha eficiencia (${pcs(ts)} de acierto real; la liga, ${pcs(lgTs)}) y tira poco: dale más balones (Jugar para, o sube sus tendencias de tiro).`);
  if (ts !== null && lgTs !== null && ts <= lgTs - 0.05 && usage36 >= 14) tips.push(`Tira mucho y con poco acierto (${pcs(ts)} de acierto real; la liga, ${pcs(lgTs)}): baja sus tendencias de tiro o dale menos el balón.`);
  // v0.33: de los mejores del equipo, pero le llegan pocos balones.
  const cx = p.club_id === null ? undefined : ctx.get(p.club_id);
  if (cx && min >= 100 && p.ovr >= 75 && ts !== null && lgTs !== null && ts >= lgTs - 0.02 && usePerSec / cx.use < 0.82 + 0.0386 * (p.ovr - 63) - 1.9 * (cx.teamExp - 0.43) - 0.25) {
    tips.push('Es de los mejores y le llegan pocos balones para su nivel: elígele en Táctica › «Jugar para», súbele el tiro en su plan o quítale balones a otro.');
  }
  if (line.fga3 >= 20 && line.fgm3 / line.fga3 < 0.3) tips.push(`Falla mucho de tres (${line.fgm3}/${line.fga3}): baja su tendencia de triples o cambia sus acciones de ataque.`);
  if ((line.tov * 36) / min >= 3.5) tips.push(`Pierde muchos balones (${((line.tov * 36) / min).toFixed(1).replace('.', ',')} por 36 minutos): menos aislamientos y pick and roll con él.`);
  if ((line.pf * 36) / min >= 6) tips.push('Comete muchas faltas: con él en pista el rival va antes al tiro libre.');
  if (onOff !== null && onOff >= 5) tips.push(`Con él en pista el equipo es ${Math.round(onOff)} puntos mejor por 40 minutos que sin él.`);
  if (onOff !== null && onOff <= -6) tips.push(`Con él en pista el equipo es ${Math.round(-onOff)} puntos peor por 40 minutos que sin él: revisa sus minutos o con quién juega (pestaña Quintetos).`);
  // v0.18: cada parte en desviaciones típicas de la liga y con menos peso cuanto menos muestra (antes casi todos
  // salían «Aporta mucho» o «Aporta poco» por el ruido de la defensa y del +/-). Ataque 50 %, defensa 30 %, +/- 20 %.
  const offZ = (off - 1) / 0.33;
  const defZ = defDiff !== null ? (defDiff / 0.065) * (line.dfga / (line.dfga + 150)) : 0;
  const onZ = onOff !== null ? (onOff / 8) * (min / (min + 600)) : 0;
  const score = 0.5 * offZ + 0.3 * defZ + 0.2 * onZ;
  const label = score >= 0.45 ? 'Aporta mucho' : score >= -0.45 ? 'Cumple' : 'Aporta poco';
  return { label, off, pirMin, expMin, ts, lgTs, oppPct, lgOpp, onOff, tips };
}

/** Evolución: media y grupos de atributos por temporada, y estadísticas básicas (sin las avanzadas, para ir rápido). */
export function playerEvolution(db: Db, id: number) {
  const p = db.rows<{ pos1: Pos; pos2: Pos | null; height_cm: number }>('SELECT pos1, pos2, height_cm FROM player WHERE id = ?', [id])[0]!;
  const attrs = db.rows<Record<string, number>>('SELECT * FROM player_attributes WHERE player_id = ? ORDER BY season', [id]).map((r) => {
    const a = Object.fromEntries(ATTR_KEYS.map((k) => [k, r[k]!])) as Attrs;
    const g = (keys: string[]) => keys.reduce((x, k) => x + a[k as keyof Attrs], 0) / keys.length;
    return {
      season: r.season!, ovr: r.ovr!,
      off: g(['drive', 'fin', 'sht2', 'sht3', 'ft', 'hdl', 'vis', 'pas', 'cre', 'post', 'offb', 'oreb']),
      def: g(['perd', 'intd', 'hlpd', 'ant', 'stl', 'blk', 'dreb', 'pnr', 'intim']),
      fis: g(['str', 'spd', 'agi', 'jmp', 'sta']),
    };
  });
  void p;
  const stats = db.rows<Record<string, number | string>>(
    `SELECT s.season, GROUP_CONCAT(DISTINCT c.short) AS clubs, SUM(s.gp) AS gp, ${BOX_FIELDS.map((f) => `SUM(s.${f}) AS ${f}`).join(', ')}
     FROM player_season_stats s JOIN club c ON c.id = s.club_id WHERE s.player_id = ? AND s.source = 'sim' GROUP BY s.season ORDER BY s.season DESC`,
    [id],
  ).map((r) => ({ season: Number(r.season), clubs: String(r.clubs), line: toLine(r as Record<string, number>) }));
  // v0.35: la temporada en la que cambió la escala no se compara con la anterior (la media sí).
  return { attrs: attrs.map((a, i) => ({ ...a, cut: i > 0 && !sameScale(db, attrs[i - 1]!.season, a.season) })), stats };
}

/** v0.35: por qué ha cambiado su media en las dos últimas temporadas. */
export function ratingWhy(db: Db, id: number) {
  return db.rows<{ season: number; kind: string; detail: string | null; delta: number; n: number; day: number }>(
    'SELECT season, kind, detail, SUM(delta) AS delta, COUNT(*) AS n, MAX(day) AS day FROM rating_log WHERE player_id = ? GROUP BY season, kind, detail HAVING SUM(delta) <> 0 ORDER BY season DESC, MAX(day) DESC, ABS(SUM(delta)) DESC LIMIT 14', [id]);
}
/** v0.35: impacto y tiro sobre lo esperado, con su puesto entre los que juegan de verdad en su liga (15 minutos o más). */
export function playerImpact(db: Db, id: number) {
  const s = getUniverse(db)!.game_season;
  const c = db.rows<{ c: number; season: number }>("SELECT competition_id AS c, season FROM player_season_stats WHERE player_id = ? AND season IN (?, ?) AND source = 'sim' GROUP BY season, competition_id ORDER BY season DESC, SUM(sec) DESC LIMIT 1", [id, s, s - 1])[0];
  if (!c) return null;
  const all = playerLines(db, c.season, c.c, 'all');
  const me = all.filter((l) => l.id === id).sort((a, b) => b.sec - a.sec)[0];
  if (!me || me.imp === null) return null;
  const pool = all.filter((l) => l.id !== id && l.imp !== null && l.sec / Math.max(1, l.gp) >= 900 && l.gp >= Math.max(3, me.gp * 0.4));
  const pct = (k: 'imp' | 'oimp' | 'dimp' | 'sov' | 'va') => { const v = me[k]; const xs = pool.map((l) => l[k]).filter((x): x is number => x !== null); return v === null || xs.length < 8 ? null : Math.round((100 * xs.filter((x) => x < v).length) / xs.length); };
  return {
    comp: db.rows<{ n: string }>('SELECT name AS n FROM competition WHERE id = ?', [c.c])[0]?.n ?? '', season: c.season, n: pool.length, few: me.impPoss < 400,
    rows: ([['imp', 'Impacto total'], ['oimp', 'En ataque'], ['dimp', 'En defensa'], ['sov', 'Tiro sobre lo esperado'], ['va', 'Victorias aportadas']] as const).map(([k, label]) => ({ key: k, label, v: me[k], pct: pct(k) })),
  };
}

/** Bandeja de entrada del club: mensajes con su enlace y cuántos quedan sin leer. */
export function inbox(db: Db, clubId: number, limit = 100) {
  const rows = db.rows<{ id: number; season: number; day: number; kind: string; text: string; read: number; action: string | null; player_id: number | null }>(
    'SELECT id, season, day, kind, text, read, action, player_id FROM news WHERE club_id = ? ORDER BY id DESC LIMIT ?',
    [clubId, limit],
  ).map((r) => ({ ...r, action: r.action ? (JSON.parse(r.action) as { type: string; id?: number }) : null }));
  // v0.37: en corto, con su categoría y lo del mismo día junto (newsview.ts).
  const short = newsRows(rows).map((r) => ({ ...r, date: dateOfDay(r.season, r.day) }));
  const unread = db.rows<{ n: number }>('SELECT COUNT(*) AS n FROM news WHERE club_id = ? AND read = 0', [clubId])[0]!.n;
  return { rows: short, unread };
}

export { SUMS };

/**
 * v0.27: reparto de los minutos de cada jugador por puesto en la temporada (partidos del motor completo, todas las
 * competiciones), en minutos y porcentaje.
 */
export function posMinutes(db: Db, clubId: number, season: number) {
  const acc = new Map<number, number[]>();
  for (const r of db.rows<{ player_id: number; pos_sec: string | null }>('SELECT player_id, pos_sec FROM player_onoff WHERE season = ? AND club_id = ? AND pos_sec IS NOT NULL', [season, clubId])) {
    const v = JSON.parse(r.pos_sec!) as number[];
    const a = acc.get(r.player_id) ?? [0, 0, 0, 0, 0];
    acc.set(r.player_id, a.map((x, i) => x + (v[i] ?? 0)));
  }
  const names = new Map(db.rows<{ id: number; name: string; pos1: string }>('SELECT id, name, pos1 FROM player WHERE club_id = ?', [clubId]).map((p) => [p.id, p]));
  return [...acc.entries()].filter(([id]) => names.has(id)).map(([id, v]) => {
    const tot = v.reduce((a, b) => a + b, 0);
    return { id, name: names.get(id)!.name, pos1: names.get(id)!.pos1, min: Math.round(tot / 60), pct: v.map((x) => (tot ? Math.round((100 * x) / tot) : 0)) };
  }).sort((a, b) => b.min - a.min);
}
