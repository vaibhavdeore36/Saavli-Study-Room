// engine.js - read-only business logic: seat packing, fee ledger, attendance, revenue.
// Everything is derived from the store; results are memoised per store revision + calendar day.
import { S, meta } from './store.js';
import { overlaps, ymAdd, ymIdx, ymFromIdx, curYm, todayStr, nowHour, sum, addDays, ymYear } from './util.js';
import { isCharge, liveDeposits, heldOf, asReceipt } from './lib/charges.js';
import { budgetRows } from './lib/budgets.js';

export const cfg = () => ({ seats: S.settings.totalSeats, open: S.settings.openHour, close: S.settings.closeHour, dueDay: S.settings.feeDueDay });

let memoKey = '', memo = null;
function ix() {
  const key = `${meta.rev}|${todayStr()}`;
  if (key === memoKey) return memo;
  const { seats } = cfg();
  const bySeat = Array.from({ length: seats + 1 }, () => []);
  const active = [], byId = new Map();
  for (const s of S.students) {
    byId.set(s.id, s);
    if (s.status === 'LEFT') continue;
    active.push(s);
    s.slots.forEach((sl, idx) => { if (sl.seat >= 1 && sl.seat <= seats) bySeat[sl.seat].push({ sid: s.id, s, seat: sl.seat, start: sl.start, end: sl.end, idx }); });
  }
  bySeat.forEach((a) => a.sort((x, y) => x.start - y.start));
  memoKey = key; memo = { bySeat, active, byId, fees: new Map(), att: new Map() };
  return memo;
}

/* ================= students & seats ================= */
export const activeStudents = () => ix().active;
export const studentById = (id) => ix().byId.get(id) || null;
/** The live receipt (with its student) that already carries a bank reference, or null. A reference can be on one receipt only. */
/** Every bank reference that is on a live receipt or a live deposit record (a cancelled one gives its reference back). */
export function usedRefs() {
  const set = new Set();
  for (const s of S.students) { for (const p of s.payments) if (p.ref && !p.voided) set.add(p.ref); for (const d of liveDeposits(s)) if (d.ref) set.add(d.ref); }
  return set;
}
export function receiptByRef(ref) {
  if (!ref) return null;
  for (const s of S.students) {
    for (const p of s.payments) if (!p.voided && p.ref === ref) return { s, p };
    for (const d of liveDeposits(s)) if (d.ref === ref) return { s, p: asReceipt(d) }; // a deposit taken by transfer: its record reads like a receipt
  }
  return null;
}
export const seatBookings = (seat) => ix().bySeat[seat] || [];
export const slotHours = (sl) => sl.end - sl.start;
export const studentHours = (s) => sum(s.slots, slotHours);
export const seatHours = (seat) => sum(seatBookings(seat), (b) => b.end - b.start);
export const seatCapacity = () => cfg().close - cfg().open;

export function freeIntervals(seat, ignoreSid = null) {
  const { open, close } = cfg(); const free = []; let cur = open;
  for (const b of seatBookings(seat)) {
    if (b.sid === ignoreSid) continue;
    if (b.start > cur) free.push({ start: cur, end: b.start });
    cur = Math.max(cur, b.end);
  }
  if (cur < close) free.push({ start: cur, end: close });
  return free;
}

/** First booking that clashes with [start,end) on a seat. `ignore` = { sid, idx? } skips that student's slot (or all their slots when idx is omitted). */
export function conflictFor(seat, start, end, ignore = null) {
  return seatBookings(seat).find((b) => !(ignore && b.sid === ignore.sid && (ignore.idx === undefined || ignore.idx === b.idx)) && overlaps(start, end, b.start, b.end)) || null;
}
export const validSlot = (start, end) => { const { open, close } = cfg(); return Number.isFinite(start) && Number.isFinite(end) && end > start && start >= open && end <= close; };

/** Rank every seat that can take [start,end). Perfect fits (no leftover fragments) first; empty seats are protected for full-day buyers. */
export function findSeats(start, end, { ignore = null } = {}) {
  const { seats, open, close } = cfg(); const out = [];
  for (let seat = 1; seat <= seats; seat++) {
    const bks = seatBookings(seat).filter((b) => b.sid !== ignore);
    if (bks.some((b) => overlaps(start, end, b.start, b.end))) continue;
    let lo = open, hi = close;
    for (const b of bks) { if (b.end <= start) lo = Math.max(lo, b.end); if (b.start >= end) hi = Math.min(hi, b.start); }
    const before = start - lo, after = hi - end, shared = bks.length > 0;
    let score, kind, badge;
    if (shared) {
      score = Math.max(50, 100 - (before > 0 ? 8 + before * 2 : 0) - (after > 0 ? 8 + after * 2 : 0));
      kind = before === 0 && after === 0 ? 'perfect' : 'fit';
      badge = kind === 'perfect' ? 'Perfect fit' : `Fits gap · ${before + after}h left`;
    } else if (start === open && end === close) { score = 100; kind = 'full'; badge = 'Fresh full-day seat'; }
    else { score = Math.max(10, 45 - (before + after)); kind = 'empty'; badge = 'Empty seat (keep for full-day)'; }
    out.push({ seat, bookings: bks, shared, score, kind, badge, before, after, tags: S.seatTags[seat] || [] });
  }
  return out.sort((a, b) => b.score - a.score || a.seat - b.seat);
}

export function splitSuggestion(start, end) {
  const { seats } = cfg();
  for (let mid = start + 1; mid < end; mid += 0.5) {
    let a = null, b = null;
    for (let s = 1; s <= seats; s++) {
      const bks = seatBookings(s);
      if (!a && !bks.some((x) => overlaps(start, mid, x.start, x.end))) a = s;
      if (!b && !bks.some((x) => overlaps(mid, end, x.start, x.end))) b = s;
    }
    if (a && b) return { mid, seatA: a, seatB: b };
  }
  return null;
}

export function liveNow() {
  const { open, close } = cfg(); const h = Math.min(close - 0.5, Math.max(open, nowHour()));
  const open_ = nowHour() >= open && nowHour() < close;
  const scheduled = [];
  for (const s of activeStudents()) for (const sl of s.slots) if (overlaps(h, h + 0.5, sl.start, sl.end)) { scheduled.push({ s, seat: sl.seat, start: sl.start, end: sl.end }); break; }
  return { hour: h, isOpen: open_, scheduled, occupied: scheduled.length };
}

export function hallStats() {
  const { seats, open, close } = cfg(); const act = activeStudents();
  const cap = seats * (close - open), used = sum(act, studentHours);
  let shared = 0, emptySeats = 0, fullSeats = 0;
  for (let i = 1; i <= seats; i++) { const n = seatBookings(i).length, h = seatHours(i); if (n > 1) shared++; if (n === 0) emptySeats++; if (h >= close - open) fullSeats++; }
  return { seats, cap, used, util: cap ? Math.round((used / cap) * 100) : 0, shared, emptySeats, fullSeats, active: act.length };
}

/* ================= fees ================= */
export function suggestFee(hours) {
  const rc = S.settings.rateCard;
  if (rc && rc.enabled) { const t = [...rc.tiers].sort((a, b) => a.upTo - b.upTo).find((x) => hours <= x.upTo); if (t) return t.fee; }
  return S.settings.defaultMonthlyFee;
}

export function feeFor(s, ym) {
  const plan = s.feePlan; let fee = s.monthlyFee;
  if (plan && plan.length) { fee = plan[0].fee; for (const p of plan) if (p.from <= ym) fee = p.fee; }
  return fee;
}
export function paidMap(s) {
  const m = {};
  for (const p of s.payments) { if (p.voided) continue; for (const [ym, a] of Object.entries(p.alloc || {})) m[ym] = (m[ym] || 0) + a; }
  return m;
}
/** Rupees of advance discount given on a student's live payments: the months were settled at the full fee, with this much less in cash. */
const pos = (v) => (Number.isFinite(v) && v > 0 ? v : 0); // a hand-edited backup may hold anything: only a positive number counts
export const discountTotal = (s) => sum(s.payments.filter((p) => !p.voided), (p) => pos(p.discount));
/**
 * What a payment earns for month `ym` in the accrual view: what it settles there at the full fee, less the discount given for that month.
 * A one-time charge (the admission fee) pays no month: it earns its whole amount in the month it was received.
 */
export const earnedIn = (p, ym) => {
  if (p.voided) return 0;
  if (isCharge(p)) return String(p.date).slice(0, 7) === ym ? pos(p.amount) : 0;
  return Math.max(0, pos(p.alloc && p.alloc[ym]) - pos(p.discBy && p.discBy[ym]));
};
export function spellMonths(s, upTo = curYm()) {
  const set = new Set();
  for (const sp of s.spells) {
    const to = sp.to && sp.to < upTo ? sp.to : upTo;
    for (let i = ymIdx(sp.from); i <= ymIdx(to); i++) set.add(ymFromIdx(i));
  }
  return [...set].sort();
}
export function inSpell(s, ym) { return s.spells.some((sp) => sp.from <= ym && (!sp.to || ym <= sp.to)); }

export function monthState(s, ym, paid, now) {
  const due = feeFor(s, ym), got = paid[ym] || 0, bal = Math.max(0, due - got);
  let st;
  if (bal === 0) st = 'PAID';
  else if (ym < now.ym) st = 'ARREAR';
  else if (ym === now.ym) st = now.day > cfg().dueDay ? 'ARREAR' : 'DUE';
  else st = 'FUTURE';
  return { ym, due, paid: got, bal, st, partial: got > 0 && bal > 0 };
}

/** Full fee picture for a student, derived only from payments + spells + fee plan. */
export function feeSummary(s) {
  const I = ix(); const hit = I.fees.get(s.id); if (hit) return hit;
  const nowYm = curYm(), day = new Date().getDate(), now = { ym: nowYm, day };
  const paid = paidMap(s);
  const rows = spellMonths(s, nowYm).map((ym) => monthState(s, ym, paid, now));
  const arrears = rows.filter((r) => r.st === 'ARREAR'), dueSoon = rows.filter((r) => r.st === 'DUE');
  let adv = 0;
  if (s.status !== 'LEFT') for (let i = 1; i <= 36; i++) {
    const ym = ymAdd(nowYm, i); if (!inSpell(s, ym)) break;
    const m = monthState(s, ym, paid, now); if (m.bal === 0 && m.due > 0) adv++; else break;
  }
  const cur = rows.find((r) => r.ym === nowYm);
  const status = arrears.length ? 'ARREARS' : dueSoon.length ? 'DUE' : adv > 0 ? 'ADVANCE' : 'PAID';
  const res = {
    status, rows, arrears, dueSoon, arrearsAmt: sum(arrears, (r) => r.bal), dueAmt: sum(dueSoon, (r) => r.bal),
    arrearMonths: arrears.map((r) => r.ym), advance: adv, paidTill: adv > 0 ? ymAdd(nowYm, adv) : (cur && cur.bal === 0 ? nowYm : null),
    totalPaid: sum(Object.values(paid)) - discountTotal(s), curMonth: cur || null, fee: feeFor(s, nowYm), paid,
  };
  I.fees.set(s.id, res); return res;
}
export const totalPaidBy = (s) => sum(s.payments.filter((p) => !p.voided), (p) => p.amount);

/** Split an amount across months oldest-first so partial payments are tracked exactly. */
export function allocate(s, months, amount) {
  const paid = paidMap(s), alloc = {}; let left = amount;
  const sorted = [...months].sort();
  sorted.forEach((ym, i) => {
    const need = Math.max(0, feeFor(s, ym) - (paid[ym] || 0));
    const give = i === sorted.length - 1 ? left : Math.min(need, left); // surplus lands on the last month (overpay / advance)
    alloc[ym] = give; left -= give;
  });
  return alloc;
}

export function tenure(s) {
  const nowYm = curYm(); let total = 0, current = 0;
  s.spells.forEach((sp, i) => {
    const to = sp.to || nowYm, n = Math.max(1, ymIdx(to) - ymIdx(sp.from) + 1);
    total += n; if (i === s.spells.length - 1) current = n;
  });
  total += s.priorExtra || 0;
  return { current, total, previous: total - current, joined: s.spells.length ? s.spells[s.spells.length - 1].from : nowYm, first: s.spells.length ? s.spells[0].from : nowYm, rejoined: s.spells.length > 1 };
}

/* ================= attendance & churn ================= */
export function attendanceStats(s, window = 21) {
  const I = ix(); const k = `${s.id}|${window}`; if (I.att.has(k)) return I.att.get(k);
  const today = todayStr(), firstYm = s.spells.length ? s.spells[0].from : '0000-00';
  let taken = 0, present = 0, streak = 0, streakOpen = true, last = null;
  for (let i = 0; i < window; i++) {
    const d = addDays(today, -i), day = S.attendance[d];
    if (d.slice(0, 7) < firstYm || !inSpell(s, d.slice(0, 7))) continue;
    if (!day || !Object.keys(day).length) continue;           // roll call not taken that day: not counted
    if (i === 0 && !day[s.id]) continue;                       // today is still in progress
    taken++;
    if (day[s.id]) { present++; if (!last) last = d; streakOpen = false; } else if (streakOpen) streak++;
  }
  const rate = taken ? present / taken : null;
  let risk = 'NONE';
  if (s.status !== 'LEFT' && taken >= 3) { if (streak >= S.settings.churnDays) risk = 'HIGH'; else if (taken >= 6 && rate < 0.5) risk = 'MED'; }
  const out = { taken, present, rate, streak, last, risk };
  I.att.set(k, out); return out;
}
export const churnList = () => activeStudents().map((s) => ({ s, a: attendanceStats(s) })).filter((x) => x.a.risk !== 'NONE').sort((a, b) => (b.a.risk === 'HIGH') - (a.a.risk === 'HIGH') || b.a.streak - a.a.streak);

/* ================= money ================= */
export function allPayments(includeVoided = false) {
  const out = [];
  for (const s of S.students) for (const p of s.payments) if (includeVoided || !p.voided) out.push({ s, p });
  return out;
}
export function allExpenses() {
  const out = [];
  for (const [date, l] of Object.entries(S.calendarLogs)) for (const e of l.expenses || []) out.push({ date, ...e });
  return out;
}
/** Where each kind of spending stands against its monthly budget in one month (default: this one). Only categories that still exist in the lists count. */
export const budgetStatus = (ym = curYm()) => budgetRows(allExpenses(), S.settings.budgets, ym, [...S.expenseCategories, ...S.cleanerServices]);
export function yearOptions() {
  const ys = new Set([Number(curYm().slice(0, 4)), Number(curYm().slice(0, 4)) + 1]);
  for (const s of S.students) { s.spells.forEach((sp) => ys.add(ymYear(sp.from))); s.payments.forEach((p) => ys.add(Number(p.date.slice(0, 4)))); }
  Object.keys(S.calendarLogs).forEach((d) => ys.add(Number(d.slice(0, 4))));
  const arr = [...ys].filter(Boolean).sort((a, b) => a - b); const lo = arr[0], hi = arr[arr.length - 1];
  return Array.from({ length: hi - lo + 1 }, (_, i) => lo + i);
}
/** Per-month dues vs collections, by the month a fee is FOR (accrual view) */
export function monthDueCollected(ym) {
  let due = 0, got = 0;
  for (const s of S.students) {
    if (!inSpell(s, ym)) continue;
    const d = feeFor(s, ym); due += d; got += Math.min(d, paidMap(s)[ym] || 0);
  }
  return { due, got };
}
export function monthlyRunRate() { return sum(activeStudents(), (s) => feeFor(s, curYm())); }

/** What the hall holds for students as security deposits: { total, n: students holding one, leftN, leftTotal: those who have left and are not settled }. */
export function depositsHeld() {
  let total = 0, n = 0, leftN = 0, leftTotal = 0;
  for (const s of S.students) { const h = heldOf(s); if (h > 0) { total += h; n++; if (s.status === 'LEFT') { leftN++; leftTotal += h; } } }
  return { total, n, leftN, leftTotal };
}

/**
 * Money movement for one calendar day (used by Day Close and the Today screen).
 * cashIn ... totalIn, count: fees and charges received that day. Money taken out of a deposit to pay fees is not new money, so it is left out.
 * depIn, depOut: security deposits taken and refunded (not income). drawerIn, drawerOut: all the cash that went into and out of the drawer.
 */
export function cashFlow(date) {
  let cashIn = 0, upiIn = 0, bankIn = 0, otherIn = 0, count = 0;
  for (const { p } of allPayments()) {
    if (p.date !== date || p.fromDeposit) continue; count++;
    if (p.mode === 'Cash') cashIn += p.amount; else if (p.mode === 'UPI') upiIn += p.amount; else if (p.mode === 'Bank') bankIn += p.amount; else otherIn += p.amount;
  }
  const depIn = { cash: 0, upi: 0, bank: 0, other: 0, total: 0 }, depOut = { cash: 0, other: 0, total: 0 }; let moved = 0;
  for (const s of S.students) for (const d of liveDeposits(s)) {
    if (d.date !== date) continue;
    if (d.kind === 'in') { const a = pos(d.amount); moved++; depIn.total += a; if (d.mode === 'Cash') depIn.cash += a; else if (d.mode === 'UPI') depIn.upi += a; else if (d.mode === 'Bank') depIn.bank += a; else depIn.other += a; }
    else { const a = pos(d.calc && d.calc.refund); if (!(a > 0)) continue; moved++; depOut.total += a; if (d.mode === 'Cash') depOut.cash += a; else depOut.other += a; }
  }
  const exps = (S.calendarLogs[date] && S.calendarLogs[date].expenses) || [];
  const cashOut = sum(exps.filter((e) => (e.mode || 'Cash') === 'Cash'), (e) => e.amount), otherOut = sum(exps.filter((e) => (e.mode || 'Cash') !== 'Cash'), (e) => e.amount);
  return { cashIn, upiIn, bankIn, otherIn, totalIn: cashIn + upiIn + bankIn + otherIn, cashOut, otherOut, count, expenses: exps,
    depIn, depOut, drawerIn: cashIn + depIn.cash, drawerOut: cashOut + depOut.cash, touched: count + moved };
}
