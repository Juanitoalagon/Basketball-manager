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

/** v0.18: los pívots tenían de media 2 puntos menos en su puesto que el resto en el suyo (y más de ala-pívot). */
const POS_OFFSET: Partial<Record<Pos, number>> = {};
const HEIGHT_MEAN: Record<Pos, number> = { PG: 188, SG: 195, SF: 201, PF: 206, C: 211 };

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
export function overallFit(a: Attrs, pos: Pos, heightCm: number): number {
  const w = OVR_W_FIT[pos];
  const prof = PROFILE[pos];
  let s = 0;
  let sw = 0;
  for (const k of ATTR_KEYS) {
    const wk = w[k] ?? 0;
    if (!wk) continue;
    const pr = prof[k] ?? 0;
    const f = pr > 0 && a[k] > 88 ? 1 - (0.9 * (a[k] - 88)) / 11 : 1;
    s += wk * (a[k] - pr * f);
    sw += wk;
  }
  return clamp(s / sw + (heightCm - HEIGHT_MEAN[pos]) * 0.35);
}

/**
 * v0.18: la media en cada puesto sale solo de los atributos (no de los puestos que le pongas). Ala-pívot pide más
 * tiro exterior, defensa exterior y movilidad; ser mucho más alto que lo normal del puesto no suma (salvo de pívot);
 * pívot +2 para que los pívots no salgan mejores de ala-pívot que en su puesto.
 */
export function overall(a: Attrs, pos: Pos, heightCm: number, natural = true): number {
  const w = OVR_W[pos];
  const prof = PROFILE[pos];
  let s = 0;
  let sw = 0;
  for (const k of ATTR_KEYS) {
    const wk = w[k] ?? 0;
    if (!wk) continue;
    // v0.11: lo que se espera de cada puesto se descuenta entero hasta 88; por encima, cada vez menos (a 99, un 10 %).
    // Antes un pívot con todo a 99 no pasaba de 87 de media y las estrellas interiores quedaban por debajo de los bases.
    const pr = prof[k] ?? 0;
    const f = pr > 0 && a[k] > 88 ? 1 - (0.9 * (a[k] - 88)) / 11 : 1;
    s += wk * (a[k] - pr * f);
    sw += wk;
  }
  // v0.19: en un puesto que no es el suyo (salvo de pívot), ser más alto que lo normal ayuda hasta 4 cm (+1,4); de 4 a
  // 7 cm, igual; desde 7 cm resta 0,5 por cm (un alero de 2,02 no es un base, ni un pívot de 2,20 un alero). En su
  // puesto, como antes. De ala-pívot, desde 3 cm resta 0,8 por cm.
  const dh = heightCm - HEIGHT_MEAN[pos];
  const heightBonus = pos === 'C' || dh <= 0 ? dh * 0.35 : pos === 'PF' ? (dh <= 3 ? dh * 0.35 : 1.05 - 0.8 * (dh - 3)) : natural ? dh * 0.35 : Math.min(dh, 4) * 0.35 - (dh > 7 ? 0.5 * (dh - 7) : 0);
  return clamp(s / sw + heightBonus + (POS_OFFSET[pos] ?? 0));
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

/** v0.18: la media en un puesto es la de sus atributos en ese puesto (ponerle un puesto secundario no la cambia). */
/** v0.19: la que usan el motor y la rotación para elegir (como en 0.18: la altura suma igual en cualquier puesto). */
export function overallSel(a: Attrs, p: { height_cm: number }, slot: Pos): number {
  return overall(a, slot, p.height_cm, true);
}
export function overallAt(a: Attrs, p: { pos1: Pos; pos2: Pos | null; height_cm: number }, slot: Pos): number {
  return overall(a, slot, p.height_cm, slot === p.pos1);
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
  const heightCm = Math.round(HEIGHT_MEAN[pos] + gauss(rng) * 3.8);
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
    if (['blk', 'oreb', 'dreb', 'intim', 'intd'].includes(a.key)) v += (heightCm - HEIGHT_MEAN[pos]) * 0.8;
    attrs[a.key] = clamp(v);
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
  atl: { peak: 24, from: 28, rate: 0.7, cap: 4.5 },
  fue: { peak: 27, from: 31, rate: 0.5, cap: 3 },
  hab: { peak: 27, from: 30, rate: 0.4, cap: 3 },
  def: { peak: 27, from: 30, rate: 0.5, cap: 3.5 },
  tir: { peak: 29, from: 33, rate: 0.3, cap: 2 },
  cer: { peak: 31, from: 34, rate: 0.3, cap: 2 },
};
export const growthRate = (age: number) => (age <= 18 ? 0.3 : age <= 20 ? 0.34 : age <= 22 ? 0.26 : age <= 25 ? 0.3 : age <= 26 ? 0.25 : age <= 27 ? 0.2 : 0);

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
    out[d.key] = clamp(a[d.key] + delta);
  }
  return out;
}

/**
 * El potencial es un techo (v0.10): el entrenamiento, los planes individuales y los minutos ayudan a llegar antes,
 * pero no a pasarlo. Si la media nueva supera max(media anterior, potencial) + margen, se recortan las subidas
 * de todos los atributos en la misma proporción. Las bajadas no se tocan.
 */
export function capToPotential(prev: Attrs, next: Attrs, pos: Pos, height: number, ovr: number, potential: number, margin = 1): Attrs {
  const ceiling = Math.max(ovr, potential) + margin;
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
export function nudgeOverall(a: Attrs, pos: Pos, height: number, dir: 1 | -1): Attrs {
  const start = overall(a, pos, height);
  const keys = Object.entries(OVR_W[pos]).sort((x, y) => (y[1] ?? 0) - (x[1] ?? 0)).map(([k]) => k as AttrKey);
  const out = { ...a };
  for (let step = 0; step < 40; step++) {
    const k = keys[step % keys.length]!;
    out[k] = clamp(out[k] + dir);
    if (overall(out, pos, height) !== start) break;
  }
  return out;
}
