/**
 * v0.27: copas nacionales de las otras ligas, la Copa de la NBA y la Supercopa Endesa (simulación rápida: solo
 * resultados), y sedes que van rotando (también la de la Copa del Rey).
 *
 *  - Supercopa Endesa: al empezar la temporada; campeón de la ACB, campeón de la Copa, la sede y el mejor de la liga
 *    que falte (de la temporada anterior). Semifinales y final.
 *  - Copa de Francia, Coppa Italia (Final Eight), BBL-Pokal (Top Four), Copa de Turquía y Copa de Grecia: los 8
 *    primeros (o 4) de su liga a mediados de febrero; cuartos, semifinales y final en tres días en la sede.
 *  - Copa de la NBA: los 8 mejores de la NBA a principios de diciembre; cuartos, semifinales y final.
 * Sede: un club de esa liga que no la haya tenido en las últimas temporadas (el de más afición tiene algo más de
 * opciones). La sede se lleva 250.000 € de la organización.
 */
import { type Db, getSetting, setSetting, cashReason } from './schema';
import { getUniverse, standings } from './season';
import { LEAGUE_BY_ID, NBA, loadFastTeams, playFast } from './leagues';
import { dateOfDay } from './calendar';
import { addNews } from './market';
import { Rng, mixSeed } from './rng';

export interface CupDef { id: number; name: string; short: string; league: number; teams: 4 | 8; month: number; dayOfMonth: number; host: boolean }
export const CUPS: CupDef[] = [
  { id: 16, name: 'Supercopa Endesa', short: 'SC', league: 1, teams: 4, month: 9, dayOfMonth: 20, host: true },
  { id: 17, name: 'Copa de Francia', short: 'CFRA', league: 7, teams: 8, month: 2, dayOfMonth: 14, host: true },
  { id: 18, name: 'Coppa Italia', short: 'CITA', league: 8, teams: 8, month: 2, dayOfMonth: 14, host: true },
  { id: 19, name: 'BBL-Pokal', short: 'CGER', league: 9, teams: 4, month: 2, dayOfMonth: 21, host: true },
  { id: 20, name: 'Copa de Turquía', short: 'CTUR', league: 10, teams: 8, month: 2, dayOfMonth: 14, host: true },
  { id: 21, name: 'Copa de Grecia', short: 'CGRE', league: 11, teams: 8, month: 2, dayOfMonth: 21, host: true },
  { id: 22, name: 'Copa de la NBA', short: 'CNBA', league: 12 /* NBA (literal: import circular) */, teams: 8, month: 12, dayOfMonth: 13, host: false },
];
const HOST_FEE = 250_000;

export function ensureCups(db: Db): void {
  for (const c of CUPS) db.exec("INSERT OR IGNORE INTO competition (id, name, short, kind, country, tier) VALUES (?,?,?,'copa',?,1)", [c.id, c.name, c.short, c.league === 1 ? 'ES' : LEAGUE_BY_ID.get(c.league)?.country ?? 'XX']);
}

/** Fecha de la copa en la temporada (la de septiembre es del año de inicio; el resto, del año siguiente salvo diciembre). */
const cupDate = (c: CupDef, season: number) => `${c.month >= 9 ? season : season + 1}-${String(c.month).padStart(2, '0')}-${String(c.dayOfMonth).padStart(2, '0')}`;

/** Elige la sede: un club de la liga que no la haya tenido en las últimas 4 temporadas. */
export function pickHost(db: Db, comp: number, league: number, season: number, rng: Rng): number | null {
  const key = `host.${comp}.${season}`;
  const got = getSetting(db, key);
  if (got) return Number(got);
  const recent = new Set<number>();
  for (let s = season - 4; s < season; s++) { const h = getSetting(db, `host.${comp}.${s}`); if (h) recent.add(Number(h)); }
  const clubs = db.rows<{ id: number; fans: number; reputation: number }>('SELECT id, fans, reputation FROM club WHERE competition_id = ?', [league]).filter((c) => !recent.has(c.id));
  if (!clubs.length) return null;
  const w = clubs.map((c) => 1 + (c.fans + c.reputation) / 100);
  let x = rng.next() * w.reduce((a, b) => a + b, 0);
  let pick = clubs[0]!;
  for (let i = 0; i < clubs.length; i++) { x -= w[i]!; if (x <= 0) { pick = clubs[i]!; break; } }
  setSetting(db, key, String(pick.id));
  return pick.id;
}
export function hostOf(db: Db, comp: number, season: number): { id: number; name: string; city: string | null } | null {
  const h = getSetting(db, `host.${comp}.${season}`);
  if (!h) return null;
  return db.rows<{ id: number; name: string; city: string | null }>('SELECT id, name, city FROM club WHERE id = ?', [Number(h)])[0] ?? null;
}

/** Participantes de una copa. */
function entrants(db: Db, c: CupDef, season: number, host: number | null): number[] {
  if (c.id === 16) {
    const prev = season - 1;
    const champ = (comp: number) => db.rows<{ c: number | null }>('SELECT champion_id AS c FROM season_result WHERE season = ? AND competition_id = ?', [prev, comp])[0]?.c ?? null;
    const acb = new Set(db.rows<{ id: number }>('SELECT id FROM club WHERE competition_id = 1').map((r) => r.id));
    const out: number[] = [];
    for (const id of [champ(1), champ(3), host]) if (id && acb.has(id) && !out.includes(id)) out.push(id);
    const table = standings(db, prev, 1).map((r) => r.club_id).filter((id) => acb.has(id));
    for (const id of table) { if (out.length >= 4) break; if (!out.includes(id)) out.push(id); }
    // Primera temporada de la partida (sin temporada anterior): los 4 de más reputación.
    if (out.length < 4) for (const r of db.rows<{ id: number }>('SELECT id FROM club WHERE competition_id = 1 ORDER BY reputation DESC')) { if (out.length >= 4) break; if (!out.includes(r.id)) out.push(r.id); }
    return out.slice(0, 4);
  }
  const t = standings(db, season, c.league).map((r) => r.club_id);
  const out = t.slice(0, c.teams);
  if (host && !out.includes(host) && c.host) out[out.length - 1] = host; // la sede siempre juega
  return out;
}

/** Juega las copas cuya fecha ya ha llegado. Devuelve noticias. */
export function progressCups(db: Db, season: number, today: string): string[] {
  const ev: string[] = [];
  const u = getUniverse(db)!;
  ensureCups(db);
  for (const c of CUPS) {
    if (today < cupDate(c, season)) continue;
    if (db.rows('SELECT 1 FROM season_result WHERE season = ? AND competition_id = ?', [season, c.id]).length) continue;
    if (!db.rows('SELECT 1 FROM club WHERE competition_id = ? LIMIT 1', [c.league]).length) continue;
    const rng = new Rng(mixSeed(u.seed, season * 131 + c.id));
    const host = c.host ? pickHost(db, c.id, c.league, season, rng) : null;
    let alive = entrants(db, c, season, host);
    if (alive.length < c.teams) continue;
    const L = LEAGUE_BY_ID.get(c.league) ?? LEAGUE_BY_ID.get(7)!;
    const teams = loadFastTeams(db, season, alive);
    let date = cupDate(c, season);
    let round = c.teams === 8 ? 1 : 2;
    let finalLoser = 0;
    // Cuadro: 1-8, 4-5, 2-7, 3-6 (o 1-4, 2-3).
    alive = c.teams === 8 ? [0, 7, 3, 4, 1, 6, 2, 5].map((i) => alive[i]!) : [0, 3, 1, 2].map((i) => alive[i]!);
    while (alive.length > 1) {
      const next: number[] = [];
      // Que nadie juegue dos partidos el mismo día: la ronda se retrasa hasta un día libre para todos.
      const busy = (d: string) => db.rows(`SELECT 1 FROM game WHERE season = ? AND date = ? AND (home_id IN (${alive.join(',')}) OR away_id IN (${alive.join(',')})) LIMIT 1`, [season, d]).length > 0;
      for (let t = 0; t < 30 && busy(date); t++) date = new Date(Date.parse(date) + 86_400_000).toISOString().slice(0, 10);
      for (let k = 0; k < alive.length; k += 2) {
        const [h, a] = [alive[k]!, alive[k + 1]!];
        const r = playFast(teams.get(h) ?? { id: h, rating: 60, players: [] }, teams.get(a) ?? { id: a, rating: 60, players: [] }, L, true, rng);
        db.exec("INSERT INTO game (season, competition_id, stage, day, round, home_id, away_id, home_pts, away_pts, ot, seed, status, date, engine_version) VALUES (?,?, 'copa', 0, ?,?,?,?,?,?,?, 'jugado', ?, 'rapido')", [
          season, c.id, round, h, a, r.hp, r.ap, r.ot, rng.int(1, 2 ** 31 - 1), date,
        ]);
        next.push(r.hp > r.ap ? h : a);
        if (alive.length === 2) finalLoser = r.hp > r.ap ? a : h;
      }
      alive = next;
      round++;
      date = new Date(Date.parse(date) + 86_400_000).toISOString().slice(0, 10);
    }
    const champ = alive[0]!;
    db.exec('INSERT OR REPLACE INTO season_result (season, competition_id, champion_id, runner_up_id) VALUES (?,?,?,?)', [season, c.id, champ, finalLoser]);
    if (host) { cashReason(db, `Sede de la ${c.name}`); db.exec('UPDATE club SET cash = cash + ? WHERE id = ?', [HOST_FEE, host]); }
    const names = new Map(db.rows<{ id: number; name: string }>(`SELECT id, name FROM club WHERE id IN (${[champ, finalLoser, host ?? 0].join(',')})`).map((r) => [r.id, r.name]));
    const hostTxt = host ? ` (sede: ${hostOf(db, c.id, season)?.city ?? names.get(host)})` : '';
    const msg = `🏆 ${names.get(champ)} gana la ${c.name}${hostTxt}: final contra ${names.get(finalLoser)}.`;
    if (c.id === 16 || champ === u.user_club_id || finalLoser === u.user_club_id) addNews(db, 'competicion', msg, u.user_club_id);
    if (c.id === 16 || c.league === NBA) ev.push(msg);
  }
  return ev;
}

/** v0.27: sede de la Copa del Rey de esta temporada (la elige al empezar la Copa). */
export function copaHost(db: Db, season: number, seed: number): { id: number; name: string; city: string | null } | null {
  pickHost(db, 3, 1, season, new Rng(mixSeed(seed, season * 313)));
  return hostOf(db, 3, season);
}
export { dateOfDay };

/** v0.27: las copas rápidas de la temporada (fecha, sede, partidos y campeón) para la pantalla de Competición. */
export function cupsView(db: Db, season: number) {
  const name = new Map(db.rows<{ id: number; name: string }>('SELECT id, name FROM club').map((r) => [r.id, r.name]));
  return CUPS.map((c) => {
    const r = db.rows<{ champion_id: number | null; runner_up_id: number | null }>('SELECT champion_id, runner_up_id FROM season_result WHERE season = ? AND competition_id = ?', [season, c.id])[0];
    const games = db.rows<{ id: number; round: number; date: string; home_id: number; away_id: number; home_pts: number; away_pts: number; ot: number }>(
      'SELECT id, round, date, home_id, away_id, home_pts, away_pts, ot FROM game WHERE season = ? AND competition_id = ? ORDER BY round, id', [season, c.id],
    ).map((g) => ({ ...g, home: name.get(g.home_id) ?? '?', away: name.get(g.away_id) ?? '?' }));
    const h = hostOf(db, c.id, season);
    return { id: c.id, name: c.name, short: c.short, date: cupDate(c, season), host: h ? `${h.city ?? h.name} (${h.name})` : null, games, champion: r?.champion_id ? name.get(r.champion_id) ?? null : null, runner: r?.runner_up_id ? name.get(r.runner_up_id) ?? null : null, teams: c.teams };
  });
}
