/**
 * v0.35: métricas avanzadas propias, con lo que pasa en la partida.
 *
 * IMPACTO: puntos por cada 100 posesiones que un equipo gana con él en pista frente a un jugador medio de su liga.
 *   ataque  = (PTS − PTS que daría la liga con sus tiros) + 0,55·AST + 0,6·REO − PÉR + 0,25·(balones que se come − lo normal)
 *   defensa = 1,3·ROB + 0,8·TAP + 0,2·RED − 0,3·FP + 1,3·(canastas que evita a su par)
 *   Cada parte va por 100 posesiones, menos la media de la liga, y se acerca a 0 con pocos minutos: posesiones / (posesiones + 400).
 *   Por último, lo que falta o sobra para llegar a la diferencia real del equipo se reparte entre los que juegan: así
 *   cuenta también lo que no sale en la estadística, y la suma de un equipo cuadra con sus resultados.
 *
 * TIRO SOBRE LO ESPERADO: puntos por cada 100 tiros de campo por encima de lo que mete la liga desde las mismas zonas.
 * Es lo que separa a un tirador de quien solo tira fácil.
 */
import { type Line, type League, type TeamTotals, fga } from './stats';

export interface Impact { oimp: number | null; dimp: number | null; imp: number | null; poss: number }
const tsa = (l: Line) => fga(l) + 0.44 * l.fta;
const SHRINK = 400;

export function impacts(teams: Map<number, { t: TeamTotals; ls: (Line & { id: number })[] }>, league: League): Map<string, Impact> {
  const out = new Map<string, Impact>();
  if (league.poss <= 0) return out;
  let sT = 0; let sP = 0; let sU = 0; let sD = 0; let sM = 0;
  for (const { ls } of teams.values()) for (const l of ls) { sT += tsa(l); sP += l.pts; sU += tsa(l) + l.tov; sD += l.dfga; sM += l.dfgm; }
  if (!sT) return out;
  const pps = sP / sT;
  const use = sU / Math.max(1, league.poss * 5);
  const dfg = sD ? sM / sD : 0;
  const raw: { key: string; club: number; poss: number; o: number; d: number }[] = [];
  let wo = 0; let wd = 0; let w = 0;
  for (const [club, { t, ls }] of teams) for (const l of ls) {
    const poss = t.sec > 0 ? (t.poss * l.sec * 5) / t.sec : 0;
    if (poss < 1) continue;
    const saved = l.dfga ? (dfg - l.dfgm / l.dfga) * l.dfga * 1.3 : 0;
    const o = (l.pts - pps * tsa(l) + 0.55 * l.ast + 0.6 * l.orb - l.tov + 0.25 * (tsa(l) + l.tov - use * poss)) * (100 / poss);
    const d = (1.3 * l.stl + 0.8 * l.blk + 0.2 * l.drb - 0.3 * l.pf + saved) * (100 / poss);
    raw.push({ key: `${l.id}|${club}`, club, poss, o, d });
    wo += o * poss; wd += d * poss; w += poss;
  }
  if (!w) return out;
  const mo = wo / w; const md = wd / w;
  const lg = (100 * league.pts) / league.poss;
  const sum = new Map<number, { o: number; d: number; p: number }>();
  for (const r of raw) {
    const k = r.poss / (r.poss + SHRINK);
    r.o = (r.o - mo) * k; r.d = (r.d - md) * k;
    const s = sum.get(r.club) ?? { o: 0, d: 0, p: 0 };
    s.o += r.o * r.poss; s.d += r.d * r.poss; s.p += r.poss;
    sum.set(r.club, s);
  }
  for (const r of raw) {
    const { t } = teams.get(r.club)!;
    const s = sum.get(r.club)!;
    // Σ (impacto · posesiones) de un equipo = 5 veces su diferencia por posesión, así que la corrección va entre 5.
    const net = (real: number, x: number) => (real - (5 * x) / s.p) / 5;
    const k = t.gp / (t.gp + 6);
    const oimp = r.o + (t.poss > 0 ? net((100 * t.pts) / t.poss - lg, s.o) * k : 0);
    const dimp = r.d + (t.opp.poss > 0 ? net(lg - (100 * t.opp.pts) / t.opp.poss, s.d) * k : 0);
    out.set(r.key, { oimp, dimp, imp: oimp + dimp, poss: r.poss });
  }
  return out;
}

/** Puntos por 100 tiros por encima de lo que mete la liga desde las mismas zonas. `null` con menos de 40 tiros. */
export function shotOver(zones: { zone: number; fga: number; fgm: number }[], leagueZones: Map<number, { fga: number; fgm: number }>, value: (zone: number) => number): number | null {
  let n = 0; let v = 0;
  for (const z of zones) {
    const l = leagueZones.get(z.zone);
    if (!l?.fga) continue;
    n += z.fga;
    v += value(z.zone) * (z.fgm - (z.fga * l.fgm) / l.fga);
  }
  return n >= 40 ? (100 * v) / n : null;
}
/** Con pocos tiros, el acierto se acerca al de la liga (60 tiros de peso). */
export const shrinkPct = (m: number, a: number, league: number, weight = 60): number => (m + league * weight) / (a + weight);
