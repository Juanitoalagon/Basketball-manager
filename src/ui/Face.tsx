/**
 * Caras generadas para los jugadores inventados. Siempre la misma cara para el mismo jugador
 * (la semilla es su id); no se guarda nada en la partida. Tres estilos, a elegir en Datos › Ajustes:
 *  - «avataaars» (por defecto): diseño de Pablo Stanley, libre para uso personal y comercial (DiceBear, MIT).
 *  - «personas»: diseño de Draftbit, licencia CC BY 4.0 (DiceBear, MIT).
 *  - «facesjs»: el estilo de las versiones anteriores (Apache-2.0).
 * La nacionalidad orienta el tono de piel, la edad pone canas y entradas, y la camiseta lleva los colores del club.
 * Las librerías se cargan aparte, solo cuando hay que pintar la primera cara.
 */
import { useEffect, useRef } from 'react';
import type { FaceConfig, Race } from 'facesjs';
import { Rng } from '../core/rng';
import { portraitSkin, portraitSvg, type Tone } from './portrait';

export type FaceStyle = 'retrato' | 'avataaars' | 'personas' | 'facesjs' | 'dorsal';
export const FACE_STYLES: [FaceStyle, string, string][] = [
  ['retrato', 'Retrato', 'Dibujo con proporciones reales, propio del juego (por defecto)'],
  ['dorsal', 'Sin cara', 'Solo la camiseta del club, sin dibujar caras'],
  ['avataaars', 'Ilustración', 'Avataaars de Pablo Stanley (libre uso)'],
  ['personas', 'Plano moderno', 'Personas de Draftbit (CC BY 4.0)'],
  ['facesjs', 'Clásico', 'facesjs, el de versiones anteriores (Apache-2.0)'],
];
let style: FaceStyle = (() => {
  try {
    // v0.24: el estilo nuevo pasa a ser el de todos (el que tenía guardado el estilo anterior por defecto, también).
    const v = localStorage.getItem('faceStyle2') as FaceStyle | null;
    return v ?? 'retrato';
  } catch {
    return 'retrato';
  }
})();
const listeners = new Set<() => void>();
export function getFaceStyle() {
  return style;
}
export function setFaceStyle(s: FaceStyle) {
  style = s;
  try {
    localStorage.setItem('faceStyle2', s);
  } catch {
    /* sin almacenamiento: vale para esta sesión */
  }
  svgCache.clear();
  for (const l of listeners) l();
}

const svgCache = new Map<string, string>();

/* ───────────── Tono de piel por procedencia ───────────── */

const RACE_MIX: Record<string, [Race, number][]> = {
  ES: [['white', 0.84], ['brown', 0.08], ['black', 0.08]],
  US: [['black', 0.68], ['white', 0.24], ['brown', 0.08]],
  CA: [['white', 0.5], ['black', 0.4], ['brown', 0.1]],
  FR: [['white', 0.5], ['black', 0.45], ['brown', 0.05]],
  SN: [['black', 1]],
  NG: [['black', 1]],
  BR: [['brown', 0.5], ['white', 0.3], ['black', 0.2]],
  AR: [['white', 0.75], ['brown', 0.25]],
  TR: [['white', 0.55], ['brown', 0.45]],
  IL: [['white', 0.65], ['brown', 0.35]],
  GR: [['white', 0.85], ['brown', 0.15]],
  PT: [['white', 0.75], ['black', 0.15], ['brown', 0.1]],
  LV: [['white', 0.95], ['black', 0.05]], PL: [['white', 0.95], ['black', 0.05]], CZ: [['white', 0.95], ['black', 0.05]], FI: [['white', 0.9], ['black', 0.1]],
  UA: [['white', 0.95], ['black', 0.05]], GE: [['white', 0.9], ['brown', 0.1]], BA: [['white', 0.95], ['brown', 0.05]],
  CM: [['black', 1]], DO: [['brown', 0.5], ['black', 0.5]], MX: [['brown', 0.8], ['white', 0.2]], MA: [['brown', 0.8], ['white', 0.2]], AU: [['white', 0.75], ['black', 0.15], ['brown', 0.1]],
  EXT: [['black', 0.55], ['white', 0.35], ['brown', 0.1]],
  UE: [['white', 0.75], ['black', 0.2], ['brown', 0.05]],
};
const DEFAULT_MIX: [Race, number][] = [['white', 0.9], ['black', 0.07], ['brown', 0.03]];
function pickRace(rng: Rng, nationality: string): Race {
  const mix = RACE_MIX[nationality.split("+")[0]!] ?? DEFAULT_MIX;
  let r = rng.next();
  for (const [race, p] of mix) if ((r -= p) <= 0) return race;
  return mix[0]![0];
}
const SKIN: Record<Race, string[]> = {
  white: ['ffdbb4', 'edb98a', 'f8d25c'.replace('f8d25c', 'f1c27d')],
  brown: ['d08b5b', 'c68642', 'ae5d29'],
  black: ['8d5524', '614335', '4a312c'],
  asian: ['f1c27d', 'e0ac69'],
};
const HAIR_DARK = ['2c1b18', '4a312c', '724133', '3b2219'];
const HAIR_LIGHT = ['a55728', 'b58143', 'd6b370'];
const GREY = ['a7a7a7', 'c4c4c4', 'e8e1e1'];
const strip = (c: string) => c.replace('#', '');

/* ───────────── DiceBear ───────────── */

type DB = typeof import('@dicebear/core');
let dbLib: Promise<[DB, typeof import('@dicebear/avataaars'), typeof import('@dicebear/personas')]> | null = null;
const loadDice = () => (dbLib ??= Promise.all([import('@dicebear/core'), import('@dicebear/avataaars'), import('@dicebear/personas')]));

function diceSvg(L: Awaited<ReturnType<typeof loadDice>>, which: 'avataaars' | 'personas', id: number, nationality: string, age: number, colors: [string, string, string]): string {
  const [core, ava, per] = L;
  const rng = new Rng(id * 7919 + 17);
  const race = pickRace(rng, nationality);
  const skin = rng.pick(SKIN[race]);
  const grey = age >= 31 && rng.chance(Math.min(0.85, (age - 30) * 0.16));
  const hair = grey ? GREY[Math.min(2, Math.floor((age - 31) / 3))]! : race === 'white' && rng.chance(0.2) ? rng.pick(HAIR_LIGHT) : rng.pick(HAIR_DARK);
  const bald = age >= 30 && rng.chance(Math.min(0.45, (age - 29) * 0.07));
  const beard = age > 21 ? rng.chance(0.55) : rng.chance(0.15);
  const shirt = strip(colors[0].toLowerCase() === '#ffffff' ? colors[1] : colors[0]);
  if (which === 'avataaars') {
    const shortHair = race === 'black'
      ? ['shortFlat', 'shortCurly', 'theCaesar', 'fro', 'dreads01', 'frizzle', 'shortRound'] as const
      : ['shortFlat', 'shortRound', 'shortWaved', 'theCaesar', 'theCaesarAndSidePart', 'sides', 'shortCurly', 'shaggy'] as const;
    return core.createAvatar(ava, {
      seed: String(id),
      top: [rng.pick([...shortHair])],
      topProbability: bald ? 0 : 100,
      hairColor: [hair],
      facialHair: [rng.pick(['beardLight', 'beardMedium', 'beardMajestic', 'moustacheFancy'] as const)],
      facialHairProbability: beard ? 100 : 0,
      facialHairColor: [grey ? hair : rng.pick(HAIR_DARK)],
      skinColor: [skin],
      clothing: ['shirtCrewNeck'],
      clothesColor: [shirt],
      eyes: [rng.pick(['default', 'default', 'happy', 'squint', 'side'] as const)],
      eyebrows: [rng.pick(['defaultNatural', 'flatNatural', 'default', 'raisedExcitedNatural', 'upDownNatural'] as const)],
      mouth: [rng.pick(['default', 'serious', 'smile', 'twinkle'] as const)],
      accessoriesProbability: 0,
      style: ['default'],
    }).toString();
  }
  const hairs = race === 'black' ? ['buzzcut', 'fade', 'curlyHighTop', 'curly', 'shortCombover'] as const : ['buzzcut', 'fade', 'shortCombover', 'shortComboverChops', 'sideShave', 'curly'] as const;
  return core.createAvatar(per, {
    seed: String(id),
    hair: [bald ? (rng.chance(0.5) ? 'bald' : 'balding') : rng.pick([...hairs])],
    hairColor: [hair],
    facialHair: [rng.pick(['beardMustache', 'goatee', 'shadow', 'soulPatch', 'pyramid'] as const)],
    facialHairProbability: beard ? 100 : 0,
    skinColor: [skin],
    clothingColor: [shirt],
    body: [rng.pick(['squared', 'rounded'] as const)],
    eyes: ['open'],
    mouth: [rng.pick(['smile', 'smirk', 'bigSmile', 'lips'] as const)],
    nose: [rng.pick(['mediumRound', 'smallRound', 'wrinkles'] as const)],
  }).toString();
}

/* ───────────── facesjs (estilo clásico) ───────────── */

type Lib = typeof import('facesjs');
let fjs: Promise<Lib> | null = null;
const loadFjs = () => (fjs ??= import('facesjs'));
const GREYS = ['#8d8d8d', '#a7a7a7', '#c4c4c4', '#dcdcdc'];
const BALDISH = ['bald', 'short-bald', 'crop-fade', 'short-fade'];
function makeFace(L: Lib, id: number, nationality: string, age: number, colors: [string, string, string]): FaceConfig {
  const rng = new Rng(id * 7919 + 17);
  const race = pickRace(rng, nationality);
  const original = Math.random;
  Math.random = () => rng.next();
  let face: FaceConfig;
  try {
    face = L.generate({ teamColors: colors, jersey: { id: 'jersey' }, accessories: { id: 'none' }, glasses: { id: 'none' } }, { gender: 'male', race });
  } finally {
    Math.random = original;
  }
  if (age >= 31 && rng.chance(Math.min(0.85, (age - 30) * 0.16))) face.hair.color = GREYS[Math.min(3, Math.floor((age - 31) / 2.5))]!;
  if (age >= 30 && rng.chance(Math.min(0.5, (age - 29) * 0.07))) face.hair.id = BALDISH[rng.int(0, BALDISH.length - 1)]!;
  if (age <= 21 && rng.chance(0.6)) face.facialHair.id = 'none';
  return face;
}

/** v0.24: estilo «Sin cara»: la camiseta del club. */
function jerseySvg(c: [string, string, string]): string {
  const body = c[0].toLowerCase() === '#ffffff' ? c[1] : c[0];
  const trim = c[0].toLowerCase() === '#ffffff' ? c[0] : c[1];
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 110" width="100%" height="100%"><rect width="100" height="110" rx="14" fill="#1b2230"/><path d="M30 18 Q50 30 70 18 L86 26 L84 58 L74 56 L74 98 L26 98 L26 56 L16 58 L14 26 Z" fill="${body}" stroke="${trim}" stroke-width="2.5" stroke-linejoin="round"/><path d="M38 21 Q50 32 62 21" fill="none" stroke="${trim}" stroke-width="3"/></svg>`;
}

export function parseColors(c: string | null | undefined): [string, string, string] {
  try {
    const v = c ? (JSON.parse(c) as [string, string, string]) : null;
    if (v && v.length === 3) return v;
  } catch {
    /* colores por defecto */
  }
  return ['#3b4252', '#ffffff', '#9aa5b1'];
}

/** Los degradados y recortes del dibujo necesitan un nombre distinto en cada copia (la misma cara puede salir varias veces). */
let drawN = 0;
const fresh = (svg: string, id: number) => svg.replaceAll(`p${id}_`, `p${id}_${++drawN}_`);
export function Face({ id, nationality, age, colors, size = 48, title, styleOverride }: { id: number; nationality: string; age: number; colors?: string | null; size?: number; title?: string; styleOverride?: FaceStyle }) {
  const tc = parseColors(colors);
  const ref = useRef<HTMLSpanElement>(null);
  const ageKey = age >= 30 ? Math.min(age, 40) : age <= 21 ? 'j' : 'a';
  useEffect(() => {
    let alive = true;
    const draw = () => {
      const el = ref.current;
      if (!el) return;
      const st = styleOverride ?? style;
      const key = `${st}|${id}|${ageKey}|${tc.join()}`;
      const hit = svgCache.get(key);
      if (hit) {
        el.innerHTML = fresh(hit, id);
        return;
      }
      el.innerHTML = '';
      if (st === 'retrato' || st === 'dorsal') {
        const rng = new Rng(id * 7919 + 17);
        const race = pickRace(rng, nationality);
        const tone: Tone = race === 'black' ? 'dark' : race === 'brown' ? 'mid' : 'light';
        const svg = st === 'retrato' ? portraitSvg(id, tone, age, tc, true) : jerseySvg(tc);
        if (svgCache.size > 800) svgCache.clear();
        svgCache.set(key, svg);
        el.innerHTML = fresh(svg, id);
        return;
      }
      if (st === 'facesjs') {
        void loadFjs().then((L) => {
          if (!alive || !ref.current) return;
          L.display(ref.current, makeFace(L, id, nationality, age, tc));
          svgCache.set(key, ref.current.innerHTML);
        });
      } else {
        void loadDice().then((L) => {
          if (!alive || !ref.current) return;
          const svg = diceSvg(L, st, id, nationality, age, tc);
          if (svgCache.size > 800) svgCache.clear();
          svgCache.set(key, svg);
          ref.current.innerHTML = svg;
        });
      }
    };
    draw();
    listeners.add(draw);
    return () => {
      alive = false;
      listeners.delete(draw);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, ageKey, tc.join(), nationality, styleOverride]);
  const square = (styleOverride ?? style) !== 'facesjs';
  return <span ref={ref} className={`face ${square ? 'sq' : ''}`} style={{ width: size, height: square ? size * 1.1 : size * 1.5 }} title={title} aria-hidden={!title} />;
}

/**
 * v0.40: aspecto de los muñecos del partido en 3D. Los inventados llevan el mismo tono de piel que su retrato y un peinado fijo.
 * De los reales no se inventa nada: salen todos con el mismo aspecto neutro y se les reconoce por el dorsal, el nombre y la altura.
 */
export function looksOf(ps: { id: number; nationality: string; age: number; real: boolean }[]): Map<number, { piel: string; pelo: string; peinado: string; barba?: boolean }> {
  const out = new Map<number, { piel: string; pelo: string; peinado: string; barba?: boolean }>();
  for (const p of ps) {
    if (p.real) { out.set(p.id, { piel: '#c99570', pelo: '#2a1f1a', peinado: 'rapado' }); continue; }
    const race = pickRace(new Rng(p.id * 7919 + 17), p.nationality);
    const r = new Rng(p.id * 6151 + 3);
    const bald = p.age >= 31 && r.chance(0.2), grey = p.age >= 34 && r.chance(0.35);
    const cut = race === 'black' ? r.pick(['rapado', 'rapado', 'corto', 'rizos', 'afro', 'cresta', 'mono']) : r.pick(['corto', 'corto', 'tupe', 'rapado', 'rizos', 'mono']);
    const hair = grey ? '#8b8580' : race === 'white' && r.chance(0.28) ? r.pick(['#8a633d', '#b9935f', '#6e4c31']) : r.pick(['#1d1715', '#2a1f1a', '#38291f']);
    out.set(p.id, { piel: portraitSkin(p.id, race === 'black' ? 'dark' : race === 'brown' ? 'mid' : 'light'), pelo: hair, peinado: bald ? 'calvo' : cut, barba: p.age > 22 && r.chance(0.4) });
  }
  return out;
}
