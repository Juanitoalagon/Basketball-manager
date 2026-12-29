/**
 * v0.41: arreglos de una sola vez por partida.
 *  - Nacionalidad: en las partidas que ya habían pasado de 2026-27 cuando llegó la 0.39, los universitarios de fuera de
 *    EE. UU. seguían como estadounidenses (Izan Almansa salía como extracomunitario). Se corrige en cualquier temporada.
 *  - Jugadores pedidos por el usuario (28-12-2026): Ismaila Diagne, libre (su universidad, San Francisco, no está en el
 *    juego); Shannon Evans, al Burgos; Nelson Weidemann, al Lleida; y Amida Brimah, al Granada. Los tres últimos, solo en
 *    partidas que sigan en 2026-27. Nunca se le mete a nadie a tu club: si es el tuyo, queda libre.
 */
import { addSource, clubByShort, norm, sign } from './import1219';
import { type Extra, addExtra } from './fixes037';
import { cupoOf } from './names';
import { type Db, getSetting, setSetting } from './schema';
import { NCAA_REAL_V027 } from '../data/acb2026';
import { NCAA_BIRTH_V039 } from '../data/rosters039';

export function fixNationalityV041(db: Db): number {
  if (getSetting(db, 'datafix.v041nat')) return 0;
  setSetting(db, 'datafix.v041nat', '1');
  if (getSetting(db, 'pack.custom')) return 0;
  const nat = new Map<string, string>(Object.entries(NCAA_BIRTH_V039).map(([n, c]) => [norm(n), c]));
  for (const r of NCAA_REAL_V027) if (r[4] !== 'US' && !nat.has(norm(r[1]))) nat.set(norm(r[1]), r[4]);
  let n = 0;
  for (const p of db.rows<{ id: number; name: string; nationality: string; ext_ids: string | null; estimated: string | null }>("SELECT id, name, nationality, ext_ids, estimated FROM player WHERE origin LIKE 'real%' AND (nationality = 'US' OR nationality LIKE 'US+%')")) {
    const c = nat.get(norm(p.name));
    const est = (p.estimated ? JSON.parse(p.estimated) : []) as string[];
    if (!c || c === 'US' || !est.includes('nacionalidad')) continue;
    const forced = p.nationality.split('+')[1];
    const next = forced && cupoOf(c) === 'EXT' ? `${c}+${forced}` : c;
    const ext = (p.ext_ids ? JSON.parse(p.ext_ids) : {}) as Record<string, unknown>;
    db.exec('UPDATE player SET nationality = ?, ext_ids = ?, estimated = ? WHERE id = ?', [next, JSON.stringify({ ...ext, cupo: cupoOf(next) }), JSON.stringify(est.filter((x) => x !== 'nacionalidad')), p.id]);
    n++;
  }
  return n;
}

export const DIAGNE_SOURCE = 'Universidad de San Francisco (usfdons.com), Proballers y ESPN (12-2026): 2,11 m, senegalés nacido en diciembre de 2006, ex del Real Madrid y de Gonzaga; 2026-27 con San Francisco: 14 partidos, 8,6 pts, 7,6 reb y 1,9 tapones en 25,5 min. Su universidad no está en el juego: sale libre';
const EVANS_SOURCE = 'Wikipedia y Proballers (12-2026): 1,85 m, nacido el 19-7-1994, internacional con Guinea; ficha por el San Pablo Burgos el 20-11-2026: 9,8 pts, 3,2 reb y 4,4 ast en 25 min en sus 5 primeros partidos';
const WEIDEMANN_SOURCE = 'acb.com y EFE (6-12-2026): base alemán de 1,91 m, nacido el 25-3-1999, ficha por el Lleida hasta final de temporada; 7,4 pts y 2,8 ast en 5 partidos con el Rasta Vechta';
const BRIMAH_SOURCE = 'Flashscore y Canal Sur (ficha del jugador: 2,13 m, nacido el 11-2-1994, ghanés). En el Granada por indicación del usuario (28-12-2026)';

export function addPlayersV041(db: Db): void {
  if (getSetting(db, 'datafix.v041players')) return;
  const u = db.rows<{ s: number; uc: number | null }>('SELECT game_season AS s, user_club_id AS uc FROM universe')[0];
  if (!u) return;
  setSetting(db, 'datafix.v041players', '1');
  if (getSetting(db, 'pack.custom') || !db.rows("SELECT 1 FROM player WHERE origin = 'real' LIMIT 1").length) return; // mundo inventado o plantillas propias
  const known = new Set(db.rows<{ name: string }>("SELECT name FROM player WHERE origin LIKE 'real%'").map((p) => norm(p.name)));
  const has = (name: string) => known.has(norm(name));
  const later = Math.max(0, u.s - 2026);
  if (!has('Ismaila Diagne') && 20 + later <= 36) {
    addExtra(db, {
      row: [12, 'Ismaila Diagne', 'C', 211, 'SN', 20 + later, '', Math.min(72, 63 + 2 * later), null, '', { p: 12.1, r: 10.8, a: 1.3, s: 0.9, b: 2.7, t3: null, ft: null, w: 0.6 }],
      birth: 2006, weight: 108, pot: Math.max(74, 75 - later), source: DIAGNE_SOURCE, soft: true,
      // Aro, rebote y tapones; sin tiro y flojo desde el tiro libre.
      set: { blk: 80, intim: 78, dreb: 80, oreb: 75, fin: 73, str: 76, post: 54, intd: 75, hlpd: 66, offb: 58, jmp: 74, spd: 50, drive: 40, perd: 38, stl: 34, pnr: 58, ant: 54, lead: 42, iq: 48, cons: 50, sht3: 6, sht2: 24, ft: 46, hdl: 18, pas: 32, vis: 30, cre: 34 },
    }, null, u.s);
  }
  if (u.s !== 2026) return;
  const place = (short: string, x: Extra) => {
    const name = x.row[1];
    if (has(name)) return;
    const club = clubByShort(db, short);
    const mine = !club || club.id === u.uc;
    addExtra(db, x, mine ? null : club.id, u.s);
    const id = db.rows<{ id: number }>('SELECT id FROM player WHERE name = ? ORDER BY id DESC LIMIT 1', [name])[0]!.id;
    if (!mine) sign(db, id, club.id, u.s);
    addSource(db, id, x.source);
  };
  place('BUR', {
    row: [0, 'Shannon Evans', 'PG', 185, 'GN', 32, '', 71, 'SG', '', { p: 14, r: 4.6, a: 6.3, s: 1.1, b: 0, t3: 0.35, ft: 0.83, w: 0.5 }],
    birth: 1994, weight: 80, pot: 0, source: EVANS_SOURCE, soft: true, set: { pas: 81, vis: 81, hdl: 82, ft: 82, sht3: 74, sht2: 72, drive: 78, fin: 66, cre: 80, offb: 64, perd: 58, ant: 62, stl: 66, pnr: 56, hlpd: 52, intd: 26, blk: 12, post: 20, intim: 22, spd: 76, agi: 76, sta: 62, iq: 74, lead: 66, cons: 60, exp: 80 },
  });
  place('ILE', {
    row: [0, 'Nelson Weidemann', 'PG', 191, 'DE', 27, '', 64, 'SG', '', null],
    birth: 1999, weight: 85, pot: 0, source: WEIDEMANN_SOURCE, soft: true, set: { pas: 68, vis: 68, hdl: 70, sht3: 71, sht2: 63, ft: 72, drive: 66, fin: 60, cre: 63, offb: 62, perd: 66, ant: 62, stl: 63, pnr: 63, hlpd: 60, intd: 34, blk: 20, post: 28, intim: 30, spd: 70, agi: 70, iq: 60 },
  });
  place('GRA', {
    row: [0, 'Amida Brimah', 'C', 213, 'GH', 32, '', 60, null, '', null],
    birth: 1994, weight: 104, pot: 0, source: BRIMAH_SOURCE, soft: true, set: { blk: 80, intim: 76, fin: 72, jmp: 74, oreb: 64, dreb: 62, intd: 70, hlpd: 66, str: 62, post: 40, offb: 56, perd: 36, stl: 34, pnr: 56, sht3: 5, sht2: 20, ft: 50, cre: 24, hdl: 14, pas: 30, vis: 30, spd: 48, sta: 46, exp: 74 },
  });
}
