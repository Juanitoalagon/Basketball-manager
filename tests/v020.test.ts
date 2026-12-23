import { beforeAll, describe, expect, it } from 'vitest';
import sqlite3InitModule from '@sqlite.org/sqlite-wasm';
import { wrapDb } from '../src/db/adapter';
import { migrate, type Db } from '../src/core/schema';
import { chooseClub, createUniverse, loadTeam } from '../src/core/season';
import { BUILTIN_PACK } from '../src/core/realpack';
import { ATTR_KEYS, type Attrs, developAttrs, overall } from '../src/core/attributes';
import { Rng } from '../src/core/rng';
import { passportInfo, requestPassport } from '../src/core/passports';
import { applyLocalFormation } from '../src/core/academy';
import { assignTraits, chemistryTraits, parseTraits, traitSalaryF, traitsFor, workEthic } from '../src/core/personality';
import { qualifierWindow, summerEvent, summerTournament } from '../src/core/nationals';
import { pending } from '../src/core/pending';
import { aiGamePlan } from '../src/core/club';
import { simulateGame } from '../src/core/engine';
import { nextBase } from '../src/core/market';
import { bloomChance } from '../src/core/bloom';

let db: Db;
let zar = 0;
const one = (sql: string, p: unknown[] = []) => Number(Object.values(db.rows<Record<string, unknown>>(sql, p)[0] ?? {})[0] ?? 0);
beforeAll(async () => {
  const sqlite3 = await sqlite3InitModule();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  db = wrapDb(new (sqlite3 as any).oo1.DB(':memory:'));
  migrate(db);
  createUniverse(db, { name: 'v020', seed: 20, id: 'v020', pack: BUILTIN_PACK });
  zar = db.rows<{ id: number }>("SELECT id FROM club WHERE name LIKE '%Zaragoza%' AND competition_id = 1")[0]!.id;
  chooseClub(db, zar);
}, 400_000);

const flat = (v: number) => Object.fromEntries(ATTR_KEYS.map((k) => [k, v])) as Attrs;
/** Media de lo que cambia la media en un año, con muchos jugadores iguales. */
function avgDelta(age: number, ovr0: number, pot: number, mpg: number | null = 24, n = 300) {
  const rng = new Rng(age * 100 + pot);
  const a = flat(ovr0);
  const o = overall(a, 'SF', 201);
  let s = 0;
  for (let i = 0; i < n; i++) s += overall(developAttrs(rng, a, age, o, pot, 0, { mpg }), 'SF', 201) - o;
  return s / n;
}

describe('v0.20', () => {
  it('pasaporte: con menos de 22 años no se puede pedir', () => {
    const p = db.rows<{ id: number }>("SELECT p.id FROM player p WHERE p.club_id = ? AND p.nationality NOT LIKE 'ES%' LIMIT 1", [zar])[0]!;
    db.exec("UPDATE player SET nationality = 'US', birth_year = 2005 WHERE id = ?", [p.id]);
    const info = passportInfo(db, p.id)!;
    expect(info.young).toBe(true);
    expect(info.options.length).toBe(0);
    const r = requestPassport(db, zar, p.id, 'BG');
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/22/);
  });
  it('progresión: los jóvenes mejoran más (y con minutos), los veteranos bajan y el tiro aguanta más que lo físico', () => {
    const young = avgDelta(20, 50, 72);
    const mid = avgDelta(26, 62, 66);
    expect(young).toBeGreaterThan(4);
    expect(young).toBeGreaterThan(mid);
    expect(avgDelta(20, 50, 72, 30)).toBeGreaterThan(avgDelta(20, 50, 72, 2));
    expect(avgDelta(28, 70, 70)).toBeGreaterThan(-1);
    expect(avgDelta(34, 72, 72)).toBeLessThan(-1);
    const rng = new Rng(5);
    let sh = 0;
    let at = 0;
    for (let i = 0; i < 200; i++) {
      const d = developAttrs(rng, flat(70), 33, 70, 70);
      sh += d.sht3 - 70;
      at += d.spd - 70;
    }
    expect(sh / 200).toBeGreaterThan(at / 200);
    expect(workEthic('["profesional"]')).toBeGreaterThan(workEthic('["vago"]'));
    // Explosión tardía: más probable si rinde por encima de su media y juega minutos; nunca antes de los 25 ni después de los 30.
    expect(bloomChance(27, 28, 2, null)).toBeGreaterThan(bloomChance(27, 8, 0, null));
    expect(bloomChance(24, 30, 2, null)).toBe(0);
    expect(bloomChance(31, 30, 2, null)).toBe(0);
    const rng2 = new Rng(77);
    const a0 = flat(60);
    const o0 = overall(a0, 'SF', 201);
    let up = 0;
    for (let i = 0; i < 100; i++) up += overall(developAttrs(rng2, a0, 27, o0, o0 + 6, 0, { mpg: 28, bloom: true }), 'SF', 201) - o0;
    expect(up / 100).toBeGreaterThan(2.5);
  });
  it('canteras: niveles, categorías y jugadores de formación local', () => {
    expect(one("SELECT COUNT(*) FROM club WHERE country = 'ES' AND academy = 5")).toBe(3);
    expect(one("SELECT COUNT(*) FROM club WHERE country = 'ES' AND academy = 0")).toBe(0);
    expect(one('SELECT MIN(2026 - birth_year) FROM player WHERE youth > 0')).toBeGreaterThanOrEqual(15);
    expect(one('SELECT MAX(2026 - birth_year) FROM player WHERE youth > 0')).toBeLessThanOrEqual(19);
    const y = db.rows<{ id: number }>('SELECT id FROM player WHERE youth = ? LIMIT 1', [zar])[0]!;
    db.exec("UPDATE player SET nationality = 'LT', youth_since = 2023, birth_year = 2008 WHERE id = ?", [y.id]);
    applyLocalFormation(db, 2026);
    expect(db.rows<{ n: string }>('SELECT nationality AS n FROM player WHERE id = ?', [y.id])[0]!.n).toBe('LT+NAC');
  });
  it('personalidad: rasgos estables, incompatibles fuera y efectos', () => {
    assignTraits(db);
    expect(one('SELECT COUNT(*) FROM player WHERE traits IS NULL')).toBe(0);
    expect(traitsFor(123)).toEqual(traitsFor(123));
    let withAny = 0;
    for (let id = 1; id < 2000; id++) {
      const t = traitsFor(id);
      if (t.length) withAny++;
      expect(t.includes('leal') && t.includes('mercenario')).toBe(false);
    }
    expect(withAny / 2000).toBeGreaterThan(0.35);
    expect(withAny / 2000).toBeLessThan(0.75);
    expect(traitSalaryF('["leal"]', true)).toBeLessThan(1);
    expect(traitSalaryF('["mercenario"]', false)).toBeGreaterThan(1);
    expect(chemistryTraits(['["lider"]', '["conflictivo"]', null])).toBe(-1);
    expect(parseTraits('nada')).toEqual([]);
  });
  it('selecciones: torneos por año, clasificación y torneo de verano con final', () => {
    expect(summerEvent(2027)?.key).toBe('mundial');
    expect(summerEvent(2028)?.key).toBe('jjoo');
    expect(summerEvent(2029)?.key).toBe('eurobasket');
    expect(summerEvent(2030)).toBeNull();
    qualifierWindow(db, 2026, 'fiba1', 7, zar);
    expect(one("SELECT COUNT(*) FROM nt_game WHERE tag = 'fiba1'")).toBeGreaterThan(10);
    summerTournament(db, 2027, 7, zar, 2026);
    expect(one("SELECT COUNT(*) FROM nt_game WHERE tag = 'mundial' AND stage = 'final'")).toBe(1);
    expect(one("SELECT COUNT(*) FROM nt_box b JOIN nt_game g ON g.id = b.game_id WHERE g.tag = 'mundial'")).toBeGreaterThan(200);
    const avg = one("SELECT AVG(home_pts + away_pts) / 2.0 FROM nt_game WHERE tag = 'mundial'");
    expect(avg).toBeGreaterThan(65);
    expect(avg).toBeLessThan(100);
  });
  it('pendiente: contratos que acaban y jugadores descontentos', () => {
    const p = db.rows<{ id: number }>('SELECT id FROM player WHERE club_id = ? LIMIT 1', [zar])[0]!;
    db.exec('UPDATE player SET morale = 20 WHERE id = ?', [p.id]);
    const items = pending(db, zar);
    expect(items.some((x) => x.key === `mo${p.id}`)).toBe(true);
  });
  it('IA: plan de partido según el rival; presupuestos que vuelven a su tamaño', () => {
    const acb = db.rows<{ id: number }>('SELECT id FROM club WHERE competition_id = 1 ORDER BY budget DESC').map((r) => r.id);
    const big = loadTeam(db, acb[0]!, 2026, 1);
    const small = loadTeam(db, acb[acb.length - 1]!, 2026, 1);
    const plan = aiGamePlan(small, big);
    expect(plan.tactics?.pace).toBe('lento');
    const r = simulateGame(plan, aiGamePlan(big, small), 99);
    expect(r.score[0] + r.score[1]).toBeGreaterThan(120);
    // Presupuesto: con un año muy bueno sube, pero no sin freno.
    let b = 10_000_000;
    nextBase(db, 999999, b, 1);
    for (let k = 0; k < 15; k++) b = nextBase(db, 999999, b, 1.2);
    expect(b).toBeLessThan(10_000_000 * 1.8);
  });
});
