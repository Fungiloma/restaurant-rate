// Correcciones a mano de la lista de ciudades, para scripts/cities.ts. Lo que no está aquí sale de las fuentes tal cual.
// Los municipios van con su código del INE y los demás sitios con su número de GeoNames.

/** Con dos nombres oficiales se muestra el castellano. El INE no dice cuál es: en la Comunitat Valenciana va el segundo y en el resto el primero, salvo estos. */
export const SECOND = ['Laudio', 'Erriberagoitia', 'Agurain', 'Arrasate', 'Donostia', 'Altsasu', 'Abaurregaina', 'Abaurrepea', 'Auritz', 'Olazti', 'Orreaga', 'Doneztebe', 'Urdazubi', 'Luzaide', 'Hiriberri', 'Karrantza Harana', 'Urduña'];
export const FIRST = ['Chilches', 'Suera'];

/** Nombre que se muestra. */
export const NAMES: Record<string, string> = {
  46250: 'Valencia',
  11042: 'Zahara de la Sierra',
  // Todos dicen Platja d'Aro; el oficial es «Castell d'Aro, Platja d'Aro i s'Agaró».
  17048: "Platja d'Aro",
  // Ciudades del mundo por como se las llama, no por su nombre completo.
  2925533: 'Fráncfort',
  292968: 'Abu Dabi',
  353219: 'Ciudad 6 de Octubre',
  1855612: 'Nara',
  2558545: 'Alhucemas',
  2410763: 'Santo Tomé',
  3521081: 'Puebla',
  3526617: 'Xalapa',
  3516266: 'Tapachula',
  3522790: 'Naucalpan',
  3523466: 'Matamoros',
  3515302: 'Toluca',
  3533462: 'Acapulco',
  3991164: 'Querétaro',
  3998655: 'León',
  4011743: 'Durango',
  // El artículo de Wikipedia es de otra cosa del mismo sitio, o el nombre en español ya no se usa.
  259973: 'Quíos',
  303750: 'Nusaybin',
  304916: 'Malazgirt',
  745026: 'Iznik',
  2633866: 'Wimbledon',
  2634341: 'Westminster',
  2646976: 'Highbury',
  2867613: 'Hannoversch Münden',
  2945358: 'Brandeburgo',
  2993458: 'Mónaco',
  3025466: 'Cherburgo',
  3041563: 'Andorra la Vella',
  3167096: 'Sassari',
  3168070: 'San Marino',
  3171058: 'Piacenza',
  // Localidades mal escritas en GeoNames.
  6354969: 'Playa del Inglés',
  2512145: 'Punta Mujeres',
  6694300: 'El Entrego',
  11169232: 'La Gangosa',
  3113085: 'Portosín',
};

/** Otras formas de escribirlo que no trae ninguna fuente. */
export const ALSO: Record<string, string[]> = {
  '08279': ['Tarrasa'],
  // Municipios cuyo artículo de Wikipedia no se encuentra por su nombre oficial.
  '03017': ['Alquería de Aznar'],
  '03136': ['Valle de Gallinera'],
  '08023': ['Bigas y Riells', 'Bigues i Riells'],
  12119: ['Torre Embesora'],
  12120: ['Torre Endoménech'],
  17028: ['Bruñola'],
  17034: ['Calonge y San Antonio'],
  46069: ['Benisuera'],
  46127: ['Fuente Encarroz'],
  46183: ['La Ollería'],
  46204: ['El Puig', 'Puig'],
  46257: ['Villanueva de Castellón', 'Castellón de la Ribera'],
  48002: ['Abanto y Ciérvana', 'Abanto'],
  48039: ['Garay'],
  48080: ['Valle de Trápaga', 'Trápaga', 'Trapagaran'],
  48087: ['Trucíos'],
  2925533: ['Frankfurt', 'Fráncfort del Meno'],
  17048: ['Playa de Aro', "Castell-Platja d'Aro", "Castell d'Aro", "S'Agaró"],
};

/** Países que el navegador llama de otra forma. */
export const COUNTRIES: Record<string, string> = { CI: 'Costa de Marfil', HK: 'Hong Kong', MO: 'Macao', MM: 'Myanmar', PS: 'Palestina', TL: 'Timor Oriental' };

/** Localidades que se nombran como destino y no son municipio. La provincia sale del mapa. Coordenadas de su artículo en es.wikipedia (Mondello y Cap Ferret, en.wikipedia); Costa Ballena, Nueva Andalucía y Seminyak no las llevan allí y son aproximadas. Sin país, España. */
export interface Locality { name: string; at: [number, number]; also?: string[]; country?: string; region?: string }
export const LOCALITIES: Locality[] = [
  // Asturias
  { name: 'Luanco', at: [43.617, -5.788] },
  { name: 'Candás', at: [43.589, -5.766] },
  { name: 'Luarca', at: [43.545, -6.54] },
  { name: 'Arriondas', at: [43.386, -5.191], also: ['Les Arriondes'] },
  { name: 'Lastres', at: [43.514, -5.27], also: ['Llastres'] },
  { name: 'Tazones', at: [43.546, -5.4] },
  { name: 'Arenas de Cabrales', at: [43.306, -4.823], also: ['Las Arenas', 'Las Arenas de Cabrales'] },
  // Andalucía
  { name: 'Los Caños de Meca', at: [36.186, -6.011], also: ['Caños de Meca'] },
  { name: 'Zahara de los Atunes', at: [36.136, -5.846] },
  { name: 'El Palmar (Cádiz)', at: [36.233, -6.067], also: ['El Palmar', 'El Palmar de Vejer'] },
  { name: 'Sotogrande', at: [36.278, -5.29] },
  { name: 'Costa Ballena', at: [36.69, -6.41] },
  { name: 'San Enrique de Guadiaro', at: [36.305, -5.293], also: ['San Enrique'] },
  { name: 'El Rocío', at: [37.132, -6.483] },
  { name: 'Isla Canela', at: [37.173, -7.378] },
  { name: 'Cabo de Gata', at: [36.782, -2.244], also: ['El Cabo de Gata', 'San Miguel de Cabo de Gata'] },
  { name: 'Las Negras', at: [36.88, -2.005] },
  { name: 'Agua Amarga', at: [36.941, -1.935], also: ['Aguamarga'] },
  { name: 'Puerto Banús', at: [36.487, -4.952] },
  { name: 'Nueva Andalucía', at: [36.5, -4.965] },
  { name: 'La Cala de Mijas', at: [36.505, -4.68] },
  { name: 'Calahonda (Málaga)', at: [36.495, -4.726], also: ['Calahonda', 'Sitio de Calahonda'] },
  { name: 'Calahonda (Granada)', at: [36.701, -3.416], also: ['Calahonda'] },
  { name: 'Benajarafe', at: [36.718, -4.196] },
  { name: 'Caleta de Vélez', at: [36.733, -4.05], also: ['La Caleta de Vélez'] },
  { name: 'Sabinillas', at: [36.359, -5.228], also: ['San Luis de Sabinillas'] },
  // Región de Murcia y Comunitat Valenciana
  { name: 'Cabo de Palos', at: [37.636, -0.689] },
  { name: 'La Azohía', at: [37.553, -1.17] },
  { name: 'Puerto de Sagunto', at: [39.657, -0.22], also: ['Port de Sagunt', 'El Puerto de Sagunto', 'Grao de Murviedro'] },
  { name: 'El Saler', at: [39.383, -0.333] },
  { name: 'El Palmar (Valencia)', at: [39.31, -0.318], also: ['El Palmar'] },
  { name: 'Port Saplaya', at: [39.512, -0.321] },
  // Catalunya
  { name: 'Llafranc', at: [41.894, 3.194], also: ['Llafranch'] },
  { name: 'Tamariu', at: [41.92, 3.21] },
  { name: 'Calella de Palafrugell', at: [41.888, 3.183] },
  { name: 'Peratallada', at: [41.978, 3.09] },
  { name: 'Empuriabrava', at: [42.25, 3.117], also: ['Ampuriabrava'] },
  { name: 'Baqueira', at: [42.699, 0.947], also: ['Baqueira-Beret', 'Vaquèira'] },
  { name: 'Taüll', at: [42.519, 0.849], also: ['Tahull'] },
  { name: 'Salardú', at: [42.707, 0.901] },
  // Aragón
  { name: 'Formigal', at: [42.774, -0.361], also: ['El Formigal'] },
  { name: 'Candanchú', at: [42.788, -0.528] },
  { name: 'Astún', at: [42.81, -0.506] },
  // Illes Balears
  { name: 'Binibeca', at: [39.82, 4.24], also: ['Binibèquer', 'Binibeca Vell', 'Binibeca Viejo'] },
  { name: 'Portals Nous', at: [39.534, 2.57] },
  { name: "Port d'Andratx", at: [39.544, 2.389], also: ['Puerto de Andratx', 'Puerto de Andraitx', 'Puerto de Andrach'] },
  // Canarias
  { name: 'Los Cristianos', at: [28.05, -16.717] },
  { name: 'Puerto de Mogán', at: [27.817, -15.765] },
  { name: 'Morro Jable', at: [28.051, -14.353], also: ['Morro del Jable'] },
  { name: 'Famara', at: [29.118, -13.566], also: ['Caleta de Famara', 'La Caleta de Famara'] },
  { name: 'El Golfo', at: [28.982, -13.83] },
  // Galicia y Euskadi
  { name: 'La Toja', at: [42.489, -8.849], also: ['A Toxa', 'Isla de La Toja', 'Illa da Toxa'] },
  { name: 'Panxón', at: [42.142, -8.825], also: ['Panjón'] },
  { name: 'Algorta', at: [43.353, -3.012] },
  { name: 'Neguri', at: [43.339, -3.006] },
  { name: 'Las Arenas (Getxo)', at: [43.326, -3.013], also: ['Las Arenas', 'Areeta'] },
  // Fuera de España
  { name: 'Manarola', at: [44.106, 9.727], country: 'Italia', region: 'Liguria' },
  { name: 'Corniglia', at: [44.12, 9.709], country: 'Italia', region: 'Liguria' },
  { name: 'Mondello', at: [38.201, 13.323], country: 'Italia', region: 'Sicilia' },
  { name: 'Cap Ferret', at: [44.646, -1.249], also: ['Cabo Ferret'], country: 'Francia', region: 'Nouvelle-Aquitaine' },
  { name: 'Hossegor', at: [43.658, -1.427], also: ['Soorts-Hossegor'], country: 'Francia', region: 'Nouvelle-Aquitaine' },
  { name: 'Mont Saint-Michel', at: [48.636, -1.511], also: ['Le Mont-Saint-Michel', 'Monte Saint-Michel'], country: 'Francia', region: 'Normandie' },
  { name: 'Monsaraz', at: [38.433, -7.383], country: 'Portugal', region: 'Évora' },
  { name: 'Caminha', at: [41.833, -8.833], country: 'Portugal', region: 'Viana do Castelo' },
  { name: 'Melides', at: [38.147, -8.729], country: 'Portugal', region: 'Setúbal' },
  { name: 'Merzouga', at: [31.099, -4.012], country: 'Marruecos', region: 'Drâa-Tafilalet' },
  { name: 'Seminyak', at: [-8.691, 115.168], country: 'Indonesia', region: 'Bali' },
  { name: 'Santorini', at: [36.415, 25.433], also: ['Santorín'], country: 'Grecia', region: 'South Aegean' },
];

/** Fichas de GeoNames que sobran: barrios, o aldeas y sitios inventados con la población de un municipio que se llama igual en otra parte. */
export const SKIP: Record<number, string> = {
  2520425: 'Campiña, en Sorihuela del Guadalimar, con 67.904 habitantes',
  2521486: 'Atamaría, urbanización de Cartagena, con 30.000',
  3105805: 'Vilaseca, junto a Torelló, con la población de Vila-seca (Tarragona)',
  11550029: 'Rosas, barrio de Madrid',
  8259951: 'Príncipe, barrio de Ceuta',
  6533820: 'Sant Cristòfol de les Fonts, barrio de Olot',
  3115631: 'Navalquejigo, despoblado de El Escorial, con 3.000',
  3111807: 'Ribeira, aldea de A Estrada, con la población de Ribeira (A Coruña)',
  2509974: 'Valdés, en Moclinejo, con la de Valdés (Asturias)',
  2518597: 'El Casar, en Campillo de Llerena, con la de El Casar (Guadalajara)',
  2511704: 'Rosalejo, en Anchuras, con la de Rosalejo (Cáceres)',
  3111240: 'Ruesga, en Cervera de Pisuerga, con la de Ruesga (Cantabria)',
  3125713: 'Castro, en Paradela, con la de Castro de Rei',
  3114732: 'Outeiro, en Pol, con la de Outeiro de Rei',
  3119822: 'La Cuesta, en Turégano, con la de La Cuesta (La Laguna)',
  3129154: 'Avellaneda, barrio de Zalla',
  3121286: 'Elexalde, «junto a la iglesia»: el centro de Gorliz',
  3129911: 'Elexalde, el de Arakaldo',
  3126854: 'Landa, el de Urduliz',
  3113325: 'Herriko Plaza, «plaza del pueblo»: el de Artea',
  3128594: 'Barrio de la Iglesia, el de Ruiloba',
  3119220: 'La Plaza, el de Teverga',
  12148860: 'Camí Vell de Sant Mateu, un camino',
  12148861: 'Cap Martinet, una urbanización',
};

/** Fichas de GeoNames que son un municipio con otro nombre: el antiguo, el de su capital o uno mal escrito. */
export const SAME: Record<number, string> = {
  2521137: '18027', // Benalúa de Guadix
  2519761: '23025', // Castellar de Santisteban
  2516733: '23040', // Higuera de Arjona, hoy Lahiguera
  2509329: '06162', // Zarza de Alange
  2521544: '10023', // Arroyomolinos de Montánchez
  3125800: '17048', // Castell-Platja d'Aro
  6693046: '08122', // Sant Joan de Mediona
  3110304: '08177', // Sant Maurici de la Quar
  3130365: '24003', // Alija de los Melones
  3126616: '24036', // Candín, hoy Valle de Ancares
  2509564: '46257', // Villanueva de Castellón
  2511996: '46212', // Real de Montroi
  2522053: '46024', // Alfara de Algimia
  3109374: '12103', // Sarratella
  3126721: '26037', // Camproviín
  3110497: '48071', // San Julián de Muskiz
  3105651: '39099', // Villaescusa, situado en Campoo
  3115082: '31193', // Oltza
  6269610: '31260', // Yerri
  3123054: '31092', // Erroibar, Erro en euskera
  3110098: '12101', // Sant Rafel del Maestrat
};

/** Sitios cercanos con nombre parecido que sí son dos. */
export const APART: [string, string][] = [
  ['Cártama', 'Estación de Cártama'],
  ['Islantilla', 'La Antilla'],
  ["Port d'Andratx", 'Andratx'],
  ['Sóller', 'Port de Sóller'],
  ['Alcúdia', "Port d'Alcúdia"],
  ['Alcúdia', "Platja d'Alcúdia"],
  ["Platja d'Alcúdia", "Port d'Alcúdia"],
  ['Alcanar', "Les Cases d'Alcanar"],
  ['Palafrugell', 'Calella de Palafrugell'],
  ['Cabrales', 'Arenas de Cabrales'],
];
