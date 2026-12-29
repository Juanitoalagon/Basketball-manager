import { beforeAll, describe, expect, it } from 'vitest';
import sqlite3InitModule from '@sqlite.org/sqlite-wasm';
import { existsSync, readFileSync } from 'node:fs';
import { wrapDb } from '../src/db/adapter';
import { type Db, migrate, transaction } from '../src/core/schema';
import { chooseClub, createUniverse, advanceDay } from '../src/core/season';
import { BUILTIN_PACK, applyDataFixes } from '../src/core/realpack';
import { euroStatus } from '../src/core/europe';
import { loanOptions, loanOut, loansOf } from '../src/core/club';

let db: Db;
let zar = 0;
beforeAll(async () => {
  const s3 = await sqlite3InitModule();
  db = wrapDb(new s3.oo1.DB(':memory:') as never, s3 as never); migrate(db);
  createUniverse(db, { name: 'v42', seed: 42, id: 'v42', pack: BUILTIN_PACK });
  zar = db.rows<{ id: number }>("SELECT id FROM club WHERE short = 'ZAR' AND competition_id = 1")[0]!.id;
  chooseClub(db, zar);
  transaction(db, () => applyDataFixes(db));
}, 120_000);

describe('v0.42: Europa en las cesiones', () => {
  it('cada club enseña la competición que juega, y al cedido también', () => {
    const p = db.rows<{ id: number }>('SELECT p.id FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = 2026 WHERE p.club_id = ? ORDER BY a.ovr DESC LIMIT 1 OFFSET 6', [zar])[0]!.id;
    const all = loanOptions(db, p, true);
    expect(loanOptions(db, p).length).toBeLessThanOrEqual(20);
    expect(all.length).toBeGreaterThanOrEqual(loanOptions(db, p).length);
    expect(new Set(all.map((o) => o.euro?.name ?? '')).size).toBeGreaterThan(2);
    for (const o of all) {
      const real = db.rows<{ c: number }>('SELECT DISTINCT competition_id AS c FROM game WHERE season = 2026 AND competition_id IN (4, 5, 6, 14) AND (home_id = ? OR away_id = ?)', [o.club_id, o.club_id]).map((x) => x.c);
      expect(o.euro ? [o.euro.comp] : []).toEqual(real);
      expect(o.euro?.out ?? false).toBe(false);
    }
    const to = all.find((o) => o.euro)!;
    expect(loanOut(db, p, to.club_id).ok).toBe(true);
    expect(loansOf(db, zar).find((l) => l.player_id === p)!.euro).toEqual(to.euro);
  });
  it('quien sale como eliminado no vuelve a jugar esa competición, y al final solo queda el campeón', () => {
    const clubs = db.rows<{ id: number }>('SELECT DISTINCT home_id AS id FROM game WHERE season = 2026 AND competition_id IN (4, 5, 6)').map((x) => x.id);
    const out = new Set<number>();
    let steps = 0, seenOut = 0;
    while (steps++ < 420) {
      const left = db.rows<{ n: number }>("SELECT COUNT(*) AS n FROM season_result WHERE season = 2026 AND competition_id IN (4, 5, 6) AND champion_id IS NOT NULL")[0]!.n;
      if (left === 3) break;
      if (!advanceDay(db)) break;
      if (!db.rows('SELECT 1 FROM playoff_series WHERE season = 2026 AND competition_id IN (4, 5, 6) LIMIT 1').length) continue;
      for (const id of clubs) {
        const s = euroStatus(db, id, 2026)!;
        if (out.has(id)) expect(s.out, `club ${id}`).toBe(true);
        else if (s.out) { out.add(id); seenOut++; }
      }
    }
    expect(seenOut).toBe(clubs.length - 3);
    expect(clubs.filter((id) => euroStatus(db, id, 2026)!.champion).length).toBe(3);
  }, 600_000);
});

describe('v0.42: el directo de antes', () => {
  it('sin los dos modos ni las consultas de la 0.41, y sin pausa antes de una parada', () => {
    const live = readFileSync('src/ui/live.tsx', 'utf8');
    expect(live).not.toMatch(/Hasta lo clave|Poco a poco|setAsking|Match3D/);
    expect(live).toMatch(/keyMode && !keyInfo\.slow\.has\(cursor \+ 1\) \? 25/);
    expect(existsSync('src/core/assist.ts')).toBe(false);
  });
});
