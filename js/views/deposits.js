// deposits.js - the security deposit on the screen: the card on a student's profile, the sheet that settles it (some for unpaid fees, some kept
// for a stated reason, the rest handed back) and the list of every deposit the hall holds. A deposit is money held for the student, not income.
// Nothing moves by itself: the owner picks the figures, sees what each one does, and confirms. Every step can be cancelled with a reason
// (the record stays, struck through) or undone, and a wrong figure is refused in words before anything is written (lib/charges.js settleCheck).
import { html, inr, rupee, fmtDate, ymRunsLabel, todayStr, plural, isUtr } from '../util.js';
import { S, MODES } from '../store.js';
import { studentById, depositsHeld, receiptByRef } from '../engine.js';
import { settleDeposit, voidDeposit, unpaidMonths } from '../ops.js';
import { ic, register, forms, inputs, openSheet, sheetHead, field, toast, toastUndo, confirmBox, promptBox, readForm, avatar } from '../ui.js';
import { registry } from '../core/registry.js';
import { cleanRef } from '../lib/statement.js';
import { checkAmount, heldOf, liveDeposits, settleCheck, asReceipt } from '../lib/charges.js';

const MODE_ICON = { UPI: 'smartphone', Cash: 'banknote', Bank: 'wallet', Other: 'coins' };
const lower = (t) => `${t.charAt(0).toLowerCase()}${t.slice(1)}`;
const whoOf = (id) => studentById(id) || S.students.find((x) => x.id === id);

/* ---------------------------------------------------------------- the card on a student's profile */

/** One deposit record as a box: a deposit taken, or a settlement (grey and struck through when cancelled). */
function entryBox(s, d) {
  const r = asReceipt(d); if (!r) return '';
  const out = d.kind === 'out', c = r.calc || {};
  const label = !out ? 'Deposit taken' : r.kind === 'refund' ? 'Refunded' : 'Settled';
  const detail = out ? [`Deposit was ${inr(r.held)}`, c.applied > 0 ? `${inr(c.applied)} paid fees` : '', c.kept > 0 ? `${inr(c.kept)} kept${c.why ? ` (${c.why})` : ''}` : ''].filter(Boolean).join(' · ') : '';
  return html`<div class="rounded-2xl border p-3 ${d.voided ? 'border-line bg-card2' : 'border-info-bd bg-card'}"><div class="flex items-center gap-2.5"><span class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-info-bg text-info-fg">${ic(MODE_ICON[d.mode] || 'coins', 16)}</span>
    <div class="min-w-0 flex-1"><div class="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[14px] font-extrabold ${d.voided ? 'text-mute' : 'text-info-fg'}"><span class="${d.voided ? 'line-through' : ''}">${rupee(r.amount)}</span><span class="text-[12px] font-semibold text-mute">${out && !(r.amount > 0) ? '' : d.mode}</span><span class="chip chip-info">${label}</span>${d.voided ? html`<span class="chip chip-bad">Cancelled</span>` : ''}</div>
      <div class="muted">${fmtDate(d.date)} · ${d.receiptNo}${d.ref ? ` · ${isUtr(d.ref) ? `UTR ${d.ref}` : d.ref}` : ''}${d.note ? ` · ${d.note}` : ''}</div>${detail ? html`<div class="muted">${detail}</div>` : ''}${d.voided && d.voidReason ? html`<div class="text-[11px] text-bad-fg">Reason: ${d.voidReason}</div>` : ''}</div>
    ${d.voided ? '' : html`<button class="btn btn-g btn-xs" data-act="receiptShare" data-id="${s.id}" data-pid="${d.id}" aria-label="Share ${out ? 'voucher' : 'receipt'}">${ic('share-2', 14)}</button><button class="btn btn-g btn-xs" data-act="receiptPdf" data-id="${s.id}" data-pid="${d.id}" aria-label="${out ? 'Voucher' : 'Receipt'} as PDF">${ic('file-text', 14)}</button><button class="btn btn-g btn-xs" data-act="depVoid" data-id="${s.id}" data-did="${d.id}" aria-label="Cancel ${out ? 'settlement' : 'deposit'} ${d.receiptNo}">${ic('ban', 14)}</button>`}</div></div>`;
}

/** The "Security deposit" card of the profile: what is held, every record, and the two things you can do. Nothing for a hall that takes no deposits. */
export function depositCard(s) {
  const list = Array.isArray(s.deposits) ? s.deposits.filter((d) => d && (d.kind === 'in' || d.kind === 'out')) : [], held = heldOf(s);
  if (!list.length && !(S.settings.depositAmount > 0)) return '';
  return html`<section class="mt-3 rounded-2xl border border-info-bd bg-info-bg p-3.5" aria-labelledby="depT${s.id}"><div class="flex items-center gap-2"><span class="text-info-fg">${ic('piggy-bank', 16)}</span><h3 id="depT${s.id}" class="ttl-sm !text-info-fg">Security deposit</h3><div class="ml-auto text-[12px] text-mute">Held <b class="money text-info-fg">${inr(held)}</b></div></div>
    ${list.length ? html`<div class="mt-2 space-y-2">${list.map((d) => entryBox(s, d))}</div>` : html`<p class="muted mt-1">No deposit taken from ${s.name.split(' ')[0]} yet.</p>`}
    <div class="mt-3 flex flex-wrap gap-2"><button class="btn btn-s btn-sm" data-act="charges" data-id="${s.id}" data-kind="deposit">${ic('plus', 14)}Take a deposit</button>${held > 0 ? html`<button class="btn btn-p btn-sm" data-act="depSettle" data-id="${s.id}">${ic('hand-coins', 14)}Settle and refund</button>` : ''}</div></section>`;
}

/* ---------------------------------------------------------------- settling a deposit */

let se = null; // the settlement as typed: { sid, apply, keep, why, mode, ref, date, note }

/** The figures of the form: { held, dues, applied, kept, refund, why } or { error }. Blank boxes are nothing. */
function figures(s) {
  const held = heldOf(s), dues = unpaidMonths(s).reduce((a, r) => a + r.bal, 0), a = checkAmount(se.apply, { blankOk: true }), k = checkAmount(se.keep, { blankOk: true });
  if (a.error) return { error: `Use for fees: ${lower(a.error)}` };
  if (k.error) return { error: `Keep: ${lower(k.error)}` };
  return { held, dues, ...settleCheck({ held, dues, apply: a.amount, keep: k.amount, why: se.why }) };
}
function summary(fg, s) {
  if (fg.error) return html`<div class="flex items-start gap-1.5 text-[13px] font-semibold text-bad-fg" role="alert">${ic('triangle-alert', 14)}<span>${fg.error}</span></div>`;
  return html`${fg.applied > 0 ? html`<div class="flex justify-between text-[13px]"><span class="text-mute">Paid from the deposit towards fees</span><b class="money">${inr(fg.applied)}</b></div>` : ''}${fg.kept > 0 ? html`<div class="flex justify-between text-[13px]"><span class="text-mute">Kept</span><b class="money">${inr(fg.kept)}</b></div>` : ''}
    <div class="mt-1 flex items-baseline justify-between"><span class="text-[13px] font-bold">${fg.refund > 0 ? `Handed back to ${s.name.split(' ')[0]}` : 'Nothing to hand back'}</span><b class="money text-xl text-ok-fg">${inr(fg.refund)}</b></div>`;
}
const sumClass = (fg) => `rounded-2xl border p-3 ${fg.error ? 'border-bad-bd bg-bad-bg' : 'border-ok-bd bg-ok-bg'}`;
const goLabel = (fg) => (fg.error ? html`Settle the deposit` : fg.refund > 0 ? html`${ic('hand-coins', 16)}Settle and hand back ${rupee(fg.refund)}` : html`${ic('check', 16)}Settle the deposit`);

function render() {
  const s = whoOf(se.sid);
  if (!s) return html`${sheetHead('Student not found')}<p class="muted">This student no longer exists.</p>`;
  const held = heldOf(s);
  if (held <= 0) return html`${sheetHead('Settle the deposit', s.name)}<p class="muted">Nothing is held for ${s.name} right now.</p>`;
  const rows = unpaidMonths(s), due = rows.reduce((a, r) => a + r.bal, 0), fg = figures(s);
  return html`${sheetHead('Settle the deposit', s.name)}
    <form data-form="depSettleSave" data-input="depSync" data-change="depSync" class="space-y-3" novalidate>
      <div class="grid grid-cols-2 gap-2.5"><div class="panel"><div class="muted">Deposit held</div><div class="money text-lg font-extrabold">${inr(held)}</div></div>
        <div class="panel"><div class="muted">Fees unpaid</div><div class="money text-lg font-extrabold ${rows.length ? 'text-bad-fg' : ''}">${rows.length ? inr(due) : 'None'}</div>${rows.length ? html`<div class="muted">${ymRunsLabel(rows.map((r) => r.ym))}</div>` : ''}</div></div>
      ${field('Use for unpaid fees (₹)', html`<input name="apply" class="field text-lg font-extrabold" inputmode="numeric" value="${se.apply}" autocomplete="off" placeholder="0" ${rows.length ? '' : 'disabled'}>`, rows.length ? `The oldest months are paid first, as ordinary payments. Up to ${inr(Math.min(held, due))}.` : 'Nothing is unpaid, so there is nothing to use it for.')}
      <div class="grid grid-cols-2 gap-3">${field('Keep (₹)', html`<input name="keep" class="field" inputmode="numeric" value="${se.keep}" autocomplete="off" placeholder="0">`, 'For damage, notice or anything else.')}${field('Reason for keeping', html`<input name="why" class="field" value="${se.why}" autocomplete="off" maxlength="80" placeholder="e.g. broken locker key">`, 'Needed if you keep any.')}</div>
      <div id="depSum" class="${sumClass(fg)}" aria-live="polite">${summary(fg, s)}</div>
      <div><div class="lbl">Handed back by</div><div class="seg w-full">${MODES.map((m) => html`<button type="button" class="flex-1 ${se.mode === m ? 'on' : ''}" data-act="depMode" data-mode="${m}">${m}</button>`)}</div></div>
      ${se.mode === 'Cash' ? '' : field('Bank reference (optional)', html`<input name="ref" class="field" value="${se.ref}" placeholder="e.g. 634512345678" autocomplete="off" autocapitalize="characters" spellcheck="false">`, 'The UTR of the transfer you made. It is only used if something is handed back.')}
      <div class="grid grid-cols-2 gap-3">${field('Date', html`<input type="date" name="date" class="field" value="${se.date}" max="${todayStr()}">`)}${field('Note (optional)', html`<input name="note" class="field" value="${se.note}" autocomplete="off">`)}</div>
      <p class="muted">What pays fees or is kept becomes income, like any payment. Only what you hand back leaves the books. You can cancel the settlement later from the profile, with a reason.</p>
      <button id="depGo" class="btn btn-p btn-block min-h-[46px]">${goLabel(fg)}</button></form>`;
}
const refresh = () => openSheet(render, { push: true });
function sync(f) { const d = readForm(f); for (const k of ['apply', 'keep', 'why', 'ref', 'note']) if (d[k] !== undefined) se[k] = d[k]; se.date = d.date || todayStr(); }

inputs.depSync = (f, ev) => {
  if (!se) return; sync(f); const s = whoOf(se.sid); if (!s) return;
  if (['apply', 'keep', 'why'].includes(ev.target.name)) { // the figures follow what is typed without a redraw (which would take the cursor away)
    const fg = figures(s), sum = document.getElementById('depSum'), go = document.getElementById('depGo');
    if (sum) { sum.innerHTML = String(summary(fg, s)); sum.className = sumClass(fg); } if (go) go.innerHTML = String(goLabel(fg));
  }
};

forms.depSettleSave = async (f) => {
  sync(f); const s = se && whoOf(se.sid); if (!s) return toast('That student no longer exists', { type: 'bad' });
  const fg = figures(s); if (fg.error) return toast(fg.error, { type: 'bad', ms: 6000 });
  if (se.date > todayStr()) return toast('The date cannot be in the future.', { type: 'bad' });
  const typed = fg.refund > 0 && se.mode !== 'Cash' ? String(se.ref || '').trim() : '', ref = typed && cleanRef(typed);
  if (typed && !ref) return toast('A bank reference is 6 or more digits, or 8 to 24 letters and numbers. Leave it empty if you do not have it.', { type: 'bad', ms: 6000 });
  const used = ref && receiptByRef(ref); if (used) return toast(`That bank reference is already on receipt ${used.p.receiptNo} (${used.s.name}). The same transfer cannot be recorded twice.`, { type: 'bad', ms: 6000 });
  const text = [fg.applied > 0 ? `${inr(fg.applied)} pays their unpaid fees.` : '', fg.kept > 0 ? `${inr(fg.kept)} is kept (${fg.why}).` : '', fg.refund > 0 ? `${inr(fg.refund)} is handed back (${se.mode}).` : 'Nothing is handed back.', 'You can cancel this later from the profile.'].filter(Boolean).join(' ');
  if (!(await confirmBox({ title: fg.refund > 0 ? `Hand back ${inr(fg.refund)} to ${s.name}?` : `Settle ${s.name}'s deposit?`, text, ok: 'Settle' }))) return;
  let rec; try { rec = settleDeposit(s.id, { apply: fg.applied, keep: fg.kept, why: fg.why, mode: se.mode, date: se.date, note: se.note, ref }); } catch (e) { return toast(e.message, { type: 'bad', ms: 6000 }); }
  const sid = s.id, refund = rec.calc.refund; se = null;
  openSheet(() => html`${sheetHead('Deposit settled', `${refund > 0 ? 'Voucher' : 'Statement'} ${rec.receiptNo}`)}<div class="flex flex-col items-center py-2 text-center"><span class="flex h-14 w-14 items-center justify-center rounded-full bg-ok-bg text-ok">${ic('check', 28)}</span><div class="mt-3 text-2xl font-extrabold">${refund > 0 ? rupee(refund) : 'Settled'}</div><div class="muted">${s.name} · ${refund > 0 ? `handed back by ${rec.mode}` : 'nothing to hand back'}</div></div>
    <div class="mt-4 grid gap-2"><button class="btn btn-wa btn-block" data-act="receiptShare" data-id="${sid}" data-pid="${rec.id}">${ic('share-2', 16)}Share ${refund > 0 ? 'voucher' : 'statement'} image</button><button class="btn btn-s btn-block" data-act="receiptPdf" data-id="${sid}" data-pid="${rec.id}">${ic('file-text', 16)}Share as PDF</button><button class="btn btn-s btn-block" data-act="msgStudio" data-tpl="receipt" data-ids="${sid}" data-pid="${rec.id}">${ic('message-circle', 16)}Send as WhatsApp text</button><button class="btn btn-g btn-block" data-act="closeSheet">Done</button></div>`);
};

/* ---------------------------------------------------------------- every deposit the hall holds */

function listSheet() {
  const t = depositsHeld(), rows = S.students.map((s) => ({ s, held: heldOf(s) })).filter((x) => x.held > 0).sort((a, b) => (b.s.status === 'LEFT') - (a.s.status === 'LEFT') || a.s.name.localeCompare(b.s.name));
  return html`${sheetHead('Security deposits', t.n ? `${inr(t.total)} held for ${plural(t.n, 'student')}` : 'None held right now')}
    ${t.leftN ? html`<div class="rounded-xl border border-warn-bd bg-warn-bg p-3 text-xs font-semibold text-warn-fg" role="status">${ic('triangle-alert', 13, 'inline')} ${plural(t.leftN, 'student')} left and still ${t.leftN === 1 ? 'has' : 'have'} a deposit to settle (${inr(t.leftTotal)}).</div>` : ''}
    ${rows.length ? html`<div class="card mt-3 divide-y divide-line">${rows.map(({ s, held }) => html`<div class="flex items-center gap-3 px-3.5 py-2.5">${avatar(s.name, 36)}<button class="min-w-0 flex-1 text-left" data-act="openStudent" data-id="${s.id}"><span class="pii block truncate text-[13px] font-bold">${s.name}</span><span class="muted block">${s.status === 'LEFT' ? `Left${s.leftDate ? ` ${fmtDate(s.leftDate)}` : ''}` : 'Studying here'}</span></button><b class="money text-[14px]">${inr(held)}</b><button class="btn ${s.status === 'LEFT' ? 'btn-p' : 'btn-s'} btn-xs" data-act="depSettle" data-id="${s.id}">Settle</button></div>`)}</div>` : html`<p class="muted mt-3">A deposit you take from a student is listed here until you settle it. It is money you hold for them, not income, so it never appears in Revenue.</p>`}`;
}

register({
  depList: () => openSheet(listSheet, { push: true, live: true }),
  depSettle: (d) => {
    const s = whoOf(d.id); if (!s) return; const held = heldOf(s); if (held <= 0) return toast(`Nothing is held for ${s.name}.`, { type: 'info' });
    const dues = unpaidMonths(s).reduce((a, r) => a + r.bal, 0), last = liveDeposits(s).find((x) => x.kind === 'in');
    // a student who has left usually has their unpaid fees taken from the deposit; for one who is still here it is the owner's call, so nothing is filled in
    se = { sid: s.id, apply: s.status === 'LEFT' && dues > 0 ? String(Math.min(dues, held)) : '', keep: '', why: '', mode: (last && last.mode) || S.settings.defaultMode, ref: '', date: todayStr(), note: '' }; refresh();
  },
  depMode: (d, el) => { const f = el.closest('form'); if (f) sync(f); se.mode = d.mode; refresh(); },
  depVoid: async (d) => {
    const s = whoOf(d.id), rec = s && (Array.isArray(s.deposits) ? s.deposits : []).find((x) => x && x.id === d.did); if (!rec || rec.voided) return;
    const out = rec.kind === 'out';
    const reason = await promptBox({ title: out ? `Cancel settlement ${rec.receiptNo}?` : `Cancel deposit ${rec.receiptNo}?`,
      text: out ? `The fee payments and the amount kept that it made are cancelled too, so the deposit of ${inr(rec.amount)} is held again and those months are unpaid again. The record stays on file, marked cancelled.` : `${inr(rec.amount)} from ${s.name} is taken off what you hold. The record stays on file, marked cancelled.`,
      ok: out ? 'Cancel settlement' : 'Cancel deposit', danger: true, input: { label: 'Reason (required)', placeholder: out ? 'e.g. wrong amount entered' : 'e.g. entered twice', required: true } });
    if (!reason) return;
    try { voidDeposit(s.id, rec.id, reason); } catch (e) { return toast(e.message, { type: 'bad', ms: 6000 }); }
    toastUndo(out ? `Settlement ${rec.receiptNo} cancelled` : `Deposit ${rec.receiptNo} cancelled`);
  },
});

/* ---------------------------------------------------------------- what this adds to other screens */
registry.register('attention', {
  id: 'deposits.left', order: 25,
  provide: () => {
    const t = depositsHeld(); if (!t.leftN) return [];
    return [{ tone: 'warn', icon: 'piggy-bank', title: `${plural(t.leftN, 'student')} left with a deposit to settle`, text: `${inr(t.leftTotal)} is still held. Use it for unpaid fees and hand back the rest.`, act: 'depList', btn: 'Settle' }];
  },
});
registry.register('commands', {
  id: 'deposits.commands', order: 32,
  provide: () => [{ label: 'Security deposits held', icon: 'piggy-bank', words: 'deposit refund settle held return security money owed students left', run: () => openSheet(listSheet, { push: true, live: true }) }],
});
