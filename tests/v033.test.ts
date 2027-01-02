import { beforeAll, describe, expect, it } from 'vitest';
import sqlite3InitModule from '@sqlite.org/sqlite-wasm';
import { wrapDb } from '../src/db/adapter';
import { migrate, type Db } from '../src/core/schema';
import { chooseClub, createUniverse } from '../src/core/season';
import { BUILTIN_PACK, applyDataFixes, fixMarketV033 } from '../src/core/realpack';
import { marketInfo, payroll, renewPlayer, salaryForOvr, signFreeAgent } from '../src/core/market';
import { proposeTrade, stepDownFactor, tradeSearch, tradeValue } from '../src/core/transfers';
import { moneyPlan, wageGap } from '../src/core/market';
import { simulateGame, isOffAuto, OFF_KEYS, type EngineTeam } from '../src/core/engine';
import { loadTeam } from '../src/core/season';
import { accentVars, clubAccent, contrast } from '../src/ui/look';
import { canRefillNationals } from '../src/core/world';
import { cupoOf } from '../src/core/names';
import { freeAgencyRound } from '../src/core/freeagency';
import { expInClub, type PirContexts } from '../src/core/context';
import { avgGrade, gameGrade } from '../src/core/grade';
import { mergeOnCourt } from '../src/core/stats';
import { budgetRep } from '../src/core/organization';
import { Rng } from '../src/core/rng';

let db: Db;
let me = 0;
const one = (s: string, p: (string | number | null)[] = []) => Number(Object.values(db.rows<Record<string, number>>(s, p)[0]!)[0]);
beforeAll(async () => {
  const sqlite3 = await sqlite3InitModule();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  db = wrapDb(new (sqlite3 as any).oo1.DB(':memory:'));
  migrate(db);
  createUniverse(db, { name: 'v033', seed: 33, id: 'v033', pack: BUILTIN_PACK });
  me = one("SELECT id FROM club WHERE short = 'ZAR' AND country = 'ES'");
  chooseClub(db, me);
  applyDataFixes(db);
}, 300000);

describe('v0.33: estrellas sin equipo', () => {
  it('una estrella libre firma enseguida, con sitio y sin pasarse del presupuesto', () => {
    const w = db.rows<{ id: number; club_id: number }>("SELECT id, club_id FROM player WHERE name = 'Victor Wembanyama'")[0]!;
    db.exec('DELETE FROM contract WHERE player_id = ?', [w.id]);
    db.exec('UPDATE player SET club_id = NULL WHERE id = ?', [w.id]);
    const out = freeAgencyRound(db, 2026, me, new Rng(1), { max: 1, minOvr: 78 });
    expect(out.length).toBe(1);
    const r = db.rows<{ club_id: number; comp: number; budget: number; salary: number }>('SELECT p.club_id, c.competition_id AS comp, c.budget, k.salary FROM player p JOIN club c ON c.id = p.club_id JOIN contract k ON k.player_id = p.id WHERE p.id = ?', [w.id])[0]!;
    expect(r.comp).toBe(12);
    expect(one('SELECT COUNT(*) FROM player WHERE club_id = ? AND retired = 0', [r.club_id])).toBeLessThanOrEqual(15);
    expect(payroll(db, r.club_id)).toBeLessThanOrEqual(r.budget * 1.15 + 1);
    // Los cortados quedan libres y sin contrato.
    expect(one('SELECT COUNT(*) FROM contract k JOIN player p ON p.id = k.player_id WHERE p.club_id IS NULL')).toBe(0);
  });
  it('nunca toca a los jugadores de tu club ni ficha para él', () => {
    const before = one('SELECT COUNT(*) FROM player WHERE club_id = ? AND retired = 0', [me]);
    freeAgencyRound(db, 2026, me, new Rng(2), { max: 20, minOvr: 70 });
    expect(one('SELECT COUNT(*) FROM player WHERE club_id = ? AND retired = 0', [me])).toBe(before);
  });
});

describe('v0.33: sueldos y renovaciones', () => {
  it('contrato máximo y bajar de categoría', () => {
    expect(salaryForOvr(80)).toBeCloseTo(72_000 * Math.exp(35 * 0.11), 0);
    expect(salaryForOvr(99)).toBeLessThan(18_000_000);
    expect(salaryForOvr(99)).toBeGreaterThan(salaryForOvr(93));
    expect(stepDownFactor(null, 40, 95, null)).toBe(1.35);
  });
  it('recién fichado no renegocia; más tarde, una vez y sin bajar del mínimo que dice', () => {
    db.exec('UPDATE club SET budget = 60000000 WHERE id = ?', [me]);
    db.exec('UPDATE player SET club_id = NULL WHERE id = (SELECT player_id FROM contract WHERE club_id = ? ORDER BY salary LIMIT 1)', [me]);
    db.exec('DELETE FROM contract WHERE player_id IN (SELECT id FROM player WHERE club_id IS NULL)');
    const fa = one('SELECT p.id FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = 2026 WHERE p.club_id IS NULL AND p.retired = 0 AND p.youth = 0 AND 2026 - p.birth_year < 29 ORDER BY a.ovr DESC LIMIT 1');
    const need = marketInfo(db, fa).needBy![1]!;
    expect(signFreeAgent(db, me, fa, need, 2).ok).toBe(true);
    expect(marketInfo(db, fa).renew!.block).toMatch(/hasta el verano/);
    expect(renewPlayer(db, fa, Math.round(need * 0.9), 2).ok).toBe(false);
    // Como si hubiera firmado hace dos temporadas.
    db.exec('UPDATE transfer SET season = 2024 WHERE player_id = ?', [fa]);
    const i = marketInfo(db, fa);
    expect(i.renew!.block).toBeNull();
    expect(i.renew!.maxYears).toBe(3);
    expect(renewPlayer(db, fa, i.needBy![1]!, 4).message).toMatch(/cinco temporadas/);
    // Pide lo mismo que acepta: un 10 % menos por año como mucho, y nunca menos.
    expect(i.needBy![1]!).toBeGreaterThanOrEqual(Math.round((need * 0.8) / 5000) * 5000);
    const low = renewPlayer(db, fa, Math.round(need * 0.6), 2);
    expect(low.ok).toBe(false);
    expect((low as { counter?: number }).counter!).toBeGreaterThanOrEqual(Math.round((need * 0.8) / 5000) * 5000);
    expect(renewPlayer(db, fa, i.needBy![1]!, 2).ok).toBe(true);
    expect(renewPlayer(db, fa, i.needBy![1]!, 1).ok).toBe(false);
  });
  it('arreglo de partidas: contratos de más de cinco temporadas y reputación según el presupuesto', () => {
    const p = one('SELECT player_id FROM contract WHERE club_id = ? LIMIT 1', [me]);
    db.exec('UPDATE contract SET until = 2040 WHERE player_id = ?', [p]);
    fixMarketV033(db);
    expect(one('SELECT until FROM contract WHERE player_id = ?', [p])).toBe(2030);
    expect(budgetRep(10_000_000, 1)).toBe(60);
    expect(budgetRep(70_000_000, 1)).toBeGreaterThan(90);
    expect(budgetRep(70_000_000, 12)).toBe(0);
  });
});

describe('v0.33: lo que se espera de cada uno', () => {
  const ctx: PirContexts = new Map([[1, { teamExp: 0.68, leagueExp: 0.5, leagueRatio: 1, use: 0.0072 }], [2, { teamExp: 0.5, leagueExp: 0.5, leagueRatio: 1, use: 0.0072 }]]);
  it('en un equipo de estrellas se le pide menos; con pocos balones, también', () => {
    expect(expInClub(ctx, 1, 80, 'SF')).toBeLessThan(expInClub(ctx, 2, 80, 'SF') - 0.08);
    expect(expInClub(ctx, 2, 80, 'SF', 0.004)).toBeLessThan(expInClub(ctx, 2, 80, 'SF', 0.012));
  });
  it('el rating en pista de varias competiciones se junta por posesiones', () => {
    const m = mergeOnCourt([{ onOrtg: 120, onDrtg: 100, onPoss: 300 }, { onOrtg: 100, onDrtg: 110, onPoss: 100 }, { onOrtg: null, onDrtg: null, onPoss: 0 }]);
    expect(m.onOrtg).toBe(115);
    expect(m.onDrtg).toBe(102.5);
    expect(m.onNet).toBe(12.5);
  });
});

describe('v0.33: nota del partido', () => {
  const l = { sec: 1500, pts: 0, fgm2: 0, fga2: 0, fgm3: 0, fga3: 0, ftm: 0, fta: 0, orb: 0, drb: 0, ast: 0, stl: 0, blk: 0, tov: 0, pf: 2, fd: 0, blka: 0, pm: 0, dfga: 8, dfgm: 4 };
  it('premia el ataque, la defensa y el +/-; sin 5 minutos no hay nota', () => {
    const star = gameGrade({ ...l, pts: 24, fgm2: 6, fga2: 9, fgm3: 4, fga3: 7, ast: 5, pm: 12 }, 80, 'SG', 8)!;
    const stopper = gameGrade({ ...l, pts: 6, fgm2: 3, fga2: 5, stl: 3, blk: 1, drb: 5, dfga: 11, dfgm: 2, pm: 10 }, 72, 'SF', 8)!;
    const bad = gameGrade({ ...l, pts: 2, fgm2: 1, fga2: 9, tov: 4, dfga: 9, dfgm: 7, pm: -14 }, 75, 'SG', -10)!;
    expect(star.total).toBeGreaterThan(7);
    expect(stopper.total).toBeGreaterThan(6.5);
    expect(stopper.def).toBeGreaterThan(stopper.off);
    expect(bad.total).toBeLessThan(4.9); // v0.43: un partido normal es un 6,6
    expect(gameGrade({ ...l, sec: 200 }, 75, 'SG', 0)).toBeNull();
  });
  it('media ponderada por minutos', () => {
    const g = (t: number) => ({ total: t, off: t, def: t, team: t });
    expect(avgGrade([{ g: g(8), sec: 1800 }, { g: g(5), sec: 900 }, { g: null, sec: 100 }])).toEqual({ total: 7, off: 7, def: 7, team: 7, n: 2 });
  });
});

describe('v0.33: intercambios y cupos', () => {
  it('cambiar nacional por nacional se puede aunque los dos estén en el mínimo', () => {
    db.exec("UPDATE universe SET phase = 'regular'");
    const other = one("SELECT id FROM club WHERE competition_id = 1 AND id <> ? ORDER BY id DESC LIMIT 1", [me]);
    const nacs = (c: number) => db.rows<{ id: number; n: string }>('SELECT p.id, p.nationality AS n FROM player p JOIN contract k ON k.player_id = p.id WHERE p.club_id = ? AND p.retired = 0', [c]).filter((x) => cupoOf(x.n) === 'NAC').map((x) => x.id);
    // Los dos clubes, con justo 4 nacionales.
    for (const c of [me, other]) for (const id of nacs(c).slice(4)) db.exec("UPDATE player SET nationality = 'FR' WHERE id = ?", [id]);
    db.exec('UPDATE club SET budget = 60000000, cash = 50000000 WHERE id IN (?, ?)', [me, other]);
    const r = proposeTrade(db, { give: [nacs(me)[0]!], get: nacs(other)[0]!, cash: 40_000_000 });
    expect(r.message).not.toMatch(/cupos|nacionales|extracomunitarios/);
    expect(r.ok).toBe(true);
    expect(nacs(me).length).toBe(4);
    expect(nacs(other).length).toBe(4);
    // Y le puedes sacar un nacional a cambio de un extranjero: lo repone con la cantera o el mercado.
    expect(canRefillNationals(db, other)).toBe(true);
    const mine = db.rows<{ id: number; n: string }>('SELECT p.id, p.nationality AS n FROM player p JOIN contract k ON k.player_id = p.id WHERE p.club_id = ? AND p.retired = 0', [me]).find((x) => cupoOf(x.n) === 'COM')!;
    const r2 = proposeTrade(db, { give: [mine.id], get: nacs(other).find((x) => x !== nacs(me)[0])!, cash: 9_000_000 });
    expect(r2.message).not.toMatch(/cupos/);
    if (r2.ok) expect(nacs(other).length).toBeGreaterThanOrEqual(4);
  });
});

describe('v0.33: ataque según el quinteto', () => {
  const base = (): EngineTeam => loadTeam(db, me, 2026, 1);
  const rival = () => loadTeam(db, one("SELECT id FROM club WHERE competition_id = 1 AND id <> ? ORDER BY id LIMIT 1", [me]), 2026, 1);
  /** Cinco jugadores: tiro de tres de los exteriores y del pívot, y cómo es el pívot por dentro. */
  const five = (t: EngineTeam, three: number, bigThree: number, post: number, big = 74): EngineTeam => {
    const pos = ['PG', 'SG', 'SF', 'PF', 'C'] as const;
    return { ...t, tactics: undefined, lineup: undefined, players: t.players.slice(0, 5).map((p, i) => ({
      ...p, pos1: pos[i]!, pos2: null, height_cm: [188, 195, 200, 205, 212][i]!, fatigue: 0, form: 0,
      attrs: { ...Object.fromEntries(Object.keys(p.attrs).map((k) => [k, 74])), sht3: i === 4 ? bigThree : three, ...(i === 4 ? { post, fin: big, str: big } : {}) } as unknown as typeof p.attrs,
    })) };
  };
  const mixOf = (a: EngineTeam, b: EngineTeam) => {
    const n = OFF_KEYS.map(() => 0);
    for (let g = 0; g < 12; g++) simulateGame(a, b, 500 + g).sys![0]!.forEach((x, i) => { if (i % 2 === 0) n[i / 2]! += x; });
    const tot = n.reduce((x, y) => x + y, 0);
    return Object.fromEntries(OFF_KEYS.map((k, i) => [k, n[i]! / tot])) as Record<(typeof OFF_KEYS)[number], number>;
  };
  it('cuatro tiradores: campo abierto o bloqueo; pívot dominante sin tiradores: al poste', () => {
    const def = five(rival(), 74, 60, 74);
    const abierto = mixOf(five(base(), 88, 35, 70), def);
    const dentro = mixOf(five(base(), 45, 35, 96, 95), def);
    expect(abierto.pacespace + abierto.pickroll).toBeGreaterThan(0.45);
    expect(dentro.poste).toBeGreaterThan(0.4);
    expect(dentro.poste).toBeGreaterThan(abierto.poste + 0.2);
    expect(dentro.pacespace).toBeLessThan(0.1);
  });
  it('un sistema fijado a mano se respeta y el automático es el de siempre si no elegiste nada', () => {
    const def = rival();
    const r = simulateGame({ ...base(), tactics: { ...(base().tactics ?? {}), offense: 'motion', offAuto: false } as EngineTeam['tactics'], lineup: { starters: [null, null, null, null, null], roles: {} } }, def, 7);
    const other = r.sys![0]!.filter((_, i) => i % 2 === 0 && OFF_KEYS[i / 2] !== 'motion').reduce((a, b) => a + b, 0);
    expect(other).toBe(0);
    expect(isOffAuto({ offense: 'equilibrado' } as never)).toBe(true);
    expect(isOffAuto({ offense: 'poste' } as never)).toBe(false);
  });
});

describe('v0.33: intercambios y caja', () => {
  it('la búsqueda no da solo veteranos y lo que ofrece se acepta', () => {
    db.exec('UPDATE club SET cash = 3000000 WHERE id = ?', [me]);
    const ids = db.rows<{ id: number }>('SELECT p.id FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = 2026 JOIN contract k ON k.player_id = p.id WHERE p.club_id = ? AND p.youth = 0 ORDER BY a.ovr DESC LIMIT 6', [me]).map((x) => x.id);
    const all = ids.flatMap((id) => tradeSearch(db, id).map((x) => ({ ...x, give: id })));
    expect(all.length).toBeGreaterThan(5);
    expect(all.filter((x) => x.age >= 32).length / all.length).toBeLessThan(0.35);
    expect(all.some((x) => x.age <= 25)).toBe(true);
    for (const x of all) { const v = tradeValue(db, { give: [x.give], get: x.id, cash: x.cash }); expect(v.offered).toBeGreaterThanOrEqual(v.wanted); }
  });
  it('las cuentas de los próximos años restan los contratos firmados', () => {
    const p = moneyPlan(db, me);
    expect(p.length).toBe(5);
    for (let i = 1; i < 5; i++) {
      expect(p[i]!.wages).toBe(one('SELECT COALESCE(SUM(salary), 0) FROM contract WHERE club_id = ? AND until >= ?', [me, 2026 + i]) + one('SELECT COALESCE(SUM(salary), 0) FROM precontract WHERE club_id = ? AND ? + years >= ?', [me, 2026, 2026 + i]));
      expect(Math.abs(p[i]!.cashEnd - (p[i - 1]!.cashEnd + p[i]!.budget - p[i]!.wages + p[i]!.other))).toBeLessThanOrEqual(2);
    }
    expect(wageGap(db, me)).toBe(0);
    const c = db.rows<{ cash: number; budget: number }>('SELECT cash, budget FROM club WHERE id = ?', [me])[0]!;
    db.exec('UPDATE club SET cash = 0, budget = ? WHERE id = ?', [payroll(db, me) - 500_000, me]);
    expect(wageGap(db, me)).toBe(500_000);
    db.exec('UPDATE club SET cash = ?, budget = ? WHERE id = ?', [c.cash, c.budget, me]);
  });
});

describe('v0.33: aspecto', () => {
  it('el color elegido siempre se lee, también el del club', () => {
    for (const hex of ['#17a394', '#0b0b0b', '#ffffff', '#1f4fa3', '#ffd200', '#c8102e']) for (const dark of [true, false]) {
      const v = accentVars(hex, dark);
      expect(contrast(v['--accent']!, v['--on-accent']!)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(v['--accent-ink']!, dark ? '#2a2b31' : '#ffffff')).toBeGreaterThanOrEqual(4.5);
    }
    expect(clubAccent('["#ffffff","#1f4fa3"]')).toBe('#1f4fa3');
    expect(clubAccent(null)).toBeNull();
  });
});
