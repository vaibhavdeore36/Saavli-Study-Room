// Overdue aging, collection efficiency and the next-month forecast: exact numbers on a small hand-made hall, plus properties on the demo hall.
process.env.TZ = 'Asia/Kolkata';
import test from 'node:test';
import assert from 'node:assert/strict';
import { S, ledger, emptyState, replaceState, commit, DEFAULT_SETTINGS } from '../js/store.js';
import { GENESIS } from '../js/core/journal.js';
import { feeSummary } from '../js/engine.js';
import { buildDemo } from '../js/demo.js';
import { ymAdd } from '../js/util.js';
import { BUCKETS, bucketOf, dueDate, aging, narrow, collection, usuallyLate, recovery, forecast } from '../js/lib/receivables.js';

const NOW = '2026-12-22T06:00:00Z'; // 22 Dec 2026, 11:30 in India
const TODAY = '2026-12-22';
const stu = (id, name, o) => ({ id, name, phone: '', exam: 'UPSC', status: o.status || 'ACTIVE', slots: [{ seat: 1, start: 8, end: 12 }], monthlyFee: o.fee || 1000, feePlan: o.plan || [{ from: o.from, fee: o.fee || 1000 }], spells: [{ from: o.from, to: o.to || null }], priorExtra: 0, legacy: [], notes: '', pinned: false, seatHistory: [], payments: [], ...(o.status === 'LEFT' ? { leftDate: `${o.to}-20`, leftReason: 'Test' } : {}) });
const paid = (s, ...list) => { for (const [date, ym, amount = 1000, more = {}] of list) s.payments.push({ id: `${s.id}_p${s.payments.length}`, date, amount, mode: 'UPI', months: [ym], alloc: { [ym]: amount }, receiptNo: `SR-${s.id}-${s.payments.length}`, note: '', ...more }); return s; };
function hall(students, { dueDay = 5 } = {}) {
  const st = emptyState(); st.settings = { ...DEFAULT_SETTINGS(), feeDueDay: dueDay, totalSeats: 10, actingAs: 'Tester', admins: ['Tester'] }; st.students = students;
  replaceState(st); ledger.reset({ seq: 0, hash: GENESIS }, []); ledger.rebase(S); commit('load'); // commit also refreshes the engine's cache
}
const time = (t) => t.mock.timers.enable({ apis: ['Date'], now: Date.parse(NOW) });

/** The small hall used for the exact numbers (today 22 Dec 2026, due day the 5th, fee 1000 unless stated). */
function smallHall() {
  const A = paid(stu('A', 'Asha', { from: '2026-06' }), ['2026-06-03', '2026-06'], ['2026-07-04', '2026-07'], ['2026-08-02', '2026-08'], ['2026-09-05', '2026-09'], ['2026-10-01', '2026-10']); // Nov and Dec unpaid
  const B = paid(stu('B', 'Bala', { from: '2026-09' }), ['2026-09-02', '2026-09'], ['2026-10-04', '2026-10'], ['2026-11-03', '2026-11', 400], ['2026-12-20', '2026-12']); // Nov part paid, Dec paid 15 days late
  const C = paid(stu('C', 'Chitra', { from: '2026-06', to: '2026-09', status: 'LEFT' }), ['2026-06-02', '2026-06'], ['2026-07-03', '2026-07']); // left owing Aug and Sep
  const D = paid(stu('D', 'Dev', { from: '2026-12' }), ['2026-12-02', '2026-12']);
  const E = paid(stu('E', 'Esha', { from: '2026-10' }), ['2026-10-03', '2026-10'], ['2026-11-20', '2026-11']); // Nov paid 15 days late, Dec unpaid
  const F = stu('F', 'Farid', { from: '2026-12', fee: 1500 }); // nothing paid
  return [A, B, C, D, E, F];
}

test('the due date stays inside short months, and the age groups cover every overdue age', () => {
  assert.equal(dueDate('2026-12', 5), '2026-12-05'); assert.equal(dueDate('2027-02', 31), '2027-02-28'); assert.equal(dueDate('2028-02', 31), '2028-02-29');
  assert.deepEqual([0, 1, 30, 31, 60, 61, 90, 91, 400].map((d) => bucketOf(d)?.id ?? null), [null, 'd30', 'd30', 'd60', 'd60', 'd90', 'd90', 'd90p', 'd90p']);
  assert.equal(BUCKETS.length, 4);
});

test('overdue aging: exact amounts per age group, oldest students first', (t) => {
  time(t); hall(smallHall());
  const a = aging();
  assert.deepEqual(a.byBucket.map((b) => [b.id, b.amount, b.bills, b.students]), [['d30', 3500, 3, 3], ['d60', 1600, 2, 2], ['d90', 0, 0, 0], ['d90p', 2000, 2, 1]]);
  assert.deepEqual([a.total, a.bills, a.students, a.soon.amount, a.left.amount, a.left.students], [7100, 7, 5, 0, 2000, 1]);
  assert.deepEqual(a.rows.map((r) => [r.s.id, r.days, r.amount, r.bucket, r.left]), [['C', 139, 2000, 'd90p', true], ['A', 47, 2000, 'd60', false], ['B', 47, 600, 'd60', false], ['F', 17, 1500, 'd30', false], ['E', 17, 1000, 'd30', false]]);
  assert.deepEqual(a.rows[1].months.map((m) => [m.ym, m.bal, m.days]), [['2026-11', 1000, 47], ['2026-12', 1000, 17]]);
  assert.equal(a.today, TODAY);
});

test('narrowing to an age group keeps only the bills in that group, and the amounts add up to the group', (t) => {
  time(t);
  for (const make of [smallHall, () => buildDemo().students]) {
    if (make === smallHall) hall(make()); else { replaceState(buildDemo()); commit('demo'); }
    const a = aging();
    for (const b of a.byBucket) {
      const rows = narrow(a.rows, [b.id]);
      assert.equal(rows.reduce((n, r) => n + r.amount, 0), b.amount, `${b.id}: the students' amounts add up to the group`);
      assert.equal(rows.length, b.students, `${b.id}: as many students as the group says`);
      assert.equal(rows.reduce((n, r) => n + r.months.length, 0), b.bills);
      assert.ok(rows.every((r) => r.months.every((m) => bucketOf(m.days).id === b.id) && r.bucket === b.id && r.total >= r.amount), `${b.id}: only bills of that age`);
      assert.ok(rows.every((r, i) => !i || rows[i - 1].days >= r.days), 'oldest first');
    }
    const two = narrow(a.rows, ['d90', 'd90p']);
    assert.equal(two.reduce((n, r) => n + r.amount, 0), a.byBucket[2].amount + a.byBucket[3].amount);
    assert.equal(narrow(a.rows, []), a.rows, 'no filter means everyone');
    assert.equal(narrow(a.rows, ['d30', 'd60', 'd90', 'd90p']).reduce((n, r) => n + r.amount, 0), a.total, 'all groups together are everything');
  }
  hall(smallHall());
  const rows = narrow(aging().rows, ['d60']);
  assert.deepEqual(rows.map((r) => [r.s.id, r.amount, r.total, r.days, r.oldest]), [['A', 1000, 2000, 47, '2026-11'], ['B', 600, 600, 47, '2026-11']], 'A also owes December, which is younger, so only November is counted here');
});

test('with the due day on the 25th the December fees are "coming up", not overdue, and the age groups shift', (t) => {
  time(t); hall(smallHall(), { dueDay: 25 });
  const a = aging();
  assert.deepEqual(a.byBucket.map((b) => [b.id, b.amount, b.bills, b.students]), [['d30', 1600, 2, 2], ['d60', 0, 0, 0], ['d90', 1000, 1, 1], ['d90p', 1000, 1, 1]]);
  assert.deepEqual([a.total, a.soon.amount, a.soon.students], [3600, 3500, 3]);
  assert.deepEqual(a.rows.map((r) => [r.s.id, r.days]), [['C', 119], ['A', 27], ['B', 27]]);
});

test('a fee that falls due today is coming up, and is overdue from tomorrow', (t) => {
  time(t);
  hall([stu('D', 'Dev', { from: '2026-12' })], { dueDay: 22 });
  let a = aging();
  assert.deepEqual([a.total, a.bills, a.students, a.soon.amount, a.soon.students], [0, 0, 0, 1000, 1], 'due on the 22nd, today is the 22nd: still on time');
  hall([stu('D', 'Dev', { from: '2026-12' })], { dueDay: 21 });
  a = aging();
  assert.deepEqual([a.total, a.bills, a.students, a.soon.amount, a.rows[0].days, a.rows[0].bucket], [1000, 1, 1, 0, 1, 'd30'], 'due on the 21st: one day overdue');
});

test('aging agrees with the fee engine to the rupee, for the small hall and for the demo hall', (t) => {
  time(t);
  for (const make of [smallHall, () => buildDemo().students]) {
    if (make === smallHall) hall(make()); else { replaceState(buildDemo()); commit('demo'); }
    const engine = S.students.reduce((n, s) => n + feeSummary(s).arrearsAmt, 0), a = aging();
    assert.equal(a.total, engine, 'overdue total = the engine\'s arrears, students who left included');
    assert.equal(a.byBucket.reduce((n, b) => n + b.amount, 0), a.total, 'the age groups add up');
    assert.equal(a.rows.reduce((n, r) => n + r.amount, 0), a.total, 'so do the students');
    assert.equal(a.rows.filter((r) => !r.left && feeSummary(r.s).status !== 'ARREARS').length, 0, 'every active student listed is in arrears on the Fees screen too');
    assert.ok(a.rows.every((r, i) => !i || a.rows[i - 1].days >= r.days), 'oldest first');
  }
  assert.ok(aging().students > 3, 'the demo hall has several students in arrears, so this was a real comparison');
});

test('void payments count for nothing, overpaying is capped, a fee change applies from its month', (t) => {
  time(t);
  const V = paid(stu('V', 'Void', { from: '2026-11' }), ['2026-11-03', '2026-11', 1000, { voided: true }], ['2026-12-02', '2026-12']); // November\'s payment was voided
  const O = paid(stu('O', 'Over', { from: '2026-11' }), ['2026-11-03', '2026-11', 2500]); // pays far more than the fee for November
  const P = paid(stu('P', 'Plan', { from: '2026-09', plan: [{ from: '2026-09', fee: 800 }, { from: '2026-11', fee: 1200 }] }), ['2026-09-02', '2026-09', 800], ['2026-10-02', '2026-10', 800]);
  hall([V, O, P]);
  const a = aging();
  // P: November and December at the new fee of 1200. V: only November, the voided payment does not count. O: November is settled and
  // the extra 1500 paid for it is not used to hide December.
  assert.deepEqual(a.rows.map((r) => [r.s.id, r.amount, r.months.map((m) => m.ym).join()]), [['P', 2400, '2026-11,2026-12'], ['V', 1000, '2026-11'], ['O', 1000, '2026-12']]);
  assert.equal(a.total, S.students.reduce((n, s) => n + feeSummary(s).arrearsAmt, 0));
  const nov = collection().rows.find((r) => r.ym === '2026-11'); // V (voided), O (2500 for 1000) and P (1200, unpaid)
  assert.deepEqual([nov.billed, nov.onTime, nov.later, nov.owed], [3200, 1000, 0, 2200], 'the voided payment is not counted as collected here either');
});

test('collection efficiency: paid by the due date, paid later, still owed', (t) => {
  time(t); hall(smallHall());
  const c = collection(), row = (ym) => c.rows.find((r) => r.ym === ym);
  const pick = (r) => [r.billed, r.onTime, r.later, r.owed, r.students];
  assert.deepEqual(pick(row('2026-11')), [3000, 400, 1000, 1600, 3]);
  assert.equal(row('2026-11').lateDays, 15000, 'one thousand rupees, fifteen days late');
  assert.deepEqual(pick(row('2026-08')), [2000, 1000, 0, 1000, 2]);
  assert.deepEqual(pick(row('2026-12')), [5500, 1000, 1000, 3500, 5]); assert.equal(row('2026-12').open, true, 'the current month is still open');
  assert.deepEqual(c.rows.map((r) => r.ym), ['2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12']);
  assert.deepEqual(c.hall, { months: 6, billed: 15000, onTimePct: 69, paidPct: 76, avgDaysLate: 15 }, 'finished months only: 10400 of 15000 on time');
  for (const r of c.rows) assert.equal(r.onTime + r.later + r.owed, r.billed, `${r.ym} adds up`);
});

test('on the due day is on time; on the last day of the month is still in the month; the day after is not', (t) => {
  time(t);
  const T = paid(stu('T', 'Tight', { from: '2026-09' }), ['2026-09-05', '2026-09'], ['2026-10-31', '2026-10'], ['2026-11-30', '2026-11'], ['2026-12-01', '2026-12']);
  const U = paid(stu('U', 'Under', { from: '2026-09' }), ['2026-10-01', '2026-09'], ['2026-11-06', '2026-10'], ['2026-12-01', '2026-11']); // September paid on 1 Oct, October on 6 Nov
  hall([T, U]);
  const row = (ym) => collection().rows.find((r) => r.ym === ym), pick = (r) => [r.onTime, r.byEnd, r.later, r.owed];
  assert.deepEqual(pick(row('2026-09')), [1000, 1000, 1000, 0], 'T on the 5th is on time; U on 1 October is late and after the month');
  assert.deepEqual(pick(row('2026-10')), [0, 1000, 2000, 0], 'T on the 31st is in the month but not on time; U on 6 November is after the month');
  assert.deepEqual(pick(row('2026-11')), [0, 1000, 2000, 0], 'T on the 30th is in the month; U on 1 December is not');
});

test('students who are usually late are found, those who left or have little history are not', (t) => {
  time(t);
  const L = paid(stu('L', 'Latecomer', { from: '2026-07' }), ['2026-07-12', '2026-07'], ['2026-08-10', '2026-08'], ['2026-09-03', '2026-09'], ['2026-10-14', '2026-10'], ['2026-11-09', '2026-11'], ['2026-12-02', '2026-12']);
  const G = paid(stu('G', 'Good', { from: '2026-07' }), ['2026-07-02', '2026-07'], ['2026-08-02', '2026-08'], ['2026-09-02', '2026-09'], ['2026-10-02', '2026-10'], ['2026-11-02', '2026-11'], ['2026-12-02', '2026-12']);
  const X = paid(stu('X', 'Gone', { from: '2026-07', to: '2026-10', status: 'LEFT' }), ['2026-07-12', '2026-07'], ['2026-08-12', '2026-08'], ['2026-09-12', '2026-09'], ['2026-10-12', '2026-10']);
  const N = paid(stu('N', 'New', { from: '2026-10' }), ['2026-10-20', '2026-10'], ['2026-11-20', '2026-11']); // late twice, but only two months of history
  const M = paid(stu('M', 'Half', { from: '2026-06' }), ['2026-06-02', '2026-06'], ['2026-07-09', '2026-07'], ['2026-08-02', '2026-08'], ['2026-09-09', '2026-09'], ['2026-10-02', '2026-10'], ['2026-11-09', '2026-11'], ['2026-12-02', '2026-12']); // late in exactly 3 of 6
  hall([L, G, X, N, M]);
  const u = usuallyLate();
  assert.deepEqual(u.map((x) => [x.s.id, x.n, x.late, x.avgDays]), [['L', 5, 4, 6], ['M', 6, 3, 4]], 'L is late in 4 of 5 finished months (7, 5, 9 and 4 days after the 5th = 6 on average); M in exactly half of 6, which counts');
  assert.deepEqual(usuallyLate({ limit: 1 }).map((x) => x.s.id), ['L'], 'the list can be cut short');
});

test('a student who has not paid at all is usually late, but has no average delay to report', (t) => {
  time(t);
  hall([stu('U', 'Unpaid', { from: '2026-09' })]);
  assert.deepEqual(usuallyLate().map((x) => [x.s.id, x.n, x.late, x.avgDays]), [['U', 3, 3, null]]);
});

test('recovery: how much of what was overdue a month earlier came in during that month', (t) => {
  time(t);
  const Z = paid(stu('Z', 'Zed', { from: '2026-09' }), ['2026-12-01', '2026-09'], ['2026-10-02', '2026-10'], ['2026-11-04', '2026-11'], ['2026-12-03', '2026-12']); // September is paid on 1 December
  hall([Z]);
  const r = recovery();
  // 23 Sep: September (due the 5th) is unpaid: 1000 owed, nothing comes in by 23 Oct.  23 Oct: September owed, nothing by 22 Nov.
  // 22 Nov: September owed, and 1000 comes in on 1 Dec.  Pooled: 3000 was overdue, 1000 came in.
  assert.equal(r.bills, 3); assert.ok(Math.abs(r.rate - 1 / 3) < 1e-9);
  hall([paid(stu('Y', 'Why', { from: '2026-12' }), ['2026-12-02', '2026-12'])]);
  assert.deepEqual(recovery(), { rate: null, bills: 0, samples: 3 }, 'nothing was ever overdue: no rate to give');
});

test('recovery looks 30 days ahead: a payment exactly 30 days after counts, one day later does not', (t) => {
  time(t);
  const k = (id) => paid(stu(id, id, { from: '2026-09' }), ['2026-11-22', '2026-09'], ['2026-10-02', '2026-10'], ['2026-11-02', '2026-11'], ['2026-12-02', '2026-12']); // September is paid on 22 November
  hall([k('K1'), k('K2')]);
  // 22 Nov: already paid, not counted.  23 Oct: September owed, and paid on 22 Nov = within 30 days: 1000 of 1000.  23 Sep: owed, nothing within 30 days: 0 of 1000.
  assert.deepEqual(recovery(), { rate: 0.5, bills: 4, samples: 3 });
  // a bill part-paid before the sample date: only what is still owed then counts, and only what comes in afterwards
  const m = (id) => paid(stu(id, id, { from: '2026-09' }), ['2026-09-03', '2026-09', 400], ['2026-11-10', '2026-09', 600], ['2026-10-02', '2026-10'], ['2026-11-02', '2026-11'], ['2026-12-02', '2026-12']);
  hall([m('M1'), m('M2')]);
  // 23 Oct: 600 still owed, paid on 10 Nov = 600 of 600.  23 Sep: 600 owed, nothing in the next 30 days.  22 Nov: all paid.  Two students: 1200 of 2400.
  assert.deepEqual(recovery(), { rate: 0.5, bills: 4, samples: 3 });
});

test('recovery needs at least three overdue bills to give a rate, and a bill is not overdue on its own due date', (t) => {
  time(t);
  hall([stu('W', 'Wren', { from: '2026-11' }), stu('K', 'Kay', { from: '2026-11' })]); // November is unpaid for both: overdue on 22 Nov only (not yet on 23 Oct or 23 Sep)
  assert.deepEqual(recovery(), { rate: null, bills: 2, samples: 3 }, 'two bills are too few to call a rate');
  hall([stu('W', 'Wren', { from: '2026-11' })], { dueDay: 22 }); // November falls due on 22 Nov, exactly 30 days ago: not yet overdue that day
  assert.deepEqual(recovery(), { rate: null, bills: 0, samples: 3 });
});

test('forecast: exact when the hall is one student with a known habit', (t) => {
  time(t);
  const X = paid(stu('X', 'Xena', { from: '2026-08' }), ['2026-08-03', '2026-08'], ['2026-09-04', '2026-09'], ['2026-10-03', '2026-10'], ['2026-11-20', '2026-11'], ['2026-12-02', '2026-12']);
  hall([X]);
  const f = forecast();
  assert.deepEqual([f.ym, f.label, f.billed, f.students, f.history, f.confidence], ['2027-01', 'Jan 2027', 1000, 1, 4, 'good']);
  assert.deepEqual([f.hallOnTimePct, f.hallByEndPct], [75, 100]);
  assert.deepEqual([f.onTime, f.byEnd], [750, 1000], 'by the due date: (3 + 2 x 0.75) / 6; by the end of the month: (4 + 2 x 1) / 6');
  assert.deepEqual(f.old, { overdue: 0, rate: null, expected: null, bills: 0 });
  assert.deepEqual(f.cash, { cautious: 750, likely: 1000 });
});

test('forecast: a reliable payer counts for more than a late one, and the two balance out exactly', (t) => {
  time(t);
  const mk = (id, day) => paid(stu(id, id, { from: '2026-08' }), ...['2026-08', '2026-09', '2026-10', '2026-11'].map((ym) => [`${ym}-${day}`, ym]), [`2026-12-${day}`, '2026-12']);
  hall([mk('P', '03'), mk('Q', '15')]); // P pays on the 3rd, Q on the 15th: always inside the month, never by the due date
  const f = forecast();
  assert.equal(f.billed, 2000); assert.equal(f.onTime, 1000, 'hall rate 50%: P (4 + 1) / 6 and Q (0 + 1) / 6 of 1000 each');
  assert.equal(f.byEnd, 2000);
});

test('forecast: a student with little history is pulled towards the hall average, one with a long record is trusted more', (t) => {
  time(t);
  const P = paid(stu('P', 'Punctual', { from: '2026-08' }), ...['2026-08', '2026-09', '2026-10', '2026-11', '2026-12'].map((ym) => [`${ym}-02`, ym])); // four finished months, all on time
  const R = paid(stu('R', 'Recent', { from: '2026-11' }), ['2026-11-20', '2026-11'], ['2026-12-02', '2026-12']); // one finished month, paid late
  hall([P, R]);
  const f = forecast(); // hall: 4 of 5 bills on time = 0.8. P: (4 + 2 x 0.8) / 6 = 0.9333.  R: (0 + 2 x 0.8) / (1 + 2) = 0.5333.
  assert.deepEqual([f.hallOnTimePct, f.onTime, f.byEnd, f.billed], [80, 1467, 2000, 2000]);
});

test('forecast: next month\'s fee follows the fee plan, leavers are left out, and a young hall says so', (t) => {
  time(t);
  const P = paid(stu('P', 'Plan', { from: '2026-09', plan: [{ from: '2026-09', fee: 800 }, { from: '2027-01', fee: 1200 }] }), ['2026-09-02', '2026-09', 800], ['2026-10-02', '2026-10', 800], ['2026-11-02', '2026-11', 800], ['2026-12-02', '2026-12', 800]);
  const G = paid(stu('G', 'Gone', { from: '2026-09', to: '2026-12', status: 'LEFT' }), ['2026-09-02', '2026-09'], ['2026-10-02', '2026-10'], ['2026-11-02', '2026-11'], ['2026-12-02', '2026-12']);
  const H = paid(stu('H', 'Half-gone', { from: '2026-09', status: 'LEFT' }), ['2026-09-02', '2026-09'], ['2026-10-02', '2026-10']); // marked as left, but the record still has an open spell
  hall([P, G, H]);
  const f = forecast(); assert.deepEqual([f.billed, f.students], [1200, 1]);
  hall([paid(stu('N', 'Newest', { from: '2026-12' }), ['2026-12-02', '2026-12'])]);
  const y = forecast(); assert.deepEqual([y.billed, y.students, y.history, y.confidence, y.onTime, y.byEnd, y.cash], [1000, 1, 0, 'none', null, null, null]);
  hall([]); const e = forecast(); assert.deepEqual([e.billed, e.students, e.confidence], [0, 0, 'none']);
  assert.deepEqual([aging().total, collection().rows.length, usuallyLate().length], [0, 0, 0]);
});

test('forecast: a month paid in part on time counts as late, and a month paid in part by the end counts as after the month', (t) => {
  time(t);
  const Q = paid(stu('Q', 'Quick', { from: '2026-09' }), ['2026-09-02', '2026-09'], ['2026-10-03', '2026-10', 500], ['2026-10-20', '2026-10', 500], ['2026-11-03', '2026-11'], ['2026-12-02', '2026-12']);
  const R = paid(stu('R', 'Rare', { from: '2026-09' }), ['2026-09-03', '2026-09', 500], ['2026-10-10', '2026-09', 500], ['2026-10-03', '2026-10'], ['2026-11-03', '2026-11'], ['2026-12-02', '2026-12']);
  hall([Q, R]);
  const f = forecast();
  assert.deepEqual([f.hallOnTimePct, f.hallByEndPct], [83, 92], 'hall: 5000 of 6000 by the due date, 5500 of 6000 by the end of the month');
  // Q was fully on time in 2 of 3 months and fully in the month in 3 of 3; R in 2 of 3 and 2 of 3. Each is pulled towards the hall by 2 months' worth.
  // by the due date: 1000 x (2 + 2 x 5/6) / 5 for each = 733.33 + 733.33;  by the end: 1000 x (3 + 2 x 11/12) / 5 + 1000 x (2 + 2 x 11/12) / 5 = 966.67 + 766.67
  assert.deepEqual([f.onTime, f.byEnd], [1467, 1733]);
});

test('forecast leaves out students whose stay has not begun, or has ended, by next month', (t) => {
  time(t);
  const A = paid(stu('A', 'Active', { from: '2026-09' }), ['2026-09-02', '2026-09'], ['2026-10-02', '2026-10'], ['2026-11-02', '2026-11'], ['2026-12-02', '2026-12']);
  const B = stu('B', 'Booked', { from: '2027-02' }); // booked ahead for February
  const C = paid(stu('C', 'Closed', { from: '2026-09', to: '2026-12' }), ['2026-09-02', '2026-09'], ['2026-10-02', '2026-10'], ['2026-11-02', '2026-11'], ['2026-12-02', '2026-12']); // stay ends in December, not marked as left
  hall([A, B, C]);
  const f = forecast(); assert.deepEqual([f.billed, f.students], [1000, 1]);
});

test('forecast says how much history it rests on: none, low, fair or good', (t) => {
  time(t);
  const seen = [['2026-12', 0, 'none'], ['2026-11', 1, 'low'], ['2026-10', 2, 'fair'], ['2026-09', 3, 'fair'], ['2026-08', 4, 'good'], ['2026-06', 6, 'good']].map(([from, n, c]) => {
    hall([paid(stu('S', 'Steady', { from }), ...Array.from({ length: n }, (_, i) => [`${ymAdd(from, i)}-02`, ymAdd(from, i)]))]);
    const f = forecast(); return [from, f.history, f.confidence, f.billed];
  });
  assert.deepEqual(seen, [['2026-12', 0, 'none', 1000], ['2026-11', 1, 'low', 1000], ['2026-10', 2, 'fair', 1000], ['2026-09', 3, 'fair', 1000], ['2026-08', 4, 'good', 1000], ['2026-06', 6, 'good', 1000]]);
  hall([stu('S', 'Steady', { from: '2026-12' })]);
  const f = forecast();
  assert.deepEqual([f.onTime, f.byEnd, f.cash, f.hallOnTimePct], [null, null, null, null], 'with no finished month there is nothing to base a number on');
});

test('forecast carries the share of old dues that usually comes back', (t) => {
  time(t);
  // R pays late but always eventually: each month's fee arrives about 20 days after the due date
  const R = paid(stu('R', 'Rhea', { from: '2026-06' }), ...['2026-06', '2026-07', '2026-08', '2026-09', '2026-10'].map((ym) => [`${ym}-25`, ym]));
  hall([R]); // November and December are unpaid today
  const f = forecast(), r = recovery();
  assert.ok(r.rate > 0 && r.rate <= 1, `rate ${r.rate}`); assert.equal(f.old.overdue, 2000); assert.equal(f.old.expected, Math.round(2000 * r.rate));
  assert.equal(f.cash.likely, f.byEnd + f.old.expected); assert.equal(f.cash.cautious, f.onTime + f.old.expected);
});

test('the numbers are sane on the demo hall, and nothing is changed by asking', (t) => {
  time(t); replaceState(buildDemo()); commit('demo');
  const before = JSON.stringify(S), a = aging(), c = collection(), f = forecast(), u = usuallyLate();
  assert.equal(JSON.stringify(S), before, 'reading never writes');
  assert.ok(f.billed > 0 && f.students > 0 && f.onTime <= f.byEnd && f.byEnd <= f.billed, JSON.stringify(f));
  assert.ok(f.hallOnTimePct >= 0 && f.hallOnTimePct <= f.hallByEndPct && f.hallByEndPct <= 100);
  assert.ok(c.hall.onTimePct >= 0 && c.hall.onTimePct <= c.hall.paidPct && c.hall.paidPct <= 100, JSON.stringify(c.hall));
  for (const r of c.rows) { assert.equal(r.onTime + r.later + r.owed, r.billed); assert.ok(r.onTime <= r.byEnd && r.byEnd <= r.onTime + r.later, `${r.ym}: by the due date <= by month end <= everything paid`); }
  assert.ok(u.every((x) => x.s.status !== 'LEFT' && x.late / x.n >= 0.5));
  assert.ok(a.total >= 0 && Number.isFinite(f.cash.cautious) && f.cash.cautious <= f.cash.likely);
});
