// students.js - the Students tab: searchable, filterable, sortable list (no silent truncation), the waitlist and past students.
import { html, plural, rangeLabel, fmtDay, daysBetween, todayStr, waLink, phone10, lsGet, lsSet } from '../util.js';
import { S } from '../store.js';
import { activeStudents, feeSummary, attendanceStats, findSeats } from '../engine.js';
import { delWaitlist } from '../ops.js';
import { ic, register, inputs, rerender, empty, confirmBox, toastUndo, avatar } from '../ui.js';
import { studentRow, slotsText } from '../parts.js';
import './admit.js';
import './profile.js';

let seg = 'active', filter = 'all', sort = lsGet('saavli.stuSort', 'name'), q = '', limit = 50;
const FILTERS = [['all', 'All'], ['ARREARS', 'Pending'], ['DUE', 'Due'], ['ADVANCE', 'Advance'], ['PAID', 'Paid up'], ['ghost', 'Ghosts'], ['pinned', 'Pinned']];
const SORTS = [['name', 'Name'], ['seat', 'Seat'], ['joined', 'Newest'], ['dues', 'Highest dues'], ['seen', 'Last seen']];

const text = (s) => `${s.name} ${s.phone} ${s.parentName} ${s.exam} ${s.slots.map((x) => `#${x.seat}`).join(' ')}`.toLowerCase();
function visible() {
  let list = seg === 'left' ? S.students.filter((s) => s.status === 'LEFT') : activeStudents().slice();
  if (q) { const t = q.toLowerCase(); list = list.filter((s) => text(s).includes(t) || phone10(s.phone).includes(t.replace(/\D/g, '') || '§')); }
  if (seg === 'active') list = list.filter((s) => filter === 'all' ? true : filter === 'ghost' ? attendanceStats(s).risk !== 'NONE' : filter === 'pinned' ? s.pinned : feeSummary(s).status === filter);
  const by = { name: (a, b) => a.name.localeCompare(b.name), seat: (a, b) => (a.slots[0]?.seat || 999) - (b.slots[0]?.seat || 999), joined: (a, b) => b.createdAt.localeCompare(a.createdAt), dues: (a, b) => feeSummary(b).arrearsAmt - feeSummary(a).arrearsAmt, seen: (a, b) => (attendanceStats(a).last || '').localeCompare(attendanceStats(b).last || '') };
  return list.sort(by[sort] || by.name);
}
function sub(s) {
  if (s.status === 'LEFT') return `Left ${s.leftDate ? fmtDay(s.leftDate) : ''}${s.leftReason ? ` · ${s.leftReason}` : ''}`;
  if (sort === 'seen' || filter === 'ghost') { const a = attendanceStats(s); return a.last ? `Last seen ${fmtDay(a.last)}${a.streak ? ` · missed ${a.streak} days` : ''}` : 'No attendance recorded yet'; }
  return `${s.exam} · ${slotsText(s)}`;
}
function listBody() {
  const all = visible(), shown = all.slice(0, limit);
  if (!all.length) return seg === 'left' ? empty('door-open', 'No past students', 'Students you mark as left appear here, with their full history.') : empty('users', q || filter !== 'all' ? 'No students match' : 'No students yet', q || filter !== 'all' ? 'Try another search or filter.' : 'Admit your first student to get started.', q || filter !== 'all' ? '' : html`<button class="btn btn-p" data-act="admit">${ic('user-plus', 16)}Admit student</button>`);
  return html`<div class="card divide-y divide-line overflow-hidden p-1">${shown.map((s) => studentRow(s, { sub: sub(s), right: s.status === 'LEFT' ? html`${ic('chevron-right', 16, 'text-faint')}` : null }))}</div>
    ${all.length > shown.length ? html`<button class="btn btn-s btn-block mt-3" data-act="stuMore">Show ${Math.min(50, all.length - shown.length)} more (${all.length - shown.length} hidden)</button>` : html`<div class="muted mt-3 text-center">${plural(all.length, 'student')}</div>`}`;
}

const waitRow = (w) => {
  const m = findSeats(w.start, w.end)[0], waited = daysBetween(w.createdAt, todayStr());
  return html`<div class="card p-3.5"><div class="flex items-start gap-3">${avatar(w.name, 40)}<div class="min-w-0 flex-1"><div class="flex items-center gap-2"><span class="pii truncate text-sm font-bold">${w.name}</span>${w.status !== 'WAITING' ? html`<span class="chip chip-mute">${w.status.toLowerCase()}</span>` : ''}</div>
    <div class="muted">${w.exam} · wants ${rangeLabel(w.start, w.end)} · waiting ${waited} day${waited === 1 ? '' : 's'}</div>${w.note ? html`<div class="mt-1 text-xs">${w.note}</div>` : ''}
    <div class="mt-1.5">${m ? html`<span class="chip chip-ok">${ic('sparkles', 11)}Seat #${m.seat} fits · ${m.badge}</span>` : html`<span class="chip chip-mute">No seat free for this time yet</span>`}</div></div></div>
    <div class="mt-3 flex flex-wrap gap-2">${m ? html`<button class="btn btn-p btn-sm" data-act="admitFromWait" data-id="${w.id}">${ic('user-plus', 14)}Admit</button>` : ''}
      <a class="btn btn-wa btn-sm" href="${waLink(w.phone, `Namaste ${w.name.split(' ')[0]}, this is ${S.settings.hallName}. ${m ? `A seat is available for ${rangeLabel(w.start, w.end)}. Would you like to take it?` : 'We will let you know as soon as a seat opens up for you.'}`)}" target="_blank" rel="noopener">${ic('message-circle', 14)}WhatsApp</a>
      <a class="btn btn-s btn-sm" href="tel:${phone10(w.phone)}">${ic('phone', 14)}Call</a>
      <button class="btn btn-g btn-sm ml-auto" data-act="waitDone" data-id="${w.id}" aria-label="Remove from waitlist">${ic('trash-2', 14)}</button></div></div>`;
};

function render() {
  const nAct = activeStudents().length, nLeft = S.students.length - nAct, nWait = S.waitlist.filter((w) => w.status === 'WAITING').length;
  return html`<div class="space-y-3">
    <div class="flex flex-wrap items-center gap-2"><div class="seg" role="tablist">${[['active', `Active ${nAct}`], ['waitlist', `Waitlist ${nWait}`], ['left', `Left ${nLeft}`]].map(([k, l]) => html`<button class="${seg === k ? 'on' : ''}" role="tab" aria-selected="${seg === k}" data-act="stuSeg" data-seg="${k}">${l}</button>`)}</div>
      <div class="ml-auto flex gap-2"><button class="btn btn-s btn-sm" data-act="msgStudio">${ic('message-circle', 14)}Messages</button>${seg === 'waitlist' ? html`<button class="btn btn-p btn-sm" data-act="waitAdd">${ic('plus', 14)}Add</button>` : html`<button class="btn btn-p btn-sm" data-act="admit">${ic('user-plus', 14)}Admit</button>`}</div></div>
    ${seg === 'waitlist' ? html`<div class="space-y-2">${S.waitlist.length ? S.waitlist.map(waitRow) : empty('hourglass', 'Waitlist is empty', 'When the hall is full, note down who is waiting. Saavli tells you the moment a seat fits them.', html`<button class="btn btn-p" data-act="waitAdd">${ic('plus', 16)}Add to waitlist</button>`)}</div>` : html`
    <div class="flex gap-2"><div class="relative min-w-0 flex-1">${ic('search', 15, 'pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-faint')}<input class="field !pl-9" type="search" placeholder="Search name, phone, seat or exam" value="${q}" data-input="stuSearch" aria-label="Search students"></div>
      <select class="field !w-auto" data-change="stuSort" aria-label="Sort">${SORTS.map(([k, l]) => html`<option value="${k}" ${sort === k ? 'selected' : ''}>${l}</option>`)}</select></div>
    ${seg === 'active' ? html`<div class="no-scrollbar -mx-3 flex gap-1.5 overflow-x-auto px-3">${FILTERS.map(([f, l]) => html`<button class="fchip ${filter === f ? 'on' : ''}" data-act="stuFilter" data-f="${f}">${l}</button>`)}</div>` : ''}
    <div id="stuBody">${listBody()}</div>`}</div>`;
}

register({
  stuSeg: (d) => { seg = d.seg; limit = 50; rerender(); },
  stuFilter: (d) => { filter = d.f; limit = 50; rerender(); },
  stuMore: () => { limit += 50; const b = document.getElementById('stuBody'); if (b) b.innerHTML = String(listBody()); },
  waitDone: async (d) => { const w = S.waitlist.find((x) => x.id === d.id); if (w && await confirmBox({ title: `Remove ${w.name}?`, text: 'They will be taken off the waitlist.', ok: 'Remove', danger: true })) { delWaitlist(d.id); toastUndo('Removed from waitlist'); } },
});
inputs.stuSearch = (el) => { q = el.value.trim(); limit = 50; const b = document.getElementById('stuBody'); if (b) b.innerHTML = String(listBody()); };
inputs.stuSort = (el) => { sort = el.value; lsSet('saavli.stuSort', sort); rerender(); };
export default { id: 'students', label: 'Students', icon: 'users', render, badge: () => 0 };
