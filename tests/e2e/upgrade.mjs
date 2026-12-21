// Data formats: newer data is never overwritten by older code, a failed upgrade never touches stored data,
// and a successful upgrade is applied, recorded in the history and saved.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { launch, URL_, ORIGIN, check, summary, step, SP } from './lib.mjs';

/** Everything the app keeps in IndexedDB's kv store: the state, and the keys (state and every journal entry). */
const dump = (pg) => pg.evaluate(() => new Promise((res, rej) => {
  const r = indexedDB.open('saavli-pwa', 1);
  r.onerror = () => rej(r.error);
  r.onsuccess = () => {
    const db = r.result, t = db.transaction(['kv', 'snaps'], 'readonly'), kv = t.objectStore('kv'), out = {};
    kv.getAllKeys().onsuccess = (e) => { out.keys = e.target.result; };
    kv.get('state').onsuccess = (e) => { out.state = e.target.result; };
    t.objectStore('snaps').count().onsuccess = (e) => { out.snaps = e.target.result; };
    t.oncomplete = () => { db.close(); res(out); };
  };
}));
/** Rewrites the stored state the way a newer version would have saved it. */
const saveAs = (pg, extra) => pg.evaluate((x) => new Promise((res, rej) => {
  const r = indexedDB.open('saavli-pwa', 1);
  r.onerror = () => rej(r.error);
  r.onsuccess = () => {
    const db = r.result, t = db.transaction('kv', 'readwrite'), kv = t.objectStore('kv');
    kv.get('state').onsuccess = (e) => kv.put({ ...e.target.result, ...x }, 'state');
    t.oncomplete = () => { db.close(); res(); };
  };
}), extra);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const axeSource = readFileSync(process.env.AXE_PATH || createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
const scan = (pg) => pg.evaluate(async () => (await axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'best-practice'], resultTypes: ['violations'] })).violations.map((v) => `${v.id}(${v.nodes.length}) e.g. ${v.nodes[0].target.join(' ').slice(0, 70)}`));
const allErrs = [];
const withDemo = async (pg) => { await pg.goto(URL_, { waitUntil: 'networkidle' }); await pg.click('[data-act=loadDemo]'); await pg.waitForSelector('#main >> text=Hall right now'); await pg.waitForTimeout(900); };
// a page on the same address that is not the app: it can read and write the same storage without starting the app
const PLAIN = `${ORIGIN}/manifest.webmanifest`;

/* ---- 1. the device holds data from a newer version ---- */
{
  const { b, pg, errs } = await launch();
  await withDemo(pg); await pg.goto(PLAIN);
  await saveAs(pg, { schema: 99, fromTheFuture: { kept: true } });
  const before = await dump(pg), n = before.state.students.length;
  await pg.goto(URL_, { waitUntil: 'networkidle' }); await pg.waitForSelector('#blocked');
  const box = await pg.locator('#blocked').innerText();
  check('newer data: the app stops and says why', /This device has newer data/.test(box) && /data format 99; this version reads up to 13/.test(box) && /Nothing has been changed or lost/.test(box), box);
  check('the app underneath cannot be reached', await pg.evaluate(() => document.getElementById('app').classList.contains('hidden') || document.getElementById('app').inert));
  check('the dialog is announced and focus is inside it', await pg.evaluate(() => { const d = document.getElementById('blocked'); return d.getAttribute('role') === 'alertdialog' && d.contains(document.activeElement); }));
  await pg.evaluate(axeSource);
  const light = await scan(pg); check('the blocked screen passes the accessibility scan (light)', light.length === 0, light.join(' | '));
  await pg.evaluate(() => document.documentElement.classList.add('dark'));
  const dark = await scan(pg); check('and in dark mode', dark.length === 0, dark.join(' | '));
  await pg.evaluate(() => document.documentElement.classList.remove('dark'));
  await pg.waitForTimeout(900);
  await pg.evaluate(() => { window.dispatchEvent(new Event('pagehide')); document.dispatchEvent(new Event('visibilitychange')); });
  await pg.waitForTimeout(500);
  await pg.screenshot({ path: `${SP}/blocked-newer.png` });
  const [dl] = await Promise.all([pg.waitForEvent('download'), pg.click('#blocked [data-act=saveRawCopy]')]);
  const copy = JSON.parse(readFileSync(await dl.path(), 'utf8'));
  check('"Download a copy" gives the stored data exactly, newer fields included', copy.schema === 99 && copy.fromTheFuture?.kept === true && copy.students.length === n && /^saavli-data-copy-\d{4}-\d{2}-\d{2}\.json$/.test(dl.suggestedFilename()), dl.suggestedFilename());
  await pg.goto(PLAIN); const after = await dump(pg);
  check('nothing was written: same state, same keys, no new snapshot', same(after.state, before.state) && same(after.keys, before.keys) && after.snaps === before.snaps, `${after.keys.length} vs ${before.keys.length} keys`);
  allErrs.push(...errs); await b.close();
}

/* ---- 2. another window saves newer data while this one is open ---- */
{
  const { b, ctx, pg, errs } = await launch();
  await withDemo(pg);
  const other = await ctx.newPage(); await other.goto(PLAIN);
  await saveAs(other, { schema: 99, fromTheFuture: { kept: true } });
  const before = await dump(other);
  await other.evaluate(() => { const c = new BroadcastChannel('saavli-sync'); c.postMessage({ tabId: 'a-newer-window', rev: 1 }); setTimeout(() => c.close(), 300); });
  await pg.waitForSelector('#blocked', { timeout: 5000 });
  check('a window that is out of date stops when another saves newer data', /Saavli was updated in another window/.test(await pg.locator('#blocked').innerText()));
  await pg.evaluate(() => { window.saavli.commit('x'); window.dispatchEvent(new Event('pagehide')); });
  await pg.waitForTimeout(900);
  const after = await dump(other);
  check('and it can no longer overwrite what the newer version saved', same(after.state, before.state) && same(after.keys, before.keys), `${after.keys.length} vs ${before.keys.length} keys`);
  allErrs.push(...errs); await b.close();
}

/* ---- 3. a real upgrade, run in the browser: the app is made to believe the format is 14 ---- */
{
  const { b, ctx, pg, errs } = await launch({ opts: { serviceWorkers: 'block' } });
  await withDemo(pg); await pg.goto(PLAIN);
  const before = await dump(pg), n = before.state.students.length;
  const patch = (steps) => async (route) => {
    const res = await route.fetch(); let body = await res.text();
    if (/\/js\/store\.js/.test(route.request().url())) body = body.replace('export const SCHEMA = 13;', 'export const SCHEMA = 14;');
    else body = body.replace('export const MIGRATIONS = [];', `export const MIGRATIONS = [${steps}];`);
    await route.fulfill({ response: res, body });
  };
  const BAD = "{ from: 13, to: 14, note: 'Every student gets a check-in token.', up() { throw new Error('unexpected shape'); } }";
  const GOOD = "{ from: 13, to: 14, note: 'Every student gets a check-in token.', up(s) { for (const st of s.students) st.qr ||= 'qr-' + st.id; } }";

  await ctx.route(/\/js\/(store|core\/migrations)\.js/, patch(BAD));
  await pg.goto(URL_, { waitUntil: 'networkidle' }); await pg.waitForSelector('#blocked');
  const box = await pg.locator('#blocked').innerText();
  check('a failed upgrade stops the app and names the step', /Your data could not be opened/.test(box) && /Upgrading from data format 13 to 14 failed: unexpected shape/.test(box) && /Nothing has been changed/.test(box), box);
  await pg.waitForTimeout(900); await pg.evaluate(() => window.dispatchEvent(new Event('pagehide'))); await pg.waitForTimeout(400);
  await pg.screenshot({ path: `${SP}/blocked-upgrade.png` });
  const [dl] = await Promise.all([pg.waitForEvent('download'), pg.click('#blocked [data-act=saveRawCopy]')]);
  const copy = JSON.parse(readFileSync(await dl.path(), 'utf8'));
  check('the copy of the data is still the old format, all students there', copy.schema === 13 && copy.students.length === n && copy.students.every((s) => s.qr === undefined));
  await pg.goto(PLAIN); const mid = await dump(pg);
  check('a failed upgrade wrote nothing', same(mid.state, before.state) && same(mid.keys, before.keys) && mid.snaps === before.snaps);

  await ctx.unroute(/\/js\/(store|core\/migrations)\.js/); await ctx.route(/\/js\/(store|core\/migrations)\.js/, patch(GOOD));
  await pg.goto(URL_, { waitUntil: 'networkidle' }); await pg.waitForSelector('#main >> text=Hall right now'); await pg.waitForTimeout(900);
  const s = await pg.evaluate(() => ({ schema: window.saavli.S.schema, qr: window.saavli.S.students.every((x) => x.qr === `qr-${x.id}`), n: window.saavli.S.students.length, entry: window.saavli.ledger.tail.find((e) => e.op === 'migrate') }));
  check('a good upgrade is applied to every student', s.schema === 14 && s.qr && s.n === n, JSON.stringify(s));
  check('and recorded in the history in the owner\'s words', !!s.entry && s.entry.text === 'Data upgraded from format 13 to 14: Every student gets a check-in token.', JSON.stringify(s.entry));
  await step('the History screen lists it and the data still agrees with the history', async () => {
    await pg.evaluate(() => window.saavli.go('today')); await pg.click('#main [data-act=openHistory]'); await pg.waitForSelector('#sheetRoot >> text=History is intact', { timeout: 8000 });
    const t = await pg.locator('#sheetRoot').innerText();
    if (!/Data upgraded from format 13 to 14/.test(t)) throw new Error('upgrade entry not listed');
    await pg.screenshot({ path: `${SP}/upgrade-history.png` });
  });
  await pg.keyboard.press('Escape'); await pg.waitForTimeout(300);
  await pg.goto(PLAIN); const done = await dump(pg);
  check('the upgraded data was saved', done.state.schema === 14 && done.state.students.every((x) => x.qr === `qr-${x.id}`));
  allErrs.push(...errs.filter((e) => !/Service Worker registration blocked|Service worker failed/.test(e))); await b.close(); // service workers are blocked on purpose here, so the test can serve modified files
}
summary(allErrs);
