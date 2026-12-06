/**
 * Recomendaciones de fichajes (v0.15): a quién ficharía el director deportivo para mejorar tu equipo y por qué.
 *
 * 1. Necesidades: en cada puesto, tu titular y tu suplente (los dos mejores con ese puesto como natural, por su
 *    media en él) frente a la media de los titulares y suplentes de tu liga; y perfiles que faltan: tiradores
 *    (tiro de tres 68+; hacen falta 3), creadores (creación 68+ o manejo 70+; 2), protectores del aro (tapón 66+ o
 *    defensa interior 68+ con 2,05 m o más; 1) y defensores exteriores (defensa exterior 68+; 2).
 * 2. Candidatos: agentes libres, jugadores de otros clubes de Europa y España (traspaso, cláusula, cesión si juegan
 *    poco), los que acaban contrato (precontrato) y universitarios y NBA que escucharían un precontrato.
 * 3. Mejora = en su mejor puesto, lo que supera a tu titular (+ la mitad de lo que tu titular supera a tu suplente,
 *    que pasa a ser el suplente) o, si no, la mitad de lo que supera a tu suplente. Más: +2,5 por cubrir un perfil
 *    que falta, +1,5 si es joven con potencial (23 años o menos y 8 de margen), −1 con 33 años o más.
 * 4. Coste del primer año = sueldo que pediría + traspaso repartido entre los años de contrato (o su parte si viene
 *    cedido). Puntuación = mejora − 2 · coste / sueldo medio de tu plantilla. Solo los que caben en el presupuesto
 *    (los de la temporada que viene, en el de la temporada que viene).
 */
import { type Attrs, ATTR_KEYS, POSITIONS, type Pos, naturalPenalty, overallAt } from './attributes';
import { type Db, getSetting } from './schema';
import { getUniverse } from './season';
import { askSalary, marketValue, payroll } from './market';
import { windowState } from './transfers';
import { cupoAllowsIn } from './world';
import { NBA, NCAA } from './leagues';
import { outlookOf } from './outlook';

interface P {
  id: number; name: string; club_id: number | null; club: string | null; comp: number | null; pos1: Pos; pos2: Pos | null; height_cm: number;
  birth_year: number; potential_est: number; morale: number; nationality: string; ovr: number; attrs: Attrs; salary: number | null; until: number | null;
  clause: number | null; wants_out: number; listed: number; mpg: number | null;
}

export type SuggestKind = 'ahora' | 'cesion' | 'proxima';
export interface Suggestion {
  id: number; name: string; pos: string; ovr: number; age: number; club: string | null; kind: SuggestKind;
  /** Puntos de mejora estimados y puntuación final. */
  gain: number; score: number;
  salary: number; fee: number; reasons: string[];
  /** Dónde se hace. */
  how: string;
}

const PROFILES = {
  tirador: { label: 'tiradores', need: 3, has: (a: Attrs) => a.sht3 >= 68, txt: 'te falta tiro exterior' },
  creador: { label: 'creadores', need: 2, has: (a: Attrs) => a.cre >= 68 || a.hdl >= 70, txt: 'te falta quien se fabrique sus tiros y maneje' },
  aro: { label: 'protectores del aro', need: 1, has: (a: Attrs, h: number) => a.blk >= 66 || (a.intd >= 68 && h >= 205), txt: 'te falta protección del aro' },
  exterior: { label: 'defensores exteriores', need: 2, has: (a: Attrs) => a.perd >= 68, txt: 'te faltan defensores exteriores' },
} as const;
type ProfKey = keyof typeof PROFILES;

const eur = (x: number) => (x >= 1e6 ? `${(x / 1e6).toLocaleString('es-ES', { maximumFractionDigits: 2 })} M€` : `${Math.round(x / 1000).toLocaleString('es-ES')} mil €`);

function load(db: Db, season: number, where: string, args: unknown[]): P[] {
  return db.rows<Record<string, unknown>>(
    `SELECT p.id, p.name, p.club_id, c.name AS club, c.competition_id AS comp, p.pos1, p.pos2, p.height_cm, p.birth_year, p.potential_est, p.morale, p.nationality,
            p.wants_out, p.listed, k.salary, k.until, k.clause, a.*
     FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ? LEFT JOIN club c ON c.id = p.club_id LEFT JOIN contract k ON k.player_id = p.id
     WHERE p.retired = 0 AND p.youth = 0 AND ${where}`,
    [season, ...args],
  ).map((r) => ({
    id: Number(r.id), name: String(r.name), club_id: r.club_id === null ? null : Number(r.club_id), club: (r.club as string | null) ?? null, comp: r.comp === null || r.comp === undefined ? null : Number(r.comp),
    pos1: r.pos1 as Pos, pos2: (r.pos2 as Pos | null) ?? null, height_cm: Number(r.height_cm), birth_year: Number(r.birth_year), potential_est: Number(r.potential_est),
    morale: Number(r.morale), nationality: String(r.nationality), ovr: Number(r.ovr), attrs: Object.fromEntries(ATTR_KEYS.map((k) => [k, Number(r[k])])) as Attrs,
    salary: r.salary === null || r.salary === undefined ? null : Number(r.salary), until: r.until === null || r.until === undefined ? null : Number(r.until),
    clause: r.clause === null || r.clause === undefined ? null : Number(r.clause), wants_out: Number(r.wants_out ?? 0), listed: Number(r.listed ?? 0),
    mpg: mpgOf(db, season).get(Number(r.id)) ?? null,
  }));
}

/** Minutos por partido de todos esta temporada (una consulta; se guarda mientras no cambie la revisión). */
let mpgCache: { key: string; map: Map<number, number> } | null = null;
function mpgOf(db: Db, season: number): Map<number, number> {
  const rev = getSetting(db, 'revision') ?? '';
  const key = `${season}:${rev}`;
  if (mpgCache?.key === key) return mpgCache.map;
  const map = new Map<number, number>();
  for (const r of db.rows<{ id: number; m: number | null }>(
    "SELECT player_id AS id, CAST(SUM(sec) AS REAL) / 60 / NULLIF(SUM(gp), 0) AS m FROM player_season_stats WHERE season = ? AND source = 'sim' GROUP BY player_id",
    [season],
  )) if (r.m !== null) map.set(r.id, Number(r.m));
  mpgCache = { key, map };
  return map;
}

const atPos = (p: P, pos: Pos) => (naturalPenalty(p, pos) <= 1 ? overallAt(p.attrs, p, pos) : -1);

/** Titular y suplente de cada puesto (por su media en él, solo con ese puesto como natural). */
function depth(ps: P[]): Record<Pos, { s: number; b: number; sName: string | null }> {
  const out = {} as Record<Pos, { s: number; b: number; sName: string | null }>;
  for (const pos of POSITIONS) {
    const v = ps.map((p) => ({ p, v: atPos(p, pos) })).filter((x) => x.v > 0).sort((a, b) => b.v - a.v);
    out[pos] = { s: v[0]?.v ?? 40, b: v[1]?.v ?? 40, sName: v[0]?.p.name ?? null };
  }
  return out;
}

export function marketSuggestions(db: Db, clubId: number) {
  const u = getUniverse(db)!;
  const season = u.game_season;
  const comp = db.rows<{ c: number | null }>('SELECT competition_id AS c FROM club WHERE id = ?', [clubId])[0]?.c ?? null;
  const mine = load(db, season, 'p.club_id = ?', [clubId]);
  const my = depth(mine);
  // Referencia: la media de titulares y suplentes de los clubes de tu liga.
  const ref = {} as Record<Pos, { s: number; b: number }>;
  const clubs = comp === null ? [] : db.rows<{ id: number }>('SELECT id FROM club WHERE competition_id = ? AND id <> ?', [comp, clubId]).map((r) => r.id);
  const others = clubs.length ? load(db, season, `p.club_id IN (${clubs.join(',')})`, []) : [];
  const byClub = new Map<number, P[]>();
  for (const p of others) (byClub.get(p.club_id!) ?? byClub.set(p.club_id!, []).get(p.club_id!)!).push(p);
  for (const pos of POSITIONS) {
    const ds = [...byClub.values()].map((ps) => depth(ps)[pos]);
    ref[pos] = { s: ds.length ? ds.reduce((a, d) => a + d.s, 0) / ds.length : my[pos].s, b: ds.length ? ds.reduce((a, d) => a + d.b, 0) / ds.length : my[pos].b };
  }
  // Necesidades.
  const needs: { text: string; weight: number }[] = [];
  for (const pos of POSITIONS) {
    const gs = ref[pos].s - my[pos].s;
    const gb = ref[pos].b - my[pos].b;
    if (gs >= 2) needs.push({ text: `${pos} titular flojo: ${Math.round(my[pos].s)} de media en el puesto (${my[pos].sName ?? 'nadie'}) frente a ${Math.round(ref[pos].s)} de los titulares de tu liga`, weight: gs });
    else if (gb >= 3) needs.push({ text: `${pos} suplente flojo: ${Math.round(my[pos].b)} frente a ${Math.round(ref[pos].b)} de los suplentes de tu liga`, weight: gb / 2 });
  }
  const top = [...mine].sort((a, b) => b.ovr - a.ovr).slice(0, 10);
  const lacking = new Set<ProfKey>();
  for (const k of Object.keys(PROFILES) as ProfKey[]) {
    const n = top.filter((p) => PROFILES[k].has(p.attrs, p.height_cm)).length;
    if (n < PROFILES[k].need) { lacking.add(k); needs.push({ text: `Solo ${n} ${PROFILES[k].label} en tu rotación (lo normal son ${PROFILES[k].need} o más)`, weight: 2 * (PROFILES[k].need - n) }); }
  }
  const expiring = mine.filter((p) => p.until !== null && p.until <= season && p.ovr >= (top[6]?.ovr ?? 0));
  if (expiring.length) needs.push({ text: `Acaban contrato jugadores importantes: ${expiring.map((p) => p.name).join(', ')}. Renueva o busca recambio`, weight: 1 });
  needs.sort((a, b) => b.weight - a.weight);

  // Dinero.
  const budget = db.rows<{ budget: number; cash: number }>('SELECT budget, cash FROM club WHERE id = ?', [clubId])[0]!;
  const room = budget.budget - payroll(db, clubId);
  const staying = Number(db.rows<{ s: number | null }>('SELECT SUM(salary) AS s FROM contract WHERE club_id = ? AND until > ?', [clubId, season])[0]?.s ?? 0)
    + Number(db.rows<{ s: number | null }>('SELECT SUM(salary) AS s FROM precontract WHERE club_id = ?', [clubId])[0]?.s ?? 0);
  const roomNext = budget.budget - staying;
  const avgSalary = Math.max(150_000, mine.reduce((a, p) => a + (p.salary ?? 0), 0) / Math.max(1, mine.length));
  const win = windowState(db);

  // Candidatos: libres, Europa y España (fuera de la NCAA y la NBA), NBA en su último año y universitarios.
  const floor = Math.min(...POSITIONS.map((p) => my[p].b)) - 2;
  const pre = new Set(db.rows<{ id: number }>('SELECT player_id AS id FROM precontract').map((r) => r.id));
  const pool = load(db, season, `(p.club_id IS NULL OR p.club_id <> ?) AND a.ovr >= ?`, [clubId, Math.max(45, Math.round(floor))]).filter((p) => !pre.has(p.id));
  // Los tres mejores de cada club: su club pide más (como en las negociaciones).
  const key = new Set<number>();
  {
    const seen = new Map<number, number>();
    for (const r of db.rows<{ id: number; c: number }>('SELECT p.id, p.club_id AS c FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ? WHERE p.club_id IS NOT NULL AND p.retired = 0 ORDER BY a.ovr DESC', [season])) {
      const n = seen.get(r.c) ?? 0;
      if (n < 3) key.add(r.id);
      seen.set(r.c, n + 1);
    }
  }
  const out: Suggestion[] = [];
  for (const p of pool) {
    const age = season - p.birth_year;
    let gain = 0;
    let gainTxt = '';
    for (const pos of POSITIONS) {
      const v = atPos(p, pos);
      if (v < 0) continue;
      const d = my[pos];
      const g = v > d.s ? v - d.s + 0.5 * (d.s - d.b) : v > d.b ? 0.5 * (v - d.b) : 0;
      if (g > gain) {
        gain = g;
        gainTxt = v > d.s ? `Sería tu titular en ${pos}: ${Math.round(v)} de media en el puesto frente a ${Math.round(d.s)} de ${d.sName ?? 'tu titular'}` : `Mejora tu banquillo en ${pos}: ${Math.round(v)} frente a ${Math.round(d.b)} de tu suplente`;
      }
    }
    const reasons: string[] = [];
    let extra = 0;
    for (const k of lacking) if (PROFILES[k].has(p.attrs, p.height_cm)) { extra += 2.5; reasons.push(`Cubre un hueco: ${PROFILES[k].txt}`); }
    if (gain <= 0 && extra <= 0) continue;
    if (gainTxt) reasons.unshift(gainTxt);
    if (age <= 23 && p.potential_est - p.ovr >= 8) { extra += 1.5; reasons.push(`Joven con margen: ${age} años y potencial estimado ${p.potential_est}`); }
    if (age >= 33) extra -= 1;
    const cupo = cupoAllowsIn(db, clubId, p.nationality);
    // Cómo y cuánto.
    const ask = askSalary({ ovr: p.ovr, age, potential_est: p.potential_est, morale: p.morale });
    let kind: SuggestKind = 'ahora';
    let fee = 0;
    let salary = ask;
    let how = '';
    if (p.club_id === null) {
      reasons.push('Agente libre: sin traspaso');
      how = 'Fichar desde su ficha';
    } else if (p.comp === NCAA || p.comp === NBA) {
      const o = outlookOf(db, p.id, clubId, season);
      if (!o.ok || (p.comp === NBA && (p.until ?? 99) > season)) continue;
      kind = 'proxima';
      salary = Math.round((ask * o.factor) / 10_000) * 10_000;
      reasons.push(p.comp === NCAA ? `Universitario: ${o.label.toLowerCase()}` : `NBA: ${o.detail}`);
      how = 'Mercado › Próxima temporada';
    } else if (p.until !== null && p.until <= season) {
      kind = 'proxima';
      reasons.push(`Acaba contrato con ${p.club}: precontrato sin traspaso para la temporada que viene`);
      how = 'Mercado › Próxima temporada';
    } else if ((p.mpg ?? 99) < 12 && p.salary !== null) {
      kind = 'cesion';
      salary = Math.round((p.salary * 0.5) / 10_000) * 10_000;
      reasons.push(`Juega poco en ${p.club} (${(p.mpg ?? 0).toFixed(0)} min por partido): podría venir cedido pagando la mitad de su sueldo`);
      how = 'Pedirlo cedido desde su ficha';
    } else {
      const yearsLeft = (p.until ?? season) - season;
      const value = marketValue({ ovr: p.ovr, age, potential_est: p.potential_est, morale: p.morale }, yearsLeft);
      fee = p.clause !== null && p.clause < value * 1.3 ? p.clause : Math.round((value * (key.has(p.id) ? 1.3 : 1)) / 10_000) * 10_000;
      if (key.has(p.id) && fee !== p.clause) reasons.push(`Es de los tres mejores de ${p.club}: costará convencer a su club`);
      if (p.wants_out || p.listed) { fee = Math.round((fee * 0.8) / 10_000) * 10_000; reasons.push(p.wants_out ? `Quiere salir de ${p.club}: su club lo dejaría ir más barato` : `${p.club} lo ha puesto en el mercado`); }
      if (p.clause !== null && fee === p.clause) reasons.push(`Cláusula asequible: ${eur(p.clause)}`);
      how = 'Hacer una oferta desde su ficha';
    }
    if (cupo && kind !== 'proxima') continue;
    const years = age >= 31 ? 1 : 2;
    const firstYear = salary + fee / years;
    const fits = kind === 'proxima' ? salary <= roomNext : salary <= room && fee <= Math.max(0, budget.cash);
    if (!fits) continue;
    if (kind !== 'proxima' && !win.open && p.club_id !== null) continue;
    reasons.push(`Coste: ${eur(salary)} de sueldo${fee ? ` + ${eur(fee)} de traspaso` : ''}${kind === 'proxima' ? ` (te quedan ${eur(Math.max(0, roomNext))} para la temporada que viene)` : ` (te quedan ${eur(Math.max(0, room))} de presupuesto)`}`);
    const score = gain + extra - 2 * (firstYear / avgSalary) + (kind === 'ahora' ? 0.5 : 0);
    if (score <= 0.5) continue;
    out.push({ id: p.id, name: p.name, pos: `${p.pos1}${p.pos2 ? `/${p.pos2}` : ''}`, ovr: p.ovr, age, club: p.club, kind, gain: Math.round(gain * 10) / 10, score: Math.round(score * 10) / 10, salary, fee, reasons, how });
  }
  out.sort((a, b) => b.score - a.score);
  const pick = (k: SuggestKind, n: number) => out.filter((s) => s.kind === k).slice(0, n);
  return {
    window: win.label,
    room, roomNext,
    needs: needs.slice(0, 6).map((n) => n.text),
    now: pick('ahora', 8),
    loans: pick('cesion', 5),
    next: pick('proxima', 6),
  };
}
