import { beforeAll, describe, expect, it } from 'vitest';
import sqlite3InitModule from '@sqlite.org/sqlite-wasm';
import { wrapDb } from '../src/db/adapter';
import { migrate, type Db } from '../src/core/schema';
import { advanceDay, chooseClub, convocados, createUniverse } from '../src/core/season';
import { BUILTIN_PACK, checkPack, exportPack } from '../src/core/realpack';
import { cupoOf } from '../src/core/names';

let db: Db;
const one = (sql: string, b?: unknown[]) => Number(Object.values(db.rows(sql, b)[0]!)[0]);

beforeAll(async () => {
  const sqlite3 = await sqlite3InitModule();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  db = wrapDb(new (sqlite3 as any).oo1.DB(':memory:'));
  migrate(db);
  createUniverse(db, { name: 'real', seed: 3, id: 'r', pack: BUILTIN_PACK });
  chooseClub(db, 1);
});

describe('plantillas reales', () => {
  it('crea los 18 clubes ACB con sus jugadores reales y la media del paquete (−2)', () => {
    expect(one("SELECT COUNT(*) FROM player WHERE origin = 'real'")).toBe(261);
    const t = db.rows<{ ovr: number; number: number; height_cm: number; nationality: string }>("SELECT a.ovr, p.number, p.height_cm, p.nationality FROM player p JOIN player_attributes a ON a.player_id = p.id WHERE p.name = 'Edy Tavares'")[0]!;
    expect(t.ovr).toBe(77);
    expect(t.number).toBe(22);
    expect(t.height_cm).toBe(220);
    expect(cupoOf(t.nationality)).toBe('NAC'); // JFL aunque sea de Cabo Verde
    const n = db.rows<{ nationality: string }>("SELECT nationality FROM player WHERE name = 'Yannick Nzosa'")[0]!;
    expect(n.nationality).toBe('CD+NAC');
    // El Madrid tiene 3 extracomunitarios, pero en la ACB solo convoca 2.
    const ext = convocados(db, 1, 2026, 1).filter((r) => cupoOf(String(r.nationality)) === 'EXT').length;
    expect(ext).toBe(2);
    expect(one("SELECT COUNT(*) FROM player p JOIN club c ON c.id = p.club_id WHERE c.competition_id = 2 AND p.origin = 'real'")).toBe(0);
  });
  it('se juega y se exporta en el mismo formato', () => {
    for (let k = 0; k < 3; k++) advanceDay(db);
    const pack = exportPack(db);
    expect(checkPack(pack)).toBeNull();
    expect(Object.keys(pack.clubs).length).toBe(18);
    expect(pack.clubs.RMA!.find((r) => r[1] === 'Edy Tavares')![7]).toBe(79);
    expect(checkPack({ clubs: { X: [[1, 'A', 'ZZ', 200, 'ES', 20, 'JFL', 60]] } })).toMatch(/Puesto/);
  }, 120_000);
});
