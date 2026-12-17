// revenue.js - money over time. Cash view (by payment date) or earned view (by the month each rupee pays for),
// expenses, profit, member growth, payment mix, exam mix, plus CSV exports. V3 bucketed a multi-month payment into
// its first month; here every rupee lands in the month it actually pays for.
import { html, inr, rupee, curYm, sum, toCSV, downloadText, todayStr } from '../util.js';
import { S } from '../store.js';
import { allPayments, allExpenses, inSpell, yearOptions, monthlyRunRate, feeSummary } from '../engine.js';
import { ic, register, inputs, rerender } from '../ui.js';
import { statTile, sectionTitle } from '../parts.js';

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], pad = (n) => String(n).padStart(2, '0');
let rv = { year: Number(curYm().slice(0, 4)), basis: 'cash' }, charts = [];

function series() {
  const pays = allPayments(), exps = allExpenses();
  return MON.map((label, i) => {
    const ym = `${rv.year}-${pad(i + 1)}`, cash = sum(pays.filter(({ p }) => p.date.startsWith(ym)), ({ p }) => p.amount), earned = sum(pays, ({ p }) => (p.alloc && p.alloc[ym]) || 0);
    const exp = sum(exps.filter((e) => e.date.startsWith(ym)), (e) => e.amount), rev = rv.basis === 'cash' ? cash : earned;
    return { ym, label, cash, earned, exp, rev, net: rev - exp, joins: S.students.reduce((a, s) => a + s.spells.filter((sp) => sp.from === ym).length, 0), exits: S.students.reduce((a, s) => a + s.spells.filter((sp) => sp.to === ym).length, 0), active: S.students.filter((s) => inSpell(s, ym)).length };
  });
}
const rgb = (n, a = 1) => `rgba(${getComputedStyle(document.documentElement).getPropertyValue(`--${n}`).trim().split(/\s+/).join(',')},${a})`;

function render() {
  const rows = series(), now = curYm(), upto = rows.filter((r) => r.ym <= now), totalRev = sum(rows, (r) => r.rev), totalExp = sum(rows, (r) => r.exp), best = rows.reduce((b, r) => (r.rev > b.rev ? r : b), rows[0]);
  const modes = ['Cash', 'UPI', 'Bank', 'Other'].map((m) => [m, sum(allPayments().filter(({ p }) => p.date.startsWith(String(rv.year)) && p.mode === m), ({ p }) => p.amount)]).filter(([, v]) => v > 0);
  return html`<div class="space-y-3">
    <div class="flex flex-wrap items-center gap-2"><div class="seg" role="tablist" aria-label="Revenue basis">${[['cash', 'Cash received'], ['earned', 'Fees earned']].map(([k, l]) => html`<button class="${rv.basis === k ? 'on' : ''}" role="tab" aria-selected="${rv.basis === k}" data-act="rvBasis" data-b="${k}">${l}</button>`)}</div>
      <select class="field field-sm !w-24" data-change="rvYear" aria-label="Year">${yearOptions().map((y) => html`<option ${rv.year === y ? 'selected' : ''}>${y}</option>`)}</select>
      <button class="btn btn-s btn-sm ml-auto" data-act="printReport" data-ym="${curYm()}">${ic('printer', 14)}Report</button></div>
    <p class="muted px-1">${rv.basis === 'cash' ? 'Counted on the day the money arrived.' : 'Counted in the month each rupee pays for, so an advance for March appears in March.'}</p>
    <div class="grid grid-cols-2 gap-2 lg:grid-cols-4">${statTile(`Revenue ${rv.year}`, rupee(totalRev), `avg ${inr(upto.length ? totalRev / upto.length : 0)}/month`, 'border-ok-bd bg-ok-bg')}${statTile('Expenses', rupee(totalExp), `${totalRev ? Math.round((totalExp / totalRev) * 100) : 0}% of revenue`)}
      ${statTile('Net profit', rupee(totalRev - totalExp), totalRev - totalExp >= 0 ? 'after expenses' : 'running at a loss', totalRev - totalExp < 0 ? 'border-bad-bd bg-bad-bg' : '')}${statTile('Monthly run-rate', rupee(monthlyRunRate()), `best month ${best.rev ? best.label : '-'} ${best.rev ? inr(best.rev) : ''}`)}</div>
    <div class="card p-3.5"><div class="mb-2 text-[13px] font-bold">Revenue, expenses and net</div><div class="relative h-56"><canvas id="chRev" role="img" aria-label="Monthly revenue, expenses and net profit"></canvas></div></div>
    <div class="grid gap-3 lg:grid-cols-2"><div class="card p-3.5"><div class="mb-2 text-[13px] font-bold">Active students</div><div class="relative h-44"><canvas id="chMem" role="img" aria-label="Active students per month"></canvas></div></div>
      <div class="card p-3.5"><div class="mb-2 text-[13px] font-bold">How people pay</div>${modes.length ? html`<div class="relative mx-auto h-44 max-w-[260px]"><canvas id="chMode" role="img" aria-label="Payment mode split"></canvas></div>` : html`<div class="muted py-10 text-center">No payments in ${rv.year}</div>`}</div></div>
    ${sectionTitle('Month by month')}<div class="card overflow-x-auto"><table class="w-full min-w-[520px] text-right text-[12px] tnum"><thead class="text-[10px] uppercase text-faint"><tr class="border-b border-line"><th class="p-2 text-left">Month</th><th class="p-2">Revenue</th><th class="p-2">Expenses</th><th class="p-2">Net</th><th class="p-2">Joined</th><th class="p-2">Left</th><th class="p-2">Active</th></tr></thead>
      <tbody>${rows.map((r) => html`<tr class="border-b border-line/60 ${r.ym === now ? 'bg-acc-bg/60' : ''}"><td class="p-2 text-left font-bold">${r.label}</td><td class="money p-2">${inr(r.rev)}</td><td class="money p-2 text-bad-fg">${r.exp ? inr(r.exp) : '-'}</td><td class="money p-2 font-bold ${r.net < 0 ? 'text-bad-fg' : ''}">${r.rev || r.exp ? inr(r.net) : '-'}</td><td class="p-2">${r.joins || '-'}</td><td class="p-2">${r.exits || '-'}</td><td class="p-2">${r.active || '-'}</td></tr>`)}</tbody></table></div>
    ${sectionTitle('Export your data')}<div class="grid grid-cols-1 gap-2 sm:grid-cols-3"><button class="btn btn-s" data-act="exportCsv" data-what="payments">${ic('download', 16)}Payments register</button><button class="btn btn-s" data-act="exportCsv" data-what="students">${ic('download', 16)}Students</button><button class="btn btn-s" data-act="exportCsv" data-what="monthly">${ic('download', 16)}Month by month</button></div></div>`;
}
function draw() {
  charts.forEach((c) => c.destroy()); charts = [];
  if (typeof Chart === 'undefined') return;
  const rows = series(), ink = rgb('mute'), grid = rgb('line', 0.8), base = { responsive: true, maintainAspectRatio: false, animation: false, plugins: { legend: { labels: { color: ink, boxWidth: 10, font: { size: 11 } } }, tooltip: { callbacks: { label: (c) => ` ${c.dataset.label}: ₹${Math.round(c.parsed.y ?? c.parsed).toLocaleString('en-IN')}` } } } };
  const axes = (fmt) => ({ x: { ticks: { color: ink, font: { size: 10 } }, grid: { display: false } }, y: { beginAtZero: true, ticks: { color: ink, font: { size: 10 }, callback: fmt || ((v) => (v >= 1000 ? `${v / 1000}k` : v)) }, grid: { color: grid } } });
  const el = (id) => document.getElementById(id), mk = (id, cfg) => { const c = el(id); if (c) charts.push(new Chart(c, cfg)); };
  mk('chRev', { type: 'bar', data: { labels: rows.map((r) => r.label), datasets: [{ label: 'Revenue', data: rows.map((r) => r.rev), backgroundColor: rgb('acc', 0.85), borderRadius: 4 }, { label: 'Expenses', data: rows.map((r) => r.exp), backgroundColor: rgb('bad', 0.7), borderRadius: 4 }, { type: 'line', label: 'Net', data: rows.map((r) => r.net), borderColor: rgb('ok'), backgroundColor: rgb('ok'), tension: 0.3, pointRadius: 2 }] }, options: { ...base, scales: axes() } });
  mk('chMem', { type: 'line', data: { labels: rows.map((r) => r.label), datasets: [{ label: 'Active students', data: rows.map((r) => r.active), borderColor: rgb('info'), backgroundColor: rgb('info', 0.15), fill: true, tension: 0.3, pointRadius: 2 }] }, options: { ...base, plugins: { legend: { display: false }, tooltip: { callbacks: { label: (c) => ` ${c.parsed.y} students` } } }, scales: axes((v) => v) } });
  const modes = ['Cash', 'UPI', 'Bank', 'Other'].map((m) => [m, sum(allPayments().filter(({ p }) => p.date.startsWith(String(rv.year)) && p.mode === m), ({ p }) => p.amount)]).filter(([, v]) => v > 0);
  mk('chMode', { type: 'doughnut', data: { labels: modes.map(([m]) => m), datasets: [{ data: modes.map(([, v]) => v), backgroundColor: [rgb('acc'), rgb('info'), rgb('ok'), rgb('mute')], borderWidth: 0 }] }, options: { ...base, cutout: '62%', plugins: { legend: { position: 'right', labels: { color: ink, boxWidth: 10, font: { size: 11 } } }, tooltip: { callbacks: { label: (c) => ` ${c.label}: ₹${c.parsed.toLocaleString('en-IN')}` } } } } });
}
const csv = {
  payments: () => ['Receipt,Date,Student,Mobile,Months,Amount,Mode,Received by,Status,Note'.split(','), ...allPayments(true).sort((a, b) => a.p.date.localeCompare(b.p.date)).map(({ s, p }) => [p.receiptNo, p.date, s.name, s.phone, p.months.join(' '), p.amount, p.mode, p.by || '', p.voided ? `VOID: ${p.voidReason || ''}` : 'OK', p.note || ''])],
  students: () => ['Name,Mobile,Parent,Parent mobile,Exam,Status,Seats,Monthly fee,Fee status,Pending amount,Joined,Left'.split(','), ...S.students.map((s) => { const f = feeSummary(s); return [s.name, s.phone, s.parentName, s.parentPhone, s.exam, s.status, s.slots.map((x) => `#${x.seat} ${x.start}-${x.end}`).join(' | '), f.fee, f.status, f.arrearsAmt, s.createdAt, s.leftDate]; })],
  monthly: () => [['Month', 'Cash received', 'Fees earned', 'Expenses', 'Net (selected basis)', 'Joined', 'Left', 'Active'], ...series().map((r) => [r.ym, r.cash, r.earned, r.exp, r.net, r.joins, r.exits, r.active])],
};
register({
  rvBasis: (d) => { rv.basis = d.b; rerender(); },
  exportCsv: (d) => { downloadText(`saavli-${d.what}-${todayStr()}.csv`, toCSV(csv[d.what]()), 'text/csv'); },
});
inputs.rvYear = (el) => { rv.year = Number(el.value); rerender(); };
export default { id: 'revenue', label: 'Revenue', icon: 'chart-column', render, after: draw };
