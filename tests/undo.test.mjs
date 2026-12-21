// Multi-step undo and redo: a change is undone by applying the inverse of its journal patch.
process.env.TZ = 'Asia/Kolkata';
import test from 'node:test';
import assert from 'node:assert/strict';
import { S, ledger, emptyState, replaceState, commit, undo, redo, canUndo, canRedo, undoHandle, undoLabel, redoLabel, DEFAULT_SETTINGS } from '../js/store.js';
import * as ops from '../js/ops.js';
import { GENESIS, view, verifyChain, verifyDeep } from '../js/core/journal.js';
import { copy, eq, applyPatch } from '../js/core/diff.js';

const D = '2026-12-19';
function fresh() {
  const st = emptyState(); st.settings = { ...DEFAULT_SETTINGS(), hallName: 'Test Hall', totalSeats: 10, defaultMonthlyFee: 600, admins: ['Vaibhav'], actingAs: 'Vaibhav' };
  replaceState(st); ledger.reset({ seq: 0, hash: GENESIS }, []); ledger.rebase(S);
  commit('erase'); // a replaced state empties both stacks
  const a = ops.admitStudent({ name: 'Asha', phone: '9000000001', slots: [{ seat: 1, start: 8, end: 12 }], monthlyFee: 600, joinYm: '2026-12' }).student;
  const b = ops.admitStudent({ name: 'Bala', phone: '9000000002', slots: [{ seat: 2, start: 8, end: 12 }], monthlyFee: 600, joinYm: '2026-12' }).student;
  return { a, b };
}
const pay = (s, month = '2026-12', amount = 600) => ops.recordPayment(s.id, { months: [month], amount, mode: 'Cash', date: D });
/** The state without the receipt counter, which an undo deliberately leaves where it is. */
const noCounter = (v) => { const c = copy(v); c.settings.receiptSeq = 0; return c; };

test('undo steps back through several changes and redo walks forward again', () => {
  const { a, b } = fresh(); const s0 = copy(view(S));
  pay(a); const s1 = copy(view(S)); pay(b); const s2 = copy(view(S)); pay(a, '2027-01'); const s3 = copy(view(S));
  assert.deepEqual([canUndo(), canRedo(), undoLabel()], [true, false, 'Payment']);
  assert.equal(undo().ok, true); assert.ok(eq(noCounter(view(S)), noCounter(s2)), 'after one undo: as after the second payment');
  assert.equal(undo().ok, true); assert.ok(eq(noCounter(view(S)), noCounter(s1)), 'after two undos: as after the first payment');
  assert.equal(undo().ok, true); assert.ok(eq(noCounter(view(S)), noCounter(s0)), 'after three: as before any payment');
  assert.deepEqual([canUndo(), canRedo(), redoLabel()], [false, true, 'Payment']);
  assert.equal(undo().reason, 'nothing');
  for (let i = 0; i < 3; i++) assert.equal(redo().ok, true);
  assert.ok(eq(view(S), s3), 'redo brings back the state after the third payment, receipt numbers included');
  assert.deepEqual([canUndo(), canRedo()], [true, false]);
});

test('an undone receipt keeps its number, so the next receipt never repeats it', () => {
  const { a } = fresh(); const p = pay(a); undo(); const q = pay(a);
  assert.notEqual(q.receiptNo, p.receiptNo); assert.equal(S.students.find((s) => s.id === a.id).payments.length, 1);
});

test('undo reverts only what that change touched; work done since stays', () => {
  const { a } = fresh(); pay(a); const h = undoHandle();
  ops.addExpense(D, { service: 'Electricity / AC', amount: 100, mode: 'Cash' }); ops.markPresent(D, a.id);
  assert.equal(undo(h).ok, true);
  assert.equal(S.students.find((s) => s.id === a.id).payments.length, 0);
  assert.equal(S.calendarLogs[D].expenses.length, 1, 'the expense entered afterwards is still there');
  assert.ok(S.attendance[D][a.id], 'and so is the attendance mark');
});

test('an undo that would overwrite a later change is refused, and works once that change is undone', () => {
  const { a } = fresh(); const p = pay(a); const h1 = undoHandle(); ops.voidPayment(a.id, p.id, 'typo');
  const before = copy(S), stack = undoLabel();
  const r = undo(h1); assert.equal(r.ok, false); assert.equal(r.reason, 'conflict'); assert.ok(r.conflicts.length > 0);
  assert.ok(eq(S, before), 'a refused undo changes nothing, not even the audit list'); assert.equal(undoLabel(), stack);
  assert.equal(undo().ok, true, 'the void goes first');
  assert.equal(undo(h1).ok, true, 'then the payment itself');
  assert.equal(S.students.find((s) => s.id === a.id).payments.length, 0);
  assert.equal(undo(h1).reason, 'nothing', 'a handle that was already used does nothing');
});

test('a new change ends the redo chain', () => {
  const { a, b } = fresh(); pay(a); undo(); assert.equal(canRedo(), true);
  pay(b); assert.equal(canRedo(), false); assert.equal(redo().reason, 'nothing');
});

test('replacing the whole state clears undo and redo', () => {
  const { a } = fresh(); pay(a); undo(); pay(a, '2027-01'); assert.equal(canUndo(), true);
  replaceState(copy(S)); commit('restore'); assert.deepEqual([canUndo(), canRedo()], [false, false]);
});

test('undoing a removal puts the item back where it was', () => {
  fresh(); for (const n of ['W1', 'W2', 'W3']) ops.addWaitlist({ name: n, phone: '9000000009', exam: 'SSC Exam', start: 8, end: 12 });
  const ids = S.waitlist.map((w) => w.id); ops.delWaitlist(ids[1]); assert.equal(S.waitlist.length, 2);
  assert.equal(undo().ok, true); assert.deepEqual(S.waitlist.map((w) => w.id), ids);
});

test('undoing a deleted student restores the record, payments and seat history', () => {
  const { a } = fresh(); pay(a); const before = copy(view(S)); ops.deleteStudent(a.id);
  assert.equal(S.students.some((s) => s.id === a.id), false); assert.equal(undo().ok, true);
  assert.ok(eq(view(S), before));
});

test('undo and redo are journaled with the audit trail, and the history still verifies and replays', () => {
  const { a, b } = fresh(); const initial = copy(view(S)), seq0 = ledger.head.seq;
  pay(a); pay(b); undo(); redo(); undo();
  const mine = ledger.tail.filter((e) => e.seq > seq0);
  assert.deepEqual(mine.map((e) => e.kind), ['change', 'change', 'undo', 'redo', 'undo']);
  assert.deepEqual(mine.map((e) => e.op), ['pay', 'pay', 'undo', 'undo', 'undo']);
  assert.deepEqual(mine.slice(2).map((e) => e.text), ['Undid: Payment', 'Redid: Payment', 'Undid: Payment']);
  assert.equal(mine[2].of, mine[1].seq); assert.equal(mine[3].of, mine[1].seq); assert.equal(mine[4].of, mine[3].seq);
  assert.ok(S.activity.some((x) => x.type === 'undo' && x.text === 'Undid: Payment'), 'the audit list keeps the undone payment and says it was undone');
  assert.equal(verifyChain(ledger.tail).ok, true);
  const t = copy(initial); for (const e of mine) if (e.ch) assert.equal(applyPatch(t, e.ch).ok, true);
  assert.ok(eq(t, view(S)), 'replaying every entry, undos included, gives the current state');
});

test('the first change of a new day is followed by a checkpoint, and it can still be undone and redone', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-19T04:30:00Z') });
  const { a, b } = fresh();
  pay(a); assert.equal(ledger.tail.at(-1).kind, 'change', 'the same day as the last checkpoint: no new one');
  t.mock.timers.tick(24 * 3600 * 1000); // the app stayed open past midnight
  const p = pay(b); const last = ledger.tail.at(-1), before = ledger.tail.at(-2);
  assert.deepEqual([before.kind, before.op, last.kind], ['change', 'pay', 'checkpoint'], 'the change, then the checkpoint that vouches for the state after it');
  assert.equal(canUndo(), true); assert.equal(undoLabel(), 'Payment');
  assert.equal(undo().ok, true, 'undo works on the change, not on the checkpoint');
  assert.equal(S.students.find((s) => s.id === b.id).payments.length, 0);
  assert.equal(canRedo(), true); assert.equal(redo().ok, true);
  assert.equal(S.students.find((s) => s.id === b.id).payments.length, 1); assert.equal(S.students.find((s) => s.id === b.id).payments[0].id, p.id);
  const n = ledger.tail.filter((e) => e.kind === 'checkpoint').length;
  pay(a, '2027-01'); assert.equal(ledger.tail.filter((e) => e.kind === 'checkpoint').length, n, 'only the first change of the day adds a checkpoint');
  assert.equal(verifyChain(ledger.tail).ok, true);
  assert.equal(verifyDeep(ledger.tail, S).ok, true, 'and the data still agrees with the history');
});
