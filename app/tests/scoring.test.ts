import { expect, test } from 'vitest';
import { breakdown } from '../shared/scoring.ts';
import { visitSchema, type Plate, type VisitInput } from '../shared/types.ts';
import { tidy } from '../shared/visit.ts';
import { convert, type LegacyVisit } from '../scripts/legacy.ts';

const plate = (scores: Record<string, number>, o: Partial<Plate> = {}): Plate => ({ id: 'x', name: 'x', scores, skipped: [], ...o });
const visit = (o: Partial<VisitInput> = {}): VisitInput => ({
  id: 'v', restaurant: 'Bar', category: 'Bar', city: 'Valencia', country: 'España', visitedAt: 1, diners: ['a', 'b'], mainShared: false,
  starters: [], mains: [plate({ a: 9 }, { dinerId: 'a' }), plate({ b: 7 }, { dinerId: 'b' })], desserts: [], adjustments: {}, pricePerPerson: null, note: '', ...o,
});
const final = (v: VisitInput) => breakdown(v).final;

test('pesos según las partes que haya', () => {
  const s = [plate({ a: 4, b: 4 })], d = [plate({ a: 6, b: 6 })];
  expect(final(visit())).toBe(8);
  expect(final(visit({ starters: s }))).toBeCloseTo(4 * 0.33 + 8 * 0.67);
  expect(final(visit({ desserts: d }))).toBeCloseTo(8 * 0.67 + 6 * 0.33);
  expect(final(visit({ starters: s, desserts: d }))).toBeCloseTo(4 * 0.25 + 8 * 0.5 + 6 * 0.25);
});
test('«no probó» excluye la nota, también en principales individuales', () => {
  const v = visit(); v.mains[0]!.skipped = ['a'];
  expect(final(v)).toBe(7);
  expect(breakdown(visit({ desserts: [plate({ a: 5, b: 5 }, { skipped: ['a', 'b'] })] })).desserts).toBeNull();
});
test('si nadie probó los principales no se inventa un 5', () => {
  const v = visit({ starters: [plate({ a: 6, b: 8 })] }); v.mains.forEach((m) => { m.skipped = [m.dinerId!]; });
  expect(final(v)).toBe(7);
});
test('quitar a un comensal elimina sus notas y ajustes', () => {
  const v = visit({ diners: ['b'], adjustments: { a: { service: -0.75, price: -1.5 }, b: { service: 0.5, price: 0 } } });
  v.mains = [v.mains[1]!];
  expect(tidy(v).adjustments).toEqual({ b: { service: 0.5, price: 0 } });
  expect(final(v)).toBe(7.5);
});
test('cada comensal necesita su principal', () => {
  expect(visitSchema.safeParse(visit()).success).toBe(true);
  expect(visitSchema.safeParse(visit({ diners: ['a', 'b', 'c'] })).success).toBe(false);
  expect(visitSchema.safeParse(visit({ mainShared: true })).success).toBe(false);
});
test('la migración liga cada principal a su dueño por orden alfabético, como la v3', () => {
  const old: LegacyVisit = { id: 'v', date: 1, restaurantName: 'Bar', category: 'Bar', city: 'V', country: 'E', diners: ['z', 'a'], hasStarter: false, hasDessert: false,
    mains: [{ id: '1', scores: { a: 9 } }, { id: '2', scores: { z: 6 } }], adjustments: { a: { service: 0.5, price: -1 }, z: { service: 0, price: 0 } }, note: 'ñ' };
  const [r] = convert({ visits: { v: old }, people: { z: { id: 'z', name: 'Zoe' }, a: { id: 'a', name: 'Ana' } } });
  expect(r!.visit.mains.map((m) => m.dinerId)).toEqual(['a', 'z']);
  expect(final(r!.visit)).toBe(r!.legacyScore);
});
