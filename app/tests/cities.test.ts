import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { canonical, cityKey, searchRows, type CityRow } from '../shared/cities.ts';
import { countryName, knownCountry } from '../shared/countries.ts';
import { APART, DESTINATIONS, LOCALITIES } from '../scripts/datos/correcciones.ts';
import { extend, guesses } from '../src/cities.ts';
import { DOBLES } from './dobles.ts';
import { placeKey } from '../src/lib.ts';
import { cityZones, zoneOf } from '../src/zones.ts';

const file = JSON.parse(readFileSync(new URL('../public/ciudades.json', import.meta.url), 'utf8')) as { zones: Record<string, string>; countries: string[]; cities: CityRow[] };
const rows = file.cities.map((r): CityRow => [r[0], r[1], r[2] || 'España', ...r.slice(3)]);
const first = (q: string) => searchRows(rows, q)[0]?.city;
const spain = rows.filter((r) => r[2] === 'España'), byName = new Map(spain.map((r) => [r[0], r]));
const written = (city: string, country = 'España') => canonical(rows, city, country)?.city;

test('cada ciudad está una sola vez en su país', () => {
  const keys = rows.map((r) => `${cityKey(r[0])}|${r[2]}`);
  expect(new Set(keys).size).toBe(keys.length);
  expect(rows.every((r) => r[0].trim() === r[0] && file.countries.includes(r[2]))).toBe(true);
});

test('se encuentra aunque se escriba de otra forma', () => {
  for (const [q, city] of Object.entries({ valencia: 'Valencia', 'València': 'Valencia', muxia: 'Muxía', 'la coruña': 'A Coruña', 'A guarda': 'A Guarda', orense: 'Ourense', tarrasa: 'Terrassa', vinaroz: 'Vinaròs', gerona: 'Girona', alacant: 'Alicante', donostia: 'San Sebastián', torino: 'Turín', london: 'Londres', 'new york': 'Nueva York', maspalomas: 'Maspalomas' }))
    expect([q, first(q)]).toEqual([q, city]);
  expect(searchRows(rows, 'v')).toEqual([]);
  // Quien escribe el nombre completo de un municipio español lo tiene el primero (muestra: son miles).
  expect(rows.filter((r, i) => r[2] === 'España' && i % 40 === 0 && first(r[0]) !== r[0]).map((r) => r[0])).toEqual([]);
});

test('el nombre de la lista no cambia al volver a pasarlo, y sin certeza no se toca', () => {
  for (const r of rows) expect(canonical([r], r[0], r[2])?.city).toBe(r[0]);
  expect(canonical(rows, 'Torino', 'Italia')?.city).toBe('Turín');
  expect(canonical(rows, 'Torino', 'España')).toBeUndefined();
});

test('toda la lista española tiene el color de su comunidad', () => {
  cityZones(new Map(rows.filter((r) => r[2] === 'España').map((r) => [cityKey(r[0]), file.zones[r[1]]!])));
  for (const [city, zone] of Object.entries({ 'San Sebastián de los Reyes': 'Madrid', Pozuelo: 'Castilla-La Mancha', Terrassa: 'Catalunya', Ourense: 'Galicia', 'Tudela de Duero': 'Castilla y León', Vigo: 'Galicia' })) expect([city, zoneOf('España', city).name]).toEqual([city, zone]);
  const none = rows.filter((r) => r[2] === 'España' && zoneOf('España', r[0]).name === 'España').map((r) => r[1]);
  expect([...new Set(none)].sort()).toEqual(['Ceuta', 'Melilla']);
  cityZones(new Map());
});

test('un pueblo no se convierte en otro lejano que se llama parecido', () => {
  for (const [city, region] of Object.entries({ 'Zahara de los Atunes': 'Cádiz', 'Zahara de la Sierra': 'Cádiz', 'Calella de Palafrugell': 'Girona', Calella: 'Barcelona', 'Aguadulce (Almería)': 'Almería', Aguadulce: 'Sevilla', Garachico: 'Santa Cruz de Tenerife', 'Villaescusa': 'Cantabria', Benatae: 'Jaén', Lobios: 'Ourense', Andosilla: 'Navarra', Oleiros: 'A Coruña' })) {
    expect([city, byName.get(city)?.[1]]).toEqual([city, region]);
    expect(written(city)).toBe(city);
    expect(first(city)).toBe(city);
  }
  const options = (q: string) => searchRows(rows, q).map((c) => c.city);
  expect(options('Zahara')).toEqual(expect.arrayContaining(['Zahara de la Sierra', 'Zahara de los Atunes']));
  expect(options('Aguadulce')).toEqual(expect.arrayContaining(['Aguadulce', 'Aguadulce (Almería)']));
});

test('las ciudades españolas van antes que las extranjeras que se llaman igual', () => {
  const foreign: CityRow[] = [['Vitória', '', 'Brasil'], ['Las Palmas', '', 'México'], ['Lérida', '', 'Colombia'], ['La Coruña', '', 'México'], ['Jerez', '', 'Guatemala'], ['Gerona', '', 'Filipinas'], ['Santa Cruz', '', 'Chile']];
  for (const [q, city] of Object.entries({ Vitoria: 'Vitoria-Gasteiz', 'Las Palmas': 'Las Palmas de Gran Canaria', Lérida: 'Lleida', 'La Coruña': 'A Coruña', Jerez: 'Jerez de la Frontera', Gerona: 'Girona', 'Santa Cruz': 'Santa Cruz de Tenerife' }))
    expect([q, searchRows([...foreign, ...rows], q)[0]?.city]).toEqual([q, city]);
});

test('lo que llega después va detrás y no repite', () => {
  const c = (city: string, country = 'España') => ({ city, country, region: '' });
  expect(extend([c('Vitoria-Gasteiz')], [c('Vitória', 'Brasil'), c('VITORIA GASTEIZ'), c('Vitoria-Gasteiz', 'Chile')])).toEqual([c('Vitoria-Gasteiz'), c('Vitória', 'Brasil'), c('Vitoria-Gasteiz', 'Chile')]);
});

test('el nombre en castellano lleva a su municipio, elegido o escrito a mano', () => {
  const names = { Mahón: 'Maó', Villarreal: 'Vila-real', Figueras: 'Figueres', Bayona: 'Baiona', Noya: 'Noia', Vivero: 'Viveiro', Guecho: 'Getxo', Sanjenjo: 'Sanxenxo', 'Villagarcía de Arosa': 'Vilagarcía de Arousa', 'Villanueva de Arosa': 'Vilanova de Arousa', Puenteareas: 'Ponteareas', 'Puente Caldelas': 'Ponte Caldelas', Puentedeume: 'Pontedeume', 'San Cugat del Vallés': 'Sant Cugat del Vallès', 'Santa Coloma de Gramanet': 'Santa Coloma de Gramenet', 'San Baudilio de Llobregat': 'Sant Boi de Llobregat', 'Villafranca del Penedés': 'Vilafranca del Penedès', 'Villanueva y Geltrú': 'Vilanova i la Geltrú', 'Vilasar de Mar': 'Vilassar de Mar', 'San Carlos de la Rápita': 'La Ràpita', Petrel: 'Petrer', Benisa: 'Benissa', Bañeres: 'Banyeres de Mariola', Burjasot: 'Burjassot', 'Puebla de Farnals': 'La Pobla de Farnals', 'Vall de Uxó': "La Vall d'Uixó", Felanich: 'Felanitx', Lluchmayor: 'Llucmajor', Andraitx: 'Andratx', Bañalbufar: 'Banyalbufar', Llansá: 'Llançà', Ampuriabrava: 'Empuriabrava', 'Playa de Aro': "Platja d'Aro", Deyá: 'Deià', Rosas: 'Roses', 'San Sebastián': 'San Sebastián', Játiva: 'Xàtiva', Jávea: 'Jávea' };
  for (const [q, city] of Object.entries(names)) expect([q, first(q), written(q)]).toEqual([q, city, city]);
  expect(searchRows(rows, 'Figueras').map((c) => c.region)).toContain('Asturias');
});

test('la ciudad conocida va primero y con su nombre en español', () => {
  const names = { Frankfurt: ['Fráncfort', 'Alemania'], Praga: ['Praga', 'Chequia'], Prague: ['Praga', 'Chequia'], Tetuán: ['Tetuán', 'Marruecos'], 'Abu Dhabi': ['Abu Dabi', 'Emiratos Árabes Unidos'], Zürich: ['Zúrich', 'Suiza'], Coimbra: ['Coímbra', 'Portugal'], Leuven: ['Lovaina', 'Bélgica'], Ruán: ['Ruan', 'Francia'], París: ['París', 'Francia'], Londres: ['Londres', 'Reino Unido'], Lisboa: ['Lisboa', 'Portugal'], Turín: ['Turín', 'Italia'], Roma: ['Roma', 'Italia'],
    // Un alias raro o un pueblo parecido no tapan a la que se llama así, y las capitales están todas.
    Cancún: ['Cancún', 'México'], Montreal: ['Montreal', 'Canadá'], Monterrey: ['Monterrey', 'México'], Mónaco: ['Mónaco', 'Mónaco'], Berna: ['Berna', 'Suiza'], 'La Valeta': ['La Valeta', 'Malta'], London: ['Londres', 'Reino Unido'] };
  for (const [q, [city, country]] of Object.entries(names)) { const c = searchRows(rows, q)[0]; expect([q, c?.city, c?.country]).toEqual([q, city, country]); }
  expect(file.countries).toEqual(expect.arrayContaining(['Costa de Marfil', 'España']));
  expect(file.countries.filter((c) => /[()]|Côte/.test(c))).toEqual([]);
});

test('una ciudad con sus dos nombres oficiales es la de la lista, se separen como se separen', () => {
  expect(DOBLES).toHaveLength(128);
  const lost = DOBLES.flatMap((name) => {
    const [a, b] = name.split('/') as [string, string], forms = [name, `${b}/${a}`, `${a} / ${b}`, `${a} (${b})`, `${a} - ${b}`, ...(/-/.test(name) ? [] : [`${a}-${b}`])];
    return new Set(forms.flatMap((f) => [written(f), first(f)])).size === 1 && written(name) ? [] : [name];
  });
  expect(lost).toEqual([]);
  for (const [q, city] of Object.entries({ 'Alicante/Alacant': 'Alicante', 'Alicante (Alacant)': 'Alicante', 'Elche/Elx': 'Elche', 'Pamplona - Iruña': 'Pamplona', 'Maó-Mahón': 'Maó', 'Alcoy/Alcoi': 'Alcoy', 'Vila-real/Villarreal': 'Vila-real', 'Sant Jordi/San Jorge': 'San Jorge', 'Valencia (Valencia)': 'Valencia' })) expect([q, written(q), first(q)]).toEqual([q, city, city]);
  // También a medio escribir.
  for (const q of ['Alicante/', 'Alicante/A', 'Alicante (Ala', 'Maó-Mah']) expect([q, first(q)]).toEqual([q, q[0] === 'A' ? 'Alicante' : 'Maó']);
  // Con el artículo detrás, como en los listados oficiales.
  for (const [q, city] of Object.entries({ 'Coruña, A': 'A Coruña', 'Coruña (A)': 'A Coruña', 'Granada de Río-Tinto, La': 'La Granada de Río-Tinto', 'Zarza-Perrunal, La': 'La Zarza-Perrunal', 'Garganta, La': 'La Garganta', 'Coruña,A': 'A Coruña', 'Hospitalet de Llobregat, L’': "L'Hospitalet de Llobregat", 'Ejido (El)': 'El Ejido', 'Palmas de Gran Canaria, Las': 'Las Palmas de Gran Canaria', "Hospitalet de Llobregat, L'": "L'Hospitalet de Llobregat", 'Vila Joiosa, la': written('la Vila Joiosa')! })) expect([q, written(q), first(q)]).toEqual([q, city, city]);
  // Entre dos que se llaman de las dos maneras, la que lo tiene como nombre propio.
  const london: CityRow[] = [['Londres', 'Inglaterra', 'Reino Unido', 'london'], ['City of London', 'Inglaterra', 'Reino Unido', 'londres', 'london']];
  for (const q of ['Londres (London)', 'London/Londres']) expect(canonical(london, q, 'Reino Unido')?.city).toBe('Londres');
  expect(canonical(rows, 'Alicante/Alacant', 'Italia')).toBeUndefined();
  // Dos sitios distintos, o un pueblo con su provincia, no son una ciudad con dos nombres.
  for (const q of ['Madrid/Barcelona', 'El Palmar (Murcia)', 'Villanueva (Zaragoza)', 'Pueblo Nuevo - Sevilla', 'Palma (Mallorca)', 'Elche/Alicante']) expect([q, written(q)]).toEqual([q, undefined]);
  // Las que llevan un guion o un paréntesis en su nombre siguen siendo ellas.
  for (const r of rows.filter((r) => /[-(/]/.test(r[0]))) expect([r[0], canonical(rows, r[0], r[2])?.city]).toEqual([r[0], r[0]]);
});

test('una errata propone las parecidas, sin cambiar nada', () => {
  for (const [q, city] of Object.entries({ Madird: 'Madrid', Valencai: 'Valencia', Barclona: 'Barcelona', Sevlla: 'Sevilla', Zaragza: 'Zaragoza' })) expect([q, guesses(rows, q)[0]?.city, written(q)]).toEqual([q, city, undefined]);
  for (const q of ['Xy', 'Villarejo de la Nada', 'Wxyzabc']) expect(guesses(rows, q)).toEqual([]);
  expect(first('Bali')).toBe('Bali');
});

test('una forma que también podría ser otro sitio sirve para buscar, no para renombrar', () => {
  for (const q of ['San Juan', 'San Martín', 'Santa María', 'Las Arenas', 'San Lorenzo', 'Santiago']) expect([q, written(q)]).toEqual([q, undefined]);
  expect(first('Santiago')).toBe('Santiago de Compostela');
  expect(searchRows(rows, 'San Juan').map((c) => c.city)).not.toContain('Poio');
  const row: CityRow[] = [['Uno', '', 'España', 'claro', '~dudoso'], ['La Duda', '', 'España', '~duda']];
  expect(['claro', 'dudoso', 'duda', 'la duda'].map((q) => canonical(row, q, 'España')?.city)).toEqual(['Uno', undefined, undefined, 'La Duda']);
  expect(['claro', 'dudoso', 'duda'].map((q) => searchRows(row, q)[0]?.city)).toEqual(['Uno', 'Uno', 'La Duda']);
  // Sin marca, una forma es de un solo sitio de su país y no es el nombre de otro.
  const owner = new Map(rows.map((r) => [`${cityKey(r[0])}|${r[2]}`, r]));
  for (const r of rows) for (const k of r.slice(3)) if (!k!.startsWith('~')) { const id = `${k}|${r[2]}`; expect([k, owner.get(id)?.[0] ?? r[0]]).toEqual([k, r[0]]); owner.set(id, r); }
});

test('un nombre a medias no guarda otro pueblo, y al buscar va antes el mayor', () => {
  const names = { Mollet: ['Mollet del Vallès', 'Mollet de Peralada'], Monforte: ['Monforte de Lemos', 'Monforte del Cid'], Zahara: ['Zahara de la Sierra', 'Zahara de los Atunes'], 'La Roca': ['La Roca del Vallès', 'La Roca de la Sierra'], Corrales: ['Los Corrales de Buelna', 'Corrales del Vino'], Villaverde: ['Villaverde del Río', 'Villaverde de Íscar'], Sanlúcar: ['Sanlúcar de Barrameda', 'Sanlúcar la Mayor'], 'El Grao': ['El Grao de Castellón', 'Grao de Gandia'] };
  for (const [q, order] of Object.entries(names)) expect([q, written(q), searchRows(rows, q).map((c) => c.city).filter((c) => order.includes(c))]).toEqual([q, undefined, order]);
  // Con una diez veces mayor que las demás no hay duda.
  for (const [q, city] of Object.entries({ Jerez: 'Jerez de la Frontera', 'San Sebastián': 'San Sebastián', 'Santa Cruz': 'Santa Cruz de Tenerife', Castellón: 'Castelló de la Plana', Castelló: 'Castelló de la Plana', 'Villanueva de Castellón': 'Villanueva de Castellón', Quart: 'Quart' })) expect([q, written(q), first(q)]).toEqual([q, city, city]);
});

test('una isla es un sitio propio, distinto de sus municipios', () => {
  const zones = { Mallorca: 'Illes Balears', Menorca: 'Illes Balears', 'Gran Canaria': 'Canarias', Lanzarote: 'Canarias', Fuerteventura: 'Canarias', Tenerife: 'Canarias', 'La Palma': 'Canarias', 'La Gomera': 'Canarias', 'El Hierro': 'Canarias' };
  for (const [q, zone] of Object.entries(zones)) expect([q, first(q), written(q), file.zones[byName.get(q)![1]]]).toEqual([q, q, q, zone]);
  for (const [q, city] of Object.entries({ Ibiza: 'Eivissa', Formentera: 'Formentera', Palma: 'Palma', 'Santa Cruz de Tenerife': 'Santa Cruz de Tenerife', 'La Palma del Condado': 'La Palma del Condado' })) expect([q, first(q), written(q)]).toEqual([q, city, city]);
});

test('las formas muy usadas y lo que está junto a una ciudad grande, en otro término', () => {
  for (const [q, city] of Object.entries({ Alcossebre: 'Alcossebre', Alcocéber: 'Alcossebre', Alcocebre: 'Alcossebre', Luchente: 'Llutxent', Villacarlos: 'Es Castell', Xixón: 'Gijón', Jijona: 'Jijona', Uviéu: 'Oviedo', Lugones: 'Lugones', Sarriguren: 'Sarriguren', 'Grao de Castellón': 'El Grao de Castellón', Lasarte: 'Lasarte-Oria', 'Playa de Gandia': 'Grao de Gandia', 'El Grao de Gandia': 'Grao de Gandia' })) expect([q, first(q), written(q)]).toEqual([q, city, city]);
  for (const c of ['Llefià', 'Lasarte', 'Alcocéber']) expect([c, byName.has(c)]).toEqual([c, false]);
});

test('los nombres que ya están guardados no cambian', () => {
  for (const c of ['Valencia', 'Las Palmas de Gran Canaria', 'Quart de Poblet', 'Maspalomas', 'Tejeda', 'Torreblanca', 'Noia', 'A Guarda', 'Lugo', 'Ribadeo', 'A Coruña', 'Muxía', 'Santiago de Compostela', 'Madrid', 'Menorca']) expect(written(c)).toBe(c);
  for (const c of ['Roma', 'Turín']) expect(written(c, 'Italia')).toBe(c);
});

test('cada sitio está una vez: ni parejas al lado ni partes del nombre cambiadas de orden', () => {
  const once = ['Ciutadella de Menorca', 'Caravaca de la Cruz', 'Aínsa-Sobrarbe', 'La Ràpita', 'Vila-seca', 'Santa Fe', 'Torredelcampo', 'Salvaterra de Miño', 'Burgo de Osma-Ciudad de Osma', 'La Aldea de San Nicolás', 'Santa María de Guía de Gran Canaria', 'Villa de Otura', 'Villa de Mazo', 'El Puig de Santa Maria', 'La Vilavella', 'Villanueva de Castellón', 'La Zarza', 'Es Mercadal', 'A Illa de Arousa', 'Malpica de Tajo', 'Calonge i Sant Antoni', 'El Cuervo de Sevilla', 'El Boalo', 'A Fonsagrada', 'O Corgo', 'Torrenueva Costa'];
  for (const c of once) expect([c, byName.has(c)]).toEqual([c, true]);
  for (const c of ['Ciutadella', 'Caravaca', 'Aínsa', 'Sant Carles de la Ràpita', "Castell-Platja d'Aro", 'Vilaseca', 'Santafé', 'Torre del Campo', 'Salvatierra de Miño', 'El Burgo de Osma', 'San Nicolás', 'Guia', 'Otura', 'Mazo', 'Puig', 'Villavieja', 'Castelló', 'Zarza de Alange', 'Mercadal', 'Illa de Arousa', 'Malpica', 'El Cuervo (Sevilla)', 'Boalo', 'Fonsagrada', 'Corgo', 'Torrenueva (Granada)']) expect([c, byName.has(c)]).toEqual([c, false]);
  for (const c of ["Platja d'Aro", 'Camallera i Llampaies Saus', "Cruïlles, Monells i Sant Sadurní de l'Heura"]) expect(spain.some((r) => cityKey(r[0]) === cityKey(c)), c).toBe(!c.startsWith('Camallera'));
  // scripts/cities.ts se detiene si dos sitios cercanos tienen nombres parecidos: aquí, que las excepciones siguen siendo dos.
  for (const c of APART.flat()) expect([c, byName.has(c)]).toEqual([c, true]);
  // Y en cada provincia, ninguno se repite con otro artículo o con las palabras juntas («Santa Fe», «Santafé»).
  // El Pinar y Píñar son dos municipios de Granada.
  const bySquash = new Map<string, string>();
  for (const r of spain) { const k = `${cityKey(r[0]).replace(/^(el|la|los|las|els|les|es|sa|l|o|a|os|as) /, '').replaceAll(' ', '')}|${r[1]}`; if (r[0] !== 'El Pinar' && r[0] !== 'Píñar') expect([r[0], bySquash.get(k)]).toEqual([r[0], undefined]); bySquash.set(k, r[0]); }
});

test('las localidades que se nombran como destino están, con su provincia', () => {
  const where: Record<string, string> = { Luanco: 'Asturias', Candás: 'Asturias', Luarca: 'Asturias', Arriondas: 'Asturias', Lastres: 'Asturias', Tazones: 'Asturias', 'Arenas de Cabrales': 'Asturias', 'Los Caños de Meca': 'Cádiz', 'Zahara de los Atunes': 'Cádiz', 'Cabo de Palos': 'Murcia', 'La Azohía': 'Murcia', 'Cabo de Gata': 'Almería', 'Las Negras': 'Almería', 'Agua Amarga': 'Almería', 'Puerto Banús': 'Málaga', 'Nueva Andalucía': 'Málaga', 'La Cala de Mijas': 'Málaga', 'Calahonda (Málaga)': 'Málaga', Benajarafe: 'Málaga', 'Caleta de Vélez': 'Málaga', Sabinillas: 'Málaga', Sotogrande: 'Cádiz', 'Costa Ballena': 'Cádiz', 'El Rocío': 'Huelva', 'Isla Canela': 'Huelva', 'Puerto de Sagunto': 'Valencia', 'El Saler': 'Valencia', 'El Palmar (Valencia)': 'Valencia', 'El Palmar (Cádiz)': 'Cádiz', 'Port Saplaya': 'Valencia', Llafranc: 'Girona', Tamariu: 'Girona', 'Calella de Palafrugell': 'Girona', Peratallada: 'Girona', Empuriabrava: 'Girona', Baqueira: 'Lleida', Taüll: 'Lleida', Salardú: 'Lleida', Formigal: 'Huesca', Candanchú: 'Huesca', Astún: 'Huesca', Binibeca: 'Illes Balears', 'Portals Nous': 'Illes Balears', "Port d'Andratx": 'Illes Balears', 'Los Cristianos': 'Santa Cruz de Tenerife', 'Puerto de Mogán': 'Las Palmas', 'Morro Jable': 'Las Palmas', Famara: 'Las Palmas', 'El Golfo': 'Las Palmas', 'La Toja': 'Pontevedra', Panxón: 'Pontevedra', Algorta: 'Bizkaia', Neguri: 'Bizkaia',
    'Puerto de Mazarrón': 'Murcia', Arguineguín: 'Las Palmas', 'Caleta de Fuste': 'Las Palmas', 'Gran Tarajal': 'Las Palmas', Lajares: 'Las Palmas', Meloneras: 'Las Palmas', Almerimar: 'Almería', Rodalquilar: 'Almería', Villaricos: 'Almería', 'El Portil': 'Huelva', 'Novo Sancti Petri': 'Cádiz', 'Grao de Gandia': 'Valencia', "L'Albir": 'Alicante', 'Cabo Roig': 'Alicante', Tabarca: 'Alicante', 'Miami Platja': 'Tarragona', 'Cala Galdana': 'Illes Balears', 'Sa Coma': 'Illes Balears', Fornells: 'Illes Balears', 'Santa Gertrudis': 'Illes Balears', Somo: 'Cantabria', Pedreña: 'Cantabria', Unquera: 'Cantabria', 'Puerto de Vega': 'Asturias', Covadonga: 'Asturias', Cerler: 'Huesca', Arties: 'Lleida', 'La Molina': 'Girona',
    // Provincias que estaban mal.
    Murgia: 'Araba', Éller: 'Lleida', 'Villalgordo del Júcar': 'Albacete', 'San Enrique de Guadiaro': 'Cádiz', 'La Vall de Gallinera': 'Alicante', Argençola: 'Barcelona', 'Vila-seca': 'Tarragona' };
  for (const [city, region] of Object.entries(where)) expect([city, byName.get(city)?.[1], first(city)]).toEqual([city, region, city]);
  expect(first('El Palmar')).toMatch(/^El Palmar \(/);
  for (const l of LOCALITIES.filter((l) => l.country)) expect([l.name, written(l.name, l.country), first(l.name)]).toEqual([l.name, l.name, l.name]);
});

test('una letra también puede ser el nombre completo, pero no saca media lista', () => {
  expect(searchRows([['Y', '', 'Francia'], ['Yecla', 'Murcia', 'España']], 'y').map((c) => c.city)).toEqual(['Y']);
});

test('los nombres en castellano, las siglas y otras lenguas de los destinos frecuentes llevan a su ciudad, también sin conexión', () => {
  const names = { 'Andorra la Vieja': ['Andorra la Vella', 'Andorra'], NYC: ['Nueva York', 'Estados Unidos'], 'New York City': ['Nueva York', 'Estados Unidos'], NY: ['Nueva York', 'Estados Unidos'], Manhattan: ['Manhattan', 'Estados Unidos'], 'Washington DC': ['Washington D. C.', 'Estados Unidos'], CDMX: ['Ciudad de México', 'México'], 'México DF': ['Ciudad de México', 'México'], 'Ciudad de Méjico': ['Ciudad de México', 'México'], Habana: ['La Habana', 'Cuba'], Panamá: ['Ciudad de Panamá', 'Panamá'], 'San Pablo': ['São Paulo', 'Brasil'],
    Lila: ['Lille', 'Francia'], Perpinyà: ['Perpiñán', 'Francia'], Bruges: ['Brujas', 'Bélgica'], Ghent: ['Gante', 'Bélgica'], Cologne: ['Colonia', 'Alemania'], Hanover: ['Hannover', 'Alemania'], Göteborg: ['Gotemburgo', 'Suecia'], Marraquech: ['Marrakech', 'Marruecos'], HK: ['Hong Kong', 'Hong Kong'], BCN: ['Barcelona', 'España'], Barna: ['Barcelona', 'España'], VLC: ['Valencia', 'España'], Sanse: ['San Sebastián de los Reyes', 'España'], Fontarrabía: ['Hondarribia', 'España'] };
  for (const [q, [city, country]] of Object.entries(names)) { const c = searchRows(rows, q)[0]; expect([q, c?.city, c?.country, written(q, country)]).toEqual([q, city, country, city]); }
});

test('entre dos que se llaman igual, la de Portugal va antes que la de Brasil', () => {
  const list: CityRow[] = [['Valença', '', 'Brasil'], ['Fátima', '', 'Brasil'], ['Valença', '', 'Portugal'], ['Fátima', '', 'Portugal'], ['Fátima', '', 'España']];
  expect(['Valença', 'Fátima'].map((q) => searchRows(list, q).map((c) => c.country))).toEqual([['Portugal', 'Brasil'], ['España', 'Portugal', 'Brasil']]);
});

test('los países escritos de otra forma se reconocen, y los que no lo son se quedan como están', () => {
  const same: Record<string, string> = {
    'Reino Unido': 'Inglaterra|Escocia|Gales|Irlanda del Norte|UK|U.K.|the UK|Gran Bretaña|England|United Kingdom|INGLATERRA|Escocia, Reino Unido|Reino Unido (Gales)|Regne Unit', 'Estados Unidos': 'EEUU|EE.UU.|EE. UU.|E.E.U.U.|USA|U.S.A.|US|Estados Unidos de América|United States|los Estados Unidos|Estats Units',
    'Países Bajos': 'Holanda|Netherlands|The Netherlands|paises bajos', Chequia: 'República Checa|Czech Republic', 'Corea del Sur': 'Corea|South Korea', México: 'Méjico|Mexico', Tailandia: 'Thailandia|Thailand', 'Emiratos Árabes Unidos': 'Emiratos Árabes|Emiratos|EAU|UAE', Alemania: 'Germany|Alemanya', España: 'Spain|Espanya|espana',
    Italia: 'Italy|Itàlia', Francia: 'France|França', Japón: 'Japan|Japó', Marruecos: 'Morocco|Marroc', Turquía: 'Türkiye|Turkey', 'República Dominicana': 'Rep. Dominicana|R. Dominicana|R.Dominicana', Myanmar: 'Birmania', 'República Democrática del Congo': 'Congo (Kinshasa)',
  };
  for (const [name, forms] of Object.entries(same)) for (const f of [name, ...forms.split('|')]) expect([f, knownCountry(f)]).toEqual([f, name]);
  // Todos los de la lista se reconocen a sí mismos: ninguna otra forma los tapa.
  for (const c of file.countries) expect([c, countryName(c)]).toEqual([c, c]);
  for (const f of ['Narnia', '', 'Georgia, USA', 'Guinea o Congo']) expect([f, knownCountry(f), countryName(f)]).toEqual([f, undefined, f]);
  expect([written('Londres', 'Inglaterra'), written('Nueva York', 'EEUU'), written('Ámsterdam', 'Holanda')]).toEqual(['Londres', 'Nueva York', 'Ámsterdam']);
});

test('en el móvil no se parte un sitio por el país, tampoco con lo que aún no ha pasado por el servidor', () => {
  const at = (country: string, city = 'Aldea') => ({ restaurant: 'Pub', city, country });
  expect(new Set([at('Inglaterra'), at('UK'), at('Reino Unido'), at('Escocia')].map(placeKey)).size).toBe(1);
  expect(placeKey(at('Francia'))).not.toBe(placeKey(at('UK')));
  for (const [a, b] of [['Escocia', 'Reino Unido'], ['EE.UU.', 'Estados Unidos'], ['Thailandia', 'Tailandia'], ['Hungary', 'Hungría']] as const) expect([a, zoneOf(a)]).toEqual([a, zoneOf(b)]);
});

test('los destinos muy visitados están en la lista del móvil', () => {
  for (const [q, country] of [['Venecia', 'Italia'], ['Siena', 'Italia'], ['Positano', 'Italia'], ['Carcasona', 'Francia'], ['Sintra', 'Portugal'], ['Oxford', 'Reino Unido'], ['Heidelberg', 'Alemania'], ['Dubrovnik', 'Croacia'], ['Rovaniemi', 'Finlandia'], ['Tulum', 'México'], ['Ushuaia', 'Argentina'], ['Chiang Mai', 'Tailandia'], ['Ubud', 'Indonesia'], ['Banff', 'Canadá']] as const)
    expect([q, searchRows(rows, q)[0]?.city, searchRows(rows, q)[0]?.country]).toEqual([q, q, country]);
  expect(new Set(DESTINATIONS).size).toBeGreaterThan(500);
});
