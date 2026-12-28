// fees.js - the Fees tab in the V3 style: a colour-coded Map Grid of the hall or a student-by-student List View, a due-day rule,
// a year + month slider, status chips, WhatsApp receipts and dues, a one-tap arrears queue, CSV export and a copyable summary.
import { html, inr, curYm, ymAdd, ymLabel, ymRunsLabel, fmtDay, fmtDate, plural, ord, lsGet, lsSet, sum, toCSV, downloadText } from '../util.js';
import { S } from '../store.js';
import { activeStudents, feeSummary, allPayments, inSpell, monthState, spellMonths, yearOptions, cfg } from '../engine.js';
import { saveSettings } from '../ops.js';
import { ic, register, inputs, rerender, empty, options, openSheet, sheetHead, copyText } from '../ui.js';
import { sectionTitle } from '../parts.js';
import { kindLabel } from '../lib/charges.js';
import { go } from '../nav.js';
import './collect.js';

const MN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
let view = lsGet('saavli.feeView', 'grid'), filter = 'ALL', q = '', year = Number(curYm().slice(0, 4)), month = 'all', limit = 30;
const CHIPS = [['ALL', 'All Active', ''], ['ARREARS', 'Arrears Pending', 't-bad'], ['DUE', 'Due Soon', 't-warn'], ['ADVANCE', 'Advance Paid', 't-info'], ['PAID', 'Up to Date', 't-ok']];
const RANK = { ARREARS: 4, DUE: 3, ADVANCE: 2, PAID: 1, UPCOMING: 0 };
const GT = { ARREARS: ['border-bad-bd bg-bad-bg', 'text-bad-fg', 'bg-rose-500', 'Arrears'], DUE: ['border-warn-bd bg-warn-bg', 'text-warn-fg', 'bg-orange-500', 'Due'], ADVANCE: ['border-info-bd bg-info-bg', 'text-info-fg', 'bg-indigo-500', 'Advance'],
  PAID: ['border-ok-bd bg-ok-bg', 'text-ok-fg', 'bg-emerald-500', 'Paid'], UPCOMING: ['border-line bg-card2', 'text-mute', 'bg-slate-300', 'Upcoming'], EMPTY: ['border-line bg-card2', 'text-faint', 'bg-slate-300', 'Empty'] };
const pad = (n) => String(n).padStart(2, '0');
const label = () => (month === 'all' ? `All Months ${year}` : `${MN[month - 1]} ${year}`);
const stamp = () => (month === 'all' ? String(year) : `${year}-${pad(month)}`);

/** One student's fee picture for the chosen period. "All months" is cumulative up to the end of that year, so older arrears never hide. */
function pstate(s) {
  const f = feeSummary(s), cur = curYm(), now = { ym: cur, day: new Date().getDate() };
  const yms = month === 'all' ? spellMonths(s, `${year}-12`) : inSpell(s, stamp()) ? [stamp()] : [];
  const rows = yms.map((ym) => monthState(s, ym, f.paid, now));
  if (!rows.length) return null;
  const arr = rows.filter((r) => r.st === 'ARREAR'), due = rows.filter((r) => r.st === 'DUE');
  // Advance = the unbroken run of fully paid months after this month (same rule as the student's own fee summary).
  const reachesNow = month === 'all' ? year >= Number(cur.slice(0, 4)) : stamp() === cur;
  const ahead = reachesNow ? Array.from({ length: f.advance }, (_, i) => ymAdd(cur, i + 1)) : rows.filter((r) => r.ym > cur && r.bal === 0 && r.due > 0).map((r) => r.ym);
  const st = arr.length ? 'ARREARS' : due.length ? 'DUE' : ahead.length ? 'ADVANCE' : rows.some((r) => r.st === 'PAID') ? 'PAID' : 'UPCOMING';
  return { s, f, st, arr, due, ahead, arrAmt: sum(arr, (r) => r.bal), dueAmt: sum(due, (r) => r.bal) };
}
function data() {
  const all = activeStudents().map(pstate).filter(Boolean), t = q.toLowerCase().replace('#', '');
  const hit = (x) => !t || `${x.s.name} ${x.s.phone || ''} ${x.s.exam || ''}`.toLowerCase().includes(t) || x.s.slots.some((sl) => String(sl.seat) === t);
  const seats = new Map(); for (const x of all) for (const n of new Set(x.s.slots.map((y) => y.seat))) (seats.get(n) || seats.set(n, []).get(n)).push(x);
  return { all, hit: all.filter(hit), seats, hitSeat: (n) => !t || String(n) === t || (seats.get(n) || []).some(hit) };
}
const seatStatus = (xs) => (xs.length ? xs.reduce((a, x) => (RANK[x.st] > RANK[a] ? x.st : a), 'UPCOMING') : 'EMPTY');

/* ---------- list cards ---------- */
function stLine(x) {
  if (x.st === 'ARREARS') return html`<div class="mt-1 text-[14px] font-bold text-bad-fg">${x.arr.length} mo arrears (${inr(x.arrAmt)} due)</div><div class="muted">Pending: ${ymRunsLabel(x.arr.map((r) => r.ym))}</div>`;
  if (x.st === 'DUE') return html`<div class="mt-1 text-[14px] font-bold text-warn-fg">${ymRunsLabel(x.due.map((r) => r.ym))} due by the ${ord(S.settings.feeDueDay)} (${inr(x.dueAmt)})</div>`;
  if (x.st === 'ADVANCE') return html`<div class="mt-1 text-[14px] font-bold text-info-fg">${x.ahead.length} mo advance · paid till ${ymLabel(x.ahead[x.ahead.length - 1])}</div>`;
  return html`<div class="mt-1 text-[14px] font-bold ${x.st === 'PAID' ? 'text-ok-fg' : 'text-mute'}">${x.st === 'PAID' ? 'Up to date' : 'Not due yet'}</div>`;
}
const paidList = (s) => s.payments.filter((p) => !p.voided).sort((a, b) => b.date.localeCompare(a.date) || String(b.receiptNo || '').localeCompare(String(a.receiptNo || '')));
function ledger(s) {
  const ps = paidList(s).slice(0, 3);
  if (!ps.length) return html`<div class="note mt-2.5 text-mute">No payments recorded yet.</div>`;
  return html`<div class="note mt-2.5 space-y-1">${ps.map((p) => { const ks = Object.keys(p.alloc || {}), ms = (ks.length ? ks : p.months || []).slice().sort(); return html`<div class="leading-snug">• <b>${fmtDate(p.date)}</b>${kindLabel(p) ? html` (${kindLabel(p)})` : ms.length ? html` (${ymRunsLabel(ms)}): +${plural(ms.length, 'mo')}` : ''} (${inr(p.amount)}) via ${p.mode}${p.note ? html` — <i class="text-mute">${p.note}</i>` : ''}</div>`; })}</div>`;
}
function card(x) {
  const s = x.s, last = paidList(s)[0], owes = x.st === 'ARREARS' || x.st === 'DUE', seats = [...new Set(s.slots.map((y) => y.seat))];
  return html`<article class="card p-3.5"><div class="flex flex-wrap items-start gap-x-3 gap-y-2.5"><div class="min-w-0 flex-1 basis-52">
    <div class="flex flex-wrap items-center gap-2"><button class="pii text-left text-[17px] font-extrabold leading-tight text-acc-fg" data-act="openStudent" data-id="${s.id}">${s.name}</button><span class="chip chip-seat">${seats.length > 1 ? 'Seats' : 'Seat'} ${seats.map((n) => `#${n}`).join(', ')}</span></div>
    <div class="mt-1 text-[13px] text-mute">${inr(x.f.fee)}/mo • Total Paid: <b class="text-ink">${inr(x.f.totalPaid)}</b></div>${stLine(x)}</div>
    <div class="grid w-full grid-cols-2 gap-1.5 sm:flex sm:w-auto sm:flex-wrap"><button class="btn btn-p btn-sm col-span-2 sm:col-auto" data-act="collectFee" data-id="${s.id}">± Adjust / Pay</button>${last ? html`<button class="btn btn-wao btn-sm ${owes ? '' : 'col-span-2'} sm:col-auto" data-act="receiptShare" data-id="${s.id}" data-pid="${last.id}">WhatsApp Receipt</button>` : ''}${owes ? html`<button class="btn btn-wa btn-sm ${last ? '' : 'col-span-2'} sm:col-auto" data-act="msgStudio" data-tpl="${x.st === 'ARREARS' ? 'arrears' : 'due'}" data-ids="${s.id}">WhatsApp Due</button>` : ''}</div></div>${ledger(s)}</article>`;
}
const cell = (n, xs) => { const st = seatStatus(xs), [bg, tx, dt, lb] = GT[st];
  return html`<button class="flex min-h-[88px] flex-col rounded-2xl border-2 p-2.5 text-left transition active:scale-[.97] ${bg}" data-act="feeSeat" data-seat="${n}" aria-label="Seat ${n}: ${xs.length ? `${xs.length} students, ` : ''}${lb}"><span class="flex items-start justify-between"><span class="text-[15px] font-extrabold leading-none">#${n}</span><span class="mt-0.5 h-2.5 w-2.5 rounded-full ${dt}"></span></span>
    <span class="mt-1.5 text-[13px] font-semibold ${xs.length ? '' : 'text-mute'}">${xs.length} stu</span><span class="mt-auto pt-1 text-[13px] font-extrabold ${tx}">${lb}</span></button>`; };

function body() {
  const { all, hit, seats, hitSeat } = data(), arrTotal = sum(all, (x) => x.arrAmt), col = sum(allPayments().filter(({ p }) => p.date.startsWith(stamp())), ({ p }) => p.amount);
  const tot = html`<div class="ml-auto flex flex-wrap gap-x-3 text-[13px] font-extrabold"><span class="text-ok-fg">Collected (${label()}): ${inr(col)}</span><span class="text-bad-fg">Arrears (${label()}): ${inr(arrTotal)}</span></div>`;
  if (view === 'grid') {
    const n = cfg().seats, ns = Array.from({ length: n }, (_, i) => i + 1).filter((i) => hitSeat(i) && (filter === 'ALL' || seatStatus(seats.get(i) || []) === filter));
    return html`<div class="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1"><div class="text-[15px] font-extrabold">Showing ${ns.length} of ${n} seats (${plural(all.length, 'student')})</div>${tot}</div>
      ${ns.length ? html`<div class="grid grid-cols-[repeat(auto-fill,minmax(92px,1fr))] gap-2">${ns.map((i) => cell(i, seats.get(i) || []))}</div>` : empty('search', 'No seats match', 'Try another status, month or search.')}`;
  }
  const l = hit.filter((x) => filter === 'ALL' || x.st === filter).sort((a, b) => RANK[b.st] - RANK[a.st] || b.arrAmt - a.arrAmt || b.dueAmt - a.dueAmt || a.s.name.localeCompare(b.s.name));
  return html`<div class="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1"><div class="text-[15px] font-extrabold">Showing ${l.length} of ${all.length} active students</div>${tot}</div>
    ${l.length ? html`<div class="space-y-3">${l.slice(0, limit).map(card)}</div>${l.length > limit ? html`<button class="btn btn-s btn-block mt-3" data-act="feeMore">Show ${Math.min(30, l.length - limit)} more (${l.length - limit} hidden)</button>` : ''}` : filter === 'ARREARS' && !q ? empty('party-popper', 'No pending fees', 'Every student is paid up for this period. Lovely.') : empty('search', 'No students here', 'Try another status, month or search.')}`;
}

function render() {
  const { all } = data(), cnt = (k) => all.filter((x) => x.st === k).length, years = yearOptions(), pend = activeStudents().filter((s) => feeSummary(s).status === 'ARREARS').length;
  const recent = allPayments(true).sort((a, b) => b.p.date.localeCompare(a.p.date) || String(b.p.receiptNo || '').localeCompare(String(a.p.receiptNo || ''))).slice(0, 8);
  return html`<section class="sec"><h2 class="sec-t">Fees, Paid Record &amp; WhatsApp Receipts (₹)</h2><p class="sec-s">Multi-month filter, slide months left/right, due-day rule &amp; real-time WhatsApp.</p>
    <div class="mt-3 flex flex-wrap items-center gap-2"><div class="seg" role="tablist" aria-label="View">${[['grid', 'Map Grid'], ['list', 'List View']].map(([k, l]) => html`<button class="${view === k ? 'on' : ''}" role="tab" aria-selected="${String(view === k)}" data-act="feeView" data-v="${k}">${l}</button>`)}</div>
      <button class="btn btn-p btn-sm" data-act="collectFee">${ic('indian-rupee', 14)}Collect</button><button class="btn btn-d btn-sm" data-act="feeExport" aria-label="Export CSV">${ic('download', 14)}<span><span class="max-sm:hidden">Export </span>CSV</span></button>
      <button class="btn btn-wa btn-sm ${pend ? '' : 'opacity-50'}" data-act="msgStudio" data-tpl="arrears" data-ids="@arrears" ${pend ? '' : 'disabled'}>${ic('zap', 14)}Arrears Queue</button><button class="btn btn-acc btn-sm" data-act="feeCopy" aria-label="Copy summary">${ic('copy', 14)}<span>Copy<span class="max-sm:hidden"> Summary</span></span></button>
      <button class="btn btn-s btn-sm" data-act="openOutlook">${ic('trending-up', 14)}Outlook</button>
      <button class="btn btn-s btn-sm" data-act="openMatch">${ic('landmark', 14)}Statement</button>
      <button class="btn btn-s btn-sm" data-act="openLab">${ic('flask-conical', 14)}Price lab</button></div>
    <div class="relative mt-3">${ic('search', 15, 'pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-faint')}<input class="field !pl-10" type="search" placeholder="Search name, mobile, seat #…" value="${q}" data-input="feeSearch" aria-label="Search fees"></div>
    <div class="panel mt-3"><div class="flex flex-wrap items-center gap-x-3 gap-y-2"><label class="flex items-center gap-2 text-[13px] font-bold">Due Day:<select class="min-h-[36px] rounded-xl border border-acc-bd bg-acc-bg px-2.5 pr-7 text-[13px] font-bold text-acc-fg outline-none" data-change="feeDue">${options(Array.from({ length: 28 }, (_, i) => [i + 1, ord(i + 1)]), S.settings.feeDueDay)}</select></label>
        <label class="flex items-center gap-2 text-[13px] font-bold">Year:<select class="field field-sm !w-auto" data-change="feeYear">${options(years.map((y) => [y, y]), year)}</select></label>
        <div class="ml-auto flex flex-wrap gap-1.5"><span class="chip chip-bad">${cnt('ARREARS')} Arrears</span>${cnt('DUE') ? html`<span class="chip chip-warn">${cnt('DUE')} Due</span>` : ''}<span class="chip chip-info">${cnt('ADVANCE')} Adv</span><span class="chip chip-ok">${cnt('PAID')} Paid</span></div></div>
      <div class="mt-2.5 flex items-center gap-1.5"><button class="btn btn-s btn-sm !px-2.5" data-act="feeSlide" data-d="-1" aria-label="Slide months left">${ic('chevron-left', 16)}</button>
        <div id="monthRow" class="no-scrollbar flex flex-1 gap-1.5 overflow-x-auto py-0.5" role="group" aria-label="Month">${[['all', 'All'], ...MN.map((m, i) => [i + 1, m])].map(([v, l]) => html`<button class="fchip !px-3.5 !py-2 ${month === v ? 'on' : ''}" data-act="feeMonth" data-m="${v}" aria-pressed="${String(month === v)}">${l}</button>`)}</div>
        <button class="btn btn-s btn-sm !px-2.5" data-act="feeSlide" data-d="1" aria-label="Slide months right">${ic('chevron-right', 16)}</button></div></div>
    <div class="no-scrollbar -mx-3.5 mt-3 flex gap-1.5 overflow-x-auto px-3.5 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0">${CHIPS.map(([k, l, t]) => html`<button class="fchip !px-4 !py-2.5 ${t} ${filter === k ? 'on' : ''}" data-act="feeFilter" data-f="${k}">${l}</button>`)}</div>
    <div id="feeBody" class="mt-4">${body()}</div>
    ${recent.length ? html`${sectionTitle('Recent receipts')}<div class="card divide-y divide-line">${recent.map(({ s, p }) => html`<div class="flex items-center gap-3 px-3.5 py-2.5 ${p.voided ? 'opacity-60' : ''}"><div class="min-w-0 flex-1"><div class="flex items-center gap-2 text-[13px] font-bold"><span class="pii truncate ${p.voided ? 'line-through' : ''}">${s.name}</span>${p.voided ? html`<span class="chip chip-bad">Void</span>` : ''}</div><div class="muted">${fmtDay(p.date)} · ${p.mode} · ${p.receiptNo}${p.discount > 0 ? ` · ${inr(p.discount)} discount` : ''}</div></div><span class="text-[13px] font-extrabold ${p.voided ? 'line-through' : ''}">${inr(p.amount)}</span>${p.voided ? '' : html`<button class="btn btn-g btn-xs" data-act="receiptShare" data-id="${s.id}" data-pid="${p.id}" aria-label="Share receipt">${ic('share-2', 14)}</button><button class="btn btn-g btn-xs" data-act="receiptPdf" data-id="${s.id}" data-pid="${p.id}" aria-label="Receipt as PDF">${ic('file-text', 14)}</button>`}</div>`)}</div>` : ''}</section>`;
}

/* ---------- seat sheet, export, summary ---------- */
const seatSheet = (n) => { const xs = data().seats.get(n) || [];
  return html`${sheetHead(`Seat #${n} fees`, label())}${xs.length ? html`<div class="space-y-3">${xs.map(card)}</div>` : empty('armchair', 'Nobody on this seat', 'No student has this seat in the chosen period.')}`; };
function rows() { const { hit } = data(); return hit.filter((x) => filter === 'ALL' || x.st === filter).sort((a, b) => b.arrAmt - a.arrAmt || a.s.name.localeCompare(b.s.name)); }
register({
  feeView: (d) => { view = d.v; lsSet('saavli.feeView', view); limit = 30; rerender(); },
  feeFilter: (d) => { filter = d.f; limit = 30; rerender(); },
  feeMonth: (d) => { month = d.m === 'all' ? 'all' : Number(d.m); limit = 30; rerender(); },
  feeSlide: (d) => { const r = document.getElementById('monthRow'); if (r) r.scrollBy({ left: Number(d.d) * 220, behavior: 'smooth' }); },
  feeMore: () => { limit += 30; const b = document.getElementById('feeBody'); if (b) b.innerHTML = String(body()); },
  feeSeat: (d) => openSheet(() => seatSheet(Number(d.seat)), { live: true, push: true }),
  feeExport: () => downloadText(`saavli-fees-${stamp()}.csv`, toCSV([['Name', 'Mobile', 'Seats', 'Exam', 'Fee per month', 'Status', 'Pending months', 'Pending amount', 'Total paid', 'Period'],
    ...rows().map((x) => [x.s.name, x.s.phone, [...new Set(x.s.slots.map((y) => `#${y.seat}`))].join(' '), x.s.exam, x.f.fee, GT[x.st][3], x.arr.map((r) => r.ym).join(' '), x.arrAmt, x.f.totalPaid, label()])]), 'text/csv'),
  feeCopy: () => { const { all } = data(), owing = all.filter((x) => x.st === 'ARREARS').sort((a, b) => b.arrAmt - a.arrAmt), col = sum(allPayments().filter(({ p }) => p.date.startsWith(stamp())), ({ p }) => p.amount);
    copyText([`${S.settings.hallName} — fees summary (${label()})`, `Collected: ${inr(col)}`, `Arrears: ${inr(sum(owing, (x) => x.arrAmt))} from ${plural(owing.length, 'student')}`, `Advance: ${all.filter((x) => x.st === 'ADVANCE').length} · Up to date: ${all.filter((x) => x.st === 'PAID').length}`,
      ...(owing.length ? ['', 'Highest dues:', ...owing.slice(0, 8).map((x, i) => `${i + 1}. ${x.s.name} (${[...new Set(x.s.slots.map((y) => `#${y.seat}`))].join(', ')}) ${inr(x.arrAmt)}`)] : [])].join('\n'), 'Summary copied'); },
  openDues: (d) => { filter = d.f || 'ARREARS'; q = ''; view = 'list'; month = 'all'; year = Number(curYm().slice(0, 4)); limit = 30; go('fees'); },
});
inputs.feeSearch = (el) => { q = el.value.trim(); limit = 30; const b = document.getElementById('feeBody'); if (b) b.innerHTML = String(body()); };
inputs.feeYear = (el) => { year = Number(el.value); limit = 30; rerender(); };
inputs.feeDue = (el) => saveSettings({ feeDueDay: Number(el.value) }, `Fee due day set to the ${ord(Number(el.value))}`);
export default { id: 'fees', label: 'Fees', icon: 'indian-rupee', render, after: () => { const on = document.querySelector('#monthRow .on'); if (on) on.scrollIntoView({ inline: 'center', block: 'nearest' }); }, badge: () => activeStudents().filter((s) => feeSummary(s).status === 'ARREARS').length };
