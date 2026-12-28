/**
 * v0.35 «Retrato»: estilo de cara propio del juego (por defecto). Ilustración plana con proporciones de cara de verdad:
 * ojos a media altura, nariz y boca en su sitio, cuello de deportista y sombra a un solo lado. Siempre el mismo dibujo
 * para el mismo jugador (semilla = id). La procedencia orienta el tono y el tipo de pelo; la edad pone canas,
 * entradas, arrugas y barba. Coordenadas internas: 200 × 220, cara centrada en x = 100.
 */
import { Rng } from '../core/rng';

export type Tone = 'light' | 'mid' | 'dark';
const SKINS: Record<Tone, string[]> = {
  light: ['#f0cdb2', '#e8bd9e', '#dfae8c', '#eac4a4'],
  mid: ['#c99570', '#b98361', '#ad7753', '#d1a07b'],
  dark: ['#8d5f45', '#7b4f38', '#68412d', '#593625'],
};
const HAIR_D = ['#1d1715', '#2a1f1a', '#38291f', '#463325'];
const HAIR_L = ['#6e4c31', '#8a633d', '#a98252', '#b9935f'];
const GREY = ['#77716c', '#928c87', '#aea9a4'];

function mixc(a: string, b: string, k: number): string {
  const p = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const x = p(a), y = p(b);
  return `#${x.map((v, i) => Math.round(v + (y[i]! - v) * k).toString(16).padStart(2, '0')).join('')}`;
}
const lum = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  return (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
};
type P = [number, number];
const f1 = (v: number) => String(Math.round(v * 10) / 10);
/** Curva suave que pasa por todos los puntos (Catmull-Rom a Bézier). */
function curve(p: P[], closed = false, start = true): string {
  const n = p.length;
  const at = (i: number) => (closed ? p[(i + n) % n]! : p[Math.max(0, Math.min(n - 1, i))]!);
  let d = start ? `M${f1(p[0]![0])} ${f1(p[0]![1])}` : `L${f1(p[0]![0])} ${f1(p[0]![1])}`;
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const [a, b, c, e] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    d += `C${f1(b[0] + (c[0] - a[0]) / 6)} ${f1(b[1] + (c[1] - a[1]) / 6)} ${f1(c[0] - (e[0] - b[0]) / 6)} ${f1(c[1] - (e[1] - b[1]) / 6)} ${f1(c[0])} ${f1(c[1])}`;
  }
  return closed ? `${d}Z` : d;
}
const mir = (p: P[]): P[] => p.map(([x, y]) => [200 - x, y] as P).reverse();

/** El tono de piel del retrato de ese jugador (lo usan los muñecos del partido para parecerse a su cara). */
export const portraitSkin = (id: number, tone: Tone): string => { const r = new Rng(id * 104729 + 7); return r.pick(SKINS[tone]); };

export function portraitSvg(id: number, tone: Tone, age: number, colors: [string, string, string], lightHair = false): string {
  const r = new Rng(id * 104729 + 7);
  const v = (a: number, b: number) => a + (b - a) * ((r.next() + r.next()) / 2);
  const skin = r.pick(SKINS[tone]);
  const deep = tone === 'dark' ? '#1f0f0a' : tone === 'mid' ? '#4a2114' : '#8a3f2a';
  const sh1 = mixc(skin, deep, tone === 'light' ? 0.2 : 0.26);
  const sh2 = mixc(skin, deep, tone === 'light' ? 0.42 : 0.5);
  const line = mixc(skin, tone === 'light' ? '#5a2618' : '#140806', 0.68);
  const lite = mixc(skin, '#fff1e2', tone === 'dark' ? 0.16 : 0.28);
  const grey = r.chance(age >= 31 ? Math.min(0.85, (age - 30) * 0.13) : 0);
  const base = lightHair && tone === 'light' && r.chance(0.34) ? r.pick(HAIR_L) : r.pick(tone === 'dark' ? HAIR_D.slice(0, 2) : HAIR_D);
  const hairC = grey ? mixc(base, GREY[Math.min(2, Math.floor((age - 31) / 3))]!, 0.75) : base;
  const hairH = mixc(hairC, '#ffffff', 0.13);
  const hairS = mixc(hairC, '#000000', 0.28);
  const bald = age >= 29 && r.chance(Math.min(0.34, (age - 28) * 0.05));
  const kinds = tone === 'dark' ? ['buzz', 'fade', 'fade', 'afro', 'curly', 'twists', 'braids', 'waves'] : tone === 'mid' ? ['buzz', 'fade', 'short', 'curly', 'side', 'afro', 'braids'] : ['short', 'short', 'side', 'quiff', 'buzz', 'crop', 'wavy', 'crop'];
  const hair = bald ? (r.chance(0.6) ? 'bald' : 'receding') : r.pick(kinds);
  const beard = r.chance(age <= 18 ? 0 : age <= 20 ? 0.15 : age <= 24 ? 0.5 : 0.68) ? r.pick(['stubble', 'stubble', 'short', 'short', 'full', 'goatee']) : 'none';

  /* Medidas de la cara. Los márgenes son estrechos a propósito: caras distintas, ninguna deforme. */
  const chinY = v(147, 154), top = 37;
  const temple = v(34.5, 37), cheek = v(35.5, 39), jawW = v(27, 33), chinW = v(10, 16);
  const eyeY = v(93, 96), eyeDX = v(16, 18), eyeW = v(7.2, 8.4), eyeH = v(3.1, 4.1), tilt = v(-1, 1.6);
  const noseY = v(114, 119), noseW = tone === 'dark' ? v(8.6, 11) : v(7, 9.2);
  const mouthY = noseY + v(11.5, 14), mouthW = v(11.5, 14.5), lipT = tone === 'dark' ? v(2.8, 3.8) : v(1.7, 2.7), lipB = tone === 'dark' ? v(4, 5.4) : v(2.8, 4);
  const browY = eyeY - v(10, 12.5), browT = v(2.6, 4), browA = v(-0.6, 2);
  const smile = v(-0.8, 3.2);

  const right: P[] = [[100, top], [100 + temple * 0.66, top + 6.5], [100 + temple, 66], [100 + cheek, 92], [100 + cheek - 1.6, 108], [100 + jawW, 129], [100 + chinW + 5, chinY - 6], [100 + chinW * 0.62, chinY - 0.6]];
  const face = curve([...right, [100, chinY + 0.4], ...mir(right.slice(1))], true);
  const jersey = colors[0].toLowerCase() === '#ffffff' ? colors[1] : colors[0];
  const trim = colors[0].toLowerCase() === '#ffffff' ? colors[0] : colors[1];
  const bgA = mixc(jersey, lum(jersey) > 0.6 ? '#2a3340' : '#eef2f6', lum(jersey) > 0.6 ? 0.62 : 0.24);
  const bgB = mixc(bgA, '#0c1118', 0.42);
  const u = `p${id}_`; // Face.tsx lo cambia por uno único en cada dibujo
  const o: string[] = [];
  const add = (d: string, fill: string, extra = '') => o.push(`<path d="${d}" fill="${fill}"${extra ? ` ${extra}` : ''}/>`);
  const ln = (d: string, c: string, w: number, op = 1) => o.push(`<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"${op < 1 ? ` opacity="${op}"` : ''}/>`);
  o.push(`<defs><linearGradient id="${u}g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${bgA}"/><stop offset="1" stop-color="${bgB}"/></linearGradient>`
    + `<linearGradient id="${u}f" gradientUnits="userSpaceOnUse" x1="0" y1="73" x2="0" y2="98"><stop offset="0" stop-color="${hairC}"/><stop offset="1" stop-color="${hairC}" stop-opacity="0"/></linearGradient>`
    + `<linearGradient id="${u}s" gradientUnits="userSpaceOnUse" x1="0" y1="82" x2="0" y2="99"><stop offset="0" stop-color="${hairC}"/><stop offset="1" stop-color="${hairC}" stop-opacity="0"/></linearGradient>`
    + `<clipPath id="${u}c"><rect x="18" y="13" width="164" height="180.4" rx="23"/></clipPath><clipPath id="${u}k"><path d="${face}"/></clipPath></defs>`);
  o.push(`<g clip-path="url(#${u}c)"><rect x="18" y="13" width="164" height="181" fill="url(#${u}g)"/>`);

  /* Pelo por detrás de la cabeza (volumen). */
  const cap = (vol: number, side: number, low: number, bumps = 0, amp = 0): P[] => {
    const pts: P[] = [];
    const n = bumps || 14;
    for (let i = 0; i <= n; i++) {
      const a = Math.PI * (1 + i / n);
      const c = Math.cos(a), s = Math.max(0, -Math.sin(a));
      const k = amp && i % 2 ? amp : 0;
      pts.push([100 + c * (temple + 1 + side + k), 72 - Math.pow(s, 0.86) * (72 - top + vol + k)]);
    }
    return [[100 - temple - side * 0.8 - 0.5, low], ...pts, [100 + temple + side * 0.8 + 0.5, low]];
  };

  /* Cuello, hombros y camiseta de tirantes. */
  const nk = v(21.5, 25);
  add(`M${f1(100 - nk)} 122 C${f1(100 - nk)} 152 ${f1(100 - nk - 1)} 159 ${f1(100 - nk - 12)} 164 C44 171 20 174 8 190 L4 222 L196 222 L192 190 C180 174 156 171 ${f1(100 + nk + 12)} 164 C${f1(100 + nk + 1)} 159 ${f1(100 + nk)} 152 ${f1(100 + nk)} 122Z`, skin);
  add(`M${f1(100 - nk)} 126 L${f1(100 + nk)} 126 L${f1(100 + nk)} 156 C${f1(100 + nk - 8)} 168 ${f1(100 + 6)} 172 ${f1(100 - 4)} 170 C${f1(100 - nk + 10)} 166 ${f1(100 - nk + 2)} 158 ${f1(100 - nk)} 150Z`, sh2, 'opacity="0.8"');
  add('M60 167 C63 182 80 189 100 189 C120 189 137 182 140 167 L160 172 C156 188 158 200 162 224 L38 224 C42 200 44 188 40 172Z', jersey);
  add('M140 167 L160 172 C156 188 158 200 162 224 L128 224 C132 206 140 188 140 167Z', '#000', 'opacity="0.13"');
  ln('M60 167 C63 182 80 189 100 189 C120 189 137 182 140 167', trim, 4);
  ln('M40 172 C44 188 42 200 38 224 M160 172 C156 188 158 200 162 224', trim, 3.4);
  ln('M86 171 Q92 174 96 179 M114 171 Q108 174 104 179', sh1, 2, 0.8);

  if (hair === 'afro') add(curve(cap(15, 7, 82, 22, 2), true), hairC);

  /* Orejas. */
  for (const s of [-1, 1]) {
    const x = (d: number) => f1(100 + s * (cheek + d));
    add(`M${x(-3)} ${f1(eyeY - 5)} C${x(3)} ${f1(eyeY - 10)} ${x(8)} ${f1(eyeY - 5)} ${x(6.6)} ${f1(eyeY + 5)} C${x(5.8)} ${f1(eyeY + 13)} ${x(3)} ${f1(eyeY + 20)} ${x(-3)} ${f1(eyeY + 17)}Z`, s > 0 ? sh1 : skin);
    ln(`M${x(0.5)} ${f1(eyeY - 2)} C${x(4.6)} ${f1(eyeY - 4)} ${x(4.6)} ${f1(eyeY + 4)} ${x(1.4)} ${f1(eyeY + 9)}`, sh2, 1.5, 0.75);
  }
  add(face, skin);

  /* Sombras de la cara: un lado, bajo las cejas y bajo el labio. */
  o.push(`<g clip-path="url(#${u}k)">`);
  add(`M${f1(100 + temple - 7)} 40 C${f1(100 + cheek - 8)} 70 ${f1(100 + cheek - 5)} 92 ${f1(100 + cheek - 11)} 106 C${f1(100 + jawW - 9)} 122 ${f1(100 + chinW)} ${f1(chinY - 12)} ${f1(96)} ${f1(chinY - 3)} L100 165 L150 165 L150 40Z`, sh1, 'opacity="0.75"');
  add(`M${f1(100 - cheek)} 100 C${f1(100 - cheek + 9)} 112 ${f1(100 - jawW + 6)} 126 ${f1(100 - chinW)} ${f1(chinY - 3)} L60 160Z`, sh1, 'opacity="0.4"');
  for (const s of [-1, 1]) add(`M${f1(100 + s * 5.5)} ${f1(browY + 4)} C${f1(100 + s * 12)} ${f1(browY + 1)} ${f1(100 + s * 25)} ${f1(browY + 1)} ${f1(100 + s * 28)} ${f1(eyeY - 1)} C${f1(100 + s * 22)} ${f1(eyeY - 5)} ${f1(100 + s * 11)} ${f1(eyeY - 5)} ${f1(100 + s * 7)} ${f1(eyeY + 3)}Z`, sh1, `opacity="${s > 0 ? 0.8 : 0.6}"`);

  /* Barba: sigue la mandíbula, con patillas y bigote. */
  const jawIn: P[] = [[100 - cheek - 2, 99], [100 - cheek + 5.5, 108], [100 - jawW + 8, noseY + 7.5], [100 - mouthW - 5, noseY + 6.5], [100 - 8, noseY + 5.2], [100, noseY + 6.2], [108, noseY + 5.2], [100 + mouthW + 5, noseY + 6.5], [100 + jawW - 8, noseY + 7.5], [100 + cheek - 5.5, 108], [100 + cheek + 2, 99]];
  const beardD = `${curve(jawIn)}L150 170L50 170Z`;
  if (beard === 'stubble') add(beardD, hairC, `opacity="${tone === 'dark' ? 0.36 : 0.24}"`);
  if (beard === 'short') add(beardD, hairC, 'opacity="0.68"');
  if (beard === 'full') add(beardD, hairC, 'opacity="0.95"');
  if (beard === 'goatee') add(curve([[100 - mouthW - 3.5, mouthY + 1], [100 - mouthW, noseY + 6.5], [100, noseY + 5.6], [100 + mouthW, noseY + 6.5], [100 + mouthW + 3.5, mouthY + 1], [100 + mouthW - 1, chinY - 5], [100, chinY + 3], [100 - mouthW + 1, chinY - 5]], true), hairC, 'opacity="0.78"');
  if (beard !== 'none' && beard !== 'stubble') o.push(`<path d="${curve([[100 - mouthW + 1, mouthY], [100 - 6, mouthY - lipT - 1.6], [100, mouthY - lipT - 1], [106, mouthY - lipT - 1.6], [100 + mouthW - 1, mouthY], [106, mouthY + lipB + 2], [94, mouthY + lipB + 2]], true)}" fill="${sh1}"/>`);

  /* Pelo pegado al cráneo (rapados y degradados). */
  const lineP = (dy: number, corner: number): P[] => [[100 - temple + 3.5, 99], [100 - temple + 4.5, 80], [100 - temple + corner, 69 + dy * 0.6], [100 - 16, 61.5 + dy], [100, 60 + dy], [116, 61.5 + dy], [100 + temple - corner, 69 + dy * 0.6], [100 + temple - 4.5, 80], [100 + temple - 3.5, 99]];
  const skull = (dy: number, corner = 7.5) => `${curve(lineP(dy, corner))}L150 99L150 20L50 20L50 99Z`;
  const hl = v(-2.5, 1.5);
  if (hair === 'buzz') add(skull(hl), `url(#${u}s)`, 'opacity="0.8"');
  if (hair === 'waves') {
    add(skull(hl), `url(#${u}s)`, 'opacity="0.95"');
    for (let i = 0; i < 4; i++) ln(`M${68 + i * 3} ${60 - i * 5} Q100 ${49 - i * 5.4} ${132 - i * 3} ${60 - i * 5}`, hairH, 1.5, 0.7);
  }
  if (hair === 'bald') { add(skull(4, 5), hairC, 'opacity="0.1"'); add('M78 50 Q88 42 101 44 Q92 48 84 57Z', '#fff', `opacity="${tone === 'dark' ? 0.14 : 0.25}"`); }
  if (hair === 'receding') add(`${curve([[100 - temple + 2.5, 92], [100 - temple + 5, 78], [100 - temple + 9, 66], [100 - 19, 48], [100 - 9, 51], [100, 53], [109, 51], [119, 48], [100 + temple - 9, 66], [100 + temple - 5, 78], [100 + temple - 2.5, 92]])}L150 92L150 20L50 20L50 92Z`, hairC, 'opacity="0.72"');
  if (['fade', 'curly', 'twists', 'crop', 'quiff'].includes(hair)) add(skull(hl), `url(#${u}f)`);
  if (['short', 'side', 'wavy', 'afro', 'braids'].includes(hair)) add(skull(hl), `url(#${u}s)`);
  if (age >= 30 && hair !== 'afro') ln('M86 72 Q100 69.5 114 72 M89 78.5 Q100 76.6 111 78.5', sh2, 1.2, 0.4);
  o.push('</g>');

  /* Volumen por encima de la cabeza y flequillos. */
  const dome = (vol: number, side: number, low: number, dy = 0, bumps = 0, amp = 0) => {
    const c = cap(vol, side, low, bumps, amp);
    const inner: P[] = [[100 + temple - 5.5, 76], [100 + temple - 8, 68 + dy * 0.6], [115, 61 + dy], [100, 59.5 + dy], [85, 61 + dy], [100 - temple + 8, 68 + dy * 0.6], [100 - temple + 5.5, 76]];
    return `${curve(c)}${curve(inner, false, false)}Z`;
  };
  if (hair === 'fade') { add(dome(3.5, -0.6, 74, hl), hairC); ln('M80 48 Q90 40.5 104 41', hairH, 2.4, 0.55); }
  if (hair === 'short') { add(dome(5, 0.4, 80, hl), hairC); ln('M76 54 Q85 42 104 40 M88 53 Q95 47 108 46', hairH, 2.2, 0.7); }
  if (hair === 'crop') { add(dome(5.5, 0, 74, hl), hairC); add(`M${f1(100 - temple + 8)} 62 L84 ${f1(67 + hl)} L88 ${f1(63.5 + hl)} L94 ${f1(68 + hl)} L99 ${f1(64 + hl)} L105 ${f1(68 + hl)} L110 ${f1(63.5 + hl)} L116 ${f1(67 + hl)} L${f1(100 + temple - 8)} 62 L100 50Z`, hairC, `stroke="${hairC}" stroke-width="1.5" stroke-linejoin="round"`); ln('M82 50 L86 60 M93 45 L95 58 M106 45 L105 58 M117 50 L114 60', hairH, 1.6, 0.6); }
  if (hair === 'side') {
    add(dome(6, 0.6, 80, hl), hairC);
    add(`M76 56 C78 38 104 30 124 40 C134 46 137 56 136 70 C130 60 118 58 106 59 C94 60 84 64 78 ${f1(66 + hl)}Z`, hairC);
    ln('M79 57 C86 46 104 41 124 47 M84 60 C94 52 110 50 127 55', hairH, 2, 0.75); ln('M77 60 C77 52 80 46 86 41', hairS, 1.6, 0.9);
  }
  if (hair === 'quiff') {
    add(dome(4, 0, 76, hl), hairC);
    add(`M70 66 C64 44 78 27 104 27 C126 27 137 42 131 66 C126 58 118 56 108 58 C96 60 82 56 70 66Z`, hairC);
    ln('M76 54 C80 40 92 33 106 33 M86 55 C91 45 102 39 116 40 M100 55 C106 48 114 46 124 49', hairH, 2, 0.7);
  }
  if (hair === 'wavy') {
    add(curve(cap(8, 4, 98), false) + `L${f1(100 + temple - 4)} 88 C${f1(100 + temple - 6)} 74 120 66 108 57 C104 66 86 70 ${f1(100 - temple + 6)} 74 L${f1(100 - temple + 4)} 90Z`, hairC);
    ln('M104 33 C88 40 78 52 72 70 M110 34 C122 42 130 54 131 72 M96 47 C88 54 84 60 80 66', hairH, 2, 0.65);
  }
  if (hair === 'curly' || hair === 'twists') {
    add(dome(8, -1, 72, hl, 18, 2), hairC);
    const rows = hair === 'curly' ? 34 : 26;
    for (let i = 0; i < rows; i++) {
      const a = Math.PI * (1.04 + 0.92 * r.next()), k = Math.sqrt(r.next());
      const x = 100 + Math.cos(a) * (temple - 3) * k * 1.02, y = 62 + hl * 0.5 + Math.sin(a) * 31 * (0.12 + 0.88 * k);
      if (hair === 'curly') { o.push(`<circle cx="${f1(x)}" cy="${f1(y)}" r="${f1(v(4.4, 6))}" fill="${hairC}"/>`); ln(`M${f1(x - 2.6)} ${f1(y + 0.6)} a2.8 2.8 0 0 1 5 -1.6`, hairH, 1.4, 0.75); }
      else { const dx = (x - 100) * 0.2 + v(-2, 2); ln(`M${f1(x)} ${f1(y)} q${f1(dx * 0.3)} -5 ${f1(dx)} -8.5`, hairC, 6); ln(`M${f1(x - 0.8)} ${f1(y)} q${f1(dx * 0.3)} -4 ${f1(dx)} -7.5`, hairH, 1.3, 0.75); }
    }
  }
  if (hair === 'afro') { add(dome(15, 7, 80, hl, 22, 2), hairC); for (let i = 0; i < 26; i++) { const a = Math.PI * (1 + r.next()), k = Math.sqrt(r.next()); ln(`M${f1(98 + Math.cos(a) * 40 * k)} ${f1(60 + Math.sin(a) * 34 * k)} q2 -2.4 4 0`, hairH, 1.3, 0.6); } }
  if (hair === 'braids') {
    add(dome(2, 0, 80, hl), hairC);
    for (const k of [-0.9, -0.62, -0.32, 0, 0.32, 0.62, 0.9]) ln(`M${f1(100 + k * 27)} ${f1(61 + hl + Math.abs(k) * 7)} Q${f1(100 + k * 25)} 46 ${f1(100 + k * 14)} 35.5`, skin, 1.3, 0.55);
    for (const s of [-1, 1]) for (const k of [0, 1]) { const x = 100 + s * (temple + 1 + k * 4.4); ln(`M${f1(x - s * 3)} 82 Q${f1(x + s * 2.5)} 104 ${f1(x + s)} ${134 - k * 6}`, hairC, 4.6); ln(`M${f1(x - s * 2.6)} 88 Q${f1(x + s * 2.5)} 106 ${f1(x + s)} ${132 - k * 6}`, hairH, 1.2, 0.6); }
  }

  /* Ojos. */
  const iris = tone === 'light' ? r.pick(['#4a3020', '#5b3d24', '#4f6b78', '#5d7050', '#3a271b']) : '#2c1a10';
  for (const s of [-1, 1]) {
    const X = (d: number) => f1(100 + s * (eyeDX + d));
    const inY = eyeY + 1.2, outY = eyeY - tilt * 0.6;
    const lid = `M${X(-eyeW)} ${f1(inY)} C${X(-eyeW * 0.45)} ${f1(eyeY - eyeH * 1.25)} ${X(eyeW * 0.5)} ${f1(eyeY - eyeH * 1.3)} ${X(eyeW)} ${f1(outY)}`;
    const e = `${lid} C${X(eyeW * 0.45)} ${f1(eyeY + eyeH * 0.95)} ${X(-eyeW * 0.4)} ${f1(eyeY + eyeH)} ${X(-eyeW)} ${f1(inY)}Z`;
    const id2 = `${u}e${s > 0 ? 1 : 0}`;
    o.push(`<clipPath id="${id2}"><path d="${e}"/></clipPath>`);
    add(e, tone === 'dark' ? '#ece4dc' : '#f4eee8');
    o.push(`<g clip-path="url(#${id2})"><circle cx="${X(0)}" cy="${f1(eyeY - 0.5)}" r="3.9" fill="${iris}"/><circle cx="${X(0)}" cy="${f1(eyeY - 0.5)}" r="1.8" fill="#0d0706"/><path d="${lid}" fill="none" stroke="#000" stroke-width="3.4" opacity="0.22"/></g><circle cx="${f1(100 + s * eyeDX - 1.3)}" cy="${f1(eyeY - 1.9)}" r="0.9" fill="#fff" opacity="0.9"/>`);
    ln(lid, mixc(line, '#120a08', 0.6), 1.7);
    ln(`M${X(-eyeW * 0.6)} ${f1(eyeY - eyeH * 1.75)} C${X(-1)} ${f1(eyeY - eyeH * 2.15)} ${X(eyeW * 0.6)} ${f1(eyeY - eyeH * 2)} ${X(eyeW + 0.6)} ${f1(outY - 2.2)}`, sh2, 1.1, 0.8);
    ln(`M${X(-eyeW * 0.5)} ${f1(eyeY + eyeH + 1.6)} Q${X(1)} ${f1(eyeY + eyeH + 3.2)} ${X(eyeW * 0.8)} ${f1(eyeY + eyeH + 0.8)}`, sh2, 1.1, age >= 30 ? 0.75 : 0.35);
    /* Ceja: más gruesa por dentro y afinada hacia la sien. */
    const bi = 6.8, bo = 28;
    add(`M${f1(100 + s * bi)} ${f1(browY + 1.6 + browT * 0.45)} C${f1(100 + s * (bi + 5))} ${f1(browY - 1.4 - browT * 0.3)} ${f1(100 + s * (bo - 9))} ${f1(browY - 2.6 - browA)} ${f1(100 + s * bo)} ${f1(browY + 2 - browA * 0.4)} C${f1(100 + s * (bo - 9))} ${f1(browY - 0.4 - browA + browT * 0.5)} ${f1(100 + s * (bi + 6))} ${f1(browY + browT * 0.75)} ${f1(100 + s * bi)} ${f1(browY + 1.6 + browT * 0.45)}Z`, mixc(hairC, '#1a100c', 0.25), `stroke="${mixc(hairC, '#1a100c', 0.25)}" stroke-width="1" stroke-linejoin="round" opacity="0.92"`);
  }

  /* Nariz: plano en sombra, aletas y base. */
  add(`M102.5 ${f1(eyeY - 2)} C103.5 ${f1(noseY - 14)} ${f1(100 + noseW * 0.75)} ${f1(noseY - 7)} ${f1(100 + noseW)} ${f1(noseY - 1)} C${f1(100 + noseW * 0.7)} ${f1(noseY + 3)} 104 ${f1(noseY + 3.4)} 100 ${f1(noseY + 3.4)} C103.6 ${f1(noseY - 1)} 102 ${f1(noseY - 12)} 102.5 ${f1(eyeY - 2)}Z`, sh1);
  ln(`M98.8 ${f1(eyeY + 4)} L98.6 ${f1(noseY - 6)}`, lite, 2.6, 0.55);
  ln(`M${f1(100 - noseW)} ${f1(noseY - 3)} C${f1(100 - noseW - 0.8)} ${f1(noseY + 1.6)} ${f1(100 - noseW * 0.6)} ${f1(noseY + 2)} ${f1(100 - noseW * 0.42)} ${f1(noseY + 1.8)} Q100 ${f1(noseY + 4.6)} ${f1(100 + noseW * 0.42)} ${f1(noseY + 1.8)} C${f1(100 + noseW * 0.6)} ${f1(noseY + 2)} ${f1(100 + noseW + 0.8)} ${f1(noseY + 1.6)} ${f1(100 + noseW)} ${f1(noseY - 3)}`, mixc(sh2, line, 0.45), 1.5, 0.9);

  /* Boca. */
  const lip = mixc(skin, tone === 'dark' ? '#5a2420' : '#b5483f', tone === 'dark' ? 0.42 : 0.4);
  const mc = f1(mouthY - smile * 0.6);
  add(`M${f1(100 - mouthW)} ${mc} C${f1(100 - mouthW * 0.55)} ${f1(mouthY - lipT * 0.8)} ${f1(100 - 4)} ${f1(mouthY - lipT * 1.35)} 100 ${f1(mouthY - lipT * 0.75)} C104 ${f1(mouthY - lipT * 1.35)} ${f1(100 + mouthW * 0.55)} ${f1(mouthY - lipT * 0.8)} ${f1(100 + mouthW)} ${mc} Q100 ${f1(mouthY + smile * 1.1 + 0.6)} ${f1(100 - mouthW)} ${mc}Z`, mixc(lip, deep, 0.22));
  add(`M${f1(100 - mouthW + 1)} ${mc} Q100 ${f1(mouthY + smile * 1.1 + 0.4)} ${f1(100 + mouthW - 1)} ${mc} C${f1(100 + mouthW * 0.55)} ${f1(mouthY + lipB)} ${f1(100 - mouthW * 0.55)} ${f1(mouthY + lipB)} ${f1(100 - mouthW + 1)} ${mc}Z`, lip);
  ln(`M${f1(100 - mouthW)} ${mc} Q100 ${f1(mouthY + smile * 1.1 + 0.6)} ${f1(100 + mouthW)} ${mc}`, line, 1.5);
  if (beard === 'none' || beard === 'stubble') ln(`M${f1(100 - 6)} ${f1(mouthY + lipB + 3.4)} Q100 ${f1(mouthY + lipB + 5)} 106 ${f1(mouthY + lipB + 3.4)}`, sh2, 1.6, 0.55);
  if (age >= 28) ln(`M${f1(100 - noseW - 3)} ${f1(noseY + 1)} Q${f1(100 - mouthW - 3.4)} ${f1(noseY + 6)} ${f1(100 - mouthW - 3)} ${f1(mouthY - 1)} M${f1(100 + noseW + 3)} ${f1(noseY + 1)} Q${f1(100 + mouthW + 3.4)} ${f1(noseY + 6)} ${f1(100 + mouthW + 3)} ${f1(mouthY - 1)}`, sh2, 1.2, 0.5);
  o.push('</g>');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="18 13 164 180.4" width="100%" height="100%">${o.join('')}</svg>`;
}
