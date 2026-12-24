import { beforeAll, describe, expect, it } from 'vitest';
import sqlite3InitModule from '@sqlite.org/sqlite-wasm';
import { wrapDb } from '../src/db/adapter';
import { migrate, type Db } from '../src/core/schema';
import { advanceDay, chooseClub, createUniverse, getUniverse, loadTeam, setLineup, startNewSeason } from '../src/core/season';
import { BOX_FIELDS, simulateGame } from '../src/core/engine';
import { capToPotential, generatePlayer, overall } from '../src/core/attributes';
import { Rng } from '../src/core/rng';
import { rookieSalary } from '../src/core/market';
import { expandArena, gateAdjust, inductRetired, organization, setStaff, setTicket, hallOfFame, clubLegends } from '../src/core/organization';
import { pressFeed } from '../src/core/press';
import { draftView } from '../src/core/leagues';
import { makeName } from '../src/core/names';

let db: Db;
const one = (sql: string, b?: unknown[]) => Number(Object.values(db.rows(sql, b)[0]!)[0]);
const ME = 4;
const SEC = BOX_FIELDS.indexOf('sec');

beforeAll(async () => {
  const sqlite3 = await sqlite3InitModule();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  db = wrapDb(new (sqlite3 as any).oo1.DB(':memory:'));
  migrate(db);
  createUniverse(db, { name: 'v010', seed: 41, id: 'v010' });
  chooseClub(db, ME);
});

describe('v0.10', () => {
  it('el potencial es un techo y los novatos cobran según su nivel', () => {
    const rng = new Rng(3);
    const p = generatePlayer(rng, { pos: 'SF', quality: 55, age: 19, season: 2026, nationality: 'ES', name: 'X' });
    const boosted = Object.fromEntries(Object.entries(p.attrs).map(([k, v]) => [k, Math.min(99, v + 15)])) as typeof p.attrs;
    const capped = capToPotential(p.attrs, boosted, 'SF', p.heightCm, p.ovr, p.ovr + 4);
    expect(overall(capped, 'SF', p.heightCm)).toBeLessThanOrEqual(p.ovr + 5);
    expect(rookieSalary(45, 50)).toBe(50_000);
    expect(rookieSalary(60, 75)).toBeGreaterThan(rookieSalary(50, 55));
    // Ningún canterano nace con potencial de estrella en masa: menos del 15 % por encima de 70.
    const pots = db.rows<{ p: number }>('SELECT potential AS p FROM player WHERE youth > 0').map((r) => r.p);
    expect(pots.filter((x) => x > 70).length / pots.length).toBeLessThan(0.15);
  });

  it('nombres variados y sin apellidos de jugadores famosos', () => {
    const used = new Set<string>();
    const rng = new Rng(9);
    const names = Array.from({ length: 300 }, () => makeName(rng, 'ES', used));
    expect(new Set(names.map((n) => n.split(' ')[1])).size).toBeGreaterThan(80);
    for (const n of ['GE', 'FI', 'CM', 'CZ']) for (let k = 0; k < 40; k++) expect(makeName(rng, n, used)).not.toMatch(/Shengelia|Markkanen|Embiid|Satoransk/);
  });

  it('los minutos fijados a mano se cumplen con un margen de pocos minutos', () => {
    const ids = db.rows<{ id: number }>('SELECT p.id FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = 2026 WHERE p.club_id = ? ORDER BY a.ovr DESC', [ME]).map((x) => x.id);
    const tgt = [30, 30, 28, 26, 24, 20, 18, 14, 10, 0, 0, 0];
    setLineup(db, ME, [null, null, null, null, null], {}, {}, undefined, Object.fromEntries(ids.map((id, i) => [id, tgt[i] ?? 0])));
    const sum = new Map<number, number>();
    const N = 24;
    for (let g = 0; g < N; g++) {
      const r = simulateGame(loadTeam(db, ME, 2026, 1), loadTeam(db, 5, 2026, 1), 300 + g);
      for (const [pid, b] of r.box) if (r.side.get(pid) === 0) sum.set(pid, (sum.get(pid) ?? 0) + b[SEC]! / 60);
    }
    ids.forEach((id, i) => expect(Math.abs((sum.get(id) ?? 0) / N - (tgt[i] ?? 0))).toBeLessThan(8.5)); // v0.35: solo hay un ala-pívot con minutos y el segundo pívot le cubre
    for (const id of ids.slice(9)) expect((sum.get(id) ?? 0) / N).toBeLessThan(1);
    setLineup(db, ME, [null, null, null, null, null], {}, {});
  });

  it('jugadas diseñadas, faltas tácticas y agotar posesión', () => {
    const H = loadTeam(db, ME, 2026, 1);
    const A = loadTeam(db, 5, 2026, 1);
    let base = 0;
    let play = 0;
    for (let g = 0; g < 20; g++) {
      const fga3 = (r: ReturnType<typeof simulateGame>) => [...r.box].filter(([p]) => r.side.get(p) === 0).reduce((a, [, b]) => a + b[BOX_FIELDS.indexOf('fga3')]!, 0);
      base += fga3(simulateGame(H, A, 700 + g));
      play += fga3(simulateGame(H, A, 700 + g, { interventions: Array.from({ length: 70 }, (_, k) => ({ at: 2 * k, side: 0 as const, kind: 'play' as const, play: 'tirador' as const })) }));
    }
    expect(play).toBeGreaterThan(base * 1.2);
  });

  it('cuerpo técnico, entradas, pabellón y afición', () => {
    db.exec('UPDATE club SET cash = 30000000 WHERE id = ?', [ME]);
    const before = organization(db, ME);
    expect(setStaff(db, ME, 'doctor', before.staff.doctor + 1).ok).toBe(true);
    expect(organization(db, ME).staff.doctor).toBe(before.staff.doctor + 1);
    expect(organization(db, ME).cash).toBeLessThan(before.cash);
    expect(setTicket(db, ME, 'alto').ok).toBe(true);
    expect(expandArena(db, ME).ok).toBe(true);
    expect(organization(db, ME).arena.arena).toBe(before.arena.arena + 1);
    // Entradas: caras dan más por entrada pero menos gente; automático elige caras si se llena.
    expect(gateAdjust({ arena: 3, ticket: 'auto', fans: 50, vip: 0 }, 1).ticket).toBe('alto');
    expect(gateAdjust({ arena: 3, ticket: 'auto', fans: 50, vip: 0 }, 0.4).ticket).toBe('bajo');
    expect(gateAdjust({ arena: 4, ticket: 'normal', fans: 50, vip: 0 }, 0.7).mult).toBeCloseTo(1.05);
    // v0.24: ampliar solo da dinero si te quedas sin entradas.
    expect(gateAdjust({ arena: 3, ticket: 'normal', fans: 50, vip: 0 }, 1.3).fill).toBeCloseTo(1.05);
    expect(gateAdjust({ arena: 4, ticket: 'normal', fans: 50, vip: 0 }, 1.3).fill).toBeCloseTo(1.2);
    setTicket(db, ME, 'auto');
  });

  it('prensa, salón de la fama y draft', () => {
    for (let k = 0; k < 6; k++) advanceDay(db);
    const feed = pressFeed(db, 50);
    expect(feed.some((r) => r.kind === 'cronica')).toBe(true);
    expect(feed.some((r) => r.text.includes('líder'))).toBe(true);
    expect(one('SELECT COUNT(*) FROM club WHERE fans <> 50')).toBeGreaterThan(10);
    // Un MVP retirado entra en el salón de la fama.
    const p = db.rows<{ id: number }>('SELECT id FROM player WHERE club_id = ? LIMIT 1', [ME])[0]!.id;
    db.exec("INSERT INTO award (season, competition_id, award, rank, player_id, club_id, value) VALUES (2026, 1, 'mvp', 1, ?, ?, 1)", [p, ME]);
    const ev: string[] = [];
    inductRetired(db, 2026, [p], ME, ev);
    expect(hallOfFame(db).some((h) => h.player_id === p)).toBe(true);
    expect(clubLegends(db, ME).points.length).toBeGreaterThan(0);
    let guard = 0;
    while (getUniverse(db)!.phase !== 'fin' && guard++ < 400) advanceDay(db);
    startNewSeason(db);
    const d = draftView(db);
    expect(d.season).toBe(2027);
    expect(d.picks.length).toBeGreaterThan(5);
    expect(d.picks[0]!.pick).toBe(1);
  }, 300_000);
});
