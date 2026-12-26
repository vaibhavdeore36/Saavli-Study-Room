// Speed budget: a hall 13 times the demo (650 students, 325 seats) must still render every screen quickly.
// The budget is generous for slow CI machines; a normal laptop needs about 100 ms per screen.
import { launch, URL_, check, summary } from './lib.mjs';
const BUDGET_MS = 400;
const { b, pg, errs } = await launch({ w: 390, h: 844 });
await pg.goto(URL_, { waitUntil: 'networkidle' });
const run = async (total) => pg.evaluate(async (N) => {
  const { buildDemo } = await import('./js/demo.js'); const { replaceState, S } = await import('./js/store.js'); const E = await import('./js/engine.js'); const { actions } = await import('./js/ui.js');
  const st = buildDemo();
  if (N) { const base = st.students.slice(), seats = Math.ceil(N / 2), out = [];
    for (let i = 0; i < N; i++) { const o = base[i % base.length], c = JSON.parse(JSON.stringify(o)); c.id = `stu_x${i}`; c.name = `${o.name.split(' ')[0]} ${i + 1}`;
      if (c.status !== 'LEFT') c.slots = [{ seat: Math.floor(i / 2) + 1, start: i % 2 ? 6 : 14, end: i % 2 ? 14 : 23 }];
      c.payments.forEach((p, j) => { p.id = `pay_x${i}_${j}`; p.receiptNo = `X${i}-${j}`; }); out.push(c); }
    st.students = out; st.settings.totalSeats = seats; }
  const t = {}, time = async (k, fn) => { const t0 = performance.now(); try { await fn(); } catch (e) { t[k] = 'ERR ' + e.message.slice(0, 60); return; } await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); t[k] = Math.round(performance.now() - t0); };
  await time('load state', () => replaceState(st));
  await time('fee summaries (cold)', () => { E.activeStudents().forEach((s) => E.feeSummary(s)); });
  for (const tab of ['today', 'seats', 'students', 'fees', 'revenue', 'calendar']) await time(tab, () => window.saavli.go(tab));
  for (const [k, tab] of [['money outlook: overdue', 'overdue'], ['money outlook: collection', 'collection'], ['money outlook: next month', 'next']]) await time(k, () => actions.openOutlook({ tab }));
  // a 600-payment statement (about a year of a busy hall) against all 650 students: read, matched and shown
  const { toCSV, todayStr, addDays } = await import('./js/util.js'), names = S.students.map((s) => s.name.toUpperCase()), today = todayStr(), rows = [['Date', 'Narration', 'Chq./Ref.No.', 'Withdrawal Amt.', 'Deposit Amt.', 'Closing Balance']];
  for (let i = 0; i < 600; i++) rows.push([addDays(today, -(i % 60)).split('-').reverse().join('/'), `UPI-${names[(i * 7) % names.length]}-x@OKHDFCBANK-HDFC0000001-${634000000000 + i * 13}-PAYMENT FROM PHONE`, '', '', `${500 + (i % 7) * 100}.00`, '99999.00']);
  await time('match a statement: 600 payments read, matched, shown', () => { actions.openMatch(); const ta = document.querySelector('textarea[data-input=mtText]'); ta.value = toCSV(rows); ta.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('[data-act=mtRead]').click(); });
  await time('match a statement: to check pile', () => actions.mtTab({ tab: 'look' }));
  // the price lab on the same hall: opening it (the ladder, the what-if, the records block), a percent change, a cut, and the break-even tab with a cost typed
  await time('price lab: open', () => actions.openLab({}));
  await time('price lab: a percent change', () => actions.labKind({ k: 'percent' }));
  await time('price lab: a cut', () => actions.labDir({ d: 'down' }));
  await time('price lab: break-even with a cost typed', () => { actions.labTab({ tab: 'even' }); const i = document.querySelector('#labCost'); i.value = '90000'; i.dispatchEvent(new Event('input', { bubbles: true })); });
  await time('fees list view', () => actions.feeView({ v: 'list' })); await time('seats timeline', () => { window.saavli.go('seats'); actions.seatMode({ m: 'timeline' }); });
  await time('palette search', () => { actions.palette(); const i = document.querySelector('#sheetRoot input, #dialogRoot input'); if (i) { i.value = 'a'; i.dispatchEvent(new Event('input', { bubbles: true })); } });
  const json = JSON.stringify(S); const t0 = performance.now(); JSON.stringify(S); t['serialize ms'] = Math.round(performance.now() - t0);
  // a write: recording a payment includes the change journal (diff against the previous state, hash chain)
  try {
    const ops = await import('./js/ops.js'); const { ledger } = await import('./js/store.js'); ledger.rebase(S);
    const sid = S.students.find((x) => x.status === 'ACTIVE').id, day = new Date().toLocaleDateString('en-CA'), ms = [];
    for (let i = 0; i < 9; i++) { const a = performance.now(); ops.recordPayment(sid, { months: ['2027-01'], amount: 100 + i, mode: 'Cash', date: day }); ms.push(performance.now() - a); }
    ms.sort((x, y) => x - y); t['payment ms'] = Math.round(ms[4]); t['journal entries'] = ledger.pending.length;
  } catch (e) { t['payment ms'] = 'ERR ' + String(e.message).slice(0, 60); }
  // a rise of Rs 100 for every student at once (the price lab's "Change fees"): one write, one journal entry, and one Undo that puts every fee schedule back
  try {
    const ops = await import('./js/ops.js'), P = await import('./js/lib/pricing.js'), { undoHandle } = await import('./js/store.js'), { doUndo } = await import('./js/ui.js'), { curYm } = await import('./js/util.js');
    const plan = P.plan({ change: { kind: 'amount', value: 100 }, rungs: P.ladder().rungs.map((r) => r.fee), from: curYm() }), before = JSON.stringify(S.students.map((s) => s.feePlan));
    const a = performance.now(); ops.applyFeeChange(plan.items.map((i) => ({ sid: i.sid, fee: i.to, from: i.from })), { text: 'perf' }); t['fee change ms'] = Math.round(performance.now() - a);
    t['fee change students'] = plan.items.length; const h = undoHandle(); doUndo(h);
    t['fee change undone'] = JSON.stringify(S.students.map((s) => s.feePlan)) === before ? 1 : 0;
  } catch (e) { t['fee change ms'] = 'ERR ' + String(e.message).slice(0, 60); }
  // a receipt as a PDF: the picture drawn twice as sharp, packed, with the words laid over it (the newest receipt of one student; the first run loads the font)
  try {
    const R = await import('./js/views/receipt.js'), st = S.students.find((x) => x.status === 'ACTIVE'), pay = st.payments.filter((x) => !x.voided).at(-1);
    await R.receiptPdf(st, pay); const ms = []; let bytes = 0;
    for (let i = 0; i < 3; i++) { const a = performance.now(); const pdf = await R.receiptPdf(st, pay); ms.push(performance.now() - a); bytes = pdf.data.length; }
    ms.sort((x, y) => x - y); t['receipt pdf ms'] = Math.round(ms[1]); t['receipt pdf bytes'] = bytes;
  } catch (e) { t['receipt pdf ms'] = 'ERR ' + String(e.message).slice(0, 60); }
  return { students: S.students.length, seats: S.settings.totalSeats, stateMB: +(json.length / 1048576).toFixed(2), heapMB: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null, ms: t };
}, total);
for (const n of [0, 650]) {
  const r = await run(n); const label = `${r.students} students`;
  console.log(`${label} / ${r.seats} seats | state ${r.stateMB} MB | JS heap ${r.heapMB} MB`);
  for (const [k, v] of Object.entries(r.ms)) if (!['serialize ms', 'payment ms', 'journal entries', 'fee change ms', 'fee change students', 'fee change undone', 'receipt pdf ms', 'receipt pdf bytes'].includes(k)) check(`${label}: ${k} renders within ${BUDGET_MS} ms`, typeof v === 'number' && v <= BUDGET_MS, String(v));
  check(`${label}: saved state stays under 2 MB`, r.stateMB < 2, `${r.stateMB} MB`);
  check(`${label}: serializing the state takes under 60 ms`, r.ms['serialize ms'] <= 60, `${r.ms['serialize ms']} ms`);
  check(`${label}: recording a payment, journal included, takes under 80 ms (measured ${r.ms['payment ms']} ms)`, typeof r.ms['payment ms'] === 'number' && r.ms['payment ms'] <= 80, String(r.ms['payment ms']));
  check(`${label}: every payment made one journal entry`, r.ms['journal entries'] === 9, String(r.ms['journal entries']));
  check(`${label}: a fee rise for ${r.ms['fee change students']} students, journal included, takes under 400 ms (measured ${r.ms['fee change ms']} ms)`, typeof r.ms['fee change ms'] === 'number' && r.ms['fee change ms'] <= 400, String(r.ms['fee change ms']));
  check(`${label}: one Undo puts every fee schedule back after a fee rise`, r.ms['fee change undone'] === 1, String(r.ms['fee change undone']));
  check(`${label}: a receipt PDF is made in under 1500 ms (measured ${r.ms['receipt pdf ms']} ms)`, typeof r.ms['receipt pdf ms'] === 'number' && r.ms['receipt pdf ms'] <= 1500, String(r.ms['receipt pdf ms']));
  check(`${label}: and it is under 1.5 MB (${r.ms['receipt pdf bytes']} bytes)`, typeof r.ms['receipt pdf bytes'] === 'number' && r.ms['receipt pdf bytes'] < 1_500_000, String(r.ms['receipt pdf bytes']));
  await pg.evaluate(async () => { const { closeSheet } = await import('./js/ui.js'); closeSheet(); });
}
summary(errs); await b.close();
