/**
 * v0.23: agentes que te ofrecen a sus jugadores.
 *
 * A partir de la jornada 40 (y hasta que acabe la temporada) el agente de un jugador al que le acaba el contrato puede
 * llamarte si cree que tu equipo le conviene: tendría minutos (entraría entre tus siete mejores), tu club no le
 * supone bajar de nivel, encaja con tu estilo de juego, es joven con margen de mejora o tu equipo va arriba y puede
 * ganar títulos. Como mucho una llamada cada 12 días y 5 por temporada, y nunca dos veces por el mismo jugador.
 * Se pueden desactivar desde la bandeja de entrada.
 * v0.24: solo llaman por jugadores que aceptarían negociar contigo (lo mismo que su ficha) y cuyo sueldo te cabe en
 * lo que tienes para la temporada que viene (con la caja, si usas caja común), y como mucho 4 puntos de media por
 * encima de tu mejor jugador.
 */
import { ATTR_KEYS, type Attrs } from './attributes';
import { type Db, getSetting, setSetting } from './schema';
import { getUniverse, loadTeam } from './season';
import { addNews, nextSeasonMoney, preInfo } from './market';
import { playerStepDown } from './transfers';
import { NCAA } from './leagues';
import { STYLES, clubStyleWeights, styleFit, styleScores } from './style';
import { Rng, mixSeed } from './rng';
import { marketSuggestions } from './advisor';
import { windowState } from './transfers';

export const AGENTS_OFF = 'agents.off';
const GAP = 12;
const PER_SEASON = 5;
const FROM_DAY = 40;
const eur = (x: number) => (x >= 1e6 ? `${(x / 1e6).toLocaleString('es-ES', { maximumFractionDigits: 2 })} M€` : `${Math.round(x / 1000).toLocaleString('es-ES')} mil €`);

export function agentsEnabled(db: Db): boolean {
  return getSetting(db, AGENTS_OFF) !== '1';
}
export function setAgents(db: Db, on: boolean): { ok: boolean; message: string } {
  setSetting(db, AGENTS_OFF, on ? '0' : '1');
  return { ok: true, message: on ? 'Los agentes podrán volver a ofrecerte jugadores.' : 'Los agentes ya no te ofrecerán jugadores.' };
}

/** Interés del jugador en tu club (más de 1: su agente te llamaría). Devuelve también los motivos. */
export function agentInterest(db: Db, playerId: number, clubId: number, season: number) {
  const r = db.rows<Record<string, number> & { birth_year: number; potential_est: number; height_cm: number; ovr: number }>(
    'SELECT a.*, p.birth_year, p.potential_est, p.height_cm FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ? WHERE p.id = ?',
    [season, playerId],
  )[0];
  if (!r) return null;
  const age = season - r.birth_year;
  const mine = db.rows<{ ovr: number }>(
    'SELECT a.ovr FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ? WHERE p.club_id = ? AND p.retired = 0 ORDER BY a.ovr DESC',
    [season, clubId],
  ).map((x) => x.ovr);
  const seventh = mine[6] ?? 0;
  const best = mine[0] ?? 0;
  const why: string[] = [];
  let score = 0;
  // Minutos.
  if (r.ovr >= seventh + 1) { score += 1; why.push('tendría minutos de rotación'); } else score -= 1;
  if (r.ovr < seventh - 4) return null; // no te aporta: el agente ni llama
  // Nivel del club: no quiere bajar de categoría.
  const step = playerStepDown(db, playerId, clubId);
  score -= (step - 1) * 4;
  if (step <= 1.02) why.push('tu club no le supone bajar de nivel');
  // Estilo.
  const attrs = Object.fromEntries(ATTR_KEYS.map((k) => [k, r[k]!])) as Attrs;
  const sf = styleFit(styleScores(attrs, r.height_cm), clubStyleWeights(loadTeam(db, clubId, season).tactics));
  score += 0.35 * sf.good.length - 0.3 * sf.weak.length;
  if (sf.good.length) why.push(`encaja con tu estilo (${sf.good.map((k) => STYLES[k].label.toLowerCase()).join(', ')})`);
  // Joven con margen.
  if (age <= 23 && r.potential_est - r.ovr >= 6) { score += 0.5; why.push('es joven y cree que contigo puede crecer'); }
  // Títulos: cómo va tu equipo en la liga.
  const w = db.rows<{ w: number; n: number }>(
    `SELECT SUM(CASE WHEN (home_id = ? AND home_pts > away_pts) OR (away_id = ? AND away_pts > home_pts) THEN 1 ELSE 0 END) AS w, COUNT(*) AS n
     FROM game WHERE season = ? AND status = 'jugado' AND stage = 'regular' AND competition_id IN (1, 2) AND (home_id = ? OR away_id = ?)`,
    [clubId, clubId, season, clubId, clubId],
  )[0];
  const pct = w && w.n >= 6 ? w.w / w.n : 0.5;
  if (pct >= 0.65) { score += 0.6; why.push('tu equipo va arriba y puede pelear títulos'); } else if (pct < 0.4) score -= 0.4;
  // Una estrella no llama a un equipo donde sería el mejor con mucha diferencia si va mal.
  if (r.ovr > best + 6 && pct < 0.5) score -= 0.5;
  return { score, why, ovr: r.ovr, age };
}

/** Un día de juego: quizá llame un agente. Devuelve el aviso para el resumen del día. */
export function agentOffersDay(db: Db, seed: number): string[] {
  const u = getUniverse(db)!;
  const club = u.user_club_id;
  if (!club || !agentsEnabled(db) || (u.phase !== 'regular' && u.phase !== 'playoffs') || u.game_day < FROM_DAY) return [];
  const season = u.game_season;
  const key = `agents.${season}`;
  const st = JSON.parse(getSetting(db, key) ?? '{"last":-99,"ids":[]}') as { last: number; ids: number[] };
  if (st.ids.length >= PER_SEASON || u.game_day - st.last < GAP) return [];
  const rng = new Rng(mixSeed(seed, season * 7919 + u.game_day * 31));
  if (!rng.chance(0.2)) return [];
  const cands = db.rows<{ id: number; name: string; pos1: string; club: string; ovr: number; birth_year: number; potential_est: number; morale: number }>(
    `SELECT p.id, p.name, p.pos1, c.name AS club, a.ovr, p.birth_year, p.potential_est, p.morale FROM contract k JOIN player p ON p.id = k.player_id JOIN club c ON c.id = k.club_id
     JOIN player_attributes a ON a.player_id = p.id AND a.season = ?
     WHERE k.until <= ? AND k.until_date IS NULL AND k.club_id <> ? AND p.retired = 0 AND p.youth = 0 AND c.competition_id IS NOT ${NCAA}
       AND p.id NOT IN (SELECT player_id FROM precontract) AND (p.retiring IS NULL OR p.retiring <> ?)
     ORDER BY a.ovr DESC LIMIT 120`,
    [season, season, club, season],
  ).filter((c) => !st.ids.includes(c.id));
  // v0.24: solo jugadores que te puedes permitir y que de verdad aceptarían negociar contigo (como en su ficha):
  // nada de estrellas NBA que valen más que todo tu presupuesto.
  const room = nextSeasonMoney(db, club).room;
  const myBest = db.rows<{ o: number | null }>('SELECT MAX(a.ovr) AS o FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ? WHERE p.club_id = ? AND p.retired = 0', [season, club])[0]?.o ?? 70;
  const scored: { c: (typeof cands)[number]; i: NonNullable<ReturnType<typeof agentInterest>>; v: number }[] = [];
  for (const c of cands) {
    if (c.ovr > myBest + 4) continue;
    const i = agentInterest(db, c.id, club, season);
    if (!i || i.score < 1.2) continue;
    // Entre los interesados, el que más te aportaría (con algo de azar: no siempre llama el mismo tipo de jugador).
    scored.push({ c, i, v: i.score + 0.08 * (c.ovr - 70) + rng.next() * 0.6 });
  }
  scored.sort((a, b) => b.v - a.v);
  let best: { c: (typeof cands)[number]; i: NonNullable<ReturnType<typeof agentInterest>>; ask: number } | null = null;
  for (const x of scored.slice(0, 12)) {
    const pi = preInfo(db, x.c.id);
    if (!pi?.ok || pi.ask > room) continue;
    best = { c: x.c, i: x.i, ask: pi.ask };
    break;
  }
  // v0.29: si el interesado no te cabe, el agente llama igualmente y te dice cuánto margen tendrías que hacer
  // (si no, sin llamadas parecía que no había nadie y no tenía sentido liberar sueldo).
  if (!best) {
    for (const x of scored.slice(0, 12)) {
      const pi = preInfo(db, x.c.id);
      if (!pi?.ok) continue;
      const c = x.c;
      st.last = u.game_day;
      st.ids.push(c.id);
      setSetting(db, key, JSON.stringify(st));
      const need = pi.ask - Math.max(0, room);
      addNews(db, 'agente', `El agente de ${c.name} (${c.pos1}, ${x.i.age} años, media ${c.ovr}, ${c.club}) te llama: acaba contrato y le interesaría tu club porque ${x.i.why.slice(0, 3).join(', ')}. Pediría unos ${eur(pi.ask)} por temporada, pero ahora no te cabe: para la temporada que viene ${room >= 0 ? `tienes ${eur(room)} de margen` : `te pasas en ${eur(-room)}`} y necesitarías liberar unos ${eur(need)} (rescindir, vender, no renovar o activar la caja común). Si haces hueco, toca aquí para abrir su ficha y negociar el precontrato.`, club, c.id, { type: 'player', id: c.id });
      return [`Te llama el agente de ${c.name}: le interesas, pero tendrías que liberar unos ${eur(need)} de margen (mira la bandeja).`];
    }
  }
  if (!best) {
    st.last = u.game_day; // nadie interesado: no se vuelve a mirar hasta dentro de unos días
    // v0.27: si había interesados pero ninguno te cabe en el dinero de la temporada que viene, te lo dicen (una vez).
    const blocked = scored.length > 0 && !(st as { told?: boolean }).told;
    if (blocked) {
      (st as { told?: boolean }).told = true;
      addNews(db, 'agente', `Hay agentes con jugadores interesados en tu club, pero no te llaman: para la temporada que viene no tienes margen salarial (${room >= 0 ? `solo ${eur(room)}` : `te pasas en ${eur(-room)}`}). Libera sueldo (rescindir, vender o no renovar) o activa la caja común para que cuenten también con la caja.`, club);
    }
    setSetting(db, key, JSON.stringify(st));
    return blocked ? ['Los agentes no te llaman: no tienes margen salarial para la temporada que viene (mira la bandeja).'] : [];
  }
  const { c, i } = best;
  st.last = u.game_day;
  st.ids.push(c.id);
  setSetting(db, key, JSON.stringify(st));
  const text = `El agente de ${c.name} (${c.pos1}, ${i.age} años, media ${c.ovr}, ${c.club}) te lo ofrece: acaba contrato y cree que tu equipo le conviene porque ${i.why.slice(0, 3).join(', ')}. Pediría unos ${eur(best.ask)} por temporada y te cabe en lo que tienes para la que viene. Toca aquí para abrir su ficha y negociar el precontrato («Para la temporada que viene»).`;
  addNews(db, 'agente', text, club, c.id, { type: 'player', id: c.id });
  return [`Te llama el agente de ${c.name}: te lo ofrece para la temporada que viene (mira la bandeja de entrada).`];
}

/**
 * v0.28: con el mercado abierto, el agente de un jugador que encaja muy bien en tu equipo (te mejora, cuadra con tu
 * estilo y te cabe en el presupuesto) te lo ofrece ya, sobre todo si ha pedido el traspaso o está en la lista de
 * transferibles. Como mucho una llamada cada 15 días y 3 por temporada, nunca dos por el mismo jugador.
 */
export function agentPitchDay(db: Db, seed: number): string[] {
  const u = getUniverse(db)!;
  const club = u.user_club_id;
  if (!club || !agentsEnabled(db) || !windowState(db).open || u.game_day < 3) return [];
  const season = u.game_season;
  const key = `pitch.${season}`;
  const st = JSON.parse(getSetting(db, key) ?? '{"last":-99,"ids":[]}') as { last: number; ids: number[] };
  if (st.ids.length >= 3 || u.game_day - st.last < 15) return [];
  const rng = new Rng(mixSeed(seed, season * 6007 + u.game_day * 17));
  if (!rng.chance(0.25)) return [];
  st.last = u.game_day;
  const res = marketSuggestions(db, club, { sources: ['ahora'], affordable: true });
  const pick = res.list
    .filter((x) => !st.ids.includes(x.id) && x.interest !== 'dificil' && x.score >= 2 && (x.out > 0 || x.style >= 68))
    .sort((a, b) => b.score + (b.out ? 1.5 : 0) + 0.05 * (b.style - 60) - (a.score + (a.out ? 1.5 : 0) + 0.05 * (a.style - 60)))[0];
  if (!pick) { setSetting(db, key, JSON.stringify(st)); return []; }
  st.ids.push(pick.id);
  setSetting(db, key, JSON.stringify(st));
  const why = [pick.out === 1 ? `ha pedido el traspaso a ${pick.club}` : pick.out === 2 ? `${pick.club} lo ha puesto en la lista de transferibles` : null, pick.reasons[0], pick.styleGood.length ? `encaja con tu estilo (${pick.styleGood.slice(0, 2).join(', ').toLowerCase()})` : null].filter(Boolean);
  const cost = `${eur(pick.salary)} de sueldo${pick.fee ? ` y unos ${eur(pick.fee)} de traspaso` : ''}`;
  addNews(db, 'agente', `El agente de ${pick.name} (${pick.pos}, ${pick.age} años, media ${pick.ovr}) te lo ofrece ya: ${why.join('; ')}. Costaría ${cost} y te cabe en el presupuesto. Toca aquí para abrir su ficha y hacer una oferta.`, club, pick.id, { type: 'player', id: pick.id });
  return [`Te llama el agente de ${pick.name}: te lo ofrece ahora (mira la bandeja de entrada).`];
}
