// Fee engine: oldest-first allocation, arrears only after the due day, advance months, fee revisions, spells, voids, receipts.
process.env.TZ = 'Asia/Kolkata';
import test from 'node:test';
import assert from 'node:assert/strict';
import { S, emptyState, replaceState } from '../js/store.js';
import { curYm, ymAdd, todayStr } from '../js/util.js';
import { allocate, feeSummary, feeFor, paidMap, spellMonths, conflictFor, validSlot } from '../js/engine.js';
import { admitStudent, recordPayment, voidPayment } from '../js/ops.js';

const M = (n) => ymAdd(curYm(), n);
const fresh = (settings = {}) => { const st = emptyState(); Object.assign(st.settings, { feeDueDay: 10, ...settings }); replaceState(st); };
const mk = (over = {}) => ({ id: 'stu_t', status: 'ACTIVE', name: 'Test', phone: '', slots: [{ seat: 1, start: 8, end: 12 }], monthlyFee: 600, feePlan: [{ from: M(-3), fee: 600 }], spells: [{ from: M(-3), to: null }], priorExtra: 0, legacy: [], payments: [], seatHistory: [], ...over });
const put = (s) => { S.students.push(s); replaceState({ ...S, students: S.students }); return s; };
const pay = (s, months, amount, extra = {}) => { const alloc = allocate(s, months, amount); s.payments.push({ id: `p${s.payments.length}`, date: todayStr(), amount, mode: 'Cash', months, alloc, ...extra }); replaceState({ ...S }); };

test('allocate fills the oldest month first and keeps partial payments exact', () => {
  fresh(); const s = mk();
  assert.deepEqual(allocate(s, [M(-1), M(-2), M(0)], 1000), { [M(-2)]: 600, [M(-1)]: 400, [M(0)]: 0 });
});
test('an overpayment lands on the last month chosen (advance)', () => {
  fresh(); const s = mk();
  assert.deepEqual(allocate(s, [M(-1), M(0)], 2000), { [M(-1)]: 600, [M(0)]: 1400 });
});
test('unpaid past months are arrears and the total adds up', () => {
  fresh({ feeDueDay: 31 }); const s = put(mk()); const f = feeSummary(s);
  assert.equal(f.status, 'ARREARS'); assert.deepEqual(f.arrearMonths, [M(-3), M(-2), M(-1)]); assert.equal(f.arrearsAmt, 1800);
});
test('the due day: the current month is only "due" until the day passes', () => {
  fresh({ feeDueDay: 31 }); let f = feeSummary(put(mk({ spells: [{ from: M(0), to: null }], feePlan: [{ from: M(0), fee: 600 }] })));
  assert.equal(f.status, 'DUE'); assert.equal(f.dueAmt, 600); assert.equal(f.arrearsAmt, 0);
  if (new Date().getDate() > 1) { fresh({ feeDueDay: 1 }); f = feeSummary(put(mk({ spells: [{ from: M(0), to: null }], feePlan: [{ from: M(0), fee: 600 }] }))); assert.equal(f.status, 'ARREARS'); }
});
test('paying through this month is PAID; paying ahead is ADVANCE with the right count', () => {
  fresh({ feeDueDay: 31 }); const s = put(mk());
  pay(s, [M(-3), M(-2), M(-1), M(0)], 2400); assert.equal(feeSummary(s).status, 'PAID');
  pay(s, [M(1), M(2)], 1200); const f = feeSummary(s); assert.equal(f.status, 'ADVANCE'); assert.equal(f.advance, 2); assert.equal(f.paidTill, M(2));
});
test('a part-payment leaves the balance on that month', () => {
  fresh({ feeDueDay: 31 }); const s = put(mk({ spells: [{ from: M(-1), to: null }], feePlan: [{ from: M(-1), fee: 600 }] }));
  pay(s, [M(-1)], 250); const r = feeSummary(s).rows.find((x) => x.ym === M(-1));
  assert.equal(r.paid, 250); assert.equal(r.bal, 350); assert.equal(r.partial, true); assert.equal(feeSummary(s).arrearsAmt, 350);
});
test('a voided payment stops counting and the dues come back', () => {
  fresh({ feeDueDay: 31 }); const s = put(mk({ spells: [{ from: M(-1), to: null }], feePlan: [{ from: M(-1), fee: 600 }] }));
  pay(s, [M(-1), M(0)], 1200); assert.equal(feeSummary(s).arrearsAmt, 0);
  s.payments[0].voided = true; replaceState({ ...S });
  assert.equal(paidMap(s)[M(-1)] || 0, 0); assert.equal(feeSummary(s).status, 'ARREARS'); assert.equal(feeSummary(s).arrearsAmt, 600);
});
test('a fee revision applies from its month onward and never rewrites history', () => {
  fresh(); const s = mk({ feePlan: [{ from: M(-3), fee: 600 }, { from: M(-1), fee: 800 }] });
  assert.equal(feeFor(s, M(-2)), 600); assert.equal(feeFor(s, M(-1)), 800); assert.equal(feeFor(s, M(0)), 800);
});
test('months between two stays are not billed', () => {
  fresh(); const s = mk({ spells: [{ from: M(-6), to: M(-4) }, { from: M(-1), to: null }] });
  assert.deepEqual(spellMonths(s, M(0)), [M(-6), M(-5), M(-4), M(-1), M(0)]);
});
test('receipt numbers are sequential, survive a void, and are never reused', () => {
  fresh({ feeDueDay: 31 });
  const { student } = admitStudent({ name: 'Asha Rao', phone: '9876543210', slots: [{ seat: 3, start: 8, end: 12 }], monthlyFee: 600, joinYm: M(0), exam: 'UPSC' }, null);
  const p1 = recordPayment(student.id, { months: [M(0)], amount: 600, mode: 'UPI', date: todayStr() });
  const p2 = recordPayment(student.id, { months: [M(1)], amount: 600, mode: 'Cash', date: todayStr() });
  assert.match(p1.receiptNo, /^SR-\d{5}$/); assert.equal(Number(p2.receiptNo.slice(3)), Number(p1.receiptNo.slice(3)) + 1);
  voidPayment(student.id, p2.id, 'entered twice');
  const p3 = recordPayment(student.id, { months: [M(1)], amount: 600, mode: 'Cash', date: todayStr() });
  assert.equal(Number(p3.receiptNo.slice(3)), Number(p2.receiptNo.slice(3)) + 1);
  assert.equal(student.payments.find((p) => p.id === p2.id).voided, true);
});
test('a seat cannot be double-booked, but back-to-back slots are fine', () => {
  fresh(); put(mk({ slots: [{ seat: 5, start: 8, end: 12 }] }));
  assert.ok(conflictFor(5, 10, 14, {})); assert.ok(conflictFor(5, 6, 9, {}));
  assert.equal(conflictFor(5, 12, 16, {}), null); assert.equal(conflictFor(5, 6, 8, {}), null); assert.equal(conflictFor(6, 8, 12, {}), null);
  assert.ok(validSlot(8, 12)); assert.ok(!validSlot(12, 8)); assert.ok(!validSlot(4, 8)); assert.ok(!validSlot(22, 24)); // hall is open 6 AM to 11 PM by default
});
