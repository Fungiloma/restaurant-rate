// Sin zod: esto llega al navegador.
import type { Plate, VisitInput } from './types.ts';

export const CATEGORIES = ['Americana', 'Árabe', 'Bar', 'Brasileña', 'Cafetería', 'China', 'Colombiana', 'Ecuatoriana', 'Española', 'Francesa', 'Georgiana', 'Griega', 'Hamburguesería', 'Heladería', 'India', 'Italiana', 'Japonesa', 'Kebab', 'Libanesa', 'Mariscos', 'Mexicana', 'Otro', 'Pastelería', 'Peruana', 'Pizzería', 'Sushi', 'Tailandesa', 'Turca', 'Vegetariana'] as const;

/** Para comparar textos: ni tildes, ni mayúsculas, ni espacios de más, ni la forma del apóstrofo. */
export const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’‘ʼ′´`]/g, "'").replace(/\s+/g, ' ').trim().toLowerCase();

/** El precio, a dos decimales: una copia puede traer más y el formulario no los admite. */
export const cents = (v: VisitInput): VisitInput => (v.pricePerPerson === null ? v : { ...v, pricePerPerson: Math.round(v.pricePerPerson * 100 + 1e-7) / 100 });

/** Lo más largo que puede ser el tipo de un plato, aquí y en el servidor. */
export const FAMILY_MAX = 40;
/** El tope del precio por persona, aquí y en el servidor. */
export const PRICE_LIMIT = 10_000;
/** Lo escrito en el precio: con coma o con punto, y con «€» si se quiere. `null` si no hay nada y `undefined` si no es un precio. */
export function readPrice(text: string): number | null | undefined {
  const s = text.trim().replace(/^€\s*|\s*€$/, '').replace(',', '.');
  if (!text.trim()) return null;
  const n = /^(\d+(\.\d{0,2})?|\.\d{1,2})$/.test(s) ? Number(s) : NaN;
  return n <= PRICE_LIMIT ? n : undefined;
}
export const writePrice = (n?: number | null) => (n === null || n === undefined ? '' : String(n).replace('.', ','));

/** Elimina notas y ajustes de quienes ya no están en la mesa. */
export function tidy(v: VisitInput): VisitInput {
  const table = new Set(v.diners);
  const pick = <T,>(r: Record<string, T>, ok: (k: string) => boolean) => Object.fromEntries(Object.entries(r).filter(([k]) => ok(k)));
  const plate = (p: Plate): Plate => {
    const ok = (k: string) => table.has(k) && (!p.dinerId || p.dinerId === k);
    return { ...p, scores: pick(p.scores, ok), skipped: p.skipped.filter(ok) };
  };
  return { ...cents(v), starters: v.starters.map(plate), mains: v.mains.map(plate), desserts: v.desserts.map(plate), adjustments: pick(v.adjustments, (k) => table.has(k)) };
}

/** Cuántas visitas de la papelera llegan de una vez. */
export const TRASH_PAGE = 100;
