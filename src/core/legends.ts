/**
 * v0.17: vínculos de un jugador con un club. Dos tipos:
 *  - leyenda: casos reales comprobados (src/data/legends.ts), solo clubes de la ACB y la Primera FEB;
 *  - exjugador: los que crea la partida, 3 o más temporadas jugadas en el club.
 * Volver a ese club le hace ilusión: pide menos sueldo (leyenda −12 %, exjugador −5 %), sube su moral al llegar
 * (+15 / +8) y la afición lo celebra (un poco más de afición en el club).
 */
import { LEGENDS } from '../data/legends';
import { type Db, getSetting, setSetting } from './schema';

export interface Tie { club_id: number; club: string; kind: 'leyenda' | 'exjugador'; text: string; source?: string }

export function tiesOf(db: Db, playerId: number): Tie[] {
  const p = db.rows<{ name: string; origin: string }>('SELECT name, origin FROM player WHERE id = ?', [playerId])[0];
  if (!p) return [];
  const out: Tie[] = [];
  if (p.origin === 'real') {
    for (const l of LEGENDS.filter((x) => x.name === p.name)) {
      const c = db.rows<{ id: number; name: string; competition_id: number | null }>('SELECT id, name, competition_id FROM club WHERE short = ? AND country = \'ES\'', [l.club])[0];
      if (c) out.push({ club_id: c.id, club: c.name, kind: 'leyenda', text: l.text, source: l.source });
    }
  }
  for (const r of db.rows<{ club_id: number; n: number; name: string }>(
    `SELECT s.club_id, COUNT(DISTINCT s.season) AS n, c.name FROM player_season_stats s JOIN club c ON c.id = s.club_id
     WHERE s.player_id = ? AND s.source = 'sim' AND c.country = 'ES' GROUP BY s.club_id HAVING n >= 3`,
    [playerId],
  )) {
    if (!out.some((t) => t.club_id === r.club_id)) out.push({ club_id: r.club_id, club: r.name, kind: 'exjugador', text: `${r.n} temporadas en el club` });
  }
  return out;
}

export const tieOf = (db: Db, playerId: number, clubId: number) => tiesOf(db, playerId).find((t) => t.club_id === clubId) ?? null;
/** Rebaja de sueldo por volver a un club con el que tiene vínculo. */
export const tieSalaryF = (t: Tie | null) => (!t ? 1 : t.kind === 'leyenda' ? 0.88 : 0.95);

/** Tras cada día: a quien llega a un club con el que tiene vínculo, le sube la moral y la afición lo celebra. */
export function welcomeHome(db: Db, userClub: number | null): string[] {
  const saved = getSetting(db, 'legend.lastTransfer');
  // Primera vez (partidas anteriores): solo cuentan los fichajes a partir de ahora.
  if (saved === null) { setSetting(db, 'legend.lastTransfer', String(db.rows<{ m: number | null }>('SELECT MAX(id) AS m FROM transfer')[0]?.m ?? 0)); return []; }
  const last = Number(saved);
  const rows = db.rows<{ id: number; player_id: number; to_club: number; name: string }>(
    "SELECT t.id, t.player_id, t.to_club, p.name FROM transfer t JOIN player p ON p.id = t.player_id WHERE t.id > ? AND t.to_club IS NOT NULL AND t.kind NOT IN ('renovacion', 'cesion') ORDER BY t.id",
    [last],
  );
  if (!rows.length) return [];
  const ev: string[] = [];
  for (const r of rows) {
    const t = tieOf(db, r.player_id, r.to_club);
    if (!t) continue;
    db.exec('UPDATE player SET morale = MIN(100, morale + ?), mood_note = ? WHERE id = ?', [t.kind === 'leyenda' ? 15 : 8, `Vuelve a casa: ${t.text}`, r.player_id]);
    db.exec('UPDATE club SET fans = MIN(95, fans + ?) WHERE id = ?', [t.kind === 'leyenda' ? 2 : 0.5, r.to_club]);
    if (r.to_club === userClub) ev.push(`${r.name} vuelve a ${t.club}: ${t.text.charAt(0).toLowerCase()}${t.text.slice(1)}. La afición lo celebra y él llega con la moral por las nubes.`);
  }
  setSetting(db, 'legend.lastTransfer', String(rows[rows.length - 1]!.id));
  return ev;
}
