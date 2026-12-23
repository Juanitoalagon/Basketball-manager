import { beforeAll, describe, expect, it } from 'vitest';
import sqlite3InitModule from '@sqlite.org/sqlite-wasm';
import { wrapDb } from '../src/db/adapter';
import { migrate, type Db } from '../src/core/schema';
import { chooseClub, createUniverse } from '../src/core/season';
import { BUILTIN_PACK } from '../src/core/realpack';
import { legendRanking } from '../src/core/organization';
import { econOf, signTemporary } from '../src/core/market';
import { agentInterest, agentsEnabled, setAgents } from '../src/core/agents';
import { playerAnalysis } from '../src/core/queries';
import { NBAE_START } from '../src/core/nbaeurope';

let db: Db;
let zar = 0;
beforeAll(async () => {
  const sqlite3 = await sqlite3InitModule();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  db = wrapDb(new (sqlite3 as any).oo1.DB(':memory:'));
  migrate(db);
  createUniverse(db, { name: 'v023', seed: 23, id: 'v023', pack: BUILTIN_PACK });
  zar = db.rows<{ id: number }>("SELECT id FROM club WHERE name LIKE '%Zaragoza%' AND competition_id = 1")[0]!.id;
  chooseClub(db, zar);
}, 400_000);

describe('v0.23', () => {
  it('Isaac Nogués: gran defensor y casi nulo en ataque', () => {
    const a = db.rows<Record<string, number>>("SELECT a.* FROM player p JOIN player_attributes a ON a.player_id = p.id WHERE p.name = 'Isaac Nogués' ORDER BY a.season DESC LIMIT 1")[0]!;
    expect(a.perd).toBeGreaterThanOrEqual(a.ovr! + 15);
    expect(a.sht3).toBeLessThanOrEqual(a.ovr! - 8);
    expect(a.cre).toBeLessThanOrEqual(a.ovr! - 8);
  });
  it('leyendas del club: pesan las temporadas, la valoración y los títulos', () => {
    const ps = db.rows<{ id: number }>('SELECT id FROM player WHERE club_id = ? LIMIT 2', [zar]);
    const row = (pid: number, season: number, gp: number, pts: number) =>
      db.exec("INSERT INTO player_season_stats (season, competition_id, stage, player_id, club_id, source, gp, gs, sec, pts, drb, stl, blk) VALUES (?,1,'regular',?,?,'sim',?,?,?,?,?,?,?)", [season, pid, zar, gp, gp, gp * 1500, pts, gp * 3, gp, gp]);
    for (const s of [2020, 2021, 2022, 2023]) row(ps[0]!.id, s, 30, 300);
    row(ps[1]!.id, 2020, 34, 700);
    db.exec('INSERT INTO season_result (season, competition_id, champion_id, runner_up_id) VALUES (2021, 1, ?, NULL)', [zar]);
    const r = legendRanking(db, zar);
    expect(r[0]!.player_id).toBe(ps[0]!.id);
    expect(r[0]!.titles).toBe(1);
    expect(r[0]!.score).toBeGreaterThan(r[1]!.score);
  });
  it('un contrato temporal vale muy poco', () => {
    const fa = db.rows<{ id: number }>("SELECT p.id FROM player p WHERE p.club_id IS NULL AND p.youth = 0 AND p.retired = 0 LIMIT 1")[0]!;
    const before = econOf(db, fa.id);
    const res = signTemporary(db, zar, fa.id, 200_000, 14);
    if (!res.ok) return; // si no quiere firmar, no hay nada que comprobar
    const e = econOf(db, fa.id);
    expect(e.tempDaysLeft).not.toBeNull();
    expect(e.tempDaysLeft!).toBeLessThan(60);
    expect(e.value).toBeLessThan(Math.max(5_000, before.value * 0.2));
  });
  it('agentes: se pueden desactivar y no llaman por jugadores que no te aportan', () => {
    expect(agentsEnabled(db)).toBe(true);
    setAgents(db, false);
    expect(agentsEnabled(db)).toBe(false);
    setAgents(db, true);
    const worst = db.rows<{ id: number }>('SELECT p.id FROM player p JOIN player_attributes a ON a.player_id = p.id JOIN club c ON c.id = p.club_id WHERE c.competition_id = 2 ORDER BY a.ovr LIMIT 1')[0]!;
    expect(agentInterest(db, worst.id, zar, 2026)).toBeNull();
  });
  it('análisis: nota defensiva de los ojeadores y comparación por puesto', () => {
    const pid = db.rows<{ id: number }>('SELECT id FROM player WHERE club_id = ? LIMIT 1', [zar])[0]!.id;
    const a = playerAnalysis(db, pid, 2026);
    expect(a.defense.scout?.value).toBeGreaterThan(20);
    expect(a.defense.pos).toBeTruthy();
  });
  it('NBA Europe arranca en 2027', () => {
    expect(NBAE_START).toBe(2027);
  });
});
