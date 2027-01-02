/**
 * v0.36: los pasos de una jugada. El motor los apunta al final de cada tiro o pérdida del jugada a jugada (a partir de la
 * posición 9 del evento), de tres en tres: [código, jugador, otro jugador]. Con ellos se cuenta la jugada, se ve a quién
 * se ha atacado y, más adelante, se dibujará.
 */
export const ST = {
  /** Bloqueo directo: a lleva el balón, b bloquea. */
  PNR: 1,
  /** a ataca el aro contra b. */
  DRIVE: 2,
  /** a juega uno contra uno contra b. */
  ISO: 3,
  /** a juega al poste contra b. */
  POST: 4,
  /** a dirige desde el poste alto (contra b). */
  ELBOW: 5,
  /** a sale de un bloqueo indirecto de b. */
  OFFSCR: 6,
  /** a corta a la espalda de b. */
  CUT: 7,
  /** El defensor a va a la ayuda y deja a b. */
  HELP: 8,
  /** a la saca a b, que se ha quedado solo. */
  KICK: 9,
  /** Pase de más: de a para b. */
  EXTRA: 10,
  /** Cambio en el bloqueo: el defensor a se queda con b. */
  SWITCH: 11,
  /** El balón cambia de lado: de a para b. */
  SWING: 12,
  /** a la pasa a b, que continúa hacia el aro. */
  ROLL: 13,
  /** a la pasa a b, que se ha abierto. */
  POP: 14,
  /** a ataca al defensor b, que llega tarde. */
  CLOSE: 15,
  /** La defensa aguanta a a (defiende b): hay que empezar otra vez. */
  STOP: 16,
  /** Contraataque de a. */
  BREAK: 17,
  /** El defensor a llega a tapar a b. */
  ROTATE: 18,
  /** a tira tras bote delante de b. */
  PULL: 19,
  /** a pone el bloqueo a propósito para atacar al defensor b. */
  HUNT: 20,
  /** 2x1 de a sobre b. */
  DOUBLE: 21,
  /** v0.37: el defensor a, que tenía que decidir, no ayuda y se queda con b. */
  STAY: 22,
  /** v0.43: trampa: el defensor a salta con otro sobre b, que lleva el balón. */
  TRAP: 23,
  /** v0.43: a sale de la trampa de b y atacan en superioridad. */
  SPLIT: 24,
} as const;
/**
 * v0.37: datos de la jugada que no son pasos (códigos de 40 en adelante): LOOK, lo que mete ese jugador con el tiro que tiene
 * [40, jugador, %]; SET, dónde está cada uno [41, sitio de los cinco (un dígito cada uno, ver spots.ts), lado (1 izquierda,
 * 2 derecha)]; PAIR, quién defiende a quién [42, atacante, defensor], en el mismo orden que SET.
 */
export const META = { LOOK: 40, SET: 41, PAIR: 42 } as const;

/** Todo lo apuntado de una jugada, pasos y datos, en orden. */
export function rawSteps(e: number[]): [number, number, number][] {
  const out: [number, number, number][] = [];
  for (let i = 9; i + 2 < e.length; i += 3) out.push([e[i]!, e[i + 1]!, e[i + 2]!]);
  return out;
}
/** Pasos de un evento del jugada a jugada. */
export const stepsOf = (e: number[]): [number, number, number][] => rawSteps(e).filter(([c]) => c < META.LOOK);
/** Lo que se calcula que metía ese tiro (en %), o null si el partido es de una versión anterior. */
export function lookOfEvent(e: number[]): number | null {
  const xs = rawSteps(e).filter(([c, a]) => c === META.LOOK && a === e[4]);
  return xs.length ? xs[xs.length - 1]![2] : null;
}

const SAY: Record<number, (a: string, b: string) => string> = {
  [ST.PNR]: (a, b) => `bloqueo de ${b} para ${a}`,
  [ST.DRIVE]: (a, b) => `${a} ataca a ${b}`,
  [ST.ISO]: (a, b) => `${a} contra ${b}, uno contra uno`,
  [ST.POST]: (a, b) => `${a} al poste contra ${b}`,
  [ST.ELBOW]: (a) => `${a} dirige desde el poste alto`,
  [ST.OFFSCR]: (a, b) => `${a} sale del bloqueo de ${b}`,
  [ST.CUT]: (a, b) => `${a} corta a la espalda de ${b}`,
  [ST.HELP]: (a, b) => `ayuda de ${a}, que deja a ${b}`,
  [ST.KICK]: (_a, b) => `balón para ${b}`,
  [ST.EXTRA]: (_a, b) => `un pase más, para ${b}`,
  [ST.SWITCH]: (a, b) => `cambian y ${a} se queda con ${b}`,
  [ST.SWING]: (_a, b) => `cambio de lado, para ${b}`,
  [ST.ROLL]: (_a, b) => `balón a ${b}, que continúa`,
  [ST.POP]: (_a, b) => `balón a ${b}, que se ha abierto`,
  [ST.CLOSE]: (a, b) => `${a} ataca a ${b}, que llega tarde`,
  [ST.STOP]: (_a, b) => `${b} aguanta`,
  [ST.BREAK]: (a) => `contraataque de ${a}`,
  [ST.ROTATE]: (a, b) => `${a} llega a tapar a ${b}`,
  [ST.PULL]: (a, b) => `${a} se levanta ante ${b}`,
  [ST.HUNT]: (_a, b) => `buscan a ${b}`,
  [ST.DOUBLE]: (a, b) => `2x1 de ${a} a ${b}`,
  [ST.STAY]: (a, b) => `${a} no ayuda y se queda con ${b}`,
  [ST.TRAP]: (a, b) => `trampa de ${a} a ${b}`,
  [ST.SPLIT]: (a) => `${a} supera la trampa`,
};
/** La jugada en una línea, antes del tiro. Vacío si el partido es de una versión anterior. */
export function stepsText(e: number[], name: (id: number) => string): string {
  const out: string[] = [];
  for (const [c, a, b] of stepsOf(e)) {
    const f = SAY[c];
    if (f) out.push(f(name(a), b ? name(b) : ''));
  }
  const t = out.join(' → ');
  return t ? t[0]!.toUpperCase() + t.slice(1) : '';
}

/** Pasos en los que un atacante (a) va contra un defensor (b). */
const VERSUS = new Set<number>([ST.DRIVE, ST.ISO, ST.POST, ST.PULL, ST.CLOSE]);
export interface VsRow { id: number; n: number; pts: number }
export interface PlaySummary {
  /** A qué defensores ha atacado el equipo: posesiones y puntos. */
  vs: VsRow[];
  /** Tras sacar una ayuda, tras un pase de más, en el bloqueo directo y en el uno contra uno: posesiones y puntos. */
  how: { key: 'ayuda' | 'extra' | 'bloqueo' | 'uno' | 'contra' | 'poste'; n: number; pts: number }[];
}
/** Lo que le funciona a un equipo en un partido, a partir del jugada a jugada (hasta la posesión `upTo`). */
export function playSummary(pbp: number[][], side: number, upTo = Infinity): PlaySummary {
  const vs = new Map<number, VsRow>();
  const how = new Map<string, { n: number; pts: number }>();
  const byPoss = new Map<number, { steps: [number, number, number][]; pts: number }>();
  for (const e of pbp) {
    if (e[3] !== side || e[7]! >= upTo) continue;
    const t = e[0]!;
    if (t !== 1 && t !== 2 && t !== 3 && t !== 7) continue;
    const p = byPoss.get(e[7]!) ?? byPoss.set(e[7]!, { steps: [], pts: 0 }).get(e[7]!)!;
    if (t !== 3) p.steps.push(...stepsOf(e));
    p.pts += t === 1 ? Math.floor((e[6]! % 100) / 10) : t === 3 ? 1 : 0;
  }
  for (const { steps, pts } of byPoss.values()) {
    if (!steps.length) continue;
    // Si se ha metido a alguien en la jugada a propósito, el atacado es ese.
    const target = (steps.find(([c, , b]) => c === ST.HUNT && b) ?? steps.find(([c, , b]) => VERSUS.has(c) && b))?.[2];
    if (target) { const r = vs.get(target) ?? vs.set(target, { id: target, n: 0, pts: 0 }).get(target)!; r.n++; r.pts += pts; }
    const has = (c: number) => steps.some((s) => s[0] === c);
    const k = has(ST.BREAK) ? 'contra' : has(ST.EXTRA) ? 'extra' : has(ST.KICK) ? 'ayuda' : has(ST.PNR) ? 'bloqueo' : has(ST.POST) ? 'poste' : 'uno';
    const h = how.get(k) ?? how.set(k, { n: 0, pts: 0 }).get(k)!;
    h.n++; h.pts += pts;
  }
  return {
    vs: [...vs.values()].sort((a, b) => b.n - a.n),
    how: [...how.entries()].map(([key, v]) => ({ key: key as PlaySummary['how'][number]['key'], ...v })).sort((a, b) => b.n - a.n),
  };
}
export const HOW_LABEL: Record<PlaySummary['how'][number]['key'], string> = {
  ayuda: 'Tras sacar una ayuda', extra: 'Pase de más', bloqueo: 'Bloqueo directo', uno: 'Uno contra uno', contra: 'Contraataque', poste: 'Al poste',
};
