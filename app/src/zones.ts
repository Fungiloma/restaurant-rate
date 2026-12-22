import { norm } from './lib.ts';

/** Color temático de cada zona: fondo y tinta de la nota. */
export interface Zone { name: string; base: string; accent: string }
type Row = [name: string, base: string, accent: string, places: string];

const row = ([name, base, accent]: Row): Zone => ({ name, base, accent });

// Comunidades autónomas, reconocidas por la ciudad. Lo que no esté aquí usa los colores del país.
const SPAIN: Row[] = [
  ['Canarias', '#1b3a9b', '#ffd23f', 'canaria|las palmas|maspalomas|tejeda|telde|arucas|mogan|aguimes|ingenio|galdar|agaete|teror|tenerife|la laguna|adeje|arona|la orotava|puerto de la cruz|lanzarote|arrecife|teguise|fuerteventura|puerto del rosario|corralejo|la gomera|el hierro|la palma'],
  ['Comunitat Valenciana', '#8d360a', '#ffd98a', 'valencia|quart|torrent|paterna|burjassot|mislata|manises|alboraya|sagunt|gandia|cullera|xativa|alzira|requena|castello|torreblanca|peniscola|benicassim|benicarlo|vinaros|vila-?real|morella|alicante|alacant|elche|elx|benidorm|denia|javea|xabia|altea|calpe|alcoi|alcoy|orihuela|torrevieja'],
  ['Galicia', '#185e86', '#d6eeff', 'coruna|lugo|ourense|pontevedra|vigo|santiago de compostela|ferrol|ribadeo|noia|muxia|guarda|sanxenxo|cambados|o grove|betanzos|viveiro|finisterre|fisterra|combarro|baiona|tui'],
  ['Illes Balears', '#5b2a86', '#ffd23f', 'mallorca|palma|menorca|ciutadella|mao|mahon|ibiza|eivissa|formentera|soller|alcudia'],
  ['Madrid', '#a3142b', '#ffe3e0', 'madrid|alcala de henares|getafe|leganes|mostoles|alcorcon|pozuelo|las rozas|majadahonda|aranjuez|san lorenzo|chinchon'],
  ['Catalunya', '#8f2413', '#ffd23f', 'barcelona|girona|tarragona|lleida|sitges|badalona|sabadell|terrassa|reus|figueres|cadaques|hospitalet|salou|cambrils'],
  ['Andalucía', '#0b6338', '#e2f7e6', 'sevilla|malaga|granada|cordoba|cadiz|almeria|huelva|jaen|marbella|jerez|ronda|nerja|tarifa|conil|ubeda|baeza'],
  ['Euskadi', '#1b6334', '#ffe1dc', 'bilbao|san sebastian|donostia|vitoria|gasteiz|getaria|hondarribia|zarautz|getxo'],
  ['Asturias', '#0a518e', '#ffd84a', 'oviedo|gijon|aviles|cangas de onis|llanes|ribadesella|cudillero|luarca'],
  ['Cantabria', '#94231f', '#fff0ea', 'santander|santillana|comillas|laredo|castro urdiales|torrelavega'],
  ['Navarra', '#96101f', '#ffd23f', 'pamplona|irunea|tudela|estella'],
  ['La Rioja', '#7a1f3d', '#ffe6c7', 'logrono|haro|calahorra'],
  ['Aragón', '#80350e', '#ffd23f', 'zaragoza|huesca|teruel|jaca|albarracin'],
  ['Castilla y León', '#6b1f5c', '#ffe3b8', '^leon|burgos|salamanca|segovia|valladolid|avila|soria|zamora|palencia|ponferrada|astorga'],
  ['Castilla-La Mancha', '#7a1631', '#ffe9d9', 'toledo|cuenca|albacete|guadalajara|ciudad real|almagro'],
  ['Extremadura', '#1f5736', '#f3f0d8', 'badajoz|caceres|merida|trujillo|plasencia'],
  ['Murcia', '#8a1838', '#ffe08a', 'murcia|cartagena|lorca|aguilas|mazarron'],
];
const COUNTRIES: Row[] = [
  ['España', '#8e1b1b', '#ffd23f', 'espana|spain'],
  ['Italia', '#0f5f38', '#ffe7dc', 'italia|italy'],
  ['Francia', '#22397f', '#ffffff', 'francia|france'],
  ['Portugal', '#0c5a2f', '#ffd84a', 'portugal'],
  ['Reino Unido', '#1f2f6b', '#ffe1e1', 'reino unido|inglaterra|escocia|gales|united kingdom'],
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

const find = (rows: Row[], text: string) => {
  const hit = rows.find((r) => new RegExp(`\\b(${r[3]})\\b`.replace('\\b(^', '(^')).test(text));
  return hit && row(hit);
};
const cache = new Map<string, Zone>();
export function zoneOf(country: string, city = ''): Zone {
  const key = `${country}|${city}`;
  let z = cache.get(key);
  if (!z) {
    const nation = find(COUNTRIES, norm(country));
    z = (nation?.name === 'España' && city ? find(SPAIN, norm(city)) : undefined) ?? nation ?? spare(country);
    cache.set(key, z);
  }
  return z;
}
export const allZones = () => [...SPAIN, ...COUNTRIES].map(row).concat(SPARE.map(([base, accent]) => ({ name: '', base, accent })));
export const zoneStyle = (z: Zone) => ({ '--zone': z.base, '--zone-ink': z.accent }) as React.CSSProperties;
