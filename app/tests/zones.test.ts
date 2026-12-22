import { expect, test } from 'vitest';
import { allZones, zoneOf } from '../src/zones.ts';

test('reconoce la zona por la ciudad, sin tildes ni mayúsculas', () => {
  const cases = { 'Las Palmas de Gran Canaria': 'Canarias', 'Tejeda (Las Palmas)': 'Canarias', Maspalomas: 'Canarias', Valencia: 'Comunitat Valenciana', 'Quart de Poblet': 'Comunitat Valenciana', Torreblanca: 'Comunitat Valenciana',
    'A coruña': 'Galicia', Muxia: 'Galicia', 'A guarda': 'Galicia', 'Santiago de compostela': 'Galicia', Noia: 'Galicia', Menorca: 'Illes Balears', 'Palma de Mallorca': 'Illes Balears', Madrid: 'Madrid', León: 'Castilla y León', 'Un pueblo': 'España' };
  for (const [city, zone] of Object.entries(cases)) expect(zoneOf('España', city).name, city).toBe(zone);
  expect(zoneOf('Italia', 'Valencia').name).toBe('Italia');
  expect(zoneOf('Wakanda', 'x').base).toBe(zoneOf(' wakanda', 'y').base);
});

test('una ciudad cuyo nombre contiene el de otra no hereda su comunidad', () => {
  const cases = { 'San Sebastián de los Reyes': 'Madrid', 'Palma del Río': 'Andalucía', 'Valencia de Alcántara': 'Extremadura', 'Valencia de Don Juan': 'Castilla y León', 'La Palma del Condado': 'Andalucía', 'Jerez de los Caballeros': 'Extremadura', 'Sevilla la Nueva': 'Madrid', "Castelló d'Empúries": 'Catalunya', "L'Alcúdia": 'Comunitat Valenciana', 'L’Alcúdia de Crespins': 'Comunitat Valenciana',
    // Sin seguridad, el color del país.
    'Valencia del Ventoso': 'España', "València d'Àneu": 'España', 'Tudela de Duero': 'España', 'Elche de la Sierra': 'España', 'Paterna del Campo': 'España', 'Quart d’Onyar': 'España', 'Valverde de Leganés': 'España', 'La Granada': 'España', 'Casas de Haro': 'España', 'Villarreal de Huerva': 'España' };
  for (const [city, zone] of Object.entries(cases)) expect(zoneOf('España', city).name, city).toBe(zone);
  expect(zoneOf('Irlanda del Norte', 'Belfast').name).toBe('Reino Unido');
  expect(zoneOf('Estados Unidos de América').name).toBe('Estados Unidos');
});

test('reconoce las ciudades que faltaban, en las dos lenguas', () => {
  const zones = { 'Comunitat Valenciana': ['Castellón', 'Castelló', 'Castellón de la Plana', 'Castelló de la Plana', 'Sagunto', 'Sagunt', 'Puerto de Sagunto', 'Játiva', 'Xàtiva', 'Villarreal', 'Vila-real', 'Vila-Real', 'Vila real'], Catalunya: ['Gerona', 'Girona', 'Lérida', 'Lleida'], Euskadi: ['Irún', 'Irun'], Madrid: ['Alcobendas'] };
  for (const [zone, cities] of Object.entries(zones)) for (const city of cities) expect(zoneOf('España', city).name, city).toBe(zone);
});

test('los nombres completos y los que llevan barrio o provincia se siguen reconociendo', () => {
  const zones = { Madrid: ['Madrid centro', 'Centro de Madrid', 'Pozuelo de Alarcón', 'Pozuelo del Rey', 'San Lorenzo de El Escorial', 'San Lorenzo del Escorial', 'Alcalá de Henares', 'Leganés'], 'Comunitat Valenciana': ['Ruzafa, Valencia', 'València', 'Quart de les Valls', 'Castelló de Rugat', 'Palma de Gandía'], Canarias: ['Las Palmas de G.C.', 'La Palma', 'San Cristóbal de La Laguna', 'Santa Cruz de Tenerife', 'San Sebastián de La Gomera'],
    Catalunya: ["L'Hospitalet de Llobregat", 'Hospitalet'], Andalucía: ['Jerez de la Frontera', 'Jerez de la Fra.', 'Conil de la Frontera', 'Jérez del Marquesado', 'Alhama de Granada', 'Granada'], 'Illes Balears': ['Palma', 'Alcúdia'], Euskadi: ['San Sebastián', 'Donostia-San Sebastián', 'Vitoria-Gasteiz'], Cantabria: ['Santillana del Mar'], 'La Rioja': ['Haro'], Navarra: ['Tudela'], Asturias: ['Cangas de Onís'], 'Castilla y León': ['Aldeadávila de la Ribera', 'El Barco de Ávila'] };
  for (const [zone, cities] of Object.entries(zones)) for (const city of cities) expect(zoneOf('España', city).name, city).toBe(zone);
});

const lum = (hex: string) => { const [r, g, b] = [1, 3, 5].map((i) => { const c = parseInt(hex.slice(i, i + 2), 16) / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }) as [number, number, number]; return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m) as [number, number]; return (x + 0.05) / (y + 0.05); };
test('el texto se lee sobre todas las zonas (WCAG AA)', () => {
  for (const z of allZones()) for (const ink of ['#ffffff', z.accent]) expect(contrast(ink, z.base), `${z.name} ${ink}`).toBeGreaterThanOrEqual(4.5);
});
