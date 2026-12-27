// feerules.js - the hall's fee rules, as pure functions: the advance-payment discount (pay several months together, get a percentage off)
// and how a discount is shared over the months it settles. No screen, no stored data: numbers in, numbers out.
//
// How a discount lives in the books: the payment that earned it keeps `discount` (rupees) and `discBy` ({ month: rupees }).
// Its allocation still covers each month at the full fee, so every balance, aging figure and forecast stays right without knowing about discounts;
// the cash received is `amount` = full fees - discount. Voiding the payment takes its discount away with it.

export const TIER = { monthsMin: 2, monthsMax: 36, pctMax: 50 };

/** The tiers a hall may keep: [{ months, pct }], months a whole number from 2 to 36, pct from 0.5 to 50 in half steps, sorted, one per months. Anything else is dropped. */
export function cleanTiers(list) {
  const by = new Map();
  for (const t of Array.isArray(list) ? list : []) {
    const months = Number(t && t.months), pct = Math.round(Number(t && t.pct) * 2) / 2;
    if (Number.isInteger(months) && months >= TIER.monthsMin && months <= TIER.monthsMax && pct >= 0.5 && pct <= TIER.pctMax) by.set(months, { months, pct });
  }
  return [...by.values()].sort((a, b) => a.months - b.months);
}

/**
 * Check what the owner typed for the tiers: [{ months, pct }] as text or numbers. Returns { tiers } (clean, sorted) or { error } saying in plain words what to fix.
 * cleanTiers quietly drops what does not fit; this is for the screen, which must say so instead.
 */
export function checkTiers(rows) {
  const out = [], seen = new Set(), num = (v) => (v === null || v === undefined || String(v).trim() === '' ? NaN : Number(v));
  for (const [i, r] of (Array.isArray(rows) ? rows : []).entries()) {
    const months = num(r && r.months), pct = num(r && r.pct), at = rows.length > 1 ? `Rule ${i + 1}: ` : '';
    if (!Number.isInteger(months) || months < TIER.monthsMin || months > TIER.monthsMax) return { error: `${at}months together must be a whole number from ${TIER.monthsMin} to ${TIER.monthsMax}.` };
    if (!(pct >= 0.5 && pct <= TIER.pctMax) || Math.round(pct * 2) / 2 !== pct) return { error: `${at}the discount must be from 0.5% to ${TIER.pctMax}%, in whole or half percents, like 5 or 7.5.` };
    if (seen.has(months)) return { error: `Two rules are for ${months} months. Give each rule its own number of months.` };
    seen.add(months); out.push({ months, pct });
  }
  return { tiers: cleanTiers(out) };
}

/** The tier for paying `n` months together: the one with the most months that `n` reaches. null when n is below every tier. */
export const tierFor = (tiers, n) => cleanTiers(tiers).filter((t) => t.months <= n).pop() || null;

/** Rupees off `need` at `pct` percent, in whole rupees. */
export const discountOf = (need, pct) => Math.max(0, Math.min(Math.round(need), Math.round((need * pct) / 100)));

/**
 * What paying these months together would cost. needs: [{ ym, need }] (what each month still owes at the full fee).
 * `override` (rupees) replaces the tier's amount when the owner decides on another figure. Returns
 * { n (months with something owing), need, tier, pct, discount, pay } where pay = need - discount.
 */
export function advanceQuote(needs, tiers, override = null) {
  const owing = needs.filter((x) => x.need > 0), need = owing.reduce((a, x) => a + x.need, 0), n = owing.length, tier = tierFor(tiers, n);
  const asked = override === null || override === '' || !Number.isFinite(Number(override)) ? null : Math.round(Number(override));
  const discount = asked !== null ? Math.max(0, Math.min(need, asked)) : tier ? discountOf(need, tier.pct) : 0;
  return { n, need, tier, pct: tier ? tier.pct : 0, discount, pay: need - discount };
}

/**
 * Share a discount over the months it settles, in whole rupees, in proportion to what each owes (largest remainder, ties to the later month),
 * so the parts always add up to the discount. needs: [{ ym, need }]. Returns { ym: rupees } for the months that get something.
 */
export function splitDiscount(needs, discount) {
  const owing = needs.filter((x) => x.need > 0), need = owing.reduce((a, x) => a + x.need, 0), total = Math.max(0, Math.min(Math.round(discount), need)), out = {};
  if (!total || !need) return out;
  const parts = owing.map((x, i) => { const exact = (total * x.need) / need, floor = Math.floor(exact); return { ym: x.ym, i, floor, frac: exact - floor }; });
  let left = total - parts.reduce((a, x) => a + x.floor, 0);
  for (const x of [...parts].sort((a, b) => b.frac - a.frac || b.i - a.i)) { if (left <= 0) break; x.floor += 1; left -= 1; }
  for (const x of parts) if (x.floor > 0) out[x.ym] = x.floor;
  return out;
}

/** "5% off for 3 months or more" */
export const tierText = (t) => `${t.pct}% off for ${t.months} months or more`;
