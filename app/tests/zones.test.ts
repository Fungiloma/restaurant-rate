import { expect, test } from 'vitest';
import { allZones, zoneOf } from '../src/zones.ts';

test('reconoce la zona por la ciudad, sin tildes ni mayúsculas', () => {
  const cases = { 'Las Palmas de Gran Canaria': 'Canarias', 'Tejeda (Las Palmas)': 'Canarias', Maspalomas: 'Canarias', Valencia: 'Comunitat Valenciana', 'Quart de Poblet': 'Comunitat Valenciana', Torreblanca: 'Comunitat Valenciana',
    'A coruña': 'Galicia', Muxia: 'Galicia', 'A guarda': 'Galicia', 'Santiago de compostela': 'Galicia', Noia: 'Galicia', Menorca: 'Illes Balears', 'Palma de Mallorca': 'Illes Balears', Madrid: 'Madrid', León: 'Castilla y León', 'Un pueblo': 'España' };
  for (const [city, zone] of Object.entries(cases)) expect(zoneOf('España', city).name, city).toBe(zone);
  expect(zoneOf('Italia', 'Valencia').name).toBe('Italia');
  expect(zoneOf('Wakanda', 'x').name).toBe('');
});

const lum = (hex: string) => { const [r, g, b] = [1, 3, 5].map((i) => { const c = parseInt(hex.slice(i, i + 2), 16) / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }) as [number, number, number]; return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m) as [number, number]; return (x + 0.05) / (y + 0.05); };
/** El dibujo aclara el fondo hasta un 10 %: se mide sobre ese peor caso. */
const lighten = (hex: string) => '#' + [1, 3, 5].map((i) => { const c = parseInt(hex.slice(i, i + 2), 16); return Math.round(c + (255 - c) * 0.1).toString(16).padStart(2, '0'); }).join('');
test('el texto se lee sobre todas las zonas (WCAG AA)', () => {
  for (const z of allZones()) for (const ink of ['#ffffff', z.accent]) expect(contrast(ink, lighten(z.base)), `${z.name} ${ink}`).toBeGreaterThanOrEqual(4.5);
});
