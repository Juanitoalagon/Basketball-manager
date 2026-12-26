/**
 * v0.37: consejos sueltos de ataque durante el partido. Desde la v0.38 a quién atacar, con quién y qué tiros buscar van juntos en un solo
 * plan (attackplan.ts); aquí queda lo que no choca con él: el rebote en ataque, el sistema fijado a mano que no funciona y el ritmo.
 */
import type { Advice } from './scouting';
import type { Boards, Tactics } from './engine';
import type { PlaySummary } from './plays';

export interface LiveLine { pts: number; m2: number; a2: number; m3: number; a3: number; ftm: number; fta: number; orb: number; drb: number; tov: number; sec: number }
/**
 * v0.38: ¿están acertados de tres? Antes hacían falta 8 intentos y el aviso llegaba tarde. Ahora, con 3 dentro de 4 o 5 ya avisa (1);
 * si siguen (12 o más con el 45 %), avisa otra vez (2).
 */
export const hotThree = (m: number, a: number): 0 | 1 | 2 => (a >= 12 && m / a >= 0.45 ? 2 : m >= 3 && a >= 4 && m / a >= (a <= 5 ? 0.6 : a <= 8 ? 0.5 : 0.47) ? 1 : 0);
export const hotTwo = (m: number, a: number) => (a >= 14 && m / a >= 0.62) || (a >= 9 && m / a >= 0.75);
export interface AttackInput {
  /** Lo que ha hecho mi ataque (playSummary con mi lado). */
  mine: PlaySummary;
  /** Mis números y los del rival, de equipo. */
  me: LiveLine; them: LiveLine;
  tac: Tactics;
  /** El rebote ahora mismo: ventaja con los que están en pista (0 = normal) y lo que se está haciendo. */
  board?: { edge: number; now: -1 | 0 | 1 };
  /** Lo que da el sistema que hay puesto a mano: posesiones y puntos. */
  system?: { label: string; n: number; pts: number } | null;
}
export interface AttackTip { key: string; text: string; advice: Advice; button: string; gain: number }
const c2 = (x: number) => x.toFixed(1).replace('.', ',');

export function attackAdvice(x: AttackInput): AttackTip[] {
  const out: AttackTip[] = [];
  const n = x.mine.how.reduce((a, h) => a + h.n, 0);
  if (n < 10) return out;
  const fast = x.mine.how.find((h) => h.key === 'contra');
  if (fast && fast.n >= 5 && fast.pts / fast.n >= 1.25 && (x.tac.pace ?? 'normal') !== 'rapido' && x.me.tov < 10) out.push({ key: 'run', text: `Corriendo sacáis ${c2(fast.pts / fast.n)} puntos por contraataque: subid el ritmo.`, advice: { kind: 'pace', pace: 'rapido' }, button: 'Ritmo rápido', gain: 1.8 });

  // El rebote en ataque.
  const boards: Boards = x.tac.boards ?? 'auto';
  if (x.board) {
    const got = x.me.orb;
    const chances = x.me.orb + x.them.drb;
    const rate = chances >= 8 ? got / chances : null;
    if (boards !== 'auto' && boards !== 'cargar' && x.board.edge >= 4) out.push({ key: 'reb', text: `Con estos cinco reboteáis mejor que ellos${rate !== null ? ` (${got} de ${chances} en ataque)` : ''}: cargad el rebote ofensivo.`, advice: { kind: 'boards', boards: 'cargar' }, button: 'Cargar', gain: 1.2 + 0.12 * x.board.edge });
    else if (boards === 'cargar' && x.board.edge <= -3) out.push({ key: 'reb-', text: `Cargáis el rebote y no compensa: ellos rebotean mejor${rate !== null ? ` (${got} de ${chances})` : ''} y os corren.`, advice: { kind: 'boards', boards: 'normal' }, button: 'Dejar de cargar', gain: 1.8 });
  }
  // El sistema puesto a mano que no funciona.
  if (x.system && x.system.n >= 12 && x.system.pts / x.system.n <= Math.min(0.85, 1)) out.push({ key: 'sys', text: `Con ${x.system.label} lleváis ${c2(x.system.pts / x.system.n)} puntos por ataque: que el sistema cambie según el quinteto y el rival.`, advice: { kind: 'offauto' }, button: 'Según el quinteto', gain: 2.2 });
  return out.sort((a, b) => b.gain - a.gain);
}
