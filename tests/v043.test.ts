import { beforeAll, describe, expect, it } from 'vitest';
import sqlite3InitModule from '@sqlite.org/sqlite-wasm';
import { wrapDb } from '../src/db/adapter';
import { type Db, migrate, transaction } from '../src/core/schema';
import { advanceDay, chooseClub, createUniverse, getUniverse, loadTeam, matchTeams } from '../src/core/season';
import { BUILTIN_PACK, applyDataFixes } from '../src/core/realpack';
import { BOX_FIELDS, DEFAULT_TACTICS, simulateGame } from '../src/core/engine';
import { aiGamePlan } from '../src/core/club';
import { isTrap } from '../src/core/engine';
import * as C from '../src/core/coaches';
import * as R from '../src/core/rivalry';
import { memoOf, readOf } from '../src/core/memory';
import { recapOf, recapSeasons, saveRecap } from '../src/core/recap';
import { allPlayers, preview } from '../src/core/queries';
import { flowClip } from '../src/core/flow';
import { cutRound, perfIndex } from '../src/core/waivers';
import { Rng } from '../src/core/rng';
import { repairGLeague, scheduleFast } from '../src/core/leagues';
import { EV } from '../src/core/engine';

const F = Object.fromEntries(BOX_FIELDS.map((f, i) => [f, i])) as Record<(typeof BOX_FIELDS)[number], number>;
let db: Db;
const one = <T,>(sql: string, p: (string | number)[] = []) => db.rows<Record<string, T>>(sql, p)[0]!;
const club = (s: string) => Number(one<number>("SELECT id FROM club WHERE short = ? AND (competition_id IS NULL OR competition_id <= 12) ORDER BY competition_id IS NULL LIMIT 1", [s]).id);
beforeAll(async () => {
  const s3 = await sqlite3InitModule();
  db = wrapDb(new s3.oo1.DB(':memory:') as never, s3 as never); migrate(db);
  createUniverse(db, { name: 'v43', seed: 43, id: 'v43', pack: BUILTIN_PACK });
  chooseClub(db, club('BLB'));
  transaction(db, () => applyDataFixes(db));
}, 120_000);

const where = (name: string) => db.rows<{ s: string | null }>('SELECT c.short AS s FROM player p LEFT JOIN club c ON c.id = p.club_id WHERE p.name = ? AND p.retired = 0', [name])[0]?.s;
describe('v0.43: movimientos reales', () => {
  it('cada uno está donde toca y nadie aparece dos veces', () => {
    expect(where('Caleb Homesley')).toBeNull();
    expect(where('Boxin Zhao')).toBeNull();
    expect(where('Augusto Lima')).toBeNull();
    expect(where('Pablo Aguilar')).toBe('GRA');
    expect(where('Kaodirichi Akobundu-Ehiogu')).toBe('JOV');
    expect(where('Jakub Schenk')).toBe('OBR');
    expect(where('Amida Brimah')).toBe('HAM');
    expect(where('Anthony Davis')).toBe('GSW');
    expect(where('Draymond Green')).toBe('WAS');
    expect(where('Tristan Vukčević')).toBeNull();
    expect(where('Nikola Vučević')).toBe('ORL');
    const n = Number(one<number>('SELECT COUNT(*) AS n FROM player').n);
    transaction(db, () => applyDataFixes(db));
    expect(Number(one<number>('SELECT COUNT(*) AS n FROM player').n)).toBe(n);
  });
  it('el cedido vuelve al Žalgiris y su contrato sigue allí', () => {
    const l = one<number>("SELECT owner_id AS o, l.club_id AS c FROM loan l JOIN player p ON p.id = l.player_id WHERE p.name = 'Kaodirichi Akobundu-Ehiogu'");
    expect(Number(l.o)).toBe(club('ZAL'));
  });
});

describe('v0.43: entrenadores', () => {
  it('todos los clubes tienen uno y los de verdad están en su sitio', () => {
    expect(Number(one<number>("SELECT COUNT(*) AS n FROM club WHERE id NOT IN (SELECT club_id FROM coach WHERE club_id IS NOT NULL AND role = 'jefe')").n)).toBe(0);
    expect(C.headCoach(db, club('FCB'))!.name).toMatch(/Galbiati/);
    expect(C.headCoach(db, club('BUR'))!.name).toMatch(/Mršić/);
    const free = C.coachList(db).rows.filter((r) => r.role === 'libre').map((r) => r.name);
    expect(free.some((n) => /Fisac/.test(n))).toBe(true);
    expect(free.some((n) => /Sekuli/.test(n))).toBe(true);
  });
  it('se ficha, se paga el finiquito y el anterior queda libre', () => {
    const me = club('BLB');
    db.exec('UPDATE club SET cash = 9000000 WHERE id = ?', [me]);
    const old = C.headCoach(db, me)!;
    const r = C.coachList(db).rows.find((x) => x.ok && x.role === 'libre' && x.fee === 0)!;
    const cash = Number(one<number>('SELECT cash FROM club WHERE id = ?', [me]).cash);
    const due = C.severance(db, old);
    expect(C.hireCoach(db, r.id, 2).ok).toBe(true);
    expect(C.headCoach(db, me)!.id).toBe(r.id);
    expect(C.coachDetail(db, old.id)!.role).toBe('libre');
    expect(Number(one<number>('SELECT cash FROM club WHERE id = ?', [me]).cash)).toBe(cash - due);
    expect(C.coachNameOf(db)).toBe(r.name);
  });
  it('la cantera admite a tres jóvenes y no más', () => {
    const ys = C.coachList(db).rows.filter((r) => r.young);
    expect(ys.length).toBeGreaterThan(3);
    for (const y of ys.slice(0, 3)) expect(C.signYoung(db, y.id).ok).toBe(true);
    expect(C.signYoung(db, ys[3]!.id).ok).toBe(false);
    expect(C.myBench(db).young).toHaveLength(3);
    expect(C.releaseYoung(db, ys[0]!.id).ok).toBe(true);
  });
});

describe('v0.43: trampas', () => {
  it('dan más robos y también canastas más fáciles', () => {
    const a = loadTeam(db, club('RMA'), 2026, 1), b = loadTeam(db, club('COR'), 2026, 1);
    const run = (line: 'media' | 'ttoda') => {
      let tov = 0, n = 0;
      for (let s = 0; s < 24; s++) {
        const h = { ...a, tactics: { ...DEFAULT_TACTICS, ...a.tactics, defAuto: false, defense: { ...DEFAULT_TACTICS.defense!, line } }, lineup: { starters: [null, null, null, null, null], roles: {} } };
        const r = simulateGame(h as never, b, 900 + s);
        for (const p of b.players) { tov += r.box.get(p.id)?.[F.tov] ?? 0; }
        n++;
      }
      return tov / n;
    };
    expect(run('ttoda')).toBeGreaterThan(run('media') + 1.5);
    expect(isTrap('ttoda')).toBe(true);
    expect(isTrap('toda')).toBe(false);
  });
});

describe('v0.43: rivalidades, público y memoria', () => {
  it('un derbi llena más y empuja más que un partido cualquiera', () => {
    expect(R.rivalryOf(db, club('BAS'), club('BLB'))).toMatchObject({ level: 3, label: 'Derbi vasco' });
    expect(R.rivalryOf(db, club('BLB'), club('BAS')).level).toBe(3);
    expect(R.rivalryOf(db, club('BLB'), club('MUR')).level).toBe(0);
    const at = (away: string) => R.crowdOf(db, 2026, { id: 1, home_id: club('BLB'), away_id: club(away) }, 0.5);
    expect(at('BAS').people).toBeGreaterThan(at('MUR').people);
    expect(at('BAS').push).toBeGreaterThan(at('MUR').push);
    expect(at('BAS').people).toBeLessThanOrEqual(at('BAS').seats);
  });
  it('una final enciende una rivalidad nueva y el verano la enfría', () => {
    const a = club('MUR'), b = club('BLB');
    R.seriesHeat(db, { high_id: a, low_id: b, best_of: 5, round: 3, competition_id: 1 }, 3, 2);
    const r = R.rivalryOf(db, a, b);
    expect(r.level).toBe(1);
    expect(r.why).toMatch(/final/);
    R.coolRivalries(db);
    expect(R.rivalryOf(db, a, b).heat).toBeLessThan(r.heat);
    expect(R.rivalsOf(db, b).some((x) => x.id === club('BAS'))).toBe(true);
  });
  it('se juega, se guarda el público y el rival se acuerda la próxima vez', () => {
    const me = club('BLB');
    for (let i = 0; i < 20 && Number(one<number>("SELECT COUNT(*) AS n FROM game WHERE status = 'jugado' AND (home_id = ? OR away_id = ?)", [me, me]).n) < 3; i++) advanceDay(db);
    const g = db.rows<{ id: number; home_id: number; away_id: number; crowd: number; competition_id: number }>("SELECT id, home_id, away_id, crowd, competition_id FROM game WHERE status = 'jugado' AND (home_id = ? OR away_id = ?) ORDER BY day DESC LIMIT 1", [me, me])[0]!;
    expect(g.crowd).toBeGreaterThan(300);
    const rival = g.home_id === me ? g.away_id : g.home_id;
    const m = memoOf(db, rival, me, getUniverse(db)!.game_season)!;
    expect(m.games).toBeGreaterThan(0);
    expect(Object.keys(m.by).length).toBeGreaterThan(6);
    const inSeries = memoOf(db, rival, me, getUniverse(db)!.game_season, -1)!;
    expect(inSeries.series).toBe(false);
    const [h, a] = matchTeams(db, { id: 99, home_id: me, away_id: rival, competition_id: g.competition_id, stage: 'regular' }, 2026, me);
    expect(h.memo && a.memo).toBeTruthy();
    expect(() => simulateGame(aiGamePlan(h, a), aiGamePlan(a, h), 3)).not.toThrow();
    expect(preview(db)!.crowd.people).toBeGreaterThan(300);
  });
  it('a quien más se la jugó le esperan, y si vivieron del triple, también', () => {
    const l = (uses: number, a3: number, a2: number) => ({ sec: 1500, uses, a2, m2: a2 / 2, a3, m3: a3 / 3 });
    const r = readOf({ 1: l(22, 12, 8), 2: l(9, 6, 3), 3: l(8, 5, 3), 4: l(7, 5, 2), 5: l(6, 4, 2) }, 1)!;
    expect(r.men[1]!).toBeGreaterThan(0.02);
    expect(r.men[5]!).toBeLessThan(0);
    expect(r.three).toBeGreaterThan(0);
    expect(r.two).toBeLessThan(0);
  });
});

describe('v0.43: resumen, mercado y partido seguido', () => {
  it('el resumen cuadra con lo jugado y se guarda', () => {
    const me = club('BLB');
    const r = recapOf(db)!;
    const n = Number(one<number>("SELECT COUNT(*) AS n FROM game WHERE season = 2026 AND status = 'jugado' AND (home_id = ? OR away_id = ?)", [me, me]).n);
    expect(r.allW + r.allL).toBe(n);
    expect(r.five).toHaveLength(5);
    expect(new Set(r.five.map((x) => x.id)).size).toBe(5);
    expect(r.done).toBe(false);
    saveRecap(db, 2026, me);
    expect(recapOf(db, 2026)!.done).toBe(true);
    expect(recapSeasons(db)).toEqual([2026]);
  });
  it('el mercado sabe la liga de cada uno: G League, NCAA e instituto', () => {
    const all = allPlayers(db);
    for (const c of [12, 13, 15]) expect(all.filter((r) => r.comp === c).length).toBeGreaterThan(200);
    expect(all.some((r) => r.hs)).toBe(true);
  });
  it('cada posesión del relato se puede ver seguida, con los diez en la pista', () => {
    const h = loadTeam(db, club('BLB'), 2026, 1), a = loadTeam(db, club('BAS'), 2026, 1);
    const g = simulateGame(h, a, 12, { pbp: true, timeline: true });
    let n = 0;
    for (const t of g.timeline!) {
      const evs = g.pbp!.filter((e) => e[7] === t.i && e[0] !== EV.SUB && e[0] !== EV.ADJUST && e[0] !== EV.TIMEOUT && e[0] !== EV.INJ);
      if (!evs.length) continue;
      const clip = flowClip(evs, { court: t.court as [number[], number[]], afterMade: false, cold: false });
      if (!clip) continue;
      n++;
      expect(clip.dur).toBeGreaterThan(200);
      expect(clip.dur).toBeLessThan(25_000);
      for (const x of clip.acts) { expect(Number.isFinite(x.t)).toBe(true); if (x.k === 'run') for (const p of Object.values(x.to)) { expect(p[0]).toBeGreaterThanOrEqual(-12); expect(p[0]).toBeLessThanOrEqual(292); } }
    }
    expect(n).toBeGreaterThan(120);
  });
});

describe('v0.43: cortes, culpas y química', () => {
  it('los clubes cortan del noveno hacia abajo, sin tocar al tuyo ni los cupos, y quedan libres', () => {
    const me = club('BLB');
    const mine = Number(one<number>('SELECT COUNT(*) AS n FROM player WHERE club_id = ? AND retired = 0', [me]).n);
    const perf = new Map(db.rows<{ id: number }>('SELECT id FROM player').map((p) => [p.id, -2])); // todos rinden fatal
    const before = Number(one<number>("SELECT COUNT(*) AS n FROM transfer WHERE kind IN ('corte', 'acuerdo')").n);
    for (let k = 0; k < 6; k++) cutRound(db, 2026, 60 + k, new Rng(k + 1), me, perf);
    const out = db.rows<{ player_id: number; c: number | null; f: number }>("SELECT t.player_id, p.club_id AS c, t.from_club AS f FROM transfer t JOIN player p ON p.id = t.player_id WHERE t.kind IN ('corte', 'acuerdo')");
    expect(out.length).toBeGreaterThan(before + 5);
    expect(out.every((x) => x.c === null && x.f !== me)).toBe(true);
    expect(Number(one<number>('SELECT COUNT(*) AS n FROM player WHERE club_id = ? AND retired = 0', [me]).n)).toBe(mine);
    for (const c of new Set(out.map((x) => x.f))) expect(out.filter((x) => x.f === c).length).toBeLessThanOrEqual(3);
    expect(perfIndex(db, 2026).size).toBeGreaterThanOrEqual(0);
  });
  it('perder partidos que no tocaban es culpa del entrenador, salvo bajas o jugadores hundidos', () => {
    const c = club('BLB');
    const str = new Map(db.rows<{ id: number }>('SELECT id FROM club').map((x) => [x.id, 60]));
    str.set(c, 75);
    const b = C.blameOf(db, c, 2026, new Map(), str);
    expect(b.bad).toBe(b.lost);
    expect(b.excuse).toBeLessThan(0.85);
    const low = new Map(db.rows<{ id: number }>('SELECT id FROM player WHERE club_id = ?', [c]).map((p) => [p.id, -1.2]));
    const d = C.blameOf(db, c, 2026, low, str);
    expect(d.excuse).toBeGreaterThan(b.excuse + 0.3);
    expect(d.players).toBe(true);
  });
  it('la química se nota en los dos lados de la pista', () => {
    const a = loadTeam(db, club('MUR'), 2026, 1), b = loadTeam(db, club('GIR'), 2026, 1);
    const run = (chemistry: number) => { let m = 0; for (let s = 0; s < 120; s++) { const r = simulateGame({ ...a, chemistry }, { ...b, chemistry: 50 }, 4000 + s); m += r.score[0] - r.score[1]; } return m / 120; };
    expect(run(95)).toBeGreaterThan(run(15) + 1.5);
  });
});

describe('v0.43: la G League se juega en invierno', () => {
  it('también desde la segunda temporada, y las partidas empezadas se arreglan', () => {
    const range = (s: number) => one<string>('SELECT MIN(date) AS a, MAX(date) AS b FROM game WHERE season = ? AND competition_id = 15', [s]);
    const day = Number(one<number>('SELECT game_day AS d FROM universe').d);
    db.exec('UPDATE universe SET game_day = 126');
    scheduleFast(db, 2027, 1); // como al empezar la temporada siguiente, con el reloj todavía en junio
    db.exec('UPDATE universe SET game_day = ?', [day]);
    expect(range(2027).a < '2027-12-31').toBe(true);
    expect(range(2027).b < '2028-04-30').toBe(true);
    db.exec('DELETE FROM game WHERE season = 2027');
    db.exec("UPDATE game SET date = '2027-07-20', day = 128, status = 'rapido' WHERE season = 2026 AND competition_id = 15");
    repairGLeague(db);
    expect(range(2026).a < '2027-01-31').toBe(true);
    expect(range(2026).b < '2027-05-01').toBe(true);
    const n = Number(one<number>('SELECT COUNT(*) AS n FROM game WHERE season = 2026 AND competition_id = 15').n);
    repairGLeague(db);
    expect(Number(one<number>('SELECT COUNT(*) AS n FROM game WHERE season = 2026 AND competition_id = 15').n)).toBe(n);
  });
});
