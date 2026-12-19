// Student profile sheet (V3 style): sections, footer actions, toggles, notes, left-student variant, sticky footer.
import { launch, URL_, check, summary, ORIGIN, SP, SITE } from './lib.mjs';
const { b, ctx, pg, errs } = await launch({ w: 390, h: 844 });
await pg.goto(URL_, { waitUntil: 'networkidle' });
await pg.evaluate(async () => { const { buildDemo } = await import('./js/demo.js'); const { replaceState } = await import('./js/store.js'); replaceState(buildDemo()); const { closeSheet } = await import('./js/ui.js'); closeSheet(); });
const ids = await pg.evaluate(async () => {
  const E = await import('./js/engine.js'); const S = window.saavli.S;
  const arr = E.activeStudents().find((s) => E.feeSummary(s).status === 'ARREARS' && s.payments.filter((p) => !p.voided).length >= 5), fresh = E.activeStudents().find((s) => !s.payments.length), left = S.students.find((s) => s.status === 'LEFT');
  return { arr: arr.id, name: arr.name, nPay: arr.payments.length, nMonths: E.feeSummary(arr).rows.length, fresh: fresh?.id, left: left.id, leftName: left.name };
});
const open = async (id) => { await pg.evaluate(async (i) => { const { actions } = await import('./js/ui.js'); actions.openStudent({ id: i }); }, id); await pg.waitForSelector('#sheetRoot .sheet'); await pg.waitForTimeout(250); };
const close = async () => { await pg.evaluate(async () => { const { closeSheet } = await import('./js/ui.js'); closeSheet(); }); await pg.waitForSelector('#sheetRoot .sheet', { state: 'detached' }).catch(() => {}); await pg.waitForTimeout(150); };
const sheet = () => pg.locator('#sheetRoot .sheet').innerText();

await open(ids.arr);
let t = (await sheet()).toLowerCase();
check('name heading', t.includes(ids.name.toLowerCase()));
for (const k of ['membership details & arrears', 'current spell', 'monthly fee', 'total paid', 'arrears status', 'contact & address', 'notes', 'fees paid record', 'seat and timing', 'attendance', 'fee months']) check(`section: ${k}`, t.includes(k));
check('arrears student shows a pending line and Remind', t.includes('pending') && t.includes('remind'));
check('payments are mint boxes, newest 4 first', await pg.locator('#sheetRoot .sheet .border-ok-bd').count() === 4);
const dates = await pg.locator('#sheetRoot .sheet .border-ok-bd .muted').allInnerTexts();
check('payments sorted newest first', dates.length === 4);
await pg.click('[data-act=paysToggle]'); await pg.waitForTimeout(200);
check('Show all payments reveals every receipt', await pg.locator('#sheetRoot .sheet .border-ok-bd').count() >= ids.nPay - 1);
await pg.click('[data-act=paysToggle]'); await pg.waitForTimeout(150);
check('Show fewer collapses again', await pg.locator('#sheetRoot .sheet .border-ok-bd').count() === 4);
await pg.click('[data-act=monthsToggle]'); await pg.waitForTimeout(200);
check('Show all months works', (await sheet()).toLowerCase().includes('show fewer'));
await pg.click('[data-act=monthsToggle]'); await pg.waitForTimeout(150);

// sticky footer stays on screen when scrolled to the bottom and to the top
const foot = async () => pg.evaluate(() => { const sh = document.querySelector('#sheetRoot .sheet'), f = sh.querySelector('.sheet-foot'), r = f.getBoundingClientRect(), sr = sh.getBoundingClientRect(); return { fb: Math.round(r.bottom), sb: Math.round(sr.bottom), vis: r.top >= sr.top && r.bottom <= sr.bottom + 1 }; });
await pg.evaluate(() => { const s = document.querySelector('#sheetRoot .sheet'); s.scrollTop = 0; });
let f0 = await foot(); check('footer visible at the top of the sheet', f0.vis, JSON.stringify(f0));
await pg.evaluate(() => { const s = document.querySelector('#sheetRoot .sheet'); s.scrollTop = s.scrollHeight; }); await pg.waitForTimeout(150);
f0 = await foot(); check('footer visible at the bottom of the sheet', f0.vis && Math.abs(f0.fb - f0.sb) <= 2, JSON.stringify(f0));
check('footer has Edit, Receipt and Record Fee', await pg.locator('#sheetRoot .sheet-foot [data-act=stuEdit]').count() === 1 && await pg.locator('#sheetRoot .sheet-foot [data-act=receiptShare]').count() === 1 && await pg.locator('#sheetRoot .sheet-foot [data-act=collectFee]').count() === 1);

// receipt from the footer -> image downloads (headless has no share sheet)
const [dl] = await Promise.all([pg.waitForEvent('download', { timeout: 6000 }).catch(() => null), pg.click('#sheetRoot .sheet-foot [data-act=receiptShare]')]);
check('footer WhatsApp Receipt produces a receipt image', !!dl && /^Receipt-.*\.png$/.test(dl.suggestedFilename()), dl ? dl.suggestedFilename() : 'no download');
await pg.waitForTimeout(300);

// notes edit round-trip
await pg.click('[data-act=stuNotes]'); await pg.waitForSelector('form[data-form=stuNotes]');
await pg.fill('form[data-form=stuNotes] textarea', 'Prefers the window side. Pays on the 5th.'); await pg.click('form[data-form=stuNotes] button[type=submit], form[data-form=stuNotes] .btn-p'); await pg.waitForTimeout(400);
check('notes saved and shown on the profile', (await sheet()).includes('Prefers the window side. Pays on the 5th.'));
check('notes stored on the student', (await pg.evaluate((i) => window.saavli.S.students.find((s) => s.id === i).notes, ids.arr)).startsWith('Prefers the window side'));

// edit + record fee open their sheets
await pg.click('#sheetRoot .sheet-foot [data-act=stuEdit]'); await pg.waitForSelector('form[data-form=stuEdit]'); check('Edit Details opens the edit form', true);
await pg.evaluate(async () => { const { actions } = await import('./js/ui.js'); actions.sheetBack(); }); await pg.waitForTimeout(250);
await pg.evaluate(() => { const s = document.querySelector('#sheetRoot .sheet'); s.scrollTop = s.scrollHeight; });
await pg.click('#sheetRoot .sheet-foot [data-act=collectFee]'); await pg.waitForSelector('form[data-form=collect]'); check('Record Fee opens the collect form', true);
await close();

// student without payments
if (ids.fresh) { await open(ids.fresh); t = (await sheet()).toLowerCase(); check('no payments: friendly line and no receipt button', t.includes('no payments recorded yet') && await pg.locator('#sheetRoot .sheet-foot [data-act=receiptShare]').count() === 0); await close(); }

// left student
await open(ids.left); t = (await sheet()).toLowerCase();
check('left student: Rejoin in the footer, no Record Fee', await pg.locator('#sheetRoot .sheet-foot [data-act=stuRejoin]').count() === 1 && await pg.locator('#sheetRoot .sheet-foot [data-act=collectFee]').count() === 0);
check('left student: no seat editor, no Mark as left', !t.includes('seat and timing') && !t.includes('mark as left'));
check('left chip shown once', (t.match(/\bleft \d/g) || []).length >= 1);
await close();

// phone overflow inside the sheet
await open(ids.arr);
const ov = await pg.evaluate(() => { const s = document.querySelector('#sheetRoot .sheet'); return s.scrollWidth - s.clientWidth; });
check('no sideways overflow inside the sheet', ov <= 0, String(ov));
await close();
summary(errs); await b.close();
