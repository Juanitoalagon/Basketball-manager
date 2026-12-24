/**
 * Explosiones tardías (v0.20): jugadores de 25 a 30 años que, por cómo han jugado, dan un salto que nadie esperaba
 * (como pasa en la vida real con algunos que tardan en encontrar su sitio).
 *
 *  - Rendimiento: valoración por 40 minutos frente a lo que se espera por su media (recta ajustada cada temporada con
 *    todos los que jugaron 400 minutos o más); z = cuántas desviaciones típicas por encima está.
 *  - Probabilidad = 2 % + 5 % × z (z entre 0 y 2,5) + minutos (3 % con 24 o más por partido; 1 % con 16 o más)
 *    + carácter (profesional +2 %, ambicioso +1 %); la mitad a partir de los 29 años.
 *  - Si explota: su potencial pasa a su media + 3 a 8 y ese verano mejora el 60 % de ese margen (con su forma del año).
 */
import { type Db } from './schema';
import { hasTrait } from './personality';

export function bloomScores(db: Db, season: number): Map<number, number> {
  const rows = db.rows<{ id: number; ovr: number; min: number; pir: number }>(
    `SELECT s.player_id AS id, a.ovr, SUM(s.sec) / 60.0 AS min,
       SUM(s.pts + s.orb + s.drb + s.ast + s.stl + s.blk + s.fd - (s.fga2 + s.fga3 - s.fgm2 - s.fgm3) - (s.fta - s.ftm) - s.tov - s.blka - s.pf) AS pir
     FROM player_season_stats s JOIN player_attributes a ON a.player_id = s.player_id AND a.season = s.season
     WHERE s.season = ? GROUP BY s.player_id HAVING min >= 400`,
    [season],
  );
  const out = new Map<number, number>();
  if (rows.length < 30) return out;
  const xs = rows.map((r) => r.ovr);
  const ys = rows.map((r) => (r.pir * 40) / r.min);
  const mx = xs.reduce((a, b) => a + b, 0) / xs.length;
  const my = ys.reduce((a, b) => a + b, 0) / ys.length;
  let sxy = 0;
  let sxx = 0;
  for (let i = 0; i < xs.length; i++) { sxy += (xs[i]! - mx) * (ys[i]! - my); sxx += (xs[i]! - mx) ** 2; }
  const b = sxx ? sxy / sxx : 0;
  const res = ys.map((y, i) => y - (my + b * (xs[i]! - mx)));
  const sd = Math.sqrt(res.reduce((a, r) => a + r * r, 0) / res.length) || 1;
  rows.forEach((r, i) => out.set(r.id, res[i]! / sd));
  return out;
}

export function bloomChance(age: number, mpg: number, z: number, traits: string | null): number {
  if (age < 25 || age > 30) return 0;
  let p = 0.012 + 0.035 * Math.max(0, Math.min(2.5, z)) + (mpg >= 24 ? 0.018 : mpg >= 16 ? 0.006 : 0); // v0.35: unas 60 al año (antes, más de 100)
  if (hasTrait(traits, 'profesional')) p += 0.02;
  if (hasTrait(traits, 'ambicioso')) p += 0.01;
  return age >= 29 ? p / 2 : p;
}
