// Security deposit: money the hall holds for a student and owes back. It is never income, it moves no fee balance, and it leaves the books only
// as a refund that was checked first. When a settlement uses some of it for unpaid fees, or keeps some for a reason, that part becomes ordinary
// payments (income, balances move) and only the rest is handed back. The usual rules hold: refusals write nothing, Undo takes a step back whole.
process.env.TZ = 'Asia/Kolkata';
import test from 'node:test';
import assert from 'node:assert/strict';
import { CHARGE_MAX, isCharge, kindInfo, chargeKinds, liveDeposits, heldOf, settleCheck, asReceipt, refundRows } from '../js/lib/charges.js';
import { S, ledger, emptyState, replaceState, commit, undo, redo, undoLabel, normalize, DEFAULT_SETTINGS } from '../js/store.js';
import * as ops from '../js/ops.js';
import { feeSummary, earnedIn, allPayments, cashFlow, usedRefs, receiptByRef, depositsHeld } from '../js/engine.js';
import { GENESIS, view } from '../js/core/journal.js';
import { copy, eq } from '../js/core/diff.js';
import { explain } from '../js/core/explain.js';
import { matchAll } from '../js/lib/matching.js';
import { curYm, ymAdd } from '../js/util.js';

const D = '2026-12-20', M0 = curYm(), M1 = ymAdd(M0, -1), M2 = ymAdd(M0, -2);

/* ---------- the pure rules ---------- */

test('what is held is the deposits taken less the settlements, never less than nothing, and a damaged list holds nothing', () => {
  const s = (deposits) => ({ deposits });
  for (const nobody of [{}, null, undefined, 5, 'x']) assert.equal(heldOf(nobody), 0, String(nobody));
  for (const bad of [null, 'x', 5, {}, [null], [7], ['in'], [{}], [{ kind: 'in' }], [{ kind: 'in', amount: 'abc' }], [{ kind: 'in', amount: '2000' }], [{ kind: 'in', amount: -50 }], [{ kind: 'in', amount: NaN }], [{ kind: 'weird', amount: 500 }]]) assert.equal(heldOf(s(bad)), 0, JSON.stringify(bad));
  assert.equal(heldOf(s([{ kind: 'in', amount: 2000 }])), 2000);
  assert.equal(heldOf(s([{ kind: 'in', amount: 1500 }, { kind: 'in', amount: 2000 }])), 3500, 'two deposits add up');
  assert.equal(heldOf(s([{ kind: 'out', amount: 2000 }, { kind: 'in', amount: 2000 }])), 0);
  assert.equal(heldOf(s([{ kind: 'out', amount: 5000 }, { kind: 'in', amount: 2000 }])), 0, 'never below zero');
  assert.equal(heldOf(s([{ kind: 'in', amount: 2000, voided: true }, { kind: 'in', amount: 500 }])), 500, 'a cancelled deposit holds nothing');
  assert.equal(heldOf(s([{ kind: 'out', amount: 2000, voided: true }, { kind: 'in', amount: 2000 }])), 2000, 'and a cancelled settlement holds it again');
  assert.equal(liveDeposits(s([{ kind: 'in', amount: 1 }, null, { kind: 'out', amount: 1, voided: true }, 'x'])).length, 1);
});

test('a settlement is checked in plain words: what pays fees, what is kept and why, and what is left to hand back', () => {
  const ok = (o) => settleCheck({ held: 2000, dues: 800, ...o });
  assert.deepEqual(ok({}), { applied: 0, kept: 0, refund: 2000, why: '' }, 'by default everything goes back');
  assert.deepEqual(ok({ apply: 800 }), { applied: 800, kept: 0, refund: 1200, why: '' });
  assert.deepEqual(ok({ apply: 300, keep: 200, why: '  Broken   key ' }), { applied: 300, kept: 200, refund: 1500, why: 'Broken key' });
  assert.deepEqual(ok({ apply: 800, keep: 1200, why: 'Notice period' }), { applied: 800, kept: 1200, refund: 0, why: 'Notice period' }, 'the whole deposit can be used up');
  assert.deepEqual(ok({ apply: '', keep: '' }), { applied: 0, kept: 0, refund: 2000, why: '' }, 'an empty box is nothing');
  assert.deepEqual(ok({ apply: 99.6 }), { applied: 100, kept: 0, refund: 1900, why: '' }, 'whole rupees');
  assert.equal(ok({ why: 'left over from before' }).why, '', 'a reason belongs to money that is kept: with none kept there is none to say');
  assert.equal(ok({ keep: 10, why: 'x'.repeat(300) }).why.length, 80, 'and it is kept short');
  assert.match(settleCheck({ held: 0, dues: 500 }).error, /no deposit to settle/);
  for (const held of [-5, NaN, undefined, null, 'abc']) assert.match(settleCheck({ held }).error, /no deposit to settle/, String(held));
  assert.match(ok({ apply: 801 }).error, /Only ₹800 of fees is unpaid/);
  assert.match(settleCheck({ held: 2000, dues: 0, apply: 1 }).error, /No fees are unpaid/);
  assert.match(ok({ apply: 800, keep: 1201, why: 'x' }).error, /more than the ₹2,000 held/);
  assert.match(ok({ keep: 100 }).error, /Say why/); assert.match(ok({ keep: 100, why: '   ' }).error, /Say why/);
  for (const v of [-1, 'abc', NaN, Infinity]) { assert.match(ok({ apply: v }).error, /zero or more/, `apply ${v}`); assert.match(ok({ keep: v, why: 'x' }).error, /zero or more/, `keep ${v}`); }
});

test('a deposit record reads like a receipt and a settlement like a voucher, and neither is a payment', () => {
  const inE = { id: 'd1', kind: 'in', date: D, amount: 2000, mode: 'UPI', ref: '634500000009', note: '', receiptNo: 'SR-00007', by: 'Vaibhav' };
  const r = asReceipt(inE);
  assert.deepEqual([r.kind, r.amount, r.mode, r.receiptNo, r.ref, r.months, r.voided], ['deposit', 2000, 'UPI', 'SR-00007', '634500000009', [], false]);
  const out = { id: 'd2', kind: 'out', date: D, amount: 2000, mode: 'Cash', receiptNo: 'SR-00008', by: 'Vaibhav', calc: { applied: 300, kept: 200, refund: 1500, why: 'Broken key' }, pids: [] };
  const v = asReceipt(out);
  assert.deepEqual([v.kind, v.amount, v.held], ['refund', 1500, 2000]);
  assert.deepEqual(refundRows(v), [['Deposit held', '₹2,000'], ['Used for unpaid fees', '₹300'], ['Kept', '₹200  ·  Broken key'], ['Handed back', '₹1,500']]);
  assert.equal(asReceipt({ ...out, calc: { applied: 2000, kept: 0, refund: 0, why: '' } }).kind, 'settled', 'nothing handed back: a statement, not a refund');
  assert.equal(asReceipt({ ...out, voided: true }).voided, true);
  for (const x of [null, undefined, 5, 'x', {}, { kind: 'payment' }]) assert.equal(asReceipt(x), null, String(x));
  for (const k of ['deposit', 'refund', 'settled']) { assert.equal(isCharge({ kind: k }), false, k); assert.ok(kindInfo({ kind: k }).title, k); }
  assert.equal(kindInfo({ kind: 'refund' }).title, 'DEPOSIT REFUND VOUCHER'); assert.equal(kindInfo({ kind: 'deposit' }).title, 'DEPOSIT RECEIPT');
  assert.equal(isCharge({ kind: 'kept' }), true, 'money kept from a deposit is income like the admission fee');
  assert.deepEqual(chargeKinds(), ['admission'], 'but only the admission fee is recorded by hand');
});

/* ---------- in the books ---------- */

const stu = (id, name, fee = 1000) => ({ id, name, phone: '', parentName: '', parentPhone: '', exam: 'UPSC', status: 'ACTIVE', slots: [{ seat: 1, start: 8, end: 12 }], monthlyFee: fee, feePlan: [{ from: M2, fee }], spells: [{ from: M2, to: null }], priorExtra: 0, legacy: [], notes: '', pinned: false, seatHistory: [], payments: [] });
function hall() { // two students who joined two months ago: three months of fee are owed, whatever the day of the month
  const st = emptyState(); st.settings = { ...DEFAULT_SETTINGS(), totalSeats: 60, feeDueDay: 5, actingAs: 'Vaibhav', admins: ['Vaibhav'] };
  st.students = [stu('s0', 'Asha Kulkarni'), stu('s1', 'Bala Rao')];
  replaceState(st); ledger.reset({ seq: 0, hash: GENESIS }, []); ledger.rebase(S); commit('load');
}
const live = (id) => S.students.find((s) => s.id === id);
const noCounter = (v) => { const c = copy(v); c.settings.receiptSeq = 0; return c; };
const entryOf = (op) => [...ledger.tail].reverse().find((e) => e.op === op);
const dep = (sid = 's0', o = {}) => ops.takeDeposit(sid, { amount: 2000, mode: 'Cash', date: D, ...o });
const settle = (sid = 's0', o = {}) => ops.settleDeposit(sid, { mode: 'Cash', date: D, ...o });
const owed = (sid = 's0') => { const f = feeSummary(live(sid)); return f.arrearsAmt + f.dueAmt; };

test('a deposit is held for the student, not earned: no payment, no balance moves, no income in any month', () => {
  hall(); const rows = JSON.stringify(feeSummary(live('s0')).rows);
  const d = dep();
  assert.deepEqual([d.kind, d.amount, d.mode, d.date, d.by], ['in', 2000, 'Cash', D, 'Vaibhav']);
  assert.deepEqual(Object.keys(d).sort(), ['amount', 'by', 'date', 'id', 'kind', 'mode', 'note', 'receiptNo']);
  assert.match(d.receiptNo, /^SR-\d{5}$/);
  assert.equal(live('s0').deposits[0], d); assert.equal(heldOf(live('s0')), 2000);
  assert.equal(live('s0').payments.length, 0); assert.equal(allPayments().length, 0, 'so Revenue, which adds up payments, never sees it');
  const after = feeSummary(live('s0')); assert.equal(JSON.stringify(after.rows), rows); assert.equal(after.totalPaid, 0);
  assert.deepEqual(depositsHeld(), { total: 2000, n: 1, leftN: 0, leftTotal: 0 });
});

test('receipts and deposit records share one number series, with no gaps', () => {
  hall(); const a = dep(), p = ops.recordPayment('s1', { months: [M0], amount: 1000, mode: 'Cash', date: D }), b = dep('s1', { amount: 500 });
  assert.deepEqual([a.receiptNo, p.receiptNo, b.receiptNo], ['SR-00001', 'SR-00002', 'SR-00003']); assert.equal(S.settings.receiptSeq, 3);
});

test('a deposit taken in cash is in the drawer but not in the day\'s collections, and a cash refund comes out of it', () => {
  hall(); dep('s0', { amount: 2000, mode: 'Cash' }); dep('s1', { amount: 1500, mode: 'UPI' });
  let cf = cashFlow(D);
  assert.deepEqual([cf.cashIn, cf.upiIn, cf.totalIn, cf.count], [0, 0, 0, 0], 'the day\'s collections are fees and charges only');
  assert.deepEqual([cf.depIn.cash, cf.depIn.upi, cf.depIn.total, cf.drawerIn, cf.drawerOut, cf.touched], [2000, 1500, 3500, 2000, 0, 2]);
  settle('s0');
  cf = cashFlow(D); assert.deepEqual([cf.depOut.cash, cf.depOut.total, cf.drawerOut], [2000, 2000, 2000]);
  settle('s1', { mode: 'UPI' });
  cf = cashFlow(D); assert.deepEqual([cf.depOut.cash, cf.depOut.other, cf.depOut.total, cf.drawerOut], [2000, 1500, 3500, 2000], 'a refund by UPI does not touch the drawer');
  assert.equal(cashFlow('2026-12-21').touched, 0, 'and other days are untouched');
});

test('a deposit can pay fees the student still owes, the oldest months first, as ordinary payments that hold no new money', () => {
  hall(); dep(); assert.equal(owed(), 3000);
  const rec = settle('s0', { apply: 1500 });
  assert.deepEqual(rec.calc, { applied: 1500, kept: 0, refund: 500, why: '' }); assert.equal(rec.amount, 2000);
  const p = live('s0').payments[0];
  assert.deepEqual([p.amount, p.mode, p.note, p.fromDeposit, p.months], [1500, 'Other', 'Paid from security deposit', rec.id, [M2, M1]]);
  assert.deepEqual(p.alloc, { [M2]: 1000, [M1]: 500 }); assert.deepEqual(rec.pids, [p.id]);
  assert.equal(owed(), 1500, 'the balance fell by what was used'); assert.equal(feeSummary(live('s0')).totalPaid, 1500);
  assert.equal(earnedIn(p, M2), 1000); assert.equal(earnedIn(p, M1), 500, 'it is fee income for the months it paid');
  assert.equal(heldOf(live('s0')), 0);
  const cf = cashFlow(D);
  assert.deepEqual([cf.cashIn, cf.otherIn, cf.totalIn, cf.count], [0, 0, 0, 0], 'no new money came in: it has been in the drawer since the deposit');
  assert.deepEqual([cf.depIn.cash, cf.depOut.cash, cf.drawerIn, cf.drawerOut], [2000, 500, 2000, 500]);
  hall(); dep(); assert.deepEqual(settle('s0', { apply: 1000 }).pids.length, 1); assert.deepEqual(live('s0').payments[0].months, [M2], 'exactly one month: just that month');
  hall(); dep(); settle('s0', { apply: 1001 }); assert.deepEqual(live('s0').payments[0].months, [M2, M1], 'one rupee more reaches the next month');
});

test('what is owed is what is still unpaid after earlier payments, and a settlement may clear it all', () => {
  hall(); ops.recordPayment('s0', { months: [M2], amount: 400, mode: 'Cash', date: D }); dep('s0', { amount: 3000 }); assert.equal(owed(), 2600);
  settle('s0', { apply: 2600 });
  assert.equal(owed(), 0); assert.deepEqual(live('s0').payments[0].alloc, { [M2]: 600, [M1]: 1000, [M0]: 1000 });
  assert.equal(feeSummary(live('s0')).status === 'PAID' || feeSummary(live('s0')).status === 'ADVANCE', true);
});

test('part of a deposit can be kept for a stated reason: it is income, it pays no month, and it has its own receipt', () => {
  hall(); dep();
  const rec = settle('s0', { keep: 400, why: 'Broken locker key' });
  const k = live('s0').payments[0];
  assert.deepEqual([k.kind, k.amount, k.mode, k.note, k.fromDeposit, k.months, k.alloc], ['kept', 400, 'Other', 'Broken locker key', rec.id, [], {}]);
  assert.equal(isCharge(k), true); assert.equal(earnedIn(k, '2026-12'), 400); assert.equal(earnedIn(k, '2026-11'), 0, 'income in the month it was kept, and only then');
  assert.equal(feeSummary(live('s0')).totalPaid, 0); assert.equal(owed(), 3000, 'the months are still owed');
  assert.deepEqual(rec.calc, { applied: 0, kept: 400, refund: 1600, why: 'Broken locker key' });
  assert.match(k.receiptNo, /^SR-\d{5}$/);
});

test('using, keeping and refunding in one settlement is one record; a deposit used up completely has nothing to hand back', () => {
  hall(); dep();
  const rec = settle('s0', { apply: 1200, keep: 300, why: 'Damaged desk' });
  assert.deepEqual(rec.calc, { applied: 1200, kept: 300, refund: 500, why: 'Damaged desk' });
  const [kept, fees] = live('s0').payments; assert.deepEqual(rec.pids, [fees.id, kept.id]); assert.equal(live('s0').payments.length, 2);
  assert.equal(live('s0').deposits.length, 2, 'the deposit and its settlement'); assert.equal(live('s0').deposits[0], rec);
  assert.equal(rec.mode, 'Cash'); assert.equal(asReceipt(rec).kind, 'refund');
  hall(); dep(); const none = settle('s0', { apply: 2000, mode: 'UPI', ref: '634500000077' });
  assert.equal(none.calc.refund, 0); assert.equal(none.mode, 'Other', 'with nothing handed back there is no way it was paid'); assert.equal(none.ref, undefined);
  assert.equal(asReceipt(none).kind, 'settled'); assert.equal(cashFlow(D).depOut.total, 0);
  assert.equal(usedRefs().has('634500000077'), false);
});

test('a wrong settlement is refused in plain words and writes nothing: not a payment, not a receipt number', () => {
  hall(); dep(); const before = copy(view(S)), tail = ledger.tail.length, seq = S.settings.receiptSeq;
  const wrong = [[{ apply: 3001 }, /Only ₹3,000 of fees is unpaid/], [{ apply: 1500, keep: 600, why: 'x' }, /more than the ₹2,000 held/], [{ keep: 100 }, /Say why/],
    [{ apply: -1 }, /zero or more/], [{ apply: 'abc' }, /zero or more/], [{ keep: NaN, why: 'x' }, /zero or more/]];
  for (const [o, re] of wrong) assert.throws(() => settle('s0', o), re, JSON.stringify(o));
  assert.throws(() => settle('s1'), /no deposit to settle/); assert.throws(() => settle('nobody'), /no longer exists/);
  assert.ok(eq(view(S), before), 'the books are untouched'); assert.equal(ledger.tail.length, tail, 'and so is the journal'); assert.equal(S.settings.receiptSeq, seq);
});

test('a deposit that cannot be taken writes nothing either', () => {
  hall(); const before = copy(view(S)), tail = ledger.tail.length;
  for (const [o, re] of [[{ amount: 0 }, /above zero/], [{ amount: -5 }, /above zero/], [{ amount: NaN }, /above zero/], [{ amount: 'abc' }, /above zero/], [{ amount: CHARGE_MAX + 1 }, /too large/]]) assert.throws(() => dep('s0', o), re, JSON.stringify(o));
  assert.throws(() => dep('nobody'), /no longer exists/);
  assert.ok(eq(view(S), before)); assert.equal(ledger.tail.length, tail); assert.equal(S.settings.receiptSeq, 0);
  assert.throws(() => ops.recordCharge('s0', { kind: 'kept', amount: 100, mode: 'Cash' }), /not known/, 'money kept from a deposit cannot be made up by hand');
  assert.throws(() => ops.recordCharge('s0', { kind: 'deposit', amount: 100, mode: 'Cash' }), /not known/);
});

test('one Undo takes a deposit back, one Undo takes a whole settlement back, and Redo does it again', () => {
  hall(); dep(); assert.equal(undoLabel(), 'Security deposit'); const afterDeposit = copy(view(S));
  settle('s0', { apply: 1200, keep: 300, why: 'Damage' }); assert.equal(undoLabel(), 'Deposit settled');
  assert.equal(undo().ok, true);
  assert.ok(eq(noCounter(view(S)), noCounter(afterDeposit)), 'the payments, the record and the receipt numbers are all back');
  assert.equal(live('s0').payments.length, 0); assert.equal(heldOf(live('s0')), 2000);
  assert.equal(redo().ok, true); assert.equal(live('s0').payments.length, 2); assert.equal(heldOf(live('s0')), 0);
  assert.equal(undo().ok, true); assert.equal(undo().ok, true);
  assert.equal(heldOf(live('s0')), 0); assert.equal(live('s0').deposits, undefined, 'back to a student who never had one');
});

test('a deposit can be cancelled with a reason until it has been settled; cancelling a settlement holds the deposit again', () => {
  hall(); dep(); const d = live('s0').deposits[0];
  ops.voidDeposit('s0', d.id, 'Entered twice');
  assert.deepEqual([d.voided, d.voidReason, d.voidedBy], [true, 'Entered twice', 'Vaibhav']); assert.equal(heldOf(live('s0')), 0); assert.equal(undoLabel(), 'Deposit cancelled');
  assert.throws(() => ops.voidDeposit('s0', d.id), /already cancelled/); assert.throws(() => ops.voidDeposit('s0', 'nope'), /no longer exists/); assert.throws(() => ops.voidDeposit('nobody', d.id), /no longer exists/);
  assert.equal(undo().ok, true); assert.equal(heldOf(live('s0')), 2000, 'Undo brings it back');
  const out = settle('s0', { apply: 500 });
  const before = copy(view(S)); assert.throws(() => ops.voidDeposit('s0', d.id), /settled since.*Cancel the settlement first/); assert.ok(eq(view(S), before), 'refused: nothing changed');
  ops.voidDeposit('s0', out.id, 'Wrong month');
  assert.equal(heldOf(live('s0')), 2000); assert.equal(undoLabel(), 'Settlement cancelled');
  assert.ok(live('s0').payments.length === 1 && live('s0').payments.every((p) => p.voided && p.voidReason === 'Deposit settlement cancelled'));
  assert.equal(feeSummary(live('s0')).totalPaid, 0); assert.equal(owed(), 3000, 'the fees are owed again');
  assert.equal(earnedIn(live('s0').payments[0], M2), 0, 'and earn nothing');
  settle('s0', { apply: 700 }); assert.equal(heldOf(live('s0')), 0); assert.equal(owed(), 2300, 'a settlement can be made again');
});

test('a deposit settled in between cannot be cancelled out of order, but a later one can', () => {
  hall(); const a = dep('s0', { amount: 1000 }); settle('s0'); const b = dep('s0', { amount: 700 });
  assert.equal(heldOf(live('s0')), 700);
  assert.throws(() => ops.voidDeposit('s0', a.id), /Cancel the settlement first/);
  ops.voidDeposit('s0', b.id, 'wrong'); assert.equal(heldOf(live('s0')), 0);
});

test('a receipt made by a settlement cannot be voided on its own: the settlement is cancelled instead', () => {
  hall(); dep(); settle('s0', { apply: 700 }); const p = live('s0').payments[0], before = copy(view(S));
  assert.throws(() => ops.voidPayment('s0', p.id, 'oops'), /Cancel the settlement instead/);
  assert.ok(eq(view(S), before));
  const ok = ops.recordPayment('s1', { months: [M0], amount: 1000, mode: 'Cash', date: D }); ops.voidPayment('s1', ok.id, 'fine'); // an ordinary payment still voids
  assert.equal(live('s1').payments[0].voided, true);
});

test('a student whose deposit is still held cannot be deleted; once it is settled or cancelled they can', () => {
  hall(); dep('s0'); const before = copy(view(S));
  assert.throws(() => ops.deleteStudent('s0'), /still has a security deposit of ₹2,000 to settle/); assert.ok(eq(view(S), before));
  ops.deleteStudent('s1'); assert.equal(live('s1'), undefined);
  settle('s0'); ops.deleteStudent('s0'); assert.equal(live('s0'), undefined);
});

test('a student who has left still has the deposit to settle, and the hall can see how much it holds', () => {
  hall(); dep('s0'); dep('s1', { amount: 1000 }); ops.markLeft('s0', { date: D, reason: 'Exam over' });
  assert.deepEqual(depositsHeld(), { total: 3000, n: 2, leftN: 1, leftTotal: 2000 });
  settle('s0'); assert.deepEqual(depositsHeld(), { total: 1000, n: 1, leftN: 0, leftTotal: 0 });
});

test('a deposit taken by bank transfer keeps its reference: it cannot be recorded twice, and a cancelled one gives it back', () => {
  hall(); dep('s0', { mode: 'UPI', ref: '634500000001' });
  assert.ok(usedRefs().has('634500000001')); const hit = receiptByRef('634500000001');
  assert.equal(hit.s.id, 's0'); assert.equal(hit.p.kind, 'deposit'); assert.match(hit.p.receiptNo, /^SR-\d{5}$/);
  assert.throws(() => dep('s1', { mode: 'UPI', ref: '634500000001' }), /already on receipt SR-\d{5} of Asha Kulkarni/);
  assert.throws(() => ops.recordPayment('s1', { months: [M0], amount: 1000, mode: 'UPI', date: D, ref: '634500000001' }), /already on receipt/);
  assert.throws(() => ops.recordCharge('s1', { kind: 'admission', amount: 500, mode: 'UPI', date: D, ref: '634500000001' }), /already on receipt/);
  ops.voidDeposit('s0', live('s0').deposits[0].id, 'wrong'); assert.equal(usedRefs().has('634500000001'), false); assert.equal(receiptByRef('634500000001'), null);
  dep('s1', { mode: 'UPI', ref: '634500000001' });
  settle('s1', { mode: 'UPI', ref: '634500000002' });
  assert.throws(() => dep('s0', { mode: 'UPI', ref: '634500000002' }), /already on receipt/, 'the transfer that paid a refund is used too');
  dep('s0', { mode: 'UPI', ref: '634500000003' });
  assert.throws(() => settle('s0', { mode: 'UPI', ref: '634500000003' }), /already on receipt/, 'and a refund cannot reuse the deposit\'s reference');
});

/* ---------- admitting a student ---------- */

const NEW = { name: 'New Student', phone: '9876543210', slots: [{ seat: 5, start: 8, end: 12 }], monthlyFee: 1000, joinYm: M0 };
const FIRST = { months: [M0], amount: 1000, mode: 'Cash', date: D };

test('admission with a first payment, the admission fee and a deposit is one journal entry, and the fee receipt stays the newest', () => {
  hall(); const tail = ledger.tail.length;
  const { student, payment, charges, deposit } = ops.admitStudent(NEW, FIRST, { admission: { amount: 500, mode: 'UPI' }, deposit: { amount: 2000, mode: 'Cash' } });
  assert.deepEqual([deposit.kind, deposit.amount, deposit.mode], ['in', 2000, 'Cash']); assert.equal(student.deposits[0], deposit); assert.equal(heldOf(student), 2000);
  assert.equal(student.payments.length, 2, 'the fee and the admission fee: the deposit is not a payment'); assert.equal(student.payments[0], payment);
  const n = (x) => Number(x.receiptNo.slice(3)); assert.ok(n(charges[0]) < n(deposit) && n(deposit) < n(payment));
  assert.match(entryOf('admit').text, /with ₹500 admission fee and ₹2,000 security deposit$/);
  assert.equal(ledger.tail.slice(tail).filter((e) => e.kind === 'change').length, 1, 'everything is written together, in one entry');
  const b = ops.admitStudent({ ...NEW, phone: '9876543211', name: 'Other Student', slots: [{ seat: 6, start: 8, end: 12 }] }, null, { deposit: { amount: 1500, mode: 'UPI' } });
  assert.equal(b.payment, null); assert.equal(b.charges.length, 0); assert.equal(heldOf(b.student), 1500); assert.match(entryOf('admit').text, /with ₹1,500 security deposit$/);
  const c = ops.admitStudent({ ...NEW, phone: '9876543212', name: 'Third Student', slots: [{ seat: 7, start: 8, end: 12 }] }, FIRST, { deposit: { amount: 0, mode: 'Cash' } });
  assert.equal(c.deposit, null, 'an amount of nothing is no deposit'); assert.equal(c.student.deposits, undefined);
});

test('a deposit that is far too large is refused before the student is created', () => {
  hall(); const before = copy(view(S)), tail = ledger.tail.length;
  assert.throws(() => ops.admitStudent(NEW, FIRST, { deposit: { amount: CHARGE_MAX + 1, mode: 'Cash' } }), /too large/);
  assert.ok(eq(view(S), before)); assert.equal(ledger.tail.length, tail); assert.equal(S.settings.receiptSeq, 0);
});

/* ---------- closing the day ---------- */

test('closing the day counts deposits taken in cash and refunds paid in cash in the drawer', () => {
  hall(); dep('s0', { amount: 2000, mode: 'Cash' }); ops.recordPayment('s1', { months: [M0], amount: 1000, mode: 'Cash', date: D });
  settle('s0', { keep: 1200, why: 'Notice period' }); // 800 goes back in cash
  const cf = cashFlow(D);
  assert.deepEqual([cf.cashIn, cf.drawerIn, cf.drawerOut, cf.depOut.cash, cf.touched], [1000, 3000, 800, 800, 3]);
  ops.closeDay(D, { counted: 2200, float: 0, note: '' });
  const c = S.dayClose[D]; assert.deepEqual([c.expected, c.counted, c.diff, c.cashIn, c.cashOut], [2200, 2200, 0, 3000, 800]);
});

/* ---------- the saved default ---------- */

test('the usual deposit is part of the settings, comes back clean from a backup, and is none for an older one', () => {
  assert.equal(DEFAULT_SETTINGS().depositAmount, 0);
  const s = emptyState(), withDep = (v) => normalize({ ...s, settings: { ...s.settings, depositAmount: v } }).settings.depositAmount;
  assert.equal(withDep(2000), 2000); assert.equal(withDep('1500'), 1500);
  for (const v of [-1, 'lots', null, 1e12, {}, NaN]) assert.equal(withDep(v), 0, String(v));
  const old = copy(s); delete old.settings.depositAmount; assert.equal(normalize(old).settings.depositAmount, 0);
});

/* ---------- damaged data ---------- */

test('a damaged deposit list cannot crash a screen or invent money', () => {
  hall(); live('s0').deposits = 'junk'; live('s1').deposits = [null, 7, { kind: 'in', amount: 'lots' }, { kind: 'out', calc: null, amount: 100, date: D }, { kind: 'in', amount: 300, date: D, mode: 'Cash', ref: 5 }];
  assert.doesNotThrow(() => { cashFlow(D); depositsHeld(); feeSummary(live('s0')); usedRefs(); receiptByRef('x'); });
  assert.deepEqual(depositsHeld(), { total: 200, n: 1, leftN: 0, leftTotal: 0 }, 'only the one record that is a real amount counts: 300 taken less 100 settled');
  const d = dep('s0'); assert.equal(heldOf(live('s0')), 2000, 'a student whose list was damaged can be given a deposit again'); assert.equal(live('s0').deposits[0], d);
});

/* ---------- the bank statement ---------- */

test('a credit already recorded as a deposit counts as recorded, and a deposit with no reference is never offered as a fee to link', () => {
  hall(); const REF = '634500000555', credit = (key, amount = 2000) => ({ key, date: D, amount, paise: 0, ref: key, payer: '', text: `UPI/CR/${key}/ASHA KULKARNI/HDFC`, row: 1 });
  assert.notEqual(matchAll({ credits: [credit(REF)] }).items[0].kind, 'done');
  dep('s0', { mode: 'UPI', ref: REF });
  const it = matchAll({ credits: [credit(REF)] }).items[0];
  assert.equal(it.kind, 'done'); assert.equal(it.done.s.id, 's0'); assert.equal(it.done.p.kind, 'deposit');
  dep('s1', { mode: 'UPI' }); // by UPI, with no reference yet
  const other = matchAll({ credits: [credit('634500000556')] }).items[0];
  assert.equal(other.booked, null); assert.notEqual(other.kind, 'booked');
});

/* ---------- History ---------- */

test('History tells a deposit in plain words: taken, settled, cancelled, and a student admitted with one', () => {
  const said = (op) => JSON.stringify(explain(entryOf(op), { S, strict: true }));
  hall(); dep('s0', { mode: 'UPI', ref: '634500000901' });
  let t = said('pay'); assert.match(t, /Security deposit SR-00001/); assert.match(t, /₹2,000/); assert.match(t, /UTR 634500000901/);
  dep('s0', { amount: 500 }); t = said('pay'); assert.match(t, /Security deposit SR-00002/); assert.match(t, /₹500/);
  settle('s0', { apply: 1200, keep: 300, why: 'Damaged desk' });
  t = said('pay');
  assert.match(t, /Deposit settled SR-\d{5}/); assert.match(t, /₹2,500 held/); assert.match(t, /₹1,200 paid fees/); assert.match(t, /₹300 kept \(Damaged desk\)/); assert.match(t, /₹1,000 handed back \(Cash\)/);
  assert.match(t, /Paid from security deposit/); assert.match(t, /Kept from deposit/);
  ops.voidDeposit('s0', live('s0').deposits[0].id, 'Wrong month');
  t = said('void'); assert.match(t, /Settlement SR-\d{5} cancelled/); assert.match(t, /reason: Wrong month/);
  ops.voidDeposit('s0', live('s0').deposits[1].id, 'Entered twice'); // the deposit of ₹500 (the settlement above it is cancelled, so it may go)
  t = said('void'); assert.match(t, /Deposit SR-00002 cancelled/); assert.match(t, /reason: Entered twice/);
  ops.admitStudent(NEW, FIRST, { deposit: { amount: 2000, mode: 'Cash' } });
  t = said('admit'); assert.match(t, /₹2,000 security deposit held/);
});

test('every kind of deposit change can be explained without falling back to a generic line', () => {
  hall(); dep('s0'); const d = live('s0').deposits[0]; ops.voidDeposit('s0', d.id, 'again'); undo(); settle('s0', { keep: 100, why: 'Key' });
  for (const e of ledger.tail.filter((x) => x.kind === 'change')) assert.doesNotThrow(() => explain(e, { S, strict: true }), e.text);
});
