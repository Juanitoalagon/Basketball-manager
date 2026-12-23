/**
 * v0.24: «Retrato», estilo de cara propio del juego (por defecto). Dibujo plano y sobrio: cabeza, pelo, barba y
 * camiseta con los colores del club, sin rasgos exagerados. Siempre el mismo para el mismo jugador (semilla = id).
 * La procedencia orienta el tono de piel y el tipo de pelo; la edad pone canas, entradas y barba.
 */
import { Rng } from '../core/rng';

export type Tone = 'light' | 'mid' | 'dark';
const SKINS: Record<Tone, string[]> = {
  light: ['#f3d3b6', '#eac39f', '#e2b48c', '#f0c8a5'],
  mid: ['#c98f63', '#bd8058', '#b0744c', '#d39d70'],
  dark: ['#8a5a3c', '#7a4e33', '#6a422b', '#5a3824'],
};
const HAIR_D = ['#1f1714', '#2b1d17', '#3a271d', '#4a3324'];
const HAIR_L = ['#7a5230', '#9a6a3a', '#b8925a', '#c9a76f'];
const GREY = ['#8f8a86', '#aaa49f', '#c7c2bd'];

function shade(hex: string, k: number): string {
  const n = parseInt(hex.slice(1), 16);
  const f = (v: number) => Math.max(0, Math.min(255, Math.round(k < 0 ? v * (1 + k) : v + (255 - v) * k)));
  return `#${[(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => f(v).toString(16).padStart(2, '0')).join('')}`;
}
const lum = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  return (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
};

export function portraitSvg(id: number, tone: Tone, age: number, colors: [string, string, string], lightHair = false): string {
  const r = new Rng(id * 104729 + 7);
  const skin = r.pick(SKINS[tone]);
  const skinD = shade(skin, -0.16);
  const skinDD = shade(skin, -0.32);
  const greyP = age >= 31 ? Math.min(0.85, (age - 30) * 0.15) : 0;
  const grey = r.chance(greyP);
  const hairC = grey ? GREY[Math.min(2, Math.floor((age - 31) / 3))]! : lightHair && tone === 'light' && r.chance(0.3) ? r.pick(HAIR_L) : r.pick(HAIR_D);
  const bald = age >= 30 && r.chance(Math.min(0.35, (age - 29) * 0.05));
  const kinds = tone === 'dark' ? ['buzz', 'buzz', 'fade', 'curly', 'fade', 'twists'] : tone === 'mid' ? ['buzz', 'fade', 'short', 'curly', 'short'] : ['short', 'short', 'side', 'buzz', 'fade', 'wavy'];
  const hair = bald ? (r.chance(0.5) ? 'bald' : 'receding') : r.pick(kinds);
  const beardP = age <= 18 ? 0 : age <= 20 ? 0.12 : age <= 24 ? 0.45 : 0.6;
  const beard = r.chance(beardP) ? r.pick(['stubble', 'stubble', 'short', 'full', 'goatee']) : 'none';
  const jersey = colors[0].toLowerCase() === '#ffffff' ? colors[1] : colors[0];
  const trim = colors[0].toLowerCase() === '#ffffff' ? colors[0] : colors[1];
  const bg = lum(jersey) > 0.6 ? shade(jersey, -0.55) : shade(jersey, -0.35);
  const bg2 = shade(bg, -0.35);
  const headW = 24 + r.int(0, 3);
  const headH = 30 + r.int(0, 2);
  const cx = 50;
  const cy = 52;
  const jaw = r.int(0, 2); // 0 redonda, 1 cuadrada, 2 afilada
  const eyeY = cy + 1;
  const eyeDX = 10 + r.int(0, 1);
  const browY = eyeY - 6 - r.int(0, 1);
  const brow = grey ? shade(hairC, -0.2) : shade(hairC, -0.1);
  const uid = `p${id}`;
  // Cara: elipse con mandíbula según el tipo.
  const top = cy - headH;
  const bottom = cy + headH;
  const face = jaw === 1
    ? `M${cx - headW} ${cy - 6} Q${cx - headW} ${top} ${cx} ${top} Q${cx + headW} ${top} ${cx + headW} ${cy - 6} L${cx + headW - 2} ${cy + 18} Q${cx + headW - 6} ${bottom} ${cx} ${bottom} Q${cx - headW + 6} ${bottom} ${cx - headW + 2} ${cy + 18} Z`
    : jaw === 2
      ? `M${cx - headW} ${cy - 6} Q${cx - headW} ${top} ${cx} ${top} Q${cx + headW} ${top} ${cx + headW} ${cy - 6} Q${cx + headW} ${cy + 20} ${cx} ${bottom} Q${cx - headW} ${cy + 20} ${cx - headW} ${cy - 6} Z`
      : `M${cx - headW} ${cy - 4} Q${cx - headW} ${top} ${cx} ${top} Q${cx + headW} ${top} ${cx + headW} ${cy - 4} Q${cx + headW} ${bottom} ${cx} ${bottom} Q${cx - headW} ${bottom} ${cx - headW} ${cy - 4} Z`;
  const parts: string[] = [];
  parts.push(`<defs><linearGradient id="${uid}g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${bg}"/><stop offset="1" stop-color="${bg2}"/></linearGradient><clipPath id="${uid}c"><rect width="100" height="110" rx="14"/></clipPath></defs>`);
  parts.push(`<g clip-path="url(#${uid}c)"><rect width="100" height="110" fill="url(#${uid}g)"/>`);
  // Pelo de detrás (rizado alto) para que asome por los lados.
  // Cuello y hombros con la camiseta.
  const sh = Math.min(100, bottom + 8);
  parts.push(`<path d="M${cx - 10} ${bottom - 10} L${cx - 10} ${sh + 6} L${cx + 10} ${sh + 6} L${cx + 10} ${bottom - 10} Z" fill="${skinD}"/>`);
  parts.push(`<path d="M2 112 Q4 ${sh + 4} ${cx - 22} ${sh + 1} L${cx - 9} ${sh - 1} Q${cx} ${sh + 10} ${cx + 9} ${sh - 1} L${cx + 22} ${sh + 1} Q96 ${sh + 4} 98 112 Z" fill="${jersey}"/>`);
  parts.push(`<path d="M${cx - 9} ${sh - 1} Q${cx} ${sh + 10} ${cx + 9} ${sh - 1}" fill="none" stroke="${trim}" stroke-width="2.4" stroke-linecap="round"/>`);
  parts.push(`<path d="M${cx - 23} ${sh + 1} Q${cx - 27} ${sh + 10} ${cx - 26} 112 M${cx + 23} ${sh + 1} Q${cx + 27} ${sh + 10} ${cx + 26} 112" fill="none" stroke="${trim}" stroke-width="2" opacity="0.85"/>`);
  // Orejas y cara.
  parts.push(`<ellipse cx="${cx - headW + 1}" cy="${eyeY + 3}" rx="4" ry="6" fill="${skinD}"/><ellipse cx="${cx + headW - 1}" cy="${eyeY + 3}" rx="4" ry="6" fill="${skinD}"/>`);
  parts.push(`<path d="${face}" fill="${skin}"/>`);
  // Barba (debajo de la boca).
  const jawPath = `M${cx - headW + 1} ${cy + 2} Q${cx - headW + 2} ${bottom} ${cx} ${bottom + 1} Q${cx + headW - 2} ${bottom} ${cx + headW - 1} ${cy + 2} Q${cx + headW - 6} ${cy + 22} ${cx} ${cy + 22} Q${cx - headW + 6} ${cy + 22} ${cx - headW + 1} ${cy + 2} Z`;
  if (beard === 'stubble') parts.push(`<path d="${jawPath}" fill="${hairC}" opacity="0.22"/>`);
  if (beard === 'short') parts.push(`<path d="${jawPath}" fill="${hairC}" opacity="0.75"/>`);
  if (beard === 'full') parts.push(`<path d="M${cx - headW} ${cy - 2} Q${cx - headW + 1} ${bottom + 3} ${cx} ${bottom + 4} Q${cx + headW - 1} ${bottom + 3} ${cx + headW} ${cy - 2} Q${cx + headW - 6} ${cy + 20} ${cx} ${cy + 20} Q${cx - headW + 6} ${cy + 20} ${cx - headW} ${cy - 2} Z" fill="${hairC}"/>`);
  if (beard === 'goatee') parts.push(`<ellipse cx="${cx}" cy="${bottom - 4}" rx="4.5" ry="4" fill="${hairC}" opacity="0.8"/>`);
  if (beard === 'full' || beard === 'short' || beard === 'goatee') parts.push(`<path d="M${cx - 9} ${cy + 17} Q${cx} ${cy + 13} ${cx + 9} ${cy + 17}" fill="none" stroke="${hairC}" stroke-width="3" stroke-linecap="round" opacity="0.9"/>`);
  // Ojos, cejas, nariz y boca.
  for (const s of [-1, 1]) {
    const x = cx + s * eyeDX;
    parts.push(`<ellipse cx="${x}" cy="${eyeY}" rx="3.4" ry="2.4" fill="#fff" opacity="0.92"/><circle cx="${x}" cy="${eyeY + 0.2}" r="1.9" fill="#2a1d17"/><circle cx="${x + 0.7}" cy="${eyeY - 0.5}" r="0.55" fill="#fff"/>`);
    parts.push(`<path d="M${x - 5} ${browY + (s < 0 ? 0.6 : 0)} Q${x} ${browY - 2} ${x + 5} ${browY + (s > 0 ? 0.6 : 0)}" fill="none" stroke="${brow}" stroke-width="2.2" stroke-linecap="round"/>`);
  }
  parts.push(`<path d="M${cx - 1} ${eyeY + 3} Q${cx - 3} ${eyeY + 11} ${cx - 4} ${eyeY + 12} Q${cx} ${eyeY + 14} ${cx + 4} ${eyeY + 12}" fill="none" stroke="${skinDD}" stroke-width="1.5" stroke-linecap="round" opacity="0.7"/>`);
  const smile = r.int(0, 2);
  parts.push(`<path d="M${cx - 6} ${cy + 18} Q${cx} ${cy + 18 + smile * 1.5} ${cx + 6} ${cy + 18}" fill="none" stroke="${shade(skin, -0.45)}" stroke-width="1.8" stroke-linecap="round"/>`);
  // Pelo.
  const capTop = top - 2;
  if (hair === 'buzz') parts.push(`<path d="M${cx - headW + 0.5} ${cy - 8} Q${cx - headW + 0.5} ${top + 0.5} ${cx} ${top + 0.5} Q${cx + headW - 0.5} ${top + 0.5} ${cx + headW - 0.5} ${cy - 8} Q${cx + headW - 4} ${top + 9} ${cx} ${top + 8} Q${cx - headW + 4} ${top + 9} ${cx - headW + 0.5} ${cy - 8} Z" fill="${hairC}" opacity="0.72"/>`);
  if (hair === 'fade') parts.push(`<path d="M${cx - headW + 3} ${cy - 12} Q${cx - headW + 1} ${capTop - 3} ${cx} ${capTop - 4} Q${cx + headW - 1} ${capTop - 3} ${cx + headW - 3} ${cy - 12} Q${cx + headW - 6} ${top + 8} ${cx} ${top + 8} Q${cx - headW + 6} ${top + 8} ${cx - headW + 3} ${cy - 12} Z" fill="${hairC}"/><path d="M${cx - headW + 1} ${cy - 4} L${cx - headW + 3} ${cy - 13} M${cx + headW - 1} ${cy - 4} L${cx + headW - 3} ${cy - 13}" stroke="${hairC}" stroke-width="3" opacity="0.35"/>`);
  if (hair === 'short' || hair === 'side' || hair === 'wavy') {
    // Casquete por encima de la cabeza y flequillo sobre la frente (recto, de lado u ondulado).
    const L = cx - headW - 1;
    const R = cx + headW + 1;
    const fringe = hair === 'side'
      ? `Q${cx + 12} ${top + 3} ${cx + 2} ${top + 9} Q${cx - 10} ${top + 13} ${cx - headW + 3} ${top + 14}`
      : hair === 'wavy'
        ? `Q${cx + 14} ${top + 14} ${cx + 6} ${top + 10} Q${cx} ${top + 14} ${cx - 6} ${top + 10} Q${cx - 14} ${top + 14} ${cx - headW + 3} ${top + 13}`
        : `Q${cx + 8} ${top + 12} ${cx} ${top + 10} Q${cx - 8} ${top + 12} ${cx - headW + 3} ${top + 13}`;
    parts.push(`<path d="M${L} ${cy - 6} Q${L - 1} ${capTop - 5} ${cx} ${capTop - 6} Q${R + 1} ${capTop - 5} ${R} ${cy - 6} L${cx + headW - 2} ${cy - 8} Q${cx + headW - 3} ${top + 12} ${cx + headW - 8} ${top + 11} ${fringe} Q${cx - headW + 2} ${cy - 12} ${cx - headW + 2} ${cy - 8} Z" fill="${hairC}"/>`);
  }
  if (hair === 'curly' || hair === 'twists') {
    const bumps: string[] = [];
    for (let i = 0; i < 9; i++) {
      const a = Math.PI * (1.05 + (i / 8) * 0.9);
      const x = cx + Math.cos(a) * (headW + 1);
      const y = cy - 6 + Math.sin(a) * (headH + 4);
      bumps.push(`<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${hair === 'twists' ? 5.5 : 7}" fill="${hairC}"/>`);
    }
    parts.push(`<path d="M${cx - headW} ${cy - 8} Q${cx - headW} ${capTop - 6} ${cx} ${capTop - 6} Q${cx + headW} ${capTop - 6} ${cx + headW} ${cy - 8} Q${cx} ${top + 6} ${cx - headW} ${cy - 8} Z" fill="${hairC}"/>${bumps.join('')}`);
  }
  if (hair === 'high') parts.push(`<path d="M${cx - headW} ${cy - 8} L${cx - headW + 1} ${top - 6} Q${cx - headW + 2} ${top - 12} ${cx - headW + 9} ${top - 12} L${cx + headW - 9} ${top - 12} Q${cx + headW - 2} ${top - 12} ${cx + headW - 1} ${top - 6} L${cx + headW} ${cy - 8} Q${cx + headW - 4} ${top + 8} ${cx} ${top + 7} Q${cx - headW + 4} ${top + 8} ${cx - headW} ${cy - 8} Z" fill="${hairC}"/>`);
  if (hair === 'receding') parts.push(`<path d="M${cx - headW + 1} ${cy - 6} Q${cx - headW - 1} ${top + 4} ${cx - 12} ${top + 3} Q${cx - 8} ${top + 12} ${cx - headW + 4} ${cy - 8} Z M${cx + headW - 1} ${cy - 6} Q${cx + headW + 1} ${top + 4} ${cx + 12} ${top + 3} Q${cx + 8} ${top + 12} ${cx + headW - 4} ${cy - 8} Z" fill="${hairC}" opacity="0.9"/>`);
  if (hair === 'bald') parts.push(`<path d="M${cx - headW + 1} ${cy - 2} L${cx - headW + 2} ${cy - 10} M${cx + headW - 1} ${cy - 2} L${cx + headW - 2} ${cy - 10}" stroke="${hairC}" stroke-width="3" opacity="0.4"/><ellipse cx="${cx - 8}" cy="${top + 9}" rx="7" ry="3" fill="#fff" opacity="0.12"/>`);
  parts.push('</g>');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 110" width="100%" height="100%">${parts.join('')}</svg>`;
}
