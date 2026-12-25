import { cityKey } from '../shared/cities.ts';
import { countryName } from '../shared/countries.ts';
import { norm } from './lib.ts';

/** Color temático de cada zona: fondo y tinta de la nota. */
export interface Zone { name: string; base: string; accent: string }
type Row = [name: string, base: string, accent: string, places: string];

const row = ([name, base, accent]: Row): Zone => ({ name, base, accent });

// Comunidades autónomas, reconocidas por la ciudad. Lo que no esté aquí usa los colores del país.
// Un nombre seguido de «de», «del» o «d'» suele ser otro pueblo (Palma del Río): los que sí valen van completos.
const SPAIN: Row[] = [
  ['Canarias', '#1b3a9b', '#ffd23f', 'canaria|las palmas|las palmas de|maspalomas|tejeda|telde|arucas|mogan|aguimes|ingenio|galdar|agaete|teror|tenerife|la laguna|adeje|arona|la orotava|puerto de la cruz|lanzarote|arrecife|teguise|fuerteventura|puerto del rosario|corralejo|la gomera|el hierro|la palma'],
  ['Comunitat Valenciana', '#8d360a', '#ffd98a', 'valencia|valencia del cid|quart|quart de (poblet|les valls)|torrent|paterna|burjassot|mislata|manises|alboraya|sagunto?|gandia|cullera|xativa|jativa|l.alcudia|l.alcudia de crespins|alzira|requena|castellon?|castellon? de (la plana|la ribera|rugat)|torreblanca|peniscola|benicassim|benicarlo|vinaros|vila[- ]?real|villarreal( de los infantes)?|morella|alicante|alacant|elche|elx|benidorm|denia|javea|xabia|altea|calpe|alcoi|alcoy|orihuela|torrevieja'],
  ['Galicia', '#185e86', '#d6eeff', 'coruna|lugo|ourense|pontevedra|vigo|santiago de compostela|ferrol|ribadeo|noia|muxia|guarda|sanxenxo|cambados|o grove|betanzos|viveiro|finisterre|fisterra|combarro|baiona|tui'],
  ['Illes Balears', '#5b2a86', '#ffd23f', 'mallorca|palma|menorca|ciutadella|mao|mahon|ibiza|eivissa|formentera|soller|alcudia'],
  ['Madrid', '#a3142b', '#ffe3e0', 'madrid|alcala de henares|getafe|leganes|mostoles|alcorcon|pozuelo|pozuelo de alarcon|pozuelo del rey|las rozas|majadahonda|aranjuez|san lorenzo|san lorenzo (de el|del) escorial|chinchon|alcobendas|san sebastian de los reyes|sevilla la nueva'],
  ['Catalunya', '#8f2413', '#ffd23f', 'barcelona|girona|gerona|tarragona|lleida|lerida|castello d.empuries|sitges|badalona|sabadell|terrassa|reus|figueres|cadaques|hospitalet|hospitalet de|salou|cambrils'],
  ['Andalucía', '#0b6338', '#e2f7e6', 'sevilla|malaga|granada|cordoba|cadiz|almeria|huelva|jaen|marbella|jerez|jerez de la (frontera|fra)|jerez del marquesado|ronda|nerja|tarifa|conil|conil de la (frontera|fra)|palma del rio|la palma del condado|ubeda|baeza'],
  ['Euskadi', '#1b6334', '#ffe1dc', 'bilbao|san sebastian|donostia|vitoria|gasteiz|getaria|hondarribia|zarautz|getxo|irun'],
  ['Asturias', '#0a518e', '#ffd84a', 'oviedo|gijon|aviles|cangas de onis|llanes|ribadesella|cudillero|luarca'],
  ['Cantabria', '#94231f', '#fff0ea', 'santander|santillana|santillana del mar|comillas|laredo|castro urdiales|torrelavega'],
  ['Navarra', '#96101f', '#ffd23f', 'pamplona|irunea|tudela|estella'],
  ['La Rioja', '#7a1f3d', '#ffe6c7', 'logrono|haro|calahorra'],
  ['Aragón', '#80350e', '#ffd23f', 'zaragoza|huesca|teruel|jaca|albarracin'],
  ['Castilla y León', '#6b1f5c', '#ffe3b8', '^leon|burgos|salamanca|segovia|valladolid|avila|soria|zamora|palencia|ponferrada|astorga|aldeadavila de la ribera|palencia de negrilla|valencia de don juan'],
  ['Castilla-La Mancha', '#7a1631', '#ffe9d9', 'toledo|cuenca|albacete|guadalajara|ciudad real|almagro'],
  ['Extremadura', '#1f5736', '#f3f0d8', 'badajoz|caceres|merida|trujillo|plasencia|valencia de alcantara|jerez de los caballeros'],
  ['Murcia', '#8a1838', '#ffe08a', 'murcia|cartagena|lorca|aguilas|mazarron'],
];
// Pueblos con el nombre de una ciudad de otra comunidad que se escapan de la regla anterior: color del país.
const ELSEWHERE = /^la granada$|\b((casas|fuentelespino|carrascosa|rada) de haro|val de san lorenzo|pajares de la laguna|valverde de leganes|tejeda y segoyuela)\b/;
const COUNTRIES: Row[] = [
  ['España', '#8e1b1b', '#ffd23f', 'espana|spain'],
  ['Italia', '#0f5f38', '#ffe7dc', 'italia|italy'],
  ['Francia', '#22397f', '#ffffff', 'francia|france'],
  ['Portugal', '#0c5a2f', '#ffd84a', 'portugal'],
  ['Reino Unido', '#1f2f6b', '#ffe1e1', 'reino unido|irlanda del norte|inglaterra|escocia|gales|united kingdom'],
  ['Irlanda', '#0e5d34', '#ffd9a8', 'irlanda'],
  ['Alemania', '#2c2620', '#ffce3a', 'alemania|germany'],
  ['Austria', '#9b1b22', '#ffffff', 'austria'],
  ['Suiza', '#a3141c', '#ffffff', 'suiza'],
  ['Bélgica', '#2c2620', '#ffd84a', 'belgica'],
  ['Países Bajos', '#a03c08', '#ffffff', 'paises bajos|holanda'],
  ['Grecia', '#14538c', '#ffffff', 'grecia'],
  ['Turquía', '#a31320', '#ffffff', 'turquia'],
  ['Marruecos', '#8f1d22', '#d8f0c9', 'marruecos'],
  ['Japón', '#9b1230', '#ffffff', 'japon'],
  ['China', '#a3141c', '#ffd84a', 'china'],
  ['Tailandia', '#2a2f6b', '#ffe1e1', 'tailandia'],
  ['Estados Unidos', '#23356b', '#ffe1e1', 'estados unidos|eeuu|usa'],
  ['México', '#0d5c34', '#ffe7dc', 'mexico'],
  ['Argentina', '#1f628f', '#fff3c4', 'argentina'],
];
// Un país que no esté en la lista recibe siempre el mismo color de esta paleta.
const SPARE: [string, string][] = [['#5a421d', '#ffdf9b'], ['#1f5b5b', '#d5f5ea'], ['#6a2747', '#ffdce8'], ['#3b4a1c', '#f0f3b8'], ['#4a2f73', '#eadcff'], ['#7a3a16', '#ffe0b8']];
const spare = (country: string): Zone => {
  const [base, accent] = SPARE[[...norm(country)].reduce((h, c) => (h * 31 + c.codePointAt(0)!) % 9973, 0) % SPARE.length]!;
  return { name: country.trim(), base, accent };
};

const find = (rows: Row[], text: string, not = '') => {
  const hit = rows.find((r) => new RegExp(`\\b(${r[3]})\\b${not}`.replace('\\b(^', '(^')).test(text));
  return hit && row(hit);
};
const named = (zone?: string) => { const r = SPAIN.find((x) => x[0] === zone); return r && row(r); };
const inSpain = (city: string) => (ELSEWHERE.test(city) ? undefined : find(SPAIN, city, "(?! del? | d['’])"));
const cache = new Map<string, Zone>();
let known = new Map<string, string>();
/** Con la lista de ciudades cargada (src/cities.ts), la comunidad es la oficial. Lo de arriba queda para lo que no está en ella. */
export const cityZones = (m: Map<string, string>) => { known = m; cache.clear(); };
export function zoneOf(written: string, city = ''): Zone {
  const country = countryName(written), key = `${country}|${city}`;
  let z = cache.get(key);
  if (!z) {
    const nation = find(COUNTRIES, norm(country));
    z = (nation?.name === 'España' && city ? named(known.get(cityKey(city))) ?? inSpain(norm(city)) : undefined) ?? nation ?? spare(country);
    cache.set(key, z);
  }
  return z;
}
export const allZones = () => [...SPAIN, ...COUNTRIES].map(row).concat(SPARE.map(([base, accent]) => ({ name: '', base, accent })));
export const zoneStyle = (z: Zone) => ({ '--zone': z.base, '--zone-ink': z.accent }) as React.CSSProperties;
