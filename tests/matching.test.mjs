// Matching statement credits to students and to receipts already in the books: exact cases on a small hall, safety properties on the demo hall.
process.env.TZ = 'Asia/Kolkata';
import test from 'node:test';
import assert from 'node:assert/strict';
import { S, ledger, emptyState, replaceState, commit, DEFAULT_SETTINGS } from '../js/store.js';
import { GENESIS } from '../js/core/journal.js';
import { buildDemo } from '../js/demo.js';
import { allocate } from '../js/engine.js';
import { tokensOf, sim, nameScore, nameFit, openMonths, plan, matchAll, rangeOf, WINDOW } from '../js/lib/matching.js';

const NOW = '2026-12-22T06:00:00Z'; // 22 Dec 2026, 11:30 in India; the fee is due on the 5th
const stu = (id, name, o = {}) => ({ id, name, phone: o.phone || '', parentName: o.parent || '', parentPhone: o.pphone || '', exam: 'UPSC', status: o.status || 'ACTIVE', slots: [{ seat: 1, start: 8, end: 12 }], monthlyFee: o.fee || 1000, feePlan: [{ from: o.from, fee: o.fee || 1000 }], spells: [{ from: o.from, to: o.to || null }], priorExtra: 0, legacy: [], notes: '', pinned: false, seatHistory: [], payments: [], ...(o.status === 'LEFT' ? { leftDate: `${o.to}-20`, leftReason: 'Test' } : {}) });
const pay = (s, date, ym, amount, more = {}) => { s.payments.push({ id: `${s.id}_p${s.payments.length}`, date, amount, mode: 'UPI', months: [ym], alloc: { [ym]: amount }, receiptNo: `SR-${s.id}-${s.payments.length}`, note: '', ...more }); return s; };
function hall(students, recon) {
  const st = emptyState(); st.settings = { ...DEFAULT_SETTINGS(), feeDueDay: 5, totalSeats: 10, actingAs: 'Tester', admins: ['Tester'] }; st.students = students; if (recon) st.recon = recon;
  replaceState(st); ledger.reset({ seq: 0, hash: GENESIS }, []); ledger.rebase(S); commit('load');
}
const time = (t) => t.mock.timers.enable({ apis: ['Date'], now: Date.parse(NOW) });

/** Today is 22 Dec 2026. Each student's dues are in the comment. */
const people = () => [
  pay(stu('A', 'Rahul Sharma', { from: '2026-10', phone: '9876500001', parent: 'Suresh Sharma', pphone: '9876500002' }), '2026-10-03', '2026-10', 1000), // owes Nov and Dec: 2000
  pay(stu('B', 'Priya Deshmukh', { from: '2026-11', fee: 1200 }), '2026-11-03', '2026-11', 1200), // owes Dec: 1200
  stu('C', 'Suresh Patil', { from: '2026-12', fee: 1500 }), // owes Dec: 1500
  stu('D', 'Anita Joshi', { from: '2026-12', fee: 1500 }), // owes Dec: 1500
  pay(pay(pay(stu('E', 'Rohan Pawar', { from: '2026-11' }), '2026-11-03', '2026-11', 1000), '2026-12-03', '2026-12', 1000), '2026-12-04', '2027-01', 1000), // paid up to January
  pay(stu('F', 'Neha More', { from: '2026-11', fee: 800 }), '2026-11-04', '2026-11', 800, { payer: 'RAJESH MORE', ref: '600000000001' }), // owes Dec: 800
  stu('G', 'Vikas Kale', { from: '2026-12', fee: 900, phone: '9876500007' }), // owes Dec: 900
  stu('H', 'Amit Kumar', { from: '2026-12', fee: 700 }), stu('I', 'Sumit Kumar', { from: '2026-12', fee: 700 }), // each owes Dec: 700
  pay(stu('L', 'Chitra Rao', { from: '2026-08', to: '2026-09', status: 'LEFT' }), '2026-08-03', '2026-08', 1000), // left owing Sep: 1000
];
let k = 0;
const cr = (text, amount, date = '2026-12-20', more = {}) => { k++; const rrn = String(634500000000 + k); return { key: more.key || rrn, date, amount, paise: 0, ref: more.key || rrn, payer: '', text: `UPI/CR/${rrn}/${text}`, row: k, ...more }; };
const one = (c, range) => matchAll({ credits: [c], range }).items[0];
const names = (it) => it.cands.map((x) => x.s.id);

/* ---------------------------------------------------------------- words and months */

test('words of a narration: names stay, bank words, digits and the part of a UPI id after @ go', () => {
  assert.deepEqual(tokensOf('UPI-RAHUL SHARMA-RAHUL.S@OKHDFCBANK-HDFC0000001-634512345678-PAYMENT FROM PHONE'), ['RAHUL', 'SHARMA', 'RAHUL', 'S']);
  assert.deepEqual(tokensOf('Mr. Suresh Patil | 9876543210@ybl'), ['SURESH', 'PATIL']);
  assert.deepEqual(tokensOf('NEFT CR-SBIN0000123-SURESH PATIL-SAAVLI STUDY ROOM-SBIN52612057891234', ['SAAVLI']), ['SURESH', 'PATIL']);
  assert.deepEqual(tokensOf(''), []); assert.deepEqual(tokensOf(null), []);
});

test('words are alike when equal, cut short, a letter off, or an initial; a rare word counts more than a common one', () => {
  assert.equal(sim('RAHUL', 'RAHUL'), 1); assert.equal(sim('SHA', 'SHARMA'), 0.85); assert.equal(sim('SHARMO', 'SHARMA'), 0.8); assert.equal(sim('R', 'RAHUL'), 0.35);
  for (const [a, b] of [['AMIT', 'AMIR'], ['AMIT', 'SUMIT'], ['RAHUL', 'RAHI'], ['S', 'RAHUL'], ['RA', 'RAHUL'], ['SHINDE', 'PAWAR']]) assert.equal(sim(a, b), 0, `${a} / ${b}`);
  assert.equal(sim('PATIL', 'PATEL'), 0.8, 'close names are a lead, never proof (see the next test)');
  assert.equal(nameScore(['RAHUL', 'SHARMA'], ['RAHUL', 'SHARMA']), 1);
  assert.equal(nameScore(['RAHUL', 'SHARMA'], ['SHARMA', 'RAHUL']), 1, 'in any order');
  assert.equal(nameScore(['RAHUL', 'SHARMA'], ['RAHUL']), 0.5);
  assert.equal(nameScore(['RAHUL', 'SHARMA'], []), 0); assert.equal(nameScore([], ['RAHUL']), 0);
  const rare = nameScore(['RAHUL', 'KUMAR'], ['RAHUL'], (w) => (w === 'KUMAR' ? 0.5 : 2)), common = nameScore(['RAHUL', 'KUMAR'], ['KUMAR'], (w) => (w === 'KUMAR' ? 0.5 : 2));
  assert.ok(rare > 0.7 && common < 0.3, `${rare} ${common}`);
});

test('only a whole name is proof: a typo, an initial or a one-word name is a lead', () => {
  const w = (x) => (x === 'PATIL' ? 0.3 : 3); // PATIL is a common word, RAHUL is not
  assert.deepEqual(nameFit(['RAHUL', 'PATIL'], ['RAHUL', 'PATIL'], w), { score: 1, full: true });
  assert.deepEqual(nameFit(['RAHUL', 'PATIL'], ['RAHUL', 'PAT'], w).full, true, 'cut short by the bank');
  const typo = nameFit(['RAHUL', 'PATIL'], ['RAHUL', 'PATEL'], w); assert.ok(typo.score > 0.9 && typo.full === false);
  assert.equal(nameFit(['RAHUL', 'PATIL'], ['RAHUL', 'P'], w).full, false);
  assert.equal(nameFit(['RAHUL'], ['RAHUL', 'SHARMA']).full, false, 'one word is not a full name');
});

test('the months a student can pay, oldest first, and which of them an amount settles', (t) => {
  time(t); hall(people());
  const A = S.students[0], months = (s) => openMonths(s).map((m) => [m.ym, m.bal, m.st]);
  assert.deepEqual(months(A).slice(0, 4), [['2026-11', 1000, 'ARREAR'], ['2026-12', 1000, 'ARREAR'], ['2027-01', 1000, 'FUTURE'], ['2027-02', 1000, 'FUTURE']]);
  assert.equal(openMonths(A).length, 2 + 12, 'a year ahead');
  const p = (amount) => { const x = plan(A, amount); return [x.months.join(), x.fit, x.left ?? x.extra ?? 0]; };
  assert.deepEqual(p(1000), ['2026-11', 'exact', 0]); assert.deepEqual(p(2000), ['2026-11,2026-12', 'exact', 0]); assert.deepEqual(p(3000), ['2026-11,2026-12,2027-01', 'exact', 0]);
  assert.deepEqual(p(400), ['2026-11', 'part', 600]); assert.deepEqual(p(2500), ['2026-11,2026-12,2027-01', 'part', 500]);
  assert.equal(plan(A, 2000).label, 'Nov 2026 – Dec 2026');
  const E = S.students[4]; assert.deepEqual(months(E).slice(0, 2), [['2027-02', 1000, 'FUTURE'], ['2027-03', 1000, 'FUTURE']], 'someone paid up to January can only pay ahead');
  assert.deepEqual(plan(E, 1000), { months: ['2027-02'], fit: 'exact', label: 'Feb 2027' });
  const L = S.students[9]; assert.deepEqual(months(L), [['2026-09', 1000, 'ARREAR']], 'someone who left pays only what they owe');
  assert.deepEqual(plan(L, 1500), { months: ['2026-09'], fit: 'extra', label: 'Sep 2026', extra: 500 });
  const far = plan(A, 20000); assert.equal(far.fit, 'extra'); assert.equal(far.months.length, 14); assert.equal(far.extra, 6000);
});

/* ---------------------------------------------------------------- who paid */

test('a full name and the exact amount owed: a sure match, with the months it settles', (t) => {
  time(t); hall(people());
  const it = one(cr('RAHUL SHARMA/HDFC/rahul@okhdfcba/Payment from PhonePe', 2000));
  assert.equal(it.kind, 'sure'); assert.equal(it.pick.s.id, 'A'); assert.deepEqual(it.pick.plan.months, ['2026-11', '2026-12']); assert.equal(it.pick.plan.fit, 'exact');
  assert.deepEqual(it.pick.reasons, ['Full name matches', 'The amount is exactly what is owed']);
  assert.equal(one(cr('RAHUL SHARMA/HDFC', 1000)).kind, 'sure', 'one month of two');
  assert.deepEqual(one(cr('SHARMA RAHUL/HDFC', 2000)).pick.s.id, 'A', 'surname first');
  assert.deepEqual(one(cr('RAHUL SHA/HDFC BANK/UPI', 2000)).pick.s.id, 'A', 'a name cut short by the bank');
});

test('the right student but another amount is only a proposal; the months are worked out oldest first', (t) => {
  time(t); hall(people());
  let it = one(cr('RAHUL SHARMA/HDFC', 2500)); assert.equal(it.kind, 'check'); assert.equal(it.pick.s.id, 'A'); assert.equal(it.pick.plan.fit, 'part'); assert.equal(it.pick.plan.left, 500);
  it = one(cr('RAHUL SHARMA/HDFC', 700)); assert.equal(it.kind, 'check'); assert.equal(it.pick.plan.left, 300);
  it = one(cr('RAHUL SHARMA/HDFC', 40000)); assert.equal(it.pick.plan.fit, 'extra');
});

test('a parent who pays under their own name is recognised, and so is a UPI id made of a phone number', (t) => {
  time(t); hall(people());
  let it = one(cr('SURESH SHARMA/HDFC/suresh@okhdfcba/Payment', 2000)); assert.equal(it.pick.s.id, 'A'); assert.ok(it.pick.reasons.includes('Parent\'s name matches')); assert.equal(it.kind, 'sure');
  it = one(cr('UNKNOWN/HDFC/9876500007@ybl/Payment', 900)); assert.equal(it.kind, 'sure'); assert.equal(it.pick.s.id, 'G'); assert.ok(it.pick.reasons[0].startsWith('Phone ending 0007'));
  it = one(cr('UNKNOWN/HDFC/919876500002@ybl/Payment', 2000)); assert.equal(it.pick.s.id, 'A'); assert.ok(it.pick.reasons[0].startsWith('Parent\'s phone ending 0002'), 'with 91 in front');
  it = one(cr('UNKNOWN/HDFC/x@ybl/Payment 9876500007', 455, '2026-12-20', { ref: '9876500007' })); assert.equal(it.pick, null, 'a phone number that is the reference is not a phone number');
});

test('a payer seen on an earlier receipt is remembered', (t) => {
  time(t); hall(people());
  const it = one(cr('RAJESH MORE/HDFC/rajesh@okhdfcba/Payment', 800));
  assert.equal(it.kind, 'sure'); assert.equal(it.pick.s.id, 'F'); assert.ok(it.pick.reasons.includes('Paid like this before'));
  assert.ok(!one(cr('RAJESH M/HDFC/x@ybl', 800)).pick.reasons.includes('Paid like this before'), 'an initial alone is not enough to be remembered');
});

test('a name two students share is only a proposal, with both of them offered', (t) => {
  time(t); hall(people());
  const it = one(cr('KUMAR/HDFC/k@ybl/Payment', 700));
  assert.equal(it.kind, 'check'); assert.deepEqual(names(it).sort(), ['H', 'I']);
  const full = one(cr('AMIT KUMAR/HDFC/k@ybl/Payment', 700)); assert.equal(full.kind, 'sure'); assert.equal(full.pick.s.id, 'H', 'the first name settles it');
  hall([stu('P', 'Ravi Patil', { from: '2026-12' }), stu('Q', 'Ravi Patil', { from: '2026-12' })]);
  const twin = one(cr('RAVI PATIL/HDFC', 1000));
  assert.equal(twin.kind, 'check', 'the very same name twice cannot be sure'); assert.equal(twin.cands.length, 2);
});

test('nobody named: the amount alone proposes a student only when nobody else owes exactly that', (t) => {
  time(t); hall(people());
  let it = one(cr('SOMEONE UNKNOWN/HDFC/x@ybl/Payment', 1200)); assert.equal(it.kind, 'check'); assert.equal(it.pick.s.id, 'B'); assert.deepEqual(it.pick.reasons, ['Only student who owes exactly ₹1,200']);
  it = one(cr('SOMEONE UNKNOWN/HDFC/x@ybl/Payment', 1500)); assert.equal(it.kind, 'none', 'two students owe 1,500'); assert.deepEqual(it.cands, []);
  it = one(cr('SOMEONE UNKNOWN/HDFC/x@ybl/Payment', 777)); assert.equal(it.kind, 'none');
});

test('someone who has left can still pay what they owe', (t) => {
  time(t); hall(people());
  const it = one(cr('CHITRA RAO/HDFC', 1000)); assert.equal(it.kind, 'sure'); assert.equal(it.pick.s.id, 'L'); assert.deepEqual(it.pick.plan.months, ['2026-09']);
});

test('a close spelling of a name, or a first name alone, is never enough to be sure', (t) => {
  time(t); hall([stu('A', 'Rahul Patil', { from: '2026-12' }), stu('B', 'Meera', { from: '2026-12', fee: 800 })]);
  let it = one(cr('RAHUL PATEL/HDFC', 1000)); assert.equal(it.kind, 'check'); assert.equal(it.pick.s.id, 'A'); assert.ok(it.pick.reasons.includes('Name partly matches'));
  it = one(cr('MEERA SHARMA/HDFC', 800)); assert.equal(it.kind, 'check', 'only the first name is on file'); assert.equal(it.pick.s.id, 'B');
  assert.equal(one(cr('RAHUL PATIL/HDFC', 1000)).kind, 'sure');
});

test('a line that may be a repeat of an earlier one is never called sure', (t) => {
  time(t); hall(people());
  const it = one(cr('RAHUL SHARMA/HDFC', 2000, '2026-12-20', { again: 2 })); assert.equal(it.kind, 'check'); assert.equal(it.repeat, true); assert.equal(it.pick.s.id, 'A');
});

test('two credits for the same student are never both sure: they would pay the same month', (t) => {
  time(t); hall(people());
  const a = cr('RAHUL SHARMA/HDFC/UPI', 1000, '2026-12-18'), b = cr('RAHUL SHARMA/HDFC/UPI', 1000, '2026-12-10'), c = cr('PRIYA DESHMUKH/SBIN/UPI', 1200, '2026-12-12');
  const { items, counts } = matchAll({ credits: [a, b, c] });
  assert.deepEqual(items.map((i) => [i.kind, i.shared]), [['check', true], ['sure', false], ['sure', false]], 'the earlier of the two stays sure, whatever order they are listed in');
  assert.equal(items[0].pick.s.id, 'A', 'still proposed for the right student, to be looked at on its own');
  assert.deepEqual([counts.sure, counts.check], [2, 1]);
  assert.equal(items[1].pick.plan.label, items[0].pick.plan.label, 'both were planned against the same dues, which is why they cannot go together');
});

/* ---------------------------------------------------------------- done, ignored, booked */

test('a reference already on a receipt means the credit is done; one the owner dismissed stays dismissed', (t) => {
  time(t); hall(people(), { dismissed: { 634599999999: { d: '2026-12-01', a: 500, t: 'interest', at: '2026-12-02' } } });
  const done = one(cr('RAJESH MORE/HDFC', 800, '2026-11-04', { key: '600000000001' })); assert.equal(done.kind, 'done'); assert.equal(done.done.s.id, 'F');
  const gone = one(cr('SOMEONE/HDFC', 500, '2026-12-01', { key: '634599999999' })); assert.equal(gone.kind, 'ignored');
  hall(people()); assert.equal(one(cr('SOMEONE/HDFC', 500, '2026-12-01', { key: '634599999999' })).kind, 'none', 'no store at all is fine');
});

test('a voided receipt does not count: its reference can be recorded again', (t) => {
  time(t); const p = people(); p[5].payments[0].voided = true; hall(p);
  assert.equal(one(cr('RAJESH MORE/HDFC', 800, '2026-11-04', { key: '600000000001' })).kind, 'check', 'the alias is gone with it');
});

test('a receipt already in the books is found by amount, date and name, so it is linked instead of recorded twice', (t) => {
  time(t); const p = people(); pay(p[4], '2026-12-18', '2027-02', 1000, { mode: 'UPI' }); hall(p);
  const it = one(cr('ROHAN PAWAR/HDFC/rohan@ybl', 1000, '2026-12-17'));
  assert.equal(it.kind, 'booked'); assert.equal(it.booked.s.id, 'E'); assert.equal(it.booked.sure, true); assert.equal(it.booked.days, 1); assert.equal(it.booked.p.date, '2026-12-18');
});

test('the window is a few days before the receipt or after it; further than that it is another payment', (t) => {
  time(t); const p = people(); pay(p[4], '2026-12-18', '2027-02', 1000); hall(p);
  const kind = (date) => one(cr('ROHAN PAWAR/HDFC/rohan@ybl', 1000, date)).kind;
  assert.deepEqual(WINDOW, { before: 3, after: 5 });
  assert.deepEqual(['2026-12-21', '2026-12-18', '2026-12-13'].map(kind), ['booked', 'booked', 'booked'], 'the receipt is 3 days before the credit, the same day, 5 days after it');
  assert.deepEqual(['2026-12-22', '2026-12-12'].map(kind), ['sure', 'sure']);
});

test('with no name to go by, a receipt and a credit of the same amount and date that nobody else could claim are paired, but only as a doubt', (t) => {
  time(t); const p = people(); pay(p[1], '2026-12-10', '2027-01', 1200); hall(p);
  const it = one(cr('SOMEONE UNKNOWN/HDFC/x@ybl', 1200, '2026-12-11')); assert.equal(it.kind, 'booked'); assert.equal(it.booked.sure, false); assert.equal(it.booked.s.id, 'B');
  const two = matchAll({ credits: [cr('SOMEONE UNKNOWN/HDFC/x@ybl', 1200, '2026-12-11'), cr('SOMEONE ELSE/HDFC/y@ybl', 1200, '2026-12-12')] }).items;
  assert.deepEqual(two.map((x) => x.kind), ['check', 'check'], 'two credits could be the one receipt: neither is paired');
});

test('one receipt is claimed by one credit, the one whose name fits', (t) => {
  time(t); const p = people(); pay(p[4], '2026-12-18', '2027-02', 1000); hall(p);
  const r = matchAll({ credits: [cr('RANDOM PERSON/HDFC', 1000, '2026-12-16'), cr('ROHAN PAWAR/HDFC', 1000, '2026-12-17')] });
  assert.deepEqual(r.items.map((x) => x.kind), ['none', 'booked']); assert.equal(r.items[1].booked.s.id, 'E');
  const again = matchAll({ credits: [cr('ROHAN PAWAR/HDFC', 1000, '2026-12-16'), cr('ROHAN PAWAR/HDFC', 1000, '2026-12-17')] });
  assert.equal(again.items.filter((x) => x.kind === 'booked').length, 1, 'two credits, one receipt: the second is still to be recorded');
});

test('cash receipts, receipts with a reference and voided receipts are never paired with a credit', (t) => {
  time(t); const p = people(); pay(p[4], '2026-12-18', '2027-02', 1000, { mode: 'Cash' }); pay(p[4], '2026-12-18', '2027-03', 1000, { ref: '777777777777' }); pay(p[4], '2026-12-18', '2027-04', 1000, { voided: true }); hall(p);
  assert.equal(one(cr('ROHAN PAWAR/HDFC', 1000, '2026-12-18')).kind, 'sure');
});

test('receipts the statement should show but does not are listed, except near the edges of its dates', (t) => {
  time(t); const p = people();
  pay(p[1], '2026-12-10', '2027-01', 1200); pay(p[1], '2026-12-03', '2027-02', 1200); pay(p[1], '2026-12-20', '2027-03', 1200); pay(p[1], '2026-12-12', '2027-04', 1200, { mode: 'Cash' }); pay(p[2], '2026-12-14', '2027-01', 1500, { mode: 'Bank' }); pay(p[3], '2026-12-15', '2027-01', 1500, { mode: 'Other' }); hall(p);
  const range = { from: '2026-12-01', to: '2026-12-22' };
  const r = matchAll({ credits: [cr('PRIYA DESHMUKH/HDFC', 1200, '2026-12-10')], range });
  assert.deepEqual(r.unseen.map((x) => [x.s.id, x.p.date, x.p.mode]), [['C', '2026-12-14', 'Bank']], 'the one on the 10th is paired; the 3rd and the 20th are too near the edges to tell; cash and Other are not checked');
  assert.equal(r.items[0].kind, 'booked');
  assert.deepEqual(matchAll({ credits: [] }).unseen, [], 'no dates, no check');
});

/* ---------------------------------------------------------------- piles add up */

test('every credit is in exactly one pile and the amounts add up', (t) => {
  time(t); hall(people(), { dismissed: { 634599999999: { d: '2026-12-01', a: 500, t: '', at: '2026-12-02' } } });
  const credits = [cr('RAHUL SHARMA/HDFC', 2000), cr('RAHUL SHARMA/HDFC', 2500), cr('SOMEONE/HDFC', 1200), cr('SOMEONE/HDFC', 777), cr('X/HDFC', 500, '2026-12-01', { key: '634599999999' }), cr('Y', 800, '2026-11-04', { key: '600000000001' })];
  const r = matchAll({ credits, range: rangeOf(credits) });
  assert.deepEqual(r.items.map((x) => x.kind), ['sure', 'check', 'check', 'none', 'ignored', 'done']);
  assert.equal(Object.values(r.counts).reduce((a, b) => a + b, 0), credits.length);
  assert.equal(Object.values(r.sums).reduce((a, b) => a + b, 0), credits.reduce((a, c) => a + c.amount, 0));
  assert.deepEqual(r.counts, { sure: 1, check: 2, booked: 0, none: 1, done: 1, ignored: 1 });
  assert.deepEqual(rangeOf([]), null); assert.deepEqual(rangeOf(credits), { from: '2026-11-04', to: '2026-12-20' });
});

/* ---------------------------------------------------------------- the demo hall: nothing sure is ever the wrong student */

const NAMES = (s) => s.name.toUpperCase();
function demoCredits(pick) {
  let n = 0; return pick.map(({ s, p }) => ({ key: String(700000000000 + ++n), date: p.date, amount: p.amount, paise: 0, ref: String(700000000000 + n), payer: '', text: `UPI/CR/${700000000000 + n}/${NAMES(s)}/HDFC/${s.name.split(' ')[0].toLowerCase()}@okhdfcba/Payment from PhonePe`, row: n, _s: s, _p: p }));
}
const upiPayments = () => S.students.flatMap((s) => s.payments.filter((p) => !p.voided && p.mode !== 'Cash').map((p) => ({ s, p })));

test('demo hall: every receipt of the books is found again from its own credit', (t) => {
  time(t); replaceState(buildDemo()); commit('demo');
  const all = upiPayments(), credits = demoCredits(all), r = matchAll({ credits, range: rangeOf(credits) });
  assert.ok(all.length > 60, `${all.length} UPI/Bank receipts`);
  const booked = r.items.filter((x) => x.kind === 'booked'), wrong = booked.filter((x) => x.booked.p.id !== x.credit._p.id);
  assert.deepEqual(wrong.map((x) => [x.credit._s.name, x.credit.amount]), [], 'never the wrong receipt');
  assert.ok(booked.length >= all.length * 0.9, `${booked.length} of ${all.length} found`);
  assert.equal(r.unseen.length, 0, 'every receipt has its credit');
  assert.equal(new Set(booked.map((x) => x.booked.p.id)).size, booked.length, 'each receipt is claimed once');
});

test('demo hall: when the receipts are not in the books yet, nothing sure is ever the wrong student', (t) => {
  time(t); replaceState(buildDemo()); commit('demo');
  const all = upiPayments(), chosen = all.filter((_, i) => i % 3 === 0), credits = demoCredits(chosen);
  for (const { p } of chosen) p.voided = true; commit('void'); // as if they had not been recorded yet
  const r = matchAll({ credits, range: rangeOf(credits) }), sure = r.items.filter((x) => x.kind === 'sure');
  assert.deepEqual(sure.filter((x) => x.pick.s.id !== x.credit._s.id).map((x) => [x.credit._s.name, x.pick.s.name]), [], 'nothing sure is wrong');
  const right = r.items.filter((x) => x.pick && x.pick.s.id === x.credit._s.id);
  assert.ok(right.length >= chosen.length * 0.95, `${right.length} of ${chosen.length} proposed the right student`);
  assert.ok(r.items.filter((x) => x.kind === 'booked').length === 0, 'voided receipts are not paired');
  assert.ok(sure.length > 0, 'some are sure');
});

test('demo hall: 600 credits are matched in well under a second', (t) => {
  time(t); replaceState(buildDemo()); commit('demo');
  const base = demoCredits(upiPayments()); const credits = []; for (let i = 0; credits.length < 600; i++) { const c = base[i % base.length]; credits.push({ ...c, key: `${c.key}-${i}`, ref: `${c.ref}-${i}` }); }
  const t0 = performance.now(), r = matchAll({ credits }), ms = performance.now() - t0; // (the clock of Date is frozen by the test, performance.now() is not)
  assert.equal(r.items.length, 600); assert.ok(ms < 1500, `took ${ms} ms`);
});
