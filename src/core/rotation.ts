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
import { type Attrs, type Pos, POSITIONS, naturalPenalty, overallAt, overallSel, positionFit } from './attributes';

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
  pos2Pen: 6,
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
  // v0.18: el puesto secundario, por detrás de los de ese puesto salvo que sea claramente mejor.
  const sec = (i: number) => (p.nat[i] === 1 ? ROT.pos2Pen : 0);
  const v = p.atPos.map((q, i) => q + ROT.qualityK * (q - 60) - p.nat[i]! - sec(i) + form + impact + fatigue);
  const best = v.indexOf(Math.max(...v));
  const q = p.atPos[best]!;
  return { v, parts: { quality: q + ROT.qualityK * (q - 60) - p.nat[best]!, form, impact, fatigue } };
}

/**
 * Reparte los 200 minutos. Primero los papeles elegidos (en sus puestos naturales); el resto, minuto a minuto
 * al jugador y puesto que más aporta en ese momento.
 */
/** v0.27: spread > 1 reparte más los minutos (cada minuto de más cuesta más); < 1, los mejores juegan más. */
export function planRotation(players: RotPlayer[], spread = 1): Map<number, RotPlan> {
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
      const cost = ROT.costK * spread * tot[i]! + ROT.overK * Math.max(0, tot[i]! - caps[i]!) + (tot[i]! < 0.5 ? ROT.entryK : 0);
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
    atPos: POSITIONS.map((s) => overallSel(p.attrs, p, s) + positionFit(p, s)),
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
 * Esperada por minuto = 0,35 + 0,02 · (media − 63) + ajuste por puesto (v0.16). El partido pesa según los minutos (con 25 minutos, un 21 %).
 */
/**
 * v0.16: valoración esperada por minuto según su media y su puesto, medida en temporadas simuladas (antes se esperaba
 * unos 0,13 por minuto de más y casi todos salían «bajo de forma»): 0,35 con 63 de media, +0,02 por punto, y los
 * interiores algo más (rebotes) que los exteriores.
 */
export const POS_PIR: Record<string, number> = { PG: -0.08, SG: -0.045, SF: -0.05, PF: 0.055, C: 0.09 };
export const expPirPerMin = (ovr: number, pos1?: string) => 0.35 + 0.02 * (ovr - 63) + (pos1 ? POS_PIR[pos1] ?? 0 : 0);
export function nextForm(form: number, pir: number, minutes: number, ovr: number, pos1?: string, expMin?: number): number {
  if (minutes < 3) return form * 0.95;
  // v0.33: expMin = lo que se espera de él en su equipo (context.ts).
  const exp = (expMin ?? expPirPerMin(ovr, pos1)) * minutes;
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


/**
 * v0.16: por qué está en esa forma. Con sus últimos partidos (hasta 5 con 3 minutos o más): valoración frente a la
 * esperada, acierto, pérdidas, faltas y minutos; y además cansancio y moral.
 */
export interface FormGame { sec: number; pts: number; fgm2: number; fga2: number; fgm3: number; fga3: number; ftm: number; fta: number; orb: number; drb: number; ast: number; stl: number; blk: number; tov: number; pf: number; fd: number; blka: number }
export function formReasons(games: FormGame[], ovr: number, form: number, opt: { fatigue?: number; morale?: number; seasonMpg?: number | null; pos1?: string; expMin?: number } = {}): string[] {
  const g = games.filter((x) => x.sec >= 180).slice(0, 5);
  const out: string[] = [];
  const n = g.length;
  if (n) {
    const sum = (k: keyof FormGame) => g.reduce((a, x) => a + x[k], 0);
    const min = sum('sec') / 60;
    const pir = g.reduce((a, x) => a + x.pts + x.orb + x.drb + x.ast + x.stl + x.blk + x.fd - (x.fga2 + x.fga3 - x.fgm2 - x.fgm3) - (x.fta - x.ftm) - x.tov - x.pf - x.blka, 0);
    const exp = (opt.expMin ?? expPirPerMin(ovr, opt.pos1)) * min;
    const f1 = (x: number) => x.toLocaleString('es-ES', { maximumFractionDigits: 1, minimumFractionDigits: 1 });
    out.push(`Últimos ${n} ${n === 1 ? 'partido' : 'partidos'}: ${f1(pir / n)} de valoración por partido en ${f1(min / n)} minutos; por su media y su equipo se esperaría ${f1(exp / n)}`);
    const fga = sum('fga2') + sum('fga3');
    const fgm = sum('fgm2') + sum('fgm3');
    const fgp = fga ? fgm / fga : 0;
    if (fga >= 4 * n && fgp < 0.4) out.push(`Falla mucho: ${fgm} de ${fga} en tiros de campo (${Math.round(fgp * 100)} %)`);
    else if (fga >= 4 * n && fgp >= 0.55) out.push(`Muy acertado: ${fgm} de ${fga} en tiros de campo (${Math.round(fgp * 100)} %)`);
    if (sum('fga3') >= 3 * n && sum('fgm3') / sum('fga3') < 0.28) out.push(`Sin acierto en triples: ${sum('fgm3')} de ${sum('fga3')}`);
    if (sum('fta') >= 2 * n && sum('ftm') / sum('fta') < 0.6) out.push(`Falla tiros libres: ${sum('ftm')} de ${sum('fta')}`);
    if (sum('tov') >= 2.5 * n) out.push(`Pierde muchos balones: ${f1(sum('tov') / n)} por partido`);
    if (sum('pf') >= 4 * n) out.push(`Problemas de faltas: ${f1(sum('pf') / n)} por partido`);
    if (opt.seasonMpg && min / n < opt.seasonMpg * 0.7) out.push(`Juega menos que antes: ${f1(min / n)} minutos frente a ${f1(opt.seasonMpg)} de media en la temporada`);
    if (form > 2 && sum('ast') >= 5 * n) out.push(`Reparte mucho juego: ${f1(sum('ast') / n)} asistencias por partido`);
    if (form > 2 && sum('orb') + sum('drb') >= 8 * n) out.push(`Domina el rebote: ${f1((sum('orb') + sum('drb')) / n)} por partido`);
  } else out.push('No ha jugado lo suficiente en los últimos partidos para medir su forma');
  if ((opt.fatigue ?? 0) >= 0.35) out.push(`Llega cansado (${Math.round((opt.fatigue ?? 0) * 100)} % de fatiga): descansar le ayuda`);
  if ((opt.morale ?? 60) < 40) out.push(`Está desanimado (moral ${Math.round(opt.morale ?? 0)}): una charla para darle confianza puede ayudar`);
  return out;
}

/**
 * Orden de «Papeles y minutos»: el quinteto titular por puestos (PG, SG, SF, PF, C), luego los cinco suplentes con más
 * minutos colocados también por puestos (primero el que tiene ese puesto como principal, luego como secundario, luego el
 * que mejor rinde ahí) y después el resto por minutos.
 */
export function orderRotation<T extends { id: number; pos1: Pos; pos2: Pos | null; atPos: number[] }>(rows: T[], five: (number | null)[], minOf: (id: number) => number): T[] {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const first = five.map((id) => (id === null ? undefined : byId.get(id))).filter((r): r is T => !!r);
  const used = new Set(first.map((r) => r.id));
  const rest = rows.filter((r) => !used.has(r.id)).sort((a, b) => minOf(b.id) - minOf(a.id));
  const bench = rest.filter((r) => minOf(r.id) > 0).slice(0, 5);
  const slot = new Map<number, number>();
  const free = new Set(bench.map((r) => r.id));
  const tryFill = (pick: (r: T, k: number) => boolean) => POSITIONS.forEach((_, k) => {
    if ([...slot.values()].includes(k)) return;
    const r = bench.find((b) => free.has(b.id) && pick(b, k));
    if (r) { slot.set(r.id, k); free.delete(r.id); }
  });
  tryFill((r, k) => r.pos1 === POSITIONS[k]);
  tryFill((r, k) => r.pos2 === POSITIONS[k]);
  POSITIONS.forEach((_, k) => {
    if ([...slot.values()].includes(k)) return;
    const r = bench.filter((b) => free.has(b.id)).sort((a, b) => (b.atPos[k] ?? 0) - (a.atPos[k] ?? 0))[0];
    if (r) { slot.set(r.id, k); free.delete(r.id); }
  });
  const sub = [...bench].sort((a, b) => (slot.get(a.id) ?? 9) - (slot.get(b.id) ?? 9));
  const subIds = new Set(sub.map((r) => r.id));
  return [...first, ...sub, ...rest.filter((r) => !subIds.has(r.id))];
}

