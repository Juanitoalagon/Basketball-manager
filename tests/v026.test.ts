import { beforeAll, describe, expect, it } from 'vitest';
import sqlite3InitModule from '@sqlite.org/sqlite-wasm';
import { wrapDb } from '../src/db/adapter';
import { migrate, type Db } from '../src/core/schema';
import { advanceDay, chooseClub, createUniverse, loadTeam } from '../src/core/season';
import { BUILTIN_PACK, applyDataFixes } from '../src/core/realpack';
import { simulateGame } from '../src/core/engine';
import { clubLegends, markCelebrated, pendingTitles } from '../src/core/organization';
import { nationalTeams } from '../src/core/nationals';
import { playerDetail, playerLines } from '../src/core/queries';
import { records } from '../src/core/awards';
import { rootsOf } from '../src/core/passports';
import { aiLoans } from '../src/core/club';
import { Rng } from '../src/core/rng';
import { GLEAGUE, NBA, gleagueAffiliates, gleagueMoves } from '../src/core/leagues';

let db: Db;
let zar = 0;
beforeAll(async () => {
  const sqlite3 = await sqlite3InitModule();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  db = wrapDb(new (sqlite3 as any).oo1.DB(':memory:'));
  migrate(db);
  createUniverse(db, { name: 'v026', seed: 26, id: 'v026', pack: BUILTIN_PACK });
  zar = db.rows<{ id: number }>("SELECT id FROM club WHERE short = 'ZAR' AND country = 'ES'")[0]!.id;
  chooseClub(db, zar);
  applyDataFixes(db);
  for (let i = 0; i < 12; i++) advanceDay(db);
}, 300000);

const clubOfName = (name: string) => db.rows<{ short: string | null }>('SELECT c.short FROM player p LEFT JOIN club c ON c.id = p.club_id WHERE p.name = ?', [name])[0]?.short ?? null;

describe('v0.26', () => {
  it('mercado real de diciembre', () => {
    expect(clubOfName('Dain Dainja')).toBe('FCB');
    expect(clubOfName('Max Shulga')).toBe('CAN');
    expect(db.rows("SELECT 1 FROM loan l JOIN player p ON p.id = l.player_id WHERE p.name = 'Max Shulga'").length).toBe(1);
    expect(clubOfName('Nemanja Nedovic')).toBe('UNI');
    expect(clubOfName('Jordan Sakho')).toBe('BRE');
    expect(clubOfName('Jonathan Kasibabu')).not.toBe('BRE');
  });

  it('récords del club en un partido, dobles-dobles y ranking ampliable', () => {
    const l = clubLegends(db, zar, 50);
    expect(l.gameRecords.pts!.length).toBeGreaterThan(0);
    expect(Array.isArray(l.dd)).toBe(true);
    expect(clubLegends(db, zar, 20).ranking.length).toBeLessThanOrEqual(20);
    const rec = records(db);
    expect(Array.isArray(rec.career.dd)).toBe(true);
  });

  it('net rating con cada jugador en pista', () => {
    const comp = db.rows<{ c: number }>('SELECT competition_id AS c FROM club WHERE id = ?', [zar])[0]!.c;
    const lines = playerLines(db, 2026, comp, 'regular', zar);
    expect(lines.some((x) => x.onNet !== null)).toBe(true);
  });

  it('cartel de campeón una vez por título', () => {
    expect(pendingTitles(db)).toEqual([]);
    db.exec('INSERT OR REPLACE INTO season_result (season, competition_id, champion_id) VALUES (2025, 3, ?)', [zar]);
    expect(pendingTitles(db).length).toBe(1);
    markCelebrated(db);
    expect(pendingTitles(db).length).toBe(0);
    db.exec('DELETE FROM season_result WHERE season = 2025');
  });

  it('selecciones con su convocatoria', () => {
    const t = nationalTeams(db);
    const es = t.find((x) => x.code === 'ES')!;
    expect(es.players.length).toBe(12);
    expect(es.players[0]!.name.length).toBeGreaterThan(0);
  });

  it('un retirado sin atributos no rompe su ficha', () => {
    const id = db.rows<{ id: number }>('SELECT id FROM player WHERE club_id IS NULL AND retired = 0 LIMIT 1')[0]!.id;
    db.exec('UPDATE player SET retired = 1 WHERE id = ?', [id]);
    db.exec('DELETE FROM player_attributes WHERE player_id = ?', [id]);
    expect(() => playerDetail(db, id)).not.toThrow();
  });

  it('raíces de Cotonú: 12 % y repartidas', () => {
    const got: string[] = [];
    for (let i = 1; i <= 3000; i++) { const r = rootsOf(i, 'US'); if (r) got.push(r.code); }
    expect(got.length).toBeGreaterThan(250);
    expect(got.length).toBeLessThan(470);
    expect(new Set(got).size).toBeGreaterThan(3);
  });

  it('la IA cede jóvenes sin minutos', () => {
    let n = 0;
    for (let k = 0; k < 4; k++) n += aiLoans(db, new Rng(100 + k), zar, 5).length;
    const loans = db.rows<{ n: number }>('SELECT COUNT(*) AS n FROM loan')[0]!.n;
    expect(loans).toBeGreaterThan(1);
    void n;
  });

  it('flotar automático a un mal tirador exterior', () => {
    const ids = db.rows<{ id: number }>('SELECT id FROM club WHERE competition_id = 1 LIMIT 2').map((r) => r.id);
    const h = loadTeam(db, ids[0]!, 2026);
    const a = loadTeam(db, ids[1]!, 2026);
    const wings = a.players.filter((p) => p.pos1 === 'SF' || p.pos1 === 'SG');
    for (const w of wings) w.attrs = { ...w.attrs, sht3: 20, offb: 30 };
    const r = simulateGame(h, a, 11, { pbp: true, timeline: true });
    const seen = r.timeline!.some((t) => t.defs?.[0]?.special?.auto && wings.some((w) => w.id === t.defs![0].special!.id));
    expect(seen).toBe(true);
  });

  it('G League: 30 equipos afiliados, con cláusula y que suben a la NBA', () => {
    const gl = db.rows<{ id: number }>('SELECT id FROM club WHERE competition_id = ?', [GLEAGUE]);
    expect(gl.length).toBe(30);
    expect(gleagueAffiliates(db).size).toBe(30);
    expect(db.rows<{ n: number }>("SELECT COUNT(*) AS n FROM game WHERE competition_id = ? AND season = 2026", [GLEAGUE])[0]!.n).toBeGreaterThan(300);
    const withClause = db.rows<{ n: number }>('SELECT COUNT(*) AS n FROM contract k JOIN club c ON c.id = k.club_id WHERE c.competition_id = ? AND k.clause > 0', [GLEAGUE])[0]!.n;
    expect(withClause).toBeGreaterThan(300);
    const [g, nba] = [...gleagueAffiliates(db).entries()][0]!;
    const keep = db.rows<{ id: number }>('SELECT id FROM player WHERE club_id = ? ORDER BY id LIMIT 11', [nba]).map((r) => r.id);
    db.exec(`UPDATE player SET club_id = NULL WHERE club_id = ? AND id NOT IN (${keep.join(',')})`, [nba]);
    const ups = gleagueMoves(db, 2026, zar);
    expect(ups.length).toBeGreaterThan(0);
    expect(db.rows('SELECT 1 FROM club WHERE id = ? AND competition_id = ?', [nba, NBA]).length).toBe(1);
    void g;
  });

  it('leyendas: cuenta todos sus partidos con el club, no una sola fila', () => {
    const pid = db.rows<{ id: number }>('SELECT id FROM player WHERE club_id = ? LIMIT 1', [zar])[0]!.id;
    db.exec("INSERT OR REPLACE INTO player_season_stats (season, competition_id, stage, player_id, club_id, source, gp, pts) VALUES (2020, 1, 'regular', ?, ?, 'sim', 3, 30), (2021, 1, 'regular', ?, ?, 'sim', 40, 600)", [pid, zar, pid, zar]);
    expect(clubLegends(db, zar, 50).ranking.some((r) => r.player_id === pid)).toBe(true);
  });
});
