// Genera los iconos desde un único SVG. Uso: node scripts/icons.mjs (requiere Playwright).
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
const { chromium } = createRequire(import.meta.url)('playwright');
const out = new URL('../public/icons/', import.meta.url);

// Redibujo vectorial del logo original: tres amigos sobre un plato con los cubiertos cruzados, en dorado sobre un fondo cálido.
const friend = (x, y, k) => `<g transform="translate(${x} ${y}) scale(${k})"><circle r="33"/><path d="M-57 76C-42 46 42 46 57 76"/></g>`;
// El borde del plato se ensancha y se afila abajo a la derecha, como una pincelada.
const polar = (deg, r) => { const a = (deg * Math.PI) / 180; return `${(512 + r * Math.cos(a)).toFixed(1)} ${(615 + r * Math.sin(a)).toFixed(1)}`; };
const range = Array.from({ length: 41 }, (_, i) => i / 40);
const thick = (t) => 19 * (1 - t ** 3) + 16 * Math.sin(Math.PI * t) ** 2;
const angle = (t) => -30 + 112 * t;
const brush = `M${range.map((t) => polar(angle(t), 175.5)).join('L')}L${[...range].reverse().map((t) => polar(angle(t), 175.5 - thick(t))).join('L')}Z`;
const mark = `
  <g fill="none" stroke="url(#gold)" stroke-width="17" stroke-linecap="round">
    ${friend(512, 294, 1.1)}${friend(360, 360, 0.96)}${friend(664, 360, 0.96)}
  </g>
  <path d="M${polar(98, 166)}A166 166 0 1 1 ${polar(-29, 166)}" fill="none" stroke="url(#gold)" stroke-width="19" stroke-linecap="round"/>
  <path d="${brush}" fill="url(#rim)"/>
  <g transform="translate(512 615) rotate(45)">
    <path d="M-3-132C20-112 27-58 17-8L-11-8C-14-50-13-96-3-132Z" fill="url(#shine)"/>
    <rect x="-13" y="24" width="26" height="100" rx="13" fill="url(#shine)"/>
  </g>
  <g transform="translate(512 615) rotate(-45)">
    <path d="M-29-126a6 6 0 0 1 12 0v46h3.300v-46a6 6 0 0 1 12 0v46h3.400v-46a6 6 0 0 1 12 0v46h3.300v-46a6 6 0 0 1 12 0v60c0 22-12 32-19 38l5 104a14 14 0 0 1-28 0l5-104c-7-6-21-16-21-38Z" fill="url(#gold)" stroke="#2a1d10" stroke-width="10" paint-order="stroke" stroke-linejoin="round"/>
  </g>`;
const svg = (rx, scale) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024">
  <defs>
    <linearGradient id="gold" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#c98a30"/><stop offset=".3" stop-color="#f7d88b"/><stop offset=".6" stop-color="#dfa748"/><stop offset="1" stop-color="#a9691f"/></linearGradient>
    <linearGradient id="rim" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#cf9238"/><stop offset=".45" stop-color="#fff0c0"/><stop offset="1" stop-color="#b97a26"/></linearGradient>
    <linearGradient id="shine" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#fff6d8"/><stop offset="1" stop-color="#d99b38"/></linearGradient>
    <radialGradient id="bg" cx=".5" cy=".54" r=".72"><stop stop-color="#6b4717"/><stop offset=".5" stop-color="#35240f"/><stop offset="1" stop-color="#181008"/></radialGradient>
  </defs>
  <rect width="1024" height="1024" rx="${rx}" fill="url(#bg)"/><g transform="translate(512 512) scale(${scale}) translate(-512 -522)">${mark}</g></svg>`;

writeFileSync(new URL('logo.svg', out), svg(224, 1.5));
const browser = await chromium.launch();
const page = await browser.newPage();
for (const [name, size, markup] of [['icon-192', 192, svg(224, 1.5)], ['icon-512', 512, svg(224, 1.5)], ['icon-180', 180, svg(0, 1.45)], ['icon-maskable-512', 512, svg(0, 1.2)]]) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<style>body{margin:0}svg{display:block;width:100vw;height:100vh}</style>${markup}`);
  await page.screenshot({ path: new URL(`${name}.png`, out).pathname, omitBackground: true });
}
await browser.close();
