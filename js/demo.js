// demo.js - seeded, date-relative sample data. Everything is generated relative to "today", so the demo
// always looks alive: current dues, a few ghost students, attendance this week and a year of history.
import { emptyState, EXAMS } from './store.js';
import { feeFor, allocate } from './engine.js';
import { todayStr, addDays, curYm, ymAdd, ymIdx, ymFromIdx, ymLabel, overlaps, rangeLabel, uid, nowHour, dow } from './util.js';

const rng = (seed) => () => { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const NAMES = ['Aarav Patil', 'Sneha Kulkarni', 'Rohan Deshmukh', 'Priya Joshi', 'Omkar Shinde', 'Neha Pawar', 'Siddharth More', 'Kavya Naik', 'Aditya Gaikwad', 'Pooja Jadhav', 'Yash Sawant', 'Isha Bhosale', 'Tushar Kale', 'Madhuri Chavan', 'Pratik Salvi', 'Ritika Mehta', 'Harsh Gupta', 'Anjali Singh', 'Mayur Thakur', 'Shruti Rane', 'Vikram Yadav', 'Divya Nair', 'Nikhil Dalvi', 'Komal Mishra', 'Saurabh Patkar', 'Tanvi Ghadge', 'Akash Wagh', 'Manasi Phadke', 'Dhruv Sharma', 'Rutuja Kamble', 'Jay Solanki', 'Pallavi Bhoir', 'Kunal Mhatre', 'Swati Iyer', 'Sumit Tiwari', 'Aishwarya Kadam', 'Gaurav Pandey', 'Mitali Raut', 'Ketan Joshi', 'Sakshi Pawar', 'Rahul Nikam', 'Bhakti Kulkarni', 'Ajay Gawade', 'Trupti Sonawane', 'Varun Khanna', 'Nidhi Agarwal', 'Chinmay Apte', 'Sonal Bansode', 'Imran Shaikh', 'Farah Khan'];
const PATTERNS = { AM: [[6, 14]], PM: [[14, 23]], FULL: [[6, 23]], EVE: [[17, 23]], MOR: [[6, 12]], DAY: [[9, 18]], NIGHT: [[18, 23]], SPLIT: [[6, 10], [17, 22]], LATE: [[12, 20]] };
const ORDER = ['AM', 'PM', 'AM', 'PM', 'FULL', 'EVE', 'AM', 'DAY', 'SPLIT', 'MOR', 'PM', 'NIGHT', 'AM', 'PM', 'LATE', 'AM', 'EVE', 'PM', 'AM', 'DAY', 'PM', 'AM', 'SPLIT', 'PM', 'AM', 'NIGHT', 'PM', 'AM', 'EVE', 'PM', 'AM', 'MOR', 'PM', 'AM', 'PM', 'FULL', 'AM', 'PM'];

export function buildDemo() {
  const R = rng(20261216), pick = (a) => a[Math.floor(R() * a.length)], between = (a, b) => a + Math.floor(R() * (b - a + 1));
  const st = emptyState(), today = todayStr(), nowYm = curYm();
  Object.assign(st.settings, { demo: true, rateCard: { enabled: true, tiers: st.settings.rateCard.tiers }, upiId: 'demo@upi', upiName: 'Saavli Study Room (demo)', admins: ['Vaibhav', 'Rohit'], actingAs: 'Vaibhav', lastBackupDate: today });

  /* ---- students with conflict-free seats ---- */
  const seatSlots = {}; // seat -> [{start,end}]
  const place = (start, end) => { for (let s = 1; s <= st.settings.totalSeats; s++) { if (!(seatSlots[s] || []).some((x) => overlaps(start, end, x.start, x.end))) { (seatSlots[s] ||= []).push({ start, end }); return s; } } return 1; };
  const rate = (h) => (h <= 4 ? 400 : h <= 8 ? 600 : h <= 12 ? 800 : 1000);
  st.students = NAMES.map((name, i) => {
    const pat = PATTERNS[ORDER[i % ORDER.length]];
    const slots = pat.map(([start, end]) => ({ seat: place(start, end), start, end }));
    const hrs = pat.reduce((a, [s, e]) => a + (e - s), 0), fee = rate(hrs), joinAgo = i < 8 ? between(11, 14) : i < 20 ? between(5, 10) : between(0, 4);
    const joinYm = ymAdd(nowYm, -joinAgo), phone = `9${between(100000000, 999999999)}`, exam = pick(EXAMS.slice(0, 9));
    return {
      id: uid('stu'), status: 'ACTIVE', name, phone, parentName: `${pick(['Suresh', 'Ramesh', 'Anil', 'Sanjay', 'Mahesh'])} ${name.split(' ')[1]}`, parentPhone: `9${between(100000000, 999999999)}`,
      address: pick(['Kalyan West', 'Kalyan East', 'Shahad', 'Ulhasnagar', 'Dombivli']), exam, lang: i % 3 === 0 ? 'mr' : i % 7 === 0 ? 'hi' : 'en',
      slots, monthlyFee: fee, feePlan: [{ from: joinYm, fee }], spells: [{ from: joinYm, to: null }], priorExtra: 0, legacy: [], notes: i === 4 ? 'Prefers window side seat' : `${exam} aspirant. Joined ${ymLabel(joinYm)}.`,
      pinned: i === 0 || i === 4, seatHistory: i % 5 === 1 ? [{ date: ymAdd(nowYm, -1) + '-12', fromSeat: (slots[0].seat % st.settings.totalSeats) + 1, toSeat: slots[0].seat, fromTime: rangeLabel(pat[0][0], pat[0][1]), toTime: rangeLabel(pat[0][0], pat[0][1]), reason: 'Moved closer to the window' }] : [], payments: [], createdAt: `${joinYm}-${String(joinYm === nowYm ? Math.min(between(1, 9), Number(today.slice(8))) : between(1, 9)).padStart(2, '0')}`, leftDate: '', leftReason: '',
    };
  });
  // a fee revision and a couple of students who left
  const s3 = st.students[3]; s3.feePlan.push({ from: ymAdd(nowYm, -3), fee: s3.monthlyFee + 100 }); s3.monthlyFee += 100;
  [[10, 2, 'Exam over'], [12, 4, 'Moved to another city'], [6, 6, 'Joined coaching']].forEach(([idx, ago, reason]) => {
    const s = st.students[idx], lym = ymAdd(nowYm, -ago); if (!s || s.spells[0].from > lym) return;
    s.status = 'LEFT'; s.leftDate = `${lym}-${String(between(10, 26)).padStart(2, '0')}`; s.leftReason = reason; s.spells[0].to = lym;
  });
  buildPayments(st, R, between, pick); buildSeatLog(st);
  buildAttendance(st, R, today); buildCalendar(st, R, between, pick, today); buildExtras(st, R, between, pick, today);
  return st;
}

function buildPayments(st, R, between, pick) {
  const today = todayStr(), nowYm = curYm(), todayD = Number(today.slice(8)), all = [];
  const mode = () => { const r = R(); return r < 0.6 ? 'UPI' : r < 0.9 ? 'Cash' : 'Bank'; };
  st.students.forEach((s, i) => {
    const m9 = (i + 1) % 9, kind = m9 === 0 ? 'arrears' : m9 === 3 ? 'late' : m9 === 5 ? 'advance' : m9 === 6 ? 'quarterly' : 'ontime';
    const first = s.spells[0].from, last = s.spells[0].to || nowYm, from = ymIdx(first), to = ymIdx(last);
    const pays = []; const add = (date, months, amount) => { if (date <= today) pays.push({ date, months, amount, mode: mode() }); };
    for (let k = from; k <= to; k++) {
      const ym = ymFromIdx(k), fee = feeFor(s, ym), ago = ymIdx(nowYm) - k;
      if (kind === 'arrears' && ago <= 2 && s.status === 'ACTIVE') continue; // stopped paying 3 months ago
      if (kind === 'quarterly') { if ((k - from) % 3 === 0) { const ms = [0, 1, 2].map((d) => ymFromIdx(k + d)).filter((m) => m <= ymFromIdx(to) || s.status === 'ACTIVE'); add(`${ym}-0${between(1, 5)}`, ms, ms.reduce((a, m) => a + feeFor(s, m), 0)); } continue; }
      const day = kind === 'late' ? between(12, 22) : between(1, 7);
      if (ym === nowYm && day > todayD) continue;
      add(`${ym}-${String(day).padStart(2, '0')}`, [ym], fee);
      if (kind === 'advance' && ym === nowYm) { const n1 = ymAdd(nowYm, 1), n2 = ymAdd(nowYm, 2); add(today, [n1, n2], feeFor(s, n1) + feeFor(s, n2)); }
    }
    if (i === 7 && pays.length > 2) { const p = pays[pays.length - 1]; p.amount = Math.round(p.amount / 2); p.note = 'Part payment, balance next week'; }
    pays.forEach((p) => all.push({ s, ...p }));
  });
  all.sort((a, b) => a.date.localeCompare(b.date));
  all.forEach((p, n) => {
    const months = [...p.months].sort(), amount = p.amount;
    p.s.payments.push({ id: uid('pay'), date: p.date, amount, mode: p.mode, months, alloc: allocate(p.s, months, amount), note: p.note || '', receiptNo: `SR-${String(n + 1).padStart(5, '0')}`, by: n % 4 === 0 ? 'Rohit' : 'Vaibhav' });
  });
  st.settings.receiptSeq = all.length; st.students.forEach((s) => s.payments.reverse());
}

function buildSeatLog(st) {
  st.students.forEach((s) => s.slots.forEach((sl) => { (st.seatLog[sl.seat] ||= []).push({ date: s.createdAt, studentId: s.id, studentName: s.name, period: rangeLabel(sl.start, sl.end), action: 'Admitted', note: '' }); }));
  Object.values(st.seatLog).forEach((l) => l.sort((a, b) => b.date.localeCompare(a.date)));
}

function buildAttendance(st, R, today) {
  const act = st.students.filter((s) => s.status === 'ACTIVE'), nowH = nowHour();
  const away = new Map([[2, 8], [9, 6], [17, 11], [24, 5], [20, 3]].map(([i, n]) => [act[i]?.id, n])); // students who quietly stopped coming
  for (let d = 20; d >= 0; d--) {
    const date = addDays(today, -d), log = (st.attendance[date] = {}), sunday = dow(date) === 0;
    act.forEach((s, i) => {
      if (away.has(s.id) && d < away.get(s.id)) return;
      const p = (sunday ? 0.6 : 0.9) * (i % 5 === 4 ? 0.7 : 1); if (R() > p) return;
      const start = Math.min(...s.slots.map((x) => x.start));
      if (d === 0 && start > nowH) return; // today: only people whose slot has begun
      const mins = Math.round(start * 60 + Math.floor(R() * 40)), cap = d === 0 ? Math.floor(Math.min(nowH * 60 + 25, 23 * 60)) : mins;
      const m = Math.min(mins, cap); log[s.id] = `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
    });
    if (d > 0) log._done = true;
  }
}

function buildCalendar(st, R, between, pick, today) {
  const svc = st.cleanerServices; let d = addDays(today, -400);
  for (; d <= addDays(today, 14); d = addDays(d, 1)) {
    const day = Number(d.slice(8)), past = d <= today, log = { cleanerPresent: false, servicesDone: [], adminLogs: [], expenses: [], reminders: [] };
    if (past && R() < 0.93) { log.cleanerPresent = true; log.servicesDone = svc.filter(() => R() < 0.8); }
    if (past && d >= addDays(today, -60)) {
      log.adminLogs.push({ id: uid('adm'), name: 'Vaibhav', inTime: '06:00', outTime: '14:00', hours: 8, note: '' });
      if (R() < 0.85) log.adminLogs.push({ id: uid('adm'), name: 'Rohit', inTime: '14:00', outTime: '22:00', hours: 8, note: '' });
    }
    const exp = (service, amount, mode, note = '') => log.expenses.push({ id: uid('exp'), service, amount, mode, note, by: 'Vaibhav' });
    if (past && day === 5) exp('Electricity / AC', between(4200, 6800), pick(['Bank', 'UPI']), 'Monthly bill');
    if (past && day === 28) exp('Cleaner Salary', 6000, 'Cash');
    if (past && R() < 0.07) exp('Other Maintenance', between(2, 12) * 100, pick(['Cash', 'UPI']), pick(['Bulb & tube replacement', 'Water purifier filter', 'Chair repair', 'Printer ink']));
    if (log.cleanerPresent || log.adminLogs.length || log.expenses.length) st.calendarLogs[d] = log;
  }
  const rem = (offset, text, done = false) => { const k = addDays(today, offset); (st.calendarLogs[k] ||= { cleanerPresent: false, servicesDone: [], adminLogs: [], expenses: [], reminders: [] }).reminders.push({ id: uid('rem'), text, done, actionNote: done ? 'Paid online' : '' }); };
  rem(-4, 'Pay internet bill', true); rem(0, 'Call students with pending fees'); rem(3, 'Renew broadband plan'); rem(9, 'Pest control visit at 7 AM'); rem(12, 'Print fresh seat stickers');
}

function buildExtras(st, R, between, pick, today) {
  const wl = (name, exam, start, end, note, ago, lang) => ({ id: uid('wl'), name, phone: `9${between(100000000, 999999999)}`, exam, start, end, note, lang, status: 'WAITING', createdAt: addDays(today, -ago), followUp: '' });
  st.waitlist = [wl('Meera Kulkarni', 'UPSC', 18, 23, 'Wants a quiet corner seat', 2, 'mr'), wl('Arjun Bhatt', 'CA', 6, 23, 'Full-day, evening preferred if full', 5, 'en'), wl('Rhea Sharma', 'MBA', 6, 12, '', 1, 'hi')];
  // Day close: the last five days, reconciled against the cash that actually moved
  const cash = (date) => { let inn = 0, out = 0; st.students.forEach((s) => s.payments.forEach((p) => { if (p.date === date && p.mode === 'Cash' && !p.voided) inn += p.amount; })); (st.calendarLogs[date]?.expenses || []).forEach((e) => { if (e.mode === 'Cash') out += e.amount; }); return { inn, out }; };
  for (let k = 1; k <= 5; k++) {
    const date = addDays(today, -k), { inn, out } = cash(date), float = 1000, expected = float + inn - out, diff = k === 3 ? -50 : 0;
    st.dayClose[date] = { date, float, cashIn: inn, cashOut: out, expected, counted: expected + diff, diff, note: diff ? 'Short by 50, change given twice' : '', by: 'Vaibhav', at: `${date}T22:10:00.000Z` };
  }
  // recent activity feed from the freshest payments
  const recent = st.students.flatMap((s) => s.payments.map((p) => ({ s, p }))).sort((a, b) => b.p.date.localeCompare(a.p.date)).slice(0, 12);
  st.activity = recent.map(({ s, p }) => ({ id: uid('act'), t: `${p.date}T10:30:00.000Z`, by: p.by, type: 'pay', text: `₹${p.amount.toLocaleString('en-IN')} from ${s.name} (${p.mode})`, ref: s.id }));
  st.seatTags = { 1: ['Window'], 2: ['Window'], 14: ['AC vent'], 23: ['Quiet corner'], 24: ['Quiet corner'], 41: ['Near door'] };
}
