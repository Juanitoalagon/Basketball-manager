/** v0.34 «Mi jugador»: agentes y cosas que se pueden comprar o contratar (aparte, para que la pantalla no cargue el motor). */
export type AgentKey = 'familia' | 'negociador' | 'contactos' | 'mediatico';
export const AGENTS: { key: AgentKey; name: string; label: string; hint: string; fee: number; salary: number; offers: number; sponsor: number; xp: number }[] = [
  { key: 'familia', name: 'Tu tío Paco', label: 'De confianza', hint: 'Cobra poco, te conoce y cuida lo que entrenas (+5 % de puntos)', fee: 0.03, salary: 1, offers: 0, sponsor: 0.9, xp: 0.05 },
  { key: 'negociador', name: 'Marta Olivares', label: 'Negociadora', hint: 'Un 12 % más de sueldo y mejor mano al regatear', fee: 0.08, salary: 1.12, offers: 0, sponsor: 1, xp: 0 },
  { key: 'contactos', name: 'Nikos Vasilakis', label: 'Contactos', hint: 'Tres ofertas más y puertas abiertas en Europa y la NBA', fee: 0.07, salary: 1.03, offers: 3, sponsor: 1, xp: 0 },
  { key: 'mediatico', name: 'Chloe Barnes', label: 'Mediática', hint: 'Patrocinios un 50 % mejores y más fama', fee: 0.08, salary: 1, offers: 1, sponsor: 1.5, xp: 0 },
];
export interface Good { key: string; label: string; hint: string; price: number; upkeep: number; group: 'casa' | 'coche' | 'equipo' | 'negocio' | 'causa'; minFame?: number }
export const GOODS: Good[] = [
  { key: 'piso', label: 'Piso propio', hint: 'La moral tiende a subir (+4)', price: 180_000, upkeep: 4_000, group: 'casa' },
  { key: 'casa', label: 'Casa con jardín', hint: 'La moral tiende a subir (+7)', price: 900_000, upkeep: 15_000, group: 'casa' },
  { key: 'mansion', label: 'Mansión', hint: 'Moral +10 y algo de fama', price: 5_000_000, upkeep: 90_000, group: 'casa' },
  { key: 'padres', label: 'Casa para tus padres', hint: 'Moral +6 para siempre', price: 350_000, upkeep: 0, group: 'casa' },
  { key: 'coche', label: 'Coche normal', hint: 'Moral +2', price: 25_000, upkeep: 1_500, group: 'coche' },
  { key: 'deportivo', label: 'Deportivo', hint: 'Fama: +0,15 por semana', price: 220_000, upkeep: 12_000, group: 'coche' },
  { key: 'gimnasio', label: 'Gimnasio en casa', hint: '+8 % de puntos de mejora', price: 120_000, upkeep: 3_000, group: 'equipo' },
  { key: 'pista', label: 'Pista cubierta propia', hint: '+10 % de puntos de mejora', price: 800_000, upkeep: 20_000, group: 'equipo' },
  { key: 'entrenador', label: 'Entrenador personal', hint: '+12 % de puntos de mejora', price: 0, upkeep: 90_000, group: 'equipo' },
  { key: 'cocinero', label: 'Cocinero y nutricionista', hint: 'Te cansas un 15 % menos', price: 0, upkeep: 45_000, group: 'equipo' },
  { key: 'fisio', label: 'Fisio personal', hint: 'Un 35 % menos de lesiones', price: 0, upkeep: 70_000, group: 'equipo' },
  { key: 'psicologo', label: 'Psicólogo deportivo', hint: 'La moral no baja de 50 y las malas rachas duran menos', price: 0, upkeep: 25_000, group: 'equipo' },
  { key: 'fondo', label: 'Fondo de inversión', hint: 'Renta un 5 % al año, sin sustos', price: 500_000, upkeep: -25_000, group: 'negocio' },
  { key: 'restaurante', label: 'Restaurante', hint: 'Entre −8 % y +22 % al año', price: 400_000, upkeep: 0, group: 'negocio' },
  { key: 'marca', label: 'Tu marca de ropa', hint: 'Gana según tu fama', price: 1_200_000, upkeep: 0, group: 'negocio', minFame: 35 },
  { key: 'fundacion', label: 'Fundación para niños', hint: 'Fama +8 al crearla y +0,1 por semana', price: 600_000, upkeep: 40_000, group: 'causa' },
];
