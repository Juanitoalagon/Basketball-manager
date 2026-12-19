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
  it('crea ACB, FEB, Europa y NBA con jugadores reales y la media del paquete', () => {
    expect(one("SELECT COUNT(*) FROM player p JOIN club c ON c.id = p.club_id WHERE c.competition_id = 1 AND p.origin = 'real'")).toBe(263);
    expect(one("SELECT COUNT(*) FROM player p JOIN club c ON c.id = p.club_id WHERE c.competition_id = 2 AND p.origin = 'real'")).toBeGreaterThan(200);
    expect(one("SELECT COUNT(*) FROM player p JOIN club c ON c.id = p.club_id WHERE c.short = 'OKC' AND p.origin = 'real'")).toBeGreaterThan(10);
    expect(one("SELECT a.ovr FROM player p JOIN player_attributes a ON a.player_id = p.id WHERE p.name = 'Nikola Jokić'")).toBeGreaterThanOrEqual(94);
    expect(one("SELECT COUNT(*) FROM player WHERE name = 'Serge Ibaka' AND club_id IS NULL")).toBe(1);
    // Ninguna plantilla real se queda por debajo de 12.
    expect(one("SELECT COUNT(*) FROM (SELECT club_id, COUNT(*) n FROM player WHERE club_id IS NOT NULL AND retired = 0 GROUP BY club_id HAVING n < 12)")).toBe(0);
    // Vives por encima de Sergi García; Bango, en Zaragoza y lesionado.
    expect(one("SELECT a.ovr FROM player p JOIN player_attributes a ON a.player_id = p.id WHERE p.name = 'Guillem Vives'")).toBeGreaterThan(one("SELECT a.ovr FROM player p JOIN player_attributes a ON a.player_id = p.id WHERE p.name = 'Sergi García'"));
    // v0.12: fichaje tardío con su propia fuente y exjugadores ACB libres.
    const smits = db.rows<{ club: string; ext: string }>("SELECT c.short AS club, p.ext_ids AS ext FROM player p JOIN club c ON c.id = p.club_id WHERE p.name = 'Rolands Smits'")[0]!;
    expect(smits.club).toBe('BAS');
    expect(smits.ext).toContain('Eurohoops');
    for (const n of ['Vincent Poirier', 'Alex Len', 'Mindaugas Kuzminskas']) {
      const r = db.rows<{ club_id: number | null; ext: string }>('SELECT club_id, ext_ids AS ext FROM player WHERE name = ?', [n])[0]!;
      expect(r.club_id).toBeNull();
      expect(r.ext).not.toContain('Eurohoops 28-7-2026');
    }
    // Los dos, buenos defensores exteriores para su nivel.
    const pgPerd = one("SELECT AVG(a.perd) FROM player p JOIN player_attributes a ON a.player_id = p.id JOIN club c ON c.id = p.club_id WHERE c.country = 'ES' AND p.pos1 = 'PG' AND a.ovr BETWEEN 62 AND 70");
    for (const n of ['Guillem Vives', 'Sergi García']) {
      const q = (k: string) => one(`SELECT a.${k} FROM player p JOIN player_attributes a ON a.player_id = p.id WHERE p.name = '${n}'`);
      expect(q('perd')).toBeGreaterThan(pgPerd + 4);
    }
    expect(one("SELECT injury_games FROM player WHERE name = 'Jilson Bango'")).toBeGreaterThan(0);
    const t = db.rows<{ ovr: number; number: number; height_cm: number; nationality: string }>("SELECT a.ovr, p.number, p.height_cm, p.nationality FROM player p JOIN player_attributes a ON a.player_id = p.id WHERE p.name = 'Edy Tavares'")[0]!;
    expect(t.ovr).toBe(80);
    expect(t.number).toBe(22);
    expect(t.height_cm).toBe(220);
    expect(cupoOf(t.nationality)).toBe('NAC'); // JFL aunque sea de Cabo Verde
    const n = db.rows<{ nationality: string }>("SELECT nationality FROM player WHERE name = 'Yannick Nzosa'")[0]!;
    expect(n.nationality).toBe('CD+NAC');
    // El Madrid tiene 3 extracomunitarios, pero en la ACB solo convoca 2.
    const ext = convocados(db, 1, 2026, 1).filter((r) => cupoOf(String(r.nationality)) === 'EXT').length;
    expect(ext).toBeLessThanOrEqual(2); // nunca más de 2 (si el tercero no entra entre los 12, puede ser 1)
  });
  it('se juega y se exporta en el mismo formato', () => {
    for (let k = 0; k < 3; k++) advanceDay(db);
    const pack = exportPack(db);
    expect(checkPack(pack)).toBeNull();
    expect(Object.keys(pack.clubs).length).toBeGreaterThan(70);
    expect(pack.clubs.RMA!.find((r) => r[1] === 'Edy Tavares')![7]).toBe(80);
    expect(checkPack({ clubs: { X: [[1, 'A', 'ZZ', 200, 'ES', 20, 'JFL', 60]] } })).toMatch(/Puesto/);
  }, 120_000);
});
