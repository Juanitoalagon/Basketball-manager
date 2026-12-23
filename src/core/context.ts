/**
 * v0.33: lo que se espera de un jugador según con quién juega.
 *
 * Medido con una partida real de 4 temporadas (2.742 temporadas de jugador con 300 minutos o más):
 *   valoración/min ≈ 0,335 + 0,025 · (media − 63) − 0,98 · (nivel del equipo − 0,43)      (R² 0,56)
 * Solo hay un balón: en un equipo lleno de estrellas cada uno produce menos aunque juegue igual de bien. Antes no se
 * tenía en cuenta y en los equipos buenos casi todos salían «por debajo de lo esperado» y bajaban de media.
 *
 *   esperado = base(media, puesto) − 0,65 · (nivel del equipo − nivel de su liga) + 0,1 · (balones − balones normales)
 *
 * Nivel del equipo = valoración esperada por minuto de sus jugadores, ponderada por los minutos. Balones: las jugadas
 * que acaba por minuto frente a la media de su equipo (1 = la media); a quien juega sin balón se le pide algo menos.
 * Por último se divide por lo que rinde de media su liga, para que las medias no suban ni bajen todas a la vez.
 */
import type { Db } from './schema';
import { expPirPerMin } from './rotation';

interface Ctx { teamExp: number; leagueExp: number; leagueRatio: number; use: number }
export type PirContexts = Map<number, Ctx>;
const PIR = 's.pts + s.orb + s.drb + s.ast + s.stl + s.blk + s.fd - (s.fga2 + s.fga3 - s.fgm2 - s.fgm3) - (s.fta - s.ftm) - s.tov - s.blka - s.pf';
const USE = 's.fga2 + s.fga3 + 0.44 * s.fta + s.tov';
const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));

let memo: { db: Db; key: string; v: PirContexts } | null = null;
export function pirContexts(db: Db, season: number): PirContexts {
  const u = db.rows<{ d: number; s: number; id: string }>('SELECT game_day AS d, game_season AS s, id FROM universe')[0];
  const key = `${u?.id}|${season}|${u?.s}|${u?.d}`;
  if (memo && memo.db === db && memo.key === key) return memo.v;
  const rows = db.rows<{ club: number; comp: number; ovr: number; pos1: string; sec: number; pir: number; u: number }>(
    `SELECT s.club_id AS club, COALESCE(c.competition_id, 0) AS comp, a.ovr, p.pos1, SUM(s.sec) AS sec, SUM(${PIR}) AS pir, SUM(${USE}) AS u
     FROM player_season_stats s JOIN player p ON p.id = s.player_id JOIN player_attributes a ON a.player_id = p.id AND a.season = s.season JOIN club c ON c.id = s.club_id
     WHERE s.season = ? AND s.source = 'sim' GROUP BY s.player_id, s.club_id`,
    [season],
  );
  const team = new Map<number, { comp: number; sec: number; exp: number; u: number; pir: number }>();
  const league = new Map<number, { sec: number; exp: number; pir: number; ctx: number }>();
  for (const r of rows) {
    const e = expPirPerMin(r.ovr, r.pos1) * r.sec;
    const t = team.get(r.club) ?? { comp: r.comp, sec: 0, exp: 0, u: 0, pir: 0 };
    t.sec += r.sec; t.exp += e; t.u += r.u; t.pir += r.pir;
    team.set(r.club, t);
    const l = league.get(r.comp) ?? { sec: 0, exp: 0, pir: 0, ctx: 0 };
    l.sec += r.sec; l.exp += e; l.pir += r.pir;
    league.set(r.comp, l);
  }
  const out: PirContexts = new Map();
  for (const [club, t] of team) {
    const l = league.get(t.comp)!;
    if (!t.sec || !l.sec) continue;
    // Con pocos minutos en la liga (primeras jornadas) la media de la liga aún no dice nada.
    const trust = Math.min(1, l.sec / 1_500_000);
    const lr = l.exp > 0 ? (l.pir * 60) / l.exp : 1;
    out.set(club, { teamExp: t.exp / t.sec, leagueExp: l.exp / l.sec, leagueRatio: clamp(1 + (lr - 1) * trust, 0.6, 2.2), use: t.u / t.sec });
  }
  memo = { db, key, v: out };
  return out;
}

/** Valoración por minuto que se espera de un jugador en su club (use = jugadas que acaba por segundo, si se saben). */
export function expInClub(ctx: PirContexts, club: number | null, ovr: number, pos1: string, use?: number | null): number {
  const base = Math.max(0.05, expPirPerMin(ovr, pos1));
  const c = club === null ? undefined : ctx.get(club);
  if (!c) return base;
  const crowd = c.teamExp - c.leagueExp;
  let e = base - 0.65 * crowd;
  if (use !== undefined && use !== null && c.use > 0) {
    const normal = 0.82 + 0.0386 * (ovr - 63) - 1.9 * (c.teamExp - 0.43);
    e += clamp(0.1 * (use / c.use - normal), -0.06, 0.06);
  }
  return clamp(e, base * 0.6, base * 1.4) * c.leagueRatio;
}
