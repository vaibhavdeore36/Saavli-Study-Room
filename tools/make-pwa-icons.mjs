// Renders icons/logo.svg into the PNG sizes a PWA needs (uses the Playwright browser that is already installed).
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
import { readFileSync, writeFileSync, copyFileSync } from 'node:fs';
const svg = readFileSync('icons/logo.svg', 'utf8');
const inner = svg.replace(/^[\s\S]*?<\/defs>/, '').replace(/<\/svg>\s*$/, '').replace(/<rect width="512"[^>]*\/>/, '');
const grad = '<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f7ae2b"/><stop offset="1" stop-color="#a8480a"/></linearGradient></defs>';
const full = (art, s) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="${s}" height="${s}">${grad}<rect width="512" height="512" fill="url(#g)"/>${art}</svg>`;
const maskable = full(`<g transform="translate(256 262) scale(.78) translate(-256 -270)">${inner}</g>`, 512);
const jobs = [['icons/icon-192.png', svg, 192, true], ['icons/icon-512.png', svg, 512, true], ['icons/icon-maskable-512.png', maskable, 512, false], ['icons/apple-touch-icon.png', full(inner, 180), 180, false], ['icons/favicon-32.png', svg, 32, true]];
const b = await chromium.launch(); const pg = await b.newPage();
for (const [out, src, size, transparent] of jobs) {
  await pg.setViewportSize({ width: size, height: size });
  await pg.setContent(`<html><body style="margin:0;background:transparent">${src.replace('<svg ', `<svg style="width:${size}px;height:${size}px;display:block" `)}</body></html>`);
  await pg.screenshot({ path: out, omitBackground: transparent, clip: { x: 0, y: 0, width: size, height: size } });
  console.log('wrote', out);
}
await b.close(); copyFileSync('icons/logo.svg', 'icons/favicon.svg');
