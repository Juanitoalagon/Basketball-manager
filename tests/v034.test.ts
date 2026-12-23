import { beforeAll, describe, expect, it } from 'vitest';
import sqlite3InitModule from '@sqlite.org/sqlite-wasm';
import { wrapDb } from '../src/db/adapter';
import { migrate, type Db } from '../src/core/schema';
import { chooseClub, createUniverse, loadTeam } from '../src/core/season';
import { BUILTIN_PACK, applyDataFixes } from '../src/core/realpack';
import { LEVEL_BASE, levelCurve, levelGoal, levelShift } from '../src/core/level';
import { pruneOld, tidyLight, uniqueNames } from '../src/core/tidy';
import { poachRound } from '../src/core/freeagency';
import { BOX_FIELDS, type EngineTeam, TEND_KEYS, naturalTendencies, simulateGame } from '../src/core/engine';
import { closest, similar } from '../src/core/similar';
import { HIST } from '../src/data/historicos';
import { blockScore, gradeOf, playerProfile } from '../src/core/profile';
import { ATTR_KEYS, type Attrs } from '../src/core/attributes';
import { LEAGUES } from '../src/core/leagues';
import { PO_SIZE } from '../src/core/names';
import { Rng } from '../src/core/rng';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let s3: any;
let db: Db;
let me = 0;
const one = (s: string, p: (string | number | null)[] = []) => Number(Object.values(db.rows<Record<string, number>>(s, p)[0]!)[0]);
beforeAll(async () => {
  s3 = await sqlite3InitModule();
  db = wrapDb(new s3.oo1.DB(':memory:'), s3);
  migrate(db);
  createUniverse(db, { name: 'v034', seed: 34, id: 'v034', pack: BUILTIN_PACK });
  me = one("SELECT id FROM club WHERE short = 'ZAR' AND country = 'ES'");
  chooseClub(db, me);
  applyDataFixes(db);
}, 300000);

describe('v0.34: base de datos más rápida', () => {
  it('las sentencias reutilizadas devuelven lo mismo que las normales', () => {
    const slow = wrapDb(new s3.oo1.DB(':memory:'));
    const fast = wrapDb(new s3.oo1.DB(':memory:'), s3);
    for (const d of [slow, fast]) {
      d.exec('CREATE TABLE t (a INTEGER, b REAL, c TEXT, d TEXT); CREATE INDEX ti ON t(a)');
      for (let i = 0; i < 20; i++) d.exec('INSERT INTO t VALUES (?,?,?,?)', [i, i / 3, `ñandú «${i}» 🏀`, i % 3 ? null : 'x']);
    }
    const q = 'SELECT a, b, c, d FROM t WHERE a >= ? ORDER BY a';
    for (const from of [0, 7, 19, 40]) expect(fast.rows(q, [from])).toEqual(slow.rows(q, [from]));
    expect(fast.rows('SELECT COUNT(*) AS n FROM t WHERE d IS ?', [null])).toEqual([{ n: 13 }]);
  });
  it('un parámetro que falta no hereda el valor de la llamada anterior', () => {
    const d = wrapDb(new s3.oo1.DB(':memory:'), s3);
    expect(d.rows('SELECT ? AS a, ? AS b', [1, 2])).toEqual([{ a: 1, b: 2 }]);
    expect(d.rows('SELECT ? AS a, ? AS b', [3])).toEqual([{ a: 3, b: null }]);
  });
  it('sigue bien después de cambiar una tabla', () => {
    const d = wrapDb(new s3.oo1.DB(':memory:'), s3);
    d.exec('CREATE TABLE t (a INTEGER)');
    d.exec('INSERT INTO t VALUES (?)', [1]);
    expect(d.rows('SELECT * FROM t')).toEqual([{ a: 1 }]);
    d.exec('ALTER TABLE t ADD COLUMN b INTEGER DEFAULT 5');
    expect(d.rows('SELECT * FROM t')).toEqual([{ a: 1, b: 5 }]);
  });
});

describe('v0.34: nivel general estable', () => {
  const world = (up: number) => Array.from({ length: 2000 }, (_, i) => { const r = i + 1; let v = LEVEL_BASE[11]!; const K = [5, 10, 25, 50, 100, 150, 250, 400, 600, 900, 1300, 1800]; for (let k = 0; k < K.length; k++) if (r <= K[k]!) { v = LEVEL_BASE[k]!; break; } return v + up; });
  it('una partida normal no se toca; una inflada baja como mucho 1 punto al año', () => {
    const flat = levelCurve(world(0));
    expect(Math.abs(levelShift(flat, levelGoal(null), 100))).toBeLessThan(2);
    const high = levelCurve(world(6));
    const g1 = levelGoal(high);
    high.forEach((h, i) => { expect(h - g1[i]!).toBeLessThanOrEqual(1.0001); expect(g1[i]!).toBeGreaterThanOrEqual(LEVEL_BASE[i]!); });
  });
  it('el ajuste está limitado y se apaga en los puestos de abajo', () => {
    const cur = LEVEL_BASE.map((x) => x + 20);
    expect(levelShift(cur, [...LEVEL_BASE], 3)).toBe(4);
    expect(levelShift(cur, [...LEVEL_BASE], 5000)).toBe(0);
  });
});

describe('v0.34: repaso de datos', () => {
  it('arregla potenciales, contratos y dorsales', () => {
    const [a, b] = db.rows<{ id: number }>('SELECT id FROM player WHERE club_id = ? AND retired = 0 AND youth = 0 ORDER BY id LIMIT 2', [me]).map((r) => r.id) as [number, number];
    db.exec('UPDATE player SET potential = 10, potential_est = 10 WHERE id = ?', [a]);
    db.exec('UPDATE player SET number = (SELECT number FROM player WHERE id = ?) WHERE id = ?', [a, b]);
    db.exec('UPDATE contract SET club_id = (SELECT MIN(id) FROM club WHERE id <> ?) WHERE player_id = ?', [me, a]);
    tidyLight(db, 2026);
    expect(one('SELECT COUNT(*) FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = 2026 WHERE p.retired = 0 AND a.ovr > MIN(p.potential, p.potential_est)')).toBe(0);
    expect(one('SELECT club_id FROM contract WHERE player_id = ?', [a])).toBe(me);
    expect(one('SELECT COUNT(*) FROM (SELECT number FROM player WHERE club_id = ? AND retired = 0 AND youth = 0 GROUP BY number HAVING COUNT(*) > 1)', [me])).toBe(0);
  });
  it('dos inventados con el mismo nombre: uno cambia; los reales, nunca', () => {
    const g = db.rows<{ id: number }>("SELECT id FROM player WHERE origin <> 'real' AND retired = 0 AND club_id IS NOT ? AND club_id IS NOT NULL LIMIT 1", [me])[0]!.id;
    const r = db.rows<{ id: number; name: string }>("SELECT id, name FROM player WHERE origin = 'real' AND retired = 0 AND club_id IS NOT NULL AND name NOT IN (SELECT name FROM player GROUP BY name HAVING COUNT(*) > 1) LIMIT 1")[0]!;
    db.exec('UPDATE player SET name = ? WHERE id = ?', [r.name, g]);
    expect(uniqueNames(db, 1)).toBeGreaterThanOrEqual(1);
    expect(db.rows<{ name: string }>('SELECT name FROM player WHERE id = ?', [r.id])[0]!.name).toBe(r.name);
    expect(db.rows<{ name: string }>('SELECT name FROM player WHERE id = ?', [g])[0]!.name).not.toBe(r.name);
  });
  it('la limpieza de partidos viejos no toca los de tu club', () => {
    db.exec("INSERT INTO game (id, season, competition_id, day, seed, home_id, away_id, status, stage) SELECT 9000001, 2020, 1, 1, 1, ?, id, 'jugado', 'regular' FROM club WHERE id <> ? LIMIT 1", [me, me]);
    db.exec("INSERT INTO game (id, season, competition_id, day, seed, home_id, away_id, status, stage) SELECT 9000002, 2020, 1, 1, 1, MIN(id), MAX(id), 'jugado', 'regular' FROM club WHERE id <> ?", [me]);
    const cols = db.rows<{ name: string }>('PRAGMA table_info(game_shots)').map((c) => c.name);
    for (const g of [9000001, 9000002]) db.exec(`INSERT INTO game_shots (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`, cols.map((c) => (c === 'game_id' ? g : c === 'data' ? '[]' : 0)));
    pruneOld(db, 2026, me);
    expect(db.rows<{ game_id: number }>('SELECT game_id FROM game_shots WHERE game_id >= 9000001').map((x) => x.game_id)).toEqual([9000001]);
    db.exec('DELETE FROM game_shots WHERE game_id >= 9000001');
    db.exec('DELETE FROM game WHERE id >= 9000001');
  });
  it('una estrella en un club pequeño de la IA acaba traspasada, con dinero de por medio', () => {
    const club = db.rows<{ id: number; cash: number }>('SELECT id, cash FROM club WHERE competition_id = 2 AND id <> ? ORDER BY reputation LIMIT 1', [me])[0]!;
    const p = one('SELECT id FROM player WHERE club_id = ? AND retired = 0 AND youth = 0 ORDER BY id LIMIT 1', [club.id]);
    db.exec('UPDATE player_attributes SET ovr = 84 WHERE player_id = ? AND season = 2026', [p]);
    db.exec('UPDATE player SET potential = 86, potential_est = 86 WHERE id = ?', [p]);
    db.exec('UPDATE club SET cash = 40000000, budget = budget + 15000000 WHERE competition_id = 1 AND id <> ?', [me]);
    db.exec("DELETE FROM transfer WHERE player_id = ?", [p]);
    db.exec('UPDATE contract SET clause = 1000000 WHERE player_id = ?', [p]);
    const out = poachRound(db, 2026, me, new Rng(3), 5);
    expect(out.length).toBeGreaterThanOrEqual(1);
    const now = one('SELECT club_id FROM player WHERE id = ?', [p]);
    expect(now).not.toBe(club.id);
    expect(one('SELECT cash FROM club WHERE id = ?', [club.id])).toBe(club.cash + 1_000_000);
    expect(one('SELECT club_id FROM contract WHERE player_id = ?', [p])).toBe(now);
  });
});

/** Puntos por partido y % de tiros del primero de un equipo. */
function star(up: number, tend?: EngineTeam['players'][number]['tend'], n = 60) {
  const [h, a] = db.rows<{ id: number }>('SELECT id FROM club WHERE competition_id = 1 AND id <> ? ORDER BY id LIMIT 2', [me]).map((r) => r.id) as [number, number];
  const H = loadTeam(db, h, 2026);
  const A = loadTeam(db, a, 2026);
  const s = H.players[0]!;
  H.players = H.players.map((p) => (p.id === s.id ? { ...p, attrs: Object.fromEntries(ATTR_KEYS.map((k) => [k, Math.min(99, p.attrs[k] + up)])) as Attrs, ...(tend ? { tend } : {}) } : p));
  const t = { pts: 0, fga: 0, team: 0, fta: 0, tov: 0, ast: 0 };
  const I = (k: (typeof BOX_FIELDS)[number]) => BOX_FIELDS.indexOf(k);
  for (let i = 0; i < n; i++) {
    const g = simulateGame(H, A, 1000 + i);
    for (const p of H.players) {
      const b = g.box.get(p.id);
      if (!b) continue;
      const f = b[I('fga2')]! + b[I('fga3')]!;
      t.team += f;
      if (p.id === s.id) { t.pts += b[I('pts')]!; t.fga += f; t.fta += b[I('fta')]!; t.tov += b[I('tov')]!; t.ast += b[I('ast')]!; }
    }
  }
  return { pts: t.pts / n, share: t.fga / t.team, fta: t.fta / n, tov: t.tov / n, ast: t.ast / n, attrs: s.attrs, h: s.height_cm };
}

describe('v0.34: tiros según la diferencia de nivel', () => {
  it('cuanto mejor es que los suyos, más tira y anota; uno muy superior puede dominar', () => {
    const same = star(0);
    const top = star(28);
    expect(same.share).toBeLessThan(0.3);
    expect(top.share).toBeGreaterThan(same.share);
    expect(top.pts).toBeGreaterThan(same.pts * 1.5);
    expect(top.pts).toBeGreaterThan(24);
  });
});

describe('v0.34: tendencias nuevas', () => {
  it('sin ajustar, el partido es el mismo; ajustadas, se notan', () => {
    const base = star(0);
    const nat = naturalTendencies(base.attrs, base.h);
    for (const k of TEND_KEYS) { expect(nat[k]).toBeGreaterThanOrEqual(1); expect(nat[k]).toBeLessThanOrEqual(99); }
    const nothing = star(0, { bote: nat.bote, contacto: nat.contacto, riesgo: nat.riesgo });
    expect(nothing.pts).toBe(base.pts);
    const hi = star(0, { contacto: 99 }, 160);
    const lo = star(0, { contacto: 1 }, 160);
    expect(hi.fta).toBeGreaterThan(lo.fta * 1.15);
    const risky = star(0, { riesgo: 99 }, 160);
    const safe = star(0, { riesgo: 1 }, 160);
    expect(risky.ast).toBeGreaterThan(safe.ast);
  });
});

describe('v0.34: ficha del jugador', () => {
  it('seis bloques con nota y una frase', () => {
    const id = one('SELECT p.id FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = 2026 WHERE p.club_id = ? AND p.retired = 0 ORDER BY a.ovr DESC LIMIT 1', [me]);
    const p = playerProfile(db, id)!;
    expect(p.blocks.map((b) => b.key)).toEqual(['tiro', 'crea', 'dentro', 'def', 'fis', 'men']);
    for (const b of p.blocks) { expect(b.pct).toBeGreaterThanOrEqual(0); expect(b.pct).toBeLessThanOrEqual(100); expect(gradeOf(b.score)).toBe(b.grade); }
    expect(p.text.endsWith('.')).toBe(true);
    expect(p.strong.some((k) => p.weak.includes(k))).toBe(false);
  });
  it('la defensa de un pívot no se hunde por no robar', () => {
    const a = Object.fromEntries(ATTR_KEYS.map((k) => [k, 50])) as Attrs;
    Object.assign(a, { intd: 90, blk: 90, intim: 90, dreb: 90, hlpd: 80 });
    expect(blockScore(a, 'def')).toBeGreaterThanOrEqual(78);
  });
});

describe('v0.34: parecidos históricos', () => {
  it('los datos son completos y con sentido', () => {
    expect(HIST.length).toBeGreaterThan(900);
    for (const r of HIST) {
      expect(r.length).toBe(18);
      expect(['PG', 'SG', 'SF', 'PF', 'C']).toContain(r[1]);
      expect(r[2] as number).toBeGreaterThan(155);
      expect(r[2] as number).toBeLessThan(235);
      for (let i = 9; i < 18; i++) { expect(r[i] as number).toBeGreaterThanOrEqual(0); expect(r[i] as number).toBeLessThanOrEqual(99); }
    }
    // Comprobación con cifras conocidas: Jordan, 1987-1989.
    const mj = HIST.find((r) => r[0] === 'Michael Jordan')!;
    expect(mj[6]).toBeCloseTo(34.9, 1);
  });
  it('alguien con el perfil de un histórico se parece a él', () => {
    const f = (r: readonly (string | number)[]) => ({ uso: r[9], tres: r[10], tl: r[11], faltas: r[12], reo: r[13], red: r[14], pase: r[15], robo: r[16], tapon: r[17] }) as Record<'uso' | 'tres' | 'tl' | 'faltas' | 'reo' | 'red' | 'pase' | 'robo' | 'tapon', number>;
    for (const n of ['Magic Johnson', 'Tim Duncan', 'Jason Terry']) {
      const r = HIST.find((x) => x[0] === n)!;
      const l = closest(f(r), r[2] as number, r[1] as 'PG', r[5] as number)[0]!;
      expect(l.name).toBe(n);
      expect(l.match).toBe(100);
    }
  });
  it('a un jugador de Primera FEB no se le inventa un parecido', () => {
    const id = one('SELECT p.id FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = 2026 WHERE a.ovr BETWEEN 50 AND 62 AND p.retired = 0 LIMIT 1');
    const s = similar(db, id, 60, 66)!;
    expect([s.now, s.floor, s.ceiling]).toEqual([null, null, null]);
    const star1 = one("SELECT id FROM player WHERE name = 'Victor Wembanyama'");
    expect(similar(db, star1, null, 97)!.ceiling!.like.length).toBe(5);
  });
  it('los playoffs de cada liga coinciden con los que usa la interfaz', () => {
    for (const l of LEAGUES) expect(PO_SIZE[l.id]).toBe(l.po);
  });
});
