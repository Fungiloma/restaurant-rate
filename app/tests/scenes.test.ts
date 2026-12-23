import { expect, test } from 'vitest';
import { CATEGORIES } from '../shared/visit.ts';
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

test('las cifras giran cada vez más despacio y la buena solo sale al final', async () => {
  // Reveal.tsx consulta el movimiento reducido al cargarse.
  Object.assign(globalThis, { matchMedia: () => ({ matches: false }) });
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
