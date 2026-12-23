import { beforeAll, describe, expect, it } from 'vitest';
import sqlite3InitModule from '@sqlite.org/sqlite-wasm';
import { wrapDb } from '../src/db/adapter';
import { migrate, type Db, getSetting, setSetting } from '../src/core/schema';
import { chooseClub, createUniverse } from '../src/core/season';
import { BUILTIN_PACK } from '../src/core/realpack';
import { seasonCalendar } from '../src/core/calendar';
import { scheduleEuropeV3 } from '../src/core/europe';
import { NBAE, meritCandidates, nbaeDecide, nbaeMembers, nbaeSetup } from '../src/core/nbaeurope';
import { budgetAnchor, growAnchor } from '../src/core/market';
import { appealMoney, appealOf, clubMarketing } from '../src/core/marketing';

let db: Db;
let zar = 0;
const one = (sql: string, p: unknown[] = []) => Number(Object.values(db.rows<Record<string, unknown>>(sql, p)[0] ?? {})[0] ?? 0);
beforeAll(async () => {
  const sqlite3 = await sqlite3InitModule();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  db = wrapDb(new (sqlite3 as any).oo1.DB(':memory:'));
  migrate(db);
  createUniverse(db, { name: 'v021', seed: 21, id: 'v021', pack: BUILTIN_PACK });
  zar = db.rows<{ id: number }>("SELECT id FROM club WHERE name LIKE '%Zaragoza%' AND competition_id = 1")[0]!.id;
  chooseClub(db, zar);
}, 400_000);

describe('v0.21', () => {
  it('perlas reales de la cantera, con su fuente', () => {
    const d = db.rows<{ youth: number; origin: string; height_cm: number; ext_ids: string }>("SELECT youth, origin, height_cm, ext_ids FROM player WHERE name = 'Mohamed Dabone'")[0]!;
    expect(d.origin).toBe('real');
    expect(d.youth).toBe(one("SELECT id FROM club WHERE short = 'FCB' AND country = 'ES'"));
    expect(d.height_cm).toBe(210);
    expect(d.ext_ids).toMatch(/Wikipedia/);
    expect(one("SELECT COUNT(*) FROM player WHERE name IN ('Pablo Mera', 'Gunars Grinvalds') AND youth > 0")).toBe(2);
  });
  it('el tamaño natural del presupuesto crece si el club gana y juega en Europa', () => {
    const c = db.rows<{ id: number; budget: number }>('SELECT id, budget FROM club WHERE id = ?', [zar])[0]!;
    const a0 = budgetAnchor(db, c.id, c.budget);
    db.exec("INSERT INTO game (season, competition_id, stage, day, home_id, away_id, home_pts, away_pts, seed, engine_version, status) VALUES (2026, 4, 'grupos', 1, ?, ?, 90, 70, 1, 'x', 'jugado')", [c.id, c.id + 1]);
    growAnchor(db, c.id, 2026, c.budget);
    expect(budgetAnchor(db, c.id, c.budget)).toBeGreaterThan(a0);
  });
  it('el campeón de la EuroCup sube a la EuroLeague; tu elección cuenta', () => {
    const ec = db.rows<{ id: number }>("SELECT id FROM club WHERE competition_id = 1 AND short NOT IN ('RMA', 'FCB', 'BAS', 'VBC') AND id <> ? LIMIT 1", [zar])[0]!.id;
    db.exec('INSERT OR REPLACE INTO season_result (season, competition_id, champion_id) VALUES (2026, 5, ?)', [ec]);
    setSetting(db, 'euro.choice.2027', '6');
    scheduleEuropeV3(db, 2027, 21, []);
    expect(one('SELECT competition_id FROM comp_group WHERE season = 2027 AND club_id = ?', [ec])).toBe(4);
    expect(one('SELECT competition_id FROM comp_group WHERE season = 2027 AND club_id = ?', [zar])).toBe(6);
    expect(one('SELECT COUNT(*) FROM comp_group WHERE season = 2027 AND competition_id = 4')).toBe(20);
  });
  it('NBA Europe: calendario, 12 permanentes, 4 por méritos y fuera de la EuroLeague', () => {
    const cal = seasonCalendar(2030);
    expect(cal.v3![NBAE]!.groups.filter(Boolean).length).toBe(30);
    expect(cal.v3![NBAE]!.ko.length).toBe(3);
    expect(seasonCalendar(2026).v3![NBAE]).toBeUndefined();
    const ev = nbaeDecide(db, 2029, 21, zar);
    expect(ev[0]).toMatch(/NBA Europe/);
    expect((JSON.parse(getSetting(db, 'nbae.perm')!) as unknown[]).length).toBe(12);
    const bcl = db.rows<{ id: number }>("SELECT id FROM club WHERE country <> 'ES' AND competition_id IS NULL AND name NOT LIKE '%NBA Europe%' LIMIT 1")[0]!.id;
    db.exec('INSERT OR REPLACE INTO season_result (season, competition_id, champion_id) VALUES (2029, 6, ?)', [bcl]);
    db.exec('INSERT OR REPLACE INTO season_result (season, competition_id, champion_id) VALUES (2029, 1, ?)', [zar]);
    expect(meritCandidates(db, 2029).some((m) => m.clubId === zar)).toBe(true);
    nbaeSetup(db, 2030, zar);
    const m = nbaeMembers(db, 2030);
    expect(m.length).toBeGreaterThanOrEqual(13);
    expect(m.includes(bcl)).toBe(true);
    expect(m.includes(zar)).toBe(false); // no aceptó
  });
  it('tirón mediático: las estrellas españolas venden más y el club lo cobra', () => {
    const base = { id: 5, ovr: 80, age: 26, potential_est: 80, nationality: 'ES', traits: null, ppg: 15 };
    expect(appealOf(base, true)).toBeGreaterThan(appealOf({ ...base, nationality: 'US' }, true));
    expect(appealOf(base, true)).toBeGreaterThan(appealOf({ ...base, ovr: 62 }, true));
    expect(appealMoney(90)).toBe(900_000);
    expect(appealMoney(55)).toBe(0);
    const rm = one("SELECT id FROM club WHERE short = 'RMA' AND country = 'ES'");
    expect(clubMarketing(db, rm, 2026).total).toBeGreaterThan(clubMarketing(db, zar, 2026).total);
  });
  it('v0.22: jugadores de la Liga U como juveniles de su club, sin duplicados y con fuente', () => {
    const n = one("SELECT COUNT(*) FROM player WHERE ext_ids LIKE '%Liga U 2026-27%'");
    expect(n).toBeGreaterThan(85);
    expect(n).toBeLessThanOrEqual(100);
    expect(one("SELECT COUNT(*) FROM player WHERE name LIKE 'Matija Lukic%'")).toBe(1);
    expect(one("SELECT COUNT(*) FROM player WHERE name LIKE 'Pablo Mera%'")).toBe(1);
    const r = db.rows<{ youth: number; nationality: string; birth_year: number }>("SELECT youth, nationality, birth_year FROM player WHERE name = 'Rhys Selby Robinson'")[0]!;
    expect(r.youth).toBe(one("SELECT id FROM club WHERE short = 'RMA' AND country = 'ES'"));
    expect(r.nationality).toBe('ES');
    expect(r.birth_year).toBe(2010);
    expect(one("SELECT MAX(potential) FROM player WHERE ext_ids LIKE '%Liga U 2026-27%'")).toBeLessThanOrEqual(90);
  });
});
