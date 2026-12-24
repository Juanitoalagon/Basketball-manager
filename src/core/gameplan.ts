/**
 * v0.36: el entrenador. Calcula los puntos por 100 posesiones que cabe esperar de un quinteto contra otro con cada
 * defensa (sistema, prioridad, presión y marcaje especial) con la misma fórmula de tiro del motor, y elige la mejor.
 * Lo usan los entrenadores rivales antes y durante el partido, tu ayudante si se lo pides («Según el rival») y la previa.
 * Ver FORMULAS.md, «El entrenador».
 */
import { DEF_SYS, type DefFocus, type DefSystem, type Level, type OffSystem, TUNE, VS, fitBonus, defFits, type EnginePlayer, type Special } from './engine';
import type { ShotKind } from './court';
import type { Pos } from './attributes';

type R = { three: number; mid: number; rim: number; post: number; handle: number; pass: number; usage: number; foulDraw: number; perD: number; intD: number; rimProt: number; help: number; steal: number; disc: number };
/** Un jugador para el entrenador: sus medias de juego y cuánto cuenta (parte de los minutos). */
export interface CoachMan { p: EnginePlayer; r: R; /** Peso por minutos (1 = todo el partido). */ m: number; /** Durante el partido: segundos, jugadas que ha acabado y tiros de cada tipo. */ seen?: { sec: number; uses: number; kn: number[] } }
export interface DefPlan { system: DefSystem; focus: DefFocus; pressure: Level; special: Special | null }

const KINDS: ShotKind[] = ['rim', 'paint', 'mid', 'three'];
const sig = (x: number) => 1 / (1 + Math.exp(-x));
const logit = (p: number) => Math.log(p / (1 - p));
/** Reparto de tiros según a qué se cierra la defensa, y lo que quita o da al acierto. Los usa también el motor. */
export const FOCUS_W: Record<DefFocus, Record<ShotKind, number>> = {
  equilibrada: { rim: 1, paint: 1, mid: 1, three: 1 },
  pintura: { rim: 0.76, paint: 0.8, mid: 1, three: 1.17 },
  perimetro: { rim: 1.17, paint: 1.08, mid: 0.9, three: 0.79 },
};
export const FOCUS_MAKE: Record<DefFocus, Record<ShotKind, number>> = {
  equilibrada: { rim: 0, paint: 0, mid: 0, three: 0 },
  pintura: { rim: -0.3, paint: -0.28, mid: 0.08, three: 0.18 },
  perimetro: { rim: 0.24, paint: 0.21, mid: -0.1, three: -0.19 },
};
export const PRESS = { menos: { tov: -0.18, foul: 0.85, drain: 0.93, make: -0.045 }, normal: { tov: 0, foul: 1, drain: 1, make: 0 }, mas: { tov: 0.2, foul: 1.25, drain: 1.12, make: 0.06 } } as const;

const mean = <X>(xs: X[], f: (x: X) => number, w: (x: X) => number = () => 1) => { let a = 0, b = 0; for (const x of xs) { a += w(x) * f(x); b += w(x); } return b ? a / b : 0; };

/**
 * Encaje medio de los quintetos que van a estar en pista: titulares, suplentes y las mezclas habituales. Con el quinteto
 * titular solo se exageraba (medido: el encaje real varía la mitad).
 */
const MIX: [number, number[]][] = [[0.42, [0, 0, 0, 0, 0]], [0.2, [0, 0, 0, 1, 1]], [0.15, [1, 1, 1, 0, 0]], [0.13, [1, 1, 1, 1, 1]], [0.1, [0, 0, 0, 0, 1]]];
const fitCache = new WeakMap<CoachMan[], Record<DefSystem, number>>();
function floorFits(def: CoachMan[]): Record<DefSystem, number> {
  const hit = fitCache.get(def);
  if (hit) return hit;
  const order: Pos[] = ['PG', 'SG', 'SF', 'PF', 'C'];
  const left = [...def].sort((a, b) => b.m - a.m);
  const unit = (n: number) => { const xs = left.slice(0, Math.max(5, n)); const out: CoachMan[] = []; for (let i = 4; i >= 0; i--) { const x = [...xs].filter((y) => !out.includes(y)).sort((a, b) => Math.abs(order.indexOf(a.p.pos1) - i) - Math.abs(order.indexOf(b.p.pos1) - i) || b.m - a.m)[0]; if (x) out[i] = x; } return out.filter(Boolean); };
  const A = unit(5);
  for (const x of A) left.splice(left.indexOf(x), 1);
  const B = left.length >= 5 ? unit(5) : A;
  const sum = Object.fromEntries(SYSTEMS.map((k) => [k, 0])) as Record<DefSystem, number>;
  for (const [w, pick] of MIX) { const f = defFits(pick.map((k, i) => ((k ? B : A)[i] ?? A[i % Math.max(1, A.length)])?.p).filter((p) => !!p) as EnginePlayer[]); for (const k of SYSTEMS) sum[k] += w * fitBonus(f[k]); }
  fitCache.set(def, sum);
  return sum;
}
/** El encaje medido en la pista frente al calculado con la plantilla (los cambios, las faltas y el cansancio lo rebajan). */
const FIT_REAL = 0.55;
/** Lo que se nota de verdad un marcaje especial frente a la cuenta en papel (medido con partidos). */
const MARK_REAL = 0.4;
/**
 * Lo que la cuenta en papel no ve (posesiones largas, ayudas, cansancio en ataque), medido con 18 emparejamientos de la ACB y
 * 110 partidos por plan: diferencia entre lo real y lo previsto, en puntos por 100 posesiones.
 */
const SEEN: Record<string, number> = { zona23: -0.5, zona32: -0.5, zona131: -0.9, switch: 0, drop: -0.3, hedge: -0.1, blitz: 0, pintura: -1.1, perimetro: 1.5, menos: 0.6, mas: -1.2, negar: 0.7, dos: 0.7, flotar: 0.1 };
/** Puntos por 100 posesiones que se esperan de `atk` contra `def` con ese plan. Sirve para comparar planes. */
export function expectedPoints(atk: CoachMan[], def: CoachMan[], plan: DefPlan, off: OffSystem | null = null): number {
  const seen = (SEEN[plan.system] ?? 0) + (SEEN[plan.focus] ?? 0) + (SEEN[plan.pressure] ?? 0);
  if (!plan.special) return seen + paper(atk, def, plan, off);
  const free = paper(atk, def, { ...plan, special: null }, off);
  return seen + SEEN[plan.special.mode]! + free + MARK_REAL * (paper(atk, def, plan, off) - free);
}
/** Lo que no depende del plan, calculado una vez por ataque y por defensa (se prueban unos 60 planes cada vez). */
interface AtkPrep { id: number; u: number; w: number[]; base: number[]; foul: number[] }
const atkCache = new WeakMap<CoachMan[], AtkPrep[]>();
const defCache = new WeakMap<CoachMan[], number[]>();
function prepAtk(atk: CoachMan[]): AtkPrep[] {
  const T = TUNE;
  let v = atkCache.get(atk);
  if (!v) {
    // Con el partido en marcha cuenta lo que está pasando de verdad: quién se la juega y desde dónde (así responde a tu plan).
    const load = (a: CoachMan) => Math.exp(T.usageK * (a.r.usage - 50));
    let uses = 0, exp = 0;
    for (const a of atk) if (a.seen) { uses += a.seen.uses; exp += a.seen.sec * load(a); }
    const c = exp > 0 ? uses / exp : 0;
    v = atk.map((a) => {
      const skill = [a.r.rim, a.r.post, a.r.mid, a.r.three];
      const w0 = KINDS.map((k, i) => T.kind[k] * Math.exp(T.kindK * (skill[i]! - 50)));
      const tot = w0.reduce((x, y) => x + y, 0);
      const b = a.seen ? a.seen.sec / (a.seen.sec + 480) : 0;
      return {
        id: a.p.id, u: a.m * ((1 - b) * load(a) + (b && c ? (b * a.seen!.uses) / Math.max(60, a.seen!.sec) / c : b * load(a))),
        w: a.seen ? w0.map((x, i) => (10 * x) / tot + a.seen!.kn[i]!) : w0,
        base: KINDS.map((k, i) => logit(T.make[k]) + (T.bMake * skill[i]!) / 20 + 0.1),
        foul: KINDS.map((k) => 0.8 * Math.min(0.5, T.shootFoul[k] * Math.exp(0.02 * (a.r.foulDraw - 50)))),
      };
    });
    atkCache.set(atk, v);
  }
  return v;
}
/** Lo que defiende el equipo cada tipo de tiro (como en el motor: por dentro manda el que protege el aro). */
function prepDef(def: CoachMan[]): number[] {
  let v = defCache.get(def);
  if (!v) {
    const m = (x: CoachMan) => x.m;
    const perD = mean(def, (x) => x.r.perD, m), intD = mean(def, (x) => x.r.intD, m), help = mean(def, (x) => x.r.help, m);
    const top = [...def].sort((a, b) => b.r.rimProt - a.r.rimProt);
    const rimP = top.length > 1 ? 0.7 * top[0]!.r.rimProt + 0.3 * top[1]!.r.rimProt : top[0]?.r.rimProt ?? 50;
    v = [0.4 * intD + 0.6 * rimP, 0.5 * intD + 0.5 * rimP, 0.7 * perD + 0.3 * help, 0.7 * perD + 0.3 * help].map((x) => (TUNE.bMake * x) / 20);
    defCache.set(def, v);
  }
  return v;
}
function paper(atk: CoachMan[], def: CoachMan[], plan: DefPlan, off: OffSystem | null): number {
  const ds = DEF_SYS[plan.system];
  const vs = (off && VS[off]?.[plan.system]) || {};
  const A = prepAtk(atk), dv = prepDef(def);
  const fit = -FIT_REAL * floorFits(def)[plan.system];
  const press = PRESS[plan.pressure];
  const sp = plan.special;
  const fw = FOCUS_W[plan.focus], fm = FOCUS_MAKE[plan.focus];
  const tilt = KINDS.map((k) => 1 + 0.6 * (fw[k] * ds.w[k] - 1));
  const adj = KINDS.map((k, i) => ds.make[k] + (vs.make?.[k] ?? 0) + fm[k] + fit + press.make - dv[i]!);
  let pts = 0, made = 0, wT = 0;
  for (const a of A) {
    const mine = sp?.id === a.id ? sp.mode : null;
    const u = a.u * (mine === 'dos' ? 0.36 : mine === 'negar' ? 0.58 : mine === 'flotar' ? 1.2 : 1);
    let wS = 0, e = 0, q = 0;
    for (let i = 0; i < 4; i++) {
      const w = a.w[i]! * tilt[i]!;
      const mark = !sp ? 0 : sp.mode === 'flotar' ? (mine ? (i >= 2 ? 0.06 : 0) : i < 2 ? -0.06 : 0) : mine ? (sp.mode === 'dos' ? -0.32 : -0.08) : sp.mode === 'dos' ? 0.095 : 0.03;
      const p = sig(a.base[i]! + adj[i]! + mark);
      wS += w; q += w * p; e += w * ((i === 3 ? 3 : 2) * p + a.foul[i]!);
    }
    pts += (u * e) / wS; made += (u * q) / wS; wT += u;
  }
  if (!wT) return 100;
  const tov = sig(logit(0.15) + press.tov + ds.tov + (vs.tov ?? 0) + (sp?.mode === 'dos' ? 0.08 : sp?.mode === 'negar' ? 0.03 : 0));
  const oreb = sig(logit(0.29) + ds.oreb);
  const pps = pts / wT, miss = 1 - made / wT;
  // Si sale cansada, la defensa rinde menos el resto del partido (y la presión da más faltas).
  const tired = 1.6 * (press.drain * ds.drain - 1) + 0.5 * (press.foul - 1);
  return 100 * ((1 - tov) * pps) / (1 - (1 - tov) * miss * oreb * 0.95) + 8 * tired;
}

const SYSTEMS: DefSystem[] = ['individual', 'zona23', 'zona32', 'zona131', 'switch', 'drop', 'hedge', 'blitz'];
const FOCI: DefFocus[] = ['equilibrada', 'pintura', 'perimetro'];
/** Peso por minutos de una rotación normal, del que más juega al que menos. */
const ROT = [0.8, 0.77, 0.74, 0.7, 0.66, 0.46, 0.38, 0.28, 0.14, 0.07];
/** Una plantilla para el entrenador antes del partido: los diez mejores, con los minutos de una rotación normal. */
export function rotationMen(ps: EnginePlayer[], value: (p: EnginePlayer) => number, rate: (p: EnginePlayer) => R): CoachMan[] {
  return [...ps].sort((a, b) => value(b) - value(a)).slice(0, ROT.length).map((p, i) => ({ p, r: rate(p), m: ROT[i]! }));
}
export interface PlanOpts {
  /** Sistema de siempre del equipo: se conserva salvo que otro gane al menos `loyal` puntos por 100 posesiones. */
  base?: DefSystem;
  loyal?: number;
  /** Error del entrenador al calcular (puntos por 100 posesiones); 0 = lo ve todo. */
  noise?: () => number;
  /** No tocar la presión (solo sistema, prioridad y marcaje). */
  keepPressure?: boolean;
  /** Ventaja en el marcador que hace subir (perdiendo) o bajar (ganando) la presión. */
  need?: number;
}
/** El mejor plan de defensa contra ese ataque, y los puntos por 100 posesiones que ahorra respecto al actual. */
export function bestDefense(atk: CoachMan[], def: CoachMan[], cur: DefPlan, off: OffSystem | null, o: PlanOpts = {}): { plan: DefPlan; gain: number; before: number; after: number } {
  const noise = o.noise ?? (() => 0);
  const val = (p: DefPlan) => expectedPoints(atk, def, p, off);
  const before = val(cur);
  let plan: DefPlan = { ...cur };
  const eye = new Map(SYSTEMS.map((s) => [s, noise()]));
  const eyeF = new Map(FOCI.map((f) => [f, 0.6 * noise()]));
  const stay = (p: DefPlan) => (o.base && p.system !== o.base ? o.loyal ?? 0 : 0) + eye.get(p.system)! + eyeF.get(p.focus)!;
  const team = () => {
    let best = plan, bv = Infinity;
    for (const system of SYSTEMS) for (const focus of FOCI) { const p = { ...plan, system, focus }; const v = val(p) + stay(p); if (v < bv - 1e-9) { bv = v; best = p; } }
    plan = best;
  };
  team();
  // Marcaje especial: a sus dos mejores (negar o 2x1) o dejar tirar al peor tirador exterior.
  const load = [...atk].filter((x) => x.m > 0.3).sort((a, b) => b.r.usage + 0.5 * Math.max(b.r.three, b.r.rim) - a.r.usage - 0.5 * Math.max(a.r.three, a.r.rim)).slice(0, 2);
  const cold = [...atk].filter((x) => x.m > 0.3 && x.p.pos1 !== 'C' && x.p.pos1 !== 'PF').sort((a, b) => a.r.three - b.r.three)[0];
  const marks: (Special | null)[] = [null, ...load.flatMap((x) => [{ id: x.p.id, mode: 'negar' as const }, { id: x.p.id, mode: 'dos' as const }]), ...(cold && cold.r.three < 58 ? [{ id: cold.p.id, mode: 'flotar' as const }] : [])];
  let bm = plan, bmv = Infinity;
  for (const special of marks) { const p = { ...plan, special }; const v = val(p) + (special ? 0.3 : 0) + 0.5 * noise(); if (v < bmv) { bmv = v; bm = p; } }
  plan = bm;
  if (!o.keepPressure) {
    let bp = plan, bpv = Infinity;
    // Presionar cansa y da faltas: compensa sobre todo si hay que remontar.
    for (const pressure of ['menos', 'normal', 'mas'] as Level[]) { const p = { ...plan, pressure }; const v = val(p) + (pressure === 'normal' ? -0.5 : 0) + (pressure === 'mas' ? -(o.need ?? 0) : pressure === 'menos' ? (o.need ?? 0) : 0); if (v < bpv) { bpv = v; bp = p; } }
    plan = bp;
  }
  team();
  const after = val(plan);
  return { plan, gain: before - after, before, after };
}

const FOCUS_TXT: Record<DefFocus, string> = { equilibrada: '', pintura: 'cerrando la pintura', perimetro: 'saliendo a los tiradores' };
/** Un plan de defensa en palabras: «Cambios (switch), cerrando la pintura y 2x1 a Fulano». */
export function planText(p: Pick<DefPlan, 'system' | 'focus' | 'special'>, name: (id: number) => string): string {
  const x = [DEF_SYS[p.system].label, FOCUS_TXT[p.focus], p.special ? (p.special.mode === 'dos' ? `2x1 a ${name(p.special.id)}` : p.special.mode === 'negar' ? `negar el balón a ${name(p.special.id)}` : `dejar tirar a ${name(p.special.id)}`) : ''].filter(Boolean);
  return x.length > 1 ? `${x.slice(0, -1).join(', ')} y ${x.at(-1)}` : x[0]!;
}
