// pricing.js - what a change of fees would do, and what it takes to cover the costs.
//
// Pure functions of the saved data; nothing here changes anything. `today` can be passed in so every result can be reproduced.
// The arithmetic is meant to be followed on paper:
//   income now           what the active students' fees add up to this month (the Revenue tab's run-rate)
//   a rise of ₹d         each chosen student pays ₹d more, so the hall gains (students × d) a month
//   a student who leaves takes away the average new fee of the chosen students
//   the rise pays off    for as long as the leavers' fees stay below the gain
// A cut works the other way round: it costs money until enough new students join to make it up.
import { S } from '../store.js';
import { feeFor, activeStudents, paidMap, allExpenses, inSpell, hallStats } from '../engine.js';
import { todayStr, ymAdd, sum } from '../util.js';

/** Costs are spread over a 30-day month, so a cost per seat-hour does not wobble with the length of the month. */
export const DAYS = 30;
const ymOf = (today) => today.slice(0, 7);
const asSet = (list) => (list ? new Set([...list].map(Number)) : null);

/* ---------------------------------------------------------------- who pays what */

/** How many students pay each fee: { rungs: [{ fee, n, income, ids }] lowest fee first, free, students, income }. Students on no fee are counted in `free`. */
export function ladder({ today = todayStr() } = {}) {
  const ym = ymOf(today), by = new Map(); let free = 0, income = 0, students = 0;
  for (const s of activeStudents()) {
    const fee = feeFor(s, ym);
    if (!(fee > 0)) { free++; continue; }
    const r = by.get(fee) || by.set(fee, { fee, n: 0, income: 0, ids: [] }).get(fee);
    r.n++; r.income += fee; r.ids.push(s.id); income += fee; students++;
  }
  return { rungs: [...by.values()].sort((a, b) => a.fee - b.fee), free, students, income };
}

/** One fee after a change. An amount is added as typed; a percentage is rounded to the nearest `round` rupees so fees stay tidy. Never below 0. */
export function newFee(fee, { kind = 'amount', value = 0 } = {}, round = 10) {
  const v = Number(value) || 0, raw = kind === 'percent' ? fee * (1 + v / 100) : fee + v;
  return Math.max(0, kind === 'percent' && round > 1 ? Math.round(raw / round) * round : Math.round(raw));
}

/* ---------------------------------------------------------------- what if the fee changes */

/**
 * What a fee change does to the monthly income. `rungs` lists the current fees that change (null = all of them); `moved` is how many
 * of those students leave because of a rise, or how many extra students join because of a cut. `breakEven` is the most students who
 * can leave and still leave the hall no worse off after a rise, or the fewest who must join to make up for a cut.
 *   dir  'up' (income rises), 'down' (a cut) or 'same'
 *   rows the chosen fees one by one: { fee, n, to }
 *   pick the picture for `moved`;  scenarios: the same for 0, 1, 2 ... students, so the owner can see where it turns
 */
export function whatIf({ change = { kind: 'amount', value: 100 }, rungs = null, moved = 0, round = 10, today = todayStr() } = {}) {
  const L = ladder({ today }), want = asSet(rungs);
  const rows = L.rungs.filter((r) => !want || want.has(r.fee)).map((r) => ({ fee: r.fee, n: r.n, to: newFee(r.fee, change, round) }));
  const n = sum(rows, (r) => r.n), now = sum(rows, (r) => r.n * r.fee), next = sum(rows, (r) => r.n * r.to);
  const gain = next - now, avgNow = n ? now / n : 0, avgNew = n ? next / n : 0, dir = gain > 0 ? 'up' : gain < 0 ? 'down' : 'same';
  const cut = dir === 'down';
  const at = (k) => { const delta = Math.round(gain + (cut ? k : -k) * avgNew); return { k, delta, income: L.income + delta, pct: L.income ? delta / L.income : 0 }; };
  // a tiny tolerance keeps exact cases exact (a gain of 600 against fees of 200 is 3, not 2.9999999)
  const breakEven = !avgNew ? 0 : cut ? Math.ceil(-gain / avgNew - 1e-9) : Math.min(n, Math.max(0, Math.floor(gain / avgNew + 1e-9)));
  const k = Math.max(0, Math.min(Math.round(Number(moved) || 0), cut ? 200 : n));
  const top = Math.min(cut ? 200 : n, Math.max(k, Math.min(12, Math.max(5, breakEven + 2))));
  return { today, dir, rows, n, now, next, gain, avgNow, avgNew, base: L.income, students: L.students, free: L.free, moved: k, pick: at(k), breakEven, scenarios: Array.from({ length: top + 1 }, (_, i) => at(i)) };
}

/** The first month from `from` that the student has not yet paid in full at the fee they are on: a fee that changes starts there, so months paid ahead keep their price. */
export function startFor(s, from) {
  const paid = paidMap(s); let ym = from;
  for (let i = 0; i < 60; i++) { const fee = feeFor(s, ym); if (fee > 0 && (paid[ym] || 0) >= fee) ym = ymAdd(ym, 1); else break; }
  return ym;
}

/**
 * What applying a change from month `from` would do, student by student: [{ sid, s, fee, to, from, ahead }].
 * `ahead` marks students who paid beyond `from`: their new fee starts later. Students who already have a fee change planned
 * after that start are left alone and listed in `kept`.
 */
export function plan({ change = { kind: 'amount', value: 100 }, rungs = null, from, round = 10, today = todayStr() } = {}) {
  const want = asSet(rungs), ym = ymOf(today), start = from || ymAdd(ym, 1), items = [], kept = [];
  for (const s of activeStudents()) {
    const now = feeFor(s, ym); if (!(now > 0) || (want && !want.has(now))) continue;
    const at = startFor(s, start), fee = feeFor(s, at), to = newFee(fee, change, round);
    if (to === fee) continue;
    if ((s.feePlan || []).some((p) => p.from > at)) { kept.push({ s, why: 'A later fee change is already planned' }); continue; }
    items.push({ sid: s.id, s, fee, to, from: at, ahead: at > start });
  }
  const byMonth = new Map(); for (const i of items) byMonth.set(i.from, (byMonth.get(i.from) || 0) + 1);
  return { from: start, items, kept, gain: sum(items, (i) => i.to - i.fee), months: [...byMonth.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([m, n]) => ({ ym: m, n })) };
}

/* ---------------------------------------------------------------- how the hall has moved */

/** How many students usually leave and join in a month, over up to `months` finished months. null when there is no finished month to look at. */
export function movement({ today = todayStr(), months = 6 } = {}) {
  const cur = ymOf(today); let first = null;
  for (const s of S.students) for (const sp of s.spells) if (!first || sp.from < first) first = sp.from;
  if (!first) return null;
  const list = []; // the month everyone was first entered is skipped: nobody "joined" then, the register started
  for (let i = months; i >= 1; i--) { const ym = ymAdd(cur, -i); if (ym > first) list.push(ym); }
  if (!list.length) return null;
  let left = 0, joined = 0, members = 0;
  for (const s of S.students) for (const ym of list) { if (inSpell(s, ym)) members++; for (const sp of s.spells) { if (sp.to === ym) left++; if (sp.from === ym) joined++; } }
  const avg = members / list.length;
  return { months: list.length, left: left / list.length, joined: joined / list.length, members: avg, leftPct: avg ? left / list.length / avg : null };
}

/* ---------------------------------------------------------------- what the hall costs, and where it breaks even */

/** The average cost the owner has logged over the last `months` finished months that have any expense: { avg, months } (avg is null when nothing is logged). */
export function loggedCosts({ today = todayStr(), months = 3 } = {}) {
  const cur = ymOf(today), by = new Map();
  for (const e of allExpenses()) { const ym = e.date.slice(0, 7); if (ym < cur) by.set(ym, (by.get(ym) || 0) + e.amount); }
  const list = [...by.entries()].sort((a, b) => b[0].localeCompare(a[0])).slice(0, months);
  return list.length ? { avg: Math.round(sum(list, ([, v]) => v) / list.length), months: list.length, list: list.map(([ym, total]) => ({ ym, total })) } : { avg: null, months: 0, list: [] };
}

/**
 * Where the hall breaks even for a monthly cost: what a seat-hour costs and earns, how full the hall must be, how many students that is,
 * and what is left over. Income is taken to grow in step with the hours sold (the average price of a booked hour stays the same).
 * `bump` asks what an extra rupee amount on every fee would do. Returns null when there is no cost to work with.
 */
export function breakEven({ cost, bump = 100, today = todayStr() } = {}) {
  if (!(cost > 0)) return null;
  const L = ladder({ today }), h = hallStats(), income = L.income, students = L.students, avgFee = students ? income / students : 0;
  const cap = h.cap, used = h.used, util = cap ? used / cap : 0;
  const needOcc = income > 0 && util > 0 ? cost / (income / util) : null, margin = income - cost;
  const income2 = income + bump * students, needOcc2 = income2 > 0 && util > 0 ? cost / (income2 / util) : null;
  return {
    cost, income, students, avgFee, cap, used, util, margin,
    costPerSeatHour: cap ? cost / (cap * DAYS) : null, earnPerHour: used ? income / (used * DAYS) : null, idleHours: Math.max(0, cap - used),
    needOcc, reachable: needOcc !== null && needOcc <= 1, needStudents: avgFee > 0 ? Math.ceil(cost / avgFee - 1e-9) : null,
    spare: avgFee > 0 ? Math.floor(margin / avgFee + 1e-9) : null, perPoint: util > 0 ? income / (util * 100) : null,
    bump: { amount: bump, gain: bump * students, needOcc: needOcc2 },
  };
}
