// receivables.js - who owes what and for how long, how well the hall collects, and what next month should bring.
//
// Pure functions of the saved data; nothing here changes anything. `today` can be passed in so every result can be reproduced.
// The rules are the fee engine's own: a month's fee is due on the due day of that month and is overdue from the day after;
// a payment counts towards the months it was allocated to, and a void payment counts for nothing.
import { S } from '../store.js';
import { feeFor, spellMonths, inSpell, paidMap, cfg } from '../engine.js';
import { todayStr, daysBetween, daysInMonth, pad, ymAdd, ymLabel, sum } from '../util.js';

/** Age groups of overdue money. `from`/`to` are days since the due date. */
export const BUCKETS = [
  { id: 'd30', label: '1 to 30 days', short: '1–30', from: 1, to: 30, tone: 'warn' },
  { id: 'd60', label: '31 to 60 days', short: '31–60', from: 31, to: 60, tone: 'warn' },
  { id: 'd90', label: '61 to 90 days', short: '61–90', from: 61, to: 90, tone: 'bad' },
  { id: 'd90p', label: 'Over 90 days', short: '90+', from: 91, to: 99999, tone: 'bad' },
];
export const bucketOf = (days) => BUCKETS.find((b) => days >= b.from && days <= b.to) || null;

/** The day a month's fee falls due (the due day, kept inside short months). */
export function dueDate(ym, day = cfg().dueDay) { const [y, m] = ym.split('-').map(Number); return `${ym}-${pad(Math.min(day, daysInMonth(y, m)))}`; }
export const monthEnd = (ym) => { const [y, m] = ym.split('-').map(Number); return `${ym}-${pad(daysInMonth(y, m))}`; };

/** What a student still owes per month as of `today`: [{ ym, fee, bal, dueDate, days }]; days > 0 means overdue by that many days. */
function billsOf(s, today) {
  const paid = paidMap(s), out = [];
  for (const ym of spellMonths(s, today.slice(0, 7))) {
    const fee = feeFor(s, ym); if (!(fee > 0)) continue;
    const bal = Math.max(0, fee - (paid[ym] || 0)); if (!bal) continue;
    const dd = dueDate(ym); out.push({ ym, fee, bal, dueDate: dd, days: daysBetween(dd, today) });
  }
  return out;
}

/* ---------------------------------------------------------------- overdue money */

const byAge = (a, b) => b.days - a.days || b.amount - a.amount || a.s.name.localeCompare(b.s.name);

/**
 * Overdue money by age. `rows` lists every student who owes something overdue, oldest first (students who have left are included:
 * the money is still owed). `soon` is money due but not yet overdue. Buckets add up to `total`, which equals the fee engine's arrears.
 */
export function aging({ today = todayStr() } = {}) {
  const buckets = BUCKETS.map((b) => ({ ...b, amount: 0, bills: 0, ids: new Set() }));
  const soon = { amount: 0, ids: new Set() }, gone = { amount: 0, ids: new Set() }, rows = [];
  let total = 0, bills = 0;
  for (const s of S.students) {
    const all = billsOf(s, today); if (!all.length) continue;
    const over = all.filter((b) => b.days > 0);
    for (const b of all) if (b.days <= 0) { soon.amount += b.bal; soon.ids.add(s.id); }
    if (!over.length) continue;
    const amount = sum(over, (b) => b.bal), oldest = over.reduce((a, b) => (b.days > a.days ? b : a));
    for (const b of over) { const k = buckets.find((x) => b.days >= x.from && b.days <= x.to); k.amount += b.bal; k.bills++; k.ids.add(s.id); }
    total += amount; bills += over.length;
    if (s.status === 'LEFT') { gone.amount += amount; gone.ids.add(s.id); }
    rows.push({ s, left: s.status === 'LEFT', amount, total: amount, oldest: oldest.ym, days: oldest.days, bucket: bucketOf(oldest.days).id, months: over });
  }
  rows.sort(byAge);
  return {
    today, total, bills, students: rows.length, rows,
    byBucket: buckets.map(({ ids, ...b }) => ({ ...b, students: ids.size })),
    soon: { amount: soon.amount, students: soon.ids.size }, left: { amount: gone.amount, students: gone.ids.size },
  };
}

/**
 * Narrow the rows of aging() to some age groups (`ids` = bucket ids, empty = all). Each student keeps only the bills in those groups,
 * so the amounts add up to the group totals; `total` is still everything that student owes. Oldest first.
 */
export function narrow(rows, ids = []) {
  const want = new Set(ids); if (!want.size) return rows;
  const out = [];
  for (const r of rows) {
    const months = r.months.filter((m) => want.has(bucketOf(m.days).id)); if (!months.length) continue;
    const oldest = months.reduce((a, b) => (b.days > a.days ? b : a));
    out.push({ ...r, months, amount: sum(months, (m) => m.bal), oldest: oldest.ym, days: oldest.days, bucket: bucketOf(oldest.days).id });
  }
  return out.sort(byAge);
}

/* ---------------------------------------------------------------- how well the hall collects */

/** Payments counting towards each month for one student: Map ym -> [{ date, amount }], oldest first. */
function creditsOf(s) {
  const m = new Map();
  for (const p of s.payments) {
    if (p.voided) continue;
    for (const [ym, a] of Object.entries(p.alloc || {})) if (a > 0) (m.get(ym) || m.set(ym, []).get(ym)).push({ date: p.date, amount: a });
  }
  for (const l of m.values()) l.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  return m;
}
/** How one month's fee was settled: paid by the due date, by the end of the month, later, or not at all. */
function settle(fee, due, end, credits) {
  let covered = 0, onTime = 0, byEnd = 0, later = 0, lateDays = 0;
  for (const c of credits) {
    const take = Math.min(c.amount, fee - covered); if (take <= 0) continue;
    covered += take;
    if (c.date <= end) byEnd += take;
    if (c.date <= due) onTime += take; else { later += take; lateDays += take * daysBetween(due, c.date); }
  }
  return { onTime, byEnd, later, lateDays, owed: fee - covered };
}
/** Month by month totals for the last `months` months and the current one, and each student's payment habit over the finished ones. */
function scan(today, months) {
  const cur = today.slice(0, 7), rows = [], habits = new Map();
  for (let i = months; i >= 0; i--) { const ym = ymAdd(cur, -i); rows.push({ ym, label: ymLabel(ym), due: dueDate(ym), end: monthEnd(ym), open: ym === cur, billed: 0, onTime: 0, byEnd: 0, later: 0, owed: 0, lateDays: 0, students: 0 }); }
  for (const s of S.students) {
    const cr = creditsOf(s);
    for (const r of rows) {
      if (!inSpell(s, r.ym)) continue;
      const fee = feeFor(s, r.ym); if (!(fee > 0)) continue;
      const x = settle(fee, r.due, r.end, cr.get(r.ym) || []);
      r.billed += fee; r.onTime += x.onTime; r.byEnd += x.byEnd; r.later += x.later; r.owed += x.owed; r.lateDays += x.lateDays; r.students++;
      if (r.open) continue;
      const h = habits.get(s.id) || habits.set(s.id, { s, n: 0, onTime: 0, byEnd: 0, late: 0, lateAmt: 0, lateDays: 0 }).get(s.id);
      h.n++; if (x.onTime >= fee) h.onTime++; else h.late++; if (x.byEnd >= fee) h.byEnd++; h.lateAmt += x.later; h.lateDays += x.lateDays;
    }
  }
  return { cur, rows, habits };
}
const round = (n) => Math.round(n);

/**
 * Collection efficiency: for each month, how much of the fees was paid by the due date, later, or is still owed.
 * `hall` summarises the finished months only (the current month is still open).
 */
export function collection({ today = todayStr(), months = 6 } = {}) {
  const { rows } = scan(today, months), done = rows.filter((r) => !r.open && r.billed > 0), billed = sum(done, (r) => r.billed);
  const later = sum(done, (r) => r.later);
  return {
    today, rows: rows.filter((r) => r.billed > 0),
    hall: { months: done.length, billed, onTimePct: billed ? round((sum(done, (r) => r.onTime) / billed) * 100) : null, paidPct: billed ? round(((billed - sum(done, (r) => r.owed)) / billed) * 100) : null, avgDaysLate: later ? round(sum(done, (r) => r.lateDays) / later) : null },
  };
}

/** Active students who often pay after the due date: [{ s, n, late, avgDays }], the most reliably late first. */
export function usuallyLate({ today = todayStr(), months = 6, min = 3, limit = 8 } = {}) {
  const { habits } = scan(today, months);
  return [...habits.values()].filter((h) => h.s.status !== 'LEFT' && h.n >= min && h.late / h.n >= 0.5)
    .map((h) => ({ s: h.s, n: h.n, late: h.late, avgDays: h.lateAmt ? round(h.lateDays / h.lateAmt) : null }))
    .sort((a, b) => b.late / b.n - a.late / a.n || (b.avgDays || 0) - (a.avgDays || 0) || a.s.name.localeCompare(b.s.name)).slice(0, limit);
}

/* ---------------------------------------------------------------- what comes back, and what to expect */

/**
 * Of the money that was overdue `window` days ago, how much came in during the next `window` days? Pooled over `samples` past dates.
 * Returns { rate, bills, samples } or { rate: null } when there is too little history to say.
 */
export function recovery({ today = todayStr(), window = 30, samples = 3 } = {}) {
  let base = 0, got = 0, bills = 0;
  const dates = Array.from({ length: samples }, (_, i) => daysBack(today, window * (i + 1)));
  for (const s of S.students) {
    const cr = creditsOf(s);
    for (const ym of spellMonths(s, today.slice(0, 7))) {
      const fee = feeFor(s, ym); if (!(fee > 0)) continue;
      const due = dueDate(ym), l = cr.get(ym) || [];
      for (const t of dates) {
        if (due >= t) continue; // not yet overdue on that date
        const paidAt = (d) => Math.min(fee, sum(l.filter((c) => c.date <= d), (c) => c.amount)), before = paidAt(t), bal = fee - before;
        if (bal <= 0) continue;
        base += bal; bills++; got += paidAt(addDaysTo(t, window)) - before; // paidAt never goes above the fee, so this is at most the balance
      }
    }
  }
  return bills >= 3 && base > 0 ? { rate: got / base, bills, samples } : { rate: null, bills, samples };
}
const daysBack = (ds, n) => { const [y, m, d] = ds.split('-').map(Number), x = new Date(y, m - 1, d - n); return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`; };
const addDaysTo = (ds, n) => daysBack(ds, -n);

/**
 * Next month: the fees that will fall due, how much of them to expect by the due date and by the end of the month (from how each
 * student has actually paid, pulled towards the hall's own average when there is little history), and how much of today's overdue
 * money has usually come in within a month. An estimate from the last `months` months; it does not know about new admissions.
 */
export function forecast({ today = todayStr(), months = 6 } = {}) {
  const { cur, rows, habits } = scan(today, months), ym = ymAdd(cur, 1);
  const done = rows.filter((r) => !r.open && r.billed > 0), base = sum(done, (r) => r.billed);
  const H1 = base ? sum(done, (r) => r.onTime) / base : null, H2 = base ? sum(done, (r) => r.byEnd) / base : null, PRIOR = 2;
  let billed = 0, students = 0, onTime = 0, byEnd = 0;
  for (const s of S.students) {
    if (s.status === 'LEFT' || !inSpell(s, ym)) continue;
    const fee = feeFor(s, ym); if (!(fee > 0)) continue;
    billed += fee; students++;
    if (H1 === null) continue;
    const h = habits.get(s.id) || { n: 0, onTime: 0, byEnd: 0 };
    onTime += fee * ((h.onTime + PRIOR * H1) / (h.n + PRIOR)); byEnd += fee * ((h.byEnd + PRIOR * H2) / (h.n + PRIOR));
  }
  const over = aging({ today }), rec = recovery({ today }), old = rec.rate === null ? null : round(over.total * rec.rate);
  const have = done.length;
  return {
    today, ym, label: ymLabel(ym), billed, students, history: have, confidence: have >= 4 ? 'good' : have >= 2 ? 'fair' : have ? 'low' : 'none',
    hallOnTimePct: H1 === null ? null : round(H1 * 100), hallByEndPct: H2 === null ? null : round(H2 * 100),
    onTime: H1 === null ? null : round(onTime), byEnd: H1 === null ? null : round(byEnd),
    old: { overdue: over.total, rate: rec.rate, expected: old, bills: rec.bills },
    cash: H1 === null ? null : { cautious: round(onTime) + (old || 0), likely: round(byEnd) + (old || 0) },
  };
}
