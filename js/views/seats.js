// seats.js - the hall: a Live View card (Map Grid / List View / Timeline), tinted filters, a "By Students" menu,
// a time-range bar that feeds the smart seat finder, compact seat cards with a fill bar, and the seat sheet.
import { html, hourLabel, rangeLabel, hoursLabel, hourOptions, nowHour, lsGet, lsSet, fmtDay, plural } from '../util.js';
import { S } from '../store.js';
import { cfg, seatBookings, freeIntervals, seatHours, hallStats, liveNow } from '../engine.js';
import { setSeatTags } from '../ops.js';
import { ic, register, inputs, forms, openSheet, sheetHead, empty, hue, rerender } from '../ui.js';
import { studentRow } from '../parts.js';
import { timelineView, timelineAfter } from './timeline.js';
import './finder.js';
import './repack.js';

let mode = lsGet('saavli.seatMode', 'grid'), filter = 'all', byN = 0, menu = false, q = '', rng = null;
const TAGS = ['Window', 'Near door', 'AC vent', 'Quiet corner', 'Charging', 'Front row'];
const hrs = (h) => hourLabel(h).replace(':00', '');
const FILTERS = [['all', 'All', ''], ['shared', 'Shared Space', 't-acc'], ['full', 'Full Space', 't-ok'], ['free', 'Has Free Slot', 't-warn'], ['empty', 'Empty All Day', ''], ['now', 'Free Now', ''], ['range', 'Active in Time Range', 't-info']];
const MODES = [['grid', 'layout-grid', 'Map Grid', 'Grid'], ['list', 'list', 'List View', 'List'], ['timeline', 'chart-gantt', 'Timeline', 'Timeline']];
const TONE = { full: 'border-ok-bd bg-ok-bg', part: 'border-acc-bd bg-acc-bg', empty: 'border-line bg-card2' };
const DOT = { full: 'bg-emerald-500', part: 'bg-amber-400', empty: 'bg-slate-300' };

const seatList = () => Array.from({ length: cfg().seats }, (_, i) => i + 1);
function info(n) {
  const { open, close } = cfg(), span = close - open, bks = seatBookings(n), used = seatHours(n);
  return { n, bks, span, pct: Math.min(100, Math.round((used / span) * 100)), kind: !bks.length ? 'empty' : used >= span ? 'full' : 'part' };
}
const range = () => { const { open, close } = cfg(); if (!rng) rng = { from: 13, to: 20 }; rng.from = Math.min(Math.max(rng.from, open), close - 0.5); rng.to = Math.min(Math.max(rng.to, rng.from + 0.5), close); return rng; };
function hit(i, f, hour) {
  switch (f) {
    case 'shared': return i.bks.length > 1;
    case 'full': return i.kind === 'full';
    case 'free': return i.kind !== 'full';
    case 'empty': return i.kind === 'empty';
    case 'now': return !i.bks.some((b) => hour >= b.start && hour < b.end);
    case 'range': { const r = range(); return i.bks.some((b) => b.start < r.to && b.end > r.from); }
    default: return true;
  }
}
function matches(i, hour) {
  if (q) { const t = q.toLowerCase().replace('#', ''); if (!(String(i.n) === t || (S.seatTags[i.n] || []).some((x) => x.toLowerCase().includes(t)) || i.bks.some((b) => b.s.name.toLowerCase().includes(t)))) return false; }
  return (!byN || i.bks.length === byN) && hit(i, filter, hour);
}

/** Grey track with one burnt-orange segment per booking (placed by hours) and a thin tick for "now". */
function bar(i, live) {
  const { open, close } = cfg(), span = i.span, h = nowHour();
  return html`<span class="relative block h-2 w-full rounded-full bg-line">${i.bks.map((b) => html`<span class="absolute inset-y-0 rounded-full bg-acc ring-1 ring-card" style="left:${((b.start - open) / span) * 100}%;width:${((b.end - b.start) / span) * 100}%"></span>`)}${i.bks.length && live.isOpen && h >= open && h < close ? html`<span class="absolute -inset-y-[3px] w-[2px] rounded bg-ink/60" style="left:${((h - open) / span) * 100}%"></span>` : ''}</span>`;
}
const countLabel = (i) => (i.bks.length ? plural(i.bks.length, 'student') : 'Empty');
const card = (i, live) => html`<button class="flex min-h-[96px] flex-col rounded-2xl border-2 p-2.5 text-left transition active:scale-[.97] ${TONE[i.kind]}" data-act="openSeat" data-seat="${i.n}" aria-label="Seat ${i.n}: ${countLabel(i)}, ${i.pct}% filled">
  <span class="flex items-start justify-between"><span class="text-[15px] font-extrabold leading-none">#${i.n}</span><span class="mt-0.5 h-2.5 w-2.5 rounded-full ${DOT[i.kind]}"></span></span>
  <span class="mt-1.5 text-[13px] font-semibold leading-tight ${i.kind === 'empty' ? 'text-mute' : ''}">${countLabel(i)}</span>
  <span class="mt-auto block pt-2">${bar(i, live)}</span><span class="mt-1 text-[11px] font-medium text-mute">${i.pct}% filled</span></button>`;
function row(i, live) {
  const free = freeIntervals(i.n), tags = S.seatTags[i.n] || [];
  return html`<button class="flex w-full items-center gap-3 rounded-2xl border-2 p-3 text-left transition active:scale-[.99] ${TONE[i.kind]}" data-act="openSeat" data-seat="${i.n}">
    <span class="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-ink text-sm font-extrabold text-bg">#${i.n}</span>
    <span class="min-w-0 flex-1"><span class="flex flex-wrap gap-1">${i.bks.length ? i.bks.map((b) => html`<span class="chip chip-mute"><span class="pii">${b.s.name.split(' ')[0]}</span> ${rangeLabel(b.start, b.end)}</span>`) : html`<span class="chip chip-ok">Empty all day</span>`}${tags.map((t) => html`<span class="chip chip-acc">${t}</span>`)}</span>
      <span class="mt-2 flex items-center gap-2"><span class="flex-1">${bar(i, live)}</span><span class="w-[72px] shrink-0 text-right text-[11px] font-semibold text-mute">${i.pct}% filled</span></span>
      <span class="muted mt-1 block truncate">${free.length ? `Free: ${free.map((f) => rangeLabel(f.start, f.end)).join(', ')}` : 'Fully booked'}</span></span><span class="h-2.5 w-2.5 shrink-0 rounded-full ${DOT[i.kind]}"></span></button>`;
}
function body() {
  if (mode === 'timeline') return timelineView();
  const live = liveNow(), all = seatList().map(info), list = all.filter((i) => matches(i, live.hour)), hs = hallStats();
  const time = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  return html`<div class="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1"><div class="text-[15px] font-extrabold">Showing ${list.length} of ${all.length} seats <span class="text-[13px] font-semibold text-mute">· ${hs.util}% sold</span></div>
    <span class="chip ml-auto ${live.isOpen ? 'chip-ok' : 'chip-mute'}"><span class="h-2 w-2 rounded-full ${live.isOpen ? 'bg-emerald-500' : 'bg-slate-400'}"></span>${live.isOpen ? html`Live Now<span class="hidden sm:inline"> · ${time}</span>` : 'Hall closed'}</span></div>
    ${!list.length ? empty('armchair', 'No seats match', 'Try another filter or clear the search.') : mode === 'list' ? html`<div class="space-y-2">${list.map((i) => row(i, live))}</div>` : html`<div class="grid grid-cols-[repeat(auto-fill,minmax(96px,1fr))] gap-2">${list.map((i) => card(i, live))}</div>`}`;
}

const rsel = (name, isEnd, sel) => { const { open, close } = cfg(); return html`<select name="${name}" class="min-h-[36px] rounded-xl border border-acc-bd bg-card px-2.5 pr-7 text-[13px] font-bold text-ink outline-none focus:ring-2 focus:ring-acc/30" data-change="seatRange" aria-label="${isEnd ? 'To' : 'From'}">${hourOptions(open, close, isEnd, sel).map((o) => html`<option value="${o.v}" ${o.sel ? 'selected' : ''}>${o.label}</option>`)}</select>`; };
function controls() {
  const live = liveNow(), all = seatList().map(info), r = range(), cnt = (f) => all.filter((i) => hit(i, f, live.hour)).length;
  const sizes = [...new Set(all.map((i) => i.bks.length).filter((n) => n > 0))].sort((a, b) => a - b);
  const menuRows = [[0, 'By Students', all.length], ...sizes.map((n) => [n, plural(n, 'Student'), all.filter((i) => i.bks.length === n).length])];
  return html`<div class="relative mt-3">${ic('search', 15, 'pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-faint')}<input class="field !pl-10" type="search" placeholder="Search seat number, student or feature" value="${q}" data-input="seatSearch" aria-label="Search seats"></div>
    <div class="mt-3 flex flex-wrap items-center gap-1.5">${FILTERS.map(([f, l, t]) => html`<button class="fchip ${t} ${filter === f ? 'on' : ''}" data-act="seatFilter" data-f="${f}">${l}<span class="font-semibold">(${cnt(f)})</span></button>`)}
      <span class="relative"><button class="fchip t-sky ${byN ? 'on' : ''}" data-act="seatMenu" aria-haspopup="menu" aria-expanded="${String(menu)}">${byN ? plural(byN, 'Student') : 'By Students'}${ic('chevron-down', 14)}</button>
        ${menu ? html`<div class="fixed inset-0 z-20" data-act="seatMenu" aria-hidden="true"></div><div role="menu" class="absolute left-0 top-full z-30 mt-1.5 w-56 rounded-2xl border border-line bg-card p-1.5 shadow-xl">${menuRows.map(([n, l, c]) => html`<button role="menuitem" class="flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-left text-[13px] font-bold hover:bg-card2" data-act="seatByN" data-n="${n}"><span class="w-4">${byN === n ? ic('check', 15) : ''}</span>${n ? `${l} (${c})` : l}</button>`)}</div>` : ''}</span></div>
    <div class="mt-3 flex flex-wrap items-center gap-2 rounded-2xl border border-acc-bd bg-acc-bg px-3 py-2.5"><span class="w-full text-[13px] font-bold text-acc-fg sm:w-auto">Show students seated in:</span>${rsel('from', false, r.from)}<span class="text-[13px] font-bold text-acc-fg">to</span>${rsel('to', true, r.to)}
      <button class="btn btn-d btn-sm w-full sm:ml-auto sm:w-auto" data-act="findSeat" data-start="${r.from}" data-end="${r.to}">${ic('zap', 14)}Find Smart Seats</button></div>`;
}
function render() {
  const { seats, open, close } = cfg();
  return html`<section class="sec"><h2 class="sec-t">${seats}-Seat Hall Live View (${hrs(open)} – ${hrs(close)})</h2><p class="sec-s">Tap any seat or student name for full profile & history.</p>
    <div class="mt-3 flex flex-wrap items-center gap-2"><div class="seg" role="tablist" aria-label="View">${MODES.map(([m, i, l, sh]) => html`<button class="inline-flex items-center gap-1.5 !px-3 sm:!px-3.5 ${mode === m ? 'on' : ''}" role="tab" aria-selected="${String(mode === m)}" data-act="seatMode" data-mode="${m}">${ic(i, 14)}<span class="sm:hidden">${sh}</span><span class="hidden sm:inline">${l}</span></button>`)}</div>
      <button class="btn btn-s btn-sm ml-auto" data-act="repack" aria-label="Repack seats">${ic('shuffle', 14)}<span class="hidden sm:inline">Repack</span></button></div>
    ${mode === 'timeline' ? '' : controls()}<div id="seatBody" class="mt-3">${body()}</div></section>`;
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
  seatMode: (d) => { mode = d.mode; lsSet('saavli.seatMode', mode); menu = false; rerender(); },
  seatFilter: (d) => { filter = d.f; menu = false; rerender(); },
  seatMenu: () => { menu = !menu; rerender(); },
  seatByN: (d) => { byN = Number(d.n); menu = false; rerender(); },
  openSeat: (d) => { const n = Number(d.seat); if (n >= 1 && n <= cfg().seats) openSheet(() => seatSheet(n), { live: true, push: true }); },
  seatTag: (d) => { const n = Number(d.seat), cur = S.seatTags[n] || []; setSeatTags(n, cur.includes(d.tag) ? cur.filter((t) => t !== d.tag) : [...cur, d.tag]); },
});
forms.seatTagAdd = (f) => { const n = Number(f.elements.seat.value), t = f.elements.tag.value.trim(); if (!t) return; const cur = S.seatTags[n] || []; if (!cur.includes(t)) setSeatTags(n, [...cur, t]); };
inputs.seatSearch = (el) => { q = el.value.trim(); const b = document.getElementById('seatBody'); if (b) b.innerHTML = String(body()); };
inputs.seatRange = (el) => {
  const r = range(), { open, close } = cfg(); r[el.name] = Number(el.value);
  if (r.to <= r.from) { if (el.name === 'from') r.to = Math.min(close, r.from + 1); else r.from = Math.max(open, r.to - 1); }
  filter = 'range'; rerender();
};

export default { id: 'seats', label: 'Seats', icon: 'armchair', render, after: () => { if (mode === 'timeline') timelineAfter(); } };
