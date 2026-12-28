// One-time charges: the admission fee, a payment with a kind and no months. It is income in the month it is received (cash view and earned view),
// it never moves a student's fee balance, and the usual rules still hold: refusals write nothing, Undo takes it back, a reference works once.
process.env.TZ = 'Asia/Kolkata';
import test from 'node:test';
import assert from 'node:assert/strict';
import { CHARGE_MAX, isCharge, kindInfo, kindLabel, cleanAmount, checkAmount, chargeKinds } from '../js/lib/charges.js';
import { S, ledger, emptyState, replaceState, commit, undo, redo, undoLabel, normalize, DEFAULT_SETTINGS } from '../js/store.js';
import * as ops from '../js/ops.js';
import { paidMap, feeSummary, earnedIn, allPayments, cashFlow } from '../js/engine.js';
import { GENESIS, view } from '../js/core/journal.js';
import { copy, eq } from '../js/core/diff.js';
import { explain } from '../js/core/explain.js';

/* ---------- the pure rules ---------- */

test('only a payment that carries a known kind is a one-time charge, and the kind table is not a trap', () => {
  assert.equal(isCharge({ kind: 'admission' }), true);
  for (const v of [null, undefined, 0, '', 'admission', [], {}, { kind: '' }, { kind: 'fee' }, { kind: 'constructor' }, { kind: '__proto__' }, { kind: 'toString' }, { kind: 7 }, { kind: ['admission'] }]) assert.equal(isCharge(v), false, JSON.stringify(v));
  assert.equal(kindLabel({ kind: 'admission' }), 'Admission fee'); assert.equal(kindLabel({}), ''); assert.equal(kindLabel(null), '');
  assert.equal(kindInfo({ kind: 'admission' }).title, 'ADMISSION FEE RECEIPT'); assert.equal(kindInfo({ months: ['2026-12'] }), null);
  assert.deepEqual(chargeKinds(), ['admission']);
});

test('a saved default amount is a whole number of rupees from 1 to the limit, and anything else is "none"', () => {
  assert.equal(cleanAmount(500), 500); assert.equal(cleanAmount('750'), 750); assert.equal(cleanAmount(499.6), 500); assert.equal(cleanAmount(CHARGE_MAX), CHARGE_MAX);
  for (const v of [0, -5, '', null, undefined, 'abc', NaN, Infinity, CHARGE_MAX + 1, 1e12, {}, []]) assert.equal(cleanAmount(v), 0, String(v));
});

test('an amount as typed is read the way people write it, and what cannot be read is explained in plain words', () => {
  for (const [t, n] of [['500', 500], ['1,500', 1500], ['₹ 1500', 1500], [' 2 500 ', 2500], ['500.4', 500], ['500.5', 501], [750, 750]]) assert.deepEqual(checkAmount(t), { amount: n }, String(t));
  for (const t of ['', '   ', null, undefined, '0', '0.2']) assert.match(checkAmount(t).error, /above zero/, String(t));
  for (const t of ['abc', '-5', '5e3', '5.5.5', '12abc', '₹']) assert.ok(checkAmount(t).error, String(t));
  assert.match(checkAmount('10,00,001').error, /more than ₹10,00,000.*zeros/);
  assert.deepEqual(checkAmount('10,00,000'), { amount: CHARGE_MAX });
  assert.deepEqual(checkAmount('', { blankOk: true }), { amount: 0 }); assert.deepEqual(checkAmount('0', { blankOk: true }), { amount: 0 });
  assert.ok(checkAmount('abc', { blankOk: true }).error, 'blank is fine, nonsense is not');
});

/* ---------- in the books ---------- */

const D = '2026-12-20';
const stu = (id, name, fee = 1000) => ({ id, name, phone: '', parentName: '', parentPhone: '', exam: 'UPSC', status: 'ACTIVE', slots: [{ seat: 1, start: 8, end: 12 }], monthlyFee: fee, feePlan: [{ from: '2026-10', fee }], spells: [{ from: '2026-10', to: null }], priorExtra: 0, legacy: [], notes: '', pinned: false, seatHistory: [], payments: [] });
function hall() {
  const st = emptyState(); st.settings = { ...DEFAULT_SETTINGS(), totalSeats: 60, feeDueDay: 5, actingAs: 'Vaibhav', admins: ['Vaibhav'] };
  st.students = [stu('s0', 'Asha Kulkarni'), stu('s1', 'Bala Rao')];
  replaceState(st); ledger.reset({ seq: 0, hash: GENESIS }, []); ledger.rebase(S); commit('load');
}
const live = (id) => S.students.find((s) => s.id === id);
const noCounter = (v) => { const c = copy(v); c.settings.receiptSeq = 0; return c; };
const entryOf = (op) => [...ledger.tail].reverse().find((e) => e.op === op);
const fee = (sid = 's0', o = {}) => ops.recordCharge(sid, { kind: 'admission', amount: 500, mode: 'Cash', date: D, ...o });

test('an admission fee is a payment with a kind and no months, and it pays no month', () => {
  hall(); const p = fee();
  assert.deepEqual(Object.keys(p).sort(), ['alloc', 'amount', 'by', 'date', 'id', 'kind', 'mode', 'months', 'note', 'receiptNo'], 'it has the fields of a payment, and the kind');
  assert.deepEqual([p.kind, p.amount, p.mode, p.months, p.alloc, p.date, p.by], ['admission', 500, 'Cash', [], {}, D, 'Vaibhav']);
  assert.match(p.receiptNo, /^SR-\d{5}$/);
  assert.equal(live('s0').payments[0], p);
});

test('it never moves a student\'s fee balance: months owe what they owed, and "Total paid" counts fees only', () => {
  hall(); const before = feeSummary(live('s0')), rows = JSON.stringify(before.rows), owed = before.arrearsAmt;
  assert.ok(owed > 0, 'the student has arrears to begin with');
  fee();
  const after = feeSummary(live('s0'));
  assert.equal(JSON.stringify(after.rows), rows); assert.equal(after.arrearsAmt, owed); assert.equal(after.totalPaid, 0); assert.deepEqual(paidMap(live('s0')), {});
});

test('it is income in the month it is received, on the earned view, and in no other month', () => {
  hall(); const p = fee();
  assert.equal(earnedIn(p, '2026-12'), 500);
  for (const ym of ['2026-11', '2027-01', '2026-10', '2030-12']) assert.equal(earnedIn(p, ym), 0, ym);
  const later = fee('s1', { date: '2027-01-02', amount: 700 });
  assert.equal(earnedIn(later, '2027-01'), 700); assert.equal(earnedIn(later, '2026-12'), 0);
  assert.equal(allPayments().reduce((n, { p: x }) => n + x.amount, 0), 1200, 'and the cash view, which adds up payments by date, counts both');
});

test('a voided admission fee earns nothing, and a damaged one cannot turn into extra money', () => {
  hall(); const p = fee(); ops.voidPayment('s0', p.id, 'entered twice');
  assert.equal(earnedIn(live('s0').payments[0], '2026-12'), 0);
  for (const amount of ['abc', -500, NaN, null, undefined, {}, [5]]) assert.equal(earnedIn({ kind: 'admission', date: D, amount }, '2026-12'), 0, String(amount));
  assert.equal(earnedIn({ kind: 'admission', date: undefined, amount: 500 }, '2026-12'), 0, 'no date, no month');
});

test('cash taken at the desk is in the drawer figures of its day, like any other payment', () => {
  hall(); fee('s0', { mode: 'Cash', amount: 500 }); fee('s1', { mode: 'UPI', amount: 300 });
  const cf = cashFlow(D);
  assert.deepEqual([cf.cashIn, cf.upiIn, cf.totalIn, cf.count], [500, 300, 800, 2]);
});

test('History says it in plain words, and Undo has a name for it', () => {
  hall(); fee();
  const e = entryOf('pay');
  assert.match(e.text, /^₹500 admission fee from Asha Kulkarni \(Cash\)$/);
  assert.equal(undoLabel(), 'Admission fee');
  const said = JSON.stringify(explain(e));
  assert.match(said, /Admission fee/); assert.doesNotMatch(said, /Kind of payment/, 'the words, not the field name');
});

test('what cannot be recorded writes nothing: not even a receipt number', () => {
  hall(); const before = copy(view(S)), tail = ledger.tail.length;
  const wrong = [[{ amount: 0 }, /above zero/], [{ amount: -5 }, /above zero/], [{ amount: NaN }, /above zero/], [{ amount: 'abc' }, /above zero/], [{ amount: CHARGE_MAX + 1 }, /too large/],
    [{ kind: 'deposit' }, /not known/], [{ kind: '' }, /not known/], [{ kind: 'constructor' }, /not known/], [{ kind: undefined }, /not known/]];
  for (const [o, re] of wrong) assert.throws(() => fee('s0', o), re, JSON.stringify(o));
  assert.throws(() => fee('nobody'), /no longer exists/);
  assert.ok(eq(view(S), before), 'the books are untouched'); assert.equal(ledger.tail.length, tail, 'and so is the journal'); assert.equal(S.settings.receiptSeq, 0);
});

test('one Undo takes it back completely, and Redo brings it back', () => {
  hall(); const s0 = copy(view(S)); fee();
  assert.equal(undo().ok, true); assert.ok(eq(noCounter(view(S)), noCounter(s0)));
  assert.equal(redo().ok, true); assert.equal(live('s0').payments[0].kind, 'admission');
});

test('a bank reference works once, whether it paid a fee or an admission fee', () => {
  hall(); fee('s0', { mode: 'UPI', ref: '634500000001' });
  assert.throws(() => fee('s1', { mode: 'UPI', ref: '634500000001' }), /already on receipt/);
  assert.throws(() => ops.recordPayment('s1', { months: ['2026-12'], amount: 1000, mode: 'UPI', date: D, ref: '634500000001' }), /already on receipt/);
  ops.recordPayment('s1', { months: ['2026-12'], amount: 1000, mode: 'UPI', date: D, ref: '634500000002' });
  assert.throws(() => fee('s0', { mode: 'UPI', ref: '634500000002' }), /already on receipt/);
});

test('a discount cannot ride on an admission fee: the charge takes none', () => {
  hall(); const p = ops.recordCharge('s0', { kind: 'admission', amount: 500, discount: 100, discountMonths: ['2026-12'], months: ['2026-12'], mode: 'Cash', date: D });
  assert.equal(p.discount, undefined); assert.deepEqual(p.months, []); assert.deepEqual(p.alloc, {});
});

/* ---------- admitting a student ---------- */

const NEW = { name: 'New Student', phone: '9876543210', slots: [{ seat: 5, start: 8, end: 12 }], monthlyFee: 1000, joinYm: '2026-12' };
const FIRST = { months: ['2026-12'], amount: 1000, mode: 'Cash', date: D };

test('admission with a first payment and the admission fee is one journal entry, and the fee receipt stays the newest', () => {
  hall(); const tail = ledger.tail.length;
  const { student, payment, charges } = ops.admitStudent(NEW, FIRST, { admission: { amount: 500, mode: 'UPI' } });
  assert.equal(charges.length, 1); assert.deepEqual([charges[0].kind, charges[0].amount, charges[0].mode], ['admission', 500, 'UPI']);
  assert.equal(student.payments.length, 2); assert.equal(student.payments[0], payment, 'the fee payment is the newest, so its receipt is the one offered first'); assert.equal(student.payments[1], charges[0]);
  assert.ok(Number(payment.receiptNo.slice(3)) > Number(charges[0].receiptNo.slice(3)), 'and it was written after the admission fee');
  assert.equal(feeSummary(student).totalPaid, 1000, 'only the fee counts towards the months');
  assert.match(entryOf('admit').text, /with ₹500 admission fee$/);
  assert.equal(ledger.tail.slice(tail).filter((e) => e.kind === 'change').length, 1, 'the student, the payment and the admission fee are written together, in one entry (the journal may add its own checkpoint)');
});

test('an admission fee alone is allowed, and an amount of nothing is no charge', () => {
  hall(); const a = ops.admitStudent(NEW, null, { admission: { amount: 500, mode: 'Cash' } });
  assert.equal(a.payment, null); assert.equal(a.charges.length, 1); assert.equal(a.student.payments.length, 1);
  const b = ops.admitStudent({ ...NEW, phone: '9876543211', name: 'Other Student', slots: [{ seat: 6, start: 8, end: 12 }] }, FIRST, { admission: { amount: 0, mode: 'Cash' } });
  assert.equal(b.charges.length, 0); assert.equal(b.student.payments.length, 1);
  const c = ops.admitStudent({ ...NEW, phone: '9876543212', name: 'Third Student', slots: [{ seat: 7, start: 8, end: 12 }] }, FIRST);
  assert.equal(c.charges.length, 0, 'no extras, no charge');
});

test('an admission fee that is far too large is refused before the student is created', () => {
  hall(); const before = copy(view(S)), tail = ledger.tail.length;
  assert.throws(() => ops.admitStudent(NEW, FIRST, { admission: { amount: CHARGE_MAX + 1, mode: 'Cash' } }), /too large/);
  assert.ok(eq(view(S), before)); assert.equal(ledger.tail.length, tail); assert.equal(S.settings.receiptSeq, 0);
});

/* ---------- the saved default ---------- */

test('the usual admission fee is part of the settings, comes back clean from a backup, and is none for an older one', () => {
  assert.equal(DEFAULT_SETTINGS().admissionFee, 0);
  const s = emptyState(), withFee = (v) => normalize({ ...s, settings: { ...s.settings, admissionFee: v } }).settings.admissionFee;
  assert.equal(withFee(500), 500); assert.equal(withFee('750'), 750);
  for (const v of [-1, 'lots', null, 1e12, {}, NaN]) assert.equal(withFee(v), 0, String(v));
  const old = copy(s); delete old.settings.admissionFee;
  assert.equal(normalize(old).settings.admissionFee, 0);
});

test('saving the usual admission fee is one logged step that says what changed', () => {
  hall(); ops.saveSettings({ admissionFee: 500 }, 'Usual admission fee set to ₹500');
  assert.equal(S.settings.admissionFee, 500);
  const said = JSON.stringify(explain(entryOf('settings')));
  assert.match(said, /Default admission fee/); assert.match(said, /₹500/);
});
