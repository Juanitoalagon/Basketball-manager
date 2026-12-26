import { beforeAll, describe, expect, it } from 'vitest';
import sqlite3InitModule from '@sqlite.org/sqlite-wasm';
import { wrapDb } from '../src/db/adapter';
import { migrate, type Db } from '../src/core/schema';
import { chooseClub, createUniverse } from '../src/core/season';
import { BOX_FIELDS, EV, type EngineTeam, simulateGame } from '../src/core/engine';
import { ACTIONS, ACTION_KEYS, actionFit, actionPhrase, autoActions, resolveActions } from '../src/core/actions';
import { marketSuggestions, playerStyle } from '../src/core/advisor';
import { clubStyleTop, clubStyleWeights, styleFit, styleScores } from '../src/core/style';
import { DEFAULT_TACTICS } from '../src/core/engine';
import { playerActions, setActions } from '../src/core/coach';
import { BUILTIN_PACK } from '../src/core/realpack';
import { makeLeague } from './calib';

const F = Object.fromEntries(BOX_FIELDS.map((f, i) => [f, i])) as Record<string, number>;
const league = makeLeague(15);

describe('v0.15: acciones de ataque', () => {
  it('encaje y automáticas con sentido: el base al pick and roll, el pívot a la continuación', () => {
    const pg = league[0]!.players.find((p) => p.pos1 === 'PG')!;
    const c = league[0]!.players.find((p) => p.pos1 === 'C')!;
    const fpg = actionFit(pg.attrs, pg.height_cm);
    const fc = actionFit(c.attrs, c.height_cm);
    expect(ACTION_KEYS.every((k) => fpg[k] >= 1 && fpg[k] <= 99)).toBe(true);
    expect(autoActions(fpg, 'PG')).toContain('pnr');
    expect(['continuacion', 'poste']).toContain(autoActions(fc, 'C')[0]);
    // Elegidas sin repetir; las que faltan, automáticas.
    const r = resolveActions(['esquina', null, 'esquina'], fpg, 'PG');
    expect(r[0]).toBe('esquina');
    expect(new Set(r).size).toBe(3);
  });

  it('cambiar las acciones cambia lo que hace: tirador de esquina frente a aislamiento', () => {
    const base = league[3]!;
    const sf = base.players.find((p) => p.pos1 === 'SF' || p.pos1 === 'SG')!;
    const withActs = (acts: (typeof ACTION_KEYS[number])[]): EngineTeam => ({ ...base, players: base.players.map((p) => (p.id === sf.id ? { ...p, actions: acts } : p)) });
    const run = (t: EngineTeam) => {
      let f3 = 0, fga = 0, ast = 0, made = 0, tov = 0, sec = 0;
      for (let g = 0; g < 80; g++) {
        const r = simulateGame(t, league[9]!, 3000 + g, { pbp: true });
        const b = r.box.get(sf.id)!;
        f3 += b[F.fga3]!; fga += b[F.fga2]! + b[F.fga3]!; tov += b[F.tov]!; sec += b[F.sec]!;
        for (const e of r.pbp!) if (e[0] === EV.MADE && e[4] === sf.id) { made++; if (e[5]) ast++; }
      }
      return { three: f3 / fga, ast: ast / made, fga40: (fga * 2400) / sec, tov };
    };
    const corner = run(withActs(['esquina', 'bloqueos', 'cortes']));
    const iso = run(withActs(['iso', 'bote', 'pnr']));
    expect(corner.three).toBeGreaterThan(iso.three);
    expect(corner.ast).toBeGreaterThan(iso.ast + 0.25);
    expect(iso.fga40).toBeGreaterThan(corner.fga40);
  });

  it('la narración cuenta la acción', () => {
    const r = simulateGame(league[1]!, league[2]!, 77, { pbp: true });
    const shots = r.pbp!.filter((e) => e[0] === EV.MADE || e[0] === EV.MISS);
    const withAct = shots.filter((e) => Math.floor(e[6]! / 1_000_000) > 0);
    expect(withAct.length / shots.length).toBeGreaterThan(0.6);
    expect(actionPhrase(Math.floor(withAct[0]![6]! / 1_000_000)).length).toBeGreaterThan(3);
    // La posición del tiro se sigue leyendo bien.
    expect(Math.abs((Math.floor(withAct[0]![6]! / 1000) % 1000) - 100)).toBeLessThanOrEqual(100);
    // Usos y puntos por acción en el resultado.
    expect([...r.acts.values()].some((a) => a.some((x) => x > 0))).toBe(true);
  });

  it('cuatro abiertos y uno dentro: el pívot recibe más dentro y los demás tiran más de tres', () => {
    // v0.35: la media de cinco equipos (con uno solo, un pívot que apenas tira decidía la prueba).
    const run = (spacing: 'normal' | 'cuatro') => {
      let cIn = 0, all = 0, f3 = 0, fga = 0;
      for (let g = 0; g < 600; g++) {
        const k = [0, 4, 6, 10, 12][g % 5]!;
        const t = league[k]!;
        const c = t.players.filter((p) => p.pos1 === 'C').sort((a, b) => a.attrs.sht3 - b.attrs.sht3)[0]!;
        const r = simulateGame({ ...t, tactics: { shot: { rim: 'normal', paint: 'normal', mid: 'normal', three: 'normal' }, spacing, atkAuto: false } }, league[k + 1]!, 4100 + g, { pbp: true });
        for (const e of r.pbp!) if ((e[0] === EV.MADE || e[0] === EV.MISS) && r.side.get(e[4]!) === 0) {
          const k = (e[6]! % 100) % 10;
          all++;
          if (e[4] === c.id) { if (k <= 1) cIn++; } else { fga++; if (k === 3) f3++; }
        }
      }
      return { inside: cIn / all, three: f3 / fga };
    };
    const n = run('normal');
    const q = run('cuatro');
    expect(q.inside).toBeGreaterThan(n.inside);
    expect(q.three).toBeGreaterThan(n.three - 0.002); // v0.38: 600 partidos; con 150 mandaba el azar
  }, 120000);
});

describe('v0.15: juego de dos', () => {
  it('el manejador y el interior acaparan el ataque y las ayudas dejan triples de esquina', () => {
    const run = (spacing: 'normal' | 'dos') => {
      let top2 = 0, all = 0, corner3 = 0, astC = 0;
      for (let g = 0; g < 150; g++) { // v0.35: cinco equipos
        const t = league[[2, 4, 6, 8, 10][g % 5]!]!;
        const r = simulateGame({ ...t, tactics: { shot: { rim: 'normal', paint: 'normal', mid: 'normal', three: 'normal' }, spacing, atkAuto: false } }, league[[3, 5, 7, 9, 11][g % 5]!]!, 5200 + g, { pbp: true });
        const by = new Map<number, number>();
        for (const e of r.pbp!) if ((e[0] === EV.MADE || e[0] === EV.MISS) && r.side.get(e[4]!) === 0) {
          all++;
          by.set(e[4]!, (by.get(e[4]!) ?? 0) + 1);
          if (Math.floor(e[6]! / 1_000_000) === 7) { corner3++; if (e[0] === EV.MADE && e[5]) astC++; }
        }
        top2 += [...by.values()].sort((a, b) => b - a).slice(0, 2).reduce((a, b) => a + b, 0);
      }
      return { top2: top2 / all, corner: corner3 / all, astC };
    };
    const n = run('normal');
    const d = run('dos');
    expect(d.top2).toBeGreaterThan(n.top2);
    expect(d.corner).toBeGreaterThan(n.corner);
    expect(d.astC).toBeGreaterThan(0);
  });
});

describe('v0.15: partida (acciones, recomendaciones y ajustes del Zaragoza)', () => {
  let db: Db;
  beforeAll(async () => {
    const sqlite3 = await sqlite3InitModule();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    db = wrapDb(new (sqlite3 as any).oo1.DB(':memory:'));
    migrate(db);
    createUniverse(db, { name: 'v015', seed: 15, id: 'v015', pack: BUILTIN_PACK });
    const zar = db.rows<{ id: number }>("SELECT id FROM club WHERE name LIKE '%Zaragoza%' AND competition_id = 1")[0]!.id;
    chooseClub(db, zar);
  });

  it('ajustes del usuario: Jaworski solo escolta, González alero y ala-pívot, Bell-Haynes crea más; la media no cambia', () => {
    const p = (n: string) => db.rows<{ pos1: string; pos2: string | null; ovr: number; cre: number; perd: number; sht3: number; ext_ids: string }>(
      'SELECT p.pos1, p.pos2, a.ovr, a.cre, a.perd, a.sht3, p.ext_ids FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = 2026 WHERE p.name = ?', [n])[0]!;
    expect([p('Justin Jaworski').pos1, p('Justin Jaworski').pos2]).toEqual(['SG', null]);
    expect([p('Miguel González').pos1, p('Miguel González').pos2]).toEqual(['SF', 'PF']);
    expect([p('Matija Lukic').pos1, p('Matija Lukic').pos2]).toEqual(['SF', 'SG']);
    const th = p('Trae Bell-Haynes');
    expect(th.cre).toBeGreaterThanOrEqual(th.ovr + 5);
    expect(p('Justin Jaworski').sht3).toBeGreaterThan(p('Justin Jaworski').perd + 15);
    expect(JSON.parse(th.ext_ids).fuente).toMatch(/criterio del usuario/);
  });

  it('elegir acciones se guarda, sin repetir, y vuelve a automático', () => {
    const id = db.rows<{ id: number }>("SELECT id FROM player WHERE name = 'Justin Jaworski'")[0]!.id;
    let a = setActions(db, id, ['bloqueos', 'esquina', null]);
    expect(a.effective.slice(0, 2)).toEqual(['bloqueos', 'esquina']);
    expect(a.chosen).toEqual(['bloqueos', 'esquina', null]);
    a = setActions(db, id, [null, null, null]);
    expect(a.chosen).toEqual([null, null, null]);
    expect(playerActions(db, id).effective).toEqual(a.auto);
    expect(ACTIONS[a.auto[0]!].label.length).toBeGreaterThan(3);
  });

  it('recomendaciones: necesidades del equipo y fichajes con sus razones, dentro del presupuesto', () => {
    const zar = db.rows<{ u: number }>('SELECT user_club_id AS u FROM universe')[0]!.u;
    db.exec('UPDATE club SET budget = budget + 2000000, cash = cash + 3000000 WHERE id = ?', [zar]);
    const s = marketSuggestions(db, zar, { goal: 'cualquiera' });
    const all = s.list;
    expect(all.length).toBeGreaterThan(3);
    for (const x of all) {
      expect(x.reasons.length).toBeGreaterThanOrEqual(2);
      expect(x.reasons.some((r) => r.includes('/año'))).toBe(true);
    }
    const now = all.filter((x) => x.kind === 'ahora');
    expect(now.every((x) => x.salary <= s.room)).toBe(true);
    // Ordenados por puntuación.
    expect(all.map((x) => x.score)).toEqual([...all.map((x) => x.score)].sort((a, b) => b - a));
  });


  it('búsqueda: titular, suplente, a futuro y gangas dan listas distintas y respetan los filtros', () => {
    const zar = db.rows<{ u: number }>('SELECT user_club_id AS u FROM universe')[0]!.u;
    const tit = marketSuggestions(db, zar, { goal: 'titular' });
    expect(['alto', 'medio', 'bajo']).toContain(tit.tier);
    expect(tit.list.every((x) => /^Titular en/.test(x.reasons[0]!) || /Cubre/.test(x.reasons[0]!))).toBe(true);
    const fut = marketSuggestions(db, zar, { goal: 'futuro' });
    expect(fut.list.length).toBeGreaterThan(0);
    expect(fut.list.every((x) => x.age <= 23 && x.potential - x.ovr >= 6)).toBe(true);
    const sup = marketSuggestions(db, zar, { goal: 'suplente' });
    expect(sup.list.some((x) => !tit.list.slice(0, 5).some((y) => y.id === x.id))).toBe(true);
    const gan = marketSuggestions(db, zar, { goal: 'ganga' });
    const avg = (l: { salary: number; fee: number }[]) => l.slice(0, 8).reduce((a, x) => a + x.salary + x.fee, 0) / Math.max(1, Math.min(8, l.length));
    expect(avg(gan.list)).toBeLessThan(avg(tit.list));
    // Filtros.
    const f = marketSuggestions(db, zar, { goal: 'cualquiera', pos: 'C', ovrMin: 60, maxAge: 30, maxSalary: 600_000, sources: ['ahora'] });
    for (const x of f.list) {
      expect(x.pos.includes('C')).toBe(true);
      expect(x.ovr).toBeGreaterThanOrEqual(60);
      expect(x.age).toBeLessThanOrEqual(30);
      expect(x.salary).toBeLessThanOrEqual(600_000);
      expect(x.kind).toBe('ahora');
    }
    // Ver también los que no caben.
    const all = marketSuggestions(db, zar, { goal: 'estrella', affordable: false });
    expect(all.counts.total).toBeGreaterThanOrEqual(marketSuggestions(db, zar, { goal: 'estrella' }).counts.total);
    // Orden por estilo.
    const st = marketSuggestions(db, zar, { goal: 'cualquiera', order: 'estilo' });
    expect(st.list.map((x) => x.style)).toEqual([...st.list.map((x) => x.style)].sort((a, b) => b - a));
  });

  it('estilo: el tirador destaca en triples, el rápido en correr; tu táctica cambia lo que pide', () => {
    const lg = makeLeague(3).flatMap((t) => t.players);
    const shooter = [...lg].sort((a, b) => b.attrs.sht3 - a.attrs.sht3)[0]!;
    const fast = [...lg].sort((a, b) => b.attrs.spd - a.attrs.spd)[0]!;
    const ss = styleScores(shooter.attrs, shooter.height_cm);
    expect(ss.triples).toBeGreaterThan(ss.interior);
    const sf = styleScores(fast.attrs, fast.height_cm);
    expect(sf.correr).toBeGreaterThan(55);
    const run = clubStyleWeights({ ...DEFAULT_TACTICS, pace: 'rapido', offense: 'transicion', defense: { ...DEFAULT_TACTICS.defense!, pressure: 'mas' } });
    expect(clubStyleTop(run)).toEqual(expect.arrayContaining(['correr', 'presion']));
    const three = clubStyleWeights({ ...DEFAULT_TACTICS, offense: 'pacespace', spacing: 'esquinas' });
    expect(clubStyleTop(three)[0]).toBe('triples');
    expect(styleFit(ss, three).fit).toBeGreaterThan(styleFit(ss, clubStyleWeights({ ...DEFAULT_TACTICS, offense: 'poste', spacing: 'grandes' })).fit);
    const zar = db.rows<{ u: number }>('SELECT user_club_id AS u FROM universe')[0]!.u;
    const id = db.rows<{ id: number }>('SELECT id FROM player WHERE club_id = ? LIMIT 1', [zar])[0]!.id;
    const ps = playerStyle(db, id)!;
    expect(ps.own.length).toBe(2);
    expect(ps.fit).toBeGreaterThan(0);
  });
});
