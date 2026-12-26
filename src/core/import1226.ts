/**
 * v0.39: datos reales a 26-12-2026 (ver data/rosters039.ts y data/review039.ts). Una sola vez por partida y solo si sigue en
 * 2026-27: más tarde cada jugador ya ha seguido su camino en el juego y no se toca.
 *
 *  1. Plantillas reales en 28 clubes de la EuroCup y la Champions League que las tenían inventadas.
 *  2. Fichajes y cambios de club de la temporada. Nunca se toca a tu club: ni se le quita a nadie ni se le mete a nadie.
 *  3. Altura, año y país donde el juego los estimaba y ahora hay fuente.
 *  4. Plantillas de la Liga U (sub-22) y universitarios que faltaban.
 *  5. Revisión de medias, potencial y perfil. En una partida nueva el perfil lo pone la escala mundial (worldscale.ts), que va
 *     justo después; en una ya empezada se acerca aquí lo que mide cada estadística y la media se mueve lo mismo que en los datos.
 */
import { ATTR_KEYS, type AttrKey, type Attrs, type NewPlayer, type Pos, generatePlayer, overall } from './attributes';
import { addSource, clubByShort, freeNum, norm, release, sign } from './import1219';
import { NCAA } from './leagues';
import { pos2For, insertRealRoster, licenseCupo } from './realpack';
import { Rng, mixSeed } from './rng';
import { type Db, getSetting, setSetting } from './schema';
import { insertPlayer } from './season';
import { STAT_OF, lerpTable, refit } from './worldscale';
import { USER_TWEAKS, type RealRow } from '../data/acb2026';
import { REVIEW_V039, type Review039 } from '../data/review039';
import { BIO_V039, CLUBS_V039, CLUBS_V039_SOURCE, EC_CLUBS_V039, LIGAU_V039, LIGAU_V039_SOURCE, MOVES_V039, NCAA_BIRTH_V039, NCAA_POT_V039, NCAA_V039, NCAA_V039_SOURCE, REVIEW_V039_SOURCE, SIGNED_V039 } from '../data/rosters039';

const KEY = 'datafix.v039';
/** Nota aproximada (escala mundial ya aplicada) que corresponde a un nivel de aspecto. */
const SHOWN: readonly [number, number][] = [[30, 30], [50, 52], [59, 66], [69, 77], [79, 86], [90, 92], [100, 96], [110, 98]];
export function towardsStats(a: Attrs, v: Review039, tweaked: ReadonlySet<string> = new Set()): Attrs {
  const out = { ...a };
  for (const [k, d] of Object.entries(STAT_OF) as [AttrKey, { stat: keyof Review039; w: number }][]) {
    const lv = v[d.stat] as number | null;
    if (lv === null || tweaked.has(k)) continue;
    const w = d.w * (0.35 + 0.65 * v.w) * 0.6;
    out[k] = Math.max(5, Math.min(98, Math.round(out[k] * (1 - w) + lerpTable(SHOWN, lv) * w)));
  }
  return out;
}
const AGE_BY_CLASS = [19, 20, 21, 22, 23];
const P5 = (g: string, h: number): Pos => (g === 'C' ? 'C' : g === 'G' ? (h && h <= 190 ? 'PG' : 'SG') : h >= 206 ? 'PF' : 'SF');

export function applyImportV039(db: Db): void {
  if (getSetting(db, KEY)) return;
  const u = db.rows<{ s: number; d: number; seed: number; uc: number | null }>('SELECT game_season AS s, game_day AS d, seed, user_club_id AS uc FROM universe')[0];
  if (!u) return;
  setSetting(db, KEY, '1');
  if (getSetting(db, 'pack.custom')) return; // partida creada con tus propias plantillas: mandan ellas
  if (u.s !== 2026 || !db.rows("SELECT 1 FROM player WHERE origin = 'real' LIMIT 1").length) return;
  const rng = new Rng(mixSeed(u.seed, 39039));
  const used = new Set(db.rows<{ name: string }>('SELECT name FROM player').map((p) => p.name));
  // Solo reales: un inventado que se llame igual que uno real no es él.
  const idx = new Map<string, number>();
  for (const p of db.rows<{ id: number; name: string }>("SELECT id, name FROM player WHERE origin LIKE 'real%' AND retired <> 1 ORDER BY id")) if (!idx.has(norm(p.name))) idx.set(norm(p.name), p.id);
  const find = (name: string) => idx.get(norm(name));
  const create = (row: RealRow, clubId: number | null, by: number, source: string): number => {
    insertRealRoster(db, rng, clubId, [row], u.s, used, source);
    const id = Number(db.rows<{ m: number }>('SELECT MAX(id) AS m FROM player')[0]!.m);
    db.exec('UPDATE player SET birth_year = ? WHERE id = ?', [by, id]);
    idx.set(norm(row[1]), id);
    return id;
  };
  const clubOf = (pid: number) => db.rows<{ c: number | null }>('SELECT club_id AS c FROM player WHERE id = ?', [pid])[0]?.c ?? null;
  const moveTo = (pid: number, clubId: number, until: number) => {
    release(db, pid);
    db.exec('UPDATE player SET club_id = ?, number = ? WHERE id = ?', [clubId, freeNum(db, clubId), pid]);
    sign(db, pid, clubId, u.s, until);
  };

  // 1) Clubes con plantilla inventada.
  for (const [short, rows] of Object.entries(CLUBS_V039)) {
    const club = clubByShort(db, short);
    if (!club || club.id === u.uc || db.rows("SELECT 1 FROM player WHERE club_id = ? AND origin LIKE 'real%' LIMIT 1", [club.id]).length) continue;
    const src = EC_CLUBS_V039.includes(short) ? CLUBS_V039_SOURCE.ec : CLUBS_V039_SOURCE.bcl;
    const old = db.rows<{ id: number; ovr: number }>('SELECT p.id, a.ovr FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ? WHERE p.club_id = ? AND p.retired = 0 ORDER BY p.birth_year DESC, a.ovr', [u.s, club.id]);
    // Con menos de 12 reales se quedan los inventados más jóvenes hasta completar.
    for (const p of old.slice(Math.max(0, 12 - rows.length))) {
      release(db, p.id);
      db.exec('UPDATE player SET retired = 3 WHERE id = ?', [p.id]);
    }
    for (const [i, [name, pos, h, nat, by, ovr, est]] of rows.entries()) {
      const pid = find(name);
      if (pid !== undefined) { const c = clubOf(pid); if (c === null || c !== u.uc) moveTo(pid, club.id, u.s); continue; }
      const id = create([0, name, pos, h, nat, u.s - by, '', ovr, undefined, est, null], club.id, by, src);
      sign(db, id, club.id, u.s, u.s + (i % 3 === 0 ? 1 : 0));
    }
  }

  // 2) Fichajes que faltaban y cambios de club.
  for (const [short, by, source, row] of SIGNED_V039) {
    if (find(row[1]) !== undefined) continue;
    const club = clubByShort(db, short);
    const mine = !club || club.id === u.uc; // a tu club no se le mete a nadie: queda libre por si lo quieres
    const id = create([mine ? row[0] : freeNum(db, club.id, row[0]), ...row.slice(1)] as unknown as RealRow, mine ? null : club.id, by, source);
    if (!mine) sign(db, id, club.id, u.s);
  }
  for (const [name, from, to, source] of MOVES_V039) {
    const pid = find(name);
    const dest = clubByShort(db, to);
    if (pid === undefined || !dest || dest.id === u.uc) continue;
    const cur = clubOf(pid);
    const src = from ? clubByShort(db, from)?.id ?? null : null;
    if (cur === dest.id || cur !== src || (cur !== null && cur === u.uc)) continue;
    moveTo(pid, dest.id, u.s);
    addSource(db, pid, source);
    if (db.rows("SELECT 1 FROM game WHERE season = ? AND status = 'jugado' LIMIT 1", [u.s]).length) {
      db.exec("INSERT INTO transfer (season, day, player_id, from_club, to_club, fee, salary, until, kind) VALUES (?,?,?,?,?,0,NULL,?,'libre')", [u.s, u.d, pid, cur, dest.id, u.s]);
    }
  }

  // 3) Datos personales con fuente.
  const unmark = (pid: number, keys: string[]) => {
    const r = db.rows<{ estimated: string | null }>('SELECT estimated FROM player WHERE id = ?', [pid])[0];
    const est = ((r?.estimated ? JSON.parse(r.estimated) : []) as string[]).filter((x) => !keys.includes(x));
    db.exec('UPDATE player SET estimated = ? WHERE id = ?', [JSON.stringify(est), pid]);
  };
  const estimated = (pid: number) => ((e) => (e ? JSON.parse(e) : []) as string[])(db.rows<{ e: string | null }>('SELECT estimated AS e FROM player WHERE id = ?', [pid])[0]?.e ?? null);
  for (const [name, by, h, nat] of BIO_V039) {
    const pid = find(name);
    if (pid === undefined) continue;
    const est = estimated(pid);
    if (est.includes('edad')) db.exec('UPDATE player SET birth_year = ? WHERE id = ?', [by, pid]);
    if (h && est.includes('altura')) db.exec('UPDATE player SET height_cm = ?, wingspan_cm = MAX(wingspan_cm, ?) WHERE id = ?', [h, h, pid]);
    if (est.includes('nacionalidad')) db.exec('UPDATE player SET nationality = ? WHERE id = ?', [nat, pid]);
    unmark(pid, ['edad', 'nacionalidad', ...(h ? ['altura'] : [])]);
    addSource(db, pid, CLUBS_V039_SOURCE.ec);
  }

  // 4) Liga U y NCAA.
  for (const [name, short, by, nat, h, pos, ovr, pot] of LIGAU_V039) {
    const pid = find(name);
    const club = clubByShort(db, short);
    if (pid !== undefined) {
      const est = estimated(pid);
      if (est.includes('edad')) db.exec('UPDATE player SET birth_year = ? WHERE id = ?', [by, pid]);
      if (h && est.includes('altura')) db.exec('UPDATE player SET height_cm = ?, wingspan_cm = MAX(wingspan_cm, ?) WHERE id = ?', [h, h, pid]);
      if (est.includes('nacionalidad')) db.exec('UPDATE player SET nationality = ? WHERE id = ?', [nat, pid]);
      unmark(pid, ['edad', 'nacionalidad', ...(h ? ['altura'] : [])]);
      addSource(db, pid, LIGAU_V039_SOURCE);
      // Las perlas ya fichadas en versiones anteriores conservan su potencial.
      db.exec('UPDATE player SET potential = CASE WHEN potential >= 80 THEN MAX(potential, ?) ELSE ? END, potential_est = CASE WHEN potential >= 80 THEN MAX(potential_est, ?) ELSE ? END WHERE id = ? AND youth <> 0', [pot, pot, pot, pot, pid]);
      continue;
    }
    if (!club) continue;
    const np: NewPlayer = generatePlayer(rng, { pos, quality: ovr, age: u.s - by, season: u.s, nationality: nat, name });
    if (h) np.heightCm = h;
    np.birthYear = by;
    np.pos2 = pos2For(pos, np.heightCm);
    np.attrs = refit(np.attrs, pos, np.heightCm, ovr, new Set());
    np.ovr = overall(np.attrs, pos, np.heightCm);
    np.potential = Math.max(np.ovr, pot);
    np.potentialEst = Math.max(np.ovr, pot + rng.int(-3, 3));
    const id = insertPlayer(db, np, null, null, u.s);
    idx.set(norm(name), id);
    db.exec("UPDATE player SET youth = ?, youth_since = ?, origin = 'real', wingspan_cm = ?, ext_ids = ?, estimated = ? WHERE id = ?", [
      club.id, u.s - 2, Math.round(np.heightCm * 1.03), JSON.stringify({ fuente: LIGAU_V039_SOURCE, cupo: licenseCupo('', nat), stats: 0 }),
      JSON.stringify(['media', 'atributos', 'potencial', 'peso', 'envergadura', 'mano', 'dorsal', 'puesto', ...(h ? [] : ['altura'])]), id,
    ]);
  }
  for (const [team, name, g, cls, h, nat, ovr, pot] of NCAA_V039) {
    if (find(name) !== undefined) continue;
    const club = db.rows<{ id: number }>('SELECT id FROM club WHERE name = ? AND competition_id = ?', [team, NCAA])[0];
    if (!club) continue;
    const age = AGE_BY_CLASS[cls]!;
    const id = create([0, name, P5(g, h), h, nat, age, '', ovr, undefined, `an${h ? '' : 'h'}`, null], club.id, u.s - age, NCAA_V039_SOURCE);
    db.exec('UPDATE player SET potential = ?, potential_est = ? WHERE id = ?', [Math.max(ovr, pot), Math.max(ovr, pot), id]);
  }
  for (const [name, nat] of Object.entries(NCAA_BIRTH_V039)) {
    const pid = find(name);
    if (pid !== undefined && estimated(pid).includes('nacionalidad')) db.exec('UPDATE player SET nationality = ? WHERE id = ?', [nat, pid]);
  }

  // 5) Medias, potencial y perfil.
  const scaled = !!getSetting(db, 'scale.v035');
  const sql = `UPDATE player_attributes SET ${ATTR_KEYS.map((k) => `${k} = ?`).join(', ')}, ovr = ? WHERE player_id = ? AND season = ?`;
  for (const r of db.rows<Record<string, number | string>>("SELECT p.id AS pid, p.name, p.pos1, p.height_cm, p.potential, p.potential_est, p.birth_year, a.* FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ? WHERE p.retired <> 1 AND p.origin LIKE 'real%'", [u.s])) {
    const v = REVIEW_V039.get(String(r.name));
    if (!v) continue;
    const pid = Number(r.pid);
    const pos = r.pos1 as Pos;
    const h = Number(r.height_cm);
    const was = Number(r.ovr);
    const target = Math.max(35, Math.min(97, scaled ? was + v.delta : v.ovr));
    const tweaked = new Set(Object.keys(USER_TWEAKS[String(r.name)]?.attrs ?? {}));
    let a = Object.fromEntries(ATTR_KEYS.map((k) => [k, Number(r[k])])) as Attrs;
    if (scaled) a = towardsStats(a, v, tweaked);
    a = refit(a, pos, h, target, tweaked, scaled);
    const o = overall(a, pos, h);
    db.exec(sql, [...ATTR_KEYS.map((k) => a[k]), o, pid, u.s]);
    const age = u.s - Number(r.birth_year);
    const up = Math.round(v.delta * (age <= 22 ? 0.8 : 1));
    const given = NCAA_POT_V039[String(r.name)];
    const pot = given ?? Number(r.potential) + up;
    const pe = given ?? Number(r.potential_est) + up;
    db.exec('UPDATE player SET potential = ?, potential_est = ? WHERE id = ?', [Math.max(o, Math.min(97, pot)), Math.max(o, Math.min(97, pe)), pid]);
    addSource(db, pid, REVIEW_V039_SOURCE);
  }
}
