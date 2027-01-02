/**
 * v0.34 «Mi jugador»: carrera de un jugador creado por ti, desde los 16 o 17 años.
 *
 * El mundo es el mismo de la partida de mánager, pero sin club de usuario (`user_club_id` nulo): todos los clubes los
 * lleva la IA. El jugador es una fila más de `player`: juega con el motor de verdad en la ACB, la Primera FEB y Europa, y
 * con la simulación rápida en la NBA, la NCAA, la G League y el resto de ligas. Lo que decide el usuario (contratos,
 * entrenamiento, mejoras, dinero, agente, decisiones) se guarda en `settings` con la clave «mj».
 *
 * La IA no puede moverlo: durante la temporada `holdPlayer` lo devuelve a su sitio si algo lo cambia, y en verano está
 * oculto (`retired = 9`) mientras el mundo hace su mercado; después se coloca donde haya firmado.
 */
import { ATTR_KEYS, type AttrKey, type Attrs, POSITIONS, type Pos, capToPotential, developAttrs, overall, ovrWeights } from './attributes';
import { BLOCK_ATTRS, type BuildKey, type BuildSpec, type TalentKey, TALENTS, buildAttrs, upgradeCost } from './mybuild';
import type { BlockKey } from './profile';
import { AGENTS, type AgentKey, GOODS } from './mydata';
import { type Ctx, EVENTS, type Fx, eventDef } from './myevents';
import { BOX_FIELDS } from './engine';
import { type Db, bumpRevision, getSetting, setSetting, transaction } from './schema';
import { advanceDay, chooseClub, freeNumber, getUniverse, startNewSeason } from './season';
import { askSalary } from './market';
import { GLEAGUE, NBA, NCAA, gleagueAffiliates } from './leagues';
import { dateOfDay } from './calendar';
import { windowState } from './transfers';
import { cupoAllowsIn } from './world';
import { fromBase, gameGrade, type GradeLine, toBase } from './grade';
import { Rng, mixSeed } from './rng';
import { cupoOf } from './names';
import type { MatchReport, MatchState } from './mymatch';
import { myPatch } from './mypatch';
import { bigGame, legacyLevel, legacyOf, metaView, nemesisView, pickNemesis } from './mylegacy';

export type PlaceKind = 'cantera' | 'instituto' | 'ncaa' | 'club';
export interface Place { kind: PlaceKind; club: number | null; name: string; salary: number; until: number; role: string; back?: { club: number; name: string; salary: number; until: number } | null }
export { type AgentKey, AGENTS, type Good, GOODS } from './mydata';
export interface Offer {
  id: string; kind: PlaceKind; club: number | null; name: string; comp: number | null; compName: string; level: number; rank: number; minutes: number; role: string;
  salary: number; years: number; tag: string; why: string; now?: boolean; loan?: boolean; fee?: number; haggled?: boolean;
}
export interface JuniorGame { date: string; rival: string; win: boolean; min: number; pts: number; reb: number; ast: number; stl: number; blk: number; grade: number }
export interface JuniorSeason { season: number; league: string; team: string; gp: number; w: number; min: number; pts: number; reb: number; ast: number; stl: number; blk: number; grade: number }
export interface Goal { key: string; label: string; target: number; unit: string; xp: number; money: number; done: boolean }
export interface LogRow { s: number; d: string; t: string; k: 'partido' | 'contrato' | 'mejora' | 'vida' | 'premio' | 'lesion' | 'hito' }
export interface MyState {
  v: 1; pid: number; since: number; age0: number; build: BuildKey; talent: TalentKey; start: PlaceKind;
  place: Place; next: Place | null; agent: AgentKey;
  trust: number; mates: number; fame: number; money: number; earned: number; goods: string[];
  sponsor: { name: string; perYear: number; until: number } | null; sponsorOffer: { name: string; perYear: number; years: number } | null;
  xp: number; xpSeason: number; focus: BlockKey | 'todo'; load: 'suave' | 'normal' | 'duro';
  week: number; day: number; games: number[]; dnp: number;
  log: LogRow[]; junior: JuniorGame[]; juniors: JuniorSeason[];
  event: { key: string } | null; result: { title: string; text: string } | null; cool: Record<string, number>; lastEvent: number;
  offers: Offer[]; offersKey: string; asked: number;
  draft: { declare: boolean; firstOnly: boolean; work: number } | null; pick: { season: number; pick: number; club: string } | null;
  goals: Goal[]; goalsSeason: number; streak: number; form: number;
  story: { title: string; lines: string[] } | null; seen: string[]; summerDone: number;
  ended: { season: number; age: number } | null;
  /** v0.35: partido a medio jugar, parte del último, lo aprendido en la pista, su rival de generación y su meta. */
  auto?: boolean; match?: MatchState | null; report?: MatchReport | null; learn?: Partial<Record<AttrKey, number>>; playedByHand?: number;
  nemesis?: { pid: number; w: number; l: number; seasons: { s: number; me: number; him: number }[] } | null;
  meta?: { key: string; since: number } | null; metas?: { key: string; season: number }[];
  /** Cuándo llegó a su equipo: los partidos de antes no son suyos. */
  joined?: { season: number; day: number };
}

const KEY = 'mj';
const FAST_COMPS = new Set([7, 8, 9, 10, 11, NBA, NCAA, GLEAGUE]);
const round = (x: number, k: number) => Math.round(x / k) * k;
const cl = (x: number, a = 0, b = 100) => Math.max(a, Math.min(b, x));
const eurT = (n: number) => (Math.abs(n) >= 1e6 ? `${(n / 1e6).toLocaleString('es-ES', { maximumFractionDigits: 2 })} M€` : `${Math.round(n).toLocaleString('es-ES')} €`);
export const HIGH_SCHOOLS = ['Montverde Academy (Florida)', 'IMG Academy (Florida)', 'Oak Hill Academy (Virginia)', 'Sunrise Christian (Kansas)', 'Prolific Prep (California)', 'La Lumiere (Indiana)'];

/** Id de tu jugador (o null en una partida de mánager). Barato: se consulta en cada partido. */
export function myPid(db: Db): number | null {
  const v = getSetting(db, 'mj.pid');
  return v ? Number(v) : null;
}
export function getMy(db: Db): MyState | null {
  const v = getSetting(db, KEY);
  return v ? (JSON.parse(v) as MyState) : null;
}
export function saveMy(db: Db, st: MyState): void {
  st.log = st.log.slice(-90);
  st.junior = st.junior.slice(-12);
  st.games = st.games.slice(-40);
  setSetting(db, KEY, JSON.stringify(st));
  setSetting(db, 'mj.pid', String(st.pid));
  // Lo que usa el motor: confianza del entrenador (−10…+10, hasta 3 puntos al repartir minutos) y riesgo de lesión.
  setSetting(db, 'mj.boost', JSON.stringify({ id: st.pid, imp: Math.round((st.trust - 50) / 5), inj: st.goods.includes('fisio') ? 0.65 : 1 }));
}
export const careerMode = (db: Db): 'crear' | 'activa' | 'fin' | null => {
  const st = getMy(db);
  return st ? (st.ended ? 'fin' : 'activa') : getSetting(db, 'mj.setup') === '1' ? 'crear' : null;
};
const uni = (db: Db) => getUniverse(db)!;
export const today = (db: Db): string => { const u = uni(db); return dateOfDay(u.game_season, u.game_day) ?? `${u.game_season}-09-25`; };
const weekOf = (iso: string) => Math.floor(Date.parse(iso) / (7 * 86_400_000) + 3 / 7);
const say = (db: Db, st: MyState, k: LogRow['k'], t: string) => st.log.push({ s: uni(db).game_season, d: today(db), t, k });

interface PRow { id: number; name: string; nationality: string; birth_year: number; height_cm: number; wingspan_cm: number; pos1: Pos; pos2: Pos | null; potential: number; potential_est: number; morale: number; fatigue: number; injury_games: number; injury: string | null; club_id: number | null; youth: number; retired: number; ovr: number; attrs: Attrs; age: number; longevity: number }
export function myRow(db: Db, pid: number, season = uni(db).game_season): PRow {
  const r = db.rows<Record<string, number | string | null>>('SELECT p.*, a.*, p.id AS id FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ? WHERE p.id = ?', [season, pid])[0]!;
  return { ...(r as unknown as PRow), attrs: Object.fromEntries(ATTR_KEYS.map((k) => [k, Number(r[k])])) as Attrs, age: season - Number(r.birth_year), longevity: Math.max(0, Number(r.longevity ?? 0)) };
}
function writeAttrs(db: Db, pid: number, season: number, a: Attrs, pos: Pos, h: number): number {
  const o = overall(a, pos, h);
  db.exec(`INSERT OR REPLACE INTO player_attributes (player_id, season, ovr, ${ATTR_KEYS.join(', ')}) VALUES (?,?,?,${ATTR_KEYS.map(() => '?').join(',')})`, [pid, season, o, ...ATTR_KEYS.map((k) => a[k])]);
  return o;
}
const clubRow = (db: Db, id: number) => db.rows<{ id: number; name: string; comp: number | null; rep: number; budget: number; academy: number; facilities: number; country: string; colors: string | null }>('SELECT id, name, competition_id AS comp, reputation AS rep, budget, academy, facilities, country, colors FROM club WHERE id = ?', [id])[0];
const compName = (db: Db, id: number | null) => (id === null ? 'Europa' : db.rows<{ n: string }>('SELECT name AS n FROM competition WHERE id = ?', [id])[0]?.n ?? 'Liga');

/* ───────────── Colocarlo en su sitio ───────────── */

export function placePlayer(db: Db, st: MyState, p: Place, kind: string | null = null): void {
  const pid = st.pid;
  const season = uni(db).game_season;
  const before = db.rows<{ c: number | null }>('SELECT club_id AS c FROM player WHERE id = ?', [pid])[0]?.c ?? null;
  db.exec('DELETE FROM contract WHERE player_id = ?', [pid]);
  db.exec('DELETE FROM lineup WHERE player_id = ?', [pid]);
  if (p.kind === 'cantera') db.exec('UPDATE player SET retired = 0, club_id = NULL, number = NULL, youth = ?, youth_since = COALESCE(NULLIF(youth_since, 0), ?) WHERE id = ?', [p.club, season, pid]);
  else if (p.kind === 'instituto') {
    const by = db.rows<{ b: number }>('SELECT birth_year AS b FROM player WHERE id = ?', [pid])[0]!.b;
    db.exec('UPDATE player SET retired = 2, club_id = NULL, number = NULL, youth = 0, ext_ids = ? WHERE id = ?', [JSON.stringify({ promocion: by + 18 }), pid]);
  } else {
    const nums = new Set(db.rows<{ number: number }>('SELECT number FROM player WHERE club_id = ? AND number IS NOT NULL AND id <> ?', [p.club, pid]).map((x) => x.number));
    const num = db.rows<{ number: number | null }>('SELECT number FROM player WHERE id = ?', [pid])[0]?.number ?? null;
    db.exec('UPDATE player SET retired = 0, youth = 0, club_id = ?, number = ? WHERE id = ?', [p.club, before === p.club && num !== null ? num : freeNumber(new Rng(pid + season), nums), pid]);
    if (p.kind === 'club') db.exec('INSERT OR REPLACE INTO contract (player_id, club_id, salary, until) VALUES (?,?,?,?)', [pid, p.club, p.salary, p.until]);
    if (kind && before !== p.club) db.exec('INSERT INTO transfer (season, day, player_id, from_club, to_club, fee, salary, until, kind) VALUES (?,?,?,?,?,0,?,?,?)', [season, uni(db).game_day, pid, before, p.club, p.salary || null, p.until || null, kind]);
  }
  st.place = p;
}

/** Si algo (la IA, un arreglo de datos) lo ha movido, vuelve a su sitio. Los viajes NBA ↔ G League sí valen. */
export function holdPlayer(db: Db, st: MyState): string | null {
  const r = db.rows<{ club_id: number | null; youth: number; retired: number }>('SELECT club_id, youth, retired FROM player WHERE id = ?', [st.pid])[0]!;
  const p = st.place;
  const ok = p.kind === 'cantera' ? r.club_id === null && r.youth === p.club && r.retired === 0 : p.kind === 'instituto' ? r.retired === 2 : r.club_id === p.club && r.retired === 0;
  if (ok) return null;
  if (p.kind === 'club' && r.club_id !== null) {
    const from = clubRow(db, p.club!);
    const to = clubRow(db, r.club_id);
    if (from && to && ((from.comp === NBA && to.comp === GLEAGUE) || (from.comp === GLEAGUE && to.comp === NBA))) {
      const k = db.rows<{ salary: number; until: number }>('SELECT salary, until FROM contract WHERE player_id = ?', [st.pid])[0];
      st.place = { ...p, club: to.id, name: to.name, salary: k?.salary ?? p.salary, until: k?.until ?? p.until, back: to.comp === GLEAGUE ? { club: from.id, name: from.name, salary: p.salary, until: p.until } : null };
      return to.comp === NBA ? `Te llaman de la NBA: subes con ${to.name}.` : `${from.name} te manda a jugar a la G League con ${to.name}.`;
    }
  }
  placePlayer(db, st, p);
  return null;
}

/* ───────────── Creación ───────────── */

export interface CreateSpec extends Omit<BuildSpec, 'target'> { name: string; nationality: string; age: 16 | 17; hand: 'R' | 'L'; pos2: Pos | null; talent: TalentKey }
const placeFromOffer = (o: Offer, season: number): Place => ({ kind: o.kind, club: o.club, name: o.name, salary: o.salary, until: o.kind === 'club' ? season + o.years - 1 : season, role: o.role });

export function createMyPlayer(db: Db, c: CreateSpec): MyState {
  const u = uni(db);
  const name = c.name.trim();
  if (name.length < 3) throw new Error('Ponle un nombre de al menos 3 letras.');
  if (c.age !== 16 && c.age !== 17) throw new Error('Empieza con 16 o 17 años.');
  if (!POSITIONS.includes(c.pos)) throw new Error('Puesto no válido.');
  const t = TALENTS[c.talent];
  const rng = new Rng(mixSeed(u.seed, name.length * 131 + c.height));
  return transaction(db, () => {
    const attrs = buildAttrs({ ...c, target: t.ovr[c.age - 16]! });
    const ovr = overall(attrs, c.pos, c.height);
    const pot = Math.min(97, t.pot + rng.int(-3, 3));
    const est = Math.min(98, pot + rng.int(-3, 3));
    db.exec(
      `INSERT INTO player (name, nationality, birth_year, height_cm, weight_kg, wingspan_cm, hand, pos1, pos2, club_id, number, potential, potential_est, origin, morale) VALUES (?,?,?,?,?,?,?,?,?,NULL,NULL,?,?, 'generado', 75)`,
      [name, c.nationality, u.game_season - c.age, c.height, Math.round(c.height - 104 + (c.pos === 'C' || c.pos === 'PF' ? 10 : 0) + attrs.str * 0.06), c.wingspan, c.hand, c.pos, c.pos2 === c.pos ? null : c.pos2, pot, est],
    );
    const pid = Number(db.rows<{ id: number }>('SELECT last_insert_rowid() AS id')[0]!.id);
    void ovr;
    writeAttrs(db, pid, u.game_season, attrs, c.pos, c.height);
    const st: MyState = {
      v: 1, pid, since: u.game_season, age0: c.age, build: c.build, talent: c.talent, start: 'cantera',
      place: { kind: 'instituto', club: null, name: '', salary: 0, until: u.game_season, role: '' }, next: null, agent: 'familia',
      trust: 50, mates: 55, fame: c.talent === 'genio' ? 14 : c.talent === 'gran' ? 7 : 2, money: 1500, earned: 0, goods: [], sponsor: null, sponsorOffer: null,
      xp: 6, xpSeason: 0, focus: 'todo', load: 'normal', week: weekOf(today(db)), day: u.game_day, games: [], dnp: 0,
      log: [], junior: [], juniors: [], event: null, result: null, cool: {}, lastEvent: weekOf(today(db)), offers: [], offersKey: '', asked: 0, draft: null, pick: null, goals: [], goalsSeason: 0, streak: 0, form: 0,
      story: null, seen: [], summerDone: 0, ended: null,
    };
    // Mientras elige, no existe para el mundo.
    db.exec('UPDATE player SET retired = 9 WHERE id = ?', [pid]);
    st.offers = startOffers(db, st);
    st.offersKey = 'inicio';
    setSetting(db, 'mj.setup', '');
    if (uni(db).phase === 'eleccion') db.exec("UPDATE universe SET phase = 'regular', user_club_id = NULL");
    else db.exec('UPDATE universe SET user_club_id = NULL');
    saveMy(db, st);
    bumpRevision(db);
    return st;
  });
}

interface TeamLv { id: number; name: string; comp: number | null; rep: number; budget: number; academy: number; country: string; top8: number; ovrs: { o: number; pos: Pos }[] }
/** Todos los clubes con su plantilla (sin contar a tu jugador), de una sola consulta. */
function allTeams(db: Db, pid: number, season: number): TeamLv[] {
  const m = new Map<number, TeamLv>();
  for (const c of db.rows<{ id: number; name: string; comp: number | null; rep: number; budget: number; academy: number; country: string }>('SELECT id, name, competition_id AS comp, reputation AS rep, budget, academy, country FROM club')) m.set(c.id, { ...c, top8: 0, ovrs: [] });
  for (const r of db.rows<{ c: number; o: number; pos: Pos }>('SELECT p.club_id AS c, a.ovr AS o, p.pos1 AS pos FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ? WHERE p.retired = 0 AND p.club_id IS NOT NULL AND p.id <> ? ORDER BY a.ovr DESC', [season, pid])) m.get(r.c)?.ovrs.push(r);
  const out = [...m.values()].filter((t) => t.ovrs.length >= 5);
  for (const t of out) t.top8 = Math.round((t.ovrs.slice(0, 8).reduce((s, x) => s + x.o, 0) / Math.min(8, t.ovrs.length)) * 10) / 10;
  return out;
}
/**
 * Minutos por partido según el puesto que ocupa por media en la plantilla (medido en una temporada entera). Con el motor
 * (ACB, Primera FEB y Europa) el banquillo juega más y cuenta mucho tener dos mejores en tu puesto; en la simulación
 * rápida juegan los nueve primeros, y en la NBA los partidos son de 48 minutos.
 */
const MIN_ENGINE = [27, 25, 23, 21, 20, 18, 16, 15, 14, 11, 7, 4, 0];
const MIN_FAST = [32, 30, 29, 27, 25, 20, 16, 12, 9, 1, 0, 0, 0];
export function roleIn(t: Pick<TeamLv, 'ovrs' | 'comp'>, ovr: number, pos: Pos): { rank: number; minutes: number; role: string } {
  const rank = t.ovrs.filter((x) => x.o > ovr).length + 1;
  const same = t.ovrs.filter((x) => x.pos === pos && x.o > ovr).length;
  const fast = t.comp !== null && FAST_COMPS.has(t.comp);
  const minutes = fast ? Math.round((MIN_FAST[rank - 1] ?? 0) * (t.comp === NBA || t.comp === GLEAGUE ? 1.18 : 1)) : Math.max(0, (MIN_ENGINE[rank - 1] ?? 0) - (same >= 2 ? 6 : same === 1 ? 1 : 0));
  const r = rank + (!fast && same >= 2 ? 2 : 0);
  return { rank, minutes, role: r <= 2 ? 'Estrella' : r <= 5 ? 'Titular' : r <= 8 ? 'Rotación' : r <= (fast ? 9 : 10) ? 'Suplente' : 'Casi sin jugar' };
}

function mkOffer(db: Db, t: TeamLv, kind: PlaceKind, p: PRow, extra: Partial<Offer>): Offer {
  const r = kind === 'cantera' ? { rank: 1, minutes: 28, role: 'Titular en júniors' } : roleIn(t, p.ovr, p.pos1);
  return { id: `${kind}-${t.id}`, kind, club: t.id, name: t.name, comp: kind === 'cantera' ? null : t.comp, compName: kind === 'cantera' ? `Cantera · ${compName(db, t.comp)}` : compName(db, t.comp), level: t.top8, rank: r.rank, minutes: r.minutes, role: r.role, salary: 0, years: 1, tag: '', why: '', ...extra };
}
const hsOffer = (name: string): Offer => ({ id: `hs-${name}`, kind: 'instituto', club: null, name, comp: null, compName: 'Instituto (EE. UU.)', level: 0, rank: 1, minutes: 28, role: 'Titular', salary: 0, years: 1, tag: 'Instituto', why: 'El camino a la NCAA y al draft: te ven todos los ojeadores.' });

/** Quién se interesa por él al empezar: según su talento, su edad y su cupo. */
export function startOffers(db: Db, st: MyState): Offer[] {
  const u = uni(db);
  const p = myRow(db, st.pid);
  const rng = new Rng(mixSeed(u.seed, st.pid * 17));
  const teams = allTeams(db, st.pid, u.game_season);
  const lvl = { trabajador: 0, promesa: 1, gran: 2, genio: 3 }[st.talent];
  const out: Offer[] = [];
  const es = teams.filter((t) => t.country === 'ES' && (t.comp === 1 || t.comp === 2));
  // Canteras: las mejores van a por los mejores.
  const cant = es.filter((t) => t.comp === 1 || lvl === 0).map((t) => ({ t, s: (lvl >= 2 ? 1 : lvl === 1 ? 0.4 : -0.4) * (t.academy * 6 + t.rep * 0.4) + rng.next() * 26 })).sort((a, b) => b.s - a.s).slice(0, lvl === 0 ? 2 : 3);
  for (const { t } of cant) out.push(mkOffer(db, t, 'cantera', p, { tag: 'Cantera', why: `Cantera de nivel ${t.academy} de 5: ${t.academy >= 4 ? 'de las que sacan jugadores' : t.academy >= 3 ? 'seria y con sitio para crecer' : 'modesta, pero serías el centro del equipo'}.` }));
  // Primera FEB: jugar contra hombres.
  const feb = es.filter((t) => t.comp === 2).map((t) => ({ t, r: roleIn(t, p.ovr + 2, p.pos1), s: rng.next() })).sort((a, b) => b.r.minutes + 8 * b.s - (a.r.minutes + 8 * a.s)).slice(0, lvl >= 2 ? 2 : lvl === 1 && p.age === 17 ? 1 : 0);
  for (const { t } of feb) out.push(mkOffer(db, t, 'club', p, { salary: 75_000, years: 3, tag: 'Profesional', why: 'Contrato de verdad con 16-17 años: menos minutos, rivales mucho más hechos.' }));
  if (lvl === 3 || (lvl === 2 && p.age === 17)) {
    const acb = es.filter((t) => t.comp === 1).map((t) => ({ t, s: t.academy * 5 + t.rep * 0.3 + rng.next() * 20 })).sort((a, b) => b.s - a.s)[0];
    if (acb) out.push(mkOffer(db, acb.t, 'club', p, { salary: lvl === 3 ? 180_000 : 100_000, years: 4, tag: 'Primer equipo', why: 'Ficha del primer equipo desde ya. Al principio, muy pocos minutos.' }));
  }
  for (const n of rng.shuffle([...HIGH_SCHOOLS]).slice(0, lvl >= 2 ? 2 : lvl === 1 ? 1 : 0)) out.push(hsOffer(n));
  if (p.age === 17 && lvl >= 1) {
    const nc = teams.filter((t) => t.comp === NCAA).map((t) => ({ t, r: roleIn(t, p.ovr, p.pos1), s: (lvl - 1.5) * t.rep * 0.4 + rng.next() * 18 })).sort((a, b) => b.s - a.s).slice(0, lvl >= 2 ? 2 : 1);
    for (const { t } of nc) out.push(mkOffer(db, t, 'ncaa', p, { tag: 'Beca NCAA', why: 'Beca un año antes de tiempo (reclasificándote).' }));
  }
  return out;
}
/** Todas las opciones para quien prefiere elegir a dedo dónde empezar. */
export function startChoices(db: Db, kind: 'cantera' | 'ncaa' | 'acb' | 'feb' | 'instituto'): Offer[] {
  const st = getMy(db)!;
  if (kind === 'instituto') return HIGH_SCHOOLS.map(hsOffer);
  const p = myRow(db, st.pid);
  const teams = allTeams(db, st.pid, uni(db).game_season);
  const comp = kind === 'ncaa' ? NCAA : kind === 'feb' ? 2 : 1;
  const pk: PlaceKind = kind === 'cantera' ? 'cantera' : kind === 'ncaa' ? 'ncaa' : 'club';
  return teams.filter((t) => t.comp === comp || (kind === 'cantera' && t.comp === 2)).sort((a, b) => (kind === 'cantera' ? b.academy - a.academy : 0) || b.top8 - a.top8)
    .map((t) => mkOffer(db, t, pk, p, kind === 'cantera' ? { tag: 'Cantera', why: `Cantera de nivel ${t.academy} de 5.` } : pk === 'ncaa' ? { tag: 'NCAA' } : { salary: 75_000, years: 3, tag: kind === 'acb' ? 'Primer equipo' : 'Profesional' }));
}
export function startAt(db: Db, offer: Offer): MyState {
  const st = getMy(db);
  if (!st || st.offersKey !== 'inicio') throw new Error('La carrera ya ha empezado.');
  return transaction(db, () => {
    const u = uni(db);
    const place = placeFromOffer(offer, u.game_season);
    placePlayer(db, st, place, null);
    st.joined = { season: u.game_season, day: u.game_day };
    st.start = offer.kind;
    st.offers = [];
    st.offersKey = '';
    st.trust = 50;
    say(db, st, 'contrato', offer.kind === 'cantera' ? `Entras en la cantera de ${offer.name}.` : offer.kind === 'instituto' ? `Haces las maletas: ${offer.name}.` : offer.kind === 'ncaa' ? `Empiezas en la NCAA con ${offer.name}.` : `Firmas tu primer contrato profesional con ${offer.name}.`);
    setGoals(db, st);
    pickNemesis(db, st, u.game_season);
    saveMy(db, st);
    bumpRevision(db);
    return st;
  });
}

/* ───────────── Júniors e instituto (no hay liga simulada: partido a partido, con sus atributos) ───────────── */

const JR_RIVALS = ['Joventut', 'Real Madrid', 'Barça', 'Valencia Basket', 'Unicaja', 'Baskonia', 'Gran Canaria', 'Estudiantes', 'Zaragoza', 'Manresa', 'Fuenlabrada', 'Obradoiro', 'Canoe', 'Cornellà'];
/** Nivel de los rivales: júniors y EBA para la cantera; circuito de institutos en Estados Unidos. */
export const juniorLevel = (kind: PlaceKind, age: number) => (kind === 'cantera' ? 46 : 48) + Math.max(0, age - 16) * 4;
export function juniorLine(rng: Rng, p: { attrs: Attrs; ovr: number; pos1: Pos; height_cm: number; fatigue: number; morale: number }, level: number, trust: number): Omit<JuniorGame, 'date' | 'rival'> {
  const g = () => rng.next() + rng.next() + rng.next() - 1.5;
  const a = p.attrs;
  const d = cl(p.ovr - level + (p.morale - 65) / 12 - p.fatigue * 5, -14, 22);
  const min = Math.round(cl(24 + d * 0.35 + (trust - 50) * 0.08 + g() * 5, 8, 37));
  const k = min / 28;
  const off = (a.cre + a.fin + a.sht3 + a.sht2 + a.drive) / 5 - p.ovr;
  const pts = Math.max(0, Math.round(k * (12.5 + d * 0.62 + off * 0.35 + g() * 8)));
  const reb = Math.max(0, Math.round(k * (1.2 + Math.max(0, (p.height_cm - 178) * 0.13) + (a.dreb + a.oreb - 2 * p.ovr) * 0.05 + d * 0.09 + g() * 3)));
  const ast = Math.max(0, Math.round(k * (2.6 + (a.pas + a.vis - 2 * p.ovr) * 0.08 + d * 0.06 + g() * 2.4)));
  const stl = Math.max(0, Math.round(k * (1.2 + (a.stl - p.ovr) * 0.03 + g() * 1.3)));
  const blk = Math.max(0, Math.round(k * (Math.max(0, (p.height_cm - 190) * 0.05) + (a.blk - p.ovr) * 0.02 + g() * 1)));
  const val = pts * 0.8 + reb + 1.2 * ast + 1.5 * stl + 1.3 * blk;
  const base = cl(6 + (val - k * 19) / 6.5 + g() * 0.5, 2, 10);
  const grade = Math.round(cl(fromBase(base), 2, 10) * 10) / 10;
  return { win: rng.chance(cl(0.5 + d * 0.012 + (base - 6) * 0.09, 0.08, 0.95)), min, pts, reb, ast, stl, blk, grade };
}

function patchJunior(l: Omit<JuniorGame, 'date' | 'rival'>, d: Partial<Record<string, number>>, win: boolean): void {
  const g0 = l.pts * 0.8 + l.reb + 1.2 * l.ast + 1.5 * l.stl + 1.3 * l.blk;
  l.pts = Math.max(0, l.pts + (d.pts ?? 0)); l.reb = Math.max(0, l.reb + (d.orb ?? 0) + (d.drb ?? 0)); l.ast = Math.max(0, l.ast + (d.ast ?? 0));
  l.stl = Math.max(0, l.stl + (d.stl ?? 0)); l.blk = Math.max(0, l.blk + (d.blk ?? 0)); l.win = win;
  const g1 = l.pts * 0.8 + l.reb + 1.2 * l.ast + 1.5 * l.stl + 1.3 * l.blk - 1.2 * (d.tov ?? 0);
  l.grade = Math.round(cl(fromBase(toBase(l.grade) + (g1 - g0) / 6.5), 2, 10) * 10) / 10;
}
/** Apunta algo en el diario (para mymatch.ts). */
export const note = (db: Db, st: MyState, k: LogRow['k'], t: string): void => { say(db, st, k, t); };
/** ¿Cabe este reparto de atributos por debajo de su techo? */
export const fits = (p: PRow, a: Attrs): boolean => overall(a, p.pos1, p.height_cm) <= Math.max(p.potential, p.ovr);
/** Guarda sus atributos nuevos. */
export function writeMine(db: Db, st: MyState, a: Attrs): number { const p = myRow(db, st.pid); return writeAttrs(db, st.pid, uni(db).game_season, a, p.pos1, p.height_cm); }

/* ───────────── Semana a semana ───────────── */

const LOAD = { suave: { xp: 0.7, fat: -0.05 }, normal: { xp: 1, fat: 0 }, duro: { xp: 1.35, fat: 0.055 } } as const;
export const ageXp = (age: number) => (age <= 18 ? 1.3 : age <= 20 ? 1.2 : age <= 22 ? 1.05 : age <= 25 ? 0.9 : age <= 28 ? 0.65 : age <= 31 ? 0.45 : 0.3);
export function weeklyXp(st: MyState, p: { age: number; ovr: number; potential: number }, mpg: number, injured: boolean): number {
  const gear = 1 + (st.goods.includes('gimnasio') ? 0.08 : 0) + (st.goods.includes('pista') ? 0.1 : 0) + (st.goods.includes('entrenador') ? 0.12 : 0) + AGENTS.find((a) => a.key === st.agent)!.xp + (st.focus === 'todo' ? 0.1 : 0);
  const room = cl((p.potential - p.ovr) / 12, 0.3, 1.25);
  // v0.35: 0,65 (antes 0,85): jugar los partidos tú también te mejora (mymatch.ts).
  return 0.65 * LOAD[st.load].xp * ageXp(p.age) * (0.7 + 0.6 * Math.min(1, mpg / 26)) * gear * room * (injured ? 0.35 : 1);
}

function seasonLine(db: Db, pid: number, season: number) {
  const r = db.rows<Record<string, number | null>>(`SELECT SUM(gp) AS gp, ${BOX_FIELDS.map((f) => `SUM(${f}) AS ${f}`).join(', ')} FROM player_season_stats WHERE season = ? AND player_id = ? AND source = 'sim'`, [season, pid])[0];
  return r && Number(r.gp ?? 0) > 0 ? (Object.fromEntries(Object.entries(r).map(([k, v]) => [k, Number(v ?? 0)])) as Record<string, number>) : null;
}
const isJunior = (st: MyState) => st.place.kind === 'cantera' || st.place.kind === 'instituto';
export function mpgOf(db: Db, st: MyState): number {
  const s = uni(db).game_season;
  if (isJunior(st)) { const j = st.juniors.find((x) => x.season === s && x.team === st.place.name); return j && j.gp ? j.min / j.gp : 26; }
  const l = seasonLine(db, st.pid, s);
  return l ? l.sec! / 60 / l.gp! : 0;
}
export interface MyGame { id: number; date: string; comp: string; home: boolean; rival: string; win: boolean; score: string; line: GradeLine | null; grade: number | null; min: number; pts: number; reb: number; ast: number }
/** Últimos partidos de su equipo, con su línea (null si no jugó). */
export function recentGames(db: Db, st: MyState, n = 6, sinceDay = 0): MyGame[] {
  if (st.place.kind !== 'club' && st.place.kind !== 'ncaa') return [];
  const s = uni(db).game_season;
  const p = myRow(db, st.pid);
  const c = st.place.club!;
  if (st.joined?.season === s) sinceDay = Math.max(sinceDay, st.joined.day);
  const rows = db.rows<Record<string, number | string | null>>(
    `SELECT g.id AS gid, g.competition_id AS cid, g.day, g.date, g.home_id, g.away_id, g.home_pts, g.away_pts, k.short AS comp, h.name AS hn, w.name AS an, b.* FROM game g JOIN competition k ON k.id = g.competition_id JOIN club h ON h.id = g.home_id JOIN club w ON w.id = g.away_id
     LEFT JOIN game_player_box b ON b.game_id = g.id AND b.player_id = ? WHERE g.season = ? AND (g.home_id = ? OR g.away_id = ?) AND g.status = 'jugado' AND g.day > ? ORDER BY g.day DESC, g.id DESC LIMIT ?`,
    [st.pid, s, c, c, sinceDay, n]);
  return rows.map((r) => {
    const home = r.home_id === c;
    const mine = Number(home ? r.home_pts : r.away_pts);
    const their = Number(home ? r.away_pts : r.home_pts);
    const line = r.sec === null || r.sec === undefined || Number(r.sec) <= 0 ? null : (Object.fromEntries(BOX_FIELDS.map((f) => [f, Number(r[f])])) as unknown as GradeLine & { reb?: number });
    // En la simulación rápida no hay defensa individual ni quintetos: la nota sale unas décimas más baja que con el motor.
    const g = line ? gameGrade(line, p.ovr, p.pos1, mine - their) : null;
    if (g && FAST_COMPS.has(Number(r.cid))) g.total = Math.round(cl(g.total + (r.cid === NBA ? 0.5 : 0.3), 1, 10) * 10) / 10;
    return { id: Number(r.gid), date: String(r.date ?? dateOfDay(s, Number(r.day)) ?? ''), comp: String(r.comp), home, rival: String(home ? r.an : r.hn), win: mine > their, score: `${r.home_pts}-${r.away_pts}`, line, grade: g?.total ?? null, min: line ? Math.round(line.sec / 60) : 0, pts: line?.pts ?? 0, reb: line ? line.orb + line.drb : 0, ast: line?.ast ?? 0 };
  });
}

const PRESTIGE: Record<number, number> = { 12: 1.6, 4: 1.4, 1: 1, 5: 1, 6: 0.8, 14: 1.3, 13: 0.9, 15: 0.5, 2: 0.45 };
function applyFx(db: Db, st: MyState, fx: Fx): void {
  if (fx.trust) st.trust = cl(st.trust + fx.trust);
  if (fx.mates) st.mates = cl(st.mates + fx.mates);
  if (fx.fame) st.fame = cl(st.fame + fx.fame);
  if (fx.xp) st.xp = Math.max(0, st.xp + fx.xp);
  if (fx.money) { st.money = Math.max(0, st.money + fx.money); if (fx.money > 0) st.earned += fx.money; }
  const floor = st.goods.includes('psicologo') ? 50 : 10;
  if (fx.morale) db.exec('UPDATE player SET morale = MAX(?, MIN(100, morale + ?)) WHERE id = ?', [floor, Math.round(fx.morale), st.pid]);
  if (fx.fatigue) db.exec('UPDATE player SET fatigue = MAX(0, MIN(1, fatigue + ?)) WHERE id = ?', [fx.fatigue, st.pid]);
  if (fx.injury) db.exec("UPDATE player SET injury_games = MAX(injury_games, ?), injury = COALESCE(injury, 'Molestias en la rodilla') WHERE id = ?", [fx.injury, st.pid]);
}
function context(db: Db, st: MyState): Ctx {
  const u = uni(db);
  const p = myRow(db, st.pid);
  const g = isJunior(st) ? [...st.junior].reverse().map((x) => ({ pts: x.pts, grade: x.grade as number | null, win: x.win, min: x.min })) : recentGames(db, st, 6);
  const graded = g.filter((x) => x.grade !== null);
  const line = seasonLine(db, st.pid, u.game_season);
  const comp = st.place.club ? clubRow(db, st.place.club)?.comp ?? null : null;
  return {
    age: p.age, ovr: p.ovr, kind: st.place.kind, club: st.place.name, mpg: mpgOf(db, st), games: isJunior(st) ? st.juniors.find((x) => x.season === u.game_season)?.gp ?? 0 : line?.gp ?? 0,
    grade: graded.length ? graded.reduce((s, x) => s + x.grade!, 0) / graded.length : 0, form: st.form, trust: st.trust, mates: st.mates, fame: st.fame, morale: p.morale, fatigue: p.fatigue, money: st.money, salary: st.place.salary,
    injured: p.injury_games > 0, month: Number(today(db).slice(5, 7)), nba: comp === NBA, goods: st.goods, last: g[0] && g[0].grade !== null ? { ...g[0], grade: g[0].grade! } : null, streak: st.streak,
  };
}

export interface TickOut { played: boolean; stop: string | null }
/** Después de cada día simulado: su partido, la semana (dinero, mejora, cansancio), decisiones y avisos. */
export function careerTick(db: Db, st: MyState): TickOut {
  const u = uni(db);
  const season = u.game_season;
  const out: TickOut = { played: false, stop: null };
  if (!st.nemesis) pickNemesis(db, st, season); // carreras empezadas antes de la 0.35
  const moved = holdPlayer(db, st);
  if (moved) { say(db, st, 'contrato', moved); st.story = { title: 'Cambio de equipo', lines: [moved] }; out.stop = 'aviso'; }
  const p0 = myRow(db, st.pid);
  const rng = new Rng(mixSeed(u.seed, season * 10_007 + u.game_day * 31 + st.pid));
  const grade = (nota: number | null, win: boolean, pts: number, prestige: number) => {
    if (nota === null) return;
    const gr = toBase(nota); // v0.43: la confianza y la fama siguen midiéndose con la base (6 = partido normal)
    st.trust = cl(st.trust + (gr - 5.8) * 1.1 - (st.trust - 50) * 0.02);
    st.fame = cl(st.fame + prestige * (Math.max(0, gr - 6.2) * 0.35 + pts * 0.008) - st.fame * 0.007);
    st.form = st.form * 0.7 + (gr - 6) * 0.3 * 2.2;
    st.streak = gr >= 7.2 ? st.streak + 1 : 0;
    db.exec('UPDATE player SET morale = MAX(10, MIN(100, morale + ?)) WHERE id = ?', [Math.round((gr - 6) * 0.8 + (win ? 0.6 : -0.6)), st.pid]);
  };
  // Partidos de su equipo desde la última vez.
  if (!isJunior(st)) {
    for (const g of recentGames(db, st, 8, st.day).filter((x) => !st.games.includes(x.id)).reverse()) {
      st.games.push(g.id);
      out.played = true;
      if (st.nemesis && g.line && db.rows('SELECT 1 FROM game_player_box b WHERE b.game_id = ? AND b.player_id = ? AND b.sec > 0', [g.id, st.nemesis.pid]).length + db.rows('SELECT 1 FROM game x JOIN player q ON q.club_id IN (x.home_id, x.away_id) WHERE x.id = ? AND q.id = ? AND q.club_id <> ? AND x.engine_version = ?', [g.id, st.nemesis.pid, st.place.club, 'rapido']).length > 0) {
        if (g.win) st.nemesis.w++; else st.nemesis.l++;
        const him = db.rows<{ name: string }>('SELECT name FROM player WHERE id = ?', [st.nemesis.pid])[0]!.name;
        say(db, st, 'partido', `Duelo con ${him}: ${g.win ? 'ganas' : 'pierdes'} y sumas ${g.pts} puntos. Vais ${st.nemesis.w}-${st.nemesis.l}.`);
      }
      const comp = db.rows<{ c: number }>('SELECT competition_id AS c FROM game WHERE id = ?', [g.id])[0]!.c;
      if (!g.line) {
        if (p0.injury_games === 0) { st.dnp++; st.trust = cl(st.trust - 0.4); }
        continue;
      }
      st.dnp = 0;
      grade(g.grade, g.win, g.pts, PRESTIGE[comp] ?? 0.7);
      if (g.pts >= 30 || (g.pts >= 10 && g.reb >= 10 && g.ast >= 10) || (g.grade ?? 0) >= 9.5) say(db, st, 'partido', `${(g.grade ?? 0) >= 7.8 ? 'Partidazo' : 'Partido'} contra ${g.rival}: ${g.pts} puntos, ${g.reb} rebotes y ${g.ast} asistencias (nota ${String(g.grade).replace('.', ',')}).`);
      for (const [key, ok, text] of [
        ['debut' + comp, true, `Debutas en ${compName(db, comp)}: ${g.pts} puntos en ${g.min} minutos.`],
        ['p20', g.pts >= 20, `Primer partido de 20 puntos o más (${g.pts}).`], ['p30', g.pts >= 30, `Primer partido de 30 puntos o más (${g.pts}).`], ['p40', g.pts >= 40, `¡40 puntos! (${g.pts}) contra ${g.rival}.`],
        ['td', g.pts >= 10 && g.reb >= 10 && g.ast >= 10, `Primer triple-doble: ${g.pts}, ${g.reb} y ${g.ast}.`],
      ] as [string, boolean, string][]) if (ok && !st.seen.includes(key)) { st.seen.push(key); say(db, st, 'hito', text); st.xp += 2; }
    }
  }
  st.day = u.game_day;
  // Semanas que han pasado.
  const wk = weekOf(today(db));
  const mpg = mpgOf(db, st);
  while (st.week < wk) {
    st.week++;
    const p = myRow(db, st.pid);
    const injured = p.injury_games > 0;
    if (isJunior(st)) {
      if (injured) db.exec('UPDATE player SET injury_games = MAX(0, injury_games - 1), injury = CASE WHEN injury_games <= 1 THEN NULL ELSE injury END WHERE id = ?', [st.pid]);
      else if (u.phase !== 'fin' && rng.chance(0.85)) {
        const l = juniorLine(rng, p, juniorLevel(st.place.kind, p.age), st.trust);
        // v0.35: lo que cambiaron las jugadas que jugaste tú.
        const mp = myPatch(db, -1);
        if (mp) patchJunior(l, mp.box[st.pid] ?? {} , st.match ? st.match.base.own + mp.own > st.match.base.opp + mp.opp : l.win);
        const rival = st.place.kind === 'cantera' ? rng.pick(JR_RIVALS.filter((x) => !st.place.name.includes(x))) : rng.pick(HIGH_SCHOOLS.filter((x) => x !== st.place.name)).replace(/ \(.*/, '');
        st.junior.push({ date: today(db), rival, ...l });
        const team = st.place.name;
        let j = st.juniors.find((x) => x.season === season && x.team === team);
        if (!j) { j = { season, team, league: st.place.kind === 'cantera' ? 'Júnior y vinculado' : 'Instituto (EE. UU.)', gp: 0, w: 0, min: 0, pts: 0, reb: 0, ast: 0, stl: 0, blk: 0, grade: 0 }; st.juniors.push(j); }
        j.gp++; j.w += l.win ? 1 : 0; j.min += l.min; j.pts += l.pts; j.reb += l.reb; j.ast += l.ast; j.stl += l.stl; j.blk += l.blk; j.grade += l.grade;
        out.played = true;
        grade(l.grade, l.win, l.pts, 0.25);
        db.exec('UPDATE player SET fatigue = MIN(1, fatigue + ?) WHERE id = ?', [0.05 + l.min * 0.001, st.pid]);
        if (l.pts >= 30) say(db, st, 'partido', `${l.pts} puntos y ${l.reb} rebotes contra ${rival}.`);
        if (rng.chance(0.006 * (st.goods.includes('fisio') ? 0.65 : 1) * (1 + p.fatigue))) { db.exec("UPDATE player SET injury_games = ?, injury = 'Esguince de tobillo' WHERE id = ?", [rng.int(2, 6), st.pid]); }
      }
      db.exec('UPDATE player SET fatigue = fatigue * 0.55 WHERE id = ?', [st.pid]);
    }
    const gain = weeklyXp(st, p, mpg, injured);
    st.xp = Math.round((st.xp + gain) * 100) / 100;
    st.xpSeason = Math.round((st.xpSeason + gain) * 100) / 100;
    // Cansancio de la carga elegida; el cocinero ayuda a recuperar.
    const f = LOAD[st.load].fat;
    if (f > 0) db.exec('UPDATE player SET fatigue = MIN(1, fatigue + ?) WHERE id = ?', [f, st.pid]);
    else if (f < 0) db.exec('UPDATE player SET fatigue = fatigue * 0.85 WHERE id = ?', [st.pid]);
    if (st.goods.includes('cocinero')) db.exec('UPDATE player SET fatigue = fatigue * 0.85 WHERE id = ?', [st.pid]);
    // La moral tiende a lo suyo: minutos, vestuario y casa.
    const home = (st.goods.includes('mansion') ? 10 : st.goods.includes('casa') ? 7 : st.goods.includes('piso') ? 4 : 0) + (st.goods.includes('padres') ? 6 : 0) + (st.goods.includes('coche') ? 2 : 0);
    const want = cl(52 + (isJunior(st) ? 8 : mpg * 0.6) + (st.mates - 50) * 0.25 + home, 20, 95);
    const mor = Math.max(st.goods.includes('psicologo') ? 50 : 10, Math.round(p.morale + (want - p.morale) * 0.12));
    db.exec('UPDATE player SET morale = ? WHERE id = ?', [mor, st.pid]);
    st.mates = cl(st.mates + (55 - st.mates) * 0.02);
    if (st.goods.includes('deportivo')) st.fame = cl(st.fame + 0.15);
    if (st.goods.includes('fundacion')) st.fame = cl(st.fame + 0.1);
    payWeek(db, st);
  }
  if (u.phase === 'fin') { endOfSeason(db, st); out.stop = 'fin'; return out; }
  const p1 = myRow(db, st.pid);
  if (p1.injury_games > 0 && p0.injury_games === 0 && !st.seen.includes(`les${season}.${u.game_day}`)) {
    st.seen = st.seen.filter((x) => !x.startsWith('les')); st.seen.push(`les${season}.${u.game_day}`);
    const t = `Lesión: ${(p1.injury ?? 'molestias').toLowerCase()}. Baja para ${p1.injury_games} ${p1.injury_games === 1 ? 'partido' : 'partidos'}.`;
    say(db, st, 'lesion', t);
    if (p1.injury_games >= 5) { st.story = { title: 'Lesionado', lines: [t, 'Mientras te recuperas sigues sumando puntos de mejora, pero muchos menos.'] }; out.stop = 'aviso'; }
  }
  if (st.auto && st.xp >= 4) { const q = myRow(db, st.pid); const { a, n } = allocate(st, q); if (n) writeAttrs(db, st.pid, season, a, q.pos1, q.height_cm); }
  checkGoals(db, st);
  sponsorTick(db, st, rng);
  // v0.35: una decisión cada mes, más o menos (antes, cada dos o tres semanas): lo importante pasa en los partidos.
  if (!st.event && st.week - st.lastEvent >= 3 && rng.chance(0.45)) {
    const c = context(db, st);
    const pool = EVENTS.filter((e) => (st.cool[e.key] ?? -99) + Math.max(26, (e.cd ?? 8) * 2.5) <= st.week && e.when(c));
    if (pool.length) {
      const tot = pool.reduce((s, e) => s + (e.w ?? 1), 0);
      let r = rng.next() * tot;
      const e = pool.find((x) => (r -= x.w ?? 1) <= 0) ?? pool[0]!;
      st.event = { key: e.key };
      st.cool[e.key] = st.week;
      st.lastEvent = st.week;
      out.stop = out.stop ?? 'decision';
    }
  }
  promotion(db, st, rng, out);
  return out;
}

/** Sueldo neto (lo que queda tras impuestos y agente), patrocinador, gastos y negocios. */
function payWeek(db: Db, st: MyState) {
  const ag = AGENTS.find((a) => a.key === st.agent)!;
  const net = st.place.kind === 'club' ? (st.place.salary / 52) * (0.62 - ag.fee) : st.place.kind === 'cantera' ? 60 : 0;
  const spons = st.sponsor ? (st.sponsor.perYear / 52) * 0.7 : 0;
  let goods = 0;
  for (const k of st.goods) goods += GOODS.find((g) => g.key === k)?.upkeep ?? 0;
  if (st.goods.includes('restaurante')) goods -= 400_000 * 0.07 + 400_000 * 0.15 * Math.sin(st.week * 0.37 + st.pid);
  if (st.goods.includes('marca')) goods -= st.fame * 6_000 - 150_000;
  const living = st.place.kind === 'club' ? Math.min(60_000, 9_000 + st.place.salary * 0.04) / 52 : 0;
  st.earned += Math.max(0, net + spons);
  st.money = Math.round(st.money + net + spons - goods / 52 - living);
  // Si no llega, se cae primero el personal contratado.
  while (st.money < 0) {
    const drop = st.goods.filter((k) => (GOODS.find((g) => g.key === k)?.upkeep ?? 0) > 0).sort((a, b) => GOODS.find((g) => g.key === b)!.upkeep - GOODS.find((g) => g.key === a)!.upkeep)[0];
    if (!drop) { st.money = 0; break; }
    const g = GOODS.find((x) => x.key === drop)!;
    st.goods = st.goods.filter((k) => k !== drop);
    st.money = Math.round(st.money + g.price * 0.6);
    say(db, st, 'vida', `No te llega el dinero: te quedas sin ${g.label.toLowerCase()}.`);
  }
}
const BRANDS = ['Zancada', 'Aro Norte', 'Volcán Sport', 'Kinetia', 'Hidra+', 'Tornado Shoes', 'Bravía', 'Pulso Audio'];
function sponsorTick(db: Db, st: MyState, rng: Rng) {
  const season = uni(db).game_season;
  if (st.sponsor && st.sponsor.until < season) { say(db, st, 'vida', `Termina tu contrato con ${st.sponsor.name}.`); st.sponsor = null; }
  if (st.sponsorOffer || st.fame < 10 || !rng.chance(st.sponsor ? 0.01 : 0.06)) return;
  const perYear = round(Math.max(3_000, 900 * Math.pow(st.fame / 10, 3.1) * 3 * AGENTS.find((a) => a.key === st.agent)!.sponsor * (0.8 + rng.next() * 0.5)), 1_000);
  if (st.sponsor && perYear < st.sponsor.perYear * 1.25) return;
  st.sponsorOffer = { name: rng.pick(BRANDS.filter((b) => b !== st.sponsor?.name)), perYear, years: rng.int(1, 3) };
}
export function answerSponsor(db: Db, ok: boolean): void {
  const st = getMy(db)!;
  if (!st.sponsorOffer) return;
  if (ok) { const o = st.sponsorOffer; st.sponsor = { name: o.name, perYear: o.perYear, until: uni(db).game_season + o.years - 1 }; st.fame = cl(st.fame + 2); say(db, st, 'vida', `Firmas con ${o.name}: ${eurT(o.perYear)} al año.`); }
  st.sponsorOffer = null;
  saveMy(db, st);
}

/** El primer equipo sube al canterano que ya tiene nivel para jugar (una vez por temporada como mucho). */
function promotion(db: Db, st: MyState, rng: Rng, out: TickOut) {
  if (st.place.kind !== 'cantera' || st.offers.length || st.asked === uni(db).game_season || uni(db).phase !== 'regular') return;
  const p = myRow(db, st.pid);
  if (p.age < 16 || !rng.chance(0.12)) return;
  const t = allTeams(db, st.pid, uni(db).game_season).find((x) => x.id === st.place.club);
  if (!t) return;
  const r = roleIn(t, p.ovr + 2, p.pos1);
  if (r.rank > 11 && p.ovr < t.top8 - 9) return;
  st.asked = uni(db).game_season;
  const salary = Math.max(75_000, round(pay(p, p.age) * 0.7, 5_000));
  st.offers = [mkOffer(db, t, 'club', p, { id: `subir-${t.id}`, salary, years: 3, tag: 'Primer equipo', why: 'El entrenador quiere que entrenes y viajes ya con el primer equipo.', now: true })];
  st.offersKey = 'ahora';
  out.stop = out.stop ?? 'oferta';
}

/* ───────────── Objetivos de la temporada ───────────── */

function setGoals(db: Db, st: MyState) {
  const s = uni(db).game_season;
  if (st.goalsSeason === s) return;
  st.goalsSeason = s;
  st.xpSeason = 0;
  const p = myRow(db, st.pid);
  const mk = (key: string, label: string, target: number, unit: string, xp: number, money: number): Goal => ({ key, label, target, unit, xp, money, done: false });
  if (isJunior(st)) { st.goals = [mk('pts', 'Puntos por partido', p.ovr >= 54 ? 20 : 15, 'pts', 5, 0), mk('ovr', 'Llegar a media', p.ovr + 4, '', 5, 0), mk('nota', 'Nota media', 7.5, '', 5, 0)]; return; }
  const t = allTeams(db, st.pid, s).find((x) => x.id === st.place.club);
  const r = t ? roleIn(t, p.ovr, p.pos1) : { minutes: 15 };
  const bonus = round(st.place.salary * 0.03, 1_000);
  const pm = Math.min(34, Math.max(8, Math.round((r.minutes + 2) / 2) * 2));
  st.goals = [mk('min', 'Minutos por partido', pm, 'min', 5, bonus), mk('pts', 'Puntos por partido', Math.max(4, Math.round(pm * 0.42 + Math.max(0, p.ovr - (t?.top8 ?? 70)) * 0.4)), 'pts', 5, bonus), mk('nota', 'Nota media', 7, '', 5, bonus)];
}
export function seasonForm(db: Db, st: MyState): { gp: number; min: number; pts: number; reb: number; ast: number; stl: number; blk: number; grade: number | null } | null {
  const s = uni(db).game_season;
  if (isJunior(st)) {
    const j = st.juniors.find((x) => x.season === s && x.team === st.place.name);
    return j && j.gp ? { gp: j.gp, min: j.min / j.gp, pts: j.pts / j.gp, reb: j.reb / j.gp, ast: j.ast / j.gp, stl: j.stl / j.gp, blk: j.blk / j.gp, grade: j.grade / j.gp } : null;
  }
  const l = seasonLine(db, st.pid, s);
  if (!l) return null;
  const gp = l.gp!;
  const gs = recentGames(db, st, 100).filter((g) => g.grade !== null);
  return { gp, min: l.sec! / 60 / gp, pts: l.pts! / gp, reb: (l.orb! + l.drb!) / gp, ast: l.ast! / gp, stl: l.stl! / gp, blk: l.blk! / gp, grade: gs.length ? gs.reduce((a, g) => a + g.grade! * g.min, 0) / Math.max(1, gs.reduce((a, g) => a + g.min, 0)) : null };
}
export function goalValue(db: Db, st: MyState, g: Goal, f = seasonForm(db, st)): number {
  return g.key === 'ovr' ? myRow(db, st.pid).ovr : !f ? 0 : g.key === 'min' ? f.min : g.key === 'pts' ? f.pts : f.grade ?? 0;
}
/** Los de media se dan en cuanto se cumplen; los de promedio, al acabar la temporada. */
function checkGoals(db: Db, st: MyState, final = false) {
  if (!st.goals.some((g) => !g.done)) return;
  const f = final ? seasonForm(db, st) : null;
  for (const g of st.goals) {
    if (g.done || (!final && g.key !== 'ovr') || (final && g.key !== 'ovr' && (f?.gp ?? 0) < 12)) continue;
    if (goalValue(db, st, g, f) + 0.049 < g.target) continue;
    g.done = true;
    st.xp += g.xp;
    if (g.money) { st.money += g.money; st.earned += g.money; }
    say(db, st, 'premio', `Objetivo cumplido: ${g.label.toLowerCase()} (${String(g.target).replace('.', ',')}). +${g.xp} puntos${g.money ? ` y ${eurT(g.money)}` : ''}.`);
  }
}

/* ───────────── Final de temporada y verano ───────────── */

const AWARD_TXT: Record<string, string> = { mvp: 'MVP', quinteto: 'Quinteto ideal', quinteto2: 'Segundo quinteto', defensor: 'Mejor defensor', mejorado: 'Más mejorado', sexto: 'Mejor sexto hombre', novato: 'Mejor joven', joven: 'Mejor joven', mvp_final: 'MVP de la final', anotador: 'Máximo anotador' };
function endOfSeason(db: Db, st: MyState) {
  const s = uni(db).game_season;
  if (st.summerDone === s) return;
  st.summerDone = s;
  checkGoals(db, st, true);
  const f = seasonForm(db, st);
  const lines: string[] = [];
  const n1 = (x: number) => x.toFixed(1).replace('.', ',');
  if (f) lines.push(`${f.gp} partidos: ${n1(f.pts)} puntos, ${n1(f.reb)} rebotes y ${n1(f.ast)} asistencias en ${n1(f.min)} minutos${f.grade !== null ? `, con una nota media de ${n1(f.grade)}` : ''}.`);
  else lines.push('No has jugado partidos oficiales esta temporada.');
  for (const a of db.rows<{ award: string; rank: number; c: string }>('SELECT a.award, a.rank, k.name AS c FROM award a JOIN competition k ON k.id = a.competition_id WHERE a.season = ? AND a.player_id = ?', [s, st.pid])) {
    if (a.rank > 1 && a.award !== 'quinteto' && a.award !== 'quinteto2') continue;
    const t = `${AWARD_TXT[a.award] ?? a.award} · ${a.c}`;
    lines.push(`Premio: ${t}.`);
    say(db, st, 'premio', t);
    st.xp += 4; st.fame = cl(st.fame + 6);
  }
  const champ = st.place.club !== null && !isJunior(st) ? db.rows<{ n: string }>('SELECT k.name AS n FROM season_result r JOIN competition k ON k.id = r.competition_id WHERE r.season = ? AND r.champion_id = ?', [s, st.place.club]) : [];
  for (const c of champ) { lines.push(`Campeón: ${c.n}.`); say(db, st, 'premio', `Campeón de ${c.n} con ${st.place.name}.`); st.xp += 5; st.fame = cl(st.fame + 5); }
  // v0.35: la meta que eligió y cómo va contra su rival de generación.
  const mt = metaView(db, st).current;
  if (mt && mt.v >= mt.t) { (st.metas ??= []).push({ key: mt.key, season: s }); st.meta = null; st.xp += 10; st.fame = cl(st.fame + 8); lines.push(`Meta cumplida: ${mt.label.toLowerCase()}. +10 puntos de mejora. Elige la siguiente.`); say(db, st, 'hito', `Meta cumplida: ${mt.label.toLowerCase()}.`); }
  if (st.nemesis) {
    const mine = legacyOf(db, st.pid);
    const nv = nemesisView(db, st, s, mine);
    if (nv) { st.nemesis.seasons.push({ s, me: mine, him: nv.legacy }); if (nv.line && nv.mine) lines.push(`${nv.name}, tu rival, acaba con ${n1(nv.line.pts)} puntos por partido y ${nv.legacy} de legado; tú llevas ${mine}.`); }
  }
  // Lo que ha pasado en la pista mueve su techo: una gran temporada jugando mucho lo sube.
  const p = myRow(db, st.pid);
  if (f && f.grade !== null && f.gp >= 15 && p.age <= 27) {
    const up = f.grade >= 8.2 && f.min >= 18 ? 2 : f.grade >= 7.6 && f.min >= 18 ? 1 : 0;
    if (up && p.potential < 98) { db.exec('UPDATE player SET potential = MIN(98, potential + ?), potential_est = MIN(98, potential_est + ?) WHERE id = ?', [up, up, st.pid]); lines.push(`Los ojeadores te ven más techo: potencial +${up}.`); }
  }
  st.event = null;
  st.offers = [];
  st.offersKey = '';
  st.next = null;
  st.draft = null;
  summerOffers(db, st);
  st.story = { title: `Fin de la temporada ${s}-${String(s + 1).slice(2)}`, lines };
}
/** Lo que vale hoy: su media y solo un poco de su margen (con 17 años nadie paga por lo que serás). */
const pay = (p: PRow, age: number) => askSalary({ ovr: Math.min(96, p.ovr + 1 + (age <= 23 ? 0.12 * Math.max(0, p.potential_est - p.ovr) : 0)), age: Math.max(25, age), potential_est: p.ovr, morale: 70 });
const nextAge = (db: Db, st: MyState) => myRow(db, st.pid).age + 1;
/** Puede ir al draft quien cumple 19 o más el año del draft, no ha estado en él y no pasa de 22. */
export const canDraft = (db: Db, st: MyState) => { const a = nextAge(db, st); const comp = st.place.club ? clubRow(db, st.place.club)?.comp : null; return uni(db).phase === 'fin' && !st.pick && a >= 19 && a <= 22 && comp !== NBA; };

/** Puesto que le dan los ojeadores: su nivel y margen frente a los universitarios que saldrán este verano. */
export function draftStock(db: Db, st: MyState): { from: number; to: number } {
  const s = uni(db).game_season;
  const p = myRow(db, st.pid);
  const score = (o: number, pot: number) => o + 0.5 * Math.max(0, pot - o);
  const mine = score(p.ovr + 1.5, p.potential_est) + (st.draft?.work ?? 0) + (st.fame - 20) * 0.02;
  const rivals = db.rows<{ o: number; pot: number; age: number }>(`SELECT a.ovr AS o, p.potential_est AS pot, ? - p.birth_year AS age FROM player p JOIN club c ON c.id = p.club_id AND c.competition_id = ${NCAA} JOIN player_attributes a ON a.player_id = p.id AND a.season = ? WHERE p.retired = 0 AND p.id <> ?`, [s + 1, s, st.pid])
    .filter((r) => r.age >= 23 || (r.age >= 21 && r.o + 2 >= 64) || (r.age >= 20 && r.o + 3 >= 69)).map((r) => score(r.o + 2, r.pot));
  const better = rivals.filter((x) => x > mine).length;
  return { from: Math.max(1, better - 1), to: better + 4 };
}

/** Ofertas para la temporada que viene (o para ahora mismo, si pide el traspaso con el mercado abierto). */
export function makeOffers(db: Db, st: MyState, opt: { now?: boolean; seed?: number } = {}): Offer[] {
  const u = uni(db);
  const p = myRow(db, st.pid);
  const age = opt.now ? p.age : p.age + 1;
  const rng = new Rng(mixSeed(u.seed, u.game_season * 977 + u.game_day * 7 + (opt.seed ?? 0)));
  const ag = AGENTS.find((a) => a.key === st.agent)!;
  const teams = allTeams(db, st.pid, u.game_season).filter((t) => t.id !== st.place.club);
  const cur = st.place.club ? clubRow(db, st.place.club) : null;
  const f = seasonForm(db, st);
  const proven = f?.grade ? cl((toBase(f.grade) - 6) * 2.5, -3, 4) * Math.min(1, (f.gp ?? 0) / 20) : 0;
  const o = p.ovr + (opt.now ? 0 : age <= 22 ? 2 : 0);
  const value = o + (age <= 23 ? 0.3 * Math.max(0, p.potential_est - o) : 0) + proven + st.fame * 0.03;
  const nbaOk = age >= 19 && (!!st.pick || cur?.comp === NBA || cur?.comp === GLEAGUE || age >= 22);
  const nat = p.nationality;
  const cands: (Offer & { s: number })[] = [];
  for (const t of teams) {
    if (t.comp === NCAA || t.comp === null) continue; // sin liga en el juego solo jugarían Europa (unos 14 partidos)
    if (t.comp === NBA && !nbaOk) continue;
    if (t.comp === GLEAGUE && age < 18) continue;
    if (t.budget <= 0 && t.comp !== GLEAGUE) continue;
    if (value < t.top8 - (t.comp === NBA ? 3.5 : 5)) continue;
    const r = roleIn(t, o, p.pos1);
    if (r.rank > 12 || r.minutes < 4) continue; // nadie paga por alguien que no va a jugar
    if (value > t.top8 + 22) continue; // ni lo intentan
    if ((t.comp === 1 || t.comp === 2) && cupoOf(nat) === 'EXT' && cupoAllowsIn(db, t.id, nat)) continue;
    const ask = pay(p, age);
    const cap = t.comp === GLEAGUE ? 90_000 : t.budget * (t.comp === NBA ? 0.33 : 0.2);
    const salary = Math.max(75_000, round(Math.min(cap, ask * (t.comp === NBA ? 1.25 : t.comp === 2 ? 0.8 : 1)) * ag.salary * (0.85 + rng.next() * 0.35), 5_000));
    const years = age >= 33 ? 1 : age >= 30 ? rng.int(1, 2) : rng.int(1, 4);
    cands.push({ ...mkOffer(db, t, 'club', { ...p, ovr: o }, { salary, years, now: opt.now }), s: rng.next(), tag: '', why: '' });
  }
  const picked: Offer[] = [];
  const take = (list: (Offer & { s: number })[], n: number, tag: string, why: (x: Offer) => string) => { for (const x of list) { if (n <= 0) break; if (picked.some((y) => y.club === x.club)) continue; const { s: _s, ...off } = x; void _s; picked.push({ ...off, tag, why: why(x) }); n--; } };
  const more = ag.offers;
  take([...cands].sort((a, b) => b.level + b.s * 4 - (a.level + a.s * 4)), 2 + (more >= 3 ? 1 : 0), 'Más nivel', (x) => `Un equipo de media ${Math.round(x.level)}: subes de escalón${x.minutes < 12 ? ', pero jugarías poco' : ''}.`);
  take([...cands].sort((a, b) => b.minutes + b.level * 0.25 + b.s * 5 - (a.minutes + a.level * 0.25 + a.s * 5)), 2 + (more >= 1 ? 1 : 0), 'Más minutos', (x) => `Te quieren como ${x.role.toLowerCase()}: unos ${x.minutes} minutos.`);
  take([...cands].sort((a, b) => b.salary * (1 + b.s * 0.3) - a.salary * (1 + a.s * 0.3)), 1 + (more >= 3 ? 1 : 0), 'Más dinero', () => 'La mejor paga que hay encima de la mesa.');
  if (p.ovr >= 84 && !opt.now) take([...cands].filter((x) => x.comp === NBA || x.comp === 1).sort((a, b) => b.level - a.level), 1, 'Aspirante al título', () => 'Quieren ganar ya, y contigo.');
  return picked;
}

function summerOffers(db: Db, st: MyState) {
  const u = uni(db);
  const s = u.game_season;
  const p = myRow(db, st.pid);
  const age = p.age + 1;
  const teams = allTeams(db, st.pid, s);
  const rng = new Rng(mixSeed(u.seed, s * 613 + st.pid));
  const out: Offer[] = [];
  const value = p.ovr + 2 + 0.3 * Math.max(0, p.potential_est - p.ovr);
  const mine = teams.find((t) => t.id === st.place.club);
  const jr = isJunior(st);
  // Seguir donde está.
  if (st.place.kind === 'cantera' && mine) {
    if (age <= 19) out.push(mkOffer(db, mine, 'cantera', p, { tag: 'Seguir', why: 'Un año más creciendo en la cantera, con minutos asegurados.' }));
    const r = roleIn(mine, p.ovr + 3, p.pos1);
    if (value >= mine.top8 - 9 || r.rank <= 11) out.push(mkOffer(db, mine, 'club', { ...p, ovr: p.ovr + 2 }, { id: `sube-${mine.id}`, salary: Math.max(75_000, round(pay(p, age) * 0.7, 5_000)), years: 3, tag: 'Primer equipo', why: 'Contrato profesional con el club que te ha formado.' }));
  }
  if (st.place.kind === 'instituto' && age <= 18) out.push({ ...hsOffer(st.place.name), tag: 'Seguir', why: 'Un año más de instituto antes de la universidad.' });
  if (st.place.kind === 'ncaa' && mine && age <= 22) out.push(mkOffer(db, mine, 'ncaa', { ...p, ovr: p.ovr + 2 }, { tag: 'Seguir', why: 'Otro año en la universidad: más minutos y mejor puesto en el draft.' }));
  if (st.place.kind === 'club' && mine && st.place.until <= s && !st.place.back) {
    const r = roleIn(mine, p.ovr, p.pos1);
    if (r.rank <= 12 && (st.trust >= 30 || r.rank <= 5)) out.push(mkOffer(db, mine, 'club', p, { salary: Math.max(75_000, round(pay(p, age) * (0.85 + st.trust / 400) * AGENTS.find((a) => a.key === st.agent)!.salary, 5_000)), years: age >= 32 ? 1 : 3, tag: 'Renovar', why: st.trust >= 65 ? 'El entrenador te quiere sí o sí.' : 'Quieren que sigas.' }));
  }
  // Universidad: de 17 a 21 años y sin haber cobrado de profesional en la ACB, la NBA o Europa.
  if (age >= 17 && age <= 21 && (jr || st.place.kind === 'ncaa')) {
    const cand = teams.filter((t) => t.comp === NCAA && t.id !== st.place.club).map((t) => ({ t, r: roleIn(t, p.ovr + 2, p.pos1), s: rng.next() * 12 })).filter((x) => value >= x.t.top8 - 9);
    const by = [...cand].filter((x) => x.r.minutes >= 5 || x.t.top8 >= 66).sort((a, b) => b.t.top8 + b.s - (a.t.top8 + a.s)).slice(0, cand.some((x) => x.r.minutes >= 9) ? 2 : 1);
    const bm = [...cand].sort((a, b) => b.r.minutes + b.s * 0.6 - (a.r.minutes + a.s * 0.6)).filter((x) => !by.includes(x) && x.r.minutes >= 9).slice(0, 2);
    for (const x of by) out.push(mkOffer(db, x.t, 'ncaa', { ...p, ovr: p.ovr + 2 }, { tag: st.place.kind === 'ncaa' ? 'Traslado' : 'Beca NCAA', why: x.r.minutes >= 9 ? 'Un programa de los que salen por la tele.' : 'Un programa de los grandes, pero el primer año mirarías mucho desde el banquillo.' }));
    for (const x of bm) out.push(mkOffer(db, x.t, 'ncaa', { ...p, ovr: p.ovr + 2 }, { tag: st.place.kind === 'ncaa' ? 'Traslado' : 'Beca NCAA', why: `Serías ${x.r.role.toLowerCase()} desde el primer día.` }));
  }
  if (jr && age <= 18) {
    const cs = teams.filter((t) => t.comp === 1 && t.id !== st.place.club).map((t) => ({ t, s: t.academy * 4 + rng.next() * 14 })).sort((a, b) => b.s - a.s).slice(0, 2);
    for (const { t } of cs) out.push(mkOffer(db, t, 'cantera', p, { tag: 'Cantera', why: `Cantera de nivel ${t.academy} de 5.` }));
  }
  // Clubes: siempre si acaba contrato; con contrato en vigor hay que pedir salir.
  const bound = st.place.kind === 'club' && (st.place.back ? st.place.back.until > s : st.place.until > s);
  if (!bound) {
    const pro = makeOffers(db, st, { seed: 5 });
    out.push(...pro);
    // Nadie se queda sin equipo: los que más minutos le darían de la Primera FEB o la G League.
    if (out.length < 2) {
      const safe = teams.filter((t) => t.comp === 2 || t.comp === GLEAGUE).map((t) => ({ t, r: roleIn(t, p.ovr + 2, p.pos1) })).sort((a, b) => b.r.minutes - a.r.minutes || a.t.top8 - b.t.top8).slice(0, 2);
      for (const { t } of safe) if (!out.some((x) => x.club === t.id)) out.push(mkOffer(db, t, 'club', p, { salary: 75_000, years: 1, tag: 'Última puerta', why: 'Un año para demostrar que se equivocan los demás.' }));
    }
  }
  st.offers = out.filter((o, i) => out.findIndex((x) => x.id === o.id) === i);
  st.offersKey = `verano${s}`;
}

export interface Res { ok: boolean; message: string }
const need = (db: Db): MyState => { const st = getMy(db); if (!st) throw new Error('No hay ninguna carrera de jugador.'); return st; };

export function acceptOffer(db: Db, id: string): Res {
  const st = need(db);
  const o = st.offers.find((x) => x.id === id);
  if (!o) return { ok: false, message: 'Esa oferta ya no está.' };
  const u = uni(db);
  return transaction(db, () => {
    if (o.now) {
      const place = placeFromOffer(o, u.game_season);
      if (o.loan) place.back = { club: st.place.club!, name: st.place.name, salary: st.place.salary, until: st.place.until };
      if (o.fee && st.place.club) { db.exec('UPDATE club SET cash = cash + ? WHERE id = ?', [o.fee, st.place.club]); db.exec('UPDATE club SET cash = cash - ? WHERE id = ?', [o.fee, o.club]); }
      const from = st.place.name;
      placePlayer(db, st, place, o.loan ? 'cesion' : o.id.startsWith('subir') ? 'libre' : 'traspaso');
      st.offers = []; st.offersKey = ''; st.trust = 52; st.mates = 50; st.games = []; st.day = u.game_day; st.joined = { season: u.game_season, day: u.game_day };
      say(db, st, 'contrato', o.id.startsWith('subir') ? `Subes al primer equipo de ${o.name}: ${eurT(o.salary)} por temporada.` : o.loan ? `Cedido por ${from} a ${o.name} hasta final de temporada.` : `Dejas ${from} y fichas por ${o.name}: ${eurT(o.salary)} por temporada.`);
      st.goalsSeason = 0;
      setGoals(db, st);
    } else {
      st.next = placeFromOffer(o, u.game_season + 1);
      if (o.kind !== 'club') st.next.until = u.game_season + 1;
    }
    saveMy(db, st);
    bumpRevision(db);
    return { ok: true, message: o.now ? `Ya eres jugador de ${o.name}.` : `Acuerdo cerrado: la temporada que viene, ${o.name}.` };
  });
}
export function rejectNow(db: Db): Res {
  const st = need(db);
  if (!st.offers.some((o) => o.now)) return { ok: false, message: 'No hay nada que rechazar.' };
  if (st.offers.some((o) => o.id.startsWith('subir'))) st.trust = cl(st.trust - 5);
  st.offers = []; st.offersKey = '';
  saveMy(db, st);
  return { ok: true, message: 'De momento sigues donde estás.' };
}
/** Pedir más dinero: una vez por oferta. Puede salir bien, quedarse igual o que retiren la oferta. */
export function haggle(db: Db, id: string): Res {
  const st = need(db);
  const o = st.offers.find((x) => x.id === id);
  if (!o || o.kind !== 'club' || o.haggled) return { ok: false, message: 'Con esa oferta ya no se puede negociar.' };
  const u = uni(db);
  const rng = new Rng(mixSeed(u.seed, o.club! * 91 + u.game_season));
  const good = 0.42 + (st.agent === 'negociador' ? 0.2 : 0) + (o.rank <= 5 ? 0.12 : 0) + st.fame * 0.001;
  const r = rng.next();
  o.haggled = true;
  let message: string;
  if (r < good) { o.salary = round(o.salary * (1.1 + rng.next() * 0.12), 5_000); message = `${o.name} sube hasta ${eurT(o.salary)} por temporada.`; }
  else if (r < good + 0.4 || o.tag === 'Renovar' || st.offers.length <= 2) message = `${o.name} no se mueve: ${eurT(o.salary)}.`;
  else { st.offers = st.offers.filter((x) => x.id !== id); if (st.next?.club === o.club) st.next = null; message = `${o.name} se cansa de esperar y retira la oferta.`; }
  if (st.next && st.next.club === o.club && st.next.kind === 'club') st.next.salary = o.salary;
  saveMy(db, st);
  return { ok: r < good + 0.4, message };
}
/** Pedir salir: con el mercado abierto llegan ofertas para ya; si no hay ninguna, el entrenador se enfada igual. */
export function askOut(db: Db, how: 'traspaso' | 'cesion'): Res {
  const st = need(db);
  const u = uni(db);
  if (st.place.kind !== 'club') return { ok: false, message: 'Aún no tienes contrato profesional.' };
  const summer = u.phase === 'fin';
  if (!summer && !windowState(db).open) return { ok: false, message: 'El mercado está cerrado hasta el verano.' };
  const key = u.game_season * 10 + (summer ? 2 : 1);
  if (st.asked === key) return { ok: false, message: summer ? 'Ya lo has pedido este verano.' : 'Ya lo has pedido esta temporada.' };
  if (summer && st.place.until <= u.game_season) return { ok: false, message: 'Tu contrato acaba ahora: puedes irte sin pedir nada.' };
  st.asked = key;
  st.trust = cl(st.trust - (how === 'cesion' ? 3 : 12));
  // De la NBA solo se baja a jugar a la filial.
  const aff = how === 'cesion' ? affiliateOf(db, st.place.club) : null;
  const all = aff ? allTeams(db, st.pid, u.game_season).filter((t) => t.id === aff.id).map((t) => mkOffer(db, t, 'club', myRow(db, st.pid), {})) : makeOffers(db, st, { now: !summer, seed: 11 });
  const list = how === 'cesion'
    ? all.filter((o) => o.minutes >= 12 && o.comp !== NBA).slice(0, 3).map((o) => ({ ...o, id: `cede-${o.club}`, loan: true, salary: st.place.salary, years: 1, tag: 'Cesión', why: `Juegas unos ${o.minutes} minutos y vuelves en verano.` }))
    : all.slice(0, 5).map((o) => ({ ...o, fee: Math.round(st.place.salary * 1.5 * Math.max(1, st.place.until - u.game_season)) }));
  if (summer) st.offers = [...st.offers.filter((o) => o.tag === 'Seguir' || o.tag === 'Renovar'), ...list]; else { st.offers = list; st.offersKey = 'ahora'; }
  saveMy(db, st);
  return list.length ? { ok: true, message: `Tu agente trae ${list.length} ${list.length === 1 ? 'opción' : 'opciones'}.` } : { ok: false, message: 'Nadie llega a lo que pide tu club. Te quedas, y el entrenador lo sabe.' };
}
export function setDraft(db: Db, declare: boolean, firstOnly: boolean): Res {
  const st = need(db);
  if (declare && !canDraft(db, st)) return { ok: false, message: 'Este verano no puedes presentarte al draft.' };
  st.draft = declare ? { declare: true, firstOnly, work: st.draft?.work ?? 0 } : null;
  saveMy(db, st);
  return { ok: true, message: declare ? 'Estás en la lista del draft.' : 'Retiras tu nombre del draft.' };
}
/** Preparar las pruebas con las franquicias: gasta puntos de mejora y sube en las quinielas. */
export function draftWork(db: Db): Res {
  const st = need(db);
  if (!st.draft) return { ok: false, message: 'Primero preséntate al draft.' };
  if (st.draft.work >= 3) return { ok: false, message: 'Ya no hay más franquicias que quieran verte.' };
  if (st.xp < 6) return { ok: false, message: 'Hacen falta 6 puntos de mejora.' };
  st.xp -= 6;
  st.draft.work += 1;
  saveMy(db, st);
  return { ok: true, message: 'Buena prueba: suben tus opciones.' };
}

/** Se cuela en el draft que acaba de hacer el juego, en el puesto que le toca por nivel, y firma con esa franquicia. */
function runDraft(db: Db, st: MyState, season: number, rng: Rng): Place | null {
  const p = myRow(db, st.pid, season);
  const d = st.draft!;
  const picks = db.rows<{ pick: number; club_id: number; ovr: number; potential: number }>('SELECT pick, club_id, ovr, potential FROM draft_pick WHERE season = ? ORDER BY pick', [season]);
  const mine = p.ovr + 0.5 * Math.max(0, p.potential_est - p.ovr) + d.work + (st.fame - 20) * 0.02 + (rng.next() - 0.5) * 3;
  const k = picks.filter((x) => x.ovr + 0.5 * Math.max(0, x.potential - x.ovr) > mine).length + 1;
  const total = Math.max(60, picks.length);
  const lines: string[] = [];
  if (p.ovr < 56 || k > total) { st.story = { title: 'Noche de draft', lines: ['Pasan los sesenta nombres y el tuyo no suena.', st.next ? `Toca trabajar: te espera ${st.next.name}.` : 'Toca buscar equipo.'] }; say(db, st, 'hito', 'No sales elegido en el draft.'); return null; }
  const order = picks.map((x) => x.club_id);
  const nba = db.rows<{ id: number }>('SELECT id FROM club WHERE competition_id = ? ORDER BY reputation', [NBA]).map((c) => c.id);
  const club = clubRow(db, order[k - 1] ?? nba[(k - 1) % nba.length]!)!;
  for (const x of [...picks].reverse()) if (x.pick >= k) { if (x.pick + 1 > 60) db.exec('DELETE FROM draft_pick WHERE season = ? AND pick = ?', [season, x.pick]); else db.exec('UPDATE draft_pick SET pick = pick + 1 WHERE season = ? AND pick = ?', [season, x.pick]); }
  db.exec('INSERT OR REPLACE INTO draft_pick (season, pick, club_id, player_id, ovr, potential, age, from_club) VALUES (?,?,?,?,?,?,?,?)', [season, k, club.id, st.pid, p.ovr, p.potential_est, p.age, st.place.club]);
  st.pick = { season, pick: k, club: club.name };
  st.fame = cl(st.fame + Math.max(2, 16 - k * 0.4));
  say(db, st, 'hito', `Número ${k} del draft de la NBA: ${club.name}.`);
  lines.push(`«Con el número ${k} del draft, ${club.name} elige a… ${p.name}».`);
  if (k > 30 && d.firstOnly && st.next) { lines.push(`Segunda ronda: guardan tus derechos y sigues con ${st.next.name}.`); st.story = { title: 'Noche de draft', lines }; return null; }
  const salary = round(Math.max(600_000, 9_500_000 * Math.exp(-0.085 * (k - 1))), 10_000);
  lines.push(k <= 30 ? `Contrato de novato: cuatro temporadas a ${eurT(salary)}.` : `Contrato de segunda ronda: ${eurT(salary)} por temporada.`);
  st.story = { title: k === 1 ? '¡Número 1 del draft!' : 'Noche de draft', lines };
  return { kind: 'club', club: club.id, name: club.name, salary, until: season + (k <= 30 ? 3 : 1), role: 'Novato' };
}

/** Cierra el verano: evolución del jugador, draft si toca, y empieza la temporada en su nuevo sitio. */
export function careerNewSeason(db: Db): { season: number; events: string[] } {
  const st = need(db);
  const u = uni(db);
  if (u.phase !== 'fin') throw new Error('La temporada todavía no ha terminado.');
  const old = u.game_season;
  const bound = st.place.kind === 'club' && (st.place.back ? st.place.back.until > old : st.place.until > old);
  if (!st.next && !bound && !st.draft) throw new Error('Elige primero dónde vas a jugar.');
  return transaction(db, () => {
    const p = myRow(db, st.pid, old);
    const mpg = mpgOf(db, st);
    // Fuera del mundo mientras los demás hacen su mercado.
    db.exec('DELETE FROM contract WHERE player_id = ?', [st.pid]);
    db.exec('DELETE FROM lineup WHERE player_id = ?', [st.pid]);
    const oldClub = p.club_id;
    db.exec('UPDATE player SET retired = 9, club_id = NULL, youth = 0 WHERE id = ?', [st.pid]);
    const r = startNewSeason(db);
    const season = r.season;
    db.exec('UPDATE player SET club_id = ? WHERE id = ?', [oldClub, st.pid]);
    const rng = new Rng(mixSeed(u.seed, season * 4111 + st.pid));
    const age = p.age + 1;
    // Evolución: la mitad larga llega sola (como a los demás); el resto son los puntos que reparte el usuario.
    const a = p.attrs;
    const base = overall(a, p.pos1, p.height_cm);
    const pot = db.rows<{ potential: number }>('SELECT potential FROM player WHERE id = ?', [st.pid])[0]!.potential;
    let next = developAttrs(rng, a, age, base, pot, p.longevity, { mpg, work: 0.5 * LOAD[st.load].xp });
    next = capToPotential(a, next, p.pos1, p.height_cm, base, pot, 0);
    next = capToPotential(a, next, p.pos1, p.height_cm, base, base + 3, 0);
    const o = writeAttrs(db, st.pid, season, next, p.pos1, p.height_cm);
    if (age >= 28) db.exec('UPDATE player SET potential = MAX(?, potential - 1), potential_est = MAX(?, potential_est - 1) WHERE id = ?', [o, o, st.pid]);
    // Destino.
    let place: Place | null = null;
    st.story = null;
    if (st.draft) place = runDraft(db, st, season, rng);
    const drafted = !!place;
    if (!place) place = st.next;
    if (!place && bound) { const b = st.place.back; place = b ? { kind: 'club', club: b.club, name: b.name, salary: b.salary, until: b.until, role: '' } : { ...st.place }; }
    if (!place) {
      summerFallback(db, st, season);
      place = placeFromOffer(st.offers[0]!, season);
    }
    // Un club que ha cambiado de nombre o de liga sigue siendo el mismo.
    if (place.club) place.name = clubRow(db, place.club)?.name ?? place.name;
    const changed = place.club !== st.place.club || place.kind !== st.place.kind;
    db.exec('UPDATE player SET club_id = ? WHERE id = ?', [changed ? null : place.club, st.pid]);
    placePlayer(db, st, { ...place, back: null }, changed && !drafted ? 'libre' : null);
    db.exec('UPDATE player SET fatigue = 0, injury_games = MAX(0, injury_games - 40), injury = CASE WHEN injury_games <= 40 THEN NULL ELSE injury END, morale = MAX(morale, 62) WHERE id = ?', [st.pid]);
    if (changed) { st.trust = drafted ? 52 : 50; st.mates = 50; say(db, st, 'contrato', place.kind === 'club' ? `Firmas con ${place.name}: ${eurT(place.salary)} por temporada, hasta ${place.until}-${String(place.until + 1).slice(2)}.` : place.kind === 'ncaa' ? `Eliges la universidad: ${place.name}.` : place.kind === 'cantera' ? `Cantera de ${place.name}.` : `Instituto: ${place.name}.`); }
    if (place.club && place.kind !== 'cantera') trimRoster(db, st, season);
    // Un novato que no entraría en la rotación de la NBA empieza en la G League, con el contrato de su franquicia.
    const aff = age <= 24 ? affiliateOf(db, place.club) : null;
    if (aff) {
      const nba = allTeams(db, st.pid, season).find((t) => t.id === place!.club);
      if (nba && roleIn(nba, o, p.pos1).rank > 10) {
        const back = { club: place.club!, name: place.name, salary: place.salary, until: place.until };
        placePlayer(db, st, { ...place, club: aff.id, name: aff.name, back }, 'gleague');
        const t = `${back.name} te asigna a la G League: ${aff.name}. Subirás cuando les falte gente o ganes sitio.`;
        say(db, st, 'contrato', t);
        const s0 = st.story as MyState['story'];
        st.story = s0 ? { ...s0, lines: [...s0.lines, t] } : { title: 'A la G League', lines: [t] };
      }
    }
    st.next = null; st.draft = null; st.offers = []; st.offersKey = ''; st.event = null; st.result = null; st.games = []; st.dnp = 0; st.day = 0; st.streak = 0; st.form = 0;
    st.xp = Math.round((st.xp + 6 * ageXp(age)) * 10) / 10;
    st.goalsSeason = 0;
    st.week = weekOf(today(db));
    st.lastEvent = st.week;
    const grew = o - p.ovr;
    say(db, st, 'mejora', `Verano: ${grew > 0 ? `subes a ${o} de media (+${grew})` : grew < 0 ? `bajas a ${o} de media (${grew})` : `sigues en ${o} de media`}.`);
    setGoals(db, st);
    saveMy(db, st);
    bumpRevision(db);
    return { season, events: r.events };
  });
}
/** Filial de la G League de una franquicia de la NBA. */
function affiliateOf(db: Db, nba: number | null): { id: number; name: string } | null {
  if (nba === null) return null;
  const gl = [...gleagueAffiliates(db)].find(([, n]) => n === nba)?.[0];
  const c = gl ? clubRow(db, gl) : undefined;
  return c ? { id: c.id, name: c.name } : null;
}
function summerFallback(db: Db, st: MyState, season: number) {
  const p = myRow(db, st.pid, season);
  const t = allTeams(db, st.pid, season).filter((x) => x.comp === GLEAGUE || x.comp === 2).map((x) => ({ x, r: roleIn(x, p.ovr, p.pos1) })).sort((a, b) => b.r.minutes - a.r.minutes)[0]!;
  st.offers = [mkOffer(db, t.x, 'club', p, { salary: 75_000, years: 1, tag: 'Última puerta' })];
}
/** Si con él son más de 16, el club corta al de menos media (nunca a él). */
function trimRoster(db: Db, st: MyState, season: number) {
  const rows = db.rows<{ id: number }>('SELECT p.id FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ? WHERE p.club_id = ? AND p.retired = 0 AND p.id <> ? ORDER BY a.ovr DESC', [season, st.place.club, st.pid]);
  for (const r of rows.slice(15)) { db.exec('DELETE FROM contract WHERE player_id = ?', [r.id]); db.exec('DELETE FROM lineup WHERE player_id = ?', [r.id]); db.exec('UPDATE player SET club_id = NULL, number = NULL WHERE id = ?', [r.id]); }
}

/* ───────────── Lo que hace el usuario ───────────── */

export function decide(db: Db, option: number): { title: string; text: string } {
  const st = need(db);
  const def = st.event ? eventDef(st.event.key) : null;
  if (!def) throw new Error('No hay ninguna decisión pendiente.');
  return transaction(db, () => {
    const o = def.options(context(db, st))[option];
    if (!o) throw new Error('Opción no válida.');
    const rng = new Rng(mixSeed(uni(db).seed, st.week * 131 + option));
    const bad = o.risk && rng.chance(o.risk.p) ? o.risk : null;
    applyFx(db, st, bad ? bad.fx : o.fx);
    const text = bad ? bad.result : o.result;
    say(db, st, 'vida', `${def.title}: ${text}`);
    st.event = null;
    saveMy(db, st);
    bumpRevision(db);
    return { title: def.title, text: `${text}${fxText(bad ? bad.fx : o.fx)}` };
  });
}
/** Lo que ha cambiado, en palabras. */
export function fxText(fx: Fx): string {
  const s = (n: number) => `${n > 0 ? '+' : '−'}${String(Math.abs(n)).replace('.', ',')}`;
  const out = [fx.trust && `entrenador ${s(fx.trust)}`, fx.mates && `vestuario ${s(fx.mates)}`, fx.fame && `fama ${s(fx.fame)}`, fx.morale && `moral ${s(fx.morale)}`, fx.fatigue && (fx.fatigue > 0 ? 'más cansado' : 'más descansado'), fx.xp && `${s(fx.xp)} puntos de mejora`, fx.money && `${fx.money > 0 ? '+' : '−'}${Math.abs(fx.money).toLocaleString('es-ES')} €`, fx.injury && `baja de ${fx.injury} ${fx.injury === 1 ? 'partido' : 'partidos'}`].filter(Boolean);
  return out.length ? ` (${out.join(', ')})` : '';
}
export const isFocused = (st: Pick<MyState, 'focus'>, k: AttrKey) => st.focus !== 'todo' && BLOCK_ATTRS[st.focus].includes(k);
const NO_BUY: AttrKey[] = ['exp'];
/** Subir un atributo. La media no puede pasar del potencial. */
export function spend(db: Db, attr: AttrKey, n = 1): Res {
  const st = need(db);
  const season = uni(db).game_season;
  if (!ATTR_KEYS.includes(attr) || NO_BUY.includes(attr)) return { ok: false, message: 'La experiencia solo se gana jugando.' };
  const p = myRow(db, st.pid);
  const a = { ...p.attrs };
  let done = 0;
  let why = '';
  for (let i = 0; i < n; i++) {
    const cost = upgradeCost(a[attr], isFocused(st, attr));
    if (st.xp + 1e-6 < cost) { why = 'No te quedan puntos.'; break; }
    if (a[attr] >= 99) { why = 'Ya está al máximo.'; break; }
    const next = { ...a, [attr]: a[attr] + 1 };
    if (overall(next, p.pos1, p.height_cm) > Math.max(p.potential, p.ovr)) { why = 'Has llegado a tu techo. Una gran temporada con minutos lo puede subir.'; break; }
    a[attr]++;
    st.xp = Math.round((st.xp - cost) * 100) / 100;
    done++;
  }
  if (!done) return { ok: false, message: why };
  return transaction(db, () => {
    const o = writeAttrs(db, st.pid, season, a, p.pos1, p.height_cm);
    db.exec('UPDATE player SET potential = MAX(potential, ?), potential_est = MAX(potential_est, ?) WHERE id = ?', [o, o, st.pid]);
    checkGoals(db, st);
    saveMy(db, st);
    bumpRevision(db);
    return { ok: true, message: o > p.ovr ? `¡Subes a ${o} de media!` : 'Mejorado.' };
  });
}
/** Reparte todos los puntos en lo que más cuenta para su puesto (o en el bloque que entrena). */
function allocate(st: MyState, p: ReturnType<typeof myRow>): { a: Attrs; n: number } {
  const a = { ...p.attrs };
  const w = ovrWeights(p.pos1);
  let n = 0;
  for (let i = 0; i < 400; i++) {
    let best: AttrKey | null = null;
    let bs = 0;
    for (const k of ATTR_KEYS) {
      if (NO_BUY.includes(k) || a[k] >= 97 || !(w[k] ?? 0)) continue;
      const c = upgradeCost(a[k], isFocused(st, k));
      if (c > st.xp + 1e-6 || overall({ ...a, [k]: a[k] + 1 }, p.pos1, p.height_cm) > Math.max(p.potential, p.ovr)) continue;
      const s = (w[k]! * (st.focus === 'todo' || isFocused(st, k) ? 1.3 : 1)) / c / (1 + (a[k] - p.attrs[k]) * 0.12);
      if (s > bs) { bs = s; best = k; }
    }
    if (!best) break;
    st.xp = Math.round((st.xp - upgradeCost(a[best], isFocused(st, best))) * 100) / 100;
    a[best]++;
    n++;
  }
  return { a, n };
}
export function spendAuto(db: Db): Res {
  const st = need(db);
  const season = uni(db).game_season;
  const p = myRow(db, st.pid);
  const { a, n } = allocate(st, p);
  if (!n) return { ok: false, message: st.xp < 1 ? 'No te quedan puntos.' : 'Has llegado a tu techo. Una gran temporada con minutos lo puede subir.' };
  return transaction(db, () => {
    const o = writeAttrs(db, st.pid, season, a, p.pos1, p.height_cm);
    checkGoals(db, st);
    saveMy(db, st);
    bumpRevision(db);
    return { ok: true, message: `${n} mejoras repartidas${o > p.ovr ? `: subes a ${o} de media` : ''}.` };
  });
}
export function setPlan(db: Db, focus: MyState['focus'], load: MyState['load']): Res {
  const st = need(db);
  if (!(load in LOAD) || (focus !== 'todo' && !(focus in BLOCK_ATTRS))) return { ok: false, message: 'Plan no válido.' };
  st.focus = focus;
  st.load = load;
  saveMy(db, st);
  return { ok: true, message: 'Plan de trabajo cambiado.' };
}
/** v0.35: que los puntos se repartan solos según llegan (en el bloque del plan). */
export function setAuto(db: Db, on: boolean): Res {
  const st = need(db);
  st.auto = on;
  saveMy(db, st);
  return on && st.xp >= 1 ? spendAuto(db) : { ok: true, message: on ? 'Desde ahora se reparten solos.' : 'Los repartes tú.' };
}
export function buyGood(db: Db, key: string): Res {
  const st = need(db);
  const g = GOODS.find((x) => x.key === key);
  if (!g || st.goods.includes(key)) return { ok: false, message: 'Ya lo tienes.' };
  if (g.minFame && st.fame < g.minFame) return { ok: false, message: `Hace falta fama ${g.minFame}.` };
  const first = g.price || Math.round(g.upkeep / 12);
  if (st.money < first) return { ok: false, message: 'No te llega el dinero.' };
  if (g.price === 0 && st.money < g.upkeep / 4) return { ok: false, message: `Cuesta ${eurT(g.upkeep)} al año: espera a tener al menos tres meses pagados.` };
  // Una casa sustituye a la anterior (se vende por el 80 %).
  if (['piso', 'casa', 'mansion'].includes(key)) for (const h of ['piso', 'casa', 'mansion']) if (st.goods.includes(h)) { st.goods = st.goods.filter((x) => x !== h); st.money += Math.round(GOODS.find((x) => x.key === h)!.price * 0.8); }
  st.money -= g.price;
  st.goods.push(key);
  if (key === 'fundacion') st.fame = cl(st.fame + 8);
  if (key === 'mansion') st.fame = cl(st.fame + 3);
  if (g.group === 'casa' || g.group === 'coche') db.exec('UPDATE player SET morale = MIN(100, morale + 5) WHERE id = ?', [st.pid]);
  say(db, st, 'vida', g.price ? `Compras: ${g.label.toLowerCase()} (${eurT(g.price)}).` : `Contratas: ${g.label.toLowerCase()} (${eurT(g.upkeep)} al año).`);
  saveMy(db, st);
  return { ok: true, message: g.price ? 'Comprado.' : 'Contratado.' };
}
export function sellGood(db: Db, key: string): Res {
  const st = need(db);
  const g = GOODS.find((x) => x.key === key);
  if (!g || !st.goods.includes(key)) return { ok: false, message: 'No lo tienes.' };
  if (key === 'padres' || key === 'fundacion') return { ok: false, message: 'Eso no se vende.' };
  st.goods = st.goods.filter((x) => x !== key);
  const back = Math.round(g.price * (g.group === 'coche' ? 0.55 : g.key === 'fondo' ? 1 : 0.8));
  st.money += back;
  saveMy(db, st);
  return { ok: true, message: g.price ? `Vendido por ${eurT(back)}.` : 'Contrato terminado.' };
}
export function setAgent(db: Db, key: AgentKey): Res {
  const st = need(db);
  const a = AGENTS.find((x) => x.key === key);
  if (!a) return { ok: false, message: 'Agente no válido.' };
  if (st.agent === key) return { ok: true, message: 'Ya es tu agente.' };
  const s = uni(db).game_season;
  if ((st.cool.agente ?? 0) === s && s !== st.since) return { ok: false, message: 'Ya has cambiado de agente esta temporada.' };
  st.agent = key;
  st.cool.agente = s;
  say(db, st, 'vida', `Nuevo agente: ${a.name}.`);
  saveMy(db, st);
  return { ok: true, message: `${a.name} ya te representa.` };
}
export function clearStory(db: Db): void { const st = need(db); st.story = null; saveMy(db, st); }

/* ───────────── Avanzar ───────────── */

export type CareerStep = 'partido' | 'semana' | 'mes' | 'fin' | 'grande';
/** Un paso: avanza hasta que haya algo que ver (partido, fechas, decisión, oferta, lesión o final de temporada). */
export function careerDay(db: Db): TickOut & { over: boolean } {
  const st = need(db);
  if (st.ended) throw new Error('Tu carrera ha terminado.');
  if (st.offersKey === 'inicio') throw new Error('Elige primero dónde empiezas.');
  const r = advanceDay(db);
  return transaction(db, () => {
    const cur = getMy(db)!;
    const t = careerTick(db, cur);
    saveMy(db, cur);
    return { ...t, over: r.seasonOver };
  });
}
/** v0.35: el próximo partido, si es mañana, y si es señalado (para parar justo antes). */
export function bigTomorrow(db: Db): boolean {
  const st = getMy(db);
  if (!st || isJunior(st) || !st.place.club) return false;
  const u = uni(db);
  const g = db.rows<{ day: number; competition_id: number; stage: string; home_id: number; away_id: number }>("SELECT day, competition_id, stage, home_id, away_id FROM game WHERE season = ? AND status IN ('pendiente', 'rapido') AND (home_id = ? OR away_id = ?) ORDER BY day, id LIMIT 1", [u.game_season, st.place.club, st.place.club])[0];
  return !!g && g.day <= u.game_day + 1 && bigGame(db, st, g) !== null;
}
export function setMeta(db: Db, key: string): Res {
  const st = need(db);
  st.meta = { key, since: uni(db).game_season };
  saveMy(db, st);
  return { ok: true, message: 'Meta elegida.' };
}
export const pendingStop = (st: MyState): string | null => (st.story ? 'aviso' : st.event ? 'decision' : st.offers.some((o) => o.now) ? 'oferta' : null);

/* ───────────── Retirarse y seguir de mánager ───────────── */

export function retireMy(db: Db): Res {
  const st = need(db);
  const u = uni(db);
  const p = myRow(db, st.pid);
  if (u.phase !== 'fin') return { ok: false, message: 'Puedes retirarte al acabar la temporada.' };
  return transaction(db, () => {
    st.ended = { season: u.game_season, age: p.age };
    db.exec('DELETE FROM contract WHERE player_id = ?', [st.pid]);
    db.exec('DELETE FROM lineup WHERE player_id = ?', [st.pid]);
    db.exec('UPDATE player SET retired = 1, club_id = NULL, youth = 0 WHERE id = ?', [st.pid]);
    say(db, st, 'hito', `Te retiras a los ${p.age} años.`);
    saveMy(db, st);
    bumpRevision(db);
    return { ok: true, message: 'Gracias por todo.' };
  });
}
/** Pasar a los despachos: la partida sigue como mánager del club elegido y tu jugador queda en la historia. */
export function toManager(db: Db, clubId: number): Res {
  const st = need(db);
  if (!st.ended) return { ok: false, message: 'Primero tienes que retirarte.' };
  const c = clubRow(db, clubId);
  if (!c || (c.comp !== 1 && c.comp !== 2)) return { ok: false, message: 'Elige un club de la ACB o la Primera FEB.' };
  transaction(db, () => { setSetting(db, 'mj.viejo', JSON.stringify(st)); setSetting(db, KEY, ''); setSetting(db, 'mj.pid', ''); setSetting(db, 'mj.boost', ''); });
  chooseClub(db, clubId);
  return { ok: true, message: `Eres el nuevo mánager de ${c.name}.` };
}

/* ───────────── Consejo del agente ───────────── */

/** Qué elegiría el agente y por qué: primero crecer (minutos), luego nivel y dinero; con más edad, al revés. */
export function agentAdvice(db: Db, st: MyState): { id: string | null; text: string } {
  const p = myRow(db, st.pid);
  const list = st.offers;
  const ag = AGENTS.find((a) => a.key === st.agent)!;
  if (!list.length) {
    const mpg = mpgOf(db, st);
    const text = p.fatigue > 0.5 ? 'Te veo fundido. Baja la carga una temporada corta y vuelve a subirla.' : !isJunior(st) && mpg < 10 && p.age <= 22 ? 'Con tu edad, lo que necesitas es jugar. Si no cambia, pide una cesión.' : st.xp >= 12 ? 'Tienes puntos de mejora sin gastar: no te sirven de nada en el cajón.' : st.trust < 35 ? 'El entrenador no está contento. Cuida los entrenamientos y las próximas decisiones.' : p.age >= 30 ? 'A partir de ahora manda el cuerpo: fisio, cocinero y carga suave.' : 'Vas bien. Sigue sumando minutos y no te pongas nervioso con el dinero.';
    return { id: null, text: `${ag.name}: ${text}` };
  }
  const maxS = Math.max(1, ...list.map((o) => o.salary));
  const young = p.age <= 21;
  const score = (o: Offer) => (young ? 1.6 : p.age <= 29 ? 1 : 0.7) * Math.min(26, o.minutes) + (o.kind === 'club' ? o.level * 0.55 : o.kind === 'ncaa' ? 34 : 30) + (young ? 6 : p.age <= 29 ? 14 : 20) * (o.salary / maxS) + (o.comp === NBA ? 8 : 0);
  const best = [...list].sort((a, b) => score(b) - score(a))[0]!;
  const why = best.kind !== 'club' ? 'vas a jugar mucho y llegar más hecho' : best.minutes >= 22 ? `tendrías unos ${best.minutes} minutos y eso, a tu edad, vale más que el sueldo` : best.salary === maxS ? 'es la mejor paga y el sitio no es malo' : 'es el mejor equilibrio entre nivel, minutos y dinero';
  return { id: best.id, text: `${ag.name}: yo firmaría con ${best.name}; ${why}.` };
}

/* ───────────── Todo lo que enseña la pantalla ───────────── */

export function careerView(db: Db) {
  const st = getMy(db);
  if (!st) return null;
  const u = uni(db);
  const season = u.game_season;
  const p = myRow(db, st.pid);
  const club = st.place.club ? clubRow(db, st.place.club) ?? null : null;
  const f = seasonForm(db, st);
  const legacy = legacyOf(db, st.pid);
  const def = st.event ? eventDef(st.event.key) : null;
  const ctx = def ? context(db, st) : null;
  const next = st.place.kind === 'club' || st.place.kind === 'ncaa'
    ? db.rows<{ day: number; date: string | null; home_id: number; away_id: number; competition_id: number; stage: string; hn: string; an: string; comp: string }>("SELECT g.day, g.date, g.home_id, g.away_id, g.competition_id, g.stage, h.name AS hn, a.name AS an, k.name AS comp FROM game g JOIN club h ON h.id = g.home_id JOIN club a ON a.id = g.away_id JOIN competition k ON k.id = g.competition_id WHERE g.season = ? AND g.status IN ('pendiente', 'rapido') AND (g.home_id = ? OR g.away_id = ?) ORDER BY g.day, g.id LIMIT 1", [season, st.place.club, st.place.club])[0] ?? null
    : null;
  const team = club ? allTeams(db, st.pid, season).find((t) => t.id === club.id) : undefined;
  const role = team && !isJunior(st) ? roleIn(team, p.ovr + Math.round((st.trust - 50) / 17), p.pos1) : null;
  const awards = db.rows<{ season: number; award: string; rank: number; comp: string }>('SELECT a.season, a.award, a.rank, k.short AS comp FROM award a JOIN competition k ON k.id = a.competition_id WHERE a.player_id = ? AND (a.rank = 1 OR a.award LIKE ?) ORDER BY a.season DESC', [st.pid, 'quinteto%']).map((a) => ({ season: a.season, text: `${AWARD_TXT[a.award] ?? a.award} · ${a.comp}` }));
  const months = db.rows<{ season: number; month: string; comp: string }>('SELECT m.season, m.month, k.short AS comp FROM month_award m JOIN competition k ON k.id = m.competition_id WHERE m.player_id = ? ORDER BY m.season DESC, m.month DESC', [st.pid]).map((a) => ({ season: a.season, text: `Jugador del mes · ${a.comp}` }));
  const nt = db.rows<{ g: number; pts: number }>('SELECT COUNT(*) AS g, AVG(pts) AS pts FROM nt_box WHERE player_id = ?', [st.pid])[0];
  const totals = db.rows<{ gp: number | null; pts: number | null; reb: number | null; ast: number | null }>("SELECT SUM(gp) AS gp, SUM(pts) AS pts, SUM(orb + drb) AS reb, SUM(ast) AS ast FROM player_season_stats WHERE player_id = ? AND source = 'sim'", [st.pid])[0]!;
  const bound = st.place.kind === 'club' && (st.place.back ? st.place.back.until > season : st.place.until > season);
  const ag = AGENTS.find((a) => a.key === st.agent)!;
  return {
    pid: st.pid, name: p.name, age: p.age, pos1: p.pos1, pos2: p.pos2, ovr: p.ovr, pot: p.potential_est, height: p.height_cm, nationality: p.nationality, attrs: p.attrs, potential: Math.max(p.potential, p.ovr),
    phase: u.phase, season, day: u.game_day, date: today(db), start: st.offersKey === 'inicio', ended: st.ended,
    place: st.place, club: club ? { id: club.id, name: club.name, colors: club.colors, comp: club.comp, compName: compName(db, club.comp) } : null, role,
    meters: { trust: Math.round(st.trust), mates: Math.round(st.mates), fame: Math.round(st.fame), morale: p.morale, energy: Math.round(100 - p.fatigue * 100) },
    injury: p.injury_games > 0 ? { games: p.injury_games, text: p.injury ?? 'Lesión' } : null,
    form: f, games: isJunior(st) ? [] : recentGames(db, st, 6), junior: isJunior(st) ? [...st.junior].reverse().slice(0, 6) : [], juniors: st.juniors, dnp: st.dnp,
    next: next ? { date: next.date ?? dateOfDay(season, next.day), home: next.home_id === st.place.club, rival: next.home_id === st.place.club ? next.an : next.hn, comp: next.comp, big: bigGame(db, st, next) } : null,
    match: !!st.match, report: st.report ?? null, learn: st.learn ?? {}, legacy: { value: legacy, ...legacyLevel(legacy) }, nemesis: nemesisView(db, st, season, legacy), meta: metaView(db, st), playedByHand: st.playedByHand ?? 0,
    xp: st.xp, xpWeek: Math.round(weeklyXp(st, p, mpgOf(db, st), p.injury_games > 0) * 10) / 10, focus: st.focus, load: st.load, auto: !!st.auto,
    goals: st.goals.map((g) => ({ ...g, value: Math.round(goalValue(db, st, g, f) * 10) / 10 })),
    event: def && ctx ? { title: def.title, text: def.text(ctx), options: def.options(ctx).map((o) => ({ label: o.label, hint: o.hint, fx: fxText(o.fx), risk: o.risk ? Math.round(o.risk.p * 100) : null })) } : null,
    story: st.story, sponsor: st.sponsor, sponsorOffer: st.sponsorOffer, offers: st.offers, offersNow: st.offers.some((o) => o.now), nextPlace: st.next, bound,
    draft: { can: canDraft(db, st), declared: !!st.draft, firstOnly: st.draft?.firstOnly ?? true, work: st.draft?.work ?? 0, stock: canDraft(db, st) ? draftStock(db, st) : null, pick: st.pick },
    canAsk: st.place.kind === 'club' && (u.phase === 'fin' ? st.place.until > season : windowState(db).open), money: st.money, earned: Math.round(st.earned), goods: st.goods,
    net: { salary: st.place.kind === 'club' ? Math.round(st.place.salary * (0.62 - ag.fee)) : st.place.kind === 'cantera' ? 3_120 : 0, sponsor: st.sponsor ? Math.round(st.sponsor.perYear * 0.7) : 0, upkeep: st.goods.reduce((s, k) => s + (GOODS.find((g) => g.key === k)?.upkeep ?? 0), 0) },
    agent: st.agent, advice: agentAdvice(db, st), log: [...st.log].reverse(), awards: [...awards, ...months], nt: nt && nt.g ? { g: nt.g, pts: Math.round(nt.pts * 10) / 10 } : null,
    totals: { gp: totals.gp ?? 0, pts: totals.pts ?? 0, reb: totals.reb ?? 0, ast: totals.ast ?? 0 }, canRetire: u.phase === 'fin' && p.age >= 30, mustRetire: p.age >= 41,
  };
}
export type CareerView = NonNullable<ReturnType<typeof careerView>>;
