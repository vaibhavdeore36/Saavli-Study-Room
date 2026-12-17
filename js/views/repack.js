// repack.js - the Zero-Waste Shuffle. Seats get fragmented over a year of joins and exits. This planner changes seat
// NUMBERS only (never anyone's timings) so that lightly used seats are emptied into gaps elsewhere, turning them
// into whole free seats you can sell to full-day students. Pinned students never move. One tap applies it, one tap undoes it.
import { html, inr, plural, rangeLabel, overlaps } from '../util.js';
import { S } from '../store.js';
import { cfg, seatBookings, suggestFee, studentById } from '../engine.js';
import { applyMoves } from '../ops.js';
import { ic, avatar, register, actions, openSheet, closeSheet, sheetHead, toastUndo, toast, empty } from '../ui.js';

export function planRepack({ maxMoves = 14, exclude = new Set() } = {}) {
  const { seats, open, close } = cfg();
  const model = Array.from({ length: seats + 1 }, (_, n) => (n ? seatBookings(n).map((b) => ({ sid: b.sid, idx: b.idx, start: b.start, end: b.end, pinned: !!b.s.pinned })) : []));
  const load = (n) => model[n].reduce((a, b) => a + b.end - b.start, 0);
  const fits = (n, s, e) => !model[n].some((b) => overlaps(s, e, b.start, b.end));
  const leftover = (n, s, e) => { let lo = open, hi = close; for (const b of model[n]) { if (b.end <= s) lo = Math.max(lo, b.end); if (b.start >= e) hi = Math.min(hi, b.start); } return (s - lo) + (hi - e); };
  const freeBefore = model.filter((l, n) => n && !l.length).length;
  const groups = []; let moved = 0, again = true;
  while (again && moved < maxMoves) {
    again = false;
    const cands = Array.from({ length: seats }, (_, i) => i + 1).filter((n) => model[n].length && !exclude.has(n) && !model[n].some((b) => b.pinned)).sort((a, b) => load(a) - load(b) || model[a].length - model[b].length);
    for (const x of cands) {
      if (moved + model[x].length > maxMoves) continue;
      const placed = []; let ok = true;
      for (const b of [...model[x]].sort((p, q) => (q.end - q.start) - (p.end - p.start))) {
        let best = null, cost = Infinity;
        for (let n = 1; n <= seats; n++) {
          if (n === x || !model[n].length || !fits(n, b.start, b.end)) continue;
          const c = leftover(n, b.start, b.end) - load(n) * 0.001;
          if (c < cost) { best = n; cost = c; }
        }
        if (best === null) { ok = false; break; }
        const tmp = { ...b, tmp: true }; model[best].push(tmp); placed.push({ b, to: best, tmp });
      }
      if (!ok) { placed.forEach((p) => { model[p.to] = model[p.to].filter((e) => e !== p.tmp); }); continue; }
      placed.forEach((p) => { delete p.tmp.tmp; });
      groups.push({ seat: x, moves: placed.map((p) => ({ sid: p.b.sid, idx: p.b.idx, fromSeat: x, toSeat: p.to, start: p.b.start, end: p.b.end })) });
      model[x] = []; moved += placed.length; again = true; break;
    }
  }
  const moves = groups.flatMap((g) => g.moves);
  return { groups, moves, freeBefore, freeAfter: freeBefore + groups.length, students: new Set(moves.map((m) => m.sid)).size };
}

let exclude = new Set(), plan = null;
const compute = () => { plan = planRepack({ exclude }); return plan; };
function render() {
  const p = plan || compute(), { open, close } = cfg(), value = suggestFee(close - open);
  const wantFull = S.waitlist.filter((w) => w.status === 'WAITING' && w.end - w.start >= (close - open) - 2).length;
  return html`${sheetHead('Repack hall', 'Frees whole seats by changing seat numbers only. Timings never change.')}
    ${!p.groups.length ? empty('shuffle', 'Nothing worth moving', exclude.size ? 'Everything else is already packed as tightly as it can be.' : 'Your seats are already packed well, or the remaining low-use seats contain pinned students.', exclude.size ? html`<button class="btn btn-s btn-sm" data-act="repackReset">Reset skipped seats</button>` : '') : html`
    <div class="grid grid-cols-3 gap-2"><div class="stat border-ok-bd bg-ok-bg"><div class="text-[11px] font-semibold text-ok-fg">Seats freed</div><div class="text-xl font-extrabold text-ok-fg">+${p.groups.length}</div></div>
      <div class="stat border-line bg-card"><div class="text-[11px] font-semibold text-mute">Students moved</div><div class="text-xl font-extrabold">${p.students}</div></div>
      <div class="stat border-line bg-card"><div class="text-[11px] font-semibold text-mute">Free seats</div><div class="text-xl font-extrabold">${p.freeBefore}<span class="text-mute"> → </span>${p.freeAfter}</div></div></div>
    <p class="muted mt-2">Each freed seat can be sold as a full-day seat, worth about <b class="text-ink">${inr(value)}</b>/month${wantFull ? ` · ${plural(wantFull, 'full-day request')} waiting on your waitlist` : ''}.</p>
    <div class="mt-3 space-y-3">${p.groups.map((g) => html`<div class="card-tint p-3"><div class="mb-2 flex items-center gap-2"><span class="chip chip-ok">${ic('sparkles', 11)}Frees seat #${g.seat}</span><button class="btn btn-g btn-xs ml-auto" data-act="repackSkip" data-seat="${g.seat}">Skip this seat</button></div>
      <div class="space-y-1.5">${g.moves.map((m) => { const s = studentById(m.sid); return html`<div class="flex items-center gap-2.5">${avatar(s.name, 30)}<div class="min-w-0 flex-1"><div class="pii truncate text-[13px] font-bold">${s.name}</div><div class="muted">${rangeLabel(m.start, m.end)}</div></div><span class="chip chip-mute">#${m.fromSeat}</span>${ic('arrow-right', 14, 'text-faint')}<span class="chip chip-acc">#${m.toSeat}</span></div>`; })}</div></div>`)}</div>
    <div class="mt-4 flex gap-2"><button class="btn btn-s flex-1" data-act="closeSheet">Not now</button><button class="btn btn-p flex-[2]" data-act="repackApply">${ic('check', 16)}Apply ${plural(p.moves.length, 'move')}</button></div>
    <p class="muted mt-2 text-center">You can undo this right after, and notify moved students on WhatsApp.</p>`}`;
}
register({
  repack: () => { exclude = new Set(); plan = null; openSheet(render, { size: 'wide' }); },
  repackSkip: (d) => { exclude.add(Number(d.seat)); plan = null; openSheet(render, { size: 'wide' }); },
  repackReset: () => { exclude = new Set(); plan = null; openSheet(render, { size: 'wide' }); },
  repackApply: () => {
    const shown = JSON.stringify(plan.moves), fresh = planRepack({ exclude });
    if (JSON.stringify(fresh.moves) !== shown) { plan = fresh; openSheet(render, { size: 'wide' }); toast('Seats changed while you were looking. Please review the updated plan.', { type: 'warn' }); return; }
    const ids = [...new Set(plan.moves.map((m) => m.sid))];
    applyMoves(plan.moves.map((m) => ({ sid: m.sid, idx: m.idx, toSeat: m.toSeat })));
    closeSheet(); plan = null; toastUndo(`${plural(fresh.moves.length, 'seat move')} applied. ${fresh.groups.length} seats are now free.`);
    setTimeout(() => { if (actions.msgStudio) actions.msgStudio({ tpl: 'seatChange', ids: ids.join(',') }); }, 400);
  },
});
