/**
 * v0.37: una jugada convertida en viñetas para verla en la pista: dónde está cada uno en cada paso, quién tiene el balón, a
 * quién le toca decidir (la interrogación sobre el defensor) y lo que mete el que se queda solo. Sale de lo que apuntó el motor.
 */
import { EV } from './engine';
import { META, ST, rawSteps } from './plays';
import { SPOT, SPOT_XY, sideOf } from './spots';

type XY = [number, number];
export interface Frame {
  say: string;
  pos: Record<number, XY>;
  /** Quién lleva el balón, o dónde está si va por el aire. */
  ball: number | XY;
  /** El defensor que se lo piensa (?), el que llega (!) o el buscado (×). */
  mark: { id: number; kind: '?' | '!' | '×' } | null;
  looks: { id: number; pct: number; three: boolean }[];
  /** Los protagonistas de esta viñeta. */
  who: number[];
  end?: 'made' | 'miss' | 'block' | 'tov';
  pts?: number;
}
export interface PlayFrames { att: number[]; def: number[]; frames: Frame[] }

const mix = (a: XY, b: XY, t: number): XY => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const HOOP: XY = [0, 0];
/** El que defiende, entre el suyo y el aro. */
const onMan = (m: XY): XY => (Math.hypot(m[0], m[1]) < 40 ? mix(m, HOOP, 0.3).map((v, i) => (i === 1 ? v + 4 : v)) as XY : mix(m, HOOP, 0.2));

export function framesOf(e: number[], name: (id: number) => string): PlayFrames | null {
  const raw = rawSteps(e);
  const set = raw.find(([c]) => c === META.SET);
  const pairs = raw.filter(([c]) => c === META.PAIR);
  if (!set || pairs.length !== 5) return null;
  const spots = String(set[1]).padStart(5, '0').split('').map(Number);
  const dir = set[2] === 1 ? -1 : 1;
  const att = pairs.map((p) => p[1]);
  const def = pairs.map((p) => p[2]);
  const guard = new Map<number, number>(pairs.map((p) => [p[1], p[2]]));
  const manOf = (d: number) => att.find((a) => guard.get(a) === d);
  const pos: Record<number, XY> = {};
  const fast = raw.some(([c]) => c === ST.BREAK);
  att.forEach((a, i) => { pos[a] = [...SPOT_XY[spots[i]!]!]; });
  for (const a of att) pos[guard.get(a)!] = onMan(pos[a]!);
  const home: Record<number, XY> = Object.fromEntries(att.map((a) => [a, [...pos[a]!] as XY]));
  const steps = raw.filter(([c]) => c < META.SET);
  let ball: number = steps.find(([c]) => c !== META.LOOK)?.[1] ?? e[4]!;
  if (!att.includes(ball)) ball = e[4]!;
  const frames: Frame[] = [];
  const looks: Frame['looks'] = [];
  const push = (say: string, who: number[], mark: Frame['mark'] = null, extra: Partial<Frame> = {}) =>
    frames.push({ say, who, mark, ball, looks: looks.map((l) => ({ ...l })), pos: Object.fromEntries(Object.entries(pos).map(([k, v]) => [k, [...v] as XY])), ...extra });
  const n = (id: number) => name(id);
  const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
  /** Entra al aro desde donde esté. */
  const drive = (a: number, deep: number) => {
    const p = pos[a]!;
    const s = sideOf(att.includes(a) ? spots[att.indexOf(a)]! : SPOT.TOP) || dir;
    const to: XY = [s * 13 * (1 + (1 - deep)), 14 + 34 * (1 - deep)];
    pos[a] = mix(p, to, 0.97);
    const d = guard.get(a)!;
    pos[d] = [pos[a]![0] - s * 9, pos[a]![1] + 5];
  };
  if (fast) {
    // En contraataque salen todos desde más atrás.
    for (const a of att) { pos[a] = [pos[a]![0] * 0.8, 96 + (a === ball ? 0 : 6)]; pos[guard.get(a)!] = [pos[a]![0] * 0.9 + 6, 106]; }
    push('Recuperan y salen corriendo', [ball]);
  } else push(cap(spots.filter((s) => s === SPOT.LD || s === SPOT.RD).length ? `la lleva ${n(ball)}` : `cinco abiertos: la lleva ${n(ball)}`), [ball]);

  steps.forEach(([c, a, b], i) => {
    switch (c) {
      case META.LOOK: {
        // El último, si es del que tira, es el del tiro final: se enseña al tirar.
        if (a === e[4] && !steps.slice(i + 1).some(([x]) => x === META.LOOK)) break;
        const old = looks.findIndex((l) => l.id === a);
        if (old >= 0) looks.splice(old, 1);
        looks.push({ id: a, pct: b, three: true });
        if (frames.length) frames[frames.length - 1]!.looks = looks.map((l) => ({ ...l }));
        break;
      }
      case ST.PNR: {
        ball = a;
        // Quien juega el bloqueo desde la esquina o desde dentro sube antes al ala.
        if (pos[a]![1] < 40) pos[a] = [(pos[a]![0] >= 0 ? 1 : -1) * 50, 58];
        const h = pos[a]!;
        pos[guard.get(a)!] = onMan(h);
        const s = dir;
        pos[b] = [h[0] + s * 9, h[1] - 11];
        const db = guard.get(b);
        if (db !== undefined) pos[db] = [pos[b]![0] + s * 3, pos[b]![1] - 13];
        push(`Bloqueo de ${n(b)} para ${n(a)}`, [a, b]);
        break;
      }
      case ST.HUNT: push(`Buscan a ${n(b)}, que defiende peor`, [a, b], { id: b, kind: '×' }); break;
      case ST.SWITCH: {
        const was = manOf(a);
        const old = guard.get(b)!;
        guard.set(b, a);
        if (was !== undefined) { guard.set(was, old); pos[old] = onMan(pos[was]!); }
        pos[a] = onMan(pos[b]!);
        push(`Cambian: ${n(a)} se queda con ${n(b)}`, [a, b]);
        break;
      }
      case ST.DRIVE: ball = a; drive(a, 0.55); push(`${n(a)} entra contra ${n(b)}`, [a, b]); break;
      case ST.ISO: ball = a; drive(a, 0.35); push(`${n(a)} se la juega contra ${n(b)}`, [a, b]); break;
      case ST.CLOSE: ball = a; looks.splice(0, looks.length, ...looks.filter((l) => l.id !== a)); drive(a, 0.6); pos[b] = [pos[a]![0] + (pos[a]![0] >= 0 ? 12 : -12), pos[a]![1] + 14]; push(`${n(b)} llega tarde y ${n(a)} le ataca`, [a, b]); break;
      case ST.POST: {
        ball = a;
        pos[a] = [dir * 24, 16];
        pos[b] = [dir * 14, 13];
        push(`${n(a)} al poste contra ${n(b)}`, [a, b]);
        break;
      }
      case ST.ELBOW: ball = a; push(`${n(a)} dirige desde el poste alto`, [a]); break;
      case ST.PULL: ball = a; pos[a] = mix(pos[a]!, [dir * 16, 48], 0.8); pos[guard.get(a)!] = mix(pos[a]!, HOOP, 0.18); push(`${n(a)} se levanta ante ${n(b)}`, [a, b]); break;
      case ST.STOP: pos[a] = [...home[a]!]; pos[guard.get(a)!] = onMan(pos[a]!); push(`${n(b)} aguanta: hay que empezar otra vez`, [a, b]); break;
      case ST.BREAK: {
        ball = a;
        for (const x of att) { pos[x] = [...home[x]!]; pos[guard.get(x)!] = mix(home[x]!, [0, 40], 0.4); }
        pos[a] = [dir * 10, 16];
        pos[guard.get(a)!] = [dir * 22, 30];
        push(`Contraataque de ${n(a)}`, [a]);
        break;
      }
      case ST.HELP: {
        push(`¿Ayuda ${n(a)} o se queda con ${n(b)}?`, [a, b], { id: a, kind: '?' });
        const p = typeof ball === 'number' ? pos[ball]! : HOOP;
        pos[a] = mix(p, HOOP, 0.42);
        push(`${n(a)} ayuda y deja solo a ${n(b)}`, [a, b], { id: a, kind: '!' });
        break;
      }
      case ST.STAY: {
        push(`¿Ayuda ${n(a)} o se queda con ${n(b)}?`, [a, b], { id: a, kind: '?' });
        if (pos[b]) pos[a] = mix(pos[b]!, HOOP, 0.1);
        push(`${n(a)} no deja a ${n(b)}: vía libre`, [a, b]);
        break;
      }
      case ST.DOUBLE: pos[a] = [pos[b]![0] - 10, pos[b]![1] - 4]; push(`2x1 de ${n(a)} a ${n(b)}`, [a, b], { id: a, kind: '!' }); break;
      case ST.KICK: ball = b; push(`${n(a)} la saca a ${n(b)}`, [a, b]); break;
      case ST.EXTRA: ball = b; push(`Un pase más, para ${n(b)}`, [a, b]); break;
      case ST.SWING: ball = b; push(`Cambio de lado: ${n(b)}`, [a, b]); break;
      case ST.ROLL: pos[b] = [-dir * 7, 13]; ball = b; push(`Balón a ${n(b)}, que continúa hacia el aro`, [a, b]); break;
      case ST.POP: pos[b] = [-dir * 30, 62]; ball = b; push(`Balón a ${n(b)}, que se ha abierto`, [a, b]); break;
      case ST.CUT: pos[a] = [-dir * 8, 12]; ball = a; push(`${n(a)} corta a la espalda de ${n(b)} y recibe`, [a, b]); break;
      case ST.OFFSCR: ball = a; push(`${n(a)} sale del bloqueo de ${n(b)}`, [a, b]); break;
      case ST.ROTATE: {
        // Deja solo al suyo para tapar al que iba a tirar.
        pos[a] = mix(pos[b]!, HOOP, 0.11);
        push(`${n(a)} llega a tapar a ${n(b)}`, [a, b], { id: a, kind: '!' });
        break;
      }
      default: break;
    }
  });
  const type = e[0]!;
  const p1 = e[4]!;
  if (type === EV.TOV) push(e[5] ? `Pérdida de ${n(p1)}: la roba ${n(e[5]!)}` : `Pérdida de ${n(p1)}`, [p1], null, { end: 'tov', ball: e[5] && pos[e[5]!] ? e[5]! : [pos[p1]?.[0] ?? 0, (pos[p1]?.[1] ?? 40) + 12] });
  else if (type === EV.MADE || type === EV.MISS) {
    const x = (Math.floor(e[6]! / 1000) % 1000) - 100;
    const y = e[8] ?? 0;
    const kind = (e[6]! % 100) % 10;
    const pts = Math.floor((e[6]! % 100) / 10);
    pos[p1] = [x, Math.max(6, y)];
    // Si tira desde donde estaba otro, ese se aparta un poco (para que se lean los dos nombres).
    for (const a of att) {
      const d = pos[a]!;
      if (a === p1 || Math.abs(d[0] - x) > 26 || Math.abs(d[1] - pos[p1]![1]) > 17) continue;
      const away = d[1] >= pos[p1]![1] ? 1 : -1;
      pos[a] = [d[0], Math.max(2, Math.min(88, pos[p1]![1] + away * 20))];
    }
    ball = p1;
    const pct = [...raw].reverse().find(([c, a]) => c === META.LOOK && a === p1)?.[2];
    for (let k = looks.length - 1; k >= 0; k--) if (looks[k]!.id === p1) looks.splice(k, 1);
    if (pct !== undefined) looks.push({ id: p1, pct, three: kind === 3 });
    push(`${n(p1)} tira ${kind === 3 ? 'de tres' : kind === 2 ? 'de media distancia' : kind === 1 ? 'en la pintura' : 'bajo el aro'}`, [p1]);
    const block = type === EV.MISS && Math.floor(e[6]! / 100) % 10 === 1;
    if (block && pos[e[5]!]) pos[e[5]!] = mix(pos[p1]!, HOOP, 0.2);
    push(type === EV.MADE ? `${pts === 3 ? '¡Triple' : '¡Canasta'} de ${n(p1)}!` : block ? `Tapón de ${n(e[5]!)}` : 'No entra', [p1], null, { end: type === EV.MADE ? 'made' : block ? 'block' : 'miss', pts: type === EV.MADE ? pts : 0, ball: block ? mix(pos[p1]!, HOOP, 0.25) : HOOP });
  }
  return { att, def, frames };
}
