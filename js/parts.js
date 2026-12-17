// parts.js - small presentational pieces shared by several screens.
import { html, rangeLabel, todayStr, inr, rupee } from './util.js';
import { S } from './store.js';
import { seatBookings, liveNow, feeSummary } from './engine.js';
import { ic, avatar, feeChip } from './ui.js';

export const slotsText = (s) => s.slots.map((sl) => `#${sl.seat} ${rangeLabel(sl.start, sl.end)}`).join(' · ');
export const slotChips = (s) => s.slots.map((sl) => html`<span class="chip chip-mute">${ic('armchair', 11)}#${sl.seat} · ${rangeLabel(sl.start, sl.end)}</span>`);

export const studentRow = (s, { sub = null, right = null, act = 'openStudent' } = {}) => html`<button class="flex w-full items-center gap-3 rounded-xl px-2.5 py-2.5 text-left transition hover:bg-card2" data-act="${act}" data-id="${s.id}">
  ${avatar(s.name, 40)}<span class="min-w-0 flex-1"><span class="flex items-center gap-1.5"><span class="pii truncate text-sm font-bold">${s.name}</span>${s.pinned ? ic('pin', 12, 'text-acc') : ''}${s.status === 'LEFT' ? html`<span class="chip chip-mute">Left</span>` : ''}</span>
  <span class="block truncate text-xs text-mute">${sub === null ? html`${s.exam} · ${slotsText(s)}` : sub}</span></span>${right === null ? feeChip(s) : right}</button>`;

export const statTile = (label, value, sub = '', tone = '') => html`<div class="stat ${tone || 'border-line bg-card'}"><div class="text-[11px] font-semibold text-mute">${label}</div><div class="tnum mt-0.5 text-xl font-extrabold leading-tight">${value}</div>${sub ? html`<div class="mt-0.5 text-[11px] text-mute">${sub}</div>` : ''}</div>`;

export const sectionTitle = (title, right = '') => html`<div class="mb-2 mt-5 flex items-center gap-2 px-1"><h2 class="text-[13px] font-extrabold uppercase tracking-wide text-mute">${title}</h2><span class="ml-auto">${right}</span></div>`;

export const progress = (value, max, tone = 'bg-acc') => html`<div class="bar-bg"><div class="absolute inset-y-0 left-0 rounded-full ${tone}" style="width:${max ? Math.min(100, Math.round((value / max) * 100)) : 0}%"></div></div>`;

/** What is happening on a seat right now: here (marked present), expected, later today, done, free. */
export function seatState(seat, hour = liveNow().hour) {
  const bks = seatBookings(seat), att = S.attendance[todayStr()] || {};
  const now = bks.find((b) => hour >= b.start && hour < b.end);
  if (now) return { kind: att[now.sid] ? 'here' : 'expected', b: now };
  const later = bks.find((b) => b.start > hour);
  if (later) return { kind: 'later', b: later };
  return { kind: bks.length ? 'done' : 'free', b: null };
}
export const SEAT_TONE = {
  here: 'bg-acc text-acc-on border-acc', expected: 'bg-acc-bg text-acc-fg border-acc-bd', later: 'bg-info-bg text-info-fg border-info-bd',
  done: 'bg-card2 text-faint border-line', free: 'bg-card text-faint border-dashed border-line',
};
export const duesTotal = () => { let amt = 0, n = 0; for (const s of S.students) { if (s.status === 'LEFT') continue; const f = feeSummary(s); if (f.status === 'ARREARS') { amt += f.arrearsAmt; n++; } } return { amt, n }; };
export { inr, rupee };
