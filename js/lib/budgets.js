// budgets.js - a monthly limit for each kind of spending the hall records (Calendar, Expenses). Pure: no screens, no storage, no clock.
//
// A budget is a whole number of rupees a month for one expense category (the same names as in Settings, "Cleaning and expense lists"). A category with no
// budget has no limit. Nothing is stopped or blocked: the app says where each category stands, on the Calendar, on Today, and when an expense is recorded.
// Spending is whatever was logged as an expense in that calendar month; salaries and bills the hall does not log are not counted, because the app cannot see them.
import { inr, ymAdd } from '../util.js';
import { cleanAmount, checkAmount } from './charges.js';

/** A category is "close to its budget" from this share of it (percent) up to the limit itself; above the limit it is "over". */
export const NEAR = 80;

const NOT_NAMES = new Set(['__proto__', 'constructor', 'prototype']);

/** Saved budgets from anything (a damaged backup, an older version): { category: whole rupees }, only valid amounts, only real names. */
export function cleanBudgets(v) {
  const out = {};
  if (!v || typeof v !== 'object' || Array.isArray(v)) return out;
  for (const [name, amount] of Object.entries(v)) {
    const n = cleanAmount(amount);
    if (n && name.trim() && !NOT_NAMES.has(name)) out[name] = n;
  }
  return out;
}

/**
 * What was typed for each category (an empty box means no budget): { budgets } in whole rupees, or { error } in plain words that name the category.
 * `typed` maps a category name to its text; only the names in `names` are read, so a category that was removed from the lists drops out.
 */
export function checkBudgets(typed, names) {
  const budgets = {};
  for (const name of names) {
    const r = checkAmount(typed ? typed[name] : '', { blankOk: true });
    if (r.error) return { error: `Budget for ${name}: ${r.error.charAt(0).toLowerCase()}${r.error.slice(1)}` };
    if (r.amount) budgets[name] = r.amount;
  }
  return { budgets };
}

/**
 * Where spending stands against a limit: how much, what share, how much is left or over, and one of `ok` (below NEAR percent), `near` (from NEAR percent up to
 * and including the limit) or `over` (above the limit). Null when there is no valid limit.
 */
export function standing(spent, limit) {
  const l = cleanAmount(limit);
  if (!l) return null;
  const s = Math.max(0, Math.round(Number(spent) || 0));
  return { spent: s, limit: l, pct: Math.round((s / l) * 100), left: Math.max(0, l - s), over: Math.max(0, s - l), state: s > l ? 'over' : s * 100 >= NEAR * l ? 'near' : 'ok' };
}

/** "₹4,200 of ₹6,000, ₹1,800 left", "₹6,000 of ₹6,000, at the limit" or "₹6,800 of ₹6,000, ₹800 over". */
export const standingText = (st) => `${inr(st.spent)} of ${inr(st.limit)}, ${st.state === 'over' ? `${inr(st.over)} over` : st.left === 0 ? 'at the limit' : `${inr(st.left)} left`}`;

const amountOf = (e) => (e && typeof e.service === 'string' ? Math.round(Number(e.amount)) : 0);

/** What each category spent in one calendar month ("2026-12"): a Map from category to rupees. Entries without a name or a positive amount are ignored. */
export function monthSpend(expenses, ym) {
  const by = new Map();
  for (const e of Array.isArray(expenses) ? expenses : []) {
    const a = amountOf(e);
    if (a > 0 && typeof e.date === 'string' && e.date.startsWith(ym)) by.set(e.service, (by.get(e.service) || 0) + a);
  }
  return by;
}

/**
 * What each category usually spends in a month: the average of the up-to-`months` calendar months before `ym` in which it spent anything (months with
 * nothing logged are not counted, so a new category is not dragged down). A Map from category to rupees; a category that never spent is missing.
 */
export function usualSpends(expenses, ym, months = 6) {
  const wanted = new Set(Array.from({ length: months }, (_, i) => ymAdd(ym, -(i + 1)))), by = new Map();
  for (const e of Array.isArray(expenses) ? expenses : []) {
    const a = amountOf(e), m = e && typeof e.date === 'string' ? e.date.slice(0, 7) : '';
    if (!(a > 0) || !wanted.has(m)) continue;
    const per = by.get(e.service) || by.set(e.service, new Map()).get(e.service);
    per.set(m, (per.get(m) || 0) + a);
  }
  const out = new Map();
  for (const [name, per] of by) { const t = [...per.values()]; out.set(name, Math.round(t.reduce((x, y) => x + y, 0) / t.length)); }
  return out;
}

const RANK = { over: 0, near: 1, ok: 2 };

/** The categories that have a budget, with where each stands in one month: over first (the most over first), then close, then fine. `names` are the categories that still exist. */
export function budgetRows(expenses, budgets, ym, names) {
  const b = cleanBudgets(budgets), spend = monthSpend(expenses, ym), rows = [];
  for (const name of names) if (b[name]) rows.push({ name, ...standing(spend.get(name) || 0, b[name]) });
  return rows.sort((x, y) => RANK[x.state] - RANK[y.state] || (x.state === 'over' ? y.over - x.over : y.pct - x.pct) || x.name.localeCompare(y.name));
}

/** "Electricity / AC ₹6,000, Cleaner Salary ₹8,000" (what History says), or "none". */
export function budgetsText(budgets) {
  const list = Object.entries(cleanBudgets(budgets));
  return list.length ? list.map(([name, amount]) => `${name} ${inr(amount)}`).join(', ') : 'none';
}
