// The plain-language view of journal entries: every kind of change the app can make reads as a sentence, never as raw data.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runScenario } from './scenario.mjs';
import { S, ledger } from '../js/store.js';
import { GENESIS } from '../js/core/journal.js';
import { explain, classify, touches, value, short, GROUPS } from '../js/core/explain.js';

let entries = null;
const all = () => {
  if (!entries) { runScenario({ onStart: () => { ledger.reset({ seq: 0, hash: GENESIS }, []); ledger.rebase(S); } }); entries = ledger.tail.slice(); }
  return entries;
};
const find = (pred) => { const e = all().find(pred); assert.ok(e, 'entry not found'); return e; };
const lines = (e) => explain(e, { S, strict: true });
const named = (op, text) => find((e) => e.op === op && e.text.includes(text));

test('an admission reads as one line with the seat, fee, exam and first receipt', () => {
  const x = lines(named('admit', 'Asha Kulkarni'));
  assert.equal(x.lines.length, 1);
  const [l] = x.lines;
  assert.equal(l.kind, 'add'); assert.equal(l.label, 'Student admitted'); assert.equal(l.who, 'Asha Kulkarni'); assert.equal(l.pii, true);
  assert.equal(l.text, '#1 8:00 AM – 12:00 PM · ₹600 a month · UPSC · paid ₹1,200 (SR-00001)');
  assert.equal(x.hidden, 2, 'the seat log and the receipt counter are bookkeeping');
});

test('a payment reads as a receipt: amount, mode, date, months, note', () => {
  const x = lines(named('pay', '₹1,600'));
  assert.deepEqual(x.lines.map((l) => [l.kind, l.label, l.text]), [['add', 'Receipt SR-00003', '₹1,600 · Cash · 18 Dec 2026 · Nov 2026 – Dec 2026 · “two months”']]);
  assert.equal(x.lines[0].who, 'Bala Menon'); assert.equal(x.hidden, 1);
});

test('a void is one line with reason, person and day, not four field changes', () => {
  const x = lines(find((e) => e.op === 'void'));
  assert.equal(x.lines.length, 1);
  assert.equal(x.lines[0].kind, 'del'); assert.equal(x.lines[0].label, 'Receipt SR-00003 voided');
  assert.equal(x.lines[0].text, 'reason: Entered twice · by Vaibhav · 19 Dec 2026');
});

test('a fee change shows the old and new fee and the schedule', () => {
  const x = lines(named('edit', 'Fee of Asha'));
  assert.deepEqual(x.lines.map((l) => [l.label, l.from, l.to]), [['Monthly fee', '₹600', '₹700'], ['Fee schedule', '₹600 from Oct 2026', '₹600 from Oct 2026, ₹700 from Dec 2026']]);
});

test('a seat move shows before and after and keeps the derived seat log out of the way', () => {
  const x = lines(named('move', 'Asha Kulkarni → #4'));
  assert.deepEqual(x.lines.map((l) => [l.label, l.from, l.to]), [['Seats and timings', '#1 8:00 AM – 12:00 PM, #3 6:00 PM – 8:00 PM', '#1 8:00 AM – 12:00 PM, #4 6:00 PM – 8:00 PM']]);
  assert.equal(x.hidden, 3);
});

test('a profile edit lists each field in words, empty and yes/no included', () => {
  const x = lines(named('edit', 'Edited profile'));
  assert.deepEqual(x.lines.map((l) => `${l.label}: ${l.from} → ${l.to}`), [
    'Name: Chitra Rao → Chitra R. Rao', 'Phone: 9000011111 → 9000022222', 'Parent name: empty → Mrs Rao', 'Notes: empty → Prefers quiet', 'Pinned to seat: yes → no',
  ]);
  assert.ok(x.lines.every((l) => l.who === 'Chitra R. Rao'), 'named by the new name');
});

test('leaving and rejoining read as status changes with dates and reasons', () => {
  const left = lines(find((e) => e.op === 'leave')), back = lines(find((e) => e.op === 'rejoin'));
  assert.deepEqual(left.lines.map((l) => `${l.label}: ${l.from} → ${l.to}`), ['Status: Active → Left', 'Left on: empty → 15 Dec 2026', 'Reason for leaving: empty → Exam over']);
  assert.ok(back.lines.some((l) => l.label === 'Status' && l.from === 'Left' && l.to === 'Active'));
  assert.ok(back.lines.some((l) => l.label === 'Monthly fee' && l.from === '₹800' && l.to === '₹900'));
});

test('deleting a student says what went with them', () => {
  const del = lines(named('delete', 'Chitra'));
  assert.equal(del.lines[0].label, 'Student deleted'); assert.equal(del.lines[0].text, 'removed together with 1 receipt worth ₹400');
  assert.equal(lines(named('delete', 'Temp Student')).lines[0].text, 'no payments were recorded');
});

test('the waitlist, the daily log, expenses, shifts and reminders each read naturally', () => {
  assert.equal(lines(named('wait', 'Dev Patil (')).lines[0].text, 'SSC Exam · 8:00 AM – 12:00 PM · wants AC vent');
  assert.deepEqual(lines(named('wait', 'Dev Patil changed')).lines.map((l) => [l.label, l.from, l.to]), [['Status', 'Waiting', 'Admitted']]);
  assert.equal(lines(named('wait', 'Esha Joshi removed')).lines[0].label, 'Removed from waitlist');
  assert.deepEqual(lines(find((e) => e.op === 'daylog')).lines.map((l) => [l.who, l.label]), [['19 Dec 2026', 'Cleaner present']]);
  assert.deepEqual(lines(named('cleaning', 'changed')).lines.map((l) => [l.kind, l.label, l.text]), [['add', 'Cleaning done', 'Hall Sweeping & Mopping']]);
  assert.deepEqual(lines(named('expense', '₹2,400')).lines.map((l) => [l.who, l.label, l.text]), [['19 Dec 2026', 'Expense', '₹2,400 · Electricity / AC · UPI · “December bill”']]);
  assert.equal(lines(named('expense', 'removed')).lines[0].label, 'Expense removed');
  assert.equal(lines(named('shift', 'added')).lines[0].text, 'Vaibhav · 07:30 – 14:15 (6.8 h)');
  const rem = all().filter((e) => e.op === 'reminder').map((e) => lines(e).lines[0]);
  assert.deepEqual(rem.slice(0, 3).map((l) => l.label), ['Reminder added', 'Reminder “Call electrician” · action note', 'Reminder “Call electrician”']);
  assert.equal(rem[2].from, 'not done'); assert.equal(rem[2].to, 'done');
});

test('closing the day, tags, lists and settings read naturally', () => {
  assert.equal(lines(find((e) => e.op === 'close')).lines[0].text, 'expected ₹400 · counted ₹380 · short by ₹20 · “short by 20”');
  assert.deepEqual(lines(named('seat', 'seat #2 added')).lines.map((l) => [l.kind, l.label, l.text]), [['add', 'Tags of seat #2', 'Quiet corner']]);
  assert.deepEqual(lines(named('settings', 'Expense categories')).lines.map((l) => [l.kind, l.label, l.text]), [['add', 'Expense category', 'Stationery']]);
  assert.deepEqual(lines(named('settings', 'Payment details')).lines.map((l) => `${l.label}: ${l.from} → ${l.to}`), ['Rate card: off → on', 'UPI ID: empty → testhall@okaxis', 'Name on the QR: empty → Test Hall']);
});

test('no explanation is ever empty or shows raw artefacts', () => {
  for (const e of all()) {
    const x = lines(e);
    assert.ok(x.lines.length + x.hidden > 0, `#${e.seq} explains nothing`);
    for (const l of x.lines) {
      assert.ok(['add', 'del', 'set', 'note'].includes(l.kind), `#${e.seq} kind ${l.kind}`);
      const flat = [l.label, l.who, l.text, l.from, l.to].filter((v) => v !== undefined).join(' | ');
      assert.ok(!/undefined|\[object|NaN|null/.test(flat), `#${e.seq}: ${flat}`);
      if (l.kind === 'note') assert.ok(l.text && l.text.length > 1, `#${e.seq} note says something`); else assert.ok(l.label && l.label.length > 1, `#${e.seq} has a label`);
      if (l.kind === 'set') assert.ok((l.from !== undefined && l.to !== undefined) || l.text, `#${e.seq} set line without values`);
    }
  }
});

test('entries are filed under the right filters', () => {
  const g = (e) => classify(e).groups.slice().sort().join();
  assert.equal(g(named('pay', '₹1,600')), 'money'); assert.equal(classify(named('pay', '₹1,600')).icon, 'indian-rupee');
  assert.equal(g(find((e) => e.op === 'void')), 'money');
  assert.equal(g(named('edit', 'Fee of Asha')), 'money,students', 'a fee change is a student change and a money change');
  assert.equal(g(named('edit', 'Edited profile')), 'students');
  assert.equal(g(named('admit', 'Asha')), 'money,students', 'an admission with a first payment');
  assert.equal(g(named('admit', 'Bala')), 'students');
  assert.equal(g(named('seat', 'seat #2 added')), 'hall');
  assert.equal(g(named('expense', '₹2,400')), 'money'); assert.equal(g(find((e) => e.op === 'close')), 'money');
  assert.equal(g(find((e) => e.kind === 'undo')), 'money,undo', 'undoing a deletion that carried receipts touches money');
  assert.equal(g({ kind: 'checkpoint', op: 'checkpoint' }), 'system'); assert.equal(g({ kind: 'restore', op: 'change' }), 'system');
  assert.deepEqual(GROUPS.map(([id]) => id), ['all', 'money', 'students', 'hall', 'undo']);
});

test('the history of one student includes their payments and fee changes, not other people\'s', () => {
  const asha = S.students.find((s) => s.name === 'Asha Kulkarni'), chitra = S.students.find((s) => s.name === 'Chitra R. Rao');
  const mine = all().filter((e) => touches(e, asha.id)), theirs = all().filter((e) => touches(e, chitra.id));
  assert.ok(mine.some((e) => e.op === 'pay') && mine.some((e) => e.text.startsWith('Fee of Asha')) && mine.some((e) => e.op === 'admit'));
  assert.ok(!mine.some((e) => e.text.includes('Chitra')) && !mine.some((e) => e.op === 'close' || e.op === 'expense'));
  assert.ok(theirs.some((e) => e.text.startsWith('Edited profile')) && theirs.some((e) => e.kind === 'undo'));
});

test('entries without a patch describe what they hold', () => {
  const cp = { kind: 'checkpoint', op: 'checkpoint', stats: { students: 650, payments: 4100 }, st: 'a'.repeat(64) };
  const x = explain(cp);
  assert.deepEqual(x.lines.map((l) => l.kind), ['note', 'note', 'note']);
  assert.match(x.lines[0].text, /650 students and 4100 receipts/); assert.equal(x.lines[2].text, 'aaaaaaaa'); assert.equal(x.lines[2].mono, true);
  const r = explain({ kind: 'restore', op: 'restore', stats: { students: 3, payments: 5 }, bh: 'b'.repeat(64), st: 'c'.repeat(64) });
  assert.deepEqual(r.lines.filter((l) => l.mono).map((l) => [l.label, l.text]), [['Data before', 'bbbbbbbb'], ['Data after', 'cccccccc']]);
  assert.match(explain({ kind: 'note', op: 'pay', text: 'x' }).lines[0].text, /audit trail/);
  assert.equal(short('0123456789abcdef'), '01234567');
});

test('lists replaced as a whole and unexpected shapes still read sensibly', () => {
  const reorder = explain({ kind: 'change', ch: [{ p: ['students'], o: 'set', a: [{ id: 'b' }, { id: 'a' }], b: [{ id: 'a' }, { id: 'b' }] }, { p: ['waitlist'], o: 'set', a: [{ id: 'x' }], b: [] }] }, { strict: true });
  assert.deepEqual(reorder.lines.map((l) => [l.label, l.text]), [['Student list', 'order changed'], ['Waitlist', '0 entries → 1 entry']]);
  const weird = { kind: 'change', ch: [{ p: ['calendarLogs', '2026-01-01', 'expenses', '#x'], o: 'add', a: null }, { p: ['students', '#s', 'payments', '#p'], o: 'del', b: undefined }] };
  assert.throws(() => explain(weird, { strict: true }), 'a broken patch is loud when asked to be');
  const x = explain(weird); // the History screen must never break because of one odd entry
  assert.equal(x.lines.length, 2); assert.ok(x.lines.every((l) => l.kind === 'set' && l.text === 'changed'));
});

test('values are put in words by what they are', () => {
  assert.equal(value('monthlyFee', 700), '₹700'); assert.equal(value('amount', 1234567), '₹12,34,567');
  assert.equal(value('start', 8.5), '8:30 AM'); assert.equal(value('closeHour', 23), '11:00 PM'); assert.equal(value('totalSeats', 47), '47');
  assert.equal(value('pinned', true), 'yes'); assert.equal(value('enabled', false), 'off'); assert.equal(value('done', true), 'done');
  assert.equal(value('x', ''), 'empty'); assert.equal(value('x', null), 'none'); assert.equal(value('x', undefined), 'none'); assert.equal(value('x', []), 'none');
  assert.equal(value('date', '2026-12-19'), '19 Dec 2026'); assert.equal(value('joinYm', '2026-12'), 'Dec 2026');
  assert.equal(value('status', 'ACTIVE'), 'Active'); assert.equal(value('exam', 'UPSC'), 'UPSC', 'only status words are re-cased');
  assert.equal(value('months', ['2026-10', '2026-11', '2027-01']), 'Oct 2026 – Nov 2026, Jan 2027');
  assert.equal(value('notes', 'x'.repeat(200)).length, 90);
  assert.equal(value('tags', ['a', 'b']), 'a, b'); assert.equal(value('lines', [{}, {}]), '2 items');
  assert.equal(value('lock', { hash: 'secret', salt: 's' }), 'on', 'a PIN hash is never printed');
  assert.equal(value('rateCard', { enabled: true, tiers: [1, 2] }), 'on, 2 tiers');
});
