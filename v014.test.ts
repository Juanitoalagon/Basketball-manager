import { beforeAll, describe, expect, it } from 'vitest';
import sqlite3InitModule from '@sqlite.org/sqlite-wasm';
import { wrapDb } from '../src/db/adapter';
import { migrate, type Db } from '../src/core/schema';
import { chooseClub, createUniverse, loadTeam } from '../src/core/season';
import { BOX_FIELDS, simulateGame } from '../src/core/engine';
import { type RotPlayer, nextForm, pirOf, planRotation, rotPlayerOf } from '../src/core/rotation';
import { talkToPlayer } from '../src/core/promises';
import { offseason, precontractView, signPrecontract } from '../src/core/market';
import { outlookOf } from '../src/core/outlook';
import { NBA, NCAA, collegeExit } from '../src/core/leagues';
import { Rng } from '../src/core/rng';
import { FREE_AGENTS, FREE_ROW_SOURCES } from '../src/data/world2026';
import { makeLeague } from './calib';

const F = Object.fromEntries(BOX_FIELDS.map((f, i) => [f, i])) as Record<string, number>;
let db: Db;
const ME = 6;
beforeAll(async () => {
  const sqlite3 = await sqlite3InitModule();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  db = wrapDb(new (sqlite3 as any).oo1.DB(':memory:'));
  migrate(db);
  createUniverse(db, { name: 'v014', seed: 14, id: 'v014' });
  chooseClub(db, ME);
});

const P = (id: number, q: number, pos: number, extra: Partial<RotPlayer> = {}): RotPlayer => ({
  id,
  atPos: [0, 1, 2, 3, 4].map((k) => q - 6 * Math.abs(k - pos)),
  nat: [0, 1, 2, 3, 4].map((k) => (k === pos ? 0 : Math.abs(k - pos) === 1 ? 1 : 12 * Math.abs(k - pos))),
  sta: 65,
  ...extra,
});

describe('v0.14: plan de minutos', () => {
  it('reparte por valor: el mejor juega más, el duodécimo casi nada y la suma es 200', () => {
    const team = [P(1, 75, 0), P(2, 68, 1), P(3, 70, 2), P(4, 66, 3), P(5, 69, 4), P(6, 64, 0), P(7, 63, 1), P(8, 62, 2), P(9, 61, 3), P(10, 62, 4), P(11, 55, 2), P(12, 54, 4)];
    const plan = planRotation(team);
    const m = (id: number) => plan.get(id)!.min;
    expect([...plan.values()].reduce((a, b) => a + b.min, 0)).toBeCloseTo(200, 0);
    expect(m(1)).toBeGreaterThan(m(2));
    expect(m(1)).toBeGreaterThan(28);
    expect(m(12)).toBeLessThan(3);
    // Cada puesto suma 40.
    for (let k = 0; k < 5; k++) expect([...plan.values()].reduce((a, b) => a + b.byPos[k]!, 0)).toBeCloseTo(40, 0);
  });

  it('la forma y el impacto mueven minutos; el cansancio los quita', () => {
    const base = [P(1, 70, 0), P(2, 70, 0), P(3, 70, 1), P(4, 70, 2), P(5, 70, 3), P(6, 70, 4), P(7, 65, 1), P(8, 65, 2), P(9, 65, 3), P(10, 65, 4)];
    const even = planRotation(base);
    const hot = planRotation(base.map((p) => (p.id === 1 ? { ...p, form: 6 } : p.id === 2 ? { ...p, form: -6 } : p)));
    expect(hot.get(1)!.min - hot.get(2)!.min).toBeGreaterThan(5);
    expect(Math.abs(even.get(1)!.min - even.get(2)!.min)).toBeLessThan(2);
    const tired = planRotation(base.map((p) => (p.id === 1 ? { ...p, fatigue: 0.6 } : p)));
    expect(tired.get(1)!.min).toBeLessThan(even.get(1)!.min - 2);
    const imp = planRotation(base.map((p) => (p.id === 1 ? { ...p, impact: 10 } : p)));
    expect(imp.get(1)!.min).toBeGreaterThan(even.get(1)!.min + 1.5);
  });

  it('tres buenos pívots no juegan los tres 30 minutos: cada puesto necesita sus 40', () => {
    const team = [P(1, 64, 0), P(2, 64, 1), P(3, 64, 2), P(4, 64, 3), P(5, 74, 4), P(6, 73, 4), P(7, 72, 4), P(8, 60, 0), P(9, 60, 1), P(10, 60, 2)];
    const plan = planRotation(team);
    const cs = [5, 6, 7].map((id) => plan.get(id)!.min);
    expect(cs.reduce((a, b) => a + b, 0)).toBeLessThan(80);
  });

  it('los papeles elegidos fijan sus minutos', () => {
    const team = [P(1, 75, 0), P(2, 68, 1), P(3, 70, 2), P(4, 66, 3), P(5, 69, 4), P(6, 60, 0, { role: 'estrella' }), P(7, 63, 1), P(8, 62, 2), P(9, 61, 3), P(10, 62, 4), P(11, 70, 2, { role: 'fuera' })];
    const plan = planRotation(team);
    expect(plan.get(6)!.min).toBeCloseTo(32, 0);
    expect(plan.get(11)!.min).toBe(0);
  });

  it('en el motor, un equipo con una estrella clara juega más corto que uno igualado', () => {
    const lg = makeLeague(21);
    const sim = (t: (typeof lg)[number]) => {
      let top = 0;
      for (let g = 0; g < 16; g++) {
        const r = simulateGame(t, lg[17]!, 400 + g);
        top += Math.max(...[...r.box].filter(([id]) => r.side.get(id) === 0).map(([, b]) => b[F.sec]! / 60));
      }
      return top / 16;
    };
    const even = { ...lg[0]!, players: lg[0]!.players.slice(0, 12).map((p) => ({ ...p })) };
    const star = { ...even, players: even.players.map((p, i) => (i === 0 ? { ...p, attrs: Object.fromEntries(Object.entries(p.attrs).map(([k, v]) => [k, Math.min(99, v + 14)])) as typeof p.attrs } : p)) };
    expect(sim(star)).toBeGreaterThan(sim(even) + 1);
  });
});

describe('v0.14: forma', () => {
  it('sube con un buen partido, baja con uno malo y vuelve a 0 sin jugar', () => {
    expect(nextForm(0, 25, 25, 65)).toBeGreaterThan(1);
    expect(nextForm(0, -2, 25, 65)).toBeLessThan(-1);
    expect(Math.abs(nextForm(4, 0, 0, 65))).toBeLessThan(4);
    const b = new Array(BOX_FIELDS.length).fill(0);
    b[F.pts] = 10; b[F.fga2] = 6; b[F.fgm2] = 4; b[F.ftm] = 2; b[F.fta] = 2; b[F.drb] = 3;
    expect(pirOf(b)).toBe(10 + 3 - 2);
  });

  it('se guarda tras cada partido y llega al motor', () => {
    const t = loadTeam(db, ME, 2026, 1);
    expect(t.players.every((p) => typeof p.form === 'number')).toBe(true);
    const id = t.players[0]!.id;
    db.exec('UPDATE player SET form = 6 WHERE id = ?', [id]);
    const t2 = loadTeam(db, ME, 2026, 1);
    expect(t2.players.find((p) => p.id === id)!.form).toBe(6);
    const pl = planRotation(t2.players.map((p) => rotPlayerOf(p)));
    expect(pl.get(id)!.parts.form).toBeCloseTo(3.6, 1);
    db.exec('UPDATE player SET form = 0 WHERE id = ?', [id]);
  });
});

describe('v0.14: charlas', () => {
  it('explicarle su papel cuando está bajo de forma: lo acepta casi siempre y deja de quejarse', () => {
    const ids = db.rows<{ id: number }>('SELECT p.id FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = 2026 WHERE p.club_id = ? ORDER BY a.ovr DESC', [ME]).map((r) => r.id);
    let accepted = 0;
    for (const id of ids.slice(2, 8)) {
      db.exec('UPDATE player SET form = -6, last_talk = NULL WHERE id = ?', [id]);
      const r = talkToPlayer(db, id, 'papel');
      if (r.ok) {
        accepted++;
        const p = db.rows<{ accept_left: number; accept_min: number | null }>('SELECT accept_left, accept_min FROM player WHERE id = ?', [id])[0]!;
        expect(p.accept_left).toBe(10);
        expect(p.accept_min).not.toBeNull();
      }
      db.exec('UPDATE player SET form = 0 WHERE id = ?', [id]);
    }
    expect(accepted).toBeGreaterThanOrEqual(4);
    // Una charla cada 6 días.
    expect(talkToPlayer(db, ids[2]!, 'confianza').message).toMatch(/hace poco/);
  });

  it('exigirle más a quien está rindiendo bien le sienta mal', () => {
    const id = db.rows<{ id: number }>('SELECT id FROM player WHERE club_id = ? ORDER BY id DESC LIMIT 1', [ME])[0]!.id;
    db.exec('UPDATE player SET form = 3, morale = 70, last_talk = NULL WHERE id = ?', [id]);
    const r = talkToPlayer(db, id, 'exigir');
    expect(r.ok).toBe(false);
    expect(db.rows<{ morale: number }>('SELECT morale FROM player WHERE id = ?', [id])[0]!.morale).toBe(66);
  });
});

describe('v0.14: precontratos NBA y NCAA', () => {
  it('NBA: el que su equipo renovaría no escucha; el que no tiene sitio, sí', () => {
    const nba = db.rows<{ id: number; club_id: number }>(
      `SELECT p.id, p.club_id FROM player p JOIN club c ON c.id = p.club_id AND c.competition_id = ${NBA} JOIN player_attributes a ON a.player_id = p.id AND a.season = 2026 ORDER BY p.club_id, a.ovr DESC`,
    );
    const club = nba[0]!.club_id;
    const roster = nba.filter((x) => x.club_id === club);
    const star = roster[0]!.id;
    const last = roster[roster.length - 1]!.id;
    db.exec('UPDATE contract SET until = 2026 WHERE player_id IN (?, ?)', [star, last]);
    db.exec('UPDATE player SET birth_year = 2000 WHERE id = ?', [star]);
    expect(outlookOf(db, star, ME, 2026).ok).toBe(false);
    const o = outlookOf(db, last, ME, 2026);
    expect(o.ok).toBe(true);
    expect(o.factor).toBeLessThan(1.6);
    const v = precontractView(db, ME);
    expect(v.nba.some((t) => t.id === last && t.outlook.ok)).toBe(true);
    expect(v.nba.some((t) => t.id === star && !t.outlook.ok)).toBe(true);
  });

  it('NCAA: en pretemporada deja la universidad y se incorpora ya', () => {
    db.exec('UPDATE club SET budget = budget * 3 WHERE id = ?', [ME]);
    const v = precontractView(db, ME);
    expect(v.ncaaNow).toBe(true);
    expect(v.ncaa.length).toBeGreaterThan(10);
    const t = v.ncaa.filter((x) => x.outlook.ok && x.ovr < 60).sort((a, b) => a.ovr - b.ovr)[0]!;
    let r = signPrecontract(db, ME, t.id, Math.round(t.ask * 1.6), 2);
    if (!r.ok && r.counter) r = signPrecontract(db, ME, t.id, r.counter, 2);
    expect(r.message).toMatch(/se incorpora ya/);
    expect(db.rows<{ club_id: number }>('SELECT club_id FROM player WHERE id = ?', [t.id])[0]!.club_id).toBe(ME);
  });

  it('NCAA durante la temporada: precontrato condicionado al draft; si no sale en la primera ronda, llega', () => {
    db.exec('UPDATE universe SET game_day = 5');
    const v = precontractView(db, ME);
    expect(v.ncaaNow).toBe(false);
    // Un universitario joven (le queda universidad) y sin opciones de primera ronda.
    const t = v.ncaa.filter((x) => x.outlook.ok && x.ovr < 58).sort((a, b) => a.age - b.age)[0]!;
    expect(t.outlook.label).toMatch(/NCAA|último/);
    let r = signPrecontract(db, ME, t.id, Math.round(t.ask * 1.8), 2);
    if (!r.ok && r.counter) r = signPrecontract(db, ME, t.id, r.counter, 2);
    expect(r.message).toMatch(/Acuerdo cerrado/);
    expect(db.rows<{ cond: string }>('SELECT cond FROM precontract WHERE player_id = ?', [t.id])[0]!.cond).toBe('draft');
    // Verano: atributos de la temporada nueva, salida de la universidad (draft) y llegada.
    db.exec('CREATE TEMP TABLE pa AS SELECT * FROM player_attributes WHERE season = 2026');
    db.exec('UPDATE pa SET season = 2027');
    db.exec('INSERT OR IGNORE INTO player_attributes SELECT * FROM pa');
    const events: string[] = [];
    collegeExit(db, 2026, 2027, new Rng(5), events);
    expect(db.rows<{ c: number | null }>('SELECT club_id AS c FROM player WHERE id = ?', [t.id])[0]!.c).toBeNull();
    offseason(db, 2026, 2027, ME, events);
    expect(db.rows<{ c: number | null }>('SELECT club_id AS c FROM player WHERE id = ?', [t.id])[0]!.c).toBe(ME);
    // Los que no firmaron y les queda universidad siguen en la NCAA.
    expect(db.rows<{ n: number }>(`SELECT COUNT(*) AS n FROM player p JOIN club c ON c.id = p.club_id WHERE c.competition_id = ${NCAA}`)[0]!.n).toBeGreaterThan(50);
  });
});

describe('v0.14: datos reales', () => {
  it('los gemelos Díaz Graham, libres en el juego y con su fuente (juegan en la G League)', () => {
    for (const n of ['Jorge Díaz Graham', 'Guillermo Díaz Graham']) {
      expect(FREE_AGENTS.some((r) => r[1] === n && r[4] === 'ES')).toBe(true);
      expect(FREE_ROW_SOURCES[n]).toMatch(/G League/);
    }
  });
});
