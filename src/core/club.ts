/**
 * Gestión del club a lo largo de la temporada:
 *  - rol esperado, minutos y moral;
 *  - química del equipo y cansancio acumulado;
 *  - objetivos de la directiva (sin despidos: suben o bajan el presupuesto);
 *  - tácticas de la IA;
 *  - entrenamiento individual;
 *  - cesiones.
 * Las fórmulas están en FORMULAS.md.
 */
import { STYLE_ATTRS, type StyleKey } from './style';
import { NCAA_MSG, isNcaaClub } from './leagues';
import { reviewPromises, trackUnhappiness, trackUnhappinessAI } from './promises';
import { chemistryTraits, moraleDelta } from './personality';
import { addSkill, ATTRS, ATTR_KEYS, type AttrKey, type Attrs, POSITIONS, type Pos, overall, overallAt } from './attributes';
import { type ArchetypeKey, archetypeKeys } from './archetype';
import { bestAttack } from './attackplan';
import { bestDefense, rotationMen, remember } from './gameplan';
import { DEFAULT_TACTICS, DEF_SYS, OFF_SYS, type DefSystem, type EnginePlayer, type EngineTeam, type OffSystem, type Pace, type Tactics, defFits, isOffAuto, offFits, ratings } from './engine';
import { type Db, bumpRevision, cashReason, getSetting, myId, setSetting, transaction } from './schema';
import { COMP, getUniverse, standings } from './season';
import { addNews, eur, payroll, wageGap, wageLimit, type MarketResult } from './market';
import { aiRefillNationals, cupoAllowsIn } from './world';
import { sellerWants, windowState } from './transfers';
import { leagueRoundPlayed } from './calendar';
import { euroStatus, type EuroStatus } from './europe';
import { Rng, mixSeed } from './rng';

/* ───────────── Rol, minutos y moral ───────────── */

export type RoleKey = 'estrella' | 'titular' | 'rotacion' | 'suplente' | 'reserva';
export const ROLE_INFO: Record<RoleKey, { label: string; min: number }> = {
  // v0.14: ajustados al reparto real de minutos (la estrella de un equipo de la ACB juega unos 27-29).
  estrella: { label: 'Estrella', min: 27 },
  titular: { label: 'Titular', min: 23 },
  rotacion: { label: 'Rotación', min: 16 },
  suplente: { label: 'Suplente', min: 10 },
  reserva: { label: 'Reserva', min: 3 },
};
/** Rol que espera según su puesto en la plantilla (por media); los menores de 22 se conforman con uno menos. */
export function expectedRole(rank: number, age: number): RoleKey {
  const r: RoleKey = rank < 2 ? 'estrella' : rank < 5 ? 'titular' : rank < 8 ? 'rotacion' : rank < 10 ? 'suplente' : 'reserva';
  if (age > 21) return r;
  const order: RoleKey[] = ['estrella', 'titular', 'rotacion', 'suplente', 'reserva'];
  return order[Math.min(4, order.indexOf(r) + 1)]!;
}

/**
 * Minutos medios de cada jugador en los últimos 5 partidos de su club. v0.16: sin contar las palizas (20 puntos o
 * más), en las que descansan los titulares y juegan los menos habituales: nadie se enfada por esos minutos.
 */
function recentMinutes(db: Db, clubId: number, own = false): Map<number, number> {
  const last = (where: string, p: number[]) => db.rows<{ id: number }>(
    `SELECT id FROM game WHERE ${where} AND status = 'jugado' AND (competition_id <= 6 OR competition_id = 14) AND ABS(home_pts - away_pts) < 20 ORDER BY season DESC, day DESC LIMIT 5`, p).map((g) => g.id);
  // v0.34: con 5 partidos esta temporada no hace falta mirar las anteriores.
  const s = db.rows<{ s: number }>('SELECT game_season AS s FROM universe')[0]!.s;
  let games = last('((season = ? AND home_id = ?) OR (season = ? AND away_id = ?))', [s, clubId, s, clubId]);
  if (games.length < 5) games = last('(home_id = ? OR away_id = ?)', [clubId, clubId]);
  const out = new Map<number, number>();
  if (!games.length) return out;
  const sum = new Map(db.rows<{ player_id: number; s: number }>(`SELECT player_id, SUM(sec) AS s FROM game_player_box WHERE club_id = ? AND game_id IN (${games.join(',')}) GROUP BY player_id`, [clubId]).map((r) => [r.player_id, r.s]));
  // v0.35: a quien llegó con la temporada empezada no se le cuentan los partidos de antes de llegar (salía «juega 6» jugando 26).
  const days = db.rows<{ day: number; season: number }>(`SELECT day, season FROM game WHERE id IN (${games.join(',')})`);
  const since = new Map(!own ? [] : db.rows<{ id: number; d: number; n: number; s: number }>('SELECT b.player_id AS id, MIN(g.day) AS d, COUNT(*) AS n, SUM(b.sec) AS s FROM game_player_box b JOIN game g ON g.id = b.game_id WHERE b.club_id = ? AND g.season = ? GROUP BY b.player_id', [clubId, s]).map((r) => [r.id, r]));
  for (const id of new Set([...sum.keys(), ...since.keys()])) {
    const f = since.get(id);
    const n = f && f.d > 12 ? days.filter((g) => g.season === s && g.day >= f.d).length : games.length;
    if (n) out.set(id, (sum.get(id) ?? 0) / 60 / n);
    else if (f) out.set(id, f.s / 60 / f.n);
  }
  return out;
}

/**
 * Moral tras cada partido: resultado, minutos frente a los que espera por su rol, sueldo frente a lo que
 * pediría hoy, intensidad del entrenamiento y química. Devuelve los jugadores del usuario que se han hundido.
 */
export function updateMorale(db: Db, clubId: number, won: boolean, intensityMorale: number, userClub: number | null) {
  const u = getUniverse(db)!;
  const roster = db.rows<{ id: number; name: string; morale: number; ovr: number; birth_year: number; salary: number | null; form: number; accept_min: number | null; accept_left: number; traits: string | null }>(
    `SELECT p.id, p.name, p.morale, p.traits, a.ovr, p.birth_year, c.salary, p.form, p.accept_min, p.accept_left FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ?
     LEFT JOIN contract c ON c.player_id = p.id WHERE p.club_id = ? AND p.retired = 0 ORDER BY a.ovr DESC`,
    [u.game_season, clubId],
  );
  const mins = recentMinutes(db, clubId, clubId === userClub);
  const chem = db.rows<{ chemistry: number }>('SELECT chemistry FROM club WHERE id = ?', [clubId])[0]?.chemistry ?? 50;
  // Promesas del club del usuario (minutos prometidos al fichar o renovar).
  const injured = new Set(db.rows<{ id: number }>('SELECT id FROM player WHERE club_id = ? AND injury_games > 0', [clubId]).map((x) => x.id));
  const promised = clubId === userClub ? reviewPromises(db, clubId, mins, injured) : new Map<number, { delta: number; note: string | null }>();
  // v0.33: si no hay dinero para todos los sueldos, se cobra con retraso y el vestuario lo nota (más quien más cobra).
  const gap = clubId === userClub ? wageGap(db, clubId) : 0;
  const share = gap > 0 ? gap / Math.max(1, payroll(db, clubId)) : 0;
  const late = share > 0.03;
  const lateK = Math.min(1, share / 0.3);
  if (late) {
    const k = `late.${u.game_season}`;
    if (!getSetting(db, k)) {
      setSetting(db, k, '1');
      addNews(db, 'moral', `No hay dinero para todos los sueldos: faltan ${eur(gap)}. La plantilla cobra con retraso y la moral bajará hasta que vendas o bajes la masa salarial.`, clubId);
    }
  }
  const topPay = Math.max(1, ...roster.map((p) => p.salary ?? 0));
  roster.forEach((p, rank) => {
    const role = expectedRole(rank, u.game_season - p.birth_year);
    // v0.14: quien está bajo de forma entiende que juegue algo menos; quien está en racha espera algo más.
    // Si aceptó su papel en una charla, espera los minutos que habló con el entrenador.
    const accepted = p.accept_left > 0 && p.accept_min !== null;
    const formAdj = p.form <= -3 ? -Math.min(8, (-p.form - 2) * 1.5) : p.form >= 4 ? Math.min(4, (p.form - 3) * 1.5) : 0;
    const exp = accepted ? Math.min(ROLE_INFO[role].min + formAdj, p.accept_min! + 2) : ROLE_INFO[role].min + formAdj;
    if (p.accept_left > 0) db.exec('UPDATE player SET accept_left = accept_left - 1, accept_min = CASE WHEN accept_left - 1 <= 0 THEN NULL ELSE accept_min END WHERE id = ?', [p.id]);
    const got = mins.get(p.id) ?? 0;
    const minPart = Math.max(-2.2, Math.min(1.2, (got - exp) / 5));
    const result = (won ? 2.5 : -2.5) * (rank < 8 ? 1 : 0.5);
    const pr = promised.get(p.id);
    // v0.20: el carácter cambia cómo le afectan las cosas (ver personality.ts).
    let m = p.morale + moraleDelta(p.traits, result + minPart + intensityMorale + (chem - 50) / 50 + (pr?.delta ?? 0) - (late ? lateK * (1 + 1.8 * ((p.salary ?? 0) / topPay)) : 0), result);
    m += (68 - m) * 0.05; // vuelve poco a poco a lo normal
    m = Math.round(Math.max(0, Math.min(100, m)));
    const note = pr?.note ?? (late ? 'Cobra con retraso' : got < exp - 6
      ? `Quiere más minutos: juega ${got.toFixed(0)} y espera unos ${Math.round(exp)}${accepted ? ' (lo que hablasteis)' : ` como ${ROLE_INFO[role].label.toLowerCase()}`}`
      : accepted && got >= exp - 6
        ? `Acepta su papel: unos ${Math.round(p.accept_min!)} minutos`
      : formAdj < 0 && got < ROLE_INFO[role].min - 6
        ? 'Sabe que no está fino y entiende que juegue menos'
      : got > exp + 8 && rank >= 8
        ? `Encantado: juega más de lo que esperaba (${got.toFixed(0)} min)`
        : m < 40 ? 'Desanimado por los resultados' : m >= 75 ? 'Contento con su papel' : 'Normal');
    db.exec('UPDATE player SET morale = ?, mood_note = ? WHERE id = ?', [m, note, p.id]);
    if (clubId === userClub) {
      if (p.morale >= 40 && m < 40 && rank < 10) addNews(db, 'moral', `${p.name} está descontento: ${note.charAt(0).toLowerCase()}${note.slice(1)}.`, clubId, p.id, { type: 'player', id: p.id });
      trackUnhappiness(db, clubId, p.id, p.name, m);
    } else trackUnhappinessAI(db, clubId, p.id, p.name, m, p.ovr);
  });
}

/* ───────────── Cansancio acumulado ───────────── */

/** Tras un partido: cada minuto suma cansancio (30 minutos ≈ 0,22). */
export function addFatigue(db: Db, box: Map<number, number[]>) {
  for (const [id, b] of box) {
    const min = (b[0] ?? 0) / 60;
    if (min > 0) db.exec('UPDATE player SET fatigue = MIN(1, fatigue + ?) WHERE id = ?', [(min / 40) * 0.3, id]);
  }
}
/** Recuperación diaria: el cansancio se multiplica por 0,72 cada día que pasa. */
export function recoverFatigue(db: Db, days: number) {
  if (days <= 0) return;
  db.exec('UPDATE player SET fatigue = fatigue * ? WHERE fatigue > 0.005', [Math.pow(0.72, days)]);
}

/* ───────────── Química ───────────── */

/**
 * Química (0-100, 50 normal): continuidad del bloque (cuántos de los 8 mejores ya estaban la temporada
 * pasada), moral media y partidos jugados juntos esta temporada.
 */
export function updateChemistry(db: Db, season: number) {
  for (const c of db.rows<{ id: number }>('SELECT id FROM club')) {
    const top = db.rows<{ id: number; morale: number; traits: string | null }>(
      `SELECT p.id, p.morale, p.traits FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ?
       WHERE p.club_id = ? AND p.retired = 0 ORDER BY a.ovr DESC LIMIT 8`,
      [season, c.id],
    );
    if (!top.length) continue;
    const ids = top.map((t) => t.id).join(',');
    const stayed = db.rows<{ n: number }>(`SELECT COUNT(DISTINCT player_id) AS n FROM player_season_stats WHERE season = ? AND club_id = ? AND player_id IN (${ids})`, [season - 1, c.id])[0]!.n;
    const gp = db.rows<{ n: number }>("SELECT COUNT(*) AS n FROM game WHERE season = ? AND status = 'jugado' AND (home_id = ? OR away_id = ?)", [season, c.id, c.id])[0]!.n;
    const morale = top.reduce((a, t) => a + t.morale, 0) / top.length;
    const chem = 50 + 30 * (stayed / top.length - 0.5) + 0.35 * (morale - 65) + Math.min(10, gp / 3) + chemistryTraits(top.map((t) => t.traits));
    db.exec('UPDATE club SET chemistry = ? WHERE id = ?', [Math.round(Math.max(15, Math.min(95, chem))), c.id]);
  }
}

/* ───────────── Tácticas de la IA ───────────── */

/** Mejor quinteto por puesto (el que pondría un entrenador). */
function bestFive(ps: EnginePlayer[]): EnginePlayer[] {
  const out: EnginePlayer[] = [];
  for (const pos of POSITIONS) {
    const b = ps.filter((p) => !out.includes(p)).sort((a, c) => overallAt(c.attrs, c, pos) - overallAt(a.attrs, a, pos))[0];
    if (b) out.push(b);
  }
  return out;
}
/** Encaje de una plantilla con cada sistema, respecto a su nivel (positivo = le va bien). */
export function systemFits(ps: EnginePlayer[]) {
  const five = bestFive(ps);
  const o = offFits(five), d = defFits(five);
  const off = (Object.keys(OFF_SYS) as OffSystem[]).map((k) => ({ key: k, fit: o[k] }));
  const def = (Object.keys(DEF_SYS) as DefSystem[]).map((k) => ({ key: k, fit: d[k] }));
  return { off, def };
}
/** La IA elige el sistema que mejor encaja con su plantilla (con un poco de personalidad del entrenador). */
export function aiTactics(players: EnginePlayer[], rng: Rng, taste?: { off: OffSystem | null; def: DefSystem | null }): Tactics {
  const f = systemFits(players);
  // v0.11: el encaje se mide respecto al nivel del propio equipo (los encajes crecen con la calidad: sin esto, los
  // equipos buenos elegían siempre sistemas extremos como el blitz o la transición).
  const top = players.slice(0, 8);
  const level = top.reduce((a, p) => a + overall(p.attrs, p.pos1, p.height_cm), 0) / Math.max(1, top.length);
  const pick = <T extends string>(xs: { key: T; fit: number }[]) => xs.map((x) => ({ ...x, s: x.fit + rng.next() * 3 + (x.key === taste?.off || x.key === taste?.def ? 1.5 : 0) })).sort((a, b) => b.s - a.s)[0]!.key;
  // Un sistema propio, solo si de verdad le va (3 puntos o más); correr siempre, algo más.
  const offense = pick(f.off.map((x) => (x.key === 'equilibrado' ? { ...x, fit: 3.5 } : x.key === 'transicion' ? { ...x, fit: x.fit - 2 } : x)));
  const system = pick(f.def.map((x) => (x.key === 'individual' ? { ...x, fit: x.fit + 1 } : x)));
  // El ritmo, también respecto a su nivel.
  const speed = top.reduce((a, p) => a + (p.attrs.spd + p.attrs.sta) / 2, 0) / Math.max(1, top.length);
  const rel = speed - level;
  const pace: Pace = (offense === 'transicion' && rel > -4) || rel > 6 ? 'rapido' : offense === 'poste' || rel < -9 ? 'lento' : 'normal';
  return { ...DEFAULT_TACTICS, offense, pace, defense: { ...DEFAULT_TACTICS.defense!, system } };
}

/**
 * v0.36: plan de partido según el rival (lo hace la IA siempre y tu ayudante si eliges la defensa «Según el rival»). Calcula los
 * puntos por 100 posesiones que le haría el rival con cada sistema, prioridad y marcaje especial (gameplan.ts) y se queda con
 * lo mejor; deja su sistema de siempre salvo que otro gane al menos medio punto. Si el rival es claramente mejor (5 o más de
 * media en sus 8 mejores), baja el ritmo para que haya menos posesiones; si es claramente peor, no.
 */
export function aiGamePlan(self: EngineTeam, opp: EngineTeam): EngineTeam {
  const memo = self.memo;
  if (!self.players.length || !opp.players.length) return self;
  const base = self.tactics ?? DEFAULT_TACTICS;
  const def = { ...DEFAULT_TACTICS.defense!, ...base.defense };
  const val = (p: EnginePlayer) => overall(p.attrs, p.pos1, p.height_cm);
  const men = (t: EngineTeam) => rotationMen(t.players, val, (p) => ratings(p.attrs, p.height_cm, 0, p.wingspan_cm));
  // v0.43: con lo que recuerda de otros partidos contra ellos.
  const o = remember(men(opp), memo), m = men(self);
  const cur = { system: def.system ?? 'individual', focus: def.focus, pressure: def.pressure, special: def.special ?? null };
  const { plan } = bestDefense(o, m, cur, isOffAuto(opp.tactics) || !opp.lineup ? null : opp.tactics?.offense ?? null, { base: cur.system, loyal: self.lineup ? 0.4 : memo?.series ? 1.1 : 1.5, keepPressure: true });
  const top = (xs: typeof o) => { const v = xs.slice(0, 8).map((x) => val(x.p)); return v.reduce((a, b) => a + b, 0) / v.length; };
  const pace = !self.lineup && top(o) - top(m) >= 5 ? 'lento' : base.pace;
  const tactics: Tactics = { ...base, pace, defense: !self.lineup || base.defAuto ? { ...def, ...plan } : def };
  // v0.38: y por dónde atacar. El rival, si ve claro por dónde; tu segundo, el plan entero si se lo dejas.
  if (!self.lineup || base.atkAuto) {
    const idea = bestAttack({ mine: m, theirs: men(opp), ...(memo?.lean ? { today: memo.lean } : {}) });
    if (idea && self.lineup) Object.assign(tactics, idea.set);
    else if (idea && idea.way && idea.parts.way >= 0.9) Object.assign(tactics, { spacing: idea.set.spacing, shot: idea.set.shot, ...(idea.way === 'dentro' && !idea.who.length ? { focus: idea.set.focus } : {}) });
  }
  return { ...self, tactics };
}

/* ───────────── Objetivos de la directiva ───────────── */

export const OBJECTIVE_LABEL: Record<string, string> = {
  titulo: 'Ganar un título (Liga o Copa)',
  playoffs: 'Entrar en los playoffs (top 8)',
  mitad: 'Acabar en la mitad alta (top 9 de 18)',
  salvacion: 'Evitar el descenso',
  ascenso: 'Ascender a la Liga ACB (top 2)',
  meritorio: 'Acabar entre los 6 primeros',
};
/** Objetivo de cada club español según su presupuesto dentro de su liga. */
export function setObjectives(db: Db, season: number) {
  for (const comp of [COMP.ACB, COMP.FEB]) {
    const clubs = db.rows<{ id: number }>('SELECT id FROM club WHERE competition_id = ? ORDER BY budget DESC', [comp]);
    clubs.forEach((c, i) => {
      const kind = comp === COMP.ACB ? (i < 2 ? 'titulo' : i < 8 ? 'playoffs' : i < 13 ? 'mitad' : 'salvacion') : i < 3 ? 'ascenso' : i < 9 ? 'meritorio' : 'mitad';
      db.exec('INSERT OR IGNORE INTO objective (season, club_id, kind, target) VALUES (?,?,?,?)', [season, c.id, kind, OBJECTIVE_LABEL[kind]!]);
    });
  }
}
/**
 * Al acabar la temporada: superado (+12 % de presupuesto), cumplido (+5 %) o fallado (−8 %).
 * La confianza de la directiva sube o baja, pero nunca te despiden.
 */
export function evaluateObjectives(db: Db, season: number, userClub: number | null): string[] {
  const out: string[] = [];
  const acb = standings(db, season, COMP.ACB).map((r) => r.club_id);
  const feb = standings(db, season, COMP.FEB).map((r) => r.club_id);
  const champs = db.rows<{ competition_id: number; champion_id: number | null; runner_up_id: number | null }>('SELECT competition_id, champion_id, runner_up_id FROM season_result WHERE season = ?', [season]);
  const won = (id: number, comps: number[]) => champs.some((c) => comps.includes(c.competition_id) && c.champion_id === id);
  const final = (id: number) => champs.some((c) => c.competition_id === 1 && c.runner_up_id === id);
  const semis = new Set(db.rows<{ high_id: number; low_id: number }>('SELECT high_id, low_id FROM playoff_series WHERE season = ? AND competition_id = 1 AND round = 2', [season]).flatMap((s) => [s.high_id, s.low_id]));
  for (const o of db.rows<{ club_id: number; kind: string }>('SELECT club_id, kind FROM objective WHERE season = ? AND result IS NULL', [season])) {
    const posA = acb.indexOf(o.club_id) + 1;
    const posF = feb.indexOf(o.club_id) + 1;
    let res: 'superado' | 'cumplido' | 'fallado';
    switch (o.kind) {
      case 'titulo': res = won(o.club_id, [1]) && won(o.club_id, [3]) ? 'superado' : won(o.club_id, [1, 3, 4]) ? 'cumplido' : 'fallado'; break;
      case 'playoffs': res = semis.has(o.club_id) || final(o.club_id) || won(o.club_id, [1, 3]) ? 'superado' : posA > 0 && posA <= 8 ? 'cumplido' : 'fallado'; break;
      case 'mitad': res = (posA > 0 && posA <= 8) || (posF > 0 && posF <= 3) ? 'superado' : (posA > 0 && posA <= 9) || (posF > 0 && posF <= 9) ? 'cumplido' : 'fallado'; break;
      case 'salvacion': res = posA > 0 && posA <= 12 ? 'superado' : posA > 0 && posA <= acb.length - 2 ? 'cumplido' : 'fallado'; break;
      case 'ascenso': res = posF === 1 ? 'superado' : posF > 0 && posF <= 2 ? 'cumplido' : 'fallado'; break;
      default: res = posF > 0 && posF <= 3 ? 'superado' : posF > 0 && posF <= 6 ? 'cumplido' : 'fallado';
    }
    const delta = res === 'superado' ? 0.12 : res === 'cumplido' ? 0.05 : -0.08;
    db.exec('UPDATE objective SET result = ?, delta = ? WHERE season = ? AND club_id = ?', [res, delta, season, o.club_id]);
    db.exec('UPDATE club SET confidence = MAX(5, MIN(100, confidence + ?)) WHERE id = ?', [res === 'superado' ? 15 : res === 'cumplido' ? 6 : -15, o.club_id]);
    if (o.club_id === userClub) {
      const msg = res === 'superado'
        ? `La directiva está encantada: objetivo superado (${OBJECTIVE_LABEL[o.kind]}). Presupuesto +12 % la próxima temporada.`
        : res === 'cumplido'
          ? `Objetivo cumplido (${OBJECTIVE_LABEL[o.kind]}). La directiva sube el presupuesto un 5 %.`
          : `No se ha cumplido el objetivo (${OBJECTIVE_LABEL[o.kind]}). La directiva recorta el presupuesto un 8 %, pero confía en ti.`;
      addNews(db, 'directiva', msg, userClub, null, { type: 'club' });
      out.push(msg);
    }
  }
  return out;
}
export function objectiveDelta(db: Db, season: number, clubId: number): number {
  return db.rows<{ delta: number | null }>('SELECT delta FROM objective WHERE season = ? AND club_id = ?', [season, clubId])[0]?.delta ?? 0;
}
export function objectiveOf(db: Db, season: number, clubId: number) {
  return db.rows<{ kind: string; target: string; result: string | null; delta: number | null }>('SELECT kind, target, result, delta FROM objective WHERE season = ? AND club_id = ?', [season, clubId])[0] ?? null;
}

/* ───────────── Entrenamiento individual ───────────── */

export type IndividualPlan = `grupo:${'off' | 'def' | 'fis' | 'men'}` | `attr:${AttrKey}` | `arq:${ArchetypeKey}` | `pos:${Pos}` | `st:${StyleKey}`;
/** Plazas de entrenamiento individual: 2 + nivel de instalaciones. */
export const trainingSlots = (facilities: number) => 2 + facilities;

export function planAttrs(plan: string): AttrKey[] {
  const [kind, v] = plan.split(':') as [string, string];
  if (kind === 'attr') return [v as AttrKey];
  if (kind === 'grupo') return ATTRS.filter((a) => a.group === v).map((a) => a.key);
  if (kind === 'arq') return archetypeKeys(v as ArchetypeKey);
  if (kind === 'pos') return POS_KEYS[v as Pos] ?? [];
  if (kind === 'st') return STYLE_ATTRS[v as StyleKey] ?? [];
  return [];
}
const POS_KEYS: Record<Pos, AttrKey[]> = {
  PG: ['hdl', 'pas', 'vis', 'perd'], SG: ['sht3', 'offb', 'cre', 'perd'], SF: ['sht2', 'drive', 'perd', 'dreb'],
  PF: ['post', 'dreb', 'intd', 'str'], C: ['intd', 'blk', 'dreb', 'post'],
};
/**
 * Mejora extra del plan individual en la evolución de verano: se reparten «puntos» entre los atributos del plan.
 * Puntos = 14 (≤ 19 años), 12 (20-21), 8 (22-24), 5 (25-28) o 2 (29+), × intensidad × instalaciones (v0.29: el doble).
 * Un solo atributo recibe los puntos × 0,7 (concentrado); un grupo, repartidos.
 */
/** v0.35: cuánto se nota un plan individual desde los 29 años, según lo que se entrene. */
export function planAge(key: AttrKey, age: number): number {
  if (age < 29) return 1;
  const phys = key === 'spd' || key === 'agi' || key === 'jmp' || key === 'str' || key === 'sta';
  const craft = ['sht2', 'sht3', 'ft', 'offb', 'pas', 'vis', 'iq', 'hlpd', 'ant', 'cons', 'post'].includes(key);
  return (phys ? 0.4 : craft ? 2 : 1.4) * (age <= 31 ? 1 : age <= 34 ? 0.75 : 0.45);
}
export function individualBonus(a: Attrs, plan: string, age: number, k: number, rng: Rng): Attrs {
  const keys = planAttrs(plan);
  if (!keys.length) return a;
  // v0.29: el doble que antes (7 / 6 / 4 / 2,5 / 1), para que el plan individual se note en una temporada.
  const pts = (age <= 19 ? 14 : age <= 21 ? 12 : age <= 24 ? 8 : age <= 28 ? 5 : 2) * k * (keys.length === 1 ? 0.7 : 1);
  const out = { ...a };
  const each = pts / keys.length;
  // v0.35: de veterano se sigue mejorando en lo que es oficio (tiro, pase, lectura, defensa); en lo físico, casi nada.
  for (const key of keys) out[key] = addSkill(out[key], each * planAge(key, age), rng);
  return out;
}
export function setIndividualPlan(db: Db, playerId: number, clubId: number, plan: string | null): MarketResult {
  const p = db.rows<{ name: string; club_id: number | null; youth: number }>('SELECT name, club_id, youth FROM player WHERE id = ?', [playerId])[0];
  if (!p || (p.club_id !== clubId && p.youth !== clubId)) return { ok: false, message: 'Solo puedes entrenar a jugadores de tu club o de tu cantera.' };
  const u = getUniverse(db)!;
  if (plan === null) {
    db.exec('DELETE FROM player_training WHERE player_id = ?', [playerId]);
    return { ok: true, message: `${p.name} vuelve al entrenamiento del grupo.` };
  }
  if (!planAttrs(plan).length) return { ok: false, message: 'Plan no válido.' };
  const fac = db.rows<{ facilities: number }>('SELECT facilities FROM club WHERE id = ?', [clubId])[0]!.facilities;
  const used = db.rows<{ n: number }>(
    'SELECT COUNT(*) AS n FROM player_training t JOIN player p ON p.id = t.player_id WHERE (p.club_id = ? OR p.youth = ?) AND t.player_id <> ?',
    [clubId, clubId, playerId],
  )[0]!.n;
  if (used >= trainingSlots(fac)) return { ok: false, message: `Ya usas las ${trainingSlots(fac)} plazas de entrenamiento individual. Mejora las instalaciones para tener más.` };
  transaction(db, () => {
    db.exec('INSERT OR REPLACE INTO player_training (player_id, plan, since) VALUES (?,?,?)', [playerId, plan, u.game_season]);
    bumpRevision(db);
  });
  return { ok: true, message: `Plan individual de ${p.name} guardado. Se nota cada semana y en verano.` };
}
export function trainingOverview(db: Db, clubId: number) {
  const u = getUniverse(db)!;
  const fac = db.rows<{ facilities: number }>('SELECT facilities FROM club WHERE id = ?', [clubId])[0]!.facilities;
  const rows = db.rows<{ id: number; name: string; pos1: string; birth_year: number; youth: number; ovr: number; plan: string | null; nationality: string; origin: string }>(
    `SELECT p.id, p.name, p.pos1, p.birth_year, p.youth, a.ovr, t.plan, p.nationality, p.origin FROM player p
     JOIN player_attributes a ON a.player_id = p.id AND a.season = ? LEFT JOIN player_training t ON t.player_id = p.id
     WHERE (p.club_id = ? OR p.youth = ?) AND p.retired = 0 ORDER BY p.youth > 0, a.ovr DESC`,
    [u.game_season, clubId, clubId],
  );
  return { slots: trainingSlots(fac), used: rows.filter((r) => r.plan).length, players: rows.map((r) => ({ ...r, age: u.game_season - r.birth_year })) };
}

/* ───────────── Cesiones ───────────── */

function roster(db: Db, clubId: number, season: number) {
  return db.rows<{ id: number; ovr: number; pos1: string }>(
    'SELECT p.id, a.ovr, p.pos1 FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ? WHERE p.club_id = ? AND p.retired = 0 ORDER BY a.ovr DESC',
    [season, clubId],
  );
}
/** Clubes (España y ligas europeas) que aceptarían a tu jugador cedido, con el rol que tendría allí. */
export function loanOptions(db: Db, playerId: number, full = false) {
  const u = getUniverse(db)!;
  const p = db.rows<{ ovr: number; nationality: string; pos1: string; club_id: number | null }>('SELECT a.ovr, p.nationality, p.pos1, p.club_id FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ? WHERE p.id = ?', [u.game_season, playerId])[0];
  if (!p) return [];
  const out: { club_id: number; name: string; comp: number; compShort: string; rank: number; role: RoleKey; minutes: number; share: number; teamOvr: number; euro: EuroStatus | null }[] = [];
  // v0.25: también clubes de las ligas europeas (Francia, Italia, Alemania, Turquía y Grecia), no solo España.
  for (const c of db.rows<{ id: number; name: string; competition_id: number; country: string; short: string }>(
    "SELECT c.id, c.name, c.competition_id, c.country, k.short FROM club c JOIN competition k ON k.id = c.competition_id WHERE c.competition_id IN (1, 2, 7, 8, 9, 10, 11) AND c.id <> ? ORDER BY c.competition_id, c.reputation DESC",
    [p.club_id],
  )) {
    const r = roster(db, c.id, u.game_season);
    if (r.length >= 16 || (c.country === 'ES' && cupoAllowsIn(db, c.id, p.nationality))) continue;
    const rank = r.filter((x) => x.ovr > p.ovr).length;
    if (rank > 9) continue; // allí no jugaría
    const role = expectedRole(rank, 25);
    const top = r.slice(0, 8);
    const teamOvr = top.length ? top.reduce((a, x) => a + x.ovr, 0) / top.length : 0;
    out.push({ club_id: c.id, name: c.name, comp: c.competition_id, compShort: c.short, rank: rank + 1, role, minutes: ROLE_INFO[role].min, share: rank < 5 ? 1 : rank < 8 ? 0.75 : 0.5, teamOvr: Math.round(teamOvr * 10) / 10, euro: null });
  }
  // v0.26: arriba los que le darían más minutos en el equipo de más nivel (un minuto vale lo que 1 punto de media del
  // equipo); ya no van primero los españoles.
  const score = (o: (typeof out)[number]) => o.minutes + (o.teamOvr - 65);
  out.sort((a, b) => score(b) - score(a));
  if (!full) return out.slice(0, 20);
  // v0.42: para el formulario, todos, con la competición europea que juega cada uno.
  return out.map((o) => ({ ...o, euro: euroStatus(db, o.club_id, u.game_season) }));
}
/**
 * v0.26: los clubes de la IA también ceden: con el mercado abierto, un joven (23 años o menos) que en su club no entra
 * en los 8 primeros se va cedido, a veces, a otro club donde jugaría 15 minutos o más. Como mucho 3 cesiones cada vez.
 */
export function aiLoans(db: Db, rng: Rng, userClub: number | null, max = 3): string[] {
  const u = getUniverse(db)!;
  const out: string[] = [];
  const cands = db.rows<{ id: number; name: string; club_id: number; ovr: number }>(
    `SELECT p.id, p.name, p.club_id, a.ovr FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ? JOIN club c ON c.id = p.club_id
     WHERE c.competition_id IN (1, 2, 7, 8, 9, 10, 11) AND p.club_id IS NOT ? AND p.retired = 0 AND p.injury_games = 0 AND ? - p.birth_year <= 23 AND a.ovr >= 55 AND p.id <> ${myId(db)}
       AND p.id NOT IN (SELECT player_id FROM loan) AND p.id NOT IN (SELECT player_id FROM precontract) ORDER BY p.potential_est DESC`,
    [u.game_season, userClub, u.game_season],
  );
  for (const p of cands) {
    if (out.length >= max) break;
    if (!rng.chance(0.3)) continue;
    const r = roster(db, p.club_id, u.game_season);
    const rank = r.findIndex((x) => x.id === p.id);
    if (rank < 8 || r.length < 13) continue;
    const opt = loanOptions(db, p.id).find((o) => o.club_id !== userClub && o.minutes >= 15);
    if (!opt) continue;
    // v0.31: una de cada tres, con opción de compra.
    const withOpt = rng.chance(0.33);
    db.exec('INSERT INTO loan (player_id, owner_id, club_id, season, share, day, option_fee) VALUES (?,?,?,?,?,?,?)', [p.id, p.club_id, opt.club_id, u.game_season, opt.share, u.game_day, withOpt ? optionFee(db, p.id) : null]);
    db.exec("INSERT INTO transfer (season, day, player_id, from_club, to_club, fee, salary, until, kind) VALUES (?,?,?,?,?,0,NULL,NULL,'cesion')", [u.game_season, u.game_day, p.id, p.club_id, opt.club_id]);
    db.exec('UPDATE player SET club_id = ? WHERE id = ?', [opt.club_id, p.id]);
    db.exec('DELETE FROM lineup WHERE player_id = ?', [p.id]);
    const from = db.rows<{ name: string; country: string }>('SELECT name, country FROM club WHERE id = ?', [p.club_id])[0]!;
    if (from.country === 'ES' || opt.comp <= 2) {
      const msg = `${p.name} se va cedido de ${from.name} a ${opt.name} hasta final de temporada${withOpt ? ' con opción de compra' : ''}.`;
      addNews(db, 'cesion', msg, opt.club_id, p.id, { type: 'player', id: p.id });
      out.push(msg);
    }
  }
  return out;
}
export function loanOut(db: Db, playerId: number, toClub: number, option = false): MarketResult {
  const u = getUniverse(db)!;
  const w = windowState(db);
  if (!w.open) return { ok: false, message: `${w.label}. Las cesiones se hacen con el mercado abierto.` };
  const p = db.rows<{ name: string; club_id: number | null }>('SELECT name, club_id FROM player WHERE id = ?', [playerId])[0];
  if (!p || p.club_id !== u.user_club_id) return { ok: false, message: 'Solo puedes ceder a jugadores de tu plantilla.' };
  if (db.rows('SELECT 1 FROM loan WHERE player_id = ?', [playerId]).length) return { ok: false, message: 'Ya está cedido.' };
  if (roster(db, p.club_id!, u.game_season).length <= 10) return { ok: false, message: 'No puedes quedarte con menos de 10 jugadores.' };
  const opt = loanOptions(db, playerId, true).find((o) => o.club_id === toClub);
  if (!opt) return { ok: false, message: 'Ese club ya no lo quiere.' };
  const club = db.rows<{ name: string }>('SELECT name FROM club WHERE id = ?', [toClub])[0]!.name;
  transaction(db, () => {
    db.exec('INSERT INTO loan (player_id, owner_id, club_id, season, share, day, option_fee) VALUES (?,?,?,?,?,?,?)', [playerId, p.club_id, toClub, u.game_season, opt.share, u.game_day, option ? optionFee(db, playerId) : null]);
    db.exec("INSERT INTO transfer (season, day, player_id, from_club, to_club, fee, salary, until, kind) VALUES (?,?,?,?,?,0,NULL,NULL,'cesion')", [u.game_season, u.game_day, playerId, p.club_id, toClub]);
    db.exec('UPDATE player SET club_id = ? WHERE id = ?', [toClub, playerId]);
    db.exec('DELETE FROM lineup WHERE player_id = ?', [playerId]);
    db.exec('DELETE FROM player_tendency WHERE player_id = ?', [playerId]);
    db.exec('DELETE FROM player_actions WHERE player_id = ?', [playerId]);
    addNews(db, 'cesion', `↔ ${p.name}, cedido a ${club} (paga el ${Math.round(opt.share * 100)} %)${option ? `; opción de compra ${fmtEur(optionFee(db, playerId))}` : ''}.`, u.user_club_id, playerId, { type: 'player', id: playerId });
    bumpRevision(db);
  });
  return { ok: true, message: `${p.name} se va cedido a ${club}. Allí sería ${ROLE_INFO[opt.role].label.toLowerCase()} (unos ${opt.minutes} minutos).` };
}
/**
 * v0.24: por qué su club no lo cedería (null si lo cede). Lo usan la cesión y los jugadores recomendados, para no
 * recomendar cesiones que luego su club rechaza.
 */
export function loanBlocker(db: Db, playerId: number): string | null {
  const u = getUniverse(db)!;
  const p = db.rows<{ club_id: number | null }>('SELECT club_id FROM player WHERE id = ?', [playerId])[0];
  if (!p || p.club_id === null) return 'No se puede pedir cedido.';
  if (isNcaaClub(db, p.club_id)) return NCAA_MSG;
  if (db.rows('SELECT 1 FROM club WHERE id = ? AND competition_id = 12', [p.club_id]).length) return 'Los equipos NBA no ceden jugadores a Europa.';
  if (db.rows('SELECT 1 FROM loan WHERE player_id = ?', [playerId]).length) return 'Ya está cedido.';
  const r = roster(db, p.club_id, u.game_season);
  const rank = r.findIndex((x) => x.id === playerId);
  if (rank >= 0 && rank < 8) return 'Su club no lo cede: cuenta con él en la rotación.';
  if (r.length <= 11) return 'Su club no lo cede: se quedaría corto de jugadores.';
  return null;
}
/** Pedir cedido a un jugador de otro club: lo deja si no está entre sus 8 mejores. Tú pagas la parte del sueldo que pidas. */
export function loanIn(db: Db, playerId: number, share: number, option = false): MarketResult {
  const u = getUniverse(db)!;
  const w = windowState(db);
  if (!w.open) return { ok: false, message: `${w.label}. Las cesiones se hacen con el mercado abierto.` };
  const p = db.rows<{ name: string; club_id: number | null; nationality: string; salary: number | null }>('SELECT p.name, p.club_id, p.nationality, c.salary FROM player p LEFT JOIN contract c ON c.player_id = p.id WHERE p.id = ?', [playerId])[0];
  if (!p || p.club_id === null || p.club_id === u.user_club_id) return { ok: false, message: 'No se puede pedir cedido.' };
  const block = loanBlocker(db, playerId);
  if (block) return { ok: false, message: block };
  if (share < 0.5) return { ok: false, message: 'Su club pide que pagues al menos la mitad del sueldo.' };
  if (roster(db, u.user_club_id!, u.game_season).length >= 16) return { ok: false, message: 'Tu plantilla ya tiene 16 jugadores.' };
  const cupo = cupoAllowsIn(db, u.user_club_id!, p.nationality);
  if (cupo) return { ok: false, message: cupo };
  const budget = wageLimit(db, u.user_club_id!);
  if (payroll(db, u.user_club_id!) + (p.salary ?? 0) * share > budget) return { ok: false, message: 'Su parte del sueldo no cabe en tu presupuesto.' };
  transaction(db, () => {
    db.exec('INSERT INTO loan (player_id, owner_id, club_id, season, share, day, option_fee) VALUES (?,?,?,?,?,?,?)', [playerId, p.club_id, u.user_club_id, u.game_season, share, u.game_day, option ? optionFee(db, playerId) : null]);
    db.exec("INSERT INTO transfer (season, day, player_id, from_club, to_club, fee, salary, until, kind) VALUES (?,?,?,?,?,0,NULL,NULL,'cesion')", [u.game_season, u.game_day, playerId, p.club_id, u.user_club_id]);
    aiRefillNationals(db, p.club_id!);
    db.exec('UPDATE player SET club_id = ? WHERE id = ?', [u.user_club_id, playerId]);
    db.exec('DELETE FROM lineup WHERE player_id = ?', [playerId]);
    addNews(db, 'cesion', `↔ Llega cedido ${p.name} (pagas el ${Math.round(share * 100)} %)${option ? `; opción de compra ${fmtEur(optionFee(db, playerId))}, ejercible en su ficha` : ''}.`, u.user_club_id, playerId, { type: 'player', id: playerId });
    bumpRevision(db);
  });
  return { ok: true, message: `${p.name} llega cedido hasta final de temporada${option ? ' con opción de compra' : ''}.` };
}
/** Recuperar a un cedido (con el mercado abierto). */
export function recallLoan(db: Db, playerId: number): MarketResult {
  const u = getUniverse(db)!;
  const l = db.rows<{ owner_id: number; club_id: number; name: string }>('SELECT l.owner_id, l.club_id, p.name FROM loan l JOIN player p ON p.id = l.player_id WHERE l.player_id = ?', [playerId])[0];
  if (!l) return { ok: false, message: 'No está cedido.' };
  const w = windowState(db);
  if (!w.open) return { ok: false, message: `${w.label}. Solo se puede recuperar con el mercado abierto.` };
  if (l.owner_id !== u.user_club_id && l.club_id !== u.user_club_id) return { ok: false, message: 'No es cosa tuya.' };
  transaction(db, () => {
    db.exec('UPDATE player SET club_id = ? WHERE id = ?', [l.owner_id, playerId]);
    db.exec('DELETE FROM lineup WHERE player_id = ?', [playerId]);
    db.exec('DELETE FROM loan WHERE player_id = ?', [playerId]);
    addNews(db, 'cesion', `Termina la cesión de ${l.name}.`, u.user_club_id, playerId, { type: 'player', id: playerId });
    bumpRevision(db);
  });
  return { ok: true, message: `Termina la cesión de ${l.name}.` };
}
/** Al acabar la temporada, cada cedido vuelve a su club. */
export function endLoans(db: Db, userClub: number | null, events: string[]) {
  // v0.31: antes de volver, los clubes de la IA deciden si ejercen la opción de compra (si les ha funcionado).
  for (const l of db.rows<{ player_id: number; owner_id: number; club_id: number; name: string; option_fee: number; season: number }>('SELECT l.player_id, l.owner_id, l.club_id, p.name, l.option_fee, l.season FROM loan l JOIN player p ON p.id = l.player_id WHERE l.option_fee IS NOT NULL AND p.retired = 0')) {
    if (l.club_id === userClub || !aiWantsOption(db, l.player_id, l.club_id, l.season, l.option_fee)) {
      if (l.owner_id === userClub) events.push(`${l.name}: ${db.rows<{ name: string }>('SELECT name FROM club WHERE id = ?', [l.club_id])[0]?.name ?? 'su club'} no ejerce la opción de compra y vuelve.`);
      continue;
    }
    buyOut(db, l.player_id, l.owner_id, l.club_id, l.option_fee);
    if (l.owner_id === userClub || l.club_id === userClub) events.push(`${l.name}: ${db.rows<{ name: string }>('SELECT name FROM club WHERE id = ?', [l.club_id])[0]?.name ?? 'su club'} ejerce la opción de compra (${fmtEur(l.option_fee)}).`);
  }
  for (const l of db.rows<{ player_id: number; owner_id: number; club_id: number; name: string }>('SELECT l.player_id, l.owner_id, l.club_id, p.name FROM loan l JOIN player p ON p.id = l.player_id')) {
    db.exec('UPDATE player SET club_id = ? WHERE id = ? AND retired = 0', [l.owner_id, l.player_id]);
    db.exec('DELETE FROM lineup WHERE player_id = ?', [l.player_id]);
    if (l.owner_id === userClub) events.push(`${l.name} vuelve de su cesión.`);
  }
  db.exec('DELETE FROM loan');
}
export function loansOf(db: Db, clubId: number) {
  const u = getUniverse(db)!;
  const rows = db.rows<{ player_id: number; name: string; owner_id: number; club_id: number; owner: string; club: string; share: number; option_fee: number | null; gp: number | null; sec: number | null; pts: number | null; reb: number | null; ast: number | null; val: number | null; ovr: number; age: number; pos1: string }>(
    `SELECT l.player_id, p.name, l.owner_id, l.club_id, o.name AS owner, c.name AS club, l.share, l.option_fee, p.pos1, ? - p.birth_year AS age,
       (SELECT ovr FROM player_attributes a WHERE a.player_id = l.player_id AND a.season = ?) AS ovr,
       (SELECT SUM(gp) FROM player_season_stats s WHERE s.player_id = l.player_id AND s.season = ? AND s.club_id = l.club_id) AS gp,
       (SELECT SUM(sec) FROM player_season_stats s WHERE s.player_id = l.player_id AND s.season = ? AND s.club_id = l.club_id) AS sec,
       (SELECT SUM(pts) FROM player_season_stats s WHERE s.player_id = l.player_id AND s.season = ? AND s.club_id = l.club_id) AS pts,
       (SELECT SUM(orb + drb) FROM player_season_stats s WHERE s.player_id = l.player_id AND s.season = ? AND s.club_id = l.club_id) AS reb,
       (SELECT SUM(ast) FROM player_season_stats s WHERE s.player_id = l.player_id AND s.season = ? AND s.club_id = l.club_id) AS ast,
       (SELECT SUM(pts + orb + drb + ast + stl + blk + fd - (fga2 + fga3 - fgm2 - fgm3) - (fta - ftm) - tov - pf - blka) FROM player_season_stats s WHERE s.player_id = l.player_id AND s.season = ? AND s.club_id = l.club_id) AS val
     FROM loan l JOIN player p ON p.id = l.player_id JOIN club o ON o.id = l.owner_id JOIN club c ON c.id = l.club_id
     WHERE l.owner_id = ? OR l.club_id = ?`,
    [u.game_season, u.game_season, u.game_season, u.game_season, u.game_season, u.game_season, u.game_season, u.game_season, clubId, clubId],
  );
  // v0.13: minutos en los últimos 5 partidos de su club (si es una liga con hoja de partido).
  return rows.map((r) => {
    const games = db.rows<{ id: number }>("SELECT id FROM game WHERE season = ? AND status = 'jugado' AND (home_id = ? OR away_id = ?) ORDER BY day DESC, id DESC LIMIT 5", [u.game_season, r.club_id, r.club_id]).map((g) => g.id);
    const last = games.map((g) => db.rows<{ sec: number }>('SELECT sec FROM game_player_box WHERE game_id = ? AND player_id = ?', [g, r.player_id])[0]?.sec ?? 0);
    return { ...r, last5: games.length ? last.reduce((a, b) => a + b, 0) / 60 / games.length : null, mine: r.owner_id === clubId, euro: euroStatus(db, r.club_id, u.game_season) };
  });
}

/* ───────────── Desarrollo por minutos ───────────── */

/**
 * Los menores de 24 que juegan mucho mejoran algo más; los que no juegan, se estancan.
 * ≥ 20 min por partido: +1 en 3 atributos clave de su puesto; < 6 min (con al menos 10 partidos posibles): −1 en 2.
 */
export function minutesDevelopment(a: Attrs, pos: Pos, age: number, mpg: number | null, rng: Rng): Attrs {
  if (age > 23 || mpg === null) return a;
  const out = { ...a };
  const keys = POS_KEYS[pos];
  if (mpg >= 20) for (const k of rng.shuffle([...keys]).slice(0, 3)) out[k] = Math.min(99, out[k] + 1);
  else if (mpg < 6) for (const k of rng.shuffle([...keys]).slice(0, 2)) out[k] = Math.max(1, out[k] - 1);
  return out;
}

/* ───────────── Informe semanal del ayudante ───────────── */

export function assistantReport(db: Db, clubId: number) {
  const u = getUniverse(db)!;
  const round = leagueRoundPlayed(db, u.game_season);
  if (round === 0 || round % 6 !== 0) return;
  if (db.rows("SELECT 1 FROM news WHERE kind = 'ayudante' AND season = ? AND text LIKE ?", [u.game_season, `Jornada ${round}:%`]).length) return;
  const tired = db.rows<{ name: string }>('SELECT name FROM player WHERE club_id = ? AND fatigue > 0.35 ORDER BY fatigue DESC LIMIT 3', [clubId]).map((r) => r.name);
  const sad = db.rows<{ name: string }>('SELECT name FROM player WHERE club_id = ? AND morale < 45 ORDER BY morale LIMIT 3', [clubId]).map((r) => r.name);
  const chem = db.rows<{ chemistry: number }>('SELECT chemistry FROM club WHERE id = ?', [clubId])[0]!.chemistry;
  const parts = [
    `química ${chem >= 65 ? 'muy buena' : chem >= 50 ? 'correcta' : 'mejorable'} (${Math.round(chem)})`,
    tired.length ? `cargados: ${tired.join(', ')}` : '',
    sad.length ? `descontentos: ${sad.join(', ')}` : '',
  ].filter(Boolean);
  addNews(db, 'ayudante', `Jornada ${round}: ${parts.join('; ')}.`, clubId, null, { type: 'club' });
}

void ATTR_KEYS;
void mixSeed;

/* ───────────── v0.31: opción de compra ───────────── */
const fmtEur = (x: number) => (x >= 1e6 ? `${(x / 1e6).toLocaleString('es-ES', { maximumFractionDigits: 2 })} M€` : `${Math.round(x / 1000).toLocaleString('es-ES')} mil €`);
/**
 * Precio de la opción: lo que su club pediría hoy por él × 1,15 (redondeado a 25.000 €), como mínimo 50.000 €. Se fija
 * al cederlo y no cambia aunque mejore.
 */
export function optionFee(db: Db, playerId: number): number {
  const w = sellerWants(db, playerId).wanted;
  return Math.max(50_000, Math.round((w * 1.15) / 25_000) * 25_000);
}
/** La IA compra si ha jugado 18 minutos o más por partido, es de sus 8 mejores y le cabe en la caja. */
function aiWantsOption(db: Db, playerId: number, clubId: number, season: number, fee: number): boolean {
  const s = db.rows<{ sec: number | null; gp: number | null }>('SELECT SUM(sec) AS sec, SUM(gp) AS gp FROM player_season_stats WHERE player_id = ? AND season = ? AND club_id = ?', [playerId, season, clubId])[0];
  const mpg = s?.gp ? Number(s.sec ?? 0) / Number(s.gp) / 60 : 0;
  const rank = roster(db, clubId, season).findIndex((x) => x.id === playerId);
  const cash = db.rows<{ cash: number; budget: number }>('SELECT cash, budget FROM club WHERE id = ?', [clubId])[0];
  const until = db.rows<{ until: number }>('SELECT until FROM contract WHERE player_id = ?', [playerId])[0]?.until ?? 0;
  if (until <= season) return false; // acaba contrato: no se paga por él
  return mpg >= 18 && rank >= 0 && rank < 8 && !!cash && (cash.cash >= fee || cash.budget * 0.15 >= fee);
}
/** Pasa al jugador al club que lo tenía cedido: paga la opción y su contrato sigue igual con el club nuevo. */
function buyOut(db: Db, playerId: number, ownerId: number, clubId: number, fee: number) {
  const u = getUniverse(db)!;
  cashReason(db, 'Opción de compra');
  db.exec('UPDATE club SET cash = cash - ? WHERE id = ?', [fee, clubId]);
  cashReason(db, 'Opción de compra');
  db.exec('UPDATE club SET cash = cash + ? WHERE id = ?', [fee, ownerId]);
  db.exec('UPDATE contract SET club_id = ? WHERE player_id = ?', [clubId, playerId]);
  db.exec('UPDATE player SET club_id = ? WHERE id = ?', [clubId, playerId]);
  db.exec('DELETE FROM loan WHERE player_id = ?', [playerId]);
  db.exec("INSERT INTO transfer (season, day, player_id, from_club, to_club, fee, salary, until, kind) VALUES (?,?,?,?,?,?,NULL,NULL,'traspaso')", [u.game_season, u.game_day, playerId, ownerId, clubId, fee]);
}
/** Ejercer tú la opción de compra de un cedido en tu club (cualquier día hasta que empiece la temporada siguiente). */
export function exerciseOption(db: Db, playerId: number): MarketResult {
  const u = getUniverse(db)!;
  const l = db.rows<{ owner_id: number; club_id: number; option_fee: number | null; name: string }>('SELECT l.owner_id, l.club_id, l.option_fee, p.name FROM loan l JOIN player p ON p.id = l.player_id WHERE l.player_id = ?', [playerId])[0];
  if (!l || l.club_id !== u.user_club_id) return { ok: false, message: 'No está cedido en tu club.' };
  if (!l.option_fee) return { ok: false, message: 'Esta cesión no tiene opción de compra.' };
  const cash = db.rows<{ cash: number }>('SELECT cash FROM club WHERE id = ?', [u.user_club_id])[0]!.cash;
  if (cash < l.option_fee) return { ok: false, message: `No tienes caja: la opción cuesta ${fmtEur(l.option_fee)} y tienes ${fmtEur(Math.max(0, cash))}.` };
  transaction(db, () => {
    buyOut(db, playerId, l.owner_id, l.club_id, l.option_fee!);
    addNews(db, 'fichaje', `✅ Compras a ${l.name} por ${fmtEur(l.option_fee!)} (mismo contrato).`, u.user_club_id, playerId, { type: 'player', id: playerId });
    bumpRevision(db);
  });
  return { ok: true, message: `${l.name} ya es tuyo (${fmtEur(l.option_fee)}).` };
}
