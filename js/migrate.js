// migrate.js - turns a V3 (single-file build) backup into the current schema, and validates any backup.
import { SCHEMA, emptyState, normalize } from './store.js';
import { inspect, describeFormat } from './core/migrations.js';
import { uid, ymAdd, ymIdx, ymFromIdx, pad, todayStr, sum } from './util.js';

const ym = (y, m) => `${y}-${pad(m)}`;

function expand(tx) {
  if (!tx.year || !tx.month) return [];
  const a = ym(tx.year, tx.month);
  if (!tx.toYear || !tx.toMonth) return [a];
  const out = []; for (let i = ymIdx(a); i <= ymIdx(ym(tx.toYear, tx.toMonth)); i++) out.push(ymFromIdx(i));
  return out;
}

function convertStudent(v) {
  const slots = (Array.isArray(v.slots) && v.slots.length ? v.slots : [{ seat: v.seat, start: v.start, end: v.end }])
    .map((x) => ({ seat: Number(x.seat), start: Number(x.start), end: Number(x.end) })).filter((x) => x.seat && x.end > x.start);
  const left = v.status === 'LEFT';
  const curFrom = ym(v.joinYear || new Date().getFullYear(), v.joinMonth || 1);
  const spells = []; const legacy = [];
  for (const mh of v.membershipHistory || []) {
    if (mh.fromYear && mh.fromMonth && mh.toYear && mh.toMonth) {
      let to = ym(mh.toYear, mh.toMonth); const from = ym(mh.fromYear, mh.fromMonth);
      if (to >= curFrom) to = ymAdd(curFrom, -1);
      if (to >= from) spells.push({ from, to });
    } else legacy.push({ label: `${mh.fromLabel || ''} – ${mh.toLabel || ''}`, months: mh.monthsCount || 0, seat: mh.seat, timing: mh.timing, reason: mh.reason || '' });
  }
  spells.sort((a, b) => a.from.localeCompare(b.from));
  const leftYm = left ? (v.leftDate ? v.leftDate.slice(0, 7) : ymAdd(curFrom, Math.max(0, (v.lastSpellMonths || 1) - 1))) : null;
  spells.push({ from: curFrom, to: left ? (leftYm < curFrom ? curFrom : leftYm) : null });
  const pastSum = sum(spells.slice(0, -1), (sp) => ymIdx(sp.to) - ymIdx(sp.from) + 1);
  const priorExtra = Math.max(0, (v.previousMonths || 0) - pastSum - sum(legacy, (l) => l.months));
  const fee = Number(v.monthlyFee) || 600;
  const payments = [];
  for (const tx of v.feeHistory || []) {
    if (!(tx.monthsDelta > 0)) continue;                     // V3 "ARREARS" rows were informational only
    const months = expand(tx); if (!months.length) continue;
    const amount = Number(tx.amount) || 0, alloc = {}; let left_ = amount;
    months.forEach((m, i) => { const a = i === months.length - 1 ? left_ : Math.round(amount / months.length); alloc[m] = a; left_ -= a; });
    payments.push({ id: uid('pay'), date: tx.date || todayStr(), amount, mode: /upi/i.test(tx.mode) ? 'UPI' : /bank/i.test(tx.mode) ? 'Bank' : /cash|admission/i.test(tx.mode) ? 'Cash' : (tx.mode || 'Other'), months, alloc, note: tx.note || '', receiptNo: '', by: 'Migrated' });
  }
  return {
    id: v.id || uid('stu'), status: left ? 'LEFT' : 'ACTIVE', name: v.name || 'Unnamed', phone: v.phone || '', parentName: v.parentName || '', parentPhone: v.parentPhone || '',
    address: v.address || '', exam: v.exam || 'Other', lang: 'en', slots, monthlyFee: fee, feePlan: [{ from: spells[0].from, fee }], spells, priorExtra, legacy,
    notes: v.notes || '', pinned: false, seatHistory: v.seatHistory || [], payments, createdAt: spells[0].from + '-01', leftDate: v.leftDate || '', leftReason: v.leftReason || '',
  };
}

export function fromV3(o) {
  const st = emptyState(), os = o.settings || {};
  Object.assign(st.settings, {
    hallName: os.hallName || st.settings.hallName, hallLocation: os.hallLocation || st.settings.hallLocation, feeDueDay: os.feeDueDay || 10,
    defaultMonthlyFee: os.defaultMonthlyFee || 600, defaultMode: os.defaultMode || 'UPI', waSignature: os.waSignature || st.settings.waSignature,
    backupFreqDays: os.backupFreqDays ?? 7, lastBackupDate: os.lastBackupDate || '',
  });
  st.students = (o.students || []).map(convertStudent);
  st.cleanerServices = o.cleanerServices || st.cleanerServices; st.expenseCategories = o.expenseCategories || st.expenseCategories;
  st.seatLog = o.seatAssignmentHistory || {};
  for (const [k, l] of Object.entries(o.calendarLogs || {})) st.calendarLogs[k] = { cleanerPresent: !!l.cleanerPresent, servicesDone: l.servicesDone || [], adminLogs: l.adminLogs || [], expenses: (l.expenses || []).map((e) => ({ mode: 'Cash', ...e })), reminders: l.reminders || [] };
  st.waitlist = (o.waitlist || []).map((w) => ({ id: w.id || uid('wl'), name: w.name, phone: w.phone || '', exam: w.exam || 'Other', start: w.start, end: w.end, note: w.note || '', status: 'WAITING', lang: 'en', createdAt: todayStr(), followUp: '' }));
  const admins = new Set(); Object.values(st.calendarLogs).forEach((l) => l.adminLogs.forEach((a) => a.name && admins.add(a.name)));
  if (admins.size) { st.settings.admins = [...admins]; st.settings.actingAs = st.settings.admins[0]; }
  // sequential receipt numbers in date order
  const all = st.students.flatMap((s) => s.payments).sort((a, b) => a.date.localeCompare(b.date));
  all.forEach((p, i) => { p.receiptNo = `SR-${String(i + 1).padStart(5, '0')}`; });
  st.settings.receiptSeq = all.length;
  return st;
}

/**
 * Accepts any backup object (V3, an earlier format of this app, or the current one) and returns a normalised current-format
 * state, or throws. A backup from a newer version is refused: an older app cannot know what it would damage.
 */
export function importAny(obj) {
  if (!obj || typeof obj !== 'object' || !Array.isArray(obj.students)) throw new Error('This file does not look like a Saavli backup.');
  const fmt = inspect(obj, SCHEMA);
  if (fmt.relation === 'newer') throw new Error(describeFormat(fmt, SCHEMA).text);
  return normalize(fmt.kind === 'v3' ? fromV3(obj) : obj); // normalize() also brings an earlier format up to date
}
/** What the restore preview should say about the file's format (V3 conversion, upgrade), or null. */
export const formatNote = (obj) => describeFormat(inspect(obj, SCHEMA), SCHEMA);
