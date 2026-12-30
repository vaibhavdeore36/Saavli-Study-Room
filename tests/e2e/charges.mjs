// One-time charges: the admission fee, from the usual amount in Fee rules to the receipt the student gets.
// Covers: the Fee rules field (plain-words errors, nothing saved on a mistake, History wording, the Settings row), the Admit form tick box (off until ticked, the
// amount filled in, the confirmation), the student's profile ("Other charges": amount, how paid, a bank reference once, a second-charge warning), the receipt as image,
// PDF and WhatsApp text in three languages, the Collect link and the Back button, Revenue (cash and earned views), the day's cash, voiding and Undo, narrow and wide screens.
import { spawnSync } from 'node:child_process';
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
const act = (name, d = {}) => ev(async ([n, d]) => { const { actions } = await import('./js/ui.js'); actions[n](d); }, [name, d]);
const money = (t) => { const m = String(t).match(/₹\s?([\d,]+(?:\.\d+)?)/); return m ? Number(m[1].replace(/,/g, '')) : NaN; };
const pdftext = (path) => spawnSync('pdftotext', ['-layout', path, '-'], { encoding: 'utf8' }).stdout.replace(/\s+/g, ' ');
const grab = async (name, click, ms = 15000) => { const [dl] = await Promise.all([pg.waitForEvent('download', { timeout: ms }).catch(() => null), click()]); if (!dl) return null; const path = `${SP}/${name}`; await dl.saveAs(path); return { path, file: dl.suggestedFilename() }; };
const PDF_TOOLS = have('pdftotext') && have('qpdf');
const byName = (name) => ev(async (name) => {
  const { S } = await import('./js/store.js'), E = await import('./js/engine.js'), s = S.students.find((x) => x.name === name); if (!s) return null;
  return JSON.parse(JSON.stringify({ id: s.id, payments: s.payments, totalPaid: E.feeSummary(s).totalPaid, arrears: E.feeSummary(s).arrearsAmt, rows: E.feeSummary(s).rows.map((r) => [r.ym, r.paid, r.bal]) }));
}, name);
const overflow = () => ev(() => [document.documentElement.scrollWidth - document.documentElement.clientWidth, (() => { const s = document.querySelector('#sheetRoot .sheet'); return s ? s.scrollWidth - s.clientWidth : 0; })()]);

/** A student with something pending, so a wrong effect on the fee balance would show. */
const owing = await ev(async () => { const E = await import('./js/engine.js'); const s = E.activeStudents().find((x) => x.status === 'ACTIVE' && E.feeSummary(x).arrears.length >= 1); return { id: s.id, name: s.name }; });

// 1 Fee rules: the usual admission fee
await pg.click('#hdr [data-act=settings]'); await pg.waitForSelector('#sheetRoot [data-act=setFeeRules]');
await pg.click('#sheetRoot [data-act=setFeeRules]'); await pg.waitForSelector('form[data-form=setFeeRules]');
const admPart = squash(await pg.locator('section[aria-labelledby=frAdm]').innerText());
check('the Fee rules sheet has an "Admission fee" part that says it is never added by itself', /^Admission fee/.test(admPart) && /never added by itself/.test(admPart), admPart.slice(0, 200));
const box = pg.getByLabel('Usual admission fee (₹)');
check('the field is labelled for screen readers and starts empty', await box.count() === 1 && await box.inputValue() === '');
const save = pg.locator('form[data-form=setFeeRules] button.btn-p');
await box.fill('abc'); await save.click(); await settle();
check('a figure that is not a number is refused in plain words', /Admission fee: the amount must be a number/.test(await toastText()), await toastText());
await clearToasts(); await box.fill('10,00,001'); await save.click(); await settle();
check('a figure with an extra zero too many is refused', /more than ₹10,00,000/.test(await toastText()), await toastText());
check('nothing was saved by the mistakes', (await settings()).admissionFee === 0);
await clearToasts(); await box.fill('500'); await save.click(); await settle();
check('a good figure is saved and the toast says what it is', /usual admission fee is ₹500/.test(await toastText()), await toastText());
check('it is stored as a whole number', (await settings()).admissionFee === 500);
await pg.waitForSelector('#sheetRoot [data-act=setFeeRules]');
check('Settings now says it in the Fee rules row', /Admission fee ₹500/.test(squash(await pg.locator('#sheetRoot [data-act=setFeeRules]').innerText())), squash(await pg.locator('#sheetRoot [data-act=setFeeRules]').innerText()));
await pg.click('#sheetRoot [data-act=openHistory]'); await pg.waitForSelector('#sheetRoot details[data-hk^=e]'); await pg.locator('#sheetRoot details[data-hk^=e] summary').first().click(); await settle();
check('History says it in plain words', /Usual admission fee set to ₹500/.test(squash(await pg.locator('#sheetRoot details[data-hk^=e]').first().innerText())));
await closeAll();
await act('setFeeRules'); await pg.waitForSelector('form[data-form=setFeeRules]');
check('reopening shows the saved figure', await pg.getByLabel('Usual admission fee (₹)').inputValue() === '500');
await closeAll();

// 2 the Admit form: a tick box that is off until the owner ticks it
await act('admit'); await pg.waitForSelector('form[data-form=admit]'); await settle();
const tick = pg.locator('form[data-form=admit] input[name=admFee]');
check('the Admit form offers "Take the admission fee", not ticked', await tick.count() === 1 && !(await tick.isChecked()) && /Take the admission fee/.test(await pg.locator('form[data-form=admit]').innerText()));
check('until it is ticked there is no amount to fill', await pg.locator('form[data-form=admit] input[name=admFeeAmount]').count() === 0);
await pg.fill('form[data-form=admit] input[name=name]', 'Charge Test Student'); await pg.fill('form[data-form=admit] input[name=phone]', '9000000001');
const plainLabel = squash(await pg.locator('form[data-form=admit] button.btn-p.btn-block').innerText());
await tick.check(); await settle();
check('ticking shows the usual amount, ready to change, and how it was paid', await pg.locator('form[data-form=admit] input[name=admFeeAmount]').inputValue() === '500' && await pg.locator('form[data-form=admit] select[name=admFeeMode]').count() === 1);
const richLabel = squash(await pg.locator('form[data-form=admit] button.btn-p.btn-block').innerText());
check('the button adds the admission fee to what will be collected', money(richLabel) === money(plainLabel) + 500, `${plainLabel} -> ${richLabel}`);
await pg.fill('form[data-form=admit] input[name=admFeeAmount]', '400'); await pg.locator('form[data-form=admit] select[name=admFeeMode]').selectOption('UPI'); await settle();
check('changing the amount for this student is allowed, and the form keeps what was typed', await pg.locator('form[data-form=admit] input[name=admFeeAmount]').inputValue() === '400' && await pg.locator('form[data-form=admit] select[name=admFeeMode]').inputValue() === 'UPI' && await pg.locator('form[data-form=admit] input[name=name]').inputValue() === 'Charge Test Student');
await pg.fill('form[data-form=admit] input[name=admFeeAmount]', '4x'); await pg.click('form[data-form=admit] button.btn-p.btn-block'); await settle();
check('a wrong admission fee is explained in the form and nobody is admitted', /Admission fee: the amount must be a number/.test(await pg.locator('form[data-form=admit]').innerText()) && (await byName('Charge Test Student')) === null);
await pg.fill('form[data-form=admit] input[name=admFeeAmount]', '400'); await pg.click('form[data-form=admit] button.btn-p.btn-block'); await pg.waitForSelector('#sheetRoot [data-act=openStudent]'); await settle();
const done = squash(await pg.locator('#sheetRoot .sheet').innerText());
check('the confirmation names the fee receipt and the admission fee receipt', /received · receipt SR-\d+/.test(done) && /₹400 admission fee · receipt SR-\d+/.test(done), done.slice(0, 300));
const nu = await byName('Charge Test Student');
check('the books hold two receipts: the fee, then the admission fee', nu.payments.length === 2 && nu.payments[0].kind === undefined && nu.payments[1].kind === 'admission', JSON.stringify(nu.payments.map((p) => [p.kind, p.amount, p.mode])));
check('the admission fee is 400, paid by UPI, with no months and nothing allocated', nu.payments[1].amount === 400 && nu.payments[1].mode === 'UPI' && nu.payments[1].months.length === 0 && Object.keys(nu.payments[1].alloc).length === 0);
check('"Total paid" counts the fee only', nu.totalPaid === nu.payments[0].amount, `${nu.totalPaid} vs ${nu.payments[0].amount}`);
await closeAll();

// 3 the student's profile: the payment list, "Other charges", a second-charge warning
await act('openStudent', { id: nu.id }); await pg.waitForSelector('#sheetRoot [data-act=charges]'); await settle();
const prof = squash(await pg.locator('#sheetRoot .sheet').innerText());
check('the payment list shows an "Admission fee" label on that receipt', /Admission fee/.test(prof) && /₹400/.test(prof));
const boxes = await pg.locator('#sheetRoot .sheet .rounded-2xl.border.p-3').allInnerTexts();
const adm = boxes.map(squash).find((t) => /Admission fee/.test(t)) || '';
check('and it names no month', !/(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) 20\d\d/.test(adm.replace(/\d{1,2} (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) 20\d\d/, '')), adm);
await pg.click('#sheetRoot [data-act=charges]'); await pg.waitForSelector('form[data-form=chargeSave]'); await settle();
check('"Other charges" opens the admission fee form with the usual amount', /Admission fee/.test(await pg.locator('#sheetTitle').innerText()) && await pg.locator('input[name=amount]').inputValue() === '500');
check('it warns that an admission fee was already received', /already received on/.test(await pg.locator('form[data-form=chargeSave]').innerText()) && /Record another only if this is a second charge/.test(await pg.locator('form[data-form=chargeSave]').innerText()));
check('the form has a back arrow to the profile', await pg.locator('#sheetRoot [data-act=sheetBack]').count() === 1);
await pg.fill('input[name=amount]', '300');
check('the button follows the typing, without taking the cursor away', money(await pg.locator('#chargeGo').innerText()) === 300 && await ev(() => document.activeElement && document.activeElement.name) === 'amount');
await pg.click('[data-act=chargeMode][data-mode=UPI]'); await settle();
check('choosing UPI keeps the amount and shows a bank reference field', await pg.locator('input[name=amount]').inputValue() === '300' && await pg.locator('input[name=ref]').count() === 1);
await pg.fill('input[name=ref]', 'abc'); await pg.click('#chargeGo'); await settle();
check('a bank reference that is too short is explained', /bank reference is 6 or more digits/.test(await toastText()), await toastText());
await clearToasts();
await pg.fill('input[name=amount]', '0'); await pg.fill('input[name=ref]', ''); await pg.click('#chargeGo'); await settle();
check('an amount of nothing is refused', /above zero/.test(await toastText()), await toastText());
await clearToasts();
await pg.fill('input[name=amount]', '300'); await pg.fill('input[name=ref]', '634512345678'); await pg.click('#chargeGo'); await pg.waitForSelector('#sheetRoot [data-act=receiptPdf]'); await settle();
check('the confirmation says what was recorded', /Admission fee recorded/.test(await pg.locator('#sheetTitle').innerText()) && /₹300/.test(await pg.locator('#sheetRoot .sheet').innerText()));
const after = await byName('Charge Test Student');
const rec = after.payments[0];
check('the books hold it: kind, amount, UPI, the reference, no months', after.payments.length === 3 && rec.kind === 'admission' && rec.amount === 300 && rec.mode === 'UPI' && rec.ref === '634512345678' && rec.months.length === 0, JSON.stringify(rec));
check('and the student\'s fee figures did not move', after.totalPaid === nu.totalPaid && after.arrears === nu.arrears && JSON.stringify(after.rows) === JSON.stringify(nu.rows));

// 4 the receipt: image, PDF, WhatsApp text in three languages
const png = await grab('charge-receipt.png', () => pg.click('#sheetRoot [data-act=receiptShare]'));
check('the receipt image is made and named by its number', !!png && png.file === `Receipt-${rec.receiptNo}.png`, JSON.stringify(png));
if (PDF_TOOLS) {
  const pdf = await grab('charge-receipt.pdf', () => pg.click('#sheetRoot [data-act=receiptPdf]'));
  const t = pdf ? pdftext(pdf.path) : '';
  check('the PDF is made and named by its number', !!pdf && pdf.file === `Receipt-${rec.receiptNo}.pdf`, JSON.stringify(pdf));
  check('its words can be searched: the title, what it was for, the amount in words and the number', /ADMISSION FEE RECEIPT/.test(t) && /Admission fee \(one time\)/.test(t) && /Three Hundred/i.test(t) && t.includes(rec.receiptNo), t.slice(0, 400));
  check('it says nothing about months or pending fees', !/Still pending/.test(t) && !/Fee for/.test(t), t.slice(0, 400));
  check('it carries the reference', t.includes('634512345678'));
}
await pg.click('#sheetRoot [data-act=msgStudio]'); await pg.waitForSelector('#msgPreview'); await settle();
const pv = async () => squash(await pg.locator('#msgPreview').innerText());
check('the WhatsApp text says it was received as the admission fee, in English', /Receipt SR-\d+: ₹300 received as the admission fee on/.test(await pv()) && !/Seat #/.test(await pv()), await pv());
await pg.selectOption('select[data-change=msgLang]', 'mr'); await settle();
check('and in Marathi', /प्रवेश शुल्क म्हणून ₹300/.test(await pv()), await pv());
await pg.selectOption('select[data-change=msgLang]', 'hi'); await settle();
check('and in Hindi', /प्रवेश शुल्क के रूप में ₹300/.test(await pv()), await pv());
await pg.selectOption('select[data-change=msgLang]', 'en'); await settle();
check('the wording can be edited, and starts from the admission wording', /received as \{what\}/.test(await pg.locator('textarea[aria-label="Message template"]').inputValue()), await pg.locator('textarea[aria-label="Message template"]').inputValue());
await closeAll();

// 5 the same reference cannot be used twice
await act('charges', { id: nu.id }); await pg.waitForSelector('form[data-form=chargeSave]'); await settle();
await pg.click('[data-act=chargeMode][data-mode=UPI]'); await settle();
await pg.fill('input[name=ref]', '634512345678'); await pg.click('#chargeGo'); await settle();
check('the same bank reference is refused, naming the receipt', new RegExp(`already on receipt ${rec.receiptNo}`).test(await toastText()), await toastText());
check('and nothing was written', (await byName('Charge Test Student')).payments.length === 3);
await closeAll();

// 6 Collect: the link to the admission fee, and the Back arrow after changing months
await act('openStudent', { id: owing.id }); await pg.waitForSelector('#sheetRoot [data-act=collectFee]'); await settle();
await pg.click('#sheetRoot .sheet [data-act=collectFee]'); await pg.waitForSelector('form[data-form=collect]'); await settle();
check('Collect has a link "Admission fee or deposit instead?"', await pg.locator('#sheetRoot [data-act=charges]').count() === 1 && /Admission fee or deposit instead\?/.test(await pg.locator('#sheetRoot').innerText()));
const chip = pg.locator('form[data-form=collect] [data-act=collectMonth]').first();
await chip.click(); await settle(); await pg.locator('form[data-form=collect] [data-act=collectMonth]').first().click(); await settle();
await pg.click('#sheetRoot [data-act=sheetBack]'); await settle();
check('after changing months, one tap on Back returns to the profile', (await pg.locator('#sheetTitle').innerText()).trim() === owing.name, await pg.locator('#sheetTitle').innerText());
await pg.click('#sheetRoot .sheet [data-act=collectFee]'); await pg.waitForSelector('form[data-form=collect]'); await settle();
await pg.click('#sheetRoot [data-act=charges]'); await pg.waitForSelector('form[data-form=chargeSave]'); await settle();
await pg.click('#sheetRoot [data-act=sheetBack]'); await settle();
check('Back from the admission fee form returns to Collect', await pg.locator('form[data-form=collect]').count() === 1);
await pg.click('#sheetRoot [data-act=sheetBack]'); await settle();
check('and once more returns to the profile', (await pg.locator('#sheetTitle').innerText()).trim() === owing.name);
await closeAll();

// 7 the books of a student with something pending: an admission fee does not clear it
const before = await byName(owing.name);
await act('charges', { id: owing.id }); await pg.waitForSelector('form[data-form=chargeSave]'); await settle();
check('a student with no admission fee gets no warning', !/already received/.test(await pg.locator('form[data-form=chargeSave]').innerText()));
await pg.fill('input[name=amount]', '500'); await pg.click('[data-act=chargeMode][data-mode=Cash]'); await settle(); await pg.click('#chargeGo'); await pg.waitForSelector('#sheetRoot [data-act=receiptPdf]'); await settle();
const owed = await byName(owing.name);
check('their pending months are untouched', owed.arrears === before.arrears && owed.arrears > 0 && JSON.stringify(owed.rows) === JSON.stringify(before.rows) && owed.totalPaid === before.totalPaid, `${owed.arrears} vs ${before.arrears}`);
await closeAll();

// 8 Revenue: cash and earned views both include it, in the month it was received
const truth = await ev(async () => {
  const E = await import('./js/engine.js'), { curYm } = await import('./js/util.js'), yr = curYm().slice(0, 4);
  const pays = E.allPayments().filter(({ p }) => p.date.startsWith(yr)), cash = pays.reduce((a, { p }) => a + p.amount, 0);
  let earned = 0; for (let m = 1; m <= 12; m++) { const ym = `${yr}-${String(m).padStart(2, '0')}`; for (const { p } of E.allPayments()) earned += E.earnedIn(p, ym); }
  return { cash, earned, n: pays.length, adm: pays.filter(({ p }) => p.kind === 'admission').reduce((a, { p }) => a + p.amount, 0) };
});
check('the books hold 400 + 300 + 500 of admission fees this year', truth.adm === 1200, String(truth.adm));
await ev(() => window.saavli.go('revenue')); await pg.waitForSelector('#chRev'); await settle();
let main = squash(await pg.locator('#main').innerText());
check('"Fees collected" on the cash view includes them', main.includes(`₹${truth.cash.toLocaleString('en-IN')}`) && main.includes(`${truth.n} payments (tap to view)`), main.slice(0, 400));
await pg.click('[data-act=rvPays]'); await pg.waitForSelector('#sheetRoot .sheet'); await settle();
check('the payments list names them "Admission fee"', (await pg.locator('#sheetRoot .sheet').innerText()).split('Admission fee').length - 1 >= 3);
await closeAll();
await pg.click('[data-act=rvBasis][data-b=earned]'); await settle();
main = squash(await pg.locator('#main').innerText());
check('"Fees earned" on the earned view includes them too', main.includes(`₹${truth.earned.toLocaleString('en-IN')}`), `${truth.earned} not in ${main.slice(0, 300)}`);
await pg.click('[data-act=rvBasis][data-b=cash]'); await settle();

// 9 the day's cash: a cash admission fee is in the drawer figures
const cashToday = await ev(async () => {
  const E = await import('./js/engine.js'), { todayStr } = await import('./js/util.js'), cf = E.cashFlow(todayStr());
  return { cf, cash: E.allPayments().filter(({ p }) => p.date === todayStr() && p.mode === 'Cash').reduce((a, { p }) => a + p.amount, 0), adm: E.allPayments().filter(({ p }) => p.date === todayStr() && p.kind === 'admission' && p.mode === 'Cash').reduce((a, { p }) => a + p.amount, 0) };
});
check('today\'s cash figures count the cash admission fee like any cash payment', cashToday.adm === 500 && cashToday.cf.cashIn === cashToday.cash && cashToday.cf.cashIn >= 500, JSON.stringify(cashToday));

// 10 void and Undo
await act('openStudent', { id: owing.id }); await pg.waitForSelector('#sheetRoot [data-act=payVoid]'); await settle();
await pg.locator('#sheetRoot [data-act=payVoid]').first().click(); await pg.waitForSelector('#dialogRoot input[name=v]');
check('the void dialog names the receipt', /Void receipt SR-\d+\?/.test(await pg.locator('#dialogRoot').innerText()));
await pg.fill('#dialogRoot input[name=v]', 'entered by mistake'); await pg.click('#dialogRoot button[type=submit]'); await settle();
const voided = (await byName(owing.name)).payments[0];
check('voiding it cancels the receipt and keeps it on record', voided.voided === true && voided.kind === 'admission', JSON.stringify(voided));
const earnedNow = await ev(async (id) => { const { S } = await import('./js/store.js'), E = await import('./js/engine.js'), s = S.students.find((x) => x.id === id), { curYm } = await import('./js/util.js'); return E.earnedIn(s.payments[0], curYm()); }, owing.id);
check('a voided admission fee earns nothing', earnedNow === 0);
const undoLabel = await ev(async () => { const { undoLabel } = await import('./js/store.js'); return undoLabel(); });
check('Undo names the step "Payment void"', undoLabel === 'Payment void', undoLabel);
await ev(async () => { const { undo } = await import('./js/store.js'); undo(); }); await settle();
check('Undo brings the receipt back', (await byName(owing.name)).payments[0].voided !== true);
await closeAll();

// 11 narrow and wide screens
for (const [w, h] of [[320, 700], [1100, 800]]) {
  await pg.setViewportSize({ width: w, height: h });
  await act('setFeeRules'); await pg.waitForSelector('form[data-form=setFeeRules]'); await settle();
  let over = await overflow(); check(`the Fee rules sheet with the admission fee has no sideways scroll at ${w} px`, over[0] <= 0 && over[1] <= 0, over.join(' / ')); await closeAll();
  await act('admit'); await pg.waitForSelector('form[data-form=admit]'); await pg.locator('form[data-form=admit] input[name=admFee]').check(); await settle();
  over = await overflow(); check(`the Admit form with the admission fee has no sideways scroll at ${w} px`, over[0] <= 0 && over[1] <= 0, over.join(' / ')); await closeAll();
  await act('charges', { id: nu.id }); await pg.waitForSelector('form[data-form=chargeSave]'); await pg.click('[data-act=chargeMode][data-mode=UPI]'); await settle();
  over = await overflow(); check(`the admission fee form has no sideways scroll at ${w} px`, over[0] <= 0 && over[1] <= 0, over.join(' / '));
  if (w === 320) await pg.screenshot({ path: `${SP}/charges-320.png` });
  await closeAll();
}
await pg.setViewportSize({ width: 390, height: 844 });

// 12 switching the usual fee off: the Admit form goes back to what it was
await act('setFeeRules'); await pg.waitForSelector('form[data-form=setFeeRules]');
await pg.getByLabel('Usual admission fee (₹)').fill(''); await pg.locator('form[data-form=setFeeRules] button.btn-p').click(); await settle();
check('an empty figure removes the usual fee and says so', (await settings()).admissionFee === 0 && /No usual admission fee/.test(await toastText()), await toastText());
await closeAll();
await act('admit'); await pg.waitForSelector('form[data-form=admit]'); await settle();
check('then the Admit form shows no admission fee box at all', await pg.locator('form[data-form=admit] input[name=admFee]').count() === 0);
await closeAll();
await act('charges', { id: owing.id }); await pg.waitForSelector('form[data-form=chargeSave]'); await settle();
check('but the profile can still take one by hand, with an empty amount', await pg.locator('input[name=amount]').inputValue() === '' && /Settings > Fee rules can hold your usual admission fee/.test(await pg.locator('form[data-form=chargeSave]').innerText()));
await closeAll();
summary(errs); await b.close();
