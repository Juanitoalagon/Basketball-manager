/**
 * v0.43: el resumen de una temporada de tu club, para guardar: balance, quinteto, mejor partido, mejor fichaje, quién ha crecido
 * más y los récords. Al acabar la temporada se guarda en `season_recap`; las anteriores se calculan con lo que quede en la partida.
 */
import { COMP_INFO } from './names';
import { playerLines } from './queries';
import { rivalryOf } from './rivalry';
import { type Db, bumpRevision } from './schema';
import { PROMOTED, getUniverse, standings } from './season';

export interface RecapMan { id: number; name: string; pos: string; ovr: number; age: number; nat: string; origin: string; gp: number; pts: number; reb: number; ast: number; va: number }
export interface RecapGame { id: number; comp: string; stage: string; rival: string; home: boolean; us: number; them: number; label: string | null; crowd: number | null }
export interface Recap {
  season: number; done: boolean; club: string; colors: string | null; league: string; pos: number; teams: number; w: number; l: number; allW: number; allL: number; move: 'sube' | 'baja' | null;
  titles: string[]; runs: string[]; coach: string | null; five: RecapMan[]; mvp: RecapMan | null;
  best: RecapGame | null; worst: RecapGame | null;
  show: { id: number; name: string; text: string; rival: string; game: number } | null;
  signing: { id: number; name: string; how: string; text: string } | null;
  grower: { id: number; name: string; from: number; to: number; age: number } | null;
  records: [string, string][];
}
const KO = ['', 'cuartos', 'semifinales', 'final'];
const es1 = (x: number) => x.toLocaleString('es-ES', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const eur = (x: number) => (x >= 1e6 ? `${(x / 1e6).toLocaleString('es-ES', { maximumFractionDigits: 2 })} M€` : `${Math.round(x / 1000)} mil €`);

function build(db: Db, club: number, s: number): Recap | null {
  const u = getUniverse(db)!;
  const c = db.rows<{ name: string; colors: string | null }>('SELECT name, colors FROM club WHERE id = ?', [club])[0];
  type G = { id: number; competition_id: number; stage: string; home_id: number; away_id: number; hp: number; ap: number; home: string; away: string; hr: number; ar: number; crowd: number | null; round: number | null };
  const games = db.rows<G>(
    `SELECT g.id, g.competition_id, g.stage, g.home_id, g.away_id, g.home_pts AS hp, g.away_pts AS ap, h.name AS home, a.name AS away, h.reputation AS hr, a.reputation AS ar, g.crowd, s.round
     FROM game g JOIN club h ON h.id = g.home_id JOIN club a ON a.id = g.away_id LEFT JOIN playoff_series s ON s.id = g.series_id
     WHERE g.season = ? AND g.status = 'jugado' AND (g.home_id = ? OR g.away_id = ?) ORDER BY g.day, g.id`, [s, club, club]);
  if (!c || !games.length) return null;
  const league = games.find((g) => g.stage === 'regular' && g.competition_id <= 2)?.competition_id ?? 1;
  const table = standings(db, s, league);
  const pos = table.findIndex((r) => r.club_id === club) + 1;
  const row = table[pos - 1];
  const done = s < u.game_season || u.phase === 'fin';
  const view = (g: G): RecapGame & { m: number } => {
    const home = g.home_id === club, us = home ? g.hp : g.ap, them = home ? g.ap : g.hp;
    const r = rivalryOf(db, g.home_id, g.away_id);
    const big = g.stage === 'regular' || g.stage === 'grupos' ? 0 : 6 + 4 * (g.round ?? 1);
    return { id: g.id, comp: COMP_INFO[g.competition_id]?.short ?? '', stage: g.round ? KO[g.round] ?? '' : '', rival: home ? g.away : g.home, home, us, them, label: r.label, crowd: g.crowd,
      m: (us - them > 0 ? 1 : -1) * (Math.min(30, Math.abs(us - them)) * 0.55 + big + 2 * r.level) + 0.3 * ((home ? g.ar : g.hr) - (home ? g.hr : g.ar)) + (home ? 0 : 3) };
  };
  const vs = games.map(view);
  const wins = vs.filter((g) => g.us > g.them), losses = vs.filter((g) => g.us < g.them);
  const best = [...wins].sort((a, b) => b.m - a.m)[0] ?? null, worst = [...losses].sort((a, b) => a.m - b.m)[0] ?? null;

  // Jugadores: todas las competiciones de la temporada con el club.
  const men = new Map<number, RecapMan & { sec: number; pir: number }>();
  for (const comp of [...new Set(games.map((g) => g.competition_id))]) for (const l of playerLines(db, s, comp, 'all', club)) {
    const x = men.get(l.id) ?? men.set(l.id, { id: l.id, name: l.name, pos: l.pos1, ovr: l.ovr, age: 0, nat: '', origin: '', gp: 0, pts: 0, reb: 0, ast: 0, va: 0, sec: 0, pir: 0 }).get(l.id)!;
    x.gp += l.gp; x.pts += l.pts; x.reb += l.orb + l.drb; x.ast += l.ast; x.va += l.va; x.sec += l.sec;
    x.pir += l.pir;
  }
  for (const p of men.size ? db.rows<{ id: number; birth_year: number; nationality: string; origin: string }>(`SELECT id, birth_year, nationality, origin FROM player WHERE id IN (${[...men.keys()].join(',')})`) : []) Object.assign(men.get(p.id)!, { age: s - p.birth_year, nat: p.nationality, origin: p.origin });
  const list = [...men.values()].map((m) => ({ ...m, pts: m.pts / m.gp, reb: m.reb / m.gp, ast: m.ast / m.gp, va: Math.round(m.va * 10) / 10 }));
  // El quinteto: los que más han aportado, con sitio para dos por línea como mucho de más.
  const ORDER = ['PG', 'SG', 'SF', 'PF', 'C'];
  const score = (m: (typeof list)[number]) => m.va + m.sec / 60 / 400;
  const pool = [...list].filter((m) => m.gp >= Math.max(3, games.length * 0.25)).sort((a, b) => score(b) - score(a));
  const line = (p: string) => (p === 'PG' || p === 'SG' ? 0 : p === 'SF' ? 1 : 2);
  const five: typeof list = [];
  for (const m of pool) { if (five.length === 5) break; if (five.filter((x) => line(x.pos) === line(m.pos)).length < [2, 1, 2][line(m.pos)]! + (five.length >= 3 && line(m.pos) === 1 ? 1 : 0)) five.push(m); }
  for (const m of pool) if (five.length < 5 && !five.includes(m)) five.push(m);
  five.sort((a, b) => ORDER.indexOf(a.pos) - ORDER.indexOf(b.pos));
  const mvp = pool[0] ?? null;

  const idsG = games.map((g) => g.id).join(',');
  const top = db.rows<{ player_id: number; game_id: number; name: string; pts: number; reb: number; ast: number; val: number }>(
    `SELECT b.player_id, b.game_id, p.name, b.pts, b.orb + b.drb AS reb, b.ast, b.pts + b.orb + b.drb + b.ast + b.stl + b.blk + b.fd - (b.fga2 + b.fga3 - b.fgm2 - b.fgm3) - (b.fta - b.ftm) - b.tov - b.blka - b.pf AS val
     FROM game_player_box b JOIN player p ON p.id = b.player_id WHERE b.game_id IN (${idsG}) AND b.club_id = ? ORDER BY val DESC LIMIT 1`, [club])[0];
  const gv = top ? vs.find((g) => g.id === top.game_id) : undefined;
  const show = top && gv ? { id: top.player_id, name: top.name, text: `${top.pts} puntos, ${top.reb} ${top.reb === 1 ? 'rebote' : 'rebotes'} y ${top.ast} ${top.ast === 1 ? 'asistencia' : 'asistencias'} (${top.val} de valoración)`, rival: gv.rival, game: top.game_id } : null;

  // El mejor fichaje: llegó para esta temporada y no estaba la anterior.
  const before = new Set(db.rows<{ id: number }>('SELECT DISTINCT player_id AS id FROM player_season_stats WHERE season = ? AND club_id = ?', [s - 1, club]).map((x) => x.id));
  let signing: Recap['signing'] = null;
  for (const m of pool) {
    if (before.has(m.id)) continue;
    const t = db.rows<{ fee: number; kind: string; name: string | null }>("SELECT t.fee, t.kind, c.name FROM transfer t LEFT JOIN club c ON c.id = t.from_club WHERE t.player_id = ? AND t.to_club = ? AND (t.season = ? OR t.season = ?) AND t.kind NOT IN ('renovacion', 'cantera') ORDER BY t.id DESC LIMIT 1", [m.id, club, s, s - 1])[0];
    if (!t) continue;
    const how = t.kind === 'cesion' ? `cedido${t.name ? ` por ${t.name}` : ''}` : t.fee > 0 ? `${eur(t.fee)}${t.name ? ` a ${t.name}` : ''}` : t.name ? `gratis, desde ${t.name}` : 'llegó libre';
    signing = { id: m.id, name: m.name, how, text: `${es1(m.pts)} puntos en ${m.gp} partidos` };
    break;
  }
  const grow = list.length ? db.rows<{ id: number; name: string; d: number; ovr: number }>(
    `SELECT p.id, p.name, SUM(r.delta) AS d, a.ovr FROM rating_log r JOIN player p ON p.id = r.player_id JOIN player_attributes a ON a.player_id = p.id AND a.season = r.season WHERE r.season = ? AND p.id IN (${list.map((m) => m.id).join(',')}) GROUP BY p.id HAVING d >= 1 ORDER BY d DESC, a.ovr DESC LIMIT 1`, [s])[0] : undefined;
  const grower = grow ? { id: grow.id, name: grow.name, from: Math.round(grow.ovr - grow.d), to: grow.ovr, age: men.get(grow.id)?.age ?? 0 } : null;

  let streak = 0, run = 0;
  for (const g of vs) { run = g.us > g.them ? run + 1 : 0; streak = Math.max(streak, run); }
  const byM = [...wins].sort((a, b) => b.us - b.them - a.us + a.them)[0];
  const maxPts = [...vs].sort((a, b) => b.us - a.us)[0]!;
  const pts = db.rows<{ name: string; pts: number }>(`SELECT p.name, b.pts FROM game_player_box b JOIN player p ON p.id = b.player_id WHERE b.game_id IN (${idsG}) AND b.club_id = ? ORDER BY b.pts DESC LIMIT 1`, [club])[0];
  const homes = vs.filter((g) => g.home && g.crowd);
  const avg = homes.length ? Math.round(homes.reduce((a, g) => a + g.crowd!, 0) / homes.length) : 0;
  const der = vs.filter((g) => g.label && /erbi|lásico/.test(g.label));
  const records: [string, string][] = [
    ['Mejor racha', `${streak} ${streak === 1 ? 'victoria' : 'victorias seguidas'}`],
    ...(byM ? [['Mayor paliza', `${byM.us}-${byM.them} a ${byM.rival}`] as [string, string]] : []),
    ['Más puntos en un partido', `${maxPts.us}, contra ${maxPts.rival}`],
    ...(pts ? [['Más puntos de un jugador', `${pts.pts}, de ${pts.name}`] as [string, string]] : []),
    ...(der.length ? [['Derbis y clásicos', `${der.filter((g) => g.us > g.them).length}-${der.filter((g) => g.us < g.them).length}`] as [string, string]] : []),
    ...(avg ? [['Público medio', `${avg.toLocaleString('es-ES')}${homes.length ? ` · el que más, ${Math.max(...homes.map((g) => g.crowd!)).toLocaleString('es-ES')}` : ''}`] as [string, string]] : []),
  ];
  const titles = db.rows<{ competition_id: number }>('SELECT competition_id FROM season_result WHERE season = ? AND champion_id = ?', [s, club]).map((t) => COMP_INFO[t.competition_id]?.name ?? '');
  const runs = db.rows<{ competition_id: number; r: number; lost: number; final: number }>(
    'SELECT competition_id, MAX(round) AS r, SUM(winner_id IS NOT NULL AND winner_id <> ?) AS lost, 0 AS final FROM playoff_series WHERE season = ? AND (high_id = ? OR low_id = ?) GROUP BY competition_id', [club, s, club, club])
    .filter((x) => x.lost).map((x) => `${COMP_INFO[x.competition_id]?.short}: ${x.r >= 3 ? 'subcampeón' : `hasta ${KO[x.r]}`}`);
  const coach = db.rows<{ name: string }>("SELECT k.name FROM coach_log g JOIN coach k ON k.id = g.coach_id WHERE g.club_id = ? AND g.season = ? AND g.kind = 'temporada' ORDER BY g.w + g.l DESC LIMIT 1", [club, s])[0]?.name
    ?? (s === u.game_season ? db.rows<{ name: string }>("SELECT name FROM coach WHERE club_id = ? AND role = 'jefe'", [club])[0]?.name ?? null : null);
  const man = (m: (typeof list)[number]): RecapMan => ({ id: m.id, name: m.name, pos: m.pos, ovr: m.ovr, age: m.age, nat: m.nat, origin: m.origin, gp: m.gp, pts: m.pts, reb: m.reb, ast: m.ast, va: m.va });
  const clean = (g: (RecapGame & { m: number }) | null): RecapGame | null => { if (!g) return null; const { m: _m, ...x } = g; void _m; return x; };
  return {
    season: s, done, club: c.name, colors: c.colors, league: COMP_INFO[league]?.name ?? '', pos, teams: table.length, w: row?.w ?? 0, l: row?.l ?? 0, allW: wins.length, allL: losses.length,
    move: done && league === 2 && pos > 0 && pos <= PROMOTED ? 'sube' : done && league === 1 && pos > table.length - PROMOTED ? 'baja' : null,
    titles, runs, coach, five: five.map(man), mvp: mvp ? man(mvp) : null, best: clean(best), worst: clean(worst), show, signing, grower, records,
  };
}

/** El resumen guardado; si no lo hay, se calcula (temporada en curso o anterior a la 0.43). */
export function recapOf(db: Db, season?: number, clubId?: number): Recap | null {
  const u = getUniverse(db)!;
  const club = clubId ?? u.user_club_id;
  if (!club) return null;
  const s = season ?? u.game_season;
  const saved = db.rows<{ data: string }>('SELECT data FROM season_recap WHERE season = ? AND club_id = ?', [s, club])[0];
  return saved ? (JSON.parse(saved.data) as Recap) : build(db, club, s);
}
export function saveRecap(db: Db, season: number, club: number | null): void {
  if (!club) return;
  const r = build(db, club, season);
  if (r) db.exec('INSERT OR REPLACE INTO season_recap (season, club_id, data) VALUES (?,?,?)', [season, club, JSON.stringify({ ...r, done: true })]);
  bumpRevision(db);
}
/** Temporadas de tu club con algo que contar, de la última a la primera. */
export function recapSeasons(db: Db): number[] {
  const u = getUniverse(db)!;
  if (!u.user_club_id) return [];
  return db.rows<{ s: number }>("SELECT season AS s FROM season_recap WHERE club_id = ? UNION SELECT DISTINCT season FROM game WHERE status = 'jugado' AND (home_id = ? OR away_id = ?) ORDER BY 1 DESC", [u.user_club_id, u.user_club_id, u.user_club_id]).map((x) => x.s);
}
