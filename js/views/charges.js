// charges.js - one-time money taken from a student by hand: the admission fee and the refundable security deposit.
// Opened from the student's profile ("Other charges", "Take a deposit") and from the Collect screen. Nothing in this file is automatic: the owner picks the
// student, the amount and how it was paid. The usual amounts from Settings > Fee rules are only starting figures that can be changed.
// The admission fee is income. The deposit is not: it is held for the student and given back (views/deposits.js settles it).
import { html, inr, rupee, fmtDate, todayStr } from '../util.js';
import { S, MODES } from '../store.js';
import { studentById, receiptByRef } from '../engine.js';
import { recordCharge, takeDeposit } from '../ops.js';
import { ic, register, forms, inputs, openSheet, sheetHead, field, toast, readForm } from '../ui.js';
import { cleanRef } from '../lib/statement.js';
import { checkAmount, heldOf } from '../lib/charges.js';

let ch = null; // the form as typed: { sid, kind: 'admission' | 'deposit', amount, mode, date, note, ref }

const KIND = {
  admission: { title: 'Admission fee', go: 'admission fee', usual: () => S.settings.admissionFee, said: 'Admission fee', where: 'admission fee',
    note: 'An admission fee is income of its own: it is not counted against any month, so the student\'s fee balance does not change.' },
  deposit: { title: 'Security deposit', go: 'security deposit', usual: () => S.settings.depositAmount, said: 'Security deposit', where: 'security deposit',
    note: 'A security deposit is not income. You hold it for the student and settle it when they leave: some can pay unpaid fees, some can be kept for a stated reason, and the rest is handed back. It does not change the fee balance and is not in Revenue.' },
};
const kind = () => KIND[ch.kind];
const received = (s) => s.payments.filter((p) => !p.voided && p.kind === 'admission');
const amountOf = () => { const a = checkAmount(ch.amount); return a.amount || 0; };
const goLabel = () => html`${ic('check', 16)}${ch.kind === 'deposit' ? 'Take' : 'Record'} ${rupee(amountOf())} ${kind().go}`;

function render() {
  const s = studentById(ch.sid), K = kind();
  if (!s) return html`${sheetHead('Student not found')}<p class="muted">This student no longer exists.</p>`;
  const done = ch.kind === 'admission' ? received(s) : [], held = ch.kind === 'deposit' ? heldOf(s) : 0;
  return html`${sheetHead(K.title, s.name)}
    <form data-form="chargeSave" data-input="chargeSync" data-change="chargeSync" class="space-y-3" novalidate>
      <div class="seg w-full" role="group" aria-label="Kind of charge">${Object.entries(KIND).map(([k, v]) => html`<button type="button" class="flex-1 ${ch.kind === k ? 'on' : ''}" aria-pressed="${String(ch.kind === k)}" data-act="chargeKind" data-kind="${k}">${v.title}</button>`)}</div>
      ${done.length ? html`<div class="rounded-xl border border-warn-bd bg-warn-bg p-3 text-xs font-semibold text-warn-fg" role="status">${ic('triangle-alert', 13, 'inline')} An admission fee of ${inr(done[0].amount)} was already received on ${fmtDate(done[0].date)} (receipt ${done[0].receiptNo}). Record another only if this is a second charge.</div>` : ''}
      ${held ? html`<div class="rounded-xl border border-warn-bd bg-warn-bg p-3 text-xs font-semibold text-warn-fg" role="status">${ic('triangle-alert', 13, 'inline')} ${inr(held)} is already held as a deposit for ${s.name}. Take another only if this is an additional deposit.</div>` : ''}
      ${field('Amount (₹)', html`<input name="amount" class="field text-lg font-extrabold" inputmode="numeric" value="${ch.amount}" autocomplete="off" autofocus>`,
        K.usual() ? `Your usual ${K.where} is ${inr(K.usual())}. Change it here for this student if needed.` : `Settings > Fee rules can hold your usual ${K.where}, so it is filled in for you.`)}
      <div><div class="lbl">Paid by</div><div class="seg w-full">${MODES.map((m) => html`<button type="button" class="flex-1 ${ch.mode === m ? 'on' : ''}" data-act="chargeMode" data-mode="${m}">${m}</button>`)}</div></div>
      ${ch.mode === 'Cash' ? '' : field('Bank reference (optional)', html`<input name="ref" class="field" value="${ch.ref}" placeholder="e.g. 634512345678" autocomplete="off" autocapitalize="characters" spellcheck="false">`, 'The UTR or transaction number. The same transfer cannot be recorded twice.')}
      <div class="grid grid-cols-2 gap-3">${field('Date', html`<input type="date" name="date" class="field" value="${ch.date}" max="${todayStr()}">`)}${field('Note (optional)', html`<input name="note" class="field" value="${ch.note}" autocomplete="off">`)}</div>
      <p class="muted">${K.note}</p>
      <button id="chargeGo" class="btn btn-p btn-block min-h-[46px]">${goLabel()}</button></form>`;
}
const refresh = () => openSheet(render, { push: true });
function sync(f) { const d = readForm(f); ch.amount = d.amount ?? ch.amount; ch.date = d.date || todayStr(); ch.note = d.note ?? ch.note; ch.ref = d.ref ?? ch.ref; }
const usualOf = (k) => { const v = KIND[k].usual(); return v ? String(v) : ''; };

inputs.chargeSync = (f, ev) => {
  if (!ch) return; sync(f);
  if (ev.target.name === 'amount') { const go = document.getElementById('chargeGo'); if (go) go.innerHTML = String(goLabel()); } // the button follows the figure without a redraw (which would take the cursor away)
};

forms.chargeSave = (f) => {
  sync(f); const s = studentById(ch.sid), K = kind();
  if (!s) return toast('That student no longer exists', { type: 'bad' });
  const a = checkAmount(ch.amount); if (a.error) return toast(a.error, { type: 'bad' });
  if (ch.date > todayStr()) return toast('The date cannot be in the future.', { type: 'bad' });
  const typed = ch.mode === 'Cash' ? '' : String(ch.ref || '').trim(), ref = typed && cleanRef(typed);
  if (typed && !ref) return toast('A bank reference is 6 or more digits, or 8 to 24 letters and numbers. Leave it empty if you do not have it.', { type: 'bad', ms: 6000 });
  const used = ref && receiptByRef(ref); if (used) return toast(`That bank reference is already on receipt ${used.p.receiptNo} (${used.s.name}). The same transfer cannot be recorded twice.`, { type: 'bad', ms: 6000 });
  const rec = (() => { try { return ch.kind === 'deposit' ? takeDeposit(ch.sid, { amount: a.amount, mode: ch.mode, date: ch.date, note: ch.note, ref }) : recordCharge(ch.sid, { kind: 'admission', amount: a.amount, mode: ch.mode, date: ch.date, note: ch.note, ref }); } catch (e) { toast(e.message, { type: 'bad', ms: 6000 }); return null; } })();
  if (!rec) return;
  const deposit = ch.kind === 'deposit'; ch = null;
  openSheet(() => html`${sheetHead(`${K.said} recorded`, `Receipt ${rec.receiptNo}`)}<div class="flex flex-col items-center py-2 text-center"><span class="flex h-14 w-14 items-center justify-center rounded-full bg-ok-bg text-ok">${ic('check', 28)}</span><div class="mt-3 text-2xl font-extrabold">${rupee(rec.amount)}</div><div class="muted">${s.name} · ${K.said}${deposit ? ' (refundable)' : ''} · ${rec.mode}</div></div>
    <div class="mt-4 grid gap-2"><button class="btn btn-wa btn-block" data-act="receiptShare" data-id="${s.id}" data-pid="${rec.id}">${ic('share-2', 16)}Share receipt image</button><button class="btn btn-s btn-block" data-act="receiptPdf" data-id="${s.id}" data-pid="${rec.id}">${ic('file-text', 16)}Share receipt as PDF</button><button class="btn btn-s btn-block" data-act="msgStudio" data-tpl="receipt" data-ids="${s.id}" data-pid="${rec.id}">${ic('message-circle', 16)}Send receipt as WhatsApp text</button><button class="btn btn-g btn-block" data-act="closeSheet">Done</button></div>`);
};

register({
  // data-kind="deposit" opens it on the security deposit (the profile's deposit card); anything else opens the admission fee
  charges: (d) => {
    const s = studentById(d.id); if (!s) return; const k = d.kind === 'deposit' ? 'deposit' : 'admission';
    ch = { sid: s.id, kind: k, amount: usualOf(k), mode: S.settings.defaultMode, date: todayStr(), note: '', ref: '' }; refresh();
  },
  chargeMode: (d, el) => { const f = el.closest('form'); if (f) sync(f); ch.mode = d.mode; refresh(); },
  chargeKind: (d, el) => { const f = el.closest('form'); if (f) sync(f); if (d.kind === ch.kind || !KIND[d.kind]) return; const was = usualOf(ch.kind); if (ch.amount === '' || ch.amount === was) ch.amount = usualOf(d.kind); ch.kind = d.kind; refresh(); },
});
