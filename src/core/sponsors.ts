/**
 * Patrocinadores (v0.17). Al empezar cada temporada tu club recibe ofertas: un patrocinador principal (3 ofertas)
 * y dos secundarios (4 ofertas para dos huecos). v0.18: marcas reales, ofertas simuladas (no son acuerdos reales).
 *
 * Cada oferta paga, al cerrar la temporada, una parte fija más un variable por el % de victorias (todo en fracción
 * del presupuesto base del club y algo más con más reputación). La principal puede ser:
 *  - «fijo»: todo seguro (0,085 del presupuesto);
 *  - «por resultados»: 0,045 + 0,11 × % de victorias (a un 50 % de victorias paga 0,10; a un 75 %, 0,127);
 *  - «nombre»: 0,11 fijo, pero el club pasa a llamarse con la marca.
 * Cada secundario: 0,012-0,02 fijo o 0,006 + 0,03 × % de victorias. Si no eliges, cobras el patrocinio genérico de
 * siempre (0,06 + 0,10 × % de victorias), que a un 50 % es 0,11: con buenos acuerdos se gana algo más.
 * Los demás clubes siguen con el patrocinio genérico.
 */
import { Rng, mixSeed } from './rng';
import type { Db } from './schema';
import { getSetting, setSetting } from './schema';
import { CLUB_BASE } from './organization';

export type SponsorKind = 'fijo' | 'resultados' | 'nombre';
export interface SponsorOffer { id: string; slot: 'principal' | 'secundario'; brand: string; sector: string; kind: SponsorKind; fixed: number; perWin: number }
export interface SponsorState { season: number; offers: SponsorOffer[]; chosen: string[]; locked: boolean }

/**
 * v0.18: marcas reales (lo pidió el usuario). Las OFERTAS son simuladas: ninguna de estas empresas patrocina de verdad
 * a tu club ni ha hecho esta oferta; así se indica en el juego.
 */
const MAIN_BRANDS: [string, string][] = [
  ['Movistar', 'telecomunicaciones'], ['Endesa', 'energía'], ['Iberdrola', 'energía'], ['Repsol', 'energía'], ['Mapfre', 'seguros'],
  ['Banco Santander', 'banca'], ['CaixaBank', 'banca'], ['BBVA', 'banca'], ['Vodafone', 'telecomunicaciones'], ['Orange', 'telecomunicaciones'],
  ['El Corte Inglés', 'grandes almacenes'], ['Naturgy', 'energía'], ['Cupra', 'automoción'], ['Kia', 'automoción'], ['Hyundai', 'automoción'],
];
const SECOND_BRANDS: [string, string][] = [
  ['Estrella Damm', 'cerveza'], ['Mahou', 'cerveza'], ['Coca-Cola', 'refrescos'], ['Cola Cao', 'alimentación'], ['Spalding', 'material deportivo'],
  ['Joma', 'ropa deportiva'], ['Decathlon', 'deportes'], ['Burger King', 'restauración'], ['Telepizza', 'restauración'], ['Vueling', 'aerolínea'],
  ['Iberia', 'aerolínea'], ['Renfe', 'transporte'], ['Securitas Direct', 'seguridad'], ['Font Vella', 'agua mineral'], ['Seur', 'logística'],
];
/** Las marcas inventadas de la 0.17 (ofertas sin firmar con ellas se cambian por marcas reales). */
const OLD_BRANDS = ['Norvalia', 'Termasur', 'Grupo Alcedo', 'Brivex', 'Ondaval', 'Lacuna Energía', 'Ibermont', 'Valtria', 'Solaria Norte', 'Aurenza', 'Nexalia', 'Marvento',
  'Cerdial', 'Ganvel', 'Ostria', 'Pandoro Hornos', 'Clínicas Velia', 'Autos Brenta', 'Taller Ruedo', 'Hoteles Cima', 'Viajes Altamar', 'Fibrón', 'Lácteos Verdal', 'Ferretería Olmo'];

const key = (season: number, clubId: number) => `sponsors.${season}.${clubId}`;
const repF = (rep: number) => Math.max(0.85, Math.min(1.2, 0.85 + (0.35 * (rep - 40)) / 50));

function makeOffers(seed: number, season: number, clubId: number, rep: number): SponsorOffer[] {
  const rng = new Rng(mixSeed(seed, season * 7919 + clubId));
  const f = repF(rep);
  const r2 = (x: number) => Math.round(x * 10000) / 10000;
  const mains = [...MAIN_BRANDS].sort(() => rng.next() - 0.5).slice(0, 3);
  const kinds: SponsorKind[] = ['fijo', 'resultados', 'nombre'];
  const out: SponsorOffer[] = mains.map(([brand, sector], i) => {
    const kind = kinds[i]!;
    const jit = 0.95 + 0.1 * rng.next();
    return { id: `p${i}`, slot: 'principal', brand, sector, kind, fixed: r2((kind === 'fijo' ? 0.085 : kind === 'resultados' ? 0.045 : 0.11) * f * jit), perWin: kind === 'resultados' ? r2(0.11 * f * jit) : 0 };
  });
  const secs = [...SECOND_BRANDS].sort(() => rng.next() - 0.5).slice(0, 4);
  secs.forEach(([brand, sector], i) => {
    const variable = i % 2 === 1;
    out.push({ id: `s${i}`, slot: 'secundario', brand, sector, kind: variable ? 'resultados' : 'fijo', fixed: r2((variable ? 0.006 : 0.012 + 0.008 * rng.next()) * f), perWin: variable ? r2(0.03 * f) : 0 });
  });
  return out;
}

/** Las ofertas y lo elegido para una temporada (las crea la primera vez). */
export function sponsorState(db: Db, clubId: number, season: number): SponsorState {
  const raw = getSetting(db, key(season, clubId));
  if (raw) {
    const st = JSON.parse(raw) as SponsorState;
    if (st.locked || !st.offers.some((o) => OLD_BRANDS.includes(o.brand))) return st;
  }
  const u = db.rows<{ seed: number }>('SELECT seed FROM universe')[0]!;
  const rep = db.rows<{ reputation: number }>('SELECT reputation FROM club WHERE id = ?', [clubId])[0]?.reputation ?? 50;
  const st: SponsorState = { season, offers: makeOffers(u.seed, season, clubId, rep), chosen: [], locked: false };
  setSetting(db, key(season, clubId), JSON.stringify(st));
  return st;
}

/** Lo que pagan los acuerdos firmados (null si no hay ninguno: patrocinio genérico). */
export function sponsorIncome(db: Db, clubId: number, season: number, base: number, wp: number): number | null {
  const raw = getSetting(db, key(season, clubId));
  if (!raw) return null;
  const st = JSON.parse(raw) as SponsorState;
  if (!st.chosen.length) return null;
  const deals = st.offers.filter((o) => st.chosen.includes(o.id));
  return Math.round((base * deals.reduce((a, o) => a + o.fixed + o.perWin * wp, 0)) / 1000) * 1000;
}

/** Firmar las ofertas elegidas (1 principal y hasta 2 secundarios). Una vez firmado no se cambia esa temporada. */
export function signSponsors(db: Db, clubId: number, season: number, ids: string[]): { ok: boolean; message: string } {
  const st = sponsorState(db, clubId, season);
  if (st.locked) return { ok: false, message: 'Ya firmaste los patrocinadores de esta temporada.' };
  const picks = st.offers.filter((o) => ids.includes(o.id));
  const mains = picks.filter((o) => o.slot === 'principal');
  const secs = picks.filter((o) => o.slot === 'secundario');
  if (mains.length !== 1) return { ok: false, message: 'Elige un patrocinador principal.' };
  if (secs.length > 2) return { ok: false, message: 'Como mucho dos secundarios.' };
  st.chosen = picks.map((o) => o.id);
  st.locked = true;
  setSetting(db, key(season, clubId), JSON.stringify(st));
  const main = mains[0]!;
  // Si el año pasado el principal daba nombre al club y este no, el club recupera su nombre anterior.
  const prevRaw = getSetting(db, key(season - 1, clubId));
  const prev = prevRaw ? (JSON.parse(prevRaw) as SponsorState) : null;
  const prevMain = prev?.offers.find((o) => prev.chosen.includes(o.id) && o.slot === 'principal');
  if (prevMain?.kind === 'nombre' && !(main.kind === 'nombre' && main.brand === prevMain.brand)) {
    const c = db.rows<{ name: string; base_name: string | null }>('SELECT name, base_name FROM club WHERE id = ?', [clubId])[0]!;
    if (c.base_name && c.name.startsWith(prevMain.brand)) db.exec('UPDATE club SET name = ? WHERE id = ?', [c.base_name, clubId]);
  }
  if (main.kind === 'nombre') {
    const c = db.rows<{ name: string; short: string; base_name: string | null }>('SELECT name, short, base_name FROM club WHERE id = ?', [clubId])[0]!;
    const baseName = c.base_name ?? CLUB_BASE[c.short] ?? c.name;
    db.exec('UPDATE club SET name = ?, base_name = ? WHERE id = ?', [`${main.brand} ${baseName}`, baseName, clubId]);
  }
  const day = db.rows<{ d: number }>('SELECT game_day AS d FROM universe')[0]!.d;
  db.exec('INSERT INTO news (season, day, club_id, kind, text) VALUES (?,?,?,?,?)', [season, day, clubId, 'club', `Patrocinio firmado: ${picks.map((o) => o.brand).join(', ')} (oferta simulada).`]);
  return { ok: true, message: `Firmado con ${picks.map((o) => o.brand).join(', ')}.` };
}
