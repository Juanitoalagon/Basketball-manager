/**
 * v0.37: lo que el segundo entrenador cambiaría del ataque durante el partido, con lo que se ha visto hasta ahora: a quién
 * atacar, qué tiro buscar, el rebote en ataque, el sistema, el ritmo y el balón para quien está metiendo. Cada consejo sale de
 * datos del partido (jugadas, tiros y rebotes) y con un mínimo de muestra; arriba, el que más puntos puede dar.
 */
import type { Advice } from './scouting';
import type { Boards, Level, Tactics } from './engine';
import type { PlaySummary } from './plays';

export interface LiveLine { pts: number; m2: number; a2: number; m3: number; a3: number; ftm: number; fta: number; orb: number; drb: number; tov: number; sec: number }
export interface AttackInput {
  /** Lo que ha hecho mi ataque (playSummary con mi lado). */
  mine: PlaySummary;
  /** Mis números y los del rival, de equipo. */
  me: LiveLine; them: LiveLine;
  /** Mis jugadores en pista con lo que llevan. */
  court: { id: number; name: string; line: LiveLine }[];
  /** Los suyos en pista: faltas, energía y defensa exterior. */
  foes: { id: number; name: string; fouls: number; energy: number; perd: number }[];
  period: number;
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
  const avg = x.mine.how.reduce((a, h) => a + h.pts, 0) / n;
  const attack = x.tac.attack ?? 'auto';
  const foe = new Map(x.foes.map((f) => [f.id, f]));

  // A quién atacar: al que ya le están haciendo daño, al cargado de faltas o al fundido.
  const vs = x.mine.vs.filter((v) => foe.has(v.id) && v.id !== attack);
  const good = vs.filter((v) => v.n >= 4 && v.pts / v.n >= Math.max(1.2, avg + 0.15)).sort((a, b) => b.pts - avg * b.n - (a.pts - avg * a.n))[0];
  if (good) out.push({ key: `at${good.id}`, text: `Id a por ${foe.get(good.id)!.name}: cada vez que lo atacáis sacáis ${c2(good.pts / good.n)} puntos (${good.n} jugadas).`, advice: { kind: 'attack', target: good.id }, button: 'A por él', gain: (good.pts / good.n - avg) * 6 });
  const foul = x.foes.filter((f) => f.id !== attack && f.id !== good?.id && (f.fouls >= 4 || (f.fouls >= 3 && x.period <= 2))).sort((a, b) => b.fouls - a.fouls || a.perd - b.perd)[0];
  if (foul) out.push({ key: `fo${foul.id}`, text: `${foul.name} tiene ${foul.fouls} faltas: atacadle, o se sienta o defiende con cuidado.`, advice: { kind: 'attack', target: foul.id }, button: 'A por él', gain: 1.6 + 0.4 * foul.fouls });
  const tired = x.foes.filter((f) => f.energy < 0.5 && f.id !== attack && f.id !== good?.id && f.id !== foul?.id).sort((a, b) => a.energy - b.energy)[0];
  if (tired) out.push({ key: `ti${tired.id}`, text: `${tired.name} está fundido (${Math.round(tired.energy * 100)} %): hacedle defender.`, advice: { kind: 'attack', target: tired.id }, button: 'A por él', gain: 1.4 });
  // Lo que no funciona: seguir contra el mismo.
  if (typeof attack === 'number') {
    const cur = x.mine.vs.find((v) => v.id === attack);
    if (cur && cur.n >= 6 && cur.pts / cur.n <= Math.min(0.85, avg - 0.1)) out.push({ key: `no${attack}`, text: `Ir a por ${foe.get(attack)?.name ?? 'él'} no está dando (${c2(cur.pts / cur.n)} puntos por jugada en ${cur.n}): que el equipo busque otra cosa.`, advice: { kind: 'attack', target: 0 }, button: 'Dejarlo', gain: 3 });
  }

  // El tiro: lo que entra y lo que no.
  const p3 = x.me.a3 ? x.me.m3 / x.me.a3 : 0;
  const p2 = x.me.a2 ? x.me.m2 / x.me.a2 : 0;
  const shot = x.tac.shot;
  const lv = (k: 'rim' | 'paint' | 'mid' | 'three'): Level => shot[k] ?? 'normal';
  if (x.me.a3 >= 9 && x.me.a2 >= 10 && 3 * p3 < 2 * p2 - 0.25 && lv('rim') !== 'mas') out.push({ key: 'in', text: `De tres no entra (${x.me.m3}/${x.me.a3}) y de dos sí (${x.me.m2}/${x.me.a2}): más hacia el aro.`, advice: { kind: 'shot', shot: 'rim', level: 'mas' }, button: 'Más al aro', gain: 2 + (2 * p2 - 3 * p3) });
  else if (x.me.a3 >= 8 && p3 >= 0.42 && 3 * p3 > 2 * p2 + 0.2 && lv('three') !== 'mas') out.push({ key: 'out', text: `Estáis enchufados de tres (${x.me.m3}/${x.me.a3}): buscadlo más.`, advice: { kind: 'shot', shot: 'three', level: 'mas' }, button: 'Más triples', gain: 2 + (3 * p3 - 2 * p2) });
  const post = x.mine.how.find((h) => h.key === 'poste');
  if (post && post.n >= 5 && post.pts / post.n >= Math.max(1.2, avg + 0.15) && lv('paint') !== 'mas') out.push({ key: 'post', text: `El poste está dando ${c2(post.pts / post.n)} puntos por jugada: más balones dentro.`, advice: { kind: 'shot', shot: 'paint', level: 'mas' }, button: 'Más al poste', gain: (post.pts / post.n - avg) * 5 });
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
  // Quien está metiendo y tira poco.
  const team = Math.max(1, x.court.reduce((a, p) => a + p.line.a2 + p.line.a3, 0));
  const eff = (l: LiveLine) => { const u = l.a2 + l.a3 + 0.44 * l.fta; return u >= 5 ? l.pts / u : 0; };
  const hot = x.court.filter((p) => p.id !== x.tac.focus && eff(p.line) >= 1.35 && (p.line.a2 + p.line.a3) / team < 0.32).sort((a, b) => eff(b.line) - eff(a.line))[0];
  if (hot) out.push({ key: `pf${hot.id}`, text: `${hot.name} lleva ${hot.line.pts} puntos en ${hot.line.a2 + hot.line.a3} tiros: que pase más por él.`, advice: { kind: 'playfor', target: hot.id }, button: 'Jugar para él', gain: 1.2 + (eff(hot.line) - 1.2) * 2 });
  return out.sort((a, b) => b.gain - a.gain);
}
