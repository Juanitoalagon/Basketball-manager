/**
 * Organización del club (v0.10): cuerpo técnico (modo sencillo), pabellón, entradas y afición, el mundo que
 * evoluciona (reputación, patrocinadores, nuevos ricos) e historia viva (salón de la fama, dorsales retirados,
 * efemérides).
 *
 * Cuerpo técnico: tres puestos con nivel 1-5 (3 = normal). Cada nivel por encima de 3:
 *  - entrenador (v0.43, antes «segundo entrenador»): su nivel sale de su apartado de desarrollo (ver coaches.ts): 80 = nivel 3 y
 *    un nivel cada 9 puntos; +8 % de progresión en el entrenamiento de equipo;
 *  - preparador físico: el cansancio se recupera más rápido (×0,72 → ×0,69 por nivel) y −8 % de riesgo de lesión;
 *  - médico: las lesiones duran un 10 % menos.
 * Por debajo de 3, lo contrario. Coste: con todo a 3 va incluido en los gastos fijos; cada nivel de más cuesta un 1,5 %
 * del presupuesto al año (y uno de menos lo ahorra). Subir a alguien de nivel tiene un fichaje del 5 % del presupuesto.
 *
 * Pabellón: nivel 1-5 (3 = el de partida). Taquilla × (1 + 0,15·(nivel − 3)). Ampliar cuesta 2,5 M€ × nivel actual.
 * Entradas: barato (precio ×0,8, ocupación +0,12), normal, caro (precio ×1,25, ocupación −0,12) o automático
 * (caro si se llena, barato si está a menos del 55 %).
 * Afición (0-100): +0,8 por victoria y −0,6 por derrota; −0,3 por partido en casa con entradas caras, +0,2 con
 * baratas. Suma (afición − 50)/50 · 0,2 a la ocupación y hasta ±0,03 de logit en casa. Cada verano vuelve un 20 %
 * hacia la reputación del club.
 */
import { REAL_CLUBS } from './names';
import { type Db, bumpRevision, getSetting, setSetting, transaction, cashReason } from './schema';
import { Rng, mixSeed } from './rng';
import { getUniverse } from './season';
import { addNews, budgetAnchor, payroll, setBudgetAnchor, type MarketResult } from './market';
import { arenaOutlook } from './finance';
import { idolHomeBoost, idolsOf } from './fans';

/* ───────────── Cuerpo técnico ───────────── */

export type StaffRole = 'assistant' | 'fitness' | 'doctor';
export type Staff = Record<StaffRole, number>;
export const STAFF_INFO: Record<StaffRole, { label: string; effect: string }> = {
  assistant: { label: 'Entrenador', effect: '+8 % de progresión en los entrenamientos por cada nivel por encima de 3' },
  fitness: { label: 'Preparador físico', effect: 'Recuperan antes el cansancio y se lesionan un 8 % menos por nivel' },
  doctor: { label: 'Médico', effect: 'Las lesiones duran un 10 % menos por nivel' },
};
/** v0.43: lo que desarrolla a los jugadores el entrenador principal, en niveles (con decimales). Cada ayudante de la cantera suma 0,25. */
function coachLevel(db: Db, clubId: number): number | null {
  const r = db.rows<{ dev: number | null; n: number }>("SELECT MAX(CASE WHEN role = 'jefe' THEN dev END) AS dev, SUM(role = 'cantera') AS n FROM coach WHERE club_id = ?", [clubId])[0];
  return r?.dev ? Math.max(1, Math.min(5, 3 + (r.dev - 80) / 9 + 0.25 * Number(r.n ?? 0))) : null;
}
export function staffOf(db: Db, clubId: number | null): Staff {
  if (!clubId) return { assistant: 3, fitness: 3, doctor: 3 };
  const s = staffBase(db, clubId);
  return { ...s, assistant: coachLevel(db, clubId) ?? s.assistant };
}
function staffBase(db: Db, clubId: number): Staff {
  const r = db.rows<{ staff: string | null; reputation: number }>('SELECT staff, reputation FROM club WHERE id = ?', [clubId])[0];
  if (r?.staff) return { assistant: 3, fitness: 3, doctor: 3, ...(JSON.parse(r.staff) as Partial<Staff>) };
  // Sin definir: según la reputación del club (los grandes, mejor cuerpo técnico).
  const lvl = Math.max(2, Math.min(5, Math.round(((r?.reputation ?? 60) - 40) / 15)));
  return { assistant: lvl, fitness: lvl, doctor: lvl };
}
export function setStaff(db: Db, clubId: number, role: StaffRole, level: number): MarketResult {
  if (role === 'assistant') return { ok: false, message: 'El entrenador se cambia en Mercado › Entrenadores.' };
  const s = staffBase(db, clubId);
  const lvl = Math.max(1, Math.min(5, Math.round(level)));
  if (lvl === s[role]) return { ok: false, message: 'Ya tiene ese nivel.' };
  const c = db.rows<{ cash: number; budget: number; budget_extra: number }>('SELECT cash, budget, budget_extra FROM club WHERE id = ?', [clubId])[0]!;
  const base = c.budget - c.budget_extra;
  // Fichar a alguien mejor cuesta un 5 % del presupuesto por cada nivel que sube.
  const fee = lvl > s[role] ? Math.round((base * 0.05 * (lvl - s[role])) / 5000) * 5000 : 0;
  // v0.27: si bajas de nivel a alguien que subiste esta misma temporada, se devuelve lo que pagaste por esos niveles
  // (te arrepientes y no lo fichas). Lo de temporadas anteriores ya está gastado.
  const season = getUniverse(db)?.game_season ?? 0;
  const pkey = `staff.paid.${season}.${clubId}.${role}`;
  const paid = JSON.parse(getSetting(db, pkey) ?? '[]') as number[]; // lo pagado por cada nivel subido, de abajo arriba
  let refund = 0;
  if (lvl < s[role]) for (let i = 0; i < s[role] - lvl && paid.length; i++) refund += paid.pop()!;
  const cash = c.cash;
  if (fee > cash) return { ok: false, message: 'No hay caja suficiente para el fichaje.' };
  if (fee) for (let i = 0; i < lvl - s[role]; i++) paid.push(fee / (lvl - s[role]));
  transaction(db, () => {
    cashReason(db, 'Cuerpo técnico');
    db.exec('UPDATE club SET staff = ?, cash = cash - ? + ? WHERE id = ?', [JSON.stringify({ ...s, [role]: lvl }), fee, refund, clubId]);
    setSetting(db, pkey, JSON.stringify(paid));
    bumpRevision(db);
  });
  return { ok: true, message: `${STAFF_INFO[role].label}: nivel ${lvl}${fee ? ` (fichaje: ${Math.round(fee / 1000)} mil €)` : ''}${refund ? ` (te devuelven ${Math.round(refund / 1000)} mil € del fichaje de esta temporada)` : ''}.` };
}
/** Coste anual del cuerpo técnico por encima (o por debajo) del normal, que ya está en los gastos fijos. */
export const staffExtraCost = (s: Staff, base: number) => Math.round(base * 0.015 * (s.fitness + s.doctor - 6));
export const devFactor = (s: Staff) => 1 + 0.08 * (s.assistant - 3);
export const injuryFactor = (s: Staff) => 1 - 0.08 * (s.fitness - 3);
export const recoveryBase = (s: Staff) => 0.72 - 0.03 * (s.fitness - 3);
export const injuryLength = (s: Staff) => 1 - 0.1 * (s.doctor - 3);

/* ───────────── Pabellón, entradas y afición ───────────── */

export type Ticket = 'auto' | 'bajo' | 'normal' | 'alto';
export const TICKET_LABEL: Record<Ticket, string> = { auto: 'Automático', bajo: 'Barato', normal: 'Normal', alto: 'Caro' };
const PRICE: Record<Exclude<Ticket, 'auto'>, { price: number; fill: number; mood: number }> = {
  bajo: { price: 0.8, fill: 0.12, mood: 0.2 },
  normal: { price: 1, fill: 0, mood: 0 },
  alto: { price: 1.25, fill: -0.12, mood: -0.3 },
};
export interface ArenaInfo { arena: number; ticket: Ticket; fans: number; vip: number }
export function arenaOf(db: Db, clubId: number): ArenaInfo {
  const r = db.rows<{ arena: number; ticket: Ticket; fans: number; vip: number }>('SELECT arena, ticket, fans, vip FROM club WHERE id = ?', [clubId])[0];
  // v0.24: con la gestión automática, tu club pone siempre el precio automático.
  const ticket = (r?.ticket ?? 'auto') !== 'auto' && getUniverse(db)?.user_club_id === clubId && arenaAuto(db) ? 'auto' : r?.ticket ?? 'auto';
  return { arena: r?.arena ?? 3, ticket, fans: r?.fans ?? 50, vip: r?.vip ?? 0 };
}
/**
 * v0.24: aforo. La demanda (gente que quiere entrar, en proporción a un pabellón «normal» para el club) puede pasar
 * de 1; el pabellón solo deja entrar hasta su capacidad: 0,6 + 0,15 × nivel (nivel 3 = 1,05). Ampliar solo da
 * dinero si te quedas sin entradas. Plazas orientativas por nivel (para la pantalla).
 */
export const ARENA_SEATS = [0, 3_000, 5_000, 7_500, 10_500, 15_000];
export const arenaCapacity = (level: number) => 0.6 + 0.15 * level;
// v0.27: un pabellón más grande y nuevo también atrae a más gente (+0,05 de demanda por nivel por encima de 3).
// v0.30: la afición pesa más en la gente que va al pabellón (±0,3 de demanda entre 0 y 100; antes ±0,2).
const demandOf = (a: ArenaInfo, baseFill: number, tk: Exclude<Ticket, 'auto'>) => Math.max(0.25, baseFill + 0.3 * ((a.fans - 50) / 50) + PRICE[tk].fill + 0.05 * (a.arena - 3));
/** Precio efectivo: con «automático», el que más recauda con esa demanda y ese aforo. */
export function effectiveTicket(a: ArenaInfo, baseFill: number): Exclude<Ticket, 'auto'> {
  if (a.ticket !== 'auto') return a.ticket;
  const cap = arenaCapacity(a.arena);
  let best: Exclude<Ticket, 'auto'> = 'normal';
  let bestV = -1;
  for (const tk of ['bajo', 'normal', 'alto'] as const) {
    const v = Math.min(demandOf(a, baseFill, tk), cap) * PRICE[tk].price - (tk === 'alto' ? 0.02 : 0); // caro: algo de enfado
    if (v > bestV + 1e-9) { bestV = v; best = tk; }
  }
  return best;
}
/**
 * Ajustes de taquilla por pabellón, precio, palcos y afición. Devuelve el multiplicador y la ocupación final (la gente
 * que entra, sobre un pabellón normal), además de la demanda.
 *   entra = mín(demanda, capacidad); taquilla ∝ entra × precio × (1 + 0,05 × (nivel − 3)) × (1 + 0,06 × palcos)
 */
export function gateAdjust(a: ArenaInfo, baseFill: number): { mult: number; fill: number; demand: number; ticket: Exclude<Ticket, 'auto'> } {
  const tk = effectiveTicket(a, baseFill);
  const demand = demandOf(a, baseFill, tk);
  const fill = Math.min(demand, arenaCapacity(a.arena));
  return { mult: (1 + 0.05 * (a.arena - 3)) * (1 + 0.06 * a.vip) * PRICE[tk].price, fill, demand, ticket: tk };
}
export function setTicket(db: Db, clubId: number, t: Ticket): MarketResult {
  db.exec('UPDATE club SET ticket = ? WHERE id = ?', [t, clubId]);
  bumpRevision(db);
  return { ok: true, message: `Entradas: ${TICKET_LABEL[t].toLowerCase()}.` };
}
const clubBase = (db: Db, clubId: number) => {
  const b = db.rows<{ budget: number; budget_extra: number }>('SELECT budget, budget_extra FROM club WHERE id = ?', [clubId])[0];
  return Math.max(0, (b?.budget ?? 0) - (b?.budget_extra ?? 0));
};
/** v0.24: obras según el tamaño del club: ampliar, 8 % del presupuesto base por nivel; palcos, 4 % por nivel. */
/** v0.27: ampliar cuesta un 5 % del presupuesto base por nivel actual (antes un 8 %: no se pagaba nunca). */
export const arenaCost = (level: number, base = 8_000_000) => Math.round(Math.max(500_000, base * 0.05 * level) / 50_000) * 50_000;
export const vipCost = (vip: number, base = 8_000_000) => Math.round(Math.max(300_000, base * 0.04 * (vip + 1)) / 50_000) * 50_000;
export function expandArena(db: Db, clubId: number): MarketResult {
  const a = arenaOf(db, clubId);
  if (a.arena >= 5) return { ok: false, message: 'El pabellón ya está al máximo.' };
  const cost = arenaCost(a.arena, clubBase(db, clubId));
  const cash = db.rows<{ cash: number }>('SELECT cash FROM club WHERE id = ?', [clubId])[0]!.cash;
  if (cost > cash) return { ok: false, message: `Hacen falta ${(cost / 1e6).toLocaleString('es-ES')} M€ de caja.` };
  transaction(db, () => {
    cashReason(db, 'Obras del pabellón');
    db.exec('UPDATE club SET arena = arena + 1, cash = cash - ? WHERE id = ?', [cost, clubId]);
    bumpRevision(db);
  });
  return { ok: true, message: `Pabellón ampliado al nivel ${a.arena + 1}: caben unas ${ARENA_SEATS[a.arena + 1]!.toLocaleString('es-ES')} personas.` };
}
export function upgradeVip(db: Db, clubId: number): MarketResult {
  const a = arenaOf(db, clubId);
  if (a.vip >= 3) return { ok: false, message: 'Los palcos ya están al máximo.' };
  const cost = vipCost(a.vip, clubBase(db, clubId));
  const cash = db.rows<{ cash: number }>('SELECT cash FROM club WHERE id = ?', [clubId])[0]!.cash;
  if (cost > cash) return { ok: false, message: `Hacen falta ${(cost / 1e6).toLocaleString('es-ES')} M€ de caja.` };
  transaction(db, () => {
    cashReason(db, 'Palcos y servicios');
    db.exec('UPDATE club SET vip = vip + 1, cash = cash - ? WHERE id = ?', [cost, clubId]);
    bumpRevision(db);
  });
  return { ok: true, message: `Palcos y servicios al nivel ${a.vip + 1}: cada entrada deja un 6 % más.` };
}
/** v0.24: gestión automática del pabellón de tu club (por defecto, sí): precios y obras que se pagan solas. */
export const ARENA_AUTO = 'arena.auto';
export const arenaAuto = (db: Db) => getSetting(db, ARENA_AUTO) !== '0';
export function setArenaAuto(db: Db, on: boolean): MarketResult {
  setSetting(db, ARENA_AUTO, on ? '1' : '0');
  if (on) {
    const u = getUniverse(db);
    if (u?.user_club_id) db.exec("UPDATE club SET ticket = 'auto' WHERE id = ?", [u.user_club_id]);
  }
  return { ok: true, message: on ? 'El club gestiona el pabellón: precios automáticos y obras cuando se pagan solas en pocos años.' : 'Gestionas tú el pabellón.' };
}
/** Tras cada partido: ánimo de la afición. */
export function updateFans(db: Db, homeId: number, awayId: number, homeWon: boolean) {
  const season = getUniverse(db)!.game_season;
  for (const [id, won, home] of [[homeId, homeWon, true], [awayId, !homeWon, false]] as [number, boolean, boolean][]) {
    const a = arenaOf(db, id);
    const tk = a.ticket === 'auto' ? 'normal' : a.ticket;
    // v0.30: los ídolos animan a la grada en cada partido en casa (+0,15 por ídolo, como mucho 3).
    const d = (won ? 0.8 : -0.6) + (home ? PRICE[tk].mood + idolHomeBoost(db, id, season) : 0);
    db.exec('UPDATE club SET fans = MAX(0, MIN(100, fans + ?)) WHERE id = ?', [d, id]);
  }
}
/** Ventaja extra en casa por el ambiente: hasta ±0,03 de logit. */
export const crowdBoost = (fans: number) => 0.03 * ((fans - 50) / 50);

/* ───────────── Mundo que evoluciona ───────────── */

/** Nombre del club sin patrocinador (para los cambios de patrocinador). */
export const CLUB_BASE: Record<string, string> = {
  BAS: 'Baskonia', JOV: 'Joventut', BLB: 'Bilbao Basket', ZAR: 'Zaragoza', BRE: 'Breogán', ILE: 'Lleida', GIR: 'Girona', AND: 'Andorra',
  MAN: 'Manresa', BUR: 'San Pablo Burgos', COR: 'Coruña', OBR: 'Obradoiro', MUR: 'Murcia', GRA: 'Granada', EST: 'Estudiantes', PAL: 'Palencia',
  FUE: 'Fuenlabrada', OVI: 'Oviedo', GBC: 'Gipuzkoa', MEN: 'Menorca', TIZ: 'Tizona Burgos', CTB: 'Cantabria', PMB: 'Palma', FIB: 'Mallorca',
  COT: 'Córdoba', C87: 'Caja 87 Sevilla', ALB: 'Albacete',
};
/** Patrocinadores inventados (no son marcas reales). */
const SPONSORS = ['Norvalia', 'Termasur', 'Grupo Alcedo', 'Brivex', 'Ondaval', 'Lacuna Energía', 'Ibermont', 'Valtria', 'Solaria Norte', 'Cerdial', 'Aurenza', 'Nexalia', 'Rivalta Seguros', 'Ganvel', 'Ostria', 'Marvento'];

/** v0.33: reputación que corresponde a un presupuesto de la ACB o la Primera FEB: 10 M€ → 60, 30 M€ → 78, 70 M€ → 92. */
export const budgetRep = (budget: number, comp: number | null) => (comp !== 1 && comp !== 2 && comp !== 14 ? 0 : budget > 0 ? Math.min(95, 60 + 16.5 * Math.log(budget / 10_000_000)) : 0);

/**
 * Cada verano: la reputación sigue a los resultados (campeón +3, final +2, playoffs +1, mitad baja −1, descenso −4)
 * y vuelve un poco hacia 60; un 7 % de clubes españoles con patrocinador cambian de patrocinador (y de nombre);
 * y, de vez en cuando (12 % por verano), un club de la Primera FEB recibe un nuevo propietario rico (presupuesto ×1,8).
 */
export function evolveWorld(db: Db, oldSeason: number, newSeason: number, seed: number, userClub: number | null, events: string[]) {
  const rng = new Rng(mixSeed(seed, newSeason * 6151));
  const champs = db.rows<{ champion_id: number | null; runner_up_id: number | null; competition_id: number }>('SELECT champion_id, runner_up_id, competition_id FROM season_result WHERE season = ?', [oldSeason]);
  const po = new Set(db.rows<{ high_id: number; low_id: number }>('SELECT high_id, low_id FROM playoff_series WHERE season = ? AND competition_id = 1 AND round = 1', [oldSeason]).flatMap((s) => [s.high_id, s.low_id]));
  for (const c of db.rows<{ id: number; reputation: number; competition_id: number | null; short: string; name: string; base_name: string | null; fans: number; country: string; budget: number }>('SELECT id, budget, reputation, competition_id, short, name, base_name, fans, country FROM club')) {
    let d = (60 - c.reputation) * 0.03;
    if (champs.some((x) => x.champion_id === c.id && (x.competition_id <= 6 || x.competition_id === 14))) d += 3;
    else if (champs.some((x) => x.runner_up_id === c.id && (x.competition_id <= 6 || x.competition_id === 14))) d += 2;
    if (po.has(c.id)) d += 1;
    // v0.33: un club que crece deja de ser pequeño: cada verano recorre un 25 % de lo que le falta para la reputación
    // que corresponde a su presupuesto (solo hacia arriba).
    const rep = Math.max(20, Math.min(99, Math.round(c.reputation + d + 0.25 * Math.max(0, budgetRep(c.budget, c.competition_id) - c.reputation - d))));
    // Afición: vuelve un 20 % hacia la reputación.
    const fans = c.fans + (Math.min(90, rep) - c.fans) * 0.2;
    db.exec('UPDATE club SET reputation = ?, fans = ? WHERE id = ?', [rep, fans, c.id]);
    // Patrocinador nuevo.
    const base = c.base_name ?? CLUB_BASE[c.short];
    // v0.16: tu club no cambia de nombre por su cuenta (lo decides tú; ver «Recuperar el nombre» en Club).
    if (c.country === 'ES' && base && c.id !== userClub && rng.chance(0.07)) {
      const sp = rng.pick(SPONSORS);
      const name = `${sp} ${base}`;
      if (name !== c.name) {
        db.exec('UPDATE club SET name = ?, base_name = ? WHERE id = ?', [name, base, c.id]);
        const msg = `${c.name} cambia de patrocinador: desde esta temporada se llama ${name}.`;
        events.push(msg);
        addNews(db, 'club', msg, c.id === userClub ? c.id : null);
      }
    }
  }
  // Un nuevo rico.
  if (rng.chance(0.12)) {
    const feb = db.rows<{ id: number; name: string }>('SELECT id, name FROM club WHERE competition_id = 2 AND id IS NOT ? ORDER BY id', [userClub]);
    if (feb.length) {
      const c = rng.pick(feb);
      db.exec('UPDATE club SET budget = ROUND(budget * 1.8 / 50000) * 50000, cash = cash + 3000000, reputation = MIN(99, reputation + 10), fans = MIN(100, fans + 15) WHERE id = ?', [c.id]);
      events.push(`${c.name} tiene nuevos propietarios con mucho dinero: presupuesto casi el doble y aspiraciones de ascenso.`);
    }
  }
  // v0.38: y también entran inversores en otros clubes de la ACB (uno de cada diez veranos; a los más ricos, no).
  if (rng.chance(0.1)) {
    const acb = db.rows<{ id: number; name: string; budget: number }>('SELECT id, name, budget FROM club WHERE competition_id = 1 AND id IS NOT ? AND budget < 25000000 ORDER BY id', [userClub]);
    if (acb.length) {
      const c = rng.pick(acb);
      const up = Math.round((c.budget * 0.3) / 50_000) * 50_000;
      db.exec('UPDATE club SET budget = budget + ?, cash = cash + 2000000, reputation = MIN(99, reputation + 4) WHERE id = ?', [up, c.id]);
      setBudgetAnchor(db, c.id, budgetAnchor(db, c.id, c.budget) + up);
      const msg = `Un grupo inversor entra en ${c.name}: tendrá un 30 % más de presupuesto.`;
      events.push(msg);
      addNews(db, 'finanzas', msg, null);
    }
  }
}

/* ───────────── Historia viva ───────────── */

/**
 * Al retirarse un jugador entra en el salón de la fama si cumple una de estas condiciones con sus estadísticas
 * simuladas: un MVP de liga, 3 o más quintetos ideales, o 300 partidos con 12 o más de valoración media.
 * Su club principal (donde jugó más temporadas, si son 5 o más) retira su dorsal.
 */
export function inductRetired(db: Db, season: number, playerIds: number[], userClub: number | null, events: string[]) {
  for (const id of playerIds) {
    const aw = db.rows<{ award: string; n: number }>("SELECT award, COUNT(*) AS n FROM award WHERE player_id = ? AND rank = 1 AND competition_id IN (1, 2) GROUP BY award", [id]);
    const mvp = aw.find((a) => a.award === 'mvp')?.n ?? 0;
    const teams = db.rows<{ n: number }>("SELECT COUNT(*) AS n FROM award WHERE player_id = ? AND award = 'quinteto' AND competition_id = 1", [id])[0]!.n;
    const car = db.rows<{ gp: number; pir: number | null }>(
      `SELECT SUM(gp) AS gp, SUM(pts + orb + drb + ast + stl + blk + fd - (fga2 + fga3 - fgm2 - fgm3) - (fta - ftm) - tov - blka - pf) * 1.0 / MAX(1, SUM(gp)) AS pir
       FROM player_season_stats WHERE player_id = ? AND competition_id IN (1, 2, 3, 4, 5, 6)`,
      [id],
    )[0]!;
    const reason = mvp ? `${mvp > 1 ? `${mvp} veces MVP` : 'MVP'} de la liga` : teams >= 3 ? `${teams} veces en el quinteto ideal` : car.gp >= 300 && (car.pir ?? 0) >= 12 ? `${car.gp} partidos con ${(car.pir ?? 0).toFixed(1)} de valoración media` : null;
    if (!reason) continue;
    const main = db.rows<{ club_id: number; n: number }>('SELECT club_id, COUNT(DISTINCT season) AS n FROM player_season_stats WHERE player_id = ? AND competition_id IN (1, 2) GROUP BY club_id ORDER BY n DESC LIMIT 1', [id])[0];
    const p = db.rows<{ name: string; number: number | null }>('SELECT name, number FROM player WHERE id = ?', [id])[0]!;
    db.exec('INSERT OR IGNORE INTO hall_of_fame (player_id, season, club_id, reason) VALUES (?,?,?,?)', [id, season, main?.club_id ?? null, reason]);
    let retired = '';
    const num = p.number;
    if (main && main.n >= 5 && num !== null && num !== undefined) {
      db.exec('INSERT OR IGNORE INTO retired_number (club_id, number, player_id, season) VALUES (?,?,?,?)', [main.club_id, num, id, season]);
      retired = ` ${db.rows<{ name: string }>('SELECT name FROM club WHERE id = ?', [main.club_id])[0]?.name ?? ''} retira su dorsal ${num}.`;
    }
    const msg = `${p.name} entra en el salón de la fama (${reason}).${retired}`;
    events.push(msg);
    addNews(db, 'historia', msg, main?.club_id === userClub ? userClub : null, id);
  }
}

export function hallOfFame(db: Db) {
  return db.rows<{ player_id: number; name: string; season: number; club: string | null; reason: string; pos1: string }>(
    'SELECT h.player_id, p.name, h.season, c.name AS club, h.reason, p.pos1 FROM hall_of_fame h JOIN player p ON p.id = h.player_id LEFT JOIN club c ON c.id = h.club_id ORDER BY h.season DESC, p.name',
  );
}

/** Leyendas de un club: máximos anotadores y partidos (sus estadísticas en el club) y dorsales retirados. */
/**
 * v0.23: leyendas del club, por importancia (todo lo jugado con el club en la partida):
 *   puntos de leyenda = 6 por temporada + 0,15 por partido + 0,02 por punto de valoración + 0,005 por punto anotado
 *   + defensa (0,05 por robo o tapón y 0,01 por rebote defensivo) + títulos con 10 o más partidos esa temporada en el
 *   club (liga o Europa 15, Copa 8, otros 10).
 */
/** v0.26: récords de un club en un solo partido (todo lo jugado en esta partida, todas las competiciones). */
const PIR_B = '(b.pts + b.orb + b.drb + b.ast + b.stl + b.blk + b.fd - (b.fga2 + b.fga3 - b.fgm2 - b.fgm3) - (b.fta - b.ftm) - b.tov - b.pf - b.blka)';
export const CLUB_GAME_RECS: [string, string, string][] = [
  ['pts', 'Puntos', 'b.pts'], ['reb', 'Rebotes', 'b.orb + b.drb'], ['ast', 'Asistencias', 'b.ast'], ['val', 'Valoración', PIR_B],
  ['t3', 'Triples', 'b.fgm3'], ['stl', 'Robos', 'b.stl'], ['blk', 'Tapones', 'b.blk'],
];
/** Dobles-dobles y triples-dobles: dos (o tres) de puntos, rebotes, asistencias, robos y tapones con 10 o más. */
const TENS = '((b.pts >= 10) + (b.orb + b.drb >= 10) + (b.ast >= 10) + (b.stl >= 10) + (b.blk >= 10))';

export function clubGameRecords(db: Db, clubId: number, limit = 5) {
  const out: Record<string, { v: number; player_id: number; name: string; season: number; game_id: number; rival: string }[]> = {};
  for (const [k, , expr] of CLUB_GAME_RECS) {
    out[k] = db.rows(
      `SELECT ${expr} AS v, b.player_id, p.name, g.season, g.id AS game_id,
         (SELECT short FROM club WHERE id = CASE WHEN g.home_id = b.club_id THEN g.away_id ELSE g.home_id END) AS rival
       FROM game_player_box b JOIN game g ON g.id = b.game_id JOIN player p ON p.id = b.player_id WHERE b.club_id = ? ORDER BY v DESC, g.id LIMIT ?`,
      [clubId, limit],
    );
  }
  return out;
}

/**
 * v0.27: récords del equipo (de recuerdo, no dan puntos de leyenda): mayor victoria y peor derrota, más y menos
 * puntos anotados, más recibidos, y más asistencias, rebotes y triples en un partido.
 */
export function clubTeamRecords(db: Db, clubId: number) {
  const g = (order: string, expr: string) => db.rows<{ game_id: number; season: number; v: number; pf: number; pa: number; rival: string }>(
    `SELECT g.id AS game_id, g.season, ${expr} AS v,
       CASE WHEN g.home_id = ? THEN g.home_pts ELSE g.away_pts END AS pf, CASE WHEN g.home_id = ? THEN g.away_pts ELSE g.home_pts END AS pa,
       (SELECT short FROM club WHERE id = CASE WHEN g.home_id = ? THEN g.away_id ELSE g.home_id END) AS rival
     FROM game g WHERE (g.home_id = ? OR g.away_id = ?) AND g.status = 'jugado' AND g.home_pts IS NOT NULL ORDER BY v ${order}, g.id LIMIT 1`,
    [clubId, clubId, clubId, clubId, clubId],
  )[0] ?? null;
  const diff = '(CASE WHEN g.home_id = ? THEN g.home_pts - g.away_pts ELSE g.away_pts - g.home_pts END)'.replace('?', String(clubId));
  const pf = `(CASE WHEN g.home_id = ${clubId} THEN g.home_pts ELSE g.away_pts END)`;
  const pa = `(CASE WHEN g.home_id = ${clubId} THEN g.away_pts ELSE g.home_pts END)`;
  const t = (expr: string) => db.rows<{ game_id: number; season: number; v: number; rival: string }>(
    `SELECT t.game_id, g.season, ${expr} AS v, (SELECT short FROM club WHERE id = CASE WHEN g.home_id = ? THEN g.away_id ELSE g.home_id END) AS rival
     FROM game_team_box t JOIN game g ON g.id = t.game_id WHERE t.club_id = ? ORDER BY v DESC LIMIT 1`,
    [clubId, clubId],
  )[0] ?? null;
  return [
    ['Mayor victoria', g('DESC', diff), (r: { pf: number; pa: number }) => `${r.pf}-${r.pa}`],
    ['Peor derrota', g('ASC', diff), (r: { pf: number; pa: number }) => `${r.pf}-${r.pa}`],
    ['Más puntos anotados', g('DESC', pf), (r: { pf: number; pa: number }) => `${r.pf}-${r.pa}`],
    ['Menos puntos anotados', g('ASC', pf), (r: { pf: number; pa: number }) => `${r.pf}-${r.pa}`],
    ['Más puntos recibidos', g('DESC', pa), (r: { pf: number; pa: number }) => `${r.pf}-${r.pa}`],
    ['Más asistencias', t('t.ast'), null],
    ['Más rebotes', t('t.orb + t.drb'), null],
    ['Más triples', t('t.fgm3'), null],
  ].filter(([, r]) => r).map(([label, r, fmt]) => {
    const x = r as { game_id: number; season: number; v: number; rival: string; pf?: number; pa?: number };
    return { label: label as string, game_id: x.game_id, season: x.season, rival: x.rival, value: fmt ? (fmt as (r: { pf: number; pa: number }) => string)({ pf: x.pf!, pa: x.pa! }) : String(Math.round(x.v)) };
  });
}

/** Dobles-dobles y triples-dobles con el club, por jugador. */
export function clubDoubles(db: Db, clubId: number, limit = 5) {
  const q = (min: number) => db.rows<{ player_id: number; name: string; v: number; seasons: number }>(
    `SELECT b.player_id, p.name, COUNT(*) AS v, COUNT(DISTINCT g.season) AS seasons FROM game_player_box b JOIN game g ON g.id = b.game_id JOIN player p ON p.id = b.player_id
     WHERE b.club_id = ? AND ${TENS} >= ? GROUP BY b.player_id ORDER BY v DESC LIMIT ?`,
    [clubId, min, limit],
  );
  return { dd: q(2), td: q(3) };
}

/**
 * Quién tiene ahora mismo un récord del club (el primero de cada lista de partido o de totales). Se calcula cada vez:
 * si alguien lo supera, la insignia pasa al nuevo dueño.
 */
function recordHolders(db: Db, clubId: number, totals: Record<string, { player_id: number; v: number }[]>) {
  const games = clubGameRecords(db, clubId, 1);
  const holders = new Map<number, string[]>();
  const put = (pid: number | undefined, label: string) => { if (pid !== undefined) holders.set(pid, [...(holders.get(pid) ?? []), label]); };
  for (const [k, label] of CLUB_GAME_RECS) { const r = games[k]?.[0]; if (r && r.v > 0) put(r.player_id, `${label} en un partido (${Math.round(r.v)})`); }
  const TOT: Record<string, string> = { points: 'Puntos', pir: 'Valoración', games: 'Partidos', rebounds: 'Rebotes', assists: 'Asistencias', steals: 'Robos', blocks: 'Tapones', dd: 'Dobles-dobles', td: 'Triples-dobles' };
  for (const [k, rows] of Object.entries(totals)) { const r = rows[0]; if (r && r.v > 0) put(r.player_id, `${TOT[k] ?? k} con el club (${Math.round(r.v)})`); }
  return holders;
}

export function legendRanking(db: Db, clubId: number, limit = 20, holders?: Map<number, string[]>) {
  const rows = db.rows<{ player_id: number; name: string; seasons: number; gp: number; pts: number; pir: number; stl: number; blk: number; drb: number; retired: number }>(
    `SELECT s.player_id, p.name, p.retired, COUNT(DISTINCT s.season) AS seasons, SUM(s.gp) AS gp, SUM(s.pts) AS pts, SUM(s.stl) AS stl, SUM(s.blk) AS blk, SUM(s.drb) AS drb,
       SUM(s.pts + s.orb + s.drb + s.ast + s.stl + s.blk + s.fd - (s.fga2 + s.fga3 - s.fgm2 - s.fgm3) - (s.fta - s.ftm) - s.tov - s.blka - s.pf) AS pir
     FROM player_season_stats s JOIN player p ON p.id = s.player_id WHERE s.club_id = ? AND s.source = 'sim' GROUP BY s.player_id HAVING SUM(s.gp) >= 10`,
    [clubId],
  );
  const titles = db.rows<{ season: number; competition_id: number }>('SELECT season, competition_id FROM season_result WHERE champion_id = ?', [clubId]);
  const played = new Map<string, number>();
  for (const r of db.rows<{ player_id: number; season: number; gp: number }>("SELECT player_id, season, SUM(gp) AS gp FROM player_season_stats WHERE club_id = ? AND source = 'sim' GROUP BY player_id, season", [clubId])) played.set(`${r.player_id}|${r.season}`, r.gp);
  const h = holders ?? new Map<number, string[]>();
  // v0.27: logros individuales con el club (premios de temporada principales y jugador del mes): +2 cada uno.
  const indiv = new Map<number, number>();
  for (const a of db.rows<{ player_id: number; n: number }>(
    "SELECT player_id, COUNT(*) AS n FROM (SELECT player_id FROM award WHERE club_id = ? AND (rank = 1 OR award IN ('quinteto', 'quinteto2')) UNION ALL SELECT player_id FROM month_award WHERE club_id = ?) GROUP BY player_id",
    [clubId, clubId],
  )) indiv.set(a.player_id, a.n);
  return rows.map((r) => {
    const won = titles.filter((t) => (played.get(`${r.player_id}|${t.season}`) ?? 0) >= 10);
    const tScore = won.reduce((a, t) => a + (t.competition_id === 3 ? 8 : [1, 4, 5, 6, 14].includes(t.competition_id) ? 15 : 10), 0);
    // v0.26: +1 por cada récord del club que tenga ahora mismo (se pierde si se lo quitan).
    const recs = h.get(r.player_id) ?? [];
    const ind = indiv.get(r.player_id) ?? 0;
    const score = 6 * r.seasons + 0.15 * r.gp + 0.02 * r.pir + 0.005 * r.pts + 0.05 * (r.stl + r.blk) + 0.01 * r.drb + tScore + recs.length;
    return { player_id: r.player_id, name: r.name, seasons: r.seasons, gp: r.gp, pts: r.pts, pir: r.pir, titles: won.length, awards: ind, records: recs, retired: r.retired, score: Math.round(score + 2 * ind) };
  }).sort((a, b) => b.score - a.score).slice(0, limit);
}

export function clubLegends(db: Db, clubId: number, limit = 20) {
  const top = (expr: string) =>
    db.rows<{ player_id: number; name: string; v: number; gp: number; seasons: number }>(
      `SELECT s.player_id, p.name, SUM(${expr}) AS v, SUM(s.gp) AS gp, COUNT(DISTINCT s.season) AS seasons FROM player_season_stats s JOIN player p ON p.id = s.player_id
       WHERE s.club_id = ? AND s.source = 'sim' GROUP BY s.player_id ORDER BY v DESC LIMIT 5`,
      [clubId],
    );
  const doubles = clubDoubles(db, clubId);
  const totals = {
    points: top('s.pts'),
    games: top('s.gp'),
    rebounds: top('s.orb + s.drb'),
    assists: top('s.ast'),
    pir: top('s.pts + s.orb + s.drb + s.ast + s.stl + s.blk + s.fd - (s.fga2 + s.fga3 - s.fgm2 - s.fgm3) - (s.fta - s.ftm) - s.tov - s.blka - s.pf'),
    steals: top('s.stl'),
    blocks: top('s.blk'),
    dd: doubles.dd,
    td: doubles.td,
  };
  const holders = recordHolders(db, clubId, totals);
  return {
    ...totals,
    gameRecords: clubGameRecords(db, clubId),
    teamRecords: clubTeamRecords(db, clubId),
    ranking: legendRanking(db, clubId, limit, holders),
    numbers: db.rows<{ number: number; player_id: number; name: string; season: number }>('SELECT r.number, r.player_id, p.name, r.season FROM retired_number r JOIN player p ON p.id = r.player_id WHERE r.club_id = ? ORDER BY r.number', [clubId]),
  };
}

/**
 * v0.26: tras cada partido de tu club, si alguien de los tuyos bate un récord del club en un partido, la prensa lo cuenta.
 * Solo a partir de que el club lleve una temporada de partidos en esta partida (antes cualquier cosa sería récord).
 */
export function clubRecordNews(db: Db, gameId: number, clubId: number): string[] {
  const played = db.rows<{ n: number }>('SELECT COUNT(*) AS n FROM game_team_box WHERE club_id = ? AND game_id <> ?', [clubId, gameId])[0]!.n;
  if (played < 30) return [];
  const out: string[] = [];
  for (const [k, label, expr] of CLUB_GAME_RECS) {
    const best = db.rows<{ v: number; name: string }>(
      `SELECT ${expr} AS v, p.name FROM game_player_box b JOIN player p ON p.id = b.player_id WHERE b.club_id = ? AND b.game_id <> ? ORDER BY v DESC LIMIT 1`,
      [clubId, gameId],
    )[0];
    const now = db.rows<{ v: number; name: string; player_id: number }>(
      `SELECT ${expr} AS v, p.name, b.player_id FROM game_player_box b JOIN player p ON p.id = b.player_id WHERE b.club_id = ? AND b.game_id = ? ORDER BY v DESC LIMIT 1`,
      [clubId, gameId],
    )[0];
    if (!best || !now || now.v <= best.v || now.v < (k === 'pts' ? 25 : k === 'val' ? 30 : 5)) continue;
    const txt = `Récord del club: ${now.name} firma ${Math.round(now.v)} de ${label.toLowerCase()} en un partido (el anterior era de ${best.name}, ${Math.round(best.v)}). Sube en el ranking de leyendas.`;
    db.exec("INSERT INTO news (season, day, club_id, player_id, kind, text, read) VALUES (?,?,?,?,'prensa',?,0)", [getUniverse(db)!.game_season, getUniverse(db)!.game_day, clubId, now.player_id, txt]);
    out.push(txt);
  }
  return out;
}

/**
 * Efeméride: si en una temporada anterior, el mismo día del calendario, alguien de tu club firmó 25 puntos o más,
 * la prensa lo recuerda («Tal día como hoy, hace N temporadas…»).
 */
export function anniversary(db: Db, season: number, day: number, userClub: number | null) {
  if (!userClub) return;
  const r = db.rows<{ name: string; pts: number; s: number; player_id: number }>(
    `SELECT p.name, b.pts, g.season AS s, b.player_id FROM game_player_box b JOIN game g ON g.id = b.game_id JOIN player p ON p.id = b.player_id
     WHERE b.club_id = ? AND g.day = ? AND g.season < ? AND b.pts >= 25 ORDER BY b.pts DESC LIMIT 1`,
    [userClub, day, season],
  )[0];
  if (!r) return;
  const u = getUniverse(db)!;
  db.exec("INSERT INTO news (season, day, club_id, player_id, kind, text, read) VALUES (?,?,NULL,?,'prensa',?,1)", [
    u.game_season, day, r.player_id, `Tal día como hoy, hace ${season - r.s} ${season - r.s === 1 ? 'temporada' : 'temporadas'}, ${r.name} anotó ${r.pts} puntos con tu club.`,
  ]);
}

/** Datos de organización del club para la pantalla. */
export function organization(db: Db, clubId: number) {
  const staff = staffOf(db, clubId);
  const a = arenaOf(db, clubId);
  const c = db.rows<{ cash: number; reputation: number; gate: number }>('SELECT cash, reputation, gate FROM club WHERE id = ?', [clubId])[0]!;
  const b = db.rows<{ budget: number; budget_extra: number }>('SELECT budget, budget_extra FROM club WHERE id = ?', [clubId])[0]!;
  const base = b.budget - b.budget_extra;
  const season = getUniverse(db)!.game_season;
  const coach = db.rows<{ name: string; ovr: number; salary: number; until: number | null; young: number }>(
    "SELECT name, ovr, salary, until, (SELECT COUNT(*) FROM coach y WHERE y.club_id = coach.club_id AND y.role = 'cantera') AS young FROM coach WHERE club_id = ? AND role = 'jefe' LIMIT 1", [clubId])[0] ?? null;
  return {
    coach, staff, staffCost: staffExtraCost(staff, base), hireFee: Math.round((base * 0.05) / 5000) * 5000, arena: a, arenaCost: a.arena < 5 ? arenaCost(a.arena, base) : null,
    vipCost: a.vip < 3 ? vipCost(a.vip, base) : null, seats: ARENA_SEATS[a.arena] ?? 0, auto: arenaAuto(db), outlook: arenaOutlook(db, clubId, season),
    cash: c.cash, reputation: c.reputation, gate: c.gate, payroll: payroll(db, clubId), idols: idolsOf(db, clubId, season),
  };
}

/** v0.16: el nombre real de un club español al empezar la partida (con su patrocinador de entonces). */
export function originalClubName(db: Db, clubId: number): string | null {
  const c = db.rows<{ short: string; name: string }>('SELECT short, name FROM club WHERE id = ?', [clubId])[0];
  const real = c ? REAL_CLUBS.find((r) => r.short === c.short)?.name ?? null : null;
  // v0.17: si el nombre es el de un patrocinador que firmaste tú, no se ofrece recuperarlo.
  const season = getUniverse(db)?.game_season;
  const raw = season ? db.rows<{ value: string }>('SELECT value FROM settings WHERE key = ?', [`sponsors.${season}.${clubId}`])[0]?.value : undefined;
  if (raw && c) {
    const st = JSON.parse(raw) as { offers: { id: string; brand: string; kind: string }[]; chosen: string[] };
    if (st.offers.some((o) => st.chosen.includes(o.id) && o.kind === 'nombre' && c.name.startsWith(o.brand))) return null;
  }
  return real && real !== c!.name ? real : null;
}
export function restoreClubName(db: Db, clubId: number): string | null {
  const n = originalClubName(db, clubId);
  if (n) db.exec('UPDATE club SET name = ? WHERE id = ?', [n, clubId]);
  return n;
}

/**
 * v0.26: títulos de tu club que aún no has celebrado (el cartel de campeón sale una vez por título).
 * En partidas anteriores, los títulos que ya tenías no salen.
 */
export function pendingTitles(db: Db): { season: number; competition_id: number; club: string }[] {
  const u = getUniverse(db);
  if (!u?.user_club_id) return [];
  const all = db.rows<{ season: number; competition_id: number; club: string }>(
    'SELECT r.season, r.competition_id, c.name AS club FROM season_result r JOIN club c ON c.id = r.champion_id WHERE r.champion_id = ? ORDER BY r.season, r.competition_id',
    [u.user_club_id],
  );
  const raw = getSetting(db, 'celebrated');
  if (raw === null) { setSetting(db, 'celebrated', JSON.stringify(all.map((t) => `${t.season}|${t.competition_id}`))); return []; }
  const seen = new Set(JSON.parse(raw) as string[]);
  return all.filter((t) => !seen.has(`${t.season}|${t.competition_id}`));
}
export function markCelebrated(db: Db) {
  const raw = getSetting(db, 'celebrated');
  const seen = new Set(raw ? (JSON.parse(raw) as string[]) : []);
  for (const t of pendingTitles(db)) seen.add(`${t.season}|${t.competition_id}`);
  setSetting(db, 'celebrated', JSON.stringify([...seen]));
}
