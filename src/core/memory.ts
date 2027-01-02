/**
 * v0.43: la memoria de los entrenadores. Antes de un partido, cada uno cuenta con lo que le hicieron los jugadores del rival en
 * los últimos cruces: quién se la jugó, si tiraron más de dos o de tres y cómo les fue. Con eso prepara la defensa y el ataque,
 * y en una eliminatoria ajusta de un partido a otro. Cuánto se acuerda depende de su valor de «Partido»; si el entrenador es
 * nuevo, solo queda el vídeo del club (una tercera parte).
 */
import { todayLean } from './attackplan';
import type { Db } from './schema';

export interface MemoLine { sec: number; uses: number; a2: number; m2: number; a3: number; m3: number }
export interface Memo { games: number; /** Peso total (0-1,6): lo que confía en ello. */ trust: number; series: boolean; /** Lo que hizo cada rival, ya pesado. */ by: Record<number, MemoLine>; /** Hacia dónde le fue mejor al propio equipo contra ellos (+ fuera, − dentro). */ lean: number; /** Lo que tienen estudiado: cuánto peor le va a cada uno (logit) y a cada tipo de tiro si repite lo de la última vez. */ read?: { men: Record<number, number>; three: number; two: number } }

const cl = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
type Met = { id: number; season: number; day: number; series_id: number | null; home_id: number; home_pts: number; away_pts: number };
export function metBefore(db: Db, a: number, b: number, season: number, limit = 4): Met[] {
  return db.rows<Met>("SELECT id, season, day, series_id, home_id, home_pts, away_pts FROM game WHERE season IN (?, ?) AND status = 'jugado' AND ((home_id = ? AND away_id = ?) OR (home_id = ? AND away_id = ?)) ORDER BY season DESC, day DESC, id DESC LIMIT ?", [season, season - 1, a, b, b, a, limit]);
}
/** Lo que el entrenador de `clubId` recuerda de `oppId`. */
export function memoOf(db: Db, clubId: number, oppId: number, season: number, seriesId: number | null = null): Memo | null {
  const games = metBefore(db, clubId, oppId, season);
  if (!games.length) return null;
  const c = db.rows<{ game: number; since_season: number | null; since_day: number }>("SELECT game, since_season, since_day FROM coach WHERE club_id = ? AND role = 'jefe' LIMIT 1", [clubId])[0];
  const head = cl(0.35 + ((c?.game ?? 70) - 60) / 75, 0.2, 0.85);
  const by: Record<number, MemoLine> = {};
  let trust = 0;
  const own = { m2: 0, a2: 0, m3: 0, a3: 0 };
  for (const g of games) {
    const same = seriesId !== null && g.series_id === seriesId;
    const there = !c || c.since_season === null || c.since_season < g.season || (c.since_season === g.season && c.since_day <= g.day);
    const w = head * (same ? 1.5 : g.season === season ? 0.8 : 0.35) * (there ? 1 : 0.35);
    trust += w;
    for (const x of db.rows<{ player_id: number; club_id: number; sec: number; fga2: number; fgm2: number; fga3: number; fgm3: number; fta: number; tov: number }>('SELECT player_id, club_id, sec, fga2, fgm2, fga3, fgm3, fta, tov FROM game_player_box WHERE game_id = ? AND sec > 60', [g.id])) {
      if (x.club_id === clubId) { own.m2 += w * x.fgm2; own.a2 += w * x.fga2; own.m3 += w * x.fgm3; own.a3 += w * x.fga3; continue; }
      const l = (by[x.player_id] ??= { sec: 0, uses: 0, a2: 0, m2: 0, a3: 0, m3: 0 });
      l.sec += w * x.sec; l.uses += w * (x.fga2 + x.fga3 + 0.44 * x.fta + x.tov); l.a2 += w * x.fga2; l.m2 += w * x.fgm2; l.a3 += w * x.fga3; l.m3 += w * x.fgm3;
    }
  }
  const t = Math.min(1.3, trust);
  return { read: readOf(by, t), games: games.length, trust: Math.min(1.6, trust), series: seriesId !== null && games.some((g) => g.series_id === seriesId), by, lean: own.a2 + own.a3 > 20 ? todayLean(own.m2, own.a2, own.m3, own.a3) * Math.min(1, trust) : 0 };
}
/**
 * Lo estudiado: a quien más se la jugó le esperan (y a los que menos, los descuidan), y lo mismo con los triples si vivieron de
 * ellos o si casi no tiraron. Repetir el plan cuesta alrededor de un punto por partido; cambiarlo lo gana.
 */
export function readOf(by: Record<number, MemoLine>, trust: number): Memo['read'] {
  const xs = Object.entries(by).filter(([, l]) => l.sec > 120);
  const rate = (l: MemoLine) => l.uses / l.sec;
  const S = xs.reduce((a, [, l]) => a + l.sec, 0), avg = xs.reduce((a, [, l]) => a + l.uses, 0) / Math.max(1, S);
  const a3 = xs.reduce((a, [, l]) => a + l.a3, 0), all = a3 + xs.reduce((a, [, l]) => a + l.a2, 0);
  const lean3 = all > 15 ? cl((a3 / all - 0.38) / 0.12, -1, 1) : 0;
  return {
    men: Object.fromEntries(xs.map(([id, l]) => [id, avg > 0 ? 0.05 * trust * cl(rate(l) / avg - 1, -0.7, 1.1) * (l.sec / (l.sec + 300)) : 0])),
    three: 0.05 * trust * lean3, two: -0.03 * trust * lean3,
  };
}
/** Cuánto cambia su idea de un tirador lo que le vio meter (en puntos de atributo): poco, porque una noche buena engaña. */
export const memoHot = (l: MemoLine): { three: number; two: number } => ({
  three: cl(45 * (l.m3 / Math.max(1, l.a3) - 0.35) * (l.a3 / (l.a3 + 24)), -3, 4),
  two: cl(38 * (l.m2 / Math.max(1, l.a2) - 0.53) * (l.a2 / (l.a2 + 32)), -3, 4),
});
