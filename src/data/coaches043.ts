/**
 * v0.43: entrenadores principales reales (a 2-1-2027). Los nombres salen de las fuentes de abajo; la media y sus cinco
 * apartados son una estimación del juego (ninguna fuente los da). Los clubes que no están aquí llevan un entrenador con el
 * nombre inventado, marcado como tal en su ficha.
 *
 * Cada fila: club | nombre | país | año de nacimiento (vacío = sin dato) | media | ajustes ataque,defensa,desarrollo,partido,vestuario | fuente | nota
 */
export const COACH_SOURCES: Record<string, string> = {
  acb: 'acb.com y Wikipedia, «2026–27 ACB season» (28-12-2026)',
  barca: 'FC Barcelona (1-1-2027): Galbiati sustituye a Sekulić, hasta junio de 2029',
  feb: 'Gigantes del Basket y Zona de Básquet (8-2026)',
  gra: 'EFE (10-12-2026): sustituye a Arturo Ruiz, hasta 2028',
  nba: 'Wikipedia, «List of current NBA head coaches» (21-12-2026)',
  ncaa: 'Wikipedia, «List of current NCAA Division I men’s basketball coaches» (14-12-2026)',
  el: 'Wikipedia, «List of 2026–27 EuroLeague transactions» (28-12-2026)',
  ec: 'Taking the Charge y Two-Way Hoops, guías de la EuroCup 2026-27',
  fr: 'MaxiBasket y BeBasket (11/12-2026)',
  it: 'Pianeta Basket (6-2026) y Two-Way Hoops (9-2026)',
  de: 'Two-Way Hoops y homeofbasket.de, guías de la BBL 2026-27 (9-2026)',
  tr: 'Wikipedia, «2026–27 Basketbol Süper Ligi» (28-12-2026)',
  gr: 'Sport24, guía de la GBL 2026-27 (10-2026)',
  bur: 'Indicación del usuario (2-1-2027)',
  fis: 'Gigantes del Basket (2-1-2027) y acb.com',
  ham: 'easyCredit BBL (12-2026)',
  old: 'Wikipedia, temporada 2025-26: sin confirmar que siga en 2026-27',
  libre: 'Wikipedia y prensa (2026): dejó su último banquillo y no consta otro en las fuentes consultadas',
};

const ROWS = `RMA|Pedro Martínez|ES|1961|91|4,-1,2,3,-2|acb|1.103 partidos en la ACB antes de la 2026-27
FCB|Paolo Galbiati|IT|1984|80|2,0,4,-1,2|barca|Campeón de Copa en 2026 con el Baskonia
VBC|Xavi Albert|ES|1987|77|4,-1,3,-2,1|acb|
UNI|Txus Vidorreta|ES|1967|84|1,1,-3,4,1|acb|741 partidos en la ACB antes de la 2026-27
BAS|Velimir Perasović|HR|1965|82|0,2,-2,1,-1|acb|
CAN|Jaka Laković|SI|1978|81|3,-2,2,0,2|acb|
MUR|Sito Alonso|ES|1975|82|-1,4,1,1,-1|acb|550 partidos en la ACB antes de la 2026-27
JOV|Dani Miret|ES||79|2,0,4,0,1|acb|
BLB|Jaume Ponsarnau|ES|1971|79|0,1,2,0,4|acb|516 partidos en la ACB antes de la 2026-27
ZAR|Gonzalo García de Vitoria|ES||73|1,0,3,-1,1|acb|
BRE|Luis Casimiro|ES|1960|79|1,-1,-1,2,3|acb|816 partidos en la ACB antes de la 2026-27
ILE|Gerard Encuentra|ES|1990|74|2,0,4,-1,2|acb|
GIR|Moncho Fernández|ES|1969|77|3,-2,2,0,3|acb|501 partidos en la ACB antes de la 2026-27
AND|Paco Vázquez|ES||73|0,1,0,1,2|acb|
MAN|Diego Ocampo|ES|1976|78|2,-1,5,-1,2|acb|
BUR|Veljko Mršić|HR|1971|77|0,2,2,0,2|bur|El club busca sustituto para Fisac: Mršić, por indicación del usuario, sin confirmar
COR|Carles Marco|ES|1974|74|1,0,1,0,2|acb|
OBR|Diego Epifanio|ES|1978|75|1,1,2,1,2|acb|
GCA|Bruno Savignani|BR|1982|73|2,-1,2,0,1|feb|
GRA|Luis Guil|ES||73|0,2,1,2,0|gra|
EST|Toni Ten|ES||72|1,0,3,0,1|feb|
PAL|Natxo Lezkano|ES|1966|73|0,2,1,2,0|feb|
FUE|Iñaki Martín|ES||69|0,1,2,0,1|feb|
OVI|Javi Rodríguez|ES||73|1,1,3,1,3|feb|
GBC|Sergio García|ES||68|0,1,2,0,1|feb|
MEN|Javier Zamora|ES||69|1,0,1,1,1|feb|
TIZ|Denís Pombar|ES||67|1,0,3,0,1|feb|
OUR|Moncho López|ES|1969|72|1,1,2,1,1|feb|
ALI|Pedro Rivero|ES||69|0,1,1,1,1|feb|
CTB|Lolo Encinas|ES||67|0,1,1,1,1|feb|
ZAM|Saulo Hernández|ES||68|1,0,1,1,2|feb|
PMB|Íñigo Núñez|ES||65|0,1,2,0,1|feb|
FIB|Alex Formento|ES||64|1,0,3,-1,1|feb|
COT|Gonzalo Rodríguez|ES||66|1,0,2,0,2|feb|
C87|Juani Díez|ES||66|1,0,2,0,1|feb|
ALB|David Varela|ES||67|0,1,2,0,2|feb|
OLY|Georgios Bartzokas|GR|1965|92|3,2,0,1,1|gr|Campeón de la EuroLeague en 2026
PAO|Željko Obradović|RS|1960|92|0,3,-1,4,-1|el|
FEN|Šarūnas Jasikevičius|LT|1976|92|3,2,1,2,-2|tr|Campeón de la EuroLeague en 2025
EFS|Pablo Laso|ES|1967|89|3,-1,1,1,3|tr|
ZAL|Darius Songaila|LT|1978|78|0,2,2,0,1|el|
PAR|Joan Peñarroya|ES|1969|82|4,-3,1,0,1|el|
CZV|Ibon Navarro|ES|1976|86|1,2,2,3,2|el|Siete títulos con el Unicaja
MTA|Oded Kattash|IL|1974|83|2,0,0,1,1|el|
VIR|Álex Mumbrú|ES|1979|82|1,0,1,1,3|el|
MIL|Luca Banchi|IT|1965|85|2,1,0,2,1|el|
BAY|Anton Gavel|SK|1984|82|1,2,3,0,2|el|Entrenador del año en Alemania en 2026
PAB|Maxime Lefèvre|FR|1987|77|2,0,4,-2,1|el|
HTA|Sergio Scariolo|IT|1961|89|2,1,-1,4,0|el|
DUB|Xavi Pascual|ES|1972|88|2,3,-1,2,-1|el|
ASV|Tony Parker|FR|1982|73|2,-2,1,-2,5|el|
BJK|Dušan Alimpijević|RS|1986|84|0,3,1,1,2|el|
CHO|Fabrice Lefrançois|FR||72|1,1,2,0,1|fr|
NAN|Julien Mahé|FR||74|1,1,2,0,1|fr|
LEM|Guillaume Vizade|FR||74|1,1,2,0,1|fr|
SIG|Janis Gailītis|LV|1985|74|1,1,1,1,1|fr|
DIJ|Vincent Dumestre|FR||71|0,1,2,0,1|fr|
JLB|Frédéric Fauthoux|FR|1972|80|2,1,3,1,2|fr|Campeón de la EuroCup en 2026
LIM|Arnaud Tessier|FR||68|0,1,2,0,1|fr|
BCM|Jean-Christophe Prat|FR||71|1,0,1,1,1|fr|
SQB|Raphaël Pascual|FR||67|1,0,2,0,1|fr|
ELC|Elric Delord|FR||73|1,0,1,1,1|fr|
SLU|Sylvain Lautié|FR||70|0,1,1,1,1|fr|
TRE|Alessandro Rossi|IT||73|1,0,3,0,1|it|
VEN|Neven Spahija|HR|1962|80|0,2,-1,2,0|it|
BRS|Matteo Cotelli|IT||75|1,1,1,1,1|ec|En la realidad dirige a la Maxima Roma, que ocupa la plaza del Brescia
DER|Mario Fioretti|IT||75|1,1,1,1,1|it|
REG|Dimitrios Priftis|GR|1968|79|0,2,1,1,1|it|Entrenador del año en Italia en 2026
TRI|Francesco Taccetti|IT||70|1,0,2,0,1|it|
NAP|Jasmin Repeša|HR|1961|79|1,1,0,1,-2|it|
TRV|Marcelo Nicola|IT|1971|70|1,0,2,0,1|it|
VAR|Ioannis Kastritis|GR||73|1,1,2,0,1|it|
SCA|Piero Bucchi|IT|1958|73|0,1,0,2,1|it|
ULM|Ty Harrelson|US||76|2,0,4,0,1|ec|
CHE|Rodrigo Pastore|AR|1972|78|1,2,1,1,3|ec|
BMB|Jesús Ramírez|ES||76|2,0,3,0,1|de|
LUD|Carlos Durán Ortega|ES||71|1,0,2,0,1|de|
VEC|Christian Held|DE||72|1,0,3,0,1|de|
HAM|Benka Barloschky|DE||72|1,1,3,0,2|ham|
ROS|Przemysław Frasunkiewicz|PL|1979|73|0,2,1,1,1|ec|
FRK|Klaus Perwas|DE||70|0,1,2,0,2|ec|
BER|Pedro Calles|ES|1983|79|0,3,3,0,1|old|
BAH|Aleksandar Đorđević|RS|1967|82|2,0,-1,2,1|tr|
TTA|Erdem Can|TR|1980|80|1,1,1,1,1|tr|
GAL|Manuchar Markoishvili|GE|1986|73|1,0,1,-1,3|tr|
TOF|Massimo Cancellieri|IT||76|1,1,1,1,1|tr|
KSK|Nenad Marković|BA|1968|75|1,1,0,1,1|tr|
BSP|Roger Grimau|ES|1978|73|1,1,1,-1,2|tr|
PET|Orhun Ene|TR|1967|74|1,0,1,1,1|tr|
ESE|Ufuk Sarıca|TR|1972|77|1,1,0,1,1|tr|
AEK|Dragan Šakota|RS|1952|81|1,1,-1,2,2|gr|Mejor entrenador de la Champions en 2026
PER|Vassilis Xanthopoulos|GR|1984|72|0,1,1,0,2|gr|
PAK|Andrea Trinchieri|IT|1968|84|3,0,1,2,-1|gr|
ARS|Vassilis Spanoulis|GR|1982|84|2,1,1,0,2|gr|
PRO|Georgios Vovoras|GR|1977|71|0,1,2,0,1|gr|
KOL|Aris Lykogiannis|GR|1969|69|0,1,1,1,1|gr|
MRS|Ilias Papatheodorou|GR|1975|72|0,1,1,1,1|gr|
KAR|Nikos Papanikolopoulos|GR||69|0,1,1,0,2|gr|
HJE|Saša Obradović|RS|1969|82|0,3,-1,1,-2|ec|
LIE|Nenad Čanak|RS|1976|75|0,2,1,1,1|ec|
CED|Zvezdan Mitrović|ME|1970|80|0,3,0,1,-1|ec|
BUD|Andrej Žakelj|SI||76|1,1,1,1,1|ec|
SLA|Danny Franco|ES|1973|74|1,0,2,0,1|ec|
BAL|Bogdan Karaičić|RS||72|0,1,1,1,1|ec|
CLU|Mihai Silvășan|RO|1985|76|1,1,1,1,2|ec|
LON|Tautvydas Sabonis|LT|1992|72|1,0,2,-1,2|ec|
RYT|Giedrius Žibėnas|LT||78|2,0,2,1,0|old|Campeón de la Champions en 2026
ATL|Quin Snyder|US|1966|86|3,-1,2,1,0|nba|504-399 en la NBA
BOS|Joe Mazzulla|US|1988|91|3,1,2,1,1|nba|238-90 en la NBA; campeón en 2024
BKN|Jordi Fernández|ES|1982|82|0,1,5,0,2|nba|46-118 en la NBA
CHA|Charles Lee|US|1984|82|2,0,3,0,2|nba|63-101 en la NBA
CHI|Tiago Splitter|BR|1985|81|1,0,3,0,2|nba|42-39 en la NBA
CLE|Kenny Atkinson|US|1967|88|4,0,4,0,1|nba|234-238 en la NBA
DAL|Dusty May|US|1976|82|2,0,3,0,1|nba|Llega de la universidad de Míchigan
DEN|David Adelman|US|1981|84|3,-1,1,0,1|nba|57-28 en la NBA
DET|J. B. Bickerstaff|US|1979|87|-1,4,2,0,3|nba|359-350 en la NBA
GSW|Steve Kerr|US|1965|91|4,0,0,1,3|nba|604-353 en la NBA; cuatro anillos
HOU|Ime Udoka|US|1977|88|-2,5,2,1,0|nba|196-132 en la NBA
IND|Rick Carlisle|US|1959|91|4,-1,1,3,0|nba|1.012-923 en la NBA; campeón en 2011
LAC|Tyronn Lue|US|1977|89|2,0,-2,5,3|nba|404-289 en la NBA; campeón en 2016
LAL|JJ Redick|US|1984|85|2,0,0,1,0|nba|103-61 en la NBA
MEM|Tuomas Iisalo|FI|1982|83|3,0,2,0,-1|nba|29-62 en la NBA
MIA|Erik Spoelstra|US|1970|95|1,3,2,3,1|nba|830-611 en la NBA; dos anillos
MKE|Taylor Jenkins|US|1984|86|1,1,3,0,1|nba|250-214 en la NBA
MIN|Chris Finch|US|1969|87|2,2,1,0,1|nba|258-193 en la NBA
NOP|Jamahl Mosley|US|1978|83|-3,4,2,0,3|nba|189-221 en la NBA
NYK|Mike Brown|US|1970|90|1,2,0,1,2|nba|507-333 en la NBA; campeón en 2026
OKC|Mark Daigneault|US|1985|94|1,4,3,2,2|nba|275-207 en la NBA; campeón en 2025
ORL|Sean Sweeney|US||81|-1,3,2,0,0|nba|Primer banquillo en la NBA
PHI|Nick Nurse|US|1967|87|1,2,1,2,-1|nba|343-293 en la NBA; campeón en 2019
PHX|Jordan Ott|US||83|1,2,3,0,2|nba|45-37 en la NBA
POR|Micah Nori|US||81|1,1,1,0,2|nba|Primer banquillo en la NBA
SAC|Doug Christie|US|1970|77|-1,1,0,-2,3|nba|49-84 en la NBA
SPU|Mitch Johnson|US|1986|86|1,1,3,0,2|nba|94-65 en la NBA
TOR|Darko Rajaković|RS|1979|84|2,1,4,0,2|nba|101-145 en la NBA
UTA|Will Hardy|US|1988|84|3,-2,4,0,2|nba|107-221 en la NBA
WAS|Adam Caporn|AU|1982|78|0,1,3,-1,1|nba|Interino desde el 28-11-2026
DUK|Jon Scheyer|US|1987|85|1,2,4,0,2|ncaa|
UNC|Michael Malone|US|1971|88|2,0,1,1,0|ncaa|Campeón de la NBA en 2023
KEN|Mark Pope|US|1972|82|4,-2,2,0,2|ncaa|
KAN|Bill Self|US|1962|88|1,2,1,2,0|ncaa|
UCO|Dan Hurley|US|1973|89|3,2,2,1,0|ncaa|
GON|Mark Few|US|1962|88|3,-1,3,0,2|ncaa|
UHO|Kelvin Sampson|US|1955|89|-2,5,3,1,1|ncaa|
MSU|Tom Izzo|US|1955|87|0,2,2,1,3|ncaa|
PUR|Matt Painter|US|1970|86|3,0,3,0,2|ncaa|
ARI|Tommy Lloyd|US|1974|86|3,0,3,0,1|ncaa|
ILL|Brad Underwood|US|1963|84|2,0,2,0,0|ncaa|
BYU|Kevin Young|US|1981|82|3,-1,3,0,1|ncaa|
ARK|John Calipari|US|1959|85|0,1,4,-1,2|ncaa|
ALA|Nate Oats|US|1974|85|4,-2,2,0,1|ncaa|
USC|Eric Musselman|US|1964|82|1,1,1,1,0|ncaa|
UCL|Mick Cronin|US|1971|83|-1,4,1,0,-2|ncaa|
UTH|Alex Jensen|US|1976|78|1,1,3,0,1|ncaa|
DAV|Matt McKillop|US||75|1,0,2,0,1|ncaa|
FLA|Todd Golden|US|1985|85|2,2,2,0,1|ncaa|
LSU|Will Wade|US|1982|80|2,0,1,0,0|ncaa|
VAN|Mark Byington|US|1976|80|2,0,2,0,1|ncaa|
UVA|Ryan Odom|US|1974|81|1,1,2,1,1|ncaa|
SJU|Rick Pitino|US|1952|87|1,3,1,2,-1|ncaa|
TTU|Grant McCasland|US|1977|83|1,3,2,0,1|ncaa|
TNV|Rick Barnes|US|1954|85|-1,4,2,0,1|ncaa|
MIF|Jai Lucas|US|1988|77|1,1,3,-1,2|ncaa|
USU|Ben Jacobson|US||77|0,2,1,1,1|ncaa|
LOU|Pat Kelsey|US|1975|81|3,-1,2,0,2|ncaa|
TEX|Sean Miller|US|1968|83|1,2,1,1,0|ncaa|
VIL|Kevin Willard|US|1975|81|0,2,1,1,0|ncaa|
IN2|Darian DeVries|US|1975|80|2,0,2,0,1|ncaa|`;

export interface CoachSeed { club: string; name: string; nat: string; birth: number | null; ovr: number; d: number[]; src: string; note: string }
const parse = (t: string): CoachSeed[] => t.split('\n').map((l) => {
  const [club, name, nat, birth, ovr, d, src, note] = l.split('|') as string[];
  return { club: club!, name: name!, nat: nat!, birth: birth ? Number(birth) : null, ovr: Number(ovr), d: d!.split(',').map(Number), src: src!, note: note ?? '' };
});
export const REAL_COACHES: CoachSeed[] = parse(ROWS);
/** Sin equipo a 2-1-2027, según las mismas fuentes. */
export const FREE_COACHES: CoachSeed[] = parse(`|Porfi Fisac|ES|1965|78|-1,3,1,1,1|fis|Destituido en el Burgos el 2-1-2027; 460 partidos en la ACB antes de esta temporada
|Aleksander Sekulić|SI|1978|80|2,0,2,0,0|barca|Destituido en el Barça el 31-12-2026
|Ergin Ataman|TR|1966|90|3,-1,-3,4,1|libre|Dejó el Panathinaikos en junio de 2026
|Dimitrios Itoudis|GR|1970|87|1,2,-1,2,-1|libre|Dejó el Hapoel Tel Aviv en diciembre de 2026
|Ettore Messina|IT|1959|86|0,3,-2,3,-3|libre|Dejó el Olimpia Milano en noviembre de 2025
|Gianmarco Pozzecco|IT|1972|77|2,-2,0,-2,5|libre|Dejó el Galatasaray en octubre de 2026
|Giuseppe Poeta|IT|1985|78|1,0,2,-1,3|libre|Dejó el Olimpia Milano en noviembre de 2026
|Nenad Jakovljević|RS||77|0,2,1,0,1|libre|Dejó la Virtus Bolonia en junio de 2026
|Žan Tabak|HR|1970|77|0,2,1,0,1|libre|Dejó el Andorra en diciembre de 2026
|Tomas Masiulis|LT||75|0,1,2,0,1|libre|Dejó el Žalgiris en diciembre de 2026
|Arturo Ruiz|ES||67|1,0,2,0,1|libre|Dejó el Granada en diciembre de 2026
|Selçuk Ernak|TR||73|0,1,1,1,1|libre|Dejó el Trabzonspor en noviembre de 2026
|Ahmet Kandemir|TR||70|0,1,1,0,1|libre|Dejó el Karşıyaka en julio de 2026`);
