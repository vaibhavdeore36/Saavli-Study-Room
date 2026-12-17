// seats.js - the hall: grid / list / timeline of all seats, live occupancy, seat sheet with features, free gaps and history.
import { html, hourLabel, rangeLabel, hoursLabel, lsGet, lsSet, fmtDay } from '../util.js';
import { S } from '../store.js';
import { cfg, seatBookings, freeIntervals, seatHours, hallStats, liveNow } from '../engine.js';
import { setSeatTags } from '../ops.js';
import { ic, register, inputs, forms, openSheet, sheetHead, empty, hue } from '../ui.js';
import { seatState, SEAT_TONE, progress, studentRow } from '../parts.js';
import { timelineView, timelineAfter } from './timeline.js';
import { rerender } from '../ui.js';
import './finder.js';
import './repack.js';

let mode = lsGet('saavli.seatMode', 'grid'), filter = 'all', q = '';
const TAGS = ['Window', 'Near door', 'AC vent', 'Quiet corner', 'Charging', 'Front row'];
const FILTERS = [['all', 'All'], ['now', 'Free now'], ['free', 'Empty'], ['gaps', 'Has gaps'], ['shared', 'Shared'], ['full', 'Full']];

const seatList = () => Array.from({ length: cfg().seats }, (_, i) => i + 1);
function matches(n, hour) {
  const { open, close } = cfg(), bks = seatBookings(n), used = seatHours(n);
  if (q) { const t = q.toLowerCase(); if (!(String(n) === t.replace('#', '') || (S.seatTags[n] || []).some((x) => x.toLowerCase().includes(t)) || bks.some((b) => b.s.name.toLowerCase().includes(t)))) return false; }
  switch (filter) {
    case 'now': return !bks.some((b) => hour >= b.start && hour < b.end);
    case 'free': return !bks.length;
    case 'gaps': return bks.length > 0 && freeIntervals(n).some((f) => f.end - f.start >= 1);
    case 'shared': return bks.length > 1;
    case 'full': return used >= close - open;
    default: return true;
  }
}
const count = (f, hour) => { const keep = filter; filter = f; const sq = q; q = ''; const c = seatList().filter((n) => matches(n, hour)).length; filter = keep; q = sq; return c; };

function tile(n, hour) {
  const { open, close } = cfg(), span = close - open, st = seatState(n, hour), bks = seatBookings(n), tags = S.seatTags[n] || [];
  const label = st.kind === 'free' ? 'Free all day' : st.kind === 'here' || st.kind === 'expected' ? st.b.s.name.split(' ')[0] : st.kind === 'later' ? `Next ${hourLabel(st.b.start)}` : 'Done today';
  return html`<button class="relative flex flex-col gap-1.5 rounded-2xl border p-2.5 text-left transition active:scale-[.97] ${SEAT_TONE[st.kind]}" data-act="openSeat" data-seat="${n}" aria-label="Seat ${n}, ${label}">
    <span class="flex items-center gap-1"><span class="text-[15px] font-extrabold leading-none">#${n}</span>${tags.length ? ic('tag', 11) : ''}${bks.length > 1 ? html`<span class="ml-auto rounded-full px-1.5 text-[9px] font-extrabold" style="background:color-mix(in srgb,currentColor 18%,transparent)">${bks.length}</span>` : ''}</span>
    <span class="pii truncate text-[11px] font-semibold">${label}</span>
    <span class="relative block h-1.5 overflow-hidden rounded-full" style="background:color-mix(in srgb,currentColor 18%,transparent)">${bks.map((b) => html`<span class="absolute inset-y-0 rounded-full" style="left:${((b.start - open) / span) * 100}%;width:${((b.end - b.start) / span) * 100}%;background:currentColor"></span>`)}</span>
    <span class="text-[10px] opacity-80">${seatHours(n)}h of ${span}h</span></button>`;
}
function row(n) {
  const bks = seatBookings(n), free = freeIntervals(n), tags = S.seatTags[n] || [];
  return html`<button class="flex w-full items-center gap-3 px-3.5 py-3 text-left hover:bg-card2" data-act="openSeat" data-seat="${n}">
    <span class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-ink text-[13px] font-extrabold text-bg">#${n}</span>
    <span class="min-w-0 flex-1"><span class="flex flex-wrap gap-1">${bks.length ? bks.map((b) => html`<span class="chip chip-mute"><span class="pii">${b.s.name.split(' ')[0]}</span> ${rangeLabel(b.start, b.end)}</span>`) : html`<span class="chip chip-ok">Empty</span>`}${tags.map((t) => html`<span class="chip chip-acc">${t}</span>`)}</span>
    <span class="muted mt-1 block truncate">${free.length ? `Free: ${free.map((f) => rangeLabel(f.start, f.end)).join(', ')}` : 'Fully booked'}</span></span>${ic('chevron-right', 16, 'text-faint')}</button>`;
}
function body() {
  const hour = liveNow().hour;
  if (mode === 'timeline') return timelineView();
  const list = seatList().filter((n) => matches(n, hour));
  if (!list.length) return empty('armchair', 'No seats match', 'Try another filter or clear the search.');
  return mode === 'list' ? html`<div class="card divide-y divide-line overflow-hidden">${list.map(row)}</div>` : html`<div class="grid grid-cols-3 gap-2 sm:grid-cols-5 lg:grid-cols-8">${list.map((n) => tile(n, hour))}</div>`;
}
function render() {
  const hs = hallStats(), hour = liveNow().hour;
  return html`<div class="space-y-3">
    <div class="card p-3.5"><div class="flex items-center gap-4"><div><div class="text-2xl font-extrabold tnum">${hs.util}%</div><div class="muted">of seat-hours sold</div></div>
      <div class="grid flex-1 grid-cols-3 gap-2 text-center"><div><div class="text-base font-extrabold">${hs.emptySeats}</div><div class="muted">empty</div></div><div><div class="text-base font-extrabold">${hs.shared}</div><div class="muted">shared</div></div><div><div class="text-base font-extrabold">${hs.fullSeats}</div><div class="muted">full</div></div></div></div>
      <div class="mt-3">${progress(hs.used, hs.cap)}</div></div>
    <div class="flex flex-wrap items-center gap-2"><div class="seg" role="tablist" aria-label="View">${[['grid', 'layout-grid', 'Grid'], ['list', 'list', 'List'], ['timeline', 'chart-gantt', 'Timeline']].map(([m, i, l]) => html`<button class="inline-flex items-center gap-1 ${mode === m ? 'on' : ''}" role="tab" aria-selected="${mode === m}" data-act="seatMode" data-mode="${m}">${ic(i, 14)}${l}</button>`)}</div>
      <div class="ml-auto flex gap-2"><button class="btn btn-s btn-sm" data-act="repack">${ic('shuffle', 14)}Repack</button><button class="btn btn-p btn-sm" data-act="findSeat">${ic('sparkles', 14)}Find seat</button></div></div>
    ${mode === 'timeline' ? '' : html`<div class="relative">${ic('search', 15, 'pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-faint')}<input class="field !pl-9" type="search" placeholder="Search seat number, student or feature" value="${q}" data-input="seatSearch" aria-label="Search seats"></div>
    <div class="no-scrollbar -mx-3 flex gap-1.5 overflow-x-auto px-3">${FILTERS.map(([f, l]) => html`<button class="fchip ${filter === f ? 'on' : ''}" data-act="seatFilter" data-f="${f}">${l}<span class="opacity-70">${count(f, hour)}</span></button>`)}</div>`}
    <div id="seatBody">${body()}</div></div>`;
}

/* ---------- seat sheet ---------- */
function dayBar(n) {
  const { open, close } = cfg(), span = close - open;
  return html`<div><div class="relative h-10 overflow-hidden rounded-xl border border-line bg-card2">${freeIntervals(n).map((f) => html`<div class="absolute inset-y-0 border-x border-dashed border-line" style="left:${((f.start - open) / span) * 100}%;width:${((f.end - f.start) / span) * 100}%"></div>`)}
    ${seatBookings(n).map((b) => html`<button class="absolute inset-y-1 overflow-hidden rounded-lg px-1.5 text-left text-[11px] font-bold leading-8 text-white" style="left:${((b.start - open) / span) * 100}%;width:${((b.end - b.start) / span) * 100}%;background:hsl(${hue(b.s.name)} 45% 38%)" data-act="openStudent" data-id="${b.sid}">${b.s.name.split(' ')[0]}</button>`)}</div>
    <div class="mt-1 flex justify-between text-[10px] text-faint"><span>${hourLabel(open)}</span><span>${hourLabel(open + span / 2)}</span><span>${hourLabel(close)}</span></div></div>`;
}
function seatSheet(n) {
  const { open, close } = cfg(), bks = seatBookings(n), free = freeIntervals(n), tags = S.seatTags[n] || [], log = (S.seatLog[n] || []).slice(0, 6), all = [...new Set([...TAGS, ...tags])];
  const waiter = (f) => { const w = S.waitlist.find((x) => x.status === 'WAITING' && x.start >= f.start && x.end <= f.end); return w ? html` · <b class="text-ok-fg">${w.name}</b> on the waitlist fits` : ''; };
  return html`${sheetHead(`Seat #${n}`, `${hoursLabel(seatHours(n))} booked · ${hoursLabel(close - open - seatHours(n))} free`, html`<button class="btn btn-s btn-sm" data-act="seatSticker" data-seat="${n}">${ic('qr-code', 14)}Sticker</button>`)}
    ${dayBar(n)}
    <div class="lbl mt-4">Features</div><div class="flex flex-wrap gap-1.5">${all.map((t) => html`<button class="fchip ${tags.includes(t) ? 'on' : ''}" data-act="seatTag" data-seat="${n}" data-tag="${t}">${t}</button>`)}</div>
    <form class="mt-2 flex gap-2" data-form="seatTagAdd"><input type="hidden" name="seat" value="${n}"><input name="tag" class="field field-sm" maxlength="24" placeholder="Add a feature, e.g. Window side" aria-label="New feature"><button class="btn btn-s btn-sm">${ic('plus', 14)}Add</button></form>
    ${bks.length ? html`<div class="lbl mt-4">Students on this seat</div><div class="space-y-0.5">${bks.map((b) => studentRow(b.s, { sub: rangeLabel(b.start, b.end) }))}</div>` : ''}
    <div class="lbl mt-4">Free time</div>
    ${free.length ? free.map((f) => html`<div class="row mb-1.5 flex items-center gap-3"><div class="min-w-0 flex-1"><div class="text-[13px] font-bold">${rangeLabel(f.start, f.end)}</div><div class="muted">${hoursLabel(f.end - f.start)} free${waiter(f)}</div></div><button class="btn btn-p btn-sm" data-act="admit" data-seat="${n}" data-start="${f.start}" data-end="${f.end}">Admit here</button></div>`) : html`<div class="muted">This seat is fully booked.</div>`}
    ${log.length ? html`<div class="lbl mt-4">History</div><div class="space-y-1">${log.map((l) => html`<div class="flex gap-2 text-xs"><span class="w-14 shrink-0 text-faint">${fmtDay(l.date)}</span><span class="min-w-0 flex-1"><b class="pii">${l.studentName}</b> · ${l.action}${l.period ? ` · ${l.period}` : ''}</span></div>`)}</div>` : ''}`;
}

register({
  seatMode: (d) => { mode = d.mode; lsSet('saavli.seatMode', mode); rerender(); },
  seatFilter: (d) => { filter = d.f; rerender(); },
  openSeat: (d) => { const n = Number(d.seat); if (n >= 1 && n <= cfg().seats) openSheet(() => seatSheet(n), { live: true, push: true }); },
  seatTag: (d) => { const n = Number(d.seat), cur = S.seatTags[n] || []; setSeatTags(n, cur.includes(d.tag) ? cur.filter((t) => t !== d.tag) : [...cur, d.tag]); },
});
forms.seatTagAdd = (f) => { const n = Number(f.elements.seat.value), t = f.elements.tag.value.trim(); if (!t) return; const cur = S.seatTags[n] || []; if (!cur.includes(t)) setSeatTags(n, [...cur, t]); };
inputs.seatSearch = (el) => { q = el.value.trim(); const b = document.getElementById('seatBody'); if (b) b.innerHTML = String(body()); };

export default { id: 'seats', label: 'Seats', icon: 'armchair', render, after: () => { if (mode === 'timeline') timelineAfter(); } };
