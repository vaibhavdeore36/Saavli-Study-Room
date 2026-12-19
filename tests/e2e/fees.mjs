// Fees tab (V3 style): grid + list, filters, period controls, export, copy, queue, deep link from Today.
import { launch, URL_, check, summary, ORIGIN, SP, SITE } from './lib.mjs';
const { b, ctx, pg, errs } = await launch({ w: 390, h: 1500 });
await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: ORIGIN });
await pg.goto(URL_, { waitUntil: 'networkidle' });
await pg.evaluate(async () => { const { buildDemo } = await import('./js/demo.js'); const { replaceState } = await import('./js/store.js'); replaceState(buildDemo()); const { closeSheet } = await import('./js/ui.js'); closeSheet(); localStorage.removeItem('saavli.feeView'); });
await pg.evaluate(() => window.saavli.go('fees')); await pg.waitForSelector('#feeBody');
const txt = (sel) => pg.locator(sel).innerText();
const seatsN = await pg.evaluate(() => window.saavli.S.settings.totalSeats);

// 1 grid is the default, one cell per seat
check('title is the V3 heading', (await txt('#main')).includes('Fees, Paid Record & WhatsApp Receipts (₹)'));
check('grid: one cell per seat', await pg.locator('#feeBody [data-act=feeSeat]').count() === seatsN);
check('grid: showing line', (await txt('#feeBody')).includes(`Showing ${seatsN} of ${seatsN} seats`));

// 2 numbers agree with the engine
const truth = await pg.evaluate(async () => {
  const E = await import('./js/engine.js'); const y = String(new Date().getFullYear());
  const col = E.allPayments().filter(({ p }) => p.date.startsWith(y)).reduce((a, { p }) => a + p.amount, 0);
  const arr = E.activeStudents().reduce((a, s) => a + E.feeSummary(s).arrearsAmt, 0);
  const n = (k) => E.activeStudents().filter((s) => E.feeSummary(s).status === k).length;
  return { col, arr, nA: n('ARREARS'), nD: n('DUE'), nAdv: n('ADVANCE'), nP: n('PAID') };
});
const inr = (n) => '₹' + n.toLocaleString('en-IN');
const body = await txt('#feeBody');
check(`collected matches payments (${inr(truth.col)})`, body.includes(inr(truth.col)), body.slice(0, 200));
check(`arrears matches student summaries (${inr(truth.arr)})`, body.includes(inr(truth.arr)), body.slice(0, 200));
const panel = await txt('.panel');
check(`count chips match (${truth.nA} arrears / ${truth.nAdv} adv / ${truth.nP} paid)`, panel.includes(`${truth.nA} Arrears`) && panel.includes(`${truth.nAdv} Adv`) && panel.includes(`${truth.nP} Paid`), panel);

// 3 status chip filters the grid, and a seat opens its fee cards
await pg.click('[data-act=feeFilter][data-f=ARREARS]'); await pg.waitForTimeout(250);
const nArrSeats = await pg.locator('#feeBody [data-act=feeSeat]').count();
check('Arrears Pending chip narrows the grid', nArrSeats > 0 && nArrSeats < seatsN, String(nArrSeats));
check('chip shows as selected', await pg.locator('[data-act=feeFilter][data-f=ARREARS].on').count() === 1);
await pg.locator('#feeBody [data-act=feeSeat]').first().click(); await pg.waitForSelector('#sheetRoot .sheet');
check('seat sheet lists fee cards', await pg.locator('#sheetRoot .sheet article').count() >= 1 && (await txt('#sheetRoot .sheet')).includes('WhatsApp Due'));
await pg.click('#sheetRoot [data-act=closeSheet]'); await pg.waitForSelector('#sheetRoot .sheet', { state: 'detached' });

// 4 list view
await pg.click('[data-act=feeView][data-v=list]'); await pg.waitForTimeout(250);
const listN = await pg.locator('#feeBody article').count();
check('list: arrears students shown', listN > 0 && listN === Math.min(30, truth.nA), `${listN} vs ${truth.nA}`);
check('list: every card says arrears', (await pg.locator('#feeBody article').allInnerTexts()).length > 0 && (await pg.locator('#feeBody article').allInnerTexts()).every((t) => /arrears/i.test(t)));
check('view choice remembered', await pg.evaluate(() => localStorage.getItem('saavli.feeView')) === 'list' || await pg.evaluate(async () => (await import('./js/util.js')).lsGet('saavli.feeView', '')) === 'list');
await pg.click('[data-act=feeFilter][data-f=ALL]'); await pg.waitForTimeout(250);
const first = pg.locator('#feeBody article').first();
check('card has Adjust / Pay', (await first.innerText()).includes('Adjust / Pay'));

// 5 search by name narrows to that student
const name = await pg.evaluate(() => window.saavli.S.students.find((s) => s.status !== 'LEFT').name);
await pg.fill('input[data-input=feeSearch]', name.split(' ')[0]); await pg.waitForTimeout(200);
const hits = await pg.locator('#feeBody article').allInnerTexts();
check(`search "${name.split(' ')[0]}" keeps matching students only`, hits.length >= 1 && hits.every((t) => t.toLowerCase().includes(name.split(' ')[0].toLowerCase())), hits.length + ' cards');
await pg.fill('input[data-input=feeSearch]', ''); await pg.waitForTimeout(200);

// 6 period controls
await pg.click('[data-act=feeMonth][data-m="12"]'); await pg.waitForTimeout(150);
const y = new Date().getFullYear();
check('month chip changes the period', (await txt('#feeBody')).includes(`Collected (Dec ${y})`));
check('month chip selected', await pg.locator('[data-act=feeMonth][data-m="12"].on').count() === 1);
await pg.click('[data-act=feeMonth][data-m=all]'); await pg.waitForTimeout(150);
check('All returns to the year', (await txt('#feeBody')).includes(`Collected (All Months ${y})`));
const years = await pg.locator('select[data-change=feeYear] option').allInnerTexts();
check('year select lists years', years.includes(String(y)), years.join(','));
await pg.selectOption('select[data-change=feeYear]', String(y - 1)); await pg.waitForTimeout(150);
check('year select changes the period', (await txt('#feeBody')).includes(`All Months ${y - 1}`));
await pg.selectOption('select[data-change=feeYear]', String(y)); await pg.waitForTimeout(150);
await pg.click('[data-act=feeSlide][data-d="1"]'); await pg.click('[data-act=feeSlide][data-d="-1"]');

// 7 due day rule
await pg.selectOption('select[data-change=feeDue]', '25'); await pg.waitForTimeout(300);
check('due day saved to settings', await pg.evaluate(() => window.saavli.S.settings.feeDueDay) === 25);
check('due day label updated', (await pg.locator('select[data-change=feeDue]').evaluate((e) => e.options[e.selectedIndex].text)) === '25th');
await pg.selectOption('select[data-change=feeDue]', '10'); await pg.waitForTimeout(300);

// 8 export CSV
const [dl] = await Promise.all([pg.waitForEvent('download', { timeout: 5000 }), pg.click('[data-act=feeExport]')]);
const fs = await import('node:fs'); const path = await dl.path(); const csv = fs.readFileSync(path, 'utf8').replace(/^\uFEFF/, '');
check('CSV downloads with a header', csv.startsWith('Name,Mobile,Seats,Exam,Fee per month,Status') && csv.split('\n').length > 5, csv.slice(0, 120));
check('CSV filename names the period', /saavli-fees-\d{4}\.csv/.test(dl.suggestedFilename()), dl.suggestedFilename());

// 9 copy summary
await pg.click('[data-act=feeCopy]'); await pg.waitForTimeout(300);
const clip = await pg.evaluate(() => navigator.clipboard.readText()).catch(() => '');
check('Copy Summary puts a summary on the clipboard', clip.includes('fees summary') && clip.includes('Arrears:'), clip.slice(0, 120));

// 10 arrears queue opens the message studio
await pg.click('[data-act=msgStudio][data-ids="@arrears"]'); await pg.waitForSelector('#sheetRoot .sheet');
check('Arrears Queue opens the message sheet', (await txt('#sheetRoot .sheet')).length > 40);
await pg.click('#sheetRoot [data-act=closeSheet]').catch(() => {}); await pg.waitForSelector('#sheetRoot .sheet', { state: 'detached' }).catch(() => {});

// 11 collect / receipt buttons exist and work
await pg.click('[data-act=feeFilter][data-f=ALL]'); await pg.waitForTimeout(250);
await pg.locator('#feeBody [data-act=collectFee]').first().click(); await pg.waitForSelector('form[data-form=collect]');
check('Adjust / Pay opens the collect form', true);
await pg.click('#sheetRoot [data-act=closeSheet]').catch(() => {}); await pg.waitForSelector('#sheetRoot .sheet', { state: 'detached' }).catch(() => {});

// 12 Today -> Review lands on the arrears list
await pg.evaluate(() => window.saavli.go('today')); await pg.waitForTimeout(300);
const rev = pg.locator('[data-act=openDues][data-f=ARREARS]').first();
check('Today has a fees review shortcut', await rev.count() === 1);
await rev.click(); await pg.waitForSelector('#feeBody');
check('shortcut opens Fees with the Arrears filter on', await pg.locator('[data-act=feeFilter][data-f=ARREARS].on').count() === 1 && await pg.locator('#feeBody article').count() > 0);

// 13 no horizontal overflow on phone width, both views
for (const v of ['grid', 'list']) { await pg.click(`[data-act=feeView][data-v=${v}]`); await pg.waitForTimeout(150); const o = await pg.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); check(`no horizontal overflow (${v})`, o <= 0, String(o)); }
summary(errs); await b.close();
