// collect.js - record a fee payment: pick a student, pick months (oldest pending pre-selected), partial payments allowed,
// UPI QR for the exact amount, instant shareable receipt. Voiding replaces V3's meaningless "mark arrears".
import { html, raw, inr, rupee, ymLabel, ymAdd, curYm, ymRunsLabel, todayStr, plural } from '../util.js';
import { S, MODES } from '../store.js';
import { studentById, activeStudents, feeSummary, feeFor, paidMap, receiptByRef } from '../engine.js';
import { recordPayment, voidPayment } from '../ops.js';
import { ic, register, forms, inputs, openSheet, sheetHead, field, toast, toastUndo, promptBox, readForm, avatar, feeChip } from '../ui.js';
import { qrSvg, upiLink } from './receipt.js';
import { cleanRef } from '../lib/statement.js';

let cl = null, pick = '';
function monthOptions(s) {
  const f = feeSummary(s), paid = paidMap(s), out = f.rows.filter((r) => r.bal > 0).map((r) => ({ ym: r.ym, bal: r.bal, st: r.st }));
  for (let i = 1; i <= 4 && s.status !== 'LEFT'; i++) { const ym = ymAdd(curYm(), i), bal = feeFor(s, ym) - (paid[ym] || 0); if (bal > 0) out.push({ ym, bal, st: 'FUTURE' }); }
  return out;
}
const defaults = (s) => { const f = feeSummary(s), pre = f.arrears.map((r) => r.ym).concat(f.dueSoon.map((r) => r.ym)); return pre.length ? pre : [monthOptions(s).find((o) => o.st === 'FUTURE')?.ym || curYm()]; };
const total = (s) => monthOptions(s).filter((o) => cl.months.includes(o.ym)).reduce((a, o) => a + o.bal, 0);
const amountNow = (s) => (cl.touched && cl.amount !== '' ? Number(cl.amount) : total(s));

function picker() {
  const t = pick.toLowerCase(), list = activeStudents().filter((s) => !t || `${s.name} ${s.phone} ${s.slots.map((x) => `#${x.seat}`).join(' ')}`.toLowerCase().includes(t))
    .sort((a, b) => feeSummary(b).arrearsAmt - feeSummary(a).arrearsAmt || a.name.localeCompare(b.name)).slice(0, 40);
  return html`${sheetHead('Collect fee', 'Choose the student')}<div class="relative">${ic('search', 15, 'pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-faint')}<input class="field !pl-9" type="search" placeholder="Search name, phone or seat" value="${pick}" data-input="collectSearch" autofocus aria-label="Search students"></div>
    <div id="collectList" class="mt-2 max-h-[55dvh] overflow-y-auto">${pickList(list)}</div>`;
}
const pickList = (list) => list.length ? list.map((s) => html`<button class="flex w-full items-center gap-3 rounded-xl px-2.5 py-2.5 text-left hover:bg-card2" data-act="collectFee" data-id="${s.id}">${avatar(s.name, 36)}<span class="min-w-0 flex-1"><span class="pii block truncate text-sm font-bold">${s.name}</span><span class="muted">${s.slots.map((x) => `#${x.seat}`).join(', ')}</span></span>${feeChip(s)}</button>`) : html`<div class="muted p-4 text-center">No student found</div>`;

function render() {
  const s = studentById(cl.sid), f = feeSummary(s), opts = monthOptions(s), amt = amountNow(s), due = total(s), left = Math.max(0, due - amt);
  const upi = cl.mode === 'UPI' && S.settings.upiId, link = upi ? upiLink(amt, `${S.settings.hallName} fee ${s.name}`) : '';
  return html`${sheetHead('Collect fee', s.name)}
    <div class="flex items-center gap-3 rounded-xl bg-card2 p-3">${avatar(s.name, 40)}<div class="min-w-0 flex-1"><div class="text-[13px] font-bold">${rupee(f.fee)}<span class="font-semibold text-mute"> / month</span></div><div class="muted">${f.arrears.length ? `${plural(f.arrears.length, 'month')} pending (${inr(f.arrearsAmt)})` : f.status === 'ADVANCE' ? `Paid ahead till ${ymLabel(f.paidTill)}` : 'Up to date'}</div></div>${feeChip(s)}</div>
    <form data-form="collect" data-input="collectSync" data-change="collectSync" class="mt-4 space-y-4" novalidate>
      <div><div class="lbl">Months being paid</div><div class="flex flex-wrap gap-1.5">${opts.map((o) => html`<button type="button" class="fchip ${cl.months.includes(o.ym) ? 'on' : ''}" data-act="collectMonth" data-ym="${o.ym}">${ymLabel(o.ym)}<span class="opacity-70">${o.st === 'ARREAR' ? 'pending' : o.st === 'DUE' ? 'due' : 'advance'} ${inr(o.bal)}</span></button>`)}</div></div>
      <div class="grid grid-cols-2 gap-3">${field('Amount received (₹)', html`<input name="amount" class="field text-base font-bold" inputmode="numeric" value="${cl.touched ? cl.amount : amt}">`, left > 0 && amt > 0 ? `Partial: ${inr(left)} will remain pending` : amt > due && due > 0 ? `${inr(amt - due)} extra goes to the last month` : '')}
        ${field('Date', html`<input type="date" name="date" class="field" value="${cl.date}" max="${todayStr()}">`)}</div>
      <div><div class="lbl">Paid by</div><div class="seg w-full">${MODES.map((m) => html`<button type="button" class="flex-1 ${cl.mode === m ? 'on' : ''}" data-act="collectMode" data-mode="${m}">${m}</button>`)}</div></div>
      ${cl.mode === 'UPI' ? (upi ? html`<div class="rounded-xl border border-line p-3 text-center"><div class="mx-auto w-fit rounded-xl bg-white p-2 shadow-xs">${raw(qrSvg(link, { size: 190 }))}</div><div class="mt-2 text-[13px] font-bold">Scan to pay ${rupee(amt)}</div><div class="muted">${S.settings.upiId}</div><a class="btn btn-s btn-sm mt-2" href="${link}">${ic('smartphone', 14)}Open UPI app on this phone</a></div>` : html`<div class="rounded-xl border border-dashed border-line p-3 text-xs text-mute">Add your UPI ID in <button type="button" class="font-bold text-acc-fg underline" data-act="settings">Settings</button> to show a payment QR with the exact amount here.</div>`) : ''}
      ${cl.mode === 'Cash' ? '' : field('Bank reference (optional)', html`<input name="ref" class="field" value="${cl.ref}" placeholder="e.g. 634512345678" autocomplete="off" autocapitalize="characters" spellcheck="false">`, 'The UTR or transaction number. A statement can then match this payment, and the same transfer cannot be recorded twice.')}
      ${field('Note (optional)', html`<input name="note" class="field" value="${cl.note}" placeholder="e.g. paid by parent">`)}
      <button class="btn btn-p btn-block min-h-[46px]" ${cl.months.length && amt > 0 ? '' : 'disabled'}>${ic('check', 16)}Record ${rupee(amt)} received</button></form>`;
}
const refresh = () => openSheet(render, { push: cl.push });
function sync(f, ev) { const d = readForm(f); if (ev.target.name === 'amount') cl.touched = true; if ('amount' in d) cl.amount = d.amount; cl.date = d.date || todayStr(); cl.note = d.note || ''; cl.ref = d.ref ?? cl.ref; }
inputs.collectSync = (f, ev) => { if (!cl) return; sync(f, ev); if (ev.type === 'input' && ev.target.name === 'amount') { const b = f.querySelector('button.btn-p'); if (b) b.disabled = !(Number(cl.amount) > 0 && cl.months.length); } };
inputs.collectSearch = (el) => { pick = el.value.trim(); const t = pick.toLowerCase(); const list = activeStudents().filter((s) => !t || `${s.name} ${s.phone} ${s.slots.map((x) => `#${x.seat}`).join(' ')}`.toLowerCase().includes(t)).sort((a, b) => feeSummary(b).arrearsAmt - feeSummary(a).arrearsAmt || a.name.localeCompare(b.name)).slice(0, 40); const l = document.getElementById('collectList'); if (l) l.innerHTML = String(pickList(list)); };

register({
  collectFee: (d) => {
    if (!d.id) { pick = ''; openSheet(picker, { push: false }); return; }
    const s = studentById(d.id); if (!s) return;
    cl = { sid: s.id, months: defaults(s), amount: '', touched: false, mode: S.settings.defaultMode, date: todayStr(), note: '', ref: '', push: true }; refresh();
  },
  collectMonth: (d) => { const m = cl.months, i = m.indexOf(d.ym); if (i >= 0) m.splice(i, 1); else m.push(d.ym); m.sort(); cl.touched = false; refresh(); },
  collectMode: (d) => { cl.mode = d.mode; refresh(); },
  payVoid: async (d) => {
    const s = studentById(d.id), p = s && s.payments.find((x) => x.id === d.pid); if (!p) return;
    const reason = await promptBox({ title: `Void receipt ${p.receiptNo}?`, text: `${inr(p.amount)} from ${s.name} will be cancelled and those months become pending again. The receipt stays on record, marked VOID.`, ok: 'Void receipt', danger: true, input: { label: 'Reason (required)', placeholder: 'e.g. entered twice', required: true } });
    if (reason) { voidPayment(d.id, d.pid, reason); toastUndo(`Receipt ${p.receiptNo} voided`); }
  },
});
forms.collect = () => {
  const s = studentById(cl.sid), amt = amountNow(s);
  if (!cl.months.length) return toast('Choose at least one month', { type: 'bad' });
  if (!(amt > 0)) return toast('Enter the amount received', { type: 'bad' });
  const typed = cl.mode === 'Cash' ? '' : String(cl.ref || '').trim(), ref = typed && cleanRef(typed);
  if (typed && !ref) return toast('A bank reference is 6 or more digits, or 8 to 24 letters and numbers. Leave it empty if you do not have it.', { type: 'bad', ms: 6000 });
  const used = ref && receiptByRef(ref); if (used) return toast(`That bank reference is already on receipt ${used.p.receiptNo} (${used.s.name}). The same transfer cannot be recorded twice.`, { type: 'bad', ms: 6000 });
  const rec = recordPayment(cl.sid, { months: cl.months, amount: amt, mode: cl.mode, date: cl.date, note: cl.note, ref }), f = feeSummary(s);
  cl = null;
  openSheet(() => html`${sheetHead('Payment recorded', `Receipt ${rec.receiptNo}`)}<div class="flex flex-col items-center py-2 text-center"><span class="flex h-14 w-14 items-center justify-center rounded-full bg-ok-bg text-ok">${ic('check', 28)}</span><div class="mt-3 text-2xl font-extrabold">${rupee(rec.amount)}</div><div class="muted">${s.name} · ${ymRunsLabel(rec.months)} · ${rec.mode}</div>
    ${f.arrears.length ? html`<div class="chip chip-bad mt-3">${inr(f.arrearsAmt)} still pending (${ymRunsLabel(f.arrearMonths)})</div>` : html`<div class="chip chip-ok mt-3">${ic('check', 12)}All dues cleared</div>`}</div>
    <div class="mt-4 grid gap-2"><button class="btn btn-wa btn-block" data-act="receiptShare" data-id="${s.id}" data-pid="${rec.id}">${ic('share-2', 16)}Share receipt image</button><button class="btn btn-s btn-block" data-act="receiptPdf" data-id="${s.id}" data-pid="${rec.id}">${ic('file-text', 16)}Share receipt as PDF</button><button class="btn btn-s btn-block" data-act="msgStudio" data-tpl="receipt" data-ids="${s.id}" data-pid="${rec.id}">${ic('message-circle', 16)}Send receipt as WhatsApp text</button><button class="btn btn-g btn-block" data-act="closeSheet">Done</button></div>`);
};
