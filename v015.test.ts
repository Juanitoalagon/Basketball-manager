import { beforeAll, describe, expect, it } from 'vitest';
import sqlite3InitModule from '@sqlite.org/sqlite-wasm';
import { wrapDb } from '../src/db/adapter';
import { migrate, type Db } from '../src/core/schema';
import { chooseClub, createUniverse } from '../src/core/season';
import { BOX_FIELDS, EV, type EngineTeam, simulateGame } from '../src/core/engine';
import { ACTIONS, ACTION_KEYS, actionFit, actionPhrase, autoActions, resolveActions } from '../src/core/actions';
import { marketSuggestions } from '../src/core/advisor';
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
    const t = league[4]!;
    const c = t.players.filter((p) => p.pos1 === 'C').sort((a, b) => a.attrs.sht3 - b.attrs.sht3)[0]!;
    const run = (spacing: 'normal' | 'cuatro') => {
      let cIn = 0, all = 0, f3 = 0, fga = 0;
      for (let g = 0; g < 80; g++) {
        const r = simulateGame({ ...t, tactics: { shot: { rim: 'normal', paint: 'normal', mid: 'normal', three: 'normal' }, spacing } }, league[8]!, 4100 + g, { pbp: true });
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
    expect(q.three).toBeGreaterThan(n.three);
  });
});

describe('v0.15: juego de dos', () => {
  it('el manejador y el interior acaparan el ataque y las ayudas dejan triples de esquina', () => {
    const t = league[6]!;
    const run = (spacing: 'normal' | 'dos') => {
      let top2 = 0, all = 0, corner3 = 0, astC = 0;
      for (let g = 0; g < 60; g++) {
        const r = simulateGame({ ...t, tactics: { shot: { rim: 'normal', paint: 'normal', mid: 'normal', three: 'normal' }, spacing } }, league[10]!, 5200 + g, { pbp: true });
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
    const s = marketSuggestions(db, zar);
    const all = [...s.now, ...s.loans, ...s.next];
    expect(all.length).toBeGreaterThan(3);
    for (const x of all) {
      expect(x.reasons.length).toBeGreaterThanOrEqual(2);
      expect(x.reasons.some((r) => r.startsWith('Coste'))).toBe(true);
    }
    expect(s.now.every((x) => x.salary <= s.room)).toBe(true);
    // Ordenados por puntuación.
    expect(s.now.map((x) => x.score)).toEqual([...s.now.map((x) => x.score)].sort((a, b) => b - a));
  });
});
