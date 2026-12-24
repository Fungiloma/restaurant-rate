import type { GroupData, Plate, Visit } from '../shared/types.ts';
import { plateScore } from '../shared/scoring.ts';
import { byScore, mean, norm, placeKey } from './lib.ts';

/**
 * Familias para comparar platos parecidos aunque cada uno los escriba a su manera.
 * La decide el núcleo del plato, que es cómo empieza el nombre sin lo de `LEAD`: lo que va detrás («rellenos de arroz», «con nachos») no cuenta.
 * Vale la primera que encaje. En la duda, ninguna: que falte un plato confunde menos que verlo donde no es.
 */
const SALTY = 'puerros?|cebollas?|cebolletas?|calabacin(es)?|espinacas?|setas?|hongos|boletus|champinon(es)?|verduras?|berenjenas?|alcachofas?|esparragos?|tomates?|pimientos?|patatas?(?! dulce)|brocoli|coliflor|acelgas?|ajos?|atun|bonito|bacalao|salmon|merluza|pescado|cabracho|mariscos?|gambas?|cangrejo|centollo|txangurro|anchoas?|sardinas?|pollo|carnes?|jamon|bacon|morcilla|chorizo|sobrasada|foie|pisto|escalivada|tortillas?';
/** Una tarta es dulce salvo que diga «salada» o de qué es: «de puerros», «de queso y cebolla». Lo de detrás de «con» acompaña. */
const SWEET = `(?!.*(?<!mantequilla |galleta |almendra |avellana )salada\\b| (flambee?|azteca|alsaciana)\\b| ((?!con )\\w+ ){1,6}(${SALTY})\\b)`;
const FISH = 'atun|bonito|salmon|merluza|bacalao|pescado|rape';
const FAMILIES: [label: string, core: RegExp][] = [
  // En inglés el núcleo va detrás: «Bacon cheeseburger».
  ['Hamburguesas', /^(hamburgues|smash\b|((?!(de|del|con|y|al?|en|para|salsa|pan|patatas?|menu|ensalada|pizza|nachos|tacos?|croquetas?|sandwich|bocad\w+|bocata|bowl|wrap)\b)\w+ ){0,3}\w*burgu?ers?\b)|🍔/u],
  ['Pizzas', /^(pizz(a|eta|ita)s?|calzones?)\b/],
  ['Croquetas', /^([ck]ro(qu|k)et|cocret)/],
  ['Tarta de queso', new RegExp(`^((tart(a|ita)|pastel)${SWEET} (((?!de |con )\\w+ ){0,2}de ((dos|tres|cuatro|\\d+|crema de) )?)?quesos?|((new york|basque|burnt|oreo|lotus|chocolate) )?cheese ?cakes?)\\b`)],
  ['Otras tartas', new RegExp(`^(tart(a|e|ita)s?\\b${SWEET}|(carrot|chocolate|lemon|red velvet) cake|((key )?lime|lemon|apple|pecan|pumpkin|banoffee|cherry) pie|red velvet|pastel(es)?${SWEET} (de )?((dos|tres|mousse de) )?(chocolates?|nata|crema( pastelera|$)|vasco|belem|manzana|zanahoria|limon|naranja|fresas?|coco|cafe|almendras?|nueces|avellanas?|yogur|galletas?|leches|cumpleanos))\\b`)],
  ['Tiramisú', /^tirami/], ['Torrija', /^torrija/], ['Crema catalana', /^crem[ae] (catalana|brulee)/],
  ['Brownie y coulant', /^((chocolate )?(brownie|coulant)|volcan de chocolate|(chocolate )?fondant( de (chocolate|pistacho|avellana|turron)| con|$))/],
  ['Helados', /^((copas? de )?helados?|gelatos?|sorbetes?)\b/], ['Mochis', /^mochis?\b/], ['Flan', new RegExp(`^flan(es)?\\b(?! de (${SALTY})\\b)`)],
  // Antes que las empanadas y la pasta.
  ['Gyozas y dumplings', /^(((pork|crispy|fried) )?(g[yi]oza|dumpling|w[oa]nt[oau]n)|dim ?sum|xiao ?long ?bao|s(iu|hu|hao) ?mai|ha ?kao|jiaozi|(empanadill|raviol)\w* (chin|japones))/],
  ['Pad thai', /^((fideos|tallarines|noodles) )?ph?a[dt] ?thai/],
  ['Pasta', /^(pasta\b(?! (de )?(te|almendras?|pistacho|filo|phyllo|brick|hojaldre|kataifi|curry|miso|sesamo|aceitunas?|azucar|choux|brisa|quebrada)\b)|carbonara|chabonara|amatriciana|puttanesca|e?spar?gh?u?ett?i|tag?liatel|raviol|tortell?[io]|tagliolin|trofie|sorrentino|mezzelun|ziti\b|tonn?arell|rig[ao]t+on|rigat|macarron|maccheron|mac (and )?cheese|lasa[gn]|gnocch|noquis?\b|fett?ucc?in|linguin|penne\b|can+el+on|papp?ardel|bucatt?in|cacio e pepe|orecc?h?iet|fusill?i|tallarin|farfall|paccheri|cavatell|conchiglie|vermicell|capp?elletti|agnolotti|casarecc|garganell|strozzapret)/],
  ['Arroces', /^(arro(z|s|ces)\b(?! (con|amb) (leche|llet)\b(?! de coco))|rossejat|paellas?\b|fideua|riss?ott?o)/],
  ['Ramen', /^((sopa (de )?)?ramen|(tonkotsu|shoyu|shio|miso|spicy|tantanmen) ramen|tantanmen)\b/],
  ['Sushi', /^(sushi|nigu?iri|(california )?(?!haru)\w*makis?\b|sashimi|gunkan|chirashi|(california|dragon|rainbow|philadelphia|(spicy )?tuna) rolls?\b)/],
  ['Baos', /^(pan )?baos?\b/],
  // Un «taco de bacalao» en singular puede ser un trozo.
  ['Tacos', new RegExp(`^(tacos\\b(?! de (jamon|queso)\\b)|taco\\b(?! de (${FISH.replace('pescado|', '')}|jamon|queso|foie)\\b))`)],
  ['Nachos', /^nachos?\b/], ['Quesadillas', /^quesadilla/],
  ['Tortilla de patata', /^tortillas? ?((de )?patatas?\b|(\w+ )?espanola|((de betanzos|vaga|casera|jugosa|clasica|tradicional|paisana|poco hecha|trufada) ?)*((con|sin|y) (cebolla|trufa|callos|chorizo|pimientos|alioli)\b|$))/],
  ['Patatas bravas', /^(patatas? (\w+ ){0,2}bravas?|bravas)\b/],
  ['Ensaladilla', /^ensalad(ill)?a rusa|^ensaladilla/], ['Ensaladas', /^(ensaladas?\b(?! de frutas?\b)|(caesar|cesar) salad)/], ['Hummus', /^humm?us/], ['Empanadas', /^empanad(a|illa)s?\b/], ['Gildas', /^gildas?\b/],
  ['Jamón y cecina', /^(jamon(es)?\b(?! (asado|cocido|dulce|york|de (york|pato|pavo|pollo)))|cecina|tabla (\w+ ){0,2}(jamon|cecina|embutido|iberico))/],
  ['Pulpo', /^pulp(o|ito)s?\b/], ['Calamares y chipirones', /^(calamar|chipiron|rabas\b|puntill(a|ita)s\b|chopitos?\b)/], ['Gambas y langostinos', /^(gamb(as?|on|ones|itas)|langostinos?)\b/],
  ['Vieiras y zamburiñas', /^(vieira|zam?[bm]?[ui]rina|zambirina|volandeira)/], ['Mejillones', /^(mejillon|tigres\b)/], ['Ostras', /^ostras?\b/],
  ['Chuletón y carnes a la brasa', new RegExp(`^(chulet|txulet|entrecot|solomill(o|ito)|churrasco\\b|bife\\b|pican(a|ha)\\b|(presa|secretos?|pluma)\\b(?! de (?!cerdo|iberic|angus|ternera|vaca|buey|wagyu))|tomahawk|rib ?eye|entranas?\\b|lomo (alto|bajo)\\b|asado de tira|t ?bone)(?!\\w* de (${FISH}|pollo|pavo|tomate|coliflor)\\b)`)],
  ['Costillas', /^(costilla|((bbq|baby back|pork|spare) )?ribs\b)/], ['Alitas', /^(alitas|((chicken|buffalo|bbq|hot) )?wings\b)/],
  ['Pollo rebozado', /^(((tori|chicken) (no )?)?karaage|(chicken )?nuggets( de pollo| con|$)|pollo (crispy|crujiente|rebozado|frito|karaage)|(tiras|fingers|lagrimas)( crujientes)? de pollo)/],
  ['Kebab', /^((iskender|adana|shish|doner|plato|rollo|pollo|ternera) )?(keba[bp]|durum|sh?awarma|doner)/],
];
/** Lo que está hecho al curry lo dice antes de cualquier «con»: «Nuggets con salsa curry» no. */
const CURRY = /^(((pollo|chicken|pechuga|pavo|pato|cordero|ternera|cerdo|carne|albondigas|gambas?|langostinos?|mejillones|calamares|pescado|merluza|rape|salmon|bacalao|verduras?|garbanzos|lentejas|tofu|berenjenas?|arroz|ramen|pad ?thai|udon|fideos|noodles|tallarines)( (?!con |y |salsa |mayonesa |pasta )\w+){0,3}? )?((al|con|de|en|en salsa|en salsa de) )?(curry\b(?! wurst)|tikka masala|korma\b|vindaloo|rogan josh)|((red|green|yellow|thai|katsu) )curry\b|butter chicken)/;
/** En una hamburguesería o una pizzería, un principal sin familia es una hamburguesa o una pizza («La Torre»), salvo lo que claramente es otra cosa. */
const HOUSE: Record<string, string> = { Hamburguesería: 'Hamburguesas', Pizzería: 'Pizzas' };
const OTHER = /^(tartas?|tartar|steak|pastel(es)?|pasta|quiche|pan|patatas?|salsa|sopa|crema|caldo|menu|perrito|hot dog|sandwich|bikini|bocadillo|bocata|wrap|burrito|fajitas?|huevos?|tortill\w+|carpaccio|ceviche|tataki|poke|merluza|bacalao|lubina|dorada|pechuga|milanesa|escalope|scalopp\w+|cachopo|albondigas|lomo|codillo|carrillera|rabo|salchichas?|choripan|chistorra|provol(one|eta)|burrata con|queso (frito|fundido)|focaccia|bruschetta|antipast\w+|tequenos|guacamole|aros|brochetas?|tempura|wok|plato combinado|fries|fingers|nuggets|verduras|parrillada|tabla|falafel|panini|arroz|postre|fruta|cafe|mousse|natillas|yogur|gofres?|crepes?|tortitas|batido)\b|\b(a la (plancha|brasa|parrilla)|al vapor|asad[oa]s?|estofad[oa]s?|empanad[oa]s?)\b/;

/** Cantidades, artículos y presentaciones que van delante sin cambiar lo que es: «Media ración de…», «Brocheta de…». */
const LEAD = /^(((el|las?|los|un|una?s?|1 2|x?\d+|dos|tres|cuatro|mini|gran|mis?|nuestr[oa]s?|autentic[oa]s?|famos[oa]s?|doble|triple)|(medi[oa]|racion(es)?|porcion|trozo|tapas?|platos?|trio|duo|surtido|seleccion|degustacion|variado|combinado|bandeja|barco|cazuel(it)?a|wok|pin(ch|tx)os?|bol(it)?as?|tarrinas?|cucuruchos?|vasitos?|patas?|tentaculos?|colas?|anillas|aros|virutas)( de)?|(crujientes?|tempura|brochetas?)( de)?(?! (arroz|jamon|queso|pasta)\b)) )+(?=\S)/;
/** Sin tildes, mayúsculas ni signos. Cada emoji es una palabra. */
const clean = (s: string) => norm(s).replace(/\p{So}/gu, ' $& ').replace(/[^\p{L}\p{N}\p{So}]+/gu, ' ').trim();
const core = (text: string) => text.replace(/(?!🍔)\p{So}/gu, ' ').replace(/\bpapa(?=s?\b)/g, 'patata').replace(/ +/g, ' ').trim().replace(LEAD, '');

function familiesOf(name: string, category = '', main = false) {
  const text = core(clean(name)), kind = FAMILIES.find(([, is]) => is.test(text))?.[0], curry = CURRY.test(text);
  // Una carbonara es también pasta, y un arroz al curry, las dos cosas.
  if (kind || curry) return [kind === 'Pasta' && /carbonara|chabonara/.test(text) && 'Carbonara', kind, curry && 'Curry'].filter((x) => !!x) as string[];
  return main && HOUSE[category] && !OTHER.test(text) && !OTHER.test(clean(name)) ? [HOUSE[category]] : [];
}

export interface Dish { key: string; name: string; score: number; visit: Visit; families: string[]; /** Visitas de las que es la media. */ visits: number }

/** Los que nadie ha llamado de ninguna manera: «Entrante 1», «Principal de Ana». Este último, siempre: a esa persona se le puede haber cambiado el nombre. */
const unnamed = (name: string) => !name || /^((entrante|principal|postre) \d+|principal de\b.*)$/.test(name);

/** Un plato por nombre y restaurante, con la media de todas las veces que se ha pedido. No entra lo que nadie probó. */
export function dishes({ visits }: Pick<GroupData, 'visits'>): Dish[] {
  const m = new Map<string, { plates: { name: string; score: number; visit: Visit }[]; families: Set<string> }>();
  const add = (visit: Visit, plate: Plate, main: boolean) => {
    const name = norm(plate.name), score = plateScore(plate, visit.diners);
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

const EMPTY = 'a al con da de del di e el en la las los o por su un una unas unos y'.split(' ');
/** Una misma forma para singular y plural, y para las grafías más corrientes. */
const stem = (w: string) => {
  const x = w.replace(/^e?spar?gh?u?ett?i/, 'espagueti').replace(/^txul/, 'chul').replace(/^nigu/, 'nig').replace(/^papp/, 'pap').replace(/^papas?$/, 'patata').replace(/^burgu/, 'burg').replace(/^pha[dt]$/, 'pad').replace(/makis?$/, 'maki');
  return x.length > 3 ? x.replace(/s$/, '').replace(/(?<=...)e$/, '').replace(/c$/, 'z') : x;
};
/** Las palabras que dicen algo; si no hay ninguna, todas. */
const words = (text: string) => { const all = text.split(' ').filter(Boolean), full = all.filter((w) => !EMPTY.includes(w)); return full.length ? full : all; };
const phrase = (ws: string[]) => ` ${ws.map(stem).join(' ')} `;

/** Lo que nombra una familia entera: su propio nombre, si es uno solo, y estos otros. Lo más concreto («paella», «solomillo») no está: se busca tal cual. */
const NAMES = [...[...FAMILIES.map(([label]) => label), 'Carbonara', 'Curry'].filter((l) => !l.includes(' y ')).map((l) => [l, l]),
  ['burger', 'Hamburguesas'], ['🍔', 'Hamburguesas'], ['cheesecake', 'Tarta de queso'], ['tarta', 'Otras tartas', 'Tarta de queso'], ['pastel', 'Otras tartas', 'Tarta de queso'], ['tortilla española', 'Tortilla de patata'], ['bravas', 'Patatas bravas'], ['dumplings', 'Gyozas y dumplings']].map(([name, ...labels]) => ({ name: phrase(words(clean(name!))), labels }));

/**
 * «Hamburguesa» encuentra también «Cheeseburger», porque nombra la familia; «carbonara» no trae las demás pastas.
 * Una palabra a medio escribir vale por las que empiezan así. `hits` es lo que se busca y `also`, lo que solo lo lleva escrito («Arroz con leche»): cada lista va por nota.
 */
export function searchDishes(all: Dish[], query: string): { hits: Dish[]; also: Dish[] } {
  const list = all.map((d) => { const text = clean(d.name), raw = text.split(' '); return { d, text: ` ${text}`, said: phrase(words(text)), raw, stems: raw.map(stem) }; });
  const find = (text: string) => {
    const asked = words(text), family = NAMES.find(({ name }) => phrase(words(core(text))).startsWith(name));
    const rest = asked.filter((q) => !family?.name.includes(` ${stem(q)} `) && !(family && EMPTY.includes(q)));
    const ranked = list.map(({ d, text: name, said, raw, stems }) => {
      const whole = (q: string) => { const x = stem(q); return stems.some((w) => w === x || (x === 'maki' && w.endsWith(x))); };
      const begun = (q: string) => whole(q) || raw.some((w, i) => w.startsWith(q) || stems[i]!.startsWith(q));
      const of = family?.labels.some((l) => d.families.includes(l)), written = name.includes(` ${text}`), all = asked.every(begun);
      // Con la familia abierta, lo de fuera tiene que llevarlo escrito seguido: «Tarta de zanahoria con crema de queso» no es «tarta de queso».
      const order = [of && rest.every(whole), family ? said.includes(phrase(asked)) : asked.every(whole), of && rest.every(begun), written || (!family && all), all];
      return { d, at: order.indexOf(true) };
    }).filter((x) => x.at >= 0), best = Math.min(...ranked.map((x) => x.at));
    return { hits: ranked.filter((x) => x.at === best).map((x) => x.d), also: ranked.filter((x) => x.at > best && x.at < 4).map((x) => x.d) };
  };
  const text = clean(query), cut = text.lastIndexOf(' ');
  // Sin resultados se prueba sin cantidades («ración de croquetas») y sin el «de» a medio escribir («pizza d»).
  const tries = [text, core(text), ...(EMPTY.some((w) => w.startsWith(text.slice(cut + 1))) ? [text.slice(0, Math.max(0, cut))] : [])];
  for (const t of tries) { const found = t ? find(t) : null; if (found?.hits.length) return found; }
  return { hits: [], also: [] };
}

/** Un puesto por restaurante: su mejor plato y, detrás, los demás. */
export function bestByPlace(list: Dish[]) {
  const m = new Map<string, Dish[]>();
  for (const d of list) m.set(placeKey(d.visit), [...(m.get(placeKey(d.visit)) ?? []), d]);
  return [...m.values()].map(([best, ...others]) => ({ best: best!, others }));
}
