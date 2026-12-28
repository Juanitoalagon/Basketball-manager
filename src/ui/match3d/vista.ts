/**
 * v0.40: el partido en 3D. Lee las escenas de core/stage.ts (quién está dónde, qué gesto hace, dónde va el balón) y las dibuja con
 * los muñecos «Bloques». Pensado para el móvil: los diez jugadores y los árbitros son una sola malla, los huesos van en una textura
 * y en cada imagen solo se escriben esos números.
 */
import * as THREE from 'three';
import { DT, HOLD, POSE, SCENE, type Scene, type StageAct } from '../../core/stage';
import { COURT, CORNER_Y } from '../../core/court';
import { RAD, clamp, construir, mix, smooth, type Aspecto, type Kit } from './personajes.js';
import { ACC, CAPA, LOCO, MEDIO, NC, PASO, espejo, type Tabla } from './clips';
import type { Cam } from '../pulse';
import { ALTO, NB, PUNTOS, huesos, sp } from './huesos';

export interface Muneco { id: number; team: 0 | 1; cm: number; num: string; look: Aspecto }
export interface Opciones { kits: [Kit, Kit]; people: Muneco[]; shorts: [string, string] }

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const FILAS = 32;
const VERT = `attribute float hueso; attribute vec3 tinte; uniform highp sampler2D tH; varying vec3 vT; vec4 hA, hB, hC;
void lee(){ int b=int(hueso+.5); int f=b/16; int c=(b-f*16)*3; hA=texelFetch(tH,ivec2(c,f),0); hB=texelFetch(tH,ivec2(c+1,f),0); hC=texelFetch(tH,ivec2(c+2,f),0); }
`;
const lum = (h: string) => [1, 3, 5].reduce((q, i, k) => q + parseInt(h.slice(i, i + 2), 16) * [0.3, 0.59, 0.11][k]!, 0);

/** Equipación de un equipo: un solo color que se reconozca desde cualquier lado, con los costados algo más oscuros. */
export function equipacion(color: string, segundo: string): Kit {
  const c = new THREE.Color(color), claro = lum(color) > 170, b = '#' + c.clone().lerp(new THREE.Color(claro ? segundo : '#0a0c10'), claro ? 0.28 : 0.34).getHexString();
  return { a: color, b, c: color, d: '#f4f4f6', n: claro ? '#14171c' : '#ffffff' };
}

interface J {
  row: number; m: Muneco | null; S: number; hs: number; mate: number;
  x: number; z: number; v: number; vx: number; vz: number; yaw: number; fase: number; bote: number; zurda: boolean; atras: boolean;
  act: StageAct | null; capa: Tabla | null; from: Float32Array; cur: Float32Array; bl: number; bT: number; mira: number; tw: number; seen: boolean; top: number;
  mx: number; my: number; mz: number; hx: number; hy: number; hz: number;
}

export class Vista {
  R: THREE.WebGLRenderer;
  sc = new THREE.Scene();
  camara = new THREE.PerspectiveCamera(30, 1, 3, 130);
  cam: Cam = 'tv';
  escena: Scene | null = null;
  private js = new Map<number, J>();
  private refs: J[] = [];
  private tex: THREE.DataTexture;
  private malla!: THREE.Mesh; private som!: THREE.Mesh; private dor!: THREE.Mesh; private fi!: THREE.Mesh;
  private rango = new Map<number, [number, number]>();
  private rangoD = new Map<number, number>();
  private idx!: Uint32Array; private key = '';
  private bola: THREE.Mesh; private somB: THREE.Mesh; private anillo: THREE.Mesh;
  private aros: { g: THREE.Group; aro: THREE.Mesh; red: THREE.LineSegments; t: number; made: boolean }[] = [];
  private b = { x: 0, y: 0, z: 0, ex: 0, ey: 0, ez: 0, mode: '' };
  private cx = 0; private cz = 0; private zo = 0; private snap = true; private time = 0;
  private w = 0; private h = 0; private visibles: J[] = [];
  private pal = new Float32Array(NC); private tmp = new Float32Array(NC);
  own = 0;
  constructor(private canvas: HTMLCanvasElement, private op: Opciones) {
    const R = (this.R = new THREE.WebGLRenderer({ canvas, antialias: true, stencil: true, powerPreference: 'low-power' }));
    R.setClearColor('#15171c');
    this.sc.add(new THREE.HemisphereLight('#f4f7ff', '#8a6a4a', 2.0));
    const sol = new THREE.DirectionalLight('#fff4e2', 2.0); sol.position.set(-0.4, 1, 0.55); this.sc.add(sol);
    this.tex = new THREE.DataTexture(new Float32Array(48 * FILAS * 4), 48, FILAS, THREE.RGBAFormat, THREE.FloatType);
    this.pabellon();
    this.plantilla();
    this.bola = new THREE.Mesh(new THREE.IcosahedronGeometry(SCENE.BALL, 2), new THREE.MeshLambertMaterial({ map: this.cuero() }));
    this.somB = new THREE.Mesh(new THREE.CircleGeometry(SCENE.BALL * 1.1, 16), new THREE.MeshBasicMaterial({ color: '#1a0f06', transparent: true, opacity: 0.4, depthWrite: false })); this.somB.rotation.x = -Math.PI / 2;
    this.anillo = new THREE.Mesh(new THREE.RingGeometry(0.62, 0.76, 28), new THREE.MeshBasicMaterial({ color: '#ffe45c', transparent: true, opacity: 0.95, depthWrite: false })); this.anillo.rotation.x = -Math.PI / 2; this.anillo.renderOrder = 3;
    this.sc.add(this.bola, this.somB, this.anillo);
    this.resize();
  }
  dispose() { this.sc.traverse((o) => { const m = o as THREE.Mesh; m.geometry?.dispose?.(); const q = m.material as THREE.Material | undefined; if (q && !Array.isArray(q)) { (q as THREE.MeshBasicMaterial).map?.dispose?.(); q.dispose(); } }); this.tex.dispose(); this.R.dispose(); }
  resize() {
    const w = this.canvas.clientWidth || 360, h = this.canvas.clientHeight || 260;
    if (w === this.w && h === this.h) return;
    this.w = w; this.h = h;
    this.R.setPixelRatio(Math.min(this.dpr, window.devicePixelRatio || 1)); this.R.setSize(w, h, false);
    this.camara.aspect = w / h; this.snap = true;
  }
  /** El móvil va justo: menos resolución y, si sigue igual, sin sombras. */
  private dpr = 2;
  baja() { if (this.dpr > 1.2) { this.dpr = this.dpr > 1.6 ? 1.5 : 1.15; this.w = 0; const s = this.snap; this.resize(); this.snap = s; } else this.som.visible = false; }
  /** Más vertical que ancha: la cámara mira la pista a lo largo. */
  get pie() { return this.h > this.w * 1.15; }

  // ───────────── muñecos ─────────────
  private nuevo(row: number, m: Muneco | null, cm: number): J {
    const S = ((cm / 100) * SCENE.E) / ALTO;
    return { row, m, S, hs: 0.76 * (S / 1.5) ** -0.6, mate: 1, x: 0, z: 0, v: 0, vx: 0, vz: 0, yaw: 0, fase: (row * 0.37) % 1, bote: 0, zurda: false, atras: false, act: null, capa: null, from: new Float32Array(NC), cur: new Float32Array(NC), bl: 1, bT: 0.12, mira: 0, tw: 0, seen: false, top: 2, mx: 0, my: 0, mz: 0, hx: 0, hy: 0, hz: 0 };
  }
  private plantilla() {
    const cache = new Map<string, THREE.BufferGeometry>();
    const geo = (k: Kit, l: Aspecto) => { const q = JSON.stringify([k, l]); let g = cache.get(q); if (!g) { g = construir(sp, 'basket', k, l, { ligero: true }).geo; cache.set(q, g); } return g; };
    const G: { g: THREE.BufferGeometry; id: number }[] = [];
    this.op.people.slice(0, FILAS - 2).forEach((m, i) => { this.js.set(m.id, this.nuevo(i, m, m.cm)); G.push({ g: geo(this.op.kits[m.team], m.look), id: m.id }); });
    const arb = geo({ a: '#5c6470', b: '#1c1f25', c: '#1c1f25', d: '#1c1f25', n: '#fff' }, { piel: '#c99570', pelo: '#2a1f1a', peinado: 'corto' });
    for (const k of [0, 1]) { const j = this.nuevo(FILAS - 1 - k, null, 184); this.refs.push(j); G.push({ g: arb, id: -1 - k }); }
    const nv = G.reduce((s, x) => s + x.g.attributes.position!.count, 0), ni = G.reduce((s, x) => s + x.g.index!.count, 0);
    const P = new Float32Array(nv * 3), N = new Int8Array(nv * 3), C = new Uint8Array(nv * 3), H = new Float32Array(nv);
    this.idx = new Uint32Array(ni);
    let v = 0, q = 0;
    for (const { g, id } of G) {
      const row = id > 0 ? this.js.get(id)!.row : this.refs[-1 - id]!.row;
      const p = g.attributes.position!.array, n = g.attributes.normal!.array, c = g.attributes.color!.array, s = g.attributes.skinIndex!.array, k = p.length / 3, ix = g.index!.array;
      for (let i = 0; i < k; i++) {
        const b0 = s[i * 4]!, b = b0 < NB ? b0 : b0 < 18 ? 3 : -1; // ojos y cejas van con la cabeza; la boca abierta no se usa
        H[v + i] = row * NB + Math.max(0, b);
        for (let e = 0; e < 3; e++) { P[(v + i) * 3 + e] = b < 0 ? 0 : p[i * 3 + e]!; N[(v + i) * 3 + e] = Math.round(n[i * 3 + e]! * 127); C[(v + i) * 3 + e] = Math.round(Math.sqrt(c[i * 3 + e]!) * 255); }
      }
      this.rango.set(id, [q, ix.length]);
      for (let i = 0; i < ix.length; i++) this.idx[q++] = ix[i]! + v;
      v += k;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(N, 3, true)); g.setAttribute('tinte', new THREE.BufferAttribute(C, 3, true)); g.setAttribute('hueso', new THREE.BufferAttribute(H, 1));
    g.setIndex(new THREE.BufferAttribute(new Uint32Array(ni), 1).setUsage(THREE.DynamicDrawUsage));
    const mete = <M extends THREE.Material>(m: M, extra: string, tinte: boolean, k: string): M => {
      m.onBeforeCompile = (s) => {
        s.uniforms.tH = { value: this.tex };
        s.vertexShader = VERT + s.vertexShader.replace('#include <beginnormal_vertex>', 'lee(); vT=tinte*tinte; vec3 objectNormal=vec3(dot(hA.xyz,normal),dot(hB.xyz,normal),dot(hC.xyz,normal));').replace('#include <begin_vertex>', `${tinte ? '' : 'lee(); '}vec3 transformed=vec3(dot(hA.xyz,position)+hA.w,dot(hB.xyz,position)+hB.w,dot(hC.xyz,position)+hC.w);${extra}`);
        if (tinte) s.fragmentShader = 'varying vec3 vT;\n' + s.fragmentShader.replace('#include <color_fragment>', 'diffuseColor.rgb*=vT;');
      };
      m.customProgramCacheKey = () => 'blq' + k;
      return m;
    };
    this.malla = new THREE.Mesh(g, mete(new THREE.MeshLambertMaterial(), '', true, 'm'));
    this.som = new THREE.Mesh(g, mete(new THREE.MeshBasicMaterial({ color: '#1a0f06', transparent: true, opacity: 0.32, depthWrite: false, stencilWrite: true, stencilFunc: THREE.EqualStencilFunc, stencilRef: 0, stencilZPass: THREE.IncrementStencilOp }), ' transformed=vec3(transformed.x+transformed.y*.4,.02,transformed.z-transformed.y*.45);', false, 's'));
    this.som.renderOrder = 1;
    this.dorsales(mete);
    this.malla.frustumCulled = this.som.frustumCulled = false;
    this.sc.add(this.som, this.malla);
    // Cuánto tiene que saltar cada uno para llegar al aro en un mate.
    const buf = new Float32Array(NB * 12), pose = new Float32Array(NC);
    for (const j of this.js.values()) {
      ACC.mate.lee(ACC.mate.imp, pose);
      huesos(pose, 0, 0, 0, j.S, j.hs, 0, buf, 0); const y0 = PUNTOS.R[1]!;
      huesos(pose, 0, 0, 0, j.S, j.hs, 1, buf, 0); const y1 = PUNTOS.R[1]!;
      j.mate = clamp((SCENE.RIM + 0.12 - y0) / Math.max(0.1, y1 - y0), 0.6, 2.2);
    }
  }
  /** Los números de la espalda y del pecho, y la chapa bajo los pies: una textura con todos los dorsales. */
  private dorsales(mete: <M extends THREE.Material>(m: M, extra: string, tinte: boolean, k: string) => M) {
    const ps = this.op.people.slice(0, FILAS - 2), n = ps.length, cv = document.createElement('canvas'); cv.width = 1024; cv.height = 512;
    const x = cv.getContext('2d')!; x.textAlign = 'center'; x.textBaseline = 'middle';
    const Q = 128, P = new Float32Array(n * 24), N = new Float32Array(n * 24), H = new Float32Array(n * 8), U = new Float32Array(n * 16);
    const T = sp.torso[3]!, zf = T[2]! + 0.006, y0 = sp.spineY + 0.02, y1 = sp.shY - 0.04;
    ps.forEach((p, i) => {
      const cx = (i % 8) * Q + Q / 2, cy = (i >> 3) * Q + Q / 2, k = this.op.kits[p.team], col = lum(k.a) > 150 ? '#14171c' : '#ffffff';
      x.font = `800 ${p.num.length > 1 ? 104 : 116}px "Barlow Condensed","Arial Narrow",system-ui,sans-serif`;
      x.lineWidth = 8; x.strokeStyle = lum(k.a) > 150 ? 'rgba(255,255,255,.55)' : 'rgba(0,0,0,.45)'; x.strokeText(p.num, cx, cy + 6); x.fillStyle = col; x.fillText(p.num, cx, cy + 6);
      const row = this.js.get(p.id)!.row, w = 0.135;
      const u0 = (i % 8) / 8, v1 = 1 - (i >> 3) / 4, u1 = u0 + 1 / 8, v0 = v1 - 1 / 4;
      // Espalda y pecho.
      const quads: [number, number, number, number, number][] = [[-zf, -1, w, y0, y1], [zf, 1, w * 0.78, y0 + 0.06, y1 - 0.02]];
      quads.forEach(([z, s, hw, a, b], f) => {
        const o = i * 8 + f * 4;
        P.set([-hw * s, a, z, hw * s, a, z, hw * s, b, z, -hw * s, b, z], o * 3);
        N.set([0, 0, s, 0, 0, s, 0, 0, s, 0, 0, s], o * 3);
        U.set([u0, v0, u1, v0, u1, v1, u0, v1], o * 2);
        H.fill(row * NB + 2, o, o + 4);
      });
      this.rangoD.set(p.id, i * 8);
    });
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(N, 3)); g.setAttribute('uv', new THREE.BufferAttribute(U, 2)); g.setAttribute('hueso', new THREE.BufferAttribute(H, 1));
    g.setIndex(new THREE.BufferAttribute(new Uint16Array(n * 12), 1).setUsage(THREE.DynamicDrawUsage));
    this.dor = new THREE.Mesh(g, mete(new THREE.MeshBasicMaterial({ map: t, transparent: true, alphaTest: 0.35, polygonOffset: true, polygonOffsetFactor: -2 }), '', false, 'd'));
    this.dor.frustumCulled = false;
    // Chapa de color bajo los pies: de qué equipo es, de un vistazo.
    const fg = new THREE.BufferGeometry(), M = 14, K = 20;
    fg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(M * (K + 1) * 3), 3)); fg.setAttribute('color', new THREE.BufferAttribute(new Float32Array(M * (K + 1) * 3), 3));
    const ix: number[] = []; for (let i = 0; i < M; i++) for (let a = 0; a < K; a++) ix.push(i * (K + 1), i * (K + 1) + 1 + ((a + 1) % K), i * (K + 1) + 1 + a);
    fg.setIndex(ix);
    this.fi = new THREE.Mesh(fg, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.5, depthWrite: false, side: THREE.DoubleSide })); this.fi.frustumCulled = false; this.fi.renderOrder = 2;
    this.sc.add(this.dor, this.fi);
  }
  /** Solo se dibujan los que están en la pista. */
  private elige(ids: number[]) {
    const key = ids.join(); if (key === this.key) return;
    this.key = key;
    const ix = this.malla.geometry.index!, A = ix.array as Uint32Array; let q = 0;
    for (const id of [...ids, -1, -2]) { const r = this.rango.get(id); if (!r) continue; A.set(this.idx.subarray(r[0], r[0] + r[1]), q); q += r[1]; }
    ix.needsUpdate = true; this.malla.geometry.setDrawRange(0, q);
    const dx = this.dor.geometry.index!, D = dx.array as Uint16Array; let e = 0;
    for (const id of ids) { const o = this.rangoD.get(id); if (o === undefined) continue; for (const f of [0, 4]) { D.set([o + f, o + f + 1, o + f + 2, o + f, o + f + 2, o + f + 3], e); e += 6; } }
    dx.needsUpdate = true; this.dor.geometry.setDrawRange(0, e);
    this.visibles = ids.map((id) => this.js.get(id)!).filter(Boolean);
    const C = this.fi.geometry.attributes.color!, c = new THREE.Color();
    this.visibles.forEach((j, i) => { if (i >= 14) return; c.set(this.op.kits[j.m!.team].a); for (let k = 0; k < 21; k++) C.setXYZ(i * 21 + k, c.r, c.g, c.b); });
    C.needsUpdate = true;
  }

  // ───────────── escena ─────────────
  carga(s: Scene) {
    this.escena = s;
    if (s.cut) { this.snap = true; for (const j of this.js.values()) j.seen = false; }
  }
  /** Dibuja el instante `t` (segundos de la escena). `dt`: lo que ha pasado en la escena; `real`: en el reloj. */
  pinta(t: number, dt: number, real: number) {
    const s = this.escena; if (!s) return;
    this.time += real;
    const m = s.ids.length, f = clamp(t / DT, 0, s.n - 1), i1 = Math.min(s.n - 1, Math.floor(f)), i2 = Math.min(s.n - 1, i1 + 1), i0 = Math.max(0, i1 - 1), i3 = Math.min(s.n - 1, i2 + 1), u = f - i1;
    const out = this.tex.image.data as unknown as Float32Array, B = s.ball;
    const cr = (a: number, o: number) => { const q0 = s.px[(i0 * m + a) * 3 + o]!, q1 = s.px[(i1 * m + a) * 3 + o]!, q2 = s.px[(i2 * m + a) * 3 + o]!, q3 = s.px[(i3 * m + a) * 3 + o]!; return q1 + 0.5 * u * (q2 - q0 + u * (2 * q0 - 5 * q1 + 4 * q2 - q3 + u * (3 * (q1 - q2) + q3 - q0))); };
    const on: number[] = []; for (let a = 0; a < m; a++) if (t >= s.on[a]![0] && t < s.on[a]![1] && this.js.has(s.ids[a]!)) on.push(a);
    this.elige(on.map((a) => s.ids[a]!));
    const oi = s.own[i1]!, own = oi >= 0 ? s.ids[oi]! : 0, hold = s.hold[i1]!;
    this.own = own;
    for (const a of on) {
      const id = s.ids[a]!, j = this.js.get(id)!, x = cr(a, 0), z = cr(a, 1);
      this.mueve(j, x, z, dt);
      const y1 = s.px[(i1 * m + a) * 3 + 2]!, y2 = s.px[(i2 * m + a) * 3 + 2]!;
      this.anima(j, id, t, dt, y1 + wrap(y2 - y1) * u, s.pose[i1 * m + a]!, id === own ? hold : 0, s);
      const act = j.act; let alto = act?.k === 'mate' ? j.mate : 1;
      if (act?.k === 'rebote' || act?.k === 'tapon') alto = 1.05;
      huesos(j.cur, x, z, j.yaw, j.S, j.hs, alto, out, j.row * 192);
      j.mx = (PUNTOS.L[0]! + PUNTOS.R[0]!) / 2; j.my = (PUNTOS.L[1]! + PUNTOS.R[1]!) / 2; j.mz = (PUNTOS.L[2]! + PUNTOS.R[2]!) / 2; j.top = PUNTOS.cabeza;
      const h = j.zurda !== !!act?.mir && j.zurda ? PUNTOS.L : act?.mir ? PUNTOS.L : j.zurda && !act ? PUNTOS.L : PUNTOS.R; j.hx = h[0]!; j.hy = h[1]!; j.hz = h[2]!;
      j.seen = true;
    }
    this.balon(s, own ? this.js.get(own)! : null, hold, B[i1 * 3]! + (B[i2 * 3]! - B[i1 * 3]!) * u, B[i1 * 3 + 1]! + (B[i2 * 3 + 1]! - B[i1 * 3 + 1]!) * u, B[i1 * 3 + 2]! + (B[i2 * 3 + 2]! - B[i1 * 3 + 2]!) * u, t, dt);
    this.arbitros(s, dt, out);
    this.tex.needsUpdate = true;
    this.chapas();
    this.redes(s, t, real);
    this.enfoca(s, t, real);
    this.R.render(this.sc, this.camara);
    this.snap = false;
  }
  private mueve(j: J, x: number, z: number, dt: number) {
    if (dt > 1e-4 && j.seen) { const vx = (x - j.x) / dt, vz = (z - j.z) / dt, v = Math.hypot(vx, vz), k = Math.min(1, dt * 12); if (v < 14) { j.vx += (vx - j.vx) * k; j.vz += (vz - j.vz) * k; j.v = Math.hypot(j.vx, j.vz); } }
    else if (!j.seen) { j.v = j.vx = j.vz = 0; }
    j.x = x; j.z = z;
  }

  /** Qué postura toca: desplazamiento según la velocidad, lo que hace con el balón o en defensa, y el gesto. Siempre con fundido. */
  private anima(j: J, id: number, t: number, dt: number, mira: number, pose: number, hold: number, s: Scene | null) {
    const v = j.v, vel = Math.atan2(j.vx, j.vz), P = this.pal;
    let act: StageAct | null = null;
    if (s) for (const q of s.acts) { if (q.id !== id) continue; const T = ACC[q.k], u = t - q.t + T.imp; if (u >= 0 && u < T.dur) act = q; }
    // De lado en defensa: no se gira, se desliza.
    const def = pose === POSE.DEF || pose === POSE.UP || pose === POSE.BOX;
    let quiere = mira, sen = 1, tw = 0;
    const d = wrap(vel - mira), desl = def && v > 0.35 && v < 3.5 ? smooth(3.5, 2.7, v) * smooth(0.5, 0.78, Math.abs(Math.sin(d))) : 0;
    if (v > 0.9 && desl < 0.5) {
      const e = wrap(mira - vel);
      if (Math.abs(e) > (j.atras ? 1.5 : 2.1) && v < 5) { quiere = vel + Math.PI; sen = -1; }
      else { const g = clamp(e, -0.95, 0.95) * smooth(6.5, 3, v); quiere = vel + g * 0.2; tw = g * 0.7; } // las piernas van hacia donde corre y el tronco se gira a mirar
    }
    j.atras = sen < 0;
    const wS = smooth(4.4, 6.4, v), w0 = 1 - smooth(0.15, 0.9, v), wT = smooth(1.3, 2.1, v) * (1 - wS), wW = Math.max(0, 1 - w0 - wS - wT), k = 1 - desl * (1 - w0);
    const paso = (desl > 0.5 ? PASO.lado : wW * PASO.anda + wT * PASO.trota + wS * PASO.corre + w0 * PASO.anda) * j.S;
    j.fase = (j.fase + (sen * v * dt) / Math.max(0.5, paso) + 1) % 1;
    P.fill(0);
    const quieto = pose === POSE.IDLE ? LOCO.quieto : pose === POSE.READY ? LOCO.listo : LOCO.guardia, ti = this.time + j.row * 0.37;
    if (w0 > 0.001) quieto.suma(ti % quieto.dur, w0, P);
    if (wW > 0.001) LOCO.anda.suma(j.fase, wW * k, P);
    if (wT > 0.001) LOCO.trota.suma(j.fase, wT * k, P);
    if (wS > 0.001) LOCO.corre.suma(j.fase, wS * k, P);
    if (desl > 0.001) { const Q = this.tmp; LOCO.lado.lee(j.fase, Q); if (d < 0) espejo(Q); const w = desl * (1 - w0); for (let c = 0; c < NC; c++) P[c]! += Q[c]! * w; }
    // Lo que hace con los brazos.
    const capa = hold === HOLD.DRIB ? CAPA.bota : hold === HOLD.CHEST ? CAPA.sujeta : hold === HOLD.HIGH ? CAPA.arriba : pose === POSE.SCREEN ? CAPA.pantalla : pose === POSE.POST ? CAPA.poste : pose === POSE.UP ? CAPA.manos : pose === POSE.BOX ? CAPA.caja : null;
    if (capa) {
      const Q = this.tmp;
      if (capa === CAPA.bota) { const f = 1.75 + Math.min(1, v / 6) * 0.35, b0 = j.bote; j.bote = (j.bote + dt * f) % 1; if (j.bote < b0 && Math.abs(wrap(Math.atan2(this.rivalX(j, s, t) - j.x, this.rivalZ - j.z) - j.yaw)) > 0.25) j.zurda = wrap(Math.atan2(this.rx - j.x, this.rivalZ - j.z) - j.yaw) < 0; capa.lee(j.bote, Q); if (j.zurda) espejo(Q); }
      else capa.lee(ti % capa.dur, Q);
      const lw = capa === CAPA.poste ? 1 : w0;
      for (let c = 0; c < 8; c++) P[c] = Q[c]!;
      P[31] = Q[31]!; P[32] = Q[32]!;
      for (let c = 8; c < 18; c++) P[c]! += (Q[c]! - P[c]!) * lw;
      for (let c = 19; c < 25; c++) P[c]! += (Q[c]! - P[c]!) * (0.35 + 0.65 * w0);
    }
    if (act) {
      const T = ACC[act.k], u = t - act.t + T.imp, Q = this.tmp;
      T.lee(u, Q); if (act.mir) espejo(Q);
      const leg = MEDIO.has(act.k) ? 1 - smooth(0.7, 1.9, v) : 1;
      for (let c = 0; c < NC; c++) P[c]! += (Q[c]! - P[c]!) * (c < 8 || (c > 18 && c < 25) || c > 30 ? 1 : leg);
      if (act.yaw !== null) quiere = u < T.imp + 0.25 ? act.yaw : j.yaw;
      else if (act.k === 'punteo' || act.k === 'tapon' || act.k === 'rebote') quiere = mira;
    } else {
      const mq = clamp(wrap(Math.atan2(this.b.x - j.x, this.b.z - j.z) - j.yaw), -1.2, 1.2); j.mira += (mq - j.mira) * Math.min(1, dt * 7);
      P[23]! += (j.mira / RAD) * 0.6; P[20]! += (j.mira / RAD) * 0.15;
    }
    j.tw += (tw - j.tw) * Math.min(1, dt * 9); if (!act || MEDIO.has(act.k)) P[20]! += j.tw / RAD;
    const g = wrap(quiere - j.yaw), tope = (act ? 14 : 10) * dt;
    j.yaw = wrap(j.yaw + (j.seen ? clamp(g * (1 - Math.exp(-dt * (act ? 20 : 12))), -tope, tope) : g));
    if (j.act !== act || j.capa !== capa) { if (j.seen) { j.from.set(j.cur); j.bl = 0; j.bT = act && j.act !== act ? 0.09 : 0.17; } j.act = act; j.capa = capa; }
    if (j.bl < 1) { j.bl = Math.min(1, j.bl + dt / j.bT); const w = smooth(0, 1, j.bl); for (let c = 0; c < NC; c++) P[c] = j.from[c]! + (P[c]! - j.from[c]!) * w; }
    j.cur.set(P);
  }
  // El rival más cercano: se bota con la otra mano.
  private rx = 0; private rivalZ = 0;
  private rivalX(j: J, s: Scene | null, _t: number) { let best = 1e9; this.rx = j.x; this.rivalZ = j.z + 1; for (const o of this.visibles) { if (!s || !o.m || !j.m || o.m.team === j.m.team) continue; const e = Math.hypot(o.x - j.x, o.z - j.z); if (e < best) { best = e; this.rx = o.x; this.rivalZ = o.z; } } return this.rx; }

  private balon(s: Scene, j: J | null, hold: number, x: number, y: number, z: number, t: number, dt: number) {
    const b = this.b, r = SCENE.BALL; let mode = 'aire';
    if (j) {
      const a = j.act, sy = Math.sin(j.yaw), cy = Math.cos(j.yaw);
      if (hold === HOLD.DRIB && !(a && (a.k === 'robo' || a.k === 'recibe'))) {
        const top = Math.max(r * 3, j.hy - r), h = Math.abs(Math.cos(j.bote * Math.PI));
        x = j.hx + sy * r * 0.7; z = j.hz + cy * r * 0.7; y = r + (top - r) * h ** 0.85; mode = `b${j.row}${j.zurda ? 'z' : ''}`;
      } else {
        x = j.mx + sy * r * 0.5; y = j.my; z = j.mz + cy * r * 0.5; mode = `m${j.row}`;
        if (a && (a.k === 'bandeja' || a.k === 'mate' || a.k === 'gancho')) { const w = smooth(-0.26, -0.08, t - a.t); x += (j.hx + sy * r * 0.4 - x) * w; y += (j.hy + r * (a.k === 'mate' ? 0.5 : 0.8) - y) * w; z += (j.hz + cy * r * 0.4 - z) * w; }
      }
    }
    if (this.snap) { b.ex = b.ey = b.ez = 0; }
    else if (mode !== b.mode) { b.ex = b.x - x; b.ey = b.y - y; b.ez = b.z - z; if (Math.hypot(b.ex, b.ez) > 3.5) b.ex = b.ey = b.ez = 0; }
    b.mode = mode;
    const e = Math.exp(-dt * (j ? 14 : 9)), ax = b.x, az = b.z;
    b.ex *= e; b.ey *= e; b.ez *= e;
    b.x = x + b.ex; b.y = Math.max(r, y + b.ey); b.z = z + b.ez;
    const dx = b.x - ax, dz = b.z - az, dd = Math.hypot(dx, dz);
    if (dd > 1e-4 && dd < 2) this.bola.rotateOnWorldAxis(EJE.set(dz / dd, 0, -dx / dd), Math.min(0.5, dd / r) * (mode === 'aire' ? -0.35 : 1));
    this.bola.position.set(b.x, b.y, b.z);
    this.somB.position.set(b.x + b.y * 0.12, 0.022, b.z - b.y * 0.12); this.somB.scale.setScalar(1 + b.y * 0.12);
    this.anillo.visible = !!j; if (j) this.anillo.position.set(j.x, 0.028, j.z);
    void s;
  }
  private arbitros(s: Scene, dt: number, out: Float32Array) {
    const d = s.off === 0 ? 1 : -1, T: [number, number][] = [[clamp(this.b.x * 0.75 - d * 2.5, -11, 11), -6.95], [d * 14.9, this.b.z > 0 ? -3.4 : 3.4]];
    this.refs.forEach((j, i) => {
      let x = j.x, z = j.z; const dx = T[i]![0] - x, dz = T[i]![1] - z, q = Math.hypot(dx, dz);
      if (this.snap || !j.seen) { x = T[i]![0]; z = T[i]![1]; } else if (q > 0.5) { const v = Math.min(6, (q - 0.4) * 1.6) * dt; x += (dx / q) * v; z += (dz / q) * v; }
      this.mueve(j, x, z, dt);
      this.anima(j, -1 - i, 0, dt, Math.atan2(this.b.x - x, this.b.z - z), POSE.IDLE, 0, null);
      huesos(j.cur, x, z, j.yaw, j.S, j.hs, 1, out, j.row * 192); j.seen = true;
    });
  }
  private chapas() {
    const A = this.fi.geometry.attributes.position!, K = 20; const a = A.array as Float32Array; a.fill(0);
    this.visibles.forEach((j, i) => { if (i >= 14) return; const o = i * (K + 1) * 3, R = 0.6; a[o] = j.x; a[o + 1] = 0.024; a[o + 2] = j.z; for (let k = 0; k < K; k++) { const g = (k / K) * Math.PI * 2; a[o + 3 + k * 3] = j.x + Math.cos(g) * R; a[o + 4 + k * 3] = 0.024; a[o + 5 + k * 3] = j.z + Math.sin(g) * R; } });
    A.needsUpdate = true;
  }
  private redes(s: Scene, t: number, real: number) {
    for (const m of s.marks) if (m.k === 'rim' && t >= m.t && t - m.t < 0.12) { const q = this.aros[m.side]!; q.t = 0; q.made = m.made; }
    for (const q of this.aros) {
      q.t += real; const k = q.t < 1.4 ? Math.exp(-q.t * 4) : 0;
      q.red.scale.y = 1 + (q.made ? Math.sin(q.t * 20) * k * 0.35 : 0); q.red.scale.x = q.red.scale.z = 1 + (q.made ? Math.sin(q.t * 24 + 1) * k * 0.2 : 0);
      q.aro.rotation.y = Math.sin(q.t * 34) * k * 0.05;
    }
  }

  // ───────────── cámara ─────────────
  private enfoca(s: Scene, t: number, real: number) {
    const pie = this.pie, dir = s.off === 0 ? 1 : -1, b = this.b;
    // Se acerca un poco cuando se decide la jugada junto al aro.
    const near = s.acts.some((a) => (a.k === 'mate' || a.k === 'bandeja' || a.k === 'tapon' || a.k === 'gancho') && t > a.t - 0.7 && t < a.t + 0.7) ? 1 : 0;
    this.zo += (near - this.zo) * (this.snap ? 1 : 1 - Math.exp(-real * 2.6));
    const base = this.cam === 'cerca' ? (pie ? 10.5 : 10.5) : this.cam === 'pista' ? (pie ? 17.5 : 30) : pie ? 16 : 13.6;
    // Muy apaisada (móvil tumbado): se abre a lo ancho para que quepa la pista de banda a banda.
    const abre = pie ? base : Math.max(base, Math.min(31, (this.cam === 'cerca' ? 8 : 10.4) * this.camara.aspect));
    const ancho = abre * (1 - this.zo * (this.cam === 'pista' ? 0 : 0.14)), el = (pie ? (this.cam === 'pista' ? 64 : 56) : this.cam === 'pista' ? 48 : 41) * RAD, hf = Math.tan(15 * RAD) * this.camara.aspect, D = ancho / 2 / hf;
    const far = Math.abs(b.x) > 2 ? 1 : 0.4;
    let tx: number, tz: number;
    if (pie) { tx = this.cam === 'pista' ? 0 : clamp(b.x + dir * 2.4 * far, -8.6, this.cam === 'cerca' ? 8 : 6.8); tz = this.cam === 'cerca' ? clamp(b.z * 0.45, -2.6, 2.6) : clamp(b.z * 0.1, -0.6, 0.6); }
    else { const mx = Math.max(0, 15.7 - ancho / 2); tx = clamp(b.x + dir * 2.4 * far, -mx, mx); tz = this.cam === 'cerca' ? clamp(b.z * 0.45, -2.6, 2.4) + 0.3 : clamp(b.z * 0.2, -0.9, 1.3) + 0.2; }
    const k = this.snap ? 1 : 1 - Math.exp(-real * 2.6);
    this.cx += (tx - this.cx) * k; this.cz += (tz - this.cz) * k;
    const c = this.camara;
    if (pie) c.position.set(this.cx - Math.cos(el) * D, Math.sin(el) * D, this.cz); else c.position.set(this.cx, Math.sin(el) * D, this.cz + Math.cos(el) * D);
    c.lookAt(this.cx, 0.9, this.cz); c.updateProjectionMatrix();
  }
  /** Dónde cae en la pantalla la cabeza de uno. */
  enPantalla(id: number): [number, number] | null {
    const j = this.js.get(id); if (!j || !j.seen) return null;
    EJE.set(j.x, j.top + 0.75 * j.S, j.z).project(this.camara);
    return [((EJE.x + 1) / 2) * this.w, ((1 - EJE.y) / 2) * this.h];
  }

  // ───────────── pabellón ─────────────
  private lienzo(w: number, h: number, f: (x: CanvasRenderingContext2D, w: number, h: number) => void) { const c = document.createElement('canvas'); c.width = w; c.height = h; f(c.getContext('2d')!, w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; }
  private pabellon() {
    const g = this.sc, [H, V] = this.op.kits, s = 52, AX = 16.5, AZ = 9.4;
    const oscuro = (c: string, k: number) => '#' + new THREE.Color(c).lerp(new THREE.Color('#14161b'), k).getHexString();
    const color = lum(H.a) > 215 ? H.b : H.a;
    const suelo = this.lienzo(AX * 2 * s, AZ * 2 * s, (x) => {
      x.scale(s, s); x.translate(AX, AZ);
      x.fillStyle = oscuro(color, 0.45); x.fillRect(-AX, -AZ, AX * 2, AZ * 2);
      let r = 11; const R = () => (r = (r * 16807) % 2147483647) / 2147483647;
      const M = ['#d9a566', '#d39d5d', '#deac6f', '#cf9757'];
      for (let i = 0; i < 60; i++) { const z = -7.5 + i * 0.25; for (let a = -14 - R() * 1.6; a < 14; ) { const l = 1.2 + R() * 1.6, p = Math.max(-14, a), q = Math.min(14, a + l); if (q > p) { x.fillStyle = M[Math.floor(R() * 4)]!; x.fillRect(p, z, q - p + 0.01, 0.26); } a += l; } }
      const dm = 0.1, RX = SCENE.RX;
      for (const e of [1, -1]) {
        x.fillStyle = oscuro(color, 0.38); x.fillRect(e > 0 ? 14 - 5.8 : -14, -COURT.laneHalf * dm, 5.8, COURT.laneHalf * 2 * dm);
        x.strokeStyle = '#ffffff'; x.lineWidth = 0.06; x.strokeRect(e > 0 ? 14 - 5.8 : -14, -COURT.laneHalf * dm, 5.8, COURT.laneHalf * 2 * dm);
        x.beginPath(); x.arc(e * (14 - 5.8), 0, 1.8, 0, 7); x.stroke();
        const cy = CORNER_Y * dm, co = COURT.corner * dm, a0 = Math.asin(co / (COURT.three * dm));
        x.beginPath(); x.moveTo(e * 14, -co); x.lineTo(e * (RX - cy), -co); x.arc(e * RX, 0, COURT.three * dm, e > 0 ? Math.PI + a0 : -a0, e > 0 ? Math.PI - a0 : a0, e > 0); x.lineTo(e * 14, co); x.stroke();
        x.beginPath(); x.arc(e * RX, 0, COURT.rim * dm, e > 0 ? Math.PI / 2 : -Math.PI / 2, e > 0 ? (3 * Math.PI) / 2 : Math.PI / 2); x.stroke();
      }
      x.beginPath(); x.moveTo(0, -7.5); x.lineTo(0, 7.5); x.stroke();
      x.fillStyle = oscuro(color, 0.05); x.beginPath(); x.arc(0, 0, 1.8, 0, 7); x.fill(); x.stroke();
      x.fillStyle = lum(color) > 150 ? '#14171c' : '#ffffff'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.font = '800 1.5px "Barlow Condensed","Arial Narrow",system-ui,sans-serif'; x.fillText(this.op.shorts[0].slice(0, 4), 0, 0.1, 3);
      x.lineWidth = 0.08; x.strokeRect(-14, -7.5, 28, 15);
      x.fillStyle = 'rgba(255,255,255,.85)'; x.font = '800 0.9px "Barlow Condensed","Arial Narrow",system-ui,sans-serif';
      for (const e of [1, -1]) { x.save(); x.translate(e * 15.3, 0); x.rotate(Math.PI / 2); x.fillText(this.op.shorts[0], 0, 0, 9); x.restore(); }
    });
    const pl = new THREE.Mesh(new THREE.PlaneGeometry(AX * 2, AZ * 2), new THREE.MeshBasicMaterial({ map: suelo })); pl.rotation.x = -Math.PI / 2; g.add(pl);
    const fuera = new THREE.Mesh(new THREE.PlaneGeometry(90, 70), new THREE.MeshBasicMaterial({ color: '#1b1d23' })); fuera.rotation.x = -Math.PI / 2; fuera.position.y = -0.03; g.add(fuera);
    const gente = this.lienzo(1024, 256, (x, w, h) => {
      x.fillStyle = '#20232a'; x.fillRect(0, 0, w, h); let r = 5; const R = () => (r = (r * 16807) % 2147483647) / 2147483647;
      const C = [color, color, H.b, '#e9e4da', V.a, '#59636e', '#c79a72', '#30363f'], P = ['#f0cdb2', '#c99570', '#7b4f38', '#dfae8c'];
      for (let j = 0; j < 8; j++) { x.fillStyle = j % 2 ? '#262a32' : '#1d2027'; x.fillRect(0, j * 32, w, 32); for (let i = 0; i < 40; i++) { if (R() < 0.12) continue; const X = i * 25.6 + 12.8 + (R() - 0.5) * 6, Y = j * 32 + 20; x.fillStyle = C[Math.floor(R() * C.length)]!; x.fillRect(X - 8, Y - 4, 16, 16); x.fillStyle = P[Math.floor(R() * 4)]!; x.fillRect(X - 5, Y - 14, 10, 10); x.fillStyle = '#2a1f1a'; x.fillRect(X - 5, Y - 15, 10, 3); } }
    }); gente.wrapS = THREE.RepeatWrapping;
    const vallas = this.lienzo(1024, 48, (x, w, h) => { const T: [string, string, string][] = [[this.op.shorts[0], color, lum(color) > 150 ? '#14171c' : '#ffffff'], ['BASKETBALL MANAGER', '#101217', '#ffffff'], [this.op.shorts[0], '#f3f4f6', '#14171c'], ['ADVANCED', '#101217', '#f0a23c']]; T.forEach(([t, b, c], i) => { x.fillStyle = b; x.fillRect((i * w) / 4, 0, w / 4 - 2, h); x.fillStyle = c; x.font = '700 32px "Barlow Condensed","Arial Narrow",system-ui,sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(t, ((i + 0.5) * w) / 4, h / 2 + 2, w / 4 - 20); }); }); vallas.wrapS = THREE.RepeatWrapping;
    const lado = (len: number, x: number, z: number, ry: number) => {
      const q = new THREE.Group(), mk = (tex: THREE.Texture, alto: number, y: number, zz: number, rx: number, rep: number) => { const t = tex.clone(); t.repeat.set(rep, 1); t.needsUpdate = true; const m = new THREE.Mesh(new THREE.PlaneGeometry(len, alto), new THREE.MeshBasicMaterial({ map: t })); m.position.set(0, y, zz); m.rotation.x = rx; q.add(m); };
      mk(vallas, 0.9, 0.45, 0, 0, len / 22); mk(gente, 11, 4.3, -5.2, -0.72, len / 26); q.position.set(x, 0, z); q.rotation.y = ry; g.add(q);
    };
    lado(36, 0, -AZ - 0.1, 0); lado(20, -AX - 0.3, 0, Math.PI / 2); lado(20, AX + 0.3, 0, -Math.PI / 2);
    // Banquillos al otro lado.
    const silla = new THREE.MeshLambertMaterial({ color: '#2b2f38' });
    for (const e of [1, -1]) { const m = new THREE.Mesh(new THREE.BoxGeometry(6.4, 0.5, 0.5), silla); m.position.set(e * 6.4, 0.25, -8.75); g.add(m); }
    // Canastas.
    const rojo = new THREE.MeshLambertMaterial({ color: '#ff4a1c' }), gris = new THREE.MeshLambertMaterial({ color: '#30343d' });
    const cristal = this.lienzo(256, 160, (x, w, h) => { x.clearRect(0, 0, w, h); x.fillStyle = 'rgba(225,238,250,.30)'; x.fillRect(0, 0, w, h); x.strokeStyle = 'rgba(255,255,255,.95)'; x.lineWidth = 11; x.strokeRect(5, 5, w - 10, h - 10); x.lineWidth = 7; x.strokeRect(w / 2 - 40, h - 74, 80, 60); });
    for (const e of [1, -1]) {
      const q = new THREE.Group(), RR = 0.33, Y = SCENE.RIM;
      const aro = new THREE.Mesh(new THREE.TorusGeometry(RR, 0.035, 8, 26), rojo); aro.rotation.x = Math.PI / 2; const ag = new THREE.Group(); ag.add(aro); ag.position.y = Y;
      const P: number[] = [], n = 12, f = (a: number, k: number) => { const r = [1, 0.84, 0.68, 0.6][k]! * RR; return [Math.cos(a) * r, -k * 0.18, Math.sin(a) * r] as [number, number, number]; };
      for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) for (const o of [-0.5, 0.5]) { const c = k % 2 ? 0.5 : 0; P.push(...f(((i + c) / n) * Math.PI * 2, k), ...f(((i + c + o) / n) * Math.PI * 2, k + 1)); }
      const red = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(P, 3)), new THREE.LineBasicMaterial({ color: '#ffffff' })); red.position.y = Y;
      const tab = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 1.28), new THREE.MeshBasicMaterial({ map: cristal, transparent: true, side: THREE.DoubleSide, depthWrite: false })); tab.rotation.y = -Math.PI / 2; tab.position.set(RR + 0.17, Y + 0.5, 0);
      const caja = (a: number, b: number, c: number, X: number, YY: number, Z: number, rz = 0) => { const m = new THREE.Mesh(new THREE.BoxGeometry(a, b, c), gris); m.position.set(X, YY, Z); m.rotation.z = rz; q.add(m); };
      caja(0.16, 0.1, 0.2, RR + 0.08, Y - 0.02, 0); caja(2.2, 0.14, 0.14, RR + 1.2, Y + 0.05, 0, -0.18); caja(0.26, Y - 0.2, 0.3, RR + 2.25, (Y - 0.2) / 2, 0); caja(1.1, 0.4, 1.1, RR + 2.45, 0.2, 0);
      q.add(ag, red, tab); q.position.x = e * SCENE.RX; if (e < 0) q.rotation.y = Math.PI; g.add(q);
      this.aros.push({ g: q, aro: aro, red, t: 9, made: false });
    }
  }
  private cuero() {
    return this.lienzo(128, 64, (x, w, h) => { x.fillStyle = '#e06a1f'; x.fillRect(0, 0, w, h); x.strokeStyle = '#2a1208'; x.lineWidth = 3; x.beginPath(); x.moveTo(0, h / 2); x.lineTo(w, h / 2); for (const u of [0, 0.5, 1]) { x.moveTo(w * u, 0); x.lineTo(w * u, h); } x.stroke(); for (const u of [0.25, 0.75]) { x.beginPath(); x.ellipse(w * u, h / 2, w * 0.12, h * 0.46, 0, 0, 7); x.stroke(); } });
  }
}
const EJE = new THREE.Vector3();
