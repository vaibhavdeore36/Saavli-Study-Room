// The advance-payment discount: the pure rules (tiers, quote, how a discount is shared over months) and how it lives in the books
// (a payment that settles months at the full fee for less cash; void and undo take it away; History says it in plain words).
process.env.TZ = 'Asia/Kolkata';
import test from 'node:test';
import assert from 'node:assert/strict';
import { TIER, cleanTiers, checkTiers, tierFor, discountOf, advanceQuote, splitDiscount, tierText } from '../js/lib/feerules.js';
import { S, ledger, emptyState, replaceState, commit, undo, redo, undoLabel, normalize, DEFAULT_SETTINGS } from '../js/store.js';
import * as ops from '../js/ops.js';
import { paidMap, monthState, feeSummary, discountTotal, earnedIn, feeFor } from '../js/engine.js';
import { GENESIS, view } from '../js/core/journal.js';
import { copy, eq } from '../js/core/diff.js';
import { explain } from '../js/core/explain.js';

/* ---------- the pure rules ---------- */

test('tiers keep only whole months 2 to 36 and half-step percentages 0.5 to 50, one per months, sorted', () => {
  const t = cleanTiers([{ months: 6, pct: 10 }, { months: 3, pct: 5 }, { months: 12, pct: 15.26 }, { months: '3', pct: '6' }]);
  assert.deepEqual(t, [{ months: 3, pct: 6 }, { months: 6, pct: 10 }, { months: 12, pct: 15.5 }], 'sorted by months, a later entry for the same months wins, percentages rounded to half steps');
  assert.deepEqual(cleanTiers(t), t, 'cleaning twice changes nothing');
  assert.equal(TIER.monthsMin, 2); assert.equal(TIER.monthsMax, 36); assert.equal(TIER.pctMax, 50);
});

test('tiers that make no sense are dropped, and a list that is not a list is no tiers', () => {
  const bad = [{ months: 1, pct: 5 }, { months: 37, pct: 5 }, { months: 2.5, pct: 5 }, { months: 3, pct: 0 }, { months: 3, pct: 0.2 }, { months: 3, pct: 51 }, { months: 3, pct: -5 },
    { months: 'x', pct: 5 }, { months: 3, pct: 'x' }, { months: NaN, pct: 5 }, { months: 3 }, { pct: 5 }, {}, null, undefined, 7, 'tier', [3, 5]];
  assert.deepEqual(cleanTiers(bad), []);
  for (const v of [null, undefined, 5, 'x', {}, { months: 3, pct: 5 }]) assert.deepEqual(cleanTiers(v), [], String(v));
  assert.deepEqual(cleanTiers([{ months: 2, pct: 0.5 }, { months: 36, pct: 50 }]), [{ months: 2, pct: 0.5 }, { months: 36, pct: 50 }], 'the limits themselves are allowed');
});

test('paying n months together gets the tier with the most months that n reaches, or none', () => {
  const tiers = [{ months: 6, pct: 10 }, { months: 3, pct: 5 }];
  assert.equal(tierFor(tiers, 1), null); assert.equal(tierFor(tiers, 2), null);
  assert.deepEqual(tierFor(tiers, 3), { months: 3, pct: 5 }); assert.deepEqual(tierFor(tiers, 5), { months: 3, pct: 5 });
  assert.deepEqual(tierFor(tiers, 6), { months: 6, pct: 10 }); assert.deepEqual(tierFor(tiers, 30), { months: 6, pct: 10 });
  assert.equal(tierFor([], 12), null); assert.equal(tierFor(undefined, 12), null);
});

test('the discount is a whole number of rupees, never below nothing or above what is owed', () => {
  assert.equal(discountOf(3000, 5), 150); assert.equal(discountOf(1999, 2.5), 50); assert.equal(discountOf(1000, 0.5), 5);
  assert.equal(discountOf(0, 10), 0); assert.equal(discountOf(1000, 0), 0); assert.equal(discountOf(1000, -5), 0); assert.equal(discountOf(1000, 150), 1000);
});

test('a quote counts only the months that owe something, takes the tier, and lets the owner name another figure', () => {
  const tiers = [{ months: 3, pct: 5 }];
  const needs = [{ ym: '2026-12', need: 1000 }, { ym: '2027-01', need: 1000 }, { ym: '2027-02', need: 1000 }];
  assert.deepEqual(advanceQuote(needs, tiers), { n: 3, need: 3000, tier: { months: 3, pct: 5 }, pct: 5, discount: 150, pay: 2850 });
  const two = advanceQuote(needs.slice(0, 2), tiers);
  assert.deepEqual([two.n, two.tier, two.discount, two.pay], [2, null, 0, 2000], 'two months do not reach a three-month tier');
  const paidOne = advanceQuote([{ ym: '2026-12', need: 0 }, ...needs.slice(1)], tiers);
  assert.deepEqual([paidOne.n, paidOne.discount], [2, 0], 'a month already paid in full does not count');
  assert.equal(advanceQuote(needs, tiers, 200).discount, 200, 'the owner can name another figure');
  assert.equal(advanceQuote(needs, tiers, 0).discount, 0, 'even none');
  assert.equal(advanceQuote(needs, tiers, 99999).discount, 3000, 'at most everything that is owed');
  assert.equal(advanceQuote(needs, tiers, -40).discount, 0);
  for (const blank of [null, '', 'abc', NaN]) assert.equal(advanceQuote(needs, tiers, blank).discount, 150, `an empty or unreadable figure (${blank}) leaves the tier's amount`);
  assert.equal(advanceQuote(needs, [], 100).discount, 100, 'with no tiers the owner can still decide by hand');
  assert.deepEqual(advanceQuote([], tiers), { n: 0, need: 0, tier: null, pct: 0, discount: 0, pay: 0 });
});

test('a discount is shared over the months in proportion, to the rupee, and the parts always add up', () => {
  const needs = [{ ym: 'a', need: 1000 }, { ym: 'b', need: 1000 }, { ym: 'c', need: 1000 }];
  assert.deepEqual(splitDiscount(needs, 150), { a: 50, b: 50, c: 50 });
  assert.deepEqual(splitDiscount(needs, 100), { a: 33, b: 33, c: 34 }, 'the odd rupee goes to the later month');
  assert.deepEqual(splitDiscount(needs, 101), { a: 33, b: 34, c: 34 });
  assert.deepEqual(splitDiscount([{ ym: 'a', need: 400 }, { ym: 'b', need: 1000 }], 140), { a: 40, b: 100 }, 'a part-paid month takes a smaller share');
  assert.deepEqual(splitDiscount([{ ym: 'a', need: 0 }, { ym: 'b', need: 1000 }], 50), { b: 50 }, 'a month that owes nothing gets nothing');
  assert.deepEqual(splitDiscount(needs, 0), {}); assert.deepEqual(splitDiscount(needs, -5), {}); assert.deepEqual(splitDiscount([], 50), {});
  assert.deepEqual(splitDiscount(needs, 99999), { a: 1000, b: 1000, c: 1000 }, 'never more than is owed');
});

test('property: for any needs and any discount the shares add up, stay whole, and never exceed what a month owes', () => {
  let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  for (let i = 0; i < 400; i++) {
    const needs = Array.from({ length: 1 + Math.floor(rnd() * 8) }, (_, k) => ({ ym: `m${k}`, need: rnd() < 0.15 ? 0 : Math.round(rnd() * 3000) }));
    const owed = needs.reduce((a, x) => a + x.need, 0), d = Math.floor(rnd() * (owed + 200));
    const by = splitDiscount(needs, d), got = Object.values(by).reduce((a, x) => a + x, 0);
    assert.equal(got, Math.min(d, owed), `shares add up (needs ${JSON.stringify(needs)}, discount ${d})`);
    for (const [ym, v] of Object.entries(by)) { assert.ok(Number.isInteger(v) && v > 0, 'whole rupees'); assert.ok(v <= needs.find((x) => x.ym === ym).need, 'not more than the month owes'); }
  }
});

test('a tier reads in plain words', () => {
  assert.equal(tierText({ months: 3, pct: 5 }), '5% off for 3 months or more');
  assert.equal(tierText({ months: 12, pct: 7.5 }), '7.5% off for 12 months or more');
});

test('what the owner types for the rules is checked and explained, not quietly dropped', () => {
  assert.deepEqual(checkTiers([{ months: '6', pct: '10' }, { months: '3', pct: '5' }]), { tiers: [{ months: 3, pct: 5 }, { months: 6, pct: 10 }] }, 'typed text is read, and the result is sorted');
  assert.deepEqual(checkTiers([]), { tiers: [] }, 'no rules is allowed: it switches the discount off');
  assert.deepEqual(checkTiers([{ months: 36, pct: 0.5 }, { months: 2, pct: 50 }]), { tiers: [{ months: 2, pct: 50 }, { months: 36, pct: 0.5 }] }, 'the limits themselves are fine');
  const bad = (rows) => checkTiers(rows).error;
  assert.match(bad([{ months: '', pct: '5' }]), /months together must be a whole number from 2 to 36/);
  assert.match(bad([{ months: '1', pct: '5' }]), /from 2 to 36/); assert.match(bad([{ months: '37', pct: '5' }]), /from 2 to 36/); assert.match(bad([{ months: '2.5', pct: '5' }]), /from 2 to 36/);
  assert.match(bad([{ months: '3', pct: '' }]), /from 0.5% to 50%/); assert.match(bad([{ months: '3', pct: '0' }]), /from 0.5% to 50%/); assert.match(bad([{ months: '3', pct: '51' }]), /from 0.5% to 50%/);
  assert.match(bad([{ months: '3', pct: '7.25' }]), /whole or half percents/, 'a quarter percent is not allowed, and the message gives examples');
  assert.match(bad([{ months: 'x', pct: '5' }]), /whole number/); assert.match(bad([{ months: '3', pct: 'five' }]), /percent/);
  assert.match(bad([{ months: '3', pct: '5' }, { months: '3', pct: '8' }]), /Two rules are for 3 months/);
  assert.match(bad([{ months: '3', pct: '5' }, { months: '1', pct: '8' }]), /^Rule 2: /, 'with several rules the message says which one');
  assert.doesNotMatch(bad([{ months: '1', pct: '5' }]), /^Rule/, 'with one rule there is no need to number it');
  assert.deepEqual(checkTiers(null), { tiers: [] });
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
/** Three months at ₹1,000 each, with the 5 percent discount the owner decides on: ₹150 off, ₹2,850 in cash. */
const advance = (sid = 's0', o = {}) => ops.recordPayment(sid, { months: ['2027-01', '2027-02', '2027-03'], amount: 2850, discount: 150, mode: 'UPI', date: D, ...o });

test('a discounted payment settles the months at the full fee for less cash, and the books agree everywhere', () => {
  hall(); const p = advance();
  assert.deepEqual([p.amount, p.discount, p.mode, p.months], [2850, 150, 'UPI', ['2027-01', '2027-02', '2027-03']]);
  assert.deepEqual(p.alloc, { '2027-01': 1000, '2027-02': 1000, '2027-03': 1000 }, 'each month is covered at the full fee');
  assert.deepEqual(p.discBy, { '2027-01': 50, '2027-02': 50, '2027-03': 50 });
  assert.equal(p.discNote, 'Advance payment'); assert.match(p.receiptNo, /^SR-\d{5}$/);
  const s = live('s0');
  assert.deepEqual(['2027-01', '2027-02', '2027-03'].map((ym) => paidMap(s)[ym]), [1000, 1000, 1000]);
  assert.equal(discountTotal(s), 150); assert.equal(feeSummary(s).totalPaid, 2850, 'total paid is the cash that came in');
  const now = { ym: '2026-12', day: 20 };
  for (const ym of p.months) assert.deepEqual([monthState(s, ym, paidMap(s), now).st, monthState(s, ym, paidMap(s), now).bal], ['PAID', 0], `${ym} is settled`);
  assert.deepEqual(['2027-01', '2027-02', '2027-03'].map((ym) => earnedIn(p, ym)), [950, 950, 950], 'the months earn the fee less their share of the discount');
  assert.equal(earnedIn(p, '2027-04'), 0);
});

test('History tells it in plain words, with the discount in it', () => {
  hall(); advance();
  const e = entryOf('pay');
  assert.match(e.text, /^₹2,850 from Asha Kulkarni \(UPI\) — .*, after a ₹150 advance discount$/);
  assert.equal(undoLabel(), 'Payment');
  const said = JSON.stringify(explain(e));
  assert.match(said, /advance discount/i);
  assert.doesNotMatch(said, /Discount by month|discBy/, 'the per-month split is bookkeeping, not something to read out');
});

test('the discount is refused unless the cash plus the discount is exactly what the months owe, and nothing is written when it is refused', () => {
  hall(); const before = copy(view(S)), tail = ledger.tail.length;
  const wrong = [{ amount: 2800, discount: 150 }, { amount: 3000, discount: 150 }, { amount: 2850, discount: 100 }, { amount: 0, discount: 3000 }, { amount: 2000, discount: 3500 }];
  for (const w of wrong) assert.throws(() => advance('s0', w), /discount/i, JSON.stringify(w));
  assert.ok(eq(view(S), before), 'the books are untouched'); assert.equal(ledger.tail.length, tail, 'and so is the journal'); assert.equal(S.settings.receiptSeq, 0, 'and no receipt number was used up');
  assert.equal(live('s0').payments.length, 0);
});

test('a discount of nothing is an ordinary payment, and a negative one is refused', () => {
  hall(); const p = ops.recordPayment('s0', { months: ['2027-01', '2027-02'], amount: 2000, discount: 0, mode: 'Cash', date: D });
  assert.equal(p.discount, undefined); assert.equal(p.discBy, undefined); assert.equal(p.amount, 2000);
  const tail = ledger.tail.length;
  assert.throws(() => ops.recordPayment('s0', { months: ['2027-03'], amount: 1000, discount: -50, mode: 'Cash', date: D }), /discount/i);
  assert.equal(ledger.tail.length, tail); assert.equal(discountTotal(live('s0')), 0);
  const q = ops.recordPayment('s0', { months: ['2027-03'], amount: 1000, discount: 'not a number', mode: 'Cash', date: D });
  assert.equal(q.discount, undefined, 'a figure that is not a number is no discount');
});

test('a month already part-paid takes a smaller share, and the discount is on what is still owed', () => {
  hall();
  ops.recordPayment('s0', { months: ['2027-01'], amount: 400, mode: 'Cash', date: D });
  const p = ops.recordPayment('s0', { months: ['2027-01', '2027-02'], amount: 1440, discount: 160, mode: 'Cash', date: D });
  assert.deepEqual(p.alloc, { '2027-01': 600, '2027-02': 1000 }); assert.deepEqual(p.discBy, { '2027-01': 60, '2027-02': 100 });
  assert.deepEqual([paidMap(live('s0'))['2027-01'], paidMap(live('s0'))['2027-02']], [1000, 1000]);
  assert.throws(() => ops.recordPayment('s0', { months: ['2027-01', '2027-02'], amount: 1440, discount: 160, mode: 'Cash', date: D }), /discount/i, 'the same months cannot be paid in full twice');
});

test('a discount is taken off the months paid ahead only: a month already pending is paid at the full fee', () => {
  hall();
  const months = ['2026-10', '2027-01', '2027-02', '2027-03'], ahead = months.slice(1);
  const p = ops.recordPayment('s0', { months, amount: 3850, discount: 150, discountMonths: ahead, mode: 'Cash', date: D });
  assert.deepEqual(p.alloc, { '2026-10': 1000, '2027-01': 1000, '2027-02': 1000, '2027-03': 1000 }, 'all four months are settled at the full fee');
  assert.deepEqual(p.discBy, { '2027-01': 50, '2027-02': 50, '2027-03': 50 }, 'and the discount sits on the three months paid ahead, not on the pending one');
  assert.equal(earnedIn(p, '2026-10'), 1000); assert.equal(earnedIn(p, '2027-02'), 950);
  assert.equal(p.amount + p.discount, 4000);
});

test('the discount cannot be more than the months it is for owe, and those months must be among the ones being paid', () => {
  hall(); const months = ['2026-10', '2027-01', '2027-02'], tail = ledger.tail.length;
  assert.throws(() => ops.recordPayment('s0', { months, amount: 1000, discount: 2000, discountMonths: ['2027-01', '2027-02'], mode: 'Cash', date: D }), /discount/i, 'as much as the months ahead owe is a waiver, not a discount');
  assert.throws(() => ops.recordPayment('s0', { months, amount: 2900, discount: 100, discountMonths: ['2027-05'], mode: 'Cash', date: D }), /only be taken off months that are being paid/);
  assert.equal(ledger.tail.length, tail); assert.equal(live('s0').payments.length, 0);
  const ok = ops.recordPayment('s0', { months, amount: 2900, discount: 100, discountMonths: ['2027-01', '2027-02'], mode: 'Cash', date: D });
  assert.deepEqual(ok.discBy, { '2027-01': 50, '2027-02': 50 });
});

test('a month paid in full with nothing owing cannot carry a discount', () => {
  hall(); ops.recordPayment('s0', { months: ['2027-01'], amount: 1000, mode: 'Cash', date: D });
  assert.throws(() => ops.recordPayment('s0', { months: ['2027-01'], amount: 950, discount: 50, mode: 'Cash', date: D }), /discount/i);
});

test('a reason can be written, is tidied, and is kept short', () => {
  hall();
  const p = advance('s0', { discountNote: '  Paid   for\n the term  ' });
  assert.equal(p.discNote, 'Paid for the term');
  const q = ops.recordPayment('s1', { months: ['2027-01', '2027-02', '2027-03'], amount: 2850, discount: 150, mode: 'Cash', date: D, discountNote: 'x'.repeat(200) });
  assert.equal(q.discNote.length, 60);
});

test('voiding a discounted payment takes the discount away with it: the months owe again and nothing is given', () => {
  hall(); const p = advance();
  assert.equal(discountTotal(live('s0')), 150);
  ops.voidPayment('s0', p.id, 'entered twice');
  const s = live('s0');
  assert.equal(discountTotal(s), 0); assert.equal(feeSummary(s).totalPaid, 0);
  assert.deepEqual(['2027-01', '2027-02', '2027-03'].map((ym) => paidMap(s)[ym] || 0), [0, 0, 0]);
  assert.equal(earnedIn(s.payments[0], '2027-01'), 0, 'a voided payment earns nothing');
});

test('one Undo takes a discounted payment back completely, and Redo brings it back with its discount', () => {
  hall(); const s0 = copy(view(S)); advance();
  assert.equal(undo().ok, true); assert.ok(eq(noCounter(view(S)), noCounter(s0)));
  assert.equal(redo().ok, true); assert.equal(discountTotal(live('s0')), 150); assert.equal(live('s0').payments[0].discBy['2027-02'], 50);
});

test('a bank reference still works once only, with a discount or without', () => {
  hall(); advance('s0', { ref: '634500000001' });
  assert.throws(() => advance('s1', { ref: '634500000001' }), /already on receipt/);
});

test('a payment may carry a discount only through the screen\'s fields: nothing else about a plain payment changes', () => {
  hall(); const p = ops.recordPayment('s0', { months: ['2027-01'], amount: 1000, mode: 'Cash', date: D });
  assert.deepEqual(Object.keys(p).sort(), ['alloc', 'amount', 'by', 'date', 'id', 'mode', 'months', 'note', 'receiptNo'], 'a plain payment has exactly the fields it always had');
});

test('the discount tiers come back clean from a backup, and a backup without them gets none', () => {
  const s = emptyState();
  const hostile = { ...s, settings: { ...s.settings, advanceDiscounts: [{ months: 1, pct: 5 }, 'x', { months: 3, pct: 99 }, { months: 3, pct: 5.3 }, { months: 6, pct: 10 }, null] } };
  assert.deepEqual(normalize(hostile).settings.advanceDiscounts, [{ months: 3, pct: 5.5 }, { months: 6, pct: 10 }]);
  const old = copy(s); delete old.settings.advanceDiscounts;
  assert.deepEqual(normalize(old).settings.advanceDiscounts, []);
  assert.deepEqual(normalize({ ...s, settings: { ...s.settings, advanceDiscounts: 'lots' } }).settings.advanceDiscounts, []);
});

test('a damaged backup cannot turn a discount into extra money: only positive numbers count', () => {
  hall();
  const s = live('s0');
  s.payments.push({ id: 'x1', date: D, amount: 1000, mode: 'Cash', months: ['2027-01'], alloc: { '2027-01': 1000 }, discount: -500, discBy: { '2027-01': 'lots' }, note: '', receiptNo: 'SR-00001', by: 'Vaibhav' });
  s.payments.push({ id: 'x2', date: D, amount: 1000, mode: 'Cash', months: ['2027-02'], alloc: { '2027-02': 1000 }, discount: 'abc', discBy: [1, 2], note: '', receiptNo: 'SR-00002', by: 'Vaibhav' });
  assert.equal(discountTotal(s), 0);
  assert.equal(earnedIn(s.payments[0], '2027-01'), 1000); assert.equal(earnedIn(s.payments[1], '2027-02'), 1000);
  assert.equal(feeSummary(s).totalPaid, 2000);
});

test('the fee of a month is unchanged by a discount: it is a way of paying, not a change of fee', () => {
  hall(); const before = feeFor(live('s0'), '2027-02'); advance();
  assert.equal(feeFor(live('s0'), '2027-02'), before);
});
