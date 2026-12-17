// ops.js - every write to the data goes through here (validated, audit-logged, undoable where it matters).
import { S, mutate, dayLog } from './store.js';
import { allocate, feeFor, cashFlow } from './engine.js';
import { uid, todayStr, curYm, rangeLabel, ymRunsLabel, inr, toMin, nowClock, phone10 } from './util.js';

const slotText = (sl) => `#${sl.seat} ${rangeLabel(sl.start, sl.end)}`;
const find = (sid) => S.students.find((x) => x.id === sid);

function seatLogAdd(seat, st, action, note, sl) {
  (S.seatLog[seat] ||= []).unshift({ date: todayStr(), studentId: st.id, studentName: st.name, period: sl ? rangeLabel(sl.start, sl.end) : '', action, note: note || '' });
  if (S.seatLog[seat].length > 200) S.seatLog[seat].length = 200;
}

export function makeStudent(d) {
  const joinYm = d.joinYm || curYm();
  const fee = Number(d.monthlyFee) || S.settings.defaultMonthlyFee;
  return {
    id: uid('stu'), status: 'ACTIVE', name: d.name.trim(), phone: phone10(d.phone) || d.phone.trim(), parentName: (d.parentName || '').trim(), parentPhone: phone10(d.parentPhone) || (d.parentPhone || '').trim(),
    address: (d.address || '').trim(), exam: d.exam || 'Other', lang: d.lang || S.settings.defaultLang, slots: d.slots.map((x) => ({ seat: x.seat, start: x.start, end: x.end })),
    monthlyFee: fee, feePlan: [{ from: joinYm, fee }], spells: [{ from: joinYm, to: null }], priorExtra: Number(d.priorExtra) || 0, legacy: [],
    notes: (d.notes || '').trim(), pinned: !!d.pinned, seatHistory: [], payments: [], createdAt: todayStr(), leftDate: '', leftReason: '',
  };
}

function pushPayment(st, p) {
  const months = [...new Set(p.months)].sort();
  const rec = {
    id: uid('pay'), date: p.date || todayStr(), amount: Math.max(0, Math.round(p.amount)), mode: p.mode || S.settings.defaultMode, months,
    alloc: allocate(st, months, Math.max(0, Math.round(p.amount))), note: p.note || '', receiptNo: `SR-${String(++S.settings.receiptSeq).padStart(5, '0')}`, by: S.settings.actingAs,
  };
  st.payments.unshift(rec); return rec;
}

/* ---------------- students ---------------- */
export function admitStudent(d, pay = null) {
  const st = makeStudent(d); let rec = null;
  mutate(() => {
    S.students.unshift(st);
    st.slots.forEach((sl) => seatLogAdd(sl.seat, st, 'Admitted', d.notes, sl));
    if (pay && pay.months && pay.months.length && pay.amount > 0) rec = pushPayment(st, pay);
  }, { log: { type: 'admit', text: `Admitted ${st.name} — ${st.slots.map(slotText).join(' & ')}`, ref: st.id } });
  return { student: st, payment: rec };
}

export function editProfile(sid, patch) {
  mutate(() => { const st = find(sid); if (!st) return; for (const k of ['name', 'parentName', 'address', 'exam', 'lang', 'notes']) if (k in patch) st[k] = String(patch[k] ?? '').trim(); if ('phone' in patch) st.phone = phone10(patch.phone) || patch.phone.trim(); if ('parentPhone' in patch) st.parentPhone = phone10(patch.parentPhone) || (patch.parentPhone || '').trim(); if ('pinned' in patch) st.pinned = !!patch.pinned; }, { log: { type: 'edit', text: `Edited profile of ${find(sid)?.name}`, ref: sid } });
}

export function setFee(sid, fee, fromYm = curYm()) {
  mutate(() => {
    const st = find(sid); st.feePlan = (st.feePlan || []).filter((p) => p.from !== fromYm); st.feePlan.push({ from: fromYm, fee: Math.round(fee) });
    st.feePlan.sort((a, b) => a.from.localeCompare(b.from)); st.monthlyFee = feeFor(st, curYm());
  }, { undo: 'Fee change', log: { type: 'edit', text: `Fee of ${find(sid)?.name} set to ${inr(fee)} from ${fromYm}`, ref: sid } });
}

export function addSlot(sid, slot) {
  mutate(() => { const st = find(sid); st.slots.push({ ...slot }); seatLogAdd(slot.seat, st, 'Added extra slot', '', slot); }, { log: { type: 'move', text: `${find(sid)?.name}: added slot ${slotText(slot)}`, ref: sid } });
}
export function removeSlot(sid, idx) {
  const st = find(sid); if (!st || st.slots.length <= 1) return false;
  mutate(() => { const [sl] = st.slots.splice(idx, 1); seatLogAdd(sl.seat, st, 'Slot removed', '', sl); }, { undo: 'Slot removal', log: { type: 'move', text: `${st.name}: removed a slot`, ref: sid } });
  return true;
}
export function moveSlot(sid, idx, to, reason = '', note = '') {
  mutate(() => { applyMove(find(sid), idx, to, reason, note); }, { undo: 'Seat change', log: { type: 'move', text: `${find(sid)?.name} → ${slotText(to)}`, ref: sid } });
}
function applyMove(st, idx, to, reason, note) {
  const sl = st.slots[idx], from = { ...sl }; Object.assign(sl, { seat: to.seat, start: to.start, end: to.end });
  st.seatHistory.unshift({ date: todayStr(), fromSeat: from.seat, toSeat: sl.seat, fromTime: rangeLabel(from.start, from.end), toTime: rangeLabel(sl.start, sl.end), reason: reason || 'Seat updated', note });
  if (from.seat !== sl.seat) { seatLogAdd(from.seat, st, `Moved out to #${sl.seat}`, reason, from); seatLogAdd(sl.seat, st, `Moved in from #${from.seat}`, reason, sl); }
  else seatLogAdd(sl.seat, st, 'Timing changed', reason, sl);
}
/** Apply a batch of {sid, idx, toSeat} moves from the repack planner as ONE undoable step. */
export function applyMoves(moves, reason = 'Hall repack') {
  mutate(() => { for (const m of moves) { const st = find(m.sid); if (st) applyMove(st, m.idx, { seat: m.toSeat, start: st.slots[m.idx].start, end: st.slots[m.idx].end }, reason, ''); } },
    { undo: `${moves.length} seat moves`, log: { type: 'move', text: `Repack applied: ${moves.length} move${moves.length === 1 ? '' : 's'}` } });
}

export function markLeft(sid, { date, reason }) {
  const st = find(sid); const freed = st.slots.map((x) => ({ ...x }));
  mutate(() => {
    st.status = 'LEFT'; st.leftDate = date; st.leftReason = reason || 'Left library';
    const last = st.spells[st.spells.length - 1]; const lym = date.slice(0, 7); last.to = lym < last.from ? last.from : lym;
    st.slots.forEach((sl) => seatLogAdd(sl.seat, st, 'Left library', st.leftReason, sl));
  }, { undo: `${st.name} marked left`, log: { type: 'leave', text: `${st.name} left (${st.leftReason})`, ref: sid } });
  return freed;
}
export function rejoin(sid, { slots, joinYm, fee }) {
  mutate(() => {
    const st = find(sid), last = st.spells[st.spells.length - 1];
    if (last.to && joinYm <= last.to) last.to = null; else st.spells.push({ from: joinYm, to: null });
    st.status = 'ACTIVE'; st.slots = slots.map((x) => ({ ...x })); st.leftDate = ''; st.leftReason = '';
    st.feePlan = st.feePlan.filter((p) => p.from !== joinYm); st.feePlan.push({ from: joinYm, fee: Math.round(fee) }); st.feePlan.sort((a, b) => a.from.localeCompare(b.from)); st.monthlyFee = feeFor(st, curYm());
    st.slots.forEach((sl) => seatLogAdd(sl.seat, st, 'Rejoined library', '', sl));
  }, { log: { type: 'rejoin', text: `${find(sid)?.name} rejoined`, ref: sid } });
}
export function deleteStudent(sid) {
  const st = find(sid); mutate(() => { S.students = S.students.filter((x) => x.id !== sid); }, { undo: `Deleted ${st.name}`, log: { type: 'delete', text: `Deleted ${st.name}` } });
}

/* ---------------- payments ---------------- */
export function recordPayment(sid, p) {
  let rec; const st = find(sid);
  mutate(() => { rec = pushPayment(st, p); },
    { undo: 'Payment', log: { type: 'pay', text: `${inr(p.amount)} from ${st.name} (${p.mode || S.settings.defaultMode}) — ${ymRunsLabel(p.months)}`, ref: sid } });
  return rec;
}
export function voidPayment(sid, pid, reason) {
  mutate(() => { const st = find(sid), p = st.payments.find((x) => x.id === pid); p.voided = true; p.voidReason = reason || ''; p.voidedAt = todayStr(); p.voidedBy = S.settings.actingAs; },
    { undo: 'Payment void', log: { type: 'void', text: `Voided receipt ${find(sid)?.payments.find((x) => x.id === pid)?.receiptNo} of ${find(sid)?.name}${reason ? ` (${reason})` : ''}`, ref: sid } });
}

/* ---------------- waitlist ---------------- */
export function addWaitlist(w) {
  mutate(() => { S.waitlist.unshift({ id: uid('wl'), name: w.name.trim(), phone: phone10(w.phone) || w.phone.trim(), exam: w.exam || 'Other', start: w.start, end: w.end, note: (w.note || '').trim(), lang: w.lang || S.settings.defaultLang, status: 'WAITING', createdAt: todayStr(), followUp: w.followUp || '' }); },
    { log: { type: 'wait', text: `Waitlist: ${w.name} (${rangeLabel(w.start, w.end)})` } });
}
export function setWaitStatus(id, status) { mutate(() => { const w = S.waitlist.find((x) => x.id === id); if (w) w.status = status; }); }
export function delWaitlist(id) { mutate(() => { S.waitlist = S.waitlist.filter((x) => x.id !== id); }, { undo: 'Waitlist removal' }); }

/* ---------------- calendar / operations ---------------- */
export function toggleCleaner(date) { mutate(() => { const l = dayLog(date, true); l.cleanerPresent = !l.cleanerPresent; }); }
export function toggleService(date, srv) { mutate(() => { const l = dayLog(date, true), i = l.servicesDone.indexOf(srv); if (i >= 0) l.servicesDone.splice(i, 1); else { l.servicesDone.push(srv); l.cleanerPresent = true; } }); }
export function addService(name) { mutate(() => { if (name && !S.cleanerServices.includes(name)) S.cleanerServices.push(name); }); }
export function delService(name) { mutate(() => { S.cleanerServices = S.cleanerServices.filter((x) => x !== name); }, { undo: 'Service removal' }); }
export function delCategory(name) { mutate(() => { S.expenseCategories = S.expenseCategories.filter((x) => x !== name); }, { undo: 'Category removal' }); }
export function addCategory(name) { mutate(() => { if (name && !S.expenseCategories.includes(name) && !S.cleanerServices.includes(name)) S.expenseCategories.push(name); }); }
export function addExpense(date, e) {
  mutate(() => { dayLog(date, true).expenses.push({ id: uid('exp'), service: e.service, amount: Math.round(e.amount), note: (e.note || '').trim(), mode: e.mode || 'Cash', by: S.settings.actingAs }); },
    { log: { type: 'expense', text: `Expense ${inr(e.amount)} — ${e.service}` } });
}
export function delExpense(date, id) { mutate(() => { const l = dayLog(date); if (l) l.expenses = l.expenses.filter((x) => x.id !== id); }, { undo: 'Expense removal' }); }
export function addShift(date, s) {
  let hrs = (toMin(s.outTime) - toMin(s.inTime)) / 60; if (hrs < 0) hrs += 24;
  mutate(() => { dayLog(date, true).adminLogs.push({ id: uid('adm'), name: s.name.trim(), inTime: s.inTime, outTime: s.outTime, hours: Math.round(hrs * 10) / 10, note: (s.note || '').trim() }); });
}
export function delShift(date, id) { mutate(() => { const l = dayLog(date); if (l) l.adminLogs = l.adminLogs.filter((x) => x.id !== id); }, { undo: 'Shift removal' }); }
export function addReminder(date, r) { mutate(() => { dayLog(date, true).reminders.push({ id: uid('rem'), text: r.text.trim(), done: false, actionNote: (r.actionNote || '').trim() }); }); }
export function toggleReminder(date, id) { mutate(() => { const r = dayLog(date)?.reminders.find((x) => x.id === id); if (r) r.done = !r.done; }); }
export function setReminderNote(date, id, note) { mutate(() => { const r = dayLog(date)?.reminders.find((x) => x.id === id); if (r) r.actionNote = note.trim(); }); }
export function delReminder(date, id) { mutate(() => { const l = dayLog(date); if (l) l.reminders = l.reminders.filter((x) => x.id !== id); }, { undo: 'Reminder removal' }); }

/* ---------------- attendance, day close, settings ---------------- */
export function markPresent(date, sid, on = true) {
  mutate(() => { const d = (S.attendance[date] ||= {}); if (on) d[sid] = d[sid] || nowClock(); else delete d[sid]; }, { reason: 'attendance' });
}
export function markManyPresent(date, sids) { mutate(() => { const d = (S.attendance[date] ||= {}); sids.forEach((id) => { d[id] = d[id] || nowClock(); }); }, { reason: 'attendance' }); }
export function finishRollCall(date) { mutate(() => { (S.attendance[date] ||= {})._done = true; }, { reason: 'attendance' }); }

export function closeDay(date, { counted, float, note }) {
  const cf = cashFlow(date), expected = Math.round(float + cf.cashIn - cf.cashOut);
  mutate(() => { S.dayClose[date] = { date, float, cashIn: cf.cashIn, cashOut: cf.cashOut, expected, counted, diff: counted - expected, note: note || '', by: S.settings.actingAs, at: new Date().toISOString() }; },
    { log: { type: 'close', text: `Day closed ${date}: counted ${inr(counted)} vs expected ${inr(expected)}` } });
}
export function saveSettings(patch, text = 'Settings updated') {
  mutate(() => { for (const [k, v] of Object.entries(patch)) { if (k === 'rateCard') S.settings.rateCard = { ...S.settings.rateCard, ...v }; else S.settings[k] = v; } }, { log: { type: 'settings', text } });
}
export function setSeatTags(seat, tags) { mutate(() => { if (tags.length) S.seatTags[seat] = tags; else delete S.seatTags[seat]; }); }
