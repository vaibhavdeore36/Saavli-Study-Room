// matching.js - which student paid each credit of a statement, and which receipts of the books the bank already shows.
//
// Pure functions of the saved data and the credits (lib/statement.js); nothing here changes anything.
// Every credit ends in exactly one pile:
//   done     the bank's reference is already on a receipt - nothing to do;
//   ignored  the owner said earlier that this credit is not a fee;
//   booked   a receipt of the same amount and date is already in the books, without a reference - link them instead of recording twice;
//   sure     the payer is clear (phone, a payer seen before, or the full name, and nobody else fits) and the amount is exactly what is owed;
//   check    there is a likely student, but a person should look (also: a second "sure" credit for a student who has one already);
//   none     nothing points to anyone.
// A match is only ever a proposal. Nothing is recorded until the owner accepts it.
import { S } from '../store.js';
import { feeSummary, feeFor, inSpell } from '../engine.js';
import { liveDeposits, asReceipt } from './charges.js';
import { curYm, daysBetween, phone10, ymAdd, ymRunsLabel } from '../util.js';

/** How far a receipt's date may be from the bank's date: the owner may record a payment a few days later (5) or a little before it shows (3). */
export const WINDOW = { before: 3, after: 5 };
const SURE = 0.85;      // how clearly the payer must be known for a credit to be called sure
const APART = 0.25;     // and how far ahead of the next student
const MINIMUM = 0.3;    // below this a student is not worth showing

/* ---------------------------------------------------------------- words */

const STOP = new Set('UPI IMPS NEFT RTGS CR DR P2A P2M P2P PAYMENT PAYMENTS PAID FROM TO BY PHONE PHONEPE GPAY GOOGLE PAY BHIM TRANSFER TRF BANK FEE FEES REF NO REFNO MOB MOBILE CREDIT CREDITED RECEIVED COLLECT REQUEST AC ACCOUNT THRU VIA THROUGH ONLINE NA NIL XX VPA LTD LIMITED MR MRS MS MISS SHRI SMT SRI KUM DR STUDY ROOM LIBRARY MONEY SAVINGS CURRENT SELF DEPOSIT CASH CHQ CHEQUE CLG CLEARING INWARD OUTWARD HDFC SBIN SBI ICIC ICICI UTIB AXIS KKBK KOTAK BARB PUNB PNB CNRB CANARA IDIB YESB FDRL INDB IDFB BKID MAHB UBIN OKHDFCBANK OKSBI OKICICI OKAXIS YBL IBL AXL APL PTYES PTHDFC PTSBI PAYTM'.split(' '));
const HONOR = new Set(['MR', 'MRS', 'MS', 'MISS', 'SHRI', 'SMT', 'SRI', 'KUM', 'DR']);

/** The words of a narration that can name a person: capital letters only, no bank words, no digits, the part of a UPI id after @ removed. */
export function tokensOf(text, extraStop = []) {
  const t = String(text || '').replace(/@[a-z0-9.]+/gi, ' ').replace(/[^A-Za-z]+/g, ' ').toUpperCase().trim(); if (!t) return [];
  const more = new Set(extraStop);
  return t.split(' ').filter((w) => w && !STOP.has(w) && !more.has(w));
}
/** The words of a person's name. */
const nameTokens = (name) => String(name || '').replace(/[^A-Za-z]+/g, ' ').toUpperCase().trim().split(' ').filter((w) => w && !HONOR.has(w));

function lev1(a, b) { // true when a and b differ by at most one letter added, dropped or changed
  if (a === b) return true; const d = a.length - b.length; if (Math.abs(d) > 1) return false;
  let i = 0, j = 0, miss = 0;
  while (i < a.length && j < b.length) { if (a[i] === b[j]) { i++; j++; continue; } if (++miss > 1) return false; if (d > 0) i++; else if (d < 0) j++; else { i++; j++; } }
  return miss + (a.length - i) + (b.length - j) <= 1;
}
/** How well two words are the same person's word: 1 equal, .85 one cut short ("SHA" for "SHARMA"), .8 one typo, .35 an initial, 0 otherwise. */
export function sim(x, y) {
  if (x === y) return 1;
  const [a, b] = x.length <= y.length ? [x, y] : [y, x];
  if (a.length === 1) return b[0] === a ? 0.35 : 0;
  if (a.length >= 3 && b.startsWith(a)) return 0.85;
  if (a.length >= 5 && lev1(a, b)) return 0.8;
  return 0;
}
/**
 * How much of a person's name is found in the narration, weighted so that a rare word counts more than "KUMAR": { score: 0 to 1, full }.
 * `full` means the whole name is there: at least two words, each one the same word or one cut short by the bank (not a typo, not an initial).
 */
export function nameFit(name, narr, weight = () => 1) {
  if (!name.length || !narr.length) return { score: 0, full: false };
  const used = new Set(); let got = 0, all = 0, whole = name.length >= 2;
  for (const t of name) {
    const w = weight(t); all += w; let best = 0, at = -1;
    narr.forEach((n, i) => { if (used.has(i)) return; const v = sim(t, n); if (v > best) { best = v; at = i; } });
    if (at >= 0) { used.add(at); got += w * best; }
    if (best < 0.85) whole = false;
  }
  return { score: all ? got / all : 0, full: whole };
}
export const nameScore = (name, narr, weight) => nameFit(name, narr, weight).score;
/** How far a name match counts as proof of who paid. Only a whole name counts as strong; anything less is a lead. */
const tier = (v, full) => (v >= 0.9 && full ? 0.88 : v >= 0.7 ? 0.6 : v >= 0.5 ? 0.4 : v >= 0.3 ? 0.2 : 0);

/* ---------------------------------------------------------------- what a student can pay now */

/** The months a student can pay now, oldest first, with what is still owed for each: arrears, what is due, then up to a year ahead. */
export function openMonths(s, ahead = 12) {
  const f = feeSummary(s), out = f.rows.filter((r) => r.bal > 0).map((r) => ({ ym: r.ym, bal: r.bal, st: r.st }));
  if (s.status === 'LEFT') return out;
  const now = curYm();
  for (let i = 1; i <= ahead; i++) {
    const ym = ymAdd(now, i); if (!inSpell(s, ym)) break;
    const bal = feeFor(s, ym) - (f.paid[ym] || 0); if (bal > 0) out.push({ ym, bal, st: 'FUTURE' });
  }
  return out;
}

/**
 * Which months an amount settles, from the oldest: { months, fit, label, left | extra }.
 * fit 'exact': the amount equals what those months still owe; 'part': it is less than the last of them needs (left = what remains);
 * 'extra': it is more than everything open (extra = the surplus, which lands on the last month, as in Collect).
 */
export function plan(s, amount) {
  const open = openMonths(s), months = []; let cum = 0;
  for (const m of open) {
    months.push(m.ym); cum += m.bal;
    if (cum === amount) return { months, fit: 'exact', label: ymRunsLabel(months) };
    if (cum > amount) return { months, fit: 'part', label: ymRunsLabel(months), left: cum - amount };
  }
  const list = months.length ? months : [ymAdd(curYm(), 1)];
  return { months: list, fit: 'extra', label: ymRunsLabel(list), extra: amount - cum };
}

/* ---------------------------------------------------------------- matching */

const lastDigits = (p) => phone10(p).slice(-4);
const PHONE = /(?<!\d)(?:91)?([6-9]\d{9})(?!\d)/g; // a 10-digit mobile number, with or without 91 in front

function indexStudents(extraStop) {
  const people = S.students.map((s, i) => {
    const self = nameTokens(s.name), parent = nameTokens(s.parentName);
    const aliases = [...new Set(s.payments.filter((p) => !p.voided && p.payer).map((p) => tokensOf(p.payer, extraStop).join(' ')).filter(Boolean))].map((a) => a.split(' '));
    const phones = [['self', phone10(s.phone)], ['parent', phone10(s.parentPhone)]].filter(([, n]) => /^[6-9]\d{9}$/.test(n));
    return { i, s, self, parent, aliases, phones };
  });
  const df = new Map(), byPrefix = new Map(), byPhone = new Map(), N = Math.max(1, people.length);
  for (const p of people) {
    const words = new Set([...p.self, ...p.parent]);
    for (const w of words) df.set(w, (df.get(w) || 0) + 1);
    for (const w of new Set([...words, ...p.aliases.flat()])) if (w.length >= 3) { const k = w.slice(0, 3); (byPrefix.get(k) || byPrefix.set(k, new Set()).get(k)).add(p.i); }
    for (const [, n] of p.phones) (byPhone.get(n) || byPhone.set(n, new Set()).get(n)).add(p.i);
  }
  return { people, byPrefix, byPhone, weight: (w) => Math.log(1 + N / (df.get(w) || 1)) };
}

/** Everyone who owes exactly an amount (some run of their oldest unpaid months adds up to it): Map amount -> [student]. */
function owedIndex() {
  const m = new Map();
  for (const s of S.students) {
    let cum = 0; const seen = new Set();
    for (const r of feeSummary(s).rows) { if (!(r.bal > 0)) continue; cum += r.bal; if (!seen.has(cum)) { seen.add(cum); (m.get(cum) || m.set(cum, []).get(cum)).push(s); } }
  }
  return m;
}

const why = {
  phone: (who, last) => `${who === 'parent' ? 'Parent\'s phone' : 'Phone'} ending ${last}`,
  alias: () => 'Paid like this before',
  nameFull: () => 'Full name matches', nameParent: () => 'Parent\'s name matches', namePart: () => 'Name partly matches', nameWeak: () => 'A word of the name matches',
  fit: (f) => (f === 'exact' ? 'The amount is exactly what is owed' : f === 'part' ? 'Less than is owed' : 'More than is owed'),
  only: (amount) => `Only student who owes exactly ₹${amount.toLocaleString('en-IN')}`,
};

/**
 * Score every credit against every student that could have paid it.
 * Returns the list of items (see the top of the file), counts, sums and the receipts that the statement does not show.
 */
export function matchAll({ credits, range = null } = {}) {
  const hall = String(S.settings.hallName || '').replace(/[^A-Za-z]+/g, ' ').toUpperCase().split(' ').filter((w) => w.length > 2);
  const X = indexStudents(hall), owed = owedIndex(), dismissed = (S.recon && S.recon.dismissed) || {};
  const refs = new Map(), loose = new Map(); // receipts that carry a reference / that are not cash and carry none yet
  for (const s of S.students) for (const p of s.payments) {
    if (p.voided) continue;
    if (p.ref) refs.set(p.ref, { s, p }); else if (p.mode !== 'Cash') (loose.get(p.amount) || loose.set(p.amount, []).get(p.amount)).push({ s, p });
  }
  // a deposit taken (or refunded) by transfer carries its reference too, so that credit counts as recorded; it is never offered as a fee to link to
  for (const s of S.students) for (const d of liveDeposits(s)) if (d.ref) refs.set(d.ref, { s, p: asReceipt(d) });
  const items = credits.map((c, n) => ({ credit: c, n, kind: 'none', pick: null, cands: [], booked: null, done: null, repeat: !!c.again, shared: false }));
  const byStudent = items.map(() => new Map()); // credit -> student id -> identity strength, for linking to receipts below

  items.forEach((it, n) => {
    const c = it.credit, hit = refs.get(c.key);
    if (hit) { it.kind = 'done'; it.done = hit; return; }
    if (dismissed[c.key]) { it.kind = 'ignored'; return; }
    // who could it be
    const narr = tokensOf(c.text, hall), nospace = String(c.text || '').replace(c.ref || '\u0000', ' ');
    const cand = new Set();
    for (const w of narr) if (w.length >= 3) for (const i of X.byPrefix.get(w.slice(0, 3)) || []) cand.add(i);
    const phones = new Set(); for (const m of nospace.matchAll(PHONE)) phones.add(m[1]);
    for (const ph of phones) for (const i of X.byPhone.get(ph) || []) cand.add(i);
    const sameOwed = owed.get(c.amount) || [];
    const list = [];
    for (const i of cand) {
      const P = X.people[i], reasons = []; let phoneW = 0, aliasW = 0, nameW = 0;
      for (const [who, ph] of P.phones) if (phones.has(ph)) { phoneW = 0.97; reasons.push(why.phone(who, lastDigits(ph))); break; }
      let al = 0; for (const a of P.aliases) al = Math.max(al, nameScore(a, narr)); if (al >= 0.8) { aliasW = 0.92 * al; reasons.push(why.alias()); }
      const own = nameFit(P.self, narr, X.weight), par = P.parent.length ? nameFit(P.parent, narr, X.weight) : { score: 0, full: false };
      const viaParent = par.score * 0.95 > own.score, best = viaParent ? { score: par.score * 0.95, full: par.full } : own, t = tier(best.score, best.full);
      if (t) { nameW = t; reasons.push(viaParent && t >= 0.88 ? why.nameParent() : t >= 0.88 ? why.nameFull() : t >= 0.4 ? (viaParent ? why.nameParent() : why.namePart()) : why.nameWeak()); }
      const idStrength = 1 - (1 - phoneW) * (1 - aliasW) * (1 - nameW);
      if (idStrength > 0) { list.push({ s: P.s, idStrength, reasons }); byStudent[n].set(P.s.id, idStrength); }
    }
    // a student who owes exactly this and nobody else does
    if (sameOwed.length === 1 && !list.some((x) => x.s === sameOwed[0])) { list.push({ s: sameOwed[0], idStrength: 0, reasons: [why.only(c.amount)] }); }
    for (const x of list) {
      const pl = plan(x.s, c.amount), k = Math.max(1, sameOwed.length), exactNow = sameOwed.includes(x.s);
      const fitW = pl.fit === 'exact' ? (exactNow ? 0.35 / (1 + 0.15 * (k - 1)) : 0.2 / (1 + 0.15 * (k - 1))) : pl.fit === 'part' ? 0.05 : 0;
      x.plan = pl; x.score = 1 - (1 - x.idStrength) * (1 - fitW);
      if (x.idStrength > 0 && pl.fit === 'exact') x.reasons.push(why.fit('exact'));
    }
    list.sort((a, b) => b.score - a.score || b.idStrength - a.idStrength || a.s.name.localeCompare(b.s.name));
    it.cands = list.filter((x) => x.score >= MINIMUM).slice(0, 3);
    const top = it.cands[0], next = it.cands[1];
    if (!top) return;
    const clear = top.idStrength >= SURE && (!next || next.score <= top.score - APART);
    it.pick = top; it.kind = clear && top.plan.fit === 'exact' && !it.repeat ? 'sure' : 'check';
  });

  // receipts already in the books: pair them with credits of the same amount and about the same date
  const pairs = [], byCredit = new Map(), byPay = new Map();
  items.forEach((it, n) => {
    if (it.kind === 'done' || it.kind === 'ignored') return;
    const named = Math.max(0, ...byStudent[n].values()) >= 0.3; // the narration points at somebody: it cannot be paired with a receipt of somebody else
    for (const L of loose.get(it.credit.amount) || []) {
      const dd = daysBetween(it.credit.date, L.p.date); if (dd < -WINDOW.before || dd > WINDOW.after) continue;
      const strength = byStudent[n].get(L.s.id) || 0; if (named && strength < 0.3) continue;
      const pr = { n, L, dd, strength };
      pairs.push(pr); (byCredit.get(n) || byCredit.set(n, []).get(n)).push(pr); (byPay.get(L.p.id) || byPay.set(L.p.id, []).get(L.p.id)).push(pr);
    }
  });
  pairs.sort((a, b) => b.strength - a.strength || Math.abs(a.dd) - Math.abs(b.dd) || a.n - b.n);
  const claimed = new Set(), taken = new Set();
  for (const pr of pairs) {
    if (taken.has(pr.n) || claimed.has(pr.L.p.id)) continue;
    const sure = pr.strength >= 0.5;
    if (!sure && !(byCredit.get(pr.n).length === 1 && byPay.get(pr.L.p.id).length === 1)) continue; // with no name to go by, only a pairing nobody else could claim
    taken.add(pr.n); claimed.add(pr.L.p.id);
    const it = items[pr.n]; it.kind = 'booked'; it.booked = { s: pr.L.s, p: pr.L.p, sure, days: pr.dd };
  }

  // one payment per student at a time: a second credit for the same student is planned against dues that the first has not settled yet
  // (both would pay the same month), so only the earlier stays sure and the others are looked at after it is recorded
  const taken_ = new Set();
  for (const it of items.filter((x) => x.kind === 'sure').sort((a, b) => a.credit.date.localeCompare(b.credit.date) || a.n - b.n)) {
    if (taken_.has(it.pick.s.id)) { it.kind = 'check'; it.shared = true; } else taken_.add(it.pick.s.id);
  }

  // receipts in the books that the statement should show but does not: only those far enough inside the statement's dates to tell
  const unseen = [];
  if (range) for (const list of loose.values()) for (const { s, p } of list) {
    if ((p.mode === 'UPI' || p.mode === 'Bank') && !claimed.has(p.id) && daysBetween(range.from, p.date) >= WINDOW.after && daysBetween(p.date, range.to) >= WINDOW.before) unseen.push({ s, p });
  }
  unseen.sort((a, b) => a.p.date.localeCompare(b.p.date) || a.s.name.localeCompare(b.s.name));

  const kinds = ['sure', 'check', 'booked', 'none', 'done', 'ignored'], counts = {}, sums = {};
  for (const k of kinds) { const l = items.filter((x) => x.kind === k); counts[k] = l.length; sums[k] = l.reduce((a, x) => a + x.credit.amount, 0); }
  return { items, counts, sums, unseen };
}

/** The credit dates of the statement, for the receipts check. */
export const rangeOf = (credits) => (credits.length ? { from: credits.reduce((a, c) => (c.date < a ? c.date : a), credits[0].date), to: credits.reduce((a, c) => (c.date > a ? c.date : a), credits[0].date) } : null);
