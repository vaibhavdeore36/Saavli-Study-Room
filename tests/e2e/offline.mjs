// Offline: after one visit the whole app is in the cache, and the demo hall opens with no network at all.
import { launch, ORIGIN, check, summary } from './lib.mjs';
const { b, ctx, pg, errs } = await launch();
const failed = []; pg.on('requestfailed', (r) => failed.push(r.url()));
await pg.goto(`${ORIGIN}/index.html`, { waitUntil: 'networkidle' });
await pg.click('[data-act=loadDemo]'); await pg.waitForTimeout(900);
const cached = await pg.evaluate(async () => { await navigator.serviceWorker.ready; const k = await caches.keys(); return (await (await caches.open(k[0])).keys()).length; });
await pg.reload({ waitUntil: 'networkidle' });
await ctx.setOffline(true); await pg.reload({ waitUntil: 'domcontentloaded' }); await pg.waitForSelector('#hdr'); await pg.waitForTimeout(500);
check('every app file is precached', cached >= 50, `${cached} files`);
check('the demo hall opens offline with its students', (await pg.evaluate(() => window.saavli.S.students.length)) >= 40);
check('no request failed while offline', failed.length === 0, failed.slice(0, 3).join(' '));
summary(errs); await b.close();
