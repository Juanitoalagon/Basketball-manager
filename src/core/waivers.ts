/**
 * v0.43: cortes durante la temporada en todas las ligas. Cada semana, los clubes de la IA miran del 9.º hacia abajo: quien rinde
 * por debajo de su nivel, cobra de más o está a disgusto puede salir, cortado o de mutuo acuerdo. En la NBA, además, los veteranos
 * con nivel de los equipos que ya no se juegan nada pactan su salida en la segunda mitad. Quedan libres para cualquiera, también
 * para ti, al menos hasta la semana siguiente.
 */
import { CUPO_RULES, cupoOf } from './names';
import { GLEAGUE, NBA, NCAA } from './leagues';
import { addNews, askSalary } from './market';
import type { Rng } from './rng';
import { type Db, myId } from './schema';

const PIR = '(SUM(s.pts) + SUM(s.orb) + SUM(s.drb) + SUM(s.ast) + SUM(s.stl) + SUM(s.blk) + SUM(s.fd) - SUM(s.fga2) - SUM(s.fga3) + SUM(s.fgm2) + SUM(s.fgm3) - SUM(s.fta) + SUM(s.ftm) - SUM(s.tov) - SUM(s.blka) - SUM(s.pf))';
/**
 * Cuánto rinde cada uno frente a lo que se espera de su media en su competición (en desviaciones: −1 es claramente peor). Recta
 * de valoración por 36 minutos contra media, con los que llevan 8 partidos y 8 minutos de media o más.
 */
export function perfIndex(db: Db, season: number): Map<number, number> {
  const out = new Map<number, number>();
  const by = new Map<number, { id: number; x: number; y: number }[]>();
  for (const r of db.rows<{ id: number; c: number; gp: number; sec: number; pir: number; ovr: number }>(
    `SELECT s.player_id AS id, s.competition_id AS c, SUM(s.gp) AS gp, SUM(s.sec) AS sec, ${PIR} AS pir, a.ovr FROM player_season_stats s JOIN player_attributes a ON a.player_id = s.player_id AND a.season = s.season
     WHERE s.season = ? AND s.source = 'sim' AND s.competition_id IN (1, 2, 7, 8, 9, 10, 11, 12) GROUP BY s.player_id, s.competition_id HAVING SUM(s.gp) >= 8 AND SUM(s.sec) >= SUM(s.gp) * 480`, [season])) {
    (by.get(r.c) ?? by.set(r.c, []).get(r.c)!).push({ id: r.id, x: r.ovr, y: (r.pir * 2160) / r.sec });
  }
  for (const xs of by.values()) {
    if (xs.length < 30) continue;
    const mx = xs.reduce((a, r) => a + r.x, 0) / xs.length, my = xs.reduce((a, r) => a + r.y, 0) / xs.length;
    const b = xs.reduce((a, r) => a + (r.x - mx) * (r.y - my), 0) / Math.max(1, xs.reduce((a, r) => a + (r.x - mx) ** 2, 0));
    const res = xs.map((r) => r.y - my - b * (r.x - mx));
    const sd = Math.sqrt(res.reduce((a, r) => a + r * r, 0) / xs.length) || 1;
    xs.forEach((r, i) => out.set(r.id, res[i]! / sd));
  }
  return out;
}

/** Cuántos clubes de cada liga cortan a alguien por semana (sobre el total de la liga). */
const BASE = (comp: number | null): number => (comp === NBA ? 0.12 : comp === 1 ? 0.045 : comp === 2 ? 0.05 : 0.03);
/** Como mucho, dos por club y temporada (tres en la NBA). */
const TOP = (comp: number | null): number => (comp === NBA ? 3 : 2);

export function cutRound(db: Db, season: number, day: number, rng: Rng, userClub: number | null, perf: Map<number, number>, guilty: Set<number> = new Set()): string[] {
  const ev: string[] = [];
  type R = { id: number; name: string; club_id: number; club: string; comp: number | null; es: number; ovr: number; birth_year: number; pot: number; morale: number; wants_out: number; nationality: string; salary: number; until: number; watched: number; fresh: number; keep: number };
  const all = db.rows<R>(
    `SELECT p.id, p.name, p.club_id, c.name AS club, c.competition_id AS comp, c.country = 'ES' AS es, a.ovr, p.birth_year, p.potential_est AS pot, p.morale, p.wants_out, p.nationality, k.salary, k.until,
       EXISTS (SELECT 1 FROM watch w WHERE w.player_id = p.id) AS watched,
       EXISTS (SELECT 1 FROM transfer t WHERE t.player_id = p.id AND t.season = ? AND t.to_club = p.club_id AND t.day > ? - 40) AS fresh,
       (k.two_way IS NOT NULL OR p.id = ? OR p.id IN (SELECT player_id FROM loan) OR p.id IN (SELECT player_id FROM draft_pick WHERE season >= ? AND pick <= 30)) AS keep
     FROM player p JOIN club c ON c.id = p.club_id JOIN player_attributes a ON a.player_id = p.id AND a.season = ? JOIN contract k ON k.player_id = p.id
     WHERE p.retired = 0 AND p.youth = 0 AND p.club_id IS NOT ? AND c.competition_id IS NOT ? AND c.competition_id IS NOT ? ORDER BY p.club_id, a.ovr DESC`,
    [season, day, myId(db), season - 1, season, userClub, NCAA, GLEAGUE]);
  const gone = new Map(db.rows<{ c: number; n: number }>("SELECT from_club AS c, COUNT(*) AS n FROM transfer WHERE season = ? AND kind IN ('corte', 'acuerdo') GROUP BY from_club", [season]).map((x) => [x.c, x.n]));
  const rec = new Map(db.rows<{ id: number; w: number; n: number }>(
    `SELECT id, SUM(w) AS w, COUNT(*) AS n FROM (SELECT home_id AS id, home_pts > away_pts AS w FROM game WHERE season = ? AND status = 'jugado' AND competition_id = ? UNION ALL SELECT away_id, away_pts > home_pts FROM game WHERE season = ? AND status = 'jugado' AND competition_id = ?) GROUP BY id`, [season, NBA, season, NBA]).map((x) => [x.id, x]));
  const clubs = new Map<number, R[]>();
  for (const r of all) (clubs.get(r.club_id) ?? clubs.set(r.club_id, []).get(r.club_id)!).push(r);
  for (const [id, ps] of clubs) {
    const comp = ps[0]!.comp;
    if (ps.length < (comp === NBA ? 13 : 12) || (gone.get(id) ?? 0) >= TOP(comp)) continue;
    const nac = ps.filter((p) => cupoOf(p.nationality) === 'NAC').length;
    const r = rec.get(id);
    const lost = comp === NBA && !!r && r.n >= 42 && r.w / r.n < 0.42;
    let best: { p: R; w: number; deal: boolean } | null = null;
    ps.forEach((p, i) => {
      if (p.keep || p.fresh) return;
      const age = season - p.birth_year;
      if (p.es && cupoOf(p.nationality) === 'NAC' && nac <= CUPO_RULES.minNac) return;
      const z = perf.get(p.id) ?? 0;
      const sad = p.wants_out > 0 || p.morale < 42;
      // Veteranos con nivel en un equipo de la NBA sin nada que ganar: salida pactada para irse a uno que pelee.
      const vet = lost && age >= 30 && i >= 2 && i <= 9 && p.until <= season + 1;
      if (i < 8 && !vet && !(sad && i >= 5)) return;
      if (age <= 24 && p.pot - p.ovr >= 5 && !sad) return;
      const dear = p.salary > 1.35 * askSalary({ ovr: p.ovr, age, potential_est: p.pot, morale: 65 });
      const w = (z <= -0.9 ? 1 : 0) + (dear ? 0.6 : 0) + (sad ? 0.8 : 0) + (i >= 12 ? 0.5 : 0) + (vet ? 1.4 : 0);
      if (w >= 0.8 && (!best || w > best.w)) best = { p, w, deal: vet || sad };
    });
    const b = best as { p: R; w: number; deal: boolean } | null;
    if (!b || !rng.chance(BASE(comp) * Math.min(2, b.w) * (guilty.has(id) ? 1.7 : 1))) continue;
    const { p, deal } = b;
    db.exec('UPDATE club SET cash = cash - ? WHERE id = ?', [Math.round((p.salary * (deal ? 0.25 : 0.5)) / 5_000) * 5_000, id]);
    db.exec('DELETE FROM contract WHERE player_id = ?', [p.id]);
    db.exec('DELETE FROM lineup WHERE player_id = ?', [p.id]);
    db.exec('UPDATE player SET club_id = NULL, number = NULL, wants_out = 0, unhappy = 0, listed = 0, morale = MAX(morale, 55) WHERE id = ?', [p.id]);
    db.exec('INSERT INTO transfer (season, day, player_id, from_club, to_club, fee, salary, until, kind) VALUES (?,?,?,?,NULL,0,NULL,NULL,?)', [season, day, p.id, id, deal ? 'acuerdo' : 'corte']);
    if (comp === 1 || comp === 2 || p.ovr >= 78 || p.watched) {
      const t = deal ? `${p.name} (${p.ovr}) y ${p.club} rescinden de mutuo acuerdo: queda libre.` : `${p.club} corta a ${p.name} (${p.ovr}): queda libre.`;
      addNews(db, 'prensa', t, null, p.id, { type: 'player', id: p.id });
      if (comp === 1 || p.ovr >= 80 || p.watched) ev.push(t);
    }
  }
  return ev;
}
