import { beforeAll, describe, expect, it } from 'vitest';
import sqlite3InitModule from '@sqlite.org/sqlite-wasm';
import { wrapDb } from '../src/db/adapter';
import { migrate, getSetting, type Db } from '../src/core/schema';
import { chooseClub, createUniverse, loadTeam } from '../src/core/season';
import { BUILTIN_PACK } from '../src/core/realpack';
import { simulateGame, EV, ADJ } from '../src/core/engine';
import { archetypes } from '../src/core/archetype';
import { ATTR_KEYS, type Attrs } from '../src/core/attributes';
import { actionFit, autoActions } from '../src/core/actions';
import { PASSPORT_COST, rootsOf } from '../src/core/passports';
import { nbaeDecide, nbaeFixups, nbaeHandover } from '../src/core/nbaeurope';
import { loanOptions } from '../src/core/club';
import { cashAuto, payroll, setCashAuto, settleWages } from '../src/core/market';

let db: Db;
let zar = 0;
beforeAll(async () => {
  const sqlite3 = await sqlite3InitModule();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  db = wrapDb(new (sqlite3 as any).oo1.DB(':memory:'));
  migrate(db);
  createUniverse(db, { name: 'v025', seed: 25, id: 'v025', pack: BUILTIN_PACK });
  zar = db.rows<{ id: number }>("SELECT id FROM club WHERE name LIKE '%Zaragoza%' AND competition_id = 1")[0]!.id;
  chooseClub(db, zar);
}, 400_000);

const attrsOf = (o: Partial<Attrs>) => ({ ...(Object.fromEntries(ATTR_KEYS.map((k) => [k, 60])) as unknown as Attrs), ...o });

describe('v0.25', () => {
  it('«Pívot pasador» solo para pívots; los aleros que pasan son «Alero generador»', () => {
    const wing = attrsOf({ pas: 80, vis: 80, hdl: 75, iq: 75, post: 60 });
    expect(archetypes(wing, 'PF', 203).some((a) => a.key === 'pivotpasador')).toBe(false);
    expect(archetypes(wing, 'SF', 203).some((a) => a.key === 'generador')).toBe(true);
    expect(archetypes(attrsOf({ pas: 85, vis: 85, iq: 75, post: 70 }), 'C', 211).some((a) => a.key === 'pivotpasador')).toBe(true);
  });

  it('un pívot que pasa muy bien dirige desde el codo', () => {
    const a = attrsOf({ pas: 99, vis: 94, iq: 70, sht2: 85, hdl: 80 });
    expect(autoActions(actionFit(a, 211), 'C')[0]).toBe('codo');
  });

  it('pasaportes: más caros y raíces de Cotonú fijas para cada jugador', () => {
    expect(PASSPORT_COST).toBe(300_000);
    let n = 0;
    for (let i = 1; i <= 2000; i++) if (rootsOf(i, 'US')) n++;
    expect(n).toBeGreaterThan(150);
    expect(n).toBeLessThan(350);
    expect(rootsOf(5, 'ES')).toBeNull();
    expect(rootsOf(123, 'US')).toEqual(rootsOf(123, 'US'));
  });

  it('NBA Europe: el Madrid es el Real Madrid y los clubes nuevos tienen nombre normal', () => {
    nbaeDecide(db, 2027, 1, zar);
    expect(db.rows("SELECT 1 FROM club WHERE name LIKE '%(NBA Europe)%'").length).toBe(0);
    const perm = JSON.parse(getSetting(db, 'nbae.perm')!) as { city: string; clubId: number }[];
    const rma = db.rows<{ id: number }>("SELECT id FROM club WHERE country = 'ES' AND short = 'RMA'")[0]!.id;
    expect(perm.find((p) => p.city === 'Madrid')!.clubId).toBe(rma);
    expect(db.rows<{ name: string }>('SELECT name FROM club WHERE id = ?', [perm.find((p) => p.city === 'Londres')!.clubId])[0]!.name).toBe('London Lions');
  });

  it('NBA Europe en partidas viejas: renombra y pasa la plaza al club de la ciudad', () => {
    const perm = JSON.parse(getSetting(db, 'nbae.perm')!) as { city: string; clubId: number; existing: boolean }[];
    // Simula una partida vieja: el Madrid era un club creado aparte.
    const id = Number(db.rows<{ m: number }>('SELECT MAX(id) AS m FROM club')[0]!.m) + 1;
    db.exec("INSERT INTO club (id, name, short, city, country, reputation, budget, competition_id, cash) VALUES (?, 'Madrid (NBA Europe)', 'MAD', 'Madrid', 'ES', 72, 20000000, NULL, 0)", [id]);
    perm.find((p) => p.city === 'Madrid')!.clubId = id;
    db.exec("UPDATE settings SET value = ? WHERE key = 'nbae.perm'", [JSON.stringify(perm)]);
    db.exec("DELETE FROM settings WHERE key = 'datafix.v025nbae'");
    nbaeFixups(db);
    expect(db.rows<{ name: string }>('SELECT name FROM club WHERE id = ?', [id])[0]!.name).toBe('Madrid Capital');
    nbaeHandover(db);
    const after = JSON.parse(getSetting(db, 'nbae.perm')!) as { city: string; clubId: number }[];
    expect(after.find((p) => p.city === 'Madrid')!.clubId).not.toBe(id);
  });

  it('la IA cambia de defensa durante el partido y se ve en directo', () => {
    const ids = db.rows<{ id: number }>('SELECT id FROM club WHERE competition_id = 1 LIMIT 6').map((r) => r.id);
    let teamAdj = 0;
    let defsSeen = false;
    for (let g = 0; g < 8; g++) {
      const r = simulateGame(loadTeam(db, ids[g % 6]!, 2026), loadTeam(db, ids[(g + 1) % 6]!, 2026), 300 + g, { pbp: true, timeline: true });
      teamAdj += r.pbp!.filter((e) => e[0] === EV.ADJUST && e[6]! >= ADJ.PERIM).length;
      if (r.timeline!.some((t) => t.defs)) defsSeen = true;
    }
    expect(teamAdj).toBeGreaterThan(0);
    expect(defsSeen).toBe(true);
  });

  it('flotar a un rival no rompe el partido', () => {
    const ids = db.rows<{ id: number }>('SELECT id FROM club WHERE competition_id = 1 LIMIT 2').map((r) => r.id);
    const h = loadTeam(db, ids[0]!, 2026);
    const a = loadTeam(db, ids[1]!, 2026);
    const target = a.players[0]!.id;
    const r = simulateGame({ ...h, tactics: { ...(h.tactics ?? {}), defense: { pressure: 'normal', focus: 'equilibrada', mark: null, special: { id: target, mode: 'flotar' } } } as never }, a, 9);
    expect(r.score[0] + r.score[1]).toBeGreaterThan(100);
  });

  it('cesiones también a clubes de otras ligas europeas', () => {
    const worst = db.rows<{ id: number }>('SELECT p.id FROM player p JOIN player_attributes a ON a.player_id = p.id WHERE p.club_id = ? ORDER BY a.ovr ASC LIMIT 1', [zar])[0]!.id;
    const opts = loanOptions(db, worst);
    expect(opts.length).toBeGreaterThan(0);
  });

  it('caja común: separar devuelve a la caja lo que había pasado sola', () => {
    if (!cashAuto(db)) setCashAuto(db, true);
    const pay = payroll(db, zar);
    db.exec('UPDATE club SET budget = ?, budget_extra = 0, cash = 2000000 WHERE id = ?', [pay - 300_000, zar]);
    settleWages(db);
    expect(db.rows<{ cash: number }>('SELECT cash FROM club WHERE id = ?', [zar])[0]!.cash).toBe(1_700_000);
    setCashAuto(db, false);
    const c = db.rows<{ cash: number; budget: number }>('SELECT cash, budget FROM club WHERE id = ?', [zar])[0]!;
    expect(c.cash).toBe(2_000_000);
    expect(c.budget).toBe(pay - 300_000);
    setCashAuto(db, true);
    expect(db.rows<{ cash: number }>('SELECT cash FROM club WHERE id = ?', [zar])[0]!.cash).toBe(1_700_000);
  });
});
