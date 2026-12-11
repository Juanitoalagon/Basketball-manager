/**
 * Longevidad (v0.19): años que un jugador tarda de más en notar la edad (declive y retirada). Oculta salvo a partir de
 * los 32 años. Se asigna una vez por jugador:
 *  - quien ya ha demostrado aguantar (34 años o más y 64 o más de media; p. ej. Huertas o Tomic): edad − 31, hasta 8;
 *  - el resto, al azar (fijo por jugador): un 12 %, 3 años; un 4 %, 5 años; los demás, 0.
 */
import type { Db } from './schema';
import { mixSeed } from './rng';

export function longevityFor(id: number, age: number, ovr: number): number {
  if (age >= 34 && ovr >= 64) return Math.min(8, age - 31);
  const h = (mixSeed(id, 77777) >>> 0) % 100;
  return h < 4 ? 5 : h < 16 ? 3 : 0;
}

export function assignLongevity(db: Db, season: number): void {
  const rows = db.rows<{ id: number; birth_year: number; ovr: number | null }>(
    'SELECT p.id, p.birth_year, a.ovr FROM player p LEFT JOIN player_attributes a ON a.player_id = p.id AND a.season = ? WHERE p.longevity < 0',
    [season],
  );
  for (const r of rows) db.exec('UPDATE player SET longevity = ? WHERE id = ?', [longevityFor(r.id, season - r.birth_year, r.ovr ?? 50), r.id]);
}
