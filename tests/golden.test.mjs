// Golden master. A scripted scenario runs through every write operation with a frozen clock and seeded randomness.
// The final state (ids replaced by stable tokens) and the numbers derived from it must stay identical when the core is
// refactored. Regenerate only for an intended change:  GOLDEN_UPDATE=1 node --test tests/golden.test.mjs
process.env.TZ = 'Asia/Kolkata';
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { S, emptyState, replaceState, undo, canUndo, DEFAULT_SETTINGS } from '../js/store.js';
import * as ops from '../js/ops.js';
import { feeSummary, hallStats, monthDueCollected, cashFlow, allPayments, allExpenses, churnList } from '../js/engine.js';

const GOLDEN = new URL('./golden/ops-scenario.json', import.meta.url);
const ID = /^(stu|pay|exp|wl|act|adm|rem|tab)_[0-9a-z]+$/;

/** Replace every generated id (values and object keys) by a token numbered in order of first appearance, and sort keys. */
export function canon(root) {
  const map = new Map(), tok = (s) => { if (!map.has(s)) map.set(s, `${s.split('_')[0]}#${map.size + 1}`); return map.get(s); };
  const scan = (v) => {
    if (Array.isArray(v)) v.forEach(scan);
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { if (ID.test(k)) tok(k); scan(x); }
    else if (typeof v === 'string' && ID.test(v)) tok(v);
  };
  const out = (v) => {
    if (Array.isArray(v)) return v.map(out);
    if (v && typeof v === 'object') { const o = {}; for (const k of Object.keys(v).map((k) => [ID.test(k) ? map.get(k) : k, k]).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))) o[k[0]] = out(v[k[1]]); return o; }
    return typeof v === 'string' && ID.test(v) ? map.get(v) : v;
  };
  scan(root); return out(root);
}

const prng = (seed) => () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

/** Runs the whole scenario on a fresh state and returns what must stay stable. */
export function runScenario() {
  mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-19T04:30:00Z') });
  const rnd = mock.method(Math, 'random', prng(20261219));
  const step = () => mock.timers.tick(60_000);
  try {
    const st = emptyState();
    st.settings = { ...DEFAULT_SETTINGS(), hallName: 'Test Hall', totalSeats: 10, feeDueDay: 10, defaultMonthlyFee: 600, admins: ['Vaibhav', 'Meera'], actingAs: 'Vaibhav' };
    replaceState(st);
    const D = '2026-12-19', Y = '2026-12-18';

    const asha = ops.admitStudent({ name: 'Asha Kulkarni', phone: '98765 43210', parentName: 'Mr Kulkarni', parentPhone: '9876500001', exam: 'UPSC', slots: [{ seat: 1, start: 8, end: 12 }], monthlyFee: 600, joinYm: '2026-10', notes: 'Early bird' },
      { months: ['2026-10', '2026-11'], amount: 1200, mode: 'UPI', date: '2026-11-02' }).student; step();
    const bala = ops.admitStudent({ name: 'Bala Menon', phone: '9123456780', exam: 'CA', slots: [{ seat: 1, start: 14, end: 18 }], monthlyFee: 800, joinYm: '2026-11' }).student; step();
    const chitra = ops.admitStudent({ name: 'Chitra Rao', phone: '9000011111', exam: 'MPSC', lang: 'mr', slots: [{ seat: 2, start: 6, end: 23 }], monthlyFee: 1000, joinYm: '2026-12', pinned: true },
      { months: ['2026-12'], amount: 400, mode: 'Cash', date: Y }).student; step();

    const p1 = ops.recordPayment(bala.id, { months: ['2026-11', '2026-12'], amount: 1600, mode: 'Cash', date: Y, note: 'two months' }); step();
    ops.voidPayment(bala.id, p1.id, 'Entered twice'); step();
    ops.recordPayment(bala.id, { months: ['2026-11'], amount: 500, mode: 'Bank', date: D }); step();
    ops.recordPayment(asha.id, { months: ['2026-12', '2027-01'], amount: 1500, mode: 'UPI', date: D }); step();
    ops.setFee(asha.id, 700, '2026-12'); step();

    ops.addSlot(asha.id, { seat: 3, start: 18, end: 20 }); step();
    ops.moveSlot(asha.id, 1, { seat: 4, start: 18, end: 20 }, 'Window seat', 'asked nicely'); step();
    ops.removeSlot(asha.id, 1); step();
    ops.applyMoves([{ sid: bala.id, idx: 0, toSeat: 5 }]); step();
    ops.editProfile(chitra.id, { name: 'Chitra R. Rao', phone: '90000 22222', parentName: 'Mrs Rao', notes: 'Prefers quiet', pinned: false }); step();

    ops.addWaitlist({ name: 'Dev Patil', phone: '9811122233', exam: 'SSC Exam', start: 8, end: 12, note: 'wants AC vent', lang: 'hi', followUp: '2026-12-22' }); step();
    ops.addWaitlist({ name: 'Esha Joshi', phone: '9822233344', exam: 'NEET/JEE/11th 12th', start: 6, end: 14 }); step();
    const [esha, dev] = S.waitlist.map((w) => w.id);
    ops.setWaitStatus(dev, 'ADMITTED'); ops.delWaitlist(esha); step();

    ops.markPresent(Y, asha.id); ops.markPresent(Y, bala.id); ops.markPresent(Y, bala.id, false); ops.markManyPresent(D, [asha.id, chitra.id]); ops.finishRollCall(Y); step();

    ops.addCategory('Stationery'); ops.addService('Window cleaning'); ops.toggleCleaner(D); ops.toggleService(D, 'Hall Sweeping & Mopping'); ops.toggleService(D, 'Hall Sweeping & Mopping');
    ops.addExpense(D, { service: 'Electricity / AC', amount: 2400, note: 'December bill', mode: 'UPI' }); ops.addExpense(Y, { service: 'Stationery', amount: 150, mode: 'Cash' });
    const ex = S.calendarLogs[Y].expenses[0].id; ops.delExpense(Y, ex);
    ops.addShift(D, { name: 'Vaibhav', inTime: '07:30', outTime: '14:15', note: 'morning' }); const sh = S.calendarLogs[D].adminLogs[0].id; ops.delShift(D, sh);
    ops.addReminder(D, { text: 'Call electrician', actionNote: '' }); const rm = S.calendarLogs[D].reminders[0].id; ops.setReminderNote(D, rm, 'asked for Monday'); ops.toggleReminder(D, rm);
    ops.addReminder(Y, { text: 'Order RO filter' }); ops.delReminder(Y, S.calendarLogs[Y].reminders[0].id);
    ops.delService('Window cleaning'); ops.delCategory('Stationery'); step();

    ops.closeDay(Y, { counted: 380, float: 0, note: 'short by 20' }); step();
    ops.saveSettings({ upiId: 'testhall@okaxis', upiName: 'Test Hall', rateCard: { enabled: true } }, 'Payment details updated'); ops.setSeatTags(2, ['Quiet corner']); ops.setSeatTags(9, ['Window']); ops.setSeatTags(9, []); step();

    ops.markLeft(bala.id, { date: '2026-12-15', reason: 'Exam over' }); step();
    ops.rejoin(bala.id, { slots: [{ seat: 6, start: 14, end: 18 }], joinYm: '2026-12', fee: 900 }); step();

    ops.deleteStudent(chitra.id);
    const wasUndoable = canUndo(); const label = undo(); step();
    ops.admitStudent({ name: 'Temp Student', phone: '9000000000', slots: [{ seat: 7, start: 6, end: 10 }], monthlyFee: 500, joinYm: '2026-12' }); ops.deleteStudent(S.students[0].id); step();

    const fees = Object.fromEntries(S.students.map((s) => { const f = feeSummary(s); return [s.name, { status: f.status, arrearsAmt: f.arrearsAmt, dueAmt: f.dueAmt, arrearMonths: f.arrearMonths, advance: f.advance, paidTill: f.paidTill, totalPaid: f.totalPaid, fee: f.fee }]; }));
    return {
      wasUndoable, label,
      state: canon(JSON.parse(JSON.stringify(S))),
      derived: canon({ fees, hall: hallStats(), month: monthDueCollected('2026-12'), cash: [cashFlow(Y), cashFlow(D)], payments: allPayments().length, voided: allPayments(true).length, expenses: allExpenses().length, churn: churnList().length }),
    };
  } finally { rnd.mock.restore(); mock.timers.reset(); }
}

test('the golden scenario produces the stored state and numbers', () => {
  const got = runScenario();
  assert.equal(got.wasUndoable, true); assert.equal(got.label, 'Deleted Chitra R. Rao');
  assert.ok(got.state.students.some((s) => s.name === 'Chitra R. Rao'), 'undo brought the deleted student back');
  const text = `${JSON.stringify({ state: got.state, derived: got.derived }, null, 1)}\n`;
  if (process.env.GOLDEN_UPDATE === '1' || !existsSync(GOLDEN)) { writeFileSync(GOLDEN, text); console.log('golden file written'); return; }
  assert.equal(text, readFileSync(GOLDEN, 'utf8'), 'state drifted from tests/golden/ops-scenario.json');
});

test('the scenario is deterministic (two runs give the same result)', () => {
  assert.deepEqual(runScenario().state, runScenario().state);
});
