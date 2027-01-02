/**
 * Ligas nacionales de otros países (v0.9): Francia, Italia, Alemania, Turquía, Grecia, NBA y NCAA.
 *
 * Se juegan con «simulación rápida»: no hay jugada a jugada, solo el resultado (según el nivel de cada
 * equipo, el factor cancha y algo de azar) y unas estadísticas de temporada repartidas entre los jugadores
 * según sus minutos y sus atributos. Cuesta una fracción de milisegundo por partido y ocupa una fila.
 *
 * Los clubes llevan nombres públicos; las plantillas son inventadas. Los partidos se guardan en la tabla
 * game con estado 'rapido' hasta que se simulan (así nunca se confunden con los partidos completos, que
 * van con estado 'pendiente') y con su propia fecha (columna date).
 */
import { addDelta, myPatch } from './mypatch';
import { ATTR_KEYS, type Attrs, type NewPlayer, POSITIONS, type Pos, generatePlayer } from './attributes';
import { generateRoster } from './generate';
import { BOX_FIELDS } from './engine';
import { makeName } from './names';
import { Rng, mixSeed } from './rng';
import { type Db, getSetting, myBoost, myId, setSetting } from './schema';
import { dateOfDay, seasonCalendar } from './calendar';
import { freeNumber, getUniverse, insertPlayer, roundRobin, standings } from './season';
import { creditGate } from './finance';
import { coachBoost } from './coaches';

export const NBA = 12;
export const NCAA = 13;
/** v0.26: la liga de desarrollo de la NBA, con un equipo afiliado a cada franquicia. */
export const GLEAGUE = 15;

interface ClubSeed { name: string; short: string; city: string; strength: number; colors: [string, string, string] }
export interface LeagueDef {
  id: number; name: string; short: string; country: string;
  /** Equipos que juegan los playoffs y partidos de cada ronda (mejor de N). */
  po: number; bestOf: number[];
  /** Puntos medios por equipo y minutos totales de equipo por partido. */
  pts: number; minutes: number; home: number;
  /** Plantilla: nacionalidad local (fracción) y nivel base (sobre la primera división, 61 de media). */
  local: number;
  /** Fechas de la fase regular: 'sabados' (como la ACB, para no chocar con Europa) o 'libre'. */
  dates: 'sabados' | 'libre';
  clubs: ClubSeed[];
}

const C = (name: string, short: string, city: string, strength: number, c1: string, c2 = '#ffffff', c3 = '#111111'): ClubSeed => ({ name, short, city, strength, colors: [c1, c2, c3] });

/** Los clubes extranjeros que ya juegan en Europa entran en la liga de su país; aquí, los que faltan. */
export const LEAGUES: LeagueDef[] = [
  {
    id: 7, name: 'Betclic ÉLITE (Francia)', short: 'FRA', country: 'FR', po: 8, bestOf: [3, 5, 5], pts: 82, minutes: 200, home: 3, local: 0.5, dates: 'sabados',
    clubs: [
      C('LDLC ASVEL', 'ASV', 'Villeurbanne', 2, '#0b2a6b', '#c8102e'), C('Cholet Basket', 'CHO', 'Cholet', -3, '#c8102e'),
      C('SIG Strasbourg', 'SIG', 'Estrasburgo', -2, '#c8102e', '#111111'), C('JDA Dijon', 'DIJ', 'Dijon', -2, '#c8102e', '#111111'),
      C('Limoges CSP', 'LIM', 'Limoges', -3, '#0b7a3e'), C('JL Bourg', 'JLB', 'Bourg-en-Bresse', -2, '#c8102e', '#ffffff'),
      C('BCM Gravelines-Dunkerque', 'BCM', 'Gravelines', -4, '#0b2a6b', '#f6d200'), C('Saint-Quentin Basket', 'SQB', 'Saint-Quentin', -4, '#0b2a6b'),
      C('Élan Chalon', 'ELC', 'Chalon-sur-Saône', -4, '#c8102e', '#0b2a6b'), C('ESSM Le Portel', 'ESS', 'Le Portel', -5, '#e30613'),
      C('Metropolitans 92', 'M92', 'Boulogne-Levallois', -3, '#111111', '#7ec8f2'), C('SLUC Nancy', 'SLU', 'Nancy', -5, '#0b7a3e', '#c8102e'),
    ],
  },
  {
    id: 8, name: 'Serie A (Italia)', short: 'ITA', country: 'IT', po: 8, bestOf: [5, 5, 7], pts: 81, minutes: 200, home: 3, local: 0.5, dates: 'sabados',
    clubs: [
      C('Germani Brescia', 'BRS', 'Brescia', -1, '#0b2a6b'), C('Derthona Tortona', 'DER', 'Tortona', -2, '#0b2a6b', '#7ec8f2'),
      C('Napoli Basket', 'NAP', 'Nápoles', -4, '#4fa3e0'), C('Pallacanestro Reggiana', 'REG', 'Reggio Emilia', -3, '#7a1f2b'),
      C('Pallacanestro Trieste', 'TRI', 'Trieste', -3, '#c8102e'), C('Nutribullet Treviso', 'TRV', 'Treviso', -4, '#0b7a3e'),
      C('Pallacanestro Varese', 'VAR', 'Varese', -4, '#c8102e', '#ffffff'), C('Vanoli Cremona', 'CRM', 'Cremona', -5, '#0b2a6b', '#c8102e'),
      C('Estra Pistoia', 'PIS', 'Pistoia', -5, '#c8102e'), C('Givova Scafati', 'SCA', 'Scafati', -5, '#111111', '#f6d200'),
      C('Trapani Shark', 'TRA', 'Trapani', -2, '#c8102e', '#111111'),
    ],
  },
  {
    id: 9, name: 'BBL (Alemania)', short: 'GER', country: 'DE', po: 8, bestOf: [5, 5, 5], pts: 84, minutes: 200, home: 3, local: 0.5, dates: 'sabados',
    clubs: [
      C('ALBA Berlin', 'BER', 'Berlín', 1, '#f6d200', '#0b2a6b'), C('Telekom Baskets Bonn', 'BON', 'Bonn', -2, '#e20074', '#ffffff'),
      C('EWE Baskets Oldenburg', 'OLD', 'Oldemburgo', -3, '#0b2a6b', '#ffffff'), C('Bamberg Baskets', 'BMB', 'Bamberg', -3, '#0b2a6b', '#ffffff'),
      C('MHP Riesen Ludwigsburg', 'LUD', 'Ludwigsburgo', -3, '#f47b20', '#111111'), C('Würzburg Baskets', 'WUR', 'Wurzburgo', -2, '#0b2a6b', '#7ec8f2'),
      C('BG Göttingen', 'GOT', 'Gotinga', -5, '#7a1f6b'), C('Basketball Löwen Braunschweig', 'BRA', 'Brunswick', -5, '#c8102e', '#f6d200'),
      C('MLP Academics Heidelberg', 'HEI', 'Heidelberg', -5, '#0b2a6b', '#c8102e'), C('Rasta Vechta', 'VEC', 'Vechta', -4, '#f6d200', '#111111'),
      C('Syntainics MBC', 'MBC', 'Weißenfels', -5, '#0b7a3e', '#ffffff'), C('Rostock Seawolves', 'ROS', 'Rostock', -4, '#0b2a6b', '#7ec8f2'),
      C('Skyliners Frankfurt', 'FRK', 'Fráncfort', -5, '#111111', '#7ec8f2'), C('medi Bayreuth', 'BYR', 'Bayreuth', -6, '#f6d200', '#0b2a6b'),
    ],
  },
  {
    id: 10, name: 'Süper Lig (Turquía)', short: 'TUR', country: 'TR', po: 8, bestOf: [3, 5, 7], pts: 82, minutes: 200, home: 3, local: 0.5, dates: 'sabados',
    clubs: [
      C('Beşiktaş', 'BJK', 'Estambul', 0, '#111111', '#ffffff'), C('Darüşşafaka', 'DAR', 'Estambul', -3, '#f6d200', '#0b2a6b'),
      C('Bursaspor', 'BSP', 'Bursa', -3, '#0b7a3e', '#ffffff'), C('Manisa Basket', 'MNS', 'Manisa', -3, '#0b2a6b', '#c8102e'),
      C('Aliağa Petkimspor', 'PET', 'Esmirna', -4, '#0b2a6b', '#7ec8f2'), C('Büyükçekmece', 'BUY', 'Estambul', -5, '#c8102e'),
      C('Mersin MSK', 'MER', 'Mersin', -4, '#0b2a6b', '#ffffff'), C('Merkezefendi', 'MRK', 'Denizli', -5, '#0b2a6b', '#f6d200'),
      C('Esenler Erokspor', 'ESE', 'Estambul', -5, '#f47b20', '#111111'),
    ],
  },
  {
    id: 11, name: 'Basket League (Grecia)', short: 'GRE', country: 'GR', po: 8, bestOf: [3, 3, 5], pts: 79, minutes: 200, home: 3, local: 0.55, dates: 'sabados',
    clubs: [
      C('PAOK', 'PAK', 'Salónica', -2, '#111111', '#ffffff'), C('Aris', 'ARS', 'Salónica', -2, '#f6d200', '#111111'),
      C('Promitheas Patras', 'PRO', 'Patras', -4, '#0b2a6b', '#f6d200'), C('Kolossos Rodou', 'KOL', 'Rodas', -5, '#c8102e', '#0b2a6b'),
      C('Lavrio', 'LAV', 'Laurión', -5, '#f6d200', '#0b2a6b'), C('Maroussi', 'MRS', 'Maroussi', -6, '#0b2a6b', '#ffffff'),
      C('Karditsa', 'KAR', 'Karditsa', -6, '#0b7a3e', '#ffffff'), C('Panionios', 'PNI', 'Atenas', -6, '#c8102e', '#0b2a6b'),
    ],
  },
  {
    id: NBA, name: 'NBA', short: 'NBA', country: 'US', po: 16, bestOf: [7, 7, 7, 7], pts: 113, minutes: 240, home: 2.5, local: 0.72, dates: 'libre',
    clubs: [
      C('Atlanta Hawks', 'ATL', 'Atlanta', 14, '#e03a3e', '#c1d32f'), C('Boston Celtics', 'BOS', 'Boston', 17, '#007a33', '#ffffff'),
      C('Brooklyn Nets', 'BKN', 'Nueva York', 12, '#111111', '#ffffff'), C('Charlotte Hornets', 'CHA', 'Charlotte', 13, '#1d1160', '#00788c'),
      C('Chicago Bulls', 'CHI', 'Chicago', 14, '#ce1141', '#111111'), C('Cleveland Cavaliers', 'CLE', 'Cleveland', 16, '#860038', '#fdbb30'),
      C('Dallas Mavericks', 'DAL', 'Dallas', 15, '#00538c', '#b8c4ca'), C('Denver Nuggets', 'DEN', 'Denver', 16, '#0e2240', '#fec524'),
      C('Detroit Pistons', 'DET', 'Detroit', 14, '#c8102e', '#1d42ba'), C('Golden State Warriors', 'GSW', 'San Francisco', 15, '#1d428a', '#ffc72c'),
      C('Houston Rockets', 'HOU', 'Houston', 16, '#ce1141', '#ffffff'), C('Indiana Pacers', 'IND', 'Indianápolis', 15, '#002d62', '#fdbb30'),
      C('Los Angeles Clippers', 'LAC', 'Los Ángeles', 15, '#c8102e', '#1d428a'), C('Los Angeles Lakers', 'LAL', 'Los Ángeles', 15, '#552583', '#fdb927'),
      C('Memphis Grizzlies', 'MEM', 'Memphis', 14, '#5d76a9', '#12173f'), C('Miami Heat', 'MIA', 'Miami', 14, '#98002e', '#f9a01b'),
      C('Milwaukee Bucks', 'MKE', 'Milwaukee', 15, '#00471b', '#eee1c6'), C('Minnesota Timberwolves', 'MIN', 'Minneapolis', 16, '#0c2340', '#78be20'),
      C('New Orleans Pelicans', 'NOP', 'Nueva Orleans', 13, '#0c2340', '#c8102e'), C('New York Knicks', 'NYK', 'Nueva York', 16, '#006bb6', '#f58426'),
      C('Oklahoma City Thunder', 'OKC', 'Oklahoma City', 17, '#007ac1', '#ef3b24'), C('Orlando Magic', 'ORL', 'Orlando', 15, '#0077c0', '#c4ced4'),
      C('Philadelphia 76ers', 'PHI', 'Filadelfia', 14, '#006bb6', '#ed174c'), C('Phoenix Suns', 'PHX', 'Phoenix', 14, '#1d1160', '#e56020'),
      C('Portland Trail Blazers', 'POR', 'Portland', 13, '#e03a3e', '#111111'), C('Sacramento Kings', 'SAC', 'Sacramento', 13, '#5a2d81', '#63727a'),
      C('San Antonio Spurs', 'SPU', 'San Antonio', 14, '#111111', '#c4ced4'), C('Toronto Raptors', 'TOR', 'Toronto', 13, '#ce1141', '#111111'),
      C('Utah Jazz', 'UTA', 'Salt Lake City', 12, '#002b5c', '#f9a01b'), C('Washington Wizards', 'WAS', 'Washington', 12, '#002b5c', '#e31837'),
    ],
  },
  {
    id: NCAA, name: 'NCAA', short: 'NCAA', country: 'US', po: 8, bestOf: [1, 1, 1], pts: 72, minutes: 200, home: 3.5, local: 0.5, dates: 'libre',
    clubs: [
      C('Duke', 'DUK', 'Durham', 6, '#003087'), C('Kentucky', 'KEN', 'Lexington', 5, '#0033a0'),
      C('North Carolina', 'UNC', 'Chapel Hill', 5, '#7bafd4', '#ffffff', '#13294b'), C('Kansas', 'KAN', 'Lawrence', 5, '#0051ba', '#e8000d'),
      C('UCLA', 'UCL', 'Los Ángeles', 4, '#2d68c4', '#f2a900'), C('Gonzaga', 'GON', 'Spokane', 4, '#002967', '#c8102e'),
      C('UConn', 'UCO', 'Storrs', 5, '#000e2f', '#ffffff'), C('Villanova', 'VIL', 'Villanova', 3, '#00205b', '#13b5ea'),
      C('Michigan State', 'MSU', 'East Lansing', 3, '#18453b'), C('Arizona', 'ARI', 'Tucson', 4, '#cc0033', '#003366'),
      C('Houston', 'UHO', 'Houston', 4, '#c8102e'), C('Purdue', 'PUR', 'West Lafayette', 3, '#111111', '#cfb991'),
      C('Indiana', 'IND2', 'Bloomington', 2, '#990000'), C('Syracuse', 'SYR', 'Syracuse', 2, '#f76900', '#000e54'),
      C('Louisville', 'LOU', 'Louisville', 2, '#ad0000', '#111111'), C('Texas', 'TEX', 'Austin', 3, '#bf5700'),
      // v0.27: universidades de las grandes promesas del draft de 2027 y de españoles.
      C('Illinois', 'ILL', 'Champaign', 3, '#e84a27', '#13294b'), C('BYU', 'BYU', 'Provo', 2, '#002e5d'), C('Arkansas', 'ARK', 'Fayetteville', 2, '#9d2235'),
      C('Alabama', 'ALA', 'Tuscaloosa', 2, '#9e1b32'), C('USC', 'USC', 'Los Angeles', 1, '#990000', '#ffc72c'), C('Utah', 'UTH', 'Salt Lake City', 0, '#cc0000'),
      C('Davidson', 'DAV', 'Davidson', -1, '#c8102e', '#000000'), C('Florida', 'FLA', 'Gainesville', 3, '#0021a5', '#fa4616'),
      // v0.32: las 8 que faltaban del paquete de 32 universidades.
      C('LSU', 'LSU', 'Baton Rouge', 4, '#461d7c', '#fdd023'), C('Vanderbilt', 'VAN', 'Nashville', 3, '#111111', '#cfae70'),
      C('Virginia', 'UVA', 'Charlottesville', 3, '#232d4b', '#f84c1e'), C("St. John's", 'SJU', 'Nueva York', 3, '#d41b2c', '#ffffff'),
      C('Texas Tech', 'TTU', 'Lubbock', 3, '#cc0000', '#111111'), C('Tennessee', 'TNV', 'Knoxville', 3, '#ff8200', '#ffffff'),
      C('Miami (FL)', 'MIF', 'Coral Gables', 1, '#005030', '#f47321'), C('Utah State', 'USU', 'Logan', 1, '#0f2439', '#ffffff'),
    ],
  },
  {
    id: GLEAGUE, name: 'NBA G League', short: 'GL', country: 'US', po: 8, bestOf: [1, 1, 3], pts: 114, minutes: 240, home: 2, local: 0.85, dates: 'libre',
    clubs: [
      C('College Park Skyhawks', 'CPS', 'College Park', 0, '#e03a3e', '#111111'), C('Maine Celtics', 'MAI', 'Portland (Maine)', 1, '#007a33'),
      C('Long Island Nets', 'LIN', 'Uniondale', 0, '#111111', '#ffffff'), C('Greensboro Swarm', 'GBO', 'Greensboro', 0, '#1d1160', '#00788c'),
      C('Windy City Bulls', 'WCB', 'Hoffman Estates', 0, '#ce1141', '#111111'), C('Cleveland Charge', 'CCH', 'Cleveland', 1, '#860038', '#fdbb30'),
      C('Texas Legends', 'TXL', 'Frisco', 0, '#00538c', '#b8c4ca'), C('Grand Rapids Gold', 'GRG', 'Grand Rapids', 0, '#0e2240', '#fec524'),
      C('Motor City Cruise', 'MCC', 'Detroit', 0, '#c8102e', '#1d42ba'), C('Santa Cruz Warriors', 'SCW', 'Santa Cruz', 1, '#1d428a', '#ffc72c'),
      C('Rio Grande Valley Vipers', 'RGV', 'Edinburg', 1, '#ce1141', '#ffffff'), C('Noblesville Boom', 'NOB', 'Noblesville', 0, '#002d62', '#fdbb30'),
      C('San Diego Clippers', 'SDC', 'San Diego', 0, '#c8102e', '#1d428a'), C('Coachella Valley Lakers', 'CVL', 'Palm Desert', 1, '#552583', '#fdb927'),
      C('Memphis Hustle', 'MHU', 'Southaven', 0, '#5d76a9', '#12173f'), C('Sioux Falls Skyforce', 'SFS', 'Sioux Falls', 1, '#98002e', '#f9a01b'),
      C('Wisconsin Herd', 'WIH', 'Oshkosh', 0, '#00471b', '#eee1c6'), C('Iowa Wolves', 'IAW', 'Des Moines', 0, '#0c2340', '#78be20'),
      C('Laketown Squadron', 'LKT', 'Kenner', 0, '#0c2340', '#c8102e'), C('Westchester Knicks', 'WKN', 'White Plains', 1, '#006bb6', '#f58426'),
      C('Oklahoma City Blue', 'OKB', 'Oklahoma City', 1, '#007ac1', '#ef3b24'), C('Osceola Magic', 'OSC', 'Kissimmee', 1, '#0077c0', '#c4ced4'),
      C('Delaware Blue Coats', 'DBC', 'Wilmington', 0, '#006bb6', '#ed174c'), C('Valley Suns', 'VSU', 'Phoenix', 0, '#1d1160', '#e56020'),
      C('Rip City Remix', 'RCR', 'Portland', 0, '#e03a3e', '#111111'), C('Stockton Kings', 'STK', 'Stockton', 1, '#5a2d81', '#63727a'),
      C('Austin Spurs', 'AUS', 'Austin', 1, '#111111', '#c4ced4'), C('Raptors 905', 'R90', 'Mississauga', 1, '#ce1141', '#111111'),
      C('Salt Lake City Stars', 'SLC', 'Salt Lake City', 0, '#002b5c', '#f9a01b'), C('Capital City Go-Go', 'CGG', 'Washington', 0, '#002b5c', '#e31837'),
      // v0.32: los Capitanes no tienen franquicia NBA.
      C('Mexico City Capitanes', 'MXC', 'Ciudad de México', 0, '#111111', '#c8102e'),
    ],
  },
];
/** v0.26: afiliación G League → NBA (mismo orden que los equipos NBA de arriba). */
export const GL_AFFILIATE: Record<string, string> = {
  CPS: 'ATL', MAI: 'BOS', LIN: 'BKN', GBO: 'CHA', WCB: 'CHI', CCH: 'CLE', TXL: 'DAL', GRG: 'DEN', MCC: 'DET', SCW: 'GSW',
  RGV: 'HOU', NOB: 'IND', SDC: 'LAC', CVL: 'LAL', MHU: 'MEM', SFS: 'MIA', WIH: 'MKE', IAW: 'MIN', LKT: 'NOP', WKN: 'NYK',
  OKB: 'OKC', OSC: 'ORL', DBC: 'PHI', VSU: 'PHX', RCR: 'POR', STK: 'SAC', AUS: 'SPU', R90: 'TOR', SLC: 'UTA', CGG: 'WAS',
};
export const LEAGUE_BY_ID = new Map(LEAGUES.map((l) => [l.id, l]));
/** Equipos que juegan los playoffs en cada liga extranjera (para la clasificación). */
export const isFastComp = (comp: number | null | undefined) => comp !== null && comp !== undefined && LEAGUE_BY_ID.has(comp);
export const FAST_COMPS = LEAGUES.map((l) => l.id);
export const NCAA_MSG = 'Juega en la NCAA: no hay traspaso ni cesión posible. Puedes ofrecerle un contrato para la temporada que viene en Mercado › Próxima temporada (en pretemporada deja la universidad y se incorpora ya).';

/** Universitarios: no tienen contrato ni se pueden fichar hasta que acaban. */
export function isNcaaClub(db: Db, clubId: number | null): boolean {
  if (clubId === null) return false;
  return db.rows<{ c: number | null }>('SELECT competition_id AS c FROM club WHERE id = ?', [clubId])[0]?.c === NCAA;
}

const INTL = ['FR', 'RS', 'LT', 'AR', 'SN', 'NG', 'CA', 'DE', 'IT', 'GR', 'TR', 'SI', 'HR', 'BR', 'ME', 'ES', 'ES', 'ES'];

/** Universitarios de 18 a 22 años: los mayores, mejores; potencial alto (los de 18-19 crecen mucho). */
function ncaaPlayer(rng: Rng, pos: Pos, age: number, strength: number, season: number, used: Set<string>): NewPlayer {
  const nat = rng.chance(0.5) ? 'US' : rng.pick(INTL);
  return generatePlayer(rng, { pos, quality: 44 + (age - 18) * 3.4 + strength * 0.8 + (rng.next() - 0.5) * 8, age, season, nationality: nat, name: makeName(rng, nat, used) });
}
const NCAA_AGES = [18, 18, 18, 19, 19, 19, 20, 20, 20, 21, 21, 22, 22];

function insertClub(db: Db, id: number, seed: ClubSeed, comp: number, country: string, rep: number) {
  db.exec(
    'INSERT INTO club (id, name, short, city, country, reputation, budget, competition_id, cash, colors, facilities, scouting, training) VALUES (?,?,?,?,?,?,0,?,0,?,?,?,?)',
    [id, seed.name, seed.short, seed.city, country, rep, comp, JSON.stringify(seed.colors), Math.max(1, Math.min(5, 3 + Math.round(seed.strength / 4))), 3, '{"focus":"equilibrado","intensity":"normal"}'],
  );
}

/**
 * Crea las ligas que falten: competiciones, clubes nuevos con plantilla y los clubes extranjeros que ya
 * existían metidos en la liga de su país. Sin transacción propia.
 */
export function setupLeagues(db: Db): void {
  const u = getUniverse(db);
  if (!u) return;
  for (const L of LEAGUES) db.exec('INSERT OR IGNORE INTO competition (id, name, short, kind, country, tier) VALUES (?,?,?,?,?,1)', [L.id, L.name, L.short, 'extranjera', L.country]);
  if (!db.rows('SELECT 1 FROM club WHERE competition_id = ? LIMIT 1', [NBA]).length) createLeagueClubs(db);
  ensureGLeague(db);
  ensureNcaaClubs(db);
  scheduleFast(db, u.game_season, u.seed);
}

/** v0.27: universidades nuevas en partidas ya empezadas (juegan desde la temporada siguiente si el calendario ya está hecho). */
export function ensureNcaaClubs(db: Db): void {
  const u = getUniverse(db)!;
  if (!db.rows('SELECT 1 FROM club WHERE competition_id = ? LIMIT 1', [NCAA]).length) return;
  const have = new Set(db.rows<{ name: string }>('SELECT name FROM club WHERE competition_id = ?', [NCAA]).map((c) => c.name));
  const L = LEAGUE_BY_ID.get(NCAA)!;
  const missing = L.clubs.filter((c) => !have.has(c.name));
  if (!missing.length) return;
  const rng = new Rng(mixSeed(u.seed, 1313));
  const used = new Set(db.rows<{ name: string }>('SELECT name FROM player').map((p) => p.name));
  const shorts = new Set(db.rows<{ short: string }>('SELECT short FROM club').map((c) => c.short));
  let id = Number(db.rows<{ m: number }>('SELECT MAX(id) AS m FROM club')[0]!.m);
  for (const seed of missing) {
    id++;
    let short = seed.short.slice(0, 3);
    for (let k = 2; shorts.has(short); k++) short = seed.short.slice(0, 2) + k;
    shorts.add(short);
    insertClub(db, id, { ...seed, short }, NCAA, 'US', 72 + seed.strength * 2);
    const nums = new Set<number>();
    const pos = rng.shuffle([...POSITIONS, ...POSITIONS, rng.pick(POSITIONS), rng.pick(POSITIONS), rng.pick(POSITIONS)]);
    NCAA_AGES.slice(0, 11).forEach((age, i) => insertPlayer(db, ncaaPlayer(rng, pos[i]!, age, seed.strength, u.game_season, used), id, freeNumber(rng, nums), u.game_season));
  }
}

function createLeagueClubs(db: Db): void {
  const u = getUniverse(db)!;
  const rng = new Rng(mixSeed(u.seed, 9090));
  const used = new Set(db.rows<{ name: string }>('SELECT name FROM player').map((p) => p.name));
  const shorts = new Set(db.rows<{ short: string }>('SELECT short FROM club').map((c) => c.short));
  let id = Number(db.rows<{ m: number }>('SELECT MAX(id) AS m FROM club')[0]!.m);
  for (const L of LEAGUES) {
    if (L.id === GLEAGUE) continue;
    // Los que ya jugaban en Europa entran en la liga de su país.
    if (L.country !== 'US') db.exec("UPDATE club SET competition_id = ? WHERE country = ? AND competition_id IS NULL", [L.id, L.country]);
    for (const seed of L.clubs) {
      id++;
      let short = seed.short.slice(0, 3);
      for (let k = 2; shorts.has(short); k++) short = seed.short.slice(0, 2) + k;
      shorts.add(short);
      const rep = L.id === NBA ? 90 + Math.round(seed.strength / 3) : L.id === NCAA ? 72 + seed.strength * 2 : Math.round(55 + seed.strength * 4);
      insertClub(db, id, { ...seed, short }, L.id, L.country, rep);
      const nums = new Set<number>();
      if (L.id === NCAA) {
        const pos = rng.shuffle([...POSITIONS, ...POSITIONS, rng.pick(POSITIONS), rng.pick(POSITIONS), rng.pick(POSITIONS)]);
        NCAA_AGES.forEach((age, i) => insertPlayer(db, ncaaPlayer(rng, pos[i]!, age, seed.strength, u.game_season, used), id, freeNumber(rng, nums), u.game_season));
        continue;
      }
      const roster = generateRoster(rng, { tier: 1, season: u.game_season, strength: seed.strength + (rng.next() - 0.5) * 2, used });
      if (L.id === NBA) roster.push(...generateRoster(rng, { tier: 1, season: u.game_season, strength: seed.strength - 8, used }).slice(0, 1));
      for (const p of roster) {
        used.delete(p.name);
        p.nationality = rng.chance(L.local) ? L.country : L.id === NBA ? rng.pick(INTL) : p.nationality === 'ES' ? rng.pick(INTL) : p.nationality;
        p.name = makeName(rng, p.nationality, used);
        insertPlayer(db, p, id, freeNumber(rng, nums), u.game_season);
      }
    }
  }
}

/* ───────────── Calendario ───────────── */

const iso = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (s: string, n: number) => iso(new Date(Date.parse(s) + n * 86_400_000));
/** Día del juego (para ordenar) de una fecha: el último día del calendario español que no la supera. */
function dayOf(season: number, date: string): number {
  const slots = seasonCalendar(season).slots;
  let d = 0;
  for (const s of slots) if (s.date <= date) d = s.day;
  return Math.max(1, d);
}

/** Partidos de la fase regular de las ligas extranjeras (si aún no existen para la temporada). */
/** v0.43: en partidas empezadas, la G League que se quedó programada para el verano pasa a jugarse ya. */
export function repairGLeague(db: Db): void {
  const u = getUniverse(db);
  if (!u || u.phase === 'fin') return;
  const g = db.rows<{ n: number; played: number | null; d: string | null }>("SELECT COUNT(*) AS n, SUM(status = 'jugado') AS played, MIN(date) AS d FROM game WHERE season = ? AND competition_id = ?", [u.game_season, GLEAGUE])[0]!;
  const now = dateOfDay(u.game_season, Math.max(1, u.game_day));
  if (!g.n || g.played || !g.d || g.d < `${u.game_season + 1}-05-15` || !now || now > `${u.game_season + 1}-04-15`) return;
  db.exec('DELETE FROM game WHERE season = ? AND competition_id = ?', [u.game_season, GLEAGUE]);
  scheduleFast(db, u.game_season, u.seed);
}
export function scheduleFast(db: Db, season: number, seed: number): void {
  // v0.23: solo las ligas rápidas (7 a 13); la NBA Europe (14) se programa antes y no debe cortar esto.
  const cal = seasonCalendar(season);
  const rng = new Rng(mixSeed(seed, season * 4091));
  const sat = (r: number) => dateOfDay(season, cal.league[r]!)!;
  for (const L of LEAGUES) {
    // v0.26: liga a liga (la G League puede llegar a mitad de temporada en partidas ya empezadas).
    if (db.rows('SELECT 1 FROM game WHERE season = ? AND competition_id = ? LIMIT 1', [season, L.id]).length) continue;
    const ids = db.rows<{ id: number }>('SELECT id FROM club WHERE competition_id = ? ORDER BY id', [L.id]).map((c) => c.id);
    if (ids.length < 4) continue;
    // v0.27: la NCAA (24 universidades) juega 30 jornadas, como antes con 16.
    // La G League juega 24 jornadas (cada uno contra 24 de los 29 rivales), no una liga entera de 58.
    const games = L.id === GLEAGUE ? roundRobin(ids, rng).filter((g) => g[0] <= 24) : L.id === NCAA ? roundRobin(ids, rng).filter((g) => g[0] <= 30) : roundRobin(ids, rng);
    const R = Math.max(...games.map((g) => g[0]));
    // Europa juega los miércoles: las ligas europeas, en los sábados de la ACB (repartidos entre las 34 jornadas).
    // La NBA y la NCAA, en fechas propias: la NBA de octubre a mediados de abril; la NCAA, de noviembre a principios de marzo.
    // v0.43: el día de hoy solo cuenta si ya estamos en esa temporada. Al preparar la siguiente, el reloj sigue en junio y la G League
    // se programaba para julio: desde la segunda temporada no había ni resultados ni números hasta el final.
    const un = getUniverse(db);
    const today = un && un.game_season === season ? dateOfDay(season, Math.max(1, un.game_day)) ?? sat(1) : sat(1);
    const start0 = L.id === NCAA ? addDays(sat(1), 35) : L.id === NBA ? addDays(sat(1), 17) : L.id === GLEAGUE ? addDays(sat(1), 45) : sat(1);
    // Si se crea a mitad de temporada (partidas viejas), empieza dentro de unos días.
    const start = L.id === GLEAGUE && today > start0 ? addDays(today, 3) : start0;
    const end = L.id === NCAA ? addDays(start, 120) : L.id === NBA ? addDays(start, 175) : L.id === GLEAGUE ? (addDays(sat(1), 165) > addDays(start, 40) ? addDays(sat(1), 165) : addDays(start, 40)) : sat(34);
    const span = (Date.parse(end) - Date.parse(start)) / 86_400_000;
    const dateOf = (r: number) => (L.dates === 'sabados' ? sat(Math.min(34, Math.round(1 + ((r - 1) * 33) / Math.max(1, R - 1)))) : addDays(start, Math.round(((r - 1) * span) / Math.max(1, R - 1))));
    for (const [r, h, a] of games) {
      const date = dateOf(r);
      db.exec("INSERT INTO game (season, competition_id, stage, day, round, home_id, away_id, seed, status, date, engine_version) VALUES (?,?, 'regular', ?,?,?,?,?, 'rapido', ?, 'rapido')", [
        season, L.id, dayOf(season, date), r, h, a, rng.int(1, 2 ** 31 - 1), date,
      ]);
    }
  }
}

/* ───────────── Simulación rápida ───────────── */

interface FP { id: number; ovr: number; a: Attrs; h: number; w?: number }
interface FTeam { id: number; rating: number; players: FP[] }
const W = [1, 1, 1, 1, 1, 0.7, 0.55, 0.4, 0.3];
const MIN40 = [32, 30, 29, 27, 25, 20, 16, 12, 9];

export function loadFastTeams(db: Db, season: number, clubs: number[]): Map<number, FTeam> {
  const out = new Map<number, FTeam>();
  if (!clubs.length) return out;
  const rows = db.rows<Record<string, number>>(
    `SELECT p.id, p.club_id, p.height_cm, p.wingspan_cm, a.* FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ?
     WHERE p.club_id IN (${clubs.join(',')}) AND p.retired = 0 AND p.injury_games = 0 ORDER BY a.ovr DESC`,
    [season],
  );
  for (const r of rows) {
    const t = out.get(r.club_id!) ?? out.set(r.club_id!, { id: r.club_id!, rating: 0, players: [] }).get(r.club_id!)!;
    t.players.push({ id: r.player_id ?? r.id!, ovr: r.ovr!, h: r.height_cm!, w: r.wingspan_cm || undefined, a: Object.fromEntries(ATTR_KEYS.map((k) => [k, r[k]!])) as Attrs });
  }
  // v0.34: «Mi jugador»: la confianza del entrenador cuenta al ordenar quién juega (hasta 3 puntos de media).
  const my = myBoost(db);
  for (const t of out.values()) {
    if (my && t.players.some((p) => p.id === my.id)) { const q = (p: FP) => p.ovr + (p.id === my.id ? my.imp * 0.3 : 0); t.players.sort((x, y) => q(y) - q(x)); }
    const top = t.players.slice(0, 9);
    const ws = W.slice(0, top.length);
    t.rating = top.reduce((s, p, i) => s + p.ovr * ws[i]!, 0) / Math.max(1, ws.reduce((s, x) => s + x, 0));
    // v0.43: el entrenador: unos 0,05 puntos de nivel por cada punto de ataque y defensa por encima de 74 (como en el motor).
    const co = coachBoost(db, t.id);
    if (co) t.rating += 0.05 * ((co.atk + co.def) / 2 - 74);
  }
  return out;
}

const gauss = (rng: Rng) => rng.next() + rng.next() + rng.next() + rng.next() - 2; // ~N(0, 0,58)
const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
interface Watch { id: number; out: { club: number; gs: number; f: number[] } | null }
type Acc = Map<string, { comp: number; stage: string; pid: number; club: number; gp: number; gs: number; f: number[] }>;
const FI = Object.fromEntries(BOX_FIELDS.map((f, i) => [f, i])) as Record<(typeof BOX_FIELDS)[number], number>;

/** Reparte los números del equipo entre sus jugadores según minutos y atributos. */
function distribute(acc: Acc, comp: number, stage: string, t: FTeam, L: LeagueDef, pts: number, margin: number, rng: Rng, watch: Watch | null = null) {
  const ps = t.players.slice(0, 9);
  if (!ps.length) return;
  const base = MIN40.slice(0, ps.length);
  const k = L.minutes / base.reduce((s, x) => s + x, 0);
  const min = base.map((m) => Math.max(0, m * k + gauss(rng) * 4));
  const scale = L.minutes / min.reduce((s, x) => s + x, 0);
  for (let i = 0; i < min.length; i++) min[i]! *= scale;
  const share = (w: (p: FP, i: number) => number) => {
    const xs = ps.map((p, i) => w(p, i) * min[i]!);
    const s = xs.reduce((a, b) => a + b, 0) || 1;
    return xs.map((x) => x / s);
  };
  const scorer = share((p) => Math.exp(0.035 * ((p.a.sht3 + p.a.sht2 + p.a.fin + p.a.drive + p.a.cre) / 5 - 60)));
  const rebW = share((p) => Math.exp(0.025 * ((p.a.oreb + p.a.dreb) / 2 + (p.h - 200) / 2 - 60)));
  // v0.34: los pasadores de verdad reparten más (en la NBA el mejor se quedaba en 6,5 asistencias; en la real pasa de 10).
  const astW = share((p) => (L.id === NBA ? 2.5 : 0.4) + Math.exp((L.id === NBA ? 0.085 : 0.05) * ((p.a.pas + p.a.vis) / 2 - 60)));
  const stlW = share((p) => Math.exp(0.05 * (p.a.stl - 60)));
  // v0.23: los tapones se reparten como en el motor (protección del aro: tapón, intimidación, defensa interior,
  // anticipación, ayudas y, sobre todo, la altura), no solo por el atributo de tapón.
  // v0.31: tapones por jugador, no repartidos dentro del equipo (así un equipo con dos grandes taponadores pone más).
  // En estas ligas los atributos de las estrellas están casi todos arriba (Jokić o LeBron con 97-98 de tapón), así que
  // pesa sobre todo el tamaño: altura y envergadura, más el atributo de tapón. Por 36 minutos:
  // máx(0,2; 0,75 + 0,11 · protección), con protección = 0,51 · (altura − 200) + 0,36 · (envergadura − altura − 5) + 0,3 · (tapón − 80).
  const blkPer36 = (p: FP) => {
    const prot = 0.51 * (p.h - 200) + 0.36 * Math.max(-6 / 0.45, Math.min(8 / 0.45, (p.w ?? p.h + 5) - p.h - 5)) + 0.3 * (p.a.blk - 80);
    return Math.max(0.2, 0.75 + 0.11 * prot);
  };
  const blkLeague = (L.id === NBA ? 1 : L.id === NCAA ? 1.25 : 1.15) * (1 + 0.35 * gauss(rng)); // NBA ~4,9 por equipo; Europa ~2,8; NCAA ~3,2
  const tovW = share((p, i) => scorer[i]! * 4 + Math.exp(0.03 * (60 - p.a.hdl)));
  const nba = L.id === NBA ? 1 : 0;
  const teamReb = (36 + nba * 8) + gauss(rng) * 5;
  const teamStl = 7 + gauss(rng) * 3;
  const teamTov = 13 + gauss(rng) * 4;
  const teamPf = 19 + gauss(rng) * 4;
  let teamFgm = 0;
  const lines = ps.map((p, i) => {
    const f = new Array(BOX_FIELDS.length).fill(0) as number[];
    const pp = pts * scorer[i]!;
    const ftShare = clamp(0.12 + (0.12 * (p.a.drive + p.a.fin - 100)) / 100, 0.08, 0.28);
    const ftPct = clamp(0.5 + 0.004 * p.a.ft, 0.45, 0.92);
    const ftm = pp * ftShare;
    const fgPts = pp - ftm;
    const f3 = clamp(0.1 + (p.a.sht3 - 50) * 0.01, 0.02, 0.62) * (1 + 0.15 * nba);
    const fgm3 = (fgPts * f3) / 3;
    const fgm2 = (fgPts - 3 * fgm3) / 2;
    const p2 = clamp(0.38 + ((p.a.fin + p.a.sht2) / 2) * 0.0025, 0.38, 0.65);
    const p3 = clamp(0.22 + p.a.sht3 * 0.0022, 0.2, 0.45);
    teamFgm += fgm2 + fgm3;
    f[FI.sec] = min[i]! * 60;
    f[FI.pts] = pp;
    f[FI.ftm] = ftm;
    f[FI.fta] = ftm / ftPct;
    f[FI.fgm3] = fgm3;
    f[FI.fga3] = fgm3 / p3;
    f[FI.fgm2] = fgm2;
    f[FI.fga2] = fgm2 / p2;
    f[FI.orb] = teamReb * rebW[i]! * 0.27;
    f[FI.drb] = teamReb * rebW[i]! * 0.73;
    f[FI.stl] = teamStl * stlW[i]!;
    f[FI.blk] = Math.max(0, (blkPer36(p) * min[i]! / 36) * blkLeague);
    f[FI.tov] = teamTov * tovW[i]!;
    f[FI.pf] = (teamPf * min[i]!) / L.minutes;
    f[FI.fd] = f[FI.fta]! / 2.2;
    f[FI.pm] = (margin * min[i]!) / (L.minutes / 5);
    return f;
  });
  const teamAst = teamFgm * (L.id === NCAA ? 0.55 : L.id === NBA ? 0.63 : 0.58);
  ps.forEach((p, i) => {
    const f = lines[i]!;
    f[FI.ast] = teamAst * astW[i]!;
    if (min[i]! < 0.5) return;
    if (watch && watch.id === p.id) {
      // Su línea, en números enteros que cuadran (los puntos salen de los tiros).
      // Un día bueno y otro malo: acierto, pases y rebotes varían de verdad de un partido a otro (en las ligas rápidas el
      // reparto es casi siempre el mismo).
      const hot = Math.max(0.25, 1 + 0.55 * gauss(rng));
      for (const j of [FI.fgm2, FI.fgm3, FI.ftm]) f[j] = f[j]! * hot;
      for (const j of [FI.fga2, FI.fga3, FI.fta]) f[j] = f[j]! * (1 + 0.55 * (hot - 1));
      for (const j of [FI.ast, FI.orb, FI.drb, FI.stl, FI.blk, FI.tov]) f[j] = f[j]! * Math.max(0.2, 1 + 0.6 * gauss(rng));
      for (let j = 0; j < f.length; j++) f[j] = Math.floor(f[j]! + rng.next());
      f[FI.fga2] = Math.max(f[FI.fga2]!, f[FI.fgm2]!); f[FI.fga3] = Math.max(f[FI.fga3]!, f[FI.fgm3]!); f[FI.fta] = Math.max(f[FI.fta]!, f[FI.ftm]!);
      f[FI.pf] = Math.min(5, f[FI.pf]!);
      f[FI.pts] = 2 * f[FI.fgm2]! + 3 * f[FI.fgm3]! + f[FI.ftm]!;
      watch.out = { club: t.id, gs: i < 5 ? 1 : 0, f: [...f] };
    }
    const key = `${comp}|${stage}|${p.id}|${t.id}`;
    const a = acc.get(key) ?? acc.set(key, { comp, stage, pid: p.id, club: t.id, gp: 0, gs: 0, f: new Array(BOX_FIELDS.length).fill(0) }).get(key)!;
    a.gp += 1;
    a.gs += i < 5 ? 1 : 0;
    for (let j = 0; j < f.length; j++) a.f[j]! += f[j]!;
  });
}

/** Resultado de un partido rápido: diferencia según el nivel y la pista; total de puntos según la liga. */
export function playFast(h: FTeam, a: FTeam, L: LeagueDef, neutral: boolean, rng: Rng): { hp: number; ap: number; ot: number } {
  const margin = (h.rating - a.rating) * 1.1 + (neutral ? 0 : L.home) + gauss(rng) * 19;
  const total = 2 * L.pts + gauss(rng) * 20;
  let hp = Math.round((total + margin) / 2);
  let ap = Math.round((total - margin) / 2);
  let ot = 0;
  while (hp === ap) {
    ot++;
    hp += 5 + rng.int(0, 8);
    ap += 5 + rng.int(0, 8);
  }
  return { hp, ap, ot };
}

function flush(db: Db, season: number, acc: Acc) {
  const cols = BOX_FIELDS.join(', ');
  for (const a of acc.values()) {
    db.exec(
      `INSERT INTO player_season_stats (season, competition_id, stage, player_id, club_id, source, gp, gs, ${cols})
       VALUES (?,?,?,?,?, 'sim', ?, ?, ${BOX_FIELDS.map(() => '?').join(',')})
       ON CONFLICT(season, competition_id, stage, player_id, club_id, source) DO UPDATE SET
       gp = gp + excluded.gp, gs = gs + excluded.gs, ${BOX_FIELDS.map((f) => `${f} = ${f} + excluded.${f}`).join(', ')}`,
      [season, a.comp, a.stage, a.pid, a.club, a.gp, a.gs, ...a.f.map((x) => Math.round(x))],
    );
  }
  acc.clear();
}

/** Simula los partidos rápidos hasta una fecha (incluida) y programa los playoffs que toquen. Devuelve noticias. */
export function progressFast(db: Db, season: number, until: string): string[] {
  const ev: string[] = [];
  const u = getUniverse(db)!;
  const mine = myId(db);
  for (let guard = 0; guard < 80; guard++) {
    const games = db.rows<{ id: number; competition_id: number; stage: string; home_id: number; away_id: number; seed: number; series_id: number | null; date: string }>(
      "SELECT id, competition_id, stage, home_id, away_id, seed, series_id, date FROM game WHERE season = ? AND status = 'rapido' AND date <= ? ORDER BY date, id",
      [season, until],
    );
    if (games.length) {
      const clubs = [...new Set(games.flatMap((g) => [g.home_id, g.away_id]))];
      const teams = loadFastTeams(db, season, clubs);
      const acc: Acc = new Map();
      for (const g of games) {
        const L = LEAGUE_BY_ID.get(g.competition_id)!;
        const h = teams.get(g.home_id) ?? { id: g.home_id, rating: 50, players: [] };
        const a = teams.get(g.away_id) ?? { id: g.away_id, rating: 50, players: [] };
        const rng = new Rng(mixSeed(u.seed, g.seed));
        const r = playFast(h, a, L, L.id === NCAA && g.stage === 'playoffs', rng);
        const watch: Watch | null = mine > 0 ? { id: mine, out: null } : null;
        distribute(acc, g.competition_id, g.stage, h, L, r.hp, r.hp - r.ap, rng, watch);
        distribute(acc, g.competition_id, g.stage, a, L, r.ap, r.ap - r.hp, rng, watch);
        // v0.35 «Mi jugador»: lo que cambiaron las jugadas que jugaste tú.
        const mp = watch?.out ? myPatch(db, g.id) : null;
        if (mp && watch?.out) {
          if (g.home_id === mp.club) { r.hp += mp.own; r.ap += mp.opp; } else { r.ap += mp.own; r.hp += mp.opp; }
          const was = [...watch.out.f];
          addDelta(watch.out.f, mp.box[mine] ?? {});
          const t = acc.get(`${g.competition_id}|${g.stage}|${mine}|${watch.out.club}`);
          if (t) watch.out.f.forEach((v, j) => { t.f[j]! += v - was[j]!; });
        }
        db.exec("UPDATE game SET home_pts = ?, away_pts = ?, ot = ?, status = 'jugado' WHERE id = ?", [r.hp, r.ap, r.ot, g.id]);
        if (watch?.out) db.exec(`INSERT OR REPLACE INTO game_player_box (game_id, player_id, club_id, gs, ${BOX_FIELDS.join(', ')}) VALUES (?,?,?,?,${BOX_FIELDS.map(() => '?').join(',')})`, [g.id, mine, watch.out.club, watch.out.gs, ...watch.out.f]);
        if (g.series_id) seriesWin(db, g.series_id, r.hp > r.ap ? g.home_id : g.away_id);
        creditGate(db, season, g.home_id, g.away_id, g.stage);
      }
      flush(db, season, acc);
    }
    const scheduled = scheduleLeaguePlayoffs(db, season, ev);
    if (!games.length && !scheduled) break;
  }
  return ev;
}

/** Termina todo lo que quede de las ligas rápidas (al cerrar la temporada española). */
export function finishLeagues(db: Db, season: number): string[] {
  return progressFast(db, season, '9999-12-31');
}

function seriesWin(db: Db, seriesId: number, winner: number) {
  const s = db.rows<{ high_id: number; low_id: number; best_of: number; high_wins: number; low_wins: number }>('SELECT * FROM playoff_series WHERE id = ?', [seriesId])[0]!;
  const hw = s.high_wins + (winner === s.high_id ? 1 : 0);
  const lw = s.low_wins + (winner === s.low_id ? 1 : 0);
  const need = Math.ceil(s.best_of / 2);
  db.exec('UPDATE playoff_series SET high_wins = ?, low_wins = ?, winner_id = ? WHERE id = ?', [hw, lw, hw >= need ? s.high_id : lw >= need ? s.low_id : null, seriesId]);
}

/** Orden del cuadro: 1-8, 4-5, 2-7, 3-6 (y su versión de 16). */
const BRACKET: Record<number, [number, number][]> = {
  8: [[1, 8], [4, 5], [2, 7], [3, 6]],
  16: [[1, 16], [8, 9], [4, 13], [5, 12], [2, 15], [7, 10], [3, 14], [6, 11]],
};
const ROUND_LABEL = (rounds: number, r: number) => (r === rounds ? 'la final' : r === rounds - 1 ? 'semifinales' : r === rounds - 2 ? 'cuartos' : 'octavos');

function scheduleLeaguePlayoffs(db: Db, season: number, ev: string[]): boolean {
  let changed = false;
  const u = getUniverse(db)!;
  const names = new Map(db.rows<{ id: number; name: string }>('SELECT id, name FROM club WHERE competition_id >= 7').map((c) => [c.id, c.name]));
  for (const L of LEAGUES) {
    const pendingReg = db.rows<{ n: number }>("SELECT COUNT(*) AS n FROM game WHERE season = ? AND competition_id = ? AND stage = 'regular' AND status = 'rapido'", [season, L.id])[0]!.n;
    const anyReg = db.rows<{ n: number }>("SELECT COUNT(*) AS n FROM game WHERE season = ? AND competition_id = ? AND stage = 'regular'", [season, L.id])[0]!.n;
    if (!anyReg || pendingReg) continue;
    if (db.rows('SELECT 1 FROM season_result WHERE season = ? AND competition_id = ? AND champion_id IS NOT NULL', [season, L.id]).length) continue;
    type S = { id: number; round: number; slot: number; high_id: number; low_id: number; high_seed: number; low_seed: number; best_of: number; high_wins: number; low_wins: number; winner_id: number | null };
    const all = db.rows<S>('SELECT * FROM playoff_series WHERE season = ? AND competition_id = ? ORDER BY round, slot', [season, L.id]);
    const lastDate = (where: string, args: unknown[]) => db.rows<{ d: string | null }>(`SELECT MAX(date) AS d FROM game WHERE season = ? AND competition_id = ? ${where}`, [season, L.id, ...args])[0]?.d ?? null;
    const rng = new Rng(mixSeed(u.seed, season * 31 + L.id * 977 + all.length));
    const addGame = (s: S, date: string) => {
      const played = s.high_wins + s.low_wins;
      // Casa del mejor clasificado: 2-2-1-1-1 (mejor de 7), 2-2-1 (de 5), 1-1-1 (de 3).
      const highHome = s.best_of === 7 ? [0, 1, 4, 6].includes(played) : s.best_of === 5 ? [0, 1, 4].includes(played) : s.best_of === 3 ? played !== 1 : true;
      db.exec("INSERT INTO game (season, competition_id, stage, day, series_id, home_id, away_id, seed, status, date, engine_version) VALUES (?,?, 'playoffs', ?,?,?,?,?, 'rapido', ?, 'rapido')", [
        season, L.id, dayOf(season, date), s.id, highHome ? s.high_id : s.low_id, highHome ? s.low_id : s.high_id, rng.int(1, 2 ** 31 - 1), date,
      ]);
    };
    const rounds = L.bestOf.length;
    if (!all.length) {
      const t = standings(db, season, L.id);
      if (t.length < L.po) continue;
      db.exec('INSERT OR REPLACE INTO season_result (season, competition_id, regular_first_id) VALUES (?,?,?)', [season, L.id, t[0]!.club_id]);
      const start = addDays(lastDate("AND stage = 'regular'", [])!, 3);
      BRACKET[L.po]!.forEach(([hi, lo], slot) => {
        db.exec('INSERT INTO playoff_series (season, competition_id, round, slot, high_id, low_id, high_seed, low_seed, best_of) VALUES (?,?,1,?,?,?,?,?,?)', [season, L.id, slot, t[hi - 1]!.club_id, t[lo - 1]!.club_id, hi, lo, L.bestOf[0]!]);
      });
      for (const s of db.rows<S>('SELECT * FROM playoff_series WHERE season = ? AND competition_id = ? AND round = 1', [season, L.id])) addGame(s, start);
      changed = true;
      continue;
    }
    const round = Math.max(...all.map((s) => s.round));
    const cur = all.filter((s) => s.round === round);
    const pendingPo = db.rows<{ n: number }>("SELECT COUNT(*) AS n FROM game WHERE season = ? AND competition_id = ? AND stage = 'playoffs' AND status = 'rapido'", [season, L.id])[0]!.n;
    if (pendingPo) continue;
    const last = lastDate("AND stage = 'playoffs'", [])!;
    if (cur.every((s) => s.winner_id)) {
      if (round >= rounds) {
        const f = cur[0]!;
        const loser = f.winner_id === f.high_id ? f.low_id : f.high_id;
        db.exec('INSERT OR IGNORE INTO season_result (season, competition_id) VALUES (?,?)', [season, L.id]);
        db.exec('UPDATE season_result SET champion_id = ?, runner_up_id = ? WHERE season = ? AND competition_id = ?', [f.winner_id, loser, season, L.id]);
        ev.push(`${names.get(f.winner_id!)} gana ${L.id === NBA ? 'el anillo de la NBA' : L.id === NCAA ? 'la NCAA' : `la liga de ${L.name.replace(/.*\((.*)\)/, '$1')}`}.`);
        changed = true;
        continue;
      }
      const winners = cur.map((s) => ({ id: s.winner_id!, seed: s.winner_id === s.high_id ? s.high_seed : s.low_seed }));
      for (let k = 0; k < winners.length / 2; k++) {
        const [x, y] = [winners[2 * k]!, winners[2 * k + 1]!].sort((p, q) => p.seed - q.seed);
        db.exec('INSERT INTO playoff_series (season, competition_id, round, slot, high_id, low_id, high_seed, low_seed, best_of) VALUES (?,?,?,?,?,?,?,?,?)', [season, L.id, round + 1, k, x!.id, y!.id, x!.seed, y!.seed, L.bestOf[round] ?? 1]);
      }
      for (const s of db.rows<S>('SELECT * FROM playoff_series WHERE season = ? AND competition_id = ? AND round = ?', [season, L.id, round + 1])) addGame(s, addDays(last, 3));
      if (round + 1 === rounds) ev.push(`${L.short}: ${db.rows<S>('SELECT * FROM playoff_series WHERE season = ? AND competition_id = ? AND round = ?', [season, L.id, round + 1]).map((s) => `${names.get(s.high_id)} y ${names.get(s.low_id)}`).join('; ')} jugarán ${ROUND_LABEL(rounds, round + 1)}.`);
      changed = true;
      continue;
    }
    for (const s of cur) {
      if (s.winner_id) continue;
      addGame(s, addDays(last, 2));
      changed = true;
    }
  }
  return changed;
}

/* ───────────── Verano: universitarios que acaban y plantillas ───────────── */

/**
 * Antes del mercado de verano: los universitarios de 23 años (o de 21-22 con nivel para dar el salto) dejan la
 * NCAA. Los mejores entran en la NBA por el draft (eligen primero los peores de la temporada, dos rondas); el
 * resto sale al mercado como agentes libres y cualquier club, también el tuyo, los puede fichar.
 */
export function collegeExit(db: Db, oldSeason: number, newSeason: number, rng: Rng, events: string[]): void {
  const rows = db.rows<{ id: number; name: string; club_id: number; birth_year: number; ovr: number; potential_est: number }>(
    `SELECT p.id, p.name, p.club_id, p.birth_year, p.potential_est, a.ovr FROM player p JOIN club c ON c.id = p.club_id AND c.competition_id = ?
     JOIN player_attributes a ON a.player_id = p.id AND a.season = ? WHERE p.retired = 0`,
    [NCAA, newSeason],
  );
  // v0.14: los que firmaron un precontrato con un club europeo también dejan la universidad.
  const pre = new Map(db.rows<{ player_id: number; club_id: number }>('SELECT player_id, club_id FROM precontract').map((x) => [x.player_id, x.club_id]));
  const out = rows.filter((r) => {
    const age = newSeason - r.birth_year;
    return pre.has(r.id) || age >= 23 || (age >= 21 && r.ovr >= 64) || (age >= 20 && r.ovr >= 69);
  }).sort((a, b) => b.ovr + 0.5 * (b.potential_est - b.ovr) - (a.ovr + 0.5 * (a.potential_est - a.ovr)));
  if (!out.length) return;
  for (const r of out) {
    db.exec('UPDATE player SET club_id = NULL, number = NULL WHERE id = ?', [r.id]);
    db.exec("INSERT INTO transfer (season, day, player_id, from_club, to_club, fee, salary, until, kind) VALUES (?,0,?,?,NULL,0,NULL,NULL,'universidad')", [newSeason, r.id, r.club_id]);
  }
  // Draft: orden inverso a la clasificación de la NBA, con lotería para las 4 primeras elecciones entre los 14 peores
  // (pesos 140, 140, 140, 125, 105, 90, 75, 60, 45, 30, 20, 15, 10 y 5). Solo entran los de nivel NBA (58 o más).
  const inverse = standings(db, oldSeason, NBA).map((t) => t.club_id).reverse();
  const W = [140, 140, 140, 125, 105, 90, 75, 60, 45, 30, 20, 15, 10, 5];
  const lottery = inverse.slice(0, 14);
  const top: number[] = [];
  for (let k = 0; k < 4 && lottery.length; k++) {
    const pool = lottery.map((c) => ({ c, w: W[inverse.indexOf(c)] ?? 1 }));
    const total = pool.reduce((a, x) => a + x.w, 0);
    let r = rng.next() * total;
    const hit = pool.find((x) => (r -= x.w) <= 0) ?? pool[0]!;
    top.push(hit.c);
    lottery.splice(lottery.indexOf(hit.c), 1);
  }
  const order = [...top, ...inverse.filter((c) => !top.includes(c))];
  let pool = out.filter((r) => r.ovr >= 58);
  const picks: string[] = [];
  let pickNo = 0;
  for (let round = 0; round < 2; round++) {
    // v0.14: con precontrato en Europa solo se le elige en la primera ronda (en la segunda se queda en Europa).
    if (round === 1) pool = pool.filter((r) => !pre.has(r.id));
    for (const club of order) {
      // v0.32: todos eligen, aunque tengan la plantilla llena (antes, con 15, se saltaban el turno y casi nadie
      // elegía); luego cortan a los que sobran (ver más abajo).
      if (!pool.length) continue;
      const p = pool.shift()!;
      pickNo++;
      const nums = new Set(db.rows<{ number: number }>('SELECT number FROM player WHERE club_id = ? AND number IS NOT NULL', [club]).map((x) => x.number));
      const salary = Math.max(600_000, Math.round(1_200_000 * Math.exp((p.ovr - 62) * 0.08) / 10_000) * 10_000);
      db.exec('UPDATE player SET club_id = ?, number = ?, morale = MAX(morale, 75) WHERE id = ?', [club, freeNumber(rng, nums), p.id]);
      db.exec('INSERT OR REPLACE INTO contract (player_id, club_id, salary, until) VALUES (?,?,?,?)', [p.id, club, salary, newSeason + 3]);
      db.exec("INSERT INTO transfer (season, day, player_id, from_club, to_club, fee, salary, until, kind) VALUES (?,0,?,NULL,?,0,?,?,'draft')", [newSeason, p.id, club, salary, newSeason + 3]);
      db.exec('INSERT OR REPLACE INTO draft_pick (season, pick, club_id, player_id, ovr, potential, age, from_club) VALUES (?,?,?,?,?,?,?,?)', [newSeason, pickNo, club, p.id, p.ovr, p.potential_est, newSeason - p.birth_year, p.club_id]);
      if (picks.length < 3) picks.push(p.name);
      if (pre.has(p.id)) {
        const to = pre.get(p.id)!;
        db.exec('DELETE FROM precontract WHERE player_id = ?', [p.id]);
        const cname = db.rows<{ name: string }>('SELECT name FROM club WHERE id = ?', [to])[0]?.name ?? '';
        db.exec('INSERT INTO news (season, day, club_id, player_id, kind, text, action) VALUES (?,?,?,?,?,?,NULL)', [newSeason, 0, to, p.id, 'fichaje', `${p.name} sale elegido en el puesto ${pickNo} del draft de la NBA: su precontrato con ${cname} queda anulado.`]);
        events.push(`${p.name} sale en la primera ronda del draft (n.º ${pickNo}): se anula su precontrato con ${cname}.`);
      }
    }
  }
  // v0.32: como en la NBA, quien pasa de 15 corta a los que menos aportan (nunca a los de primera ronda de este draft):
  // quedan libres y su contrato se rescinde sin coste para nadie (se paga como en la realidad, fuera del juego).
  const affOf = new Map([...gleagueAffiliates(db)].map(([g, n]) => [n, g]));
  const firstRound = new Set(db.rows<{ p: number }>('SELECT player_id AS p FROM draft_pick WHERE season = ? AND pick <= ?', [newSeason, order.length]).map((x) => x.p));
  for (const club of order) {
    const roster = db.rows<{ id: number; name: string; ovr: number; age: number }>(
      `SELECT p.id, p.name, a.ovr, ? - p.birth_year AS age FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ?
       WHERE p.club_id = ? AND p.retired = 0 ORDER BY a.ovr DESC`,
      [newSeason, newSeason, club],
    );
    const cut = roster.filter((r) => !firstRound.has(r.id)).sort((a, b) => a.ovr - Math.max(0, 24 - a.age) - (b.ovr - Math.max(0, 24 - b.age)));
    const gl = affOf.get(club);
    for (let k = 0; k < roster.length - 15 && k < cut.length; k++) {
      const r = cut[k]!;
      // v0.32: contrato doble. Los de 25 años o menos van a su filial de la G League (como mucho 3 por franquicia):
      // juegan allí y la franquicia los sube cuando le faltan jugadores.
      const twoWays = gl ? db.rows<{ n: number }>('SELECT COUNT(*) AS n FROM contract WHERE two_way = ?', [club])[0]!.n : 99;
      const glSize = gl ? db.rows<{ n: number }>('SELECT COUNT(*) AS n FROM player WHERE club_id = ? AND retired = 0', [gl])[0]!.n : 99;
      if (gl && r.age <= 25 && twoWays < 3 && glSize < 15) {
        db.exec('UPDATE player SET club_id = ?, number = NULL WHERE id = ?', [gl, r.id]);
        db.exec('UPDATE contract SET club_id = ?, salary = MIN(salary, 600000), until = MIN(until, ?), two_way = ? WHERE player_id = ?', [gl, newSeason + 1, club, r.id]);
        db.exec('DELETE FROM lineup WHERE player_id = ?', [r.id]);
        db.exec("INSERT INTO transfer (season, day, player_id, from_club, to_club, fee, salary, until, kind) VALUES (?,0,?,?,?,0,NULL,NULL,'gleague')", [newSeason, r.id, club, gl]);
        continue;
      }
      db.exec('DELETE FROM contract WHERE player_id = ?', [r.id]);
      db.exec('UPDATE player SET club_id = NULL, number = NULL WHERE id = ?', [r.id]);
      db.exec('DELETE FROM lineup WHERE player_id = ?', [r.id]);
      db.exec("INSERT INTO transfer (season, day, player_id, from_club, to_club, fee, salary, until, kind) VALUES (?,0,?,?,NULL,0,NULL,NULL,'rescision')", [newSeason, r.id, club]);
    }
  }
  // v0.38: los que se presentan y nadie elige.
  for (const r of out) db.exec('UPDATE player SET draft_year = ?, draft_no = 0 WHERE id = ? AND draft_no IS NULL', [newSeason, r.id]);
  const drafted = out.length - out.filter((r) => db.rows<{ c: number | null }>('SELECT club_id AS c FROM player WHERE id = ?', [r.id])[0]?.c === null).length;
  events.push(`${out.length} universitarios dejan la NCAA: ${drafted} entran en la NBA por el draft${picks.length ? ` (los primeros, ${picks.join(', ')})` : ''} y el resto sale al mercado.`);
}

/** Después del mercado: la NCAA recluta novatos de 18 años y la NBA completa plantilla si le falta gente. */
export function leaguesRefill(db: Db, season: number, rng: Rng): void {
  const used = new Set(db.rows<{ name: string }>('SELECT name FROM player').map((p) => p.name));
  for (const c of db.rows<{ id: number; competition_id: number; reputation: number }>('SELECT id, competition_id, reputation FROM club WHERE competition_id IN (?, ?)', [NCAA, NBA])) {
    const nums = new Set(db.rows<{ number: number }>('SELECT number FROM player WHERE club_id = ? AND retired = 0 AND number IS NOT NULL', [c.id]).map((x) => x.number));
    let n = db.rows<{ n: number }>('SELECT COUNT(*) AS n FROM player WHERE club_id = ? AND retired = 0', [c.id])[0]!.n;
    const strength = (c.reputation - 72) / 2;
    while (n < 13) {
      const have: Record<string, number> = { PG: 0, SG: 0, SF: 0, PF: 0, C: 0 };
      for (const r of db.rows<{ pos1: string }>('SELECT pos1 FROM player WHERE club_id = ? AND retired = 0', [c.id])) have[r.pos1] = (have[r.pos1] ?? 0) + 1;
      const pos = POSITIONS.reduce((a, p) => (have[p]! < have[a]! ? p : a), 'PG' as Pos);
      if (c.competition_id === NCAA) {
        insertPlayer(db, ncaaPlayer(rng, pos, rng.chance(0.8) ? 18 : 19, strength, season, used), c.id, freeNumber(rng, nums), season);
      } else {
        // Novato que llega a la NBA desde fuera del mercado (nivel de suplente).
        const nat = rng.chance(0.7) ? 'US' : rng.pick(INTL);
        const pid = insertPlayer(db, generatePlayer(rng, { pos, quality: 62 + rng.next() * 6, age: rng.int(20, 23), season, nationality: nat, name: makeName(rng, nat, used) }), c.id, freeNumber(rng, nums), season);
        db.exec('INSERT OR REPLACE INTO contract (player_id, club_id, salary, until) VALUES (?,?,?,?)', [pid, c.id, 900_000, season + 2]);
      }
      n++;
    }
  }
}

/** Draft de una temporada: elecciones en orden y universitarios que no fueron elegidos (agentes libres). */
export function draftView(db: Db, season?: number) {
  const seasons = db.rows<{ s: number }>('SELECT DISTINCT season AS s FROM draft_pick ORDER BY season DESC').map((r) => r.s);
  const s = season ?? seasons[0] ?? 0;
  const picks = db.rows<{ pick: number; club_id: number; club: string; short: string; player_id: number; name: string; pos1: string; ovr: number; potential: number; age: number; college: string | null; nationality: string }>(
    `SELECT d.pick, d.club_id, c.name AS club, c.short, d.player_id, p.name, p.pos1, d.ovr, d.potential, d.age, f.name AS college, p.nationality
     FROM draft_pick d JOIN club c ON c.id = d.club_id JOIN player p ON p.id = d.player_id LEFT JOIN club f ON f.id = d.from_club WHERE d.season = ? ORDER BY d.pick`,
    [s],
  );
  const undrafted = db.rows<{ player_id: number; name: string; pos1: string; ovr: number; potential_est: number; college: string | null; club_id: number | null }>(
    `SELECT t.player_id, p.name, p.pos1, a.ovr, p.potential_est, f.name AS college, p.club_id FROM transfer t JOIN player p ON p.id = t.player_id
     JOIN player_attributes a ON a.player_id = p.id AND a.season = ? LEFT JOIN club f ON f.id = t.from_club
     WHERE t.kind = 'universidad' AND t.season = ? AND t.player_id NOT IN (SELECT player_id FROM draft_pick WHERE season = ?) ORDER BY a.ovr DESC LIMIT 40`,
    [s, s, s],
  );
  return { seasons, season: s, picks, undrafted };
}


/* ───────────── G League (v0.26) ───────────── */

const GL_AGES = [20, 21, 21, 22, 22, 22, 23, 23, 24, 24, 25, 26, 27];
/** Jugador de G League: de 20 a 27 años, nivel de ACB baja o Primera FEB alta y margen para crecer. */
function gleaguePlayer(rng: Rng, pos: Pos, age: number, strength: number, season: number, used: Set<string>): NewPlayer {
  const nat = rng.chance(0.85) ? 'US' : rng.pick(INTL);
  return generatePlayer(rng, { pos, quality: 58 + strength + (rng.next() - 0.3) * 10 + (age >= 24 ? 2 : 0), age, season, nationality: nat, name: makeName(rng, nat, used) });
}
/** Contrato de G League: sueldo bajo y una cláusula de salida que cualquier club puede pagar. */
export function gleagueContract(db: Db, pid: number, club: number, season: number, rng: Rng) {
  const a = db.rows<{ ovr: number; potential_est: number }>('SELECT a.ovr, p.potential_est FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ? WHERE p.id = ?', [season, pid])[0];
  const ovr = a?.ovr ?? 55, pot = a?.potential_est ?? ovr;
  const salary = Math.round((50_000 + Math.max(0, ovr - 50) * 6_000) / 5_000) * 5_000;
  const clause = Math.round((80_000 + Math.max(0, ovr - 52) * 18_000 + Math.max(0, pot - ovr) * 9_000) / 10_000) * 10_000;
  db.exec('INSERT OR REPLACE INTO contract (player_id, club_id, salary, until, clause) VALUES (?,?,?,?,?)', [pid, club, salary, season + rng.int(0, 1), clause]);
}

/** Crea la G League si no existe (partidas nuevas y viejas): 30 equipos, uno por franquicia NBA. */
export function ensureGLeague(db: Db): void {
  const u = getUniverse(db);
  if (!u) return;
  const L = LEAGUE_BY_ID.get(GLEAGUE)!;
  db.exec('INSERT OR IGNORE INTO competition (id, name, short, kind, country, tier) VALUES (?,?,?,?,?,1)', [L.id, L.name, L.short, 'extranjera', L.country]);
  if (db.rows('SELECT 1 FROM club WHERE competition_id = ? LIMIT 1', [GLEAGUE]).length) return;
  if (!db.rows('SELECT 1 FROM club WHERE competition_id = ? LIMIT 1', [NBA]).length) return;
  const rng = new Rng(mixSeed(u.seed, 1515));
  const used = new Set(db.rows<{ name: string }>('SELECT name FROM player').map((p) => p.name));
  const shorts = new Set(db.rows<{ short: string }>('SELECT short FROM club').map((c) => c.short));
  let id = Number(db.rows<{ m: number }>('SELECT MAX(id) AS m FROM club')[0]!.m);
  const aff: Record<number, number> = {};
  for (const seed of L.clubs) {
    id++;
    let short = seed.short;
    for (let k = 2; shorts.has(short); k++) short = seed.short.slice(0, 2) + k;
    shorts.add(short);
    insertClub(db, id, { ...seed, short }, GLEAGUE, 'US', 66 + seed.strength * 2);
    const nba = db.rows<{ id: number }>("SELECT id FROM club WHERE competition_id = ? AND name = ?", [NBA, LEAGUES.find((x) => x.id === NBA)!.clubs.find((c) => c.short === GL_AFFILIATE[seed.short])?.name ?? ''])[0];
    if (nba) aff[id] = nba.id;
    const nums = new Set<number>();
    const pos = rng.shuffle([...POSITIONS, ...POSITIONS, rng.pick(POSITIONS), rng.pick(POSITIONS), rng.pick(POSITIONS)]);
    GL_AGES.forEach((age, i) => {
      const pid = insertPlayer(db, gleaguePlayer(rng, pos[i]!, age, seed.strength, u.game_season, used), id, freeNumber(rng, nums), u.game_season);
      gleagueContract(db, pid, id, u.game_season, rng);
    });
  }
  db.exec("INSERT OR REPLACE INTO settings (key, value) VALUES ('gl.aff', ?)", [JSON.stringify(aff)]);
  fundGLeague(db);
}

/**
 * v0.28: presupuesto y caja de los equipos de la G League (se creaban a 0 y, al pagar sueldos, se iban a números
 * rojos). Presupuesto = sus sueldos × 1,1; caja = 40 % del presupuesto. Solo a los que no tienen presupuesto.
 */
export function fundGLeague(db: Db): void {
  for (const c of db.rows<{ id: number; pay: number | null; cash: number }>('SELECT c.id, (SELECT SUM(salary) FROM contract k WHERE k.club_id = c.id) AS pay, c.cash FROM club c WHERE c.competition_id = ? AND c.budget = 0', [GLEAGUE])) {
    const budget = Math.max(500_000, Math.round((Number(c.pay ?? 0) * 1.1) / 50_000) * 50_000);
    db.exec('UPDATE club SET budget = ?, cash = MAX(cash, 0) + ? WHERE id = ?', [budget, Math.round((budget * 0.4) / 10_000) * 10_000, c.id]);
  }
}

/** Afiliación: id del equipo G League → id de su franquicia NBA. */
export function gleagueAffiliates(db: Db): Map<number, number> {
  const raw = db.rows<{ value: string }>("SELECT value FROM settings WHERE key = 'gl.aff'")[0]?.value;
  return new Map(Object.entries(raw ? (JSON.parse(raw) as Record<string, number>) : {}).map(([k, v]) => [Number(k), v]));
}

/**
 * Cada semana: la franquicia NBA que se queda corta (menos de 12 sanos o de 13 en total) sube al mejor de su
 * afiliado; la que tiene más de 15 baja a su afiliado al más joven de los que no juegan (del 13.º hacia abajo).
 * Los que suben cobran el mínimo NBA (600.000 €) hasta final de temporada.
 *
 * v0.43: y los jóvenes que no juegan también bajan a la filial aunque la plantilla no esté llena, para que tengan minutos:
 * 24 años o menos, del 11.º hacia abajo, con menos de 9 minutos por partido (desde el 10.º partido) y margen para crecer (+3).
 * Siguen siendo de la franquicia (contrato doble, su sueldo no cambia), como mucho 3 a la vez y nunca si la deja con menos de 13.
 * Vuelven cuando a la franquicia le faltan jugadores o cuando ya son de los 9 mejores de su plantilla.
 */
export const TWO_WAY_MAX = 3;
/** Sueldo de un jugador asignado a la filial, para devolvérselo al subir. */
const sentPay = (db: Db) => JSON.parse(getSetting(db, 'gl.sent') ?? '{}') as Record<number, number>;
export function gleagueMoves(db: Db, season: number, userClub: number | null): string[] {
  const ev: string[] = [];
  for (const [gl, nba] of gleagueAffiliates(db)) {
    if (nba === userClub || gl === userClub) continue;
    const size = (c: number, healthy = false) => db.rows<{ n: number }>(`SELECT COUNT(*) AS n FROM player WHERE club_id = ? AND retired = 0${healthy ? ' AND injury_games = 0' : ''}`, [c])[0]!.n;
    if ((size(nba, true) < 12 || size(nba) < 13) && size(gl) >= 10) {
      // v0.32: primero los que tienen contrato doble con la franquicia.
      const up = db.rows<{ id: number; name: string }>('SELECT p.id, p.name FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ? LEFT JOIN contract k ON k.player_id = p.id WHERE p.club_id = ? AND p.retired = 0 AND p.injury_games = 0 AND p.id NOT IN (SELECT player_id FROM loan) ORDER BY (k.two_way = ?) DESC, a.ovr DESC LIMIT 1', [season, gl, nba])[0];
      if (up) { callUp(db, season, up.id, gl, nba); ev.push(up.name); }
    }
    // v0.43: el que ya es de los 9 mejores de la franquicia, arriba; y el joven que no juega, abajo.
    const rank = db.rows<{ id: number; ovr: number; age: number; pot: number }>('SELECT p.id, a.ovr, ? - p.birth_year AS age, p.potential_est AS pot FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ? WHERE p.club_id = ? AND p.retired = 0 ORDER BY a.ovr DESC', [season, season, nba]);
    const ninth = rank[8]?.ovr ?? 0;
    const ready = size(gl) >= 10 && size(nba) < 15 ? db.rows<{ id: number; name: string }>('SELECT p.id, p.name FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ? JOIN contract k ON k.player_id = p.id WHERE p.club_id = ? AND p.retired = 0 AND p.injury_games = 0 AND k.two_way = ? AND a.ovr >= ? ORDER BY a.ovr DESC LIMIT 1', [season, gl, nba, ninth])[0] : undefined;
    if (ready) { callUp(db, season, ready.id, gl, nba); ev.push(ready.name); }
    else if (size(nba) >= 14 && size(nba, true) >= 13 && size(gl) < 15 && db.rows<{ n: number }>('SELECT COUNT(*) AS n FROM contract WHERE two_way = ? AND club_id = ?', [nba, gl])[0]!.n < TWO_WAY_MAX) {
      const games = db.rows<{ n: number }>("SELECT COUNT(*) AS n FROM game WHERE season = ? AND status = 'jugado' AND stage = 'regular' AND (home_id = ? OR away_id = ?)", [season, nba, nba])[0]!.n;
      const min = new Map(db.rows<{ id: number; m: number }>("SELECT player_id AS id, SUM(sec) / 60.0 AS m FROM player_season_stats WHERE season = ? AND club_id = ? AND source = 'sim' GROUP BY player_id", [season, nba]).map((r) => [r.id, r.m / Math.max(1, games)]));
      const kid = games >= 10 ? rank.slice(10).filter((r) => r.age <= 24 && r.pot >= r.ovr + 3 && (min.get(r.id) ?? 0) < 9).sort((a, b) => b.pot - a.pot)[0] : undefined;
      if (kid && !db.rows('SELECT 1 FROM loan WHERE player_id = ?', [kid.id]).length) sendDown(db, season, kid.id, nba, gl);
    }
    if (size(nba) > 15) {
      const rows = db.rows<{ id: number; age: number }>('SELECT p.id, ? - p.birth_year AS age FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ? WHERE p.club_id = ? AND p.retired = 0 ORDER BY a.ovr DESC', [season, season, nba]);
      const down = rows.slice(12).filter((r) => r.age <= 25).sort((a, b) => a.age - b.age)[0];
      if (down && size(gl) < 14) sendDown(db, season, down.id, nba, gl);
    }
  }
  return ev;
}

/** De la filial a la franquicia: cobra lo que cobraba en ella (o el mínimo NBA si su contrato era de la filial). */
function callUp(db: Db, season: number, id: number, gl: number, nba: number): void {
  const sent = sentPay(db);
  const pay = Math.max(600_000, sent[id] ?? 0);
  if (sent[id] !== undefined) { delete sent[id]; setSetting(db, 'gl.sent', JSON.stringify(sent)); }
  db.exec('UPDATE player SET club_id = ?, number = NULL WHERE id = ?', [nba, id]);
  db.exec('UPDATE contract SET club_id = ?, salary = MAX(salary, ?), clause = NULL, two_way = NULL WHERE player_id = ?', [nba, pay, id]);
  db.exec('DELETE FROM lineup WHERE player_id = ?', [id]);
  db.exec("INSERT INTO transfer (season, day, player_id, from_club, to_club, fee, salary, until, kind) VALUES (?,(SELECT game_day FROM universe),?,?,?,0,?,?,'gleague')", [season, id, gl, nba, pay, season]);
}
/** De la franquicia a la filial, con contrato doble: sigue siendo suyo y su sueldo lo paga la franquicia. */
function sendDown(db: Db, season: number, id: number, nba: number, gl: number): void {
  const sent = sentPay(db);
  sent[id] = Number(db.rows<{ s: number }>('SELECT salary AS s FROM contract WHERE player_id = ?', [id])[0]?.s ?? 600_000);
  setSetting(db, 'gl.sent', JSON.stringify(sent));
  db.exec('UPDATE player SET club_id = ?, number = NULL WHERE id = ?', [gl, id]);
  db.exec('UPDATE contract SET club_id = ?, salary = MIN(salary, 600000), two_way = ? WHERE player_id = ?', [gl, nba, id]);
  db.exec('DELETE FROM lineup WHERE player_id = ?', [id]);
  db.exec("INSERT INTO transfer (season, day, player_id, from_club, to_club, fee, salary, until, kind) VALUES (?,(SELECT game_day FROM universe),?,?,?,0,NULL,NULL,'gleague')", [season, id, nba, gl]);
}

/** En verano: cada equipo de G League completa 12 con universitarios sin draft o agentes libres jóvenes, o con jugadores nuevos. */
export function gleagueRefill(db: Db, season: number, rng: Rng): void {
  const used = new Set(db.rows<{ name: string }>('SELECT name FROM player').map((p) => p.name));
  for (const c of db.rows<{ id: number; reputation: number }>('SELECT id, reputation FROM club WHERE competition_id = ?', [GLEAGUE])) {
    const nums = new Set(db.rows<{ number: number }>('SELECT number FROM player WHERE club_id = ? AND retired = 0 AND number IS NOT NULL', [c.id]).map((x) => x.number));
    let n = db.rows<{ n: number }>('SELECT COUNT(*) AS n FROM player WHERE club_id = ? AND retired = 0', [c.id])[0]!.n;
    while (n < 12) {
      const fa = db.rows<{ id: number }>(
        `SELECT p.id FROM player p JOIN player_attributes a ON a.player_id = p.id AND a.season = ? WHERE p.club_id IS NULL AND p.retired = 0 AND p.youth = 0
         AND ? - p.birth_year <= 23 AND p.potential_est >= 62 AND a.ovr BETWEEN 50 AND 66 AND p.id NOT IN (SELECT player_id FROM precontract) ORDER BY p.potential_est DESC LIMIT 1`,
        [season, season],
      )[0];
      let pid: number;
      if (fa && rng.chance(0.7)) {
        pid = fa.id;
        db.exec('UPDATE player SET club_id = ?, number = ? WHERE id = ?', [c.id, freeNumber(rng, nums), pid]);
        db.exec("INSERT INTO transfer (season, day, player_id, from_club, to_club, fee, salary, until, kind) VALUES (?,0,?,NULL,?,0,NULL,NULL,'libre')", [season, pid, c.id]);
      } else {
        pid = insertPlayer(db, gleaguePlayer(rng, rng.pick(POSITIONS), rng.pick([20, 21, 22, 22, 23, 24]), (c.reputation - 66) / 2, season, used), c.id, freeNumber(rng, nums), season);
      }
      gleagueContract(db, pid, c.id, season, rng);
      n++;
    }
  }
}
