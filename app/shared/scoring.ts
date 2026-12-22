import type { Plate, VisitInput } from './types.ts';

export const DEFAULT_SCORE = 5;
export const SERVICE_MAX = 0.75;
export const PRICE_MAX = 1.5;

export interface Breakdown {
  starters: number | null;
  mains: number | null;
  desserts: number | null;
  base: number | null;
  service: number;
  price: number;
  final: number | null;
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const isNumber = (x: number | null): x is number => x !== null;

/** Media de un plato entre quienes lo probaron; null si no lo probó nadie. */
export function plateScore(plate: Plate, diners: string[]): number | null {
  const eaters = (plate.dinerId ? [plate.dinerId] : diners).filter((id) => !plate.skipped.includes(id));
  return mean(eaters.map((id) => plate.scores[id] ?? DEFAULT_SCORE));
}

const course = (plates: Plate[], diners: string[]) => mean(plates.map((p) => plateScore(p, diners)).filter(isNumber));

/**
 * Pesos: 25/50/25 con las tres partes; 33/67 sin una de las secundarias; 100 si solo hay una.
 * Una parte que nadie probó no cuenta y su peso se reparte.
 */
export function breakdown(v: Pick<VisitInput, 'diners' | 'starters' | 'mains' | 'desserts' | 'adjustments'>): Breakdown {
  const starters = course(v.starters, v.diners);
  const mains = course(v.mains, v.diners);
  const desserts = course(v.desserts, v.diners);

  let base: number | null;
  if (mains === null) {
    base = mean([starters, desserts].filter(isNumber));
  } else {
    const side = starters !== null && desserts !== null ? 0.25 : 0.33;
    const wS = starters === null ? 0 : side;
    const wD = desserts === null ? 0 : side;
    base = (starters ?? 0) * wS + mains * (1 - wS - wD) + (desserts ?? 0) * wD;
  }

  // Solo cuentan los ajustes de quienes están en la mesa.
  const service = mean(v.diners.map((id) => v.adjustments[id]?.service ?? 0)) ?? 0;
  const price = mean(v.diners.map((id) => v.adjustments[id]?.price ?? 0)) ?? 0;
  return { starters, mains, desserts, base, service, price, final: base === null ? null : base + service + price };
}
