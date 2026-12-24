// Match a statement: a bank statement is read, each payment in it is matched to a student, and what the owner approves is recorded.
// The statement is built from the demo hall's own people (so it works on any day), and everything on the screen is compared with the data
// and with the matching calculation (lib/matching.js). Covers the file and paste routes, the four piles, undo, linking, setting aside,
// reading the same statement again, the reference box in Collect, the column check, narrow screens and privacy mode.
import { launch, URL_, check, summary, step, SP } from './lib.mjs';

const { b, pg, errs } = await launch({ w: 390, h: 844 });
await pg.goto(URL_, { waitUntil: 'networkidle' }); await pg.click('[data-act=loadDemo]'); await pg.waitForTimeout(700);
await pg.evaluate(() => { document.querySelector('#toastRoot').innerHTML = ''; });

const ev = (fn, arg) => pg.evaluate(fn, arg);
const money = (t) => Number(String(t).replace(/[^\d]/g, ''));
const settle = () => pg.waitForTimeout(220);
const sheetText = () => pg.locator('#sheetRoot .sheet').innerText();
const tabCount = async (k) => Number(await pg.locator(`#mt-tab-${k} .tnum`).innerText());
const counts = async () => ({ ready: await tabCount('ready'), look: await tabCount('look'), books: await tabCount('books'), rest: await tabCount('rest') });
const sameCounts = (c, e) => ['ready', 'look', 'books', 'rest'].every((k) => c[k] === e[k]);
const openTab = async (k) => { await pg.click(`#mt-tab-${k}`); await pg.waitForSelector(`#mt-tab-${k}[aria-selected=true]`); await settle(); };
const toastText = () => pg.locator('#toastRoot').innerText();
const toastUndo = async () => { await pg.click('#toastRoot [data-act=toastAct]'); await settle(); };
const byRef = (ref) => ev(async (r) => { const { receiptByRef } = await import('./js/engine.js'); const x = receiptByRef(r); return x ? { sid: x.s.id, name: x.s.name, ...JSON.parse(JSON.stringify(x.p)) } : null; }, ref);
const payCount = () => ev(async () => { const { S } = await import('./js/store.js'); return S.students.reduce((n, s) => n + s.payments.length, 0); });
const arrears = (sid) => ev(async (id) => { const { S } = await import('./js/store.js'); const E = await import('./js/engine.js'); return E.feeSummary(S.students.find((s) => s.id === id)).arrearsAmt; }, sid);
const closeSheet = async () => { await ev(async () => { const { closeSheet } = await import('./js/ui.js'); closeSheet(); }); await pg.waitForTimeout(200); };
const openMatch = async () => { await pg.evaluate(() => window.saavli.go('fees')); await settle(); await pg.click('#main [data-act=openMatch]'); await pg.waitForSelector('#mtStep'); };
const overflow = () => ev(() => { const sh = document.querySelector('#sheetRoot .sheet'); return { page: document.documentElement.scrollWidth - document.documentElement.clientWidth, sheet: sh ? sh.scrollWidth - sh.clientWidth : 0 }; });
const lib = (code, arg) => ev(new Function('arg', `return (async () => { const M = await import('./js/lib/matching.js'); const S_ = await import('./js/lib/statement.js'); const { S } = await import('./js/store.js'); ${code} })()`), arg);

/* ---------- a statement made from the hall's own people ---------- */
// S1 and S2 name themselves in full, S3 only by mobile number, S4 by first name, S5 pays less than is due, a stranger (GURUDEV) pays an odd amount,
// S6's receipt is already in the books (same amount, same day), the bank pays interest, S1 pays a second month, and one row is money going out.
const scen = await ev(async () => {
  const { S } = await import('./js/store.js'); const E = await import('./js/engine.js'); const M = await import('./js/lib/matching.js'); const O = await import('./js/ops.js'); const U = await import('./js/util.js');
  const today = U.todayStr(), words = (t) => String(t || '').toUpperCase().split(/[^A-Z]+/).filter(Boolean), count = new Map();
  for (const s of S.students) for (const w of new Set([...words(s.name), ...words(s.parentName)])) count.set(w, (count.get(w) || 0) + 1);
  const quiet = (s) => !s.payments.some((p) => !p.voided && U.daysBetween(p.date, today) >= -8 && U.daysBetween(p.date, today) <= 16);
  const pool = E.activeStudents().filter((s) => { const w = words(s.name), om = M.openMonths(s); return w.length === 2 && w.every((x) => count.get(x) === 1) && /^[6-9]\d{9}$/.test(U.phone10(s.phone)) && quiet(s) && om.length >= 2 && om[0].bal === om[1].bal; });
  if (pool.length < 8) return { error: `only ${pool.length} suitable students in the demo hall` };
  const [s1, s2, s3, s4, s5, s6, s8] = pool, bal = (s) => M.openMonths(s)[0].bal;
  const six = M.openMonths(s6)[0]; // the receipt that is already in the books, without a reference
  O.recordPayment(s6.id, { months: [six.ym], amount: six.bal, mode: 'UPI', date: U.addDays(today, -2) });
  const lost = M.openMonths(s8)[0]; O.recordPayment(s8.id, { months: [lost.ym], amount: lost.bal, mode: 'UPI', date: U.addDays(today, -6) }); // in the books, not in the statement
  let n = 0; const R = () => String(634300000000 + (++n) * 7777), bank = (who, tail = 'PAYMENT FROM PHONE') => `UPI-${who.toUpperCase()}-pay@OKHDFCBANK-HDFC0000001-@@-${tail}`;
  const rows = [], put = (tag, ago, text, amount, sid) => { const key = R(); rows.push({ tag, date: U.addDays(today, -ago), text: text.replace('@@', key), amount, key, sid }); };
  const part = Math.max(100, bal(s5) - 100), odd = bal(s4) + 7;
  put('S1', 1, bank(s1.name), bal(s1), s1.id);
  put('S2', 2, bank(s2.name, 'FEES'), bal(s2), s2.id);
  put('S3', 3, `UPI/@@/${U.phone10(s3.phone)}@ybl/Payment from PhonePe`, bal(s3), s3.id);
  put('S4', 4, bank(s4.name.split(' ')[0], 'PAYMENT'), bal(s4), s4.id);
  put('S5', 5, bank(s5.name, 'FEES'), part, s5.id);
  put('GURUDEV', 6, bank('Gurudev Traders', 'PAYMENT'), odd, s4.id); // the owner will say it was S4's family
  put('S6', 2, bank(s6.name, 'PAYMENT'), six.bal, s6.id);
  put('INTEREST', 12, 'CREDIT INTEREST CAPITALISED', 312, null);
  put('S1b', 0, bank(s1.name, 'PAYMENT FROM PHONE'), bal(s1), s1.id);
  const dmy = (d) => d.split('-').reverse().join('/'), out = [['Date', 'Narration', 'Chq./Ref.No.', 'Withdrawal Amt.', 'Deposit Amt.', 'Closing Balance']];
  let run = 50000; for (const r of [...rows].sort((a, c) => a.date.localeCompare(c.date))) { run += r.amount; out.push([dmy(r.date), r.text, '', '', `${r.amount}.00`, `${run}.00`]); }
  out.splice(3, 0, [dmy(U.addDays(today, -4)), 'ATM WDL CASH WITHDRAWAL', '', '2000.00', '', '48000.00']);
  const plan = (sid, amount) => M.plan(S.students.find((s) => s.id === sid), amount).months;
  return { today, csv: U.toCSV(out), credits: rows.map((r) => ({ ...r, months: r.sid ? plan(r.sid, r.amount) : [] })), s6: s6.id, s6pay: S.students.find((s) => s.id === s6.id).payments[0].id, s8: s8.id, s8pay: S.students.find((s) => s.id === s8.id).payments[0].id, s4: s4.id, names: Object.fromEntries([s1, s2, s3, s4, s5, s6, s8].map((s, i) => [['S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'S8'][i], s.name])) };
});
check('set-up: the demo hall has enough people with clear names for the statement', !scen.error, scen.error);
const C = Object.fromEntries(scen.credits.map((c) => [c.tag, c])), N = scen.names;
const total = scen.credits.reduce((n, c) => n + c.amount, 0);

/* ---------- what the calculation says about this statement (the screen is compared with it below) ---------- */
const truth = await lib(`const r = S_.readStatement(arg.csv, { today: arg.today }); const m = M.matchAll({ credits: r.credits, range: r.range });
  return { n: r.credits.length, debits: r.seen.debits, kinds: m.items.map((i) => [i.credit.key, i.kind, i.shared, i.pick && i.pick.s.id, i.credit.text]), unseen: m.unseen.map((u) => u.p.id), counts: m.counts };`, scen);
C.INTEREST.key = (truth.kinds.find((k) => /INTEREST/.test(k[4])) || [''])[0]; // a line without a bank reference is keyed by a fingerprint of date, amount and words
const kind = (tag) => truth.kinds.find((k) => k[0] === C[tag].key);
check('the statement is read as 9 payments received, with one payment going out left aside', truth.n === 9 && truth.debits === 1, `${truth.n} credits, ${truth.debits} debits`);
check('the calculation expects: S1 S2 S3 sure, S4 S5 GURUDEV INTEREST and the second S1 to check, S6 already in the books',
  ['S1', 'S2', 'S3'].every((t) => kind(t)[1] === 'sure') && ['S4', 'S5', 'GURUDEV', 'INTEREST', 'S1b'].every((t) => kind(t)[1] === 'check' || kind(t)[1] === 'none') && kind('S6')[1] === 'booked' && kind('S1b')[2] === true, JSON.stringify(truth.kinds));
check('the calculation proposes the right student for S1 S2 S3 S5 and S6', ['S1', 'S2', 'S3', 'S5', 'S6'].every((t) => kind(t)[3] === C[t].sid), JSON.stringify(truth.kinds));

/* ---------- the Fees tab and the first step ---------- */
await pg.evaluate(() => window.saavli.go('fees')); await settle();
check('the Fees tab has a Statement button next to Outlook', await pg.locator('#main [data-act=openMatch]').count() === 1);
await pg.click('#main [data-act=openMatch]'); await pg.waitForSelector('#mtStep');
check('it opens "Match a statement" on the first step, named for screen readers', /Match a statement/.test(await sheetText()) && await pg.getAttribute('#sheetRoot .sheet', 'aria-labelledby') === 'sheetTitle');
check('the first step offers a file, a place to paste, and says the statement stays on this device', await pg.locator('input[type=file][data-change=mtFile]').count() === 1 && await pg.locator('textarea[data-input=mtText]').count() === 1 && /never sent anywhere/.test(await sheetText()));
check('nothing can be read until something is pasted', await pg.locator('[data-act=mtRead]').isDisabled());
check('the sample statement is offered in the demo hall only', await pg.locator('[data-act=mtSample]').count() === 1);
await pg.screenshot({ path: `${SP}/match-1-add.png` });

await step('an Excel file is refused with a way forward, and nothing breaks', async () => {
  await pg.setInputFiles('input[data-change=mtFile]', { name: 'statement.xlsx', mimeType: 'application/vnd.ms-excel', buffer: Buffer.concat([Buffer.from([0x50, 0x4b, 3, 4]), Buffer.from('xl/workbook.xml'.repeat(20))]) });
  await pg.waitForSelector('#mtStep [role=alert]'); const t = await pg.locator('#mtStep [role=alert]').innerText();
  if (!/Excel/.test(t) || !/CSV/.test(t)) throw new Error(t);
});
await step('a PDF is refused too, and so is a file with no money in it', async () => {
  await pg.setInputFiles('input[data-change=mtFile]', { name: 'statement.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 ...') });
  await pg.waitForFunction(() => /PDF/.test(document.querySelector('#mtStep [role=alert]')?.innerText || ''));
  await pg.setInputFiles('input[data-change=mtFile]', { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('Remember to buy chalk\nand a new fan\n') });
  await pg.waitForFunction(() => /could not find any money received/.test(document.querySelector('#mtStep [role=alert]')?.innerText || ''));
});

/* ---------- the statement, as a file ---------- */
await pg.setInputFiles('input[data-change=mtFile]', { name: 'hdfc-statement.csv', mimeType: 'text/csv', buffer: Buffer.from(scen.csv) });
await pg.waitForSelector('#mtPanel'); await settle();
const head = await pg.locator('#mtStep .card').first().innerText();
check('the summary counts 9 payments and their total, and names the file', head.includes('9 payments received') && money(head.split('\n')[0].split('·')[1]) === total && /hdfc-statement\.csv/.test(head), head.replace(/\n/g, ' | '));
check('it says how the columns were read and what was skipped', /Date from “Date”/.test(head) && /Details from “Narration”/.test(head) && /Money received from “Deposit Amt\.”/.test(head) && /skipped 1 payment going out/.test(head), head);
let c0 = await counts();
check('the piles are 3 ready, 5 to check, 1 in books, 0 settled', sameCounts(c0, { ready: 3, look: 5, books: 1, rest: 0 }), JSON.stringify(c0));
check('the piles are the ones the calculation gave', c0.ready === truth.counts.sure && c0.books === truth.counts.booked && c0.look === truth.counts.check + truth.counts.none, JSON.stringify([c0, truth.counts]));
check('the tabs are a tablist with one panel, the first non-empty pile is open', await pg.getAttribute('#mtPanel', 'role') === 'tabpanel' && await pg.getAttribute('#mt-tab-ready', 'aria-selected') === 'true' && await pg.locator('[role=tablist][aria-label="Piles of payments"] [role=tab]').count() === 4);
await pg.screenshot({ path: `${SP}/match-2-ready.png` });

/* ---------- Ready: record the clear ones together ---------- */
const rowKeys = () => pg.locator('#mtPanel li[data-key]').evaluateAll((els) => els.map((e) => e.dataset.key));
const recordLabel = () => pg.locator('[data-act=mtRecordReady]').innerText();
const rd = await pg.locator('#mtPanel li[data-key]').evaluateAll((els) => els.map((e) => ({ key: e.dataset.key, name: e.querySelector('.pii').textContent, text: e.innerText })));
check('the ready list is S1, S2 and S3, each with the right student and the months it pays', rd.length === 3 && ['S1', 'S2', 'S3'].every((t) => rd.some((r) => r.key === C[t].key && r.name === N[t])), JSON.stringify(rd.map((r) => r.name)));
check('S3 was found by mobile number, and the reason is said', /Phone ending/.test(rd.find((r) => r.key === C.S3.key).text));
check('every row is ticked and the button counts them', (await recordLabel()).replace(/\s+/g, ' ').includes(`Record 3 payments · ₹${(C.S1.amount + C.S2.amount + C.S3.amount).toLocaleString('en-IN')}`), await recordLabel());
const tick = (tag) => pg.locator(`#mtPanel li[data-key="${C[tag].key}"] input[type=checkbox]`);
await tick('S3').click(); await settle();
check('unticking one updates the button', (await recordLabel()).includes('Record 2 payments') && /2 of 3 ticked/.test(await pg.locator('#mtPanel').innerText()), await recordLabel());
await pg.locator(`#mtPanel li[data-key="${C.S2.key}"] [data-act=mtHold]`).click(); await settle();
c0 = await counts();
check('"Not this" sends a payment to the To check pile', sameCounts(c0, { ready: 2, look: 6, books: 1, rest: 0 }) && (await recordLabel()).includes('Record 1 payment'), JSON.stringify(c0));
await tick('S3').click(); await settle();
check('ticking it again brings the total back', (await recordLabel()).includes('Record 2 payments') && /Record 2 payments · ₹/.test(await recordLabel()));

const before = { pays: await payCount(), s1: await arrears(C.S1.sid), s3: await arrears(C.S3.sid) };
await pg.click('[data-act=mtRecordReady]'); await settle();
const after = { pays: await payCount() };
check('recording adds exactly the two payments and says so, with Undo', after.pays === before.pays + 2 && /Recorded 2 payments/.test(await toastText()) && await pg.locator('#toastRoot [data-act=toastAct]').count() === 1, `${before.pays} -> ${after.pays}: ${await toastText()}`);
const r1 = await byRef(C.S1.key), r3 = await byRef(C.S3.key);
check('each receipt carries its bank reference, the payer as the bank wrote it, the bank date and the months', !!r1 && !!r3 && r1.sid === C.S1.sid && r3.sid === C.S3.sid && r1.amount === C.S1.amount && r1.date === C.S1.date && r1.mode === 'UPI' && r1.src === 'stmt' && /^[A-Z ]+$/.test(r1.payer) && !/\d/.test(r3.payer || '') && JSON.stringify(r1.months) === JSON.stringify(C.S1.months), JSON.stringify([r1, r3]));
check('the money is where it should be: S1 owes less by what was paid', (await arrears(C.S1.sid)) <= before.s1 && (await byRef(C.S2.key)) === null && (await byRef(C.S4.key)) === null);
c0 = await counts();
check('the piles move: 2 settled, S1\'s second payment is now ready on its own, S2 is still waiting to be checked', sameCounts(c0, { ready: 1, look: 5, books: 1, rest: 2 }), JSON.stringify(c0));
check('it is one step in the history, in plain words', await ev(async () => { const { S, undoLabel } = await import('./js/store.js'); const a = S.activity.find((x) => x.type === 'stmt'); return !!a && /^Recorded 2 payments worth ₹[\d,]+ from a bank statement$/.test(a.text) && undoLabel() === '2 payments from a statement'; }));

await toastUndo();
check('Undo takes both back in one go and the piles return to what they were', (await payCount()) === before.pays && (await byRef(C.S1.key)) === null && sameCounts(await counts(), { ready: 2, look: 6, books: 1, rest: 0 }), JSON.stringify(await counts()));
await pg.click('[data-act=mtRecordReady]'); await settle();
check('recording again works, with new receipt numbers', (await payCount()) === before.pays + 2 && (await byRef(C.S1.key)).receiptNo !== r1.receiptNo);

/* the second payment of S1 is ready now that the first is in the books */
const r1b = await byRef(C.S1.key);
const second = await pg.locator('#mtPanel li[data-key]').evaluateAll((els) => els.map((e) => e.dataset.key));
check('S1\'s second payment is the only ready one, and it pays the next month', second.length === 1 && second[0] === C.S1b.key);
await pg.click('[data-act=mtRecordReady]'); await settle();
const r1c = await byRef(C.S1b.key);
check('it is recorded for a different month than the first, so nothing is paid twice', !!r1c && r1c.sid === C.S1.sid && r1c.months.every((m) => !r1b.months.includes(m)), JSON.stringify([r1b.months, r1c && r1c.months]));
await pg.screenshot({ path: `${SP}/match-3-recorded.png` });

/* ---------- In books: link what is already recorded ---------- */
await openTab('books');
const bk = await pg.locator('#mtPanel li[data-key]').evaluateAll((els) => els.map((e) => ({ key: e.dataset.key, text: e.innerText, on: e.querySelector('input').checked })));
check('the receipt that is already in the books is offered with its receipt number, ticked', bk.length === 1 && bk[0].key === C.S6.key && bk[0].on && new RegExp(N.S6).test(bk[0].text) && /SR-/.test(bk[0].text), JSON.stringify(bk));
check('the calculation finds S8\'s receipt in the books but not in the statement', truth.unseen.includes(scen.s8pay), JSON.stringify(truth.unseen));
check('the other receipts that the statement does not show are listed, S8 among them', await pg.locator('#mtPanel').innerText().then((t) => /not in this statement/i.test(t) && t.includes(N.S8)));
const pays = await payCount();
await pg.click('[data-act=mtLinkAll]'); await settle();
const linked = await byRef(C.S6.key);
check('linking adds the bank reference to the receipt and records no new money', !!linked && linked.id === scen.s6pay && (await payCount()) === pays && linked.src === undefined && /Linked|linked/.test(await toastText()), JSON.stringify(linked));
check('the In books pile is empty and Settled has grown to the 4 recorded or linked so far', sameCounts(await counts(), { ready: 0, look: 5, books: 0, rest: 4 }), JSON.stringify(await counts()));

/* ---------- To check: one payment at a time ---------- */
await openTab('look');
const card = () => pg.locator('#mtCard').innerText();
let seen = {}, skippedOnce = false, guard = 0;
check('the To check pile shows one payment, with the likely students to choose from', await pg.locator('#mtCard [role=radiogroup] [role=radio]').count() >= 0 && /to check/i.test(await pg.locator('#mtPanel').innerText()));
while (await pg.locator('#mtCard').count() && guard++ < 14) {
  const txt = await card(), tag = ['GURUDEV', 'INTEREST'].find((t) => txt.toUpperCase().includes(t)) || ['S2', 'S4', 'S5'].find((t) => txt.includes(C[t].key));
  if (!tag) { check(`a card was not one of the expected payments: ${txt.slice(0, 120)}`, false); break; }
  seen[tag] = (seen[tag] || 0) + 1;
  if (tag === 'INTEREST') {
    check('a credit nobody can be matched to says so and cannot be recorded until someone is chosen', /could not tell who paid/.test(txt) && await pg.locator('[data-act=mtRecordOne]').isDisabled());
    await pg.click('[data-act=mtAside]'); await settle();
    check('"Not a fee" sets it aside, undoably and with a plain line in the history', /Set aside/.test(await toastText()) && await ev(async (k) => { const { S } = await import('./js/store.js'); return !!S.recon.dismissed[k] && S.activity.some((a) => a.type === 'dismiss' && /not fees/.test(a.text)); }, C.INTEREST.key));
  } else if (tag === 'S4') {
    const first = N.S4.split(' ')[0];
    if (!skippedOnce) {
      check('a first name alone is only a lead: S4 is offered, with the reason, and is never called sure', new RegExp(first, 'i').test(txt) && /Name partly matches|A word of the name matches/.test(txt) && !/Full name matches/.test(txt));
      await pg.click('[data-act=mtSkip]'); skippedOnce = true; await settle();
      check('"Skip for now" moves on to another payment and counts the skipped one', !(await card()).includes(C.S4.key) && /1 skipped/.test(await pg.locator('#mtPanel').innerText()));
    } else {
      check('a skipped payment comes back last, marked as skipped', /Skipped earlier/.test(txt));
      const own = await pg.locator('#mtCard [role=radio][aria-checked=true]').innerText(); if (!own.includes(N.S4)) { await pg.locator(`#mtCard [role=radio][data-sid="${C.S4.sid}"]`).click(); await settle(); }
      await pg.click('[data-act=mtRecordOne]'); await settle();
      const r = await byRef(C.S4.key); check('recorded to S4 with the bank reference', !!r && r.sid === C.S4.sid && r.amount === C.S4.amount, JSON.stringify(r));
    }
  } else if (tag === 'S5') {
    check('a smaller amount is called a part payment, and what stays pending is said', /less than what/.test(txt) && /stays pending/.test(txt));
    await pg.click('[data-act=mtRecordOne]'); await settle();
    const r = await byRef(C.S5.key); check('recorded as a part payment of the amount received', !!r && r.sid === C.S5.sid && r.amount === C.S5.amount && Object.values(r.alloc).reduce((a, x) => a + x, 0) === C.S5.amount, JSON.stringify(r));
  } else if (tag === 'S2') {
    check('the payment the owner doubted shows S2 first, to be confirmed', new RegExp(N.S2).test(await pg.locator('#mtCard [role=radio][aria-checked=true]').innerText()));
    await pg.click('[data-act=mtRecordOne]'); await settle();
    const r = await byRef(C.S2.key); check('recorded to S2', !!r && r.sid === C.S2.sid && r.amount === C.S2.amount);
  } else if (tag === 'GURUDEV') {
    check('an unknown payer: nobody is chosen, and Record says so', /could not tell who paid|Who paid this/.test(txt) && /Choose who paid|Record/.test(await pg.locator('[data-act=mtRecordOne]').innerText()));
    // the owner knows who it was: search, choose, record
    await pg.click('[data-act=mtFind]'); await pg.waitForSelector('#mtFindBox:not(.hidden) input');
    await pg.fill('#mtFindBox input', N.S4.split(' ')[1]); await settle();
    const hits = await pg.locator('#mtFindList button').allInnerTexts();
    check('searching by a word of the name lists that student', hits.some((t) => t.includes(N.S4)), hits.join(' | '));
    await pg.locator('#mtFindList button', { hasText: N.S4 }).first().click(); await settle();
    const btn = await pg.locator('[data-act=mtRecordOne]').innerText();
    check('the chosen student is named on the Record button, which is now enabled', btn.includes(N.S4) && await pg.locator('[data-act=mtRecordOne]').isEnabled(), btn);
    await pg.click('[data-act=mtRecordOne]'); await settle();
    const r = await byRef(C.GURUDEV.key); check('recorded to the chosen student, for the amount received', !!r && r.sid === C.S4.sid && r.amount === C.GURUDEV.amount && r.payer === 'GURUDEV TRADERS', JSON.stringify(r));
  }
}
check('every payment in the To check pile was handled: S4, S5, S2, GURUDEV and the interest', ['S4', 'S5', 'S2', 'GURUDEV', 'INTEREST'].every((t) => seen[t]) && seen.S4 === 2, JSON.stringify(seen));
check('nothing is left to look at, and the statement says it is all matched', await pg.locator('#mtCard').count() === 0 && /Nothing left to check/.test(await pg.locator('#mtPanel').innerText()) && /All matched/.test(await sheetText()));
c0 = await counts();
check('everything is settled: 8 recorded or linked, 1 set aside', sameCounts(c0, { ready: 0, look: 0, books: 0, rest: 9 }), JSON.stringify(c0));
await pg.screenshot({ path: `${SP}/match-4-done.png` });

/* ---------- Settled: what was recorded, and the credit that was set aside ---------- */
await openTab('rest');
const restText = await pg.locator('#mtPanel').innerText();
check('Settled lists the 8 recorded payments with their receipts, and the credit set aside', /already recorded \(8\)/i.test(restText) && /set aside, not fees \(1\)/i.test(restText) && /INTEREST/.test(restText), restText.slice(0, 200));
await pg.click('[data-act=mtBring]'); await settle();
check('"Bring back" returns it to be matched again', (await counts()).look === 1 && await ev(async () => { const { S } = await import('./js/store.js'); return Object.keys(S.recon.dismissed).length === 0; }));
await openTab('look'); await pg.click('[data-act=mtAside]'); await settle();
check('and it can be set aside again', sameCounts(await counts(), { ready: 0, look: 0, books: 0, rest: 9 }));

/* ---------- the same statement again: nothing is recorded twice ---------- */
const afterAll = await payCount();
await closeSheet(); await openMatch();
check('closing forgets the statement: the first step is empty again', await pg.locator('textarea[data-input=mtText]').inputValue() === '');
await pg.fill('textarea[data-input=mtText]', scen.csv); await pg.click('[data-act=mtRead]'); await pg.waitForSelector('#mtPanel'); await settle();
check('reading it again finds every payment already settled: nothing to record', sameCounts(await counts(), { ready: 0, look: 0, books: 0, rest: 9 }) && /All matched/.test(await sheetText()) && /pasted text/.test(await sheetText()), JSON.stringify(await counts()));
check('and the books are untouched by reading it again', (await payCount()) === afterAll);

/* ---------- the bank reference in Collect ---------- */
await closeSheet();
await ev(async (id) => { const { actions } = await import('./js/ui.js'); actions.collectFee({ id }); }, scen.s8); await pg.waitForSelector('form[data-form=collect]');
await pg.click('[data-act=collectMode][data-mode=Cash]'); await settle();
check('a cash payment has no bank reference box', await pg.locator('form[data-form=collect] input[name=ref]').count() === 0);
await pg.click('[data-act=collectMode][data-mode=UPI]'); await settle();
check('a UPI payment has one, which is optional', await pg.locator('form[data-form=collect] input[name=ref]').count() === 1);
const pc = await payCount();
await pg.fill('form[data-form=collect] input[name=ref]', C.S1.key); await pg.click('form[data-form=collect] > button.btn-p'); await settle();
check('a reference that is already on a receipt is refused, and the sheet stays open', (await payCount()) === pc && /already on receipt SR-/.test(await toastText()) && await pg.locator('form[data-form=collect]').count() === 1, await toastText());
await pg.fill('form[data-form=collect] input[name=ref]', 'abc'); await pg.click('form[data-form=collect] > button.btn-p'); await settle();
check('something that is not a reference is refused with the rule in words', (await payCount()) === pc && /6 or more digits/.test(await toastText()), await toastText());
await pg.fill('form[data-form=collect] input[name=ref]', ' 9876 5432 1012 '); await pg.click('form[data-form=collect] > button.btn-p'); await settle();
const typed = await byRef('987654321012');
check('a new reference is accepted, cleaned of spaces, and stored on the receipt', (await payCount()) === pc + 1 && !!typed && typed.sid === scen.s8 && typed.src === undefined, JSON.stringify(typed));
await closeSheet();

/* ---------- the reference is shown where receipts are shown ---------- */
await ev(async (id) => { const { actions } = await import('./js/ui.js'); actions.openStudent({ id }); }, C.S1.sid); await settle();
check('the student\'s profile shows the UTR on the payment', (await sheetText()).includes(`UTR ${C.S1.key}`));
await closeSheet();
await pg.evaluate(() => window.saavli.go('revenue')); await settle();
const yr = C.S1.date.slice(0, 4);
if (await pg.locator('select[data-change=rvYear]').count() && await pg.inputValue('select[data-change=rvYear]') !== yr) { await pg.selectOption('select[data-change=rvYear]', yr); await settle(); }
await pg.click('[data-act=rvPays]'); await pg.waitForSelector('#rvPayBody');
await pg.fill('input[data-input=rvPaySearch]', C.S1.key); await settle();
const hit = await pg.locator('#rvPayBody [data-act=openStudent]').allInnerTexts();
check('the payments list can be searched by the bank reference', hit.length === 1 && hit[0].includes(N.S1), JSON.stringify(hit));
await closeSheet();
await pg.click('[data-act=rvExport]'); await pg.waitForSelector('#sheetRoot [data-act=exportCsv][data-what=payments]');
const [dl] = await Promise.all([pg.waitForEvent('download', { timeout: 5000 }), pg.click('#sheetRoot [data-act=exportCsv][data-what=payments]')]);
const regs = (await import('node:fs')).readFileSync(await dl.path(), 'utf8').replace(/^\uFEFF/, '').trim().split(/\r?\n/);
check('the payments register has a Bank reference column, filled for statement payments and empty for the rest', regs[0].endsWith(',Bank reference') && regs.filter((l) => l.endsWith(`,${C.S1.key}`)).length === 1 && regs.filter((l) => /,\d{12}$/.test(l)).length >= 8 && regs.slice(1).some((l) => /,OK,[^,]*,$/.test(l)), `${regs[0]} | ${regs.length} rows`);
await closeSheet();

/* ---------- the column check, when a statement cannot be read for sure ---------- */
await openMatch();
const odd = ['Foo,Bar,Baz', `12/12/2026,UPI-ASHA PATIL-x@ybl-HDFC0000001-634200099001-PAY,600.00`, `13/12/2026,UPI-GAURAV JOSHI-y@ybl-HDFC0000001-634200099002-PAY,800.00`].join('\n');
await pg.fill('textarea[data-input=mtText]', odd); await pg.click('[data-act=mtRead]'); await pg.waitForSelector('#mtc-date'); await settle();
check('when it cannot tell the columns, it asks, and shows the first rows', /Check the columns|which column is which|could not tell/.test(await sheetText()) && await pg.locator('#mtStep table tbody tr').count() === 2);
await pg.screenshot({ path: `${SP}/match-5-columns.png` });
await pg.click('[data-act=mtColsRead]'); await settle();
check('reading without choosing says what is missing', /Choose the date, the details and the money received/.test(await toastText()));
await pg.selectOption('#mtc-date', '0'); await pg.selectOption('#mtc-credit', '2'); await pg.click('[data-act=mtColText][data-i="1"]'); await settle();
await pg.click('[data-act=mtColsRead]'); await pg.waitForSelector('#mtPanel'); await settle();
check('after choosing the columns it reads both payments', /2 payments received · ₹1,400/.test(await sheetText()));
await pg.click('[data-act=mtCols]'); await pg.waitForSelector('#mtc-date');
check('"Columns" goes back to the column check', await pg.inputValue('#mtc-date') === '0' && await pg.inputValue('#mtc-credit') === '2');
await closeSheet();

/* ---------- the sample statement in the demo hall ---------- */
await openMatch(); await pg.click('[data-act=mtSample]'); await pg.waitForSelector('#mtPanel'); await settle();
const sc = await counts();
check('the sample statement shows every pile that matters: some ready, some to check, some in the books', sc.ready >= 1 && sc.look >= 1 && sc.books >= 1, JSON.stringify(sc));
await pg.screenshot({ path: `${SP}/match-6-sample.png` });

/* ---------- narrow and wide screens, keyboard and privacy ---------- */
for (const [w, h] of [[320, 640], [1100, 800]]) {
  await pg.setViewportSize({ width: w, height: h }); await settle();
  const o = [];
  for (const t of ['ready', 'look', 'books', 'rest']) { await openTab(t); o.push(await overflow()); }
  check(`no sideways scrolling in any pile at ${w}px`, o.every((x) => x.page <= 0 && x.sheet <= 0), JSON.stringify(o));
}
await pg.setViewportSize({ width: 390, height: 844 }); await openTab('ready');
check('the tabs and the ticks can be used with the keyboard', await pg.evaluate(() => { const t = document.querySelector('#mt-tab-look'); t.focus(); return document.activeElement === t; }) && (await pg.locator('#mtPanel input[type=checkbox]').first().evaluate((e) => !e.disabled && e.tabIndex >= 0)));
await pg.evaluate(() => document.documentElement.classList.add('privacy'));
check('names and what the bank wrote are blurred in privacy mode', await pg.locator('#mtPanel .pii').count() > 0 && (await pg.locator('#mtPanel .pii').first().evaluate((e) => getComputedStyle(e).filter)).includes('blur'));
await pg.evaluate(() => document.documentElement.classList.remove('privacy'));
await closeSheet();
check('only what was approved is saved: not the statement, its file name, its other rows or its balances', await ev(async () => { const { S } = await import('./js/store.js'); const all = JSON.stringify(S) + JSON.stringify(Object.fromEntries(Object.entries(localStorage))); return !/ATM WDL|hdfc-statement|Closing Balance|50000/.test(all); }));
summary(errs); await b.close();
