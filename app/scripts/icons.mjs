// Genera los iconos desde una única geometría. Uso: node scripts/icons.mjs (requiere Playwright).
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
const { chromium } = createRequire(import.meta.url)('playwright');
const out = new URL('../public/icons/', import.meta.url);

// Un plato cuyo borde es el medidor de la nota, con un tenedor en el centro.
const C = 2 * Math.PI * 150;
const mark = `
  <circle cx="256" cy="256" r="150" fill="none" stroke="#fff" stroke-opacity=".22" stroke-width="36"/>
  <circle cx="256" cy="256" r="150" fill="none" stroke="#ffd23f" stroke-width="36" stroke-linecap="round" stroke-dasharray="${C * 0.78} ${C}" transform="rotate(-90 256 256)"/>
  <path d="M220 166v44a36 36 0 0 0 72 0v-44M256 166v180" fill="none" stroke="#fff" stroke-width="20" stroke-linecap="round"/>`;
const svg = (rx, scale = 1) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" rx="${rx}" fill="#1b3a9b"/><g transform="translate(256 256) scale(${scale}) translate(-256 -256)">${mark}</g></svg>`;

writeFileSync(new URL('logo.svg', out), svg(112, 1.08));
const browser = await chromium.launch();
const page = await browser.newPage();
for (const [name, size, markup] of [['icon-192', 192, svg(112, 1.08)], ['icon-512', 512, svg(112, 1.08)], ['icon-180', 180, svg(0, 1)], ['icon-maskable-512', 512, svg(0, 0.86)]]) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<style>body{margin:0}svg{display:block;width:100vw;height:100vh}</style>${markup}`);
  await page.screenshot({ path: new URL(`${name}.png`, out).pathname, omitBackground: true });
}
await browser.close();
