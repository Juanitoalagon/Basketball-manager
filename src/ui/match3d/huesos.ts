/**
 * v0.40: el esqueleto de los muñecos «Bloques» a mano: de una postura (35 números) a la matriz de cada hueso, sin crear
 * objetos en cada imagen. Es el mismo cálculo que en la base común de personajes.
 */
import { ESTILOS, RAD, clamp, smooth } from './personajes.js';
import { LOCO, NC, PASO, Tabla } from './clips';

export const sp = ESTILOS.bloques;
export const NB = 16;
/** Alto del muñeco sin escalar (hasta lo alto del pelo). */
export const ALTO = 1.5;
const REP = new Float64Array(NB * 3), PADRE = [-1, 0, 1, 2, 2, 4, 5, 2, 7, 8, 0, 10, 11, 0, 13, 14];
{
  const p = (i: number, x: number, y: number) => { REP[i * 3] = x; REP[i * 3 + 1] = y; };
  p(0, 0, sp.hipsY); p(1, 0, sp.spineY); p(2, 0, sp.chestY); p(3, 0, sp.headY);
  for (const [o, g] of [[4, 1], [7, -1]] as [number, number][]) { p(o, g * sp.shX, sp.shY); p(o + 1, g * sp.shX, sp.shY - sp.up); p(o + 2, g * sp.shX, sp.shY - sp.up - sp.fo); }
  for (const [o, g] of [[10, 1], [13, -1]] as [number, number][]) { p(o, g * sp.hipX, sp.hipJ); p(o + 1, g * sp.hipX, sp.hipJ - sp.thigh); p(o + 2, g * sp.hipX, sp.ank); }
}
const WR = new Float64Array(NB * 9), PO = new Float64Array(NB * 3), TM = new Float64Array(9), SY = new Float64Array(NB);
const yxz = (x: number, y: number, z: number) => { const o = TM, cx = Math.cos(x), sx = Math.sin(x), cy = Math.cos(y), sy = Math.sin(y), cz = Math.cos(z), sz = Math.sin(z); o[0] = cy * cz + sy * sx * sz; o[1] = -cy * sz + sy * sx * cz; o[2] = sy * cx; o[3] = cx * sz; o[4] = cx * cz; o[5] = -sx; o[6] = -sy * cz + cy * sx * sz; o[7] = sy * sz + cy * sx * cz; o[8] = cy * cx; };
const xzy = (x: number, y: number, z: number) => { const o = TM, cx = Math.cos(x), sx = Math.sin(x), cy = Math.cos(y), sy = Math.sin(y), cz = Math.cos(z), sz = Math.sin(z); o[0] = cz * cy; o[1] = -sz; o[2] = cz * sy; o[3] = cx * sz * cy + sx * sy; o[4] = cx * cz; o[5] = cx * sz * sy - sx * cy; o[6] = sx * sz * cy - cx * sy; o[7] = sx * cz; o[8] = sx * sz * sy + cx * cy; };
const mul = (b: number, p: number) => { const m = TM, o = b * 9, a = p * 9; for (let i = 0; i < 9; i += 3) { const x = WR[a + i]!, y = WR[a + i + 1]!, z = WR[a + i + 2]!; WR[o + i] = x * m[0]! + y * m[3]! + z * m[6]!; WR[o + i + 1] = x * m[1]! + y * m[4]! + z * m[7]!; WR[o + i + 2] = x * m[2]! + y * m[5]! + z * m[8]!; } };
const cuelga = (b: number, sy = 1) => { const p = PADRE[b]!, a = p * 9, x = REP[b * 3]! - REP[p * 3]!, y = (REP[b * 3 + 1]! - REP[p * 3 + 1]!) * sy; for (let i = 0; i < 3; i++) PO[b * 3 + i] = PO[p * 3 + i]! + WR[a + i * 3]! * x + WR[a + i * 3 + 1]! * y; };
const FZ = sp.foot[1]! * 0.36, FL = sp.foot[1]! * 0.9;
/** Manos, alto de la cabeza y pies del último muñeco calculado, en metros. */
export const PUNTOS = { L: new Float64Array(3), R: new Float64Array(3), cabeza: 0, pieL: new Float64Array(2), pieR: new Float64Array(2) };

/** Escribe las 16 matrices (3×4) en `out` desde `o`. `S` es la escala, `hs` la de la cabeza y `alto` multiplica el salto. */
export function huesos(a: Float32Array, x: number, z: number, yaw: number, S: number, hs: number, alto: number, out: Float32Array, o: number) {
  const k = sp.zu;
  yxz(a[26]! * RAD, yaw + a[25]! * RAD, -a[27]! * RAD);
  for (let i = 0; i < 9; i++) WR[i] = TM[i]!;
  PO[0] = Math.cos(yaw) * a[28]! * k; PO[1] = sp.hipsY; PO[2] = -Math.sin(yaw) * a[28]! * k;
  SY.fill(1);
  yxz((a[19]! / 2) * RAD, (a[20]! / 2) * RAD, (-a[21]! / 2) * RAD); mul(1, 0); cuelga(1); mul(2, 1); cuelga(2);
  yxz(a[22]! * RAD, a[23]! * RAD, -a[24]! * RAD); mul(3, 2); cuelga(3);
  for (let q = 0; q < 2; q++) {
    const s = q ? -1 : 1, c = q * 4, b = 4 + q * 3, up = smooth(75, 160, a[c]!) * smooth(60, 15, a[c + 1]!), st = 1 + (sp.stretch - 1) * up * smooth(100, 20, a[c + 3]!);
    xzy(-a[c]! * RAD, -s * a[c + 2]! * RAD, s * (a[c + 1]! + sp.clear * up) * RAD); mul(b, 2); cuelga(b);
    yxz(-a[c + 3]! * RAD, 0, 0); mul(b + 1, b); cuelga(b + 1, st);
    for (let i = 0; i < 9; i++) WR[(b + 2) * 9 + i] = WR[(b + 1) * 9 + i]!;
    cuelga(b + 2, st); SY[b] = SY[b + 1] = st;
    const l = 10 + q * 3, d = 8 + c;
    xzy(-a[d]! * RAD, s * a[d + 2]! * RAD, s * a[d + 1]! * RAD); mul(l, 0); cuelga(l);
    yxz(a[d + 3]! * RAD, 0, 0); mul(l + 1, l); cuelga(l + 1); cuelga(l + 2);
    const f = (l + 2) * 9, pt = -a[16 + q]! * RAD, fl = clamp(a[18]!);
    yxz(pt, 0, 0); mul(l + 2, l + 1);
    if (fl > 0.001) {
      yxz(pt, yaw + (a[25]! + s * a[d + 2]!) * RAD, 0);
      for (let i = 0; i < 9; i++) WR[f + i]! += (TM[i]! - WR[f + i]!) * fl;
    }
  }
  let min = 1e9;
  for (const l of [12, 15]) { const i = l * 9 + 3, y = PO[l * 3 + 1]! - WR[i + 1]! * sp.ank; min = Math.min(min, y + WR[i + 2]! * (FZ + FL), y + WR[i + 2]! * (FZ - FL)); }
  const dy = a[30]! * (0.55 + 0.45 * k) * alto - min;
  for (let b = 0; b < NB; b++) {
    const w = b * 9, p = b * 3, h = b === 3 ? hs : 1, rx = REP[p]!, ry = REP[p + 1]!, t = o + b * 12, e = SY[b]!;
    for (let i = 0; i < 3; i++) {
      const m0 = WR[w + i * 3]! * h, m1 = WR[w + i * 3 + 1]! * h * e, m2 = WR[w + i * 3 + 2]! * h, q = t + i * 4;
      out[q] = m0 * S; out[q + 1] = m1 * S; out[q + 2] = m2 * S;
      out[q + 3] = (PO[p + i]! - m0 * rx - m1 * ry + (i === 1 ? dy : 0)) * S + (i === 0 ? x : i === 2 ? z : 0);
    }
  }
  for (const [v, b] of [[PUNTOS.L, 6], [PUNTOS.R, 9]] as [Float64Array, number][]) { const w = b * 9, p = b * 3, c = -sp.handC * 1.3; v[0] = (PO[p]! + WR[w + 1]! * c) * S + x; v[1] = (PO[p + 1]! + WR[w + 4]! * c + dy) * S; v[2] = (PO[p + 2]! + WR[w + 7]! * c) * S + z; }
  PUNTOS.cabeza = (PO[10]! + dy) * S;
  PUNTOS.pieL[0] = PO[36]! * S; PUNTOS.pieL[1] = PO[38]! * S; PUNTOS.pieR[0] = PO[45]! * S; PUNTOS.pieR[1] = PO[47]! * S;
  return dy * S;
}

// Cuánto avanza cada zancada: lo que retrocede respecto a la cadera el pie que está en el suelo.
{
  const buf = new Float32Array(NB * 12), pose = new Float32Array(NC);
  const mide = (t: Tabla, eje: 0 | 1) => {
    const N = 60; let sum = 0, n = 0, pl = 0, pr = 0;
    for (let i = 0; i <= N; i++) {
      t.lee((i / N) * 0.9999, pose);
      pose[30] = 0;
      huesos(pose, 0, 0, 0, 1, 1, 1, buf, 0);
      const l = PUNTOS.pieL[eje]!, r = PUNTOS.pieR[eje]!;
      // El que baja más es el de apoyo: el que va hacia atrás.
      if (i) { const v = Math.max(pl - l, pr - r); if (v > 0) { sum += v; n++; } }
      pl = l; pr = r;
    }
    return n ? sum * (N / n) : 1;
  };
  PASO.anda = mide(LOCO.anda, 1); PASO.trota = mide(LOCO.trota, 1) * 1.08; PASO.corre = mide(LOCO.corre, 1) * 1.14; PASO.lado = mide(LOCO.lado, 0);
}
