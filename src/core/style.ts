/**
 * Encaje con el estilo de juego (v0.15.1).
 *
 * Cada jugador tiene una nota (0-99) en ocho estilos, a partir de sus atributos. Tu club tiene un estilo según tu
 * táctica (ritmo, sistema de ataque, defensa y presión, espaciado y plan de tiro): cada estilo pesa más o menos, y el
 * encaje de un jugador con tu estilo es la media de sus notas con esos pesos.
 */
import { type Attrs } from './attributes';
import { type Tactics } from './engine';
import { actionFit } from './actions';

export const STYLE_KEYS = ['correr', 'triples', 'presion', 'pnr', 'interior', 'movimiento', 'defensa', 'creacion'] as const;
export type StyleKey = (typeof STYLE_KEYS)[number];
export const STYLES: Record<StyleKey, { label: string; hint: string }> = {
  correr: { label: 'Correr a toda pista', hint: 'velocidad, agilidad, resistencia, finalización y manejo' },
  triples: { label: 'Triples y espaciado', hint: 'tiro de tres, movimiento sin balón e inteligencia' },
  presion: { label: 'Presionar a toda pista', hint: 'velocidad, agilidad, robos, defensa exterior, resistencia y anticipación' },
  pnr: { label: 'Pick and roll', hint: 'manejar el bloqueo directo o continuar y abrirse tras él' },
  interior: { label: 'Juego interior', hint: 'poste, fuerza, finalización, rebote ofensivo y altura' },
  movimiento: { label: 'Mover el balón', hint: 'pase, inteligencia, movimiento sin balón y visión' },
  defensa: { label: 'Defensa', hint: 'defensa exterior, ayudas, defensa interior, anticipación y disciplina' },
  creacion: { label: 'Uno contra uno', hint: 'crearse su tiro: aislamiento y tiro tras bote' },
};

const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
const tall = (h: number) => clamp(50 + (h - 200) * 2.5, 15, 95);

/** Nota del jugador en cada estilo (0-99). */
export function styleScores(a: Attrs, h: number): Record<StyleKey, number> {
  const f = actionFit(a, h);
  const s: Record<StyleKey, number> = {
    correr: 0.35 * a.spd + 0.2 * a.agi + 0.2 * a.sta + 0.15 * a.fin + 0.1 * a.hdl,
    triples: 0.65 * a.sht3 + 0.2 * a.offb + 0.15 * a.iq,
    presion: 0.25 * a.spd + 0.2 * a.agi + 0.2 * a.stl + 0.15 * a.perd + 0.1 * a.sta + 0.1 * a.ant,
    pnr: Math.max(f.pnr, f.continuacion, f.pop),
    interior: 0.35 * a.post + 0.2 * a.str + 0.2 * a.fin + 0.15 * a.oreb + 0.1 * tall(h),
    movimiento: 0.3 * a.pas + 0.25 * a.iq + 0.25 * a.offb + 0.2 * a.vis,
    defensa: 0.3 * a.perd + 0.25 * a.hlpd + 0.2 * a.intd + 0.15 * a.ant + 0.1 * a.disc,
    creacion: Math.max(f.iso, f.bote),
  };
  for (const k of STYLE_KEYS) s[k] = Math.round(clamp(s[k], 1, 99));
  return s;
}

/** Peso de cada estilo para tu club, según tu táctica (0,5 de base para todos). */
export function clubStyleWeights(t: Tactics | undefined): Record<StyleKey, number> {
  const w = Object.fromEntries(STYLE_KEYS.map((k) => [k, 0.5])) as Record<StyleKey, number>;
  if (!t) return w;
  if (t.pace === 'rapido') w.correr += 3;
  if (t.pace === 'lento') { w.interior += 1; w.movimiento += 1; }
  const off: Partial<Record<string, Partial<Record<StyleKey, number>>>> = {
    pickroll: { pnr: 3 }, pickpop: { pnr: 2, triples: 2 }, motion: { movimiento: 3 }, pacespace: { triples: 3, correr: 1 },
    poste: { interior: 3 }, aislamientos: { creacion: 3 }, transicion: { correr: 3 }, equilibrado: {},
  };
  for (const [k, v] of Object.entries(off[t.offense ?? 'equilibrado'] ?? {})) w[k as StyleKey] += v!;
  const d = t.defense;
  if (d?.pressure === 'mas') w.presion += 3;
  if (d?.system === 'switch') w.defensa += 2;
  else if (d?.system && d.system !== 'individual') w.defensa += 1;
  if (t.spacing === 'esquinas' || t.spacing === 'cinco' || t.spacing === 'cuatro') w.triples += 1.5;
  if (t.spacing === 'grandes') w.interior += 1.5;
  if (t.spacing === 'dos') w.pnr += 2;
  if (t.shot?.three === 'mas') w.triples += 1.5;
  if (t.shot?.rim === 'mas' || t.shot?.paint === 'mas') w.interior += 1;
  return w;
}

/** Los estilos que más pesan en tu club (para explicarlo). */
export function clubStyleTop(w: Record<StyleKey, number>): StyleKey[] {
  return STYLE_KEYS.filter((k) => w[k] >= 1.5).sort((a, b) => w[b] - w[a]).slice(0, 3);
}

/** Encaje con tu estilo (0-99) y en qué destaca o flojea respecto a lo que pide tu estilo. */
export function styleFit(s: Record<StyleKey, number>, w: Record<StyleKey, number>) {
  const W = STYLE_KEYS.reduce((a, k) => a + w[k], 0);
  const fit = Math.round(STYLE_KEYS.reduce((a, k) => a + w[k] * s[k], 0) / W);
  const mean = STYLE_KEYS.reduce((a, k) => a + s[k], 0) / STYLE_KEYS.length;
  const top = clubStyleTop(w);
  return {
    fit,
    /** Estilos que pide tu club y en los que está por encima de su propia media. */
    good: top.filter((k) => s[k] >= mean + 3),
    /** Estilos que pide tu club y en los que está por debajo. */
    weak: top.filter((k) => s[k] <= mean - 3),
    /** Sus dos estilos más marcados (respecto a su media), pida o no tu club. */
    own: [...STYLE_KEYS].sort((a, b) => s[b] - s[a]).slice(0, 2),
  };
}
