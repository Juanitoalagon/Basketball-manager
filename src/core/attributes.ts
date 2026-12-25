/**
 * Jugadores: atributos 1-99, posiciones, media por posición y generador.
 * Todo lo generado se marca como origen 'generado'; nunca se mezcla con datos reales.
 */
import { Rng } from './rng';

export const POSITIONS = ['PG', 'SG', 'SF', 'PF', 'C'] as const;
export type Pos = (typeof POSITIONS)[number];
export const POS_LABEL: Record<Pos, string> = { PG: 'Base', SG: 'Escolta', SF: 'Alero', PF: 'Ala-pívot', C: 'Pívot' };

export type AttrGroup = 'off' | 'def' | 'fis' | 'men';
export const ATTRS = [
  { key: 'drive', label: 'Penetración', group: 'off' },
  { key: 'fin', label: 'Finalización', group: 'off' },
  { key: 'sht2', label: 'Tiro de dos', group: 'off' },
  { key: 'sht3', label: 'Tiro de tres', group: 'off' },
  { key: 'ft', label: 'Tiros libres', group: 'off' },
  { key: 'hdl', label: 'Manejo de balón', group: 'off' },
  { key: 'vis', label: 'Visión de juego', group: 'off' },
  { key: 'pas', label: 'Pase', group: 'off' },
  { key: 'cre', label: 'Creación de tiro', group: 'off' },
  { key: 'post', label: 'Juego al poste', group: 'off' },
  { key: 'offb', label: 'Movimiento sin balón', group: 'off' },
  { key: 'oreb', label: 'Rebote ofensivo', group: 'off' },
  { key: 'perd', label: 'Defensa exterior', group: 'def' },
  { key: 'intd', label: 'Defensa interior', group: 'def' },
  { key: 'hlpd', label: 'Defensa colectiva', group: 'def' },
  { key: 'ant', label: 'Anticipación', group: 'def' },
  { key: 'stl', label: 'Robo', group: 'def' },
  { key: 'blk', label: 'Tapón', group: 'def' },
  { key: 'dreb', label: 'Rebote defensivo', group: 'def' },
  { key: 'pnr', label: 'Defensa de bloqueos', group: 'def' },
  { key: 'intim', label: 'Intimidación', group: 'def' },
  { key: 'str', label: 'Fuerza', group: 'fis' },
  { key: 'spd', label: 'Velocidad / atletismo', group: 'fis' },
  { key: 'agi', label: 'Agilidad', group: 'fis' },
  { key: 'jmp', label: 'Salto', group: 'fis' },
  { key: 'sta', label: 'Resistencia', group: 'fis' },
  { key: 'exp', label: 'Experiencia', group: 'men' },
  { key: 'iq', label: 'IQ / inteligencia de juego', group: 'men' },
  { key: 'lead', label: 'Liderazgo', group: 'men' },
  { key: 'cons', label: 'Consistencia', group: 'men' },
  { key: 'clutch', label: 'Sangre fría', group: 'men' },
  { key: 'disc', label: 'Disciplina', group: 'men' },
] as const;
export type AttrKey = (typeof ATTRS)[number]['key'];
export type Attrs = Record<AttrKey, number>;
export const ATTR_KEYS = ATTRS.map((a) => a.key) as AttrKey[];
export const GROUP_LABEL: Record<AttrGroup, string> = { off: 'Ofensivos', def: 'Defensivos', fis: 'Físicos', men: 'Mentales' };

/** Desviación típica de cada posición respecto al nivel general del jugador. */
export const PROFILE: Record<Pos, Partial<Record<AttrKey, number>>> = {
  PG: { drive: 7, fin: -4, sht2: 2, sht3: 5, ft: 6, hdl: 16, vis: 15, pas: 15, cre: 8, post: -22, offb: 0, oreb: -22, perd: 6, intd: -20, ant: 6, stl: 8, blk: -24, dreb: -18, pnr: 4, intim: -22, str: -14, spd: 10, agi: 12, jmp: -2, sta: 4, iq: 3 },
  SG: { drive: 6, fin: 0, sht2: 5, sht3: 9, ft: 6, hdl: 6, vis: 2, pas: 0, cre: 8, post: -16, offb: 7, oreb: -16, perd: 7, intd: -14, ant: 4, stl: 5, blk: -18, dreb: -14, pnr: 2, intim: -16, str: -8, spd: 8, agi: 8, jmp: 2 },
  SF: { drive: 3, fin: 2, sht2: 3, sht3: 3, ft: 1, hdl: -3, vis: -3, pas: -3, cre: 2, post: -6, offb: 6, oreb: -6, perd: 5, intd: -4, hlpd: 2, ant: 2, stl: 2, blk: -8, dreb: -4, pnr: 2, intim: -6, str: 0, spd: 4, agi: 3, jmp: 4 },
  PF: { drive: -5, fin: 5, sht2: 0, sht3: -6, ft: -5, hdl: -12, vis: -10, pas: -9, cre: -6, post: 8, offb: 2, oreb: 10, perd: -6, intd: 8, hlpd: 2, ant: -3, stl: -6, blk: 8, dreb: 10, pnr: 0, intim: 8, str: 8, spd: -4, agi: -6, jmp: 3 },
  C: { drive: -12, fin: 8, sht2: -4, sht3: -22, ft: -12, hdl: -20, vis: -12, pas: -10, cre: -12, post: 14, offb: 0, oreb: 18, perd: -14, intd: 16, hlpd: 3, ant: -6, stl: -10, blk: 18, dreb: 18, pnr: -2, intim: 16, str: 14, spd: -10, agi: -12, jmp: 0, sta: -3 },
};

/** Pesos de la media general por posición. La media no decide partidos: solo resume. */
const OVR_W: Record<Pos, Partial<Record<AttrKey, number>>> = {
  PG: { hdl: 3, vis: 3, pas: 3, cre: 2, drive: 2, sht3: 2, sht2: 1, ft: 1, fin: 1, perd: 2, stl: 1, ant: 1, pnr: 1, hlpd: 1, spd: 1, agi: 1, iq: 2, sta: 1 },
  SG: { sht3: 3, sht2: 2, cre: 2, drive: 2, fin: 1, ft: 1, offb: 2, hdl: 1, pas: 1, perd: 3, stl: 1, ant: 1, hlpd: 1, spd: 1, agi: 1, iq: 1, sta: 1 },
  SF: { sht3: 2, sht2: 2, drive: 2, fin: 2, cre: 1, offb: 2, perd: 2, intd: 1, hlpd: 2, dreb: 1, ant: 1, spd: 1, jmp: 1, str: 1, iq: 1, sta: 1 },
  PF: { fin: 2, post: 1, sht2: 1, sht3: 3, oreb: 2, dreb: 2, intd: 2, blk: 1, intim: 1, hlpd: 2, pnr: 1, perd: 2, str: 1, jmp: 1, agi: 2, spd: 1, iq: 1, sta: 1 },
  C: { fin: 3, post: 2, oreb: 2, dreb: 3, intd: 3, blk: 3, intim: 2, hlpd: 1, pnr: 1, str: 2, jmp: 1, iq: 1, sta: 1 },
};

export const ovrWeights = (pos: Pos) => OVR_W[pos];

/**
 * v0.35: escala mundial. Un 99 es el mejor del mundo en ese aspecto y hay pocas docenas de 90 o más (antes, unos 180
 * por atributo, 30 de ellos con 99, repartidos casi al azar). Hasta 74 la escala es la de siempre; desde ahí cada punto vale
 * más. `expand` lleva la nota a «puntos de siempre» (los que usan la media y el crecimiento) y `compress` hace lo contrario.
 */
const SCALE: readonly [number, number][] = [[1, 1], [74, 74], [80, 81.5], [85, 88], [90, 95], [95, 103], [99, 111]];
function lerp(x: number, from: 0 | 1): number {
  const to = from ? 0 : 1;
  if (x <= SCALE[1]![from]) return x;
  for (let i = 2; i < SCALE.length; i++) {
    const a = SCALE[i - 1]!;
    const b = SCALE[i]!;
    if (x <= b[from] || i === SCALE.length - 1) return a[to] + ((x - a[from]) * (b[to] - a[to])) / (b[from] - a[from]);
  }
  return x;
}
const EXPAND = Array.from({ length: 100 }, (_, i) => lerp(i, 0));
export const expand = (v: number): number => (Number.isInteger(v) && v >= 0 && v < 100 ? EXPAND[v]! : lerp(v, 0));
export const compress = (raw: number): number => lerp(raw, 1);
/** Suma `d` puntos de siempre a una nota: cuanto más arriba, más cuesta subir. Redondea al azar si se le da `rng`. */
export function addSkill(v: number, d: number, rng?: { next(): number }): number {
  const x = compress(expand(v) + d);
  const n = rng ? Math.floor(x + rng.next()) : Math.round(x);
  return Math.max(1, Math.min(99, n));
}

/**
 * v0.35: otras formas de ser bueno en un puesto. La media es la mejor entre la fórmula de siempre y estas menos ALT_COST:
 * así un pívot que reparte, un alero que sube el balón o un base anotador no salen peor por no ser «de manual».
 */
export type RoleKey = 'manual' | 'anotador' | 'director' | 'generador' | 'especialista' | 'interior' | 'abierto';
export const ROLE_LABEL: Record<RoleKey, string> = {
  manual: 'De manual', anotador: 'Anotador', director: 'Director de juego', generador: 'Generador alto', especialista: 'Tiro y defensa', interior: 'Juego interior', abierto: 'Interior abierto',
};
export const ALT_COST = 3;
const OVR_ALT: Record<Pos, Partial<Record<RoleKey, Partial<Record<AttrKey, number>>>>> = {
  PG: {
    anotador: { cre: 4, sht3: 3, drive: 3, sht2: 2, fin: 2, ft: 1, hdl: 2, pas: 1, vis: 1, spd: 1, agi: 1, perd: 1, offb: 1, iq: 1, sta: 1 },
    generador: { vis: 4, pas: 4, hdl: 2, cre: 2, drive: 1, fin: 2, post: 1, dreb: 2, sht2: 1, sht3: 1, hlpd: 1, str: 1, iq: 3, sta: 1 },
  },
  SG: {
    director: { hdl: 3, pas: 3, vis: 3, cre: 3, drive: 2, sht3: 2, sht2: 1, ft: 1, fin: 1, perd: 2, spd: 1, agi: 1, iq: 2, sta: 1 },
    especialista: { sht3: 5, offb: 3, ft: 1, perd: 5, ant: 2, hlpd: 2, pnr: 2, stl: 1, agi: 1, iq: 1, sta: 1 },
  },
  SF: {
    generador: { pas: 3, vis: 3, hdl: 3, cre: 2, drive: 2, fin: 2, sht3: 1, sht2: 1, dreb: 2, perd: 1, hlpd: 1, iq: 2, sta: 1 },
    especialista: { sht3: 5, offb: 3, perd: 5, ant: 2, hlpd: 2, pnr: 2, stl: 1, dreb: 1, agi: 1, iq: 1, sta: 1 },
  },
  PF: {
    generador: { pas: 3, vis: 3, hdl: 2, cre: 2, drive: 1, fin: 2, sht3: 1, dreb: 2, intd: 1, hlpd: 1, str: 1, iq: 2, sta: 1 },
    interior: { fin: 3, post: 3, oreb: 3, dreb: 3, intd: 3, blk: 2, intim: 2, str: 2, hlpd: 1, jmp: 1, iq: 1, sta: 1 },
  },
  C: {
    generador: { pas: 3, vis: 3, iq: 2, fin: 3, post: 2, sht2: 1, dreb: 3, oreb: 1, hdl: 1, intd: 1, str: 1, hlpd: 1, sta: 1 },
    abierto: { sht3: 4, sht2: 2, offb: 2, ft: 1, fin: 2, dreb: 3, intd: 2, blk: 2, hlpd: 2, agi: 1, pnr: 1, iq: 1, sta: 1 },
  },
};
type Formula = { role: RoleKey; keys: AttrKey[]; w: number[]; prof: number[]; sum: number };
const formula = (pos: Pos, role: RoleKey, w: Partial<Record<AttrKey, number>>, like: Pos = pos): Formula => {
  const keys = ATTR_KEYS.filter((k) => w[k]);
  return { role, keys, w: keys.map((k) => w[k]!), prof: keys.map((k) => PROFILE[like][k] ?? 0), sum: keys.reduce((a, k) => a + w[k]!, 0) };
};
// v0.37: el ala-pívot de «Juego interior» se mide con el perfil de un pívot (si no, casi todo pívot valía más de cuatro).
const FORMULAS = Object.fromEntries(POSITIONS.map((pos) => [pos, [formula(pos, 'manual', OVR_W[pos]), ...Object.entries(OVR_ALT[pos]).map(([r, w]) => formula(pos, r as RoleKey, w!, r === 'interior' ? 'C' : pos))]])) as Record<Pos, Formula[]>;
function scoreOf(a: Attrs, f: Formula): number {
  let s = 0;
  for (let i = 0; i < f.keys.length; i++) s += f.w[i]! * (expand(a[f.keys[i]!]) - f.prof[i]!);
  return s / f.sum;
}
export const HEIGHT_MEAN: Record<Pos, number> = { PG: 188, SG: 195, SF: 201, PF: 206, C: 211 };
/**
 * v0.37: lo que suma o resta la altura en un puesto (la misma regla para todos, sea o no su puesto). Por debajo de lo normal,
 * −0,35 por cm (y el doble desde 3 cm en los otros papeles de alero, ala-pívot y pívot: un base de 1,85 no es un alero de
 * defensa y triple). Por encima: de pívot suma siempre; de ala-pívot, hasta 3 cm y después resta; en los demás, hasta 6 cm y
 * desde 8 resta (los que organizan el juego, hasta 14 y desde 20: Magic Johnson, Dončić, Simmons).
 */
function heightTerm(pos: Pos, h: number, role: RoleKey): number {
  const dh = h - HEIGHT_MEAN[pos];
  if (dh <= 0) return dh * 0.35 - (role !== 'manual' && (pos === 'SF' || pos === 'PF' || pos === 'C') ? 0.35 * Math.max(0, -dh - 3) : 0);
  if (pos === 'C') return dh * 0.35;
  if (pos === 'PF') return dh <= 3 ? dh * 0.35 : 1.05 - 0.8 * (dh - 3);
  const maker = role === 'generador' || role === 'director';
  return Math.min(dh, maker ? 14 : 6) * 0.35 - (maker ? 0.5 * Math.max(0, dh - 20) : 0.6 * Math.max(0, dh - 8));
}
const manualAt = (a: Attrs, pos: Pos, h: number): number => scoreOf(a, FORMULAS[pos][0]!) + heightTerm(pos, h, 'manual');
/** Hasta cuántos puntos por debajo de su mejor puesto (de manual) cuentan del todo los otros papeles, y desde cuántos nada. */
const ROLE_FULL = 5;
const ROLE_NONE = 12;
function rate(a: Attrs, pos: Pos, h: number): { v: number; f: Formula } {
  const man = manualAt(a, pos, h);
  let alt = -Infinity;
  let f = FORMULAS[pos][0]!;
  for (let i = 1; i < FORMULAS[pos].length; i++) {
    const x = FORMULAS[pos][i]!;
    const v = scoreOf(a, x) - ALT_COST + heightTerm(pos, h, x.role);
    if (v > alt) { alt = v; if (v > man) f = x; }
  }
  if (alt <= man) return { v: man, f };
  // Los otros papeles solo cuentan donde de verdad puede jugar: un pívot que reparte no es por eso un base.
  let top = man;
  for (const q of POSITIONS) if (q !== pos) top = Math.max(top, manualAt(a, q, h));
  const k = Math.max(0, Math.min(1, (ROLE_NONE - (top - man)) / (ROLE_NONE - ROLE_FULL)));
  return k > 0 ? { v: man + (alt - man) * k, f } : { v: man, f: FORMULAS[pos][0]! };
}
/** La fórmula que mejor le va en un puesto (la que da su media) y lo que saca con ella. */
export function bestRole(a: Attrs, pos: Pos, heightCm: number = HEIGHT_MEAN[pos]): { role: RoleKey; score: number; weights: Partial<Record<AttrKey, number>> } {
  const { v, f } = rate(a, pos, heightCm);
  return { role: f.role, score: v, weights: Object.fromEntries(f.keys.map((k, i) => [k, f.w[i]!])) };
}

const clamp = (x: number, lo = 1, hi = 99) => Math.max(lo, Math.min(hi, Math.round(x)));
function gauss(rng: Rng): number {
  const u = 1 - rng.next();
  const v = rng.next();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

/** Posiciones vecinas: jugar en una contigua penaliza poco; lejos, mucho. */
export function positionFit(player: { pos1: Pos; pos2: Pos | null }, slot: Pos): number {
  if (player.pos1 === slot || player.pos2 === slot) return 0;
  const d = Math.abs(POSITIONS.indexOf(player.pos1) - POSITIONS.indexOf(slot));
  return d === 1 ? -3 : d === 2 ? -9 : -18;
}

/**
 * Media de la v0.17 y anteriores. Solo se usa para ajustar los atributos de los jugadores reales a su media de
 * referencia (así sus atributos, que son los que juegan, no cambian con la v0.18).
 */
const OVR_W_FIT: Record<Pos, Partial<Record<AttrKey, number>>> = {
  ...OVR_W,
  PF: { fin: 2, post: 2, sht2: 1, sht3: 1, oreb: 2, dreb: 3, intd: 3, blk: 1, intim: 1, hlpd: 2, pnr: 1, str: 2, jmp: 1, iq: 1, sta: 1 },
};
const FIT = Object.fromEntries(POSITIONS.map((pos) => [pos, formula(pos, 'manual', OVR_W_FIT[pos])])) as Record<Pos, Formula>;
export function overallFit(a: Attrs, pos: Pos, heightCm: number): number {
  return clamp(scoreOf(a, FIT[pos]) + (heightCm - HEIGHT_MEAN[pos]) * 0.35);
}

/** v0.35: la media con la fórmula de siempre de su puesto (sin los otros papeles). */
export const overallManual = (a: Attrs, pos: Pos, heightCm: number): number => clamp(manualAt(a, pos, heightCm));

/**
 * v0.37: la media en cada puesto es fija: sale solo de los atributos y la altura, y no cambia al ponerle otro puesto
 * principal o secundario. Es la de manual de ese puesto o, si puede jugar ahí, la de otro papel (generador alto, juego
 * interior…). En la 0.35 y la 0.36 los otros papeles solo contaban en su puesto principal: al cambiárselo, cambiaba todo.
 */
export function overall(a: Attrs, pos: Pos, heightCm: number): number {
  return clamp(rate(a, pos, heightCm).v);
}

/**
 * v0.11: preferencia del entrenador por los jugadores en su puesto. Solo cuenta al elegir quién juega (no cambia su
 * rendimiento): un pívot no ocupa el hueco de ala-pívot si hay ala-pívots disponibles, salvo que lo tenga de
 * puesto secundario o que los de su puesto estén muy cansados o tengan faltas.
 */
export function naturalPenalty(p: { pos1: Pos; pos2: Pos | null }, slot: Pos): number {
  if (p.pos1 === slot) return 0;
  if (p.pos2 === slot) return 1;
  const d = Math.abs(POSITIONS.indexOf(p.pos1) - POSITIONS.indexOf(slot));
  return d === 1 ? 12 : d === 2 ? 24 : 36;
}

/** La media de un jugador en un puesto (la misma que usan el motor, la rotación y las pantallas). */
export function overallAt(a: Attrs, p: { height_cm: number }, slot: Pos): number {
  return overall(a, slot, p.height_cm);
}

export interface NewPlayer {
  name: string;
  nationality: string;
  birthYear: number;
  heightCm: number;
  weightKg: number;
  wingspanCm: number;
  hand: 'R' | 'L';
  pos1: Pos;
  pos2: Pos | null;
  attrs: Attrs;
  ovr: number;
  potential: number;
  potentialEst: number;
}

/** Potencial real (oculto) según edad; el estimado lleva ruido de ojeador. */
export function makePotential(rng: Rng, ovr: number, age: number): { potential: number; potentialEst: number } {
  // v0.10: menos crecimiento (antes 10-26 puntos a los 19). Un 5 % de los jóvenes son joyas con +10.
  const gem = age <= 21 && rng.chance(0.05) ? 10 : 0;
  const growth = (age <= 19 ? 6 + rng.int(0, 12) : age <= 21 ? 3 + rng.int(0, 9) : age <= 23 ? 1 + rng.int(0, 5) : age <= 26 ? rng.int(0, 3) : 0) + gem;
  const potential = clamp(Math.max(ovr, ovr + growth));
  const potentialEst = clamp(potential + Math.round(gauss(rng) * (age <= 23 ? 5 : 2)));
  return { potential, potentialEst: Math.max(ovr, potentialEst) };
}

export function generatePlayer(rng: Rng, opts: { pos: Pos; quality: number; age: number; season: number; nationality: string; name: string }): NewPlayer {
  const { pos, quality, age } = opts;
  // v0.35: de vez en cuando sale un base o un escolta muy alto (como Magic Johnson o Luka Dončić): 10-18 cm más, mejor
  // rebote y más fuerza, y algo menos de velocidad y defensa del manejador.
  const jumbo = (pos === 'PG' && rng.chance(0.06)) || (pos === 'SG' && rng.chance(0.05)) ? (pos === 'PG' ? 10 : 8) + rng.int(0, 8) : 0;
  const heightCm = Math.round(HEIGHT_MEAN[pos] + gauss(rng) * 3.8 + jumbo);
  const prof = PROFILE[pos];
  const attrs = {} as Attrs;
  // Un "estilo" propio para que dos jugadores del mismo nivel no sean clones.
  const style = { sh: gauss(rng) * 6, ins: gauss(rng) * 6, cr: gauss(rng) * 6, df: gauss(rng) * 6 };
  for (const a of ATTRS) {
    let v = quality + (prof[a.key] ?? 0) + gauss(rng) * 7;
    if (['sht2', 'sht3', 'ft', 'offb'].includes(a.key)) v += style.sh;
    if (['fin', 'post', 'oreb', 'dreb', 'str'].includes(a.key)) v += style.ins;
    if (['cre', 'drive', 'hdl', 'vis', 'pas'].includes(a.key)) v += style.cr;
    if (a.group === 'def') v += style.df;
    if (a.key === 'exp') v = 20 + (age - 18) * 4.5 + gauss(rng) * 8;
    if (a.key === 'sta') v = 55 + gauss(rng) * 12 + (quality - 55) * 0.3;
    if (a.group === 'men' && a.key !== 'exp') v = 50 + (quality - 55) * 0.4 + gauss(rng) * 12;
    if (a.group === 'fis' && age >= 30) v -= (age - 29) * 1.5;
    if (jumbo && ['spd', 'agi', 'perd', 'pnr'].includes(a.key)) v -= jumbo * 0.45;
    if (jumbo && a.key === 'str') v += jumbo * 0.5;
    if (['blk', 'oreb', 'dreb', 'intim', 'intd'].includes(a.key)) v += (heightCm - HEIGHT_MEAN[pos]) * 0.8;
    attrs[a.key] = clamp(compress(v));
  }
  const i = POSITIONS.indexOf(pos);
  const pos2 = rng.chance(0.55) ? POSITIONS[Math.max(0, Math.min(4, i + (rng.chance(0.5) ? 1 : -1)))]! : null;
  const ovr = overall(attrs, pos, heightCm);
  return {
    name: opts.name,
    nationality: opts.nationality,
    birthYear: opts.season - age,
    heightCm,
    weightKg: Math.round(heightCm - 100 + (pos === 'C' || pos === 'PF' ? 12 : 0) + gauss(rng) * 5 + attrs.str * 0.08),
    wingspanCm: Math.round(heightCm * (1.03 + gauss(rng) * 0.025)),
    hand: rng.chance(0.12) ? 'L' : 'R',
    pos1: pos,
    pos2: pos2 === pos ? null : pos2,
    attrs,
    ovr,
    ...makePotential(rng, ovr, age),
  };
}

/** Evolución anual provisional (la fase 10 la sustituirá por entrenamiento, minutos e instalaciones). */
/**
 * v0.20: evolución anual más realista (curvas de edad de la NBA: pico medio hacia los 26-27 años, mejora más rápida a
 * los 19-20 y otro salto a los 23-25; caída más rápida a los 29-31 y de nuevo a los 36-38; más minutos, más mejora).
 * Cada grupo de atributos madura y envejece a su ritmo: lo atlético llega antes y es lo primero que se va; el tiro y la
 * lectura de juego siguen mejorando más tarde y aguantan mucho más.
 *   mejora = margen hasta el potencial × ritmo(edad) × forma del año × minutos × profesionalidad
 *   forma del año = 1 + 0,45·N(0,1) (entre 0 y 2,2), y un 4 % de «saltos» (+1) hasta los 24 años
 *   minutos (hasta 25 años) = 0,7 + 0,6 · min(1, minutos por partido / 26)
 */
type AgeGroup = 'atl' | 'fue' | 'hab' | 'tir' | 'cer' | 'def';
const AGE_GROUP: Record<AttrKey, AgeGroup> = {
  spd: 'atl', agi: 'atl', jmp: 'atl', str: 'fue', sta: 'fue',
  drive: 'hab', fin: 'hab', hdl: 'hab', cre: 'hab', post: 'hab', oreb: 'hab',
  sht2: 'tir', sht3: 'tir', ft: 'tir', offb: 'tir',
  vis: 'cer', pas: 'cer', iq: 'cer', lead: 'cer', cons: 'cer', hlpd: 'cer', ant: 'cer', exp: 'cer', clutch: 'cer', disc: 'cer',
  perd: 'def', intd: 'def', stl: 'def', blk: 'def', dreb: 'def', pnr: 'def', intim: 'def',
};
/** Hasta qué edad mejora cada grupo y desde qué edad baja (y cuánto por año de más, con tope). */
export const AGE_CURVE: Record<AgeGroup, { peak: number; from: number; rate: number; cap: number }> = {
  // v0.35: la edad pesa algo más desde los 30 (sin la bajada general de la 0.34, los de 33 o más se acumulaban arriba).
  atl: { peak: 24, from: 28, rate: 0.85, cap: 6 },
  fue: { peak: 27, from: 31, rate: 0.6, cap: 4 },
  hab: { peak: 27, from: 29, rate: 0.55, cap: 5 },
  def: { peak: 27, from: 29, rate: 0.6, cap: 5 },
  tir: { peak: 29, from: 32, rate: 0.5, cap: 3.5 },
  cer: { peak: 31, from: 34, rate: 0.35, cap: 2.5 },
};
export const growthRate = (age: number) => (age <= 18 ? 0.3 : age <= 20 ? 0.34 : age <= 22 ? 0.26 : age <= 25 ? 0.3 : age <= 26 ? 0.17 : age <= 27 ? 0.1 : 0);

export function developAttrs(rng: Rng, a: Attrs, age: number, ovr: number, potential: number, longevity = 0, opts: { mpg?: number | null; work?: number; bloom?: boolean } = {}): Attrs {
  const room = Math.max(0, potential - ovr);
  // v0.19: los longevos notan la edad más tarde (edad para el declive = edad − longevidad, sin bajar de 29).
  const ageD = age > 29 ? Math.max(29, age - Math.max(0, longevity)) : age;
  let form = Math.max(0, Math.min(2.2, 1 + 0.45 * gauss(rng)));
  if (age <= 24 && rng.chance(0.04)) form += 1;
  const mins = age > 25 ? 1 : opts.mpg === undefined || opts.mpg === null ? 0.85 : 0.7 + 0.6 * Math.min(1, opts.mpg / 26);
  // v0.20: en una explosión tardía mejora el 60 % de su margen nuevo (con una forma del año de al menos 0,8).
  const grow = opts.bloom ? room * 0.6 * Math.max(0.8, form) : room * growthRate(age) * form * mins * (opts.work ?? 1);
  // Reparto de la mejora: los grupos que aún no han llegado a su pico se llevan más (lo atlético, de joven).
  const w = {} as Record<AttrKey, number>;
  let sw = 0;
  for (const d of ATTRS) {
    const g = AGE_CURVE[AGE_GROUP[d.key]];
    const v = age <= g.peak ? (AGE_GROUP[d.key] === 'atl' && age <= 21 ? 1.3 : 1) : 0.25;
    w[d.key] = v;
    sw += v;
  }
  const norm = ATTRS.length / sw;
  // Los que fueron muy buenos envejecen algo más despacio (estudio de Vaci y otros, 2019).
  const slow = ovr >= 72 ? 0.85 : 1;
  const out = {} as Attrs;
  for (const d of ATTRS) {
    const g = AGE_CURVE[AGE_GROUP[d.key]];
    let delta = grow * w[d.key] * norm + gauss(rng) * 1.2;
    if (ageD >= g.from) delta -= Math.min(g.cap, g.rate * (ageD - g.from + 1)) * slow;
    if (d.key === 'exp') delta = 4 + rng.int(0, 3);
    if (d.key === 'iq' && age <= 30) delta = Math.max(delta, 1);
    // v0.35: arriba cada punto cuesta más (y también se pierde más despacio): ver SCALE.
    out[d.key] = ['exp'].includes(d.key) ? clamp(a[d.key] + delta) : addSkill(a[d.key], delta, rng);
  }
  return out;
}

/**
 * El potencial es un techo (v0.10): el entrenamiento, los planes individuales y los minutos ayudan a llegar antes,
 * pero no a pasarlo. Si la media nueva supera max(media anterior, potencial) + margen, se recortan las subidas
 * de todos los atributos en la misma proporción. Las bajadas no se tocan.
 */
export function capToPotential(prev: Attrs, next: Attrs, pos: Pos, height: number, ovr: number, potential: number, margin = 1): Attrs {
  // v0.35: el margen es sobre el potencial, no sobre la media de hoy: antes cada semana se podía pasar un punto más y el
  // potencial no era ningún techo (por ahí subía casi todo el mundo).
  const ceiling = Math.max(ovr, potential + margin);
  if (overall(next, pos, height) <= ceiling) return next;
  const at = (f: number) => {
    const out = { ...next };
    for (const a of ATTRS) {
      const d = next[a.key] - prev[a.key];
      if (d > 0 && a.key !== 'exp') out[a.key] = clamp(prev[a.key] + Math.floor(d * f));
    }
    return out;
  };
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 10; i++) {
    const mid = (lo + hi) / 2;
    if (overall(at(mid), pos, height) <= ceiling) lo = mid;
    else hi = mid;
  }
  return at(lo);
}

/**
 * v0.27: mueve la media 1 punto arriba o abajo tocando los atributos que más pesan en su puesto (de uno en uno, por
 * orden de peso, hasta que la media cambia). Para las medias dinámicas por rendimiento.
 */
export function nudgeOverall(a: Attrs, pos: Pos, height: number, dir: 1 | -1, first: readonly AttrKey[] = []): Attrs {
  const start = overall(a, pos, height);
  // v0.35: primero lo que de verdad ha hecho mejor o peor (`first`); si no basta, lo que más pesa en su puesto.
  const w = Object.entries(bestRole(a, pos, height).weights).sort((x, y) => (y[1] ?? 0) - (x[1] ?? 0)).map(([k]) => k as AttrKey);
  const keys = first.length ? [...first, ...first, ...first, ...w.filter((k) => !first.includes(k))] : w;
  const out = { ...a };
  for (let step = 0; step < 40; step++) {
    const k = keys[step % keys.length]!;
    out[k] = clamp(out[k] + dir);
    if (overall(out, pos, height) !== start) break;
  }
  return out;
}
