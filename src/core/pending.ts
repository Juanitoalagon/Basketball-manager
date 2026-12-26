/**
 * Pendiente (v0.20): lo que pide una decisión tuya, con su plazo, en un solo sitio de la portada.
 * Ofertas por tus jugadores, pasaportes ofrecidos, becas NCAA, juveniles que se van, contratos que acaban, jugadores
 * que piden salir o están muy descontentos, el cierre del mercado y los patrocinadores sin firmar.
 */
import { type Db, getSetting } from './schema';
import { getUniverse } from './season';
import { incomingOffers, windowState, MARKET_DEADLINE } from './transfers';
import { leagueRoundPlayed } from './calendar';
import { eur, moneyPlan, wageGap } from './market';
import { investorsView } from './investors';
import { ncaaOffers, YOUTH_LEAVE_AGE } from './academy';
import { euroChoiceInfo } from './europe';
import { bondOf } from './bond';

export interface PendingItem { key: string; icon: string; text: string; when: string; urgent: boolean; go: { type: 'player'; id: number } | { type: 'tab'; tab: string } }

export function pending(db: Db, clubId: number): PendingItem[] {
  const u = getUniverse(db)!;
  const s = u.game_season;
  const out: PendingItem[] = [];
  for (const o of incomingOffers(db)) out.push({ key: `of${o.id}`, icon: '💰', text: `${o.club} ofrece ${Math.round(o.fee / 1000)} mil € por ${o.player}`, when: `responde antes del día ${o.expires_day}`, urgent: o.expires_day - u.game_day <= 3, go: { type: 'player', id: o.player_id } });
  const offers = JSON.parse(getSetting(db, 'natz.offer') ?? '[]') as { pid: number; code: string }[];
  for (const o of offers) {
    const p = db.rows<{ name: string; club_id: number | null }>('SELECT name, club_id FROM player WHERE id = ?', [o.pid])[0];
    if (p?.club_id === clubId) out.push({ key: `pp${o.pid}`, icon: '🛂', text: `Le ofrecen el pasaporte a ${p.name}`, when: 'decide en su ficha', urgent: false, go: { type: 'player', id: o.pid } });
  }
  for (const o of ncaaOffers(db)) {
    const p = db.rows<{ name: string; youth: number }>('SELECT name, youth FROM player WHERE id = ?', [o.pid])[0];
    if (p?.youth === clubId) out.push({ key: `nc${o.pid}`, icon: '🎓', text: `${p.name} tiene una beca de ${o.school}`, when: 'súbelo antes del verano o se irá', urgent: u.phase === 'fin', go: { type: 'player', id: o.pid } });
  }
  const leaving = db.rows<{ id: number; name: string }>('SELECT id, name FROM player WHERE youth = ? AND retired = 0 AND ? - birth_year >= ?', [clubId, s + 1, YOUTH_LEAVE_AGE]);
  if (leaving.length) out.push({ key: 'yl', icon: '🌱', text: `${leaving.map((x) => x.name).join(', ')} ${leaving.length === 1 ? 'cumple' : 'cumplen'} ${YOUTH_LEAVE_AGE} años`, when: 'súbelos antes del verano o se irán', urgent: u.phase === 'fin', go: { type: 'tab', tab: 'cantera' } });
  const exp = db.rows<{ id: number; name: string }>('SELECT p.id, p.name FROM contract c JOIN player p ON p.id = c.player_id WHERE c.club_id = ? AND c.until <= ? AND c.until_date IS NULL ORDER BY p.name', [clubId, s]);
  if (exp.length) out.push({ key: 'ct', icon: '📝', text: `${exp.length} ${exp.length === 1 ? 'contrato acaba' : 'contratos acaban'} esta temporada: ${exp.slice(0, 3).map((x) => x.name.split(' ').slice(-1)[0]).join(', ')}${exp.length > 3 ? '…' : ''}`, when: 'renueva o se irán en verano', urgent: u.phase === 'fin' || u.phase === 'playoffs', go: { type: 'tab', tab: 'squad' } });
  for (const p of db.rows<{ id: number; name: string; wants_out: number; morale: number }>('SELECT id, name, wants_out, morale FROM player WHERE club_id = ? AND retired = 0 AND (wants_out = 1 OR morale < 35) ORDER BY morale', [clubId])) {
    out.push({ key: `mo${p.id}`, icon: p.wants_out ? '😠' : '😟', text: p.wants_out ? `${p.name} ha pedido salir` : `${p.name} está muy descontento (moral ${p.morale})`, when: 'habla con él en su ficha', urgent: !!p.wants_out, go: { type: 'player', id: p.id } });
  }
  // v0.37: cedidos en tu club que acaban contrato y están a gusto: se les puede fichar ya para la temporada que viene.
  for (const p of db.rows<{ id: number; name: string }>('SELECT p.id, p.name FROM loan l JOIN player p ON p.id = l.player_id JOIN contract k ON k.player_id = p.id WHERE l.club_id = ? AND l.owner_id <> ? AND k.until <= ? AND p.id NOT IN (SELECT player_id FROM precontract)', [clubId, clubId, s])) {
    const b = bondOf(db, p.id, clubId, s);
    if (b && b.h >= 0.3) out.push({ key: `ln${p.id}`, icon: '↔', text: `${p.name} (cedido) acaba contrato y ${b.h >= 0.6 ? 'quiere quedarse' : 'se quedaría'}`, when: 'fíchalo en su ficha para el año que viene', urgent: u.phase === 'fin', go: { type: 'player', id: p.id } });
  }
  // v0.33: dinero para sueldos, esta temporada y la que viene.
  const gap = wageGap(db, clubId);
  if (gap > 0) out.push({ key: 'gap', icon: '💸', text: `Faltan ${eur(gap)} para pagar los sueldos`, when: 'vende o baja la masa salarial', urgent: true, go: { type: 'tab', tab: 'finance' } });
  else {
    const nx = moneyPlan(db, clubId)[1];
    // v0.38: si es lo que sueles sacar vendiendo cada año, no es un aviso: ya sale en la franja del dinero.
    if (nx && nx.cashEnd + nx.habit < 0) out.push({ key: 'gap1', icon: '💸', text: `Para los sueldos del año que viene tienes que vender por ${eur(-nx.cashEnd)}${nx.habit ? ` (sueles sacar ${eur(nx.habit)} al año)` : ''}`, when: 'tienes hasta entonces', urgent: false, go: { type: 'tab', tab: 'finance' } });
  }
  // v0.38: ofertas de inversores y patrocinadores.
  const iv = investorsView(db, clubId);
  if (iv.offer) out.push({ key: `iv${iv.offer.id}`, icon: '🤝', text: iv.offer.kind === 'inversor' ? `${iv.offer.name} quiere invertir en el club` : iv.offer.kind === 'reto' ? `${iv.offer.name} te propone un reto` : iv.offer.kind === 'amistoso' ? `Amistoso pagado en ${iv.offer.name}` : `${iv.offer.name} quiere dar nombre al pabellón`, when: iv.days > 1 ? `caduca en ${iv.days} días` : 'caduca ya', urgent: iv.offer.kind === 'inversor', go: { type: 'tab', tab: 'home' } });
  const w = windowState(db);
  if (w.name === 'temporada') {
    const left = MARKET_DEADLINE - leagueRoundPlayed(db, s);
    if (left <= 4) out.push({ key: 'mk', icon: '⏳', text: `El mercado de traspasos cierra en ${left} ${left === 1 ? 'jornada' : 'jornadas'}`, when: 'después solo agentes libres', urgent: left <= 2, go: { type: 'tab', tab: 'market' } });
  }
  // v0.21: al acabar la temporada, elegir competición europea y contestar a NBA Europe.
  const ec = euroChoiceInfo(db, clubId);
  if (ec && ec.options.length > 1 && ec.chosen === null && !ec.permanent) out.push({ key: 'eu', icon: '🇪🇺', text: 'Elige la competición europea de la temporada que viene', when: 'en la portada; si no, se decide sola', urgent: true, go: { type: 'tab', tab: 'home' } });
  if (ec?.nbae && ec.nbaeAnswer === null) out.push({ key: 'nbae', icon: '🌍', text: `NBA Europe te ofrece una plaza (${ec.nbae.why})`, when: 'contesta en la portada', urgent: true, go: { type: 'tab', tab: 'home' } });
  return out.sort((a, b) => Number(b.urgent) - Number(a.urgent));
}
