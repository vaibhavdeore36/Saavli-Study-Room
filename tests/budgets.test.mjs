// Monthly budgets: a limit for each kind of spending the hall records. They only tell: nothing is blocked, no expense is changed, and a damaged
// backup cannot invent a limit. The rules are pure; the saving goes through the usual guarded operation with History words and one Undo step.
process.env.TZ = 'Asia/Kolkata';
import test from 'node:test';
import assert from 'node:assert/strict';
import { NEAR, cleanBudgets, checkBudgets, standing, standingText, monthSpend, usualSpends, budgetRows, budgetsText } from '../js/lib/budgets.js';
import { CHARGE_MAX } from '../js/lib/charges.js';
import { S, ledger, emptyState, replaceState, commit, undo, redo, undoLabel, normalize, DEFAULT_SETTINGS } from '../js/store.js';
import * as ops from '../js/ops.js';
import { budgetStatus, allExpenses } from '../js/engine.js';
import { GENESIS, view } from '../js/core/journal.js';
import { explain } from '../js/core/explain.js';
import { curYm, ymAdd } from '../js/util.js';

const M0 = curYm(), M1 = ymAdd(M0, -1), M2 = ymAdd(M0, -2), M3 = ymAdd(M0, -3);
const X = (date, service, amount) => ({ date, service, amount });

/* ---------- the pure rules ---------- */

test('saved budgets are cleaned: only real names with a whole-rupee amount from 1 up, and a damaged value is no budget', () => {
  assert.deepEqual(cleanBudgets({ 'Electricity / AC': 6000, 'Cleaner Salary': 8000 }), { 'Electricity / AC': 6000, 'Cleaner Salary': 8000 });
  for (const bad of [null, undefined, 5, 'x', true, [], [1, 2], () => 1]) assert.deepEqual(cleanBudgets(bad), {}, String(bad));
  assert.deepEqual(cleanBudgets({ a: 0, b: -5, c: NaN, d: Infinity, e: 'abc', f: null, g: undefined, h: {}, i: [], j: CHARGE_MAX + 1 }), {}, 'none of these is an amount');
  assert.deepEqual(cleanBudgets({ a: '6000', b: 99.6, c: CHARGE_MAX }), { a: 6000, b: 100, c: CHARGE_MAX }, 'a number written as text and a fraction are rounded to whole rupees');
  assert.deepEqual(cleanBudgets({ '': 500, '   ': 500, ok: 500 }), { ok: 500 }, 'a budget needs a name');
  const poisoned = JSON.parse('{"__proto__": 500, "constructor": 500, "prototype": 500, "Water": 300}');
  assert.deepEqual(cleanBudgets(poisoned), { Water: 300 });
  assert.equal({}.polluted, undefined);
});

test('what was typed is checked in plain words that name the category, and an empty box means no budget', () => {
  const names = ['Electricity / AC', 'Cleaner Salary', 'Other Maintenance'];
  assert.deepEqual(checkBudgets({ 'Electricity / AC': '6000', 'Cleaner Salary': '', 'Other Maintenance': '  ' }, names), { budgets: { 'Electricity / AC': 6000 } });
  assert.deepEqual(checkBudgets({ 'Electricity / AC': '₹ 6,000', 'Cleaner Salary': '8,000.4' }, names), { budgets: { 'Electricity / AC': 6000, 'Cleaner Salary': 8000 } }, 'rupee signs, commas and a stray decimal are understood');
  assert.deepEqual(checkBudgets({ 'Electricity / AC': '0' }, names), { budgets: {} }, 'zero is no budget');
  assert.deepEqual(checkBudgets({}, names), { budgets: {} });
  assert.deepEqual(checkBudgets(null, names), { budgets: {} });
  assert.match(checkBudgets({ 'Electricity / AC': '6k' }, names).error, /^Budget for Electricity \/ AC: the amount must be a number/);
  assert.match(checkBudgets({ 'Cleaner Salary': '-5' }, names).error, /^Budget for Cleaner Salary: the amount must be a number/);
  assert.match(checkBudgets({ 'Other Maintenance': String(CHARGE_MAX + 1) }, names).error, /^Budget for Other Maintenance: that is more than ₹10,00,000/);
  assert.deepEqual(checkBudgets({ 'Electricity / AC': '6000', Gone: 'abc' }, names), { budgets: { 'Electricity / AC': 6000 } }, 'only the categories that exist are read: a removed one drops out');
});

test('where spending stands: fine, close (from 80 percent to the limit itself), or over (above it)', () => {
  assert.equal(NEAR, 80);
  const at = (spent) => standing(spent, 6000);
  assert.deepEqual(at(0), { spent: 0, limit: 6000, pct: 0, left: 6000, over: 0, state: 'ok' });
  assert.equal(at(4799).state, 'ok', 'just below 80 percent');
  assert.equal(at(4800).state, 'near', 'exactly 80 percent is close');
  assert.equal(at(4799).pct, 80, 'the rounded share does not decide: 79.98 percent is still fine');
  assert.deepEqual(at(5300), { spent: 5300, limit: 6000, pct: 88, left: 700, over: 0, state: 'near' });
  assert.deepEqual(at(6000), { spent: 6000, limit: 6000, pct: 100, left: 0, over: 0, state: 'near' }, 'at the limit is not over');
  assert.deepEqual(at(6001), { spent: 6001, limit: 6000, pct: 100, left: 0, over: 1, state: 'over' }, 'one rupee above is over');
  assert.deepEqual(at(9000), { spent: 9000, limit: 6000, pct: 150, left: 0, over: 3000, state: 'over' });
  assert.equal(standing(-50, 6000).spent, 0); assert.equal(standing(NaN, 6000).spent, 0); assert.equal(standing('abc', 6000).spent, 0);
  assert.equal(standing(100.4, 1000).spent, 100, 'whole rupees');
  for (const limit of [0, -1, NaN, undefined, null, 'abc', CHARGE_MAX + 1]) assert.equal(standing(100, limit), null, `no limit: ${limit}`);
});

test('the standing is said in words', () => {
  assert.equal(standingText(standing(4200, 6000)), '₹4,200 of ₹6,000, ₹1,800 left');
  assert.equal(standingText(standing(6000, 6000)), '₹6,000 of ₹6,000, at the limit');
  assert.equal(standingText(standing(6800, 6000)), '₹6,800 of ₹6,000, ₹800 over');
  assert.equal(standingText(standing(0, 1000)), '₹0 of ₹1,000, ₹1,000 left');
});

test('a month of spending is added up by category, and anything that is not a real expense is ignored', () => {
  const ex = [X(`${M0}-02`, 'Electricity / AC', 2500), X(`${M0}-20`, 'Electricity / AC', 1700), X(`${M0}-05`, 'Cleaner Salary', 8000), X(`${M1}-28`, 'Electricity / AC', 999), X(`${M0}-09`, 'Water', 0),
    X(`${M0}-09`, 'Water', -40), X(`${M0}-09`, 'Water', 'abc'), X(`${M0}-09`, 'Water', NaN), { date: `${M0}-09`, amount: 100 }, { date: `${M0}-09`, service: 5, amount: 100 }, X(undefined, 'Water', 100), null, 'x', 7];
  const m = monthSpend(ex, M0);
  assert.deepEqual([...m], [['Electricity / AC', 4200], ['Cleaner Salary', 8000]]);
  assert.deepEqual([...monthSpend(ex, M1)], [['Electricity / AC', 999]]);
  assert.deepEqual([...monthSpend(ex, M2)], []);
  for (const bad of [null, undefined, 5, 'x', {}]) assert.deepEqual([...monthSpend(bad, M0)], [], String(bad));
  assert.deepEqual([...monthSpend([X(`${M0}-02`, 'Tea', 99.6)], M0)], [['Tea', 100]], 'whole rupees');
});

test('what a category usually spends is the average of its months that had spending, in the six months before', () => {
  const six = Array.from({ length: 6 }, (_, i) => ymAdd(M0, -(i + 1)));
  const ex = [X(`${M1}-03`, 'Electricity / AC', 5000), X(`${M1}-20`, 'Electricity / AC', 1000), X(`${M3}-10`, 'Electricity / AC', 3000), X(`${six[5]}-10`, 'Electricity / AC', 3000),
    X(`${M0}-01`, 'Electricity / AC', 99999), X(`${ymAdd(M0, -7)}-10`, 'Electricity / AC', 99999), X(`${M2}-04`, 'Water', 400), X(`${M1}-04`, 'Water', -1000), X(`${M1}-04`, 'Tea', 0)];
  const u = usualSpends(ex, M0);
  assert.equal(u.get('Electricity / AC'), 4000, 'months with spending: 6000, 3000 and 3000; this month and months before the window do not count');
  assert.equal(u.get('Water'), 400);
  assert.equal(u.has('Tea'), false, 'a category that never spent has no usual figure');
  assert.equal(usualSpends(ex, M0, 2).get('Electricity / AC'), 6000, 'a shorter window');
  assert.deepEqual([...usualSpends(null, M0)], []);
  assert.deepEqual([...usualSpends([null, 7, 'x', {}], M0)], []);
});

test('a new year does not break the months: January looks back into last year for last month and the usual amount', () => {
  const at = (date, amount) => ({ date, service: 'Electricity / AC', amount });
  const ex = [at('2026-06-30', 99999), at('2026-07-05', 6000), at('2026-09-10', 3000), at('2026-12-31', 4500), at('2027-01-01', 700)];
  assert.equal(usualSpends(ex, '2027-01').get('Electricity / AC'), 4500, 'July to December count (6000, 3000, 4500), June does not');
  assert.equal(monthSpend(ex, '2026-12').get('Electricity / AC'), 4500, 'the last day of the year is December');
  assert.equal(monthSpend(ex, '2027-01').get('Electricity / AC'), 700, 'the first day of the year is January');
  const [row] = budgetRows(ex, { 'Electricity / AC': 1000 }, '2027-01', ['Electricity / AC']);
  assert.deepEqual([row.spent, row.left, row.state], [700, 300, 'ok']);
  assert.equal(budgetRows(ex, { 'Electricity / AC': 4000 }, '2026-12', ['Electricity / AC'])[0].state, 'over', 'the same limit judges December on its own spending');
});
test('the budgets that matter are listed with where each stands: over first, then close, then fine; removed categories and empty budgets do not appear', () => {
  const ex = [X(`${M0}-02`, 'Electricity / AC', 6800), X(`${M0}-03`, 'Cleaner Salary', 7000), X(`${M0}-04`, 'Other Maintenance', 500), X(`${M0}-05`, 'Water', 9000), X(`${M0}-06`, 'Tea', 100), X(`${M1}-06`, 'Tea', 5000)];
  const budgets = { 'Electricity / AC': 6000, 'Cleaner Salary': 8000, 'Other Maintenance': 3000, Water: 100, Tea: 1000, Gone: 100, Zero: 0 };
  const rows = budgetRows(ex, budgets, M0, ['Electricity / AC', 'Cleaner Salary', 'Other Maintenance', 'Tea', 'Zero', 'NoBudget']);
  assert.deepEqual(rows.map((r) => [r.name, r.state]), [['Electricity / AC', 'over'], ['Cleaner Salary', 'near'], ['Other Maintenance', 'ok'], ['Tea', 'ok']], 'within a group the larger share comes first');
  assert.equal(rows[0].over, 800);
  const rows1 = budgetRows(ex, budgets, M1, ['Tea']);
  assert.deepEqual(rows1.map((r) => [r.name, r.spent, r.state]), [['Tea', 5000, 'over']], 'any month can be looked at against the same limits');
  const two = budgetRows([X(`${M0}-02`, 'A', 500), X(`${M0}-02`, 'B', 900), X(`${M0}-02`, 'C', 5000)], { A: 100, B: 100, C: 100 }, M0, ['A', 'B', 'C']);
  assert.deepEqual(two.map((r) => r.name), ['C', 'B', 'A'], 'the most over comes first');
  assert.deepEqual(budgetRows([], {}, M0, ['A']), []); assert.deepEqual(budgetRows(null, null, M0, ['A']), []);
});

test('budgets are written for History as names and amounts', () => {
  assert.equal(budgetsText({ 'Electricity / AC': 6000, 'Cleaner Salary': 8000 }), 'Electricity / AC ₹6,000, Cleaner Salary ₹8,000');
  for (const none of [{}, null, 'x', { a: 0 }]) assert.equal(budgetsText(none), 'none');
});

/* ---------- the books ---------- */

function hall() {
  const st = emptyState(); st.settings = { ...DEFAULT_SETTINGS(), totalSeats: 60, feeDueDay: 5, actingAs: 'Vaibhav', admins: ['Vaibhav'] };
  replaceState(st); ledger.reset({ seq: 0, hash: GENESIS }, []); ledger.rebase(S); commit('load');
}
const entryOf = (op) => [...ledger.tail].reverse().find((e) => e.op === op);
const spend = (date, service, amount) => ops.addExpense(date, { service, amount, mode: 'Cash', note: '' });

test('a new hall has no budgets, and an older backup or a damaged one cannot bring any in', () => {
  assert.deepEqual(DEFAULT_SETTINGS().budgets, {});
  hall(); assert.deepEqual(S.settings.budgets, {});
  const old = emptyState(); delete old.settings.budgets;
  assert.deepEqual(normalize(JSON.parse(JSON.stringify(old))).settings.budgets, {}, 'a backup made before budgets existed');
  for (const bad of [null, 'x', 5, [], [1], { a: 'abc', b: -1 }, { __proto__: { x: 1 } }]) {
    const o = JSON.parse(JSON.stringify(emptyState())); o.settings.budgets = bad;
    assert.deepEqual(normalize(o).settings.budgets, {}, JSON.stringify(bad));
  }
  const o = JSON.parse(JSON.stringify(emptyState())); o.settings.budgets = { 'Electricity / AC': 6000.4, Water: 'x', Tea: -3 };
  assert.deepEqual(normalize(o).settings.budgets, { 'Electricity / AC': 6000 });
});

test('saving budgets writes one entry, replaces the whole set, and one Undo takes it back', () => {
  hall(); const before = JSON.stringify(S.settings.budgets);
  ops.setBudgets({ 'Electricity / AC': 6000, 'Cleaner Salary': 8000 }, 'Monthly budgets set: Electricity / AC ₹6,000, Cleaner Salary ₹8,000');
  assert.deepEqual(S.settings.budgets, { 'Electricity / AC': 6000, 'Cleaner Salary': 8000 });
  assert.equal(undoLabel(), 'Budgets');
  const e = entryOf('settings'); assert.match(view(e).text, /^Monthly budgets set: Electricity \/ AC ₹6,000, Cleaner Salary ₹8,000$/);
  ops.setBudgets({ 'Electricity / AC': 6500 });
  assert.deepEqual(S.settings.budgets, { 'Electricity / AC': 6500 }, 'a category left out has no limit any more');
  undo(); assert.deepEqual(S.settings.budgets, { 'Electricity / AC': 6000, 'Cleaner Salary': 8000 });
  redo(); assert.deepEqual(S.settings.budgets, { 'Electricity / AC': 6500 });
  undo(); undo(); assert.equal(JSON.stringify(S.settings.budgets), before);
});

test('what is saved is always clean, whatever the caller passes', () => {
  hall();
  ops.setBudgets({ ok: 500, bad: 'abc', neg: -5, huge: CHARGE_MAX + 1, frac: 12.6, '': 400 });
  assert.deepEqual(S.settings.budgets, { ok: 500, frac: 13 });
  ops.setBudgets(null); assert.deepEqual(S.settings.budgets, {});
});

test('the budget status reads the expenses of the month, for the categories that exist, and never changes an expense', () => {
  hall(); const [cat] = S.expenseCategories;
  spend(`${M0}-02`, cat, 2500); spend(`${M0}-20`, cat, 3300); spend(`${M1}-28`, cat, 700); spend(`${M0}-04`, S.expenseCategories[1], 1000);
  const rows = JSON.stringify(allExpenses());
  ops.setBudgets({ [cat]: 6000, [S.expenseCategories[1]]: 8000, Removed: 100 });
  const now = budgetStatus();
  assert.deepEqual(now.map((r) => [r.name, r.spent, r.limit, r.state]), [[cat, 5800, 6000, 'near'], [S.expenseCategories[1], 1000, 8000, 'ok']], 'this month; "Removed" is not a category any more');
  assert.deepEqual(budgetStatus(M1).map((r) => [r.name, r.spent]), [[cat, 700], [S.expenseCategories[1], 0]], 'last month, against the same limits');
  assert.equal(JSON.stringify(allExpenses()), rows, 'budgets do not touch the expenses');
  spend(`${M0}-21`, cat, 400);
  assert.deepEqual(budgetStatus().map((r) => [r.name, r.state, r.over]), [[cat, 'over', 200], [S.expenseCategories[1], 'ok', 0]], 'one more expense tips it over, and nothing stopped it');
  ops.delCategory(S.expenseCategories[1]);
  assert.deepEqual(budgetStatus().map((r) => r.name), [cat], 'a category that was removed drops out of the status');
  ops.addCategory('Removed'); assert.deepEqual(budgetStatus().map((r) => r.name).sort(), [cat, 'Removed'].sort(), 'and its old limit is back when the name is');
});

test('a cleaner service counts as a category too, because the expense form offers both lists', () => {
  hall(); const svc = S.cleanerServices[0];
  assert.ok(svc, 'the default hall has cleaning services');
  spend(`${M0}-03`, svc, 900); ops.setBudgets({ [svc]: 1000 });
  assert.deepEqual(budgetStatus().map((r) => [r.name, r.spent, r.state]), [[svc, 900, 'near']]);
});

test('History words it: the change as it was typed, and each budget in the details', () => {
  hall();
  ops.setBudgets({ 'Electricity / AC': 6000 }, 'Monthly budgets set: Electricity / AC ₹6,000');
  const added = JSON.stringify(explain(entryOf('settings'), { S, strict: true }));
  assert.match(added, /Monthly budget: Electricity \/ AC/); assert.match(added, /₹6,000/);
  ops.setBudgets({ 'Electricity / AC': 6500, Water: 500 }, 'Monthly budgets set: Electricity / AC ₹6,500, Water ₹500');
  const changed = JSON.stringify(explain(entryOf('settings'), { S, strict: true }));
  assert.match(changed, /Monthly budget: Electricity \/ AC/); assert.match(changed, /₹6,000/); assert.match(changed, /₹6,500/); assert.match(changed, /Monthly budget: Water/);
  ops.setBudgets({}, 'Monthly budgets removed');
  const gone = JSON.stringify(explain(entryOf('settings'), { S, strict: true }));
  assert.match(gone, /Monthly budget: Electricity \/ AC/); assert.match(gone, /Monthly budget: Water/);
  assert.doesNotMatch(added + changed + gone, /undefined|\[object|NaN/);
});

test('a budget never reaches the balances, receipts or revenue: it only reads', () => {
  hall(); const before = JSON.stringify([S.students, S.calendarLogs]);
  ops.setBudgets({ [S.expenseCategories[0]]: 1000 });
  assert.equal(JSON.stringify([S.students, S.calendarLogs]), before);
});
