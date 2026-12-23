import { beforeAll, describe, expect, it } from 'vitest';
import sqlite3InitModule from '@sqlite.org/sqlite-wasm';
import { wrapDb } from '../src/db/adapter';
import { migrate, type Db } from '../src/core/schema';
import { advanceDay, chooseClub, createUniverse, getUniverse, loadTeam } from '../src/core/season';
import { BUILTIN_PACK } from '../src/core/realpack';
import { simulateGame } from '../src/core/engine';
import { squad } from '../src/core/queries';
import { cashAuto, payroll, settleWages, wageLimit, signFreeAgent, applyDealExtras } from '../src/core/market';
import { currentNeed, withExtras, BONUS_VALUE } from '../src/core/transfers';
import { gateAdjust } from '../src/core/organization';
import { arenaOutlook, autoArenas } from '../src/core/finance';
import { loanBlocker } from '../src/core/club';

let db: Db;
let zar = 0;
beforeAll(async () => {
  const sqlite3 = await sqlite3InitModule();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  db = wrapDb(new (sqlite3 as any).oo1.DB(':memory:'));
  migrate(db);
  createUniverse(db, { name: 'v024', seed: 24, id: 'v024', pack: BUILTIN_PACK });
  zar = db.rows<{ id: number }>("SELECT id FROM club WHERE name LIKE '%Zaragoza%' AND competition_id = 1")[0]!.id;
  chooseClub(db, zar);
}, 400_000);

describe('v0.24', () => {
  it('lesiones durante el partido: el lesionado se retira y no vuelve', () => {
    const ids = db.rows<{ id: number }>('SELECT id FROM club WHERE competition_id = 1 LIMIT 2').map((r) => r.id);
    const h = loadTeam(db, ids[0]!, 2026);
    const a = loadTeam(db, ids[1]!, 2026);
    const none = simulateGame(h, a, 7);
    expect(none.injuries).toEqual([]);
    // Con un riesgo enorme alguien se lesiona y juega menos que sin lesión.
    const risky = { ...h, players: h.players.map((p) => ({ ...p, injRisk: 3 })) };
    const r = simulateGame(risky, a, 7, { pbp: true });
    expect(r.injuries.length).toBeGreaterThan(0);
    const first = r.injuries[0]!;
    expect(r.pbp!.some((e) => e[0] === 14 && e[4] === first)).toBe(true);
    // Tras lesionarse ya no aparece en ninguna jugada (salvo la misma en la que se hace daño: mismo segundo).
    const at = r.pbp!.findIndex((e) => e[0] === 14 && e[4] === first);
    const t = r.pbp![at]!;
    expect(r.pbp!.slice(at + 1).some((e) => !(e[1] === t[1] && e[2] === t[2]) && e[0] !== 9 && e[0] !== 14 && (e[4] === first || e[5] === first))).toBe(false);
  });

  it('las noticias del día llevan la fecha del día (no la del partido anterior)', () => {
    advanceDay(db);
    const day = getUniverse(db)!.game_day;
    advanceDay(db);
    const day2 = getUniverse(db)!.game_day;
    expect(day2).toBeGreaterThan(day);
    const n = db.rows<{ day: number }>('SELECT day FROM news ORDER BY id DESC LIMIT 1')[0];
    if (n) expect(n.day).toBe(day2);
  });

  it('plantilla: estadísticas de todas las competiciones juntas', () => {
    for (let i = 0; i < 6; i++) advanceDay(db);
    const all = squad(db, zar, 2026, 'all');
    const liga = squad(db, zar, 2026, 'liga');
    const gpAll = all.players.reduce((s, p) => s + (p.line?.gp ?? 0), 0);
    const gpLiga = liga.players.reduce((s, p) => s + (p.line?.gp ?? 0), 0);
    expect(gpAll).toBeGreaterThanOrEqual(gpLiga);
    expect(all.comps.length).toBeGreaterThan(0);
  });

  it('caja común: la caja cubre lo que no cabe en el presupuesto', () => {
    expect(cashAuto(db)).toBe(true);
    const pay = payroll(db, zar);
    db.exec('UPDATE club SET budget = ?, budget_extra = 0, cash = 3000000 WHERE id = ?', [pay - 500_000, zar]);
    expect(wageLimit(db, zar)).toBe(pay - 500_000 + 3_000_000);
    settleWages(db);
    const c = db.rows<{ budget: number; cash: number }>('SELECT budget, cash FROM club WHERE id = ?', [zar])[0]!;
    expect(c.budget).toBeGreaterThanOrEqual(pay);
    expect(c.cash).toBe(2_500_000);
  });

  it('prima por objetivos: el jugador la valora al 60 % y se guarda en el contrato', () => {
    const fa = db.rows<{ id: number }>('SELECT p.id FROM player p JOIN player_attributes a ON a.player_id = p.id WHERE p.club_id IS NULL AND p.youth = 0 AND p.retired = 0 ORDER BY a.ovr DESC LIMIT 1')[0]!.id;
    db.exec('UPDATE club SET cash = 20000000 WHERE id = ?', [zar]);
    const need = currentNeed(db, fa, zar, 2, null);
    const bonus = Math.round(need * 0.4 / 5_000) * 5_000;
    const low = Math.ceil((need - BONUS_VALUE * bonus) / 5_000) * 5_000 + 5_000;
    const r = withExtras({ bonus, optOut: false }, () => signFreeAgent(db, zar, fa, low, 2));
    if (!r.ok) return; // cupo o plantilla llena: no hay nada que comprobar
    applyDealExtras(db, fa, { bonus, optOut: true });
    const k = db.rows<{ bonus: number; opt_out: number; salary: number }>('SELECT bonus, opt_out, salary FROM contract WHERE player_id = ?', [fa])[0]!;
    expect(k.bonus).toBe(bonus);
    expect(k.opt_out).toBe(1);
    expect(k.salary).toBeLessThan(need);
  });

  it('pabellón: ampliar solo da más si te quedas sin entradas, y obras automáticas', () => {
    const full = gateAdjust({ arena: 3, ticket: 'normal', fans: 50, vip: 0 }, 1.4);
    const fuller = gateAdjust({ arena: 4, ticket: 'normal', fans: 50, vip: 0 }, 1.4);
    expect(fuller.fill * fuller.mult).toBeGreaterThan(full.fill * full.mult * 1.1);
    const half = gateAdjust({ arena: 3, ticket: 'normal', fans: 50, vip: 0 }, 0.6);
    const half4 = gateAdjust({ arena: 4, ticket: 'normal', fans: 50, vip: 0 }, 0.6);
    // v0.27: un pabellón mejor atrae algo más (+0,05 de demanda por nivel), aunque no se llene.
    expect(half4.fill).toBeCloseTo(half.fill + 0.05);
    const o = arenaOutlook(db, zar, 2026)!;
    expect(o.gate).toBeGreaterThan(0);
    // Un club que llena y tiene caja amplía solo.
    db.exec('UPDATE club SET reputation = 95, fans = 100, cash = 50000000 WHERE id = ?', [zar]);
    const before = db.rows<{ arena: number; vip: number }>('SELECT arena, vip FROM club WHERE id = ?', [zar])[0]!;
    autoArenas(db, 2026, zar);
    const after = db.rows<{ arena: number; vip: number }>('SELECT arena, vip FROM club WHERE id = ?', [zar])[0]!;
    expect(after.arena + after.vip).toBeGreaterThan(before.arena + before.vip);
  });

  it('cesiones: su club no cede a los de su rotación', () => {
    const other = db.rows<{ id: number }>('SELECT id FROM club WHERE competition_id = 1 AND id <> ? LIMIT 1', [zar])[0]!.id;
    const star = db.rows<{ id: number }>('SELECT p.id FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = 2026 WHERE p.club_id = ? ORDER BY a.ovr DESC LIMIT 1', [other])[0]!.id;
    expect(loanBlocker(db, star)).toMatch(/rotación/);
  });
});
