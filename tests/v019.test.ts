import { beforeAll, describe, expect, it } from 'vitest';
import sqlite3InitModule from '@sqlite.org/sqlite-wasm';
import { wrapDb } from '../src/db/adapter';
import { migrate, type Db } from '../src/core/schema';
import { advanceDay, chooseClub, createUniverse, getUniverse, retireChance } from '../src/core/season';
import { BUILTIN_PACK } from '../src/core/realpack';
import { ATTR_KEYS, overall, type Attrs } from '../src/core/attributes';
import { applyAdvice, revertAdviceOnce } from '../src/core/scouting';
import { tactics } from '../src/core/queries';
import { cupoAllowsOut, cupoCounts } from '../src/core/world';
import { seasonCalendar } from '../src/core/calendar';
import { trainOneWeek, autoIntensity } from '../src/core/training';
import { fibaWindow, passportInfo, requestPassport } from '../src/core/passports';
import { longevityFor } from '../src/core/longevity';

let db: Db;
let zar = 0;
const one = (sql: string, p: unknown[] = []) => Number(Object.values(db.rows<Record<string, unknown>>(sql, p)[0] ?? {})[0] ?? 0);
beforeAll(async () => {
  const sqlite3 = await sqlite3InitModule();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  db = wrapDb(new (sqlite3 as any).oo1.DB(':memory:'));
  migrate(db);
  createUniverse(db, { name: 'v019', seed: 19, id: 'v019', pack: BUILTIN_PACK });
  zar = db.rows<{ id: number }>("SELECT id FROM club WHERE name LIKE '%Zaragoza%' AND competition_id = 1")[0]!.id;
  chooseClub(db, zar);
}, 400_000);

describe('v0.19', () => {
  it('un alero de 2,02 no tiene media de base, ni un pívot de 2,20 de alero', () => {
    const r = db.rows<Record<string, number | string>>("SELECT p.height_cm, a.* FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = 2026 WHERE p.name = 'Edy Tavares'")[0]!;
    const a = Object.fromEntries(ATTR_KEYS.map((k) => [k, Number(r[k])])) as Attrs;
    expect(overall(a, 'C', Number(r.height_cm)) - overall(a, 'SF', Number(r.height_cm), false)).toBeGreaterThan(12);
    expect(overall(a, 'PG', Number(r.height_cm), false)).toBeLessThan(overall(a, 'SF', Number(r.height_cm), false));
  });
  it('lo aplicado desde el informe del ayudante vale solo para un partido', () => {
    const before = tactics(db, zar).defense?.focus ?? null;
    const want = before === 'pintura' ? 'perimetro' : 'pintura';
    applyAdvice(db, zar, { kind: 'focus', focus: want });
    expect(tactics(db, zar).defense?.focus).toBe(want);
    revertAdviceOnce(db, zar);
    expect(tactics(db, zar).defense?.focus ?? null).toBe(before);
  });
  it('un club de la IA puede vender nacionales (y luego ficha otro); tú sigues con el mínimo', () => {
    const ai = db.rows<{ id: number }>("SELECT id FROM club WHERE competition_id = 1 AND id <> ? LIMIT 1", [zar])[0]!.id;
    expect(cupoAllowsOut(db, ai, 'ES')).toBeNull();
    db.exec("UPDATE player SET nationality = 'US' WHERE club_id = ? AND nationality = 'ES' AND id NOT IN (SELECT id FROM player WHERE club_id = ? AND nationality = 'ES' LIMIT 4)", [zar, zar]);
    if (cupoCounts(db, zar).NAC <= 4) expect(cupoAllowsOut(db, zar, 'ES')).not.toBeNull();
  });
  it('calendario: dos parones de selecciones y sin choques', () => {
    const cal = seasonCalendar(2026);
    expect(cal.fiba?.length).toBe(2);
    const clash = one(`SELECT COUNT(*) FROM (SELECT day, c, COUNT(*) k FROM (SELECT day, home_id AS c FROM game WHERE competition_id <= 6 UNION ALL SELECT day, away_id FROM game WHERE competition_id <= 6) GROUP BY day, c HAVING k > 1)`);
    expect(clash).toBe(0);
    expect(one('SELECT COUNT(*) FROM game WHERE day IN (' + cal.fiba!.join(',') + ') AND competition_id <= 6')).toBe(0);
  });
  it('entrenamiento semanal: mejora a los jóvenes; en automático, duro quien no juega', () => {
    expect(autoIntensity('normal', 5, 0)).toBe('duro');
    expect(autoIntensity('normal', 32, 0)).toBe('suave');
    expect(autoIntensity('normal', 20, 0.6)).toBe('suave');
    const sum = () => one("SELECT SUM(a.ovr) FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = 2026 WHERE p.birth_year >= 2004 AND p.club_id IS NOT NULL");
    const s0 = sum();
    for (let w = 0; w < 6; w++) trainOneWeek(db, 2026, 1, 100 + w);
    expect(sum()).toBeGreaterThan(s0);
  });
  it('longevidad: quien ha aguantado sigue; se retira más tarde', () => {
    expect(longevityFor(1, 39, 66)).toBe(8);
    expect(retireChance(38, 70, 0)).toBe(0.5);
    expect(retireChance(38, 70, 6)).toBe(0);
    expect(one("SELECT longevity FROM player WHERE name = 'Marcelinho Huertas'")).toBeGreaterThanOrEqual(5);
  });
  it('pasaportes: un extracomunitario bueno puede pedirlo y se resuelve en la ventana FIBA', () => {
    const p = db.rows<{ id: number }>("SELECT p.id FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = 2026 WHERE p.club_id = ? AND p.nationality NOT LIKE '%+%' AND p.nationality IN ('US','CA','AU','NG','SN','AR','BR','DO','PR','VE','MX') AND 2026 - p.birth_year BETWEEN 22 AND 32 ORDER BY a.ovr DESC LIMIT 1", [zar])[0];
    if (!p) return;
    db.exec('UPDATE player_attributes SET ovr = 75 WHERE player_id = ? AND season = 2026', [p.id]);
    db.exec('UPDATE club SET cash = cash + 1000000 WHERE id = ?', [zar]);
    const info = passportInfo(db, p.id)!;
    const opt = info.options.find((o) => !o.why && o.code !== 'ES')!;
    expect(opt).toBeTruthy();
    expect(requestPassport(db, zar, p.id, opt.code).ok).toBe(true);
    expect(requestPassport(db, zar, p.id, opt.code).ok).toBe(false);
    let got = false;
    for (let k = 0; k < 8 && !got; k++) {
      fibaWindow(db, 2026, `t${k}`, 1000 + k, zar);
      got = db.rows<{ n: string }>('SELECT nationality AS n FROM player WHERE id = ?', [p.id])[0]!.n.endsWith('+COM');
      // Si esa selección ya nacionalizó a otro (las selecciones también ofrecen), se pide a otra.
      const nxt = passportInfo(db, p.id)!.options.find((o) => !o.why && o.code !== 'ES');
      if (!got && nxt && !passportInfo(db, p.id)!.pending) requestPassport(db, zar, p.id, nxt.code);
    }
    expect(got).toBe(true);
    expect(passportInfo(db, p.id)!.has).toBeTruthy();
  });
  it('se puede jugar una semana con todo esto', () => {
    for (let k = 0; k < 10; k++) advanceDay(db);
    expect(getUniverse(db)!.game_day).toBeGreaterThan(5);
  });
});
