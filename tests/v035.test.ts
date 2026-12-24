import { beforeAll, describe, expect, it } from 'vitest';
import sqlite3InitModule from '@sqlite.org/sqlite-wasm';
import { wrapDb } from '../src/db/adapter';
import { getSetting, logRating, migrate, transaction, type Db } from '../src/core/schema';
import { chooseClub, createUniverse, formCarry, getUniverse } from '../src/core/season';
import { BUILTIN_PACK, applyDataFixes } from '../src/core/realpack';
import { ATTR_KEYS, type Attrs, addSkill, bestRole, compress, expand, generatePlayer, overall, overallManual, capToPotential } from '../src/core/attributes';
import { RANKS, TOP, applyWorldScale, rankTop, realSkills, refit } from '../src/core/worldscale';
import { shotOver } from '../src/core/metrics';
import { playerImpact, playerLines, ratingWhy } from '../src/core/queries';
import { playerProfile } from '../src/core/profile';
import { trainOneWeek } from '../src/core/training';
import { talentClass } from '../src/core/talent';
import { HEIGHTS } from '../src/core/mybuild';
import { legacyLevel } from '../src/core/mylegacy';
import * as MJ from '../src/core/myplayer';
import * as MM from '../src/core/mymatch';
import { simulateGame } from '../src/core/engine';
import { loadTeam } from '../src/core/season';
import { Rng } from '../src/core/rng';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let s3: any;
let db: Db;
let me = 0;
const world = () => {
  const d = wrapDb(new s3.oo1.DB(':memory:'), s3);
  migrate(d);
  createUniverse(d, { name: 'v035', seed: 35, id: 'v035', pack: BUILTIN_PACK });
  transaction(d, () => applyDataFixes(d));
  return d;
};
const attrsOf = (d: Db, id: number) => { const r = d.rows<Record<string, number>>('SELECT * FROM player_attributes WHERE player_id = ? ORDER BY season DESC LIMIT 1', [id])[0]!; return Object.fromEntries(ATTR_KEYS.map((k) => [k, r[k]!])) as Attrs; };
const byName = (n: string) => db.rows<{ id: number }>('SELECT id FROM player WHERE name = ?', [n])[0]!.id;
beforeAll(async () => {
  s3 = await sqlite3InitModule();
  db = world();
  me = db.rows<{ id: number }>("SELECT id FROM club WHERE short = 'ZAR' AND country = 'ES'")[0]!.id;
  chooseClub(db, me);
}, 300000);

describe('v0.35: escala mundial', () => {
  it('ida y vuelta entre notas y puntos; arriba cuesta más subir', () => {
    for (let v = 1; v <= 99; v++) expect(Math.round(compress(expand(v)))).toBe(v);
    expect(expand(95) - expand(94)).toBeGreaterThan(expand(60) - expand(59));
    expect(addSkill(60, 3)).toBeGreaterThanOrEqual(63);
    expect(addSkill(94, 3)).toBeLessThan(97);
  });
  it('desde 90 quedan pocos y el 99 es para uno o dos', () => {
    for (const k of ['sht3', 'pas', 'blk', 'dreb', 'stl', 'hdl'] as const) {
      const n = (v: number) => db.rows<{ n: number }>(`SELECT COUNT(*) AS n FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = 2026 WHERE p.retired = 0 AND p.youth = 0 AND a.${k} >= ${v}`)[0]!.n;
      expect(n(90), k).toBeLessThan(120);
      expect(n(90), k).toBeGreaterThan(30);
      expect(n(99), k).toBeLessThanOrEqual(3);
      expect(n(98), k).toBeGreaterThanOrEqual(1);
    }
    expect(RANKS[0]).toEqual([1, 99]);
  });
  it('los reales parten de sus estadísticas: tapona quien tapona y pasa quien pasa', () => {
    expect(realSkills().size).toBeGreaterThan(300);
    expect(attrsOf(db, byName('Victor Wembanyama')).blk).toBeGreaterThanOrEqual(97);
    expect(attrsOf(db, byName('Luka Dončić')).pas).toBeGreaterThanOrEqual(92);
    expect(attrsOf(db, byName('Luka Dončić')).intd).toBeLessThan(75);
  });
  it('se aplica una sola vez y no cambia medias', () => {
    const sum = () => db.rows<{ s: number }>('SELECT SUM(ovr) AS s FROM player_attributes')[0]!.s;
    const a = sum();
    expect(applyWorldScale(db)).toBe(0);
    expect(sum()).toBe(a);
  });
  it('para cuadrar la media no se regala lo que no es del puesto', () => {
    const a = attrsOf(db, byName('Luka Dončić'));
    const low = Object.fromEntries(ATTR_KEYS.map((k) => [k, Math.min(a[k], 70)])) as Attrs;
    const b = refit(low, 'PG', 188, 88, new Set());
    expect(b.pas - low.pas).toBeGreaterThan(12);
    expect(b.post - low.post).toBeLessThan(6);
    expect(overall(b, 'PG', 188)).toBe(88);
  });
  it('cada verano se rehace la cima: un 99 por aspecto, sin tocar la media', () => {
    const d = world();
    d.exec('UPDATE player_attributes SET sht3 = 99 WHERE player_id IN (SELECT p.id FROM player p JOIN player_attributes a ON a.player_id = p.id WHERE p.retired = 0 AND p.youth = 0 ORDER BY a.sht3 DESC LIMIT 30)');
    const rows = d.rows<Record<string, number | string>>('SELECT p.id AS pid, p.pos1, p.height_cm, a.* FROM player p JOIN player_attributes a ON a.player_id = p.id WHERE a.sht3 = 99');
    for (const r of rows) d.exec('UPDATE player_attributes SET ovr = ? WHERE player_id = ?', [overall(r as unknown as Attrs, r.pos1 as 'PG', Number(r.height_cm)), Number(r.pid)]);
    const before = new Map(d.rows<{ id: number; o: number }>('SELECT player_id AS id, ovr AS o FROM player_attributes').map((x) => [x.id, x.o]));
    expect(rankTop(d, 2026)).toBeGreaterThan(20);
    expect(d.rows<{ n: number }>('SELECT COUNT(*) AS n FROM player_attributes a JOIN player p ON p.id = a.player_id WHERE a.sht3 = 99 AND p.retired = 0 AND p.youth = 0')[0]!.n).toBe(1);
    expect(d.rows<{ n: number }>('SELECT COUNT(*) AS n FROM player_attributes a JOIN player p ON p.id = a.player_id WHERE a.sht3 >= 95 AND p.retired = 0 AND p.youth = 0')[0]!.n).toBeLessThanOrEqual(TOP[TOP.length - 1]![0]);
    let off = 0;
    for (const x of d.rows<{ id: number; o: number }>('SELECT player_id AS id, ovr AS o FROM player_attributes')) { const e = Math.abs(x.o - before.get(x.id)!); expect(e).toBeLessThanOrEqual(1); off += e; }
    expect(off).toBeLessThanOrEqual(3);
  });
});

describe('v0.35: media por forma de jugar y bases altos', () => {
  it('la media es la de su mejor papel, nunca menos que la de manual', () => {
    for (const n of ['Stephen Curry', 'Nikola Jokić', 'Luka Dončić']) {
      const p = db.rows<{ pos1: 'PG' | 'C'; h: number; id: number }>('SELECT pos1, height_cm AS h, id FROM player WHERE name = ?', [n])[0]!;
      const a = attrsOf(db, p.id);
      expect(overall(a, p.pos1, p.h)).toBeGreaterThanOrEqual(overallManual(a, p.pos1, p.h));
      expect(bestRole(a, p.pos1).role).toBeTruthy();
    }
  });
  it('salen bases de más de dos metros, y se pueden crear hasta 2,11', () => {
    const rng = new Rng(7);
    let tall = 0;
    for (let i = 0; i < 1500; i++) if (generatePlayer(rng, { pos: 'PG', quality: 70, age: 20, season: 2026, nationality: 'US', name: `x${i}` }).heightCm >= 200) tall++;
    expect(tall).toBeGreaterThan(20);
    expect(tall).toBeLessThan(150);
    expect(HEIGHTS.PG[1]).toBe(211);
  });
  it('Ben Simmons: base de 2,08, libre y sano', () => {
    const r = db.rows<{ club: number | null; h: number; pos1: string; inj: number; ovr: number; sht3: number; pas: number }>("SELECT p.club_id AS club, p.height_cm AS h, p.pos1, p.injury_games AS inj, a.ovr, a.sht3, a.pas FROM player p JOIN player_attributes a ON a.player_id = p.id WHERE p.name = 'Ben Simmons'")[0]!;
    expect(r).toMatchObject({ club: null, h: 208, pos1: 'PG', inj: 0, ovr: 71 });
    expect(r.sht3).toBeLessThan(30);
    expect(r.pas).toBeGreaterThan(75);
  });
  it('el potencial es un techo de verdad', () => {
    const id = byName('Luka Dončić');
    const a = attrsOf(db, id);
    const up = Object.fromEntries(ATTR_KEYS.map((k) => [k, Math.min(99, a[k] + 6)])) as Attrs;
    const o = overall(a, 'PG', 201);
    expect(overall(capToPotential(a, up, 'PG', 201, o, o, 1), 'PG', 201)).toBeLessThanOrEqual(o + 1);
  });
});

describe('v0.35: subir y bajar con motivo', () => {
  it('entrenar con el grupo no sube a los de 29 o más', () => {
    const d = world();
    const c = d.rows<{ id: number }>("SELECT id FROM club WHERE short = 'ZAR' AND country = 'ES'")[0]!.id;
    chooseClub(d, c);
    const old = () => d.rows<{ id: number; s: number }>(`SELECT a.player_id AS id, ${ATTR_KEYS.map((k) => `a.${k}`).join('+')} AS s FROM player_attributes a JOIN player p ON p.id = a.player_id WHERE a.season = 2026 AND p.retired = 0 AND 2026 - p.birth_year >= 29`);
    const b = new Map(old().map((x) => [x.id, x.s]));
    transaction(d, () => { for (let w = 0; w < 4; w++) trainOneWeek(d, 2026, 20 + w * 3, 9 + w); });
    for (const x of old()) expect(x.s).toBeLessThanOrEqual(b.get(x.id)!);
  });
  it('la forma del año cuenta igual hacia arriba y hacia abajo', () => {
    expect(formCarry(4, 26).keep).toBe(2);
    expect(formCarry(-4, 26).keep).toBe(-2);
    expect(formCarry(0, 26)).toEqual({ keep: 0, pot: 0 });
  });
  it('cada cambio queda apuntado con su motivo', () => {
    const id = byName('Stephen Curry');
    logRating(db, id, 2026, 40, 'forma', 1, 'triples');
    logRating(db, id, 2026, 68, 'forma', 1, 'triples');
    logRating(db, id, 2026, 80, 'edad', -1, null);
    const r = ratingWhy(db, id);
    expect(r.find((x) => x.kind === 'forma')).toMatchObject({ delta: 2, n: 2, detail: 'triples' });
    expect(r.find((x) => x.kind === 'edad')!.delta).toBe(-1);
  });
  it('cada verano llegan caras nuevas con techo de estrella', () => {
    const d = world();
    const n = () => d.rows<{ n: number }>('SELECT COUNT(*) AS n FROM player WHERE retired = 0 AND 2026 - birth_year <= 20 AND potential >= 80')[0]!.n;
    d.exec('UPDATE player SET potential = MIN(potential, 78) WHERE 2026 - birth_year <= 20');
    const a = n();
    talentClass(d, 2026, new Rng(3));
    expect(n() - a).toBeGreaterThanOrEqual(6);
    expect(n() - a).toBeLessThanOrEqual(12);
    expect(talentClass(d, 2026, new Rng(4))).toBeLessThan(6); // con talento de sobra no inventa más
  });
});

describe('v0.35: métricas', () => {
  it('tiro sobre lo esperado: 0 si mete lo que la liga; sube si mete más', () => {
    const lg = new Map([[1, { fga: 1000, fgm: 600 }], [2, { fga: 1000, fgm: 360 }]]);
    const val = (z: number) => (z === 2 ? 3 : 2);
    expect(shotOver([{ zone: 1, fga: 100, fgm: 60 }, { zone: 2, fga: 100, fgm: 36 }], lg, val)!).toBeCloseTo(0, 5);
    expect(shotOver([{ zone: 2, fga: 200, fgm: 90 }], lg, val)!).toBeGreaterThan(5);
    expect(shotOver([{ zone: 2, fga: 5, fgm: 5 }], lg, val)).toBeNull();
  });
  it('sin partidos no hay impacto, y la ficha trae el puesto mundial', () => {
    expect(playerImpact(db, byName('Stephen Curry'))).toBeNull();
    expect(playerLines(db, 2026, 1, 'all').every((l) => l.imp === null || Number.isFinite(l.imp))).toBe(true);
    const p = playerProfile(db, byName('Victor Wembanyama'))!;
    expect(p.world.blk).toBeLessThanOrEqual(3);
    expect(p.real).toBe(true);
    expect(p.total).toBeGreaterThan(2500);
  });
});

describe('v0.35: «Mi jugador», jugar los partidos', () => {
  it('lo que decides cambia la línea y el marcador, y todo cuadra', () => {
    const d = world();
    MJ.createMyPlayer(d, { name: 'Prueba Uno', nationality: 'ES', age: 17, hand: 'R', pos: 'PG', pos2: 'SG', height: 206, wingspan: 212, build: 'generador', points: {}, talent: 'genio' } as unknown as Parameters<typeof MJ.createMyPlayer>[1]);
    const pid = MJ.getMy(d)!.pid;
    expect(d.rows<{ h: number }>('SELECT height_cm AS h FROM player WHERE id = ?', [pid])[0]!.h).toBeGreaterThanOrEqual(196);
    const a = MJ.myRow(d, pid).attrs;
    MJ.writeMine(d, MJ.getMy(d)!, Object.fromEntries(ATTR_KEYS.map((k) => [k, Math.min(90, a[k] + 25)])) as Attrs);
    MJ.startAt(d, MJ.startChoices(d, 'acb')[0]!);
    let played = 0;
    for (let i = 0; i < 400 && played < 4; i++) {
      const st = MJ.getMy(d)!;
      if (st.story) MJ.clearStory(d);
      if (st.event) { MJ.decide(d, 0); continue; }
      if (st.offers.some((o) => o.now)) { MJ.rejectNow(d); continue; }
      if (getUniverse(d)!.phase === 'fin') break;
      if (MM.matchDay(d)?.state !== 'partido') continue;
      let v = MM.matchView(d)!;
      let k = 0;
      while (v.moment) {
        const was = v.score;
        const r = MM.play(d, k++ % v.moment.opts.length);
        expect(r.own).toBeGreaterThanOrEqual(was.own);
        expect(r.opp).toBeGreaterThanOrEqual(was.opp);
        expect(r.own - was.own + r.opp - was.opp).toBeLessThanOrEqual(3);
        v = MM.matchView(d)!;
        expect(v.score.own).toBeGreaterThanOrEqual(r.own);
        expect(v.score.opp).toBeGreaterThanOrEqual(r.opp);
      }
      const f = MM.finish(d).report;
      expect(f.own).not.toBe(f.opp);
      expect(f.moments.length).toBeGreaterThan(0);
      if (!MJ.getMy(d)!.junior.length) {
        const g = d.rows<{ id: number; h: number; a: number; hi: number }>("SELECT g.id, g.home_pts AS h, g.away_pts AS a, g.home_id AS hi FROM game g JOIN game_player_box b ON b.game_id = g.id WHERE b.player_id = ? AND g.status = 'jugado' ORDER BY g.day DESC, g.id DESC LIMIT 1", [pid])[0]!;
        expect([g.h, g.a]).toEqual(f.home ? [f.own, f.opp] : [f.opp, f.own]);
        for (const x of d.rows<{ c: number; p: number }>('SELECT club_id AS c, SUM(pts) AS p FROM game_player_box WHERE game_id = ? GROUP BY club_id', [g.id])) expect(x.p).toBe(x.c === g.hi ? g.h : g.a);
      }
      expect(getSetting(d, 'mj.patch') ?? '').toBe('');
      expect(MJ.getMy(d)!.match ?? null).toBeNull();
      played++;
    }
    expect(played).toBeGreaterThanOrEqual(3);
  }, 300000);
  it('los puntos se pueden repartir solos y el legado tiene escalones', () => {
    const d = world();
    MJ.createMyPlayer(d, { name: 'Prueba Dos', nationality: 'ES', age: 16, hand: 'R', pos: 'SF', pos2: null, height: 201, wingspan: 207, build: 'tirador', points: {}, talent: 'genio' } as unknown as Parameters<typeof MJ.createMyPlayer>[1]);
    MJ.startAt(d, MJ.startChoices(d, 'cantera')[0]!);
    const st = MJ.getMy(d)!;
    st.xp = 20;
    MJ.saveMy(d, st);
    const o = MJ.myRow(d, st.pid).ovr;
    expect(MJ.setAuto(d, true).ok).toBe(true);
    expect(MJ.getMy(d)!.auto).toBe(true);
    expect(MJ.getMy(d)!.xp).toBeLessThan(4);
    expect(MJ.myRow(d, st.pid).ovr).toBeGreaterThanOrEqual(o);
    expect(legacyLevel(0).label).toBe('Por descubrir');
    expect(legacyLevel(90).label).toBe('Jugador de equipo');
  }, 120000);
  it('un club de la ACB sigue metiendo lo normal con la escala nueva', () => {
    const [x, y] = db.rows<{ id: number }>('SELECT id FROM club WHERE competition_id = 1 ORDER BY id LIMIT 2').map((r) => r.id) as [number, number];
    let pts = 0;
    for (let i = 0; i < 40; i++) { const r = simulateGame(loadTeam(db, x, 2026), loadTeam(db, y, 2026), 900 + i); pts += r.score[0] + r.score[1]; }
    expect(pts / 80).toBeGreaterThan(76);
    expect(pts / 80).toBeLessThan(98);
  });
});
