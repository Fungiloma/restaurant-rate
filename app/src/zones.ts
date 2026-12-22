import { norm } from './lib.ts';

/** Color temático de cada zona: fondo, tinta destacada, franja (de su bandera) y dibujo. */
export interface Zone { name: string; base: string; accent: string; stripes: [string, string, string]; pattern: 'tile' | 'waves' | 'check' }
type Row = [name: string, base: string, accent: string, stripes: [string, string, string], pattern: Zone['pattern'], places?: string];

const row = ([name, base, accent, stripes, pattern]: Row): Zone => ({ name, base, accent, stripes, pattern });

// Comunidades autónomas, reconocidas por la ciudad. Lo que no esté aquí usa los colores del país.
const SPAIN: Row[] = [
  ['Canarias', '#1b3a9b', '#ffd23f', ['#ffffff', '#0b62b8', '#ffd23f'], 'waves', 'canaria|las palmas|maspalomas|tejeda|telde|arucas|mogan|aguimes|ingenio|galdar|agaete|teror|tenerife|la laguna|adeje|arona|la orotava|puerto de la cruz|lanzarote|arrecife|teguise|fuerteventura|puerto del rosario|corralejo|la gomera|el hierro|la palma'],
  ['Comunitat Valenciana', '#8d360a', '#ffd98a', ['#1f56a8', '#ffc83d', '#d2322d'], 'tile', 'valencia|quart|torrent|paterna|burjassot|mislata|manises|alboraya|sagunt|gandia|cullera|xativa|alzira|requena|castello|torreblanca|peniscola|benicassim|benicarlo|vinaros|vila-?real|morella|alicante|alacant|elche|elx|benidorm|denia|javea|xabia|altea|calpe|alcoi|alcoy|orihuela|torrevieja'],
  ['Galicia', '#185e86', '#d6eeff', ['#5aa9df', '#ffffff', '#5aa9df'], 'waves', 'coruna|lugo|ourense|pontevedra|vigo|santiago de compostela|ferrol|ribadeo|noia|muxia|guarda|sanxenxo|cambados|o grove|betanzos|viveiro|finisterre|fisterra|combarro|baiona|tui'],
  ['Illes Balears', '#5b2a86', '#ffd23f', ['#5b2a86', '#ffd23f', '#d2322d'], 'waves', 'mallorca|palma|menorca|ciutadella|mao|mahon|ibiza|eivissa|formentera|soller|alcudia'],
  ['Madrid', '#a3142b', '#ffe3e0', ['#c8102e', '#ffffff', '#c8102e'], 'tile', 'madrid|alcala de henares|getafe|leganes|mostoles|alcorcon|pozuelo|las rozas|majadahonda|aranjuez|san lorenzo|chinchon'],
  ['Catalunya', '#8f2413', '#ffd23f', ['#ffd23f', '#d2322d', '#ffd23f'], 'tile', 'barcelona|girona|tarragona|lleida|sitges|badalona|sabadell|terrassa|reus|figueres|cadaques|hospitalet|salou|cambrils'],
  ['Andalucía', '#0b6338', '#e2f7e6', ['#0f8a4b', '#ffffff', '#0f8a4b'], 'tile', 'sevilla|malaga|granada|cordoba|cadiz|almeria|huelva|jaen|marbella|jerez|ronda|nerja|tarifa|conil|ubeda|baeza'],
  ['Euskadi', '#1b6334', '#ffe1dc', ['#d2322d', '#ffffff', '#138a43'], 'check', 'bilbao|san sebastian|donostia|vitoria|gasteiz|getaria|hondarribia|zarautz|getxo'],
  ['Asturias', '#0a518e', '#ffd84a', ['#1272c4', '#ffd84a', '#1272c4'], 'waves', 'oviedo|gijon|aviles|cangas de onis|llanes|ribadesella|cudillero|luarca'],
  ['Cantabria', '#94231f', '#fff0ea', ['#ffffff', '#c8261f', '#c8261f'], 'waves', 'santander|santillana|comillas|laredo|castro urdiales|torrelavega'],
  ['Navarra', '#96101f', '#ffd23f', ['#c8102e', '#ffd23f', '#c8102e'], 'check', 'pamplona|irunea|tudela|estella'],
  ['La Rioja', '#7a1f3d', '#ffe6c7', ['#d2322d', '#ffffff', '#138a43'], 'check', 'logrono|haro|calahorra'],
  ['Aragón', '#80350e', '#ffd23f', ['#ffd23f', '#d2322d', '#ffd23f'], 'tile', 'zaragoza|huesca|teruel|jaca|albarracin'],
  ['Castilla y León', '#6b1f5c', '#ffe3b8', ['#c8102e', '#ffffff', '#6b1f7a'], 'tile', '^leon|burgos|salamanca|segovia|valladolid|avila|soria|zamora|palencia|ponferrada|astorga'],
  ['Castilla-La Mancha', '#7a1631', '#ffe9d9', ['#a31638', '#ffffff', '#ffffff'], 'tile', 'toledo|cuenca|albacete|guadalajara|ciudad real|almagro'],
  ['Extremadura', '#1f5736', '#f3f0d8', ['#138a43', '#ffffff', '#1d1d1b'], 'tile', 'badajoz|caceres|merida|trujillo|plasencia'],
  ['Murcia', '#8a1838', '#ffe08a', ['#a31638', '#ffd23f', '#a31638'], 'waves', 'murcia|cartagena|lorca|aguilas|mazarron'],
];
const COUNTRIES: Row[] = [
  ['España', '#8e1b1b', '#ffd23f', ['#c8102e', '#ffd23f', '#c8102e'], 'tile', 'espana|spain'],
  ['Italia', '#0f5f38', '#ffe7dc', ['#138a4b', '#ffffff', '#d2322d'], 'check', 'italia|italy'],
  ['Francia', '#22397f', '#ffffff', ['#22479e', '#ffffff', '#e1373f'], 'check', 'francia|france'],
  ['Portugal', '#0c5a2f', '#ffd84a', ['#0f7a3f', '#ffd84a', '#d2322d'], 'waves', 'portugal'],
  ['Reino Unido', '#1f2f6b', '#ffe1e1', ['#1f3a8a', '#ffffff', '#c8102e'], 'check', 'reino unido|inglaterra|escocia|gales|united kingdom'],
  ['Irlanda', '#0e5d34', '#ffd9a8', ['#138a4b', '#ffffff', '#f28c28'], 'tile', 'irlanda'],
  ['Alemania', '#2c2620', '#ffce3a', ['#1d1d1b', '#d2322d', '#ffce3a'], 'check', 'alemania|germany'],
  ['Austria', '#9b1b22', '#ffffff', ['#c8261f', '#ffffff', '#c8261f'], 'check', 'austria'],
  ['Suiza', '#a3141c', '#ffffff', ['#c8102e', '#ffffff', '#c8102e'], 'check', 'suiza'],
  ['Bélgica', '#2c2620', '#ffd84a', ['#1d1d1b', '#ffd84a', '#d2322d'], 'check', 'belgica'],
  ['Países Bajos', '#a03c08', '#ffffff', ['#c8261f', '#ffffff', '#22479e'], 'tile', 'paises bajos|holanda'],
  ['Grecia', '#14538c', '#ffffff', ['#1b6bb8', '#ffffff', '#1b6bb8'], 'waves', 'grecia'],
  ['Turquía', '#a31320', '#ffffff', ['#d2222f', '#ffffff', '#d2222f'], 'tile', 'turquia'],
  ['Marruecos', '#8f1d22', '#d8f0c9', ['#b8232b', '#0f7a3f', '#b8232b'], 'tile', 'marruecos'],
  ['Japón', '#9b1230', '#ffffff', ['#c8102e', '#ffffff', '#c8102e'], 'waves', 'japon'],
  ['China', '#a3141c', '#ffd84a', ['#d2222f', '#ffd84a', '#d2222f'], 'waves', 'china'],
  ['Tailandia', '#2a2f6b', '#ffe1e1', ['#c8261f', '#ffffff', '#2a2f7a'], 'waves', 'tailandia'],
  ['Estados Unidos', '#23356b', '#ffe1e1', ['#c8102e', '#ffffff', '#2a3f86'], 'check', 'estados unidos|eeuu|usa'],
  ['México', '#0d5c34', '#ffe7dc', ['#0f7a48', '#ffffff', '#c8261f'], 'tile', 'mexico'],
  ['Argentina', '#1f628f', '#fff3c4', ['#6cb2e2', '#ffffff', '#6cb2e2'], 'waves', 'argentina'],
];
const OTHER: Zone = { name: '', base: '#5a421d', accent: '#ffdf9b', stripes: ['#b5863a', '#f3e3c2', '#b5863a'], pattern: 'tile' };

const find = (rows: Row[], text: string) => {
  const hit = rows.find((r) => new RegExp(`\\b(${r[5]})\\b`.replace('\\b(^', '(^')).test(text));
  return hit && row(hit);
};
const cache = new Map<string, Zone>();
export function zoneOf(country: string, city = ''): Zone {
  const key = `${country}|${city}`;
  let z = cache.get(key);
  if (!z) {
    const nation = find(COUNTRIES, norm(country));
    z = (nation?.name === 'España' && city ? find(SPAIN, norm(city)) : undefined) ?? nation ?? OTHER;
    cache.set(key, z);
  }
  return z;
}
export const allZones = () => [...SPAIN, ...COUNTRIES].map(row).concat(OTHER);
export const zoneStyle = (z: Zone) => ({ '--zone': z.base, '--zone-ink': z.accent, '--s1': z.stripes[0], '--s2': z.stripes[1], '--s3': z.stripes[2] }) as React.CSSProperties;
