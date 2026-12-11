/**
 * v0.21: perlas reales de las canteras (sub-22) con fuente. Solo los datos que da la fuente; lo que falta (media,
 * atributos, potencial y, si no viene, altura) lo estima el juego y queda marcado como estimado en la ficha.
 * [nombre, club (nombre corto), puesto, año de nacimiento, altura en cm (0 = sin dato), nacionalidad, temporada en que
 *  entró en la cantera, fuente]
 */
export type RealYouth = [string, string, 'PG' | 'SG' | 'SF' | 'PF' | 'C', number, number, string, number, string];
export const REAL_YOUTH: RealYouth[] = [
  ['Mohamed Dabone', 'FCB', 'C', 2011, 210, 'BF', 2023, 'Wikipedia (Mohamed Dabone) y euroleaguebasketball.net: pívot del FC Barcelona B (Liga U), nacido el 21-10-2011, 2,10 m, de Burkina Faso (edad y nacionalidad discutidas); en el Barça desde 2023 o antes'],
  ['Pablo Mera', 'RMA', 'PG', 2010, 0, 'ES', 2023, 'realmadrid.com (8-11-2026): base del Júnior, en la cantera desde 2023 (del Basket School Ferrol); debutó en la Liga Endesa con 16 años y 259 días'],
  ['Gunars Grinvalds', 'RMA', 'SF', 2008, 0, 'LV', 2021, 'realmadrid.com (5-10-2025): alero letón nacido el 22-1-2008, en la cantera desde 2021; debutó en la Liga Endesa con 17 años'],
];
export const REAL_YOUTH_NOTE = 'Canteranos reales: nombre, club, puesto, edad y procedencia de la fuente; media, atributos y potencial estimados por el juego.';
