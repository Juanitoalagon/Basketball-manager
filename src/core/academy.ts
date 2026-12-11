/**
 * Canteras (v0.20).
 *
 * Nivel de cantera de cada club español (1-5). Es una estimación del juego a partir del presupuesto (no un dato real):
 * en la ACB, los 3 de más presupuesto 5, los 4 siguientes 4, los 6 siguientes 3 y el resto 2; fuera de la ACB, 2 si
 * está por encima de la mediana de su liga y 1 si no. Se puede mejorar (400 mil € × nivel actual).
 *
 * Categorías (como en España): cadete (15-16 años), júnior (17-18) y sub-20/vinculado (19). A los 20 hay que subirlo o
 * se marcha.
 *
 * Cada verano llegan juveniles de 15 a 17 años: en tu club 1 + mitad del nivel (redondeando arriba); en la IA, de 1 a
 * 1 + mitad del nivel. Media inicial ≈ 33 + 1,5·nivel + 3 por año por encima de 15 (+0 a 8 al azar).
 * Potencial = 50 + 2,5·nivel (+2 en la ACB) + 12·N(0,1 aprox.), entre media + 6 y 90; joyas (2 % + 1 % por nivel) +12.
 *
 * Captación internacional: las canteras de nivel 4-5 traen un 30 % de extranjeros (nivel 3: 12 %; si no, 4 %), casi
 * siempre comunitarios o asimilados (UE, FIBA Europa y Acuerdo de Cotonú, como Senegal, Mali o Nigeria).
 *
 * Jugador de formación local: como en la ACB, un comunitario o asimilado formado al menos 3 temporadas en un club
 * español entre los 14 y los 20 años cuenta como «formación» (ocupa plaza de nacional en el cupo). Los extracomunitarios
 * no (siguen siendo extracomunitarios).
 *
 * NCAA: a los 18, algunos españoles con proyección reciben beca universitaria. En la IA se marchan (12 % de los de
 * potencial 58 o más); en tu club, un 30 % de los de potencial estimado 60 o más reciben la oferta y se van el verano
 * siguiente si no los subes al primer equipo antes.
 *
 * Desarrollo: las canteras mejores forman mejor (mejora anual × 1 + 0,08·(nivel − 3)); los de 18-19 juegan en el
 * vinculado y cuentan como si jugaran unos 20 minutos por partido.
 */
import { type Db, getSetting, setSetting } from './schema';
import { type Rng } from './rng';
import { POSITIONS, generatePlayer } from './attributes';
import { cupoOf } from './names';
import { NCAA } from './leagues';

export const ACADEMY_LABEL = ['', 'Modesta', 'Correcta', 'Buena', 'Muy buena', 'De élite'];
export const academyCost = (level: number) => 400_000 * level;
export const academyDev = (level: number) => 1 + 0.08 * ((level || 2) - 3);
export const youthCategory = (age: number) => (age <= 16 ? 'Cadete' : age <= 18 ? 'Júnior' : 'Vinculado (sub-20)');
export const YOUTH_LEAVE_AGE = 20;
/** Países de captación de las canteras (comunitarios o asimilados) y algún extracomunitario. */
const INTL: [string, number][] = [['LT', 4], ['SI', 3], ['HR', 3], ['RS', 4], ['FR', 3], ['LV', 2], ['ME', 2], ['BA', 2], ['SN', 4], ['ML', 2], ['CM', 3], ['NG', 3], ['GE', 1], ['UA', 1], ['IT', 1], ['DE', 1], ['US', 1], ['DO', 1], ['BR', 1]];

export function assignAcademies(db: Db): void {
  const todo = db.rows<{ n: number }>("SELECT COUNT(*) AS n FROM club WHERE country = 'ES' AND academy = 0")[0]!.n;
  if (!todo) return;
  const acb = db.rows<{ id: number }>("SELECT id FROM club WHERE country = 'ES' AND competition_id = 1 ORDER BY budget DESC");
  acb.forEach((c, i) => db.exec('UPDATE club SET academy = ? WHERE id = ? AND academy = 0', [i < 3 ? 5 : i < 7 ? 4 : i < 13 ? 3 : 2, c.id]));
  const rest = db.rows<{ id: number; competition_id: number | null; budget: number }>("SELECT id, competition_id, budget FROM club WHERE country = 'ES' AND academy = 0");
  const byComp = new Map<number, number[]>();
  for (const r of rest) byComp.set(r.competition_id ?? 0, [...(byComp.get(r.competition_id ?? 0) ?? []), r.budget]);
  for (const r of rest) {
    const l = [...(byComp.get(r.competition_id ?? 0) ?? [])].sort((a, b) => a - b);
    const med = l[Math.floor(l.length / 2)] ?? 0;
    db.exec('UPDATE club SET academy = ? WHERE id = ?', [r.budget > med ? 2 : 1, r.id]);
  }
}

function pickIntl(rng: Rng): string {
  const t = INTL.reduce((s, [, w]) => s + w, 0);
  let x = rng.next() * t;
  for (const [n, w] of INTL) if ((x -= w) < 0) return n;
  return 'LT';
}

/** Un juvenil nuevo para la cantera de un club. */
export function newYouth(rng: Rng, opts: { level: number; tier: number; season: number; nameOf: (nat: string) => string; age?: number }) {
  const level = opts.level || 2;
  const intl = level >= 4 ? 0.3 : level === 3 ? 0.12 : 0.04;
  const nat = rng.chance(intl) ? pickIntl(rng) : 'ES';
  const age = opts.age ?? (rng.chance(0.2) ? 17 : rng.int(15, 16));
  const p = generatePlayer(rng, { pos: rng.pick(POSITIONS), quality: 33 + 1.5 * level + 3 * (age - 15) + rng.next() * 8, age, season: opts.season, nationality: nat, name: opts.nameOf(nat) });
  const g = rng.next() + rng.next() + rng.next() - 1.5;
  const gem = rng.chance(0.02 + 0.01 * level) ? 12 : 0;
  p.potential = Math.max(p.ovr + 6, Math.min(90, Math.round(50 + 2.5 * level + (opts.tier === 1 ? 2 : 0) + g * 12 + gem)));
  return p;
}

/** Jugadores de formación local: comunitarios con 3 temporadas en canteras o clubes españoles antes de los 21. */
export function applyLocalFormation(db: Db, season: number): string[] {
  const done: string[] = [];
  const rows = db.rows<{ id: number; name: string; nationality: string; club_id: number | null; youth: number }>(
    `SELECT id, name, nationality, club_id, youth FROM player WHERE retired = 0 AND youth_since IS NOT NULL AND ? - youth_since >= 3 AND ? - birth_year <= 21`,
    [season, season],
  );
  for (const r of rows) {
    if (cupoOf(r.nationality) !== 'COM') continue;
    db.exec('UPDATE player SET nationality = ? WHERE id = ?', [`${r.nationality.split('+')[0]}+NAC`, r.id]);
    done.push(r.name);
  }
  return done;
}

type NcaaOffer = { pid: number; season: number; school: string };
export const ncaaOffers = (db: Db): NcaaOffer[] => JSON.parse(getSetting(db, 'ncaa.offer') ?? '[]') as NcaaOffer[];
export const saveNcaaOffers = (db: Db, o: NcaaOffer[]) => setSetting(db, 'ncaa.offer', JSON.stringify(o));
export function ncaaSchools(db: Db): { id: number; name: string }[] {
  return db.rows<{ id: number; name: string }>('SELECT id, name FROM club WHERE competition_id = ?', [NCAA]);
}
/** Manda a un juvenil a una universidad de la NCAA (deja la cantera). */
export function sendToNcaa(db: Db, pid: number, schoolId: number): void {
  db.exec('UPDATE player SET youth = 0, club_id = ? WHERE id = ?', [schoolId, pid]);
}
