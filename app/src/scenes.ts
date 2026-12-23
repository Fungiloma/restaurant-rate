import type { CATEGORIES } from '../shared/visit.ts';

/**
 * El decorado de la nota final: siluetas del lugar, lo que se come allí y qué hace el jurado mientras delibera.
 * Las siluetas apoyan en y = 0 y crecen hacia arriba; `l` son las luces y `spin` las aspas de un molino.
 */
export interface Motif { w: number; d: string; l?: string; spin?: [x: number, y: number] }
const windows = (xs: number[], ys: number[], w = 4, h = 6) => xs.flatMap((x) => ys.map((y) => `M${x} ${y}h${w}v${h}h-${w}Z`)).join('');
const arch = (x: number, y: number, w: number, h: number) => `M${x} ${y}v-${h}a${w / 2} ${w / 2} 0 0 1 ${w} 0v${h}Z`;
export const MOTIFS = {
  puerta: { w: 100, d: 'M0 0V-46H28V-60H72V-46H100V0ZM40-60L50-72L60-60Z', l: arch(9, 0, 14, 20) + arch(40, 0, 20, 28) + arch(77, 0, 14, 20) },
  torresInclinadas: { w: 92, d: 'M2 0L22-84H42L28 0ZM64 0L50-84H70L90 0Z', l: 'M26-74h10l-1 4h-10ZM22-56h10l-1 4h-10ZM18-38h10l-1 4h-10ZM56-74h10l1 4h-10ZM60-56h10l1 4h-10ZM64-38h10l1 4h-10Z' },
  hemisferic: { w: 116, d: 'M0 0Q58-84 116 0Z', l: 'M34 0Q58-40 82 0Z' },
  miguelete: { w: 28, d: 'M2 0V-80H0V-86H28V-80H26V0ZM9-86V-100H19V-86Z', l: arch(10, -62, 8, 10) + arch(12, -89, 4, 5) },
  barraca: { w: 56, d: 'M2 0V-14L28-56L54-14V0ZM27-56V-70H29V-56ZM22-66H34V-63H22Z', l: 'M23 0V-16H33V0Z' },
  palmera: { w: 60, d: 'M27 0Q31-30 28-56H33Q37-30 34 0ZM30-55Q12-72 0-52Q14-60 30-51Q46-60 60-52Q48-72 30-55ZM30-55Q22-82 6-76Q22-70 28-53ZM30-55Q38-82 54-76Q38-70 32-53Z' },
  volcan: { w: 170, d: 'M0 0L62-74Q70-82 78-76Q86-82 96-76L170 0Z', l: 'M62-74Q70-82 78-76Q86-82 96-76L103-69Q94-60 86-68Q78-58 72-67Q64-60 57-68Z' },
  faro: { w: 30, d: 'M5 0L9-70H21L25 0ZM5-70H25V-75H5ZM10-75V-88H20V-75ZM7-88L15-98L23-88Z', l: 'M11-76V-87H19V-76ZM8-24L8.600-34H21.400L22-24ZM9.200-46L9.700-56H20.300L20.800-46Z' },
  horreo: { w: 72, d: 'M9 0V-20H15V0ZM57 0V-20H63V0ZM3-20H69V-24H3ZM8-24V-46H64V-24ZM2-46L36-66L70-46ZM34-64V-78H38V-64ZM30-74H42V-71H30Z', l: windows([15, 23, 31, 39, 47, 55], [-42], 3, 14) },
  montes: { w: 180, d: 'M0 0L44-66L70-34L100-90L134-42L150-58L180 0Z', l: 'M100-90L87-65L97-72L104-62L113-72Z' },
  sagrada: { w: 88, d: 'M0 0V-50Q6-86 9-92Q12-86 18-50V-36H20V-64Q27-106 31-114Q35-106 42-64V-40H46V-64Q53-106 57-114Q61-106 68-64V-36H70V-50Q76-86 79-92Q82-86 88-50V0Z', l: windows([29, 55], [-96, -84, -72, -60]) + windows([7, 77], [-74, -62, -50]) + arch(37, 0, 14, 16) },
  alhambra: { w: 110, d: 'M0 0V-44H4V-50H10V-44H16V-50H22V-44H28V-30H70V-72H74V-78H80V-72H86V-78H92V-72H98V-78H104V-72H108V0Z', l: arch(78, -48, 6, 9) + arch(93, -48, 6, 9) + arch(10, -22, 6, 8) + arch(40, 0, 12, 14) },
  giralda: { w: 32, d: 'M2 0V-76H30V0ZM6-76V-92H26V-76ZM10-92V-102H22V-92ZM15-102V-114H17V-102Z', l: windows([14], [-66, -50, -34]) + arch(10, -78, 4, 7) + arch(18, -78, 4, 7) },
  guggenheim: { w: 122, d: 'M0 0V-22Q14-42 30-26Q34-64 54-48Q58-84 78-60Q92-78 98-40Q118-46 122-18V0Z', l: 'M54-6Q50-28 60-40Q58-24 66-6ZM16-6Q14-16 20-24Q20-14 26-6Z' },
  molino: { w: 64, d: 'M19 0L22-44H42L45 0ZM19-44L32-60L45-44Z', l: arch(28, 0, 8, 10), spin: [32, -48] },
  // El muro va al revés que los arcos: así los arcos son huecos.
  acueducto: { w: 160, d: 'M0 0H160V-66H0Z' + [4, 27, 50, 73, 96, 119, 142].map((x) => arch(x, 0, 15, 24) + arch(x, -38, 15, 13)).join('') },
  catedral: { w: 110, d: 'M0 0V-70L9-98L18-70V-46H30Q32-76 55-82Q78-76 80-46H92V-70L101-98L110-70V0ZM53-80V-94H57V-80Z', l: arch(6, -50, 6, 9) + arch(98, -50, 6, 9) + arch(46, 0, 18, 18) },
  basilica: { w: 120, d: 'M0 0V-32H26V-40Q30-78 60-84Q90-78 94-40V-32H120V0ZM56-82V-96H64V-82Z', l: windows([34, 46, 58, 70, 82], [-40], 5, 8) + arch(52, 0, 16, 16) },
  coliseo: { w: 124, d: 'M0 0V-52Q24-62 56-62V-48L86-44Q108-42 124-32V0Z', l: [6, 22, 38, 54, 70, 86, 102].map((x) => arch(x, -4, 9, 10)).join('') + [6, 22, 38, 54, 70, 86].map((x) => arch(x, -24, 9, 8)).join('') },
  pisa: { w: 44, d: 'M2 0L18-88H40L24 0ZM20-88L22-98H38L36-88Z', l: 'M18-74h18l-.600 3h-18ZM15.500-60h18l-.600 3h-18ZM13-46h18l-.600 3h-18ZM10.500-32h18l-.600 3h-18ZM8-18h18l-.600 3h-18Z' },
  eiffel: { w: 64, d: 'M0 0Q26-34 30-106H34Q38-34 64 0H48Q32-28 16 0ZM10-26H54V-31H10ZM20-52H44V-56H20Z', l: 'M30-110h4v5h-4Z' },
  bigben: { w: 26, d: 'M3 0V-80H0V-85H26V-80H23V0ZM2-85L13-112L24-85Z', l: 'M13-78a6 6 0 1 0 .1 0Z' + windows([11], [-54, -40, -26]) },
  puente: { w: 160, d: 'M0-22H160V-17H0ZM32 0V-76H39V0ZM121 0V-76H128V0ZM0-22Q24-30 35-76Q80 0 124-76Q136-30 160-22Q132-26 124-66Q80 8 35-66Q28-26 0-22Z' },
  templo: { w: 104, d: 'M0 0V-6H104V0ZM6-6V-46H15V-6ZM26-6V-46H35V-6ZM47-6V-46H57V-6ZM69-6V-46H78V-6ZM89-6V-46H98V-6ZM0-46V-52H104V-46ZM2-52L52-74L102-52Z' },
  mezquita: { w: 104, d: 'M20 0V-30Q22-62 52-70Q82-62 84-30V0ZM51-68V-82H53V-68ZM3 0V-78L7-92L11-78V0ZM93 0V-78L97-92L101-78V0Z', l: arch(45, 0, 14, 16) + windows([32, 42, 58, 68], [-38], 4, 7) },
  pagoda: { w: 66, d: 'M13 0V-16H53V0ZM1-15Q33-22 65-15L55-27H11ZM17-26V-38H49V-26ZM6-37Q33-44 60-37L51-49H15ZM21-48V-58H45V-48ZM10-57Q33-64 56-57L33-78ZM32-76V-94H34V-76Z', l: arch(28, 0, 10, 8) + windows([25, 37], [-35], 5, 7) },
  torii: { w: 72, d: 'M11 0V-58H18V0ZM54 0V-58H61V0ZM5-42H67V-47H5ZM0-68Q36-56 72-68L70-58Q36-48 2-58Z' },
  rascacielos: { w: 128, d: 'M0 0V-54H24V0ZM28 0V-90H36V-102H41V-116H43V-102H48V-90H56V0ZM60 0V-66H82V0ZM86 0V-78L98-94L110-78V0ZM114 0V-46H128V0Z', l: windows([5, 14], [-46, -34, -22]) + windows([33, 40, 47], [-82, -66, -50, -34]) + windows([65, 73], [-58, -42, -26]) + windows([92, 100], [-70, -54, -38]) },
  piramide: { w: 130, d: 'M0 0V-14H12V-28H24V-42H36V-56H48V-74H82V-56H94V-42H106V-28H118V-14H130V0Z', l: arch(60, -56, 10, 7) + 'M59 0V-50H71V0Z' },
  cactus: { w: 40, d: 'M15 0V-54A5 5 0 0 1 25-54V0ZM2-24V-38A4 4 0 0 1 10-38V-28H16V-18H8Q2-18 2-24ZM38-32V-46A4 4 0 0 0 30-46V-36H24V-26H32Q38-26 38-32Z' },
  obelisco: { w: 18, d: 'M2 0L4-90L9-104L14-90L16 0Z', l: 'M7-88h4v5h-4Z' },
  casas: { w: 104, d: 'M0 0V-50H4V-57H9V-64H17V-57H22V-50H26V0ZM28 0V-58L41-74L54-58V0ZM56 0V-48H60V-55H65V-62H73V-55H78V-48H82V0ZM84 0V-54L94-68L104-54V0Z', l: windows([6, 16], [-44, -28]) + windows([34, 44], [-52, -36, -20]) + windows([62, 72], [-42, -26]) + windows([91], [-48, -32]) },
  sombrilla: { w: 54, d: 'M26 0V-44H28V0ZM0-34Q27-68 54-34Q45-39 36-34Q27-39 18-34Q9-39 0-34Z' },
  velero: { w: 46, d: 'M2-10H44L36 0H10ZM21-12V-62H23V-12ZM25-16V-58Q44-34 42-16ZM19-16V-50Q6-32 6-16Z' },
  barricas: { w: 74, d: 'M0-15a18 15 0 1 1 36 0a18 15 0 1 1-36 0ZM38-15a18 15 0 1 1 36 0a18 15 0 1 1-36 0ZM19-43a18 15 0 1 1 36 0a18 15 0 1 1-36 0Z', l: 'M15-15a3 3 0 1 1 6 0a3 3 0 1 1-6 0ZM53-15a3 3 0 1 1 6 0a3 3 0 1 1-6 0ZM34-43a3 3 0 1 1 6 0a3 3 0 1 1-6 0Z' },
  pueblo: { w: 120, d: 'M0 0V-26L14-38L28-26V0ZM30 0V-34L44-46L58-34V0ZM60 0V-64L69-84L78-64V0ZM80 0V-30L100-44L120-30V0Z', l: windows([11], [-22]) + windows([38, 48], [-28]) + arch(66, -48, 6, 8) + windows([90, 106], [-24]) },
} satisfies Record<string, Motif>;

export interface Scene { motifs: (keyof typeof MOTIFS)[]; foods: string[]; line: string; sea?: boolean }
const s = (motifs: Scene['motifs'], foods: string, line: string, sea = false): Scene => ({ motifs, foods: foods.split(' '), line, sea });
const WORLD = s(['pueblo', 'montes'], '🍽️ 🍷 🥖', 'Preguntando a la gente del lugar…');
/** Por el nombre de la zona (zones.ts). */
export const SCENES: Record<string, Scene> = {
  Canarias: s(['palmera', 'volcan', 'palmera'], '🍌 🥔 🐟', 'Mojando las papas en mojo…', true),
  'Comunitat Valenciana': s(['barraca', 'hemisferic', 'miguelete', 'palmera'], '🥘 🍊 🦐', 'Comprobando que la paella no lleve chorizo…', true),
  Galicia: s(['faro', 'horreo', 'catedral'], '🐙 🦪 🥔', '¿Que qué nota es? Depende…', true),
  'Illes Balears': s(['velero', 'sombrilla', 'molino', 'palmera'], '🦞 🧄 🥐', 'Ligando la mahonesa…', true),
  Madrid: s(['puerta', 'torresInclinadas', 'rascacielos'], '🦑 🥖 🍲', 'Pidiendo un bocata de calamares…'),
  Catalunya: s(['sagrada', 'montes', 'velero'], '🍅 🥖 🧅', 'Frotando el tomate en el pan…', true),
  Andalucía: s(['giralda', 'alhambra', 'palmera'], '🍅 🍤 🥒', 'Esperando a que baje el sol…'),
  Euskadi: s(['guggenheim', 'montes'], '🍢 🥩 🍷', 'Contando los palillos de los pintxos…', true),
  Asturias: s(['montes', 'horreo'], '🍏 🍲 🧀', 'Escanciando el veredicto…'),
  Cantabria: s(['faro', 'montes', 'velero'], '🐟 🥛 🍰', 'Desespinando las anchoas…', true),
  Navarra: s(['montes', 'pueblo'], '🌶️ 🥬 🥩', 'Corriendo delante de la nota…'),
  'La Rioja': s(['barricas', 'pueblo', 'barricas'], '🍷 🍇 🥔', 'Dejando respirar el vino…'),
  Aragón: s(['catedral', 'montes'], '🍑 🍖 🍷', 'Dándole la vuelta al ternasco…'),
  'Castilla y León': s(['acueducto', 'catedral'], '🐖 🍞 🍷', 'Partiendo el cochinillo con un plato…'),
  'Castilla-La Mancha': s(['molino', 'molino', 'molino', 'molino'], '🧀 🍷 🧄', 'Peleando con los molinos…'),
  Extremadura: s(['templo', 'pueblo'], '🍖 🍒 🧀', 'Cortando el jamón muy fino…'),
  Murcia: s(['palmera', 'catedral', 'palmera'], '🍋 🍅 🥬', 'Echándole limón a todo…'),
  España: s(['pueblo', 'puerta', 'pueblo'], '🥘 🍷 🍳', 'Discutiendo si la tortilla lleva cebolla…'),
  Italia: s(['pisa', 'coliseo', 'basilica'], '🍕 🍝 🍅', 'Comprobando que la carbonara no lleve nata…'),
  Francia: s(['eiffel', 'puerta', 'catedral'], '🥐 🧀 🍷', 'Rompiendo la crème brûlée…'),
  Portugal: s(['puente', 'casas'], '🐟 🥚 🍷', 'Pidiendo otro pastel de nata…', true),
  'Reino Unido': s(['bigben', 'puente', 'casas'], '🍟 🐟 ☕', 'Haciendo cola con educación…'),
  Irlanda: s(['faro', 'pueblo', 'casas'], '🍺 🥔 🍀', 'Esperando a que repose la pinta…', true),
  Alemania: s(['puerta', 'catedral'], '🌭 🥨 🍺', 'Llegando puntuales al veredicto…'),
  Austria: s(['montes', 'basilica'], '🥨 🍰 ☕', 'Midiendo el escalope: se sale del plato…'),
  Suiza: s(['montes', 'pueblo'], '🧀 🍫 🥔', 'Fundiendo el queso…'),
  Bélgica: s(['casas', 'basilica'], '🍟 🧇 🍺', 'Friendo las patatas dos veces…'),
  'Países Bajos': s(['molino', 'casas', 'molino'], '🧀 🥞 🌷', 'Buscando dónde dejar la bici…'),
  Grecia: s(['templo', 'velero', 'pueblo'], '🥗 🥙 🍅', 'Consultando al oráculo…', true),
  Turquía: s(['mezquita', 'mezquita'], '🥙 🍵 🍢', 'Regateando la nota…', true),
  Marruecos: s(['palmera', 'mezquita', 'palmera'], '🍲 🍵 🍋', 'Sirviendo el té desde muy arriba…'),
  Japón: s(['torii', 'volcan', 'pagoda'], '🍣 🍜 🍙', 'Haciendo una reverencia a quien cocina…'),
  China: s(['pagoda', 'rascacielos', 'pagoda'], '🥟 🥡 🍜', 'Girando la bandeja…'),
  Tailandia: s(['palmera', 'templo', 'pagoda'], '🍜 🌶️ 🥥', '«Solo pica un poquito»…'),
  'Estados Unidos': s(['rascacielos', 'puente'], '🍔 🍟 🥧', 'Calculando la propina…'),
  México: s(['cactus', 'piramide', 'cactus'], '🌮 🌶️ 🥑', '«No pica, no pica»…'),
  Argentina: s(['obelisco', 'casas', 'montes'], '🥩 🧉 🥟', 'Discutiendo el punto del asado…'),
};
export const sceneOf = (zone: string) => SCENES[zone] ?? WORLD;

const DISHES: Record<(typeof CATEGORIES)[number], string> = {
  Americana: '🍔', Árabe: '🥙', Bar: '🍺', Brasileña: '🥩', Cafetería: '☕', China: '🥟', Colombiana: '🌽', Ecuatoriana: '🍤', Española: '🥘', Francesa: '🥐', Georgiana: '🥟', Griega: '🥗', Hamburguesería: '🍔', Heladería: '🍨', India: '🍛',
  Italiana: '🍝', Japonesa: '🍜', Kebab: '🥙', Libanesa: '🧆', Mariscos: '🦐', Mexicana: '🌮', Otro: '🍴', Pastelería: '🍰', Peruana: '🐟', Pizzería: '🍕', Sushi: '🍣', Tailandesa: '🍜', Turca: '🍢', Vegetariana: '🥦',
};
export const dishOf = (category: string) => (DISHES as Record<string, string>)[category] ?? '🍴';
