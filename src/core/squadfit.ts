/**
 * v0.36: lo que un jugador le aporta a una plantilla concreta. Los clubes de la IA fichaban al de más media aunque ya
 * tuvieran cinco de su puesto. Ahora miran el equipo que les queda (ver FORMULAS.md, «Fichajes de la IA»):
 *  - valor de una plantilla = por cada puesto, 0,62 · titular + 0,30 · suplente + 0,08 · tercero (sin nadie, un 45);
 *  - cada jugador ocupa el hueco donde más suma, en su puesto o en el segundo (3 puntos menos);
 *  - lo que aporta un fichaje = valor con él − valor sin él, más lo que encaja con el juego del entrenador (±1,5 de media).
 */
import type { Attrs, Pos } from './attributes';
import type { OffSystem } from './engine';

export interface SquadMan { pos1: string; pos2?: string | null; ovr: number }
const W = [0.62, 0.3, 0.08];
const EMPTY = 45;

export function squadValue(squad: SquadMan[]): number {
  const depth: Record<string, number[]> = { PG: [], SG: [], SF: [], PF: [], C: [] };
  let v = 5 * EMPTY;
  for (const p of [...squad].sort((a, b) => b.ovr - a.ovr)) {
    let best: { pos: string; add: number; q: number } | null = null;
    for (const pos of [p.pos1, p.pos2]) {
      if (!pos || !depth[pos]) continue;
      const q = p.ovr - (pos === p.pos1 ? 0 : 3);
      const k = depth[pos]!.length;
      const add = (W[k] ?? 0) * (q - EMPTY);
      if (add > 0 && (!best || add > best.add)) best = { pos, add, q };
    }
    if (best) { depth[best.pos]!.push(best.q); v += best.add; }
  }
  return v;
}
/** Lo que suma un fichaje a la plantilla (0 = no jugaría). Un titular claro en un puesto cojo vale 8 o más. */
export const addValue = (squad: SquadMan[], p: SquadMan): number => squadValue([...squad, p]) - squadValue(squad);

/** Lo que pide cada sistema de ataque, por puesto exterior o interior: el atributo que tiene que destacar en el jugador. */
const WANT: Record<OffSystem, { out: (keyof Attrs)[]; in: (keyof Attrs)[] }> = {
  equilibrado: { out: [], in: [] },
  pickroll: { out: ['hdl', 'pas'], in: ['fin', 'jmp'] },
  pickpop: { out: ['hdl', 'pas'], in: ['sht3', 'sht2'] },
  motion: { out: ['pas', 'offb', 'iq'], in: ['pas', 'iq'] },
  pacespace: { out: ['sht3'], in: ['sht3'] },
  poste: { out: ['sht3', 'pas'], in: ['post', 'str'] },
  aislamientos: { out: ['cre', 'drive'], in: ['post', 'fin'] },
  transicion: { out: ['spd', 'agi'], in: ['spd', 'jmp'] },
};
/** De −1,5 a +1,5 puntos de media según encaje con el juego del club. */
export function styleBonus(sys: OffSystem | undefined, pos: string, a: Partial<Attrs> | null, ovr: number): number {
  const ks = WANT[sys ?? 'equilibrado']?.[pos === 'PF' || pos === 'C' ? 'in' : 'out'] ?? [];
  if (!a || !ks.length) return 0;
  const m = ks.reduce((s, k) => s + (a[k] ?? ovr), 0) / ks.length;
  return Math.max(-1.5, Math.min(1.5, (m - ovr) / 8));
}
/** Puestos con menos de dos y puestos con cuatro o más (contando el segundo puesto de cada uno). */
export function imbalance(squad: SquadMan[]): { short: Pos[]; long: Pos[] } {
  const n: Record<string, number> = { PG: 0, SG: 0, SF: 0, PF: 0, C: 0 };
  for (const p of squad) n[p.pos1] = (n[p.pos1] ?? 0) + 1;
  const ps = ['PG', 'SG', 'SF', 'PF', 'C'] as Pos[];
  return { short: ps.filter((p) => n[p]! < 2), long: ps.filter((p) => n[p]! >= 4) };
}
