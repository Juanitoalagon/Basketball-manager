/**
 * v0.34: nivel general del juego. Las medias solo tienen sentido comparadas entre sí, y subían cada año: de 142
 * jugadores de 80 o más en la primera temporada a 361 tres años después, y de 10 a 54 de 90 o más. Con ellas subían
 * los sueldos, aparecían figuras en Primera FEB y las diferencias entre equipos se disparaban.
 *
 * Cada verano, después de la evolución de cada uno, se compara la media que ocupa cada puesto de la clasificación
 * mundial (el 10.º, el 50.º, el 250.º…) con la que debería tener, y todos los que están en esa zona se ajustan lo
 * mismo. El objetivo es la curva de la primera temporada; una partida que ya haya subido baja hacia ella 1 punto al
 * año como mucho, para que no se note un salto.
 */
import { type Db, getSetting, setSetting } from './schema';

const KNOTS = [5, 10, 25, 50, 100, 150, 250, 400, 600, 900, 1300, 1800] as const;
/** Media de cada puesto de la clasificación mundial al empezar una partida nueva (datos de la 2026-27). */
export const LEVEL_BASE: readonly number[] = [93.5, 90, 87, 84, 81, 79, 77, 74, 71, 68, 64, 61];
const KEY = 'nivel.curva';

/** Media (suavizada: ±10 % de puestos) en cada puesto de referencia. `sorted`, de mayor a menor. */
export function levelCurve(sorted: number[]): number[] {
  return KNOTS.map((k) => {
    const d = Math.max(1, Math.round(k * 0.1));
    const xs = sorted.slice(Math.max(0, k - 1 - d), k + d);
    return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0;
  });
}
export function worldLevels(db: Db, season: number): number[] {
  return db.rows<{ o: number }>('SELECT a.ovr AS o FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ? WHERE p.retired = 0 AND p.youth = 0 ORDER BY a.ovr DESC', [season]).map((r) => r.o);
}
export function saveLevel(db: Db, curve: number[]): void {
  setSetting(db, KEY, JSON.stringify(curve.map((x) => Math.round(x * 100) / 100)));
}
/** Curva objetivo del verano: la de partida, o la del año pasado menos 1 si estaba más alta. */
export function levelGoal(prev: number[] | null): number[] {
  return LEVEL_BASE.map((b, i) => Math.max(b, (prev?.[i] ?? b) - 1));
}
/** Puntos que hay que mover en el puesto `rank` (positivo: bajar), interpolando entre los de referencia. */
export function levelShift(cur: number[], goal: number[], rank: number): number {
  const ex = cur.map((c, i) => Math.max(-1, Math.min(4, c - goal[i]!)));
  if (rank <= KNOTS[0]) return ex[0]!;
  const last = KNOTS.length - 1;
  if (rank >= KNOTS[last]!) return ex[last]! * Math.max(0, 1 - (rank - KNOTS[last]!) / 700);
  let i = 0;
  while (KNOTS[i + 1]! < rank) i++;
  const t = Math.log(rank / KNOTS[i]!) / Math.log(KNOTS[i + 1]! / KNOTS[i]!);
  return ex[i]! + t * (ex[i + 1]! - ex[i]!);
}
export function previousCurve(db: Db): number[] | null {
  const v = getSetting(db, KEY);
  return v ? (JSON.parse(v) as number[]) : null;
}
