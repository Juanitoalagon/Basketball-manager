import { beforeAll, describe, expect, it } from 'vitest';
import sqlite3InitModule from '@sqlite.org/sqlite-wasm';
import { wrapDb } from '../src/db/adapter';
import { migrate, type Db } from '../src/core/schema';
import { chooseClub, createUniverse, formCarry } from '../src/core/season';
import { BUILTIN_PACK, applyDataFixes } from '../src/core/realpack';
import { fansOnMove, idolsOf } from '../src/core/fans';
import { clubMarketing } from '../src/core/marketing';
import { createOwnClub, ownClubCandidates } from '../src/core/ownclub';

let db: Db;
let zar = 0;
beforeAll(async () => {
  const sqlite3 = await sqlite3InitModule();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  db = wrapDb(new (sqlite3 as any).oo1.DB(':memory:'));
  migrate(db);
  createUniverse(db, { name: 'v030', seed: 30, id: 'v030', pack: BUILTIN_PACK });
  zar = db.rows<{ id: number }>("SELECT id FROM club WHERE short = 'ZAR' AND country = 'ES'")[0]!.id;
  chooseClub(db, zar);
  applyDataFixes(db);
}, 300000);

const fans = () => db.rows<{ f: number }>('SELECT fans AS f FROM club WHERE id = ?', [zar])[0]!.f;
const pss = (pid: number, season: number, min: number) =>
  db.exec("INSERT OR REPLACE INTO player_season_stats (season, competition_id, stage, player_id, club_id, source, gp, sec) VALUES (?, 1, 'regular', ?, ?, 'sim', 30, ?)", [season, pid, zar, 30 * min * 60]);

describe('club propio', () => {
  it('crea tu club en la plaza del más flojo de la FEB', async () => {
    const sqlite3 = await sqlite3InitModule();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const d: Db = wrapDb(new (sqlite3 as any).oo1.DB(':memory:'));
    migrate(d);
    createUniverse(d, { name: 'own', seed: 31, id: 'own', pack: BUILTIN_PACK });
    const slot = ownClubCandidates(d, 2)[0]!;
    const r = createOwnClub(d, { name: 'Club Baloncesto Mi Pueblo', short: 'MIP', city: 'Mi Pueblo', colors: ['#123456', '#ffffff'], league: 2 });
    expect(r.ok).toBe(true);
    expect(r.clubId).toBe(slot.id);
    const c = d.rows<{ name: string; short: string; city: string; arena: number; budget: number; competition_id: number }>('SELECT name, short, city, arena, budget, competition_id FROM club WHERE id = ?', [slot.id])[0]!;
    expect(c).toMatchObject({ name: 'Club Baloncesto Mi Pueblo', short: 'MIP', city: 'Mi Pueblo', arena: 1, competition_id: 2 });
    const roster = d.rows<{ ovr: number; nationality: string }>('SELECT a.ovr, p.nationality FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = 2026 WHERE p.club_id = ?', [slot.id]);
    expect(roster.length).toBe(12);
    const avg = roster.reduce((a, x) => a + x.ovr, 0) / 12;
    console.log('club propio: media', avg.toFixed(1), 'presupuesto', c.budget);
    expect(avg).toBeGreaterThan(45);
    expect(avg).toBeLessThan(62);
    expect(d.rows('SELECT 1 FROM contract WHERE club_id = ?', [slot.id]).length).toBe(12);
    expect(createOwnClub(d, { name: 'Otro', short: 'MIP', city: 'X', colors: ['#000000', '#ffffff'], league: 2 }).ok).toBe(false);
  });
});

describe('v0.30', () => {
  it('medias revisadas y Bol Bol libre', () => {
    const ovr = (n: string) => db.rows<{ o: number }>('SELECT a.ovr AS o FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = 2026 WHERE p.name = ?', [n])[0]?.o;
    expect(ovr('Edy Tavares')).toBe(78); // v0.39: revisado otra vez con 13 jornadas de ACB y la Euroliga
    expect(ovr('Jassel Pérez')).toBe(76);
    const bol = db.rows<{ club_id: number | null; height_cm: number }>("SELECT club_id, height_cm FROM player WHERE name = 'Bol Bol'")[0];
    expect(bol).toBeTruthy();
    expect(bol!.club_id).toBeNull();
    expect(bol!.height_cm).toBe(221);
    for (const n of ['Luka Božić', "D'Angelo Russell", 'Pierria Henry', 'Russell Westbrook']) expect(db.rows<{ c: number | null }>('SELECT club_id AS c FROM player WHERE name = ?', [n])[0]).toEqual({ c: null });
    const tacko = db.rows<{ s: string }>("SELECT c.short AS s FROM player p JOIN club c ON c.id = p.club_id WHERE p.name = 'Tacko Fall'")[0]?.s;
    expect(tacko).toBe('PHI');
  });
  it('forma de la temporada en verano', () => {
    expect(formCarry(3, 25)).toEqual({ keep: 2, pot: 2 });
    expect(formCarry(2, 25)).toEqual({ keep: 1, pot: 1 });
    expect(formCarry(1, 25)).toEqual({ keep: 1, pot: 0 });
    expect(formCarry(-3, 25).keep).toBe(-1);
    expect(formCarry(-2, 25).keep).toBe(-1); // v0.35: simétrico
    expect(formCarry(3, 33).pot).toBe(0);
  });
  it('ídolos: marketing y enfado al vender (no si ya era residual)', () => {
    const ps = db.rows<{ id: number }>('SELECT p.id FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = 2026 WHERE p.club_id = ? ORDER BY a.ovr DESC', [zar]);
    const star = ps[0]!.id, bench = ps[ps.length - 1]!.id;
    for (const s of [2024, 2025, 2026]) { pss(star, s, 28); pss(bench, s, s === 2026 ? 6 : 20); }
    const idols = idolsOf(db, zar, 2026).map((x) => x.id);
    expect(idols).toContain(star);
    expect(clubMarketing(db, zar, 2026).players.find((p) => p.id === star)!.idol).toBe(true);
    const f0 = fans();
    fansOnMove(db, bench, zar, null);
    expect(fans()).toBe(f0);
    fansOnMove(db, star, zar, null);
    expect(fans()).toBeCloseTo(f0 - 10, 5);
    db.exec('UPDATE player SET wants_out = 1 WHERE id = ?', [star]);
    const f1 = fans();
    fansOnMove(db, star, zar, null);
    expect(fans()).toBe(f1);
  });
});
