/**
 * Plan de minutos del entrenador (v0.14).
 *
 * Antes los minutos automáticos salían de una plantilla fija por orden de media (30, 28, 27…). Ahora cada
 * jugador tiene un «valor para la rotación» en cada puesto, y el entrenador reparte los 200 minutos del partido
 * (40 por puesto) minuto a minuto: cada minuto va al jugador y puesto que más aporta en ese momento, y cada minuto
 * que ya juega un jugador le resta valor (se cansa, baja su rendimiento). Así:
 *  - Un equipo con una estrella clara y un banquillo flojo juega corto; uno muy igualado reparte mucho.
 *  - Quien está en buena forma o hace mejor al equipo (±) gana minutos; quien está mal, los pierde.
 *  - Cada puesto necesita sus 40 minutos: tres buenos pívots no juegan los tres 30 minutos.
 *  - Los papeles elegidos a mano (estrella, titular…) fijan sus minutos y el resto se reparte igual.
 *
 * Valor en un puesto = media en ese puesto + 0,7 · (media − 60) − penalización por no ser su puesto
 *                      + 0,6 · forma + impacto (±/40 respecto al equipo · 0,3, tope ±3) − 10 · cansancio acumulado.
 * Coste de cada minuto ya jugado = 1 punto (y 3 más por minuto por encima de su tope físico, de 25 a 32 según la
 * resistencia: 28 + 0,2 · (resistencia − 60), menos 6 si llega reventado). Entrar en la rotación cuesta 10 puntos de una vez: los entrenadores juegan con 9 o 10, y el 11.º y
 * el 12.º solo salen si hace falta o en la basura.
 */
import { type Attrs, type Pos, POSITIONS, naturalPenalty, overallAt } from './attributes';

export type Role = 'rot' | 'estrella' | 'titular' | 'sexto' | 'rotacion' | 'espec' | 'poco' | 'fuera';
export const ROLES: Record<Role, { label: string; min: number | null; hint: string }> = {
  rot: { label: 'Automático', min: null, hint: 'El entrenador decide según su nivel, su forma y lo que aporta' },
  estrella: { label: 'Estrella', min: 32, hint: 'Unos 32 minutos y los balones importantes' },
  titular: { label: 'Titular', min: 27, hint: 'Unos 27 minutos' },
  sexto: { label: 'Sexto hombre', min: 23, hint: 'El primero en salir del banquillo, unos 23 minutos' },
  rotacion: { label: 'Rotación', min: 17, hint: 'Unos 17 minutos' },
  espec: { label: 'Especialista', min: 10, hint: 'Unos 10 minutos en momentos concretos' },
  poco: { label: 'Pocos minutos', min: 4, hint: 'Solo si hace falta o en la basura' },
  fuera: { label: 'No juega', min: 0, hint: 'Solo si no queda nadie' },
};

export const ROT = {
  qualityK: 0.7,
  formK: 0.6,
  impactK: 0.3,
  impactCap: 3,
  fatigueK: 10,
  /** Puntos de valor que cuesta cada minuto ya asignado. */
  costK: 1.0,
  /** Coste extra por minuto por encima de su tope físico. */
  overK: 3,
  /** Coste de entrar en la rotación (el primer minuto): los entrenadores juegan con 9-10, no con 12. */
  entryK: 10,
};

export interface RotPlayer {
  id: number;
  /** Media en cada puesto (PG, SG, SF, PF, C). */
  atPos: number[];
  /** Penalización por puesto no natural (0 su puesto, 1 el segundo, 12/24/36 según la distancia). */
  nat: number[];
  /** Estado de forma (−10 a 10; 0 normal). */
  form?: number;
  /** ±/40 respecto al equipo, ya suavizado por los minutos jugados. */
  impact?: number;
  /** Cansancio acumulado (0 fresco, 1 reventado). */
  fatigue?: number;
  /** Resistencia (atributo). */
  sta?: number;
  role?: Role;
}

export interface RotPlan {
  /** Minutos previstos. */
  min: number;
  /** Minutos previstos en cada puesto. */
  byPos: number[];
  /** Papel elegido a mano (sus minutos no los decide el entrenador). */
  explicit: boolean;
  /** Valor en su mejor puesto y de dónde sale. */
  value: number;
  parts: { quality: number; form: number; impact: number; fatigue: number };
  /** Tope físico de minutos. */
  cap: number;
}

const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));

export function physCap(sta: number | undefined, fatigue: number | undefined): number {
  return clamp(28 + ((sta ?? 60) - 60) * 0.2, 25, 32) - 6 * (fatigue ?? 0);
}

/** Valor para la rotación en cada puesto y su desglose (el del mejor puesto). */
export function rotValues(p: RotPlayer): { v: number[]; parts: RotPlan['parts'] } {
  const form = ROT.formK * (p.form ?? 0);
  const impact = clamp(ROT.impactK * (p.impact ?? 0), -ROT.impactCap, ROT.impactCap);
  const fatigue = -ROT.fatigueK * (p.fatigue ?? 0);
  const v = p.atPos.map((q, i) => q + ROT.qualityK * (q - 60) - p.nat[i]! + form + impact + fatigue);
  const best = v.indexOf(Math.max(...v));
  const q = p.atPos[best]!;
  return { v, parts: { quality: q + ROT.qualityK * (q - 60) - p.nat[best]!, form, impact, fatigue } };
}

/**
 * Reparte los 200 minutos. Primero los papeles elegidos (en sus puestos naturales); el resto, minuto a minuto
 * al jugador y puesto que más aporta en ese momento.
 */
export function planRotation(players: RotPlayer[]): Map<number, RotPlan> {
  const out = new Map<number, RotPlan>();
  const cap = [40, 40, 40, 40, 40];
  const vals = players.map((p) => rotValues(p));
  const caps = players.map((p) => physCap(p.sta, p.fatigue));
  const mins = players.map(() => [0, 0, 0, 0, 0]);
  const tot = players.map(() => 0);
  // 1. Papeles elegidos: sus minutos, en sus mejores puestos (sin pasar de 40 por puesto).
  const fixed = players.map((p) => (p.role ? ROLES[p.role]?.min ?? null : null));
  const fixedSum = fixed.reduce<number>((a, m) => a + (m ?? 0), 0);
  const kFix = fixedSum > 200 ? 200 / fixedSum : 1;
  players
    .map((p, i) => ({ p, i }))
    .filter(({ i }) => (fixed[i] ?? 0) > 0)
    .sort((a, b) => fixed[b.i]! - fixed[a.i]!)
    .forEach(({ i }) => {
      let left = fixed[i]! * kFix;
      const order = POSITIONS.map((_, k) => k).filter((k) => players[i]!.nat[k]! <= 12).sort((a, b) => vals[i]!.v[b]! - vals[i]!.v[a]!);
      for (const k of order) {
        const take = Math.min(left, cap[k]!);
        mins[i]![k]! += take;
        cap[k]! -= take;
        tot[i]! += take;
        left -= take;
        if (left <= 0) break;
      }
    });
  // 2. El resto, minuto a minuto entre los automáticos.
  const auto = players.map((_, i) => i).filter((i) => fixed[i] === null);
  let left = cap.reduce((a, b) => a + b, 0);
  while (left > 0.001 && auto.length) {
    let best = -Infinity;
    let bi = -1;
    let bk = -1;
    for (const i of auto) {
      const cost = ROT.costK * tot[i]! + ROT.overK * Math.max(0, tot[i]! - caps[i]!) + (tot[i]! < 0.5 ? ROT.entryK : 0);
      for (let k = 0; k < 5; k++) {
        if (cap[k]! <= 0.001) continue;
        const m = vals[i]!.v[k]! - cost;
        if (m > best) { best = m; bi = i; bk = k; }
      }
    }
    if (bi < 0) break;
    const step = Math.min(1, cap[bk]!);
    mins[bi]![bk]! += step;
    tot[bi]! += step;
    cap[bk]! -= step;
    left -= step;
  }
  players.forEach((p, i) => {
    const v = vals[i]!;
    out.set(p.id, { min: tot[i]!, byPos: mins[i]!, explicit: fixed[i] !== null, value: Math.max(...v.v), parts: v.parts, cap: caps[i]! });
  });
  return out;
}

/** Jugador del motor (o de la ficha) a jugador de la rotación. */
export function rotPlayerOf(p: { id: number; pos1: Pos; pos2: Pos | null; height_cm: number; attrs: Attrs; form?: number; impact?: number; fatigue?: number }, role?: Role): RotPlayer {
  return {
    id: p.id,
    atPos: POSITIONS.map((s) => overallAt(p.attrs, p, s)),
    nat: POSITIONS.map((s) => naturalPenalty(p, s)),
    form: p.form,
    impact: p.impact,
    fatigue: p.fatigue,
    sta: p.attrs.sta,
    role,
  };
}

/** Texto corto de la forma. */
export function formLabel(f: number): string {
  return f >= 5 ? 'En racha' : f >= 2 ? 'Buena forma' : f <= -5 ? 'Muy mal' : f <= -2 ? 'Bajo de forma' : 'Normal';
}

/**
 * Forma tras un partido: su valoración (VAL) frente a la que se espera de su media en esos minutos.
 * Esperada por minuto = 0,48 + 0,02 · (media − 63). El partido pesa según los minutos (con 25 minutos, un 21 %).
 */
export function nextForm(form: number, pir: number, minutes: number, ovr: number): number {
  if (minutes < 3) return form * 0.95;
  const exp = (0.48 + 0.02 * (ovr - 63)) * minutes;
  const g = clamp(((pir - exp) / Math.max(10, minutes)) * 20, -10, 10);
  const w = 0.3 * (minutes / (minutes + 10));
  return Math.round(clamp(form * (1 - w) + g * w, -10, 10) * 100) / 100;
}

/** VAL (valoración ACB) de una línea de boxscore del motor (orden de BOX_FIELDS). */
export function pirOf(b: number[]): number {
  // sec, pts, fgm2, fga2, fgm3, fga3, ftm, fta, orb, drb, ast, stl, blk, tov, pf, fd, blka …
  return b[1]! + b[8]! + b[9]! + b[10]! + b[11]! + b[12]! + b[15]! - (b[3]! + b[5]! - b[2]! - b[4]!) - (b[7]! - b[6]!) - b[13]! - b[14]! - b[16]!;
}

/** Charlas con un jugador sobre su papel (v0.14; la lógica, en promises.ts). */
export type TalkKind = 'papel' | 'confianza' | 'exigir';
export const TALKS: Record<TalkKind, { label: string; hint: string }> = {
  papel: { label: 'Explicarle su papel', hint: 'Le cuentas cuántos minutos va a jugar y por qué. Lo acepta mejor si de verdad no está rindiendo o si otros lo hacen mejor' },
  confianza: { label: 'Darle confianza', hint: 'Le dices que cuentas con él. Sube la moral, sobre todo si está bajo de forma o desanimado' },
  exigir: { label: 'Exigirle más', hint: 'Le pides más en los entrenamientos y en los partidos. Si está mal puede reaccionar; si está bien, no lo entenderá' },
};

