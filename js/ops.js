// ops.js - every write to the data goes through here (validated, audit-logged, undoable where it matters).
import { S, mutate, dayLog } from './store.js';
import { allocate, feeFor, paidMap, cashFlow, receiptByRef, usedRefs } from './engine.js';
import { splitDiscount } from './lib/feerules.js';
import { isCharge, kindInfo, CHARGE_MAX } from './lib/charges.js';
import { uid, todayStr, curYm, rangeLabel, ymRunsLabel, inr, toMin, nowClock, phone10, plural } from './util.js';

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

/**
 * What each month still owes at the full fee, and the discount shared over them, for a payment that comes with an advance discount.
 * The discount only applies when it settles the months in full: the cash received plus the discount must equal what all the months owe.
 * `among` names the months the discount is for (the months paid ahead; a month that is already overdue is paid at the full fee). Without it, all of them.
 */
const discountGiven = (p) => Math.round(Number(p.discount) || 0); // 0 is no discount; anything below 0 is refused by discountPlan
function discountPlan(st, months, amount, discount, among) {
  const paid = paidMap(st), owe = (ym) => Math.max(0, feeFor(st, ym) - (paid[ym] || 0)), need = months.reduce((a, ym) => a + owe(ym), 0);
  const pool = Array.isArray(among) && among.length ? [...new Set(among)].sort() : months;
  if (!pool.every((ym) => months.includes(ym))) throw new Error('A discount can only be taken off months that are being paid.');
  const needs = pool.map((ym) => ({ ym, need: owe(ym) })), poolNeed = needs.reduce((a, x) => a + x.need, 0);
  if (!(discount > 0 && discount < poolNeed)) throw new Error('The discount must be more than nothing and less than what those months owe.');
  if (amount + discount !== need) throw new Error('A discount applies only when the months are paid in full: the amount plus the discount must equal what they owe.');
  return { by: splitDiscount(needs, discount), need };
}

function pushPayment(st, p) {
  const kind = isCharge(p) ? p.kind : ''; // a one-time charge (the admission fee) pays no month and takes no discount
  const months = kind ? [] : [...new Set(p.months)].sort(), amount = Math.max(0, Math.round(p.amount)), discount = kind ? 0 : discountGiven(p);
  const plan = discount ? discountPlan(st, months, amount, discount, p.discountMonths) : null;
  const rec = {
    id: uid('pay'), date: p.date || todayStr(), amount, mode: p.mode || S.settings.defaultMode, months,
    alloc: kind ? {} : allocate(st, months, plan ? plan.need : amount), note: p.note || '', receiptNo: `SR-${String(++S.settings.receiptSeq).padStart(5, '0')}`, by: S.settings.actingAs,
  };
  if (kind) rec.kind = kind;
  if (plan) { rec.discount = discount; rec.discBy = plan.by; rec.discNote = String(p.discountNote || 'Advance payment').replace(/\s+/g, ' ').trim().slice(0, 60); }
  // what ties a receipt to the bank: the reference of the transfer, who paid as the statement names them, and where the receipt came from
  if (p.ref) rec.ref = String(p.ref);
  if (p.payer) rec.payer = String(p.payer).replace(/\s+/g, ' ').trim().slice(0, 60);
  if (p.src) rec.src = p.src;
  st.payments.unshift(rec); return rec;
}

/* ---------------- students ---------------- */
/**
 * Admit a student, with their first fee payment and, if asked, the admission fee, in ONE step (one Undo takes it all back).
 * `extras.admission` = { amount, mode, date?, note? }. The admission fee is recorded before the fee payment, so the fee receipt stays the newest.
 * Returns { student, payment, charges }: the fee receipt (or null) and the receipts of the one-time charges.
 */
export function admitStudent(d, pay = null, extras = {}) {
  const st = makeStudent(d), adm = extras && extras.admission && extras.admission.amount > 0 ? extras.admission : null; let rec = null; const charges = [];
  if (adm && !(Math.round(adm.amount) <= CHARGE_MAX)) throw new Error('That admission fee is too large. Check the zeros.'); // refused before anything is written
  mutate(() => {
    S.students.unshift(st);
    st.slots.forEach((sl) => seatLogAdd(sl.seat, st, 'Admitted', d.notes, sl));
    if (adm) charges.push(pushPayment(st, { kind: 'admission', amount: adm.amount, mode: adm.mode, date: adm.date, note: adm.note }));
    if (pay && pay.months && pay.months.length && pay.amount > 0) rec = pushPayment(st, pay);
  }, { log: { type: 'admit', text: `Admitted ${st.name} — ${st.slots.map(slotText).join(' & ')}${adm ? `, with ${inr(Math.round(adm.amount))} admission fee` : ''}`, ref: st.id } });
  return { student: st, payment: rec, charges };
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

/**
 * Change the monthly fee of many students in ONE undoable step. items: [{ sid, fee, from }], each the new fee from that month on
 * (earlier months and every receipt stay as they were). `settings` moves the default fee and the rate card in the same step, so new
 * admissions pay the new price too. Returns how many students were changed, or 0 when nothing was (an empty list, or more than FEE_CHANGE_MAX).
 * One step can cover at most FEE_CHANGE_MAX students: the journal keeps a change under about 300 KB and a bigger one could not be undone
 * (about 2,000 students fit; the limit leaves room for longer ids and a second change in the same step).
 */
export const FEE_CHANGE_MAX = 1000;
export function applyFeeChange(items, { settings = null, text = '' } = {}) {
  const todo = items.filter((i) => find(i.sid) && Number.isFinite(i.fee) && i.fee >= 0 && /^\d{4}-(0[1-9]|1[0-2])$/.test(i.from));
  if (!todo.length || todo.length > FEE_CHANGE_MAX) return 0;
  mutate(() => {
    for (const i of todo) {
      const st = find(i.sid); st.feePlan = (st.feePlan || []).filter((p) => p.from !== i.from); st.feePlan.push({ from: i.from, fee: Math.round(i.fee) });
      st.feePlan.sort((a, b) => a.from.localeCompare(b.from)); st.monthlyFee = feeFor(st, curYm());
    }
    if (settings) patchSettings(settings);
  }, { undo: `Fee change for ${plural(todo.length, 'student')}`, log: { type: 'fees', text: text || `Fees changed for ${plural(todo.length, 'student')}` } });
  return todo.length;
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
  const st = find(sid), why = reason || 'Left library', freed = st.slots.map((x) => ({ ...x }));
  mutate(() => {
    st.status = 'LEFT'; st.leftDate = date; st.leftReason = why;
    const last = st.spells[st.spells.length - 1]; const lym = date.slice(0, 7); last.to = lym < last.from ? last.from : lym;
    st.slots.forEach((sl) => seatLogAdd(sl.seat, st, 'Left library', st.leftReason, sl));
  }, { undo: `${st.name} marked left`, log: { type: 'leave', text: `${st.name} left (${why})`, ref: sid } });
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
  const used = p.ref && receiptByRef(p.ref); if (used) throw new Error(`That bank reference is already on receipt ${used.p.receiptNo} of ${used.s.name}.`); // the same transfer cannot pay twice
  const disc = discountGiven(p);
  if (disc) discountPlan(st, [...new Set(p.months)].sort(), Math.max(0, Math.round(p.amount)), disc, p.discountMonths); // refuse a wrong discount before anything is written
  mutate(() => { rec = pushPayment(st, p); },
    { undo: 'Payment', log: { type: 'pay', text: `${inr(p.amount)} from ${st.name} (${p.mode || S.settings.defaultMode}) — ${ymRunsLabel(p.months)}${disc ? `, after a ${inr(disc)} advance discount` : ''}`, ref: sid } });
  return rec;
}
/**
 * Record a one-time charge received from a student (today: the admission fee) as one undoable step. p = { kind, amount, mode, date?, note?, ref? }.
 * It is income in the month it is received and settles no month, so the student's balance does not move. Returns the receipt.
 */
export function recordCharge(sid, p) {
  const st = find(sid); if (!st) throw new Error('That student no longer exists.');
  if (!isCharge(p)) throw new Error('That kind of charge is not known.');
  const amount = Math.round(Number(p.amount)), info = kindInfo(p);
  if (!(amount > 0)) throw new Error('Enter an amount above zero.');
  if (amount > CHARGE_MAX) throw new Error('That amount is too large. Check the zeros.');
  const used = p.ref && receiptByRef(p.ref); if (used) throw new Error(`That bank reference is already on receipt ${used.p.receiptNo} of ${used.s.name}.`);
  let rec;
  mutate(() => { rec = pushPayment(st, { kind: p.kind, amount, mode: p.mode, date: p.date, note: p.note, ref: p.ref }); },
    { undo: info.undo, log: { type: 'pay', text: `${inr(amount)} ${info.label.toLowerCase()} from ${st.name} (${p.mode || S.settings.defaultMode})`, ref: sid } });
  return rec;
}
export function voidPayment(sid, pid, reason) {
  mutate(() => { const st = find(sid), p = st.payments.find((x) => x.id === pid); p.voided = true; p.voidReason = reason || ''; p.voidedAt = todayStr(); p.voidedBy = S.settings.actingAs; },
    { undo: 'Payment void', log: { type: 'void', text: `Voided receipt ${find(sid)?.payments.find((x) => x.id === pid)?.receiptNo} of ${find(sid)?.name}${reason ? ` (${reason})` : ''}`, ref: sid } });
}

/* ---------------- bank statement ---------------- */
// One undoable step holds at most this many records: the journal keeps a single change under about 300 KB, and a bigger one could not be undone.
const BATCH = 400;
const chunks = (list) => { const out = []; for (let i = 0; i < list.length; i += BATCH) out.push(list.slice(i, i + BATCH)); return out; };
/**
 * Record payments read from a statement, all in one step (one Undo takes them all back). items: [{ sid, months, amount, date, mode, ref, payer, note }].
 * A reference that is already on a receipt, or twice in the list, is skipped, so a credit can never be recorded twice. Returns the new receipts.
 */
export function recordFromStatement(items) {
  const taken = usedRefs(), made = [];
  const ok = items.filter((it) => {
    if (!find(it.sid) || !it.months || !it.months.length || !(it.amount > 0)) return false;
    if (it.ref) { if (taken.has(it.ref)) return false; taken.add(it.ref); }
    return true;
  });
  for (const part of chunks(ok)) {
    const total = part.reduce((n, it) => n + Math.round(it.amount), 0), one = part.length === 1 ? part[0] : null;
    mutate(() => { for (const it of part) made.push(pushPayment(find(it.sid), { months: it.months, amount: it.amount, date: it.date, mode: it.mode || 'UPI', note: it.note ?? 'Bank statement', ref: it.ref, payer: it.payer, src: 'stmt' })); },
      { undo: one ? 'Payment from statement' : `${part.length} payments from a statement`, log: { type: 'stmt', text: one ? `${inr(total)} from ${find(one.sid).name} (${one.mode || 'UPI'}), found in the bank statement` : `Recorded ${plural(part.length, 'payment')} worth ${inr(total)} from a bank statement`, ref: one ? one.sid : undefined } });
  }
  return made;
}
/** Tie receipts that are already in the books to the bank credits that paid them. items: [{ sid, pid, ref, payer }]. Only a live receipt without a reference, and a reference not used elsewhere. */
export function linkReceipts(items) {
  const taken = usedRefs(), pick = (it) => find(it.sid)?.payments.find((x) => x.id === it.pid);
  const ok = items.filter((it) => { const p = pick(it); if (!p || p.voided || p.ref || !it.ref || taken.has(it.ref)) return false; taken.add(it.ref); return true; });
  for (const part of chunks(ok)) {
    mutate(() => { for (const it of part) { const p = pick(it); p.ref = String(it.ref); if (it.payer) p.payer = String(it.payer).replace(/\s+/g, ' ').trim().slice(0, 60); } },
      { undo: part.length === 1 ? 'Receipt matched' : `${part.length} receipts matched`, log: { type: 'link', text: part.length === 1 ? `Receipt ${pick(part[0]).receiptNo} of ${find(part[0].sid).name} matched with its bank credit` : `Matched ${plural(part.length, 'receipt')} with their bank credits`, ref: part.length === 1 ? part[0].sid : undefined } });
  }
  return ok.length;
}
const SET_ASIDE_KEPT = 400;
/** Set credits aside as "not a fee" (interest, a refund, the owner's own deposit), so the same statement never offers them again. list: [{ key, date, amount, text }]. */
export function dismissCredits(list) {
  const seen = new Set(), ok = list.filter((c) => c.key && !S.recon.dismissed[c.key] && !seen.has(c.key) && seen.add(c.key));
  for (const part of chunks(ok)) {
    const total = part.reduce((n, c) => n + c.amount, 0);
    mutate(() => {
      const d = S.recon.dismissed;
      for (const c of part) d[c.key] = { d: c.date, a: c.amount, t: String(c.text || '').replace(/\s+/g, ' ').trim().slice(0, 80), at: todayStr() };
      const keys = Object.keys(d); if (keys.length > SET_ASIDE_KEPT) keys.sort((a, b) => d[a].d.localeCompare(d[b].d)).slice(0, keys.length - SET_ASIDE_KEPT).forEach((k) => delete d[k]);
    }, { undo: part.length === 1 ? 'Credit set aside' : `${part.length} credits set aside`, log: { type: 'dismiss', text: `Set aside ${plural(part.length, 'bank credit')} (${inr(total)}) that ${part.length === 1 ? 'is' : 'are'} not fees` } });
  }
  return ok.length;
}
/** Bring a credit that was set aside back into the statement matching. */
export function restoreCredit(key) {
  const c = S.recon.dismissed[key]; if (!c) return false;
  mutate(() => { delete S.recon.dismissed[key]; }, { undo: 'Credit brought back', log: { type: 'dismiss', text: `Brought back a bank credit of ${inr(c.a)} that had been set aside` } });
  return true;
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
const patchSettings = (patch) => { for (const [k, v] of Object.entries(patch)) { if (k === 'rateCard') S.settings.rateCard = { ...S.settings.rateCard, ...v }; else S.settings[k] = v; } };
export function saveSettings(patch, text = 'Settings updated') { mutate(() => patchSettings(patch), { log: { type: 'settings', text } }); }
export function setSeatTags(seat, tags) { mutate(() => { if (tags.length) S.seatTags[seat] = tags; else delete S.seatTags[seat]; }); }
