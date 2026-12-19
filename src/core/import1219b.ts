/**
 * v0.32: plantillas reales 2026-27 de 32 universidades NCAA y de la G League (ver data/rosters1219.ts).
 *
 *  - Clubes: 8 universidades nuevas, 2 equipos de G League renombrados (Coachella Valley Lakers y Laketown Squadron,
 *    que se mudaron en 2026) y los Mexico City Capitanes (sin franquicia NBA). En partidas que ya tienen su calendario
 *    de la temporada, los clubes nuevos esperan sin competición hasta la temporada siguiente (ver activateNewClubs).
 *  - Plantillas: en partidas de 2026-27 tal cual; en 2027-28, un curso más (los de último curso ya no están) y un año
 *    más de edad. Más tarde ya no se aplican (estarían muy desfasadas).
 *  - Los inventados de esos equipos se van (a ligas que no se simulan); los reales que ya estaban se quedan o se mueven a
 *    su equipo, sin duplicar a nadie. Los que ya son profesionales en el juego (drafteados, en Europa) no se tocan.
 *  - Media: con sus números de 2026-27 cuando los hay (ESPN), mezclados con una estimación por curso y nivel del equipo
 *    según los minutos y partidos; sin números, la estimación. Potencial: por edad, con la nota de reclutamiento y el
 *    ranking de draft cuando salen. Edad por curso (primer año 19, segundo 20, tercero 21, cuarto 22, graduado 23) y
 *    nacionalidad sin dato: estimadas y marcadas. G League: media 56-62 estimada (más con sus puntos si salen) y edad
 *    estimada.
 */
import { type Db, getSetting, setSetting } from './schema';
import type { RealRow, RealProf } from '../data/acb2026';
import { DRAFT_BOARD_V032, GL_ROWS_V032, NCAA_ROWS_V032, NCAA_STATS_V032, RECRUIT_GRADE_V032, ROSTERS_V032_SOURCE } from '../data/rosters1219';
import { insertRealRoster } from './realpack';
import { Rng, mixSeed } from './rng';
import { GLEAGUE, LEAGUES, NCAA, gleagueContract } from './leagues';
import { norm } from './import1219';

const NEW_NCAA = ['LSU', 'VAN', 'UVA', 'SJU', 'TTU', 'TNV', 'MIF', 'USU'];
const NEW_GL = ['MXC'];
const RENAMES: [string, string, string, string][] = [
  ['SBL', 'CVL', 'Coachella Valley Lakers', 'Palm Desert'],
  ['BIR', 'LKT', 'Laketown Squadron', 'Kenner'],
];

const h32 = (s: string) => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };

/** Crea (o activa) los clubes nuevos y aplica los cambios de nombre. Se puede llamar las veces que haga falta. */
export function ensureClubsV032(db: Db): void {
  for (const [old, short, name, city] of RENAMES) db.exec('UPDATE club SET short = ?, name = ?, city = ? WHERE short = ? AND competition_id = ?', [short, name, city, old, GLEAGUE]);
  const u = db.rows<{ s: number }>('SELECT game_season AS s FROM universe')[0];
  if (!u) return;
  for (const [comp, shorts] of [[NCAA, NEW_NCAA], [GLEAGUE, NEW_GL]] as const) {
    if (!db.rows('SELECT 1 FROM club WHERE competition_id = ? LIMIT 1', [comp]).length) continue; // la liga aún no existe
    const scheduled = db.rows('SELECT 1 FROM game WHERE season = ? AND competition_id = ? LIMIT 1', [u.s, comp]).length > 0;
    const L = LEAGUES.find((l) => l.id === comp)!;
    for (const short of shorts) {
      if (db.rows('SELECT 1 FROM club WHERE short = ?', [short]).length) continue;
      const seed = L.clubs.find((c) => c.short === short)!;
      const id = Number(db.rows<{ m: number }>('SELECT MAX(id) AS m FROM club')[0]!.m) + 1;
      db.exec(
        'INSERT INTO club (id, name, short, city, country, reputation, budget, competition_id, cash, colors, facilities, scouting, training) VALUES (?,?,?,?,?,?,?,?,0,?,?,?,?)',
        [id, seed.name, short, seed.city, 'US', (comp === NCAA ? 72 : 66) + seed.strength * 2, comp === GLEAGUE ? 600_000 : 0, scheduled ? null : comp, JSON.stringify(seed.colors), Math.max(1, Math.min(5, 3 + Math.round(seed.strength / 4))), 3, '{"focus":"equilibrado","intensity":"normal"}'],
      );
      if (scheduled) setSetting(db, `v032.pending.${short}`, String(comp));
    }
  }
}
/** Al empezar una temporada: los clubes nuevos que esperaban entran en su competición (antes de hacer el calendario). */
export function activateNewClubs(db: Db): void {
  ensureClubsV032(db);
  for (const short of [...NEW_NCAA, ...NEW_GL]) {
    const comp = getSetting(db, `v032.pending.${short}`);
    if (!comp) continue;
    db.exec('UPDATE club SET competition_id = ? WHERE short = ? AND competition_id IS NULL', [Number(comp), short]);
    db.exec('DELETE FROM settings WHERE key = ?', [`v032.pending.${short}`]);
  }
}

const P5 = (pos: string, h: number): 'PG' | 'SG' | 'SF' | 'PF' | 'C' => {
  if (pos === 'PG' || pos === 'SG' || pos === 'SF' || pos === 'PF' || pos === 'C') return pos;
  if (pos === 'C') return 'C';
  if (pos === 'F/C') return 'PF';
  if (pos === 'G/F') return h && h < 198 ? 'SG' : 'SF';
  if (pos === 'G') return h && h <= 190 ? 'PG' : 'SG';
  return h && h >= 206 ? 'PF' : 'SF';
};
const AGE_BY_CLASS = [19, 20, 21, 22, 23];
const room = (age: number) => (age <= 19 ? 15 : age <= 20 ? 12 : age <= 21 ? 9 : age <= 22 ? 6 : age <= 23 ? 3 : 1);

/** Media y potencial de un universitario (ver el comentario de arriba y FORMULAS.md). */
export function ncaaRating(name: string, cls: number, strength: number): { ovr: number; pot: number; prof: RealProf | null; est: string } {
  const grade = RECRUIT_GRADE_V032[name] ?? 0;
  const recruit = grade >= 94 ? 9 : grade >= 92 ? 7 : grade >= 89 ? 5 : grade >= 85 ? 3 : grade >= 80 ? 1 : 0;
  const base = 55 + 2 * Math.min(4, cls) + 0.6 * strength + (cls <= 1 ? recruit : 0);
  const s = NCAA_STATS_V032[name];
  let ovr = base;
  let prof: RealProf | null = null;
  let est = 'r';
  if (s) {
    const [gp, mn, pts, reb, ast, stl, blk, fg, t3, ft] = s;
    if (pts !== null && pts !== undefined) {
      const prod = (pts ?? 0) + 0.8 * (reb ?? 0) + 1.1 * (ast ?? 0) + 1.5 * ((stl ?? 0) + (blk ?? 0));
      const statOvr = mn ? Math.max(50, Math.min(77, 48 + 0.72 * ((prod * 30) / Math.max(12, mn)))) : Math.max(52, Math.min(76, 50 + 0.9 * pts));
      const w = Math.min(1, (gp ?? 0) / 10) * (mn ? Math.min(1, mn / 18) : 0.6);
      ovr = w * statOvr + (1 - w) * base;
      est = w >= 0.5 ? '' : 'r';
    }
    if (mn && pts !== null && reb !== null && ast !== null) {
      const k = 40 / mn; // a 40 minutos, como los perfiles de la ACB
      prof = { p: (pts ?? 0) * k * 0.75, r: (reb ?? 0) * k * 0.75, a: (ast ?? 0) * k * 0.75, s: (stl ?? 0) * k * 0.75, b: (blk ?? 0) * k * 0.75, t3: t3 ? t3 / 100 : null, ft: ft ? ft / 100 : null, w: Math.min(1, (gp ?? 0) / 15) * 0.7 };
    }
  }
  const rank = DRAFT_BOARD_V032[name];
  if (rank) ovr = Math.max(ovr, 67 - 0.25 * (rank - 1));
  const age = AGE_BY_CLASS[Math.min(4, cls)]!;
  let pot = Math.min(93, ovr + room(age) * 0.9 + (grade >= 94 ? 6 : grade >= 89 ? 4 : grade >= 85 ? 2 : 0));
  if (rank) pot = Math.max(pot, 92 - 0.4 * (rank - 1));
  return { ovr: Math.round(ovr), pot: Math.round(pot), prof, est };
}

/** Aplica las plantillas reales (una vez por partida). */
export function applyRostersV032(db: Db): string[] {
  const out: string[] = [];
  if (getSetting(db, 'datafix.v032rosters')) return out;
  const u = db.rows<{ s: number; seed: number }>('SELECT game_season AS s, seed FROM universe')[0];
  if (!u) return out;
  ensureClubsV032(db);
  setSetting(db, 'datafix.v032rosters', '1');
  if (u.s > 2027 || !db.rows("SELECT 1 FROM player WHERE origin = 'real' LIMIT 1").length) return out; // muy tarde o mundo inventado
  const shift = u.s - 2026; // 0 en 2026-27, 1 en 2027-28
  const rng = new Rng(mixSeed(u.seed, 32032));
  const used = new Set(db.rows<{ name: string }>('SELECT name FROM player').map((p) => p.name));
  // Solo reales: un inventado que se llame igual no es él (se va con el resto de inventados de su equipo).
  const idx = new Map<string, { id: number; club: number | null; comp: number | null; retired: number }>();
  for (const p of db.rows<{ id: number; name: string; club_id: number | null; comp: number | null; retired: number }>("SELECT p.id, p.name, p.club_id, c.competition_id AS comp, p.retired FROM player p LEFT JOIN club c ON c.id = p.club_id WHERE p.retired IN (0, 2) AND p.origin = 'real' ORDER BY p.id")) {
    if (!idx.has(norm(p.name))) idx.set(norm(p.name), { id: p.id, club: p.club_id, comp: p.comp, retired: p.retired });
  }
  const clubOf = (name: string, comp: number) => db.rows<{ id: number; short: string; competition_id: number | null }>('SELECT id, short, competition_id FROM club WHERE name = ? AND (competition_id = ? OR competition_id IS NULL) ORDER BY competition_id IS NULL LIMIT 1', [name, comp])[0];
  const strengthOf = (short: string, comp: number) => LEAGUES.find((l) => l.id === comp)!.clubs.find((c) => c.short === short)?.strength ?? 2;
  const clearGenerated = (clubId: number) => {
    for (const p of db.rows<{ id: number }>("SELECT id FROM player WHERE club_id = ? AND origin = 'generado' AND retired = 0", [clubId])) {
      for (const t of ['contract', 'precontract', 'loan', 'lineup']) db.exec(`DELETE FROM ${t} WHERE player_id = ?`, [p.id]);
      db.exec('UPDATE player SET club_id = NULL, number = NULL, retired = 3 WHERE id = ?', [p.id]);
    }
  };
  const tag = (pid: number, text: string) => {
    const r = db.rows<{ ext_ids: string | null }>('SELECT ext_ids FROM player WHERE id = ?', [pid])[0];
    const e = (r?.ext_ids ? JSON.parse(r.ext_ids) : {}) as Record<string, unknown>;
    if (!String(e.fuente ?? '').includes(text)) e.fuente = e.fuente ? `${e.fuente}; ${text}` : text;
    db.exec('UPDATE player SET ext_ids = ? WHERE id = ?', [JSON.stringify(e), pid]);
  };

  // NCAA
  const byTeam = new Map<string, typeof NCAA_ROWS_V032>();
  for (const r of NCAA_ROWS_V032) byTeam.set(r[0], [...(byTeam.get(r[0]) ?? []), r]);
  let nNcaa = 0;
  for (const [team, rows] of byTeam) {
    const club = clubOf(team, NCAA);
    if (!club) continue;
    clearGenerated(club.id);
    const strength = strengthOf(club.short, NCAA);
    for (const [, name, pos, cls0, h] of rows) {
      const cls = cls0 + shift;
      if (cls > 4 || (shift > 0 && cls0 >= 3)) continue; // ya han acabado la universidad
      const have = idx.get(norm(name));
      if (have) {
        // Ya está en el juego: si es universitario, libre o del instituto, va a su universidad; si es profesional, se queda.
        if (have.comp === NCAA || have.club === null) {
          db.exec('UPDATE player SET club_id = ?, retired = 0, youth = 0 WHERE id = ?', [club.id, have.id]);
          db.exec('DELETE FROM contract WHERE player_id = ?', [have.id]);
          tag(have.id, `plantilla de ${team} 2026-27`);
        }
        continue;
      }
      const P = P5(pos, h);
      const r = ncaaRating(name, Math.min(4, cls0), strength);
      const age = AGE_BY_CLASS[Math.min(4, cls0)]! + shift;
      const row: RealRow = [0, name, P, h, 'US', age, '', r.ovr + shift * 2, pos.includes('/') ? (P === 'PF' ? 'C' : 'SF') : undefined, `a n${h ? '' : 'h'}${r.est}`.replace(/\s/g, ''), r.prof];
      const before = Number(db.rows<{ m: number }>('SELECT MAX(id) AS m FROM player')[0]!.m);
      insertRealRoster(db, rng, club.id, [row], u.s, used, `${ROSTERS_V032_SOURCE}${NCAA_STATS_V032[name] ? '; estadísticas 2026-27 de ESPN' : ''}`);
      const pid = Number(db.rows<{ m: number }>('SELECT MAX(id) AS m FROM player')[0]!.m);
      if (pid > before) {
        const pot = Math.max(r.pot, r.ovr + shift * 2);
        db.exec('UPDATE player SET potential = ?, potential_est = ? WHERE id = ?', [pot, RECRUIT_GRADE_V032[name] || DRAFT_BOARD_V032[name] ? pot : Math.max(r.ovr, pot - 2 + (h32(name) % 5)), pid]);
        nNcaa++;
      }
    }
  }

  // G League
  let nGl = 0;
  const glTeams = new Map<string, typeof GL_ROWS_V032>();
  for (const r of GL_ROWS_V032) glTeams.set(r[0], [...(glTeams.get(r[0]) ?? []), r]);
  for (const [team, rows] of glTeams) {
    const club = clubOf(team, GLEAGUE);
    if (!club) continue;
    clearGenerated(club.id);
    for (const [, name, pos, h, ppg] of rows) {
      const have = idx.get(norm(name));
      if (have) {
        if (have.club === null || have.comp === GLEAGUE) {
          db.exec('UPDATE player SET club_id = ?, retired = 0 WHERE id = ?', [club.id, have.id]);
          if (!db.rows('SELECT 1 FROM contract WHERE player_id = ?', [have.id]).length) gleagueContract(db, have.id, club.id, u.s, rng);
          tag(have.id, `plantilla de ${team} 2026-27`);
        }
        continue;
      }
      const P = P5(pos, h);
      const ovr = ppg ? Math.max(56, Math.min(70, Math.round(53 + 0.6 * ppg))) : 56 + (h32(name) % 7);
      const age = 22 + (h32(name + 'a') % 6) + shift;
      const row: RealRow = [0, name, P, h, 'US', age, '', ovr, undefined, `an${h ? '' : 'h'}${ppg ? '' : 'r'}`, null];
      const before = Number(db.rows<{ m: number }>('SELECT MAX(id) AS m FROM player')[0]!.m);
      insertRealRoster(db, rng, club.id, [row], u.s, used, `${ROSTERS_V032_SOURCE}${ppg ? '; puntos de la G League (stats.gleague.nba.com)' : ''}`);
      const pid = Number(db.rows<{ m: number }>('SELECT MAX(id) AS m FROM player')[0]!.m);
      if (pid > before) {
        gleagueContract(db, pid, club.id, u.s, rng);
        nGl++;
      }
    }
  }
  if (nNcaa || nGl) out.push(`Plantillas reales: ${nNcaa} universitarios y ${nGl} jugadores de la G League.`);
  return out;
}
