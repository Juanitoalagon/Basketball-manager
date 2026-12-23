/** Nombres y clubes ficticios para universos generados. No corresponden a personas ni clubes reales. */
import { Rng } from './rng';

const POOLS: Record<string, { first: string[]; last: string[] }> = {
  ES: {
    first: ['Álex', 'Adrián', 'Aitor', 'Alberto', 'Alejandro', 'Álvaro', 'Andrés', 'Ander', 'Ángel', 'Antonio', 'Asier', 'Bruno', 'Carlos', 'César', 'Cristian', 'Dani', 'Darío', 'David', 'Diego', 'Eduardo', 'Eloy', 'Enrique', 'Eric', 'Ernesto', 'Fernando', 'Francisco', 'Gabriel', 'Gerard', 'Gonzalo', 'Guillem', 'Guillermo', 'Héctor', 'Hugo', 'Ibai', 'Iker', 'Ignacio', 'Íñigo', 'Iván', 'Jaime', 'Javier', 'Joan', 'Joel', 'Jordi', 'Jorge', 'José', 'Josep', 'Juan', 'Julen', 'Julio', 'Leo', 'Lucas', 'Luis', 'Manuel', 'Marc', 'Marcos', 'Mario', 'Martí', 'Martín', 'Mateo', 'Miguel', 'Mikel', 'Nacho', 'Nicolás', 'Nil', 'Óscar', 'Pablo', 'Pau', 'Pedro', 'Pol', 'Rafa', 'Ramón', 'Raúl', 'Roberto', 'Rodrigo', 'Rubén', 'Samuel', 'Santi', 'Sergi', 'Sergio', 'Simón', 'Tomás', 'Unai', 'Víctor', 'Xabi', 'Xavi', 'Yeray', 'Ximo', 'Borja', 'Kevin', 'Jon', 'Oriol', 'Arnau', 'Biel', 'Izan', 'Thiago', 'Eneko', 'Gorka', 'Telmo', 'Ricard'],
    last: ['Abad', 'Aguilar', 'Alonso', 'Álvarez', 'Arias', 'Arranz', 'Bermejo', 'Benítez', 'Blanco', 'Bravo', 'Caballero', 'Calvo', 'Campos', 'Cano', 'Carmona', 'Carrasco', 'Casado', 'Castillo', 'Castro', 'Cortés', 'Crespo', 'Cruz', 'Delgado', 'Díaz', 'Díez', 'Domínguez', 'Durán', 'Esteban', 'Expósito', 'Fernández', 'Ferrer', 'Flores', 'Fuentes', 'Gallardo', 'Gallego', 'García', 'Garrido', 'Gil', 'Giménez', 'Gómez', 'González', 'Guerrero', 'Gutiérrez', 'Hernández', 'Herrera', 'Hidalgo', 'Ibáñez', 'Iglesias', 'Jiménez', 'Lara', 'León', 'Lorenzo', 'López', 'Lozano', 'Marín', 'Márquez', 'Martín', 'Martínez', 'Medina', 'Méndez', 'Molina', 'Montero', 'Mora', 'Morales', 'Moreno', 'Muñoz', 'Navarro', 'Nieto', 'Núñez', 'Ortega', 'Ortiz', 'Pascual', 'Peña', 'Pérez', 'Prieto', 'Ramírez', 'Ramos', 'Reyes', 'Rodríguez', 'Romero', 'Rubio', 'Ruiz', 'Sáez', 'Sánchez', 'Santana', 'Santos', 'Sanz', 'Serrano', 'Soler', 'Soto', 'Suárez', 'Torres', 'Vargas', 'Vázquez', 'Vega', 'Vidal', 'Vila', 'Etxeberria', 'Aranburu', 'Puig', 'Roig', 'Pujol', 'Garcés', 'Lasheras', 'Sancho', 'Bosch', 'Rey', 'Cabello', 'Peinado', 'Barreiro', 'Otero', 'Pazos'],
  },
  US: {
    first: ['Aaron', 'Andre', 'Anthony', 'Brandon', 'Bryce', 'Caleb', 'Cameron', 'Chris', 'Cole', 'Corey', 'Darius', 'Davion', 'DeAndre', 'Derrick', 'DeShawn', 'Devin', 'Dominic', 'Donovan', 'Dwayne', 'Elijah', 'Eric', 'Isaiah', 'Jabari', 'Jace', 'Jalen', 'Jamal', 'Jaylen', 'Jeremy', 'Jordan', 'Josh', 'Julian', 'Justin', 'Kameron', 'Keon', 'Kendrick', 'Kevin', 'Khalil', 'Kyle', 'Lamar', 'Lonnie', 'Malcolm', 'Malik', 'Marcus', 'Mason', 'Miles', 'Nate', 'Nolan', 'Quincy', 'Rashad', 'Reggie', 'Ryan', 'Shane', 'Terrance', 'Terrell', 'Trey', 'Tristan', 'Ty', 'Tyler', 'Tyrese', 'Wesley', 'Xavier', 'Zach', 'Zion', 'Damian', 'Jordan', 'Jaren', 'Keegan', 'Garrett', 'Cody', 'Austin'],
    last: ['Adams', 'Allen', 'Bailey', 'Baker', 'Banks', 'Barnes', 'Bell', 'Bennett', 'Brooks', 'Brown', 'Bryant', 'Butler', 'Carter', 'Clark', 'Coleman', 'Collins', 'Cooper', 'Davis', 'Dixon', 'Edwards', 'Ellis', 'Evans', 'Fisher', 'Foster', 'Freeman', 'Gibson', 'Graham', 'Grant', 'Gray', 'Green', 'Griffin', 'Hall', 'Harris', 'Hayes', 'Henderson', 'Hill', 'Holmes', 'Howard', 'Hughes', 'Jackson', 'James', 'Jenkins', 'Johnson', 'Jones', 'Jordan', 'Kelly', 'King', 'Lewis', 'Marshall', 'Mitchell', 'Moore', 'Morgan', 'Morris', 'Murphy', 'Nelson', 'Owens', 'Parker', 'Patterson', 'Perry', 'Porter', 'Powell', 'Reed', 'Richardson', 'Roberts', 'Robinson', 'Ross', 'Russell', 'Sanders', 'Scott', 'Simmons', 'Smith', 'Stewart', 'Sullivan', 'Taylor', 'Thomas', 'Thompson', 'Tucker', 'Turner', 'Walker', 'Wallace', 'Ward', 'Washington', 'Watson', 'White', 'Williams', 'Wilson', 'Wright', 'Young'],
  },
  RS: {
    first: ['Aleksa', 'Bogdan', 'Dušan', 'Filip', 'Luka', 'Marko', 'Miloš', 'Nemanja', 'Nikola', 'Ognjen', 'Petar', 'Stefan', 'Uroš', 'Vasilije', 'Vladimir', 'Dejan', 'Stefan', 'Branko', 'Danilo', 'Lazar', 'Mihajlo', 'Strahinja', 'Veljko', 'Zoran'],
    last: ['Jović', 'Lazić', 'Marković', 'Nikolić', 'Petrović', 'Radić', 'Stanković', 'Vuković', 'Jovanović', 'Đorđević', 'Ilić', 'Kovačević', 'Milošević', 'Pavlović', 'Simić', 'Todorović', 'Mitrović', 'Ristić', 'Stojanović', 'Lukić'],
  },
  LT: {
    first: ['Arnas', 'Dovydas', 'Ignas', 'Lukas', 'Mantas', 'Rokas', 'Tomas', 'Jonas', 'Domantas', 'Paulius', 'Marius', 'Gytis', 'Karolis', 'Eimantas', 'Deividas', 'Matas', 'Laurynas', 'Edgaras'],
    last: ['Butkus', 'Jankauskas', 'Petrauskas', 'Stankevičius', 'Vaitkus', 'Balčiūnas', 'Žukauskas', 'Navickas', 'Urbonas', 'Vasiliauskas', 'Šeškus', 'Paulauskas', 'Kairys', 'Vilkas', 'Rimkus'],
  },
  FR: {
    first: ['Antoine', 'Bastien', 'Hugo', 'Killian', 'Mathis', 'Théo', 'Yanis', 'Axel', 'Louis', 'Nathan', 'Enzo', 'Lucas', 'Maxime', 'Rudy', 'Nicolas', 'Thomas', 'Mathias', 'Bilal', 'Moussa', 'Ismaël', 'Sekou', 'Victor', 'Zaccharie', 'Guerschon'],
    last: ['Bernard', 'Dubois', 'Durand', 'Lefèvre', 'Moreau', 'Petit', 'Roux', 'Martin', 'Laurent', 'Leroy', 'Garnier', 'Fontaine', 'Chevalier', 'Mercier', 'Blanc', 'Girard', 'Bonnet', 'Lambert', 'Diarra', 'Koné', 'Traoré', 'Sylla', 'Camara', 'Mbaye'],
  },
  AR: {
    first: ['Facundo', 'Lautaro', 'Nahuel', 'Santiago', 'Tomás', 'Valentín', 'Agustín', 'Gonzalo', 'Joaquín', 'Leandro', 'Marcos', 'Matías', 'Nicolás', 'Juan Pablo', 'Franco', 'Bautista', 'Gabriel', 'Patricio'],
    last: ['Acosta', 'Benítez', 'Ferreyra', 'Gómez', 'Romero', 'Sosa', 'Pereyra', 'Ruiz', 'Medina', 'Herrera', 'Aguirre', 'Paz', 'Ojeda', 'Correa', 'Rivas'],
  },
  SN: {
    first: ['Abdou', 'Cheikh', 'Mamadou', 'Ousmane', 'Pape', 'Ibrahima', 'Moustapha', 'Babacar', 'Modou', 'Amadou', 'Malick', 'Youssou', 'Serigne', 'Alioune'],
    last: ['Diallo', 'Diop', 'Faye', 'Ndiaye', 'Sow', 'Sarr', 'Fall', 'Gueye', 'Mbaye', 'Seck', 'Ba', 'Cissé', 'Thiam', 'Kane'],
  },
  IT: {
    first: ['Alessandro', 'Davide', 'Lorenzo', 'Matteo', 'Riccardo', 'Andrea', 'Giacomo', 'Simone', 'Federico', 'Marco', 'Luca', 'Nicolò', 'Stefano', 'Tommaso', 'Gabriele', 'Francesco', 'Achille', 'Leonardo'],
    last: ['Bianchi', 'Colombo', 'Esposito', 'Ferrari', 'Ricci', 'Romano', 'Gallo', 'Conti', 'De Luca', 'Mancini', 'Moretti', 'Barbieri', 'Fontana', 'Rizzo', 'Lombardi', 'Marino', 'Greco', 'Bruno', 'Galli', 'Caruso'],
  },
  GR: {
    first: ['Giorgos', 'Kostas', 'Nikos', 'Dimitris', 'Vasilis', 'Ioannis', 'Thanasis', 'Panagiotis', 'Michalis', 'Christos', 'Lefteris', 'Antonis', 'Stelios', 'Alexandros'],
    last: ['Papadopoulos', 'Georgiou', 'Dimitriou', 'Karagiannis', 'Nikolaidis', 'Vlachos', 'Antonopoulos', 'Stavrou', 'Konstantinou', 'Ioannou', 'Makris', 'Pappas', 'Alexiou', 'Christou'],
  },
  TR: {
    first: ['Ahmet', 'Mehmet', 'Emre', 'Can', 'Burak', 'Kerem', 'Ercan', 'Furkan', 'Onuralp', 'Şehmus', 'Berk', 'Melih', 'Yiğit', 'Tarık', 'Alperen', 'Doğuş', 'Sertaç', 'Kenan'],
    last: ['Yılmaz', 'Kaya', 'Demir', 'Şahin', 'Çelik', 'Arslan', 'Öztürk', 'Aydın', 'Koç', 'Kurt', 'Özdemir', 'Polat', 'Erdem', 'Yıldız', 'Korkmaz', 'Güler', 'Bilgin', 'Akın'],
  },
  IL: {
    first: ['Yovel', 'Tamir', 'Roman', 'Guy', 'Itay', 'Yam', 'Omri', 'Noam', 'Eden', 'Amit', 'Lior', 'Ido'],
    last: ['Cohen', 'Levi', 'Mizrahi', 'Peretz', 'Biton', 'Friedman', 'Avraham', 'Shapira', 'Katz', 'Ben David', 'Golan', 'Dahan', 'Azulay', 'Ohana'],
  },
  DE: {
    first: ['Lukas', 'Jonas', 'Leon', 'Moritz', 'Niklas', 'Felix', 'Maximilian', 'Tim', 'Jan', 'Paul', 'Johannes', 'Kilian', 'Malik', 'Isaiah', 'Justus', 'Ariel'],
    last: ['Müller', 'Schmidt', 'Weber', 'Becker', 'Hoffmann', 'Wagner', 'Schneider', 'Fischer', 'Meyer', 'Schulz', 'Koch', 'Richter', 'Klein', 'Wolf', 'Neumann', 'Zimmermann'],
  },
  SI: {
    first: ['Luka', 'Jaka', 'Žiga', 'Matej', 'Klemen', 'Gregor', 'Rok', 'Aleksej', 'Mark', 'Blaž'],
    last: ['Novak', 'Kovačič', 'Horvat', 'Krajnc', 'Zupan', 'Potočnik', 'Kos', 'Vidmar', 'Golob', 'Hrovat', 'Mlakar', 'Turk'],
  },
  HR: {
    first: ['Ivan', 'Marko', 'Ante', 'Mario', 'Dario', 'Luka', 'Roko', 'Josip', 'Filip', 'Karlo', 'Toni', 'Matej'],
    last: ['Horvat', 'Babić', 'Marić', 'Jurić', 'Novak', 'Kovačević', 'Knežević', 'Vuković', 'Perić', 'Matić', 'Šarić', 'Pavić'],
  },
  ME: {
    first: ['Nikola', 'Vladimir', 'Bojan', 'Marko', 'Igor', 'Suad', 'Dino', 'Zoran'],
    last: ['Ivanović', 'Popović', 'Bulatović', 'Radović', 'Nikolić', 'Perović', 'Raičević', 'Đukanović', 'Šćekić', 'Bošković'],
  },
  BR: {
    first: ['Lucas', 'Gabriel', 'Mateus', 'Rafael', 'Bruno', 'Felipe', 'Vítor', 'Caio', 'Yago', 'Didi', 'Leo', 'Gui'],
    last: ['Silva', 'Santos', 'Oliveira', 'Souza', 'Lima', 'Costa', 'Pereira', 'Alves', 'Rodrigues', 'Carvalho', 'Ferreira', 'Barbosa'],
  },
  CA: {
    first: ['Kyle', 'Andrew', 'Tyler', 'Owen', 'Liam', 'Ethan', 'Noah', 'Shai', 'Dillon', 'Trey', 'Brandon', 'Kevin'],
    last: ['Thompson', 'Campbell', 'Murray', 'Wilson', 'Martin', 'Tremblay', 'Roy', 'Gagnon', 'Wright', 'Brooks', 'MacDonald', 'Bennett'],
  },
  NG: {
    first: ['Chukwuemeka', 'Obinna', 'Tobi', 'Emeka', 'Chima', 'Ifeanyi', 'Femi', 'Kelechi', 'Chidi', 'Uchenna'],
    last: ['Okafor', 'Adeyemi', 'Okonkwo', 'Eze', 'Nwankwo', 'Okeke', 'Ogunbiyi', 'Ibekwe', 'Obi', 'Nwosu', 'Onyekachi', 'Okoro'],
  },
  PT: {
    first: ['João', 'Tiago', 'Rui', 'Diogo', 'Miguel', 'André', 'Pedro', 'Neemias', 'Gonçalo', 'Rafael'],
    last: ['Ferreira', 'Pereira', 'Costa', 'Martins', 'Sousa', 'Gomes', 'Lopes', 'Marques', 'Ribeiro', 'Teixeira', 'Moreira', 'Cardoso', 'Fonseca'],
  },
  LV: {
    first: ['Kristaps', 'Dāvis', 'Rolands', 'Artūrs', 'Rihards', 'Mārtiņš', 'Kārlis', 'Andrejs', 'Jānis', 'Roberts'],
    last: ['Bērziņš', 'Kalniņš', 'Ozoliņš', 'Krūmiņš', 'Šmits', 'Zeltiņš', 'Liepiņš', 'Jansons', 'Vītols', 'Kalns'],
  },
  AU: {
    first: ['Josh', 'Matthew', 'Jock', 'Nick', 'Jack', 'Mitch', 'Dante', 'Will', 'Liam', 'Xavier', 'Tom', 'Sam'],
    last: ['Smith', 'Jones', 'Williams', 'Brown', 'Wilson', 'Taylor', 'Green', 'Harris', 'Clarke', 'Kelly', 'Murray'],
  },
  DO: {
    first: ['Ángel', 'Luis', 'Andrés', 'Víctor', 'Jean', 'Gelvis', 'Juan', 'Eloy', 'Edgar', 'Ronald'],
    last: ['Santos', 'Peña', 'Delgado', 'Mejía', 'Báez', 'Núñez', 'Rosario', 'Solano', 'Reyes', 'Mateo', 'Polanco', 'Castillo'],
  },
  CM: {
    first: ['Joel', 'Pascal', 'Christian', 'Yannick', 'Landry', 'Franck', 'Hervé', 'Ulrich'],
    last: ['Mbah', 'Tchoumi', 'Ngando', 'Etoundi', 'Nkemla', 'Bassong', 'Mbarga', 'Fouda', 'Owona', 'Ateba'],
  },
  GE: {
    first: ['Giorgi', 'Tornike', 'Goga', 'Levan', 'Sandro', 'Duda', 'Kakha', 'Mikheil'],
    last: ['Kapanadze', 'Gelashvili', 'Tsereteli', 'Beridze', 'Kvaratskhelia', 'Lomidze', 'Japaridze'],
  },
  PL: {
    first: ['Mateusz', 'Michał', 'Jakub', 'Kacper', 'Aleksander', 'Łukasz', 'Przemysław', 'Jeremy'],
    last: ['Kowalski', 'Nowak', 'Wiśniewski', 'Wójcik', 'Zieliński', 'Szymański', 'Wróbel', 'Kaczmarek'],
  },
  CZ: {
    first: ['Tomáš', 'Jan', 'Ondřej', 'Vojtěch', 'Martin', 'Jakub', 'David'],
    last: ['Novák', 'Svoboda', 'Dvořák', 'Černý', 'Kučera', 'Veselý', 'Procházka', 'Horák'],
  },
  MX: {
    first: ['Paul', 'Gabriel', 'Francisco', 'Pako', 'Jorge', 'Juan', 'Daniel'],
    last: ['Hernández', 'Cruz', 'Gutiérrez', 'Ayala', 'Valenzuela', 'Ramírez', 'Torres', 'Flores', 'Morales'],
  },
  UA: {
    first: ['Sviatoslav', 'Artem', 'Ivan', 'Oleksandr', 'Vladyslav', 'Yevhen'],
    last: ['Shevchenko', 'Kovalenko', 'Bondarenko', 'Tkachenko'],
  },
  FI: {
    first: ['Lauri', 'Mikael', 'Sasu', 'Elias', 'Shawn', 'Miro'],
    last: ['Valtonen', 'Laine', 'Heikkinen', 'Koskinen', 'Nieminen'],
  },
  BA: {
    first: ['Džanan', 'Jusuf', 'Edin', 'Kenan', 'Adin', 'Mirza'],
    last: ['Bajramović', 'Vrabac', 'Hodžić', 'Begić', 'Mehmedović', 'Kovač'],
  },
  MA: {
    first: ['Youssef', 'Mehdi', 'Amine', 'Hamza', 'Karim', 'Omar'],
    last: ['El Amrani', 'Benali', 'Haddad', 'Alaoui', 'Chakir', 'Idrissi'],
  },
};

/** Reparto aproximado de nacionalidades en una plantilla española generada. */
const NAT_WEIGHTS: [string, number][] = [['ES', 44], ['US', 20], ['RS', 4], ['LT', 3], ['FR', 4], ['AR', 3], ['SN', 3], ['IT', 2], ['HR', 2], ['ME', 1], ['SI', 1], ['LV', 2], ['GE', 1], ['BR', 2], ['CA', 2], ['NG', 1], ['CM', 1], ['DO', 1], ['AU', 1], ['DE', 1], ['GR', 1], ['PL', 1], ['CZ', 1], ['BA', 1], ['UA', 1], ['FI', 1], ['MX', 1], ['MA', 1]];

export function pickNationality(rng: Rng): string {
  const total = NAT_WEIGHTS.reduce((s, [, w]) => s + w, 0);
  let r = rng.next() * total;
  for (const [n, w] of NAT_WEIGHTS) {
    r -= w;
    if (r < 0) return n;
  }
  return 'ES';
}

export function makeName(rng: Rng, nat: string, used: Set<string>): string {
  const pool = POOLS[nat] ?? POOLS.ES!;
  for (let i = 0; i < 40; i++) {
    const n = nat === 'ES' && rng.chance(0.5)
      ? `${rng.pick(pool.first)} ${rng.pick(pool.last)} ${rng.pick(pool.last)}`
      : `${rng.pick(pool.first)} ${rng.pick(pool.last)}`;
    if (!used.has(n)) {
      used.add(n);
      return n;
    }
  }
  const n = `${rng.pick(pool.first)} ${rng.pick(pool.last)} ${used.size}`;
  used.add(n);
  return n;
}

export const COUNTRY_LABEL: Record<string, string> = { UE: 'Comunitario', EXT: 'Extracomunitario', '?': 'Cupo desconocido', ES: 'España', US: 'EE. UU.', RS: 'Serbia', LT: 'Lituania', FR: 'Francia', AR: 'Argentina', SN: 'Senegal', IT: 'Italia', GR: 'Grecia', TR: 'Turquía', IL: 'Israel', DE: 'Alemania', SI: 'Eslovenia', HR: 'Croacia', ME: 'Montenegro', BR: 'Brasil', CA: 'Canadá', NG: 'Nigeria', PT: 'Portugal', LV: 'Letonia', AU: 'Australia', DO: 'Rep. Dominicana', CM: 'Camerún', GE: 'Georgia', PL: 'Polonia', CZ: 'Chequia', MX: 'México', UA: 'Ucrania', FI: 'Finlandia', BA: 'Bosnia', MA: 'Marruecos', SE: 'Suecia', JM: 'Jamaica', NL: 'Países Bajos', MK: 'Macedonia del Norte', BG: 'Bulgaria', CD: 'R. D. del Congo', GB: 'Reino Unido', HU: 'Hungría', UY: 'Uruguay', ZA: 'Sudáfrica', RO: 'Rumanía', NO: 'Noruega', IS: 'Islandia', GN: 'Guinea', EE: 'Estonia', SK: 'Eslovaquia', CU: 'Cuba', CI: 'Costa de Marfil', CV: 'Cabo Verde', BE: 'Bélgica', BB: 'Barbados', AZ: 'Azerbaiyán', AM: 'Armenia', AO: 'Angola', AT: 'Austria', BS: 'Bahamas', CH: 'Suiza', CN: 'China', CO: 'Colombia', DK: 'Dinamarca', GA: 'Gabón', GM: 'Gambia', HT: 'Haití', ML: 'Malí', NZ: 'Nueva Zelanda', PA: 'Panamá', PR: 'Puerto Rico', RU: 'Rusia', SS: 'Sudán del Sur', VG: 'Islas Vírgenes Británicas', IE: 'Irlanda', GH: 'Ghana', TT: 'Trinidad y Tobago', BJ: 'Benín', KR: 'Corea del Sur', JP: 'Japón', PH: 'Filipinas', VE: 'Venezuela', EG: 'Egipto', TN: 'Túnez', KZ: 'Kazajistán', BY: 'Bielorrusia', BF: 'Burkina Faso' };

/** 36 ciudades: 18 para la primera división y 18 para la segunda. Nombres de club inventados. */
export const CLUB_CITIES: [string, string][] = [
  ['Madrid', 'MAD'], ['Barcelona', 'BAR'], ['Valencia', 'VAL'], ['Málaga', 'MAL'], ['Vitoria', 'VIT'], ['Bilbao', 'BIL'],
  ['Zaragoza', 'ZAR'], ['Sevilla', 'SEV'], ['Murcia', 'MUR'], ['Gran Canaria', 'GCA'], ['Tenerife', 'TEN'], ['Granada', 'GRA'],
  ['Badalona', 'BAD'], ['Manresa', 'MAN'], ['Girona', 'GIR'], ['Burgos', 'BUR'], ['Lleida', 'LLE'], ['Andorra', 'AND'],
  ['Valladolid', 'VLL'], ['Palencia', 'PAL'], ['Ourense', 'OUR'], ['Lugo', 'LUG'], ['Oviedo', 'OVI'], ['Gijón', 'GIJ'],
  ['Santiago', 'SAN'], ['Cáceres', 'CAC'], ['Huesca', 'HUE'], ['Castellón', 'CAS'], ['Alicante', 'ALI'], ['Almería', 'ALM'],
  ['Córdoba', 'COR'], ['León', 'LEO'], ['Melilla', 'MEL'], ['Menorca', 'MEN'], ['Navarra', 'NAV'], ['Salamanca', 'SAL'],
];
const CLUB_PATTERNS = ['Baloncesto {c}', 'CB {c}', '{c} Basket', 'Club {c}', 'Atlético {c}', 'Deportivo {c}'];
export function clubName(rng: Rng, city: string): string {
  return rng.pick(CLUB_PATTERNS).replace('{c}', city);
}

/**
 * Clubes reales de la temporada 2026-27 (nombres públicos). Las plantillas son inventadas.
 * strength: nivel relativo aproximado de partida (lo afina la temporada; no es un dato oficial).
 * Primera FEB según el calendario publicado por la FEB para 2026-27.
 */
export interface ClubDef { name: string; short: string; city: string; tier: 1 | 2; strength: number; budgetM: number; colors?: [string, string, string] }
export const REAL_CLUBS: ClubDef[] = [
  { name: 'Real Madrid', short: 'RMA', city: 'Madrid', tier: 1, strength: 6, budgetM: 14 },
  { name: 'Barça', short: 'FCB', city: 'Barcelona', tier: 1, strength: 5, budgetM: 12 },
  { name: 'Valencia Basket', short: 'VBC', city: 'Valencia', tier: 1, strength: 4, budgetM: 9 },
  { name: 'Unicaja', short: 'UNI', city: 'Málaga', tier: 1, strength: 4, budgetM: 8 },
  { name: 'Kosner Baskonia', short: 'BAS', city: 'Vitoria', tier: 1, strength: 3, budgetM: 8 },
  { name: 'La Laguna Tenerife', short: 'CAN', city: 'San Cristóbal de La Laguna', tier: 1, strength: 3, budgetM: 6 },
  { name: 'UCAM Murcia', short: 'MUR', city: 'Murcia', tier: 1, strength: 1, budgetM: 5 },
  { name: 'Asisa Joventut', short: 'JOV', city: 'Badalona', tier: 1, strength: 1, budgetM: 4.5 },
  { name: 'Surne Bilbao Basket', short: 'BLB', city: 'Bilbao', tier: 1, strength: 0, budgetM: 4.5 },
  { name: 'Casademont Zaragoza', short: 'ZAR', city: 'Zaragoza', tier: 1, strength: 0, budgetM: 4.5 },
  { name: 'Río Breogán', short: 'BRE', city: 'Lugo', tier: 1, strength: 0, budgetM: 4 },
  { name: 'Ilerna Lleida', short: 'ILE', city: 'Lleida', tier: 1, strength: -1, budgetM: 3.5 },
  { name: 'Fiatc Girona', short: 'GIR', city: 'Girona', tier: 1, strength: -1, budgetM: 3.5 },
  { name: 'MoraBanc Andorra', short: 'AND', city: 'Andorra la Vella', tier: 1, strength: -1, budgetM: 3.5 },
  { name: 'Kidsandus Manresa', short: 'MAN', city: 'Manresa', tier: 1, strength: -1, budgetM: 3.5 },
  { name: 'Recoletas Salud San Pablo Burgos', short: 'BUR', city: 'Burgos', tier: 1, strength: -2, budgetM: 3.5 },
  { name: 'Leyma Coruña', short: 'COR', city: 'A Coruña', tier: 1, strength: -2, budgetM: 3 },
  { name: 'Monbus Obradoiro', short: 'OBR', city: 'Santiago de Compostela', tier: 1, strength: -3, budgetM: 3 },
  { name: 'Gran Canaria CB', short: 'GCA', city: 'Las Palmas de Gran Canaria', tier: 2, strength: 4, budgetM: 2.5 },
  { name: 'Covirán Granada', short: 'GRA', city: 'Granada', tier: 2, strength: 3, budgetM: 2 },
  { name: 'Movistar Estudiantes', short: 'EST', city: 'Madrid', tier: 2, strength: 3, budgetM: 2 },
  { name: 'Súper Agropal Palencia', short: 'PAL', city: 'Palencia', tier: 2, strength: 2, budgetM: 1.5 },
  { name: 'Flexicar Fuenlabrada', short: 'FUE', city: 'Fuenlabrada', tier: 2, strength: 1, budgetM: 1.5 },
  { name: 'Alimerka Oviedo Baloncesto', short: 'OVI', city: 'Oviedo', tier: 2, strength: 1, budgetM: 1.3 },
  { name: 'Inveready Gipuzkoa', short: 'GBC', city: 'San Sebastián', tier: 2, strength: 0, budgetM: 1.3 },
  { name: 'Hestia Menorca', short: 'MEN', city: 'Mahón', tier: 2, strength: 0, budgetM: 1.2 },
  { name: 'Grupo Ureta Tizona Burgos', short: 'TIZ', city: 'Burgos', tier: 2, strength: 0, budgetM: 1.2 },
  { name: 'Club Ourense Baloncesto', short: 'OUR', city: 'Ourense', tier: 2, strength: 0, budgetM: 1.2 },
  { name: 'Alicante', short: 'ALI', city: 'Alicante', tier: 2, strength: 0, budgetM: 1.2 },
  { name: 'Grupo Alega Cantabria', short: 'CTB', city: 'Torrelavega', tier: 2, strength: -1, budgetM: 1.1 },
  { name: 'Zamora', short: 'ZAM', city: 'Zamora', tier: 2, strength: -1, budgetM: 1 },
  { name: 'Palmer Basket Mallorca', short: 'PMB', city: 'Palma', tier: 2, strength: -1, budgetM: 1 },
  { name: 'Fibwi Mallorca', short: 'FIB', city: 'Palma', tier: 2, strength: -1, budgetM: 1 },
  { name: 'Cajasol Coto Córdoba', short: 'COT', city: 'Córdoba', tier: 2, strength: -2, budgetM: 1 },
  { name: 'Insolac Caja 87', short: 'C87', city: 'Sevilla', tier: 2, strength: -2, budgetM: 0.9 },
  { name: 'Bueno Arenas Albacete', short: 'ALB', city: 'Albacete', tier: 2, strength: -2, budgetM: 0.9 },
];

/**
 * Cupos de la liga española (ACB y FEB): mínimo 4 jugadores de formación nacional y máximo 2 extracomunitarios.
 * Simplificación: España = nacional; UE y países del Acuerdo de Cotonú (Senegal, Nigeria) = comunitario; resto = extracomunitario.
 */
export type Cupo = 'NAC' | 'COM' | 'EXT';
export const CUPO_RULES = { minNac: 4, maxExt: 2 } as const;
// v0.11: UE + EEE + Suiza y países del Acuerdo de Cotonú (África, Caribe y Pacífico), como en las normas de licencias.
// v0.17: y los países de FIBA Europa (licencia EUR en la ACB: p. ej. los serbios no ocupan plaza de extracomunitario;
// gigantes.com y acb.com). Sin Kosovo (España no lo reconoce para esto) ni Rusia y Bielorrusia (suspendidas por la FIBA).
export const FIBA_EUROPE_EXTRA = ['RS', 'ME', 'MK', 'BA', 'TR', 'IL', 'GE', 'UA', 'GB', 'AM', 'AZ', 'AL', 'AD', 'MD', 'MC', 'SM', 'GI'];
const COMMUNITY = new Set([
  ...FIBA_EUROPE_EXTRA,
  'UE', 'FR', 'IT', 'LT', 'DE', 'GR', 'SI', 'HR', 'PT', 'LV', 'PL', 'CZ', 'FI', 'AT', 'BE', 'BG', 'CY', 'DK', 'EE', 'HU', 'IE', 'LU', 'MT', 'NL', 'RO', 'SK', 'SE', 'IS', 'NO', 'LI', 'CH',
  'AO', 'BJ', 'BW', 'BF', 'BI', 'CM', 'CV', 'CF', 'TD', 'KM', 'CG', 'CD', 'CI', 'DJ', 'GQ', 'ER', 'ET', 'GA', 'GM', 'GH', 'GN', 'GW', 'KE', 'LS', 'LR', 'MG', 'MW', 'ML', 'MR', 'MU', 'MZ', 'NA', 'NE', 'NG', 'RW', 'SN', 'SC', 'SL', 'SO', 'ZA', 'SS', 'SD', 'SZ', 'TZ', 'TG', 'UG', 'ZM', 'ZW',
  'AG', 'BS', 'BB', 'BZ', 'CU', 'DM', 'DO', 'GD', 'GY', 'HT', 'JM', 'KN', 'LC', 'VC', 'SR', 'TT', 'FJ', 'PG', 'WS', 'SB', 'TO', 'VU',
]);
/**
 * La nacionalidad puede llevar el cupo de licencia pegado cuando no coincide con el país (jugadores reales):
 * «CD+NAC» = de la R. D. del Congo, pero con licencia de formación española. countryOf devuelve solo el país.
 */
export const countryOf = (nationality: string) => nationality.split('+')[0]!;
export function cupoOf(nationality: string): Cupo {
  const forced = nationality.split('+')[1];
  if (forced === 'NAC' || forced === 'COM' || forced === 'EXT') return forced;
  if (nationality === 'ES') return 'NAC';
  return COMMUNITY.has(nationality) ? 'COM' : 'EXT';
}
export const CUPO_LABEL: Record<Cupo, string> = { NAC: 'Nacional', COM: 'Comunitario', EXT: 'Extracomunitario' };

/** Colores (principal, secundario, detalle) de los clubes españoles para camisetas y escudos. */
export const CLUB_COLORS: Record<string, [string, string, string]> = {
  RMA: ['#ffffff', '#5b2a86', '#d4af37'], FCB: ['#a50044', '#004d98', '#edbb00'], VBC: ['#f47b20', '#111111', '#ffffff'], UNI: ['#006a35', '#7a1f6b', '#ffffff'],
  BAS: ['#1d3c8f', '#c8102e', '#ffffff'], CAN: ['#0b3c8c', '#f6c400', '#ffffff'], MUR: ['#b31f2f', '#1a1a1a', '#ffffff'], JOV: ['#0e8a3f', '#111111', '#ffffff'],
  BLB: ['#111111', '#c8102e', '#ffffff'], ZAR: ['#c8102e', '#ffffff', '#1a1a1a'], BRE: ['#5ab4e5', '#ffffff', '#0b3c8c'], ILE: ['#d01f2e', '#1a1a1a', '#ffffff'],
  GIR: ['#c8102e', '#ffffff', '#111111'], AND: ['#003da5', '#fce300', '#d52b1e'], MAN: ['#cf1f2d', '#111111', '#ffffff'], BUR: ['#6a2a8a', '#ffffff', '#c8a400'],
  COR: ['#0057a8', '#ffffff', '#c8102e'], OBR: ['#003b7a', '#ffffff', '#7ec8f2'], GCA: ['#f7d116', '#0057a8', '#ffffff'], GRA: ['#b31f2f', '#ffffff', '#1a8a3a'],
  EST: ['#0057a8', '#ffffff', '#111111'], PAL: ['#5b2a86', '#ffffff', '#d4af37'], FUE: ['#f47b20', '#003b7a', '#ffffff'], OVI: ['#003b7a', '#ffffff', '#5ab4e5'],
  GBC: ['#0057a8', '#ffffff', '#111111'], MEN: ['#e3001b', '#ffffff', '#111111'], TIZ: ['#7a1f2b', '#ffffff', '#d4af37'], OUR: ['#1a1a1a', '#ffffff', '#c8102e'],
  ALI: ['#0057a8', '#ffffff', '#c8102e'], CTB: ['#008f4c', '#ffffff', '#111111'], ZAM: ['#7a1f2b', '#ffffff', '#111111'], PMB: ['#b31f2f', '#ffffff', '#0057a8'],
  FIB: ['#d01f2e', '#ffffff', '#111111'], COT: ['#008f4c', '#ffffff', '#d4af37'], C87: ['#0b3c8c', '#f6c400', '#ffffff'], ALB: ['#c8102e', '#ffffff', '#111111'],
};

/**
 * Clubes extranjeros (nombres públicos) para las competiciones europeas. Las plantillas son inventadas y la
 * participación de cada club no reproduce una temporada concreta.
 */
export interface ForeignClub { name: string; short: string; city: string; country: string; comp: 4 | 5 | 6; strength: number; colors: [string, string, string] }
export const FOREIGN_CLUBS: ForeignClub[] = [
  { name: 'Olympiacos', short: 'OLY', city: 'El Pireo', country: 'GR', comp: 4, strength: 6, colors: ['#c8102e', '#ffffff', '#111111'] },
  { name: 'Panathinaikos', short: 'PAO', city: 'Atenas', country: 'GR', comp: 4, strength: 6, colors: ['#0b7a3e', '#ffffff', '#111111'] },
  { name: 'Fenerbahçe', short: 'FEN', city: 'Estambul', country: 'TR', comp: 4, strength: 6, colors: ['#0b1e5b', '#f6d200', '#ffffff'] },
  { name: 'Anadolu Efes', short: 'EFS', city: 'Estambul', country: 'TR', comp: 4, strength: 4, colors: ['#0b2a6b', '#e30613', '#ffffff'] },
  { name: 'Žalgiris Kaunas', short: 'ZAL', city: 'Kaunas', country: 'LT', comp: 4, strength: 4, colors: ['#0b7a3e', '#ffffff', '#111111'] },
  { name: 'Partizan', short: 'PAR', city: 'Belgrado', country: 'RS', comp: 4, strength: 4, colors: ['#111111', '#ffffff', '#888888'] },
  { name: 'Crvena zvezda', short: 'CZV', city: 'Belgrado', country: 'RS', comp: 4, strength: 4, colors: ['#c8102e', '#ffffff', '#111111'] },
  { name: 'AS Monaco', short: 'MON', city: 'Mónaco', country: 'FR', comp: 5, strength: 3, colors: ['#c8102e', '#ffffff', '#111111'] },
  { name: 'Maccabi Tel Aviv', short: 'MTA', city: 'Tel Aviv', country: 'IL', comp: 4, strength: 3, colors: ['#f6d200', '#0b2a6b', '#ffffff'] },
  { name: 'Virtus Bologna', short: 'VIR', city: 'Bolonia', country: 'IT', comp: 4, strength: 3, colors: ['#111111', '#ffffff', '#888888'] },
  { name: 'Olimpia Milano', short: 'MIL', city: 'Milán', country: 'IT', comp: 4, strength: 4, colors: ['#e30613', '#ffffff', '#111111'] },
  { name: 'Bayern Múnich', short: 'BAY', city: 'Múnich', country: 'DE', comp: 4, strength: 3, colors: ['#dc052d', '#ffffff', '#0066b2'] },
  { name: 'Hapoel Jerusalén', short: 'HJE', city: 'Jerusalén', country: 'IL', comp: 5, strength: 2, colors: ['#e30613', '#ffffff', '#111111'] },
  { name: 'Lietkabelis', short: 'LIE', city: 'Panevėžys', country: 'LT', comp: 5, strength: 1, colors: ['#f47b20', '#111111', '#ffffff'] },
  { name: 'Bahçeşehir Koleji', short: 'BAH', city: 'Estambul', country: 'TR', comp: 5, strength: 1, colors: ['#0b2a6b', '#f6d200', '#ffffff'] },
  { name: 'Türk Telekom', short: 'TTA', city: 'Ankara', country: 'TR', comp: 5, strength: 1, colors: ['#e30613', '#0b2a6b', '#ffffff'] },
  { name: 'Ratiopharm Ulm', short: 'ULM', city: 'Ulm', country: 'DE', comp: 5, strength: 1, colors: ['#f47b20', '#0b2a6b', '#ffffff'] },
  { name: 'Aquila Trento', short: 'TRE', city: 'Trento', country: 'IT', comp: 5, strength: 1, colors: ['#003b7a', '#ffffff', '#111111'] },
  { name: 'Reyer Venezia', short: 'VEN', city: 'Venecia', country: 'IT', comp: 5, strength: 1, colors: ['#7a1f2b', '#d4af37', '#ffffff'] },
  { name: 'Cedevita Olimpija', short: 'CED', city: 'Liubliana', country: 'SI', comp: 5, strength: 1, colors: ['#0b7a3e', '#f6d200', '#ffffff'] },
  { name: 'Budućnost', short: 'BUD', city: 'Podgorica', country: 'ME', comp: 5, strength: 1, colors: ['#0b2a6b', '#ffffff', '#111111'] },
  { name: 'Paris Basketball', short: 'PAB', city: 'París', country: 'FR', comp: 4, strength: 3, colors: ['#111111', '#ffffff', '#c8102e'] },
  { name: 'Wolves Vilnius', short: 'WOL', city: 'Vilna', country: 'LT', comp: 5, strength: 0, colors: ['#111111', '#c8102e', '#ffffff'] },
  { name: 'Hamburg Towers', short: 'HAM', city: 'Hamburgo', country: 'DE', comp: 5, strength: 0, colors: ['#111111', '#ffffff', '#f47b20'] },
  { name: 'AEK Atenas', short: 'AEK', city: 'Atenas', country: 'GR', comp: 6, strength: 1, colors: ['#f6d200', '#111111', '#ffffff'] },
  { name: 'Rytas Vilnius', short: 'RYT', city: 'Vilna', country: 'LT', comp: 6, strength: 1, colors: ['#0b2a6b', '#7ec8f2', '#ffffff'] },
  { name: 'Galatasaray', short: 'GAL', city: 'Estambul', country: 'TR', comp: 6, strength: 1, colors: ['#a90432', '#fdb912', '#ffffff'] },
  { name: 'Tofaş', short: 'TOF', city: 'Bursa', country: 'TR', comp: 6, strength: 0, colors: ['#0b2a6b', '#ffffff', '#111111'] },
  { name: 'Karşıyaka', short: 'KSK', city: 'Esmirna', country: 'TR', comp: 6, strength: 0, colors: ['#0b7a3e', '#c8102e', '#ffffff'] },
  { name: 'Nanterre 92', short: 'NAN', city: 'Nanterre', country: 'FR', comp: 6, strength: 0, colors: ['#c8102e', '#ffffff', '#111111'] },
  { name: 'Le Mans Sarthe', short: 'LEM', city: 'Le Mans', country: 'FR', comp: 6, strength: 0, colors: ['#111111', '#7ec8f2', '#ffffff'] },
  { name: 'Peristeri', short: 'PER', city: 'Atenas', country: 'GR', comp: 6, strength: -1, colors: ['#0b2a6b', '#ffffff', '#111111'] },
  { name: 'Niners Chemnitz', short: 'CHE', city: 'Chemnitz', country: 'DE', comp: 6, strength: -1, colors: ['#5b2a86', '#ffffff', '#111111'] },
  { name: 'Bnei Herzliya', short: 'BNE', city: 'Herzliya', country: 'IL', comp: 6, strength: -1, colors: ['#f47b20', '#111111', '#ffffff'] },
  { name: 'Igokea', short: 'IGO', city: 'Aleksandrovac', country: 'RS', comp: 6, strength: -1, colors: ['#c8102e', '#ffffff', '#0b2a6b'] },
  { name: 'Dinamo Sassari', short: 'SAS', city: 'Sassari', country: 'IT', comp: 6, strength: -1, colors: ['#0b2a6b', '#ffffff', '#111111'] },
  // v0.17: formato real (EuroLeague de 20, EuroCup y Champions de 32). La EuroLeague 2026-27 tiene además a Hapoel
  // Tel Aviv, Dubai, Beşiktaş, ASVEL y Paris (Eurohoops y clasificaciones oficiales); en EuroCup y Champions, la
  // lista es orientativa. Aquí solo los de países sin liga en el juego; los demás salen de su liga (EURO_FROM_LEAGUES).
  { name: 'Hapoel Tel Aviv', short: 'HTA', city: 'Tel Aviv', country: 'IL', comp: 4, strength: 4, colors: ['#c8102e', '#ffffff', '#111111'] },
  { name: 'Dubai Basketball', short: 'DUB', city: 'Dubái', country: 'AE', comp: 4, strength: 3, colors: ['#111111', '#d4af37', '#ffffff'] },
  { name: 'Śląsk Wrocław', short: 'SLA', city: 'Breslavia', country: 'PL', comp: 5, strength: 0, colors: ['#0b7a3e', '#ffffff', '#c8102e'] },
  { name: 'Balkan Botevgrad', short: 'BAL', city: 'Botevgrad', country: 'BG', comp: 5, strength: -1, colors: ['#0b7a3e', '#ffffff', '#111111'] },
  { name: 'U-BT Cluj-Napoca', short: 'CLU', city: 'Cluj-Napoca', country: 'RO', comp: 5, strength: 0, colors: ['#111111', '#ffffff', '#c8102e'] },
  { name: 'Šiauliai', short: 'SIA', city: 'Šiauliai', country: 'LT', comp: 5, strength: -1, colors: ['#c8102e', '#ffffff', '#0b2a6b'] },
  { name: 'London Lions', short: 'LON', city: 'Londres', country: 'GB', comp: 5, strength: -1, colors: ['#111111', '#d4af37', '#ffffff'] },
  { name: 'Spartak Subotica', short: 'SPA', city: 'Subotica', country: 'RS', comp: 6, strength: -1, colors: ['#0b2a6b', '#ffffff', '#c8102e'] },
  { name: 'ERA Nymburk', short: 'NYM', city: 'Nymburk', country: 'CZ', comp: 6, strength: -1, colors: ['#0b2a6b', '#ffffff', '#111111'] },
  { name: 'Cibona', short: 'CIB', city: 'Zagreb', country: 'HR', comp: 6, strength: -1, colors: ['#0b2a6b', '#ffffff', '#111111'] },
  { name: 'Antwerp Giants', short: 'ANT', city: 'Amberes', country: 'BE', comp: 6, strength: -1, colors: ['#f47b20', '#111111', '#ffffff'] },
  { name: 'Hapoel Holon', short: 'HOL', city: 'Holón', country: 'IL', comp: 6, strength: 0, colors: ['#5b2a86', '#f6d200', '#ffffff'] },
  { name: 'FC Porto', short: 'FCP', city: 'Oporto', country: 'PT', comp: 6, strength: -1, colors: ['#0b2a6b', '#ffffff', '#111111'] },
  { name: 'Pardubice', short: 'PAR2', city: 'Pardubice', country: 'CZ', comp: 6, strength: -1, colors: ['#c8102e', '#ffffff', '#111111'] },
  { name: 'Falco Szombathely', short: 'FAL', city: 'Szombathely', country: 'HU', comp: 6, strength: -1, colors: ['#0b7a3e', '#ffffff', '#111111'] },
  { name: 'Anwil Włocławek', short: 'ANW', city: 'Włocławek', country: 'PL', comp: 6, strength: -1, colors: ['#0b2a6b', '#ffffff', '#5ab4e5'] },
  { name: 'Benfica', short: 'BEN', city: 'Lisboa', country: 'PT', comp: 6, strength: -1, colors: ['#c8102e', '#ffffff', '#111111'] },
  { name: 'Kalev/Cramo', short: 'KAL', city: 'Tallin', country: 'EE', comp: 6, strength: -1, colors: ['#0b2a6b', '#ffffff', '#111111'] },
  { name: 'Szolnoki Olajbányász', short: 'SZO', city: 'Szolnok', country: 'HU', comp: 6, strength: -1, colors: ['#0b2a6b', '#ffffff', '#f6d200'] },
];
/** v0.17: clubes de las ligas extranjeras del juego que juegan en Europa con el formato real (por nombre y país). */
export const EURO_FROM_LEAGUES: { name: string; country: string; comp: 4 | 5 | 6 }[] = [
  { name: 'Beşiktaş', country: 'TR', comp: 4 }, { name: 'LDLC ASVEL', country: 'FR', comp: 4 },
  { name: 'JL Bourg', country: 'FR', comp: 5 }, { name: 'Cholet Basket', country: 'FR', comp: 5 }, { name: 'Napoli Basket', country: 'IT', comp: 5 },
  { name: 'Pallacanestro Trieste', country: 'IT', comp: 5 }, { name: 'Germani Brescia', country: 'IT', comp: 5 }, { name: 'PAOK', country: 'GR', comp: 5 },
  { name: 'Aris', country: 'GR', comp: 5 }, { name: 'Promitheas Patras', country: 'GR', comp: 5 }, { name: 'Aliağa Petkimspor', country: 'TR', comp: 5 },
  { name: 'Manisa Basket', country: 'TR', comp: 5 }, { name: 'Skyliners Frankfurt', country: 'DE', comp: 5 },
  { name: 'ALBA Berlin', country: 'DE', comp: 6 }, { name: 'Telekom Baskets Bonn', country: 'DE', comp: 6 }, { name: 'Würzburg Baskets', country: 'DE', comp: 6 },
  { name: 'SIG Strasbourg', country: 'FR', comp: 6 },
];
/** v0.17: hay nombres para esa nacionalidad. */
export const hasNamePool = (nat: string) => !!POOLS[nat];
/** Nombre corto de las competiciones. */
export const COMP_INFO: Record<number, { name: string; short: string; kind: string }> = {
  1: { name: 'Liga ACB', short: 'ACB', kind: 'liga' },
  2: { name: 'Primera FEB', short: 'FEB', kind: 'liga' },
  3: { name: 'Copa del Rey', short: 'Copa', kind: 'copa' },
  4: { name: 'EuroLeague', short: 'EL', kind: 'europea' },
  5: { name: 'EuroCup', short: 'EC', kind: 'europea' },
  6: { name: 'Basketball Champions League', short: 'BCL', kind: 'europea' },
  7: { name: 'Betclic ÉLITE (Francia)', short: 'FRA', kind: 'extranjera' },
  8: { name: 'Serie A (Italia)', short: 'ITA', kind: 'extranjera' },
  9: { name: 'BBL (Alemania)', short: 'GER', kind: 'extranjera' },
  10: { name: 'Süper Ligi (Turquía)', short: 'TUR', kind: 'extranjera' },
  11: { name: 'Basket League (Grecia)', short: 'GRE', kind: 'extranjera' },
  12: { name: 'NBA', short: 'NBA', kind: 'extranjera' },
  13: { name: 'NCAA', short: 'NCAA', kind: 'extranjera' },
  14: { name: 'NBA Europe', short: 'NBAE', kind: 'europea' },
  15: { name: 'NBA G League', short: 'GL', kind: 'extranjera' },
  16: { name: 'Supercopa Endesa', short: 'SC', kind: 'copa' },
  17: { name: 'Copa de Francia', short: 'CFRA', kind: 'copa' },
  18: { name: 'Coppa Italia', short: 'CITA', kind: 'copa' },
  19: { name: 'BBL-Pokal', short: 'CGER', kind: 'copa' },
  20: { name: 'Copa de Turquía', short: 'CTUR', kind: 'copa' },
  21: { name: 'Copa de Grecia', short: 'CGRE', kind: 'copa' },
  22: { name: 'Copa de la NBA', short: 'CNBA', kind: 'copa' },
};

/** v0.34: equipos en los playoffs de cada liga rápida (12: NBA). Aquí para que la interfaz no cargue todo el juego (leagues.ts). */
export const PO_SIZE: Record<number, number> = { 7: 8, 8: 8, 9: 8, 10: 8, 11: 8, 12: 16, 13: 8, 15: 8 };
