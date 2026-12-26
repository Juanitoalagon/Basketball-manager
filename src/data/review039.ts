/**
 * v0.39: revisión de medias y atributos con lo que lleva cada uno esta temporada (2026-27), a 26-12-2026.
 *
 * Aquí NO van las estadísticas de nadie (las tablas son de sus webs): solo el resultado de las cuentas de FORMULAS.md
 * («Versión 0.39»). Fuentes consultadas: Rincón del SuperManager (Liga Endesa, 13 jornadas), euroleaguebasketball.com
 * (EuroLeague y EuroCup), championsleague.basketball (BCL), feb.es / baloncestoenvivo.feb.es (Primera FEB y Liga U) y
 * ESPN (NCAA). Generado; no editar a mano.
 *
 * Una línea por jugador: nombre|media, cambio sobre la 0.38, peso (0-100, según los minutos) y nivel en cada aspecto
 * (40 = el peor de la NBA, 69 = lo normal, 100 = de los mejores; ya rebajado por la liga): puntos, rebotes, asistencias,
 * robos, tapones, triples y libres (vacío = no ha tirado bastantes).
 */
const LINES = `AJ Lawson|72,-1,100,60,50,58,49,51,67,62
Aanen Moody|53,2,44,63,40,53,67,41,70,69
Aaron Best|66,1,71,61,47,61,69,54,84,73
Aaron Doornekamp|63,1,100,42,67,54,66,52,70,64
Abdou Thiam|57,1,15,59,63,40,45,41,47,66
Adam Atamna|67,-2,63,54,41,79,88,58,59,77
Adam Kejval|53,-5,39,43,73,40,47,59,47,54
Adam Mokoka|65,0,72,55,52,49,50,47,45,69
Adam Somogyi|66,3,72,48,69,88,91,54,57,60
Adams Sola|58,1,100,40,61,42,62,43,77,43
Adrian Nelson|62,1,65,43,76,44,67,54,59,41
Adrià Domènech|53,-1,12,40,40,40,40,79,69,
Adrià Moncanut|57,1,67,41,53,77,62,41,45,66
Adrián Latorre|48,0,43,40,77,40,58,70,47,50
Adrián Torres|61,1,36,45,57,40,78,54,66,43
Agustín Ubal|67,3,73,51,70,43,57,54,54,63
Alberto Abalde|71,2,100,58,59,61,62,41,90,68
Alberto Cabrera|51,-2,13,40,40,65,104,41,47,
Alberto Díaz|70,-1,31,43,43,78,67,41,92,57
Alec Peters|70,1,86,49,66,43,45,41,71,92
Alec Wintering|63,2,79,55,42,79,93,43,56,63
Aleix Font|65,-1,32,61,51,47,42,54,63,
Alejandro Jordá|52,0,23,47,40,49,62,41,58,77
Alejandro Rodríguez|51,2,79,40,41,46,58,41,57,54
Aleksa Avramović|71,-1,61,61,51,75,98,58,56,68
Aleksa Ilić|65,-1,28,57,81,47,97,59,51,52
Aleksandar Aranitovic|64,1,69,52,68,40,72,41,70,59
Aleksandar Cvetkovic|67,-1,28,67,40,75,45,41,84,74
Aleksandar Vezenkov|84,-2,100,83,73,45,51,43,79,83
Aleksandre Phevadze|61,-4,55,41,69,42,55,55,50,59
Alen Malovcic|63,0,63,61,65,40,58,41,45,64
Alessandro Bertini|63,1,49,43,51,41,76,41,67,44
Alessandro Pajola|73,-1,100,43,51,83,91,50,61,42
Alessandro Scariolo|52,0,23,41,44,68,49,41,47,53
Alex Barcello|68,2,94,59,57,54,78,41,86,79
Alex Murphy|57,-2,46,45,53,44,67,45,52,56
Alex Schumacher|72,3,87,65,52,75,82,43,81,96
Aliou Diarra|80,2,100,77,91,43,67,101,51,60
Alize Johnson|73,0,72,50,85,59,58,50,57,49
Aljaz Kunc|64,-2,40,42,69,42,90,62,57,70
Allan Dokossi|76,1,100,52,90,73,88,78,51,41
Alonzo Verge Jr.|77,3,98,88,51,102,100,41,67,65
Amar Alibegovic|62,0,58,54,68,47,45,64,61,57
Amedeo Tessitori|73,1,62,60,91,70,76,73,52,80
Amine Noua|76,0,91,71,80,40,63,76,59,69
Amir Coffey|71,-4,82,44,41,43,79,60,56,72
Ander Urdiain|52,1,52,46,50,43,43,41,56,80
Andersson García|68,2,67,53,81,65,80,62,57,54
Andrea Pecchia|62,1,38,40,78,54,47,47,87,
Andreas Obst|73,0,100,59,40,67,49,41,81,90
Andres Forray|60,1,23,45,44,65,73,41,82,
Andrzej Pluta|66,2,76,58,47,75,57,41,64,73
Andrés Feliz|78,1,100,73,66,78,66,51,71,72
Andy Huelves|50,2,39,42,47,62,60,41,56,71
Andy Van Vlet|51,-3,45,40,61,41,58,67,46,60
Ante Tomic|65,1,22,72,85,74,69,72,51,53
Ante Zizic|74,1,72,58,83,47,54,68,51,51
Anthony Brown|71,-1,100,49,65,54,49,50,81,81
Anthony Cowan|69,1,70,66,44,79,56,41,46,73
Anthony Lamb|62,-1,59,42,71,61,41,41,64,
Antonio Blakeney|76,3,100,77,47,50,45,50,84,75
Archange Izaw-Bolavie|57,1,79,43,73,41,81,76,47,43
Arijan Lakić|63,0,59,40,62,47,42,55,51,
Armando Bacot|66,-3,58,43,72,41,91,77,44,61
Armel Traore|69,-2,71,56,77,61,59,86,63,61
Armoni Brooks|75,3,100,83,63,58,59,52,77,87
Arnas Butkevicius|69,0,91,41,69,47,70,50,46,75
Arnau Parrado|56,-3,55,47,62,42,65,45,56,59
Artem Pustovyi|72,1,72,78,73,40,46,72,51,76
Artur Konontsuk|63,3,75,54,60,42,44,54,66,82
Arturs Kurucs|60,-3,73,43,56,43,53,41,63,
Asier González|50,3,51,42,75,47,62,45,47,45
Assemian Moulare|68,0,80,55,51,74,65,43,46,52
Austin Wiley|75,0,76,66,100,43,45,101,51,57
Axel Bouteille|72,0,68,69,64,61,50,41,81,70
Azuolas Tubelis|80,0,100,71,80,47,51,73,57,71
Balsa Koprivica|67,0,100,59,83,50,66,95,51,61
Bandja Sy|67,-2,46,51,45,42,47,71,56,60
Bastien Grasshoff|71,1,61,59,55,67,95,41,64,58
Bastien Vautier|66,1,59,63,78,60,69,59,51,54
Ben Moore|60,1,54,42,72,42,71,70,51,52
Benjamin Forrest Burnham|76,0,88,62,72,47,56,54,97,80
Bent Leuchten|63,1,49,47,81,45,50,75,51,55
Bernat Vanaclocha|47,0,20,40,72,40,40,59,47,
Biram Faye|64,0,4,55,83,40,82,88,47,82
Bobi Klintman|71,0,83,50,73,65,46,50,69,76
Bodian Massa|64,0,78,42,69,47,67,55,51,42
Bonzie Colson|76,1,100,67,67,41,67,60,84,71
Boogie Ellis|70,-1,33,70,43,53,88,41,60,77
Boris Tisma|54,-2,25,40,71,43,40,55,43,66
Both Gach|76,1,100,58,53,64,51,62,69,88
Brancou Badio|66,-1,77,43,52,72,58,62,51,82
Brandon Childress|69,2,77,67,41,82,72,41,62,74
Braxton Key|74,-1,69,52,73,51,85,71,46,47
Breein Tyree|77,-1,69,88,51,69,65,47,66,78
Brian Vázquez|55,-5,63,48,40,42,52,45,58,71
Brock Wisme|60,-2,73,43,70,46,62,43,46,73
Bruno Cardoso|59,-2,60,47,64,41,62,76,47,57
Bruno Fernando|76,0,88,61,85,50,61,77,51,53
Bruno Fitipaldo|66,-2,100,42,40,79,68,41,74,76
Bryce Jones|78,-1,70,71,51,77,87,58,90,95
Brycen Goodine|54,1,21,64,57,51,44,59,63,76
Caio Pacheco|66,1,80,54,41,74,69,41,73,77
Caleb Agada|66,0,59,65,64,86,109,49,58,60
Caleb Homesley|66,-3,48,56,52,42,60,59,63,74
Cameron Houindo|70,0,30,61,69,43,44,79,60,56
Cameron Hunt|73,-1,97,71,47,68,60,49,78,87
Cameron McGriff|67,-1,75,62,68,42,86,54,62,75
Cameron Payne|78,-2,97,77,40,92,73,62,81,69
Carlik Jones|81,1,100,72,55,88,54,43,61,83
Carlos Alocén|58,5,62,54,64,79,78,45,73,66
Carlos Stewart|69,-1,66,68,61,65,53,62,59,81
Carsen Edwards|79,-1,100,83,40,73,70,50,67,99
Cedi Osman|77,1,53,78,59,49,71,70,58,71
Charlie Brown Jr.|68,2,89,64,64,73,56,58,69,68
Chase Audige|68,0,100,73,40,59,85,55,72,67
Cheichk Niang|65,0,60,55,55,49,91,71,71,64
Chibuzo Agbo|64,0,75,61,58,40,55,51,78,56
Chima Moneke|79,1,100,67,78,65,67,68,79,57
Chris Czerapowicz|57,2,84,42,72,42,65,45,59,72
Chris Duarte|78,2,100,77,67,69,72,67,91,83
Chris Echui|49,1,16,45,81,40,45,41,47,45
Chris Jones|80,1,100,66,51,100,88,50,72,86
Chris Silva|59,0,18,58,85,40,46,65,51,61
Christian Díaz|55,-1,17,41,44,62,73,41,57,
Christian Koloko|74,-2,63,53,74,43,70,98,65,77
Christian Sengfelder|67,-1,100,52,71,44,67,42,68,77
Chuma Okeke|70,1,100,50,64,55,60,66,70,58
Chumi Ortega|59,1,15,43,47,59,69,41,81,
Chuso González|55,2,73,54,40,61,62,41,77,79
Clement Frisch|69,3,100,56,63,47,83,77,72,68
Cobe Williams|73,-1,76,73,49,76,84,43,69,73
Code Mbengue|51,1,17,40,74,54,63,94,51,
Codi Miller-McIntyre|74,-4,100,48,51,88,49,41,66,53
Collin Malcolm|80,1,100,59,65,59,61,55,61,65
Conor Morgan|70,0,100,51,63,55,51,60,74,59
Corentin Falcoz|60,1,73,59,41,45,47,43,65,79
D'Moi Hodge|65,1,100,63,61,61,78,45,57,57
DJ Steward|72,2,100,78,49,70,62,58,75,84
DJ Stewart Jr.|72,0,100,55,51,56,83,50,62,70
DaQuan Jeffries|69,0,55,59,51,41,67,84,60,82
Damian Jones|70,-2,100,67,73,41,55,69,85,63
Damien Inglis|67,0,52,65,69,62,50,64,90,62
Damion Baugh|70,-2,100,47,44,86,83,46,44,72
Dani Díez|65,2,96,47,81,42,45,44,63,73
Dani García|65,1,66,45,43,95,60,54,79,57
Dani Manchón|58,-2,40,42,57,65,79,51,46,61
Dani Pérez|56,-2,58,40,57,74,58,41,57,63
Daniel Baslyk|58,0,61,43,51,41,45,47,58,76
Daniel Hackett|67,2,66,42,61,54,51,41,75,84
Daniel Oturu|78,3,100,69,83,43,73,93,51,41
Daniel Theis|72,0,67,55,65,62,76,71,73,76
Daniil Shelist|51,0,61,40,61,42,40,51,60,45
Danilo Brnovic|52,5,63,43,57,41,52,41,58,69
Danilo Ostojic|61,-1,71,53,71,43,67,41,56,66
Danko Brankovic|72,1,74,70,78,44,60,99,42,64
Dante Maddox Jr|68,1,73,58,53,65,50,62,70,60
Darion Atkins|55,-1,25,46,64,42,95,71,61,68
Darius Brown II|77,-1,60,62,51,93,95,41,84,83
Darius McGhee|69,1,79,75,51,78,75,43,73,66
Darius Thompson|73,0,100,50,42,77,89,68,61,107
Darrun Hilliard|71,0,91,75,61,71,54,49,58,67
Darío Brizuela|71,-2,100,66,50,72,49,49,63,62
Daulton Hommes|65,2,42,50,60,53,51,55,64,74
David DeJulius|73,2,88,56,40,83,49,41,81,73
David Jolinder|56,-2,9,40,64,47,40,41,47,
David Kravish|66,-3,74,45,76,60,46,59,50,72
David Kristensen|50,5,47,42,67,42,65,63,47,73
David Krämer|65,1,71,49,53,42,58,50,71,71
David Lighty|67,0,50,46,51,50,67,55,65,96
David N'Guessan|70,2,94,51,70,47,67,54,76,43
David Roddy|68,2,81,51,64,60,76,64,89,87
David Skara|63,0,54,42,76,47,47,62,45,54
Davion Mintz|68,-2,35,40,55,59,54,65,52,
Davis Bertans|69,-3,37,46,60,42,73,55,65,71
Deandre Lansdowne|60,-2,52,41,56,84,76,41,52,43
Dejan Davidovac|72,2,54,46,72,67,73,73,77,54
Derrick Alston Jr|75,1,98,73,43,54,51,50,69,90
Devin Lawrence Schmidt|63,0,29,64,52,67,42,41,81,90
Devon Dotson|74,-1,86,50,51,78,58,50,89,69
Devon Hall|75,1,100,52,52,78,58,43,67,71
Devontae Cacok|72,-2,46,59,81,69,82,62,51,41
Dezayne Mingo|63,3,60,64,51,77,52,41,72,79
Diego Alderete|52,2,40,40,84,40,60,41,43,50
Dino Radoncic|65,1,75,45,70,61,63,43,42,61
Diogo Brito|63,0,31,43,60,54,83,54,61,68
Diogo Seixas|49,2,42,42,63,40,44,41,56,79
Djigui Diarra|58,-1,6,42,72,40,70,41,47,55
Djordje Simeunovic|62,-1,100,48,71,51,62,43,43,54
Dmytro Skapintsev|64,0,42,54,82,44,63,77,49,60
Dogus Ozdemiroglu|73,-1,89,53,60,88,102,41,44,68
Dominik Mavra|72,3,70,77,40,95,80,41,84,70
Dominik Olejniczak|64,0,61,47,85,47,53,89,51,68
Dominykas Stenionis|61,-1,25,51,40,73,95,41,61,70
Donta Hall|72,2,71,51,77,47,58,75,51,65
Dordije Jovanovic|66,1,62,53,61,51,53,58,73,54
Duane Washington Jr.|80,-1,100,86,50,75,51,41,79,71
Dusan Miletic|67,0,49,64,84,43,47,99,60,66
Dusan Neskovic|48,1,6,47,65,40,70,41,47,
Dusan Radosavljevic|64,0,100,44,72,59,78,62,44,51
Dustin Sleva|72,-2,98,51,76,47,76,50,77,53
Dwayne Bacon|78,5,100,73,60,65,46,43,57,73
Dwight Powell|69,1,53,40,84,65,64,78,51,59
Dylan Ennis|70,1,83,76,51,68,72,43,67,67
Dylan Osetkowski|68,-4,100,47,67,50,68,56,77,61
Dzanan Musa|78,0,67,64,63,75,54,62,65,73
Dídac Cuevas|63,0,42,42,70,80,95,41,45,51
E.J. Liddell|74,0,63,65,82,62,65,94,70,75
Ebuka Izundu|65,0,53,53,79,42,51,55,51,69
Eddy Pinedo|51,-1,57,41,62,41,55,59,47,53
Edgaras Ulanovas|69,2,80,46,68,59,45,50,76,67
Edu Durán|44,0,8,46,45,40,58,41,71,
Edy Tavares|78,-2,100,59,93,40,57,94,51,57
Efe Abogidi|62,-2,38,41,71,41,69,41,52,68
Efe Evan Postel|57,0,32,40,47,75,81,41,47,73
Eli Ndiaye|65,2,67,55,78,41,69,72,75,47
Elias Baggette|57,1,22,46,40,87,44,41,44,62
Elias Rodl|54,0,19,44,41,40,44,41,66,
Elie Okobo|77,1,100,56,41,79,67,43,88,76
Elijah Bryant|79,4,100,67,64,78,67,43,67,96
Elijah Mitrou-Long|63,-1,64,41,45,72,98,41,61,45
Emanuel Cate|69,1,75,55,74,61,60,85,51,63
Emil Stoilov|61,4,87,47,78,42,45,70,47,57
Emir Sulejmanovic|67,1,63,61,86,54,60,64,56,45
Enoch Boakye|62,1,51,46,85,41,56,73,51,47
Ercan Osmani|63,1,62,43,56,43,64,50,61,54
Eric Vila|63,-2,100,43,66,53,56,45,56,76
Erick Green|67,0,23,66,41,62,81,41,73,68
Erik Quintela|61,0,10,45,74,75,83,41,51,43
Ethan Butler Burg|60,0,24,41,52,73,82,41,44,
Ethan Happ|69,-2,24,59,74,61,86,59,51,73
Ethan Thompson|73,-1,87,59,57,60,61,60,73,51
Eugene German|68,-2,34,59,52,71,44,41,63,91
Eugene Omoruyi|74,-2,100,54,67,77,81,50,44,60
Evan Fournier|79,-2,100,73,47,79,79,41,69,65
Facu Campazzo|79,-3,100,64,53,97,82,47,70,86
Fallou Niang|53,0,12,44,71,40,87,41,47,63
Felipe Dos Anjos|64,0,56,59,81,40,44,76,51,43
Fernando Bello|48,-1,37,40,61,40,47,41,43,93
Fernando Zurbriggen|65,-1,50,48,60,82,79,41,62,76
Ferran Bassas|64,1,100,47,41,92,57,41,57,74
Filip Petrusev|77,0,81,72,74,57,61,62,84,76
Fletcher Magee|66,-2,43,63,40,49,56,47,78,69
Fran Guerra|63,3,69,59,75,62,87,61,56,69
Francis Alonso|72,2,89,78,44,67,57,41,78,95
Francis Nwaokorie|58,2,93,42,67,41,58,61,56,57
Frank Ntilikina|72,-3,53,61,40,74,67,50,77,68
Furkan Haltali|58,0,31,42,77,44,65,98,51,58
Furkan Korkmaz|68,2,48,51,62,41,51,55,79,68
Félix Terins|59,2,65,58,45,69,47,45,58,68
Gabe Brown|66,0,54,53,52,43,90,47,68,61
Gabriel Olaseni|66,2,67,53,86,54,42,70,51,69
Gabriele Procida|71,0,100,61,54,47,80,52,74,64
Gabrielius Maldūnas|65,1,65,43,80,61,95,54,51,41
Gaizka Maiza|54,1,72,43,40,73,55,43,46,80
Garmine Kande|54,2,62,41,71,40,58,88,47,74
Garrison Mathews|67,0,74,56,45,44,64,50,61,76
George Conditt|70,1,75,68,78,42,51,103,51,44
Georgios Papagiannis|62,0,35,43,60,59,46,79,57,
Gerard Fernández|51,1,11,42,56,40,98,41,53,69
Gerard Jofresa|56,-1,49,53,41,49,60,41,56,73
Germán Martínez|55,-2,54,42,44,51,70,55,56,71
Gerónimo Rubio|49,4,55,55,40,46,55,41,67,71
Giampaolo Ricci|63,1,59,47,69,43,42,62,70,71
Giordano Bortolani|66,0,65,64,41,46,47,47,75,71
Giorgi Korsantia|61,1,52,47,84,45,62,55,46,54
Giorgi Shermadini|69,3,95,66,75,51,46,56,51,72
Giovanni de Nicolao|67,-1,35,55,45,84,81,54,68,
Glynn Watson Jr.|75,-1,78,72,53,75,62,41,90,95
Goktug Bas|58,-1,23,40,69,65,44,41,51,
Gonzalo Corbalán|67,3,100,53,60,59,64,57,66,73
Gonzalo Orozco|57,5,83,47,55,67,52,55,69,83
Goran Huskic|52,4,58,49,60,75,45,45,45,68
Greg Parham|60,-1,87,57,40,59,62,41,58,83
Gregor Glas|63,0,39,51,60,45,42,54,74,77
Guerschon Yabusele|73,1,100,54,71,49,58,62,66,54
Guglielmo Caruso|69,-1,40,68,84,61,65,92,51,61
Guillem Ferrando|49,3,47,41,40,78,78,41,67,
Guillem Jou|61,0,29,42,61,40,60,41,66,71
Guillem Vives|70,2,83,59,49,94,69,49,90,68
Gytis Nemeiksa|56,0,34,42,81,40,42,95,65,57
Hansel Atencia|60,-2,69,54,40,67,75,41,59,71
Harald Frey|69,2,76,58,47,80,80,43,74,74
Howard Sant-Roos|71,2,65,54,74,53,91,62,84,69
Hugo Benítez|66,4,100,55,46,90,67,44,67,70
Hugo Besson|78,0,97,71,62,71,44,50,79,70
Hugo Ferreira|64,-2,13,42,57,76,82,41,47,
Hugo Robineau|67,2,31,47,51,86,105,41,65,76
Héctor Alderete|59,-3,47,40,66,42,47,41,51,67
Ibrahim Watson-Boye|70,1,91,58,60,70,45,41,76,71
Ierai Aizpitarte|59,-3,25,42,51,43,79,41,67,62
Ignacio Rosa|54,2,64,46,65,42,52,61,65,71
Ignas Brazdeikis|71,-3,47,55,62,67,83,59,46,76
Ignas Sargiunas|67,2,53,51,47,62,45,41,63,87
Ingus Jakovics|61,0,73,53,52,71,55,43,58,67
Isaac Bonga|71,3,93,51,61,42,73,73,103,103
Isaac Nogués|65,0,21,40,80,44,100,62,51,
Isaac Vázquez|63,3,28,68,57,79,49,41,77,75
Isaiah Bigelow|72,-1,81,65,76,65,47,58,52,54
Isaiah Swope|68,0,61,74,41,64,47,47,75,65
Ishmail Wainright|71,1,98,47,60,47,81,71,93,76
Isiah Rivera|55,0,81,53,47,43,65,43,61,80
Isiaha Mike|70,0,35,62,65,51,102,64,62,53
Ismael Bako|73,-1,64,59,80,46,53,90,51,82
Ismael Tamba|47,1,59,42,81,45,45,59,47,44
Iverson Molinar|67,0,46,66,45,62,62,58,60,75
Iván Aurrecoechea|62,-5,30,43,84,45,62,70,47,60
Iván Cruz|66,2,99,55,73,51,47,43,75,96
Iñaki Ordóñez|53,-4,58,40,64,43,49,45,46,45
JD Notae|70,0,100,75,56,68,99,64,64,82
Jack White|74,0,55,62,84,62,62,66,93,46
Jacob Round|48,0,11,40,51,53,90,41,47,
Jacob Toppin|72,-1,40,44,67,41,73,78,51,63
Jacobo Díaz|62,1,60,48,65,41,78,54,90,68
Jae Crowder|77,0,86,62,64,77,70,62,85,65
Jahmi'us Ramsey|71,-2,68,67,52,51,62,43,66,73
Jaime Fernández|71,0,100,62,46,80,71,42,76,82
Jaime Fernández Bernabé|62,0,29,46,64,43,60,59,69,67
Jaime Pradilla|73,0,100,52,80,62,65,46,72,73
Jakub Urbaniak|53,0,18,45,62,40,70,41,69,51
Jaleen Smith|72,-1,86,55,51,78,76,41,84,78
Jalen Cone|55,3,65,53,40,62,49,41,69,90
Jalen Tate|63,0,73,61,51,60,62,43,74,76
James Akinjo|73,0,75,57,52,96,82,54,52,79
James Batemon|75,2,56,79,42,77,49,49,67,86
Jamie Edoka|52,0,29,40,41,43,91,41,51,41
Jamuni McNeace|66,-1,43,50,86,40,44,81,51,50
Jan Niklas Winberg|55,2,87,43,64,45,58,59,67,64
Jan Zemljic|60,-5,56,43,41,62,60,45,52,62
Jan Zidek|56,-1,56,47,47,42,45,41,46,71
Jannis von Seckendorff|58,-1,35,47,79,44,73,73,51,56
Jared Butler|76,-1,67,78,43,79,54,60,73,78
Jared Rhoden|78,-2,83,78,62,64,79,68,52,67
Jaron Blossomgame|71,2,100,55,64,41,44,65,63,42
Jasiel Rivero|70,4,100,61,74,47,72,69,78,64
Jason Burnell|72,0,89,47,69,59,67,68,74,75
Jassel Pérez|76,4,71,90,64,64,100,67,73,76
Jaume Lobo|56,3,79,59,40,55,45,41,64,66
Javi López|58,-2,14,40,41,75,45,41,59,
Javi Menéndez|56,-1,10,42,71,72,52,70,47,69
Javier Nicolau|55,0,31,53,70,42,60,79,47,54
Javonte Brown|59,5,84,58,70,42,43,79,47,53
Jayce Johnson|62,-1,43,42,83,44,71,78,51,44
Jaylen Hoard|74,1,100,46,67,47,61,65,43,61
Jaylen Nowell|74,-2,89,66,53,64,54,50,56,96
Jaylen Sims|73,2,83,65,59,59,79,41,61,67
Jean-Marc Pansa|68,2,63,71,84,49,42,90,51,68
Jeff Dowtin|74,-1,86,65,42,76,62,58,90,81
Jehyve Floyd|52,1,63,43,71,46,52,74,47,43
Jeremiah Robinson-Earl|76,-1,88,64,81,49,65,64,77,78
Jeremy Morgan|63,0,71,40,47,57,89,41,52,
Jerian Grant|72,0,67,52,47,76,58,62,67,75
Jerrick Harding|73,0,67,74,51,53,62,47,56,81
Jerry Boutsiele|59,2,60,40,74,44,41,81,51,58
Jesús Carralero|56,2,81,41,65,42,60,76,46,57
Jimmy Clark III|77,-2,100,75,44,81,73,62,66,77
Joan Feliu|52,-2,36,40,57,49,40,41,66,
Joaquín Rodríguez|65,2,76,61,65,71,88,59,59,79
Joaquín Taboada|57,5,76,49,59,65,58,63,61,76
Joe Cremo|61,1,72,49,53,62,70,43,61,78
Joel Ayayi|68,-2,59,42,63,83,81,55,60,68
Joel Bolomboy|71,1,97,50,73,43,61,62,51,67
Joel Parra|73,0,100,55,62,53,62,50,88,66
Joel Soriano|72,2,90,72,85,41,49,74,51,72
Johannes Thiemann|77,0,100,64,72,60,58,50,69,63
Johannes Voigtmann|68,0,68,42,72,76,64,50,82,62
John Petrucelli|66,-1,56,53,41,71,95,43,68,57
John Shurna|62,0,44,41,71,60,69,41,61,
Johnathan Stove|61,3,71,49,61,67,50,47,62,73
Johnny Berhanemeskel|64,0,39,68,40,41,53,41,72,75
Johnny Juzang|75,1,52,62,79,43,67,71,84,
Jon Axel Gudmunson|60,2,65,50,52,76,75,41,57,73
Jonah Radebaugh|66,-2,68,48,53,65,69,41,70,53
Jonas Paukste|56,-3,16,40,60,42,40,74,47,54
Jonas Valančiūnas|81,-1,100,75,100,59,44,86,104,69
Jonathan Barreiro|64,-2,41,41,47,41,44,54,60,50
Jonathan Cisse|62,-5,57,46,42,60,55,45,56,97
Jonathan Rouselle|58,-2,30,40,57,65,62,41,57,68
Jonathan Zhao|54,-5,53,42,40,40,45,61,63,70
Jordan Bayehe|68,0,71,55,71,48,62,54,57,69
Jordan Gainey|64,-1,52,56,45,61,67,62,61,61
Jordan King|70,2,61,75,41,73,71,47,70,77
Jordan Loyd|77,0,100,57,53,62,61,41,69,90
Jordan Nwora|80,1,100,75,75,46,64,50,74,70
Jordan Parks|67,-1,69,55,61,46,79,70,64,69
Jordan Sakho|61,0,9,54,62,42,60,76,51,69
Jordan Walker|60,-3,52,59,44,45,52,41,66,77
Jorge Arias|47,2,29,40,53,67,45,41,62,
Jorge Bilbao|47,-1,45,40,61,55,82,63,47,76
Jose Medina Bouza|63,-1,25,62,70,44,40,81,59,73
Josep Franch|53,-1,13,40,67,74,40,41,47,69
Josep Peris|62,1,30,56,47,59,69,41,72,
Josep Puerto|69,-2,100,55,52,42,50,53,82,73
Josh Nebo|73,-1,97,52,85,42,47,73,51,58
Josip Vrankic|62,1,89,50,64,57,45,45,76,57
Jovan Kljajic|62,1,86,63,51,54,45,43,69,64
Juampi Vaulet|62,2,68,52,71,42,70,71,42,51
Juan Hierrezuelo|51,2,51,51,51,40,45,55,74,77
Juan Núñez|70,-1,22,63,63,79,90,41,66,50
Juan Rubio|46,0,38,40,53,40,55,51,46,43
Juancho Hernangómez|70,1,74,43,77,40,67,68,75,47
Juani Marcos|65,0,42,45,56,82,78,62,64,57
Judah Mintz|77,0,71,86,44,81,59,41,81,72
Justin Gorham|68,0,80,54,64,43,44,43,74,63
Justin Jaworski|66,0,95,65,40,51,57,41,69,90
Justin Minaya|66,0,100,41,60,46,73,65,75,41
Justin Robinson|75,3,100,75,43,84,68,47,75,73
Justin Singh-Smith|69,-1,67,61,76,42,71,70,51,53
Justinian Jessup|74,-2,88,62,56,65,73,50,58,78
Juwan Morgan|76,0,59,68,76,74,76,71,86,71
KJ Jenkins|63,-2,82,63,41,61,55,41,66,81
Kadin Shedrick|63,0,45,45,76,42,50,94,51,44
Kai Jones|69,1,79,43,73,41,58,95,51,44
Kaiser Gates|66,-2,42,47,69,44,57,82,59,54
Kaleb Tarczewski|57,-1,37,43,75,46,45,64,51,66
Kamar Baldwin|74,2,61,66,52,71,64,50,66,75
Kameron Taylor|75,1,100,64,67,66,76,43,73,76
Karim Jallow|65,0,55,45,62,51,67,47,56,53
Karlis Silins|64,-1,59,63,45,40,49,54,46,73
Kaspar Treier|51,5,57,53,60,44,62,41,74,70
Kassius Robertson|66,0,79,54,44,57,51,41,76,53
Keaton Wallace|68,-4,85,53,51,74,70,62,52,72
Keenan Evans|72,2,59,51,44,84,46,41,60,81
Keith Jordan|66,-1,57,51,64,41,82,58,67,55
Kenan Blackshear|57,4,62,51,71,51,87,65,42,68
Kenan Kamenjas|71,1,33,70,88,42,82,41,51,63
Kenan Sipahi|63,1,60,45,41,73,65,47,75,98
Kendrick Nunn|82,-2,90,83,52,67,46,41,78,87
Kendrick Perry|76,0,92,76,41,88,83,41,71,89
Kenneth Faried|73,3,100,56,85,45,61,86,46,58
Kenneth Lofton Jr.|77,0,71,85,85,72,56,64,58,69
Keondre Kennedy|72,3,80,72,47,54,56,41,81,79
Kessler Edwards|72,3,100,43,73,44,58,75,63,71
Kevarrius Hayes|76,1,91,66,72,43,73,86,51,55
Kevin Kokila|66,0,48,47,78,40,42,55,78,69
Kevin Punter|78,-2,100,74,45,70,57,41,72,87
Kevin Torres|52,-5,41,40,43,54,65,41,46,64
Khem Birch|56,0,47,42,69,45,47,73,51,60
Killian Hayes|69,0,18,61,55,80,110,41,45,
Kjel De Graaf|53,-2,28,41,41,41,43,41,57,90
Kobe Webster|60,-2,61,53,51,60,70,45,61,63
Kobi Simmons|74,-2,100,61,47,81,50,52,62,77
Kosta Kondic|64,0,25,53,40,61,51,60,63,77
Kostas Antetokounmpo|63,0,22,45,61,54,76,109,51,77
Kostas Papanikolaou|65,0,61,40,60,55,89,55,63,
Kostas Sloukas|76,-3,35,53,41,94,73,41,70,81
Kris Bankston|67,0,64,56,72,46,53,83,51,77
Kristinn Palsson|59,-3,56,46,42,44,65,41,65,64
Kur Kuath|67,1,55,58,81,44,49,109,51,57
Kwan Cheatham|66,-2,60,52,64,41,44,67,56,58
Ky Bowman|64,0,71,43,62,69,50,41,59,47
Kyle Alexander|71,2,63,57,83,41,79,89,51,72
Kyle Allman Jr.|73,4,85,61,47,74,49,60,85,71
Kyle Greeley|59,-2,75,61,42,41,47,43,48,74
Kyle Guy|74,-2,100,74,47,78,57,41,73,76
Kyle Kuric|66,2,65,70,51,42,57,41,89,93
Kyle Wiltjer|71,-1,64,71,61,54,56,70,77,69
Lamar Stevens|76,0,75,59,72,43,51,71,79,67
Laurynas Birutis|77,3,81,78,81,65,46,79,51,50
Lazar Mutic|60,-3,53,42,69,41,63,70,56,97
Leandro Bolmaro|76,0,100,62,57,71,79,73,81,65
Lenny Liedtke|57,0,21,42,52,41,95,41,46,53
Leo Meindl|70,3,87,62,80,72,60,62,66,71
Leon Radosevic|63,0,54,54,69,54,51,59,65,97
Leonardo Candi|69,1,57,62,45,73,47,54,71,70
Leonardo Faggian|60,0,40,41,55,61,67,54,65,41
Leopold Cavaliere|64,0,65,42,60,54,61,55,46,52
Leopold Delaunay|66,0,53,42,85,84,62,47,59,47
Leslie Nkereuwem|50,-3,37,42,56,40,62,76,42,68
Lionel Gaudoux|69,0,62,60,75,54,45,77,51,64
Lluis Costa|63,-3,64,46,51,75,79,41,56,71
Lorenzo Brown|64,0,47,43,51,87,98,58,65,95
Lotanna Nwogbo|59,1,39,53,81,43,47,65,47,72
Louis Olinde|70,0,40,55,85,44,50,70,97,73
Luca Vildoza|73,-1,67,50,43,75,107,60,56,70
Lucas Beaufort|60,-3,57,40,40,69,96,41,48,52
Lucas Capalbo|59,-3,64,46,50,79,60,45,46,59
Lucas Dufeal|70,-2,72,59,72,59,53,90,51,41
Lucas Fischer|61,-2,24,46,45,49,84,77,51,42
Lucas Giovannetti|50,1,41,43,60,40,44,59,62,64
Ludde Hakanson|68,0,22,55,45,74,90,41,76,87
Luka Mitrovic|54,1,29,40,78,62,81,64,51,57
Lukas Uleckas|69,2,75,54,85,43,63,43,51,67
Lukasz Kolenda|61,-3,100,48,46,51,46,41,58,80
Luke Fischer|58,-1,54,51,74,43,45,70,47,59
Luke Petrasek|68,2,86,58,56,41,80,79,78,76
Lysander Bracey|58,-1,66,55,40,45,62,41,66,74
Mac McClung|71,-2,43,79,51,67,69,49,65,64
Macachi Braz|49,4,65,43,72,40,52,61,47,41
Macio Teague|64,2,92,64,51,46,78,41,78,97
Mads Stürups|49,-4,57,40,44,45,44,41,56,49
Makar Voronin|51,5,92,43,40,40,55,45,47,68
Maksim Salash|65,-1,28,42,76,53,40,59,76,57
Malachi Flynn|73,-1,75,69,41,73,88,47,69,69
Malik Benjamin Milton|71,0,78,57,50,74,53,54,72,95
Mamadi Diakite|70,-3,49,55,62,43,49,98,74,67
Manex Ansorregi|60,0,19,40,73,59,44,41,51,57
Manu Trujillo|49,0,11,40,67,73,49,41,69,
Maodo Lô|65,0,33,41,60,86,46,41,51,91
MarJon Beauchamp|71,0,71,53,68,55,54,55,63,65
Marc García|58,0,35,53,56,41,79,51,53,78
Marc Martí|53,0,44,41,59,40,44,45,70,95
Marc-Owen Fodzo Dada|70,-1,73,57,47,76,81,62,73,61
Marcelinho Huertas|73,0,79,71,41,89,59,41,88,88
Marcio Santos|66,3,70,58,71,49,78,68,68,70
Marcis Steinbergs|63,0,18,43,74,40,60,41,69,
Marco Spissu|71,-1,70,45,51,98,59,41,75,77
Marcquise Reed|75,-2,61,76,45,67,79,41,76,89
Marcus Bingham Jr.|68,-2,81,57,77,41,70,94,69,50
Marcus Carr|79,-1,100,74,45,92,58,41,63,65
Marcus Foster|72,-3,62,73,61,61,71,62,62,63
Marek Blazevic|61,1,32,47,80,43,61,41,51,69
Margiris Normantas|68,0,88,61,45,67,63,43,67,77
Mario Saint-Supery|68,-3,100,53,56,60,84,49,64,94
Marius Grigonis|77,1,100,66,51,68,58,50,98,70
Marius Valinskas|68,2,56,62,51,64,56,41,88,60
Mark Hughes|66,0,90,56,47,44,51,54,82,76
Marko Gudurić|75,-3,87,64,47,70,61,50,69,101
Marques Townes|64,-4,82,54,42,49,65,41,84,56
Martin Krampelj|67,1,59,61,65,43,57,72,81,67
Martinas Geben|69,1,86,58,80,51,60,62,78,72
Martín Fernández|58,5,79,68,53,42,58,55,99,73
Martín Iglesias|51,0,38,44,70,42,75,51,47,56
Marvin Heckel|59,-1,35,41,40,87,73,41,68,
Mateo Díaz|65,0,89,48,61,76,70,41,51,90
Mateo Seric|66,-1,63,58,60,44,56,66,76,74
Mateusz Ponitka|75,-1,67,55,57,51,102,47,77,69
Mathias Lessort|81,-1,100,63,81,57,82,77,51,55
Mathieu Kamba|55,-2,91,40,60,42,49,51,43,64
Matt Morgan|76,0,65,81,51,64,53,41,79,91
Matt Van Komen|56,1,56,41,80,41,40,83,47,67
Matteo Spagnolo|69,-2,100,53,52,73,57,51,79,77
Matthew Hurt|66,0,75,55,61,42,59,71,43,61
Matthew Strazel|79,1,100,66,41,88,46,41,58,93
Max Shulga|63,0,28,53,55,61,72,41,52,60
Mbaye Ndiaye|74,-1,93,61,72,57,79,90,61,44
McKinley Wright IV|73,-1,100,48,52,75,49,41,61,86
Meissa Faye|66,1,64,55,64,55,59,62,93,68
Melvin Ajinca|61,1,60,50,51,43,44,54,71,76
Melvin Ejim|64,0,74,55,61,60,78,59,57,71
Melwin Pantzar|70,-1,43,51,62,73,69,41,42,83
Mfiondu Kabengele|78,5,100,71,92,45,70,73,66,70
Micah Speight|61,2,56,51,51,74,98,41,73,77
Michael Caicedo|62,5,67,50,68,60,62,59,42,78
Michael Forrest|71,0,85,82,42,67,63,41,81,70
Michael Rataj|70,-1,73,62,60,44,79,54,43,83
Miguel González|62,0,41,42,67,44,51,54,73,
Miha Cerkvenik|54,1,31,40,56,40,73,54,43,
Miha Lapornik|59,-2,80,53,40,55,45,43,59,64
Mihajlo Andric|65,1,81,55,55,55,57,59,86,80
Mikael Jantunen|74,1,89,63,66,48,47,53,75,77
Mike Nuga|54,5,46,67,52,42,43,41,58,76
Mike Torres|61,1,72,50,44,77,45,41,47,76
Mikel Sanz|63,3,82,55,63,43,46,54,102,51
Mikhail Mikhailov|59,-2,28,46,79,40,40,63,47,71
Miles Norris|69,0,67,48,64,57,81,73,56,72
Millán Jiménez|57,1,60,48,74,42,70,59,57,68
Milos Nenadic|56,-2,30,53,74,41,45,51,90,73
Mladen Armus|56,1,79,42,83,45,41,59,47,41
Mo Gueye|65,-1,17,53,52,42,46,95,51,51
Moses Wood|69,0,69,60,55,46,65,70,72,89
Moses Wright|80,1,100,74,78,49,70,79,42,63
Mouha Barro|51,-1,61,40,73,43,47,41,47,56
Mouhamed Faye|74,0,94,51,81,46,51,103,51,44
Mouhamet Diouf|72,1,79,56,85,44,58,84,51,54
Moustapha Fall|67,-1,31,45,82,53,40,93,51,43
Mus Barro|59,4,81,48,79,40,49,74,47,61
Nacho Varela|57,-1,64,43,47,71,45,51,66,68
Nadir Hifi|81,1,100,88,43,83,76,43,63,81
Nahiem Alleyne|62,0,63,43,42,49,47,41,76,62
Nate Darling|67,-2,78,59,51,71,41,67,69,73
Nate Reuvers|71,-2,18,53,72,40,40,64,50,58
Nate Sestina|69,-2,87,55,65,59,67,60,82,69
Nathan Kuta|56,2,20,44,75,41,53,64,51,57
Nathan Soliman|65,1,57,55,64,41,56,73,56,61
Naz Mitrou-Long|62,0,45,51,42,57,53,47,73,69
Neal Sako|72,1,100,52,98,44,55,56,51,41
Nedim Djedovic|52,2,75,43,45,43,44,43,63,61
Nenad Dimitrijevic|76,1,71,72,61,90,65,41,74,86
Nick Calathes|71,-3,61,45,68,103,81,47,56,98
Nick Ongenda|70,4,100,69,81,43,76,98,51,63
Nick Reid|58,2,94,45,62,42,43,59,45,72
Nick Smith Jr.|67,-1,79,68,54,65,61,55,65,75
Nick Weiler-Babb|68,0,100,40,64,84,61,50,58,
Nico Brussino|69,3,88,56,65,59,67,62,78,81
Nico Laprovittola|75,3,100,77,51,88,72,41,69,79
Nicolò Melli|74,-3,58,42,74,50,49,77,79,63
Nigel Hayes|77,-3,100,56,60,47,64,43,74,69
Nighael Ceaser|71,1,68,57,75,46,53,64,51,69
Nihad Djedovic|59,-1,10,40,60,71,57,41,51,54
Niko Rocak|53,-3,39,47,56,43,47,82,58,60
Nikola Maric|64,0,59,54,73,43,78,49,51,54
Nikola Milutinov|78,-2,56,41,97,64,45,62,51,64
Nikola Mirotic|77,-3,100,77,72,43,56,71,71,86
Nikola Tanaskovic|71,-1,93,50,69,51,54,50,41,54
Nikos Chougkaz|56,3,37,44,61,40,41,66,97,77
Nikos Rogkavopoulos|77,-1,37,61,60,60,85,65,79,68
Nimrod Levi|64,-2,41,54,68,41,42,54,76,
Noah Haaland|47,0,47,41,60,43,43,71,57,43
Noah Kirkwood|65,0,47,53,65,55,40,41,56,60
Nojus Radzius|62,-1,27,42,43,65,107,54,68,73
Nuha Sagnia|45,0,20,40,80,40,52,59,47,53
Octavio Brito|55,5,98,48,62,46,44,51,67,61
Octavio Maretto|59,2,39,46,51,61,73,62,72,57
Ognjen Dobrić|68,0,64,55,52,50,64,41,78,77
Ognjen Jaramaz|63,-2,79,42,51,72,81,43,46,47
Olek Balcerowski|73,-3,100,65,66,46,51,84,51,73
Oleksandr Kovliar|65,-1,65,47,41,81,62,41,77,54
Olivier Nkamhoua|72,1,100,59,75,48,70,66,71,62
Olivier Sarr|70,-2,35,60,87,51,54,97,52,68
Omar Lo|54,-3,51,40,68,44,47,55,47,44
Omar Silverio|60,-1,68,63,43,71,58,41,67,50
Omari Moore|70,-2,68,52,64,73,69,78,44,71
Omiros Netzipoglou|65,-1,25,42,47,65,94,60,45,89
Ondrej Hanzlik|59,4,100,51,51,46,45,45,70,63
Oriol Paulí|66,4,80,48,77,76,54,41,43,44
Osayi Osifo|52,0,19,40,65,44,44,77,51,
Oscar Da Silva|74,-1,84,57,71,42,64,78,43,49
Oshea Brissett|75,2,100,47,69,44,61,77,66,65
Osi Cerdà|47,0,18,40,64,43,45,87,47,49
Oskar Palmquist|55,-1,74,43,51,41,41,41,56,68
Osvaldas Matulionis|57,1,99,42,59,51,49,51,64,70
Ousmane Diop|73,0,42,59,80,49,96,75,51,58
Owen Aquino|56,1,24,40,75,42,54,59,51,
Owen Klassen|65,0,35,45,91,43,44,62,51,53
PJ Dozier|68,-1,68,50,51,70,81,50,65,80
Pablo Almazán|58,0,13,40,63,41,51,41,51,
Pablo Hernández|55,1,61,45,51,45,52,45,75,98
Pablo Tamba|62,1,49,45,72,49,75,51,58,48
Patty Mills|79,2,81,81,40,67,51,41,90,76
Pau Isern|63,-3,76,42,49,73,75,43,58,69
Pau Treviño|54,0,73,41,61,41,60,41,51,51
Paul Eboua|65,2,46,43,85,43,47,47,43,57
Paul Jorgensen|65,-1,71,63,47,47,72,54,75,60
Pep Busquets|63,0,20,56,60,44,44,41,75,63
Pere Tomás|47,3,32,43,60,42,52,51,66,54
Petit Niang|51,2,22,48,75,41,40,76,47,53
Philipp Hartwich|54,-1,25,42,65,44,47,66,51,71
Phlandrous Fleming Jr.|72,2,84,60,55,88,87,66,59,77
Pierre Oriola|70,5,100,71,82,55,44,51,97,65
Pierre Pelos|62,-1,69,46,69,49,79,61,61,100
Pjay Smith Jr.|65,2,93,60,51,71,65,43,64,85
Pol Figueras|50,-3,41,40,40,70,60,41,42,94
Prentiss Hubb|71,0,74,60,45,84,50,41,76,72
Prince Ali|59,0,4,40,53,40,110,41,47,
Quincy Olivari|72,0,89,69,61,72,67,41,59,77
R.J. Cole|77,0,96,64,51,80,70,50,79,73
Radii Caisin|65,1,60,48,64,47,90,47,71,87
Rafa García|56,-2,45,40,57,71,55,41,43,68
Rafa Lisboa|62,0,71,53,51,76,58,41,67,65
Rafa Luz|62,1,26,40,63,88,44,59,46,
Rafael Villar|62,5,69,43,58,80,82,49,44,48
Raiquan Gray|58,1,67,40,50,54,84,47,52,54
Ramón Vilà|55,-2,59,42,60,46,44,51,59,58
Rasheed Bello|71,-2,82,60,61,84,70,41,67,59
Rasir Bolton|75,3,81,78,50,94,72,41,86,89
Rati Andronikashvili|58,-1,19,41,40,68,44,41,51,
Raúl Lobaco|62,2,100,46,59,51,53,50,68,70
Retin Obasohan|65,0,39,53,42,75,86,41,44,57
Ricky Rubio|73,1,85,58,64,103,98,49,58,67
Rihards Lomazs|70,0,83,56,47,61,88,41,58,70
Robert Franks|71,-2,63,45,70,53,54,68,57,70
Roberts Blumbergs|68,1,90,47,69,45,49,62,71,65
Roberts Stumbris|54,0,62,46,45,42,45,45,65,64
Robin Amaize|62,1,44,49,61,53,73,66,71,53
Rodions Kurucs|69,0,100,49,68,76,66,46,64,61
Rodrigo Seoane|53,-1,54,42,56,43,45,45,74,
Rok Radovic|57,2,51,41,69,40,44,47,57,77
Rokas Jokubaitis|73,-1,98,55,40,88,51,41,79,71
Rolands Smits|68,-2,28,55,69,42,60,41,73,61
Roman Bedime|62,-1,40,47,81,41,44,66,46,74
Roman Sorkin|75,0,93,70,62,47,51,71,90,54
Romaric Belemene|50,-1,77,40,49,41,47,67,61,44
Romaro Gill|52,-3,35,41,81,40,40,80,47,42
Rubén Guerrero|60,-3,37,42,71,41,53,80,51,86
Ryan Arcidiacono|65,0,51,47,62,83,65,41,79,61
Ryan Mikesell|65,-1,32,48,50,75,65,66,57,59
Saben Lee|73,1,70,50,41,88,51,50,43,78
Sadik Emir Kabaca|64,-1,52,57,76,47,65,81,64,42
Samu Rodríguez|58,-1,65,41,61,41,55,51,61,55
Sander Hollanders|52,-3,58,44,41,44,58,41,57,98
Sander Raieste|66,0,52,46,73,43,51,77,67,83
Santiago Yusta|72,2,73,60,56,47,58,55,102,68
Sasha Grant|58,2,31,47,51,49,42,64,68,
Scottie Wilbekin|78,-1,100,72,45,77,64,41,67,90
Sean McDonnell|60,2,87,48,65,42,62,59,76,50
Sebastian Aris|63,1,69,55,61,73,45,43,89,90
Sebastian Herrera|73,-3,100,57,40,65,67,50,75,83
Sediq Garuba|53,-2,25,41,41,45,98,65,63,
Sekou Doumbouya|68,0,100,63,73,58,62,65,50,74
Semi Ojeleye|71,1,100,54,59,47,49,55,72,66
Sergi García|65,0,31,47,40,59,42,41,72,73
Sergi Huguet|48,3,56,40,56,43,60,41,45,63
Sergi Martínez|64,1,87,41,63,47,57,41,58,70
Sergi Quintela|62,2,50,46,52,79,99,41,43,74
Sergio Cecilia|48,-2,63,41,51,40,45,45,56,71
Sergio Llull|68,0,52,62,51,79,83,41,67,97
Sergio Rodríguez|55,-2,15,40,51,40,60,41,52,86
Sertac Sanli|62,0,54,51,68,40,54,73,76,74
Sesan Russell|59,1,65,53,47,71,62,41,76,55
Shane Larkin|78,-3,81,62,40,68,70,41,84,89
Shaquielle McKissic|67,1,47,55,44,62,73,41,81,68
Shavar Reynolds Jr|74,3,91,60,43,75,45,41,93,82
Shavon Shields|79,1,100,65,65,57,58,43,74,83
Shilo Jackson|60,-2,55,51,73,41,55,71,47,66
Silvano Merlo|64,4,93,41,69,89,98,43,42,61
Simisola Shittu|68,0,40,63,78,42,73,47,65,61
Simon Birgander|68,1,73,55,82,62,46,80,51,64
Simonas Lukosius|65,-1,52,50,53,46,44,41,83,
Souley Boum|71,0,36,78,47,73,46,41,66,83
Spencer Littleson|62,-2,89,57,42,47,62,45,76,82
Stanley Umude|68,-3,100,54,64,42,74,61,87,62
Stanley Whittaker|65,1,57,57,53,70,67,41,65,55
Stefan Dordevic|65,-1,41,59,79,48,44,70,51,44
Stefan Joksimovic|68,0,100,58,59,70,65,58,57,62
Stefan Smith|68,0,76,55,41,77,71,41,66,92
Sterling Brown|76,-1,100,64,62,61,64,60,92,73
Swann Penda|61,-1,48,46,61,55,53,41,44,45
Sylvain Francisco|80,-1,100,72,52,86,54,62,58,65
T.J. Crockett|71,-2,83,66,57,65,44,54,63,76
T.J. Leaf|64,1,42,51,71,46,42,55,66,76
T.J. Warren|77,-3,68,75,65,47,73,50,67,70
TJ Bamba|66,1,83,58,59,45,66,65,71,64
TJ Shorts|81,0,100,83,50,95,68,47,63,72
TaShawn Thomas|63,0,42,50,57,48,40,66,78,64
Tadas Sedekerskis|75,2,96,60,79,49,51,47,92,86
Tai Odiase|69,-1,71,64,52,40,51,88,51,46
Talen Horton-Tucker|80,0,100,78,69,71,61,62,52,86
Tamenang Choh|64,-5,69,42,61,43,62,45,61,50
Tanner McGrew|59,0,88,43,60,55,45,59,66,65
Tanor Ngom|63,3,47,70,91,41,41,87,47,71
Terrell Carter|67,0,60,57,80,49,65,97,51,60
Terrence Bieshaar|51,-2,12,40,42,40,40,41,47,47
Terry Tarpey|69,2,71,40,61,65,103,60,59,62
Tevin Brown|71,1,100,67,61,71,67,49,63,61
Theo Maledon|82,1,100,87,64,92,51,58,86,93
Thomas Klepeisz|65,0,47,49,40,72,56,41,73,86
Thomas Walkup|69,-2,52,41,52,81,79,41,65,96
Tim Abromaitis|66,0,100,46,72,46,61,66,75,80
Tim Schneider|63,0,37,59,55,41,41,71,75,50
Timmy Allen|73,4,100,81,59,68,70,46,71,66
Timothé Luwawu-Cabarrot|73,-4,100,73,54,51,54,41,71,83
Tobias Borg|58,0,71,47,52,71,60,43,63,73
Todd Withers|68,0,62,58,67,44,53,62,84,72
Tomas Dimsa|64,-1,45,53,44,45,54,49,59,64
Tomas Satoransky|72,4,100,41,64,87,61,50,77,60
Tommaso Baldasso|68,0,23,58,69,65,76,41,66,
Toms Leimanis|59,-5,89,45,41,60,45,43,67,82
Toni Nakic|68,-1,33,46,64,42,88,41,66,78
Toni Naspler|55,-1,24,42,62,55,70,41,73,
Tony Taylor|63,2,45,55,40,80,59,41,58,83
Tonye Jekiri|76,-1,74,63,75,54,82,75,51,55
Tornike Shengelia|74,-1,84,63,68,61,54,73,69,78
Tosan Evbuomwan|70,-3,85,50,78,60,54,65,50,56
Trae Bell-Haynes|72,3,80,76,64,88,57,59,93,67
Travis Munnings|56,2,77,40,78,43,43,43,67,57
Tre'Shawn Thurman|70,-1,65,57,72,53,84,62,46,55
Tremont Waters|76,-2,98,64,40,88,99,50,56,77
Trent Forrest|70,0,83,42,51,76,79,60,51,66
Trent Frazier|74,0,100,59,41,75,73,41,67,88
Trevion Williams|69,0,64,55,98,75,53,62,44,50
Trevor Hudgins|64,0,57,49,55,59,56,41,63,70
Trey Woodbury|67,-2,79,53,64,65,65,66,56,51
Tryggvi Hlinason|76,2,87,58,88,62,54,80,51,61
Tyler Cavanaugh|69,0,61,61,64,54,42,47,89,94
Tyler Kalinoski|67,-2,58,48,52,54,75,41,81,77
Tyler Stephenson|55,-1,78,48,42,42,58,43,67,69
Tyrese Martin|73,-2,100,58,75,56,65,55,67,65
Tyrese Samuel|69,0,32,67,80,42,73,78,51,79
Tyrique Jones|75,0,76,66,83,59,64,41,51,69
Tyson Carter|78,-1,100,71,47,74,76,50,77,81
Tyson Etienne|75,-2,67,79,40,71,54,41,69,62
Tyson Ward|75,1,100,50,62,65,76,60,69,51
Tyty Washington Jr.|78,-1,93,62,60,76,58,55,77,76
Ugo Doumbia|64,1,51,42,64,76,107,58,43,62
Umoja Gibson|71,3,100,68,48,76,66,47,85,80
Unai Mendikote|59,5,83,45,65,43,52,43,69,54
Urald King|64,1,68,44,69,41,56,54,64,75
Urban Kroflic|64,0,46,50,61,60,91,47,58,64
Uros Trifunovic|65,0,89,47,55,43,45,41,59,52
Vasilije Micic|79,-1,100,65,50,86,49,41,58,86
Vasilije Vucetic|56,3,74,45,76,46,45,70,46,75
Vassilis Toliopoulos|68,-1,50,62,45,71,50,41,65,73
Vince Hunter|72,1,100,74,80,51,84,78,51,56
Vitor Benite|61,-2,93,54,40,55,49,43,74,80
Vladimer Slaridze|53,-1,51,41,75,44,47,55,43,73
Vladimir Lucic|74,2,86,46,56,65,46,50,62,100
Vlatko Cancar|69,1,31,54,67,41,49,41,85,54
Víctor Aguilar|55,-1,5,45,49,75,40,41,47,
Wade Baldwin|80,0,100,64,60,87,70,50,46,73
Wendell Moore Jr|78,1,100,71,69,57,73,55,75,75
Wenyen Gabriel|73,-2,64,62,73,42,82,71,51,64
Wes Iwundu|67,1,87,55,69,42,49,67,88,81
Wesley Dreamer|61,-4,93,44,66,42,45,43,72,41
Wesley Van Beck|68,2,100,68,52,51,60,48,82,81
Wildens Leveque|62,1,89,44,91,41,45,83,93,51
Wilhelm Falk|63,-1,51,43,74,53,63,59,43,71
Will Clyburn|76,2,100,62,64,57,58,55,69,86
Will Rayman|60,0,17,40,72,44,102,68,51,
William Christmas|67,0,50,53,69,65,81,64,74,86
Willy Hernangómez|71,-5,61,59,85,40,49,77,51,56
Xabi Beraza|52,-1,5,40,40,40,40,41,47,
Xabi López-Arostegui|70,-1,33,51,72,41,88,41,63,73
Xabi Oroz|55,5,93,40,67,75,78,63,47,43
Yam Madar|80,0,100,70,45,89,58,50,75,83
Yannick Kraag|64,0,48,46,69,41,46,49,47,64
Yigitcan Saybir|66,0,43,53,61,47,42,54,73,45
Yogi Ferrell|77,0,71,61,53,92,67,47,74,93
Yordan Minchev|65,1,61,46,88,54,87,49,51,52
Yovel Zoosman|65,1,73,43,59,45,76,41,66,80
Yunio Barrueta|64,2,81,58,51,46,46,54,64,61
Yves Pons|67,0,37,47,66,40,82,77,73,61
Zach Copeland|76,1,74,85,60,78,62,41,76,83
Zach LeDay|78,2,100,65,71,42,45,55,79,98
Zach Nutall|70,-2,70,68,51,61,71,41,47,63
Zach Perrin|72,2,83,66,77,59,60,76,51,44
Zachary Seljaas|74,-1,89,61,64,69,53,41,69,76
Zaire Williams|57,-1,71,48,53,53,81,41,63,71
Zeke Soumbey-Alley|54,1,49,55,47,67,65,41,81,76
Ziga Samar|65,-1,91,49,58,85,57,41,67,80
Álex Blanco|50,-2,41,42,47,69,78,41,43,41
Álex Galán|61,1,66,43,60,45,69,70,56,77
Álex Reyes|67,4,84,63,56,40,49,41,76,78
Álvaro Cárdenas|68,-1,100,50,49,90,62,45,81,69
Álvaro Martínez|60,1,73,43,66,43,55,55,95,78
Álvaro Muñoz|51,-1,44,40,52,40,45,45,52,65
Ángel Comendador|51,0,12,40,73,53,40,67,47,51
Aaron Towo-Nansi|65,0,41,51,49,73,78,53,57,81
Abdoulaye N'Doye|70,0,27,46,56,88,98,66,50,90
Adam Lukes|64,0,35,42,47,55,81,41,59,68
Adama Sanogo|74,0,47,74,84,41,41,77,62,74
Aden Báez|50,0,25,41,51,40,47,41,46,66
Akos Keller|56,0,25,40,72,45,47,61,50,53
Aleksa Kovacevic|62,0,18,69,52,71,88,41,65,74
Aleksandar Lazic|60,0,27,45,51,46,61,41,70,61
Aleksandar Stoimenov|62,0,67,57,49,54,67,62,57,55
Aleksej Nikolic|64,0,35,41,41,62,52,41,62,92
Alen Omic|69,0,36,59,101,61,44,41,50,51
Alen Smailagic|71,0,37,74,65,65,44,83,92,77
Alex Ducas|58,0,44,40,51,41,62,66,52,
Alexandros Nikolaidis|63,0,21,55,60,96,98,41,71,76
Alijah Comithier|68,0,37,71,67,40,49,53,99,81
Aljami Durham|64,0,43,55,42,72,65,41,61,65
Amadou Fall|63,0,20,55,62,72,45,63,69,73
Amar Gegic|58,0,28,43,40,62,78,58,43,62
Amit Gershon|63,0,29,53,47,45,45,41,83,90
Amit Menachem|63,0,9,43,76,90,58,41,70,
Andras Tanoh Dez|60,0,18,50,61,45,45,63,56,87
Andre Bessa|53,0,8,40,40,75,64,41,53,
Anthony Hickey|71,0,95,49,52,87,81,41,63,43
Anthony Wrzeszcz|55,0,22,40,40,42,62,41,46,
Antonio Sikiric|63,0,33,42,76,42,45,71,59,71
Armaan Franklin|64,0,44,48,42,41,78,53,46,61
Arturas Gudaitis|66,0,39,63,79,42,41,74,50,50
Ata Kahraman|59,0,35,43,51,65,73,54,65,47
Augustas Marciulionis|69,0,38,69,52,84,58,53,81,60
Bakary Dibba|72,0,29,57,81,46,69,76,58,72
Ben Gregg|69,0,41,55,69,42,49,68,65,60
Benedek Varadi|69,0,48,53,51,82,45,41,73,74
Benjamin Sene|64,0,30,61,47,87,45,41,52,
Berkan Durmaz|60,0,21,47,84,43,69,63,63,60
Blazej Kulikowski|57,0,45,40,42,43,44,41,56,68
Bobe Nicolescu|58,0,50,40,44,40,59,47,65,42
Boris Bodrozic|54,0,6,40,80,64,40,41,50,
Borna Kapusta|59,0,14,41,40,67,40,41,65,73
Boubacar-Sidy Traore|53,0,3,40,47,40,40,41,50,
Brandon Angel|70,0,35,77,74,49,78,76,90,73
Brandon Johns|65,0,30,51,69,42,47,53,102,56
Brendan Terry|62,0,18,42,69,51,88,76,50,54
Bruno Cingala-Mata|54,0,10,40,65,40,99,41,50,
Bugrahan Tuncer|60,0,19,60,51,72,72,41,71,76
Can Korkmaz|55,0,5,40,40,47,81,41,50,
Cassius Winston|64,0,35,54,40,86,44,41,50,92
Cedric Henderson JR|75,0,62,78,60,68,62,66,90,69
Cesare Edwards|58,0,15,53,72,57,40,71,50,54
Childe Dundao|66,0,40,62,40,74,61,41,70,62
Chimezie Metu|72,0,46,66,76,51,47,71,67,78
Christian Bishop|66,0,62,57,75,55,59,86,43,69
Claudell Harris Jr.|65,0,18,53,50,51,98,41,69,71
Clifford Omoruyi|64,0,13,43,62,53,49,41,50,54
Corey Allen-Williams|65,0,42,59,41,54,47,41,73,94
Cory Joseph|72,0,100,52,40,69,49,41,96,88
D'Mitrik Trice|58,0,16,41,40,77,64,41,58,
D.J. Brewton III|72,0,50,61,59,61,61,58,63,71
D.J. Burns Jr.|63,0,33,64,62,64,45,71,50,68
Daeshon Francis|66,0,39,48,63,67,49,53,50,54
Dalibor Ilic|64,0,29,53,77,65,75,74,50,65
Dalibor Vlk|57,0,10,64,40,40,40,41,69,
Daniel Keppeler|60,0,23,53,75,41,79,93,75,59
Danilo Nikolic|65,0,39,60,71,46,44,41,74,74
Dario Šarić|80,0,100,61,78,64,51,41,69,86
Darius Days|70,0,15,64,75,40,47,41,80,
Darrion Trammell|63,0,31,55,47,71,98,41,64,67
David Bohm|55,0,10,48,60,47,61,41,50,60
David Duke|68,0,41,54,72,71,95,61,71,70
David Okwera|57,0,47,40,68,41,65,71,44,
Davide Alviti|66,0,43,45,62,72,75,53,62,60
Dayvion McKnight|72,0,79,55,47,80,84,43,56,73
Deandre Pinckney|70,0,8,42,92,40,64,41,50,
Deane Williams|65,0,68,42,64,42,76,81,56,53
Dejan Kravic|57,0,32,48,74,70,45,82,47,56
Demarcus Demonia|66,0,14,46,60,43,85,66,79,
Derek Ogbeide|65,0,30,50,76,41,90,78,50,50
Derrick Williams|67,0,31,55,55,53,64,66,67,58
Devante Jones|71,0,40,63,52,75,79,41,75,66
Devin McGlockton|66,0,35,51,84,55,44,53,59,64
Devin Robinson|76,0,83,71,76,54,82,62,66,71
Digue Diawara|63,0,35,42,74,42,52,76,58,57
Dimitar Dimitrov|62,0,39,42,40,44,79,47,59,75
Dimitris Flionis|59,0,26,40,40,75,72,41,50,
Dimitris Katsivelis|64,0,35,43,63,65,52,71,44,54
Dinos Mitoglou|71,0,42,64,77,57,76,41,50,61
Dominic Lockhart|58,0,36,40,42,54,84,47,47,
Dominik Dolic|58,0,6,43,66,73,100,41,50,60
Donta Scott|66,0,46,51,57,47,47,53,64,64
Dorde Topolovic|62,0,23,46,79,61,52,61,50,88
Dovydas Romancenko|63,0,57,47,55,40,41,41,90,68
Dragan Apic|67,0,20,71,70,44,57,41,51,87
Dusty Hannahs|63,0,31,45,45,47,41,53,56,
Dyshawn Pierre|63,0,28,40,74,51,47,79,50,
Efton Reid|65,0,42,45,94,55,41,64,51,64
Emmanuel Wembi|54,0,18,42,70,40,70,71,47,
Erikas Venskus|60,0,42,41,61,43,50,54,65,41
Ethan Price|62,0,46,50,72,48,44,73,59,60
Francisco Amiel|50,0,17,42,40,49,45,41,56,76
Frank Bartley|73,0,47,71,55,72,72,41,65,90
Frantisek Rylich|60,0,29,42,40,62,69,41,65,
Gael Bonilla|66,0,57,41,73,70,59,66,42,54
Georgios Gkiouzelis|58,0,24,41,42,42,44,41,102,
Georgios Kalaitzakis|55,0,3,68,42,40,40,41,50,
Georgios Tsalmpouris|57,0,14,48,52,53,40,41,69,
Giannoulis Larentzakis|63,0,23,41,57,68,78,61,49,68
Goncalo Delgado|64,0,27,63,80,42,47,66,50,66
Grayson Murphy|67,0,40,43,63,99,81,68,56,68
Greg Brown III|67,0,13,60,69,40,90,92,50,57
Gytis Masiulis|62,0,24,54,70,51,52,71,75,73
Gytis Radzevicius|73,0,48,59,75,57,52,41,84,77
Haris Delalic|66,0,30,59,64,41,67,78,70,90
Hason Ward|64,0,18,45,84,65,104,61,56,63
Hugo Yimga-Moukouri|66,0,41,54,66,41,49,61,64,64
Hunter Hale|70,0,48,76,51,73,45,53,78,80
Ignas Urbonas|54,0,4,72,91,40,40,41,50,
Igor Drobnjak|66,0,30,58,49,77,47,41,83,73
Iris Ikangi|59,0,29,40,51,43,45,41,60,
Isaac Davidson|70,0,31,62,53,47,47,41,81,90
Isaiah Mobley|67,0,29,46,69,40,60,59,58,50
Isaiah Moses|63,0,6,48,40,74,40,41,51,
Isaiah Roby|64,0,32,47,60,46,98,79,78,68
Ismael Kamagate|65,0,31,58,76,74,81,81,50,58
J'Wan Roberts|67,0,25,57,90,41,81,88,50,53
JT Thor|73,0,46,66,69,44,72,71,78,76
Ja'Borri McGhee|69,0,12,85,81,77,49,41,79,69
Jacari White|62,0,24,66,44,61,64,68,72,77
Jack Kayil|68,0,22,77,62,100,98,63,71,70
Jacob Knauf|57,0,39,45,64,41,42,75,61,94
Jaime Echenique|63,0,23,72,82,46,44,86,50,55
Jakob Lang|53,0,5,40,82,40,40,41,50,
Jakub Niziol|68,0,62,55,56,59,56,54,61,74
Jakub Tuma|66,0,41,50,44,83,61,41,82,74
Jalen Adams|66,0,15,44,40,51,69,67,51,
Jalen Finch|73,0,38,75,40,82,98,61,85,76
Jalon Pipkins|69,0,44,61,47,65,90,41,71,68
Jalyn McCreary|69,0,75,58,67,48,62,71,63,57
James Woodard|67,0,41,58,51,62,44,41,76,71
Jaromir Bohacik|64,0,33,48,47,65,52,41,52,73
Jarrod West|64,0,11,54,40,77,110,41,50,67
Javante McCoy|76,0,79,78,55,70,67,47,56,82
Javian McCollum|66,0,31,76,40,65,47,41,76,73
Javonte Smart|70,0,87,63,52,70,47,58,61,88
Jayden Pierre|69,0,14,72,41,51,40,79,88,70
Jaylen Barford|73,0,47,77,62,65,44,66,81,73
Jaylen Hands|71,0,49,66,63,77,72,47,56,68
JeQuan Lewis|61,0,13,40,53,96,47,41,50,54
Jeff Garrett|67,0,37,57,67,42,49,53,70,68
Jehloni James|62,0,33,41,60,41,52,77,51,51
Jerome Robinson Jr.|66,0,39,54,51,65,64,53,60,77
Jo Van Buggenhout|59,0,8,43,51,42,40,41,50,55
Joan Sastre|58,0,34,43,47,44,90,41,71,
Joao Guerreiro|53,0,4,42,69,40,40,41,50,
Joe Bryant Jr.|65,0,37,64,53,75,81,41,64,72
Joe Petrakis|56,0,3,66,89,40,40,106,50,
Joe Thomasson|67,0,21,43,61,71,44,41,66,
Joe Wieskamp|69,0,43,64,68,43,61,53,74,50
Joel Aminu|68,0,47,55,47,73,85,53,58,64
Joel Armotrading|63,0,25,42,78,40,40,93,50,89
Joel Murray|70,0,43,70,40,84,100,41,75,73
Joel Scott|75,0,84,60,66,44,59,58,74,53
John Egbunu|63,0,30,53,79,40,56,41,51,49
John Ittounas|59,0,15,47,55,42,40,41,93,
John-Michael Wright|62,0,31,71,57,64,40,58,69,59
Johnathan Williams|60,0,8,41,83,42,95,77,50,
Jonas Mattisseck|62,0,34,40,59,53,52,41,63,
Jonathan Baehre|60,0,22,40,61,40,79,61,60,
Jordan Ford|66,0,32,65,40,88,45,58,70,73
Jordan Jones|65,0,38,61,47,77,79,41,66,54
Jordan Wright|66,0,28,51,45,55,93,41,60,75
Joshua O'Garro|64,0,46,40,77,41,67,66,46,
Joshua Obiesie|58,0,27,43,49,59,44,61,47,79
Joshua Patton|63,0,37,41,77,47,64,77,50,46
Julius Bohmer|54,0,13,42,40,42,52,41,52,73
Justice Sueing|68,0,27,55,64,43,61,41,77,
Justin Bean|70,0,26,62,78,57,49,68,82,61
Justin Edler-Davis|69,0,45,62,75,46,58,66,73,68
Justin McKoy|68,0,53,51,47,51,69,58,80,71
Juwan Gray|64,0,38,46,69,40,49,87,56,61
KJ Simpson Jr.|70,0,38,62,65,71,58,41,56,66
Kamaka Hepa|63,0,36,51,51,42,44,53,76,57
Kamil Svrdlik|55,0,22,40,69,51,45,63,50,
Karl Chavis|73,0,20,59,63,41,72,41,81,79
Karolis Lukosiunas|58,0,32,41,40,59,50,54,59,
Kassim Nicholson|61,0,43,42,67,40,44,58,43,73
Kay Bruhnke|65,0,37,56,63,45,41,68,70,67
Kevin Bercy|58,0,48,41,75,40,45,45,47,54
Kevin Knox|68,0,38,65,52,59,69,76,82,70
Kevin Tumba|64,0,39,40,80,57,64,77,50,51
Keyshawn Feazell|57,0,6,42,66,40,72,41,50,
Khalif Battle|68,0,28,70,45,60,47,41,90,78
Kihei Clark|61,0,11,70,57,95,107,41,50,83
Konstantin Toshkov|69,0,91,43,49,61,62,41,66,84
Kostas Papadakis|59,0,23,42,70,71,64,41,52,65
Kristian Kullamae|66,0,69,60,50,69,71,47,51,75
Kristof Bognar|65,0,32,48,75,43,44,63,84,68
Landers Nolley II|68,0,30,60,51,53,78,41,67,68
Landrius Horton|66,0,86,53,44,64,47,43,58,53
Lars Thiemann|54,0,16,40,40,40,40,63,50,47
Lazar Stefanovic|73,0,47,74,55,67,47,66,69,77
Len Schoormann|64,0,43,48,40,62,44,53,60,64
Leon Kratzer|56,0,23,40,77,40,67,68,50,
Lester Medford|70,0,41,72,40,87,69,53,81,79
Letto Van Drom|57,0,22,40,56,42,40,41,52,87
Linus Trettin|56,0,16,40,63,42,47,41,50,
Lorenzo Uglietti|61,0,31,40,45,92,81,41,57,41
Lovro Gnjidic|60,0,7,53,40,83,98,78,50,64
Lovro Mazalin|73,0,46,60,79,74,72,58,50,51
Lubos Kovar|63,0,40,43,62,55,58,76,58,68
Luca Severini|66,0,22,53,61,70,79,63,93,62
Lucas Dussoulier|61,0,24,44,50,42,64,41,58,
Lucas Goldenberg|60,0,8,40,59,42,40,41,50,
Luka Cerovina|62,0,26,43,51,68,72,41,65,59
Luka Scuka|67,0,29,42,77,42,86,76,52,51
Lukas Lekavicius|59,0,12,45,40,83,49,41,50,
Lynn Kidd|68,0,37,69,77,54,49,41,50,68
Malcolm Cazalon|68,0,29,64,60,79,98,41,59,73
Malcolm Hill|68,0,63,62,47,46,67,47,62,73
Malik Parsons|70,0,57,66,45,59,65,41,56,74
Malte Delow|67,0,36,51,69,67,82,41,76,73
Manos Chatzidakis|55,0,24,40,62,40,40,68,50,60
Marko Jeremic|62,0,32,45,40,42,45,41,84,
Marko Tofoski|61,0,19,55,62,68,72,41,75,70
Markus Loncar|56,0,17,53,74,41,47,66,50,68
Martez Brown|61,0,17,43,86,42,79,66,50,42
Martin Hermannsson|67,0,25,64,40,90,85,41,81,79
Martin Kriz|61,0,37,46,64,49,61,41,71,42
Martynas Pacevicius|66,0,61,59,76,47,50,70,46,45
Martynas Paliukenas|55,0,5,40,40,47,40,41,50,
Matas Jogela|65,0,27,59,42,65,69,68,78,75
Matt Coleman III|63,0,27,40,45,84,98,58,50,
Matt Lewis|65,0,37,49,51,57,75,63,56,66
Matteo Librizzi|60,0,28,50,41,57,47,41,61,71
Matthieu Gauzin|51,0,30,43,40,57,62,51,50,90
Mauro Villa|55,0,7,40,72,40,100,41,50,
Maxence Lemoine|68,0,35,57,40,82,45,41,63,68
Maxwell Lewis III|68,0,58,70,67,53,88,58,71,75
Melvin Jostmann|58,0,23,40,70,42,67,41,50,88
Messi Yangala|68,0,7,40,51,90,109,41,50,
Metecan Birsen|67,0,45,43,80,57,46,41,66,78
Michael Caffey|64,0,42,50,41,92,90,41,75,80
Michael Devoe|63,0,41,43,51,61,40,53,56,55
Michael Kessens|64,0,29,54,88,43,44,58,50,69
Miguel Queiroz|62,0,41,40,74,68,69,61,50,63
Milos Ilic|59,0,58,41,70,42,67,70,51,51
Milutin Vujicic|57,0,6,41,40,40,40,81,50,
Miralem Halilovic|63,0,16,65,59,42,100,63,50,54
Mitchell Saxen|65,0,31,42,85,57,67,53,50,58
Mo Soluade|63,0,37,40,51,88,53,41,51,93
Mohamed Diarra|70,0,31,62,90,45,55,77,77,59
Mylik Wilson|66,0,35,42,77,80,98,53,56,92
Nana Owusu-Anane|66,0,43,41,81,46,75,78,62,54
Nate Pierre-Louis|61,0,20,43,40,47,99,41,53,44
Nate Renfro|63,0,33,43,67,72,88,79,50,53
Nathan Knight|66,0,37,53,75,51,95,81,46,72
Neftali Difuidi|69,0,42,59,69,64,69,58,74,62
Nelly Joseph|71,0,46,57,80,41,58,81,50,47
Netanel Artzi|59,0,28,41,40,46,44,41,57,46
Nevio Bennefeld|54,0,15,40,60,41,40,68,50,66
Nick Stampley|58,0,7,43,69,40,98,41,57,
Niels De Ridder|58,0,5,79,85,46,40,41,50,60
Nijel Pack|64,0,21,60,52,87,45,41,85,62
Nikola Ivanovic|63,0,12,40,45,45,93,71,52,
Nikola Manojlovic|65,0,37,48,75,62,41,61,64,45
Nikola Radicevic|62,0,31,40,40,77,49,41,51,
Nikolay Grozev|56,0,25,41,40,51,59,41,43,
Noah Carter|66,0,36,45,69,45,58,53,47,58
Noah Freidel|65,0,37,54,63,42,75,41,75,73
Noah Locke|62,0,40,54,40,41,49,41,66,94
Noel Coleman|67,0,41,61,47,57,69,53,67,81
Omar Payne|66,0,42,48,69,42,41,109,50,50
Oskaras Pleikys|56,0,9,41,77,51,40,41,50,75
Otis Livingston|70,0,22,65,44,75,69,41,74,
Oumar Ballo|59,0,21,51,73,40,40,79,50,51
Pablo Córdoba|51,0,55,42,51,49,49,41,46,70
Patrick Heckmann|61,0,29,40,67,41,55,41,64,
Patrick Richard|59,0,22,44,61,41,81,41,78,53
Patrick Samoura|62,0,25,40,57,62,98,41,52,66
Patrick Whelan|63,0,40,42,66,43,44,53,77,
Paul Lacombe|62,0,28,40,56,87,107,41,44,52
Paul Scruggs|69,0,80,49,57,79,65,64,81,77
Pauly Paulicap|63,0,15,55,101,51,85,95,50,54
Pavlin Ivanov|61,0,35,43,40,61,47,41,65,81
Petar Kovacevic|62,0,30,44,72,45,55,41,44,71
Peter Hemschemeier|60,0,15,43,56,57,49,41,51,
Philipp Herkenhoff|66,0,19,68,63,67,75,74,99,68
Race Thompson|69,0,38,67,80,44,65,93,76,61
Renato Serdarusic|58,0,18,40,65,51,40,63,51,
Riccardo Rossato|59,0,5,74,40,86,110,41,73,
Riccardo Visconti|66,0,27,63,53,51,99,41,72,73
Richard Balint|64,0,43,54,40,62,69,41,70,
Rickey McGill|67,0,51,48,41,79,95,58,43,68
Ricky Lindo Jr.|64,0,30,41,70,45,55,72,57,65
Rivaldo Soares|65,0,21,42,55,40,44,78,45,69
Rob Edwards|62,0,16,50,40,46,91,41,65,
Robert Lee Bonham III|68,0,29,67,61,79,85,41,65,63
Roko Badzim|64,0,46,43,42,70,44,41,67,47
Roman Penn|68,0,45,45,45,99,58,41,43,64
Ronaldo Segu|69,0,29,57,42,97,69,41,52,70
Ryan Moffatt|66,0,51,44,52,42,55,47,62,96
Sam Alajiki|65,0,24,48,64,40,67,78,50,89
Sam Griesel|65,0,35,51,64,42,52,61,97,68
Sam Iorio|56,0,15,40,71,40,47,41,69,
Sandro Antunovic|59,0,17,53,69,40,45,76,75,
Sehmus Hazer|64,0,42,43,45,75,55,66,61,64
Selim Fofana|61,0,72,47,42,67,42,47,53,52
Selom Mawugbe|64,0,69,40,83,54,76,90,51,61
Sergio Llorente|55,0,39,41,40,75,44,41,72,55
Shahar Amir|64,0,43,48,42,45,55,53,60,76
Shoham Gat|58,0,6,40,67,97,75,41,50,
Simas Jarumbauskas|70,0,65,60,71,49,59,41,68,75
Sitraka Raharimanantoanina|61,0,27,41,69,60,72,86,60,68
Speedy Smith|66,0,35,41,57,97,52,53,57,79
Stefan Lazarevic|61,0,27,48,66,42,72,61,46,71
Stefan Nikolic|66,0,37,58,52,42,61,41,58,78
Strahinja Gavrilovic|68,0,12,79,69,45,104,41,50,74
T.J. Holyfield|64,0,34,42,63,61,82,71,46,57
Tanner Omlid|66,0,35,46,75,55,110,61,58,
Tarik Phillip|68,0,43,54,50,81,88,62,43,56
Tauras Jogela|64,0,32,51,69,44,41,47,63,90
Thad McFadden|55,0,28,48,40,47,55,41,57,73
Thomas Bropleh|66,0,46,54,57,60,52,53,67,95
Thomas Heurtel|69,0,27,46,40,99,98,41,46,76
Thomas Kennedy|66,0,71,62,73,41,42,54,51,41
Tibor Pleiss|69,0,34,58,81,57,52,53,97,
Till Pape|69,0,71,57,71,51,42,47,89,72
Timo Lanmüller|56,0,14,41,40,41,88,41,58,
Tomas Woldetensae|59,0,30,40,42,57,90,41,47,56
Tommy Kuhse|72,0,29,72,61,95,91,41,60,77
Tony Snell Jr.|61,0,27,40,40,41,61,41,90,89
Travis Harper II|62,0,24,48,69,67,93,41,59,59
Tre Mitchell|66,0,36,55,73,51,52,61,64,76
Trevon Scott|64,0,42,43,55,54,41,72,70,78
Troy Caupain|73,0,25,64,60,80,64,41,77,68
Ty Nichols|73,0,47,76,52,83,98,58,79,82
Tymoteusz Sternicki|63,0,44,50,71,49,73,70,70,66
Tymu Chenery|64,0,37,47,47,40,61,76,63,73
Tyrell Roberts|65,0,59,76,57,71,49,41,75,76
Tytan Anderson|65,0,34,42,80,61,52,63,50,45
Ulrich Chomche|65,0,52,48,89,41,65,90,51,43
Uros Plavsic|74,0,53,67,93,69,67,79,51,60
Uros Rosic|59,0,23,42,51,40,49,41,67,
Victor Sanders|65,0,12,58,40,46,52,41,93,
Vigo Bart|58,0,8,58,40,55,40,41,93,
Vincent Kesteloot|69,0,42,56,74,42,61,41,73,57
Vladyslav Voytso|60,0,21,40,64,47,72,41,44,87
Vojtech Hruban|64,0,29,55,50,54,44,74,66,76
Will Carius|65,0,35,51,63,42,95,71,71,56
William McDowell-White|61,0,12,61,64,64,40,41,58,
William Pfister|58,0,8,40,97,41,58,41,50,
Xavier Castaneda|70,0,48,72,41,90,55,41,66,71
Xeyrius Williams|67,0,46,43,73,42,64,58,56,68
Yair Kravits|60,0,31,40,60,79,55,63,61,56
Yuval Hochstadter|63,0,29,53,43,49,58,66,82,47
Zack Bryant|68,0,47,48,40,75,85,58,67,54
Zed Key|68,0,42,50,81,46,41,66,50,57
Zoltan Perl|74,0,49,85,64,71,52,58,98,82
AJ Bates|62,2,31,44,56,76,88,51,46,70
AJ Brown|58,-5,7,43,40,49,40,72,64,
Aaron Hunkin-Claytor|57,-3,15,40,40,73,67,41,49,
Abdi Bashir Jr.|62,0,69,55,41,46,43,43,84,83
Abdou Toure|64,3,39,53,61,46,55,75,45,67
Abdramane Siby|59,3,44,41,53,40,60,77,49,51
Acaden Lewis|63,5,80,43,56,77,65,51,42,56
Ace Glass|66,-1,71,59,52,62,58,46,63,71
Ace Reiser|54,-4,7,40,51,74,40,41,43,
Adam Oumiddoch|60,3,28,43,71,40,73,51,62,51
Aden Holloway|65,0,77,58,41,67,49,43,97,92
Adonis Ratliff|67,5,60,54,73,46,79,88,67,66
Adrian Wooley|63,3,80,50,60,60,52,41,73,73
Aiden Sherrell|65,5,80,50,75,42,58,76,77,73
Aiden Tobiason|57,-3,10,41,56,61,40,41,64,
Alec Anigbata|59,2,79,43,52,41,45,56,43,60
Alex Condon|67,5,80,48,78,75,58,78,73,51
Alex Lloyd|64,5,38,55,40,69,78,64,76,64
Alex Samodurov|61,2,34,42,72,42,44,70,69,94
Alex Wilkins|62,1,70,47,40,62,70,43,66,78
Alijah Arenas|67,3,80,65,47,51,62,62,78,68
Amari Allen|68,-1,80,57,67,76,52,59,71,76
Amari Barrett|59,2,16,43,78,55,95,59,46,51
Amari Evans|61,2,50,43,64,46,52,46,56,76
Amarri Monroe|67,5,66,58,69,49,79,62,74,66
Anderson Diaz|61,5,34,46,40,61,99,41,57,60
Andrej Stojakovic|72,5,70,78,67,68,44,66,58,71
Angelo Brizzi|63,-1,32,45,42,67,78,66,62,69
Ant Brown Jr.|62,5,49,55,61,79,52,46,66,73
Antione West Jr|62,5,80,53,42,65,45,43,66,60
Anton Bonke|64,1,38,45,86,41,41,72,49,54
Arafan Diane|61,4,45,43,68,42,44,78,49,54
Arturas Butajevas|54,-1,7,44,101,62,40,73,49,69
Austin Goosby|63,3,80,41,65,73,81,51,67,71
Avery Brown|60,-5,17,40,68,61,65,41,49,
Azavier Robinson|64,5,54,48,51,62,88,51,66,92
Babacar Faye|61,-1,17,43,72,42,44,70,49,44
Babacar Sane|63,0,34,53,69,45,44,41,63,81
Bangot Dak|65,5,46,56,78,44,45,88,79,55
Bassala Bagayoko|58,-1,22,40,76,40,55,82,49,41
Berke Buyuktuncel|64,1,72,43,73,49,52,76,91,75
Billy Richmond III|67,0,80,54,60,65,78,75,71,61
Blake Fagbemi|56,-3,10,42,64,65,98,66,64,
Bo Ogden|56,-1,31,40,52,43,73,51,45,68
Boogie Fland|61,0,29,41,41,67,78,51,75,54
Boyuan Zhang|53,-3,10,43,40,40,40,41,70,
Braden East|62,1,37,44,77,41,43,75,49,57
Braden Huff|66,2,80,54,66,55,58,62,42,60
Braedan Lue|59,-2,46,40,71,44,62,76,49,40
Brandon Garrison|67,5,57,54,71,45,70,88,67,47
Brayden Boe|60,2,37,41,63,53,87,46,58,76
Braydon Hawthorne|61,-1,46,40,65,51,62,93,49,
Braylon Mullins|66,2,80,62,47,54,55,66,67,83
Brent Bland|62,0,50,46,52,43,78,51,70,56
Brice Dessert|67,4,57,55,75,41,45,85,49,51
Brody Kozlowski|56,-4,9,40,59,44,73,68,43,
Brooks Bahr|61,5,43,40,63,76,98,56,43,70
Bruce Branch III|67,2,80,55,71,60,65,75,44,45
Bryce Jackson|54,-3,7,43,51,41,82,88,49,
Bryce James|58,-1,21,41,40,45,84,56,61,
Bryce Lindsay|64,1,79,55,44,64,49,41,63,79
Bryson Howard|64,0,30,50,69,41,62,66,56,68
C.J. Cox|61,0,80,43,61,55,45,43,58,98
Caden Pierce|60,0,76,40,73,49,47,59,82,59
Caleb Foster|62,-1,58,46,56,64,49,43,67,83
Caleb Gaskins|61,5,63,51,71,53,47,51,75,55
Caleb Holt|71,4,80,70,71,43,93,51,84,73
Caleb Ourigou|58,2,22,46,60,40,65,82,49,68
Cam Ward|63,5,54,43,78,42,73,73,49,51
Cameron Fens|63,-1,30,42,80,40,45,85,49,54
Cameron Holmes|58,1,50,41,52,42,58,59,56,74
Cameron Williams|67,4,32,45,80,42,60,101,63,45
Carlos Medlock Jr.|62,5,41,56,40,72,58,41,77,47
Carter Fisk|54,-3,10,41,52,57,82,41,43,63
Cayden Boozer|65,0,73,46,61,76,70,41,69,84
Chance Mallory|64,5,79,53,61,75,84,43,75,75
Chandler Bing|64,5,74,51,63,59,70,68,82,45
Chase McCarty|62,3,54,45,66,40,78,62,58,78
Chauncey Wiggins|62,0,42,48,60,42,45,62,68,97
Chendall Weaver|66,3,50,52,68,42,98,51,77,75
Christian Collins|63,0,52,45,70,46,55,72,82,57
Christian Fermin|58,-4,7,40,71,40,58,98,49,
Christian Harmon|59,-4,6,40,41,75,107,76,47,
Christian Reeves|64,0,25,53,80,43,45,101,49,44
Clemens Sokolov|53,-3,5,53,89,40,40,41,49,82
Coen Carr|64,1,66,44,66,49,55,88,66,62
Colben Landrew|65,2,80,46,73,49,81,70,51,70
Cole Cloer|59,3,53,43,51,41,44,66,56,68
Collin Chandler|68,5,58,70,55,61,82,62,89,86
Collins Onyejiaka|55,-3,5,51,83,40,40,106,49,
Connor Turnbull|64,5,17,62,97,65,44,107,49,73
Cooper Bowser|61,-1,74,42,70,41,45,80,49,41
Corey Hadnot II|63,0,56,47,43,65,67,43,61,58
Cruz Davis|64,1,80,44,51,70,93,43,47,59
DaKari Spear|61,-1,38,44,47,41,73,72,69,76
Dai Dai Ames|61,-2,61,53,40,49,44,41,90,61
Dallin Hall|65,3,80,48,52,79,52,59,100,57
Damarion Dennis|64,3,59,51,52,47,75,51,67,54
Dame Sarr|63,0,78,45,57,53,73,68,51,61
Daniel Jacobsen|66,0,80,53,70,55,43,85,42,73
Dante Allen|63,5,80,50,63,73,73,56,61,88
Darius Ratliff|61,5,62,45,73,43,75,96,90,74
Darren Harris|63,1,80,55,51,45,43,41,73,81
Darrion Williams|62,-1,66,42,63,60,88,51,70,77
Darryl Simmons II|59,-4,26,41,40,67,40,41,58,
David Mirkovic|63,3,20,59,63,76,47,56,70,44
David Punch|66,1,80,50,73,49,70,76,58,52
Davion Adkins|55,-2,9,45,88,45,40,82,48,61
Davion Thompson|64,-2,80,46,41,83,55,46,90,47
Davis Fogle|64,5,80,53,67,64,75,56,45,52
Dawson Baker|59,-3,24,43,40,41,45,41,66,58
De'Shayne Montgomery|64,2,18,50,66,49,98,76,70,62
DeSean Goode|58,-2,16,40,73,46,65,41,49,43
DeWayne Brown II|64,5,80,43,85,47,43,77,49,63
Dean Rueckert|56,0,15,42,66,59,44,41,58,
Dedan Thomas Jr.|65,2,80,53,41,77,60,43,81,77
Delrecco Gillespie|63,0,70,45,72,43,45,64,93,70
Dennis Parker Jr.|63,-1,26,43,69,51,87,41,45,62
Denzel Aberdeen|60,0,80,46,40,53,47,46,78,83
Derek Dixon|59,0,80,44,40,53,47,41,66,95
Deron Rippey Jr.|59,0,33,40,40,73,87,51,58,64
Devin Royal|62,-1,80,46,70,43,45,56,52,76
Divine Ugochukwu|58,-1,60,41,41,42,75,43,72,83
Domen Petrovic|59,-2,17,40,64,61,40,59,53,
Donovan Atwell|59,-4,63,43,40,42,67,51,62,85
Donovan Dent|67,-1,80,50,40,88,82,68,56,57
Dovydas Buika|54,-2,6,40,67,75,40,76,49,
Dra Gibbs-Lawhorn|64,1,78,54,43,51,65,64,46,79
Drew Fielder|66,4,62,53,69,61,55,64,59,67
Drew Scharnowski|63,1,22,43,74,55,98,64,49,46
Drew Snively|55,-3,6,44,51,55,62,41,49,
Eetu Heinonen|58,4,33,41,51,64,73,41,46,66
Egor Amosov|57,-1,18,40,59,59,62,68,57,
Egor Ryzhov|60,-2,18,53,69,40,40,56,49,57
Elijah Crawford|61,0,80,41,43,77,65,46,61,73
Elijah Gertrude|64,1,53,50,47,54,82,73,69,54
Elyjah Freeman|65,0,71,49,64,53,90,51,78,71
Enzo Shahrvin|60,0,21,40,84,41,67,92,49,43
Eric Dailey Jr.|65,0,80,51,69,61,70,46,43,52
Ethan Brown|66,4,71,49,66,73,78,41,94,76
Ethan Mgbako|54,-3,12,52,47,45,60,64,59,63
Ethan Taylor|62,5,38,43,79,41,60,90,49,67
Evan Otten|61,2,18,40,84,49,44,96,49,53
Favour Ibe|54,-3,10,41,65,40,47,102,49,44
Filip Jovic|64,5,23,62,69,51,55,56,49,54
Flory Bidunga|67,4,80,51,80,45,73,85,49,53
Francis Folefac|57,-1,12,42,73,53,45,76,49,77
Franck Kepnang|62,1,29,43,69,41,70,95,49,61
Fynn Schott|60,5,38,43,67,45,45,68,49,44
Garwey Dual|63,1,50,42,44,71,82,77,98,63
Gavin Doty|61,1,44,43,68,46,75,41,52,73
Gicarri Harris|62,1,72,48,52,51,52,41,78,64
Gunars Grinvalds|54,5,6,40,83,42,40,41,49,
Ian Jackson|65,4,74,60,51,47,52,51,56,97
Ian Platteeuw|61,5,80,43,85,75,52,77,61,41
Isaac Bruns|58,-4,12,46,80,71,91,41,43,54
Isaac Ellis|57,1,15,40,61,60,55,41,52,54
Isaiah Brown|61,0,41,45,55,40,52,66,74,45
Isaiah Denis|63,3,28,45,56,69,70,62,59,68
Isaiah Johnson|65,1,80,55,42,64,73,41,73,71
Isiah Harwell|61,2,70,44,49,41,70,66,75,55
Ivan Kharchenkov|71,5,76,62,70,73,82,46,76,60
Izan Almansa|62,5,59,46,62,43,47,70,47,54
JJ Andrews|60,4,62,40,72,42,65,64,66,71
JJ Mandaquit|59,0,80,40,45,67,49,41,81,83
JaQualon Roberts|60,0,40,40,70,41,82,66,49,41
Jack Benter|60,1,79,42,56,57,45,56,75,63
Jackson Holcombe|64,5,80,46,69,62,75,82,43,53
Jackson Keith|58,2,58,40,55,41,52,62,46,67
Jackson Sheffield|56,1,21,40,73,40,43,92,49,54
Jackson Shelstad|60,-2,80,43,45,55,45,43,57,95
Jacob Cofie|64,0,70,41,69,60,62,92,43,51
Jacob Webber|54,-3,6,67,40,40,40,41,77,
Jadis Jones|64,4,50,43,78,55,58,73,49,61
Jaeden Mustaf|61,-1,80,43,60,53,58,46,66,73
Jake Fiegen|59,-4,80,43,41,41,55,51,78,57
Jake Wahlin|60,-4,67,40,61,53,70,64,63,43
Jalen Cox|60,-2,42,42,45,57,60,46,43,59
Jalen Haralson|64,5,54,52,69,61,70,59,49,60
Jalen Washington|63,-1,22,43,78,41,73,64,49,59
Jamarion Davis-Fleming|61,5,21,45,74,45,58,88,49,70
Jamichael Stillwell|63,0,62,43,81,41,49,66,49,61
Jan Vide|62,-1,27,43,61,75,103,62,49,79
Jarin Stevenson|63,-5,79,42,61,41,52,72,59,45
Jasiah Jervis|62,0,70,46,51,49,55,64,73,61
Jason Jakstys|59,-2,18,40,76,53,62,68,49,57
Javon Bennett|63,0,15,44,40,64,98,41,61,76
Javonte Floyd|54,-3,6,43,69,42,60,75,49,47
Jaxon Johnson|57,3,49,40,70,40,44,59,50,53
Jaxon Kohler|68,5,71,68,82,49,47,66,91,87
Jaxon Richardson|60,4,32,41,64,44,78,81,46,41
Jayden Leverett|62,3,29,53,93,40,40,100,49,52
Jayden Ross|60,-4,80,45,45,43,49,56,71,88
Jaydon Young|62,-2,50,51,42,49,45,46,75,68
Jaylen Petty|64,1,80,51,57,62,60,43,78,88
Jeremiah Wilkinson|66,-1,55,58,49,60,75,43,75,63
Jeremy Fears Jr.|66,5,80,58,41,98,70,51,75,73
Jesse McCulloch|62,5,24,43,67,45,70,90,90,61
Joaquim Boumtje Boumtje|62,5,63,54,80,41,67,82,62,66
Joe Philon III|62,5,61,43,68,41,101,75,75,44
Joe Sterling|62,5,38,58,44,55,49,41,81,69
Johann Grunloh|64,5,80,45,74,49,45,100,43,51
John Blackwell|62,0,80,50,52,43,45,46,67,65
John Carter Jr.|63,3,62,47,51,44,84,68,82,75
Jones Lay|59,2,21,41,81,41,47,90,49,61
Jordan Scott|65,2,74,48,65,55,65,85,80,65
Jordan Smith Jr.|68,-1,78,59,52,65,91,64,46,59
Joseph Tugler|65,2,78,44,73,53,75,88,75,69
Josh Scovens|65,5,80,52,70,49,55,76,42,53
Joshua Hughes|59,-4,14,40,52,49,40,62,49,56
Josiah Moseley|62,1,41,43,75,42,58,66,49,57
Juke Harris|63,2,73,46,68,49,52,51,56,50
Julius Avent|54,-3,9,45,70,41,75,82,49,
Junior County|59,1,52,40,41,64,79,46,61,73
Jurian Dixon|61,-2,20,58,51,54,67,41,64,89
Justin McBride|61,-1,27,43,63,44,45,68,66,54
Juwan Ekanga|55,-2,7,50,74,68,55,41,49,
KJ Lewis|64,2,80,46,59,60,78,68,75,73
Kaleb Glenn|61,0,39,42,69,40,45,72,52,60
Kalu Anya|60,-3,38,40,61,67,65,46,45,54
Kam Williams|62,0,50,46,60,54,55,46,58,70
Karson Templin|65,3,68,53,69,46,60,72,56,55
Karter Knox|65,5,79,55,72,46,55,64,56,69
Keanu Dawes|67,4,63,51,82,40,70,75,81,57
Keitenn Bristow|62,3,31,41,73,40,67,98,49,60
Kevin Thomas|56,-3,10,40,60,40,47,90,49,84
Keyshawn Hall|70,5,80,68,69,57,52,62,75,73
Khadim Mboup|62,3,54,41,80,42,58,72,49,55
Kingston Tosi|63,5,75,53,61,42,49,64,73,54
Kiyan Anthony|63,5,65,55,47,49,55,51,56,69
Kohl Rosario|56,-4,12,43,40,46,62,41,68,
Kordel Jefferson|58,-1,14,41,44,73,95,62,56,
Kur Teng|61,0,47,46,52,43,45,41,75,98
Kwame Evans Jr.|65,3,62,45,78,42,67,90,43,79
Kyle Cuffe Jr.|60,-5,6,62,40,57,67,41,49,82
LJ Wells|59,-3,22,40,56,40,55,72,49,46
Landon Davis|55,-1,12,44,62,61,45,87,85,44
Lazar Stojkovic|54,-3,6,51,71,54,40,92,49,
Lefteris Liotopoulos|62,1,50,53,51,41,52,41,81,79
Leroy Blyden Jr.|63,3,80,50,40,62,58,56,67,77
Lewis Obiorah|56,-3,12,46,75,40,62,92,49,
Lincoln Williams|62,5,43,47,67,49,79,82,77,53
London Jemison|61,3,52,45,60,43,55,62,67,43
Luca Foster|55,-2,7,63,71,41,58,88,88,
Lucas Langarita|53,-4,10,40,40,42,40,41,64,
Luigi Suigo|62,5,74,54,81,55,45,94,59,56
Luke Barnett|54,-4,7,41,40,40,55,41,59,
Luke Ertel|62,5,62,54,49,62,49,41,82,71
Luke Wilson|64,4,64,46,63,42,58,92,49,70
Maksim Brnovic|58,2,46,40,61,49,44,46,57,54
Malachi Moreno|72,2,80,59,85,65,60,90,49,60
Malek Gomma|59,-2,34,40,71,49,44,46,49,47
Malik Reneau|68,4,54,59,70,49,79,68,90,46
Manny Green|54,-3,8,51,49,57,79,87,70,
Maper Maker|57,5,27,40,70,42,41,103,49,68
Marcus Spears Jr.|67,2,62,56,67,43,55,90,74,45
Mark Morano|61,5,66,48,41,45,55,56,81,61
Markell Alston|56,-3,6,50,40,73,105,41,73,69
Markus Burton|65,3,80,53,40,73,70,41,90,69
Marquis Clark|55,-2,6,48,71,67,107,41,49,64
Martin Carrere|61,3,26,45,71,65,49,77,66,
Mason Falslev|63,5,80,69,70,75,78,43,59,70
Mason Williams|62,0,59,45,47,70,52,43,62,75
Massamba Diop|63,4,65,43,73,41,49,76,77,43
Matas Vokietaitis|73,0,78,71,86,41,58,73,49,57
Matt Able|62,2,80,51,41,60,55,43,73,73
Mavrick Hawkins|54,-3,7,64,65,68,108,41,89,69
Maximo Adams|65,2,72,50,78,42,45,68,80,50
Melvin Council Jr.|62,-2,10,45,61,86,107,41,49,69
Mercy Miller|66,5,80,59,61,61,84,51,81,76
Michael Ruzic|67,5,68,56,81,47,43,90,74,69
Miikka Muurinen|58,5,51,48,71,46,55,76,56,61
Milan Momcilovic|62,-1,80,49,51,49,45,46,75,73
Miles Rubin|63,0,66,42,70,41,49,100,49,54
Mo Dioubate|70,1,74,60,78,42,73,87,51,56
Motiejus Krivas|71,5,80,72,87,62,55,98,84,73
Na'jai Hines|65,5,72,53,75,44,55,92,49,75
Nate Pickens|60,-2,50,42,41,45,82,59,77,63
Nathan De Sousa|63,0,47,46,51,73,52,41,66,75
Neo Avdalas|62,5,22,45,56,74,55,56,51,54
Nick Coval|55,-1,26,40,40,41,45,41,52,76
Nick Dorn|64,2,58,60,43,41,41,56,89,87
Nick Janowski|61,5,80,55,60,43,55,46,78,93
Nico Onyekwere|56,-1,12,40,91,40,45,101,49,54
Nik Khamenia|60,0,13,59,60,53,45,62,84,
Nikola Kusturica|66,-1,80,50,65,67,58,81,63,88
Nils Machowski|59,-5,24,40,50,49,45,64,47,
Nolan Adekunle|60,3,68,42,53,53,55,46,89,72
Obinna Ekezie Jr.|60,4,40,43,70,40,41,90,51,47
Omer Mayer|60,1,44,40,51,73,70,46,50,77
Oskar Giltay|62,2,43,42,74,42,55,87,49,63
Ousmane N'Diaye|59,3,46,41,67,41,45,64,59,41
Patrick Ngongba II|70,0,64,57,77,68,47,92,48,61
Paul Mbiya|58,-4,10,40,100,40,40,110,49,
Qayden Samuels|61,5,59,54,69,54,65,51,56,77
Quentin Coleman|72,5,68,69,72,73,99,41,69,69
Quinn Ellis|65,2,80,42,61,83,81,56,42,54
Raleigh Burgess|58,2,18,48,76,49,75,41,60,62
Reece Potter|57,5,6,40,78,40,40,76,49,55
Reed Bailey|62,-5,37,40,51,44,62,64,49,74
Robert Miller III|65,5,42,47,76,40,73,88,49,70
Robert Wright III|65,5,68,68,42,76,87,43,52,68
Rodney Rice|66,4,80,57,47,73,60,43,73,83
Ruben Prey|63,3,80,41,68,55,67,81,46,59
Rueben Chinyelu|68,5,78,53,90,49,45,70,49,55
Ryan Moesch|61,5,80,50,52,84,91,62,59,96
Sadiq White Jr.|63,5,67,50,80,42,55,81,47,45
Saliou Niang|64,-1,71,43,69,54,87,76,43,80
Sam Alexis|64,-1,57,47,70,45,58,78,49,70
Sam Brown|63,3,80,51,41,62,55,43,75,59
Sam Lewis|67,4,80,59,59,53,62,64,75,83
Samet Yigitoglu|69,0,64,56,86,53,47,73,49,44
Sayon Keita|62,-3,62,41,75,41,55,92,49,42
Sean Felts|57,-3,11,59,73,71,40,93,56,65
Sebastian Wilkins|63,0,50,43,70,41,79,66,47,69
Sebastian Williams-Adams|62,3,70,46,64,44,45,66,87,43
Sergej Macura|62,4,22,46,71,57,47,41,90,52
Seth Trimble|67,5,57,59,53,68,67,51,57,61
Shelton Henderson|63,5,80,60,72,67,78,56,46,65
Silas Barksdale|56,-5,6,40,90,40,40,41,49,
Silas Demary Jr.|68,4,80,53,47,79,87,62,69,68
Skyy Clark|60,-1,80,44,41,49,65,46,73,86
Solo Ball|62,-2,8,50,56,59,55,72,46,
Solomon Callaghan|61,1,80,49,41,45,60,41,97,107
Somto Cyril|65,5,63,50,76,42,60,100,49,59
Stefan Vaaks|64,5,65,69,64,62,49,51,76,54
Styles Clemmons|54,-1,18,42,40,41,62,41,64,62
T.O. Barrett|63,2,40,43,70,68,67,46,56,57
TJ Burch|60,1,63,42,51,46,93,43,48,57
Taison Chatman|63,4,73,53,44,49,67,51,82,80
Tarris Bouie|61,5,19,55,66,60,70,75,61,64
Tasman Goodrick|62,1,16,44,89,53,107,70,49,53
Taylen Kinney|60,2,79,41,41,75,45,59,58,70
Terrence Brown|70,4,80,66,51,65,87,59,58,65
Terrence Hill Jr.|65,-1,78,55,40,75,52,43,63,81
Theo Edema|56,-1,14,40,51,49,45,72,49,68
Thijs De Ridder|64,5,80,55,76,55,81,66,75,57
Thomas Haugh|64,-1,80,50,69,53,47,64,84,66
Tom Stoiber|55,1,22,41,68,41,40,56,75,55
Tomislav Ivisic|68,5,60,53,67,72,55,88,62,75
Tounde Yessoufou|66,5,80,55,70,45,103,76,58,70
Tre White|65,1,80,61,51,45,47,62,100,77
Trent Sisley|57,0,28,40,64,40,45,62,52,
Trevor Manhertz|60,-2,38,42,65,62,70,64,58,51
Trey Campbell|65,2,80,53,44,73,60,51,66,73
Trey Hall|54,-3,5,45,73,40,99,41,70,
Trey Kaufman-Renn|67,5,78,50,79,73,44,56,81,41
Troy Henderson|59,0,34,40,40,77,58,41,66,74
Tyler Betsey|62,1,80,48,63,42,47,51,81,51
Tyler Lundblade|59,-4,54,43,49,43,41,46,56,88
Tyler Perkins|65,2,80,51,64,57,67,51,61,60
Tyler Tanner|69,-1,80,60,60,67,99,46,66,70
Tyran Stokes|70,4,62,62,81,57,67,66,69,57
Ugnius Jarusevicius|59,-3,18,40,70,42,49,59,49,
Urban Klavzar|62,0,72,54,40,43,49,41,75,89
Vaughn Karvala|53,-3,8,42,64,40,40,72,49,75
Will Hornseth|63,5,74,50,70,51,55,51,61,40
Xaivian Lee|67,4,67,50,61,84,52,56,77,71
Xavier Booker|68,5,49,58,78,43,44,85,71,68
Zati Loubaki|60,1,32,43,57,41,73,59,49,77
Zavier Zens|60,3,58,43,64,43,45,51,67,72
Zoom Diallo|65,1,80,51,51,68,65,51,77,71
Zsombor Maronka|63,0,26,43,64,61,41,75,69,54
Zvonimir Ivisic|58,5,30,46,84,43,47,103,56,70
Lucas Morillo|59,0,19,46,78,60,47,41,69,89
Matias Auciello|46,-10,14,44,71,40,48,55,56,53
Alvaro Cativiela Aisa|49,4,50,42,61,60,99,41,45,65
Iyayi Igbinedion Omoruyi|47,3,31,41,82,40,59,64,47,69
Babel Lipasi Yitu|47,-2,33,42,67,42,62,67,46,42
Ilhan David Ngamunguela Muna|46,0,15,42,59,54,99,55,51,60
Lluc Pluvinet|47,-7,35,43,56,49,66,43,43,68
Anthony Yvan Rodriguez Aguila|52,2,49,43,72,43,41,80,47,56
Ruben Valero|46,-8,38,40,50,41,53,43,45,46
Hugo Valle|45,-9,35,40,51,42,63,43,46,
Roger Alum Valls|46,0,27,40,52,41,96,47,61,76
Alex Baque Ujeda|45,0,27,40,56,44,70,41,43,44
Khory Rosembert Brunot|50,0,24,53,42,40,88,41,65,59
Pol Coll Quintanas|52,2,66,41,67,61,95,43,61,56
Joan Esqueu Porras|49,1,36,41,59,49,76,41,57,62
Oscar Fernandez Mendie|45,0,18,41,47,40,62,41,61,47
Ferran Julià Llamas|46,-1,36,40,56,42,63,43,47,59
Oriol Molist Segalés|50,1,58,53,49,55,58,41,74,62
Axel Serkan Stefanov|45,0,40,40,60,43,56,41,42,54
Izan Soler Valenzuela|47,0,40,40,68,40,76,70,47,51
Pau Bermejo Jaramillo|44,0,10,40,44,41,40,60,47,46
Jan Cerdan Palacios|50,0,20,44,68,42,49,52,46,64
Diego Ferreras Camarero|48,0,41,43,51,45,70,41,51,52
Oriol Filba Gonzalez|46,0,31,40,40,64,44,43,52,95
Issa Kamate|48,1,22,40,91,42,53,58,47,45
Abdrahamane Kone|53,1,32,47,81,43,49,60,47,57
Eric Montaner García|45,0,12,40,45,55,84,41,53,
Saba Pachulia|46,0,25,45,47,43,79,41,63,51
Nil Poza Cervantes|50,0,54,41,41,73,89,41,58,66
Jakob Siftar|51,-1,34,55,55,44,66,52,52,74
Mohamed Dabone|52,11,62,59,87,41,68,85,46,58
Leo Aramburu Rosa|44,0,8,40,40,40,40,75,45,
Marcos Bella Cabañas|52,0,55,42,64,61,95,52,60,73
Eneko Franco Sanz|47,0,27,41,75,40,59,47,47,47
Sergi Kemu Monzo|50,3,52,52,53,60,76,58,51,44
Liam Krispin|51,5,41,58,51,51,98,43,66,68
Nouhou Mahamane Maiga|53,2,53,53,77,45,66,73,67,66
Samuel Martin Diez|46,0,38,40,51,43,70,41,58,55
Ramiro Rodriguez|47,0,45,40,43,72,90,47,56,41
Daniel Rodriguez Ramos|47,0,40,42,52,43,73,60,57,50
Adama Traore|51,-1,40,42,77,41,56,93,45,70
Gega Tsulaia|47,0,46,41,40,46,62,41,51,55
Ilan Laville Guillon|48,2,53,48,40,67,66,43,46,54
Juan Manuel Martin Fernandez|49,0,52,42,70,46,56,71,47,53
Zeteny Mihaly Kurfis|45,0,33,40,50,40,44,41,61,64
Emilio Ryszard Szewczyk|48,0,36,41,69,42,63,62,45,44
Guillem Tazo Camacho|52,2,57,47,56,65,63,41,43,67
Noyan Tolan|48,1,29,43,64,43,95,60,58,53
Manuel Veintimilla Comes|47,0,25,41,50,54,46,47,52,81
Javier Viguer García de la Vega|48,-2,22,46,64,43,79,58,56,70
Roger Villarejo Costa|52,1,59,48,67,51,70,69,44,58
Martín Aldana Morales|45,0,13,42,67,42,96,41,48,49
Diego Fernandez Trujillo|49,-2,57,43,41,59,56,41,56,66
Sergio Garcia Morales|45,0,12,40,61,40,51,41,62,
Alejandro Guerra Lozano|46,0,23,40,53,51,66,41,46,
Kaloyan Georgev Kolev|48,2,44,41,72,42,59,47,45,60
Erickson Americo Lima Teixeira|45,0,14,40,67,40,43,41,47,47
Luca Medal Coppini|46,0,33,40,47,51,58,60,61,68
Antonio De Luis Perez Lopez|45,0,37,40,41,44,53,41,56,63
Rafael Rodriguez Galvan|48,0,58,42,42,71,58,43,56,58
Saúl Rodríguez Tapia|45,0,18,40,59,42,45,52,58,
Mohamed Sangare|51,0,35,47,70,40,56,52,71,56
Serigne Modou Sow|51,2,44,43,84,40,49,85,47,45
Ousmane Diarra|53,0,36,42,80,41,59,80,47,51
Seydou Dolo|51,2,52,42,81,43,63,52,65,50
Andrej Fantic|52,0,58,54,52,44,49,43,68,64
Osagioduwa Owol Hadi Adegbite|49,5,59,41,47,55,84,43,46,43
Omer Kutluay|58,-1,55,59,52,66,70,41,52,61
Ikponmwosa Marvis Victor|48,-1,40,41,76,40,72,55,47,59
Pablo Mera|45,5,53,41,41,65,49,47,50,67
Hugo Moreno Celdran|44,0,24,40,41,40,51,47,46,56
Rhys Selby Robinson|47,0,56,40,41,60,56,62,43,44
Serigne Mourtalla Sarr|47,0,13,40,76,44,59,87,47,56
Anton Alaña Unzue|46,0,38,40,55,41,66,58,70,42
Bingen Errasti Ugarte|54,0,66,47,45,75,98,41,46,79
Jon Frias Diaz|45,0,12,40,65,40,76,58,47,73
Julen Gascon Lapido|47,0,34,46,52,54,80,41,70,65
Oier Ibarrola Iturria|47,0,45,42,67,47,66,55,45,51
Urko Madariaga Antuñano|53,2,70,43,70,43,63,47,47,43
Haritz Mateo Bernadó|45,0,29,40,55,41,51,41,50,74
Aimar Mintegui Costa|46,0,22,40,64,42,68,47,69,68
Iván Montero Isla|53,2,62,48,63,44,82,47,65,55
Javier Ochoa Lopez|46,0,45,40,40,51,98,41,52,45
Aner Sardui Arrieta|45,0,35,40,41,42,68,41,58,
Jose Miguel Cazorla Sanchez|49,0,49,43,51,65,70,43,46,67
Alonso de la Iglesia Galindo|49,0,44,43,40,65,76,43,60,90
Roy Ikponmwosa Bozano|48,0,53,40,67,41,59,76,67,47
Erkin Kas|47,0,24,40,78,41,58,41,47,41
Hugo Mendez Sanchez|46,0,13,40,69,40,44,81,47,71
Leandro Ademar Miranda Monteiro|48,0,38,43,47,47,49,67,44,68
Daniel Sierra Velasco|47,0,51,40,50,44,44,47,43,63
Andrii Sytar|47,0,31,40,75,42,82,74,46,57
Nikola Stipo Tomic|50,2,51,56,52,40,68,60,71,66
Gerard Villarejo Costa|47,0,34,40,63,40,41,52,47,70
Roger Fernandez Roman|45,0,38,40,66,43,68,43,43,
Eduard Galatanu|46,0,22,42,65,42,59,47,65,70
Marc Gustran Soler|44,0,15,40,45,40,66,41,46,68
Marti Ibars Andreu|46,0,34,40,43,54,66,41,48,53
Izan Martos Velez|48,0,47,42,56,42,76,47,52,52
Albert Marva Estrada|45,0,34,40,50,45,66,41,46,68
Sergi Mestre Picornell|49,2,41,41,47,61,89,43,65,47
Ivan Montull Carrera|45,0,42,40,43,51,56,41,43,75
Bru Pallas Vargues|45,0,27,40,45,41,70,41,52,53
Marc Ros Marimon|46,0,18,40,60,67,59,41,45,68
Babacar Sow|49,0,38,48,75,41,49,75,42,57
Pau Batlle Sole|46,0,52,40,47,41,48,43,43,41
Matej Buben|45,0,14,41,40,51,48,73,59,
Eduard Coll Comabella|50,4,47,53,40,49,73,41,60,44
Gregory Graae Barbosa|45,0,9,40,93,40,45,82,47,
Pau Majoral de los Rios|48,5,43,40,43,71,82,41,50,56
Ferran Mauri Guillen|50,0,50,48,43,67,66,60,57,72
Diego Niebla Santos|55,-1,55,54,70,59,63,47,56,63
Daniel Osayi James|52,0,50,41,79,42,66,64,47,65
Izan Perez Vasco|46,2,31,42,61,43,68,60,58,53
Humberto Ruiz Zamorano|49,0,47,43,45,51,62,47,46,72
Pol Salo Blaya|48,4,44,40,70,41,68,85,99,43
Pedro Baddini Gabriotti Rodrigues|48,-1,51,42,49,55,49,43,56,47
Malang Adjiba Badji|52,2,53,46,78,42,46,78,47,44
Illia Butenko|46,0,34,40,69,41,41,62,44,60
Mateo Cambon Dominguez|49,2,47,40,68,41,68,67,70,44
Miquel Gonzalez de Ubieta Bello|49,2,46,43,61,42,80,41,59,68
Hadrian Mateo Merelles|46,0,25,40,57,41,99,58,43,68
Yago Rey Conde|45,0,18,40,47,45,41,41,74,
Louis Nea Françoise Riga|50,0,49,46,68,41,73,52,42,73
Pablo Rodriguez Pascual|51,-2,58,46,43,75,96,43,63,72
Hugo Sanchez Exposito|45,0,22,40,47,40,41,41,67,61
Álvaro Soneira Boo|50,1,58,42,40,70,70,41,56,59
Mohamed Daouda Cissoko|47,0,31,41,81,41,49,67,47,41
Anthony Daniel Estrella Diaz|47,0,43,45,43,47,86,60,45,54
Alan Garcia Borrego|50,-1,43,47,73,40,62,41,43,56
Gildas Gimenez Fernandez|49,8,50,40,61,40,82,60,56,58
Daniel Gonzalez Castro|50,0,57,40,45,79,88,41,45,47
Gaye Khalifa Ababacar|52,2,47,46,80,40,82,55,48,62
Nicolas Marina Parra|48,0,36,42,41,75,72,41,56,50
Rybar Matus|46,0,26,41,51,62,56,41,61,52
Jason Vince Mettes|44,0,8,40,57,47,80,64,47,
Joao Ricardo Neves Gluck Paul|50,-1,59,47,56,44,59,69,61,43
Samuel Nohel|50,-1,37,45,77,40,56,81,42,54
Darío Parra Gómez|46,0,21,41,53,40,86,47,51,
Pablo Sevilla Navarro|44,0,18,40,41,40,62,62,44,42
Guillem Ecker Alberti|48,0,33,42,74,40,49,64,59,70
Gustav Drejer Erichsen|46,0,41,42,42,45,46,74,56,45
Shalev Lederman Yagoda|44,0,29,40,40,51,48,55,43,
Alex Muncunill Ferrer|50,0,55,45,56,59,66,55,52,50
Guillem Naspler Perez|53,0,48,50,69,68,88,58,56,54
Mouhamed Ndiaye|45,0,16,40,59,51,40,64,47,
Marc Rosell Lanza|46,0,42,41,59,45,48,43,51,64
Jordi Salo Blaya|47,1,28,40,72,51,73,47,47,43
Roger Treserras Comellas|45,0,31,40,40,61,59,41,61,71
Miquel Villalonga Asensio|44,0,20,40,41,40,78,41,56,
Ryan Osabohien Vincent Mago|47,0,35,40,69,40,40,88,47,47`;
export interface Review039 { ovr: number; delta: number; w: number; p: number; r: number; a: number; s: number; b: number; t3: number | null; ft: number | null }
export const REVIEW_V039: ReadonlyMap<string, Review039> = new Map(LINES.split('\n').map((l) => {
  const [name, rest] = l.split('|') as [string, string];
  const v = rest.split(',').map((x) => (x === '' ? null : Number(x)));
  const n = (i: number) => v[i] ?? 60;
  return [name, { ovr: n(0), delta: v[1] ?? 0, w: (v[2] ?? 0) / 100, p: n(3), r: n(4), a: n(5), s: n(6), b: n(7), t3: v[8] ?? null, ft: v[9] ?? null }];
}));
