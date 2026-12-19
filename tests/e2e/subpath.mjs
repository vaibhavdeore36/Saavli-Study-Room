// GitHub Pages serves the app from /<repo>/, not from the root. Everything must work from a sub-folder, offline too.
import { launch, SUB, check, summary } from './lib.mjs';
const { b, ctx, pg, errs } = await launch();
const bad = []; pg.on('requestfailed', (r) => bad.push(`failed ${r.url()}`)); pg.on('response', (r) => { if (r.status() >= 400) bad.push(`${r.status()} ${r.url()}`); });
await pg.goto(SUB, { waitUntil: 'networkidle' });
const scope = await pg.evaluate(async () => (await navigator.serviceWorker.ready).scope);
await pg.click('[data-act=loadDemo]'); await pg.waitForTimeout(800);
await pg.reload({ waitUntil: 'networkidle' });
await ctx.setOffline(true);
await pg.goto(`${SUB}?tab=fees&source=pwa`, { waitUntil: 'domcontentloaded' }); await pg.waitForSelector('#hdr'); await pg.waitForTimeout(500);
const start = await pg.evaluate(async () => (await (await fetch('manifest.webmanifest')).json()).start_url);
check('the service worker scope is the sub-folder', scope === SUB, scope);
check('the demo hall opens offline from the sub-folder', (await pg.evaluate(() => window.saavli.S.students.length)) >= 40);
check('the manifest start_url is relative', !start.startsWith('/'), start);
check('no failed or 4xx requests', bad.length === 0, bad.slice(0, 3).join(' | '));
summary(errs); await b.close();
