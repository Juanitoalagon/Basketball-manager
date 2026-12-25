/** Colores de los dos equipos para dibujarlos en la pista. */
import { parseColors } from './Face';

export function hexDist(a: string, b: string) {
  const p = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) || 0);
  const [x, y] = [p(a), p(b)];
  return Math.hypot(x[0]! - y[0]!, x[1]! - y[1]!, x[2]! - y[2]!);
}
/** Color de cada equipo en la pista: el principal, salvo que se parezcan demasiado. */
export function teamInk(home: string | null, away: string | null): [string, string] {
  const h = parseColors(home);
  const a = parseColors(away);
  // v0.13: un color que se lea sobre el fondo oscuro (contraste ≥ 3) sin llegar a casi blanco.
  // Si ninguno de los del club sirve, se aclara el principal mezclándolo con blanco.
  const lin = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  const rgb = (c: string) => [1, 3, 5].map((i) => (parseInt(c.slice(i, i + 2), 16) || 0) / 255) as [number, number, number];
  const lum = (c: string) => { const [r, g, b] = rgb(c).map(lin) as [number, number, number]; return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const ok = (c: string) => /^#[0-9a-f]{6}$/i.test(c) && lum(c) >= 0.15 && lum(c) <= 0.8;
  const lighten = (c: string) => {
    if (!/^#[0-9a-f]{6}$/i.test(c)) return '#8a96a8';
    for (let t = 0.1; t <= 0.9; t += 0.1) {
      const m = '#' + rgb(c).map((v) => Math.round((v + (1 - v) * t) * 255).toString(16).padStart(2, '0')).join('');
      if (ok(m)) return m;
    }
    return '#8a96a8';
  };
  const pick = (c: [string, string, string]) => c.find(ok) ?? lighten(c[0]);
  const hc = pick(h);
  let ac = pick(a);
  if (hexDist(hc, ac) < 120) ac = [a[1], a[2], a[0]].find((x) => ok(x) && hexDist(hc, x) >= 120) ?? (hexDist(hc, '#4aa3e8') >= 120 ? '#4aa3e8' : '#e8772e');
  return [hc, ac];
}
