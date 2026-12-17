// finder.js - the smart seat finder: ranks every seat for a time range (perfect fits first, empty seats protected
// for full-day buyers) and offers a two-seat split when nothing is free. The result list is reused by admission.
import { html, raw, rangeLabel, hourLabel, hoursLabel, inr } from '../util.js';
import { S } from '../store.js';
import { findSeats, splitSuggestion, suggestFee, validSlot, cfg } from '../engine.js';
import { ic, register, actions, inputs, openSheet, sheetHead, hourSelect, field } from '../ui.js';

const KIND = { perfect: 'chip-ok', fit: 'chip-info', full: 'chip-acc', empty: 'chip-mute' };
export const presets = () => { const { open, close } = cfg(); return [['Morning', Math.max(open, 6), Math.min(close, 12)], ['Day', Math.max(open, 9), Math.min(close, 18)], ['Evening', Math.max(open, 17), Math.min(close, 23)], ['Full day', open, close]]; };

/** A ranked list of seats for [start,end). `act` is the data-act fired by each "Use" button. */
export function seatOptions(start, end, { ignore = null, act = 'finderPick', limit = 6, all = false, extra = '' } = {}) {
  if (!validSlot(start, end)) return html`<div class="muted px-1 py-3">Choose a valid time range inside hall hours.</div>`;
  const res = findSeats(start, end, { ignore }), shown = all ? res : res.slice(0, limit);
  if (!res.length) {
    const sp = splitSuggestion(start, end);
    return html`<div class="card-tint p-3 text-[13px]"><div class="font-bold">No single seat is free for ${rangeLabel(start, end)}</div>
      ${sp ? html`<p class="muted mt-1">Split option: seat <b>#${sp.seatA}</b> until ${hourLabel(sp.mid)}, then seat <b>#${sp.seatB}</b> for ${rangeLabel(sp.mid, end)}.</p>
        <div class="mt-2 flex gap-2"><button class="btn btn-acc btn-xs" data-act="${act}" data-seat="${sp.seatA}" data-start="${start}" data-end="${sp.mid}" ${raw(extra)}>Use #${sp.seatA}</button><button class="btn btn-acc btn-xs" data-act="${act}" data-seat="${sp.seatB}" data-start="${sp.mid}" data-end="${end}" ${raw(extra)}>Use #${sp.seatB}</button></div>` : html`<p class="muted mt-1">Every seat clashes with someone in that window.</p>`}
      <button class="btn btn-s btn-xs mt-2" data-act="waitAdd" data-start="${start}" data-end="${end}">${ic('hourglass', 13)}Add to waitlist</button></div>`;
  }
  return html`<div class="space-y-2">${shown.map((r) => html`<div class="row flex items-center gap-3">
    <div class="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-ink text-sm font-extrabold text-bg">#${r.seat}</div>
    <div class="min-w-0 flex-1"><div class="flex flex-wrap items-center gap-1.5"><span class="chip ${KIND[r.kind]}">${r.badge}</span>${r.tags.map((t) => html`<span class="chip chip-mute">${t}</span>`)}</div>
      <div class="muted mt-1 truncate">${r.shared ? `Shares with ${r.bookings.map((b) => `${b.s.name.split(' ')[0]} ${rangeLabel(b.start, b.end)}`).join(', ')}` : 'Empty all day'}</div></div>
    <button class="btn btn-p btn-sm" data-act="${act}" data-seat="${r.seat}" data-start="${start}" data-end="${end}" ${raw(extra)}>Use</button></div>`)}
    ${!all && res.length > limit ? html`<button class="btn btn-g btn-sm btn-block" data-act="finderMore">Show all ${res.length} seats</button>` : ''}</div>`;
}

let fs = { start: 17, end: 23, all: false };
function renderFinder() {
  const hrs = fs.end - fs.start;
  return html`${sheetHead('Find a seat', 'Best fits first, so empty seats stay free for full-day students')}
    <div class="no-scrollbar -mx-1 mb-3 flex gap-1.5 overflow-x-auto px-1">${presets().map(([l, a, b]) => html`<button class="fchip ${fs.start === a && fs.end === b ? 'on' : ''}" data-act="finderPreset" data-start="${a}" data-end="${b}">${l}</button>`)}</div>
    <form class="grid grid-cols-2 gap-2" data-form="finder" data-change="finderRange">${field('From', hourSelect('start', false, fs.start))}${field('To', hourSelect('end', true, fs.end))}</form>
    <div class="muted mt-2">${hoursLabel(Math.max(0, hrs))} · suggested fee <b class="text-ink">${inr(suggestFee(Math.max(0, hrs)))}</b>/month${S.settings.rateCard.enabled ? ' (rate card)' : ''}</div>
    <div class="mt-3">${seatOptions(fs.start, fs.end, { all: fs.all })}</div>`;
}
const openFinder = (d = {}) => { fs = { start: Number(d.start) || fs.start, end: Number(d.end) || fs.end, all: false }; const { open, close } = cfg(); fs.start = Math.max(open, fs.start); fs.end = Math.min(close, fs.end); openSheet(renderFinder, { size: 'wide' }); };
register({
  findSeat: (d) => openFinder(d),
  finderPreset: (d) => { fs.start = Number(d.start); fs.end = Number(d.end); fs.all = false; openSheet(renderFinder, { size: 'wide' }); },
  finderMore: () => { fs.all = true; openSheet(renderFinder, { size: 'wide' }); },
  finderPick: (d) => { if (actions.admit) actions.admit({ seat: d.seat, start: d.start, end: d.end }); },
});
inputs.finderRange = (f) => { fs.start = Number(f.elements.start.value); fs.end = Number(f.elements.end.value); if (fs.end <= fs.start) fs.end = Math.min(cfg().close, fs.start + 0.5); fs.all = false; openSheet(renderFinder, { size: 'wide' }); };
export { openFinder };
