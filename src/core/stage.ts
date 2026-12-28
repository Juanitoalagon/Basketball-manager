/**
 * v0.40: la puesta en escena. Convierte lo que apunta el motor en cada posesión (saques, bloqueos, entradas, ayudas, pases,
 * tiros, tapones, rebotes, faltas y tiros libres) en una escena continua: dónde está cada uno y el balón en cada instante
 * y qué gesto hace. No decide nada del partido: el resultado, el tirador, el sitio del tiro, quién tapona, quién rebotea y
 * quién roba salen del jugada a jugada. Lo que el motor no apunta (por dónde sube el balón, cómo recupera un defensor, si una
 * canasta bajo el aro es bandeja o mate) se rellena aquí, siempre igual para la misma posesión.
 *
 * La escena se calcula entera, a 30 pasos por segundo, antes de dibujarla: la vista 3D solo la lee. Cada posesión empieza
 * donde acabó la anterior (Carry), así que nadie salta de sitio.
 *
 * Medidas en metros desde el centro de la pista: x a lo largo (−14 a 14) y z a lo ancho (−7,5 a 7,5). El local ataca a la
 * derecha (x > 0), como en el mapa de tiros. `y` es la altura.
 */
import { EV, type Snapshot } from './engine';
import { META, ST, rawSteps } from './plays';
import { SPOT, SPOT_XY } from './spots';
import { Rng } from './rng';

export const DT = 1 / 30;
/** Los muñecos se dibujan más grandes que la pista (E) para que se lean en el móvil; el aro sube en proporción. */
export const SCENE = { L: 14, W: 7.5, RX: 12.4, E: 1.12, RIM: 3.42, BALL: 0.155, G: 11 } as const;

export type ActKind = 'tiro' | 'libre' | 'bandeja' | 'mate' | 'gancho' | 'pase' | 'saque' | 'recibe' | 'punteo' | 'tapon' | 'rebote' | 'robo' | 'finta' | 'celebra' | 'choque';
/** Segundos antes y después del momento clave de cada gesto (soltar el balón, tocarlo…). La vista usa los mismos. */
export const ACT_T: Record<ActKind, [number, number]> = {
  tiro: [0.6, 0.75], libre: [0.85, 0.6], bandeja: [0.6, 0.55], mate: [0.72, 0.8], gancho: [0.55, 0.5], pase: [0.16, 0.26], saque: [0.26, 0.3],
  recibe: [0.14, 0.24], punteo: [0.3, 0.45], tapon: [0.4, 0.62], rebote: [0.42, 0.5], robo: [0.16, 0.36], finta: [0.3, 0.26], celebra: [0.3, 1.3], choque: [0.08, 0.5],
};
export interface StageAct { id: number; k: ActKind; t: number; yaw: number | null; mir: boolean }
/** Postura de base (sin gesto): la vista mezcla la carrera con ella. */
export const POSE = { IDLE: 0, READY: 1, DEF: 2, SCREEN: 3, POST: 4, UP: 5, BOX: 6 } as const;
/** Cómo se lleva el balón: por el aire o suelto, botando, a dos manos delante o a dos manos arriba. */
export const HOLD = { AIR: 0, DRIB: 1, CHEST: 2, HIGH: 3 } as const;
export type Mark =
  | { t: number; k: 'say'; text: string; who: number; pct?: number }
  | { t: number; k: 'big'; text: string; side: 0 | 1; good: boolean }
  | { t: number; k: 'pts'; side: 0 | 1; pts: number }
  | { t: number; k: 'clock'; at: number }
  | { t: number; k: 'rim'; side: 0 | 1; made: boolean }
  /** Los ratos muertos (sacar de banda, colocarse para los tiros libres) pasan más deprisa. */
  | { t: number; k: 'pace'; v: number };
export type How = 'made' | 'live' | 'dead' | 'none';
export interface Carry {
  k: number;
  how: How;
  /** Lado que atacaba. */
  off: 0 | 1;
  /** Los cinco de cada equipo (en `ids` puede ir además alguien que se marcha al banquillo). */
  court: [number[], number[]];
  ids: number[];
  team: (0 | 1)[];
  pos: { x: number; z: number; vx: number; vz: number; yaw: number }[];
  ball: { x: number; y: number; z: number; vx: number; vy: number; vz: number; own: number; hold: number };
}
export interface Scene {
  k: number;
  off: 0 | 1;
  dur: number;
  n: number;
  ids: number[];
  team: (0 | 1)[];
  /** n × ids: x, z, giro deseado. */
  px: Float32Array;
  pose: Uint8Array;
  /** Cuándo está cada uno en la pista (los cambios entran y salen). */
  on: [number, number][];
  ball: Float32Array;
  own: Int16Array;
  hold: Uint8Array;
  acts: StageAct[];
  marks: Mark[];
  /** Empieza con un corte (inicio de cuarto, tiempo muerto o salto de jugadas): las posiciones no siguen a las de antes. */
  cut: boolean;
  end: Carry;
}
export interface StageIn {
  k: number;
  events: number[][];
  snap: Snapshot;
  /** Reloj al acabar la posesión. */
  endClock: number;
  carry: Carry | null;
  /** `carry` es el final de la escena anterior (y no solo cómo acabó). */
  follow: boolean;
  /** Altura (cm) y nombre corto. */
  height: (id: number) => number;
  name: (id: number) => string;
}

type XY = [number, number];
/** Lo que se separan dos cuerpos, de centro a centro. */
const CUERPO = 0.98;
const hyp = Math.hypot;
const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** Coordenadas del motor (dm desde el aro que ataca `side`) a la pista, y al revés. */
export const toWorld = (side: 0 | 1, p: XY): XY => (side === 0 ? [SCENE.RX - p[1] / 10, p[0] / 10] : [-SCENE.RX + p[1] / 10, -p[0] / 10]);
const toLocal = (side: 0 | 1, x: number, z: number): XY => (side === 0 ? [z * 10, (SCENE.RX - x) * 10] : [-z * 10, (x + SCENE.RX) * 10]);

/** Sitios de las defensas en zona, en dm desde el aro. */
const ZONES: Record<string, XY[]> = {
  zona23: [[-17, 52], [17, 52], [-42, 17], [42, 17], [0, 15]],
  zona32: [[0, 62], [-42, 42], [42, 42], [-20, 14], [20, 14]],
  zona131: [[0, 68], [-44, 40], [44, 40], [0, 36], [0, 10]],
};

interface Ag {
  id: number; team: 0 | 1; x: number; z: number; vx: number; vz: number; yaw: number; h: number;
  tx: number; tz: number; sp: number; top: number;
  /** Defiende a uno (0 = va donde le mandan). */
  man: number;
  /** Lo pegado que defiende: 1 normal, menos de 1 más cerca. */
  tight: number;
  slowT: number; slowK: number;
  rail: { t0: number; t1: number; x0: number; z0: number; vx0: number; vz0: number; x1: number; z1: number; vx1: number; vz1: number } | null;
  pose: number; look: number | XY | null; from: number; to: number; close: number; sway: number; busy: number;
}
interface Flight { t0: number; t1: number; p0: [number, number, number]; to: () => [number, number, number]; g: number; bounce: boolean; cb: () => void }

export class Stage {
  t = 0;
  A: Ag[] = [];
  private by = new Map<number, Ag>();
  private rng: Rng;
  off: 0 | 1 = 0;
  court: [number[], number[]];
  guard = new Map<number, number>();
  own = 0;
  hold: number = HOLD.AIR;
  b: { x: number; y: number; z: number; vx: number; vy: number; vz: number } = { x: 0, y: SCENE.BALL, z: 0, vx: 0, vy: 0, vz: 0 };
  fly: Flight | null = null;
  acts: StageAct[] = [];
  marks: Mark[] = [];
  cut = false;
  private frames: number[] = [];
  private poses: number[] = [];
  private balls: number[] = [];
  private owns: number[] = [];
  private holds: number[] = [];
  /** Subiendo el balón: la defensa espera en su campo. */
  up = true;
  private zone: XY[] | null = null;
  private home: Record<number, XY> = {};
  how: How = 'none';
  private lastTouch = 0;
  constructor(private I: StageIn) {
    this.rng = new Rng((I.k * 7919 + (I.events[0]?.[4] ?? 3) * 31 + 11) >>> 0);
    this.court = [[...I.snap.court[0]], [...I.snap.court[1]]];
  }

  // ───────────── datos ─────────────
  a(id: number): Ag { return this.by.get(id)!; }
  has(id: number) { return this.by.has(id); }
  private hoop(side: 0 | 1 = this.off): XY { return [side === 0 ? SCENE.RX : -SCENE.RX, 0]; }
  /** Dónde está uno, en dm desde el aro que se ataca. */
  P(id: number): XY { const a = this.a(id); return toLocal(this.off, a.x, a.z); }
  private dist(id: number, p: XY) { const a = this.a(id); const w = toWorld(this.off, p); return hyp(a.x - w[0], a.z - w[1]); }
  private toHoop(id: number) { const h = this.hoop(), a = this.a(id); return hyp(a.x - h[0], a.z - h[1]); }
  private H(id: number) { return (this.a(id).h / 100) * SCENE.E; }
  private nm(id: number) { return this.I.name(id); }
  get O() { return this.court[this.off]; }
  get D() { return this.court[(1 - this.off) as 0 | 1]; }
  private defOf(a: number) { return this.guard.get(a) ?? 0; }
  private manOf(d: number) { for (const [a, x] of this.guard) if (x === d) return a; return 0; }

  // ───────────── órdenes ─────────────
  act(id: number, k: ActKind, t: number, yaw: number | null = null, mir = false) {
    // Un gesto nuevo quita los que aún no han empezado y se le cruzan.
    const [a, b] = ACT_T[k];
    this.acts = this.acts.filter((x) => x.id !== id || x.t + ACT_T[x.k][1] <= t - a + 0.12 || x.t - ACT_T[x.k][0] < this.t - 0.02 && x.t <= t);
    this.acts.push({ id, k, t, yaw, mir });
    this.a(id).busy = Math.max(this.a(id).busy, t + b * 0.6);
  }
  say(text: string, who = 0, pct?: number) { this.marks.push({ t: this.t, k: 'say', text: text.charAt(0).toUpperCase() + text.slice(1), who, ...(pct !== undefined ? { pct } : {}) }); }
  big(text: string, side: 0 | 1, good: boolean, t = this.t) { this.marks.push({ t, k: 'big', text, side, good }); }
  pace(v: number) { this.marks.push({ t: this.t, k: 'pace', v }); }
  clock(c: number, t = this.t) { this.marks.push({ t, k: 'clock', at: c }); }
  goW(id: number, p: XY, sp = 5.5) { const a = this.a(id); a.man = 0; a.tx = p[0]; a.tz = p[1]; a.sp = sp; a.rail = null; }
  go(id: number, p: XY, sp = 5.5) { this.goW(id, toWorld(this.off, p), sp); }
  defend(d: number, man: number, tight = 1) { if (!d || !this.has(d)) return; const a = this.a(d); a.man = man; a.tight = tight; a.sp = 6.2; a.rail = null; a.pose = POSE.DEF; a.look = null; }
  slow(id: number, k: number, secs: number) { if (!this.has(id)) return; const a = this.a(id); a.slowK = k; a.slowT = this.t + secs; }
  /** Llega a un punto en un tiempo exacto (los últimos pasos de una bandeja, un salto al rebote…). */
  rail(id: number, w: XY, secs: number, v1 = 0) {
    const a = this.a(id), dx = w[0] - a.x, dz = w[1] - a.z, d = hyp(dx, dz) || 1;
    a.man = 0; a.tx = w[0]; a.tz = w[1];
    a.rail = { t0: this.t, t1: this.t + secs, x0: a.x, z0: a.z, vx0: a.vx, vz0: a.vz, x1: w[0], z1: w[1], vx1: (dx / d) * v1, vz1: (dz / d) * v1 };
  }
  give(id: number, hold: number = HOLD.DRIB) { this.own = id; this.hold = hold; this.fly = null; this.lastTouch = id; }
  /** El balón vuela hasta un punto (que puede moverse) y al llegar pasa algo. */
  throwTo(to: () => [number, number, number], secs: number, g: number, cb: () => void, bounce = false) {
    this.fly = { t0: this.t, t1: this.t + secs, p0: [this.b.x, this.b.y, this.b.z], to, g, bounce, cb };
    if (this.own) this.lastTouch = this.own;
    this.own = 0; this.hold = HOLD.AIR;
  }
  private handAt(id: number, up = 0.62): [number, number, number] { const a = this.a(id); return [a.x + Math.sin(a.yaw) * 0.42, this.H(id) * up, a.z + Math.cos(a.yaw) * 0.42]; }
  /** Dirección de uno a un punto. */
  private yawTo(id: number, w: XY) { const a = this.a(id); return Math.atan2(w[0] - a.x, w[1] - a.z); }

  // ───────────── un paso de 1/30 s ─────────────
  tick() {
    this.t += DT;
    const ballLoc = toLocal(this.off, this.b.x, this.b.z);
    const hoop = this.hoop();
    for (const a of this.A) {
      if (a.man && this.has(a.man)) this.shadow(a, this.a(a.man), ballLoc);
      if (a.rail) {
        const r = a.rail, T = r.t1 - r.t0, u = clamp((this.t - r.t0) / T, 0, 1), u2 = u * u, u3 = u2 * u;
        const h00 = 2 * u3 - 3 * u2 + 1, h10 = u3 - 2 * u2 + u, h01 = -2 * u3 + 3 * u2, h11 = u3 - u2;
        const nx = h00 * r.x0 + h10 * T * r.vx0 + h01 * r.x1 + h11 * T * r.vx1, nz = h00 * r.z0 + h10 * T * r.vz0 + h01 * r.z1 + h11 * T * r.vz1;
        a.vx = (nx - a.x) / DT; a.vz = (nz - a.z) / DT; a.x = nx; a.z = nz;
        if (u >= 1) { a.rail = null; a.tx = a.x + r.vx1 * 0.25; a.tz = a.z + r.vz1 * 0.25; a.sp = Math.max(2, hyp(r.vx1, r.vz1)); }
      } else {
        const sway = a.man || this.own === a.id || a.pose === POSE.SCREEN || this.t < a.busy ? 0 : 0.22;
        const tx = a.tx + Math.sin(this.t * 0.9 + a.sway) * sway, tz = a.tz + Math.cos(this.t * 0.7 + a.sway * 2) * sway;
        const dx = tx - a.x, dz = tz - a.z, d = hyp(dx, dz);
        const top = Math.min(a.sp, a.top) * (this.t < a.slowT ? a.slowK : 1);
        let v = Math.min(top, d * 3.6);
        const held = this.t < a.busy && this.acts.some((x) => x.id === a.id && x.k !== 'pase' && x.k !== 'recibe' && x.k !== 'punteo' && x.k !== 'robo' && this.t > x.t - ACT_T[x.k][0] && this.t < x.t + ACT_T[x.k][1] * 0.6);
        if (held) v = Math.min(v, 0.5);
        let wx = d > 1e-3 ? (dx / d) * v : 0, wz = d > 1e-3 ? (dz / d) * v : 0;
        if (!held) for (const o of this.A) {
          if (o === a || this.t < o.from || this.t > o.to) continue;
          const ex = a.x - o.x, ez = a.z - o.z, e = hyp(ex, ez), R = Math.min(a.close, o.close);
          if (e < R && e > 1e-3) { const f = ((R - e) / R) * 5; wx += (ex / e) * f; wz += (ez / e) * f; }
        }
        const ax = wx - a.vx, az = wz - a.vz, ac = hyp(ax, az), lim = 17 * DT;
        const s = ac > lim ? lim / ac : 1;
        a.vx += ax * s; a.vz += az * s; a.x += a.vx * DT; a.z += a.vz * DT;
      }
      a.x = clamp(a.x, -15.4, 15.4); a.z = clamp(a.z, -9, 8.6);
      // A dónde mira.
      const v = hyp(a.vx, a.vz);
      let want: number;
      if (a.look !== null) want = typeof a.look === 'number' ? (this.has(a.look) ? this.yawTo(a.id, [this.a(a.look).x, this.a(a.look).z]) : a.yaw) : this.yawTo(a.id, a.look);
      else if (a.id === this.own) want = v > 2.6 ? Math.atan2(a.vx, a.vz) : this.yawTo(a.id, hoop);
      else if (a.man && this.has(a.man)) { const m = this.a(a.man), on = this.own === a.man; want = v > 4.6 && !on ? Math.atan2(a.vx, a.vz) : this.yawTo(a.id, on ? [m.x, m.z] : [lerp(m.x, this.b.x, 0.62), lerp(m.z, this.b.z, 0.62)]); }
      else want = v > 2.2 ? Math.atan2(a.vx, a.vz) : this.yawTo(a.id, [this.b.x, this.b.z]);
      a.yaw = wrap(a.yaw + clamp(wrap(want - a.yaw), -11 * DT, 11 * DT));
    }
    this.moveBall();
    for (const a of this.A) { this.frames.push(a.x, a.z, a.yaw); this.poses.push(a.pose); }
    this.balls.push(this.b.x, this.b.y, this.b.z);
    this.owns.push(this.own); this.holds.push(this.hold);
  }

  /** Dónde se pone un defensor: entre el suyo y el aro; lejos del balón, más metido y con un ojo en él. */
  private shadow(a: Ag, m: Ag, ball: XY) {
    const i = this.D.indexOf(a.id);
    const on = this.own === m.id || (this.fly && this.fly.t1 - this.t < 0.35 && a.tight < 1);
    const ml = toLocal(this.off, m.x, m.z), md = hyp(ml[0], ml[1]) || 1;
    let p: XY;
    if (this.up && (ball[1] > 150 || ml[1] > 118)) {
      // Repliega: se mete en su campo sin esperar al suyo.
      const r = Math.min(md - 12, i <= 1 ? 82 : i === 2 ? 66 : 44);
      p = [(ml[0] / md) * r, Math.max(8, (ml[1] / md) * r)];
      a.sp = 6.6;
    } else if (this.zone && a.tight >= 1 && i >= 0) {
      const z = this.zone[i]!;
      const sh = clamp(ball[0], -60, 60);
      p = [z[0] * 0.92 + sh * 0.3, z[1] + (ball[1] < 30 ? -4 : 0)];
      if (on && hyp(p[0] - ml[0], p[1] - ml[1]) < 42) p = [ml[0] * (1 - 13 / md), ml[1] * (1 - 13 / md)];
      a.sp = 5.6;
    } else {
      const away = hyp(ml[0] - ball[0], ml[1] - ball[1]);
      const gap = on ? 13 * a.tight : a.tight < 1 ? 11.5 : away < 65 ? 15 + md * 0.05 : 18 + md * 0.2;
      const k = Math.max(0, 1 - Math.min(gap, md * 0.75) / md);
      p = [ml[0] * k, ml[1] * k];
      if (!on && a.tight >= 1) { const s = away < 65 ? 0.08 : 0.17; p = [lerp(p[0], ball[0], s), lerp(p[1], Math.min(ball[1], 60), s * 0.6)]; }
    }
    const w = toWorld(this.off, p);
    a.tx = w[0]; a.tz = w[1];
  }

  private moveBall() {
    const b = this.b, r: number = SCENE.BALL;
    if (this.own) {
      const a = this.a(this.own), s = Math.sin(a.yaw), c = Math.cos(a.yaw), H = this.H(this.own);
      const y = this.hold === HOLD.HIGH ? H * 1.12 : this.hold === HOLD.CHEST ? H * 0.56 : r + (H * 0.45 - r) * Math.abs(Math.cos(this.t * 6.2));
      const f = this.hold === HOLD.HIGH ? 0.16 : 0.42, q = this.hold === HOLD.DRIB ? 0.3 : 0;
      const nx = a.x + s * f - c * q, nz = a.z + c * f + s * q;
      b.vx = (nx - b.x) / DT; b.vz = (nz - b.z) / DT; b.vy = 0;
      b.x = nx; b.z = nz; b.y = y;
      return;
    }
    if (this.fly) {
      const f = this.fly, T = f.t1 - f.t0, u = clamp((this.t - f.t0) / T, 0, 1), to = f.to(), s = u * T;
      const x = lerp(f.p0[0], to[0], u), z = lerp(f.p0[2], to[2], u);
      let y: number;
      if (f.bounce) { const v = u / 0.58; y = u < 0.58 ? lerp(f.p0[1], r, v * v * 0.6 + v * 0.4) : lerp(r, to[1], Math.sin(((u - 0.58) / 0.42) * Math.PI / 2)); }
      else { const vy = (to[1] - f.p0[1] + (f.g * T * T) / 2) / T; y = f.p0[1] + vy * s - (f.g * s * s) / 2; }
      b.vx = (x - b.x) / DT; b.vz = (z - b.z) / DT; b.vy = (y - b.y) / DT;
      b.x = x; b.z = z; b.y = Math.max(r, y);
      if (u >= 1) { this.fly = null; f.cb(); }
      return;
    }
    // Suelto: cae, bota y se va parando.
    b.vy -= SCENE.G * DT; b.x += b.vx * DT; b.z += b.vz * DT; b.y += b.vy * DT;
    if (b.y < r) { b.y = r; b.vy = Math.abs(b.vy) > 0.9 ? -b.vy * 0.62 : 0; b.vx *= 0.82; b.vz *= 0.82; }
    b.vx *= 1 - 0.25 * DT; b.vz *= 1 - 0.25 * DT;
  }

  // ───────────── reparto ─────────────
  private add(id: number, team: 0 | 1, x: number, z: number, yaw: number, from = 0): Ag {
    const h = this.I.height(id) || 198;
    const a: Ag = { id, team, x, z, vx: 0, vz: 0, yaw, h, tx: x, tz: z, sp: 5, top: 7.7 - (h - 185) * 0.018, man: 0, tight: 1, slowT: 0, slowK: 1, rail: null, pose: POSE.READY, look: null, from, to: 1e9, close: CUERPO, sway: (id % 17) * 0.7, busy: 0 };
    this.A.push(a); this.by.set(id, a);
    // Quien entra a mitad de escena no estaba en los pasos anteriores: se rellena quieto en la banda.
    const done = this.owns.length;
    if (done) {
      const n = this.A.length, fr: number[] = [], po: number[] = [];
      for (let i = 0; i < done; i++) { for (let j = 0; j < n - 1; j++) { const q = (i * (n - 1) + j) * 3; fr.push(this.frames[q]!, this.frames[q + 1]!, this.frames[q + 2]!); po.push(this.poses[i * (n - 1) + j]!); } fr.push(x, z, yaw); po.push(POSE.IDLE); }
      this.frames = fr; this.poses = po;
    }
    return a;
  }
  private benchXZ(team: 0 | 1): XY { return [team === 0 ? 4 : -4, -8.7]; }
  /** Un cambio: el que sale se va trotando a la banda y el que entra ocupa su sitio. */
  swap(team: 0 | 1, inn: number, out: number) {
    const q = this.court[team], i = q.indexOf(out);
    if (i < 0 || q.includes(inn) || !this.has(out)) return;
    const o = this.a(out), w = this.benchXZ(team);
    this.goW(out, w, 6.5); o.look = null; o.pose = POSE.IDLE; o.to = this.t + 3.2; o.close = 0.3;
    if (this.has(inn)) { const b = this.a(inn); b.to = 1e9; if (this.t < b.from) b.from = this.t; b.close = CUERPO; }
    else this.add(inn, team, w[0] + (team === 0 ? 1.4 : -1.4), w[1], 0, this.t);
    const n = this.a(inn);
    this.goW(inn, [clamp(o.x, -11, 11), clamp(o.z, -6, 6)], 7);
    n.pose = POSE.READY; n.sp = 7;
    q[i] = inn;
    const g = this.guard.get(out);
    if (g !== undefined) { this.guard.delete(out); this.guard.set(inn, g); }
    for (const [a, d] of this.guard) if (d === out) this.guard.set(a, inn);
    if (this.home[out]) this.home[inn] = this.home[out]!;
    if (this.own === out) this.own = 0;
  }

  // ───────────── esperas ─────────────
  *until(f: () => boolean, max: number): Gen { const lim = this.t + max; while (!f() && this.t < lim) yield 0; }
  *pause(s: number): Gen { const lim = this.t + s; while (this.t < lim - 1e-6) yield 0; }
  private near(id: number, p: XY, m = 0.7) { return this.dist(id, p) < m; }

  // ───────────── pases ─────────────
  /** De la mano del que lo tiene a otro. Espera a que llegue. */
  *pass(to: number, o: { lob?: boolean; bounce?: boolean; hold?: number; wait?: boolean } = {}): Gen {
    const from = this.own;
    if (!from || from === to) { if (!from) this.give(to, o.hold ?? HOLD.CHEST); return; }
    const A = this.a(from), B = this.a(to);
    const look = A.look; A.look = to;
    const pre = ACT_T.pase[0];
    this.hold = HOLD.CHEST;
    const tw = this.yawTo(from, [B.x, B.z]);
    this.act(from, 'pase', this.t + pre, tw);
    yield* this.pause(pre);
    const d = hyp(A.x - B.x, A.z - B.z);
    const T = clamp(o.lob ? 0.36 + d * 0.06 : 0.12 + d / 14, 0.18, 1.1);
    if (B.look === null) B.look = [A.x, A.z];
    let done = false;
    [this.b.x, this.b.y, this.b.z] = this.handAt(from, 0.66);
    this.act(to, 'recibe', this.t + T, null);
    this.throwTo(() => this.handAt(to, o.lob ? 1.02 : 0.64), T, o.lob ? 8.5 : 3, () => { this.give(to, o.hold ?? HOLD.CHEST); B.look = null; done = true; }, o.bounce);
    yield 0;
    A.look = look && look !== to ? look : null;
    if (o.wait === false) return;
    yield* this.until(() => done, T + 0.2);
  }
  /** Que lo tenga `id`: si lo tiene otro, se lo pasa. */
  *ensure(id: number, o: { lob?: boolean; bounce?: boolean; hold?: number } = {}): Gen {
    yield* this.until(() => !this.fly, 1.2);
    if (this.own === id) return;
    if (!this.own) { yield* this.pick(id); return; }
    yield* this.pass(id, o);
  }
  /** Va a por el balón suelto. */
  *pick(id: number): Gen {
    const a = this.a(id); a.look = null;
    const lim = this.t + 2.2;
    while (this.t < lim) {
      this.goW(id, [this.b.x + this.b.vx * 0.2, this.b.z + this.b.vz * 0.2], 7);
      if (hyp(a.x - this.b.x, a.z - this.b.z) < 0.75 && this.b.y < this.H(id)) break;
      yield 0;
    }
    if (hyp(a.x - this.b.x, a.z - this.b.z) < 0.85) this.give(id, HOLD.CHEST); else yield* this.hand(id);
  }
  /** Se lo dan en la mano (el árbitro, un compañero). */
  *hand(id: number, hold: number = HOLD.CHEST): Gen {
    const a = this.a(id), d = hyp(a.x - this.b.x, a.z - this.b.z), T = clamp(0.15 + d * 0.075, 0.2, 0.9);
    let got = false;
    this.act(id, 'recibe', this.t + T);
    this.throwTo(() => this.handAt(id, 0.6), T, 5, () => { this.give(id, hold); got = true; });
    yield* this.until(() => got, T + 0.2);
  }

  // ───────────── colocarse y subir ─────────────
  /** Sitio de los cinco y quién defiende a quién, según lo apuntado (o por defecto). */
  private setHomes(e: number[] | undefined): { dir: -1 | 1; ball: number } {
    const raw = e ? rawSteps(e) : [];
    const set = raw.find(([c]) => c === META.SET);
    const pairs = raw.filter(([c]) => c === META.PAIR);
    let dir: -1 | 1 = this.rng.chance(0.5) ? 1 : -1;
    this.home = {};
    const ok = set && pairs.length === 5 && pairs.every((p) => this.O.includes(p[1]) && this.D.includes(p[2]));
    if (ok) {
      dir = set[2] === 1 ? -1 : 1;
      const sp = String(set[1]).padStart(5, '0').split('').map(Number);
      pairs.forEach((p, i) => { this.home[p[1]] = [...SPOT_XY[sp[i]!]!] as XY; this.guard.set(p[1], p[2]); });
    } else {
      const sp = dir === 1 ? [SPOT.TOP, SPOT.LW, SPOT.RW, SPOT.LC, SPOT.LD] : [SPOT.TOP, SPOT.RW, SPOT.LW, SPOT.RC, SPOT.RD];
      this.O.forEach((id, i) => { this.home[id] = [...SPOT_XY[sp[i]!]!] as XY; });
      const m = this.I.snap.match?.[this.off] ?? {};
      const free = new Set(this.D);
      this.guard.clear();
      for (const id of this.O) if (m[id] && free.has(m[id]!)) { this.guard.set(id, m[id]!); free.delete(m[id]!); }
      this.O.forEach((id, i) => { if (!this.guard.has(id)) { const d = free.has(this.D[i]!) ? this.D[i]! : [...free][0]!; this.guard.set(id, d); free.delete(d); } });
    }
    for (const [a] of this.guard) if (!this.O.includes(a)) this.guard.delete(a);
    // Un pelín de desorden: nadie se coloca con regla.
    for (const id of this.O) { const h = this.home[id]!; this.home[id] = [clamp(h[0] + (this.rng.next() - 0.5) * 7, -69, 69), Math.max(1, h[1] + (this.rng.next() - 0.5) * 7)]; }
    const steps = raw.filter(([c]) => c < META.LOOK);
    let ball = steps[0]?.[1] ?? 0;
    // Los pasos de defensa (HELP…) no dicen quién lleva el balón.
    if (!this.O.includes(ball)) ball = e && (e[0] === EV.MADE || e[0] === EV.MISS || e[0] === EV.TOV) && this.O.includes(e[4]!) ? e[4]! : this.O[0]!;
    // El que va a tirar de fuera espera ya donde va a tirar.
    if (e && (e[0] === EV.MADE || e[0] === EV.MISS) && this.O.includes(e[4]!) && (e[6]! % 100) % 10 >= 2 && e[4] !== ball) {
      const s: XY = this.shotXY(e), h = this.home[e[4]!]!;
      if (hyp(s[0] - h[0], s[1] - h[1]) < 48) {
        for (const id of this.O) if (id !== e[4] && hyp(this.home[id]![0] - s[0], this.home[id]![1] - s[1]) < 22) this.home[id] = [this.home[id]![0] * 0.6 + (h[0] - s[0]) * 0.8, clamp(this.home[id]![1] + (h[1] >= s[1] ? 20 : -20), 2, 84)];
        this.home[e[4]!] = s;
      }
    }
    const sys = this.I.snap.defs?.[(1 - this.off) as 0 | 1]?.system ?? 'individual';
    this.zone = ZONES[sys] ?? null;
    return { dir, ball };
  }
  private settle(sp = 6.2, skip: number[] = []) {
    for (const id of this.O) if (!skip.includes(id) && id !== this.own) { this.go(id, this.home[id]!, sp); this.a(id).pose = POSE.READY; this.a(id).look = null; }
    for (const [a, d] of this.guard) if (!skip.includes(d)) this.defend(d, a);
  }
  /** Los que mejor llevan el balón van primero en la alineación (base, escolta…). */
  private carrier(ball: number) { const i = this.O.indexOf(ball); return i === 0 || i === 1 ? ball : this.O[0]!; }

  /** Saque de fondo tras canasta. */
  *inbound(bring: number): Gen {
    const back = this.hoop((1 - this.off) as 0 | 1), s = Math.sign(back[0]);
    const inb = this.O.filter((x) => x !== bring).sort((p, q) => hyp(this.a(p).x - this.b.x, this.a(p).z - this.b.z) - hyp(this.a(q).x - this.b.x, this.a(q).z - this.b.z) + (this.O.indexOf(q) - this.O.indexOf(p)) * 0.8)[0]!;
    const z = this.a(bring).z >= 0 ? 1 : -1;
    this.pace(1.25);
    this.goW(bring, [s * 9.4, z * 2.2], 5.5);
    this.a(bring).look = inb;
    this.settle(5.6, [bring, inb]);
    yield* this.pick(inb);
    const out: XY = [s * 14.45, z * 1.5];
    this.goW(inb, out, 5);
    this.a(inb).look = bring;
    yield* this.until(() => hyp(this.a(inb).x - out[0], this.a(inb).z - out[1]) < 0.5, 1);
    this.a(bring).look = inb;
    yield* this.pass(bring, { hold: HOLD.DRIB });
    this.a(inb).look = null; this.a(bring).look = null;
    this.go(inb, this.home[inb]!, 6.4);
  }
  /** Saque de banda desde donde se paró el juego. */
  *sideline(to: number, x: number): Gen {
    this.pace(1.6);
    const cand = this.O.filter((q) => q !== to);
    const inb = cand[2] ?? cand[0]!;
    const near = this.b.z <= 0 ? -1 : 1;
    const X = clamp(x, -12.5, 12.5), w: XY = [X, near * 7.85];
    if (this.own) this.own = 0;
    this.fly = null;
    this.b.vx = this.b.vz = 0;
    this.settle(5.2, [inb]);
    this.goW(inb, w, 6.6);
    yield* this.until(() => hyp(this.a(inb).x - w[0], this.a(inb).z - w[1]) < 1.6, 2.4);
    yield* this.hand(inb);
    this.say(`Saca de banda ${this.nm(inb)}`, inb);
    this.a(inb).look = to;
    const h = this.hoop();
    this.goW(to, [clamp(X - Math.sign(h[0]) * 1.4, -11, 11), near * 4], 5.5);
    this.a(to).look = inb;
    yield* this.pause(0.2);
    this.pace(1.15);
    yield* this.pass(to, { hold: HOLD.DRIB });
    this.a(to).look = null; this.a(inb).look = null;
    this.go(inb, this.home[inb]!, 6);
  }
  /** Lleva el balón arriba botando hasta su sitio. */
  *bring(id: number, sp = 6): Gen {
    this.pace(1.15);
    if (this.toHoop(id) > 13) this.say(`${this.nm(id)} sube el balón`, id);
    this.hold = HOLD.DRIB;
    const p = this.home[id]!;
    this.go(id, p, sp);
    const a = this.a(id);
    a.look = null;
    yield* this.until(() => { if (toLocal(this.off, a.x, a.z)[1] < 118) this.up = false; return this.near(id, p, 0.9); }, 6);
    this.up = false;
    this.pace(1);
  }

  // ───────────── la jugada ─────────────
  /** Entra hacia el aro. `deep` 0 = se queda en el codo, 1 = hasta debajo. */
  private *drive(a: number, deep: number, dir: number, max = 1.15): Gen {
    const p = this.P(a);
    const s = Math.abs(p[0]) > 8 ? Math.sign(p[0]) : dir;
    const to: XY = [s * 13 * (1 + (1 - deep)), 12 + 36 * (1 - deep)];
    this.hold = HOLD.DRIB;
    this.go(a, to, 6.6);
    this.slow(this.defOf(a), 0.72, 0.5);
    yield* this.until(() => this.near(a, to, 0.75), max);
  }
  /** Lo que queda de jugada para saber hasta dónde entrar. */
  private *play(e: number[], dir: -1 | 1): Gen {
    const steps = rawSteps(e).filter(([c]) => c < META.LOOK);
    const shot = e[0] === EV.MADE || e[0] === EV.MISS;
    const p1 = e[4]!, kind = shot ? (e[6]! % 100) % 10 : -1;
    const fast = steps.some(([c]) => c === ST.BREAK);
    if (fast) return;
    const deepOf = (a: number, i: number) => {
      const passes = steps.slice(i + 1).some(([c, x]) => (c === ST.KICK || c === ST.ROLL || c === ST.POP || c === ST.SWING || c === ST.EXTRA) && x === a);
      if (!passes && p1 === a) return kind <= 1 ? 0.62 : 0.05;
      return kind >= 2 || passes ? 0.6 : 0.5;
    };
    const def = (id: number) => this.D.includes(id), att = (id: number) => this.O.includes(id);
    for (let i = 0; i < steps.length; i++) {
      const [c, a, b] = steps[i]!;
      switch (c) {
        case ST.PNR: {
          if (!att(a) || !att(b)) break;
          yield* this.ensure(a, { hold: HOLD.DRIB });
          this.hold = HOLD.DRIB;
          let h = this.P(a);
          if (h[1] < 44 || Math.abs(h[0]) > 58) { const w: XY = [Math.sign(h[0] || dir) * 46, 60]; this.go(a, w, 5.4); yield* this.until(() => this.near(a, w), 1.6); h = this.P(a); }
          const s = h[0] * dir > 34 ? -dir : dir, da = this.defOf(a), db = this.defOf(b);
          const scr: XY = [h[0] + s * 10.5, h[1] - 8];
          this.say(`Bloqueo de ${this.nm(b)} para ${this.nm(a)}`, b);
          this.go(b, scr, 6.4);
          this.go(a, h, 2);
          this.a(b).look = da || null;
          yield* this.until(() => this.near(b, scr, 0.45), 1.7);
          this.a(b).pose = POSE.SCREEN; this.a(b).close = 0.7;
          yield* this.pause(0.22);
          // Lo usa: pasa pegado al hombro del que bloquea y su defensor se queda en el bloqueo.
          this.slow(da, 0.22, 0.75);
          if (db) { this.go(db, [h[0] + s * 21, h[1] - 25], 5.6); this.a(db).look = a; this.a(db).pose = POSE.DEF; }
          const w: XY = [h[0] + s * 23, h[1] - 5];
          this.go(a, w, 6.4);
          yield* this.until(() => this.near(a, w, 0.9), 0.95);
          this.a(b).pose = POSE.READY; this.a(b).look = null; this.a(b).close = CUERPO;
          // El que bloquea ya sale hacia donde le va a llegar el balón.
          const nx = steps.slice(i + 1).find(([x, , y]) => (x === ST.ROLL || x === ST.POP) && y === b);
          if (nx?.[0] === ST.ROLL || (!nx && this.rng.chance(0.6))) this.go(b, [-s * 4, 26], nx ? 5 : 4.4);
          else if (nx?.[0] === ST.POP) this.go(b, this.popSpot(b, p1, e, dir), 5);
          else this.go(b, [-s * 26, 60], 4);
          if (db && !steps.slice(i + 1).some(([x]) => x === ST.SWITCH)) { const DB = db; this.later(0.45, () => { if (this.defOf(b) === DB && this.a(DB).man === 0) this.defend(DB, b); }); }
          break;
        }
        case ST.HUNT: this.say(`Buscan a ${this.nm(b)}, que defiende peor`, b); break;
        case ST.SWITCH: {
          if (!def(a) || !att(b)) break;
          const was = this.manOf(a), old = this.defOf(b);
          this.guard.set(b, a);
          if (was && old) { this.guard.set(was, old); this.defend(old, was); }
          this.defend(a, b, 0.95);
          this.say(`Cambian: ${this.nm(a)} se queda con ${this.nm(b)}`, a);
          yield* this.pause(0.15);
          break;
        }
        case ST.DRIVE: {
          if (!att(a)) break;
          yield* this.ensure(a, { hold: HOLD.DRIB });
          if (i === 0) yield* this.pause(0.25);
          this.say(`${this.nm(a)} ataca a ${this.nm(b)}`, a);
          yield* this.drive(a, deepOf(a, i), dir);
          break;
        }
        case ST.ISO: {
          if (!att(a)) break;
          yield* this.ensure(a, { hold: HOLD.DRIB });
          this.hold = HOLD.DRIB;
          this.say(`${this.nm(a)} contra ${this.nm(b)}, uno contra uno`, a);
          const h = this.P(a);
          for (const s of [1, -1]) { this.go(a, [h[0] + s * dir * 6.5, h[1] - 3], 4.6); yield* this.pause(0.34); }
          yield* this.drive(a, deepOf(a, i) * 0.85, dir);
          break;
        }
        case ST.CLOSE: {
          if (!att(a)) break;
          yield* this.ensure(a);
          this.hold = HOLD.CHEST;
          this.act(a, 'finta', this.t + ACT_T.finta[0], this.yawTo(a, this.hoop()));
          if (def(b)) { this.defend(b, a, 0.7); this.slow(b, 1, 0); }
          this.say(`${this.nm(b)} llega tarde y ${this.nm(a)} le ataca`, a);
          yield* this.pause(0.42);
          this.slow(b, 0.3, 0.6);
          yield* this.drive(a, deepOf(a, i), Math.sign(this.P(a)[0]) || dir);
          break;
        }
        case ST.POST: {
          if (!att(a)) break;
          const w: XY = [dir * 23, 17];
          this.go(a, w, 6);
          this.a(a).close = 0.62;
          yield* this.until(() => this.near(a, w, 0.8), 1.8);
          this.a(a).pose = POSE.POST;
          this.a(a).look = this.own && this.own !== a ? this.own : null;
          if (def(b)) { this.defend(b, a, 0.62); this.a(b).close = 0.62; }
          yield* this.ensure(a, { bounce: true });
          const hp = this.hoop();
          this.a(a).look = [2 * this.a(a).x - hp[0], 2 * this.a(a).z - hp[1]];
          this.hold = HOLD.DRIB;
          this.say(`${this.nm(a)} al poste contra ${this.nm(b)}`, a);
          this.go(a, [dir * 15, 14], 1.7);
          yield* this.pause(0.85);
          this.a(a).look = null; this.a(a).pose = POSE.READY; this.a(a).close = CUERPO;
          if (def(b)) this.a(b).close = CUERPO;
          break;
        }
        case ST.ELBOW: {
          if (!att(a)) break;
          const w: XY = [dir * 6, 49];
          this.go(a, w, 6);
          yield* this.until(() => this.near(a, w, 0.8), 1.6);
          yield* this.ensure(a);
          this.say(`${this.nm(a)} dirige desde el poste alto`, a);
          yield* this.pause(0.4);
          break;
        }
        case ST.PULL: {
          if (!att(a)) break;
          // Si le llega de un cambio de lado, recibe; luego lo remata finish().
          yield* this.ensure(a, { hold: HOLD.DRIB });
          this.hold = HOLD.DRIB;
          this.say(`${this.nm(a)} busca el tiro ante ${this.nm(b)}`, a);
          const h = this.P(a);
          this.go(a, [h[0] + dir * 7, h[1] - 6], 5);
          this.slow(this.defOf(a), 0.6, 0.6);
          yield* this.pause(0.32);
          break;
        }
        case ST.STOP: {
          if (!att(a)) break;
          this.say(`${this.nm(b)} aguanta: a empezar otra vez`, b);
          this.go(a, this.home[a]!, 4.8);
          this.a(a).look = [this.hoop()[0], this.hoop()[1]];
          this.settle(5, [a]);
          if (this.defOf(a)) this.defend(this.defOf(a), a);
          yield* this.until(() => this.near(a, this.home[a]!, 1.1), 1.1);
          this.a(a).look = null;
          break;
        }
        case ST.HELP: {
          if (!def(a)) break;
          this.say(`${this.nm(a)} ayuda y deja solo a ${this.nm(b)}`, a);
          this.help(a);
          yield* this.pause(0.24);
          break;
        }
        case ST.STAY: {
          if (!def(a)) break;
          const ba = this.own ? this.P(this.own) : [0, 30] as XY, m = att(b) ? this.P(b) : this.P(a);
          this.go(a, [lerp(m[0], ba[0], 0.36), lerp(m[1], ba[1], 0.36)], 5.6); this.a(a).pose = POSE.DEF;
          yield* this.pause(0.24);
          if (att(b)) this.defend(a, b, 0.9);
          this.say(`${this.nm(a)} no ayuda y se queda con ${this.nm(b)}`, a);
          break;
        }
        case ST.DOUBLE: {
          if (!def(a) || !att(b)) break;
          const p = this.P(b);
          this.go(a, [p[0] - 9 * (Math.sign(p[0]) || 1), p[1] - 3], 6.8); this.a(a).look = b; this.a(a).pose = POSE.UP; this.a(a).close = 0.7;
          this.say(`2x1 de ${this.nm(a)} a ${this.nm(b)}`, a);
          yield* this.pause(0.45);
          this.a(a).close = CUERPO;
          const A = a; this.later(0.7, () => this.recover(A));
          break;
        }
        case ST.KICK: case ST.EXTRA: case ST.SWING: {
          if (!att(b)) break;
          if (att(a)) yield* this.ensure(a);
          const last = b === p1 && kind >= 2 && !steps.slice(i + 1).some(([x]) => x !== ST.ROTATE && x !== ST.HELP);
          const to = last ? this.shotXY(e) : this.home[b] ?? this.P(b);
          this.go(b, to, 6); this.a(b).look = this.own || null;
          if (!this.near(b, to, 1.4)) yield* this.until(() => this.near(b, to, 0.9), 0.8);
          this.say(c === ST.SWING ? `Cambio de lado, para ${this.nm(b)}` : c === ST.EXTRA ? `Un pase más, para ${this.nm(b)}` : `${this.nm(a)} la saca a ${this.nm(b)}`, b);
          if (this.own !== b) yield* this.pass(b);
          this.a(b).look = null;
          for (const id of this.D) if (this.a(id).man === 0) { const x = id; this.later(c === ST.KICK ? 0.16 : 0.05, () => this.recover(x)); }
          if (!last) yield* this.pause(c === ST.SWING ? 0.3 : 0.12);
          break;
        }
        case ST.ROLL: {
          if (!att(b)) break;
          if (att(a)) yield* this.ensure(a);
          const s = Math.sign(this.P(b)[0]) || -dir, w: XY = [s * 7, 13];
          this.go(b, w, 6.4); this.a(b).look = null;
          yield* this.until(() => this.toHoop(b) < 3.6, 0.9);
          this.say(`Balón a ${this.nm(b)}, que continúa hacia el aro`, b);
          if (this.own !== b) yield* this.pass(b, this.rng.chance(0.45) ? { lob: true } : { bounce: this.rng.chance(0.5) });
          break;
        }
        case ST.POP: {
          if (!att(b)) break;
          if (att(a)) yield* this.ensure(a);
          const w = this.popSpot(b, p1, e, dir);
          this.go(b, w, 6); this.a(b).look = this.own || null;
          yield* this.until(() => this.near(b, w, 0.9), 0.9);
          this.say(`Balón a ${this.nm(b)}, que se ha abierto`, b);
          if (this.own !== b) yield* this.pass(b);
          this.a(b).look = null;
          break;
        }
        case ST.CUT: {
          if (!att(a)) break;
          yield* this.until(() => !this.fly, 0.8);
          if (this.own === a) { const o = this.O.find((x) => x !== a)!; yield* this.pass(o); }
          const h = this.P(a);
          this.go(a, [h[0] * 1.02, h[1] + 7], 3.6);
          yield* this.pause(0.22);
          this.slow(this.defOf(a), 0.35, 0.6);
          this.go(a, [Math.sign(h[0] || -dir) * 7, 11], 6.9);
          this.say(`${this.nm(a)} corta a la espalda de ${this.nm(b)}`, a);
          yield* this.until(() => this.toHoop(a) < 3.9, 1.1);
          yield* this.pass(a, { bounce: this.rng.chance(0.5) });
          break;
        }
        case ST.OFFSCR: {
          if (!att(a)) break;
          yield* this.until(() => !this.fly, 0.8);
          if (this.own === a) { const o = this.O.find((x) => x !== a && x !== b) ?? this.O[0]!; yield* this.pass(o); }
          const to = a === p1 && kind >= 2 ? this.shotXY(e) : this.home[a]!;
          const md = hyp(to[0], to[1]) || 1, inn: XY = [to[0] * (1 - 30 / md), Math.max(8, to[1] * (1 - 30 / md))];
          if (att(b) && b !== this.own) {
            const sc: XY = [to[0] * (1 - 17 / md) + 5 * dir, Math.max(8, to[1] * (1 - 17 / md))];
            this.go(b, sc, 6.4); this.a(b).look = this.defOf(a) || null;
          }
          this.go(a, inn, 6);
          this.say(`${this.nm(a)} sale del bloqueo${att(b) ? ` de ${this.nm(b)}` : ''}`, a);
          yield* this.until(() => this.near(a, inn, 0.9), 1.1);
          if (att(b) && b !== this.own) { this.a(b).pose = POSE.SCREEN; this.a(b).close = 0.7; }
          this.slow(this.defOf(a), 0.3, 0.8);
          this.go(a, to, 6.8); this.a(a).look = this.own || null;
          yield* this.until(() => this.near(a, to, 1.3), 0.9);
          yield* this.pass(a);
          this.a(a).look = null;
          if (att(b)) { this.a(b).pose = POSE.READY; this.a(b).look = null; this.a(b).close = CUERPO; }
          break;
        }
        case ST.ROTATE: {
          if (!def(a) || !att(b)) break;
          this.say(`${this.nm(a)} llega a tapar a ${this.nm(b)}`, a);
          this.defend(a, b, 0.62);
          this.a(a).sp = 7.4;
          break;
        }
        default: break;
      }
    }
  }
  private popSpot(b: number, p1: number, e: number[], dir: number): XY { return b === p1 && (e[6]! % 100) % 10 >= 2 && e[0] !== EV.TOV ? this.shotXY(e) : [-dir * 30, 62]; }
  private shotXY(e: number[]): XY { return [(Math.floor(e[6]! / 1000) % 1000) - 100, Math.max(-13, e[8] ?? 0)]; }
  /** El defensor `d` va a cortar el paso al del balón. */
  private help(d: number) {
    const p = this.own ? this.P(this.own) : ([0, 30] as XY);
    this.go(d, [p[0] * 0.52, Math.max(6, p[1] * 0.52)], 6.8);
    const a = this.a(d); a.look = this.own || null; a.pose = POSE.UP; a.close = 0.75;
  }
  /** Vuelve con el suyo (o con quien se haya quedado libre). */
  private recover(d: number) {
    if (!this.has(d) || !this.D.includes(d)) return;
    const m = this.manOf(d) || this.O.find((a) => !this.D.some((x) => this.a(x).man === a)) || this.O[0]!;
    this.a(d).close = CUERPO;
    this.defend(d, m);
  }
  private jobs: { t: number; f: () => void }[] = [];
  later(s: number, f: () => void) { this.jobs.push({ t: this.t + s, f }); }

  // ───────────── acabar: el tiro ─────────────
  /** Lleva el balón al que tira, en el sitio exacto, y lo suelta. Devuelve en qué momento llega al aro. */
  *finish(e: number[], ctx: { putback: boolean; fast: boolean; post: boolean; lob: boolean; foul: number }): Gen {
    const p1 = e[4]!, xy = this.shotXY(e), kind = (e[6]! % 100) % 10, pts = Math.floor((e[6]! % 100) / 10), made = e[0] === EV.MADE;
    const block = !made && Math.floor(e[6]! / 100) % 10 === 1 && this.has(e[5]!) ? e[5]! : 0;
    const look = [...rawSteps(e)].reverse().find(([c, a]) => c === META.LOOK && a === p1)?.[2];
    const A = this.a(p1), hoop = this.hoop();
    A.pose = POSE.READY; A.look = null;
    yield* this.until(() => !this.fly, 1);
    // Que lo tenga él: si dio la asistencia otro, el pase sale de ese.
    if (this.own !== p1) {
      const giver = made && e[5] && e[5] !== p1 && this.O.includes(e[5]!) ? e[5]! : 0;
      if (giver && this.own && this.own !== giver) yield* this.pass(giver);
      if (kind >= 2) {
        this.go(p1, xy, 6.4); A.look = this.own || null;
        yield* this.until(() => this.near(p1, xy, 0.6), 1.3);
        yield* this.ensure(p1);
        A.look = null;
      } else {
        this.go(p1, [xy[0], Math.max(6, xy[1])], 6.6);
        yield* this.until(() => this.dist(p1, xy) < 1.6, 1.4);
        yield* this.ensure(p1, { bounce: this.rng.chance(0.4) });
      }
    }
    for (const id of this.D) if (this.a(id).pose === POSE.UP) this.a(id).close = 0.8;
    const d1 = this.defOf(p1);
    const H = this.H(p1);
    let kindAct: ActKind;
    let rel: [number, number, number];
    const word = kind === 3 ? 'tira de tres' : kind === 2 ? 'tira de media distancia' : '';
    if (kind >= 2) {
      const dribbled = this.hold === HOLD.DRIB;
      if (this.dist(p1, xy) > 0.5) {
        if (this.dist(p1, xy) > 1.2) this.hold = HOLD.DRIB;
        this.go(p1, xy, 5.8);
        if (this.dist(p1, xy) > 2.5) this.slow(d1, 0.6, 0.6);
        yield* this.until(() => this.dist(p1, xy) < 0.55 + hyp(A.vx, A.vz) * 0.1, 3.4);
      }
      const pre = ACT_T.tiro[0], yaw = Math.atan2(hoop[0] - toWorld(this.off, xy)[0], hoop[1] - toWorld(this.off, xy)[1]);
      this.rail(p1, toWorld(this.off, xy), 0.34);
      this.hold = HOLD.CHEST;
      kindAct = 'tiro';
      this.act(p1, 'tiro', this.t + pre, yaw);
      A.look = hoop;
      this.say(`${this.nm(p1)} ${word}${dribbled ? ' tras bote' : ''}`, p1, look);
      this.contest(p1, block, this.t + pre, look ?? 40);
      yield* this.pause(pre);
      rel = [A.x + Math.sin(yaw) * 0.2, H * 1.13 + 0.42, A.z + Math.cos(yaw) * 0.2];
    } else {
      // Al aro: los dos últimos pasos y el salto, clavados.
      const from = this.P(p1), fd = hyp(from[0], from[1]);
      const nearBy = fd < 21;
      const u: XY = fd > 5 ? [from[0] / fd, from[1] / fd] : [Math.sign(xy[0]) || 1, 0.4];
      const h = this.a(p1).h, big = h >= 203;
      const dunk = kind === 0 && made && !ctx.foul && (ctx.fast ? this.rng.chance(big ? 0.75 : h >= 195 ? 0.5 : 0.16) : ctx.lob ? this.rng.chance(big ? 0.75 : 0.35) : ctx.putback ? this.rng.chance(big ? 0.3 : 0.06) : this.rng.chance(big ? 0.4 : h >= 195 ? 0.2 : 0.05));
      // Desde dónde lo suelta: en la pintura, donde dice el tiro; bajo el aro, a un brazo.
      const spot: XY = kind === 1 ? [xy[0], xy[1]] : dunk ? [u[0] * 6.4, Math.max(-2, u[1] * 6.4)] : [clamp(xy[0] * 0.5 + u[0] * 7.5, -13, 13), clamp(xy[1] * 0.4 + u[1] * 7.5, -7, 13)];
      kindAct = dunk ? 'mate' : ctx.post && kind === 1 ? 'gancho' : kind === 1 && nearBy && ctx.post ? 'gancho' : kind === 1 && !ctx.post && this.dist(p1, spot) < 0.9 ? 'tiro' : 'bandeja';
      const pre = ACT_T[kindAct][0], v = nearBy ? 3.4 : 6;
      const w = toWorld(this.off, spot);
      if (this.dist(p1, spot) > v * pre + 0.6) {
        if (this.hold !== HOLD.DRIB && !ctx.lob) this.hold = HOLD.DRIB;
        this.go(p1, spot, v + 0.6);
        yield* this.until(() => this.dist(p1, spot) < v * pre * 0.95, 3.4);
      }
      this.hold = HOLD.CHEST;
      const yaw = Math.atan2(hoop[0] - w[0], hoop[1] - w[1]);
      this.rail(p1, w, pre, dunk ? 0.4 : kindAct === 'tiro' || kindAct === 'gancho' ? 0 : 1.6);
      A.look = hoop;
      const left = toLocal(this.off, w[0], w[1])[0] < 0;
      this.act(p1, kindAct, this.t + pre, yaw, kindAct === 'bandeja' && left);
      this.say(dunk ? `${this.nm(p1)} se cuelga…` : kindAct === 'gancho' ? `${this.nm(p1)} tira un gancho` : kindAct === 'bandeja' ? (kind === 1 ? `${this.nm(p1)} suelta la bomba` : `${this.nm(p1)} entra a canasta`) : `${this.nm(p1)} tira en la pintura`, p1, look);
      this.contest(p1, block, this.t + pre, look ?? 50);
      if (ctx.foul && this.has(ctx.foul)) { this.go(ctx.foul, [spot[0] * 1.2 + 4, spot[1] + 5], 7); this.a(ctx.foul).look = p1; this.act(ctx.foul, 'punteo', this.t + pre, null); }
      yield* this.pause(pre);
      rel = dunk ? [lerp(A.x, hoop[0], 0.9), SCENE.RIM + 0.2, lerp(A.z, hoop[1], 0.9)] : [A.x + Math.sin(yaw) * 0.3, H * 1.1 + (kindAct === 'bandeja' ? 0.75 : 0.4), A.z + Math.cos(yaw) * 0.3];
    }
    // Sale el balón.
    this.up = false;
    if (ctx.foul) { this.later(0.12, () => this.big('FALTA', (1 - this.off) as 0 | 1, false)); }
    this.own = 0; this.hold = HOLD.AIR; this.lastTouch = p1;
    [this.b.x, this.b.y, this.b.z] = rel;
    const rim: [number, number, number] = [hoop[0], SCENE.RIM, hoop[1]];
    const D = hyp(rel[0] - rim[0], rel[2] - rim[2]);
    if (block) {
      const B = this.a(block);
      let hit = false;
      this.throwTo(() => [lerp(rel[0], rim[0], 0.16) * 0.5 + 0.5 * (B.x * 0.4 + rel[0] * 0.6), rel[1] + 0.34, lerp(rel[2], rim[2], 0.16) * 0.5 + 0.5 * (B.z * 0.4 + rel[2] * 0.6)], 0.1, 2, () => { hit = true; });
      yield* this.until(() => hit, 0.3);
      this.lastTouch = block;
      this.big('¡TAPÓN!', this.a(block).team, true);
      this.say(`¡Tapón de ${this.nm(block)}!`, block);
      const ang = Math.atan2(rel[0] - rim[0], rel[2] - rim[2]) + (this.rng.next() - 0.5) * 1.6;
      this.b.vx = Math.sin(ang) * 4.2; this.b.vz = Math.cos(ang) * 4.2; this.b.vy = 1.2;
      return;
    }
    const T = kindAct === 'mate' ? 0.07 : clamp(0.42 + D * 0.105, 0.42, 1.3);
    const side = this.off;
    let there = false;
    const dx = this.rng.next() - 0.5, dz = this.rng.next() - 0.5, off = made ? 0 : 0.2;
    this.throwTo(() => [rim[0] + dx * 2 * off, SCENE.RIM + (made ? 0 : 0.08), rim[2] + dz * 2 * off], T, kindAct === 'mate' ? 2 : SCENE.G, () => { there = true; });
    this.crash(e);
    yield* this.until(() => there, T + 0.1);
    this.marks.push({ t: this.t, k: 'rim', side, made });
    if (made) {
      this.marks.push({ t: this.t, k: 'pts', side, pts });
      this.big(ctx.foul ? `+${pts} Y FALTA` : kindAct === 'mate' ? '¡MATE!' : pts === 3 ? '¡TRIPLE!' : `+${pts}`, side, true);
      this.say(pts === 3 ? `¡Triple de ${this.nm(p1)}!` : kindAct === 'mate' ? `¡Mate de ${this.nm(p1)}!` : `Canasta de ${this.nm(p1)}`, p1);
      this.b.vx = (this.b.x - rel[0]) * 0.12; this.b.vz = (this.b.z - rel[2]) * 0.12; this.b.vy = kindAct === 'mate' ? -5.5 : -1.8;
      if (kindAct === 'mate' || (pts === 3 && this.rng.chance(0.45)) || ctx.foul) this.later(kindAct === 'mate' ? 0.75 : 0.3, () => { if (this.O.includes(p1)) this.act(p1, 'celebra', this.t + ACT_T.celebra[0]); });
    } else this.say('No entra', p1);
    A.look = null;
  }
  /** El que defiende puntea (más tarde cuanto más solo está el que tira) y el que tapona salta con él. */
  private contest(p1: number, block: number, tImp: number, look: number) {
    const A = this.a(p1), d1 = this.defOf(p1);
    if (block) {
      const B = this.a(block), hoop = this.hoop();
      const ux = hoop[0] - A.tx, uz = hoop[1] - A.tz, u = hyp(ux, uz) || 1;
      const w: XY = [A.tx + (ux / u) * Math.min(0.95, u * 0.6) + (this.rng.next() - 0.5) * 0.3, A.tz + (uz / u) * Math.min(0.95, u * 0.6) + 0.25];
      B.close = 0.6;
      this.rail(block, w, Math.max(0.3, tImp - this.t));
      B.look = p1; B.pose = POSE.DEF;
      this.act(block, 'tapon', tImp + 0.07, Math.atan2(A.tx - w[0], A.tz - w[1]));
      this.later(tImp - this.t + 0.8, () => { B.close = CUERPO; B.look = null; });
    }
    if (d1 && d1 !== block && this.has(d1)) {
      const d = this.a(d1);
      this.defend(d1, p1, 0.82); d.sp = 7;
      const far = hyp(d.x - A.x, d.z - A.z);
      if (far < 3.2) this.act(d1, 'punteo', tImp + clamp((far - 1.2) * 0.12 + (look - 40) * 0.004, 0.02, 0.3), null);
      this.later(tImp - this.t + 0.5, () => this.defend(d1, p1));
    }
  }
  /** Al salir el tiro: los de dentro cierran el rebote o cargan, y el que lo va a coger ya va a por él. */
  private crash(e: number[]) {
    this.D.forEach((id) => { const a = this.a(id); if (a.busy > this.t + 0.3) return; const m = this.manOf(id), p = m && this.has(m) ? this.P(m) : this.P(id), d = hyp(p[0], p[1]) || 1; if (d < 62) { this.go(id, [(p[0] / d) * 22, Math.max(4, (p[1] / d) * 22)], 5.4); a.pose = POSE.BOX; } });
    this.O.forEach((id, i) => { if (id === e[4] || i < 2) return; const a = this.a(id), p = this.P(id), d = hyp(p[0], p[1]) || 1; if (d < 60 && a.busy < this.t + 0.3) this.go(id, [(p[0] / d) * 26, Math.max(5, (p[1] / d) * 26)], 5.4); });
  }
  /** El rechace hasta las manos del que rebotea. */
  *rebound(id: number, offensive: boolean, wasBlock: boolean): Gen {
    const R = this.a(id), h = this.hoop();
    let dx = R.x - h[0], dz = R.z - h[1]; const d = hyp(dx, dz) || 1; dx /= d; dz /= d;
    const inw = -Math.sign(h[0]);
    const far = d > 4.6;
    const D = far ? 3.6 : clamp(d * 0.72, 1.05, 2.5);
    let w: XY = [h[0] + dx * D, h[1] + dz * D];
    if (Math.abs(w[0]) > 13.6) w = [h[0] + inw * 0.6, h[1] + dz * D];
    const from: [number, number, number] = [this.b.x, this.b.y, this.b.z];
    const need = hyp(R.x - w[0], R.z - w[1]) / 5.6;
    let got = false;
    const jump = !far && !wasBlock;
    const T = clamp(Math.max(jump ? 0.52 : 0.75, need), 0.5, 1.5);
    const g = SCENE.G;
    R.close = 0.55; R.pose = POSE.READY; R.look = [this.b.x, this.b.z];
    this.rail(id, [w[0], w[1]], Math.max(0.3, T - 0.02));
    if (jump) this.act(id, 'rebote', this.t + T, Math.atan2(from[0] - w[0], from[2] - w[1]));
    else this.act(id, 'recibe', this.t + T, null);
    const H = this.H(id);
    this.throwTo(() => { const y = R.yaw; return jump ? [R.x + Math.sin(y) * 0.14, H * 1.16 + 0.45, R.z + Math.cos(y) * 0.14] : [R.x + Math.sin(y) * 0.4, H * 0.5, R.z + Math.cos(y) * 0.4]; }, T, g, () => { this.give(id, jump ? HOLD.HIGH : HOLD.CHEST); got = true; }, !jump && T > 0.7);
    yield* this.until(() => got, T + 0.2);
    this.say(offensive ? `Rebote en ataque de ${this.nm(id)}` : `Rebote de ${this.nm(id)}`, id);
    if (offensive) this.big('REBOTE', this.off, true);
    R.look = null;
    yield* this.pause(jump ? 0.34 : 0.1);
    R.close = CUERPO;
    this.hold = HOLD.CHEST;
    for (const a of this.A) if (a.pose === POSE.BOX) a.pose = POSE.READY;
  }

  // ───────────── pérdidas, faltas y tiros libres ─────────────
  *turnover(e: number[]): Gen {
    const p1 = e[4]!, st = e[5]!;
    if (!this.has(p1)) return;
    yield* this.until(() => !this.fly, 1);
    const side = this.off;
    if (st && this.has(st)) {
      const S = this.a(st);
      if (this.own !== p1) yield* this.ensure(p1, { hold: HOLD.DRIB });
      const mine = this.defOf(p1) === st || hyp(S.x - this.a(p1).x, S.z - this.a(p1).z) < 2.6;
      if (mine) {
        // Se la quita al bote.
        this.hold = HOLD.DRIB;
        S.close = 0.6;
        S.look = p1;
        const lim = this.t + 1.1;
        while (this.t < lim && hyp(S.x - this.a(p1).x, S.z - this.a(p1).z) > 1.15) { this.goW(st, [this.a(p1).x, this.a(p1).z], 7.4); yield 0; }
        this.act(st, 'robo', this.t + ACT_T.robo[0], this.yawTo(st, [this.a(p1).x, this.a(p1).z]));
        yield* this.pause(ACT_T.robo[0]);
        const back = this.hoop((1 - side) as 0 | 1);
        this.own = 0; this.hold = HOLD.AIR; this.lastTouch = st;
        this.b.vx = Math.sign(back[0] - this.b.x) * 2.6; this.b.vz = (S.z - this.b.z) * 1.4; this.b.vy = 1;
        this.goW(st, [this.b.x + this.b.vx * 0.5, this.b.z + this.b.vz * 0.5], 7);
        yield* this.pause(0.25);
        yield* this.pick(st);
        this.hold = HOLD.DRIB;
      } else {
        // Corta un pase: va hacia el que defiende el ladrón y este se cruza.
        const m = this.manOf(st) && this.manOf(st) !== p1 ? this.manOf(st) : this.O.find((x) => x !== p1)!;
        const P = this.a(p1), M = this.a(m);
        P.look = m; this.hold = HOLD.CHEST;
        this.act(p1, 'pase', this.t + ACT_T.pase[0], this.yawTo(p1, [M.x, M.z]));
        let w: XY = [lerp(M.x, P.x, 0.3), lerp(M.z, P.z, 0.3)];
        const far = hyp(S.x - w[0], S.z - w[1]);
        if (far > 4.5) w = [lerp(S.x, w[0], 4.5 / far), lerp(S.z, w[1], 4.5 / far)];
        const T = clamp(Math.max(hyp(P.x - w[0], P.z - w[1]) / 11, Math.min(far, 4.5) / 6 - ACT_T.pase[0]), 0.25, 0.9);
        this.rail(st, w, ACT_T.pase[0] + T, 2.5);
        yield* this.pause(ACT_T.pase[0]);
        let got = false;
        [this.b.x, this.b.y, this.b.z] = this.handAt(p1, 0.66);
        this.act(st, 'recibe', this.t + T);
        this.throwTo(() => this.handAt(st, 0.7), T, 3, () => { this.give(st, HOLD.DRIB); got = true; });
        yield* this.until(() => got, T + 0.2);
        P.look = null;
      }
      S.close = CUERPO; S.look = null;
      this.big('¡ROBO!', (1 - side) as 0 | 1, true);
      this.say(`${this.nm(st)} la roba`, st);
      yield* this.pause(0.12);
      this.how = 'live';
      return;
    }
    // Sin robo: se le escapa o el pase se va fuera.
    if (this.own !== p1) yield* this.ensure(p1, { hold: HOLD.DRIB });
    const P = this.a(p1), z = P.z >= 0 ? 1 : -1;
    if (this.rng.chance(0.55)) {
      P.look = [P.x + 2, z * 9];
      this.act(p1, 'pase', this.t + ACT_T.pase[0], this.yawTo(p1, [P.x + Math.sign(this.hoop()[0]) * 2, z * 9]));
      yield* this.pause(ACT_T.pase[0]);
      this.own = 0; this.hold = HOLD.AIR;
      this.b.y = this.H(p1) * 0.66; this.b.vx = Math.sign(this.hoop()[0]) * 3; this.b.vz = z * 9; this.b.vy = 1.4;
      yield* this.until(() => Math.abs(this.b.z) > 8.1, 1.4);
    } else {
      this.own = 0; this.hold = HOLD.AIR;
      this.b.vx = P.vx * 0.7 + (this.rng.next() - 0.5) * 2; this.b.vz = z * 6.4; this.b.vy = 1.6;
      yield* this.until(() => Math.abs(this.b.z) > 8 || Math.abs(this.b.x) > 14.6, 1.5);
    }
    P.look = null;
    this.big('PÉRDIDA', side, false);
    this.say(`Pérdida de ${this.nm(p1)}`, p1);
    yield* this.pause(0.4);
    this.b.vx *= 0.2; this.b.vz *= 0.2;
    this.how = 'dead';
  }
  *foul(e: number[]): Gen {
    const d = e[4]!, a = e[5]!, shooting = e[6] === 1;
    this.fouls.set(d, (this.fouls.get(d) ?? this.I.snap.fouls[d] ?? 0) + 1);
    const n = this.fouls.get(d)!;
    if (!shooting && this.has(d) && this.has(a)) {
      const A = this.a(a), D = this.a(d);
      D.close = 0.55; D.look = a;
      const lim = this.t + 1.3;
      while (this.t < lim && hyp(D.x - A.x, D.z - A.z) > 0.95) { this.goW(d, [A.x, A.z], 7.2); yield 0; }
      this.act(d, 'robo', this.t + 0.1, this.yawTo(d, [A.x, A.z]));
      yield* this.pause(0.1);
      this.act(a, 'choque', this.t + 0.08, null);
      this.goW(d, [D.x, D.z], 1);
      this.later(0.5, () => { D.close = CUERPO; D.look = null; });
    }
    if (!shooting) this.big('FALTA', (1 - this.off) as 0 | 1, false);
    this.say(`Falta de ${this.nm(d)} a ${this.nm(a)} (lleva ${n})`, d);
    for (const x of this.A) if (x.id !== d && x.id !== a) this.goW(x.id, [x.x + x.vx * 0.3, x.z + x.vz * 0.3], 2);
    yield* this.pause(shooting ? 0.75 : 0.6);
  }
  private fouls = new Map<number, number>();
  /** Colocarse para los tiros libres: tres defensores y dos atacantes en la zona, el resto detrás. */
  *line(p1: number): Gen {
    this.up = false;
    this.pace(1.7);
    this.fly = null; this.own = 0;
    const opp = this.D, mates = this.O.filter((x) => x !== p1);
    const slots: [number, XY][] = [];
    const bigD = [...opp].reverse(), bigO = [...mates].reverse();
    if (bigD[0]) slots.push([bigD[0], [-29, 8]]);
    if (bigD[1]) slots.push([bigD[1], [29, 8]]);
    if (bigO[0]) slots.push([bigO[0], [-29, 18.5]]);
    if (bigO[1]) slots.push([bigO[1], [29, 18.5]]);
    if (bigD[2]) slots.push([bigD[2], [-29, 29]]);
    if (bigD[3]) slots.push([bigD[3], [-20, 78]]);
    if (bigD[4]) slots.push([bigD[4], [22, 76]]);
    if (bigO[2]) slots.push([bigO[2], [-44, 72]]);
    if (bigO[3]) slots.push([bigO[3], [46, 70]]);
    const hoop = this.hoop();
    for (const [id, p] of slots) { this.go(id, p, 4.6); const a = this.a(id); a.look = p[1] < 40 ? toWorld(this.off, [0, p[1]]) : hoop; a.pose = POSE.READY; }
    this.go(p1, [0, 43.5], 4.4); this.a(p1).look = hoop; this.a(p1).pose = POSE.IDLE;
    yield* this.until(() => this.near(p1, [0, 43.5], 0.5) && slots.filter(([id, p]) => this.near(id, p, 0.9)).length >= slots.length - 2, 3.4);
    this.lane = slots.map(([id]) => id);
    this.pace(1.1);
  }
  private lane: number[] = [];
  *freeThrow(e: number[], last: boolean, n: number, of: number): Gen {
    const p1 = e[4]!, made = e[0] === EV.FT_MADE, hoop = this.hoop(), A = this.a(p1);
    // Le devuelven el balón.
    let got = false;
    this.throwTo(() => this.handAt(p1, 0.6), n === 1 ? 0.45 : 0.6, 5, () => { this.give(p1, HOLD.DRIB); got = true; });
    this.act(p1, 'recibe', this.t + (n === 1 ? 0.45 : 0.6), null);
    yield* this.until(() => got, 0.8);
    this.say(`Tiro libre ${n} de ${of}: ${this.nm(p1)}`, p1);
    A.look = hoop;
    yield* this.pause(n === 1 ? 0.75 : 0.5);
    this.hold = HOLD.CHEST;
    const yaw = this.yawTo(p1, hoop), pre = ACT_T.libre[0];
    this.act(p1, 'libre', this.t + pre, yaw);
    yield* this.pause(pre);
    this.own = 0; this.hold = HOLD.AIR; this.lastTouch = p1;
    [this.b.x, this.b.y, this.b.z] = [A.x + Math.sin(yaw) * 0.22, this.H(p1) * 1.13 + 0.05, A.z + Math.cos(yaw) * 0.22];
    let there = false;
    const j = made ? 0 : 0.18, q = this.rng.next() < 0.5 ? -1 : 1;
    this.throwTo(() => [hoop[0] + j, SCENE.RIM + (made ? 0 : 0.08), hoop[1] + q * j], 0.92, SCENE.G, () => { there = true; });
    if (last) this.later(0.3, () => { for (const id of this.lane) if (this.has(id) && this.toHoop(id) < 5) { const p = this.P(id), d = hyp(p[0], p[1]); this.go(id, [(p[0] / d) * 19, Math.max(4, (p[1] / d) * 19)], 4.6); this.a(id).look = hoop; } });
    yield* this.until(() => there, 1);
    this.marks.push({ t: this.t, k: 'rim', side: this.off, made });
    if (made) {
      this.marks.push({ t: this.t, k: 'pts', side: this.off, pts: 1 });
      this.big('+1', this.off, true);
      this.say(`Entra el tiro libre de ${this.nm(p1)}`, p1);
      this.b.vx = this.b.vz = 0; this.b.vy = -1.8;
    } else {
      this.big('FALLA', this.off, false);
      this.say(`${this.nm(p1)} falla el tiro libre`, p1);
      this.b.vx = (this.rng.next() - 0.5) * 2 - Math.sign(hoop[0]) * 1.2; this.b.vz = (this.rng.next() - 0.5) * 2.4; this.b.vy = 2;
    }
    if (!last) yield* this.pause(0.42);
  }

  // ───────────── contraataque ─────────────
  *fastBreak(e: number[], a: number): Gen {
    this.up = false;
    this.pace(1);
    const lanes: XY[] = [[-36, 14], [36, 14], [-60, 40], [60, 40], [0, 84]];
    this.say(`Contraataque de ${this.nm(a)}`, a);
    const shot = e[0] !== EV.TOV, kind = shot ? (e[6]! % 100) % 10 : 0, xy = shot ? this.shotXY(e) : ([0, 30] as XY);
    let li = 0;
    for (const id of this.O) { if (id === a) continue; if (id === e[4] && shot) this.go(id, kind >= 2 ? xy : [xy[0], Math.max(16, xy[1])], 7.4); else this.go(id, lanes[li++]!, 6.8); this.a(id).look = null; }
    // Los defensores vuelven, pero llegan tarde.
    this.D.forEach((id, i) => { this.go(id, [i % 2 ? 12 : -12, 10 + i * 12], 5.6 - (i > 2 ? 0.6 : 0)); this.a(id).pose = POSE.DEF; this.slow(id, 0.55, 0.7); });
    if (this.own !== a && this.own) {
      this.go(a, kind >= 2 && e[4] === a ? xy : [Math.sign(this.P(a)[0] || 1) * 12, 40], 7.6);
      yield* this.pause(0.45);
      yield* this.pass(a, { lob: this.dist(a, this.P(this.own)) > 7, hold: HOLD.DRIB });
    } else if (!this.own) yield* this.ensure(a, { hold: HOLD.DRIB });
    this.hold = HOLD.DRIB;
    const fin: XY = kind >= 2 && e[4] === a ? xy : e[4] === a ? [Math.sign(xy[0] || 1) * 8, 34] : [Math.sign(this.P(a)[0] || 1) * 14, 42];
    this.go(a, fin, 7.4);
    this.a(a).look = null;
    yield* this.until(() => this.near(a, fin, 1.2), 4);
    for (const [x, d] of this.guard) if (x !== e[4]) this.defend(d, x);
  }

  // ───────────── la posesión entera ─────────────
  *run(): Gen {
    const I = this.I, ev = I.events;
    const kinds = (n: number) => ev.some((e) => e[0] === n);
    const main = ev.filter((e) => ([EV.MADE, EV.MISS, EV.FT_MADE, EV.FT_MISS, EV.OREB, EV.DREB, EV.TOV, EV.FOUL, EV.SUB] as number[]).includes(e[0]!));
    const firstPlay = ev.find((e) => e[0] === EV.MADE || e[0] === EV.MISS || e[0] === EV.TOV);
    const start = kinds(EV.START), tout = ev.find((e) => e[0] === EV.TIMEOUT);
    this.clock(I.snap.clock, 0);
    const { dir, ball } = this.setHomes(firstPlay);
    let D = dir, handler = ball;
    const steps0 = firstPlay ? rawSteps(firstPlay).filter(([c]) => c < META.LOOK) : [];
    const brk = steps0.find(([c]) => c === ST.BREAK);
    const c = I.carry;
    if (start) yield* this.tip(I.snap.period, handler);
    else if (tout) {
      this.big(`TIEMPO MUERTO`, tout[3] as 0 | 1, true);
      this.say('Vuelven del tiempo muerto');
      const br = this.carrier(handler);
      this.formSide(br);
      yield* this.sideline(br, this.b.x);
      yield* this.bring(br);
    } else if (c?.how === 'live' && c.ball.own && this.O.includes(c.ball.own)) {
      if (this.own === 0) this.give(c.ball.own, HOLD.CHEST);
      if (!brk) {
        const r = this.own, br = [this.O[0], this.O[1]].includes(r) ? r : this.carrier(handler);
        this.settle(5.8, [r, br]);
        if (br !== r) {
          const R = this.a(r), s = Math.sign(this.hoop()[0]);
          this.goW(br, [clamp(R.x + s * 3.2, -10, 10), clamp(R.z + (R.z >= 0 ? -1 : 1) * 2.4, -5.5, 5.5)], 6.4);
          this.a(br).look = r;
          yield* this.until(() => hyp(this.a(br).x - R.x, this.a(br).z - R.z) < 4.6, 1.3);
          yield* this.pass(br, { hold: HOLD.DRIB });
          this.a(br).look = null;
          this.go(r, this.home[r]!, 6);
        }
        yield* this.bring(br);
      }
    } else if (c?.how === 'made') {
      const br = this.carrier(handler);
      yield* this.inbound(br);
      yield* this.bring(br);
    } else if (!brk) {
      const br = this.carrier(handler);
      yield* this.sideline(br, this.b.x);
      yield* this.bring(br);
    }
    // Lo que pasó, en orden.
    let putback = 0;
    let ft = 0, ftOf = 0, lined = false;
    for (let i = 0; i < main.length; i++) {
      const e = main[i]!;
      if (e[2] !== undefined && e[0] !== EV.SUB) this.clock(e[2]!);
      switch (e[0]) {
        case EV.SUB: this.swap(e[3] as 0 | 1, e[4]!, e[5]!); break;
        case EV.FOUL: {
          const nxt = main.slice(i + 1).find((x) => x[0] !== EV.SUB);
          const fts = !!nxt && (nxt[0] === EV.FT_MADE || nxt[0] === EV.FT_MISS);
          // Tras un tiro con falta, el balón sigue su camino; si no, se para la jugada donde esté.
          if (e[6] !== 1) {
            if (this.own === 0 && !this.fly) yield* this.ensure(this.O[0]!);
            yield* this.pause(0.5);
          }
          yield* this.foul(e);
          if (!fts) {
            // Sacan de banda y se rehace la jugada.
            const nx = main.slice(i + 1).find((x) => x[0] === EV.MADE || x[0] === EV.MISS || x[0] === EV.TOV);
            for (let j = i + 1; j < main.length && main[j]![0] === EV.SUB; j++) { const s = main[j]!; this.swap(s[3] as 0 | 1, s[4]!, s[5]!); i = j; }
            if (!nx) { this.how = 'dead'; break; }
            const h = this.setHomes(nx); D = h.dir; handler = h.ball;
            const br = this.carrier(handler), hp = this.hoop();
            yield* this.sideline(br, clamp(this.b.x, Math.min(hp[0], hp[0] * 0.05), Math.max(hp[0], hp[0] * 0.05)));
            yield* this.bring(br, 5.4);
          }
          break;
        }
        case EV.FT_MADE: case EV.FT_MISS: {
          if (!lined) {
            ft = 0;
            // Cuántos tira seguidos.
            let j = i; ftOf = 0;
            while (j < main.length && (main[j]![0] === EV.FT_MADE || main[j]![0] === EV.FT_MISS || main[j]![0] === EV.SUB)) { if (main[j]![0] !== EV.SUB) ftOf++; j++; }
            yield* this.line(e[4]!);
            lined = true;
          }
          ft++;
          yield* this.freeThrow(e, ft === ftOf, ft, ftOf);
          if (ft === ftOf) { lined = false; this.how = e[0] === EV.FT_MADE ? 'made' : 'dead'; if (e[0] === EV.FT_MADE) yield* this.pause(0.3); for (const a of this.A) a.look = null; }
          break;
        }
        case EV.OREB: case EV.DREB: {
          const id = e[4]!, offensive = e[0] === EV.OREB;
          if (!this.has(id)) break;
          yield* this.rebound(id, offensive, this.lastTouch !== 0 && this.D.includes(this.lastTouch));
          if (!offensive) { this.how = 'live'; break; }
          const nx = main.slice(i + 1).find((x) => x[0] !== EV.SUB);
          const shot = nx && (nx[0] === EV.MADE || nx[0] === EV.MISS);
          if (shot && !rawSteps(nx).some(([q]) => q === META.SET) && nx[4] === id) { putback = id; break; }
          // Se vuelve a empezar: la saca al que la lleva y todos abren.
          const np = main.slice(i + 1).find((x) => x[0] === EV.MADE || x[0] === EV.MISS || x[0] === EV.TOV);
          const h = this.setHomes(np); D = h.dir; handler = h.ball;
          const br = this.carrier(handler);
          this.settle(6, [id]);
          if (br !== id) { yield* this.until(() => this.near(br, this.home[br]!, 2.2), 1.2); this.a(br).look = id; yield* this.pass(br, { hold: HOLD.DRIB }); this.a(br).look = null; this.go(id, this.home[id]!, 5.4); }
          yield* this.bring(br);
          yield* this.pause(0.2);
          break;
        }
        case EV.TOV: {
          if (rawSteps(e).some(([q]) => q === ST.BREAK)) yield* this.fastBreak(e, brk?.[1] && this.O.includes(brk[1]) ? brk[1] : e[4]!);
          else { yield* this.toHandler(handler); yield* this.play(e, D); }
          yield* this.turnover(e);
          break;
        }
        case EV.MADE: case EV.MISS: {
          if (!this.O.includes(e[4]!)) break;
          const st = rawSteps(e).filter(([q]) => q < META.LOOK);
          const b = st.find(([q]) => q === ST.BREAK);
          const nx = main.slice(i + 1).find((x) => x[0] !== EV.SUB);
          const foul = nx && nx[0] === EV.FOUL && nx[6] === 1 ? nx[4]! : 0;
          if (putback === e[4]) { /* directo desde el rebote */ }
          else if (b && this.O.includes(b[1])) yield* this.fastBreak(e, b[1]);
          else { yield* this.toHandler(handler); yield* this.play(e, D); }
          const lastPass = [...st].reverse().find(([q]) => q === ST.ROLL || q === ST.CUT);
          yield* this.finish(e, { putback: putback === e[4], fast: !!b, post: st.some(([q, a]) => q === ST.POST && a === e[4]), lob: !!lastPass, foul });
          putback = 0;
          this.how = e[0] === EV.MADE ? 'made' : 'dead';
          if (e[0] === EV.MADE && !nx) yield* this.pause(0.34);
          else if (!nx) yield* this.pause(0.8);
          break;
        }
        default: break;
      }
    }
    if (!main.length) yield* this.pause(0.6);
    this.clock(I.endClock);
  }
  /** Si la sube otro, se la pasa al que empieza la jugada (salvo que ya la reciba en su primer paso). */
  private *toHandler(h: number): Gen {
    if (!this.O.includes(h) || this.own === h) { yield* this.pause(0.15); return; }
    const i = this.O.indexOf(h);
    if (i >= 2 || !this.own) return; // los que reciben al poste, en el codo… lo hacen en su paso
    yield* this.until(() => this.near(h, this.home[h]!, 1.6), 1);
    yield* this.pass(h, { hold: HOLD.DRIB });
    this.go(h, this.home[h]!, 5);
  }

  /** Salto inicial (y prórrogas) o saque de banda en el centro. */
  *tip(period: number, handler: number): Gen {
    const jump = period === 1 || period >= 5;
    const label = period === 1 ? 'EMPIEZA EL PARTIDO' : period <= 4 ? `${period}º CUARTO` : 'PRÓRROGA';
    this.cut = true;
    const br = this.carrier(handler);
    if (!jump) {
      this.formSide(br, 0);
      this.big(label, this.off, true);
      yield* this.pause(0.5);
      yield* this.sideline(br, 0);
      yield* this.bring(br);
      return;
    }
    const tall = (s: 0 | 1) => [...this.court[s]].sort((a, b) => this.I.height(b) - this.I.height(a))[0]!;
    const J = [tall(0), tall(1)];
    // El local ataca a la derecha: su saltador mira hacia allí.
    for (const s of [0, 1] as const) {
      const rest = this.court[s].filter((x) => x !== J[s]);
      const g = s === 0 ? -1 : 1;
      this.put(J[s]!, [g * 0.62, 0], [0, 0]);
      const pts: XY[] = [[g * 2.9, 1.4], [g * 2.6, -2.1], [-g * 1.6, 3.2], [-g * 1.2, -3.4]];
      rest.forEach((id, i) => this.put(id, pts[i]!, [0, 0]));
    }
    this.b = { x: 0, y: 2.2, z: 0.2, vx: 0, vy: 0, vz: 0 };
    this.own = 0;
    this.big(label, this.off, true);
    yield* this.hang(0.8, 2.2);
    for (const j of J) { this.a(j).close = 0.5; this.a(j).look = [0, 0]; }
    let top = false;
    const win = J[this.off]!, los = J[1 - this.off]!;
    this.act(win, 'tapon', this.t + 0.78, null); this.act(los, 'tapon', this.t + 0.82, null, true);
    this.throwTo(() => [0, 4.1, 0.05], 0.78, 9, () => { top = true; });
    yield* this.until(() => top, 1);
    const to = this.O.filter((x) => x !== win)[1]! === br ? br : br !== win ? br : this.O.find((x) => x !== win)!;
    this.act(to, 'recibe', this.t + 0.5);
    let got = false;
    this.throwTo(() => this.handAt(to, 0.7), 0.5, 7, () => { this.give(to, HOLD.DRIB); got = true; });
    yield* this.until(() => got, 0.8);
    for (const j of J) { this.a(j).close = CUERPO; this.a(j).look = null; }
    this.settle(5.6, [to]);
    yield* this.bring(to);
  }
  private *hang(s: number, y: number): Gen { const lim = this.t + s; while (this.t < lim) { this.b.y = y; this.b.vy = 0; this.b.vx = this.b.vz = 0; yield 0; } }
  put(id: number, w: XY, look: XY) { const a = this.a(id); a.x = a.tx = w[0]; a.z = a.tz = w[1]; a.vx = a.vz = 0; a.man = 0; a.yaw = Math.atan2(look[0] - w[0], look[1] - w[1]); }
  /** Coloca a los diez para un saque de banda (tras un corte). */
  private formSide(br: number, x?: number) {
    this.cut = true;
    const X = x ?? -this.hoop()[0] * 0.18;
    this.b = { x: X, y: SCENE.BALL, z: -7.6, vx: 0, vy: 0, vz: 0 };
    this.own = 0;
    for (const id of this.O) {
      const w = toWorld(this.off, this.home[id]!), h: XY = [lerp(w[0], X, 0.45), w[1] * 0.8];
      this.put(id, id === br ? [X + Math.sign(-this.hoop()[0]) * 2, -2.5] : h, [X, -7]);
      const d = this.defOf(id);
      if (d) { const hp = this.hoop(), q = this.a(id); this.put(d, [lerp(q.x, hp[0], 0.18), lerp(q.z, hp[1], 0.18)], [q.x, q.z]); }
    }
  }

  // ───────────── de principio a fin ─────────────
  build(off: 0 | 1, prev: 0 | 1 | null): Scene {
    this.off = off;
    const I = this.I;
    const c = I.follow ? I.carry : null;
    if (c) {
      c.ids.forEach((id, i) => { const p = c.pos[i]!; const a = this.add(id, c.team[i]!, p.x, p.z, p.yaw); a.vx = p.vx; a.vz = p.vz; a.tx = p.x + p.vx * 0.3; a.tz = p.z + p.vz * 0.3; });
      this.b = { x: c.ball.x, y: c.ball.y, z: c.ball.z, vx: c.ball.vx, vy: c.ball.vy, vz: c.ball.vz };
      if (c.ball.own && this.has(c.ball.own)) { this.own = c.ball.own; this.hold = c.ball.hold; }
      // Cambios entre jugadas: los que ya no están salen y entran los nuevos.
      for (const s of [0, 1] as const) {
        const was = c.court[s], now = this.court[s];
        const outs = was.filter((x) => !now.includes(x)), ins = now.filter((x) => !was.includes(x));
        // Los que ya se iban siguen hasta el banquillo.
        c.ids.forEach((x, i) => { if (c.team[i] === s && !was.includes(x) && !now.includes(x)) { this.goW(x, this.benchXZ(s), 6.5); const a = this.a(x); a.to = 1.8; a.close = 0.3; a.pose = POSE.IDLE; } });
        this.court[s] = now.map((x) => (ins.includes(x) ? outs[ins.indexOf(x)] ?? x : x));
        ins.forEach((x, i) => { if (outs[i] !== undefined) this.swap(s, x, outs[i]!); });
      }
    } else {
      this.cut = true;
      for (const s of [0, 1] as const) this.court[s].forEach((id, i) => this.add(id, s, s === 0 ? 1 : -1, i - 2, 0));
      this.natural(prev);
    }
    if (!c && I.events.length === 0) this.settle(5);
    const it = this.run();
    let r = it.next();
    let guard = 0;
    while (!r.done && guard++ < 30 * 75) {
      this.tick();
      if (this.jobs.length) { const now = this.jobs.filter((j) => j.t <= this.t); if (now.length) { this.jobs = this.jobs.filter((j) => j.t > this.t); for (const j of now) j.f(); } }
      r = it.next();
    }
    if (this.owns.length < 2) { this.tick(); this.tick(); }
    return this.pack();
  }
  /** Colocación de partida cuando no se viene de la jugada anterior (al saltar jugadas): lo que quedaría tras ella. */
  private natural(prev: 0 | 1 | null) {
    const c = this.I.carry;
    if (!c) return;
    // Los que atacaban, repartidos alrededor de su aro; los que defendían, con ellos.
    const P = prev ?? ((1 - this.off) as 0 | 1);
    const spots: XY[] = [[0, 70], [-50, 48], [50, 48], [-20, 20], [22, 12]];
    this.court[P].forEach((id, i) => this.put(id, toWorld(P, spots[i]!), this.hoop(P)));
    this.court[(1 - P) as 0 | 1].forEach((id, i) => { const s = spots[i]!; this.put(id, toWorld(P, [s[0] * 0.7, s[1] * 0.7]), toWorld(P, s)); });
    if (c.how === 'live' && c.ball.own && this.has(c.ball.own)) { const h = toWorld(P, [6, 14]); this.put(c.ball.own, h, [0, 0]); this.give(c.ball.own, HOLD.CHEST); this.b.x = h[0]; this.b.z = h[1]; this.b.y = 1.2; }
    else if (c.how === 'made') { const h = this.hoop(P); this.b = { x: h[0], y: 1.4, z: 0.2, vx: 0, vy: -2, vz: 0 }; }
    else this.b = { x: c.ball.x || this.hoop(P)[0] * 0.5, y: SCENE.BALL, z: -7.7, vx: 0, vy: 0, vz: 0 };
  }
  private pack(): Scene {
    const n = this.owns.length;
    const live = this.how === 'live' && this.own;
    const keep = this.A.filter((a) => a.to > this.t);
    // El reloj no puede ir hacia atrás dentro de la posesión.
    const ck = this.marks.filter((x) => x.k === 'clock') as { t: number; k: 'clock'; at: number }[];
    ck.forEach((x, i) => { if (i) x.at = Math.min(x.at, ck[i - 1]!.at); });
    return {
      k: this.I.k, off: this.off, n, dur: n * DT, ids: this.A.map((a) => a.id), team: this.A.map((a) => a.team),
      px: new Float32Array(this.frames), pose: new Uint8Array(this.poses), on: this.A.map((a) => [a.from, a.to]),
      ball: new Float32Array(this.balls), own: new Int16Array(this.owns.map((o) => (o ? this.A.findIndex((a) => a.id === o) : -1))), hold: new Uint8Array(this.holds),
      acts: this.acts.sort((a, b) => a.t - b.t), marks: this.marks.sort((a, b) => a.t - b.t), cut: this.cut,
      end: {
        k: this.I.k, how: this.how, off: this.off, court: [[...this.court[0]], [...this.court[1]]], ids: keep.map((a) => a.id), team: keep.map((a) => a.team),
        pos: keep.map((a) => ({ x: a.x, z: a.z, vx: a.vx, vz: a.vz, yaw: a.yaw })),
        ball: { ...this.b, own: live ? this.own : 0, hold: this.hold },
      },
    };
  }
}
type Gen = Generator<number, void, unknown>;

/** Quién ataca en una posesión. */
export function offenseOf(events: number[][]): 0 | 1 | null {
  for (const e of events) {
    if ([EV.MADE, EV.MISS, EV.FT_MADE, EV.FT_MISS, EV.TOV, EV.OREB].includes(e[0] as never)) return e[3] as 0 | 1;
    if (e[0] === EV.FOUL || e[0] === EV.DREB) return (1 - e[3]!) as 0 | 1;
  }
  return null;
}
/** Cómo acabó una posesión, para empezar la siguiente sin haberla visto. */
export function carryFrom(events: number[][], k: number, off: 0 | 1): Carry {
  let how: How = 'dead', own = 0;
  for (const e of events) {
    if (e[0] === EV.MADE || e[0] === EV.FT_MADE) { how = 'made'; own = 0; }
    else if (e[0] === EV.DREB) { how = 'live'; own = e[4]!; }
    else if (e[0] === EV.TOV) { how = e[5] ? 'live' : 'dead'; own = e[5] ?? 0; }
    else if (e[0] === EV.MISS || e[0] === EV.FT_MISS || e[0] === EV.FOUL) { how = 'dead'; own = 0; }
  }
  return { k, how, off, court: [[], []], ids: [], team: [], pos: [], ball: { x: 0, y: SCENE.BALL, z: -7.7, vx: 0, vy: 0, vz: 0, own, hold: HOLD.CHEST } };
}

export interface GameTape { pbp: number[][]; timeline: Snapshot[] }
/** La escena de la posesión `k`. `carry`: el final de la escena anterior si se viene de verla. */
export function sceneOf(g: GameTape, k: number, carry: Carry | null, height: (id: number) => number, name: (id: number) => string): Scene | null {
  const snap = g.timeline[k], next = g.timeline[k + 1];
  if (!snap || !next) return null;
  const ev = eventsOf(g.pbp, k), before = k > 0 ? eventsOf(g.pbp, k - 1) : [];
  const prev = offenseOf(before);
  const off = offenseOf(ev) ?? (prev === null ? 0 : ((1 - prev) as 0 | 1));
  const follow = carry && carry.k === k - 1 && carry.ids.length >= 10;
  const st = new Stage({ k, events: ev, snap, endClock: next.period === snap.period ? next.clock : 0, carry: follow ? carry : k > 0 ? carryFrom(before, k - 1, prev ?? ((1 - off) as 0 | 1)) : null, follow: !!follow, height, name });
  return st.build(off, prev);
}
/** Los sucesos de una posesión (el jugada a jugada va en orden: se busca por el principio con saltos). */
export function eventsOf(pbp: number[][], k: number): number[][] {
  let lo = 0, hi = pbp.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (pbp[m]![7]! < k) lo = m + 1; else hi = m; }
  const out: number[][] = [];
  for (let i = lo; i < pbp.length && pbp[i]![7] === k; i++) out.push(pbp[i]!);
  return out;
}

/**
 * Las jugadas que se ven en «Lo mejor»: triples, tapones, contraataques, canastas con falta, robos, continuaciones y cortes que
 * acaban en canasta y puntos de rechace.
 */
export function isBest(events: number[][]): boolean {
  let oreb = false;
  for (let i = 0; i < events.length; i++) {
    const e = events[i]!, t = e[0]!;
    if (t === EV.OREB) oreb = true;
    else if (t === EV.TOV) { if (e[5]) return true; }
    else if (t === EV.MISS) { if (Math.floor(e[6]! / 100) % 10 === 1) return true; }
    else if (t === EV.MADE) {
      if (Math.floor((e[6]! % 100) / 10) === 3 || oreb) return true;
      if (events.slice(i + 1).find((x) => x[0] !== EV.SUB)?.[0] === EV.FOUL) return true;
      const st = rawSteps(e);
      if (st.some(([c]) => c === ST.BREAK) || ((e[6]! % 100) % 10 === 0 && st.some(([c]) => c === ST.ROLL || c === ST.CUT))) return true;
    }
  }
  return false;
}
