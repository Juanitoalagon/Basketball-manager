# Fórmulas y decisiones del motor (v0.6)

Todo lo que aparece en las pantallas sale de aquí. Las mismas fórmulas valen para datos reales y simulados.

## Estadísticas de jugador

| Estadística | Fórmula |
| --- | --- |
| TC% | (T2 anotados + T3 anotados) / (T2 intentados + T3 intentados) |
| eFG% | (TC anotados + 0,5 · T3 anotados) / TC intentados |
| TS% | PTS / (2 · (TC intentados + 0,44 · TL intentados)) |
| VAL (PIR) | (PTS + REB + AST + ROB + TAP + faltas recibidas) − (TC fallados + TL fallados + PÉR + tapones recibidos + faltas cometidas) |
| Posesiones usadas | TC intentados + 0,44 · TL intentados + PÉR |
| USG% | 100 · posesiones usadas · (minutos del equipo / 5) / (minutos · posesiones usadas del equipo) |
| AST% | 100 · AST / ((minutos / (minutos del equipo / 5)) · TC anotados del equipo − TC anotados propios) |
| REB% | 100 · REB · (minutos del equipo / 5) / (minutos · (REB del equipo + REB del rival)) |
| PÉR% | 100 · PÉR / posesiones usadas |

Ejemplo: 20 PTS con 15 TC intentados y 6 TL intentados → TS% = 20 / (2 · (15 + 2,64)) = 56,7 %.

## Estadísticas de equipo

Las posesiones no se estiman: el motor las cuenta (una posesión empieza cuando el equipo recibe el balón y
termina en canasta, pérdida, rebote defensivo rival o tiros libres finales; un rebote ofensivo no abre otra).

| Estadística | Fórmula |
| --- | --- |
| ORtg / DRtg | 100 · puntos anotados (recibidos) / posesiones propias (del rival) |
| Net | ORtg − DRtg |
| Ritmo | posesiones por 40 minutos |
| Four Factors | eFG%, PÉR / posesiones usadas, RO / (RO + RD del rival), TL anotados / TC intentados |

## Win Shares (versión 1)

Puntos por victoria: PPW = K · PPG_liga · (ritmo del equipo / ritmo de la liga).

- El método original de Basketball-Reference usa K = 0,32 (NBA).
- En el universo simulado se midió, con 6 temporadas, que cada victoria por encima del 50 % cuesta 0,42 · PPG puntos de diferencia. Se usa **K = 0,42** y se revisará con datos reales.
- Los umbrales de reemplazo pasan a ser (1 − K/4) en ataque y (1 + K/4) en defensa; con K = 0,32 coinciden con el 0,92 y 1,08 originales.

Ataque, dentro de cada equipo:

```
bruto_i = PTS_i + 0,5 · AST_i · (PTS_equipo / TC anotados_equipo)
PProd_i = bruto_i · PTS_equipo / Σ bruto
Pos_i   = posesiones usadas_i · Pos_equipo / Σ posesiones usadas
OWS_i   = (PProd_i − (1 − K/4) · PPP_liga · Pos_i) / PPW
```

Defensa: el total del equipo es `DWS = Pos_rival · ((1 + K/4) · PPP_liga − DRtg/100) / PPW`, repartido por minutos y
corregido por acciones defensivas por minuto (ROB + 0,7 · TAP + 0,3 · RD − 0,25 · FC) frente a la media del equipo,
con el factor limitado entre 0,4 y 1,6.

Consecuencia comprobada por una prueba automática: OWS + DWS de cada equipo queda cerca de sus victorias
(en la prueba, error medio por debajo de 2,5 victorias en 34 partidos).

## Victorias añadidas (VA)

Victorias que aporta un jugador por encima de un suplente de nivel mínimo (reemplazo) en sus mismos minutos.
Un equipo entero de reemplazo ganaría el 20 % de sus partidos, así que:

```
VA_i = WS_i − 0,20 · partidos del equipo · (segundos del jugador / segundos de jugador del equipo)
```

PER, BPM, VORP y PIE llegan en la fase de estadísticas avanzadas.

## Órdenes del entrenador

- Quinteto: el titular elegido para un puesto sale de inicio y tiene preferencia en ese puesto (+6 de valor al decidir cambios).
- Rotación: «pocos minutos» resta 9 de valor; «fuera» resta 80 (solo juega si no queda nadie).
- Plan de tiro del equipo y libertad de tiro por jugador: «más» multiplica por 1,6 la frecuencia, «menos» por 0,55.
  Forzar empeora el acierto: logit − 0,18 · ln(multiplicador) (con «más» ≈ −8 % relativo; con «menos» ≈ +11 %).

## Importación desde SuperManagerLab

Los ficheros traen, por jugador y partido, minutos y valoración (más puntos SuperManager, precio y predicción).
No traen tiros, rebotes ni asistencias, ni edad ni altura. El nivel de cada jugador real se estima así:

```
ritmo  = (valoración + 300 · 0,8 · media del grupo de posición) / (minutos + 300)   [temporada anterior con peso 0,5]
nivel  = 59 + 7,5 · (0,6 · z(ritmo) + 0,4 · z(minutos por partido)), entre 38 y 86
```

Después se generan sus atributos para su posición y se ajustan hasta que su media coincide con ese nivel.
Atributos, posición concreta, edad, altura y peso quedan marcados como estimados. El cupo (nacional, comunitario,
extracomunitario) es real; el país no se inventa. Las estadísticas reales se guardan en su propia tabla.

## Motor de partido

Cada probabilidad tiene la forma `P = sigmoide(logit(base) + β · (ataque − defensa) / 20 + contexto)`.
Con ataque igual a defensa sale la media de la liga. Las constantes están en `src/core/engine.ts` (objeto `TUNE`).

Contextos: tiro tras pase, transición, campo propio, triple de esquina, bocina, rebote y canasta, sangre fría en
los dos últimos minutos igualados, fatiga, forma del día (según consistencia), tiempo de la basura y regresión del
marcador (quien va por delante baja algo la intensidad; sin ella los marcadores salían demasiado dispersos).

Calibración provisional (objetivos aproximados de la liga española, por equipo y partido; se sustituirán por los
calculados con datos reales):

| Medida | Objetivo | Simulado (1.500 partidos) |
| --- | --- | --- |
| Puntos | 76–86 | 82,9 |
| Posesiones | 69–76 | 72,0 |
| T2% | 51–56 % | 52,4 % |
| T3% | 33–38 % | 34,4 % |
| TL% | 72–79 % | 76,8 % |
| Triples / TC | 36–45 % | 39,8 % |
| TL / TC | 0,22–0,33 | 0,28 |
| Pérdidas | 11–14,5 | 12,7 |
| Rebote ofensivo % | 26–33 % | 28,3 % |
| Asistencias | 15–19,5 | 16,5 |
| Robos | 5,5–8,5 | 7,5 |
| Tapones | 1,8–3,5 | 2,0 |
| Faltas | 18–23 | 19,0 |
| Victorias locales | 54–66 % | 58,7 % |
| Minutos del más usado | 28–34 | 32,1 |

## Mapas de tiro

Media pista FIBA en decímetros con el origen en el aro: triple a 6,75 m y 6,60 m en las esquinas, zona de 4,90 m,
semicírculo restringido de 1,25 m. 14 zonas. Cada tiro guarda sus coordenadas redondeadas y la zona se calcula
sobre esas mismas coordenadas, así que el mapa, la tabla por zonas y la hoja estadística cuentan los mismos tiros.

## Universo generado

36 clubes ficticios (18 en la Liga ACB y 18 en la Primera FEB) con 12 jugadores inventados cada uno. Atributos de
1 a 99 a partir de un nivel por jugador, un perfil por posición y un estilo propio aleatorio. Evolución anual,
retiradas y cantera son provisionales (la fase 10 las sustituirá). Asciende el primero de la FEB y desciende el
último de la ACB.


## Mercado y economía (v0.4)

- **Sueldo de mercado** por media: 50.000 € · e^(0,085 · (media − 45)) → 45: 50 mil €, 60: 180 mil €, 70: 420 mil €, 80: 980 mil €.
- **Lo que pide un jugador**: ese sueldo con su media (si tiene menos de 25 años, media + 40 % de lo que le falta hasta su potencial estimado),
  × factor de edad (desde la v0.8: 1 hasta los 30 y −9 % por año a partir de ahí; ver «Economía y negociación»), ×1,1 si está descontento (moral < 40).
- **Valor de traspaso**: lo que pediría × factor de edad (3 hasta 21 años, 2,5 hasta 24, 2 hasta 27, 1,5 hasta 30, 0,9 hasta 32, 0,4 después)
  × 0,5 si su contrato acaba esta temporada y × 0,8 si acaba la siguiente.
- **Comprar**: el club vendedor acepta desde el valor de mercado (+30 % si es uno de sus 3 mejores) y si se queda con al menos 11 jugadores;
  el jugador acepta desde el 95 % de lo que pide. El traspaso sale de la caja; el sueldo debe caber en el presupuesto salarial.
- **Vender**: pujan los clubes con caja, presupuesto y sitio en la plantilla para los que el jugador estaría entre sus 9 mejores;
  ofrecen entre el 72 % y el 112 % de su valor.
- **Rescindir**: la mitad de lo que le queda de contrato.
- **Renovar**: solo en el último año; se suman los años nuevos.
- **Plantillas**: entre 10 y 16 jugadores.
- **Cuentas al acabar la temporada**: caja += presupuesto − sueldos pagados + premios (título ACB 800 mil €, FEB 250 mil €,
  finalista 300 mil €, playoffs 150 mil €). El presupuesto siguiente sube con los premios y baja un 10 % si la caja queda en negativo.
- **Pretemporada de la IA**: renueva a quien está entre sus 7 mejores, tiene 33 años o menos y cabe en el presupuesto; el resto queda
  libre. Después completa hasta 12 jugadores con los mejores agentes libres que pueda pagar. Cada verano llegan 24 agentes libres nuevos.

## Lesiones y moral

- **Lesión**: por partido, 1,5 % · (minutos / 30) · (1,25 − resistencia / 200). Gravedad de 1 a 34 partidos de baja
  (de «molestias musculares» a «rotura de ligamento»). En verano se recuperan 12 partidos.
- **Moral** (0-100): +3 al ganar, −3 al perder, ±2 según los minutos que juega frente a los que espera por su nivel en el club,
  y vuelve un 5 % hacia 70 en cada partido. En el motor suma o resta hasta 1,5 puntos de atributo.

## Partido en directo

El motor simula el partido completo con tus órdenes y la pantalla lo muestra posesión a posesión. Una orden nueva
(cambio, tiempo muerto, plan de tiro, cambios automáticos) se aplica al empezar la posesión actual y el resto se vuelve
a simular: lo ya jugado es idéntico porque la secuencia aleatoria no cambia hasta ese punto (lo comprueba una prueba).
Un tiempo muerto devuelve un 7 % de energía a los cinco en pista. Al guardar, el partido se graba con las mismas órdenes,
así que el resultado guardado es el que has visto.

## Cupos (v0.5)
- Cupo por nacionalidad: **NAC** = España; **COM** = Unión Europea y asimilados (FR, IT, LT, DE, GR, SI, HR, PT, Senegal y Nigeria por el acuerdo de Cotonú; «UE» en jugadores reales importados); **EXT** = el resto.
- Regla simplificada para los clubes españoles: **mínimo 4 nacionales y máximo 2 extracomunitarios** con contrato.
- Se comprueba al fichar, comprar, vender, despedir y subir canteranos. La IA también la respeta (en pretemporada busca nacionales si le faltan).
- Las plantillas generadas se corrigen al crearlas (se cambia la nacionalidad y el nombre de los que sobran). Los clubes extranjeros no tienen cupo.

## Calendario y competiciones (v0.5)
Un «día» del calendario es una semana.
- **Liga**: días 1-34 (jornadas). Playoffs ACB desde el día 35.
- **Copa del Rey**: los 8 primeros de la ACB tras la jornada 17. Cuartos día 18 (1-8, 4-5, 2-7, 3-6), semis día 19, final día 20. Partido único en casa del mejor clasificado.
- **Europa** (EuroLeague, EuroCup, Basketball Champions League): 16 equipos cada una (4 españoles + 12 extranjeros), dos grupos de 8 equilibrados por nivel, doble vuelta en los días pares 2-28. Los 4 primeros de cada grupo: cuartos A1-B4, B2-A3, B1-A4, A2-B3 y después semis y final, a partido único.
- Plazas españolas: licencias fijas de EuroLeague (Real Madrid, Barça, Baskonia, Valencia; en un universo importado, los 4 de más reputación); los 4 siguientes de la última ACB a la EuroCup y los 4 siguientes a la BCL.
- Los 36 clubes extranjeros llevan nombres públicos reales, pero **sus plantillas son inventadas** (la mitad con jugadores del país del club).
- Premios (título / final): ACB 800/300 mil €, FEB 250 mil, Copa 400/150 mil, EuroLeague 1,5 M/600 mil, EuroCup 600/250 mil, BCL 500/200 mil.

## Entrenamiento, instalaciones y ojeadores (v0.5)
- Cada verano, además de la evolución natural: con foco, +1,5 (≤ 24 años), +0,8 (25-29) o +0,3 (30+) en los atributos del foco; con «equilibrado», 0,4·(base/1,5) en todos los atributos ofensivos, defensivos y físicos.
- Todo × intensidad (suave 0,7 · normal 1 · duro 1,4) × (1 + 0,15·(instalaciones − 3)). Los decimales se redondean al azar (0,4 → 40 % de +1).
- Intensidad durante la temporada: lesiones ×0,8 / ×1 / ×1,3 y moral +0,2 / 0 / −0,4 por partido.
- Mejoras: instalaciones 500 mil € × nivel actual; ojeadores 150 mil € × nivel actual; máximo 5.

## Cantera (v0.5)
- Cada club español recibe juveniles de 16-17 años cada verano (3 el tuyo, 2 los demás). Calidad 40-48 (ACB) o 36-44 (FEB); potencial = media + 14-32 y un 8 % de «joyas» con +10.
- **Potencial estimado** = potencial + (u1 + u2 − 1)·(9,5 − 1,5·ojeadores): ±8 puntos con ojeadores de nivel 1, ±2 con nivel 5.
- Subir a un juvenil: contrato de formación de 30 mil € por 4 temporadas. A los 19 años, si no ha subido, se marcha (la IA sube a los suyos con potencial estimado ≥ 60 si tiene sitio).

## IA durante la temporada (v0.5)
- Cada 4 días, un club con menos de 10 jugadores sanos y menos de 16 en plantilla ficha al mejor agente libre que pueda pagar y le quepa en el cupo.

## Caras (v0.5, v0.7)
- Desde la 0.7 se elige el estilo en Datos: DiceBear Avataaars (por defecto), DiceBear Personas o facesjs. Mismo id → misma cara.
- Generadas (estilo clásico) con facesjs (Apache-2.0) usando como semilla el id del jugador: siempre la misma cara y no ocupa sitio en la partida.
- Tono de piel orientado por la nacionalidad; a partir de 31 años, canas progresivas y algunas entradas; los menores de 22, menos barba. La camiseta lleva los colores del club.
- Los jugadores reales importados no llevan cara inventada: se muestra su dorsal.

## Arquetipos (v0.6)
Cada arquetipo mira unos atributos clave; su nota es la media de esos atributos (algunos cuentan doble) y se queda el que más supera su umbral. Se muestran el principal y, si lo hay, un segundo.
- Anotador (creación, tiro de 2, penetración, finalización, tiro de 3) ≥ 63 · Tirador (tiro de 3 ×2, sin balón, libres) ≥ 66 · 3&D (tiro de 3 y defensa exterior ≥ 63) ≥ 65 · Director (pase, visión, manejo, IQ) ≥ 66 · Penetrador (penetración, finalización, velocidad, agilidad) ≥ 66 · Defensor (defensa exterior, robo, anticipación, agilidad, bloqueos) ≥ 65 · Protector del aro (tapón, intimidación, defensa interior, salto; 2,02 m o más, +0,4 por cm sobre 2,06) ≥ 66 · Reboteador ≥ 64 · Poste bajo (SF/PF/C) ≥ 66 · Pívot abierto (PF/C con tiro) ≥ 57 · Todoterreno ≥ 60 sin ningún punto débil (defensa, tiro y pase ≥ 52).
- Si no llega a ningún umbral: «Jugador de rol».

## Tendencias de jugador (v0.6)
Diez tendencias de 1 a 99: toques, tiro de 3, media distancia, penetración, poste, pase, esfuerzo defensivo, robos, tapones y rebote ofensivo.
- **Natural** = 50 + (nota del motor − centro) × escala, con la misma nota que usa el motor para esa acción (centro 55 y escala 1,6 en toques; centro 50 y escala 1,2 en el resto). Quien tira bien de tres tiene tendencia alta a tirar de tres.
- **Ajuste**: el motor suma (ajustada − natural) / escala a la nota que decide **cuánto** se hace cada cosa, no **lo bien** que se hace. Sin ajuste, el partido es idéntico al de antes.
- Toques: peso para ser quien acaba la posesión, e^(0,075·(uso − 55)). Tipos de tiro: e^(0,055·(nota − 50)) por tipo.
- Forzar cuesta: cada unidad de log(multiplicador) por encima de lo natural resta 0,18 en logit al acierto (y restringir lo sube).
- Esfuerzo defensivo: +defensa exterior e interior, y gasto de energía × (1 + ajuste/150) y algo más de faltas. Robos: más robos y pérdidas rivales, más faltas. Tapones: más tapones, más faltas en el tiro. Rebote ofensivo: más rebotes ofensivos, el rival sale más a la contra.

## Defensa de equipo (v0.6)
- Intensidad: conservadora (pérdidas rivales −0,22 logit, faltas ×0,85, cansancio ×0,93, acierto rival −0,03) · normal · presión (pérdidas +0,28, faltas ×1,25, cansancio ×1,12, acierto rival +0,05 cuando supera la presión).
- Prioridad: cerrar la pintura (el rival busca aro ×0,82, pintura ×0,85 y triple ×1,12; acierta −0,15 dentro y +0,08 de tres) o salir a tiradores (al revés: aro ×1,12, triple ×0,85; −0,12 de tres y +0,1 dentro).
- Marcaje especial (solo en directo): el elegido recibe un 40 % menos de balones y tira con −0,22 logit; el resto del rival, +0,04.

## Mercado (v0.6)
- **Mercado de traspasos**: abierto en verano y durante la liga regular hasta jugar la jornada 31, como en la ACB, donde se puede fichar hasta poco antes de los playoffs. Después, cerrado hasta el verano. Los agentes libres se pueden fichar siempre, salvo en playoffs. Ofertas de la IA por tus jugadores: 45 % de probabilidad diaria en verano y 16 % durante la temporada. La paciencia de las negociaciones se renueva tras la jornada 17.
- **Lo que pide un jugador para firmar contigo** = pide · moral · cláusula / (atractivo del club · encaje de años).
  - Atractivo = 1 + (reputación − 70)/200, + 0,06 si juegas EuroLeague, + 0,03 EuroCup, + 0,02 BCL.
  - Encaje de años = 1 − 0,05 × |años ofrecidos − preferidos|; prefiere 4 años con menos de 24, 3 hasta los 28, 2 hasta los 32 y 1 después.
  - Moral menor de 40: pide un 12 % más. Cláusula baja (menos de 1,5 veces su valor): pide un 4 % menos; muy alta (más de 4 veces): un 6 % más.
- **Paciencia**: empieza en 100 %. Cada oferta rechazada resta 20 (si te quedas a menos del 10 %), 30 (del 10 al 25 %) o 45 (más del 25 %). A 0, no vuelve a negociar contigo esa temporada. El club vendedor tiene su propia paciencia.
- **Club vendedor**: quiere su valor (× 1,3 si es de sus 3 mejores, × 1,05 si le quedan 2 o más años). Si pagas la cláusula, no puede negarse.
- **Cláusulas**: los contratos de la IA llevan una de 2,4 a 4 veces el valor del jugador. En los tuyos la eliges tú.
- **Ofertas que recibes**: en ventana, los clubes con dinero y sitio pujan por jugadores tuyos que entrarían en su rotación (80-115 % de su valor) y caducan en 3 días. Puedes aceptar, rechazar o pedir más una vez. Si tu jugador tiene una cláusula baja (≤ 2,2 veces su valor) y un club puede pagarla, a veces la pagan sin preguntar.
- **Intercambios**: el otro club valora a cada jugador que le das por su valor completo si entraría entre sus 8 mejores y por el 60 % si no; suma el dinero y lo compara con lo que pide por el suyo (+5 %).
- La IA también se traspasa jugadores entre sí y cubre en verano los puestos donde tiene menos de dos jugadores.

## Premios (v0.6)
Liga ACB y Primera FEB, fase regular, mínimo la mitad de los partidos y de los minutos posibles.
- MVP: VA + 0,12 × valoración por partido + 0,05 × victorias del equipo. Quinteto ideal: los mejores de esa puntuación en 2 exteriores (PG/SG), 2 aleros o ala-pívots y 1 pívot.
- Mejor joven (≤ 22 años) y sexto hombre (titular en menos de la mitad de sus partidos): por VA. Mejor defensor: DWS + 0,8 × (robos + tapones por partido) + 0,15 × rebotes defensivos por partido. Más mejorado: subida de media respecto al año anterior (+ 0,1 × VA para desempatar).
- MVP de la final: el jugador del campeón con más valoración sumada en la serie final (ACB) o en el partido final (Copa y Europa).

## Ojeo y canteras ajenas (v0.6)
- Ojear cuesta 25 mil €: el potencial estimado pasa a tener un error de ±2 como mucho (o menos con buenos ojeadores) y el jugador entra en tu seguimiento.
- En verano puedes llevarte a un juvenil de otra cantera pagando una compensación por formación = 40 mil € + 12 mil € por cada punto de potencial estimado por encima de 55 (máximo 8 juveniles en tu cantera).

## Calendario con fechas (v0.7)
- Liga: un partido por semana, los sábados, desde el primer sábado de octubre (34 jornadas).
- Europa: miércoles de las semanas impares 1-27 (14 jornadas); cruces en las semanas 30, 32 y 33. Copa del Rey: jueves, sábado y domingo de la semana siguiente a la jornada 17. Playoffs: un partido cada 2 días.
- Ningún club juega dos veces en la misma fecha (lo comprueba un test). Las partidas antiguas se recolocan respetando el orden.
- Mercado abierto en verano y hasta la jornada 30 de liga.

## Sistemas tácticos (v0.7)
- 8 sistemas de ataque y 8 de defensa. Cada uno cambia a qué zonas se tira, el acierto, pérdidas, asistencias, rebote ofensivo, desgaste y duración de la posesión.
- Algunos cruces tienen efecto propio (tabla VS). Por ejemplo, el Pick & Roll contra Drop da +0,06 de logit en media distancia, y el Pick & Pop contra Drop +0,08 en triples.
- Encaje: media de las valoraciones que pide el sistema en los cinco de pista (por ejemplo, Motion = 0,5·pase + 0,25·IQ + 0,25·juego sin balón).
- Bonificación = clamp(0,012·(encaje − centro), ±0,12) en logit. El centro de cada sistema es la media medida en las plantillas ACB, para que un equipo normal no gane ni pierda nada.
- Ritmo: lento = posesiones ×1,14 de duración y 0,7 de transición; rápido = ×0,88 y 1,35 de transición.
- IA: elige el sistema que mejor encaja (con algo de azar) y el ritmo según velocidad y resistencia de sus 8 primeros. Lo revisa cada 6 días.

## Emparejamientos, negar y 2 contra 1 (v0.7)
- Por defecto, tu mejor defensor exterior (o interior, si el rival es un pívot) defiende a su mayor peligro; el resto, por puesto. Los cambios manuales se guardan y se refrescan en cada fase de la posesión.
- Negar el balón: el marcado recibe ×0,62 tiros y ×0,5 balones, tira con −0,08 y su defensor se cansa ×1,2.
- 2x1: ×0,45 tiros y ×0,6 balones, −0,32 en su acierto y +0,25 de pérdidas si la tiene él. Sus compañeros tiran con +0,10 y el pasador doblado reparte ×1,8.
- La IA en el descanso niega al jugador que lleve 13 puntos o más, y le hace 2x1 si lleva 20 o más.

## Rachas y tiempos muertos (v0.7)
- Racha = puntos seguidos sin respuesta. Con 7 o más, el equipo en racha tira con +0,06 y el rival pierde más balones (+0,06).
- Tiempo muerto (FIBA 2 en la 1ª parte, 3 en la 2ª, 1 por prórroga): corta la racha rival, da +0,07 de energía a los de pista y +0,04 de concentración durante 6 posesiones.
- Automático: el ayudante lo pide si el rival hace el parcial que elijas (6-0 a 12-0) o si tus cinco están fundidos. La IA lo pide con 9-0.

## Cansancio acumulado y minutos (v0.7)
- Tras cada partido, cansancio += minutos·0,0073 (30 min ≈ 0,22). Se recupera ×0,72 por cada día sin jugar.
- Energía al empezar = 1 − 0,22·cansancio; desgaste en pista ×(1 + 0,25·cansancio). Riesgo de lesión ×(1 + 1,2·cansancio).
- Minutos objetivo: si pones X minutos a un jugador, el entrenador lo mete cuando va por debajo de X·(tiempo jugado/40) y lo sienta cuando va por encima. Con 0 minutos no juega salvo emergencia.
- Desarrollo por minutos (≤23 años): con ≥20 min por partido, +1 en 3 atributos de su puesto; con <6, −1 en 2.

## Roles, moral y química (v0.7)
- Rol esperado según su puesto en la plantilla por media: estrella (27 min desde la v0.14; antes 30), titular (23; antes 25), rotación (16; antes 17), suplente (10; antes 9) o reserva (3). Los de 21 años o menos esperan un escalón menos. v0.14: con la forma en −3 o menos espera hasta 8 minutos menos (1,5 por punto por debajo de −2); en racha (4 o más), hasta 4 más. Si aceptó su papel en una charla, espera como mucho los minutos hablados + 2 durante 10 partidos.
- Moral tras cada partido: ±2,5 por el resultado (la mitad fuera del top 8), más clamp((min. recientes − esperados)/5, −2,2, +1,2), más (química − 50)/50. Luego vuelve un 5 % hacia 68.
- Química (15-95) = 50 + 30·(continuidad del top 8 − 0,5) + 0,35·(moral media − 65) + min(10, partidos/3).
- En el partido, la química da ±0,05 de logit en acierto y quita pérdidas en la misma medida.

## Directiva y presupuestos (v0.7)
- Objetivo según el presupuesto dentro de la liga. ACB: título (2 primeros), playoffs (3-8), mitad alta (9-13), salvación (resto). FEB: ascenso, top 6 o mitad.
- Al final: superado +12 % de presupuesto, cumplido +5 %, fallado −8 %. La confianza sube o baja, pero nunca te despiden.
- Presupuesto de la IA: también aplica su resultado y una reinversión de caja, con el factor limitado entre 0,82 y 1,22.

## Entrenamiento individual (v0.7)
- Plazas = 2 + nivel de instalaciones (cantera incluida). Planes: un atributo, un grupo, un arquetipo o un nuevo puesto (este se añade como segunda posición).
- Puntos extra por temporada = 7 (≤19 años), 6 (≤21), 4 (≤24), 2,5 (≤28) o 1, por la intensidad del entrenamiento. Se reparten entre los atributos del plan; un solo atributo recibe el 70 %.

## Cesiones (v0.7)
- Solo con el mercado abierto. Puedes ceder a jóvenes a clubes ACB o FEB, que pagan parte del sueldo. Allí juegan los minutos que les dé su rol y vuelven al acabar la temporada, o antes si los repescas.
- Pedir cedido: su club no cede a nadie de su top 8, ni si se queda con 11 o menos jugadores. Debes pagar al menos el 50 % del sueldo.
- Los cedidos no se pueden vender, renovar ni traspasar mientras dure la cesión.

## Economía y negociación (v0.8)
- Sueldo pedido: factor de edad = 1 hasta los 30 años y luego 1 − 0,09·(edad − 30), con un mínimo de 0,35. Por ejemplo, 0,73 a los 33 y 0,55 a los 35. Al renovar se calcula con la edad que tendrá al empezar el contrato nuevo. En los menores de 25 cuenta el 40 % de lo que le falta para llegar a su potencial.
- Regateo: si a la oferta le falta un 30 % o menos, la otra parte cede: cesión += 0,35·lo que falta + 2 %. Hay un tope:
  - Jugador: 10 % (12 % si está contento; 18 % con 32 años o más), y 3 puntos más si es una renovación.
  - Club vendedor: 15 % (8 % si es uno de sus 3 mejores).
- Si la oferta ofende (falta más de un 30 %), no cede nada y la paciencia baja 40. Si no, baja 14 o 22 según lo lejos que esté la oferta.
- Caja a salarios: puedes pasar dinero de la caja al presupuesto salarial de la temporada en curso, y devolver lo que no estés usando. Al cerrar la temporada, lo que sobra del presupuesto vuelve a la caja. El presupuesto nuevo se calcula desde el presupuesto base, sin lo que añadiste.
- Lesiones: al terminar la temporada, el verano resta 40 partidos de baja a cada lesión, lo que cura casi todas.

## Arquetipos nuevos (v0.8)
- Pívot pasador: media de pase, visión, IQ y poste ≥ 52, solo para PF o C y con pase ≥ 50.
- Tirador de media: media de 2× tiro de dos, creación y consistencia ≥ 62, con tiro de dos ≥ 64.
- Atleta: media de velocidad, salto, agilidad y resistencia ≥ 64.
- Líder: media de liderazgo, experiencia, IQ y disciplina ≥ 62, con liderazgo ≥ 64.
- Cerrador: media de 2× sangre fría, creación y tiros libres ≥ 63, con sangre fría ≥ 66.

## Cambios en directo (v0.8)
- Al elegir a quién cambiar, el banquillo sale ordenado así: primero los que juegan en su posición (principal o secundaria), por su media en ese puesto; luego el resto, por media.

## Ligas de otros países: simulación rápida (v0.9)
- **Ligas:**
  - Francia, Italia, Alemania, Turquía y Grecia: los clubes que juegan en Europa más otros de su país.
  - NBA: 30 equipos.
  - NCAA: 16 universidades de las más conocidas.
  - Nombres públicos y plantillas inventadas. En Europa, la mitad de cada plantilla es del país; en la NBA, el 72 %; en la NCAA, la mitad son de EE. UU. y el resto de fuera, también españoles.
- **Fechas:**
  - Las ligas europeas juegan en los sábados de la ACB (Europa va en miércoles): ningún club juega dos veces el mismo día.
  - La NBA juega de mediados de octubre a mediados de abril, y la NCAA de noviembre a principios de marzo.
  - Todas se juegan a doble vuelta (la NBA, 58 partidos) y luego tienen playoffs: los 8 primeros (16 en la NBA, al mejor de 7). La NCAA hace un cuadro a partido único.
- **Nivel de un equipo:** media ponderada de la media de sus 9 mejores jugadores sanos, con peso 1 para los cinco primeros y 0,7, 0,55, 0,4 y 0,3 para los cuatro siguientes.
- **Resultado:**
  - diferencia = 1,1·(nivel local − nivel visitante) + factor cancha (3; 2,5 en la NBA; 3,5 en la NCAA) + azar (desviación ≈ 11).
  - total de puntos = 2·media de la liga + azar (≈ 11).
  - Si empatan, se juega prórroga de 5 a 12 puntos por equipo.
- **Estadísticas:**
  - Minutos según el orden por media (32, 30, 29, 27, 25, 20, 16, 12 y 9 por cada 40, escalados a 200 o 240).
  - Los puntos del equipo se reparten con un peso de minutos·e^(0,035·(ataque − 60)).
  - Rebotes, asistencias, robos y tapones se reparten igual con sus atributos.
  - Se guarda el total de la temporada, no cada partido: no hay hoja de partido.
- **NCAA → NBA:**
  - En verano dejan la universidad los de 23 años, los de 21-22 con media 64 o más y los de 20 con 69 o más.
  - Los de media 58 o más entran en la NBA por un draft de dos rondas, en el que eligen primero los peores.
  - El resto sale al mercado como agente libre: los puede fichar cualquiera, también tú.
  - Los universitarios no tienen contrato ni se pueden fichar ni ceder mientras están en la NCAA.
- **Salir de la NBA:** para irse a otra liga, un jugador de la NBA pide ×1,6 de sueldo.

## Economía (v0.9)
- **Sueldo de mercado:** 72.000 € · e^(0,11·(media − 45)). Son unos 210.000 € con 55 de media, 1,1 M€ con 70, 3,4 M€ con 80 y 10 M€ con 90. Las partidas antiguas se convierten solas, contrato a contrato.
- **Presupuestos:** masa salarial × (1,04-1,14) al crear la partida. La ACB de media tabla queda en 5-8 M€ y los grandes en 11-14 M€.
- **Taquilla** (en cada partido en casa): B · 0,0095 · ocupación / 0,7 · fase.
  - ocupación = 0,5 + 0,2·(reputación − 60)/30 + 0,35·(% victorias − 0,5) + 0,05·(reputación rival − 60)/30, entre 0,3 y 1.
  - fase: playoffs ×1,4, cruces europeos ×1,5, Europa ×1,1. En la Copa, ×0,6 para cada club.
- **Patrocinio:** B · (0,06 + 0,10 · % de victorias). **Gastos fijos:** B · 0,26.
- **Presupuesto siguiente:** B · (1 + 0,5·(taquilla + patrocinio + premios − gastos)/B + objetivo + reinversión), entre ×0,82 y ×1,25. B es el presupuesto base, sin la caja pasada a salarios.
- **Ascensos y descensos:** suben los 2 primeros de la Primera FEB y bajan los 2 últimos de la ACB.
  - El recién ascendido recibe al menos el 85 % del presupuesto más bajo de la ACB.
  - El que baja pierde el 40 % del suyo.

## Promesas, peticiones de salida y extracomunitarios (v0.9)
- **Promesas:** prometer un papel rebaja lo que pide el jugador. Titular (25 min) −10 %, rotación (17 min) −5 %, o unos minutos concretos (−10 % con 25 o más, −5 % con 17 o más, −2 % con 10 o más).
  - Tras cada partido se miran sus minutos de los 5 últimos: si juega 4 o más por debajo de lo prometido, suma un aviso y pierde 3 de moral.
  - Con 5 avisos la promesa se rompe: −15 de moral, pide salir y ya no se cree tus promesas.
- **Peticiones de salida:** el jugador pide salir tras 8 partidos seguidos con la moral por debajo de 35, o al romperle una promesa. Mientras tanto rinde 3 puntos menos en todos sus atributos.
  - Ponerlo en venta: le llegan más ofertas, un 10 % más baratas.
  - Prometerle minutos.
  - Hablar con él: sale bien con probabilidad 0,35 + liderazgo/200 + moral/300, una vez cada 6 días.
- **Extracomunitarios:** puedes tener los que quieras en plantilla, pero en ACB, Primera FEB y Copa solo se convocan dos por partido.
  - Primero los titulares del Quinteto; después, los de más media. Los marcados «fuera» son los últimos.
  - En Europa se convocan todos. La IA no pasa de tres.

## Informe del rival, quintetos y planes (v0.9)
- **Informe del rival:**
  - Peligro: su máximo anotador por partido (o el de más media, si aún no ha jugado).
  - Emparejamiento: tu mejor defensor sobre él, de entre tus 8 de más media. Si es exterior, por 0,7·defensa exterior + 0,3·agilidad; si es interior, por 0,6·defensa interior + 0,4·tapón.
  - Negarle el balón si promedia 15 puntos o más; 2 contra 1 si promedia 20 o más.
  - Prioridad: salir a tiradores si tira de tres 4 puntos más que la liga; cerrar la pintura si tira 4 menos.
  - Sistema defensivo: el que más suma entre el encaje con tu plantilla y su efecto contra el ataque rival.
- **Quintetos:** minutos, puntos a favor y en contra de cada combinación de cinco jugadores en tus partidos completos. +/- por 40 = (a favor − en contra) · 2400 / segundos juntos. En «Mejores» y «Peores» solo cuentan los de 10 minutos o más.
- **Planes guardados:** hasta 3. Guardan ataque, ritmo, plan de tiro, defensa y tiempos muertos, pero no los emparejamientos, que dependen del rival.

## Jóvenes y potencial (v0.10)

- Margen de crecimiento al generar: ≤19 años 6+U(0,12); ≤21 3+U(0,9); ≤23 1+U(0,5); ≤26 U(0,3). Un 5 % de los ≤21 son «joya» (+10).
- Cantera: potencial = máx(media+6, mín(88, 55 + 3·[ACB] + 12·g + 13·[joya 6 %])), con g normal.
- El potencial es un techo real: tras entrenamiento, plan y minutos, `capToPotential` escala los aumentos (bisección) para que la media nueva no pase de máx(media, potencial)+1.
- Ritmo de progresión: 0,30 / 0,25 / 0,20 de la distancia al potencial según edad.
- La IA solo sube canteranos con potencial estimado ≥ 66 y plantilla < 14; recibe 1-2 juveniles al año (tú 3).
- Partidas antiguas: una sola vez, `rebalanceYouth` recorta el potencial de los ≤23 a media + 18/12/6 (≤19/≤21/≤23), salvo joyas (+10).
- Sueldo de novato: máx(50.000, 0,35·sueldoPorMedia(media + 0,3·(potencial − media))), redondeado a 5.000 €.

## Minutos a mano (v0.10)

- Si fijas minutos, el valor de cada jugador para salir a pista resta 8·(jugados − esperados) y suma una prima 0,6·(objetivo − 20) que se desvanece a lo largo del partido. Con minutos fijados no se invierte la rotación en la basura; con 0 minutos o «fuera» no juega.
- Medido: ±2-4 minutos por partido sobre el objetivo.

## Plantillas reales (v0.10)

- Fuente: páginas de plantilla de cada club en acb.com (27-11-2026): nombre, dorsal, puesto, altura, país, edad y licencia (JFL → NAC, EXT → EXT, resto → COM).
- Medias: estimación propia (no hay valoración oficial), con desplazamiento −2 para encajar con la escala del juego (en v0.11 se quita y se recalibra; ver «Mundo real 2026-27»). Se marcan «Estimado»; atributos, potencial y contrato también son estimados. Se pueden exportar a JSON, corregir y cargar en una partida nueva.

## Jugadas y finales (v0.10)

- Jugada pedida: el elegido tira con 85 % de probabilidad; +0,10 de logit si es justo tras tiempo muerto (≤2 posesiones), +0,04 si no. Tirador: triple asistido (+0,25 si es de esquina); poste y pick and roll: tiro asistido cerca del aro.
- Faltas tácticas: perdiendo de 1 a 8 en el último minuto, la defensa hace falta al peor tirador de libres.
- Agotar posesión: empatados, último tiro; ganando, se usa toda la posesión.
- Momento clave: el directo se para a 2 minutos del final con ≤5 de diferencia y a 24 s con ≤3.

## Prensa (v0.10)

Crónica de tus partidos (MVP por valoración, remontada por la máxima ventaja en el jugada a jugada, triples) y titulares tras cada jornada ACB: líder, actuación de la jornada, sorpresa (gana el peor clasificado por ≥4 puestos) y rachas de ≥5. Todo son plantillas de texto sobre datos simulados.

## Draft NBA (v0.10)

Lotería para los 4 primeros puestos entre los 14 peores, con pesos 140, 140, 140, 125, 105, 90, 75, 60, 45, 30, 20, 15, 10, 5; el resto por orden inverso de victorias.

## Cuerpo técnico, pabellón y afición (v0.10)

- Niveles 1-5 (3 = neutro). Segundo entrenador: progresión ×(1 + 0,08·(n−3)). Preparador físico: lesiones ×(1 − 0,08·(n−3)) y recuperación base 0,72 − 0,03·(n−3). Médico: duración de lesiones ×(1 − 0,1·(n−3)).
- Coste: 1,5 % del presupuesto por año y nivel por encima de 9 en total; fichaje 5 % por nivel subido.
- Taquilla ×(1 + 0,15·(pabellón − 3)) × precio (barato 0,8, normal 1, caro 1,25). La ocupación sube 0,2·(afición−50)/50 y ±0,12 por precio barato/caro (mínimo 25 %, máximo 100 %). «Automático»: caro si llenarías ≥95 %, barato si ≤55 %.
- Ampliar: 2,5 M€ × nivel actual.
- Afición (0-100): +0,8 por victoria, −0,6 por derrota; en casa, +0,2 con entradas baratas y −0,3 con caras. Ventaja en casa extra 0,03·(afición−50)/50.

## Mundo vivo e historia (v0.10)

- Cada verano la reputación tiende a 60 (3 % de la distancia) más resultados; la afición se acerca un 20 % a la reputación.
- 7 % de probabilidad por club español de cambiar de patrocinador (nombres ficticios); 12 % de que un club FEB reciba un inversor (más reputación y presupuesto).
- Salón de la fama al retirarse: MVP, 3+ quintetos ideales o 300+ partidos con ≥12 de valoración. El club donde jugó 5+ temporadas retira su dorsal.
- «Hace X años»: aniversarios de títulos en la prensa.

## Puestos en la rotación (v0.11)

- Penalización por jugar fuera de sitio (`naturalPenalty`): 0 en su puesto principal, 1 en el secundario y 12 / 24 / 36 si está a 1 / 2 / 3 puestos de distancia (orden PG-SG-SF-PF-C). Se resta al valor con el que el entrenador elige quinteto y cambios, además de la media en ese puesto (`overallAt`).
- Efecto: si tienes dos PF de puesto principal juegan ellos de PF aunque un pívot tenga mejor media allí; el pívot solo juega de PF si tiene PF como puesto secundario o no queda nadie mejor. Medido en 200 partidos: 0,5-3 % del tiempo con alguien fuera de su puesto principal o secundario.
- El quinteto automático usa `pick = overallAt − naturalPenalty` en cada puesto.

## Minutos por puesto (v0.11)

- Cada jugador puede tener minutos objetivo en uno o varios puestos (`lineup.pos_minutes`, JSON `{puesto: minutos}`). La pantalla muestra x/40 por puesto y el total sobre 200.
- En el partido se cuentan los segundos de cada jugador en cada puesto (`slotSec`). El valor para estar en un puesto resta 8·(minutos jugados ahí − objetivo·transcurrido/40) y suma una prima 0,6·(objetivo − 20) que se desvanece en los 5 primeros minutos. Objetivo 0 en un puesto: −60 (no juega ahí salvo emergencia).
- «Repartir por puestos»: 30 / 18 / 10 minutos a los tres mejores de cada puesto principal, 16 a los de puesto secundario y el resto a vecinos, con tope de 34 por jugador; «Ajustar a 40 por puesto» reescala cada columna.
- Medido: los minutos reales por puesto quedan a 1-3 minutos del objetivo.

## Cambios y tiempo de la basura (v0.11)

- Ventanas: quien entra juega al menos 240 s y quien sale descansa al menos 180 s (170 / 120 si hay minutos fijados a mano). Antes se salía por faltas (≥ 3 / 4 / 5 según el cuarto) o energía ≤ 0,5. Medido: unos 40 cambios por equipo y partido (antes 87, con tramos de 1,4 minutos).
- Tiempo de la basura: se invierte solo la calidad del jugador (salen los que menos juegan), no el encaje en el puesto. Antes podía salir un pívot de base.

## Tácticas de la IA según su nivel (v0.11)

- El encaje de cada sistema se mide respecto al nivel del equipo (media de sus 8 mejores, `lift = nivel − 61`) y el ritmo con la velocidad relativa (`rel = velocidad − nivel`: rápido si > 6, lento si < −9). Así un equipo bueno no juega siempre a ritmo máximo. Medido con la ACB real: 83,5 puntos, 73 posesiones, margen medio 12,6.

## Curva de la media (v0.11)

- En `overall()` la parte positiva del perfil se descuenta poco a poco por encima de 88 (factor 1 − 0,9·(a − 88)/11). Un pívot con todo a 99 llega a 98; antes se quedaba en unos 87, y Jokić o Tavares no podían tener su media.

## Mundo real 2026-27 (v0.11)

- Fuentes: acb.com (plantillas ACB, 27-11-2026), basketball-reference.com (NBA, Euroliga y Eurocup 2026-27: totales por jugador, 2-12-2026), feb.es (PDF oficial de plantillas de Primera FEB 2026/27, 2-12-2026). Se cargan los clubes del juego que aparecen en esas fuentes: 30 NBA, 14 de Euroliga, 19 de Eurocup y 18 de Primera FEB. Si una plantilla real tiene menos de 12 jugadores se completa con jóvenes inventados del país del club (marcados como simulados).
- Puntuación de producción (Europa y NBA): pts + 0,75·reb + 1,4·ast + 1,5·rob + 1,0·tap − 1,2·pérd + (TC% − 0,46)·pts, menos 2,5 (C) o 1,2 (PF) para no inflar a los interiores; mezcla 60 % por partido y 40 % por 30 minutos.
- La puntuación se pasa a media por percentil dentro de cada liga:

  | Liga | mín | p25 | mediana | p75 | p90 | p97 | máx |
  |---|---|---|---|---|---|---|---|
  | NBA | 58 | 68 | 73 | 78 | 83 | 88 | 95 |
  | Euroliga | 58 | 67 | 72 | 76 | 80 | 83 | 86 |
  | Eurocup | 52 | 62 | 66 | 70 | 74 | 77 | 80 |
  | Primera FEB | 44 | 52 | 56 | 60 | 63 | 66 | 69 |

  Algunos casos se corrigen a mano (estrellas NBA con pocos partidos, jugadores lesionados); están en `FLOOR`, `CAP` y `ELFIX` del generador.
- Primera FEB: la puntuación es (pts + 0,9·reb + 1,4·ast) de la temporada anterior multiplicada por el nivel de la liga de procedencia (ACB 1,35; Primera FEB 1,0; G-League 0,9; otras ligas 0,85; NCAA 0,75; Segunda FEB 0,65; Liga U 0,45). Sin estadísticas: mediana − 3.
- ACB: media nueva = media anterior + máx(0, media − 68)·0,3, y luego se acerca un 35 % a 60 + valoración por partido. Correcciones a mano: Guillem Vives 68 y Sergi García 65, los dos con defensa exterior alta (marca `d`: defensa exterior ≥ media + 16 y defensa de bloqueos ≥ media + 13; el ajuste fino no toca esos atributos). Sin desplazamiento general (antes −2).
- Forma de los atributos: con el perfil por 36 minutos (puntos, rebotes, asistencias, robos, tapones, % de triples y libres) se sube o baja cada atributo respecto a lo esperado en su puesto (`applyProfile`); después un ajuste fino amortiguado deja la media exacta.
- Potencial de jugadores reales: sin joyas al azar; tope media + 14 / 10 / 5 / 2 / 0 (≤ 19 / ≤ 21 / ≤ 23 / ≤ 26 / más).
- Estimado y marcado como tal en la ficha: altura y nacionalidad en la NBA (bbref por partido no las trae); puesto, altura, nacionalidad y edad en Euroliga y Eurocup cuando no las sé con seguridad; nacionalidad en Primera FEB (el PDF no la trae: españoles salvo extranjeros conocidos). Media, atributos, potencial, contrato, peso, envergadura y mano siempre son estimados.
- Cupo: sin licencia en la fuente, el cupo sale del país. COM incluye UE, EEE, Suiza y los países ACP del Acuerdo de Cotonú.
- Agentes libres reales: jugadores que la prensa daba sin equipo en las ligas del juego a 2-12-2026 (Ibaka, Monte Morris, Omer Yurtseven, Richaun Holmes, Shake Milton, Brandon Boston Jr., Artūrs Žagars, Aleksej Pokuševski, Markquis Nowell, Jesse Edwards). Puede que alguno haya fichado después en otra liga; la ficha lo avisa.
- Jilson Bango (Casademont Zaragoza) entra lesionado (18 jornadas).

## Proyección de jóvenes (v0.11)

- Solo para ≤ 24 años. Abanico según edad: 7 (≤ 18), 5 (≤ 20), 4 (≤ 22), 3 (23-24).
- Suelo = media + 30 % del margen hasta el potencial estimado (mínimo +1). Techo = potencial estimado + medio abanico. Los dos con tope 97.
- Niveles (media mínima): 90 estrella NBA, 84 titular NBA, 79 rotación NBA o estrella de Euroliga, 75 titular de Euroliga, 71 rotación de Euroliga o estrella ACB, 67 titular ACB, 63 rotación ACB, 58 titular de Primera FEB; por debajo, rotación de Primera FEB o menos.
- Comparables: mismo puesto principal, altura ±6 cm, 25-31 años, media más cercana; primero jugadores reales.

## Cambios manuales (v0.12)

- Un cambio manual ya no apaga los cambios automáticos (antes sí, también cuando lo hacías desde un aviso del ayudante). La casilla «Cambios automáticos» sigue ahí para llevarlo todo a mano.
- El que entra a mano juega al menos 120 s (salvo 5 faltas, problemas de faltas o energía ≤ 0,5). Después conserva una preferencia que baja de +5 a 0 en los 180 s siguientes. El que sale descansa al menos el descanso mínimo normal (180 s; 120 s con minutos a mano).
- Para qué entra: «Normal»; «Para defender» (en el reparto de emparejamientos suma 15 × peso del atacante, así que se queda con el más peligroso que pueda defender sin un desajuste grande); «Para atacar» (×1,35 de probabilidad de tirar mientras esté en pista). Con «defender» o «atacar» puede salir antes de los 2 minutos en un final igualado si toca justo lo contrario (ver ataque-defensa).

## Emparejamientos defensivos (v0.12)

- Primero los manuales. El resto se reparte probando las 120 asignaciones posibles y quedándose con la de mayor suma de `peso(atacante) × (calidad − 2 × coste de desajuste − lejanía de puesto)`.
  - Peso: e^((peligro − 60)/20), con peligro = uso + 0,5 × su mejor faceta de tiro (× sus órdenes de tiro).
  - Calidad: defensa exterior, interior o la media de las dos según cómo ataca él (tiros de fuera, penetraciones o poste).
  - Coste de desajuste: si el atacante le saca más de 5 cm, 0,9 por cm de más (más si juega al poste) y algo por fuerza; si es más de 6 puntos más rápido (velocidad y agilidad), 0,6 por punto (más si juega fuera o penetra).
  - Lejanía: 4 por cada puesto de distancia a partir de dos (un base no defiende a un ala-pívot).
- En zona (2-3, 3-2, 1-3-1) cada uno defiende su zona (por puestos).
- Medido con las plantillas reales de la ACB: desajustes de 10 cm o más del 8,7 % al 5,6 % de los emparejamientos, bases sobre interiores del 1,4 % al 0,7 %, diferencia media de altura de 5,5 a 4,8 cm. El atacante más peligroso sigue llevándose uno de los dos mejores defensores.

## Desajustes en ataque y reacción de la defensa (v0.12)

- Ventaja del atacante sobre su defensor por tipo de tiro (puntos de atributo): poste 0,45 × diferencia de altura + 0,12 × diferencia de fuerza (−8 a 9); aro 0,35 × diferencia de rapidez + 0,15 × altura (±8); media 0,15 × rapidez + 0,15 × altura (±5); triple 0,12 × altura + 0,06 × rapidez (±3).
- Suma `mismatchMake = 1` × ventaja al ataque del tiro. El ataque busca al jugador con ventaja (× e^(0,06 × (aprovechable − 2))) y ese tipo de tiro (× e^(0,06 × (ventaja × habilidad − 2)) al aro o al poste). Aprovechable = mejor ventaja de poste o aro × lo bien que sabe usarla (0-1).
- Si un atacante anota o recibe falta dos veces en 10 posesiones aprovechando un desajuste de 4 o más, la defensa reacciona durante 14 posesiones: primero cambia el emparejamiento (ese atacante pesa ×1,5 y su desajuste ×2); si no hay a quién cambiar o vuelve a pasar, manda ayudas (−0,15 al acierto del ayudado por dentro, −0,05 por fuera; +0,05 a los demás, que reciben más liberados). Sale en el jugada a jugada como «Ajuste defensivo». Unos 0,5 por partido.

## Rotaciones (v0.12)

- La calidad pesa más al elegir quién juega: valor = media + 0,7 × (media − 60) − cansancio (`qualityK = 1,7`).
- Dosificación: quien va camino de más de 32 minutos pierde 3 puntos por minuto de exceso (no en el cierre ni con minutos a mano).
- Quinteto equilibrado: −4 por cada tirador que falte hasta dos (triple ≥ 62), −5 sin nadie que suba el balón (manejo ≥ 58), −4 sin nadie que proteja el aro (≥ 55), −5 sin ninguna de las dos estrellas si alguna puede jugar (así descansan por turnos: del 24 % al 15 % del tiempo sin ninguna).
- Tras el descanso sale el quinteto titular (si está fresco y con menos de 4 faltas): de 3,0 a 4,5 titulares al empezar el 3.er cuarto.
- Cierre (últimos 4 minutos con 12 puntos o menos, o prórroga): el cansancio pesa 24 en vez de 40, +7 a los titulares y hasta +4 a quien lleva más de 12 puntos.
- Ataque-defensa (últimos 90 s con 6 puntos o menos): en cada parada, si toca atacar entra un jugador de ese puesto claramente mejor atacando (+9 o más) por un especialista defensivo (y al revés antes de defender). Uno por parada y 4 por partido como mucho.
- Los apartados (rol «fuera» o 0 minutos) solo entran si no queda nadie.

## Calibración con datos reales (v0.12)

- Los objetivos del banco de calibración (`tests/calib.ts`) dejan de ser aproximaciones de memoria. Ahora salen de la Liga Endesa 2024-25 (medias por equipo de content.draftexpress.com: 86,0 puntos, 76,3 posesiones, 54,8 % de 2, 35,4 % de 3, 76,3 % en libres, 43 % de tiros de tres, 0,32 libres por tiro, 12,9 pérdidas, 30 % de rebote ofensivo, 17,6 asistencias, 7,4 robos, 2,7 tapones, 21,5 faltas) y de los puntos por partido de basketball-reference.com (88,1 en 2025-26; 92,5 en las 9 primeras jornadas de 2026-27).
- Cambios en `TUNE`: acierto base aro 0,732, poste 0,505, media 0,43, triple 0,288; reparto de triples 1,55; pérdidas 0,152; faltas sin tiro 0,19 y en el tiro +8 %; tapones −10 %; asistencias +2 a 6 %; rebote ofensivo 0,325; 16,6 s por posesión; transición 0,16; ventaja de campo 0,08; regresión del marcador 0,11.
- Resultado (3 semillas × 800 partidos): 88,9-89,9 puntos, 75,0-75,2 posesiones, 53-55 % de 2, 34-36 % de 3, 42-44 % de tiros de tres, 2,5-2,8 tapones, 21-22 faltas, 60 % de victorias locales. Con las plantillas reales de la ACB: 89,7 puntos y 75,4 posesiones.

## Datos reales (v0.12)

- Rolands Smits entra en Baskonia (fichaje oficial del 11-11-2026 según Eurohoops; no estaba en la descarga de acb.com). Su ficha cita esa fuente.
- Agentes libres ex ACB comprobados uno a uno el 3-12-2026, cada uno con su fuente en la ficha: Vincent Poirier (deja el Efes en junio y sigue sin equipo en agosto, sin fichaje conocido después), Alex Len (Baskonia rescinde su contrato el 23-9-2026) y Mindaugas Kuzminskas (agente libre según Wikipedia). Otros candidatos se descartaron porque ya tenían equipo (Mirotic en Valencia, Angola en Japón, Caboclo en Brasil) o porque no se pudo confirmar.

## Arreglos (v0.12.1)

- Partido en directo: se guarda con los mismos equipos y la misma semilla que se vieron. Antes el guardado volvía a cargar los equipos después de recuperar el cansancio de los días sin jugar, así que a mitad de temporada el resultado podía cambiar (prueba: 80-104 en directo, 96-97 guardado).
- Convocatoria: 12 jugadores (antes hasta 16). Primero los titulares elegidos, luego por media; los que dejas «fuera», solo si faltan. Se mantiene el límite de 2 extracomunitarios en competiciones españolas.
- Agentes libres: siempre al menos 30 generados (marcados como simulados) además de los reales.

## Papeles y minutos (v0.13)

- Papeles: Automático, Estrella (32 min), Titular (27), Sexto hombre (23), Rotación (17), Especialista (10), Poco (4) y Fuera (0). Son objetivos, no límites: el cansancio, las faltas y el marcador mandan.
- Plan de minutos antes del partido: cada papel elegido aporta sus minutos; a los «Automático» se les reparte el resto con la plantilla 30-28-27-26-25-22-19-17-13-9-4-1 (ordenados por media) más un ajuste por calidad. Todo se escala a 200 minutos y nadie pasa de 36.
- Durante el partido (cuartos 1 a 4, sin minutos a mano): valor −= k × (minutos jugados − objetivo × tiempo transcurrido / 40), con k = 8 y tope ±45 para papeles elegidos (`roleK`), y k = 2,2 y tope ±9 para automáticos (`planK`). Al principio del partido, −0,6 (elegidos) o −0,35 (automáticos) × (objetivo − 20), que se apaga en los primeros 5 minutos. Solo cuenta en su puesto natural (o adyacente si el papel es elegido); fuera de sitio solo resta.
- Rendimiento: desde el minuto 6, ±5 según su valoración (VAL − 0,42 × minutos) × 0,5. Solo suma en su puesto natural.
- Cierre: +7 también a Estrella y Titular.
- Resultado (banco de calibración, 800 partidos): minutos del 1.º al 12.º de cada equipo 30,2 / 27,6 / 25,7 / 23,7 / 21,5 / 19,0 / 15,9 / 13,4 / 10,8 / 7,6 / 3,7 / 1,4.

## Jugar para y espaciado (v0.13)

- «Jugar para» un jugador: su peso al elegir quién tira se multiplica por 1,5 (`focusMult`).
- Espaciado:
  - Tiradores en las esquinas: triples ×1,1; con dos tiradores en pista (triple ≥ 62), +25 % de triples desde la esquina y +0,04 en el aro; sin ellos, −0,03 en el aro.
  - Cinco abierto: poste ×0,6 y aro ×1,12; +0,06 en el aro si el pívot tira (≥ 62), y −0,03 en triples si no; rebote ofensivo −0,04.
  - Dos grandes: poste ×1,25 y triples ×0,88; −0,03 en el aro y +0,03 en el poste; rebote ofensivo +0,035.
- Las dos cosas se pueden cambiar en directo y quedan en el jugada a jugada.

## Consejos del ayudante en ataque (v0.13)

- Jugar para: el jugador con más ventaja (5 o más) sobre su defensor.
- Espaciado: esquinas si hay al menos dos tiradores (triple ≥ 68); cinco abierto si el pívot tira (≥ 62); dos grandes si los interiores son claramente mejores.
- Sistema de ataque: el que mejor rinde contra su defensa.
- Ritmo: según la diferencia de velocidad y resistencia (±4).

## Mercado (v0.13)

- Precontratos: con jugadores a los que les acaba el contrato esta temporada en otro club (ni NCAA ni NBA). Comprueba cupo, plaza en la plantilla de la temporada que viene y presupuesto (presupuesto − contratos que siguen − otros precontratos); el jugador decide como en cualquier oferta. Llegan al empezar la temporada siguiente, sin traspaso.
- Cedidos: estadísticas en su club y minutos de media en sus 5 últimos partidos; se pueden recuperar.

## Estadísticas (v0.13)

- Se quita WS (y OWS/DWS): se queda VA (victorias añadidas), que mide lo mismo frente a un jugador de reemplazo.
- ±/40: diferencia de puntos del equipo por cada 40 minutos con él en pista (desde 10 minutos jugados).

## Plan de minutos por valor (v0.14)

Sustituye a la plantilla fija de la v0.13 (30, 28, 27, 26…). Código: `src/core/rotation.ts`, el mismo para el motor y para la pantalla Rotación.

- Valor de un jugador en un puesto = media en ese puesto + 0,7 · (media − 60) − penalización por no ser su puesto (0 el suyo, 1 el segundo, 12/24/36 según la distancia) + 0,6 · forma + impacto − 10 · cansancio acumulado.
- Impacto = 0,3 · (su ±/40 esta temporada con el club − el ±/40 del equipo) · minutos / (minutos + 300), con tope de ±3.
- Reparto: los papeles elegidos ponen primero sus minutos (en sus puestos naturales); luego los 200 minutos que quedan (40 por puesto) se reparten minuto a minuto al jugador y puesto con más valor en ese momento. Cada minuto ya asignado le resta 1 punto (3 más por minuto por encima de su tope físico); entrar en la rotación cuesta 10 puntos de una vez, así que el 11.º y el 12.º casi no juegan.
- Tope físico = 28 + 0,2 · (resistencia − 60), entre 25 y 32, menos 6 · cansancio acumulado.
- En el partido el entrenador sigue el plan con la misma fuerza que antes (`planK` 2,2 y tope ±9) y, fuera de su puesto natural, un jugador pierde 4 puntos si el plan no le da minutos en ese puesto.
- Resultado (banco de calibración, 800 partidos): minutos del 1.º al 12.º de cada equipo 31,2 / 28,4 / 26,2 / 24,3 / 21,9 / 19,0 / 16,4 / 13,4 / 9,8 / 6,6 / 2,8 / 0,8. Con las plantillas reales de la ACB, 27,3 / 24,7 / 23,1 / 21,6 / 19,9 / 18,3 / 17,0 / 15,2 / 13,1 / 10,2 / 7,1 / 3,3 (más repartido porque las plantillas son más igualadas), y el plan se cumple con una diferencia media de 2,9 minutos por jugador y partido. Puntos: 89,2-90,6 por equipo (tres semillas).

## Estado de forma (v0.14)

- Tras cada partido (ACB, Primera FEB, Copa y Europa): esperada = (0,35 + 0,02 · (media − 63) + ajuste por puesto) · minutos; ajuste: base −0,08, escolta −0,045, alero −0,05, ala-pívot +0,055, pívot +0,09 (v0.16, medido en una temporada simulada de la ACB: 0,349 VAL por minuto con 63 de media y +0,0198 por punto; antes era 0,48 y casi todos salían «bajo de forma»). Partido = clamp((VAL − esperada) / máx(10, minutos) · 20, −10, 10). Forma nueva = forma · (1 − p) + partido · p, con p = 0,3 · minutos / (minutos + 10). Quien juega menos de 3 minutos (o no juega) se queda con el 95 % de la que tenía.
- La forma típica se mueve entre −2 y +2, con rachas de ±5.
- Pesa en los minutos (0,6 puntos de valor por punto de forma) y da confianza: +0,15 a sus valores de juego por punto de forma.
- Etiquetas: en racha (5 o más), buena forma (2), normal, bajo de forma (−2), muy mal (−5).

## Charlas con los jugadores (v0.14)

Una charla cada 6 días con cada jugador (desde Rotación o desde su ficha).
- Explicarle su papel: acepta con probabilidad 0,45 + 0,25 si está bajo de forma (−2 o menos) − 0,25 si está en racha (3 o más) + 0,2 si el plan no le quita más de 3 minutos respecto a lo que le daría el entrenador en automático − 0,2 si le quita más de 8 + (liderazgo − 50)/200 + (disciplina − 50)/250 + (moral − 50)/250 − 0,1 si es una de las dos estrellas (entre 0,1 y 0,9). Si acepta: −1 de moral y durante 10 partidos espera los minutos hablados. Si no: −6.
- Darle confianza: +7 de moral y +1,5 de forma si tiene la moral por debajo de 65 o la forma en negativo; si no, +2 de moral.
- Exigirle más: si está bajo de forma, reacciona con probabilidad 0,45 + (disciplina − 50)/150 + (experiencia − 50)/300 (+3 de forma, −2 de moral) o se lo toma mal (−7 de moral). Si no está bajo de forma: −4 de moral.

## Precontratos con universitarios y NBA (v0.14)

Código: `src/core/outlook.ts`.
- NCAA: a cualquier universitario, le queden o no años. Proyección en el draft = su puesto por media + la mitad de lo que le falta hasta su potencial estimado, entre los que se presentarían este verano (los de 23 años; de 21-22 con 64 o más; de 20 con 69 o más) y los que ya tienen precontrato; con menos de 58 de media, sin draft. Entre los 14 primeros no escucha ofertas. Pide ×1,4 si sale en primera ronda, ×1,1 en segunda y ×0,9 sin draft; +15 % por cada año de universidad que le quede (años = 23 − su edad la temporada que viene); −15 % si es español y el club también.
- El acuerdo se anula si sale elegido en la primera ronda del draft (noticia para el club). En la segunda ronda no se le elige: se queda en Europa. Si no, llega al empezar la temporada.
- En pretemporada (antes de la primera jornada, con la NCAA sin empezar) deja la universidad y se incorpora ya, como un fichaje libre.
- NBA: solo en su último año de contrato. Si su equipo le renovaría (está entre los 7 mejores de su plantilla y tendrá 33 años o menos), no escucha. Si no, pide ×1,2 (en lugar del ×1,6 de quien deja la NBA con contrato); un español con un club español, un 10 % menos.

## Datos reales (v0.14)

- Jorge y Guillermo Díaz Graham: acabaron la NCAA en 2026 (Oregon State y San Francisco) y juegan en la G League con los Texas Legends (números 1 y 3 del draft internacional de la G League, 3-7-2026; debut el 8-11-2026). Como el juego no simula la G League, aparecen sin equipo, igual que el resto de agentes libres reales (definidos como «sin equipo en las ligas del juego»), y su ficha lo explica. Alturas de los Texas Legends (2,11 y 2,13), nacimiento de FIBA (29-6-2003); media y cupo estimados.
- Aday Mara y Baba Miller: nacionalidad española (antes estimada como estadounidense) según la prensa (zonadebasquet.com, 19-10-2026).
- Otros españoles que acabaron la NCAA en 2026 ya estaban en el juego con su club (Pablo Tamba, Owen Aquino, Adrià Rodríguez, Mario Saint-Supéry); de Valentino Pinedo no se pudo confirmar su equipo y no se añade.
- En las partidas ya empezadas en 2026-27 con el mundo real, estos cambios se aplican solos al abrirlas.

## Acciones de ataque por jugador (v0.15)

Código: `src/core/actions.ts` (definiciones y encaje) y el motor («acción del jugador»).
- 13 acciones. Con balón: pick and roll (manejador), penetrar y doblar, aislamiento, tiro tras bote, poste bajo, dirigir desde el poste alto. Sin balón: tirador de esquina, salir de bloqueos, cortes y puerta atrás, continuación, pick and pop. Hábitos: ir al rebote ofensivo y salir a la contra.
- Encaje (0-99), por ejemplo: pick and roll = 0,3 manejo + 0,2 penetración + 0,2 visión + 0,15 pase + 0,15 tiro de dos; tirador de esquina = 0,75 tiro de tres + 0,15 IQ + 0,1 movimiento sin balón; continuación = 0,35 finalización + 0,25 salto + 0,2 fuerza + 0,2 altura (50 + 2,5 por cm por encima de 2,00, entre 15 y 95). El resto, en el código.
- Automáticas: las tres de mejor encaje más un extra por puesto (base: pick and roll +7; pívot: continuación +7, poste +4…). Rebote y contra solo si su encaje es 75 o más.
- Peso en cada posesión = orden (1 / 0,6 / 0,35) · e^((encaje − 60)/30) · e^(0,02 · deslizadores de ataque que la empujan) · partido. El partido multiplica por: la posesión que se agota (menos de 6 s: aislamiento y tiro tras bote ×1,7, pick and roll ×1,2, poste alto, cortes y bloqueos ×0,5); final igualado (últimos 3 min, ±6): pick and roll, aislamiento y tiro tras bote ×1,25 (×1,5 con sangre fría 60+); perdiendo de 8 o más en los últimos 5 minutos: triples ×1,5, cortes y poste ×0,7; ganando de 10 o más: poste, aislamiento y poste alto ×1,2; ventaja contra su defensor (×e^(0,06·ventaja) al atacar el aro, ×e^(0,1·ventaja) al poste; con ventaja clara se abre menos); defensa rival (zona: esquina ×1,25-1,4, poste alto ×1,15-1,3, poste ×0,7-0,85; cambios: aislamiento ×1,3, poste ×1,2, pick and roll ×0,8; drop: pick and pop ×1,35, tiro tras bote ×1,2; dos contra uno al bloqueo: continuación ×1,3, pick and roll ×0,75…); sistema propio (pick and roll: pick and roll y continuación ×1,4; movimiento: cortes ×1,4, bloqueos ×1,35; aislamientos: aislamiento ×1,6…); espaciado; compañeros (el pick and roll sin bloqueador en pista ×0,7; continuación y pick and pop sin manejador ×0,65; esquina sin quien penetre ×0,8; con 3 o más que quieren el balón, las de balón ×0,85); cansancio (bloqueos, cortes y contra ×(0,6 + 0,4 · energía)); y lo que funciona ese partido (tras 4 usos, ×e^(0,6 · (puntos por uso − 1)) entre 0,7 y 1,4; si una acción pasa del 35 % de las del equipo, ×0,85: la defensa se ajusta).
- Lo que cambia: el tipo de tiro (multiplicadores de cada acción divididos por los de sus automáticas: con todo en automático el reparto medio no cambia), asistido (0,6 · diferencia respecto a sus automáticas, y −0,3 porque parte de las asistencias ya salen de los pases), esquina, acierto (0,12 por cada 20 puntos de encaje respecto a sus automáticas; −0,025 en los tiros de dos) y más o menos tiros (×e^(0,5 · diferencia de acciones con balón respecto a sus automáticas)).
- Pases: penetrar y doblar (0,2), pick and roll (0,19), poste alto (0,3) y poste bajo (0,1, ×1,6 si le dobla uno más fuerte) pueden acabar en pase (× pase/60 entre 0,5 y 1,4; ×0,3 con ventaja clara; ×0,5 al jugador para el que se juega). El que recibe: tirador (esquina, bloqueos, pick and pop), bloqueador (continuación o pick and pop) o el que corta, según sus acciones. Su tiro, −0,15 de logit (la defensa rota).
- Ayudas que dejan a alguien solo: cuando una acción acaba cerca del aro, la ayuda llega con probabilidad 0,04 (0,08 con el campo abierto, 0,22 en el juego de dos) · e^((ayuda rival − 50)/40); si el que ataca ve el pase (pase/75 entre 0,35 y 0,9), triple de esquina asistido para el tirador que esté solo (+0,15 de logit).
- Asistencias: el pasador al azar pesa ×(1 + 1,2 · (pick and roll + 0,7 · penetrar + 0,8 · poste alto)) según sus acciones: los que dirigen dan más asistencias.
- Rebote ofensivo: +0,08 de logit por peso de los que van al rebote y ×(1 + 0,6 · peso) para quién lo coge; los que salen a la contra suman 0,025 a la probabilidad de correr y el rival rebotea algo mejor.
- Estadísticas: usos y puntos por acción y temporada (los pases que dan canasta cuentan para la acción del pasador).
- Calibración: pase al aro un poco menos de faltas (−3,5 %), posesiones algo más largas (16,72 s) y +8 % de triples con acciones (`actThree`). Banco (1.500 partidos, semillas 1-3): 88,8-90,0 puntos, 74,2-74,9 posesiones, 0,532-0,552 en tiros de dos, 0,425-0,440 de triples por tiro.

## Espaciado (v0.15)

- Según quién esté en pista (por defecto): cinco abiertos si los interiores tiran y hay 3 tiradores; cuatro abiertos y uno dentro con un interior que no tira y 3 tiradores; dos grandes con dos interiores que no tiran; esquinas con dos tiradores; si no, normal.
- Cuatro abiertos y uno dentro: el interior (el pívot que menos tira) recibe ×1,15 balones, poste ×1,4 y triples ×0,8; los demás, triples ×1,08 y poste ×0,6; aro ×1,08 (+0,04 con 3 tiradores); esquina +0,15 para los tiradores; rebote ofensivo −0,015.
- Juego de dos: el que mejor juega el pick and roll (×1,5 balones) y el interior que mejor continúa o se abre (×1,35); los demás ×0,8. Pick and roll ×2, continuación y pick and pop ×1,8 (la que le encaje, ×2,5), pases del pick and roll ×1,6 hacia ese interior; aro +0,05 con 3 tiradores, poste −0,04; rebote ofensivo −0,03.

## Recomendaciones de fichajes (v0.15)

Código: `src/core/advisor.ts`. Necesidades (puestos y perfiles frente a tu liga), candidatos (libres, traspasos, cesiones de los que juegan menos de 12 minutos, precontratos y universitarios o NBA que escuchan), mejora en su mejor puesto (+2,5 por perfil que falta, +1,5 joven con margen, −1 con 33 años o más) y coste (sueldo + traspaso entre los años; el club pide un 30 % más por sus tres mejores y un 20 % menos si el jugador quiere salir). Puntuación = mejora − 2 · coste del primer año / sueldo medio de tu plantilla. Solo los que caben en el presupuesto y en el cupo, y con el mercado abierto.

## Ajustes indicados por el usuario (v0.15)

- Trae Bell-Haynes: creación +8, manejo +4, penetración +2, pase y visión +8 (se genera sus tiros y es mejor pasador).
- Miguel González: alero y ala-pívot; buen defensor exterior y defensa +8/+6/+4.
- Nico Brussino: alero y ala-pívot, todoterreno (pase, visión, rebote y defensa +2 a +4).
- Justin Jaworski: solo escolta; tiro de tres +10, sin balón +6, defensa −6 a −12.
- Matija Lukic: alero, con escolta como segundo puesto.
- Cada atributo queda en su media + ese valor (al menos 3 más o 3 menos que antes) y la media se recalcula. En su ficha pone que es criterio del usuario. En las partidas empezadas se aplica una vez al abrirlas.

## Búsqueda de fichajes y encaje de estilo (v0.15.1)

- Qué buscas (cambia la mejora y lo que pesa el dinero):
  - Un titular: solo los que superan a tu titular en su puesto (mejora = lo que le supera + la mitad de lo que tu titular supera a tu suplente). Dinero ×2.
  - Un suplente: los que superan a tu suplente (mejora hasta tu titular + 2; si es mejor que tu titular, se avisa de que querrá minutos de titular). Dinero ×2,6.
  - A futuro: 23 años o menos y 6 o más de margen hasta su potencial estimado; mejora = 0,6 · (lo que tendría con su potencial − tu titular) + 0,3 · (ahora − tu suplente), al menos 0,5; +0,15 por punto de margen. Dinero ×1,5.
  - Gangas: (mejora + perfiles + estilo) / (coste del primer año / sueldo medio de tu plantilla + 0,35) · 2: lo que más mejora por euro.
  - Una estrella: al menos 3 más que tu titular y que la media de titulares de tu liga en ese puesto. Dinero ×0,6.
  - Lo que más mejore: titular o suplente (como en la 0.15). Dinero ×2.
- Lo recomendado (★): con presupuesto modesto (último tercio de tu liga), gangas; si tienes un titular flojo, un titular; si no, lo que más mejore.
- Filtros: puesto, media desde/hasta, edad máxima, sueldo y traspaso máximos, dónde (fichar ahora, cedidos, próxima temporada) y ver también los que no caben. Orden: mejor opción, encaje de estilo, más baratos o más jóvenes.
- Estilos (código: `src/core/style.ts`), nota 0-99: correr a toda pista (0,35 velocidad + 0,2 agilidad + 0,2 resistencia + 0,15 finalización + 0,1 manejo), triples y espaciado (0,65 tiro de tres + 0,2 sin balón + 0,15 IQ), presionar a toda pista (0,25 velocidad + 0,2 agilidad + 0,2 robo + 0,15 defensa exterior + 0,1 resistencia + 0,1 anticipación), pick and roll (el mejor encaje de manejador, continuación o pick and pop), juego interior (0,35 poste + 0,2 fuerza + 0,2 finalización + 0,15 rebote ofensivo + 0,1 altura), mover el balón (0,3 pase + 0,25 IQ + 0,25 sin balón + 0,2 visión), defensa (0,3 exterior + 0,25 ayudas + 0,2 interior + 0,15 anticipación + 0,1 disciplina) y uno contra uno (el mejor encaje de aislamiento o tiro tras bote).
- Tu estilo, según tu táctica: todos los estilos pesan 0,5 y suman: ritmo rápido +3 a correr (lento: +1 a interior y a mover el balón); sistema de ataque +3 al suyo (pick and roll → pick and roll; pick and pop → pick and roll +2 y triples +2; movimiento → mover el balón; espaciado y tiro → triples +3 y correr +1; poste → interior; aislamientos → uno contra uno; transición → correr); presión alta +3 a presionar; cambios de asignación +2 a defensa (otras defensas que no sean individual, +1); espaciado abierto +1,5 a triples, dos grandes +1,5 a interior, juego de dos +2 a pick and roll; plan de tiro con más triples +1,5 a triples y más tiros cerca +1 a interior.
- Encaje con tu estilo = media de sus notas con esos pesos. En la ficha y en las recomendaciones se dice en qué de lo que pide tu estilo está por encima (3 o más) o por debajo de su propia media. En la mejor opción suma 0,1 · (encaje − 60).

## Versión 0.16

- Bajar de categoría (código: `transfers.ts`, `stepDownFactor`). Nivel de un club = reputación + Europa (EuroLeague +10, EuroCup +4, Champions League +2). Nivel que espera un jugador = 0,5 · nivel de su club + 0,5 · (65 + 2,5 · (media − 70)), 10 menos si juega menos de 15 minutos; un agente libre, solo lo de su media. Si tu club está más de 6 por debajo, pide un 3 % más por cada punto de diferencia (hasta +60 %); prometerle ser titular deja la diferencia en el 60 %. Le interesa: hasta +6 % «Quiere venir», hasta +25 % «Hay que convencerle», más «No le interesa» (no sale en «A quién ficharía» salvo que lo pidas).
- Recién llegados: si llegó a su club esta temporada o el verano pasado, su club pide un 60 % más y rebaja menos, salvo que tenga la moral por debajo de 45, juegue menos de 10 minutos (con 5 partidos), quiera salir o esté en la lista de transferibles. La IA no los traspasa.
- Contrato temporal: 14, 30, 60 o 90 días, solo a agentes libres y en temporada regular. Coste total = sueldo anual que pide · días / 240 · 1,15 (mínimo 10 mil). Al terminar queda libre y lo cobrado se paga de la caja.
- Retiradas anunciadas: en febrero (o al acabar la temporada si no se había hecho) con la regla de siempre: 38 años o más, todos; 34-37, 25 % + 15 % por año; 31 o más con nivel bajo, 30 %. Al final de la temporada se retiran justo esos.
- Renovar antes del último año: subir el sueldo, siempre que llegue a lo que pide; bajarlo, como mucho un 10 % por cada año que le amplías (hasta un 35 %).
- Promesas: un aviso solo si los últimos 5 partidos (sin contar palizas de 20 o más) y su media de la temporada en tu club están por debajo (4 y 3 minutos). Una promesa rota se olvida al pasar la temporada siguiente.
- Quintetos: +/- por 40 frente al equipo = +/- por 40 del quinteto − +/- por 40 del equipo. Lo que suma cada jugador para el titular automático = media por minutos de eso en sus quintetos (10 minutos o más, los cinco aún en el club) · minutos / (minutos + 120), y cuenta 0,5 · eso (hasta ±2,5) al elegir el titular.
- Tapones (motor): probabilidad base cerca del aro 0,076, pintura 0,064, media 0,024, triple 0,012 (antes 0,072 / 0,06 / 0,02 / 0,009). En una temporada de la ACB real: de 2,30 a 2,47 por equipo y partido.
- Basura: también con 25 de diferencia en los últimos 8 minutos y con 30 al final del tercer cuarto; si la diferencia baja, vuelven los habituales.
- Gestión de cargas: si la media de tus 8 mejores supera en 4 o más a la del rival, el plan de minutos cuenta el cansancio ×1,8 a quien llega con 20 % o más.
- Ayudante: en el descanso, como la IA, niega el balón (13 puntos o más) o hace 2 contra 1 (20 o más) a quien más os anota; queda en la hoja de jugadas.
- Jugar para exteriores (PG, SG, SF ×1,15; PF y C ×0,85) o interiores (PF y C ×1,3; el resto ×0,9).
- ¿Aporta? (Análisis): puntuación = 2 · (VAL por minuto / esperada − 1) + 25 · (acierto de la liga contra su par − acierto contra él) + (+/- con él − sin él, por 40) / 8. 0,6 o más: «Aporta mucho»; −0,3 o más: «Cumple»; menos: «Aporta poco».
- Buscar intercambio: jugadores con 6 puntos de media arriba o abajo que su club cambiaría uno por uno (lo que vale para ellos tu jugador llega a lo que piden por el suyo) con sueldos que caben en los dos presupuestos.
- Temporada terminada (verano): presupuesto de la temporada que viene = el previsto en el resumen; margen = ese presupuesto − los que siguen − los precontratos.

## Versión 0.17

- Cupos (código: `names.ts`, `realpack.ts`): los países de FIBA Europa fuera de la UE cuentan como comunitarios (Serbia, Montenegro, Macedonia del Norte, Bosnia, Turquía, Israel, Georgia, Ucrania, Reino Unido, Armenia, Azerbaiyán, Albania, Andorra, Moldavia, Mónaco, San Marino, Gibraltar). Rusia, Bielorrusia y Kosovo siguen como extracomunitarios. Segundo pasaporte: solo los documentados (Miller-McIntyre, Allman, Washington, Osetkowski) pasan a comunitarios; en partidas empezadas se corrige una vez.
- Defensa e interior (motor): envergadura útil = clamp((envergadura − altura − 5) · 0,45, −6, 8). Rebote ofensivo = 0,6 · reb. of. + 0,15 · salto + 0,15 · fuerza + 0,1 · anticipación + 0,65 · altura + 0,5 · envergadura; defensivo igual con IQ; defensa interior = 0,55 · def. int. + 0,2 · fuerza + 0,1 · salto + 0,15 · anticipación + 0,45 · altura + 0,4 · envergadura; protección del aro = 0,4 · tapón + 0,2 · intimidación + 0,15 · def. int. + 0,1 · anticipación + 0,15 · ayudas + 0,85 · altura + 0,8 · envergadura. Ventaja en la pintura = 0,32 · diferencia de altura + 0,15 · diferencia de envergadura + 0,14 · fuerza − 0,08 · (def. interior − 60). Tapones base: aro 0,081, pintura 0,068.
- Asistencias: quién da el pase = (pase / 50)^2,5 · (manejo / 50)^1,2 · lo de antes (deslizador de pase, acciones de manejador). Que una acción acabe en pase: × clamp((pase / 68)^3, 0,2; 1,5). Jugadores reales sin estadísticas: pase y visión con la mitad de la desviación al azar respecto a su puesto.
- Entrenamiento por estilo: el foco «tu estilo» usa los atributos de los 3 estilos que más pesan en tu táctica (con peso > 0,5); un estilo concreto, los suyos (correr: velocidad, agilidad, resistencia, finalización, manejo; triples: tiro de tres, sin balón, IQ, libres; presión: velocidad, agilidad, robo, def. exterior, resistencia, anticipación; pick and roll: manejo, pase, visión, finalización, tiro de dos; interior: poste, fuerza, finalización, rebotes; mover el balón: pase, IQ, sin balón, visión; defensa: exterior, interior, ayudas, anticipación, disciplina, tapón; uno contra uno: creación, manejo, penetración, tiro de dos). Esos suben como un foco normal y el resto, un 15 % de eso.
- Leyendas y exjugadores (`legends.ts`): vínculo real comprobado (leyenda) o 3 temporadas en el club en la partida (exjugador). Al volver pide un 12 % / 5 % menos y no le cuenta bajar de categoría; al llegar, moral +15 / +8 y afición +2 / +0,5.
- Jugadas: Spanish pick and roll (el balón acaba en el que continúa 50 %, en el que bloquea por detrás y se abre 35 %, en el manejador 15 %; +0,05 de acierto si no es el manejador, asistido). Tras un tiempo muerto de la IA o de tu ayudante: jugada diseñada (tirador si tiene uno de 72+ en triple, 40 %; poste si tiene uno de 70+, 35 %; si hay manejador y continuación de 60+, pick and roll o Spanish; si no, balón a la estrella).
- Patrocinadores (`sponsors.ts`, marcas inventadas): principal fijo 0,085 del presupuesto base; por resultados 0,045 + 0,11 · % de victorias; con nombre 0,11 (el club se llama con la marca). Secundarios: 0,012-0,02 fijo o 0,006 + 0,03 · % de victorias. Todo × reputación (0,85 + 0,35 · (reputación − 40) / 50, entre 0,85 y 1,2) y ±5 % al azar. Sin firmar: 0,06 + 0,10 · % de victorias.
- Europa con formato real (`europe.ts`, desde la primera temporada que empieces con la 0.17): EuroLeague 20 a doble vuelta (38 jornadas, martes y 10 jueves); 1º-6º a cuartos; play-in 7-8 y 9-10 y el perdedor del 7-8 contra el ganador del 9-10; cuartos al mejor de 5; Final Four. EuroCup 4 grupos de 8 (14 jornadas); octavos, cuartos, semis y final al mejor de 3. Champions 8 grupos de 4 (6 jornadas); primeros directos a grupos de octavos; segundos y terceros, play-in al mejor de 3; 4 grupos de octavos de 4 (6 jornadas); 2 primeros a cuartos al mejor de 3; Final Four. Taquilla: cada partido en casa de la liga regular de la EuroLeague ×0,5 (antes ×1,1 en grupos), porque son 19 en vez de 7.
- Ritmo: posesión media 16,66 s (antes 16,72).

## Versión 0.18

- Intercambios (`transfers.ts`, `tradeWorth`): lo que vale un jugador para un club que compite = 1 M€ · 2^((media efectiva − 65) / 4). Media efectiva = media + clamp((valoración por minuto esta temporada / la esperada para su media − 1) · 8, −4, 4), con 300 minutos o más. Edad: ≤ 23 años ×(1,25 + 0,03 · (potencial − media)); 24-29 ×1,1; 30-32 ×1; 33-34 ×0,85; 35+ ×0,7. Contrato de un año o menos ×0,9. Lo que ofreces: el mejor cuenta entero, el segundo la mitad, el resto un cuarto; el que no entraría en su rotación de 8, la mitad. Lo que piden: su valor ×1,15, ×1,3 si es de sus 3 mejores, ×1,6 si acaba de llegar. Antes se usaba el precio de mercado, que hundía a los veteranos.
- Media por puesto (`attributes.ts`): sale solo de los atributos; ponerle un puesto secundario ya no la cambia (antes, fuera de su puesto, −3). Ala-pívot: tiro de tres ×3, defensa exterior ×2, agilidad ×2, velocidad ×1, poste, rebotes y defensa interior ×2 (antes ×2/×3/×3) y fuerza ×1; de ala-pívot, cada cm por encima de 3 sobre la altura media del puesto resta 0,8 (antes sumaba 0,35). Los atributos de los jugadores reales se siguen ajustando con la fórmula antigua, así que juegan igual; solo cambia la media que se ve. En partidas empezadas se recalcula una vez y, si a alguien le sube, su potencial sube lo mismo.
- Puesto secundario en las rotaciones (motor y planificador): jugar en el secundario cuesta 6 de valor (≈ 3,5 puntos de media) frente a uno de ese puesto: sale ahí si es claramente mejor o si los de ese puesto están cansados o con faltas.
- Análisis («Aporta mucho / Cumple / Aporta poco»): puntuación = 0,5 · ataque + 0,3 · defensa + 0,2 · +/-, cada parte en desviaciones típicas de la liga (ataque: (valoración por minuto / esperada − 1) / 0,33; defensa: (acierto de la liga − acierto de su par) / 0,065 · tiros / (tiros + 150); +/-: (+/- en pista − fuera) / 8 · minutos / (minutos + 600)). «Aporta mucho» desde 0,45 y «Aporta poco» desde −0,45 (en una liga simulada, más o menos un 28 %, un 55 % y un 17 %).
- Patrocinadores: marcas reales con ofertas simuladas (ninguna patrocina de verdad a tu club). Mismos importes que en la 0.17.
- Alocén: potencial 66 (lo pidió el usuario).

## Versión 0.19

- Media por altura (`attributes.ts`): salvo de pívot, cada cm por encima de la altura media del puesto suma 0,35 hasta 4 cm (+1,4); de 4 a 7 cm, igual; desde 7 cm resta 0,5 por cm. De ala-pívot, como en la 0.18 (suma hasta 3 cm y luego resta 0,8 por cm). Antes la altura sumaba sin límite (Kawhi Leonard salía con 83 de base y Tavares con 75 de alero).
- Informe del ayudante (previa): lo que aplicas vale para el próximo partido; después vuelve lo que tenías (si no lo has cambiado tú a mano).
- Cupo al vender: el mínimo de 4 nacionales solo se exige a tu club. Un club de la IA que vende o cede a un nacional y se queda por debajo ficha al mejor nacional libre que pueda pagar; si el jugador le deja con el mínimo, pide un 25 % más.
- Entrenamiento (`training.ts`): el foco del equipo y los planes individuales dan un 40 % en verano y un 60 % repartido cada lunes de la temporada (1/32 cada semana). Intensidad por jugador: automática (menos de 12 minutos por partido en los últimos 10 días → duro; más de 28 o cansancio > 0,45 → suave; si no, la del equipo) o fija. Duro: ×1,4 de mejora, +0,04 de cansancio a la semana, ×1,3 de riesgo de lesión; suave: ×0,7, recupera un 15 % más y ×0,8 de riesgo. Planes individuales nuevos: un estilo de juego.
- Longevidad (`longevity.ts`): años que tarda de más en notar la edad. Quien tiene 34 años o más y 64 o más de media: edad − 31 (hasta 8). El resto: 12 %, 3 años; 4 %, 5 años. Declive con edad − longevidad (sin bajar de 29). Retirada: con la edad efectiva y la mitad si tiene 66 o más de media; a los 46, todos.
- Parones de selecciones: una semana sin liga ni Europa tras la jornada 8 y otra tras la Copa (desde la temporada siguiente en partidas empezadas). Convocados: los 12 de más media de cada país (+0,1 de cansancio, 1,5 % de lesión de 1 a 4 partidos).
- Pasaportes (`passports.ts`): una selección solo puede tener un nacionalizado (regla FIBA). Candidatos: extracomunitarios de 22 a 32 años con la media mínima del país (España 72 y 2 temporadas en clubes españoles; Turquía, Croacia y Eslovenia 68; el resto 64). Pedirlo: 120 mil €; se resuelve en la siguiente ventana (o en verano) con probabilidad 25 % + 6 % por punto por encima del mínimo (10-85 %). En cada ventana, cada selección con el hueco libre ofrece el pasaporte (30 %) al mejor candidato. Con pasaporte europeo cuenta como comunitario (también el español: no es jugador de formación).


## Versión 0.20

- **Progresión** (`attributes.ts`, `developAttrs`): mejora = margen hasta el potencial × ritmo(edad) × forma del año × minutos × profesionalidad. Ritmo: 0,30 hasta los 18; 0,34 a los 19-20; 0,26 a los 21-22; 0,30 a los 23-25; 0,25 a los 26; 0,20 a los 27; 0 después (pico medio hacia los 26-27 y mejoras más rápidas a los 19-20 y 23-25, como en los estudios de curvas de edad de la NBA). Forma del año = 1 + 0,45·N(0,1), entre 0 y 2,2, con un 4 % de saltos (+1) hasta los 24. Minutos (hasta 25 años) = 0,7 + 0,6·min(1, min/partido ÷ 26). Grupos de atributos con su pico y su caída (desde la edad indicada, por año de más, con tope): atléticos (velocidad, agilidad, salto) pico 24, caen desde 28 (0,7/año, tope 4,5); fuerza y resistencia 27 / 31 (0,5, tope 3); habilidades (penetración, finalización, manejo, creación, poste, rebote ofensivo) 27 / 30 (0,4, tope 3); defensa 27 / 30 (0,5, tope 3,5); tiro 29 / 33 (0,3, tope 2); lectura de juego y mentales 31 / 34 (0,3, tope 2). Los de 72 o más de media caen un 15 % más despacio. Potencial: de 20 a 25 años, un 7 % se destapa (+2 a +6) y un 6,5 % se estanca (−2 a −5).
- **Explosiones tardías** (`bloom.ts`): de 25 a 30 años, probabilidad = 2 % + 5 % × z (rendimiento: valoración por 40 minutos frente a la esperada por su media, en desviaciones típicas, entre 0 y 2,5) + 3 % con 24 o más minutos por partido (1 % con 16 o más) + 2 % profesional + 1 % ambicioso; la mitad desde los 29. Si explota: potencial = media + 3 a 8 y ese verano mejora el 60 % del margen.
- **Canteras** (`academy.ts`): nivel 1-5 (estimación del juego según el presupuesto; mejora 400 mil € × nivel). Juveniles de 15 a 17 años, 1 + mitad del nivel cada verano en tu club; media ≈ 33 + 1,5·nivel + 3 por año sobre 15; potencial 50 + 2,5·nivel (+2 ACB) + 12·N; joyas 2 % + 1 % por nivel (+12). Extranjeros: 30 % en nivel 4-5, 12 % en 3, 4 % si no. Formación local: comunitario con 3 temporadas en España antes de los 21 → cuenta como nacional. Se van a los 20 si no suben. Becas NCAA a los 18. Desarrollo × (1 + 0,08·(nivel − 3)); los de 18-19 cuentan como 20 minutos.
- **Personalidad** (`personality.ts`): 0 a 2 rasgos simulados por jugador (probabilidades 6-12 %): líder (+3 de química, tope +6), profesional (×1,15 de mejora, moral −40 % en lo malo), poco trabajador (×0,85), conflictivo (−4 de química, moral +50 % en lo malo), ambicioso (resultados ×1,5 en la moral), leal (−12 % al renovar), mercenario (+12 %), frío en los finales (+24 de «clutch», ≈ +3 % de acierto en finales apretados) y se encoge (−24). Se descubren al ojear (uno), un 5 % por partido contigo y todos tras 20 partidos en una temporada.
- **Selecciones** (`nationals.ts`): 12 mejores por país (un nacionalizado como mucho), países con 8 o más jugadores con club. Parones: 2 partidos contra el rival de fuerza parecida. Verano: Mundial (año con resto 3 al dividir entre 4), Juegos (resto 0, 12 equipos), EuroBasket (resto 1, solo Europa); grupos de 4, cuartos, semifinales, final y bronce. Al empezar la temporada, +0,15 de cansancio y 3 % de lesión leve a los que jugaron; moral +8/+6/+4 para oro, plata y bronce.
- **IA**: plan de partido según el rival (`aiGamePlan`): cierra la pintura o sale a tiradores si la diferencia entre su juego interior y su tiro de tres pasa de 6; niega el balón a una estrella clara (70+ y 6 más que el segundo); baja el ritmo si el rival es 5 o más mejor.
- **Regla FIBA**: tras una canasta en juego no hay cambios salvo en los 2 últimos minutos del 4º cuarto o de la prórroga, y solo para el que la recibe.
- **Economía**: presupuesto nuevo = tamaño natural × (1 + 0,65·(r − 1)), con r = (presupuesto × factor) ÷ tamaño natural entre 0,6 y 1,8 (tamaño natural = el de su primera temporada o el que tenga al cambiar de categoría). Los clubes de la IA guardan como mucho medio presupuesto de caja. Agentes libres de 21 años o más por encima de 150 se van a ligas no simuladas; los juveniles de la IA que no suben y no llegan a 58 de potencial, también. Antes de generar jóvenes, la IA ficha agentes libres hasta 12.
- **Prueba de 10 temporadas** (simulación interna, fuera de la batería de tests): con la 0.19 el presupuesto medio de la ACB pasaba de 13,8 a 47 M€ y la caja media de 7 a 154 M€; con la 0.20 se queda en unos 17 M€ y 8 M€, la bolsa de libres en unos 155 y la media de la ACB entre 66 y 67,5.
- **Longevidad** como valor (Físicos): 50 + 6 por año de más que tarda en notar la edad. No cuenta para la media.


## Versión 0.21

- **Tamaño natural del presupuesto** (`market.ts`, `growAnchor`): cada temporada cambia un 8 % × (% de victorias − 0,5) + Europa (NBA Europe +6 %, EuroLeague +3 %, EuroCup +1,5 %, Champions +1 %) + 3 % por título + la mitad del objetivo de la directiva, entre −8 % y +10 %. En la prueba de 6 temporadas, el presupuesto medio de la ACB pasa de 13,8 a unos 20 M€ y el sueldo medio de 0,86 a 1,3 M€.
- **Competiciones europeas** (`europe.ts`): el campeón de la EuroCup juega la EuroLeague la temporada siguiente (si sobran equipos, bajan a la EuroCup los de menos nivel sin plaza protegida; si faltan, suben los mejores de la EuroCup). Al acabar la temporada eliges entre las que te corresponden: EuroLeague (licencia, campeón de la EuroCup o 1º-2º de la ACB), EuroCup (hasta el 10º o campeón de la Champions), Champions (hasta el 14º) o ninguna.
- **NBA Europe** (`nbaeurope.ts`, competición 14), simulada: empieza en 2030-31. Publicado (NBA, Eurohoops, The Athletic, 2025-2026): 16 equipos, 12 permanentes en Madrid, Barcelona, Milán, Roma, Londres, Mánchester, París, Lyon, Berlín, Múnich, Atenas y Estambul, y 4 por méritos. Candidatos de cada ciudad: los clubes citados por la prensa. Cada uno decide en el verano de 2029: 25 % + 55 % × min(1, 12 M€ ÷ su presupuesto) − 15 % si tiene licencia de EuroLeague + 3 % por cada sí anterior (entre 5 % y 90 %); si nadie acepta, franquicia nueva inventada. Méritos: campeón de la Champions, campeón de la ACB, invitación al mejor de la EuroLeague y campeones de otras ligas. Liga de 30 jornadas, cuartos al mejor de 5 y Final Four. Televisión: 12 M€ (permanente) o 6 M€ (méritos); premios 6 y 2 M€. Atractivo para fichar +0,10.
- **Extracomunitarios**: en Liga y Copa se convocan 2; en Europa, sin límite. La IA de EuroLeague o NBA Europe puede tener hasta 5 en plantilla (el resto, 3; tu club, sin tope). En Primera FEB se mantiene en 2: no he encontrado una fuente fiable con otro número.
- **Tirón mediático** (`marketing.ts`): 20 + 2,2 × (media − 60) + 8 español en club español + 10 promesa + 0,8 × puntos por partido + 5 líder o ambicioso + carisma (±10); dinero al año = 1.000 € × (tirón − 60)² de los que pasan de 60, con el patrocinio.
- **Previa**: qué hará el rival contra ti (su plan de partido).
- **Canteranos reales** (`data/youth2026.ts`): Mohamed Dabone (Barça), Pablo Mera y Gunars Grinvalds (Real Madrid), con su fuente; media, atributos y potencial estimados.


## Versión 0.22

- **Liga U** (`data/ligau2026.ts`, `realpack.ts` `addLigaU`): los 100 primeros por valoración de la Liga U 2026-27 según basketstatsdb.com (consultado el 11-12-2026); los 12 que ya estaban en el juego (Dabone, Pau Torrens, Lucas Marí, Matija Lukic, Pablo Mera…) no se duplican. Entran como juveniles de su club (filial de la Liga U → su club ACB). Media objetivo = 44 + 0,55 × valoración (se ajustan todos los atributos hasta acercarse); atributos según sus números (triples, asistencias, rebotes, robos, tapones, pérdidas); potencial = media + máx(6; 2,5 × (21 − edad)) + 0,25 × valoración, como mucho 90. Sin otra fuente: edad 18, puesto por sus números (tapones o rebotes → pívot, etc.), altura del puesto y nacionalidad estimada (dos apellidos al estilo español → España; si no, comunitario genérico), todo marcado como estimado. Edad y altura con fuente para Omer Kutluay, Pau Torrens, Daniel González Castro y Bingen Errasti (scoutbasketball.com) y Rhys Selby Robinson (realmadrid.com; pasaporte español según el usuario).
- Solo partidas con plantillas reales que no hayan pasado de 2027-28.

## Versión 0.23

- **Leyendas del club** (`organization.ts` `legendRanking`): solo lo jugado con el club en la partida (estadísticas simuladas) y con 10 partidos o más. Puntos de leyenda = 6 × temporadas + 0,15 × partidos + 0,02 × valoración total + 0,005 × puntos + 0,05 × (robos + tapones) + 0,01 × rebotes defensivos + títulos ganados con el club en temporadas en que jugó 10 partidos o más (liga, EuroLeague, EuroCup, Champions o NBA Europe 15; Copa 8; otros 10). Top 20. Arriba, «Récords del club» con máximos anotadores, máxima valoración, más partidos, rebotes y asistencias.
- **Contratos temporales** (`market.ts` `econOf`): valor de traspaso = valor normal × 0,6 × mín(1; días que le quedan ÷ 240). Con menos de 60 días no se puede traspasar (ni lo ofreces en un intercambio ni la IA puja por él).
- **Agentes** (`agents.ts`): desde la jornada 40 y hasta el final de la temporada, cada día un 20 % de que llame un agente si han pasado 12 días desde la anterior y van menos de 5 esa temporada. Candidatos: los 120 mejores a los que les acaba el contrato (sin precontrato ni retirada anunciada, fuera de la NCAA). Interés = +1 si entraría entre tus siete mejores (−1 si no; si está 5 o más por debajo de tu séptimo, ni llama) − 4 × (factor de bajar de nivel − 1) + 0,35 por cada estilo de tu club en el que destaca − 0,3 por cada uno en el que flojea + 0,5 si tiene 23 años o menos y 6 o más de margen de potencial + 0,6 si tu equipo gana el 65 % de sus partidos de liga (−0,4 por debajo del 40 %) − 0,5 si sería el mejor con 6 o más de diferencia en un equipo que pierde más que gana. Llama el que pasa de 1,2 y más te aporta (con algo de azar), nunca dos veces por el mismo. Se desactiva desde la bandeja de entrada.
- **Tapones en las ligas rápidas** (`leagues.ts` `distribute`, NBA y ligas europeas): el reparto de tapones del equipo usa la protección del aro del motor ((0,4 tapón + 0,2 intimidación + 0,15 defensa interior + 0,1 anticipación + 0,15 ayudas + 0,85 × 0,6 × (altura − 200)) ÷ 50)⁴ por minutos, en vez de solo el atributo de tapón. Antes, un pívot de 2,24 con 84 de tapón (Zach Edey) se quedaba en 0,2 por partido al lado de compañeros con 95-99; ahora sale a unos 1,5 por 36 minutos.
- **Defensa en Análisis** (`queries.ts` `defenseScout`): nota de los ojeadores = mezcla de defensa exterior, defensa interior, protección del aro y robo (las cuentas del motor) con pesos por puesto (base 0,55/0,05/0,05/0,35; escolta 0,5/0,1/0,05/0,35; alero 0,4/0,25/0,1/0,25; ala-pívot 0,2/0,4/0,25/0,15; pívot 0,1/0,4/0,4/0,1), y su percentil entre los de su puesto de la ACB. Robos, tapones, rebotes defensivos, acierto del rival y tiros de su par por 36 minutos se comparan con la media de su puesto (ACB y Primera FEB). En el veredicto, «mete su par» necesita 25 tiros defendidos y «con él / sin él», 150 minutos y 20 minutos del equipo sin él (si no, sale «—» con el motivo).
- **Canteras de la IA** (`world.ts` `youthOffseason`): como mucho 1 juvenil sube al primer equipo por verano (2 con cantera de élite) y solo si hay menos de 2 jugadores de 21 años o menos en la plantilla (3 con cantera de élite; en clubes de reputación 75 o más, 2 siempre). Tu club no tiene límite.
- **NBA Europe** desde la temporada 2027-28 (antes 2030-31). En partidas ya empezadas arranca el verano siguiente al instalar.
- **Isaac Nogués** (criterio del usuario, 12-12-2026): especialista defensivo (defensa exterior +30 sobre su media, ayudas +20, anticipación y defensa del bloqueo +16, robo +14) y casi nulo en ataque (tiro de tres −14, tiro de dos, penetración y creación −12, finalización y movimiento sin balón −10). Su media baja a unos 57 porque el ataque pesa más en la media de un escolta.

## Versión 0.24

- **Lesiones durante el partido** (`engine.ts`, `season.ts` `withInjuryRisk`): cada jugador lleva un riesgo por 30 minutos de juego = 1,5 % × intensidad del entrenamiento × preparador físico × (1,25 − resistencia/200) × (1 + 1,2 × cansancio), el mismo de antes. En cada tramo de juego de t segundos se lesiona con probabilidad riesgo × t / 1800 (azar propio, para no cambiar el resto del partido). El lesionado se retira en la siguiente parada y no vuelve; después del partido se decide qué lesión es y cuánto dura (como antes). En directo, parada «Lesiones de los tuyos» (activada por defecto).
- **Fecha de las noticias**: el día avanza antes de jugar la jornada, así lo que pasa ese día queda con su fecha.
- **Plantilla** (`queries.ts` `squad`): por defecto suma todas las competiciones (liga, playoffs, Copa y Europa); los porcentajes de uso, asistencias y rebote se ponderan por minutos. Filtro por competición.
- **Caja común** (`market.ts` `wageLimit`, `settleWages`): con la opción activada (por defecto), tu límite de sueldos es presupuesto + caja; si los sueldos superan el presupuesto, la diferencia pasa sola de la caja (redondeada a 5.000 €), al fichar, al renovar, al empezar cada jornada y al empezar la temporada. La temporada que viene: presupuesto previsto + caja prevista al cerrar.
- **Agentes**: solo llaman por jugadores que aceptarían negociar (mismo criterio que la ficha: `preInfo`), cuyo sueldo pedido cabe en lo que tienes para la temporada que viene y con media como mucho 4 por encima de tu mejor jugador.
- **Recomendados**: una cesión solo se recomienda si su club la aceptaría (`club.ts` `loanBlocker`: no entre sus 8 mejores, plantilla de más de 11, ni NBA ni NCAA).
- **Prima por objetivos y opción de salida** (`transfers.ts`): el jugador valora la prima al 60 % (oferta = sueldo + 0,6 × prima; como mucho la mitad del sueldo). Se paga de la caja al cerrar la temporada si el objetivo de la directiva sale cumplido o superado. Con opción de salida pide un 6 % menos; al cerrar cada temporada se va libre si su sueldo de mercado (con un año más) supera en un 15 % el que cobra.
- **Pabellón** (`organization.ts`, `finance.ts`): demanda = ocupación de antes sin tope en 1 (hasta 1,6) + afición + efecto del precio. Entra mín(demanda; 0,6 + 0,15 × nivel). Taquilla ∝ entra × precio × (1 + 0,05 × (nivel − 3)) × (1 + 0,06 × palcos). Automático: el precio que más recauda. Obras: ampliar cuesta 8 % del presupuesto base × nivel (mín. 600.000 €); palcos, 4 % × (nivel + 1) (mín. 300.000 €). Gestión automática (IA y tu club si la activas, por defecto sí): al cerrar la temporada amplía si se paga en 6 temporadas o menos y hay en caja 1,5 veces el coste; si no, palcos si se pagan en 5.
- **Caras «Retrato»** (`ui/portrait.ts`): dibujo propio en SVG; el tono de piel sale de la procedencia, la edad pone canas, entradas y barba. Estilo «Sin cara»: la camiseta del club.

## Versión 0.25

- **Descanso por cansancio** (`engine.ts` `autoSubs`, `value`): fuera de un final ajustado (últimos 4 minutos con 12 o menos), un jugador en pista por debajo del 55 % de energía pierde 12 puntos de prioridad por cada 5 % por debajo y se le puede cambiar aunque no haya cumplido su turno mínimo. En un final ajustado aguanta hasta el 40 % (las estrellas, además, +9 de prioridad como antes). El aviso de «fundido» en directo, con cambios automáticos, solo sale por debajo del 42 %.
- **Defensa de la IA durante el partido** (`engine.ts` `aiReact`, al empezar los cuartos 2, 3 y 4 y en sus tiempos muertos): con 8+ triples y ≥ 40 % junto a 12+ tiros de dos y ≥ 58 %: presión alta y cambios en todos los bloqueos. Si solo es el triple (≥ 42 %): sale a los tiradores (y deja la zona). Si solo es dentro (≥ 60 % de dos y < 36 % de tres): cierra la pintura (zona 2-3 la mitad de las veces si tiene un protector del aro de 65+). Perdiendo de 10+ en el último cuarto: presión fuerte; ganando de 15+: baja la presión. Cada instantánea del directo guarda la defensa vigente de cada equipo.
- **Flotar** (marcaje especial): al rival marcado le llega el balón un 20 % más y sus tiros de media y de tres son más fáciles (+0,06 en logit); los demás tiran peor dentro (−0,06 en el aro y la pintura).
- **Pasadores** (`actions.ts`, `engine.ts`): un C o un PF que pasa muy bien suma (encaje en el codo − 75) ÷ 1,5 a su prioridad para jugar desde el codo; el pase desde el codo pasa de 0,30 a 0,42 (poste, de 0,10 a 0,12); en el reparto de asistencias, × e^(0,05 × (pase − 75)) a los de más de 75. «Jugar para X»: si X pasa bien (75+), sus pases bajan solo un 15 % (antes, a la mitad). Jokić pasa de unas 3,7 a 7,4 asistencias por 36 minutos en las pruebas.
- **Arquetipos**: «Pívot pasador» solo para C o PF de 2,05 m o más, con pase 60+ y umbral 60 (antes 52 y cualquier PF). Nuevo «Alero generador» (SF, o PF de menos de 2,05 m, con pase 62+): media de pase, visión, manejo e IQ ≥ 62.
- **Pasaportes** (`passports.ts`): 300.000 € y probabilidad 15 % + 5 % por punto sobre el mínimo (5 %-70 %). El hueco de nacionalizado de una selección solo cuenta como ocupado si el jugador le sirve (en activo, 34 años o menos, media ≥ mínimo − 6, fuera de la NBA). Como mucho 2 nacionalizados por club. Raíces de Cotonú: un 12 % de los estadounidenses y canadienses (fijo por jugador; Nigeria 40 %, Jamaica 15 %, Bahamas, R. Dominicana y Haití 10 %, Cabo Verde, Senegal y Camerún 5 %) puede pedir ese pasaporte desde los 20 años: 80.000 € y 60 %, sin ocupar hueco ni contar para el límite.
- **NBA Europe**: si en una ciudad hay clubes candidatos y todos dudan, el más interesado acaba aceptando. Los clubes nuevos solo existen si no hay candidato (o el único es el tuyo): London Lions, Manchester Giants, Virtus Roma; si hiciera falta en otra ciudad, un nombre inventado. En partidas empezadas se renombran y, si se creó un club de más en una ciudad con candidato, la plaza pasa a ese club al empezar la temporada siguiente (el club de más desaparece y sus jugadores quedan libres).
- **Cesiones**: también a clubes de Francia, Italia, Alemania, Turquía y Grecia (sin cupo español). Hasta 14 opciones, primero los que más minutos le darían.
- **Caja común**: lo que pasa sola al presupuesto se apunta; al separar, vuelve a la caja y al juntar se vuelve a cubrir. Juntar y separar no cambia el dinero total.
- **Agentes libres**: cada 6 días, si quedan menos de 30 sin equipo, aparecen jugadores nuevos (media de 44 a 62, a veces algo más) hasta llegar a 30. En verano los buenos se los llevan pronto los clubes (en las pruebas, de los 9 de 70+ que había al empezar la temporada solo quedaba 1 al mes).
- **Directo**: los tiempos muertos ya no paran por defecto; el tamaño del parcial que para (6-0 a 14-0, por defecto 8-0), las paradas elegidas, la velocidad y la parada de los finales se guardan en el dispositivo.

## Versión 0.26

- **Récords del club**: en un partido (puntos, rebotes, asistencias, valoración, triples, robos, tapones) con todo lo jugado en la partida con el club. Si alguien de tu equipo supera el récord de un partido (y el club ya lleva 30 partidos en la partida), sale en la prensa. Mínimos para avisar: 25 puntos, 30 de valoración o 5 en el resto.
- **Dobles-dobles y triples-dobles**: partidos con dos (o tres) de puntos, rebotes, asistencias, robos y tapones en 10 o más.
- **Insignia de récord (🏅)**: quien es el primero de una lista de récords del club (en un partido o en totales) la lleva. Cada récord suma 1 punto de leyenda. Se calcula cada vez: si se lo quitan, lo pierde.
- **Ranking de leyendas**: top 20, 30 o 50.
- **Net rating en pista**: con cada jugador en pista se suman los puntos a favor y en contra y las posesiones (las del equipo × la parte del partido que estuvo en pista). ORtg = 100 × puntos a favor ÷ posesiones; DRtg = 100 × puntos en contra ÷ posesiones; net = la diferencia. Hacen falta 20 posesiones. Solo partidos con el motor completo (no las ligas de simulación rápida).
- **Flotar automático**: sin otro marcaje especial, la defensa flota al peor tirador exterior rival que esté en pista (base, escolta o alero con tiro de tres por debajo de 50, o 0 de 4 o peor en el partido con menos de 58). A los pívots y ala-pívots no, porque ya está en la base del motor. La IA lo hace siempre y tu ayudante si no lo quitas en Táctica.
- **Raíces (Cotonú)**: 12 de cada 100 estadounidenses o canadienses y sale el 60 % de las veces (en la 0.26 se probó con 4 y 35 %; la 0.26.1 vuelve a esto).
- **Leyendas (0.26.1)**: entra quien suma 10 partidos o más con el club en total (antes, por un fallo, se miraba solo una de sus filas de estadísticas y se quedaban fuera jugadores con muchas temporadas).
- **Cesiones**: orden = minutos que jugaría + (media de los 8 mejores del equipo − 65). Hasta 20 opciones.
- **La IA cede**: con el mercado abierto, cada 6 días, un joven (23 o menos, media 55 o más) que no está entre los 8 mejores de una plantilla de 13 o más se va cedido con un 30 % de probabilidad a un club donde jugaría 15 minutos o más (máximo 3 cada vez).
- **G League**: 30 equipos (nombres públicos, plantillas inventadas), uno afiliado a cada franquicia NBA. Jugadores de 20 a 27 años, nivel 58 + fuerza ± azar. Sueldo 50.000 + 6.000 por punto de media sobre 50. Cláusula de salida 80.000 + 18.000 por punto sobre 52 + 9.000 por punto de margen de crecimiento. Temporada de 24 jornadas (simulación rápida), playoffs de 8 (partido único, partido único y final al mejor de 3). Cada 6 días, la franquicia NBA con menos de 12 sanos (o de 13 en total) sube al mejor de su afiliado (cobra el mínimo NBA, 600.000 €); con más de 15, baja al más joven (25 o menos) de los que no entran en sus 12 primeros. En verano cada equipo vuelve a 12 con universitarios sin draft o agentes libres jóvenes (23 o menos, potencial 62 o más) o con jugadores nuevos.
- **Mercado real (diciembre de 2026)**: Dain Dainja (Barça), Max Shulga (cedido del Real Madrid al Tenerife), Nemanja Nedovic (Unicaja, indicado por el usuario), Jordan Sakho (Río Breogán), Maksim Salash (Obradoiro) y Jonathan Kasibabu (deja el Breogán). No se toca a tu club. Medias estimadas; fuentes en la ficha.

## Versión 0.27

- **Intercambios** (`transfers.ts`): el dinero se mide igual que una compra directa. Precio directo = lo que pide el club ahora (con tope en la cláusula). Lo que das en jugadores cuenta como parte = min(1, valor de lo que das ÷ valor de lo que pides); te piden el precio directo y lo que ofreces vale precio directo × parte + el dinero que pongas. Un intercambio nunca cuesta más que comprar al jugador.
- **Agentes**: si hay jugadores interesados pero ninguno cabe en tu margen salarial de la temporada que viene, te llega una noticia (una vez por temporada) explicándolo.
- **Entrenamiento**: lo que mejora cada jugador de tu club se apunta por semana y se ve en Entrenamiento individual (atributos y media).
- **Medias por rendimiento** (`training.ts`, cada 4 semanas): con 150 minutos o más jugados en la temporada, ratio = valoración por minuto ÷ la esperada para su media. Objetivo del año = round(6 × (ratio − 1)) ± 0,4 según la edad (jóvenes hacia arriba, veteranos hacia abajo), entre −3 y +3. Cada revisión mueve la media 1 punto hacia el objetivo (lo acumulado se guarda por temporada); si supera su potencial, el potencial sube. Noticia 📈/📉 para los tuyos.
- **Cuerpo técnico**: si bajas un nivel que has subido esta temporada, te devuelven lo que pagaste por subirlo.
- **Caja**: cada movimiento de dinero de tu club se apunta con su motivo (taquilla, sueldos, traspasos, cantera, obras, premios…) y en Finanzas ves los últimos y el total por motivo.
- **Pabellón**: obras = base × 0,05 × nivel (antes 0,08) y cada nivel de pabellón por encima de 3 da +5 % de demanda. En modo manual, el director deportivo te propone las obras que se pagan en 8 temporadas o menos.
- **Tapones y robos** (`engine.ts`): tasa de tapón en el aro 0,083 y en la pintura 0,069; quien tapona se elige con peso (protección del aro ÷ 50)^6 × e^(0,05 × tapón), y quien roba con exponente 4: los especialistas acumulan muchos más.
- **Premios**: MVP del partido = mejor valoración + 0,1 × puntos del equipo ganador. Jugador del mes (ACB, Euroliga, Eurocup y NBA Europe) con 3 partidos o más: valoración media + 2 por victoria. Primer y segundo quinteto en ACB, Euroliga, Eurocup, Champions y NBA Europe. Todo queda en el historial del club y en la ficha.
- **Leyendas**: la línea muestra temporadas · partidos · títulos · premios individuales (sin la puntuación). Cada premio individual con el club suma 2.
- **Récords del equipo**: mayor victoria, peor derrota, más y menos puntos, más puntos recibidos, más asistencias, rebotes y triples en un partido. No dan puntos de leyenda. El público de cada partido no se guarda, así que no hay récords de asistencia.
- **Rotaciones**: «Minutos de los suplentes» en Táctica: normal; «fácil» reparte más (coste ×1,5) contra rivales 3 puntos de media peores; «siempre» reparte más en todos. En playoffs y eliminatorias se aprieta la rotación (×0,75). Emparejamientos: un buen defensor suma hasta +3 de valor si el máximo anotador rival (10+ puntos) está en pista. Racha: tope de +7 al jugador caliente.
- **Minutos por puesto**: se guardan los segundos de cada jugador en cada puesto (en partidos con el motor completo) y en Rotación se ve la tabla.
- **Copas** (`cups.ts`): Supercopa Endesa (20 de septiembre, 4 equipos: campeón de la ACB, campeón de Copa, anfitrión y el mejor de la clasificación anterior), copas de Francia, Italia, Alemania, Turquía y Grecia (febrero, 8 equipos; Alemania 4) y Copa de la NBA (13 de diciembre, 8). Simulación rápida a partido único. La sede cambia: se elige por afición y prestigio, sin repetir en 4 temporadas; el anfitrión cobra 250.000 €. La Copa del Rey también tiene sede rotatoria.
- **Mercado real (mediados de diciembre de 2026)**: Elias Valtonen (Andorra, indicado por el usuario), Mike Tobey (Unicaja) y Sekou Doumbouya (deja el Burgos). Solo en partidas que siguen en 2026-27; no se toca a tu club.
- **Joksimovic**: media del paquete 68 (antes 55) y potencial 90 como mínimo; en partidas empezadas sube a 68 si estaba por debajo.
- **NCAA**: 24 universidades (se añaden Illinois, BYU, Arkansas, Alabama, USC, Utah, Davidson y Florida); juega 30 jornadas. Promesas del draft de 2027 (big board de hoopsimulator, 26-11-2026) en su universidad: media = 67 − 0,25 × (puesto − 1) + 0,5 por año por encima de 19; potencial = 92 − 0,4 × (puesto − 1). Españoles: Folgueiras (Louisville), Almansa (Gonzaga), Platteeuw (Davidson) y Langarita (Utah) con medias estimadas. Si el jugador ya existe, no se toca.

## Versión 0.28

- **Ranking de clubes** (`ranking.ts`, Competición › General): Europa, EE. UU. (NBA) y mundial. Puntos = plantilla + resultados de las últimas 4 temporadas (pesan 1; 0,75; 0,5 y 0,25; la temporada en curso cuenta entera a partir de 10 partidos de liga):
  - Plantilla: 0,2 × (media de los 8 mejores − 55)².
  - Liga regular: 50 × % de victorias × nivel de la liga. Playoffs: 2 × nivel por victoria.
  - Europa: 2,5 por victoria en EuroLeague o NBA Europe, 1,5 en EuroCup, 1,1 en la Champions.
  - Títulos (campeón / finalista): liga 25 / 10 × nivel; EuroLeague y NBA Europe 40 / 15; EuroCup 20 / 8; Champions 14 / 6; Copa del Rey y copas de otras ligas 10 / 4 × nivel; Supercopa 5 / 2; Copa de la NBA 8 / 3.
  - Nivel de una liga = (media de los 8 mejores de sus clubes − 55) ÷ 15, entre 0,2 y 2 (en las pruebas: NBA 1,58; ACB 1; Turquía 0,75; Italia 0,67; Francia y Grecia 0,66; Alemania 0,59; Primera FEB 0,33). Sin NCAA ni G League.
- **Resumen de las ligas**: los 4 primeros de cada liga principal (y tu club si está más abajo); en la EuroCup y la Champions, el líder de cada grupo.
- **Peticiones de traspaso de la IA**: un jugador de un club de la IA (ligas con el motor completo) con la moral por debajo de 40 durante 6 partidos pide el traspaso y su club lo pone en la lista de transferibles. Si vuelve a estar bien (moral 55 o más y se le pasa el enfado), retira la petición. En las pruebas, unos 6 en el primer mes.
- **Transferibles**: su club pide un 20 % menos y deja de ser intocable (sin el ×1,3 de los tres mejores). Quien ha pedido salir sufre la mitad al bajar de nivel (si pedía un 20 % más por bajar, ahora un 10 %). En Jugadores hay una pestaña «📋 Transferibles» y en Mercado › A quién ficharía, el filtro «Solo los que piden el traspaso o son transferibles».
- **Agentes que te ofrecen jugadores ya**: con el mercado abierto, cada 15 días o más (25 % de probabilidad), el agente de un jugador que te mejora (puntuación del buscador 2 o más), quiere venir y te cabe en el presupuesto te lo ofrece si es transferible o encaja mucho con tu estilo (68 o más). Primero los transferibles. Como mucho 3 por temporada; se apagan con los demás agentes.

## Versión 0.29

- **Entrenamiento que se nota** (`world.ts`, `club.ts`): con foco, +6 al año en los atributos del foco hasta los 24 años, +3,5 de 25 a 29 y +1,2 desde los 30 (antes 1,5 / 0,8 / 0,3). Equilibrado: +1,6 / +0,93 / +0,32 en todos los atributos ofensivos, defensivos y físicos. Todo × intensidad × instalaciones × cuerpo técnico. El 60 % se reparte por semanas durante la temporada y el 40 % en verano. Plan individual: el doble de puntos (14 / 12 / 8 / 5 / 2 según la edad). El potencial sigue siendo el techo. En las pruebas, un joven con margen sube unos 2 puntos de media solo con la parte de la temporada; con el verano, unos 3.
- **Parte del cuerpo técnico**: cada 8 semanas, una noticia con los que más han mejorado entrenando.
- **Agentes**: si el jugador interesado no te cabe en el dinero de la temporada que viene, el agente llama igualmente y te dice cuánto margen tendrías que liberar. Así sabes que hay mercado antes de hacer hueco.
- **Mercado real**: Killian Hayes llega libre al Barça hasta el 30-6-2027 (FC Barcelona). Media estimada 70. Solo en partidas de 2026-27.

## Versión 0.30

- **Afición** (`organization.ts`, `fans.ts`): el ánimo (0-100) ya existía: sube con las victorias (+0,8), baja con las derrotas (−0,6) y con las entradas caras. Ahora pesa más en la gente que va al pabellón: ±0,3 de demanda entre 0 y 100 (antes ±0,2).
- **Ídolos de la afición**: 3 temporadas o más en el club con partidos y 18 minutos o más por partido esta temporada o la anterior. Su tirón mediático sube 12 (más marketing) y cada partido en casa el ánimo sube 0,15 por ídolo (como mucho 3).
- **Reacción de la grada** (solo tu club):
  - Vender, cambiar o rescindir a un ídolo que seguía siendo importante: −10. Sin enfado si ya tenía un papel residual: pedía salir, jugaba menos de 12 minutos o no estaba entre los 8 mejores.
  - Que se vaya un titular (24 minutos o más) con 2 temporadas o más: −4.
  - Fichar a alguien mejor que el mejor de tu plantilla: +4. Que vuelva un ídolo: +3.
- **Forma de la temporada en verano** (`season.ts`, `formCarry`):
  - Las subidas por rendimiento se quedan en más de la mitad (+3 → +2, +2 → +1, +1 → +1). Si fueron de +2 o más, el potencial sube 1 (+2) o 2 (+3), hasta los 31 años.
  - De las bajadas solo se queda un tercio (−3 → −1; −2 y −1 se recuperan del todo).
  - Durante la temporada, una bajada es como mucho de −2 y nunca deja a nadie por debajo de 45 de media.
- **Revisión de medias** con la valoración de la Liga Endesa 2026-27 tras 12 jornadas (Rincón del Manager, 18-12-2026). Recta de los 60 primeros: media ≈ 62,7 + 0,58 × valoración por partido.
  - Suben: Jassel Pérez 67 → 72 (potencial 75), Zach Perrin 67 → 70 (potencial 76), Birutis 71 → 74, Hlinason 72 → 74, Verge Jr. 72 → 74, Brankovic 69 → 71 (potencial 74), Ongenda 64 → 66 y Oriola 63 → 65.
  - Bajan: Tavares 82 → 80 y Kameron Taylor 76 → 74.
  - Los de Madrid, Barça y Baskonia rinden algo menos en la ACB por las rotaciones largas de la Euroliga, así que no se tocan por eso. En partidas empezadas, solo si siguen en 2026-27.
- **Bol Bol**: agente libre (sin equipo en la NBA), pívot de 2,21, media estimada 66 y potencial 68. Entra en cualquier partida si no estaba. Tacko Fall ya estaba en los 76ers.
- **Agentes libres con pasado NBA o Euroliga** (`FREE_AGENTS_V030`, en cualquier partida si no estaban, con la edad que toque; medias estimadas):
  - Bol Bol (sin equipo en la NBA; 66).
  - Luka Božić (sin equipo tras su paso por China; 74).
  - D'Angelo Russell (juega en China, una liga que no está en el juego; 74).
  - Pierria Henry (añadido a petición del usuario, sin confirmar dónde está; 68).
  - Russell Westbrook (se retiró en agosto de 2026; añadido a petición del usuario como si volviera; 70).
- **Tu propio club** (`ownclub.ts`, al empezar la partida): ocupa la plaza del club más flojo de la Primera FEB o de la ACB que no juegue en Europa, y los jugadores de ese club quedan libres. Empiezas con:
  - 12 jugadores generados (10 españoles y 2 estadounidenses, de 19 a 31 años): media de unos 55 en la FEB y de unos 61 en la ACB; los de 22 años o menos, con 8 a 16 puntos de margen.
  - Contratos de 1 o 2 temporadas y presupuesto = sueldos × 1,15.
  - 300.000 € de caja, pabellón nivel 1, palcos 0, instalaciones, cantera y ojeadores a 1.
  - Reputación 30 (FEB) o 42 (ACB) y afición 50.

## Versión 0.31

### Euroliga completa (Dubai y Hapoel Tel Aviv)
- Los 20 equipos de la EuroLeague 2026-27 tienen plantilla real. Dubai y Hapoel Tel Aviv tenían jugadores inventados; ahora llevan su plantilla real (Dubai: Flashscore y RealGM; Hapoel: Basketnews), con dorsales donde la fuente los da.
- Solo se aplica en partidas que siguen en 2026-27 y si el club no es el tuyo. Los inventados quedan libres y se retiran; los reales que ya existían se mueven (no se duplican). Contrato hasta 2027-28.
- Medias reales: según su papel y rendimiento (Musa 81, Micic 81, Petrusev 77, Shengelia 76…). Lo que la fuente no da (altura, edad, envergadura), estimado y marcado.

### Base de datos del 19-12-2026
- Fila: nombre, destino, puestos, altura (0 = desconocida), nacionalidad, edad, envergadura, media, potencial, campos estimados y una línea con sus números reales y la fuente.
- Destinos: `fa` agente libre; `gl:<equipo>` G League (si no existe, libre); `ncaa:<universidad>` (si no está en el juego, una universidad al azar de las del juego); `youth:ZAR` juvenil del Zaragoza; `hs:<año>` reserva de instituto.
- Agentes libres NBA: media = 61 + 0,9 · puntos por partido de su carrera − ajuste por edad, entre 60 y 77. G League: 53 + 0,6 · puntos, entre 56 y 70.
- Promesas del draft: media = 67 − 0,25 · (puesto − 1) + 0,5 · (edad − 19); potencial = 92 − 0,4 · (puesto − 1).
- Potencial general: mín(92, media + margen(edad) · (0,4 + 0,2 · s)); margen 16/12/9/6/3/1/0 por tramos de edad.
- Actualizaciones (altura, año de nacimiento, envergadura): solo si el dato del juego era estimado. Envergaduras menores que la altura se descartan. Se añade «datos reales: …» a la fuente.
- No se duplica a nadie: se busca por nombre normalizado (sin tildes) y alias. LEGACY_AUDIT y NCAA_REVIEW no se importan; Killian Hayes (Barça) y Zach Perrin (Baskonia) siguen donde están porque las fuentes oficiales lo confirman.

### Reserva de instituto
- `retired = 2`: sin club ni contrato, con `promocion` en ext_ids. Se ven en Mercado › 🎓 Instituto.
- Al empezar la temporada de su promoción pasan a la NCAA: +3 de media por año que llevaban en reserva (sin pasar del potencial), a una de las tres universidades con menos jugadores.

### Cesiones con opción de compra
- Precio de la opción = máx(50.000 €, lo que su club pide hoy × 1,15), redondeado a 25.000 €. Se fija al cederlo.
- Si la tienes tú: la ejerces cuando quieras hasta que empiece la temporada siguiente (Club › Cedidos o su ficha). Pagas el precio y su contrato sigue igual, ya con tu club.
- La IA la ejerce al acabar la temporada si: jugó 18 minutos o más por partido, está entre sus 8 mejores, le queda contrato y le cabe en la caja (o el 15 % del presupuesto).
- La IA pone opción de compra en un 33 % de sus cesiones.

### Tapones (más para los grandes taponadores)
- Motor: en los tiros cerca del aro, quién intenta el tapón se reparte con peso e^((protección del aro − 85) / 7) × e^(0,05 · tendencia de tapón). Antes era (protección / 50)^6, casi plano entre pívots de 93 y 98.
- Probabilidad de tapón: base algo menor (aro 0,075, pintura 0,063; antes 0,083 y 0,069) más 0,05 (en logit) por cada punto de protección por encima de 90. Así el total por equipo sigue cerca de lo real de la ACB (2,7): ~2,5 con las plantillas reales y 2,6-3,0 en el banco de calibración.
- Resultado en una temporada simulada: Tavares ~2,0 por partido en ACB (real 1,86; antes del cambio, 0,8) y ~2,2 en Euroliga; los siguientes, 1,1-1,7; partidos de 5-7 tapones de vez en cuando.
- Un lesionado ya no participa en la jugada en la que se lesiona y sale en cuanto acaba, aunque no haya parada.
- Envergadura: la de los jugadores reales sin fuente era un sorteo (altura × 1,03 ± 2,5 %) y a Tavares le tocaron 2,12 m con 2,20 de altura. Ahora, sin fuente, es la media para su altura (× 1,03); con fuente: Tavares 2,36 m, Wembanyama 2,44 m.
- Ligas rápidas (NBA, NCAA, Francia, Italia…): tapones por jugador, no repartidos dentro del equipo. Por 36 minutos: máx(0,2; 0,75 + 0,11 · protección), protección = 0,51 · (altura − 200) + 0,36 · (envergadura − altura − 5) + 0,3 · (tapón − 80); × 1 en la NBA, × 1,25 en la NCAA y × 1,15 en el resto. NBA ~4,9 por equipo; Wembanyama ~3,5; Europa 2,4-3,0; NCAA ~3,3.
- Límite conocido: en la NBA los atributos de las estrellas están casi todos a 97-99, así que Jokić o Giannis sacan ~2 tapones, más que en la realidad.

## Versión 0.32

### Draft y contratos dobles
- Eligen todos los equipos aunque tengan la plantilla llena (antes saltaban su turno y solo se elegían 3). Después, cada franquicia se queda en 15: los de 25 años o menos que sobran (hasta 3) bajan a su afiliado de la G League con contrato doble (sueldo máx. 600.000 €, hasta la temporada siguiente) si el afiliado tiene menos de 15; el resto queda libre.
- Contrato doble (`contract.two_way` = franquicia NBA): la franquicia sube primero a sus contratos dobles; al subir se quita la marca y al bajar se pone.

### Agentes libres por encima de 150
- Se quedan sin sitio (pasan a «En una liga no simulada», `retired = 3`) solo los de 24 años o más, primero los inventados y los reales al final; dentro de cada grupo, por media + 0,5 · margen de potencial. Nunca: precontratos, en seguimiento o negociación, ofertas, ni los que salieron de tu club esta temporada.

### Premios por competición
- Liga ACB, Primera FEB, Euroliga, EuroCup, NBA Europe, Copa del Rey y Champions League: MVP, mejor joven, mejor defensor (victorias defensivas + 0,8 · (robos + tapones) + 0,15 · rebote defensivo, por partido), sexto hombre, más mejorado, quinteto ideal y segundo quinteto, y MVP de la final. Se dan al acabar cada competición, con una noticia de prensa corta, y en el resumen de la temporada salen agrupados por competición.

### 2x1 al que esté «on fire»
- «On fire»: 12 puntos o más con un 50 % de tiro o más en el partido. El ayudante lo avisa y lo activas tú; mientras dure, el 2x1 se hace solo al jugador on fire que esté en pista (si hay varios, al que más anota). Un 2x1 manual tiene prioridad.
- El directo solo para por avisos que piden decisión (no por cansancio) y la tarjeta dice el motivo.

### Previsión de la temporada que viene
- Presupuesto previsto (el mismo cálculo que se usará en verano), comprometido = sueldos con contrato la temporada siguiente + precontratos, margen = presupuesto − comprometido. Al ofrecer un contrato de más de un año se ve cómo queda ese margen.

### Forma y crecimiento
- La forma por rendimiento llega a ±4 por temporada si ha jugado 24.000 segundos o más (±2 si menos).
- Subida máxima en un verano: 8 si explota, 6 hasta 20 años, 5 hasta 22, 4 hasta 25 y 3 después.

### NCAA y G League reales 2026-27
- 32 universidades (nuevas: LSU, Vanderbilt, Virginia, St. John's, Texas Tech, Tennessee, Miami y Utah State), Coachella Valley Lakers (antes South Bay) y Laketown Squadron (antes Birmingham), y Mexico City Capitanes. En partidas con el calendario hecho, los clubes nuevos entran la temporada siguiente.
- Plantillas reales completas (ficheros del usuario). En partidas de 2026-27, tal cual; en 2027-28, un curso más y sin los de último curso; más tarde no se aplican. Los inventados de esos equipos se van; los reales que ya estaban se mueven, sin duplicar; los profesionales no se tocan.
- Edad por curso (19 primer año … 23 graduado), nacionalidad: estimadas y marcadas.
- Media base = 55 + 2 · curso + 0,6 · nivel del equipo + bonus de reclutamiento en primer y segundo año (nota ESPN ≥94 +9, 92-93 +7, 89-91 +5, 85-88 +3, 80-84 +1).
- Con números 2026-27 (ESPN): prod = pts + 0,8 · reb + 1,1 · ast + 1,5 · (rob + tap); media por números = 48 + 0,72 · prod · 30 / minutos (entre 50 y 77); peso = mín(1, partidos / 10) · mín(1, minutos / 18). Media = peso · números + (1 − peso) · base. Promesas del draft 2027: al menos 67 − 0,25 · (puesto − 1).
- Potencial = mín(93, media + 0,9 · margen por edad + 6/4/2 según nota de reclutamiento); promesas del draft: al menos 92 − 0,4 · (puesto − 1).
- G League: media 53 + 0,6 · puntos (56-70) si se conocen; si no, 56-62 estimada; edad 22-27 estimada.

### Mensajes más cortos
- Agentes, ayudante, cuerpo técnico, afición y cesiones: una línea con lo esencial.

## Versión 0.33

### Estrellas sin equipo (freeagency.ts)
- Causa: la IA solo fichaba agentes libres si tenía menos de 12 jugadores y le sobraba presupuesto; con la plantilla llena, una estrella que acababa contrato se quedaba libre.
- Ahora, por orden de media, cada agente libre recibe ofertas de los clubes a los que mejora (al menos 1 punto más que su 8.º jugador y con menos de 3 mejores en su puesto). El club hace sitio cortando hasta 3 jugadores del 9.º hacia abajo (nunca cedidos, primeras rondas de ese año ni recién firmados) y ofrece lo que pide o, si no llega, al menos el 60 %.
- El jugador elige: reputación + 25 si es la NBA + 30 · (oferta / lo que pide) + lo que mejora al club (hasta 10) + azar (0-6).
- NBA: puede llegar al 115 % del presupuesto. En verano, los de 78 o más (hasta 60 fichajes); en temporada, cada 6 días, los de 74 o más (hasta 4).
- Renovaciones de la IA: primero los mejores y contando solo los sueldos que siguen; la NBA puede pasarse un 20 % para sus tres mejores; mayores de 33 solo si superan en 5 al 7.º de la plantilla.
- Los jóvenes inventados con potencial por debajo de 72 también cuentan en el límite de 150 agentes libres.

### Sueldos y renovaciones
- Sueldo por media: igual hasta 90; por encima sube a la mitad de ritmo (exponente 0,055 en vez de 0,11): 93 → ~12 M€, 99 → ~16,7 M€.
- Bajar de categoría: +2 % por punto de diferencia de nivel, hasta +35 % (antes 3 % y 60 %); el nivel que espera un jugador no pasa de 100. La reputación del club encarece además como mucho un 5 % (antes contaba dos veces).
- Agente libre con la temporada empezada: baja lo que pide hasta un 30 % a los 90 días.
- Renovar: una negociación por temporada con tu club (de verano a verano; los intercambios no cuentan) y contratos de cinco temporadas como mucho. Con años por delante, el mínimo es su sueldo menos un 10 % por año ampliado (hasta un 30 %); la ficha y la contraoferta ya lo incluyen, así que lo que pide es lo que acepta.
- Reputación: cada verano, un 25 % de lo que falta hasta 60 + 16,5 · ln(presupuesto / 10 M€), máximo 95 (solo sube; ACB, Primera FEB y NBA Europe).
- Partidas anteriores, una vez: contratos recortados a cinco temporadas, la mitad de ese salto de reputación y las estrellas libres (78 o más) firman.

### Lo que se espera de cada uno (context.ts)
- Medido en 2.742 temporadas de jugador: valoración/min ≈ 0,335 + 0,025 · (media − 63) − 0,98 · (nivel del equipo − 0,43).
- Esperado = [base(media, puesto) − 0,65 · (nivel del equipo − nivel de la liga) + 0,1 · (jugadas que acaba respecto a su equipo − lo normal por su media), entre ±0,06] · (rendimiento medio de la liga). Nivel = valoración esperada por minuto de la plantilla ponderada por minutos.
- Se usa en las medias por rendimiento (±4), la forma, «¿Aporta al equipo?» y los intercambios.
- Con la fórmula anterior, los jugadores de la NBA bajaban de media 1,75 puntos por temporada y los de 80 o más, 1,2; ahora, entre −0,2 y +0,3.
- La élite sube menos: por rendimiento, 0,15 menos de objetivo por punto por encima de 84; entrenando, 1 de cada 3 semanas desde 86 y 1 de cada 8 desde 90; en verano, +2 desde 86 y +1 desde 90.

### Los buenos piden el balón
- Al elegir quién acaba la jugada, el peso se multiplica por e^(0,02 · (su media − la de los cinco en pista)).

### Nota del partido (grade.ts)
- Ataque = pts − 0,9 · tiros fallados − 0,6 · libres fallados + 1,2 · ast + 0,8 · reb. of. − 1,1 · pérdidas + 0,4 · faltas recibidas − 0,3 · tapones recibidos.
- Defensa = 1,5 · rob + 1,2 · tap + 0,4 · reb. def. − 0,5 · faltas + 2 · (0,47 · tiros que defiende − los que le meten).
- Equipo = +/- − 0,5 · diferencia final · min / 40.
- Cada parte: lo hecho menos lo normal en su puesto por minuto (y la mitad de lo que pide su media), entre 1,3 / 0,73 / 2,1 · √min. Nota = 6 + 1,6 · (0,55 · ataque + 0,3 · defensa + 0,25 · equipo) · min / (min + 4), de 1 a 10. Mínimo 5 minutos.
- En una ACB simulada: mediana 5,9; el 10 % mejor pasa de 7,2 y el 1 %, de 8,6.

### Rating en pista
- ORtg, DRtg y Net en Avanzadas (plantilla, buscador y ficha). Al juntar competiciones se pondera por posesiones.

### Ataque según el quinteto (engine.ts)
- Con «Según el quinteto» (de serie si no habías elegido sistema; los rivales, siempre), en cada posesión se elige un sistema al azar con peso e^(puntos / 0,05). El reparto cambia con los cinco de pista, sus emparejamientos y la defensa rival.
- Puntos de cada sistema = 0,012 · (encaje de los cinco con el sistema − lo normal), respecto a la media de todos los sistemas del propio quinteto + lo que gana o pierde contra la defensa rival, y:
  - Poste: +0,02 por punto de ventaja del mejor emparejamiento por dentro (entre −5 y 8), +0,02 con dos interiores sin tiro.
  - Aislamientos: +0,014 por punto de ventaja del mejor emparejamiento al penetrar.
  - Pace & Space: +0,08 con 5 tiradores (triple de 62 o más), +0,04 con 4, 0 con 3, −0,09 con 2 o menos; −0,05 con dos interiores sin tiro.
  - Pick & Roll: +0,10 con 4 tiradores y un interior que no tira, +0,07 con 3.
  - Pick & Pop: +0,03 con un interior que tira; −0,06 si no lo hay. Sistema de base del equipo: +0,05 (+0,09 los rivales, para que cada uno conserve su identidad).
- Lo que funciona pesa más: desde 6 posesiones, e^(0,5 · n/(n+12) · (puntos por posesión − 1,05)), con tope ±0,35 en el exponente.
- Comprobado: cuatro tiradores y un pívot sin tiro → 90 % de Pace & Space; pívot dominante sin tiradores → 85 % al poste. Con la plantilla de una partida real, el automático iguala o mejora a cualquier sistema fijo (360 partidos por sistema).
- Se guardan posesiones y puntos por sistema de tu club (`sys.{temporada}`).

### Cupos en los intercambios (transfers.ts)
- Nacional por nacional siempre vale. Un club puede quedarse por debajo de 4 nacionales si tiene cómo reponerlo (canterano o libre): lo hace justo después del cambio. Límite de extracomunitarios del rival: 3 (5 con EuroLeague o NBA Europe).

### Buscar intercambio (transfers.ts `tradeSearch`)
- Antes: por media y sin límite de edad, así que salían veteranos (son los que menos cuestan). Ahora tres grupos de hasta 5: para ganar ya, jóvenes y con margen (24 años o menos, o hasta 27 con 3 puntos por crecer) y mejores poniendo dinero (hasta el 40 % de lo que piden). Como mucho 2 por club y 2 de 32 años o más en cada grupo.
- Orden: media − 0,9 por año por encima de 30 + parte de lo que le queda por crecer − 1 por cada 2 M€ que pongas.
- Un club pide un 7 % más por cada punto de media que pierde en el cambio (hasta 8 puntos).

### Caja y contratos de varios años (market.ts `moneyPlan`, club.ts)
- Caja al cerrar cada temporada = caja anterior + presupuesto − sueldos firmados + taquilla + patrocinio − gastos fijos. Sin premios ni traspasos. Los años siguientes usan el presupuesto previsto para el que viene y la taquilla de este año llevada a todos los partidos en casa. Se ve en Club › Finanzas y al ofrecer un contrato (con ese contrato incluido).
- Lo que pones desde la caja paga solo una temporada. El presupuesto que se repite es el del club.
- Si faltan más del 3 % de los sueldos (presupuesto + caja), se cobra con retraso: tras cada partido la moral baja min(1, lo que falta / 30 %) · (1 + 1,8 · su sueldo / el mayor sueldo).
- La masa salarial de Finanzas ya descuenta lo que pagan otros clubes por tus cedidos (antes no y el margen salía mal).

### Aspecto (look.ts)
- El color de los botones se aclara u oscurece hasta 2,6:1 contra el panel; su texto va en negro o blanco (al menos 4,5:1) y, usado como texto, llega a 4,6:1.

## Versión 0.34

### Nivel general (`core/level.ts`)
Cada verano, después de la evolución de cada jugador, se ordena a todos por media y se compara la que ocupa cada puesto mundial con su objetivo:

| Puesto mundial | 5 | 10 | 25 | 50 | 100 | 150 | 250 | 400 | 600 | 900 | 1300 | 1800 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Media | 93,5 | 90 | 87 | 84 | 81 | 79 | 77 | 74 | 71 | 68 | 64 | 61 |

- Objetivo del año = máx(tabla, curva del año pasado − 1). Una partida inflada baja hacia la tabla 1 punto al año de curva.
- Ajuste de cada jugador = curva actual − objetivo en su puesto (interpolado, en escala logarítmica), entre −1 y +4, igual para todos los de su zona. Entre el puesto 1800 y el 2500 se apaga.
- La forma (`dynamicRatings`) se compara con la media de cada liga, y desde los 27 años el entreno semanal no sube la media salvo plan individual.

### Cortes y salidas pactadas (waivers.ts)

- Cada seis días, del 9.º hacia abajo: cuenta rendir 0,9 desviaciones o más por debajo de su media (+1), cobrar un 35 % más de lo que merece (+0,6), estar a disgusto (+0,8) o ser el 13.º o peor (+0,5). Con 0,8 o más puede salir: 12 % por semana en la NBA, 4,5 % en la ACB, 5 % en la Primera FEB y 3 % en el resto, por ese peso. No se toca a cedidos, jóvenes con futuro, recién llegados (40 días) ni contratos dobles, y se respeta el cupo de nacionales.
- Veteranos de la NBA (30 años o más, del 3.º al 10.º) en equipos con menos del 42 % de victorias tras 42 partidos: salida pactada.
- En dos partidas de prueba: 18-26 por temporada en la NBA (4-7 pactadas) y 7-12 en la ACB. Cortado: el club paga el 50 % del sueldo; de mutuo acuerdo, el 25 %.

### Química

- Pasa de 0,05 de logit en ataque a 0,08 en ataque y 0,05 en defensa (con 100 frente a 50). Medido con 1.980 partidos por caso: con 95, 3,7 puntos más por partido que con 50 (antes, 1,4) y 12 puntos más de porcentaje de victorias; con 15, 1,8 menos.

### Reparto de tiros (`capShare`)
- Hasta el 24 % de los tiros del quinteto, libre. Por encima: 24 % + hueco · (1 − e^(−exceso / hueco)), con hueco = 0,10 + 0,02 · máx(0, diferencia de media con sus compañeros en pista − 5) (tope de diferencia 30; ×1,45 si juegas para él).
- Lo que se le quita se reparte entre los demás según lo que ya iban a tirar.
- Coste de cargar: −0,8 · (parte de los tiros por encima del 24 %) en el logit del acierto.
- Medido en Primera FEB con compañeros de 61: un 75 mete 21 puntos por partido; un 84, 31; un 91, 41; un 97, 50.
- `scoreRegression` 0,2 (antes 0,11): el que va ganando de mucho afloja. En la ACB de una partida nueva la diferencia media pasa de 14,5 a 11,9 (real: 11-12).

### Tendencias nuevas (d = (ajustada − natural) / 1,2; sin ajustar, nada cambia)
| Tendencia | Natural | Efecto |
|---|---|---|
| Tiro tras bote | 0,6 · creación + 0,4 · manejo | tira ×e^(0,006·d); asistido −0,025·d (logit) |
| Buscar el contacto | 0,4 · penetración + 0,3 · finalización + 0,3 · fuerza | falta en el tiro +0,012·d (logit); acierto −0,004·d |
| Pase arriesgado | 0,6 · visión + 0,4 · (100 − disciplina) | asistencias suyas ×e^(0,015·d) y pase del equipo +0,4·d; pérdida +0,012·d (logit) |

### Ficha: bloques y notas (`core/profile.ts`, solo presentación)
- Tiro, Creación, Físico y Cabeza: media de sus atributos. Juego interior: 0,4 · finalización + 0,2 · (poste, rebote ofensivo, rebote defensivo). Defensa: 0,85 · (0,75 · su lado mejor + 0,25 · el peor) + 0,15 · defensa colectiva (lados: exterior e interior).
- Nota: A+ ≥ 90, A ≥ 82, B ≥ 74, C ≥ 65, D ≥ 55, E ≥ 45, F.
- El % es a cuántos de su puesto supera en su liga. Fuertes: mejores que el 65 % o más; flojos: 35 % o menos en algo que cuenta para su puesto.

### Parecidos históricos (`core/similar.ts`, `data/historicos.ts`)
- 1.010 jugadores de la NBA ya retirados. Datos reales: Basketball-Reference, 1980-2017 (mínimo tres temporadas de 1.000 minutos); altura de NBA.com. De cada uno, sus tres mejores temporadas.
- Estilo: nueve percentiles frente a la liga de su época (uso, triples por 36 min, % de libres, faltas que saca, rebote ofensivo y defensivo, asistencias, robos y tapones).
- Nivel (estimado por el juego): puesto en la liga por PER, BPM y victorias por 48 min → puesto mundial (×1,2) → la tabla de arriba.
- Del jugador se calculan los mismos percentiles frente a los 330 mejores de la NBA de la partida, con sus atributos subidos o bajados por igual hasta el nivel del suelo, el techo o el actual.
- Distancia = media ponderada de (Δpercentil / 25)² + 0,5 · (Δaltura / 9)² + 0,5 · (Δnivel / 2,5)² + puesto (0; 0,35 si es vecino; 3 si no). Parecido = 100 · e^(−0,35 · estilo).
- Por debajo de 75 no se enseña nada: no hay históricos con tres temporadas de NBA a ese nivel.

### Simulación rápida
- Asistencias en la NBA: peso e^(0,075 · (pase y visión − 60)) y 63 % de canastas asistidas (el líder se quedaba en 6,5).
- Presupuesto de un club de la IA (sin contar la NBA) que gasta menos del 60 %: −5 % ese verano.

### Velocidad
- Sentencias SQL preparadas y reutilizadas (400 como mucho), lectura directa de columnas, tres índices nuevos y `ANALYZE`. Medido con una partida de tres temporadas: un día, de unos 730 ms a 290; cambio de temporada, de 9-10 s a 2.
- Se borran los mapas de tiro de otros equipos con dos temporadas o más y el relato con tres o más.

### Mi jugador (`core/myplayer.ts`, `mybuild.ts`, `myevents.ts`, `mydata.ts`)
Sin club de usuario: todos los clubes los lleva la IA y él es un jugador más del mundo. Juega con el motor en la ACB, la Primera FEB y Europa, y con la simulación rápida en el resto (se guarda su línea de cada partido, con un factor de acierto propio de 1 ± 0,3).

**Creación.** Base = media de salida + 0,85 · perfil del puesto; +9 en lo que define el estilo; ±2 por punto en cada bloque (12 a repartir); altura: ±0,8 por cm en rebote, tapón y defensa interior y ∓0,5 en velocidad, agilidad y bote. Después todo se mueve por igual hasta la media de salida.

| Talento | 16 años | 17 años | Potencial (±3) |
|---|---|---|---|
| Nadie cuenta con él | 42 | 46 | 74 |
| Promesa | 47 | 51 | 81 |
| Gran promesa | 51 | 55 | 88 |
| Talento generacional | 55 | 59 | 95 |

**Mejora.**
- Puntos por semana = 0,85 · carga (0,7 / 1 / 1,35) · edad (1,3 hasta 18; 1,2; 1,05; 0,9; 0,65; 0,45; 0,3 desde 32) · (0,7 + 0,6 · minutos / 26, hasta 1,3) · equipo propio y agente · margen ((potencial − media) / 12, entre 0,3 y 1,25). Lesionado, × 0,35.
- Subir 1 un atributo cuesta 1 (menos de 60), 1,5 (60-69), 2 (70-79), 3 (80-87), 4 (88-93) o 6; la mitad si es del bloque que entrena. La media no pasa del potencial.
- Verano: la evolución de todos, con la mitad de ritmo (como mucho +3), y 6 · edad puntos más. No cuentan para él ni el entreno semanal del club ni las medias dinámicas.
- Potencial: +1 con nota media de 6,9 o más y +2 con 7,4 o más (15 partidos, 18 minutos, hasta los 27 años).

**Entrenador** (0-100): tras cada partido, 1,1 · (nota − 5,8), y tiende a 50. Al repartir minutos vale de −3 a +3 puntos de media.

**Fama** (0-100): por partido, prestigio de la liga · (0,35 · (nota − 6,2) + 0,008 · puntos) − 0,7 %.

**Ofertas.** Interesa si media + 0,3 · margen (hasta 23 años) + temporada + 0,03 · fama ≥ media de los 8 mejores del club − 5 (NBA: −3,5). Pide lo de su media de hoy y solo un 12 % de su margen; tope, 20 % del presupuesto del club (33 % en la NBA). Los minutos que se enseñan salen del puesto que ocuparía por media (medido en una temporada). La NBA, desde los 19 años y por el draft; desde los 22, también como agente libre.

**Draft.** Nivel + 0,5 · margen + pruebas (+1 cada una) + fama ± 1,5, contra los elegidos de ese año. Contrato de novato: 9,5 M€ · e^(−0,085 · (puesto − 1)), mínimo 600.000 €. Si no entraría entre los 10 primeros de la plantilla, empieza en la G League.

**Dinero.** Sueldo limpio = 62 % − comisión del agente (3-8 %). Patrocinio: 2.700 € · (fama / 10)^3,1 al año. Si no llega para los gastos, se cae primero lo más caro de mantener.

**Júniors e instituto.** No hay liga simulada: cada semana, un partido contra un nivel de 46 (cantera) o 48 (instituto) + 4 por año desde los 16.

## Versión 0.35

### Atributos: escala mundial (worldscale.ts)

Antes un 90 salía de «lo normal para su media y su puesto, más suerte»: había unos 200 jugadores con 90 o más en cada atributo. Ahora cada nota es un puesto en el mundo.

1. **Reales con estadísticas de 2026-27** (Basketball-Reference: NBA, Euroliga y Eurocup). Se mira a qué porcentaje de la NBA supera por 36 minutos: triple (T3%), tiros libres (T1%), rebote, pase y visión (asistencias), robo y anticipación (robos), tapón e intimidación (tapones), creación y penetración (puntos). Lo de Europa se rebaja (puntos ×0,8; rebotes ×0,88; asistencias ×0,85…). El dato pesa más cuanto más ha jugado.
2. **El resto**: lo normal para su media y su puesto, más el 75 % de lo que le distingue. Lo que no tiene estadística (bote, defensa sin robos ni tapones, físico) sigue siendo una estimación del juego.
3. Se ordena a todos y el puesto da la nota: 1.º → 99, 3.º → 98, 6.º → 96, 12.º → 94, 25.º → 92, 50.º → 90, 110.º → 87, 220.º → 83, 400.º → 79.
4. Se mueve lo demás hasta que la media queda **como estaba**. Al subir, lo que no es de su puesto casi no se mueve (un base de 1,88 no gana poste ni rebote para cuadrar).

Se hace una vez: al crear la partida o al abrir una anterior. En una partida anterior cuentan más los atributos que ya tenía (el dato real pierde un 15 % de peso por temporada).

**Arriba cuesta más.** La nota se guarda de 1 a 99, pero por dentro 80 → 81,5, 85 → 88, 90 → 95, 95 → 103 y 99 → 111 puntos. Subir de 94 a 95 cuesta como 1,6 puntos normales.

**Cada verano se rehace la cima** (rankTop): un 99, tres con 98 o más, siete con 97, trece con 96 y veinticinco con 95. Si alguien te adelanta, bajas un escalón en ese atributo, sin que cambie tu media.

### Media: la mejor de varias fórmulas

Cada puesto tiene la fórmula de siempre («de manual») y otras para formas de jugar distintas: base anotador o generador alto; escolta director o de tiro y defensa; alero generador o de tiro y defensa; ala-pívot generador o interior; pívot generador o abierto. Las alternativas restan 3 puntos. Vale la más alta. La altura sigue sumando 0,35 por cm respecto a lo normal del puesto.

**Bases altos.** El 6 % de los bases y el 5 % de los escoltas inventados salen de 10 a 18 cm más altos, con más pase, rebote y fuerza y menos agilidad. En «Mi jugador» se puede crear un base de hasta 2,11 y un escolta de hasta 2,13.

### Subir y bajar siempre con motivo (tabla rating_log)

- **Quitada la bajada general de verano** de la 0.34.
- **Forma**: cada 4 semanas, rendimiento frente a lo que se espera de su media, sus compañeros y los balones que juega. Suben o bajan los atributos donde más se separa lo que hace de lo que dicen sus notas, comparando su puesto en la liga en las dos cosas. En verano se queda la mitad, igual hacia arriba que hacia abajo.
- **Entreno con el grupo**: solo hasta los 28 años y jugando 10 minutos o más. En las ligas de simulación rápida (NBA, NCAA, G League y extranjeras) el progreso va todo en verano.
- **Plan individual**: a cualquier edad. Desde los 29, sobre lo que da el entrenamiento a esa edad: tiro, pase, visión y demás oficio ×2, resto ×1,4 y físico ×0,4; con 32-34 años, un 25 % menos, y desde los 35, un 55 % menos.
- **Edad**: lo atlético baja desde los 28; técnica y defensa, desde los 29; fuerza, desde los 31; tiro, desde los 32; cabeza, desde los 34. Más cada año.
- **Crecimiento**: parte del margen hasta su potencial. A los 26, un 17 %; a los 27, un 10 %; después, nada.
- El **potencial es un techo de verdad**: antes se podía pasar 1 punto cada semana.

### Relevo de estrellas (talent.ts)

Si la promoción de 18-19 años viene floja, 8 a 11 recién llegados salen con potencial de 80 o más, 2 a 4 de ellos con 85 o más y, uno de cada dos años, uno de 90 a 95.

### Métricas nuevas (metrics.ts)

**Impacto (IMP)**, en puntos por 100 posesiones frente a un jugador medio de su liga:

- ataque = PTS − lo que daría la liga con sus tiros + 0,55·AST + 0,6·REO − PÉR + 0,25·(balones que juega − lo normal)
- defensa = 1,3·ROB + 0,8·TAP + 0,2·RED − 0,3·FP + 1,3·canastas que evita a su par
- menos la media de la liga, y por posesiones / (posesiones + 400): con pocos minutos se acerca a 0
- lo que falta hasta la diferencia real del equipo se reparte entre los que juegan

**Tiro sobre lo esperado (Tiro+)** = puntos por 100 tiros − los que haría la liga desde las mismas zonas. Con menos de 40 tiros no se enseña.

### «Mi jugador»: jugar los partidos (mymatch.ts, mypatch.ts)

El partido se simula entero y de lo que hizo de verdad tu jugador se sacan de 1 a 7 jugadas (una por cada 4,5 minutos): esas las decides tú y sustituyen a las reales en la hoja del partido. El marcador, los puntos de cada uno y las estadísticas cuadran siempre.

- Acierto = base de la jugada + 0,042 · (tus atributos − los del rival), en escala logística, menos el cansancio, más la racha, la forma, la altura (en los tiros) y los finales apretados según el atributo de finales.
- El entrenador pide algo en cada partido: cumplirlo da confianza, que son minutos.
- Se aprende haciendo: 0,15 puntos por jugada buena y 0,07 por mala en los atributos que has usado.
- Con 50 o más de inteligencia de juego se ve el porcentaje exacto; con menos, «buena», «justa» o «mala».
- **Rival de generación**: alguien real de la partida, de tu edad y puesto. **Meta**: una de seis; al cumplirla, 10 puntos de mejora. **Legado**: temporadas (valoración y prestigio de la liga), premios y títulos.
- Las decisiones de fuera de la pista salen una vez al mes, más o menos, dicen qué dan y no se repiten en 26 semanas.

### Otros

- Moral: a quien llega con la temporada empezada ya no se le cuentan los partidos anteriores a su llegada.
- Motor: con los atributos nuevos se reajustan pérdidas, rebote ofensivo y ritmo para que las medias por equipo sigan siendo las de la ACB real.
- Ben Simmons: base de 2,08 m, agente libre y sano por decisión del usuario (en la realidad está en Sacramento, de baja toda la 2026-27 por el tendón de Aquiles). Atributos estimados: no tiene estadísticas de esta temporada.

## Versión 0.36

### Jugadas por pasos (engine.ts, plays.ts)

Cada ataque en estático se juega paso a paso. Los pasos se guardan al final de cada tiro o pérdida del jugada a jugada (de tres en tres: qué, quién y con quién), y con ellos se cuenta la jugada y se sabe a quién se ha atacado.

1. **Quién y cómo**: se elige al que va a acabar la jugada (como antes) y su acción. Si su acción es sin balón, otro se la crea: el que mejor pasa y maneja, y mejor si su defensor es flojo.
2. **Primer lado**: si queda tiempo, uno o dos intentos previos por el otro lado (probabilidad 0,42-0,6, y 0,45 el segundo). Lo que se saque ahí mueve a la defensa: ±0,05 por punto de ventaja.
3. **Ventaja** del que ataca = (su nota en esa acción − la defensa del suyo − lo normal de la acción) / 11 + 0,07 · desajuste físico + azar. En el bloqueo se suma lo lento que sea el que defiende al bloqueador.
4. **Ayuda**: más probable cuanto mayor es la ventaja (0,9 por punto), si cierran la pintura, con blitz o hedge y si hay pocos tiradores. Ayuda el que protege el aro o el que deja al que peor tira.
5. **Acabar o pasar**: compara los puntos que espera de su tiro con los del compañero que se queda solo (3,2 de logit por punto de diferencia), según lo bien que pase.
6. **Rotación y pase de más**: si llega la rotación, otro se queda solo; con buenos pasadores, el balón le encuentra (+0,32 de logit en ese tiro; +0,26 si no llega nadie; −0,1 si llega la rotación).
7. El que recibe y no tira bien pero bota puede atacar al que sale tarde. Cada pase se puede cortar (1,6 % con un pasador normal).

Acertar con ventaja: +0,19 de logit por punto. Con ayuda encima: −0,3.

Como a los interiores les llegan balones de la continuación y de las ayudas, de salida se les cuenta algo menos (pívots ×0,62, ala-pívots ×0,86); así el reparto de puntos por puesto queda cerca del real. A quien más peso tiene en el equipo se le busca más y suelta menos el balón. Al que le hacen 2x1 o le niegan el balón le llega menos también en la jugada.

El sistema de ataque, el plan de tiro y el espaciado cuentan al elegir la acción, al decidir a quién se pasa y en los tiros que se crea cada uno.

### Leer el partido y atacar los puntos débiles

- **Lo que ve el equipo** (0,2 a 1,3) = (inteligencia y visión del que lleva el balón, 50 %, y del quinteto, 50 %, − 40) / 32. Con «Cada uno a lo suyo», un 40 % de eso.
- **Buscar al flojo**: su par sube a bloquear, según lo que defienda por debajo de sus compañeros (desde 5 puntos). Metido en la jugada, da hasta 2,2 puntos de ventaja (1 por cada 10 de diferencia) y en más de la mitad de los tiros es el que acaba defendiendo.
- **Elegir a uno**: se pide su bloqueo el 80 % de las veces, el que lo tiene delante recibe ×1,6 y se la juega ×1,7. Si está sentado, el equipo busca al flojo de los que haya.
- **Tiro**: se tira más de lo que peor defiende el rival para su nivel (3,5 % por punto) y se va más hacia dentro si no protege el aro (2 % por punto).
- **Plan de tiro**: buscar más un tipo de tiro ya no cuesta siempre lo mismo: nada donde el rival es flojo y hasta el triple donde es fuerte.
- **Castigado**: al que le atacan 5 veces o más con 1,25 puntos por ataque o más le cuesta minutos (hasta 5 puntos de media).

### El entrenador (gameplan.ts)

- Puntos por 100 posesiones que haría un ataque contra una defensa = reparto de tiros de cada jugador, acierto con la misma fórmula del motor, pérdidas, rebote ofensivo y cansancio. Se corrige con lo medido en partidos simulados.
- Antes del partido y en cada cuarto y tiempo muerto se comparan los 8 sistemas con las 3 prioridades, el marcaje especial y la presión (unos 60 planes). El sistema de siempre se deja solo si otro gana al menos medio punto; durante el partido solo cambia si gana un punto o más, con un error de ±0,6.
- Durante el partido cuenta lo que está pasando: quién se la juega de verdad, desde dónde tira y quién está fino (todo lo sabe a partir de unas 110 posesiones).
- Lo usan los rivales siempre, y tu ayudante si eliges la defensa «Según el rival».
- **Encaje de los sistemas**: ahora se mide respecto al nivel del propio quinteto (0,018 de logit por punto, tope ±0,18). Con la escala nueva, en la ACB casi todos los sistemas daban el máximo y daba igual cuál eligieras.
- **Cerrar la pintura y salir a los tiradores** pesan más: con el rival adecuado ayudan más y con el equivocado cuestan más.

### Finales

Los llevan el entrenador rival y tu ayudante (si está activo y no has dado tú la orden):

- Faltas para parar el reloj: perdiendo de 1-3 con 22 segundos o menos, de 4-6 con 38, de 7-9 con 55. Sin bonus se saca de banda y hay que repetirla. Buscan al que peor tira los libres.
- Tres arriba con 7 segundos o menos: seis de cada diez entrenadores hacen falta.
- Última posesión de cada cuarto: se agota. Con 32-46 segundos, tiro rápido para tener otra. Ganando al final, se gasta posesión; perdiendo, se va deprisa y se busca el triple si hace falta.
- Con 45 segundos o menos, balón y perdiendo de 5 o menos (o empatados): tiempo muerto y jugada preparada.

### Fichajes de la IA (squadfit.ts)

- Valor de una plantilla = por puesto, 0,62 · titular + 0,30 · suplente + 0,08 · tercero (un hueco vacío cuenta 45). En el segundo puesto, 3 puntos menos.
- Un fichaje vale lo que sube ese número, más lo que encaje con el juego del entrenador. Se mira entre los 40 mejores que puede pagar.
- No se renueva a otro del mismo puesto si ya hay tres iguales o mejores con contrato.
- Dos clubes de la IA de la misma liga pueden cambiar jugadores de media parecida (3 puntos o menos) si a los dos les viene bien.

## Versión 0.37

### Medias fijas por puesto (attributes.ts)

- La media en un puesto sale solo de los atributos y de la altura: no depende del puesto principal ni del secundario. En la 0.35 y la 0.36 los otros papeles (generador alto, juego interior…) y una parte de la altura solo contaban en el puesto principal, y al cambiarlo se movían todas.
- `media(puesto) = manual + (otro papel − manual) · k`, si el otro papel (con sus 3 puntos de coste) sale mejor. `k` = 1 si en la fórmula de manual ese puesto está a 5 puntos o menos de su mejor puesto, y baja hasta 0 a los 12: así un pívot que reparte no sale por eso de base.
- Altura, igual para todos: por debajo de lo normal del puesto, −0,35 por cm (el doble desde 3 cm en los otros papeles de alero, ala-pívot y pívot). Por encima: pívot, +0,35 por cm siempre; ala-pívot, hasta 3 cm y después −0,8 por cm; los demás, hasta 6 cm y desde 8 −0,6 por cm (los que organizan el juego, hasta 14 y desde 20).
- El papel «Juego interior» de ala-pívot se mide con el perfil de un pívot (si no, casi todo pívot valía más de cuatro).
- En una partida ya empezada nadie cambia de media en su puesto: se le ajustan los atributos lo justo (una vez, `keepRatingsV037`).

### Jugadas: decide el que está cerca (engine.ts, spots.ts)

- Los cinco que atacan tienen sitio (`placeFive`): el del balón arriba (o en el poste), el que bloquea en el poste alto, los que no tiran (menos de 50 de triple) junto al aro (uno; ninguno con cinco abiertos y hasta dos con dos grandes) y los demás en esquinas y alas, los mejores tiradores primero en las esquinas.
- Cuando alguien entra, le toca decidir a uno de los defensores que tiene cerca: peso = cercanía (junto al aro 1,5-1,8; esquina contraria 1,3; ala de ese lado 1,1; esquina de ese lado 0,7; cabecera 0,5) · exp((protección del aro + ayuda − 130) / 60) · exp((62 − triple del que deja) / 30).
- Ayuda o se queda: logit = base de la acción + 0,9 · ventaja del que entra + (ayuda − 62) / 30 + (62 − triple del que deja) / 24 + órdenes de la defensa. Si no ayuda, el que entra acaba solo contra el suyo; si ayuda, el suyo se queda solo.
- Rotación y pase de más: tapa uno que no esté ya fuera de sitio y el pase va mejor al de al lado (`passNear`).
- El que recibe solo puede atacar al que llega tarde (0,36 + (66 − triple) / 60 + (entrada − 68) / 90, entre 0,02 y 0,6, con 56 o más de encaje de penetrar) y se repite la pregunta con los que tenga cerca: hasta dos veces más si queda tiempo de posesión.
- Porcentaje que se enseña: para el que se queda solo, lo que mete ese jugador de tres con ese hueco; en el tiro final, la probabilidad con la que se sortea (sin contar faltas ni tapones).
- El relato guarda además los sitios y las parejas (códigos 40-42, plays.ts `META`); `playframes.ts` lo convierte en viñetas para la pista.

### «Mi jugador»: decidir en la pista (mycourt.ts)

- Bloqueo y continuación, uno contra uno, triple en la esquina y última jugada van en dos pasos. Primero eliges lado (o tirar): a cada lado se ve quién puede ayudar, con su porcentaje, y a quién dejaría solo. Por tu mano buena entras mejor (±0,16 de logit).
- Quién ayuda: los mismos pesos que en los partidos (`helpNear`), por 1,3 si espera junto al aro de ese lado y por 0,28 si tiene que cruzar la zona.
- Ayuda o se queda: logit = 0,6 si le has ganado el paso (−0,7 si no) + (ayuda − 62) / 30 + (62 − triple del que deja) / 24.
- Segundo paso: acabar (peor si ayudan, sobre todo un buen protector del aro), sacarla al que han dejado solo, buscar a otro que sigue tapado o frenar y tirar. El pase vale la probabilidad de que llegue por la de que ese compañero la meta.
- Los compañeros y los rivales de la pista son los que han jugado ese partido, y la canasta y la asistencia cuentan en las estadísticas.

### Cargar el rebote en ataque (engine.ts, `Tactics.boards`)

- Ventaja en el tablero = media de rebote ofensivo de los cinco − media de rebote defensivo de los cinco rivales − 2.
- Cargar: +0,16 + 0,016 · ventaja (entre −12 y 12) de logit al rebote ofensivo; si lo coge el rival, +0,13 de opción de contraataque y +0,2 de acierto en esas contras. Volver: −0,06 de logit y casi sin contras del rival.
- Según el rival (por defecto, también la IA): se carga con más de 4 de ventaja y se vuelve con menos de −8; en los cuatro últimos minutos cuenta el marcador (perdiendo se carga antes) y los rivales que salen a la contra restan 1,5 cada uno.
- Medido en 1.000 partidos por tramo: con mucha desventaja en el rebote, cargar cuesta alrededor de 1 punto por partido; igualados, sale casi a la par; con ventaja, da alrededor de 1 punto.

### Consejos de ataque en directo (liveadvice.ts)

- Desde las 10 jugadas: atacar al que ya sufre (4 jugadas o más y 1,2 puntos por jugada), al que lleva 4 faltas (3 en la primera parte) o al fundido (menos del 50 %); dejar de atacar al elegido si no da (6 jugadas y 0,85 o menos); más al aro si el triple no entra y el de dos sí, o más triples al revés; más poste, más ritmo, cargar el rebote o dejar de hacerlo, soltar un sistema puesto a mano que no funciona (12 ataques y 0,85 o menos) y jugar para quien mete y tira poco. Arriba, el que más puntos puede dar.

### Contratos y vestuario

- Cedido a gusto (bond.ts): 0,6 · (minutos − 12) / 12 + 0,4 · (moral − 50) / 25, entre 0 y 1 y con 6 partidos o más. Para quedarse en el club donde juega pide hasta un 20 % menos y le importa hasta un 80 % menos bajar de nivel; a su club le pide hasta un 12 % más. Si acaba contrato, se le puede fichar para la temporada siguiente mientras está cedido; en verano, si nadie le ha renovado, suele firmar con ese club (IA) si está entre sus diez mejores y le puede pagar.
- Cambiar de club o quedar libre borra la petición de salida, la lista de transferibles y el enfado, y deja la moral en 65 como mínimo (disparador `player_move_t`, vale para cualquier camino).
- Salida pactada: sobre lo que cuesta rescindir, 50 % si ha pedido salir, 65 % con moral por debajo de 35, 75 % en la lista de transferibles y 80 % con moral por debajo de 45; un 10 % menos si en el mercado cobraría casi lo mismo. Regateando baja hasta otro 12 %. Poner en venta a quien no lo ha pedido le cuesta 6 de moral.

### Bandeja (newsview.ts)

- Solo presentación: cada mensaje guardado se enseña en corto y con su categoría (Selecciones, Entreno, Pasaporte, Afición, Finanzas…), y lo del mismo día de Forma, Premio, Renovación, altas y cesiones que acaban va en una línea. «más» enseña el mensaje entero.

## Versión 0.38

### Cada defensa contra cada ataque (counters.ts)

- Se mide la forma de los cinco que atacan en desviaciones típicas (0 = como la mayoría, ±2,2 como mucho): tiradores o interiores (media de los cuatro mejores de tres − media de los tres mejores cerca del aro), tiro tras bloqueo del que bota, interior que continúa, interior que se abre, pase de los demás, cuánto depende de uno y mejor jugador al poste. Es la forma, no el nivel: lo buenos que son ya cuenta en cada tiro.
- Cada sistema suma o resta al acierto (logit) por desviación. Zona 2-3: +0,09 contra tiradores. Zona 3-2: −0,072 contra tiradores y +0,036 si tienen poste. Zona 1-3-1: +0,054 si pasan bien y +0,042 contra tiradores. Cambios: +0,066 con buen poste y −0,048 contra el que tira tras bloqueo. Drop: +0,072 contra el que tira tras bloqueo y −0,06 contra el que continúa. Hedge: −0,066 y +0,054 si el interior se abre. Blitz: −0,066 si dependen de uno, +0,054 si pasan bien y +0,024 contra tiradores.
- Prioridad: cerrar la pintura, +0,078 contra tiradores (y −0,078 contra interiores); salir a los tiradores, al revés.
- Medido con partidos: según el rival, un mismo sistema se mueve unos ±2,3 a 4 puntos por 100 posesiones, y lo que predice la cuenta coincide con lo que pasa con una correlación de 0,7. La defensa recomendada quita de media 4,2 puntos por 100 (unos 3 por partido), y en algunos cruces hasta 10.
- Los números de la pantalla son puntos por partido frente a lo que tienes puesto: diferencia por 100 posesiones · 0,73 posesiones · 0,9 de prudencia (deftable.ts).

### Ritmo de la defensa (gameplan.ts, `LINE`)

- Replegar: −0,09 de pérdidas (logit), posesiones un 7 % más largas, 45 % menos de contraataques, 7 % menos de cansancio y 4 % menos de faltas.
- Media pista: lo normal.
- Toda la pista: +0,13 de pérdidas, posesiones un 8 % más cortas, 15 % más de contraataques, 13 % más de cansancio, 7 % más de faltas y mejores tiros cuando la rompen (+0,11 en el aro).

### Marcajes especiales (engine.ts, `MARKS`)

- Hasta dos a la vez, uno por rival. Lo que usa el balón y las jugadas que acaba quien los sufre: 2x1, 60 % y 36 %; 2x1 tras bloqueo, 90 % y 80 %; doblar en el poste, 100 % y 90 %; negar el balón, 50 % y 58 %; caja y uno, 50 % y 50 %; cargarle de contacto, 100 % y 95 %; flotar, 110 % y 120 %.
- El 2x1 tras bloqueo solo salta cuando usa un bloqueo, y doblar en el poste cuando recibe de espaldas: el resto del tiempo se defiende normal. La caja y uno pone a los otros cuatro en zona. El contacto baja el acierto y cansa, a cambio de más faltas.
- De media no ganan ni pierden: valen en su caso (un anotador muy por encima del resto, un base que vive del bloqueo, un poste dominante). Por eso cada opción enseña lo que se espera con ese rival.

### El plan de ataque (attackplan.ts)

- Un solo plan con tres piezas: por dónde (hacia dentro o abiertos), con quién (uno, o dos en un juego de dos) y contra quién. Se descartan las que chocan: abrirse para un interior que no tira, o ir hacia dentro con un exterior solo.
- Por dónde, en el motor: `logit = plan · (0,17 · forma de su defensa − 0,07 · forma de los tuyos)`. El plan va de −1 (abiertos, más triples) a 1 (jugar para los interiores, más pintura). La forma de su defensa es la defensa exterior de los cinco − (0,6 · mejor protector + 0,4 · defensa interior), frente a −11,3 ± 4: un equipo normal protege el aro unos 11 puntos mejor que la línea de tres.
- En la previa se añade lo que les han metido esta temporada de tres y de dos (rivalform.ts), con más peso cuantos más partidos lleven; en directo, lo que os entra hoy.
- Medido con partidos: abrirse o ir hacia dentro cambia ±3,2 a 3,5 puntos por 100 ataques según el rival.
- Con quién: lo bien que acaba para el nivel de sus compañeros + 7 · lo que lleva hoy, donde `hoy = (puntos por jugada − 1,05) · jugadas / (jugadas + 7)`, desde tres jugadas.
- Contra quién: 0,055 · (media de sus compañeros − su defensa del bloqueo) − 0,25, con 7 puntos de margen a los interiores; más si está cargado de faltas o fundido, y más o menos según lo que ya le hayáis sacado.
- No marear: un plan se respeta al menos 12 ataques. Se cambia antes si falta uno de los elegidos y el plan no está dando, y después solo si otro gana por más de 1 punto por 100 o el de ahora lleva 0,18 puntos por ataque menos que lo normal del equipo.

### Juego de dos y racha

- Con dos elegidos, en 6 de cada 10 jugadas de uno de los dos el bloqueo es entre ellos. Si se entienden (`(bloqueo directo del que bota + mejor de continuar o abrirse del otro − 138) / 20`), hasta +0,18 de logit.
- Mano caliente: cada canasta suma 0,8 (1,2 si es de tres) hasta 3; un fallo resta 1,1. Vale 0,045 de logit por punto y se enfría en los descansos.
- Insistir en un tiro que el rival defiende bien cuesta más que antes; hacerlo en el que defiende mal, menos.
- Pedir más triples a ciegas no da más puntos (−0,7 por partido contra un rival cualquiera): compensa contra quien los defiende mal.

### Avisos de acierto rival (liveadvice.ts)

- De tres: avisa con 3 dentro de 4 o 5, desde el 50 % con 6 a 8 intentos y desde el 47 % con más; si siguen, otra vez con 12 o más intentos y el 45 %. De dos: 75 % con 9 intentos o 62 % con 14.

### Finales igualados

- Se guardan los puntos y tiros de cada uno en los últimos 5 minutos con 5 puntos o menos de diferencia (`player_late`). La previa dice quién decide los suyos y quién los vuestros, con los de esta temporada y la pasada; sin datos, el de mejor mezcla de finales, creación y media, y lo dice como «lo normal es».

### Intercambios (transfers.ts)

- «Qué querrían»: se valora a cada uno de los tuyos como lo valora ese club (rendimiento, edad, contrato, puesto que le falta) y se enseñan los que cubren lo que pide solos, con dinero o de dos en dos. Todo lo que sale ya está comprobado: plantillas, cupos y sueldos.
- El dinero puede ir en las dos direcciones; de su caja, como mucho la mitad.
- Contrato nuevo al llegar: subir el sueldo lo acepta siempre. Bajarlo, hasta un 10 % + 5 % por temporada añadida (máximo 15 %) + 12 % si quería irse + 5 % si tu club le atrae más, y nunca por debajo de lo que pediría para firmar contigo desde cero.

### Dinero: crecer con los resultados y vivir de vender (market.ts)

- Tu presupuesto fijo sube cada verano, como poco, un 25 % de lo que le falta para el presupuesto medio de los clubes de tu puesto (el tuyo, el de arriba y el de abajo, ordenados por presupuesto). Solo hacia arriba. Antes un club que peleaba por el título podía seguir cobrando como uno de media tabla.
- «Lo que sueles vender» = (ventas − compras) por temporada, de media en las tres últimas contando la de ahora, y como mucho el 35 % de lo que vale la plantilla. No se suma a la previsión: sirve para distinguir lo normal en tu club (en blanco) de un problema de verdad (en rojo).
- Con quién cubrirlo: de uno a tres jugadores con contrato que tapan lo que falta con el 85 % de su valor más el sueldo que te ahorras, perdiendo la menor calidad posible (cada 5 puntos de media valen el doble).

### Inversores y eventos (investors.ts)

- Todo inventado. Probabilidad de que aparezca un inversor, una vez por temporada: 12 % + 0,35 · (% de victorias − 0,5) + 0,12 · (reputación − 60) / 30 + 0,06 · (afición − 50) / 50 + 5 % si juegas la EuroLeague o NBA Europe + 8 % si ganaste un título el año pasado, entre 5 % y 45 %.
- Pone en la caja entre el 30 % y el 60 % del presupuesto fijo y lo sube entre un 15 % y un 30 % al año. Uno de cada cinco es grande: 60-100 % y 50-90 %.
- Pide un objetivo en tres temporadas según cómo vayas (subir, playoffs, EuroLeague, final o título) y que siga tu mejor jugador con contrato. Si cumples, la subida se queda. Si no, se la lleva. Si vendes, cambias o cedes a ese jugador, se va ya y recupera lo que puso.
- Eventos: hasta tres por temporada, con un 8 % por partido y al menos cinco partidos entre uno y otro. Reto (1,2 % del presupuesto seguro, o 5 % si ganas 2 a 5 de los cinco próximos, según tus victorias), amistoso (3-5 %, +30 % de cansancio a todos y un 12 % de que alguien se lesione 2-4 partidos) y nombre del pabellón (3,5 % al año durante cinco temporadas, −5 de afición).
- Otros clubes: uno de cada diez veranos entra un grupo inversor en uno de la ACB con menos de 25 M€ (+30 % de presupuesto).

### Draft y jugadores

- Puesto del draft real de cada jugador (`src/data/draft.ts`, de Basketball-Reference, consultado el 26-12-2026). «Sin elegir» = se presentó y nadie le eligió. Los que pasan por el draft del juego llevan el suyo.
- Kassius Robertson pasa de Andorra al Bilbao Basket en partidas que estén en 2026-27 (rescisión oficial del 26-12-2026; el destino, indicado por el usuario).
- James Nnaji: datos reales y media estimada. En la realidad juega en la universidad de George Mason, que no está en el juego; aquí sale libre.

## Versión 0.39

### De dónde salen los datos (a 26-12-2026)

- Liga Endesa: Rincón del SuperManager (13 jornadas). EuroLeague y EuroCup: euroleaguebasketball.com. Champions League: championsleague.basketball. Primera FEB y Liga U: feb.es. NCAA: ESPN.
- Las tablas de estadísticas no van en el proyecto: son de sus webs. Aquí solo está el resultado de las cuentas (`data/review039.ts`): media, cuánto cambia y nivel en cada aspecto.

### Media nueva

- Rendimiento de cada uno: 0,6 · valoración por partido + 0,4 · valoración por 30 minutos. En la Champions League se resta medio punto por partido, porque su valoración no descuenta tapones recibidos ni faltas.
- A los pívots y ala-pívots se les descuenta lo que la valoración les regala frente a los de fuera, medido en cada liga (pívot: ACB 2,4; EuroLeague 3,4; EuroCup 4,0; Primera FEB 3,2. Ala-pívot: de 0,2 a 1,3).
- El rendimiento se pasa a media por puesto dentro de su liga: el n.º 20 en rendimiento recibe la media del n.º 20 del juego (con 80 minutos o más, y suavizado). Así el nivel de cada liga no sube ni baja.
- Quien juega en dos competiciones: la media de las dos, según los minutos.
- Media nueva = media que tenía + peso · (la de su rendimiento − la que tenía), con peso = minutos ÷ (minutos + 220), como mucho 0,65, y un cambio máximo de ±5.
- No se tocan las medias que indicaste tú: Joksimovic, Nogués, Sergi García, Killian Hayes y los agentes libres añadidos a petición.
- Jugadores nuevos: lo normal en su liga para los minutos que juega (ACB 57,9 + 0,52 por minuto; EuroLeague 58,8 + 0,77; EuroCup 51,1 + 0,77; Primera FEB 50,4 + 0,31), mezclado con su rendimiento. La Champions League usa la recta de la EuroCup menos 2.
- Potencial: cambia lo mismo que la media (el 80 % hasta los 22 años) y nunca queda por debajo de ella.

### Nivel en cada aspecto

- Puntos, rebotes, asistencias, robos, tapones, triples y libres por 36 minutos, llevados a la NBA y comparados con la NBA (la misma curva de `worldscale.ts`). Triples y libres se acercan a lo normal si ha tirado poco.
- Cuánto vale cada número fuera de la NBA (puntos / rebotes / asistencias / robos / tapones / triples): EuroLeague 0,80 / 0,88 / 0,85 / 0,85 / 0,80 / 0,96; ACB 0,77 / 0,87 / 0,83 / 0,83 / 0,77 / 0,955; EuroCup 0,74 / 0,85 / 0,80 / 0,80 / 0,74 / 0,95; Champions League 0,70 / 0,83 / 0,78 / 0,78 / 0,70 / 0,94; NCAA 0,62 / 0,77 / 0,70 / 0,70 / 0,62 / 0,93; Primera FEB 0,60 / 0,76 / 0,70 / 0,70 / 0,60 / 0,915; Liga U 0,48 / 0,67 / 0,58 / 0,56 / 0,48 / 0,90. Son estimaciones.
- Antes solo 53 jugadores de la ACB tenían perfil con estadísticas; ahora, todos los que han jugado.

### Universidad y Liga U

- NCAA: la fórmula de la 0.32 con los números de ahora; como mucho ±5 sobre lo que tenían. Se mantiene el suelo de los que salen en las previsiones del draft.
- Liga U: media = 44 + 0,55 · valoración por partido (menos si ha jugado menos de 90 minutos en total). Potencial = media + 2,5 por año por debajo de 21 (mínimo 6) + 0,25 · valoración. Con 16 años o menos, el cambio sobre lo que tenían es del 60 %.
- De los canteranos solo se guardan nombre, club, año de nacimiento, país y altura. No se añade a nadie menor de 17 años que no estuviera ya. El puesto no lo da la fuente: se estima por altura y números.

### Partidas

- Partida nueva: todo entra antes de la escala mundial de atributos, que usa el perfil nuevo.
- Partida que sigue en 2026-27: cada media se mueve lo mismo que en los datos (no se pisa lo que haya evolucionado) y los atributos se acercan a sus números. A tu club no se le quita ni se le mete a nadie; si un fichaje real era para tu club, sale como agente libre.
- Más allá de 2026-27 no se toca nada. Con tus propias plantillas (JSON), tampoco.

### Comprobación

- Liga ACB simulada entera (306 partidos): 91,7 puntos por equipo y partido (antes 87,9; en la realidad, 92,1), 18,1 asistencias (18,5 en la realidad) y 2,3 tapones (2,7). Arriba quedan Real Madrid, Barça, Valencia y Baskonia.
- Media de la liga: ACB 66,6 (antes 66,3) y Primera FEB 55,5 (igual).

## Versión 0.40

El partido en 3D se retiró en la 0.41. No cambiaba ningún resultado.

## Versión 0.41

### El ayudante durante el partido

- Si le dejas el ataque o la defensa, los repasa al empezar cada cuarto, en los tiempos muertos y, desde la 0.41, también al bajar de 5:00 en cada cuarto.
- En el ataque cuenta lo que lleva cada uno, los puntos por jugada que sacáis al atacar a cada rival (desde 4 jugadas) y si hoy entra más de fuera o de dentro.
- Medido con partidos de la ACB con las mismas plantillas: sin ayudante, +0,6 puntos de margen medio; como en la 0.40, +2,6 (1.836 partidos); con el repaso a mitad de cuarto, +3,5 (3.672 partidos, error ±0,2). Los rivales siguen repasando como antes.
- Las propuestas que paraban el partido y los dos modos de verlo se retiraron en la 0.42.

### Renovar

- Si el sueldo nuevo no pasa del actual, cabe siempre. Si sube, el tope es el presupuesto más un 2 %, y el mensaje dice hasta cuánto puedes llegar.

### Caras de cubos (`src/ui/blockface.ts`)

- Solo para jugadores inventados; siempre la misma para el mismo jugador. 22 peinados, 11 barbas, 15 tonos de piel, 10 colores de pelo, 5 bocas, 4 narices, 4 cejas, cinta (14 %), mechas (9 %, hasta los 31), pendiente (10 %), pecas y gafas.
- Canas desde los 31 años (11 % más por año, hasta el 80 %); entradas o calvicie desde los 28 (4,5 % más por año, hasta el 32 %). Barba: 4 % hasta los 18, 20 % a los 19-20, 45 % a los 21-23 y 68 % después.

### Datos

- Ismaila Diagne (63, potencial 75, libre: su universidad no está en el juego), Shannon Evans (71, Burgos), Nelson Weidemann (64, Lleida) y Amida Brimah (60, Granada). Las medias las estima el juego. Los tres últimos solo entran en partidas que sigan en 2026-27; Diagne, en todas, con los años que toquen.
- Los universitarios de fuera de EE. UU. que el juego tenía como estadounidenses se corrigen en cualquier temporada (los datos son los de la 0.39).

## Versión 0.42

- Directo: el de la 0.39. La jugada anterior a una parada pasa igual de deprisa que las demás (25 ms), así que el mensaje sale nada más pararse. Cada aviso (jugador en racha, faltas, triples) para el partido una vez; los parciales, siempre.
- Cesiones: la competición europea de un club sale de sus partidos de esta temporada (EuroLeague, EuroCup, Champions League o NBA Europe). «Eliminado»: no le quedan partidos y ya no puede volver a jugarla (perdió su eliminatoria, no pasó de la fase de grupos o hay otro campeón).

## Versión 0.43

### Entrenadores (coaches.ts)

- Cinco valores de 0 a 99: ataque, defensa, partido, desarrollo y vestuario. Media = 0,27 × ataque + 0,27 × defensa + 0,18 × partido + 0,14 × desarrollo + 0,14 × vestuario. Los de los entrenadores reales son una estimación; el nombre, la edad y el club salen de las fuentes de `src/data/coaches043.ts`.
- En la pista: 0,0011 de logit por punto de ataque propio menos defensa del rival en cada tiro. «Partido» reduce el error al elegir la defensa y el ataque. «Desarrollo» hace de nivel del segundo entrenador: 3 + (valor − 80) / 9, más 0,25 por cada uno de la cantera. «Vestuario» mueve la moral cada seis días: (valor − 74) / 12, entre −2 y +2.
- Nivel normal de un club: 45 + 0,43 × reputación (NBA 84, NCAA 80, G League 68). Sueldo en Europa: 30.000 € × e^(0,1 × (media − 58)). El 3 % del presupuesto base ya va en los gastos fijos; se paga o se ahorra la diferencia.
- Viene a tu club si no le queda pequeño: hasta 11 puntos por encima del nivel del club si está libre y 6 si tiene equipo, y solo desde clubes menores. Cesar al tuyo cuesta el 60 % de lo que le queda de contrato.
- Ceses en temporada, desde 8 partidos: si va un 28 % de la tabla por debajo de lo esperado, o un 12 % y ha perdido 4 o más de los 10 últimos contra equipos peores (media de sus 8 mejores, 0,7 puntos menos). Probabilidad cada seis días: 5 % (NBA 1,2 %) × lo que le falta / 0,3 × (0,7 + 0,35 × derrotas que no tocaban) × (1 − excusa).
- Excusa (hasta 0,85): 0,2 por cada baja entre sus 8 mejores + 1,3 × lo que sus jugadores rinden por debajo de su nivel a partir de 0,35 desviaciones (hasta 0,75). Si fallan los jugadores, el club corta antes a uno que al entrenador. Al tuyo no lo echa nadie por ti: la directiva avisa una vez por temporada.
- En verano, según contrato y resultados.
- Cantera: hasta 3, de 40 años o menos y 70 de media o menos. Cada verano cubren el 30 % de lo que les falta para su techo, más 0,6 % por punto de desarrollo del principal por encima de 74.

### Memoria de los entrenadores (memory.ts)

- Cuentan los cuatro últimos cruces de esta temporada y la anterior. Peso de cada uno: (0,35 + (partido − 60) / 75, entre 0,2 y 0,85) × 1,5 si es la misma eliminatoria, 0,8 si es de esta temporada y 0,35 si es de la anterior; × 0,35 si el entrenador llegó después.
- Con ese peso se suman a la previa los minutos, las jugadas y los tiros de cada rival, y se vuelve a elegir defensa y ataque. Un tirador sube o baja como mucho 4 puntos a sus ojos.
- Lo estudiado: a quien más se la jugó le entra peor (0,05 de logit × peso × lo que pasa de la media) y a los demás, mejor; lo mismo con los triples si fueron más o menos del 38 % de los tiros. Medido con 1.800 partidos por caso: el que se acuerda gana unas décimas si repites el plan y pierde más de medio punto si lo cambias.

### Rivalidades y público (rivalry.ts)

- Calor = nivel de siempre (1 a 3) + lo ganado en la partida: eliminatoria 0,55, final 1, +0,35 si llega al último partido; final apretado 0,15; fichaje de un 70 o más 0,35 (0,7 con cláusula). Baja un 30 % cada verano. Nivel 1 desde 0,95, 2 desde 1,8 y 3 desde 2,8.
- Demanda de entradas: la de antes + 0,12 × (reputación del rival − 66) / 30 + 0,12 × racha de los 5 últimos + 0,07 / 0,16 / 0,26 por rivalidad. En eliminatorias, +0,25 en el público (la taquilla ya lo contaba).
- Empuje en casa (logit, entre −0,035 y +0,055): 0,03 × (afición − 50) / 50 + 0,05 × (ocupación − 0,55) + 0,006 × nivel de rivalidad.
- Ganar un derbi: +0,8 de afición y +1 de moral por nivel; perderlo, −0,6 y −1 como mínimo.

### Trampas (engine.ts, TRAP)

- A media pista se hace en la mitad de las posesiones y a toda la pista en el 68 %. Robo del 9 % de base (0,06 de logit por punto de ventaja de los dos que saltan sobre los que suben el balón). Si la superan, el ataque juega con uno más (40-46 % de las veces). Por cruces, el margen va de +2,9 puntos contra los que peor la sacan a −2,3 contra los mejores.

### Notas

- La nota de un partido normal pasa de 6,0 a 6,6. En una partida real: media de 5,97 a 6,67 y notas de 7,5 o más del 8 % al 21 %. Colores: 8, 7,1, 6,1 y 5,2.

### G League

- Corregido: desde la segunda temporada se programaba en julio y agosto, así que no tenía ni resultados ni estadísticas hasta el final. Ahora va de noviembre a finales de marzo, y en las partidas empezadas se reprograma al abrirlas.
- Contratos dobles: hasta 3 por club. Cada semana los clubes de la NBA bajan a los de 24 años o menos que no están entre los diez primeros, juegan menos de 9 minutos y tienen 3 puntos o más por crecer; suben cuando faltan jugadores o ya están entre los nueve mejores. Se guarda su sueldo de la NBA.

### Reparto de tiros

- El tope de una estrella muy superior a sus compañeros baja (la diferencia cuenta hasta 11 puntos, antes 30). En la Primera FEB, los partidos de 40 puntos o más pasan de 17 a 6 por temporada en una partida avanzada; en la ACB no cambia la media.

