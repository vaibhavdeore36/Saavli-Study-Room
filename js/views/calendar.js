// calendar.js - month grid with cleaner, expenses, admin shifts, reminders and cash received per day; day sheet; day close.
import { html, inr, rupee, todayStr, addDays, parseD, fmtLong, fmtDay, ymLabelFull, ymAdd, curYm, plural, sum } from '../util.js';
import { S, MODES } from '../store.js';
import { cashFlow, allPayments, yearOptions } from '../engine.js';
import { toggleCleaner, toggleService, addService, addCategory, addExpense, delExpense, addShift, delShift, addReminder, toggleReminder, setReminderNote, delReminder, closeDay } from '../ops.js';
import { ic, register, forms, inputs, rerender, openSheet, sheetHead, field, options, toast, toastUndo, promptBox, readForm } from '../ui.js';
import { statTile, sectionTitle } from '../parts.js';
import { liveDeposits, asReceipt } from '../lib/charges.js';
import { expenseRows, hasBudgets, budgetNote, budgetHint } from './budgets.js';

let ym = curYm();
const pad = (n) => String(n).padStart(2, '0');
const monthDates = (m) => { const [y, mo] = m.split('-').map(Number), n = new Date(y, mo, 0).getDate(); return Array.from({ length: n }, (_, i) => `${m}-${pad(i + 1)}`); };

function monthData() {
  const dates = monthDates(ym), rec = {}; allPayments().forEach(({ p }) => { if (p.date.startsWith(ym)) rec[p.date] = (rec[p.date] || 0) + p.amount; });
  const exp = dates.flatMap((d) => ((S.calendarLogs[d] || {}).expenses || []).map((e) => ({ ...e, d })));
  const shifts = dates.flatMap((d) => ((S.calendarLogs[d] || {}).adminLogs || []));
  return { dates, rec, exp, shifts, cleanerDays: dates.filter((d) => (S.calendarLogs[d] || {}).cleanerPresent).length };
}
const short = (n) => (n >= 100000 ? `${(n / 100000).toFixed(1)}L` : n >= 1000 ? `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k` : String(n));

function render() {
  const { dates, rec, exp, shifts, cleanerDays } = monthData(), today = todayStr(), lead = parseD(dates[0]).getDay(), passed = dates.filter((d) => d <= today).length;
  const byCat = Object.entries(exp.reduce((m, e) => { m[e.service] = (m[e.service] || 0) + e.amount; return m; }, {})).sort((a, b) => b[1] - a[1]), expTotal = sum(exp, (e) => e.amount), maxCat = byCat[0] ? byCat[0][1] : 1;
  const byAdmin = Object.entries(shifts.reduce((m, s) => { m[s.name] = (m[s.name] || 0) + s.hours; return m; }, {}));
  const closes = Object.values(S.dayClose).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 7), years = yearOptions();
  return html`<section class="sec space-y-3">
    <div><h2 class="sec-t">Calendar, Cleaner &amp; Day Close</h2><p class="sec-s">Cleaner attendance, expenses, reminders and the daily cash count, day by day.</p></div>
    <div class="flex items-center gap-2"><button class="btn btn-s btn-sm !px-2.5" data-act="calMonth" data-d="-1" aria-label="Previous month">${ic('chevron-left', 18)}</button>
      <div class="flex min-w-0 flex-1 gap-2"><select class="field field-sm" data-change="calSelMonth" aria-label="Month">${Array.from({ length: 12 }, (_, i) => html`<option value="${pad(i + 1)}" ${Number(ym.slice(5)) === i + 1 ? 'selected' : ''}>${ymLabelFull(`2000-${pad(i + 1)}`).split(' ')[0]}</option>`)}</select>
      <select class="field field-sm !w-24" data-change="calSelYear" aria-label="Year">${years.map((y) => html`<option ${Number(ym.slice(0, 4)) === y ? 'selected' : ''}>${y}</option>`)}</select></div>
      <button class="btn btn-s btn-sm !px-2.5" data-act="calMonth" data-d="1" aria-label="Next month">${ic('chevron-right', 18)}</button>${ym !== curYm() ? html`<button class="btn btn-p btn-sm" data-act="calToday">Today</button>` : ''}</div>
    <div class="grid grid-cols-2 gap-2 lg:grid-cols-4">${statTile('Cleaner present', html`${cleanerDays}<span class="text-sm font-bold text-mute"> / ${ym === curYm() ? passed : dates.length}</span>`, 'days this month')}${statTile('Expenses', rupee(expTotal), plural(exp.length, 'entry', 'entries'))}
      ${statTile('Admin hours', html`${Math.round(sum(shifts, (s) => s.hours))}h`, byAdmin.map(([n, h]) => `${n.split(' ')[0]} ${Math.round(h)}h`).join(' · ') || 'No shifts logged')}${statTile('Fees received', rupee(sum(Object.values(rec))), 'by payment date', 'border-ok-bd bg-ok-bg')}</div>
    <div class="card p-2.5"><div class="grid grid-cols-7 pb-1 text-center text-[10px] font-bold uppercase text-faint">${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => html`<span>${d}</span>`)}</div>
      <div class="grid grid-cols-7 gap-1">${Array.from({ length: lead }, () => html`<span></span>`)}${dates.map((d) => { const L = S.calendarLogs[d] || {}, rems = (L.reminders || []).filter((r) => !r.done).length, spent = (L.expenses || []).length;
        return html`<button class="relative flex min-h-[54px] flex-col items-center justify-start rounded-lg border p-1 text-center transition active:scale-95 ${d === today ? 'border-acc bg-acc-bg' : d > today ? 'border-line/60 bg-card2/40' : 'border-line bg-card'}" data-act="openDay" data-date="${d}" aria-label="${fmtDay(d)}">
          <span class="text-[12px] font-bold leading-none ${d === today ? 'text-acc-fg' : ''}">${Number(d.slice(8))}</span>
          <span class="mt-1 flex h-2 items-center gap-[3px]">${L.cleanerPresent ? html`<i class="h-1.5 w-1.5 rounded-full bg-ok"></i>` : ''}${spent ? html`<i class="h-1.5 w-1.5 rounded-full bg-bad"></i>` : ''}${rems ? html`<i class="h-1.5 w-1.5 rounded-full bg-warn"></i>` : ''}${S.dayClose[d] ? html`<i class="h-1.5 w-1.5 rounded-sm bg-info"></i>` : ''}</span>
          ${rec[d] ? html`<span class="money mt-auto text-[9px] font-bold text-ok-fg">${short(rec[d])}</span>` : ''}</button>`; })}</div>
      <div class="mt-2.5 flex flex-wrap gap-x-3 gap-y-1 text-[10px] font-semibold text-mute"><span><i class="mr-1 inline-block h-2 w-2 rounded-full bg-ok"></i>Cleaner</span><span><i class="mr-1 inline-block h-2 w-2 rounded-full bg-bad"></i>Expense</span><span><i class="mr-1 inline-block h-2 w-2 rounded-full bg-warn"></i>Reminder</span><span><i class="mr-1 inline-block h-2 w-2 rounded-sm bg-info"></i>Day closed</span><span class="text-ok-fg">₹ received</span></div></div>
    ${byCat.length || hasBudgets() ? html`${sectionTitle('Expenses by category', html`<button class="btn btn-g btn-xs" data-act="budgets">${ic('target', 13)}Budgets</button>`)}<div class="card space-y-2.5 p-3.5">${expenseRows(ym, byCat, maxCat)}</div>` : ''}
    ${closes.length ? html`${sectionTitle('Recent day closes')}<div class="card divide-y divide-line">${closes.map((c) => html`<button class="flex w-full items-center gap-3 px-3.5 py-2.5 text-left" data-act="openDay" data-date="${c.date}"><span class="text-[13px] font-semibold">${fmtDay(c.date)}</span><span class="muted flex-1">counted ${inr(c.counted)}</span>${c.diff === 0 ? html`<span class="chip chip-ok">Balanced</span>` : html`<span class="chip ${c.diff < 0 ? 'chip-bad' : 'chip-info'}">${c.diff < 0 ? 'Short' : 'Over'} ${inr(Math.abs(c.diff))}</span>`}</button>`)}</div>` : ''}
    <button class="btn btn-s btn-block" data-act="printReport" data-ym="${ym}">${ic('printer', 16)}Monthly report (print or PDF)</button></section>`;
}

/* ---------- day sheet ---------- */
function daySheet(date) {
  const L = S.calendarLogs[date] || { cleanerPresent: false, servicesDone: [], adminLogs: [], expenses: [], reminders: [] }, cf = cashFlow(date), close = S.dayClose[date], cats = [...S.expenseCategories, ...S.cleanerServices];
  const pays = allPayments().filter(({ p }) => p.date === date);
  const deps = S.students.flatMap((s) => liveDeposits(s).filter((d) => d.date === date).map((d) => ({ s, d, r: asReceipt(d) }))).filter(({ r }) => r && r.amount > 0); // deposits taken and refunds paid that day
  return html`${sheetHead(fmtLong(date), `${inr(cf.totalIn)} received · ${inr(sum(L.expenses, (e) => e.amount))} spent`, html`<button class="btn btn-g btn-sm !px-2" data-act="calDay" data-date="${addDays(date, -1)}" aria-label="Previous day">${ic('chevron-left', 18)}</button><button class="btn btn-g btn-sm !px-2" data-act="calDay" data-date="${addDays(date, 1)}" aria-label="Next day">${ic('chevron-right', 18)}</button>`)}
    <div class="lbl">Cleaner</div><button class="btn ${L.cleanerPresent ? 'btn-ok' : 'btn-s'} btn-block" data-act="calCleaner" data-date="${date}">${ic(L.cleanerPresent ? 'check' : 'brush-cleaning', 16)}${L.cleanerPresent ? 'Cleaner was present' : 'Mark cleaner present'}</button>
    <div class="mt-2 flex flex-wrap gap-1.5">${S.cleanerServices.map((sv) => html`<button class="fchip ${L.servicesDone.includes(sv) ? 'on' : ''}" data-act="calService" data-date="${date}" data-s="${sv}">${sv}</button>`)}<button class="fchip" data-act="calAddService">${ic('plus', 12)}New</button></div>
    <div class="lbl mt-5">Expenses</div>${L.expenses.length ? html`<div class="divide-y divide-line">${L.expenses.map((e) => html`<div class="flex items-center gap-3 py-2"><div class="min-w-0 flex-1"><div class="text-[13px] font-bold">${e.service}</div><div class="muted">${e.mode}${e.note ? ` · ${e.note}` : ''}${e.by ? ` · ${e.by}` : ''}</div></div>${rupee(e.amount)}<button class="btn btn-g btn-xs" data-act="calDelExp" data-date="${date}" data-id="${e.id}" aria-label="Delete expense">${ic('trash-2', 14)}</button></div>`)}</div>` : ''}
    <form class="mt-2 grid grid-cols-[1fr_88px] gap-2" data-form="calExpense" data-input="calExpHint"><input type="hidden" name="date" value="${date}"><select name="service" class="field field-sm" aria-label="Category">${options(cats, cats[0])}</select><input name="amount" class="field field-sm" inputmode="numeric" placeholder="₹ amount" aria-label="Amount"><p id="calBudget" class="col-span-2 text-[12px] empty:hidden" aria-live="polite">${budgetHint(cats[0], date)}</p>
      <select name="mode" class="field field-sm" aria-label="Payment mode">${options(MODES, 'Cash')}</select><input name="note" class="field field-sm" placeholder="Note (optional)" aria-label="Note"><button class="btn btn-s btn-sm col-span-2">${ic('plus', 14)}Add expense</button></form>
    <button class="btn btn-g btn-xs mt-1" data-act="calAddCat">New expense category</button>
    <div class="lbl mt-5">Admin shifts</div>${L.adminLogs.map((a) => html`<div class="flex items-center gap-3 py-1.5 text-[13px]"><span class="flex-1 font-bold">${a.name}</span><span class="text-mute">${a.inTime}–${a.outTime} · ${a.hours}h</span><button class="btn btn-g btn-xs" data-act="calDelShift" data-date="${date}" data-id="${a.id}" aria-label="Delete shift">${ic('trash-2', 14)}</button></div>`)}
    <form class="mt-1 grid grid-cols-3 gap-2" data-form="calShift"><input type="hidden" name="date" value="${date}"><select name="name" class="field field-sm" aria-label="Admin">${options(S.settings.admins, S.settings.actingAs)}</select><input type="time" name="inTime" class="field field-sm" value="06:00" aria-label="In"><input type="time" name="outTime" class="field field-sm" value="14:00" aria-label="Out"><button class="btn btn-s btn-sm col-span-3">${ic('plus', 14)}Add shift</button></form>
    <div class="lbl mt-5">Reminders</div>${L.reminders.map((r) => html`<div class="py-1.5"><div class="flex items-center gap-3"><button class="flex h-6 w-6 shrink-0 items-center justify-center rounded-md border ${r.done ? 'border-ok bg-ok text-white' : 'border-line'}" data-act="calRemTog" data-date="${date}" data-id="${r.id}" aria-label="${r.done ? 'Mark not done' : 'Mark done'}">${r.done ? ic('check', 14) : ''}</button><span class="min-w-0 flex-1 text-[13px] ${r.done ? 'text-faint line-through' : 'font-semibold'}">${r.text}</span><button class="btn btn-g btn-xs" data-act="calRemNote" data-date="${date}" data-id="${r.id}" aria-label="Add note">${ic('message-square', 14)}</button><button class="btn btn-g btn-xs" data-act="calRemDel" data-date="${date}" data-id="${r.id}" aria-label="Delete reminder">${ic('trash-2', 14)}</button></div>${r.actionNote ? html`<div class="muted ml-9">${r.actionNote}</div>` : ''}</div>`)}
    <form class="mt-1 flex gap-2" data-form="calReminder"><input type="hidden" name="date" value="${date}"><input name="text" class="field field-sm" placeholder="Add a reminder" aria-label="Reminder"><button class="btn btn-s btn-sm">${ic('plus', 14)}Add</button></form>
    <div class="lbl mt-5">Cash and day close</div><div class="card-tint p-3 text-[13px]"><div class="flex justify-between"><span class="text-mute">Cash received</span><b>${rupee(cf.cashIn)}</b></div><div class="flex justify-between"><span class="text-mute">UPI / bank / other</span><b>${rupee(cf.upiIn + cf.bankIn + cf.otherIn)}</b></div><div class="flex justify-between"><span class="text-mute">Cash paid out</span><b>${rupee(cf.cashOut)}</b></div>${cf.depIn.total > 0 ? html`<div class="flex justify-between"><span class="text-mute">Security deposits taken (held, not income)</span><b>${rupee(cf.depIn.total)}</b></div>` : ''}${cf.depOut.total > 0 ? html`<div class="flex justify-between"><span class="text-mute">Deposit refunds paid</span><b>${rupee(cf.depOut.total)}</b></div>` : ''}
      ${close ? html`<div class="mt-2 flex items-center gap-2 border-t border-line pt-2"><span class="chip ${close.diff === 0 ? 'chip-ok' : close.diff < 0 ? 'chip-bad' : 'chip-info'}">${close.diff === 0 ? 'Balanced' : `${close.diff < 0 ? 'Short' : 'Over'} ${inr(Math.abs(close.diff))}`}</span><span class="muted flex-1">counted ${inr(close.counted)} by ${close.by}</span></div>` : ''}</div>
    <button class="btn ${close ? 'btn-s' : 'btn-p'} btn-block mt-2" data-act="openDayClose" data-date="${date}">${ic('banknote', 16)}${close ? 'Redo day close' : 'Close the day'}</button>
    ${pays.length ? html`<div class="lbl mt-5">Receipts</div><div class="divide-y divide-line">${pays.map(({ s, p }) => html`<div class="flex items-center gap-2 py-1.5 text-[13px] ${p.voided ? 'opacity-60 line-through' : ''}"><span class="pii flex-1 truncate">${s.name}</span><span class="muted">${p.mode}</span>${rupee(p.amount)}</div>`)}</div>` : ''}
    ${deps.length ? html`<div class="lbl mt-5">Security deposits</div><div class="divide-y divide-line">${deps.map(({ s, d, r }) => html`<div class="flex items-center gap-2 py-1.5 text-[13px]"><span class="pii flex-1 truncate">${s.name}</span><span class="muted">${d.kind === 'in' ? 'Taken' : 'Refunded'} · ${d.mode}</span>${rupee(r.amount)}</div>`)}</div>` : ''}`;
}
const dayOpen = (date, push = false) => openSheet(() => daySheet(date), { live: true, push });

/* ---------- day close ---------- */
let dc = null;
function dcSheet() {
  const cf = cashFlow(dc.date), exp = Math.round(dc.float + cf.drawerIn - cf.drawerOut), diff = (dc.counted === '' ? exp : Number(dc.counted)) - exp;
  return html`${sheetHead('Close the day', fmtLong(dc.date))}<form data-form="dayClose" data-input="dcSync" class="space-y-3" novalidate>
    ${field('Opening cash in the drawer (₹)', html`<input name="float" class="field" inputmode="numeric" value="${dc.float}">`, 'What was in the drawer before today began')}
    <div class="card-tint space-y-1 p-3 text-[13px]"><div class="flex justify-between"><span class="text-mute">+ Cash received (${plural(allPayments().filter(({ p }) => p.date === dc.date && p.mode === 'Cash').length, 'receipt')})</span><b>${rupee(cf.cashIn)}</b></div>${cf.depIn.cash > 0 ? html`<div class="flex justify-between"><span class="text-mute">+ Security deposits taken in cash</span><b>${rupee(cf.depIn.cash)}</b></div>` : ''}<div class="flex justify-between"><span class="text-mute">− Cash paid out</span><b>${rupee(cf.cashOut)}</b></div>${cf.depOut.cash > 0 ? html`<div class="flex justify-between"><span class="text-mute">− Deposit refunds paid in cash</span><b>${rupee(cf.depOut.cash)}</b></div>` : ''}
      <div class="flex justify-between border-t border-line pt-1.5 text-sm"><span class="font-bold">Should be in the drawer</span><b id="dcExpected">${inr(exp)}</b></div></div>
    ${field('Cash you counted (₹)', html`<input name="counted" class="field text-lg font-extrabold" inputmode="numeric" value="${dc.counted}" placeholder="${exp}" autofocus>`)}
    <div id="dcDiff" class="rounded-xl px-3 py-2 text-[13px] font-bold ${diff === 0 ? 'bg-ok-bg text-ok-fg' : diff < 0 ? 'bg-bad-bg text-bad-fg' : 'bg-info-bg text-info-fg'}">${diff === 0 ? 'Balanced. Every rupee is accounted for.' : diff < 0 ? `Short by ${inr(-diff)}` : `Over by ${inr(diff)}`}</div>
    ${field('Note (optional)', html`<input name="note" class="field" value="${dc.note}" placeholder="e.g. gave change twice, took cash for tea">`)}<button class="btn btn-p btn-block">${ic('lock', 16)}Close day</button></form>`;
}
inputs.dcSync = (f) => {
  const d = readForm(f), cf = cashFlow(dc.date), fl = Number(d.float) || 0, exp = Math.round(fl + cf.drawerIn - cf.drawerOut), diff = (d.counted === '' ? exp : Number(d.counted)) - exp;
  Object.assign(dc, { float: fl, counted: d.counted, note: d.note });
  const e = document.getElementById('dcExpected'), x = document.getElementById('dcDiff');
  if (e) e.textContent = inr(exp);
  if (x) { x.textContent = diff === 0 ? 'Balanced. Every rupee is accounted for.' : diff < 0 ? `Short by ${inr(-diff)}` : `Over by ${inr(diff)}`; x.className = `rounded-xl px-3 py-2 text-[13px] font-bold ${diff === 0 ? 'bg-ok-bg text-ok-fg' : diff < 0 ? 'bg-bad-bg text-bad-fg' : 'bg-info-bg text-info-fg'}`; }
};
forms.dayClose = (f) => { const d = readForm(f), cf = cashFlow(dc.date), counted = d.counted === '' ? Math.round((Number(d.float) || 0) + cf.drawerIn - cf.drawerOut) : Number(d.counted); if (!Number.isFinite(counted)) return toast('Enter the counted cash', { type: 'bad' }); closeDay(dc.date, { counted, float: Number(d.float) || 0, note: d.note }); toast('Day closed'); const dt = dc.date; dc = null; dayOpen(dt, false); };

/* ---------- actions & forms ---------- */
register({
  calMonth: (d) => { ym = ymAdd(ym, Number(d.d)); rerender(); },
  calToday: () => { ym = curYm(); rerender(); },
  openDay: (d) => { if (d.date) dayOpen(d.date, true); },
  calDay: (d) => dayOpen(d.date, false),
  calCleaner: (d) => toggleCleaner(d.date),
  calService: (d) => toggleService(d.date, d.s),
  calAddService: async () => { const n = await promptBox({ title: 'New cleaning service', ok: 'Add', input: { label: 'Name', placeholder: 'e.g. Window cleaning', required: true } }); if (n) addService(n); },
  calAddCat: async () => { const n = await promptBox({ title: 'New expense category', ok: 'Add', input: { label: 'Name', placeholder: 'e.g. Stationery', required: true } }); if (n) addCategory(n); },
  calDelExp: (d) => { delExpense(d.date, d.id); toastUndo('Expense removed'); },
  calDelShift: (d) => { delShift(d.date, d.id); toastUndo('Shift removed'); },
  calRemTog: (d) => toggleReminder(d.date, d.id),
  calRemDel: (d) => { delReminder(d.date, d.id); toastUndo('Reminder removed'); },
  calRemNote: async (d) => { const n = await promptBox({ title: 'Note on this reminder', ok: 'Save', input: { label: 'What was done?', placeholder: 'e.g. paid online, ref 4821' } }); if (n !== null) setReminderNote(d.date, d.id, n); },
  openDayClose: (d) => { const date = d.date || todayStr(), prev = Object.values(S.dayClose).filter((c) => c.date < date).sort((a, b) => b.date.localeCompare(a.date))[0], ex = S.dayClose[date]; dc = { date, float: ex ? ex.float : prev ? prev.counted : 0, counted: ex ? ex.counted : '', note: ex ? ex.note : '' }; openSheet(dcSheet, { push: !!d.date }); },
});
forms.calExpense = (f) => { const d = readForm(f), a = Number(d.amount); if (!(a > 0)) return toast('Enter the amount', { type: 'bad' }); addExpense(d.date, { service: d.service, amount: a, mode: d.mode, note: d.note }); const n = budgetNote(d.service, d.date.slice(0, 7)); if (n) toast(n.text, { type: n.type, ms: 6000 }); };
forms.calShift = (f) => { const d = readForm(f); if (!d.inTime || !d.outTime) return toast('Choose in and out time', { type: 'bad' }); addShift(d.date, d); };
forms.calReminder = (f) => { const d = readForm(f); if (d.text.trim()) addReminder(d.date, { text: d.text }); };
inputs.calSelMonth = (el) => { ym = `${ym.slice(0, 4)}-${el.value}`; rerender(); };
inputs.calSelYear = (el) => { ym = `${el.value}-${ym.slice(5)}`; rerender(); };
export default { id: 'calendar', label: 'Calendar', icon: 'calendar-days', render, badge: () => 0 };
