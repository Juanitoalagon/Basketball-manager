import { beforeAll, describe, expect, it } from 'vitest';
import { applyWorldScale } from '../src/core/worldscale';
import sqlite3InitModule from '@sqlite.org/sqlite-wasm';
import { wrapDb } from '../src/db/adapter';
import { getSetting, migrate, type Db } from '../src/core/schema';
import { advanceDay, announceRetirements, chooseClub, createUniverse, getUniverse } from '../src/core/season';
import { BUILTIN_PACK } from '../src/core/realpack';
import { marketSuggestions } from '../src/core/advisor';
import { stepDownFactor, interestOf, recentArrival, sellerWants, clubLevel } from '../src/core/transfers';
import { expireTemporary, marketInfo, renewPlayer, signPrecontract, signTemporary, tempCost } from '../src/core/market';
import { loanOut, loanOptions } from '../src/core/club';
import { entitiesIn } from '../src/core/entities';

import { formReasons, orderRotation } from '../src/core/rotation';
import { teamActions } from '../src/core/coach';
import { lineupUnits, unitBonusOf } from '../src/core/scouting';
import { home } from '../src/core/queries';
import { cupoOf } from '../src/core/names';
import { DEFAULT_TACTICS } from '../src/core/engine';

let db: Db;
let zar = 0;
beforeAll(async () => {
  const sqlite3 = await sqlite3InitModule();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  db = wrapDb(new (sqlite3 as any).oo1.DB(':memory:'));
  migrate(db);
  createUniverse(db, { name: 'v016', seed: 16, id: 'v016', pack: BUILTIN_PACK });
  zar = db.rows<{ id: number }>("SELECT id FROM club WHERE name LIKE '%Zaragoza%' AND competition_id = 1")[0]!.id;
  chooseClub(db, zar);
  db.exec('UPDATE club SET budget = budget + 3000000, cash = cash + 5000000 WHERE id = ?', [zar]);
});

describe('v0.16: interfaz', () => {
  it('papeles y minutos: titulares PG-C, luego los suplentes por puestos y después por minutos', () => {
    const P = ['PG', 'SG', 'SF', 'PF', 'C'] as const;
    const mk = (id: number, pos1: (typeof P)[number], pos2: (typeof P)[number] | null = null) => ({ id, pos1, pos2, atPos: P.map((p) => (p === pos1 ? 70 : p === pos2 ? 66 : 50)) });
    const rows = [mk(1, 'C'), mk(2, 'PG'), mk(3, 'SF'), mk(4, 'SG'), mk(5, 'PF'), mk(6, 'PF'), mk(7, 'C'), mk(8, 'SG', 'PG'), mk(9, 'SF'), mk(10, 'PG'), mk(11, 'SF'), mk(12, 'C')];
    const mins: Record<number, number> = { 1: 30, 2: 30, 3: 28, 4: 27, 5: 26, 6: 15, 7: 14, 8: 13, 9: 12, 10: 10, 11: 4, 12: 0 };
    const out = orderRotation(rows, [2, 4, 3, 5, 1], (id) => mins[id] ?? 0).map((r) => r.id);
    expect(out.slice(0, 5)).toEqual([2, 4, 3, 5, 1]);
    // Suplentes: los 5 con más minutos (6, 7, 8, 9, 10) colocados PG (10), SG (8), SF (9), PF (6), C (7).
    expect(out.slice(5, 10)).toEqual([10, 8, 9, 6, 7]);
    expect(out.slice(10)).toEqual([11, 12]);
  });

  it('nombres tocables en las noticias: clubes y jugadores', () => {
    const p = db.rows<{ id: number; name: string }>("SELECT id, name FROM player WHERE name = 'Trae Bell-Haynes'")[0]!;
    const txt = `Casademont Zaragoza renueva a ${p.name} y el Real Madrid lo celebra.`;
    const [ents] = entitiesIn(db, [txt]);
    const got = ents!.map((e) => [e.kind, txt.slice(e.start, e.end)]);
    expect(got).toContainEqual(['club', 'Casademont Zaragoza']);
    expect(got).toContainEqual(['player', p.name]);
    expect(got).toContainEqual(['club', 'Real Madrid']);
    expect(ents!.find((e) => e.kind === 'player')!.id).toBe(p.id);
  });

  it('forma: dice por qué (valoración, acierto, pérdidas, cansancio)', () => {
    const g = { sec: 1500, pts: 4, fgm2: 2, fga2: 9, fgm3: 0, fga3: 5, ftm: 0, fta: 0, orb: 0, drb: 2, ast: 1, stl: 0, blk: 0, tov: 4, pf: 2, fd: 0, blka: 1 };
    const why = formReasons([g, g, g], 72, -6, { fatigue: 0.5, morale: 30 });
    expect(why[0]).toMatch(/Últimos 3 partidos/);
    expect(why.some((w) => /Falla mucho/.test(w))).toBe(true);
    expect(why.some((w) => /Sin acierto en triples/.test(w))).toBe(true);
    expect(why.some((w) => /Pierde muchos balones/.test(w))).toBe(true);
    expect(why.some((w) => /cansado/.test(w))).toBe(true);
    expect(why.some((w) => /desanimado/.test(w))).toBe(true);
  });

  it('Miguel González: algo más de tiro de tres que la media de su perfil', () => {
    applyWorldScale(db); // v0.35: como al crear la partida en la app
    const r = db.rows<{ sht3: number; ovr: number }>("SELECT a.sht3, a.ovr FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = 2026 WHERE p.name = 'Miguel González'")[0]!;
    // Por encima de la media de los aleros y ala-pívots de la ACB, sin ser de los mejores tiradores.
    const sf = db.rows<{ sht3: number }>("SELECT a.sht3 FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = 2026 JOIN club c ON c.id = p.club_id WHERE c.competition_id = 1 AND p.pos1 IN ('SF', 'PF')").map((x) => x.sht3).sort((a, b) => a - b);
    const avg = sf.reduce((a, x) => a + x, 0) / sf.length;
    expect(r.sht3).toBeGreaterThan(avg);
    expect(r.sht3).toBeLessThan(sf[Math.floor(sf.length * 0.9)]!);
    expect(getSetting(db, 'datafix.v016')).toBeNull(); // partida nueva: ya viene con el ajuste
  });

  it('acciones: en verde las que encajan con el sistema (aunque sean automáticas)', () => {
    db.exec("INSERT OR REPLACE INTO tactics (club_id, data) VALUES (?, ?)", [zar, JSON.stringify({ ...DEFAULT_TACTICS, offense: 'pickroll' })]);
    const ta = teamActions(db, zar);
    const flat = ta.flatMap((p) => p.effective.map((k, i) => ({ k, s: p.sys[i] })));
    expect(flat.filter((x) => x.k === 'pnr' || x.k === 'continuacion').every((x) => x.s === 1)).toBe(true);
    expect(flat.some((x) => x.s === 1)).toBe(true);
    db.exec('DELETE FROM tactics WHERE club_id = ?', [zar]);
  });
});

describe('v0.16: mercado', () => {
  it('bajar de categoría: un jugador de EuroLeague pide mucho más por venir; ser titular le convence algo', () => {
    const efes = db.rows<{ id: number }>("SELECT id FROM club WHERE name = 'Anadolu Efes'")[0]!.id;
    const from = clubLevel(db, efes)!;
    const to = clubLevel(db, zar)!;
    expect(from).toBeGreaterThan(to + 10);
    const f = stepDownFactor(from, to, 80, 28);
    expect(interestOf(f)).toBe('dificil');
    expect(stepDownFactor(from, to, 80, 28, 'titular')).toBeLessThan(f);
    // Uno que apenas juega en un grande sí se lo piensa.
    expect(stepDownFactor(from, to, 70, 8)).toBeLessThan(f);
    // Un agente libre de su nivel, encantado.
    expect(stepDownFactor(null, to, 70, null)).toBe(1);
  });

  it('a quién ficharía: solo los que querrían venir (salvo que se pida), con cupo y nacionalidad', () => {
    const s = marketSuggestions(db, zar, { goal: 'cualquiera' });
    expect(s.list.length).toBeGreaterThan(3);
    expect(s.list.every((x) => x.interest !== 'dificil')).toBe(true);
    const all = marketSuggestions(db, zar, { goal: 'cualquiera', reluctant: true });
    expect(all.counts.total).toBeGreaterThanOrEqual(s.counts.total);
    const nac = marketSuggestions(db, zar, { goal: 'cualquiera', cupo: ['NAC'] });
    expect(nac.list.length).toBeGreaterThan(0);
    expect(nac.list.every((x) => cupoOf(x.nationality) === 'NAC')).toBe(true);
  });

  it('recién fichados: su club no quiere venderlos tan pronto', () => {
    // Un jugador de otro club ACB que se mueve entre dos clubes de la IA ahora mismo.
    const u = getUniverse(db)!;
    const p = db.rows<{ id: number; club_id: number }>(
      `SELECT p.id, p.club_id FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ? JOIN club c ON c.id = p.club_id
       WHERE c.competition_id = 1 AND p.club_id <> ? AND p.morale >= 60 ORDER BY a.ovr DESC LIMIT 1 OFFSET 40`, [u.game_season, zar])[0]!;
    const before = sellerWants(db, p.id).wanted;
    expect(recentArrival(db, p.id).recent).toBe(false);
    db.exec("INSERT INTO transfer (season, day, player_id, from_club, to_club, fee, salary, until, kind) VALUES (?,?,?,NULL,?,0,NULL,NULL,'libre')", [u.game_season, u.game_day, p.id, p.club_id]);
    expect(recentArrival(db, p.id).recent).toBe(true);
    expect(sellerWants(db, p.id).wanted).toBeGreaterThan(before * 1.4);
    // Si está descontento, sí lo dejaría ir.
    db.exec('UPDATE player SET morale = 30 WHERE id = ?', [p.id]);
    expect(recentArrival(db, p.id).recent).toBe(false);
  });

  it('ficha: cupo, interés y precontrato con un universitario desde su ficha', () => {
    const ncaa = db.rows<{ id: number }>('SELECT p.id FROM player p JOIN club c ON c.id = p.club_id WHERE c.competition_id = 13 AND p.nationality = ? LIMIT 1', ['ES'])[0]
      ?? db.rows<{ id: number }>('SELECT p.id FROM player p JOIN club c ON c.id = p.club_id WHERE c.competition_id = 13 LIMIT 1')[0]!;
    const m = marketInfo(db, ncaa.id);
    expect(m.ncaa).toBe(true);
    expect(m.pre).not.toBeNull();
    expect(m.pre!.ncaa).toBe(true);
    expect(m.myCupo).not.toBeNull();
    const free = db.rows<{ id: number }>('SELECT id FROM player WHERE club_id IS NULL AND retired = 0 AND youth = 0 LIMIT 1')[0]!;
    const mf = marketInfo(db, free.id);
    expect(mf.tempOk).toBe(true);
    expect(mf.tempCosts.map((t) => t.days)).toEqual([14, 30, 60, 90]);
  });

  it('contrato temporal: firma unas semanas, cuesta su parte y al acabar queda libre (y se paga)', () => {
    const fa = db.rows<{ id: number; ovr: number }>('SELECT p.id, a.ovr FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = 2026 WHERE p.club_id IS NULL AND p.retired = 0 AND p.youth = 0 AND p.nationality = ? ORDER BY a.ovr DESC LIMIT 1', ['ES'])[0]!;
    const m = marketInfo(db, fa.id);
    const cost = m.tempCosts.find((t) => t.days === 14)!.cost;
    expect(cost).toBe(tempCost(m.need, 14));
    expect(cost).toBeLessThan(m.need * 0.15);
    // v0.17: Ejim llega a Zaragoza (16 en plantilla); deja un hueco.
    const last = db.rows<{ id: number }>('SELECT p.id FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = 2026 WHERE p.club_id = ? ORDER BY a.ovr ASC LIMIT 1', [zar])[0]!.id;
    db.exec('UPDATE player SET club_id = NULL WHERE id = ?', [last]);
    db.exec('DELETE FROM contract WHERE player_id = ?', [last]);
    const r = signTemporary(db, zar, fa.id, cost + 5_000, 14);
    expect(r.ok).toBe(true);
    const k = db.rows<{ until_date: string | null; club_id: number }>('SELECT until_date, club_id FROM contract WHERE player_id = ?', [fa.id])[0]!;
    expect(k.club_id).toBe(zar);
    expect(k.until_date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    for (let i = 0; i < 12 && db.rows('SELECT 1 FROM contract WHERE player_id = ?', [fa.id]).length; i++) advanceDay(db);
    expect(db.rows<{ club_id: number | null }>('SELECT club_id FROM player WHERE id = ?', [fa.id])[0]!.club_id).toBeNull();
    expect(db.rows("SELECT 1 FROM news WHERE text LIKE 'Termina el contrato temporal%' AND player_id = ?", [fa.id]).length).toBe(1);
    // Lo que cobró se paga de la caja (ya no cuenta en la masa salarial de final de temporada).
    db.exec('UPDATE player SET club_id = ? WHERE id = ?', [zar, fa.id]);
    db.exec("INSERT INTO contract (player_id, club_id, salary, until, until_date) VALUES (?,?,?,?, '2000-01-01')", [fa.id, zar, 77_000, getUniverse(db)!.game_season]);
    const cash0 = db.rows<{ cash: number }>('SELECT cash FROM club WHERE id = ?', [zar])[0]!.cash;
    expireTemporary(db, '2000-01-02', zar);
    expect(db.rows<{ cash: number }>('SELECT cash FROM club WHERE id = ?', [zar])[0]!.cash).toBe(cash0 - 77_000);
  });

  it('cedidos: su club dueño puede renovarles', () => {
    const u = getUniverse(db)!;
    const mine = db.rows<{ id: number }>(
      `SELECT p.id FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ? WHERE p.club_id = ? AND p.id NOT IN (SELECT player_id FROM loan) ORDER BY a.ovr ASC LIMIT 6`, [u.game_season, zar]);
    const cand = mine.find((p) => loanOptions(db, p.id).length > 0);
    if (!cand) return;
    db.exec('UPDATE contract SET until = ? WHERE player_id = ?', [u.game_season, cand.id]);
    const opt = loanOptions(db, cand.id)[0]!;
    expect(loanOut(db, cand.id, opt.club_id).ok).toBe(true);
    const m = marketInfo(db, cand.id);
    expect(m.loanOwner).toBe(zar);
    expect(m.canRenew).toBe(true);
    const r = renewPlayer(db, cand.id, Math.round(m.need * 1.3), 2);
    expect(r.ok).toBe(true);
    expect(db.rows<{ until: number }>('SELECT until FROM contract WHERE player_id = ?', [cand.id])[0]!.until).toBe(u.game_season + 2);
  });
});

describe('v0.16: temporada', () => {
  it('retiradas anunciadas: se marcan, se avisa, no se puede precontratar y se retiran justo esos', () => {
    const u = getUniverse(db)!;
    const ev = announceRetirements(db, u.game_season, u.seed, zar);
    const going = db.rows<{ id: number; club_id: number | null; birth_year: number }>('SELECT id, club_id, birth_year FROM player WHERE retiring = ?', [u.game_season]);
    expect(going.length).toBeGreaterThan(5);
    expect(going.every((p) => u.game_season + 1 - p.birth_year >= 31)).toBe(true);
    expect(ev.length).toBeGreaterThan(0);
    // Otra llamada no repite.
    expect(announceRetirements(db, u.game_season, u.seed, zar)).toEqual([]);
    // Precontrato con uno que se retira: no.
    const other = going.find((p) => p.club_id !== null && p.club_id !== zar);
    if (other) {
      db.exec('UPDATE contract SET until = ? WHERE player_id = ?', [u.game_season, other.id]);
      const r = signPrecontract(db, zar, other.id, 500_000, 1);
      expect(r.ok).toBe(false);
      expect(r.message).toMatch(/retira/);
    }
  });

  it('balance europeo en la portada y quintetos frente al equipo', () => {
    const h = home(db)!;
    if ('euro' in h && h.euro) {
      expect(h.euro.w + h.euro.l).toBeGreaterThanOrEqual(0);
      expect(h.euro.comp.length).toBeGreaterThan(1);
    }
    const u = getUniverse(db)!;
    const units = lineupUnits(db, zar, u.game_season);
    expect(units.length).toBeGreaterThan(0);
    const tot = units.reduce((a, x) => a + x.sec, 0);
    // El +/- frente al equipo, ponderado por minutos, ronda 0.
    const wavg = units.reduce((a, x) => a + x.rel40 * x.sec, 0) / tot;
    expect(Math.abs(wavg)).toBeLessThan(12); // solo los 60 quintetos con más minutos: no suma exactamente 0
    expect(units.some((x) => x.current)).toBe(true);
    const b = unitBonusOf(db, zar, u.game_season);
    for (const v of b.values()) expect(Number.isFinite(v)).toBe(true);
  });
});
