/**
 * v0.36: el entrenador. Calcula los puntos por 100 posesiones que cabe esperar de un quinteto contra otro con cada
 * defensa (sistema, prioridad, presión y marcaje especial) con la misma fórmula de tiro del motor, y elige la mejor.
 * Lo usan los entrenadores rivales antes y durante el partido, tu ayudante si se lo pides («Según el rival») y la previa.
 * Ver FORMULAS.md, «El entrenador».
 */
import { type Memo, memoHot } from './memory';
import { TRAP, escaper, isTrap, trapOdds, trapper, DEF_SYS, type DefFocus, type DefSystem, type Level, type OffSystem, TUNE, VS, fitBonus, defFits, type EnginePlayer, type Special, type DefLine, MARKS, MARK_USE, openCost } from './engine';
import { actionFit, autoActions, ACT_PRIO } from './actions';
import { type AtkShape, counterOf, shapeOf } from './counters';
import type { ShotKind } from './court';
import type { Pos } from './attributes';

type R = { three: number; mid: number; rim: number; post: number; handle: number; pass: number; usage: number; foulDraw: number; perD: number; intD: number; rimProt: number; help: number; steal: number; disc: number };
/** Un jugador para el entrenador: sus medias de juego y cuánto cuenta (parte de los minutos). */
export interface CoachMan { p: EnginePlayer; r: R; /** Peso por minutos (1 = todo el partido). */ m: number; /** Durante el partido: segundos, jugadas que ha acabado y tiros de cada tipo. */ seen?: { sec: number; uses: number; kn: number[] } }
/**
 * v0.43: suma a lo que se ve de un equipo lo que el entrenador recuerda de otros partidos contra él (memory.ts): quién se la
 * juega y desde dónde, y cómo de fiable le pareció cada tirador. Sirve antes del partido y durante él.
 */
export function remember(men: CoachMan[], memo: Memo | null | undefined): CoachMan[] {
  if (!memo) return men;
  const t = Math.min(1, memo.trust);
  return men.map((m) => {
    const l = memo.by[m.p.id];
    if (!l || l.sec < 60) return m;
    const hot = memoHot(l), T = TUNE;
    const w = [m.r.rim, m.r.post, m.r.mid].map((x, i) => T.kind[KINDS[i]!] * Math.exp(T.kindK * (x - 50)));
    const tot = w[0]! + w[1]! + w[2]! || 1;
    const k0 = m.seen?.kn ?? [0, 0, 0, 0];
    return {
      ...m,
      r: { ...m.r, three: m.r.three + t * hot.three, rim: m.r.rim + t * hot.two, post: m.r.post + t * hot.two, mid: m.r.mid + 0.5 * t * hot.two },
      seen: { sec: (m.seen?.sec ?? 0) + l.sec, uses: (m.seen?.uses ?? 0) + l.uses, kn: [0, 1, 2].map((i) => k0[i]! + (l.a2 * w[i]!) / tot).concat(k0[3]! + l.a3) },
    };
  });
}
export interface DefPlan { system: DefSystem; focus: DefFocus; pressure: Level; special: Special | null; /** v0.38: ritmo de la defensa. */ line?: DefLine }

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
  pintura: { rim: -0.3, paint: -0.28, mid: 0.1, three: 0.215 },
  perimetro: { rim: 0.31, paint: 0.27, mid: -0.07, three: -0.165 },
};
export const PRESS = { menos: { tov: -0.18, foul: 0.85, drain: 0.93, make: -0.045 }, normal: { tov: 0, foul: 1, drain: 1, make: 0 }, mas: { tov: 0.2, foul: 1.25, drain: 1.12, make: 0.08 } } as const;

/** v0.38: ritmo de la defensa: pérdidas, segundos por posesión, contraataques, cansancio, faltas y acierto que deja. */
export const LINE: Record<DefLine, { tov: number; sec: number; trans: number; drain: number; foul: number; make: Record<ShotKind, number> }> = {
  atras: { tov: -0.09, sec: 1.07, trans: 0.55, drain: 0.93, foul: 0.96, make: { rim: -0.03, paint: -0.01, mid: 0.03, three: 0.02 } },
  media: { tov: 0, sec: 1, trans: 1, drain: 1, foul: 1, make: { rim: 0, paint: 0, mid: 0, three: 0 } },
  toda: { tov: 0.13, sec: 0.92, trans: 1.15, drain: 1.13, foul: 1.07, make: { rim: 0.11, paint: 0.06, mid: 0.02, three: 0.05 } },
  // v0.43: lo que se gana y se pierde en la trampa va aparte (TRAP en engine.ts); aquí, lo que cuesta el resto de la jugada.
  tmedia: { tov: 0, sec: 0.9, trans: 1.05, drain: 1.1, foul: 1.06, make: { rim: 0.03, paint: 0.02, mid: 0, three: 0.03 } },
  ttoda: { tov: 0, sec: 0.88, trans: 1.1, drain: 1.17, foul: 1.08, make: { rim: 0.04, paint: 0.02, mid: 0, three: 0.03 } },
};

const clampN = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
const mean = <X>(xs: X[], f: (x: X) => number, w: (x: X) => number = () => 1) => { let a = 0, b = 0; for (const x of xs) { a += w(x) * f(x); b += w(x); } return b ? a / b : 0; };

/**
 * Encaje medio de los quintetos que van a estar en pista: titulares, suplentes y las mezclas habituales. Con el quinteto
 * titular solo se exageraba (medido: el encaje real varía la mitad).
 */
const MIX: [number, number[]][] = [[0.42, [0, 0, 0, 0, 0]], [0.2, [0, 0, 0, 1, 1]], [0.15, [1, 1, 1, 0, 0]], [0.13, [1, 1, 1, 1, 1]], [0.1, [0, 0, 0, 0, 1]]];
const fitCache = new WeakMap<CoachMan[], Record<DefSystem, number>>();
/** Los quintetos habituales de una rotación, con lo que juegan. */
function units(def: CoachMan[]): [number, CoachMan[]][] {
  const order: Pos[] = ['PG', 'SG', 'SF', 'PF', 'C'];
  const left = [...def].sort((a, b) => b.m - a.m);
  const unit = (n: number) => { const xs = left.slice(0, Math.max(5, n)); const out: CoachMan[] = []; for (let i = 4; i >= 0; i--) { const x = [...xs].filter((y) => !out.includes(y)).sort((a, b) => Math.abs(order.indexOf(a.p.pos1) - i) - Math.abs(order.indexOf(b.p.pos1) - i) || b.m - a.m)[0]; if (x) out[i] = x; } return out.filter(Boolean); };
  const A = unit(5);
  for (const x of A) left.splice(left.indexOf(x), 1);
  const B = left.length >= 5 ? unit(5) : A;
  return MIX.map(([w, pick]) => [w, pick.map((k, i) => (k ? B : A)[i] ?? A[i % Math.max(1, A.length)]).filter((x) => !!x) as CoachMan[]]);
}
function floorFits(def: CoachMan[]): Record<DefSystem, number> {
  const hit = fitCache.get(def);
  if (hit) return hit;
  const sum = Object.fromEntries(SYSTEMS.map((k) => [k, 0])) as Record<DefSystem, number>;
  for (const [w, five] of units(def)) { const f = defFits(five.map((x) => x.p)); for (const k of SYSTEMS) sum[k] += w * fitBonus(f[k]); }
  fitCache.set(def, sum);
  return sum;
}
const shapeCache = new WeakMap<CoachMan[], AtkShape>();
/** v0.38: la forma media de un ataque (counters.ts) con sus quintetos habituales. */
export function atkShape(atk: CoachMan[]): AtkShape {
  let v = shapeCache.get(atk);
  if (!v) {
    v = { out: 0, pull: 0, roll: 0, pop: 0, pass: 0, star: 0, post: 0 };
    for (const [w, five] of units(atk)) { if (five.length < 5) continue; const x = shapeOf(five.map((m) => ({ r: m.r, big: m.p.pos1 === 'PF' || m.p.pos1 === 'C' }))); for (const k of Object.keys(v) as (keyof AtkShape)[]) v[k] += w * x[k]; }
    shapeCache.set(atk, v);
  }
  return v;
}
/** El encaje medido en la pista frente al calculado con la plantilla (los cambios, las faltas y el cansancio lo rebajan). */
const FIT_REAL = 0.55;
/** v0.38: lo que se nota en la pista un cambio de sistema, prioridad o ritmo frente a la cuenta en papel (medido con partidos). */
const PLAN_REAL = 0.55;
/** Lo mismo para cada marcaje especial. */
const MARK_REAL: Record<Special['mode'], number> = { negar: 0.4, dos: 0.4, trampa: 0.5, poste: 0.5, caja: 0.5, fisico: 0.5, flotar: 0.4 };
/**
 * Lo que la cuenta en papel no ve (pérdidas que acaban en contra, posesiones largas, ayudas, cansancio), en puntos por 100
 * posesiones: diferencia entre lo real y lo previsto, medida con 36 cruces de la ACB y 100 partidos por plan.
 */
const SEEN: Record<string, number> = { zona23: -0.1, zona32: -0.6, zona131: -2.1, switch: 0.1, drop: -0.2, hedge: -0.2, blitz: -2.8, pintura: -0.4, perimetro: 0.3, menos: 1.6, mas: -1.9, atras: 0.5, toda: -0.7, tmedia: 0, ttoda: 0, negar: 0, dos: -0.4, trampa: -0.6, poste: -1.2, caja: 0, fisico: 0.2, flotar: 0 };
const NEUTRAL: DefPlan = { system: 'individual', focus: 'equilibrada', pressure: 'normal', special: null, line: 'media' };
const zeroCache = new WeakMap<CoachMan[], { def: CoachMan[]; off: OffSystem | null; v: number }>();
/** Puntos por 100 posesiones que se esperan de `atk` contra `def` con ese plan. Sirve para comparar planes. */
export function expectedPoints(atk: CoachMan[], def: CoachMan[], plan: DefPlan, off: OffSystem | null = null): number {
  const c = zeroCache.get(atk);
  let p0 = c?.v ?? 0;
  if (!c || c.def !== def || c.off !== off) { p0 = paper(atk, def, NEUTRAL, off); zeroCache.set(atk, { def, off, v: p0 }); }
  const bare = plan.special ? { ...plan, special: null } : plan;
  const free = paper(atk, def, bare, off);
  let v = p0 + PLAN_REAL * (free - p0) + (SEEN[plan.system] ?? 0) + (SEEN[plan.focus] ?? 0) + (SEEN[plan.pressure] ?? 0) + (SEEN[plan.line ?? 'media'] ?? 0);
  v += trapDelta(atk, def, plan.line);
  if (plan.special) v += SEEN[plan.special.mode]! + MARK_REAL[plan.special.mode] * (paper(atk, def, plan, off) - free);
  return v;
}
/**
 * v0.43: lo que cambia una trampa, en puntos por 100 posesiones del rival (contando los puntos fáciles que da cada robo): con
 * los dos mejores para saltar y los que de verdad suben el balón.
 */
export function trapDelta(atk: CoachMan[], def: CoachMan[], line: DefLine | undefined): number {
  if (!isTrap(line)) return 0;
  const duo = [...def].filter((x) => x.m > 0.3).sort((a, b) => trapper(b.r, b.p.attrs) - trapper(a.r, a.p.attrs)).slice(0, 4);
  const hands = [...atk].filter((x) => x.m > 0.3).sort((a, b) => b.r.handle - a.r.handle).slice(0, 4);
  if (duo.length < 2 || hands.length < 2) return 0;
  const w = (x: CoachMan) => x.m * Math.pow(x.r.handle / 50, 4);
  const h = { handle: mean(hands, (x) => x.r.handle, w), pass: mean(hands, (x) => x.r.pass, w) };
  const m = { handle: mean(hands, (x) => x.r.handle, (x) => x.m), pass: Math.max(...hands.map((x) => x.r.pass)) };
  const o = trapOdds(line, mean(duo, (x) => trapper(x.r, x.p.attrs), (x) => x.m) - escaper(h, m));
  const share = TRAP[line].p * (line === 'ttoda' ? 0.6 : 0.86);
  return 100 * share * (-o.steal * TRAP_GAIN + (1 - o.steal) * o.out * TRAP_COST);
}
/** Puntos que vale cada pérdida en una trampa y que cuesta cada una superada (medido con partidos). */
const TRAP_GAIN = 1.4, TRAP_COST = 0.19;
const shareCache = new WeakMap<EnginePlayer, { pnr: number; post: number }>();
function playShares(p: EnginePlayer): { pnr: number; post: number } {
  let v = shareCache.get(p);
  if (!v) {
    const fit = actionFit(p.attrs, p.height_cm), acts = autoActions(fit, p.pos1);
    const w = acts.map((k, i) => ACT_PRIO[i]! * Math.exp((fit[k] - 60) / 30));
    const tot = w.reduce((x, y) => x + y, 0) || 1;
    const of = (...ks: string[]) => acts.reduce((x, k, i) => x + (ks.includes(k) ? w[i]! : 0), 0) / tot;
    shareCache.set(p, (v = { pnr: of('pnr', 'bote'), post: of('poste') }));
  }
  return v;
}
/** Lo que no depende del plan, calculado una vez por ataque y por defensa (se prueban unos 60 planes cada vez). */
interface AtkPrep { id: number; u: number; w: number[]; base: number[]; foul: number[]; /** Parte de su juego que sale del bloqueo directo y del poste. */ pnr: number; post: number; str: number; /** Lo que castiga que le dejen solo, por tiro. */ open: number[] }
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
        id: a.p.id, str: a.p.attrs.str, open: skill.map(openCost), ...playShares(a.p), u: a.m * ((1 - b) * load(a) + (b && c ? (b * a.seen!.uses) / Math.max(60, a.seen!.sec) / c : b * load(a))),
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
/** Lo que quita (o da) un marcaje especial a cada tiro (0 aro, 1 pintura, 2 media, 3 triple), en papel. */
function markPaper(mode: Special['mode'], mine: boolean, i: number, a: AtkPrep, him: AtkPrep, guard?: CoachMan): number {
  const inside = i < 2;
  switch (mode) {
    case 'flotar': return mine ? (inside ? 0 : 0.06) : inside ? -0.06 : 0;
    case 'dos': return mine ? -0.38 : 0.115 * a.open[i]!;
    case 'negar': return mine ? -0.13 : 0.045 * a.open[i]!;
    case 'caja': return mine ? -0.22 - 0.008 * Math.max(-12, Math.min(15, (guard?.r.perD ?? 68) - 68)) : inside ? -0.03 : 0.12 * a.open[i]!;
    case 'trampa': return mine ? -0.3 * him.pnr - 0.03 : 0.12 * him.pnr * a.open[i]!;
    case 'poste': return mine ? (i === 1 ? -0.34 : -0.34 * him.post * 0.4) : 0.1 * him.post * a.open[i]!;
    case 'fisico': return mine ? -0.12 - 0.006 * Math.max(-20, Math.min(20, (guard?.p.attrs.str ?? a.str) - a.str)) : 0;
  }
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
  const ln = LINE[plan.line ?? 'media'];
  const counter = counterOf(atkShape(atk), plan.system, plan.focus);
  const adj = KINDS.map((k, i) => ds.make[k] + (vs.make?.[k] ?? 0) + fm[k] + fit + press.make + ln.make[k] + counter - dv[i]!);
  // El que se encarga del marcado, en una caja y uno o a cuerpo: el mejor defensor exterior.
  const guard = sp && (sp.mode === 'caja' || sp.mode === 'fisico') ? [...def].filter((x) => x.m > 0.3).sort((a, b) => b.r.perD - a.r.perD)[0] : undefined;
  const him = sp ? A.find((a) => a.id === sp.id) : undefined;
  let pts = 0, made = 0, wT = 0;
  for (const a of A) {
    const mine = sp?.id === a.id ? sp.mode : null;
    const u = a.u * MARK_USE[mine ?? 'no'];
    let wS = 0, e = 0, q = 0;
    for (let i = 0; i < 4; i++) {
      const w = a.w[i]! * tilt[i]!;
      const mark = !sp || !him ? 0 : markPaper(sp.mode, !!mine, i, a, him, guard);
      const p = sig(a.base[i]! + adj[i]! + mark);
      wS += w; q += w * p; e += w * ((i === 3 ? 3 : 2) * p + a.foul[i]! * (mine === 'fisico' ? 1.5 : 1));
    }
    pts += (u * e) / wS; made += (u * q) / wS; wT += u;
  }
  if (!wT) return 100;
  const tov = sig(logit(0.15) + press.tov + ln.tov + ds.tov + (vs.tov ?? 0) + (sp ? { dos: 0.08, negar: 0.03, caja: 0.03, trampa: 0.05, poste: 0.01, fisico: 0.01, flotar: 0 }[sp.mode] : 0));
  const oreb = sig(logit(0.29) + ds.oreb);
  const pps = pts / wT, miss = 1 - made / wT;
  // Si sale cansada, la defensa rinde menos el resto del partido (y la presión da más faltas).
  const tired = 1.6 * (press.drain * ds.drain * ln.drain - 1) + 0.5 * (press.foul * ln.foul - 1);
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
  // v0.38: y las trampas: al que vive del bloqueo directo y al que recibe de espaldas.
  const sh = new Map(load.map((x) => [x.p.id, playShares(x.p)]));
  const back = [...atk].filter((x) => x.m > 0.3 && playShares(x.p).post > 0.3).sort((a, b) => b.r.post + 0.4 * b.r.usage - a.r.post - 0.4 * a.r.usage)[0];
  const marks: (Special | null)[] = [null, ...load.flatMap((x) => (['negar', 'dos', 'caja', 'fisico', ...(sh.get(x.p.id)!.pnr >= 0.4 ? ['trampa' as const] : [])] as const).map((mode) => ({ id: x.p.id, mode }))), ...(back ? [{ id: back.p.id, mode: 'poste' as const }] : []), ...(cold && cold.r.three < 58 ? [{ id: cold.p.id, mode: 'flotar' as const }] : [])];
  let bm = plan, bmv = Infinity;
  for (const special of marks) { if (special?.mode === 'trampa' && plan.system === 'blitz') continue; const p = { ...plan, special }; const v = val(p) + (special ? 0.5 : 0) + 0.5 * noise(); if (v < bmv) { bmv = v; bm = p; } }
  plan = bm;
  if (!o.keepPressure) {
    let bp = plan, bpv = Infinity;
    // Presionar cansa y da faltas: compensa sobre todo si hay que remontar.
    for (const pressure of ['menos', 'normal', 'mas'] as Level[]) { const p = { ...plan, pressure }; const v = val(p) + (pressure === 'normal' ? -1.1 : 0) + (pressure === 'mas' ? -(o.need ?? 0) : pressure === 'menos' ? (o.need ?? 0) : 0); if (v < bpv) { bpv = v; bp = p; } }
    plan = bp;
    // v0.38: el ritmo: a toda pista si hay que remontar (o si el rival sube mal el balón); replegar, para dormir el partido.
    const need = o.need ?? 0;
    const hand = [...atk].sort((a, b) => b.m * b.r.handle - a.m * a.r.handle).slice(0, 2);
    const loose = clampN((70 - mean(hand, (x) => x.r.handle)) / 6, -1.5, 1.5);
    let bl = plan, blv = Infinity;
    for (const line of ['atras', 'media', 'toda', 'tmedia', 'ttoda'] as DefLine[]) { const p = { ...plan, line }; const v = val(p) + (line === 'toda' ? 0.8 - 0.8 * need - 0.7 * loose : line === 'atras' ? 0.6 + 0.6 * need : line === 'ttoda' ? 2 - 1.1 * need : line === 'tmedia' ? 2.3 - 0.6 * need : 0); if (v < blv) { blv = v; bl = p; } }
    plan = bl;
  }
  team();
  const after = val(plan);
  return { plan, gain: before - after, before, after };
}

const FOCUS_TXT: Record<DefFocus, string> = { equilibrada: '', pintura: 'cerrando la pintura', perimetro: 'saliendo a los tiradores' };
const LINE_TXT: Record<DefLine, string> = { media: '', toda: 'presionando toda la pista', atras: 'replegando', tmedia: 'con trampas a media pista', ttoda: 'con trampas a toda pista' };
/** Un plan de defensa en palabras: «Cambios (switch), cerrando la pintura y 2x1 a Fulano». */
export function planText(p: Pick<DefPlan, 'system' | 'focus' | 'special' | 'line'>, name: (id: number) => string): string {
  const x = [DEF_SYS[p.system].label, FOCUS_TXT[p.focus], LINE_TXT[p.line ?? 'media'], p.special ? `${MARKS[p.special.mode].to} ${name(p.special.id)}` : ''].filter(Boolean);
  return x.length > 1 ? `${x.slice(0, -1).join(', ')} y ${x.at(-1)}` : x[0]!;
}
