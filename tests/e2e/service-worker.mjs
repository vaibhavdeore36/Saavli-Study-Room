import fs from 'node:fs';
import { launch, URL_, check, summary, ORIGIN, SP, SITE } from './lib.mjs';
import path from 'node:path';
const SW = path.join(SITE, 'sw.js');
const { b, ctx, pg, errs } = await launch({ w: 390, h: 844 });
await pg.goto(URL_, { waitUntil: 'networkidle' });
await pg.click('[data-act=loadDemo]'); await pg.waitForTimeout(1000);
// service worker + precache
const sw = await pg.evaluate(async () => { const r = await navigator.serviceWorker.ready; const keys = await caches.keys(); const c = keys.length ? await (await caches.open(keys[0])).keys() : []; return { scope: r.scope, active: !!r.active, keys, n: c.length }; });
check('service worker active', sw.active && sw.scope.endsWith('/'), JSON.stringify(sw));
check('precache holds the whole app', sw.keys.length === 1 && sw.n >= 50, JSON.stringify(sw));
await pg.waitForTimeout(800); await pg.reload({ waitUntil: 'networkidle' });
check('page is controlled by the worker', await pg.evaluate(() => !!navigator.serviceWorker.controller));
// manifest
const man = await (await ctx.request.get(`${ORIGIN}/manifest.webmanifest`)).json();
let missing = []; for (const ic of [...man.icons, ...(man.screenshots || [])]) { const r = await ctx.request.get(`${ORIGIN}/` + ic.src); if (!r.ok()) missing.push(ic.src); }
check('manifest icons all exist', missing.length === 0 || missing.every((m) => m.startsWith('screenshots/')), missing.join(','));
check('manifest basics', man.display === 'standalone' && man.start_url.includes('source=pwa') && man.icons.some((i) => i.purpose === 'maskable') && man.shortcuts.length >= 3);
// offline
await ctx.setOffline(true); await pg.reload({ waitUntil: 'domcontentloaded' }); await pg.waitForSelector('#app:not(.hidden)', { timeout: 8000 });
check('app boots while offline', await pg.locator('#hdr').count() === 1 && (await pg.locator('#main').innerText()).length > 100);
check('offline banner shown', await pg.locator('#banners >> text=You are offline').count() === 1);
const before = await pg.evaluate(() => window.saavli.S.students.length);
check('data still there offline', before >= 40);
await pg.evaluate(() => window.saavli.go('fees')); await pg.waitForTimeout(400);
check('screens work offline', (await pg.locator('#main').innerText()).includes('Fees') || (await pg.locator('#main').innerText()).length > 200);
await pg.goto(`${ORIGIN}/index.html?tab=revenue&source=pwa`, { waitUntil: 'domcontentloaded' }); await pg.waitForSelector('#app:not(.hidden)'); await pg.waitForTimeout(600);
check('deep link works offline (?tab=revenue)', await pg.locator('#hdr').innerText().then((t) => t.length > 0) && await pg.locator('canvas').count() >= 1);
check('query string cleaned from the address bar', !pg.url().includes('tab='));
await ctx.setOffline(false);
// deep links online
await pg.goto(`${ORIGIN}/index.html?action=collect&source=shortcut`, { waitUntil: 'networkidle' }); await pg.waitForTimeout(600);
check('shortcut ?action=collect opens the collect sheet', (await pg.locator('#sheetRoot .sheet').count()) === 1 && (await pg.locator('#sheetRoot .sheet').innerText()).toLowerCase().includes('collect'));
await pg.goto(`${ORIGIN}/index.html?seat=5`, { waitUntil: 'networkidle' }); await pg.waitForTimeout(600);
check('?seat=5 opens seat 5', (await pg.locator('#sheetRoot .sheet').innerText()).includes('Seat #5'));
await pg.goto(`${ORIGIN}/index.html?action=eraseAll`, { waitUntil: 'networkidle' }); await pg.waitForTimeout(500);
check('destructive action names in a link are ignored', await pg.locator('#dialogRoot form').count() === 0 && await pg.locator('#sheetRoot .sheet').count() === 0);
// update flow: change sw.js bytes, ask the page to check, expect the banner, then apply
const orig = fs.readFileSync(SW, 'utf8');
fs.writeFileSync(SW, orig + '\n// test-bump ' + Date.now());
await pg.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration(); await r.update(); });
await pg.waitForSelector('#banners >> text=new version', { timeout: 8000 }).catch(() => {});
check('update banner appears when a new build is ready', await pg.locator('#banners >> text=new version').count() === 1);
await pg.screenshot({ path: `${SP}/update_banner.png` });
await Promise.all([pg.waitForEvent('load').catch(() => {}), pg.click('[data-act=applyUpdate]')]);
await pg.waitForTimeout(1500);
check('Update now reloads and keeps the data', await pg.evaluate(() => window.saavli.S.students.length) === before);
fs.writeFileSync(SW, orig);
summary(errs); await b.close();
