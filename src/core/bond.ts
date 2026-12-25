/**
 * v0.37: el vínculo de un cedido con el club donde juega. Si está a gusto (juega y tiene la moral alta) y se le acaba el
 * contrato, es más fácil que quiera quedarse allí: pide menos, le importa menos bajar de nivel y, si nadie le renueva antes,
 * suele firmar con ese club.
 *   a gusto (0-1) = 0,6 · (min por partido − 12) / 12 + 0,4 · (moral − 50) / 25     (cada parte, entre 0 y 1; hacen falta 6 partidos)
 */
import { type Db } from './schema';

export interface Bond { h: number; mpg: number; gp: number; label: string; club: number }
const c01 = (x: number) => Math.max(0, Math.min(1, x));
export function bondOf(db: Db, playerId: number, clubId: number, season: number): Bond | null {
  if (!db.rows("SELECT 1 FROM transfer WHERE player_id = ? AND to_club = ? AND kind = 'cesion' AND season = ? LIMIT 1", [playerId, clubId, season]).length
    && !db.rows('SELECT 1 FROM loan WHERE player_id = ? AND club_id = ? LIMIT 1', [playerId, clubId]).length) return null;
  const s = db.rows<{ gp: number | null; sec: number | null }>("SELECT SUM(gp) AS gp, SUM(sec) AS sec FROM player_season_stats WHERE player_id = ? AND season = ? AND club_id = ? AND source = 'sim'", [playerId, season, clubId])[0];
  const gp = Number(s?.gp ?? 0);
  if (gp < 6) return null;
  const mpg = Number(s!.sec ?? 0) / 60 / gp;
  const morale = Number(db.rows<{ m: number }>('SELECT morale AS m FROM player WHERE id = ?', [playerId])[0]?.m ?? 50);
  const h = 0.6 * c01((mpg - 12) / 12) + 0.4 * c01((morale - 50) / 25);
  return { h, mpg, gp, club: clubId, label: h >= 0.6 ? 'Está a gusto y quiere quedarse' : h >= 0.3 ? 'No le importaría quedarse' : 'No ha acabado de encajar' };
}
/** El vínculo que cuenta hoy: el de esta temporada o, si acaba de quedar libre, el de la anterior. */
export function bondNow(db: Db, playerId: number, clubId: number, season: number, free: boolean): Bond | null {
  return bondOf(db, playerId, clubId, season) ?? (free ? bondOf(db, playerId, clubId, season - 1) : null);
}
/** Dónde estuvo cedido esa temporada (el último club) y cómo le fue. */
export function hostOf(db: Db, playerId: number, season: number): Bond | null {
  const t = db.rows<{ to_club: number }>("SELECT to_club FROM transfer WHERE player_id = ? AND kind = 'cesion' AND season = ? AND to_club IS NOT NULL ORDER BY day DESC, id DESC LIMIT 1", [playerId, season])[0];
  return t ? bondOf(db, playerId, t.to_club, season) : null;
}
/** Cuánto baja lo que pide a ese club (hasta un 20 %) y cuánto le importa bajar de nivel (hasta un 80 % menos). */
export const bondSalaryF = (b: Bond | null) => (b ? 1 - 0.2 * b.h : 1);
export const bondStepF = (b: Bond | null, step: number) => (b && step > 1 ? 1 + (step - 1) * (1 - 0.8 * b.h) : step);
/** Y cuánto sube lo que pide al club dueño si está a gusto en el otro. */
export const awaySalaryF = (b: Bond | null) => (b && b.h >= 0.3 ? 1 + 0.12 * b.h : 1);
