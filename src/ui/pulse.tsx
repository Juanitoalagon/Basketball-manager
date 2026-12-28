/** v0.40: el pulso de la jugada que se está viendo en 3D: marcador y reloj al momento, sin repintar toda la pantalla del partido. */
import { useEffect, useRef, useState } from 'react';
import type { GameTape } from '../core/stage';

export type Cam = 'tv' | 'cerca' | 'pista';
/** Lo que va pasando dentro de la jugada que se ve, para el marcador de la pantalla. */
export interface Pulse { k: number; t: number; add: [number, number]; clock: number | null; subs: Set<() => void> }
export const newPulse = (): Pulse => ({ k: -1, t: 0, add: [0, 0], clock: null, subs: new Set() });
/** Un trozo de pantalla que se repinta solo cuando cambia el pulso (y no toda la pantalla del partido). */
export function Beat({ pulse, show }: { pulse: Pulse; show: (p: Pulse) => string }) {
  const [, set] = useState(0);
  const last = useRef('');
  useEffect(() => { const f = () => { const s = show(pulse); if (s !== last.current) { last.current = s; set((x) => x + 1); } }; pulse.subs.add(f); return () => { pulse.subs.delete(f); }; }, [pulse, show]);
  return <>{(last.current = show(pulse))}</>;
}
export const RATES: [string, string, number][] = [['0', 'Lento', 0.85], ['1', 'Normal', 1.25], ['2', 'Rápido', 1.9], ['3', 'Muy rápido', 3]];
export const CAMS: [Cam, string][] = [['tv', 'Televisión'], ['cerca', 'Cerca'], ['pista', 'Toda la pista']];

/** El marcador en este instante: el del principio de la jugada más lo que se lleva metido en ella. */
export function scoreAt(tape: GameTape, u: Pulse, side: 0 | 1): number {
  const s = tape.timeline[Math.max(0, Math.min(u.k, tape.timeline.length - 1))];
  return (s?.score[side] ?? 0) + u.add[side];
}
