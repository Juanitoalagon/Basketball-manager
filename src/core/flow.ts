/**
 * v0.43: el partido seguido con chapas. Convierte lo que apuntó el motor de una posesión (tiros, pérdidas, rebotes, faltas y
 * tiros libres) en un guion con tiempos: quién corre adónde y por dónde va el balón. La pantalla (flowcourt.tsx) solo mueve a
 * cada uno hacia su sitio con inercia, así que no hay parones entre una acción y otra ni saltos entre posesiones.
 *
 * Coordenadas en decímetros sobre la pista entera: X de 0 a 280 (de fondo a fondo), Y de 0 a 150.
 */
import { EV } from './engine';
import { ST, rawSteps } from './plays';
import { framesOf } from './playframes';
import { SPOT_XY } from './spots';

export type XY = [number, number];
export type Act =
  | { t: number; k: 'run'; to: Record<number, XY> }
  | { t: number; k: 'hold'; id: number }
  | { t: number; k: 'pass'; to: number; dur: number }
  /** Tiro: al aro o, si lo taponan, hasta `block`. */
  | { t: number; k: 'shot'; by: number; dur: number; made: boolean; long: boolean; block?: number }
  /** El balón va a las manos de alguien (rebote, robo, saque). */
  | { t: number; k: 'loose'; to: number | XY; dur: number }
  | { t: number; k: 'say'; text: string; at: number | XY; tone: 'ok' | 'no' | 'info'; ms: number }
  | { t: number; k: 'look'; id: number; pct: number }
  | { t: number; k: 'mark'; id: number; ms: number };
export interface Clip { acts: Act[]; dur: number; att: number[]; def: number[]; dir: 1 | -1; made: boolean }

/** De la media pista del ataque (aro en 0,0) a la pista entera. dir = 1: se ataca hacia la derecha. */
export const toFull = (p: readonly [number, number], dir: 1 | -1): XY => (dir === 1 ? [280 - (p[1] + 16), 75 + p[0]] : [p[1] + 16, 75 - p[0]]);
export const hoopOf = (dir: 1 | -1): XY => toFull([0, 0], dir);
/** Hacia dónde ataca cada equipo: el de casa, a la derecha en la primera parte; se cambia en el descanso. */
export const dirOf = (side: number, period: number): 1 | -1 => ((side === 0) === (period <= 2) ? 1 : -1);

/** Posición normal de cinco atacantes y sus defensores si la jugada no se apuntó (pérdidas y faltas). */
const DEFAULT = [0, 1, 2, 3, 6].map((i) => SPOT_XY[i]!);
const guardSpot = (p: readonly [number, number], k = 0.2): [number, number] => [p[0] * (1 - k), p[1] * (1 - k)];

export interface FlowCtx {
  /** Los cinco de cada equipo en esa posesión, por puesto. */
  court: [number[], number[]];
  /** La posesión anterior acabó en canasta: hay que sacar de fondo. */
  afterMade: boolean;
  /** Primera jugada que se enseña: ya están colocados. */
  cold: boolean;
}

/** El guion de una posesión. `evs` son sus eventos en orden. */
export function flowClip(evs: number[][], ctx: FlowCtx): Clip | null {
  const main = evs.find((e) => [EV.MADE, EV.MISS, EV.TOV, EV.FT_MADE, EV.FT_MISS, EV.FOUL].includes(e[0]! as 1)) ?? evs[0];
  if (!main) return null;
  const poss = evs.find((e) => e[0] === EV.MADE || e[0] === EV.MISS || e[0] === EV.TOV || e[0] === EV.FT_MADE || e[0] === EV.FT_MISS);
  const side = poss ? poss[3]! : main[0] === EV.FOUL ? 1 - main[3]! : main[3]!;
  const dir = dirOf(side, main[1]!);
  const att = [...ctx.court[side as 0 | 1]], def = [...ctx.court[(1 - side) as 0 | 1]];
  const acts: Act[] = [];
  const at = (t: number, a: DistributiveOmit<Act, 't'>) => { acts.push({ t, ...a } as Act); };
  let T = 0;
  let made = false;
  let set = false;
  let holder = -1;
  let ftLine = false;
  const full = (o: Record<number, readonly [number, number]>): Record<number, XY> => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, toFull(v, dir)]));
  /** Suben el balón y se colocan: cada uno corre a su sitio. */
  const bring = (pos: Record<number, readonly [number, number]>, ball: number, fast: boolean) => {
    if (set) { at(T, { k: 'run', to: full(pos) }); if (holder !== ball) at(T + 60, { k: 'pass', to: ball, dur: 260 }); holder = ball; T += 420; return; }
    set = true;
    if (ctx.cold) { at(T, { k: 'run', to: full(pos) }); at(T, { k: 'hold', id: ball }); holder = ball; T += 500; return; }
    const to = full(pos);
    if (ctx.afterMade) {
      // Saca el que esté más cerca del fondo: de los grandes, el último de los cinco.
      const inb = att.find((a) => a !== ball && a === att[4]) ?? att.find((a) => a !== ball)!;
      const own = hoopOf((dir * -1) as 1 | -1);
      const base: XY = [own[0] - dir * 12, own[1] + 16];
      const up: XY = [own[0] + dir * 34, own[1] + 8];
      at(T, { k: 'run', to: { ...to, [inb]: base, [ball]: up } });
      at(T + 60, { k: 'loose', to: inb, dur: 330 });
      at(T + 620, { k: 'pass', to: ball, dur: 300 });
      at(T + 680, { k: 'run', to: { [inb]: to[inb]! } });
      at(T + 800, { k: 'run', to: { [ball]: to[ball]! } });
      T += 2050;
    } else {
      at(T, { k: 'run', to });
      // Quien la tenga (rebote o robo) se la da al que la sube.
      at(T + (fast ? 40 : 220), { k: 'pass', to: ball, dur: fast ? 240 : 320 });
      T += fast ? 900 : 1650;
    }
    holder = ball;
  };
  const generic = (ball: number): Record<number, readonly [number, number]> => {
    const order = [ball, ...att.filter((a) => a !== ball)];
    const o: Record<number, readonly [number, number]> = {};
    order.forEach((a, i) => { o[a] = DEFAULT[i] ?? [0, 60]; const d = def[att.indexOf(a)]; if (d !== undefined) o[d] = guardSpot(DEFAULT[i] ?? [0, 60]); });
    return o;
  };
  /** La trampa: dos saltan al que la lleva nada más pasar de medio campo. */
  const trap = (raw: [number, number, number][]): boolean => {
    const t = raw.find(([c]) => c === ST.TRAP);
    if (!t) return false;
    const h = t[2]!, d1 = t[1]!;
    const out = raw.some(([c]) => c === ST.SPLIT);
    const where: [number, number] = [34, 112];
    const pos = generic(h);
    pos[h] = where;
    bring(pos, h, false);
    const d2 = def.find((d) => d !== d1 && d !== def[att.indexOf(h)]) ?? def.find((d) => d !== d1)!;
    at(T - 250, { k: 'run', to: full({ [d1]: [where[0] - 9, where[1] - 7], [d2]: [where[0] + 4, where[1] - 12] }) });
    at(T - 100, { k: 'say', text: '2x1', at: h, tone: 'info', ms: 900 });
    T += 650;
    if (out) at(T - 120, { k: 'say', text: 'La supera', at: h, tone: 'ok', ms: 800 });
    return true;
  };
  for (const e of evs) {
    const type = e[0]!;
    if (type === EV.MADE || type === EV.MISS) {
      const play = framesOf(e, () => '');
      const raw = rawSteps(e);
      trap(raw);
      const shooter = e[4]!;
      const three = (e[6]! % 100) % 10 === 3;
      if (play) {
        const fr = play.frames.filter((f) => f.mark?.kind !== '?');
        const fast = raw.some(([c]) => c === ST.BREAK);
        fr.forEach((f, i) => {
          const ball = typeof f.ball === 'number' ? f.ball : holder;
          const pos = { ...f.pos };
          if (i === 0) {
            if (fast && !ctx.cold) { set = set || false; const nx = fr[1] ?? f; bring(nx.pos, typeof nx.ball === 'number' ? nx.ball : ball, true); } else bring(pos, ball, fast);
            return;
          }
          if (fast && i === 1 && !ctx.cold) return;
          if (f.end) return;
          at(T, { k: 'run', to: full(pos) });
          if (ball !== holder && ball >= 0) { at(T + 40, { k: 'pass', to: ball, dur: 240 }); holder = ball; }
          if (f.mark?.kind === '!') at(T + 120, { k: 'mark', id: f.mark.id, ms: 520 });
          for (const l of f.looks) if (l.id === ball || f.who.includes(l.id)) at(T + 140, { k: 'look', id: l.id, pct: l.pct });
          T += 520;
        });
      } else {
        // Palmeo o segunda jugada sin apuntar: tira desde donde fue.
        if (!set) bring(generic(shooter), shooter, false);
        const x = (Math.floor(e[6]! / 1000) % 1000) - 100, y = e[8] ?? 0;
        at(T, { k: 'run', to: full({ [shooter]: [x, Math.max(5, y)] }) });
        if (holder !== shooter) at(T, { k: 'pass', to: shooter, dur: 200 });
        holder = shooter;
        T += 380;
      }
      const blocked = type === EV.MISS && Math.floor(e[6]! / 100) % 10 === 1 && e[5]! > 0;
      const dur = blocked ? 200 : three ? 760 : 560;
      made = type === EV.MADE;
      at(T, { k: 'shot', by: shooter, dur, made, long: three, ...(blocked ? { block: e[5]! } : {}) });
      T += dur;
      if (made) at(T, { k: 'say', text: `+${Math.floor((e[6]! % 100) / 10)}`, at: hoopOf(dir), tone: 'ok', ms: 950 });
      else if (blocked) at(T, { k: 'say', text: 'Tapón', at: e[5]!, tone: 'no', ms: 900 });
      holder = -1;
      T += made ? 480 : 90;
    } else if (type === EV.TOV) {
      const raw = rawSteps(e);
      const who = e[4]!;
      const trapped = trap(raw);
      if (!trapped) {
        bring(generic(who), who, raw.some(([c]) => c === ST.BREAK));
        const vs = raw.find(([c, a]) => a === who && c !== ST.BREAK);
        if (vs) { at(T, { k: 'run', to: full({ [who]: [14, 46], ...(vs[2] ? { [vs[2]!]: [9, 38] as [number, number] } : {}) }) }); T += 480; }
      }
      made = false;
      if (e[5]) at(T, { k: 'loose', to: e[5]!, dur: 260 });
      else at(T, { k: 'loose', to: toFull([trapped ? 70 : 60, trapped ? 118 : 60], dir).map((v, i) => (i === 1 ? (v > 75 ? 158 : -8) : v)) as XY, dur: 420 });
      at(T + 180, { k: 'say', text: e[5] ? 'Robo' : 'Pérdida', at: e[5] ? e[5]! : who, tone: 'no', ms: 900 });
      holder = e[5] ? e[5]! : -1;
      T += 560;
    } else if (type === EV.OREB || type === EV.DREB) {
      at(T, { k: 'loose', to: e[4]!, dur: 300 });
      at(T, { k: 'run', to: { [e[4]!]: [hoopOf(dir)[0] - dir * 14, hoopOf(dir)[1] + ((e[4]! % 5) - 2) * 7] } });
      holder = e[4]!;
      made = false;
      T += 380;
    } else if (type === EV.FOUL) {
      if (!set) bring(generic(att.includes(e[5]!) ? e[5]! : att[0]!), att.includes(e[5]!) ? e[5]! : att[0]!, false);
      at(T, { k: 'say', text: 'Falta', at: e[4]!, tone: 'info', ms: 750 });
      T += 420;
    } else if (type === EV.FT_MADE || type === EV.FT_MISS) {
      const s = e[4]!;
      if (!ftLine) {
        ftLine = true;
        set = true;
        const rest = att.filter((a) => a !== s);
        const pos: Record<number, readonly [number, number]> = { [s]: [0, 44] };
        ([[-27, 18], [27, 18], [-34, 74], [34, 74]] as const).forEach((p, i) => { if (rest[i] !== undefined) pos[rest[i]!] = p; });
        ([[-27, 8], [27, 8], [-27, 29], [27, 29], [0, 92]] as const).forEach((p, i) => { const d = def[4 - i]; if (d !== undefined) pos[d] = p; });
        at(T, { k: 'run', to: full(pos) });
        at(T + 200, { k: 'loose', to: s, dur: 380 });
        T += 900;
      } else { at(T, { k: 'loose', to: s, dur: 320 }); T += 420; }
      made = type === EV.FT_MADE;
      at(T, { k: 'shot', by: s, dur: 600, made, long: false });
      T += 600;
      at(T, { k: 'say', text: made ? '+1' : 'Falla', at: hoopOf(dir), tone: made ? 'ok' : 'no', ms: 600 });
      holder = -1;
      T += 200;
    }
  }
  if (!acts.length) return null;
  return { acts: acts.sort((a, b) => a.t - b.t), dur: T, att, def, dir, made };
}
type DistributiveOmit<T, K extends keyof never> = T extends unknown ? Omit<T, K> : never;
