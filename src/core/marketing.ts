/**
 * Tirón mediático (v0.21): algunos jugadores hacen que el club ingrese más (camisetas, patrocinio, entradas).
 *   tirón (1-99) = 20 + 2,2 × (media − 60) + 8 si es español en un club español + 10 si es una promesa (23 años o
 *   menos y 80 o más de potencial estimado) + 0,8 × puntos por partido esta temporada + 5 si es líder o ambicioso
 *   + carisma propio (entre −10 y +10, sale de su id, siempre el mismo).
 *   marketing del club al año = Σ 1.000 € × (tirón − 60)² de los que pasan de 60 (uno de 90 aporta unos 900 mil €;
 *   uno de 75, unos 225 mil €). Se cobra con el patrocinio al acabar la temporada.
 */
import { type Db } from './schema';
import { hasTrait } from './personality';
import { mixSeed } from './rng';
import { idolsOf, isIdol } from './fans';

export function charisma(id: number): number {
  return (mixSeed(id, 7777) % 21) - 10;
}
export function appealOf(p: { id: number; ovr: number; age: number; potential_est: number; nationality: string; traits: string | null; ppg: number }, spanishClub: boolean): number {
  const v = 20 + 2.2 * (p.ovr - 60) + (spanishClub && p.nationality.split('+')[0] === 'ES' ? 8 : 0) + (p.age <= 23 && p.potential_est >= 80 ? 10 : 0) + 0.8 * p.ppg
    + (hasTrait(p.traits, 'lider') || hasTrait(p.traits, 'ambicioso') ? 5 : 0) + charisma(p.id);
  return Math.max(1, Math.min(99, Math.round(v)));
}
export const appealMoney = (appeal: number) => (appeal > 60 ? 1000 * (appeal - 60) ** 2 : 0);

/** Tirón de cada jugador de un club y lo que suma al año. */
export function clubMarketing(db: Db, clubId: number, season: number): { total: number; players: { id: number; name: string; appeal: number; money: number; idol: boolean }[] } {
  const country = db.rows<{ c: string }>('SELECT country AS c FROM club WHERE id = ?', [clubId])[0]?.c;
  const rows = db.rows<{ id: number; name: string; ovr: number; birth_year: number; potential_est: number; nationality: string; traits: string | null; pts: number | null; gp: number | null }>(
    `SELECT p.id, p.name, a.ovr, p.birth_year, p.potential_est, p.nationality, p.traits,
       (SELECT SUM(s.pts) FROM player_season_stats s WHERE s.player_id = p.id AND s.season = ?) AS pts, (SELECT SUM(s.gp) FROM player_season_stats s WHERE s.player_id = p.id AND s.season = ?) AS gp
     FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ? WHERE p.club_id = ? AND p.retired = 0`,
    [season, season, season, clubId],
  );
  // v0.30: los ídolos de la afición tiran más (+12).
  const idols = new Set(idolsOf(db, clubId, season).map((x) => x.id));
  const players = rows.map((r) => {
    const appeal = Math.min(99, (idols.has(r.id) ? 12 : 0) + appealOf({ id: r.id, ovr: r.ovr, age: season - r.birth_year, potential_est: r.potential_est, nationality: r.nationality, traits: r.traits, ppg: r.gp ? (r.pts ?? 0) / r.gp : 0 }, country === 'ES'));
    return { id: r.id, name: r.name, appeal, money: appealMoney(appeal), idol: idols.has(r.id) };
  }).sort((a, b) => b.appeal - a.appeal);
  return { total: players.reduce((s, p) => s + p.money, 0), players };
}

/** Para la ficha: tirón de un jugador (con su club actual) y lo que aporta al año. */
export function playerAppeal(db: Db, pid: number, season: number): { appeal: number; money: number; idol: boolean } | null {
  const r = db.rows<{ id: number; ovr: number; birth_year: number; potential_est: number; nationality: string; traits: string | null; club_id: number | null; country: string | null }>(
    'SELECT p.id, a.ovr, p.birth_year, p.potential_est, p.nationality, p.traits, p.club_id, c.country FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ? LEFT JOIN club c ON c.id = p.club_id WHERE p.id = ?',
    [season, pid],
  )[0];
  if (!r) return null;
  const s = db.rows<{ pts: number | null; gp: number | null }>('SELECT SUM(pts) AS pts, SUM(gp) AS gp FROM player_season_stats WHERE season = ? AND player_id = ?', [season, pid])[0];
  const idol = r.club_id !== null && isIdol(db, pid, r.club_id, season).idol;
  const appeal = Math.min(99, (idol ? 12 : 0) + appealOf({ id: r.id, ovr: r.ovr, age: season - r.birth_year, potential_est: r.potential_est, nationality: r.nationality, traits: r.traits, ppg: s?.gp ? (s.pts ?? 0) / s.gp : 0 }, (r.country ?? 'ES') === 'ES'));
  return { appeal, money: appealMoney(appeal), idol };
}
