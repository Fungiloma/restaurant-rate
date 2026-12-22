// Genera los iconos: cinco pinceladas, una por fundador, forman el plato, con los cubiertos del logo original (cutlery.png).
// Uso: node scripts/icons.mjs (requiere Playwright).
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const out = new URL('../public/icons/', import.meta.url);
const cutlery = `data:image/png;base64,${readFileSync(new URL('cutlery.png', import.meta.url), 'base64')}`;

const at = (deg, r) => { const a = ((deg - 90) * Math.PI) / 180; return `${(256 + r * Math.cos(a)).toFixed(1)} ${(256 + r * Math.sin(a)).toFixed(1)}`; };
const stroke = (from) => {
  const outer = [], inner = [];
  for (let i = 0; i <= 36; i++) {
    const t = i / 36, half = (30 * Math.sin(Math.PI * t ** 0.62) ** 0.8 + 1.5) / 2 || 0.75;
    outer.push(at(from + 70 * t, 184 + half));
    inner.unshift(at(from + 70 * t, 184 - half));
  }
  return `<path d="M${outer.join('L')}L${inner.join('L')}Z" fill="url(#gold)"/>`;
};
// El recorte de cutlery.png mide 280 px; el polígono y el círculo dejan fuera el plato original.
const svg = (radius, scale) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <defs>
    <linearGradient id="gold" gradientUnits="userSpaceOnUse" x1="70" y1="60" x2="440" y2="450"><stop stop-color="#b57526"/><stop offset=".3" stop-color="#f8dc94"/><stop offset=".55" stop-color="#d69a3c"/><stop offset=".78" stop-color="#ffe9ad"/><stop offset="1" stop-color="#a0641f"/></linearGradient>
    <clipPath id="round"><circle cx="140" cy="140" r="135"/></clipPath>
    <clipPath id="cut"><path clip-path="url(#round)" d="M3-4H283V166L241 266H205L140 176L85 266H33L3 176Z"/></clipPath>
  </defs>
  <rect width="512" height="512" rx="${radius}" fill="#17100a"/>
  <g transform="translate(256 256) scale(${scale}) translate(-256 -256)">${[0, 72, 144, 216, 288].map((a) => stroke(a - 35)).join('')}
    <g transform="translate(99.2 99.2) scale(1.12)"><g clip-path="url(#cut)"><image href="${cutlery}" width="280" height="280"/></g></g></g></svg>`;

const browser = await chromium.launch();
const page = await browser.newPage();
// iOS y Android recortan la forma: 180 y maskable van a sangre, y este último con margen de seguridad.
for (const [name, size, markup] of [['icon-192', 192, svg(114, 1.04)], ['icon-512', 512, svg(114, 1.04)], ['icon-180', 180, svg(0, 1)], ['icon-maskable-512', 512, svg(0, 0.94)]]) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<style>body{margin:0}svg{display:block;width:100vw;height:100vh}</style>${markup}`);
  await page.screenshot({ path: new URL(`${name}.png`, out).pathname, omitBackground: true });
}
await browser.close();
