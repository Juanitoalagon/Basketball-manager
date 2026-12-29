/**
 * v0.37: arreglos de una sola vez por partida.
 *  - Medias fijas por puesto (attributes.ts): la fórmula cambia un poco; a quien le cambiaría la media en su puesto se le
 *    ajustan los atributos lo justo para que se quede con la que tenía.
 *  - Dos jugadores pedidos por el usuario: Kristaps Porziņģis, agente libre, y Olivier Rioux, universitario.
 */
import { ATTR_KEYS, type Attrs, type Pos, nudgeOverall, overall } from './attributes';
import { refit } from './worldscale';
import { NCAA } from './leagues';
import { Rng } from './rng';
import { freeNumber } from './season';
import { type Db, getSetting, setSetting } from './schema';
import { insertRealRoster } from './realpack';
import type { RealRow } from '../data/acb2026';

export function keepRatingsV037(db: Db): number {
  if (getSetting(db, 'datafix.v037ovr')) return 0;
  const s = db.rows<{ s: number }>('SELECT game_season AS s FROM universe')[0]?.s;
  if (s === undefined) return 0;
  setSetting(db, 'datafix.v037ovr', '1');
  let n = 0;
  const sql = `UPDATE player_attributes SET ${ATTR_KEYS.map((k) => `${k} = ?`).join(', ')} WHERE player_id = ? AND season = ?`;
  for (const r of db.rows<Record<string, number | string>>('SELECT p.id AS pid, p.pos1, p.height_cm, a.* FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ? WHERE p.retired <> 1', [s])) {
    const pos = r.pos1 as Pos;
    const h = Number(r.height_cm);
    const want = Number(r.ovr);
    let a = Object.fromEntries(ATTR_KEYS.map((k) => [k, Number(r[k])])) as Attrs;
    let now = overall(a, pos, h);
    // Una diferencia grande no viene de este cambio (partidas muy antiguas): se deja como está.
    if (now === want || Math.abs(now - want) > 8) continue;
    for (let i = 0; i < 12 && now !== want; i++) {
      const next = nudgeOverall(a, pos, h, now < want ? 1 : -1);
      const v = overall(next, pos, h);
      if (Math.abs(v - want) >= Math.abs(now - want)) break;
      a = next;
      now = v;
    }
    db.exec(sql, [...ATTR_KEYS.map((k) => a[k]), Number(r.pid), s]);
    n++;
  }
  return n;
}

export const PORZINGIS_SOURCE = 'RealGM, ESPN y StatMuse (12-2026): 2,18 m, 109 kg, nacido el 2-8-1995; 2025-26 con los Hawks y los Warriors: 32 partidos, 16,7 pts, 5,2 reb y 1,2 tapones en 24 min, 33,8 % en triples y 84,2 % en libres. En la realidad sigue con contrato en Golden State, pero lleva apartado toda la 2026-27 por enfermedad y no hay fecha de vuelta; en el juego sale libre por decisión del usuario';
export const RIOUX_SOURCE = 'Sports Reference y RealGM (12-2026): 2,36 m, 138 kg, nacido el 2-2-2006 en Terrebonne (Canadá); 2026-27: 10 partidos, 8,7 pts, 8,5 reb y 1,2 tapones en 18,6 min, 63,8 % en tiros y 48,1 % en libres. En la realidad juega en UC Irvine, que no está en el juego; aquí va a Florida, donde estuvo hasta la primavera de 2026';

export type Extra = { row: RealRow; birth: number; weight: number; set: Partial<Attrs>; pot: number; source: string; /** v0.41: el perfil es una orientación: se sube o baja entero hasta llegar a la media (solo se respetan los valores muy bajos). */ soft?: boolean };
export function addExtra(db: Db, x: Extra, clubId: number | null, season: number): void {
  const [, name, pos, h, , , , target] = x.row;
  insertRealRoster(db, new Rng(0x2512 + x.birth), clubId, [x.row], season, new Set(), x.source);
  const id = db.rows<{ id: number }>('SELECT id FROM player WHERE name = ? ORDER BY id DESC LIMIT 1', [name])[0]!.id;
  const row = db.rows<Record<string, number>>('SELECT * FROM player_attributes WHERE player_id = ? AND season = ?', [id, season])[0]!;
  const base = { ...(Object.fromEntries(ATTR_KEYS.map((k) => [k, row[k]!])) as Attrs), ...x.set };
  const a = refit(base, pos, h, target, new Set(Object.entries(x.set).filter(([, v]) => !x.soft || v! <= 30).map(([k]) => k)));
  const o = overall(a, pos, h);
  db.exec(`UPDATE player_attributes SET ${ATTR_KEYS.map((k) => `${k} = ?`).join(', ')}, ovr = ? WHERE player_id = ? AND season = ?`, [...ATTR_KEYS.map((k) => a[k]), o, id, season]);
  const pot = Math.max(o, x.pot);
  const est = JSON.stringify(['media', 'atributos', 'potencial', 'envergadura', 'mano', 'dorsal']);
  db.exec('UPDATE player SET birth_year = ?, weight_kg = ?, potential = ?, potential_est = ?, estimated = ? WHERE id = ?', [x.birth, x.weight, pot, pot, est, id]);
  if (clubId !== null) {
    const nums = new Set(db.rows<{ number: number }>('SELECT number FROM player WHERE club_id = ? AND number IS NOT NULL AND id <> ?', [clubId, id]).map((r) => r.number));
    db.exec('UPDATE player SET number = ? WHERE id = ?', [freeNumber(new Rng(id), nums), id]);
  }
}

export function addPlayersV037(db: Db): void {
  if (getSetting(db, 'datafix.v037players')) return;
  const s = db.rows<{ s: number }>('SELECT game_season AS s FROM universe')[0]?.s;
  if (s === undefined) return;
  setSetting(db, 'datafix.v037players', '1');
  if (!db.rows("SELECT 1 FROM player WHERE origin = 'real' LIMIT 1").length) return; // mundo inventado
  const later = Math.max(0, s - 2026);
  const has = (like: string) => db.rows('SELECT 1 FROM player WHERE name LIKE ?', [like]).length > 0;
  // Porziņģis: 78 en 2026-27 (como otros pívots tiradores de la NBA de su producción) y un punto menos por año.
  if (!has('Kristaps Porzi%') && 31 + later <= 38) {
    addExtra(db, {
      row: [7, 'Kristaps Porziņģis', 'C', 218, 'LV', 31 + later, '', 78 - later, 'PF', '', { p: 20.9, r: 6.5, a: 3.1, s: 0.75, b: 1.5, t3: 0.338, ft: 0.842, w: 0.8 }],
      birth: 1995, weight: 109, pot: 0, source: PORZINGIS_SOURCE,
      // Tirador de 2,18 que tapona; el fondo físico, muy bajo (lleva dos años parando por lo mismo).
      set: { sht3: 79, sht2: 81, ft: 84, blk: 84, intim: 84, sta: 38, cons: 52, dreb: 72, oreb: 58, intd: 76, str: 64 },
    }, null, s);
  }
  // Rioux: universitario hasta los 23. En partidas más avanzadas ya ha acabado y sale libre.
  if (!has('Oliv% Rioux')) {
    const ncaa = db.rows<{ id: number }>("SELECT id FROM club WHERE competition_id = ? ORDER BY name <> 'Florida', id LIMIT 1", [NCAA])[0]?.id ?? null;
    const student = s <= 2028 && ncaa !== null;
    if (s <= 2036) {
      addExtra(db, {
        row: [22, 'Olivier Rioux', 'C', 236, 'CA', 20 + later, '', Math.min(73, 62 + 3 * later), null, '', { p: 14, r: 13.7, a: 1.1, s: 0, b: 1.9, t3: null, ft: 0.481, w: 0.6 }],
        birth: 2006, weight: 138, pot: 75, source: RIOUX_SOURCE,
        // Lo que se ve en sus números y en su cuerpo: domina el aro y el rebote, y le cuesta correr y aguantar en pista.
        set: { spd: 22, agi: 22, jmp: 34, sta: 36, sht3: 8, ft: 46, stl: 18, perd: 18, hdl: 18, cre: 38, iq: 48, lead: 48, ant: 40 },
      }, student ? ncaa : null, s);
    }
  }
}
