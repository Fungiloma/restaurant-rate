import { expect, test } from 'vitest';
import type { Visit } from '../shared/types.ts';
import { CATEGORIES } from '../shared/visit.ts';
import { standing } from '../src/lib.ts';
import { dishOf, MOTIFS, SCENES, sceneOf } from '../src/scenes.ts';
import { allZones } from '../src/zones.ts';

test('cada zona tiene su decorado y cabe a lo ancho', () => {
  const zones = [...new Set(allZones().map((z) => z.name).filter(Boolean))];
  expect(Object.keys(SCENES).sort()).toEqual(zones.sort());
  for (const [name, s] of Object.entries(SCENES)) {
    expect([name, s.foods.length]).toEqual([name, 3]);
    expect(s.motifs.reduce((a, m) => a + MOTIFS[m].w, 0), name).toBeLessThanOrEqual(420);
  }
  expect(sceneOf('Georgia').line).toBeTruthy();
  for (const c of CATEGORIES) if (c !== 'Otro') expect([c, dishOf(c)]).not.toEqual([c, '🍴']);
});

test('los dibujos los tienen también los móviles antiguos', () => {
  // De Emoji 13 (2020) en adelante salen como un cuadrado.
  const all = [...Object.values(SCENES).flatMap((s) => s.foods), ...CATEGORIES.map(dishOf)].join('');
  expect(all.match(/[\u{1FA74}-\u{1FA77}\u{1FA83}-\u{1FA8F}\u{1FA96}-\u{1FAFF}\u{1F6D6}-\u{1F6DF}\u{1F9CB}\u{1F9CC}]/gu)).toBeNull();
});

test('el puesto va por la media del sitio y solo se celebra el número 1 recién ganado', () => {
  let n = 0;
  const visit = (restaurant: string, score: number | null) => ({ id: `v${n++}`, restaurant, city: 'Lugo', country: 'España', visitedAt: n, score }) as Visit;
  const a = visit('A', 9), b = visit('B', 5), again = visit('A', 3), none = visit('C', null);
  expect(standing([a], a)).toEqual({ pos: 1, of: 1, visits: 1, fresh: false });
  expect(standing([a, b], a)).toEqual({ pos: 1, of: 2, visits: 1, fresh: true });
  expect(standing([a, b], b)).toEqual({ pos: 2, of: 2, visits: 1, fresh: false });
  expect(standing([a, b, again], again)).toEqual({ pos: 1, of: 2, visits: 2, fresh: false });
  expect(standing([none], none)).toBeNull();
  // Lo que no tiene nota tampoco cuenta en el total.
  expect(standing([a, b, none], b)).toMatchObject({ pos: 2, of: 2 });
});

test('las cifras giran cada vez más despacio y la buena solo sale al final', async () => {
  // Lo que consultan al cargarse Reveal.tsx (el movimiento reducido) y lo que importa.
  Object.assign(globalThis, { matchMedia: () => ({ matches: false }), addEventListener: () => {}, location: { pathname: '/' }, history: { state: null } });
  const { spin } = await import('../src/screens/Reveal.tsx');
  for (const last of ['0', '3', '6', '9', '10', '-0']) for (let i = 0; i < 50; i++) {
    const { digits, waits } = spin(last, 24, 4900);
    expect(digits).toHaveLength(24);
    expect(digits.at(-1)).toBe(last);
    expect(digits.every((d, k) => d !== digits[k + 1])).toBe(true);
    expect(waits.reduce((a, b) => a + b, 0)).toBeCloseTo(4900);
    expect(waits.every((w, k) => k === 0 || w >= waits[k - 1]!)).toBe(true);
  }
});
