// Renders the store-listing screenshots named in manifest.webmanifest, using the built-in demo data at a fixed, busy time of day.
// Usage: serve the folder (npm start), then: node tools/make-screenshots.mjs [http://localhost:3000]
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const base = (process.argv[2] || 'http://127.0.0.1:8123').replace(/\/$/, '') + '/index.html';
const shots = [
  { out: 'screenshots/narrow-today.png', w: 360, h: 780, scale: 1.5, tab: 'today' },
  { out: 'screenshots/narrow-seats.png', w: 360, h: 780, scale: 1.5, tab: 'seats', mode: 'grid' },
  { out: 'screenshots/wide-timeline.png', w: 1280, h: 800, scale: 1, tab: 'seats', mode: 'timeline' },
];
const b = await chromium.launch();
for (const s of shots) {
  const ctx = await b.newContext({ viewport: { width: s.w, height: s.h }, deviceScaleFactor: s.scale, locale: 'en-IN', timezoneId: 'Asia/Kolkata', serviceWorkers: 'block' });
  const pg = await ctx.newPage();
  const noon = new Date(); noon.setHours(11, 30, 0, 0);
  await pg.clock.setFixedTime(noon);
  await pg.addInitScript((m) => { try { localStorage.setItem('saavli.seatMode', m); localStorage.setItem('saavli.noInstall', '1'); } catch { /* ignore */ } }, s.mode || 'grid');
  await pg.goto(base, { waitUntil: 'networkidle' });
  await pg.evaluate(async () => { const { buildDemo } = await import('./js/demo.js'); const { replaceState } = await import('./js/store.js'); replaceState(buildDemo()); });
  await pg.evaluate((t) => window.saavli.go(t), s.tab); await pg.waitForTimeout(700);
  await pg.evaluate(() => document.querySelector('#banners') && (document.querySelector('#banners').innerHTML = ''));
  await pg.screenshot({ path: s.out });
  console.log('wrote', s.out); await ctx.close();
}
await b.close();
