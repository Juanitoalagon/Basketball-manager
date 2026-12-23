/**
 * v0.33: aspecto «Despacho». Modo (como el móvil, oscuro o claro) y color de los botones (fijo o el de tu club).
 * El color elegido se ajusta para que se lea: el texto del botón va en negro o blanco, lo que más contraste dé, y
 * cuando se usa como texto se aclara u oscurece hasta 4,5:1 sobre los paneles.
 */
export const ACCENTS: { key: string; label: string; hex: string }[] = [
  { key: 'teal', label: 'Verde azulado', hex: '#17a394' },
  { key: 'azul', label: 'Azul', hex: '#3f82dc' },
  { key: 'naranja', label: 'Naranja', hex: '#e07b34' },
  { key: 'rojo', label: 'Rojo', hex: '#d2484c' },
  { key: 'morado', label: 'Morado', hex: '#8a67d6' },
  { key: 'amarillo', label: 'Amarillo', hex: '#d9b44a' },
];
type RGB = [number, number, number];
const parse = (h: string): RGB => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as RGB;
const hex = (c: RGB) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
const mix = (a: RGB, b: RGB, t: number): RGB => a.map((v, i) => v + (b[i]! - v) * t) as RGB;
const lum = (c: RGB) => {
  const [r, g, b] = c.map((v) => { const x = v / 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }) as RGB;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export const contrast = (a: string, b: string) => {
  const x = lum(parse(a));
  const y = lum(parse(b));
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};
/** Lleva un color hacia blanco (oscuro) o negro (claro) hasta que contraste lo pedido con el fondo. */
function readable(c: string, bg: string, dark: boolean, min: number): string {
  for (let t = 0; t <= 1; t += 0.04) {
    const x = hex(mix(parse(c), dark ? [255, 255, 255] : [0, 0, 0], t));
    if (contrast(x, bg) >= min) return x;
  }
  return dark ? '#ffffff' : '#000000';
}
/** Del club, el primer color que no sea casi blanco, casi negro ni gris; si no hay, el primero. */
export function clubAccent(colors: string | null | undefined): string | null {
  let xs: string[] = [];
  try { xs = (JSON.parse(colors ?? '[]') as string[]).filter((c) => /^#[0-9a-f]{6}$/i.test(c)); } catch { return null; }
  const vivid = xs.find((c) => { const p = parse(c); return Math.max(...p) - Math.min(...p) > 45; });
  return vivid ?? xs[0] ?? null;
}
export function accentVars(base: string, dark: boolean): Record<string, string> {
  const card = dark ? '#2a2b31' : '#ffffff';
  const fill = readable(base, card, dark, 2.6);
  const on = contrast(fill, '#0b0f12') >= contrast(fill, '#ffffff') ? '#0b0f12' : '#ffffff';
  return {
    '--accent': fill,
    '--on-accent': on,
    '--accent-ink': readable(base, dark ? '#33353c' : '#f0f1f4', dark, 4.6),
    '--me': hex(mix(parse(card), parse(fill), dark ? 0.3 : 0.16)),
  };
}
export const lookGet = (k: 'theme' | 'accent') => { try { return localStorage.getItem(`ui.${k}`) ?? (k === 'theme' ? 'dark' : 'teal'); } catch { return k === 'theme' ? 'dark' : 'teal'; } };
let club: string | null = null;
const lightQuery = typeof window !== 'undefined' && 'matchMedia' in window ? window.matchMedia('(prefers-color-scheme: light)') : null;
export function applyLook(clubColors?: string | null): void {
  if (clubColors !== undefined) club = clubAccent(clubColors);
  const th = lookGet('theme');
  const light = th === 'light' || (th === 'auto' && !!lightQuery?.matches);
  const root = document.documentElement;
  root.setAttribute('data-theme', light ? 'light' : 'dark');
  const a = lookGet('accent');
  const base = a === 'club' ? club ?? ACCENTS[0]!.hex : ACCENTS.find((x) => x.key === a)?.hex ?? ACCENTS[0]!.hex;
  for (const [k, v] of Object.entries(accentVars(base, !light))) root.style.setProperty(k, v);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', light ? '#ffffff' : '#17181b');
}
export function setLook(k: 'theme' | 'accent', v: string): void {
  try { localStorage.setItem(`ui.${k}`, v); } catch { /* sin almacenamiento: solo para esta sesión */ }
  applyLook();
}
lightQuery?.addEventListener?.('change', () => applyLook());
