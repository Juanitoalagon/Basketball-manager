/**
 * v0.34 «Mi jugador»: las decisiones que van saliendo durante la temporada. Cada una se ofrece solo si encaja con el
 * momento (edad, sitio, minutos, forma, dinero…) y todas sus opciones cambian algo de verdad: la confianza del entrenador
 * (minutos), el vestuario, la fama (patrocinios), la moral y el cansancio (rendimiento), los puntos de mejora o el dinero.
 */
export interface Fx { trust?: number; mates?: number; fame?: number; morale?: number; fatigue?: number; xp?: number; money?: number; pot?: number; injury?: number }
export interface Ctx {
  age: number; ovr: number; kind: 'cantera' | 'instituto' | 'ncaa' | 'club'; club: string; mpg: number; grade: number; form: number;
  trust: number; mates: number; fame: number; morale: number; fatigue: number; money: number; salary: number; injured: boolean;
  games: number; month: number; nba: boolean; goods: string[]; last: { pts: number; grade: number; win: boolean; min: number } | null; streak: number;
}
export interface Option { label: string; hint: string; fx: Fx; result: string; /** Probabilidad de que salga mal, con otro resultado. */ risk?: { p: number; fx: Fx; result: string }; act?: 'subir' | 'cesion' | 'traspaso' }
export interface EventDef { key: string; title: string; text: (c: Ctx) => string; when: (c: Ctx) => boolean; w?: number; cd?: number; options: (c: Ctx) => Option[] }

const teen = (c: Ctx) => c.age <= 19;
const pro = (c: Ctx) => c.kind === 'club';
const pay = (c: Ctx, k: number, min: number) => -Math.round(Math.max(min, c.salary * k) / 100) * 100;

export const EVENTS: EventDef[] = [
  { key: 'extra', title: 'Sesión extra', when: (c) => !c.injured && c.fatigue < 0.6, w: 1.2, text: () => 'El segundo entrenador se queda después de la sesión y te ofrece una hora más de trabajo individual.',
    options: () => [
      { label: 'Me quedo', hint: 'Mejoras más, acabas cansado', fx: { xp: 2, fatigue: 0.12, trust: 2 }, result: 'Una hora larga de tiro y pies. Se nota quién se queda.' },
      { label: 'Hoy descanso', hint: 'Recuperas piernas', fx: { fatigue: -0.12 }, result: 'Hielo, cena y a dormir pronto.' }] },
  { key: 'banquillo', title: 'Pocos minutos', when: (c) => c.kind !== 'cantera' && c.kind !== 'instituto' && c.games >= 5 && c.mpg < 14 && !c.injured, w: 1.6, cd: 7, text: (c) => `Llevas semanas jugando ${Math.round(c.mpg)} minutos por partido. ¿Qué haces?`,
    options: () => [
      { label: 'Hablar con el entrenador', hint: 'Puede sentarle bien o mal', fx: { trust: 6, morale: 4 }, result: 'Te escucha y te dice en qué tienes que mejorar para jugar más.', risk: { p: 0.35, fx: { trust: -5, morale: -4 }, result: 'No le gusta el momento que has elegido: «los minutos se ganan entrenando».' } },
      { label: 'Callar y entrenar más', hint: 'Más puntos de mejora', fx: { xp: 2, trust: 3, morale: -3, fatigue: 0.06 }, result: 'Nadie dice nada, pero todos ven que eres el primero en llegar.' },
      { label: 'Quejarte en las redes', hint: 'Fama a cambio de problemas', fx: { fame: 3, trust: -10, mates: -6 }, result: 'El mensaje dura una hora publicado. Suficiente.' }] },
  { key: 'partidazo', title: 'Todos hablan de ti', when: (c) => !!c.last && c.last.grade >= 8 && c.last.min >= 15, w: 2, cd: 6, text: (c) => `Tu partido de ${c.last!.pts} puntos ha dado la vuelta a las redes. Te piden una entrevista larga.`,
    options: () => [
      { label: 'Hablar del equipo', hint: 'Vestuario contento', fx: { mates: 6, trust: 2, fame: 1 }, result: 'Repartes el mérito. En el vestuario lo agradecen.' },
      { label: 'Decir que vas a por todo', hint: 'Mucha fama, algo de presión', fx: { fame: 5, mates: -3, morale: 3 }, result: 'Titular en todas partes. Ahora hay que demostrarlo.' },
      { label: 'No dar entrevistas', hint: 'Centrado en lo tuyo', fx: { xp: 1, trust: 2 }, result: 'Mañana hay entreno a las nueve.' }] },
  { key: 'malaracha', title: 'Mala racha', when: (c) => c.games >= 4 && c.grade > 0 && c.form < -1.2 && !c.injured, w: 2, cd: 7, text: () => 'No te entra nada. Llevas varios partidos por debajo de tu nivel y la grada empieza a murmurar.',
    options: (c) => [
      { label: 'Volver a lo básico', hint: 'Entrenar tiro a solas', fx: { xp: 2, morale: 5, fatigue: 0.05 }, result: 'Quinientos tiros al día hasta que el aro vuelve a parecer grande.' },
      { label: 'Desconectar un par de días', hint: 'Cabeza y piernas frescas', fx: { morale: 9, fatigue: -0.15, trust: -2 }, result: 'Un paseo, una comida con amigos y el móvil apagado.' },
      ...(c.goods.includes('psicologo') ? [{ label: 'Hablarlo con tu psicólogo', hint: 'Para esto lo tienes', fx: { morale: 14, trust: 2 }, result: 'Sales con un plan y con menos ruido en la cabeza.' }] : [])] },
  { key: 'veterano', title: 'Un consejo de veterano', when: (c) => c.age <= 23 && c.kind !== 'instituto', cd: 14, text: () => 'Un veterano del equipo se ofrece a enseñarte sus trucos antes de los entrenamientos.',
    options: () => [
      { label: 'Aprender de él', hint: 'Más puntos de mejora y buen ambiente', fx: { xp: 2.5, mates: 5, fatigue: 0.04 }, result: 'Aprendes a leer el bloqueo un segundo antes.' },
      { label: 'Decirle que ya tienes tu método', hint: 'Sin cansarte, pero no sienta bien', fx: { mates: -6 }, result: 'Se encoge de hombros. No volverá a ofrecerse.' }] },
  { key: 'novatada', title: 'La novatada', when: (c) => c.age <= 20 && pro(c) && c.games <= 12, cd: 40, text: () => 'Tradición del vestuario: el más joven lleva las bolsas y canta en la cena de equipo.',
    options: () => [
      { label: 'Cantar con todo', hint: 'Te ganas al vestuario', fx: { mates: 10, morale: 3 }, result: 'Desafinas, pero acaban todos de pie.' },
      { label: 'Negarte', hint: 'Marcas distancia', fx: { mates: -8, morale: 1 }, result: 'Silencio incómodo. Ya se les pasará… o no.' }] },
  { key: 'fiesta', title: 'Noche de fiesta', when: (c) => c.age >= 18, cd: 9, text: () => 'Víspera de descanso y media plantilla sale. Mañana por la tarde hay sesión.',
    options: () => [
      { label: 'Salir un rato', hint: 'Buen rollo, algo de cansancio', fx: { mates: 5, morale: 4, fatigue: 0.08 }, result: 'Risas, una foto y a casa a una hora decente.', risk: { p: 0.22, fx: { mates: 3, trust: -8, fame: 1, fatigue: 0.15 }, result: 'Alguien sube un vídeo de madrugada. El entrenador lo ha visto.' } },
      { label: 'Quedarte en casa', hint: 'Descansas', fx: { fatigue: -0.08, trust: 1 }, result: 'Duermes nueve horas.' }] },
  { key: 'estudios', title: 'Los estudios', when: (c) => teen(c) && !pro(c), cd: 12, text: () => 'Exámenes y entrenamientos la misma semana. No llegas a todo.',
    options: (c) => [
      { label: 'Priorizar los estudios', hint: 'Cabeza tranquila', fx: { morale: 6, xp: -1, trust: 1 }, result: 'Apruebas. En casa respiran.' },
      { label: 'Priorizar el baloncesto', hint: 'Más puntos de mejora', fx: { xp: 2, morale: -4 }, result: 'Mejoras en la pista; con los libros ya veremos.', ...(c.kind === 'ncaa' ? { risk: { p: 0.25, fx: { trust: -7, xp: 1, morale: -6 }, result: 'Suspendes dos y la universidad te sienta un partido.' } } : {}) }] },
  { key: 'primerequipo', title: 'Te llama el primer equipo', when: (c) => c.kind === 'cantera' && c.age >= 16, w: 1.4, cd: 10, text: (c) => `Faltan hombres y el entrenador del primer equipo de ${c.club} quiere verte entrenar con ellos esta semana.`,
    options: () => [
      { label: 'Ir a por todas', hint: 'Aprendes mucho y te cansas', fx: { xp: 2.5, trust: 6, fatigue: 0.12, morale: 4 }, result: 'Te comen en los contactos los dos primeros días. El tercero, menos.' },
      { label: 'Ir con prudencia', hint: 'Menos riesgo', fx: { xp: 2, trust: 2 }, result: 'Cumples, escuchas y no te haces daño.' }] },
  { key: 'familia', title: 'Lejos de casa', when: (c) => c.age <= 21, cd: 16, text: () => 'Llevas meses sin ver a los tuyos y tu madre pregunta cuándo vas.',
    options: (c) => [
      { label: 'Invitarles a un partido', hint: 'Moral arriba', fx: { morale: 10, money: -Math.min(600, Math.max(0, c.money)) }, result: 'Los ves en la grada y juegas con otra sonrisa.' },
      { label: 'Una videollamada larga', hint: 'Algo es algo', fx: { morale: 4 }, result: 'Dos horas al teléfono. Os hacía falta.' }] },
  { key: 'molestias', title: 'Molestias en la rodilla', when: (c) => !c.injured && c.fatigue > 0.4, w: 1.8, cd: 6, text: () => 'Notas un pinchazo en el calentamiento. El médico dice que puedes jugar, pero con riesgo.',
    options: (c) => [
      { label: 'Parar unos días', hint: 'Te pierdes algún partido', fx: { fatigue: -0.3, trust: -1, injury: 1 }, result: 'Dos partidos en el banquillo de paisano, pero la rodilla lo agradece.' },
      { label: 'Jugar igual', hint: 'El entrenador lo valora; puede salir mal', fx: { trust: 6, fatigue: 0.05 }, result: 'Aguantas con hielo y vendaje.', risk: { p: c.goods.includes('fisio') ? 0.18 : 0.3, fx: { injury: 8, morale: -8 }, result: 'En un apoyo, la rodilla dice basta. Unas semanas fuera.' } }] },
  { key: 'defensa', title: 'Un reto del entrenador', when: (c) => !c.injured && c.kind !== 'instituto', cd: 9, text: () => 'Te pide que esta semana te olvides de los puntos y seques al mejor del rival.',
    options: () => [
      { label: 'Aceptar el reto', hint: 'Más confianza', fx: { trust: 7, fatigue: 0.06, fame: -1 }, result: 'Pocos focos y mucha gente mirándote distinto en el cuerpo técnico.' },
      { label: 'Decir que lo tuyo es atacar', hint: 'Fama, pero menos confianza', fx: { trust: -6, fame: 2, morale: 2 }, result: 'Asiente despacio. Mala señal.' }] },
  { key: 'pique', title: 'Pique en el entrenamiento', when: () => true, cd: 11, text: () => 'Un compañero te ha dado un codazo feo peleando por el rebote. Todos os miran.',
    options: () => [
      { label: 'Darle la mano', hint: 'Vestuario', fx: { mates: 5, trust: 2 }, result: 'Se acaba en cinco segundos.' },
      { label: 'Contestarle en la pista', hint: 'Carácter… con riesgo', fx: { morale: 4, trust: 2, mates: -1 }, result: 'Le metes tres seguidas en la cara. Respeto.', risk: { p: 0.3, fx: { mates: -9, trust: -4 }, result: 'Acabáis separados por el preparador físico.' } }] },
  { key: 'redes', title: 'Las redes', when: (c) => c.fame >= 12, cd: 10, text: () => 'Tu cuenta crece y una agencia te propone publicar a diario.',
    options: () => [
      { label: 'Publicar a diario', hint: 'Más fama, menos descanso', fx: { fame: 6, fatigue: 0.06, trust: -2 }, result: 'Vídeos, retos y muchos corazones.' },
      { label: 'Solo lo justo', hint: 'Fama poco a poco', fx: { fame: 2 }, result: 'Una foto después de cada victoria.' },
      { label: 'Dejar el móvil', hint: 'Centrado', fx: { morale: 4, xp: 1 }, result: 'No echas de menos el ruido.' }] },
  { key: 'benefico', title: 'Un campus para chavales', when: (c) => c.fame >= 8, cd: 16, text: () => 'Un colegio de la ciudad te pide que pases una tarde con sus equipos.',
    options: () => [
      { label: 'Ir', hint: 'Fama y moral', fx: { fame: 3, morale: 5, fatigue: 0.03 }, result: 'Firmas zapatillas durante una hora. Vuelves contento.' },
      { label: 'Ir y pagar el material', hint: 'Cuesta dinero y se recuerda', fx: { fame: 6, morale: 7, money: -5000 }, result: 'Balones y canastas nuevas con tu nombre en la puerta.' },
      { label: 'No puedo', hint: 'Descansas', fx: { fatigue: -0.05 }, result: 'Otra vez será.' }] },
  { key: 'anuncio', title: 'Un anuncio', when: (c) => c.fame >= 20 && c.kind === 'club', cd: 12, text: (c) => `Una marca te paga ${Math.round((c.fame * 900) / 1000)}.000 € por un día de rodaje entre partidos.`,
    options: (c) => [
      { label: 'Rodarlo', hint: 'Dinero y fama; llegas cansado', fx: { money: Math.round((c.fame * 900) / 1000) * 1000, fame: 3, fatigue: 0.1 }, result: 'Catorce horas para treinta segundos. Buen cheque.' },
      { label: 'Rechazarlo', hint: 'El entrenador lo aprecia', fx: { trust: 3 }, result: 'Hay partido el sábado.' }] },
  { key: 'capitan', title: 'Reunión de vestuario', when: (c) => c.age >= 23 && pro(c) && c.mates >= 55, cd: 20, text: () => 'El equipo no arranca y varios compañeros te miran a ti para que hables.',
    options: () => [
      { label: 'Tomar la palabra', hint: 'Liderazgo; puede no gustar', fx: { mates: 8, trust: 5, morale: 4 }, result: 'Dices lo que todos pensaban. El entreno de hoy ha sido otro.', risk: { p: 0.2, fx: { mates: -6 }, result: 'Alguno cree que no eres quién para dar lecciones.' } },
      { label: 'Apoyar al entrenador', hint: 'Confianza', fx: { trust: 7, mates: -2 }, result: 'Le echas un cable delante de todos.' },
      { label: 'No meterte', hint: 'Sin líos', fx: {}, result: 'Ya hablará otro.' }] },
  { key: 'dieta', title: 'La comida', when: (c) => !c.goods.includes('cocinero'), cd: 18, text: () => 'La nutricionista del club te ha preparado un plan. Adiós a las hamburguesas del domingo.',
    options: () => [
      { label: 'Seguirlo a rajatabla', hint: 'Menos cansancio', fx: { fatigue: -0.15, morale: -3, xp: 1 }, result: 'A las tres semanas aguantas mejor los finales.' },
      { label: 'A medias', hint: 'Equilibrio', fx: { fatigue: -0.05 }, result: 'Entre semana sí; el domingo, ya veremos.' }] },
  { key: 'video', title: 'Sesión de vídeo', when: (c) => c.kind !== 'instituto', cd: 8, text: () => 'El analista tiene dos horas de tus últimos partidos cortadas jugada a jugada.',
    options: () => [
      { label: 'Verlas enteras', hint: 'Mejoras y te ganas al cuerpo técnico', fx: { xp: 2, trust: 3 }, result: 'Ves tres pases que no habías visto en directo.' },
      { label: 'Solo lo bueno', hint: 'Sube la moral', fx: { morale: 5 }, result: 'Un buen tapón, un buen triple. A la calle.' }] },
  { key: 'prensa', title: 'Un periodista pincha', when: (c) => c.fame >= 10 && pro(c), cd: 9, text: (c) => `Te preguntan si ${c.club} se te queda pequeño.`,
    options: () => [
      { label: '«Estoy donde quiero estar»', hint: 'Afición y vestuario', fx: { mates: 4, trust: 4, fame: 1 }, result: 'Aplausos en el siguiente partido.' },
      { label: '«Quiero jugar al máximo nivel»', hint: 'Llama la atención de otros clubes', fx: { fame: 5, trust: -4, mates: -3 }, result: 'Dos llamadas a tu agente esa misma tarde.' }] },
  { key: 'coche', title: 'Un capricho', when: (c) => c.age >= 18 && c.money > 60_000 && !c.goods.includes('deportivo'), cd: 30, text: () => 'Un compañero vende su deportivo a buen precio y te tira de la manga.',
    options: () => [
      { label: 'Seguir con el de siempre', hint: 'El dinero, para lo importante', fx: { morale: -1 }, result: 'Tu agente te manda un pulgar arriba.' },
      { label: 'Alquilarlo un fin de semana', hint: 'Moral por poco dinero', fx: { morale: 6, money: -2500 }, result: 'Lo devuelves el domingo con el depósito lleno.' }] },
  { key: 'viaje', title: 'Viaje largo', when: (c) => c.fatigue > 0.25 && c.kind !== 'cantera', cd: 8, text: () => 'Vuelo a las seis de la mañana y partido al día siguiente.',
    options: (c) => [
      { label: 'Dormir en el avión', hint: 'Recuperas algo', fx: { fatigue: -0.1 }, result: 'Antifaz, tapones y a despertar aterrizando.' },
      { label: 'Cartas con los compañeros', hint: 'Vestuario', fx: { mates: 5, fatigue: 0.02 }, result: 'Pierdes todas las manos, ganas tres amigos.' },
      ...(c.salary > 400_000 ? [{ label: 'Pagarte un vuelo mejor', hint: 'Descansas y cuesta', fx: { fatigue: -0.2, money: -3000, mates: -1 }, result: 'Llegas como nuevo.' }] : [])] },
  { key: 'cambioposicion', title: 'Más balón', when: (c) => c.trust >= 60 && c.mpg >= 18, cd: 18, text: () => 'El entrenador quiere que amases más balón en los finales apretados.',
    options: () => [
      { label: 'Encantado', hint: 'Más fama y confianza, más cansancio', fx: { trust: 5, fame: 4, fatigue: 0.08 }, result: 'El sistema de la última jugada lleva tu nombre.' },
      { label: 'Que lo haga el base', hint: 'Vestuario', fx: { mates: 5, morale: 1 }, result: 'Prefieres ganar a salir en la foto.' }] },
  { key: 'racha', title: 'En racha', when: (c) => c.streak >= 3, w: 1.4, cd: 9, text: (c) => `${c.streak} partidos seguidos a gran nivel. ¿Cómo lo llevas?`,
    options: () => [
      { label: 'Apretar más', hint: 'Más mejora, más cansancio', fx: { xp: 2.5, fatigue: 0.1 }, result: 'Cuando sale, hay que exprimirlo.' },
      { label: 'Disfrutar', hint: 'Moral', fx: { morale: 8 }, result: 'Una cena con los tuyos para celebrarlo.' }] },
  { key: 'multa', title: 'Llegas tarde', when: (c) => pro(c) && c.salary > 60_000, cd: 22, text: (c) => `Atasco. Entras al pabellón con veinte minutos de retraso. Multa de ${Math.abs(pay(c, 0.0005, 200)).toLocaleString('es-ES')} €.`,
    options: (c) => [
      { label: 'Pagar y pedir perdón', hint: 'Se olvida pronto', fx: { money: pay(c, 0.0005, 200), trust: -1 }, result: 'No se vuelve a hablar del tema.' },
      { label: 'Pagar e invitar a comer al equipo', hint: 'Cuesta más, une más', fx: { money: pay(c, 0.0012, 600), mates: 8 }, result: 'Alguno pregunta cuándo vuelves a llegar tarde.' },
      { label: 'Discutir la multa', hint: 'Mal negocio', fx: { trust: -6, mates: -2 }, result: 'La pagas igual.' }] },
  { key: 'jovenpromesa', title: 'El chaval nuevo', when: (c) => c.age >= 27 && pro(c), cd: 24, text: () => 'Un canterano de 17 años no se despega de ti en los entrenamientos.',
    options: () => [
      { label: 'Hacer de mentor', hint: 'Vestuario y fama', fx: { mates: 7, fame: 2, trust: 3, fatigue: 0.03 }, result: 'Te recuerda a alguien.' },
      { label: 'Que se busque la vida', hint: 'A lo tuyo', fx: { xp: 1, mates: -4 }, result: 'Nadie te lo puso fácil a ti.' }] },
  { key: 'invierno', title: 'Parón de Navidad', when: (c) => c.month === 12, cd: 40, w: 3, text: () => 'Tres días libres en Navidad.',
    options: () => [
      { label: 'A casa con la familia', hint: 'Moral y descanso', fx: { morale: 9, fatigue: -0.15 }, result: 'Turrón, primos y siesta.' },
      { label: 'Quedarte entrenando', hint: 'Puntos de mejora', fx: { xp: 3, morale: -3, trust: 3 }, result: 'El pabellón entero para ti y el eco del balón.' }] },
  { key: 'examenmedico', title: 'Trabajo de prevención', when: (c) => c.age >= 28, cd: 16, text: () => 'El preparador te propone cambiar parte del entrenamiento por trabajo de prevención.',
    options: () => [
      { label: 'Aceptar', hint: 'Menos cansancio', fx: { fatigue: -0.2, xp: -1 }, result: 'Gomas, movilidad y menos golpes. El cuerpo lo nota.' },
      { label: 'Entrenar como siempre', hint: 'Mejora normal', fx: { xp: 1, fatigue: 0.04 }, result: 'Aún aguantas el ritmo de los jóvenes.' }] },
];

export const eventDef = (key: string) => EVENTS.find((e) => e.key === key);
