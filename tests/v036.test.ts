import { beforeAll, describe, expect, it } from 'vitest';
import sqlite3InitModule from '@sqlite.org/sqlite-wasm';
import { wrapDb } from '../src/db/adapter';
import { migrate, transaction, type Db } from '../src/core/schema';
import { chooseClub, createUniverse, getUniverse, matchTeams } from '../src/core/season';
import { BUILTIN_PACK, applyDataFixes } from '../src/core/realpack';
import { DEFAULT_TACTICS, EV, type EnginePlayer, type EngineTeam, type Tactics, defFits, offFits, planCode, planOf, ratings, simulateGame } from '../src/core/engine';
import { type CoachMan, bestDefense, expectedPoints, planText, rotationMen } from '../src/core/gameplan';
import { ST, playSummary, stepsOf, stepsText } from '../src/core/plays';
import { addValue, imbalance, squadValue, styleBonus } from '../src/core/squadfit';
import { applyAdvice, revertAdviceOnce, scoutRival } from '../src/core/scouting';
import { aiBalanceTrades } from '../src/core/transfers';
import { tactics } from '../src/core/queries';
import { overall } from '../src/core/attributes';
import { Rng } from '../src/core/rng';
import { makeLeague } from './calib';

const L = makeLeague(36);
const men = (t: EngineTeam): CoachMan[] => rotationMen(t.players, (p) => overall(p.attrs, p.pos1, p.height_cm), (p) => ratings(p.attrs, p.height_cm, 0, p.wingspan_cm));
const tweak = (t: EngineTeam, f: (p: EnginePlayer) => Partial<EnginePlayer['attrs']>): EngineTeam => ({ ...t, players: t.players.map((p) => ({ ...p, attrs: { ...p.attrs, ...f(p) } })) });
const manual = (t: EngineTeam, x: Partial<Tactics> = {}): EngineTeam => ({ ...t, lineup: { starters: [null, null, null, null, null], roles: {} }, tactics: { ...DEFAULT_TACTICS, assistant: false, ...x } });
const plan = { system: 'individual', focus: 'equilibrada', pressure: 'normal', special: null } as const;

describe('jugadas por pasos', () => {
  const games = Array.from({ length: 12 }, (_, i) => simulateGame(L[i]!, L[i + 1]!, 100 + i, { pbp: true }));
  const shots = games.flatMap((g) => g.pbp!.filter((e) => e[0] === EV.MADE || e[0] === EV.MISS));
  it('la mayoría de los tiros tienen jugada, y muchas son largas', () => {
    const withSteps = shots.filter((e) => stepsOf(e).length > 0);
    expect(withSteps.length / shots.length).toBeGreaterThan(0.8);
    const long = withSteps.filter((e) => stepsOf(e).length >= 4).length / withSteps.length;
    expect(long).toBeGreaterThan(0.25);
    for (const k of [ST.PNR, ST.HELP, ST.KICK, ST.EXTRA, ST.SWING, ST.ROLL, ST.ROTATE, ST.HUNT]) expect(withSteps.some((e) => stepsOf(e).some((s) => s[0] === k))).toBe(true);
  });
  it('los pasos nombran a jugadores del partido y se pueden leer', () => {
    for (const g of games) {
      const ids = new Set(g.box.keys());
      for (const e of g.pbp!) for (const [c, a, b] of stepsOf(e)) { expect(c).toBeGreaterThan(0); expect(ids.has(a)).toBe(true); if (b) expect(ids.has(b)).toBe(true); }
    }
    const e = shots.find((x) => stepsOf(x).length >= 3)!;
    const t = stepsText(e, (id) => `J${id}`);
    expect(t).toContain(' → ');
    expect(t).not.toContain('undefined');
  });
  it('el que tira al final es el que recibe el último pase', () => {
    let ok = 0, n = 0;
    for (const e of shots) {
      const xs = stepsOf(e);
      const last = [...xs].reverse().find(([c]) => c === ST.KICK || c === ST.ROLL || c === ST.POP || c === ST.EXTRA);
      if (!last || xs.indexOf(last) < xs.length - 2) continue;
      n++;
      if (last[2] === e[4]) ok++;
    }
    expect(n).toBeGreaterThan(100);
    expect(ok / n).toBeGreaterThan(0.97);
  });
  it('el resumen cuadra: puntos por jugada y defensores atacados', () => {
    const g = games[0]!;
    const s = playSummary(g.pbp!, 0);
    expect(s.how.reduce((a, h) => a + h.pts, 0)).toBeLessThanOrEqual(g.score[0]);
    expect(s.how.reduce((a, h) => a + h.pts, 0)).toBeGreaterThan(g.score[0] * 0.6);
    const away = new Set([...g.side].filter(([, x]) => x === 1).map(([id]) => id));
    for (const v of s.vs) expect(away.has(v.id)).toBe(true);
  });
});

describe('explotar los puntos débiles', () => {
  const run = (attack: Tactics['attack'], n = 60, strong = false) => {
    let pts = 0, poss = 0, at = 0;
    for (let i = 0; i < 6; i++) {
      const D = L[i + 6]!;
      const five = simulateGame(L[i]!, D, 1).starters;
      const w = [...D.players].filter((p) => five.has(p.id)).sort((a, b) => ratings(a.attrs, a.height_cm, 0).perD - ratings(b.attrs, b.height_cm, 0).perD)[strong ? 3 : 0]!;
      const D2 = strong ? D : tweak(D, (p) => (p.id === w.id ? { perd: 20, agi: 25, spd: 25 } : {}));
      for (let g = 0; g < n; g++) {
        const r = simulateGame(manual(L[i]!, { attack: attack === 'auto' || attack === 'libre' ? attack : w.id }), D2, 500 + g, { pbp: true });
        pts += r.score[0]; poss += r.poss[0];
        at += playSummary(r.pbp!, 0).vs.find((v) => v.id === w.id)?.n ?? 0;
      }
    }
    return { ortg: (100 * pts) / poss, at: at / (6 * n) };
  };
  it('al defensor flojo se le ataca más si el equipo lo ve o si se lo pides, y se anota más', () => {
    const libre = run('libre'), auto = run('auto'), him = run(0);
    expect(auto.at).toBeGreaterThan(libre.at * 1.15);
    expect(him.at).toBeGreaterThan(libre.at * 1.15);
    expect(auto.ortg).toBeGreaterThan(libre.ortg);
    // A uno que no es flojo solo van si se lo pides.
    expect(run(0, 40, true).at).toBeGreaterThan(run('auto', 40, true).at * 1.8);
  }, 120000);
});

describe('el entrenador', () => {
  it('cierra la pintura a quien no tira y sale a los tiradores de quien vive del triple', () => {
    const D = men(L[3]!);
    const noShoot = men(tweak(L[4]!, () => ({ sht3: 25, fin: 85, drive: 85, post: 80 })));
    const shoot = men(tweak(L[4]!, () => ({ sht3: 92, fin: 45, drive: 45, post: 35 })));
    const d = (A: CoachMan[]) => expectedPoints(A, D, { ...plan, focus: 'pintura' }) - expectedPoints(A, D, { ...plan, focus: 'perimetro' });
    expect(d(noShoot)).toBeLessThan(-2);
    expect(d(shoot)).toBeGreaterThan(2);
    expect(bestDefense(noShoot, D, { ...plan }, null).plan.focus).toBe('pintura');
    expect(bestDefense(shoot, D, { ...plan }, null).plan.focus).toBe('perimetro');
  });
  it('nunca elige algo peor que lo que tiene y el plan se guarda y se lee igual', () => {
    for (let i = 0; i < 10; i++) {
      const r = bestDefense(men(L[i]!), men(L[i + 3]!), { ...plan }, null, { base: 'individual', loyal: 0.5 });
      expect(r.gain).toBeGreaterThanOrEqual(-0.6);
      const code = planCode(r.plan);
      expect(planOf(code, r.plan.special?.id ?? 0)).toEqual(r.plan);
      expect(planText(r.plan, () => 'Fulano').length).toBeGreaterThan(3);
    }
  });
  it('el encaje de los sistemas se mide respecto al nivel del equipo', () => {
    const five = L[0]!.players.slice(0, 5);
    const up = five.map((p) => ({ ...p, attrs: Object.fromEntries(Object.entries(p.attrs).map(([k, v]) => [k, Math.min(99, (v as number) + 10)])) as typeof p.attrs }));
    const a = defFits(five), b = defFits(up), c = offFits(five), d = offFits(up);
    for (const k of Object.keys(a) as (keyof typeof a)[]) expect(Math.abs(a[k] - b[k])).toBeLessThan(6);
    for (const k of Object.keys(c) as (keyof typeof c)[]) expect(Math.abs(c[k] - d[k])).toBeLessThan(6);
  });
  it('cambia de defensa durante el partido y queda en el relato', () => {
    let n = 0;
    for (let i = 0; i < 20; i++) n += simulateGame(L[i % 12]!, L[(i + 5) % 12]!, 900 + i, { pbp: true }).pbp!.filter((e) => e[0] === EV.ADJUST && e[6]! % 100 === 11).length;
    expect(n).toBeGreaterThan(5);
  });
});

describe('los finales', () => {
  it('por detrás en el último medio minuto hace faltas para parar el reloj, y tu orden manda', () => {
    const count = (hands: boolean) => {
      let fouls = 0, ends = 0;
      for (let g = 0; g < 160; g++) {
        const r = simulateGame(L[g % 9]!, manual(L[9 + (g % 9)]!, { assistant: !hands }), g, { pbp: true });
        const s: [number, number] = [0, 0];
        let seen = false;
        for (const e of r.pbp!) {
          if (e[0] === EV.MADE) s[e[3]! as 0 | 1] += Math.floor((e[6]! % 100) / 10);
          if (e[0] === EV.FT_MADE) s[e[3]! as 0 | 1] += 1;
          if (e[1]! < 4 || e[2]! > 30 || s[0] - s[1] < 1 || s[0] - s[1] > 6) continue;
          seen = true;
          if (e[0] === EV.FOUL && e[3] === 1) fouls++;
        }
        if (seen) ends++;
      }
      return fouls / Math.max(1, ends);
    };
    const auto = count(false), off = count(true);
    expect(auto).toBeGreaterThan(off + 0.5);
  }, 120000);
  it('la última posesión de los cuartos se agota', () => {
    let late = 0, n = 0;
    for (let g = 0; g < 60; g++) {
      const p = simulateGame(L[g % 9]!, L[9 + (g % 9)]!, 40 + g, { pbp: true }).pbp!;
      for (let q = 1; q <= 3; q++) {
        const shots = p.filter((e) => e[1] === q && (e[0] === EV.MADE || e[0] === EV.MISS) && stepsOf(e)[0]?.[0] !== ST.BREAK);
        const last = shots.at(-1);
        if (!last) continue;
        n++;
        if (last[2]! <= 5) late++;
      }
    }
    expect(late / n).toBeGreaterThan(0.6);
  }, 60000);
});

describe('fichajes con cabeza', () => {
  const sq = (n: Record<string, number>, ovr = 70) => Object.entries(n).flatMap(([pos1, k]) => Array.from({ length: k }, () => ({ pos1, pos2: null, ovr })));
  it('un jugador vale más donde hace falta', () => {
    const team = sq({ PG: 2, SG: 2, SF: 5, PF: 2, C: 1 });
    expect(addValue(team, { pos1: 'C', ovr: 70 })).toBeGreaterThan(addValue(team, { pos1: 'SF', ovr: 74 }));
    expect(addValue(team, { pos1: 'SF', ovr: 69 })).toBeLessThan(0.5);
    expect(squadValue([...team, { pos1: 'C', ovr: 70 }])).toBeGreaterThan(squadValue(team));
    expect(imbalance(team)).toEqual({ short: ['C'], long: ['SF'] });
    expect(styleBonus('pacespace', 'SG', { sht3: 90 }, 72)).toBeGreaterThan(1);
    expect(styleBonus('pacespace', 'SG', { sht3: 50 }, 72)).toBeLessThan(-1);
  });
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let s3: any;
let db: Db;
let me = 0;
describe('con una partida', () => {
  beforeAll(async () => {
    s3 = await sqlite3InitModule();
    db = wrapDb(new s3.oo1.DB(':memory:'), s3);
    migrate(db);
    createUniverse(db, { name: 'v036', seed: 36, id: 'v036', pack: BUILTIN_PACK });
    transaction(db, () => applyDataFixes(db));
    me = db.rows<{ id: number }>("SELECT id FROM club WHERE short = 'ZAR' AND country = 'ES'")[0]!.id;
    chooseClub(db, me);
  }, 300000);
  const next = () => db.rows<{ id: number; home_id: number; away_id: number; competition_id: number; stage: string }>("SELECT id, home_id, away_id, competition_id, stage FROM game WHERE status <> 'jugado' AND competition_id = 1 AND (home_id = ? OR away_id = ?) ORDER BY day", [me, me]);
  it('la previa dice cómo hacerles daño y se aplica solo para ese partido', () => {
    const reps = next().slice(0, 17).map((g) => scoutRival(db, g.id)!);
    expect(reps.filter((r) => r.hurt.length > 0).length).toBeGreaterThan(8);
    expect(reps.every((r) => r.defPlan.text.length > 0 && r.hurt.length <= 4 && r.risk.length <= 4)).toBe(true);
    const tip = reps.flatMap((r) => r.hurt).find((h) => h.advice?.kind === 'attack')!;
    const before = JSON.stringify(tactics(db, me));
    applyAdvice(db, me, tip.advice!);
    expect(typeof tactics(db, me).attack).toBe('number');
    applyAdvice(db, me, { kind: 'defense', plan: { ...plan, system: 'switch', focus: 'pintura' } });
    expect(tactics(db, me).defense?.system).toBe('switch');
    revertAdviceOnce(db, me);
    const now = tactics(db, me);
    expect(now.attack ?? null).toBe((JSON.parse(before) as Tactics).attack ?? null);
    expect(now.defense?.focus).toBe('equilibrada');
  });
  it('con «Según el rival» tu ayudante prepara la defensa como los demás; si no, manda la tuya', () => {
    const g = next()[0]!;
    const side = g.home_id === me ? 0 : 1;
    const u = getUniverse(db)!;
    const put = (t: Partial<Tactics>) => db.exec('INSERT OR REPLACE INTO tactics (club_id, data) VALUES (?,?)', [me, JSON.stringify({ ...DEFAULT_TACTICS, ...t, defense: { ...DEFAULT_TACTICS.defense!, system: 'zona131' } })]);
    put({});
    expect(matchTeams(db, g, u.game_season, me)[side]!.tactics?.defense?.system).toBe('zona131');
    put({ defAuto: true });
    const t = matchTeams(db, g, u.game_season, me)[side]!.tactics!;
    const all = next().slice(0, 12).map((x) => matchTeams(db, x, u.game_season, me)[x.home_id === me ? 0 : 1]!.tactics!.defense!);
    expect(t.pace).toBe(DEFAULT_TACTICS.pace);
    expect(new Set(all.map((d) => `${d.system}${d.focus}${d.special?.id ?? ''}`)).size).toBeGreaterThan(2);
    put({});
  });
  it('los cambios entre clubes de la IA arreglan plantillas descompensadas', () => {
    const club = db.rows<{ id: number }>('SELECT id FROM club WHERE competition_id = 1 AND id <> ? ORDER BY id LIMIT 1', [me])[0]!.id;
    const cs = db.rows<{ id: number }>("SELECT p.id FROM player p JOIN player_attributes a ON a.player_id = p.id WHERE p.club_id = ? AND p.pos1 = 'C' AND p.retired = 0 ORDER BY a.ovr DESC", [club]);
    // Le cambiamos de puesto a los pívots para dejarlo cojo.
    for (const c of cs.slice(1)) db.exec("UPDATE player SET pos1 = 'SF', pos2 = NULL WHERE id = ?", [c.id]);
    const need = () => db.rows<{ club_id: number; pos1: string; n: number }>("SELECT club_id, pos1, COUNT(*) AS n FROM player WHERE retired = 0 AND club_id IN (SELECT id FROM club WHERE competition_id = 1) GROUP BY club_id, pos1");
    const short = () => { const m = new Map<number, number>(); for (const r of need()) if (r.n >= 2) m.set(r.club_id, (m.get(r.club_id) ?? 0) + 1); return [...m.values()].reduce((a, x) => a + 5 - x, 0); };
    const b = short();
    const out = aiBalanceTrades(db, new Rng(5), 10);
    expect(out.length).toBeGreaterThan(0);
    expect(short()).toBeLessThan(b);
  });
});
