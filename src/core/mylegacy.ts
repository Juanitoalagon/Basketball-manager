/**
 * v0.35 «Mi jugador»: para qué juega. Un rival de su generación al que medirse, una meta que elige él y un legado que
 * crece con lo que hace en la pista (y se compara con el de su rival). Nada de esto toca el motor.
 */
import { NBA } from './leagues';
import type { MyState } from './myplayer';
import type { Db } from './schema';

const PREST: Record<number, number> = { 12: 1.6, 4: 1.4, 14: 1.3, 1: 1, 5: 0.9, 6: 0.75, 8: 0.7, 9: 0.7, 7: 0.7, 10: 0.7, 11: 0.7, 13: 0.45, 15: 0.35, 2: 0.4, 3: 1, 16: 0.6 };
const AW: Record<string, number> = { mvp: 70, mvp_final: 45, quinteto: 30, quinteto2: 16, defensor: 28, anotador: 20, sexto: 14, mejorado: 12, novato: 12, joven: 12 };

/** Puntos de legado de un jugador: temporadas (valoración y partidos por el nivel de la competición), premios y títulos. */
export function legacyOf(db: Db, pid: number): number {
  let s = 0;
  for (const r of db.rows<{ c: number; gp: number; pir: number }>(
    `SELECT competition_id AS c, SUM(gp) AS gp, SUM(pts + orb + drb + ast + stl + blk + fd - (fga2 + fga3 - fgm2 - fgm3) - (fta - ftm) - tov - blka - pf) AS pir
     FROM player_season_stats WHERE player_id = ? AND source = 'sim' GROUP BY season, competition_id`, [pid])) s += (PREST[r.c] ?? 0.5) * Math.min(1, r.gp / 30) * Math.max(0, r.pir / Math.max(1, r.gp) - 3) * 1.9;
  for (const a of db.rows<{ a: string; c: number }>('SELECT award AS a, competition_id AS c FROM award WHERE player_id = ? AND (rank = 1 OR award LIKE ?)', [pid, 'quinteto%'])) s += (AW[a.a] ?? 6) * (PREST[a.c] ?? 0.5);
  for (const t of db.rows<{ c: number }>(
    `SELECT r.competition_id AS c FROM season_result r JOIN player_season_stats p ON p.season = r.season AND p.competition_id = r.competition_id AND p.club_id = r.champion_id
     WHERE p.player_id = ? GROUP BY r.season, r.competition_id HAVING SUM(p.gp) >= 5`, [pid])) s += 34 * (PREST[t.c] ?? 0.5);
  return Math.round(s);
}
export const LEGACY: [number, string][] = [[0, 'Por descubrir'], [25, 'Una promesa'], [80, 'Jugador de equipo'], [170, 'Titular fiable'], [320, 'Figura'], [560, 'Estrella'], [900, 'Leyenda'], [1400, 'Entre los más grandes']];
export function legacyLevel(v: number): { label: string; next: string | null; from: number; to: number } {
  let i = 0;
  while (i + 1 < LEGACY.length && v >= LEGACY[i + 1]![0]) i++;
  return { label: LEGACY[i]![1], next: LEGACY[i + 1]?.[1] ?? null, from: LEGACY[i]![0], to: LEGACY[i + 1]?.[0] ?? LEGACY[i]![0] };
}

/** Su rival de generación: alguien de su edad, de su puesto o de al lado, con un techo parecido o algo mejor. */
export function pickNemesis(db: Db, st: MyState, season: number): void {
  if (st.nemesis) return;
  const me = db.rows<{ b: number; pot: number; pos: string }>('SELECT birth_year AS b, potential AS pot, pos1 AS pos FROM player WHERE id = ?', [st.pid])[0]!;
  const PS = ['PG', 'SG', 'SF', 'PF', 'C'];
  const near = (p: string) => Math.abs(PS.indexOf(p) - PS.indexOf(me.pos));
  const c = db.rows<{ id: number; pos: string; pot: number; b: number }>(
    'SELECT p.id, p.pos1 AS pos, p.potential AS pot, p.birth_year AS b FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ? WHERE p.id <> ? AND p.retired IN (0, 2) AND ABS(p.birth_year - ?) <= 1 AND p.potential >= 68', [season, st.pid, me.b])
    .map((x) => ({ id: x.id, k: Math.abs(x.pot - (me.pot + 1)) + near(x.pos) * 1.5 + Math.abs(x.b - me.b) })).sort((a, b) => a.k - b.k)[0];
  if (c) st.nemesis = { pid: c.id, w: 0, l: 0, seasons: [] };
}
const avgOf = (db: Db, pid: number, season: number) => {
  const r = db.rows<{ gp: number | null; pts: number; reb: number; ast: number }>("SELECT SUM(gp) AS gp, SUM(pts) AS pts, SUM(orb + drb) AS reb, SUM(ast) AS ast FROM player_season_stats WHERE player_id = ? AND season = ? AND source = 'sim'", [pid, season])[0];
  return r?.gp ? { gp: r.gp, pts: r.pts / r.gp, reb: r.reb / r.gp, ast: r.ast / r.gp } : null;
};
export function nemesisView(db: Db, st: MyState, season: number, legacy: number) {
  const n = st.nemesis;
  if (!n) return null;
  const r = db.rows<{ name: string; pos: string; age: number; ovr: number; club: string | null; clubId: number | null; colors: string | null; nat: string; retired: number }>(
    'SELECT p.name, p.pos1 AS pos, ? - p.birth_year AS age, a.ovr, COALESCE(c.name, y.name) AS club, c.id AS clubId, COALESCE(c.colors, y.colors) AS colors, p.nationality AS nat, p.retired FROM player p JOIN player_attributes a ON a.player_id = p.id LEFT JOIN club c ON c.id = p.club_id LEFT JOIN club y ON y.id = p.youth WHERE p.id = ? ORDER BY a.season DESC LIMIT 1', [season, n.pid])[0];
  if (!r) return null;
  const l = legacyOf(db, n.pid);
  return { id: n.pid, ...r, w: n.w, l: n.l, line: avgOf(db, n.pid, season), mine: avgOf(db, st.pid, season), legacy: l, ahead: legacy >= l };
}

/* ───────────── Metas ───────────── */

interface Meta { key: string; label: string; hint: string; prog: (db: Db, st: MyState) => { v: number; t: number; unit: string } }
const cnt = (db: Db, sql: string, p: (string | number)[]) => Number(db.rows<{ n: number }>(sql, p)[0]?.n ?? 0);
export const METAS: Meta[] = [
  { key: 'acb', label: 'Asentarme en la élite europea', hint: '60 partidos en la ACB o la Euroliga', prog: (db, st) => ({ v: cnt(db, "SELECT COALESCE(SUM(gp), 0) AS n FROM player_season_stats WHERE player_id = ? AND competition_id IN (1, 4, 14) AND source = 'sim'", [st.pid]), t: 60, unit: 'partidos' }) },
  { key: 'nba', label: 'Triunfar en la NBA', hint: '100 partidos en la NBA', prog: (db, st) => ({ v: cnt(db, `SELECT COALESCE(SUM(gp), 0) AS n FROM player_season_stats WHERE player_id = ? AND competition_id = ${NBA} AND source = 'sim'`, [st.pid]), t: 100, unit: 'partidos' }) },
  { key: 'titulos', label: 'Ganar', hint: '3 títulos con tus equipos', prog: (db, st) => ({ v: cnt(db, 'SELECT COUNT(*) AS n FROM (SELECT 1 FROM season_result r JOIN player_season_stats p ON p.season = r.season AND p.competition_id = r.competition_id AND p.club_id = r.champion_id WHERE p.player_id = ? GROUP BY r.season, r.competition_id)', [st.pid]), t: 3, unit: 'títulos' }) },
  { key: 'mvp', label: 'Ser el mejor', hint: 'Un MVP de temporada o de una final', prog: (db, st) => ({ v: cnt(db, "SELECT COUNT(*) AS n FROM award WHERE player_id = ? AND rank = 1 AND award IN ('mvp', 'mvp_final')", [st.pid]), t: 1, unit: 'MVP' }) },
  { key: 'leyenda', label: 'Ser leyenda de un club', hint: '200 partidos con la misma camiseta', prog: (db, st) => ({ v: cnt(db, "SELECT COALESCE(MAX(n), 0) AS n FROM (SELECT SUM(gp) AS n FROM player_season_stats WHERE player_id = ? AND source = 'sim' GROUP BY club_id)", [st.pid]), t: 200, unit: 'partidos' }) },
  { key: 'dinero', label: 'La vida resuelta', hint: 'Ganar 20 M€ en tu carrera', prog: (_db, st) => ({ v: Math.round(st.earned / 1e5) / 10, t: 20, unit: 'M€' }) },
];
export function metaView(db: Db, st: MyState) {
  const done = new Set((st.metas ?? []).map((m) => m.key));
  const m = METAS.find((x) => x.key === st.meta?.key);
  return {
    current: m ? { key: m.key, label: m.label, hint: m.hint, ...m.prog(db, st) } : null,
    options: METAS.filter((x) => !done.has(x.key)).map((x) => ({ key: x.key, label: x.label, hint: x.hint })),
    done: (st.metas ?? []).map((x) => ({ label: METAS.find((y) => y.key === x.key)?.label ?? x.key, season: x.season })),
  };
}

/** Partido señalado: eliminatoria, contra tu rival, contra tu antiguo equipo o contra el más fuerte de la liga. */
export function bigGame(db: Db, st: MyState, g: { competition_id: number; stage: string; home_id: number; away_id: number }): string | null {
  const club = st.place.club!;
  const opp = g.home_id === club ? g.away_id : g.home_id;
  if (g.stage === 'playoffs') return 'Playoffs';
  if (g.stage === 'copa' || g.stage === 'eliminatoria') return 'Eliminatoria';
  if (st.nemesis && db.rows<{ c: number | null }>('SELECT club_id AS c FROM player WHERE id = ?', [st.nemesis.pid])[0]?.c === opp) return 'Contra tu rival';
  if (db.rows('SELECT 1 FROM player_season_stats WHERE player_id = ? AND club_id = ? LIMIT 1', [st.pid, opp]).length) return 'Contra tu antiguo equipo';
  const top = db.rows<{ id: number }>('SELECT id FROM club WHERE competition_id = (SELECT competition_id FROM club WHERE id = ?) ORDER BY reputation DESC, id LIMIT 3', [club]).map((x) => x.id);
  return top.includes(opp) ? 'Contra un grande' : null;
}
