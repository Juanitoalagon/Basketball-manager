/**
 * v0.38: lo que ha pasado de verdad en los otros partidos del rival esta temporada: qué tiros le meten, qué puestos le hacen daño, quién
 * decide sus finales y cómo os fue la última vez. La previa y el plan de ataque lo usan junto a los atributos de las dos plantillas.
 */
import type { Db } from './schema';

export interface RivalForm {
  games: number;
  /** + si les hacen más daño de tres que de dos, frente a la liga (puntos por tiro, con prudencia si llevan pocos partidos). */
  lean: number;
  /** Porcentaje que le meten de tres y de dos, con su puesto en la liga (1 = el que mejor lo defiende). */
  three: { pct: number; rank: number; n: number } | null;
  two: { pct: number; rank: number; n: number } | null;
  /** Puntos por partido que le hacen los de cada puesto frente a lo normal en la liga; solo el que más le castiga y el que menos. */
  worstPos: { pos: string; pts: number; avg: number } | null;
  /** Quién decide sus finales igualados (con dato de esta temporada y la pasada, o por atributos si no hay). */
  late: { id: number; name: string; pts: number; gp: number; fgm: number; fga: number; est: boolean } | null;
  /** La última vez que jugasteis: el que más daño les hizo de los tuyos y el que más os hizo de los suyos. */
  last: { score: string; won: boolean; mine: { id: number; name: string; pts: number } | null; theirs: { id: number; name: string; pts: number } | null } | null;
}

const POS_PL: Record<string, string> = { PG: 'bases', SG: 'escoltas', SF: 'aleros', PF: 'ala-pívots', C: 'pívots' };
export const posPlural = (p: string) => POS_PL[p] ?? p;

/** Quién decide los finales igualados de un club (de los que están disponibles). */
export function lateOf(db: Db, club: number, season: number): RivalForm['late'] {
  const lateRow = db.rows<{ id: number; name: string; pts: number; gp: number; fgm: number; fga: number }>(
    `SELECT p.id, p.name, SUM(l.pts) AS pts, SUM(l.gp) AS gp, SUM(l.fgm) AS fgm, SUM(l.fga) AS fga FROM player_late l JOIN player p ON p.id = l.player_id
     WHERE p.club_id = ? AND l.season >= ? AND p.injury_games = 0 GROUP BY p.id ORDER BY SUM(l.pts) DESC LIMIT 1`, [club, season - 1])[0];
  let late: RivalForm['late'] = lateRow && lateRow.pts >= 8 && lateRow.gp >= 3 ? { ...lateRow, est: false } : null;
  if (!late) {
    const r = db.rows<{ id: number; name: string }>(
      `SELECT p.id, p.name FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ? WHERE p.club_id = ? AND p.retired = 0 AND p.youth = 0 AND p.injury_games = 0
       ORDER BY 0.45 * a.clutch + 0.3 * a.cre + 0.6 * a.ovr DESC LIMIT 1`, [season, club])[0];
    if (r) late = { ...r, pts: 0, gp: 0, fgm: 0, fga: 0, est: true };
  }
  return late;
}

export function rivalForm(db: Db, opp: number, me: number, season: number, comp: number): RivalForm {
  const allow = db.rows<{ club: number; g: number; m3: number; a3: number; m2: number; a2: number }>(
    `SELECT CASE WHEN t.club_id = g.home_id THEN g.away_id ELSE g.home_id END AS club, COUNT(*) AS g, SUM(t.fgm3) AS m3, SUM(t.fga3) AS a3, SUM(t.fgm2) AS m2, SUM(t.fga2) AS a2
     FROM game_team_box t JOIN game g ON g.id = t.game_id WHERE g.season = ? AND g.competition_id = ? GROUP BY 1`, [season, comp]).filter((r) => r.g >= 3);
  const mine = allow.find((r) => r.club === opp);
  const rank = (f: (r: (typeof allow)[number]) => number) => [...allow].sort((a, b) => f(a) - f(b)).findIndex((r) => r.club === opp) + 1;
  const p3 = (r: (typeof allow)[number]) => r.m3 / Math.max(1, r.a3), p2 = (r: (typeof allow)[number]) => r.m2 / Math.max(1, r.a2);
  // Lo que le hacen los de cada puesto (en todas las competiciones con partido completo).
  const pos = db.rows<{ pos: string; vs: number; pts: number; g: number }>(
    `SELECT p.pos1 AS pos, (CASE WHEN b.club_id = g.home_id THEN g.away_id ELSE g.home_id END = ?) AS vs, SUM(b.pts) AS pts, COUNT(DISTINCT b.game_id) AS g
     FROM game_player_box b JOIN game g ON g.id = b.game_id JOIN player p ON p.id = b.player_id WHERE g.season = ? AND g.competition_id = ? GROUP BY 1, 2`, [opp, season, comp]);
  const gOpp = mine?.g ?? 0;
  let worst: RivalForm['worstPos'] = null;
  if (gOpp >= 4) {
    const all = (v: number) => pos.filter((r) => r.vs === v).reduce((a, r) => a + r.pts, 0);
    const gAll = 2 * Math.max(1, ...pos.filter((r) => !r.vs).map((r) => r.g)) - gOpp;
    const level = all(1) / gOpp / Math.max(1, all(0) / Math.max(1, gAll));
    for (const k of Object.keys(POS_PL)) {
      const a = (pos.find((r) => r.vs && r.pos === k)?.pts ?? 0) / gOpp;
      const b = ((pos.find((r) => !r.vs && r.pos === k)?.pts ?? 0) / Math.max(1, gAll)) * level;
      if (a - b >= 3.5 && a >= 1.22 * b && (!worst || a - b > worst.pts - worst.avg)) worst = { pos: k, pts: a, avg: b };
    }
  }
  const late = lateOf(db, opp, season);
  const lg = db.rows<{ id: number; home_id: number; hp: number; ap: number }>(
    "SELECT id, home_id, home_pts AS hp, away_pts AS ap FROM game WHERE status = 'jugado' AND season >= ? AND ((home_id = ? AND away_id = ?) OR (home_id = ? AND away_id = ?)) ORDER BY season DESC, day DESC LIMIT 1", [season - 1, me, opp, opp, me])[0];
  let last: RivalForm['last'] = null;
  if (lg) {
    const best = (club: number) => db.rows<{ id: number; name: string; pts: number }>('SELECT p.id, p.name, b.pts FROM game_player_box b JOIN player p ON p.id = b.player_id WHERE b.game_id = ? AND b.club_id = ? AND p.club_id = ? ORDER BY b.pts DESC LIMIT 1', [lg.id, club, club])[0] ?? null;
    const my = lg.home_id === me ? lg.hp : lg.ap, his = lg.home_id === me ? lg.ap : lg.hp;
    last = { score: `${my}-${his}`, won: my > his, mine: best(me), theirs: best(opp) };
  }
  const sum = (k: 'm3' | 'a3' | 'm2' | 'a2') => allow.reduce((a, r) => a + r[k], 0);
  const lean = mine && allow.length > 5 ? (mine.g / (mine.g + 8)) * (3 * (p3(mine) - sum('m3') / Math.max(1, sum('a3'))) - 2 * (p2(mine) - sum('m2') / Math.max(1, sum('a2')))) : 0;
  return {
    lean, games: gOpp, worstPos: worst, late, last,
    three: mine && mine.a3 >= 60 ? { pct: p3(mine), rank: rank(p3), n: allow.length } : null,
    two: mine && mine.a2 >= 80 ? { pct: p2(mine), rank: rank(p2), n: allow.length } : null,
  };
}
