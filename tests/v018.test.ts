import { beforeAll, describe, expect, it } from 'vitest';
import sqlite3InitModule from '@sqlite.org/sqlite-wasm';
import { wrapDb } from '../src/db/adapter';
import { migrate, type Db } from '../src/core/schema';
import { chooseClub, createUniverse } from '../src/core/season';
import { BUILTIN_PACK } from '../src/core/realpack';
import { ATTR_KEYS, overall, overallAt, type Attrs, type Pos } from '../src/core/attributes';
import { tradeValue } from '../src/core/transfers';
import { sponsorState } from '../src/core/sponsors';

let db: Db;
let zar = 0;
const pid = (name: string) => db.rows<{ id: number }>("SELECT id FROM player WHERE name = ? AND origin = 'real'", [name])[0]!.id;
beforeAll(async () => {
  const sqlite3 = await sqlite3InitModule();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  db = wrapDb(new (sqlite3 as any).oo1.DB(':memory:'));
  migrate(db);
  createUniverse(db, { name: 'v018', seed: 18, id: 'v018', pack: BUILTIN_PACK });
  zar = db.rows<{ id: number }>("SELECT id FROM club WHERE name LIKE '%Zaragoza%' AND competition_id = 1")[0]!.id;
  chooseClub(db, zar);
}, 400_000);

describe('v0.18', () => {
  it('la media en un puesto no cambia por ponerle ese puesto de secundario', () => {
    const r = db.rows<Record<string, number | string>>("SELECT p.pos1, p.height_cm, a.* FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = 2026 WHERE p.pos1 = 'PG' AND p.pos2 IS NULL LIMIT 1")[0]!;
    const attrs = Object.fromEntries(ATTR_KEYS.map((k) => [k, Number(r[k])])) as Attrs;
    const h = Number(r.height_cm);
    expect(overallAt(attrs, { pos1: 'PG', pos2: null, height_cm: h }, 'SG')).toBe(overallAt(attrs, { pos1: 'PG', pos2: 'SG', height_cm: h }, 'SG'));
  });
  it('la mayoría de los pívots rinden más de pívot que de ala-pívot', () => {
    const rows = db.rows<Record<string, number | string>>("SELECT p.height_cm, a.* FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = 2026 JOIN club c ON c.id = p.club_id WHERE p.pos1 = 'C' AND c.competition_id IN (1, 2)");
    const better = rows.filter((r) => { const a = Object.fromEntries(ATTR_KEYS.map((k) => [k, Number(r[k])])) as Attrs; return overall(a, 'PF' as Pos, Number(r.height_cm), true, false) > overall(a, 'C', Number(r.height_cm)); }).length;
    expect(better / rows.length).toBeLessThan(0.45); // antes, el 100 %
  });
  it('intercambios: no te dan a una figura por un jugador peor', () => {
    const ricky = pid('Ricky Rubio');
    const myPg = db.rows<{ id: number }>("SELECT p.id FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = 2026 WHERE p.club_id = ? ORDER BY ABS(a.ovr - 66) LIMIT 1", [zar])[0]!.id;
    const v = tradeValue(db, { give: [myPg], get: ricky, cash: 0 });
    expect(v.offered).toBeLessThan(v.wanted);
    // Dos jugadores normales no hacen uno bueno: el segundo cuenta la mitad.
    const two = db.rows<{ id: number }>('SELECT p.id FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = 2026 WHERE p.club_id = ? ORDER BY a.ovr DESC LIMIT 2 OFFSET 4', [zar]).map((r) => r.id);
    const v2 = tradeValue(db, { give: two, get: ricky, cash: 0 });
    expect(v2.parts[1]!.counted).toBeLessThanOrEqual(v2.parts[1]!.value * 0.5 + 5_000);
  });
  it('Alocén con más potencial', () => {
    expect(db.rows<{ p: number }>("SELECT potential AS p FROM player WHERE name = 'Carlos Alocén'")[0]!.p).toBeGreaterThanOrEqual(66);
  });
  it('patrocinadores: marcas reales', () => {
    const st = sponsorState(db, zar, 2026);
    expect(st.offers.some((o) => ['Movistar', 'Endesa', 'Iberdrola', 'Repsol', 'Mapfre', 'Banco Santander', 'CaixaBank', 'BBVA', 'Vodafone', 'Orange', 'El Corte Inglés', 'Naturgy', 'Cupra', 'Kia', 'Hyundai'].includes(o.brand))).toBe(true);
  });
});
