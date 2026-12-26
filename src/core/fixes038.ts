/** v0.38: James Nnaji, agente libre a petición del usuario. */
import { getSetting, setSetting, type Db } from './schema';
import { addExtra } from './fixes037';

export const NNAJI_SOURCE = 'Wikipedia, Yahoo Sports y Sports Illustrated (12-2026): pívot nigeriano de 2,13 m y 113 kg, nacido el 14-8-2004; n.º 31 del draft de 2023. Barcelona 2020-25 (4,3 pts y 2,6 reb en 10,5 min en la ACB 2022-23), Girona, Merkezefendi y Baylor (1,4 pts y 2,1 reb en 18 partidos en 2025-26). En la realidad está en la universidad de George Mason, que no está en el juego; aquí sale libre. Media y potencial estimados';

export function addPlayersV038(db: Db): void {
  if (getSetting(db, 'datafix.v038players')) return;
  const s = db.rows<{ s: number }>('SELECT game_season AS s FROM universe')[0]?.s;
  if (s === undefined) return;
  setSetting(db, 'datafix.v038players', '1');
  if (!db.rows("SELECT 1 FROM player WHERE origin = 'real' LIMIT 1").length) return; // mundo inventado
  if (db.rows("SELECT 1 FROM player WHERE name LIKE 'James Nnaji'").length) return;
  const later = Math.max(0, s - 2026);
  if (22 + later > 36) return;
  // De suplente de la ACB hacia abajo: mucho cuerpo y mucho por pulir. Con los años madura algo, pero sigue sin asentarse.
  addExtra(db, {
    row: [46, 'James Nnaji', 'C', 213, 'NG', 22 + later, '', Math.min(66, 60 + Math.round(1.3 * later)), null, '', { p: 9, r: 7, a: 0.7, s: 0.6, b: 1.6, t3: null, ft: null, w: 0.4 }],
    birth: 2004, weight: 113, pot: Math.max(68, 73 - later), source: NNAJI_SOURCE,
    set: { str: 84, jmp: 80, blk: 74, intim: 72, oreb: 74, fin: 66, post: 46, sht3: 6, sht2: 24, ft: 42, hdl: 16, pas: 24, vis: 22, cre: 26, iq: 38, disc: 34, cons: 34, exp: 34, spd: 50, agi: 50, perd: 34, sta: 56 },
  }, null, s);
}
