import { beforeAll, describe, expect, it } from 'vitest';
import sqlite3InitModule from '@sqlite.org/sqlite-wasm';
import { wrapDb } from '../src/db/adapter';
import { migrate, schemaVersion, transaction, type Db } from '../src/core/schema';
import { chooseClub, createUniverse } from '../src/core/season';
import { BUILTIN_PACK, applyDataFixes } from '../src/core/realpack';
import { DEFAULT_TACTICS, DEF_KEYS, EV, FOCUS_IN, MARKS, type EngineTeam, type GameResult, type MarkMode, type Tactics, ADJ, planCode, planOf, simulateGame } from '../src/core/engine';
import { APPROACH_DEF, approachGain, approachOf, counterOf, defShape, shapeOf } from '../src/core/counters';
import { bestDefense, expectedPoints } from '../src/core/gameplan';
import { type AtkInput, type AtkSeen, FREE, attackIdeas, attackVerdict, bestAttack, heatOf, ideaWhy, sameSet, setTitle, todayLean, valueOfSet } from '../src/core/attackplan';
import { defTable, menOf } from '../src/core/deftable';
import { hotThree, hotTwo } from '../src/core/liveadvice';
import { rivalForm } from '../src/core/rivalform';
import { applyAdvice, leagueRanks, scoutRival } from '../src/core/scouting';
import { tactics } from '../src/core/queries';
import { proposeTrade, tradeAsk, tradeDeal, tradeValue } from '../src/core/transfers';
import { attrTop } from '../src/core/profile';
import { coverSale, eur, meritRaise, moneyPlan, salesHabit, seasonForecast } from '../src/core/market';
import * as INV from '../src/core/investors';
import { setSetting } from '../src/core/schema';
import { Rng } from '../src/core/rng';
import { makeLeague } from './calib';

const L = makeLeague(38);
const manual = (t: EngineTeam, x: Partial<Tactics> = {}): EngineTeam => ({ ...t, lineup: { starters: [null, null, null, null, null], roles: {} }, tactics: { ...DEFAULT_TACTICS, assistant: false, ...x } });
const BASE = { system: 'individual', focus: 'equilibrada', pressure: 'normal', special: null } as const;
const per100 = (r: GameResult[], side: 0 | 1) => (100 * r.reduce((a, x) => a + x.score[side], 0)) / r.reduce((a, x) => a + x.poss[side], 0);

describe('la defensa cambia según el rival', () => {
  const shape = (o: object) => ({ out: 0, pull: 0, roll: 0, pop: 0, pass: 0, star: 0, post: 0, ...o }) as ReturnType<typeof shapeOf>;
  it('cerrar la pintura contra tiradores sale mal y contra un equipo que vive dentro sale bien', () => {
    const out = shape({ out: 1.5 }), inn = shape({ out: -1.5 });
    expect(counterOf(out, 'individual', 'pintura')).toBeGreaterThan(0.05);
    expect(counterOf(inn, 'individual', 'pintura')).toBeLessThan(-0.05);
    expect(counterOf(out, 'individual', 'perimetro')).toBeLessThan(-0.05);
    expect(counterOf(out, 'zona23', 'equilibrada')).toBeGreaterThan(counterOf(out, 'zona32', 'equilibrada'));
  });
  it('contra cada rival hay diferencias claras entre sistemas, y no gana siempre el mismo', () => {
    const wins = new Set<string>(); let spread = 0;
    for (let i = 0; i < 12; i++) {
      const a = menOf(L[i]!), d = menOf(L[(i + 5) % L.length]!);
      const v = DEF_KEYS.map((system) => expectedPoints(a, d, { ...BASE, system }, null));
      spread += Math.max(...v) - Math.min(...v); wins.add(bestDefense(a, d, BASE, null, { keepPressure: true }).plan.system);
    }
    expect(spread / 12).toBeGreaterThan(4); // puntos por 100 posesiones
    expect(wins.size).toBeGreaterThanOrEqual(4);
  });
  it('la recomendada se nota en los partidos', () => {
    let gain = 0;
    for (let i = 0; i < 6; i++) {
      const A = L[i]!, D = L[(i + 7) % L.length]!, plan = bestDefense(menOf(A), menOf(D), BASE, null, { keepPressure: true }).plan;
      const run = (p: object) => per100(Array.from({ length: 60 }, (_, k) => simulateGame(manual(A), manual(D, { defense: { ...DEFAULT_TACTICS.defense!, ...p } }), 9000 + 61 * i + k)), 0);
      gain += run(BASE) - run(plan);
    }
    expect(gain / 6).toBeGreaterThan(1.5);
  }, 120000);
  it('el plan entero cabe en el aviso y vuelve igual, con el ritmo y los marcajes nuevos', () => {
    for (const line of ['atras', 'media', 'toda'] as const) for (const mode of Object.keys(MARKS) as MarkMode[]) {
      const p = { system: 'zona32', focus: 'perimetro', pressure: 'mas', special: { id: 9, mode }, line } as const;
      expect(planOf(planCode(p), 9)).toEqual(p);
    }
  });
  it('dos marcajes a la vez y la presión a toda pista: el rival lo paga y tú también', () => {
    const A = L[2]!, D = L[9]!, [x, y] = [...A.players].sort((a, b) => b.attrs.sht3 + b.attrs.fin - a.attrs.sht3 - a.attrs.fin);
    const run = (defense: object) => Array.from({ length: 80 }, (_, k) => simulateGame(manual(A), manual(D, { defense: { ...DEFAULT_TACTICS.defense!, ...defense } }), 500 + k, { timeline: true }));
    const two = run({ special: { id: x!.id, mode: 'negar' }, special2: { id: y!.id, mode: 'fisico' } });
    const d = two[0]!.timeline!.at(-1)!.defs![1]!;
    expect([d.special?.mode, d.special2?.mode].sort()).toEqual(['fisico', 'negar']);
    const press = run({ line: 'toda' }), back = run({ line: 'atras' });
    const pos = (r: GameResult[]) => r.reduce((a, g) => a + g.poss[0], 0);
    expect(pos(press)).toBeGreaterThan(pos(back)); // más ritmo
  }, 60000);
});

describe('por dónde atacar', () => {
  it('hacia dentro contra los que solo defienden fuera, y abiertos contra los que solo protegen el aro', () => {
    const five = (perD: number, intD: number, rimProt: number) => defShape(Array.from({ length: 5 }, () => ({ r: { perD, intD, rimProt } })));
    const flat = shapeOf(L[0]!.players.slice(0, 5).map((p) => ({ r: menOf(L[0]!).find((m) => m.p.id === p.id)?.r ?? menOf(L[0]!)[0]!.r, big: false })));
    const inA = approachOf({ focus: 'in', shot: { rim: 'normal', paint: 'mas', three: 'normal' }, spacing: 'cuatro', offense: null });
    const outA = approachOf({ focus: null, shot: { rim: 'normal', paint: 'normal', three: 'mas' }, spacing: 'cinco', offense: null });
    expect(inA).toBeGreaterThan(0.4); expect(outA).toBeLessThan(-0.4);
    const outside = five(90, 60, 60), rim = five(55, 88, 90), zero = { ...flat, out: 0 };
    expect(outside).toBeGreaterThan(1); expect(rim).toBeLessThan(-1);
    expect(approachGain(inA, outside, zero)).toBeGreaterThan(0.1 * APPROACH_DEF);
    expect(approachGain(outA, rim, zero)).toBeGreaterThan(0.1 * APPROACH_DEF);
    expect(approachGain(inA, rim, zero)).toBeLessThan(0);
  });
});

describe('un solo plan de ataque', () => {
  const mine = menOf(L[0]!), theirs = menOf(L[6]!);
  const court = new Set([...mine].sort((a, b) => b.m - a.m).slice(0, 5).map((m) => m.p.id)), opp = new Set([...theirs].sort((a, b) => b.m - a.m).slice(0, 5).map((m) => m.p.id));
  const ids = [...court], name = (id: number) => `J${id}`;
  const seen = (hot: number[]) => new Map<number, AtkSeen>(ids.map((id) => [id, hot.includes(id) ? { pts: 16, uses: 9, sec: 900 } : { pts: 4, uses: 5, sec: 900 }]));
  const live = (x: Partial<AtkInput> = {}): AtkInput => ({ mine, theirs, court, oppCourt: opp, foes: new Map(), seen: seen([]), period: 2, ...x });
  it('dice como mucho una cosa por pieza y con su porqué', () => {
    for (const i of attackIdeas({ mine, theirs })) {
      expect(i.who.length).toBeLessThanOrEqual(2);
      expect(setTitle(i.set, name)).toBeTruthy();
      expect(ideaWhy(i, { mine, theirs }, name).length).toBeGreaterThan(0);
    }
  });
  it('si van bien dos a la vez, juego de dos entre ellos', () => {
    let ok = 0;
    for (let i = 0; i < 5; i++) for (let j = i + 1; j < 5; j++) { const b = bestAttack(live({ seen: seen([ids[i]!, ids[j]!]) })); if (b?.who.length === 2 && b.who.includes(ids[i]!) && b.who.includes(ids[j]!)) { ok++; expect(b.set.spacing === 'dos' || b.way === 'dentro').toBe(true); } }
    expect(ok).toBeGreaterThanOrEqual(3);
  });
  it('no cambia de idea cada dos jugadas', () => {
    const first = bestAttack(live({ seen: seen([ids[0]!]) }))!;
    const now = { set: first.set, n: 6, pts: 7, avg: 1.1 };
    expect(attackVerdict(live({ seen: seen([ids[1]!]), now })).kind).toBe('seguir'); // el plan lleva 6 ataques: se respeta aunque ahora vaya mejor otro
    const later = attackVerdict(live({ seen: seen([ids[1]!]), now: { ...now, n: 20, pts: 14 } }));
    expect(later.kind).toBe('cambiar'); // ha fallado
    expect(attackVerdict(live({ now: { set: FREE, n: 0, pts: 0, avg: 1.1 }, seen: seen([ids[0]!]) })).kind).toBe('cambiar');
  });
  it('si el elegido se sienta, busca otro', () => {
    const hot = ids.find((id) => bestAttack(live({ seen: seen([id]) }))?.who.includes(id))!; // si van claramente mejor por otro lado, puede no salir
    expect(hot).toBeTruthy();
    const first = bestAttack(live({ seen: seen([hot]) }))!;
    const bench = mine.find((m) => !court.has(m.p.id))!.p.id, c2 = new Set([bench, ...ids.filter((id) => id !== hot)]);
    const v = attackVerdict(live({ court: c2, seen: seen([hot]), now: { set: first.set, n: 3, pts: 3, avg: 1.1 } }));
    expect(v.idea?.who ?? []).not.toContain(hot);
    if (v.kind === 'cambiar') expect(v.why).toBe('falta');
    // Si el plan está dando y solo está descansando, no se toca por un quinteto que no aporta mucho más.
    const calm = attackVerdict(live({ court: c2, now: { set: first.set, n: 16, pts: 21, avg: 1.1 } }));
    expect(calm.kind).toBe('seguir');
  });
  it('lo de hoy cuenta con prudencia', () => {
    expect(heatOf({ pts: 4, uses: 2, sec: 100 })).toBe(0);
    expect(heatOf({ pts: 16, uses: 9, sec: 900 })).toBeGreaterThan(0.2);
    expect(todayLean(3, 5, 2, 3)).toBe(0);
    expect(todayLean(6, 14, 8, 13)).toBeGreaterThan(0.2);
    expect(sameSet(FREE, { ...FREE })).toBe(true);
    expect(valueOfSet({ mine, theirs }, FREE)).toBeCloseTo(0, 5);
  });
  it('el segundo lo lleva solo en el partido, sin cambiar a cada rato', () => {
    let n = 0;
    for (let k = 0; k < 12; k++) {
      const r = simulateGame(manual(L[k]!, { atkAuto: true }), L[k + 1]!, 3800 + k, { pbp: true });
      n += r.pbp!.filter((e) => e[0] === EV.ADJUST && e[3] === 0 && e[6]! % 100 === ADJ.ATTACK).length;
    }
    expect(n / 12).toBeGreaterThan(0.2);
    expect(n / 12).toBeLessThan(6);
  });
  it('jugar para dos: los dos reciben más', () => {
    const t = L[3]!, [a, b] = [...menOf(t)].sort((x, y) => y.m - x.m).slice(1, 3).map((x) => x.p.id);
    const uses = (f: Partial<Tactics>) => { let u = 0; for (let k = 0; k < 40; k++) { const r = simulateGame(manual(t, f), L[8]!, 700 + k, { pbp: true }); u += r.pbp!.filter((e) => (e[0] === EV.MADE || e[0] === EV.MISS) && (e[4] === a || e[4] === b)).length; } return u / 40; };
    expect(uses({ focus: a!, focus2: b! })).toBeGreaterThan(uses({}) + 2);
  }, 60000);
  it('jugar para los de dentro mete más el balón ahí', () => {
    const t = L[4]!, share = (f: Partial<Tactics>) => { let i = 0, n = 0; for (let k = 0; k < 40; k++) { const r = simulateGame(manual(t, f), L[8]!, 900 + k); for (const p of t.players) { const x = r.box.get(p.id); if (!x) continue; const u = Number(x[2] ?? 0) + Number(x[4] ?? 0); n += u; if (p.pos1 === 'PF' || p.pos1 === 'C') i += u; } } return i / n; };
    expect(share({ focus: FOCUS_IN })).toBeGreaterThan(share({}));
  }, 60000);
});

describe('avisar antes de que el rival se caliente', () => {
  it('con 3 de 4 o 3 de 5 ya avisa, sin saltar por nada, y vuelve a avisar si siguen', () => {
    expect(hotThree(3, 4)).toBe(1); expect(hotThree(3, 5)).toBe(1); expect(hotThree(4, 5)).toBe(1); expect(hotThree(4, 8)).toBe(1);
    expect(hotThree(2, 3)).toBe(0); expect(hotThree(2, 5)).toBe(0); expect(hotThree(3, 9)).toBe(0);
    expect(hotThree(6, 13)).toBe(2);
    expect(hotTwo(7, 9)).toBe(true); expect(hotTwo(5, 9)).toBe(false);
  });
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let s3: any;
let db: Db;
let me = 0;
const player = (name: string) => db.rows<{ id: number; club_id: number | null; draft_year: number | null; draft_no: number | null }>('SELECT id, club_id, draft_year, draft_no FROM player WHERE name = ?', [name])[0]!;
describe('con una partida', () => {
  beforeAll(async () => {
    s3 = await sqlite3InitModule();
    db = wrapDb(new s3.oo1.DB(':memory:'), s3);
    migrate(db);
    createUniverse(db, { name: 'v038', seed: 38, id: 'v038', pack: BUILTIN_PACK });
    transaction(db, () => applyDataFixes(db));
    me = db.rows<{ id: number }>("SELECT id FROM club WHERE short = 'ZAR' AND country = 'ES'")[0]!.id;
    chooseClub(db, me);
  }, 300000);
  it('el draft real de cada uno', () => {
    expect(schemaVersion(db)).toBeGreaterThanOrEqual(26);
    expect(player('LeBron James')).toMatchObject({ draft_year: 2003, draft_no: 1 });
    expect(player('Nikola Jokić')).toMatchObject({ draft_year: 2014, draft_no: 41 });
    const n = db.rows<{ n: number }>('SELECT COUNT(*) AS n FROM player WHERE draft_no > 0')[0]!.n;
    expect(n).toBeGreaterThan(300);
    const dup = db.rows('SELECT draft_year, draft_no FROM player WHERE draft_no > 0 GROUP BY 1, 2 HAVING COUNT(*) > 1');
    expect(dup).toEqual([]);
  });
  it('James Nnaji está libre, con margen y poco asentado', () => {
    const p = player('James Nnaji');
    expect(p).toMatchObject({ club_id: null, draft_year: 2023, draft_no: 31 });
    const a = db.rows<{ ovr: number; pot: number }>('SELECT a.ovr, p.potential AS pot FROM player p JOIN player_attributes a ON a.player_id = p.id WHERE p.id = ? ORDER BY a.season DESC LIMIT 1', [p.id])[0]!;
    expect(a.ovr).toBeLessThanOrEqual(64); expect(a.pot).toBeGreaterThanOrEqual(70);
    transaction(db, () => applyDataFixes(db)); // no se duplica
    expect(db.rows("SELECT 1 FROM player WHERE name = 'James Nnaji'").length).toBe(1);
  });
  it('Kassius Robertson, de Andorra al Bilbao Basket', () => {
    const p = player('Kassius Robertson');
    expect(db.rows<{ s: string }>('SELECT short AS s FROM club WHERE id = ?', [p.club_id!])[0]!.s).toBe('BLB');
    expect(db.rows<{ c: number }>('SELECT club_id AS c FROM contract WHERE player_id = ?', [p.id])[0]!.c).toBe(p.club_id);
    expect(db.rows<{ text: string }>('SELECT text FROM news WHERE player_id = ?', [p.id]).some((n) => /Bilbao/.test(n.text))).toBe(true);
  });
  it('los mejores en un atributo, con el jugador desde el que se mira', () => {
    const t = attrTop(db, 'blk', player('LeBron James').id, 'mundo', 25);
    expect(t.rows.length).toBe(25);
    expect(t.rows.every((r, i) => i === 0 || t.rows[i - 1]!.v >= r.v)).toBe(true);
    expect(t.me === null || t.me.rank > 1).toBe(true);
    const pg = attrTop(db, 'pas', db.rows<{ id: number }>("SELECT id FROM player WHERE name LIKE '%Campazzo%'")[0]!.id, 'puesto', 50);
    expect(new Set(pg.rows.map((r) => r.pos1)).size).toBe(1);
    expect(() => attrTop(db, 'x; DROP' as never, null)).toThrow();
  });
  const targets = () => db.rows<{ id: number }>("SELECT p.id FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = 2026 JOIN club c ON c.id = p.club_id WHERE c.competition_id = 1 AND c.id <> ? AND p.youth = 0 AND a.ovr BETWEEN 68 AND 74 ORDER BY p.id LIMIT 14", [me]).map((x) => x.id);
  it('el otro club dice qué quiere, y lo que propone vale de verdad', () => {
    let some = 0;
    for (const id of targets()) {
      const r = tradeAsk(db, id);
      expect(r.like.length + (r.block ? 1 : 0)).toBeGreaterThan(0);
      for (const o of r.offers) {
        some++;
        const p = { give: o.give.map((g) => g.id), get: id, cash: o.cash };
        const v = tradeValue(db, p); expect(v.offered).toBeGreaterThanOrEqual(v.wanted - 1);
      }
    }
    expect(some).toBeGreaterThan(6);
  });
  it('en un cambio se puede tocar el sueldo: subirlo siempre, bajarlo si le compensa', () => {
    const id = targets()[0]!;
    const one = tradeDeal(db, id, me, 1), long = tradeDeal(db, id, me, 5);
    expect(one.need).toBeGreaterThan(0); expect(long.until).toBeGreaterThan(one.until);
    expect(tradeDeal(db, id, me, one.left).need).toBeLessThanOrEqual(one.now + 5_000);
    const pick = targets().map((t) => ({ t, r: tradeAsk(db, t) })).find((x) => x.r.offers.some((o) => o.give.length === 1 && o.cash >= 0))!;
    const o = pick.r.offers.find((x) => x.give.length === 1 && x.cash >= 0)!, p = { give: [o.give[0]!.id], get: pick.t, cash: o.cash };
    const d = tradeDeal(db, pick.t, me, 3);
    const no = proposeTrade(db, { ...p, deal: { salary: Math.round(d.need * 0.7), years: 3 } });
    expect(no.ok).toBe(false); expect(no.needSalary).toBeGreaterThan(0);
    const cash0 = db.rows<{ c: number }>('SELECT cash AS c FROM club WHERE id = ?', [me])[0]!.c;
    const yes = proposeTrade(db, { ...p, deal: { salary: Math.ceil((no.needSalary! * 1.02) / 5000) * 5000, years: 3 } });
    expect(yes.message).toMatch(/Hecho|plantilla|cupo|límite/i);
    if (yes.ok) {
      const c = db.rows<{ salary: number; club: number }>('SELECT c.salary, p.club_id AS club FROM contract c JOIN player p ON p.id = c.player_id WHERE p.id = ?', [pick.t])[0]!;
      expect(c.club).toBe(me); expect(c.salary).toBeGreaterThanOrEqual(no.needSalary!);
      expect(db.rows<{ c: number }>('SELECT cash AS c FROM club WHERE id = ?', [me])[0]!.c).toBe(cash0 - o.cash);
    }
  });
  it('la tabla de defensas en puntos por partido, frente a lo que tienes', () => {
    const g = db.rows<{ id: number }>("SELECT id FROM game WHERE status <> 'jugado' AND (home_id = ? OR away_id = ?) ORDER BY day LIMIT 1", [me, me])[0]!.id;
    const t = defTable(db, g, BASE)!;
    expect(t.system.individual).toBe(0); expect(t.focus.equilibrada).toBe(0); expect(t.line.media).toBe(0);
    expect(new Set(Object.values(t.system)).size).toBeGreaterThan(3);
    expect(Object.keys(t.marks).length).toBeGreaterThanOrEqual(8);
    expect(t.best.gain).toBeGreaterThanOrEqual(0);
  });
  it('la previa: un plan de ataque y uno de defensa, sin contradecirse, y al aplicarlos dejan de salir', () => {
    const gs = db.rows<{ id: number }>("SELECT id FROM game WHERE status <> 'jugado' AND (home_id = ? OR away_id = ?) ORDER BY day LIMIT 12", [me, me]);
    const first = new Set<string>(); let plans = 0;
    for (const g of gs) {
      const r = scoutRival(db, g.id)!;
      const kinds = r.advice.map((a) => a.advice!.kind);
      expect(kinds.filter((k) => k === 'atkplan').length).toBeLessThanOrEqual(1);
      expect(kinds.some((k) => ['playfor', 'spacing', 'shot'].includes(k))).toBe(false);
      if (r.hurt[0]) first.add(r.hurt[0].text.slice(0, 22));
      expect([...r.hurt, ...r.risk, ...r.advice].every((t) => !/undefined|NaN|\.\./.test(`${t.text} ${t.why ?? ''}`))).toBe(true);
      // Lo de «defiende mal para su puesto», si sale, va el último.
      const k = r.hurt.findIndex((h) => h.text.includes('para su puesto')); if (k >= 0) expect(k).toBe(r.hurt.length - 1);
      const plan = r.advice.find((a) => a.advice!.kind === 'atkplan');
      if (plan && !plans) {
        plans++;
        applyAdvice(db, me, plan.advice!);
        const again = scoutRival(db, g.id)!;
        expect(again.advice.some((a) => a.advice!.kind === 'atkplan')).toBe(false);
        db.exec('DELETE FROM tactics WHERE club_id = ?', [me]);
      }
    }
    expect(plans).toBe(1);
    expect(first.size).toBeGreaterThanOrEqual(3); // ya no empieza siempre igual
    expect(tactics(db, me).focus ?? null).toBeNull();
  });
  it('lo que se sabe de sus otros partidos no falla sin partidos jugados', () => {
    const opp = db.rows<{ id: number }>('SELECT id FROM club WHERE competition_id = 1 AND id <> ? LIMIT 1', [me])[0]!.id;
    const f = rivalForm(db, opp, me, 2026, 1);
    expect(f.lean).toBe(0); expect(f.three).toBeNull(); expect(f.late?.est).toBe(true); expect(f.last).toBeNull();
    const r = leagueRanks(db, 1, 2026, opp); expect(Object.values(r.rank).every((x) => x >= 1 && x <= r.n)).toBe(true);
  });
  const one = <T,>(q: string, a: unknown[] = []) => db.rows<{ v: T }>(q, a as never[])[0]!.v;
  it('los números rojos: cuenta lo que se vende cada año y dice con quién se cubre', () => {
    expect(eur(6_450_000)).toBe('6.450.000 €');
    expect(salesHabit(db, me, 2026)).toBe(0); // sin temporadas cerradas no hay costumbre
    const pid = one<number>('SELECT id AS v FROM player WHERE club_id = ? AND youth = 0 LIMIT 1', [me]);
    const back = db.rows<{ salary: number; until: number }>('SELECT salary, until FROM contract WHERE player_id = ?', [pid])[0]!;
    db.exec('INSERT INTO club_season_finance (season, club_id, budget, wages) VALUES (2025, ?, 1, 1)', [me]);
    db.exec("INSERT INTO transfer (season, day, player_id, from_club, to_club, fee, kind) VALUES (2025, 1, ?, ?, 1, 9000000, 'traspaso'), (2026, 1, ?, ?, 1, 3000000, 'traspaso')", [pid, me, pid, me]);
    const habit = salesHabit(db, me, 2026);
    expect(habit).toBeGreaterThan(0); expect(habit).toBeLessThanOrEqual(6_000_000);
    db.exec('UPDATE contract SET salary = 30000000, until = 2029 WHERE player_id = ?', [pid]);
    const next = moneyPlan(db, me)[1]!;
    expect(next.cashEnd).toBeLessThan(0); expect(next.habit).toBe(habit);
    const who = coverSale(db, me, 2_000_000)!;
    expect(who.length).toBeGreaterThanOrEqual(1); expect(who.length).toBeLessThanOrEqual(3);
    expect(who.reduce((a, p) => a + 0.85 * p.value + p.salary, 0)).toBeGreaterThanOrEqual(2_000_000);
    expect(coverSale(db, me, 0)).toBeNull();
    db.exec('UPDATE contract SET salary = ?, until = ? WHERE player_id = ?', [back.salary, back.until, pid]);
    db.exec('DELETE FROM club_season_finance WHERE season = 2025'); db.exec("DELETE FROM transfer WHERE kind = 'traspaso' AND fee IN (9000000, 3000000)");
  });
  it('el presupuesto fijo crece con el puesto, hacia el de los clubes de esa zona', () => {
    expect(meritRaise(db, me, 2026, 5_000_000, 5_000_000)).toBeNull(); // aún no se han jugado ocho jornadas
    const games = db.rows<{ id: number; h: number }>("SELECT id, home_id AS h FROM game WHERE season = 2026 AND competition_id = 1 AND stage = 'regular' AND (home_id = ? OR away_id = ?) ORDER BY day LIMIT 10", [me, me]);
    for (const g of games) db.exec("UPDATE game SET status = 'jugado', home_pts = ?, away_pts = ? WHERE id = ?", [g.h === me ? 90 : 70, g.h === me ? 70 : 90, g.id]);
    const m = meritRaise(db, me, 2026, 5_000_000, 5_200_000)!;
    expect(m.rank).toBe(1); expect(m.target).toBeGreaterThan(10_000_000);
    expect(m.raise).toBeCloseTo(0.25 * (m.target - 5_000_000) - 200_000, -5);
    expect(meritRaise(db, me, 2026, 5_000_000, m.target)!.raise).toBe(0); // si ya sube solo, nada más
    expect(meritRaise(db, me, 2026, 200_000_000, 200_000_000)!.raise).toBe(0); // y nunca baja
    expect(seasonForecast(db, me, 2026).merit).toBeTruthy();
    for (const g of games) db.exec("UPDATE game SET status = 'pendiente', home_pts = NULL, away_pts = NULL WHERE id = ?", [g.id]);
  });
  const club = () => db.rows<{ cash: number; budget: number; fans: number }>('SELECT cash, budget, fans FROM club WHERE id = ?', [me])[0]!;
  const put = (offer: INV.Offer | null, x: object = {}) => setSetting(db, 'investors.state', JSON.stringify({ club: me, offer, investor: null, dare: null, naming: null, rolled: -1, season: 2026, count: 0, since: 0, lastInvestor: -9, ...x }));
  it('el inversor pone dinero, y se lo lleva si vendes a su estrella o no cumples', () => {
    const ch = INV.investorChance(db, me).p; expect(ch).toBeGreaterThanOrEqual(0.05); expect(ch).toBeLessThanOrEqual(0.45);
    const t = Array.from({ length: 200 }, (_, i) => INV.investorTerms(new Rng(i), 10_000_000));
    expect(t.every((x) => x.raise >= 1_500_000 && x.raise <= 9_000_000 && x.entry >= 3_000_000 && x.entry <= 10_000_000)).toBe(true);
    const big = t.filter((x) => x.big).length; expect(big).toBeGreaterThan(20); expect(big).toBeLessThan(65);
    const star = db.rows<{ id: number; name: string }>('SELECT id, name FROM player WHERE club_id = ? AND youth = 0 LIMIT 1', [me])[0]!;
    const offer: INV.Offer = { kind: 'inversor', id: 'x', name: 'Grupo X', big: false, raise: 2_000_000, entry: 3_000_000, goal: 'titulo', star, expires: 99 };
    const a = club(); put(offer);
    expect(INV.investorsView(db, me).offer?.id).toBe('x');
    expect(INV.answerOffer(db, me, 'otra', 'si').ok).toBe(false);
    expect(INV.answerOffer(db, me, 'x', 'si').ok).toBe(true);
    expect(club()).toMatchObject({ cash: a.cash + 3_000_000, budget: a.budget + 2_000_000 });
    expect(INV.investorChance(db, me).p).toBe(0);
    // Lo vendes: se va, y con su dinero.
    db.exec('UPDATE player SET club_id = 1 WHERE id = ?', [star.id]);
    db.exec("INSERT INTO transfer (season, day, player_id, from_club, to_club, fee, kind) VALUES (2026, 1, ?, ?, 1, 1, 'traspaso')", [star.id, me]);
    const ev = INV.investorsDay(db, me, []);
    expect(ev.join(' ')).toMatch(/deja el club.*recupera/);
    expect(club()).toMatchObject({ cash: a.cash, budget: a.budget });
    db.exec('UPDATE player SET club_id = ? WHERE id = ?', [me, star.id]);
    // No cumple en tres temporadas: se lleva la subida, no la entrada.
    put(offer); INV.answerOffer(db, me, 'x', 'si');
    const out: string[] = []; INV.investorsSummer(db, 2026, me, out); expect(out).toEqual([]);
    INV.investorsSummer(db, 2028, me, out); expect(out.join(' ')).toMatch(/se va/);
    expect(club()).toMatchObject({ cash: a.cash + 3_000_000, budget: a.budget });
    // Cumple: se queda para siempre.
    put(offer); INV.answerOffer(db, me, 'x', 'si');
    db.exec('INSERT INTO season_result (season, competition_id, champion_id) VALUES (2027, 1, ?)', [me]);
    const ok: string[] = []; INV.investorsSummer(db, 2027, me, ok); expect(ok.join(' ')).toMatch(/para siempre/);
    expect(club().budget).toBe(a.budget + 2_000_000);
    db.exec('DELETE FROM season_result WHERE season = 2027');
    db.exec('UPDATE club SET cash = ?, budget = ? WHERE id = ?', [a.cash, a.budget, me]);
  });
  it('reto, amistoso y nombre del pabellón', () => {
    const a = club();
    const reto: INV.Offer = { kind: 'reto', id: 'r', name: 'Marca', safe: 100_000, prize: 500_000, need: 2, of: 3, expires: 99 };
    put(reto); INV.answerOffer(db, me, 'r', 'seguro'); expect(club().cash).toBe(a.cash + 100_000);
    put(reto); INV.answerOffer(db, me, 'r', 'si'); INV.investorsDay(db, me, [true]); INV.investorsDay(db, me, [false]);
    expect(INV.investorsDay(db, me, [true]).join(' ')).toMatch(/cumplido/); expect(club().cash).toBe(a.cash + 600_000);
    put(reto); INV.answerOffer(db, me, 'r', 'si'); INV.investorsDay(db, me, [false]); expect(INV.investorsDay(db, me, [false]).join(' ')).toMatch(/perdido/);
    put({ kind: 'amistoso', id: 'a', name: 'Dubái', pay: 400_000, expires: 99 });
    const f0 = one<number>('SELECT AVG(fatigue) AS v FROM player WHERE club_id = ? AND youth = 0', [me]);
    INV.answerOffer(db, me, 'a', 'si'); expect(club().cash).toBe(a.cash + 1_000_000);
    expect(one<number>('SELECT AVG(fatigue) AS v FROM player WHERE club_id = ? AND youth = 0', [me])).toBeGreaterThan(f0 + 0.2);
    put({ kind: 'nombre', id: 'n', name: 'Marca', perYear: 300_000, years: 5, expires: 99 }); INV.answerOffer(db, me, 'n', 'si');
    expect(INV.namingIncome(db, me, 2030)).toBe(300_000); expect(INV.namingIncome(db, me, 2031)).toBe(0); expect(INV.namingIncome(db, me + 1, 2027)).toBe(0);
    expect(club().fans).toBeLessThan(a.fans);
    put(reto); expect(INV.answerOffer(db, me, 'r', 'no').ok).toBe(true); expect(INV.investorsView(db, me).offer).toBeNull();
  });
});
