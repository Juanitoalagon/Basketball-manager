/**
 * v0.34: repaso de coherencia. Se hace al abrir una partida anterior a la 0.34, cada pocos días y al empezar temporada.
 * En la auditoría salieron potenciales por debajo de la media, dorsales repetidos en un mismo equipo, contratos a
 * nombre de otro club y jugadores inventados con el mismo nombre que otro.
 */
import { type Db, myId } from './schema';
import { freeNumber, getUniverse } from './season';
import { countryOf, makeName } from './names';
import { Rng, mixSeed } from './rng';

export function tidyLight(db: Db, season: number): void {
  // El potencial nunca está por debajo de lo que ya es.
  db.exec(
    `UPDATE player SET potential = MAX(potential, (SELECT ovr FROM player_attributes a WHERE a.player_id = player.id AND a.season = ?)),
       potential_est = MAX(potential_est, (SELECT ovr FROM player_attributes a WHERE a.player_id = player.id AND a.season = ?))
     WHERE retired = 0 AND id IN (SELECT p.id FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ? WHERE p.retired = 0 AND a.ovr > MIN(p.potential, p.potential_est))`,
    [season, season, season],
  );
  // El contrato es del club en el que está (los cedidos aparte).
  db.exec(
    `UPDATE contract SET club_id = (SELECT p.club_id FROM player p WHERE p.id = contract.player_id)
     WHERE player_id IN (SELECT k.player_id FROM contract k JOIN player p ON p.id = k.player_id WHERE p.club_id IS NOT NULL AND p.club_id <> k.club_id AND k.player_id NOT IN (SELECT player_id FROM loan))`,
  );
  // Dorsales: se lo queda el que lleva más tiempo (o es del club, si el otro está cedido); el resto, uno libre. También
  // quien no tiene.
  const bad = db.rows<{ c: number }>(
    `SELECT DISTINCT club_id AS c FROM player WHERE retired = 0 AND club_id IS NOT NULL AND youth = 0 AND (number IS NULL OR EXISTS
       (SELECT 1 FROM player x WHERE x.club_id = player.club_id AND x.number = player.number AND x.id <> player.id AND x.retired = 0 AND x.youth = 0))`,
  ).map((r) => r.c);
  for (const c of bad) {
    const ps = db.rows<{ id: number; number: number | null; t: number | null }>(
      'SELECT p.id, p.number, (SELECT MAX(id) FROM transfer WHERE player_id = p.id AND to_club = p.club_id) AS t FROM player p WHERE p.club_id = ? AND p.retired = 0 AND p.youth = 0', [c]);
    const used = new Set(ps.map((p) => p.number).filter((n): n is number => n !== null));
    const seen = new Set<number>();
    const rng = new Rng(mixSeed(c, season));
    for (const p of ps.sort((a, b) => (a.t ?? 0) - (b.t ?? 0) || a.id - b.id)) {
      if (p.number !== null && !seen.has(p.number)) { seen.add(p.number); continue; }
      const n = freeNumber(rng, used);
      db.exec('UPDATE player SET number = ? WHERE id = ?', [n, p.id]);
      seen.add(n);
    }
  }
}

/** Dos en activo con el mismo nombre: al inventado se le cambia (a los reales, nunca; ni a los de tu club). */
export function uniqueNames(db: Db, seed: number): number {
  const u = getUniverse(db);
  const dup = db.rows<{ id: number; name: string; nationality: string; origin: string; club_id: number | null }>(
    `SELECT id, name, nationality, origin, club_id FROM player WHERE retired IN (0, 2) AND name IN (SELECT name FROM player WHERE retired IN (0, 2) GROUP BY name HAVING COUNT(*) > 1)
     ORDER BY name, (origin = 'real') DESC, (club_id IS ?) DESC, id`,
    [u?.user_club_id ?? -1],
  );
  if (!dup.length) return 0;
  const used = new Set(db.rows<{ name: string }>('SELECT name FROM player').map((p) => p.name));
  let last = '';
  let n = 0;
  for (const p of dup) {
    if (p.name !== last) { last = p.name; continue; }
    if (p.origin === 'real' || p.club_id === u?.user_club_id || p.id === myId(db)) continue;
    db.exec('UPDATE player SET name = ? WHERE id = ?', [makeName(new Rng(mixSeed(seed, p.id)), countryOf(p.nationality), used), p.id]);
    n++;
  }
  return n;
}

/**
 * Lo que ya nadie mira ocupa casi la mitad de la partida: el mapa de tiros de cada partido de hace dos temporadas o
 * más en los que no jugó tu club, y las jugadas (texto) de los tuyos de hace tres. Los tiros por zonas de cada jugador,
 * los marcadores, las estadísticas y los récords se guardan siempre.
 */
export function pruneOld(db: Db, season: number, userClub: number | null): void {
  db.exec('DELETE FROM game_shots WHERE game_id IN (SELECT id FROM game WHERE season <= ? AND home_id IS NOT ? AND away_id IS NOT ?)', [season - 2, userClub, userClub]);
  db.exec('DELETE FROM game_pbp WHERE game_id IN (SELECT id FROM game WHERE season <= ?)', [season - 3]);
  db.exec("DELETE FROM market_offer WHERE season < ? AND status <> 'pendiente'", [season - 1]);
  db.exec("DELETE FROM news WHERE season <= ? AND kind <> 'cronica' AND (club_id IS NOT ? OR kind IN ('forma', 'lesion', 'alta'))", [season - 3, userClub]);
}
