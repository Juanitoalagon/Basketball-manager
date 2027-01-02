/**
 * Motor de partido posesión a posesión (reglas FIBA).
 *
 * Toda probabilidad sigue la misma forma:
 *   P = sigmoide( logit(base) + beta · (ataque − defensa) / 20 + contexto )
 * "base" es la tasa media de la liga para ese suceso; con dos jugadores iguales, sale la media.
 * Las constantes están en TUNE, documentadas, y las ajusta el banco de calibración (tests/calibration).
 * Todo lo aleatorio sale de la semilla del partido: misma semilla y mismas plantillas = mismo partido.
 */
import { type Attrs, type Pos, POSITIONS, naturalPenalty, overall, overallAt, positionFit } from './attributes';
import { type Role, planRotation } from './rotation';
import { ACTIONS, ACTION_CODE, ACT_PRIO, type ActionKey, actionFit, actionProfile, autoActions, resolveActions, staticW } from './actions';
import { type ShotKind, sampleShot, zoneOf } from './court';
import { META, ST } from './plays';
import { SPOT, helpNear, isCorner, passNear, placeFive, sideOf } from './spots';
import { type CoachMan, type DefPlan, FOCUS_MAKE, FOCUS_W, LINE, PRESS, bestDefense, remember } from './gameplan';
import type { Memo } from './memory';
import { type AtkSet, type AtkSeen, FREE, attackIdeas, sameSet, todayLean, valueOfSet } from './attackplan';
import { type AtkShape, approachGain, approachOf, counterOf, defShape, shapeOf } from './counters';
import { Rng } from './rng';

export const TUNE = {
  /** Aciertos base por tipo de tiro con ataque = defensa. */
  make: { rim: 0.76, paint: 0.516, mid: 0.426, three: 0.274 } as Record<ShotKind, number>,
  bMake: 0.42, // cuánto pesa 20 puntos de diferencia ataque-defensa en el acierto (logit)
  cornerBonus: 0.12, // el triple de esquina es algo más fácil
  assistedBonus: 0.18,
  transitionBonus: 0.3,
  homeBonus: 0.08,
  buzzerPenalty: -0.5,
  /** Reparto de tipos de tiro (multiplicadores globales). */
  kind: { rim: 1.0, paint: 0.42, mid: 0.48, three: 1.55 } as Record<ShotKind, number>,
  kindK: 0.055, // cuánto empuja la habilidad hacia su tipo de tiro preferido
  cornerShare: 0.27,
  /** Pérdidas por posesión (y fase tras rebote ofensivo). */
  tov: 0.146, // v0.35: con la escala nueva los mejores manejadores ya no están todos en 99 y se perdía un balón más
  bTov: 0.4,
  stealShare: 0.5,
  /** Faltas. */
  nonShootingFoul: 0.19,
  shootFoul: { rim: 0.22, paint: 0.135, mid: 0.042, three: 0.0175 } as Record<ShotKind, number>, // v0.15: −3,5 % (las acciones llevan más balones al aro)
  /** Tapones. */
  block: { rim: 0.075, paint: 0.063, mid: 0.024, three: 0.012 } as Record<ShotKind, number>, // v0.31: base algo menor, porque los grandes taponadores ahora taponan mucho más
  bBlock: 0.55,
  /** v0.31: reparto de los tapones en la pintura: cada 6 puntos más de protección del aro, ×2,7 de opciones de ser quien tapona. */
  blkSpread: 7,
  /** v0.31: extra de los taponadores de élite (por punto de protección del aro por encima de 90). */
  bBlockElite: 0.05,
  /** Asistencias: probabilidad de que el tiro venga de un pase. */
  assistOpp: { rim: 0.49, paint: 0.34, mid: 0.37, three: 0.8 } as Record<ShotKind, number>,
  bAssist: 0.3,
  /** Rebote ofensivo tras fallo de campo y tras último tiro libre. */
  oreb: 0.31,
  orebFt: 0.13,
  bReb: 0.55,
  putback: 0.42,
  /** Libres: acierto con atributo 60. */
  ft: 0.755,
  ftK: 0.045,
  /** Ritmo: segundos medios de una posesión en estático y probabilidad de transición. */
  possSec: 17.05, // v0.15: algo más lento (la ACB juega unas 72-75 posesiones)
  possSd: 4.2,
  transition: 0.16,
  /**
   * v0.37: cargar el rebote en ataque: lo que sube (logit), lo que cuenta la ventaja en el tablero, lo que corre el rival si
   * lo coge él y lo bien que acaba esas contras. `back…`: lo mismo si se vuelve a defender. `rebZero` deja a 0 la ventaja normal y `crashAt` es cuándo lo manda el ayudante.
   */
  crashReb: 0.16, crashEdge: 0.016, backReb: 0.06, backRun: 0.15, crashRun: 0.13, crashMake: 0.2, rebZero: -2, crashAt: 4,
  /** Fatiga: gasto por segundo en pista, recuperación por segundo en el banquillo, y penalización. */
  drain: 0.00112,
  recover: 0.0016,
  fatiguePenalty: 22,
  subMargin: 2.5,
  usageK: 0.085,
  /** v0.33: los buenos piden el balón: por cada punto de media sobre los compañeros en pista. */
  starPull: 0.02,
  /** v0.34: tope del reparto de tiros: hasta shareFree sin freno y, a partir de ahí, como mucho shareRoom más. */
  shareFree: 0.24,
  shareRoom: 0.1,
  shareGap: 0.02,
  /** v0.34: la defensa se vuelca con quien más tira: baja el acierto por cada punto de cuota por encima de shareFree. */
  loadMake: 0.8,
  /** v0.33: ataque según el quinteto: cuanto menor, más se repite el sistema que mejor encaja. */
  mixTemp: 0.05,
  formSd: 4,
  /** Quien gana de mucho al final se relaja un poco. */
  garbageRelax: -0.25,
  /** Puntos de atributo que suma (o resta) una moral de 100 (o de 30). */
  moraleEffect: 1.5,
  /** Forzar un tipo de tiro (o a un jugador) empeora su selección; restringirlo la mejora. Por unidad de log(multiplicador). */
  // v0.36: buscar más un tipo de tiro cuesta según lo bien que lo defienda el rival: donde es flojo no cuesta nada (o algo menos).
  forcedShot: 0.18,
  /** Regresión del marcador: quien va por delante baja algo la intensidad; quien va por detrás aprieta. Por cada 10 puntos. */
  scoreRegression: 0.2, // v0.34: antes 0,11: con ligas desiguales la diferencia media era de 14-19 puntos; en la ACB real ronda los 11-12
  /** v0.12: desajustes. Cuánto se busca al jugador con ventaja, cuánto se busca ese tipo de tiro y cuánto suma al acierto (por punto de ventaja). */
  mismatchSeek: 0.06,
  mismatchKind: 0.06,
  mismatchMake: 1.0,
  /** Peso del coste de un desajuste al repartir los emparejamientos. */
  matchK: 2,
  /** Peso de la calidad del jugador frente al cansancio al decidir quién juega (1 = como en v0.11). */
  qualityK: 1.7,
  /** v0.18: lo que cuesta jugar en el puesto secundario frente a uno de ese puesto (en unidades de valor; 1 punto de media = 1,7). */
  pos2Pen: 6,
  /** v0.13: «jugar para»: multiplicador de la probabilidad de que acabe la posesión. */
  focusMult: 1.5,
  /** v0.15: acciones de ataque. Más tiros por querer el balón (respecto a sus automáticas). */
  actUsage: 0.5,
  /** Desplazamiento de «asistido» de la acción (respecto a sus automáticas). */
  actAstK: 0.6,
  /** Acierto por encaje de la acción: logit por cada 20 puntos respecto a lo que encajan sus automáticas. */
  actFitK: 0.12,
  /** v0.17: cuánto manda el pase en quién da la asistencia (antes 2,5): el que sabe pasar, no el puesto. */
  astSkillExp: 2.8,
  /** v0.38: con dos elegidos, cuántas de sus jugadas hacen entre los dos. */
  pairPlay: 0.6,
  /** v0.38: mano caliente: acierto (logit) por cada punto de racha. */
  heat: 0.045,
  /** v0.38: con cinco abiertos (o tiradores en las esquinas), cuánto se aleja del aro el que mejor lo protege si su par tira. */
  dragRim: 0.55,
  /** v0.17: y el manejo de balón (quien tiene el balón reparte): un grande que bota y pasa también asiste. */
  astHandleExp: 1.4,
  /** Como parte de las asistencias ya salen de esos pases, el resto de tiros vienen algo menos asistidos. */
  actAstBase: -0.3,
  /** Ajuste de calibración del acierto con acciones (los pases dejan tiros algo más fáciles). */
  actMake: -0.025,
  /** Ajuste de calibración: con acciones, el triple se busca un poco más. */
  actThree: 1.85,
  /**
   * v0.36: la jugada por pasos. Ventaja del que ataca = (encaje de la acción − defensa del suyo − advOff) / advSpread +
   * desajuste + azar. Con ventaja llega la ayuda y alguien se queda solo; el que lleva el balón decide si acaba él o la saca.
   */
  advOff: { pnr: 9, penetrar: 4, iso: 6, bote: 6, poste: 4.5, codo: 15 } as Record<string, number>,
  advSpread: 11,
  advNoise: 0.8,
  /** Lo que da la ventaja a quien acaba él mismo la jugada, y lo que cuesta acabarla con la ayuda encima (logit). */
  advMake: 0.19,
  helpTax: 0.3,
  /** Ayuda: base por acción (logit) y cuánto pesa la ventaja. */
  helpBase: { pnr: -0.35, penetrar: -0.15, iso: -0.6, bote: -2, poste: -0.7, codo: -1.8 } as Record<string, number>,
  helpAdv: 0.9,
  /** Sacarla: base por acción (logit), con ayuda y sin ella, y cuánto pesan los puntos que se ganan con el pase. */
  passHelp: { pnr: 0.1, penetrar: 0.2, iso: -0.45, bote: -0.7, poste: -0.1, codo: 0.4 } as Record<string, number>,
  passFree: { pnr: -2.1, penetrar: -2.4, iso: -3.4, bote: -4, poste: -2.9, codo: -0.5 } as Record<string, number>,
  passEV: 3.2,
  /** El que recibe solo; si llega la rotación; y tras un pase de más (logit). */
  openMake: 0.26,
  rotMake: -0.1,
  extraMake: 0.32,
  rotate: -0.2,
  extra: -0.7,
  /** De los tiros que nacen de un pase, los que cuentan como asistencia (en los demás, el que recibe bota o se lo piensa). */
  astCredit: 0.74,
  /** v0.37: quién decide si ayuda (cuanto más bajo, más manda ayudar bien, el tirador que deja) y cuánto le frena un buen tirador. */
  helpWho: 60, helpLeave: 30, helpShot: 24,
  /** v0.37: atacar al que llega tarde (base) y la ventaja con la que se entra. */
  closeout: 0.36, closeAdv: 0.45,
  /** Pases que corta la defensa, por pase de la jugada. */
  passTov: 0.016,
  /** Leer el partido: atacar al que peor defiende (por punto de defensa) y el tipo de tiro que peor defiende el rival. */
  seekDef: 0.06,
  readKind: 0.035,
  /** Subir a bloquear al par del defensor flojo (por cada 9 puntos de defensa exterior por debajo de sus compañeros). */
  hunt: 1.1,
  /** Ventaja que da meter al flojo en la jugada, por cada 10 puntos que defiende peor que sus compañeros. */
  /** El que continúa tras el bloqueo casi nunca llega solo: lo que le quita el que cierra (logit). Y a los que más tiran se les busca más. */
  /** A los interiores les llegan además los balones de la continuación y de las ayudas: de salida se les cuenta algo menos. */
  baseC: 0.59, basePF: 0.85,
  rollCost: 0.75, dumpCost: 1.05, passWho: 0.7, keepStar: 1.35,
  huntAdv: 1,
  /** El sistema de ataque pesa más en los tiros que se crea cada uno, porque en los que nacen de un pase manda quién se queda solo. */
  sysKind: 1.8,
  /** Con un defensor elegido: balones para el que lo tiene delante, cuánto se la juega y cada cuánto se pide el bloqueo de su par. */
  seekPrey: 1.6, actPrey: 1.7, huntAsk: 0.8,
  /** Elegir la acción según lo bien que protege el aro el rival. */
  readAct: 0.02,
  /** Diferencia normal entre lo que defiende un equipo cada tipo de tiro y su media (para saber qué hace peor que lo suyo). */
  defOff: { rim: 5.6, paint: 3, mid: 0, three: 0 } as Record<ShotKind, number>,
  /** Más asistencias para los que dirigen: peso extra del pasador por sus acciones de manejo. */
  astHandler: 1.2,
  /** v0.14: la forma da confianza: +0,15 a sus valores por punto de forma. */
  formCarry: 0.15,
  /** v0.13: fuerza del plan de minutos por papel (1 minuto de desvío = este valor). Los minutos a mano usan MIN_K. */
  planK: 2.2,
  /** v0.13: lo mismo para los papeles elegidos por el usuario (más fuerte: el entrenador obedece). */
  roleK: 8,
};

/** dfga/dfgm: tiros que defendió el jugador (como defensor asignado) y cuántos entraron. */
/** Peso de cada minuto de desfase con los minutos fijados a mano (v0.10). */
const MIN_K = 8;
export const BOX_FIELDS = ['sec', 'pts', 'fgm2', 'fga2', 'fgm3', 'fga3', 'ftm', 'fta', 'orb', 'drb', 'ast', 'stl', 'blk', 'tov', 'pf', 'fd', 'blka', 'pm', 'dfga', 'dfgm'] as const;
export type BoxField = (typeof BOX_FIELDS)[number];
const F = Object.fromEntries(BOX_FIELDS.map((f, i) => [f, i])) as Record<BoxField, number>;

export interface EnginePlayer {
  id: number;
  pos1: Pos;
  pos2: Pos | null;
  height_cm: number;
  /** v0.17: envergadura (si falta, altura + 5 cm). */
  wingspan_cm?: number;
  attrs: Attrs;
  /** 0-100; con 65 no influye. */
  morale?: number;
  /** Tendencias ajustadas por el entrenador (escala 1-99). Las que faltan, las naturales. */
  tend?: Partial<Record<TendKey, number>>;
  /** Cansancio acumulado de los últimos días (0 = fresco, 1 = reventado). */
  fatigue?: number;
  /** v0.14: estado de forma (−10 a 10): pesa en los minutos y, un poco, en la confianza. */
  form?: number;
  /** v0.14: ±/40 respecto a su equipo esta temporada (suavizado). */
  impact?: number;
  /** v0.15: acciones de ataque elegidas (null = automática). */
  actions?: (ActionKey | null)[];
  /** v0.16: lo que suma por los quintetos en que juega (±/40 frente al equipo, suavizado). Solo para el titular automático. */
  unit?: number;
  /** v0.20: carácter en los finales (+1 frío, −1 se encoge): ±24 a su «clutch» (≈ ±3 % de acierto en esos momentos). */
  clutchTrait?: number;
  /** v0.24: probabilidad de lesionarse en 30 minutos de juego (0 o sin dato: no se lesiona en este partido). */
  injRisk?: number;
}

/**
 * Tendencias de jugador (1-99): con qué frecuencia busca cada cosa. Las naturales salen de sus
 * atributos (un gran tirador tiende a tirar de tres; un buen taponador, a intentar tapones).
 * Escala: tendencia = 50 + (valor del motor − centro) · pendiente. Ajustarla desplaza el valor
 * del motor en (ajustada − natural) / pendiente. Sin ajustes, el partido es exactamente el mismo.
 */
export const TEND_KEYS = ['uso', 'tres', 'media', 'aro', 'poste', 'bote', 'contacto', 'pase', 'riesgo', 'defensa', 'robo', 'tapon', 'rebote'] as const;
export type TendKey = (typeof TEND_KEYS)[number];
export const TEND_INFO: Record<TendKey, { label: string; hint: string; c: number; m: number }> = {
  uso: { label: 'Toques (uso)', hint: 'Cuántas posesiones acaban en sus manos', c: 55, m: 1.6 },
  tres: { label: 'Tiro de tres', hint: 'Cuánto busca el triple cuando tira', c: 50, m: 1.2 },
  media: { label: 'Media distancia', hint: 'Cuánto busca el tiro de media', c: 50, m: 1.2 },
  aro: { label: 'Penetración', hint: 'Cuánto ataca el aro', c: 50, m: 1.2 },
  poste: { label: 'Juego al poste', hint: 'Cuánto juega de espaldas en la pintura', c: 50, m: 1.2 },
  bote: { label: 'Tiro tras bote', hint: 'Se fabrica él el tiro: tira más, pero menos veces solo y con pase. Baja, espera a recibir', c: 50, m: 1.2 },
  contacto: { label: 'Buscar el contacto', hint: 'Saca más faltas y va más a la línea, pero el tiro le sale peor', c: 50, m: 1.2 },
  pase: { label: 'Pase', hint: 'Cuánto busca al compañero (más asistencias)', c: 50, m: 1.2 },
  riesgo: { label: 'Pase arriesgado', hint: 'Más canastas asistidas del equipo y más pérdidas suyas', c: 50, m: 1.2 },
  defensa: { label: 'Esfuerzo defensivo', hint: 'Defiende más fuerte: mejor defensa, más cansancio y faltas', c: 50, m: 1.2 },
  robo: { label: 'Buscar robos', hint: 'Más robos y pérdidas rivales, pero más faltas', c: 50, m: 1.2 },
  tapon: { label: 'Intentar tapones', hint: 'Más tapones, pero más faltas en el tiro', c: 50, m: 1.2 },
  rebote: { label: 'Ir al rebote ofensivo', hint: 'Más rebotes ofensivos, pero el rival corre más', c: 50, m: 1.2 },
};
const tendRaw = (r: R, a: Attrs): Record<TendKey, number> => ({
  bote: 0.6 * a.cre + 0.4 * a.hdl, contacto: r.foulDraw, riesgo: 0.6 * a.vis + 0.4 * (100 - a.disc),
  uso: r.usage, tres: r.three, media: r.mid, aro: r.rim, poste: r.post, pase: r.pass,
  defensa: (r.perD + r.intD) / 2, robo: r.steal, tapon: r.rimProt, rebote: r.oreb,
});
export function naturalTendencies(a: Attrs, heightCm: number): Record<TendKey, number> {
  const raw = tendRaw(ratings(a, heightCm, 0), a);
  const out = {} as Record<TendKey, number>;
  for (const k of TEND_KEYS) out[k] = Math.max(1, Math.min(99, Math.round(50 + (raw[k] - TEND_INFO[k].c) * TEND_INFO[k].m)));
  return out;
}

/** Defensa de equipo: presión, a qué se cierra y marcaje especial a un rival. */
export type DefFocus = 'equilibrada' | 'pintura' | 'perimetro';
/** Sistemas de ataque y de defensa (punto 12 del proyecto). */
export type OffSystem = 'equilibrado' | 'pickroll' | 'pickpop' | 'motion' | 'pacespace' | 'poste' | 'aislamientos' | 'transicion';
export type DefSystem = 'individual' | 'zona23' | 'zona32' | 'zona131' | 'switch' | 'drop' | 'hedge' | 'blitz';
export type Pace = 'lento' | 'normal' | 'rapido';
/** Marcaje especial a un rival: negarle el balón o dos contra uno. */
/** v0.25: «flotar» = dejarle tirar (a un mal tirador) para ayudar dentro. */
/**
 * v0.38: más formas de defender a uno: «trampa» = 2x1 solo cuando sale de un bloqueo; «poste» = doblarle solo de espaldas al aro;
 * «caja» = caja y uno (uno pegado a él y los otros cuatro en zona); «fisico» = cargarle de contacto.
 */
export type MarkMode = 'negar' | 'dos' | 'flotar' | 'trampa' | 'poste' | 'caja' | 'fisico';
export interface Special { id: number; mode: MarkMode; /** v0.26: lo puso el ayudante solo. */ auto?: boolean }
export const MARKS: Record<MarkMode, { label: string; to: string; hint: string }> = {
  dos: { label: '2x1', to: '2x1 a', hint: 'Van dos en cuanto la toca: casi no tira, pero alguien se queda solo siempre' },
  trampa: { label: '2x1 tras bloqueo', to: '2x1 al salir del bloqueo a', hint: 'Solo le doblan cuando usa un bloqueo: tiene que soltarla y el que bloqueó se queda solo un momento. Para bases que viven del bloqueo directo' },
  poste: { label: 'Doblar en el poste', to: 'doblar en el poste a', hint: 'Solo le doblan de espaldas al aro. Para interiores que os castigan ahí; si pasa bien, encuentra al que queda solo' },
  negar: { label: 'Negar el balón', to: 'negar el balón a', hint: 'Su defensor no le deja recibir: tira menos y a los demás les llega algo mejor. Cansa al que le defiende' },
  caja: { label: 'Caja y uno', to: 'caja y uno a', hint: 'Uno pegado a él y los otros cuatro en zona. Para equipos de un solo anotador: si hay más tiradores, os matan' },
  fisico: { label: 'Cargarle de contacto', to: 'cargar de contacto a', hint: 'Defensa de cuerpo: le entra menos y se cansa, pero le hacéis más faltas. Mejor contra finos y malos en los tiros libres' },
  flotar: { label: 'Flotar', to: 'flotar a', hint: 'Le dejáis tirar de fuera y su defensor ayuda dentro. Solo contra malos tiradores' },
};
/** v0.38: el ritmo de la defensa: dónde empieza a presionar. */
/** v0.43: «tmedia» y «ttoda» = trampas: dos saltan al que lleva el balón, a media pista o a toda. */
export type DefLine = 'atras' | 'media' | 'toda' | 'tmedia' | 'ttoda';
export const LINES: Record<DefLine, { label: string; hint: string }> = {
  atras: { label: 'Replegar', hint: 'Todos atrás: no os corren y el rival gasta más posesión; menos robos y menos cansancio. Para bajar el ritmo o contra equipos que corren' },
  media: { label: 'Media pista', hint: 'Lo normal: a partir de medio campo' },
  toda: { label: 'Toda la pista', hint: 'Presión desde el saque: más pérdidas y más ritmo; cansa y, si la superan, llegan solos al aro. Contra malos manejadores o para remontar' },
  tmedia: { label: 'Trampa a media pista', hint: 'Al pasar de medio campo, dos saltan al que la lleva: robos y contraataques si la controlan mal. Si sale bien del 2x1, atacan cinco contra tres' },
  ttoda: { label: 'Trampa a toda pista', hint: 'Tras canasta o saque, 2x1 en su campo: lo que más roba y lo que más cansa. Contra un buen base que sabe pasar, canastas fáciles' },
};
export interface Defense {
  pressure: Level;
  focus: DefFocus;
  /** Antiguo «marcaje especial» (equivale a negar el balón). */
  mark: number | null;
  system?: DefSystem;
  special?: Special | null;
  /** v0.38: un segundo rival con marcaje especial. */
  special2?: Special | null;
  /** v0.38: ritmo de la defensa (por defecto, media pista). */
  line?: DefLine;
  /**
   * v0.32: 2x1 al que esté «on fire». Lo activas tú (te lo propone el ayudante): en cada posesión se dobla al rival en
   * pista que esté on fire (ver onFire); si no hay ninguno en pista, nadie.
   */
  hotDouble?: boolean;
  /** Emparejamientos manuales: atacante rival → defensor propio. El resto, automático. */
  matchups?: Record<number, number>;
}
export const DEFAULT_DEFENSE: Defense = { pressure: 'normal', focus: 'equilibrada', mark: null, system: 'individual', special: null, matchups: {} };
/**
 * v0.13: papel de cada jugador. «rot» = automático (lo decide el entrenador según la calidad). El resto fija un
 * objetivo de minutos que el entrenador respeta de forma flexible (rendimiento, faltas y cansancio mandan).
 */
export { ROLES, type Role } from './rotation';
/** v0.15: cómo cambia cada acción según la defensa rival, el sistema propio y el espaciado. */
const ACT_VS_DEF: Partial<Record<DefSystem, Partial<Record<ActionKey, number>>>> = {
  zona23: { esquina: 1.35, bloqueos: 1.1, codo: 1.25, poste: 0.7, cortes: 0.8, penetrar: 0.85, iso: 0.8 },
  zona32: { esquina: 1.25, codo: 1.3, poste: 0.85, cortes: 0.85, penetrar: 0.9, iso: 0.8 },
  zona131: { esquina: 1.4, codo: 1.15, poste: 0.8, cortes: 0.85, penetrar: 0.85, iso: 0.85 },
  switch: { iso: 1.3, poste: 1.2, pnr: 0.8, continuacion: 0.75, bloqueos: 0.85 },
  drop: { pnr: 1.15, bote: 1.2, pop: 1.35, continuacion: 0.8 },
  hedge: { pnr: 0.9, continuacion: 1.2, pop: 1.1 },
  blitz: { pnr: 0.75, continuacion: 1.3, pop: 1.25, penetrar: 0.9 },
};
const ACT_SYS: Partial<Record<OffSystem, Partial<Record<ActionKey, number>>>> = {
  pickroll: { pnr: 1.4, continuacion: 1.4, pop: 1.1 },
  pickpop: { pop: 1.5, pnr: 1.25 },
  motion: { cortes: 1.4, bloqueos: 1.35, codo: 1.2, iso: 0.7 },
  pacespace: { esquina: 1.3, penetrar: 1.3, bote: 1.15, poste: 0.7 },
  poste: { poste: 1.5, codo: 1.3, cortes: 1.15 },
  aislamientos: { iso: 1.6, bote: 1.2, cortes: 0.8 },
  transicion: { penetrar: 1.2, bote: 1.1 },
};
const ACT_SPC: Partial<Record<Spacing, Partial<Record<ActionKey, number>>>> = {
  esquinas: { esquina: 1.4, penetrar: 1.15 },
  cinco: { pop: 1.4, penetrar: 1.2, cortes: 1.2, poste: 0.5, continuacion: 0.8 },
  cuatro: { continuacion: 1.2, esquina: 1.25, penetrar: 1.15, pop: 0.8 },
  grandes: { poste: 1.3, continuacion: 1.2, esquina: 0.8, penetrar: 0.85 },
  dos: { pnr: 2, continuacion: 1.8, pop: 1.8, esquina: 1.3, poste: 0.4, codo: 0.5, cortes: 0.7, iso: 0.7 },
};
/** v0.16: «Jugar para» un jugador (su id) o para un grupo: −1 exteriores (PG, SG, SF), −2 interiores (PF, C). */
export const FOCUS_OUT = -1;
export const FOCUS_IN = -2;
function focusFactor(focus: number | null | undefined, l: { p: { id: number; pos1: string } }): number {
  if (focus === null || focus === undefined) return 1;
  if (focus === l.p.id) return TUNE.focusMult;
  const big = l.p.pos1 === 'PF' || l.p.pos1 === 'C';
  if (focus === FOCUS_OUT) return big ? 0.85 : 1.15;
  if (focus === FOCUS_IN) return big ? 1.3 : 0.9;
  return 1;
}
/** Lo que cuesta buscar más un tipo de tiro cuando el rival lo defiende como todos (0,4 de media): el aro es lo que más se ve venir. */
const FORCED: Record<ShotKind, number> = { rim: 1.8, paint: 0.25, mid: 0.4, three: -0.55 };
/** v0.38: con dos elegidos, el balón se reparte entre los dos (cada uno, algo menos que si fuera solo para él). */
const PAIR_MULT = 1.36;
/** v0.38: marcajes especiales: cuánto lleva el balón el marcado, lo que se arriesga con él y cuánto acaba él la jugada. */
type MarkRow = Record<MarkMode | 'no', number>;
const MARK_BALL: MarkRow = { no: 1, dos: 0.6, negar: 0.5, caja: 0.5, trampa: 0.9, poste: 1, fisico: 1, flotar: 1.1 };
const MARK_TOV: MarkRow = { no: 0, dos: 0.25, negar: 0.08, caja: 0.08, trampa: 0.16, poste: 0.05, fisico: 0.05, flotar: 0 };
/** Lo que castiga un jugador que le dejen más solo: 1 si es normal, casi nada si es malo, el doble si es muy bueno. */
export const openCost = (skill: number) => Math.max(0.2, Math.min(2, 1 + (skill - 68) / 16));
export const MARK_USE: MarkRow = { no: 1, dos: 0.36, negar: 0.58, caja: 0.5, trampa: 0.8, poste: 0.9, fisico: 0.95, flotar: 1.2 };
/** v0.16: cuánto potencia tu sistema de ataque (y tu espaciado, si lo fijas) cada acción: >1 la favorece, <1 la frena. */
export function actionSystemBoost(t: Tactics | undefined, k: ActionKey): number {
  const off = t?.offense ?? 'equilibrado';
  const spc = t?.spacing ?? 'auto';
  return (ACT_SYS[off as OffSystem]?.[k] ?? 1) * (spc === 'auto' ? 1 : ACT_SPC[spc as Spacing]?.[k] ?? 1);
}
/** v0.15: en el juego de dos, el manejador (el que mejor juega el pick and roll) y el interior que bloquea. */
const twoMan = <X extends { p: { pos1: string }; r: { three: number }; fit: Record<ActionKey, number> }>(court: X[]) => {
  const handler = court.reduce((a, b) => (b.fit.pnr > a.fit.pnr ? b : a));
  const bigs = court.filter((l) => l !== handler && (l.p.pos1 === 'C' || l.p.pos1 === 'PF'));
  const screener = (bigs.length ? bigs : court.filter((l) => l !== handler)).reduce((a, b) => (Math.max(b.fit.continuacion, b.fit.pop) > Math.max(a.fit.continuacion, a.fit.pop) ? b : a));
  return { handler, screener };
};
/** El interior que se queda dentro en «cuatro abiertos y uno dentro»: el grande que menos tira. */
const insideOf = (court: { p: { pos1: string }; r: { three: number } }[]) =>
  (court.some((l) => l.p.pos1 === 'C') ? court.filter((l) => l.p.pos1 === 'C') : court.filter((l) => l.p.pos1 === 'PF')).sort((a, b) => a.r.three - b.r.three)[0] ?? null;

/** v0.13: espaciado del ataque. */
export type Spacing = 'auto' | 'normal' | 'esquinas' | 'cuatro' | 'cinco' | 'grandes' | 'dos';
export const SPACINGS: Record<Spacing, { label: string; hint: string }> = {
  auto: { label: 'Según quién esté en pista', hint: 'Cambia solo con el quinteto: cinco abiertos si el pívot tira, cuatro abiertos y uno dentro con un pívot y tres tiradores, dos grandes con dos interiores que no tiran, esquinas con dos tiradores' },
  normal: { label: 'Normal', hint: 'Sin colocación especial' },
  esquinas: { label: 'Tiradores en las esquinas', hint: 'Dos tiradores abiertos en las esquinas: más triples de esquina y más espacio para penetrar. Necesita al menos dos tiradores en pista' },
  cinco: { label: 'Cinco abiertos', hint: 'El pívot también se abre: pintura libre para penetrar, menos juego al poste y menos rebote ofensivo. Mejor con un pívot que tire' },
  cuatro: { label: 'Cuatro abiertos y uno dentro', hint: 'Cuatro jugadores lejos del aro y el pívot dentro: pintura para él, sitio para penetrar y triples abiertos. Mejor con tres tiradores y un pívot que juegue dentro' },
  dos: { label: 'Juego de dos (bloqueo con un interior)', hint: 'El base y un interior juegan el pick and roll o el pick and pop; los otros tres, abiertos. Si ayudan al que va al aro o al que tira, queda alguien solo en la esquina. Necesita un buen manejador, un interior que continúe o tire y tiradores' },
  grandes: { label: 'Dos grandes', hint: 'Dos interiores cerca del aro: más poste y rebote ofensivo, menos espacio para penetrar' },
};
export type Level = 'menos' | 'normal' | 'mas';
/** Multiplicadores de las órdenes del entrenador. */
export const LEVEL_MULT: Record<Level, number> = { menos: 0.55, normal: 1, mas: 1.6 };
export type AttackPlan = 'auto' | 'libre' | number;
/** v0.37: cuántos van al rebote en ataque. */
export type Boards = 'auto' | 'normal' | 'cargar' | 'volver';
export const BOARDS: Record<Boards, { label: string; hint: string }> = {
  auto: { label: 'Según el rival', hint: 'Tu entrenador manda cargar si los tuyos en pista rebotean mejor que los suyos, y volver si es al revés o si ganas al final' },
  normal: { label: 'Normal', hint: 'Van los interiores; los demás vuelven' },
  cargar: { label: 'Cargar el rebote', hint: 'Suben tres o cuatro: más segundas opciones, sobre todo si reboteas mejor que ellos, pero corren más y mejor' },
  volver: { label: 'Volver a defender', hint: 'Casi nadie se queda: apenas coges rebotes en ataque, y casi no te corren' },
};
export interface Tactics {
  /** Plan de tiro del equipo: cuánto buscar cada tipo de tiro. */
  shot: Record<ShotKind, Level>;
  /** Defensa del equipo. */
  defense?: Defense;
  offense?: OffSystem;
  /** v0.33: el sistema cambia según el quinteto en pista y el rival (sin elegir nada, así con «Equilibrado»). */
  offAuto?: boolean;
  pace?: Pace;
  /** Tiempos muertos automáticos: si el rival hace un parcial de `run` puntos (o los tuyos están fundidos). */
  autoTimeout?: { on: boolean; run: number };
  /** v0.13: jugar para un jugador: recibe más balones (sin cambiar sus tendencias). */
  focus?: number | null;
  /** v0.38: con otro más, juego de dos entre ellos. */
  focus2?: number | null;
  /** v0.16: «Jugar para» solo en el próximo partido (después se quita solo). */
  focusOnce?: boolean;
  /** v0.13: espaciado del ataque. */
  spacing?: Spacing;
  /** v0.37: rebote en ataque: cargarlo, volver a defender o lo que diga el ayudante según el rival (por defecto). */
  boards?: Boards;
  /** v0.36: a quién atacar: 'auto' (lo que lea el equipo: por defecto), 'libre' (cada uno a lo suyo) o el id de un defensor rival. */
  attack?: AttackPlan;
  /** v0.38: el ataque lo lleva el segundo: por dónde, con quién y contra quién (por defecto, no). */
  atkAuto?: boolean;
  /** v0.36: la defensa la elige el ayudante según el rival, antes de cada partido y durante él (por defecto, no). */
  defAuto?: boolean;
  /** v0.16: el ayudante ajusta la defensa en el descanso, como hace la IA (por defecto, sí). */
  assistant?: boolean;
  /** v0.26: el ayudante flota solo a los malos tiradores rivales cuando no hay otro marcaje especial (por defecto, sí). */
  autoFloat?: boolean;
  /** v0.16: gestión de cargas contra rivales claramente peores (por defecto, sí). */
  loadMgmt?: boolean;
  /**
   * v0.27: reparto de minutos. 'facil' (por defecto): contra un rival 3 o más de media peor (en sus 8 mejores) los
   * suplentes juegan más; 'siempre': más reparto en todos los partidos; 'normal': sin cambios.
   */
  bench?: 'normal' | 'facil' | 'siempre';
}
export const DEFAULT_TACTICS: Tactics = {
  shot: { rim: 'normal', paint: 'normal', mid: 'normal', three: 'normal' },
  defense: { ...DEFAULT_DEFENSE },
  offense: 'equilibrado',
  pace: 'normal',
  autoTimeout: { on: true, run: 8 },
};
export interface EngineTeam {
  clubId: number;
  players: EnginePlayer[];
  /** Decisiones del entrenador (solo el club del usuario). Sin ellas, todo automático. */
  lineup?: { starters: (number | null)[]; roles: Record<number, Role>; shoot?: Record<number, Level>; minutes?: Record<number, number>; posMinutes?: Record<number, Partial<Record<Pos, number>>> };
  tactics?: Tactics;
  /** Química del equipo (0-100, 50 = normal). */
  chemistry?: number;
  /** Ventaja extra en casa por el ánimo de la afición (logit, ±0,03). */
  crowd?: number;
  /** v0.43: el entrenador: ataque, defensa y dirección de partido (0-99; 74 = normal). Ver coaches.ts. */
  coach?: { atk: number; def: number; game: number };
  /** v0.43: lo que su entrenador recuerda de otros partidos contra este rival (memory.ts). */
  memo?: Memo | null;
  /** v0.27: partido importante (playoffs, eliminatorias, Copa, finales): los mejores juegan más. */
  big?: boolean;
}

/** Reparto natural de tiros de un jugador según sus atributos (sin órdenes del entrenador). */
export function shotTendencies(a: Attrs, heightCm: number): Record<ShotKind, number> {
  const r = ratings(a, heightCm, 0);
  const ex = (x: number) => Math.exp(TUNE.kindK * (x - 50));
  const w = { rim: TUNE.kind.rim * ex(r.rim), paint: TUNE.kind.paint * ex(r.post), mid: TUNE.kind.mid * ex(r.mid), three: TUNE.kind.three * ex(r.three) };
  const t = w.rim + w.paint + w.mid + w.three;
  return { rim: w.rim / t, paint: w.paint / t, mid: w.mid / t, three: w.three / t };
}

/** Códigos del relato jugada a jugada. Cada evento: [tipo, cuarto, segundos restantes, lado, p1, p2, extra]. */
export const EV = { MADE: 1, MISS: 2, FT_MADE: 3, FT_MISS: 4, OREB: 5, DREB: 6, TOV: 7, FOUL: 8, SUB: 9, START: 10, END: 11, TIMEOUT: 12, ADJUST: 13, INJ: 14 } as const;
/** Ajustes defensivos automáticos (EV.ADJUST, campo extra): cambio de emparejamiento o ayudas sobre un atacante. */
/** v0.25: 5-9, ajustes de equipo de la IA durante el partido. */
export const ADJ = { MATCH: 1, HELP: 2, DENY: 3, DOUBLE: 4, PERIM: 5, PAINT: 6, PRESS: 7, SWITCH: 8, ZONE: 9, CALM: 10, /** v0.36: cambio de plan (ver planCode); p2 = a quién marcan. */ PLAN: 11, /** v0.38: cambio de ataque: p1 y p2, los elegidos; +100 abiertos, +200 dentro; +1.000 · a por quién (id). */ ATTACK: 12 } as const;
export const DEF_KEYS: DefSystem[] = ['individual', 'zona23', 'zona32', 'zona131', 'switch', 'drop', 'hedge', 'blitz'];
const FOCUS_KEYS: DefFocus[] = ['equilibrada', 'pintura', 'perimetro'];
const LEVEL_KEYS: Level[] = ['menos', 'normal', 'mas'];
const MARK_KEYS: Special['mode'][] = ['negar', 'dos', 'flotar', 'trampa', 'poste', 'caja', 'fisico'];
const LINE_KEYS: DefLine[] = ['media', 'toda', 'atras', 'tmedia', 'ttoda'];
export const isTrap = (l: DefLine | undefined): l is 'tmedia' | 'ttoda' => l === 'tmedia' || l === 'ttoda';
/**
 * v0.43: trampas. En cuántas posesiones de las que se pueden (a toda pista, solo tras canasta o saque) saltan dos; y, a
 * igualdad entre los que saltan y los que la suben, en cuántas acaban en pérdida y en cuántas la superan.
 */
/** v0.43: lo que mueve la química (logit con 100 frente a 50): antes, 0,05 y solo en ataque. */
export const CHEM = { off: 0.08, def: 0.05 } as const;
/** Puntos de más (o de menos) por partido que da una química frente a 50, medidos con 2.000 partidos por caso. */
export const chemPoints = (c: number): number => (c >= 50 ? 0.082 : 0.052) * (c - 50);
export const TRAP = {
  tmedia: { p: 0.5, steal: 0.088, out: 0.4 },
  ttoda: { p: 0.68, steal: 0.092, out: 0.46 },
} as const;
const lgt = (p: number) => Math.log(p / (1 - p));
const sgm = (x: number) => 1 / (1 + Math.exp(-x));
/** Lo bueno que es uno saltando a un 2x1, y lo bien que salen de él el que la lleva y el que se ofrece. */
export const trapper = (r: { steal: number; perD: number }, a: { ant: number; agi: number; spd: number }) => 0.4 * r.steal + 0.25 * r.perD + 0.15 * a.ant + 0.1 * a.agi + 0.1 * a.spd;
export const escaper = (h: { handle: number; pass: number }, m: { handle: number; pass: number }) => 0.5 * h.handle + 0.2 * h.pass + 0.18 * m.pass + 0.12 * m.handle;
/** Con la diferencia entre unos y otros: probabilidad de pérdida y, si no la hay, de superar la trampa. */
export const trapOdds = (line: 'tmedia' | 'ttoda', edge: number) => ({ steal: sgm(lgt(TRAP[line].steal) + 0.06 * edge), out: sgm(lgt(TRAP[line].out) - 0.05 * edge) });
/** Un plan de defensa en el campo extra de EV.ADJUST: 11 + 100 · sistema + 1.000 · prioridad + 10.000 · presión + 100.000 · marcaje + 1.000.000 · ritmo. */
export const planCode = (p: DefPlan) => ADJ.PLAN + 100 * DEF_KEYS.indexOf(p.system) + 1000 * FOCUS_KEYS.indexOf(p.focus) + 10000 * LEVEL_KEYS.indexOf(p.pressure) + 100000 * (p.special ? MARK_KEYS.indexOf(p.special.mode) + 1 : 0) + 1000000 * LINE_KEYS.indexOf(p.line ?? 'media');
export const planOf = (extra: number, mark: number): DefPlan => {
  const d = (n: number) => Math.floor(extra / n) % 10;
  return { system: DEF_KEYS[d(100)] ?? 'individual', focus: FOCUS_KEYS[d(1000)] ?? 'equilibrada', pressure: LEVEL_KEYS[d(10000)] ?? 'normal', special: d(100000) && mark ? { id: mark, mode: MARK_KEYS[d(100000) - 1]! } : null, line: LINE_KEYS[d(1000000)] ?? 'media' };
};
/**
 * v0.12: para qué entra un jugador en un cambio manual. «normal»: juega al menos 2 minutos (salvo faltas o
 * agotamiento). «def» / «off»: lo mismo, pero en un final igualado el entrenador puede cambiarlo antes cuando
 * le toque atacar (si entró para defender) o defender (si entró para atacar). «def» además se encarga del
 * atacante rival más peligroso que pueda defender; «off» tira más.
 */
export type SubRole = 'normal' | 'def' | 'off';
export const SUB_ROLES: Record<SubRole, string> = { normal: 'Normal', def: 'Para defender', off: 'Para atacar' };
export const KIND_CODE: Record<ShotKind, number> = { rim: 0, paint: 1, mid: 2, three: 3 };

/** Órdenes del entrenador durante un partido en directo, aplicadas al empezar la posesión número `at`. */
export type Intervention =
  | { at: number; side: 0 | 1; kind: 'sub'; in: number; out: number; role?: SubRole }
  | { at: number; side: 0 | 1; kind: 'timeout' }
  | { at: number; side: 0 | 1; kind: 'plan'; shot: Tactics['shot'] }
  | { at: number; side: 0 | 1; kind: 'auto'; on: boolean }
  /** `auto`: la elige el ayudante según el rival. */
  | { at: number; side: 0 | 1; kind: 'defense'; defense: Defense; auto?: boolean }
  /** v0.36: a quién atacar. */
  | { at: number; side: 0 | 1; kind: 'attack'; target: AttackPlan }
  /** v0.38: el plan de ataque entero, o que lo lleve el segundo. */
  | { at: number; side: 0 | 1; kind: 'atkset'; set: AtkSet; auto?: boolean }
  | { at: number; side: 0 | 1; kind: 'offense'; offense: OffSystem; pace: Pace; auto?: boolean }
  | { at: number; side: 0 | 1; kind: 'autoTimeout'; on: boolean; run: number }
  | { at: number; side: 0 | 1; kind: 'play'; play: PlayKey; target?: number }
  /** `auto`: que decida el ayudante (faltas y reloj). */
  | { at: number; side: 0 | 1; kind: 'clutch'; foul: boolean; hold: boolean; auto?: boolean }
  /** `pair`: el segundo, para jugar entre los dos (v0.38). */
  | { at: number; side: 0 | 1; kind: 'focus'; target: number | null; pair?: number | null }
  | { at: number; side: 0 | 1; kind: 'spacing'; spacing: Spacing }
  /** v0.37: rebote en ataque. */
  | { at: number; side: 0 | 1; kind: 'boards'; boards: Boards };

/**
 * Jugadas diseñadas (v0.10) para la siguiente posesión propia. Justo después de un tiempo muerto (2 posesiones
 * o menos) suman +0,10 de logit al acierto; si no, +0,04. Las de tirador, bloqueo y poste llevan asistencia.
 */
export type PlayKey = 'tirador' | 'estrella' | 'poste' | 'pnr' | 'aclarado' | 'spanish';
export const PLAYS: Record<PlayKey, { label: string; hint: string }> = {
  tirador: { label: 'Bloqueo para el tirador', hint: 'Indirectos para liberar a tu mejor tirador de tres (o al que elijas)' },
  estrella: { label: 'Balón a la estrella', hint: 'Tu jugador de más uso ataca como prefiera' },
  poste: { label: 'Balón al poste', hint: 'Juego interior para tu mejor poste bajo' },
  pnr: { label: 'Pick and roll central', hint: 'Bloqueo directo: el manejador ataca el aro' },
  aclarado: { label: 'Aclarado', hint: 'Todos abren el campo y el elegido juega uno contra uno' },
  // v0.17
  spanish: { label: 'Spanish pick and roll', hint: 'Bloqueo directo y, a la vez, un bloqueo por detrás al defensor del que continúa: mate del interior, triple del que bloquea por detrás o tiro del manejador' },
};

export interface DefNow { system: DefSystem; pressure: Level; focus: DefFocus; special: Special | null; special2?: Special | null; line?: DefLine }
/** Foto del partido al empezar cada posesión (solo en directo). */
export interface Snapshot {
  i: number;
  period: number;
  clock: number;
  score: [number, number];
  court: [number[], number[]];
  energy: Record<number, number>;
  fouls: Record<number, number>;
  teamFouls: [number, number];
  /** Parcial en curso de cada equipo (puntos seguidos sin que anote el rival). */
  run: [number, number];
  /** Tiempos muertos que le quedan a cada equipo en esta parte. */
  tLeft: [number, number];
  /** Emparejamientos vigentes: atacante → defensor, para cada equipo atacante. */
  match: [Record<number, number>, Record<number, number>];
  /** v0.25: defensa vigente de cada equipo (sistema, presión, a qué cierra y marcaje especial). */
  defs?: [DefNow, DefNow];
  /** v0.33: lo que juega cada quinteto (sistemas y motivo) y posesiones y puntos con cada sistema hasta ahora. */
  offs?: [OffMix, OffMix];
  sys?: [number[], number[]];
  /** v0.37: rebote en ataque de cada equipo: ventaja con los que están en pista (0 = normal) y lo que hacen (1 cargan, −1 vuelven). */
  boards?: [{ edge: number; now: -1 | 0 | 1 }, { edge: number; now: -1 | 0 | 1 }];
  /** v0.38: el plan de ataque en marcha de cada uno. */
  atk?: [AtkSet, AtkSet];
}

export interface GameResult {
  score: [number, number];
  ot: number;
  poss: [number, number];
  box: Map<number, number[]>;
  side: Map<number, 0 | 1>;
  /** v0.11: segundos de cada jugador en cada puesto (PG..C). */
  slotSec: Map<number, number[]>;
  starters: Set<number>;
  /** Por tiro: jugador, x, y, empaquetado (zona | acierto<<4 | asistido<<5 | taponado<<6 | rebote<<7 | cuarto<<8). */
  shots: number[];
  pbp: number[][] | null;
  timeline?: Snapshot[];
  /** Quintetos de cada equipo: «ids ordenados» → [segundos, puntos a favor, puntos en contra]. */
  units: [Map<string, number[]>, Map<string, number[]>];
  /** v0.15: por jugador, [usos, puntos] de cada acción (orden de ACTION_KEYS). */
  acts: Map<number, number[]>;
  /** v0.24: lesionados durante el partido (se retiran y no vuelven). */
  injuries: number[];
  /** v0.33: [posesiones, puntos] con cada sistema de ataque (orden de OFF_KEYS), por equipo. */
  sys?: [number[], number[]];
  /** v0.38: finales igualados (5 minutos finales o prórroga, a 5 puntos o menos): por jugador, puntos, tiros, metidos, libres y metidos. */
  late: Map<number, number[]>;
}

export interface R {
  three: number; mid: number; rim: number; post: number; ft: number; pass: number; handle: number; usage: number;
  oreb: number; dreb: number; perD: number; intD: number; rimProt: number; steal: number; foulDraw: number;
  disc: number; sta: number; clutch: number; help: number;
}
interface Live {
  p: EnginePlayer;
  r: R;
  /** v0.33: media en su puesto. */
  q: number;
  /** Desplazamiento de cada tendencia respecto a la natural, en unidades del motor (0 sin ajustes). */
  d: Record<TendKey, number>;
  kindW: Record<ShotKind, number>;
  usageMult: number;
  /** v0.36: tiros que lleva de cada tipo (aro, pintura, media, triple): lo que ve el entrenador rival. */
  kn: number[];
  /** Cansancio acumulado con el que llega al partido (0-1). */
  fat: number;
  energy: number;
  fouls: number;
  box: number[];
  onCourt: boolean;
  /** Segundos jugados en cada puesto (PG..C). */
  slotSec: number[];
  /** v0.11: momento (segundos de partido) del último cambio que le afectó. */
  since: number;
  /** v0.12: entró por un cambio manual en este tramo (se respeta al menos MANUAL_PIN segundos). */
  manual: boolean;
  /** v0.12: para qué está en pista: cambio manual normal, especialista defensivo u ofensivo. */
  role: SubRole | null;
  /** v0.15: sus tres acciones de ataque, lo que encaja cada una y lo que se espera de media (las suyas y las automáticas). */
  acts: ActionKey[];
  fit: Record<ActionKey, number>;
  prof: ReturnType<typeof actionProfile>;
  autoProf: ReturnType<typeof actionProfile>;
  /** Más o menos tiros según cuánto quiere el balón con sus acciones (respecto a las automáticas). */
  actU: number;
  /** [usos, puntos] por acción. */
  act: number[];
  /** v0.38: mano caliente: sube con cada canasta de campo seguida (hasta 3) y baja con los fallos (hasta −1,2). */
  heat: number;
  /** v0.24: se ha lesionado y no vuelve a jugar este partido. */
  injured: boolean;
}
interface Side {
  idx: 0 | 1;
  all: Live[];
  court: Live[]; // 5, ordenados por hueco PG..C
  teamFouls: number;
}

const sig = (x: number) => 1 / (1 + Math.exp(-x));
const ACTION_KEYS_N = 13;
/** Peso de una acción en su lista (0 si no la tiene). */
const prioOf = (l: { acts: ActionKey[] }, k: ActionKey) => { const i = l.acts.indexOf(k); return i < 0 ? 0 : ACT_PRIO[i]!; };
const logit = (p: number) => Math.log(p / (1 - p));

/**
 * Valores de juego a partir de los atributos. v0.17: la altura pesa menos en defensa y rebote, y cuentan también la
 * envergadura (frente a la normal: altura + 5 cm), el salto, la anticipación, la colocación (IQ) y las ayudas. Un
 * ala-pívot bajo que sabe colocarse y tiene brazos largos protege el aro; un pívot alto sin timing, menos.
 */
export function ratings(a: Attrs, heightCm: number, form: number, wingspanCm?: number): R {
  const h = (heightCm - 200) * 0.6;
  const reach = Math.max(-6, Math.min(8, ((wingspanCm ?? heightCm + 5) - heightCm - 5) * 0.45));
  return {
    three: a.sht3 + 0.1 * (a.offb - 50) + form,
    mid: 0.7 * a.sht2 + 0.3 * a.cre + form,
    rim: 0.5 * a.fin + 0.25 * a.drive + 0.125 * (a.str + a.jmp) + h * 0.5 + form,
    post: 0.6 * a.post + 0.2 * a.str + 0.2 * a.fin + h * 0.5 + form,
    ft: a.ft + form * 0.5,
    pass: 0.5 * a.pas + 0.5 * a.vis,
    handle: 0.6 * a.hdl + 0.25 * a.iq + 0.15 * a.vis,
    usage: 0.4 * a.cre + 0.15 * a.drive + 0.15 * Math.max(a.sht3, a.sht2) + 0.15 * a.post * 0.6 + 0.15 * a.fin,
    oreb: 0.6 * a.oreb + 0.15 * a.jmp + 0.15 * a.str + 0.1 * a.ant + 0.65 * h + 0.5 * reach,
    dreb: 0.55 * a.dreb + 0.15 * a.jmp + 0.15 * a.str + 0.15 * a.iq + 0.65 * h + 0.5 * reach,
    perD: 0.55 * a.perd + 0.15 * a.agi + 0.15 * a.spd + 0.15 * a.ant + 0.2 * reach,
    intD: 0.55 * a.intd + 0.2 * a.str + 0.1 * a.jmp + 0.15 * a.ant + h * 0.45 + 0.4 * reach,
    rimProt: 0.4 * a.blk + 0.2 * a.intim + 0.15 * a.intd + 0.1 * a.ant + 0.15 * a.hlpd + 0.85 * h + 0.8 * reach,
    steal: 0.5 * a.stl + 0.5 * a.ant,
    foulDraw: 0.4 * a.drive + 0.3 * a.fin + 0.3 * a.str,
    disc: a.disc,
    sta: a.sta,
    clutch: a.clutch,
    help: a.hlpd,
  };
}

/** v0.34: lo que se quita al que se pasa del tope se reparte entre los demás según lo que ya iban a tirar. */
function capShare(share: number[], wish: number[], free: number, k: number): number {
  let used = 0;
  let rest = 0;
  for (let i = 0; i < share.length; i++) {
    if (share[i]! > free) used += share[i]!;
    else rest += wish[i]!;
  }
  if (share[k]! > free || rest <= 0) return share[k]!;
  return ((1 - used) * wish[k]!) / rest;
}
function weighted<T>(rng: Rng, items: T[], w: (t: T) => number): T {
  let total = 0;
  const ws = items.map((it) => {
    // v0.31: un lesionado que aún no ha salido (se cambia en la siguiente parada) ya no participa en la jugada.
    const x = (it as { injured?: boolean }).injured ? 1e-12 : Math.max(1e-9, w(it));
    total += x;
    return x;
  });
  let r = rng.next() * total;
  for (let i = 0; i < items.length; i++) {
    r -= ws[i]!;
    if (r <= 0) return items[i]!;
  }
  return items[items.length - 1]!;
}

/* ───────────── Sistemas tácticos ───────────── */

type KindW = Record<ShotKind, number>;
const K1: KindW = { rim: 1, paint: 1, mid: 1, three: 1 };
/**
 * Efectos de cada sistema de ataque: reparto de tiros, asistencias, pérdidas, ritmo y transición.
 * Son pequeños a propósito: lo que más pesa es el encaje con los jugadores (fit).
 */
export const OFF_SYS: Record<OffSystem, { label: string; hint: string; w: KindW; ast: number; tov: number; trans: number; sec: number; usage: number }> = {
  equilibrado: { label: 'Equilibrado', hint: 'Sin sistema dominante: cada uno juega a lo suyo', w: K1, ast: 0, tov: 0, trans: 1, sec: 1, usage: 1 },
  pickroll: { label: 'Pick & Roll', hint: 'Bloqueo y continuación: necesita un buen manejador y un interior que finalice', w: { rim: 1.18, paint: 0.95, mid: 1.05, three: 0.95 }, ast: 0.12, tov: 0.03, trans: 1, sec: 1, usage: 1 },
  pickpop: { label: 'Pick & Pop', hint: 'Bloqueo y apertura: manejador y un interior que tire', w: { rim: 0.92, paint: 0.9, mid: 1.12, three: 1.12 }, ast: 0.12, tov: 0.02, trans: 1, sec: 1, usage: 1 },
  motion: { label: 'Motion', hint: 'Movimiento de balón y jugadores: pase, IQ y juego sin balón', w: K1, ast: 0.28, tov: -0.04, trans: 1, sec: 1.04, usage: 0.8 },
  pacespace: { label: 'Pace & Space', hint: 'Abrir la pista y tirar de tres: necesita tiradores', w: { rim: 1.06, paint: 0.8, mid: 0.72, three: 1.3 }, ast: 0.08, tov: 0, trans: 1.15, sec: 0.96, usage: 1 },
  poste: { label: 'Juego al poste', hint: 'Balones dentro: necesita un interior de poste bajo', w: { rim: 1.04, paint: 1.55, mid: 0.9, three: 0.88 }, ast: -0.05, tov: 0.02, trans: 0.9, sec: 1.06, usage: 1 },
  aislamientos: { label: 'Aislamientos', hint: 'Balón a la estrella: necesita un gran creador', w: { rim: 1.02, paint: 0.95, mid: 1.15, three: 0.95 }, ast: -0.3, tov: -0.02, trans: 0.95, sec: 1.05, usage: 1.6 },
  transicion: { label: 'Transición rápida', hint: 'Correr siempre: necesita velocidad y fondo físico', w: { rim: 1.12, paint: 0.95, mid: 0.9, three: 1.02 }, ast: 0.02, tov: 0.05, trans: 1.7, sec: 0.92, usage: 1 },
};
/** Efectos de cada sistema defensivo sobre el ataque rival. */
export const DEF_SYS: Record<DefSystem, { label: string; hint: string; w: KindW; make: KindW; tov: number; oreb: number; drain: number; ast: number }> = {
  individual: { label: 'Individual', hint: 'Cada uno con su par: necesita buenos defensores exteriores', w: K1, make: { rim: 0, paint: 0, mid: 0, three: 0 }, tov: 0, oreb: 0, drain: 1, ast: 0 },
  zona23: { label: 'Zona 2-3', hint: 'Cierra la pintura; deja triples. Necesita ayudas y un protector del aro', w: { rim: 0.84, paint: 0.85, mid: 1.08, three: 1.12 }, make: { rim: -0.14, paint: -0.14, mid: 0.02, three: 0.03 }, tov: 0, oreb: 0.12, drain: 0.97, ast: 0.05 },
  zona32: { label: 'Zona 3-2', hint: 'Protege el perímetro; sufre en el poste', w: { rim: 1.05, paint: 1.12, mid: 0.98, three: 0.88 }, make: { rim: 0.06, paint: 0.08, mid: 0.04, three: -0.04 }, tov: 0.02, oreb: 0.1, drain: 0.98, ast: 0 },
  zona131: { label: 'Zona 1-3-1', hint: 'Trampas en las bandas: más pérdidas, esquinas abiertas', w: { rim: 0.95, paint: 0.98, mid: 1, three: 1.08 }, make: { rim: 0.04, paint: 0.03, mid: 0.03, three: 0.11 }, tov: 0.12, oreb: 0.12, drain: 1.05, ast: 0.05 },
  switch: { label: 'Cambios (switch)', hint: 'Cambiar en todos los bloqueos: frena el pase, pero genera desajustes', w: K1, make: { rim: 0, paint: 0.05, mid: 0, three: -0.02 }, tov: 0.02, oreb: 0, drain: 1, ast: -0.12 },
  drop: { label: 'Drop', hint: 'El pívot se hunde: protege el aro y concede media distancia', w: { rim: 0.88, paint: 0.95, mid: 1.15, three: 1 }, make: { rim: -0.08, paint: -0.05, mid: 0.06, three: 0.01 }, tov: -0.03, oreb: -0.05, drain: 0.97, ast: 0 },
  hedge: { label: 'Hedge', hint: 'El pívot sale fuerte al manejador: más pérdidas, más desgaste', w: K1, make: { rim: 0.02, paint: 0, mid: -0.03, three: 0.02 }, tov: 0.08, oreb: 0, drain: 1.05, ast: 0.05 },
  blitz: { label: 'Blitz (2x1 al bloqueo)', hint: 'Doble marcaje al manejador: muchas pérdidas o tiros liberados', w: { rim: 1.05, paint: 1, mid: 0.95, three: 1.05 }, make: { rim: 0.15, paint: 0.12, mid: 0.11, three: 0.16 }, tov: 0.17, oreb: 0, drain: 1.08, ast: 0.15 },
};
/** Interacciones ataque contra defensa (logit en el acierto del ataque y en las pérdidas). */
export const VS: Partial<Record<OffSystem, Partial<Record<DefSystem, { make?: Partial<KindW>; tov?: number }>>>> = {
  pickroll: { drop: { make: { mid: 0.06, rim: -0.05 } }, hedge: { tov: 0.05 }, switch: { make: { paint: 0.04 } } },
  pickpop: { drop: { make: { three: 0.08, mid: 0.06 } }, switch: { make: { three: -0.04 } } },
  pacespace: { zona23: { make: { three: 0.06 } }, zona131: { make: { three: 0.04 } }, zona32: { make: { three: 0.02 } } },
  poste: { zona23: { make: { paint: -0.08 } }, switch: { make: { paint: 0.08 } } },
  aislamientos: { switch: { make: { mid: -0.03, rim: -0.03 } }, zona23: { make: { rim: -0.06, mid: -0.04 } } },
  motion: { switch: { make: { three: 0.03, rim: 0.03 } }, blitz: { make: { three: 0.05 } } },
  transicion: { zona23: { make: { rim: 0.03 } } },
};

const bigs = <X extends { p: EnginePlayer }>(ps: X[]) => ps.filter((x) => x.p.pos1 === 'PF' || x.p.pos1 === 'C' || x.p.height_cm >= 204);
const mx = (xs: number[]) => (xs.length ? Math.max(...xs) : 40);
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 40);
const lk = (ps: EnginePlayer[]) => ps.map((p) => ({ p, r: ratings(p.attrs, p.height_cm, 0, p.wingspan_cm) }));
/** Lo que tiene un quinteto para cada sistema de ataque (en la escala de los atributos). */
function offRaw(ps: EnginePlayer[]): Record<OffSystem, number> {
  const L = lk(ps);
  const handler = mx(L.map((x) => 0.6 * x.r.handle + 0.4 * x.r.pass));
  const B = bigs(L);
  return {
    equilibrado: 0,
    pickroll: 0.5 * handler + 0.5 * mx(B.map((x) => x.r.rim)),
    pickpop: 0.5 * handler + 0.5 * mx(B.map((x) => Math.max(x.r.three, x.r.mid))),
    motion: mean(L.map((x) => 0.5 * x.r.pass + 0.25 * x.p.attrs.iq + 0.25 * x.p.attrs.offb)),
    pacespace: mean(L.map((x) => x.r.three).sort((a, b) => b - a).slice(0, 4)),
    poste: mx(L.map((x) => x.r.post)),
    aislamientos: mx(L.map((x) => 0.6 * x.r.usage + 0.4 * Math.max(x.r.mid, x.r.rim, x.r.three))),
    transicion: mean(L.map((x) => (x.p.attrs.spd + x.p.attrs.agi + x.p.attrs.sta) / 3)),
  };
}
function defRaw(ps: EnginePlayer[]): Record<DefSystem, number> {
  const L = lk(ps);
  return {
    individual: mean(L.map((x) => x.r.perD)),
    zona23: 0.5 * mean(L.map((x) => x.r.help)) + 0.5 * mx(L.map((x) => x.r.rimProt)),
    zona32: mean(L.map((x) => (x.r.perD + x.r.help) / 2)),
    zona131: mean(L.map((x) => (x.r.steal + x.r.help) / 2)),
    switch: mean(L.map((x) => Math.min(x.r.perD, x.r.intD))) + 12,
    drop: mx(L.map((x) => x.r.rimProt)),
    hedge: mean(bigs(L).map((x) => (x.p.attrs.agi + x.p.attrs.spd + x.p.attrs.pnr) / 3)),
    blitz: mean(L.map((x) => x.r.steal)),
  };
}
/**
 * v0.36: encaje de un quinteto con cada sistema, en puntos sobre (+) o bajo (−) lo que le corresponde a su nivel. Antes
 * se medía contra un número fijo y, con la escala nueva, en la ACB casi todos los sistemas daban el máximo.
 */
export function offFits(ps: EnginePlayer[]): Record<OffSystem, number> {
  const v = offRaw(ps);
  const ks = OFF_KEYS.filter((k) => k !== 'equilibrado');
  const lvl = ks.reduce((a, k) => a + v[k] - OFF_C[k], 0) / ks.length;
  for (const k of ks) v[k] -= OFF_C[k] + lvl;
  return v;
}
export function defFits(ps: EnginePlayer[]): Record<DefSystem, number> {
  const v = defRaw(ps);
  const ks = Object.keys(DEF_C) as DefSystem[];
  const lvl = ks.reduce((a, k) => a + v[k] - DEF_C[k], 0) / ks.length;
  for (const k of ks) v[k] -= DEF_C[k] + lvl;
  return v;
}
export const OFF_KEYS: OffSystem[] = ['equilibrado', 'pickroll', 'pickpop', 'motion', 'pacespace', 'poste', 'aislamientos', 'transicion'];
/** v0.33: sin elegir nada (o con «Equilibrado» de antes) el ataque se adapta al quinteto; si eliges un sistema, ese. */
export const isOffAuto = (t?: Pick<Tactics, 'offense' | 'offAuto'> | null): boolean => t?.offAuto ?? (t?.offense ?? 'equilibrado') === 'equilibrado';
/** v0.33: lo que juega un quinteto: sistemas con su parte de las posesiones y el motivo del primero. */
export interface OffMix { mix: [OffSystem, number][]; why: { k: 'poste' | 'tiradores' | 'pnr' | 'pop' | 'iso' | 'correr' | 'pase' | 'zona' | 'nada'; a?: number; b?: number; n?: number } }
/** Lo normal de cada sistema respecto al nivel del quinteto (medido en la ACB, la Primera FEB y las plantillas de calibración). */
export const OFF_C: Record<OffSystem, number> = { equilibrado: 0, pickroll: 3.6, pickpop: 2.3, motion: -10, pacespace: 0.8, poste: 10.7, aislamientos: 4.5, transicion: -11.6 };
export const DEF_C: Record<DefSystem, number> = { individual: -3.6, zona23: 6.9, zona32: -2.2, zona131: -1.8, switch: -0.5, drop: 14.7, hedge: -10.6, blitz: -2.9 };
/** Ventaja (logit) por encaje: ±0,018 por punto, con tope de ±0,18. */
export const fitBonus = (fit: number) => Math.max(-0.18, Math.min(0.18, 0.018 * fit));

export function simulateGame(home: EngineTeam, away: EngineTeam, seed: number, opts: { pbp?: boolean; interventions?: Intervention[]; timeline?: boolean } = {}): GameResult {
  const rng = new Rng(seed);
  const T = TUNE;
  const pbp: number[][] | null = opts.pbp ? [] : null;
  const shots: number[] = [];
  const score: [number, number] = [0, 0];
  const poss: [number, number] = [0, 0];
  let period = 1;
  let clock = 600;

  const mkSide = (t: EngineTeam, idx: 0 | 1): Side => {
    const all = t.players.map<Live>((p) => {
      const form = (rng.next() + rng.next() + rng.next() - 1.5) * T.formSd * 1.4 * (1 - p.attrs.cons / 150) + ((p.morale ?? 65) - 65) / 35 * T.moraleEffect + (p.form ?? 0) * T.formCarry;
      const r = ratings(p.attrs, p.height_cm, form, p.wingspan_cm);
      if (p.clutchTrait) r.clutch += 24 * p.clutchTrait;
      const ex = (x: number) => Math.exp(T.kindK * (x - 50));
      const d = { uso: 0, tres: 0, media: 0, aro: 0, poste: 0, bote: 0, contacto: 0, pase: 0, riesgo: 0, defensa: 0, robo: 0, tapon: 0, rebote: 0 } as Record<TendKey, number>;
      if (p.tend) {
        const nat = naturalTendencies(p.attrs, p.height_cm);
        for (const k of TEND_KEYS) if (p.tend[k] !== undefined) d[k] = (p.tend[k]! - nat[k]) / TEND_INFO[k].m;
      }
      const fat = Math.max(0, Math.min(1, p.fatigue ?? 0));
      const fit = actionFit(p.attrs, p.height_cm);
      const acts = resolveActions(p.actions, fit, p.pos1);
      const prof = actionProfile(acts, fit);
      const autoProf = actionProfile(autoActions(fit, p.pos1), fit);
      return {
        p, r, q: overall(p.attrs, p.pos1, p.height_cm), d, fat, energy: 1 - 0.22 * fat, heat: 0, fouls: 0, injured: false, onCourt: false, slotSec: [0, 0, 0, 0, 0], since: -999, manual: false, role: null,
        acts, fit, prof, autoProf, actU: Math.exp(T.actUsage * (prof.onBall - autoProf.onBall)), act: new Array(ACTION_KEYS_N * 2).fill(0),
        box: new Array(BOX_FIELDS.length).fill(0),
        // Sin el plan del entrenador: el plan se aplica al elegir el tiro y puede cambiar en directo.
        kindW: { rim: T.kind.rim * ex(r.rim + d.aro), paint: T.kind.paint * ex(r.post + d.poste), mid: T.kind.mid * ex(r.mid + d.media), three: T.kind.three * ex(r.three + d.tres) },
        usageMult: LEVEL_MULT[t.lineup?.shoot?.[p.id] ?? 'normal'], kn: [0, 0, 0, 0],
      };
    });
    return { idx, all, court: [], teamFouls: 0 };
  };
  const sides: [Side, Side] = [mkSide(home, 0), mkSide(away, 1)];
  const plans: Tactics['shot'][] = [{ ...(home.tactics?.shot ?? DEFAULT_TACTICS.shot) }, { ...(away.tactics?.shot ?? DEFAULT_TACTICS.shot) }];
  const autoOn = [true, true];
  const defs: Defense[] = [{ ...DEFAULT_DEFENSE, ...home.tactics?.defense }, { ...DEFAULT_DEFENSE, ...away.tactics?.defense }];
  const teamsIn = [home, away];
  const isAI = [!home.lineup, !away.lineup];
  const offSys: OffSystem[] = [home.tactics?.offense ?? 'equilibrado', away.tactics?.offense ?? 'equilibrado'];
  /** v0.33: sistema de la posesión en curso y si se elige según quién esté en pista. */
  const curSys: [OffSystem, OffSystem] = [offSys[0]!, offSys[1]!];
  const offAuto = [isAI[0] || isOffAuto(home.tactics), isAI[1] || isOffAuto(away.tactics)];
  /** v0.33: posesiones y puntos con cada sistema (orden de OFF_KEYS), por equipo. */
  const sysStats: [number[], number[]] = [new Array(OFF_KEYS.length * 2).fill(0), new Array(OFF_KEYS.length * 2).fill(0)];
  const paces: Pace[] = [home.tactics?.pace ?? 'normal', away.tactics?.pace ?? 'normal'];
  const focusOn: (number | null)[] = [home.tactics?.focus ?? null, away.tactics?.focus ?? null];
  /** v0.38: el segundo de «jugar para»: con los dos en pista, juego de dos entre ellos. */
  const pairOn: (number | null)[] = [home.tactics?.focus2 ?? null, away.tactics?.focus2 ?? null];
  const spacings: Spacing[] = [home.tactics?.spacing ?? 'auto', away.tactics?.spacing ?? 'auto'];
  // v0.37: rebote en ataque, y cómo quedó el último ataque de cada uno (si cargó, el rival corre más).
  const boards: Boards[] = [home.tactics?.boards ?? 'auto', away.tactics?.boards ?? 'auto'];
  const sent: number[] = [0, 0];
  /** v0.43: acaba de robar en una trampa: sale corriendo con la defensa descolocada. */
  const sprint = [false, false];
  /** v0.15: espaciado real de un quinteto («según quién esté en pista»). */
  const effSpacing = (sp: Spacing, court: Live[]): Exclude<Spacing, 'auto'> => {
    if (sp !== 'auto') return sp;
    const shooters = court.filter((l) => l.r.three >= 62).length;
    const bigs = court.filter((l) => l.p.pos1 === 'C' || l.p.pos1 === 'PF');
    const bigShooters = bigs.filter((l) => l.r.three >= 55).length;
    const inside = bigs.length - bigShooters;
    if (bigShooters >= 1 && inside === 0 && shooters >= 3) return 'cinco';
    if (inside === 1 && shooters >= 3) return 'cuatro';
    if (inside >= 2) return 'grandes';
    if (shooters >= 2) return 'esquinas';
    return 'normal';
  };
  /** Lo que funciona cada partido: [usos, puntos] por acción y equipo. */
  const teamAct: [number[], number[]] = [new Array(ACTION_KEYS_N * 2).fill(0), new Array(ACTION_KEYS_N * 2).fill(0)];
  const autoTO = [home.tactics?.autoTimeout ?? { on: true, run: isAI[0] ? 9 : 8 }, away.tactics?.autoTimeout ?? { on: true, run: isAI[1] ? 9 : 8 }];
  const chem = [((home.chemistry ?? 50) - 50) / 50, ((away.chemistry ?? 50) - 50) / 50];
  const PACE = { lento: { sec: 1.14, trans: 0.7 }, normal: { sec: 1, trans: 1 }, rapido: { sec: 0.88, trans: 1.35 } } as const;
  /** Parciales: puntos seguidos de cada equipo sin que anote el rival. */
  const runPts: [number, number] = [0, 0];
  /** Tiempos muertos que quedan en esta parte (FIBA: 2 en la primera, 3 en la segunda, 1 por prórroga). */
  const tLeft: [number, number] = [2, 2];
  const lastTO: [number, number] = [-99, -99];
  /** Jugada diseñada para la siguiente posesión propia; faltas tácticas y agotar posesión en los finales. */
  const playCall: [{ play: PlayKey; target?: number } | null, { play: PlayKey; target?: number } | null] = [null, null];
  const foulMode = [false, false];
  const holdMode = [false, false];
  /** Tras un tiempo muerto, unas posesiones de concentración extra. */
  const focusUntil: [number, number] = [-1, -1];
  let possIdx = 0;
  /** El factor de «jugar para»: uno, dos o un grupo. */
  const focusX = (o: number, l: Live): number => {
    const a = focusOn[o], b = pairOn[o];
    if (a && b && a > 0 && b > 0 && a !== b && sides[o]!.court.some((x) => x.p.id === a) && sides[o]!.court.some((x) => x.p.id === b)) return l.p.id === a || l.p.id === b ? PAIR_MULT : 1;
    // Si uno de los dos está sentado, se juega para el otro.
    if (b && b > 0 && !(a && sides[o]!.court.some((x) => x.p.id === a))) return focusFactor(b, l);
    return focusFactor(a, l);
  };
  /** El compañero del juego de dos (si están los dos en pista). */
  const mateOf = (o: number, l: Live): Live | null => {
    const a = focusOn[o], b = pairOn[o];
    if (!a || !b || a <= 0 || a === b) return null;
    const id = l.p.id === a ? b : l.p.id === b ? a : 0;
    return id ? sides[o]!.court.find((x) => x.p.id === id && !x.injured) ?? null : null;
  };
  const timeline: Snapshot[] | undefined = opts.timeline ? [] : undefined;
  const pending = [...(opts.interventions ?? [])].sort((a, b) => a.at - b.at);
  const planMult = (s: Side, k: ShotKind) => LEVEL_MULT[plans[s.idx]![k]];
  const ev = (type: number, side: number, p1 = 0, p2 = 0, extra = 0, y = 0, steps: number[] = []) => pbp?.push([type, period, Math.ceil(clock), side, p1, p2, extra, possIdx, y, ...steps]);

  const eff = (l: Live, x: number) => x - (1 - l.energy) * T.fatiguePenalty;
  /** v0.24: fuera del partido: eliminado por faltas o lesionado. */
  const gone = (l: Live) => l.fouls >= 5 || l.injured;
  // v0.24: las lesiones van con su propio azar para no cambiar el resto del partido mientras nadie se lesiona.
  const injRng = new Rng((seed ^ 0x5bd1e995) >>> 0);
  const injuries: number[] = [];
  // Tiempo de la basura: con el partido decidido, los dos entrenadores sacan al banquillo.
  const garbage = () => {
    const m = Math.abs(score[0] - score[1]);
    // v0.16: también antes con palizas grandes (25 en el último cuarto, 30 al final del tercero). Si el rival
    // recorta y la diferencia baja, deja de ser basura y vuelven los habituales.
    return (period >= 4 && ((clock < 360 && m >= 20) || (clock < 180 && m >= 14) || (clock < 480 && m >= 25))) || (period === 3 && clock < 120 && m >= 30);
  };
  const lineupOf = new Map<Live, EngineTeam['lineup']>();
  // Media en cada puesto: los atributos no cambian durante el partido, así que se calcula una vez.
  const oaCache = new Map<Live, number[]>();
  const oa = (l: Live, slot: Pos) => {
    let c = oaCache.get(l);
    // Para elegir quién juega se mantiene el ajuste por puesto natural de antes (la media mostrada ya no lo lleva).
    if (!c) oaCache.set(l, (c = POSITIONS.map((p) => overallAt(l.p.attrs, l.p, p) + positionFit(l.p, p))));
    return c[POSITIONS.indexOf(slot)]!;
  };
  /** v0.12: últimos 4 minutos de un partido abierto (o prórroga): juegan los mejores y el cansancio pesa menos. */
  const closing = () => period >= 4 && clock <= 240 && Math.abs(score[0] - score[1]) <= 12 && !garbage();
  /** v0.12: últimos 2 minutos con 6 puntos o menos: cambios de ataque-defensa. */
  const clutchTime = () => period >= 4 && clock <= 90 && Math.abs(score[0] - score[1]) <= 6;
  /** v0.36: posesiones y puntos contra cada defensor, por equipo atacante. */
  const foe: [Map<number, number[]>, Map<number, number[]>] = [new Map(), new Map()];
  /** Al que están castigando en defensa le cuesta minutos: hasta 5 puntos de media (desde 5 ataques y 1,25 puntos por ataque). */
  const burn = (l: Live) => { const r = foe[0].get(l.p.id) ?? foe[1].get(l.p.id); return !r || r[0]! < 5 ? 0 : Math.max(0, Math.min(5, 14 * (r[0]! / (r[0]! + 8)) * (r[1]! / r[0]! - 1.25))); };
  const value = (l: Live, slot: Pos) => {
    const nat = naturalPenalty(l.p, slot);
    // v0.12: la calidad pesa más (los entrenadores tiran más de sus mejores jugadores).
    const q = oa(l, slot);
    let v = q + (T.qualityK - 1) * (q - 60) - (1 - l.energy) * (closing() ? 24 : 40) - burn(l);
    const lu = lineupOf.get(l);
    if (lu) {
      // El titular elegido para un hueco tiene preferencia en él; los roles reparten el resto de minutos.
      if (lu.starters[POSITIONS.indexOf(slot)] === l.p.id) v += 6;
      const role = lu.roles[l.p.id] ?? 'rot';
      if (role === 'poco') v -= 9;
      if (role === 'fuera') v -= 80;
      const elapsed = Math.min(2400, (period - 1) * 600 + (600 - clock));
      const pm = lu.posMinutes?.[l.p.id];
      if (pm) {
        // v0.11: minutos por puesto. Cada puesto tiene su objetivo; en uno sin minutos solo sale si no queda nadie.
        const tgt = pm[slot] ?? 0;
        if (tgt <= 0) v -= 60;
        else v -= MIN_K * (l.slotSec[POSITIONS.indexOf(slot)]! / 60 - (tgt * elapsed) / 2400) - 0.6 * (tgt - 20) * Math.max(0, 1 - elapsed / 300);
      } else {
        // Minutos objetivo: si va por encima de lo previsto, pierde prioridad; si va por debajo, la gana.
        const target = lu.minutes?.[l.p.id];
        if (target !== undefined && target !== null) {
          if (target <= 0) v -= 80;
          // v0.10: control fuerte; antes del salto, los de más minutos salen de titulares.
          else v -= MIN_K * (l.box[F.sec]! / 60 - (target * elapsed) / 2400) - 0.6 * (target - 20) * Math.max(0, 1 - elapsed / 300);
        }
      }
    }
    // Con los minutos fijados a mano se respetan también en la basura (los de 0 minutos no salen).
    const fixed = (lu?.minutes && Object.keys(lu.minutes).length > 0) || (lu?.posMinutes && Object.keys(lu.posMinutes).length > 0);
    // v0.25: por debajo del 55 % de energía (fuera de un final ajustado y sin minutos fijados a mano) toca descansar.
    if (!fixed && !closing() && l.onCourt && l.energy < 0.55) v -= 12 * (0.55 - l.energy) / 0.05;
    // v0.13: plan de minutos por papel (o por calidad si está en automático) y rendimiento en el partido.
    if (!fixed && period <= 4) {
      const el = Math.min(2400, (period - 1) * 600 + (600 - clock));
      const tgt = planMin.get(l);
      if (tgt !== undefined && !closing()) {
        // Con un papel elegido por el usuario el plan pesa el doble que con el reparto automático.
        const ex = planExplicit.has(l);
        const cap = ex ? 45 : 9;
        const adj = Math.max(-cap, Math.min(cap, (ex ? T.roleK : T.planK) * (l.box[F.sec]! / 60 - (tgt * el) / 2400))) - (ex ? 0.6 : 0.35) * (tgt - 20) * Math.max(0, 1 - el / 300);
        // Que le falten minutos no le sube a un puesto que no es el suyo (con un papel elegido, sí a uno vecino).
        v -= nat <= 1 || (planExplicit.has(l) && nat <= 12) ? adj : Math.max(0, adj);
        // v0.14: fuera de su puesto, solo si el plan le pone ahí.
        if (nat > 1 && (planPos.get(l)?.[POSITIONS.indexOf(slot)] ?? 0) < 1) v -= 4;
      }
      const mins = l.box[F.sec]! / 60;
      if (mins >= 6) {
        const b = l.box;
        const pir = b[F.pts]! + b[F.orb]! + b[F.drb]! + b[F.ast]! + b[F.stl]! + b[F.blk]! - (b[F.fga2]! + b[F.fga3]! - b[F.fgm2]! - b[F.fgm3]!) - (b[F.fta]! - b[F.ftm]!) - b[F.tov]!;
        // v0.27: quien está teniendo un gran partido juega algo más (hasta +7; antes +5).
        const perf = Math.max(-5, Math.min(7, (pir - 0.42 * mins) * 0.5));
        v += nat <= 1 ? perf : Math.min(0, perf);
      }
    }
    // v0.27: emparejamientos. Si su mejor anotador del partido está en pista, gana sitio quien lo puede defender
    // (defensa exterior contra bases, escoltas y aleros; interior contra ala-pívots y pívots): hasta +3.
    if (!fixed && period <= 4 && !garbage()) {
      const me = sides.find((sd) => sd.all.includes(l));
      const opp = me ? sides[1 - me.idx] : undefined;
      const star = opp?.court.reduce<Live | null>((b, x) => (x.box[F.pts]! >= 10 && (!b || x.box[F.pts]! > b.box[F.pts]!) ? x : b), null);
      if (star) {
        const big = star.p.pos1 === 'PF' || star.p.pos1 === 'C';
        const d = big ? l.r.intD : l.r.perD;
        v += Math.max(-1.5, Math.min(3, (d - 60) / 8)) * Math.min(1, (star.box[F.pts]! - 8) / 10);
      }
    }
    // v0.12: el entrenador dosifica: quien va camino de más de 32 minutos pierde prioridad (salvo en el cierre).
    if (!fixed && !closing() && period <= 4) {
      const el = (period - 1) * 600 + (600 - clock);
      if (el > 300) {
        const pace = (l.box[F.sec]! / el) * 40;
        if (pace > 32) v -= (pace - 32) * 3;
      }
    }
    // v0.12: en los últimos 4 minutos de un partido abierto cierra el quinteto titular, y la mano caliente sigue.
    if (closing() && !fixed) {
      const r0 = lu?.roles[l.p.id];
      if (startFive.has(l) || r0 === 'estrella' || r0 === 'titular') v += 9;
      if (l.box[F.pts]! > 12) v += Math.min(4, (l.box[F.pts]! - 12) / 3);
    }
    // En la basura se invierten las prioridades (descansan los titulares), pero los marcados «fuera» o con 0 minutos siguen fuera.
    const benched = lu && ((lu.roles[l.p.id] ?? 'rot') === 'fuera' || (lu.minutes?.[l.p.id] ?? 1) <= 0);
    // v0.11: en la basura se invierte la calidad del jugador (descansan los mejores), no su encaje en el puesto:
    // antes salía un escolta de pívot porque «ser malo en ese puesto» puntuaba como ser suplente.
    if (garbage() && !fixed && !benched) return 100 - oa(l, l.p.pos1) - (1 - l.energy) * 40 + positionFit(l.p, slot) - nat;
    // v0.18: el puesto secundario es para cuando hace falta: en él juega si es claramente mejor (unos 3,5 puntos de media) o si los de ese puesto están cansados o con faltas.
    return v - nat - (nat === 1 ? T.pos2Pen : 0);
  };

  // v0.14: plan de minutos del entrenador: valor de cada jugador en cada puesto (media, forma, impacto, cansancio)
  // y reparto de los 200 minutos (ver rotation.ts). Los papeles elegidos fijan sus minutos.
  const planMin = new Map<Live, number>();
  const planPos = new Map<Live, number[]>();
  const planExplicit = new Set<Live>();
  // v0.16: gestión de cargas. Contra un rival claramente peor (4 o más de media en sus 8 mejores), el entrenador
  // reparte más minutos y descansan los que llegan cansados (el plan les cuenta el cansancio casi el doble). Se
  // desactiva en Táctica.
  const top8 = (s: (typeof sides)[number]) => { const v = s.all.map((l) => oa(l, l.p.pos1)).sort((a, b) => b - a).slice(0, 8); return v.reduce((a, b) => a + b, 0) / Math.max(1, v.length); };
  const strength = sides.map(top8);
  const resting = sides.map((s) => (teamsIn[s.idx]!.tactics?.loadMgmt ?? true) && strength[s.idx]! - strength[1 - s.idx]! >= 4);
  // v0.27: más o menos reparto de minutos: 1,5 en partidos fáciles (o siempre, si se elige), 0,75 en los importantes.
  const spread = sides.map((s) => {
    const t = teamsIn[s.idx]!;
    const mode = t.tactics?.bench ?? 'facil';
    if (t.big && mode !== 'siempre') return 0.75;
    if (mode === 'siempre') return 1.5;
    return mode === 'facil' && strength[s.idx]! - strength[1 - s.idx]! >= 3 ? 1.5 : 1;
  });
  for (const s of sides) {
    const lu = teamsIn[s.idx]!.lineup;
    const rest = resting[s.idx]!;
    const plan = planRotation(s.all.map((l) => ({
      id: l.p.id,
      atPos: POSITIONS.map((p) => oa(l, p)),
      nat: POSITIONS.map((p) => naturalPenalty(l.p, p)),
      form: l.p.form,
      impact: l.p.impact,
      fatigue: rest && l.fat >= 0.2 ? Math.min(1, l.fat * 1.8) : l.fat,
      sta: l.p.attrs.sta,
      role: lu?.roles[l.p.id] && lu.roles[l.p.id] !== 'rot' ? lu.roles[l.p.id] : undefined,
    })), spread[s.idx]!);
    for (const l of s.all) {
      const pl = plan.get(l.p.id)!;
      planMin.set(l, pl.min);
      planPos.set(l, pl.byPos);
      if (pl.explicit) planExplicit.add(l);
    }
  }
  // Quinteto inicial: asignación voraz de los mejores a cada hueco.
  const starters = new Set<number>();
  const startFive = new Set<Live>();
  for (const s of sides) {
    const lu = teamsIn[s.idx]!.lineup;
    if (lu) for (const l of s.all) lineupOf.set(l, lu);
    const pairs: { l: Live; slot: number; v: number }[] = [];
    // v0.16: en los huecos automáticos cuentan también los quintetos que funcionan (hasta ±2,5).
    s.all.forEach((l) => POSITIONS.forEach((pos, slot) => pairs.push({ l, slot, v: value(l, pos) + Math.max(-2.5, Math.min(2.5, 0.5 * (l.p.unit ?? 0))) })));
    pairs.sort((a, b) => b.v - a.v);
    const court: (Live | undefined)[] = new Array(5).fill(undefined);
    if (lu) {
      lu.starters.forEach((id, slot) => {
        const l = s.all.find((x) => x.p.id === id);
        if (l && !l.onCourt) {
          court[slot] = l;
          l.onCourt = true;
          starters.add(l.p.id);
        }
      });
    }
    for (const pr of pairs) {
      if (court[pr.slot] || pr.l.onCourt) continue;
      court[pr.slot] = pr.l;
      pr.l.onCourt = true;
      starters.add(pr.l.p.id);
    }
    s.court = court.filter((x): x is Live => !!x);
    for (const l of s.court) startFive.add(l);
  }

  // v0.11: los cambios tienen inercia, como en un partido real (antes había ~85 por equipo y rotaciones de minuto y medio).
  // Quien acaba de entrar juega al menos MIN_STINT segundos y quien acaba de salir descansa al menos MIN_REST,
  // salvo por faltas (5 o problemas de faltas), agotamiento o si no hay nadie más.
  const MIN_STINT = 240;
  const MIN_REST = 180;
  /** v0.12: un cambio manual no apaga los automáticos; el que entra juega al menos 2 minutos. */
  const MANUAL_PIN = 120;
  const gameSec = () => (period <= 4 ? (period - 1) * 600 : 2400 + (period - 5) * 300) + ((period <= 4 ? 600 : 300) - clock);
  /** Las dos «estrellas» de cada equipo (mejor media en su puesto, sin contar a los apartados). */
  const stars: [Set<Live>, Set<Live>] = [new Set(), new Set()];
  for (const s of sides) {
    const lu = teamsIn[s.idx]!.lineup;
    const pool = s.all.filter((l) => !lu || ((lu.roles[l.p.id] ?? 'rot') !== 'fuera' && (lu.minutes?.[l.p.id] ?? 1) > 0));
    pool.sort((a, b) => oa(b, b.p.pos1) - oa(a, a.p.pos1)).slice(0, 2).forEach((l) => stars[s.idx].add(l));
  }
  /**
   * v0.12: equilibrio del quinteto. Penaliza quintetos con menos de dos tiradores, sin nadie que suba el balón,
   * sin nadie que proteja el aro, o sin ninguna de sus dos estrellas cuando alguna puede jugar (así descansan por turnos).
   */
  type Mix = { sh: number; hd: boolean; rim: boolean; star: boolean };
  const mixOf = (s: Side, ls: Live[]): Mix => {
    const m: Mix = { sh: 0, hd: false, rim: false, star: false };
    for (const l of ls) addMix(s, m, l);
    return m;
  };
  const addMix = (s: Side, m: Mix, l: Live) => {
    if (l.r.three >= 62) m.sh += 1;
    if (l.r.handle >= 58) m.hd = true;
    if (l.r.rimProt >= 55) m.rim = true;
    if (stars[s.idx].has(l)) m.star = true;
  };
  const mixAdj = (s: Side, base: Mix, l: Live) => {
    const sh = base.sh + (l.r.three >= 62 ? 1 : 0);
    let a = sh < 2 ? -4 * (2 - sh) : 0;
    if (!base.hd && l.r.handle < 58) a -= 5;
    if (!base.rim && l.r.rimProt < 55) a -= 4;
    if (!base.star && !stars[s.idx].has(l)) {
      for (const st of stars[s.idx]) if (st.fouls < 5) { a -= 5; break; }
    }
    return a;
  };
  /** Valor ofensivo y defensivo (para los cambios de ataque-defensa de los finales). */
  const offV = (l: Live) => eff(l, 0.4 * l.r.usage + 0.3 * Math.max(l.r.three, l.r.mid, l.r.rim) + 0.15 * l.r.ft + 0.15 * l.r.handle);
  const defV = (l: Live, slot: number) => eff(l, slot <= 2 ? 0.6 * l.r.perD + 0.2 * l.r.steal + 0.2 * l.r.help : 0.45 * l.r.intD + 0.35 * l.r.rimProt + 0.2 * l.r.dreb);
  const clutchSwaps: [number, number] = [0, 0];
  const excluded = (l: Live) => {
    const lu = lineupOf.get(l);
    if (!lu) return false;
    if ((lu.roles[l.p.id] ?? 'rot') === 'fuera' || (lu.minutes?.[l.p.id] ?? 1) <= 0) return true;
    const pm = lu.posMinutes;
    if (pm && Object.keys(pm).length > 0) return !Object.values(pm[l.p.id] ?? {}).some((m) => (m ?? 0) > 0);
    return false;
  };
  const swapIn = (s: Side, slot: number, inn: Live, now: number, role: SubRole | null, manual: boolean) => {
    const cur = s.court[slot]!;
    cur.onCourt = false;
    cur.since = now;
    cur.manual = false;
    cur.role = null;
    inn.onCourt = true;
    inn.since = now;
    inn.manual = manual;
    inn.role = role;
    s.court[slot] = inn;
    ev(EV.SUB, s.idx, inn.p.id, cur.p.id);
  };
  /**
   * Cambio de ataque-defensa: en un final igualado, antes de atacar entra un atacante claramente mejor por un
   * especialista defensivo (y al revés antes de defender). Solo jugadores de ese puesto (natural o secundario).
   */
  const specialist = (s: Side, slot: number, phase: 'off' | 'def', now: number): Live | null => {
    const cur = s.court[slot]!;
    // El que has metido a mano se respeta, salvo que entrara justo para lo contrario de lo que toca ahora.
    if (cur.manual && now - cur.since < MANUAL_PIN && cur.role !== (phase === 'off' ? 'def' : 'off')) return null;
    const pos = POSITIONS[slot]!;
    const f = phase === 'off' ? offV : (l: Live) => defV(l, slot);
    const g = phase === 'off' ? (l: Live) => defV(l, slot) : offV;
    let best: Live | null = null;
    let gain = 9;
    const vCur = value(cur, pos);
    for (const b of s.all) {
      if (b.onCourt || gone(b) || b.energy < 0.7 || naturalPenalty(b.p, pos) > 1 || excluded(b) || value(b, pos) < vCur - 12) continue;
      const d = f(b) - f(cur);
      if (d > gain && g(cur) - g(b) >= 4) {
        gain = d;
        best = b;
      }
    }
    return best;
  };
  const autoSubs = (s: Side, nextO?: number) => {
    const now = gameSec();
    // Con minutos fijados a mano, ventanas más cortas para poder cumplirlos.
    const lu0 = teamsIn[s.idx]!.lineup;
    const hand = !!lu0 && (Object.keys(lu0.minutes ?? {}).length > 0 || Object.keys(lu0.posMinutes ?? {}).length > 0);
    const minStint = hand ? 170 : MIN_STINT;
    const minRest = hand ? 120 : MIN_REST;
    const close = closing();
    let swapped = false;
    for (let slot = 0; slot < s.court.length; slot++) {
      const cur = s.court[slot]!;
      const pos = POSITIONS[slot]!;
      const forced = gone(cur);
      if (!autoOn[s.idx] && !forced) continue;
      // Ataque-defensa en los dos últimos minutos ajustados: como mucho un cambio por parada y 6 por partido.
      if (!forced && nextO !== undefined && clutchTime() && !swapped && clutchSwaps[s.idx] < 4) {
        const phase = nextO === s.idx ? 'off' : 'def';
        const b = specialist(s, slot, phase, now);
        if (b) {
          swapIn(s, slot, b, now, phase, false);
          clutchSwaps[s.idx] += 1;
          swapped = true;
          continue;
        }
      }
      // Recién entrado: no se le cambia salvo que esté fundido o cargado de faltas. Al que metiste a mano, 2 minutos.
      const foulTrouble = cur.fouls >= (period <= 2 ? 3 : period === 3 ? 4 : 5);
      const stint = cur.manual ? MANUAL_PIN : minStint;
      // v0.25: fuera de los finales ajustados, descansa al llegar al 55 % de energía aunque no haya cumplido su turno
      // (así no juega fundido esperando a que le toque por minutos); en un final ajustado aguanta hasta el 40 %.
      if (!forced && !foulTrouble && cur.energy > (close ? 0.4 : hand ? 0.5 : 0.55) && now - cur.since < stint && now > 0) continue;
      // Tras los 2 minutos, el que metiste a mano conserva algo de preferencia durante 3 minutos más.
      const hold = cur.manual ? 5 * Math.max(0, Math.min(1, 1 - (now - cur.since - MANUAL_PIN) / 180)) : 0;
      const base = mixOf(s, s.court.filter((_, k) => k !== slot));
      const curAdj = mixAdj(s, base, cur);
      let best: Live | null = null;
      let bestV = forced ? -Infinity : value(cur, pos) + T.subMargin + hold;
      for (const b of s.all) {
        if (b.onCourt || gone(b)) continue;
        if (!forced && (now - b.since < minRest && now > 0)) continue;
        // Los que has dejado fuera (rol «fuera» o 0 minutos) solo entran si no queda nadie.
        if (!forced && excluded(b)) continue;
        const v = value(b, pos) + mixAdj(s, base, b) - curAdj;
        if (v > bestV) {
          bestV = v;
          best = b;
        }
      }
      if (best) swapIn(s, slot, best, now, null, false);
    }
  };

  const units: [Map<string, number[]>, Map<string, number[]>] = [new Map(), new Map()];
  const unitOf = (s: Side) => {
    const k = s.court.map((l) => l.p.id).sort((a, b) => a - b).join(',');
    return units[s.idx].get(k) ?? units[s.idx].set(k, [0, 0, 0]).get(k)!;
  };
  const spend = (t: number) => {
    clock -= t;
    for (const s of sides) if (s.court.length === 5) unitOf(s)[0] += t;
    for (const s of sides) {
      for (const l of s.all) {
        if (l.onCourt) {
          l.box[F.sec] += t;
          const k = s.court.indexOf(l);
          if (k >= 0) l.slotSec[k] += t;
          let denyGuard = 1;
          for (const x of marksOf(s.idx)) if ((x.mode === 'negar' || x.mode === 'caja' || x.mode === 'fisico') && matchOf(s.idx).get(x.id) === l) denyGuard = 1.2;
          for (const x of marksOf(1 - s.idx)) if (x.mode === 'fisico' && x.id === l.p.id) denyGuard = 1.25;
          if (l.p.injRisk && !l.injured && injRng.chance((l.p.injRisk * t) / 1800)) {
            l.injured = true;
            injuries.push(l.p.id);
            ev(EV.INJ, s.idx, l.p.id);
          }
          l.energy = Math.max(0.3, l.energy - t * T.drain * (1.35 - (l.r.sta / 100) * 0.7) * PRESS[defs[s.idx]!.pressure].drain * DEF_SYS[defs[s.idx]!.system ?? 'individual'].drain * LINE[defs[s.idx]!.line ?? 'media'].drain * (1 + l.d.defensa / 150) * (1 + 0.25 * l.fat) * denyGuard);
        } else {
          l.energy = Math.min(1, l.energy + t * T.recover);
        }
      }
    }
  };
  const late = new Map<number, number[]>();
  const isLate = () => period >= 4 && clock <= 300 && Math.abs(score[0] - score[1]) <= 5;
  /** v0.38: apunta lo que hace cada uno en un final igualado (0 puntos, 1 tiros, 2 metidos, 3 libres, 4 metidos). */
  const lateAdd = (l: Live, k: number, n: number) => { const v = late.get(l.p.id) ?? late.set(l.p.id, [0, 0, 0, 0, 0]).get(l.p.id)!; v[k]! += n; };
  const addPts = (s: Side, l: Live, n: number) => {
    if (isLate()) { lateAdd(l, 0, n); lateAdd(l, n === 1 ? 4 : 2, 1); }
    l.box[F.pts] += n;
    score[s.idx] += n;
    runPts[s.idx] += n;
    runPts[1 - s.idx] = 0;
    for (const x of sides[s.idx].court) x.box[F.pm] += n;
    for (const x of sides[1 - s.idx]!.court) x.box[F.pm] -= n;
    unitOf(sides[s.idx])[1] += n;
    unitOf(sides[1 - s.idx]!)[2] += n;
  };
  const avg = (xs: Live[], f: (l: Live) => number) => xs.reduce((a, l) => a + f(l), 0) / xs.length;

  /** Marcajes especiales vigentes de la defensa `d` (sobre atacantes que estén en pista): como mucho dos. */
  const NONE: Special[] = [];
  const marksOf = (d: number): Special[] => {
    const df = defs[d]!;
    const on = (x: Special | null | undefined) => !!x && sides[1 - d]!.court.some((l) => l.p.id === x.id);
    const a = df.special ?? (df.mark ? { id: df.mark, mode: 'negar' as const } : null);
    const out = [...(on(a) ? [a!] : NONE), ...(on(df.special2) && df.special2!.id !== a?.id ? [df.special2!] : NONE)];
    if (out.length) return out;
    if (df.hotDouble) {
      // v0.32: el rival en pista más caliente de los que están on fire.
      let best: Live | null = null;
      for (const l of sides[1 - d]!.court) if (onFire(l) && (!best || l.box[F.pts]! > best.box[F.pts]!)) best = l;
      if (best) return [{ id: best.p.id, mode: 'dos', auto: true }];
    }
    const f = floatPick(d);
    return f ? [f] : NONE;
  };
  /** v0.32: «on fire»: 12 puntos o más con al menos la mitad de sus tiros de campo dentro. */
  const onFire = (l: Live) => {
    const fga = l.box[F.fga2]! + l.box[F.fga3]!;
    return l.box[F.pts]! >= 12 && fga > 0 && (l.box[F.fgm2]! + l.box[F.fgm3]!) / fga >= 0.5;
  };
  /**
   * v0.26: flotar automático. Sin otro marcaje especial, la defensa deja tirar al peor tirador exterior rival que esté
   * en pista, base, escolta o alero (tiro de tres por debajo de 50, o 0 de 4 o peor en el partido con menos de 58) y usa a su defensor para
   * ayudar dentro. La IA lo hace siempre; tu ayudante, si no lo desactivas en Táctica.
   */
  const floatPick = (d: number): Special | null => {
    if (!(isAI[d] || ([home, away][d]!.tactics?.autoFloat ?? true))) return null;
    let best: Live | null = null;
    let bestV = 99;
    for (const l of sides[1 - d]!.court) {
      // Solo exteriores: a los pívots que no tiran ya se les flota siempre (está en la base del motor).
      if (l.p.pos1 === 'C' || l.p.pos1 === 'PF') continue;
      const a3 = l.box[F.fga3]!, m3 = l.box[F.fgm3]!;
      const cold = a3 >= 4 && m3 / a3 <= 0.15 && l.r.three < 58;
      const v = l.r.three - (cold ? 10 : 0);
      if ((l.r.three < 50 || cold) && v < bestV) { best = l; bestV = v; }
    }
    return best ? { id: best.p.id, mode: 'flotar', auto: true } : null;
  };
  /** Estilo de un atacante: qué parte de sus tiros son exteriores, penetraciones o juego al poste. */
  const styleOf = (a: Live) => {
    const w = a.kindW;
    const t = w.rim + w.paint + w.mid + w.three;
    return { per: (w.three + w.mid) / t, rim: w.rim / t, post: w.paint / t };
  };
  const threatOf = (l: Live) => eff(l, l.r.usage + 0.5 * Math.max(l.r.three, l.r.mid, l.r.rim, l.r.post)) * l.usageMult;
  /**
   * v0.12: ventaja del atacante sobre su defensor para cada tipo de tiro (en puntos de atributo, ±9 como mucho).
   * Poste: altura y fuerza. Aro (penetración): rapidez y algo de altura. Media y triple: rapidez y quién es más alto.
   */
  const clampE = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));
  const edgeOf = (a: Live, d: Live, kind: ShotKind) => {
    const dh = a.p.height_cm - d.p.height_cm;
    const quick = (a.p.attrs.spd + a.p.attrs.agi - d.p.attrs.spd - d.p.attrs.agi) / 2;
    const str = a.p.attrs.str - d.p.attrs.str;
    switch (kind) {
      // v0.17: en el poste cuentan la altura, la envergadura y la fuerza, y el oficio del defensor (defensa interior).
      case 'paint': return clampE(0.32 * dh + 0.15 * ((a.p.wingspan_cm ?? a.p.height_cm + 5) - (d.p.wingspan_cm ?? d.p.height_cm + 5) - dh) + 0.14 * str - 0.08 * (d.p.attrs.intd - 60), -8, 9);
      case 'rim': return clampE(0.35 * quick + 0.15 * dh, -8, 8);
      case 'mid': return clampE(0.15 * quick + 0.15 * dh, -5, 5);
      case 'three': return clampE(0.12 * dh + 0.06 * quick, -3, 3);
    }
  };
  /** Cuánto sabe aprovechar ese tipo de tiro (0-1). */
  const skillOf = (a: Live, kind: ShotKind) => clampE(((kind === 'paint' ? a.r.post : kind === 'rim' ? a.r.rim : kind === 'mid' ? a.r.mid : a.r.three) - 45) / 30, 0, 1);
  /** Desajuste aprovechable: la mejor ventaja (poste o penetración) por lo bien que la sabe usar. */
  const exploitOf = (a: Live, d: Live) => Math.max(edgeOf(a, d, 'paint') * skillOf(a, 'paint'), edgeOf(a, d, 'rim') * skillOf(a, 'rim'));
  /** Coste de que `d` defienda a `a`: lo que le saca de altura (si juega por dentro) o de rapidez (si juega por fuera). */
  const mismatchCost = (d: Live, a: Live) => {
    const st = styleOf(a);
    const dh = a.p.height_cm - d.p.height_cm;
    const quick = (a.p.attrs.spd + a.p.attrs.agi - d.p.attrs.spd - d.p.attrs.agi) / 2;
    let c = 0;
    if (dh > 5) c += (dh - 5) * 0.9 * (0.4 + st.post + 0.5 * st.rim) + Math.max(0, a.p.attrs.str - d.p.attrs.str) * 0.1;
    if (quick > 6) c += (quick - 6) * 0.6 * (0.4 + st.per + st.rim);
    return c;
  };
  /** Calidad de `d` defendiendo lo que hace `a`. */
  const guardQ = (d: Live, a: Live) => {
    const st = styleOf(a);
    return st.per * eff(d, d.r.perD) + st.rim * eff(d, 0.5 * d.r.perD + 0.5 * d.r.intD) + st.post * eff(d, d.r.intD);
  };
  /** Ajustes defensivos en marcha: atacante al que se le cambia el defensor o se le mandan ayudas (hasta la posesión indicada). */
  const reMatch: [Map<number, number>, Map<number, number>] = [new Map(), new Map()];
  const helpOn: [Map<number, number>, Map<number, number>] = [new Map(), new Map()];
  /** Canastas recientes aprovechando un desajuste: defensa → atacante → posesiones en que anotó. */
  const exploited: [Map<number, number[]>, Map<number, number[]>] = [new Map(), new Map()];
  const PERMS: number[][] = [];
  const perm = (a: number[], k: number) => {
    if (k === a.length) PERMS.push([...a]);
    for (let i = k; i < a.length; i++) {
      [a[k], a[i]] = [a[i]!, a[k]!];
      perm(a, k + 1);
      [a[k], a[i]] = [a[i]!, a[k]!];
    }
  };
  perm([0, 1, 2, 3, 4], 0);
  /**
   * Emparejamientos de la defensa `d`: atacante → defensor. Primero los manuales. v0.12: el resto se reparte
   * probando todas las combinaciones (120) y quedándose con la que mejor defiende a los más peligrosos sin
   * regalar desajustes de altura o de rapidez. En zona se defiende por posiciones.
   */
  const matchCache: [{ key: string; m: Map<number, Live> } | null, { key: string; m: Map<number, Live> } | null] = [null, null];
  const matchOf = (d: number): Map<number, Live> => {
    const D = sides[d]!;
    const O = sides[1 - d]!;
    const manual = defs[d]!.matchups ?? {};
    const sys = defs[d]!.system ?? 'individual';
    const rm = [...reMatch[d].entries()].filter(([, u]) => u > possIdx).map(([a]) => a);
    const key = `${O.court.map((l) => l.p.id).join(',')}|${D.court.map((l) => l.p.id).join(',')}|${JSON.stringify(manual)}|${sys}|${rm.join(',')}|${D.court.map((l) => l.role ?? '').join('')}`;
    const c = matchCache[d];
    if (c && c.key === key) return c.m;
    const m = new Map<number, Live>();
    const used = new Set<Live>();
    for (const a of O.court) {
      const dId = manual[a.p.id];
      const def = dId !== undefined ? D.court.find((l) => l.p.id === dId && !used.has(l)) : undefined;
      if (def) {
        m.set(a.p.id, def);
        used.add(def);
      }
    }
    const att = O.court.filter((a) => !m.has(a.p.id));
    const dfs = D.court.filter((l) => !used.has(l));
    if (sys === 'zona23' || sys === 'zona32' || sys === 'zona131') {
      // En zona cada uno defiende su área: el atacante de cada puesto, al defensor de ese puesto (o el más cercano).
      for (const a of att) {
        const ai = O.court.indexOf(a);
        const cand = dfs.filter((l) => !used.has(l)).sort((x, y) => Math.abs(D.court.indexOf(x) - ai) - Math.abs(D.court.indexOf(y) - ai));
        const def = cand[0] ?? D.court[0]!;
        m.set(a.p.id, def);
        used.add(def);
      }
    } else if (att.length) {
      // Peso de cada atacante según su peligro; el coste del desajuste (y de defender lejos de su puesto) pesa
      // más cuanto más peligroso es el atacante.
      const PI: Record<string, number> = { PG: 0, SG: 1, SF: 2, PF: 3, C: 4 };
      const score = (dl: Live, a: Live) => {
        const w = Math.exp((threatOf(a) - 60) / 20);
        const re = rm.includes(a.p.id);
        const far = Math.max(0, Math.abs(PI[dl.p.pos1]! - PI[a.p.pos1]!) - 1) * 4;
        // Quien entró «para defender» se queda con el más peligroso salvo que le saque mucho de altura o rapidez.
        return w * ((re ? 1.5 : 1) * (guardQ(dl, a) - T.matchK * mismatchCost(dl, a) * (re ? 2 : 1) - far) + (dl.role === 'def' ? 30 : 0));
      };
      const n = att.length;
      const tab = att.map((a) => dfs.map((dl) => score(dl, a)));
      let best: number[] | null = null;
      let bestS = -Infinity;
      for (const pk of PERMS) {
        // Con emparejamientos manuales quedan menos de 5: se prueban las asignaciones a los defensores libres.
        let ok = true;
        let sc = 0;
        for (let i = 0; i < n; i++) {
          const j = pk[i]!;
          if (j >= dfs.length) { ok = false; break; }
          sc += tab[i]![j]!;
        }
        if (ok && sc > bestS) {
          bestS = sc;
          best = pk;
        }
      }
      att.forEach((a, i) => {
        const def = dfs[best ? best[i]! : i] ?? D.court[0]!;
        m.set(a.p.id, def);
        used.add(def);
      });
    }
    matchCache[d] = { key, m };
    return m;
  };
  /**
   * v0.12: la defensa reacciona cuando le castigan un desajuste dos veces en 10 posesiones: primero cambia el
   * emparejamiento (si hay un defensor mejor para ese atacante); si no lo hay o le vuelven a castigar, manda ayudas.
   * Cada ajuste dura 14 posesiones.
   */
  const react = (dIdx: number, a: Live) => {
    const list = (exploited[dIdx].get(a.p.id) ?? []).filter((x) => x > possIdx - 10);
    list.push(possIdx);
    exploited[dIdx].set(a.p.id, list);
    if (list.length < 2) return;
    const fixedByHand = defs[dIdx]!.matchups?.[a.p.id] !== undefined;
    if (!fixedByHand && (reMatch[dIdx].get(a.p.id) ?? -1) <= possIdx) {
      const before = matchOf(dIdx).get(a.p.id);
      reMatch[dIdx].set(a.p.id, possIdx + 14);
      const after = matchOf(dIdx).get(a.p.id);
      if (after && after !== before) {
        ev(EV.ADJUST, dIdx, after.p.id, a.p.id, ADJ.MATCH);
        exploited[dIdx].set(a.p.id, []);
        return;
      }
    }
    if ((helpOn[dIdx].get(a.p.id) ?? -1) <= possIdx) {
      helpOn[dIdx].set(a.p.id, possIdx + 14);
      ev(EV.ADJUST, dIdx, 0, a.p.id, ADJ.HELP);
      exploited[dIdx].set(a.p.id, []);
    }
  };

  /** v0.38: forma del ataque de los cinco en pista (en qué son mejores para su nivel): ver counters.ts. */
  const shapeCache = new Map<string, AtkShape>();
  const shapeNow = (O: Side): AtkShape => {
    const key = O.court.map((l) => l.p.id).join(',');
    let v = shapeCache.get(key);
    if (!v) shapeCache.set(key, (v = shapeOf(O.court.map((l) => ({ r: l.r, big: l.p.pos1 === 'PF' || l.p.pos1 === 'C' })))));
    return v;
  };

  /** v0.38: hacia dónde va el plan de ataque (−1 abrirse, 1 hacia dentro) y lo que gana por ahí contra los cinco que defienden. */
  const dShapeCache = new Map<string, number>();
  const dShapeNow = (D: Side): number => {
    const key = D.court.map((l) => l.p.id).join(',');
    let v = dShapeCache.get(key);
    if (v === undefined) dShapeCache.set(key, (v = defShape(D.court)));
    return v;
  };
  const approachNow = (o: 0 | 1): number => {
    const f = focusOn[o] ?? null, one = f && f > 0 ? sides[o].all.find((l) => l.p.id === f) : undefined;
    return approachOf({ focus: f === FOCUS_IN ? 'in' : f === FOCUS_OUT ? 'out' : one && !pairOn[o] ? (one.p.pos1 === 'C' || one.p.pos1 === 'PF') && one.r.three < 62 ? 'big' : 'small' : null, shot: plans[o]!, spacing: spacings[o]!, offense: offAuto[o] ? null : offSys[o]! });
  };
  /** v0.37: ventaja en el tablero de ataque con los que están en pista (0 = lo normal entre dos equipos parecidos). */
  const rebEdge = (O: Side, D: Side) => avg(O.court, (l) => eff(l, l.r.oreb)) - avg(D.court, (l) => eff(l, l.r.dreb)) + T.rebZero;
  /** Si cargan (1), vuelven (−1) o lo normal (0). */
  const boardsOf = (O: Side, D: Side): -1 | 0 | 1 => {
    const b = boards[O.idx]!;
    if (b !== 'auto') return b === 'cargar' ? 1 : b === 'volver' ? -1 : 0;
    const m = score[O.idx]! - score[D.idx]!;
    const e = rebEdge(O, D) - 1.5 * D.court.reduce((a, l) => a + prioOf(l, 'contra'), 0) + (period >= 4 && clock <= 240 ? clampE(-m, -8, 8) : 0);
    return e > T.crashAt ? 1 : e < -2 * T.crashAt ? -1 : 0;
  };
  const boardSnap = (k: 0 | 1) => ({ edge: Math.round(rebEdge(sides[k], sides[1 - k]!) * 10) / 10, now: boardsOf(sides[k], sides[1 - k]!) });
  /** Rebote tras un fallo. Devuelve quién lo coge si es ofensivo; null si es defensivo. */
  const rebound = (O: Side, D: Side, base: number, blocked: boolean): Live | null => {
    const diff = avg(O.court, (l) => eff(l, l.r.oreb + 0.4 * l.d.rebote)) - avg(D.court, (l) => eff(l, l.r.dreb));
    const go = boardsOf(O, D);
    sent[O.idx] = go;
    const goAdj = go > 0 ? T.crashReb + T.crashEdge * clampE(rebEdge(O, D), -12, 12) : go < 0 ? -T.backReb : 0;
    // v0.15: los que van al rebote ofensivo lo cargan; los que salen a la contra dejan el rebote defensivo antes.
    const crashers = O.court.reduce((a, l) => a + prioOf(l, 'rebote'), 0);
    const leakers = D.court.reduce((a, l) => a + prioOf(l, 'contra'), 0);
    const offensive = rng.chance(sig(logit(base) + T.bReb * diff / 20 - (blocked ? 0.3 : 0) + DEF_SYS[defs[D.idx]!.system ?? 'individual'].oreb + 0.08 * crashers + 0.05 * leakers + goAdj));
    const S = offensive ? O : D;
    const who = weighted(rng, S.court, (l) => Math.pow(Math.max(5, offensive ? l.r.oreb : l.r.dreb) / 50, 3) * (offensive ? Math.exp(0.03 * l.d.rebote) * (1 + 0.6 * prioOf(l, 'rebote')) : 1) + (offensive && go > 0 ? 0.35 : 0));
    who.box[offensive ? F.orb : F.drb] += 1;
    ev(offensive ? EV.OREB : EV.DREB, S.idx, who.p.id);
    return offensive ? who : null;
  };

  /** Tiros libres. Devuelve 'oreb' si el último falla y lo recoge el ataque. */
  const freeThrows = (O: Side, D: Side, shooter: Live, n: number): 'end' | 'oreb' => {
    for (let i = 0; i < n; i++) {
      shooter.box[F.fta] += 1;
      if (isLate()) lateAdd(shooter, 3, 1);
      const clutch = period >= 4 && clock < 120 && Math.abs(score[0] - score[1]) <= 6 ? 0.2 * (shooter.r.clutch - 50) / 50 : 0;
      if (rng.chance(sig(logit(T.ft) + T.ftK * (shooter.r.ft - 60) + clutch))) {
        shooter.box[F.ftm] += 1;
        addPts(O, shooter, 1);
        ev(EV.FT_MADE, O.idx, shooter.p.id);
      } else {
        ev(EV.FT_MISS, O.idx, shooter.p.id);
        if (i === n - 1) return rebound(O, D, T.orebFt, false) ? 'oreb' : 'end';
      }
    }
    return 'end';
  };

  const foul = (D: Side, fouler: Live, fouled: Live, shooting: boolean) => {
    fouler.box[F.pf] += 1;
    fouler.fouls += 1;
    fouled.box[F.fd] += 1;
    D.teamFouls += 1;
    ev(EV.FOUL, D.idx, fouler.p.id, fouled.p.id, shooting ? 1 : 0);
  };

  /** Encaje del quinteto en pista con su sistema (se recalcula solo cuando cambia el quinteto o el sistema). */
  const fitCache = new Map<string, number>();
  const fitOf = (side: number, what: 'off' | 'def'): number => {
    const S = sides[side]!;
    const sys = what === 'off' ? curSys[side]! : defs[side]!.system ?? 'individual';
    const key = `${side}${what}${sys}|${S.court.map((l) => l.p.id).join(',')}`;
    let v = fitCache.get(key);
    if (v === undefined) {
      const ps = S.court.map((l) => l.p);
      v = fitBonus(what === 'off' ? offFits(ps)[sys as OffSystem] : defFits(ps)[sys as DefSystem]);
      fitCache.set(key, v);
    }
    return v;
  };

  /**
   * v0.33: ataque según quién esté en pista. Para cada sistema: encaje de los cinco (0,012 por punto sobre un quinteto
   * normal, medido respecto al nivel del propio quinteto), lo que gana o pierde contra la defensa rival y lo que dicen los
   * emparejamientos: un interior que gana al suyo pide el poste; cuatro tiradores con un pívot que no tira, abrir la
   * pista o el bloqueo y continuación; un interior que tira, el pick and pop; una estrella con ventaja, el uno contra
   * uno. Se juega una mezcla (no siempre lo mismo) y lo que está funcionando en el partido pesa más.
   */
  const mixCache = new Map<string, { w: number[]; why: OffMix['why'] }>();
  const offWeights = (side: 0 | 1): { w: number[]; why: OffMix['why'] } => {
    const O = sides[side].court;
    const D = sides[1 - side]!;
    const M = matchOf(1 - side);
    const dsys = defs[1 - side]!.system ?? 'individual';
    const key = `${side}|${dsys}|${O.map((l) => `${l.p.id}-${M.get(l.p.id)?.p.id ?? 0}`).join(',')}|${offSys[side]}`;
    const hit = mixCache.get(key);
    if (hit) return hit;
    const ps = O.map((l) => l.p);
    const fits = offFits(ps);
    const fit = OFF_KEYS.map((k) => 0.012 * fits[k]);
    const sc = Object.fromEntries(OFF_KEYS.map((k, i) => [k, (k === 'equilibrado' ? 0.01 : fit[i]!) + Object.values(VS[k]?.[dsys]?.make ?? {}).reduce((a, b) => a + (b ?? 0), 0) / 2 - (VS[k]?.[dsys]?.tov ?? 0) / 2])) as Record<OffSystem, number>;
    const isBig = (l: Live) => l.p.pos1 === 'C' || l.p.pos1 === 'PF';
    const shooters = O.filter((l) => l.r.three >= 62).length;
    const bigL = O.filter(isBig);
    const inside = bigL.filter((l) => l.r.three < 55).length;
    const edge = (l: Live, kind: ShotKind) => { const d = M.get(l.p.id) ?? D.court[O.indexOf(l)] ?? D.court[0]!; return edgeOf(l, d, kind); };
    // Poste: el que más ventaja le saca al suyo por dentro y la sabe usar.
    const post = O.map((l) => ({ l, v: edge(l, 'paint') * skillOf(l, 'paint') + 0.1 * (l.r.post - 75) })).sort((a, b) => b.v - a.v)[0]!;
    sc.poste += 0.02 * clampE(post.v, -5, 8);
    // Uno contra uno: el que más ventaja tiene al penetrar.
    const iso = O.map((l) => ({ l, v: edge(l, 'rim') * skillOf(l, 'rim') + 0.12 * (l.r.usage - 78) })).sort((a, b) => b.v - a.v)[0]!;
    sc.aislamientos += 0.014 * clampE(iso.v, -5, 8);
    // Espacios: con cuatro o cinco tiradores se abre la pista; con dos o menos, no se puede.
    sc.pacespace += shooters >= 5 ? 0.08 : shooters === 4 ? 0.04 : shooters === 3 ? 0 : -0.09;
    if (shooters >= 3 && inside === 1) sc.pickroll += shooters >= 4 ? 0.1 : 0.07; // sitio para el que continúa
    if (inside >= 2) { sc.pacespace -= 0.05; sc.poste += 0.02; }
    const popper = bigL.filter((l) => l.r.three >= 62).sort((a, b) => b.r.three - a.r.three)[0];
    sc.pickpop += popper ? 0.03 : -0.06;
    // La identidad del equipo (lo que elige el entrenador rival, o tu sistema de base si no es «Equilibrado»).
    if (offSys[side] !== 'equilibrado') sc[offSys[side]!] += isAI[side] ? 0.09 : 0.05;
    const w = OFF_KEYS.map((k) => Math.exp(sc[k] / T.mixTemp));
    const best = OFF_KEYS[w.indexOf(Math.max(...w))]!;
    const handler = [...O].sort((a, b) => 0.6 * b.r.handle + 0.4 * b.r.pass - 0.6 * a.r.handle - 0.4 * a.r.pass)[0]!;
    const roller = [...(bigL.length ? bigL : O)].filter((l) => l !== handler).sort((a, b) => b.r.rim - a.r.rim)[0] ?? handler;
    const rival = (l: Live) => M.get(l.p.id)?.p.id;
    const why: OffMix['why'] = best === 'poste' ? { k: 'poste', a: post.l.p.id, b: rival(post.l) } : best === 'pacespace' ? { k: 'tiradores', n: shooters } : best === 'pickroll' ? { k: 'pnr', a: handler.p.id, b: roller.p.id }
      : best === 'pickpop' ? { k: 'pop', a: handler.p.id, b: (popper ?? roller).p.id } : best === 'aislamientos' ? { k: 'iso', a: iso.l.p.id, b: rival(iso.l) } : best === 'transicion' ? { k: 'correr' } : best === 'motion' ? { k: 'pase' } : { k: 'nada' };
    const v = { w, why };
    mixCache.set(key, v);
    return v;
  };
  /** Pesos con lo que está funcionando: a partir de 6 posesiones con un sistema, sus puntos por posesión frente a 1,05. */
  const offLive = (side: 0 | 1): number[] => offWeights(side).w.map((w, i) => { const n = sysStats[side][2 * i]!; return n >= 6 ? w * Math.exp(clampE(0.5 * (n / (n + 12)) * (sysStats[side][2 * i + 1]! / n - 1.05), -0.35, 0.35)) : w; });
  const offSnap = (side: 0 | 1): OffMix => {
    if (!offAuto[side]) return { mix: [[offSys[side]!, 1]], why: { k: 'nada' } };
    const w = offLive(side);
    const tot = w.reduce((a, b) => a + b, 0);
    return { mix: OFF_KEYS.map((k, i) => [k, Math.round((w[i]! / tot) * 100) / 100] as [OffSystem, number]).sort((a, b) => b[1] - a[1]).slice(0, 3), why: offWeights(side).why };
  };
  const pickSystem = (o: 0 | 1) => {
    if (!offAuto[o]) { curSys[o] = offSys[o]!; return; }
    const w = offLive(o);
    let r = rng.next() * w.reduce((a, b) => a + b, 0);
    curSys[o] = OFF_KEYS.find((_, i) => (r -= w[i]!) <= 0) ?? 'equilibrado';
  };

  /* ───────────── v0.36: leer el partido ───────────── */
  /** Qué atacar: solo (lo que vea el equipo), nada en especial o a un defensor concreto (su id). */
  const atkPlan: (AttackPlan)[] = [home.tactics?.attack ?? 'auto', away.tactics?.attack ?? 'auto'];
  /** Defensor al que se ha atacado en la posesión en curso. */
  let attacked: Live | null = null;
  const foeHeat = (o: number, d: Live) => { const r = foe[o]!.get(d.p.id); return r && r[0]! >= 3 ? clampE(0.45 * (r[0]! / (r[0]! + 5)) * (r[1]! / r[0]! - 1.05), -0.25, 0.3) : 0; };
  const perAvg: [number, number] = [60, 60];
  /** 0,2-1,3: lo bien que lee el juego el quinteto (inteligencia y visión, sobre todo de quien lleva el balón). Sin plan, un 40 %. */
  /** v0.43: lo que pone cada entrenador: acierto en el tiro (su ataque menos la defensa del otro) y cuánto se equivoca al leer el partido. */
  const coachOf = [home.coach, away.coach];
  // v0.43: lo que el entrenador rival tiene estudiado de cada uno de los tuyos (memory.ts).
  const studied = [away.memo?.read, home.memo?.read];
  const readAdj = (o: 0 | 1, id: number, kind: ShotKind) => { const r = studied[o]; return r ? -(r.men[id] ?? 0) - (kind === 'three' ? r.three : r.two) : 0; };
  const coachEdge = [0, 1].map((i) => 0.0011 * ((coachOf[i]?.atk ?? 74) - (coachOf[1 - i]?.def ?? 74)));
  const coachErr = coachOf.map((c) => clampE(1 - ((c?.game ?? 74) - 74) / 50, 0.5, 1.6));
  const readOf = (o: 0 | 1) => {
    const c = sides[o].court;
    const h = c.reduce((a, b) => (b.r.handle > a.r.handle ? b : a));
    const iq = 0.5 * (0.5 * (h.p.attrs.iq + h.p.attrs.vis)) + 0.5 * avg(c, (l) => l.p.attrs.iq);
    perAvg[0] = avg(sides[0].court, (l) => eff(l, l.r.perD)); perAvg[1] = avg(sides[1].court, (l) => eff(l, l.r.perD));
    return clampE((iq - 40) / 32, 0.2, 1.3) * (atkPlan[o] === 'libre' ? 0.4 : 1);
  };
  /**
   * v0.38: el mejor protector del aro en pista. Si el ataque abre a los cinco y el suyo tira de fuera, tiene que salir con él: el
   * aro lo cuida entonces, en parte, el siguiente.
   */
  const rimGuard = (D: Side): number => {
    let a: Live | null = null, second = 0, best = 0;
    for (const l of D.court) { const v = eff(l, l.r.rimProt); if (v > best) { second = best; best = v; a = l; } else if (v > second) second = v; }
    const O = sides[1 - D.idx]!;
    const sp = effSpacing(spacings[O.idx]!, O.court);
    if (!a || (sp !== 'cinco' && sp !== 'esquinas')) return best;
    const M = matchOf(D.idx);
    const man = O.court.find((x) => M.get(x.p.id) === a);
    const away = man ? clampE((man.r.three - 48) / 24, 0, 1) * T.dragRim * (sp === 'cinco' ? 1 : 0.5) : 0;
    return best - away * (best - second);
  };
  /** Lo que defiende `d` un tipo de tiro, con las ayudas y el mejor protector del aro en pista. */
  const defVal = (d: Live, kind: ShotKind, D: Side) => {
    if (kind === 'three' || kind === 'mid') return 0.7 * eff(d, d.r.perD) + 0.3 * avg(D.court, (l) => l.r.help);
    const rimP = rimGuard(D);
    return kind === 'rim' ? 0.4 * eff(d, d.r.intD) + 0.6 * rimP : 0.5 * eff(d, d.r.intD) + 0.5 * rimP;
  };
  /** Cuánto mejor (+) o peor (−) defiende cada tipo de tiro de lo que es normal para un equipo de su nivel. */
  const weakOf = (D: Side, d: Live): Record<ShotKind, number> => {
    const v = { rim: defVal(d, 'rim', D) - T.defOff.rim, paint: defVal(d, 'paint', D) - T.defOff.paint, mid: defVal(d, 'mid', D) - T.defOff.mid, three: defVal(d, 'three', D) - T.defOff.three };
    const m = (v.rim + v.paint + v.mid + v.three) / 4;
    return { rim: v.rim - m, paint: v.paint - m, mid: v.mid - m, three: v.three - m };
  };
  /** Lo que defenderían de media los cinco a ese atacante (para saber si el suyo es el flojo). */
  const guardAvg = (D: Side, a: Live) => avg(D.court, (l) => guardQ(l, a));

  /** v0.36: finales: el ayudante (y siempre el entrenador rival) decide las faltas y el reloj, salvo que des tú la orden. */
  const clutchSet = [false, false];
  const clutchAuto = [false, false];
  const endAuto = (d: number) => isAI[d]! || (!clutchSet[d] && (clutchAuto[d]! || (teamsIn[d]!.tactics?.assistant ?? true)));
  /** Tres arriba y sin tiempo: unos entrenadores hacen falta y otros no. */
  const upThree = [rng.chance(0.6), rng.chance(0.6)];
  const wantFoul = (d: 0 | 1): boolean => {
    if (period < 4) return false;
    const gap = score[1 - d]! - score[d]!;
    if (foulMode[d]) return clock <= 60 && gap >= 1 && gap <= 8;
    if (!endAuto(d)) return false;
    if (gap === -3) return upThree[d]! && clock <= 7 && clock > 1;
    return (gap >= 1 && gap <= 3 && clock <= 22) || (gap >= 4 && gap <= 6 && clock <= 38) || (gap >= 7 && gap <= 9 && clock <= 55);
  };

  /** Una posesión completa. Devuelve si acabó con balón vivo (opción de transición para el rival). */
  const possession = (o: 0 | 1, transitionIn: boolean): boolean => {
    const O = sides[o];
    const D = sides[1 - o]!;
    poss[o] += 1;
    let shotClock = 24;
    // Si el rival cargó el rebote ofensivo, hay más opciones de correr.
    const crash = avg(D.court, (l) => Math.max(0, l.d.rebote));
    const dd = defs[D.idx]!;
    const press = PRESS[dd.pressure];
    const os = OFF_SYS[curSys[o]];
    const dsys = dd.system ?? 'individual';
    const ds = DEF_SYS[dsys];
    const vs = VS[curSys[o]]?.[dsys] ?? {};
    const pace = PACE[paces[o]!];
    let sps = marksOf(D.idx);
    /** Cómo se le marca a uno (null = normal). */
    const mk = (l: Live): MarkMode | null => { for (const x of sps) if (x.id === l.p.id) return x.mode; return null; };
    const line = LINE[dd.line ?? 'media'];
    let M = matchOf(D.idx);
    let fitAdj = 0;
    const way = approachGain(approachNow(o), dShapeNow(D), shapeNow(O));
    // Rachas: quien lleva un parcial de 7 o más juega con confianza; el que lo sufre, nervioso.
    const mom = (runPts[o] >= 7 ? 0.06 : 0) + (possIdx < focusUntil[o]! ? 0.04 : 0);
    const rattled = runPts[D.idx] >= 7 ? 0.06 : 0;
    // v0.15: los que salen a la contra corren más; si el rival cargó el rebote con los suyos, hay más espacio.
    const runners = O.court.reduce((a, l) => a + prioOf(l, 'contra'), 0) + 0.6 * D.court.reduce((a, l) => a + prioOf(l, 'rebote'), 0);
    // v0.37: si acaba de cargar el rebote, vuelve tarde; si mandó volver, casi no se le corre.
    const caught = transitionIn ? sent[D.idx]! : 0;
    sent[D.idx] = 0;
    const loose = sprint[o]!;
    sprint[o] = false;
    let transition = transitionIn && rng.chance(loose ? 0.82 : Math.min(0.5, (T.transition + 0.003 * crash + 0.025 * runners + (caught > 0 ? T.crashRun : caught < 0 ? -Math.min(T.backRun, T.transition - 0.01) : 0)) * os.trans * pace.trans * line.trans));
    let putbackBy: Live | null = null;
    let nsFoulDone = false;
    // v0.36: pasos de la jugada (solo si se guarda el relato) y cuánto lee el partido este ataque.
    let tail: number[] = [];
    const st = (c: number, a: Live, b?: Live | null) => { if (pbp) tail.push(c, a.p.id, b ? b.p.id : 0); };
    const isZone = dsys.startsWith('zona');
    const kR = readOf(o);
    // Si el elegido está sentado, mientras tanto buscan al flojo de los que hay.
    const target = typeof atkPlan[o] === 'number' && D.court.some((l) => l.p.id === atkPlan[o]) ? (atkPlan[o] as number) : 0;
    // Jugada diseñada pedida para esta posesión.
    const call = playCall[o];
    playCall[o] = null;
    const ato = !!call && possIdx - lastTO[o]! <= 2;
    if (call) transition = false;
    // Faltas tácticas: por detrás y sin tiempo, para parar el reloj (o tres arriba, para que no tiren de tres).
    while (clock > 0 && wantFoul(D.idx)) {
      spend(Math.min(clock, 1.2 + rng.next() * 2.6));
      // Buscan al que peor los tira, pero el balón lo tienen los que mejor lo manejan.
      const fouled = weighted(rng, O.court, (l) => Math.pow(Math.max(10, l.r.handle) / 60, 1.2) * Math.exp((68 - l.r.ft) / 13));
      const fouler = D.court.reduce((a, b) => (b.fouls < a.fouls ? b : a));
      foul(D, fouler, fouled, false);
      const bonus = D.teamFouls > 4;
      autoSubs(O, bonus ? D.idx : o);
      autoSubs(D, bonus ? D.idx : o);
      if (clock <= 0) return false;
      if (!bonus) continue; // Sin bonus sacan de banda: hay que volver a hacerla.
      if (freeThrows(O, D, fouled, 2) === 'end') return false;
      shotClock = 14;
      break;
    }

    // v0.43: la trampa. Dos saltan al que la lleva: pérdida (casi siempre, robo y a correr), la superan y atacan en
    // superioridad, o solo les cuesta unos segundos.
    const tl = dd.line;
    let broke = 0;
    if (isTrap(tl) && !transition && clock > 5 && (tl === 'tmedia' || !transitionIn) && rng.chance(TRAP[tl].p)) {
      const h = weighted(rng, O.court, (l) => Math.pow(Math.max(5, l.r.handle) / 50, 4) * MARK_BALL[mk(l) ?? 'no']);
      const mate = O.court.filter((l) => l !== h).reduce((a, b) => (0.6 * b.r.pass + 0.4 * b.r.handle > 0.6 * a.r.pass + 0.4 * a.r.handle ? b : a));
      const duo = [...D.court].sort((a, b) => trapper({ steal: eff(b, b.r.steal), perD: eff(b, b.r.perD) }, b.p.attrs) - trapper({ steal: eff(a, a.r.steal), perD: eff(a, a.r.perD) }, a.p.attrs)).slice(0, 2);
      const edge = avg(duo, (l) => trapper({ steal: eff(l, l.r.steal + 0.4 * l.d.robo), perD: eff(l, l.r.perD) }, l.p.attrs))
        - escaper({ handle: eff(h, h.r.handle), pass: eff(h, h.r.pass) }, { handle: eff(mate, mate.r.handle), pass: eff(mate, mate.r.pass) });
      const odds = trapOdds(tl, edge);
      const t = tl === 'ttoda' ? 3.5 + rng.next() * 4 : 5 + rng.next() * 4;
      for (const l of duo) l.energy = Math.max(0.3, l.energy - 0.006);
      st(ST.TRAP, duo[0]!, h);
      if (rng.chance(odds.steal)) {
        spend(Math.min(clock, t));
        h.box[F.tov] += 1;
        let stealer = 0;
        if (rng.chance(0.8)) {
          const s = rng.chance(0.65) ? weighted(rng, duo, (l) => Math.pow(Math.max(5, l.r.steal) / 50, 2)) : weighted(rng, D.court, (l) => Math.pow(Math.max(5, l.r.steal) / 50, 3));
          s.box[F.stl] += 1;
          stealer = s.p.id;
          sprint[D.idx] = true;
        }
        ev(EV.TOV, o, h.p.id, stealer, 0, stealer ? 1 : 2, tail);
        if (!stealer) { autoSubs(O, D.idx); autoSubs(D, D.idx); }
        return stealer !== 0;
      }
      if (rng.chance(odds.out)) {
        transition = true;
        broke = 0.12;
        st(ST.SPLIT, h, duo[0]!);
      }
      const used = Math.min(t * (transition ? 0.7 : 1), clock - 1);
      spend(used);
      shotClock = Math.max(6, shotClock - used);
    }

    for (let phase = 0; phase < 8; phase++) {
      if (clock <= 0) return false;
      // Tras una falta puede haber cambios: emparejamientos y encaje del quinteto actual.
      sps = marksOf(D.idx);
      M = matchOf(D.idx);
      fitAdj = fitOf(o, 'off') - fitOf(D.idx, 'def');
      let dur = transition ? 3 + rng.next() * 4 : Math.min(shotClock - 0.5, Math.max(3, T.possSec * os.sec * pace.sec * line.sec + (rng.next() + rng.next() + rng.next() - 1.5) * T.possSd * 1.4));
      if (putbackBy) dur = 1 + rng.next() * 2;
      // Agotar posesión: empatados, para el último tiro; por delante, gastar toda la posesión.
      if (holdMode[o] && period >= 4 && clock <= 35 && !putbackBy) {
        const m = score[o] - score[1 - o];
        if (m === 0 && clock - 1.5 <= shotClock - 0.5) dur = Math.max(1, clock - 1.5);
        else if (m > 0) dur = Math.min(shotClock - 0.5, clock);
      }
      // v0.36: el reloj también se juega: última posesión, dos por una, gastar segundos o ir deprisa.
      let rush = 0;
      if (!holdMode[o] && !putbackBy && !transition && endAuto(o)) {
        const m = score[o] - score[1 - o];
        const last = period >= 4;
        const cap = shotClock - 0.5;
        const d0 = dur;
        if (last && m > 0 && clock <= (m >= 8 ? 150 : 75)) { dur = Math.max(dur, Math.min(cap, 15 + rng.next() * 8)); rush = dur > d0 ? -0.05 : 0; }
        else if (last && m <= -4 && clock <= 60) { dur = Math.min(dur, 3 + rng.next() * 6); rush = dur < d0 ? -0.08 : 0; }
        else if (last && m < 0 && clock <= 26) { dur = Math.min(dur, Math.max(2, clock * (0.4 + 0.35 * rng.next()))); rush = dur < d0 - 4 ? -0.06 : 0; }
        else if (clock <= shotClock + 1.5) { dur = Math.max(dur, Math.min(cap, clock - 0.8 - rng.next() * 2.5)); rush = dur > d0 + 4 ? -0.07 : 0; }
        else if (clock >= 32 && clock <= 46 && (!last || m <= 0) && dur > clock - 30) { dur = Math.max(3, clock - 30 - rng.next() * 2); rush = dur < d0 - 5 ? -0.08 : -0.03; }
      }
      const need3 = period >= 4 && ((score[o] - score[1 - o] === -3 && clock <= 24) || (score[o] - score[1 - o] <= -4 && score[o] - score[1 - o] >= -10 && clock <= 45));
      let buzzer = false;
      if (dur >= clock) {
        dur = clock;
        buzzer = true;
      }

      // Pérdida
      if (!putbackBy) {
        const handler = weighted(rng, O.court, (l) => Math.pow(Math.max(5, l.r.handle) / 50, 4) * MARK_BALL[mk(l) ?? 'no']);
        const spTov = MARK_TOV[mk(handler) ?? 'no'];
        // v0.38: a toda pista, a quien peor la sube más le cuesta.
        const lineTov = line.tov * (line.tov > 0 ? clampE(1 + (68 - eff(handler, handler.r.handle)) / 16, 0.3, 2.2) : 1);
        const pT = sig(logit(T.tov) + press.tov + lineTov + os.tov + ds.tov + (vs.tov ?? 0) + rattled + spTov + 0.012 * handler.d.riesgo - CHEM.off * chem[o]! + CHEM.def * chem[1 - o]! - T.bTov * (eff(handler, handler.r.handle) - avg(D.court, (l) => eff(l, l.r.steal + 0.4 * l.d.robo))) / 20);
        if (rng.chance(pT * (phase > 0 ? 0.6 : 1))) {
          spend(dur * (0.3 + rng.next() * 0.7));
          const who = rng.chance(0.65) ? handler : weighted(rng, O.court, (l) => 60 - l.r.handle / 2);
          who.box[F.tov] += 1;
          if (!transition) {
            const g = M.get(who.p.id) ?? D.court[O.court.indexOf(who)] ?? D.court[0]!;
            const k = who.acts.find((a) => ACTIONS[a].onBall) ?? 'penetrar';
            st(k === 'poste' ? ST.POST : k === 'iso' ? ST.ISO : k === 'codo' ? ST.ELBOW : ST.DRIVE, who, g);
            attacked = g;
          } else st(ST.BREAK, who);
          const pSteal = T.stealShare + 0.25 * (avg(D.court, (l) => l.r.steal) - 50) / 50;
          let stealer = 0;
          if (rng.chance(pSteal)) {
            const st = weighted(rng, D.court, (l) => Math.pow(Math.max(5, l.r.steal) / 50, 4) * Math.exp(0.03 * l.d.robo));
            st.box[F.stl] += 1;
            stealer = st.p.id;
          }
          ev(EV.TOV, o, who.p.id, stealer, 0, 0, tail);
          if (!stealer) {
            autoSubs(O, D.idx);
            autoSubs(D, D.idx);
          }
          return stealer !== 0;
        }
      }

      // Falta sin tiro
      if (!nsFoulDone && !putbackBy && !buzzer && rng.chance(T.nonShootingFoul * press.foul * line.foul * Math.exp(0.006 * avg(D.court, (l) => l.d.defensa + l.d.robo)))) {
        nsFoulDone = true;
        const t = Math.max(1, dur * rng.next() * 0.8);
        spend(t);
        shotClock = Math.max(14, shotClock - t);
        const fouler = weighted(rng, D.court, (l) => (110 - l.r.disc) * Math.exp(0.02 * (l.d.defensa + l.d.robo)));
        const fouled = weighted(rng, O.court, (l) => l.r.foulDraw);
        foul(D, fouler, fouled, false);
        // Con bonus van a tiros libres (después ataca el rival); si no, saca de banda el mismo equipo.
        const nxt = D.teamFouls > 4 ? D.idx : o;
        autoSubs(O, nxt);
        autoSubs(D, nxt);
        if (D.teamFouls > 4) {
          const res = freeThrows(O, D, fouled, 2);
          if (res === 'end') return false;
          shotClock = 14;
          continue;
        }
        if (clock <= 0) return false;
        continue;
      }

      // Tiro
      const spW = (l: Live) => MARK_USE[mk(l) ?? 'no'];
      const setPlay = call && phase === 0 && !putbackBy ? call : null;
      const best = (f: (l: Live) => number) => { const xs = O.court.filter((l) => !l.injured); return (xs.length ? xs : O.court).reduce((a, b) => (f(b) > f(a) ? b : a)); };
      // v0.17: Spanish pick and roll: el balón acaba en el que continúa (50 %), en el que bloquea por detrás y se abre
      // (35 %, si tira de tres) o en el manejador (15 %).
      const spanishRole = setPlay?.play === 'spanish' ? (rng.chance(0.5) ? 'roll' : rng.chance(0.7) ? 'pop' : 'handler') : null;
      const handlerOf = () => best((l) => l.r.handle);
      const chosen = setPlay ? O.court.find((l) => l.p.id === setPlay.target && !l.injured) ?? (setPlay.play === 'tirador' ? best((l) => l.r.three) : setPlay.play === 'poste' ? best((l) => l.r.post) : setPlay.play === 'pnr' ? handlerOf()
        : setPlay.play === 'spanish' ? (spanishRole === 'roll' ? best((l) => (l === handlerOf() ? -99 : l.fit.continuacion)) : spanishRole === 'pop' ? best((l) => (l === handlerOf() ? -99 : l.r.three)) : handlerOf())
        : best((l) => l.r.usage)) : null;
      // v0.12: el ataque busca los desajustes (poste contra uno más bajo, penetración contra uno más lento);
      // con ayudas encima, el balón sale hacia los demás. Quien entró «para atacar» tira más.
      const helped = (l: Live) => (helpOn[D.idx].get(l.p.id) ?? -1) > possIdx;
      const seek = (l: Live) => {
        const dl = M.get(l.p.id);
        return (dl ? Math.exp(T.mismatchSeek * Math.max(0, exploitOf(l, dl) - 2) + (isZone ? 0.4 : 1) * kR * clampE(T.seekDef * (guardAvg(D, l) - guardQ(dl, l)) + foeHeat(o, dl), -0.9, 1)) * (target === dl.p.id ? T.seekPrey : 1) : 1) * (helped(l) ? 0.8 : 1) * (l.role === 'off' ? 1.35 : 1) * focusX(o, l);
      };
      const spc = effSpacing(spacings[o]!, O.court);
      const duo = spc === 'dos' && !transition ? twoMan(O.court) : null;
      const shootersOn = O.court.filter((l) => l.r.three >= 62).length;
      const courtQ = avg(O.court, (l) => l.q);
      // v0.34: por encima del 24 % de los tiros, cada punto cuesta más, y el tope depende de cuánto mejor sea que sus
      // compañeros en pista: parecido a ellos, un 34 %; 12 puntos mejor, un 44 %; 25 puntos mejor, un 62 %. Antes un
      // 74 rodeado de jugadores de 65 tiraba tanto como una estrella de verdad.
      const wish = O.court.map((l) => (l.injured ? 0 : l.usageMult * (transition ? 1 : l.p.pos1 === 'C' ? T.baseC : l.p.pos1 === 'PF' ? T.basePF : 1) * spW(l) * seek(l) * l.actU * (transition ? 1 + 0.8 * prioOf(l, 'contra') : 1) * (spc === 'cuatro' && insideOf(O.court) === l ? 1.45 : 1) * (duo ? (l === duo.handler ? 1.5 : l === duo.screener ? 1.35 : 0.8) : 1) * Math.exp(0.006 * l.d.bote + T.usageK * os.usage * (eff(l, l.r.usage + l.d.uso) - 55) + T.starPull * (l.q - courtQ))));
      const wSum = wish.reduce((a, b) => a + b, 0) || 1;
      const share = wish.map((w, k) => {
        const p = w / wSum;
        const gap = (O.court[k]!.q - courtQ) * 1.25; // frente a los otros cuatro
        const room = (T.shareRoom + T.shareGap * Math.max(0, Math.min(11, gap - 5))) * (O.court[k]!.usageMult * focusX(o, O.court[k]!) > 1.05 || (duo && (O.court[k] === duo.handler || O.court[k] === duo.screener)) ? 1.2 : 1);
        return p <= T.shareFree ? p : T.shareFree + room * (1 - Math.exp(-(p - T.shareFree) / room));
      });
      let shooter = putbackBy ?? (chosen && rng.chance(0.85) ? chosen : null) ?? weighted(rng, O.court, (l) => capShare(share, wish, T.shareFree, O.court.indexOf(l)));
      let slot = O.court.indexOf(shooter);
      let defender = M.get(shooter.p.id) ?? D.court[slot] ?? D.court[0]!;
      const margin0 = score[o] - score[1 - o];
      // v0.15: acción del jugador. Sus tres acciones pesan según su orden y encaje, sus deslizadores y el partido.
      let act: ActionKey | null = null;
      let creator: Live | null = null;
      let creatorAct: ActionKey | null = null;
      let forcedKind: ShotKind | null = null;
      if (!putbackBy && !(setPlay && shooter === chosen)) {
        const late = !transition && shotClock - dur < 6;
        const clutchT = period >= 4 && clock <= 180 && Math.abs(margin0) <= 6;
        const others0 = O.court.filter((l) => l !== shooter);
        const hasScreener = others0.some((l) => prioOf(l, 'continuacion') + prioOf(l, 'pop') > 0 || l.p.pos1 === 'C' || l.p.pos1 === 'PF');
        const hasHandler = others0.some((l) => prioOf(l, 'pnr') > 0) || prioOf(shooter, 'pnr') > 0;
        const hasDriver = others0.some((l) => prioOf(l, 'penetrar') + prioOf(l, 'pnr') + prioOf(l, 'iso') > 0);
        const hasPasser = others0.some((l) => l.r.pass >= 60 || prioOf(l, 'codo') + prioOf(l, 'pnr') > 0);
        const onBallN = O.court.filter((l) => ACTIONS[l.acts[0]!].onBall).length;
        const rimEdge = edgeOf(shooter, defender, 'rim');
        const postEdge = edgeOf(shooter, defender, 'paint');
        const weakRim = weakOf(D, defender).rim;
        const insideBig = spc === 'cuatro' && shooter === insideOf(O.court);
        const ctx = (k: ActionKey): number => {
          let m = 1;
          const on = ACTIONS[k].onBall;
          if (transition) m *= k === 'contra' ? 3 : k === 'penetrar' ? 1.5 : 0.5;
          else if (!ACTIONS[k].half) return 0;
          if (late) m *= k === 'iso' || k === 'bote' ? 1.7 : k === 'pnr' ? 1.2 : k === 'codo' || k === 'cortes' || k === 'bloqueos' ? 0.5 : 1;
          if (clutchT && (k === 'iso' || k === 'bote' || k === 'pnr')) m *= 1.25 * (shooter.r.clutch >= 60 ? 1.2 : 1);
          if (period >= 4 && clock <= 300 && margin0 <= -8) m *= k === 'esquina' || k === 'bloqueos' || k === 'bote' || k === 'pop' ? 1.5 : k === 'cortes' || k === 'poste' ? 0.7 : 1;
          if (need3) m *= k === 'esquina' || k === 'bloqueos' || k === 'bote' || k === 'pop' ? 2 : 0.6;
          if (period >= 4 && clock <= 300 && margin0 >= 10) m *= k === 'poste' || k === 'iso' || k === 'codo' ? 1.2 : k === 'bote' ? 0.8 : 1;
          if (k === 'penetrar' || k === 'iso' || k === 'pnr' || k === 'continuacion') m *= Math.exp(0.06 * Math.max(0, rimEdge));
          if (k === 'poste') m *= postEdge < -4 ? 0.7 : Math.exp(0.1 * Math.max(0, postEdge));
          // Con un desajuste claro a favor, se ataca en vez de abrirse o de pasar.
          if (Math.max(postEdge, rimEdge) > 3 && (k === 'codo' || k === 'pop' || k === 'esquina' || k === 'bloqueos')) m *= 0.45;
          m *= ACT_VS_DEF[dsys]?.[k] ?? 1;
          // Si tiene delante al defensor que se busca (o a uno flojo para él), se la juega.
          if (on && k !== 'codo') m *= target === defender.p.id ? T.actPrey : Math.exp(clampE(0.05 * kR * (guardAvg(D, shooter) - guardQ(defender, shooter)), -0.4, 0.6));
          // v0.36: sin protección del aro enfrente se va hacia dentro; con ella, se tira más de fuera.
          if (k !== 'codo' && ACTIONS[k].half) m *= Math.exp(clampE((k === 'bote' || k === 'esquina' || k === 'bloqueos' || k === 'pop' ? 1 : -1) * T.readAct * kR * weakRim, -0.5, 0.5));
          m *= ACT_SYS[curSys[o]]?.[k] ?? 1;
          m *= Math.pow(LEVEL_MULT[plans[o]![k === 'poste' ? 'paint' : k === 'esquina' || k === 'bloqueos' || k === 'pop' ? 'three' : k === 'bote' ? 'mid' : 'rim']], 0.75);
          m *= ACT_SPC[spc]?.[k] ?? 1;
          if (insideBig && (k === 'poste' || k === 'continuacion')) m *= 1.3;
          if (duo && shooter === duo.handler && k === 'pnr') m *= 2;
          if (duo && shooter === duo.screener && (k === 'continuacion' || k === 'pop')) m *= (k === 'pop') === shooter.r.three >= 58 ? 2.5 : 1.2;
          if (k === 'pnr') m *= hasScreener ? 1.1 : 0.7;
          if (k === 'continuacion' || k === 'pop') m *= hasHandler ? 1.2 : 0.65;
          if (k === 'esquina') m *= (hasDriver ? 1.1 : 0.8) * (duo ? 1.3 : 1); // v0.43: con el juego de dos, los otros tres esperan abiertos
          if (k === 'cortes') m *= hasPasser ? 1.1 : 0.8;
          if (on && onBallN >= 3) m *= 0.85;
          if (k === 'bloqueos' || k === 'contra' || k === 'cortes') m *= 0.6 + 0.4 * shooter.energy;
          const c = ACTION_CODE[k] - 1;
          const ta = teamAct[o];
          const tot = ta.reduce((a, x, i) => a + (i % 2 === 0 ? x : 0), 0);
          if (ta[2 * c]! >= 4) m *= Math.max(0.7, Math.min(1.4, Math.exp(0.6 * (ta[2 * c + 1]! / ta[2 * c]! - 1))));
          if (tot >= 10 && ta[2 * c]! / tot > 0.35) m *= 0.85;
          return m;
        };
        const ws = shooter.acts.map((k, i) => staticW(i, shooter.fit[k]) * Math.exp(0.02 * ACTIONS[k].sliders.reduce((a, t) => a + shooter.d[t], 0)) * ctx(k));
        if (ws.some((w) => w > 0)) act = weighted(rng, shooter.acts, (k) => ws[shooter.acts.indexOf(k)]!);
        // Mal encaje con balón: más pérdidas.
        if (act && ACTIONS[act].onBall && shooter.fit[act] < 50 && rng.chance((50 - shooter.fit[act]) * 0.004)) {
          spend(dur * 0.6);
          shooter.box[F.tov] += 1;
          let stealer = 0;
          if (rng.chance(T.stealShare + 0.25 * (avg(D.court, (l) => l.r.steal) - 50) / 50)) {
            const st = weighted(rng, D.court, (l) => Math.pow(Math.max(5, l.r.steal) / 50, 4) * Math.exp(0.03 * l.d.robo));
            st.box[F.stl] += 1;
            stealer = st.p.id;
          }
          const c = ACTION_CODE[act] - 1;
          shooter.act[2 * c]! += 1;
          teamAct[o][2 * c]! += 1;
          if (ACTIONS[act].onBall) st(act === 'iso' ? ST.ISO : act === 'poste' ? ST.POST : act === 'codo' ? ST.ELBOW : ST.DRIVE, shooter, defender);
          attacked = defender;
          ev(EV.TOV, o, shooter.p.id, stealer, 0, 0, tail);
          if (!stealer) { autoSubs(O, D.idx); autoSubs(D, D.idx); }
          return stealer !== 0;
        }
      }
      // v0.36: la jugada, paso a paso (ver FORMULAS.md, «Jugadas»).
      let openAdj = rush + broke;
      broke = 0;
      let cornerLook = false;
      let selfMade = false;
      let swingFrom: Live | null = null;
      let trapped = false;
      /** Jugada entre los dos elegidos, y lo bien que se entienden (el que bota y el que bloquea o se abre). */
      let duoPlay = false;
      let duoFit = 0;
      // v0.37: dónde está cada uno (spots.ts) y por qué lado se ataca. Con eso se sabe a quién le toca decidir si ayuda.
      const guard = (l: Live) => M.get(l.p.id) ?? D.court[O.court.indexOf(l)] ?? D.court[0]!;
      const dir: -1 | 1 = rng.chance(0.5) ? -1 : 1;
      let spots: number[] | null = null;
      const place = (b: Live, scr: Live | null, a: string) => {
        const at = placeFive(O.court.map((l) => ({ three: l.r.three, big: l.p.pos1 === 'C' || l.p.pos1 === 'PF' })), O.court.indexOf(b), scr ? O.court.indexOf(scr) : null, a, spc, dir);
        spots = at;
        if (pbp) {
          tail.push(META.SET, at.reduce((x, y) => x * 10 + y, 0), dir === -1 ? 1 : 2);
          for (const l of O.court) tail.push(META.PAIR, l.p.id, guard(l).p.id);
        }
      };
      const spotOf = (l: Live) => spots?.[O.court.indexOf(l)] ?? SPOT.TOP;
      if (transition && !putbackBy) { place(shooter, null, 'contra'); st(ST.BREAK, shooter); }
      else if (setPlay && shooter === chosen) {
        const big = O.court.filter((l) => l !== shooter).reduce((a, b) => (Math.max(b.fit.continuacion, b.fit.pop) > Math.max(a.fit.continuacion, a.fit.pop) ? b : a));
        {
          const h = setPlay.play === 'spanish' && spanishRole !== 'handler' ? handlerOf() : shooter;
          place(h, setPlay.play === 'tirador' || setPlay.play === 'poste' || setPlay.play === 'aclarado' ? null : big === h ? shooter : big, setPlay.play === 'poste' ? 'poste' : 'pnr');
        }
        if (setPlay.play === 'tirador') st(ST.OFFSCR, shooter, big);
        else if (setPlay.play === 'poste') st(ST.POST, shooter, defender);
        else if (setPlay.play === 'pnr' || (setPlay.play === 'spanish' && spanishRole === 'handler')) st(ST.PNR, shooter, big);
        else if (setPlay.play === 'spanish') { const h = handlerOf(); if (h !== shooter) { st(ST.PNR, h, big === h ? shooter : big); st(spanishRole === 'roll' ? ST.ROLL : ST.POP, h, shooter); } }
        else st(ST.ISO, shooter, defender);
        attacked = defender;
      } else if (act && buzzer) {
        // Sin tiempo para nada más: tira el que la tiene.
        place(shooter, null, act);
        st(ACTIONS[act].onBall && act !== 'poste' && act !== 'codo' ? ST.PULL : act === 'poste' ? ST.POST : ST.OFFSCR, shooter, ACTIONS[act].onBall ? defender : O.court.filter((l) => l !== shooter).reduce((a, b) => (b.p.attrs.str > a.p.attrs.str ? b : a)));
        attacked = defender;
      } else if (act) {
        // El que se acaba de lesionar y aún no ha podido salir no cuenta para la jugada.
        const rest = (...x: (Live | null)[]) => { const xs = O.court.filter((l) => !x.includes(l)); const ok = xs.filter((l) => !l.injured); return ok.length ? ok : xs; };
        const passW = (l: Live) => Math.pow(Math.max(5, l.r.pass) / 50, T.astSkillExp) * Math.pow(Math.max(10, l.r.handle) / 50, T.astHandleExp) * Math.exp(0.04 * l.d.pase + 0.05 * Math.max(0, l.r.pass - 75)) * (1 + T.astHandler * (prioOf(l, 'pnr') + 0.7 * prioOf(l, 'penetrar') + 0.8 * prioOf(l, 'codo')));
        const helpQ = avg(D.court, (l) => l.r.help);
        const spc3 = spc === 'esquinas' || spc === 'cuatro' ? 1.07 : spc === 'cinco' ? 1.08 : spc === 'grandes' ? 0.93 : 1;
        // Al que le hacen 2x1 o le niegan el balón tampoco le llega fácil en la jugada.
        const shut = (l: Live) => { const m = mk(l); return m === 'dos' ? -1 : m === 'negar' ? -0.5 : m === 'caja' ? -0.6 : 0; };
        const mob = (l: Live) => eff(l, 0.5 * l.r.perD + 0.25 * (l.p.attrs.spd + l.p.attrs.agi));
        const advOf = (a: Live, k: ActionKey, d: Live) => {
          const dv = k === 'poste' ? eff(d, d.r.intD) : k === 'codo' ? eff(d, 0.5 * (d.r.perD + d.r.intD)) : eff(d, d.r.perD);
          return (eff(a, a.fit[k]) - dv - T.advOff[k]!) / T.advSpread + 0.07 * edgeOf(a, d, k === 'poste' ? 'paint' : 'rim') + (rng.next() + rng.next() + rng.next() - 1.5) * 2 * T.advNoise;
        };
        /** Lo que vale (en puntos) que tire `l` desde donde está. */
        const lookOf = (l: Live, open: number, rolling = false) => {
          const d = guard(l);
          const v3 = 3 * sig(logit(T.make.three) + (T.bMake * (eff(l, l.r.three) - defVal(d, 'three', D))) / 20 + open);
          const v2 = 2 * sig(logit(T.make.rim) + (T.bMake * (eff(l, l.r.rim) - defVal(d, 'rim', D))) / 20 + open - (rolling ? T.rollCost : T.dumpCost)) + 0.12;
          // El plan de tiro, el sistema y el espaciado también cuentan al decidir a quién se la pasan.
          const x2 = v2 * Math.pow(LEVEL_MULT[plans[o]!.rim], 0.45) * Math.pow(os.w.rim, 0.6);
          const x3 = v3 * Math.pow(LEVEL_MULT[plans[o]!.three], 0.45) * Math.pow(os.w.three, 0.6) * spc3;
          return l.r.three < 50 || (rolling && x2 > x3) ? { v: x2, rim: true } : { v: x3, rim: false };
        };
        // v0.38: juego de dos: si la jugada es de uno de los elegidos, casi siempre la hacen entre los dos.
        const duoMate = mateOf(o, shooter);
        let duoS: Live | null = null;
        if (duoMate && act !== 'poste' && rng.chance(T.pairPlay)) {
          const [h2, s2] = shooter.fit.pnr >= duoMate.fit.pnr ? [shooter, duoMate] : [duoMate, shooter];
          duoPlay = true;
          duoFit = 0.15 * clampE((h2.fit.pnr + Math.max(s2.fit.continuacion, s2.fit.pop) - 138) / 20, -0.6, 1.2);
          if (shooter === h2) { act = 'pnr'; duoS = duoMate; }
          else act = shooter.r.three >= 58 && shooter.fit.pop >= shooter.fit.continuacion - 6 ? 'pop' : 'continuacion';
        }
        const onBall = ACTIONS[act].onBall;
        let ball = shooter;
        let ballAct: ActionKey = act;
        // El defensor que se busca está con otro: se pide el bloqueo de su par para que tenga que salir.
        const prey = isZone ? null : target ? D.court.find((l) => l.p.id === target) ?? null : D.court.reduce((a, b) => (eff(b, b.r.perD) < eff(a, a.r.perD) ? b : a));
        const wantHunt = (b: Live) => !!prey && guard(b) !== prey && rng.chance(target ? T.huntAsk : clampE(0.028 * kR * (perAvg[D.idx] - eff(prey, prey.r.perD) - 6), 0, 0.5));
        if (onBall && (act === 'iso' || act === 'penetrar' || act === 'bote') && shooter.fit.pnr >= 55 && wantHunt(shooter)) ballAct = act = 'pnr';
        if (!onBall) {
          // Alguien tiene que crearle el tiro: el que mejor pasa y maneja, y mejor si su defensor es flojo.
          ball = duoMate && (act === 'pop' || act === 'continuacion') ? duoMate : weighted(rng, rest(shooter), (l) => passW(l) * Math.sqrt(seek(l)));
          const mine = ball.acts.filter((k) => ACTIONS[k].onBall && k !== 'bote');
          ballAct = act === 'continuacion' || act === 'pop' ? 'pnr' : act === 'cortes' && ball.fit.codo > ball.fit.penetrar ? 'codo'
            : mine.length ? weighted(rng, mine, (k) => Math.exp((ball.fit[k] - 60) / 20) * (k === 'poste' && act !== 'esquina' ? 0.4 : 1)) : ball.fit.pnr >= ball.fit.penetrar ? 'pnr' : 'penetrar';
        } else for (let k = 0; k < 2 && dur > (k ? 15 : 9) && rng.chance(k ? 0.45 : act === 'pnr' || act === 'penetrar' ? 0.42 : 0.6); k++) {
          // Primero se intenta por un lado; si ahí se saca algo, la defensa llega moviéndose al otro.
          const p: Live = weighted(rng, rest(shooter, swingFrom), passW);
          const k0: ActionKey = p.fit.pnr >= p.fit.penetrar ? 'pnr' : 'penetrar';
          const g = guard(p);
          const a0 = advOf(p, k0, g);
          if (k0 === 'pnr') st(ST.PNR, p, rest(shooter, p).reduce((a, b) => (Math.max(b.fit.continuacion, b.fit.pop) > Math.max(a.fit.continuacion, a.fit.pop) ? b : a)));
          else st(ST.DRIVE, p, g);
          if (a0 < -0.3) st(ST.STOP, p, g);
          // Si queda tiempo y no hay nada, otra más antes de que le llegue.
          st(ST.SWING, p, shooter);
          openAdj += clampE(0.05 * a0, -0.08, 0.12);
          swingFrom = p;
        }
        // El bloqueo directo: quién bloquea (a propósito, para atacar a un defensor flojo) y cómo lo defienden.
        let dBall = guard(ball);
        let S: Live | null = null;
        let switched = false;
        let hunted0 = false;
        if (ballAct === 'pnr') {
          const soft = (l: Live) => { const g = guard(l); return dsys === 'switch' ? (perAvg[D.idx] - eff(g, g.r.perD)) / 8 + 0.12 * edgeOf(ball, g, 'rim') : (62 - mob(g)) / 12; };
          // Atacar al flojo: su par sube a bloquear aunque no sea un interior, para que tenga que defender el balón.
          const hunt = (l: Live) => { const g = guard(l); return isZone ? 0 : target === g.p.id ? 3.5 : target ? 0 : clampE((perAvg[D.idx] - eff(g, g.r.perD) - 5) / 9, 0, 2) * T.hunt * kR * (g === guard(ball) ? 0 : 1); };
          S = act === 'continuacion' || act === 'pop' ? shooter : duoS ? duoS : duo && duo.handler === ball && !duo.screener.injured ? duo.screener
            : weighted(rng, rest(ball), (l) => (0.12 + prioOf(l, 'continuacion') + prioOf(l, 'pop') + (l.p.pos1 === 'C' || l.p.pos1 === 'PF' ? 0.45 : 0)) * Math.exp(0.45 * kR * clampE(soft(l), -2, 3)) + hunt(l));
          const gS = guard(S!);
          st(ST.PNR, ball, S);
          const hunted = gS !== dBall && hunt(S!) > 0.35;
          hunted0 = hunted;
          if (hunted) st(ST.HUNT, ball, gS);
          if (!isZone && gS !== dBall && (dsys === 'switch' || (dsys === 'individual' && Math.abs(gS.p.height_cm - dBall.p.height_cm) <= 9 && rng.chance(hunted ? 0.7 : 0.35)))) {
            switched = true;
            dBall = gS;
            st(ST.SWITCH, dBall, ball);
          }
          attacked = switched || hunted ? gS : dBall;
        } else attacked = dBall;
        const gS = S ? guard(S) : null;
        place(ball, S, ballAct);
        st(ballAct === 'iso' ? ST.ISO : ballAct === 'poste' ? ST.POST : ballAct === 'codo' ? ST.ELBOW : ballAct === 'bote' ? ST.PULL : ST.DRIVE, ball, dBall);
        const adv = advOf(ball, ballAct, dBall) + (gS && !switched ? clampE((62 - mob(gS)) / 30, -0.6, 1.1) : 0) + (isZone ? -0.12 : 0)
          // Metido a propósito en la jugada, el flojo sufre aunque no cambien: llega tarde, se queda enganchado o le toca ayudar.
          + (gS && hunted0 && !switched ? T.huntAdv * (target ? 1.5 : 1) * clampE((perAvg[D.idx] - eff(gS, gS.r.perD)) / 10, 0, 2.2) : 0);
        const ballMark = mk(ball);
        /** Trampa: dos con el que sale del bloqueo o con el que la recibe de espaldas. */
        const trap = (ballMark === 'trampa' && ballAct === 'pnr') || (ballMark === 'poste' && ballAct === 'poste');
        const doubledBall = ballMark === 'dos' || trap;
        trapped = trap;
        // v0.37: a quién le toca decidir. No ayuda cualquiera: uno de los que están cerca del camino al aro, y antes quien mejor
        // ayuda y peor tirador deja. Ese mira qué le duele más, la entrada o el tiro del suyo, y ayuda o se queda.
        const manOf = (l: Live, b: Live) => O.court.find((a) => a !== b && !a.injured && guard(a) === l) ?? (switched && l === guard(ball) && b !== S && !S?.injured ? S : null);
        const decider = (b: Live, dB: Live, out?: Set<Live>): Live | null => {
          const cand = D.court.filter((l) => l !== dB && !out?.has(l) && manOf(l, b));
          if (!cand.length) return null;
          const from = spotOf(b);
          return weighted(rng, cand, (l) => { const m = manOf(l, b)!; return helpNear(from, dir, spotOf(m)) * Math.exp((l.r.rimProt + l.r.help - 130) / T.helpWho) * Math.exp((62 - m.r.three) / T.helpLeave) * (m === S && !switched ? (dsys === 'hedge' || dsys === 'blitz' ? 3 : 0.9) : 1) * (mk(m) === 'flotar' ? 2.5 : mk(m) === 'caja' ? 0.05 : 1); });
        };
        /** ¿Ayuda? Con lo que ha ganado el que entra, el tirador que deja y las órdenes de la defensa. */
        const goes = (b: Live, k: ActionKey, a: number, l: Live) => {
          const m = manOf(l, b)!;
          return rng.chance(sig(T.helpBase[k]! + T.helpAdv * a + (dd.focus === 'pintura' ? 0.35 : dd.focus === 'perimetro' ? -0.35 : 0) + (0.5 * l.r.help + 0.5 * helpQ - 62) / 30 + (62 - m.r.three) / T.helpShot
            + (mk(m) === 'flotar' ? 0.7 : 0) + (b === ball ? (doubledBall ? 1.5 : 0) + (helped(ball) ? 0.8 : 0) + (S && dsys === 'blitz' ? 0.9 : S && dsys === 'hedge' ? 0.4 : 0) : 0) + (dsys === 'switch' ? -0.45 : dsys === 'drop' ? -0.2 : 0)));
        };
        // En la trampa va el que defendía al que bloquea; al que dobla en el poste, el que menos deja.
        let helper: Live | null = ballMark === 'trampa' && trap && gS && gS !== dBall ? gS : decider(ball, dBall);
        const asked = helper;
        if (helper && !trap && !goes(ball, ballAct, adv, helper)) helper = null;
        const freeMan = helper ? O.court.find((a) => a !== ball && !a.injured && guard(a) === helper) ?? (switched && helper === guard(ball) && !S?.injured ? S : null) : null;
        if (helper && freeMan) st(doubledBall ? ST.DOUBLE : ST.HELP, helper, doubledBall ? ball : freeMan);
        else if (asked && !helper && adv > 0.15 && ballAct !== 'codo' && ballAct !== 'bote') st(ST.STAY, asked, manOf(asked, ball));
        // Acabarla él o pasarla.
        let to: Live | null = null;
        let toOpen = false;
        let how: number = ST.KICK;
        if (!onBall) {
          to = freeMan && freeMan !== shooter && rng.chance(0.3 + clampE((ball.r.pass - 66) / 60, -0.2, 0.3)) && lookOf(freeMan, T.openMake).v > lookOf(shooter, 0).v ? freeMan : shooter;
          toOpen = to === freeMan;
          how = to === shooter ? (act === 'continuacion' ? ST.ROLL : act === 'pop' ? ST.POP : act === 'cortes' ? ST.CUT : act === 'bloqueos' ? ST.OFFSCR : ST.KICK) : ST.KICK;
        } else {
          const finishKind: ShotKind = ballAct === 'poste' ? 'paint' : 'rim';
          const att = eff(ball, ballAct === 'poste' ? ball.r.post : Math.max(ball.r.rim, 0.5 * (ball.r.three + ball.r.mid)));
          const evSelf = 2.1 * sig(logit(0.5 * (T.make[finishKind] + 0.44)) + (T.bMake * (att - defVal(dBall, finishKind, D))) / 20 + T.advMake * adv - (helper ? T.helpTax : 0)) + 0.12;
          const care = (ball.r.pass - 66) / 20 + 0.03 * ball.d.pase - (mateOf(o, ball) ? 0 : focusOn[o] === ball.p.id ? (ball.r.pass >= 75 ? 0.25 : 0.8) : 0) - (ballAct === 'bote' ? 0 : 0.01 * ball.d.uso);
          if (switched && S) {
            // Tras el cambio, el que bloqueó tiene encima a un pequeño: se la dan si sabe aprovecharlo.
            const v = edgeOf(S, guard(ball), 'paint') * skillOf(S, 'paint');
            if (v > 1.5 && rng.chance(sig(-2.3 + 0.28 * v * kR + care))) { to = S; how = ST.POST; }
          }
          if (!to) {
            const roll = S && !switched && S.r.three < 58;
            const best = freeMan ?? S ?? rest(ball).reduce((a, b) => (b.r.three > a.r.three ? b : a));
            const lk = lookOf(best, freeMan ? T.openMake : -0.05, best === S && !!roll);
            const base = freeMan ? T.passHelp[ballAct]! : T.passFree[ballAct]!;
            if (rng.chance(sig(base + T.passEV * (lk.v - evSelf) * (0.5 + 0.5 * kR) + care + (duo && ballAct === 'pnr' ? 0.35 : 0) + T.passWho * clampE(Math.log(Math.max(0.02, share[O.court.indexOf(best)]!) / 0.2), -1.2, 1) + shut(best) + (trap ? 1.3 : 0) + (mateOf(o, ball) === best ? 0.7 : 0) - T.keepStar * clampE(Math.log(Math.max(0.02, share[O.court.indexOf(ball)]!) / 0.2), 0, 1.3)))) {
              // Sin ayuda, al que bloquea, al que corta o al que está abierto; con ayuda, al que se queda solo.
              to = freeMan ?? (ballAct === 'codo' ? weighted(rng, rest(ball), (l) => (0.15 + prioOf(l, 'cortes') + prioOf(l, 'bloqueos')) * seek(l)) : S ?? weighted(rng, rest(ball), (l) => (0.15 + prioOf(l, 'esquina') + prioOf(l, 'pop')) * Math.exp((l.r.three - 60) / 15)));
              toOpen = to === freeMan;
              how = to === S ? (S.r.three >= 58 ? ST.POP : ST.ROLL) : ballAct === 'codo' && !toOpen ? ST.CUT : ST.KICK;
            }
          }
          if (!to) openAdj += T.advMake * clampE(adv, -2, 2.5) - (helper ? T.helpTax : 0);
        }
        if (switched) defender = guard(shooter) === dBall && ball !== shooter ? guard(ball) : ball === shooter ? dBall : defender;
        else if (ball === shooter) defender = hunted0 && gS && !to && rng.chance(0.55) ? gS : dBall; // al flojo metido en la jugada le acaban tirando encima
        if (to) {
          // El pase se puede cortar.
          const badPass = (from: Live) => rng.chance(T.passTov * Math.exp((62 - from.r.pass) / 24 + 0.02 * from.d.riesgo) * (doubledBall ? 1.8 : 1) * (dd.pressure === 'mas' ? 1.25 : 1));
          const lost = (from: Live): boolean => {
            spend(dur * 0.75);
            from.box[F.tov] += 1;
            let stealer = 0;
            if (rng.chance(0.75)) {
              const w = weighted(rng, D.court, (l) => Math.pow(Math.max(5, l.r.steal) / 50, 4) * Math.exp(0.03 * l.d.robo));
              w.box[F.stl] += 1;
              stealer = w.p.id;
            }
            const c = ACTION_CODE[ballAct] - 1;
            ball.act[2 * c]! += 1;
            teamAct[o][2 * c]! += 1;
            ev(EV.TOV, o, from.p.id, stealer, 0, 0, tail);
            if (!stealer) { autoSubs(O, D.idx); autoSubs(D, D.idx); }
            return stealer !== 0;
          };
          if (badPass(ball)) return lost(ball);
          creator = ball;
          creatorAct = ballAct;
          if (how === ST.CUT) st(ST.CUT, to, guard(to));
          else if (how === ST.OFFSCR) st(ST.OFFSCR, to, rest(to, ball).reduce((a, b) => (b.p.attrs.str > a.p.attrs.str ? b : a)));
          else if (how === ST.POST) st(ST.POST, to, guard(ball));
          else st(how, ball, to);
          let recv = to;
          let cover: Live = toOpen && helper ? helper : how === ST.POST ? guard(ball) : guard(to);
          let look = toOpen ? T.openMake : how === ST.POST ? 0 : clampE(0.09 * adv, -0.12, 0.2) + (hunted0 && to === S ? 0.1 : 0);
          const passKind = how;
          // v0.37: la jugada sigue mientras queden tiempo y ventajas: rotación, pase de más, atacar al que llega tarde y otra
          // vez la misma pregunta (¿ayuda o se queda?) con los que tenga cerca el que entra ahora.
          let links = dur > 11 ? 2 : dur > 5 ? 1 : 0;
          /** Lo que mete de tres el que se ha quedado solo (solo para enseñarlo). */
          const tell = (l: Live, open: number) => { if (pbp && l.r.three >= 50) tail.push(META.LOOK, l.p.id, Math.round(100 * sig(logit(T.make.three) + (T.bMake * (eff(l, l.r.three) - defVal(guard(l), 'three', D))) / 20 + open + T.assistedBonus))); };
          let last: Live = ball; // quién se la ha dado
          /** Al que más tira del equipo le cuesta más soltarla (y a los demás, buscarle les sale solo). */
          const starry = (l: Live) => clampE(Math.log(Math.max(0.02, share[O.court.indexOf(l)]!) / 0.2), -1, 1.3);
          const spent = new Set<Live>([dBall]); // los defensores que ya están fuera de sitio
          for (;;) {
            if (toOpen) tell(recv, look);
            // ¿Llega la rotación? Entonces se queda solo otro, y el pase de más lo encuentra.
            if (toOpen && helper && rng.chance(sig(T.rotate + (helpQ - 62) / 18 + (dsys === 'switch' ? 0.2 : 0)))) {
              spent.add(helper);
              const rest1 = D.court.filter((l) => !spent.has(l));
              const cand = rest1.length ? rest1 : D.court.filter((l) => l !== helper && l !== dBall);
              const man = (l: Live) => O.court.find((a) => a !== last && a !== recv && !a.injured && guard(a) === l) ?? null;
              const rot = weighted(rng, cand, (l) => { const m = man(l); return m ? passNear(spotOf(recv), spotOf(m)) * Math.exp((l.r.help - 60) / 25 + (60 - m.r.three) / 20) : 0.001; });
              const next = man(rot);
              spent.add(rot);
              st(ST.ROTATE, rot, recv);
              cover = rot;
              look = T.rotMake;
              if (next && rng.chance(sig(T.extra + (recv.r.pass - 62) / 18 + 0.02 * recv.d.pase + 2.5 * kR * (lookOf(next, T.extraMake).v - lookOf(recv, T.rotMake).v) + (curSys[o] === 'motion' ? 0.4 : 0) + 0.5 * starry(next) - T.keepStar * Math.max(0, starry(recv))))) {
                if (badPass(recv)) return lost(recv);
                st(ST.EXTRA, recv, next);
                creator = recv;
                creatorAct = recv === ball ? ballAct : null;
                look = T.extraMake;
                last = recv;
                recv = next;
                toOpen = true;
                tell(recv, look);
              }
            }
            // El que defiende sale tarde: al que bota bien le compensa atacarle, sobre todo si no es un gran tirador.
            if (!toOpen || (recv === S && passKind === ST.ROLL) || recv.r.three < 50 || recv.fit.penetrar < 56) break;
            if (!rng.chance(clampE(T.closeout + (66 - recv.r.three) / 60 + (recv.r.rim - 68) / 90 + (look === T.rotMake ? 0.12 : 0), 0.02, 0.6))) break;
            st(ST.CLOSE, recv, cover);
            const adv2 = advOf(recv, 'penetrar', cover) + T.closeAdv;
            spent.add(cover);
            const d2 = decider(recv, cover, spent);
            let tax = 0;
            if (d2) {
              const m2 = manOf(d2, recv)!;
              if (goes(recv, 'penetrar', adv2, d2)) {
                st(ST.HELP, d2, m2);
                tax = T.helpTax;
                const self = 2.1 * sig(logit(0.5 * (T.make.rim + 0.44)) + (T.bMake * (eff(recv, recv.r.rim) - defVal(cover, 'rim', D))) / 20 + T.advMake * adv2 - T.helpTax) + 0.12;
                const care2 = (recv.r.pass - 66) / 20 + 0.03 * recv.d.pase;
                if (links > 0 && rng.chance(sig(T.passHelp.penetrar! + T.passEV * (lookOf(m2, T.openMake).v - self) * (0.5 + 0.5 * kR) + care2 + shut(m2) + T.passWho * starry(m2) - T.keepStar * Math.max(0, starry(recv))))) {
                  if (badPass(recv)) return lost(recv);
                  st(ST.KICK, recv, m2);
                  creator = recv;
                  creatorAct = null;
                  last = recv;
                  helper = d2;
                  cover = d2;
                  look = T.openMake;
                  recv = m2;
                  links--;
                  continue;
                }
              } else if (adv2 > 0.15) st(ST.STAY, d2, m2);
            }
            selfMade = true;
            look = T.advMake * clampE(adv2, -2, 2.5) - tax;
            break;
          }
          if (recv !== shooter || how === ST.POST) act = how === ST.POST ? 'poste' : recv === S && (how === ST.ROLL || (recv.r.three < 58 && recv !== shooter)) ? 'continuacion' : recv === S ? 'pop' : how === ST.CUT && recv === to ? 'cortes' : recv.r.three >= 50 ? 'esquina' : 'cortes';
          shooter = recv;
          defender = cover;
          openAdj += look;
          forcedKind = act === 'poste' ? 'paint' : act === 'continuacion' || act === 'cortes' ? (rng.chance(0.74) ? 'rim' : 'paint') : act === 'esquina' ? 'three' : act === 'pop' ? (rng.chance(0.72) ? 'three' : 'mid') : rng.chance(0.62) ? 'three' : 'mid';
          if (selfMade) forcedKind = rng.chance(0.78) ? 'rim' : 'mid';
          cornerLook = forcedKind === 'three' && toOpen && isCorner(spotOf(recv));
          slot = O.court.indexOf(shooter);
        }
      }
      let kind: ShotKind;
      if (putbackBy) kind = rng.chance(0.85) ? 'rim' : 'paint';
      else if (forcedKind) kind = forcedKind;
      else {
        const plan = plans[o]!;
        const fw = FOCUS_W[dd.focus];
        const sw = (k: ShotKind) => shooter.kindW[k] * LEVEL_MULT[plan[k]] * fw[k] * Math.pow(os.w[k], T.sysKind) * ds.w[k];
        const w = { rim: sw('rim'), paint: sw('paint'), mid: sw('mid'), three: sw('three') };
        // Con ventaja clara, ese tipo de tiro se busca más.
        // v0.36: y lo que peor defiende el rival para lo que es (protección del aro, poste, media o triple).
        const weak = weakOf(D, defender);
        for (const k of ['rim', 'paint', 'mid', 'three'] as ShotKind[]) w[k] *= Math.exp(clampE(-T.readKind * kR * weak[k], -0.8, 0.8));
        for (const k of ['rim', 'paint'] as const) w[k] *= Math.exp(T.mismatchKind * Math.max(0, edgeOf(shooter, defender, k) * skillOf(shooter, k) - 2));
        // v0.13: espaciado.
        if (spc === 'esquinas') w.three *= 1.18;
        else if (spc === 'cinco') { w.paint *= 0.6; w.rim *= 1.12; }
        else if (spc === 'grandes') { w.paint *= 1.25; w.three *= 0.88; }
        else if (spc === 'cuatro') { const ins = insideOf(O.court) === shooter; w.three *= ins ? 0.8 : 1.2; w.rim *= 1.08; w.paint *= ins ? 1.4 : 0.6; }
        if (transition) {
          w.rim *= 2.2;
          w.mid *= 0.5;
        }
        // v0.15: la acción inclina el tipo de tiro (respecto a lo que harían sus acciones automáticas).
        if (act && !transition) { for (const k of ['rim', 'paint', 'mid', 'three'] as ShotKind[]) w[k] *= ACTIONS[act].tilt[k] / Math.max(0.05, shooter.autoProf.tilt[k]); w.three *= T.actThree; }
        // Quien recibe de espaldas o va hacia el aro casi nunca acaba tirando de tres.
        if (act === 'poste' || act === 'cortes' || act === 'continuacion') w.three *= 0.12;
        else if (act === 'penetrar') w.three *= 0.7;
        if (need3) w.three *= 3.5;
        kind = weighted(rng, ['rim', 'paint', 'mid', 'three'] as ShotKind[], (k) => w[k]);
        if (setPlay && shooter === chosen) {
          if (setPlay.play === 'tirador') kind = 'three';
          else if (setPlay.play === 'poste') kind = 'paint';
          else if (setPlay.play === 'pnr') kind = rng.chance(0.65) ? 'rim' : 'mid';
          else if (setPlay.play === 'spanish') kind = spanishRole === 'roll' ? 'rim' : spanishRole === 'pop' ? (shooter.r.three >= 50 ? 'three' : 'mid') : rng.chance(0.5) ? 'mid' : 'rim';
          else if (setPlay.play === 'aclarado' && kind === 'paint') kind = 'mid';
        }
      }
      const corner = kind === 'three' && (cornerLook || rng.chance(T.cornerShare + (shooter.r.three - 50) * 0.002 + (setPlay?.play === 'tirador' ? 0.25 : 0) + (spc === 'esquinas' && shootersOn >= 2 && shooter.r.three >= 62 ? 0.25 : 0)
        + (spc === 'cuatro' && shooter.r.three >= 62 && insideOf(O.court) !== shooter ? 0.15 : 0) + (act ? ACTIONS[act].corner - shooter.autoProf.corner : 0)));
      // Lo que da (o quita) el espaciado al acierto: con tiradores abiertos hay sitio para penetrar.
      const bigShooter = O.court.some((l) => (l.p.pos1 === 'C' || l.p.pos1 === 'PF') && l.r.three >= 55);
      const spaceAdj = putbackBy ? 0
        : spc === 'esquinas' ? (shootersOn >= 2 ? (kind === 'rim' ? 0.04 : 0) : (kind === 'rim' ? -0.03 : 0))
        : spc === 'cinco' ? (kind === 'rim' ? (bigShooter ? 0.06 : 0.01) : kind === 'three' && !bigShooter ? -0.03 : 0)
        : spc === 'grandes' ? (kind === 'rim' ? -0.05 : kind === 'paint' ? 0.02 : -0.01)
        : spc === 'cuatro' ? (kind === 'rim' ? (shootersOn >= 3 ? 0.04 : -0.02) : kind === 'paint' && insideOf(O.court) === shooter ? 0.03 : 0)
        : spc === 'dos' ? (kind === 'rim' ? (shootersOn >= 3 ? 0.05 : -0.02) : kind === 'paint' ? -0.04 : 0)
        : shootersOn <= 1 && kind === 'rim' ? -0.03 : 0;
      const others = O.court.filter((l) => l !== shooter);
      const teamPass = avg(others, (l) => l.r.pass + 0.5 * l.d.pase + 0.4 * l.d.riesgo);
      const dosOn = sps.find((x) => x.mode === 'dos');
      const doubled = !!dosOn && dosOn.id !== shooter.p.id;
      const assistedOpp = !!creator ? !selfMade && rng.chance(T.astCredit) : !putbackBy && (!!setPlay && (['tirador', 'pnr', 'poste'].includes(setPlay.play) || (setPlay.play === 'spanish' && spanishRole !== 'handler')) && shooter === chosen ? true : false) || !putbackBy && rng.chance(sig(logit(T.assistOpp[kind]) - 0.025 * shooter.d.bote + T.bAssist * (teamPass - 50) / 20 + os.ast + ds.ast + (doubled ? 0.25 : 0) + (act ? T.actAstBase + T.actAstK * (ACTIONS[act].ast - shooter.autoProf.ast) : 0)));
      const edge = putbackBy || transition ? 0 : edgeOf(shooter, defender, kind);
      const off = eff(shooter, kind === 'three' ? shooter.r.three : kind === 'mid' ? shooter.r.mid : kind === 'rim' ? shooter.r.rim : shooter.r.post) + T.mismatchMake * edge;
      // Ayudas: al ayudado le cuesta más por dentro; a los demás les llega el balón más liberados.
      const helpAdj = [...helpOn[D.idx].entries()].some(([id, u]) => u > possIdx && O.court.some((l) => l.p.id === id))
        ? helped(shooter) ? (kind === 'rim' || kind === 'paint' ? -0.15 : -0.05) : 0.05
        : 0;
      const effort = 0.15 * defender.d.defensa;
      const def = effort + defVal(defender, kind, D);
      const kindD = kind === 'three' ? shooter.d.tres : kind === 'mid' ? shooter.d.media : kind === 'rim' ? shooter.d.aro : shooter.d.poste;
      const forced = putbackBy ? 0 : T.usageK * shooter.d.uso + T.kindK * kindD;
      // v0.25: flotar: al que dejas tirar le llega más liberado de fuera; a los demás les cuesta más por dentro.
      let markAdj = 0;
      // v0.38: dejar más solo a otro cuesta según lo que sepa hacer con ese espacio.
      const openK = sps.length ? openCost(kind === 'three' ? shooter.r.three : kind === 'mid' ? shooter.r.mid : kind === 'rim' ? shooter.r.rim : shooter.r.post) : 0;
      const inside = kind === 'rim' || kind === 'paint';
      for (const x of sps) {
        const him = x.id === shooter.p.id;
        switch (x.mode) {
          case 'flotar': markAdj += him ? (inside ? 0 : 0.06) : inside ? -0.06 : 0; break;
          case 'dos': markAdj += him ? -0.38 : 0.115 * openK; break;
          case 'negar': markAdj += him ? -0.13 : 0.045 * openK; break;
          // Cuanto mejor sea el que lleva encima, más le cuesta; los demás juegan contra cuatro en zona: dentro peor, fuera mejor.
          case 'caja': markAdj += him ? -0.22 - 0.008 * clampE(eff(defender, defender.r.perD) - 68, -12, 15) : inside ? -0.03 : 0.12 * openK; break;
          case 'trampa': markAdj += him ? (act === 'pnr' || act === 'bote' ? -0.3 : -0.03) : trapped ? 0.11 * openK : 0; break;
          case 'poste': markAdj += him ? (kind === 'paint' || act === 'poste' ? -0.34 : 0) : trapped ? 0.07 * openK : 0; break;
          case 'fisico': markAdj += him ? -0.12 - 0.006 * clampE(defender.p.attrs.str - shooter.p.attrs.str, -20, 20) : 0; break;
        }
      }
      const sysAdj = fitAdj + ds.make[kind] + (vs.make?.[kind] ?? 0) + line.make[kind] + counterOf(shapeNow(O), dsys, dd.focus) + T.heat * shooter.heat + (transition || putbackBy ? 0 : way) + (duoPlay ? duoFit : 0) + mom + CHEM.off * chem[o]! - CHEM.def * chem[1 - o]!;
      const margin = score[o] - score[1 - o];
      const clutch = period >= 4 && clock < 120 && Math.abs(margin) <= 6 ? 0.25 * (shooter.r.clutch - 50) / 50 : 0;
      let lg =
        logit(T.make[kind]) + T.bMake * (off - def) / 20 + (assistedOpp ? T.assistedBonus : -0.04) +
        (transition ? T.transitionBonus + (caught > 0 ? T.crashMake : 0) : 0) + (o === 0 ? T.homeBonus + (home.crowd ?? 0) : -T.homeBonus - (home.crowd ?? 0)) + clutch +
        (corner ? T.cornerBonus : 0) + (buzzer ? T.buzzerPenalty : 0) + (putbackBy ? 0.1 : 0) +
        (garbage() && margin > 0 ? T.garbageRelax : 0) - T.forcedShot * (planMult(O, kind) === 1 ? 0 : Math.log(planMult(O, kind)) * clampE(FORCED[kind] + weakOf(D, defender)[kind] / 9, -1.1, 2.6)) - T.forcedShot * (putbackBy ? 0 : Math.log(shooter.usageMult)) - T.scoreRegression * Math.max(-25, Math.min(25, margin)) / 10 -
        T.forcedShot * forced - (putbackBy ? 0 : 0.004 * shooter.d.contacto) - (putbackBy ? 0 : T.loadMake * Math.max(0, (share[O.court.indexOf(shooter)] ?? 0) - T.shareFree)) + markAdj + press.make + FOCUS_MAKE[dd.focus][kind] + 0.003 * avg(D.court, (l) => l.d.robo) + sysAdj +
        (setPlay && shooter === chosen ? (ato ? 0.1 : 0.04) + (setPlay.play === 'spanish' && spanishRole !== 'handler' ? 0.05 : 0) : 0) + helpAdj + spaceAdj +
        coachEdge[o] + (putbackBy ? 0 : readAdj(o, shooter.p.id, kind)) + (act ? (kind === 'three' ? 0 : T.actMake) + T.actFitK * (shooter.fit[act] - shooter.autoProf.fit) / 20 : 0) + openAdj;
      const pFoul = sig(logit(T.shootFoul[kind]) + 0.012 * shooter.d.contacto + 0.4 * (shooter.r.foulDraw - 50) / 20 + 0.3 * (50 - defender.r.disc) / 20 + 0.008 * defender.d.defensa + (kind === 'rim' || kind === 'paint' ? 0.006 * avg(D.court, (l) => l.d.tapon) : 0) + (mk(shooter) === 'fisico' ? 0.45 : 0));
      const fouled = !buzzer && rng.chance(pFoul);
      if (pbp && !putbackBy) tail.push(META.LOOK, shooter.p.id, Math.round(100 * sig(lg)));
      if (fouled) lg -= 0.55; // los tiros con falta entran menos
      const blocker = kind === 'rim' || kind === 'paint' ? weighted(rng, D.court, (l) => Math.exp((eff(l, l.r.rimProt) - 85) / T.blkSpread) * Math.exp(0.05 * l.d.tapon)) /* v0.31: mucho más concentrado en los grandes taponadores */ : defender;
      const blocked = !fouled && rng.chance(sig(logit(T.block[kind]) + T.bBlock * (eff(blocker, blocker.r.rimProt) - off) / 20 + T.bBlockElite * Math.max(0, eff(blocker, blocker.r.rimProt) - 90) + 0.012 * blocker.d.tapon));
      const made = !blocked && rng.chance(sig(lg));
      if (!putbackBy && (made || fouled) && (kind === 'paint' || kind === 'rim') && edge * skillOf(shooter, kind) >= 4) react(D.idx, shooter);
      spend(dur);

      const three = kind === 'three';
      shooter.box[three ? F.fga3 : F.fga2] += 1;
      if (isLate()) lateAdd(shooter, 1, 1);
      shooter.kn[KIND_CODE[kind]]! += 1;
      shooter.heat = made ? Math.min(3, Math.max(0, shooter.heat) + (three ? 1.2 : 0.8)) : Math.max(-1.2, shooter.heat > 0 ? shooter.heat - 1.1 : shooter.heat - 0.35);
      defender.box[F.dfga] += 1;
      if (made) defender.box[F.dfgm] += 1;
      let passer: Live | null = null;
      if (made) {
        shooter.box[three ? F.fgm3 : F.fgm2] += 1;
        addPts(O, shooter, three ? 3 : 2);
        if (assistedOpp) {
          // v0.15: los que dirigen (pick and roll, penetrar, poste alto) tienen más el balón y dan más asistencias.
          // v0.25: los pasadores de élite (pase > 75) son el centro del ataque, sean del puesto que sean.
          passer = creator ?? swingFrom ?? weighted(rng, others, (l) => Math.pow(Math.max(5, l.r.pass) / 50, T.astSkillExp) * Math.pow(Math.max(10, l.r.handle) / 50, T.astHandleExp) * Math.exp(0.04 * l.d.pase + 0.015 * l.d.riesgo + 0.05 * Math.max(0, l.r.pass - 75)) * (doubled && dosOn!.id === l.p.id ? 1.8 : 1)
            * (1 + T.astHandler * (prioOf(l, 'pnr') + 0.7 * prioOf(l, 'penetrar') + 0.8 * prioOf(l, 'codo'))));
          passer.box[F.ast] += 1;
        }
      }
      if (blocked) {
        blocker.box[F.blk] += 1;
        shooter.box[F.blka] += 1;
      }
      const pt = sampleShot(rng, kind, { corner });
      // v0.37: el tiro sale del lado en el que está (los que vienen de una entrada, del lado por el que se entra).
      if (spots && kind !== 'rim') { const sd = selfMade || shooter === (creator ?? shooter) ? dir : sideOf(spotOf(shooter)); if (sd && pt.x * sd < 0) pt.x = -pt.x; }
      const zone = zoneOf(pt.x, pt.y);
      shots.push(shooter.p.id, pt.x, pt.y, zone | (made ? 16 : 0) | (passer ? 32 : 0) | (blocked ? 64 : 0) | (putbackBy ? 128 : 0) | (Math.min(period, 15) << 8));
      ev(made ? EV.MADE : EV.MISS, o, shooter.p.id, passer?.p.id ?? (blocked ? blocker.p.id : 0), KIND_CODE[kind] + (three ? 30 : 20) + (blocked ? 100 : 0) + (pt.x + 100) * 1000 + (act ? ACTION_CODE[act] * 1_000_000 : 0), pt.y, tail);
      tail = [];
      // v0.15: lo que da cada acción (usos y puntos, tiros libres incluidos más abajo).
      const ptsBefore = shooter.box[F.pts]! - (made ? (three ? 3 : 2) : 0);
      const credit = (pts: number) => {
        if (act) { const c = ACTION_CODE[act] - 1; shooter.act[2 * c]! += 1; shooter.act[2 * c + 1]! += pts; }
        const ca = creatorAct ?? act;
        if (ca) { const c = ACTION_CODE[ca] - 1; teamAct[o][2 * c]! += 1; teamAct[o][2 * c + 1]! += pts; }
        if (creator && creatorAct) { const c = ACTION_CODE[creatorAct] - 1; creator.act[2 * c]! += 1; creator.act[2 * c + 1]! += pts; }
      };
      putbackBy = null;
      transition = false;

      if (fouled) {
        const fouler = kind === 'rim' || kind === 'paint' ? (rng.chance(0.5) ? defender : blocker) : defender;
        foul(D, fouler, shooter, true);
        autoSubs(O, D.idx);
        autoSubs(D, D.idx);
        const res = freeThrows(O, D, shooter, made ? 1 : three ? 3 : 2);
        credit(shooter.box[F.pts]! - ptsBefore);
        if (res === 'end') {
          autoSubs(O, D.idx);
          autoSubs(D, D.idx);
          return false;
        }
        shotClock = 14;
        continue;
      }
      credit(made ? (three ? 3 : 2) : 0);
      if (made) {
        // v0.20: regla FIBA (art. 19): una canasta en juego no es ocasión de cambio, salvo en los 2 últimos minutos del
        // 4º cuarto o de la prórroga, y entonces solo para el equipo que la recibe.
        if (period >= 4 && clock <= 120) autoSubs(D, D.idx);
        return false;
      }
      if (clock <= 0) return false;
      const orebBy = rebound(O, D, T.oreb + (spc === 'grandes' ? 0.02 : spc === 'cinco' ? -0.04 : spc === 'cuatro' ? -0.015 : spc === 'dos' ? -0.03 : 0), blocked);
      if (orebBy) {
        shotClock = 14;
        if (rng.chance(T.putback)) putbackBy = orebBy;
        continue;
      }
      return true;
    }
    return false;
  };

  /** Pide un tiempo muerto: corta el parcial del rival, da algo de aire y unas posesiones de concentración. */
  const callTimeout = (sIdx: 0 | 1, auto: boolean, nextO?: number) => {
    if (tLeft[sIdx] <= 0) return false;
    tLeft[sIdx] -= 1;
    lastTO[sIdx] = possIdx;
    runPts[1 - sIdx] = 0;
    focusUntil[sIdx] = possIdx + 6;
    for (const l of sides[sIdx].court) l.energy = Math.min(1, l.energy + 0.07);
    ev(EV.TIMEOUT, sIdx, 0, 0, auto ? 1 : 0);
    autoSubs(sides[sIdx], nextO);
    // v0.17: tras un tiempo muerto de la IA (o de tu ayudante), una jugada diseñada para la siguiente posesión.
    if ((isAI[sIdx] || auto) && !playCall[sIdx]) playCall[sIdx] = { play: aiPlay(sIdx) };
    review(sIdx);
    if (possIdx - atkSince[sIdx]! >= 12) reviewAttack(sIdx);
    return true;
  };
  /** Qué jugada pide el entrenador: para su tirador, su poste, un pick and roll (normal o Spanish) o para su estrella. */
  const aiPlay = (sIdx: 0 | 1): PlayKey => {
    const c = sides[sIdx].court;
    const top = (f: (l: Live) => number) => Math.max(...c.map(f));
    if (top((l) => l.r.three) >= 72 && rng.chance(0.4)) return 'tirador';
    if (top((l) => l.r.post) >= 70 && rng.chance(0.35)) return 'poste';
    if (top((l) => l.r.handle) >= 60 && top((l) => l.fit.continuacion) >= 60) return rng.chance(0.45) ? 'spanish' : 'pnr';
    return 'estrella';
  };
  /** Tiempos muertos automáticos (del ayudante en tu equipo; del entrenador rival en la IA). */
  const autoTimeouts = (nextO: number) => {
    for (const sIdx of [0, 1] as const) {
      const cfg = autoTO[sIdx]!;
      // v0.36: final igualado, con balón y por detrás o empatados: tiempo muerto para preparar la jugada.
      const m = score[sIdx]! - score[1 - sIdx]!;
      if (cfg.on && nextO === sIdx && period >= 4 && clock <= 45 && clock >= 2 && m <= 0 && m >= -5 && tLeft[sIdx]! > 0 && possIdx - lastTO[sIdx]! >= 3 && endAuto(sIdx)) { callTimeout(sIdx, true, nextO); continue; }
      if (!cfg.on || tLeft[sIdx] <= 0 || clock < 20 || possIdx - lastTO[sIdx]! < 8) continue;
      const tired = avg(sides[sIdx].court, (l) => l.energy) < 0.62 && tLeft[sIdx] > 1;
      if (runPts[1 - sIdx]! >= cfg.run || tired) callTimeout(sIdx, true, nextO);
    }
  };
  /**
   * v0.36: el entrenador repasa la defensa antes de cada cuarto y en sus tiempos muertos. Con los que están jugando (los
   * de pista cuentan más) calcula lo que anotaría el rival con cada sistema, prioridad, marcaje y presión, y cambia si gana
   * al menos un punto por 100 posesiones. Cuanto más partido lleva visto, mejor sabe quién está fino.
   * Lo hace la IA y también tu ayudante si eliges la defensa «Según el rival». Con otra defensa tuya, el ayudante solo
   * pone, desde el descanso, el marcaje especial (salvo que lo desactives en Táctica o ya lo hayas elegido tú).
   */
  const defAuto = [isAI[0]! || !!home.tactics?.defAuto, isAI[1]! || !!away.tactics?.defAuto];
  const baseSys: DefSystem[] = [defs[0]!.system ?? 'individual', defs[1]!.system ?? 'individual'];
  const plain = new Map<Live, R>();
  const men = (s: Side): CoachMan[] => {
    const seen = clampE(possIdx / 110, 0, 1);
    const t = Math.max(1, gameSec());
    return s.all.filter((l) => !gone(l)).map((l) => {
      const r0 = plain.get(l) ?? plain.set(l, ratings(l.p.attrs, l.p.height_cm, 0, l.p.wingspan_cm)).get(l)!;
      const r = { ...r0 };
      for (const k of ['three', 'mid', 'rim', 'post'] as const) r[k] = r0[k] + seen * (l.r[k] - r0[k]);
      return { p: l.p, r, m: 0.55 * (l.box[F.sec]! / t) + (l.onCourt ? 0.45 : 0), seen: { sec: l.box[F.sec]!, uses: l.box[F.fga2]! + l.box[F.fga3]! + 0.44 * l.box[F.fta]! + l.box[F.tov]!, kn: l.kn } };
    }).filter((x) => x.m > 0.05);
  };
  const review = (d: 0 | 1) => {
    const assist = [home, away][d]!.tactics?.assistant ?? true;
    if (!defAuto[d] && !(assist && period >= 3 && !defs[d]!.special)) return;
    const cur = defs[d]!;
    const now: DefPlan = { system: cur.system ?? 'individual', focus: cur.focus, pressure: cur.pressure, special: cur.special ?? null, line: cur.line ?? 'media' };
    const margin = score[d]! - score[1 - d]!;
    const off = offAuto[1 - d] ? null : offSys[1 - d]!;
    const need = period >= 4 ? clampE((-margin - 6) / 4, -2.5, 3) : clampE((-margin - 12) / 6, -1.5, 1.5);
    const r = bestDefense(remember(men(sides[1 - d]!), [home, away][d]!.memo), men(sides[d]!), now, off, { base: baseSys[d], loyal: isAI[d] ? 1.5 : 0.4, noise: () => (rng.next() - 0.5) * (isAI[d] ? 2.2 : 0.6) * coachErr[d]!, need });
    const nx = defAuto[d] ? r.plan : { ...now, special: r.plan.special?.mode === 'flotar' ? null : r.plan.special };
    const same = nx.system === now.system && nx.focus === now.focus && nx.pressure === now.pressure && nx.special?.id === now.special?.id && nx.special?.mode === now.special?.mode && (nx.line ?? 'media') === (now.line ?? 'media');
    if (same || (defAuto[d] && r.gain < 1.2 && Math.abs(need) < 1)) return;
    defs[d] = { ...cur, ...nx };
    ev(EV.ADJUST, d, 0, nx.special?.id ?? 0, planCode(nx));
  };
  /** v0.38: el ataque que lleva el entrenador (el rival siempre; el tuyo, si se lo dejas a tu segundo). */
  const atkAuto = [home, away].map((t, i) => t.tactics?.atkAuto ?? isAI[i]!);
  const atkSince = [0, 0];
  const setNow = (o: 0 | 1): AtkSet => ({ attack: atkPlan[o]!, focus: focusOn[o] ?? null, focus2: pairOn[o] ?? null, spacing: spacings[o]!, shot: plans[o]! });
  const putSet = (o: 0 | 1, x: AtkSet) => { atkPlan[o] = x.attack; focusOn[o] = x.focus; pairOn[o] = x.focus2; spacings[o] = x.spacing; plans[o] = { ...x.shot }; atkSince[o] = possIdx; };
  /** v0.41: tu ayudante cuenta además con lo que está funcionando: lo que sacáis al atacar a cada uno y si hoy entra más de fuera o de dentro. */
  const hitting = (o: 0 | 1) => { const t = (k: number) => sides[o].all.reduce((a, l) => a + l.box[k]!, 0); return todayLean(t(F.fgm2), t(F.fga2), t(F.fgm3), t(F.fga3)); };
  let midDone = 0;
  const reviewAttack = (o: 0 | 1) => {
    if (!atkAuto[o] || garbage()) return;
    const mine = men(sides[o]), theirs = men(sides[1 - o]!);
    const seen = new Map<number, AtkSeen>(mine.map((m) => { const l = sides[o].all.find((q) => q.p.id === m.p.id)!; return [m.p.id, { pts: l.box[F.pts]!, uses: m.seen!.uses, sec: m.seen!.sec }]; }));
    const x = { mine, theirs, seen, period, foes: new Map(sides[1 - o]!.court.map((l) => { const f = isAI[o] ? undefined : foe[o].get(l.p.id); return [l.p.id, { fouls: l.fouls, energy: l.energy, ...(f ? { n: f[0]!, pts: f[1]! } : {}) }]; })), ...(isAI[o] ? {} : { today: hitting(o) }), court: new Set(sides[o].court.map((l) => l.p.id)), oppCourt: new Set(sides[1 - o]!.court.map((l) => l.p.id)) };
    const eye = () => (isAI[o] ? (rng.next() - 0.5) * 1.6 * coachErr[o]! : 0); // el rival no siempre acierta
    const best = attackIdeas(x).slice(0, 6).map((i) => ({ i, v: i.gain + eye() })).sort((a, b) => b.v - a.v)[0];
    const now = setNow(o);
    const cur = valueOfSet(x, now);
    if (best && best.i.gain >= 0.7 && best.v > cur + 0.7) {
      if (sameSet(best.i.set, now)) return;
      putSet(o, best.i.set);
      ev(EV.ADJUST, o, best.i.who[0] ?? 0, best.i.who[1] ?? 0, ADJ.ATTACK + (best.i.way === 'abiertos' ? 100 : best.i.way === 'dentro' ? 200 : 0) + 1000 * (best.i.prey ?? 0));
    } else if (cur < -0.4 && !sameSet(now, FREE)) { putSet(o, FREE); ev(EV.ADJUST, o, 0, 0, ADJ.ATTACK); }
  };
  const defSnap = (d: number) => {
    const x = defs[d]!;
    const m = marksOf(d);
    return { system: x.system ?? 'individual', pressure: x.pressure, focus: x.focus, special: m[0] ?? null, special2: m[1] ?? null, line: x.line ?? 'media' };
  };

  /** Emparejamientos de la defensa d como objeto (atacante → defensor) para la pantalla. */
  const matchObj = (d: number): Record<number, number> => Object.fromEntries([...matchOf(d).entries()].map(([a, l]) => [a, l.p.id]));
  const jumpWinner: 0 | 1 = rng.chance(0.5) ? 0 : 1;
  let ot = 0;
  while (true) {
    clock = period <= 4 ? 600 : 300;
    if (period >= 2) { review(0); review(1); reviewAttack(0); reviewAttack(1); }
    if (period === 3) {
      tLeft[0] = 3;
      tLeft[1] = 3;
    } else if (period >= 5) {
      tLeft[0] = 1;
      tLeft[1] = 1;
    }
    let o: 0 | 1 = period === 1 || period === 3 ? jumpWinner : period <= 4 ? ((1 - jumpWinner) as 0 | 1) : rng.chance(0.5) ? 0 : 1;
    for (const s of sides) {
      s.teamFouls = 0;
      const rest = period === 3 ? 0.35 : 0.18;
      for (const l of s.all) { l.energy = Math.min(1, l.energy + rest); l.heat *= period === 3 ? 0.4 : 0.6; }
      // v0.12: tras el descanso sale el quinteto titular (si está fresco y sin problemas de faltas).
      const lu = teamsIn[s.idx]!.lineup;
      const hand = !!lu && (Object.keys(lu.minutes ?? {}).length > 0 || Object.keys(lu.posMinutes ?? {}).length > 0);
      if (period === 3 && autoOn[s.idx] && !hand) {
        const now = gameSec();
        [...startFive].filter((l) => sides[s.idx]!.all.includes(l)).forEach((l) => {
          if (l.onCourt || gone(l) || l.fouls >= 4 || l.energy < 0.8) return;
          const slot = s.court.findIndex((c) => !startFive.has(c) && naturalPenalty(l.p, POSITIONS[s.court.indexOf(c)]!) <= naturalPenalty(c.p, POSITIONS[s.court.indexOf(c)]!) + 1);
          if (slot >= 0) swapIn(s, slot, l, now, null, false);
        });
      }
      if (period > 1) autoSubs(s, o);
    }
    ev(EV.START, 0);
    let live = false;
    while (clock > 0) {
      // Órdenes del entrenador pendientes para esta posesión.
      while (pending.length && pending[0]!.at <= possIdx) {
        const iv = pending.shift()!;
        const s = sides[iv.side];
        if (iv.kind === 'sub') {
          const out = s.court.findIndex((l) => l.p.id === iv.out);
          const inn = s.all.find((l) => l.p.id === iv.in && !l.onCourt && !gone(l));
          // v0.12: el cambio manual ya no apaga los automáticos; el que entra queda protegido 2 minutos.
          if (out >= 0 && inn) swapIn(s, out, inn, gameSec(), iv.role ?? 'normal', true);
        } else if (iv.kind === 'timeout') callTimeout(iv.side, false, o);
        else if (iv.kind === 'plan') plans[iv.side] = { ...iv.shot };
        else if (iv.kind === 'auto') autoOn[iv.side] = iv.on;
        else if (iv.kind === 'defense') { defs[iv.side] = { ...DEFAULT_DEFENSE, ...iv.defense }; if (!isAI[iv.side]) defAuto[iv.side] = iv.auto ?? false; if (iv.auto) review(iv.side); }
        else if (iv.kind === 'attack') atkPlan[iv.side] = iv.target;
        else if (iv.kind === 'atkset') { atkAuto[iv.side] = iv.auto ?? false; if (iv.auto) reviewAttack(iv.side); else putSet(iv.side, iv.set); }
        else if (iv.kind === 'offense') {
          offSys[iv.side] = iv.offense;
          offAuto[iv.side] = iv.auto ?? false;
          paces[iv.side] = iv.pace;
        } else if (iv.kind === 'autoTimeout') autoTO[iv.side] = { on: iv.on, run: iv.run };
        else if (iv.kind === 'focus') { focusOn[iv.side] = iv.target; pairOn[iv.side] = iv.pair ?? null; }
        else if (iv.kind === 'spacing') spacings[iv.side] = iv.spacing;
        else if (iv.kind === 'boards') boards[iv.side] = iv.boards;
        else if (iv.kind === 'play') playCall[iv.side] = { play: iv.play, target: iv.target };
        else if (iv.kind === 'clutch') {
          clutchSet[iv.side] = !iv.auto;
          if (iv.auto) clutchAuto[iv.side] = true;
          foulMode[iv.side] = iv.foul;
          holdMode[iv.side] = iv.hold;
        }
      }
      autoTimeouts(o);
      // v0.41: si lo lleva tu ayudante, también repasa a mitad de cada cuarto (no espera al siguiente ni a un tiempo muerto).
      if (midDone < period && period <= 4 && clock <= 300) {
        midDone = period;
        for (const d of [0, 1] as const) if (!isAI[d]) { if (defAuto[d]) review(d); if (atkAuto[d]) reviewAttack(d); }
      }
      // v0.31: el lesionado sale en cuanto acaba la jugada, aunque no haya parada.
      for (const s of sides) if (s.court.some((l) => l.injured)) autoSubs(s, o);
      if (timeline) {
        const energy: Record<number, number> = {};
        const fouls: Record<number, number> = {};
        for (const s of sides) for (const l of s.all) { energy[l.p.id] = Math.round(l.energy * 100) / 100; fouls[l.p.id] = l.fouls; }
        // v0.19: el emparejamiento que se enseña no debe tocar la caché del partido (si no, el resultado con y sin
        // línea de tiempo podía ser distinto: el directo no coincidía con el guardado).
        const mc: typeof matchCache = [matchCache[0], matchCache[1]];
        const match: [Record<number, number>, Record<number, number>] = [matchObj(1), matchObj(0)];
        const offs: [OffMix, OffMix] = [offSnap(0), offSnap(1)];
        matchCache[0] = mc[0]!;
        matchCache[1] = mc[1]!;
        timeline.push({ i: possIdx, period, clock: Math.ceil(clock), score: [score[0], score[1]], court: [sides[0].court.map((l) => l.p.id), sides[1].court.map((l) => l.p.id)], energy, fouls, teamFouls: [sides[0].teamFouls, sides[1].teamFouls], run: [runPts[0], runPts[1]], tLeft: [tLeft[0], tLeft[1]], match, defs: [defSnap(0), defSnap(1)], offs, sys: [[...sysStats[0]], [...sysStats[1]]], boards: [boardSnap(0), boardSnap(1)], atk: [setNow(0), setNow(1)] });
      }
      pickSystem(o);
      const before = score[o];
      const si = 2 * OFF_KEYS.indexOf(curSys[o]);
      attacked = null;
      live = possession(o, live);
      if (attacked) { const id = (attacked as Live).p.id; const r = foe[o].get(id) ?? foe[o].set(id, [0, 0]).get(id)!; r[0]! += 1; r[1]! += score[o] - before; }
      sysStats[o][si]! += 1;
      sysStats[o][si + 1]! += score[o] - before;
      possIdx++;
      o = (1 - o) as 0 | 1;
    }
    ev(EV.END, 0);
    if (period >= 4 && score[0] !== score[1]) break;
    if (period >= 4) ot += 1;
    period += 1;
    if (period > 20) break; // salvaguarda
  }

  const box = new Map<number, number[]>();
  const side = new Map<number, 0 | 1>();
  for (const s of sides) {
    for (const l of s.all) {
      const b = Array.from(l.box);
      b[F.sec] = Math.round(b[F.sec]!);
      box.set(l.p.id, b);
      side.set(l.p.id, s.idx);
    }
    // Los segundos redondeados deben sumar exactamente 5 × duración del partido.
    const total = (2400 + ot * 300) * 5;
    const rows = s.all.map((l) => box.get(l.p.id)!);
    const diff = total - rows.reduce((a, b) => a + b[F.sec]!, 0);
    if (diff !== 0) rows.reduce((a, b) => (b[F.sec]! > a[F.sec]! ? b : a))[F.sec]! += diff;
  }
  if (timeline) {
    const energy: Record<number, number> = {};
    const fouls: Record<number, number> = {};
    for (const s of sides) for (const l of s.all) { energy[l.p.id] = Math.round(l.energy * 100) / 100; fouls[l.p.id] = l.fouls; }
    timeline.push({ i: possIdx, period, clock: 0, score: [score[0], score[1]], court: [sides[0].court.map((l) => l.p.id), sides[1].court.map((l) => l.p.id)], energy, fouls, teamFouls: [sides[0].teamFouls, sides[1].teamFouls], run: [runPts[0], runPts[1]], tLeft: [tLeft[0], tLeft[1]], match: [matchObj(1), matchObj(0)], defs: [defSnap(0), defSnap(1)], offs: [offSnap(0), offSnap(1)], sys: [[...sysStats[0]], [...sysStats[1]]], boards: [boardSnap(0), boardSnap(1)], atk: [setNow(0), setNow(1)] });
  }
  const slotSec = new Map<number, number[]>();
  const acts = new Map<number, number[]>();
  for (const sd of sides) for (const l of sd.all) { slotSec.set(l.p.id, l.slotSec); if (l.act.some((x) => x > 0)) acts.set(l.p.id, l.act); }
  return { late, score, ot, poss, box, side, slotSec, starters, shots, pbp, timeline, units, acts, injuries, sys: sysStats };
}
