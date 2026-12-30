// revenue.js - the Revenue tab in the V3 style: four tinted tiles (collected, expenses, net surplus, receivable), tappable
// payment and expense sheets, a green/red monthly chart and a month-by-month ledger with a drill-down per month.
// Cash view counts money on the day it arrived; earned view counts each rupee in the month it pays for (V3 put a
// multi-month payment into its first month, here every rupee lands where it belongs).
import { html, raw, inr, rupee, curYm, sum, pct, plural, fmtDate, ymLabelFull, ymRunsLabel, toCSV, downloadText, todayStr, isUtr } from '../util.js';
import { S } from '../store.js';
import { allPayments, allExpenses, inSpell, yearOptions, monthlyRunRate, feeSummary, monthDueCollected, earnedIn, depositsHeld } from '../engine.js';
import { ic, register, inputs, rerender, openSheet, sheetHead, empty, options } from '../ui.js';
import { sectionTitle, progress, duesTotal } from '../parts.js';
import { kindLabel } from '../lib/charges.js';

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], pad = (n) => String(n).padStart(2, '0');
const MODES = ['UPI', 'Cash', 'Bank', 'Other'];
let rv = { year: Number(curYm().slice(0, 4)), basis: 'cash', sortExp: 'date' }, pv = { q: '', mode: 'all', limit: 40 }, ev = { limit: 40 }, charts = [];

/* ---------- numbers ---------- */
function series() {
  const pays = allPayments(), exps = allExpenses(), now = curYm();
  return MON.map((label, i) => {
    const ym = `${rv.year}-${pad(i + 1)}`, mp = pays.filter(({ p }) => p.date.startsWith(ym));
    const cash = sum(mp, ({ p }) => p.amount), earned = sum(pays, ({ p }) => earnedIn(p, ym)); // each month earns its fee less the advance discount given for it
    const exp = sum(exps.filter((e) => e.date.startsWith(ym)), (e) => e.amount), rev = rv.basis === 'cash' ? cash : earned;
    const dc = ym <= now ? monthDueCollected(ym) : { due: 0, got: 0 };
    return { ym, label, cash, earned, exp, rev, net: rev - exp, count: mp.length, due: dc.due, got: dc.got, rate: dc.due ? pct(dc.got, dc.due) : null,
      joins: S.students.reduce((a, s) => a + s.spells.filter((sp) => sp.from === ym).length, 0), exits: S.students.reduce((a, s) => a + s.spells.filter((sp) => sp.to === ym).length, 0), active: S.students.filter((s) => inSpell(s, ym)).length };
  });
}
const yearPays = () => allPayments().filter(({ p }) => p.date.startsWith(String(rv.year)));
const yearExps = () => allExpenses().filter((e) => e.date.startsWith(String(rv.year)));
const byMode = (list) => MODES.map((m) => [m, sum(list.filter(({ p }) => p.mode === m), ({ p }) => p.amount)]).filter(([, v]) => v > 0);
const rgb = (n, a = 1) => `rgba(${getComputedStyle(document.documentElement).getPropertyValue(`--${n}`).trim().split(/\s+/).join(',')},${a})`;
/** Ledger money: the rupee sign is dropped on phones (the headers say it) so all six columns fit without scrolling. */
const cellN = (n) => { const t = inr(n), neg = t.startsWith('-'); return html`${neg ? '-' : ''}<span class="max-sm:hidden">₹</span>${t.slice(neg ? 2 : 1)}`; };
const rateTone = (r) => (r === null ? 'text-faint' : r >= 90 ? 'text-ok-fg' : r >= 70 ? 'text-warn-fg' : 'text-bad-fg');

/** A tinted tile; with `act` it is a button (opens a sheet or jumps to the Fees tab). */
const tile = (label, value, sub, tone, act = '', f = '') => {
  const inner = html`<div class="text-[11px] font-extrabold uppercase tracking-wide opacity-80">${label}</div><div class="tnum mt-1 text-[22px] font-extrabold leading-tight">${value}</div><div class="mt-0.5 text-[12px] font-semibold opacity-80">${sub}</div>`;
  return act ? html`<button class="stat text-left transition active:scale-[.98] ${tone}" data-act="${act}" data-f="${f}">${inner}</button>` : html`<div class="stat ${tone}">${inner}</div>`;
};
const T = { ok: 'border-ok-bd bg-ok-bg text-ok-fg', bad: 'border-bad-bd bg-bad-bg text-bad-fg', acc: 'border-acc-bd bg-acc-bg text-acc-fg', info: 'border-info-bd bg-info-bg text-info-fg' };

/* ---------- the screen ---------- */
function render() {
  const rows = series(), now = curYm(), upto = rows.filter((r) => r.ym <= now), pays = yearPays(), exps = yearExps();
  const totalRev = sum(rows, (r) => r.rev), totalExp = sum(rows, (r) => r.exp), net = totalRev - totalExp, margin = totalRev ? Math.round((net / totalRev) * 100) : 0;
  const dueAll = sum(upto, (r) => r.due), gotAll = sum(upto, (r) => r.got), rate = dueAll ? pct(gotAll, dueAll) : null;
  const owed = duesTotal(), dh = depositsHeld(), modes = byMode(pays), given = sum(pays, ({ p }) => (p.discount > 0 ? p.discount : 0)), best = rows.reduce((b, r) => (r.rev > b.rev ? r : b), rows[0]);
  return html`<section class="sec">
    <div class="flex flex-wrap items-start gap-x-3 gap-y-2.5"><div class="min-w-0 flex-1 basis-56"><h2 class="sec-t">Revenue, Collections &amp; Net Surplus (₹)</h2><p class="sec-s">Money in, money out and what is left, month by month.</p></div>
      <div class="flex w-full items-center gap-2 sm:w-auto"><select class="field field-sm flex-1 sm:!w-24 sm:flex-none" data-change="rvYear" aria-label="Year">${options(yearOptions().map((y) => [y, y]), rv.year)}</select><button class="btn btn-d btn-sm flex-1 sm:flex-none" data-act="rvExport">${ic('download', 14)}Export</button></div></div>
    <div class="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5"><div class="seg" role="tablist" aria-label="Revenue basis">${[['cash', 'Cash received'], ['earned', 'Fees earned']].map(([k, l]) => html`<button class="${rv.basis === k ? 'on' : ''}" role="tab" aria-selected="${String(rv.basis === k)}" data-act="rvBasis" data-b="${k}">${l}</button>`)}</div>
      <p class="muted min-w-0 flex-1 basis-48">${rv.basis === 'cash' ? 'Counted on the day the money arrived.' : 'Counted in the month each rupee pays for, so an advance for March shows in March.'}</p></div>
    <div class="mt-3 grid grid-cols-2 gap-2.5 lg:grid-cols-4">
      ${tile(rv.basis === 'cash' ? 'Fees collected' : 'Fees earned', rupee(totalRev), rv.basis === 'cash' ? html`${plural(pays.length, 'payment')} (tap to view)` : `Paid for ${rv.year} (tap for payments)`, T.ok, 'rvPays')}
      ${tile('Logged expenses', rupee(totalExp), 'Services & bills (tap to sort)', T.bad, 'rvExps')}
      ${tile('Net surplus', rupee(net), net < 0 ? 'Running at a loss' : 'Collected minus expenses', net < 0 ? T.bad : T.acc)}
      ${tile('Pending arrears', rupee(owed.amt), owed.n ? html`Receivable · ${plural(owed.n, 'student')}` : 'Receivable · all clear', T.info, 'openDues', 'ARREARS')}</div>
    <div class="mt-3 flex flex-wrap gap-1.5">${modes.map(([m, v]) => html`<span class="chip ${m === 'UPI' ? 'chip-info' : m === 'Cash' ? 'chip-ok' : 'chip-acc'} !px-3 !py-1.5 !text-[12px]">${m}: ${rupee(v)}</span>`)}
      <span class="chip ${margin >= 0 ? 'chip-warn' : 'chip-bad'} !px-3 !py-1.5 !text-[12px]">Net margin: ${totalRev ? `${margin}%` : '-'}</span><span class="chip chip-mute !px-3 !py-1.5 !text-[12px]">Collection rate: ${rate === null ? '-' : `${rate}%`}</span>${given ? html`<span class="chip chip-mute !px-3 !py-1.5 !text-[12px]">Advance discounts given: ${rupee(given)}</span>` : ''}${dh.total > 0 ? html`<button class="chip chip-info max-w-full !whitespace-normal !px-3 !py-1.5 !text-left !text-[12px]" data-act="depList">${ic('piggy-bank', 12)}<span class="min-w-0">Deposits held, not income: ${rupee(dh.total)} · ${plural(dh.n, 'student')}</span></button>${dh.leftN ? html`<button class="chip chip-warn !px-3 !py-1.5 !text-[12px]" data-act="depList">${dh.leftN} left, to settle</button>` : ''}` : ''}</div>
    <p class="muted mt-2 px-0.5">Monthly run-rate ${rupee(monthlyRunRate())}${best.rev ? html` · best month ${best.label} ${rupee(best.rev)}` : ''}</p>
    <div class="card mt-3 p-3.5"><div class="mb-2 text-[13px] font-bold">Monthly Revenue vs Expenses</div><div class="relative h-56"><canvas id="chRev" role="img" aria-label="Monthly revenue against expenses with the net line"></canvas></div></div>
    ${sectionTitle('Month-by-Month Revenue Ledger', html`<span class="whitespace-nowrap text-[12px] font-extrabold text-faint">in ₹</span>`)}
    <div class="card overflow-x-auto"><table class="w-full text-right text-[11px] tnum sm:min-w-[540px] sm:text-[12px]"><thead class="text-[9.5px] uppercase text-faint sm:text-[10px]"><tr class="border-b border-line"><th class="sticky left-0 bg-card px-1.5 py-2.5 text-left sm:p-2.5">Month</th><th class="whitespace-nowrap px-1.5 py-2.5 sm:p-2.5">Collected</th><th class="whitespace-nowrap px-1.5 py-2.5 sm:p-2.5">Expenses</th><th class="whitespace-nowrap px-1.5 py-2.5 sm:p-2.5">Net</th><th class="whitespace-nowrap px-1.5 py-2.5 sm:p-2.5">Margin</th><th class="whitespace-nowrap px-1.5 py-2.5 sm:p-2.5">Coll %</th></tr></thead>
      <tbody>${rows.map((r) => html`<tr class="border-b border-line/60 ${r.ym === now ? 'bg-acc-bg' : ''}"><td class="sticky left-0 px-1.5 py-2.5 text-left sm:p-2.5 ${r.ym === now ? 'bg-acc-bg' : 'bg-card'}"><button class="font-bold text-acc-fg underline decoration-dotted underline-offset-4" data-act="rvMonth" data-ym="${r.ym}" aria-label="Open ${r.label} ledger">${r.label}</button></td>
        <td class="money px-1.5 py-2.5 sm:p-2.5">${r.rev ? cellN(r.rev) : '-'}</td><td class="money px-1.5 py-2.5 text-bad-fg sm:p-2.5">${r.exp ? cellN(r.exp) : '-'}</td><td class="money px-1.5 py-2.5 font-bold sm:p-2.5 ${r.net < 0 ? 'text-bad-fg' : ''}">${r.rev || r.exp ? cellN(r.net) : '-'}</td>
        <td class="px-1.5 py-2.5 sm:p-2.5 ${r.net < 0 ? 'text-bad-fg' : 'text-mute'}">${r.rev ? `${Math.round((r.net / r.rev) * 100)}%` : '-'}</td><td class="px-1.5 py-2.5 font-bold sm:p-2.5 ${rateTone(r.rate)}">${r.rate === null ? '-' : `${r.rate}%`}</td></tr>`)}</tbody>
      <tfoot><tr class="bg-card2 font-extrabold"><td class="sticky left-0 bg-card2 px-1.5 py-2.5 text-left sm:p-2.5">${rv.year}</td><td class="money px-1.5 py-2.5 sm:p-2.5">${cellN(totalRev)}</td><td class="money px-1.5 py-2.5 text-bad-fg sm:p-2.5">${cellN(totalExp)}</td><td class="money px-1.5 py-2.5 sm:p-2.5 ${net < 0 ? 'text-bad-fg' : ''}">${cellN(net)}</td><td class="px-1.5 py-2.5 sm:p-2.5">${totalRev ? `${margin}%` : '-'}</td><td class="px-1.5 py-2.5 sm:p-2.5 ${rateTone(rate)}">${rate === null ? '-' : `${rate}%`}</td></tr></tfoot></table></div>
    ${sectionTitle('Members & payment mix')}
    <div class="grid gap-3 lg:grid-cols-2"><div class="card min-w-0 p-3.5"><div class="mb-2 text-[13px] font-bold">Active students</div><div class="relative h-44"><canvas id="chMem" role="img" aria-label="Active students per month"></canvas></div></div>
      <div class="card min-w-0 p-3.5"><div class="mb-2 text-[13px] font-bold">How people pay</div>${modes.length ? html`<div class="relative mx-auto h-44 max-w-[260px]"><canvas id="chMode" role="img" aria-label="Payment mode split"></canvas></div>` : html`<div class="muted py-10 text-center">No payments in ${rv.year}</div>`}</div></div></section>`;
}
function draw() {
  charts.forEach((c) => c.destroy()); charts = [];
  if (typeof Chart === 'undefined') return;
  const rows = series(), ink = rgb('mute'), grid = rgb('line', 0.8), base = { responsive: true, maintainAspectRatio: false, animation: false, plugins: { legend: { labels: { color: ink, boxWidth: 10, font: { size: 11 } } }, tooltip: { callbacks: { label: (c) => ` ${c.dataset.label}: ₹${Math.round(c.parsed.y ?? c.parsed).toLocaleString('en-IN')}` } } } };
  const axes = (fmt) => ({ x: { ticks: { color: ink, font: { size: 10 } }, grid: { display: false } }, y: { beginAtZero: true, ticks: { color: ink, font: { size: 10 }, callback: fmt || ((v) => (v >= 1000 ? `${v / 1000}k` : v)) }, grid: { color: grid } } });
  const el = (id) => document.getElementById(id), mk = (id, cfg) => { const c = el(id); if (c) charts.push(new Chart(c, cfg)); };
  mk('chRev', { type: 'bar', data: { labels: rows.map((r) => r.label), datasets: [{ label: 'Revenue', data: rows.map((r) => r.rev), backgroundColor: rgb('ok', 0.85), borderRadius: 4 }, { label: 'Expenses', data: rows.map((r) => r.exp), backgroundColor: rgb('bad', 0.8), borderRadius: 4 }, { type: 'line', label: 'Net', data: rows.map((r) => r.net), borderColor: rgb('acc'), backgroundColor: rgb('acc'), tension: 0.3, pointRadius: 2, borderWidth: 2 }] }, options: { ...base, scales: axes() } });
  mk('chMem', { type: 'line', data: { labels: rows.map((r) => r.label), datasets: [{ label: 'Active students', data: rows.map((r) => r.active), borderColor: rgb('info'), backgroundColor: rgb('info', 0.15), fill: true, tension: 0.3, pointRadius: 2 }] }, options: { ...base, plugins: { legend: { display: false }, tooltip: { callbacks: { label: (c) => ` ${c.parsed.y} students` } } }, scales: axes((v) => v) } });
  const modes = byMode(yearPays());
  mk('chMode', { type: 'doughnut', data: { labels: modes.map(([m]) => m), datasets: [{ data: modes.map(([, v]) => v), backgroundColor: [rgb('info'), rgb('ok'), rgb('acc'), rgb('mute')], borderWidth: 0 }] }, options: { ...base, cutout: '62%', plugins: { legend: { position: 'right', labels: { color: ink, boxWidth: 10, font: { size: 11 } } }, tooltip: { callbacks: { label: (c) => ` ${c.label}: ₹${c.parsed.toLocaleString('en-IN')}` } } } } });
}

/* ---------- sheets ---------- */
const payRow = ({ s, p }) => { const ms = Object.keys(p.alloc || {}).length ? Object.keys(p.alloc).sort() : p.months || [];
  return html`<button class="flex w-full items-center gap-3 px-3.5 py-2.5 text-left transition hover:bg-card2" data-act="openStudent" data-id="${s.id}"><span class="min-w-0 flex-1"><span class="pii block truncate text-[13px] font-bold">${s.name}</span><span class="muted block">${fmtDate(p.date)} · ${p.mode}${kindLabel(p) ? ` · ${kindLabel(p)}` : ms.length ? ` · ${ymRunsLabel(ms)}` : ''}${p.discount > 0 ? ` · ${inr(p.discount)} discount` : ''}</span></span><span class="money text-[13px] font-extrabold">${inr(p.amount)}</span></button>`; };
const expRow = (e) => html`<div class="flex items-center gap-3 px-3.5 py-2.5"><div class="min-w-0 flex-1"><div class="truncate text-[13px] font-bold">${e.service}</div><div class="muted truncate">${fmtDate(e.date)} · ${e.mode || 'Cash'}${e.note ? ` · ${e.note}` : ''}</div></div><span class="money text-[13px] font-extrabold text-bad-fg">${inr(e.amount)}</span></div>`;

function payBody() {
  const t = pv.q.toLowerCase(), all = yearPays(), counts = (m) => all.filter(({ p }) => m === 'all' || p.mode === m).length;
  const list = all.filter(({ s, p }) => (pv.mode === 'all' || p.mode === pv.mode) && (!t || `${s.name} ${p.receiptNo || ''} ${s.phone || ''} ${p.ref || ''} ${p.payer || ''}`.toLowerCase().includes(t))).sort((a, b) => b.p.date.localeCompare(a.p.date) || String(b.p.receiptNo || '').localeCompare(String(a.p.receiptNo || '')));
  return html`<div class="no-scrollbar mb-3 flex gap-1.5 overflow-x-auto">${['all', ...MODES].filter((m) => m === 'all' || counts(m)).map((m) => html`<button class="fchip ${pv.mode === m ? 'on' : ''}" data-act="rvPayMode" data-m="${m}">${m === 'all' ? 'All' : m} (${counts(m)})</button>`)}</div>
    <div class="muted mb-2 px-1">${plural(list.length, 'payment')} · ${rupee(sum(list, ({ p }) => p.amount))}</div>
    ${list.length ? html`<div class="card divide-y divide-line overflow-hidden">${list.slice(0, pv.limit).map(payRow)}</div>${list.length > pv.limit ? html`<button class="btn btn-s btn-block mt-3" data-act="rvPayMore">Show ${Math.min(40, list.length - pv.limit)} more (${list.length - pv.limit} hidden)</button>` : ''}` : empty('receipt', 'No payments found', 'Try another mode or search.')}`;
}
const paySheet = () => html`${sheetHead(`Fees collected ${rv.year}`, 'Every payment received this year, newest first')}
  <div class="relative mb-3">${ic('search', 15, 'pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-faint')}<input class="field !pl-10" type="search" placeholder="Search name, mobile, receipt or UTR…" value="${pv.q}" data-input="rvPaySearch" aria-label="Search payments"></div><div id="rvPayBody">${payBody()}</div>`;

function expBody() {
  const list = yearExps(), total = sum(list, (e) => e.amount), by = {};
  for (const e of list) { const c = (by[e.service] ||= { service: e.service, n: 0, amt: 0 }); c.n++; c.amt += e.amount; }
  const cats = Object.values(by).sort((a, b) => b.amt - a.amt), top = cats[0] ? cats[0].amt : 0;
  const sorted = [...list].sort(rv.sortExp === 'amount' ? (a, b) => b.amount - a.amount : rv.sortExp === 'service' ? (a, b) => a.service.localeCompare(b.service) || b.date.localeCompare(a.date) : (a, b) => b.date.localeCompare(a.date));
  if (!list.length) return empty('wallet', 'No expenses logged', `Nothing recorded for ${rv.year}. Add bills and services from the Calendar.`);
  return html`<div class="muted mb-2 px-1">${plural(list.length, 'entry', 'entries')} · ${rupee(total)}</div>
    <div class="card mb-3 space-y-2.5 p-3.5">${cats.map((c) => html`<div><div class="flex items-baseline justify-between gap-3 text-[13px]"><span class="truncate font-bold">${c.service}</span><span class="shrink-0"><span class="money font-extrabold">${inr(c.amt)}</span> <span class="text-mute">· ${pct(c.amt, total)}%</span></span></div><div class="mt-1">${progress(c.amt, top, 'bg-rose-500')}</div></div>`)}</div>
    <div class="seg mb-3" role="tablist" aria-label="Sort expenses">${[['date', 'Latest'], ['amount', 'Highest'], ['service', 'Category']].map(([k, l]) => html`<button class="${rv.sortExp === k ? 'on' : ''}" role="tab" aria-selected="${String(rv.sortExp === k)}" data-act="rvSort" data-s="${k}">${l}</button>`)}</div>
    <div class="card divide-y divide-line overflow-hidden">${sorted.slice(0, ev.limit).map(expRow)}</div>${sorted.length > ev.limit ? html`<button class="btn btn-s btn-block mt-3" data-act="rvExpMore">Show ${Math.min(40, sorted.length - ev.limit)} more (${sorted.length - ev.limit} hidden)</button>` : ''}`;
}
const expSheet = () => html`${sheetHead(`Logged expenses ${rv.year}`, 'Services and bills, by category and entry')}<div id="rvExpBody">${expBody()}</div>`;

function monthSheet(ym) {
  const [y, m] = ym.split('-').map(Number), pays = allPayments().filter(({ p }) => p.date.startsWith(ym)).sort((a, b) => b.p.date.localeCompare(a.p.date)), exps = allExpenses().filter((e) => e.date.startsWith(ym)).sort((a, b) => b.date.localeCompare(a.date));
  const col = sum(pays, ({ p }) => p.amount), ex = sum(exps, (e) => e.amount), net = col - ex, dc = ym <= curYm() ? monthDueCollected(ym) : { due: 0, got: 0 }, rate = dc.due ? pct(dc.got, dc.due) : null;
  const joined = S.students.filter((s) => s.spells.some((sp) => sp.from === ym)).length, left = S.students.filter((s) => s.spells.some((sp) => sp.to === ym)).length, active = S.students.filter((s) => inSpell(s, ym)).length;
  return html`${sheetHead(ymLabelFull(ym), 'Revenue ledger for the month')}
    <div class="grid grid-cols-2 gap-2.5">${tile('Collected', rupee(col), plural(pays.length, 'payment'), T.ok)}${tile('Expenses', rupee(ex), plural(exps.length, 'entry', 'entries'), T.bad)}${tile('Net surplus', rupee(net), col ? `${Math.round((net / col) * 100)}% margin` : 'No collections', net < 0 ? T.bad : T.acc)}${tile('Collection rate', rate === null ? '-' : `${rate}%`, dc.due ? html`${rupee(dc.got)} of ${rupee(dc.due)}` : 'Nothing due', T.info)}</div>
    <div class="mt-3 flex flex-wrap gap-1.5">${byMode(pays).map(([k, v]) => html`<span class="chip chip-mute !px-3 !py-1.5 !text-[12px]">${k}: ${rupee(v)}</span>`)}<span class="chip chip-seat !px-3 !py-1.5 !text-[12px]">${active} active</span>${joined ? html`<span class="chip chip-ok !px-3 !py-1.5 !text-[12px]">+${joined} joined</span>` : ''}${left ? html`<span class="chip chip-bad !px-3 !py-1.5 !text-[12px]">${left} left</span>` : ''}</div>
    ${sectionTitle('Payments')}${pays.length ? html`<div class="card divide-y divide-line overflow-hidden">${pays.slice(0, 25).map(payRow)}</div>${pays.length > 25 ? html`<p class="muted mt-2 px-1">Showing the latest 25 of ${pays.length}. Open Fees collected for the full list.</p>` : ''}` : html`<div class="muted px-1">No payments received in ${MON[m - 1]} ${y}.</div>`}
    ${sectionTitle('Expenses')}${exps.length ? html`<div class="card divide-y divide-line overflow-hidden">${exps.map(expRow)}</div>` : html`<div class="muted px-1">No expenses logged.</div>`}`;
}
const exportSheet = () => {
  const item = (icon, title, text, act, attrs, trail) => html`<button class="flex w-full items-center gap-3 rounded-2xl border border-line bg-card p-3 text-left transition hover:bg-card2 active:scale-[.99]" data-act="${act}" ${raw(attrs)}><span class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-acc-bg text-acc-fg">${ic(icon, 18)}</span><span class="min-w-0 flex-1"><span class="block text-[14px] font-bold">${title}</span><span class="muted block">${text}</span></span>${ic(trail, 16, 'text-faint')}</button>`;
  return html`${sheetHead('Export', 'Download your records or print a report')}<div class="space-y-2">
    ${item('receipt', 'Payments register', 'Every receipt with student, mode and status (CSV)', 'exportCsv', 'data-what="payments"', 'download')}
    ${item('users', 'Students', 'Contacts, seats, fee status and dues (CSV)', 'exportCsv', 'data-what="students"', 'download')}
    ${item('chart-column', `Month by month ${rv.year}`, 'Collected, earned, expenses, net and members (CSV)', 'exportCsv', 'data-what="monthly"', 'download')}
    ${item('printer', 'Monthly report', `Printable summary for ${ymLabelFull(curYm())} (save as PDF)`, 'printReport', `data-ym="${curYm()}"`, 'chevron-right')}</div>`;
};

/* ---------- exports + actions ---------- */
const csv = {
  payments: () => ['Receipt,Date,Student,Mobile,Months,Amount,Mode,Received by,Status,Note,Bank reference'.split(','), ...allPayments(true).sort((a, b) => a.p.date.localeCompare(b.p.date)).map(({ s, p }) => [p.receiptNo, p.date, s.name, s.phone, kindLabel(p) || p.months.join(' '), p.amount, p.mode, p.by || '', p.voided ? `VOID: ${p.voidReason || ''}` : 'OK', p.note || '', isUtr(p.ref) ? p.ref : ''])],
  students: () => ['Name,Mobile,Parent,Parent mobile,Exam,Status,Seats,Monthly fee,Fee status,Pending amount,Joined,Left'.split(','), ...S.students.map((s) => { const f = feeSummary(s); return [s.name, s.phone, s.parentName, s.parentPhone, s.exam, s.status, s.slots.map((x) => `#${x.seat} ${x.start}-${x.end}`).join(' | '), f.fee, f.status, f.arrearsAmt, s.createdAt, s.leftDate]; })],
  monthly: () => [['Month', 'Cash received', 'Fees earned', 'Expenses', 'Net (selected basis)', 'Margin %', 'Collection rate %', 'Joined', 'Left', 'Active'], ...series().map((r) => [r.ym, r.cash, r.earned, r.exp, r.net, r.rev ? Math.round((r.net / r.rev) * 100) : '', r.rate === null ? '' : r.rate, r.joins, r.exits, r.active])],
};
const refresh = (id, fn) => { const b = document.getElementById(id); if (b) b.innerHTML = String(fn()); };
register({
  rvBasis: (d) => { rv.basis = d.b; rerender(); },
  rvPays: () => { pv = { q: '', mode: 'all', limit: 40 }; openSheet(() => paySheet(), { push: true }); },
  rvExps: () => { ev = { limit: 40 }; openSheet(() => expSheet(), { push: true }); },
  rvMonth: (d) => openSheet(() => monthSheet(d.ym), { push: true }),
  rvExport: () => openSheet(() => exportSheet(), { push: true }),
  rvPayMode: (d) => { pv.mode = d.m; pv.limit = 40; refresh('rvPayBody', payBody); },
  rvPayMore: () => { pv.limit += 40; refresh('rvPayBody', payBody); },
  rvSort: (d) => { rv.sortExp = d.s; ev.limit = 40; refresh('rvExpBody', expBody); },
  rvExpMore: () => { ev.limit += 40; refresh('rvExpBody', expBody); },
  exportCsv: (d) => { downloadText(`saavli-${d.what}-${todayStr()}.csv`, toCSV(csv[d.what]()), 'text/csv'); },
});
inputs.rvYear = (el) => { rv.year = Number(el.value); rerender(); };
inputs.rvPaySearch = (el) => { pv.q = el.value.trim(); pv.limit = 40; refresh('rvPayBody', payBody); };
export default { id: 'revenue', label: 'Revenue', icon: 'chart-column', render, after: draw };
