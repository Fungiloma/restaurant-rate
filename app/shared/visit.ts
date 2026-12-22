// Sin zod: esto llega al navegador.
import type { Plate, VisitInput } from './types.ts';

export const CATEGORIES = ['Americana', 'Árabe', 'Bar', 'Brasileña', 'Cafetería', 'China', 'Colombiana', 'Ecuatoriana', 'Española', 'Francesa', 'Georgiana', 'Griega', 'Hamburguesería', 'Heladería', 'India', 'Italiana', 'Japonesa', 'Kebab', 'Libanesa', 'Mariscos', 'Mexicana', 'Otro', 'Pastelería', 'Peruana', 'Pizzería', 'Sushi', 'Tailandesa', 'Turca', 'Vegetariana'] as const;

/** Elimina notas y ajustes de quienes ya no están en la mesa. */
export function tidy(v: VisitInput): VisitInput {
  const table = new Set(v.diners);
  const pick = <T,>(r: Record<string, T>, ok: (k: string) => boolean) => Object.fromEntries(Object.entries(r).filter(([k]) => ok(k)));
  const plate = (p: Plate): Plate => {
    const ok = (k: string) => table.has(k) && (!p.dinerId || p.dinerId === k);
    return { ...p, scores: pick(p.scores, ok), skipped: p.skipped.filter(ok) };
  };
  return { ...v, starters: v.starters.map(plate), mains: v.mains.map(plate), desserts: v.desserts.map(plate), adjustments: pick(v.adjustments, (k) => table.has(k)) };
}
