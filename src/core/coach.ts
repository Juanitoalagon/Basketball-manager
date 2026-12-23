/** Decisiones del entrenador sobre jugadores concretos: tendencias y posición. */
import { ATTR_KEYS, type Attrs, POSITIONS, type Pos, overall } from './attributes';
import { TEND_KEYS, type TendKey, actionSystemBoost, naturalTendencies } from './engine';
import { type Db, bumpRevision, myId, transaction } from './schema';
import { getUniverse, loadTeam } from './season';
import { ACTION_KEYS, type ActionKey, actionFit, autoActions, resolveActions } from './actions';

function attrsOf(db: Db, id: number, season: number): { attrs: Attrs; height: number; pos1: Pos; pos2: Pos | null; club_id: number | null } {
  const r = db.rows<Record<string, number | string | null>>(
    'SELECT p.height_cm, p.pos1, p.pos2, p.club_id, a.* FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ? WHERE p.id = ?',
    [season, id],
  )[0];
  if (!r) throw new Error('Jugador no encontrado.');
  return {
    attrs: Object.fromEntries(ATTR_KEYS.map((k) => [k, Number(r[k])])) as Attrs,
    height: Number(r.height_cm),
    pos1: r.pos1 as Pos,
    pos2: (r.pos2 as Pos | null) ?? null,
    club_id: r.club_id === null ? null : Number(r.club_id),
  };
}

/** Los de tu club; o, en «Mi jugador», él mismo. */
const owns = (db: Db, id: number, club: number | null, user: number | null) => (user === null ? id === myId(db) : club !== null && club === user);

export function playerTendencies(db: Db, id: number) {
  const u = getUniverse(db)!;
  const p = attrsOf(db, id, u.game_season);
  const natural = naturalTendencies(p.attrs, p.height);
  const override: Partial<Record<TendKey, number>> = {};
  for (const t of db.rows<{ key: TendKey; value: number }>('SELECT key, value FROM player_tendency WHERE player_id = ?', [id])) override[t.key] = t.value;
  return { natural, override, editable: owns(db, id, p.club_id, u.user_club_id) };
}

/** Guarda las tendencias de un jugador propio. Un valor igual al natural (o null) quita el ajuste. */
export function setTendencies(db: Db, id: number, values: Partial<Record<TendKey, number | null>>) {
  const u = getUniverse(db)!;
  const p = attrsOf(db, id, u.game_season);
  if (!owns(db, id, p.club_id, u.user_club_id)) throw new Error('Solo puedes ajustar a jugadores de tu equipo.');
  const natural = naturalTendencies(p.attrs, p.height);
  transaction(db, () => {
    for (const k of TEND_KEYS) {
      if (!(k in values)) continue;
      const v = values[k];
      if (v === null || v === undefined || Math.round(v) === natural[k]) db.exec('DELETE FROM player_tendency WHERE player_id = ? AND key = ?', [id, k]);
      else db.exec('INSERT OR REPLACE INTO player_tendency (player_id, key, value) VALUES (?,?,?)', [id, k, Math.max(1, Math.min(99, Math.round(v)))]);
    }
    bumpRevision(db);
  });
  return playerTendencies(db, id);
}

/** Cambia la posición principal (y secundaria) de un jugador propio; su media pasa a ser la del nuevo puesto. */
export function setPositions(db: Db, id: number, pos1: Pos, pos2: Pos | null) {
  const u = getUniverse(db)!;
  const p = attrsOf(db, id, u.game_season);
  if (p.club_id !== u.user_club_id) throw new Error('Solo puedes cambiar la posición de jugadores de tu equipo.');
  if (!POSITIONS.includes(pos1) || (pos2 !== null && !POSITIONS.includes(pos2))) throw new Error('Posición no válida.');
  const second = pos2 === pos1 ? null : pos2;
  transaction(db, () => {
    db.exec('UPDATE player SET pos1 = ?, pos2 = ? WHERE id = ?', [pos1, second, id]);
    db.exec('UPDATE player_attributes SET ovr = ? WHERE player_id = ? AND season = ?', [overall(p.attrs, pos1, p.height), id, u.game_season]);
    bumpRevision(db);
  });
  return { ok: true, message: `Ahora juega de ${pos1}${second ? ` / ${second}` : ''}.` };
}

/* ───────────── Acciones de ataque (v0.15) ───────────── */

/** Acciones de un jugador: elegidas, automáticas, encaje de cada una y lo que le han dado esta temporada. */
export function playerActions(db: Db, id: number) {
  const u = getUniverse(db)!;
  const p = attrsOf(db, id, u.game_season);
  const fit = actionFit(p.attrs, p.height);
  const row = db.rows<{ a1: ActionKey | null; a2: ActionKey | null; a3: ActionKey | null }>('SELECT a1, a2, a3 FROM player_actions WHERE player_id = ?', [id])[0];
  const chosen = row ? [row.a1, row.a2, row.a3] : [null, null, null];
  const stats = db.rows<{ action: ActionKey; uses: number; pts: number }>(
    'SELECT action, SUM(uses) AS uses, SUM(pts) AS pts FROM player_action_stats WHERE player_id = ? AND season = ? GROUP BY action ORDER BY uses DESC',
    [id, u.game_season],
  );
  return { fit, auto: autoActions(fit, p.pos1), chosen, effective: resolveActions(chosen, fit, p.pos1), stats, mine: owns(db, id, p.club_id, u.user_club_id) };
}

/** Guarda las acciones de un jugador propio (null = automática). */
export function setActions(db: Db, id: number, acts: (ActionKey | null)[]) {
  const u = getUniverse(db)!;
  const p = attrsOf(db, id, u.game_season);
  if (!owns(db, id, p.club_id, u.user_club_id)) throw new Error('Solo puedes cambiar las acciones de jugadores de tu equipo.');
  const clean = [0, 1, 2].map((i) => (acts[i] && ACTION_KEYS.includes(acts[i]!) ? acts[i]! : null));
  transaction(db, () => {
    if (clean.every((x) => x === null)) db.exec('DELETE FROM player_actions WHERE player_id = ?', [id]);
    else db.exec('INSERT OR REPLACE INTO player_actions (player_id, a1, a2, a3) VALUES (?,?,?,?)', [id, clean[0], clean[1], clean[2]]);
    bumpRevision(db);
  });
  return playerActions(db, id);
}

/** Las acciones de toda tu plantilla (para Táctica). */
export function teamActions(db: Db, clubId: number) {
  const u = getUniverse(db)!;
  const ids = db.rows<{ id: number; name: string; pos1: Pos; pos2: Pos | null; ovr: number }>(
    'SELECT p.id, p.name, p.pos1, p.pos2, a.ovr FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ? WHERE p.club_id = ? AND p.retired = 0 ORDER BY a.ovr DESC',
    [u.game_season, clubId],
  );
  // v0.16: si cada acción encaja con tu sistema de ataque (y tu espaciado): 1 encaja, −1 lo frena, 0 neutra.
  const tac = loadTeam(db, clubId, u.game_season).tactics;
  return ids.map((r) => {
    const a = playerActions(db, r.id);
    return { ...r, ...a, sys: a.effective.map((k) => { const m = actionSystemBoost(tac, k); return m >= 1.1 ? 1 : m <= 0.85 ? -1 : 0; }) };
  });
}
