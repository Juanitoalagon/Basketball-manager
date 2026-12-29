/**
 * v0.41: lo que propone tu ayudante a mitad de partido con lo que está funcionando: el plan de ataque (attackplan.ts) y la defensa
 * (gameplan.ts), con los que están en pista, lo que lleva cada uno y lo que sacáis (y os sacan) en cada tipo de jugada.
 * Lo usa el directo: o te lo pregunta, o lo hace él solo (en ese caso lo lleva el motor, con las mismas cuentas).
 */
import { ratings, type EnginePlayer, type EngineTeam } from './engine';
import { type AtkSeen, heatOf } from './attackplan';
import { type CoachMan, type DefPlan, bestDefense, planText } from './gameplan';
import { PER_GAME, menOf } from './deftable';
import { HOW_LABEL, type PlaySummary } from './plays';

/** Los que cuentan ahora: los de pista casi enteros y los demás según lo que han jugado. */
export function liveMen(t: EngineTeam, on: number[], seen: Map<number, AtkSeen>): CoachMan[] {
  const total = Math.max(1, ...[...seen.values()].map((s) => s.sec));
  const xs = menOf(t).map((m) => ({ ...m, m: on.includes(m.p.id) ? 0.9 : 0.35 * m.m + 0.3 * Math.min(1, (seen.get(m.p.id)?.sec ?? 0) / total) }));
  for (const id of on) if (!xs.some((m) => m.p.id === id)) { const p = t.players.find((q: EnginePlayer) => q.id === id); if (p) xs.push({ p, r: ratings(p.attrs, p.height_cm, 0, p.wingspan_cm), m: 0.9 }); }
  return xs;
}
/** El que está fino hoy cuenta como algo mejor de lo que es (hasta unos 8 puntos), y el que no, como algo peor. */
export const withHeat = (xs: CoachMan[], seen: Map<number, AtkSeen>): CoachMan[] => xs.map((m) => {
  const h = 15 * heatOf(seen.get(m.p.id));
  return h ? { ...m, r: { ...m.r, three: m.r.three + h, mid: m.r.mid + h, rim: m.r.rim + h, post: m.r.post + h } } : m;
});
export interface DefProposal { plan: DefPlan; title: string; why: string; gain: number }
const c1 = (x: number) => x.toFixed(1).replace('.', ',');
/** Lo que más daño os está haciendo el rival: el tipo de jugada con más puntos de más sobre lo normal. */
export function worstHow(his: PlaySummary['how']): PlaySummary['how'][number] | null {
  const x = his.filter((h) => h.n >= 5 && h.pts / h.n >= 1.15).sort((a, b) => b.pts - 1.05 * b.n - a.pts + 1.05 * a.n)[0];
  return x ?? null;
}
/** ¿Cambiaría la defensa? Solo si con los que hay en pista se ahorra al menos un punto por partido. */
export function defenseProposal(theirs: CoachMan[], mine: CoachMan[], seen: Map<number, AtkSeen>, now: DefPlan, his: PlaySummary['how'], name: (id: number) => string, min = 1): DefProposal | null {
  if (theirs.length < 5 || mine.length < 5) return null;
  const r = bestDefense(withHeat(theirs, seen), mine, now, null, { base: now.system, loyal: 0.5, keepPressure: true });
  const gain = r.gain * PER_GAME;
  const same = r.plan.system === now.system && r.plan.focus === now.focus && r.plan.special?.id === now.special?.id && r.plan.special?.mode === now.special?.mode;
  if (same || gain < min) return null;
  const w = worstHow(his);
  return {
    plan: r.plan, title: planText(r.plan, name), gain: Math.round(gain * 10) / 10,
    why: w ? `Os sacan ${c1(w.pts / w.n)} puntos por jugada: ${HOW_LABEL[w.key].toLowerCase()} (${w.n} veces).` : 'Con los que hay en pista es la que menos puntos les deja.',
  };
}
/** Uno de los tuyos al que están buscando y le sacan mucho (en pista). */
export function huntedOf(vs: PlaySummary['vs'], court: number[]): PlaySummary['vs'][number] | null {
  return vs.filter((v) => court.includes(v.id) && v.n >= 6 && v.pts / v.n >= 1.25).sort((a, b) => b.pts - 1.05 * b.n - a.pts + 1.05 * a.n)[0] ?? null;
}
