/**
 * Prensa (v0.10): crónica de cada partido tuyo y titulares de cada jornada de la ACB.
 * Todo sale de los datos de la partida (resultados, estadísticas, clasificación, rachas); los textos se eligen
 * entre varias plantillas con una semilla fija por partido, así no se repiten siempre igual.
 * Se guarda en la tabla news con club_id NULL (no entra en la bandeja) y kind 'cronica' o 'prensa'.
 */
import { inflateSync, strFromU8 } from 'fflate';
import type { Db } from './schema';
import { EV } from './engine';
import { Rng } from './rng';
import { getUniverse, standings } from './season';
import { leagueRoundPlayed } from './calendar';

type Box = { player_id: number; club_id: number; pts: number; orb: number; drb: number; ast: number; stl: number; blk: number; tov: number; fgm2: number; fga2: number; fgm3: number; fga3: number; ftm: number; fta: number; pf: number; fd: number; blka: number };
const pir = (b: Box) => b.pts + b.orb + b.drb + b.ast + b.stl + b.blk + b.fd - (b.fga2 + b.fga3 - b.fgm2 - b.fgm3) - (b.fta - b.ftm) - b.tov - b.blka - b.pf;
const surname = (n: string) => n.split(' ').slice(-1)[0] ?? n;

let postDay: number | null = null;
function post(db: Db, kind: 'cronica' | 'prensa', text: string, action: Record<string, unknown> | null, playerId: number | null = null) {
  const u = getUniverse(db)!;
  db.exec('INSERT INTO news (season, day, club_id, player_id, kind, text, action, read) VALUES (?,?,NULL,?,?,?,?,1)', [u.game_season, postDay ?? u.game_day, playerId, kind, text, action ? JSON.stringify(action) : null]);
}

/** Mayor ventaja que llegó a tener cada equipo durante el partido (con el jugada a jugada guardado). */
function maxLeads(db: Db, gameId: number): [number, number] | null {
  const row = db.rows<{ data: Uint8Array }>('SELECT data FROM game_pbp WHERE game_id = ?', [gameId])[0];
  if (!row) return null;
  const ev = JSON.parse(strFromU8(inflateSync(row.data))) as number[][];
  const sc = [0, 0];
  const lead: [number, number] = [0, 0];
  for (const e of ev) {
    const pts = e[0] === EV.MADE ? Math.floor((e[6]! % 100) / 10) : e[0] === EV.FT_MADE ? 1 : 0;
    if (!pts) continue;
    sc[e[3]!]! += pts;
    lead[0] = Math.max(lead[0], sc[0]! - sc[1]!);
    lead[1] = Math.max(lead[1], sc[1]! - sc[0]!);
  }
  return lead;
}

/** Crónica de un partido (del usuario). */
export function gameChronicle(db: Db, gameId: number): string | null {
  const g = db.rows<{ id: number; home_id: number; away_id: number; home_pts: number; away_pts: number; ot: number; stage: string; competition_id: number; home: string; away: string }>(
    'SELECT g.id, g.home_id, g.away_id, g.home_pts, g.away_pts, g.ot, g.stage, g.competition_id, h.name AS home, a.name AS away FROM game g JOIN club h ON h.id = g.home_id JOIN club a ON a.id = g.away_id WHERE g.id = ?',
    [gameId],
  )[0];
  if (!g || g.home_pts === null) return null;
  const rng = new Rng(gameId * 7907 + 3);
  const homeWon = g.home_pts > g.away_pts;
  const [W, L, wp, lp] = homeWon ? [g.home, g.away, g.home_pts, g.away_pts] : [g.away, g.home, g.away_pts, g.home_pts];
  const m = wp - lp;
  const verb = g.ot ? rng.pick(['gana en la prórroga a', 'necesita la prórroga para tumbar a'])
    : m >= 20 ? rng.pick(['arrolla a', 'pasa por encima de', 'da un repaso a'])
    : m >= 10 ? rng.pick(['se impone con claridad a', 'gana con autoridad a', 'supera sin apuros a'])
    : m <= 3 ? rng.pick(['gana in extremis a', 'sufre hasta el final para ganar a', 'se lleva por la mínima el duelo ante'])
    : rng.pick(['vence a', 'gana a', 'derrota a']);
  const out: string[] = [`${W} ${verb} ${L} (${wp}-${lp})${g.stage === 'playoffs' ? ' en los playoffs' : g.stage === 'copa' ? ' en la Copa' : ''}.`];
  const box = db.rows<Box & { name: string }>(
    'SELECT b.*, p.name FROM game_player_box b JOIN player p ON p.id = b.player_id WHERE b.game_id = ?',
    [gameId],
  );
  const winId = homeWon ? g.home_id : g.away_id;
  const mvp = [...box].sort((a, b) => pir(b) - pir(a))[0];
  if (mvp) {
    const reb = mvp.orb + mvp.drb;
    out.push(`${rng.pick(['El mejor fue', 'Destacó', 'Brilló'])} ${mvp.name}: ${mvp.pts} puntos${reb >= 6 ? `, ${reb} rebotes` : ''}${mvp.ast >= 5 ? `, ${mvp.ast} asistencias` : ''} y ${pir(mvp)} de valoración${mvp.club_id === winId ? '' : ', aunque no le bastó'}.`);
  }
  const loserTop = box.filter((b) => b.club_id !== winId).sort((a, b) => b.pts - a.pts)[0];
  if (loserTop && loserTop !== mvp && loserTop.pts >= 15) out.push(`En ${L}, ${surname(loserTop.name)} se fue a ${loserTop.pts} puntos.`);
  const leads = maxLeads(db, gameId);
  if (leads) {
    const winnerSide = homeWon ? 0 : 1;
    const deficit = leads[1 - winnerSide]!;
    if (deficit >= 12) out.push(`${rng.pick(['Remontada', 'Gran reacción'])}: ${W} llegó a perder de ${deficit}.`);
    else if (leads[winnerSide]! >= 25) out.push(`La ventaja llegó a los ${leads[winnerSide]} puntos.`);
  }
  const threes = box.filter((b) => b.club_id === winId).reduce((a, b) => a + b.fgm3, 0);
  if (threes >= 14) out.push(`${W} anotó ${threes} triples.`);
  return out.join(' ');
}

/** Rachas actuales (victorias o derrotas seguidas) en la liga regular. */
function streaks(db: Db, season: number, comp: number): Map<number, number> {
  const out = new Map<number, number>();
  for (const g of db.rows<{ home_id: number; away_id: number; home_pts: number; away_pts: number }>(
    "SELECT home_id, away_id, home_pts, away_pts FROM game WHERE season = ? AND competition_id = ? AND stage = 'regular' AND status = 'jugado' ORDER BY day, id",
    [season, comp],
  )) {
    for (const [c, won] of [[g.home_id, g.home_pts > g.away_pts], [g.away_id, g.away_pts > g.home_pts]] as [number, boolean][]) {
      const s = out.get(c) ?? 0;
      out.set(c, won ? (s > 0 ? s + 1 : 1) : s < 0 ? s - 1 : -1);
    }
  }
  return out;
}

/**
 * Tras jugar un día: crónicas de los partidos del usuario y, si se ha cerrado una jornada de la ACB, los titulares.
 */
export function pressAfterDay(db: Db, season: number, day: number, userGames: number[], userClub: number | null): void {
  postDay = day;
  for (const id of userGames) {
    const t = gameChronicle(db, id);
    if (t) post(db, 'cronica', t, { type: 'game', id });
  }
  const acbToday = db.rows<{ id: number; round: number | null }>("SELECT id, round FROM game WHERE season = ? AND day = ? AND competition_id = 1 AND stage = 'regular' AND status = 'jugado'", [season, day]);
  if (!acbToday.length) return;
  const round = leagueRoundPlayed(db, season);
  const rng = new Rng(season * 1000 + round);
  const table = standings(db, season, 1);
  const names = new Map(table.map((r) => [r.club_id, r.name]));
  // 1. El líder.
  const lead = table[0]!;
  const prevLeader = db.rows<{ text: string }>("SELECT text FROM news WHERE kind = 'prensa' AND season = ? AND text LIKE '%líder%' ORDER BY id DESC LIMIT 1", [season])[0]?.text ?? '';
  post(db, 'prensa', prevLeader.includes(lead.name) ? `Jornada ${round}: ${lead.name} sigue líder (${lead.w}-${lead.l}).` : `Jornada ${round}: ${lead.name}, nuevo líder de la Liga ACB (${lead.w}-${lead.l}).`, { type: 'liga' });
  // 2. Actuación de la jornada.
  const ids = acbToday.map((g) => g.id).join(',');
  const best = db.rows<Box & { name: string; game_id: number }>(`SELECT b.*, p.name FROM game_player_box b JOIN player p ON p.id = b.player_id WHERE b.game_id IN (${ids})`)
    .sort((a, b) => pir(b) - pir(a))[0];
  if (best) post(db, 'prensa', `${rng.pick(['El MVP de la jornada', 'La actuación de la jornada', 'Exhibición'])}: ${best.name} (${names.get(best.club_id) ?? ''}) con ${best.pts} puntos, ${best.orb + best.drb} rebotes y ${pir(best)} de valoración.`, { type: 'game', id: best.game_id }, best.player_id);
  // 3. Sorpresa: el ganador estaba 8 puestos o más por debajo.
  const pos = new Map(table.map((r, i) => [r.club_id, i + 1]));
  for (const g of db.rows<{ id: number; home_id: number; away_id: number; home_pts: number; away_pts: number }>(`SELECT id, home_id, away_id, home_pts, away_pts FROM game WHERE id IN (${ids})`)) {
    const [w, l] = g.home_pts > g.away_pts ? [g.home_id, g.away_id] : [g.away_id, g.home_id];
    if ((pos.get(w) ?? 0) - (pos.get(l) ?? 0) >= 8) {
      post(db, 'prensa', `${rng.pick(['Campanada', 'Sorpresa', 'Golpe en la mesa'])}: ${names.get(w)} (${pos.get(w)}º) tumba a ${names.get(l)} (${pos.get(l)}º).`, { type: 'game', id: g.id });
      break;
    }
  }
  // 4. Rachas largas (5 o más), la del usuario siempre que llegue a 4.
  const st = streaks(db, season, 1);
  for (const [c, s] of [...st.entries()].sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).slice(0, 2)) {
    const min = c === userClub ? 4 : 5;
    if (s >= min) post(db, 'prensa', `${names.get(c)} encadena ${s} victorias seguidas.`, { type: 'club', id: c });
    else if (-s >= min) post(db, 'prensa', `Crisis en ${names.get(c)}: ${-s} derrotas seguidas.`, { type: 'club', id: c });
  }
}

/** Últimas noticias de prensa (titulares y crónicas). */
export function pressFeed(db: Db, limit = 30) {
  return db.rows<{ id: number; season: number; day: number; kind: string; text: string; action: string | null; player_id: number | null }>(
    "SELECT id, season, day, kind, text, action, player_id FROM news WHERE kind IN ('prensa', 'cronica') ORDER BY id DESC LIMIT ?",
    [limit],
  ).map((r) => ({ ...r, action: r.action ? (JSON.parse(r.action) as { type: string; id?: number }) : null }));
}
export function chronicleOf(db: Db, gameId: number): string | null {
  return db.rows<{ text: string }>("SELECT text FROM news WHERE kind = 'cronica' AND action = ?", [JSON.stringify({ type: 'game', id: gameId })])[0]?.text ?? gameChronicle(db, gameId);
}
