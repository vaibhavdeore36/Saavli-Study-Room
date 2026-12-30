// admit.js - admission and waitlist forms. Draft state lives in `adm`; text fields sync silently, selects re-render.
// Fixes V3: re-admitting an active phone number wiped data, the waitlist button opened the admission form.
import { html, curYm, ymAdd, ymRange, ymLabel, inr, phoneOk, phone10, overlaps, rangeLabel, hoursLabel } from '../util.js';
import { S } from '../store.js';
import { EXAMS, MODES, LANGS } from '../store.js';
import { findSeats, conflictFor, validSlot, suggestFee, cfg } from '../engine.js';
import { admitStudent, addWaitlist, setWaitStatus } from '../ops.js';
import { checkAmount } from '../lib/charges.js';
import { ic, register, forms, inputs, openSheet, closeSheet, sheetHead, field, options, hourSelect, seatSelect, toast, readForm, avatar } from '../ui.js';
import { seatOptions } from './finder.js';

let adm = null, errors = [];
const blank = (pre = {}) => {
  const { open, close } = cfg(), a = {
    name: '', phone: '', parentName: '', parentPhone: '', address: '', exam: 'UPSC', lang: S.settings.defaultLang, slots: [{ seat: '', start: Math.max(open, 6), end: Math.min(close, 14) }],
    monthlyFee: '', feeTouched: false, joinYm: curYm(), notes: '', pinned: false, collect: true, amount: '', amountTouched: false, mode: S.settings.defaultMode, months: [curYm()], payNote: '', admFee: false, admFeeAmount: String(S.settings.admissionFee || ''), admFeeMode: S.settings.defaultMode, depTake: false, depAmount: String(S.settings.depositAmount || ''), depMode: S.settings.defaultMode, fromWait: null, ...pre,
  };
  a.slots.forEach((_, i) => autoSeat(a, i)); return a;
};
function autoSeat(a, i) {
  const sl = a.slots[i];
  if (!validSlot(sl.start, sl.end)) return;
  const ok = sl.seat && !conflictFor(Number(sl.seat), sl.start, sl.end) && !a.slots.some((o, j) => j !== i && Number(o.seat) === Number(sl.seat) && overlaps(sl.start, sl.end, o.start, o.end));
  if (!ok) { const taken = new Set(a.slots.filter((_, j) => j !== i).map((o) => Number(o.seat))); const best = findSeats(sl.start, sl.end).find((r) => !taken.has(r.seat)); sl.seat = best ? best.seat : ''; }
}
const totalHours = (a) => a.slots.reduce((t, s) => t + Math.max(0, s.end - s.start), 0);
function sync(f, ev) {
  const d = readForm(f), n = ev && ev.target ? ev.target.name : '';
  ['name', 'phone', 'parentName', 'parentPhone', 'address', 'exam', 'lang', 'notes', 'mode', 'payNote', 'joinYm'].forEach((k) => { if (k in d) adm[k] = d[k]; });
  adm.pinned = !!d.pinned; adm.collect = !!d.collect; adm.admFee = !!d.admFee; if ('admFeeAmount' in d) adm.admFeeAmount = d.admFeeAmount; if ('admFeeMode' in d) adm.admFeeMode = d.admFeeMode;
  adm.depTake = !!d.depTake; if ('depAmount' in d) adm.depAmount = d.depAmount; if ('depMode' in d) adm.depMode = d.depMode;
  if (n === 'monthlyFee') adm.feeTouched = true; if ('monthlyFee' in d) adm.monthlyFee = d.monthlyFee;
  if (n === 'amount') adm.amountTouched = true; if ('amount' in d) adm.amount = d.amount;
  adm.slots.forEach((s, i) => {
    if (n === `start${i}` || n === `end${i}`) { s.start = Number(d[`start${i}`]); s.end = Number(d[`end${i}`]); if (s.end <= s.start) s.end = Math.min(cfg().close, s.start + 0.5); autoSeat(adm, i); }
    else if (n === `seat${i}`) s.seat = Number(d[`seat${i}`]);
  });
  if (n === 'phone') { const b = document.getElementById('admDup'); if (b) b.innerHTML = String(dupBox()); }
  if (n === 'joinYm') adm.months = [adm.joinYm];
}
const feeNow = () => (adm.feeTouched && adm.monthlyFee !== '' ? Number(adm.monthlyFee) : suggestFee(totalHours(adm)));
const admFeeNow = () => (adm.admFee && S.settings.admissionFee > 0 ? checkAmount(adm.admFeeAmount).amount || 0 : 0);
const depNow = () => (adm.depTake && S.settings.depositAmount > 0 ? checkAmount(adm.depAmount).amount || 0 : 0);
const amountNow = () => (adm.amountTouched && adm.amount !== '' ? Number(adm.amount) : feeNow() * adm.months.length);

function slotRow(sl, i) {
  const c = sl.seat ? conflictFor(Number(sl.seat), sl.start, sl.end) : null, self = adm.slots.some((o, j) => j !== i && sl.seat && Number(o.seat) === Number(sl.seat) && overlaps(sl.start, sl.end, o.start, o.end));
  return html`<div class="card-tint p-2.5"><div class="grid grid-cols-3 gap-2">${field('From', hourSelect(`start${i}`, false, sl.start))}${field('To', hourSelect(`end${i}`, true, sl.end))}${field('Seat', seatSelect(`seat${i}`, sl.seat))}</div>
    ${c ? html`<div class="mt-2 text-xs font-semibold text-bad-fg">${ic('triangle-alert', 12)} Seat #${sl.seat} clashes with ${c.s.name} (${rangeLabel(c.start, c.end)})</div>` : self ? html`<div class="mt-2 text-xs font-semibold text-bad-fg">This overlaps the student's other slot on the same seat</div>` : sl.seat ? html`<div class="mt-2 text-xs font-semibold text-ok-fg">${ic('check', 12)} Seat #${sl.seat} is free for ${rangeLabel(sl.start, sl.end)}</div>` : ''}
    <details class="mt-2"><summary class="cursor-pointer text-xs font-semibold text-acc-fg">See best-fit seats</summary><div class="mt-2">${seatOptions(sl.start, sl.end, { act: 'admPick', extra: `data-row="${i}"`, limit: 4 })}</div></details>
    ${adm.slots.length > 1 ? html`<button type="button" class="btn btn-g btn-xs mt-2" data-act="admDelSlot" data-row="${i}">${ic('trash-2', 12)}Remove this slot</button>` : ''}</div>`;
}
function dupBox() {
  const dup = phoneOk(adm.phone) ? S.students.find((s) => phone10(s.phone) === phone10(adm.phone)) : null;
  return dup ? html`<div class="rounded-xl border border-warn-bd bg-warn-bg p-3 text-xs font-semibold text-warn-fg">${ic('triangle-alert', 13)} This number already belongs to <b>${dup.name}</b> (${dup.status === 'LEFT' ? 'left earlier' : 'active student'}). <button type="button" class="underline" data-act="openStudent" data-id="${dup.id}">Open their profile</button> instead of creating a duplicate.</div>` : '';
}
function render() {
  const a = adm, hrs = totalHours(a), fee = feeNow(), months = ymRange(a.joinYm, ymAdd(a.joinYm, 5));
  return html`${sheetHead(a.fromWait ? 'Admit from waitlist' : 'Admit student', 'Seat, fee and first payment in one go')}
  <form data-form="admit" data-input="admSync" data-change="admSync" novalidate class="space-y-4">
    <div class="grid grid-cols-2 gap-3">${field('Full name *', html`<input name="name" class="field" value="${a.name}" autocomplete="off" autofocus>`, '', 'col-span-2')}
      ${field('Mobile *', html`<input name="phone" class="field" inputmode="tel" maxlength="14" value="${a.phone}" placeholder="10 digits">`)}${field('Exam', html`<select name="exam" class="field">${options(EXAMS, a.exam)}</select>`)}</div>
    <div id="admDup">${dupBox()}</div>
    <div><div class="lbl">Seat and timing</div><div class="space-y-2">${a.slots.map(slotRow)}</div><button type="button" class="btn btn-s btn-sm mt-2" data-act="admAddSlot">${ic('plus', 14)}Add another time slot</button><div class="muted mt-1.5">${hoursLabel(hrs)} per day in total. Add a second slot for a student who comes in two sessions.</div></div>
    <div class="grid grid-cols-2 gap-3">${field('Monthly fee (₹)', html`<input name="monthlyFee" class="field" inputmode="numeric" value="${a.feeTouched ? a.monthlyFee : fee}">`, S.settings.rateCard.enabled && !a.feeTouched ? `Rate card for ${hoursLabel(hrs)}` : '')}
      ${field('Joined in', html`<select name="joinYm" class="field">${ymRange(ymAdd(curYm(), -12), ymAdd(curYm(), 1)).reverse().map((m) => html`<option value="${m}" ${m === a.joinYm ? 'selected' : ''}>${ymLabel(m)}</option>`)}</select>`, 'Back-date to enter an existing student')}</div>
    <label class="flex items-center gap-2 text-[13px] font-semibold"><input type="checkbox" name="pinned" ${a.pinned ? 'checked' : ''} class="h-4 w-4 accent-[rgb(var(--acc))]"> Pin to this seat (repack will never move them)</label>
    <div class="rounded-xl border border-line p-3"><label class="flex items-center gap-2 text-[13px] font-bold"><input type="checkbox" name="collect" ${a.collect ? 'checked' : ''} class="h-4 w-4 accent-[rgb(var(--acc))]"> Collect first payment now</label>
      ${a.collect ? html`<div class="lbl mt-3">Fee is for</div><div class="flex flex-wrap gap-1.5">${months.map((m) => html`<button type="button" class="fchip ${a.months.includes(m) ? 'on' : ''}" data-act="admMonth" data-ym="${m}">${ymLabel(m)}</button>`)}</div>
        <div class="mt-3 grid grid-cols-2 gap-3">${field('Amount (₹)', html`<input name="amount" class="field" inputmode="numeric" value="${a.amountTouched ? a.amount : amountNow()}">`)}${field('Paid by', html`<select name="mode" class="field">${options(MODES, a.mode)}</select>`)}</div>` : ''}</div>
    ${S.settings.admissionFee > 0 ? html`<div class="rounded-xl border border-line p-3"><label class="flex items-center gap-2 text-[13px] font-bold"><input type="checkbox" name="admFee" ${a.admFee ? 'checked' : ''} class="h-4 w-4 accent-[rgb(var(--acc))]"> Take the admission fee</label>
      ${a.admFee ? html`<div class="mt-3 grid grid-cols-2 gap-3">${field('Admission fee (₹)', html`<input name="admFeeAmount" class="field" inputmode="numeric" value="${a.admFeeAmount}" autocomplete="off">`, 'A one-time charge, separate from the monthly fee')}${field('Paid by', html`<select name="admFeeMode" class="field">${options(MODES, a.admFeeMode)}</select>`)}</div>` : ''}</div>` : ''}
    ${S.settings.depositAmount > 0 ? html`<div class="rounded-xl border border-line p-3"><label class="flex items-center gap-2 text-[13px] font-bold"><input type="checkbox" name="depTake" ${a.depTake ? 'checked' : ''} class="h-4 w-4 accent-[rgb(var(--acc))]"> Take the security deposit</label>
      ${a.depTake ? html`<div class="mt-3 grid grid-cols-2 gap-3">${field('Security deposit (₹)', html`<input name="depAmount" class="field" inputmode="numeric" value="${a.depAmount}" autocomplete="off">`, 'Refundable. Held for the student, not income')}${field('Paid by', html`<select name="depMode" class="field">${options(MODES, a.depMode)}</select>`)}</div>` : ''}</div>` : ''}
    <details><summary class="cursor-pointer text-[13px] font-semibold text-mute">Parent, language, address and notes</summary><div class="mt-3 grid grid-cols-2 gap-3">${field('Parent name', html`<input name="parentName" class="field" value="${a.parentName}">`)}${field('Parent mobile', html`<input name="parentPhone" class="field" inputmode="tel" value="${a.parentPhone}">`)}
      ${field('Message language', html`<select name="lang" class="field">${options(Object.entries(LANGS), a.lang)}</select>`)}${field('Address / area', html`<input name="address" class="field" value="${a.address}">`)}${field('Notes', html`<textarea name="notes" class="field" rows="2">${a.notes}</textarea>`, '', 'col-span-2')}</div></details>
    ${errors.length ? html`<div class="rounded-xl border border-bad-bd bg-bad-bg p-3 text-xs font-semibold text-bad-fg">${errors.map((e) => html`<div>• ${e}</div>`)}</div>` : ''}
    <button class="btn btn-p btn-block min-h-[46px]">${ic('user-plus', 16)}Admit${a.collect || a.admFee || a.depTake ? html` and collect <span class="money">${inr((a.collect ? amountNow() : 0) + admFeeNow() + depNow())}</span>` : ''}</button></form>`;
}
const refresh = () => openSheet(render, { size: 'wide' });
function open(pre = {}) { adm = blank(pre); errors = []; refresh(); }

function validate() {
  const a = adm, e = [], seats = new Set();
  if (a.name.trim().length < 2) e.push('Enter the student\'s name');
  if (!phoneOk(a.phone)) e.push('Enter a valid 10-digit mobile number');
  const dup = phoneOk(a.phone) && S.students.find((s) => phone10(s.phone) === phone10(a.phone)); if (dup) e.push(`${dup.name} already uses this number. Open their profile instead.`);
  a.slots.forEach((s, i) => { if (!s.seat) e.push(`Slot ${i + 1}: pick a seat`); else if (!validSlot(s.start, s.end)) e.push(`Slot ${i + 1}: choose valid hours inside ${rangeLabel(cfg().open, cfg().close)}`); else if (conflictFor(Number(s.seat), s.start, s.end)) e.push(`Slot ${i + 1}: seat #${s.seat} is already booked then`); seats.add(s.seat); });
  if (a.slots.some((s, i) => a.slots.some((o, j) => j > i && Number(o.seat) === Number(s.seat) && overlaps(s.start, s.end, o.start, o.end)))) e.push('Two slots overlap on the same seat');
  if (!(feeNow() > 0)) e.push('Enter a monthly fee');
  if (a.collect && (!a.months.length || !(amountNow() > 0))) e.push('Choose the months and amount being paid');
  if (a.admFee && S.settings.admissionFee > 0) { const c = checkAmount(a.admFeeAmount); if (c.error) e.push(`Admission fee: ${c.error.charAt(0).toLowerCase()}${c.error.slice(1)}`); }
  if (a.depTake && S.settings.depositAmount > 0) { const c = checkAmount(a.depAmount); if (c.error) e.push(`Security deposit: ${c.error.charAt(0).toLowerCase()}${c.error.slice(1)}`); }
  return e;
}
forms.admit = () => {
  errors = validate(); if (errors.length) { refresh(); return; }
  const a = adm, pay = a.collect ? { months: a.months, amount: amountNow(), mode: a.mode, note: a.payNote } : null;
  const extras = { ...(admFeeNow() > 0 ? { admission: { amount: admFeeNow(), mode: a.admFeeMode } } : {}), ...(depNow() > 0 ? { deposit: { amount: depNow(), mode: a.depMode } } : {}) };
  const { student, payment, charges, deposit } = admitStudent({ ...a, slots: a.slots.map((s) => ({ seat: Number(s.seat), start: s.start, end: s.end })), monthlyFee: feeNow() }, pay, extras);
  if (a.fromWait) setWaitStatus(a.fromWait, 'ADMITTED');
  const first = payment || deposit || charges[0]; // the receipt the WhatsApp button sends: the fee's, else the deposit's, else the admission fee's
  adm = null;
  openSheet(() => html`${sheetHead('Admitted', 'The seat is booked')}<div class="flex flex-col items-center py-2 text-center">${avatar(student.name, 64)}<div class="mt-3 text-lg font-extrabold">${student.name}</div><div class="muted">${student.slots.map((s) => `Seat #${s.seat} · ${rangeLabel(s.start, s.end)}`).join(' · ')}</div>
    ${payment ? html`<div class="chip chip-ok mt-3">${ic('check', 12)}${inr(payment.amount)} received · receipt ${payment.receiptNo}</div>` : charges.length || deposit ? '' : html`<div class="chip chip-warn mt-3">No payment yet</div>`}
    ${charges.map((c) => html`<div class="chip chip-ok mt-2">${ic('check', 12)}${inr(c.amount)} admission fee · receipt ${c.receiptNo}</div>`)}${deposit ? html`<div class="chip chip-ok mt-2">${ic('check', 12)}${inr(deposit.amount)} security deposit (refundable) · receipt ${deposit.receiptNo}</div>` : ''}</div>
    <div class="mt-4 grid gap-2"><button class="btn btn-wa btn-block" data-act="msgStudio" data-tpl="${first ? 'receipt' : 'welcome'}" data-ids="${student.id}" ${first ? `data-pid="${first.id}"` : ''}>${ic('message-circle', 16)}Send ${first ? 'receipt' : 'welcome message'} on WhatsApp</button>
      <button class="btn btn-s btn-block" data-act="openStudent" data-id="${student.id}">Open profile</button><button class="btn btn-g btn-block" data-act="admit">Admit another student</button></div>`, { size: '' });
};
inputs.admSync = (f, ev) => { if (!adm) return; sync(f, ev); if (ev.type === 'change' && (ev.target.tagName === 'SELECT' || ev.target.type === 'checkbox') ) { errors = []; refresh(); } };

/* ---------- waitlist add ---------- */
let wl = null;
const wlRender = () => html`${sheetHead('Add to waitlist', 'We will tell you when a seat fits')}<form data-form="waitAdd" class="space-y-3" novalidate>
  <div class="grid grid-cols-2 gap-3">${field('Name *', html`<input name="name" class="field" value="${wl.name || ''}" autofocus>`)}${field('Mobile *', html`<input name="phone" class="field" inputmode="tel" value="${wl.phone || ''}">`)}${field('Exam', html`<select name="exam" class="field">${options(EXAMS, wl.exam || 'UPSC')}</select>`)}${field('Language', html`<select name="lang" class="field">${options(Object.entries(LANGS), wl.lang || S.settings.defaultLang)}</select>`)}
    ${field('From', hourSelect('start', false, wl.start))}${field('To', hourSelect('end', true, wl.end))}${field('Note', html`<input name="note" class="field" value="${wl.note || ''}" placeholder="e.g. wants a quiet corner">`, '', 'col-span-2')}</div>
  <button class="btn btn-p btn-block">${ic('hourglass', 16)}Add to waitlist</button></form>`;
forms.waitAdd = (f) => {
  const d = readForm(f), s = Number(d.start), e = Number(d.end);
  if (d.name.trim().length < 2 || !phoneOk(d.phone)) { toast('Enter a name and a valid 10-digit mobile number', { type: 'bad' }); return; }
  if (!validSlot(s, e)) { toast('Choose valid hours', { type: 'bad' }); return; }
  addWaitlist({ ...d, start: s, end: e }); closeSheet(); toast(`${d.name.split(' ')[0]} added to the waitlist`);
};
register({
  admit: (d) => { const pre = {}; if (d.seat) pre.slots = [{ seat: Number(d.seat), start: Number(d.start), end: Number(d.end) }]; open(pre); },
  admAddSlot: () => { const { close: c } = cfg(), last = adm.slots[adm.slots.length - 1], s = Math.min(c - 0.5, last.end), n = { seat: '', start: s, end: Math.min(c, s + 4) }; adm.slots.push(n); autoSeat(adm, adm.slots.length - 1); refresh(); },
  admDelSlot: (d) => { adm.slots.splice(Number(d.row), 1); refresh(); },
  admPick: (d) => { const i = Number(d.row), sl = adm.slots[i]; Object.assign(sl, { seat: Number(d.seat), start: Number(d.start), end: Number(d.end) }); refresh(); },
  admMonth: (d) => { const m = adm.months, i = m.indexOf(d.ym); if (i >= 0) { if (m.length > 1) m.splice(i, 1); } else { m.push(d.ym); m.sort(); } adm.amountTouched = false; refresh(); },
  admitFromWait: (d) => { const w = S.waitlist.find((x) => x.id === d.id); if (!w) return; open({ name: w.name, phone: w.phone, exam: w.exam, lang: w.lang, notes: w.note, fromWait: w.id, slots: [{ seat: '', start: w.start, end: w.end }] }); },
  waitAdd: (d) => { const { open: o, close: c } = cfg(); wl = { start: Number(d.start) || Math.max(o, 6), end: Number(d.end) || Math.min(c, 14) }; openSheet(wlRender); },
});
