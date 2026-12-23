import { beforeAll, describe, expect, it } from 'vitest';
import sqlite3InitModule from '@sqlite.org/sqlite-wasm';
import { wrapDb } from '../src/db/adapter';
import { migrate, transaction, type Db } from '../src/core/schema';
import { createUniverse, getUniverse } from '../src/core/season';
import { BUILTIN_PACK, applyDataFixes } from '../src/core/realpack';
import * as MJ from '../src/core/myplayer';
import { EVENTS, type Ctx } from '../src/core/myevents';
import { BUILDS, HEIGHTS, TALENTS, buildAttrs, upgradeCost } from '../src/core/mybuild';
import { ATTR_KEYS, POSITIONS, overall } from '../src/core/attributes';

let db: Db;
const one = (s: string, p: (string | number | null)[] = []) => Number(Object.values(db.rows<Record<string, number>>(s, p)[0]!)[0]);
const spec: MJ.CreateSpec = { name: 'Prueba Lagón', nationality: 'ES', age: 17, hand: 'R', pos: 'SG', pos2: 'SF', height: 197, wingspan: 205, build: 'anotador', points: { tiro: 8, fis: 4 }, talent: 'gran' };
beforeAll(async () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const s3: any = await sqlite3InitModule();
  db = wrapDb(new s3.oo1.DB(':memory:'), s3);
  migrate(db);
  createUniverse(db, { name: 'mj', seed: 77, id: 'mj', pack: BUILTIN_PACK });
  transaction(db, () => applyDataFixes(db));
}, 300000);
/** Juega hasta que se cumpla algo, contestando siempre lo primero. */
function play(until: () => boolean, max = 700) {
  for (let i = 0; i < max && !until(); i++) {
    const st = MJ.getMy(db)!;
    if (st.story) MJ.clearStory(db);
    if (st.event) { MJ.decide(db, 0); continue; }
    if (st.offers.some((o) => o.now)) { MJ.rejectNow(db); continue; }
    if (getUniverse(db)!.phase === 'fin') return;
    MJ.careerDay(db);
  }
}

describe('Mi jugador: creación', () => {
  it('cualquier combinación sale con la media prometida y el estilo elegido', () => {
    for (const pos of POSITIONS) for (const b of BUILDS.filter((x) => x.pos.includes(pos))) for (const h of [HEIGHTS[pos][0], HEIGHTS[pos][1]]) {
      const a = buildAttrs({ pos, height: h, wingspan: h + 5, build: b.key, points: {}, target: 51 });
      expect(Math.abs(overall(a, pos, h) - 51)).toBeLessThanOrEqual(1);
      for (const k of ATTR_KEYS) { expect(a[k]).toBeGreaterThanOrEqual(1); expect(a[k]).toBeLessThanOrEqual(99); }
    }
  });
  it('repartir puntos cambia el estilo, no la media', () => {
    const base = { pos: 'SF' as const, height: 201, wingspan: 207, build: 'completo' as const, target: 55 };
    const shot = buildAttrs({ ...base, points: { tiro: 8 } });
    const def = buildAttrs({ ...base, points: { def: 8 } });
    expect(shot.sht3).toBeGreaterThan(def.sht3 + 8);
    expect(def.perd).toBeGreaterThan(shot.perd + 8);
    expect(Math.abs(overall(shot, 'SF', 201) - overall(def, 'SF', 201))).toBeLessThanOrEqual(1);
  });
  it('solo con 16 o 17 años', () => {
    expect(() => MJ.createMyPlayer(db, { ...spec, age: 20 as 17 })).toThrow();
    expect(MJ.careerMode(db)).toBe(null);
  });
  it('llegan ofertas de varios caminos y se puede elegir a dedo cantera, NCAA, ACB, FEB o instituto', () => {
    const st = MJ.createMyPlayer(db, spec);
    expect(MJ.careerMode(db)).toBe('activa');
    const v = MJ.careerView(db)!;
    expect(v.ovr).toBe(TALENTS.gran.ovr[1]);
    expect(new Set(st.offers.map((o) => o.kind))).toEqual(new Set(['cantera', 'club', 'instituto', 'ncaa']));
    for (const k of ['cantera', 'ncaa', 'acb', 'feb', 'instituto'] as const) expect(MJ.startChoices(db, k).length).toBeGreaterThan(5);
    // Todavía no existe para el mundo: no ha elegido.
    expect(one('SELECT retired FROM player WHERE id = ?', [st.pid])).toBe(9);
    expect(() => MJ.careerDay(db)).toThrow();
  });
});

describe('Mi jugador: temporada', () => {
  it('empieza en la Primera FEB, juega con el motor y su línea sale en sus partidos', () => {
    const o = MJ.startChoices(db, 'feb').sort((a, b) => a.rank - b.rank)[0]!;
    MJ.startAt(db, o);
    const st = MJ.getMy(db)!;
    expect(one('SELECT club_id FROM player WHERE id = ?', [st.pid])).toBe(o.club);
    expect(one('SELECT COUNT(*) FROM contract WHERE player_id = ? AND club_id = ?', [st.pid, o.club])).toBe(1);
    play(() => MJ.recentGames(db, MJ.getMy(db)!, 9).filter((g) => g.line).length >= 4);
    const g = MJ.recentGames(db, MJ.getMy(db)!, 9).filter((x) => x.line);
    expect(g.length).toBeGreaterThanOrEqual(4);
    expect(MJ.seasonForm(db, MJ.getMy(db)!)!.gp).toBeGreaterThanOrEqual(4);
    expect(one('SELECT COUNT(*) FROM game_pbp WHERE game_id = ?', [g[0]!.id])).toBe(1);
  }, 120000);
  it('la IA no puede llevárselo: vuelve a su sitio', () => {
    const st = MJ.getMy(db)!;
    db.exec('UPDATE player SET club_id = (SELECT MIN(id) FROM club WHERE id <> ?) WHERE id = ?', [st.place.club, st.pid]);
    expect(MJ.holdPlayer(db, st)).toBe(null);
    expect(one('SELECT club_id FROM player WHERE id = ?', [st.pid])).toBe(st.place.club);
  });
  it('los puntos de mejora suben atributos, cuestan más arriba y no pasan del techo', () => {
    expect(upgradeCost(55, false)).toBeLessThan(upgradeCost(85, false));
    expect(upgradeCost(85, true)).toBe(upgradeCost(85, false) / 2);
    const st = MJ.getMy(db)!;
    st.xp = 5000; MJ.saveMy(db, st);
    const before = MJ.careerView(db)!.attrs.sht3;
    expect(MJ.spend(db, 'sht3').ok).toBe(true);
    expect(MJ.careerView(db)!.attrs.sht3).toBe(before + 1);
    expect(MJ.spend(db, 'exp').ok).toBe(false);
    db.exec('UPDATE player SET potential = ? WHERE id = ?', [MJ.careerView(db)!.ovr + 2, st.pid]);
    MJ.spendAuto(db);
    const v = MJ.careerView(db)!;
    expect(v.ovr).toBeLessThanOrEqual(v.potential);
    expect(v.xp).toBeGreaterThan(0);
    db.exec('UPDATE player SET potential = 88 WHERE id = ?', [st.pid]);
    const s2 = MJ.getMy(db)!; s2.xp = 0; MJ.saveMy(db, s2);
  });
  it('comprar y vender cambia el dinero; sin dinero no se compra', () => {
    expect(MJ.buyGood(db, 'mansion').ok).toBe(false);
    const st = MJ.getMy(db)!; st.money = 1_000_000; MJ.saveMy(db, st);
    expect(MJ.buyGood(db, 'gimnasio').ok).toBe(true);
    expect(MJ.getMy(db)!.money).toBe(880_000);
    expect(MJ.sellGood(db, 'gimnasio').ok).toBe(true);
    expect(MJ.getMy(db)!.goods).toEqual([]);
  });
  it('todas las decisiones tienen texto, dos opciones o más y algo que cambia', () => {
    const c: Ctx = { age: 24, ovr: 75, kind: 'club', club: 'Zaragoza', mpg: 22, grade: 7, form: 1, trust: 70, mates: 70, fame: 50, morale: 60, fatigue: 0.5, money: 1e6, salary: 1e6, injured: false, games: 10, month: 12, nba: false, goods: [], last: { pts: 25, grade: 8.5, win: true, min: 30 }, streak: 4 };
    expect(EVENTS.length).toBeGreaterThanOrEqual(25);
    expect(new Set(EVENTS.map((e) => e.key)).size).toBe(EVENTS.length);
    for (const e of EVENTS) {
      expect(e.text(c).length).toBeGreaterThan(20);
      const os = e.options(c);
      expect(os.length).toBeGreaterThanOrEqual(2);
      expect(os.some((o) => Object.values(o.fx).some((x) => x))).toBe(true);
    }
  });
  it('acaba la temporada, llegan el resumen y el verano, y empieza la siguiente donde firma', () => {
    play(() => getUniverse(db)!.phase === 'fin');
    let v = MJ.careerView(db)!;
    expect(v.phase).toBe('fin');
    expect(v.story!.lines.length).toBeGreaterThan(0);
    MJ.clearStory(db);
    // Tenía contrato de tres años: puede seguir sin elegir nada.
    expect(v.bound).toBe(true);
    const teams = one('SELECT COUNT(*) FROM club');
    const r = MJ.careerNewSeason(db);
    v = MJ.careerView(db)!;
    expect(r.season).toBe(2027);
    expect(v.age).toBe(18);
    expect(v.place.kind).toBe('club');
    expect(one('SELECT retired FROM player WHERE id = ?', [v.pid])).toBe(0);
    expect(one('SELECT COUNT(*) FROM player_attributes WHERE player_id = ? AND season = 2027', [v.pid])).toBe(1);
    expect(one('SELECT COUNT(*) FROM club')).toBeGreaterThanOrEqual(teams);
    expect(one('SELECT COUNT(*) FROM player WHERE retired = 9')).toBe(0);
  }, 200000);
  it('en la NCAA (simulación rápida) también queda su línea de cada partido, y cuadra', () => {
    const st = MJ.getMy(db)!;
    const p = MJ.myRow(db, st.pid);
    const c = db.rows<{ id: number; name: string }>('SELECT id, name FROM club WHERE competition_id = 13 ORDER BY reputation LIMIT 1')[0]!;
    db.exec('UPDATE player_attributes SET ovr = MAX(ovr, 78) WHERE player_id = ?', [st.pid]);
    transaction(db, () => { MJ.placePlayer(db, st, { kind: 'ncaa', club: c.id, name: c.name, salary: 0, until: 2027, role: '' }); MJ.saveMy(db, st); });
    play(() => MJ.recentGames(db, MJ.getMy(db)!, 9).filter((g) => g.line).length >= 3);
    const g = MJ.recentGames(db, MJ.getMy(db)!, 9).filter((x) => x.line);
    expect(g.length).toBeGreaterThanOrEqual(3);
    for (const x of g) { const l = x.line!; expect(l.pts).toBe(2 * l.fgm2 + 3 * l.fgm3 + l.ftm); expect(l.fga2).toBeGreaterThanOrEqual(l.fgm2); expect(l.fga3).toBeGreaterThanOrEqual(l.fgm3); }
    expect(p.age).toBe(18);
  }, 200000);
  it('retirarse termina la carrera y se puede seguir de mánager', () => {
    db.exec("UPDATE universe SET phase = 'fin'");
    expect(MJ.toManager(db, 1).ok).toBe(false);
    expect(MJ.retireMy(db).ok).toBe(true);
    expect(MJ.careerMode(db)).toBe('fin');
    expect(MJ.toManager(db, 1).ok).toBe(true);
    expect(MJ.careerMode(db)).toBe(null);
    expect(getUniverse(db)!.user_club_id).toBe(1);
  });
});
