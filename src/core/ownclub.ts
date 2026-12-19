/**
 * v0.30: crear tu propio club desde cero (solo al empezar la partida, antes de elegir club).
 *
 * Tu club ocupa la plaza del club más flojo de la liga elegida que no juegue en Europa: ese club desaparece y sus
 * jugadores quedan como agentes libres. Empiezas con lo justo:
 *  - 12 jugadores generados (2 por puesto y 2 más), casi todos españoles (por el cupo), de 19 a 31 años:
 *    media de unos 55 en la Primera FEB y de unos 61 en la ACB; algunos jóvenes con margen.
 *  - Presupuesto = sueldos × 1,15; caja 300.000 €; pabellón nivel 1, palcos 0, instalaciones 1, cantera 1.
 *  - Reputación 30 (FEB) o 42 (ACB) y afición 50.
 * A partir de ahí, crecer: resultados, ascensos, obras y fichajes.
 */
import { type Db, bumpRevision, transaction, setSetting } from './schema';
import { type Pos, generatePlayer, overall } from './attributes';
import { insertPlayer, getUniverse } from './season';
import { askSalary, type MarketResult } from './market';
import { makeName } from './names';
import { Rng, mixSeed } from './rng';
import { setBudgetAnchor } from './market';

export interface OwnClubInput { name: string; short: string; city: string; colors: [string, string]; league: 1 | 2 }

const HEX = /^#[0-9a-fA-F]{6}$/;

export function ownClubCandidates(db: Db, league: 1 | 2) {
  const season = getUniverse(db)!.game_season;
  return db.rows<{ id: number; name: string; level: number }>(
    `SELECT c.id, c.name, (SELECT AVG(ovr) FROM (SELECT a.ovr FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ?
        WHERE p.club_id = c.id AND p.retired = 0 ORDER BY a.ovr DESC LIMIT 8)) AS level
     FROM club c WHERE c.competition_id = ? AND NOT EXISTS (SELECT 1 FROM comp_group g WHERE g.club_id = c.id AND g.season = ?)
     ORDER BY level ASC`,
    [season, league, season],
  );
}

export function createOwnClub(db: Db, inp: OwnClubInput): MarketResult & { clubId?: number; replaced?: string } {
  const u = getUniverse(db);
  if (!u) return { ok: false, message: 'No hay partida.' };
  if (u.user_club_id) return { ok: false, message: 'Solo se puede crear un club al empezar la partida, antes de elegir club.' };
  const name = inp.name.trim();
  const short = inp.short.trim().toUpperCase();
  const city = inp.city.trim();
  if (name.length < 3 || name.length > 40) return { ok: false, message: 'El nombre debe tener entre 3 y 40 letras.' };
  if (!/^[A-Z0-9]{3}$/.test(short)) return { ok: false, message: 'La abreviatura son 3 letras o números (por ejemplo, ALC).' };
  if (city.length < 2 || city.length > 40) return { ok: false, message: 'Escribe la ciudad de la sede.' };
  if (db.rows('SELECT 1 FROM club WHERE short = ? OR name = ?', [short, name]).length) return { ok: false, message: 'Ya hay un club con ese nombre o esa abreviatura.' };
  const colors = inp.colors.map((c) => (HEX.test(c) ? c : '#ffffff'));
  const target = ownClubCandidates(db, inp.league)[0];
  if (!target) return { ok: false, message: 'No hay plaza libre en esa liga.' };
  const season = u.game_season;
  const rng = new Rng(mixSeed(u.seed, 4242 + target.id));
  const replaced = target.name;
  const id = target.id;
  transaction(db, () => {
    // El club que se va: sus jugadores, libres.
    for (const t of ['lineup', 'precontract', 'promise', 'player_training', 'player_tendency']) db.exec(`DELETE FROM ${t} WHERE player_id IN (SELECT id FROM player WHERE club_id = ?)`, [id]);
    db.exec('DELETE FROM loan WHERE club_id = ? OR owner_id = ?', [id, id]);
    db.exec('DELETE FROM contract WHERE club_id = ?', [id]);
    db.exec('UPDATE player SET club_id = NULL, number = NULL WHERE club_id = ?', [id]);
    db.exec('UPDATE player SET youth = 0 WHERE youth = ?', [id]);
    for (const t of ['retired_number', 'tactic_preset', 'lineup_unit']) db.exec(`DELETE FROM ${t} WHERE club_id = ?`, [id]);
    db.exec('DELETE FROM tactics WHERE club_id = ?', [id]);
    // Tu club.
    db.exec(
      `UPDATE club SET name = ?, base_name = ?, short = ?, city = ?, country = 'ES', colors = ?, reputation = ?, cash = 300000, budget_extra = 0, gate = 0,
         arena = 1, vip = 0, fans = 50, facilities = 1, academy = 1, scouting = 1, staff = NULL, chemistry = 50, confidence = 60, ticket = 'auto',
         training = '{"focus":"equilibrado","intensity":"normal"}' WHERE id = ?`,
      [name, name, short, city, JSON.stringify([colors[0], colors[1], '#ffffff']), inp.league === 1 ? 42 : 30, id],
    );
    // 12 jugadores de base.
    const used = new Set(db.rows<{ name: string }>('SELECT name FROM player').map((p) => p.name));
    const POS: Pos[] = ['PG', 'PG', 'SG', 'SG', 'SF', 'SF', 'PF', 'PF', 'C', 'C', 'SG', 'PF'];
    const ages = [19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 30, 31];
    const base = inp.league === 1 ? 61 : 55;
    let pay = 0;
    POS.forEach((pos, i) => {
      const age = ages[(i * 5) % ages.length]!;
      const nat = i < 10 ? 'ES' : 'US';
      const quality = base + Math.round((rng.next() - 0.5) * 6) + (age <= 21 ? -3 : 0);
      const np = generatePlayer(rng, { pos, quality, age, season, nationality: nat, name: makeName(rng, nat, used) });
      if (age <= 22) { np.potential = Math.max(np.potential, quality + 8 + rng.int(0, 8)); np.potentialEst = Math.max(np.potentialEst, np.potential - 2); }
      const pid = insertPlayer(db, np, id, i + 4, season);
      const ovr = overall(np.attrs, pos, np.heightCm);
      const salary = Math.max(40_000, askSalary({ ovr, age, potential_est: np.potentialEst, morale: 70 }));
      pay += salary;
      db.exec('INSERT OR REPLACE INTO contract (player_id, club_id, salary, until) VALUES (?,?,?,?)', [pid, id, salary, season + (age <= 23 ? 2 : 1)]);
    });
    const budget = Math.round((pay * 1.15) / 50_000) * 50_000;
    db.exec('UPDATE club SET budget = ? WHERE id = ?', [budget, id]);
    setBudgetAnchor(db, id, budget);
    setSetting(db, 'ownclub', JSON.stringify({ id, replaced, season }));
    bumpRevision(db);
  });
  return { ok: true, message: `${name} nace en ${city} y ocupa la plaza de ${replaced}.`, clubId: id, replaced };
}
