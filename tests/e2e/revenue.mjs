// Revenue tab (V3 style): tiles, sheets, ledger drill-down, basis/year switches, exports, numbers vs the engine.
import { launch, URL_, check, summary, ORIGIN, SP, SITE, thisYear } from './lib.mjs';
const { b, ctx, pg, errs } = await launch({ w: 390, h: 1500 });
await pg.goto(URL_, { waitUntil: 'networkidle' });
await pg.evaluate(async () => { const { buildDemo } = await import('./js/demo.js'); const { replaceState } = await import('./js/store.js'); replaceState(buildDemo()); const { closeSheet } = await import('./js/ui.js'); closeSheet(); });
await pg.evaluate(() => window.saavli.go('revenue')); await pg.waitForSelector('#chRev');
const txt = (sel) => pg.locator(sel).innerText();
const inr = (n) => (n < 0 ? '-' : '') + '₹' + Math.abs(Math.round(n)).toLocaleString('en-IN');
// The year under test is the one with the most payments: on a pretend date early in January the current year has hardly any.
const y = await pg.evaluate(async () => { const E = await import('./js/engine.js'); const n = {}; for (const { p } of E.allPayments()) n[p.date.slice(0, 4)] = (n[p.date.slice(0, 4)] || 0) + 1; return Number(Object.entries(n).sort((a, b) => b[1] - a[1] || b[0] - a[0])[0][0]); });
if (y !== thisYear()) { await pg.selectOption('select[data-change=rvYear]', String(y)); await pg.waitForSelector('#chRev'); await pg.waitForTimeout(300); }
const truth = await pg.evaluate(async (yr) => {
  const E = await import('./js/engine.js'); const P = await import('./js/parts.js');
  const pays = E.allPayments().filter(({ p }) => p.date.startsWith(String(yr))), exps = E.allExpenses().filter((e) => e.date.startsWith(String(yr)));
  const col = pays.reduce((a, { p }) => a + p.amount, 0), ex = exps.reduce((a, e) => a + e.amount, 0), d = P.duesTotal();
  const byMonth = {}; for (const { p } of pays) byMonth[p.date.slice(5, 7)] = (byMonth[p.date.slice(5, 7)] || 0) + p.amount; // the busiest month of that year
  const [mm, dec] = Object.entries(byMonth).sort((a, b) => b[1] - a[1] || b[0].localeCompare(a[0]))[0];
  const earned = E.allPayments().reduce((a, { p }) => a + ((p.alloc && Object.entries(p.alloc).filter(([k]) => k.startsWith(String(yr))).reduce((x, [, v]) => x + v, 0)) || 0), 0);
  const upi = pays.filter(({ p }) => p.mode === 'UPI').reduce((a, { p }) => a + p.amount, 0);
  return { col, ex, n: pays.length, nExp: exps.length, owed: d.amt, owedN: d.n, dec, mm, earned, upi };
}, y);

// 1 heading + tiles agree with the engine
const main = (await txt('#main')).replace(/\s+/g, ' ');
check('V3 heading', main.includes('Revenue, Collections & Net Surplus (₹)'));
check(`Fees collected tile ${inr(truth.col)} / ${truth.n} payments`, main.includes(inr(truth.col)) && main.includes(`${truth.n} payments (tap to view)`));
check(`Logged expenses tile ${inr(truth.ex)}`, main.includes(inr(truth.ex)) && main.includes('Services & bills (tap to sort)'));
check(`Net surplus tile ${inr(truth.col - truth.ex)}`, main.includes(inr(truth.col - truth.ex)));
check(`Pending arrears tile ${inr(truth.owed)} / ${truth.owedN} students`, main.includes(inr(truth.owed)) && main.includes(`${truth.owedN} students`));
check('UPI chip matches', main.includes(`UPI: ${inr(truth.upi)}`));
check('margin and collection chips present', /Net margin: -?\d+%/.test(main) && /Collection rate: \d+%/.test(main));
check('three charts drawn', await pg.locator('canvas').count() === 3);

// 2 ledger: 12 rows + total, the busiest month's collection matches
const monthName = new Date(y, Number(truth.mm) - 1, 1).toLocaleString('en-US', { month: 'long' });
check('ledger has 12 month links', await pg.locator('[data-act=rvMonth]').count() === 12);
const decRow = await pg.locator(`tr:has([data-act=rvMonth][data-ym$="-${truth.mm}"])`).innerText();
check(`${monthName} row shows ${truth.dec.toLocaleString('en-IN')}`, decRow.includes(truth.dec.toLocaleString('en-IN')), decRow.replace(/\s+/g, ' '));
const foot = await txt('tfoot');
check('total row equals the tiles', foot.includes(truth.col.toLocaleString('en-IN')) && foot.includes(truth.ex.toLocaleString('en-IN')), foot.replace(/\s+/g, ' '));

// 3 payments sheet
await pg.click('[data-act=rvPays]'); await pg.waitForSelector('#sheetRoot .sheet');
check('payments sheet lists rows', await pg.locator('#rvPayBody [data-act=openStudent]').count() === 40 || await pg.locator('#rvPayBody [data-act=openStudent]').count() > 0);
check('payments sheet header counts', (await txt('#rvPayBody')).includes(`${truth.n} payments`));
await pg.click('[data-act=rvPayMode][data-m=Cash]'); await pg.waitForTimeout(200);
const cashRows = await pg.locator('#rvPayBody [data-act=openStudent]').allInnerTexts();
check('mode chip filters to Cash only', cashRows.length > 0 && cashRows.every((t) => t.includes('Cash')));
await pg.click('[data-act=rvPayMode][data-m=all]'); await pg.waitForTimeout(150);
const nm = (await pg.locator('#rvPayBody .pii').first().innerText()).split(' ')[0];
await pg.fill('input[data-input=rvPaySearch]', nm); await pg.waitForTimeout(250);
const sr = await pg.locator('#rvPayBody [data-act=openStudent]').allInnerTexts();
check(`search "${nm}" narrows the list`, sr.length > 0 && sr.every((t) => t.toLowerCase().includes(nm.toLowerCase())), String(sr.length));
await pg.fill('input[data-input=rvPaySearch]', ''); await pg.waitForTimeout(200);
check('show more reveals the rest', await pg.locator('[data-act=rvPayMore]').count() === 1);
await pg.click('[data-act=rvPayMore]'); await pg.waitForTimeout(150);
check('list grew after show more', await pg.locator('#rvPayBody [data-act=openStudent]').count() === 80);
await pg.click('#sheetRoot [data-act=closeSheet]'); await pg.waitForSelector('#sheetRoot .sheet', { state: 'detached' });

// 4 expenses sheet sorts
await pg.click('[data-act=rvExps]'); await pg.waitForSelector('#rvExpBody');
check('expenses sheet shows total and categories', (await txt('#rvExpBody')).includes(inr(truth.ex)) && (await txt('#rvExpBody')).includes('Electricity'));
await pg.click('[data-act=rvSort][data-s=amount]'); await pg.waitForTimeout(150);
const amts = (await pg.locator('#rvExpBody .divide-y > div .money').allInnerTexts()).map((t) => Number(t.replace(/[^\d]/g, '')));
check('Highest sort is descending', amts.length > 3 && amts.every((v, i) => i === 0 || amts[i - 1] >= v), amts.slice(0, 6).join(','));
await pg.click('[data-act=rvSort][data-s=service]'); await pg.waitForTimeout(150);
const svc = await pg.locator('#rvExpBody .divide-y > div .font-bold').allInnerTexts();
check('Category sort groups by service', svc.length > 3 && svc.every((v, i) => i === 0 || svc[i - 1].localeCompare(v) <= 0), svc.slice(0, 6).join(','));
await pg.click('#sheetRoot [data-act=closeSheet]'); await pg.waitForSelector('#sheetRoot .sheet', { state: 'detached' });

// 5 month drill-down
await pg.click(`[data-act=rvMonth][data-ym$="-${truth.mm}"]`); await pg.waitForSelector('#sheetRoot .sheet');
const ms = await txt('#sheetRoot .sheet');
check(`month sheet titled ${monthName}`, ms.includes(`${monthName} ${y}`) && ms.toLowerCase().includes('collection rate'));
check(`month sheet collected ${truth.dec.toLocaleString('en-IN')}`, ms.includes(truth.dec.toLocaleString('en-IN')));
await pg.click('#sheetRoot [data-act=closeSheet]'); await pg.waitForSelector('#sheetRoot .sheet', { state: 'detached' });

// 6 basis + year switches
await pg.click('[data-act=rvBasis][data-b=earned]'); await pg.waitForTimeout(300);
const m2 = await txt('#main');
check('earned basis relabels the tile and uses allocations', m2.includes('FEES EARNED') && m2.includes(inr(truth.earned)), m2.slice(0, 300).replace(/\s+/g, ' '));
await pg.click('[data-act=rvBasis][data-b=cash]'); await pg.waitForTimeout(300);
const other = await pg.$$eval('select[data-change=rvYear] option', (os, yy) => os.map((o) => o.value).find((v) => v !== String(yy)), y);
await pg.selectOption('select[data-change=rvYear]', other); await pg.waitForTimeout(300);
check('another year renders without errors', (await txt('#main')).includes('Revenue, Collections'));
await pg.selectOption('select[data-change=rvYear]', String(y)); await pg.waitForTimeout(300);

// 7 export sheet + CSV
await pg.click('[data-act=rvExport]'); await pg.waitForSelector('#sheetRoot .sheet');
check('export sheet offers 4 options', await pg.locator('#sheetRoot .sheet [data-act=exportCsv]').count() === 3 && await pg.locator('#sheetRoot .sheet [data-act=printReport]').count() === 1);
const [dl] = await Promise.all([pg.waitForEvent('download', { timeout: 5000 }), pg.click('#sheetRoot [data-act=exportCsv][data-what=monthly]')]);
const fs = await import('node:fs'); const csv = fs.readFileSync(await dl.path(), 'utf8').replace(/^\uFEFF/, '');
check('monthly CSV has margin + collection columns and 12 rows', csv.startsWith('Month,Cash received,Fees earned,Expenses,Net (selected basis),Margin %,Collection rate %') && csv.trim().split('\n').length === 13, csv.slice(0, 160));
const [dl2] = await Promise.all([pg.waitForEvent('download', { timeout: 5000 }), pg.click('#sheetRoot [data-act=exportCsv][data-what=payments]')]);
const csv2 = fs.readFileSync(await dl2.path(), 'utf8').replace(/^\uFEFF/, '');
check('payments CSV has the register', csv2.startsWith('Receipt,Date,Student') && csv2.trim().split('\n').length > truth.n, String(csv2.trim().split('\n').length));
await pg.click('#sheetRoot [data-act=closeSheet]'); await pg.waitForSelector('#sheetRoot .sheet', { state: 'detached' });

// 8 arrears tile jumps to Fees (arrears filter)
await pg.click('[data-act=openDues][data-f=ARREARS]'); await pg.waitForSelector('#feeBody'); await pg.waitForTimeout(200);
check('Pending arrears tile opens Fees filtered to arrears', await pg.locator('[data-act=feeFilter][data-f=ARREARS].on').count() === 1);

// 9 layout: no horizontal overflow at phone width, plus the ledger fits without its own scroller
await pg.evaluate(() => window.saavli.go('revenue')); await pg.waitForSelector('#chRev'); await pg.waitForTimeout(200);
check('no page overflow', (await pg.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)) <= 0);
const sc = await pg.evaluate(() => { const t = document.querySelector('table'); const w = t.parentElement; return w.scrollWidth - w.clientWidth; });
check('ledger fits the phone without sideways scrolling', sc <= 1, String(sc));
summary(errs); await b.close();
