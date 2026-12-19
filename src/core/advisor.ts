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
import { loanBlocker } from './club';
import { askSalary, marketValue, nextSeasonMoney, payroll, wageLimit } from './market';
import { type Interest, attractiveness, clubLevel, interestOf, stepDownFactor, windowState } from './transfers';
import { cupoOf as cupoClass } from './names';
import { cupoAllowsIn } from './world';
import { NBA, NCAA } from './leagues';
import { type OutlookCache, outlookOf } from './outlook';
import { STYLES, clubStyleTop, clubStyleWeights, styleFit, styleScores } from './style';
import { loadTeam } from './season';

interface P {
  id: number; name: string; club_id: number | null; club: string | null; comp: number | null; pos1: Pos; pos2: Pos | null; height_cm: number;
  birth_year: number; potential_est: number; morale: number; nationality: string; ovr: number; attrs: Attrs; salary: number | null; until: number | null;
  clause: number | null; wants_out: number; listed: number; mpg: number | null;
}

export type SuggestKind = 'ahora' | 'cesion' | 'proxima';
/** Qué se busca: cambia cómo se mide la mejora y cuánto pesa el dinero. */
export type SearchGoal = 'titular' | 'suplente' | 'futuro' | 'ganga' | 'estrella' | 'cualquiera';
export const GOALS: Record<SearchGoal, { label: string; hint: string }> = {
  titular: { label: 'Un titular', hint: 'Mejor que tu titular en su puesto' },
  suplente: { label: 'Un suplente', hint: 'Mejor que tu suplente, sin pagar como un titular' },
  futuro: { label: 'A futuro', hint: '23 años o menos con margen de mejora' },
  ganga: { label: 'Gangas', hint: 'Lo que más mejora por cada euro' },
  estrella: { label: 'Una estrella', hint: 'Claramente mejor que los titulares de tu liga, aunque cueste' },
  cualquiera: { label: 'Lo que más mejore', hint: 'Titular o suplente, lo que más aporte para su coste' },
};
export interface SuggestFilters {
  goal?: SearchGoal;
  pos?: Pos | '';
  ovrMin?: number | null;
  ovrMax?: number | null;
  maxSalary?: number | null;
  maxFee?: number | null;
  maxAge?: number | null;
  sources?: SuggestKind[];
  /** Solo los que caben en el presupuesto (por defecto, sí). */
  affordable?: boolean;
  order?: 'puntos' | 'estilo' | 'barato' | 'joven';
  /** v0.16: cupo (nacional, comunitario, extracomunitario). */
  cupo?: ('NAC' | 'COM' | 'EXT')[];
  /** v0.16: ver también a los que no querrían venir (por defecto, no). */
  reluctant?: boolean;
  /** v0.28: solo jugadores que piden el traspaso o que su club ha puesto en venta. */
  onlyOut?: boolean;
}
export interface Suggestion {
  id: number; name: string; pos: string; ovr: number; age: number; potential: number; club: string | null; kind: SuggestKind;
  /** Puntos de mejora estimados y puntuación final. */
  gain: number; score: number;
  salary: number; fee: number; reasons: string[];
  /** Encaje con tu estilo (0-99) y qué estilos marca. */
  style: number; styleGood: string[]; styleWeak: string[];
  /** ¿Cabe en el presupuesto? */
  fits: boolean;
  /** Dónde se hace. */
  how: string;
  /** v0.16: nacionalidad (para el cupo) y si le interesa venir. */
  nationality: string; interest: Interest;
  /** v0.28: 1 = pide salir; 2 = transferible (su club lo vende); 0 = ninguno. */
  out: 0 | 1 | 2;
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
  const mpg = mpgOf(db, season);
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
    mpg: mpg.get(Number(r.id)) ?? null,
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

export function marketSuggestions(db: Db, clubId: number, f: SuggestFilters = {}) {
  const u = getUniverse(db)!;
  const season = u.game_season;
  const comp = db.rows<{ c: number | null }>('SELECT competition_id AS c FROM club WHERE id = ?', [clubId])[0]?.c ?? null;
  const mine = load(db, season, 'p.club_id = ?', [clubId]);
  const retiring0 = new Set(db.rows<{ id: number }>('SELECT id FROM player WHERE club_id = ? AND retiring = ?', [clubId, season]).map((r) => r.id));
  const my = depth(mine);
  // Referencia: la media de titulares y suplentes de los clubes de tu liga.
  const ref = {} as Record<Pos, { s: number; b: number }>;
  const clubs = comp === null ? [] : db.rows<{ id: number; budget: number }>('SELECT id, budget FROM club WHERE competition_id = ?', [comp]);
  const others = clubs.length > 1 ? load(db, season, `p.club_id IN (${clubs.filter((c) => c.id !== clubId).map((c) => c.id).join(',')})`, []) : [];
  const byClub = new Map<number, P[]>();
  for (const p of others) (byClub.get(p.club_id!) ?? byClub.set(p.club_id!, []).get(p.club_id!)!).push(p);
  for (const pos of POSITIONS) {
    const ds = [...byClub.values()].map((ps) => depth(ps)[pos]);
    ref[pos] = { s: ds.length ? ds.reduce((a, d) => a + d.s, 0) / ds.length : my[pos].s, b: ds.length ? ds.reduce((a, d) => a + d.b, 0) / ds.length : my[pos].b };
  }
  // Necesidades.
  const needs: { text: string; weight: number; pos?: Pos; starter?: boolean }[] = [];
  for (const pos of POSITIONS) {
    const gs = ref[pos].s - my[pos].s;
    const gb = ref[pos].b - my[pos].b;
    if (gs >= 2) needs.push({ text: `${pos} titular flojo: ${Math.round(my[pos].s)} de media en el puesto (${my[pos].sName ?? 'nadie'}) frente a ${Math.round(ref[pos].s)} de los titulares de tu liga`, weight: gs, pos, starter: true });
    else if (gb >= 3) needs.push({ text: `${pos} suplente flojo: ${Math.round(my[pos].b)} frente a ${Math.round(ref[pos].b)} de los suplentes de tu liga`, weight: gb / 2, pos, starter: false });
  }
  const top = [...mine].sort((a, b) => b.ovr - a.ovr).slice(0, 10);
  const lacking = new Set<ProfKey>();
  for (const k of Object.keys(PROFILES) as ProfKey[]) {
    const n = top.filter((p) => PROFILES[k].has(p.attrs, p.height_cm)).length;
    if (n < PROFILES[k].need) { lacking.add(k); needs.push({ text: `Solo ${n} ${PROFILES[k].label} en tu rotación (lo normal son ${PROFILES[k].need} o más)`, weight: 2 * (PROFILES[k].need - n) }); }
  }
  const leaving = mine.filter((p) => retiring0.has(p.id));
  if (leaving.length) needs.push({ text: `Se retiran al final de la temporada: ${leaving.map((p) => p.name).join(', ')}. Busca recambio para la que viene`, weight: 1.5 });
  const expiring = mine.filter((p) => p.until !== null && p.until <= season && p.ovr >= (top[6]?.ovr ?? 0) && !retiring0.has(p.id));
  if (expiring.length) needs.push({ text: `Acaban contrato jugadores importantes: ${expiring.map((p) => p.name).join(', ')}. Renueva o busca recambio`, weight: 1 });
  needs.sort((a, b) => b.weight - a.weight);

  // Dinero y nivel de presupuesto frente a tu liga.
  const budget = db.rows<{ budget: number; cash: number }>('SELECT budget, cash FROM club WHERE id = ?', [clubId])[0]!;
  // v0.24: con caja común, la caja también cuenta para sueldos.
  const room = wageLimit(db, clubId) - payroll(db, clubId);
  const staying = Number(db.rows<{ s: number | null }>('SELECT SUM(salary) AS s FROM contract WHERE club_id = ? AND until > ?', [clubId, season])[0]?.s ?? 0)
    + Number(db.rows<{ s: number | null }>('SELECT SUM(salary) AS s FROM precontract WHERE club_id = ?', [clubId])[0]?.s ?? 0);
  const roomNext = nextSeasonMoney(db, clubId).budget + nextSeasonMoney(db, clubId).cash - staying;
  const avgSalary = Math.max(150_000, mine.reduce((a, p) => a + (p.salary ?? 0), 0) / Math.max(1, mine.length));
  const rank = clubs.length ? [...clubs].sort((a, b) => b.budget - a.budget).findIndex((c) => c.id === clubId) + 1 : 1;
  const n = Math.max(1, clubs.length);
  const tier = rank <= Math.ceil(n / 3) ? 'alto' : rank <= Math.ceil((2 * n) / 3) ? 'medio' : 'bajo';
  const win = windowState(db);
  // Lo que se busca por defecto: con poco presupuesto, gangas; si hay un titular flojo, un titular.
  const suggestedGoal: SearchGoal = tier === 'bajo' ? 'ganga' : needs.some((x) => x.starter) ? 'titular' : 'cualquiera';
  const goal = f.goal ?? suggestedGoal;
  const sources = f.sources?.length ? f.sources : (['ahora', 'cesion', 'proxima'] as SuggestKind[]);
  const affordable = f.affordable ?? true;

  // Tu estilo, según tu táctica.
  const tac = loadTeam(db, clubId, season).tactics;
  const sw = clubStyleWeights(tac);
  const styleTop = clubStyleTop(sw);

  // Candidatos.
  const floor = goal === 'futuro' ? 45 : Math.min(...POSITIONS.map((p) => my[p].b)) - 4;
  const minOvr = Math.max(40, Math.round(Math.min(floor, f.ovrMin ?? 99)));
  const pre = new Set(db.rows<{ id: number }>('SELECT player_id AS id FROM precontract').map((r) => r.id));
  // Los que han anunciado que se retiran no interesan para la temporada que viene (ahora sí, como temporales).
  const retiring = new Set(db.rows<{ id: number }>('SELECT id FROM player WHERE retiring = ?', [season]).map((r) => r.id));
  const pool = load(db, season, `(p.club_id IS NULL OR p.club_id <> ?) AND a.ovr >= ?`, [clubId, minOvr]).filter((p) => !pre.has(p.id) && !(retiring.has(p.id) && p.club_id !== null));
  // Los tres mejores de cada club: su club pide más (como en las negociaciones).
  const key = new Set<number>();
  {
    const seen = new Map<number, number>();
    for (const r of db.rows<{ id: number; c: number }>('SELECT p.id, p.club_id AS c FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ? WHERE p.club_id IS NOT NULL AND p.retired = 0 ORDER BY a.ovr DESC', [season])) {
      const k = seen.get(r.c) ?? 0;
      if (k < 3) key.add(r.id);
      seen.set(r.c, k + 1);
    }
  }
  // v0.16: recién llegados a su club (esta temporada o el verano pasado): su club no quiere venderlos tan pronto.
  const lastDayPrev = Number(db.rows<{ d: number | null }>('SELECT MAX(day) AS d FROM game WHERE season = ?', [season - 1])[0]?.d ?? 999);
  const arrived = new Set(db.rows<{ id: number; c: number }>("SELECT player_id AS id, to_club AS c FROM transfer WHERE kind <> 'renovacion' AND to_club IS NOT NULL AND (season = ? OR (season = ? AND day >= ?))", [season, season - 1, lastDayPrev]).map((r) => `${r.id}:${r.c}`));
  const out: Suggestion[] = [];
  const cupoCache = new Map<string, string | null>();
  const cupoOf = (nat: string) => { if (!cupoCache.has(nat)) cupoCache.set(nat, cupoAllowsIn(db, clubId, nat)); return cupoCache.get(nat)!; };
  const olCache: OutlookCache = {};
  const lvlCache = new Map<number, number>();
  const myLevel = clubLevel(db, clubId, lvlCache) ?? 60;
  const att = attractiveness(db, clubId);
  for (const p of pool) {
    // v0.28: solo los que piden salir o están en la lista de transferibles.
    if (f.onlyOut && !(p.wants_out || p.listed)) continue;
    const age = season - p.birth_year;
    if (f.ovrMin != null && p.ovr < f.ovrMin) continue;
    if (f.ovrMax != null && p.ovr > f.ovrMax) continue;
    if (f.maxAge != null && age > f.maxAge) continue;
    if (goal === 'futuro' && (age > 23 || p.potential_est - p.ovr < 6)) continue;
    if (f.cupo?.length && !f.cupo.includes(cupoClass(p.nationality))) continue;
    // Mejora en su mejor puesto (o en el elegido), según lo que se busca.
    let gain = 0;
    let gainTxt = '';
    const poss = f.pos ? [f.pos] : POSITIONS;
    for (const pos of poss) {
      const v = atPos(p, pos);
      if (v < 0) continue;
      const d = my[pos];
      let g = 0;
      let txt = '';
      if (goal === 'titular' || goal === 'estrella') {
        if (v > d.s) { g = v - d.s + 0.5 * (d.s - d.b); txt = `Sería tu titular en ${pos}: ${Math.round(v)} de media en el puesto frente a ${Math.round(d.s)} de ${d.sName ?? 'tu titular'}`; }
        if (goal === 'estrella' && v < Math.max(d.s, ref[pos].s) + 3) g = 0;
      } else if (goal === 'suplente') {
        if (v > d.b) { g = Math.min(v, d.s + 2) - d.b; txt = v > d.s + 2 ? `Mejora tu banquillo en ${pos} (${Math.round(v)} frente a ${Math.round(d.b)}), aunque es mejor que tu titular: querrá minutos de titular` : `Mejora tu banquillo en ${pos}: ${Math.round(v)} frente a ${Math.round(d.b)} de tu suplente`; }
      } else if (goal === 'futuro') {
        const potAt = v + (p.potential_est - p.ovr);
        g = Math.max(0.5, 0.6 * (potAt - d.s) + 0.3 * (v - d.b));
        txt = `A futuro en ${pos}: ${Math.round(v)} de media ahora y potencial estimado ${p.potential_est} (tu titular tiene ${Math.round(d.s)})`;
      } else {
        g = v > d.s ? v - d.s + 0.5 * (d.s - d.b) : v > d.b ? 0.5 * (v - d.b) : 0;
        txt = v > d.s ? `Sería tu titular en ${pos}: ${Math.round(v)} de media en el puesto frente a ${Math.round(d.s)} de ${d.sName ?? 'tu titular'}` : `Mejora tu banquillo en ${pos}: ${Math.round(v)} frente a ${Math.round(d.b)} de tu suplente`;
      }
      if (g > gain) { gain = g; gainTxt = txt; }
    }
    const reasons: string[] = [];
    let extra = 0;
    for (const k of lacking) if (PROFILES[k].has(p.attrs, p.height_cm)) { extra += 2.5; reasons.push(`Cubre un hueco: ${PROFILES[k].txt}`); }
    if (gain <= 0 && (extra <= 0 || goal === 'titular' || goal === 'estrella' || goal === 'suplente' || f.pos)) continue;
    if (gainTxt) reasons.unshift(gainTxt);
    if (goal !== 'futuro' && age <= 23 && p.potential_est - p.ovr >= 8) { extra += 1.5; reasons.push(`Joven con margen: ${age} años y potencial estimado ${p.potential_est}`); }
    if (age >= 33) extra -= 1;
    // Cómo y cuánto.
    const ask = askSalary({ ovr: p.ovr, age, potential_est: p.potential_est, morale: p.morale });
    let kind: SuggestKind = 'ahora';
    let fee = 0;
    // v0.16: lo que pediría de verdad a tu club: más si baja de categoría, menos si tu club le atrae.
    const nbaNcaa = p.comp === NCAA || p.comp === NBA;
    const stepF = nbaNcaa ? 1 : stepDownFactor(p.club_id === null ? null : clubLevel(db, p.club_id, lvlCache), myLevel, p.ovr, p.mpg);
    const interest = interestOf(stepF);
    if (interest === 'dificil' && !f.reluctant) continue;
    let salary = nbaNcaa ? ask : Math.round((ask * stepF) / att / 10_000) * 10_000;
    let how = '';
    if (p.club_id === null) {
      reasons.push('Agente libre: sin traspaso');
      how = 'Fichar desde su ficha';
    } else if (p.comp === NCAA || p.comp === NBA) {
      if (!sources.includes('proxima')) continue;
      if (p.comp === NBA && (p.until ?? 99) > season) continue;
      const o = outlookOf(db, p.id, clubId, season, olCache);
      if (!o.ok) continue;
      kind = 'proxima';
      salary = Math.round((ask * o.factor) / 10_000) * 10_000;
      reasons.push(p.comp === NCAA ? `Universitario: ${o.label.toLowerCase()}` : `NBA: ${o.detail}`);
      how = 'Mercado › Próxima temporada';
    } else if (p.until !== null && p.until <= season) {
      kind = 'proxima';
      reasons.push(`Acaba contrato con ${p.club}: precontrato sin traspaso para la temporada que viene`);
      how = 'Mercado › Próxima temporada';
    } else if ((p.mpg ?? 99) < 12 && p.salary !== null && (!sources.includes('cesion') || !loanBlocker(db, p.id))) {
      // v0.24: solo si su club lo cedería de verdad (antes salían cesiones que luego su club rechazaba).
      kind = 'cesion';
      salary = Math.round((p.salary * 0.5) / 10_000) * 10_000;
      // Cedido: le basta con jugar; no pide más por bajar de categoría.
      reasons.push(`Juega poco en ${p.club} (${(p.mpg ?? 0).toFixed(0)} min por partido): podría venir cedido pagando la mitad de su sueldo`);
      how = 'Pedirlo cedido desde su ficha';
    } else {
      const yearsLeft = (p.until ?? season) - season;
      const value = marketValue({ ovr: p.ovr, age, potential_est: p.potential_est, morale: p.morale }, yearsLeft);
      const recent = arrived.has(`${p.id}:${p.club_id}`) && !(p.morale < 45 || p.wants_out || p.listed || (p.mpg !== null && p.mpg < 10));
      fee = p.clause !== null && p.clause < value * 1.3 * (recent ? 1.6 : 1) ? p.clause : Math.round((value * (key.has(p.id) ? 1.3 : 1) * (recent ? 1.6 : 1)) / 10_000) * 10_000;
      if (recent && fee !== p.clause) reasons.push(`Acaba de llegar a ${p.club}: no quiere venderlo tan pronto (pide más)`);
      if (key.has(p.id) && fee !== p.clause) reasons.push(`Es de los tres mejores de ${p.club}: costará convencer a su club`);
      if (p.wants_out || p.listed) { fee = Math.round((fee * 0.8) / 10_000) * 10_000; reasons.push(p.wants_out ? `Quiere salir de ${p.club}: su club lo dejaría ir más barato` : `${p.club} lo ha puesto en el mercado`); }
      if (p.clause !== null && fee === p.clause) reasons.push(`Cláusula asequible: ${eur(p.clause)}`);
      how = 'Hacer una oferta desde su ficha';
    }
    if (!sources.includes(kind)) continue;
    if (interest === 'convencer') reasons.push(`Viene de un club de más nivel: pide un ${Math.round((stepF - 1) * 100)} % más (prometerle ser titular ayuda)`);
    else if (interest === 'dificil') reasons.push(`No le interesa: tu club está por debajo de lo que busca y pediría un ${Math.round((stepF - 1) * 100)} % más`);
    if (f.maxSalary != null && salary > f.maxSalary) continue;
    if (f.maxFee != null && fee > f.maxFee) continue;
    if (kind !== 'proxima' && cupoOf(p.nationality)) continue;
    if (kind !== 'proxima' && !win.open && p.club_id !== null) continue;
    const years = age >= 31 ? 1 : 2;
    const firstYear = salary + fee / years;
    const fits = kind === 'proxima' ? salary <= roomNext : salary <= wageLimit(db, clubId, fee) - payroll(db, clubId) && fee <= Math.max(0, budget.cash);
    if (!fits && affordable) continue;
    reasons.push(`Coste: ${eur(salary)} de sueldo${fee ? ` + ${eur(fee)} de traspaso` : ''}${fits ? (kind === 'proxima' ? ` (te quedan ${eur(Math.max(0, roomNext))} para la temporada que viene)` : ` (te quedan ${eur(Math.max(0, room))} de presupuesto)`) : ' — no cabe en tu presupuesto ahora mismo'}`);
    // Estilo.
    const sf = styleFit(styleScores(p.attrs, p.height_cm), sw);
    if (sf.good.length) reasons.push(`Encaja con tu estilo: ${sf.good.map((k) => STYLES[k].label.toLowerCase()).join(', ')}`);
    if (sf.weak.length) reasons.push(`Flojea en lo que pide tu estilo: ${sf.weak.map((k) => STYLES[k].label.toLowerCase()).join(', ')}`);
    const styleAdj = 0.1 * (sf.fit - 60) - (interest === 'convencer' && kind !== 'cesion' ? 0.5 : 0);
    // Cuánto pesa el dinero según lo que se busca (y si te sobra o te falta).
    const costW = goal === 'estrella' ? 0.6 : goal === 'suplente' ? 2.6 : goal === 'futuro' ? 1.5 : 2;
    const cost = firstYear / avgSalary;
    const score = goal === 'ganga'
      ? (gain + extra + styleAdj) / (cost + 0.35) * 2
      : gain + extra + styleAdj - costW * cost + (kind === 'ahora' ? 0.5 : 0) + (goal === 'futuro' ? 0.15 * (p.potential_est - p.ovr) : 0);
    if (score <= 0.3) continue;
    out.push({
      id: p.id, name: p.name, pos: `${p.pos1}${p.pos2 ? `/${p.pos2}` : ''}`, ovr: p.ovr, age, potential: p.potential_est, club: p.club, kind,
      gain: Math.round(gain * 10) / 10, score: Math.round(score * 10) / 10, salary, fee, reasons, how,
      style: sf.fit, styleGood: sf.good.map((k) => STYLES[k].label), styleWeak: sf.weak.map((k) => STYLES[k].label), fits,
      nationality: p.nationality, interest: kind === 'cesion' || nbaNcaa ? 'quiere' : interest,
      out: p.wants_out ? 1 : p.listed ? 2 : 0,
    });
  }
  const order = f.order ?? 'puntos';
  out.sort((a, b) => order === 'estilo' ? b.style - a.style || b.score - a.score
    : order === 'barato' ? a.salary + a.fee / 2 - (b.salary + b.fee / 2)
    : order === 'joven' ? a.age - b.age || b.score - a.score
    : b.score - a.score);
  const count = (k: SuggestKind) => out.filter((s) => s.kind === k).length;
  return {
    window: win.label,
    room, roomNext,
    tier, rank, clubs: n, budget: budget.budget,
    styleTop: styleTop.map((k) => STYLES[k].label),
    needs: needs.slice(0, 6).map((x) => x.text),
    goal, suggestedGoal,
    list: out.slice(0, 25),
    counts: { ahora: count('ahora'), cesion: count('cesion'), proxima: count('proxima'), total: out.length },
  };
}

/** Encaje de un jugador con cada estilo y con el tuyo (para su ficha). */
export function playerStyle(db: Db, playerId: number) {
  const u = getUniverse(db)!;
  const p = load(db, u.game_season, 'p.id = ?', [playerId])[0];
  if (!p) return null;
  const sw = clubStyleWeights(loadTeam(db, u.user_club_id!, u.game_season).tactics);
  const sc = styleScores(p.attrs, p.height_cm);
  const sf = styleFit(sc, sw);
  return {
    scores: sc,
    fit: sf.fit,
    good: sf.good.map((k) => STYLES[k].label),
    weak: sf.weak.map((k) => STYLES[k].label),
    own: sf.own.map((k) => STYLES[k].label),
    clubTop: clubStyleTop(sw).map((k) => STYLES[k].label),
  };
}

/** v0.16: pesos del estilo de tu club (para calcular el encaje en la tabla de jugadores del mercado). */
export function myStyleWeights(db: Db) {
  const u = getUniverse(db)!;
  return clubStyleWeights(loadTeam(db, u.user_club_id!, u.game_season).tactics);
}
