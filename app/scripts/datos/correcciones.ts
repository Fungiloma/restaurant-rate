// Correcciones a mano de la lista de ciudades, para scripts/cities.ts. Lo que no está aquí sale de las fuentes tal cual.
// Los municipios van con su código del INE y los demás sitios con su número de GeoNames.

/** Con dos nombres oficiales se muestra el castellano. El INE no dice cuál es: en la Comunitat Valenciana va el segundo y en el resto el primero, salvo estos. */
export const SECOND = ['Laudio', 'Erriberagoitia', 'Agurain', 'Arrasate', 'Donostia', 'Altsasu', 'Abaurregaina', 'Abaurrepea', 'Auritz', 'Olazti', 'Orreaga', 'Doneztebe', 'Urdazubi', 'Luzaide', 'Hiriberri', 'Karrantza Harana', 'Urduña'];
export const FIRST = ['Chilches', 'Suera'];

/** Nombre que se muestra. */
export const NAMES: Record<string, string> = {
  46250: 'Valencia',
  // El oficial es «Castelló», que casi siempre es la capital de la provincia.
  46257: 'Villanueva de Castellón',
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
  6697257: 'Valença',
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
  '07064': ['Villacarlos', 'Villa Carlos'],
  12040: ['Castelló'],
  12119: ['Torre Embesora'],
  12120: ['Torre Endoménech'],
  17028: ['Bruñola'],
  17034: ['Calonge y San Antonio'],
  46069: ['Benisuera'],
  46127: ['Fuente Encarroz'],
  46150: ['Luchente'],
  46183: ['La Ollería'],
  46204: ['El Puig', 'Puig'],
  33024: ['Xixón'],
  33044: ['Uviéu'],
  46257: ['Castellón de la Ribera'],
  48002: ['Abanto y Ciérvana', 'Abanto'],
  48039: ['Garay'],
  48080: ['Valle de Trápaga', 'Trápaga', 'Trapagaran'],
  48087: ['Trucíos'],
  // Nombres en castellano, siglas y otras lenguas que faltan o que llevaban a otro sitio.
  '08019': ['BCN', 'Barna'],
  46250: ['VLC'],
  35016: ['LPGC'],
  28134: ['Sanse'],
  20036: ['Fontarrabía'],
  2925533: ['Frankfurt', 'Fráncfort del Meno'],
  3041563: ['Andorra la Vieja'],
  3040051: ['Las Escaldas', 'Escaldes-Engordany'],
  3039163: ['San Julián de Loria'],
  5128581: ['NYC', 'New York City', 'NY'],
  4140963: ['Washington DC'],
  3530597: ['DF', 'México DF', 'Méjico', 'Méjico DF', 'Ciudad de Méjico'],
  3553478: ['Habana'],
  3703443: ['Panamá'],
  3448439: ['San Pablo'],
  2978640: ['San Malo'],
  2998324: ['Lila'],
  2987914: ['Perpinyà'],
  2800931: ['Bruges'],
  2797656: ['Ghent'],
  2886242: ['Cologne'],
  2910831: ['Hanover'],
  2925177: ['Friburgo', 'Friburgo de Brisgovia'],
  2711537: ['Göteborg'],
  2658813: ['San Moritz'],
  6697257: ['Valenza', 'Valença do Minho', 'Valenza do Miño', 'Valencia do Miño'],
  2732773: ['Viana del Castillo'],
  2261598: ['Villa Real de San Antonio'],
  2268615: ['Yelves'],
  2737640: ['Miranda de Duero'],
  2542997: ['Marraquech'],
  2464915: ['Susa'],
  2470384: ['Yerba'],
  284315: ['Belén'],
  1819729: ['HK'],
  1568043: ['Sapa'],
  17048: ['Playa de Aro', "Castell-Platja d'Aro", "Castell d'Aro", "S'Agaró"],
};

/** Países que el navegador llama de otra forma. */
export const COUNTRIES: Record<string, string> = { CI: 'Costa de Marfil', HK: 'Hong Kong', MO: 'Macao', MM: 'Myanmar', PS: 'Palestina', TL: 'Timor Oriental' };

/** Localidades que se nombran como destino y no son municipio. La provincia sale del mapa. Coordenadas de su artículo en es.wikipedia (Mondello y Cap Ferret, en.wikipedia); Canggu, Uluwatu, Cabo Roig y Santa Gertrudis, de otras fuentes; Costa Ballena, Nueva Andalucía, Lajares y Seminyak no las llevan allí y son aproximadas. Sin país, España. `island`: la isla entera, que se queda el nombre aunque lo lleve un pueblo. */
export interface Locality { name: string; at: [number, number]; also?: string[]; country?: string; region?: string; island?: boolean }
export const LOCALITIES: Locality[] = [
  // Islas
  { name: 'Mallorca', at: [39.617, 2.983], also: ['Isla de Mallorca'], island: true },
  { name: 'Menorca', at: [39.967, 4.083], also: ['Isla de Menorca'], island: true },
  { name: 'Gran Canaria', at: [27.959, -15.592], also: ['Isla de Gran Canaria'], island: true },
  { name: 'Lanzarote', at: [29.035, -13.635], also: ['Isla de Lanzarote'], island: true },
  { name: 'Fuerteventura', at: [28.4, -14], also: ['Isla de Fuerteventura'], island: true },
  { name: 'Tenerife', at: [28.269, -16.606], also: ['Isla de Tenerife'], island: true },
  { name: 'La Palma', at: [28.66, -17.86], also: ['Isla de La Palma'], island: true },
  { name: 'La Gomera', at: [28.115, -17.225], also: ['Isla de La Gomera'], island: true },
  { name: 'El Hierro', at: [27.75, -18], also: ['Isla de El Hierro', 'Isla del Hierro'], island: true },
  // Asturias
  { name: 'Luanco', at: [43.617, -5.788] },
  { name: 'Candás', at: [43.589, -5.766] },
  { name: 'Luarca', at: [43.545, -6.54] },
  { name: 'Arriondas', at: [43.386, -5.191], also: ['Les Arriondes'] },
  { name: 'Lastres', at: [43.514, -5.27], also: ['Llastres'] },
  { name: 'Tazones', at: [43.546, -5.4] },
  { name: 'Arenas de Cabrales', at: [43.306, -4.823], also: ['Las Arenas', 'Las Arenas de Cabrales'] },
  { name: 'Puerto de Vega', at: [43.565, -6.649] },
  { name: 'Covadonga', at: [43.312, -5.059], also: ['Cuadonga'] },
  // Cantabria
  { name: 'Somo', at: [43.449, -3.734] },
  { name: 'Pedreña', at: [43.444, -3.768] },
  { name: 'Unquera', at: [43.375, -4.515] },
  // Andalucía
  { name: 'Almerimar', at: [36.692, -2.781] },
  { name: 'Rodalquilar', at: [36.847, -2.042] },
  { name: 'Villaricos', at: [37.248, -1.771] },
  { name: 'El Portil', at: [37.211, -7.05] },
  { name: 'Novo Sancti Petri', at: [36.347, -6.166] },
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
  { name: 'Puerto de Mazarrón', at: [37.565, -1.265] },
  { name: 'Cabo Roig', at: [37.912, -0.724] },
  { name: 'Tabarca', at: [38.165, -0.475], also: ['Isla de Tabarca', 'Nueva Tabarca'] },
  { name: "L'Albir", at: [38.575, -0.068], also: ['El Albir'] },
  // El puerto y la playa son el mismo núcleo.
  { name: 'Grao de Gandia', at: [38.994, -0.162], also: ['Grau de Gandia', 'El Grao de Gandia', 'El Grao', 'Playa de Gandia', 'Platja de Gandia'] },
  { name: 'El Grao de Castellón', at: [39.975, 0.012], also: ['El Grao', 'Grau de Castelló', 'Grao de Castelló'] },
  { name: 'Alcossebre', at: [40.245, 0.277], also: ['Alcocéber', 'Alcocebre'] },
  { name: 'El Saler', at: [39.383, -0.333] },
  { name: 'El Palmar (Valencia)', at: [39.31, -0.318], also: ['El Palmar'] },
  { name: 'Port Saplaya', at: [39.512, -0.321] },
  // Catalunya
  { name: 'Llafranc', at: [41.894, 3.194], also: ['Llafranch'] },
  { name: 'Tamariu', at: [41.92, 3.21] },
  { name: 'Calella de Palafrugell', at: [41.888, 3.183] },
  { name: 'Peratallada', at: [41.978, 3.09] },
  { name: 'Empuriabrava', at: [42.25, 3.117], also: ['Ampuriabrava'] },
  { name: 'Miami Platja', at: [41.089, 0.961], also: ['Miami Playa'] },
  { name: 'La Molina', at: [42.334, 1.935] },
  { name: 'Arties', at: [42.701, 0.871] },
  { name: 'Baqueira', at: [42.699, 0.947], also: ['Baqueira-Beret', 'Vaquèira'] },
  { name: 'Taüll', at: [42.519, 0.849], also: ['Tahull'] },
  { name: 'Salardú', at: [42.707, 0.901] },
  // Aragón
  { name: 'Formigal', at: [42.774, -0.361], also: ['El Formigal'] },
  { name: 'Candanchú', at: [42.788, -0.528] },
  { name: 'Astún', at: [42.81, -0.506] },
  { name: 'Cerler', at: [42.595, 0.539] },
  // Illes Balears
  { name: 'Binibeca', at: [39.82, 4.24], also: ['Binibèquer', 'Binibeca Vell', 'Binibeca Viejo'] },
  { name: 'Cala Galdana', at: [39.937, 3.963], also: ['Cala Santa Galdana', 'Santa Galdana'] },
  { name: 'Fornells', at: [40.054, 4.128] },
  { name: 'Sa Coma', at: [39.576, 3.373] },
  { name: 'Santa Gertrudis', at: [38.998, 1.428], also: ['Santa Gertrudis de Fruitera'] },
  { name: 'Portals Nous', at: [39.534, 2.57] },
  { name: "Port d'Andratx", at: [39.544, 2.389], also: ['Puerto de Andratx', 'Puerto de Andraitx', 'Puerto de Andrach'] },
  // Canarias
  { name: 'Los Cristianos', at: [28.05, -16.717] },
  { name: 'Puerto de Mogán', at: [27.817, -15.765] },
  { name: 'Arguineguín', at: [27.762, -15.684] },
  { name: 'Meloneras', at: [27.74, -15.605], also: ['Las Meloneras'] },
  { name: 'Caleta de Fuste', at: [28.384, -13.87] },
  { name: 'Gran Tarajal', at: [28.212, -14.021] },
  { name: 'Lajares', at: [28.68, -13.936] },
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
  { name: 'Bali', at: [-8.41, 115.189], country: 'Indonesia', region: 'Bali' },
  { name: 'Seminyak', at: [-8.691, 115.168], country: 'Indonesia', region: 'Bali' },
  { name: 'Canggu', at: [-8.656, 115.134], country: 'Indonesia', region: 'Bali' },
  { name: 'Uluwatu', at: [-8.833, 115.083], country: 'Indonesia', region: 'Bali' },
  { name: 'Boracay', at: [11.975, 121.922], country: 'Filipinas', region: 'Western Visayas' },
  { name: 'Ko Phi Phi', at: [7.744, 98.781], also: ['Koh Phi Phi', 'Phi Phi', 'Islas Phi Phi', 'Phi Phi Islands', 'Phi Phi Don'], country: 'Tailandia', region: 'Krabi' },
  { name: 'Bayahibe', at: [18.367, -68.833], country: 'República Dominicana', region: 'La Altagracia' },
  { name: 'Montecarlo', at: [43.739, 7.425], also: ['Monte-Carlo'], country: 'Mónaco' },
  { name: 'Puerto Viejo', at: [9.656, -82.754], also: ['Puerto Viejo de Talamanca'], country: 'Costa Rica', region: 'Limón' },
  { name: 'Monteverde', at: [10.29, -84.825], country: 'Costa Rica', region: 'Puntarenas' },
  { name: 'José Ignacio', at: [-34.846, -54.633], country: 'Uruguay', region: 'Maldonado' },
  { name: 'Santorini', at: [36.415, 25.433], also: ['Santorín'], country: 'Grecia', region: 'South Aegean' },
];

/** Destinos muy visitados que no llegan a la población de las ciudades grandes: van también en la lista del móvil. Por su número de GeoNames; no cambian nada en la tabla del servidor. */
export const DESTINATIONS = new Set([
  // Italia: Venecia, Siena, Lucca, Matera, Lecce, Rávena, Asís, Sorrento, Positano, Amalfi, Ravello, Capri, Como, Bellagio, Taormina, Agrigento, Cefalú, Trapani, Alguer, Olbia, Mantua, Orvieto, Viterbo, San Gimignano, Montepulciano, Volterra, Cortona, Portofino, Rapallo, Monterosso al Mare, Vernazza, Riomaggiore, La Spezia, Alberobello, Polignano a Mare, Ostuni, Monopoli, Pompeya, Tropea, Cortina d’Ampezzo, Aosta, Sirmione, Riva del Garda, San Remo, Urbino, Noto, Ragusa, Caserta, Tívoli, Frascati, Burano, Porto Cervo, Courmayeur, Desenzano del Garda, Stresa, Alba, Asti, Cremona, Pavía
  3164603, 3166548, 3174530, 3173721, 3174953, 3169561, 3182722, 3166350, 3170051, 3183130, 3169562, 3180630, 3178229, 3182230, 2522975, 2525764, 2525041, 2522876, 3183284, 3172087, 3174051, 3171874, 3164039, 3168320, 3172794, 3163962, 3177948, 3170092, 3169602, 3172769, 3164535, 3169333, 3175081, 3183330, 3170382, 3171786, 3173131, 3170335, 2522847, 3177952, 3182997, 3166499, 3169272, 3167777, 3165035, 2523998, 2523650, 3179866, 3165624, 3176589, 3181402, 6544029, 3177872, 3177610, 3166101, 3183364, 3182714, 3177838, 3171366,
  // Francia: Biarritz, Bayona, San Juan de Luz, Carcasona, Colmar, Aviñón, Arlés, Cannes, Antibes, Saint-Tropez, Menton, Annecy, Chamonix, Honfleur, Deauville, Saint-Malo, Bayeux, Épernay, Versalles, Fontainebleau, Lourdes, Albi, Sarlat, Rocamadour, Arcachon, La Rochelle, Vannes, Quimper, Dinan, Hendaya, Colliure, Narbona, Pau, Beaune, Ajaccio, Bastia, Bonifacio, Porto-Vecchio, Calvi, Giverny, Amboise, Blois, Foix, Courchevel, Val-d’Isère, Megève, Saint-Émilion, Cassis, Étretat, Chartres
  3032797, 3034475, 2979309, 3028641, 3024297, 3035681, 3036938, 3028808, 3037456, 2976742, 2994497, 3037543, 3027301, 3013173, 3021668, 2978640, 3034483, 3020062, 2969679, 3018074, 2997395, 3038261, 2976007, 2983333, 3037253, 3006787, 2970777, 2984701, 3021356, 3013534, 3024314, 2990919, 2988358, 3034126, 3038334, 3034640, 3031801, 2985947, 3029090, 3015907, 3037902, 3032213, 3018174, 3023065, 2971074, 2994768, 2980392, 3028431, 3019355, 3026467,
  // Portugal: Sintra, Cascais, Évora, Aveiro, Óbidos, Nazaré, Fátima, Tomar, Guimarães, Viana do Castelo, Lagos, Albufeira, Faro, Tavira, Portimão, Vilamoura, Ponta Delgada, Elvas, Peniche, Ericeira, Comporta, Sagres, Estoril, Chaves, Bragança, Monção, Batalha, Matosinhos, Peso da Régua, Olhão, Loulé, Sesimbra, Beja, Marvão, Estremoz, Vila Nova de Milfontes, Valença
  2262912, 2269594, 2268406, 2742611, 2265485, 2265552, 2268326, 2262644, 2738752, 2732773, 2267226, 2272222, 2268339, 2262744, 2264456, 6545006, 6941014, 2268615, 2264923, 2268563, 2269114, 2263650, 2268436, 2740761, 2742027, 2737523, 2271006, 2737824, 2736316, 2265447, 2266988, 2262957, 2270985, 2266633, 2268411, 2261617, 6697257,
  // Reino Unido: Oxford, Cambridge, Bath, York, Canterbury, Windsor, Brighton, Stratford-upon-Avon, Inverness, Stirling, Saint Andrews, Fort William, Portree, Oban, Salisbury, Durham, Chester, Aberdeen, Dundee, Derry, Whitby, Saint Ives, Plymouth
  2640729, 2653941, 2656173, 2633352, 2653877, 2633842, 2654710, 2636713, 2646088, 2636910, 2638864, 2649169, 2640006, 2641108, 2638664, 2650628, 2653228, 2657832, 2650752, 2643736, 2634135, 2638776, 2640194,
  // Irlanda: Galway, Killarney, Kilkenny, Dingle, Cobh, Westport
  2964180, 2963370, 2963398, 2964782, 2965260, 2960970,
  // Alemania: Heidelberg, Baden-Baden, Bamberg, Ratisbona, Tréveris, Potsdam, Füssen, Lübeck, Wurzburgo, Constanza, Ulm, Garmisch-Partenkirchen, Weimar, Passau, Tubinga, Aquisgrán, Maguncia, Rothenburg ob der Tauber
  2907911, 2953504, 2952984, 2849483, 2821164, 2852458, 2923507, 2875601, 2805615, 2885679, 2820256, 2922530, 2812482, 2855328, 2820860, 3247449, 2874225, 2844056,
  // Austria: Hallstatt, Kitzbühel, Melk
  2776943, 2774347, 2771682,
  // Suiza: Lucerna, Interlaken, Zermatt, Grindelwald, Montreux, Lugano, St. Moritz, Davos, Lauterbrunnen, Friburgo
  2659811, 2660253, 2657928, 2660498, 2659601, 2659836, 2658813, 2661039, 2659992, 2660718,
  // Bélgica: Malinas, Dinant, Ostende
  2791537, 2799357, 2789786,
  // Países Bajos: Delft, Alkmaar, Gouda, Giethoorn, Volendam, Zandvoort, Marken
  2757345, 2759899, 2755420, 2755517, 2745340, 2744042, 2752950,
  // Grecia: Mykonos, Fira, Ía, Rodas, Corfú, La Canea, Rétino, Naxos, Paros, Nauplia, Delfos, Kalambaka, Zante, Argostoli, Skiathos, Kos, Milos, Egina
  257056, 252920, 256344, 400666, 2463679, 260114, 254352, 256632, 255721, 256637, 263219, 261601, 251280, 264668, 253643, 259245, 256952, 265502,
  // Croacia: Dubrovnik, Split, Zadar, Šibenik, Hvar, Rovinj, Pula, Trogir, Korčula, Rijeka, Makarska
  3201047, 3190261, 3186952, 3190941, 3199180, 3191518, 3192224, 3188763, 3197710, 3191648, 3195890,
  // Eslovenia: Bled, Piran, Maribor
  3203925, 3193341, 3195506,
  // Montenegro: Kotor, Budva, Perast
  3197538, 3203106, 3193504,
  // Bosnia y Herzegovina: Mostar
  3194828,
  // Albania: Sarandë, Berat, Himarë, Ksamil, Gjirokastër
  363243, 3186084, 3185377, 2595331, 783148,
  // Chequia: Český Krumlov, Karlovy Vary, Kutná Hora, Pilsen
  3077889, 3073803, 3072463, 3068160,
  // Polonia: Zakopane, Oświęcim, Toruń, Sopot
  3080866, 3089658, 3083271, 3085151,
  // Hungría: Szentendre, Eger, Siófok
  3044681, 721239, 3045332,
  // Rumanía: Brasov, Sibiu, Sighișoara, Cluj-Napoca, Sinaia
  683844, 667268, 8436351, 681290, 667091,
  // Bulgaria: Burgas, Bansko, Nesebar
  732770, 733462, 728825,
  // Noruega: Bergen, Tromsø, Ålesund, Stavanger, Trondheim, Bodø, Svolvær
  3161732, 3133895, 3163392, 3137115, 3133880, 3160881, 3135020,
  // Suecia: Upsala, Kiruna, Visby, Lund
  2666199, 605155, 2662689, 2693678,
  // Finlandia: Rovaniemi, Turku, Tampere, Levi
  638936, 633679, 634963, 7117281,
  // Dinamarca: Aarhus, Odense, Roskilde, Helsingør, Aalborg
  2624652, 2615876, 2614481, 2620473, 2624886,
  // Islandia: Akureyri, Vík, Selfoss, Höfn
  2633274, 2625252, 3413604, 2630299,
  // Estonia: Tartu
  588335,
  // Letonia: Jūrmala
  459201,
  // Lituania: Kaunas, Trakai
  598316, 593871,
  // Malta: Sliema, San Julián, Mdina, Victoria
  2562501, 2562557, 2562746, 2562619,
  // Chipre: Pafos, Limasol, Lárnaca, Ayia Napa
  146214, 146384, 146400, 146748,
  // Turquía: Göreme, Pamukkale, Bodrum, Kuşadası, Selçuk, Fethiye, Marmaris, Ürgüp, Çeşme, Kas, Nevşehir
  313947, 302903, 320995, 305359, 301256, 314967, 304782, 298326, 318755, 308948, 303831,
  // Marruecos: Chefchaouen, Esauira, Dajla, Tinghir, Asilah
  2553455, 2549263, 8542188, 2527915, 2557055,
  // Túnez: Sidi Bou Said, Hammamet, Susa
  2466688, 2473744, 2464915,
  // Egipto: Hurgada, Sharm el-Sheij, Dahab
  361291, 349340, 358245,
  // Jordania: Aqaba, Wadi Musa, Madaba, Jerash
  250774, 246008, 248370, 248875,
  // Israel: Haifa, Eilat, Nazaret, Acre
  294801, 295277, 294098, 295721,
  // Estados Unidos: Key West, Santa Mónica, Savannah, Charleston, Napa, Aspen, Santa Fe, Sedona, Miami Beach, Beverly Hills, Malibú, Santa Bárbara, Monterrey, Fort Lauderdale, Salt Lake City, Niagara Falls, Palm Springs, Buffalo, Cambridge, Providence, Berkeley, Lahaina, Waikiki, Key Largo, St. Augustine, Naples, Carmel-by-the-Sea, Moab
  4160812, 5393212, 4221552, 4574324, 5376095, 5412230, 5490263, 5313667, 4164143, 5328041, 5369906, 5392952, 5374361, 4155966, 5780993, 5128723, 5380668, 5110629, 4931972, 5224151, 5327684, 5849996, 5854380, 4160795, 4170894, 4165565, 5334320, 5543307,
  // Canadá: Banff, Niagara Falls, Victoria, Jasper, Whistler
  5892532, 6087892, 6174041, 6354954, 6180144,
  // México: Playa del Carmen, Tulum, San Miguel de Allende, Guanajuato, Oaxaca, San Cristóbal de las Casas, Cozumel, Isla Mujeres, Puerto Vallarta, Cabo San Lucas, San José del Cabo, La Paz, Valladolid, Campeche, Taxco, Puerto Escondido, Bacalar, Holbox, Tequila, Palenque, Zihuatanejo, Sayulita
  3521342, 3515040, 3985344, 4005270, 3522507, 3519537, 3530103, 3526756, 3991328, 3985710, 3986172, 4000900, 3514876, 3531732, 3516225, 3520994, 3532465, 3823208, 3981885, 3522164, 3979673, 3983210,
  // Cuba: Varadero, Trinidad, Cienfuegos, Viñales
  3534632, 3534915, 3564124, 3534094,
  // República Dominicana: Punta Cana, La Romana, Puerto Plata, Samaná, Las Terrenas
  3494242, 3500957, 3493175, 3492997, 3500243,
  // Jamaica: Montego Bay, Negril, Ocho Ríos
  3489460, 3489331, 3489239,
  // Costa Rica: Tamarindo, La Fortuna, Quepos, Jacó, Liberia
  6619864, 3623716, 3622193, 3623369, 3623076,
  // Guatemala: Antigua Guatemala, Flores, Panajachel
  3599699, 3595725, 3591750,
  // Panamá: Boquete, Bocas del Toro
  3713860, 3713959,
  // Belice: San Pedro
  3581164,
  // Nicaragua: Granada
  3619136,
  // Colombia: San Andrés, Salento, Villa de Leyva, Barichara, Guatapé
  3670218, 3670352, 3666003, 3689187, 3681368,
  // Perú: Puno, Paracas, Ollantaytambo, Máncora, Huaraz, Pisac, Ica, Nazca
  3931276, 3933058, 3934055, 3695000, 3696378, 3932166, 3938527, 3934356,
  // Ecuador: Baños, Otavalo, Puerto Ayora
  3660346, 3653693, 3652764,
  // Bolivia: Uyuni, Copacabana, Potosí
  3901903, 3919189, 3907584,
  // Chile: San Pedro de Atacama, Valparaíso, Puerto Natales, Punta Arenas, Puerto Varas, Hanga Roa, Pucón, La Serena
  3871781, 3868626, 3874958, 3874787, 3874930, 4030754, 3875070, 3884373,
  // Argentina: San Carlos de Bariloche, Ushuaia, El Calafate, Puerto Iguazú, El Chaltén, San Martín de los Andes, Mendoza, Tilcara, Cafayate, Puerto Madryn, Villa La Angostura, Tigre
  7647007, 3833367, 3858677, 3429777, 6690180, 3836951, 3844421, 3834403, 3863503, 3840092, 3832711, 3427761,
  // Uruguay: Punta del Este, Colonia del Sacramento, Piriápolis
  3440939, 3443013, 3441074,
  // Brasil: Foz do Iguaçu, Búzios, Ouro Preto, Gramado, Jericoacoara, Porto Seguro, Ilhabela, Angra dos Reis, Arraial do Cabo, Paraty
  3463030, 3471487, 3455671, 3462284, 6317383, 3452640, 3461425, 3472177, 3471451, 3455036,
  // Tailandia: Phuket, Krabi, Chiang Mai, Chiang Rai, Ayutthaya, Pattaya, Sukhothai, Pai, Ko Samui, Ao Nang, Hua Hin, Koh Tao, Patong, Kanchanaburi, Ko Lanta, Koh Phangan
  1151254, 1152633, 1153671, 1153669, 1607532, 1614295, 1150533, 1151601, 1154689, 1158377, 1153269, 6698659, 6941772, 1153081, 1152670, 6698658,
  // Vietnam: Hoi An, Hạ Long, Sapa, Ninh Bình, Phú Quốc, Mũi Né
  1580541, 1580410, 1568043, 1571968, 8531735, 7304197,
  // Camboya: Sihanoukville, Kampot
  1831142, 1831112,
  // Laos: Luang Prabang, Vang Vieng
  1655559, 1655087,
  // Indonesia: Ubud, Kuta, Labuan Bajo, Sanur, Gili Trawangan, Lovina
  1622846, 1639002, 1638868, 1902387, 7838713, 8051286,
  // Malasia: George Town
  1735106,
  // Filipinas: El Nido, Coron, Puerto Princesa
  1713917, 1716834, 1692685,
  // Japón: Kamakura, Nikkō, Hakone, Takayama, Miyajima, Matsumoto, Otaru, Fujiyoshida, Hatsukaichi
  1860672, 1855395, 1863357, 1850892, 1856798, 1857519, 2128574, 10629856, 1863018,
  // Corea del Sur: Gyeongju, Jeju
  1841603, 1846266,
  // China: Lijiang, Lhasa
  1813253, 1280737,
  // Taiwán: Jiufen
  1677870,
  // Sri Lanka: Kandy, Galle, Ella, Sigiriya, Negombo, Dambulla, Mirissa
  1241622, 1246294, 1247148, 1228051, 1233369, 1248749, 11979654,
  // India: Jaisalmer, Pushkar, Rishikesh, Panaji, Darjeeling
  1269507, 1259148, 1258128, 1260607, 1273467,
  // Maldivas: Maafushi
  11777962,
  // Omán: Nizwa
  286987,
  // Sudáfrica: Stellenbosch, Knysna, Hermanus, Franschhoek
  3361025, 988698, 3366880, 3367877,
  // Tanzania: Nungwi
  7284275,
  // Kenia: Malindi
  187968,
  // Namibia: Swakopmund
  3352844,
  // Zimbabue: Victoria Falls
  879431,
  // Mauricio: Grand Baie
  934482,
  // Senegal: Saly
  2595222,
  // Cabo Verde: Santa Maria, Mindelo
  3374218, 3374462,
  // Australia: Cairns, Byron Bay, Hobart, Alice Springs
  2172797, 2172880, 2163355, 2077895,
  // Nueva Zelanda: Queenstown, Rotorua, Wanaka, Taupo
  6204696, 6241325, 2184707, 2181742,
  // Georgia: Kutaisi, Mestia, Batumi, Stepantsminda
  613607, 612987, 615532, 614087,
  // Armenia: Dilijan
  616752,
  // Uzbekistán: Bujará, Jiva
  1217662, 1513604,
  // Andorra: Encamp, Ordino, Canillo
  3040686, 3039678, 3041204,
  // Puerto Rico: Ponce
  4566880,
  // Luxemburgo: Vianden, Echternach
  2960021, 2960630,
]);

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
  3119027: '20902', // Lasarte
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
  ['Gandia', 'Grao de Gandia'],
  ['Aranguren', 'Sarriguren'],
];
