// charges.js - money that is not a month's fee, as pure functions: the one-time admission fee now, and (next to it) the refundable security deposit.
// No screen, no stored data: records in, words and numbers out. docs/FEE-RULES.md has the whole picture.
//
// An admission fee is a payment with `kind: 'admission'` and no months. It is income in the month it is received, on the cash view and on the
// fees-earned view alike, and it stays out of the fee books: it pays no month, so balances, arrears and "Total paid" do not move.

/** One charge may not be more than this: a slip of the finger (an extra zero) is refused instead of recorded. */
export const CHARGE_MAX = 1_000_000;

const KINDS = {
  admission: { label: 'Admission fee', title: 'ADMISSION FEE RECEIPT', forText: 'Admission fee (one time)', undo: 'Admission fee' },
};
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

/** Is this payment a one-time charge (it has a kind, and no months)? A fee payment is not. */
export const isCharge = (p) => !!p && typeof p === 'object' && typeof p.kind === 'string' && has(KINDS, p.kind);
export const kindInfo = (p) => (isCharge(p) ? KINDS[p.kind] : null);
/** What a payment list says in place of the months: 'Admission fee', or '' for an ordinary fee payment. */
export const kindLabel = (p) => (isCharge(p) ? KINDS[p.kind].label : '');
export const chargeKinds = () => Object.keys(KINDS);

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
