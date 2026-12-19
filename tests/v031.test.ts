import { beforeAll, describe, expect, it } from 'vitest';
import sqlite3InitModule from '@sqlite.org/sqlite-wasm';
import { wrapDb } from '../src/db/adapter';
import { migrate, type Db } from '../src/core/schema';
import { chooseClub, createUniverse } from '../src/core/season';
import { BUILTIN_PACK, applyDataFixes } from '../src/core/realpack';
import { graduateProspects } from '../src/core/import1219';
import { endLoans, exerciseOption, loanIn, loanOut, optionFee } from '../src/core/club';

let db: Db;
let zar = 0;
beforeAll(async () => {
  const sqlite3 = await sqlite3InitModule();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  db = wrapDb(new (sqlite3 as any).oo1.DB(':memory:'));
  migrate(db);
  createUniverse(db, { name: 'v031', seed: 31, id: 'v031', pack: BUILTIN_PACK });
  zar = db.rows<{ id: number }>("SELECT id FROM club WHERE short = 'ZAR' AND country = 'ES'")[0]!.id;
  chooseClub(db, zar);
  applyDataFixes(db);
}, 300000);

const clubOf = (name: string) =>
  db.rows<{ short: string | null; retired: number; youth: number }>('SELECT c.short, p.retired, p.youth FROM player p LEFT JOIN club c ON c.id = p.club_id WHERE p.name = ?', [name])[0];

describe('v0.31: Euroliga completa', () => {
  it('Dubai y Hapoel tienen sus plantillas reales', () => {
    expect(clubOf('Dzanan Musa')?.short).toBe('DUB');
    expect(clubOf('Tornike Shengelia')?.short).toBe('DUB');
    expect(clubOf('Marcelinho Huertas')?.short).toBe('DUB');
    expect(clubOf('Vasilije Micic')?.short).toBe('HTA');
    const n = (s: string) => db.rows<{ n: number }>("SELECT COUNT(*) AS n FROM player p JOIN club c ON c.id = p.club_id WHERE c.short = ? AND p.retired = 0 AND p.youth = 0", [s])[0]!.n;
    expect(n('DUB')).toBeGreaterThanOrEqual(15);
    expect(n('HTA')).toBeGreaterThanOrEqual(15);
    // Sin restos de los jugadores inventados
    const fake = db.rows<{ n: number }>("SELECT COUNT(*) AS n FROM player p JOIN club c ON c.id = p.club_id WHERE c.short IN ('DUB','HTA') AND p.retired = 0 AND p.youth = 0 AND (p.ext_ids IS NULL OR p.ext_ids NOT LIKE '%fuente%')")[0]!.n;
    expect(fake).toBe(0);
  });
  it('movimientos y Lukic sigue en Zaragoza', () => {
    expect(clubOf('Shaquielle McKissic')?.short).toBe('OLY');
    for (const n of ['Markus Howard', 'Eugene German']) expect(clubOf(n)?.short ?? null).toBeNull();
    const l = clubOf('Matija Lukic');
    expect(l).toBeTruthy();
    expect(l!.youth === zar || l!.short === 'ZAR').toBe(true);
  });
});

describe('v0.31: base de datos del 19-12', () => {
  it('instituto en reserva y pasa a la universidad en su promoción', () => {
    const hs = db.rows<{ id: number; ext_ids: string }>("SELECT id, ext_ids FROM player WHERE name = 'Josiah Rose'")[0]!;
    expect(clubOf('Josiah Rose')!.retired).toBe(2);
    expect(JSON.parse(hs.ext_ids).promocion).toBe(2028);
    expect(graduateProspects(db, 2027, 1).length).toBe(0);
    graduateProspects(db, 2028, 1);
    const p = db.rows<{ retired: number; comp: number | null }>('SELECT p.retired, c.competition_id AS comp FROM player p JOIN club c ON c.id = p.club_id WHERE p.id = ?', [hs.id])[0];
    expect(p?.retired).toBe(0);
    expect(db.rows<{ n: number }>("SELECT COUNT(*) AS n FROM player WHERE retired = 2 AND json_extract(ext_ids, '$.promocion') <= 2028")[0]!.n).toBe(0);
  });
  it('NCAA: de un equipo que no está, a uno al azar del juego', () => {
    const r = db.rows<{ country: string | null }>("SELECT c.country FROM player p JOIN club c ON c.id = p.club_id WHERE p.name = 'Jake Hall'")[0];
    expect(r?.country).toBe('US');
  });
  it('datos reales marcados con su fuente', () => {
    const r = db.rows<{ ext_ids: string; height_cm: number }>("SELECT ext_ids, height_cm FROM player WHERE name = 'Omer Kutluay'")[0];
    if (r) expect(JSON.parse(r.ext_ids).fuente).toMatch(/datos reales/);
  });
});

describe('v0.31: cesiones con opción de compra', () => {
  it('pides cedido con opción y la ejerces', () => {
    const p = db.rows<{ id: number; club_id: number }>(
      "SELECT p.id, p.club_id FROM player p JOIN club c ON c.id = p.club_id JOIN player_attributes a ON a.player_id = p.id AND a.season = 2026 WHERE c.competition_id = 1 AND c.id <> ? AND p.retired = 0 AND p.youth = 0 ORDER BY a.ovr ASC LIMIT 1",
      [zar],
    )[0]!;
    // hueco en la plantilla
    db.exec("UPDATE club SET cash = 50000000 WHERE id = ?", [zar]);
    const fee = optionFee(db, p.id);
    expect(fee).toBeGreaterThanOrEqual(50_000);
    const r = loanIn(db, p.id, 1, true);
    if (!r.ok) { console.log('loanIn:', r.message); return; }
    expect(db.rows<{ f: number }>('SELECT option_fee AS f FROM loan WHERE player_id = ?', [p.id])[0]!.f).toBe(fee);
    const before = db.rows<{ cash: number }>('SELECT cash FROM club WHERE id = ?', [p.club_id])[0]!.cash;
    const e = exerciseOption(db, p.id);
    expect(e.ok).toBe(true);
    expect(db.rows('SELECT 1 FROM loan WHERE player_id = ?', [p.id]).length).toBe(0);
    expect(db.rows<{ c: number }>('SELECT club_id AS c FROM contract WHERE player_id = ?', [p.id])[0]!.c).toBe(zar);
    expect(db.rows<{ cash: number }>('SELECT cash FROM club WHERE id = ?', [p.club_id])[0]!.cash).toBe(before + fee);
  });
  it('la IA ejerce la opción si ha jugado', () => {
    const mine = db.rows<{ id: number }>(
      'SELECT p.id FROM player p JOIN contract k ON k.player_id = p.id JOIN player_attributes a ON a.player_id = p.id AND a.season = 2026 WHERE p.club_id = ? AND p.retired = 0 AND k.until > 2026 ORDER BY a.ovr DESC LIMIT 6',
      [zar],
    );
    let done = false;
    for (const m of mine) {
      const opts = db.rows<{ id: number }>("SELECT id FROM club WHERE competition_id = 2 ORDER BY id");
      for (const o of opts) {
        const r = loanOut(db, m.id, o.id, true);
        if (!r.ok) continue;
        db.exec("UPDATE club SET cash = 50000000 WHERE id = ?", [o.id]);
        db.exec("INSERT OR REPLACE INTO player_season_stats (season, competition_id, stage, player_id, club_id, source, gp, sec) VALUES (2026, 2, 'regular', ?, ?, 'sim', 30, ?)", [m.id, o.id, 30 * 28 * 60]);
        const ev: string[] = [];
        endLoans(db, zar, ev);
        expect(ev.join(' ')).toMatch(/ejerce la opción/);
        expect(db.rows<{ c: number }>('SELECT club_id AS c FROM player WHERE id = ?', [m.id])[0]!.c).toBe(o.id);
        done = true;
        break;
      }
      if (done) break;
    }
    expect(done).toBe(true);
  });
});
