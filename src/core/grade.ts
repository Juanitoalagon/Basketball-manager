/**
 * v0.33: nota de un jugador en un partido, de 1 a 10. No es la valoración: junta tres cosas y tiene en cuenta los
 * minutos, el puesto y (a medias) su nivel, para que un especialista defensivo o un base que reparte también puedan
 * sacar buena nota.
 *
 *   Ataque  = pts − 0,9·tiros fallados − 0,6·libres fallados + 1,2·ast + 0,8·reb. of. − 1,1·pérdidas + 0,4·faltas recibidas − 0,3·tapones recibidos
 *   Defensa = 1,5·robos + 1,2·tapones + 0,4·reb. def. − 0,5·faltas + 2·(47 % de los tiros que defiende − los que le meten)
 *   Equipo  = +/- con él en pista − la mitad de lo que le tocaría por el resultado
 *
 * Cada parte se compara con lo normal en su puesto y sus minutos y se divide por su dispersión (medido en 48.600
 * actuaciones de una partida real). Base = 6 + 1,6 · (0,55·ataque + 0,3·defensa + 0,25·equipo) · min/(min + 4).
 * Con menos de 5 minutos no hay nota.
 *
 * v0.43: la escala se leía mal: la mitad de los partidos quedaban por debajo de 5,9 y una estrella hacía 6,8 de media. Ahora un
 * partido normal es un 6,6, lo bueno suma más (×1,15) y lo malo resta algo menos (×0,9); y de lo que «le toca» por su media solo
 * se descuenta un tercio (antes, la mitad).
 */
export interface GradeLine { sec: number; pts: number; fgm2: number; fga2: number; fgm3: number; fga3: number; ftm: number; fta: number; orb: number; drb: number; ast: number; stl: number; blk: number; tov: number; pf: number; fd: number; blka: number; pm: number; dfga: number; dfgm: number }
export interface Grade { total: number; off: number; def: number; team: number }

const OFF: Record<string, number> = { PG: 0.4725, SG: 0.423, SF: 0.392, PF: 0.353, C: 0.31 };
const DEF: Record<string, number> = { PG: 0.072, SG: 0.076, SF: 0.063, PF: 0.059, C: 0.056 };
const LG_OPP = 0.47;
const cl = (x: number) => Math.round(Math.max(1, Math.min(10, x)) * 10) / 10;
/** La nota de un partido normal. */
export const GRADE_MID = 6.6;
/** De la base (6 = normal) a la nota que se enseña, y al revés. */
export const fromBase = (b: number) => GRADE_MID + (b - 6) * (b >= 6 ? 1.15 : 0.9);
export const toBase = (g: number) => 6 + (g - GRADE_MID) / (g >= GRADE_MID ? 1.15 : 0.9);

/** margin = puntos de su equipo − puntos del rival al final. */
export function gameGrade(l: GradeLine, ovr: number, pos1: string, margin: number): Grade | null {
  const min = l.sec / 60;
  if (min < 5) return null;
  const off = l.pts - 0.9 * (l.fga2 + l.fga3 - l.fgm2 - l.fgm3) - 0.6 * (l.fta - l.ftm) + 1.2 * l.ast + 0.8 * l.orb - 1.1 * l.tov + 0.4 * l.fd - 0.3 * l.blka;
  const def = 1.5 * l.stl + 1.2 * l.blk + 0.4 * l.drb - 0.5 * l.pf + 2 * (LG_OPP * l.dfga - l.dfgm);
  const team = l.pm - (0.5 * margin * min) / 40;
  const s = Math.sqrt(min);
  // Solo un tercio de lo que se esperaría por su media: jugando a su nivel, un jugador mejor saca más nota.
  const zo = (off - (OFF[pos1] ?? 0.39) * min - 0.0043 * (ovr - 70) * min) / (1.3 * s);
  const zd = (def - (DEF[pos1] ?? 0.063) * min - 0.0017 * (ovr - 70) * min) / (0.73 * s);
  const zt = team / (2.1 * s);
  return { total: cl(fromBase(6 + 1.6 * (0.55 * zo + 0.3 * zd + 0.25 * zt) * (min / (min + 4)))), off: cl(fromBase(6 + 1.2 * zo)), def: cl(fromBase(6 + 1.2 * zd)), team: cl(fromBase(6 + 1.2 * zt)) };
}
/** Media de varias notas (ponderada por minutos). */
export function avgGrade(gs: { g: Grade | null; sec: number }[]): (Grade & { n: number }) | null {
  const xs = gs.filter((x): x is { g: Grade; sec: number } => x.g !== null);
  const w = xs.reduce((a, x) => a + x.sec, 0);
  if (!w) return null;
  const m = (k: keyof Grade) => Math.round((xs.reduce((a, x) => a + x.g[k] * x.sec, 0) / w) * 10) / 10;
  return { total: m('total'), off: m('off'), def: m('def'), team: m('team'), n: xs.length };
}
