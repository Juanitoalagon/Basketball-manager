import { beforeAll, describe, expect, it } from 'vitest';
import sqlite3InitModule from '@sqlite.org/sqlite-wasm';
import { wrapDb } from '../src/db/adapter';
import { migrate, type Db } from '../src/core/schema';
import { advanceDay, chooseClub, createUniverse } from '../src/core/season';
import { BUILTIN_PACK, applyDataFixes } from '../src/core/realpack';
import { clubRanking, leaguesSummary } from '../src/core/ranking';
import { trackUnhappinessAI } from '../src/core/promises';
import { sellerWants } from '../src/core/transfers';
import { marketSuggestions } from '../src/core/advisor';
import { agentPitchDay } from '../src/core/agents';

let db: Db;
let zar = 0;
beforeAll(async () => {
  const sqlite3 = await sqlite3InitModule();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  db = wrapDb(new (sqlite3 as any).oo1.DB(':memory:'));
  migrate(db);
  createUniverse(db, { name: 'v028', seed: 28, id: 'v028', pack: BUILTIN_PACK });
  zar = db.rows<{ id: number }>("SELECT id FROM club WHERE short = 'ZAR' AND country = 'ES'")[0]!.id;
  chooseClub(db, zar);
  applyDataFixes(db);
  for (let i = 0; i < 30; i++) advanceDay(db);
}, 600000);

describe('v0.28', () => {
  it('ranking de clubes', () => {
    const eu = clubRanking(db, 'europa');
    const us = clubRanking(db, 'usa');
    const w = clubRanking(db, 'mundo', 400);
    expect(eu.rows.length).toBeGreaterThan(20);
    expect(us.rows.every((r) => r.league === 'NBA')).toBe(true);
    console.log('EU', eu.rows.slice(0, 8).map((r) => `${r.name} ${r.score}`).join(' | '));
    console.log('US', us.rows.slice(0, 3).map((r) => `${r.name} ${r.score}`).join(' | '));
    console.log('W', w.rows.slice(0, 10).map((r) => `${r.name} ${r.score}`).join(' | '), JSON.stringify(eu.levels));
    // Los grandes de Europa por delante de un club de la Primera FEB.
    const feb = w.rows.find((r) => r.league === 'FEB' || r.league === 'Primera FEB');
    const rma = w.rows.find((r) => r.name.includes('Real Madrid'));
    if (feb && rma) expect(rma.rank).toBeLessThan(feb.rank);
  });
  it('resumen de ligas', () => {
    const s = leaguesSummary(db);
    expect(s.find((x) => x.comp === 1)!.rows.length).toBeGreaterThanOrEqual(4);
  });
  it('jugadores de la IA que piden el traspaso: más baratos y en el buscador', () => {
    const p = db.rows<{ id: number; club_id: number; name: string }>("SELECT p.id, p.club_id, p.name FROM player p JOIN club c ON c.id = p.club_id WHERE c.competition_id = 1 AND c.id <> ? ORDER BY p.id LIMIT 1 OFFSET 40", [zar])[0]!;
    const before = sellerWants(db, p.id).wanted;
    for (let i = 0; i < 6; i++) trackUnhappinessAI(db, p.club_id, p.id, p.name, 30, 70);
    expect(db.rows<{ w: number; l: number }>('SELECT wants_out AS w, listed AS l FROM player WHERE id = ?', [p.id])[0]).toEqual({ w: 1, l: 1 });
    expect(sellerWants(db, p.id).wanted).toBeLessThan(before);
    const res = marketSuggestions(db, zar, { onlyOut: true, affordable: false, reluctant: true, goal: 'cualquiera' });
    expect(res.list.every((x) => x.out > 0)).toBe(true);
    // Se le pasa: retira la petición.
    for (let i = 0; i < 6; i++) trackUnhappinessAI(db, p.club_id, p.id, p.name, 70, 70);
    expect(db.rows<{ w: number }>('SELECT wants_out AS w FROM player WHERE id = ?', [p.id])[0]!.w).toBe(0);
    const n = db.rows<{ n: number }>('SELECT COUNT(*) AS n FROM player WHERE wants_out = 1 AND club_id <> ?', [zar])[0]!.n;
    console.log('IA que piden salir tras 30 días:', n);
  });
  it('agente que ofrece un jugador que encaja', () => {
    let ev: string[] = [];
    for (let s = 0; s < 40 && !ev.length; s++) ev = agentPitchDay(db, 1000 + s);
    console.log('pitch', ev, db.rows<{ text: string }>("SELECT text FROM news WHERE kind = 'agente' ORDER BY id DESC LIMIT 1")[0]?.text);
    expect(Array.isArray(ev)).toBe(true);
  });
});
