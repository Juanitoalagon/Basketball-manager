import { beforeAll, describe, expect, it } from 'vitest';
import sqlite3InitModule from '@sqlite.org/sqlite-wasm';
import { wrapDb } from '../src/db/adapter';
import { migrate, type Db } from '../src/core/schema';
import { chooseClub, createUniverse } from '../src/core/season';
import { BUILTIN_PACK, applyDataFixes } from '../src/core/realpack';
import { ncaaRating } from '../src/core/import1219b';
import { nextSeasonPlan } from '../src/core/market';
import { shortName, surnameOf } from '../src/ui/shortname';
import { GLEAGUE, NCAA } from '../src/core/leagues';

let db: Db;
let zar = 0;
beforeAll(async () => {
  const sqlite3 = await sqlite3InitModule();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  db = wrapDb(new (sqlite3 as any).oo1.DB(':memory:'));
  migrate(db);
  createUniverse(db, { name: 'v032', seed: 32, id: 'v032', pack: BUILTIN_PACK });
  zar = db.rows<{ id: number }>("SELECT id FROM club WHERE short = 'ZAR' AND country = 'ES'")[0]!.id;
  chooseClub(db, zar);
  applyDataFixes(db);
}, 300000);

const at = (name: string) => db.rows<{ short: string | null; ovr: number; origin: string }>('SELECT c.short, a.ovr, p.origin FROM player p LEFT JOIN club c ON c.id = p.club_id LEFT JOIN player_attributes a ON a.player_id = p.id AND a.season = 2026 WHERE p.name = ?', [name]);

describe('v0.32: NCAA y G League reales', () => {
  it('32 universidades con sus plantillas reales', () => {
    expect(db.rows<{ n: number }>('SELECT COUNT(*) AS n FROM club WHERE competition_id = ?', [NCAA])[0]!.n).toBe(32);
    const gen = db.rows<{ n: number }>("SELECT COUNT(*) AS n FROM player p JOIN club c ON c.id = p.club_id WHERE c.competition_id = ? AND p.origin = 'generado' AND p.retired = 0", [NCAA])[0]!.n;
    expect(gen).toBe(0);
    expect(at('Chandler Bing')[0]?.short).toBe('VAN');
    expect(at('Donovan Dent')[0]?.short).toBe('LSU');
    // Los dos Trent Perry existen (UCLA y Kansas).
    expect(at('Trent Perry').map((x) => x.short).sort()).toEqual(['KAN', 'UCL']);
    // Media con sus números: Momcilovic (15,1 puntos en 33,8 min) por encima de un suplente sin números.
    expect(at('Milan Momcilovic')[0]!.ovr).toBeGreaterThan(at('Reece Potter')[0]!.ovr);
  });
  it('G League: equipos renombrados, Capitanes y plantillas', () => {
    const names = db.rows<{ name: string }>('SELECT name FROM club WHERE competition_id = ?', [GLEAGUE]).map((x) => x.name);
    expect(names).toContain('Coachella Valley Lakers');
    expect(names).toContain('Laketown Squadron');
    expect(names).toContain('Mexico City Capitanes');
    expect(names).not.toContain('South Bay Lakers');
    expect(at('Lester Quinones')[0]?.short).toBe('SFS');
    const gen = db.rows<{ n: number }>("SELECT COUNT(*) AS n FROM player p JOIN club c ON c.id = p.club_id WHERE c.competition_id = ? AND p.origin = 'generado' AND p.retired = 0", [GLEAGUE])[0]!.n;
    expect(gen).toBe(0);
  });
  it('media y potencial por curso, números, reclutamiento y draft', () => {
    const fr = ncaaRating('Nadie', 0, 3);
    const sr = ncaaRating('Nadie', 3, 3);
    expect(sr.ovr).toBeGreaterThan(fr.ovr);
    expect(fr.pot).toBeGreaterThan(sr.pot);
    expect(ncaaRating('Tyran Stokes', 0, 5).pot).toBeGreaterThanOrEqual(88);
  });
});

describe('v0.32: otros', () => {
  it('nombres con partícula', () => {
    expect(shortName('Kjel De Graaf')).toBe('K. De Graaf');
    expect(shortName('Ruud van der Berg')).toBe('R. van der Berg');
    expect(shortName('Óscar Crespo Reyes')).toBe('Ó. Crespo');
    expect(surnameOf('Thijs De Ridder')).toBe('De Ridder');
  });
  it('previsión de la temporada que viene', () => {
    const np = nextSeasonPlan(db, zar);
    expect(np.season).toBe(2027);
    expect(np.budget).toBeGreaterThan(0);
    expect(np.room).toBe(np.budget - np.committed);
  });
});
