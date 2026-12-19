/** «Óscar Crespo Reyes» → «Ó. Crespo»; «Rokas Petrauskas» → «R. Petrauskas». Para tablas estrechas. */
export function shortName(name: string): string {
  const p = name.trim().split(/\s+/);
  if (p.length < 2) return name;
  if (p.length === 2) return `${p[0]![0]}. ${p[1]}`;
  // v0.32: las partículas van con el apellido: «Kjel De Graaf» → «K. De Graaf», «Ruud van der Berg» → «R. van der Berg».
  let k = 1;
  while (k < p.length - 1 && PARTICLES.has(p[k]!.toLowerCase())) k++;
  return `${p[0]![0]}. ${p.slice(1, k + 1).join(' ')}`;
}
/** v0.32: solo el apellido (con sus partículas): «Kjel De Graaf» → «De Graaf». */
export const surnameOf = (name: string) => { const s = shortName(name); return s.includes('. ') ? s.slice(s.indexOf('. ') + 2) : s; };
const PARTICLES = new Set(['de', 'del', 'della', 'dei', 'des', 'da', 'das', 'do', 'dos', 'di', 'du', 'van', 'von', 'der', 'den', 'ter', 'ten', 'la', 'le', 'el', 'al', 'ben', 'bin', 'mac', 'st.', 'st', 'af', 'zu']);
