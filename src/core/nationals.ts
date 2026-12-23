/**
 * Selecciones (v0.20): partidos de verdad en los parones y torneos de verano, con el motor del juego.
 *
 *  - Convocatoria: los 12 de más media de cada país (por su nacionalidad de origen o por el pasaporte conseguido en la
 *    partida; como manda la FIBA, como mucho un nacionalizado). Los «jugadores de formación» extranjeros siguen yendo con
 *    su país de origen.
 *  - Países que juegan: los que tienen al menos 8 jugadores en activo con club. Fuerza = media de sus 8 mejores.
 *  - Parones de noviembre y febrero (clasificación): cada país juega 2 partidos (ida y vuelta) contra un rival de nivel
 *    parecido (se emparejan por fuerza, de dos en dos).
 *  - Verano: Mundial en los años que dan resto 3 al dividir entre 4 (2027, 2031…), Juegos Olímpicos con resto 0 (2028) y
 *    EuroBasket con resto 1 (2029); con resto 2 no hay torneo. Juegan los 16 más fuertes (12 en los Juegos; en el
 *    EuroBasket, solo europeos): grupos de 4 (liga a una vuelta), cuartos con los 2 primeros de cada grupo (en los
 *    Juegos, más los 2 mejores terceros), semifinales, final y tercer puesto.
 *  - Quien juega el torneo empieza la temporada con +0,15 de cansancio y un 3 % de lesión leve.
 *  - Se guardan los partidos (nt_game) y las estadísticas de cada jugador (nt_box).
 */
import { type Db } from './schema';
import { ATTR_KEYS, type Attrs, type Pos } from './attributes';
import { type EnginePlayer, type EngineTeam, BOX_FIELDS, simulateGame } from './engine';
import { COUNTRY_LABEL } from './names';
import { Rng, mixSeed } from './rng';
import { getSetting } from './schema';
import { clutchOf } from './personality';
import { addNews } from './market';

const EUROPE = new Set(['ES', 'RS', 'LT', 'FR', 'IT', 'GR', 'TR', 'IL', 'DE', 'SI', 'HR', 'ME', 'PT', 'LV', 'GE', 'PL', 'CZ', 'UA', 'FI', 'BA', 'SE', 'NL', 'MK', 'BG', 'GB', 'HU', 'RO', 'NO', 'IS', 'EE', 'SK', 'BE', 'AZ', 'AM', 'AT', 'CH', 'DK', 'IE']);
const F = Object.fromEntries(BOX_FIELDS.map((f, i) => [f, i])) as Record<(typeof BOX_FIELDS)[number], number>;
export const nationName = (code: string) => COUNTRY_LABEL[code] ?? code;

export function summerEvent(year: number): { key: 'mundial' | 'jjoo' | 'eurobasket'; name: string; teams: number } | null {
  const r = ((year % 4) + 4) % 4;
  return r === 3 ? { key: 'mundial', name: `Mundial ${year}`, teams: 16 } : r === 0 ? { key: 'jjoo', name: `Juegos Olímpicos ${year}`, teams: 12 } : r === 1 ? { key: 'eurobasket', name: `EuroBasket ${year}`, teams: 16 } : null;
}

type Row = Record<string, number | string | null>;
interface NT { code: string; strength: number; rows: Row[] }

function squads(db: Db, season: number): NT[] {
  const natz = JSON.parse(getSetting(db, 'natz') ?? '{}') as Record<number, string>;
  const rows = db.rows<Row>(
    `SELECT p.id, p.name, p.club_id, p.birth_year, p.nationality, p.pos1, p.pos2, p.height_cm, p.wingspan_cm, p.morale, p.traits, a.* FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ?
     WHERE p.retired = 0 AND p.youth = 0 AND p.club_id IS NOT NULL AND p.injury_games = 0 ORDER BY a.ovr DESC`,
    [season],
  );
  const by = new Map<string, Row[]>();
  const natzIn = new Map<string, number>();
  for (const r of rows) {
    const id = Number(r.id);
    const code = natz[id] ?? String(r.nationality).split('+')[0]!;
    const l = by.get(code) ?? [];
    if (l.length >= 12) continue;
    if (natz[id]) {
      if ((natzIn.get(code) ?? 0) >= 1) continue;
      natzIn.set(code, 1);
    }
    l.push(r);
    by.set(code, l);
  }
  return [...by.entries()]
    .filter(([code, l]) => l.length >= 8 && code !== 'EXT' && code !== 'UE' && code !== '?')
    .map(([code, l]) => ({ code, rows: l, strength: l.slice(0, 8).reduce((s, r) => s + Number(r.ovr), 0) / 8 }))
    .sort((a, b) => b.strength - a.strength);
}

function team(nt: NT): EngineTeam {
  return {
    clubId: -1,
    chemistry: 50,
    crowd: 0,
    players: nt.rows.map<EnginePlayer>((r) => ({
      id: Number(r.id),
      pos1: r.pos1 as Pos,
      pos2: (r.pos2 as Pos | null) ?? null,
      height_cm: Number(r.height_cm),
      wingspan_cm: r.wingspan_cm ? Number(r.wingspan_cm) : undefined,
      morale: 70,
      attrs: Object.fromEntries(ATTR_KEYS.map((k) => [k, Number(r[k])])) as Attrs,
      clutchTrait: clutchOf(r.traits as string | null),
    })),
  };
}

function play(db: Db, season: number, tag: string, stage: string, a: NT, b: NT, seed: number): { winner: NT; loser: NT; score: [number, number] } {
  const res = simulateGame(team(a), team(b), seed);
  const cur = db.rows<{ m: number | null }>('SELECT MAX(id) AS m FROM nt_game')[0]?.m ?? 0;
  const gid = Number(cur) + 1;
  db.exec('INSERT INTO nt_game (id, season, tag, stage, home, away, home_pts, away_pts) VALUES (?,?,?,?,?,?,?,?)', [gid, season, tag, stage, a.code, b.code, res.score[0], res.score[1]]);
  for (const [pid, bx] of res.box) {
    if (!bx[F.sec]) continue;
    const side = res.side.get(pid) ?? 0;
    const reb = bx[F.orb]! + bx[F.drb]!;
    const fga = bx[F.fga2]! + bx[F.fga3]!;
    const fgm = bx[F.fgm2]! + bx[F.fgm3]!;
    const pir = bx[F.pts]! + reb + bx[F.ast]! + bx[F.stl]! + bx[F.blk]! + bx[F.fd]! - (fga - fgm) - (bx[F.fta]! - bx[F.ftm]!) - bx[F.tov]! - bx[F.blka]! - bx[F.pf]!;
    db.exec('INSERT OR REPLACE INTO nt_box (game_id, player_id, nation, min, pts, reb, ast, pir) VALUES (?,?,?,?,?,?,?,?)', [gid, pid, side === 0 ? a.code : b.code, Math.round(bx[F.sec]! / 6) / 10, bx[F.pts]!, reb, bx[F.ast]!, pir]);
  }
  return res.score[0] > res.score[1] ? { winner: a, loser: b, score: res.score } : { winner: b, loser: a, score: res.score };
}

/** Parón de selecciones de la temporada (clasificación): 2 partidos por país. */
export function qualifierWindow(db: Db, season: number, tag: string, seed: number, userClub: number | null): string[] {
  const nts = squads(db, season);
  const rng = new Rng(mixSeed(seed, season * 17 + tag.length * 131));
  const ev: string[] = [];
  for (let i = 0; i + 1 < nts.length; i += 2) {
    const a = nts[i]!;
    const b = nts[i + 1]!;
    play(db, season, tag, 'clasificación', a, b, rng.int(1, 2 ** 30));
    play(db, season, tag, 'clasificación', b, a, rng.int(1, 2 ** 30));
  }
  if (userClub) ev.push(...userLines(db, season, tag, userClub));
  return ev;
}

/** Torneo de verano (si toca). Se juega al empezar la temporada `season` (verano del año `season`). */
export function summerTournament(db: Db, season: number, seed: number, userClub: number | null, attrSeason = season): string[] {
  const evDef = summerEvent(season);
  if (!evDef) return [];
  const all = squads(db, attrSeason);
  const pool = (evDef.key === 'eurobasket' ? all.filter((n) => EUROPE.has(n.code)) : all).slice(0, evDef.teams);
  if (pool.length < 8) return [];
  const rng = new Rng(mixSeed(seed, season * 977));
  const tag = evDef.key;
  // Grupos de 4 por bombos (los más fuertes repartidos).
  const nG = pool.length / 4;
  const groups: NT[][] = Array.from({ length: nG }, () => []);
  for (let pot = 0; pot < 4; pot++) {
    const drum = rng.shuffle(pool.slice(pot * nG, pot * nG + nG));
    drum.forEach((n, g) => groups[g]!.push(n));
  }
  const table = new Map<string, { w: number; diff: number }>();
  for (const g of groups) {
    for (let i = 0; i < g.length; i++) for (let j = i + 1; j < g.length; j++) {
      const r = play(db, season, tag, 'grupos', g[i]!, g[j]!, rng.int(1, 2 ** 30));
      const tw = table.get(r.winner.code) ?? { w: 0, diff: 0 };
      const tl = table.get(r.loser.code) ?? { w: 0, diff: 0 };
      const d = Math.abs(r.score[0] - r.score[1]);
      table.set(r.winner.code, { w: tw.w + 1, diff: tw.diff + d });
      table.set(r.loser.code, { w: tl.w, diff: tl.diff - d });
    }
  }
  const rank = (l: NT[]) => [...l].sort((a, b) => (table.get(b.code)!.w - table.get(a.code)!.w) || (table.get(b.code)!.diff - table.get(a.code)!.diff));
  const ranked = groups.map(rank);
  let q: NT[] = ranked.flatMap((g) => g.slice(0, 2));
  if (q.length < 8) q = [...q, ...rank(ranked.map((g) => g[2]!)).slice(0, 8 - q.length)];
  // Cuartos: 1º contra 8º, etc. (por resultados de grupo).
  const seeded = rank(q);
  const qf = [0, 1, 2, 3].map((k) => play(db, season, tag, 'cuartos', seeded[k]!, seeded[7 - k]!, rng.int(1, 2 ** 30)).winner);
  const sf = [play(db, season, tag, 'semifinal', qf[0]!, qf[3]!, rng.int(1, 2 ** 30)), play(db, season, tag, 'semifinal', qf[1]!, qf[2]!, rng.int(1, 2 ** 30))];
  const fin = play(db, season, tag, 'final', sf[0]!.winner, sf[1]!.winner, rng.int(1, 2 ** 30));
  const bronze = play(db, season, tag, 'tercer puesto', sf[0]!.loser, sf[1]!.loser, rng.int(1, 2 ** 30));
  const podium = [fin.winner.code, fin.loser.code, bronze.winner.code];
  // MVP: el de más valoración por partido entre los de las 4 semifinalistas.
  const mvp = db.rows<{ player_id: number; name: string; nation: string; v: number }>(
    `SELECT b.player_id, p.name, b.nation, AVG(b.pir) AS v FROM nt_box b JOIN nt_game g ON g.id = b.game_id JOIN player p ON p.id = b.player_id
     WHERE g.season = ? AND g.tag = ? AND b.nation IN (?,?,?,?) GROUP BY b.player_id ORDER BY v DESC LIMIT 1`,
    [season, tag, ...[sf[0]!.winner.code, sf[0]!.loser.code, sf[1]!.winner.code, sf[1]!.loser.code]],
  )[0];
  const ev = [`${evDef.name}: oro para ${nationName(podium[0]!)} (${fin.score[0]}-${fin.score[1]} en la final contra ${nationName(fin.loser.code)}), plata para ${nationName(podium[1]!)} y bronce para ${nationName(podium[2]!)}.${mvp ? ` MVP: ${mvp.name} (${nationName(mvp.nation)}).` : ''}`];
  addNews(db, 'prensa', ev[0]!, null);
  // Cansancio y lesiones leves de los que han jugado el torneo.
  const played = db.rows<{ player_id: number }>(`SELECT DISTINCT b.player_id FROM nt_box b JOIN nt_game g ON g.id = b.game_id WHERE g.season = ? AND g.tag = ?`, [season, tag]).map((r) => r.player_id);
  for (const pid of played) {
    db.exec('UPDATE player SET fatigue = MIN(1, fatigue + 0.15) WHERE id = ?', [pid]);
    if (rng.chance(0.03)) db.exec("UPDATE player SET injury_games = MAX(injury_games, ?), injury = COALESCE(injury, 'Lesión con la selección') WHERE id = ?", [rng.int(1, 3), pid]);
  }
  // Medallas: moral para los que la ganan.
  for (const [k, code] of podium.entries()) db.exec(`UPDATE player SET morale = MIN(100, morale + ?) WHERE id IN (SELECT DISTINCT b.player_id FROM nt_box b JOIN nt_game g ON g.id = b.game_id WHERE g.season = ? AND g.tag = ? AND b.nation = ?)`, [8 - 2 * k, season, tag, code]);
  if (userClub) ev.push(...userLines(db, season, tag, userClub, evDef.name, podium));
  return ev;
}

/** Cómo les ha ido a tus jugadores con su selección. */
function userLines(db: Db, season: number, tag: string, userClub: number, label?: string, podium?: string[]): string[] {
  const rows = db.rows<{ player_id: number; name: string; nation: string; g: number; pts: number; pir: number }>(
    `SELECT b.player_id, p.name, b.nation, COUNT(*) AS g, AVG(b.pts) AS pts, AVG(b.pir) AS pir FROM nt_box b JOIN nt_game g ON g.id = b.game_id JOIN player p ON p.id = b.player_id
     WHERE g.season = ? AND g.tag = ? AND p.club_id = ? GROUP BY b.player_id ORDER BY pir DESC`,
    [season, tag, userClub],
  );
  if (!rows.length) return [];
  const medal = (code: string) => (podium ? (podium[0] === code ? ', oro' : podium[1] === code ? ', plata' : podium[2] === code ? ', bronce' : '') : '');
  const txt = `${label ? `${label}` : 'Parón de selecciones'}: ${rows.map((r) => `${r.name} (${nationName(r.nation)}${medal(r.nation)}) ${r.pts.toFixed(1).replace('.', ',')} pts en ${r.g} ${r.g === 1 ? 'partido' : 'partidos'}`).join('; ')}.`;
  addNews(db, 'club', `${txt}`, userClub);
  return [txt];
}

/** Para la pantalla de selecciones: torneos y parones jugados, con sus partidos. */
export function nationalOverview(db: Db, userClub: number | null) {
  const games = db.rows<{ id: number; season: number; tag: string; stage: string; home: string; away: string; home_pts: number; away_pts: number }>('SELECT * FROM nt_game ORDER BY id DESC LIMIT 400');
  const events = [...new Map(games.map((g) => [`${g.season}|${g.tag}`, { season: g.season, tag: g.tag }])).values()];
  const label = (season: number, tag: string) => (tag === 'mundial' || tag === 'jjoo' || tag === 'eurobasket' ? summerEvent(season)!.name : `Clasificación · parón ${tag === 'fiba1' ? 'de noviembre' : tag === 'fiba2' ? 'de febrero' : tag} ${season}-${String(season + 1).slice(2)}`);
  const mine = userClub
    ? db.rows<{ player_id: number; name: string; nation: string; g: number; pts: number; reb: number; ast: number }>(
      `SELECT b.player_id, p.name, b.nation, COUNT(*) AS g, AVG(b.pts) AS pts, AVG(b.reb) AS reb, AVG(b.ast) AS ast FROM nt_box b JOIN player p ON p.id = b.player_id
       WHERE p.club_id = ? GROUP BY b.player_id ORDER BY g DESC`,
      [userClub],
    )
    : [];
  return {
    events: events.map((e) => ({ ...e, name: label(e.season, e.tag), games: games.filter((g) => g.season === e.season && g.tag === e.tag).reverse().map((g) => ({ ...g, homeName: nationName(g.home), awayName: nationName(g.away) })) })),
    mine: mine.map((m) => ({ ...m, nationName: nationName(m.nation) })),
    next: summerEvent((db.rows<{ s: number }>('SELECT game_season AS s FROM universe')[0]?.s ?? 2026) + 1),
  };
}

/** Para la ficha: partidos con su selección. */
export function playerNational(db: Db, pid: number) {
  const r = db.rows<{ nation: string; g: number; pts: number; reb: number; ast: number }>('SELECT nation, COUNT(*) AS g, AVG(pts) AS pts, AVG(reb) AS reb, AVG(ast) AS ast FROM nt_box WHERE player_id = ? GROUP BY nation ORDER BY g DESC LIMIT 1', [pid])[0];
  if (!r) return null;
  const medals = db.rows<{ season: number; tag: string; stage: string; won: number }>(
    `SELECT g.season, g.tag, g.stage, CASE WHEN (g.home = b.nation AND g.home_pts > g.away_pts) OR (g.away = b.nation AND g.away_pts > g.home_pts) THEN 1 ELSE 0 END AS won
     FROM nt_box b JOIN nt_game g ON g.id = b.game_id WHERE b.player_id = ? AND g.stage IN ('final', 'tercer puesto')`,
    [pid],
  ).map((m) => `${m.stage === 'final' ? (m.won ? 'Oro' : 'Plata') : m.won ? 'Bronce' : ''} ${summerEvent(m.season)?.name ?? m.season}`).filter((x) => !x.startsWith(' '));
  // v0.23: por torneo o parón, con lo que hizo su selección.
  const evs = db.rows<{ season: number; tag: string; g: number; pts: number; reb: number; ast: number }>(
    `SELECT g.season, g.tag, COUNT(*) AS g, AVG(b.pts) AS pts, AVG(b.reb) AS reb, AVG(b.ast) AS ast FROM nt_box b JOIN nt_game g ON g.id = b.game_id
     WHERE b.player_id = ? GROUP BY g.season, g.tag ORDER BY MIN(g.id) DESC`,
    [pid],
  );
  const events = evs.map((e) => {
    const big = e.tag === 'mundial' || e.tag === 'jjoo' || e.tag === 'eurobasket';
    const name = big ? summerEvent(e.season)?.name ?? e.tag : `Clasificación (${e.tag === 'fiba1' ? 'noviembre' : 'febrero'} ${e.season})`;
    let result = '';
    if (big) {
      const last = db.rows<{ stage: string; won: number }>(
        `SELECT g.stage, CASE WHEN (g.home = ? AND g.home_pts > g.away_pts) OR (g.away = ? AND g.away_pts > g.home_pts) THEN 1 ELSE 0 END AS won FROM nt_game g
         WHERE g.season = ? AND g.tag = ? AND (g.home = ? OR g.away = ?) ORDER BY g.id DESC LIMIT 1`,
        [r.nation, r.nation, e.season, e.tag, r.nation, r.nation],
      )[0];
      result = !last ? '' : last.stage === 'final' ? (last.won ? 'Oro' : 'Plata') : last.stage === 'tercer puesto' ? (last.won ? 'Bronce' : 'Cuarta') : last.stage === 'cuartos' ? 'Cuartos' : last.stage === 'grupos' ? 'Fase de grupos' : last.stage;
    } else {
      const w = db.rows<{ w: number; n: number }>(
        `SELECT SUM(CASE WHEN (g.home = ? AND g.home_pts > g.away_pts) OR (g.away = ? AND g.away_pts > g.home_pts) THEN 1 ELSE 0 END) AS w, COUNT(*) AS n FROM nt_game g WHERE g.season = ? AND g.tag = ? AND (g.home = ? OR g.away = ?)`,
        [r.nation, r.nation, e.season, e.tag, r.nation, r.nation],
      )[0];
      result = w ? `${w.w}-${w.n - w.w}` : '';
    }
    return { name, g: e.g, pts: e.pts, reb: e.reb, ast: e.ast, result };
  });
  return { ...r, nationName: nationName(r.nation), medals, events };
}

/**
 * v0.26: las selecciones por dentro: ranking por fuerza (media de sus 8 mejores), balance de partidos en la partida y
 * la convocatoria actual (los 12 que irían ahora, con el nacionalizado si lo hay).
 */
export function nationalTeams(db: Db) {
  const season = db.rows<{ s: number }>('SELECT game_season AS s FROM universe')[0]?.s ?? 2026;
  const natz = JSON.parse(getSetting(db, 'natz') ?? '{}') as Record<number, string>;
  const rec = new Map<string, { w: number; l: number }>();
  for (const g of db.rows<{ home: string; away: string; home_pts: number; away_pts: number }>('SELECT home, away, home_pts, away_pts FROM nt_game')) {
    const h = rec.get(g.home) ?? { w: 0, l: 0 }, a = rec.get(g.away) ?? { w: 0, l: 0 };
    if (g.home_pts > g.away_pts) { h.w++; a.l++; } else { a.w++; h.l++; }
    rec.set(g.home, h); rec.set(g.away, a);
  }
  const clubs = new Map(db.rows<{ id: number; short: string; name: string }>('SELECT id, short, name FROM club').map((c) => [c.id, c]));
  const medals = db.rows<{ season: number; tag: string; stage: string; home: string; away: string; home_pts: number; away_pts: number }>("SELECT season, tag, stage, home, away, home_pts, away_pts FROM nt_game WHERE stage IN ('final', 'tercer puesto')");
  return squads(db, season).map((nt, i) => ({
    code: nt.code, name: nationName(nt.code), rank: i + 1, strength: Math.round(nt.strength * 10) / 10,
    w: rec.get(nt.code)?.w ?? 0, l: rec.get(nt.code)?.l ?? 0,
    medals: medals.filter((m) => m.home === nt.code || m.away === nt.code).map((m) => {
      const won = (m.home === nt.code) === (m.home_pts > m.away_pts);
      return `${m.stage === 'final' ? (won ? 'Oro' : 'Plata') : won ? 'Bronce' : ''} ${summerEvent(m.season)?.name ?? m.season}`;
    }).filter((x) => !x.startsWith(' ')),
    players: nt.rows.map((r) => {
      const c = clubs.get(Number(r.club_id));
      return { id: Number(r.id), name: String(r.name), age: season - Number(r.birth_year), pos1: String(r.pos1), ovr: Number(r.ovr), natz: !!natz[Number(r.id)], club: c?.name ?? '' };
    }),
  }));
}
