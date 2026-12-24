import type { GroupData, Plate, Visit } from '../shared/types.ts';
import { plateScore } from '../shared/scoring.ts';
import { byScore, mean, norm, placeKey } from './lib.ts';

/**
 * Familias para comparar platos parecidos aunque cada uno los escriba a su manera.
 * Lo que es el plato va primero: lo de detrás de «con» o de «salsa» acompaña, y entre dos familias gana la que se nombra antes («Helado de tarta de queso» es un helado).
 * `part`: es un ingrediente y solo cuenta si el plato no es otra cosa («Croqueta de pulpo»). `also`: convive con otra («Arroz al curry»). `whole`: se busca también en el acompañamiento.
 * `not` mira siempre el nombre entero. `of`: tipo de cocina cuyos principales sin otra familia son de esta («La Torre» en una hamburguesería).
 */
interface Family { label: string; is: RegExp; not?: RegExp; of?: string; part?: true; also?: true; whole?: true }
const CARBONARA = 'carbonara|chabonara';
const FISH = 'pescado|cabracho|merluza|bacalao|atun|bonito|salmon|marisco|gambas?|langostinos?|cangrejo|centollo|anchoas?|sardinas?';
const SALTY = new RegExp(`\\b(carnes?|pollo|ternera|cerdo|cordero|pato|jamon|bacon|morcilla|${FISH}|verduras?|puerros?|berenjenas?|setas?|hongos|champinon(es)?|patatas?|papas?|choclo|yuca|calabacin(es)?|espinacas?|esparragos?|alcachofas?|cebollas?|tomates?|pimientos?|brocoli|coliflor|acelgas?|salad[ao]s?|flamb\\w*|azteca|pastor)\\b`);
const FAMILIES: Family[] = [
  { label: 'Hamburguesas', is: /hamburgues|burgu?er|\bsmash\b|🍔/u, of: 'Hamburguesería' },
  { label: 'Pizzas', is: /\bpizz|\bcalzone\b/, not: /a la pizza/, of: 'Pizzería' },
  { label: 'Croquetas', is: /[ck]ro(qu|k)et|cocret/ },
  { label: 'Tarta de queso', is: /\b(tarta|pastel)\b.*\bquesos?\b|cheese ?cake/, not: new RegExp(`${SALTY.source}|\\b(zanahoria|velvet)\\b|(crema|frosting|glaseado|cobertura) de queso`) },
  { label: 'Otras tartas', is: /\btartas?\b|\bpastel(es)?\b|\b(carrot|chocolate|lemon|red velvet) cake\b|\b(lemon|apple|lime|pecan|pumpkin|banoffee) pie\b/, not: new RegExp(`${SALTY.source}|\\b(tarta|pastel)\\b((?! con |zanahoria|velvet|(crema|frosting|glaseado|cobertura) de queso).)*\\bquesos?\\b|cheese ?cake`) },
  { label: 'Tiramisú', is: /tirami/, not: /^helado|mochi/, also: true },
  { label: 'Torrija', is: /torrija/ },
  { label: 'Crema catalana', is: /(crema|creme) (catalana|brulee)/ },
  { label: 'Brownie y coulant', is: /brownie|coulant|^fondant|chocolate fondant|volcan de chocolate/, not: /^fondant de (patata|papa|cebolla|verdura)/ },
  { label: 'Helados', is: /^helados?\b|\b(bola|bolita|copa|tarrina|cucurucho|surtido|degustacion|seleccion)s? de helados?|gelato|sorbete/ },
  { label: 'Mochis', is: /mochi/ },
  { label: 'Flan', is: /\bflan(es)?\b/ },
  { label: 'Carbonara', is: new RegExp(CARBONARA), whole: true },
  { label: 'Pasta', is: new RegExp(`\\bpasta\\b|e?spar?gh?u?ett?i|tag?liatel|raviol|tortell?i|tortello|tagliolin|trofie|sorrentino|mezzelun|\\bziti\\b|tonn?arell|rigat|macarrones|mac cheese|mac and cheese|lasa[gn]|gnocch|\\bnoquis?\\b|fett?ucc?in|linguin|\\bpenne\\b|can+el+on|papp?ardel|bucatt?in|cacio e pepe|orecc?h?iet|fusill?i|tallarin|farfall|paccheri|cavatell|conchiglie|vermicell|capp?elletti|agnolotti|amatriciana|puttanesca|${CARBONARA}`),
    not: new RegExp(`\\bpasta (de )?(te|almendras?|pistacho|filo|phyllo|brick|hojaldre|kataifi|curry|miso|sesamo|aceitunas?|azucar)\\b|(patatas?|papas?|pollo|huevos?) (a la )?(${CARBONARA})`) },
  { label: 'Arroces', is: /\barroz|\barroces|\barros\b|rossejat|paella|fideua|riss?ott?o/, not: /(con|amb) (leche|llet)(?! de coco)|\b(fideos?|tallarines|noodles|papel|pastel|pan|vinagre|crujiente|galletas?) de arroz/ },
  { label: 'Ramen', is: /\bramen\b/ },
  { label: 'Pad thai', is: /\bph?a[dt] ?thai/ },
  { label: 'Curry', is: /\bcurry/, not: /hamburgues|burger|croquet|pizz|empanad|gyoz/, also: true, whole: true },
  { label: 'Sushi', is: /sushi|nigu?iri|makis?\b|sashimi|gunkan|\b(california|dragon|rainbow) rolls?\b/ },
  { label: 'Gyozas y dumplings', is: /g[yi]oza|dumpling|\bdim ?sum|w[oa]nt[oau]n|xiao ?long ?bao/ },
  { label: 'Baos', is: /\bbaos?\b/ },
  { label: 'Tacos', is: /\btacos?\b/, not: / en tacos\b/ },
  { label: 'Nachos', is: /nacho/, whole: true },
  { label: 'Quesadillas', is: /quesadilla/ },
  { label: 'Tortilla de patata', is: /tortilla (de )?(patata|papa)s?\b|tortilla (\w+ )?espanola|\b(pincho|pintxo) de tortilla\b|(^|\bde )tortilla( (de betanzos|vaga|casera|jugosa|clasica|tradicional|paisana|poco hecha|(sin|y) cebolla))*$/, not: /tortilla (francesa|de (?!la |patata|papa|betanzos))/ },
  { label: 'Patatas bravas', is: /(^|\bde )(patatas?|papas?)\b.*\bbravas?\b|\bbravas\b/, not: /\b(alitas|gambas|langostinos|croquetas|mejillones|pollo|albondigas)\b.*\bbrava|(?<!^(patatas|papas)) con (\w+ )*bravas?\b/, whole: true },
  { label: 'Ensaladilla', is: /ensaladilla/ },
  { label: 'Ensaladas', is: /ensalada/, also: true },
  { label: 'Hummus', is: /humm?us/ },
  // «Merluza empanada» no es una empanada: el nombre va delante o detrás de «de».
  { label: 'Empanadas', is: /(^|\bde )(gran |autentica )?empanadas?\b|empanadilla/ },
  { label: 'Gildas', is: /\bgildas?\b/ },
  { label: 'Jamón y cecina', is: /^(jamon(es)?\b|cecina|tabla.* (jamon|embutido|iberico))/, part: true },
  { label: 'Pulpo', is: /pulpo|pulpito/, part: true },
  { label: 'Calamares y chipirones', is: /calamar|chipiron|\brabas\b|puntill(a|ita)s?\b|chopito/, not: /huevos?\b.*puntilla|tinta de calamar/, part: true },
  { label: 'Gambas y langostinos', is: /^gamb|^((crujientes?|tempura|brochetas?) )?(de )?(gamba|langostino)|camaron|gambas? al ajillo/, part: true },
  { label: 'Vieiras y zamburiñas', is: /^(vieira|zam?[bm]?[ui]rina|zambirina|volandeira)/, part: true },
  { label: 'Mejillones', is: /mejillon/, part: true },
  { label: 'Ostras', is: /\bostras?\b/, not: /\b(setas?|hongos?) (de )?ostra/, part: true },
  { label: 'Chuletón y carnes a la brasa', is: /chulet|txulet|entrecot|solomillo|churrasco|\bbife\b|\bpresa\b|picana|\bsecretos?\b|tomahawk|\bribeye\b|\bentrana\b/, not: new RegExp(`(tartar|carpaccio) de |(solomillo|chuleton|chuleta|entrecot) de (${FISH}|tomate|coliflor)\\b|(postre|ingrediente|receta) secret`), part: true },
  { label: 'Costillas', is: /costilla|\bribs\b/, part: true },
  { label: 'Alitas', is: /alitas/, part: true },
  { label: 'Pollo rebozado', is: /karaage|nuggets|pollo (crispy|crujiente|rebozado|frito)|(tiras|fingers) de pollo/, part: true },
  { label: 'Kebab', is: /keba[bp]|durum|sh?awarma|\bdoner\b/ },
];

/** Sin tildes, mayúsculas ni signos, y sin lo que va delante del plato: «Media ración de…». */
const LEAD = /^((1 2|\d+|x\d+|el|las?|los|una?s?|dos|tres|cuatro|media|medio|mini|nuestr[oa]s?|racion(es)?|tapas?|plato|trio|cazuela|cazuelita) (de )?)+(?=\S)/;
const clean = (s: string) => norm(s).replace(/[^\p{L}\p{N}🍔]+/gu, ' ').trim().replace(LEAD, '');
const head = (text: string) => text.split(/ (?:con|amb|with|sobre) |(?<=\S) (?:en |a la )?salsa /)[0]!;
const at = (f: Family, text: string, main = head(text)) => (f.not?.test(text) ? -1 : (f.whole ? text : main).search(f.is));

function familiesOf(name: string, category = '', main = false) {
  const text = clean(name), found = FAMILIES.map((f) => ({ f, i: at(f, text) })).filter((x) => x.i >= 0);
  const kinds = found.filter((x) => !x.f.part && x.f.label !== 'Carbonara'), first = Math.min(...kinds.filter((x) => !x.f.also).map((x) => x.i));
  const own = kinds.filter((x) => x.f.also || x.i === first).map((x) => x.f.label);
  // Con una ensalada o un curry se conserva el ingrediente: «Ensalada de pulpo».
  if (first === Infinity) own.push(...found.filter((x) => x.f.part).map((x) => x.f.label));
  if (own.includes('Pasta') && found.some((x) => x.f.label === 'Carbonara')) own.unshift('Carbonara');
  return own.length || !main ? own : FAMILIES.filter((f) => f.of === category).map((f) => f.label);
}
/** Todas las familias que se nombran, aunque sea de acompañamiento: «Brownie con helado» sale al buscar helados. */
const mentions = (name: string) => clean(name).split(/ (?:con|amb|with|sobre|y) /).flatMap((part) => FAMILIES.filter((f) => at(f, part, head(part)) >= 0 && !f.not?.test(clean(name)) && !part.startsWith('salsa ')).map((f) => f.label));

export interface Dish { key: string; name: string; score: number; visit: Visit; families: string[]; /** Visitas de las que es la media. */ visits: number }

/** Los que nadie ha llamado de ninguna manera: «Entrante 1», «Principal de Ana». Este último, siempre: a esa persona se le puede haber cambiado el nombre. */
const unnamed = (name: string) => !name || /^((entrante|principal|postre) \d+|principal de\b.*)$/.test(name);

/** Un plato por nombre y restaurante, con la media de todas las veces que se ha pedido. No entra lo que nadie probó. */
export function dishes({ visits }: Pick<GroupData, 'visits'>): Dish[] {
  const m = new Map<string, { plates: { name: string; score: number; visit: Visit }[]; families: Set<string> }>();
  const add = (visit: Visit, plate: Plate, main: boolean) => {
    const name = norm(plate.name).replace(/\s+/g, ' '), score = plateScore(plate, visit.diners);
    if (score === null || unnamed(name)) return;
    const key = `${placeKey(visit)}|${name}`, d = m.get(key) ?? { plates: [], families: new Set<string>() };
    d.plates.push({ name: plate.name.trim(), score, visit });
    for (const f of familiesOf(name, visit.category, main)) d.families.add(f);
    m.set(key, d);
  };
  for (const v of visits) { for (const p of [...v.starters, ...v.desserts]) add(v, p, false); for (const p of v.mains) add(v, p, true); }
  return [...m].map(([key, { plates, families }]) => {
    const last = plates.reduce((a, b) => (b.visit.visitedAt > a.visit.visitedAt ? b : a));
    return { key, name: last.name, visit: last.visit, score: mean(plates.map((p) => p.score))!, families: [...families], visits: new Set(plates.map((p) => p.visit)).size };
  }).sort(byScore);
}

/** Familias que se pueden comparar, por estar en dos restaurantes o más. Primero las que están en más. */
export function familiesIn(all: Dish[]) {
  const places = new Map<string, Set<string>>();
  for (const d of all) for (const f of d.families) places.set(f, (places.get(f) ?? new Set()).add(placeKey(d.visit)));
  return [...places].filter(([, p]) => p.size > 1).sort((a, b) => b[1].size - a[1].size || a[0].localeCompare(b[0], 'es')).map(([label]) => label);
}

/** Lo que nombra una familia entera. Lo más concreto («paella», «solomillo») no está: se busca tal cual. */
const TERMS: [RegExp, ...string[]][] = [
  [/\b(tartas?|pastel(es)?) (de )?quesos?\b|\bcheese ?cakes?\b/, 'Tarta de queso'],
  [/\btartas?\b|\bpastel(es)?\b/, 'Otras tartas', 'Tarta de queso'],
  [/\btortillas? (de )?(patata|papa)s?\b|\btortillas? espanolas?\b/, 'Tortilla de patata'],
  [/\b(patatas?|papas?) (a la )?bravas?\b|\bbravas\b/, 'Patatas bravas'],
  [/\b(crema|creme) (catalana|brulee)\b/, 'Crema catalana'],
  [/\b(hamburguesas?|burgu?ers?)\b|🍔/u, 'Hamburguesas'], [/\bpizzas?\b/, 'Pizzas'], [/\bcroquetas?\b/, 'Croquetas'], [/\btiramisus?\b/, 'Tiramisú'], [/\bhelados?\b/, 'Helados'], [/\bcarbonaras?\b/, 'Carbonara'],
  [/\bpastas?\b/, 'Pasta'], [/\barro(z|ces)\b/, 'Arroces'], [/\bph?ad ?thai\b/, 'Pad thai'], [/\bcurr(y|is|ys)\b/, 'Curry'], [/\bsushi\b/, 'Sushi'], [/\bdumplings?\b/, 'Gyozas y dumplings'], [/\bhummus\b/, 'Hummus'],
  [/\bempanadas?\b/, 'Empanadas'], [/\bpulpos?\b/, 'Pulpo'], [/\bmejillon(es)?\b/, 'Mejillones'], [/\bostras?\b/, 'Ostras'], [/\bcostillas?\b/, 'Costillas'], [/\bkebabs?\b/, 'Kebab'],
];
const EMPTY = new Set('a al con da de del di e el en la las los o por su un una unas unos y'.split(' '));
/** Una misma forma para singular y plural, y para las grafías más corrientes. */
const stem = (w: string) => {
  const x = w.replace(/^e?spar?gh?u?ett?i/, 'espagueti').replace(/^txul/, 'chul').replace(/^nigu/, 'nig').replace(/^papp/, 'pap').replace(/makis?$/, 'maki');
  return x.length > 3 ? x.replace(/s$/, '').replace(/(?<=...)e$/, '').replace(/c$/, 'z') : x;
};
const words = (text: string) => text.split(' ').filter((w) => w && !EMPTY.has(w)).map(stem);

/** «Hamburguesa» encuentra también «Cheeseburger», porque nombra la familia; «carbonara» no trae las demás pastas. */
export function searchDishes(all: Dish[], query: string) {
  const text = clean(query), kind = familiesOf(query), open: [RegExp, string[]][] = [];
  // Una frase como «arroz con leche» o «merluza empanada» no es de la familia que parece nombrar: se busca lo escrito.
  const rest = TERMS.reduce((t, [term, ...labels]) => (labels.some((l) => kind.includes(l)) && term.test(t) ? (open.push([term, labels]), t.replace(term, ' ')) : t), text);
  const list = all.map((d) => { const w = words(clean(d.name)); return { d, text: clean(d.name), w: [...w, ...w.filter((x) => x.length > 4 && x.endsWith('maki')).map(() => 'maki')], named: mentions(d.name) }; });
  const find = (ws: string[], ok: (x: (typeof list)[number]) => boolean) => {
    // Una palabra a medio escribir vale por las que empiezan así, pero solo si nadie la usa entera: «jamón» no es «jamoncitos».
    const tests = ws.map((q) => (list.some((x) => x.w.includes(q)) ? (x: string) => x === q : (x: string) => x.startsWith(q)));
    return list.filter((x) => ok(x) && tests.every((t) => x.w.some(t))).map((x) => x.d);
  };
  const literal = words(text), hits = open.length ? find(words(rest), (x) => open.every(([term, labels]) => labels.some((l) => x.d.families.includes(l) || (term.test(x.text) && x.named.includes(l))))) : [];
  return hits.length || !text ? hits : find(literal.length ? literal : [text], () => true);
}

/** Un puesto por restaurante: su mejor plato y, detrás, los demás. */
export function bestByPlace(list: Dish[]) {
  const m = new Map<string, Dish[]>();
  for (const d of list) m.set(placeKey(d.visit), [...(m.get(placeKey(d.visit)) ?? []), d]);
  return [...m.values()].map(([best, ...others]) => ({ best: best!, others }));
}
