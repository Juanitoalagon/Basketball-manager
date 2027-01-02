import { beforeAll, describe, expect, it } from 'vitest';
import sqlite3InitModule from '@sqlite.org/sqlite-wasm';
import { wrapDb } from '../src/db/adapter';
import { migrate, type Db } from '../src/core/schema';
import { chooseClub, createUniverse, loadTeam, setLineup } from '../src/core/season';
import { EV, simulateGame } from '../src/core/engine';
import { overall, generatePlayer, ATTR_KEYS } from '../src/core/attributes';
import { projection, levelOf } from '../src/core/projection';
import { BUILTIN_PACK } from '../src/core/realpack';
import { Rng } from '../src/core/rng';

let db: Db;
const ME = 4;
const POS = ['PG', 'SG', 'SF', 'PF', 'C'];
beforeAll(async () => {
  const sqlite3 = await sqlite3InitModule();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  db = wrapDb(new (sqlite3 as any).oo1.DB(':memory:'));
  migrate(db);
  createUniverse(db, { name: 'v011', seed: 7, id: 'v011' });
  chooseClub(db, ME);
});

describe('v0.11', () => {
  it('cada uno juega en su puesto y en la basura no sale un pívot de base', () => {
    // v0.35: seis clubes en vez de uno (con uno solo dependía de a quién le tocaba una plantilla descompensada).
    let off = 0, tot = 0;
    for (const club of [ME, 6, 8, 10, 12, 14]) {
      const me = db.rows<{ id: number; pos1: string; pos2: string | null }>('SELECT id, pos1, pos2 FROM player WHERE club_id = ?', [club]);
      for (let g = 0; g < 6; g++) {
        const r = simulateGame(loadTeam(db, club, 2026, 1), loadTeam(db, 3 - (g % 3), 2026, 1), 90 + g);
        for (const p of me) (r.slotSec.get(p.id) ?? []).forEach((s, k) => { tot += s; if (POS[k] !== p.pos1 && POS[k] !== p.pos2) off += s; });
      }
    }
    expect(off / tot).toBeLessThan(0.07);
  });

  it('los cambios tienen inercia: unos 30-45 por equipo y partido', () => {
    let subs = 0;
    for (let g = 0; g < 10; g++) {
      const r = simulateGame(loadTeam(db, 6, 2026, 1), loadTeam(db, 7 + g, 2026, 1), 400 + g, { pbp: true });
      subs += r.pbp!.filter((e) => e[0] === EV.SUB).length;
    }
    expect(subs / 20).toBeGreaterThan(20);
    expect(subs / 20).toBeLessThan(50);
  });

  it('los minutos por puesto se cumplen', () => {
    const me = db.rows<{ id: number; pos1: string }>('SELECT p.id, p.pos1 FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = 2026 WHERE p.club_id = ? ORDER BY a.ovr DESC', [ME]);
    const want: Record<number, Record<string, number>> = {};
    const used = new Set<number>();
    for (const [pos, m] of [['PG', 26], ['PG', 14], ['SG', 26], ['SG', 14], ['SF', 26], ['SF', 14], ['PF', 26], ['PF', 14], ['C', 26], ['C', 14]] as const) {
      const c = me.find((p) => !used.has(p.id) && p.pos1 === pos) ?? me.find((p) => !used.has(p.id))!;
      used.add(c.id);
      want[c.id] = { [pos]: m };
    }
    for (const p of me) if (!used.has(p.id)) want[p.id] = {};
    setLineup(db, ME, [null, null, null, null, null], {}, {}, undefined, {}, want);
    const got = new Map<number, number[]>();
    const N = 12;
    for (let g = 0; g < N; g++) {
      const r = simulateGame(loadTeam(db, ME, 2026, 1), loadTeam(db, 5 + (g % 12), 2026, 1), 700 + g);
      for (const p of me) { const s = r.slotSec.get(p.id); if (s) got.set(p.id, (got.get(p.id) ?? [0, 0, 0, 0, 0]).map((x, k) => x + s[k]! / 60 / N)); }
    }
    for (const [id, w] of Object.entries(want)) {
      for (const [pos, m] of Object.entries(w)) expect(Math.abs((got.get(Number(id))?.[POS.indexOf(pos)] ?? 0) - m)).toBeLessThan(5);
      if (!Object.keys(w).length) expect((got.get(Number(id)) ?? [0]).reduce((a, b) => a + b, 0)).toBeLessThan(1.5);
    }
    setLineup(db, ME, [null, null, null, null, null], {}, {});
  });

  it('un pívot de élite puede llegar arriba en la media', () => {
    const a = Object.fromEntries(ATTR_KEYS.map((k) => [k, 99])) as never;
    expect(overall(a, 'C', 211)).toBeGreaterThanOrEqual(96);
    // Los pívots normales no se inflan: de media, su media queda cerca de la calidad pedida.
    let dev = 0;
    for (let k = 0; k < 40; k++) dev += generatePlayer(new Rng(k), { pos: 'C', quality: 62, age: 25, season: 2026, nationality: 'ES', name: 'X' }).ovr - 62;
    expect(Math.abs(dev / 40)).toBeLessThan(3);
  });

  it('proyección: suelo, techo, nivel y comparables', () => {
    const y = db.rows<{ id: number }>("SELECT id FROM player WHERE 2026 - birth_year <= 21 AND club_id IS NOT NULL LIMIT 1")[0]!;
    const pr = projection(db, y.id)!;
    expect(pr.ceiling).toBeGreaterThan(pr.floor);
    expect(pr.floorLike).not.toBeNull();
    expect(levelOf(95)).toBe('Estrella NBA');
    expect(levelOf(50)).toMatch(/FEB/);
    const old = db.rows<{ id: number }>('SELECT id FROM player WHERE 2026 - birth_year >= 30 LIMIT 1')[0]!;
    expect(projection(db, old.id)).toBeNull();
  });

  it('paquete real: ACB, FEB, Europa, NBA y agentes libres, con medias y ritmo creíbles', async () => {
    const sqlite3 = await sqlite3InitModule();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const d2 = wrapDb(new (sqlite3 as any).oo1.DB(':memory:'));
    migrate(d2);
    createUniverse(d2, { name: 'r', seed: 11, id: 'r', pack: BUILTIN_PACK });
    const n = (sql: string) => Number(Object.values(d2.rows(sql)[0]!)[0]);
    expect(n("SELECT COUNT(*) FROM player WHERE origin = 'real'")).toBeGreaterThan(1350);
    expect(n("SELECT COUNT(*) FROM player WHERE origin = 'real' AND club_id IS NULL")).toBeGreaterThanOrEqual(8);
    const acb = d2.rows<{ id: number }>('SELECT id FROM club WHERE competition_id = 1').map((r) => r.id);
    let pts = 0, poss = 0, g = 0;
    for (let k = 0; k < 240; k++) { // v0.43: 240 partidos (con 60, la media baila un punto arriba o abajo)
      const h = acb[k % 18]!, a = acb[(k * 5 + 7 + Math.floor(k / 18)) % 18]!;
      if (h === a) continue;
      const r = simulateGame(loadTeam(d2, h, 2026, 1), loadTeam(d2, a, 2026, 1), 50 + k);
      pts += r.score[0] + r.score[1]; poss += r.poss[0] + r.poss[1]; g++;
    }
    expect(pts / g / 2).toBeGreaterThan(76);
    // v0.15: con 60 partidos (antes 24) y tope 92: las plantillas reales anotan algo más que el banco (ver ROADMAP).
    // v0.17: la ACB 2026-27 va a 92,5 puntos por equipo (basketball-reference, 2-12-2026; ver calib.ts).
    expect(pts / g / 2).toBeLessThan(94);
    expect(poss / g / 2).toBeLessThan(77.6); // sin plan de partido; en la liga, 75-76
  }, 300_000);
});
