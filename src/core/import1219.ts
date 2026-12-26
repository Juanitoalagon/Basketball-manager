/**
 * v0.31: importa la base de datos del usuario del 19-12-2026 (ver data/db20261219.ts) y las plantillas reales de los
 * dos equipos de la EuroLeague que las tenían inventadas (Dubai y Hapoel Tel Aviv). Una sola vez por partida.
 *
 *  - Sin duplicar: se busca por nombre normalizado (sin tildes ni signos); si ya está, solo se completan altura, año de
 *    nacimiento y envergadura cuando en el juego eran estimados.
 *  - Universitarios de universidades que no están en el juego: a una de la NCAA del juego al azar (la real queda escrita
 *    en su ficha).
 *  - Instituto (promociones 2028 y 2029): reserva de promesas (retired = 2): no juegan ni se pueden fichar. En verano
 *    de su promoción pasan a una universidad del juego al azar (ver graduateProspects).
 *  - Plantillas de Dubai y Hapoel: solo en partidas de 2026-27; los jugadores inventados de esos clubes se retiran.
 */
import { type Db, getSetting, setSetting } from './schema';
import { DB1219_NEW, DB1219_SOURCE, DB1219_UPDATE, EL_ROSTERS_V031, EL_ROSTERS_V031_SOURCE, MOVES_V031 } from '../data/db20261219';
import type { RealRow } from '../data/acb2026';
import { insertRealRoster } from './realpack';
import { askSalary } from './market';
import { Rng, mixSeed } from './rng';
import { NCAA } from './leagues';
import { ATTR_KEYS, type Attrs, type Pos, nudgeOverall, overall } from './attributes';

export const norm = (s: string) => s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[’']/g, '').toLowerCase().replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').trim();
/** Nombres que la fuente escribe distinto que el juego. */
const ALIAS: Record<string, string> = {
  'mohamed samsodine dabone': 'mohamed samsoudine dabone', 'nikola tomic': 'nikola stipo tomic', 'nouhou maiga': 'nouhou mahamane maiga',
  'alvaro cativiela': 'alvaro cativiela aisa', 'anthony rodriguez aguila': 'anthony yvan rodriguez aguila', 'babel lipasi': 'babel lipasi yitu',
};

function playerIndex(db: Db): Map<string, number> {
  const m = new Map<string, number>();
  for (const p of db.rows<{ id: number; name: string }>('SELECT id, name FROM player WHERE retired IN (0, 2) ORDER BY id')) if (!m.has(norm(p.name))) m.set(norm(p.name), p.id);
  return m;
}
const find = (idx: Map<string, number>, name: string) => idx.get(norm(name)) ?? idx.get(ALIAS[norm(name)] ?? '\u0000');
export const clubByShort = (db: Db, short: string) => db.rows<{ id: number; name: string }>("SELECT id, name FROM club WHERE short = ? ORDER BY country = 'US', id LIMIT 1", [short])[0] ?? null;

export function addSource(db: Db, pid: number, text: string) {
  const r = db.rows<{ ext_ids: string | null }>('SELECT ext_ids FROM player WHERE id = ?', [pid])[0];
  const e = (r?.ext_ids ? JSON.parse(r.ext_ids) : {}) as Record<string, unknown>;
  const f = String(e.fuente ?? '');
  if (f.includes(text)) return;
  e.fuente = f ? `${f}; datos reales: ${text}` : `datos reales: ${text}`;
  db.exec('UPDATE player SET ext_ids = ? WHERE id = ?', [JSON.stringify(e), pid]);
}
export function sign(db: Db, pid: number, clubId: number, season: number, until = season) {
  const a = db.rows<{ ovr: number; by: number; pe: number }>('SELECT a.ovr, p.birth_year AS by, p.potential_est AS pe FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ? WHERE p.id = ?', [season, pid])[0];
  const salary = a ? Math.round(askSalary({ ovr: a.ovr, age: season - a.by, potential_est: a.pe, morale: 70 }) / 5000) * 5000 : 100_000;
  db.exec('INSERT OR REPLACE INTO contract (player_id, club_id, salary, until) VALUES (?,?,?,?)', [pid, clubId, salary, until]);
}
export function release(db: Db, pid: number) {
  for (const t of ['contract', 'precontract', 'loan', 'lineup']) db.exec(`DELETE FROM ${t} WHERE player_id = ?`, [pid]);
  db.exec('UPDATE player SET club_id = NULL, number = NULL WHERE id = ?', [pid]);
}
export function freeNum(db: Db, clubId: number, want = 0): number {
  const used = new Set(db.rows<{ n: number }>('SELECT number AS n FROM player WHERE club_id = ? AND number IS NOT NULL', [clubId]).map((x) => x.n));
  if (want > 0 && !used.has(want)) return want;
  let n = 1; while (used.has(n)) n++;
  return n;
}

export function applyImportV031(db: Db): void {
  if (getSetting(db, 'datafix.v031db')) return;
  const u = db.rows<{ s: number; d: number; seed: number; uc: number | null }>('SELECT game_season AS s, game_day AS d, seed, user_club_id AS uc FROM universe')[0];
  if (!u) return;
  setSetting(db, 'datafix.v031db', '1');
  if (!db.rows("SELECT 1 FROM player WHERE origin = 'real' LIMIT 1").length) return; // mundo inventado
  const rng = new Rng(mixSeed(u.seed, 31031));
  const used = new Set(db.rows<{ name: string }>('SELECT name FROM player').map((p) => p.name));
  const news = (text: string, clubId: number | null, pid: number) => db.exec('INSERT INTO news (season, day, kind, text, club_id, player_id) VALUES (?,?,?,?,?,?)', [u.s, u.d, 'fichaje', text, clubId, pid]);

  // 1) Plantillas reales de Dubai y Hapoel (solo en 2026-27).
  if (u.s === 2026) {
    for (const [short, rows] of Object.entries(EL_ROSTERS_V031)) {
      const club = clubByShort(db, short);
      if (!club || club.id === u.uc) continue;
      if (db.rows("SELECT 1 FROM player WHERE club_id = ? AND origin = 'real' LIMIT 1", [club.id]).length) continue;
      for (const p of db.rows<{ id: number }>('SELECT id FROM player WHERE club_id = ?', [club.id])) {
        release(db, p.id);
        db.exec('UPDATE player SET retired = 1 WHERE id = ?', [p.id]);
      }
      const idx = playerIndex(db);
      const fresh = rows.filter((r) => !find(idx, r[1]));
      insertRealRoster(db, rng, club.id, fresh, u.s, used, EL_ROSTERS_V031_SOURCE[short] ?? DB1219_SOURCE);
      for (const r of rows) {
        const pid = find(playerIndex(db), r[1]);
        if (!pid) continue;
        const cur = db.rows<{ c: number | null }>('SELECT club_id AS c FROM player WHERE id = ?', [pid])[0]?.c ?? null;
        if (cur !== club.id) { if (cur === u.uc) continue; release(db, pid); db.exec('UPDATE player SET club_id = ?, number = ? WHERE id = ?', [club.id, freeNum(db, club.id, r[0]), pid]); }
        sign(db, pid, club.id, u.s, u.s + 1);
      }
    }
  }

  // 2) Movimientos (TRANSACTIONS) que faltaban: solo en 2026-27; nunca se toca a tu club.
  if (u.s === 2026) {
    for (const [name, toShort, row] of MOVES_V031) {
      let pid = find(playerIndex(db), name);
      if (!pid && row) { insertRealRoster(db, rng, null, [row as RealRow], u.s, used, DB1219_SOURCE); pid = find(playerIndex(db), name); }
      if (!pid) continue;
      const p = db.rows<{ c: number | null }>('SELECT club_id AS c FROM player WHERE id = ?', [pid])[0]!;
      if (p.c !== null && p.c === u.uc) continue;
      const from = p.c ? db.rows<{ name: string }>('SELECT name FROM club WHERE id = ?', [p.c])[0]?.name : null;
      const to = toShort ? clubByShort(db, toShort) : null;
      if (to && p.c === to.id) continue;
      if (!to && p.c === null) continue;
      release(db, pid);
      if (to) {
        db.exec('UPDATE player SET club_id = ?, number = ? WHERE id = ?', [to.id, freeNum(db, to.id), pid]);
        sign(db, pid, to.id, u.s);
        db.exec("INSERT INTO transfer (season, day, player_id, from_club, to_club, fee, salary, until, kind) VALUES (?,?,?,?,?,0,NULL,?,'libre')", [u.s, u.d, pid, p.c, to.id, u.s]);
        news(`Mercado real: ${name} ${from ? `deja ${from} y ` : ''}ficha por ${to.name}.`, to.id, pid);
      } else {
        if (p.c) db.exec("INSERT INTO transfer (season, day, player_id, from_club, to_club, fee, salary, until, kind) VALUES (?,?,?,?,NULL,0,NULL,NULL,'rescision')", [u.s, u.d, pid, p.c]);
        news(`Mercado real: ${name}${from ? ` deja ${from} y` : ''} queda como agente libre (se va a una liga que no está en el juego o aún sin equipo).`, p.c, pid);
      }
    }
  }

  // 3) Jugadores que ya estaban: datos reales donde el juego los estimaba.
  {
    const idx = playerIndex(db);
    for (const [name, h, by, w, line] of DB1219_UPDATE) {
      const pid = find(idx, name);
      if (!pid) continue;
      const r = db.rows<{ estimated: string | null; height_cm: number; pos1: string }>('SELECT estimated, height_cm, pos1 FROM player WHERE id = ?', [pid])[0]!;
      let est = (r.estimated ? JSON.parse(r.estimated) : []) as string[];
      if (h && est.includes('altura')) { db.exec('UPDATE player SET height_cm = ? WHERE id = ?', [h, pid]); est = est.filter((x) => x !== 'altura'); }
      if (by && est.includes('edad')) { db.exec('UPDATE player SET birth_year = ? WHERE id = ?', [by, pid]); est = est.filter((x) => x !== 'edad'); }
      if (w && w >= (h ?? r.height_cm)) { db.exec('UPDATE player SET wingspan_cm = ? WHERE id = ?', [w, pid]); est = est.filter((x) => x !== 'envergadura'); }
      db.exec('UPDATE player SET estimated = ? WHERE id = ?', [JSON.stringify(est), pid]);
      addSource(db, pid, line);
    }
  }

  // 4) Jugadores nuevos.
  const ncaaClubs = db.rows<{ id: number; name: string }>('SELECT id, name FROM club WHERE competition_id = ? ORDER BY id', [NCAA]);
  const hash = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
  for (const [name, dest, pos, pos2, h, nat, age0, wing, ovr, pot, est, line] of DB1219_NEW) {
    if (find(playerIndex(db), name)) continue;
    let [kind, target] = [dest.split(':')[0]!, dest.slice(dest.indexOf(':') + 1)];
    if (kind === 'youth' && u.s > 2027) continue; // canteranos de 2026-27: en partidas muy avanzadas ya no tienen sentido
    const age = age0 + Math.max(0, u.s - 2026);
    if ((kind === 'fa' || kind === 'gl') && age > 36) continue; // en partidas avanzadas, ya retirado
    // En partidas que ya pasaron su promoción de instituto, llegan directamente a la universidad (+3 por año sin jugar).
    let ovrNow = ovr;
    if (kind === 'hs' && u.s >= Number(target)) { ovrNow = Math.min(pot, ovr + 3 * (u.s - Number(target) + 1)); kind = 'ncaa'; target = ''; }
    let clubId: number | null = null;
    let realSchool = '';
    if (kind === 'gl') clubId = db.rows<{ id: number }>('SELECT id FROM club WHERE name = ?', [target])[0]?.id ?? null;
    else if (kind === 'ncaa') {
      const c = ncaaClubs.find((x) => x.name === target);
      if (c) clubId = c.id;
      else if (ncaaClubs.length) { clubId = ncaaClubs[hash(name) % ncaaClubs.length]!.id; realSchool = target; }
    }
    if (kind === 'ncaa' && age > 23) continue; // ya habría acabado la universidad
    const row: RealRow = [0, name, pos as Pos, h, nat, age, '', ovrNow, pos2 as Pos | null, est, null];
    insertRealRoster(db, rng, kind === 'youth' || kind === 'hs' ? null : clubId, [row], u.s, used, DB1219_SOURCE);
    const pid = find(playerIndex(db), name);
    if (!pid) continue;
    db.exec('UPDATE player SET potential = MAX(potential, ?), potential_est = MAX(potential_est, ?) WHERE id = ?', [pot, pot - 2, pid]);
    if (wing && wing >= (h || 0)) {
      const e0 = db.rows<{ estimated: string | null }>('SELECT estimated FROM player WHERE id = ?', [pid])[0]?.estimated;
      const e1 = (e0 ? (JSON.parse(e0) as string[]) : []).filter((x) => x !== 'envergadura');
      db.exec('UPDATE player SET wingspan_cm = ?, estimated = ? WHERE id = ?', [wing, JSON.stringify(e1), pid]);
    }
    addSource(db, pid, realSchool ? `${line}; juega en ${realSchool}, que no está en el juego` : line);
    if (kind === 'youth') {
      const c = clubByShort(db, target);
      if (c) db.exec('UPDATE player SET youth = ?, youth_since = ? WHERE id = ?', [c.id, u.s - 1, pid]);
    } else if (kind === 'hs') {
      const cls = Number(target);
      const r = db.rows<{ ext_ids: string }>('SELECT ext_ids FROM player WHERE id = ?', [pid])[0]!;
      db.exec('UPDATE player SET retired = 2, club_id = NULL, ext_ids = ? WHERE id = ?', [JSON.stringify({ ...JSON.parse(r.ext_ids), promocion: cls }), pid]);
    } else if (clubId && kind === 'gl') sign(db, pid, clubId, u.s);
  }
}

/**
 * v0.31: reserva de instituto. En verano, los de la promoción que acaba pasan a una universidad del juego al azar (la
 * que tenga menos jugadores). Durante el instituto no juegan con el motor: cada año sin jugar sube 3 puntos de media
 * (sin pasar de su potencial) al salir de la reserva.
 */
export function graduateProspects(db: Db, newSeason: number, seed: number): string[] {
  const out: string[] = [];
  const pool = db.rows<{ id: number; name: string; ext_ids: string | null; pos1: string; height_cm: number; potential: number }>(
    'SELECT id, name, ext_ids, pos1, height_cm, potential FROM player WHERE retired = 2',
  );
  if (!pool.length) return out;
  const rng = new Rng(mixSeed(seed, newSeason * 77 + 2));
  for (const p of pool) {
    const cls = Number((p.ext_ids ? JSON.parse(p.ext_ids) : {}).promocion ?? 0);
    if (!cls || newSeason < cls) continue;
    const last = db.rows<Record<string, number>>('SELECT * FROM player_attributes WHERE player_id = ? ORDER BY season DESC LIMIT 1', [p.id])[0];
    if (!last) continue;
    let attrs = Object.fromEntries(ATTR_KEYS.map((k) => [k, Number(last[k])])) as Attrs;
    const years = Math.max(0, newSeason - 1 - Number(last.season));
    for (let i = 0; i < years * 3 && overall(attrs, p.pos1 as Pos, p.height_cm) < p.potential; i++) attrs = nudgeOverall(attrs, p.pos1 as Pos, p.height_cm, 1);
    const o = overall(attrs, p.pos1 as Pos, p.height_cm);
    // Fila de la temporada que acaba: así la evolución de verano la trata como a los demás.
    db.exec(`INSERT OR REPLACE INTO player_attributes (player_id, season, ovr, ${ATTR_KEYS.join(', ')}) VALUES (?,?,?,${ATTR_KEYS.map(() => '?').join(',')})`, [p.id, newSeason - 1, o, ...ATTR_KEYS.map((k) => attrs[k])]);
    const school = db.rows<{ id: number; name: string }>('SELECT c.id, c.name FROM club c WHERE c.competition_id = ? ORDER BY (SELECT COUNT(*) FROM player x WHERE x.club_id = c.id AND x.retired = 0), id LIMIT 3', [NCAA]);
    if (!school.length) continue;
    const s = school[rng.int(0, school.length - 1)]!;
    db.exec('UPDATE player SET retired = 0, club_id = ?, number = ? WHERE id = ?', [s.id, freeNum(db, s.id), p.id]);
    out.push(`${p.name} acaba el instituto y empieza en ${s.name}.`);
  }
  return out;
}
