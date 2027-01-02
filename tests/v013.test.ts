import { beforeAll, describe, expect, it } from 'vitest';
import sqlite3InitModule from '@sqlite.org/sqlite-wasm';
import { wrapDb } from '../src/db/adapter';
import { migrate, type Db } from '../src/core/schema';
import { advanceDay, chooseClub, createUniverse, loadTeam, setLineup } from '../src/core/season';
import { BOX_FIELDS, type EngineTeam, type Role, simulateGame } from '../src/core/engine';
import { offseason, precontractView, signPrecontract } from '../src/core/market';
import { scoutRival } from '../src/core/scouting';
import { loansOf } from '../src/core/club';
import { makeLeague } from './calib';

const F = Object.fromEntries(BOX_FIELDS.map((f, i) => [f, i])) as Record<string, number>;
let db: Db;
const ME = 6;
beforeAll(async () => {
  const sqlite3 = await sqlite3InitModule();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  db = wrapDb(new (sqlite3 as any).oo1.DB(':memory:'));
  migrate(db);
  createUniverse(db, { name: 'v013', seed: 13, id: 'v013' });
  chooseClub(db, ME);
});

describe('v0.13: minutos', () => {
  it('reparto automático realista: el 5º titular y el sexto hombre se acercan, nadie de 30 contra 10', () => {
    const lg = makeLeague(9);
    const acc = new Array(12).fill(0);
    let n = 0;
    for (let g = 0; g < 80; g++) {
      const r = simulateGame(lg[g % 18]!, lg[(g * 5 + 2) % 18]!, 300 + g);
      for (const side of [0, 1]) {
        const m = [...r.box].filter(([id]) => r.side.get(id) === side).map(([, b]) => b[F.sec]! / 60).sort((a, b) => b - a);
        m.forEach((x, i) => { if (i < 12) acc[i] += x; });
        n++;
      }
    }
    const avg = acc.map((x) => x / n);
    expect(avg[0]).toBeLessThan(33);
    expect(avg[0]).toBeGreaterThan(26.5);
    expect(avg[5]).toBeGreaterThan(16); // el sexto hombre juega de verdad
    expect(avg[4]! - avg[5]!).toBeLessThan(6);
  });

  it('los papeles mandan: una estrella juega más y «no juega» casi nada', () => {
    const ids = db.rows<{ id: number }>('SELECT p.id FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = 2026 WHERE p.club_id = ? ORDER BY a.ovr DESC', [ME]).map((r) => r.id);
    const star = ids[5]!; // el sexto hombre pasa a estrella
    const out = ids[2]!; // un titular al que dejamos sin jugar
    const roles: Record<number, Role> = { [star]: 'estrella', [out]: 'fuera' };
    setLineup(db, ME, [null, null, null, null, null], roles);
    let ms = 0, mo = 0;
    for (let g = 0; g < 40; g++) {
      const r = simulateGame(loadTeam(db, ME, 2026, 1), loadTeam(db, 7, 2026, 1), 700 + g);
      ms += (r.box.get(star)?.[F.sec] ?? 0) / 60;
      mo += (r.box.get(out)?.[F.sec] ?? 0) / 60;
    }
    setLineup(db, ME, [null, null, null, null, null], {});
    let base = 0;
    for (let g = 0; g < 40; g++) base += (simulateGame(loadTeam(db, ME, 2026, 1), loadTeam(db, 7, 2026, 1), 700 + g).box.get(star)?.[F.sec] ?? 0) / 60;
    expect(ms / 40).toBeGreaterThan(23);
    expect(ms / 40).toBeGreaterThan(base / 40 + 3); // el fondo físico también manda
    expect(mo / 40).toBeLessThan(2);
    setLineup(db, ME, [null, null, null, null, null], {});
  });
});

describe('v0.13: partido', () => {
  it('«jugar para» da más tiros a ese jugador', () => {
    const lg = makeLeague(4);
    // v0.35: la media de seis jugadores de dos equipos (uno solo depende demasiado del sorteo).
    let a = 0, b = 0;
    for (const k of [0, 2]) for (const j of [5, 8, 11]) {
      const H = lg[k]!;
      const target = [...H.players].sort((x, y) => x.attrs.cre - y.attrs.cre)[j]!.id;
      const withFocus: EngineTeam = { ...H, tactics: { shot: { rim: 'normal', paint: 'normal', mid: 'normal', three: 'normal' }, focus: target, atkAuto: false } };
      let sa = 0, sb = 0, ta = 0, tb = 0;
      for (let g = 0; g < 20; g++) {
        const x = simulateGame(H, lg[k + 1]!, 50 + g).box.get(target)!;
        const y = simulateGame(withFocus, lg[k + 1]!, 50 + g).box.get(target)!;
        ta += x[F.fga2]! + x[F.fga3]!; sa += x[F.sec]!;
        tb += y[F.fga2]! + y[F.fga3]!; sb += y[F.sec]!;
      }
      a += ta / sa; b += tb / sb;
    }
    expect(b).toBeGreaterThan(a * 1.12);
  });

  it('tiradores en las esquinas: más triples', () => {
    const lg = makeLeague(4);
    const base: EngineTeam = { ...lg[2]!, tactics: { shot: { rim: 'normal', paint: 'normal', mid: 'normal', three: 'normal' }, spacing: 'normal', atkAuto: false } };
    const esq: EngineTeam = { ...base, tactics: { shot: { rim: 'normal', paint: 'normal', mid: 'normal', three: 'normal' }, spacing: 'esquinas', atkAuto: false } };
    let t0 = 0, t1 = 0;
    // v0.36: 200 partidos (con 40, el azar pesaba más que el efecto).
    for (let g = 0; g < 200; g++) {
      const sum3 = (r: ReturnType<typeof simulateGame>) => [...r.box].filter(([id]) => r.side.get(id) === 0).reduce((s, [, x]) => s + x[F.fga3]!, 0);
      t0 += sum3(simulateGame(base, lg[3]!, 90 + g));
      t1 += sum3(simulateGame(esq, lg[3]!, 90 + g));
    }
    // v0.31: +2 % (con la recalibración de tapones y robos de la 0.27 sale un +3 %).
    if (process.env.SHOW) console.log('ESQ', t0, t1);
    expect(t1).toBeGreaterThan(t0 * 1.02);
  });

  it('el ayudante propone también consejos de ataque', () => {
    const g = db.rows<{ id: number }>("SELECT id FROM game WHERE status = 'pendiente' AND (home_id = ? OR away_id = ?) ORDER BY day LIMIT 1", [ME, ME])[0]!;
    const r = scoutRival(db, g.id)!;
    expect(r.advice.length).toBeGreaterThan(0);
    expect(r.advice.every((a) => a.text.length > 10)).toBe(true);
  });
});

describe('v0.13: mercado', () => {
  it('precontrato: el jugador llega en la temporada siguiente, sin traspaso', () => {
    db.exec('UPDATE club SET budget = budget * 2 WHERE id = ?', [ME]);
    const v = precontractView(db, ME);
    expect(v.targets.length).toBeGreaterThan(5);
    // Uno asequible: el de menos media de la lista con un sueldo holgado.
    const t = [...v.targets].sort((a, b) => a.ovr - b.ovr)[0]!;
    let r = signPrecontract(db, ME, t.id, Math.round(t.ask * 1.6), 2);
    if (!r.ok && r.counter) r = signPrecontract(db, ME, t.id, r.counter, 2);
    expect(r.message).toMatch(/Acuerdo cerrado/);
    expect(precontractView(db, ME).mine.some((m) => m.id === t.id)).toBe(true);
    const events: string[] = [];
    offseason(db, 2026, 2027, ME, events);
    const p = db.rows<{ club_id: number }>('SELECT club_id FROM player WHERE id = ?', [t.id])[0]!;
    expect(p.club_id).toBe(ME);
    const c = db.rows<{ until: number }>('SELECT until FROM contract WHERE player_id = ?', [t.id])[0]!;
    expect(c.until).toBe(2028);
    expect(db.rows('SELECT 1 FROM precontract').length).toBe(0);
  });

  it('cedidos: se ve cuánto juegan', () => {
    for (let k = 0; k < 2; k++) advanceDay(db);
    expect(Array.isArray(loansOf(db, ME))).toBe(true);
  });
});
