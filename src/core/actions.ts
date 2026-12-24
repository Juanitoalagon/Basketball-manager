/**
 * Acciones de ataque de cada jugador (v0.15): qué hace cuando el balón acaba en sus manos.
 *
 * Cada jugador tiene tres acciones en orden de preferencia (o «Automático», según sus atributos y su puesto). No es
 * un reparto fijo: en cada posesión el motor pesa cada una según:
 *  - su orden (1 / 0,6 / 0,35) y lo bien que se le da (encaje 0-99: ×e^((encaje − 60)/30));
 *  - sus deslizadores de ataque (uso, tres, media, aro, poste, pase);
 *  - el partido: quién le defiende, la defensa y el sistema rival, el sistema y el espaciado propios, quién hay en
 *    pista, la posesión que se agota, los finales igualados, ir perdiendo o ganando de mucho, la contra, el
 *    cansancio y lo que está funcionando ese partido (ver engine.ts, «acción del jugador»).
 * La acción cambia el tipo de tiro, si viene asistido, si es desde la esquina y lo bien que le sale; algunas acaban
 * en un pase (penetrar y doblar, el pick and roll al que continúa o se abre, el poste alto al que corta).
 * Con todos en «Automático» el partido sale como antes de media: los cambios cuentan respecto a sus acciones
 * automáticas.
 */
import { type Attrs, type Pos } from './attributes';
import type { TendKey } from './engine';

type ShotKind = 'rim' | 'paint' | 'mid' | 'three';

export const ACTION_KEYS = ['pnr', 'penetrar', 'iso', 'bote', 'poste', 'codo', 'esquina', 'bloqueos', 'cortes', 'continuacion', 'pop', 'rebote', 'contra'] as const;
export type ActionKey = (typeof ACTION_KEYS)[number];
/** Código para la narración (0 = sin acción, partidos antiguos). */
export const ACTION_CODE = Object.fromEntries(ACTION_KEYS.map((k, i) => [k, i + 1])) as Record<ActionKey, number>;

export interface ActionInfo {
  label: string;
  hint: string;
  /** Con balón (crea) o sin balón (recibe). */
  onBall: boolean;
  /** Se usa en ataque estático (rebote y contra son hábitos de otras fases). */
  half: boolean;
  /** Multiplicadores del tipo de tiro. */
  tilt: Record<ShotKind, number>;
  /** Desplazamiento (logit) de la probabilidad de que el tiro venga asistido. */
  ast: number;
  /** Suma a la probabilidad de que el triple sea desde la esquina. */
  corner: number;
  /** Deslizadores que la empujan. */
  sliders: TendKey[];
  /** Frase para la narración. */
  says: string;
  /** Atributos que cuentan (texto para la ficha). */
  uses: string;
}

export const ACTIONS: Record<ActionKey, ActionInfo> = {
  pnr: { label: 'Pick and roll (manejador)', hint: 'Bloqueo directo: penetra, tira tras el bloqueo o la pasa al que continúa o se abre', onBall: true, half: true, tilt: { rim: 1.3, paint: 0.4, mid: 1.4, three: 0.9 }, ast: -0.9, corner: -0.1, sliders: ['aro', 'pase'], says: 'tras el bloqueo directo', uses: 'manejo, penetración, visión, pase, tiro de dos' },
  penetrar: { label: 'Penetrar y doblar', hint: 'Ataca el aro; si llega la ayuda, saca el balón al tirador abierto', onBall: true, half: true, tilt: { rim: 1.7, paint: 0.4, mid: 0.8, three: 0.6 }, ast: -0.9, corner: 0, sliders: ['aro', 'pase'], says: 'penetrando', uses: 'penetración, velocidad, pase, finalización' },
  iso: { label: 'Aislamiento (uno contra uno)', hint: 'Todos abren el campo y él juega contra su defensor. Provoca faltas; si no tiene nivel, pierde balones', onBall: true, half: true, tilt: { rim: 1.0, paint: 0.6, mid: 1.5, three: 1.0 }, ast: -1.6, corner: -0.15, sliders: ['uso', 'media'], says: 'en el uno contra uno', uses: 'creación de tiro, manejo, penetración, tiro' },
  bote: { label: 'Tiro tras bote', hint: 'Se fabrica el tiro él solo: triples y medias tras bote o paso atrás', onBall: true, half: true, tilt: { rim: 0.4, paint: 0.3, mid: 1.5, three: 1.6 }, ast: -1.8, corner: -0.15, sliders: ['tres', 'media', 'uso'], says: 'tras bote', uses: 'creación de tiro, tiro de tres y de dos, manejo' },
  poste: { label: 'Poste bajo', hint: 'Juega de espaldas cerca del aro; si le doblan, la saca fuera', onBall: true, half: true, tilt: { rim: 0.6, paint: 2.5, mid: 0.8, three: 0.3 }, ast: -0.6, corner: 0, sliders: ['poste'], says: 'al poste', uses: 'juego al poste, fuerza, finalización' },
  codo: { label: 'Dirigir desde el poste alto', hint: 'Recibe en el codo: pasa a los que cortan, mano a mano o tira de media', onBall: true, half: true, tilt: { rim: 0.6, paint: 0.7, mid: 1.6, three: 0.8 }, ast: -0.3, corner: 0, sliders: ['pase', 'media'], says: 'desde el codo', uses: 'pase, visión, tiro de dos, inteligencia' },
  esquina: { label: 'Tirador de esquina', hint: 'Espera en la esquina y tira en cuanto recibe (catch and shoot): triples asistidos y más fáciles', onBall: false, half: true, tilt: { rim: 0.4, paint: 0.2, mid: 0.4, three: 2.2 }, ast: 1.6, corner: 0.45, sliders: ['tres'], says: 'desde la esquina', uses: 'tiro de tres, inteligencia' },
  bloqueos: { label: 'Salir de bloqueos', hint: 'Indirectos y mano a mano para recibir en movimiento y tirar. Cansa más', onBall: false, half: true, tilt: { rim: 0.4, paint: 0.3, mid: 1.4, three: 1.7 }, ast: 1.3, corner: -0.1, sliders: ['tres', 'media'], says: 'saliendo del bloqueo', uses: 'movimiento sin balón, tiro, velocidad, resistencia' },
  cortes: { label: 'Cortes y puerta atrás', hint: 'Corta cuando su defensor mira el balón: bandejas asistidas', onBall: false, half: true, tilt: { rim: 2.2, paint: 0.6, mid: 0.3, three: 0.2 }, ast: 1.5, corner: 0, sliders: ['aro'], says: 'tras un corte', uses: 'movimiento sin balón, finalización, inteligencia' },
  continuacion: { label: 'Continuación (bloquear y rodar)', hint: 'Pone el bloqueo directo y va al aro: mates y alley-oops', onBall: false, half: true, tilt: { rim: 2.4, paint: 0.8, mid: 0.3, three: 0.1 }, ast: 1.5, corner: 0, sliders: ['aro'], says: 'en la continuación', uses: 'finalización, salto, fuerza, altura' },
  pop: { label: 'Pick and pop', hint: 'Bloquea y se abre para el triple o la media (para grandes que tiran)', onBall: false, half: true, tilt: { rim: 0.3, paint: 0.3, mid: 1.4, three: 1.8 }, ast: 1.4, corner: -0.1, sliders: ['tres'], says: 'abriéndose tras bloquear', uses: 'tiro de tres y de dos, altura' },
  rebote: { label: 'Ir al rebote ofensivo', hint: 'Va a por el rechace: más canastas fáciles, pero el rival corre más', onBall: false, half: false, tilt: { rim: 1, paint: 1, mid: 1, three: 1 }, ast: 0, corner: 0, sliders: [], says: 'tras rebote', uses: 'rebote ofensivo, salto, fuerza' },
  contra: { label: 'Salir a la contra', hint: 'Se va rápido al ataque: más contraataques, peor balance defensivo', onBall: false, half: false, tilt: { rim: 2.0, paint: 0.5, mid: 0.6, three: 0.7 }, ast: 0.6, corner: 0, sliders: ['aro'], says: 'a la contra', uses: 'velocidad, finalización, resistencia' },
};

const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
const tall = (h: number) => clamp(50 + (h - 200) * 2.5, 15, 95);

/** Lo bien que se le da cada acción (0-99), según sus atributos y su altura. */
export function actionFit(a: Attrs, h: number): Record<ActionKey, number> {
  const shot = Math.max(a.sht3, a.sht2);
  const f: Record<ActionKey, number> = {
    pnr: 0.3 * a.hdl + 0.2 * a.drive + 0.2 * a.vis + 0.15 * a.pas + 0.15 * a.sht2,
    penetrar: 0.35 * a.drive + 0.1 * a.spd + 0.1 * a.agi + 0.25 * a.pas + 0.2 * a.fin,
    iso: 0.35 * a.cre + 0.25 * a.hdl + 0.2 * a.drive + 0.2 * shot,
    bote: 0.45 * a.cre + 0.35 * shot + 0.2 * a.hdl,
    poste: 0.45 * a.post + 0.25 * a.str + 0.15 * a.fin + 0.15 * tall(h),
    codo: 0.35 * a.pas + 0.3 * a.vis + 0.2 * a.sht2 + 0.15 * a.iq,
    esquina: 0.75 * a.sht3 + 0.15 * a.iq + 0.1 * a.offb,
    bloqueos: 0.4 * a.offb + 0.35 * shot + 0.15 * a.spd + 0.1 * a.sta,
    cortes: 0.4 * a.offb + 0.3 * a.fin + 0.2 * a.iq + 0.1 * a.spd,
    continuacion: 0.35 * a.fin + 0.25 * a.jmp + 0.2 * a.str + 0.2 * tall(h),
    pop: 0.55 * a.sht3 + 0.2 * a.sht2 + 0.25 * tall(h),
    rebote: 0.6 * a.oreb + 0.2 * a.jmp + 0.2 * a.str,
    contra: 0.5 * a.spd + 0.25 * a.fin + 0.25 * a.sta,
  };
  for (const k of ACTION_KEYS) f[k] = Math.round(clamp(f[k], 1, 99));
  return f;
}

/** Lo típico de cada puesto (para elegir las automáticas). */
const PRIOR: Record<Pos, Partial<Record<ActionKey, number>>> = {
  PG: { pnr: 7, penetrar: 4, bote: 2, iso: 1 },
  SG: { bote: 3, bloqueos: 4, esquina: 2, penetrar: 1 },
  SF: { esquina: 3, cortes: 3, penetrar: 2, bloqueos: 1 },
  PF: { pop: 3, continuacion: 3, poste: 2, codo: 2, cortes: 1 },
  C: { continuacion: 7, poste: 4, codo: 1 },
};

/** Las tres acciones automáticas: las que mejor le encajan para su puesto (rebote y contra solo si destaca mucho). */
export function autoActions(fit: Record<ActionKey, number>, pos1: Pos): ActionKey[] {
  // v0.25: un interior que pasa muy bien (Jokić, Sabonis) dirige desde el codo aunque sea pívot.
  const hub = (k: ActionKey) => (k === 'codo' && (pos1 === 'C' || pos1 === 'PF') ? Math.max(0, fit.codo - 75) / 1.5 : 0);
  const score = (k: ActionKey) => fit[k] + (PRIOR[pos1][k] ?? 0) + hub(k);
  const half = ACTION_KEYS.filter((k) => ACTIONS[k].half).sort((x, y) => score(y) - score(x) || ACTION_KEYS.indexOf(x) - ACTION_KEYS.indexOf(y));
  const out = half.slice(0, 3);
  const habit = (['rebote', 'contra'] as const).filter((k) => fit[k] >= 75).sort((x, y) => fit[y] - fit[x])[0];
  if (habit && fit[habit] - 4 > score(out[2]!)) out[2] = habit;
  return out;
}

/** Las acciones con las que juega: las elegidas (las que falten, automáticas, sin repetir). */
export function resolveActions(chosen: (ActionKey | null)[] | undefined, fit: Record<ActionKey, number>, pos1: Pos): ActionKey[] {
  const auto = autoActions(fit, pos1);
  const out: ActionKey[] = [];
  for (let i = 0; i < 3; i++) {
    const c = chosen?.[i] ?? null;
    if (c && ACTIONS[c] && !out.includes(c)) out.push(c);
    else {
      const a = [auto[i]!, ...auto, ...ACTION_KEYS.filter((k) => ACTIONS[k].half)].find((k) => !out.includes(k) && !(chosen ?? []).slice(i + 1).includes(k))!;
      out.push(a);
    }
  }
  return out;
}

/** Peso de cada puesto de la lista (1.ª, 2.ª, 3.ª). */
export const ACT_PRIO = [1, 0.6, 0.35];

/** Peso estático de una acción (orden y encaje), sin el partido. */
export const staticW = (i: number, fit: number) => ACT_PRIO[i]! * Math.exp((fit - 60) / 30);

/** Lo que se espera de media con unas acciones (para medir los cambios respecto a las automáticas). */
export function actionProfile(acts: ActionKey[], fit: Record<ActionKey, number>) {
  const ws = acts.map((k, i) => (ACTIONS[k].half ? staticW(i, fit[k]) : 0));
  const W = ws.reduce((a, b) => a + b, 0) || 1;
  const tilt = { rim: 0, paint: 0, mid: 0, three: 0 } as Record<ShotKind, number>;
  let ast = 0;
  let corner = 0;
  let onBall = 0;
  let f = 0;
  acts.forEach((k, i) => {
    const w = ws[i]! / W;
    for (const s of ['rim', 'paint', 'mid', 'three'] as ShotKind[]) tilt[s] += w * ACTIONS[k].tilt[s];
    ast += w * ACTIONS[k].ast;
    corner += w * ACTIONS[k].corner;
    onBall += ACTIONS[k].onBall ? w : 0;
    f += w * fit[k];
  });
  return { tilt, ast, corner, onBall, fit: f };
}

/** Texto de la acción para la narración, a partir del código guardado en el evento. */
export function actionPhrase(code: number, three?: boolean): string {
  const k = ACTION_KEYS[code - 1];
  // «Falla de tres al poste» no se dice: si acabó tirando de tres, sobra.
  if (three && (k === 'poste' || k === 'codo' || k === 'cortes' || k === 'continuacion' || k === 'penetrar')) return '';
  if (three === false && k === 'esquina') return '';
  return k ? ACTIONS[k].says : '';
}
