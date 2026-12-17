// timeline.js - the Hall Timeline: every seat as a row, every booking as a bar, free gaps as tappable dashed slots.
import { html, hourLabel, rangeLabel, hoursLabel } from '../util.js';
import { cfg, seatBookings, freeIntervals, liveNow } from '../engine.js';
import { hue } from '../ui.js';
import { nowHour } from '../util.js';

const HOUR = 52;
let scroll = { x: null, y: 0 };

export function timelineView() {
  const { seats, open, close } = cfg(), w = (close - open) * HOUR, now = nowHour(), nowX = now >= open && now < close ? (now - open) * HOUR + (new Date().getMinutes() % 30) / 30 * (HOUR / 2) : null;
  const ticks = Array.from({ length: close - open }, (_, i) => open + i);
  const rows = Array.from({ length: seats }, (_, i) => i + 1).map((n) => html`<div class="tl-row"><div class="tl-lbl flex items-center justify-center text-[11px] font-extrabold">#${n}</div>
    <div class="tl-track" style="width:${w}px">${seatBookings(n).map((b) => { const bw = (b.end - b.start) * HOUR - 2; return html`<button class="tl-bar" style="left:${(b.start - open) * HOUR + 1}px;width:${bw}px;background:hsl(${hue(b.s.name)} 45% 38%);color:#fff" data-act="openStudent" data-id="${b.sid}" title="${b.s.name} · ${rangeLabel(b.start, b.end)}">${bw > 56 ? b.s.name.split(' ')[0] : ''}</button>`; })}
      ${freeIntervals(n).filter((f) => f.end - f.start >= 1).map((f) => html`<button class="tl-gap" style="left:${(f.start - open) * HOUR + 1}px;width:${(f.end - f.start) * HOUR - 2}px" data-act="admit" data-seat="${n}" data-start="${f.start}" data-end="${f.end}" title="Free ${rangeLabel(f.start, f.end)} (${hoursLabel(f.end - f.start)}). Tap to admit here" aria-label="Free ${rangeLabel(f.start, f.end)} on seat ${n}"></button>`)}
      ${nowX !== null ? html`<span class="tl-now" style="left:${nowX}px"></span>` : ''}</div></div>`);
  return html`<div class="card overflow-hidden"><div id="tlScroll" class="overflow-auto" style="max-height:calc(100dvh - 230px);min-height:320px"><div class="tl" style="min-width:${44 + w}px">
    <div class="tl-row sticky top-0 z-[4] bg-card" style="height:26px"><div class="tl-lbl"></div><div class="tl-track" style="width:${w}px">${ticks.map((h) => html`<span class="absolute top-1 text-[10px] font-semibold text-faint" style="left:${(h - open) * HOUR + 4}px">${hourLabel(h)}</span>`)}</div></div>
    ${rows}</div></div></div>
    <p class="muted mt-2 px-1">Bars are bookings (tap for the student). Dashed boxes are free gaps of an hour or more: tap one to admit someone straight into it. The red line is now.</p>`;
}
export function timelineAfter() {
  const el = document.getElementById('tlScroll'); if (!el) return;
  const { open } = cfg();
  el.scrollLeft = scroll.x === null ? Math.max(0, (Math.max(open, liveNow().hour) - open - 1.5) * HOUR) : scroll.x; el.scrollTop = scroll.y;
  el.addEventListener('scroll', () => { scroll = { x: el.scrollLeft, y: el.scrollTop }; }, { passive: true });
  if (scroll.x === null) scroll.x = el.scrollLeft;
}
