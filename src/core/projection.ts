/**
 * v0.11: proyección de jóvenes («suelo» y «techo») con un nivel de referencia y jugadores comparables del juego.
 *
 * Suelo = media + 30 % del margen hasta el potencial estimado (mínimo +1); techo = potencial estimado + medio abanico.
 * El abanico se abre cuanto más joven es (±7 a los 18, ±5 hasta 20, ±4 hasta 22 y ±3 después). Es una estimación del
 * ojeador sobre el potencial, que también es estimado: no es un dato real.
 * Comparables: jugadores ya formados (25-31 años) del mismo puesto y altura parecida (±6 cm) con la media más cercana;
 * a igualdad, los reales antes que los inventados.
 */
import type { Db } from './schema';

export const PROJECTION_LEVELS: [number, string][] = [
  [90, 'Estrella NBA'], [84, 'Titular NBA'], [79, 'Rotación NBA o estrella de Euroliga'], [75, 'Titular de Euroliga'],
  [71, 'Rotación de Euroliga o estrella ACB'], [67, 'Titular ACB'], [63, 'Rotación ACB'], [58, 'Titular de Primera FEB'], [0, 'Rotación de Primera FEB o menos'],
];
export const levelOf = (ovr: number) => PROJECTION_LEVELS.find(([m]) => ovr >= m)![1];

export interface Comparable { id: number; name: string; club: string | null; ovr: number; age: number; real: boolean }
export interface Projection { floor: number; ceiling: number; floorLevel: string; ceilingLevel: string; floorLike: Comparable | null; ceilingLike: Comparable | null; spread: number }

export function projection(db: Db, id: number): Projection | null {
  const season = db.rows<{ s: number }>('SELECT game_season AS s FROM universe')[0]?.s;
  if (season === undefined) return null;
  const p = db.rows<{ birth_year: number; pos1: string; height_cm: number; potential_est: number; ovr: number }>(
    'SELECT p.birth_year, p.pos1, p.height_cm, p.potential_est, a.ovr FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ? WHERE p.id = ?',
    [season, id],
  )[0];
  if (!p) return null;
  const age = season - p.birth_year;
  if (age > 24) return null;
  const spread = age <= 18 ? 7 : age <= 20 ? 5 : age <= 22 ? 4 : 3;
  // El suelo sale de lo que ya es: una parte pequeña del margen que le ve el ojeador.
  const floor = Math.min(97, p.ovr + Math.max(1, Math.round(Math.max(0, p.potential_est - p.ovr) * 0.3)));
  const ceiling = Math.min(97, Math.max(floor + 2, p.potential_est + Math.round(spread / 2)));
  const like = (target: number): Comparable | null => {
    const r = db.rows<{ id: number; name: string; club: string | null; ovr: number; by: number; origin: string }>(
      `SELECT p.id, p.name, c.name AS club, a.ovr, p.birth_year AS by, p.origin FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ?
       LEFT JOIN club c ON c.id = p.club_id
       WHERE p.id <> ? AND p.retired = 0 AND p.pos1 = ? AND ABS(p.height_cm - ?) <= 6 AND ? - p.birth_year BETWEEN 25 AND 31
       ORDER BY ABS(a.ovr - ?), CASE WHEN p.origin = 'real' THEN 0 ELSE 1 END, p.id LIMIT 1`,
      [season, id, p.pos1, p.height_cm, season, target],
    )[0];
    return r ? { id: r.id, name: r.name, club: r.club, ovr: r.ovr, age: season - r.by, real: r.origin === 'real' } : null;
  };
  return { floor, ceiling, floorLevel: levelOf(floor), ceilingLevel: levelOf(ceiling), floorLike: like(floor), ceilingLike: like(ceiling), spread };
}
