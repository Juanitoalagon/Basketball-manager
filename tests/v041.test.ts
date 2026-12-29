import { beforeAll, describe, expect, it } from 'vitest';
import sqlite3InitModule from '@sqlite.org/sqlite-wasm';
import { existsSync, readFileSync } from 'node:fs';
import { wrapDb } from '../src/db/adapter';
import { type Db, migrate, transaction } from '../src/core/schema';
import { chooseClub, createUniverse, loadTeam } from '../src/core/season';
import { BUILTIN_PACK, applyDataFixes } from '../src/core/realpack';
import { fixNationalityV041 } from '../src/core/fixes041';
import { renewPlayer } from '../src/core/market';
import { DEFAULT_TACTICS, EV, simulateGame } from '../src/core/engine';
import { defenseProposal, huntedOf, liveMen, withHeat, worstHow } from '../src/core/assist';
import { scoutRival } from '../src/core/scouting';
import { BEARDS, HAIRS, blockLook, blockSvg } from '../src/ui/blockface';
import { cupoOf } from '../src/core/names';

let s3: Awaited<ReturnType<typeof sqlite3InitModule>>;
const world = (seed: number, before?: (db: Db) => void): Db => {
  const db = wrapDb(new s3.oo1.DB(':memory:') as never, s3 as never); migrate(db);
  createUniverse(db, { name: 'v41', seed, id: `v41${seed}`, pack: BUILTIN_PACK });
  before?.(db);
  transaction(db, () => applyDataFixes(db));
  return db;
};
let db: Db;
beforeAll(async () => { s3 = await sqlite3InitModule(); db = world(41); }, 120_000);
const who = (d: Db, name: string) => d.rows<{ id: number; ovr: number; pot: number; club: string | null; by: number; h: number; nat: string }>(
  'SELECT p.id, a.ovr, p.potential AS pot, c.short AS club, p.birth_year AS by, p.height_cm AS h, p.nationality AS nat FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = (SELECT game_season FROM universe) LEFT JOIN club c ON c.id = p.club_id WHERE p.name = ?', [name]);

describe('v0.41: datos', () => {
  it('Evans al Burgos, Weidemann al Lleida, Brimah al Granada y Diagne libre, una sola vez cada uno', () => {
    for (const [name, club, by, h, nat] of [['Shannon Evans', 'BUR', 1994, 185, 'GN'], ['Nelson Weidemann', 'ILE', 1999, 191, 'DE'], ['Amida Brimah', 'GRA', 1994, 213, 'GH'], ['Ismaila Diagne', null, 2006, 211, 'SN']] as const) {
      const r = who(db, name);
      expect(r.length, name).toBe(1);
      expect([r[0]!.club, r[0]!.by, r[0]!.h, r[0]!.nat]).toEqual([club, by, h, nat]);
    }
    transaction(db, () => applyDataFixes(db));
    expect(who(db, 'Ismaila Diagne').length).toBe(1);
    expect(who(db, 'Ismaila Diagne')[0]!.pot).toBeGreaterThanOrEqual(74);
  });
  it('a tu club no se le mete a nadie: queda libre', () => {
    const d = world(42, (x) => { const c = x.rows<{ id: number }>("SELECT id FROM club WHERE short = 'BUR' AND competition_id = 1")[0]!.id; chooseClub(x, c); });
    expect(who(d, 'Shannon Evans')[0]!.club).toBeNull();
    expect(who(d, 'Nelson Weidemann')[0]!.club).toBe('ILE');
  });
  it('Almansa es español también en una partida que ya había pasado de 2026-27', () => {
    expect(cupoOf(who(db, 'Izan Almansa')[0]!.nat)).toBe('NAC');
    const id = who(db, 'Izan Almansa')[0]!.id;
    db.exec("UPDATE player SET nationality = 'US', estimated = '[\"nacionalidad\",\"edad\"]' WHERE id = ?", [id]);
    db.exec("DELETE FROM settings WHERE key = 'datafix.v041nat'");
    expect(fixNationalityV041(db)).toBe(1);
    expect(who(db, 'Izan Almansa')[0]!.nat).toBe('ES');
    expect(fixNationalityV041(db)).toBe(0);
  });
});

describe('v0.41: renovar sin subir el sueldo', () => {
  it('cabe siempre si no cobra más que ahora, y si sube y no cabe dice hasta cuánto', () => {
    const d = world(43, (x) => chooseClub(x, x.rows<{ id: number }>("SELECT id FROM club WHERE short = 'ZAR' AND competition_id = 1")[0]!.id));
    const c = d.rows<{ id: number }>("SELECT id FROM club WHERE short = 'ZAR' AND competition_id = 1")[0]!.id;
    const p = d.rows<{ id: number }>('SELECT p.id FROM player p JOIN contract k ON k.player_id = p.id JOIN player_attributes a ON a.player_id = p.id AND a.season = 2026 WHERE p.club_id = ? AND p.birth_year > 1997 ORDER BY a.ovr DESC LIMIT 1', [c])[0]!.id;
    d.exec('UPDATE club SET budget = 1000000, cash = 0 WHERE id = ?', [c]);
    d.exec('UPDATE contract SET salary = 5390000, until = 2026 WHERE player_id = ?', [p]);
    const up = renewPlayer(d, p, 6_000_000, 1);
    expect(up.ok).toBe(false); expect(up.message).toMatch(/subida no cabe/);
    const down = renewPlayer(d, p, 5_000_000, 1);
    expect(down.message).not.toMatch(/cabe/); expect(down.ok).toBe(true);
  });
});

describe('v0.41: el ayudante en directo', () => {
  const teams = () => {
    const ids = db.rows<{ id: number }>('SELECT id FROM club WHERE competition_id = 1 ORDER BY id').map((x) => x.id);
    return ids.map((i) => loadTeam(db, i, 2026, 1));
  };
  it('si lo lleva él, repasa también a mitad de cuarto; y ayuda', () => {
    const T = teams();
    let mid = 0, gain = 0, n = 0;
    for (let i = 0; i < T.length; i++) for (let k = 1; k <= 8; k++) {
      const a = T[i]!, b = T[(i + k) % T.length]!;
      const mine = (auto: boolean) => ({ ...a, tactics: { ...DEFAULT_TACTICS, atkAuto: auto, defAuto: auto }, lineup: { starters: [null, null, null, null, null], roles: {} } });
      const x = simulateGame(mine(true), b, 900 + i * 31 + k, { pbp: true }), y = simulateGame(mine(false), b, 900 + i * 31 + k);
      mid += x.pbp!.filter((e) => e[0] === EV.ADJUST && e[3] === 0 && e[2]! > 240 && e[2]! <= 300 && e[1]! <= 4).length;
      gain += x.score[0] - x.score[1] - (y.score[0] - y.score[1]); n++;
    }
    expect(mid).toBeGreaterThan(n * 0.3);
    expect(gain / n).toBeGreaterThan(-1); // con 9.000 partidos: unos 3 puntos más (ver FORMULAS.md)
    expect(gain / n).toBeLessThan(8);
  }, 120_000);
  it('propone una defensa solo si gana al menos un punto y no es la que ya hay', () => {
    const T = teams();
    let some = 0;
    for (let i = 0; i < 18; i++) {
      const a = T[i]!, b = T[(i + 5) % 18]!;
      const on = (t: typeof a) => t.players.slice(0, 5).map((p) => p.id);
      const seen = new Map(b.players.map((p, k) => [p.id, { pts: k < 2 ? 16 : 3, uses: k < 2 ? 9 : 4, sec: 900 }]));
      const mine = liveMen(a, on(a), seen), his = liveMen(b, on(b), seen);
      const now = { system: 'individual' as const, focus: 'equilibrada' as const, pressure: 'normal' as const, special: null };
      const r = defenseProposal(his, mine, seen, now, [{ key: 'bloqueo', n: 9, pts: 13 }], (id) => String(id));
      if (!r) continue;
      some++;
      expect(r.gain).toBeGreaterThanOrEqual(1); expect(r.why).toMatch(/1,4 puntos por jugada: bloqueo directo \(9 veces\)/);
      expect(defenseProposal(his, mine, seen, r.plan, [], (id) => String(id))).toBeNull();
      expect(withHeat(his, seen).find((m) => m.p.id === b.players[0]!.id)!.r.three).toBeGreaterThan(his.find((m) => m.p.id === b.players[0]!.id)!.r.three);
    }
    expect(some).toBeGreaterThan(4);
    expect(worstHow([{ key: 'uno', n: 4, pts: 9 }, { key: 'poste', n: 6, pts: 6 }])).toBeNull();
    expect(huntedOf([{ id: 1, n: 8, pts: 12 }, { id: 2, n: 9, pts: 18 }], [1])!.id).toBe(1);
  });
});

describe('v0.41: previa y caras', () => {
  it('el informe es corto y no repite', () => {
    const d = world(44, (x) => chooseClub(x, x.rows<{ id: number }>("SELECT id FROM club WHERE short = 'ZAR' AND competition_id = 1")[0]!.id));
    const c = d.rows<{ uc: number }>('SELECT user_club_id AS uc FROM universe')[0]!.uc;
    for (const g of d.rows<{ id: number }>('SELECT id FROM game WHERE competition_id = 1 AND (home_id = ? OR away_id = ?) ORDER BY day LIMIT 20', [c, c])) {
      const r = scoutRival(d, g.id)!;
      expect(r.hurt.length).toBeLessThanOrEqual(3); expect(r.risk.length).toBeLessThanOrEqual(3); expect(r.advice.length).toBeLessThanOrEqual(4);
      const all = [...r.hurt, ...r.risk];
      expect(all.every((t) => t.text.length <= 110 && !/undefined|NaN/.test(t.text))).toBe(true);
      expect(new Set(all.map((t) => t.text)).size).toBe(all.length);
    }
  });
  it('caras de cubos: siempre la misma, variadas y sin barba de adulto en los críos', () => {
    const C: [string, string, string] = ['#c8102e', '#ffffff', '#1a1a1a'];
    expect(blockSvg(7, 'mid', 25, C)).toBe(blockSvg(7, 'mid', 25, C));
    const looks = Array.from({ length: 900 }, (_, i) => blockLook(i + 1, (['light', 'mid', 'dark'] as const)[i % 3]!, 19 + (i % 20)));
    expect(new Set(looks.map((l) => l.hair)).size).toBe(HAIRS.length);
    expect(new Set(looks.map((l) => l.beard)).size).toBe(BEARDS.length);
    expect(new Set(Array.from({ length: 300 }, (_, i) => blockSvg(i + 1, 'dark', 25, C).replaceAll(`p${i + 1}_`, ''))).size).toBeGreaterThan(290);
    const kids = Array.from({ length: 400 }, (_, i) => blockLook(i + 1, 'light', 17));
    expect(kids.filter((l) => l.beard !== 'sin').length).toBeLessThan(40);
    expect(kids.every((l) => l.hair !== 'calvo' && l.hair !== 'entradas')).toBe(true);
    for (const hair of HAIRS) for (const beard of BEARDS) expect(blockSvg(3, 'light', 30, C, { hair, beard })).not.toMatch(/NaN|undefined/);
  });
  it('el 3D del partido ya no está', () => {
    expect(existsSync('src/ui/Match3D.tsx')).toBe(false);
    expect(readFileSync('package.json', 'utf8')).not.toMatch(/"three"/);
  });
});
