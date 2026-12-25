/**
 * Promesas y peticiones de salida (v0.9).
 *
 * Promesa: al fichar o renovar le prometes un papel (titular, rotación o unos minutos). A cambio pide menos:
 *   titular (25 min) −10 %, rotación (17 min) −5 %, minutos N: −10 % con 25 o más, −5 % con 17 o más, −2 % con 10 o más.
 * Tras cada partido se miran sus minutos de los últimos 5: si juega 4 o más por debajo de lo prometido,
 * suma un aviso (y −3 de moral) si además su media de la temporada en tu club está 3 o más por debajo (v0.16); si
 * cumple, se le quita uno. Con 5 avisos la promesa está rota: −15 de moral,
 * pide salir y ya no se cree tus promesas (no hay rebaja con él) hasta que pase la temporada siguiente (v0.16).
 *
 * Petición de salida: 8 partidos seguidos con la moral por debajo de 35 (o una promesa rota).
 * Mientras quiere salir rinde algo menos (−3 en todos sus atributos). Opciones: ponerlo en venta (le llegan más
 * ofertas), prometerle minutos (vuelve a estar contento si cumples) o hablar con él (sale bien con probabilidad
 * 0,35 + liderazgo / 200 + moral / 300; una vez cada 6 días).
 */
import { type Db, bumpRevision, transaction } from './schema';
import { getUniverse, loadTeam } from './season';
import { type TalkKind, planRotation, rotPlayerOf } from './rotation';
export type { TalkKind } from './rotation';
import { addNews, type MarketResult } from './market';

export type PromiseKind = 'titular' | 'rotacion' | 'minutos';
export interface PromiseTerms { kind: PromiseKind; minutes: number }
export const PROMISE_LABEL: Record<PromiseKind, string> = { titular: 'Titular', rotacion: 'Rotación', minutos: 'Minutos' };

export function promiseMinutes(t: PromiseTerms): number {
  return t.kind === 'titular' ? 25 : t.kind === 'rotacion' ? 17 : Math.max(5, Math.min(34, Math.round(t.minutes)));
}
export function promiseDiscount(t: PromiseTerms | null | undefined): number {
  if (!t) return 0;
  const m = promiseMinutes(t);
  return m >= 25 ? 0.1 : m >= 17 ? 0.05 : m >= 10 ? 0.02 : 0;
}
/** ¿Se fía todavía de tus promesas? Si le rompiste una, no. */
export function trustsPromises(db: Db, playerId: number, clubId: number): boolean {
  return !db.rows('SELECT 1 FROM promise WHERE player_id = ? AND club_id = ? AND broken = 1', [playerId, clubId]).length;
}
/** Rebaja efectiva para este jugador con este club. */
export function effectiveDiscount(db: Db, playerId: number, clubId: number, t: PromiseTerms | null | undefined): number {
  return t && trustsPromises(db, playerId, clubId) ? promiseDiscount(t) : 0;
}

export function makePromise(db: Db, playerId: number, clubId: number, t: PromiseTerms) {
  const u = getUniverse(db)!;
  const season = u.phase === 'fin' ? u.game_season + 1 : u.game_season;
  db.exec('INSERT OR REPLACE INTO promise (player_id, club_id, season, kind, minutes, strikes, broken) VALUES (?,?,?,?,?,0,0)', [playerId, clubId, season, t.kind, promiseMinutes(t)]);
}

export function promiseOf(db: Db, playerId: number) {
  return db.rows<{ club_id: number; season: number; kind: PromiseKind; minutes: number; strikes: number; broken: number }>('SELECT club_id, season, kind, minutes, strikes, broken FROM promise WHERE player_id = ?', [playerId])[0] ?? null;
}

/**
 * Tras un partido del club del usuario: revisa promesas y descontento. Devuelve el ajuste de moral de cada
 * jugador y una nota. `mins` son los minutos medios recientes y `injured` los lesionados (no cuentan).
 */
export function reviewPromises(db: Db, clubId: number, mins: Map<number, number>, injured: Set<number>): Map<number, { delta: number; note: string | null }> {
  const u = getUniverse(db)!;
  const out = new Map<number, { delta: number; note: string | null }>();
  for (const p of db.rows<{ player_id: number; minutes: number; strikes: number; broken: number; season: number; name: string }>(
    'SELECT k.player_id, k.minutes, k.strikes, k.broken, k.season, p.name FROM promise k JOIN player p ON p.id = k.player_id WHERE k.club_id = ? AND p.club_id = ?',
    [clubId, clubId],
  )) {
    if (p.broken || p.season !== u.game_season || injured.has(p.player_id)) continue;
    const got = mins.get(p.player_id) ?? 0;
    // v0.16: cuenta su media de la temporada en tu club, no solo los últimos partidos: un par de partidos con menos
    // minutos no le enfadan si en la temporada está cumpliendo.
    const ss = db.rows<{ sec: number | null; gp: number | null }>("SELECT SUM(sec) AS sec, SUM(gp) AS gp FROM player_season_stats WHERE player_id = ? AND club_id = ? AND season = ? AND source = 'sim'", [p.player_id, clubId, u.game_season])[0];
    const seasonAvg = ss?.gp ? Number(ss.sec) / 60 / Number(ss.gp) : got;
    if (got < p.minutes - 4 && seasonAvg < p.minutes - 3) {
      const strikes = p.strikes + 1;
      if (strikes >= 5) {
        db.exec('UPDATE promise SET strikes = ?, broken = 1 WHERE player_id = ?', [strikes, p.player_id]);
        db.exec('UPDATE player SET wants_out = 1 WHERE id = ?', [p.player_id]);
        addNews(db, 'peticion', `${p.name} se siente engañado: le prometiste unos ${p.minutes} minutos y juega ${got.toFixed(0)}. Pide salir.`, clubId, p.player_id, { type: 'request', id: p.player_id });
        out.set(p.player_id, { delta: -15, note: `No cumpliste tu promesa (${p.minutes} min): quiere irse` });
      } else {
        db.exec('UPDATE promise SET strikes = ? WHERE player_id = ?', [strikes, p.player_id]);
        if (strikes === 3) addNews(db, 'moral', `${p.name} te recuerda que le prometiste unos ${p.minutes} minutos (juega ${got.toFixed(0)}).`, clubId, p.player_id, { type: 'player', id: p.player_id });
        out.set(p.player_id, { delta: -3, note: `Le prometiste ${p.minutes} min y juega ${got.toFixed(0)}` });
      }
    } else if (p.strikes > 0) {
      db.exec('UPDATE promise SET strikes = strikes - 1 WHERE player_id = ?', [p.player_id]);
    }
  }
  return out;
}

/** Cuenta los partidos seguidos con la moral baja y, si se alarga, el jugador pide salir. */
export function trackUnhappiness(db: Db, clubId: number, playerId: number, name: string, morale: number) {
  if (morale < 35) {
    const p = db.rows<{ unhappy: number; wants_out: number }>('SELECT unhappy, wants_out FROM player WHERE id = ?', [playerId])[0]!;
    const n = p.unhappy + 1;
    db.exec('UPDATE player SET unhappy = ? WHERE id = ?', [n, playerId]);
    if (n >= 8 && !p.wants_out) {
      db.exec('UPDATE player SET wants_out = 1 WHERE id = ?', [playerId]);
      addNews(db, 'peticion', `${name} pide salir: lleva semanas descontento. Puedes venderlo, prometerle minutos o hablar con él.`, clubId, playerId, { type: 'request', id: playerId });
    }
  } else {
    db.exec('UPDATE player SET unhappy = MAX(0, unhappy - 1) WHERE id = ?', [playerId]);
  }
}

/** Respuesta del entrenador a una petición de salida. */
export function handleRequest(db: Db, playerId: number, action: 'vender' | 'prometer' | 'hablar' | 'quitar', minutes?: number): MarketResult {
  const u = getUniverse(db)!;
  const p = db.rows<{ name: string; club_id: number | null; wants_out: number; morale: number; lead: number; last_talk: number | null; listed: number }>(
    'SELECT p.name, p.club_id, p.wants_out, p.morale, a.lead, p.last_talk, p.listed FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ? WHERE p.id = ?',
    [u.game_season, playerId],
  )[0];
  if (!p || p.club_id !== u.user_club_id) return { ok: false, message: 'No es jugador tuyo.' };
  return transaction(db, () => {
    let r: MarketResult;
    if (action === 'vender') {
      db.exec('UPDATE player SET listed = 1 WHERE id = ?', [playerId]);
      // v0.37: también se puede poner en venta a quien no lo ha pedido; no le hace gracia.
      if (!p.wants_out) db.exec('UPDATE player SET morale = MAX(0, morale - 6), mood_note = ? WHERE id = ?', ['No le gusta que lo hayas puesto en venta', playerId]);
      r = { ok: true, message: `${p.name} está en la lista de transferibles: le llegarán más ofertas (algo más baratas) y pactar su salida cuesta menos.${p.wants_out ? '' : ' No le ha gustado (−6 de moral).'}` };
    } else if (action === 'quitar') {
      db.exec('UPDATE player SET listed = 0 WHERE id = ?', [playerId]);
      r = { ok: true, message: `${p.name} sale de la lista de transferibles.` };
    } else if (action === 'prometer') {
      if (!trustsPromises(db, playerId, p.club_id!)) {
        r = { ok: false, message: `${p.name} ya no se cree tus promesas.` };
      } else {
        makePromise(db, playerId, p.club_id!, { kind: 'minutos', minutes: minutes ?? 20 });
        db.exec('UPDATE player SET wants_out = 0, unhappy = 0, morale = MIN(100, morale + 10), mood_note = ? WHERE id = ?', [`Le has prometido unos ${minutes ?? 20} minutos`, playerId]);
        r = { ok: true, message: `${p.name} se queda… si le das unos ${minutes ?? 20} minutos. Pon sus minutos en Quinteto.` };
      }
    } else {
      if (p.last_talk !== null && u.game_day - p.last_talk < 6 && u.game_day >= p.last_talk) {
        r = { ok: false, message: `Ya hablaste con ${p.name} hace poco. Espera unos días.` };
      } else {
        db.exec('UPDATE player SET last_talk = ? WHERE id = ?', [u.game_day, playerId]);
        const chance = 0.35 + p.lead / 200 + p.morale / 300;
        const roll = ((playerId * 9301 + u.game_day * 49297 + u.game_season) % 233280) / 233280;
        if (roll < chance) {
          db.exec('UPDATE player SET wants_out = 0, unhappy = 0, morale = MIN(100, morale + 12), mood_note = ? WHERE id = ?', ['Ha hablado con el entrenador y está más tranquilo', playerId]);
          r = { ok: true, message: `Buena charla: ${p.name} se calma y se compromete con el equipo.` };
        } else {
          db.exec('UPDATE player SET morale = MAX(0, morale - 5) WHERE id = ? ', [playerId]);
          r = { ok: false, message: `${p.name} no queda convencido. Sigue queriendo salir.` };
        }
      }
    }
    bumpRevision(db);
    return r;
  });
}

/* ───────────── Charlas sobre su papel (v0.14) ───────────── */

/** Minutos que le da el plan del entrenador con los papeles actuales y los que le daría en automático. */
export function planFor(db: Db, clubId: number, playerId: number): { now: number; auto: number } {
  const u = getUniverse(db)!;
  const team = loadTeam(db, clubId, u.game_season);
  const roles = team.lineup?.roles ?? {};
  const players = team.players.map((p) => rotPlayerOf(p, roles[p.id] && roles[p.id] !== 'rot' ? roles[p.id] : undefined));
  const now = planRotation(players).get(playerId)?.min ?? 0;
  const auto = planRotation(players.map((p) => (p.id === playerId ? { ...p, role: undefined } : p))).get(playerId)?.min ?? now;
  return { now, auto };
}

/**
 * Charla con un jugador (una cada 6 días con cada uno):
 *  - Explicarle su papel: lo acepta con probabilidad 0,45 + 0,25 si está bajo de forma (−2 o menos) − 0,25 si está
 *    en racha (3 o más) + 0,2 si el plan no le quita más de 3 minutos respecto a lo que le daría el entrenador en
 *    automático − 0,2 si le quita más de 8 + (liderazgo − 50)/200 + (disciplina − 50)/250 + (moral − 50)/250
 *    − 0,1 si es de las dos estrellas del equipo (entre 0,1 y 0,9). Si acepta, durante 10 partidos espera los
 *    minutos que hablasteis (−1 de moral); si no, −6 de moral.
 *  - Darle confianza: +7 de moral y +1,5 de forma si está por debajo de 65 de moral o con la forma en negativo; si no, +2.
 *  - Exigirle más: si está bajo de forma (−2 o menos), reacciona con probabilidad 0,45 + (disciplina − 50)/150
 *    + (experiencia − 50)/300: +3 de forma y −2 de moral; si no, −7 de moral. Si no está bajo de forma, −4 de moral.
 */
export function talkToPlayer(db: Db, playerId: number, kind: TalkKind): MarketResult {
  const u = getUniverse(db)!;
  const p = db.rows<{ name: string; club_id: number | null; morale: number; form: number; lead: number; disc: number; exp: number; last_talk: number | null; ovr: number }>(
    'SELECT p.name, p.club_id, p.morale, p.form, a.lead, a.disc, a.exp, p.last_talk, a.ovr FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ? WHERE p.id = ?',
    [u.game_season, playerId],
  )[0];
  if (!p || p.club_id !== u.user_club_id) return { ok: false, message: 'No es jugador tuyo.' };
  if (p.last_talk !== null && u.game_day - p.last_talk < 6 && u.game_day >= p.last_talk) return { ok: false, message: `Ya hablaste con ${p.name} hace poco. Espera unos días.` };
  const roll = ((playerId * 9301 + u.game_day * 49297 + u.game_season * 7 + kind.length * 131) % 233280) / 233280;
  const first = p.name.split(' ')[0];
  return transaction(db, () => {
    db.exec('UPDATE player SET last_talk = ? WHERE id = ?', [u.game_day, playerId]);
    let r: MarketResult;
    if (kind === 'papel') {
      const plan = planFor(db, p.club_id!, playerId);
      const stars = db.rows<{ id: number }>(
        'SELECT p.id FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ? WHERE p.club_id = ? AND p.retired = 0 ORDER BY a.ovr DESC LIMIT 2',
        [u.game_season, p.club_id],
      ).some((x) => x.id === playerId);
      const cut = plan.auto - plan.now;
      const chance = Math.max(0.1, Math.min(0.9,
        0.45 + (p.form <= -2 ? 0.25 : 0) - (p.form >= 3 ? 0.25 : 0) + (cut <= 3 ? 0.2 : 0) - (cut > 8 ? 0.2 : 0)
        + (p.lead - 50) / 200 + (p.disc - 50) / 250 + (p.morale - 50) / 250 - (stars ? 0.1 : 0)));
      const m = Math.round(plan.now);
      if (roll < chance) {
        db.exec('UPDATE player SET accept_min = ?, accept_left = 10, morale = MAX(0, morale - 1), mood_note = ? WHERE id = ?', [plan.now, `Acepta su papel: unos ${m} minutos`, playerId]);
        r = { ok: true, message: `${first} lo entiende: sabe que jugará unos ${m} minutos${p.form <= -2 ? ' hasta que recupere la forma' : ''}. No se quejará en las próximas semanas.` };
      } else {
        db.exec('UPDATE player SET morale = MAX(0, morale - 6), mood_note = ? WHERE id = ?', ['No entiende por qué juega menos', playerId]);
        r = { ok: false, message: `${first} no lo acepta: cree que merece más que unos ${m} minutos${cut > 8 ? ' (el cuerpo técnico le daría bastantes más)' : ''}.` };
      }
    } else if (kind === 'confianza') {
      if (p.morale < 65 || p.form < 0) {
        db.exec('UPDATE player SET morale = MIN(100, morale + 7), form = MIN(10, form + 1.5), mood_note = ? WHERE id = ?', ['El entrenador le ha dado confianza', playerId]);
        r = { ok: true, message: `${first} agradece la confianza: sale de la charla más suelto (+7 de moral).` };
      } else {
        db.exec('UPDATE player SET morale = MIN(100, morale + 2) WHERE id = ?', [playerId]);
        r = { ok: true, message: `${first} ya estaba bien; lo agradece (+2 de moral).` };
      }
    } else {
      if (p.form <= -2) {
        const chance = 0.45 + (p.disc - 50) / 150 + (p.exp - 50) / 300;
        if (roll < chance) {
          db.exec('UPDATE player SET form = MIN(10, form + 3), morale = MAX(0, morale - 2), mood_note = ? WHERE id = ?', ['Se ha picado tras la charla y quiere demostrar', playerId]);
          r = { ok: true, message: `${first} se pica y promete responder en la pista (+3 de forma).` };
        } else {
          db.exec('UPDATE player SET morale = MAX(0, morale - 7), mood_note = ? WHERE id = ?', ['Se tomó mal la bronca del entrenador', playerId]);
          r = { ok: false, message: `${first} se lo toma mal (−7 de moral).` };
        }
      } else {
        db.exec('UPDATE player SET morale = MAX(0, morale - 4), mood_note = ? WHERE id = ?', ['No entiende por qué le exige más si está rindiendo', playerId]);
        r = { ok: false, message: `${first} no entiende la bronca: está rindiendo bien (−4 de moral).` };
      }
    }
    bumpRevision(db);
    return r;
  });
}

/**
 * v0.28: jugadores de los clubes de la IA. Con la moral por debajo de 40 durante 6 partidos piden el traspaso y su
 * club los pone en la lista de transferibles (más baratos y con menos reparos a bajar de nivel). Si se les pasa
 * (moral 55 o más y sin partidos de enfado pendientes), retiran la petición.
 */
export function trackUnhappinessAI(db: Db, clubId: number, playerId: number, name: string, morale: number, ovr: number) {
  const p = db.rows<{ unhappy: number; wants_out: number }>('SELECT unhappy, wants_out FROM player WHERE id = ?', [playerId])[0];
  if (!p) return;
  if (morale < 40) {
    const n = p.unhappy + 1;
    db.exec('UPDATE player SET unhappy = ? WHERE id = ?', [n, playerId]);
    if (n >= 6 && !p.wants_out) {
      db.exec('UPDATE player SET wants_out = 1, listed = 1 WHERE id = ?', [playerId]);
      const club = db.rows<{ name: string }>('SELECT name FROM club WHERE id = ?', [clubId])[0]?.name ?? '';
      if (ovr >= 62) addNews(db, 'fichaje', `${name} pide el traspaso: no está contento en ${club}, que lo pone en la lista de transferibles (más barato).`, clubId, playerId, { type: 'player', id: playerId });
    }
  } else {
    const n = Math.max(0, p.unhappy - 1);
    db.exec('UPDATE player SET unhappy = ? WHERE id = ?', [n, playerId]);
    if (p.wants_out && n === 0 && morale >= 55) db.exec('UPDATE player SET wants_out = 0, listed = 0 WHERE id = ?', [playerId]);
  }
}
