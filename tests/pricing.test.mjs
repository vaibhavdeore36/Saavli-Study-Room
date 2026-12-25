// The price lab: what a change of fees does to the income, where the hall breaks even, and applying a change in one undoable step.
// Exact numbers on a hand-made hall of 30 paying students (10 at 600, 15 at 800, 5 at 1000), plus properties on the demo hall.
process.env.TZ = 'Asia/Kolkata';
import test from 'node:test';
import assert from 'node:assert/strict';
import { S, ledger, emptyState, replaceState, commit, undo, redo, canUndo, undoLabel, DEFAULT_SETTINGS } from '../js/store.js';
import * as ops from '../js/ops.js';
import { monthlyRunRate, feeFor, feeSummary } from '../js/engine.js';
import { GENESIS, view } from '../js/core/journal.js';
import { copy, eq } from '../js/core/diff.js';
import { explain, classify } from '../js/core/explain.js';
import { buildDemo } from '../js/demo.js';
import { buildMessage } from '../js/views/msg.js';
import { ladder, newFee, whatIf, startFor, plan, movement, loggedCosts, breakEven, DAYS } from '../js/lib/pricing.js';

const NOW = '2026-12-22T06:00:00Z'; // 22 Dec 2026, 11:30 in India
const TODAY = '2026-12-22';
const time = (t) => t.mock.timers.enable({ apis: ['Date'], now: Date.parse(NOW) });
const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-6, `${msg || ''} ${a} is not ${b}`);
const stu = (id, name, o = {}) => ({ id, name, phone: '', parentName: '', parentPhone: '', exam: 'UPSC', status: o.status || 'ACTIVE', slots: [{ seat: 1, start: 8, end: 12 }], monthlyFee: o.fee ?? 1000, feePlan: o.plan || [{ from: o.from || '2026-05', fee: o.fee ?? 1000 }], spells: [{ from: o.from || '2026-05', to: o.to || null }], priorExtra: 0, legacy: [], notes: '', pinned: false, seatHistory: [], payments: [], lang: 'en', ...(o.status === 'LEFT' ? { leftDate: `${o.to}-20`, leftReason: 'Test' } : {}) });
const paid = (s, ym, amount = 600) => { s.payments.push({ id: `${s.id}_p${s.payments.length}`, date: `${ym}-03`, amount, mode: 'UPI', months: [ym], alloc: { [ym]: amount }, receiptNo: `SR-${s.id}-${s.payments.length}`, note: '' }); return s; };
function hall(students, extra = {}) {
  const st = emptyState(); st.settings = { ...DEFAULT_SETTINGS(), feeDueDay: 5, totalSeats: 10, actingAs: 'Tester', admins: ['Tester'], ...(extra.settings || {}) }; st.students = students; if (extra.calendarLogs) st.calendarLogs = extra.calendarLogs;
  replaceState(st); ledger.reset({ seq: 0, hash: GENESIS }, []); ledger.rebase(S); commit('load'); // commit also refreshes the engine's cache
}
/** 30 paying students, one on no fee, two who left. Today is 22 Dec 2026. */
function thirty() {
  const list = [];
  for (let i = 1; i <= 30; i++) list.push(stu(`S${String(i).padStart(2, '0')}`, `Student ${i}`, { fee: i <= 10 ? 600 : i <= 25 ? 800 : 1000, from: i === 1 ? '2026-08' : i === 2 ? '2026-11' : '2026-05' }));
  list.push(stu('G', 'Gita Free', { fee: 0 }), stu('L1', 'Leaver One', { fee: 600, status: 'LEFT', from: '2026-05', to: '2026-10' }), stu('L2', 'Leaver Two', { fee: 800, status: 'LEFT', from: '2026-05', to: '2026-11' }));
  return list;
}
const live = (sid) => S.students.find((s) => s.id === sid);
const entryOf = (op) => [...ledger.tail].reverse().find((e) => e.op === op);

/* ---------------------------------------------------------------- who pays what */

test('the ladder groups the paying students by fee, leaves out leavers, and adds up to the Revenue tab\'s run-rate', (t) => {
  time(t); hall(thirty());
  const L = ladder({ today: TODAY });
  assert.deepEqual(L.rungs.map((r) => [r.fee, r.n, r.income]), [[600, 10, 6000], [800, 15, 12000], [1000, 5, 5000]]);
  assert.deepEqual([L.students, L.free, L.income], [30, 1, 23000]);
  assert.equal(L.rungs[0].ids.length, 10);
  assert.equal(L.income, monthlyRunRate(), 'the same figure the Revenue tab shows');
  hall([]); assert.deepEqual(ladder({ today: TODAY }), { rungs: [], free: 0, students: 0, income: 0 });
});

test('a new fee: an amount is added as typed, a percentage is rounded to ₹10, and a fee never goes below zero', () => {
  assert.equal(newFee(600, { kind: 'amount', value: 100 }), 700);
  assert.equal(newFee(600, { kind: 'amount', value: -100 }), 500);
  assert.equal(newFee(600, { kind: 'amount', value: -9999 }), 0);
  assert.equal(newFee(600, { kind: 'percent', value: 10 }), 660);
  assert.equal(newFee(600, { kind: 'percent', value: 8 }), 650, '648 rounds to 650');
  assert.equal(newFee(650, { kind: 'percent', value: 10 }), 720, '715 rounds up to 720');
  assert.equal(newFee(600, { kind: 'percent', value: -100 }), 0);
  assert.equal(newFee(600, { kind: 'percent', value: 8 }, 1), 648, 'no rounding when asked for none');
  assert.equal(newFee(600), 600); assert.equal(newFee(600, { kind: 'amount', value: 'abc' }), 600);
});

/* ---------------------------------------------------------------- what if the fee changes */

test('a rise of ₹100 for everyone: the gain, who can leave, and the picture for three leavers', (t) => {
  time(t); hall(thirty());
  const w = whatIf({ change: { kind: 'amount', value: 100 }, moved: 3, today: TODAY });
  assert.deepEqual([w.dir, w.n, w.now, w.next, w.gain, w.base], ['up', 30, 23000, 26000, 3000, 23000]);
  near(w.avgNew, 26000 / 30, 'average new fee');
  assert.deepEqual(w.rows, [{ fee: 600, n: 10, to: 700 }, { fee: 800, n: 15, to: 900 }, { fee: 1000, n: 5, to: 1100 }]);
  assert.equal(w.breakEven, 3, '3 leavers still leave the hall ahead; a 4th does not');
  assert.deepEqual([w.pick.k, w.pick.delta, w.pick.income], [3, 400, 23400]);
  assert.deepEqual(w.scenarios.map((x) => x.delta), [3000, 2133, 1267, 400, -467, -1333], 'each leaver takes the average new fee, about ₹867');
  assert.equal(w.scenarios[3].delta >= 0 && w.scenarios[4].delta < 0, true);
});

test('the answer for k leavers always lies between losing the k cheapest and the k dearest students', (t) => {
  time(t); hall(thirty());
  const w = whatIf({ change: { kind: 'amount', value: 100 }, moved: 30, today: TODAY });
  const to = w.rows.flatMap((r) => Array(r.n).fill(r.to)).sort((a, b) => a - b);
  assert.equal(w.scenarios.length, 31, 'moved up to everyone is shown');
  for (const x of w.scenarios) {
    const cheapest = to.slice(0, x.k).reduce((a, b) => a + b, 0), dearest = to.slice(to.length - x.k).reduce((a, b) => a + b, 0);
    assert.ok(x.delta >= w.gain - dearest - 1 && x.delta <= w.gain - cheapest + 1, `k=${x.k}: ${x.delta}`);
  }
  assert.equal(w.scenarios[30].income, 0, 'if everyone leaves there is no income');
});

test('only some fees: the others are left out, and the income of the whole hall is still the base', (t) => {
  time(t); hall(thirty());
  const w = whatIf({ change: { kind: 'amount', value: 100 }, rungs: [600], moved: 1, today: TODAY });
  assert.deepEqual([w.n, w.now, w.next, w.gain, w.base, w.breakEven], [10, 6000, 7000, 1000, 23000, 1]);
  assert.deepEqual(w.pick, { k: 1, delta: 300, income: 23300, pct: 300 / 23000 });
  const none = whatIf({ change: { kind: 'amount', value: 100 }, rungs: [], moved: 3, today: TODAY });
  assert.deepEqual([none.n, none.gain, none.breakEven, none.pick.delta, none.pick.income], [0, 0, 0, 0, 23000], 'nothing chosen: nothing moves and nothing breaks');
  assert.equal(whatIf({ change: { kind: 'amount', value: 100 }, rungs: [700], today: TODAY }).n, 0, 'a fee nobody pays selects nobody');
});

test('a percentage rise is rounded per fee and worked out like any other', (t) => {
  time(t); hall(thirty());
  const w = whatIf({ change: { kind: 'percent', value: 10 }, today: TODAY });
  assert.deepEqual(w.rows.map((r) => r.to), [660, 880, 1100]);
  assert.deepEqual([w.next, w.gain, w.breakEven], [25300, 2300, 2]);
});

test('a cut costs money until enough students join: the break-even is the number who must come', (t) => {
  time(t); hall(thirty());
  const w = whatIf({ change: { kind: 'amount', value: -100 }, moved: 5, today: TODAY });
  assert.deepEqual([w.dir, w.gain, w.next], ['down', -3000, 20000]);
  near(w.avgNew, 20000 / 30);
  assert.equal(w.breakEven, 5, 'at 667 each, 4 students bring 2667 (short of 3000) and 5 bring 3333');
  assert.deepEqual([w.scenarios[4].delta, w.scenarios[5].delta], [-333, 333]);
  assert.equal(w.pick.delta, 333);
  assert.equal(whatIf({ change: { kind: 'amount', value: -100 }, moved: 999, today: TODAY }).moved, 200, 'a cut can bring many, but not an endless number');
});

test('no change at all, and out-of-range numbers, stay sane', (t) => {
  time(t); hall(thirty());
  const same = whatIf({ change: { kind: 'amount', value: 0 }, moved: 2, today: TODAY });
  assert.deepEqual([same.dir, same.gain, same.breakEven, same.pick.delta], ['same', 0, 0, -1533], 'two leavers with no rise cost about ₹767 each');
  assert.equal(whatIf({ moved: 99, today: TODAY }).moved, 30, 'no more leavers than students');
  assert.equal(whatIf({ moved: -4, today: TODAY }).moved, 0); assert.equal(whatIf({ moved: NaN, today: TODAY }).moved, 0);
  for (const w of [same, whatIf({ change: { kind: 'percent', value: -100 }, today: TODAY }), whatIf({ change: { kind: 'amount', value: 'x' }, today: TODAY })]) for (const x of w.scenarios) assert.ok(Number.isFinite(x.delta) && Number.isFinite(x.income));
  hall([]); const empty = whatIf({ today: TODAY }); assert.deepEqual([empty.n, empty.base, empty.breakEven, empty.dir], [0, 0, 0, 'same']);
});

/* ---------------------------------------------------------------- when a new fee starts */

/** P paid January and February ahead, Q paid half of January, R has a fee change planned for March, T pays nothing yet, U left. */
const sample = () => [
  paid(paid(stu('P', 'Paid Ahead', { fee: 600 }), '2027-01'), '2027-02'), paid(stu('Q', 'Part Paid', { fee: 600 }), '2027-01', 300),
  stu('R', 'Has A Plan', { plan: [{ from: '2026-05', fee: 600 }, { from: '2027-03', fee: 700 }], fee: 600 }), stu('T', 'Plain', { fee: 800 }), stu('U', 'Gone', { fee: 600, status: 'LEFT', to: '2026-10' }),
];

test('a new fee starts in the first month the student has not paid in full, so months paid ahead keep their price', (t) => {
  time(t); hall(sample());
  const [P, Q, , T] = S.students;
  assert.equal(startFor(P, '2027-01'), '2027-03'); assert.equal(startFor(P, '2027-02'), '2027-03'); assert.equal(startFor(P, '2027-04'), '2027-04');
  assert.equal(startFor(Q, '2027-01'), '2027-01', 'half paid is not paid');
  assert.equal(startFor(T, '2027-01'), '2027-01');
});

test('the plan: who changes, from when, who paid ahead, who already has a later change planned', (t) => {
  time(t); hall(sample());
  const before = JSON.stringify(S);
  const p = plan({ change: { kind: 'amount', value: 100 }, from: '2027-01', today: TODAY });
  assert.deepEqual(p.items.map((i) => [i.sid, i.fee, i.to, i.from, i.ahead]), [['P', 600, 700, '2027-03', true], ['Q', 600, 700, '2027-01', false], ['T', 800, 900, '2027-01', false]]);
  assert.deepEqual(p.kept.map((k) => k.s.id), ['R']); assert.equal(p.gain, 300);
  assert.deepEqual(p.months, [{ ym: '2027-01', n: 2 }, { ym: '2027-03', n: 1 }]);
  assert.equal(JSON.stringify(S), before, 'planning writes nothing');
  assert.equal(plan({ change: { kind: 'amount', value: 100 }, today: TODAY }).from, '2027-01', 'by default from next month');
  assert.deepEqual(plan({ change: { kind: 'amount', value: 0 }, from: '2027-01', today: TODAY }).items, [], 'no change, nothing to do');
  assert.deepEqual(plan({ change: { kind: 'amount', value: 100 }, rungs: [800], from: '2027-01', today: TODAY }).items.map((i) => i.sid), ['T']);
});

test('with nobody paid ahead, the plan and the what-if agree on the gain', (t) => {
  time(t); hall(thirty());
  const p = plan({ change: { kind: 'amount', value: 100 }, from: '2027-01', today: TODAY });
  assert.equal(p.items.length, 30); assert.equal(p.gain, whatIf({ change: { kind: 'amount', value: 100 }, today: TODAY }).gain);
  assert.deepEqual(p.months, [{ ym: '2027-01', n: 30 }]);
});

/* ---------------------------------------------------------------- how the hall has moved, and what it costs */

test('how many students usually leave and join in a month', (t) => {
  time(t); hall(thirty());
  const m = movement({ today: TODAY, months: 6 });
  assert.equal(m.months, 6); near(m.left, 2 / 6); near(m.joined, 2 / 6); near(m.members, 190 / 6); near(m.leftPct, (2 / 6) / (190 / 6));
  hall([]); assert.equal(movement({ today: TODAY }), null, 'no students, nothing to say');
  hall([stu('A', 'New', { from: '2026-12' })]); assert.equal(movement({ today: TODAY }), null, 'a hall with no finished month yet');
});

test('logged costs: the average of the last finished months that have expenses, never the month in progress', (t) => {
  time(t);
  const ex = (service, amount) => ({ id: service + amount, service, amount, mode: 'Cash' });
  hall(thirty(), { calendarLogs: { '2026-06-03': { expenses: [ex('Rent', 99999)] }, '2026-09-04': { expenses: [ex('Rent', 18000)] }, '2026-10-05': { expenses: [ex('Rent', 15000)] }, '2026-10-20': { expenses: [ex('Fan', 2000)] }, '2026-11-05': { expenses: [ex('Rent', 20000)] }, '2026-12-01': { expenses: [ex('Rent', 5000)] } } });
  const c = loggedCosts({ today: TODAY });
  assert.deepEqual([c.avg, c.months], [18333, 3]);
  assert.deepEqual(c.list, [{ ym: '2026-11', total: 20000 }, { ym: '2026-10', total: 17000 }, { ym: '2026-09', total: 18000 }]);
  assert.deepEqual(loggedCosts({ today: TODAY, months: 1 }).avg, 20000);
  hall(thirty()); assert.deepEqual(loggedCosts({ today: TODAY }), { avg: null, months: 0, list: [] });
});

test('break-even: what a seat-hour costs and earns, how full the hall must be, how many students, and what is left', (t) => {
  time(t); hall(thirty());
  const b = breakEven({ cost: 18333, today: TODAY });
  assert.deepEqual([b.income, b.students, b.cap, b.used, b.margin, b.spare, b.needStudents, b.reachable], [23000, 30, 170, 124, 4667, 6, 24, true]);
  near(b.util, 124 / 170); near(b.avgFee, 23000 / 30);
  near(b.costPerSeatHour, 18333 / (170 * DAYS)); near(b.earnPerHour, 23000 / (124 * DAYS)); near(b.idleHours, 46);
  near(b.needOcc, 18333 / (23000 / (124 / 170)), 'occupancy to break even'); assert.ok(b.needOcc < b.util, 'the hall is fuller than it needs to be');
  near(b.perPoint, 23000 / ((124 / 170) * 100));
  assert.equal(b.bump.gain, 3000); near(b.bump.needOcc, 18333 / (26000 / (124 / 170))); assert.ok(b.bump.needOcc < b.needOcc, 'a rise lowers the bar');
  const loss = breakEven({ cost: 30000, today: TODAY });
  assert.deepEqual([loss.margin, loss.spare, loss.needStudents], [-7000, -10, 40], '10 more students at the average fee would close the gap');
  assert.equal(loss.needStudents - loss.students, -loss.spare, 'two ways of counting agree');
  const impossible = breakEven({ cost: 100000, today: TODAY }); assert.equal(impossible.reachable, false); assert.ok(impossible.needOcc > 1);
  assert.equal(breakEven({ cost: 0, today: TODAY }), null); assert.equal(breakEven({ today: TODAY }), null); assert.equal(breakEven({ cost: -5, today: TODAY }), null);
  hall([]); const none = breakEven({ cost: 1000, today: TODAY }); assert.deepEqual([none.needOcc, none.needStudents, none.spare, none.perPoint], [null, null, null, null], 'an empty hall: no division by zero');
});

/* ---------------------------------------------------------------- the demo hall */

test('on the demo hall the numbers hold together', (t) => {
  time(t); replaceState(buildDemo()); ledger.reset({ seq: 0, hash: GENESIS }, []); ledger.rebase(S); commit('load');
  const L = ladder({ today: TODAY });
  assert.equal(L.income, monthlyRunRate()); assert.equal(L.rungs.reduce((a, r) => a + r.n, 0), L.students);
  const far = '2027-06', c = { kind: 'amount', value: 100 }, w = whatIf({ change: c, today: TODAY }), p = plan({ change: c, from: far, today: TODAY });
  assert.equal(w.gain, 100 * L.students); assert.equal(p.items.length, L.students); assert.equal(p.gain, w.gain, 'far enough ahead that nobody has paid up to there');
  assert.ok(w.breakEven >= 0 && w.breakEven < w.n);
  const soon = plan({ change: c, from: '2027-01', today: TODAY }); assert.ok(soon.items.every((i) => i.from >= '2027-01') && soon.items.length === L.students - soon.kept.length);
  const be = breakEven({ cost: Math.round(L.income * 0.6), today: TODAY }); assert.ok(be.needOcc > 0 && be.needOcc < 1 && be.needStudents < L.students);
  assert.ok(movement({ today: TODAY }) !== null);
});

/* ---------------------------------------------------------------- applying a change */

const asItems = (p) => p.items.map((i) => ({ sid: i.sid, fee: i.to, from: i.from }));

test('applying: each student gets a fee entry from their start month, history stays, and one Undo takes everything back', (t) => {
  time(t); hall(thirty()); const s0 = copy(view(S));
  const p = plan({ change: { kind: 'amount', value: 100 }, from: '2027-01', today: TODAY });
  assert.equal(ops.applyFeeChange(asItems(p)), 30);
  assert.deepEqual(live('S01').feePlan, [{ from: '2026-08', fee: 600 }, { from: '2027-01', fee: 700 }]);
  assert.deepEqual([feeFor(live('S01'), '2026-12'), feeFor(live('S01'), '2027-01'), live('S01').monthlyFee], [600, 700, 600], 'this month is untouched; the fee shown now is still the old one');
  assert.equal(feeFor(live('S26'), '2027-03'), 1100); assert.equal(live('G').feePlan.length, 1, 'a student on no fee is not touched');
  assert.equal(live('L1').feePlan.length, 1, 'nor one who left');
  assert.equal(undoLabel(), 'Fee change for 30 students');
  assert.equal(undo().ok, true); assert.ok(eq(view(S), s0), 'one Undo and every fee is as it was');
  assert.equal(redo().ok, true); assert.equal(feeFor(live('S01'), '2027-01'), 700);
});

test('applying from this month changes the fee shown now; paid months keep their receipts', (t) => {
  time(t); hall([paid(stu('A', 'Asha', { fee: 600, from: '2026-12' }), '2026-12'), stu('B', 'Bala', { fee: 600, from: '2026-12' })]);
  const p = plan({ change: { kind: 'amount', value: 100 }, from: '2026-12', today: TODAY });
  assert.deepEqual(p.items.map((i) => [i.sid, i.from]), [['A', '2027-01'], ['B', '2026-12']], 'Asha paid December already, so hers starts in January');
  ops.applyFeeChange(asItems(p));
  assert.equal(live('B').monthlyFee, 700, 'the fee shown now follows'); assert.equal(live('A').monthlyFee, 600);
  assert.equal(feeSummary(live('A')).arrearsAmt, 0, 'nobody who paid is suddenly in arrears');
  assert.equal(live('A').payments[0].amount, 600);
});

test('applying can move the default fee and the rate card in the same step', (t) => {
  time(t); hall(thirty(), { settings: { defaultMonthlyFee: 600, rateCard: { enabled: true, tiers: [{ upTo: 4, fee: 400 }, { upTo: 8, fee: 600 }] } } });
  const s0 = copy(view(S)), p = plan({ change: { kind: 'amount', value: 100 }, from: '2027-01', today: TODAY });
  ops.applyFeeChange(asItems(p), { settings: { defaultMonthlyFee: 700, rateCard: { tiers: [{ upTo: 4, fee: 500 }, { upTo: 8, fee: 700 }] } }, text: 'Raise of ₹100 for 30 students from Jan 2027' });
  assert.deepEqual([S.settings.defaultMonthlyFee, S.settings.rateCard.enabled, S.settings.rateCard.tiers.map((x) => x.fee)], [700, true, [500, 700]]);
  assert.equal(entryOf('fees').text, 'Raise of ₹100 for 30 students from Jan 2027');
  assert.equal(undo().ok, true); assert.ok(eq(view(S), s0), 'the settings come back with the fees');
});

test('applying skips what it cannot do and says so by returning how many it changed', (t) => {
  time(t); hall(thirty()); const seq = ledger.head.seq, undoable = canUndo();
  assert.equal(ops.applyFeeChange([]), 0);
  assert.equal(ops.applyFeeChange([{ sid: 'nobody', fee: 700, from: '2027-01' }, { sid: 'S01', fee: -5, from: '2027-01' }, { sid: 'S01', fee: NaN, from: '2027-01' }, { sid: 'S01', fee: 700, from: '2027-13' }, { sid: 'S01', fee: 700, from: 'soon' }]), 0);
  assert.equal(ledger.head.seq, seq, 'nothing was written'); assert.equal(canUndo(), undoable);
  assert.equal(ops.applyFeeChange([{ sid: 'nobody', fee: 700, from: '2027-01' }, { sid: 'S01', fee: 700.4, from: '2027-01' }]), 1);
  assert.deepEqual(live('S01').feePlan.at(-1), { from: '2027-01', fee: 700 }, 'whole rupees');
});

test('applying twice for the same month replaces the entry instead of stacking another', (t) => {
  time(t); hall(thirty());
  ops.applyFeeChange([{ sid: 'S01', fee: 700, from: '2027-01' }]); ops.applyFeeChange([{ sid: 'S01', fee: 750, from: '2027-01' }]);
  assert.deepEqual(live('S01').feePlan, [{ from: '2026-08', fee: 600 }, { from: '2027-01', fee: 750 }]);
});

test('History tells it in plain words and counts it under Money', (t) => {
  time(t); hall(thirty());
  ops.applyFeeChange([{ sid: 'S01', fee: 700, from: '2027-01' }, { sid: 'S02', fee: 700, from: '2027-01' }], { text: 'Raise of ₹100 for 2 students from Jan 2027' });
  const e = entryOf('fees'); assert.deepEqual([e.kind, e.op], ['change', 'fees']);
  const c = classify(e); assert.equal(c.icon, 'coins'); assert.ok(c.groups.includes('money'));
  const say = (x) => explain(x, { S, strict: true }).lines.map((l) => `${l.label}: ${l.from ?? ''} → ${l.to ?? l.text ?? ''}`).join('|');
  assert.match(say(e), /Fee schedule: ₹600 from Aug 2026 → ₹600 from Aug 2026, ₹700 from Jan 2027/);
  ops.saveSettings({ monthlyCost: 25000 }, 'Monthly costs for planning set to ₹25,000');
  assert.match(say(entryOf('settings')), /Monthly costs \(for planning\):.*₹25,000/);
});

// ids as the app makes them (stu_ + 13 characters), so the size of the journal entry is realistic
const bigHall = (n) => hall(Array.from({ length: n }, (_, i) => stu(`stu_${i.toString(36).padStart(13, '0')}`, `Student ${i}`, { fee: 600 + (i % 3) * 200 })));
test('the biggest change one step allows is still one undoable step, never a checkpoint that cannot be undone', (t) => {
  time(t); bigHall(ops.FEE_CHANGE_MAX);
  const p = plan({ change: { kind: 'amount', value: 100 }, from: '2027-01', today: TODAY }); assert.equal(p.items.length, ops.FEE_CHANGE_MAX);
  assert.equal(ops.applyFeeChange(asItems(p)), ops.FEE_CHANGE_MAX);
  const e = entryOf('fees'); assert.equal(e.kind, 'change', 'a change, not a restore point');
  assert.ok(JSON.stringify(e.ch).length < 200_000, `the entry is ${JSON.stringify(e.ch).length} bytes, so there is room under the journal's 300 KB limit`);
  assert.equal(undo().ok, true); assert.equal(live(p.items[0].sid).feePlan.length, 1); assert.equal(live(p.items.at(-1).sid).feePlan.length, 1);
});

test('more students than one undoable step can hold are refused, and nothing is written', (t) => {
  time(t); bigHall(ops.FEE_CHANGE_MAX + 1);
  const p = plan({ change: { kind: 'amount', value: 100 }, from: '2027-01', today: TODAY }), before = JSON.stringify(S.students.map((s) => s.feePlan)), seq = ledger.head.seq, steps = canUndo() ? undoLabel() : '';
  assert.equal(p.items.length, ops.FEE_CHANGE_MAX + 1);
  assert.equal(ops.applyFeeChange(asItems(p)), 0);
  assert.equal(JSON.stringify(S.students.map((s) => s.feePlan)), before); assert.equal(ledger.head.seq, seq, 'no journal entry'); assert.equal(canUndo() ? undoLabel() : '', steps, 'no new Undo step');
  assert.equal(ops.applyFeeChange(asItems(p).slice(0, ops.FEE_CHANGE_MAX)), ops.FEE_CHANGE_MAX, 'the first 1,000 go through'); assert.equal(undo().ok, true);
});

test('the fee-change notice says what the fee will be and from when, in each language', (t) => {
  time(t); hall(thirty()); ops.applyFeeChange([{ sid: 'S11', fee: 900, from: '2027-01' }]);
  const s = live('S11'); s.lang = 'en';
  assert.equal(buildMessage('feeNotice', s, { lang: 'en' }), 'Namaste Student, From Jan 2027, the monthly fee at Saavli Study Room will be ₹900 (it is ₹800 now). Thank you for studying with us. - Saavli Study Room');
  assert.match(buildMessage('feeNotice', s, { lang: 'mr' }), /Jan 2027 पासून .* ₹900 होईल \(सध्या ₹800\)/);
  assert.match(buildMessage('feeNotice', s, { lang: 'hi' }), /Jan 2027 से .* ₹900 होगी \(अभी ₹800\)/);
});
