import { norm } from './lib.ts';
import { KIND, set, stem, type Kind } from './foods.ts';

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
const GARNISH = / (?:con|sobre|en (?:su )?(?:salsa|tinta|escabeche)|rellen[oa]s? de|acompanad[oa]s?)(?: |$)/;
/** Lugares y maneras que pueden ir tras el «de» de un núcleo que engaña. */
const KNOWN = set(`casa temporada siempre toda dia chef mama autor lujo calidad primera bellota cebo recebo pata bodega jabugo guijuelo trevelez teruel dehesa huelva extremadura salamanca leon burgos avila segovia soria galicia asturias cantabria santander bilbao navarra aragon madrid barcelona valencia sevilla cadiz malaga cordoba granada andalucia mallorca menorca ibiza canarias reserva espana italia japon mexico argentina santiago belem boda cumpleanos campeonato diseno diez escandalo muerte vicio cine rechupete`);
const MEXICAN = /\b(mexican[oa]s?|tex mex|baja|ensenada|pastor|pibil|cochinita|carnitas?|birria|quesabirria|barbacoa|suadero|tinga|carne asada|achiote|arrachera|chipotle|jalapenos?|habanero|guacamole|pico de gallo|mole|huitlacoche|nopal(es)?|chicharron|gobernador|dorad[oa]s|res|lengua|totopos)\b/;
/** De qué está hecho. Un alimento lo dice tras un «de»; las carnes, los pescados y lo que imita, también sin él («Solomillo ibérico», «Costillas veganas»). Lo de detrás de «a», «y» o «en» acompaña. */
function madeOf(text: string, all = false, fine?: Set<string>) {
  const kinds: Kind[] = [];
  let prev = '', article = false, odd = false;
  for (const w of text.split(' ')) {
    if (/^(el|las?|los|le|su|mi|nuestr[oa]|tres|cuatro|buen[oa]?)$/.test(w)) { article = true; continue; }
    const kind = KIND.get(stem(w)), of = prev === 'de';
    if (kind && !fine?.has(stem(w)) && (all || of || (!/^(a|al|alla|y|e|i|o|en|estilo)$/.test(prev) && ([...MEAT, ...SEA, 'dessert', 'fake'].includes(kind))))) kinds.push(kind);
    odd ||= of && !article && !kind && !fine?.has(stem(w)) && !KNOWN.has(stem(w)) && !MEXICAN.test(w) && !/^\d+$/.test(w);
    article = w === 'del'; prev = /^(del?|di|of)$/.test(w) ? 'de' : w;
  }
  return { kinds, odd };
}
/** `of`: de qué puede ser, además de `fine`. `sweet`: es un postre; cuenta todo lo que nombre, también lo que acompaña. `strict`: el núcleo solo engaña. `not`: lo demás que lo convierte en otra cosa. */
interface Family { label: string; core: RegExp; of?: Kind[]; fine?: Set<string>; not?: RegExp | ((text: string, category: string) => boolean); strict?: true; sweet?: true }
const ASIAN = ['China', 'Japonesa', 'Tailandesa', 'Sushi'];
const CHEESES = 'quesos?|queixo|idiazabal|cabrales|payoyo|manchego|roquefort|gorgonzola|brie|camembert|comte|parmesano|mascarpone|philadelphia';
const GRILL = 'Chuletón y carnes a la brasa';
/** Verduras y demás de que se rellena la pasta. Otras, como el pepino, son lo que envuelve. */
const STUFFING = 'espinaca acelga grelo hongo boletus champinon alcachofa esparrago triguero verdura puerro cebolla pisto pesto trufa cocido huevo rustido ragu bolonesa';
export const FAMILIES: Family[] = [
  // En inglés el núcleo va detrás: «Bacon cheeseburger».
  { label: 'Hamburguesas', core: /^(hamburgues|(?!(de|del|con|y|al?|en|para|salsa|pan)\b)(\w+ ){0,3}\w*burgu?ers?\b)|🍔/u, of: SAVOURY, not: /^(\S+ )*(salsa|sauce|pan|buns?|patatas?|fries|menu|ensalada|salad|pizza|calzone|nachos|tacos?|croquetas?|empanad\w+|gyozas?|dumplings?|quesadillas?|tequenos|rollitos?|huevos|arroz|pasta|tostada|tarta|sandwich|bocad\w+|bocata|bowl|wrap|burrito|perrito|sushi|ramen|de|con|y) (\S+ )*\w*burgu?ers?\b|burgu?ers? (salsa|sauce|bowl|buns?|fries)\b/ },
  { label: 'Hamburguesas', core: /^smash\b/, of: [...MEAT, 'cheese'], strict: true, not: /^smash (de |the |sweet )?(fries|peas|potato|patata|tomat|avocado|aguacate|pepino|cucumber|pumpkin|berr|banana|cookie|dessert|(corn|mango|fruit|passion|ginger|and)\b)|\bbowl\b/ },
  { label: 'Pizzas', core: /^(pizz(a|eta|etta|ita)s?|calzones?)\b/, not: /^\S+ (burger|fries|rolls?|balls|dog|sauce|de frutas?)\b|\bpostre\b|\b(nutella|nocilla|oreo|kinder|dulces?|chuches|golosinas|gominolas?)\b|^\S+ (de|con) (chocolate|helado)\b/ },
  { label: 'Croquetas', core: /^([ck]ro(qu|k|ck)et|cocret)/, of: SAVOURY },
  { label: 'Tarta de queso', core: new RegExp(`^((tart(a|ita)s?|pastel) (((?!de |con )\\w+ ){0,2}(de (crema de )?)?((dos|tres|cuatro|\\d+) )?(${CHEESES})|((al )?estilo )?(de )?(la )?vina|(quemada )?((al )?estilo )?vasca)|((?!(de|con|y|helado|batido|brownie|galleta|cookie|crepe|gofre|mousse|copa|donut|torrija|coulant|salsa)\\b)\\w+ ){0,2}cheese ?cakes?)\\b`), of: [...PUDDING, 'legume'], not: /cheese ?cakes? ((milk ?)?shake|ice cream|rolls?)\b/, sweet: true },
  { label: 'Otras tartas', core: /^(tart(a|e|ita)s?\b|(carrot|chocolate|lemon|red velvet) cake|((key )?lime|lemon|apple|pecan|pumpkin|banoffee|cherry) pie|red velvet|pastel(es)?(?= (de )?((dos|tres|mousse de) )?(chocolates?|nata|crema( pastelera|$)|vasco|belem|manzana|zanahoria|limon|naranja|fresas?|coco|cafe|almendras?|nueces|avellanas?|yogur|galletas?|leches|cumpleanos)\b))/, of: PUDDING.filter((k) => k !== 'grain'), fine: set('arroz hojaldre huevo yema brioche pan'), strict: true, sweet: true },
  { label: 'Tiramisú', core: /^tirami\w*/, of: PUDDING, sweet: true }, { label: 'Torrija', core: /^torrijas?\b/, of: PUDDING, sweet: true }, { label: 'Crema catalana', core: /^crem[ae] (catalana|brulee)/, of: PUDDING, sweet: true },
  { label: 'Brownie y coulant', core: /^((chocolate )?(brownies?|coulants?)|volcan de chocolate|(chocolate )?fondant(?= de (chocolate|pistacho|avellana|turron)| con|$))/, of: ['sweet', 'dessert', 'fruit'], sweet: true },
  { label: 'Helados', core: /^((copas? de )?helados?|gelatos?|sorbetes?|ice cream)\b/, of: PUDDING, sweet: true }, { label: 'Mochis', core: /^mochis?\b/, of: PUDDING, sweet: true }, { label: 'Flan', core: /^flan(es)?\b/, of: PUDDING, sweet: true },
  // Antes que las empanadas y la pasta.
  { label: 'Gyozas y dumplings', core: /^(((pork|crispy|fried) )?(g[yi]oza|dumpling|w[oa]nt[oau]n)|dim ?sum|xiao ?long ?bao|s(iu|hu|hao) ?mai|har? ?(kao|gao|gow)|jiaozi|pot ?stickers?)/, of: SAVOURY, not: /^\S+ ((en )?sopa|soup|noodles|mein)\b/ },
  { label: 'Gyozas y dumplings', core: /^(empanadill|raviol)\w*(?=( .*)? (al vapor|a la plancha)\b| (chin|japones|corean|pekin|frit)|.* frit)/, of: SAVOURY },
  { label: 'Pad thai', core: /^((fideos|tallarines|noodles) )?ph?a[dt] ?thai/, of: SAVOURY },
  // Unos «tallarines de sepia» son sepia cortada; unos «raviolis de calabaza», pasta rellena, y unos «de pepino», pepino.
  { label: 'Pasta', core: /^(carbonara|chabonara|amatriciana|puttanesca|cacio e pepe|e?spar?gh?u?ett?(i|oni)|tag?liatt?el|tagliolin|trofie|ziti\b|tonn?arell|rig[ao]t+on|rigat|mezz[ei] (manich|rigat|penn)|tortiglion|macarron(es)?\b|maccheron|mac (and )?cheese\b(?! (balls|bites))|fett?ucc?in|fett?uchin|linguin|bavett(e|ine)\b|bigoli\b|scialatiell|capp?ellini|penn(e|ette)\b|papp?ardel|bucatt?in|orecc?h?iet|fusill?i|farfall|paccheri|cavatell|conchigli(e|oni)|cas[ae]recc|garganell|strozzapret|calamarat|mafaldin|maltagliat|trenette|pici\b|tallarin(es)?\b|vermicell|fregola)/, of: [], fine: set('arroz huevo espelta trufa hongo boletus carne marisco gamba langostino'),
    // «Bavette» también es un corte de carne, y los tallarines de un asiático no son comparables con los de un italiano.
    not: (text, category) => /^macarron (de|salado|rellen\w+)\b|\bcolores\b|^bavett\w+ .*\b(brasa|parrilla|plancha|chimichurri|madurad[oa]|black|steak|patatas)\b/.test(text) || (/^(tallarin|vermicell)/.test(text) && (ASIAN.includes(category) || /\b(chin[oa]s?|thai|tailandes(es)?|japones(es)?|oriental(es)?|asiatic[oa]s?|udon|soba)\b/.test(text))) },
  { label: 'Pasta', core: /^(raviol|tortel|gnocch|noquis?\b|capp?ell(etti|acc)|agnolotti|culurgion|mezzelun|sorrentino)\w*/, of: [...MEAT, ...SEA, 'cheese', 'fake'], fine: set(`${STUFFING} patata calabaza`), strict: true, not: /^\S+ de salmon\b|\b(sandia|mango|melon|membrillo|miel|mermelada|fresas?|frambuesas?|frutas?|cebolla (\w+ )?y manzana)\b/ },
  { label: 'Pasta', core: /^(fagott?in|sacch?ett|sacott?in|fiocch?i)\w*/, of: [...MEAT, ...SEA, 'cheese', 'fake'], fine: set(`${STUFFING} patata calabaza pera`), strict: true },
  // Los saquitos, los nidos y los medallones suelen ser de otra cosa: de hojaldre, de patata, de solomillo.
  { label: 'Pasta', core: /^saquitos?\b/, of: ['cheese'], fine: set('pasta pera trufa hongo boletus foie'), strict: true, not: (text, category) => ASIAN.includes(category) || /\b(filo|phyllo|brick|wonton|crujientes?|frit[oa]s?)\b/.test(text) },
  { label: 'Pasta', core: /^nidos?\b/, of: [], fine: set('pasta tagliatelle tallarin tallarines espagueti espaguetis fettuccine'), strict: true, not: (text, category) => ASIAN.includes(category) || /\b(crujientes?|frit[oa]s?|filo|brick)\b/.test(text) },
  { label: 'Pasta', core: /^medallon(es)? de pasta\b/, not: /pasta (de|filo|brick)\b/ },
  { label: 'Pasta', core: /^(lasa[gn]\w*( de berenjenas?)?|crespell\w*|can+el+on\w*)/, of: [...MEAT, ...SEA, 'cheese', 'fake'], fine: set(STUFFING), not: /^can\S+ de salmon\b|\bsinpasta\b|\bcrud[oa]\b|\b(sandia|mango|melon|membrillo|miel|mermelada|fresas?|frambuesas?|frutas?|cebolla (\w+ )?y manzana)\b/ },
  { label: 'Pasta', core: /^pasta\b/, of: ['beast', 'fake'], fine: set('huevo espelta trufa hongo marisco gamba'), strict: true, not: /^pastas? (de )?(te|sal|almendras?|pistacho|filo|phyllo|brick|hojaldre|kataifi|curry|miso|sesamo|aceitunas?|olivas|azucar|choux|brisa|quebrada|anchoas?|ajo|tomate|aguacate|soja|datiles|gambas?|chile)\b/ },
  { label: 'Arroces', core: /^(rossejat|paell(a|ita)s?\b|fideua|riss?ott?o)/, of: [...SAVOURY, 'fruit'], not: /^\S+ de (quinoa|trigo|cebada|espelta|apio|coliflor|konjac)\b/ },
  { label: 'Arroces', core: /^arro(z|s|ces)\b/, of: SAVOURY, not: /\b(leche|llet|crema(?! agria)|nata|mango|canela|azucar|miel|fresas?|frutas?|caramelo|galletas?|sirope|toffee|merengue|almibar|mermelada|compota|dulces?|dudua)\b|^arroz (de (coliflor|brocoli|konjac|nabo|repollo|calabacin|palmito|quinoa|lentejas)|inflado|soplado)\b/ },
  { label: 'Ramen', core: /^((sopa (de )?)?ramen|(shoyu|shio|miso|spicy) ramen|tonkotsu|tantanmen)\b/, of: SAVOURY },
  { label: 'Sushi', core: /^(sushi(?! (burger|burrito|tacos?|pizza|donut|sandwich|bowl)\b)|nigu?iri|((?!(de|con|y|salsa|ensalada|tartar|tacos?|bowl|poke)\b)\w+ ){0,2}(?!haru)\w*makis?\b|gunkan|chirashi|(california|dragon|rainbow|philadelphia|(spicy )?(tuna|salmon)) rolls?\b)/, of: SAVOURY },
  { label: 'Sushi', core: /^sashimi/, of: SEA.concat('beast') },
  { label: 'Baos', core: /^(pan )?baos?\b/, of: SAVOURY },
  // «Tacos de atún» pueden ser dados de atún: hace falta que el nombre o la cocina digan que es mexicano.
  { label: 'Tacos', core: /^tacos?\b/, of: SAVOURY, strict: true, not: (text, category) => category !== 'Mexicana' && !MEXICAN.test(text) && madeOf(text.slice(5)).kinds.some((k) => k !== 'fake') && !/^tacos? de (gambas?|langostinos?|camaron(es)?)\b/.test(text) },
  { label: 'Nachos', core: /^nachos?\b/, of: SAVOURY }, { label: 'Quesadillas', core: /^quesadillas?\b/, of: SAVOURY, not: /^\S+ (herren|gomer|salvador|de (la gomera|lanzarote|el hierro))/ },
  { label: 'Tortilla de patata', core: /^tortillas? ?((de )?patatas?\b(?! dulce)|(\w+ )?espanola|((de betanzos|vaga|casera|jugosa|clasica|tradicional|paisana|poco hecha|trufada) ?)*((con|sin|y) (cebolla|trufa|callos|chorizo|pimientos|alioli)\b|$))/, not: (text, category) => category === 'Mexicana' && !/patata|espanola/.test(text) },
  { label: 'Patatas bravas', core: /^(patat[ae]s? ((con|en) (salsa )?|a la )?brav[ae]s?|brav[ae]s)\b/, not: /^bravas (de|del) (?!((la|mi) (casa|abuela)|patatas?|siempre|chef|dia)\b)/ },
  { label: 'Ensaladilla', core: /^ensalad(ill)?a rusa|^ensaladilla/ }, { label: 'Ensaladas', core: /^(ensaladas?\b|(caesar|cesar|greek) salad)/, not: /^\S+ de (fruta|frutos rojos)/ }, { label: 'Hummus', core: /^humm?us/, of: SAVOURY },
  { label: 'Empanadas', core: /^empanad(a|illa)s?\b/, of: SAVOURY.filter((k) => k !== 'root'), fine: set('calabaza') }, { label: 'Gildas', core: /^gildas?\b/ },
  { label: 'Jamón y cecina', core: /^(jamon|cecina)\b/, of: ['beast'], fine: set('campo'), strict: true, not: /\b(asad|cocid|brasead|glasead|frit|rebozad|empanad|estofad|guisad|confitad|caramelizad|mechad|rellen|hervid|prensad|batid|hilad|ahumad|rustid|hojaldrad|barnizad|saltead|gratinad|hornead|rosad|encurtid)[oa]s?\b|\b(york|praga|glase|caliente|a (fuego|los)|al (?!corte|estilo)\w+|a la|en (?!lonchas|virutas)\w+|dulce|navideno|de (cordero|ciervo|jabali|jabato|corzo|cabra|cabrito|oveja|ternera|conejo|toro|res))\b|^jamon (y )?(queso|huevos?)\b|con (huevos?|pina|patatas|endivias|guisantes|habas|salsa de ciruelas)\b/ },
  { label: 'Jamón y cecina', core: /^tabla (\w+ ){0,2}(jamon|cecina|embutido|iberico)s?\b/, not: /york|cocido/ },
  { label: 'Pulpo', core: /^pulp(o|ito)s?\b/, of: [] }, { label: 'Calamares y chipirones', core: /^(calamar(es)?|chipiron(es)?|rabas|puntill(a|ita)s|chopitos?)\b/, of: ['seafood'] }, { label: 'Gambas y langostinos', core: /^(gamb(as?|on|ones|itas)|langostinos?)\b/, of: ['seafood'], not: /^\S+ y verduras?\b/ },
  { label: 'Vieiras y zamburiñas', core: /^(vieiras?|zam?[bm]?[ui]rinas?|zambirinas?|volandeiras?)\b/, of: [] }, { label: 'Mejillones', core: /^mejillon(es)?\b/, of: ['seafood'] }, { label: 'Mejillones', core: /^tigres\b/, of: ['seafood'], strict: true, not: /bizcochad/ }, { label: 'Ostras', core: /^ostras?\b/, of: [], not: /\b(castilla|montana|praderas?|prado)\b/ },
  { label: GRILL, core: /^(chulet(on|ones|as?|illas?|itas?)|txulet(on|a|as)|entrecot(e|s|es)?|entrecotte|solomill(o|os|ito|itos)|churrasco|bife|pican(a|ha)|tomahawk|rib ?eye|entranas?|lomo (alto|bajo)|asado de tira|t ?bone)\b/, of: ['beast'], not: /\byork\b/ },
  { label: GRILL, core: /^(presa|secretos?|pluma)\b/, of: ['beast'], strict: true, not: /^(secretos? (de (la|mi) (casa|abuela|mama|vida)|del (chef|cocinero)|a voces|mejor guardado)|presa facil|pluma estilografica)\b/ },
  { label: 'Costillas', core: /^(costill(a|as|ar|ares|itas)|((bbq|baby back|pork|spare) )?ribs)\b/, of: ['beast'], not: /\b(marin[oa]s|verdes)\b/ }, { label: 'Alitas', core: /^(alitas?|((chicken|buffalo|bbq|hot) )?wings)\b/, of: [], fine: set('pollo chicken gallina') },
  { label: 'Pollo rebozado', core: /^(((tori|chicken) (no )?)?karaage|(chicken )?(nuggets|tenders)|chicken (fingers|strips)|((korean|southern|crispy) )?fried chicken|pollo (crispy|crujiente|rebozado|empanado|frito|karaage)|(tiras|fingers|lagrimas)( crujientes)? de pollo)\b/, of: ['bird'], not: /\b(sandwich|wrap|burrito|bowl|salad|bocadillo|bocata)\b/ },
  { label: 'Kebab', core: /^((iskender|adana|shish|doner|plato|rollo|pollo|ternera) )?(keba[bp]s?|durum|sh?awarma|doner)\b/, of: SAVOURY },
];
/** Lo que está hecho al curry lo dice antes de cualquier «con»: «Nuggets con salsa curry» no. */
const CURRY = /^(((pollo|chicken|pechuga|pavo|pato|cordero|ternera|cerdo|carne|albondigas|gambas?|langostinos?|mejillones|calamares|pescado|merluza|rape|salmon|bacalao|verduras?|garbanzos|lentejas|tofu|berenjenas?|arroz|ramen|pad ?thai|udon|fideos|noodles|tallarines)( (?!con |y |salsa |mayonesa |pasta )\w+){0,3}? )?((al|con|de|en|en salsa|en salsa de) )?(curry\b(?! wurst)|tikka masala|korma\b|vindaloo|rogan josh)|((red|green|yellow|thai|katsu) )curry\b|butter chicken)/;
/** En una hamburguesería o una pizzería, todo principal es una hamburguesa o una pizza («La Torre»), también si no se conoce, salvo que su nombre diga que es otra cosa. */
const HOUSE: Record<string, string> = { Hamburguesería: 'Hamburguesas', Pizzería: 'Pizzas' };
/** Ahí, lo que también es un ingrediente o una salsa les da nombre («Gambas y ajo», «Carbonara»), salvo que diga cómo está hecho o de dónde es. */
const TOPPING = /^((la |autentica )?(carbonara|chabonara|amatriciana|puttanesca|cacio e pepe)|jamon|cecina|gamb|langostin|pulp|calamar(?!at|\w* del? campo)|chipiron|vieira|zamb|mejillon|gildas?\b|pollo (crispy|crujiente|al curry|curry)|curry\b)/;
const ORIGIN = /\b(iberic[oa]s?|serrano|cocido|york|vegan[oa]s?|de)\b/;
/** Otros platos, postres, guarniciones y bebidas: basta con que el nombre lleve una de estas palabras. */
const OTHER = set(`agua vino cerveza refresco zumo copa gazpacho salmorejo ajoblanco smashed corn mazorca tarta tartar tartare steak cheesesteak quiche sopa soup caldo minestrone menu perrito dog hotdog sandwich sandwiches tosta tostada montadito pepito croissant bikini bocadillo bocata bagel wrap burrito fajita enchilada chili arepa cachapa tortilla tortita carpaccio ceviche tataki poke bowl
  milanesa cotoletta escalope escalopa escalopin scaloppine scaloppina scalopine cachopo filete sanjacobo flamenquin albondiga polpetta polpette meatball meatloaf codillo choripan provolone provoleta focaccia bruschetta crostini antipasto antipasti arancini arancino suppli caponata tequeno guacamole aro arito ring fries chip potato wedge stick popper finger nugget tender coleslaw poutine pickle brocheta skewer tempura wok parrillada falafel panini pita kebab
  saltimbocca vitello vitel tonnato tone ossobuco osobuco tagliata porchettina straccetti involtini melanzane polenta ribollita salpicon bunuelo rollito samosa roti goulash estofado stroganoff strogonoff caldereta guiso revuelto potaje moussaka musaka couscous cuscus noodles udon yakisoba fideo pure ratatouille entremeses lenteja garbanzo fabada fabe callo molleja marmitako suquet zarzuela mariscada percebe torrezno fritura paletilla cochinillo muslo pierna carrillada magret confit salad insalata
  bistecca medallon piadina panuozzo panzerotto panzerotti zuppa salchipapa frankfurt reuben campero serranito lobster brisket pincho pintxo moruno espeto raxo palomita
  raclette fondue parmentier timbal milhojas tartaleta tamal pozole elote anticucho tiradito aguachile chilaquile sope patacon mollete feijoada tabule kibbeh tzatziki souvlaki gyro gyros dolmade tajine tagine pastela khachapuri khinkali naan pakora paneer raita biryani masala
  rollo harumaki onigiri takoyaki okonomiyaki yakitori tonkatsu edamame bibimbap bulgogi satay pho laksa ensopado currywurst bratwurst schnitzel pretzel pierogi borsch shakshuka lahmacun borek meze croque escargot vichyssoise porrusalda coctel vermut
  postre fruta mousse natillas yogur gofre waffle crepe pancake batido milkshake shake smoothie cookie donut donuts muffin sundae panna cotta cannoli cannolo zabaione semifreddo affogato profiterol profiteroles panettone cassata baba zeppole sfogliatella pannacotta cuajada churro bizcocho macedonia sorbet filloa pestino baklava tocinillo ensaimada quesada sobao goxua teja quesillo alfajor crumble strudel hojaldre macaron coulis granizado carajillo semifrio bavarois pudin`);
/** Ingredientes que solo son otro plato si van los primeros: «Berenjena a la parmesana», pero no «Bacon y huevo». */
const FIRST = set('cocido fresa pisto bread pate alcachofa esparrago berenjena calabacin pimiento champinon pastel pasta pan patata salsa crema huevo merluza bacalao lubina dorada lenguado rodaballo pechuga lomo carrillera rabo salchicha chistorra verdura tabla arroz cafe plato');
const WAYS = new RegExp(`\\b(${[
  '(medi[oa]|1 2|cuarto de) pollo', 'pollo al ast', 'perro caliente', 'bandeja paisa', 'bolit?as? de queso', 'rack de', 'pot pie',
  'a la (plancha|brasa|parrilla|sal|romana|andaluza|gallega|marinera|parmesana|milanesa|naranja|pimienta|cazuela|bilbaina|vizcaina|piedra|cazadora|jardinera|espalda)', 'alla (parmigiana|milanese|romana|griglia|cacciatora|pizzaiola)', 'agridulce|teriyaki|tandoori|en (vinagre|pepitoria|adobo)', 'al (ajillo|vapor|horno|forno|pil pil|natural|limon|limone|whisky|marsala|roquefort|oporto|vino|carbon)', 'a feira',
  'en (su tinta|tempura|escabeche|salsa)', 'and chips', 'parmigiana di', 'club', 'quesos? (frito|fundido|variados|curados?)', 'pina natural', 'chili con', 'garlic bread', 'mac and cheese', 'burrata con',
].join('|')})\\b`);
const COOKED = /\b(asad|frit|rebozad|empanad|rellen|estofad|guisad|brasead|encebollad|glasead|confitad|gratinad|hervid|fried|grilled|roast(ed)?)([oa]s?)?\b/;
/** Es el nombre de una hamburguesa o de una pizza: no dice que sea otro plato, ni una guarnición, ni una forma de cocinar que no les va. */
function ofHouse(text: string) {
  const all = text.split(' '), [head = ''] = text.split(/ (?:con|y|e) /);
  // «La Torre con patatas» lo es; «Pollo con patatas», no.
  const served = / con (tomate|pan|arroz|patatas?|ensalada|verduras?)\b/.test(text) && head.split(' ').some((w) => KIND.has(stem(w)));
  return !served && !DESSERT.test(text) && !FIRST.has(stem(all[0]!)) && !all.some((w) => OTHER.has(stem(w))) && !WAYS.test(text) && !COOKED.test(head);
}

/** Cantidades, artículos y presentaciones que van delante sin cambiar lo que es: «Media ración de…», «Brocheta de…». */
const LEAD = /^(((el|las?|los|un|una?s?|1 2|x?\d+|dos|tres|cuatro|mini|gran|mis?|nuestr[oa]s?|autentic[oa]s?|famos[oa]s?|doble|triple)|(medi[oa]|racion(es)?|porcion|trozo|tapas?|platos?|trio|duo|surtido|seleccion|degustacion|variado|combinado|bandeja|barco|cazuel(it)?a|wok(?= (de )?(tallarin|pasta|noodles|fideos|arroz))|pin(ch|tx)os?|bol(it)?as?|tarrinas?|cucuruchos?|vasitos?|patas?|tentaculos?|colas?|anillas|aros|virutas)( de)?|(crujientes?|tempura|brochetas?)( de)?(?! (arroz|jamon|queso|pasta)\b)|tabla de(?! (\w+ ){0,2}(jamon|cecina|embutido|iberico|queso|pate|ahumado|carne))) )+(?=\S)/;
/** Sin tildes, mayúsculas ni signos. Cada emoji es una palabra. */
export const clean = (s: string) => norm(s).replace(/\p{So}/gu, ' $& ').replace(/[^\p{L}\p{N}\p{So}]+/gu, ' ').trim();
export const core = (text: string) => text.replace(/(?!🍔)\p{So}/gu, ' ').replace(/\bpapa(?=s?\b)/g, 'patata').replace(/ +/g, ' ').trim().replace(LEAD, '');

/** Con chocolate o con helado, ni siquiera una croqueta deja de ser un postre. */
const DESSERT = /\b(nutella|nocilla|oreo|kinder|lotus|chuches|golosinas|gominolas?|vainilla|turron|chocolate|cacao|ganache|natillas)\b|\b(con|y) helado\b|\by mermelada\b/;
export function familiesOf(name: string, category = '', main = false) {
  const whole = clean(name), text = core(whole), house = HOUSE[category];
  if (house && TOPPING.test(text) && ofHouse(text) && (!ORIGIN.test(text) || / y /.test(text))) return main ? [house] : [];
  const plain = SAID.reduce((t, [is, to]) => t.replace(is, to), text);
  const alike = FAMILIES.filter((f) => f.core.test(text));
  const fits = ({ core, of, fine, not, strict, sweet }: Family) => {
    if (typeof not === 'function' ? not(plain, category) : not?.test(plain)) return false;
    if (!of) return true;
    // Lo que queda del nombre, sin el resto de la palabra del núcleo.
    const rest = plain.slice(core.exec(plain)?.[0].length ?? 0).replace(/^\S+/, '').trimStart();
    if (sweet) { const { kinds } = madeOf(rest, true, fine); return !/\bsalad[oa]s?\b| (flambee?|azteca|alsaciana|campera|vegetal|marinera|pascualina|curry)\b/.test(plain) && kinds.every((k) => k === 'fake' || of.includes(k)) && !(strict && madeOf(` ${rest}`.split(GARNISH)[0]!.trim(), false, fine).odd); }
    const { kinds, odd } = madeOf(` ${rest}`.split(GARNISH)[0]!.trim(), false, fine);
    const first = kinds.find((k) => k !== 'fake');
    return !DESSERT.test(plain) && !kinds.includes('dessert') && (!first || of.includes(first)) && (!kinds.includes('fake') || of.includes('fake')) && !(strict && odd);
  };
  const kind = alike.find(fits)?.label, curry = CURRY.test(text) && !DESSERT.test(plain);
  const dumpling = kind && ['Pasta', 'Empanadas'].includes(kind) && ASIAN.includes(category) && /^(raviol|empanadill)/.test(text) ? 'Gyozas y dumplings' : kind;
  // Una carbonara es también pasta, y un arroz al curry, las dos cosas.
  if (dumpling || curry) return [dumpling === 'Pasta' && /carbonara|chabonara/.test(text) && 'Carbonara', dumpling, curry && 'Curry'].filter((x) => !!x) as string[];
  return main && house && !alike.length && ofHouse(text) && ofHouse(whole) ? [house] : [];
}

