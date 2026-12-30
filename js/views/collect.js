// collect.js - record a fee payment: pick a student, pick months (oldest pending pre-selected), partial payments allowed,
// UPI QR for the exact amount, instant shareable receipt. Voiding replaces V3's meaningless "mark arrears".
import { html, raw, inr, rupee, ymLabel, ymAdd, curYm, ymRunsLabel, todayStr, plural } from '../util.js';
import { S, MODES } from '../store.js';
import { studentById, activeStudents, feeSummary, feeFor, paidMap, receiptByRef } from '../engine.js';
import { recordPayment, voidPayment } from '../ops.js';
import { ic, register, forms, inputs, openSheet, sheetHead, field, toast, toastUndo, promptBox, readForm, avatar, feeChip } from '../ui.js';
import { qrSvg, upiLink } from './receipt.js';
import { cleanRef } from '../lib/statement.js';
import { advanceQuote, tierText } from '../lib/feerules.js';

let cl = null, pick = '';
/** What this student could pay: the months pending, due or coming up that still owe something. `far` is how many future months to look ahead. */
function monthOptions(s, far = 4) {
  const f = feeSummary(s), paid = paidMap(s), out = f.rows.filter((r) => r.bal > 0).map((r) => ({ ym: r.ym, bal: r.bal, st: r.st }));
  for (let i = 1; i <= far && s.status !== 'LEFT'; i++) { const ym = ymAdd(curYm(), i), bal = feeFor(s, ym) - (paid[ym] || 0); if (bal > 0) out.push({ ym, bal, st: 'FUTURE' }); }
  return out;
}
const defaults = (s) => { const f = feeSummary(s), pre = f.arrears.map((r) => r.ym).concat(f.dueSoon.map((r) => r.ym)); return pre.length ? pre : [monthOptions(s).find((o) => o.st === 'FUTURE')?.ym || curYm()]; };
const shown = (s) => monthOptions(s, cl.far);
const total = (s) => shown(s).filter((o) => cl.months.includes(o.ym)).reduce((a, o) => a + o.bal, 0);
/**
 * The advance discount for the months chosen. It is for the months paid ahead (due or coming up), never for a month that is already pending.
 * offered: the hall has rules and these months reach one; on: the owner switched it on; q: the figures (the owner's amount if typed); bad: that amount is not allowed.
 */
function discNow(s) {
  const tiers = S.settings.advanceDiscounts, picked = shown(s).filter((o) => cl.months.includes(o.ym)), needs = picked.filter((o) => o.st !== 'ARREAR').map((o) => ({ ym: o.ym, need: o.bal }));
  const base = advanceQuote(needs, tiers), offered = tiers.length > 0 && !!base.tier, on = offered && cl.disc, q = on ? advanceQuote(needs, tiers, cl.discAmt) : base;
  return { tiers, needs, base, offered, on, q, bad: on && q.discount >= q.need, pending: picked.length - needs.length };
}
/** The discount that will be recorded with this payment, or null. */
const given = (s) => { const d = discNow(s); return d.on && !d.bad && d.q.discount > 0 ? d.q : null; };
/** The small note under the amount: what the figure means. */
const amtHint = (s) => { const amt = amountNow(s), due = total(s), left = Math.max(0, due - amt); return discNow(s).on ? 'Fixed: the full fee less the discount' : left > 0 && amt > 0 ? `Partial: ${inr(left)} will remain pending` : amt > due && due > 0 ? `${inr(amt - due)} extra goes to the last month` : ''; };
const discHint = (d) => (d.bad ? `The discount must be less than the ${inr(d.q.need)} these months owe.` : `${d.base.pct}% of ${inr(d.base.need)} is ${inr(d.base.discount)}. You can change the amount.`);
const amountNow = (s) => { const g = given(s); return g ? total(s) - g.discount : cl.touched && cl.amount !== '' && !discNow(s).on ? Number(cl.amount) : total(s); };

function picker() {
  const t = pick.toLowerCase(), list = activeStudents().filter((s) => !t || `${s.name} ${s.phone} ${s.slots.map((x) => `#${x.seat}`).join(' ')}`.toLowerCase().includes(t))
    .sort((a, b) => feeSummary(b).arrearsAmt - feeSummary(a).arrearsAmt || a.name.localeCompare(b.name)).slice(0, 40);
  return html`${sheetHead('Collect fee', 'Choose the student')}<div class="relative">${ic('search', 15, 'pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-faint')}<input class="field !pl-9" type="search" placeholder="Search name, phone or seat" value="${pick}" data-input="collectSearch" autofocus aria-label="Search students"></div>
    <div id="collectList" class="mt-2 max-h-[55dvh] overflow-y-auto">${pickList(list)}</div>`;
}
const pickList = (list) => list.length ? list.map((s) => html`<button class="flex w-full items-center gap-3 rounded-xl px-2.5 py-2.5 text-left hover:bg-card2" data-act="collectFee" data-id="${s.id}">${avatar(s.name, 36)}<span class="min-w-0 flex-1"><span class="pii block truncate text-sm font-bold">${s.name}</span><span class="muted">${s.slots.map((x) => `#${x.seat}`).join(', ')}</span></span>${feeChip(s)}</button>`) : html`<div class="muted p-4 text-center">No student found</div>`;

function render() {
  const s = studentById(cl.sid), f = feeSummary(s), opts = shown(s), amt = amountNow(s), d = discNow(s);
  return html`${sheetHead('Collect fee', s.name)}
    <div class="flex items-center gap-3 rounded-xl bg-card2 p-3">${avatar(s.name, 40)}<div class="min-w-0 flex-1"><div class="text-[13px] font-bold">${rupee(f.fee)}<span class="font-semibold text-mute"> / month</span></div><div class="muted">${f.arrears.length ? `${plural(f.arrears.length, 'month')} pending (${inr(f.arrearsAmt)})` : f.status === 'ADVANCE' ? `Paid ahead till ${ymLabel(f.paidTill)}` : 'Up to date'}</div></div>${feeChip(s)}</div>
    <div class="mt-2 text-right"><button type="button" class="text-[12px] font-semibold text-acc-fg underline" data-act="charges" data-id="${s.id}">Admission fee or deposit instead?</button></div>
    <form data-form="collect" data-input="collectSync" data-change="collectSync" class="mt-2 space-y-4" novalidate>
      <div><div class="lbl">Months being paid</div><div class="flex flex-wrap gap-1.5">${opts.map((o) => html`<button type="button" class="fchip ${cl.months.includes(o.ym) ? 'on' : ''}" data-act="collectMonth" data-ym="${o.ym}">${ymLabel(o.ym)}<span class="font-medium opacity-90">${o.st === 'ARREAR' ? 'pending' : o.st === 'DUE' ? 'due' : 'advance'} ${inr(o.bal)}</span></button>`)}${d.tiers.length && cl.far < 36 ? html`<button type="button" class="fchip" data-act="collectFar">${ic('plus', 12)}More months</button>` : ''}</div></div>
      ${d.tiers.length ? html`<div><div class="lbl">Pay ahead</div><div class="flex flex-wrap gap-1.5">${d.tiers.map((t) => html`<button type="button" class="fchip" data-act="collectAhead" data-n="${t.months}">${t.months} months<span class="font-medium opacity-90">${t.pct}% off</span></button>`)}</div></div>` : ''}
      ${discountBlock(d)}
      <div class="grid grid-cols-2 gap-3">${field('Amount received (₹)', d.on ? html`<input name="amount" class="field text-base font-bold" inputmode="numeric" value="${amt}" readonly aria-readonly="true">` : html`<input name="amount" class="field text-base font-bold" inputmode="numeric" value="${cl.touched ? cl.amount : amt}">`, html`<span id="collectAmtHint">${amtHint(s)}</span>`)}
        ${field('Date', html`<input type="date" name="date" class="field" value="${cl.date}" max="${todayStr()}">`)}</div>
      <div><div class="lbl">Paid by</div><div class="seg w-full">${MODES.map((m) => html`<button type="button" class="flex-1 ${cl.mode === m ? 'on' : ''}" data-act="collectMode" data-mode="${m}">${m}</button>`)}</div></div>
      <div id="collectQr" class="empty:hidden">${upiBlock(amt)}</div>
      ${cl.mode === 'Cash' ? '' : field('Bank reference (optional)', html`<input name="ref" class="field" value="${cl.ref}" placeholder="e.g. 634512345678" autocomplete="off" autocapitalize="characters" spellcheck="false">`, 'The UTR or transaction number. A statement can then match this payment, and the same transfer cannot be recorded twice.')}
      ${field('Note (optional)', html`<input name="note" class="field" value="${cl.note}" placeholder="e.g. paid by parent">`)}
      <button id="collectGo" class="btn btn-p btn-block min-h-[46px]" ${cl.months.length && amt > 0 && !d.bad ? '' : 'disabled'}>${goLabel(amt)}</button></form>`;
}
const goLabel = (amt) => html`${ic('check', 16)}Record ${rupee(amt)} received`;
/** The payment QR for the exact amount (UPI only). Redrawn as the amount changes, so a student never scans a stale figure. */
function upiBlock(amt) {
  if (cl.mode !== 'UPI') return '';
  if (!S.settings.upiId) return html`<div class="rounded-xl border border-dashed border-line p-3 text-xs text-mute">Add your UPI ID in <button type="button" class="font-bold text-acc-fg underline" data-act="settings">Settings</button> to show a payment QR with the exact amount here.</div>`;
  const link = upiLink(amt, `${S.settings.hallName} fee ${studentById(cl.sid).name}`);
  return html`<div class="rounded-xl border border-line p-3 text-center"><div class="mx-auto w-fit rounded-xl bg-white p-2 shadow-xs">${raw(qrSvg(link, { size: 190 }))}</div><div class="mt-2 text-[13px] font-bold">Scan to pay ${rupee(amt)}</div><div class="muted">${S.settings.upiId}</div><a class="btn btn-s btn-sm mt-2" href="${link}">${ic('smartphone', 14)}Open UPI app on this phone</a></div>`;
}
/** The advance discount: a hint while the months do not reach a rule, otherwise the choice to give it and the amount. */
function discountBlock(d) {
  if (!d.tiers.length) return '';
  if (!d.offered) { const t = d.tiers[0]; return html`<p class="muted" id="collectDisc">Paying ${t.months} months or more together, not counting months already pending, can earn ${t.pct}% off.</p>`; }
  const q = d.q, b = d.base;
  return html`<div class="rounded-xl border border-line p-3" id="collectDisc" role="group" aria-labelledby="collectDiscT"><div id="collectDiscT" class="text-sm font-bold">Advance discount</div>
    <div class="muted">${tierText(b.tier)}: ${inr(b.discount)} off ${inr(b.need)}${d.pending ? '. Pending months are paid at the full fee.' : ''}</div>
    <div class="seg mt-2 w-full"><button type="button" class="flex-1 ${d.on ? '' : 'on'}" data-act="collectDisc" data-on="0" aria-pressed="${String(!d.on)}">No discount</button><button type="button" class="flex-1 ${d.on ? 'on' : ''}" data-act="collectDisc" data-on="1" aria-pressed="${String(d.on)}">Give ${inr(b.discount)} off</button></div>
    ${d.on ? html`<div class="mt-3">${field('Discount (₹)', html`<input name="discount" class="field text-base font-bold" inputmode="numeric" value="${cl.discAmt !== '' ? cl.discAmt : q.discount}" aria-invalid="${String(d.bad)}">`, html`<span id="collectDiscHint">${discHint(d)}</span>`)}</div>` : ''}</div>`;
}
const refresh = () => openSheet(render, { push: cl.push });
function sync(f, ev) { const d = readForm(f); if (ev.target.name === 'amount') cl.touched = true; if ('amount' in d && !discNow(studentById(cl.sid)).on) cl.amount = d.amount; if ('discount' in d) cl.discAmt = d.discount.trim(); cl.date = d.date || todayStr(); cl.note = d.note || ''; cl.ref = d.ref ?? cl.ref; }
/** After the amount or the discount is typed: the figures that depend on it change in place (a redraw would take the cursor away). */
function paintLive(f) {
  const s = studentById(cl.sid), amt = amountNow(s), d = discNow(s), go = document.getElementById('collectGo'), qr = document.getElementById('collectQr');
  const blank = !d.on && cl.touched && cl.amount === ''; // an emptied amount field: nothing to record until a figure is typed
  if (go) { go.disabled = blank || !(amt > 0 && cl.months.length) || d.bad; if (!blank) go.innerHTML = String(goLabel(amt)); }
  if (qr) qr.innerHTML = String(upiBlock(amt));
  if (d.on && f.elements.amount) f.elements.amount.value = String(amt);
  const dis = f.elements.discount; if (dis) dis.setAttribute('aria-invalid', String(d.bad));
  const dh = document.getElementById('collectDiscHint'); if (dh) dh.textContent = discHint(d);
  const ah = document.getElementById('collectAmtHint'); if (ah) ah.textContent = amtHint(s);
}
inputs.collectSync = (f, ev) => { if (!cl) return; sync(f, ev); if (ev.type === 'input' && (ev.target.name === 'amount' || ev.target.name === 'discount')) paintLive(f); };
inputs.collectSearch = (el) => { pick = el.value.trim(); const t = pick.toLowerCase(); const list = activeStudents().filter((s) => !t || `${s.name} ${s.phone} ${s.slots.map((x) => `#${x.seat}`).join(' ')}`.toLowerCase().includes(t)).sort((a, b) => feeSummary(b).arrearsAmt - feeSummary(a).arrearsAmt || a.name.localeCompare(b.name)).slice(0, 40); const l = document.getElementById('collectList'); if (l) l.innerHTML = String(pickList(list)); };

register({
  collectFee: (d) => {
    if (!d.id) { pick = ''; openSheet(picker, { push: false }); return; }
    const s = studentById(d.id); if (!s) return;
    cl = { sid: s.id, months: defaults(s), far: 4, amount: '', touched: false, disc: false, discAmt: '', mode: S.settings.defaultMode, date: todayStr(), note: '', ref: '', push: true }; refresh();
  },
  collectMonth: (d) => {
    const m = cl.months, i = m.indexOf(d.ym); if (i >= 0) m.splice(i, 1); else m.push(d.ym); m.sort(); cl.touched = false; cl.discAmt = '';
    if (!discNow(studentById(cl.sid)).offered) cl.disc = false; // fewer months than a rule needs: the discount goes, and does not come back by itself
    refresh();
  },
  collectFar: () => { cl.far = Math.min(36, cl.far + 4); refresh(); },
  /** "3 months · 5% off": the pending months, plus the next n months to pay ahead, with the discount switched on (the owner can still switch it off). */
  collectAhead: (d) => {
    const s = studentById(cl.sid), n = Number(d.n); let far = Math.max(4, cl.far);
    while (monthOptions(s, far).filter((o) => o.st !== 'ARREAR').length < n && far < 36) far++;
    const all = monthOptions(s, far); cl.far = far; cl.months = [...all.filter((o) => o.st === 'ARREAR'), ...all.filter((o) => o.st !== 'ARREAR').slice(0, n)].map((o) => o.ym).sort();
    cl.disc = true; cl.discAmt = ''; cl.touched = false; refresh();
  },
  collectDisc: (d) => { cl.disc = d.on === '1'; cl.discAmt = ''; cl.touched = false; refresh(); },
  collectMode: (d) => { cl.mode = d.mode; refresh(); },
  payVoid: async (d) => {
    const s = studentById(d.id), p = s && s.payments.find((x) => x.id === d.pid); if (!p) return;
    if (p.fromDeposit) return toast('This receipt was made when a deposit was settled. Cancel the settlement from the Security deposit card on the profile instead.', { type: 'warn', ms: 6000 });
    const reason = await promptBox({ title: `Void receipt ${p.receiptNo}?`, text: `${inr(p.amount)} from ${s.name} will be cancelled and those months become pending again. The receipt stays on record, marked VOID.`, ok: 'Void receipt', danger: true, input: { label: 'Reason (required)', placeholder: 'e.g. entered twice', required: true } });
    if (reason) { voidPayment(d.id, d.pid, reason); toastUndo(`Receipt ${p.receiptNo} voided`); }
  },
});
forms.collect = () => {
  const s = studentById(cl.sid), amt = amountNow(s), d = discNow(s), g = given(s);
  if (!cl.months.length) return toast('Choose at least one month', { type: 'bad' });
  if (d.bad) return toast(`The discount must be less than the ${inr(d.q.need)} these months owe.`, { type: 'bad', ms: 5000 });
  if (!(amt > 0)) return toast('Enter the amount received', { type: 'bad' });
  const typed = cl.mode === 'Cash' ? '' : String(cl.ref || '').trim(), ref = typed && cleanRef(typed);
  if (typed && !ref) return toast('A bank reference is 6 or more digits, or 8 to 24 letters and numbers. Leave it empty if you do not have it.', { type: 'bad', ms: 6000 });
  const used = ref && receiptByRef(ref); if (used) return toast(`That bank reference is already on receipt ${used.p.receiptNo} (${used.s.name}). The same transfer cannot be recorded twice.`, { type: 'bad', ms: 6000 });
  const rec = recordPayment(cl.sid, { months: cl.months, amount: amt, mode: cl.mode, date: cl.date, note: cl.note, ref, ...(g ? { discount: g.discount, discountMonths: d.needs.map((x) => x.ym) } : {}) }), f = feeSummary(s);
  cl = null;
  openSheet(() => html`${sheetHead('Payment recorded', `Receipt ${rec.receiptNo}`)}<div class="flex flex-col items-center py-2 text-center"><span class="flex h-14 w-14 items-center justify-center rounded-full bg-ok-bg text-ok">${ic('check', 28)}</span><div class="mt-3 text-2xl font-extrabold">${rupee(rec.amount)}</div><div class="muted">${s.name} · ${ymRunsLabel(rec.months)} · ${rec.mode}</div>${rec.discount ? html`<div class="chip chip-ok mt-2">${ic('percent', 12)}${inr(rec.discount)} advance discount given</div>` : ''}
    ${f.arrears.length ? html`<div class="chip chip-bad mt-3">${inr(f.arrearsAmt)} still pending (${ymRunsLabel(f.arrearMonths)})</div>` : html`<div class="chip chip-ok mt-3">${ic('check', 12)}All dues cleared</div>`}</div>
    <div class="mt-4 grid gap-2"><button class="btn btn-wa btn-block" data-act="receiptShare" data-id="${s.id}" data-pid="${rec.id}">${ic('share-2', 16)}Share receipt image</button><button class="btn btn-s btn-block" data-act="receiptPdf" data-id="${s.id}" data-pid="${rec.id}">${ic('file-text', 16)}Share receipt as PDF</button><button class="btn btn-s btn-block" data-act="msgStudio" data-tpl="receipt" data-ids="${s.id}" data-pid="${rec.id}">${ic('message-circle', 16)}Send receipt as WhatsApp text</button><button class="btn btn-g btn-block" data-act="closeSheet">Done</button></div>`);
};
