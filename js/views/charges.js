// charges.js - one-time charges taken from a student by hand: today the admission fee (the security deposit joins it here).
// Opened from the student's profile ("Other charges") and from the Collect screen. Nothing in this file is automatic: the owner picks the
// student, the amount and how it was paid. The usual amount from Settings > Fee rules is only a starting figure that can be changed.
import { html, inr, rupee, fmtDate, todayStr } from '../util.js';
import { S, MODES } from '../store.js';
import { studentById, receiptByRef } from '../engine.js';
import { recordCharge } from '../ops.js';
import { ic, register, forms, inputs, openSheet, sheetHead, field, toast, readForm } from '../ui.js';
import { cleanRef } from '../lib/statement.js';
import { checkAmount } from '../lib/charges.js';

let ch = null; // the form as typed: { sid, amount, mode, date, note, ref }

const received = (s) => s.payments.filter((p) => !p.voided && p.kind === 'admission');
const amountOf = () => { const a = checkAmount(ch.amount); return a.amount || 0; };
const goLabel = () => html`${ic('check', 16)}Record ${rupee(amountOf())} admission fee`;

function render() {
  const s = studentById(ch.sid), done = s ? received(s) : [];
  if (!s) return html`${sheetHead('Student not found')}<p class="muted">This student no longer exists.</p>`;
  return html`${sheetHead('Admission fee', s.name)}
    <form data-form="chargeSave" data-input="chargeSync" data-change="chargeSync" class="space-y-3" novalidate>
      ${done.length ? html`<div class="rounded-xl border border-warn-bd bg-warn-bg p-3 text-xs font-semibold text-warn-fg" role="status">${ic('triangle-alert', 13)} An admission fee of ${inr(done[0].amount)} was already received on ${fmtDate(done[0].date)} (receipt ${done[0].receiptNo}). Record another only if this is a second charge.</div>` : ''}
      ${field('Amount (₹)', html`<input name="amount" class="field text-lg font-extrabold" inputmode="numeric" value="${ch.amount}" autocomplete="off" autofocus>`,
        S.settings.admissionFee ? `Your usual admission fee is ${inr(S.settings.admissionFee)}. Change it here for this student if needed.` : 'Settings > Fee rules can hold your usual admission fee, so it is filled in for you.')}
      <div><div class="lbl">Paid by</div><div class="seg w-full">${MODES.map((m) => html`<button type="button" class="flex-1 ${ch.mode === m ? 'on' : ''}" data-act="chargeMode" data-mode="${m}">${m}</button>`)}</div></div>
      ${ch.mode === 'Cash' ? '' : field('Bank reference (optional)', html`<input name="ref" class="field" value="${ch.ref}" placeholder="e.g. 634512345678" autocomplete="off" autocapitalize="characters" spellcheck="false">`, 'The UTR or transaction number. The same transfer cannot be recorded twice.')}
      <div class="grid grid-cols-2 gap-3">${field('Date', html`<input type="date" name="date" class="field" value="${ch.date}" max="${todayStr()}">`)}${field('Note (optional)', html`<input name="note" class="field" value="${ch.note}" autocomplete="off">`)}</div>
      <p class="muted">An admission fee is income of its own: it is not counted against any month, so the student's fee balance does not change.</p>
      <button id="chargeGo" class="btn btn-p btn-block min-h-[46px]">${goLabel()}</button></form>`;
}
const refresh = () => openSheet(render, { push: true });
function sync(f) { const d = readForm(f); ch.amount = d.amount ?? ch.amount; ch.date = d.date || todayStr(); ch.note = d.note ?? ch.note; ch.ref = d.ref ?? ch.ref; }

inputs.chargeSync = (f, ev) => {
  if (!ch) return; sync(f);
  if (ev.target.name === 'amount') { const go = document.getElementById('chargeGo'); if (go) go.innerHTML = String(goLabel()); } // the button follows the figure without a redraw (which would take the cursor away)
};

forms.chargeSave = (f) => {
  sync(f); const s = studentById(ch.sid);
  if (!s) return toast('That student no longer exists', { type: 'bad' });
  const a = checkAmount(ch.amount); if (a.error) return toast(a.error, { type: 'bad' });
  if (ch.date > todayStr()) return toast('The date cannot be in the future.', { type: 'bad' });
  const typed = ch.mode === 'Cash' ? '' : String(ch.ref || '').trim(), ref = typed && cleanRef(typed);
  if (typed && !ref) return toast('A bank reference is 6 or more digits, or 8 to 24 letters and numbers. Leave it empty if you do not have it.', { type: 'bad', ms: 6000 });
  const used = ref && receiptByRef(ref); if (used) return toast(`That bank reference is already on receipt ${used.p.receiptNo} (${used.s.name}). The same transfer cannot be recorded twice.`, { type: 'bad', ms: 6000 });
  let rec; try { rec = recordCharge(ch.sid, { kind: 'admission', amount: a.amount, mode: ch.mode, date: ch.date, note: ch.note, ref }); } catch (e) { return toast(e.message, { type: 'bad', ms: 6000 }); }
  ch = null;
  openSheet(() => html`${sheetHead('Admission fee recorded', `Receipt ${rec.receiptNo}`)}<div class="flex flex-col items-center py-2 text-center"><span class="flex h-14 w-14 items-center justify-center rounded-full bg-ok-bg text-ok">${ic('check', 28)}</span><div class="mt-3 text-2xl font-extrabold">${rupee(rec.amount)}</div><div class="muted">${s.name} · Admission fee · ${rec.mode}</div></div>
    <div class="mt-4 grid gap-2"><button class="btn btn-wa btn-block" data-act="receiptShare" data-id="${s.id}" data-pid="${rec.id}">${ic('share-2', 16)}Share receipt image</button><button class="btn btn-s btn-block" data-act="receiptPdf" data-id="${s.id}" data-pid="${rec.id}">${ic('file-text', 16)}Share receipt as PDF</button><button class="btn btn-s btn-block" data-act="msgStudio" data-tpl="receipt" data-ids="${s.id}" data-pid="${rec.id}">${ic('message-circle', 16)}Send receipt as WhatsApp text</button><button class="btn btn-g btn-block" data-act="closeSheet">Done</button></div>`);
};

register({
  charges: (d) => {
    const s = studentById(d.id); if (!s) return;
    ch = { sid: s.id, amount: S.settings.admissionFee ? String(S.settings.admissionFee) : '', mode: S.settings.defaultMode, date: todayStr(), note: '', ref: '' }; refresh();
  },
  chargeMode: (d, el) => { const f = el.closest('form'); if (f) sync(f); ch.mode = d.mode; refresh(); },
});
