/**
 * v0.35 «Mi jugador»: jugar los momentos de un partido.
 *
 * 1. Se simula el día en una transacción que se deshace: así se sabe cómo iría el partido sin ti decidiendo (marcador, tu línea).
 * 2. De tu línea salen los momentos: cada uno sustituye a una jugada tuya de verdad (un tiro, una pérdida o una defensa), en
 *    su minuto y con su marcador. Si el partido llega apretado, el último es la jugada final.
 * 3. En cada momento eliges. La probabilidad sale de tus atributos contra los del rival que te toca (jugadores reales de la
 *    partida), de tu energía, tu racha y la presión. Leer sus puntos flojos importa más que la suerte.
 * 4. Al acabar se simula el día de verdad con la misma semilla y se corrige con la diferencia (mypatch.ts).
 *
 * Lo que haces en la pista te mejora justo en eso (`learn`), y el entrenador valora si sigues su plan.
 */
import { type AttrKey, type Attrs, ATTRS } from './attributes';
import { upgradeCost } from './mybuild';
import * as MJ from './myplayer';
import { type BoxDelta, type MyPatch, PATCH_KEY } from './mypatch';
import { Rng, mixSeed } from './rng';
import { type CMan, type Court, type CourtOpt, endFrames, enter, firstOpts, manOf, secondOpts, setupCourt } from './mycourt';
import type { Frame } from './playframes';
import { type Db, bumpRevision, setSetting, transaction } from './schema';

export interface Rival { id: number; name: string; pos: string; ovr: number; attrs: Attrs; h: number }
/** `act`, `to`, `make`, `note` y `dir`: solo en las jugadas en la pista (mycourt.ts). */
export interface Opt { key: string; label: string; p: number; pts: number; energy: number; hint: string; act?: string; to?: number; make?: number; note?: string; dir?: -1 | 1 }
export interface Moment { q: number; clock: string; kind: 'ataque' | 'defensa' | 'final'; title: string; text: string; against: string; own: number; opp: number; opts: Opt[]; base: { me: BoxDelta; own: number; opp: number }; /** v0.37: la jugada en la pista, en dos pasos. */ court?: Court; done?: { label: string; ok: boolean; text: string; own: number; opp: number } }
export interface MatchState {
  key: string; game: number; junior: boolean; club: number; home: boolean; rival: string; comp: string; minutes: number;
  base: { own: number; opp: number }; own: number; opp: number; me: BoxDelta; star: BoxDelta; mates: Record<number, BoxDelta>;
  man: Rival; ace: Rival; /** v0.37: tus compañeros y los suyos, para colocarlos en la pista. */ squad?: { me: CMan; mates: CMan[]; foes: CMan[] }; mateIds: number[]; mateName: string; mateId: number;
  order: { key: string; text: string }; i: number; energy: number; streak: number; moments: Moment[]; count: Record<string, number>; learn: Partial<Record<AttrKey, number>>; trust: number; mood: number;
}
export interface MatchReport { rival: string; home: boolean; own: number; opp: number; win: boolean; was: { own: number; opp: number }; order: { text: string; ok: boolean }; learn: { label: string; add: number; now: number; cost: number; up: boolean }[]; line: { pts: number; reb: number; ast: number; min: number; grade: number | null } | null; moments: { label: string; ok: boolean; text: string }[]; trust: number }

const sig = (x: number) => 1 / (1 + Math.exp(-x));
const logit = (p: number) => Math.log(p / (1 - p));
const cl = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
type W = Partial<Record<AttrKey, number>>;
const avg = (a: Attrs, w: W) => { let s = 0; let n = 0; for (const [k, v] of Object.entries(w)) { s += a[k as AttrKey] * v!; n += v!; } return s / n; };

/* ───────────── Qué se puede hacer en cada situación ───────────── */

type Out = 'dos' | 'tres' | 'pase' | 'seguro' | 'falta' | 'robo' | 'aguanta' | 'tapon' | 'rebote' | 'cargo';
interface Act { key: string; label: string; my: W; his: W; who?: 'aro'; base: number; out: Out; en: number; hint: string; tag: 'tiro' | 'aro' | 'pase' | 'seguro' | 'def' }
const A: Record<string, Act> = {
  penetrar: { key: 'penetrar', label: 'Atacar el aro', my: { drive: 3, fin: 3, agi: 1, spd: 1 }, his: { perd: 2, agi: 2, intd: 2 }, base: 0.5, out: 'dos', en: 12, hint: 'Penetración y finalización contra sus pies', tag: 'aro' },
  contacto: { key: 'contacto', label: 'Buscar la falta', my: { drive: 2, str: 2, ft: 3 }, his: { disc: 3, intd: 1, str: 1 }, base: 0.52, out: 'falta', en: 15, hint: 'Cuenta tu fuerza y tus libres contra su disciplina', tag: 'aro' },
  bote: { key: 'bote', label: 'Tiro tras bote', my: { cre: 3, sht2: 3, hdl: 1 }, his: { perd: 4, jmp: 1 }, base: 0.44, out: 'dos', en: 7, hint: 'Creación y tiro de dos contra su defensa exterior', tag: 'tiro' },
  tripleb: { key: 'tripleb', label: 'Triple tras bote', my: { sht3: 4, cre: 2 }, his: { perd: 4 }, base: 0.29, out: 'tres', en: 6, hint: 'El más difícil, y vale tres', tag: 'tiro' },
  triple: { key: 'triple', label: 'Triple liberado', my: { sht3: 5, offb: 1 }, his: { hlpd: 2, agi: 1 }, base: 0.38, out: 'tres', en: 4, hint: 'Estás solo: puro tiro', tag: 'tiro' },
  pase: { key: 'pase', label: 'Pase al hueco', my: { pas: 3, vis: 3, iq: 1 }, his: { ant: 3, hlpd: 2, stl: 1 }, base: 0.52, out: 'pase', en: 4, hint: 'Pase y visión contra su anticipación', tag: 'pase' },
  extra: { key: 'extra', label: 'Un pase más', my: { pas: 2, vis: 2, iq: 2 }, his: { hlpd: 3, ant: 1 }, base: 0.55, out: 'pase', en: 2, hint: 'La ayuda viene hacia ti: alguien queda solo', tag: 'pase' },
  poste: { key: 'poste', label: 'Postear', my: { post: 4, str: 2, fin: 1 }, his: { str: 3, intd: 3 }, base: 0.48, out: 'dos', en: 11, hint: 'Poste y fuerza contra la suya', tag: 'aro' },
  parar: { key: 'parar', label: 'Parar y reorganizar', my: { iq: 2, hdl: 2 }, his: { ant: 1 }, base: 0.88, out: 'seguro', en: 0, hint: 'Sin riesgo: decide el equipo', tag: 'seguro' },
  bandeja: { key: 'bandeja', label: 'Acabar tú', my: { fin: 3, spd: 2, jmp: 1 }, his: { spd: 3, blk: 1 }, base: 0.62, out: 'dos', en: 9, hint: 'Velocidad y finalización', tag: 'aro' },
  palmeo: { key: 'palmeo', label: 'Palmear', my: { oreb: 3, fin: 2, jmp: 2 }, his: { dreb: 3, blk: 1 }, base: 0.47, out: 'dos', en: 9, hint: 'Rebote y salto contra su rebote', tag: 'aro' },
  sacar: { key: 'sacar', label: 'Sacarla fuera', my: { pas: 2, vis: 2, iq: 1 }, his: { ant: 2 }, base: 0.6, out: 'pase', en: 3, hint: 'Catorce segundos nuevos para un triple', tag: 'pase' },
  corte: { key: 'corte', label: 'Cortar a canasta', my: { offb: 4, fin: 2 }, his: { hlpd: 3, intd: 1 }, base: 0.53, out: 'dos', en: 8, hint: 'Movimiento sin balón contra sus ayudas', tag: 'aro' },
  bloqueo: { key: 'bloqueo', label: 'Bloquear para otro', my: { str: 3, iq: 2 }, his: { pnr: 3 }, base: 0.52, out: 'seguro', en: 4, hint: 'No sale en la estadística; el equipo lo nota', tag: 'pase' },
  apretar: { key: 'apretar', label: 'Apretarle arriba', my: { perd: 4, agi: 2, stl: 1 }, his: { hdl: 3, drive: 2 }, base: 0.5, out: 'aguanta', en: 11, hint: 'Bueno si bota mal; malo si te gana en el uno contra uno', tag: 'def' },
  espacio: { key: 'espacio', label: 'Darle un metro', my: { perd: 2, iq: 2, jmp: 1 }, his: { sht3: 4, sht2: 1 }, base: 0.52, out: 'aguanta', en: 5, hint: 'Bueno si no tira; un regalo si es tirador', tag: 'def' },
  llevar: { key: 'llevar', label: 'Llevarle a la ayuda', my: { hlpd: 3, iq: 2, perd: 1 }, his: { pas: 3, vis: 2 }, base: 0.52, out: 'aguanta', en: 6, hint: 'Bueno si no ve el pase; malo si es pasador', tag: 'def' },
  robo: { key: 'robo', label: 'Saltar al robo', my: { stl: 4, ant: 3 }, his: { hdl: 2, pas: 3 }, base: 0.3, out: 'robo', en: 9, hint: 'Si llegas, contraataque; si no, le dejas pasar', tag: 'def' },
  tapar: { key: 'tapar', label: 'Ir al tapón', my: { blk: 4, jmp: 2, intim: 1 }, his: { fin: 4, jmp: 1 }, base: 0.36, out: 'tapon', en: 11, hint: 'Tapón y salto contra su finalización', tag: 'def' },
  cargo: { key: 'cargo', label: 'Sacar la falta en ataque', my: { iq: 3, disc: 2, ant: 2 }, his: { drive: 2, disc: 2 }, base: 0.36, out: 'cargo', en: 6, hint: 'Colocación y sangre fría', tag: 'def' },
  suelo: { key: 'suelo', label: 'Quedarte en el suelo', my: { intd: 3, hlpd: 2, str: 1 }, his: { fin: 3, str: 1 }, base: 0.47, out: 'aguanta', en: 5, hint: 'Molestar sin regalar la falta', tag: 'def' },
  cerrar: { key: 'cerrar', label: 'Cerrar el rebote', my: { dreb: 4, str: 2 }, his: { oreb: 3, str: 2 }, base: 0.66, out: 'rebote', en: 6, hint: 'Rebote y fuerza contra la suya', tag: 'def' },
};
interface Sit { key: string; title: string; text: (m: string, d: string) => string; acts: string[]; when?: (h: number, pos: string) => boolean; w: number }
const BIG = (h: number, pos: string) => h >= 201 || pos === 'PF' || pos === 'C';
const ATT: Sit[] = [
  { key: 'pnr', title: 'Bloqueo directo', text: (m, d) => `Sales del bloqueo de ${m} con ${d} medio paso por detrás.`, acts: ['penetrar', 'tripleb', 'pase', 'parar'], when: (h, p) => !BIG(h, p) || p === 'PF', w: 3 },
  { key: 'iso', title: 'Uno contra uno', text: (_m, d) => `Aclarado para ti. ${d} te espera en defensa.`, acts: ['penetrar', 'bote', 'contacto', 'pase'], w: 2 },
  { key: 'esquina', title: 'Solo en la esquina', text: (m, d) => `${m} arrastra la ayuda y te llega el balón. ${d} viene corriendo.`, acts: ['triple', 'penetrar', 'extra'], w: 2.4 },
  { key: 'contra', title: 'Contraataque', text: (m, d) => `Robo y a correr: ${m} por el otro lado y ${d} como único defensor.`, acts: ['bandeja', 'pase', 'triple'], w: 1.8 },
  { key: 'poste', title: 'De espaldas al aro', text: (_m, d) => `La recibes en el poste bajo con ${d} encima.`, acts: ['poste', 'bote', 'pase'], when: BIG, w: 3 },
  { key: 'reo', title: 'Rebote de ataque', text: (_m, d) => `El tiro sale largo y le ganas la posición a ${d}.`, acts: ['palmeo', 'contacto', 'sacar'], when: BIG, w: 1.8 },
  { key: 'dos1', title: 'Te hacen dos contra uno', text: (m, d) => `${d} y otro más saltan a por ti. ${m} pide el balón.`, acts: ['pase', 'penetrar', 'parar'], w: 1.3 },
  { key: 'sinbalon', title: 'Sin balón', text: (_m, d) => `${d} mira el balón un segundo de más.`, acts: ['corte', 'triple', 'bloqueo'], w: 1.8 },
];
const DEF: Sit[] = [
  { key: 'par', title: 'Te ataca su figura', text: (_m, d) => `${d} pide aclarado contra ti.`, acts: ['apretar', 'espacio', 'llevar'], w: 3 },
  { key: 'linea', title: 'Línea de pase', text: (_m, d) => `Ves venir el pase para ${d}.`, acts: ['robo', 'llevar', 'espacio'], w: 1.4 },
  { key: 'ayuda', title: 'Llega a la pintura', text: (_m, d) => `${d} se ha ido de su par y entra solo.`, acts: ['tapar', 'cargo', 'suelo'], w: 1.8 },
  { key: 'red', title: 'Rebote en el aire', text: (_m, d) => `Tiro fallado y ${d} busca la posición dentro.`, acts: ['cerrar', 'tapar', 'robo'], when: BIG, w: 1.6 },
];
const FINAL: Sit = { key: 'final', title: 'La última', text: (m, d) => `Quedan segundos y el balón es tuyo. ${d} no te suelta y ${m} está abierto.`, acts: ['tripleb', 'penetrar', 'contacto', 'pase'], w: 1 };

const ORDERS: { key: string; text: string; ok: (c: Record<string, number>, n: number) => boolean }[] = [
  { key: 'mueve', text: 'Mover el balón: que pase por más de uno', ok: (c) => (c.pase ?? 0) >= 2 || (c.tiro ?? 0) + (c.aro ?? 0) === 0 },
  { key: 'ataca', text: 'Atacar el aro: hoy su defensa interior sufre', ok: (c) => (c.aro ?? 0) >= 2 },
  { key: 'tira', text: 'Si estás solo, tira sin pensarlo', ok: (c) => (c.tiro ?? 0) >= 1 },
  { key: 'cuida', text: 'Cuidar el balón: ni una pérdida tonta', ok: (c) => (c.perdida ?? 0) === 0 },
  { key: 'defiende', text: 'Ganar el partido desde la defensa', ok: (c, n) => (c.defbien ?? 0) >= Math.min(2, Math.max(1, Math.floor(n / 4))) },
];

/** Probabilidad de que salga bien. `pressure`: 0 normal, 1 jugada final. */
export function chance(act: Act, me: Attrs, his: Attrs, o: { energy: number; streak: number; form: number; pressure: number; height?: number }): number {
  const diff = avg(me, act.my) - avg(his, act.his);
  const shot = act.out === 'dos' || act.out === 'tres';
  return cl(sig(logit(act.base) + 0.042 * diff - (100 - o.energy) * 0.005 + Math.min(3, o.streak) * 0.05 + o.form * 0.012 + o.pressure * (0.012 * (me.clutch - 60) - 0.12) + (shot ? cl((o.height ?? 0) * 0.012, -0.2, 0.2) : 0)), Math.max(0.05, act.base - 0.3), Math.min(0.93, act.base + 0.24));
}
const VALUE: Record<Out, number> = { dos: 2, tres: 3, pase: 2.3, falta: 1.6, seguro: 1, robo: 2, tapon: 2, aguanta: 2, cargo: 2, rebote: 1 };

/** Lo que más y lo que menos domina un rival, para decidir contra él. */
export function scoutOf(a: Attrs, ovr: number, def: boolean): { good: string[]; bad: string[] } {
  const L: [AttrKey, string][] = def
    ? [['perd', 'defensa exterior'], ['intd', 'defensa interior'], ['agi', 'pies'], ['str', 'fuerza'], ['stl', 'manos'], ['ant', 'anticipación'], ['blk', 'tapón'], ['disc', 'disciplina'], ['hlpd', 'ayudas']]
    : [['sht3', 'triple'], ['drive', 'penetración'], ['pas', 'pase'], ['hdl', 'bote'], ['fin', 'finalización'], ['post', 'poste'], ['oreb', 'rebote de ataque']];
  const xs = L.map(([k, l]) => ({ l: `${l} ${a[k]}`, d: a[k] - ovr })).sort((x, y) => y.d - x.d);
  return { good: xs.slice(0, 2).map((x) => x.l), bad: xs.slice(-2).reverse().map((x) => x.l) };
}

/* ───────────── Preparar el partido ───────────── */

class Undo extends Error {}
/** Apellidos para los rivales de júniors e instituto (esas ligas no están en la base de datos: son inventados). */
const ES_NAMES = ['Aldama', 'Berrocal', 'Cañizares', 'Domingo', 'Echave', 'Ferrero', 'Gallego', 'Hinojosa', 'Ibarra', 'Jurado', 'Lozano', 'Montes', 'Navarro', 'Olmedo', 'Peiró', 'Quiles', 'Rebollo', 'Salgado'];
const US_NAMES = ['Baker', 'Carter', 'Dawson', 'Ellison', 'Fields', 'Grant', 'Hayes', 'Ingram', 'Jackson', 'Kelley', 'Lawson', 'Mitchell', 'Norris', 'Owens', 'Porter', 'Reeves', 'Sanders', 'Turner'];
export type StartResult = { state: 'partido' } | { state: 'para'; stop: string | null } | { state: 'jugado' };

/** Avanza hasta el día de tu próximo partido y lo deja listo para jugar. Si no vas a jugar minutos, lo simula. */
export function matchDay(db: Db): StartResult | null {
  const st0 = MJ.getMy(db)!;
  if (st0.match) return { state: 'partido' };
  let seen: MatchState | null = null;
  let played = false;
  let r: ReturnType<typeof MJ.careerDay> | null = null;
  const before = { junior: st0.junior.length ? st0.junior[st0.junior.length - 1]!.date : '', games: new Set(st0.games) };
  try {
    transaction(db, () => {
      r = MJ.careerDay(db);
      if (r.played) {
        played = true;
        seen = readMatch(db, before);
        if (seen) throw new Undo();
      }
    });
  } catch (e) {
    if (!(e instanceof Undo)) throw e;
  }
  if (seen) {
    transaction(db, () => { const st = MJ.getMy(db)!; st.match = seen!; MJ.saveMy(db, st); });
    return { state: 'partido' };
  }
  const d = r! as ReturnType<typeof MJ.careerDay>;
  if (played) return { state: 'jugado' };
  if (d.over) return { state: 'para', stop: 'fin' };
  return d.stop ? { state: 'para', stop: d.stop } : null;
}

/** Lee el partido que se acaba de simular (dentro de la transacción que se va a deshacer) y saca los momentos. */
function readMatch(db: Db, before: { junior: string; games: Set<number> }): MatchState | null {
  const st = MJ.getMy(db)!;
  const u = db.rows<{ seed: number; game_season: number; game_day: number }>('SELECT seed, game_season, game_day FROM universe')[0]!;
  const p = MJ.myRow(db, st.pid);
  const rng = new Rng(mixSeed(u.seed, u.game_season * 7717 + u.game_day * 13 + st.pid));
  const junior = st.place.kind === 'cantera' || st.place.kind === 'instituto';
  let line: Record<string, number>;
  let head: Pick<MatchState, 'game' | 'club' | 'home' | 'rival' | 'comp' | 'minutes'> & { own: number; opp: number };
  let man: Rival; let ace: Rival; let mates: { id: number; name: string }[] = [];
  let mine: Rival[] = []; let theirs: Rival[] = [];
  if (junior) {
    const j = st.junior[st.junior.length - 1];
    if (!j || j.date === before.junior || j.min < 6) return null;
    line = { pts: j.pts, ast: j.ast };
    // La línea de los júniors no trae tiros: se reparten los puntos en canastas razonables.
    const t3 = Math.min(Math.floor(j.pts / 3), Math.round((j.pts / 3) * 0.3));
    const ftm = (j.pts - 3 * t3) % 2 ? 1 : 0;
    const t2 = Math.max(0, Math.round((j.pts - 3 * t3 - ftm) / 2));
    Object.assign(line, { fgm3: t3, fga3: t3 * 2 + 1, fgm2: t2, fga2: Math.round(t2 * 1.9) + 1, tov: rng.int(1, 3), dfga: rng.int(5, 9), dfgm: rng.int(2, 4) });
    const total = 148 + rng.int(-14, 14);
    const mar = (j.win ? 1 : -1) * rng.int(1, 14);
    const own = Math.round((total + mar) / 2);
    head = { game: -1, club: 0, home: rng.chance(0.5), rival: j.rival, comp: st.place.kind === 'cantera' ? 'Júnior' : 'Instituto', minutes: j.min, own, opp: own - mar };
    const lvl = MJ.juniorLevel(st.place.kind, p.age);
    const mk = (name: string, d: number): Rival => ({ id: 0, name, pos: p.pos1, ovr: Math.round(lvl + d), h: p.height_cm + rng.int(-5, 5), attrs: Object.fromEntries(ATTRS.map((a) => [a.key, Math.round(cl(lvl + d + rng.int(-14, 14), 20, 90))])) as Attrs });
    const sur = st.place.kind === 'cantera' ? ES_NAMES : US_NAMES;
    man = mk(rng.pick(sur.slice(0, 9)), 0);
    ace = mk(rng.pick(sur.slice(9)), 6);
    mates = [{ id: 0, name: rng.pick(sur.slice(4, 14).filter((x) => x !== man.name && x !== ace.name)) }];
    // Los demás de los dos quintetos, inventados como el resto de esas ligas.
    const left = sur.filter((x) => x !== man.name && x !== ace.name && x !== mates[0]!.name);
    const others = ['PG', 'SG', 'SF', 'PF', 'C'].filter((x) => x !== p.pos1);
    const HM: Record<string, number> = { PG: 184, SG: 190, SF: 197, PF: 203, C: 207 };
    const kid = (name: string, pos: string): Rival => { const r = mk(name, rng.int(-4, 3)); const big = pos === 'PF' || pos === 'C'; return { ...r, pos, h: HM[pos]! + rng.int(-4, 4), attrs: { ...r.attrs, sht3: Math.round(cl(r.attrs.sht3 + (pos === 'C' ? -22 : big ? -8 : 5), 12, 90)), intim: Math.round(cl(r.attrs.intim + (big ? 10 : -12), 12, 92)), blk: Math.round(cl(r.attrs.blk + (big ? 10 : -12), 12, 92)) } }; };
    mine = others.map((pos, i) => kid(i === 0 ? mates[0]!.name : left[i]!, pos));
    theirs = others.map((pos, i) => kid(i === 1 ? ace.name : left[5 + i]!, pos));
  } else {
    const g = MJ.recentGames(db, st, 4).find((x) => !before.games.has(x.id));
    if (!g || !g.line || g.min < 4) return null;
    const gr = db.rows<{ home_id: number; away_id: number; home_pts: number; away_pts: number }>('SELECT home_id, away_id, home_pts, away_pts FROM game WHERE id = ?', [g.id])[0]!;
    const club = st.place.club!;
    line = g.line as unknown as Record<string, number>;
    head = { game: g.id, club, home: g.home, rival: g.rival, comp: g.comp, minutes: g.min, own: g.home ? gr.home_pts : gr.away_pts, opp: g.home ? gr.away_pts : gr.home_pts };
    const sq = (c: number) => db.rows<Record<string, number | string>>('SELECT p.id AS pid, p.name, p.pos1, p.height_cm, a.* FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ? WHERE p.club_id = ? AND p.retired = 0 AND p.injury_games = 0 ORDER BY a.ovr DESC LIMIT 9', [u.game_season, c])
      .map((r): Rival => ({ id: Number(r.pid), name: String(r.name), pos: String(r.pos1), ovr: Number(r.ovr), h: Number(r.height_cm), attrs: Object.fromEntries(ATTRS.map((a) => [a.key, Number(r[a.key])])) as Attrs }));
    const his = sq(g.home ? gr.away_id : gr.home_id);
    if (!his.length) return null;
    const PS = ['PG', 'SG', 'SF', 'PF', 'C'];
    const near = (r: Rival) => Math.abs(PS.indexOf(r.pos) - PS.indexOf(p.pos1));
    man = [...his.slice(0, 8)].sort((a, b) => near(a) - near(b) || b.ovr - a.ovr)[0]!;
    ace = [...his.slice(0, 3)].sort((a, b) => near(a) - near(b) || b.ovr - a.ovr)[0]!;
    const own = sq(club).filter((x) => x.id !== st.pid);
    mates = own.slice(0, 5);
    // En la pista, los cuatro mejores de los demás puestos (uno por puesto si se puede).
    const four = (xs: Rival[], skip: string) => { const out: Rival[] = []; for (const q of PS.filter((x) => x !== skip)) { const x = xs.find((r) => r.pos === q && !out.includes(r)); if (x) out.push(x); } for (const x of xs) if (out.length < 4 && !out.includes(x)) out.push(x); return out.slice(0, 4); };
    // Solo los que han jugado ese partido: lo que hagan contigo cambia sus números.
    const was = new Set(db.rows<{ id: number }>('SELECT player_id AS id FROM game_player_box WHERE game_id = ? AND sec > 0', [g.id]).map((r) => r.id));
    mine = four(own.filter((x) => was.has(x.id)), p.pos1);
    theirs = four(his.filter((x) => x.id !== man.id), man.pos);
  }
  const mate = mates[0] ?? { id: 0, name: 'un compañero' };
  const m: MatchState = {
    key: `${u.game_season}.${u.game_day}`, junior, ...head, base: { own: head.own, opp: head.opp }, own: 0, opp: 0, me: {}, star: {}, mates: {}, man, ace, mateIds: mates.map((x) => x.id).filter(Boolean), mateName: mate.name.split(' ').slice(-1)[0]!, mateId: mate.id,
    order: { key: '', text: '' }, i: 0, energy: Math.round(100 - p.fatigue * 55), streak: 0, moments: [], count: {}, learn: {}, trust: 0, mood: 0,
  };
  if (mine.length === 4 && theirs.length === 4) {
    const num = (id: number, i: number) => String((id ? db.rows<{ n: number | null }>('SELECT number AS n FROM player WHERE id = ?', [id])[0]?.n : null) ?? 4 + i);
    m.squad = { me: manOf({ id: st.pid, name: p.name, pos: p.pos1, h: p.height_cm, attrs: p.attrs }, num(st.pid, 0)), mates: mine.map((x, i) => manOf(x, num(x.id, i + 1))), foes: [man, ...theirs].map((x, i) => manOf(x, num(x.id, i + 6))) };
  }
  const od = rng.pick(ORDERS.filter((o) => o.key !== 'mueve' || p.pos1 !== 'C'));
  m.order = { key: od.key, text: od.text };
  build(m, line, p, rng);
  return m.moments.length ? m : null;
}

function build(m: MatchState, line: Record<string, number>, p: ReturnType<typeof MJ.myRow>, rng: Rng) {
  const n = Math.round(cl(m.minutes / 4.5, 1, 7));
  const tight = Math.abs(m.base.own - m.base.opp) <= 6 && m.minutes >= 18;
  // Jugadas suyas de verdad que se pueden volver a jugar.
  const pool: Moment['base'][] = [];
  const push = (k: number, b: Moment['base']) => { for (let i = 0; i < k; i++) pool.push(b); };
  push(line.fgm2 ?? 0, { me: { fga2: -1, fgm2: -1, pts: -2 }, own: -2, opp: 0 });
  push(Math.max(0, (line.fga2 ?? 0) - (line.fgm2 ?? 0)), { me: { fga2: -1 }, own: 0, opp: 0 });
  push(line.fgm3 ?? 0, { me: { fga3: -1, fgm3: -1, pts: -3 }, own: -3, opp: 0 });
  push(Math.max(0, (line.fga3 ?? 0) - (line.fgm3 ?? 0)), { me: { fga3: -1 }, own: 0, opp: 0 });
  push(line.tov ?? 0, { me: { tov: -1 }, own: 0, opp: 0 });
  for (let i = pool.length - 1; i > 0; i--) { const j = rng.int(0, i); [pool[i], pool[j]] = [pool[j]!, pool[i]!]; }
  const nd = Math.max(n >= 3 ? 1 : 0, Math.round(n * (p.pos1 === 'C' || p.pos1 === 'PF' ? 0.42 : 0.33)));
  const na = Math.min(n - nd, pool.length);
  const kinds: ('ataque' | 'defensa')[] = [...Array<'ataque'>(Math.max(0, na)).fill('ataque'), ...Array<'defensa'>(nd).fill('defensa')];
  for (let i = kinds.length - 1; i > 0; i--) { const j = rng.int(0, i); [kinds[i], kinds[j]] = [kinds[j]!, kinds[i]!]; }
  const total = kinds.length;
  if (tight && pool.length) { const k = kinds.lastIndexOf('ataque'); if (k >= 0) { kinds.splice(k, 1); kinds.push('ataque'); } }
  const used = new Set<string>();
  const noise = () => (rng.next() + rng.next() - 1);
  kinds.forEach((kind, i) => {
    const last = i === total - 1 && tight && kind === 'ataque';
    const t = last ? 0.992 : cl((i + 0.35 + rng.next() * 0.45) / total, 0.03, 0.97);
    const base = kind === 'ataque' ? pool.pop()! : rng.chance(0.47) ? { me: {}, own: 0, opp: -2 } : { me: {}, own: 0, opp: 0 };
    // Marcador en ese minuto: camino hacia el resultado con altibajos que se apagan al final.
    const wob = Math.sqrt(t * (1 - t)) * 9;
    const prev = m.moments[m.moments.length - 1];
    const own = last ? m.base.own + base.own : Math.max(prev ? prev.own + 3 : 0, Math.min(m.base.own - 4, Math.round(m.base.own * t + noise() * wob)));
    const opp = last ? m.base.opp : Math.max(prev ? prev.opp + 3 : 0, Math.min(m.base.opp - 4, Math.round(m.base.opp * t + noise() * wob)));
    const sits = last ? [FINAL] : (kind === 'ataque' ? ATT : DEF).filter((s) => !s.when || s.when(p.height_cm, p.pos1));
    const free = sits.filter((s) => !used.has(s.key));
    const list = free.length ? free : sits;
    let x = rng.next() * list.reduce((s, y) => s + y.w, 0);
    const sit = list.find((s) => (x -= s.w) <= 0) ?? list[0]!;
    used.add(sit.key);
    const foe = kind === 'defensa' ? m.ace : m.man;
    const sec = Math.round((1 - t) * 2400);
    const q = Math.min(4, Math.floor(t * 4) + 1);
    const left = last ? 9 + rng.int(0, 9) : Math.max(15, sec - (4 - q) * 600);
    const text = sit.text(m.mateName, foe.name.split(' ').slice(-1)[0]!);
    m.moments.push({ q, clock: `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`, kind: last ? 'final' : kind, title: sit.title, text: text.charAt(0).toUpperCase() + text.slice(1), against: foe.name, own, opp, opts: [], base });
    const mo = m.moments[m.moments.length - 1]!;
    if (m.squad && kind === 'ataque' && COURT_SITS.has(sit.key) && !(sit.key === 'pnr' && p.pos1 === 'C')) { court(m, mo, sit.key, rng, last, (p as unknown as { hand?: string }).hand === 'L' ? -1 : 1); return; }
    mo.opts = sit.acts.map((k) => ({ key: k, label: A[k]!.label, p: 0, pts: VALUE[A[k]!.out], energy: A[k]!.en, hint: A[k]!.hint }));
  });
}

/** v0.37: las jugadas que se deciden en la pista, según quién haya alrededor (mycourt.ts). */
const COURT_SITS = new Set(['pnr', 'iso', 'esquina', 'final']);
function court(m: MatchState, mo: Moment, sit: string, rng: Rng, last: boolean, hand: -1 | 1) {
  const q = m.squad!;
  mo.court = setupCourt(rng, sit === 'esquina' ? 'esquina' : 'arriba', sit === 'pnr', q.me, q.mates, q.foes[0]!, q.foes.slice(1), hand);
  const c = mo.court;
  const d = m.man.name.split(' ').slice(-1)[0]!;
  mo.text = sit === 'esquina' ? `Te llega solo en la esquina. ${c.def[c.helper]!.name} deja a ${c.att[c.helper]!.name} y sale a taparte.` : last ? `Quedan segundos y el balón es tuyo. ${d} no te suelta: mira quién hay a cada lado y decide.` : sit === 'pnr' ? `${c.scr !== null ? c.att[c.scr]!.name : 'Un compañero'} te bloquea a ${d}. Elige lado según quién pueda ayudar.` : `Aclarado para ti contra ${d}. Elige lado según quién pueda ayudar.`;
  mo.opts = firstOpts(c, () => 0, 60, last).map((o) => ({ ...o }));
}

/* ───────────── Jugar ───────────── */

function withChances(db: Db, m: MatchState, mo: Moment, pid: number, form: number): Opt[] {
  const p = MJ.myRow(db, pid);
  const foe = mo.kind === 'defensa' ? m.ace : m.man;
  if (mo.court) {
    const c = mo.court;
    const last = mo.kind === 'final';
    const go = (k: string, bonus: number) => { const x = chance(A[k]!, p.attrs, foe.attrs, { energy: m.energy, streak: m.streak, form, pressure: last ? 1 : 0, height: p.height_cm - foe.h }); return cl(sig(logit(x) + bonus), 0.04, 0.94); };
    const pass = 0.5 * (p.attrs.pas + p.attrs.vis);
    return (c.stage ? secondOpts(c, go, pass, last) : firstOpts(c, go, pass, last)).map((o: CourtOpt) => ({ ...o }));
  }
  return mo.opts.map((o) => ({ ...o, p: Math.round(100 * chance(A[o.key]!, p.attrs, foe.attrs, { energy: m.energy, streak: m.streak, form, pressure: mo.kind === 'final' ? 1 : 0, height: p.height_cm - foe.h })) }));
}
/** Lo que ve la pantalla. Con poca lectura de juego (IQ) no se ve el porcentaje exacto. */
export function matchView(db: Db) {
  const st = MJ.getMy(db);
  const m = st?.match;
  if (!st || !m) return null;
  const p = MJ.myRow(db, st.pid);
  const cur = m.moments[m.i] ?? null;
  const reads = p.attrs.iq >= 50;
  const foe = cur?.kind === 'defensa' ? m.ace : m.man;
  const sc = scoutOf(foe.attrs, foe.ovr, cur?.kind !== 'defensa');
  return {
    pid: st.pid, name: p.name, club: st.place.name, rival: m.rival, home: m.home, comp: m.comp, minutes: m.minutes, n: m.moments.length, i: m.i, energy: Math.round(m.energy), streak: m.streak, order: m.order.text, reads,
    score: cur ? { own: cur.own + m.own, opp: cur.opp + m.opp } : { own: m.base.own + m.own, opp: m.base.opp + m.opp },
    foe: { name: foe.name, pos: foe.pos, ovr: foe.ovr, height: foe.h, good: sc.good, bad: sc.bad },
    moment: cur ? { ...cur, opts: withChances(db, m, cur, st.pid, st.form) } : null,
    past: m.moments.slice(0, m.i).map((x) => ({ q: x.q, clock: x.clock, title: x.title, done: x.done! })),
    over: !cur,
  };
}
export type MatchView = NonNullable<ReturnType<typeof matchView>>;

const add = (t: BoxDelta, d: BoxDelta) => { for (const [k, v] of Object.entries(d)) (t as Record<string, number>)[k] = ((t as Record<string, number>)[k] ?? 0) + v!; };

export interface PlayResult { ok: boolean; text: string; own: number; opp: number; /** v0.37: has entrado y toca decidir otra vez. */ step?: boolean; /** Lo que ha pasado, en la pista. */ frames?: Frame[] }
export function play(db: Db, option: number): PlayResult {
  const st = MJ.getMy(db)!;
  const m = st.match;
  const mo = m?.moments[m.i];
  if (!m || !mo) throw new Error('No hay ninguna jugada pendiente.');
  const o = withChances(db, m, mo, st.pid, st.form)[option];
  if (!o) throw new Error('Opción no válida.');
  const seed = db.rows<{ s: number }>('SELECT seed AS s FROM universe')[0]!.s;
  const rng = new Rng(mixSeed(seed, m.i * 101 + option * 7 + (mo.court?.stage ?? 0) * 53 + Number(m.key.replace('.', '')) * 3 + st.pid));
  if (mo.court && o.act === 'entrar') {
    const text = enter(mo.court, rng, o.dir ?? mo.court.dir, o.p / 100);
    m.energy = cl(m.energy - o.energy, 0, 100);
    MJ.saveMy(db, st);
    return { ok: mo.court.beat, text, own: mo.own + m.own, opp: mo.opp + m.opp, step: true };
  }
  const act = A[o.act ?? o.key]!;
  const p = MJ.myRow(db, st.pid);
  const ok = rng.next() * 100 < o.p;
  // Se quita lo que había pasado en esa jugada y se pone lo que has hecho tú.
  let own = mo.base.own;
  let opp = mo.base.opp;
  add(m.me, mo.base.me);
  if (opp) add(m.star, { fga2: -1, fgm2: -1, pts: -2 });
  const mate = (d: BoxDelta) => { if (m.mateId) add((m.mates[m.mateId] ??= {}), d); };
  let text = '';
  let lost = false;
  const bump = (k: string) => { m.count[k] = (m.count[k] ?? 0) + 1; };
  bump(act.tag);
  const star = (pts: number, d: BoxDelta) => { opp += pts; add(m.star, d); };
  switch (act.out) {
    case 'dos': add(m.me, { fga2: 1, ...(ok ? { fgm2: 1, pts: 2 } : {}) }); if (ok) own += 2; text = ok ? 'Dentro. Dos puntos.' : 'No entra.'; break;
    case 'tres': add(m.me, { fga3: 1, ...(ok ? { fgm3: 1, pts: 3 } : {}) }); if (ok) own += 3; text = ok ? '¡Triple!' : 'Se sale del aro.'; break;
    case 'falta':
      if (ok) { const f = cl(0.5 + 0.0045 * p.attrs.ft, 0.4, 0.95); const made = Number(rng.next() < f) + Number(rng.next() < f); own += made; add(m.me, { fta: 2, ftm: made, pts: made, fd: 1 }); text = `Falta. ${made === 2 ? 'Metes los dos' : made === 1 ? 'Metes uno de dos' : 'Fallas los dos'}.`; }
      else { add(m.me, { fga2: 1 }); text = 'No pitan nada y el tiro no entra.'; }
      break;
    case 'pase':
      if (mo.court && o.to !== undefined) {
        const to = mo.court.att[o.to]!;
        const hit = (d: BoxDelta) => { if (to.id) add((m.mates[to.id] ??= {}), d); };
        const three = o.pts === 3;
        if (ok) { own += o.pts; add(m.me, { ast: 1 }); hit(three ? { fga3: 1, fgm3: 1, pts: 3 } : { fga2: 1, fgm2: 1, pts: 2 }); m.mood += mo.court.helps && o.to === mo.court.helper ? 1 : 0.6; text = `${to.name} la mete${three ? ' de tres' : ''}. Asistencia.`; }
        else if (rng.chance(mo.court.helps && o.to === mo.court.helper ? 0.12 : 0.3)) { add(m.me, { tov: 1 }); bump('perdida'); lost = true; text = `${mo.court.def[o.to]!.name} te lee el pase. Pérdida.`; }
        else { hit(three ? { fga3: 1 } : { fga2: 1 }); text = mo.court.helps && o.to === mo.court.helper ? `Buena decisión, pero ${to.name} falla.` : `${to.name} la tiene que tirar con alguien encima y falla.`; }
      } else if (ok) { const t3 = rng.chance(0.3); own += t3 ? 3 : 2; add(m.me, { ast: 1 }); mate(t3 ? { fga3: 1, fgm3: 1, pts: 3 } : { fga2: 1, fgm2: 1, pts: 2 }); m.mood += 0.8; text = `${m.mateName} la mete${t3 ? ' de tres' : ''}. Asistencia.`; }
      else if (rng.chance(0.35)) { add(m.me, { tov: 1 }); bump('perdida'); text = 'Te leen el pase. Pérdida.'; }
      else { mate({ fga2: 1 }); text = `Buen pase, pero ${m.mateName} falla.`; }
      break;
    case 'seguro':
      if (ok) { if (rng.chance(0.46)) { own += 2; mate({ fga2: 1, fgm2: 1, pts: 2 }); text = 'El equipo encuentra un buen tiro. Dos puntos.'; } else { mate({ fga2: 1 }); text = 'Buena posesión, pero el tiro no entra.'; } m.mood += 0.4; }
      else { add(m.me, { tov: 1 }); bump('perdida'); lost = true; text = 'Te la quitan por detrás.'; }
      break;
    case 'aguanta': text = ok ? 'Le obligas a un mal tiro. Rebote vuestro.' : 'Te gana y anota.'; if (ok) { add(m.me, { dfga: 1, drb: rng.chance(0.4) ? 1 : 0 }); add(m.star, { fga2: 1 }); } else { add(m.me, { dfga: 1, dfgm: 1 }); star(2, { fga2: 1, fgm2: 1, pts: 2 }); } break;
    case 'robo': if (ok) { add(m.me, { stl: 1 }); add(m.star, { tov: 1 }); if (rng.chance(0.45)) { own += 2; add(m.me, { fga2: 1, fgm2: 1, pts: 2 }); text = '¡Robo y bandeja!'; } else text = '¡Robo!'; } else { star(2, { fga2: 1, fgm2: 1, pts: 2 }); text = 'No llegas y se va solo.'; } break;
    case 'tapon': if (ok) { add(m.me, { blk: 1, dfga: 1 }); add(m.star, { fga2: 1, blka: 1 }); text = '¡Tapón!'; } else if (rng.chance(0.4)) { add(m.me, { pf: 1 }); const f = rng.int(1, 2); star(f, { fta: 2, ftm: f, pts: f }); text = `Falta. Mete ${f === 2 ? 'los dos' : 'uno'}.`; } else { add(m.me, { dfga: 1, dfgm: 1 }); star(2, { fga2: 1, fgm2: 1, pts: 2 }); text = 'Llegas tarde: canasta.'; } break;
    case 'cargo': if (ok) { add(m.star, { tov: 1, pf: 1 }); text = '¡Falta en ataque! Balón vuestro.'; } else { add(m.me, { pf: 1 }); star(2, { fga2: 1, fgm2: 1, pts: 2 }); text = 'El árbitro dice que te mueves. Canasta y falta.'; } break;
    case 'rebote': if (ok) { add(m.me, { drb: 1 }); text = 'Rebote y a correr.'; } else { star(2, { orb: 1, fga2: 1, fgm2: 1, pts: 2 }); text = 'Te lo quita por encima y anota.'; } break;
  }
  if (act.tag === 'def' && ok) bump('defbien');
  if ((act.tag === 'tiro' || act.tag === 'aro') && o.p < 30) m.mood -= ok ? 0.3 : 1.2;
  if (mo.kind === 'final' && ok) m.mood += 2;
  const at = { own: mo.own + m.own + own - mo.base.own, opp: mo.opp + m.opp + opp - (mo.kind === 'defensa' ? mo.base.opp : 0) };
  m.own += own; m.opp += opp;
  m.energy = cl(m.energy - (mo.court ? o.energy : act.en), 0, 100);
  m.streak = ok ? m.streak + 1 : 0;
  // Se aprende haciendo: más si sale bien.
  const w = Object.entries(act.my).filter(([k]) => k !== 'exp') as [AttrKey, number][];
  const sw = w.reduce((s, [, v]) => s + v, 0);
  for (const [k, v] of w) m.learn[k] = (m.learn[k] ?? 0) + ((ok ? 0.15 : 0.07) * v) / sw;
  mo.done = { label: mo.court ? o.label : act.label, ok, text, own, opp };
  const frames = mo.court ? endFrames(mo.court, o as CourtOpt, lost ? 'tov' : act.out === 'seguro' ? 'sigue' : ok ? 'made' : 'miss') : undefined;
  m.i++;
  // Si todo acaba en empate, hay una más: la que decide.
  if (m.i === m.moments.length && m.base.own + m.own === m.base.opp + m.opp) {
    if (mo.title !== 'Prórroga') {
      const t = FINAL.text(m.mateName, m.man.name.split(' ').slice(-1)[0]!);
      m.moments.push({ q: 5, clock: '0:08', kind: 'final', title: 'Prórroga', text: `Empate al final y empate en la prórroga. ${t}`, against: m.man.name, own: m.base.own, opp: m.base.opp, base: { me: {}, own: 0, opp: 0 }, opts: FINAL.acts.map((k) => ({ key: k, label: A[k]!.label, p: 0, pts: VALUE[A[k]!.out], energy: A[k]!.en, hint: A[k]!.hint })) });
      if (m.squad) court(m, m.moments[m.moments.length - 1]!, 'final', rng, true, mo.court?.hand ?? 1);
    } else m.opp += 1;
  }
  MJ.saveMy(db, st);
  return { ok, text, ...at, ...(frames ? { frames } : {}) };
}

/** Termina: guarda el partido de verdad (con lo que hiciste), y reparte lo aprendido y la confianza. */
export function finish(db: Db): { report: MatchReport; stop: string | null; over: boolean } {
  const st = MJ.getMy(db)!;
  const m = st.match;
  if (!m) throw new Error('No hay partido.');
  return transaction(db, () => {
    // Dejarlo a medias también vale: el resto queda como en la simulación. Nunca acaba en empate.
    if (m.base.own + m.own === m.base.opp + m.opp) { if (m.base.own > m.base.opp) m.own++; else m.opp++; }
    const net = m.own - m.opp;
    const patch: MyPatch = { game: m.game, club: m.club, me: st.pid, own: m.own, opp: m.opp, box: { [st.pid]: { ...m.me, pm: net } } };
    for (const [id, d] of Object.entries(m.mates)) patch.box[Number(id)] = d;
    if (m.ace.id) patch.box[m.ace.id] = m.star;
    setSetting(db, PATCH_KEY, JSON.stringify(patch));
    const r = MJ.careerDay(db);
    setSetting(db, PATCH_KEY, '');
    const s2 = MJ.getMy(db)!;
    const played = m.moments.filter((x) => x.done);
    const okOrder = played.length >= Math.min(2, m.moments.length) && (ORDERS.find((o) => o.key === m.order.key)?.ok(m.count, m.moments.length) ?? true);
    const dt = okOrder ? 2.5 : played.length ? -1.5 : 0;
    s2.trust = cl(s2.trust + dt, 0, 100);
    s2.mates = cl(s2.mates + cl(m.mood, -4, 4), 0, 100);
    const p = MJ.myRow(db, st.pid);
    const learn = learnAll(db, s2, m.learn, p);
    const g = m.junior ? null : MJ.recentGames(db, s2, 4).find((x) => x.id === m.game) ?? null;
    const j = m.junior ? s2.junior[s2.junior.length - 1] ?? null : null;
    const line = g?.line ? { pts: g.pts, reb: g.reb, ast: g.ast, min: g.min, grade: g.grade } : j ? { pts: j.pts, reb: j.reb, ast: j.ast, min: j.min, grade: j.grade } : null;
    const own = m.base.own + m.own; const opp = m.base.opp + m.opp;
    const report: MatchReport = { rival: m.rival, home: m.home, own, opp, win: own > opp, was: m.base, order: { text: m.order.text, ok: okOrder }, learn, line, moments: played.map((x) => ({ label: `${x.title}: ${x.done!.label.toLowerCase()}`, ok: x.done!.ok, text: x.done!.text })), trust: dt };
    s2.match = null;
    s2.report = report;
    s2.playedByHand = (s2.playedByHand ?? 0) + (played.length ? 1 : 0);
    const last = played[played.length - 1];
    if (last && m.moments[played.length - 1]!.kind === 'final' && last.done!.ok && report.win && own - opp <= 3) { MJ.note(db, s2, 'hito', `Decides el partido contra ${m.rival} en la última jugada (${own}-${opp}).`); s2.fame = cl(s2.fame + 2.5, 0, 100); }
    MJ.saveMy(db, s2);
    bumpRevision(db);
    return { report, stop: r.stop, over: r.over };
  });
}

function learnAll(db: Db, st: MJ.MyState, learn: MatchState['learn'], p: ReturnType<typeof MJ.myRow>): MatchReport['learn'] {
  const bank = (st.learn ??= {});
  const out: MatchReport['learn'] = [];
  const k0 = MJ.ageXp(p.age) * cl((p.potential - p.ovr) / 12, 0.35, 1.2);
  const attrs = { ...p.attrs };
  let changed = false;
  for (const [k, v] of Object.entries(learn) as [AttrKey, number][]) {
    const gain = Math.round(v * k0 * 100) / 100;
    if (gain <= 0) continue;
    bank[k] = Math.round(((bank[k] ?? 0) + gain) * 100) / 100;
    const cost = upgradeCost(attrs[k], false);
    let up = false;
    if (bank[k]! >= cost && attrs[k] < 99 && MJ.fits(p, { ...attrs, [k]: attrs[k] + 1 })) { bank[k] = Math.round((bank[k]! - cost) * 100) / 100; attrs[k]++; up = true; changed = true; }
    bank[k] = Math.min(bank[k]!, cost);
    out.push({ label: ATTRS.find((a) => a.key === k)!.label, add: gain, now: up ? attrs[k] : Math.round((100 * bank[k]!) / cost), cost, up });
  }
  if (changed) MJ.writeMine(db, st, attrs);
  return out.sort((a, b) => Number(b.up) - Number(a.up) || b.add - a.add).slice(0, 5);
}
