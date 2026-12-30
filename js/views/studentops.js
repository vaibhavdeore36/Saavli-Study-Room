// studentops.js - everything you can do to one student: edit, change fee, change/add/remove a slot, mark left, rejoin, delete.
import { html, curYm, ymAdd, ymRange, ymLabelFull, rangeLabel, phoneOk, phone10, todayStr, inr, plural } from '../util.js';
import { S, EXAMS, LANGS } from '../store.js';
import { studentById, feeSummary, conflictFor, validSlot, findSeats, suggestFee, cfg, studentHours } from '../engine.js';
import { editProfile, setFee, moveSlot, addSlot, removeSlot, markLeft, rejoin, deleteStudent } from '../ops.js';
import { ic, register, actions, forms, inputs, openSheet, closeSheet, sheetHead, field, options, hourSelect, seatSelect, toast, toastUndo, confirmBox, readForm, avatar } from '../ui.js';
import { seatOptions } from './finder.js';
import { heldOf } from '../lib/charges.js';

const LEAVE_REASONS = ['Exam over', 'Selected / got a job', 'Moved to another city', 'Joined coaching', 'Fee issue', 'Not regular', 'Other'];

/* ---------- edit profile ---------- */
register({
  stuEdit: (d) => { const s = studentById(d.id) || S.students.find((x) => x.id === d.id); if (!s) return;
    openSheet(() => html`${sheetHead('Edit profile', s.name)}<form data-form="stuEdit" class="space-y-3" novalidate><input type="hidden" name="id" value="${s.id}">
      <div class="grid grid-cols-2 gap-3">${field('Full name', html`<input name="name" class="field" value="${s.name}">`, '', 'col-span-2')}${field('Mobile', html`<input name="phone" class="field" inputmode="tel" value="${s.phone}">`)}${field('Exam', html`<select name="exam" class="field">${options(EXAMS, s.exam)}</select>`)}
        ${field('Parent name', html`<input name="parentName" class="field" value="${s.parentName}">`)}${field('Parent mobile', html`<input name="parentPhone" class="field" inputmode="tel" value="${s.parentPhone}">`)}
        ${field('Message language', html`<select name="lang" class="field">${options(Object.entries(LANGS), s.lang)}</select>`)}${field('Area', html`<input name="address" class="field" value="${s.address}">`)}${field('Notes', html`<textarea name="notes" class="field" rows="2">${s.notes}</textarea>`, '', 'col-span-2')}</div>
      <label class="flex items-center gap-2 text-[13px] font-semibold"><input type="checkbox" name="pinned" ${s.pinned ? 'checked' : ''} class="h-4 w-4 accent-[rgb(var(--acc))]"> Pin to seat (repack never moves them)</label>
      <button class="btn btn-p btn-block">Save changes</button></form>`, { push: true });
  },
});
forms.stuEdit = (f) => {
  const d = readForm(f), other = S.students.find((x) => x.id !== d.id && phone10(x.phone) === phone10(d.phone));
  if (d.name.trim().length < 2) return toast('Enter a name', { type: 'bad' });
  if (!phoneOk(d.phone)) return toast('Enter a valid 10-digit mobile number', { type: 'bad' });
  if (other) return toast(`${other.name} already uses this number`, { type: 'bad' });
  editProfile(d.id, { ...d, pinned: !!d.pinned }); actionsBack(); toast('Profile saved');
};
const actionsBack = () => actions.sheetBack();

/* ---------- change fee ---------- */
register({
  stuFee: (d) => { const s = studentById(d.id); if (!s) return; const f = feeSummary(s), next = f.curMonth && f.curMonth.bal === 0 ? ymAdd(curYm(), 1) : curYm();
    openSheet(() => html`${sheetHead('Change monthly fee', s.name)}<form data-form="stuFee" class="space-y-3"><input type="hidden" name="id" value="${s.id}">
      ${field('New fee per month (₹)', html`<input name="fee" class="field" inputmode="numeric" value="${f.fee}" autofocus>`, `Rate card suggests ${inr(suggestFee(studentHours(s)))} for ${studentHours(s)} hours a day`)}
      ${field('Applies from', html`<select name="from" class="field">${ymRange(ymAdd(curYm(), -3), ymAdd(curYm(), 6)).map((m) => html`<option value="${m}" ${m === next ? 'selected' : ''}>${ymLabelFull(m)}</option>`)}</select>`, 'Earlier months keep the fee they were charged. Pick a past month only to correct a mistake.')}
      <button class="btn btn-p btn-block">Save fee</button></form>`, { push: true });
  },
});
forms.stuFee = (f) => { const d = readForm(f), fee = Math.round(Number(d.fee)); if (!(fee > 0)) return toast('Enter a fee above zero', { type: 'bad' }); setFee(d.id, fee, d.from); actionsBack(); toast(`Fee set to ${inr(fee)} from ${ymLabelFull(d.from)}`); };

/* ---------- slot editor (change / add / rejoin) ---------- */
let se = null;
const seConflict = () => { if (!se.seat) return null; return conflictFor(Number(se.seat), se.start, se.end, se.kind === 'move' ? { sid: se.sid, idx: se.idx } : null); };
function seRender() {
  const s = studentById(se.sid) || S.students.find((x) => x.id === se.sid), c = seConflict();
  const title = se.kind === 'move' ? 'Change seat or timing' : se.kind === 'add' ? 'Add a time slot' : 'Rejoin library';
  return html`${sheetHead(title, s.name)}<form data-form="slotSave" data-input="slotSync" data-change="slotSync" class="space-y-3" novalidate>
    <div class="grid grid-cols-3 gap-2">${field('From', hourSelect('start', false, se.start))}${field('To', hourSelect('end', true, se.end))}${field('Seat', seatSelect('seat', se.seat))}</div>
    ${c ? html`<div class="text-xs font-semibold text-bad-fg">${ic('triangle-alert', 12)} Seat #${se.seat} clashes with ${c.sid === se.sid ? 'their other slot' : c.s.name} (${rangeLabel(c.start, c.end)})</div>` : se.seat ? html`<div class="text-xs font-semibold text-ok-fg">${ic('check', 12)} Seat #${se.seat} is free for ${rangeLabel(se.start, se.end)}</div>` : ''}
    <details ${se.kind === 'rejoin' ? 'open' : ''}><summary class="cursor-pointer text-xs font-semibold text-acc-fg">See best-fit seats</summary><div class="mt-2">${seatOptions(se.start, se.end, { ignore: se.sid, act: 'slotPick', limit: 4 })}</div></details>
    ${se.kind === 'move' ? html`<div class="grid grid-cols-2 gap-3">${field('Reason', html`<select name="reason" class="field">${options(['Student request', 'Better fit', 'Noise / distraction', 'Timing change', 'Repack', 'Other'], se.reason)}</select>`)}${field('Note', html`<input name="note" class="field" value="${se.note || ''}">`)}</div>` : ''}
    ${se.kind === 'rejoin' ? html`<div class="grid grid-cols-2 gap-3">${field('Rejoining in', html`<select name="joinYm" class="field">${ymRange(ymAdd(curYm(), -2), ymAdd(curYm(), 1)).map((m) => html`<option value="${m}" ${m === se.joinYm ? 'selected' : ''}>${ymLabelFull(m)}</option>`)}</select>`)}${field('Monthly fee (₹)', html`<input name="fee" class="field" inputmode="numeric" value="${se.fee}">`)}</div>` : ''}
    <button class="btn btn-p btn-block">${se.kind === 'rejoin' ? 'Rejoin and book seat' : 'Save'}</button></form>`;
}
const seOpen = (o) => { se = { reason: 'Student request', note: '', joinYm: curYm(), fee: '', ...o }; if (!se.seat) { const b = findSeats(se.start, se.end, { ignore: se.sid })[0]; se.seat = b ? b.seat : ''; } openSheet(seRender, { push: true }); };
inputs.slotSync = (f, ev) => {
  if (!se) return; const d = readForm(f), n = ev.target.name;
  if (n === 'start' || n === 'end') { se.start = Number(d.start); se.end = Number(d.end); if (se.end <= se.start) se.end = Math.min(cfg().close, se.start + 0.5); if (conflictFor(Number(se.seat), se.start, se.end, se.kind === 'move' ? { sid: se.sid, idx: se.idx } : null) || !se.seat) { const b = findSeats(se.start, se.end, { ignore: se.sid })[0]; se.seat = b ? b.seat : ''; } }
  else if (n === 'seat') se.seat = Number(d.seat);
  ['reason', 'note', 'joinYm', 'fee'].forEach((k) => { if (k in d) se[k] = d[k]; });
  if (ev.type === 'change' && ev.target.tagName === 'SELECT') openSheet(seRender, { push: true });
};
register({
  slotMove: (d) => { const s = studentById(d.id), sl = s.slots[Number(d.idx)]; seOpen({ kind: 'move', sid: s.id, idx: Number(d.idx), seat: sl.seat, start: sl.start, end: sl.end }); },
  slotAdd: (d) => { const s = studentById(d.id), { close } = cfg(), last = s.slots[s.slots.length - 1], st = Math.min(close - 1, last.end); seOpen({ kind: 'add', sid: s.id, seat: '', start: st, end: Math.min(close, st + 3) }); },
  stuRejoin: (d) => { const s = S.students.find((x) => x.id === d.id), sl = s.slots[0] || { start: 6, end: 14 }; seOpen({ kind: 'rejoin', sid: s.id, seat: '', start: sl.start, end: sl.end, fee: s.monthlyFee || suggestFee(sl.end - sl.start) }); },
  slotPick: (d) => { se.seat = Number(d.seat); se.start = Number(d.start); se.end = Number(d.end); openSheet(seRender, { push: true }); },
  slotDel: async (d) => { const s = studentById(d.id); if (await confirmBox({ title: 'Remove this time slot?', text: `${s.name} keeps their other slot${s.slots.length > 2 ? 's' : ''}. The hours become free for others.`, ok: 'Remove', danger: true })) { if (removeSlot(d.id, Number(d.idx))) toastUndo('Slot removed'); } },
});
forms.slotSave = () => {
  const s = studentById(se.sid) || S.students.find((x) => x.id === se.sid);
  if (!se.seat || !validSlot(se.start, se.end)) return toast('Choose a seat and valid hours', { type: 'bad' });
  if (seConflict()) return toast('That seat is already booked at that time', { type: 'bad' });
  const to = { seat: Number(se.seat), start: se.start, end: se.end };
  if (se.kind === 'move') { moveSlot(se.sid, se.idx, to, se.reason, se.note); toastUndo(`${s.name} moved to seat #${to.seat}`); }
  else if (se.kind === 'add') { addSlot(se.sid, to); toast('Slot added'); }
  else { const fee = Math.round(Number(se.fee)); if (!(fee > 0)) return toast('Enter a monthly fee', { type: 'bad' }); rejoin(se.sid, { slots: [to], joinYm: se.joinYm, fee }); toast(`${s.name} rejoined`); }
  se = null; actionsBack();
};

/* ---------- mark left ---------- */
register({
  stuLeave: (d) => { const s = studentById(d.id), held = heldOf(s);
    openSheet(() => html`${sheetHead('Mark as left', s.name)}<form data-form="stuLeave" class="space-y-3"><input type="hidden" name="id" value="${s.id}">
      <div class="grid grid-cols-2 gap-3">${field('Last day', html`<input type="date" name="date" class="field" value="${todayStr()}" max="${todayStr()}">`)}${field('Reason', html`<select name="reason" class="field">${options(LEAVE_REASONS, 'Exam over')}</select>`)}</div>
      <p class="muted">Their seat hours become free immediately. Pending fees stay on record. You can undo this right after.</p>
      ${held > 0 ? html`<p class="rounded-xl border border-info-bd bg-info-bg p-3 text-xs font-semibold text-info-fg">${ic('piggy-bank', 13, 'inline')} ${s.name.split(' ')[0]} has a security deposit of ${inr(held)}. You will be asked next whether to settle it: some can pay unpaid fees and the rest is handed back.</p>` : ''}<button class="btn btn-warn btn-block">Mark as left</button></form>`, { push: true });
  },
});
forms.stuLeave = async (f) => {
  const d = readForm(f), s = studentById(d.id), freed = markLeft(d.id, { date: d.date || todayStr(), reason: d.reason });
  const hits = S.waitlist.filter((w) => w.status === 'WAITING' && freed.some((sl) => w.start >= sl.start && w.end <= sl.end));
  closeSheet(); toastUndo(`${s.name} marked as left`);
  const held = heldOf(s); // a deposit left in the till is easy to forget: ask while the student is still in mind (the waitlist offer is also on Today)
  if (held > 0 && await confirmBox({ title: 'Settle the security deposit now?', text: `${s.name} left with ${inr(held)} held as a deposit. You can use it for unpaid fees and hand back the rest, now or later from their profile.`, ok: 'Settle now', cancel: 'Later' })) return actions.depSettle({ id: s.id });
  if (hits.length) setTimeout(() => openSheet(() => html`${sheetHead('A waitlisted student fits', 'The freed seat matches someone waiting')}<div class="space-y-2">${hits.map((w) => html`<div class="row flex items-center gap-3">${avatar(w.name, 36)}<div class="min-w-0 flex-1"><div class="text-[13px] font-bold">${w.name}</div><div class="muted">${rangeLabel(w.start, w.end)}</div></div><button class="btn btn-p btn-sm" data-act="admitFromWait" data-id="${w.id}">Admit</button></div>`)}</div>`), 450);
};
register({
  stuDelete: async (d) => { const s = S.students.find((x) => x.id === d.id); if (!s) return;
    if (heldOf(s) > 0) return toast(`${s.name} still has a security deposit of ${inr(heldOf(s))} to settle. Settle it (or cancel it) before deleting the record.`, { type: 'warn', ms: 6000 });
    if (await confirmBox({ title: `Delete ${s.name}?`, text: `This removes the record and ${plural(s.payments.length, 'payment')} from your books. If they simply left, use "Mark as left" instead so history is kept.`, ok: 'Delete', danger: true })) { deleteStudent(d.id); closeSheet(); toastUndo(`${s.name} deleted`); } },
});
