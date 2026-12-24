import type { GroupData, Plate, Visit } from '../shared/types.ts';
import { plateScore } from '../shared/scoring.ts';
import { byScore, mean, norm, placeKey } from './lib.ts';

/**
 * Familias para comparar platos parecidos aunque cada uno los escriba a su manera.
 * La decide el núcleo del plato, que es cómo empieza el nombre sin lo de `LEAD`. Hay dos clases:
 * - Seguros: lo que siga casi nunca cambia lo que es («Hamburguesa de…», «Paella de…»). `not` son las pocas excepciones.
 * - Delicados, los que tienen `only`: puede seguir cualquier cosa que los cambie («Costillas de maíz», «Jamón asado»), así que cada palabra tiene que ser de esa lista. La guarnición («con…», «en salsa…», «rellenos de…») no cuenta.
 * En la duda, ninguna: que falte un plato confunde menos que verlo donde no es.
 */
const FISH = 'atun|bonito|ventresca|salmon|trucha|merluza|bacalao|pescados?|rape|lubina|dorada|corvina|rodaballo|cabracho|sardinas?|anchoas?|boqueron(es)?|anguila|toro|pez mantequilla|ikura|cazon';
const SEAFOOD = 'mariscos?|pulp(o|itos?)|sepia|calamar(es)?|chipiron(es)?|gamb(as?|on|ones)|langostin(os?|es)|langosta|bogavante|cigalas?|carabineros?|camaron(es)?|cangrejo|centoll[oa]|txangurro|erizos?|mejillon(es)?|almejas?|berberechos?|navajas|vieiras?|zamburinas?|ostras?|vongole|mare|frutti|senyoret|senorito';
const MEAT = 'carnes?|pollo|pavo|pato|conejo|perdiz|ternera|vaca|buey|wagyu|angus|cerdo|cochinillo|cordero|lechazo|lechal|cabrito|jabali|ciervo|rabo|toro|chuleton|carrilleras?|carrillada|costillas?|costillar|secreto|presa|pluma|lengua|oreja|magret|foie|jamon|iberic[oa]s?|cecina|bacon|panceta|morcilla|chorizo|sobrasada|butifarra|salchichas?|salsiccia|guanciale|mortadela|prosciutto|embutidos?|criolla|pulled|pork|chashu|bolonesa|ragu|cinghiale|chicken|beef';
const VEGETABLES = 'verduras?|vegetal(es)?|puerros?|cebollas?|calabacin|espinacas?|grelos|setas?|hongos|boletus|champinon(es)?|funghi|berenjenas?|huerta|alcachofas?|esparragos?|trigueros|tomates?|pomodoro|pimientos?|patatas?(?! dulce)|brocoli|aguacate|ajos?|ajetes|guisantes|maiz|humita|pisto|kimchi|tofu|algas?|aceitunas?|pepino';
/** Valen para un plato y para un postre. */
const EITHER = 'vegan[oa]s?|vegetarian[oa]s?|calabaza|trufas?|tartufo|pinones|pasas|nueces|zanahoria|remolacha';
const CHEESE = 'quesos?|cheese|formaggi|idiazabal|cabrales|payoyo|manchego|roquefort|gorgonzola|brie|camembert|comte|parmesano|mascarpone|philadelphia|ricott?a|burrata|mozzarella|cheddar|oaxaca|requeson|torta|casar|cabra|oveja|azul|azules|asturianos';
/** Cómo se presenta, cuánto, de quién y de dónde. */
const STYLE = 'sin (gluten|lactosa|cebolla|hueso|espinas)|a|al|alla|all|ai|e|i|y|o|de|del|di|d|el|la|las|los|le|lo|en|su|sus|un|una|para|por|muy|mas|poco|estilo|receta|casa|caser[oa]s?|dia|chef|temporada|abuela|mama|nonna|pueblo|siempre|toda|vida|tradicional(es)?|clasic[oa]s?|autentic[oa]s?|especial(es)?|variad[oa]s?|mixt[oa]s?|surtid[oa]s?|divers[oa]s?|artesan[oa]s?|artesanal(es)?|fresc[oa]s?|gourmet|premium|grandes?|pequen[oa]s?|mini|medi[oa]s?|dobles?|racion|tapa|plato|nuestr[oa]s?|mi|mis|personas?|dos|tres|cuatro|\\d+|uds?|unidades|kg|gr|g|galicia|galleg[oa]s?|asturias|cantabri[ac]o?|santander|santona|bilbao|pais|vasc[oa]s?|navarra|leon|burgos|avila|soria|segovia|salamanca|madrid|barcelona|valencia|valencian[oa]s?|denia|palamos|huelva|sanlucar|garrucha|cadiz|malaga|motril|sevilla|cordoba|andalucia|extremadura|teruel|aragon|canarias|mallorca|menorca|ibiza|italia|italian[oa]s?|japon|japones(a|as|es)?|chin[oa]s?|corean[oa]s?|thai|frances(a|as|es)?|argentin[oa]s?|mexican[oa]s?|arcade|gillardeau|valdeon';
/** Cómo se hace, sin que deje de ser lo que era. */
const COOKED = 'plancha|brasas?|barbacoa|bbq|parrilla|grill|horno|vapor|carbon|lena|piedra|sal|pimienta|robata|josper|wok|baja|temperatura|natural(es)?|asad[oa]s?|frit[oa]s?|crujientes?|crispy|rebozad[oa]s?|empanad[oa]s?|tempura|tempurizad[oa]s?|gabardina|gratinad[oa]s?|marinad[oa]s?|adobad[oa]s?|guisad[oa]s?|estofad[oa]s?|encebollad[oa]s?|escabeche|escabechad[oa]s?|glasead[oa]s?|lacad[oa]s?|confitad[oa]s?|brasead[oa]s?|ahumad[oa]s?|flambead[oa]s?|cocid[oa]s?|salsa|tinta|ajillo|ajada|ajo|limon|perejil|mantequilla|miel|mostaza|mojo|whisky|vino|blanco|cava|sidra|oporto|pil|picantes?|suaves?|dulces picantes|romana|andaluza|gallega|feira|marinera|vinagreta|belga|provenzal|bilbaina|vizcaina|diabla|olivo|oriental|buffalo|teriyaki|chimichurri|tigre|rellen[oa]s?|troceado|jugos[oa]s?|tiern[oa]s?|melos[oa]s?|suculent[oa]s?';
/** Acompañan («al limón»), pero «de limón» es otra cosa. */
const FLAVOUR = / de (sal|salsa|pimienta|tinta|ajo|limon|perejil|mantequilla|miel|mostaza|mojo|whisky|vino|blanco|cava|sidra|oporto|curry|crema|carbon|lena|piedra)\b/;
const SAVOURY = [STYLE, COOKED, FISH, SEAFOOD, MEAT, VEGETABLES, EITHER, CHEESE, 'rellenos?|gratinad[oa]s?|saltead[oa]s?|mechad[oa]|picad[oa]|madurad[oa]|lomo|solomillo|sesamo|curry|crema|bechamel|huevo|frit[oa]s?|espanola|pesto|arroz|pasta|garbanzos|lentejas'].join('|');
const SWEET = [STYLE, 'quesos?|chocolates?|cacao|mantequilla|catalana|tarta|nata|crema|pastelera|inglesa|vainilla|caramelo|caramelizad[oa]s?|toffee|dulce|leche|leches|merengue|merengada|merengad[oa]s?|galletas?|bizcocho|hojaldre|mousse|trufa|cafe|te( verde)?|matcha|turron|praline|gianduja|canela|miel|azucar|mermelada|coulis|almibar|yema|huevo|horneada|horno|fri[oa]|caliente|templad[oa]s?|tibi[oa]|fina|cremos[oa]s?|suaves?|fluid[oa]|jugos[oa]|esponjos[oa]|quemad[oa]s?|helad[oa]s?|vegan[oa]s?|moka|amarg[oa]|cheesecake|condensada|frutas?|frutos|rojos|bosque|fresas?|frambuesas?|arandanos?|cerezas?|moras?|manzanas?|peras?|platanos?|banana|limon(es)?|lima|naranjas?|mandarina|mangos?|pina|coco|melocoton|albaricoque|higos?|ciruelas?|uvas?|kiwi|maracuya|frutos? de la pasion|pasion|violeta|calabaza|zanahorias?|boniato|membrillo|almendras?|avellanas?|nueces|nuez|pecanas?|pistachos?|cacahuetes?|pinones|castanas?|sesamo|aceite|oliva|arroz|horchata|brioche|brownie|oreo|lotus|nutella|kinder|ferrero|nocilla|whisky|ron|baileys|limoncello|licor|orujo|guinness|cumpleanos|santiago|sacher|tatin|red|velvet|frosting|banoffee|selva|negra|blanca|blanco|negro|san|marcos|ponche|segoviano|opera|muerte|lima|key|pie|fresco|momento|vaso|tierno|flambead[oa]s?|amarena|tocino|cielo|salad[oa]s?(?= (de )?(caramelo|mantequilla))'].join('|');
/** Un postre deja de serlo si es «salado» o de carne, pescado o verdura. */
const NOT_SWEET = new RegExp(`\\b(${FISH}|${SEAFOOD}|${MEAT}|${VEGETABLES}|tortillas?|pates?|gazpacho|salmorejo|pesto|mostaza)\\b|\\bsalad[ao]s?\\b| (flambee?|azteca|alsaciana)\\b`);
const FRUIT = 'manzanas?|peras?|platanos?|bananas?|pina|mango|papaya|sandia|melon|fresas?|frambuesas?|moras?|arandanos?|cerezas?|ciruelas?|uvas?|naranjas?|mandarinas?|limon|lima|pomelo|kiwi|coco|higos?|granada|melocoton|albaricoque|membrillo|datil(es)?|caqui|chirimoya|maracuya|lichi|guayaba|nispero|frutas?|frutos rojos|miel|mazapan|regaliz|cafe|avellanas?|almendras?|cacahuetes?|pistachos?|caramelo|nata|leche';
/** Y lo salado, si es un postre: «Croquetas de chocolate». */
const DESSERT = /^\S+( \S+)? (helad[oa]s?|(de )?postre)\b|^((?! (con|en) ).)* (chocolates?|cacao|mermelada|compota|natillas|merengue|bizcocho|brownie|galletas?|azucar|canela|gelatina|cajeta|guayaba|yogur|praline|crema de (avellanas?|cacahuetes?|limon))\b|^((?!pimenton|chile|salsa|guindilla|patata).)* dulces?\b|\b(nutella|nocilla|oreo|kinder|lotus|leche condensada|dulce de leche|crema (pastelera|catalana)|chuches|golosinas|gominolas?|vainilla|turron)\b|\bcon helado (de (vainilla|chocolate|nata))?|^\S+( \S+)? (de|con|rellen[oa]s? de|y) (chocolate|helado)\b/, FRUITY = new RegExp(`^\\S+( rellen[oa]s?)? de (arroz con leche|torrijas?|tartas?|tiramisu|cabello de angel|crema$|${FRUIT})\\b`);
const MEXICAN = 'mexican[oa]s?|tex mex|baja|ensenada|pastor|pibil|cochinita|carnitas?|birria|quesabirria|suadero|tinga|carne asada|achiote|arrachera|chipotle|jalapenos?|habanero|guacamole|pico de gallo|mole|huitlacoche|nopal(es)?|gobernador';
/** Sin «de atún» ni «de cerdo», que pueden ser dados: lo demás que suele ir en un taco. */
const HERB = 'barbacoa|chicharron|dorad[oa]s|gambas?|langostinos?|camaron(es)?|lengua|res|vegan[oa]s?|vegetarian[oa]s?|mix(to|tos)|crujientes?';
const ASIAN = ['China', 'Japonesa', 'Tailandesa', 'Sushi'];
/** Una pasta sin relleno «de» algo que no sea esto suele ser ese algo cortado en tiras: «Tallarines de sepia». */
const STRIPS = /^((?! (al?|alla|ai|al|en|con) ).)* de (?!(huevo(?= (con|al|a|y|frescos?)\b|$)|arroz|espelta|setas|boletus|trufa|carne|gambas|langostinos|marisco|((la|mi) )?(casa|abuela|nonna|mama|dia)|temporada|siempre|verdad)\b)/;
/** De qué se rellena la pasta. Faltan a propósito el pepino, el aguacate, el calabacín o el salmón, que son lo que envuelve. */
const FILLING = [STYLE, SEAFOOD, MEAT, CHEESE, 'trufas?|tartufo|espinacas?|setas?|hongos|boletus|champinon(es)?|alcachofas?|esparragos?|verduras?|vegetal(es)?|vegan[oa]s?|puerros?|cebollas?|pesto|curry|crema|bechamel|huevo|bacalao|pescados?|atun|merluza|rape|cocido|caldo|picad[oa]|madurad[oa]|rustido|asad[oa]s?|gratinad[oa]s?|frit[oa]s?|horno|rellen[oa]s?|salsa|mantequilla|salvia|marinera|norma|arrabbiata|in|brodo|carbonara|plin|sorrentina|ave|nueces|pinones'].join('|');
/** `only`: las palabras que pueden seguir a un núcleo delicado. `sweet`: es un postre. `garnish: false`: lo de detrás de «con» también cuenta. */
interface Family { label: string; core: RegExp; not?: RegExp; only?: string | ((text: string, category: string) => string); sweet?: true; garnish?: false }
const FAMILIES: Family[] = [
  // En inglés el núcleo va detrás: «Bacon cheeseburger».
  { label: 'Hamburguesas', core: /^(hamburgues|(?!(de|del|con|y|al?|en|para|salsa|pan)\b)(\w+ ){0,3}\w*burgu?ers?\b)|🍔/u, not: /^(\S+ )*(salsa|sauce|pan|buns?|patatas?|fries|menu|ensalada|salad|pizza|calzone|nachos|tacos?|croquetas?|empanad\w+|gyozas?|dumplings?|quesadillas?|tequenos|rollitos?|huevos|arroz|pasta|tostada|tarta|sandwich|bocad\w+|bocata|bowl|wrap|burrito|perrito|sushi|ramen|de|con|y) (\S+ )*\w*burgu?ers?\b|burgu?ers? (salsa|sauce|bowl|buns?|fries)\b/ },
  { label: 'Hamburguesas', core: /^smash\b/, only: `${STYLE}|${MEAT}|${CHEESE}|triple|simple|burgers?|madurad[oa]|vieja|trufad[oa]|preferida|huevo` },
  { label: 'Pizzas', core: /^(pizz(a|eta|etta|ita)s?|calzones?)\b/, not: /^\S+ (burger|fries|rolls?|balls|dog|sauce|de frutas?)\b/ },
  { label: 'Croquetas', core: /^([ck]ro(qu|k)et|cocret)/ },
  { label: 'Tarta de queso', core: new RegExp(`^((tart(a|ita)s?|pastel) (((?!de |con )\\w+ ){0,2}(de (crema de )?)?((dos|tres|cuatro|\\d+) )?(${CHEESE.replace('|burrata|mozzarella|cheddar|oaxaca', '').replace('|cabra|oveja|azul|azules|asturianos', '').replace('|ricott?a', '').replace('|requeson', '')})|((al )?estilo )?(de )?(la )?vina|(quemada )?((al )?estilo )?vasca)|((basque|new|york|oreo|lotus|chocolate|strawberry|blueberry|pistachio|baked|japanese|raspberry|classic) ){0,2}cheese ?cakes?)\\b`), only: `${SWEET}|${CHEESE}|cuco|vina|nueva york|new york|ahumad[oa]s?`, sweet: true },
  { label: 'Otras tartas', core: /^(tart(a|e|ita)s?\b|(carrot|chocolate|lemon|red velvet) cake|((key )?lime|lemon|apple|pecan|pumpkin|banoffee|cherry) pie|red velvet|(pastel(es)?)(?= (de )?((dos|tres|mousse de) )?(chocolates?|nata|crema( pastelera|$)|vasco|belem|manzana|zanahoria|limon|naranja|fresas?|coco|cafe|almendras?|nueces|avellanas?|yogur|galletas?|leches|cumpleanos)\b))/, only: `${SWEET}|belem|ricotta|yogur|patata`, sweet: true },
  { label: 'Tiramisú', core: /^tirami\w*/, only: `${SWEET}|individual|deconstruid[oa]|della|savoiardi|amaretto`, sweet: true }, { label: 'Torrija', core: /^torrijas?\b/, only: `${SWEET}|pan|sobao|empapada|anis|vino`, sweet: true }, { label: 'Crema catalana', core: /^crem[ae] (catalana|brulee)/, only: SWEET, sweet: true },
  { label: 'Brownie y coulant', core: /^((chocolate )?(brownies?|coulants?)|volcan de chocolate|(chocolate )?fondant(?= de (chocolate|pistacho|avellana|turron)| con|$))/, only: SWEET.replace('quesos?|', '').replace('|huevo', '').replace('|trufa', '').replace('|arroz', '').replace('|tarta', '').replace('|calabaza|zanahorias?|boniato', ''), sweet: true },
  { label: 'Helados', core: /^((copas? de )?helados?|gelatos?|sorbetes?|ice cream)\b/, only: `${SWEET}|soft|tiramisu|frito|bolas?|sabores|yogur|stracciatella|mascarpone|menta|melon|sandia|cava|mojito|gin|tonic|anis|chicle|idiazabal|cabra|parmesano|verde`, sweet: true }, { label: 'Mochis', core: /^mochis?\b/, only: SWEET, sweet: true }, { label: 'Flan', core: /^flan(es)?\b/, only: `${SWEET}|mascarpone`, sweet: true },
  // Antes que las empanadas y la pasta.
  { label: 'Gyozas y dumplings', core: /^(((pork|crispy|fried) )?(g[yi]oza|dumpling|w[oa]nt[oau]n)|dim ?sum|xiao ?long ?bao|s(iu|hu|hao) ?mai|har? ?(kao|gao|gow)|jiaozi|pot ?stickers?)/, not: /^\S+ ((en )?sopa|soup|noodles|mein)\b/ },
  { label: 'Gyozas y dumplings', core: /^(empanadill|raviol)\w*(?=( .*)? (al vapor|a la plancha)\b| (chin|japones|corean|pekin|frit)|.* frit)/, only: `${SAVOURY}|pekin|pekines(a|as|es)?` },
  { label: 'Pad thai', core: /^((fideos|tallarines|noodles) )?ph?a[dt] ?thai/ },
  { label: 'Pasta', core: /^(carbonara|chabonara|amatriciana|puttanesca|cacio e pepe|e?spar?gh?u?ett?i|tag?liatel|tagliolin|trofie|ziti\b|tonn?arell|rig[ao]t+on|rigat|macarrones\b|maccheron|mac (and )?cheese\b(?! (balls|bites))|fett?ucc?in|linguin|penne\b|papp?ardel|bucatt?in|orecc?h?iet|fusill?i|farfall|paccheri|cavatell|conchiglie|cas[ae]recc|garganell|strozzapret|calamarat|mafaldin|maltagliat|trenette|tallarin(es)?\b|vermicell|fregola)/, not: STRIPS },
  { label: 'Pasta', core: /^(raviol|tortel|lasa[gn]|can+el+on|gnocch|noquis?\b|capp?ell(etti|acc)|agnolotti|culurgion|mezzelun|sorrentino)\w*/, only: (text) => `${FILLING}${/^lasa/.test(text) ? '|salmon' : ''}${/^(noqui|gnocc|tortel|raviol|mezzelun|capp?ell|agnolot|sorrentin|culurgion)/.test(text) ? '|patatas?|calabaza' : ''}` },
  { label: 'Pasta', core: /^pasta\b/, not: /^pasta de (?!(huevo|espelta|setas|marisco|temporada|((la|mi) )?(casa|abuela|nonna|mama|dia))\b)|^pasta (aceitunas?|curry|tomate|ajos?|anchoas?|gambas?|maiz|sal|aguacate|trufas?|arroz|garbanzos|lentejas|pimientos?|chile)\b/, only: `${SAVOURY}|carbonara|norma|vodka|fagioli|arrabbiata|puttanesca|amatriciana|uovo|corta|larga` },
  { label: 'Arroces', core: /^(rossejat|paell(a|ita)s?\b|fideua|riss?ott?o)/, not: /^(paell\w+|riss?ott?o) de (quinoa|trigo|cebada|espelta|apio|coliflor|konjac)\b/ },
  { label: 'Arroces', core: /^arro(z|s|ces)\b(?! (de (coliflor|brocoli|tofu|lentejas|garbanzos|maiz|pasta|patatas?|calabacin|calabaza|berenjena|zanahoria|pepino|algas|huevo)|blanco y negro)\b)/, only: `${SAVOURY}|con|amb|llet de coco|leche(?= de coco)|coco|negr[oe]|blanco|integral|basmati|jazmin|banda|cubana|seco|caldoso|meloso|cremoso|socarrat|delicias|montana|campo|paella|habitas|alioli|soja|milanesa|cachelos|judias|frijoles|caracoles|chaufa|verde|senyoret|señoret|ibericos?|xato|conill`, garnish: false },
  { label: 'Ramen', core: /^((sopa (de )?)?ramen|(shoyu|shio|miso|spicy) ramen|tonkotsu|tantanmen)\b/ },
  { label: 'Sushi', core: /^(sushi(?! (burger|burrito|tacos?|pizza|donut|sandwich|bowl)\b)|nigu?iri|((hot|crunchy|crispy|spicy|california|dragon|rainbow|tuna|salmon|atun|ebi|tempura|roll) ){0,2}((ura|hoso|futo|te|tekka|kappa)?makis?|tekkamaki)\b|gunkan|chirashi|(california|dragon|rainbow|philadelphia|(spicy )?(tuna|salmon)) rolls?\b)/ },
  { label: 'Sushi', core: /^sashimi/, only: `${STYLE}|${COOKED}|${FISH}|${SEAFOOD}|hamachi|limon|caballa|rojo|omakase|moriawase` },
  { label: 'Baos', core: /^(pan )?baos?\b/, only: `${SAVOURY}|buns?|cochinita|pibil|rellenos?` },
  { label: 'Tacos', core: /^tacos?\b/, not: / de (cebolla|pina|cilantro)\b/, only: (text, category) => `${STYLE}|${MEXICAN}|${HERB}|cebolla|pina|cilantro|crujientes?${category === 'Mexicana' || new RegExp(`\\b(${MEXICAN})\\b`).test(text) ? `|${SAVOURY}|entrana` : ''}` },
  { label: 'Nachos', core: /^nachos?\b/, only: `${SAVOURY}|${MEXICAN}|todo|suprem[oa]s?|totopos|chili|carne` },
  { label: 'Quesadillas', core: /^quesadillas?\b/, only: `${SAVOURY}|${MEXICAN}|flor` },
  { label: 'Tortilla de patata', core: /^tortillas? ?((de )?patatas?\b(?! dulce)|(\w+ )?espanola|((de betanzos|vaga|casera|jugosa|clasica|tradicional|paisana|poco hecha|trufada) ?)*((con|sin|y) (cebolla|trufa|callos|chorizo|pimientos|alioli)\b|$))/ },
  { label: 'Patatas bravas', core: /^(patatas? ((con|en) (salsa )?|a la )?bravas?|bravas)\b/, not: /^bravas (de|del) (?!((la|mi) (casa|abuela)|patatas?|siempre|chef|dia)\b)/ },
  { label: 'Ensaladilla', core: /^ensalad(ill)?a rusa|^ensaladilla/ }, { label: 'Ensaladas', core: /^(ensaladas?\b|(caesar|cesar|greek) salad)/, not: /^\S+ de (fruta|frutos rojos)/ }, { label: 'Hummus', core: /^humm?us/ },
  { label: 'Empanadas', core: /^empanad(a|illa)s?\b/, only: `${SAVOURY}|chilenas?|colombianas?|criollas?|venezolanas?|cortada|cuchillo` }, { label: 'Gildas', core: /^gildas?\b/ },
  { label: 'Jamón y cecina', core: /^(jamon|cecina)\b/, not: /^\S+ (con (huevos?|pina|patatas|melon)|en salsa|y queso|queso)\b|^\S+ de (tomate|pan|aceite|oliva|almendras|picos|queso)\b/, only: `${STYLE}|iberic[oa]s?|serrano|bellota|cebo|recebo|campo|pata|negra|reserva|gran|bodega|curad[oa]|cortad[oa]|cuchillo|mano|jabugo|guijuelo|trevelez|joselito|5j|vaca|buey|wagyu|cerdo|con|pan|cristal|tomate|aceite|oliva|almendras|picos|queso`, garnish: false },
  { label: 'Jamón y cecina', core: /^tabla (\w+ ){0,2}(jamon|cecina|embutido|iberico)s?\b/, not: /york|cocido/ },
  { label: 'Pulpo', core: /^pulp(o|ito)s?\b/, only: `${STYLE}|${COOKED}|roca|seco` },
  { label: 'Calamares y chipirones', core: /^(calamar(es)?|chipiron(es)?|rabas|puntill(a|ita)s|chopitos?)\b/, only: `${STYLE}|${COOKED}|calamar(es)?|chipiron(es)?|potera|nacionales|bocata` },
  { label: 'Gambas y langostinos', core: /^(gamb(as?|on|ones|itas)|langostinos?)\b/, only: `${STYLE}|${COOKED}|gambas?|langostinos?|roj[oa]s?|blanc[oa]s?|cristal|tigre|rayad[oa]s?|carabinero` },
  { label: 'Vieiras y zamburiñas', core: /^(vieiras?|zam?[bm]?[ui]rinas?|zambirinas?|volandeiras?)\b/, only: `${STYLE}|${COOKED}|zamburinas?` },
  { label: 'Mejillones', core: /^tigres\b/, only: `${STYLE}|picantes|frit[oa]s|rellenos|con|bechamel|mejillon(es)?`, garnish: false },
  { label: 'Mejillones', core: /^mejillon(es)?\b/, only: `${STYLE}|${COOKED}|mejillon(es)?|tigres?|roca|gallegos` }, { label: 'Ostras', core: /^ostras?\b/, only: `${STYLE}|${COOKED}|francesas?|ponzu|especial|rizadas?|planas?|n` },
  { label: 'Chuletón y carnes a la brasa', core: /^(chulet(on|ones|as?|illas?|itas?)|txulet(on|a|as)|entrecot(e|s|es)?|entrecotte|solomill(o|os|ito|itos)|churrasco|bife( de (chorizo|lomo))?|pican(a|ha)|(presa|secretos?(?! de la)|pluma)|tomahawk|rib ?eye|entranas?|lomo (alto|bajo)|asado de tira|t ?bone)\b/, not: /^\S+ de (foie|roquefort|cafe)\b/, only: `${STYLE}|${COOKED}|ternera|vaca|buey|wagyu|angus|black|cerdo|cordero|lechal|lechazo|cabrito|iberic[oa]s?|madurad[oa]s?|dias|vieja|rubia|fris[oa]na|simmental|ancho|angosto|cafe|paris|wellington|strogonoff|foie|roquefort|palo|sajonia|ciervo|bellota|duroc|corte|hueso|dehesa` },
  { label: 'Costillas', core: /^(costill(a|as|ar|ares|itas)|((bbq|baby back|pork|spare) )?ribs)\b/, only: `${STYLE}|${COOKED}|cerdo|ternera|vaca|buey|cordero|iberic[oa]s?|angus|wagyu|duroc|lechal|pork|back|barbacoa` },
  { label: 'Alitas', core: /^(alitas?|((chicken|buffalo|bbq|hot) )?wings)\b/, only: `${STYLE}|${COOKED}|pollo|chicken|brava|bravas|coreanas?|salvia` },
  { label: 'Pollo rebozado', core: /^(((tori|chicken) (no )?)?karaage|(chicken )?nuggets(?= de pollo| con|$| caser)|chicken (fingers|tenders|strips)|pollo (crispy|crujiente|rebozado|empanado|frito|karaage)|(tiras|fingers|lagrimas)( crujientes)? de pollo)\b/, only: `${STYLE}|${COOKED}|pollo|coreano|kentucky|americano|sureno` },
  { label: 'Kebab', core: /^((iskender|adana|shish|doner|plato|rollo|pollo|ternera) )?(keba[bp]s?|durum|sh?awarma|doner)\b/, only: `${SAVOURY}|falafel|kebab|iskender|adana|completo` },
];
/** Lo que está hecho al curry lo dice antes de cualquier «con»: «Nuggets con salsa curry» no. */
const CURRY = /^(((pollo|chicken|pechuga|pavo|pato|cordero|ternera|cerdo|carne|albondigas|gambas?|langostinos?|mejillones|calamares|pescado|merluza|rape|salmon|bacalao|verduras?|garbanzos|lentejas|tofu|berenjenas?|arroz|ramen|pad ?thai|udon|fideos|noodles|tallarines)( (?!con |y |salsa |mayonesa |pasta )\w+){0,3}? )?((al|con|de|en|en salsa|en salsa de) )?(curry\b(?! wurst)|tikka masala|korma\b|vindaloo|rogan josh)|((red|green|yellow|thai|katsu) )curry\b|butter chicken)/;
/** En una hamburguesería o una pizzería, un principal sin familia es una hamburguesa o una pizza («La Torre»), salvo lo que claramente es otra cosa. */
const HOUSE: Record<string, string> = { Hamburguesería: 'Hamburguesas', Pizzería: 'Pizzas' };
/** Ahí, lo que también es un ingrediente o una salsa les da nombre («Gambas y ajo», «Carbonara»), salvo que diga cómo está hecho o de dónde es. */
const TOPPING = /^((la |autentica )?(carbonara|chabonara|amatriciana|puttanesca|cacio e pepe)|jamon|cecina|gamb|langostin|pulp|calamar(?!at)|chipiron|vieira|zamb|mejillon|gildas?\b|pollo (crispy|crujiente|al curry|curry)|curry\b)/;
const MADE = /^[^y]*\b(a la (plancha|brasa|parrilla|sal|romana|andaluza|gallega|marinera)|al (ajillo|vapor|horno|pil pil|natural)|a feira|en (su tinta|tempura|escabeche|salsa)|rebozad[oa]s|empanad[oa]s|frit[oa]s|rellen[oa]s|cocid[oa]s|iberic[oa]|serrano|de (bellota|leon|teruel|vaca)|con (tomate|pan|arroz|patatas))\b(?!.* y )/;
const OTHER = /^(agua|vino|cerveza|refresco|copa|alcachofas|esparragos|berenjenas|lentejas|garbanzos|cocido|gazpacho|salmorejo|smashed|corn|mazorca|tartas?|tartar|steak|pastel(es)?|pasta|quiche|pan|patatas?|salsa|sopa|crema|caldo|menu|perrito|hot dog|sandwich|bikini|bocadillo|bocata|wrap|burrito|fajitas?|huevos?|tortill\w+|carpaccio|ceviche|tataki|poke|merluza|bacalao|lubina|dorada|pechuga|milanesa|escalope|scalopp\w+|cachopo|albondigas|lomo|codillo|carrillera|rabo|salchichas?|choripan|chistorra|provol(one|eta)|burrata con|queso (frito|fundido)|focaccia|bruschetta|antipast\w+|tequenos|guacamole|aros|brochetas?|tempura|wok|plato combinado|fries|fingers|nuggets|verduras|parrillada|tabla|falafel|panini|arroz|postre|fruta|cafe|mousse|natillas|yogur|gofres?|crepes?|tortitas|batido)\b|\b(a la (plancha|brasa|parrilla)|al vapor|asad[oa]s?|estofad[oa]s?|empanad[oa]s?)\b/;

/** Cantidades, artículos y presentaciones que van delante sin cambiar lo que es: «Media ración de…», «Brocheta de…». */
const LEAD = /^(((el|las?|los|un|una?s?|1 2|x?\d+|dos|tres|cuatro|mini|gran|mis?|nuestr[oa]s?|autentic[oa]s?|famos[oa]s?|doble|triple)|(medi[oa]|racion(es)?|porcion|trozo|tapas?|platos?|trio|duo|surtido|seleccion|degustacion|variado|combinado|bandeja|barco|cazuel(it)?a|wok(?= (de )?(tallarin|pasta|noodles|fideos|arroz))|pin(ch|tx)os?|bol(it)?as?|tarrinas?|cucuruchos?|vasitos?|patas?|tentaculos?|colas?|anillas|aros|virutas)( de)?|(crujientes?|tempura|brochetas?)( de)?(?! (arroz|jamon|queso|pasta)\b)|tabla de(?! (\w+ ){0,2}(jamon|cecina|embutido|iberico|queso|pate|ahumado|carne))) )+(?=\S)/;
/** Sin tildes, mayúsculas ni signos. Cada emoji es una palabra. */
const clean = (s: string) => norm(s).replace(/\p{So}/gu, ' $& ').replace(/[^\p{L}\p{N}\p{So}]+/gu, ' ').trim();
const core = (text: string) => text.replace(/(?!🍔)\p{So}/gu, ' ').replace(/\bpapa(?=s?\b)/g, 'patata').replace(/ +/g, ' ').trim().replace(LEAD, '');

const compiled = new Map<string, RegExp>();
/** Ninguna palabra fuera de esas. Se guarda: compilarla con cada plato se notaría en un móvil. */
const onlyWords = (words: string) => { let r = compiled.get(words); if (!r) compiled.set(words, r = new RegExp(`^( (${words})(?= |$))*$`)); return r; };
/** Donde empieza la guarnición. */
const GARNISH = / (?:con|sobre|en (?:su )?(?:salsa|tinta|escabeche)|rellen[oa]s? de|acompanad[oa]s?)(?: |$)/;
const SWEET_PIZZA = /\bpostre\b|\b(nutella|nocilla|oreo|kinder|dulces?|chuches|golosinas|gominolas?)\b|^\S+ (de|con) (chocolate|helado)\b/;
function familiesOf(name: string, category = '', main = false) {
  const whole = clean(name), text = core(whole), house = HOUSE[category];
  if (house && TOPPING.test(text) && !MADE.test(text) && !OTHER.test(text)) return main ? [house] : [];
  // Lo salado de un dulce no lo cambia: «Tarta de caramelo salado».
  const plain = text.replace(/\b(mantequilla|galletas?|almendras?|avellanas?|caramelo|toffee|cacahuetes?|pistachos?|nueces|cookies?) salad[oa]s?\b/g, '$1').replace(/\b(mermelada|confitura) de \w+/g, '$1');
  // Lo dice él mismo: «Calamares con forma de cebolla», «Tallarines a base de calabacín».
  if (/\b(con forma|a base|en version|imitacion|fals[oa]s?|de (pega|mentira))\b/.test(text)) return [];
  const alike = FAMILIES.filter((f) => f.core.test(text)), curry = CURRY.test(text) && !DESSERT.test(text);
  const fits = ({ label, core, not, only, sweet, garnish }: Family) => {
    if (not?.test(text) || (sweet ? NOT_SWEET.test(plain) : !['Pizzas', 'Ensaladas'].includes(label) && (DESSERT.test(text) || FRUITY.test(text))) || (['Pizzas', 'Ensaladas'].includes(label) && SWEET_PIZZA.test(text))) return false;
    // En un mexicano, unas «tortillas» son de maíz.
    if (label === 'Tortilla de patata' && category === 'Mexicana' && !/patata|espanola/.test(text)) return false;
    if (!only) return true;
    if (!sweet && FLAVOUR.test(plain.split(GARNISH)[0]!)) return false;
    // Lo que queda del nombre, sin el resto de la palabra del núcleo.
    const rest = plain.slice(core.exec(plain)?.[0].length ?? 0).replace(/^\S+/, ''), said = garnish === false ? rest : rest.split(GARNISH)[0]!;
    return onlyWords(`${typeof only === 'function' ? only(text, category) : only}${sweet ? '' : '|curry'}`).test(said.trimEnd());
  };
  const kind = alike.find(fits)?.label;
  const dumpling = kind && ['Pasta', 'Empanadas'].includes(kind) && ASIAN.includes(category) && /^(raviol|empanadill)/.test(text) ? 'Gyozas y dumplings' : kind;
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
const NAMES = [...[...new Set(FAMILIES.map(({ label }) => label)), 'Carbonara', 'Curry'].map((l) => [l, l]),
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
