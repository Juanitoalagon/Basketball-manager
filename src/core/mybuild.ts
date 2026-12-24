/**
 * v0.34 «Mi jugador»: cómo se construye. Cálculo puro (sin azar ni base de datos), para que la pantalla de creación
 * enseñe exactamente lo que se va a crear.
 *
 * Base = lo normal de su puesto. El estilo sube 9 los atributos que lo definen (y 1-2 los de al lado); los puntos que
 * reparte el jugador suben o bajan bloques enteros. Al final todo se mueve por igual hasta la media de salida: el
 * reparto decide cómo juega, no lo bueno que es.
 */
import { ATTR_KEYS, type AttrKey, type Attrs, PROFILE, type Pos, compress, overall } from './attributes';
import type { BlockKey } from './profile';

export type BuildKey = 'anotador' | 'tirador' | 'director' | 'penetrador' | 'tresd' | 'defensor' | 'completo' | 'generador' | 'protector' | 'abierto' | 'poste' | 'reboteador';
export const BUILDS: { key: BuildKey; label: string; hint: string; pos: Pos[]; keys: AttrKey[] }[] = [
  { key: 'anotador', label: 'Anotador', hint: 'Se fabrica el tiro y anota de todas las formas', pos: ['PG', 'SG', 'SF', 'PF'], keys: ['cre', 'sht2', 'sht3', 'drive'] },
  { key: 'tirador', label: 'Tirador', hint: 'Triple, libres y moverse sin balón', pos: ['PG', 'SG', 'SF', 'PF'], keys: ['sht3', 'offb', 'ft', 'sht2'] },
  { key: 'director', label: 'Director', hint: 'Pase, visión y manejo: el equipo juega por él', pos: ['PG', 'SG'], keys: ['pas', 'vis', 'hdl', 'iq'] },
  { key: 'penetrador', label: 'Penetrador', hint: 'Ataca el aro con velocidad y salto', pos: ['PG', 'SG', 'SF'], keys: ['drive', 'fin', 'spd', 'agi', 'jmp'] },
  { key: 'tresd', label: '3&D', hint: 'Mete triples y defiende al mejor de fuera', pos: ['SG', 'SF', 'PF'], keys: ['sht3', 'perd', 'ant', 'pnr'] },
  { key: 'defensor', label: 'Perro de presa', hint: 'Presión, robos y bloqueos: cambia partidos sin balón', pos: ['PG', 'SG', 'SF'], keys: ['perd', 'stl', 'ant', 'pnr', 'agi'] },
  { key: 'completo', label: 'Todoterreno', hint: 'Un poco de todo en los dos lados', pos: ['PG', 'SG', 'SF', 'PF', 'C'], keys: ['iq', 'hlpd', 'fin', 'dreb', 'cons'] },
  { key: 'generador', label: 'Alero generador', hint: 'Alto que sube el balón y reparte', pos: ['PG', 'SG', 'SF', 'PF', 'C'], keys: ['pas', 'vis', 'hdl', 'drive'] },
  { key: 'protector', label: 'Protector del aro', hint: 'Tapones, intimidación y defensa interior', pos: ['PF', 'C'], keys: ['blk', 'intim', 'intd', 'jmp'] },
  { key: 'abierto', label: 'Interior abierto', hint: 'Grande que abre el campo con su tiro', pos: ['PF', 'C'], keys: ['sht3', 'sht2', 'offb', 'ft'] },
  { key: 'poste', label: 'Poste bajo', hint: 'De espaldas al aro, fuerza y manos', pos: ['PF', 'C'], keys: ['post', 'fin', 'str', 'sht2'] },
  { key: 'reboteador', label: 'Reboteador', hint: 'Dueño de los dos aros', pos: ['PF', 'C'], keys: ['oreb', 'dreb', 'str', 'jmp'] },
];
export const HEIGHTS: Record<Pos, [number, number, number]> = { PG: [178, 211, 188], SG: [183, 213, 195], SF: [193, 211, 201], PF: [198, 216, 206], C: [203, 224, 211] };
/** Puntos para repartir entre los seis bloques (quitar de uno da puntos para otro). */
export const BUILD_POINTS = 12;
export const BLOCK_ATTRS: Record<BlockKey, AttrKey[]> = {
  tiro: ['sht3', 'sht2', 'ft', 'offb'],
  crea: ['hdl', 'pas', 'vis', 'drive', 'cre'],
  dentro: ['fin', 'post', 'oreb', 'dreb'],
  def: ['perd', 'pnr', 'hlpd', 'stl', 'ant', 'intd', 'blk', 'intim'],
  fis: ['str', 'spd', 'agi', 'jmp', 'sta'],
  men: ['iq', 'exp', 'cons', 'clutch', 'disc', 'lead'],
};
export const BLOCK_KEYS = Object.keys(BLOCK_ATTRS) as BlockKey[];

export type TalentKey = 'trabajador' | 'promesa' | 'gran' | 'genio';
/** Media a los 16 y a los 17, y potencial (de verdad; el que se enseña lleva un pequeño error de ojeador). */
export const TALENTS: Record<TalentKey, { label: string; hint: string; ovr: [number, number]; pot: number }> = {
  trabajador: { label: 'Nadie cuenta con él', hint: 'Potencial de Primera FEB o ACB. Todo cuesta más', ovr: [42, 46], pot: 74 },
  promesa: { label: 'Promesa', hint: 'Potencial de Euroliga', ovr: [47, 51], pot: 81 },
  gran: { label: 'Gran promesa', hint: 'Potencial de titular en la NBA', ovr: [51, 55], pot: 88 },
  genio: { label: 'Talento generacional', hint: 'Potencial de estrella mundial', ovr: [55, 59], pot: 95 },
};

export interface BuildSpec { pos: Pos; height: number; wingspan: number; build: BuildKey; points: Partial<Record<BlockKey, number>>; target: number }
const clampA = (x: number) => Math.max(8, Math.min(96, x));

export function buildAttrs(b: BuildSpec): Attrs {
  const mean = HEIGHTS[b.pos][2];
  const def = BUILDS.find((x) => x.key === b.build) ?? BUILDS[0]!;
  const raw = {} as Record<AttrKey, number>;
  for (const k of ATTR_KEYS) {
    let v = b.target + (PROFILE[b.pos][k] ?? 0) * 0.85;
    if (def.keys.includes(k)) v += 9;
    for (const bl of BLOCK_KEYS) if (BLOCK_ATTRS[bl].includes(k)) v += 2 * (b.points[bl] ?? 0);
    if (['blk', 'oreb', 'dreb', 'intim', 'intd'].includes(k)) v += (b.height - mean) * 0.8;
    if (['spd', 'agi', 'hdl'].includes(k)) v -= (b.height - mean) * 0.5;
    raw[k] = v;
  }
  // Un chaval de 16-17: sin experiencia, con la cabeza por hacer y piernas.
  raw.exp = 12 + 2 * (b.points.men ?? 0);
  raw.sta += 6;
  for (const k of ['lead', 'cons', 'clutch', 'disc'] as AttrKey[]) raw[k] = 42 + (def.keys.includes(k) ? 9 : 0) + 2 * (b.points.men ?? 0);
  // Se mueve todo por igual hasta la media de salida.
  let lo = -40;
  let hi = 40;
  const at = (d: number) => Object.fromEntries(ATTR_KEYS.map((k) => [k, Math.round(clampA(compress(raw[k] + (k === 'exp' ? 0 : d))))])) as Attrs;
  for (let i = 0; i < 24; i++) { const m = (lo + hi) / 2; if (overall(at(m), b.pos, b.height) < b.target) lo = m; else hi = m; }
  return at(hi);
}

/** Lo que cuesta subir 1 punto un atributo (la mitad si es del bloque que estás entrenando). */
export function upgradeCost(v: number, focused: boolean): number {
  const c = v < 60 ? 1 : v < 70 ? 1.5 : v < 80 ? 2 : v < 88 ? 3 : v < 94 ? 4 : 6;
  return focused ? c / 2 : c;
}
