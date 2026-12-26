import { beforeAll, describe, expect, it } from 'vitest';
import sqlite3InitModule from '@sqlite.org/sqlite-wasm';
import { wrapDb } from '../src/db/adapter';
import { type Db, getSetting, migrate, setSetting, transaction } from '../src/core/schema';
import { chooseClub, createUniverse } from '../src/core/season';
import { BUILTIN_PACK, applyDataFixes } from '../src/core/realpack';
import { applyImportV039, towardsStats } from '../src/core/import1226';
import { ATTR_KEYS, type Attrs, type Pos, overall } from '../src/core/attributes';
import { norm } from '../src/core/import1219';
import { REVIEW_V039 } from '../src/data/review039';
import { BIO_V039, CLUBS_V039, LIGAU_V039, MOVES_V039, NCAA_V039, SIGNED_V039 } from '../src/data/rosters039';

let s3: Awaited<ReturnType<typeof sqlite3InitModule>>;
const world = (seed: number, before?: (db: Db) => void): Db => {
  const db = wrapDb(new s3.oo1.DB(':memory:') as never, s3 as never); migrate(db);
  createUniverse(db, { name: 'v39', seed, id: `v39${seed}`, pack: BUILTIN_PACK });
  before?.(db);
  transaction(db, () => applyDataFixes(db));
  return db;
};
let db: Db;
beforeAll(async () => { s3 = await sqlite3InitModule(); db = world(39); }, 120_000);
const player = (d: Db, name: string) => d.rows<{ id: number; ovr: number; pot: number; club: string | null; youth: number; by: number; h: number; nat: string; est: string }>(
  'SELECT p.id, a.ovr, p.potential AS pot, c.short AS club, p.youth, p.birth_year AS by, p.height_cm AS h, p.nationality AS nat, p.estimated AS est FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = 2026 LEFT JOIN club c ON c.id = p.club_id WHERE p.name = ?', [name])[0]!;

describe('v0.39: datos', () => {
  it('la revisión está completa, sin repetidos y con cambios razonables', () => {
    expect(REVIEW_V039.size).toBeGreaterThan(1500);
    for (const [name, v] of REVIEW_V039) {
      expect(name.trim()).toBe(name);
      expect(v.ovr).toBeGreaterThanOrEqual(35); expect(v.ovr).toBeLessThanOrEqual(97);
      expect(Math.abs(v.delta)).toBeLessThanOrEqual(12);
      for (const x of [v.p, v.r, v.a, v.s, v.b, v.t3, v.ft]) if (x !== null) { expect(x).toBeGreaterThanOrEqual(40); expect(x).toBeLessThanOrEqual(110); }
    }
    const all = [...Object.values(CLUBS_V039).flat().map((r) => r[0]), ...SIGNED_V039.map((r) => r[3][1]), ...NCAA_V039.map((r) => r[1])].map(norm);
    expect(new Set(all).size).toBe(all.length);
    expect(Object.keys(CLUBS_V039).length).toBe(28);
    // De la cantera, ninguna fecha de nacimiento: solo el año.
    expect(LIGAU_V039.every((r) => Number.isInteger(r[2]) && r[2] > 2003 && r[2] < 2013)).toBe(true);
  });
  it('en una partida nueva cada uno sale con su media revisada y su club', () => {
    const rows = db.rows<{ name: string; ovr: number; potential: number }>("SELECT p.name, a.ovr, p.potential FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = 2026 WHERE p.origin LIKE 'real%' AND p.retired <> 1");
    let n = 0;
    for (const r of rows) { const v = REVIEW_V039.get(r.name); if (!v) continue; n++; expect(Math.abs(r.ovr - v.ovr), r.name).toBeLessThanOrEqual(1); }
    expect(n).toBeGreaterThan(1650);
    expect(player(db, 'Eli Ndiaye').club).toBe('RMA');
    expect(player(db, 'Kevin Knox').club).toBe('UNI');
    expect(player(db, 'Zoltan Perl').club).toBe('FAL');
    for (const [short, by, , row] of SIGNED_V039) expect(player(db, row[1]), row[1]).toMatchObject({ club: short, by });
    for (const [name, , to] of MOVES_V039) expect(player(db, name).club, name).toBe(to);
    // Lo que pidió el usuario no se mueve.
    expect(player(db, 'Stefan Joksimovic').ovr).toBeGreaterThanOrEqual(68);
    expect(db.rows<{ v: number }>("SELECT a.perd AS v FROM player p JOIN player_attributes a ON a.player_id = p.id WHERE p.name = 'Isaac Nogués'")[0]!.v).toBeGreaterThanOrEqual(90);
  });
  it('los clubes europeos nuevos son reales, con contrato y al menos 12 jugadores', () => {
    for (const [short, rows] of Object.entries(CLUBS_V039)) {
      const xs = db.rows<{ name: string; origin: string; sal: number | null }>("SELECT p.name, p.origin, k.salary AS sal FROM player p LEFT JOIN contract k ON k.player_id = p.id WHERE p.club_id = (SELECT id FROM club WHERE short = ? ORDER BY country = 'US', id LIMIT 1) AND p.retired = 0", [short]);
      expect(xs.length, short).toBeGreaterThanOrEqual(12);
      expect(xs.filter((x) => x.origin === 'real').length, short).toBe(rows.length);
      expect(xs.every((x) => x.sal), short).toBeTruthy();
    }
    expect(db.rows('SELECT 1 FROM player p JOIN contract k ON k.player_id = p.id WHERE p.club_id IS NOT k.club_id AND p.id NOT IN (SELECT player_id FROM loan)')).toEqual([]);
  });
  it('Liga U: canteranos con su año, país y altura; nadie repetido', () => {
    for (const [name, short, by, , h] of LIGAU_V039) {
      const p = player(db, name);
      expect(p, name).toBeTruthy();
      if (!p.youth) continue;
      expect(p.by, name).toBe(by); if (h) expect(Math.abs(p.h - h), name).toBeLessThanOrEqual(6); // alguno ya tenía altura de otra fuente
      expect(db.rows<{ s: string }>('SELECT short AS s FROM club WHERE id = ?', [p.youth])[0]!.s, name).toBe(short);
      expect(p.pot).toBeGreaterThanOrEqual(p.ovr);
    }
    const names = db.rows<{ name: string }>("SELECT name FROM player WHERE origin = 'real' AND youth <> 0").map((r) => norm(r.name));
    expect(new Set(names).size).toBe(names.length);
    expect(names.length).toBeGreaterThanOrEqual(140);
  });
  it('los datos con fuente dejan de salir como estimados', () => {
    const [name, by, h, nat] = BIO_V039.find((b) => b[0] === 'Dante Maddox Jr')!;
    expect(player(db, name)).toMatchObject({ by, h, nat });
    expect(player(db, name).est).not.toMatch(/edad|altura|nacionalidad/);
  });
  it('el nivel medio de la ACB y de la Primera FEB no cambia', () => {
    const avg = (c: number) => db.rows<{ v: number }>('SELECT AVG(a.ovr) AS v FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = 2026 JOIN club c ON c.id = p.club_id WHERE c.competition_id = ? AND p.retired = 0', [c])[0]!.v;
    expect(avg(1)).toBeGreaterThan(65.5); expect(avg(1)).toBeLessThan(67.5);
    expect(avg(2)).toBeGreaterThan(54.5); expect(avg(2)).toBeLessThan(56.5);
  });
});
describe('v0.39: partidas ya empezadas', () => {
  it('en 2026-27 se aplica sin tocar tu plantilla; más tarde, no', () => {
    // Una partida de la 0.38: todo hecho menos esto.
    const d = world(40, (x) => setSetting(x, 'datafix.v039', '1'));
    const jov = d.rows<{ id: number }>("SELECT id FROM club WHERE short = 'JOV'")[0]!.id;
    const uni = d.rows<{ id: number }>("SELECT id FROM club WHERE short = 'UNI'")[0]!.id;
    chooseClub(d, jov);
    const mine = () => d.rows<{ id: number }>('SELECT id FROM player WHERE club_id = ? ORDER BY id', [jov]).map((r) => r.id);
    const before = mine();
    const jassel = player(d, 'Jassel Pérez').ovr;
    d.exec("DELETE FROM settings WHERE key = 'datafix.v039'");
    transaction(d, () => applyImportV039(d));
    expect(mine()).toEqual(before); // ni se va Ndiaye ni llegan Radicevic y Adams
    expect(player(d, 'Eli Ndiaye').club).toBe('JOV');
    expect(player(d, 'Jalen Adams').club).toBeNull(); // libre, por si lo quieres
    expect(player(d, 'Kevin Knox').club).toBe('UNI');
    expect(d.rows('SELECT 1 FROM player WHERE club_id = ? AND name = ?', [uni, 'Kevin Knox']).length).toBe(1);
    expect(player(d, 'Jassel Pérez').ovr).toBe(jassel + REVIEW_V039.get('Jassel Pérez')!.delta);
    const again = d.rows<{ n: number }>('SELECT COUNT(*) AS n FROM player')[0]!.n;
    transaction(d, () => applyImportV039(d));
    expect(d.rows<{ n: number }>('SELECT COUNT(*) AS n FROM player')[0]!.n).toBe(again);
    // En 2027-28 ya no se aplica.
    const e = world(41, (x) => setSetting(x, 'datafix.v039', '1'));
    e.exec("DELETE FROM settings WHERE key = 'datafix.v039'");
    e.exec('UPDATE universe SET game_season = 2027');
    const n = e.rows<{ n: number }>('SELECT COUNT(*) AS n FROM player')[0]!.n;
    transaction(e, () => applyImportV039(e));
    expect(e.rows<{ n: number }>('SELECT COUNT(*) AS n FROM player')[0]!.n).toBe(n);
    expect(getSetting(e, 'datafix.v039')).toBe('1');
  }, 60_000);
  it('acercar el perfil a sus números sube lo que hace bien y baja lo que no', () => {
    const a = Object.fromEntries(ATTR_KEYS.map((k) => [k, 65])) as Attrs;
    const b = towardsStats(a, { ovr: 70, delta: 0, w: 1, p: 100, r: 40, a: 90, s: 69, b: 40, t3: null, ft: 100 }, new Set(['ft']));
    expect(b.cre).toBeGreaterThan(65); expect(b.pas).toBeGreaterThan(65); expect(b.dreb).toBeLessThan(65); expect(b.blk).toBeLessThan(65);
    expect(b.sht3).toBe(65); expect(b.ft).toBe(65); // sin tiros no se toca; lo indicado a mano, tampoco
    expect(overall(b, 'PG' as Pos, 188)).toBeGreaterThan(0);
  });
});
