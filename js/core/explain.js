// explain.js - turns a journal entry into plain-language lines for the History screen, for example
//   Monthly fee            ₹600 → ₹700                         (Asha Kulkarni)
//   Receipt SR-00003       ₹1,600 · Cash · 18 Dec 2026 · Nov 2026 – Dec 2026
// Pure: no DOM, no storage. Names are taken from the entry first (a deleted student is still in the patch that deleted
// them) and then from the current data, passed as S. Internal bookkeeping (the seat log, the receipt counter) is counted
// as "hidden" instead of listed; the History screen can still show the raw patch for anyone who wants it.
import { inr, fmtDate, ymLabel, ymRunsLabel, hourLabel, rangeLabel, plural, dstr, isUtr } from '../util.js';
import { kindLabel, heldOf } from '../lib/charges.js';

const MONEY = new Set(['amount', 'fee', 'monthlyFee', 'defaultMonthlyFee', 'admissionFee', 'depositAmount', 'monthlyCost', 'float', 'cashIn', 'cashOut', 'expected', 'counted', 'diff', 'priorExtra']);
const HOUR = new Set(['start', 'end', 'openHour', 'closeHour']);
const SWITCH = { enabled: ['off', 'on'], privacy: ['off', 'on'], demo: ['no', 'yes'], pinned: ['no', 'yes'], done: ['not done', 'done'], cleanerPresent: ['absent', 'present'], voided: ['no', 'yes'] };
const STUDENT = { name: 'Name', phone: 'Phone', parentName: 'Parent name', parentPhone: 'Parent phone', address: 'Area', exam: 'Exam', lang: 'Message language', notes: 'Notes', pinned: 'Pinned to seat', status: 'Status', slots: 'Seats and timings', monthlyFee: 'Monthly fee', feePlan: 'Fee schedule', leftDate: 'Left on', leftReason: 'Reason for leaving', priorExtra: 'Earlier balance', createdAt: 'Admitted on', legacy: 'Earlier payments' };
const PAYMENT = { amount: 'Amount', date: 'Date', mode: 'Payment mode', months: 'Months covered', note: 'Note', by: 'Received by', receiptNo: 'Receipt number', ref: 'Bank reference', payer: 'Payer in the statement', src: 'Recorded from', discount: 'Advance discount', discBy: 'Discount by month', discNote: 'Discount reason', kind: 'Kind of payment', fromDeposit: 'Made by a deposit settlement' };
const DEPOSIT = { amount: 'Amount held', date: 'Date', mode: 'Mode', note: 'Note', by: 'Recorded by', receiptNo: 'Receipt number', ref: 'Bank reference', kind: 'Kind', calc: 'Settlement figures', pids: 'Payments made' };
const WAIT = { name: 'Name', phone: 'Phone', exam: 'Exam', start: 'From', end: 'To', note: 'Note', status: 'Status', followUp: 'Follow up on', lang: 'Message language' };
const SETTING = { hallName: 'Hall name', hallLocation: 'Location', regNo: 'Registration no.', totalSeats: 'Seats', openHour: 'Opens', closeHour: 'Closes', feeDueDay: 'Fee due day', defaultMonthlyFee: 'Default fee', defaultMode: 'Usual payment mode', upiId: 'UPI ID', upiName: 'Name on the QR', waSignature: 'Message signature', defaultLang: 'Message language', actingAs: 'Acting as', theme: 'Theme', privacy: 'Privacy mode', lock: 'PIN lock', backupFreqDays: 'Backup reminder (days)', lastBackupDate: 'Last backup', churnDays: 'Ghost alert (days)', templates: 'Message templates', demo: 'Demo data', monthlyCost: 'Monthly costs (for planning)', hallPhone: 'Phone on receipts', hallAddress: 'Address on receipts', receiptNote: 'Receipt footer note', hallLogo: 'Logo on receipts', advanceDiscounts: 'Advance-payment discount', admissionFee: 'Default admission fee', depositAmount: 'Default security deposit', budgets: 'Monthly budgets' };

const idOf = (seg) => (typeof seg === 'string' && seg[0] === '#' ? seg.slice(1) : null);
const words = (k) => String(k).replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').toLowerCase();
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);
const clip = (s, n = 90) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v), isYm = (v) => /^\d{4}-\d{2}$/.test(v), isStamp = (v) => /^\d{4}-\d{2}-\d{2}T/.test(v);
export const short = (hash) => String(hash || '').slice(0, 8);
const sumPaid = (list) => (list || []).filter((p) => !p.voided).reduce((n, p) => n + (Number(p.amount) || 0), 0);

/** A value in words: 700 under "monthlyFee" is ₹700, 8 under "start" is 8:00 AM, true under "enabled" is on. */
export function value(key, v) {
  if (v === undefined || v === null) return 'none';
  if (typeof v === 'boolean') return (SWITCH[key] || ['no', 'yes'])[v ? 1 : 0];
  if (typeof v === 'number') return MONEY.has(key) ? inr(v) : HOUR.has(key) ? hourLabel(v) : String(v);
  if (typeof v === 'string') {
    if (v === '') return 'empty';
    if (key === 'hallLogo') return 'a picture'; // a picture is stored as text; the History screen should say what it is, not print it
    if (isDate(v)) return fmtDate(v);
    if (isYm(v)) return ymLabel(v);
    if (isStamp(v)) return fmtDate(dstr(new Date(v)));
    return key === 'status' ? cap(v.toLowerCase().replace(/_/g, ' ')) : clip(v);
  }
  if (Array.isArray(v)) return listText(key, v);
  if (key === 'lock') return 'on';
  if (key === 'rateCard') return `${v.enabled ? 'on' : 'off'}, ${plural((v.tiers || []).length, 'tier')}`;
  return plural(Object.keys(v).length, 'field');
}
function listText(key, v) {
  if (!v.length) return 'none';
  if (key === 'slots') return v.map((x) => `#${x.seat} ${rangeLabel(x.start, x.end)}`).join(', ');
  if (key === 'months') return ymRunsLabel(v);
  if (key === 'feePlan') return v.map((x) => `${inr(x.fee)} from ${ymLabel(x.from)}`).join(', ');
  if (key === 'spells') return v.map((x) => `${ymLabel(x.from)} – ${x.to ? ymLabel(x.to) : 'now'}`).join(', ');
  if (key === 'tiers') return v.map((x) => `up to ${x.upTo} h ${inr(x.fee)}`).join(', ');
  if (key === 'advanceDiscounts') return v.map((x) => `${x.pct}% off for ${x.months}+ months`).join(', ');
  if (v.every((x) => typeof x === 'string')) return clip(v.join(', '));
  return plural(v.length, 'item');
}

const brief = (st) => [
  (st.slots || []).map((x) => `#${x.seat} ${rangeLabel(x.start, x.end)}`).join(' & '), st.monthlyFee ? `${inr(st.monthlyFee)} a month` : '', st.exam,
  (st.payments || []).length ? `paid ${inr(sumPaid(st.payments))} (${st.payments.map((p) => p.receiptNo).join(', ')})` : '',
  heldOf(st) > 0 ? `${inr(heldOf(st))} security deposit held` : '',
].filter(Boolean).join(' · ');
/** A deposit record in words: a deposit taken, or a settlement (what was held, what paid fees, what was kept, what was handed back). */
const depText = (d) => {
  if (!d) return '';
  if (d.kind === 'out') { const c = d.calc || {}; return [`${inr(d.amount)} held`, c.applied > 0 ? `${inr(c.applied)} paid fees` : '', c.kept > 0 ? `${inr(c.kept)} kept${c.why ? ` (${clip(c.why, 40)})` : ''}` : '', c.refund > 0 ? `${inr(c.refund)} handed back${d.mode ? ` (${d.mode})` : ''}` : 'nothing handed back', fmtDate(d.date), isUtr(d.ref) ? `UTR ${d.ref}` : ''].filter(Boolean).join(' · '); }
  return [inr(d.amount), d.mode, fmtDate(d.date), isUtr(d.ref) ? `UTR ${d.ref}` : '', d.note ? `“${clip(d.note, 60)}”` : ''].filter(Boolean).join(' · ');
};
const depLabel = (d) => `${d && d.kind === 'out' ? 'Deposit settled' : 'Security deposit'} ${(d && d.receiptNo) || ''}`.trim();
const payText = (p) => [inr(p.amount), p.mode, fmtDate(p.date), kindLabel(p), (p.months || []).length ? ymRunsLabel(p.months) : '', isUtr(p.ref) ? `UTR ${p.ref}` : '', p.discount ? `after ${inr(p.discount)} advance discount` : '', p.note ? `“${clip(p.note, 60)}”` : ''].filter(Boolean).join(' · ');
const expenseText = (x) => [inr(x.amount), x.service, x.mode, x.note ? `“${clip(x.note, 60)}”` : ''].filter(Boolean).join(' · ');
const shiftText = (x) => `${x.name} · ${x.inTime} – ${x.outTime}${x.hours ? ` (${x.hours} h)` : ''}`;

/** How a change reads for its kind: added shows the new value, removed the old one, changed shows before → after. */
const put = (k, o, label, key, extra = {}) => (o.o === 'add' ? k.add(label, { ...extra, text: value(key, o.a) }) : o.o === 'del' ? k.del(label, { ...extra, text: value(key, o.b) }) : k.set(label, { ...extra, from: value(key, o.b), to: value(key, o.a) }));
const strings = (label, o, k, extra = {}) => {
  const A = Array.isArray(o.a) ? o.a : [], B = Array.isArray(o.b) ? o.b : [], gone = B.filter((x) => !A.includes(x)), fresh = A.filter((x) => !B.includes(x));
  fresh.forEach((x) => k.add(label, { ...extra, text: x })); gone.forEach((x) => k.del(label, { ...extra, text: x }));
  if (!fresh.length && !gone.length) k.set(label, { ...extra, text: 'reordered' });
};

/* ---------- one route per part of the data ---------- */
/** A whole list replaced at once (it was reordered, or its entries had no usable ids). */
const wholeList = (label, one, many, o, k) => {
  const A = Array.isArray(o.a) ? o.a : [], B = Array.isArray(o.b) ? o.b : [];
  k.set(label, { text: A.length === B.length ? 'order changed' : `${plural(B.length, one, many)} → ${plural(A.length, one, many)}` });
};
function student(o, k) {
  if (o.p.length === 1) return wholeList('Student list', 'student', 'students', o, k);
  const [, a, f, g, h] = o.p, id = idOf(a), who = k.name(id), pii = true;
  if (o.p.length === 2) {
    const s = o.a || o.b;
    if (o.o === 'add') return k.add('Student admitted', { who: s.name, pii, text: brief(s) });
    if (o.o === 'del') { const n = (s.payments || []).filter((p) => !p.voided).length; return k.del('Student deleted', { who: s.name, pii, text: n ? `removed together with ${plural(n, 'receipt')} worth ${inr(sumPaid(s.payments))}` : 'no payments were recorded' }); }
    return k.set('Student record', { who: s.name, pii, text: 'replaced as a whole' });
  }
  if (f === 'seatHistory' || f === 'spells') return k.hide();
  if (f === 'deposits') {
    if (o.p.length === 3) { // the first deposit makes the list itself appear
      const list = Array.isArray(o.a) ? o.a : Array.isArray(o.b) ? o.b : null;
      if (!list) return k.set('Security deposits', { who, pii, text: 'replaced as a whole' });
      if (!list.length) return k.hide();
      return list.forEach((d) => (o.o === 'del' ? k.del(`${depLabel(d)} removed`, { who, pii, text: depText(d) }) : k.add(depLabel(d), { who, pii, text: depText(d) })));
    }
    const did = idOf(g), d = k.deposit(id, did);
    if (o.p.length === 4) return o.o === 'add' ? k.add(depLabel(d), { who, pii, text: depText(o.a) }) : o.o === 'del' ? k.del(`${depLabel(d)} removed`, { who, pii, text: depText(o.b) }) : k.set(depLabel(d), { who, pii, text: 'replaced as a whole' });
    if (h === 'calc' || h === 'pids') return k.hide();
    if (/^void/.test(h)) { // voided, voidReason, voidedAt, voidedBy are one event
      const ops = [o, ...k.take((x) => x.p[0] === 'students' && x.p[1] === a && x.p[2] === 'deposits' && x.p[3] === g && /^void/.test(x.p[4]))], get = (n) => ops.find((x) => x.p[4] === n);
      const v = get('voided'), what = d && d.kind === 'out' ? 'Settlement' : 'Deposit', no = d?.receiptNo || 'record';
      if (v && (v.o === 'del' || v.a === false)) return k.add(`${what} ${no} valid again`, { who, pii, text: 'the cancellation was reversed' });
      if (v) return k.del(`${what} ${no} cancelled`, { who, pii, text: [get('voidReason')?.a ? `reason: ${get('voidReason').a}` : '', get('voidedBy')?.a ? `by ${get('voidedBy').a}` : '', get('voidedAt')?.a ? fmtDate(get('voidedAt').a) : ''].filter(Boolean).join(' · ') || 'cancelled' });
      return ops.forEach((x) => put(k, x, `${depLabel(d)} · ${words(x.p[4])}`, x.p[4], { who, pii }));
    }
    return put(k, o, `${depLabel(d)} · ${DEPOSIT[h] || words(h)}`, h, { who, pii });
  }
  if (f === 'payments' && o.p.length >= 4) {
    const pid = idOf(g), p = k.payment(id, pid), no = p?.receiptNo || 'receipt';
    if (o.p.length === 4) return o.o === 'add' ? k.add(`Receipt ${no}`, { who, pii, text: payText(o.a) }) : o.o === 'del' ? k.del(`Receipt ${no} removed`, { who, pii, text: payText(o.b) }) : k.set(`Receipt ${no}`, { who, pii, text: 'replaced as a whole' });
    if (h === 'alloc' || h === 'discBy') return k.hide();
    if (/^void/.test(h)) { // voided, voidReason, voidedAt, voidedBy are one event
      const ops = [o, ...k.take((x) => x.p[0] === 'students' && x.p[1] === a && x.p[2] === 'payments' && x.p[3] === g && /^void/.test(x.p[4]))], get = (n) => ops.find((x) => x.p[4] === n);
      const v = get('voided');
      if (v && (v.o === 'del' || v.a === false)) return k.add(`Receipt ${no} valid again`, { who, pii, text: 'the void was reversed' });
      if (v) return k.del(`Receipt ${no} voided`, { who, pii, text: [get('voidReason')?.a ? `reason: ${get('voidReason').a}` : '', get('voidedBy')?.a ? `by ${get('voidedBy').a}` : '', get('voidedAt')?.a ? fmtDate(get('voidedAt').a) : ''].filter(Boolean).join(' · ') || 'cancelled' });
      return ops.forEach((x) => put(k, x, `Receipt ${no} · ${words(x.p[4])}`, x.p[4], { who, pii }));
    }
    return put(k, o, `Receipt ${no} · ${PAYMENT[h] || words(h)}`, h, { who, pii });
  }
  return put(k, o, STUDENT[f] || cap(words(f)), f, { who, pii });
}
function waitlist(o, k) {
  if (o.p.length === 1) return wholeList('Waitlist', 'entry', 'entries', o, k);
  const [, a, f] = o.p, w = o.p.length === 2 ? o.a || o.b : k.waiting(idOf(a)), extra = { who: w?.name, pii: true };
  if (o.p.length === 2) {
    const text = [w.exam, w.start !== undefined ? rangeLabel(w.start, w.end) : '', o.o === 'add' ? w.note : ''].filter(Boolean).join(' · ');
    return o.o === 'add' ? k.add('Added to waitlist', { ...extra, text }) : o.o === 'del' ? k.del('Removed from waitlist', { ...extra, text }) : k.set('Waitlist entry', { ...extra, text: 'replaced as a whole' });
  }
  return put(k, o, WAIT[f] || cap(words(f)), f, extra);
}
function dayLog(o, k) {
  const [, date, sec, a, f] = o.p, extra = { who: fmtDate(date) }, whole = o.p.length === 4;
  if (o.p.length === 2) { // a whole day's log appears or goes away
    const l = o.a || o.b, add = o.o !== 'del', verb = add ? k.add : k.del, before = k.count();
    (l.expenses || []).forEach((x) => verb(add ? 'Expense' : 'Expense removed', { ...extra, text: expenseText(x) }));
    (l.adminLogs || []).forEach((x) => verb(add ? 'Shift added' : 'Shift removed', { ...extra, text: shiftText(x) }));
    (l.reminders || []).forEach((x) => verb(add ? 'Reminder added' : 'Reminder removed', { ...extra, text: x.text }));
    (l.servicesDone || []).forEach((x) => verb(add ? 'Cleaning done' : 'Cleaning unmarked', { ...extra, text: x }));
    if (l.cleanerPresent) verb(add ? 'Cleaner present' : 'Cleaner present removed', extra);
    if (k.count() === before) verb(add ? 'Daily log started' : 'Daily log removed', extra);
    return;
  }
  if (sec === 'cleanerPresent') return put(k, o, 'Cleaner', sec, extra);
  if (sec === 'servicesDone') {
    const A = Array.isArray(o.a) ? o.a : [], B = Array.isArray(o.b) ? o.b : [];
    A.filter((x) => !B.includes(x)).forEach((x) => k.add('Cleaning done', { ...extra, text: x }));
    B.filter((x) => !A.includes(x)).forEach((x) => k.del('Cleaning unmarked', { ...extra, text: x }));
    return;
  }
  const item = whole ? o.a || o.b : k.item(date, sec, idOf(a));
  if (sec === 'expenses') return whole ? (o.o === 'add' ? k.add('Expense', { ...extra, text: expenseText(item) }) : k.del('Expense removed', { ...extra, text: expenseText(item) })) : put(k, o, `Expense${item ? ` (${item.service})` : ''} · ${words(f)}`, f, extra);
  if (sec === 'adminLogs') return whole ? (o.o === 'add' ? k.add('Shift added', { ...extra, text: shiftText(item) }) : k.del('Shift removed', { ...extra, text: shiftText(item) })) : put(k, o, `Shift${item ? ` (${item.name})` : ''} · ${words(f)}`, f, extra);
  if (sec === 'reminders') {
    if (whole) return o.o === 'add' ? k.add('Reminder added', { ...extra, text: item.text }) : k.del('Reminder removed', { ...extra, text: item.text });
    return put(k, o, `Reminder “${clip(item?.text || 'a reminder', 40)}”${f === 'done' ? '' : ` · ${words(f)}`}`, f, extra);
  }
  return put(k, o, cap(words(o.p.slice(2).join(' '))), f || sec, extra);
}
function dayClose(o, k) {
  const d = o.a || o.b, extra = { who: fmtDate(o.p[1]) };
  if (o.p.length !== 2) return put(k, o, `Day close · ${words(o.p[2])}`, o.p[2], extra);
  const gap = d.diff === 0 ? 'matches' : d.diff < 0 ? `short by ${inr(-d.diff)}` : `extra ${inr(d.diff)}`;
  const text = `expected ${inr(d.expected)} · counted ${inr(d.counted)} · ${gap}${d.note ? ` · “${clip(d.note, 60)}”` : ''}`;
  return o.o === 'del' ? k.del('Day close removed', { ...extra, text }) : k.add(o.o === 'add' ? 'Day closed' : 'Day close corrected', { ...extra, text });
}
/** Credits set aside from statement matching: recon.dismissed[key] = { d: date, a: amount, t: words of the line, at: when }. */
function recon(o, k) {
  if (o.p[1] === 'dismissed' && o.p.length === 3) {
    const c = o.a || o.b, text = [inr(c.a), fmtDate(c.d), c.t ? `“${clip(c.t, 60)}”` : ''].filter(Boolean).join(' · ');
    return k.set(o.o === 'del' ? 'Bank credit brought back' : 'Bank credit set aside (not a fee)', { text });
  }
  return k.set('Statement matching', { text: 'changed' });
}
function setting(o, k) {
  const [, f, g] = o.p;
  if (f === 'admins') return strings('Team member', o, k);
  if (f === 'lock') return k.set('PIN lock', { from: o.b ? 'on' : 'off', to: o.a ? 'on' : 'off', ...(o.a && o.b ? { text: 'PIN or settings changed' } : {}) });
  if (f === 'budgets') return g ? put(k, o, `Monthly budget: ${g}`, 'amount', {}) : k.set('Monthly budgets', { text: 'replaced as a whole' });
  if (f === 'rateCard' && g) return put(k, o, g === 'enabled' ? 'Rate card' : 'Rate card tiers', g, {});
  return put(k, o, SETTING[f] || cap(words(f)), f, {});
}

function route(o, k) {
  const top = o.p[0];
  if (top === 'seatLog' || (top === 'settings' && o.p[1] === 'receiptSeq')) return k.hide();
  if (top === 'students') return student(o, k);
  if (top === 'waitlist') return waitlist(o, k);
  if (top === 'calendarLogs') return dayLog(o, k);
  if (top === 'dayClose') return dayClose(o, k);
  if (top === 'seatTags') return put(k, o, `Tags of seat #${o.p[1]}`, 'tags', {});
  if (top === 'expenseCategories') return strings('Expense category', o, k);
  if (top === 'cleanerServices') return strings('Cleaning service', o, k);
  if (top === 'settings') return setting(o, k);
  if (top === 'recon') return recon(o, k);
  if (top === 'schema') return k.set('Data format', { from: `version ${o.b}`, to: `version ${o.a}` });
  return put(k, o, o.p.map((s, i) => (idOf(s) ? `…${idOf(s).slice(-4)}` : i === 0 ? cap(words(s)) : words(s))).join(' › '), o.p[o.p.length - 1], {});
}

/** Entries that carry no patch (checkpoints, replaced data, audit-only notes) are described by what they hold. */
function summary(e) {
  const out = [];
  if (e.stats) out.push({ kind: 'note', text: `${plural(e.stats.students, 'student')} and ${plural(e.stats.payments, 'receipt')} at this point.` });
  if (e.kind === 'restore') {
    out.push({ kind: 'note', text: 'All the data was replaced in one step, so the individual changes are not listed. The fingerprints below show what it was before and what it became.' });
    if (e.bh) out.push({ kind: 'note', label: 'Data before', text: short(e.bh), mono: true });
    if (e.st) out.push({ kind: 'note', label: 'Data after', text: short(e.st), mono: true });
  } else if (e.kind === 'checkpoint') {
    out.push({ kind: 'note', text: 'A fingerprint of all the data, so history can be checked quickly from here.' });
    if (e.st) out.push({ kind: 'note', label: 'Data fingerprint', text: short(e.st), mono: true });
  } else out.push({ kind: 'note', text: 'Only a note for the audit trail was written; no stored data changed.' });
  return out;
}

/**
 * Plain-language lines for an entry: { lines, hidden }.
 * A line is { kind: 'add' | 'del' | 'set' | 'note', label, who?, pii?, text?, from?, to? }; hidden counts bookkeeping changes left out.
 * ctx.S is the current data (for names the entry itself does not carry); ctx.strict rethrows instead of falling back.
 */
export function explain(e, { S = {}, strict = false } = {}) {
  if (!e.ch) return { lines: summary(e), hidden: 0 };
  const lines = [], seen = new Set(); let hidden = 0;
  const find = (list, id) => (list || []).find((x) => x && x.id === id), put1 = (kind) => (label, o = {}) => { lines.push({ kind, label, ...o }); };
  const k = {
    add: put1('add'), del: put1('del'), set: put1('set'), hide: () => { hidden++; }, count: () => lines.length,
    take: (test) => e.ch.filter((x) => !seen.has(x) && test(x)).map((x) => { seen.add(x); return x; }),
    name(id) {
      for (const o of e.ch) if (o.p[0] === 'students' && idOf(o.p[1]) === id) { if (o.p.length === 2) { const v = o.a || o.b; if (v && v.name) return v.name; } else if (o.p[2] === 'name' && o.a) return o.a; }
      return find(S.students, id)?.name || 'a student';
    },
    payment(sid, pid) {
      for (const o of e.ch) if (o.p[0] === 'students' && idOf(o.p[1]) === sid) { if (o.p.length === 4 && idOf(o.p[3]) === pid) return o.a || o.b; if (o.p.length === 2) { const p = find((o.a || o.b)?.payments, pid); if (p) return p; } }
      return find(find(S.students, sid)?.payments, pid) || null;
    },
    deposit(sid, did) { // a deposit record by id: from this entry's own changes, else from the current data
      const arr = (v) => (Array.isArray(v) ? v : []);
      for (const o of e.ch) if (o.p[0] === 'students' && idOf(o.p[1]) === sid) {
        if (o.p.length === 4 && o.p[2] === 'deposits' && idOf(o.p[3]) === did) return o.a || o.b;
        if (o.p.length === 3 && o.p[2] === 'deposits') { const d = find(arr(o.a).length ? arr(o.a) : arr(o.b), did); if (d) return d; }
        if (o.p.length === 2) { const d = find(arr((o.a || o.b)?.deposits), did); if (d) return d; }
      }
      return find(arr(find(S.students, sid)?.deposits), did) || null;
    },
    waiting: (id) => find(S.waitlist, id) || null,
    item: (date, sec, id) => find(S.calendarLogs?.[date]?.[sec], id) || null,
  };
  for (const o of e.ch) {
    if (seen.has(o)) continue; seen.add(o);
    try { route(o, k); } catch (err) { if (strict) throw err; k.set(cap(words(o.p.join(' › '))), { text: 'changed' }); }
  }
  return { lines, hidden };
}

/* ---------- what an entry is about: icon and filter groups for the History screen ---------- */
const OPS = {
  pay: ['indian-rupee', 'money'], fees: ['coins', 'money'], stmt: ['landmark', 'money'], link: ['link-2', 'money'], dismiss: ['circle-slash', 'money'], void: ['ban', 'money'], expense: ['receipt', 'money'], close: ['calculator', 'money'],
  admit: ['user-plus', 'students'], edit: ['pencil', 'students'], move: ['arrow-right-left', 'students'], leave: ['door-open', 'students'], rejoin: ['rotate-ccw', 'students'], delete: ['trash-2', 'students'], wait: ['clipboard-list', 'students'],
  settings: ['settings', 'hall'], seat: ['armchair', 'hall'], daylog: ['calendar-days', 'hall'], cleaning: ['brush-cleaning', 'hall'], shift: ['clock', 'hall'], reminder: ['bell', 'hall'],
  undo: ['undo-2', 'undo'], redo: ['redo-2', 'undo'],
  demo: ['sparkles', 'system'], restore: ['database', 'system'], erase: ['eraser', 'system'], snapshot: ['history', 'system'], migrate: ['refresh-cw', 'system'], start: ['flag', 'system'], checkpoint: ['fingerprint', 'system'],
};
const moneyOp = (o) => {
  const [top, a, f] = o.p;
  if (top === 'dayClose' || top === 'recon') return true;
  if (top === 'students') return (o.p.length === 2 && !!((o.a || o.b)?.payments?.length || (o.a || o.b)?.deposits?.length)) || f === 'payments' || f === 'deposits' || f === 'monthlyFee' || f === 'feePlan';
  if (top === 'calendarLogs') return a !== undefined && (f === 'expenses' || (o.p.length === 2 && !!(o.a || o.b)?.expenses?.length));
  return top === 'settings' && (f === 'defaultMonthlyFee' || f === 'rateCard');
};
export const GROUPS = [['all', 'All'], ['money', 'Money'], ['students', 'Students'], ['hall', 'Hall'], ['undo', 'Undo']];
/** { icon, groups }: the icon for the entry and which filter chips it belongs under (an undone payment is both Undo and Money). */
export function classify(e) {
  const [icon, group] = OPS[e.op] || (e.kind === 'checkpoint' ? OPS.checkpoint : e.kind === 'restore' ? OPS.restore : ['history', 'hall']), groups = new Set([group]);
  if (e.kind === 'undo' || e.kind === 'redo') groups.add('undo');
  if (e.ch && e.ch.some(moneyOp)) groups.add('money');
  return { icon, groups: [...groups] };
}
/** Does this entry touch the student? Used for the per-student history. */
export const touches = (e, studentId) => e.ref === studentId || (!!e.ch && e.ch.some((o) => o.p[0] === 'students' && idOf(o.p[1]) === studentId));
