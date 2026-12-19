/**
 * v0.28: ranking de clubes (Europa, Estados Unidos y mundial) y resumen de las ligas principales.
 *
 * Puntos de un club = plantilla + resultados de las últimas 4 temporadas (pesan 1; 0,75; 0,5 y 0,25):
 *  - Plantilla: 0,2 × (media de sus 8 mejores − 55)² (80 de media: 125; 76: 88; 70: 45).
 *  - Liga regular: 50 × % de victorias × nivel de la liga. Playoffs: 2 × nivel por victoria.
 *  - Europa: 2,5 por victoria en EuroLeague o NBA Europe, 1,5 en EuroCup y 1,1 en la Champions.
 *  - Títulos: liga 25 × nivel (finalista 10 × nivel); EuroLeague y NBA Europe 40 (15); EuroCup 20 (8);
 *    Champions 14 (6); copas 10 × nivel (4 × nivel); Supercopa 5; Copa de la NBA 8.
 * Nivel de una liga = (media de los 8 mejores de sus clubes − 55) ÷ 15, entre 0,2 y 2 (ACB ≈ 1; NBA ≈ 1,6).
 * La temporada en curso pesa según los partidos jugados (completa a partir de 10). Sin NCAA ni G League.
 */
import { type Db } from './schema';
import { getUniverse, standings } from './season';
import { COMP_INFO } from './names';
import { groupStandings } from './world';

const DOMESTIC = [1, 2, 7, 8, 9, 10, 11, 12];
const EURO_W: Record<number, number> = { 4: 2.5, 14: 2.5, 5: 1.5, 6: 1.1 };
const SEASON_W = [1, 0.75, 0.5, 0.25];

export type Region = 'europa' | 'usa' | 'mundo';
export interface RankRow { rank: number; club_id: number; name: string; short: string; league: string; country: string | null; score: number; ovr8: number; titles: number; w: number; l: number }

const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));

/** Media de los 8 mejores de cada club (temporada en curso). */
function topEight(db: Db, season: number): Map<number, number> {
  const by = new Map<number, number[]>();
  for (const r of db.rows<{ c: number; o: number }>('SELECT p.club_id AS c, a.ovr AS o FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ? WHERE p.club_id IS NOT NULL AND p.retired = 0 ORDER BY p.club_id, a.ovr DESC', [season])) {
    const a = by.get(r.c) ?? by.set(r.c, []).get(r.c)!;
    if (a.length < 8) a.push(r.o);
  }
  return new Map([...by].map(([c, a]) => [c, a.reduce((x, y) => x + y, 0) / Math.max(1, a.length)]));
}

export function clubRanking(db: Db, region: Region, limit = 50): { rows: RankRow[]; mine: RankRow | null; levels: { comp: number; short: string; level: number }[] } {
  const u = getUniverse(db)!;
  const season = u.game_season;
  const clubs = db.rows<{ id: number; name: string; short: string; country: string | null; comp: number }>(
    `SELECT id, name, short, country, competition_id AS comp FROM club WHERE competition_id IN (${[...DOMESTIC, 14].join(',')})`,
  );
  const t8 = topEight(db, season);
  // Nivel de cada liga.
  const lvl = new Map<number, number>();
  for (const comp of [...DOMESTIC, 14]) {
    const xs = clubs.filter((c) => c.comp === comp).map((c) => t8.get(c.id) ?? 55);
    if (xs.length) lvl.set(comp, clamp((xs.reduce((a, b) => a + b, 0) / xs.length - 55) / 15, 0.2, 2));
  }
  const q = (comp: number) => lvl.get(comp) ?? 0.5;
  const score = new Map<number, number>(clubs.map((c) => [c.id, 0.2 * Math.max(0, (t8.get(c.id) ?? 55) - 55) ** 2]));
  const add = (id: number, v: number) => { if (score.has(id)) score.set(id, score.get(id)! + v); };
  const titles = new Map<number, number>();
  const wl = new Map<number, [number, number]>();
  const comps = [...DOMESTIC, 4, 5, 6, 14];
  for (let k = 0; k < SEASON_W.length; k++) {
    const s = season - k;
    const games = db.rows<{ comp: number; stage: string; h: number; a: number; hp: number; ap: number }>(
      `SELECT competition_id AS comp, stage, home_id AS h, away_id AS a, home_pts AS hp, away_pts AS ap FROM game WHERE season = ? AND status = 'jugado' AND competition_id IN (${comps.join(',')})`,
      [s],
    );
    if (!games.length) continue;
    const reg = new Map<string, [number, number]>(); // club:comp → [ganados, jugados]
    for (const g of games) {
      const hw = g.hp > g.ap;
      if (DOMESTIC.includes(g.comp) && g.stage === 'regular') {
        for (const [id, won] of [[g.h, hw], [g.a, !hw]] as [number, boolean][]) {
          const key = `${id}:${g.comp}`;
          const r = reg.get(key) ?? [0, 0];
          reg.set(key, [r[0] + (won ? 1 : 0), r[1] + 1]);
          if (k === 0) { const x = wl.get(id) ?? [0, 0]; wl.set(id, won ? [x[0] + 1, x[1]] : [x[0], x[1] + 1]); }
        }
      } else if (DOMESTIC.includes(g.comp)) add(hw ? g.h : g.a, 2 * q(g.comp) * SEASON_W[k]!);
      else add(hw ? g.h : g.a, (EURO_W[g.comp] ?? 1) * SEASON_W[k]!);
    }
    for (const [key, [w, n]] of reg) {
      const [id, comp] = key.split(':').map(Number) as [number, number];
      const weight = SEASON_W[k]! * (k === 0 ? Math.min(1, n / 10) : 1);
      add(id, 50 * (w / Math.max(1, n)) * q(comp) * weight);
    }
    for (const r of db.rows<{ comp: number; c: number | null; ru: number | null }>('SELECT competition_id AS comp, champion_id AS c, runner_up_id AS ru FROM season_result WHERE season = ?', [s])) {
      const [win, run] = DOMESTIC.includes(r.comp) ? [25 * q(r.comp), 10 * q(r.comp)]
        : r.comp === 4 || r.comp === 14 ? [40, 15] : r.comp === 5 ? [20, 8] : r.comp === 6 ? [14, 6]
        : r.comp === 3 ? [10 * q(1), 4 * q(1)] : r.comp === 16 ? [5, 2] : r.comp === 22 ? [8, 3]
        : r.comp >= 17 && r.comp <= 21 ? [10 * q(r.comp - 10), 4 * q(r.comp - 10)] : [0, 0];
      if (r.c) { add(r.c, win * SEASON_W[k]!); if (win > 0) titles.set(r.c, (titles.get(r.c) ?? 0) + 1); }
      if (r.ru) add(r.ru, run * SEASON_W[k]!);
    }
  }
  const inRegion = (c: { country: string | null }) => region === 'mundo' || (region === 'usa' ? c.country === 'US' : c.country !== 'US');
  const all = clubs.filter(inRegion).map((c) => ({
    club_id: c.id, name: c.name, short: c.short, league: COMP_INFO[c.comp]?.short ?? '', country: c.country,
    score: Math.round(score.get(c.id) ?? 0), ovr8: Math.round((t8.get(c.id) ?? 0) * 10) / 10, titles: titles.get(c.id) ?? 0,
    w: wl.get(c.id)?.[0] ?? 0, l: wl.get(c.id)?.[1] ?? 0,
  })).sort((a, b) => b.score - a.score).map((r, i) => ({ rank: i + 1, ...r }));
  const mine = all.find((r) => r.club_id === u.user_club_id) ?? null;
  return {
    rows: all.slice(0, limit),
    mine: mine && mine.rank > limit ? mine : null,
    levels: [...lvl].map(([comp, level]) => ({ comp, short: COMP_INFO[comp]?.short ?? '', level: Math.round(level * 100) / 100 })).sort((a, b) => b.level - a.level),
  };
}

/** Resumen de las ligas principales: los 4 primeros (y tu club si está en esa liga). */
export function leaguesSummary(db: Db) {
  const u = getUniverse(db)!;
  const season = u.game_season;
  const out: { comp: number; name: string; note: string | null; rows: { pos: number; club_id: number; name: string; w: number; l: number }[]; champion: string | null }[] = [];
  for (const comp of [1, 4, 12, 14, 5, 7, 8, 9, 10, 11, 2, 6]) {
    let rows: { pos: number; club_id: number; name: string; w: number; l: number }[] = [];
    let note: string | null = null;
    if (comp >= 4 && comp <= 6 || comp === 14) {
      const grps = db.rows<{ grp: string }>('SELECT DISTINCT grp FROM comp_group WHERE season = ? AND competition_id = ? ORDER BY grp', [season, comp]).map((g) => g.grp);
      if (!grps.length) continue;
      if (grps.length === 1 || comp === 4 || comp === 14) {
        const st = groupStandings(db, season, comp, grps[0]!);
        rows = st.map((r, i) => ({ pos: i + 1, club_id: r.club_id, name: r.name, w: r.w, l: r.l }));
      } else {
        note = 'Líder de cada grupo';
        rows = grps.filter((g) => g < 'I').map((g, i) => { const r = groupStandings(db, season, comp, g)[0]; return r ? { pos: i + 1, club_id: r.club_id, name: `${g} · ${r.name}`, w: r.w, l: r.l } : null; }).filter((x): x is NonNullable<typeof x> => !!x);
      }
    } else {
      const st = standings(db, season, comp);
      if (!st.length) continue;
      rows = st.map((r, i) => ({ pos: i + 1, club_id: r.club_id, name: r.name, w: r.w, l: r.l }));
    }
    const top = rows.slice(0, note ? 8 : 4);
    const me = rows.find((r) => r.club_id === u.user_club_id);
    if (!note && me && me.pos > 4) top.push(me);
    const ch = db.rows<{ n: string | null }>('SELECT c.name AS n FROM season_result r JOIN club c ON c.id = r.champion_id WHERE r.season = ? AND r.competition_id = ?', [season, comp])[0]?.n ?? null;
    out.push({ comp, name: COMP_INFO[comp]?.name ?? '', note, rows: top, champion: ch });
  }
  return out;
}
