/**
 * v0.34: los 32 atributos resumidos en seis bloques con nota (A+ a F), y lo que destaca y flojea un jugador frente a los
 * de su puesto en su liga. Solo es presentación: los partidos siguen usando los atributos uno a uno.
 */
import { ATTRS, type AttrKey, ATTR_KEYS, type Attrs, POSITIONS, type Pos, ROLE_LABEL, bestRole, ovrWeights } from './attributes';
import { realSkills } from './worldscale';
import type { Db } from './schema';

export type BlockKey = 'tiro' | 'crea' | 'dentro' | 'def' | 'fis' | 'men';
export const BLOCKS: { key: BlockKey; label: string; hint: string; attrs: AttrKey[] }[] = [
  { key: 'tiro', label: 'Tiro', hint: 'De tres, de dos, libres y colocarse para recibir', attrs: ['sht3', 'sht2', 'ft', 'offb'] },
  { key: 'crea', label: 'Creación', hint: 'Bote, pase, visión, penetrar y fabricarse el tiro', attrs: ['hdl', 'pas', 'vis', 'drive', 'cre'] },
  { key: 'dentro', label: 'Juego interior', hint: 'Acabar cerca del aro, poste y rebotes', attrs: ['fin', 'post', 'oreb', 'dreb'] },
  { key: 'def', label: 'Defensa', hint: 'Fuera, dentro, ayudas, robos y tapones', attrs: ['perd', 'pnr', 'stl', 'ant', 'hlpd', 'intd', 'blk', 'intim'] },
  { key: 'fis', label: 'Físico', hint: 'Fuerza, velocidad, agilidad, salto y resistencia', attrs: ['str', 'spd', 'agi', 'jmp', 'sta'] },
  { key: 'men', label: 'Cabeza', hint: 'Experiencia, inteligencia, regularidad y finales', attrs: ['iq', 'exp', 'cons', 'clutch', 'disc', 'lead'] },
];
const OUTSIDE: AttrKey[] = ['perd', 'pnr', 'stl', 'ant'];
const INSIDE: AttrKey[] = ['intd', 'blk', 'intim', 'dreb'];
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);

/** Nota de un bloque (0-99). En defensa cuenta más su lado bueno: un pívot no tiene que robar como un base. */
export function blockScore(a: Attrs, key: BlockKey): number {
  if (key === 'def') {
    const o = mean(OUTSIDE.map((k) => a[k]));
    const i = mean(INSIDE.map((k) => a[k]));
    return Math.round(0.85 * (0.75 * Math.max(o, i) + 0.25 * Math.min(o, i)) + 0.15 * a.hlpd);
  }
  if (key === 'dentro') return Math.round(0.4 * a.fin + 0.2 * a.post + 0.2 * a.oreb + 0.2 * a.dreb);
  return Math.round(mean(BLOCKS.find((b) => b.key === key)!.attrs.map((k) => a[k])));
}
export function gradeOf(v: number): string {
  return v >= 90 ? 'A+' : v >= 82 ? 'A' : v >= 74 ? 'B' : v >= 65 ? 'C' : v >= 55 ? 'D' : v >= 45 ? 'E' : 'F';
}

const SHORT: Partial<Record<AttrKey, string>> = { spd: 'velocidad', iq: 'inteligencia de juego', hlpd: 'ayudas en defensa', pnr: 'defensa del bloqueo', offb: 'movimiento sin balón' };
export const attrWord = (k: AttrKey) => SHORT[k] ?? ATTRS.find((x) => x.key === k)!.label.toLowerCase();
const join = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} y ${xs[xs.length - 1]}`);
const PLURAL: Record<Pos, string> = { PG: 'bases', SG: 'escoltas', SF: 'aleros', PF: 'ala-pívots', C: 'pívots' };

export interface ProfileView {
  /** Con quién se compara: «los bases de su liga (Liga ACB)». */
  versus: string;
  n: number;
  blocks: { key: BlockKey; label: string; hint: string; score: number; grade: string; pct: number }[];
  /** % de los de su puesto a los que supera en cada atributo. */
  pct: Record<AttrKey, number>;
  strong: AttrKey[];
  weak: AttrKey[];
  text: string;
  /** v0.35: puesto en el mundo en cada atributo (solo entre los 100 primeros) y cuántos profesionales hay. */
  world: Partial<Record<AttrKey, number>>;
  total: number;
  /** Con qué forma de jugar sale su media, y si sus notas parten de estadísticas reales. */
  role: string;
  real: boolean;
}

/** Sin liga (libres, canteranos, retirados) se compara con la ACB. */
export function playerProfile(db: Db, id: number): ProfileView | null {
  const season = db.rows<{ s: number }>('SELECT game_season AS s FROM universe')[0]?.s;
  if (season === undefined) return null;
  const me = db.rows<Record<string, number> & { pos1: Pos; comp: number | null }>(
    'SELECT p.pos1, c.competition_id AS comp, a.* FROM player p LEFT JOIN club c ON c.id = p.club_id JOIN player_attributes a ON a.player_id = p.id AND a.season = ? WHERE p.id = ?', [season, id])[0];
  if (!me) return null;
  const comp = me.comp ?? 1;
  const name = db.rows<{ name: string }>('SELECT name FROM competition WHERE id = ?', [comp])[0]?.name ?? 'su liga';
  const rows = db.rows<Attrs & { pid: number; pos1: Pos }>(
    'SELECT p.id AS pid, p.pos1, a.* FROM player p JOIN club c ON c.id = p.club_id AND c.competition_id = ? JOIN player_attributes a ON a.player_id = p.id AND a.season = ? WHERE p.retired = 0 AND p.youth = 0 AND p.id <> ?', [comp, season, id]);
  let pool = rows.filter((r) => r.pos1 === me.pos1);
  let versus = `los ${PLURAL[me.pos1]} de su liga (${name})`;
  if (pool.length < 12) {
    const i = POSITIONS.indexOf(me.pos1);
    pool = rows.filter((r) => Math.abs(POSITIONS.indexOf(r.pos1) - i) <= 1);
    versus = `los de su puesto y los de al lado (${name})`;
  }
  const a = Object.fromEntries(ATTR_KEYS.map((k) => [k, me[k]!])) as Attrs;
  const better = (f: (x: Attrs) => number) => { const v = f(a); return pool.length ? Math.round((100 * pool.reduce((s, r) => { const o = f(r); return s + (o < v ? 1 : o === v ? 0.5 : 0); }, 0)) / pool.length) : 50; };
  const pct = Object.fromEntries(ATTR_KEYS.map((k) => [k, better((x) => x[k])])) as Record<AttrKey, number>;
  // Lo fuerte y lo flojo, entre lo que cuenta para su puesto (lo fuerte, también lo raro: un pívot que pasa).
  const w = ovrWeights(me.pos1);
  const skill = ATTR_KEYS.filter((k) => !['exp', 'lead', 'disc', 'cons', 'sta'].includes(k));
  const strong = skill.filter((k) => a[k] >= 55 && pct[k] >= 65).sort((x, y) => pct[y] + 0.2 * a[y] + 12 * Math.min(2, w[y] ?? 0) - (pct[x] + 0.2 * a[x] + 12 * Math.min(2, w[x] ?? 0))).slice(0, 3);
  const weak = skill.filter((k) => (w[k] ?? 0) > 0 && pct[k] <= 35).sort((x, y) => pct[x] - pct[y]).slice(0, 3);
  const text = `${strong.length ? `Destaca en ${join(strong.map(attrWord))}` : 'No destaca en nada frente a los de su puesto'}${weak.length ? `; flojea en ${join(weak.map(attrWord))}` : strong.length ? ', y no tiene puntos flojos para su puesto' : ''}.`;
  const sums = db.rows<Record<string, number>>(`SELECT COUNT(*) AS n, ${ATTR_KEYS.map((k) => `SUM(a.${k} > ${Number(a[k])}) AS ${k}`).join(', ')} FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ? WHERE p.retired = 0 AND p.youth = 0`, [season])[0]!;
  const world: Partial<Record<AttrKey, number>> = {};
  for (const k of ATTR_KEYS) if (k !== 'exp' && sums[k]! < 100 && a[k] >= 80) world[k] = sums[k]! + 1;
  const real = (db.rows<{ o: string; name: string }>('SELECT origin AS o, name FROM player WHERE id = ?', [id])[0]);
  return {
    world, total: sums.n!, role: ROLE_LABEL[bestRole(a, me.pos1, me.height_cm).role], real: !!real && real.o === 'real' && season <= 2028 && realSkills().has(real.name),
    versus, n: pool.length, pct, strong, weak, text,
    blocks: BLOCKS.map((b) => { const score = blockScore(a, b.key); return { key: b.key, label: b.label, hint: b.hint, score, grade: gradeOf(score), pct: better((x) => blockScore(x, b.key)) }; }),
  };
}

/**
 * v0.38: los mejores en un atributo (los profesionales de toda la partida, solo los de su puesto o solo los de una liga). Si el
 * jugador desde el que se mira no llega a la lista, va aparte con su puesto.
 */
export interface AttrTopRow { rank: number; id: number; name: string; pos1: Pos; v: number; ovr: number; age: number; club: string | null; clubId: number | null; nationality: string }
export function attrTop(db: Db, key: AttrKey | 'ovr', from: number | null, scope: 'mundo' | 'puesto' | 'liga' = 'mundo', limit = 50): { rows: AttrTopRow[]; me: AttrTopRow | null; total: number; label: string } {
  if (key !== 'ovr' && !ATTR_KEYS.includes(key)) throw new Error('Atributo desconocido');
  const season = db.rows<{ s: number }>('SELECT game_season AS s FROM universe')[0]!.s;
  const me = from ? db.rows<{ pos1: Pos; comp: number | null }>('SELECT p.pos1, c.competition_id AS comp FROM player p LEFT JOIN club c ON c.id = p.club_id WHERE p.id = ?', [from])[0] : undefined;
  const cond = scope === 'puesto' && me ? 'AND p.pos1 = ?' : scope === 'liga' && me?.comp ? 'AND c.competition_id = ?' : '';
  const arg = cond ? [scope === 'puesto' ? me!.pos1 : me!.comp!] : [];
  const rows = db.rows<Omit<AttrTopRow, 'rank'>>(
    `SELECT p.id, p.name, p.pos1, a.${key} AS v, a.ovr, ? - p.birth_year AS age, c.name AS club, p.club_id AS clubId, p.nationality FROM player p
     JOIN player_attributes a ON a.player_id = p.id AND a.season = ? LEFT JOIN club c ON c.id = p.club_id WHERE p.retired = 0 AND p.youth = 0 ${cond} ORDER BY v DESC, a.ovr DESC, p.id`,
    [season, season, ...arg]);
  let rank = 0;
  const all = rows.map((r, i) => { if (i === 0 || rows[i - 1]!.v !== r.v) rank = i + 1; return { ...r, rank }; });
  const mine = from ? all.findIndex((r) => r.id === from) : -1;
  return { rows: all.slice(0, limit), me: mine >= limit ? all[mine]! : null, total: all.length, label: key === 'ovr' ? 'Media' : ATTRS.find((x) => x.key === key)!.label };
}
