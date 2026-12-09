/**
 * v0.17: jugadores con un vínculo real con un club de la ACB o la Primera FEB (capitanes, canteranos, ídolos).
 * Solo casos comprobados en una fuente; el resto de vínculos los crea la propia partida (temporadas jugadas en el club).
 * Formato: nombre (como en el juego), siglas del club, texto, fuente.
 */
export interface Legend { name: string; club: string; text: string; source: string }
export const LEGENDS: Legend[] = [
  {
    name: 'Santiago Yusta', club: 'ZAR', text: 'Capitán del Zaragoza (2021-2026)',
    source: 'acb.com («Santi Yusta, bicentenario en Liga Endesa»: en el Zaragoza desde el verano de 2021); sportaragon.com (capitán); Wikipedia (se marcha en julio de 2026)',
  },
  {
    name: 'Ricky Rubio', club: 'JOV', text: 'Canterano e ídolo de la Penya: debutó en 2005 y volvió en 2025',
    source: 'Eurohoops y Ara (22-7-2025): debutó con el Joventut en 2005, jugó allí hasta 2009 y volvió para la temporada 2025-26',
  },
];
