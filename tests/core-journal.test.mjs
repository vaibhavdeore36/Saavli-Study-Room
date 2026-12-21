process.env.TZ = 'Asia/Kolkata';
import test from 'node:test';
import assert from 'node:assert/strict';
import { Ledger, GENESIS, LIMITS, view, verifyChain, verifyDeep, hashEntry, canon, jkey, describe, stateHash, parseSeal, sealLabel } from '../js/core/journal.js';
import { applyPatch, invert, copy, eq } from '../js/core/diff.js';
import { S, ledger } from '../js/store.js';
import { runScenario } from './scenario.mjs';

const fresh = () => ({ settings: { actingAs: 'Vaibhav', receiptSeq: 0 }, students: [], waitlist: [], activity: [], attendance: {}, calendarLogs: {} });
const mkLedger = (st) => { const l = new Ledger({ dev: 'dev1', now: (() => { let n = 0; return () => `2026-12-19T10:00:${String(n++).padStart(2, '0')}.000Z`; })() }); l.rebase(st); return l; };
const log = (st, type, text, ref = null) => st.activity.unshift({ id: `act_${st.activity.length + 1}x${Math.random().toString(36).slice(2, 6)}`, t: 'x', by: st.settings.actingAs, type, text, ref });
const addStudent = (st, id, name) => st.students.push({ id, name, payments: [], slots: [] });

test('journal: records what changed, links entries and verifies', () => {
  const st = fresh(), l = mkLedger(st);
  assert.equal(l.record(st, 'change'), null, 'nothing changed, nothing recorded');
  addStudent(st, 'stu_1', 'Asha'); log(st, 'admit', 'Admitted Asha', 'stu_1');
  const e1 = l.record(st, 'change');
  assert.deepEqual([e1.seq, e1.prev, e1.kind, e1.op, e1.text, e1.by, e1.dev, e1.ref], [1, GENESIS, 'change', 'admit', 'Admitted Asha', 'Vaibhav', 'dev1', 'stu_1']);
  assert.equal(e1.act, st.activity[0].id);
  assert.deepEqual(e1.ch, [{ p: ['students', '#stu_1'], o: 'add', a: { id: 'stu_1', name: 'Asha', payments: [], slots: [] }, at: 0 }]);
  st.students[0].payments.push({ id: 'pay_1', amount: 500 }); st.settings.receiptSeq = 1; log(st, 'pay', '₹500 from Asha');
  const e2 = l.record(st, 'change');
  assert.equal(e2.prev, e1.hash); assert.equal(e2.seq, 2);
  assert.equal(l.head.hash, e2.hash); assert.equal(l.seal().short, e2.hash.slice(0, 8));
  assert.deepEqual(verifyChain(l.tail), { ok: true, count: 2, first: 1, last: 2, head: e2.hash });
});

test('journal: attendance and the audit list are not tracked, a note is written for audit-only commits', () => {
  const st = fresh(), l = mkLedger(st);
  st.attendance['2026-12-19'] = { stu_1: '09:10' }; assert.equal(l.record(st, 'attendance'), null);
  log(st, 'backup', 'Backup downloaded'); const n = l.record(st, 'activity');
  assert.equal(n.kind, 'note'); assert.equal(n.text, 'Backup downloaded'); assert.equal(n.ch, undefined);
  assert.equal(l.record(st, 'activity'), null, 'the same audit line is not recorded twice');
});

test('journal: several audit lines in one commit are summarised', () => {
  const st = fresh(), l = mkLedger(st); addStudent(st, 's', 'A'); log(st, 'admit', 'first'); log(st, 'pay', 'second');
  const e = l.record(st, 'change'); assert.equal(e.op, 'pay'); assert.equal(e.text, 'second (+1 more)');
});

test('journal: describes changes that wrote no audit line', () => {
  const st = fresh(); st.students.push({ id: 'stu_1', name: 'Asha', pinned: false }); st.waitlist.push({ id: 'wl_1', name: 'Dev', status: 'WAITING' });
  const l = mkLedger(st);
  st.waitlist[0].status = 'ADMITTED'; assert.equal(l.record(st, 'change').text, 'Waitlist: Dev changed');
  st.students[0].pinned = true; assert.deepEqual([l.record(st, 'change').text], ['Updated Asha (pinned)']);
  st.calendarLogs['2026-12-19'] = { expenses: [], reminders: [] }; st.calendarLogs['2026-12-19'].reminders.push({ id: 'rem_1', text: 'x' });
  assert.equal(describe([{ p: ['calendarLogs', '2026-12-19', 'reminders', '#rem_1'], o: 'add', a: {} }]).text, 'Reminder added on 2026-12-19');
  assert.equal(describe([{ p: ['seatTags', '4'], o: 'del', b: [] }]).text, 'Tags of seat #4 removed');
  assert.equal(describe([{ p: ['settings', 'upiId'], o: 'set', a: 'a', b: 'b' }, { p: ['settings', 'hallName'], o: 'set', a: 'a', b: 'b' }]).text, 'Settings changed: upi id, hall name');
});

test('journal: whole-state replacements are checkpoints with state fingerprints, not patches', () => {
  const st = fresh(), l = mkLedger(st); addStudent(st, 'stu_1', 'Asha'); l.record(st, 'change');
  const before = copy(view(st)); st.students = []; st.settings.hallName = 'Other';
  const e = l.record(st, 'restore');
  assert.equal(e.kind, 'restore'); assert.equal(e.ch, undefined); assert.equal(e.op, 'restore');
  assert.equal(e.bh, stateHash(before)); assert.equal(e.st, stateHash(view(st))); assert.deepEqual(e.stats, { students: 0, payments: 0 });
  for (const reason of ['demo', 'erase', 'snapshot']) assert.equal(l.record(st, reason).kind, 'restore', reason);
  assert.equal(verifyChain(l.tail).ok, true);
});

test('journal: a huge patch is demoted to a checkpoint', () => {
  const st = fresh(), l = mkLedger(st), was = LIMITS.bulkOps; LIMITS.bulkOps = 5;
  try { for (let i = 0; i < 8; i++) addStudent(st, `stu_${i}`, `S${i}`); const e = l.record(st, 'change'); assert.equal(e.kind, 'restore'); assert.equal(e.ch, undefined); assert.equal(e.stats.students, 8); }
  finally { LIMITS.bulkOps = was; }
});

test('journal: undo is recorded as an undo entry with the inverse patch', () => {
  const st = fresh(), l = mkLedger(st); addStudent(st, 'stu_1', 'Asha'); const add = l.record(st, 'change');
  st.students.length = 0; const u = l.record(st, 'undo', { text: 'Undid: Admitted Asha', of: add.seq });
  assert.deepEqual([u.kind, u.text, u.of], ['undo', 'Undid: Admitted Asha', 1]);
  const back = copy(view(st)); applyPatch(back, invert(u.ch)); assert.equal(back.students.length, 1);
});

/* ---------- tamper evidence ---------- */
function chain() {
  const st = fresh(), l = mkLedger(st);
  for (let i = 1; i <= 6; i++) { addStudent(st, `stu_${i}`, `S${i}`); st.settings.receiptSeq = i; log(st, 'admit', `Admitted S${i}`); l.record(st, 'change'); }
  return { l, entries: copy(l.tail) };
}
test('tamper: editing the text, the patch or the author of any entry is caught at that entry', () => {
  for (const edit of [(e) => { e.text = 'Something else'; }, (e) => { e.ch.find((o) => o.o === 'add').a.name = 'Forged'; }, (e) => { e.by = 'Someone'; }, (e) => { e.t = '2020-01-01T00:00:00.000Z'; }]) {
    const { entries } = chain(); edit(entries[2]);
    const r = verifyChain(entries); assert.equal(r.ok, false); assert.equal(r.seq, 3); assert.match(r.why, /changed after it was written/);
  }
});
test('tamper: re-hashing an edited entry still breaks the link to the next one', () => {
  const { entries } = chain(); entries[2].text = 'Forged'; entries[2].hash = hashEntry(entries[2]);
  const r = verifyChain(entries); assert.equal(r.ok, false); assert.equal(r.seq, 4); assert.match(r.why, /does not follow/);
});
test('tamper: removed, reordered and swapped entries are caught', () => {
  let { entries } = chain(); entries.splice(2, 1); let r = verifyChain(entries); assert.equal(r.ok, false); assert.equal(r.seq, 4); assert.match(r.why, /missing/);
  ({ entries } = chain()); [entries[1], entries[2]] = [entries[2], entries[1]]; r = verifyChain(entries); assert.equal(r.ok, false); assert.match(r.why, /out of order|missing/);
  ({ entries } = chain()); entries[0].prev = 'f'.repeat(64); r = verifyChain(entries); assert.equal(r.ok, false); assert.equal(r.seq, 1);
});
test('tamper: a whole rewritten chain is caught by a seal kept elsewhere; a cut-off end too', () => {
  const { l, entries } = chain(); const seal = { seq: 6, hash: l.head.hash };
  assert.equal(verifyChain(entries, { seal }).ok, true);
  // an attacker rewrites entry 3 and re-hashes every entry after it: the chain is internally consistent ...
  const forged = copy(entries); forged[2].text = 'Forged'; let prev = forged[1].hash; for (let i = 2; i < forged.length; i++) { forged[i].prev = prev; forged[i].hash = hashEntry(forged[i]); prev = forged[i].hash; }
  assert.equal(verifyChain(forged).ok, true, 'a full re-hash is not detectable from inside');
  const r = verifyChain(forged, { seal }); assert.equal(r.ok, false, '... but the seal printed on a receipt no longer matches'); assert.match(r.why, /different/);
  const cut = verifyChain(entries.slice(0, 4), { seal }); assert.equal(cut.ok, false); assert.match(cut.why, /shorter/);
});
test('tamper: a history that starts after compaction verifies from its anchor', () => {
  const { entries } = chain(); const rest = entries.slice(3);
  assert.equal(verifyChain(rest).ok, true, 'the first retained entry is taken as given');
  assert.equal(verifyChain(rest, { anchor: { seq: 3, hash: entries[2].hash } }).ok, true);
  assert.equal(verifyChain(rest, { anchor: { seq: 3, hash: 'a'.repeat(64) } }).ok, false);
});
test('hash does not depend on key order', () => {
  const a = { seq: 1, t: 'x', prev: GENESIS, ch: [{ p: ['a'], o: 'set', a: 1, b: 2 }], text: 't' }, b = { text: 't', ch: [{ b: 2, a: 1, o: 'set', p: ['a'] }], prev: GENESIS, t: 'x', seq: 1 };
  assert.equal(hashEntry(a), hashEntry(b)); assert.equal(canon(a), canon(b)); assert.equal(jkey(42), 'j:0000000042');
});

/* ---------- several tabs ---------- */
test('relink: entries made on a stale head are linked onto what storage really holds', () => {
  const st = fresh(), mine = mkLedger(st), other = mkLedger(copy(st));
  const theirs = []; { const o = copy(st); for (let i = 1; i <= 3; i++) { addStudent(o, `o${i}`, `O${i}`); theirs.push(other.record(o, 'change')); } }
  addStudent(st, 'm1', 'M1'); const a = mine.record(st, 'change'); const batch = mine.takePending();
  addStudent(st, 'm2', 'M2'); const b = mine.record(st, 'change'); // made while the write was in flight
  assert.equal(a.seq, 1);
  const stored = theirs.at(-1); assert.equal(mine.alignTo({ seq: stored.seq, hash: stored.hash }, batch), true);
  assert.deepEqual([a.seq, b.seq, a.prev, b.prev], [4, 5, stored.hash, a.hash]);
  assert.equal(mine.head.seq, 5);
  assert.equal(verifyChain([...theirs, a, b]).ok, true);
  assert.equal(mine.alignTo({ seq: 3, hash: stored.hash }, [a]), false, 'already in line: nothing to do');
});
test('a failed write puts its entries back in front', () => {
  const st = fresh(), l = mkLedger(st); addStudent(st, 'a', 'A'); l.record(st, 'change'); const batch = l.takePending();
  addStudent(st, 'b', 'B'); l.record(st, 'change'); l.requeue(batch);
  assert.deepEqual(l.pending.map((e) => e.seq), [1, 2]);
});
test('reset adopts storage and drops unwritten entries', () => {
  const st = fresh(), l = mkLedger(st); addStudent(st, 'a', 'A'); l.record(st, 'change');
  l.reset({ seq: 9, hash: 'b'.repeat(64) }, []); assert.deepEqual([l.pending.length, l.head.seq], [0, 9]);
});


/* ---------- checkpoints and deep verification ---------- */
function history() {
  const st = fresh(), l = mkLedger(st); addStudent(st, 'stu_0', 'Zed'); l.record(st, 'change');
  l.checkpoint(st, { op: 'start', text: 'History started' });
  for (let i = 1; i <= 3; i++) { addStudent(st, `stu_${i}`, `S${i}`); st.students[i].payments.push({ id: `pay_${i}`, amount: 100 * i }); log(st, 'pay', `paid ${i}`); l.record(st, 'change'); }
  l.checkpoint(st);
  for (let i = 4; i <= 5; i++) { addStudent(st, `stu_${i}`, `S${i}`); st.students[i].payments.push({ id: `pay_${i}`, amount: 100 * i }); log(st, 'pay', `paid ${i}`); l.record(st, 'change'); }
  return { st, l, entries: copy(l.tail) };
}
test('checkpoint: fingerprints the state and writes unrecorded changes first', () => {
  const st = fresh(), l = mkLedger(st); addStudent(st, 'a', 'A'); // changed, not yet committed
  const cp = l.checkpoint(st, { op: 'start', text: 'History started' });
  assert.deepEqual(l.tail.map((e) => e.kind), ['change', 'checkpoint']); assert.equal(cp.st, stateHash(view(st))); assert.deepEqual(cp.stats, { students: 1, payments: 0 });
  assert.equal(cp.ch, undefined); assert.equal(verifyChain(l.tail).ok, true);
});
test('deep check: data that matches the history passes, recent and all the way back', () => {
  const { st, entries } = history();
  const r = verifyDeep(entries, st); assert.equal(r.ok, true); assert.equal(r.checked, 1); assert.equal(r.from.kind, 'checkpoint');
  const all = verifyDeep(entries, st, { depth: 'all' }); assert.equal(all.ok, true); assert.equal(all.checked, 2, 'both checkpoints agree with the replay');
});
test('deep check: a value changed outside the app after a checkpoint is found at the entry that set it', () => {
  const { st, entries } = history(); st.students[4].payments[0].amount = 99999; // pay_4 was added after the newest checkpoint
  const r = verifyDeep(entries, st); assert.equal(r.ok, false); assert.equal(r.seq, entries.find((e) => e.text === 'paid 4').seq); assert.match(r.why, /changed outside the app/); assert.ok(r.conflicts.length);
});
test('deep check: a change to old data the history never touched is caught by the checkpoint fingerprint', () => {
  const { st, entries } = history(); st.students[0].name = 'Renamed'; // created before the newest checkpoint, untouched since
  const r = verifyDeep(entries, st); assert.equal(r.ok, false); assert.equal(r.seq, entries.filter((e) => e.kind === 'checkpoint').at(-1).seq); assert.match(r.why, /does not match the fingerprint/);
});
test('deep check: tampering that was absorbed into a later checkpoint shows when checking all the way back', () => {
  const st = fresh(), l = mkLedger(st); l.checkpoint(st, { op: 'start', text: 'History started' });
  addStudent(st, 'stu_1', 'S1'); st.students[0].payments.push({ id: 'pay_1', amount: 100 }); log(st, 'pay', 'paid'); l.record(st, 'change');
  st.students[0].payments[0].amount = 1; // changed outside the app while the app was closed ...
  l.rebase(st); l.checkpoint(st); // ... and the app, on its next start, fingerprinted the tampered state
  addStudent(st, 'stu_2', 'S2'); l.record(st, 'change');
  const entries = copy(l.tail);
  assert.equal(verifyDeep(entries, st).ok, true, 'the newest checkpoint agrees with the data it was taken from');
  const all = verifyDeep(entries, st, { depth: 'all' }); assert.equal(all.ok, false, 'but the entry that added the payment no longer matches');
  assert.equal(all.seq, entries.find((e) => e.text === 'paid').seq);
});
test('deep check: a replaced state is the furthest the replay can go; no checkpoint means no verdict', () => {
  const st = fresh(), l = mkLedger(st); addStudent(st, 'a', 'A'); l.record(st, 'restore'); addStudent(st, 'b', 'B'); l.record(st, 'change');
  const r = verifyDeep(copy(l.tail), st, { depth: 'all' }); assert.equal(r.ok, true); assert.equal(r.from.kind, 'restore');
  const none = mkLedger(fresh()); const s2 = fresh(); none.rebase(s2); addStudent(s2, 'a', 'A'); none.record(s2, 'change');
  assert.equal(verifyDeep(copy(none.tail), s2).ok, null);
});

/* ---------- the real operations ---------- */
test('replay: the scripted scenario is journaled; forward and backward replay reproduce the states exactly', () => {
  let initial;
  runScenario({ onStart: () => { ledger.reset({ seq: 0, hash: GENESIS }, []); ledger.rebase(S); initial = copy(view(S)); } });
  const entries = ledger.tail.slice();
  assert.ok(entries.length > 40, `entries: ${entries.length}`);
  assert.deepEqual(verifyChain(entries, { seal: { seq: ledger.head.seq, hash: ledger.head.hash } }).ok, true);
  // this ledger started empty (the app writes a checkpoint when it starts), so the first change is followed by one
  assert.deepEqual([...new Set(entries.map((e) => e.kind))].sort(), ['change', 'checkpoint', 'undo']);
  assert.deepEqual(entries.flatMap((e, i) => (e.kind === 'checkpoint' ? [i] : [])), [1], 'one checkpoint, right after the first change');
  assert.ok(entries.every((e) => e.text && e.text !== 'Data changed' && e.op), 'every entry says what happened');
  const money = entries.filter((e) => e.op === 'pay' || e.op === 'void'); assert.ok(money.length >= 4); assert.ok(money.every((e) => e.act && e.ref !== undefined));

  const fwd = copy(initial);
  for (const e of entries) if (e.ch) assert.deepEqual(applyPatch(fwd, e.ch), { ok: true, conflicts: [] }, `forward at ${e.seq}`);
  assert.ok(eq(fwd, view(S)), 'replaying every patch from the first state gives the final state');

  const back = copy(view(S));
  for (const e of [...entries].reverse()) if (e.ch) assert.deepEqual(applyPatch(back, invert(e.ch)), { ok: true, conflicts: [] }, `backward at ${e.seq}`);
  assert.ok(eq(back, initial), 'undoing every patch from the final state gives the first state');

  // an entry can be undone on its own only when nothing later depends on it: this seat-tag edit can, the first payment cannot
  // (a later receipt used the counter it moved, and the payment itself was voided afterwards)
  const tag = entries.find((e) => e.text === 'Tags of seat #2 added'), solo = copy(view(S));
  assert.equal(applyPatch(solo, invert(tag.ch)).ok, true, 'undoing the seat tag in isolation'); assert.equal(solo.seatTags[2], undefined);
  const payment = entries.find((e) => e.op === 'pay'), refused = applyPatch(copy(view(S)), invert(payment.ch));
  assert.equal(refused.ok, false, 'undoing an old payment while later changes depend on it is refused'); assert.ok(refused.conflicts.length > 0);
});

test('journal cost: recording a change is cheap on a large state', () => {
  const st = fresh(); st.students = Array.from({ length: 650 }, (_, i) => ({ id: `stu_${i}`, name: `Student ${i}`, phone: `98${10000000 + i}`, slots: [{ seat: i % 47, start: 8, end: 12 }], notes: 'x'.repeat(60), payments: Array.from({ length: 8 }, (_, j) => ({ id: `pay_${i}_${j}`, date: `2026-11-0${1 + j}`, amount: 500, mode: 'UPI', months: ['2026-11'], note: '', receiptNo: `SR-${j}`, by: 'Owner' })) }));
  const l = mkLedger(st); const times = [];
  for (let k = 0; k < 20; k++) { st.students[300 + k].payments.push({ id: `new_${k}`, amount: 600, date: '2026-12-19' }); log(st, 'pay', 'paid'); const t0 = performance.now(); l.record(st, 'change'); times.push(performance.now() - t0); }
  times.sort((a, b) => a - b); const median = times[10];
  assert.ok(median < 40, `median ${median.toFixed(1)} ms`);
});

test('a seal is printed as "#seq · fingerprint" and read back from however it was typed or copied', () => {
  const hash = 'beda3330aafd53614811d1a0fbf842a0816b5613c151789bf757ce9f162e0ed7';
  assert.equal(sealLabel({ seq: 5, hash }), '#5 · beda3330');
  assert.deepEqual(parseSeal('#5 · beda3330'), { seq: 5, hex: 'beda3330' }, 'letters that are valid hex digits are not separators');
  assert.deepEqual(parseSeal('5 beda3330'), { seq: 5, hex: 'beda3330' });
  assert.deepEqual(parseSeal('Ledger #4821-9F3A1C07ABCD'), { seq: 4821, hex: '9f3a1c07abcd' });
  assert.deepEqual(parseSeal(`Saavli ledger ${sealLabel({ seq: 12, hash })} (${hash})`), { seq: 12, hex: 'beda3330' }, 'the copied text reads back');
  assert.deepEqual(parseSeal('#7 : 12345678'), { seq: 7, hex: '12345678' }, 'a fingerprint made only of digits');
  assert.deepEqual(parseSeal('  #30 |deadbeef '), { seq: 30, hex: 'deadbeef' });
  for (const bad of ['hello', '', null, undefined, '#5', '#5 · abc', '#5 · zzzzzzzz', 'beda3330']) assert.equal(parseSeal(bad), null, String(bad));
});
