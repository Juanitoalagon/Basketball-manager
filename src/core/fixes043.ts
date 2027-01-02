/**
 * v0.43: arreglos de una sola vez por partida, pedidos por el usuario el 2-1-2027.
 *  - Caleb Homesley deja el Zaragoza y queda libre, y Pablo Aguilar ficha por el Granada: solo en partidas que sigan en 2026-27.
 *  - Boxin Zhao, libre en cualquier temporada: en la realidad ha firmado por el Mega de Belgrado, que no está en el juego.
 *  - Traspasos de la NBA del 3 al 31 de diciembre de 2026 que faltaban, Akobundu-Ehiogu cedido al Joventut, Jakub Schenk al
 *    Obradoiro y Amida Brimah al Hamburgo: también solo en 2026-27 y si siguen donde estaban. Porziņģis se queda libre, como pidió
 *    el usuario en su día, aunque en la realidad vaya a Washington. Tristan Vukčević, cortado por Washington, sale libre.
 *  - Augusto Lima, libre: el usuario indica que ha firmado en la Primera FEB, pero no se ha podido confirmar en qué club.
 */
import { addSource, clubByShort, freeNum, norm, release, sign } from './import1219';
import { addExtra } from './fixes037';
import { addNews } from './market';
import { type Db, getSetting, setSetting } from './schema';

export const ZHAO_SOURCE = 'FIBA y Mega Superbet (12-2026): pívot chino de 2,20 m (FIBA le da 2,15), nacido el 1-8-2010 en Pekín, del instituto de la Universidad de Tsinghua. Mundial U17 de 2026: 7,4 pts, 6,9 reb y 3,6 tapones, el máximo taponador; Copa de Asia U16 de 2025: 8,8 pts, 6,5 reb y 2,3 tapones. En la realidad, en el Mega de Belgrado, que no está en el juego: por eso sale libre';
const AGUILAR_SOURCE = 'Covirán Granada (12-2026): ala-pívot de 2,05 m y 37 años, llega del Nagasaki Velca japonés hasta final de temporada';
const LIMA_SOURCE = 'FEB y EFE (2026): pívot brasileño con pasaporte español, 2,08 m, nacido el 17-9-1991, 363 partidos en la ACB; acabó la 2025-26 en el Fuenlabrada. Nuevo club sin confirmar: sale libre';
const NBA_SOURCE = 'NBA.com, traspasos oficiales de la 2026-27 (2-1-2027)';
const KAO_SOURCE = 'acb.com (1-1-2027): cedido por el Žalgiris al Joventut hasta final de temporada; nacido el 7-10-1999';
const BRIMAH_SOURCE = 'Hamburg Towers (1-2027): firma hasta final de temporada';
const SCHENK_SOURCE = 'EFE (1-1-2027): base polaco de 32 años, 1,83 m, llega del Trefl Sopot por la lesión de Childress; 14,8 pts, 2,7 reb y 7,9 ast en 25 min en la liga polaca';
const MOODY_SOURCE = 'NBA.com (31-12-2026): llega a Washington desde Golden State en el traspaso de Anthony Davis. Escolta de 1,98 m, nacido el 31-5-2002';
const VUKCEVIC_SOURCE = 'Spotrac (31-12-2026): cortado por Washington. Pívot serbio de 2,11 m, nacido el 11-3-2003, ex del Real Madrid y del Partizan';
/** [jugador, de, a]: solo si sigue en el club de origen. */
const TRADES: [string, string, string][] = [
  ['Anthony Davis', 'WAS', 'GSW'], ['Draymond Green', 'GSW', 'WAS'],
  ['Aaron Gordon', 'DEN', 'LAC'], ['Zeke Nnaji', 'DEN', 'LAC'], ['Rui Hachimura', 'LAC', 'DEN'], ['Derrick Jones Jr.', 'LAC', 'DEN'], ['Kris Dunn', 'LAC', 'DEN'],
  ['Michael Porter Jr.', 'BKN', 'NOP'], ['Terance Mann', 'BKN', 'NOP'], ['Trey Murphy III', 'NOP', 'BKN'], ['Jordan Poole', 'NOP', 'BKN'],
  ['Jalen Green', 'PHX', 'NOP'], ['Dejounte Murray', 'NOP', 'PHX'],
];
const HOMESLEY_SOURCE = 'Casademont Zaragoza (28-12-2026): rescinde su contrato a petición del jugador';

export function applyFixesV043(db: Db): void {
  if (getSetting(db, 'datafix.v043players')) return;
  const u = db.rows<{ s: number; uc: number | null }>('SELECT game_season AS s, user_club_id AS uc FROM universe')[0];
  if (!u) return;
  setSetting(db, 'datafix.v043players', '1');
  if (getSetting(db, 'pack.custom') || !db.rows("SELECT 1 FROM player WHERE origin = 'real' LIMIT 1").length) return;
  const known = new Set(db.rows<{ name: string }>("SELECT name FROM player WHERE origin LIKE 'real%'").map((p) => norm(p.name)));
  const has = (name: string) => known.has(norm(name));
  const later = Math.max(0, u.s - 2026);
  if (!has('Boxin Zhao') && 16 + later <= 36) {
    const ovr = Math.min(80, 55 + 4 * later);
    addExtra(db, {
      row: [15, 'Boxin Zhao', 'C', 220, 'CN', 16 + later, '', ovr, null, '', null],
      birth: 2010, weight: 104, pot: Math.max(ovr + 1, 88), source: ZHAO_SOURCE, soft: true,
      // Tapón, intimidación y rebote; en ataque, lo que le dejan cerca del aro.
      set: { blk: 84, intim: 80, dreb: 66, oreb: 62, fin: 58, intd: 64, hlpd: 60, ant: 56, str: 46, jmp: 62, post: 42, offb: 46, spd: 44, agi: 44, drive: 24, perd: 36, stl: 30, pnr: 48, iq: 46, lead: 36, cons: 44, sht3: 12, sht2: 30, ft: 54, hdl: 16, pas: 30, vis: 30, cre: 18, sta: 46 },
    }, null, u.s);
  }
  if (!has('Augusto Lima') && later <= 2) {
    addExtra(db, {
      row: [0, 'Augusto Lima', 'C', 208, 'BR', 35 + later, 'NAC', 63 - 2 * later, 'PF', '', null],
      birth: 1991, weight: 104, pot: 0, source: LIMA_SOURCE, soft: true,
      set: { oreb: 74, dreb: 70, fin: 68, intd: 66, hlpd: 66, str: 70, jmp: 62, blk: 58, intim: 60, post: 50, offb: 62, pnr: 66, perd: 46, stl: 48, sht3: 8, sht2: 28, ft: 48, hdl: 22, pas: 42, vis: 42, cre: 24, drive: 40, lead: 68, exp: 82, iq: 64 },
    }, null, u.s);
  }
  if (!has('Tristan Vukčević') && later <= 12) {
    const ovr = Math.min(76, 71 + later);
    addExtra(db, {
      row: [0, 'Tristan Vukčević', 'C', 211, 'RS', 23 + later, '', ovr, 'PF', '', null],
      birth: 2003, weight: 102, pot: Math.max(ovr, 78 - later), source: VUKCEVIC_SOURCE, soft: true,
      set: { sht3: 74, sht2: 72, ft: 77, offb: 70, fin: 68, post: 62, dreb: 64, oreb: 54, intd: 56, perd: 46, hlpd: 52, blk: 60, intim: 58, str: 58, spd: 52, agi: 50, jmp: 58, hdl: 44, pas: 50, vis: 50, cre: 52, drive: 50, iq: 58, stl: 40, cons: 54 },
    }, null, u.s);
  }
  if (u.s !== 2026) return;
  const find = (name: string, short: string) => db.rows<{ id: number; club_id: number }>('SELECT p.id, p.club_id FROM player p JOIN club c ON c.id = p.club_id WHERE p.name = ? AND c.short = ? AND p.retired = 0', [name, short])[0];
  const log = (id: number, from: number | null, to: number | null, kind: string) => db.exec('INSERT INTO transfer (season, day, player_id, from_club, to_club, fee, salary, until, kind) VALUES (2026,(SELECT game_day FROM universe),?,?,?,0,NULL,NULL,?)', [id, from, to, kind]);
  // NBA: cambian de equipo con el contrato que tienen.
  const deals = TRADES.map(([name, a, b]) => ({ p: find(name, a), to: clubByShort(db, b) })).filter((x) => x.p && x.to);
  for (const { p, to } of deals) {
    db.exec('UPDATE player SET club_id = ?, number = ? WHERE id = ?', [to!.id, freeNum(db, to!.id), p!.id]);
    db.exec('UPDATE contract SET club_id = ? WHERE player_id = ?', [to!.id, p!.id]);
    db.exec('DELETE FROM lineup WHERE player_id = ?', [p!.id]);
    log(p!.id, p!.club_id, to!.id, 'intercambio');
    addSource(db, p!.id, NBA_SOURCE);
  }
  const gill = find('Anthony Gill', 'WAS');
  if (gill) { release(db, gill.id); log(gill.id, gill.club_id, null, 'rescision'); addSource(db, gill.id, 'Spotrac (31-12-2026): cortado por Washington'); }
  const was = clubByShort(db, 'WAS');
  if (was && !has('Moses Moody')) {
    addExtra(db, {
      row: [0, 'Moses Moody', 'SG', 198, 'US', 24, '', 74, 'SF', '', null],
      birth: 2002, weight: 96, pot: 78, source: MOODY_SOURCE, soft: true,
      set: { sht3: 80, sht2: 72, ft: 82, offb: 76, perd: 74, hlpd: 68, fin: 68, drive: 62, hdl: 58, pas: 52, vis: 52, cre: 56, stl: 62, dreb: 52, ant: 66, intd: 54, post: 42, str: 62, spd: 68, agi: 68, jmp: 66 },
    }, was.id, u.s);
    sign(db, db.rows<{ id: number }>("SELECT id FROM player WHERE name = 'Moses Moody' ORDER BY id DESC LIMIT 1")[0]!.id, was.id, u.s, u.s + 1);
  }
  // Europa.
  const kao = find('Kaodirichi Akobundu-Ehiogu', 'ZAL'), jov = clubByShort(db, 'JOV');
  if (kao && jov && jov.id !== u.uc && kao.club_id !== u.uc) {
    db.exec('UPDATE player SET birth_year = 1999, club_id = ?, number = ? WHERE id = ?', [jov.id, freeNum(db, jov.id), kao.id]);
    db.exec('INSERT OR REPLACE INTO loan (player_id, owner_id, club_id, season, share, day) VALUES (?,?,?,?,0.5,(SELECT game_day FROM universe))', [kao.id, kao.club_id, jov.id, u.s]);
    db.exec('DELETE FROM lineup WHERE player_id = ?', [kao.id]);
    log(kao.id, kao.club_id, jov.id, 'cesion');
    addSource(db, kao.id, KAO_SOURCE);
  }
  const bri = find('Amida Brimah', 'GRA'), ham = clubByShort(db, 'HAM');
  if (bri && ham && ham.id !== u.uc && bri.club_id !== u.uc) {
    const from = bri.club_id;
    release(db, bri.id);
    db.exec('UPDATE player SET club_id = ?, number = ? WHERE id = ?', [ham.id, freeNum(db, ham.id, 14), bri.id]);
    sign(db, bri.id, ham.id, u.s);
    log(bri.id, from, ham.id, 'libre');
    addSource(db, bri.id, BRIMAH_SOURCE);
  }
  if (!has('Jakub Schenk')) {
    const obr = clubByShort(db, 'OBR');
    const to = obr && obr.id !== u.uc ? obr.id : null;
    addExtra(db, {
      row: [0, 'Jakub Schenk', 'PG', 183, 'PL', 32, '', 70, null, '', { p: 23.7, r: 4.3, a: 12.6, s: 1.6, b: 0, t3: null, ft: null, w: 0.5 }],
      birth: 1994, weight: 80, pot: 0, source: SCHENK_SOURCE, soft: true,
      set: { pas: 80, vis: 80, hdl: 78, sht3: 74, sht2: 70, ft: 80, drive: 70, cre: 72, offb: 62, fin: 58, perd: 62, stl: 62, ant: 64, pnr: 60, hlpd: 56, intd: 28, post: 24, blk: 12, intim: 20, dreb: 42, oreb: 22, str: 50, spd: 66, agi: 66, jmp: 48, iq: 74, lead: 74, exp: 76 },
    }, to, u.s);
    if (to) sign(db, db.rows<{ id: number }>("SELECT id FROM player WHERE name = 'Jakub Schenk' ORDER BY id DESC LIMIT 1")[0]!.id, to, u.s);
  }
  const gone = db.rows<{ id: number; club_id: number }>("SELECT p.id, p.club_id FROM player p JOIN club c ON c.id = p.club_id WHERE p.name = 'Caleb Homesley' AND c.short = 'ZAR' AND p.retired = 0")[0];
  if (gone) {
    release(db, gone.id);
    db.exec("INSERT INTO transfer (season, day, player_id, from_club, to_club, fee, salary, until, kind) VALUES (2026,(SELECT game_day FROM universe),?,?,NULL,0,NULL,NULL,'rescision')", [gone.id, gone.club_id]);
    addSource(db, gone.id, HOMESLEY_SOURCE);
    if (gone.club_id === u.uc) addNews(db, 'contrato', 'Mercado real: Caleb Homesley rescinde su contrato con el club y queda libre.', u.uc, gone.id);
  }
  if (!has('Pablo Aguilar')) {
    const club = clubByShort(db, 'GRA');
    const to = club && club.id !== u.uc ? club.id : null; // a tu club no se le mete a nadie: si es el tuyo, queda libre
    addExtra(db, {
      row: [13, 'Pablo Aguilar', 'PF', 205, 'ES', 37, '', 66, null, '', null],
      birth: 1989, weight: 100, pot: 0, source: AGUILAR_SOURCE, soft: true,
      set: { sht3: 76, sht2: 68, ft: 76, offb: 72, dreb: 66, oreb: 50, intd: 60, perd: 52, hlpd: 64, post: 56, fin: 60, pas: 56, vis: 58, hdl: 42, drive: 44, cre: 46, str: 64, spd: 46, agi: 46, jmp: 44, blk: 40, stl: 48, exp: 88, iq: 74, lead: 76, cons: 70, sta: 56 },
    }, to, u.s);
    const id = db.rows<{ id: number }>("SELECT id FROM player WHERE name = 'Pablo Aguilar' ORDER BY id DESC LIMIT 1")[0]!.id;
    if (to) sign(db, id, to, u.s);
    addSource(db, id, AGUILAR_SOURCE);
  }
}
