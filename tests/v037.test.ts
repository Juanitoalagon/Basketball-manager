import { beforeAll, describe, expect, it } from 'vitest';
import sqlite3InitModule from '@sqlite.org/sqlite-wasm';
import { wrapDb } from '../src/db/adapter';
import { migrate, setSetting, transaction, type Db } from '../src/core/schema';
import { chooseClub, createUniverse, getUniverse } from '../src/core/season';
import { BUILTIN_PACK, applyDataFixes } from '../src/core/realpack';
import { BOX_FIELDS, DEFAULT_TACTICS, EV, type EngineTeam, type Tactics, simulateGame } from '../src/core/engine';
import { ATTR_KEYS, POSITIONS, type Attrs, type Pos, overall } from '../src/core/attributes';
import { META, ST, lookOfEvent, rawSteps, stepsOf, stepsText } from '../src/core/plays';
import { framesOf } from '../src/core/playframes';
import { SPOT, SPOT_XY, helpNear, placeFive } from '../src/core/spots';
import { attackAdvice, type AttackInput, type LiveLine } from '../src/core/liveadvice';
import { newsRows, newsView } from '../src/core/newsview';
import { bondOf } from '../src/core/bond';
import { agreeBuyout, buyoutInfo, preInfo, releaseCost, signFreeAgent, signPrecontract } from '../src/core/market';
import { requiredSalary } from '../src/core/transfers';
import { handleRequest } from '../src/core/promises';
import { keepRatingsV037 } from '../src/core/fixes037';
import { pending } from '../src/core/pending';
import { setPositions } from '../src/core/coach';
import { inbox } from '../src/core/queries';
import * as MJ from '../src/core/myplayer';
import * as MM from '../src/core/mymatch';
import { type CMan, asPlay, endFrames, enter, firstOpts, helpers, secondOpts, setupCourt } from '../src/core/mycourt';
import { Rng } from '../src/core/rng';
import { makeLeague } from './calib';

const L = makeLeague(37);
const F = Object.fromEntries(BOX_FIELDS.map((f, i) => [f, i])) as Record<(typeof BOX_FIELDS)[number], number>;
const manual = (t: EngineTeam, x: Partial<Tactics> = {}): EngineTeam => ({ ...t, lineup: { starters: [null, null, null, null, null], roles: {} }, tactics: { ...DEFAULT_TACTICS, assistant: false, ...x } });

describe('jugadas: decide el que está cerca', () => {
  const games = Array.from({ length: 14 }, (_, i) => simulateGame(L[i]!, L[i + 1]!, 370 + i, { pbp: true }));
  const three = new Map(L.flatMap((t) => t.players.map((p) => [p.id, p.attrs.sht3] as const)));
  const ev = games.flatMap((g) => g.pbp!.filter((e) => e[0] === EV.MADE || e[0] === EV.MISS || e[0] === EV.TOV));
  it('cada uno tiene su sitio: el del balón arriba, los tiradores abiertos y el que no tira junto al aro', () => {
    const five = [{ three: 80, big: false }, { three: 74, big: false }, { three: 66, big: false }, { three: 60, big: true }, { three: 20, big: true }];
    const s = placeFive(five, 0, 3, 'pnr', 'auto', 1);
    expect(s[0]).toBe(SPOT.TOP);
    expect(s[3]).toBe(SPOT.EL);
    expect(s[4]).toBe(SPOT.LD);
    expect([SPOT.RC, SPOT.LC]).toContain(s[1]);
    expect(new Set(s).size).toBe(5);
    expect(placeFive(five, 0, null, 'penetrar', 'cinco', -1).some((x) => x === SPOT.LD || x === SPOT.RD)).toBe(false);
    expect(helpNear(SPOT.TOP, 1, SPOT.LD)).toBeGreaterThan(helpNear(SPOT.TOP, 1, SPOT.RC)); // de la esquina de ese lado no se ayuda
  });
  it('se ayuda más dejando a quien tira mal, y a los buenos tiradores no se les deja', () => {
    const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
    const all = ev.flatMap((e) => stepsOf(e));
    const left = all.filter(([c]) => c === ST.HELP).map(([, , b]) => three.get(b)!);
    const kept = all.filter(([c]) => c === ST.STAY).map(([, , b]) => three.get(b)!);
    expect(left.length).toBeGreaterThan(400);
    expect(kept.length).toBeGreaterThan(80);
    expect(avg(kept) - avg(left)).toBeGreaterThan(5);
  });
  it('hay jugadas encadenadas: el que recibe entra otra vez y vuelve a sacarla', () => {
    const chains = ev.filter((e) => { const s = stepsOf(e).map((x) => x[0]); const k = s.indexOf(ST.CLOSE); return k > 0 && s.slice(k).includes(ST.HELP); });
    expect(chains.length).toBeGreaterThan(5);
    expect(ev.some((e) => stepsOf(e).filter(([c]) => c === ST.KICK).length >= 2)).toBe(true);
    expect(stepsText(chains[0]!, (id) => `J${id}`)).toContain('llega tarde');
  });
  it('el tiro lleva lo que se calcula que mete, y acierta de media', () => {
    const shots = ev.filter((e) => e[0] !== EV.TOV && lookOfEvent(e) !== null);
    expect(shots.length / ev.filter((e) => e[0] !== EV.TOV).length).toBeGreaterThan(0.85);
    const said = shots.reduce((a, e) => a + lookOfEvent(e)!, 0) / shots.length;
    const real = (100 * shots.filter((e) => e[0] === EV.MADE).length) / shots.length;
    expect(Math.abs(said - real)).toBeLessThan(7); // los tapones y las faltas van aparte
  });
  it('la vista de la pista sale entera: cinco contra cinco, dentro del campo y con el balón en alguien', () => {
    let n = 0;
    for (const e of ev) {
      const p = framesOf(e, (id) => `J${id}`);
      if (!p) { expect(rawSteps(e).some(([c]) => c === META.SET)).toBe(false); continue; }
      n++;
      expect(new Set([...p.att, ...p.def]).size).toBe(10);
      expect(p.frames.length).toBeGreaterThan(1);
      for (const f of p.frames) {
        for (const id of [...p.att, ...p.def]) { const [x, y] = f.pos[id]!; expect(Math.abs(x)).toBeLessThan(80); expect(y).toBeGreaterThan(-16); expect(y).toBeLessThan(112); }
        if (typeof f.ball === 'number') expect(f.pos[f.ball]).toBeTruthy();
        expect(f.say).not.toMatch(/undefined|NaN/);
        if (f.mark?.kind === '?') expect(p.def).toContain(f.mark.id);
      }
      expect(p.frames[p.frames.length - 1]!.end).toBeTruthy();
    }
    expect(n / ev.length).toBeGreaterThan(0.8);
    expect(SPOT_XY.length).toBe(10);
  });
});

describe('rebote en ataque', () => {
  const run = (boards: 'normal' | 'cargar' | 'volver', up: number) => {
    let orb = 0, n = 0;
    for (let i = 0; i < 200; i++) {
      const h = L[i % 8]!;
      const strong: EngineTeam = { ...h, players: h.players.map((p) => ({ ...p, attrs: { ...p.attrs, oreb: Math.min(97, p.attrs.oreb + up) } })) };
      const r = simulateGame(manual(strong, { boards }), L[8 + (i % 8)]!, 900 + i);
      for (const [id, b] of r.box) if (r.side.get(id) === 0) orb += b[F.orb]!;
      n++;
    }
    return orb / n;
  };
  it('cargar da más rebotes en ataque y volver, menos', () => {
    const a = run('normal', 0), b = run('cargar', 0), c = run('volver', 0);
    expect(b).toBeGreaterThan(a + 0.4);
    expect(c).toBeLessThan(a);
    expect(run('cargar', 25) - run('normal', 25)).toBeGreaterThan(0.8); // y más si rebotean bien
  }, 120000);
  it('se puede cambiar en directo y se ve lo que se hace', () => {
    const r = simulateGame(manual(L[0]!, { boards: 'normal' }), L[1]!, 5, { timeline: true, interventions: [{ at: 40, side: 0, kind: 'boards', boards: 'cargar' }] });
    expect(r.timeline!.filter((t) => t.i < 40).every((t) => t.boards![0].now === 0)).toBe(true);
    expect(r.timeline!.filter((t) => t.i > 41).every((t) => t.boards![0].now === 1)).toBe(true);
  });
});

describe('consejos de ataque en directo', () => {
  const line = (x: Partial<LiveLine> = {}): LiveLine => ({ pts: 0, m2: 0, a2: 0, m3: 0, a3: 0, ftm: 0, fta: 0, orb: 0, drb: 0, tov: 0, sec: 600, ...x });
  const base = (x: Partial<AttackInput> = {}): AttackInput => ({ mine: { vs: [], how: [{ key: 'uno', n: 20, pts: 20 }] }, me: line(), them: line(), court: [], foes: [], period: 2, tac: DEFAULT_TACTICS, ...x });
  const foe = (id: number, y: object = {}) => ({ id, name: `R${id}`, fouls: 0, energy: 0.9, perd: 60, ...y });
  it('sin muestra no dice nada', () => { expect(attackAdvice(base({ mine: { vs: [], how: [{ key: 'uno', n: 4, pts: 9 }] } }))).toEqual([]); });
  it('ir a por el que está sufriendo, a por el cargado de faltas y dejar lo que no da', () => {
    const t = attackAdvice(base({ mine: { vs: [{ id: 7, n: 6, pts: 11 }], how: [{ key: 'uno', n: 20, pts: 20 }] }, foes: [foe(7), foe(8, { fouls: 3 })] }));
    expect(t.map((x) => x.key)).toEqual(expect.arrayContaining(['at7', 'fo8']));
    expect(t[0]!.advice).toEqual({ kind: 'attack', target: 7 });
    const no = attackAdvice(base({ mine: { vs: [{ id: 7, n: 7, pts: 3 }], how: [{ key: 'uno', n: 20, pts: 20 }] }, foes: [foe(7)], tac: { ...DEFAULT_TACTICS, attack: 7 } }));
    expect(no[0]!.key).toBe('no7');
  });
  it('el tiro que entra, el rebote y el sistema que no funciona', () => {
    const t = attackAdvice(base({ me: line({ m3: 2, a3: 12, m2: 13, a2: 20, orb: 5 }), them: line({ drb: 9 }), tac: { ...DEFAULT_TACTICS, boards: 'normal' }, board: { edge: 7, now: 0 }, system: { label: 'Motion', n: 15, pts: 9 } }));
    expect(t.map((x) => x.key)).toEqual(expect.arrayContaining(['in', 'reb', 'sys']));
    expect(attackAdvice(base({ board: { edge: 7, now: 1 } })).some((x) => x.key === 'reb')).toBe(false); // ya lo decide el ayudante
    expect(attackAdvice(base({ me: line({ m3: 6, a3: 11, m2: 6, a2: 15 }) })).some((x) => x.key === 'out')).toBe(true);
  });
});

describe('bandeja en corto', () => {
  it('cada mensaje con su categoría y al grano', () => {
    expect(newsView('club', '🏋 Lo que más ha mejorado entrenando: Hugo Ferreira +5 (tapón +2, robo +1); Jordan Walsh +3 (salto +1; media +1).')).toMatchObject({ cat: 'entrenamiento', text: 'Mejoran: Hugo Ferreira +5 · Jordan Walsh +3 (media +1)' });
    expect(newsView('club', '🌍 Parón de selecciones: Stefan Joksimovic (Eslovenia) 11,5 pts en 2 partidos; Hugo Ferreira (Portugal) 11,8 pts en 4 partidos.')).toMatchObject({ cat: 'seleccion', text: 'Parón de selecciones: Stefan Joksimovic 11,5 pts · Hugo Ferreira 11,8 pts' });
    expect(newsView('club', 'Parón de selecciones (ventana FIBA): Hugo Ferreira se va con su selección.').cat).toBe('seleccion');
    expect(newsView('club', 'La grada no perdona la salida de Adama Bal, su ídolo. Afición −10.')).toMatchObject({ cat: 'aficion', text: 'Enfado por la salida de Adama Bal, su ídolo (−10)' });
    expect(newsView('fichaje', 'Zaragoza ficha a Pepe Pérez (agente libre) hasta 2033: 26.010.000 € por temporada.').text).toBe('Fichas a Pepe Pérez hasta 2033: 26,01 M€/año');
    expect(newsView('club', 'Algo que no se conoce.')).toEqual({ cat: 'club', text: 'Algo que no se conoce', full: null });
  });
  it('lo del mismo día va junto, y se puede marcar todo a la vez', () => {
    const r = (id: number, day: number, text: string) => ({ id, season: 2026, day, kind: 'forma', text, read: 0, action: null, player_id: id });
    const v = newsRows([r(3, 9, '📉 A B baja a 82 de media: está rindiendo por debajo de lo esperado (-1 esta temporada).'), r(2, 9, '📈 C D sube a 70 de media por lo bien que está jugando (+1 esta temporada).'), r(1, 5, '📈 E F sube a 71 de media por lo bien que está jugando (+1 esta temporada).')]);
    expect(v.map((x) => x.text)).toEqual(['A B ▼ 82 · C D ▲ 70', 'E F ▲ 71']);
    expect(v[0]!.ids).toEqual([3, 2]);
  });
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let s3: any;
let db: Db;
let me = 0;
const attrsOf = (id: number) => { const r = db.rows<Record<string, number>>('SELECT * FROM player_attributes WHERE player_id = ? AND season = 2026', [id])[0]!; return Object.fromEntries(ATTR_KEYS.map((k) => [k, Number(r[k])])) as Attrs; };
describe('con una partida', () => {
  beforeAll(async () => {
    s3 = await sqlite3InitModule();
    db = wrapDb(new s3.oo1.DB(':memory:'), s3);
    migrate(db);
    createUniverse(db, { name: 'v037', seed: 37, id: 'v037', pack: BUILTIN_PACK });
    transaction(db, () => applyDataFixes(db));
    me = db.rows<{ id: number }>("SELECT id FROM club WHERE short = 'ZAR' AND country = 'ES'")[0]!.id;
    chooseClub(db, me);
  }, 300000);
  const mine = () => db.rows<{ id: number; name: string; ovr: number }>('SELECT p.id, p.name, a.ovr FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = 2026 WHERE p.club_id = ? AND p.retired = 0 ORDER BY a.ovr DESC', [me]);

  it('las medias por puesto son fijas: no cambian al ponerle otro puesto', () => {
    const p = mine()[2]!;
    const h = Number(db.rows<{ h: number }>('SELECT height_cm AS h FROM player WHERE id = ?', [p.id])[0]!.h);
    const table = () => POSITIONS.map((s) => overall(attrsOf(p.id), s, h));
    const before = table();
    for (const s of ['PG', 'C', 'PF'] as Pos[]) {
      setPositions(db, p.id, s, null);
      expect(table()).toEqual(before);
      expect(db.rows<{ o: number }>('SELECT ovr AS o FROM player_attributes WHERE player_id = ? AND season = 2026', [p.id])[0]!.o).toBe(before[POSITIONS.indexOf(s)]);
    }
  });
  it('Ben Simmons vale parecido de base que de ala-pívot, y un pívot no sale de base', () => {
    const at = (name: string) => { const r = db.rows<{ id: number; h: number }>('SELECT id, height_cm AS h FROM player WHERE name = ?', [name])[0]!; const a = attrsOf(r.id); return Object.fromEntries(POSITIONS.map((s) => [s, overall(a, s, r.h)])) as Record<Pos, number>; };
    const b = at('Ben Simmons');
    expect(Math.abs(b.PG - b.PF)).toBeLessThanOrEqual(8);
    const t = at('Edy Tavares');
    expect(t.C - t.PG).toBeGreaterThan(20);
  });
  it('la media de cada uno coincide con su fórmula, y en una partida anterior se ajusta sin cambiarla', () => {
    const rows = db.rows<Record<string, number | string>>('SELECT p.id AS pid, p.pos1, p.height_cm, a.* FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = 2026 WHERE p.retired = 0 AND p.club_id IS NOT NULL');
    const off = rows.filter((r) => overall(r as unknown as Attrs, r.pos1 as Pos, Number(r.height_cm)) !== Number(r.ovr));
    expect(off.length / rows.length).toBeLessThan(0.01);
    const p = rows.find((r) => Number(r.ovr) === 70)!;
    db.exec('UPDATE player_attributes SET ovr = 72 WHERE player_id = ? AND season = 2026', [Number(p.pid)]);
    setSetting(db, 'datafix.v037ovr', '');
    keepRatingsV037(db);
    expect(overall(attrsOf(Number(p.pid)), p.pos1 as Pos, Number(p.height_cm))).toBe(72);
  });
  it('Porziņģis sale libre y Rioux, a la universidad, con su fuente', () => {
    const r = db.rows<{ name: string; club: string | null; comp: number | null; h: number; by: number; inj: number; ovr: number; ext: string }>("SELECT p.name, c.name AS club, c.competition_id AS comp, p.height_cm AS h, p.birth_year AS by, p.injury_games AS inj, a.ovr, p.ext_ids AS ext FROM player p LEFT JOIN club c ON c.id = p.club_id JOIN player_attributes a ON a.player_id = p.id AND a.season = 2026 WHERE p.name IN ('Kristaps Porziņģis', 'Olivier Rioux') ORDER BY p.name");
    expect(r.length).toBe(2);
    expect(r[0]).toMatchObject({ name: 'Kristaps Porziņģis', club: null, h: 218, by: 1995, inj: 0 });
    expect(r[0]!.ovr).toBeGreaterThanOrEqual(76);
    expect(r[0]!.ext).toContain('decisión del usuario');
    expect(r[1]).toMatchObject({ name: 'Olivier Rioux', club: 'Florida', comp: 13, h: 236, by: 2006 });
    expect(r[1]!.ext).toContain('UC Irvine');
  });

  it('cambiar de equipo o quedar libre borra el enfado', () => {
    const free = db.rows<{ id: number }>("SELECT p.id FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = 2026 WHERE p.club_id IS NULL AND p.retired = 0 AND p.youth = 0 AND a.ovr BETWEEN 50 AND 58 AND p.nationality = 'ES' ORDER BY p.id LIMIT 1")[0] ?? db.rows<{ id: number }>('SELECT p.id FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = 2026 WHERE p.club_id IS NULL AND p.retired = 0 AND p.youth = 0 AND a.ovr BETWEEN 45 AND 58 ORDER BY p.id LIMIT 1')[0]!;
    db.exec('UPDATE player SET wants_out = 1, listed = 1, unhappy = 9, morale = 20 WHERE id = ?', [free.id]);
    db.exec('UPDATE club SET cash = 50000000, budget = budget + 5000000 WHERE id = ?', [me]);
    const last = mine().at(-1)!.id; // hueco
    db.exec('UPDATE player SET club_id = NULL WHERE id = ?', [last]);
    const st = (id: number) => db.rows<{ w: number; l: number; u: number; m: number }>('SELECT wants_out AS w, listed AS l, unhappy AS u, morale AS m FROM player WHERE id = ?', [id])[0]!;
    const r = signFreeAgent(db, me, free.id, 900_000, 2);
    expect(r.ok, r.message).toBe(true);
    expect(st(free.id)).toMatchObject({ w: 0, l: 0, u: 0 });
    expect(st(free.id).m).toBeGreaterThanOrEqual(65);
    const x = mine()[5]!.id;
    db.exec('UPDATE player SET wants_out = 1, morale = 10 WHERE id = ?', [x]);
    db.exec('UPDATE player SET club_id = NULL WHERE id = ?', [x]);
    expect(st(x)).toMatchObject({ w: 0 });
    db.exec('UPDATE player SET club_id = ? WHERE id = ?', [me, x]);
  });

  it('pactar la salida sale más barato si quiere irse o está en venta; quien está a gusto no perdona', () => {
    const p = mine().find((r) => releaseCost(db, r.id) > 100_000)!;
    db.exec('UPDATE player SET wants_out = 0, listed = 0, morale = 70 WHERE id = ?', [p.id]);
    const full = releaseCost(db, p.id);
    expect(buyoutInfo(db, p.id)).toMatchObject({ full, ask: full, why: null });
    expect(agreeBuyout(db, p.id, full - 5_000).ok).toBe(false);
    handleRequest(db, p.id, 'vender');
    const listed = buyoutInfo(db, p.id).ask;
    expect(listed).toBeLessThan(full * 0.8);
    db.exec('UPDATE player SET wants_out = 1 WHERE id = ?', [p.id]);
    const angry = buyoutInfo(db, p.id).ask;
    expect(angry).toBeLessThan(listed);
    const near = agreeBuyout(db, p.id, Math.round(angry * 0.9));
    expect(near.ok).toBe(false);
    expect(near.counter!).toBeLessThan(angry);
    const cash = () => db.rows<{ c: number }>('SELECT cash AS c FROM club WHERE id = ?', [me])[0]!.c;
    const before = cash();
    const ok = agreeBuyout(db, p.id, near.counter!);
    expect(ok.ok, ok.message).toBe(true);
    expect(before - cash()).toBe(near.counter);
    expect(db.rows<{ c: number | null; w: number }>('SELECT club_id AS c, wants_out AS w FROM player WHERE id = ?', [p.id])[0]).toEqual({ c: null, w: 0 });
  });

  it('un cedido a gusto que acaba contrato pide menos por quedarse y se le puede fichar ya', () => {
    const p = db.rows<{ id: number; club: number }>("SELECT p.id, p.club_id AS club FROM player p JOIN club c ON c.id = p.club_id JOIN player_attributes a ON a.player_id = p.id AND a.season = 2026 JOIN contract k ON k.player_id = p.id WHERE c.competition_id = 1 AND p.club_id <> ? AND a.ovr BETWEEN 62 AND 67 AND p.nationality = 'ES' AND p.retired = 0 ORDER BY p.id LIMIT 1", [me])[0]!;
    db.exec('UPDATE contract SET until = 2026 WHERE player_id = ?', [p.id]);
    const cold = requiredSalary(db, p.id, me, 2, null);
    db.exec('INSERT INTO loan (player_id, owner_id, club_id, season, share, day, option_fee) VALUES (?,?,?,2026,1,0,NULL)', [p.id, p.club, me]);
    db.exec("INSERT INTO transfer (season, day, player_id, from_club, to_club, fee, kind) VALUES (2026,0,?,?,?,0,'cesion')", [p.id, p.club, me]);
    db.exec('UPDATE player SET club_id = ? WHERE id = ?', [me, p.id]);
    expect(bondOf(db, p.id, me, 2026)).toBeNull(); // aún no ha jugado
    db.exec("INSERT INTO player_season_stats (player_id, season, competition_id, stage, club_id, source, gp, sec) VALUES (?,2026,1,'regular',?,'sim',12,?)", [p.id, me, 12 * 26 * 60]);
    db.exec('UPDATE player SET morale = 80 WHERE id = ?', [p.id]);
    const b = bondOf(db, p.id, me, 2026)!;
    expect(b.h).toBeGreaterThan(0.9);
    const warm = requiredSalary(db, p.id, me, 2, null);
    expect(warm).toBeLessThan(cold * 0.86);
    expect(pending(db, me).some((x) => x.key === `ln${p.id}`)).toBe(true);
    const pre = preInfo(db, p.id)!;
    expect(pre.ok).toBe(true);
    expect(pre.label).toContain('a gusto');
    db.exec('UPDATE club SET budget = budget + 20000000 WHERE id = ?', [me]);
    const r = signPrecontract(db, me, p.id, Math.round((pre.ask * 1.02) / 5_000) * 5_000, pre.years);
    expect(r.ok, r.message).toBe(true);
    expect(getUniverse(db)!.game_season).toBe(2026);
    expect(inbox(db, me).rows.some((x) => /la temporada que viene/.test(x.text))).toBe(true);
  });
});

describe('«Mi jugador»: entrar y decidir según quién hay alrededor', () => {
  const man = (id: number, pos: string, x: Partial<CMan> = {}): CMan => ({ id, name: `N${id}`, num: String(id), pos, h: 200, three: 60, rim: 62, help: 62, prot: 60, ant: 60, ...x });
  const setup = (seed: number, from: 'arriba' | 'esquina' = 'arriba') => setupCourt(new Rng(seed), from, false, man(1, 'PG'), [man(2, 'SG', { three: 88 }), man(3, 'SF', { three: 66 }), man(4, 'PF', { three: 40 }), man(5, 'C', { three: 12, rim: 80 })], man(11, 'PG'), [man(12, 'SG'), man(13, 'SF', { help: 80 }), man(14, 'PF'), man(15, 'C', { prot: 85, help: 75 })]);
  const go = () => 0.5;
  it('no ayuda quien defiende al gran tirador, y si ayudan hay uno solo y se ve quién', () => {
    let toShooter = 0, toBig = 0, helped = 0;
    for (let s = 1; s <= 300; s++) {
      const c = setup(s);
      const first = firstOpts(c, go, 65, false);
      expect(first.map((o) => o.key)).toEqual(['izq', 'der', 'tripleb', 'parar']);
      const text = enter(c, new Rng(s * 7), s % 2 ? 1 : -1, 0.6);
      expect(text).toContain(c.def[c.helper]!.name);
      if (c.helps) { helped++; if (c.att[c.helper]!.three >= 80) toShooter++; if (c.att[c.helper]!.three < 45) toBig++; }
      const opts = secondOpts(c, go, 65, false);
      expect(opts.length).toBe(4);
      expect(opts[1]!.to).toBe(c.helper);
      expect(opts[1]!.p * opts[1]!.pts > 0).toBe(true);
      for (const f of [...c.frames, ...endFrames(c, opts[1]!, 'made'), ...endFrames(c, opts[0]!, 'miss')]) for (const id of [1, 2, 3, 4, 5, 11, 12, 13, 14, 15]) expect(Number.isFinite(f.pos[id]![0] + f.pos[id]![1])).toBe(true);
      expect(asPlay(c.frames).att.length).toBe(5);
    }
    expect(helped).toBeGreaterThan(90);
    expect(toBig).toBeGreaterThan(toShooter * 3);
  });
  it('cada lado es distinto: quién está cerca y tu mano buena', () => {
    let differ = 0;
    for (let s = 1; s <= 100; s++) {
      const c = setup(s);
      const [l, r] = firstOpts(c, (_a, b) => 1 / (1 + Math.exp(-b)), 65, false);
      if (l!.hint.replace('. Tu mano buena', '') !== r!.hint.replace('. Tu mano buena', '')) differ++;
      expect(r!.p).toBeGreaterThan(l!.p); // diestro
      expect(r!.hint).toContain('Tu mano buena');
    }
    expect(differ).toBeGreaterThan(75);
  });
  it('con la ayuda encima acabar cuesta más, y el que se queda solo la mete mejor que tapado', () => {
    const c = setup(4);
    enter(c, new Rng(1), 1, 1);
    c.helper = helpers(c, 1)[0]!.k;
    const real = (_a: string, b: number) => 1 / (1 + Math.exp(-b));
    c.helps = true; const h = secondOpts(c, real, 65, false);
    c.helps = false; const n = secondOpts(c, real, 65, false);
    expect(h[0]!.p).toBeLessThan(n[0]!.p);
    expect(h[1]!.p).toBeGreaterThan(n[1]!.p + 8);
  });
  it('en un partido de verdad: dos pasos, y todo cuadra con las estadísticas', async () => {
    const d = wrapDb(new s3.oo1.DB(':memory:'), s3);
    migrate(d);
    createUniverse(d, { name: 'mj37', seed: 370, id: 'mj37', pack: BUILTIN_PACK });
    transaction(d, () => applyDataFixes(d));
    MJ.createMyPlayer(d, { name: 'Prueba Pista', nationality: 'ES', age: 17, hand: 'R', pos: 'PG', pos2: 'SG', height: 193, wingspan: 199, build: 'generador', points: {}, talent: 'genio' } as unknown as Parameters<typeof MJ.createMyPlayer>[1]);
    const pid = MJ.getMy(d)!.pid;
    const a = MJ.myRow(d, pid).attrs;
    MJ.writeMine(d, MJ.getMy(d)!, Object.fromEntries(ATTR_KEYS.map((k) => [k, Math.min(90, a[k] + 25)])) as Attrs);
    MJ.startAt(d, MJ.startChoices(d, 'acb')[0]!);
    let steps = 0, played = 0, passes = 0;
    for (let i = 0; i < 500 && (played < 5 || steps < 3); i++) {
      const st = MJ.getMy(d)!;
      if (st.story) MJ.clearStory(d);
      if (st.event) { MJ.decide(d, 0); continue; }
      if (st.offers.some((o) => o.now)) { MJ.rejectNow(d); continue; }
      if (getUniverse(d)!.phase === 'fin') break;
      if (MM.matchDay(d)?.state !== 'partido') continue;
      let v = MM.matchView(d)!;
      while (v.moment) {
        const c = v.moment.court;
        const pick = c && c.stage === 1 ? 1 : 0; // dentro, siempre al que toca
        const r = MM.play(d, pick);
        if (c && c.stage === 0 && v.moment.opts[0]!.act === 'entrar') {
          expect(r.step).toBe(true);
          steps++;
          const w = MM.matchView(d)!;
          expect(w.i).toBe(v.i);
          expect(w.moment!.court!.stage).toBe(1);
          expect(w.moment!.opts.every((o) => o.p > 0 && o.p < 100)).toBe(true);
        } else if (c) { expect(r.frames!.length).toBeGreaterThan(0); if (c.stage === 1) passes++; }
        v = MM.matchView(d)!;
      }
      const f = MM.finish(d).report;
      if (!MJ.getMy(d)!.junior.length) {
        const g = d.rows<{ id: number; h: number; a: number; hi: number }>("SELECT g.id, g.home_pts AS h, g.away_pts AS a, g.home_id AS hi FROM game g JOIN game_player_box b ON b.game_id = g.id WHERE b.player_id = ? AND g.status = 'jugado' ORDER BY g.day DESC, g.id DESC LIMIT 1", [pid])[0]!;
        expect([g.h, g.a]).toEqual(f.home ? [f.own, f.opp] : [f.opp, f.own]);
        for (const x of d.rows<{ c: number; p: number }>('SELECT club_id AS c, SUM(pts) AS p FROM game_player_box WHERE game_id = ? GROUP BY club_id', [g.id])) expect(x.p).toBe(x.c === g.hi ? g.h : g.a);
      }
      played++;
    }
    expect(steps).toBeGreaterThanOrEqual(3);
    expect(passes).toBeGreaterThanOrEqual(3);
  }, 300000);
});
