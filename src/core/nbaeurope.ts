/**
 * NBA Europe (v0.21). Liga simulada con el motor del juego (sus partidos cuentan en las estadísticas y en el cansancio).
 * No es un dato real: en la realidad el proyecto se anunció para octubre de 2027 sin franquicias adjudicadas aún. v0.23:
 * empieza en 2027-28, como el plan real (antes 2030-31); en partidas que ya pasaron de ahí, el verano siguiente.
 *
 * Lo que sí se toma de lo publicado: 16 equipos, 12 franquicias permanentes en 12 ciudades (Madrid, Barcelona, Milán,
 * Roma, Londres, Mánchester, París, Lyon, Berlín, Múnich, Atenas y Estambul) y 4 plazas por méritos cada año (vía las
 * competiciones de la FIBA y las ligas nacionales). Los candidatos de cada ciudad son los clubes que la prensa citó
 * (Real Madrid, Barça, Bayern, ASVEL, ALBA, Olimpia Milano, Paris, Panathinaikos/Olympiacos, Fenerbahçe/Efes).
 *
 * Decisión de cada candidato (el verano anterior a que empiece, una vez por partida): se queda con lo que más le conviene.
 *   ganancia = dinero de NBA Europe (12 M€ al año) ÷ su presupuesto (tope 1)
 *   probabilidad de ir = 25 % + 55 % × ganancia − 15 % si tiene licencia de EuroLeague + 3 % por cada candidato que ya
 *   haya dicho que sí (efecto arrastre); entre 5 % y 90 %.
 * v0.25: si en una ciudad hay candidatos, la franquicia es de uno de ellos (si todos dudan, el más interesado acaba
 * aceptando): no puede haber un «Madrid de NBA Europe» además del Real Madrid. Solo si no hay ningún club candidato
 * (Roma, Londres, Mánchester) o el único es el tuyo, entra un club nuevo, con nombre de club real de la ciudad (London
 * Lions, Manchester Giants, Virtus Roma) o uno inventado sin «(NBA Europe)».
 *
 * Plazas por méritos (cada temporada): campeón de la Champions (FIBA), campeón de la ACB, invitación al mejor de la
 * fase regular de la EuroLeague que no esté ya, y el mejor de las demás ligas. Si alguno ya está, pasa al siguiente.
 * Tu club decide si acepta una plaza (en «Pendiente», al acabar la temporada); la IA siempre acepta.
 *
 * Formato: liga a doble vuelta (30 jornadas, los martes y jueves de la EuroLeague), cuartos al mejor de 5 con los 8
 * primeros, Final Four (semifinal y final a partido único). Dinero: 12 M€ al año por franquicia permanente y 6 M€ por
 * plaza de méritos; premios 6 M€ al campeón y 2 M€ al finalista. Sin límite de extracomunitarios.
 */
import { type Db, getSetting, setSetting } from './schema';
import { Rng, mixSeed } from './rng';
import { generateRoster } from './generate';
import { freeNumber, insertPlayer, standings } from './season';
import { makeName, hasNamePool } from './names';
import { askSalary } from './market';

export const NBAE = 14;
export const NBAE_START = 2027;
export const NBAE_TV = { permanent: 12_000_000, merit: 6_000_000 };
/** v0.25: nombres de los clubes nuevos (sin «(NBA Europe)»): reales donde los hay, inventados si no. */
const NEW_NAMES: Record<string, { name: string; short: string; colors: [string, string, string] }> = {
  Londres: { name: 'London Lions', short: 'LDN', colors: ['#111111', '#d4af37', '#ffffff'] },
  'Mánchester': { name: 'Manchester Giants', short: 'MCR', colors: ['#0b3d91', '#ffffff', '#f2a900'] },
  Roma: { name: 'Virtus Roma', short: 'ROM', colors: ['#8b1e3f', '#f2c14e', '#ffffff'] },
  Madrid: { name: 'Madrid Capital', short: 'MCA', colors: ['#1d2b64', '#e4002b', '#ffffff'] },
  Barcelona: { name: 'Barcelona Ciutat', short: 'BCI', colors: ['#00205b', '#ffcd00', '#ffffff'] },
  'Milán': { name: 'Milano Navigli', short: 'MNV', colors: ['#004b87', '#ffffff', '#c8102e'] },
  'París': { name: 'Paris Seine', short: 'PSE', colors: ['#0a2240', '#e1000f', '#ffffff'] },
  Lyon: { name: 'Lyon Rhône', short: 'LRH', colors: ['#c8102e', '#ffffff', '#002654'] },
  'Berlín': { name: 'Berlin Spree', short: 'BSP', colors: ['#f2a900', '#111111', '#ffffff'] },
  'Múnich': { name: 'München Isar', short: 'MIS', colors: ['#0066b2', '#ffffff', '#111111'] },
  Atenas: { name: 'Athens Acropolis', short: 'ACR', colors: ['#0d5eaf', '#ffffff', '#111111'] },
  Estambul: { name: 'Istanbul Bosphorus', short: 'BOS', colors: ['#e30a17', '#ffffff', '#111111'] },
};
const CITIES: { city: string; country: string; cands: string[]; short: string }[] = [
  { city: 'Madrid', country: 'ES', cands: ['Real Madrid'], short: 'MAD' },
  { city: 'Barcelona', country: 'ES', cands: ['Barça', 'FC Barcelona'], short: 'BCN' },
  { city: 'Milán', country: 'IT', cands: ['Olimpia Milano'], short: 'MIL2' },
  { city: 'Roma', country: 'IT', cands: [], short: 'ROM' },
  { city: 'Londres', country: 'GB', cands: [], short: 'LDN' },
  { city: 'Mánchester', country: 'GB', cands: [], short: 'MCR' },
  { city: 'París', country: 'FR', cands: ['Paris Basketball'], short: 'PRS' },
  { city: 'Lyon', country: 'FR', cands: ['LDLC ASVEL'], short: 'LYO' },
  { city: 'Berlín', country: 'DE', cands: ['ALBA Berlin'], short: 'BRL' },
  { city: 'Múnich', country: 'DE', cands: ['Bayern Múnich'], short: 'MUN' },
  { city: 'Atenas', country: 'GR', cands: ['Panathinaikos', 'Olympiacos'], short: 'ATH' },
  { city: 'Estambul', country: 'TR', cands: ['Fenerbahçe', 'Anadolu Efes'], short: 'IST' },
];
const LICENSE_CLUBS = new Set(['Real Madrid', 'Barça', 'FC Barcelona', 'Olimpia Milano', 'Bayern Múnich', 'Panathinaikos', 'Olympiacos', 'Fenerbahçe', 'Anadolu Efes', 'LDLC ASVEL', 'Paris Basketball']);

type Perm = { city: string; clubId: number; existing: boolean };
const perms = (db: Db): Perm[] => JSON.parse(getSetting(db, 'nbae.perm') ?? '[]') as Perm[];

/** Clubes de NBA Europe en una temporada (permanentes y de méritos). */
export function nbaeMembers(db: Db, season: number): number[] {
  if (season < NBAE_START) return [];
  const m = getSetting(db, `nbae.members.${season}`);
  return m ? (JSON.parse(m) as number[]) : [];
}
export const isPermanent = (db: Db, clubId: number) => perms(db).some((p) => p.clubId === clubId);

/** Cada candidato decide (en cuanto llega la fecha; en partidas ya avanzadas, el primer verano). Devuelve noticias. */
export function nbaeDecide(db: Db, season: number, seed: number, userClub: number | null): string[] {
  if (season < NBAE_START || getSetting(db, 'nbae.perm')) return [];
  const rng = new Rng(mixSeed(seed, 2029_0611));
  const out: Perm[] = [];
  const ev: string[] = [];
  let yes = 0;
  for (const c of CITIES) {
    let chosen: number | null = null;
    let existing = false;
    const options: { id: number; name: string; p: number }[] = [];
    for (const name of c.cands) {
      const club = candidateClub(db, name);
      if (!club) continue;
      // Tu club decide por sí mismo (si fuese candidato): no se le mete sin preguntar.
      if (club.id === userClub) continue;
      const gain = Math.min(1, NBAE_TV.permanent / Math.max(1, club.budget || 8_000_000));
      const p = Math.max(0.05, Math.min(0.9, 0.25 + 0.55 * gain - (LICENSE_CLUBS.has(name) ? 0.15 : 0) + 0.03 * yes));
      options.push({ id: club.id, name, p });
      if (rng.chance(p)) { chosen = club.id; existing = true; yes++; ev.push(`${name} acepta una franquicia permanente de NBA Europe (${c.city}).`); break; }
      ev.push(`${name} duda y negocia con NBA Europe.`);
    }
    // v0.25: si todos dudan, el más interesado acaba aceptando (la franquicia de la ciudad es suya).
    if (chosen === null && options.length) {
      const best = options.sort((a, b) => b.p - a.p)[0]!;
      chosen = best.id;
      existing = true;
      yes++;
      ev.push(`${best.name} acaba aceptando la franquicia de ${c.city} tras negociar.`);
    }
    if (chosen === null) {
      chosen = newFranchise(db, c, season, rng);
      ev.push(`NBA Europe da la plaza de ${c.city} a un club nuevo: ${NEW_NAMES[c.city]?.name ?? c.city}.`);
    }
    out.push({ city: c.city, clubId: chosen, existing });
  }
  setSetting(db, 'nbae.perm', JSON.stringify(out));
  return [`🌍 NBA Europe arranca esta temporada (${season}-${String(season + 1).slice(2)}) con 16 equipos: 12 permanentes y 4 por méritos.`, ...ev];
}

function candidateClub(db: Db, name: string) {
  const short = name === 'Real Madrid' ? 'RMA' : name.startsWith('Barça') || name === 'FC Barcelona' ? 'FCB' : null;
  return db.rows<{ id: number; budget: number }>("SELECT id, budget FROM club WHERE name = ? OR (country = 'ES' AND short = ?)", [name, short ?? '-'])[0] ?? null;
}

function newFranchise(db: Db, c: (typeof CITIES)[number], season: number, rng: Rng): number {
  const id = Number(db.rows<{ m: number }>('SELECT MAX(id) AS m FROM club')[0]!.m) + 1;
  const nn = NEW_NAMES[c.city] ?? { name: c.city, short: c.short, colors: ['#0b2a6b', '#ffffff', '#c8102e'] as [string, string, string] };
  db.exec('INSERT INTO club (id, name, short, city, country, reputation, budget, competition_id, cash, colors, facilities, scouting, training) VALUES (?,?,?,?,?,?,?,NULL,?,?,?,?,?)', [
    id, nn.name, nn.short, c.city, c.country, 72, 20_000_000, 5_000_000, JSON.stringify(nn.colors), 5, 4, '{"focus":"equilibrado","intensity":"normal"}',
  ]);
  const used = new Set(db.rows<{ name: string }>('SELECT name FROM player').map((p) => p.name));
  const nums = new Set<number>();
  const roster = generateRoster(rng, { tier: 1, season, strength: 5, used });
  const local = hasNamePool(c.country) ? c.country : null;
  for (const p of roster) {
    if (local && rng.chance(0.4)) { used.delete(p.name); p.nationality = local; p.name = makeName(rng, local, used); }
    const pid = insertPlayer(db, p, id, freeNumber(rng, nums), season);
    db.exec('INSERT OR REPLACE INTO contract (player_id, club_id, salary, until) VALUES (?,?,?,?)', [pid, id, askSalary({ ovr: p.ovr, age: season - p.birthYear, potential_est: p.potentialEst, morale: 70 }), season + rng.int(1, 3)]);
  }
  return id;
}

/** Plazas por méritos para `next` con los resultados de `season`. */
export function meritCandidates(db: Db, season: number): { clubId: number; why: string }[] {
  const perm = new Set(perms(db).map((p) => p.clubId));
  const out: { clubId: number; why: string }[] = [];
  const add = (id: number | null | undefined, why: string) => { if (id && !perm.has(id) && !out.some((x) => x.clubId === id)) out.push({ clubId: id, why }); };
  const champ = (comp: number) => db.rows<{ c: number | null }>('SELECT champion_id AS c FROM season_result WHERE season = ? AND competition_id = ?', [season, comp])[0]?.c;
  add(champ(6), 'campeón de la Champions (FIBA)');
  add(champ(1), 'campeón de la ACB');
  const el = db.rows<{ club_id: number }>("SELECT club_id FROM comp_group WHERE season = ? AND competition_id = 4", [season]).map((r) => r.club_id);
  if (el.length) {
    const t = db.rows<{ id: number; w: number }>(
      `SELECT c.id, SUM(CASE WHEN (g.home_id = c.id AND g.home_pts > g.away_pts) OR (g.away_id = c.id AND g.away_pts > g.home_pts) THEN 1 ELSE 0 END) AS w
       FROM club c JOIN game g ON g.season = ? AND g.competition_id = 4 AND g.stage = 'grupos' AND (g.home_id = c.id OR g.away_id = c.id) WHERE c.id IN (${el.join(',')}) GROUP BY c.id ORDER BY w DESC`,
      [season],
    );
    for (const r of t) { if (out.length >= 3) break; if (!perm.has(r.id) && !out.some((x) => x.clubId === r.id)) { add(r.id, 'invitación por la EuroLeague'); break; } }
  }
  for (const comp of [10, 11, 8, 7, 9]) { if (out.length >= 4) break; add(standings(db, season, comp)[0]?.club_id, 'campeón de su liga'); }
  for (const r of standings(db, season, 1)) { if (out.length >= 4) break; add(r.club_id, 'por su puesto en la ACB'); }
  return out.slice(0, 4);
}

/** Al empezar cada temporada desde que arranca: miembros (12 + 4). Tu club entra solo si aceptó. */
export function nbaeSetup(db: Db, season: number, userClub: number | null): string[] {
  if (season < NBAE_START || getSetting(db, `nbae.members.${season}`)) return [];
  const p = perms(db);
  if (!p.length) return [];
  const accepted = getSetting(db, `nbae.accept.${season}`) === '1';
  const merit = meritCandidates(db, season - 1).filter((m) => m.clubId !== userClub || accepted).slice(0, 4);
  const ids = [...p.map((x) => x.clubId), ...merit.map((m) => m.clubId)];
  setSetting(db, `nbae.members.${season}`, JSON.stringify(ids));
  const names = new Map(db.rows<{ id: number; name: string }>(`SELECT id, name FROM club WHERE id IN (${ids.join(',')})`).map((c) => [c.id, c.name]));
  return [`🌍 NBA Europe ${season}-${String(season + 1).slice(2)}: por méritos entran ${merit.map((m) => `${names.get(m.clubId)} (${m.why})`).join(', ')}.`];
}

/** ¿Le ofrecen a tu club una plaza para la temporada que viene? (se ve al acabar la temporada) */
export function nbaeOffer(db: Db, clubId: number, season: number): { why: string } | null {
  if (season + 1 < NBAE_START || isPermanent(db, clubId)) return null;
  const m = meritCandidates(db, season).find((x) => x.clubId === clubId);
  return m ? { why: m.why } : null;
}
export function answerNbae(db: Db, clubId: number, accept: boolean): { ok: boolean; message: string } {
  const u = db.rows<{ s: number; phase: string }>('SELECT game_season AS s, phase FROM universe')[0]!;
  if (u.phase !== 'fin' || !nbaeOffer(db, clubId, u.s)) return { ok: false, message: 'Ahora no tienes una plaza de NBA Europe.' };
  setSetting(db, `nbae.accept.${u.s + 1}`, accept ? '1' : '0');
  return { ok: true, message: accept ? 'Jugarás NBA Europe la temporada que viene (12 equipos permanentes y 4 por méritos).' : 'Rechazas la plaza de NBA Europe.' };
}

/**
 * v0.25: arreglos en partidas ya empezadas (una vez): los clubes nuevos pierden el «(NBA Europe)» y toman su nombre
 * (London Lions, Manchester Giants, Virtus Roma…); y donde se creó un club nuevo habiendo candidatos de la ciudad
 * (p. ej. «Madrid (NBA Europe)» con el Real Madrid), la franquicia pasa al candidato el verano siguiente.
 */
export function nbaeFixups(db: Db): void {
  if (getSetting(db, 'datafix.v025nbae')) return;
  setSetting(db, 'datafix.v025nbae', '1');
  const p = perms(db);
  if (!p.length) return;
  for (const x of p) {
    const c = CITIES.find((k) => k.city === x.city);
    const nn = NEW_NAMES[x.city];
    if (!c || !nn) continue;
    const club = db.rows<{ name: string }>('SELECT name FROM club WHERE id = ?', [x.clubId])[0];
    if (club && club.name.endsWith('(NBA Europe)')) db.exec('UPDATE club SET name = ?, short = ?, colors = ? WHERE id = ?', [nn.name, nn.short, JSON.stringify(nn.colors), x.clubId]);
  }
  // La plaza pasa al candidato de la ciudad (si lo hay y no es tu club): se aplica al empezar la temporada siguiente.
  const user = db.rows<{ u: number | null }>('SELECT user_club_id AS u FROM universe')[0]?.u ?? null;
  let changed = false;
  for (const x of p) {
    const c = CITIES.find((k) => k.city === x.city);
    const cands = (c?.cands ?? []).map((n) => candidateClub(db, n));
    if (cands.some((k) => k?.id === x.clubId)) continue; // la plaza ya es de un club de la ciudad
    const cand = cands.find((k) => k && k.id !== user);
    if (!cand) continue;
    setSetting(db, `nbae.handover.${x.clubId}`, String(cand.id));
    changed = true;
  }
  if (changed) setSetting(db, 'nbae.handoverPending', '1');
}

/**
 * v0.25: traspaso de la plaza al empezar la temporada: el candidato entra en NBA Europe y el club que se creó de más
 * desaparece de las competiciones (sus jugadores quedan libres).
 */
export function nbaeHandover(db: Db): string[] {
  if (getSetting(db, 'nbae.handoverPending') !== '1') return [];
  setSetting(db, 'nbae.handoverPending', '0');
  const p = perms(db);
  const ev: string[] = [];
  for (const x of p) {
    const to = Number(getSetting(db, `nbae.handover.${x.clubId}`) ?? '0');
    if (!to) continue;
    const from = x.clubId;
    const names = db.rows<{ id: number; name: string }>('SELECT id, name FROM club WHERE id IN (?, ?)', [from, to]);
    x.clubId = to;
    x.existing = true;
    db.exec('DELETE FROM contract WHERE club_id = ?', [from]);
    db.exec('UPDATE player SET club_id = NULL WHERE club_id = ?', [from]);
    db.exec('UPDATE club SET competition_id = NULL WHERE id = ?', [from]);
    ev.push(`NBA Europe: la plaza de ${x.city} pasa a ${names.find((n) => n.id === to)?.name ?? '¿?'}; ${names.find((n) => n.id === from)?.name ?? 'el club nuevo'} desaparece y sus jugadores quedan libres.`);
  }
  setSetting(db, 'nbae.perm', JSON.stringify(p));
  return ev;
}
