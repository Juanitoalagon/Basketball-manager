/**
 * v0.38: qué defensa le hace daño a cada ataque. Un sistema no vale lo mismo contra todos: la zona ahoga a un equipo que solo sabe
 * jugar por dentro y la castiga uno de tiradores; hundir al pívot frena al que continúa y regala el tiro a quien bota bien…
 *
 * Se mide la FORMA de los cinco que atacan (en qué son mejores para el nivel que tienen, no lo buenos que son: eso ya cuenta en cada
 * tiro) y cada sistema y prioridad suma o resta al acierto según esa forma. Lo usan el motor, los entrenadores rivales, tu ayudante y
 * la previa. Ver FORMULAS.md, «Cada defensa contra cada ataque».
 */
import type { DefFocus, DefSystem } from './engine';

type Skills = { three: number; mid: number; rim: number; post: number; handle: number; pass: number; usage: number };
/** Forma del ataque, en desviaciones típicas (0 = como la mayoría; ±2,2 como mucho). */
export interface AtkShape {
  /** Tiradores (+) o interiores (−). */ out: number;
  /** El que bota: lo bien que tira tras bloqueo. */ pull: number;
  /** El interior que continúa hacia el aro. */ roll: number;
  /** El interior que se abre a tirar. */ pop: number;
  /** Lo que pasan los que no llevan el balón. */ pass: number;
  /** Depende de uno solo. */ star: number;
  /** El mejor de espaldas al aro. */ post: number;
}
const KEYS = ['out', 'pull', 'roll', 'pop', 'pass', 'star', 'post'] as const;
/** Media y desviación de cada medida en los quintetos de la ACB y de las plantillas de calibración. */
const C: Record<(typeof KEYS)[number], [number, number]> = { out: [-3.8, 5], pull: [2.8, 6.8], roll: [0.2, 6.5], pop: [-10.8, 9], pass: [-13.2, 3.3], star: [12.8, 5.3], post: [8.8, 5.8] };

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const top = (xs: number[], n: number) => mean([...xs].sort((a, b) => b - a).slice(0, n));

/** Las medidas sin tipificar. */
export function rawShape(five: { r: Skills; big: boolean }[]): Record<(typeof KEYS)[number], number> {
  const rs = five.map((x) => x.r);
  const three = top(rs.map((r) => r.three), 4), inside = top(rs.map((r) => Math.max(r.rim, r.post)), 3);
  const lvl = 0.5 * three + 0.5 * inside;
  const h = five.reduce((a, b) => (0.6 * b.r.handle + 0.4 * b.r.pass > 0.6 * a.r.handle + 0.4 * a.r.pass ? b : a));
  const bigs = five.filter((x) => x.big && x !== h);
  const B = bigs.length ? bigs : five.filter((x) => x !== h);
  const us = [...rs.map((r) => r.usage)].sort((a, b) => b - a);
  return {
    out: three - inside,
    pull: 0.55 * Math.max(h.r.mid, h.r.three) + 0.45 * Math.min(h.r.mid, h.r.three) - lvl,
    roll: Math.max(...B.map((x) => x.r.rim)) - lvl,
    pop: Math.max(...B.map((x) => x.r.three)) - lvl,
    pass: mean(five.filter((x) => x !== h).map((x) => x.r.pass)) - lvl,
    star: us[0]! - mean(us.slice(1)),
    post: Math.max(...rs.map((r) => r.post)) - lvl,
  };
}
export function shapeOf(five: { r: Skills; big: boolean }[]): AtkShape {
  const v = rawShape(five);
  return Object.fromEntries(KEYS.map((k) => [k, Math.max(-2.2, Math.min(2.2, (v[k] - C[k][0]) / C[k][1]))])) as unknown as AtkShape;
}

/** Lo que gana (+) o pierde (−) el acierto del ataque contra cada sistema, por desviación de cada medida (logit). */
export const COUNTER: Record<DefSystem, Partial<Record<keyof AtkShape, number>>> = {
  individual: {},
  zona23: { out: 0.09 },
  zona32: { out: -0.072, post: 0.036 },
  zona131: { pass: 0.054, out: 0.042 },
  switch: { post: 0.066, pull: -0.048 },
  drop: { pull: 0.072, roll: -0.06 },
  hedge: { pull: -0.066, pop: 0.054 },
  blitz: { star: -0.066, pass: 0.054, out: 0.024 },
};
export const FOCUS_COUNTER: Record<DefFocus, number> = { equilibrada: 0, pintura: 0.078, perimetro: -0.078 };
export function counterOf(s: AtkShape, sys: DefSystem, focus: DefFocus): number {
  let v = FOCUS_COUNTER[focus] * s.out;
  const c = COUNTER[sys];
  for (const k in c) v += c[k as keyof AtkShape]! * s[k as keyof AtkShape];
  return v;
}

/* ───────────── Por dónde se ataca ───────────── */

/**
 * Forma de la defensa: + si los cinco defienden mejor fuera que dentro (hay que ir hacia dentro), − si es al revés (abrirse y tirar).
 * En desviaciones típicas, como la del ataque.
 */
const D0: [number, number] = [-11.3, 4];
export function rawDefShape(five: { r: { perD: number; intD: number; rimProt: number } }[]): number {
  const m = (f: (x: (typeof five)[number]) => number) => mean(five.map(f));
  return m((x) => x.r.perD) - (0.6 * Math.max(...five.map((x) => x.r.rimProt)) + 0.4 * m((x) => x.r.intD));
}
export const defShape = (five: Parameters<typeof rawDefShape>[0]): number => Math.max(-2.2, Math.min(2.2, (rawDefShape(five) - D0[0]) / D0[1]));

/** Hacia dónde va el plan de ataque: de −1 (abrirse y tirar) a 1 (todo hacia dentro). Sin tocar nada, 0. */
export interface Approach { focus: 'in' | 'out' | 'big' | 'small' | null; shot: { rim: string; paint: string; three: string }; spacing: string; offense: string | null }
const LV: Record<string, number> = { menos: -0.5, normal: 0, mas: 1 };
export function approachOf(a: Approach): number {
  const f = a.focus === 'in' ? 0.45 : a.focus === 'out' ? -0.35 : a.focus === 'big' ? 0.3 : 0;
  const s = 0.3 * LV[a.shot.rim]! + 0.35 * LV[a.shot.paint]! - 0.45 * LV[a.shot.three]!;
  const sp = { grandes: 0.3, cuatro: 0.1, cinco: -0.35, esquinas: -0.3 }[a.spacing] ?? 0;
  const o = a.offense ? { poste: 0.4, pickroll: 0.1, pacespace: -0.35, pickpop: -0.2 }[a.offense] ?? 0 : 0;
  return Math.max(-1, Math.min(1, f + s + sp + o));
}
/** Lo que gana (logit) atacar por ahí: por donde ellos defienden peor y, menos, por donde los tuyos son mejores. */
export const APPROACH_DEF = 0.17, APPROACH_OWN = 0.07;
export const approachGain = (a: number, def: number, atk: AtkShape): number => a * (APPROACH_DEF * def - APPROACH_OWN * atk.out);
