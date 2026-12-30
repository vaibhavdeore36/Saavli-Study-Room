// feerules.js - Settings > "Fee rules": the discounts and charges the hall gives or takes by hand. The advance-payment discount is a list of
// rules like "3 months together = 5% off"; the usual admission fee and the usual security deposit are one amount each. Nothing is applied by itself: the
// Collect screen offers the discount, the Admit form and the student's profile offer the admission fee and the deposit, and the owner decides for each
// student (and can change the amount there).
// Nothing is saved until Save.
import { html, inr, plural } from '../util.js';
import { S } from '../store.js';
import { ic, register, actions, forms, inputs, openSheet, sheetHead, refreshSheet, toast, field } from '../ui.js';
import { registry } from '../core/registry.js';
import { saveSettings } from '../ops.js';
import { TIER, checkTiers, tierText, discountOf } from '../lib/feerules.js';
import { checkAmount } from '../lib/charges.js';

let rows = null; // the rules as typed: [{ months, pct }], text until Save
let admission = ''; // the usual admission fee as typed (text until Save; empty = none)
let deposit = ''; // the usual security deposit as typed

const fromSaved = () => S.settings.advanceDiscounts.map((t) => ({ months: String(t.months), pct: String(t.pct) }));
const sync = (f) => { rows = [...f.querySelectorAll('[name=months]')].map((m, i) => ({ months: m.value, pct: f.querySelectorAll('[name=pct]')[i].value })); if (f.elements.admissionFee) admission = f.elements.admissionFee.value; if (f.elements.depositAmount) deposit = f.elements.depositAmount.value; };

/** What the rules mean at the default fee, so the owner sees rupees and not just percentages. */
function example() {
  const fee = S.settings.defaultMonthlyFee, ok = rows.map((r) => ({ months: Number(r.months), pct: Number(r.pct) }))
    .filter((r) => Number.isInteger(r.months) && r.months >= TIER.monthsMin && r.months <= TIER.monthsMax && r.pct > 0 && r.pct <= TIER.pctMax).sort((a, b) => a.months - b.months);
  if (!ok.length) return html`The rupees show here once a rule is filled in.`;
  return html`<div class="font-semibold text-ink">At the default fee of ${inr(fee)} a month</div>${ok.map((r) => { const need = fee * r.months, d = discountOf(need, r.pct);
    return html`<div class="mt-1">${plural(r.months, 'month')} together: pay <b class="text-ink">${inr(need - d)}</b> instead of ${inr(need)} <span class="text-ok-fg">(${inr(d)} off)</span></div>`; })}`;
}

function sheet() {
  return html`${sheetHead('Fee rules', 'Discounts and charges you decide by hand')}
    <form data-form="setFeeRules" data-input="frSync" data-change="frSync" class="space-y-3" novalidate>
      <section class="card p-3" aria-labelledby="frAdv"><h3 id="frAdv" class="text-sm font-bold">Advance-payment discount</h3>
        <p class="muted mt-1">When a student pays several months together, the Collect screen can take a percentage off. It is never applied by itself: you switch it on for each payment, and you can change the amount there.</p>
        <div class="mt-3 space-y-2" id="frRows">${rows.length ? rows.map((r, i) => html`<div class="flex items-end gap-2">
          <div class="flex-1"><label class="lbl" for="frM${i}">Months together</label><input id="frM${i}" name="months" class="field" inputmode="numeric" value="${r.months}" autocomplete="off"></div>
          <div class="flex-1"><label class="lbl" for="frP${i}">Discount (%)</label><input id="frP${i}" name="pct" class="field" inputmode="decimal" value="${r.pct}" autocomplete="off"></div>
          <button type="button" class="btn btn-g !px-2" data-act="frDel" data-i="${i}" aria-label="Remove rule ${i + 1}">${ic('trash-2', 16)}</button></div>`) : html`<p class="text-[13px] text-mute">No rules yet, so no discount is offered.</p>`}</div>
        <button type="button" class="btn btn-s btn-sm mt-2" data-act="frAdd">${ic('plus', 14)}Add a rule</button>
        <div id="frEx" class="mt-3 rounded-xl bg-card2 p-3 text-[13px] text-mute" aria-live="polite">${example()}</div></section>
      <section class="card p-3" aria-labelledby="frAdm"><h3 id="frAdm" class="text-sm font-bold">Admission fee</h3>
        <p class="muted mt-1">A one-time fee, separate from the monthly fee. The Admit form offers it with a tick box, and the student's profile can take it later. It is never added by itself, and you can change the amount for each student.</p>
        <div class="mt-3">${field('Usual admission fee (₹)', html`<input name="admissionFee" class="field" inputmode="numeric" value="${admission}" autocomplete="off" placeholder="Leave empty if you take none">`, 'It counts as income in the month you receive it. It does not change anyone\'s monthly balance.')}</div></section>
      <section class="card p-3" aria-labelledby="frDep"><h3 id="frDep" class="text-sm font-bold">Security deposit</h3>
        <p class="muted mt-1">Money you hold for a student and give back when they leave. The Admit form offers it with a tick box, and the student's profile can take it later. When they leave you settle it: some can pay unpaid fees, some can be kept for a reason you write down, and the rest is handed back.</p>
        <div class="mt-3">${field('Usual security deposit (₹)', html`<input name="depositAmount" class="field" inputmode="numeric" value="${deposit}" autocomplete="off" placeholder="Leave empty if you take none">`, 'It is not income: it never shows in Revenue and does not change anyone\'s monthly balance.')}</div></section>
      <button class="btn btn-p btn-block">Save fee rules</button>
    </form>`;
}

inputs.frSync = (el) => { sync(el.closest('form') || el); const ex = document.getElementById('frEx'); if (ex) ex.innerHTML = String(example()); };
forms.setFeeRules = (f) => {
  sync(f); const r = checkTiers(rows);
  if (r.error) return toast(r.error, { type: 'bad', ms: 6000 });
  const fee = checkAmount(admission, { blankOk: true });
  if (fee.error) return toast(`Admission fee: ${fee.error.charAt(0).toLowerCase()}${fee.error.slice(1)}`, { type: 'bad', ms: 6000 });
  const dep = checkAmount(deposit, { blankOk: true });
  if (dep.error) return toast(`Security deposit: ${dep.error.charAt(0).toLowerCase()}${dep.error.slice(1)}`, { type: 'bad', ms: 6000 });
  const tiersChanged = JSON.stringify(r.tiers) !== JSON.stringify(S.settings.advanceDiscounts), feeChanged = fee.amount !== S.settings.admissionFee, depChanged = dep.amount !== S.settings.depositAmount, said = [];
  if (tiersChanged || !(feeChanged || depChanged)) said.push(r.tiers.length ? `Advance-payment discount set: ${r.tiers.map(tierText).join('; ')}` : 'Advance-payment discount switched off');
  if (feeChanged) said.push(fee.amount ? `Usual admission fee set to ${inr(fee.amount)}` : 'Usual admission fee removed');
  if (depChanged) said.push(dep.amount ? `Usual security deposit set to ${inr(dep.amount)}` : 'Usual security deposit removed');
  saveSettings({ advanceDiscounts: r.tiers, admissionFee: fee.amount, depositAmount: dep.amount }, said.join('; '));
  toast(`Saved. ${r.tiers.length ? 'The Collect screen now offers the discount. ' : 'No discount is offered. '}${fee.amount ? `The usual admission fee is ${inr(fee.amount)}.` : 'No usual admission fee.'}${dep.amount ? ` The usual security deposit is ${inr(dep.amount)}.` : depChanged ? ' No usual security deposit.' : ''}`.trim(), { type: 'ok', ms: 4500 }); actions.sheetBack();
};

register({
  setFeeRules: () => { rows = fromSaved(); admission = S.settings.admissionFee ? String(S.settings.admissionFee) : ''; deposit = S.settings.depositAmount ? String(S.settings.depositAmount) : ''; openSheet(sheet, { push: true, size: 'wide', live: true, onClose: () => { rows = null; } }); },
  frAdd: (d, el) => { sync(el.closest('form')); const last = rows[rows.length - 1], m = last ? Math.min(TIER.monthsMax, (Number(last.months) || 0) + 3) : 3, p = last ? Math.min(TIER.pctMax, (Number(last.pct) || 0) + 2.5) : 5; rows.push({ months: String(m), pct: String(p) }); refreshSheet(); },
  frDel: (d, el) => { sync(el.closest('form')); rows.splice(Number(d.i), 1); refreshSheet(); },
});
registry.register('commands', {
  id: 'fees.rules', order: 31,
  provide: () => [{ label: 'Fee rules: advance-payment discount', icon: 'percent', words: 'fee rules discount advance prepay months together percent offer admission fee registration security deposit refundable', run: () => actions.setFeeRules() }],
});
