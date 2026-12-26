/**
 * Plantillas reales de la Liga Endesa 2026-27 (v0.10).
 *
 * Fuente: páginas de plantilla de cada club en acb.com, consultadas el 27 de noviembre de 2026.
 * Reales: dorsal, nombre, posición, altura, nacionalidad, edad y cupo de licencia (JFL, EUR, EUR-F, FIBA-E, COT, EXT).
 * Estimada (no es un dato oficial): la media de cada jugador, puesta a partir de su trayectoria y de su papel en
 * el equipo. En el juego se marca como «Estimado», igual que los atributos, el potencial, el peso y la envergadura.
 * v0.11: medias recalibradas (+2 de base y más para las estrellas y quien tiene mucha valoración esta temporada, según
 * acb.com tras la jornada 9), segundo puesto según la altura y perfil estadístico de la EuroLeague cuando existe.
 * Formato: [dorsal, nombre, puesto, altura en cm, país (ISO), edad, cupo, media estimada, puesto 2, estimados, perfil].
 */
type P5 = 'PG' | 'SG' | 'SF' | 'PF' | 'C';
/** Perfil por 36 minutos (estadísticas reales de la temporada) para dar forma a los atributos. */
export type RealProf = { p: number; r: number; a: number; s: number; b: number; t3: number | null; ft: number | null; w: number };
/**
 * [dorsal (0 = sin dato), nombre, puesto, altura, país, edad, cupo de licencia ('' = el del país), media,
 *  puesto 2 (opcional), campos estimados (opcional: h altura, n nacionalidad, a edad, p puesto, i lesionado), perfil (opcional)].
 */
export type RealRow = [number, string, P5, number, string, number, string, number, (P5 | null)?, string?, (RealProf | null)?];
export const ACB_SOURCE = { name: 'acb.com (plantillas de los clubes)', date: '2026-11-27', season: 2026 };
/** Jugadores que no salen de la fuente general de la ACB, con su propia fuente (v0.12). */
export const ACB_ROW_SOURCES: Record<string, string> = {
  'Luka Božić': 'sin equipo tras su paso por los Guangdong Southern Tigers de China (Germanijak / karlobag.eu, 12-2026); escolta-alero croata de 2,00 nacido el 29-4-1996, primer quinteto de la ACB 2025-26 con Granada (Wikipedia). Media estimada',
  "D'Angelo Russell": 'juega en los Shanghai Sharks de China, una liga que no está en el juego, tras dejarle los Grizzlies (Bleacher Report, 30-9-2026); base de 1,93 nacido en 1996. Media estimada',
  'Pierria Henry': 'base estadounidense de 1,96 (exBaskonia). Añadido como agente libre a petición del usuario: no hemos podido confirmar en qué equipo está ahora. Media estimada',
  'Russell Westbrook': 'en la realidad se retiró en agosto de 2026 (NBA.com). Añadido como agente libre a petición del usuario, como si volviera. Media estimada',
  'Bol Bol': 'agente libre en la NBA (RealGM, 12-2026: sin equipo NBA tras los Suns; juega fuera, en una liga que no está en el juego). Pívot de 2,21 nacido el 16-11-1999 (RealGM). Media estimada por el juego',
  'Kassius Robertson': 'rescinde con el MoraBanc Andorra (oficial, 26-12-2026) y ficha por el Bilbao Basket (indicado por el usuario, 26-12-2026)',
  'Killian Hayes': 'FC Barcelona (oficial, 12-2026): base de 1,95 y 25 años, estadounidense con pasaporte francés; llega libre y firma hasta el 30-6-2027. La media es una estimación del juego',
  'Elias Valtonen': 'fichaje por el MoraBanc Andorra indicado por el usuario (17-12-2026); en agosto de 2026 firmó con el Valencia un contrato no garantizado (Eurohoops). Alero finlandés de 2,01 nacido el 11-6-1999 (RealGM)',
  'Mike Tobey': 'acuerdo con el Unicaja (Eurohoops, 14-12-2026); pívot de 2,13 con licencia de Eslovenia nacido el 10-10-1994 (acb.com)',
  'Stefan Joksimovic': 'acb.com (Kosner Baskonia); media subida a petición del usuario (17-12-2026): está jugando a buen nivel en la ACB y la Euroliga y aparece entre los 3 primeros de las previsiones del draft de 2027 (hoopsimulator, mocknbadraft)',
  'Dain Dainja': 'acb.com (novedades de la jornada 12, 12-2026): refuerza el juego interior del Barça hasta final de temporada; altura y nacimiento (16-7-2002), RealGM',
  'Max Shulga': 'acb.com (plantillas de los clubes); cesión del Real Madrid al La Laguna Tenerife hasta final de temporada según Solobasket (14-12-2026) y el usuario (15-12-2026)',
  'Nemanja Nedovic': 'fichaje por el Unicaja indicado por el usuario (15-12-2026), aún sin anuncio oficial; puesto, altura (1,92) y nacimiento (16-6-1991), Euroleague y RealGM',
  'Jordan Sakho': 'vuelve al Río Breogán (indicado por el usuario, 15-12-2026; acb.com lo cita con el Breogán en la jornada 11); pívot congoleño de 2,07 nacido el 4-4-1997 (acb.com)',
  'Maksim Salash': 'acb.com y Flashscore (fichaje por el Monbus Obradoiro, 11-2026); ala-pívot bielorruso de 2,06 nacido el 6-5-1996 (FIBA)',
  'Melvin Ejim': 'acb.com («Melvin Ejim, de Lleida... ¡a Zaragoza!», 8-12-2026): ficha por el Casademont Zaragoza hasta final de temporada',
  'Zach Perrin': 'Eurohoops (23-11-2026) y Gasteiz Hoy: deja el Lleida y ficha por el Baskonia hasta 2030',
  'Rolands Smits': 'Eurohoops (fichaje oficial por Baskonia hasta final de temporada, 11-11-2026)',
  'Trae Bell-Haynes': 'acb.com (plantillas de los clubes); perfil ajustado según el criterio del usuario (5-12-2026): se genera más sus tiros y es mejor pasador',
  'Miguel González': 'acb.com (plantillas de los clubes); puestos (alero y ala-pívot), perfil defensivo (criterio del usuario, 5-12-2026) y tiro exterior algo mejor que la media (criterio del usuario, 6-12-2026)',
  'Nico Brussino': 'acb.com (plantillas de los clubes); perfil todoterreno según el criterio del usuario (5-12-2026)',
  'Justin Jaworski': 'acb.com (plantillas de los clubes); puesto (solo escolta) y perfil (más tirador, peor defensor) según el criterio del usuario (5-12-2026)',
  'Matija Lukic': 'acb.com (plantillas de los clubes); puestos (alero y escolta) según el criterio del usuario (5-12-2026)',
  'Isaac Nogués': 'acb.com (plantillas de los clubes); perfil de especialista defensivo, de los mejores defensores españoles y casi nulo en ataque, según el criterio del usuario (12-12-2026)',
};
/**
 * v0.15: ajustes de perfil indicados por el usuario (no salen de la fuente; se avisa en la ficha). Cada atributo
 * queda en la media del jugador más ese valor (si es positivo, al menos 3 más que antes; si es negativo, al menos 3
 * menos); la media del jugador se recalcula con ellos. Los puestos van en la fila.
 */
const NOGUES: Record<string, number> = { perd: 30, hlpd: 20, stl: 14, ant: 16, pnr: 16, intd: 10, str: 6, agi: 8, sht3: -14, sht2: -12, drive: -12, fin: -10, cre: -12, hdl: -6, offb: -10, ft: -8 };
export const USER_TWEAKS: Record<string, { attrs?: Record<string, number>; pos1?: P5; pos2?: P5 | null }> = {
  'Trae Bell-Haynes': { attrs: { cre: 8, hdl: 4, drive: 2, pas: 8, vis: 8 } },
  'Miguel González': { attrs: { perd: 8, hlpd: 6, intd: 4, stl: 2, ant: 3, sht3: 4 }, pos1: 'SF', pos2: 'PF' },
  'Nico Brussino': { attrs: { pas: 3, vis: 3, dreb: 4, perd: 2, intd: 2, hlpd: 3 }, pos1: 'SF', pos2: 'PF' },
  'Justin Jaworski': { attrs: { sht3: 10, offb: 6, perd: -10, intd: -12, hlpd: -6, pnr: -6 }, pos1: 'SG', pos2: null },
  'Matija Lukic': { pos1: 'SF', pos2: 'SG' },
  'Isaac Nogués': { attrs: NOGUES },
};
/** v0.23: Isaac Nogués, especialista defensivo (criterio del usuario, 12-12-2026). */
export const USER_TWEAKS_V023: Record<string, Record<string, number>> = { 'Isaac Nogués': NOGUES };
/** v0.16: ajustes nuevos (para aplicarlos una vez en partidas ya empezadas). */
export const USER_TWEAKS_V016: Record<string, Record<string, number>> = {
  'Miguel González': { sht3: 4 },
};
export const ACB_ROSTERS: Record<string, RealRow[]> = {
  RMA: [
    [1, "Nick Smith Jr.", "SG", 188, "US", 22, "EXT", 68, "PG", "r", {"p": 20.5, "r": 4.5, "a": 2.9, "s": 1.05, "b": 0.26, "t3": 0.407, "ft": 0.867, "w": 0.55}],
    [2, "Max Shulga", "SG", 196, "UA", 24, "JFL", 63, null, "r", null],
    [3, "Timothé Luwawu-Cabarrot", "SF", 198, "FR", 31, "EUR", 77, "SG", "r", {"p": 18.4, "r": 3.5, "a": 1.5, "s": 0.94, "b": 0.0, "t3": 0.309, "ft": 0.828, "w": 1}],
    [4, "Jaime Pradilla", "PF", 202, "ES", 25, "JFL", 73, "SF", "r", {"p": 11.4, "r": 8.0, "a": 4.3, "s": 1.21, "b": 0.17, "t3": 0.208, "ft": 0.917, "w": 0.83}],
    [6, "Alberto Abalde", "SF", 202, "ES", 30, "JFL", 69, null, "r", {"p": 14.4, "r": 4.6, "a": 3.3, "s": 0.95, "b": 0.0, "t3": 0.5, "ft": 0.818, "w": 1}],
    [7, "Facu Campazzo", "PG", 181, "ES", 35, "EUR", 82, null, "r", {"p": 17.5, "r": 4.2, "a": 8.8, "s": 1.01, "b": 0.4, "t3": 0.395, "ft": 0.952, "w": 0.72}],
    [8, "Chuma Okeke", "PF", 201, "US", 28, "EXT", 69, "SF", "r", {"p": 14.2, "r": 5.9, "a": 2.1, "s": 1.53, "b": 0.61, "t3": 0.434, "ft": 0.5, "w": 0.94}],
    [9, "Gabriele Procida", "SF", 201, "IT", 24, "EUR", 71, null, "r", {"p": 15.5, "r": 4.4, "a": 0.5, "s": 1.09, "b": 0.27, "t3": 0.407, "ft": 0.833, "w": 0.53}],
    [12, "Theo Maledon", "PG", 195, "FR", 25, "EUR", 81, "SG", "r", {"p": 26.2, "r": 6.1, "a": 7.7, "s": 0.65, "b": 0.52, "t3": 0.367, "ft": 0.911, "w": 1}],
    [14, "Gabriel Deck", "SF", 198, "ES", 31, "EUR", 77, "SG", "r", {"p": 2.1, "r": 2.8, "a": 0.7, "s": 0.0, "b": 0.0, "t3": 0.0, "ft": 0.5, "w": 0.2}],
    [20, "Mikael Jantunen", "PF", 204, "FI", 26, "EUR", 73, null, "r", {"p": 13.0, "r": 5.2, "a": 2.1, "s": 0.46, "b": 0.23, "t3": 0.412, "ft": 0.8, "w": 0.63}],
    [22, "Edy Tavares", "C", 220, "CV", 34, "JFL", 80, null, "r", {"p": 16.3, "r": 11.9, "a": 0.6, "s": 1.11, "b": 1.86, "t3": null, "ft": 0.714, "w": 1}],
    [23, "Sergio Llull", "SG", 190, "ES", 38, "JFL", 68, "PG", "r", {"p": 12.0, "r": 2.4, "a": 7.2, "s": 1.8, "b": 0.0, "t3": 0.3, "ft": 0.833, "w": 0.24}],
    [24, "Andrés Feliz", "PG", 188, "ES", 29, "EUR", 77, null, "r", {"p": 22.0, "r": 5.8, "a": 6.1, "s": 1.06, "b": 0.35, "t3": 0.456, "ft": 0.833, "w": 1}],
    [30, "Damian Jones", "C", 208, "US", 31, "EXT", 72, "PF", "r", {"p": 19.0, "r": 7.7, "a": 0.6, "s": 0.94, "b": 0.75, "t3": 0.429, "ft": 0.667, "w": 0.76}],
    [33, "Olivier Sarr", "C", 208, "FR", 27, "EUR", 72, "PF", "r", null],
  ],
  FCB: [
    [0, "Kevin Punter", "SG", 193, "RS", 33, "EUR-F", 80, null, "r", {"p": 23.8, "r": 3.0, "a": 3.6, "s": 1.34, "b": 0.0, "t3": 0.36, "ft": 0.912, "w": 0.96}],
    [1, "Umoja Gibson", "PG", 185, "BG", 28, "EUR", 68, null, "r", {"p": 21.0, "r": 5.0, "a": 6.2, "s": 1.25, "b": 0.0, "t3": 0.484, "ft": 0.917, "w": 0.58}],
    [2, "Tyrese Martin", "SF", 198, "US", 27, "EXT", 75, "SG", "r", {"p": 13.7, "r": 7.1, "a": 2.3, "s": 1.53, "b": 0.33, "t3": 0.294, "ft": 0.667, "w": 1}],
    [3, "Stanley Umude", "SF", 198, "NG", 27, "COT", 71, "SG", "r", {"p": 13.7, "r": 5.5, "a": 1.1, "s": 2.57, "b": 0.48, "t3": 0.486, "ft": 0.538, "w": 0.9}],
    [5, "Justin Robinson", "PG", 185, "US", 29, "EXT", 72, null, "r", {"p": 24.0, "r": 2.8, "a": 7.0, "s": 1.26, "b": 0.11, "t3": 0.425, "ft": 0.795, "w": 1}],
    [8, "Darío Brizuela", "SG", 188, "ES", 31, "JFL", 73, "PG", "r", {"p": 17.4, "r": 4.2, "a": 4.4, "s": 0.42, "b": 0.14, "t3": 0.268, "ft": 0.667, "w": 1}],
    [10, "Agustín Ubal", "SG", 198, "IT", 23, "JFL", 64, "SF", "r", {"p": 8.4, "r": 4.5, "a": 1.3, "s": 1.29, "b": 0.0, "t3": 0.0, "ft": 0.778, "w": 0.22}],
    [13, "Olivier Nkamhoua", "PF", 203, "FI", 26, "EUR", 71, null, "r", {"p": 11.7, "r": 7.8, "a": 2.2, "s": 1.3, "b": 0.74, "t3": 0.25, "ft": 0.615, "w": 0.78}],
    [17, "Juan Núñez", "PG", 191, "ES", 22, "JFL", 71, "SG", "r", {"p": 11.5, "r": 8.4, "a": 10.0, "s": 2.3, "b": 0.0, "t3": 0.0, "ft": 1.0, "w": 0.19}],
    [20, "Tosan Evbuomwan", "PF", 203, "GB", 25, "EUR-F", 73, null, "r", {"p": 11.2, "r": 9.6, "a": 2.2, "s": 0.96, "b": 0.96, "t3": 0.0, "ft": 0.385, "w": 0.45}],
    [22, "Olek Balcerowski", "C", 216, "PL", 25, "JFL", 76, null, "r", {"p": 16.3, "r": 4.9, "a": 1.4, "s": 0.79, "b": 1.59, "t3": null, "ft": 0.816, "w": 0.91}],
    [24, "Justin Minaya", "SF", 196, "DO", 27, "COT", 66, "SG", "r", {"p": 8.8, "r": 6.3, "a": 1.1, "s": 1.51, "b": 0.43, "t3": 0.6, "ft": 0.25, "w": 0.67}],
    [32, "Josh Nebo", "C", 206, "SI", 29, "EUR", 74, "PF", "r", {"p": 12.2, "r": 12.2, "a": 1.3, "s": 0.32, "b": 0.95, "t3": 0.0, "ft": 0.655, "w": 0.91}],
    [44, "Joel Parra", "SF", 202, "ES", 26, "JFL", 73, null, "r", {"p": 13.5, "r": 5.4, "a": 2.0, "s": 1.28, "b": 0.23, "t3": 0.423, "ft": 0.727, "w": 1}],
    [55, "Yoan Makoundou", "PF", 207, "FR", 26, "EUR", 68, null, "r", null],
  ],
  VBC: [
    [0, "TJ Shorts", "PG", 175, "MK", 29, "EUR-F", 81, null, "r", {"p": 25.3, "r": 3.1, "a": 9.0, "s": 1.54, "b": 0.11, "t3": 0.429, "ft": 0.741, "w": 1}],
    [1, "Kameron Taylor", "SF", 198, "US", 32, "EXT", 74, "SG", "r", {"p": 17.4, "r": 6.4, "a": 3.1, "s": 1.19, "b": 0.22, "t3": 0.404, "ft": 0.8, "w": 1}],
    [2, "Josep Puerto", "SG", 199, "ES", 27, "JFL", 71, "SF", "r", {"p": 14.8, "r": 3.4, "a": 1.2, "s": 0.71, "b": 0.36, "t3": 0.452, "ft": 0.889, "w": 0.81}],
    [3, "Nate Reuvers", "PF", 211, "HU", 28, "EUR", 73, "C", "r", {"p": 18.8, "r": 6.4, "a": 1.0, "s": 0.96, "b": 0.32, "t3": 0.333, "ft": 0.643, "w": 0.45}],
    [5, "Mario Saint-Supery", "PG", 194, "ES", 20, "JFL", 71, "SG", "r", {"p": 8.8, "r": 3.4, "a": 2.7, "s": 1.46, "b": 0.0, "t3": 0.263, "ft": 1.0, "w": 0.59}],
    [7, "Álvaro Cárdenas", "PG", 187, "ES", 24, "JFL", 69, null, "r", {"p": 10.4, "r": 4.7, "a": 7.8, "s": 0.47, "b": 0.0, "t3": 0.5, "ft": 0.8, "w": 0.61}],
    [8, "Dylan Osetkowski", "PF", 206, "DE", 30, "EUR", 72, null, "r", {"p": 10.2, "r": 6.4, "a": 1.9, "s": 1.37, "b": 0.25, "t3": 0.339, "ft": 0.75, "w": 1}],
    [10, "Omari Moore", "PG", 198, "MK", 26, "EUR-F", 72, "SG", "r", {"p": 10.2, "r": 5.1, "a": 6.7, "s": 1.07, "b": 0.54, "t3": 0.1, "ft": 0.833, "w": 0.54}],
    [12, "Armoni Brooks", "SG", 194, "US", 28, "EXT", 72, null, "r", {"p": 24.2, "r": 5.6, "a": 1.9, "s": 0.83, "b": 0.12, "t3": 0.394, "ft": 0.833, "w": 1}],
    [13, "Neal Sako", "C", 210, "FR", 28, "EUR", 71, null, "r", {"p": 15.7, "r": 13.8, "a": 1.7, "s": 1.02, "b": 0.15, "t3": 0.0, "ft": 0.444, "w": 0.99}],
    [16, "Mo Gueye", "C", 206, "SN", 28, "COT", 66, "PF", "r", {"p": 10.4, "r": 8.0, "a": 0.0, "s": 0.0, "b": 1.6, "t3": 0.5, "ft": 0.111, "w": 0.18}],
    [20, "Gonzalo Corbalán", "SG", 193, "ES", 24, "EUR", 64, null, "r", {"p": 10.8, "r": 5.5, "a": 3.4, "s": 1.27, "b": 0.21, "t3": 0.25, "ft": 0.846, "w": 0.68}],
    [23, "Lucas Marí", "SG", 197, "ES", 21, "JFL", 60, null, "r", null],
    [33, "Nikola Mirotic", "PF", 208, "ES", 35, "JFL", 80, "C", "r", {"p": 26.8, "r": 7.2, "a": 1.5, "s": 0.87, "b": 0.65, "t3": 0.405, "ft": 0.947, "w": 0.66}],
    [41, "Jasiel Rivero", "PF", 206, "ES", 32, "EUR", 66, null, "r", {"p": 14.5, "r": 8.3, "a": 1.5, "s": 2.39, "b": 0.92, "t3": 0.25, "ft": 0.714, "w": 0.78}],
    [77, "Yankuba Sima", "C", 211, "ES", 30, "JFL", 71, null, "r", null],
  ],
  UNI: [
    [0, "Tyson Pérez", "PF", 202, "ES", 30, "JFL", 71, "SF", "r", null],
    [3, "Yannick Nzosa", "C", 208, "CD", 22, "JFL", 66, "PF", "r", null],
    [4, "Tyler Kalinoski", "SG", 193, "US", 33, "EUR", 69, null, "r", null],
    [7, "Jonathan Barreiro", "SF", 203, "ES", 29, "JFL", 66, "PF", "r", null],
    [8, "Ignas Brazdeikis", "SF", 201, "LT", 27, "EUR", 74, null, "r", null],
    [9, "Alberto Díaz", "PG", 190, "ES", 32, "JFL", 71, null, "r", null],
    [13, "Simonas Lukosius", "SF", 200, "LT", 24, "EUR", 66, null, "r", null],
    [14, "Nihad Djedovic", "SG", 197, "DE", 36, "JFL", 60, null, "r", null],
    [17, "Amine Noua", "PF", 202, "FR", 29, "EUR", 76, "SF", "r", null],
    [19, "Melwin Pantzar", "PG", 190, "SE", 26, "JFL", 71, null, "r", null],
    [21, "Matt Thomas", "SG", 191, "US", 32, "EXT", 65, null, "r", null],
    [24, "Cameron Hunt", "SG", 191, "US", 29, "EXT", 74, null, "r", null],
    [41, "Willy Hernangómez", "C", 210, "ES", 32, "JFL", 76, null, "r", null],
    [45, "David Kravish", "C", 208, "BG", 34, "EUR", 69, "PF", "r", null],
    [55, "Kendrick Perry", "PG", 183, "ME", 33, "EUR-F", 76, null, "r", null],
  ],
  BAS: [
    [25, "Zach Perrin", "C", 208, "FR", 22, "EUR", 70, "PF", "r", null],
    [1, "AJ Lawson", "SF", 200, "JM", 26, "COT", 73, null, "r", {"p": 16.2, "r": 3.9, "a": 2.8, "s": 0.22, "b": 0.33, "t3": 0.329, "ft": 0.651, "w": 1}],
    [2, "Kobi Simmons", "PG", 196, "CI", 29, "COT", 76, "SG", "r", {"p": 13.8, "r": 3.7, "a": 5.5, "s": 0.37, "b": 0.12, "t3": 0.188, "ft": 0.846, "w": 1}],
    [3, "DJ Stewart Jr.", "SF", 197, "MK", 27, "EUR-F", 72, "SG", "r", null],
    [5, "Chris Duarte", "SG", 196, "DO", 29, "COT", 76, null, "r", {"p": 19.1, "r": 6.1, "a": 3.4, "s": 1.52, "b": 0.51, "t3": 0.42, "ft": 0.929, "w": 0.85}],
    [6, "Stefan Joksimovic", "SG", 201, "SI", 17, "JFL", 68, "SF", "r", {"p": 14.2, "r": 4.5, "a": 5.6, "s": 1.51, "b": 0.22, "t3": 0.25, "ft": 0.692, "w": 0.67}],
    [7, "Rodions Kurucs", "PF", 203, "LV", 28, "JFL", 69, null, "r", {"p": 8.8, "r": 7.0, "a": 5.4, "s": 1.3, "b": 0.0, "t3": 0.286, "ft": 0.706, "w": 0.89}],
    [8, "Tadas Sedekerskis", "PF", 206, "LT", 28, "JFL", 73, null, "r", {"p": 19.8, "r": 9.2, "a": 0.6, "s": 1.12, "b": 0.0, "t3": 0.5, "ft": 1.0, "w": 0.52}],
    [10, "Matteo Spagnolo", "SG", 192, "IT", 23, "JFL", 71, null, "r", {"p": 12.1, "r": 2.8, "a": 4.7, "s": 0.2, "b": 0.0, "t3": 0.353, "ft": 0.786, "w": 0.73}],
    [12, "Damion Baugh", "PG", 191, "CD", 25, "COT", 72, "SG", "r", {"p": 11.4, "r": 3.2, "a": 7.4, "s": 1.54, "b": 0.15, "t3": 0.136, "ft": 0.688, "w": 0.94}],
    [21, "Marcio Santos", "C", 204, "BR", 23, "EXT", 63, "PF", "r", {"p": 18.2, "r": 8.8, "a": 1.6, "s": 1.57, "b": 0.31, "t3": 0.25, "ft": 0.818, "w": 0.46}],
    [25, "Clement Frisch", "PF", 201, "FR", 24, "EUR", 66, "SF", "r", {"p": 13.1, "r": 4.9, "a": 2.1, "s": 1.27, "b": 1.27, "t3": 0.368, "ft": 0.7, "w": 0.68}],
    [35, "Kenneth Faried", "C", 203, "US", 36, "EXT", 70, "PF", "r", {"p": 14.6, "r": 11.5, "a": 1.7, "s": 1.22, "b": 2.13, "t3": 0.143, "ft": 0.655, "w": 0.95}],
    [0, "Rolands Smits", "PF", 208, "LV", 31, "JFL", 70, "C", "r", null],
    [0, "Markus Howard", "SG", 179, "US", 27, "EXT", 77, "PG", "r", null],
  ],
  CAN: [
    [1, "TJ Bamba", "SF", 201, "US", 25, "EXT", 65, null, "r", null],
    [2, "Kyle Guy", "SG", 188, "US", 29, "EXT", 76, "PG", "r", null],
    [3, "Jaime Fernández", "SG", 186, "ES", 33, "JFL", 71, "PG", "r", null],
    [4, "Wesley Van Beck", "SG", 192, "AZ", 30, "EUR-F", 66, null, "r", null],
    [6, "Bruno Fitipaldo", "PG", 183, "IT", 35, "EUR", 68, null, "r", null],
    [7, "Xabi López-Arostegui", "SF", 200, "ES", 29, "JFL", 71, null, "r", null],
    [9, "Marcelinho Huertas", "PG", 191, "IT", 43, "EUR", 73, "SG", "r", null],
    [16, "Emilis Prekevicius", "SG", 194, "LT", 18, "EUR", 52, null, "r", null],
    [17, "Jaume Seguí", "SF", 196, "ES", 18, "JFL", 52, "SG", "r", null],
    [19, "Giorgi Shermadini", "C", 217, "GE", 37, "EUR-F", 66, null, "r", null],
    [21, "Tim Abromaitis", "PF", 203, "US", 37, "EUR", 66, null, "r", null],
    [22, "Ethan Happ", "C", 208, "MK", 30, "EUR-F", 71, "PF", "r", null],
    [32, "Vince Hunter", "C", 203, "US", 32, "EXT", 71, "PF", "r", null],
    [33, "Héctor Alderete", "SF", 203, "ES", 24, "JFL", 62, "PF", "r", null],
    [42, "Aaron Doornekamp", "PF", 201, "NL", 40, "EUR", 62, "SF", "r", null],
    [47, "Arturs Kurucs", "PG", 193, "LV", 26, "JFL", 63, "SG", "r", null],
  ],
  MUR: [
    [0, "Souley Boum", "PG", 190, "GN", 27, "COT", 71, null, "r", null],
    [1, "Michael Forrest", "PG", 183, "JM", 26, "COT", 71, null, "r", null],
    [2, "Sander Raieste", "SF", 201, "EE", 27, "JFL", 66, null, "r", null],
    [4, "Kaiser Gates", "PF", 201, "US", 30, "EXT", 68, "SF", "r", null],
    [6, "Juani Marcos", "PG", 190, "IT", 26, "EUR", 65, null, "r", null],
    [8, "Howard Sant-Roos", "SF", 201, "CU", 35, "EUR", 69, null, "r", null],
    [12, "Jonah Radebaugh", "PG", 191, "ME", 29, "FIBA-E", 68, "SG", "r", null],
    [13, "Wilhelm Falk", "SG", 203, "SE", 23, "JFL", 64, "SF", "r", null],
    [15, "Emanuel Cate", "C", 207, "RO", 29, "JFL", 68, "PF", "r", null],
    [16, "Rubén López de la Torre", "PF", 201, "ES", 24, "JFL", 60, "SF", "r", null],
    [20, "Jean-Marc Pansa", "C", 208, "FR", 29, "EUR", 66, "PF", "r", null],
    [21, "Moussa Diagne", "C", 211, "ES", 32, "JFL", 65, null, "r", null],
    [28, "Marcis Steinbergs", "PF", 208, "LV", 25, "EUR", 63, "C", "r", null],
    [31, "Dylan Ennis", "SG", 188, "RS", 34, "FIBA-E", 69, "PG", "r", null],
    [99, "Toni Nakic", "SF", 201, "HR", 27, "EUR", 69, null, "r", null],
  ],
  JOV: [
    [3, "Boogie Ellis", "SG", 188, "US", 25, "EXT", 71, "PG", "r", null],
    [2, "Yannick Kraag", "SF", 202, "NL", 24, "JFL", 64, null, "r", null],
    [4, "Eli Ndiaye", "PF", 204, "ES", 22, "JFL", 63, null, "r", null],
    [9, "Ricky Rubio", "PG", 189, "ES", 36, "JFL", 72, null, "r", null],
    [10, "Nico Laprovittola", "PG", 190, "IT", 36, "EUR", 72, null, "r", null],
    [12, "Ludde Hakanson", "PG", 189, "SE", 30, "JFL", 68, null, "r", null],
    [18, "Álex Reyes", "SF", 202, "ES", 32, "JFL", 63, null, "r", null],
    [19, "Emir Sulejmanovic", "PF", 205, "FI", 31, "EUR", 66, null, "r", null],
    [20, "Adrián Torres", "SF", 203, "ES", 20, "JFL", 60, "PF", "r", null],
    [32, "Isaac Nogués", "SG", 196, "ES", 22, "JFL", 61, null, "r", null],
    [33, "Dani Osayi", "C", 206, "ES", 17, "JFL", 52, "PF", "r", null],
    [35, "Simon Birgander", "C", 209, "SE", 29, "EUR", 67, null, "r", null],
    [44, "Ante Tomic", "C", 217, "HR", 39, "EUR", 64, null, "r", null],
    [55, "Kwan Cheatham", "PF", 206, "US", 31, "EUR", 68, null, "r", null],
  ],
  BLB: [
    [3, "Margiris Normantas", "SG", 194, "LT", 29, "EUR", 68, null, "r", null],
    [7, "Harald Frey", "PG", 188, "NO", 29, "EUR", 67, null, "r", null],
    [7, "Dan Duscak", "PG", 185, "SI", 24, "JFL", 62, null, "r", null],
    [8, "Nate Darling", "SG", 198, "CA", 28, "EXT", 69, "SF", "r", null],
    [9, "Manex Ansorregi", "SF", 200, "ES", 24, "JFL", 60, null, "r", null],
    [10, "Martin Krampelj", "PF", 206, "SI", 31, "EUR", 66, null, "r", null],
    [11, "Darrun Hilliard", "SG", 198, "US", 33, "EXT", 71, "SF", "r", null],
    [17, "Ondrej Hustak", "C", 212, "CZ", 23, "JFL", 62, null, "r", null],
    [18, "Luke Petrasek", "PF", 208, "PL", 31, "EUR", 66, "C", "r", null],
    [22, "Aleix Font", "SG", 194, "ES", 28, "JFL", 66, null, "r", null],
    [30, "Adam Somogyi", "PG", 193, "HU", 26, "JFL", 63, "SG", "r", null],
    [32, "Tryggvi Hlinason", "C", 215, "IS", 28, "EUR", 74, null, "r", null],
    [34, "Bastien Vautier", "C", 210, "FR", 27, "EUR", 65, null, "r", null],
  ],
  ZAR: [
    [3, "Melvin Ejim", "PF", 201, "NG", 35, "COT", 64, "SF", "r", null],
    [0, "Gabriel Olaseni", "C", 208, "GB", 34, "EUR-F", 64, "PF", "r", null],
    [2, "Trae Bell-Haynes", "PG", 188, "JM", 31, "COT", 69, null, "r", null],
    [3, "Roberts Blumbergs", "PF", 202, "LV", 28, "EUR", 67, "SF", "r", null],
    [4, "Juan García", "PG", 187, "ES", 19, "JFL", 55, null, "r", null],
    [5, "Caleb Homesley", "SG", 198, "US", 29, "EXT", 69, "SF", "r", null],
    [7, "Miguel González", "SF", 203, "ES", 27, "JFL", 62, "PF", "rd", null],
    [8, "Matija Lukic", "SF", 202, "NL", 17, "JFL", 55, "SG", "r", null],
    [9, "Nico Brussino", "SF", 205, "IT", 33, "EUR", 66, "PF", "r", null],
    [10, "Jaime Fernández Bernabé", "PF", 206, "ES", 26, "JFL", 62, null, "r", null],
    [11, "Justin Jaworski", "SG", 190, "US", 27, "EXT", 66, null, "r", null],
    [15, "Laurynas Birutis", "C", 213, "LT", 29, "EUR", 74, null, "r", null],
    [16, "Guillem Vives", "PG", 192, "ES", 33, "JFL", 68, "SG", "rd", null],
    [17, "Sergi García", "PG", 193, "ES", 29, "JFL", 65, "SG", "rd", null],
    [20, "Carlos Alías", "SG", 199, "ES", 21, "JFL", 58, "SF", "r", null],
    [0, "Jilson Bango", "C", 206, "AO", 27, "JFL", 67, "PF", "rhnai", null],
  ],
  BRE: [
    [0, "Edgar Vicedo", "PF", 204, "ES", 32, "JFL", 64, null, "r", null],
    [2, "Aleksa Ilić", "C", 204, "ME", 30, "EUR-F", 66, "PF", "r", null],
    [5, "Tevin Brown", "SF", 195, "US", 28, "EXT", 70, "SG", "r", null],
    [9, "Josep Peris", "SG", 192, "ES", 26, "JFL", 61, null, "r", null],
    [10, "Francis Alonso", "SG", 191, "ES", 30, "JFL", 70, null, "r", null],
    [11, "Andersson García", "PF", 201, "DO", 26, "COT", 66, "SF", "r", null],
    [17, "Aleksandar Aranitovic", "SF", 195, "HR", 28, "EUR", 63, "SG", "r", null],
    [19, "Dominik Mavra", "PG", 195, "HR", 32, "EUR", 69, "SG", "r", null],
    [22, "Danko Brankovic", "C", 217, "HR", 25, "EUR", 71, null, "r", null],
    [23, "Erik Quintela", "PG", 186, "ES", 35, "JFL", 61, null, "r", null],
    [37, "Mihajlo Andric", "PF", 201, "RS", 32, "EUR-F", 64, "SF", "r", null],
    [45, "Rasir Bolton", "PG", 190, "US", 27, "EXT", 72, null, "r", null],
    [88, "Jonathan Kasibabu", "C", 204, "ES", 30, "JFL", 63, "PF", "r", null],
  ],
  ILE: [
    [0, "Darius McGhee", "PG", 174, "AM", 27, "EUR-F", 68, null, "r", null],
    [1, "James Batemon", "SG", 185, "US", 29, "EXT", 73, "PG", "r", null],
    [5, "Oriol Paulí", "SF", 201, "ES", 32, "JFL", 62, null, "r", null],
    [6, "Dani García", "PG", 185, "ES", 28, "JFL", 64, null, "r", null],
    [8, "Mark Hughes", "SG", 199, "US", 29, "EUR", 66, "SF", "r", null],
    [12, "Atoumane Diagne", "C", 215, "SN", 27, "JFL", 66, null, "r", null],
    [13, "Adrià Rodríguez", "PG", 194, "ES", 23, "JFL", 58, "SG", "r", null],
    [14, "Mikel Sanz", "SF", 199, "ES", 27, "JFL", 60, null, "r", null],
    [22, "John Shurna", "PF", 204, "LT", 36, "EUR", 62, null, "r", null],
    [23, "Kur Kuath", "C", 208, "US", 28, "EXT", 66, "PF", "r", null],
    [51, "Pau Torrens", "PG", 190, "ES", 18, "JFL", 50, null, "r", null],
    [55, "Kaspar Finn Martenson", "C", 208, "SE", 21, "EUR", 55, "PF", "r", null],
    [56, "Alexis Pou", "SF", 191, "ES", 21, "JFL", 55, "SG", "r", null],
  ],
  GIR: [
    [0, "Mac McClung", "PG", 189, "US", 27, "EXT", 73, null, "r", null],
    [1, "David N'Guessan", "PF", 206, "NL", 26, "EUR", 68, null, "r", null],
    [2, "Maxi Fjellerup", "SG", 198, "AR", 29, "EUR", 64, "SF", "r", null],
    [4, "Pep Busquets", "SG", 201, "ES", 27, "JFL", 63, "SF", "r", null],
    [5, "Aljaz Kunc", "PF", 207, "SI", 27, "EUR", 66, null, "r", null],
    [7, "Gregor Glas", "SF", 198, "SI", 25, "EUR", 63, "SG", "r", null],
    [9, "Dominykas Stenionis", "PG", 179, "LT", 24, "EUR", 62, null, "r", null],
    [10, "Isaac Vázquez", "PG", 193, "ES", 22, "JFL", 60, "SG", "r", null],
    [11, "Stanley Whittaker", "PG", 183, "US", 32, "EXT", 64, null, "r", null],
    [12, "Martinas Geben", "C", 208, "LT", 32, "EUR", 68, "PF", "r", null],
    [16, "Sergi Juher", "PG", 192, "ES", 18, "JFL", 50, "SG", "r", null],
    [17, "Enric Sanmartín", "SG", 199, "ES", 19, "JFL", 52, "SF", "r", null],
    [20, "Khory Brunot", "SF", 198, "FR", 20, "EUR", 55, "SG", "r", null],
    [21, "Andrzej Pluta", "SG", 184, "PL", 26, "JFL", 64, "PG", "r", null],
    [23, "Sergi Martínez", "SF", 202, "ES", 27, "JFL", 63, null, "r", null],
    [24, "Jassel Pérez", "SF", 190, "DO", 25, "COT", 72, "SG", "r", null],
    [25, "Nikola Maric", "PF", 206, "BA", 27, "JFL", 64, null, "r", null],
  ],
  MAN: [
    [1, "Timmy Allen", "PF", 198, "US", 26, "EXT", 69, "SF", "r", null],
    [1, "Lukasz Kolenda", "SG", 195, "PL", 27, "EUR", 64, null, "r", null],
    [2, "Hugo Benítez", "PG", 192, "FR", 25, "EUR", 62, "SG", "r", null],
    [4, "Eric Vila", "PF", 209, "ES", 28, "JFL", 65, "C", "r", null],
    [5, "Lucas Beaufort", "PG", 194, "FR", 24, "EUR", 63, "SG", "r", null],
    [6, "Ferran Bassas", "PG", 181, "ES", 34, "JFL", 63, null, "r", null],
    [8, "Pablo Tamba", "SF", 198, "ES", 23, "JFL", 61, "SG", "r", null],
    [11, "Chibuzo Agbo", "SF", 200, "NG", 24, "COT", 64, null, "r", null],
    [13, "JD Notae", "SG", 188, "US", 27, "EXT", 70, "PG", "r", null],
    [14, "Nick Ongenda", "C", 211, "ZA", 26, "COT", 66, null, "r", null],
    [16, "Jan Pumarola", "PF", 202, "ES", 20, "JFL", 54, "SF", "r", null],
    [17, "Gerard Fernández", "SG", 184, "ES", 18, "JFL", 50, "PG", "r", null],
    [20, "Michael Enabulele", "C", 203, "ES", 20, "JFL", 54, "PF", "r", null],
    [29, "Pierre Oriola", "C", 208, "ES", 34, "JFL", 65, "PF", "r", null],
    [44, "Rafael Villar", "PG", 191, "ES", 22, "JFL", 57, "SG", "r", null],
    [91, "Yordan Minchev", "PF", 205, "BG", 28, "EUR", 64, null, "r", null],
  ],
  BUR: [
    [1, "Chase Audige", "SG", 193, "JM", 27, "COT", 68, null, "r", null],
    [4, "DJ Steward", "PG", 188, "US", 25, "EXT", 70, null, "r", null],
    [5, "Ziga Samar", "PG", 197, "SI", 25, "JFL", 66, "SG", "r", null],
    [7, "Balsa Koprivica", "C", 216, "RS", 26, "EUR-F", 67, null, "r", null],
    [8, "Pablo Almazán", "SF", 200, "ES", 37, "JFL", 58, null, "r", null],
    [11, "Dani Díez", "PF", 201, "ES", 33, "JFL", 63, "SF", "r", null],
    [12, "Rubén Guerrero", "C", 213, "ES", 30, "JFL", 63, null, "r", null],
    [15, "Dusan Radosavljevic", "SF", 201, "RS", 24, "EUR-F", 64, null, "r", null],
    [31, "Vlatko Cancar", "SF", 201, "SI", 29, "EUR", 68, null, "r", null],
    [32, "Retin Obasohan", "PG", 191, "BE", 33, "EUR", 65, "SG", "r", null],
    [43, "Christian Sengfelder", "PF", 203, "DE", 31, "EUR", 68, null, "r", null],
    [45, "Sekou Doumbouya", "PF", 206, "FR", 25, "EUR", 68, null, "r", null],
    [55, "Raúl Lobaco", "SG", 190, "ES", 25, "JFL", 60, "PG", "r", null],
    [59, "Joaquín Taboada", "SG", 195, "UY", 19, "EXT", 52, null, "r", null],
  ],
  AND: [
    [0, "Cameron McGriff", "PF", 201, "US", 29, "EXT", 68, "SF", "r", null],
    [1, "Lazar Mutic", "SF", 201, "BA", 27, "JFL", 63, null, "r", null],
    [3, "Aaron Best", "SG", 193, "BB", 34, "COT", 65, null, "r", null],
    [5, "Rafa Luz", "PG", 188, "ES", 34, "JFL", 61, null, "r", null],
    [7, "Chumi Ortega", "SG", 190, "ES", 29, "JFL", 58, "PG", "r", null],
    [8, "Owen Aquino", "PF", 203, "ES", 23, "JFL", 55, null, "r", null],
    [11, "James Akinjo", "PG", 185, "US", 26, "EXT", 73, null, "r", null],
    [13, "Artem Pustovyi", "C", 219, "UA", 34, "FIBA-E", 71, null, "r", null],
    [24, "Kyle Kuric", "SG", 193, "SK", 37, "EUR", 64, null, "r", null],
    [25, "Wes Iwundu", "SF", 198, "NG", 31, "COT", 66, "SG", "r", null],
    [30, "Kassius Robertson", "SG", 190, "JM", 32, "COT", 66, "PG", "r", null],
    [40, "Luka Bottiroli", "PG", 185, "ES", 17, "JFL", 48, null, "r", null],
    [43, "Leon Radosevic", "C", 208, "HR", 36, "EUR", 63, "PF", "r", null],
    [88, "Rati Andronikashvili", "PG", 194, "GE", 25, "JFL", 59, "SG", "r", null],
  ],
  COR: [
    [0, "Dídac Cuevas", "PG", 178, "ES", 26, "JFL", 63, null, "r", null],
    [1, "Alonzo Verge Jr.", "PG", 191, "US", 28, "EXT", 74, "SG", "r", null],
    [4, "Paul Jorgensen", "SG", 188, "IT", 30, "EUR", 66, "PG", "r", null],
    [5, "Guillem Jou", "SF", 195, "ES", 29, "JFL", 61, "SG", "r", null],
    [8, "Dino Radoncic", "PF", 202, "RS", 27, "JFL", 64, "SF", "r", null],
    [9, "Caio Pacheco", "PG", 190, "PT", 27, "EUR", 65, null, "r", null],
    [10, "Lukas Uleckas", "SF", 199, "LT", 27, "EUR", 67, null, "r", null],
    [24, "George Conditt", "C", 211, "US", 26, "EXT", 69, null, "r", null],
    [25, "Karlis Silins", "C", 211, "LV", 29, "EUR", 65, null, "r", null],
    [33, "Tomas Dimsa", "SG", 196, "LT", 32, "EUR", 65, null, "r", null],
    [44, "Dmytro Skapintsev", "C", 216, "UA", 28, "EUR-F", 64, null, "r", null],
    [50, "Jacobo Díaz", "SF", 206, "ES", 30, "JFL", 61, "PF", "r", null],
  ],
  OBR: [
    [0, "Brandon Childress", "PG", 183, "US", 29, "EXT", 67, null, "r", null],
    [1, "Efe Abogidi", "PF", 208, "NG", 25, "COT", 64, "C", "r", null],
    [3, "Caleb Agada", "SG", 193, "NG", 32, "COT", 66, null, "r", null],
    [7, "Felipe Dos Anjos", "C", 218, "ES", 28, "JFL", 64, null, "r", null],
    [8, "Leo Meindl", "SF", 201, "IT", 33, "EUR", 67, null, "r", null],
    [12, "Joel Soriano", "C", 208, "DO", 26, "COT", 70, "PF", "r", null],
    [23, "Yunio Barrueta", "SF", 196, "US", 33, "EUR", 62, "SG", "r", null],
    [24, "Diogo Brito", "SF", 198, "PT", 29, "EUR", 63, "SG", "r", null],
    [25, "Sergi Quintela", "SG", 185, "ES", 30, "JFL", 60, "PG", "r", null],
    [28, "Alex Barcello", "SG", 188, "US", 28, "EXT", 66, "PG", "r", null],
    [42, "Michael Caicedo", "SF", 199, "ES", 23, "JFL", 57, null, "r", null],
    [44, "Alonso Faure", "C", 208, "ES", 24, "JFL", 58, "PF", "r", null],
    [57, "Álex Galán", "PF", 207, "ES", 27, "JFL", 60, null, "r", null],
  ],
};

/**
 * v0.26: mercado real de diciembre de 2026 (para partidas en la temporada 2026-27 y partidas nuevas).
 * [nombre, club de origen (null = de fuera de la partida), club de destino (null = queda libre), tipo, fila para crearlo si no está].
 */
export const REAL_MOVES_V026: [string, string | null, string | null, 'libre' | 'cesion' | 'baja', RealRow | null][] = [
  ['Dain Dainja', null, 'FCB', 'libre', [0, 'Dain Dainja', 'PF', 206, 'US', 24, 'EXT', 66, 'C', 'r', null]],
  ['Max Shulga', 'RMA', 'CAN', 'cesion', null],
  ['Nemanja Nedovic', null, 'UNI', 'libre', [0, 'Nemanja Nedovic', 'SG', 192, 'RS', 35, 'EUR', 64, 'PG', 'r', null]],
  ['Jordan Sakho', null, 'BRE', 'libre', [0, 'Jordan Sakho', 'C', 207, 'CD', 29, 'COT', 61, 'PF', 'r', null]],
  ['Maksim Salash', null, 'OBR', 'libre', [11, 'Maksim Salash', 'PF', 206, 'BY', 30, 'EXT', 65, 'C', 'r', null]],
  ['Jonathan Kasibabu', 'BRE', null, 'baja', null],
];

/** v0.27: mercado real de mediados de diciembre de 2026. */
export const REAL_MOVES_V027: [string, string | null, string | null, 'libre' | 'cesion' | 'baja', RealRow | null][] = [
  ['Elias Valtonen', null, 'AND', 'libre', [0, 'Elias Valtonen', 'SF', 201, 'FI', 27, 'EUR', 66, 'SG', 'r', null]],
  ['Mike Tobey', null, 'UNI', 'libre', [0, 'Mike Tobey', 'C', 213, 'SI', 32, 'EUR', 66, null, 'r', null]],
  ['Sekou Doumbouya', 'BUR', null, 'baja', null],
];

/**
 * v0.27: promesas del draft de 2027 (big board de hoopsimulator.com del 26-11-2026: puesto, posición, altura,
 * universidad y curso) y españoles en la NCAA 2026-27 (Solobasket, Gigantes). Las medias son estimaciones del juego
 * a partir del puesto en el ranking; la edad sale del curso (estimada) y la nacionalidad, estimada si no consta.
 * [puesto en el ranking (0 = sin puesto), nombre, posición, altura, nacionalidad, edad, universidad, estimados]
 */
export const NCAA_REAL_V027: [number, string, string, number, string, number, string, string][] = [
  [1, 'Tyran Stokes', 'SF', 203, 'US', 19, 'Kansas', 'na'],
  [3, 'Quentin Coleman', 'SG', 193, 'US', 19, 'Illinois', 'na'],
  [4, 'Caleb Holt', 'SG', 196, 'US', 19, 'Arizona', 'na'],
  [5, 'Bruce Branch III', 'SF', 203, 'US', 19, 'BYU', 'na'],
  [6, 'Jordan Smith Jr.', 'PG', 188, 'US', 19, 'Arkansas', 'na'],
  [7, 'Ivan Kharchenkov', 'SF', 201, 'DE', 20, 'Arizona', 'na'],
  [8, 'Amari Allen', 'SF', 198, 'US', 20, 'Alabama', 'na'],
  [9, 'Alijah Arenas', 'SG', 201, 'US', 20, 'USC', 'na'],
  [10, 'Thomas Haugh', 'PF', 206, 'US', 22, 'Florida', 'na'],
  [11, 'Motiejus Krivas', 'C', 218, 'LT', 22, 'Arizona', 'a'],
  [12, 'Braylon Mullins', 'SG', 198, 'US', 20, 'UConn', 'na'],
  [13, 'Obinna Ekezie Jr.', 'C', 218, 'US', 19, 'Louisville', 'na'],
  [14, 'Colben Landrew', 'SF', 198, 'US', 19, 'UConn', 'na'],
  [15, 'Davis Fogle', 'SF', 201, 'US', 20, 'Gonzaga', 'na'],
  [16, 'David Mirkovic', 'PF', 206, 'ME', 20, 'Illinois', 'na'],
  [18, 'Adonis Ratliff', 'PF', 211, 'US', 19, 'USC', 'na'],
  [19, 'Malachi Moreno', 'C', 213, 'US', 20, 'Kentucky', 'na'],
  [22, 'Andrej Stojakovic', 'SG', 201, 'US', 22, 'Illinois', 'na'],
  [23, 'Patrick Ngongba II', 'C', 211, 'US', 21, 'Duke', 'na'],
  [25, 'Cameron Williams', 'PF', 211, 'US', 19, 'Duke', 'na'],
  [26, 'Billy Richmond III', 'SF', 198, 'US', 21, 'Arkansas', 'na'],
  [27, 'Daniel Jacobsen', 'C', 216, 'US', 21, 'Purdue', 'na'],
  [30, 'Matas Vokietaitis', 'C', 213, 'LT', 21, 'Texas', 'a'],
  [0, 'Álvaro Folgueiras', 'SF', 208, 'ES', 22, 'Louisville', 'a'],
  [0, 'Izan Almansa', 'PF', 208, 'ES', 21, 'Gonzaga', 'ha'],
  [0, 'Ian Platteeuw', 'C', 214, 'ES', 19, 'Davidson', 'a'],
  [0, 'Lucas Langarita', 'SG', 196, 'ES', 20, 'Utah', 'ha'],
];
export const NCAA_REAL_SOURCE = 'Promesas: big board del draft de 2027 de hoopsimulator.com (26-11-2026). Españoles: Solobasket y Gigantes del Basket (NCAA 2026-27). Medias estimadas por el juego.';
/** Medias estimadas de los españoles (sin puesto en el ranking del draft). */
export const NCAA_ES_OVR: Record<string, [number, number]> = { 'Álvaro Folgueiras': [60, 72], 'Izan Almansa': [58, 74], 'Ian Platteeuw': [56, 80], 'Lucas Langarita': [52, 72] };

/**
 * v0.38: Kassius Robertson deja Andorra (rescisión oficial, bca.ad, 26-12-2026) y se va al Bilbao Basket (indicado por el usuario el
 * 26-12-2026; ese día la prensa lo daba por casi cerrado).
 */
export const REAL_MOVES_V038: [string, string | null, string | null, 'libre' | 'cesion' | 'baja', RealRow | null][] = [
  ['Kassius Robertson', 'AND', 'BLB', 'libre', null],
];
/** v0.29: Killian Hayes, libre, ficha por el Barça hasta el final de la temporada (FC Barcelona, diciembre de 2026). */
export const REAL_MOVES_V029: [string, string | null, string | null, 'libre' | 'cesion' | 'baja', RealRow | null][] = [
  ['Killian Hayes', null, 'FCB', 'libre', [0, 'Killian Hayes', 'PG', 195, 'FR', 25, 'EUR', 70, 'SG', 'ra', null]],
];

/**
 * v0.30: revisión de medias con la valoración de la Liga Endesa 2026-27 tras 12 jornadas (estadísticas del Rincón del
 * Manager, 18-12-2026). Ajuste con la recta media ≈ 62,7 + 0,58 × valoración por partido de los 60 primeros; solo se
 * tocan los que se alejan bastante y no se explica por jugar la Euroliga con rotaciones largas.
 * [nombre, media nueva, potencial mínimo (0 = no se toca)]
 */
export const RATING_REVIEW_V030: [string, number, number][] = [
  ['Jassel Pérez', 72, 75], ['Zach Perrin', 70, 76], ['Laurynas Birutis', 74, 0], ['Tryggvi Hlinason', 74, 0], ['Alonzo Verge Jr.', 74, 0],
  ['Danko Brankovic', 71, 74], ['Nick Ongenda', 66, 68], ['Pierre Oriola', 65, 0], ['Edy Tavares', 80, 0], ['Kameron Taylor', 74, 0],
];
/**
 * v0.30: agentes libres con pasado NBA o Euroliga que juegan fuera de las ligas del juego o están sin equipo.
 * Las medias son estimaciones del juego. Edad en 2026 (en partidas más avanzadas se suma la diferencia).
 */
export const FREE_AGENTS_V030: RealRow[] = [
  [0, 'Bol Bol', 'C', 221, 'US', 26, '', 66, 'PF', 'ra', null],
  [0, 'Luka Božić', 'SF', 200, 'HR', 30, '', 74, 'SG', 'ra', null],
  [0, "D'Angelo Russell", 'PG', 193, 'US', 30, '', 74, 'SG', 'ra', null],
  [0, 'Pierria Henry', 'PG', 196, 'US', 33, '', 68, 'SG', 'ra', null],
  [0, 'Russell Westbrook', 'PG', 191, 'US', 38, '', 70, null, 'ra', null],
];
export const BOL_BOL = FREE_AGENTS_V030[0]!;
