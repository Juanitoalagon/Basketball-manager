/**
 * v0.35 «Mi jugador»: lo que cambian tus decisiones en un partido. El partido se simula igual que siempre (misma semilla);
 * antes de guardarlo se corrige con lo que hiciste en los momentos que jugaste. Así cuadran marcador, estadísticas,
 * clasificación y eliminatorias. Fichero aparte para que lo usen season.ts y leagues.ts sin importar todo el modo.
 */
import { BOX_FIELDS, type BoxField, type GameResult } from './engine';
import { type Db, getSetting } from './schema';

export type BoxDelta = Partial<Record<BoxField, number>>;
export interface MyPatch { game: number; club: number; me: number; own: number; opp: number; box: Record<number, BoxDelta> }
export const PATCH_KEY = 'mj.patch';
export function myPatch(db: Db, game: number): MyPatch | null {
  const v = getSetting(db, PATCH_KEY);
  if (!v) return null;
  const p = JSON.parse(v) as MyPatch;
  return p.game === game ? p : null;
}
export function addDelta(f: number[], d: BoxDelta): void {
  for (const [k, v] of Object.entries(d)) { const i = BOX_FIELDS.indexOf(k as BoxField); f[i] = k === 'pm' ? f[i]! + v! : Math.max(0, f[i]! + v!); }
  const at = (k: BoxField) => BOX_FIELDS.indexOf(k);
  // Nunca más metidos que tirados.
  for (const [m, a] of [['fgm2', 'fga2'], ['fgm3', 'fga3'], ['ftm', 'fta'], ['dfgm', 'dfga']] as [BoxField, BoxField][]) f[at(a)] = Math.max(f[at(a)]!, f[at(m)]!);
}
/** Motor completo: marcador y líneas de los jugadores. `side` = 0 si tu equipo es el local. */
export function patchFull(r: GameResult, p: MyPatch, side: 0 | 1): void {
  r.score[side] = Math.max(0, r.score[side] + p.own);
  r.score[side === 0 ? 1 : 0] = Math.max(0, r.score[side === 0 ? 1 : 0] + p.opp);
  for (const [id, d] of Object.entries(p.box)) { const b = r.box.get(Number(id)); if (b) addDelta(b, d); }
  // El relato jugada a jugada ya no contaría lo que pasó de verdad: no se guarda.
  r.pbp = null;
}
