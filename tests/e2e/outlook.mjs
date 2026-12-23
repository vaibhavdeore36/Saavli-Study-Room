// Money outlook: overdue money by age, collection habits and next month's forecast. Opened from Fees, Today and the palette;
// every number on the screen is compared with the calculation (lib/receivables.js) and with the fee engine's own arrears.
import fs from 'node:fs';
import { launch, fakeClock, URL_, check, summary, SP, pageToday } from './lib.mjs';

const { b, pg, errs } = await launch({ w: 390, h: 844 });
await pg.goto(URL_, { waitUntil: 'networkidle' }); await pg.click('[data-act=loadDemo]'); await pg.waitForTimeout(700);
await pg.evaluate(() => { document.querySelector('#toastRoot').innerHTML = ''; });
// The demo hall is built relative to today, so before its due day (the 10th) nothing in it is more than 60 days overdue.
// Void one payment for a month three months back, so that every day of the month tests the same thing.
const oldId = await pg.evaluate(async () => {
  const { S } = await import('./js/store.js'); const { voidPayment } = await import('./js/ops.js'); const { curYm, ymAdd } = await import('./js/util.js'); const ym = ymAdd(curYm(), -3);
  for (const s of S.students) { if (s.status !== 'ACTIVE') continue; const p = s.payments.find((x) => !x.voided && Object.keys(x.alloc || {}).length === 1 && x.alloc[ym]); if (p) { voidPayment(s.id, p.id, 'E2E: an old due'); return s.id; } }
  return null;
});
check('set-up: one student owes a month from three months ago', !!oldId);

const money = (t) => Number(String(t).replace(/[^\d]/g, ''));
const sheet = () => pg.locator('#sheetRoot .sheet');
const text = () => pg.locator('#olPanel').innerText();
const lib = (fn, arg) => pg.evaluate(async ([f, a]) => { const L = await import('./js/lib/receivables.js'); return JSON.parse(JSON.stringify(L[f](a))); }, [fn, arg]);
const engineArrears = () => pg.evaluate(async () => { const { S } = await import('./js/store.js'); const E = await import('./js/engine.js'); return S.students.reduce((n, s) => n + E.feeSummary(s).arrearsAmt, 0); });
const close = async () => { await pg.evaluate(async () => { const { closeSheet } = await import('./js/ui.js'); closeSheet(); }); await pg.waitForTimeout(200); };
const tile = (i) => pg.locator('#olPanel .stat').nth(i).locator('.tnum').first().innerText();

/* ---------- opening it from the Fees tab ---------- */
await pg.evaluate(() => window.saavli.go('fees')); await pg.waitForTimeout(300);
check('the Fees tab has an Outlook button', await pg.locator('#main [data-act=openOutlook]').count() === 1);
await pg.click('#main [data-act=openOutlook]'); await pg.waitForSelector('#olPanel');
check('it opens the Money outlook on the Overdue tab', /Money outlook/.test(await sheet().innerText()) && await pg.getAttribute('#ol-tab-overdue', 'aria-selected') === 'true' && await pg.getAttribute('#ol-tab-next', 'aria-selected') === 'false');
check('the sheet is named for screen readers, and the tabs control one panel', await pg.getAttribute('#sheetRoot .sheet', 'aria-labelledby') === 'sheetTitle' && await pg.getAttribute('#olPanel', 'role') === 'tabpanel' && await pg.getAttribute('#olPanel', 'aria-labelledby') === 'ol-tab-overdue');

/* ---------- the overdue numbers ---------- */
const truth = await engineArrears(), total = money(await tile(0));
check(`"Overdue now" is exactly the fee engine's arrears (${truth})`, truth > 0 && total === truth, `${total} vs ${truth}`);
const aging = await lib('aging');
check('the oldest overdue fee is the one the calculation says', money(await tile(1)) === aging.rows[0].days && aging.rows[0].days > 0, `${await tile(1)} vs ${aging.rows[0].days}`);
const groups = await pg.locator('#olPanel [data-act=olBucket]').evaluateAll((els) => els.map((e) => ({ id: e.dataset.b, text: e.innerText, pressed: e.getAttribute('aria-pressed'), disabled: e.disabled })));
const amountOf = (g) => money(g.text.split('\n').find((l) => /₹/.test(l))), studentsOf = (g) => money((g.text.match(/(\d+) students?/) || [0, 0])[1]);
check('there are four age groups, none pressed yet', groups.map((g) => g.id).join() === 'd30,d60,d90,d90p' && groups.every((g) => g.pressed === 'false'));
check('the age groups add up to the total', groups.reduce((n, g) => n + amountOf(g), 0) === total, groups.map(amountOf).join('+'));
check('each age group shows what the calculation says', groups.every((g, i) => amountOf(g) === aging.byBucket[i].amount && studentsOf(g) === aging.byBucket[i].students));
check('an empty group cannot be pressed', groups.filter((g) => amountOf(g) === 0).every((g) => g.disabled));

const rowsNow = () => pg.locator('#olPanel article[data-row]').evaluateAll((els) => els.map((e) => ({ id: e.dataset.row, amount: e.querySelector('.text-right .money').textContent, text: e.innerText })));
let rows = await rowsNow();
check('every student who owes appears once, longest overdue first', rows.length === aging.students && rows.map((r) => r.id).join() === aging.rows.map((r) => r.s.id).join(), `${rows.length} vs ${aging.students}`);
check('their amounts add up to the total', rows.reduce((n, r) => n + money(r.amount), 0) === total);

/* ---------- filtering by age ---------- */
const full = groups.filter((g) => amountOf(g) > 0), g1 = full.find((g) => g.id !== 'd30') || full[0], g2 = full.find((g) => g !== g1);
check('at least two age groups have money', full.length >= 2 && !!g2, full.map((g) => g.id).join());
const label = (g) => g.text.split('\n')[0].trim().toLowerCase();
await pg.click(`#olPanel [data-act=olBucket][data-b=${g1.id}]`); await pg.waitForTimeout(100);
check('tapping a group presses it and the keyboard stays on it', await pg.getAttribute(`[data-act=olBucket][data-b=${g1.id}]`, 'aria-pressed') === 'true' && await pg.evaluate(() => document.activeElement?.dataset?.b) === g1.id);
rows = await rowsNow();
check('the list narrows to that group, and its amounts add up to the group', rows.length === studentsOf(g1) && rows.reduce((n, r) => n + money(r.amount), 0) === amountOf(g1), `${rows.length} rows ${rows.map((r) => r.amount).join('+')} vs ${studentsOf(g1)} / ${amountOf(g1)}`);
check('it says what is being shown', (await text()).includes(`Showing the fees that are ${label(g1)} overdue`));
await pg.click(`#olPanel [data-act=olBucket][data-b=${g2.id}]`); await pg.waitForTimeout(100);
rows = await rowsNow();
check('two groups can be shown together', rows.reduce((n, r) => n + money(r.amount), 0) === amountOf(g1) + amountOf(g2), rows.map((r) => r.amount).join('+'));
await pg.click('#olPanel [data-act=olAll]'); await pg.waitForTimeout(100);
rows = await rowsNow();
check('"Show everything" brings everyone back', rows.length === aging.students && (await pg.locator('[data-act=olBucket][aria-pressed=true]').count()) === 0);

/* ---------- acting on a student ---------- */
const first = pg.locator('#olPanel article[data-row]').first(), name = (await first.locator('button.pii').first().innerText()).trim();
await first.locator('[data-act=collectFee]').click(); await pg.waitForSelector('#sheetRoot >> text=Collect fee'); await pg.waitForTimeout(150);
check('Collect opens the fee sheet for that student', (await sheet().innerText()).includes(name));
await pg.click('#sheetRoot [data-act=sheetBack]'); await pg.waitForSelector('#olPanel'); await pg.waitForTimeout(150);
check('Back returns to the outlook', /Money outlook/.test(await sheet().innerText()) && await pg.locator('#olPanel article[data-row]').count() === aging.students);
await first.locator('[data-act=msgStudio]').click(); await pg.waitForSelector('#sheetRoot >> text=Message studio'); await pg.waitForTimeout(150);
let msg = await sheet().innerText();
check('Remind opens the message studio with the fee-pending text for that one student', /1 recipient/.test(msg) && msg.includes(name.split(' ')[0]) && /pending/i.test(msg), msg.slice(0, 200));
await pg.click('#sheetRoot [data-act=sheetBack]'); await pg.waitForSelector('#olPanel'); await pg.waitForTimeout(150);
await pg.click('#olPanel [data-act=msgStudio][data-ids*=","]'); await pg.waitForSelector('#sheetRoot >> text=Message studio'); await pg.waitForTimeout(150);
msg = await sheet().innerText();
check(`"Remind ${aging.students}" puts everyone who owes into one queue`, new RegExp(`${aging.students} recipients`).test(msg), msg.slice(0, 200));
await pg.click('#sheetRoot [data-act=sheetBack]'); await pg.waitForSelector('#olPanel'); await pg.waitForTimeout(150);

/* ---------- copy and export ---------- */
await pg.click('#olPanel [data-act=olCopy]'); await pg.waitForTimeout(250);
check('Copy says it copied the summary', /Overdue summary copied/.test(await pg.locator('#toastRoot').innerText()));
const [dl] = await Promise.all([pg.waitForEvent('download'), pg.click('#olPanel [data-act=olExport]')]);
const today = await pageToday(pg);
check('CSV downloads under a dated name', dl.suggestedFilename() === `saavli-overdue-${today}.csv`, dl.suggestedFilename());
const csv = fs.readFileSync(await dl.path(), 'utf8').replace(/^\uFEFF/, '').trim().split(/\r?\n/);
const head = csv[0].split(','), amountCol = head.indexOf('Amount overdue');
check('the file has one line per student and the amounts add up to the total', csv.length === aging.students + 1 && amountCol > 0 && csv.slice(1).reduce((n, l) => n + Number(l.split(',').at(-2)), 0) === total, `${csv.length} lines; ${csv[0]}`);

/* ---------- collection ---------- */
await pg.click('#ol-tab-collection'); await pg.waitForTimeout(150);
check('Collection becomes the selected tab and the keyboard stays on it', await pg.getAttribute('#ol-tab-collection', 'aria-selected') === 'true' && await pg.evaluate(() => document.activeElement?.id) === 'ol-tab-collection');
const col = await lib('collection');
const monthRows = await pg.locator('#olPanel ul[aria-label="Collection by month"] > li').evaluateAll((els) => els.map((e) => [...e.innerText.matchAll(/₹([\d,]+)/g)].map((m) => Number(m[1].replace(/,/g, '')))));
check('one line per month, newest first, with the amounts the calculation gives', JSON.stringify(monthRows) === JSON.stringify([...col.rows].reverse().map((r) => [r.onTime, r.later, r.owed, r.billed])), JSON.stringify(monthRows));
check('on time, later and unpaid always add up to what was billed', monthRows.every(([a, c, d, e]) => a + c + d === e));
const t2 = await text();
check('the hall\'s record is shown', new RegExp(`${col.hall.onTimePct}%`).test(t2) && new RegExp(`${col.hall.paidPct}%`).test(t2) && /still open/.test(t2));
const late = await lib('usuallyLate');
check('"Usually pay late" lists the students the calculation finds', await pg.locator('#olPanel [data-late]').count() === late.length && late.length > 0, `${late.length}`);
const lateIds = await pg.locator('#olPanel [data-late]').evaluateAll((els) => els.map((e) => e.dataset.late));
check('the most reliably late come first', lateIds.join() === late.map((x) => x.s.id).join());

/* ---------- next month ---------- */
await pg.click('#ol-tab-next'); await pg.waitForTimeout(150);
const f = await lib('forecast'), t3 = await text(), has = (n) => t3.includes(`₹${n.toLocaleString('en-IN')}`);
check('it names the month and gives both ends of the range', new RegExp(`Expected in ${f.label}`, 'i').test(t3) && f.cash && has(f.cash.cautious) && has(f.cash.likely), t3.slice(0, 200));
check('cautious is never above likely, and likely never above what falls due', f.cash.cautious <= f.cash.likely && f.byEnd <= f.billed && f.onTime <= f.byEnd);
check('the fees falling due and the confidence are shown', has(f.billed) && /Good basis/.test(t3) && new RegExp(`${f.students} students`).test(t3));

/* ---------- students who have left ---------- */
await close();
await pg.evaluate(async (id) => {
  const { S, commit } = await import('./js/store.js'); const E = await import('./js/engine.js');
  const s = S.students.find((x) => x.status === 'ACTIVE' && x.id !== id && E.feeSummary(x).arrearsAmt > 0); const last = s.spells.at(-1);
  s.status = 'LEFT'; s.leftDate = `${last.from}-28`; s.leftReason = 'E2E'; last.to = E.feeSummary(s).arrears.at(-1).ym; window.__leaver = s.id; commit('E2E: student left owing');
}, oldId);
await pg.evaluate(async () => { const { actions } = await import('./js/ui.js'); actions.openOutlook({}); }); await pg.waitForSelector('#olPanel'); await pg.waitForTimeout(200);
const leaver = await pg.evaluate(() => window.__leaver);
check('a student who left still owes: listed, marked Left, and counted in "Owed by leavers"', await pg.locator(`#olPanel article[data-row="${leaver}"]`).innerText().then((x) => /Left/.test(x)) && money(await tile(3)) > 0);
check('and the total still equals the fee engine\'s arrears', money(await tile(0)) === await engineArrears());

/* ---------- it stays current while open ---------- */
const before = money(await tile(0)), victim = await pg.locator(`#olPanel article[data-row]:not([data-row="${oldId}"]):not([data-row="${leaver}"])`).first().getAttribute('data-row');
const paid = await pg.evaluate(async (id) => { const E = await import('./js/engine.js'); const { recordPayment } = await import('./js/ops.js'); const s = E.studentById(id), f = E.feeSummary(s), amt = f.arrearsAmt; recordPayment(id, { months: f.arrears.map((r) => r.ym), amount: amt, mode: 'Cash', date: new Date().toLocaleDateString('en-CA') }); return amt; }, victim);
await pg.waitForTimeout(500);
check(`recording that student's payment updates the open screen (${before} to ${before - paid})`, money(await tile(0)) === before - paid && await pg.locator(`#olPanel article[data-row="${victim}"]`).count() === 0, `${await tile(0)}`);
check('still the fee engine\'s figure', money(await tile(0)) === await engineArrears());

/* ---------- Today and the palette ---------- */
await close(); await pg.evaluate(() => window.saavli.go('today')); await pg.waitForTimeout(300);
const agingNow = await lib('aging'), old = agingNow.byBucket.filter((x) => x.from > 60).reduce((n, x) => n + x.amount, 0);
const item = pg.locator('#main [data-act=openOutlook]');
check('Today lists the money that is more than 60 days overdue', old > 0 && await item.count() === 1 && (await pg.locator('#main').innerText()).includes(`₹${old.toLocaleString('en-IN')} overdue for more than 60 days`), `${old}`);
await item.click(); await pg.waitForSelector('#olPanel'); await pg.waitForTimeout(150);
const pressed = await pg.locator('[data-act=olBucket][aria-pressed=true]').evaluateAll((els) => els.map((e) => e.dataset.b).join());
check('its button opens the outlook on exactly those groups', pressed === 'd90,d90p', pressed);
check('and the list holds only students who are more than 60 days overdue', (await rowsNow()).reduce((n, r) => n + money(r.amount), 0) === old);
await close();
await pg.keyboard.press('Control+k'); await pg.waitForSelector('#palInput'); await pg.fill('#palInput', 'overdue'); await pg.waitForTimeout(150);
check('the palette offers "Overdue money by age"', /Overdue money by age/.test(await pg.locator('#palList').innerText()));
await pg.keyboard.press('Enter'); await pg.waitForSelector('#olPanel'); await pg.waitForTimeout(150);
check('choosing it opens the Overdue tab', await pg.getAttribute('#ol-tab-overdue', 'aria-selected') === 'true'); await close();
await pg.keyboard.press('Control+k'); await pg.waitForSelector('#palInput'); await pg.fill('#palInput', 'forecast'); await pg.waitForTimeout(150);
await pg.keyboard.press('Enter'); await pg.waitForSelector('#olPanel'); await pg.waitForTimeout(150);
check('"Next month forecast" opens the Next month tab', await pg.getAttribute('#ol-tab-next', 'aria-selected') === 'true'); await close();
await pg.keyboard.press('Control+k'); await pg.waitForSelector('#palInput'); await pg.fill('#palInput', 'collection'); await pg.waitForTimeout(150);
await pg.keyboard.press('Enter'); await pg.waitForSelector('#olPanel'); await pg.waitForTimeout(150);
check('"Collection efficiency" opens the Collection tab', await pg.getAttribute('#ol-tab-collection', 'aria-selected') === 'true');

/* ---------- keyboard, privacy ---------- */
await pg.focus('#ol-tab-overdue'); await pg.keyboard.press('Enter'); await pg.waitForTimeout(100);
check('a tab works from the keyboard', await pg.getAttribute('#ol-tab-overdue', 'aria-selected') === 'true');
check('names and amounts carry the privacy blur', await pg.locator('#olPanel .pii').count() > 0 && await pg.locator('#olPanel .money').count() > 5);
await pg.screenshot({ path: `${SP}/outlook-phone.png` });
await pg.keyboard.press('Escape'); await pg.waitForTimeout(250);
check('Escape closes it', await pg.locator('#olPanel').count() === 0);

/* ---------- empty hall ---------- */
await pg.evaluate(async () => { const { replaceState, emptyState } = await import('./js/store.js'); replaceState(emptyState()); const { actions } = await import('./js/ui.js'); actions.openOutlook({}); });
await pg.waitForSelector('#olPanel'); await pg.waitForTimeout(200);
check('with no students: nothing overdue, and it says so', /Nothing is overdue/.test(await text()) && money(await tile(0)) === 0);
await pg.click('#ol-tab-collection'); await pg.waitForTimeout(100);
check('collection says there is nothing to look at yet', /No fees to look at yet/.test(await text()));
await pg.click('#ol-tab-next'); await pg.waitForTimeout(100);
check('next month says nothing falls due', /Nothing falls due in/.test(await text()));
await close();

/* ---------- a small phone and a desktop: nothing sticks out ---------- */
for (const [w, h] of [[320, 640], [1100, 900]]) {
  const p2 = await fakeClock(await b.newContext({ viewport: { width: w, height: h }, locale: 'en-IN', timezoneId: 'Asia/Kolkata' })).then((c) => c.newPage());
  await p2.goto(URL_, { waitUntil: 'networkidle' }); await p2.click('[data-act=loadDemo]'); await p2.waitForTimeout(700); await p2.evaluate(() => { document.querySelector('#toastRoot').innerHTML = ''; });
  for (const tab of ['overdue', 'collection', 'next']) {
    await p2.evaluate(async (t) => { const { actions } = await import('./js/ui.js'); actions.openOutlook({ tab: t }); }, tab); await p2.waitForSelector('#olPanel'); await p2.waitForTimeout(350);
    const wide = await p2.evaluate(() => { const s = document.querySelector('#sheetRoot .sheet'); return s.scrollWidth - s.clientWidth; });
    check(`${tab} tab at ${w}px wide has no sideways scrolling`, wide <= 1, `${wide}px too wide`);
    if (w === 1100) await p2.screenshot({ path: `${SP}/outlook-${tab}-desktop.png` });
  }
  await p2.close();
}
summary(errs.filter((e) => !/Service Worker registration|serviceWorker/i.test(e))); await b.close();
