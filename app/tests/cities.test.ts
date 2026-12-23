import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { canonical, cityKey, searchRows, type CityRow } from '../shared/cities.ts';
import { cityZones, zoneOf } from '../src/zones.ts';

const file = JSON.parse(readFileSync(new URL('../public/ciudades.json', import.meta.url), 'utf8')) as { zones: Record<string, string>; countries: string[]; cities: CityRow[] };
const rows = file.cities.map((r): CityRow => [r[0], r[1], r[2] || 'España', ...r.slice(3)]);
const first = (q: string) => searchRows(rows, q)[0]?.city;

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
  expect(canonical(rows, 'Menorca', 'España')).toBeUndefined();
});

test('toda la lista española tiene el color de su comunidad', () => {
  cityZones(new Map(rows.filter((r) => r[2] === 'España').map((r) => [cityKey(r[0]), file.zones[r[1]]!])));
  for (const [city, zone] of Object.entries({ 'San Sebastián de los Reyes': 'Madrid', Pozuelo: 'Castilla-La Mancha', Terrassa: 'Catalunya', Ourense: 'Galicia', 'Tudela de Duero': 'Castilla y León', Vigo: 'Galicia' })) expect([city, zoneOf('España', city).name]).toEqual([city, zone]);
  const none = rows.filter((r) => r[2] === 'España' && zoneOf('España', r[0]).name === 'España').map((r) => r[1]);
  expect([...new Set(none)].sort()).toEqual(['Ceuta', 'Melilla']);
  cityZones(new Map());
});
