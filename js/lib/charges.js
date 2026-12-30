// charges.js - money that is not a month's fee, as pure functions: the one-time admission fee and the refundable security deposit.
// No screen, no stored data: records in, words and numbers out. docs/FEE-RULES.md has the whole picture.
//
// An admission fee is a payment with `kind: 'admission'` and no months. It is income in the month it is received, on the cash view and on the
// fees-earned view alike, and it stays out of the fee books: it pays no month, so balances, arrears and "Total paid" do not move.
//
// A security deposit is NOT income. It is money the hall holds for the student and owes back. It lives in `student.deposits`, a list of entries,
// newest first: { kind: 'in' } when a deposit is taken, { kind: 'out' } when it is settled (some of it used for unpaid fees, some kept for a reason,
// the rest refunded). What is held is the deposits taken minus the settlements, and never less than nothing. When a settlement uses or keeps
// money, that money becomes ordinary payments (`fromDeposit`: an unpaid fee paid, or a `kept` amount), so balances, Revenue and the monthly
// report see them with no special case; only the money handed back leaves the books.
import { inr } from '../util.js';

/** One charge may not be more than this: a slip of the finger (an extra zero) is refused instead of recorded. */
export const CHARGE_MAX = 1_000_000;

/** Payments with a kind and no months. `byHand` ones are recorded from the student's profile; the others are made by a deposit settlement. */
const KINDS = {
  admission: { label: 'Admission fee', title: 'ADMISSION FEE RECEIPT', doc: 'Admission fee receipt', forText: 'Admission fee (one time)', undo: 'Admission fee', byHand: true },
  kept: { label: 'Kept from deposit', title: 'DEPOSIT DEDUCTION RECEIPT', doc: 'Deposit deduction receipt', forText: 'Kept from the security deposit', undo: 'Deposit settled', amountLabel: 'Amount kept' },
};
/** Records of the deposit list, drawn as a receipt or a voucher. They are never payments. */
const HELD = {
  deposit: { label: 'Security deposit', title: 'DEPOSIT RECEIPT', doc: 'Security deposit receipt', forText: 'Security deposit (refundable)', dateLabel: 'Received on' },
  refund: { label: 'Deposit refund', title: 'DEPOSIT REFUND VOUCHER', doc: 'Deposit refund voucher', refund: true, dateLabel: 'Refunded on', amountLabel: 'Amount refunded', byLabel: 'Refunded by' },
  settled: { label: 'Deposit settlement', title: 'DEPOSIT SETTLEMENT', doc: 'Deposit settlement', refund: true, dateLabel: 'Settled on', amountLabel: 'Amount refunded', byLabel: 'Settled by', noMode: true },
};
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const kindOf = (p) => (!!p && typeof p === 'object' && typeof p.kind === 'string' ? p.kind : '');
const pos = (v) => (Number.isFinite(v) && v > 0 ? v : 0); // a hand-edited backup may hold anything: only a positive number counts

/** Is this payment a one-time charge (it has a kind, and no months)? A fee payment is not. */
export const isCharge = (p) => has(KINDS, kindOf(p));
/** The words for a payment or a deposit record that has a kind: its label, titles and so on. null for an ordinary fee payment. */
export const kindInfo = (p) => (has(KINDS, kindOf(p)) ? KINDS[p.kind] : has(HELD, kindOf(p)) ? HELD[p.kind] : null);
/** What a payment list says in place of the months: 'Admission fee', or '' for an ordinary fee payment. */
export const kindLabel = (p) => { const k = kindInfo(p); return k ? k.label : ''; };
/** The charges that are recorded by hand from a student's profile. */
export const chargeKinds = () => Object.keys(KINDS).filter((k) => KINDS[k].byHand);

/** A saved default amount (Fee rules): a whole number of rupees above 0 and up to CHARGE_MAX, or 0 for "none". Anything else is 0. */
export const cleanAmount = (v) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n > 0 && n <= CHARGE_MAX ? n : 0; };

/**
 * An amount as typed ("500", "1,500", "₹ 1500"): { amount } in whole rupees, or { error } in plain words. `blankOk` accepts an empty box as 0 (a default left unset).
 */
export function checkAmount(v, { blankOk = false } = {}) {
  const t = String(v ?? '').replace(/[₹,\s]/g, '');
  if (t === '') return blankOk ? { amount: 0 } : { error: 'Enter an amount above zero.' };
  if (!/^\d+(\.\d+)?$/.test(t)) return { error: 'The amount must be a number, like 500.' };
  const n = Math.round(Number(t));
  if (!(n > 0)) return blankOk && n === 0 ? { amount: 0 } : { error: 'Enter an amount above zero.' };
  if (n > CHARGE_MAX) return { error: `That is more than ₹${CHARGE_MAX.toLocaleString('en-IN')}. Check the zeros.` };
  return { amount: n };
}

/* ---------------------------------------------------------------- the security deposit */

/** A student's deposit records that count: taken or settled, and not cancelled. A damaged list (not an array, odd entries) counts as empty. */
export const liveDeposits = (s) => (Array.isArray(s && s.deposits) ? s.deposits : []).filter((d) => !!d && typeof d === 'object' && !d.voided && (d.kind === 'in' || d.kind === 'out'));
/** The deposit the hall holds for this student right now: what was taken minus what was settled, never below zero. */
export function heldOf(s) {
  let h = 0; for (const d of liveDeposits(s)) h += d.kind === 'in' ? pos(d.amount) : -pos(d.amount);
  return Math.max(0, h);
}

/**
 * Settling a deposit: how much goes to unpaid fees (`apply`), how much the hall keeps (`keep`, with a `why`), and what is left to hand back.
 *   held   what the hall holds        dues   what the student owes in fees right now
 * Returns { applied, kept, refund, why } in whole rupees, or { error } in plain words. Nothing is ever refunded that was not checked here.
 */
export function settleCheck({ held, dues = 0, apply = 0, keep = 0, why = '' } = {}) {
  const h = Math.round(pos(Number(held))), d = Math.round(pos(Number(dues))), a = Number(apply === '' ? 0 : apply), k = Number(keep === '' ? 0 : keep);
  if (![a, k].every((n) => Number.isFinite(n) && n >= 0)) return { error: 'The amounts must be numbers, zero or more.' };
  const ap = Math.round(a), kp = Math.round(k), reason = String(why || '').replace(/\s+/g, ' ').trim().slice(0, 80);
  if (h <= 0) return { error: 'There is no deposit to settle.' };
  if (ap > d) return { error: d > 0 ? `Only ${inr(d)} of fees is unpaid, so no more than that can be taken from the deposit.` : 'No fees are unpaid, so nothing is taken from the deposit for them.' };
  if (ap + kp > h) return { error: `That is more than the ${inr(h)} held.` };
  if (kp > 0 && !reason) return { error: 'Say why part of the deposit is kept.' };
  return { applied: ap, kept: kp, refund: h - ap - kp, why: kp > 0 ? reason : '' };
}

/**
 * A deposit record in the shape of a payment, so the receipt, the PDF and the WhatsApp message can treat it like any other receipt.
 * A taken deposit becomes a 'deposit' receipt; a settlement becomes a 'refund' voucher (or a 'settled' statement when nothing was handed back).
 */
export function asReceipt(d) {
  if (!d || typeof d !== 'object' || (d.kind !== 'in' && d.kind !== 'out')) return null;
  const base = { id: d.id, date: d.date, mode: d.mode, months: [], alloc: {}, note: d.note || '', receiptNo: d.receiptNo, by: d.by, ref: d.ref, voided: !!d.voided, voidReason: d.voidReason };
  if (d.kind === 'in') return { ...base, kind: 'deposit', amount: pos(d.amount) };
  const c = d.calc || {}, refund = pos(c.refund);
  return { ...base, kind: refund > 0 ? 'refund' : 'settled', amount: refund, held: pos(d.amount), calc: { applied: pos(c.applied), kept: pos(c.kept), refund, why: String(c.why || '') } };
}
/** The lines of a refund voucher, in words: what was held, what went to fees, what was kept and why, what was handed back. */
export function refundRows(p) {
  const c = (p && p.calc) || {}, rows = [['Deposit held', inr(pos(p && p.held))]];
  if (c.applied > 0) rows.push(['Used for unpaid fees', inr(c.applied)]);
  if (c.kept > 0) rows.push(['Kept', `${inr(c.kept)}${c.why ? `  ·  ${c.why}` : ''}`]);
  rows.push(['Handed back', inr(c.refund)]);
  return rows;
}
