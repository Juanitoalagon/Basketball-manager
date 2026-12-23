import { beforeAll, describe, expect, it } from 'vitest';
import sqlite3InitModule from '@sqlite.org/sqlite-wasm';
import { wrapDb } from '../src/db/adapter';
import { migrate, type Db } from '../src/core/schema';
import { chooseClub, createUniverse, getUniverse } from '../src/core/season';
import { BUILTIN_PACK, dualNationality } from '../src/core/realpack';
import { cupoOf } from '../src/core/names';
import { trainingBonus } from '../src/core/world';
import { ATTRS, type Attrs } from '../src/core/attributes';
import { Rng } from '../src/core/rng';
import { seasonCalendar } from '../src/core/calendar';
import { signSponsors, sponsorState } from '../src/core/sponsors';
import { seasonIncome } from '../src/core/finance';
import { tieSalaryF } from '../src/core/legends';
import { PLAYS } from '../src/core/engine';
import { STYLE_ATTRS } from '../src/core/style';

let db: Db;
let zar = 0;
beforeAll(async () => {
  const sqlite3 = await sqlite3InitModule();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  db = wrapDb(new (sqlite3 as any).oo1.DB(':memory:'));
  migrate(db);
  createUniverse(db, { name: 'v017', seed: 17, id: 'v017', pack: BUILTIN_PACK });
  zar = db.rows<{ id: number }>("SELECT id FROM club WHERE name LIKE '%Zaragoza%' AND competition_id = 1")[0]!.id;
  chooseClub(db, zar);
}, 400_000);

describe('v0.17', () => {
  it('FIBA Europa cuenta como comunitario (Serbia, Turquía…), Rusia no', () => {
    expect(cupoOf('RS')).not.toBe('EXT');
    expect(cupoOf('TR')).not.toBe('EXT');
    expect(cupoOf('ME')).not.toBe('EXT');
    expect(cupoOf('RU')).toBe('EXT');
  });
  it('segundo pasaporte europeo documentado', () => {
    expect(dualNationality('Codi Miller-McIntyre', 'US')).toBe('US+COM');
    expect(dualNationality('Jugador Inventado', 'US')).toBeNull();
  });
  it('entrenar un estilo sube sobre todo sus atributos y un poco el resto', () => {
    const a = Object.fromEntries(ATTRS.map((x) => [x.key, 50])) as Attrs;
    const sum = { main: 0, rest: 0 };
    for (let i = 0; i < 200; i++) {
      const b = trainingBonus(a, 21, { focus: 'st_triples', intensity: 'normal' }, 3, new Rng(i));
      for (const x of ATTRS) if (x.group !== 'men') (STYLE_ATTRS.triples.includes(x.key) ? (sum.main += b[x.key] - 50) : (sum.rest += b[x.key] - 50));
    }
    const nMain = STYLE_ATTRS.triples.length;
    const nRest = ATTRS.filter((x) => x.group !== 'men').length - nMain;
    expect(sum.main / nMain).toBeGreaterThan(3 * (sum.rest / nRest));
    expect(sum.rest).toBeGreaterThan(0);
  });
  it('formato europeo real: 20 en la EuroLeague a 38 jornadas, 32 en EuroCup y Champions, sin choques de fechas', () => {
    const n = (c: number) => db.rows<{ n: number }>('SELECT COUNT(*) AS n FROM comp_group WHERE competition_id = ?', [c])[0]!.n;
    expect(n(4)).toBe(20);
    expect(n(5)).toBe(32);
    expect(n(6)).toBe(32);
    expect(db.rows<{ r: number }>("SELECT MAX(round) AS r FROM game WHERE competition_id = 4 AND stage = 'grupos'")[0]!.r).toBe(38);
    const clash = db.rows<{ n: number }>(`SELECT COUNT(*) AS n FROM (SELECT day, c, COUNT(*) k FROM (SELECT day, home_id AS c FROM game WHERE competition_id <= 6 UNION ALL SELECT day, away_id FROM game WHERE competition_id <= 6) GROUP BY day, c HAVING k > 1)`)[0]!.n;
    expect(clash).toBe(0);
    const cal = seasonCalendar(getUniverse(db)!.game_season);
    expect(cal.v3![4]!.ko[2]!.length).toBe(5);
    expect(cal.v3![4]!.ko[4]![0]!).toBeLessThan(cal.playoffs[0]!);
  });
  it('patrocinadores: ofertas, firma y cobro según lo firmado', () => {
    const s = getUniverse(db)!.game_season;
    const st = sponsorState(db, zar, s);
    expect(st.offers.filter((o) => o.slot === 'principal').length).toBe(3);
    expect(st.offers.filter((o) => o.slot === 'secundario').length).toBe(4);
    expect(signSponsors(db, zar, s, ['s0']).ok).toBe(false);
    const r = signSponsors(db, zar, s, ['p0', 's0', 's1']);
    expect(r.ok).toBe(true);
    expect(signSponsors(db, zar, s, ['p1']).ok).toBe(false);
    const c = db.rows<{ budget: number; budget_extra: number }>('SELECT budget, budget_extra FROM club WHERE id = ?', [zar])[0]!;
    const base = c.budget - c.budget_extra;
    const picked = st.offers.filter((o) => ['p0', 's0', 's1'].includes(o.id));
    const inc = seasonIncome(db, zar, s, base);
    expect(inc.sponsor).toBe(Math.round((base * picked.reduce((a, o) => a + o.fixed + o.perWin * inc.winPct, 0)) / 1000) * 1000);
  });
  it('vínculos: la leyenda pide menos sueldo que el exjugador', () => {
    expect(tieSalaryF({ club_id: 1, club: 'x', kind: 'leyenda', text: '' })).toBeLessThan(tieSalaryF({ club_id: 1, club: 'x', kind: 'exjugador', text: '' }));
    expect(tieSalaryF(null)).toBe(1);
  });
  it('jugada Spanish pick and roll disponible', () => {
    expect(PLAYS.spanish.label).toContain('Spanish');
  });
});
