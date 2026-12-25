/**
 * v0.37: dónde está cada uno en media pista. El motor coloca a los cinco que atacan y, cuando alguien entra, el que decide si
 * ayuda es uno de los que están cerca de su camino; la vista de la jugada dibuja lo mismo.
 * Los sitios van en decímetros desde el aro (x: izquierda −, derecha +; y: hacia el centro del campo).
 */
export const SPOT = { TOP: 0, LW: 1, RW: 2, LC: 3, RC: 4, LD: 5, RD: 6, LP: 7, RP: 8, EL: 9 } as const;
export const SPOT_XY: readonly [number, number][] = [[0, 82], [-56, 55], [56, 55], [-68, 4], [68, 4], [-32, 2], [32, 2], [-30, 22], [30, 22], [0, 50]];
export const SPOT_NAME = ['la cabecera', 'el ala izquierda', 'el ala derecha', 'la esquina izquierda', 'la esquina derecha', 'el fondo izquierdo', 'el fondo derecho', 'el poste izquierdo', 'el poste derecho', 'el poste alto'] as const;
export const isCorner = (s: number) => s === SPOT.LC || s === SPOT.RC;
/** −1 izquierda, 1 derecha, 0 centro. */
export const sideOf = (s: number): -1 | 0 | 1 => (s === SPOT.TOP || s === SPOT.EL ? 0 : s % 2 === 1 ? -1 : 1);

export interface Placed { three: number; big: boolean }
/**
 * Coloca a los cinco: el del balón arriba (o en el poste), el que bloquea en el poste alto y los demás según tiren. Los que no
 * tiran esperan junto al aro (ninguno con cinco abiertos, uno en general y dos con dos grandes); los mejores tiradores van a las
 * esquinas y las alas. `dir` es el lado por el que se ataca.
 */
export function placeFive(five: Placed[], ball: number, screener: number | null, act: string, spacing: string, dir: -1 | 1): number[] {
  const out = [-1, -1, -1, -1, -1];
  const L = dir === -1;
  out[ball] = act === 'poste' ? (L ? SPOT.LP : SPOT.RP) : act === 'codo' ? SPOT.EL : SPOT.TOP;
  if (screener !== null && screener !== ball) out[screener] = SPOT.EL;
  const rest = five.map((_, i) => i).filter((i) => out[i] === -1).sort((a, b) => five[b]!.three - five[a]!.three || a - b);
  const maxIn = spacing === 'cinco' ? 0 : spacing === 'grandes' ? 2 : 1;
  const inside: number[] = [];
  // Junto al aro, al otro lado de por donde se entra.
  const dunk = L ? [SPOT.RD, SPOT.LD] : [SPOT.LD, SPOT.RD];
  for (const i of [...rest].reverse()) {
    if (inside.length >= maxIn) break;
    const p = five[i]!;
    if (p.three < 50 || (spacing === 'grandes' && p.big) || (spacing === 'cuatro' && p.big && !inside.length)) { out[i] = dunk[inside.length]!; inside.push(i); }
  }
  const outer = L ? [SPOT.LC, SPOT.RC, SPOT.RW, SPOT.LW, SPOT.TOP] : [SPOT.RC, SPOT.LC, SPOT.LW, SPOT.RW, SPOT.TOP];
  const free = outer.filter((s) => !out.includes(s));
  for (const i of rest) if (out[i] === -1) out[i] = free.shift()!;
  return out;
}

/**
 * Cuánto le toca ayudar al que defiende a uno que está en `man` cuando el del balón entra por el lado `dir` desde `from`: el que
 * espera junto al aro y el de la esquina del lado contrario son los primeros; el del ala de ese lado, casi; el de la esquina por
 * la que entra casi nunca (es el pase más fácil).
 */
export function helpNear(from: number, dir: -1 | 1, man: number): number {
  const s = sideOf(man);
  if (man === SPOT.LD || man === SPOT.RD || man === SPOT.LP || man === SPOT.RP) return s === dir ? 1.8 : 1.5;
  if (man === SPOT.EL) return 1.3;
  if (man === SPOT.TOP) return 0.5;
  if (isCorner(man)) return s === dir ? 0.7 : 1.3;
  // Alas.
  if (sideOf(from) !== 0 && sideOf(from) === s) return 1.2; // entra desde la esquina de ese lado: tiene el ala al lado
  return s === dir ? 1.1 : 0.8;
}
/** El pase de más, mejor al de al lado. */
export function passNear(from: number, to: number): number {
  const a = SPOT_XY[from]!;
  const b = SPOT_XY[to]!;
  const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
  return d < 62 ? 1.6 : d < 90 ? 0.9 : 0.15;
}
