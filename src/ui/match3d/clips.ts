/**
 * v0.40: los movimientos de baloncesto de los muñecos «Bloques». Mismo formato que la base común (35 canales por postura),
 * así que un gesto hecho aquí sirve para los otros juegos y al revés. Cada gesto se calcula una vez y en el partido solo se lee.
 *
 * Brazos aL/aR: [adelante, abrir, girar hacia dentro, codo] · piernas lL/lR: [adelante, abrir, punta hacia fuera, rodilla]
 * fL/fR: punta del pie · sp: tronco [adelante, giro, lado] · hd: cabeza [baja, gira, ladea] · rt: cuerpo entero · ai: salto · fl: pies planos
 */
import { clamp, track } from './personajes.js';
import { ACT_T, type ActKind } from '../../core/stage';

export const NC = 35;
type Pose = Partial<Record<keyof typeof CH, number | (number | null)[]>>;
const CH = { aL: [0, 4], aR: [4, 4], lL: [8, 4], lR: [12, 4], fL: [16, 1], fR: [17, 1], fl: [18, 1], sp: [19, 3], hd: [22, 3], rt: [25, 3], mv: [28, 1], z: [29, 1], ai: [30, 1], wL: [31, 1], wR: [32, 1], mo: [33, 1], br: [34, 1] } as const;
const REST = new Float32Array(NC);
REST.set([4, 14, 0, 18, 4, 14, 0, 18, 2, 5, 10, 4, 2, 5, 10, 4, 0, 0, 1]);
type Keys = [number, Pose][];

const FPS = 30;
/** Un movimiento ya calculado, listo para leer. */
export class Tabla {
  n: number;
  d: Float32Array;
  constructor(public dur: number, keys: Keys, public imp = 0, ciclo = true) {
    const K = Array.from({ length: NC }, () => new Map<number, number>());
    for (const [t, pose] of keys) for (const c of Object.keys(pose) as (keyof typeof CH)[]) {
      const [o, n] = CH[c], v = pose[c]!;
      (Array.isArray(v) ? v : [v]).forEach((x, i) => { if (i < n && x !== null) K[o + i]!.set(+t.toFixed(4), x); });
    }
    const f = K.map((m, i) => {
      if (!m.size) return () => REST[i]!;
      const e = [...m].sort((a, b) => a[0] - b[0]);
      return track(e.map((q) => q[0]), e.map((q) => q[1]), ciclo ? dur : 0);
    });
    this.n = Math.max(2, Math.round(dur * FPS) + 1);
    this.d = new Float32Array(this.n * NC);
    for (let i = 0; i < this.n; i++) for (let c = 0; c < NC; c++) this.d[i * NC + c] = f[c]!(Math.min(dur - 1e-4, (i / (this.n - 1)) * dur));
  }
  private at(t: number): [number, number] { const k = clamp(t / this.dur, 0, 1) * (this.n - 1), i = Math.min(this.n - 2, k | 0); return [i * NC, k - i]; }
  lee(t: number, o: Float32Array) { const [p, u] = this.at(t), d = this.d; for (let c = 0; c < NC; c++) { const a = d[p + c]!; o[c] = a + (d[p + NC + c]! - a) * u; } }
  suma(t: number, w: number, o: Float32Array) { const [p, u] = this.at(t), d = this.d; for (let c = 0; c < NC; c++) { const a = d[p + c]!; o[c]! += (a + (d[p + NC + c]! - a) * u) * w; } }
}

const both = (l: number[], f?: number): Pose => ({ lL: l, lR: l, ...(f !== undefined ? { fL: f, fR: f } : {}) });
const arms = (a: number[]): Pose => ({ aL: a, aR: a });

// Zancada: tabla de una pierna [fase, muslo, rodilla, pie]; la otra va medio ciclo después.
const RUN = [[0, 40, 16, 8], [0.12, 27, 36, 0], [0.28, 2, 28, 0], [0.42, -30, 14, -30], [0.55, -32, 72, -45], [0.7, 12, 112, -25], [0.85, 58, 86, 2]];
const WALK = [[0, 26, 4, 16], [0.12, 20, 16, 0], [0.3, 2, 8, 0], [0.48, -20, 8, -16], [0.62, -18, 46, -32], [0.77, 14, 58, -8], [0.9, 28, 24, 10]];
function ciclo({ tab = RUN, amp = 1, abre = 4, brazo = 52, codo = 88, lean = 14, vuelo = 0.06, giro = 13 } = {}): Keys {
  const K: Keys = [];
  for (const [p, s, k, f] of tab as [number, number, number, number][]) { K.push([p, { lR: [s * amp, abre, 5, k], fR: f }]); K.push([(p + 0.5) % 1, { lL: [s * amp, abre, 5, k], fL: f }]); }
  for (let i = 0; i < 4; i++) {
    const co = Math.cos((i / 4 + 0.06) * 2 * Math.PI);
    K.push([i / 4, { sp: [lean, -giro * co, 2 * Math.sin((i * Math.PI) / 2)], rt: [giro * 0.45 * co, 0, 0], hd: [-lean * 0.55, giro * 0.55 * co, 0], aL: [4 + brazo * co, 10, 10, codo + 14 * co], aR: [4 - brazo * co, 10, 10, codo - 14 * co] }]);
  }
  if (vuelo) for (const [p, a] of [[0.02, 0], [0.36, 0], [0.47, vuelo], [0.52, 0], [0.86, 0], [0.97, vuelo]] as [number, number][]) K.push([p, { ai: a }]);
  return K;
}

/** Desplazarse y estar quieto. Los cíclicos van de 0 a 1 (una zancada entera). */
export const LOCO = {
  quieto: new Tabla(2.4, [[0, { ...both([10, 6, 12, 20]), ...arms([8, 18, 0, 34]), sp: [7, 0, 0], ai: 0 }], [1.2, { ...both([13, 6, 12, 26]), ...arms([12, 20, 0, 40]), sp: [9, 0, 0] }]]),
  listo: new Tabla(1.6, [[0, { lL: [26, 14, 14, 48], lR: [24, 14, 14, 44], sp: [17, 0, 0], ...arms([34, 22, 6, 74]), hd: [-10, 0, 0] }], [0.8, { lL: [29, 14, 14, 53], lR: [27, 14, 14, 49], sp: [19, 0, 0], ...arms([38, 24, 6, 70]) }]]),
  guardia: new Tabla(1.1, [[0, { lL: [42, 26, 18, 80], lR: [40, 26, 18, 76], sp: [28, 0, 0], aL: [40, 60, -20, 40], aR: [34, 62, -20, 46], hd: [-24, 0, 0] }], [0.55, { lL: [40, 26, 18, 76], lR: [42, 26, 18, 80], sp: [29, 0, 0], aL: [34, 62, -20, 46], aR: [42, 60, -20, 40] }]]),
  // De lado en defensa: un pie empuja mientras el otro abre, y luego se juntan sin cruzarse.
  lado: new Tabla(1, [
    [0, { lL: [42, 8, 14, 80], lR: [42, 8, 14, 80], fL: 0, fR: 0, sp: [28, 0, 0], aL: [44, 64, -20, 34], aR: [36, 62, -20, 40], hd: [-24, 0, 0], ai: 0 }],
    [0.25, { lR: [42, 26, 15, 78], lL: [52, 30, 15, 98], sp: [28, 3, 3] }],
    [0.5, { lR: [40, 44, 16, 74], lL: [40, 44, 16, 74], sp: [28, 0, 0], aL: [36, 62, -20, 40], aR: [44, 64, -20, 34] }],
    [0.75, { lL: [42, 26, 15, 78], lR: [52, 26, 15, 98], sp: [28, -3, -3] }],
  ]),
  anda: new Tabla(1, ciclo({ tab: WALK, vuelo: 0, lean: 4, brazo: 24, codo: 26, giro: 7 })),
  trota: new Tabla(1, ciclo({ amp: 0.72, vuelo: 0.035, lean: 9, brazo: 38, codo: 80, giro: 10 })),
  corre: new Tabla(1, ciclo({ amp: 1.1, vuelo: 0.09, lean: 20, brazo: 62, codo: 92, giro: 15 })),
};
/** Metros por zancada (en unidades del muñeco), medidos del pie que está en el suelo: así no patina. */
export const PASO = { anda: 1, trota: 1, corre: 1, lado: 0.6 };

/** Parte de arriba (y piernas cuando está quieto) según lo que está haciendo. */
export const CAPA = {
  // El brazo que bota sube y baja con el balón: 0 = arriba, 0,5 = el balón en el suelo.
  bota: new Tabla(1, [[0, { aR: [44, 16, 4, 62], wR: -10, aL: [40, 34, 20, 78], sp: [22, 6, -4], hd: [-16, 4, 0], lL: [40, 14, 12, 68], lR: [24, 18, 14, 54] }], [0.22, { aR: [26, 15, 2, 28], wR: 25 }], [0.5, { aR: [26, 15, 2, 34], wR: 10 }], [0.84, { aR: [42, 16, 4, 60], wR: -10 }]]),
  sujeta: new Tabla(2, [[0, { ...arms([44, 4, 22, 92]), sp: [18, 0, 0], hd: [-12, 0, 0], ...both([28, 13, 14, 52]) }], [1, { ...arms([47, 4, 22, 90]), ...both([30, 13, 14, 56]) }]]),
  arriba: new Tabla(2, [[0, { ...arms([150, 6, 10, 36]), sp: [4, 0, 0], hd: [-6, 0, 0], ...both([20, 14, 12, 38]) }]]),
  pantalla: new Tabla(2, [[0, { aL: [38, -6, 46, 104], aR: [30, -4, 46, 96], sp: [8, 0, 0], hd: [-4, 0, 0], ...both([24, 24, 16, 46]) }], [1, { aL: [40, -6, 46, 102], ...both([25, 24, 16, 48]) }]]),
  poste: new Tabla(1.2, [[0, { aL: [66, 58, 0, 50], aR: [40, 34, 10, 74], sp: [16, 0, 0], hd: [-10, 0, 0], ...both([38, 26, 18, 72]) }], [0.6, { aL: [72, 56, 0, 44], ...both([42, 26, 18, 80]) }]]),
  manos: new Tabla(0.9, [[0, { aL: [130, 40, 0, 18], aR: [146, 30, 0, 14], sp: [10, 0, 0], hd: [-12, 0, 0], ...both([32, 24, 16, 60]) }], [0.45, { aL: [146, 30, 0, 14], aR: [130, 40, 0, 18], ...both([35, 24, 16, 66]) }]]),
  caja: new Tabla(1, [[0, { ...arms([14, 62, -30, 70]), sp: [24, 0, 0], hd: [-30, 0, 0], ...both([42, 28, 16, 80]) }], [0.5, { ...both([40, 28, 16, 76]) }]]),
};

const A = (k: ActKind, keys: Keys) => { const [a, b] = ACT_T[k]; return new Tabla(a + b, keys.map(([t, p]) => [t + a, p] as [number, Pose]), a, false); };
/** Gestos: el tiempo 0 es el momento clave (cuando sale o se toca el balón). */
export const ACC: Record<ActKind, Tabla> = {
  tiro: A('tiro', [
    [-0.6, { lL: [30, 9, 6, 58], lR: [34, 9, 6, 64], sp: [20, -8, 0], hd: [-14, 6, 0], ai: 0, fL: 0, fR: 0, aL: [46, 6, 20, 92], aR: [46, 6, 20, 92] }],
    [-0.42, { lL: [44, 10, 6, 86], lR: [48, 10, 6, 92], sp: [26, -8, 0], hd: [-26, 8, 0], aL: [48, 4, 22, 104], aR: [46, 4, 22, 106], ai: 0, fL: 0, fR: 0 }],
    [-0.2, { ...both([6, 5, 4, 12], -30), sp: [2, -4, 0], hd: [-18, 3, 0], ai: 0.01, aL: [104, 6, 18, 88], aR: [108, 2, 14, 92] }],
    [0, { lL: [-6, 6, 4, 16], lR: [4, 6, 4, 14], fL: -36, fR: -36, sp: [-4, 0, 0], hd: [-20, 0, 0], ai: 0.42, aR: [152, 2, 8, 34], aL: [140, 6, 14, 48], wR: 10 }],
    [0.12, { aR: [160, 4, 6, 4], aL: [132, 20, 0, 40], wR: 62, ai: 0.4 }],
    [0.42, { ...both([34, 9, 6, 60], 2), sp: [16, 0, 0], hd: [-22, 0, 0], ai: 0, aR: [150, 6, 6, 10], aL: [92, 26, 0, 46], wR: 66 }],
    [0.74, { ...both([22, 9, 8, 40], 0), sp: [10, 0, 0], hd: [-12, 0, 0], aR: [90, 14, 6, 40], aL: [56, 20, 4, 60], wR: 0 }],
  ]),
  libre: A('libre', [
    [-0.85, { ...both([14, 8, 6, 26], 0), sp: [12, 0, 0], ...arms([44, 4, 22, 92]), hd: [-4, 0, 0] }],
    [-0.42, { ...both([34, 9, 6, 66], 0), sp: [18, 0, 0], ...arms([48, 4, 22, 104]), hd: [-20, 0, 0] }],
    [-0.18, { ...both([14, 7, 6, 26], -6), sp: [6, 0, 0], aL: [104, 6, 18, 88], aR: [108, 2, 14, 92], hd: [-18, 0, 0] }],
    [0, { ...both([2, 6, 6, 4], -30), sp: [-2, 0, 0], aR: [150, 2, 8, 30], aL: [138, 6, 14, 46], ai: 0.02, wR: 10 }],
    [0.14, { aR: [158, 4, 6, 4], aL: [126, 20, 0, 40], wR: 62, fL: -34, fR: -34 }],
    [0.42, { ...both([6, 7, 8, 12], -10), aR: [150, 6, 6, 8], aL: [80, 24, 0, 46], wR: 66 }],
    [0.6, { ...both([10, 7, 10, 20], 0), aR: [70, 16, 0, 40], aL: [30, 20, 0, 40], wR: 0 }],
  ]),
  // Dos pasos, sube la rodilla del lado de la mano y la deja arriba.
  bandeja: A('bandeja', [
    [-0.6, { lR: [40, 4, 4, 30], fR: 6, lL: [-26, 5, 4, 60], fL: -36, sp: [22, 8, 0], aL: [46, 6, 20, 90], aR: [44, 8, 18, 88], hd: [-18, 0, 0], ai: 0 }],
    [-0.42, { lR: [8, 5, 4, 40], fR: 0, lL: [30, 5, 4, 92], fL: -16, sp: [24, -6, 0], ai: 0.02 }],
    [-0.28, { lR: [-30, 5, 4, 40], fR: -34, lL: [44, 4, 4, 34], fL: 6, sp: [20, 6, 0], aL: [56, 6, 20, 92], aR: [52, 6, 18, 92], ai: 0.05 }],
    [-0.16, { lL: [12, 4, 4, 40], fL: 0, lR: [16, 5, 4, 96], fR: -30, sp: [8, 6, 0], aL: [90, 8, 18, 80], aR: [96, 6, 10, 74], hd: [-26, 0, 0], ai: 0 }],
    [0, { lL: [-14, 5, 4, 14], fL: -44, lR: [72, 6, 0, 98], fR: -10, sp: [-6, 12, 4], aL: [84, 30, 6, 60], aR: [168, 4, 0, 8], wR: -20, hd: [-28, 0, 0], ai: 0.62 }],
    [0.14, { lL: [-6, 6, 4, 22], lR: [52, 7, 0, 80], sp: [-2, 8, 2], aR: [164, 6, 0, 6], aL: [60, 36, 0, 50], ai: 0.5, wR: 20 }],
    [0.36, { ...both([34, 9, 6, 62], 2), sp: [20, 0, 0], aR: [84, 18, 0, 40], aL: [40, 34, 0, 50], hd: [-16, 0, 0], ai: 0, wR: 0 }],
    [0.54, { ...both([20, 8, 8, 40], 0), sp: [12, 0, 0], aR: [24, 20, 0, 50], aL: [20, 24, 0, 50] }],
  ]),
  mate: A('mate', [
    [-0.72, { lR: [38, 4, 4, 34], fR: 4, lL: [-26, 5, 4, 64], fL: -36, sp: [24, 0, 0], ...arms([46, 6, 20, 90]), hd: [-20, 0, 0], ai: 0 }],
    [-0.56, { lL: [30, 4, 0, 66], fL: 0, lR: [8, 6, 0, 88], fR: -20, sp: [28, -8, 0], aR: [26, 12, 20, 82], aL: [40, 10, 26, 78], ai: 0, hd: [-28, 0, 0] }],
    [-0.4, { lL: [-14, 4, 0, 6], fL: -44, lR: [78, 6, 0, 102], fR: -10, sp: [-2, 0, 0], aR: [120, 14, 0, 66], aL: [70, 30, 0, 60], ai: 0.04, hd: [-30, 0, 0], br: -1 }],
    [-0.14, { lL: [-24, 8, 0, 78], fL: -40, lR: [48, 10, 0, 96], fR: -30, sp: [-16, -8, 0], aR: [172, 8, 0, 22], aL: [46, 56, 0, 50], ai: 0.9, hd: [-24, 0, 0], mo: 0.6 }],
    [0, { lL: [10, 12, 0, 74], lR: [36, 12, 0, 70], sp: [16, 0, 0], aR: [150, 6, 0, 8], aL: [30, 64, 0, 40], wR: 40, ai: 0.9, hd: [0, 0, 0], mo: 1 }],
    [0.24, { ...both([20, 12, 0, 52], -30), sp: [2, 0, 0], aR: [160, 6, 0, 6], aL: [36, 50, 0, 40], wR: 50, ai: 0.8, hd: [2, 0, 0] }],
    [0.52, { ...both([46, 14, 8, 88], 0), sp: [32, 0, 0], aR: [70, 30, 0, 40], aL: [30, 44, 0, 50], wR: 0, ai: 0, hd: [-24, 0, 0], mo: 1, br: 0 }],
    [0.79, { ...both([22, 9, 8, 44], 0), sp: [14, 0, 0], ...arms([24, 22, 0, 60]), hd: [-10, 0, 0], mo: 0 }],
  ]),
  gancho: A('gancho', [
    [-0.55, { ...both([34, 20, 14, 66], 0), sp: [18, -20, 0], ...arms([46, 6, 20, 92]), hd: [-10, 30, 0], ai: 0 }],
    [-0.3, { lL: [40, 10, 6, 76], lR: [22, 10, 6, 64], sp: [16, -46, 0], rt: [-30, 0, 0], aL: [70, 30, 10, 70], aR: [50, 40, 0, 60], hd: [-16, 44, 0], ai: 0 }],
    [0, { lL: [-8, 5, 4, 10], fL: -40, lR: [58, 14, 4, 92], sp: [-4, -30, 12], rt: [-40, 0, 0], aL: [84, 40, 6, 60], aR: [166, 20, 0, 6], wR: 30, hd: [-18, 40, 0], ai: 0.36 }],
    [0.14, { aR: [170, -6, 0, 6], wR: 60, ai: 0.3 }],
    [0.36, { ...both([32, 12, 8, 58], 0), sp: [14, 0, 0], rt: [0, 0, 0], aR: [110, 10, 0, 20], aL: [40, 30, 0, 50], hd: [-16, 0, 0], ai: 0, wR: 0 }],
    [0.49, { ...both([24, 10, 8, 46], 0), aR: [40, 20, 0, 50] }],
  ]),
  pase: A('pase', [
    [-0.16, { ...arms([50, 14, 24, 104]), sp: [14, 0, 0], ...both([26, 12, 10, 48], 0), hd: [-8, 0, 0] }],
    [0, { ...arms([84, 0, 12, 16]), sp: [24, 0, 0], lL: [40, 8, 8, 46], lR: [6, 10, 10, 40], fR: -14 }],
    [0.1, { ...arms([82, 6, 0, 6]), sp: [24, 0, 0] }],
    [0.25, { ...arms([44, 18, 0, 50]), sp: [16, 0, 0], ...both([22, 11, 10, 42], 0) }],
  ]),
  saque: A('saque', [
    [-0.26, { ...arms([150, 8, 8, 70]), sp: [-10, 0, 0], ...both([12, 10, 10, 26], 0) }],
    [0, { ...arms([128, 4, 6, 10]), sp: [16, 0, 0], lL: [34, 8, 8, 40], lR: [-6, 10, 10, 30], fR: -20 }],
    [0.29, { ...arms([50, 16, 0, 40]), sp: [14, 0, 0], ...both([18, 10, 10, 36], 0) }],
  ]),
  recibe: A('recibe', [
    [-0.14, { ...arms([64, 12, 6, 44]), sp: [16, 0, 0], hd: [-8, 0, 0], ...both([26, 13, 12, 50], 0) }],
    [0, { ...arms([70, 0, 16, 44]), sp: [14, 0, 0] }],
    [0.23, { ...arms([45, 4, 22, 91]), sp: [18, 0, 0], ...both([30, 13, 12, 56], 0) }],
  ]),
  punteo: A('punteo', [
    [-0.3, { ...both([42, 16, 12, 82], 0), sp: [24, 0, 0], aL: [40, 40, 0, 50], aR: [60, 30, 0, 50], hd: [-22, 0, 0], ai: 0 }],
    [0, { lL: [-4, 10, 4, 20], lR: [6, 10, 4, 24], fL: -34, fR: -34, sp: [-2, 0, 0], aL: [60, 60, 0, 40], aR: [166, 10, 0, 6], hd: [-22, 0, 0], ai: 0.32 }],
    [0.24, { ...both([34, 14, 10, 64], 0), sp: [18, 0, 0], aR: [120, 20, 0, 20], aL: [40, 50, 0, 40], ai: 0 }],
    [0.44, { ...both([32, 18, 14, 62], 0), sp: [20, 0, 0], ...arms([40, 40, 0, 50]) }],
  ]),
  tapon: A('tapon', [
    [-0.4, { ...both([48, 12, 12, 92], 0), sp: [32, -8, 0], aL: [-20, 26, 0, 50], aR: [-34, 22, 0, 50], hd: [-34, 0, 0], ai: 0 }],
    [-0.24, { ...both([0, 6, 4, 5], -42), sp: [-4, 0, 0], aL: [80, 40, 0, 50], aR: [132, 14, 0, 40], ai: 0.03 }],
    [0, { lL: [-10, 12, 4, 40], lR: [-4, 8, 4, 26], fL: -36, fR: -36, sp: [-12, -10, 0], aL: [60, 66, 0, 40], aR: [174, 8, 0, 6], wR: -26, hd: [-26, 0, 0], ai: 0.78, mo: 0.5 }],
    [0.12, { lL: [16, 12, 4, 34], lR: [10, 8, 4, 30], sp: [14, 16, 0], aR: [128, 2, 0, 6], aL: [30, 66, 0, 40], wR: 46, hd: [-10, 0, 0], ai: 0.7, mo: 1 }],
    [0.38, { ...both([42, 14, 12, 80], 2), sp: [30, 10, 0], aR: [48, 10, 10, 30], aL: [10, 46, 0, 50], wR: 0, hd: [-20, 0, 0], ai: 0 }],
    [0.61, { ...both([28, 16, 12, 54], 0), sp: [18, 0, 0], ...arms([34, 34, 0, 60]), mo: 0 }],
  ]),
  rebote: A('rebote', [
    [-0.42, { ...both([48, 14, 10, 94], 0), sp: [28, 0, 0], ...arms([20, 40, 0, 70]), hd: [-36, 0, 0], ai: 0 }],
    [-0.24, { ...both([0, 7, 4, 6], -42), sp: [-2, 0, 0], ...arms([110, 26, 0, 50]), hd: [-32, 0, 0], ai: 0.03 }],
    [0, { lL: [-8, 14, 4, 40], lR: [2, 14, 4, 34], fL: -34, fR: -34, sp: [-6, 0, 0], ...arms([166, 4, 6, 12]), hd: [-24, 0, 0], ai: 0.58 }],
    [0.14, { ...arms([140, 8, 10, 60]), ai: 0.44, hd: [-10, 0, 0] }],
    [0.32, { ...both([44, 20, 12, 84], 2), sp: [28, 0, 0], ...arms([60, 24, 30, 104]), ai: 0, hd: [-14, 0, 0] }],
    [0.49, { ...both([30, 18, 14, 58], 0), sp: [18, 8, 0], ...arms([50, 14, 26, 98]) }],
  ]),
  robo: A('robo', [
    [-0.16, { lL: [44, 18, 12, 70], lR: [10, 18, 12, 60], sp: [30, -10, 0], aR: [20, 40, 0, 40], aL: [30, 60, 0, 40], hd: [-20, 0, 0] }],
    [0, { lL: [58, 14, 10, 74], lR: [-12, 16, 12, 40], fR: -20, sp: [42, 18, 0], aR: [78, 6, 10, 6], aL: [0, 60, 0, 30], hd: [-28, 0, 0] }],
    [0.12, { aR: [56, -14, 20, 16], sp: [40, 28, 0] }],
    [0.35, { ...both([30, 14, 12, 58], 0), sp: [22, 0, 0], ...arms([30, 34, 0, 56]), hd: [-14, 0, 0] }],
  ]),
  finta: A('finta', [
    [-0.3, { ...both([32, 11, 8, 62], 0), sp: [20, 0, 0], ...arms([46, 4, 22, 96]), hd: [-14, 0, 0] }],
    [0, { ...both([20, 9, 8, 38], -8), sp: [4, 0, 0], ...arms([116, 4, 16, 80]), hd: [-24, 0, 0] }],
    [0.25, { ...both([36, 12, 8, 70], 0), sp: [26, 0, 0], ...arms([42, 4, 22, 92]), hd: [-12, 0, 0] }],
  ]),
  celebra: A('celebra', [
    [-0.3, { ...both([22, 9, 8, 40], 0), sp: [12, 0, 0], ...arms([20, 24, 0, 60]) }],
    [0, { ...both([8, 9, 8, 14], 0), sp: [-6, 6, 0], aR: [166, 10, 0, 10], aL: [30, 30, 0, 100], hd: [-16, 0, 0], mo: 1 }],
    [0.3, { ...both([24, 10, 8, 44], 0), sp: [12, 10, 0], aR: [70, 14, 0, 124], aL: [30, 30, 0, 100], hd: [-4, 0, 0], mo: 1 }],
    [0.56, { ...both([10, 9, 8, 18], 0), sp: [0, 0, 0], aR: [150, 10, 0, 40], hd: [-12, 0, 0] }],
    [0.86, { ...both([24, 10, 8, 44], 0), sp: [12, 8, 0], aR: [66, 14, 0, 124], hd: [-4, 0, 0], mo: 1 }],
    [1.29, { ...both([18, 8, 8, 34], 0), sp: [10, 0, 0], ...arms([16, 20, 0, 50]), hd: [0, 0, 0], mo: 0 }],
  ]),
  choque: A('choque', [
    [-0.08, { ...both([26, 10, 10, 48], 0), sp: [14, 0, 0], ...arms([40, 24, 0, 70]) }],
    [0.06, { lL: [34, 14, 10, 40], lR: [-20, 14, 10, 50], sp: [-14, 16, 8], aL: [70, 64, 0, 40], aR: [30, 70, 0, 40], hd: [-14, 10, 0], mo: 0.8 }],
    [0.28, { lL: [-8, 12, 10, 40], lR: [24, 14, 10, 50], sp: [8, 6, 0], ...arms([30, 44, 0, 50]) }],
    [0.49, { ...both([20, 9, 10, 38], 0), sp: [10, 0, 0], ...arms([12, 22, 0, 44]), mo: 0 }],
  ]),
};
/** Gestos que solo mueven de cintura para arriba si va corriendo. */
export const MEDIO = new Set<ActKind>(['pase', 'recibe', 'celebra', 'finta', 'robo', 'saque', 'choque']);
/** Cambia izquierda por derecha. */
export function espejo(a: Float32Array) {
  const sw = (i: number, j: number) => { const t = a[i]!; a[i] = a[j]!; a[j] = t; };
  for (let i = 0; i < 4; i++) { sw(i, 4 + i); sw(8 + i, 12 + i); }
  sw(16, 17); sw(31, 32);
  for (const i of [20, 21, 23, 24, 25, 27, 28]) a[i] = -a[i]!;
}
