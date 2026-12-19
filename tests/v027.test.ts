import { beforeAll, describe, expect, it } from 'vitest';
import sqlite3InitModule from '@sqlite.org/sqlite-wasm';
import { wrapDb } from '../src/db/adapter';
import { migrate, type Db } from '../src/core/schema';
import { advanceDay, chooseClub, createUniverse, getUniverse } from '../src/core/season';
import { BUILTIN_PACK, applyDataFixes } from '../src/core/realpack';
import { clubTeamRecords, setStaff, staffOf } from '../src/core/organization';
import { tradeValue, currentSellerWants } from '../src/core/transfers';
import { dynamicRatings, trainingLog } from '../src/core/training';
import { posMinutes } from '../src/core/queries';
import { NCAA } from '../src/core/leagues';

let db: Db;
let zar = 0;
beforeAll(async () => {
  const sqlite3 = await sqlite3InitModule();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  db = wrapDb(new (sqlite3 as any).oo1.DB(':memory:'));
  migrate(db);
  createUniverse(db, { name: 'v027', seed: 27, id: 'v027', pack: BUILTIN_PACK });
  zar = db.rows<{ id: number }>("SELECT id FROM club WHERE short = 'ZAR' AND country = 'ES'")[0]!.id;
  chooseClub(db, zar);
  applyDataFixes(db);
  for (let i = 0; i < 40; i++) advanceDay(db);
}, 600000);

const clubOfName = (name: string) => db.rows<{ short: string | null }>('SELECT c.short FROM player p LEFT JOIN club c ON c.id = p.club_id WHERE p.name = ?', [name])[0]?.short ?? null;

describe('v0.27', () => {
  it('mercado real, Joksimovic y NCAA', () => {
    expect(clubOfName('Mike Tobey')).toBe('UNI');
    expect(clubOfName('Elias Valtonen')).toBe('AND');
    expect(clubOfName('Sekou Doumbouya')).not.toBe('BUR');
    const jk = db.rows<{ ovr: number; potential: number }>("SELECT a.ovr, p.potential FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = 2026 WHERE p.name = 'Stefan Joksimovic'")[0]!;
    expect(jk.ovr).toBeGreaterThanOrEqual(66);
    expect(jk.potential).toBeGreaterThanOrEqual(90);
    expect(db.rows<{ n: number }>('SELECT COUNT(*) AS n FROM club WHERE competition_id = ?', [NCAA])[0]!.n).toBe(32);
    expect(db.rows<{ name: string }>("SELECT c.name FROM player p JOIN club c ON c.id = p.club_id WHERE p.name = 'Tyran Stokes'")[0]?.name).toBe('Kansas');
    expect(db.rows<{ name: string }>("SELECT c.name FROM player p JOIN club c ON c.id = p.club_id WHERE p.name = 'Ian Platteeuw'")[0]?.name).toBe('Davidson');
    // La NCAA sigue con 30 jornadas.
    const g = db.rows<{ n: number }>("SELECT COUNT(*) AS n FROM game WHERE season = 2026 AND competition_id = ? AND stage = 'regular' AND (home_id = (SELECT id FROM club WHERE name = 'Kansas') OR away_id = (SELECT id FROM club WHERE name = 'Kansas'))", [NCAA])[0]!.n;
    expect(g).toBe(30);
  });
  it('un intercambio no cuesta más que comprar', () => {
    const mine = db.rows<{ id: number }>('SELECT id FROM player WHERE club_id = ? ORDER BY id LIMIT 1', [zar])[0]!.id;
    const others = db.rows<{ id: number }>("SELECT p.id FROM player p JOIN club c ON c.id = p.club_id WHERE c.competition_id = 1 AND c.id <> ? AND NOT EXISTS (SELECT 1 FROM loan l WHERE l.player_id = p.id) LIMIT 25", [zar]);
    for (const o of others) {
      const v = tradeValue(db, { give: [mine], get: o.id, cash: 0 });
      expect(v.wanted).toBeLessThanOrEqual(Math.round(currentSellerWants(db, o.id, zar) / 5000) * 5000 + 5000);
      expect(v.offered).toBeLessThanOrEqual(v.wanted + 5000);
    }
  });
  it('bajar el cuerpo técnico devuelve lo pagado', () => {
    db.exec('UPDATE club SET cash = 5000000 WHERE id = ?', [zar]);
    const lvl = staffOf(db, zar).assistant;
    const c0 = db.rows<{ cash: number }>('SELECT cash FROM club WHERE id = ?', [zar])[0]!.cash;
    expect(setStaff(db, zar, 'assistant', lvl + 1).ok).toBe(true);
    const c1 = db.rows<{ cash: number }>('SELECT cash FROM club WHERE id = ?', [zar])[0]!.cash;
    expect(c1).toBeLessThan(c0);
    setStaff(db, zar, 'assistant', lvl);
    const c2 = db.rows<{ cash: number }>('SELECT cash FROM club WHERE id = ?', [zar])[0]!.cash;
    expect(c2).toBe(c0);
    const log = db.rows<{ reason: string }>('SELECT reason FROM cash_log ORDER BY id DESC LIMIT 5');
    expect(log.length).toBeGreaterThan(0);
    expect(log.every((r) => r.reason && r.reason.length > 0)).toBe(true);
  });
  it('MVP del partido, minutos por puesto, récords del equipo', () => {
    const played = db.rows<{ n: number }>("SELECT COUNT(*) AS n FROM game WHERE season = 2026 AND competition_id = 1 AND status = 'jugado'")[0]!.n;
    expect(played).toBeGreaterThan(0);
    const mvps = db.rows<{ n: number }>('SELECT COUNT(*) AS n FROM game_mvp g JOIN game x ON x.id = g.game_id WHERE x.competition_id = 1')[0]!.n;
    expect(mvps).toBe(played);
    const pm = posMinutes(db, zar, 2026);
    expect(pm.length).toBeGreaterThan(5);
    const tr = clubTeamRecords(db, zar);
    expect(tr.length).toBeGreaterThan(0);
  });
  it('medias por rendimiento y registro de entrenamiento', () => {
    const ev = dynamicRatings(db, getUniverse(db)!.game_season);
    expect(Array.isArray(ev)).toBe(true);
    const moved = db.rows<{ v: string }>("SELECT value AS v FROM settings WHERE key = 'dyn.2026'")[0];
    expect(moved).toBeTruthy();
    expect(trainingLog(db, zar, 2026)).toBeTruthy();
  });
  it('copas: Supercopa y jugador del mes', () => {
    const sc = db.rows<{ champion_id: number | null }>('SELECT champion_id FROM season_result WHERE season = 2026 AND competition_id = 16')[0];
    console.log('supercopa', JSON.stringify(sc), 'day', getUniverse(db)!.game_day, 'months', db.rows<{ n: number }>('SELECT COUNT(*) AS n FROM month_award')[0]!.n);
    expect(sc?.champion_id).toBeTruthy();
  });
});
