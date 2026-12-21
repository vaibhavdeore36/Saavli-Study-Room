// students.js - the Students tab in the V3 style: a "Students & Alumni Database" card with search, an exam filter,
// status pills, exam chips and one rich card per student (profile, seat history, notes, change seat, fee, mark left).
import { html, plural, rangeLabel, fmtDay, daysBetween, todayStr, waLink, phone10, lsGet, lsSet, inr, ymIdx, ymLabel, curYm } from '../util.js';
import { S } from '../store.js';
import { activeStudents, feeSummary, attendanceStats, findSeats } from '../engine.js';
import { delWaitlist, editProfile } from '../ops.js';
import { ic, register, actions, forms, inputs, rerender, empty, confirmBox, toastUndo, toast, avatar, openSheet, sheetHead, seatPill, readForm, options } from '../ui.js';
import './admit.js';
import './profile.js';

let seg = 'active', filter = 'all', exam = 'all', sort = lsGet('saavli.stuSort', 'name'), q = '', limit = 30;
const PILLS = [['active', 'Active'], ['left', 'Left / Alumni'], ['all', 'All'], ['waitlist', 'Waitlist']];
const FILTERS = [['all', 'All Active', ''], ['ARREARS', 'Arrears Pending', 't-bad'], ['DUE', 'Due Soon', 't-warn'], ['ADVANCE', 'Advance Paid', 't-info'], ['PAID', 'Up to Date', 't-ok'], ['ghost', 'Ghosts', ''], ['pinned', 'Pinned', 't-acc']];
const SORTS = [['name', 'Name'], ['seat', 'Seat'], ['joined', 'Newest'], ['dues', 'Highest dues'], ['seen', 'Last seen']];
const SCROLL = 'no-scrollbar -mx-3.5 flex gap-1.5 overflow-x-auto px-3.5 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0';

const pool = () => (seg === 'left' ? S.students.filter((s) => s.status === 'LEFT') : seg === 'all' ? S.students.slice() : activeStudents().slice());
const text = (s) => `${s.name} ${s.phone} ${s.parentName} ${s.exam} ${s.address} ${s.slots.map((x) => `#${x.seat}`).join(' ')}`.toLowerCase();
function visible() {
  let list = pool();
  if (exam !== 'all') list = list.filter((s) => s.exam === exam);
  if (q) { const t = q.toLowerCase(); list = list.filter((s) => text(s).includes(t) || phone10(s.phone).includes(t.replace(/\D/g, '') || '§')); }
  if (seg !== 'left' && filter !== 'all') list = list.filter((s) => s.status !== 'LEFT' && (filter === 'ghost' ? attendanceStats(s).risk !== 'NONE' : filter === 'pinned' ? s.pinned : feeSummary(s).status === filter));
  const by = { name: (a, b) => a.name.localeCompare(b.name), seat: (a, b) => (a.slots[0]?.seat || 999) - (b.slots[0]?.seat || 999), joined: (a, b) => b.createdAt.localeCompare(a.createdAt), dues: (a, b) => feeSummary(b).arrearsAmt - feeSummary(a).arrearsAmt, seen: (a, b) => (attendanceStats(a).last || '').localeCompare(attendanceStats(b).last || '') };
  return list.sort(by[sort] || by.name);
}

function feeTag(s) {
  const f = feeSummary(s);
  if (f.status === 'ARREARS') return html`<span class="chip chip-bad">${f.arrears.length} mo arrears</span>`;
  if (s.status === 'LEFT') return '';
  if (f.status === 'DUE') return html`<span class="chip chip-warn">Due by ${S.settings.feeDueDay}th</span>`;
  if (f.status === 'ADVANCE') return html`<span class="chip chip-info">${f.advance} mo advance</span>`;
  return html`<span class="chip chip-ok">Up to date</span>`;
}
const dot = html`<span class="hidden text-faint sm:inline">•</span>`;
const grp = (...x) => html`<span class="inline-flex items-center gap-1 whitespace-normal">${x}</span>`;
function card(s) {
  const left = s.status === 'LEFT', f = feeSummary(s), sp = s.spells[s.spells.length - 1], n = ymIdx(curYm()) - ymIdx(sp.from), seats = [...new Set(s.slots.map((x) => x.seat))];
  const times = s.slots.map((x) => `${seats.length > 1 ? `#${x.seat} ` : ''}${rangeLabel(x.start, x.end)}`).join('  +  ');
  return html`<article class="card p-3.5">
    <div class="flex flex-wrap items-center gap-x-2 gap-y-1.5"><button class="pii text-left text-[17px] font-extrabold leading-tight text-acc-fg" data-act="openStudent" data-id="${s.id}">${s.name}</button>${s.pinned ? ic('pin', 13, 'text-acc') : ''}
      ${left ? html`<span class="chip chip-mute">Left</span>` : html`<span class="chip chip-seat">${seats.length > 1 ? 'Seats' : 'Seat'} ${seats.map((x) => `#${x}`).join(', ')}</span>`}<span class="chip chip-mute">${s.exam}</span>${feeTag(s)}</div>
    <div class="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-mute sm:gap-x-1.5">${grp(ic('clock', 13), times)}${dot}${grp(ic('phone', 13), html`<span class="pii">${s.phone}</span>`)}${dot}<span>${inr(f.fee)}/mo</span>${dot}<span>Paid: <b class="text-ink">${inr(f.totalPaid)}</b></span></div>
    <div class="mt-2 flex flex-wrap gap-1.5"><span class="chip chip-acc">Joined ${ymLabel(sp.from)}</span><span class="chip chip-ok">${left ? `Left ${s.leftDate ? fmtDay(s.leftDate) : ''}${s.leftReason ? ` · ${s.leftReason}` : ''}` : n < 1 ? 'New this month' : `Since ${n} mos`}</span></div>
    ${s.notes ? html`<div class="note mt-2.5 flex items-start gap-2">${ic('pencil', 14, 'mt-0.5 shrink-0 text-faint')}<span>${s.notes}</span></div>` : ''}
    <div class="mt-3 flex flex-wrap gap-1.5"><button class="btn btn-d btn-sm" data-act="openStudent" data-id="${s.id}">Full Profile</button><button class="btn btn-acc btn-sm" data-act="stuHist" data-id="${s.id}">Seat Change History (${s.seatHistory.length})</button><button class="btn btn-s btn-sm" data-act="stuNotes" data-id="${s.id}">Notes</button>
      ${left ? html`<button class="btn btn-p btn-sm" data-act="stuRejoin" data-id="${s.id}">Rejoin</button>` : html`<button class="btn btn-s btn-sm" data-act="slotMove" data-id="${s.id}" data-idx="0">Change Seat</button><button class="btn btn-p btn-sm" data-act="collectFee" data-id="${s.id}">₹ Fee</button><button class="btn btn-bad btn-sm" data-act="stuLeave" data-id="${s.id}">Mark Left</button>`}</div></article>`;
}
function listBody() {
  const all = visible(), shown = all.slice(0, limit), filtered = q || exam !== 'all' || (seg !== 'left' && filter !== 'all');
  const head = html`<div class="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2"><div class="text-[15px] font-extrabold">Showing ${all.length} of ${pool().length} students</div>
    <div class="ml-auto flex items-center gap-2"><select class="field field-sm !w-auto" data-change="stuSort" aria-label="Sort">${options(SORTS, sort)}</select><button class="btn btn-s btn-sm" data-act="msgStudio" aria-label="Messages">${ic('message-circle', 14)}<span class="hidden sm:inline">Messages</span></button></div></div>`;
  if (!all.length) return html`${head}${seg === 'left' ? empty('door-open', 'No past students', 'Students you mark as left appear here, with their full history.') : empty('users', filtered ? 'No students match' : 'No students yet', filtered ? 'Try another search or filter.' : 'Admit your first student to get started.', filtered ? '' : html`<button class="btn btn-p" data-act="admit">${ic('user-plus', 16)}Admit student</button>`)}`;
  return html`${head}<div class="space-y-3">${shown.map(card)}</div>${all.length > shown.length ? html`<button class="btn btn-s btn-block mt-3" data-act="stuMore">Show ${Math.min(30, all.length - shown.length)} more (${all.length - shown.length} hidden)</button>` : ''}`;
}

const waitRow = (w) => {
  const m = findSeats(w.start, w.end)[0], waited = daysBetween(w.createdAt, todayStr());
  return html`<div class="rounded-2xl border border-line bg-card p-3.5"><div class="flex items-start gap-3">${avatar(w.name, 40)}<div class="min-w-0 flex-1"><div class="flex items-center gap-2"><span class="pii truncate text-[15px] font-extrabold text-acc-fg">${w.name}</span>${w.status !== 'WAITING' ? html`<span class="chip chip-mute">${w.status.toLowerCase()}</span>` : ''}</div>
    <div class="muted">${w.exam} · wants ${rangeLabel(w.start, w.end)} · waiting ${waited} day${waited === 1 ? '' : 's'}</div>${w.note ? html`<div class="mt-1 text-xs">${w.note}</div>` : ''}
    <div class="mt-1.5">${m ? html`<span class="chip chip-ok">${ic('sparkles', 11)}Seat #${m.seat} fits · ${m.badge}</span>` : html`<span class="chip chip-mute">No seat free for this time yet</span>`}</div></div></div>
    <div class="mt-3 flex flex-wrap gap-2">${m ? html`<button class="btn btn-p btn-sm" data-act="admitFromWait" data-id="${w.id}">${ic('user-plus', 14)}Admit</button>` : ''}
      <a class="btn btn-wa btn-sm" href="${waLink(w.phone, `Namaste ${w.name.split(' ')[0]}, this is ${S.settings.hallName}. ${m ? `A seat is available for ${rangeLabel(w.start, w.end)}. Would you like to take it?` : 'We will let you know as soon as a seat opens up for you.'}`)}" target="_blank" rel="noopener">${ic('message-circle', 14)}WhatsApp</a>
      <a class="btn btn-s btn-sm" href="tel:${phone10(w.phone)}">${ic('phone', 14)}Call</a>
      <button class="btn btn-g btn-sm ml-auto" data-act="waitDone" data-id="${w.id}" aria-label="Remove from waitlist">${ic('trash-2', 14)}</button></div></div>`;
};

function render() {
  const nWait = S.waitlist.filter((w) => w.status === 'WAITING').length, p = pool(), isWait = seg === 'waitlist';
  const exams = Object.entries(p.reduce((m, s) => { m[s.exam] = (m[s.exam] || 0) + 1; return m; }, {})).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  return html`<section class="sec"><div class="flex flex-wrap items-start gap-x-4 gap-y-3"><div class="min-w-0 flex-1 basis-60"><h2 class="sec-t">Students &amp; Alumni Database</h2><p class="sec-s">Search by name, mobile number, seat #, exam or address.</p></div>
      ${isWait ? html`<button class="btn btn-p btn-sm" data-act="waitAdd">${ic('plus', 14)}Add to waitlist</button>` : html`<div class="flex w-full gap-2 sm:w-auto"><div class="relative min-w-0 flex-1 sm:w-64 sm:flex-none">${ic('search', 15, 'pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-faint')}<input class="field !pl-10" type="search" placeholder="Search students…" value="${q}" data-input="stuSearch" aria-label="Search students"></div>
        <select class="field !w-32 sm:!w-44" data-change="stuExam" aria-label="Exam">${options([['all', 'All Exams'], ...exams.map(([e, c]) => [e, `${e} (${c})`])], exam)}</select></div>`}</div>
    <div class="mt-3 flex flex-wrap gap-2" role="tablist" aria-label="Status">${PILLS.map(([k, l]) => html`<button class="fchip !px-3.5 !py-2.5 sm:!px-4 sm:!text-[14px] ${seg === k ? 'on' : ''}" role="tab" aria-selected="${String(seg === k)}" data-act="stuSeg" data-seg="${k}">${k === 'left' ? html`<span class="sm:hidden">Left</span><span class="hidden sm:inline">${l}</span>` : l}${k === 'waitlist' && nWait ? ` (${nWait})` : ''}</button>`)}</div>
    ${isWait ? html`<div class="mt-4 space-y-3">${S.waitlist.length ? S.waitlist.map(waitRow) : empty('hourglass', 'Waitlist is empty', 'When the hall is full, note down who is waiting. Saavli tells you the moment a seat fits them.', html`<button class="btn btn-p" data-act="waitAdd">${ic('plus', 16)}Add to waitlist</button>`)}</div>` : html`
    ${exams.length > 1 ? html`<div class="${SCROLL} mt-3">${exams.map(([e, c]) => html`<button class="fchip ${exam === e ? 'on' : ''}" data-act="stuExam" data-exam="${e}">${e} (${c})</button>`)}</div>` : ''}
    ${seg !== 'left' ? html`<div class="${SCROLL} mt-2">${FILTERS.map(([f, l, t]) => html`<button class="fchip ${t} ${filter === f ? 'on' : ''}" data-act="stuFilter" data-f="${f}">${l}</button>`)}</div>` : ''}
    <div id="stuBody" class="mt-4">${listBody()}</div>`}</section>`;
}

/* ---------- seat history + notes ---------- */
const histSheet = (id) => { const s = S.students.find((x) => x.id === id), h = s.seatHistory || [];
  return html`${sheetHead('Seat change history', s.name)}${h.length ? html`<div class="space-y-2">${h.map((x) => html`<div class="row"><div class="flex items-center gap-2 text-[13px] font-bold">${seatPill(x.fromSeat)}${ic('arrow-right', 14, 'text-faint')}${seatPill(x.toSeat)}<span class="ml-auto text-xs font-semibold text-mute">${fmtDay(x.date)}</span></div><div class="muted mt-1">${x.fromTime}${x.fromTime !== x.toTime ? ` → ${x.toTime}` : ''} · ${x.reason}</div></div>`)}</div>` : empty('history', 'No seat changes yet', `${s.name} is still on the seat they started with.`)}`; };
register({
  stuSeg: (d) => { seg = d.seg; filter = 'all'; limit = 30; rerender(); },
  stuFilter: (d) => { filter = d.f; limit = 30; rerender(); },
  stuExam: (d) => { exam = exam === d.exam ? 'all' : d.exam; limit = 30; rerender(); },
  stuMore: () => { limit += 30; const b = document.getElementById('stuBody'); if (b) b.innerHTML = String(listBody()); },
  stuHist: (d) => { if (S.students.some((x) => x.id === d.id)) openSheet(() => histSheet(d.id), { push: true }); },
  stuNotes: (d) => { const s = S.students.find((x) => x.id === d.id); if (!s) return;
    openSheet(() => html`${sheetHead('Notes', s.name)}<form data-form="stuNotes" class="space-y-3"><input type="hidden" name="id" value="${s.id}"><textarea name="notes" class="field" rows="5" maxlength="500" placeholder="Exam dates, seat preferences, anything worth remembering" aria-label="Notes">${s.notes}</textarea><button class="btn btn-p btn-block">Save notes</button></form>`, { push: true }); },
  waitDone: async (d) => { const w = S.waitlist.find((x) => x.id === d.id); if (w && await confirmBox({ title: `Remove ${w.name}?`, text: 'They will be taken off the waitlist.', ok: 'Remove', danger: true })) { delWaitlist(d.id); toastUndo('Removed from waitlist'); } },
});
forms.stuNotes = (f) => { const d = readForm(f); editProfile(d.id, { notes: d.notes }); actions.sheetBack(); toast('Notes saved'); };
inputs.stuSearch = (el) => { q = el.value.trim(); limit = 30; const b = document.getElementById('stuBody'); if (b) b.innerHTML = String(listBody()); };
inputs.stuSort = (el) => { sort = el.value; lsSet('saavli.stuSort', sort); const b = document.getElementById('stuBody'); if (b) b.innerHTML = String(listBody()); };
inputs.stuExam = (el) => { exam = el.value; limit = 30; rerender(); };
export default { id: 'students', label: 'Students', icon: 'users', render, badge: () => 0 };
