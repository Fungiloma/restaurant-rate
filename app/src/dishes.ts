import type { GroupData, Plate, Visit } from '../shared/types.ts';
import { plateScore } from '../shared/scoring.ts';
import { byScore, mean, norm, placeKey } from './lib.ts';

/**
 * Familias para comparar platos parecidos aunque cada uno los escriba a su manera. Se buscan en el nombre sin tildes ni mayúsculas.
 * Un plato puede estar en varias: una carbonara es también pasta. `of`: tipo de cocina cuyos principales sin otra familia son de esta («La Torre» en una hamburguesería).
 */
const FAMILIES: { label: string; is: RegExp; not?: RegExp; of?: string }[] = [
  { label: 'Hamburguesas', is: /hamburgues|burg(u)?er|\bsmash\b|🍔/u, of: 'Hamburguesería' },
  { label: 'Pizzas', is: /\bpizz|\bcalzone\b/, not: /con pizza/, of: 'Pizzería' },
  { label: 'Croquetas', is: /croquet/ },
  { label: 'Tarta de queso', is: /\b(tarta|pastel)\b.*\bqueso|cheese ?cake/ },
  { label: 'Otras tartas', is: /\btartas?\b|\bpastel(es)?\b/, not: /queso|pastel de (carne|pescado|cabracho)/ },
  { label: 'Tiramisú', is: /tirami/ },
  { label: 'Torrija', is: /torrija/ },
  { label: 'Crema catalana', is: /(crema|creme) (catalana|brulee)/ },
  { label: 'Brownie y coulant', is: /brownie|coulant|fondant/ },
  { label: 'Helados', is: /^helado|gelato|sorbete/ },
  { label: 'Mochis', is: /mochi/ },
  { label: 'Flan', is: /\bflan(es)?\b/ },
  { label: 'Carbonara', is: /carbonara|chabonara/, not: /pizza/ },
  { label: 'Pasta', is: /\bpasta\b|spagh?ett|espagueti|tagliatel|ravioli|tortell|tonnarell|rigat|rigoton|macarr|lasa[gn]|gnocchi|noquis|fettuc|linguin|penne|canelon|carbonara|chabonara/, not: /pizza/ },
  { label: 'Arroces', is: /\barroz|\barroces|paella|fideua|risotto/, not: /con leche/ },
  { label: 'Ramen', is: /\bramen\b/ },
  { label: 'Pad thai', is: /pad ?thai/ },
  { label: 'Curry', is: /\bcurry/, not: /hamburgues|burger/ },
  { label: 'Sushi', is: /sushi|nigiri|\bmakis?\b|uramaki|sashimi|\btemaki/ },
  { label: 'Gyozas y dumplings', is: /gyoza|dumpling|\bdim sum|wonton/ },
  { label: 'Baos', is: /\bbaos?\b/ },
  { label: 'Tacos', is: /\btacos?\b/ },
  { label: 'Nachos', is: /nacho/ },
  { label: 'Quesadillas', is: /quesadilla/ },
  { label: 'Tortilla de patata', is: /tortilla (de patata|espanola)|\bpincho de tortilla/ },
  { label: 'Patatas bravas', is: /\bbravas\b/ },
  { label: 'Ensaladilla', is: /ensaladilla/ },
  { label: 'Ensaladas', is: /ensalada/ },
  { label: 'Hummus', is: /hummus|humus/ },
  { label: 'Empanadas', is: /empanada|empanadilla/ },
  { label: 'Gildas', is: /\bgildas?\b/ },
  { label: 'Jamón y cecina', is: /^(jamon|cecina|tabla.* (jamon|embutido))/ },
  { label: 'Pulpo', is: /pulpo/, not: /croquet/ },
  { label: 'Calamares y chipirones', is: /calamar|chipiron|rabas|puntilla/, not: /croquet|arroz|fideua/ },
  { label: 'Gambas y langostinos', is: /^gamb|^(crujiente|tempura)? ?(de )?langostino|camaron|gambas? al ajillo/ },
  { label: 'Vieiras y zamburiñas', is: /^(vieira|zam?[bm]?[ui]rina|zambirina|volandeira)/ },
  { label: 'Mejillones', is: /mejillon/ },
  { label: 'Ostras', is: /\bostras?\b/ },
  { label: 'Chuletón y carnes a la brasa', is: /chuleton|chuleta|entrecot|solomillo|churrasco|\bbife\b|\bpresa\b|picana|secreto/, not: /croquet|arroz/ },
  { label: 'Costillas', is: /costilla/, not: /paella|arroz|bao/ },
  { label: 'Alitas', is: /alitas/ },
  { label: 'Pollo rebozado', is: /karaage|nuggets|pollo (crispy|rebozado|frito)|tiras de pollo/ },
  { label: 'Kebab', is: /kebab|durum|shawarma/ },
];
const matches = (f: (typeof FAMILIES)[number], text: string) => f.is.test(text) && !f.not?.test(text);

export interface Dish { key: string; name: string; score: number; visit: Visit; families: string[] }

/** Los que nadie ha llamado de ninguna manera: «Entrante 1», «Principal de Ana». */
const unnamed = (name: string, people: Set<string>) => !name || /^(entrante|principal|postre) \d+$/.test(name) || (name.startsWith('principal de ') && people.has(name.slice(13)));

const familiesOf = (name: string, category: string, main: boolean) => {
  const own = FAMILIES.filter((f) => matches(f, name)).map((f) => f.label);
  return own.length || !main ? own : FAMILIES.filter((f) => f.of === category).map((f) => f.label);
};

/** Un plato por nombre y restaurante, con la media de todas las veces que se ha pedido. No entra lo que nadie probó. */
export function dishes(data: Pick<GroupData, 'visits' | 'people'>, visits = data.visits): Dish[] {
  const people = new Set(data.people.map((p) => norm(p.name))), m = new Map<string, { plates: { name: string; score: number; visit: Visit }[]; families: Set<string> }>();
  const add = (visit: Visit, plate: Plate, main: boolean) => {
    const name = norm(plate.name), score = plateScore(plate, visit.diners);
    if (score === null || unnamed(name, people)) return;
    const key = `${placeKey(visit)}|${name}`, d = m.get(key) ?? { plates: [], families: new Set<string>() };
    d.plates.push({ name: plate.name.trim(), score, visit });
    for (const f of familiesOf(name, visit.category, main)) d.families.add(f);
    m.set(key, d);
  };
  for (const v of visits) { for (const p of [...v.starters, ...v.desserts]) add(v, p, false); for (const p of v.mains) add(v, p, true); }
  return [...m].map(([key, { plates, families }]) => {
    const last = plates.reduce((a, b) => (b.visit.visitedAt > a.visit.visitedAt ? b : a));
    return { key, name: last.name, visit: last.visit, score: mean(plates.map((p) => p.score))!, families: [...families] };
  }).sort(byScore);
}

/** Familias que se pueden comparar, por estar en dos restaurantes o más. Primero las que están en más. */
export function familiesIn(all: Dish[]) {
  const places = new Map<string, Set<string>>();
  for (const d of all) for (const f of d.families) places.set(f, (places.get(f) ?? new Set()).add(placeKey(d.visit)));
  return [...places].filter(([, p]) => p.size > 1).sort((a, b) => b[1].size - a[1].size || a[0].localeCompare(b[0], 'es')).map(([label]) => label);
}

/** «Hamburguesa» encuentra también «Cheeseburger»: vale el nombre o la familia. */
export function searchDishes(all: Dish[], text: string) {
  const words = norm(text).split(/\s+/).map((w) => ({ w, same: FAMILIES.filter((f) => matches(f, w)).map((f) => f.label) }));
  return all.filter((d) => { const own = norm([d.name, ...d.families].join(' ')); return words.every(({ w, same }) => own.includes(w) || d.families.some((f) => same.includes(f))); });
}

/** Un puesto por restaurante: su mejor plato y, detrás, los demás. */
export function bestByPlace(list: Dish[]) {
  const m = new Map<string, Dish[]>();
  for (const d of list) m.set(placeKey(d.visit), [...(m.get(placeKey(d.visit)) ?? []), d]);
  return [...m.values()].map(([best, ...others]) => ({ best: best!, others }));
}
