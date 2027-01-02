/**
 * v0.43: rivalidades y ambiente. Cada pareja de clubes tiene un «calor»: el de siempre (derbis y clásicos conocidos) más el que
 * nace en la partida (eliminatorias, finales apretadas y jugadores que se van al rival), que se enfría un 30 % cada verano.
 * De ahí salen el público de cada partido, el empuje en casa y lo que se juega la afición.
 */
import type { Db } from './schema';
import { addNews } from './market';
import { arenaCapacity, arenaOf, ARENA_SEATS, crowdBoost, gateAdjust } from './organization';

type D = [string, string, 1 | 2 | 3, string];
const cat = 'Derbi catalán', gal = 'Derbi gallego', and = 'Derbi andaluz', vec = 'Duelo de vecinos', mad = 'Derbi madrileño', est = 'Derbi de Estambul';
/** Rivalidades de siempre, por el código del club. 3 = la mayor. Las de nivel 1 son solo de cercanía. */
export const DERBIES: D[] = [
  ['RMA', 'FCB', 3, 'El Clásico'], ['RMA', 'EST', 3, mad], ['RMA', 'FUE', 2, mad], ['EST', 'FUE', 2, mad],
  ['FCB', 'JOV', 3, cat], ['FCB', 'MAN', 2, cat], ['FCB', 'GIR', 2, cat], ['JOV', 'MAN', 2, cat], ['JOV', 'GIR', 2, cat], ['MAN', 'GIR', 2, cat],
  ['ILE', 'MAN', 1, cat], ['ILE', 'GIR', 1, cat], ['ILE', 'JOV', 1, cat], ['ILE', 'FCB', 1, cat], ['ILE', 'AND', 1, vec], ['ZAR', 'ILE', 1, vec],
  ['BAS', 'BLB', 3, 'Derbi vasco'], ['BAS', 'GBC', 2, 'Derbi vasco'], ['BLB', 'GBC', 2, 'Derbi vasco'], ['GCA', 'CAN', 3, 'Derbi canario'],
  ['UNI', 'GRA', 2, and], ['UNI', 'COT', 2, and], ['UNI', 'C87', 2, and], ['GRA', 'COT', 2, and], ['GRA', 'C87', 2, and], ['COT', 'C87', 2, and],
  ['BRE', 'OBR', 3, gal], ['COR', 'OBR', 3, gal], ['BRE', 'COR', 3, gal], ['OUR', 'BRE', 2, gal], ['OUR', 'OBR', 2, gal], ['OUR', 'COR', 2, gal],
  ['BUR', 'TIZ', 3, 'Derbi burgalés'], ['BUR', 'PAL', 2, 'Derbi castellano'], ['TIZ', 'PAL', 2, 'Derbi castellano'], ['PAL', 'ZAM', 2, 'Derbi castellano'], ['BUR', 'ZAM', 1, vec], ['TIZ', 'ZAM', 1, vec],
  ['PMB', 'FIB', 3, 'Derbi mallorquín'], ['MEN', 'PMB', 2, 'Derbi balear'], ['MEN', 'FIB', 2, 'Derbi balear'], ['VBC', 'ALI', 2, 'Derbi valenciano'],
  ['MUR', 'ALI', 1, vec], ['MUR', 'ALB', 1, vec], ['CTB', 'BLB', 1, vec], ['CTB', 'OVI', 1, vec],
  ['PAO', 'OLY', 3, 'Derbi de Atenas'], ['AEK', 'PAO', 2, 'Derbi de Atenas'], ['AEK', 'OLY', 2, 'Derbi de Atenas'], ['PAK', 'ARS', 3, 'Derbi de Salónica'],
  ['FEN', 'GAL', 3, est], ['FEN', 'BJK', 3, est], ['GAL', 'BJK', 3, est], ['FEN', 'EFS', 3, est], ['EFS', 'GAL', 2, est], ['EFS', 'BJK', 2, est],
  ['PAR', 'CZV', 3, 'Derbi de Belgrado'], ['ZAL', 'RYT', 3, 'Clásico lituano'], ['ZAL', 'WOL', 2, 'Duelo lituano'], ['RYT', 'WOL', 2, 'Derbi de Vilna'],
  ['MTA', 'HTA', 3, 'Derbi de Tel Aviv'], ['HJE', 'HTA', 2, 'Clásico israelí'], ['HJE', 'MTA', 2, 'Clásico israelí'], ['MIL', 'VIR', 3, 'Clásico italiano'],
  ['BAY', 'BER', 3, 'Clásico alemán'], ['ASV', 'MON', 2, 'Clásico francés'], ['ASV', 'LIM', 2, 'Clásico francés'], ['PAB', 'NAN', 2, 'Derbi de París'], ['PAB', 'M92', 2, 'Derbi de París'], ['FCP', 'BEN', 3, 'Clásico portugués'],
];
const KEY = new Map(DERBIES.map((d) => [[d[0], d[1]].sort().join('|'), d]));
const cl = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));

export interface Rivalry { level: 0 | 1 | 2 | 3; label: string | null; /** Lo último que la encendió en la partida. */ why: string | null; heat: number }
export const RIVAL_NAME = ['', 'Duelo picado', 'Rivalidad fuerte', 'Gran rivalidad'] as const;
export function rivalryOf(db: Db, a: number, b: number): Rivalry {
  const s = db.rows<{ id: number; short: string }>('SELECT id, short FROM club WHERE id IN (?, ?)', [a, b]);
  const base = s.length === 2 ? KEY.get(s.map((x) => x.short).sort().join('|')) : undefined;
  const r = db.rows<{ heat: number; why: string | null }>('SELECT heat, why FROM rivalry WHERE a = ? AND b = ?', [Math.min(a, b), Math.max(a, b)])[0];
  const heat = (base?.[2] ?? 0) + (r?.heat ?? 0);
  const level = (heat >= 2.8 ? 3 : heat >= 1.8 ? 2 : heat >= 0.95 ? 1 : 0) as Rivalry['level'];
  return { level, label: level ? base?.[3] ?? RIVAL_NAME[level] : null, why: r?.why ?? null, heat };
}
export function addHeat(db: Db, a: number | null, b: number | null, x: number, why: string): void {
  if (!a || !b || a === b) return;
  db.exec('INSERT INTO rivalry (a, b, heat, why) VALUES (?,?,?,?) ON CONFLICT(a, b) DO UPDATE SET heat = MIN(3, heat + excluded.heat), why = excluded.why', [Math.min(a, b), Math.max(a, b), x, why]);
}

/** Gente de más que quiere entrar por la rivalidad, en proporción a un pabellón normal. */
const PULL = [0, 0.07, 0.16, 0.26] as const;
const formOf = (db: Db, id: number, season: number): number => {
  const xs = db.rows<{ w: number }>("SELECT CASE WHEN home_id = ? THEN home_pts > away_pts ELSE away_pts > home_pts END AS w FROM game WHERE season = ? AND status = 'jugado' AND (home_id = ? OR away_id = ?) ORDER BY day DESC, id DESC LIMIT 5", [id, season, id, id]);
  return xs.length >= 3 ? xs.reduce((a, x) => a + Number(x.w), 0) / xs.length - 0.5 : 0;
};
/** Lo que el rival, la racha y la rivalidad suman a la demanda de entradas de un partido. */
export function pullOf(db: Db, season: number, homeId: number, awayId: number, awayRep: number): number {
  return 0.12 * ((awayRep - 66) / 30) + 0.12 * formOf(db, homeId, season) + PULL[rivalryOf(db, homeId, awayId).level];
}
export interface Crowd { people: number; seats: number; pct: number; rivalry: Rivalry; /** Ventaja extra en casa (logit). */ push: number }
/** El público de un partido: cuántos van y cuánto empujan. */
export function crowdOf(db: Db, season: number, g: { id?: number; home_id: number; away_id: number; stage?: string }, winPct: number): Crowd {
  const c = db.rows<{ id: number; reputation: number }>('SELECT id, reputation FROM club WHERE id IN (?, ?)', [g.home_id, g.away_id]);
  const rep = (id: number) => c.find((x) => x.id === id)?.reputation ?? 60;
  const arena = arenaOf(db, g.home_id);
  const big = g.stage && g.stage !== 'regular' && g.stage !== 'grupos' ? 0.25 : 0;
  const rivalry = rivalryOf(db, g.home_id, g.away_id);
  const base = cl(0.5 + (0.2 * (rep(g.home_id) - 60)) / 30 + 0.35 * (winPct - 0.5) + pullOf(db, season, g.home_id, g.away_id, rep(g.away_id)) + big, 0.3, 1.9);
  const { fill } = gateAdjust(arena, base);
  const pct = cl(fill / arenaCapacity(arena.arena), 0.15, 1);
  const seats = ARENA_SEATS[arena.arena] ?? 5_000;
  // Un pellizco distinto en cada partido (siempre el mismo para el mismo partido): nadie mete 4.000 justos dos veces.
  const n = (((g.id ?? g.home_id * 31 + g.away_id) * 7919) % 1000) / 1000 - 0.5;
  const people = pct >= 0.985 ? seats : Math.round(seats * cl(pct + 0.05 * n, 0.1, 0.99));
  return { people, seats, pct: people / seats, rivalry, push: cl(crowdBoost(arena.fans) + 0.05 * (pct - 0.55) + 0.006 * rivalry.level, -0.035, 0.055) };
}

/** Después del partido: calienta la rivalidad si fue de verdad, y un derbi se celebra o se sufre más. */
export function afterRivalGame(db: Db, g: { id: number; home_id: number; away_id: number; stage: string; series_id?: number | null }, score: [number, number], ot: number, userClub: number | null): string | null {
  const win = score[0] > score[1] ? g.home_id : g.away_id, lose = win === g.home_id ? g.away_id : g.home_id;
  const r = rivalryOf(db, win, lose);
  if (r.level) {
    db.exec('UPDATE club SET fans = MIN(100, fans + ?) WHERE id = ?', [0.8 * r.level, win]);
    db.exec('UPDATE club SET fans = MAX(0, fans - ?) WHERE id = ?', [0.6 * r.level, lose]);
    db.exec('UPDATE player SET morale = MIN(90, morale + ?) WHERE club_id = ? AND retired = 0', [r.level, win]);
    db.exec('UPDATE player SET morale = MAX(25, morale - ?) WHERE club_id = ? AND retired = 0', [Math.max(1, r.level - 1), lose]);
  }
  const close = Math.abs(score[0] - score[1]) <= 3 || ot > 0;
  if (close && (r.level || g.stage !== 'regular')) addHeat(db, win, lose, 0.15, ot ? 'un partido en la prórroga' : 'un final apretado');
  if (r.level >= 2 && userClub && (win === userClub || lose === userClub)) {
    const rival = db.rows<{ name: string }>('SELECT name FROM club WHERE id = ?', [win === userClub ? lose : win])[0]!.name;
    const t = win === userClub ? `${r.label}: ganas a ${rival} (${Math.max(...score)}-${Math.min(...score)}) y la afición lo celebra.` : `${r.label}: pierdes con ${rival} (${Math.min(...score)}-${Math.max(...score)}) y escuece en la grada.`;
    addNews(db, 'aficion', t, userClub);
    return t;
  }
  return null;
}
/** Una eliminatoria decidida deja cuentas pendientes: más si fue la final o llegó al último partido. */
export function seriesHeat(db: Db, s: { high_id: number; low_id: number; best_of: number; round: number; competition_id: number }, hw: number, lw: number): void {
  const full = s.best_of > 1 && Math.min(hw, lw) === Math.ceil(s.best_of / 2) - 1;
  const comp = s.competition_id === 1 ? 'los playoffs' : s.competition_id === 3 ? 'la Copa' : 'Europa';
  addHeat(db, s.high_id, s.low_id, (s.round >= 3 ? 1 : 0.55) + (full ? 0.35 : 0), s.round >= 3 ? `una final de ${comp === 'los playoffs' ? 'Liga' : comp === 'la Copa' ? 'Copa' : 'Europa'}` : `una eliminatoria de ${comp}`);
}
/** Fichajes entre clubes que se ven las caras: quitarle a uno bueno al otro enciende la rivalidad. Se mira lo nuevo desde la última vez. */
export function transferHeat(db: Db): void {
  const from = Number(db.rows<{ value: string }>("SELECT value FROM settings WHERE key = 'riv.scan'")[0]?.value ?? -1);
  const top = Number(db.rows<{ m: number | null }>('SELECT MAX(id) AS m FROM transfer')[0]?.m ?? 0);
  if (from >= 0) {
    for (const t of db.rows<{ a: number; b: number; name: string; ovr: number; kind: string }>(
      `SELECT t.from_club AS a, t.to_club AS b, p.name, x.ovr, t.kind FROM transfer t JOIN player p ON p.id = t.player_id JOIN player_attributes x ON x.player_id = p.id AND x.season = (SELECT game_season FROM universe)
       JOIN club c ON c.id = t.from_club JOIN club d ON d.id = t.to_club
       WHERE t.id > ? AND t.kind IN ('clausula', 'traspaso', 'libre') AND c.competition_id = d.competition_id AND c.competition_id IN (1, 2) AND x.ovr >= 70`, [from])) {
      addHeat(db, t.a, t.b, t.kind === 'clausula' ? 0.7 : 0.35, `el fichaje de ${t.name}`);
    }
  }
  db.exec("INSERT INTO settings (key, value) VALUES ('riv.scan', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", [String(top)]);
}
export function coolRivalries(db: Db): void {
  transferHeat(db);
  db.exec('UPDATE rivalry SET heat = heat * 0.7');
  db.exec('DELETE FROM rivalry WHERE heat < 0.2');
}

/** Los rivales de un club, con el balance en la partida (para su historia). */
export function rivalsOf(db: Db, clubId: number): { id: number; name: string; level: number; label: string; why: string | null; w: number; l: number }[] {
  const me = db.rows<{ short: string }>('SELECT short FROM club WHERE id = ?', [clubId])[0];
  if (!me) return [];
  const ids = new Set<number>(db.rows<{ id: number }>('SELECT CASE WHEN a = ? THEN b ELSE a END AS id FROM rivalry WHERE (a = ? OR b = ?) AND heat >= 0.5', [clubId, clubId, clubId]).map((x) => x.id));
  const codes = DERBIES.filter((d) => d[0] === me.short || d[1] === me.short).map((d) => (d[0] === me.short ? d[1] : d[0]));
  if (codes.length) for (const x of db.rows<{ id: number }>(`SELECT id FROM club WHERE short IN (${codes.map(() => '?').join(',')}) AND (competition_id IS NULL OR competition_id <= 11)`, codes)) ids.add(x.id);
  const out = [...ids].map((id) => {
    const r = rivalryOf(db, clubId, id);
    const n = db.rows<{ name: string; w: number | null; n: number }>(
      "SELECT (SELECT name FROM club WHERE id = ?) AS name, SUM(CASE WHEN home_id = ? THEN home_pts > away_pts ELSE away_pts > home_pts END) AS w, COUNT(*) AS n FROM game WHERE status = 'jugado' AND ((home_id = ? AND away_id = ?) OR (home_id = ? AND away_id = ?))",
      [id, clubId, clubId, id, id, clubId])[0]!;
    return { id, name: n.name, level: r.level, label: r.label ?? '', why: r.why, w: Number(n.w ?? 0), l: Number(n.n) - Number(n.w ?? 0), heat: r.heat };
  });
  return out.filter((x) => x.level).sort((a, b) => b.heat - a.heat).slice(0, 8);
}
