/**
 * v0.41 «Bloques»: la foto de los jugadores inventados, hecha con cubos. Siempre la misma cara para el mismo jugador (semilla = id).
 * La procedencia orienta el tono de piel y el tipo de pelo; la edad pone canas, entradas y barba. Los jugadores reales no llevan cara.
 * Se dibuja con cajas en perspectiva: x a la derecha, y hacia abajo y z hacia el fondo (que en el dibujo va arriba y a la derecha).
 */
import { Rng } from '../core/rng';
import type { Tone } from './portrait';

const SKINS: Record<Tone, string[]> = {
  light: ['#f6d3b8', '#edc3a3', '#e2b08d', '#f0cbab', '#d9a27e'],
  mid: ['#cf9a73', '#bd8660', '#ab7450', '#d8a980', '#9c6a48'],
  dark: ['#8f6046', '#7a4f38', '#65402d', '#523325', '#a06d50'],
};
const DARK = ['#17130f', '#241a15', '#33251c', '#46301f'];
const FAIR = ['#6b482c', '#8b6238', '#b48a4c', '#d6b36a', '#9c4f27', '#7a3a1d'];
const GREY = ['#77736f', '#97928d', '#bdb9b4'];
export const HAIRS = ['calvo', 'entradas', 'rapado', 'corto', 'degradado', 'plano', 'cepillo', 'tupe', 'raya', 'flequillo', 'puntas', 'ondas', 'melena', 'media', 'mono', 'coleta', 'cresta', 'rizos', 'afro', 'rastas', 'trenzas', 'corona'] as const;
export type Hair = (typeof HAIRS)[number];
export const BEARDS = ['sin', 'sombra', 'corta', 'llena', 'larga', 'perilla', 'candado', 'bigote', 'chivo', 'patillas', 'collar'] as const;
export type Beard = (typeof BEARDS)[number];
/** Peinados según el tipo de pelo; los repetidos salen más. */
const BY_TONE: Record<Tone, Hair[]> = {
  light: ['corto', 'corto', 'cepillo', 'raya', 'raya', 'tupe', 'tupe', 'flequillo', 'puntas', 'ondas', 'degradado', 'rapado', 'melena', 'media', 'mono', 'coleta', 'cresta', 'rizos'],
  mid: ['corto', 'corto', 'degradado', 'degradado', 'raya', 'tupe', 'rizos', 'rizos', 'rapado', 'cepillo', 'plano', 'ondas', 'mono', 'media', 'cresta', 'afro', 'trenzas', 'flequillo'],
  dark: ['rapado', 'rapado', 'degradado', 'degradado', 'plano', 'cepillo', 'rizos', 'rizos', 'afro', 'afro', 'rastas', 'rastas', 'trenzas', 'trenzas', 'corona', 'corona', 'cresta', 'mono', 'corto'],
};
export interface BlockLook { skin: string; hair: Hair; hairColor: string; tip: string | null; beard: Beard; band: string | null; glasses: boolean; brow: number; eye: string; eyeH: number; eyeGap: number; mouth: number; nose: number; freckles: boolean; earring: boolean; bg: number; jaw: number }

const mix = (a: string, b: string, k: number): string => {
  const p = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const x = p(a), y = p(b);
  return `#${x.map((v, i) => Math.round(v + (y[i]! - v) * k).toString(16).padStart(2, '0')).join('')}`;
};
const lum = (hex: string) => { const n = parseInt(hex.slice(1), 16); return (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255; };

/** El aspecto de un jugador: siempre el mismo para la misma id (con los años, canas y menos pelo). */
export function blockLook(id: number, tone: Tone, age: number): BlockLook {
  const r = new Rng(id * 15485863 + 11);
  const skin = r.pick(SKINS[tone]);
  const fair = r.next(), cut = r.pick(BY_TONE[tone]), dye = r.next(), dyeC = r.pick(['#e6d27a', '#d9d4cc', '#c0472e', '#d6b36a']);
  const base = tone === 'light' && fair < 0.45 ? r.pick(FAIR) : tone === 'mid' && fair < 0.12 ? r.pick(FAIR.slice(0, 2)) : r.pick(tone === 'dark' ? DARK.slice(0, 2) : DARK);
  const goGrey = r.next(), goBald = r.next(), wantBeard = r.next();
  const grey = age >= 31 && goGrey < Math.min(0.8, (age - 30) * 0.11);
  const hairColor = grey ? mix(base, GREY[Math.min(2, Math.floor((age - 31) / 3))]!, 0.7) : base;
  const bald = age >= 28 && goBald < Math.min(0.32, (age - 27) * 0.045);
  const beardP = age <= 18 ? 0.04 : age <= 20 ? 0.2 : age <= 23 ? 0.45 : 0.68;
  const beard = wantBeard < beardP ? r.pick(age <= 20 ? (['sombra', 'bigote', 'chivo', 'perilla'] as const) : (['sombra', 'sombra', 'corta', 'corta', 'corta', 'llena', 'llena', 'larga', 'perilla', 'candado', 'candado', 'bigote', 'chivo', 'patillas', 'collar'] as const)) : 'sin';
  return {
    skin, hairColor, beard,
    hair: bald ? (goBald < 0.6 * Math.min(0.32, (age - 27) * 0.045) ? 'calvo' : 'entradas') : cut,
    tip: !grey && age <= 31 && dye < 0.09 ? dyeC : null,
    band: r.chance(0.14) ? r.pick(['equipo', 'equipo', '#f4f4f2', '#1b1b1e']) : null,
    glasses: r.chance(0.035), brow: r.int(0, 3), eye: tone === 'light' ? r.pick(['#4a3020', '#5b3d24', '#4f7f9a', '#5f7d4e', '#3a271b']) : r.pick(['#2c1a10', '#3a2416']),
    eyeH: r.int(9, 12), eyeGap: r.int(13, 17), mouth: r.int(0, 4), nose: r.int(0, 3), freckles: tone === 'light' && r.chance(0.1), earring: r.chance(0.1), bg: r.int(0, 2), jaw: r.int(-3, 3),
  };
}

type Pt = [number, number, number];
export function blockSvg(id: number, tone: Tone, age: number, colors: [string, string, string], over: Partial<BlockLook> = {}): string {
  const L = { ...blockLook(id, tone, age), ...over };
  const white = colors[0].toLowerCase() === '#ffffff';
  const jersey = white ? colors[1] : colors[0], trim = white ? colors[0] : colors[1];
  const o: string[] = [];
  const f = (v: number) => String(Math.round(v * 10) / 10);
  const pr = ([x, y, z]: Pt) => `${f(x + z * 0.46)} ${f(y - z * 0.3)}`;
  const poly = (ps: Pt[], c: string, op = 1) => o.push(`<path d="M${ps.map(pr).join('L')}Z" fill="${c}" stroke="${c}" stroke-width="0.6" stroke-linejoin="round"${op < 1 ? ` opacity="${op}"` : ''}/>`);
  const T = (c: string) => mix(c, '#ffffff', lum(c) < 0.2 ? 0.16 : 0.2), S = (c: string) => mix(c, '#0b0a12', 0.24);
  const front = (x0: number, x1: number, y0: number, y1: number, z: number, c: string, op = 1) => poly([[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]], c, op);
  const side = (x: number, y0: number, y1: number, z0: number, z1: number, c: string, op = 1) => poly([[x, y0, z0], [x, y0, z1], [x, y1, z1], [x, y1, z0]], c, op);
  const top = (x0: number, x1: number, y: number, z0: number, z1: number, c: string, op = 1) => poly([[x0, y, z0], [x0, y, z1], [x1, y, z1], [x1, y, z0]], c, op);
  const box = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, c: string) => { top(x0, x1, y0, z0, z1, T(c)); side(x1, y0, y1, z0, z1, S(c)); front(x0, x1, y0, y1, z0, c); };

  // Cabeza: 76 de ancho, 80 de alto y 58 de fondo.
  const X0 = 52, X1 = 128, Y0 = 62, Y1 = 142 + L.jaw, Z = 58, cx = 90;
  const H = L.hairColor, skin = L.skin, ink = mix(skin, '#1a0b08', 0.72);
  const band = L.band === 'equipo' ? (lum(jersey) > 0.12 ? jersey : trim) : L.band;
  const bg = [mix(jersey, '#eef1f5', 0.62), mix(jersey, '#1a2029', 0.55), mix(trim, '#8d97a5', 0.7)][L.bg]!;
  const bgx = Math.abs(lum(bg) - lum(skin)) < 0.1 ? mix(bg, lum(skin) > 0.5 ? '#1a2029' : '#eef1f5', 0.45) : bg;
  o.push(`<rect width="200" height="200" rx="22" fill="${bgx}"/>`);

  // Lo que cuelga por detrás.
  if (L.hair === 'coleta') { box(cx - 9, cx + 11, 58, 78, Z + 2, Z + 16, H); box(cx + 6, cx + 22, 74, 128, Z + 6, Z + 18, H); }
  if (L.hair === 'melena' || L.hair === 'media') box(X0 - 5, X1 + 5, 70, L.hair === 'melena' ? 158 : 128, 22, Z + 5, H);
  if (L.hair === 'rastas') for (let i = 0; i < 6; i++) box(X0 - 6 + i * 15, X0 + 4 + i * 15, 70, 146 + (i % 2) * 8, 30, Z + 4, mix(H, '#000000', i % 2 ? 0.15 : 0));
  if (L.hair === 'trenzas') for (let i = 0; i < 4; i++) box(X0 + 6 + i * 20, X0 + 14 + i * 20, 90, 152 - (i % 2) * 6, Z - 2, Z + 8, H);
  if (L.hair === 'afro') box(X0 - 13, X1 + 13, 36, 108, 14, Z + 10, H);

  // Cuerpo: hombros, cuello y camiseta de tirantes.
  box(14, 166, 164, 204, 8, 50, skin);
  box(36, 144, 162, 204, 4, 52, jersey);
  front(36, 41, 162, 204, 4, trim); front(139, 144, 162, 204, 4, trim);
  poly([[66, 162, 4], [114, 162, 4], [104, 178, 4], [76, 178, 4]], trim);
  poly([[70, 162, 4], [110, 162, 4], [101, 174, 4], [79, 174, 4]], S(skin));
  top(66, 114, 162, 4, 46, mix(skin, '#1a0b08', 0.34));
  box(72, 108, 134, 163, 14, 44, mix(skin, '#1a0b08', 0.18));

  // Cabeza y oreja.
  box(X0, X1, Y0, Y1, 0, Z, skin);
  const line = { rapado: 12, entradas: 8, corto: 13, degradado: 12, plano: 13, cepillo: 11, tupe: 10, raya: 13, flequillo: 25, puntas: 13, ondas: 15, melena: 14, media: 15, mono: 11, coleta: 11, cresta: 0, rizos: 14, afro: 15, rastas: 14, trenzas: 9, corona: 13, calvo: 0 }[L.hair];
  /** Casquete de pelo: grosor por arriba, lo que baja por delante y lo que baja por el lado (más por detrás). */
  const cap = (t: number, ft: number, sd: number, back = sd, c = H, g = 3) => {
    top(X0 - g, X1 + g, Y0 - t, -g, Z + g, T(c));
    poly([[X1 + g, Y0 - t, -g], [X1 + g, Y0 - t, Z + g], [X1 + g, Y0 + back, Z + g], [X1 + g, Y0 + back, 34], [X1 + g, Y0 + sd, 34], [X1 + g, Y0 + sd, 10], [X1 + g, Y0 + ft, 10], [X1 + g, Y0 + ft, -g]], S(c));
    front(X0 - g, X1 + g, Y0 - t, Y0 + ft, -g, c);
  };
  const skinCap = (op: number, sd: number) => { top(X0, X1, Y0, 0, Z, H, op); front(X0, X1, Y0, Y0 + line, 0, H, op); poly([[X1, Y0, 0], [X1, Y0, Z], [X1, Y0 + sd + 14, Z], [X1, Y0 + sd + 14, 36], [X1, Y0 + sd, 36], [X1, Y0 + sd, 6], [X1, Y0 + line, 6], [X1, Y0 + line, 0]], mix(H, '#000000', 0.2), op); };
  const ear = () => box(X1, X1 + 6, 98, 116, 21, 32, skin);
  const tipC = L.tip ?? H;

  // Barba, por debajo del pelo de los lados.
  const B = mix(H, '#000000', 0.12), mY = 125;
  const jawSide = (y: number, zz: number, op = 1, g = 0) => side(X1 + g, y, Y1 + g, -g, zz, S(B), op);
  if (L.beard === 'sombra') { front(X0, X1, 112, Y1, 0, B, 0.3); jawSide(106, 30, 0.3); }
  if (L.beard === 'patillas') { front(X0, X0 + 10, 84, 124, -1, B); front(X1 - 10, X1, 84, 124, -1, B); side(X1, 80, 124, 0, 20, S(B)); }
  if (L.beard === 'collar') { front(X0, X0 + 6, 92, Y1, -1, B); front(X1 - 6, X1, 92, Y1, -1, B); front(X0, X1, Y1 - 8, Y1, -1, B); side(X1, 84, Y1, -1, 14, S(B)); }
  if (L.beard === 'corta' || L.beard === 'llena' || L.beard === 'larga') {
    const g = L.beard === 'corta' ? 1 : 4, low = L.beard === 'larga' ? 18 : L.beard === 'llena' ? 5 : 0;
    side(X1 + g, 86, Y1 + low * 0.5, -g, 20, S(B)); side(X1 + g, 110, Y1 + low * 0.5, 20, 34, S(B));
    front(X0 - g, X1 + g, 113, Y1 + low * 0.4, -g, B); front(X0 - g, X0 + 7, 88, 114, -g, B); front(X1 - 7, X1 + g, 88, 114, -g, B);
    if (low > 5) box(cx - 24, cx + 24, Y1, Y1 + low, -g, 14, B);
  }
  if (L.beard === 'perilla' || L.beard === 'candado') box(cx - 13, cx + 13, 131, Y1 + 4, -4, 0, B);
  if (L.beard === 'candado') { front(cx - 17, cx + 17, 115, 120, -2, B); front(cx - 17, cx - 12, 115, 136, -2, B); front(cx + 12, cx + 17, 115, 136, -2, B); }
  if (L.beard === 'chivo') box(cx - 6, cx + 6, 134, Y1 + 11, -4, 2, B);

  // Cara: ojos, cejas, nariz y boca.
  const eY = 97;
  for (const s of [-1, 1]) {
    const e = cx + s * L.eyeGap, w = 7;
    front(e - w, e + w, eY - L.eyeH / 2, eY + L.eyeH / 2, -0.4, '#f7f3ee');
    front(e - 4 + s * 0.5, e + 4 + s * 0.5, eY - L.eyeH / 2, eY + L.eyeH / 2, -0.6, L.eye);
    front(e - 2 + s * 0.5, e + 2 + s * 0.5, eY - 2, eY + 3, -0.8, '#0c0908');
    front(e - 3.4 + s * 0.5, e - 1 + s * 0.5, eY - 3.6, eY - 1.4, -0.9, '#ffffff');
    const bY = eY - L.eyeH / 2 - 6, th = [3, 4.4, 5.6, 4][L.brow]!, tl = [0, 0, 1.5, 3][L.brow]!;
    poly([[e - 9, bY + (s < 0 ? tl * -0.4 : tl), -1], [e + 9, bY + (s < 0 ? tl : tl * -0.4), -1], [e + 9, bY + th + (s < 0 ? tl : tl * -0.4), -1], [e - 9, bY + th + (s < 0 ? tl * -0.4 : tl), -1]], L.hair === 'calvo' && lum(H) > 0.5 ? H : mix(H, '#120c0a', 0.2));
  }
  const nw = [5, 6, 7.5, 6][L.nose]!, nh = [11, 14, 12, 17][L.nose]!;
  box(cx - nw, cx + nw, 114 - nh, 114, -7, 0, mix(skin, '#1a0b08', 0.07));
  if (L.freckles) for (const [x, y] of [[-25, 109], [-20, 112], [-16, 108], [17, 108], [21, 112], [26, 109]] as const) front(cx + x, cx + x + 2.4, y, y + 2.4, -0.5, mix(skin, '#8a3f1c', 0.45));
  if (L.beard === 'bigote') box(cx - 17, cx + 17, 116, 121.5, -4, 0, B);
  else if (L.beard === 'llena' || L.beard === 'larga') front(cx - 15, cx + 15, 116, 120, -5, mix(B, '#ffffff', 0.07));
  const bz = L.beard === 'corta' ? -2 : L.beard === 'llena' || L.beard === 'larga' ? -5 : -0.6, lip = tone === 'dark' ? mix(skin, '#5a1f1c', 0.45) : mix(skin, '#a03a34', 0.5);
  if (L.mouth === 0) front(cx - 11, cx + 11, mY - 1.5, mY + 1.8, bz, ink);
  if (L.mouth === 1) { front(cx - 13, cx + 13, mY - 3, mY + 4, bz, ink); front(cx - 11, cx + 11, mY - 2, mY + 1.6, bz - 0.2, '#fbf8f3'); }
  if (L.mouth === 2) { front(cx - 10, cx + 10, mY - 1, mY + 2, bz, ink); front(cx - 14, cx - 10, mY - 4, mY - 0.6, bz, ink); front(cx + 10, cx + 14, mY - 4, mY - 0.6, bz, ink); }
  if (L.mouth === 3) { front(cx - 9, cx + 9, mY - 2.6, mY, bz, lip); front(cx - 9, cx + 9, mY + 1, mY + 4, bz, lip); front(cx - 10, cx + 10, mY - 0.2, mY + 1.2, bz, ink); }
  if (L.mouth === 4) { front(cx - 9, cx + 11, mY - 1, mY + 2, bz, ink); front(cx + 11, cx + 14, mY - 4, mY - 0.6, bz, ink); }

  // Pelo.
  switch (L.hair) {
    case 'calvo': poly([[X0 + 12, Y0, 14], [X0 + 12, Y0, 34], [X0 + 34, Y0, 34], [X0 + 34, Y0, 14]], '#ffffff', 0.22); break;
    case 'entradas': top(X0, X1, Y0, 26, Z, H, 0.85); side(X1, Y0, Y0 + 40, 30, Z, S(H), 0.9); side(X1, Y0 + 12, Y0 + 36, 14, 30, S(H), 0.75); front(cx - 10, cx + 10, Y0, Y0 + 5, -0.4, H, 0.85); top(cx - 10, cx + 10, Y0, 0, 26, H, 0.7); break;
    case 'rapado': skinCap(0.72, 34); break;
    case 'corto': cap(7, line, 34, 48); break;
    case 'cepillo': skinCap(0.6, 32); box(X0 - 1, X1 + 1, Y0 - 12, Y0 + 5, -2, Z + 1, H); break;
    case 'degradado': skinCap(0.42, 34); box(X0 - 1, X1 + 1, Y0 - 10, Y0 + line, -3, Z - 4, tipC); break;
    case 'plano': skinCap(0.6, 34); box(X0 - 2, X1 + 2, Y0 - 27, Y0 + line, -3, Z + 2, H); if (L.tip) top(X0 - 2, X1 + 2, Y0 - 27, -3, Z + 2, L.tip); break;
    case 'tupe': cap(6, line, 34, 46); box(X0 - 2, X1 + 2, Y0 - 24, Y0 + 5, -7, 22, tipC); break;
    case 'raya': cap(8, line - 4, 34, 48); box(X0 - 4, X1 - 20, Y0 - 13, Y0 + line + 3, -6, Z, H); break;
    case 'flequillo': cap(9, 12, 38, 52); for (let i = 0; i < 6; i++) front(X0 - 3 + i * 13.7, X0 + 10.7 + i * 13.7, Y0 + 8, Y0 + 19 + (i % 3) * 4, -4, i % 2 ? H : mix(H, '#ffffff', 0.08)); break;
    case 'puntas': cap(5, line - 3, 32, 44); for (let z = 2; z >= 0; z--) for (let i = 0; i < 5; i++) box(X0 + 1 + i * 15.5, X0 + 11 + i * 15.5, Y0 - 17 - ((i + z) % 2) * 6, Y0 - 3, z * 20, z * 20 + 9, z ? H : tipC); break;
    case 'ondas': cap(9, line - 2, 40, 54); for (let i = 0; i < 4; i++) box(X0 - 5 + i * 21.5, X0 + 16 + i * 21.5, Y0 - 14 + (i % 2) * 5, Y0 + 8 + (i % 2) * 7, -7, 16, i % 2 ? H : mix(H, '#ffffff', 0.09)); break;
    case 'melena': cap(9, line, 70, 88); box(X0 - 6, X0 + 5, Y0 + 4, Y0 + 82, -5, 10, H); break;
    case 'media': cap(9, line, 48, 62); box(X0 - 6, X0 + 5, Y0 + 4, Y0 + 50, -5, 10, H); break;
    case 'mono': cap(5, line, 32, 44); box(cx - 13, cx + 13, Y0 - 29, Y0 - 5, 22, 46, tipC); break;
    case 'coleta': cap(6, line, 34, 48); break;
    case 'cresta': skinCap(0.4, 32); box(cx - 11, cx + 11, Y0 - 22, Y0 + 12, -4, Z + 3, tipC); break;
    case 'rizos': cap(6, line - 4, 34, 46); { const q = new Rng(id * 31 + 5); for (let z = 3; z >= 0; z--) for (let i = 0; i < 6; i++) { const h = q.int(8, 18), sh = q.next() * 0.16; box(X0 - 5 + i * 14.5, X0 + 9 + i * 14.5, Y0 - h, Y0 + (z === 0 ? q.int(4, 13) : 0), -6 + z * 16, 7 + z * 16, mix(z === 0 || !L.tip ? H : tipC, '#ffffff', sh)); } } break;
    case 'afro': box(X0 - 13, X1 + 13, 24, Y0 + 13, -7, Z + 10, H); side(X1 + 13, Y0 + 13, 106, 18, Z + 10, S(H)); front(X0 - 13, X0, Y0 + 12, 100, 14, mix(H, '#000000', 0.15)); { const q = new Rng(id * 37 + 5); for (let i = 0; i < 12; i++) { const x = X0 - 9 + q.next() * 90, y = 27 + q.next() * 38; front(x, x + 6, y, y + 6, -7.5, mix(H, '#ffffff', 0.1)); } } break;
    case 'rastas': cap(8, line - 4, 36, 40); for (let i = 0; i < 6; i++) box(X0 - 5 + i * 14.4, X0 + 6 + i * 14.4, Y0 - 13 + (i % 2) * 3, Y0 + 13 + (i % 3) * 5, -7, 12, i % 2 ? H : mix(H, '#ffffff', 0.08)); for (let k = 0; k < 3; k++) { side(X1 + 5, Y0 + 2, Y0 + 58 + (k % 2) * 10, 16 + k * 15, 26 + k * 15, S(k % 2 ? H : mix(H, '#ffffff', 0.12))); front(X1 + 3, X1 + 5, Y0 + 2, Y0 + 58 + (k % 2) * 10, 16 + k * 15, H); if (L.tip) side(X1 + 5, Y0 + 46 + (k % 2) * 10, Y0 + 58 + (k % 2) * 10, 16 + k * 15, 26 + k * 15, L.tip); } break;
    case 'trenzas': skinCap(0.5, 34); for (let i = 0; i < 5; i++) box(X0 + 1 + i * 15.4, X0 + 11 + i * 15.4, Y0 - 6, Y0 + line, -2, Z + 2, H); for (let k = 0; k < 3; k++) poly([[X1 + 1, Y0 + 3 + k * 11, 4], [X1 + 1, Y0 + 3 + k * 11, Z], [X1 + 1, Y0 + 10 + k * 11, Z], [X1 + 1, Y0 + 10 + k * 11, 4]], S(H)); break;
    case 'corona': skinCap(0.45, 34); { const q = new Rng(id * 41 + 5); for (let z = 2; z >= 0; z--) for (let i = 0; i < 6; i++) { const h = q.int(16, 30); box(X0 + 1 + i * 12.6, X0 + 10 + i * 12.6, Y0 - h, Y0 + (z === 0 ? 8 + q.int(0, 8) : 0), -4 + z * 20, 6 + z * 20, mix(i % 2 ? H : mix(H, '#ffffff', 0.1), tipC, L.tip ? 0.8 : 0)); } } break;
  }
  if (L.hair !== 'melena' && L.hair !== 'afro' && L.hair !== 'rastas') { ear(); if (L.earring) side(X1 + 6.4, 113, 118, 23, 28, '#f3e7b0'); }
  if (band && L.hair !== 'flequillo') { front(X0 - 4, X1 + 4, 76, 86, -7, band); side(X1 + 4, 76, 86, -7, Z + 2, S(band)); }
  if (L.glasses) { const g = '#22252b'; for (const s of [-1, 1]) { const e = cx + s * L.eyeGap; for (const [a, b, c, d] of [[e - 11, e + 11, eY - 9, eY - 6.4], [e - 11, e + 11, eY + 6.4, eY + 9], [e - 11, e - 8.4, eY - 9, eY + 9], [e + 8.4, e + 11, eY - 9, eY + 9]] as const) front(a, b, c, d, -3, g); } side(X1 + 0.6, eY - 5, eY - 2, -3, 24, g); }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" width="100%" height="100%"><defs><clipPath id="p${id}_c"><rect width="200" height="200" rx="22"/></clipPath></defs><g clip-path="url(#p${id}_c)">${o.join('')}</g></svg>`;
}
