// Saving what a bank statement shows: payments in one step, receipts tied to their credits, credits set aside.
// Every one is undoable, shows up in History in plain words, and a bank reference can sit on one receipt only.
process.env.TZ = 'Asia/Kolkata';
import test from 'node:test';
import assert from 'node:assert/strict';
import { S, ledger, emptyState, replaceState, commit, undo, redo, canUndo, undoLabel, DEFAULT_SETTINGS } from '../js/store.js';
import * as ops from '../js/ops.js';
import { receiptByRef } from '../js/engine.js';
import { GENESIS, view, verifyChain } from '../js/core/journal.js';
import { copy, eq, applyPatch } from '../js/core/diff.js';
import { explain, classify, touches } from '../js/core/explain.js';
import { matchAll } from '../js/lib/matching.js';

const D = '2026-12-10';
const stu = (id, name, from = '2025-01') => ({ id, name, phone: '', parentName: '', parentPhone: '', exam: 'UPSC', status: 'ACTIVE', slots: [{ seat: 1, start: 8, end: 12 }], monthlyFee: 1000, feePlan: [{ from, fee: 1000 }], spells: [{ from, to: null }], priorExtra: 0, legacy: [], notes: '', pinned: false, seatHistory: [], payments: [] });
function hall(n = 2) {
  const st = emptyState(); st.settings = { ...DEFAULT_SETTINGS(), totalSeats: 60, feeDueDay: 5, actingAs: 'Vaibhav', admins: ['Vaibhav'] };
  st.students = Array.from({ length: n }, (_, i) => stu(`s${i}`, ['Asha Kulkarni', 'Bala Rao'][i] || `Student ${i}`));
  replaceState(st); ledger.reset({ seq: 0, hash: GENESIS }, []); ledger.rebase(S); commit('load');
}
const item = (sid, o = {}) => ({ sid, months: ['2026-12'], amount: 1000, date: D, mode: 'UPI', ref: '634500000001', payer: 'ASHA K', ...o });
const live = (sid) => S.students.find((s) => s.id === sid);
/** The state without the receipt counter, which an undo deliberately leaves where it is. */
const noCounter = (v) => { const c = copy(v); c.settings.receiptSeq = 0; return c; };
const entryOf = (op) => [...ledger.tail].reverse().find((e) => e.op === op);

test('several credits are recorded in one step and one Undo takes them all back', () => {
  hall(); const s0 = copy(view(S));
  const made = ops.recordFromStatement([item('s0'), item('s1', { ref: 'SBIN52612057891234', mode: 'Bank', payer: '  BALA    R ', amount: 1500 })]);
  assert.equal(made.length, 2);
  assert.deepEqual(made.map((p) => [p.ref, p.payer, p.src, p.mode, p.amount]), [['634500000001', 'ASHA K', 'stmt', 'UPI', 1000], ['SBIN52612057891234', 'BALA R', 'stmt', 'Bank', 1500]]);
  assert.deepEqual(made.map((p) => p.receiptNo), ['SR-00001', 'SR-00002'], 'each gets an ordinary receipt number');
  assert.equal(made[0].note, 'Bank statement');
  assert.equal(undoLabel(), '2 payments from a statement');
  assert.match(S.activity.find((a) => a.type === 'stmt').text, /^Recorded 2 payments worth ₹2,500 from a bank statement$/);
  assert.equal(undo().ok, true); assert.ok(eq(noCounter(view(S)), noCounter(s0)), 'one Undo and the hall is as it was');
  assert.equal(redo().ok, true); assert.equal(live('s0').payments.length + live('s1').payments.length, 2);
  assert.equal(receiptByRef('634500000001').s.id, 's0');
});

test('a single credit is told in plain words and belongs to that student\'s history', () => {
  hall(); const [p] = ops.recordFromStatement([item('s0', { amount: 800 })]);
  const e = entryOf('stmt');
  assert.deepEqual([e.kind, e.op, e.ref], ['change', 'stmt', 's0']);
  assert.equal(e.text, '₹800 from Asha Kulkarni (UPI), found in the bank statement');
  assert.equal(undoLabel(), 'Payment from statement');
  assert.equal(touches(e, 's0'), true); assert.equal(touches(e, 's1'), false);
  assert.equal(p.ref, '634500000001');
});

test('a bank reference sits on one receipt only: a repeat is skipped, in the same list or later', () => {
  hall();
  const made = ops.recordFromStatement([item('s0'), item('s1', { amount: 1000 })]); // the same reference twice in one list
  assert.equal(made.length, 1); assert.equal(live('s1').payments.length, 0);
  const seq = ledger.head.seq;
  assert.deepEqual(ops.recordFromStatement([item('s1')]), [], 'later, from another statement');
  assert.equal(ledger.head.seq, seq, 'nothing was recorded, so nothing is in the journal either');
  // a fingerprint key is a reference like any other
  assert.equal(ops.recordFromStatement([item('s1', { ref: 'hk3j2f9a', amount: 700 })]).length, 1);
  assert.equal(ops.recordFromStatement([item('s0', { ref: 'hk3j2f9a', amount: 700 })]).length, 0);
  // without a reference nothing can be compared: two such payments are two payments
  assert.equal(ops.recordFromStatement([item('s0', { ref: undefined, payer: '' }), item('s0', { ref: undefined, payer: '' })]).length, 2);
  assert.equal(Object.hasOwn(live('s0').payments[0], 'ref'), false, 'no empty reference is stored');
});

test('a voided receipt gives its reference back, so a mistake can be corrected', () => {
  hall(); const [p] = ops.recordFromStatement([item('s0')]);
  assert.equal(receiptByRef(p.ref).p.id, p.id);
  ops.voidPayment('s0', p.id, 'wrong student');
  assert.equal(receiptByRef(p.ref), null);
  assert.equal(ops.recordFromStatement([item('s1')]).length, 1, 'the same credit can now go to the right student');
  assert.equal(receiptByRef(p.ref).s.id, 's1');
});

test('the receipt form cannot use a reference that is already taken', () => {
  hall(); ops.recordFromStatement([item('s0')]);
  assert.throws(() => ops.recordPayment('s1', { months: ['2026-12'], amount: 1000, mode: 'UPI', date: D, ref: '634500000001' }), /already on receipt SR-00001 of Asha Kulkarni/);
  assert.equal(live('s1').payments.length, 0);
  const p = ops.recordPayment('s1', { months: ['2026-12'], amount: 1000, mode: 'UPI', date: D, ref: '634500000002', payer: 'BALA' });
  assert.equal(p.ref, '634500000002'); assert.equal(p.src, undefined, 'typed in by hand, not from a statement');
  const plain = ops.recordPayment('s1', { months: ['2027-01'], amount: 1000, mode: 'Cash', date: D });
  assert.deepEqual(Object.keys(plain).filter((k) => ['ref', 'payer', 'src'].includes(k)), [], 'an ordinary receipt is exactly as before');
});

test('items that cannot be recorded are skipped; with none left nothing happens', () => {
  hall(); const seq = ledger.head.seq, undoable = canUndo();
  const bad = [item('nobody'), item('s0', { months: [] }), item('s0', { months: undefined }), item('s0', { amount: 0 }), item('s0', { amount: -50 }), item('s0', { amount: NaN })];
  assert.deepEqual(ops.recordFromStatement(bad), []);
  assert.deepEqual(ops.recordFromStatement([]), []);
  assert.equal(ledger.head.seq, seq); assert.equal(canUndo(), undoable);
  assert.equal(ops.recordFromStatement([...bad, item('s0')]).length, 1, 'the good one among them still goes in');
});

test('receipts already in the books are tied to their credits without changing money', () => {
  hall(); const a = ops.recordPayment('s0', { months: ['2026-12'], amount: 1000, mode: 'UPI', date: D }), b = ops.recordPayment('s1', { months: ['2026-12'], amount: 1000, mode: 'UPI', date: D });
  const before = copy(view(S)); delete before.settings;
  const n = ops.linkReceipts([{ sid: 's0', pid: a.id, ref: '634500000009', payer: 'ASHA K' }, { sid: 's1', pid: b.id, ref: 'hq1', payer: '' }]);
  assert.equal(n, 2);
  assert.deepEqual([live('s0').payments[0].ref, live('s0').payments[0].payer], ['634500000009', 'ASHA K']);
  assert.equal(Object.hasOwn(live('s1').payments[0], 'payer'), false, 'no payer when the statement named nobody');
  assert.equal(live('s0').payments[0].src, undefined, 'it was typed in, not found in a statement');
  const after = copy(view(S)); delete after.settings;
  for (const s of after.students) for (const p of s.payments) { delete p.ref; delete p.payer; }
  assert.ok(eq(after, before), 'only the bank reference and the payer were added');
  assert.equal(undoLabel(), '2 receipts matched'); assert.equal(entryOf('link').kind, 'change');
  assert.equal(undo().ok, true); assert.equal(Object.hasOwn(live('s0').payments[0], 'ref'), false);
  assert.equal(redo().ok, true); assert.equal(receiptByRef('634500000009').p.id, a.id);
});

test('only a live receipt without a reference takes one, and a reference goes to one receipt', () => {
  hall(); const a = ops.recordPayment('s0', { months: ['2026-12'], amount: 1000, mode: 'UPI', date: D }), b = ops.recordPayment('s1', { months: ['2026-12'], amount: 1000, mode: 'UPI', date: D });
  const v = ops.recordPayment('s0', { months: ['2027-01'], amount: 1000, mode: 'UPI', date: D }); ops.voidPayment('s0', v.id, 'oops');
  const seq = ledger.head.seq;
  assert.equal(ops.linkReceipts([{ sid: 's0', pid: v.id, ref: 'X1' }, { sid: 's0', pid: 'nope', ref: 'X2' }, { sid: 'nobody', pid: a.id, ref: 'X3' }, { sid: 's0', pid: a.id, ref: '' }]), 0, 'voided, unknown, wrong student, no reference');
  assert.equal(ledger.head.seq, seq);
  assert.equal(ops.linkReceipts([{ sid: 's0', pid: a.id, ref: 'SAME' }, { sid: 's1', pid: b.id, ref: 'SAME' }]), 1, 'the second would put one transfer on two receipts');
  assert.equal(live('s1').payments[0].ref, undefined);
  assert.equal(ops.linkReceipts([{ sid: 's0', pid: a.id, ref: 'ANOTHER' }]), 0, 'a receipt that already has one is left alone');
  assert.equal(ops.linkReceipts([{ sid: 's1', pid: b.id, ref: 'SAME' }]), 0, 'and a reference already used stays with its receipt');
  assert.equal(entryOf('link').text, 'Receipt SR-00001 of Asha Kulkarni matched with its bank credit');
});

test('a credit that is not a fee is set aside, offered no more, and can be brought back', () => {
  hall();
  const list = [{ key: '634500000050', date: '2026-12-01', amount: 312, text: 'INT.PD:  01-09-2026   to 30-11-2026 \n credited to the account  ' + 'x'.repeat(200) }, { key: 'hab12', date: '2026-12-02', amount: 5000, text: 'CASH DEPOSIT SELF' }];
  assert.equal(ops.dismissCredits(list), 2);
  const d = S.recon.dismissed;
  assert.deepEqual(Object.keys(d).sort(), ['634500000050', 'hab12']);
  assert.equal(d['634500000050'].t.length, 80); assert.ok(!/\s{2}|\n/.test(d['634500000050'].t), 'words on one line');
  assert.deepEqual([d.hab12.d, d.hab12.a, typeof d.hab12.at], ['2026-12-02', 5000, 'string']);
  assert.equal(S.activity.find((a) => a.type === 'dismiss').text, 'Set aside 2 bank credits (₹5,312) that are not fees');
  const seq = ledger.head.seq;
  assert.equal(ops.dismissCredits(list), 0, 'again: nothing new'); assert.equal(ops.dismissCredits([{ key: 'k1', date: D, amount: 10, text: '' }, { key: 'k1', date: D, amount: 10, text: '' }]), 1, 'twice in one list is once');
  assert.equal(ledger.head.seq, seq + 1);
  assert.equal(ops.restoreCredit('hab12'), true); assert.equal(ops.restoreCredit('hab12'), false); assert.equal(ops.restoreCredit('never'), false);
  assert.deepEqual(Object.keys(S.recon.dismissed).sort(), ['634500000050', 'k1']);
  assert.equal(S.activity.find((a) => a.text.startsWith('Brought back')).text, 'Brought back a bank credit of ₹5,000 that had been set aside');
  assert.equal(undo().ok, true); assert.ok(S.recon.dismissed.hab12, 'undo of bring back');
  assert.equal(undo().ok, true); assert.equal(undo().ok, true); assert.deepEqual(Object.keys(S.recon.dismissed), [], 'and undo of setting aside');
});

test('a set-aside credit is not offered again, until it is brought back', () => {
  hall(1);
  const credit = { key: '634500000077', date: '2026-12-08', amount: 1000, paise: 0, ref: '634500000077', payer: 'ASHA K', text: 'UPI/634500000077/ASHA K' };
  const range = { from: '2026-12-01', to: '2026-12-20' };
  assert.notEqual(matchAll({ credits: [credit], range }).items[0].kind, 'ignored');
  ops.dismissCredits([credit]);
  assert.equal(matchAll({ credits: [credit], range }).items[0].kind, 'ignored');
  ops.restoreCredit(credit.key);
  assert.notEqual(matchAll({ credits: [credit], range }).items[0].kind, 'ignored');
});

test('a statement is told apart once recorded: its credit becomes "done", and the same file can be read again', () => {
  hall(1);
  const credit = { key: '634500000088', date: '2026-12-08', amount: 1000, paise: 0, ref: '634500000088', payer: 'ASHA K', text: 'UPI/634500000088/ASHA K' };
  const range = { from: '2026-12-01', to: '2026-12-20' };
  const first = matchAll({ credits: [credit], range }).items[0];
  assert.equal(first.pick?.s.id, 's0');
  ops.recordFromStatement([item('s0', { ref: credit.key, amount: 1000 })]);
  const again = matchAll({ credits: [credit], range }).items[0];
  assert.equal(again.kind, 'done'); assert.equal(again.done.s.id, 's0');
});

test('the History screen and the audit trail explain each of these in plain words', () => {
  hall(); const s0 = copy(view(S));
  const [p] = ops.recordFromStatement([item('s0')]);
  const r = ops.recordPayment('s1', { months: ['2026-12'], amount: 1000, mode: 'UPI', date: D }); ops.linkReceipts([{ sid: 's1', pid: r.id, ref: '634500000002', payer: 'BALA' }]);
  ops.dismissCredits([{ key: 'k9', date: D, amount: 250, text: 'INTEREST' }]); ops.restoreCredit('k9');
  const mine = ledger.tail.filter((e) => e.seq > 0 && e.kind === 'change');
  const by = (op) => mine.filter((e) => e.op === op);
  assert.deepEqual(['stmt', 'pay', 'link', 'dismiss'].map((op) => by(op).length), [1, 1, 1, 2]);
  for (const e of mine) {
    const x = explain(e, { S, strict: true }); assert.ok(x.lines.length > 0, `${e.op} #${e.seq} says nothing`);
    for (const l of x.lines) assert.ok(!/undefined|\[object|›/.test(JSON.stringify(l)), `${e.op}: ${JSON.stringify(l)}`);
  }
  const link = explain(by('link')[0], { S, strict: true }).lines.map((l) => `${l.label} ${l.to ?? l.text ?? ''}`).join('|');
  assert.match(link, /Bank reference/); assert.match(link, /634500000002/); assert.match(link, /Payer in the statement/);
  const stmt = explain(by('stmt')[0], { S, strict: true }).lines.map((l) => `${l.kind} ${l.label} ${l.text ?? ''}`).join('|');
  assert.match(stmt, /add/); assert.match(stmt, /UTR 634500000001/);
  const dis = by('dismiss').map((e) => explain(e, { S, strict: true }).lines[0]);
  assert.deepEqual(dis.map((l) => [l.kind, l.label]), [['set', 'Bank credit set aside (not a fee)'], ['set', 'Bank credit brought back']]);
  assert.match(dis[0].text, /₹250.*“INTEREST”/);
  for (const op of ['stmt', 'link', 'dismiss']) assert.deepEqual(classify(by(op)[0]).groups, ['money'], `${op} is money`);
  assert.deepEqual(['stmt', 'link', 'dismiss'].map((op) => classify(by(op)[0]).icon), ['landmark', 'link-2', 'circle-slash']);
  assert.equal(verifyChain(ledger.tail).ok, true);
  const t = copy(s0); for (const e of ledger.tail) if (e.ch) assert.equal(applyPatch(t, e.ch).ok, true);
  assert.ok(eq(t, view(S)), 'the journal replays to exactly the data in the hall');
  void p;
});

test('a long statement is saved in several undoable steps, never one that cannot be undone', () => {
  hall(50); const s0 = copy(view(S));
  const items = Array.from({ length: 1000 }, (_, i) => item(`s${i % 50}`, { months: [`2025-${String(1 + (Math.floor(i / 50) % 12)).padStart(2, '0')}`], ref: `6345${String(i).padStart(8, '0')}`, payer: `PAYER ${i} WITH A LONGER NAME OF THE ACCOUNT HOLDER` }));
  const made = ops.recordFromStatement(items);
  assert.equal(made.length, 1000);
  const mine = ledger.tail.filter((e) => e.op === 'stmt');
  assert.deepEqual(mine.map((e) => e.kind), ['change', 'change', 'change'], '400 + 400 + 200');
  assert.ok(mine.every((e) => e.ch), 'each step is a real change with a patch, not a restore point');
  for (let i = 0; i < 3; i++) assert.equal(undo().ok, true);
  assert.ok(eq(noCounter(view(S)), noCounter(s0)));
  assert.equal(new Set(made.map((p) => p.receiptNo)).size, 1000, 'receipt numbers are all different');
});

test('checking a long statement against thousands of receipts stays quick', () => {
  hall(50);
  const batch = (from, n, tag) => Array.from({ length: n }, (_, i) => item(`s${i % 50}`, { months: [`2025-${String(1 + (Math.floor(i / 50) % 12)).padStart(2, '0')}`], ref: `${tag}${String(from + i).padStart(8, '0')}` }));
  ops.recordFromStatement(batch(0, 2000, '7345'));
  const t0 = performance.now(); const made = ops.recordFromStatement([...batch(0, 1000, '7345'), ...batch(0, 1000, '8345')]); const ms = performance.now() - t0;
  assert.equal(made.length, 1000, 'the 1000 that are already recorded are skipped, the 1000 new ones are saved');
  assert.ok(ms < 3000, `took ${Math.round(ms)} ms`);
  assert.equal(receiptByRef('834500000999').s.id, 's49');
});
