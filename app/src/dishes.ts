import type { GroupData, Plate, Visit } from '../shared/types.ts';
import { plateScore } from '../shared/scoring.ts';
import { byScore, mean, norm, placeKey } from './lib.ts';

/**
 * Familias para comparar platos parecidos aunque cada uno los escriba a su manera.
 * La decide el núcleo del plato, que es cómo empieza el nombre sin lo de `LEAD`: lo que va detrás («rellenos de arroz», «con nachos») no cuenta.
 * El tercer dato es lo que convierte ese núcleo en otra cosa («Tarta de puerros», «Costillas de maíz»). En la duda, ninguna: que falte un plato confunde menos que verlo donde no es.
 */
const any = (...words: string[]) => `\\b(${words.join('|')})\\b`;
const FISH = 'atun|bonito|ventresca|salmon|trucha|merluza|pescadilla|bacalao|pescados?|rape|lubina|dorada|corvina|rodaballo|lenguado|mero|cazon|raya|caballa|sardinas?|anchoas?|boqueron(es)?|anguila|angulas?|gulas?|pez|emperador|marrajo|cabracho|krabarroka|mojama|huevas|caviar|mar|marinera?';
const SEAFOOD = 'mariscos?|pulp(o|itos?)|sepia|chocos?|calamar(es)?|chipiron(es)?|gamb(as?|on|ones)|langostin\\w+|langosta|bogavante|cigalas?|carabineros?|camaron(es)?|cangrejo|centoll[oa]|txangurro|erizos?|mejillon(es)?|almejas?|berberechos?|navajas|vieiras?|zamburinas?|ostras?';
const MEAT = 'carnes?|pollo|pavo|pato|conejo|perdiz|codorniz|ternera|cerdo|cochinillo|cochinita|cordero|jabali|ciervo|rabo|carrilleras?|costillas?|secreto|callos|oreja|manitas|mollejas|higado|foie|pates?|jamon|iberic\\w+|cecina|lacon|bacon|panceta|tocino(?! de cielo)|morcilla|chorizo|sobrasada|butifarra|salchich\\w+|chistorra|longaniza|embutidos?|mortadela|salami|pepperoni';
const VEGETABLES = 'verduras?|vegetal(es)?|huerta|puerros?|cebollas?|cebolletas?|calabacin(es)?|espinacas?|acelgas?|setas?|hongos|boletus|champinon(es)?|berenjenas?|alcachofas?|esparragos?|trigueros|tomates?|pimientos?|patatas?(?! dulce)|brocoli|coliflor|col(es)?|repollo|lombarda|kale|rucula|endivias?|lechuga|mazorcas?|apio|hinojo|nabos?|pepinos?|ajos?|guisantes|habas|habitas|judias|alubias|lentejas|garbanzos|maiz|choclo|elote|aceitunas?|olivas|algas?|pisto|escalivada|pesto|mostaza|gazpacho|salmorejo';
/** Un dulce lo es salvo que diga «salado» o de qué es: «de puerros», «de queso y cebolla». Lo de detrás de «con» acompaña. */
const SAVOURY = new RegExp(`^((?! con ).)*${any(FISH, SEAFOOD, MEAT, VEGETABLES, 'campera', 'tortillas?')}|\\bsalad[ao]s?\\b| (flambee?|azteca|alsaciana)\\b`);
/** Y lo salado, salvo que sea un postre: «Croquetas de chocolate», «Gyozas de manzana». */
const DESSERT = /\b(nutella|nocilla|oreo|kinder|lotus|leche condensada|dulce de leche|crema (pastelera|catalana)|helad[oa]s?|chuches|golosinas|gominolas?)\b|^\S+( \S+)? dulces?\b|^\S+( \S+)? (de|con) chocolate\b/;
const FRUIT = /^\S+( rellen[oa]s?)? de (arroz con leche|torrija|tarta|tiramisu|brownie|cabello de angel|platano|manzana|pina|fresas?|frutas?|frutos rojos|frambuesas?|cerezas?|mango|membrillo|pistacho|caramelo|vainilla|turron|nata|leche|crema$)\b/;
/** Lo que imita a una carne o a un marisco. */
const FAKE = `vegan[oa]s?|vegetarian[oa]s?|vegetal(es)?|heura|soja|tofu|seitan|((de|del|de la) (campo|tierra|monte|${VEGETABLES}))`;
const fake = (...more: string[]) => new RegExp(`^((?! con ).)*${any(FAKE, ...more)}|^\\S+ y verduras?\\b`);
const MEXICAN = /\b(mexican[oa]s?|tex mex|baja|ensenada|pastor|pibil|cochinita|carnitas?|birria|quesabirria|barbacoa|suadero|tinga|asada|adobad[ao]|achiote|arrachera|chipotle|jalapenos?|habanero|guacamole|pico de gallo|mole|huitlacoche|nopal(es)?|chicharron|maiz|crema agria|gobernador|dorad[oa]s|totopos)\b/;
const ASIAN = ['China', 'Japonesa', 'Tailandesa', 'Sushi'];
const CHEESES = 'quesos?|idiazabal|cabrales|payoyo|manchego|roquefort|gorgonzola|brie|camembert|comte|parmesano|mascarpone|philadelphia';

type Not = RegExp | ((text: string, category: string) => boolean);
/** El cuarto, `sweet`: es un postre y se mira con SAVOURY. */
const FAMILIES: [label: string, core: RegExp, not?: Not, sweet?: true][] = [
  // En inglés el núcleo va detrás: «Bacon cheeseburger».
  ['Hamburguesas', /^(hamburgues|smash\b|((?!(de|del|con|y|al?|en|para|salsa|pan|patatas?|fries|menu|ensalada|pizza|calzone|nachos|tacos?|croquetas?|empanad\w+|gyozas?|dumplings?|quesadillas?|tequenos|rollitos?|huevos|arroz|pasta|tostada|tarta|sandwich|bocad\w+|bocata|bowl|wrap|burrito|perrito|sushi|ramen)\b)\w+ ){0,3}\w*burgu?ers?\b)|🍔/u, /^smash (de )?(potato|patata|avocado|aguacate|pepino|cucumber)|burgu?ers? (salsa|sauce|bowl|buns?|fries)\b/],
  ['Pizzas', /^(pizz(a|eta|etta|ita)s?|calzones?)\b/, /^\S+ (burger|fries|rolls?|balls|dog|sauce|de frutas?)\b/],
  ['Croquetas', /^([ck]ro(qu|k)et|cocret)/],
  ['Tarta de queso', new RegExp(`^((tart(a|ita)s?|pastel) ((((?!de |con )\\w+ ){0,2}de (crema de )?)?((dos|tres|cuatro|\\d+) )?(${CHEESES})|(((?!de |con )\\w+ )?(de )?la )?vina|(quemada )?((al )?estilo )?vasca(?! (de|con) (?!(${CHEESES})\\b)))|((?!(de|con|y|helado|batido|brownie|galleta|cookie|crepe|gofre|mousse|copa|donut|torrija|coulant|salsa)\\b)\\w+ ){0,2}cheese ?cakes?)\\b`), /cheese ?cakes? ((milk ?)?shake|ice cream|rolls?)\b/, true],
  ['Otras tartas', /^(tart(a|e|ita)s?\b|(carrot|chocolate|lemon|red velvet) cake|((key )?lime|lemon|apple|pecan|pumpkin|banoffee|cherry) pie|red velvet|pastel(es)? (de )?((dos|tres|mousse de) )?(chocolates?|nata|crema( pastelera|$)|vasco|belem|manzana|zanahoria|limon|naranja|fresas?|coco|cafe|almendras?|nueces|avellanas?|yogur|galletas?|leches|cumpleanos)\b)/, undefined, true],
  ['Tiramisú', /^tirami/, undefined, true], ['Torrija', /^torrija/, undefined, true], ['Crema catalana', /^crem[ae] (catalana|brulee)/, undefined, true],
  ['Brownie y coulant', /^((chocolate )?(brownie|coulant)|volcan de chocolate|(chocolate )?fondant( de (chocolate|pistacho|avellana|turron)| con|$))/, new RegExp(`^coulants? de (${CHEESES})\\b`), true],
  ['Helados', /^((copas? de )?helados?|gelatos?|sorbetes?|ice cream)\b/, undefined, true], ['Mochis', /^mochis?\b/, undefined, true], ['Flan', /^flan(es)?\b/, undefined, true],
  // Antes que las empanadas y la pasta.
  ['Gyozas y dumplings', /^(((pork|crispy|fried) )?(g[yi]oza|dumpling|w[oa]nt[oau]n)|dim ?sum|xiao ?long ?bao|s(iu|hu|hao) ?mai|har? ?(kao|gao|gow)|jiaozi|pot ?stickers?|(empanad|raviol)\w* (chin|japones|corean|pekin|al vapor|a la plancha|frit)|(empanad|raviol).* (al vapor|a la plancha)\b|raviol.* frit)/, /^\S+ ((en )?sopa|soup|noodles|mein)\b/],
  ['Pad thai', /^((fideos|tallarines|noodles) )?ph?a[dt] ?thai/],
  ['Pasta', /^(pasta\b|carbonara|chabonara|amatriciana|puttanesca|e?spar?gh?u?ett?i|tag?liatel|raviol|tortell?[io]|tagliolin|trofie|sorrentino|mezzelun|ziti\b|tonn?arell|rig[ao]t+on|rigat|macarron|maccheron|mac (and )?cheese|lasa[gn]|gnocch|noquis?\b|fett?ucc?in|linguin|penne\b|can+el+on|papp?ardel|bucatt?in|cacio e pepe|orecc?h?iet|fusill?i|tallarin(?!as?\b)|farfall|paccheri|cavatell|conchiglie|vermicell|capp?ell(etti|acc)|agnolotti|cas[ae]recc|garganell|strozzapret|calamarat|mafaldin|maltagliat|fregola|pici\b|trenette|culurgion)/,
    // Unos «tallarines de sepia» son sepia cortada; unos «raviolis de calabaza», pasta rellena.
    new RegExp(`^pasta (de )?(te|sal|almendras?|pistacho|filo|phyllo|brick|hojaldre|kataifi|curry|miso|sesamo|aceitunas?|olivas|azucar|choux|brisa|quebrada|anchoas?|ajo|tomate|aguacate|soja|datiles|gambas?|chile)\\b|^(?!pasta|raviol|tortel|capp?ell|agnolot|mezzelun|sorrentin|culurgion|lasa|can+el|gnocc|noqui)\\S+ de ((la )?(mar|huerta)|sepia|calamar(es)?|chocos?|verduras?|calabacin|berenjena|pepino|apio|nabo|puerros?|col|algas?|esparragos?|zanahoria|calabaza|remolacha|konjac|papaya|mango)\\b|^(lasa\\w+|can+el\\w+) de (aguacate|calabacin|berenjena|pepino|pina|col|lechuga|nabo|remolacha|papaya)\\b|^macarron de |^mac .*\\b(balls|bites)\\b`)],
  ['Arroces', /^(arro(z|s|ces)\b|rossejat|paell(a|ita)s?\b|fideua|riss?ott?o)/, /\b(leche|llet)\b(?! de coco)|\bmango\b|^risott?o de (quinoa|trigo|cebada|espelta|apio|coliflor|patatas?)\b|^arroz (de (coliflor|brocoli|konjac)|inflado|con (chocolate|canela))\b/],
  ['Ramen', /^((sopa (de )?)?ramen|(shoyu|shio|miso|spicy) ramen|tonkotsu|tantanmen)\b/],
  ['Sushi', /^(sushi|nigu?iri|((?!(de|con|y|salsa|ensalada|tartar|tacos?|bowl|poke)\b)\w+ ){0,2}(?!haru)\w*makis?\b|sashimi|gunkan|chirashi|(california|dragon|rainbow|philadelphia|(spicy )?(tuna|salmon)) rolls?\b)/, new RegExp(`^sushi (burger|burrito|tacos?|pizza|donut|sandwich|bowl)\\b|^sashimi de (${VEGETABLES}|sandia|melon|pina)\\b`)],
  ['Baos', /^(pan )?baos?\b/],
  // «Tacos de atún» pueden ser dados de atún: hace falta que el nombre o la cocina digan que es mexicano.
  ['Tacos', /^tacos?\b/, (text, category) => /^\S+ (salad|bowl|burger)\b/.test(text) || (category !== 'Mexicana' && !MEXICAN.test(text) && new RegExp(`^\\S+ (\\w+ )?de (la |el )?(${FISH}|pulp(o|itos?)|sepia|chocos?|calamar(es)?|${MEAT}|${VEGETABLES}|vaca|buey|wagyu|lomo|solomillo|presa|pluma|picana|entrana|entrecot|chuleton|magret|${CHEESES}|boniato|calabaza|sandia|melon|pina|frutas?|pan|polenta|huevo|tortilla|aguacate|tofu|seitan)\\b`).test(text))],
  ['Nachos', /^nachos?\b/], ['Quesadillas', /^quesadilla/, /^\S+ (herren|gomer|salvador|de la gomera)/],
  ['Tortilla de patata', /^tortillas? ?((de )?patatas?\b|(\w+ )?espanola|((de betanzos|vaga|casera|jugosa|clasica|tradicional|paisana|poco hecha|trufada) ?)*((con|sin|y) (cebolla|trufa|callos|chorizo|pimientos|alioli)\b|$))/, (text, category) => /patatas? dulce/.test(text) || (category === 'Mexicana' && !/patata|espanola/.test(text))],
  ['Patatas bravas', /^(patatas? (\w+ ){0,2}bravas?|bravas)\b/, /^bravas de (?!(la|el|patata)\b)/],
  ['Ensaladilla', /^ensalad(ill)?a rusa|^ensaladilla/], ['Ensaladas', /^(ensaladas?\b|(caesar|cesar|greek) salad)/, /^\S+ de (fruta|frutos rojos)/], ['Hummus', /^humm?us/], ['Empanadas', /^empanad(a|illa)s?\b/], ['Gildas', /^gildas?\b/],
  ['Jamón y cecina', /^(jamon(es)?\b|cecina|tabla (\w+ ){0,2}(jamon|cecina|embutido|iberico))/, new RegExp(`^(jamon(es)?|cecina).*${any('asad[oa]s?', 'cocid[oa]s?', 'york', 'brasead[oa]s?', 'glasead[oa]s?', 'frit[oa]s?', 'rebozad[oa]s?', 'empanad[oa]s?', 'estofad[oa]s?', 'guisad[oa]s?', 'confitad[oa]s?', 'caramelizad[oa]s?', 'al horno', 'a la (plancha|brasa|parrilla|miel)', 'en (dulce|salsa)', 'con (huevos?|pina|patatas)', `de (${FISH}|pato|pavo|pollo|cordero|${VEGETABLES})`)}|^jamon (y )?(queso|huevos?)\\b|^\\S+ (vegan|vegetal)`)],
  ['Pulpo', /^pulp(o|ito)s?\b/, fake()], ['Calamares y chipirones', /^(calamar|chipiron|rabas\b|puntill(a|ita)s\b|chopitos?\b)/, fake('de (ternera|pollo|solomillo|cerdo)')], ['Gambas y langostinos', /^(gamb(as?|on|ones|itas)|langostinos?)\b/, fake()],
  ['Vieiras y zamburiñas', /^(vieira|zam?[bm]?[ui]rina|zambirina|volandeira)/, fake()], ['Mejillones', /^(mejillon|tigres\b)/, fake()], ['Ostras', /^ostras?\b/, fake('de (ave|pollo|pato)')],
  ['Chuletón y carnes a la brasa', /^(chulet|txulet|entrecot|solomill(o|ito)|churrasco\b|bife\b|pican(a|ha)\b|(presa|secretos?|pluma)\b(?! de (?!cerdo|iberic|angus|ternera|vaca|buey|wagyu))|tomahawk|rib ?eye|entranas?\b|lomo (alto|bajo)\b|asado de tira|t ?bone)/, fake(`de (${FISH}|${SEAFOOD}|pollo|pavo|pato|conejo|queso|sandia)`)],
  ['Costillas', /^(costilla|((bbq|baby back|pork|spare) )?ribs\b)/, fake(`de (${FISH}|sepia|pulpo|pollo|pavo)`)], ['Alitas', /^(alitas?\b|((chicken|buffalo|bbq|hot) )?wings\b)/, fake(`de (${FISH}|pato|pavo)`)],
  ['Pollo rebozado', /^(((tori|chicken) (no )?)?karaage|(chicken )?nuggets( de pollo| con|$)|chicken (fingers|tenders|strips)|pollo (crispy|crujiente|rebozado|empanado|frito|karaage)|(tiras|fingers|lagrimas)( crujientes)? de pollo)/, new RegExp(`^karaage de (?!pollo)|${fake().source}`)],
  ['Kebab', /^((iskender|adana|shish|doner|plato|rollo|pollo|ternera) )?(keba[bp]|durum|sh?awarma|doner)/],
];
/** Lo que está hecho al curry lo dice antes de cualquier «con»: «Nuggets con salsa curry» no. */
const CURRY = /^(((pollo|chicken|pechuga|pavo|pato|cordero|ternera|cerdo|carne|albondigas|gambas?|langostinos?|mejillones|calamares|pescado|merluza|rape|salmon|bacalao|verduras?|garbanzos|lentejas|tofu|berenjenas?|arroz|ramen|pad ?thai|udon|fideos|noodles|tallarines)( (?!con |y |salsa |mayonesa |pasta )\w+){0,3}? )?((al|con|de|en|en salsa|en salsa de) )?(curry\b(?! wurst)|tikka masala|korma\b|vindaloo|rogan josh)|((red|green|yellow|thai|katsu) )curry\b|butter chicken)/;
/** En una hamburguesería o una pizzería, un principal sin familia es una hamburguesa o una pizza («La Torre»), salvo lo que claramente es otra cosa. */
const HOUSE: Record<string, string> = { Hamburguesería: 'Hamburguesas', Pizzería: 'Pizzas' };
/** Ahí, lo que también es un ingrediente o una salsa les da nombre («Gambas y ajo», «Carbonara»), salvo que diga cómo está hecho o de dónde es. */
const TOPPING = /^((la |autentica )?(carbonara|chabonara|amatriciana|puttanesca|cacio e pepe)|jamon|cecina|gamb|langostin|pulp|calamar(?!at)|chipiron|vieira|zamb|mejillon|gildas?\b|pollo (crispy|crujiente|al curry|curry)|curry\b)/;
const COOKED = /^[^y]*\b(a la (plancha|brasa|parrilla|sal|romana|andaluza|gallega|marinera)|al (ajillo|vapor|horno|pil pil|natural)|a feira|en (su tinta|tempura|escabeche|salsa)|rebozad[oa]s|empanad[oa]s|frit[oa]s|rellen[oa]s|cocid[oa]s|iberic[oa]|serrano|de (bellota|leon|teruel|vaca)|con (tomate|pan|arroz|patatas))\b(?!.* y )/;
const OTHER = /^(agua|vino|cerveza|refresco|copa|alcachofas|esparragos|berenjenas|lentejas|garbanzos|cocido|gazpacho|salmorejo|smashed|corn|mazorca|tartas?|tartar|steak|pastel(es)?|pasta|quiche|pan|patatas?|salsa|sopa|crema|caldo|menu|perrito|hot dog|sandwich|bikini|bocadillo|bocata|wrap|burrito|fajitas?|huevos?|tortill\w+|carpaccio|ceviche|tataki|poke|merluza|bacalao|lubina|dorada|pechuga|milanesa|escalope|scalopp\w+|cachopo|albondigas|lomo|codillo|carrillera|rabo|salchichas?|choripan|chistorra|provol(one|eta)|burrata con|queso (frito|fundido)|focaccia|bruschetta|antipast\w+|tequenos|guacamole|aros|brochetas?|tempura|wok|plato combinado|fries|fingers|nuggets|verduras|parrillada|tabla|falafel|panini|arroz|postre|fruta|cafe|mousse|natillas|yogur|gofres?|crepes?|tortitas|batido)\b|\b(a la (plancha|brasa|parrilla)|al vapor|asad[oa]s?|estofad[oa]s?|empanad[oa]s?)\b/;

/** Cantidades, artículos y presentaciones que van delante sin cambiar lo que es: «Media ración de…», «Brocheta de…». */
const LEAD = /^(((el|las?|los|un|una?s?|1 2|x?\d+|dos|tres|cuatro|mini|gran|mis?|nuestr[oa]s?|autentic[oa]s?|famos[oa]s?|doble|triple)|(medi[oa]|racion(es)?|porcion|trozo|tapas?|platos?|trio|duo|surtido|seleccion|degustacion|variado|combinado|bandeja|barco|cazuel(it)?a|wok(?= (de )?(tallarin|pasta|noodles|fideos|arroz))|pin(ch|tx)os?|bol(it)?as?|tarrinas?|cucuruchos?|vasitos?|patas?|tentaculos?|colas?|anillas|aros|virutas)( de)?|(crujientes?|tempura|brochetas?)( de)?(?! (arroz|jamon|queso|pasta)\b)|tabla de(?! (\w+ ){0,2}(jamon|cecina|embutido|iberico|queso|pate|ahumado|carne))) )+(?=\S)/;
/** Sin tildes, mayúsculas ni signos. Cada emoji es una palabra. */
const clean = (s: string) => norm(s).replace(/\p{So}/gu, ' $& ').replace(/[^\p{L}\p{N}\p{So}]+/gu, ' ').trim();
const core = (text: string) => text.replace(/(?!🍔)\p{So}/gu, ' ').replace(/\bpapa(?=s?\b)/g, 'patata').replace(/ +/g, ' ').trim().replace(LEAD, '');

function familiesOf(name: string, category = '', main = false) {
  const whole = clean(name), text = core(whole), house = HOUSE[category];
  if (house && TOPPING.test(text) && !COOKED.test(text) && !OTHER.test(text)) return main ? [house] : [];
  // Lo salado de un dulce no lo cambia: «Tarta de caramelo salado».
  const plain = text.replace(/\b(mantequilla|galletas?|almendras?|avellanas?|caramelo|toffee|cacahuetes?|pistachos?|nueces|cookies?) salad[oa]s?\b/g, '$1');
  const alike = FAMILIES.filter(([, is]) => is.test(text)), kind = alike.find(([label, , not, sweet]) =>
    !(typeof not === 'function' ? not(text, category) : not?.test(text)) && !(sweet ? SAVOURY.test(plain) : DESSERT.test(text) || (!['Pizzas', 'Ensaladas'].includes(label) && FRUIT.test(text))))?.[0];
  const dumpling = kind && ['Pasta', 'Empanadas'].includes(kind) && ASIAN.includes(category) && /^(raviol|empanadill)/.test(text) ? 'Gyozas y dumplings' : kind, curry = CURRY.test(text);
  // Una carbonara es también pasta, y un arroz al curry, las dos cosas.
  if (dumpling || curry) return [dumpling === 'Pasta' && /carbonara|chabonara/.test(text) && 'Carbonara', dumpling, curry && 'Curry'].filter((x) => !!x) as string[];
  return main && house && !alike.length && !OTHER.test(text) && !OTHER.test(whole) ? [house] : [];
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
  const x = w.replace(/^e?spar?gh?u?ett?i/, 'espagueti').replace(/^txul/, 'chul').replace(/^nigu/, 'nig').replace(/^papas?$/, 'patata').replace(/^papp/, 'pap').replace(/^[ck]roquete?s?$/, 'croqueta').replace(/^burgu/, 'burg').replace(/^pha[dt]$/, 'pad').replace(/makis?$/, 'maki');
  return x.length > 3 ? x.replace(/s$/, '').replace(/^(...+)e$/, '$1').replace(/c$/, 'z') : x;
};
/** Las palabras que dicen algo; si no hay ninguna, todas. */
const words = (text: string) => { const all = text.split(' ').filter(Boolean), full = all.filter((w) => !EMPTY.includes(w)); return full.length ? full : all; };
const phrase = (ws: string[]) => ` ${ws.map(stem).join(' ')} `;

/** Lo que nombra una familia entera: su propio nombre, que es el de su botón, y estos otros. Lo más concreto («paella», «solomillo») no está: se busca tal cual. */
const NAMES = [...[...FAMILIES.map(([label]) => label), 'Carbonara', 'Curry'].map((l) => [l, l]),
  ['burger', 'Hamburguesas'], ['🍔', 'Hamburguesas'], ['cheesecake', 'Tarta de queso'], ['tarta', 'Otras tartas', 'Tarta de queso'], ['pastel', 'Otras tartas', 'Tarta de queso'], ['tortilla española', 'Tortilla de patata'], ['bravas', 'Patatas bravas'], ['dumplings', 'Gyozas y dumplings']].map(([name, ...labels]) => ({ name: phrase(words(clean(name!))), labels }));

/**
 * «Hamburguesa» encuentra también «Cheeseburger», porque nombra la familia; «carbonara» no trae las demás pastas.
 * Una palabra a medio escribir vale por las que empiezan así; si ya es la de algún plato, no («pan» no trae «Panceta»). El nombre exacto de un plato está siempre en `hits`. `hits` es lo que se busca y `also`, lo que solo lo lleva escrito («Arroz con leche»): cada lista va por nota.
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
      return { d, at: order.indexOf(true), exact: said === phrase(asked), full: asked.every(whole) };
    }).filter((x) => x.at >= 0), best = Math.min(...ranked.map((x) => x.at)), first = (x: (typeof ranked)[number]) => x.at === best || x.exact;
    return { hits: ranked.filter(first).map((x) => x.d), also: ranked.filter((x) => !first(x) && x.at < 4 && (best > 1 || x.full)).map((x) => x.d) };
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
