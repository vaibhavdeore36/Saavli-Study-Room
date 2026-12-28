// Fee rules: the advance-payment discount, from setting the rules to the receipt the student gets.
// Covers: the Settings row and sheet (add and remove rules, a live example in rupees, plain-words errors, nothing saved until Save, History wording, the palette),
// the Collect screen (quick "3 months" buttons, the discount off until switched on, a fixed amount, an editable discount that redraws the payment QR and the button,
// a discount that is too big, fewer months than a rule needs, pending months paid at the full fee), the books (cash, alloc, discBy, total paid), the receipt as a PDF
// and the WhatsApp text in three languages, Revenue, voiding and Undo, a hall with no rules (the screen is as it was), and narrow and wide screens.
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { launch, URL_, check, summary, step, have, SP } from './lib.mjs';

const { b, pg, errs } = await launch({ w: 390, h: 844 });
await pg.goto(URL_, { waitUntil: 'networkidle' }); await pg.click('[data-act=loadDemo]'); await pg.waitForTimeout(700);
await pg.evaluate(() => { document.querySelector('#toastRoot').innerHTML = ''; });

const ev = (fn, arg) => pg.evaluate(fn, arg);
const settle = () => pg.waitForTimeout(250);
const squash = (t) => String(t).replace(/\s+/g, ' ').trim();
const toastText = async () => squash(await pg.locator('#toastRoot').innerText());
const clearToasts = () => ev(() => { document.querySelector('#toastRoot').innerHTML = ''; });
const closeAll = async () => { for (let i = 0; i < 5; i++) { await ev(async () => { const { closeSheet } = await import('./js/ui.js'); closeSheet(); }); await pg.waitForTimeout(100); } };
const settings = () => ev(async () => { const { S } = await import('./js/store.js'); return JSON.parse(JSON.stringify({ ...S.settings, lock: null })); });
const pctOf = (n, p) => Math.round((n * p) / 100); // the same way the app works out a percentage of rupees
const money = (t) => { const m = String(t).match(/₹\s?([\d,]+(?:\.\d+)?)/); return m ? Number(m[1].replace(/,/g, '')) : NaN; };
const pdftext = (path) => spawnSync('pdftotext', ['-layout', path, '-'], { encoding: 'utf8' }).stdout.replace(/\s+/g, ' ');
const grab = async (name, click, ms = 15000) => { const [dl] = await Promise.all([pg.waitForEvent('download', { timeout: ms }).catch(() => null), click()]); if (!dl) return null; const path = `${SP}/${name}`; await dl.saveAs(path); return { path, file: dl.suggestedFilename() }; };
const PDF_TOOLS = have('pdftotext') && have('qpdf');

/** The two students this flow needs: one with nothing pending, one with something pending. */
const who = await ev(async () => {
  const E = await import('./js/engine.js'), list = E.activeStudents().filter((s) => s.status === 'ACTIVE');
  const clear = list.find((s) => E.feeSummary(s).arrears.length === 0), owing = list.find((s) => E.feeSummary(s).arrears.length >= 1 && E.feeSummary(s).arrears.length <= 2);
  return { clear: clear.id, owing: owing.id };
});
const student = (id) => ev(async (id) => { const { S } = await import('./js/store.js'); const E = await import('./js/engine.js'), s = S.students.find((x) => x.id === id); return JSON.parse(JSON.stringify({ name: s.name, payments: s.payments, totalPaid: E.feeSummary(s).totalPaid, arrears: E.feeSummary(s).arrears.map((r) => r.ym), discount: E.discountTotal(s) })); }, id);
const openCollect = async (id) => { await ev(async (id) => { const { actions } = await import('./js/ui.js'); actions.collectFee({ id }); }, id); await pg.waitForSelector('form[data-form=collect]'); await settle(); };
/** The month buttons of the Collect form: what each says, whether it is chosen and what it still owes. */
const chips = async () => (await pg.locator('form[data-form=collect] [data-act=collectMonth]').evaluateAll((els) => els.map((e) => ({ ym: e.dataset.ym, on: e.classList.contains('on'), text: e.innerText.replace(/\s+/g, ' ').trim() }))))
  .map((c) => ({ ...c, pending: /pending/.test(c.text), owes: Number((c.text.match(/₹([\d,]+)/) || [])[1].replace(/,/g, '')) }));
const chosen = async () => (await chips()).filter((c) => c.on);
const amountBox = () => pg.locator('form[data-form=collect] input[name=amount]');
const goBtn = () => pg.locator('#collectGo');
const goText = async () => squash(await goBtn().innerText());

// 1 the Settings row and the sheet, with no rules yet
await pg.click('#hdr [data-act=settings]'); await pg.waitForSelector('#sheetRoot [data-act=setFeeRules]');
const row = squash(await pg.locator('#sheetRoot [data-act=setFeeRules]').innerText());
check('Settings has a "Fee rules" row that says what it is for', /Fee rules/.test(row) && /Discounts and charges you decide by hand/.test(row), row);
await pg.click('#sheetRoot [data-act=setFeeRules]'); await pg.waitForSelector('form[data-form=setFeeRules]');
check('the sheet has a title and says there are no rules yet', /Fee rules/.test(await pg.locator('#sheetTitle').innerText()) && /No rules yet/.test(await pg.locator('#frRows').innerText()));
check('it explains that nothing is applied by itself', /never applied by itself/.test(await pg.locator('form[data-form=setFeeRules]').innerText()));

// 2 adding rules, the example in rupees, typing, removing
await pg.click('[data-act=frAdd]'); await settle();
const first = async () => ev(() => [...document.querySelectorAll('#frRows input')].map((i) => `${i.name}=${i.value}`));
check('"Add a rule" starts with 3 months and 5 percent', JSON.stringify(await first()) === JSON.stringify(['months=3', 'pct=5']), JSON.stringify(await first()));
check('the fields are labelled for screen readers', await pg.getByLabel('Months together').count() === 1 && await pg.getByLabel('Discount (%)').count() === 1);
const fee = (await settings()).defaultMonthlyFee;
const ex1 = squash(await pg.locator('#frEx').innerText());
check('the example shows rupees at the default fee', ex1.includes(`₹${(fee * 3 - pctOf(fee * 3, 5)).toLocaleString('en-IN')}`) && ex1.includes('3 months together'), ex1);
const pct = pg.getByLabel('Discount (%)').first(); await pct.fill(''); await pct.click(); await pct.pressSequentially('7.5', { delay: 15 });
check('typing keeps the cursor in the box and every character', await pct.inputValue() === '7.5' && await ev(() => document.activeElement && document.activeElement.name) === 'pct');
check('and the example follows the typing', /7\.5%|₹/.test(await pg.locator('#frEx').innerText()) && (await pg.locator('#frEx').innerText()).includes(`₹${pctOf(fee * 3, 7.5).toLocaleString('en-IN')} off`), squash(await pg.locator('#frEx').innerText()));
check('nothing is saved while typing', (await settings()).advanceDiscounts.length === 0);
await pg.click('[data-act=frAdd]'); await settle();
const rowsNow = await first();
check('a second rule continues from the first: 6 months, 10 percent', JSON.stringify(rowsNow.slice(2)) === JSON.stringify(['months=6', 'pct=10']), JSON.stringify(rowsNow));
await pg.click('[data-act=frDel][data-i="1"]'); await settle();
check('a rule can be removed', (await first()).length === 2);
await pg.click('[data-act=frAdd]'); await settle();

// 3 mistakes are explained in plain words and nothing is saved
const months2 = pg.getByLabel('Months together').nth(1), pct2 = pg.getByLabel('Discount (%)').nth(1), save = pg.locator('form[data-form=setFeeRules] button.btn-p');
await months2.fill('1'); await save.click(); await settle();
check('months below 2 are refused and explained', /Rule 2: months together must be a whole number from 2 to 36/.test(await toastText()), await toastText());
await clearToasts(); await months2.fill('3'); await save.click(); await settle();
check('two rules for the same months are refused and explained', /Two rules are for 3 months/.test(await toastText()), await toastText());
await clearToasts(); await months2.fill('6'); await pct2.fill('7.25'); await save.click(); await settle();
check('a quarter percent is refused with examples', /whole or half percents, like 5 or 7\.5/.test(await toastText()), await toastText());
await clearToasts(); await pct2.fill('60'); await save.click(); await settle();
check('more than 50 percent is refused', /from 0\.5% to 50%/.test(await toastText()), await toastText());
check('so far nothing was saved', (await settings()).advanceDiscounts.length === 0);
await clearToasts(); await pct2.fill('10'); await save.click(); await settle();
check('good rules are saved and the Collect screen is said to offer the discount', /Saved\. The Collect screen now offers the discount/.test(await toastText()), await toastText());
check('the rules are stored clean and sorted', JSON.stringify((await settings()).advanceDiscounts) === JSON.stringify([{ months: 3, pct: 7.5 }, { months: 6, pct: 10 }]), JSON.stringify((await settings()).advanceDiscounts));
await pg.waitForSelector('#sheetRoot [data-act=setFeeRules]');
check('Settings now lists them in the row', /7\.5% for 3\+ months, 10% for 6\+ months/.test(squash(await pg.locator('#sheetRoot [data-act=setFeeRules]').innerText())), squash(await pg.locator('#sheetRoot [data-act=setFeeRules]').innerText()));
await pg.click('#sheetRoot [data-act=openHistory]'); await pg.waitForSelector('#sheetRoot details[data-hk^=e]'); await pg.locator('#sheetRoot details[data-hk^=e] summary').first().click(); await settle();
const hist = squash(await pg.locator('#sheetRoot details[data-hk^=e]').first().innerText());
check('History says it in plain words', /Advance-payment discount set: 7\.5% off for 3 months or more; 10% off for 6 months or more/.test(hist), hist.slice(0, 300));
await closeAll();

// 4 Collect: a student with nothing pending
await openCollect(who.clear);
const quick = (await pg.locator('form[data-form=collect] [data-act=collectAhead]').allInnerTexts()).map(squash);
check('Collect offers quick "pay ahead" buttons, one for each rule', quick.length === 2 && /^3 months 7\.5% off$/.test(quick[0]) && /^6 months 10% off$/.test(quick[1]), quick.join(' | '));
check('there is a "More months" button, and the discount is not on yet', await pg.locator('[data-act=collectFar]').count() === 1 && await amountBox().getAttribute('readonly') === null);
check('before the months reach a rule there is a hint, not a switch', /Paying 3 months or more together/.test(await pg.locator('#collectDisc').innerText()) && await pg.locator('[data-act=collectDisc]').count() === 0, squash(await pg.locator('#collectDisc').innerText()));
const before = await student(who.clear);
await pg.click('[data-act=collectAhead][data-n="3"]'); await settle();
let sel = await chosen(), ahead = sel.filter((c) => !c.pending), owe = sel.reduce((a, c) => a + c.owes, 0), aheadOwes = ahead.reduce((a, c) => a + c.owes, 0);
const tierDisc = pctOf(aheadOwes, 7.5);
check('"3 months" chooses the next three months and switches the discount on', ahead.length === 3 && await pg.locator('[data-act=collectDisc][data-on="1"]').getAttribute('aria-pressed') === 'true', JSON.stringify(sel.map((c) => c.text)));
check('the discount is the rule\'s percentage of those months, in rupees', Number(await pg.locator('input[name=discount]').inputValue()) === tierDisc, `${await pg.locator('input[name=discount]').inputValue()} vs ${tierDisc}`);
check('the amount received is fixed: the full fee less the discount, and the field cannot be edited', Number(await amountBox().inputValue()) === owe - tierDisc && await amountBox().getAttribute('readonly') !== null, `${await amountBox().inputValue()} vs ${owe - tierDisc}`);
check('the button says what will be recorded', money(await goText()) === owe - tierDisc, await goText());
check('the screen explains the figures', new RegExp(`7\\.5% of ₹${aheadOwes.toLocaleString('en-IN')} is ₹${tierDisc.toLocaleString('en-IN')}`).test(squash(await pg.locator('#collectDisc').innerText())), squash(await pg.locator('#collectDisc').innerText()));

// 5 changing the discount redraws the amount, the button and the payment QR without taking the cursor away
await ev(async () => { const { saveSettings } = await import('./js/ops.js'); saveSettings({ upiId: 'saavli@okaxis', upiName: 'Saavli' }, 'UPI set for this test'); });
await pg.click('[data-act=collectMode][data-mode=UPI]'); await settle();
const qrScan = () => pg.locator('#collectQr').innerText();
check('with a UPI ID the form shows the QR for the amount to pay', money(await qrScan()) === owe - tierDisc, squash(await qrScan()));
const dbox = pg.locator('input[name=discount]'); await dbox.click(); await dbox.fill(''); await dbox.pressSequentially(String(tierDisc + 10), { delay: 15 });
check('typing the discount keeps the cursor in the box', await ev(() => document.activeElement && document.activeElement.name) === 'discount' && await dbox.inputValue() === String(tierDisc + 10));
check('the amount, the button and the QR follow', Number(await amountBox().inputValue()) === owe - tierDisc - 10 && money(await goText()) === owe - tierDisc - 10 && money(await qrScan()) === owe - tierDisc - 10, `${await amountBox().inputValue()} | ${await goText()} | ${squash(await qrScan())}`);
await dbox.fill(String(aheadOwes)); await settle();
check('a discount as big as the months owe is refused: the button is off and the note says why', await goBtn().isDisabled() && new RegExp(`must be less than the ₹${aheadOwes.toLocaleString('en-IN')} these months owe`).test(squash(await pg.locator('#collectDisc').innerText())) && await dbox.getAttribute('aria-invalid') === 'true', squash(await pg.locator('#collectDisc').innerText()));
await dbox.fill('0'); await settle();
check('a discount of 0 is no discount: the full amount, and the button is on', Number(await amountBox().inputValue()) === owe && !(await goBtn().isDisabled()), await amountBox().inputValue());
await pg.click('[data-act=collectDisc][data-on="0"]'); await settle();
check('"No discount" makes the amount editable again', await amountBox().getAttribute('readonly') === null && Number(await amountBox().inputValue()) === owe);
await amountBox().fill(String(Math.floor(owe / 2))); await settle();
check('a part payment still works, and the note under the amount follows the typing', /Partial: ₹[\d,]+ will remain pending/.test(squash(await pg.locator('#collectAmtHint').innerText())) && money(await qrScan()) === Math.floor(owe / 2), squash(await pg.locator('#collectAmtHint').innerText()));
await pg.click('[data-act=collectAhead][data-n="3"]'); await settle();
check('choosing "3 months" again puts the discount back on, and the typed part payment is forgotten', Number(await amountBox().inputValue()) === owe - tierDisc);

// 6 fewer months than a rule needs: the discount goes, and does not come back by itself
const one = (await chosen())[0]; await pg.click(`[data-act=collectMonth][data-ym="${one.ym}"]`); await settle();
check('with only two months chosen the switch is replaced by the hint, and the amount is a normal one', await pg.locator('[data-act=collectDisc]').count() === 0 && /Paying 3 months or more together/.test(await pg.locator('#collectDisc').innerText()) && await amountBox().getAttribute('readonly') === null);
await pg.click(`[data-act=collectMonth][data-ym="${one.ym}"]`); await settle();
check('choosing the month again shows the choice again, with the discount still off', await pg.locator('[data-act=collectDisc][data-on="0"]').getAttribute('aria-pressed') === 'true' && Number(await amountBox().inputValue()) === owe, await amountBox().inputValue());
await pg.click('[data-act=collectAhead][data-n="6"]'); await settle();
sel = await chosen(); ahead = sel.filter((c) => !c.pending); owe = sel.reduce((a, c) => a + c.owes, 0); aheadOwes = ahead.reduce((a, c) => a + c.owes, 0);
check('"6 months" shows more months so that six can be chosen, and takes the 10 percent rule', ahead.length === 6 && Number(await pg.locator('input[name=discount]').inputValue()) === pctOf(aheadOwes, 10), `${ahead.length} months, discount ${await pg.locator('input[name=discount]').inputValue()}`);
await pg.click('[data-act=collectAhead][data-n="3"]'); await settle();
sel = await chosen(); ahead = sel.filter((c) => !c.pending); owe = sel.reduce((a, c) => a + c.owes, 0); aheadOwes = ahead.reduce((a, c) => a + c.owes, 0);

// 7 recording it
await pg.screenshot({ path: `${SP}/feerules-collect.png` });
const disc = pctOf(aheadOwes, 7.5), cash = owe - disc;
await goBtn().click(); await pg.waitForSelector('#sheetRoot [data-act=receiptPdf]');
const done = squash(await pg.locator('#sheetRoot').innerText());
check('the "Payment recorded" sheet shows the cash received and says the discount that was given', done.includes(`₹${cash.toLocaleString('en-IN')}`) && done.includes(`₹${disc.toLocaleString('en-IN')} advance discount given`), done.slice(0, 260));
const after = await student(who.clear), pay = after.payments[0];
check('the books: cash, the months settled at the full fee, the discount and its share for each month', pay.amount === cash && pay.discount === disc && Object.values(pay.alloc).reduce((a, x) => a + x, 0) === owe && Object.values(pay.discBy).reduce((a, x) => a + x, 0) === disc && Object.keys(pay.discBy).length === 3, JSON.stringify(pay));
check('the student\'s total paid went up by the cash, not by the full fees', after.totalPaid - before.totalPaid === cash && after.discount === disc, `${after.totalPaid - before.totalPaid} vs ${cash}`);
const rec = { sid: who.clear, pid: pay.id, no: pay.receiptNo };

// 8 the receipt: PDF and the WhatsApp text in three languages
if (PDF_TOOLS) {
  const dl = await grab('fr-receipt.pdf', () => pg.click('#sheetRoot [data-act=receiptPdf]'));
  const txt = dl ? pdftext(dl.path) : '';
  check('the PDF receipt shows the full fee, the discount and what was received', !!dl && txt.includes('Full fee') && txt.includes(`₹${owe.toLocaleString('en-IN')}`) && txt.includes('Discount') && txt.includes(`₹${disc.toLocaleString('en-IN')} off`) && txt.includes('Advance payment') && txt.includes('Amount received') && txt.includes(`₹${cash.toLocaleString('en-IN')}`), txt.slice(0, 500));
} else console.log('NOTE  PDF tools not installed here: the PDF check is skipped');
const texts = await ev(async (r) => { const { buildMessage } = await import('./js/views/msg.js'), { S } = await import('./js/store.js'), s = S.students.find((x) => x.id === r.sid); return { en: buildMessage('receipt', s, { lang: 'en', pid: r.pid }), mr: buildMessage('receipt', s, { lang: 'mr', pid: r.pid }), hi: buildMessage('receipt', s, { lang: 'hi', pid: r.pid }) }; }, rec);
const d$ = `₹${disc.toLocaleString('en-IN')}`;
check('the WhatsApp text says it in English, Marathi and Hindi', texts.en.includes(`(after a ${d$} advance discount)`) && texts.mr.includes(`(${d$} आगाऊ सवलतीनंतर)`) && texts.hi.includes(`(${d$} अग्रिम भुगतान छूट के बाद)`), JSON.stringify(texts));
check('and still shows the cash amount and the receipt number', texts.en.includes(`₹${cash.toLocaleString('en-IN')}`) && texts.en.includes(rec.no));
await closeAll();

// 9 where else it shows: the student's payments, the Fees tab, History, Revenue
await ev(async (id) => { const { actions } = await import('./js/ui.js'); actions.openStudent({ id }); }, who.clear); await pg.waitForSelector('#sheetRoot [data-act=payVoid]');
check('the student\'s payment list shows a discount chip', new RegExp(`${d$} discount`).test(squash(await pg.locator('#sheetRoot').innerText())));
await closeAll();
await ev(() => window.saavli.go('fees')); await settle();
check('the Fees tab\'s recent receipts mention the discount', new RegExp(`${rec.no} · ${d$} discount`).test(squash(await pg.locator('#main').innerText())));
await pg.click('#hdr [data-act=settings]'); await pg.waitForSelector('#sheetRoot [data-act=openHistory]'); await pg.click('#sheetRoot [data-act=openHistory]'); await pg.waitForSelector('#sheetRoot details[data-hk^=e]');
await pg.locator('#sheetRoot details[data-hk^=e] summary').first().click(); await settle();
const h2 = squash(await pg.locator('#sheetRoot details[data-hk^=e]').first().innerText());
check('History says "after a ₹… advance discount" and does not show the per-month split', h2.includes(`after a ${d$} advance discount`) && !/Discount by month/.test(h2), h2.slice(0, 300));
await closeAll();
await ev(() => window.saavli.go('revenue')); await settle();
check('Revenue has an "Advance discounts given" chip', new RegExp(`Advance discounts given: ₹${disc.toLocaleString('en-IN')}`).test(squash(await pg.locator('#main').innerText())), squash(await pg.locator('#main').innerText()).slice(0, 300));
await pg.click('#main [data-act=rvPays]'); await pg.waitForSelector('#sheetRoot .card'); await settle();
check('the payments listed under "Fees collected" mention the discount', new RegExp(`${d$} discount`).test(squash(await pg.locator('#sheetRoot').innerText())));
await closeAll();

// 10 pending months are paid at the full fee, and the discount is only for the months ahead
await openCollect(who.owing);
const pend = (await chips()).filter((c) => c.on && c.pending); const beforeO = await student(who.owing);
await pg.click('[data-act=collectAhead][data-n="3"]'); await settle();
sel = await chosen(); ahead = sel.filter((c) => !c.pending); owe = sel.reduce((a, c) => a + c.owes, 0); aheadOwes = ahead.reduce((a, c) => a + c.owes, 0);
const dO = pctOf(aheadOwes, 7.5);
check('with months pending, "3 months" keeps them chosen and adds three months ahead', pend.length >= 1 && sel.filter((c) => c.pending).length === pend.length && ahead.length === 3, JSON.stringify(sel.map((c) => c.text)));
check('the discount is a percentage of the three months ahead only, and the screen says pending months are at the full fee', Number(await pg.locator('input[name=discount]').inputValue()) === dO && /Pending months are paid at the full fee/.test(await pg.locator('#collectDisc').innerText()), squash(await pg.locator('#collectDisc').innerText()));
check('the amount is everything owed less that discount', Number(await amountBox().inputValue()) === owe - dO, `${await amountBox().inputValue()} vs ${owe - dO}`);
await goBtn().click(); await pg.waitForSelector('#sheetRoot [data-act=receiptPdf]');
const afterO = await student(who.owing), payO = afterO.payments[0];
check('in the books the discount sits on the months ahead, never on the pending ones', Object.keys(payO.discBy).every((ym) => ahead.some((c) => c.ym === ym)) && Object.values(payO.discBy).reduce((a, x) => a + x, 0) === dO && pend.every((c) => !(c.ym in payO.discBy)), JSON.stringify(payO.discBy));
check('and the pending months are settled', pend.every((c) => !afterO.arrears.includes(c.ym)) && afterO.totalPaid - beforeO.totalPaid === owe - dO, `${afterO.arrears} | ${afterO.totalPaid - beforeO.totalPaid} vs ${owe - dO}`);
await closeAll();

// 11 voiding takes the discount away; Undo takes a whole payment back
const tot = () => ev(async () => { const E = await import('./js/engine.js'); return E.allPayments().reduce((a, { p }) => a + (p.discount > 0 ? p.discount : 0), 0); });
check('both discounts count in the books', await tot() === disc + dO, String(await tot()));
await ev(async (r) => { const ops = await import('./js/ops.js'); ops.voidPayment(r.sid, r.pid, 'entered twice'); }, rec);
check('voiding a discounted receipt takes its discount out of the totals', await tot() === dO && (await student(who.clear)).discount === 0 && (await student(who.clear)).totalPaid === before.totalPaid, `${await tot()} | ${JSON.stringify(await student(who.clear)).slice(0, 80)}`);
await ev(async () => { const { undo } = await import('./js/store.js'); undo(); });
check('Undo brings the voided receipt back with its discount', await tot() === disc + dO);
await ev(async () => { const { undo } = await import('./js/store.js'); undo(); });
check('and the next Undo takes the second payment back completely', await tot() === disc && (await student(who.owing)).totalPaid === beforeO.totalPaid && (await student(who.owing)).arrears.length === beforeO.arrears.length);

// 12 a payment that is not a discounted one is as it always was, and a hall with no rules shows no trace of the feature
await ev(async () => { const { saveSettings } = await import('./js/ops.js'); saveSettings({ advanceDiscounts: [] }, 'Advance-payment discount switched off'); });
await openCollect(who.owing);
check('with no rules the form has no "pay ahead" buttons, no "More months" and no discount hint', await pg.locator('[data-act=collectAhead]').count() === 0 && await pg.locator('[data-act=collectFar]').count() === 0 && await pg.locator('#collectDisc').count() === 0);
check('and the amount can be edited as before', await amountBox().getAttribute('readonly') === null);
await goBtn().click(); await pg.waitForSelector('#sheetRoot [data-act=receiptPdf]');
const plain = (await student(who.owing)).payments[0];
check('a plain payment carries no discount fields', plain.discount === undefined && plain.discBy === undefined && plain.discNote === undefined, JSON.stringify(plain));
await closeAll();
await ev(async () => { const { saveSettings } = await import('./js/ops.js'); saveSettings({ advanceDiscounts: [{ months: 3, pct: 5 }, { months: 12, pct: 15 }] }, 'rules for the size checks'); });

// 13 narrow and wide screens, the palette
for (const [w, h] of [[320, 700], [1100, 800]]) {
  await pg.setViewportSize({ width: w, height: h });
  await ev(async () => { const { actions } = await import('./js/ui.js'); actions.setFeeRules(); }); await pg.waitForSelector('form[data-form=setFeeRules]'); await settle();
  let over = await ev(() => [document.documentElement.scrollWidth - document.documentElement.clientWidth, (() => { const s = document.querySelector('#sheetRoot .sheet'); return s.scrollWidth - s.clientWidth; })()]);
  check(`the Fee rules sheet has no sideways scroll at ${w} px`, over[0] <= 0 && over[1] <= 0, over.join(' / ')); await closeAll();
  await openCollect(who.clear); await pg.click('[data-act=collectAhead][data-n="3"]'); await settle();
  over = await ev(() => [document.documentElement.scrollWidth - document.documentElement.clientWidth, (() => { const s = document.querySelector('#sheetRoot .sheet'); return s.scrollWidth - s.clientWidth; })()]);
  check(`the Collect screen with the discount has no sideways scroll at ${w} px`, over[0] <= 0 && over[1] <= 0, over.join(' / '));
  if (w === 320) await pg.screenshot({ path: `${SP}/feerules-collect-320.png` });
  await closeAll();
}
await pg.setViewportSize({ width: 390, height: 844 });
await pg.keyboard.press('Control+k'); await pg.waitForSelector('#palInput'); await pg.fill('#palInput', 'fee rules'); await settle();
check('search finds "Fee rules: advance-payment discount"', /Fee rules: advance-payment discount/i.test(await pg.locator('#palList').innerText()), squash(await pg.locator('#palList').innerText()));
await pg.keyboard.press('Enter'); await pg.waitForSelector('form[data-form=setFeeRules]');
check('and opens the screen with the saved rules filled in', (await first()).join(',') === 'months=3,pct=5,months=12,pct=15', (await first()).join(','));
await closeAll();
summary(errs); await b.close();
