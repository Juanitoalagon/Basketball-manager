/**
 * v0.37 «Mi jugador»: entrar y decidir según quién hay alrededor. La jugada va en dos pasos sobre la pista:
 *  1. Con el balón, eliges por qué lado entrar (o tirar). A cada lado hay gente distinta: tiradores a los que no se puede dejar
 *     solos, un interior esperando junto al aro, un buen defensor de ayuda…
 *  2. Ya dentro, el defensor que tienes más cerca ayuda o se queda con el suyo (con las mismas cuentas que en los partidos, ver
 *     spots.ts y engine.ts) y tú decides: acabar, sacarla al que han dejado solo, buscar a otro o frenar y tirar.
 */
import type { Attrs } from './attributes';
import type { Frame, PlayFrames } from './playframes';
import type { Rng } from './rng';
import { SPOT, SPOT_NAME, SPOT_XY, helpNear, passNear, placeFive } from './spots';

export interface CMan { id: number; name: string; num: string; pos: string; h: number; three: number; rim: number; help: number; prot: number; ant: number }
export interface CourtOpt { key: string; act: 'penetrar' | 'bote' | 'pase' | 'parar' | 'triple' | 'tripleb' | 'entrar'; label: string; hint: string; note: string; p: number; pts: number; energy: number; to?: number; make?: number; dir?: -1 | 1 }
export interface Court { from: 'arriba' | 'esquina'; dir: -1 | 1; spots: number[]; att: CMan[]; def: CMan[]; scr: number | null; /** Tu mano buena: 1 derecha, −1 izquierda. */ hand?: -1 | 1; stage: 0 | 1; beat: boolean; helper: number; helps: boolean; frames: Frame[] }

const PS = ['PG', 'SG', 'SF', 'PF', 'C'];
const sig = (x: number) => 1 / (1 + Math.exp(-x));
const logit = (p: number) => Math.log(p / (1 - p));
const cl = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
export const manOf = (r: { id: number; name: string; pos: string; h: number; attrs: Attrs }, num: string): CMan => {
  const a = r.attrs;
  return { id: r.id, name: r.name.split(' ').slice(-1)[0]!, num, pos: r.pos, h: r.h, three: a.sht3, rim: Math.round(0.7 * a.fin + 0.3 * a.jmp), help: a.hlpd, prot: Math.round(0.5 * a.blk + 0.5 * a.intim), ant: a.ant };
};

/** Coloca a los cinco contra cinco. El primero eres tú, y `man` es quien te defiende. */
export function setupCourt(rng: Rng, from: Court['from'], pick: boolean, me: CMan, mates: CMan[], man: CMan, foes: CMan[], hand: -1 | 1 = 1): Court {
  const byPos = (a: CMan, b: CMan) => PS.indexOf(a.pos) - PS.indexOf(b.pos) || a.h - b.h;
  const att = [me, ...mates.slice(0, 4).sort(byPos)];
  const def = [man, ...foes.slice(0, 4).sort(byPos)];
  const bigs = att.map((x, i) => ({ x, i })).filter(({ x, i }) => i > 0 && (x.pos === 'C' || x.pos === 'PF')).sort((a, b) => b.x.h - a.x.h);
  const scr = pick && bigs.length ? bigs[0]!.i : null;
  const dir: -1 | 1 = rng.chance(0.5) ? -1 : 1;
  const spots = placeFive(att.map((x) => ({ three: x.three, big: x.pos === 'C' || x.pos === 'PF' })), 0, scr, 'penetrar', 'auto', dir);
  if (from === 'esquina') {
    const want = dir === -1 ? SPOT.LC : SPOT.RC;
    const k = spots.indexOf(want);
    if (k > 0) spots[k] = SPOT.TOP;
    spots[0] = want;
  }
  const c: Court = { from, dir, spots, att, def, scr, hand, stage: 0, beat: false, helper: -1, helps: false, frames: [] };
  if (from === 'esquina') { c.helper = neighbour(c); c.helps = true; }
  c.frames = [first(c)];
  return c;
}
/** El compañero que tienes al lado (su defensor es el que sale a taparte en la esquina). */
const neighbour = (c: Court) => [1, 2, 3, 4].sort((a, b) => passNear(c.spots[0]!, c.spots[b]!) - passNear(c.spots[0]!, c.spots[a]!) || c.att[b]!.three - c.att[a]!.three)[0]!;

const insideOf = (c: Court, k: number) => { const [x, y] = SPOT_XY[c.spots[k]!]!; return Math.abs(x) < 45 && y < 30; };
/** Si entras justo por donde espera un interior, el suyo está encima; por el otro lado le toca cruzar toda la zona. */
const under = (c: Court, k: number, dir: -1 | 1) => (insideOf(c, k) ? (Math.sign(SPOT_XY[c.spots[k]!]![0]) === dir ? 1.3 : 0.28) : 1);
/** Quién puede llegar a la ayuda si entras por ese lado, del más probable al menos. */
export function helpers(c: Court, dir: -1 | 1): { k: number; w: number }[] {
  const xs = [1, 2, 3, 4].map((k) => ({ k, w: helpNear(c.spots[0]!, dir, c.spots[k]!) * Math.exp((c.def[k]!.help + c.def[k]!.prot - 130) / 60) * Math.exp((62 - c.att[k]!.three) / 30) * (c.from === 'esquina' && k === c.helper ? 0.05 : 1) * under(c, k, dir) }));
  const t = xs.reduce((a, x) => a + x.w, 0);
  return xs.map((x) => ({ k: x.k, w: x.w / t })).sort((a, b) => b.w - a.w);
}
const place = (s: number) => SPOT_NAME[s]!;
/** Lo que hay a ese lado, en una línea. */
export function sideHint(c: Court, dir: -1 | 1): string {
  const who = helpers(c, dir).filter((x, i) => i === 0 || (i === 1 && x.w >= 0.15));
  const one = (x: { k: number; w: number }) => { const a = c.att[x.k]!; return `${c.def[x.k]!.name} ${Math.round(100 * x.w)}\u00a0% (deja a ${a.name}, ${insideOf(c, x.k) ? 'junto al aro' : `triple ${a.three}`})`; };
  return `Puede ayudar ${who.map(one).join(' o ')}${c.hand === dir ? '. Tu mano buena' : ''}`;
}

/** Probabilidad de que `k` la meta si le llega, solo o tapado; y de que le llegue. */
function passTo(c: Court, k: number, open: boolean, myPass: number): { p: number; make: number; pts: number } {
  const a = c.att[k]!;
  const inside = insideOf(c, k);
  const three = !inside && a.three >= 45;
  const make = three ? sig(logit(0.37) + 0.032 * (a.three - 64) + (open ? 0.2 : -0.5)) : sig(logit(inside ? 0.6 : 0.42) + 0.03 * (a.rim - 64) + (open ? 0.3 : -0.55));
  const arrive = cl(0.93 + 0.004 * (myPass - 62) - 0.003 * (c.def[k]!.ant - 60) - (open ? 0 : 0.07), 0.6, 0.985);
  return { p: make * arrive, make, pts: three ? 3 : 2 };
}
/** `go(acción, ajuste)`: tu probabilidad con esa acción contra quien te defiende (mymatch.ts `chance`), con un ajuste en logit. */
export type Go = (act: string, bonus: number) => number;
const pc = (x: number) => Math.round(100 * x);

/** Primer paso: por dónde entrar o si tirar ya. */
export function firstOpts(c: Court, go: Go, myPass: number, last: boolean): CourtOpt[] {
  const sideOpt = (dir: -1 | 1): CourtOpt => ({ key: dir === -1 ? 'izq' : 'der', act: 'entrar', dir, label: dir === -1 ? 'Entrar por la izquierda' : 'Entrar por la derecha', hint: sideHint(c, dir), note: 'le ganas el paso', p: pc(go('penetrar', 0.2 + (c.hand ? 0.16 * c.hand * dir : 0))), pts: 0, energy: 6 });
  if (c.from === 'esquina') {
    const n = c.helper;
    const x = passTo(c, n, true, myPass);
    return [
      { key: 'triple', act: 'triple', label: 'Triple desde la esquina', hint: `${c.def[n]!.name} viene a taparte: puro tiro`, note: 'vale 3', p: pc(go('triple', -0.05)), pts: 3, energy: 4 },
      { key: 'entrar', act: 'entrar', dir: c.dir, label: `Atacar a ${c.def[n]!.name}, que llega tarde`, hint: sideHint(c, c.dir), note: 'le ganas el paso', p: pc(go('penetrar', 0.55)), pts: 0, energy: 6 },
      { key: 'extra', act: 'pase', to: n, label: `Un pase más: ${c.att[n]!.name}`, hint: `Lo han dejado solo en ${place(c.spots[n]!)} para salir a por ti`, note: x.pts === 3 ? 'vale 3' : 'vale 2', p: pc(x.p), make: x.make, pts: x.pts, energy: 2 },
    ];
  }
  return [sideOpt(-1), sideOpt(1),
    { key: 'tripleb', act: 'tripleb', label: 'Levantarte de tres', hint: 'Sin meterte en líos: el tiro más difícil', note: 'vale 3', p: pc(go('tripleb', 0)), pts: 3, energy: 6 },
    ...(last ? [] : [{ key: 'parar', act: 'parar' as const, label: 'Parar y reorganizar', hint: 'Sin riesgo: decide el equipo', note: 'sin riesgo', p: pc(go('parar', 0)), pts: 1, energy: 0 }])];
}

/** Entras: ¿le ganas el paso? ¿Y ayuda el que tienes cerca? */
export function enter(c: Court, rng: Rng, dir: -1 | 1, pBeat: number): string {
  c.dir = dir;
  c.beat = rng.chance(pBeat);
  const hs = helpers(c, dir);
  let x = rng.next();
  const h = hs.find((y) => (x -= y.w) <= 0) ?? hs[0]!;
  c.helper = h.k;
  c.helps = rng.chance(sig((c.beat ? 0.6 : -0.7) + (c.def[h.k]!.help - 62) / 30 + (62 - c.att[h.k]!.three) / 24));
  c.stage = 1;
  c.frames = driveFrames(c);
  const d = c.def[h.k]!.name;
  const a = c.att[h.k]!.name;
  return `${c.beat ? 'Le ganas el paso' : `${c.def[0]!.name} aguanta delante`} y ${c.helps ? `${d} viene a la ayuda: ${a} se queda solo` : `${d} no se fía y se queda con ${a}`}.`;
}

/** Segundo paso: acabar, sacarla, buscar a otro o frenar. */
export function secondOpts(c: Court, go: Go, myPass: number, last: boolean): CourtOpt[] {
  const k = c.helper;
  const big = c.helps ? 0.6 + Math.max(0, c.def[k]!.prot - 66) / 45 : -0.25;
  const out: CourtOpt[] = [{ key: 'acabar', act: 'penetrar', label: 'Acabar tú', hint: c.helps ? `${c.def[k]!.name} te espera en el aro (protección ${c.def[k]!.prot})` : c.beat ? 'Tienes el camino limpio' : `${c.def[0]!.name} sigue delante`, note: 'vale 2', p: pc(go('penetrar', (c.beat ? 0.5 : -0.4) - big)), pts: 2, energy: 7 }];
  const mk = (i: number, open: boolean): CourtOpt => { const x = passTo(c, i, open, myPass); const a = c.att[i]!; return { key: `a${i}`, act: 'pase', to: i, label: `Sacarla a ${a.name}`, hint: `En ${place(c.spots[i]!)}, ${open ? 'solo' : `con ${c.def[i]!.name} encima`}${x.pts === 3 ? ` · triple ${a.three}` : ` · cerca del aro ${a.rim}`}`, note: `vale ${x.pts}`, p: pc(x.p), make: x.make, pts: x.pts, energy: 3 }; };
  out.push(mk(k, c.helps));
  // Otro compañero, tapado: el que mejor lo tendría. Pensarlo mal cuesta la jugada.
  const other = [1, 2, 3, 4].filter((i) => i !== k).map((i) => mk(i, false)).sort((a, b) => b.p * b.pts - a.p * a.pts)[0]!;
  out.push(other);
  out.push(!c.beat && !last ? { key: 'parar', act: 'parar', label: 'Volver a sacarla arriba', hint: 'No has sacado ventaja: decide el equipo', note: 'sin riesgo', p: pc(go('parar', -0.2)), pts: 1, energy: 1 }
    : { key: 'bote', act: 'bote', label: 'Frenar y tirar de cuatro metros', hint: c.helps ? 'La ayuda está hundida: hay un metro' : 'El tuyo viene por detrás', note: 'vale 2', p: pc(go('bote', (c.beat ? 0.15 : -0.15) + (c.helps ? 0.12 : 0))), pts: 2, energy: 5 });
  return out;
}

/* ───────────── Viñetas (los que atacan van del 1 al 5 y los que defienden, del 11 al 15) ───────────── */
type XY = [number, number];
const A = (i: number) => i + 1;
const D = (i: number) => i + 11;
const mix = (a: XY, b: XY, t: number): XY => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const HOOP: XY = [0, 0];
const guardXY = (m: XY): XY => (Math.hypot(m[0], m[1]) < 40 ? [m[0] * 0.7, m[1] * 0.7 + 4] : mix(m, HOOP, 0.2));
export const idsOf = () => ({ att: [1, 2, 3, 4, 5], def: [11, 12, 13, 14, 15] });
function base(c: Court): Record<number, XY> {
  const pos: Record<number, XY> = {};
  c.spots.forEach((s, i) => { pos[A(i)] = [...SPOT_XY[s]!] as XY; });
  for (let i = 0; i < 5; i++) pos[D(i)] = guardXY(pos[A(i)]!);
  if (c.scr !== null) { const h = pos[1]!; const s = c.dir; pos[A(c.scr)] = [h[0] + s * 9, h[1] - 12]; pos[D(c.scr)] = [h[0] + s * 13, h[1] - 26]; }
  if (c.from === 'esquina') { pos[D(0)] = [c.dir * 10, 30]; if (c.helper > 0) pos[D(c.helper)] = mix(pos[1]!, pos[A(c.helper)]!, 0.32); }
  return pos;
}
const frame = (say: string, pos: Record<number, XY>, ball: number | XY, who: number[], x: Partial<Frame> = {}): Frame => ({ say, pos: Object.fromEntries(Object.entries(pos).map(([k, v]) => [k, [...v] as XY])), ball, mark: null, looks: [], who, ...x });
function first(c: Court): Frame {
  const h = c.helper;
  return c.from === 'esquina' ? frame(`Te llega a la esquina y ${c.def[h]!.name} sale a por ti`, base(c), 1, [1, D(h)], { mark: { id: D(h), kind: '!' } })
    : frame(`${c.scr !== null ? `${c.att[c.scr]!.name} te bloquea: m` : 'M'}ira quién hay a cada lado`, base(c), 1, [1, D(0)]);
}
/** Dónde está cada uno cuando ya has entrado. */
function inside(c: Court): Record<number, XY> {
  const pos = base(c);
  const s = c.dir;
  pos[1] = c.beat ? [s * 15, 24] : [s * 22, 34];
  const chaser = c.from === 'esquina' ? D(neighbour(c)) : D(0);
  pos[chaser] = c.beat ? [pos[1]![0] + s * 9, pos[1]![1] + 9] : mix(pos[1]!, HOOP, 0.24);
  if (c.scr !== null) pos[A(c.scr)] = [-s * 12, 52];
  if (c.scr !== null) pos[D(c.scr)] = [-s * 8, 40];
  return pos;
}
function driveFrames(c: Court): Frame[] {
  const pos = inside(c);
  const h = c.helper;
  const out = [frame(c.beat ? 'Le ganas el paso' : `${c.def[0]!.name} aguanta`, pos, 1, [1, D(0)])];
  out.push(frame(`¿Ayuda ${c.def[h]!.name} o se queda con ${c.att[h]!.name}?`, pos, 1, [1, D(h)], { mark: { id: D(h), kind: '?' } }));
  pos[D(h)] = c.helps ? mix(pos[1]!, HOOP, 0.45) : mix(pos[A(h)]!, HOOP, 0.1);
  out.push(frame(c.helps ? `${c.def[h]!.name} ayuda: ${c.att[h]!.name} se queda solo` : `${c.def[h]!.name} no deja a ${c.att[h]!.name}`, pos, 1, [1, D(h), A(h)], c.helps ? { mark: { id: D(h), kind: '!' } } : {}));
  return out;
}
/** Lo que pasa con lo que has elegido. `how`: canasta, fallo, pérdida o el equipo sigue. */
export function endFrames(c: Court, o: CourtOpt, how: 'made' | 'miss' | 'tov' | 'sigue'): Frame[] {
  const pos = c.stage === 1 ? { ...c.frames[c.frames.length - 1]!.pos } : base(c);
  const out: Frame[] = [];
  let shot = 1;
  const look = (id: number, pct: number, three: boolean) => ({ looks: [{ id, pct, three }] });
  if (o.act === 'parar') { out.push(frame(how === 'tov' ? 'Te la quitan por detrás' : 'La devuelves arriba y se reorganiza el equipo', pos, how === 'tov' ? D(0) : 1, [1], how === 'tov' ? { end: 'tov' } : {})); return out; }
  if (o.to !== undefined) {
    shot = A(o.to);
    if (how === 'tov') { out.push(frame(`${c.def[o.to]!.name} te lee el pase`, pos, D(o.to), [1, D(o.to)], { end: 'tov' })); return out; }
    out.push(frame(`Se la das a ${c.att[o.to]!.name}`, pos, shot, [1, shot], look(shot, pc(o.make ?? 0), o.pts === 3)));
  } else if (o.act === 'penetrar') { pos[1] = [c.dir * 5, 8]; out.push(frame('Vas al aro', pos, 1, [1], look(1, o.p, false))); }
  else out.push(frame(o.act === 'bote' ? 'Frenas y te levantas' : 'Te levantas de tres', pos, 1, [1], look(1, o.p, o.pts === 3)));
  out.push(frame(how === 'made' ? (o.pts === 3 ? '¡Triple!' : '¡Dentro!') : 'No entra', pos, HOOP, [shot], { looks: out[out.length - 1]!.looks, end: how === 'made' ? 'made' : 'miss', pts: how === 'made' ? o.pts : 0 }));
  return out;
}
export const asPlay = (frames: Frame[]): PlayFrames => ({ ...idsOf(), frames });
