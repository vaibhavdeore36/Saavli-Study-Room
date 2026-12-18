// fees.js - the Fees tab: who owes what, one tap to collect or remind, month collection progress and recent receipts.
import { html, rupee, curYm, ymLabel, ymRunsLabel, fmtDay, plural, phone10 } from '../util.js';
import { S } from '../store.js';
import { activeStudents, feeSummary, monthDueCollected, allPayments } from '../engine.js';
import { ic, register, inputs, rerender, empty, avatar } from '../ui.js';
import { statTile, sectionTitle } from '../parts.js';
import { go } from '../nav.js';
import './collect.js';

let filter = 'ARREARS', q = '';
const CHIPS = [['ARREARS', 'Pending'], ['DUE', 'Due soon'], ['ADVANCE', 'Advance'], ['PAID', 'Paid up'], ['ALL', 'All']];
const list = () => {
  const t = q.toLowerCase();
  let l = activeStudents().filter((s) => !t || `${s.name} ${s.phone} ${s.slots.map((x) => `#${x.seat}`).join(' ')}`.toLowerCase().includes(t));
  if (filter !== 'ALL') l = l.filter((s) => feeSummary(s).status === filter);
  return l.sort((a, b) => filter === 'ARREARS' ? feeSummary(b).arrearsAmt - feeSummary(a).arrearsAmt : filter === 'DUE' ? feeSummary(b).dueAmt - feeSummary(a).dueAmt : a.name.localeCompare(b.name));
};
function row(s) {
  const f = feeSummary(s), bad = f.status === 'ARREARS', due = f.status === 'DUE';
  const sub = bad ? `${plural(f.arrears.length, 'month')} · ${ymRunsLabel(f.arrearMonths)}` : due ? `${ymLabel(f.dueSoon[0].ym)} due by the ${S.settings.feeDueDay}th` : f.status === 'ADVANCE' ? `Paid ahead till ${ymLabel(f.paidTill)}` : `${rupee(f.fee)}/month`;
  const right = bad ? html`<span class="text-base font-extrabold text-bad-fg">${rupee(f.arrearsAmt)}</span>` : due ? html`<span class="text-base font-extrabold text-warn-fg">${rupee(f.dueAmt)}</span>` : f.status === 'ADVANCE' ? html`<span class="chip chip-info">+${plural(f.advance, 'mo')}</span>` : html`<span class="chip chip-ok">${ic('check', 11)}Paid</span>`;
  return html`<div class="card p-3"><button class="flex w-full items-center gap-3 text-left" data-act="openStudent" data-id="${s.id}">${avatar(s.name, 40)}<span class="min-w-0 flex-1"><span class="pii block truncate text-sm font-bold">${s.name}</span><span class="block truncate text-xs text-mute">${sub}</span></span>${right}</button>
    ${bad || due ? html`<div class="mt-2.5 flex gap-2"><button class="btn btn-p btn-sm flex-1" data-act="collectFee" data-id="${s.id}">${ic('indian-rupee', 14)}Collect</button><button class="btn btn-wa btn-sm flex-1" data-act="msgStudio" data-tpl="${bad ? 'arrears' : 'due'}" data-ids="${s.id}">${ic('message-circle', 14)}Remind</button><a class="btn btn-s btn-sm !px-3" href="tel:${phone10(s.phone)}" aria-label="Call ${s.name}">${ic('phone', 14)}</a></div>` : ''}</div>`;
}
function body() {
  const l = list();
  if (!l.length) return filter === 'ARREARS' && !q ? empty('party-popper', 'No pending fees', 'Every student is paid up for the months that are over. Lovely.') : empty('search', 'No students here', 'Try another filter or search.');
  return html`<div class="space-y-2">${l.slice(0, 80).map(row)}</div>${l.length > 80 ? html`<div class="muted mt-3 text-center">Showing 80 of ${l.length}. Search to narrow down.</div>` : ''}`;
}
function render() {
  const ym = curYm(), mo = monthDueCollected(ym), cash = allPayments().filter(({ p }) => p.date.startsWith(ym)).reduce((a, { p }) => a + p.amount, 0);
  const act = activeStudents(), fs = act.map(feeSummary), pend = fs.filter((f) => f.status === 'ARREARS'), due = fs.filter((f) => f.status === 'DUE');
  const recent = allPayments(true).sort((a, b) => b.p.date.localeCompare(a.p.date) || b.p.receiptNo.localeCompare(a.p.receiptNo)).slice(0, 8);
  const count = (k) => k === 'ALL' ? act.length : fs.filter((f) => f.status === k).length;
  return html`<div class="space-y-3">
    <div class="grid grid-cols-2 gap-2 lg:grid-cols-4">${statTile(`Received in ${ymLabel(ym)}`, rupee(cash), 'cash basis: by payment date', 'border-ok-bd bg-ok-bg')}${statTile('Pending (past months)', rupee(pend.reduce((a, f) => a + f.arrearsAmt, 0)), plural(pend.length, 'student'), pend.length ? 'border-bad-bd bg-bad-bg' : '')}
      ${statTile(`${ymLabel(ym)} fees`, html`${mo.due ? Math.round((mo.got / mo.due) * 100) : 0}%`, html`${rupee(mo.got)} of ${rupee(mo.due)} collected`)}${statTile('Due soon', rupee(due.reduce((a, f) => a + f.dueAmt, 0)), plural(due.length, 'student'))}</div>
    <div class="flex gap-2"><button class="btn btn-p flex-1" data-act="collectFee">${ic('indian-rupee', 16)}Collect fee</button><button class="btn btn-wa flex-1 ${pend.length ? '' : 'opacity-50'}" data-act="msgStudio" data-tpl="arrears" data-ids="@arrears" ${pend.length ? '' : 'disabled'}>${ic('megaphone', 16)}Remind ${pend.length || 'all'} pending</button></div>
    <div class="relative">${ic('search', 15, 'pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-faint')}<input class="field !pl-9" type="search" placeholder="Search name, phone or seat" value="${q}" data-input="feeSearch" aria-label="Search fees"></div>
    <div class="no-scrollbar -mx-2 flex gap-1.5 overflow-x-auto px-2">${CHIPS.map(([k, l]) => html`<button class="fchip ${filter === k ? 'on' : ''}" data-act="feeFilter" data-f="${k}">${l}<span class="opacity-70">${count(k)}</span></button>`)}</div>
    <div id="feeBody">${body()}</div>
    ${recent.length ? html`${sectionTitle('Recent receipts')}<div class="card divide-y divide-line">${recent.map(({ s, p }) => html`<div class="flex items-center gap-3 px-3.5 py-2.5 ${p.voided ? 'opacity-60' : ''}"><div class="min-w-0 flex-1"><div class="flex items-center gap-2 text-[13px] font-bold"><span class="pii truncate ${p.voided ? 'line-through' : ''}">${s.name}</span>${p.voided ? html`<span class="chip chip-bad">Void</span>` : ''}</div><div class="muted">${fmtDay(p.date)} · ${p.mode} · ${p.receiptNo}</div></div><span class="text-[13px] font-extrabold ${p.voided ? 'line-through' : ''}">${rupee(p.amount)}</span>${p.voided ? '' : html`<button class="btn btn-g btn-xs" data-act="receiptShare" data-id="${s.id}" data-pid="${p.id}" aria-label="Share receipt">${ic('share-2', 14)}</button>`}</div>`)}</div>` : ''}
  </div>`;
}
register({
  feeFilter: (d) => { filter = d.f; rerender(); },
  openDues: (d) => { filter = d.f || 'ARREARS'; q = ''; go('fees'); },
});
inputs.feeSearch = (el) => { q = el.value.trim(); const b = document.getElementById('feeBody'); if (b) b.innerHTML = String(body()); };
export default { id: 'fees', label: 'Fees', icon: 'indian-rupee', render, badge: () => activeStudents().filter((s) => feeSummary(s).status === 'ARREARS').length };
