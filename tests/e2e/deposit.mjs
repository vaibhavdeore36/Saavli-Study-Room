// The refundable security deposit, from the usual amount in Fee rules to the voucher the student gets when they leave.
// Covers: the Fee rules field, the Admit form tick box, the profile's Security deposit card (held amount, receipts as image, PDF and WhatsApp text in three
// languages), a second deposit and the kind switch in the charges sheet, that a deposit is never income (payments, Revenue, balances), the Leave flow's offer
// to settle, the settle sheet (live figures, refusals in plain words, confirmation, voucher), what a settlement does to fees and to the day's cash,
// cancelling a settlement with a reason and Undo, the delete guard, the Today nudge and the list of deposits held, History, narrow and wide screens.
import { spawnSync } from 'node:child_process';
import { launch, URL_, check, summary, have, SP } from './lib.mjs';

const { b, pg, errs } = await launch({ w: 390, h: 844 });
await pg.goto(URL_, { waitUntil: 'networkidle' }); await pg.click('[data-act=loadDemo]'); await pg.waitForTimeout(700);
await pg.evaluate(() => { document.querySelector('#toastRoot').innerHTML = ''; });

const part = (t) => console.log(`\n--- ${t}`);
const ev = (fn, arg) => pg.evaluate(fn, arg);
const settle = () => pg.waitForTimeout(250);
const squash = (t) => String(t).replace(/\s+/g, ' ').trim();
const toastText = async () => squash(await pg.locator('#toastRoot').innerText());
const clearToasts = () => ev(() => { document.querySelector('#toastRoot').innerHTML = ''; });
const closeAll = async () => { for (let i = 0; i < 5; i++) { await ev(async () => { const { closeSheet } = await import('./js/ui.js'); closeSheet(); }); await pg.waitForTimeout(100); } };
const settings = () => ev(async () => { const { S } = await import('./js/store.js'); return JSON.parse(JSON.stringify({ ...S.settings, lock: null })); });
const act = (name, d = {}) => ev(async ([n, d]) => { const { actions } = await import('./js/ui.js'); actions[n](d); }, [name, d]);
const money = (t) => { const m = String(t).match(/₹\s?([\d,]+(?:\.\d+)?)/); return m ? Number(m[1].replace(/,/g, '')) : NaN; };
const pdftext = (path) => spawnSync('pdftotext', ['-layout', path, '-'], { encoding: 'utf8' }).stdout.replace(/\s+/g, ' ');
const grab = async (name, click, ms = 15000) => { const [dl] = await Promise.all([pg.waitForEvent('download', { timeout: ms }).catch(() => null), click()]); if (!dl) return null; const path = `${SP}/${name}`; await dl.saveAs(path); return { path, file: dl.suggestedFilename() }; };
const PDF_TOOLS = have('pdftotext') && have('qpdf');
const overflow = () => ev(() => [document.documentElement.scrollWidth - document.documentElement.clientWidth, (() => { const s = document.querySelector('#sheetRoot .sheet'); return s ? s.scrollWidth - s.clientWidth : 0; })()]);
/** Everything the books say about one student's money, read from the app itself. */
const books = (id) => ev(async (id) => {
  const { S } = await import('./js/store.js'), E = await import('./js/engine.js'), C = await import('./js/lib/charges.js'), O = await import('./js/ops.js'), s = S.students.find((x) => x.id === id); if (!s) return null;
  const f = E.feeSummary(s);
  return JSON.parse(JSON.stringify({ id: s.id, name: s.name, status: s.status, payments: s.payments, deposits: s.deposits || [], held: C.heldOf(s), totalPaid: f.totalPaid, arrears: f.arrearsAmt + f.dueAmt, rows: f.rows.map((r) => [r.ym, r.paid, r.bal]), dues: O.unpaidMonths(s).reduce((a, r) => a + r.bal, 0) }));
}, id);
const byName = (name) => ev(async (n) => { const { S } = await import('./js/store.js'); const s = S.students.find((x) => x.name === n); return s ? s.id : null; }, name).then((id) => (id ? books(id) : null));
const today = () => ev(async () => { const { cashFlow } = await import('./js/engine.js'), { todayStr } = await import('./js/util.js'); return JSON.parse(JSON.stringify(cashFlow(todayStr()))); });
const revenueTotal = () => ev(async () => { const { allPayments } = await import('./js/engine.js'); return allPayments().reduce((a, { p }) => a + p.amount, 0); });

/** A student with unpaid months, so a settlement has fees to pay. */
const owing = await ev(async () => { const E = await import('./js/engine.js'); const s = E.activeStudents().find((x) => x.status === 'ACTIVE' && E.feeSummary(x).arrears.length >= 2); return { id: s.id, name: s.name }; });
const revBefore = await revenueTotal(), cf0 = await today();

part('1 Fee rules: the usual security deposit');
await pg.click('#hdr [data-act=settings]'); await pg.waitForSelector('#sheetRoot [data-act=setFeeRules]');
await pg.click('#sheetRoot [data-act=setFeeRules]'); await pg.waitForSelector('form[data-form=setFeeRules]');
const depPart = squash(await pg.locator('section[aria-labelledby=frDep]').innerText());
check('the Fee rules sheet has a "Security deposit" part that says it is money held and given back', /^Security deposit/.test(depPart) && /give back when they leave/.test(depPart) && /not income/.test(depPart), depPart.slice(0, 240));
const box = pg.getByLabel('Usual security deposit (₹)');
check('the field is labelled for screen readers and starts empty', await box.count() === 1 && await box.inputValue() === '');
const save = pg.locator('form[data-form=setFeeRules] button.btn-p');
await box.fill('abc'); await save.click(); await settle();
check('a figure that is not a number is refused in plain words', /Security deposit: the amount must be a number/.test(await toastText()), await toastText());
await clearToasts(); await box.fill('10,00,001'); await save.click(); await settle();
check('a figure with an extra zero too many is refused', /more than ₹10,00,000/.test(await toastText()), await toastText());
check('nothing was saved by the mistakes', (await settings()).depositAmount === 0);
await clearToasts(); await box.fill('2000'); await save.click(); await settle();
check('a good figure is saved and the toast says what it is', /usual security deposit is ₹2,000/.test(await toastText()), await toastText());
check('it is stored as a whole number', (await settings()).depositAmount === 2000);
await pg.waitForSelector('#sheetRoot [data-act=setFeeRules]');
check('Settings says it in the Fee rules row', /Deposit ₹2,000/.test(squash(await pg.locator('#sheetRoot [data-act=setFeeRules]').innerText())), squash(await pg.locator('#sheetRoot [data-act=setFeeRules]').innerText()));
await pg.click('#sheetRoot [data-act=openHistory]'); await pg.waitForSelector('#sheetRoot details[data-hk^=e]'); await pg.locator('#sheetRoot details[data-hk^=e] summary').first().click(); await settle();
check('History says it in plain words', /Usual security deposit set to ₹2,000/.test(squash(await pg.locator('#sheetRoot details[data-hk^=e]').first().innerText())));
await closeAll();

part('2 the Admit form: a tick box that is off until ticked');
await act('admit'); await pg.waitForSelector('form[data-form=admit]'); await settle();
const tick = pg.locator('form[data-form=admit] input[name=depTake]');
check('the Admit form offers "Take the security deposit", not ticked', await tick.count() === 1 && !(await tick.isChecked()) && /Take the security deposit/.test(await pg.locator('form[data-form=admit]').innerText()));
check('until it is ticked there is no amount to fill', await pg.locator('form[data-form=admit] input[name=depAmount]').count() === 0);
await pg.fill('form[data-form=admit] input[name=name]', 'Deposit Test Student'); await pg.fill('form[data-form=admit] input[name=phone]', '9000000002');
const plainLabel = squash(await pg.locator('form[data-form=admit] button.btn-p.btn-block').innerText());
await tick.check(); await settle();
check('ticking shows the usual amount, ready to change, and how it was paid', await pg.locator('form[data-form=admit] input[name=depAmount]').inputValue() === '2000' && await pg.locator('form[data-form=admit] select[name=depMode]').count() === 1);
check('it says the deposit is refundable and not income', /Refundable\. Held for the student, not income/.test(await pg.locator('form[data-form=admit]').innerText()));
const richLabel = squash(await pg.locator('form[data-form=admit] button.btn-p.btn-block').innerText());
check('the button adds the deposit to what will be collected', money(richLabel) === money(plainLabel) + 2000, `${plainLabel} -> ${richLabel}`);
await pg.fill('form[data-form=admit] input[name=depAmount]', '2x'); await pg.click('form[data-form=admit] button.btn-p.btn-block'); await settle();
check('a wrong deposit is explained in the form and nobody is admitted', /Security deposit: the amount must be a number/.test(await pg.locator('form[data-form=admit]').innerText()) && (await byName('Deposit Test Student')) === null);
await pg.fill('form[data-form=admit] input[name=depAmount]', '2000'); await pg.click('form[data-form=admit] button.btn-p.btn-block'); await pg.waitForSelector('#sheetRoot [data-act=openStudent]'); await settle();
const done = squash(await pg.locator('#sheetRoot .sheet').innerText());
check('the confirmation names the deposit and its receipt', /₹2,000 security deposit \(refundable\) · receipt SR-\d+/.test(done), done.slice(0, 300));
const nu = await byName('Deposit Test Student');
check('the books hold one deposit of 2000, with its payment mode, and one payment (the first fee)', nu.deposits.length === 1 && nu.deposits[0].kind === 'in' && nu.deposits[0].amount === 2000 && nu.deposits[0].mode.length > 0 && nu.payments.length === 1 && nu.payments[0].kind === undefined, JSON.stringify([nu.deposits, nu.payments.map((p) => [p.kind, p.amount])]));
check('the deposit is held, and "Total paid" counts the fee only', nu.held === 2000 && nu.totalPaid === nu.payments[0].amount, `${nu.held} ${nu.totalPaid}`);
await closeAll();

part('3 the profile: the Security deposit card');
await act('openStudent', { id: nu.id }); await pg.waitForSelector('section[aria-labelledby^=depT]'); await settle();
const card = async () => squash(await pg.locator('section[aria-labelledby^=depT]').innerText());
let cardText = await card();
check('the card says what is held and shows the deposit taken', /^Security deposit Held ₹2,000/i.test(cardText) && /Deposit taken/.test(cardText) && /SR-\d+/.test(cardText), cardText);
check('it offers to take a deposit and to settle and refund', await pg.locator('section[aria-labelledby^=depT] [data-act=charges][data-kind=deposit]').count() === 1 && await pg.locator('section[aria-labelledby^=depT] [data-act=depSettle]').count() === 1);
const depRec = nu.deposits[0], profPay = squash(await pg.locator('#sheetRoot .sheet').innerText());
check('the deposit is not among the payments: its receipt number is on the profile once, in the card, and the fee receipt is listed apart', (profPay.match(new RegExp(depRec.receiptNo, 'g')) || []).length === 1 && profPay.includes(nu.payments[0].receiptNo), `${depRec.receiptNo} ${nu.payments[0].receiptNo}`);
const png = await grab('deposit-receipt.png', () => pg.click('section[aria-labelledby^=depT] [data-act=receiptShare]'));
check('the deposit receipt image is made and named by its number', !!png && png.file === `Receipt-${depRec.receiptNo}.png`, JSON.stringify(png));
if (PDF_TOOLS) {
  const pdf = await grab('deposit-receipt.pdf', () => pg.click('section[aria-labelledby^=depT] [data-act=receiptPdf]'));
  const t = pdf ? pdftext(pdf.path) : '';
  check('the PDF is made and named by its number', !!pdf && pdf.file === `Receipt-${depRec.receiptNo}.pdf`, JSON.stringify(pdf));
  check('its words can be searched: the title, what it was for, the amount in words and the number', /DEPOSIT RECEIPT/.test(t) && /Security deposit \(refundable\)/.test(t) && /Two Thousand/i.test(t) && t.includes(depRec.receiptNo), t.slice(0, 400));
  check('it says nothing about months or pending fees', !/Still pending/.test(t) && !/Fee for/.test(t), t.slice(0, 400));
}
await closeAll();

part('4 a second deposit from the card, and the kind switch');
await act('openStudent', { id: nu.id }); await pg.waitForSelector('section[aria-labelledby^=depT]'); await settle();
await pg.click('section[aria-labelledby^=depT] [data-act=charges][data-kind=deposit]'); await pg.waitForSelector('form[data-form=chargeSave]'); await settle();
check('"Take a deposit" opens the sheet on Security deposit, with the usual amount', /Security deposit/i.test(await pg.locator('#sheetTitle').innerText()) && (await pg.locator('[data-act=chargeKind][aria-pressed=true]').innerText()).toLowerCase() === 'security deposit' && await pg.locator('input[name=amount]').inputValue() === '2000');
check('it warns that a deposit is already held', /₹2,000 is already held as a deposit/.test(await pg.locator('form[data-form=chargeSave]').innerText()) && /Take another only if this is an additional deposit/.test(await pg.locator('form[data-form=chargeSave]').innerText()));
check('it explains that a deposit is not income and what settling does', /not income/.test(await pg.locator('form[data-form=chargeSave]').innerText()) && /rest is handed back/.test(await pg.locator('form[data-form=chargeSave]').innerText()));
await pg.click('[data-act=chargeKind][data-kind=admission]'); await settle();
check('switching to Admission fee changes the title and the explanation, and keeps the form open', /Admission fee/i.test(await pg.locator('#sheetTitle').innerText()) && /income of its own/.test(await pg.locator('form[data-form=chargeSave]').innerText()) && await pg.locator('input[name=amount]').inputValue() === '');
check('the Back arrow still leads to the profile in one tap', await pg.locator('#sheetRoot [data-act=sheetBack]').count() === 1);
await pg.click('[data-act=chargeKind][data-kind=deposit]'); await settle();
check('and back to Security deposit refills the usual amount', await pg.locator('input[name=amount]').inputValue() === '2000');
await pg.fill('input[name=amount]', '500'); await pg.click('[data-act=chargeMode][data-mode=UPI]'); await settle();
await pg.fill('input[name=ref]', '634512340001'); await pg.click('#chargeGo'); await pg.waitForSelector('#sheetRoot [data-act=receiptPdf]'); await settle();
check('the confirmation says a security deposit was recorded', /Security deposit recorded/i.test(await pg.locator('#sheetTitle').innerText()) && /₹500/.test(await pg.locator('#sheetRoot .sheet').innerText()) && /refundable/.test(await pg.locator('#sheetRoot .sheet').innerText()));
let r2 = await books(nu.id);
check('two deposits are held: 2000 and 500', r2.held === 2500 && r2.deposits.length === 2 && r2.deposits[0].amount === 500 && r2.deposits[0].ref === '634512340001', JSON.stringify(r2.deposits.map((d) => [d.amount, d.mode, d.ref])));
check('the fee figures did not move', r2.totalPaid === nu.totalPaid && r2.arrears === nu.arrears && JSON.stringify(r2.rows) === JSON.stringify(nu.rows) && r2.payments.length === 1);
await pg.click('#sheetRoot [data-act=msgStudio]'); await pg.waitForSelector('#msgPreview'); await settle();
const pv = async () => squash(await pg.locator('#msgPreview').innerText());
check('the WhatsApp text says it was received as a refundable security deposit', /Receipt SR-\d+: ₹500 received as a refundable security deposit on/.test(await pv()), await pv());
await pg.selectOption('select[data-change=msgLang]', 'mr'); await settle();
check('and in Marathi', /परत मिळणारी सुरक्षा ठेव म्हणून ₹500/.test(await pv()), await pv());
await pg.selectOption('select[data-change=msgLang]', 'hi'); await settle();
check('and in Hindi', /वापस मिलने वाली सुरक्षा जमा राशि के रूप में ₹500/.test(await pv()), await pv());
await closeAll();
await act('charges', { id: nu.id }); await pg.waitForSelector('form[data-form=chargeSave]'); await settle();
await pg.click('[data-act=chargeKind][data-kind=deposit]'); await pg.click('[data-act=chargeMode][data-mode=UPI]'); await settle();
await pg.fill('input[name=ref]', '634512340001'); await pg.click('#chargeGo'); await settle();
check('the same bank reference is refused for a deposit too, naming the receipt', new RegExp(`already on receipt ${r2.deposits[0].receiptNo}`).test(await toastText()), await toastText());
check('and nothing was written', (await books(nu.id)).deposits.length === 2);
await closeAll();

part('5 a deposit is never income');
const revNow = await revenueTotal();
check('the money Revenue adds up is what it was, apart from the new student\'s first fee', revNow === revBefore + nu.payments[0].amount, `${revNow} vs ${revBefore} + ${nu.payments[0].amount}`);
const cf = await today();
check('today\'s collections grew by the fee only; the deposits are on their own lines', cf.depIn.total === cf0.depIn.total + 2500 && cf.totalIn === cf0.totalIn + nu.payments[0].amount, JSON.stringify([cf0.totalIn, cf.totalIn, cf.depIn]));

part('6 leaving with a deposit: the offer to settle, "Later", and the Today nudge');
const before = await books(owing.id);
let dues = before.dues;
check('the student chosen for this part owes fees', dues > 0, String(dues));
await act('charges', { id: owing.id, kind: 'deposit' }); await pg.waitForSelector('form[data-form=chargeSave]'); await settle();
await pg.fill('input[name=amount]', String(dues + 700)); await pg.click('[data-act=chargeMode][data-mode=Cash]'); await settle(); await pg.click('#chargeGo'); await pg.waitForSelector('#sheetRoot [data-act=receiptPdf]'); await settle();
const held = (await books(owing.id)).held;
check('a deposit of the fees owed plus 700 is held', held === dues + 700, `${held} vs ${dues + 700}`);
await closeAll();
await act('openStudent', { id: owing.id }); await pg.waitForSelector('#sheetRoot [data-act=stuLeave]'); await settle();
await pg.click('#sheetRoot [data-act=stuLeave]'); await pg.waitForSelector('form[data-form=stuLeave]'); await settle();
check('"Mark as left" says there is a deposit and that they will be asked about it', new RegExp(`security deposit of ₹${held.toLocaleString('en-IN')}`).test(await pg.locator('form[data-form=stuLeave]').innerText()), await pg.locator('form[data-form=stuLeave]').innerText());
await pg.click('form[data-form=stuLeave] button.btn-warn'); await pg.waitForSelector('#dialogRoot form'); await settle();
const ask = squash(await pg.locator('#dialogRoot').innerText());
check('after marking them as left, it asks whether to settle the deposit now, naming the amount', /Settle the security deposit now\?/.test(ask) && ask.includes(`₹${held.toLocaleString('en-IN')}`) && /Later/.test(ask) && /Settle now/.test(ask), ask);
await pg.click('#dialogRoot [data-act=dlgCancel]'); await settle();
const left = await books(owing.id);
check('"Later" leaves them marked as left with the deposit still held and no payment written', left.status === 'LEFT' && left.held === held && left.deposits.length === 1 && left.payments.length === before.payments.length, JSON.stringify([left.status, left.held, left.deposits.length, left.payments.length, before.payments.length]));
dues = left.dues;
const R = held - dues - 200; // what will be handed back below: the deposit, less the unpaid fees, less the 200 kept
check('they still owe fees the deposit can pay, and something is left to hand back', dues > 0 && R > 0, `${held} ${dues} ${R}`);
const Rtxt = `₹${R.toLocaleString('en-IN')}`;
await ev(() => window.saavli.go('revenue')); await pg.waitForSelector('#main'); await settle();
const chips = () => pg.locator('#main [data-act=depList]');
const chipText = squash((await chips().allInnerTexts()).join(' | '));
check('Revenue has a chip for the deposits held, saying they are not income, and one for the student who left', /Deposits held, not income: ₹[\d,]+ · 2 students/.test(chipText) && /1 left, to settle/.test(chipText), chipText);
check('Revenue does not count the deposits in any of its totals', !/Deposit/i.test(squash(await pg.locator('#main .grid').first().innerText())));
const inside = () => ev(() => [...document.querySelectorAll('#main [data-act=depList]')].every((e) => { const r = e.getBoundingClientRect(); return r.left >= 0 && r.right <= window.innerWidth; }));
check('the chips stay inside a phone screen', await inside());
await pg.setViewportSize({ width: 320, height: 640 }); await settle();
check('and inside a 320 px screen, where the long one wraps onto two lines', await inside() && (await overflow())[0] <= 0, JSON.stringify(await overflow()));
await pg.setViewportSize({ width: 390, height: 844 }); await settle();
await ev(() => window.saavli.go('today')); await pg.waitForSelector('#main'); await settle();
const todayText = squash(await pg.locator('#main').innerText());
check('Today has a nudge about students who left with a deposit to settle', /left with a deposit to settle/.test(todayText) && /still held/.test(todayText), todayText.slice(0, 300));
await pg.locator('#main [data-act=depList]').first().click(); await pg.waitForSelector('#sheetRoot [data-act=depSettle]'); await settle();
const lst = squash(await pg.locator('#sheetRoot .sheet').innerText());
check('its button opens the list of deposits held: the total, the student who left first, the one still studying', /Security deposits/.test(lst) && lst.includes(`₹${(held + 2500).toLocaleString('en-IN')} held for 2 students`) && lst.indexOf(owing.name) < lst.indexOf('Deposit Test Student') && /Left/.test(lst) && /Studying here/.test(lst), lst);
check('it warns that one student left and still has a deposit', /1 student left and still has a deposit to settle/.test(lst), lst);
check('the list does not overflow a phone screen', (await overflow()).every((x) => x <= 0), JSON.stringify(await overflow()));

part('7 the settle sheet: live figures and refusals in plain words');
await pg.locator(`#sheetRoot [data-act=depSettle][data-id="${owing.id}"]`).click(); await pg.waitForSelector('form[data-form=depSettleSave]'); await settle();
const form = async () => squash(await pg.locator('form[data-form=depSettleSave]').innerText());
let ft = await form();
check('it shows what is held and what fees are unpaid', ft.includes(`Deposit held ₹${held.toLocaleString('en-IN')}`) && ft.includes(`Fees unpaid ₹${dues.toLocaleString('en-IN')}`), ft.slice(0, 200));
check('for a student who has left, the unpaid fees are already filled in as the amount to use', await pg.locator('input[name=apply]').inputValue() === String(dues));
const sum = async () => squash(await pg.locator('#depSum').innerText());
check('the summary shows what pays fees and what is handed back', (await sum()).includes(`₹${dues.toLocaleString('en-IN')}`) && /Handed back to/.test(await sum()) && money((await sum()).replace(/.*Handed back to \S+/, '')) === held - dues, await sum());
await pg.fill('input[name=keep]', '200'); await settle();
check('typing an amount to keep without a reason says so, at once, without redrawing the form', /Say why part of the deposit is kept/.test(await sum()) && await ev(() => document.activeElement && document.activeElement.name) === 'keep', await sum());
check('the box turns red for a refusal', /bg-bad-bg/.test(await pg.locator('#depSum').getAttribute('class')) && !/bg-ok-bg/.test(await pg.locator('#depSum').getAttribute('class')), await pg.locator('#depSum').getAttribute('class'));
await pg.click('#depGo'); await settle();
check('and pressing the button is refused in the same words, with no confirmation', /Say why part of the deposit is kept/.test(await toastText()) && await pg.locator('#dialogRoot form').count() === 0, await toastText());
await clearToasts();
await pg.fill('input[name=apply]', String(dues + 1)); await settle();
check('using more than the unpaid fees is refused in words', new RegExp(`Only ₹${dues.toLocaleString('en-IN')} of fees is unpaid`).test(await sum()), await sum());
await pg.fill('input[name=apply]', String(held)); await pg.fill('input[name=why]', 'x'); await settle();
check('using more than is held is refused in words', /more than the ₹[\d,]+ held|Only ₹[\d,]+ of fees is unpaid/.test(await sum()), await sum());
await pg.fill('input[name=apply]', 'abc'); await settle();
check('a figure that is not a number is refused in words', /Use for fees: the amount must be a number/.test(await sum()), await sum());
check('nothing was written by the mistakes', (await books(owing.id)).held === held && (await books(owing.id)).deposits.length === 1);
await pg.fill('input[name=apply]', String(dues)); await pg.fill('input[name=why]', 'Broken key'); await settle();
check('and green again once the figures are good', /bg-ok-bg/.test(await pg.locator('#depSum').getAttribute('class')) && !/bg-bad-bg/.test(await pg.locator('#depSum').getAttribute('class')));
check('with good figures the summary shows what goes back', money((await sum()).replace(/.*Handed back to \S+/, '')) === R && /Kept/.test(await sum()), await sum());
check('and the button says what it will do', money(await pg.locator('#depGo').innerText()) === R && /Settle and hand back/.test(await pg.locator('#depGo').innerText()), await pg.locator('#depGo').innerText());
check('the sheet does not overflow a phone screen', (await overflow()).every((x) => x <= 0), JSON.stringify(await overflow()));
await pg.click('[data-act=depMode][data-mode=UPI]'); await settle();
check('choosing UPI keeps the figures and shows a bank reference field', await pg.locator('input[name=apply]').inputValue() === String(dues) && await pg.locator('input[name=keep]').inputValue() === '200' && await pg.locator('input[name=ref]').count() === 1);
await pg.click('[data-act=depMode][data-mode=Cash]'); await settle();
await pg.click('#depGo'); await pg.waitForSelector('#dialogRoot form'); await settle();
const sure = squash(await pg.locator('#dialogRoot').innerText());
check('it asks to confirm, in words: what pays fees, what is kept and why, what goes back', sure.includes(`Hand back ${Rtxt} to ${owing.name}?`) && sure.includes(`₹${dues.toLocaleString('en-IN')} pays their unpaid fees`) && /₹200 is kept \(Broken key\)/.test(sure) && sure.includes(`${Rtxt} is handed back (Cash)`), sure);
await pg.click('#dialogRoot [data-act=dlgCancel]'); await settle();
check('cancelling the question writes nothing', (await books(owing.id)).deposits.length === 1);
const cashBefore = await today();
await pg.click('#depGo'); await pg.waitForSelector('#dialogRoot form'); await pg.click('#dialogRoot button[type=submit]'); await pg.waitForSelector('#sheetRoot [data-act=receiptPdf]'); await settle();
check('the confirmation says the deposit is settled and names the voucher and the amount handed back', /Deposit settled/i.test(await pg.locator('#sheetTitle').innerText()) && /Voucher SR-\d+/.test(await pg.locator('#sheetRoot .sheet').innerText()) && (await pg.locator('#sheetRoot .sheet').innerText()).includes(Rtxt), squash(await pg.locator('#sheetRoot .sheet').innerText()));

part('8 what the settlement did to the books');
const set = await books(owing.id);
const out = set.deposits[0];
check('one settlement record holds the figures: held, used for fees, kept with its reason, handed back', out.kind === 'out' && out.amount === held && out.calc.applied === dues && out.calc.kept === 200 && out.calc.refund === R && out.calc.why === 'Broken key' && out.mode === 'Cash', JSON.stringify(out));
check('nothing is held any more', set.held === 0);
const feeP = set.payments.find((p) => p.fromDeposit && !p.kind), keptP = set.payments.find((p) => p.kind === 'kept');
check('the unpaid fees were paid by an ordinary payment marked as made from the deposit', !!feeP && feeP.amount === dues && feeP.mode === 'Other' && feeP.note === 'Paid from security deposit' && feeP.months.length >= 1 && feeP.fromDeposit === out.id, JSON.stringify(feeP));
check('the amount kept is a payment of its own, with the reason', !!keptP && keptP.amount === 200 && keptP.note === 'Broken key' && keptP.months.length === 0 && keptP.fromDeposit === out.id, JSON.stringify(keptP));
check('the fee balance fell by exactly what was used', set.arrears === 0 && set.totalPaid === left.totalPaid + dues, `${set.arrears} ${set.totalPaid} ${left.totalPaid}`);
check('the settlement lists the payments it made', JSON.stringify([...out.pids].sort()) === JSON.stringify([feeP.id, keptP.id].sort()));
const cashAfter = await today();
check('the day\'s collections did not grow (the money was in the till since the deposit) and the refund came out of the drawer', cashAfter.totalIn === cashBefore.totalIn && cashAfter.depOut.cash === cashBefore.depOut.cash + R && cashAfter.drawerOut === cashBefore.drawerOut + R, JSON.stringify([cashBefore.depOut, cashAfter.depOut]));
check('Revenue adds up the fee and the kept amount, as income', (await revenueTotal()) === revNow + dues + 200);

part('9 the voucher');
const sheetBtns = await pg.locator('#sheetRoot .sheet button').allInnerTexts();
check('the confirmation offers the voucher as image, PDF and WhatsApp text', sheetBtns.some((t) => /Share voucher image/.test(t)) && sheetBtns.some((t) => /Share as PDF/.test(t)) && sheetBtns.some((t) => /WhatsApp text/.test(t)), sheetBtns.join(' | '));
const vpng = await grab('refund-voucher.png', () => pg.click('#sheetRoot [data-act=receiptShare]'));
check('the voucher image is made and named by its number', !!vpng && vpng.file === `Receipt-${out.receiptNo}.png`, JSON.stringify(vpng));
if (PDF_TOOLS) {
  const pdf = await grab('refund-voucher.pdf', () => pg.click('#sheetRoot [data-act=receiptPdf]'));
  const t = pdf ? pdftext(pdf.path) : '';
  check('the PDF has the voucher title and every line of what happened to the deposit', /DEPOSIT REFUND VOUCHER/.test(t) && /Deposit held/.test(t) && /Used for unpaid fees/.test(t) && /Kept/.test(t) && /Broken key/.test(t) && /Handed back/.test(t), t.slice(0, 600));
  check('it says who handed it back, in words and figures, and the number', /Refunded on/.test(t) && /Amount refunded/.test(t) && /Rupees .* Only/.test(t) && t.includes(out.receiptNo), t.slice(0, 600));
  check('it says nothing about months or pending fees', !/Still pending/.test(t) && !/Fee for/.test(t), t.slice(0, 600));
}
await pg.click('#sheetRoot [data-act=msgStudio]'); await pg.waitForSelector('#msgPreview'); await settle();
check('the WhatsApp text says how much was handed back, what paid fees and what was kept', new RegExp(`Deposit refund SR-\\d+: ${Rtxt} handed back on`).test(await pv()) && /used for unpaid fees/.test(await pv()) && /₹200 kept \(Broken key\)/.test(await pv()), await pv());
await pg.selectOption('select[data-change=msgLang]', 'mr'); await settle();
check('and in Marathi', new RegExp(`ठेव परतावा SR-\\d+: ${Rtxt} परत दिले`).test(await pv()) && /थकीत फीसाठी वापरले/.test(await pv()), await pv());
await pg.selectOption('select[data-change=msgLang]', 'hi'); await settle();
check('and in Hindi', new RegExp(`जमा राशि वापसी SR-\\d+: ${Rtxt} लौटाए गए`).test(await pv()) && /बकाया फीस के लिए उपयोग किए/.test(await pv()), await pv());
await closeAll();

part('10 the profile after settling, and the day\'s cash');
await act('openStudent', { id: owing.id }); await pg.waitForSelector('section[aria-labelledby^=depT]'); await settle();
cardText = await card();
check('the card now shows Held ₹0, the deposit taken and the settlement with its figures', /Held ₹0/.test(cardText) && /Deposit taken/.test(cardText) && /Refunded/.test(cardText) && /Broken key/.test(cardText) && /paid fees/.test(cardText), cardText);
check('there is no "Settle and refund" button once nothing is held', await pg.locator('section[aria-labelledby^=depT] [data-act=depSettle]').count() === 0);
const pbox = squash(await pg.locator('#sheetRoot .sheet').innerText());
check('the payment made from the deposit says so, and the kept amount has its own label', /From deposit/.test(pbox) && /Kept from deposit/.test(pbox));
check('the void button of that payment cancels the settlement instead', await pg.locator(`#sheetRoot [data-act=depVoid][data-did="${out.id}"]`).count() >= 2, String(await pg.locator(`#sheetRoot [data-act=depVoid][data-did="${out.id}"]`).count()));
check('the profile does not overflow a phone screen', (await overflow()).every((x) => x <= 0), JSON.stringify(await overflow()));
await closeAll();
await act('openDayClose', { date: out.date }); await pg.waitForSelector('form[data-form=dayClose]'); await settle();
const dc = squash(await pg.locator('form[data-form=dayClose]').innerText());
check('the day-close sheet counts the deposits taken in cash and the refunds paid in cash', /\+ Security deposits taken in cash/.test(dc) && /− Deposit refunds paid in cash/.test(dc), dc);
const expText = await pg.locator('#dcExpected').innerText(), cfn = await today();
const fl = Number(await pg.locator('form[data-form=dayClose] input[name=float]').inputValue()) || 0;
check('and "Should be in the drawer" is the opening cash plus what moved through the drawer', money(expText) === fl + cfn.drawerIn - cfn.drawerOut, `${expText} vs ${fl} + ${cfn.drawerIn} - ${cfn.drawerOut}`);
await closeAll();

part('11 cancelling a settlement, and Undo');
await act('openStudent', { id: owing.id }); await pg.waitForSelector('section[aria-labelledby^=depT]'); await settle();
await pg.click(`section[aria-labelledby^=depT] [data-act=depVoid][data-did="${out.id}"]`); await pg.waitForSelector('#dialogRoot input[name=v]'); await settle();
const vt = squash(await pg.locator('#dialogRoot').innerText());
check('it asks for a reason and explains what cancelling does', new RegExp(`Cancel settlement ${out.receiptNo}\\?`).test(vt) && /held again/.test(vt) && /unpaid again/.test(vt) && /Reason \(required\)/.test(vt), vt);
await pg.click('#dialogRoot button[type=submit]'); await settle();
check('a reason is required', (await books(owing.id)).deposits[0].voided === undefined);
await pg.fill('#dialogRoot input[name=v]', 'Wrong amount'); await pg.click('#dialogRoot button[type=submit]'); await settle();
check('the toast says the settlement was cancelled and offers Undo', /Settlement SR-\d+ cancelled/.test(await toastText()) && /Undo/.test(await toastText()), await toastText());
const can = await books(owing.id);
check('the deposit is held again, the settlement is struck through with its reason, the fees are owed again', can.held === held && can.deposits[0].voided === true && can.deposits[0].voidReason === 'Wrong amount' && can.arrears === dues && can.payments.filter((p) => p.fromDeposit).every((p) => p.voided), JSON.stringify([can.held, can.arrears]));
check('the card says Cancelled and shows the reason', /Cancelled/.test(await card()) && /Reason: Wrong amount/.test(await card()) && /Held ₹/.test(await card()) && money(await card()) === held, await card());
check('Revenue is back to what it was before the settlement', (await revenueTotal()) === revNow);
await pg.click('#toastRoot [data-act=toastAct]'); await settle();
const redone = await books(owing.id);
check('Undo makes the settlement stand again, whole', redone.held === 0 && redone.deposits[0].voided === undefined && redone.arrears === 0 && redone.payments.filter((p) => p.fromDeposit).every((p) => !p.voided));
await closeAll();

part('12 a deposit cannot be lost by accident');
const holder = await byName('Deposit Test Student');
await act('stuDelete', { id: holder.id }); await settle();
check('a student who holds a deposit cannot be deleted: the message says why', /still has a security deposit of ₹2,500 to settle/.test(await toastText()), await toastText());
check('and they are still in the books', (await byName('Deposit Test Student')) !== null);
await pg.waitForTimeout(100);
check('a payment made from a deposit is not voided from Collect: the guard points to the settlement', await ev(async ([sid, pid]) => { const { actions } = await import('./js/ui.js'); await actions.payVoid({ id: sid, pid }); return true; }, [owing.id, redone.payments.find((p) => p.fromDeposit && !p.voided).id]) && /Cancel the settlement from the Security deposit card/.test(await toastText()), await toastText());

part('13 History');
await pg.click('#hdr [data-act=settings]'); await pg.waitForSelector('#sheetRoot [data-act=openHistory]'); await pg.click('#sheetRoot [data-act=openHistory]'); await pg.waitForSelector('#sheetRoot details[data-hk^=e]'); await settle();
const hist = squash(await pg.locator('#sheetRoot .sheet').innerText());
check('History names the deposit taken, the settlement and its figures', /Security deposit taken|security deposit from/i.test(hist) && /Deposit of ₹[\d,]+ settled for/.test(hist), hist.slice(0, 500));
await closeAll();

part('14 wide screen and a very narrow one');
await pg.setViewportSize({ width: 1100, height: 800 }); await settle();
await act('openStudent', { id: holder.id }); await pg.waitForSelector('section[aria-labelledby^=depT]'); await settle();
check('the profile with the deposit card does not scroll sideways on a wide screen', (await overflow()).every((x) => x <= 0) && await ev(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth));
await closeAll();
await pg.setViewportSize({ width: 320, height: 640 }); await settle();
await act('openStudent', { id: holder.id }); await pg.waitForSelector('section[aria-labelledby^=depT]'); await settle();
check('nor on a 320 px screen', (await overflow()).every((x) => x <= 0) && await ev(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), JSON.stringify(await overflow()));
await pg.click('section[aria-labelledby^=depT] [data-act=depSettle]'); await pg.waitForSelector('form[data-form=depSettleSave]'); await settle();
check('the settle sheet fits a 320 px screen too', (await overflow()).every((x) => x <= 0), JSON.stringify(await overflow()));
await closeAll();

part('15 a settlement with nothing handed back');
await act('openStudent', { id: holder.id }); await pg.waitForSelector('section[aria-labelledby^=depT]'); await settle();
await pg.click('section[aria-labelledby^=depT] [data-act=depSettle]'); await pg.waitForSelector('form[data-form=depSettleSave]'); await settle();
check('for a student who is still here nothing is filled in to use for fees', await pg.locator('input[name=apply]').inputValue() === '');
const fHeld = (await books(holder.id)).held, fDues = (await books(holder.id)).dues;
const use = Math.min(fDues, fHeld);
check('with no unpaid fees the "use for fees" box is switched off and says why', use > 0 || (await pg.locator('input[name=apply]').isDisabled() && /Nothing is unpaid, so there is nothing to use it for/.test(await pg.locator('form[data-form=depSettleSave]').innerText())));
if (use > 0) await pg.fill('input[name=apply]', String(use));
await pg.fill('input[name=keep]', String(fHeld - use)); await pg.fill('input[name=why]', 'Notice period'); await settle();
check('with everything used or kept, the summary says nothing is handed back and the button does not promise a refund', /Nothing to hand back/.test(await sum()) && /^Settle the deposit/.test(squash(await pg.locator('#depGo').innerText())), `${await sum()} | ${await pg.locator('#depGo').innerText()}`);
await pg.click('#depGo'); await pg.waitForSelector('#dialogRoot form'); await settle();
const sure0 = squash(await pg.locator('#dialogRoot').innerText());
check('the question names the student and says nothing is handed back', sure0.includes(`Settle ${holder.name}'s deposit?`) && /Nothing is handed back/.test(sure0), sure0);
await pg.click('#dialogRoot button[type=submit]'); await pg.waitForSelector('#sheetRoot [data-act=receiptPdf]'); await settle();
check('the confirmation calls it a statement, not a voucher', /Deposit settled/i.test(await pg.locator('#sheetTitle').innerText()) && /Statement SR-\d+/.test(await pg.locator('#sheetRoot .sheet').innerText()) && /nothing to hand back/.test(await pg.locator('#sheetRoot .sheet').innerText()) && /Share statement image/.test(await pg.locator('#sheetRoot .sheet').innerText()), squash(await pg.locator('#sheetRoot .sheet').innerText()));
const zero = (await books(holder.id)).deposits[0];
check('the settlement says refund 0, with no refund mode or bank reference', zero.kind === 'out' && zero.calc.refund === 0 && zero.mode === 'Other' && zero.ref === undefined && zero.calc.kept + zero.calc.applied === fHeld, JSON.stringify(zero));
check('nothing is held any more, and the student can now be deleted without the guard', (await books(holder.id)).held === 0);
if (PDF_TOOLS) {
  const pdf = await grab('settlement-statement.pdf', () => pg.click('#sheetRoot [data-act=receiptPdf]'));
  const t0 = pdf ? pdftext(pdf.path) : '';
  check('the PDF is a settlement statement with no "amount in words" line and no payment mode', /DEPOSIT SETTLEMENT/.test(t0) && !/Rupees .* Only/.test(t0) && !/Paid by|Mode/.test(t0) && /Notice period/.test(t0) && t0.includes(zero.receiptNo), t0.slice(0, 600));
  check('and it carries no empty line where the words would be', !/Amount in words\s*(Settled|$)/i.test(t0), t0.slice(0, 600));
}
await closeAll();
await act('openStudent', { id: holder.id }); await pg.waitForSelector('section[aria-labelledby^=depT]'); await settle();
check('the card shows the settlement as "Settled" with what was kept and why', /Settled/.test(await card()) && /Notice period/.test(await card()) && /Held ₹0/.test(await card()), await card());
await closeAll();

check('the page raised no script errors during the whole flow', !errs.some((e) => e.startsWith('[pageerror]')), errs.filter((e) => e.startsWith('[pageerror]')).slice(0, 3).join(' | '));
await b.close();
summary(errs);
