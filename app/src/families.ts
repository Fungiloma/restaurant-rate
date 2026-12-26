import { norm } from './lib.ts';
import { KIND, set, stem, usual, type Kind } from './foods.ts';
import { proper } from './typos.ts';

/**
 * Familias para comparar platos parecidos aunque cada uno los escriba a su manera.
 * La decide el núcleo del plato, que es cómo empieza el nombre sin lo de `LEAD`. Lo que sigue no la cambia, salvo que diga que está hecho de otra cosa:
 * - `KIND` dice de qué clase es cada alimento, y `of`, de cuáles puede ser cada familia: unas costillas, de una bestia; unos raviolis, de casi todo.
 * - Los núcleos que engañan llevan `strict`: también los cambia un «de» con una palabra que no se conoce («Tacos de…», que pueden ser dados).
 * Un nombre propio, un adjetivo, un lugar o una marca no cambian nada. En la duda, ninguna: que falte un plato confunde menos que verlo donde no es.
 */

const only = (...kinds: Kind[]) => kinds;
const MEAT = only('beast', 'bird'), SEA = only('fish', 'seafood'), GARDEN = only('veg', 'root', 'legume', 'fake');
const SAVOURY = only(...MEAT, ...SEA, ...GARDEN, 'cheese', 'grain'), PUDDING = only('sweet', 'dessert', 'fruit', 'root', 'cheese', 'grain');
/** Lo que se dice con varias palabras y una sola engañaría. */
const SAID: [RegExp, string][] = [
  [/\b(mantequilla|galletas?|almendras?|avellanas?|caramelo|toffee|cacahuetes?|pistachos?|nueces|cookies?) salad[oa]s?\b/g, '$1'], [/\b(mermelada|confitura) de \w+/g, '$1'], [/\bpatatas? dulces?\b/g, 'boniato'], [/\b(pimenton|chiles?|salsa|guindilla|cebolla|vino) dulces?\b/g, '$1'],
  // Lo dice él mismo: «Calamares con forma de cebolla», «Tallarines a base de calabacín».
  [/\b(con forma|a base|en version|imitacion|fals[oa]s?|de (pega|mentira)|plant based|sin carne|a (lo vegano|la huerta))\b/g, 'falso'], [/\bsin pasta\b/g, 'sinpasta'], [/\bsin \w+/g, ''], [/\bfrutti di mare\b/g, 'marisco'], [/\baceite de oliva\b/g, 'aceite'],
  [/\bbuey de mar\b/g, 'cangrejo'], [/\bde sierra\b/g, 'de caballa'], [/\bleche de (coco|tigre)\b/g, '$1'], [/\b(arroz con leche|crema (pastelera|catalana)|dulce de leche|leche (condensada|merengada)|cabello de angel|brazo de gitano)\b/g, 'natillas'], [/\bfrutos (rojos|del bosque)\b/g, 'fruta'],
  [/\b(crema|pure) de /g, ''], [/\b(ragu|pesto|jugo) de \w+/g, '$1'], [/\bhuevo (hilado|duro)\b/g, 'nabo'],
  [/\brabo de (toro|vaca|buey)\b/g, 'carne'],
  // Los «pappardelle de setas» las llevan; unos «de seta» son seta cortada.
  [/\b(setas|espinacas)\b/g, 'hongos'],
];
/** Dónde empieza la guarnición, que no cambia el plato. */
const GARNISH = / (?:con|with|amb|sobre|en (?:su )?(?:salsa|tinta|escabeche)|rellen[oa]s? de|acompanad[oa]s?)(?: |$)/;
/** Lugares y maneras que pueden ir tras el «de» de un núcleo que engaña. */
const KNOWN = set(`casa temporada siempre toda dia chef mama autor lujo calidad primera bellota cebo recebo pata bodega jabugo guijuelo trevelez teruel dehesa huelva extremadura salamanca leon burgos avila segovia soria galicia asturias cantabria santander bilbao navarra aragon madrid barcelona valencia sevilla cadiz malaga cordoba granada andalucia mallorca menorca ibiza canarias reserva espana italia japon mexico argentina santiago belem vic parma boda cumpleanos campeonato diseno diez escandalo muerte vicio cine rechupete`);
const MEXICAN = /\b(mexican[oa]s?|tex mex|baja|ensenada|pastor|pibil|cochinita|carnitas?|birria|quesabirria|barbacoa|suadero|tinga|carne asada|achiote|arrachera|chipotle|jalapenos?|habanero|guacamole|pico de gallo|mole|huitlacoche|nopal(es)?|chicharron|gobernador|dorad[oa]s|res|lengua|totopos)\b/;
/** De qué está hecho. Un alimento lo dice tras un «de»; las carnes, los pescados y lo que imita, también sin él («Solomillo ibérico», «Costillas veganas»). Lo de detrás de «a», «y» o «en» acompaña. */
function madeOf(text: string, all = false, fine?: Set<string>) {
  const kinds: Kind[] = [];
  let prev = '', article = false, odd = false;
  for (const w of text.split(' ')) {
    if (/^(el|las?|los|le|su|mi|nuestr[oa]|tres|cuatro|buen[oa]?)$/.test(w)) { article = true; continue; }
    const kind = KIND.get(stem(w)), of = prev === 'de';
    if (kind && !fine?.has(stem(w)) && (all || of || (!/^(a|all?|all[aeo]|ai|agli|l|ao|aux?|y|e|i|and|o|en|with|amb|estilo)$/.test(prev) && ([...MEAT, ...SEA, 'dessert', 'fake'].includes(kind))))) kinds.push(kind);
    odd ||= of && !article && !kind && !fine?.has(stem(w)) && !KNOWN.has(stem(w)) && !MEXICAN.test(w) && !/^\d+$/.test(w);
    article = w === 'del'; prev = /^(del?|di|of)$/.test(w) ? 'de' : w;
  }
  return { kinds, odd };
}
export type Course = 'starter' | 'main' | 'dessert';
/** `of`: de qué puede ser, además de `fine`. `sweet`: es un postre; cuenta todo lo que nombre, también lo que acompaña. `strict`: el núcleo solo engaña. `not`: lo demás que lo convierte en otra cosa. */
interface Family { label: string; core: RegExp; of?: Kind[]; fine?: Set<string>; not?: RegExp | ((text: string, category: string, whole: string, course: Course) => boolean); strict?: true; sweet?: true; /** De qué puede ser además en una italiana. */ italian?: Kind[] }
const ASIAN = ['China', 'Japonesa', 'Tailandesa', 'Sushi'], ITALIAN = ['Italiana', 'Pizzería'], SWEET_SHOP = ['Pastelería', 'Heladería'];
/** Donde un saquito, un nido o un hojaldre relleno no es pasta. */
const PASTRY = [...SWEET_SHOP, 'India', 'Árabe', 'Libanesa', 'Turca', 'Griega'];
/** El nombre a secas, que en una cocina dice una cosa y en otra, otra. */
const alone = (text: string) => !text.includes(' ');
/** Las dos familias que se llaman con dos nombres. */
export const RICE = 'Arroces y fideuás', DUMPLINGS = 'Gyozas y dumplings';
/** Lo que viene antes de «con» es el plato; lo de detrás acompaña. */
const dish = (text: string) => text.split(/ (?:con|sobre|en salsa) /)[0]!;
const EAST = /\b(chin[oa]s?|thai|tailandes(a|as|es)?|japones(a|as|es)?|corean[oa]s?|vietnamitas?|oriental(es)?|asiatic[oa]s?|pekin|pekines(a|as|es)?|cantones(a|as|es)?|shanghai|si?chuan|szechuan|hong kong|udon|soba|(gu?i|gy)o[sz]as?|dumplings?|wontons?|jiaozi|mandu)\b/;
/** Una salsa o un adjetivo que solo lleva la pasta. */
const SAUCED = 'carbonara|chabonara|bolo(n|gn)es[ae]|pesto|amatriciana|puttanesca|arr?abb?iat[ae]|pomodoro|napolitan[ao]|sorrentina|cacio|vongole|frutti|scoglio|aglio|italian[oa]s?|(de|di) pasta|pasta fresca';
const ITALIAN_SAUCE = new RegExp(`\\b(${SAUCED}|alfredo|parmesan[oa]|pecorino|ricotta|mozzarella|burrata|gorgonzola|guanciale|pancetta|nduja|trufa(d[oa]s?)?|tartufo|funghi|alla|(cuatro|4) quesos|quattro formaggi)\\b`), BAVETTE_SAUCE = new RegExp(`\\b(${SAUCED})\\b`);
/** Tampoco en una italiana son pasta: el alga y lo que se corta en tiras. */
const CUTS = /^\S+ de mar\b|\b(plancha|crud[oa]s?)\b/;
/** Los tallarines, los fideos y los vermicelli son de media Asia, del Perú y de la sopa: solo son pasta si lo dicen la cocina o la salsa. */
const WOK = /\b(wok|soja|teriyaki|yakisoba|chop suey|ostras|cacahuetes?|sesamo|kimchi|satay)\b/, FRIED = /\b(saltad[oa]s?|frit[oa]s?|crujientes?|sopa|caldo|cazuela)\b/;
const noodles = (text: string, category: string) => !ASIAN.includes(category) && !EAST.test(text) && !WOK.test(text) && !FRIED.test(dish(text)) && (ITALIAN.includes(category) || ITALIAN_SAUCE.test(text));
/** Unas empanadillas o unos raviolis son gyozas si se dice de dónde son, o si van al vapor o a la plancha, como solo se hacen esas. */
const eastern = (text: string, category: string) => { const name = dish(text); return EAST.test(name) || (!ITALIAN.includes(category) && !ITALIAN_SAUCE.test(text) && /\b(al vapor|a la plancha)\b/.test(name)); };
/** Donde una tortilla a secas es de maíz o francesa. */
const OTHER_TORTILLA = ['Colombiana', 'Ecuatoriana', 'Francesa', ...ASIAN];
const CHEESES = 'quesos?|queixo|idiazabal|cabrales|payoyo|manchego|roquefort|gorgonzola|brie|camembert|comte|parmesano|mascarpone|philadelphia';
const GRILL = 'Chuletón y carnes a la brasa';
export const CURED = 'Jamón y embutidos';
/** Lo cocinado no es de curados: «Jamón asado», «Chorizo a la sidra», «Ibéricos a la brasa». */
const HOT = /\b(asad|cocid|brasead|glasead|frit|rebozad|empanad|estofad|guisad|confitad|caramelizad|mechad|rellen|hervid|prensad|batid|hilad|ahumad|rustid|hojaldrad|barnizad|saltead|gratinad|hornead|rosad|encurtid)[oa]s?\b|\b(york|praga|glase|caliente|a (fuego|los|baja)|al (?!corte|estilo)\w+|a la|alla|en (?!lonchas|virutas)\w+|dulce|navideno|de (cordero|ciervo|jabali|jabato|corzo|cabra|cabrito|oveja|ternera|conejo|toro|res))\b|^jamon (y )?(queso|huevos?)\b|con (huevos?|pina|patatas|endivias|guisantes|habas|salsa de ciruelas)\b/;
const SAUSAGE = /\b(criollos?|parriller[oa]s?|brasa|parrilla|plancha|horno|sidra|vino|infierno|lentejas|garbanzos)\b/;
const hot = (text: string) => HOT.test(text) || SAUSAGE.test(text);
/** Lo que se dice del plato mismo, antes de lo que lleva al lado: «Solomillo curado» y «Rabas de pulpo», pero no «Solomillo al queso curado» ni «Calamares rellenos de gambas». */
const ITSELF = '^(?:(?!(?:al?|e|en|y|con|sobre|queso|rellen\\w+)\\b)\\S+ )+?';
/** Lo que se come sin cocinar no es de brasa. */
const RAW = new RegExp(`${ITSELF}(\\w*curad[oa]s?|embuchad[oa]s?|crud[oa]s?|en (conserva|salazon))\\b`);
/** Un marisco que es de otro («Mejillones de pulpo»). */
const OF = new RegExp(`${ITSELF}del? (\\S+)`), ofOther = (own: RegExp) => (text: string) => { const w = OF.exec(text)?.[1]; return !!w && KIND.get(stem(w)) === 'seafood' && !own.test(w); };
/** Verduras y demás de que se rellena la pasta. Otras, como el pepino, son lo que envuelve. */
const STUFFING = 'espinaca acelga grelo hongo boletus champinon alcachofa esparrago triguero verdura puerro cebolla pisto pesto trufa cocido huevo rustido ragu bolonesa';
/** Con una erre, «macarones» puede ser cualquiera de los dos: estos no son la pasta. */
const MACARONS = /\b(surtid|variad|seleccion|caja|colores|frances|paris|dulce|artesan|mini|postre|cafe|te\b|unidad|docena|rellen)|^macarones de (?!(la |mi )?(casa|abuela|mama)\b|carne|verdura|marisco|espelta)/;
/** «Cheeseburger pizza», «Smash burger tacos»: en inglés el plato es lo último y la hamburguesa, el sabor. Con un «con» o un «de» por medio, no. */
const LAST = 'pizzas?|calzones?|tacos?|ensaladas?|salads?|rolls?|rollitos?|gyozas?|dumplings?|wontons?|croquetas?|empanad(as?|illas?)|nachos|quesadillas?|burritos?|fajitas?|enchiladas?|arepas?|tequenos?|samosas?|(hot )?dogs?|perritos?|wraps?|sandwich(es)?|pasta|macarrones|mac and cheese|lasanas?|sopas?|soup|pie|casserole|sushi|ramen';
const FLAVOUR = new RegExp(`^((?!(de|del|con|y|al?|en|para|salsa|pan|${LAST})\\b)\\w+ ){0,3}(\\w*burgu?ers?|smash) ((egg|spring|mini|loaded) )?(?=(${LAST})\\b)`);
export const FAMILIES: Family[] = [
  // En inglés el núcleo va detrás: «Bacon cheeseburger».
  { label: 'Hamburguesas', core: /^((mini)?h?a[mn]burgu?es|(?!(de|del|con|y|al?|en|para|salsa|pan)\b)(\w+ ){0,3}\w*burgu?ers?\b)|🍔/u, of: SAVOURY, not: /^(\S+ )*(salsa|sauce|pan|buns?|patatas?|fries|menu|ensalada|salad|pizza|calzone|nachos|tacos?|croquetas?|empanad\w+|gyozas?|dumplings?|quesadillas?|tequenos|rollitos?|huevos|arroz|pasta|tostada|tarta|sandwich|bocad\w+|bocata|bowl|wrap|burrito|perrito|sushi|ramen|de|con|y) (\S+ )*\w*burgu?ers?\b|burgu?ers? (salsa|sauce|bowl|buns?|fries)\b/ },
  { label: 'Hamburguesas', core: /^smash\b/, of: [...MEAT, 'cheese'], strict: true, not: /^smash (de |the |sweet )?(fries|peas|potato|patata|tomat|avocado|aguacate|pepino|cucumber|pumpkin|berr|banana|cookie|dessert|(corn|mango|fruit|passion|ginger|and)\b)|\bbowl\b/ },
  { label: 'Pizzas', core: /^(pizz(a|eta|etta|ita)s?|pinsas?|calzones?)\b/, not: /^\S+ (burger|fries|rolls?|balls|dog|sauce|de frutas?)\b|\bpostre\b|\b(nutella|nocilla|oreo|kinder|dulces?|chuches|golosinas|gominolas?)\b|^\S+ (de|con) (chocolate|helado)\b/ },
  { label: 'Croquetas', core: /^([ck]ro(qu|k|ck)et|cocret)/, of: SAVOURY },
  { label: 'Tarta de queso', core: new RegExp(`^((tart(a|ita)s?|pastel) (((?!de |con )\\w+ ){0,2}(de (crema de )?)?((dos|tres|cuatro|\\d+) )?(${CHEESES})|((al )?estilo )?(de )?(la )?vina|(quemada )?((al )?estilo )?vasca)|((?!(de|con|y|helado|batido|brownie|galleta|cookie|crepe|gofre|mousse|copa|donut|torrija|coulant|salsa)\\b)\\w+ ){0,2}cheese ?cakes?)\\b`), of: [...PUDDING, 'legume'], not: (text, category) => (category === 'Brasileña' && /^pastel/.test(text)) || /cheese ?cakes? ((milk ?)?shake|ice cream|rolls?)\b/.test(text), sweet: true },
  { label: 'Otras tartas', core: /^(tart(a|e|ita)s?\b|(carrot|chocolate|lemon|red velvet) cake|((key )?lime|lemon|apple|pecan|pumpkin|banoffee|cherry) pie|red velvet|pastel(es)?(?= (de )?((dos|tres|mousse de) )?(chocolates?|nata|crema( pastelera|$)|vasco|belem|manzana|zanahoria|limon|naranja|fresas?|coco|cafe|almendras?|nueces|avellanas?|yogur|galletas?|leches|cumpleanos)\b))/, of: PUDDING.filter((k) => k !== 'grain'), fine: set('arroz hojaldre huevo yema brioche pan'), strict: true, sweet: true },
  { label: 'Tiramisú', core: /^tirami\w*/, of: PUDDING, sweet: true }, { label: 'Torrija', core: /^torrijas?\b/, of: PUDDING, sweet: true }, { label: 'Crema catalana', core: /^crem[ae] (catalana|brulee)/, of: PUDDING, sweet: true },
  { label: 'Brownie y coulant', core: /^((chocolate )?(browni(es?)?|coulants?)|volcan de chocolate|(chocolate )?fondant(?= de (chocolate|pistacho|avellana|turron)| con|$))/, of: ['sweet', 'dessert', 'fruit'], sweet: true },
  { label: 'Helados', core: /^((copas? de )?helados?|gelatos?|sorbetes?|ice cream)\b/, of: PUDDING, sweet: true }, { label: 'Mochis', core: /^mochis?\b/, of: PUDDING, sweet: true }, { label: 'Flan', core: /^flan(es)?\b/, of: PUDDING, sweet: true },
  // Antes que las empanadas y la pasta.
  { label: DUMPLINGS, core: /^(((pork|crispy|fried) )?((gu?i|gy)o[sz]a|dumpling|w[oa]nt[oau]n)|dim ?sum|xiao ?long ?bao|s(iu|hu|hao) ?mai|har? ?(kao|gao|gow)|jiaozi|pot ?stickers?)/, of: SAVOURY, not: /^\S+ ((en )?sopa|soup|noodles|mein)\b/ },
  { label: DUMPLINGS, core: /^(empanadill|raviol)\w*/, of: SAVOURY, not: (text, category) => !eastern(text, category) },
  { label: 'Pad thai', core: /^((fideos|tallarines|noodles) )?ph?a[dt] ?th?ai/, of: SAVOURY },
  // Unos «tallarines de sepia» son sepia cortada; unos «raviolis de calabaza», pasta rellena, y unos «de pepino», pepino.
  { label: 'Pasta', core: /^(carbonara|chabonara|amatriciana|puttanesca|cacio e pepe|e?spar?gh?u?ett?(i|oni)|tag?liatt?el|tagliolin|trofie|ziti\b|tonn?arell|rig[ao]t+on|rigat|mezz[ei] (manich|rigat|penn)|tortiglion|macarron(es)?\b|maccheron|mac (and )?cheese\b(?! (balls|bites))|fett?ucc?in|fett?uchin|linguin|bavettine\b|bigoli\b|scialatiell|capp?ellini|penn(e|ette)\b|papp?ardel|bucatt?in|orecc?h?iet|fusill?(i|oni)|mallor?eddus?\b|busiat[ei]\b|troccoli\b|farfall|paccheri|cavatell|conchigli(e|oni)|cas[ae]recc|garganell|strozzapret|calamarat|mafaldin|maltagliat|trenette|pici\b|fregola|macarones\b)/, of: [], italian: [...MEAT, ...SEA], fine: set('arroz huevo espelta trufa hongo boletus carne marisco gamba langostino'),
    // En una pastelería, unos «macarrones» son macarons.
    not: (text, category, whole) => (/^macarones/.test(text) && (SWEET_SHOP.includes(category) || category === 'Cafetería' || MACARONS.test(whole))) || /^macarron (de|salado|rellen\w+)\b|\bcolores\b/.test(text) || (/^macarron/.test(text) && alone(text) && SWEET_SHOP.includes(category)) },
  { label: 'Pasta', core: /^(tallarin(es)?\b|fideos?\b|vermicell)/, of: [], italian: [...MEAT, ...SEA], fine: set('huevo espelta trufa hongo boletus carne marisco gamba langostino'), not: (text, category) => !noodles(text, category) },
  // «Bavette» también es un corte de carne.
  { label: 'Pasta', core: /^bavett?es?\b/, of: [], fine: set('huevo espelta trufa hongo boletus marisco gamba langostino'), not: (text, category) => !(ITALIAN.includes(category) || BAVETTE_SAUCE.test(text)) || /\b(brasa|parrilla|plancha|griglia|grill|chimichurri|madurad[oa]|black|angus|steak|patatas|frites|chalotas?|echalotes?|pimienta|poivre|roquefort|punto|corte)\b/.test(text) },
  { label: 'Pasta', core: /^(raviol|tortel|gnocch|noquis?\b|capp?ell(etti|acc)|agnolotti|culurgion|mezzelun|sorrentino)\w*/, of: [...MEAT, ...SEA, 'cheese', 'fake'], fine: set(`${STUFFING} patata calabaza zucca`), strict: true, not: /^\S+ de salmon\b|\b(sandia|mango|melon|membrillo|miel|mermelada|fresas?|frambuesas?|frutas?|cebolla (\w+ )?y manzana)\b/ },
  { label: 'Pasta', core: /^(fagott?in|sacch?ett|sacott?in|fiocch?i)\w*/, of: [...MEAT, ...SEA, 'cheese', 'fake'], fine: set(`${STUFFING} patata calabaza pera`), strict: true },
  // Los saquitos, los nidos y los medallones suelen ser de otra cosa: de hojaldre, de patata, de solomillo.
  { label: 'Pasta', core: /^saquitos?\b/, of: ['cheese'], fine: set('pasta pera trufa hongo boletus foie'), strict: true, not: (text, category) => ASIAN.includes(category) || (alone(text) && PASTRY.includes(category)) || /\b(filo|phyllo|brick|wonton|crujientes?|frit[oa]s?)\b/.test(text) },
  { label: 'Pasta', core: /^nidos?\b/, of: [], fine: set('pasta tagliatelle tallarin tallarines espagueti espaguetis fettuccine'), strict: true, not: (text, category) => ASIAN.includes(category) || (alone(text) && PASTRY.includes(category)) || EAST.test(text) || /\b(crujientes?|frit[oa]s?|filo|brick)\b/.test(text) || (/\btallarin/.test(text) && !noodles(text, category)) },
  { label: 'Pasta', core: /^medallon(es)? de pasta\b/, not: /pasta (de|filo|brick)\b/ },
  { label: 'Pasta', core: /^(lass?a[gn]\w*( de berenjenas?)?|crespell\w*|can+el+on\w*)/, of: [...MEAT, ...SEA, 'cheese', 'fake'], fine: set(STUFFING), not: /^can\S+ de salmon\b|\bsinpasta\b|\bcrud[oa]\b|\b(sandia|mango|melon|membrillo|miel|mermelada|fresas?|frambuesas?|frutas?|cebolla (\w+ )?y manzana)\b/ },
  { label: 'Pasta', core: /^pasta\b/, of: ['beast', 'fake'], fine: set('huevo espelta trufa hongo marisco gamba'), strict: true, not: (text, category) => (alone(text) && SWEET_SHOP.includes(category)) || /^pastas? (de )?(te|sal|almendras?|pistacho|filo|phyllo|brick|hojaldre|kataifi|curry|miso|sesamo|aceitunas?|olivas|azucar|choux|brisa|quebrada|anchoas?|ajo|tomate|aguacate|soja|datiles|gambas?|chile)\b/.test(text)
    // «Pasta china»: como los tallarines y los fideos.
    || EAST.test(dish(text)) || (ASIAN.includes(category) && (WOK.test(text) || FRIED.test(dish(text)))) },
  { label: RICE, core: /^(rossejat|paell(a|ita)s?\b|fideua|riss?ott?o)/, of: [...SAVOURY, 'fruit'], not: /^\S+ de (quinoa|trigo|cebada|espelta|apio|coliflor|konjac)\b/ },
  { label: RICE, core: /^arro(z|s|ces)\b/, of: SAVOURY, not: /\b(leche|llet|crema(?! agria)|nata|mango|canela|azucar|miel|fresas?|frutas?|caramelo|galletas?|sirope|toffee|merengue|almibar|mermelada|compota|dulces?|dudua)\b|^arroz (de (coliflor|brocoli|konjac|nabo|repollo|calabacin|palmito|quinoa|lentejas)|inflado|soplado)\b/ },
  { label: 'Ramen', core: /^((sopa (de )?)?ramen|(shoyu|shio|miso|spicy|kimchi) ramen|tonkotsu|tantanmen)\b/, of: SAVOURY },
  { label: 'Sushi', core: /^((combo (de )?)?sushi(?! (burger|burrito|tacos?|pizza|donut|sandwich|bowl)\b)|nigu?iri|((?!(de|con|y|salsa|ensalada|tartar|tacos?|bowl|poke|haru)\b)\w+ ){0,2}(?!haru)\w*makis?\b|gunkan|chirashi|(california|dragon|rainbow|philadelphia|ebi|tiger|volcano|(spicy )?(tuna|salmon)) rolls?\b)/, of: SAVOURY },
  { label: 'Sushi', core: /^sashimi/, of: SEA.concat('beast') },
  { label: 'Baos', core: /^(pan )?baos?\b/, of: SAVOURY },
  // En una mexicana, unos «tacos de» lo que sea lo son.
  { label: 'Tacos', core: /^(tacos?|quesabirrias?)\b/, of: SAVOURY, not: (_, category) => category !== 'Mexicana' }, { label: 'Tacos', core: /^quesabirrias?\b/, of: SAVOURY },
  // «Tacos de atún» pueden ser dados de atún: hace falta que el nombre o la cocina digan que es mexicano.
  { label: 'Tacos', core: /^tacos?\b/, of: SAVOURY, strict: true, not: (text, category) => category !== 'Mexicana' && !MEXICAN.test(text) && madeOf(text.slice(5)).kinds.some((k) => k !== 'fake') && !/^tacos? de (gambas?|langostinos?|camaron(es)?)\b/.test(text) },
  { label: 'Nachos', core: /^nachos?\b/, of: SAVOURY }, { label: 'Quesadillas', core: /^quesadillas?\b/, of: SAVOURY, not: (text, category) => (alone(text) && SWEET_SHOP.includes(category)) || /^\S+ (herren|gomer|salvador|de (la gomera|lanzarote|el hierro))/.test(text) },
  { label: 'Tortilla de patata', core: /^tortillas? ?((de )?patatas?\b(?! dulce)|(\w+ )?espanola|((de betanzos|vaga|casera|jugosa|clasica|tradicional|paisana|poco hecha|trufada|de (la|mi) (casa|abuela)) ?)*((con|sin|y) (cebolla|trufa|callos|chorizo|pimientos|alioli|jamon|queso)\b|$))/, not: (text, category, whole) => (category === 'Mexicana' && !/patata|espanola/.test(text)) || (OTHER_TORTILLA.includes(category) && /^(la )?tortillas?( de (la|mi) (casa|abuela))?( con (jamon|queso)\b.*)?$/.test(whole)) },
  { label: 'Patatas bravas', core: /^(patat[ae]s? ((con|en) (salsa )?|a la )?brav[ae]s?|brav[ae]s)\b/, not: /^bravas (de|del) (?!((la|mi) (casa|abuela)|patatas?|siempre|chef|dia)\b)/ },
  { label: 'Ensaladilla', core: /^ensalad(ill)?a rusa|^ensaladilla/ }, { label: 'Ensaladas', core: /^(ensaladas?\b|(caesar|cesar|greek) salad)/, not: /^\S+ de (fruta|frutos rojos)/ }, { label: 'Hummus', core: /^humm?us/, of: SAVOURY },
  { label: 'Empanadas', core: /^empanad(a|illa)s?\b/, of: SAVOURY.filter((k) => k !== 'root'), fine: set('calabaza') }, { label: 'Gildas', core: /^gildas?\b/ },
  { label: CURED, core: /^(jamon|cecina)\b/, of: ['beast'], fine: set('campo'), strict: true, not: HOT },
  { label: CURED, core: /^tabl(as?|itas?) (\w+ ){0,2}(jamon|cecina|embutido|iberico|charcuteria|chacina)s?\b|^tabl(a|ita)s? iberica\b(?! (de|con) )/, not: /york|cocido|\b(brasa|parrilla)\b/ },
  // «Ibérico», en singular, solo si es un surtido: si no, puede ser cualquier cosa del cerdo.
  { label: CURED, core: /^(embutidos?|ibericos?|charcuteria|chacinas?)\b/, of: ['beast'], fine: set('tierra campo'), strict: true, not: (text, _, whole) => hot(text) || (/^iberico\b/.test(text) && !/^(surtido|seleccion|variado|degustacion|bandeja) /.test(whole)) },
  { label: CURED, core: /^paletas?\b(?= (de )?(iberic[oa]s?|bellota|cebo|serran[oa]s?|curad[oa]s?)\b)/, of: ['beast'], strict: true, not: HOT },
  // También es una copa de helado: «Coppa mascarpone».
  { label: CURED, core: /^coppa\b/, of: ['beast'], strict: true, not: (text, _, whole, course) => hot(text) || !((alone(text) && course === 'starter') || /\b(tabla|surtido|lonchas|al corte|curada|stagionata|iberica|bellota|cerdo|maiale|parma|piacentina|parmesano|parmigiano|rucula|rucola)\b/.test(whole)) },
  { label: CURED, core: /^(salchichon(es)?|fuets?|espetec|salami|secallona|sobrasada|morcon|bresaola|lomo (embuchado|curado)|cana de lomo)\b/, of: ['beast'], strict: true, not: hot },
  // Un chorizo a secas se come también frito o asado: tiene que decir que es de cortar.
  { label: CURED, core: /^(chorizos?|longanizas?)\b(?=.*\b(iberic[oa]s?|bellota|curad[oa]s?|jabugo|guijuelo|cular)\b)/, of: ['beast'], strict: true, not: hot },
  { label: 'Pulpo', core: /^pulp(o|ito)s?\b/, of: [] }, { label: 'Calamares y chipirones', core: /^(calamar(es)?|chipiron(es)?|rabas|puntill(a|ita)s|chopitos?|chocos|choco(?= (frito|a la plancha|en su tinta)\b))\b/, of: ['seafood'], not: ofOther(/^(calamar|chipiron|choco|sepia)/) }, { label: 'Gambas y langostinos', core: /^(gamb(as?|on|ones|itas)|langostinos?)\b/, of: ['seafood'], not: (text) => /^\S+ y verduras?\b/.test(text) || ofOther(/^(gamb|langostino)/)(text) },
  { label: 'Vieiras y zamburiñas', core: /^(vieiras?|zam?[bm]?[ui]rinas?|zambirinas?|volandeiras?)\b/, of: [] }, { label: 'Mejillones', core: /^mejillon(es)?\b/, of: ['seafood'], not: ofOther(/^mejillon/) }, { label: 'Mejillones', core: /^tigres\b/, of: ['seafood'], strict: true, not: (text, category) => (alone(text) && SWEET_SHOP.includes(category)) || /bizcochad/.test(text) || ofOther(/^(mejillon|marisco)/)(text) }, { label: 'Ostras', core: /^ostras?\b/, of: [], not: /\b(castilla|montana|praderas?|prado)\b/ },
  { label: GRILL, core: /^(chulet(on|ones|as?|illas?|itas?)|txulet(on|a|as)|entrecot(e|s|es)?|entrecotte|solomill(o|os|ito|itos)|churrasco|(ojos? de )?bife|pican(a|ha)|tomahawk|rib ?eye|entranas?|lomo (alto|bajo)|asado de tira|t ?bone|carnes? a la (brasa|parrilla)|parrilladas? de carnes?|vacio(?= (a la (brasa|parrilla|plancha)|al (horno|carbon)|de (ternera|vaca|vacuno|buey|angus|res)|argentino)\b))\b/, of: ['beast'], not: (text) => /\byork\b/.test(text) || RAW.test(text) },
  { label: GRILL, core: /^(presa|secretos?|pluma)\b/, of: ['beast'], strict: true, not: (text) => /^(secretos? (de (la|mi) (casa|abuela|mama|vida)|del (chef|cocinero)|a voces|mejor guardado)|presa facil|pluma estilografica)\b/.test(text) || RAW.test(text) },
  { label: 'Costillas', core: /^(costill(a|as|ar|ares|itas)|((bbq|baby back|pork|spare) )?ribs)\b/, of: ['beast'], not: (text) => /\b(marin[oa]s|verdes)\b/.test(text) || RAW.test(text) }, { label: 'Alitas', core: /^(alitas?|((chicken|buffalo|bbq|hot) )?wings)\b/, of: [], fine: set('pollo chicken gallina') },
  { label: 'Pollo rebozado', core: /^(((tori|chicken) (no )?)?karaage|(chicken )?(nuggets|tenders)|chicken (fingers|strips)|((korean|southern|crispy) )?fried chicken|pollo (crispy|crujiente|rebozado|empanado|frito|karaage)|(tiras|fingers|lagrimas)( crujientes)? de pollo)\b/, of: ['bird'], not: /\b(sandwich|wrap|burrito|bowl|salad|bocadillo|bocata)\b/ },
  { label: 'Kebab', core: /^((iskender|adana|shish|doner|plato|rollo|pollo|ternera) )?(keba[bp]s?|durum|sh?awarma|doner)\b/, of: SAVOURY },
];
/** Lo que está hecho al curry lo dice antes de cualquier «con»: «Nuggets con salsa curry» no. */
const CURRY = /^(((pollo|chicken|pechuga|pavo|pato|cordero|lamb|ternera|beef|cerdo|pork|carne|albondigas|gambas?|langostinos?|mejillones|calamares|pescado|merluza|rape|salmon|bacalao|verduras?|garbanzos|lentejas|tofu|paneer|berenjenas?|arroz|ramen|pad ?thai|udon|fideos|noodles|tallarines)( (?!con |y |salsa |mayonesa |pasta )\w+){0,3}? )?((al|con|de|en|en salsa|en salsa de) )?(curry\b(?! wurst)|tikka masala|korma\b|vindaloo|madras|massaman|rogan josh)|((red|green|yellow|thai|katsu|panang) )curry\b|butter chicken)/;
/** En una hamburguesería o una pizzería, todo principal es una hamburguesa o una pizza («La Torre»), también si no se conoce, salvo que su nombre diga que es otra cosa. */
const HOUSE: Record<string, string> = { Hamburguesería: 'Hamburguesas', Pizzería: 'Pizzas' };
/** Nombres que solo tiene una pizza: en una italiana, como principal, también lo son. «Carbonara», «Amatriciana», «Marinara» o «Cuatro quesos» pueden ser pasta. Lo que llega de «Cuatro estaciones» es «estaciones»: `core` quita las cantidades. */
const PIZZA = /^(margh?[ae]rita|diavola|(quattro )?stagioni|estaciones|capri(c|cc|ch)i?osa|bufalina|hawaiana|pepp?eroni|tonno e cipolla|prosciutto e funghi)s?\b(?! (di|de)\b)/;
/** Ahí, lo que también es un ingrediente o una salsa les da nombre («Gambas y ajo», «Carbonara»), salvo que diga cómo está hecho o de dónde es. */
const TOPPING = /^((la |autentica )?(carbonara|chabonara|amatriciana|puttanesca|cacio e pepe)|jamon|cecina|gamb|langostin|pulp|calamar(?!at|\w* del? campo)|chipiron|vieira|zamb|mejillon|gildas?\b|pollo (crispy|crujiente|al curry|curry)|curry\b)/;
/** Y estos, digan de dónde son o no: «Chorizo ibérico», «Sobrasada». */
const SPICY = /^(salchichon|fuet|espetec|salami|secallona|sobrasada|morcon|coppa|bresaola|chorizo|longaniza|lomo|cana de lomo)/;
const ORIGIN = /\b(iberic[oa]s?|serrano|cocido|york|vegan[oa]s?|de)\b/;
/** Otros platos, postres, guarniciones y bebidas: basta con que el nombre lleve una de estas palabras. */
const OTHER = set(`haru maki agua vino cerveza refresco zumo copa gazpacho salmorejo ajoblanco smashed corn mazorca tarta tartar tartare steak cheesesteak quiche sopa soup caldo minestrone menu perrito dog hotdog sandwich sandwiches tosta tostada montadito pepito croissant bikini bocadillo bocata bagel wrap burrito fajita enchilada chili arepa cachapa tortilla tortita carpaccio ceviche tataki poke bowl
  milanesa cotoletta escalope escalopa escalopin scaloppine scaloppina scalopine cachopo filete sanjacobo flamenquin albondiga polpetta polpette meatball meatloaf codillo choripan provoleta focaccia bruschetta crostini antipasto antipasti arancini arancino suppli caponata tequeno guacamole aro arito ring fries chip potato wedge stick popper finger nugget tender coleslaw poutine pickle brocheta skewer tempura wok parrillada falafel panini pita kebab
  saltimbocca vitello vitel tonnato tone ossobuco osobuco tagliata porchettina straccetti involtini polenta ribollita salpicon bunuelo rollito samosa roti goulash estofado stroganoff strogonoff caldereta guiso revuelto potaje moussaka musaka couscous cuscus noodles udon yakisoba fideo pure ratatouille entremeses lenteja garbanzo fabada fabe callo molleja marmitako suquet zarzuela mariscada percebe torrezno fritura paletilla muslo pierna carrillada magret confit salad insalata
  bistecca medallon piadina panuozzo panzerotto panzerotti zuppa salchipapa frankfurt reuben campero serranito lobster brisket pincho pintxo moruno espeto raxo palomita
  fondue parmentier timbal milhojas tartaleta tamal pozole elote anticucho tiradito aguachile chilaquile sope patacon mollete feijoada tabule kibbeh tzatziki souvlaki gyro gyros dolmade tajine tagine pastela khachapuri khinkali naan pakora paneer raita biryani masala
  rollo harumaki onigiri takoyaki okonomiyaki yakitori tonkatsu edamame bibimbap bulgogi satay pho laksa ensopado currywurst bratwurst schnitzel pretzel pierogi borsch shakshuka lahmacun borek meze croque escargot vichyssoise porrusalda coctel vermut
  postre fruta mousse natillas yogur gofre waffle crepe pancake batido milkshake shake smoothie cookie donut donuts muffin sundae panna cotta cannoli cannolo zabaione semifreddo affogato profiterol profiteroles panettone cassata baba zeppole sfogliatella pannacotta cuajada churro bizcocho macedonia sorbet filloa pestino baklava tocinillo ensaimada quesada sobao goxua teja quesillo alfajor crumble strudel hojaldre macaron coulis granizado carajillo semifrio bavarois pudin`);
/** De estas, las que tras un artículo dan nombre a la de la casa: «La Brisket», «El Campero». */
const NICKNAME = set('brisket campero serranito lobster milanesa steak cheesesteak tartar tartare chili provoleta falafel paletilla carrillada muslo pierna reuben confit magret torrezno corn pickle tempura satay bulgogi masala tonnato fondue popper');
/** Lo que solo es otro plato si va lo primero. */
const FIRST = set('cocido fresa bread pastel pasta pan salsa crema tabla arroz cafe plato');
/** Ingredientes que, si van los primeros, son otro plato según lo que siga: «Berenjena rebozada», pero no «Berenjena» ni «Huevo y bacon». */
const HEADS = set('teriyaki tandoori agridulce pisto pate alcachofa esparrago berenjena melanzana melanzane calabacin pimiento champinon patata huevo merluza bacalao lubina dorada lenguado rodaballo pechuga lomo carrillera rabo salchicha chistorra verdura cochinillo guacamole provolone raclette');
const WAYS = new RegExp(`\\b(${[
  '(medi[oa]|1 2|cuarto de) pollo', 'pollo al ast', 'steak tartare?', 'perro caliente', 'bandeja paisa', 'bolit?as? de queso', 'rack de', 'pot pie',
  'a la (plancha|brasa|parrilla|sal|romana|andaluza|gallega|marinera|parmigiana|milanesa|naranja|pimienta|cazuela|bilbaina|vizcaina|piedra|cazadora|jardinera|espalda)', 'alla (parmigiana|milanese|romana|griglia|cacciatora|pizzaiola)', '\\w+ (agridulce|teriyaki|tandoori)|en (vinagre|pepitoria|adobo)', 'al (ajillo|vapor|horno|forno|pil pil|natural|limon|limone|whisky|marsala|roquefort|oporto|vino|carbon)', 'a feira',
  'en (su tinta|tempura|escabeche|salsa)', 'and chips', 'parmigiana di', 'club', 'quesos? (frito|fundido|variados|curados?)', 'pina natural', 'chili con', 'garlic bread', 'mac and cheese', 'burrata con',
].join('|')})\\b`);
const COOKED = /\b(asad|frit|rebozad|empanad|rellen|estofad|guisad|brasead|encebollad|glasead|confitad|gratinad|hervid|rot|estrellad|fried|grilled|roast(ed)?)([oa]s?)?\b/;
const ARTICLE = /^(el|las?|los|the|il) /, TITLE = /^(el|la|the|il) /, STYLE = /\b(agridulce|teriyaki|tandoori|club)\b/, PLAIN = /^\S+ (picantes?|trufad[oa]s?|ahumad[oa]s?|bbq|barbacoa|especial|deluxe|premium|xl|crispy)$/;
/** «La Secreto», «La Kebab», «La Nachos»: el artículo no es el del plato, así que habla de la hamburguesa o de la pizza. */
const ALIEN = /^la ((?!(risotto|perrito|bocadillo)\b)\w+o|kebab|durum|doner|entrecot|chuleton|costillar|tomahawk|jamon|curry|ramen|hummus|sushi|calamar|chipiron|mejillon|langostino|\w+[aeo]s)\b(?! de queso)/;
/** Y «La Costilla» o «La Presa», también: sin más, la carne le da nombre. */
const CUT = /^la (costilla|presa|pluma|entrana|pican(a|ha)|chuleta|cecina)$/;
/** Es el nombre de una hamburguesa o de una pizza: no dice que sea otro plato, ni una guarnición, ni una forma de cocinar que no les va. Ni un artículo delante ni un ingrediente suelto lo dicen. */
function ofHouse(name: string, titled: boolean) {
  const text = name.replace(ARTICLE, ''), all = text.split(' '), [head = ''] = text.split(/ (?:con|y|e) /), first = stem(all[0]!);
  // «Berenjena y miel», «Lomo ibérico y queso»: es la lista de lo que lleva.
  const parts = text.split(/ (?:y|e) /), foods = parts.length > 1 && (parts.every((x) => !x.includes(' ')) || parts.join(' ').split(' ').every((w) => KIND.has(stem(w))));
  // Unas patatas son la guarnición; una pizza de patata, no.
  if (DESSERT.test(name) || /^(patatas|fritas$)/.test(text)) return false;
  if (all.length === 1 && (HEADS.has(first) || STYLE.test(text) || COOKED.test(text))) return titled || text !== 'club';
  // «La Torre con patatas» lo es; «Pollo con patatas», no.
  const served = / con (tomate|pan|arroz|patatas?|ensalada|verduras?)\b/.test(text) && head.split(' ').some((w) => KIND.has(stem(w)));
  const other = all.some((w) => OTHER.has(stem(w)) && !(titled && NICKNAME.has(stem(w))) && !(foods && HEADS.has(stem(w))));
  const cooked = WAYS.test(titled && !KIND.has(first) ? text.replace(STYLE, '') : text) || COOKED.test(head.replace(/^frita /, ''));
  return !served && !other && !cooked && !FIRST.has(first) && (!HEADS.has(first) || PLAIN.test(text) || (foods && !/ patatas$/.test(text)) || (titled && !/ (a|al|en|con) /.test(text)));
}

/** Cantidades, artículos y presentaciones que van delante sin cambiar lo que es: «Media ración de…», «Brocheta de…». */
const LEAD = /^(((el|las?|los|un|una?s?|1 2|x?\d+|dos|tres|cuatro|mini|gran|mis?|nuestr[oa]s?|autentic[oa]s?|famos[oa]s?|doble|triple)|(medi[oa]|racion(es)?|porcion|trozo|tapas?|platos?|trio|duo|surtido|seleccion|degustacion|variado|combinado|bandeja|barco|cazuel(it)?a|wok(?= (de )?(tallarin|pasta|noodles|fideos|arroz))|pin(ch|tx)os?|bol(it)?as?|tarrinas?|cucuruchos?|vasitos?|patas?|tentaculos?|colas?|anillas|aros|virutas)( de)?|(crujientes?|tempura|brochetas?)( de)?(?! (arroz|jamon|queso|pasta)\b)|tabla de(?! (\w+ ){0,2}(jamon|cecina|embutido|iberico|queso|pate|ahumado|carne))) )+(?=\S)/;
/** Sin tildes, mayúsculas ni signos. Cada emoji es una palabra. */
export const plain = (s: string) => norm(s.replace(/½/g, ' 1/2 ')).replace(/\p{So}/gu, ' $& ').replace(/[^\p{L}\p{N}\p{So}]+/gu, ' ').trim().replace(/\b(w[ao]n) (?=t([aou](ns?)?)?$|t[aou]ns?\b)/g, '$1').replace(/\b(ph?ad|phat) ?th?(?=ai?$|ai\b)/g, 'pad th').replace(/\b(ph?ad|phat)(?=th?$)/g, 'pad ');
/** El nombre de un plato, además con las erratas corrientes corregidas. Lo que se busca no se corrige hasta ver que no hay nada: puede estar a medio escribir. */
export const clean = (s: string) => plain(s).split(' ').map(proper).join(' ');
export const core = (text: string) => text.replace(/(?!🍔)\p{So}/gu, ' ').replace(/\bpapa(?=s?\b)/g, 'patata').replace(/ +/g, ' ').trim().replace(LEAD, '');

/** Con chocolate o con helado, ni siquiera una croqueta deja de ser un postre. */
const DESSERT = /\b(nutella|nocilla|oreo|kinder|lotus|chuches|golosinas|gominolas?|vainilla|turron|chocolate|cacao|ganache|natillas)\b|\b(con|y) helado\b|\by mermelada\b/;
const SWEET = /\b(tarta|postre|flan|helado|brownie|coulant|tiramisu|mochi|sorbete|gelato)s?\b/;
/** Lo que a secas, si es un postre, es un dulce que se llama como un plato. */
const TREAT = /^(macarones\b|(macarr?on(es)?|pastas?|nidos?|saquitos?|tigres|quesadillas?|arro(z|s|ces))$)/;
export function familiesOf(name: string, category = '', course: Course = 'starter') {
  const whole = usual(clean(name)), text = core(whole).replace(FLAVOUR, ''), house = course !== 'main' || FLAVOUR.test(core(whole)) ? undefined : category === 'Italiana' && PIZZA.test(text) ? 'Pizzas' : HOUSE[category], titled = TITLE.test(whole);
  if (house && (ALIEN.test(whole) || CUT.test(whole)) && !DESSERT.test(whole) && !SWEET.test(whole)) return [house];
  if (house && TOPPING.test(text) && ofHouse(text, titled) && (!ORIGIN.test(text) || / y /.test(text))) return [house];
  if (house && SPICY.test(text) && ofHouse(text, titled) && ofHouse(whole, titled)) return [house];
  const said = SAID.reduce((t, [is, to]) => t.replace(is, to), text);
  const alike = FAMILIES.filter((f) => f.core.test(text));
  const fits = ({ core, of: always, fine, not, strict, sweet, italian }: Family) => {
    const of = italian && ITALIAN.includes(category) && !CUTS.test(said) ? italian : always;
    if (typeof not === 'function' ? not(said, category, whole, course) : not?.test(said)) return false;
    if (!of) return true;
    // Lo que queda del nombre, sin el resto de la palabra del núcleo.
    const rest = said.slice(core.exec(said)?.[0].length ?? 0).replace(/^\S+/, '').trimStart();
    if (sweet) { const { kinds } = madeOf(rest, true, fine); return !/\bsalad[oa]s?\b| (flambee?|azteca|alsaciana|campera|vegetal|marinera|pascualina|curry)\b/.test(said) && kinds.every((k) => k === 'fake' || of.includes(k)) && !(strict && madeOf(` ${rest}`.split(GARNISH)[0]!.trim(), false, fine).odd); }
    const { kinds, odd } = madeOf(` ${rest}`.split(GARNISH)[0]!.trim(), false, fine);
    const first = kinds.find((k) => k !== 'fake');
    return !DESSERT.test(said) && !kinds.includes('dessert') && (!first || of.includes(first)) && (!kinds.includes('fake') || of.includes('fake')) && !(strict && odd);
  };
  const label = alike.find(fits)?.label, kind = course === 'dessert' && (label === CURED || TREAT.test(text)) ? undefined : label, curry = CURRY.test(text) && !DESSERT.test(said);
  const dumpling = kind && ['Pasta', 'Empanadas'].includes(kind) && ASIAN.includes(category) && /^(raviol|empanadill)/.test(text) ? DUMPLINGS : kind;
  // Una carbonara es también pasta, y un arroz al curry, las dos cosas.
  if (dumpling || curry) return [dumpling === 'Pasta' && /carbonara|chabonara/.test(text) && 'Carbonara', dumpling, curry && 'Curry'].filter((x) => !!x) as string[];
  return house && !alike.length && ofHouse(text, titled) && ofHouse(whole, titled) ? [house] : [];
}

