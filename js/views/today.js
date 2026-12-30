// today.js - the landing screen: what is happening in the hall right now and what needs the owner's attention.
import { html, inr, rupee, todayStr, curYm, addDays, plural, rangeLabel, fmtDay, dstr, lsGet, lsSet } from '../util.js';
import { S } from '../store.js';
import { activeStudents, feeSummary, liveNow, hallStats, churnList, cashFlow, monthDueCollected, findSeats } from '../engine.js';
import { ic, register, toast } from '../ui.js';
import { toggleCleaner } from '../ops.js';
import { canInstall, isIOS, isStandalone } from '../pwa.js';
import { statTile, sectionTitle, progress, seatState, SEAT_TONE, duesTotal } from '../parts.js';
import { registry } from '../core/registry.js';

export function attention() {
  const items = [], today = todayStr(), h = new Date().getHours(), act = activeStudents(), live = liveNow();
  const { amt, n } = duesTotal();
  if (n) items.push({ tone: 'bad', icon: 'triangle-alert', title: `${plural(n, 'student')} with fees pending`, text: `${inr(amt)} outstanding. Tap to send reminders or collect.`, act: 'openDues', f: 'ARREARS', btn: 'Review' });
  const due = act.filter((s) => feeSummary(s).status === 'DUE');
  if (due.length) items.push({ tone: 'warn', icon: 'clock', title: `${plural(due.length, 'fee')} due by the ${S.settings.feeDueDay}th`, text: `${inr(due.reduce((a, s) => a + feeSummary(s).dueAmt, 0))} expected this month.`, act: 'openDues', f: 'DUE', btn: 'Remind' });
  const ghosts = churnList().filter((x) => x.a.risk === 'HIGH');
  if (ghosts.length) items.push({ tone: 'warn', icon: 'ghost', title: `${plural(ghosts.length, 'ghost seat')}`, text: `${ghosts.slice(0, 3).map((x) => x.s.name.split(' ')[0]).join(', ')}${ghosts.length > 3 ? '…' : ''} paid for a seat but have not been in for ${S.settings.churnDays}+ days.`, act: 'rollCall', tab: 'radar', btn: 'Radar' });
  const log = S.attendance[today] || {};
  if (live.isOpen && !log._done && live.scheduled.length) items.push({ tone: 'info', icon: 'clipboard-check', title: 'Roll call not finished', text: `${Object.keys(log).filter((k) => k !== '_done').length} of ${live.scheduled.length} expected are marked present.`, act: 'rollCall', btn: 'Open' });
  for (const w of S.waitlist.filter((x) => x.status === 'WAITING')) {
    const m = findSeats(w.start, w.end)[0];
    if (m) items.push({ tone: 'ok', icon: 'sparkles', title: `Seat #${m.seat} fits ${w.name}`, text: `${rangeLabel(w.start, w.end)} · ${m.badge}. Offer it before someone else does.`, act: 'admitFromWait', id: w.id, btn: 'Admit' });
  }
  if (h >= 19 && !S.dayClose[today] && cashFlow(today).touched) items.push({ tone: 'info', icon: 'banknote', title: 'Close today\'s cash', text: 'Count the drawer and reconcile it with today\'s receipts.', act: 'openDayClose', date: today, btn: 'Close day' });
  const yd = addDays(today, -1);
  if (!S.dayClose[yd] && (cashFlow(yd).drawerIn > 0 || cashFlow(yd).depOut.cash > 0)) items.push({ tone: 'warn', icon: 'banknote', title: 'Yesterday was not closed', text: `${inr(cashFlow(yd).drawerIn)} cash came in${cashFlow(yd).depOut.cash > 0 ? ` and ${inr(cashFlow(yd).depOut.cash)} went out as deposit refunds` : ''}. Reconcile it now.`, act: 'openDayClose', date: yd, btn: 'Reconcile' });
  const rem = []; for (let i = -3; i <= 0; i++) { const d = addDays(today, i); ((S.calendarLogs[d] || {}).reminders || []).filter((r) => !r.done).forEach((r) => rem.push({ r, d })); }
  rem.slice(0, 3).forEach(({ r, d }) => items.push({ tone: 'info', icon: 'bell', title: r.text, text: d === today ? 'Reminder for today' : `Reminder from ${fmtDay(d)}`, act: 'openDay', date: d, btn: 'Open' }));
  if (h >= 11 && live.isOpen && !(S.calendarLogs[today] || {}).cleanerPresent) items.push({ tone: 'info', icon: 'brush-cleaning', title: 'Cleaner not marked today', text: 'Mark attendance so the monthly cleaning log stays accurate.', act: 'cleanerToday', btn: 'Mark present' });
  return [...items, ...registry.collect('attention', { today, hour: h })]; // feature modules add their own items (core/registry.js)
}

const TONE = { bad: 'border-bad-bd bg-bad-bg text-bad-fg', warn: 'border-warn-bd bg-warn-bg text-warn-fg', info: 'border-info-bd bg-info-bg text-info-fg', ok: 'border-ok-bd bg-ok-bg text-ok-fg' };
const attnCard = (a) => html`<div class="flex items-start gap-3 rounded-2xl border p-3 ${TONE[a.tone]}"><span class="mt-0.5">${ic(a.icon, 18)}</span><div class="min-w-0 flex-1"><div class="text-[13px] font-bold">${a.title}</div><div class="mt-0.5 text-xs opacity-90">${a.text}</div></div>
  <button class="btn btn-d btn-xs shrink-0 self-center" data-act="${a.act}" ${a.f ? html`data-f="${a.f}"` : ''} ${a.tab ? html`data-tab="${a.tab}"` : ''} ${a.id ? html`data-id="${a.id}"` : ''} ${a.date ? html`data-date="${a.date}"` : ''}>${a.btn}</button></div>`;

function hallMap(hour) {
  const dots = Array.from({ length: S.settings.totalSeats }, (_, i) => i + 1).map((n) => { const st = seatState(n, hour); return html`<button class="flex aspect-square items-center justify-center rounded-lg border text-[10px] font-bold ${SEAT_TONE[st.kind]}" data-act="openSeat" data-seat="${n}" aria-label="Seat ${n}: ${st.kind}">${n}</button>`; });
  return html`<div class="grid grid-cols-8 gap-1 sm:grid-cols-12 lg:grid-cols-[repeat(16,minmax(0,1fr))]">${dots}</div>
    <div class="mt-2.5 flex flex-wrap gap-x-3 gap-y-1 text-[10px] font-semibold text-mute">${[['here', 'Here'], ['expected', 'Expected'], ['later', 'Later today'], ['done', 'Finished'], ['free', 'Free']].map(([k, l]) => html`<span class="inline-flex items-center gap-1"><span class="inline-block h-2.5 w-2.5 rounded border ${SEAT_TONE[k]}"></span>${l}</span>`)}</div>`;
}

const startStep = (n, title, sub, act, label) => html`<li class="flex items-center gap-3"><span class="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-acc-bg text-xs font-extrabold text-acc-fg">${n}</span><div class="min-w-0 flex-1"><div class="text-[13px] font-bold">${title}</div><div class="muted">${sub}</div></div><button class="btn btn-s btn-sm" data-act="${act}">${label}</button></li>`;
function gettingStarted() {
  return html`<div class="card mt-4 p-4"><div class="flex items-center gap-2"><span class="text-acc">${ic('sparkles', 20)}</span><div class="text-sm font-extrabold">Let's get your hall running</div></div>
    <ol class="mt-3 space-y-3">${startStep(1, 'Admit your first student', 'Pick a seat and timing, set the fee, record the first payment.', 'admit', 'Admit')}
      ${S.settings.upiId ? '' : startStep(2, 'Add your UPI ID', 'Collecting a fee then shows a payment QR with the exact amount.', 'setPay', 'Add')}
      ${startStep(S.settings.upiId ? 2 : 3, 'Have old data?', 'Restore a backup, or bring over your Saavli V3 file.', 'restorePick', 'Restore')}</ol></div>`;
}

function render() {
  const today = todayStr(), live = liveNow(), hs = hallStats(), cf = cashFlow(today), mo = monthDueCollected(curYm()), { amt, n } = duesTotal();
  const att = S.attendance[today] || {}, here = Object.keys(att).filter((k) => k !== '_done').length, hr = new Date().getHours();
  const hello = hr < 12 ? 'Good morning' : hr < 17 ? 'Good afternoon' : 'Good evening', items = attention();
  const recent = S.activity.slice(0, 6);
  return html`<section class="sec">
    <h2 class="sec-t">${hello}, ${S.settings.actingAs}</h2><p class="sec-s">${live.isOpen ? `${plural(live.occupied, 'seat')} expected right now · ${here} checked in today` : 'The hall is closed right now'}</p>
    <div class="mt-3 grid grid-cols-2 gap-2.5 lg:grid-cols-4">
      ${statTile('In the hall today', html`${here}<span class="text-sm font-bold text-mute"> / ${live.scheduled.length || hs.active}</span>`, live.isOpen ? 'checked in vs expected now' : 'checked in today')}
      ${statTile('Collected today', rupee(cf.totalIn), cf.count ? `${plural(cf.count, 'receipt')} · cash ${inr(cf.cashIn)}` : 'No receipts yet', 'border-ok-bd bg-ok-bg')}
      ${statTile('This month', html`${mo.due ? Math.round((mo.got / mo.due) * 100) : 0}%`, html`${rupee(mo.got)} of ${rupee(mo.due)}`)}
      ${statTile('Pending dues', rupee(amt), n ? plural(n, 'student') : 'All clear', n ? 'border-bad-bd bg-bad-bg' : 'border-line bg-card')}
    </div>
    <div class="px-1 pt-2">${progress(mo.got, mo.due, 'bg-ok')}</div>
    ${items.length ? html`${sectionTitle('Needs your attention', html`<span class="chip chip-acc">${items.length}</span>`)}<div class="space-y-2">${items.map(attnCard)}</div>` : (S.students.length ? html`<div class="card mt-4 flex items-center gap-3 p-4">${ic('party-popper', 22, 'text-ok')}<div><div class="text-sm font-bold">You are all caught up</div><div class="muted">No dues, no ghosts, nothing pending. Nice.</div></div></div>` : gettingStarted())}
    ${canInstall() || (isIOS() && !isStandalone() && !lsGet('saavli.noInstall')) ? html`<div class="card mt-3 flex items-center gap-3 p-3">${ic('smartphone', 20, 'text-acc')}<div class="min-w-0 flex-1"><div class="text-[13px] font-bold">Install Saavli on this device</div><div class="muted">Opens full screen, works offline, one tap from the home screen.</div></div><button class="btn btn-p btn-sm" data-act="installApp">Install</button><button class="btn btn-g btn-sm !px-2" data-act="dismissInstall" aria-label="Dismiss">${ic('x', 15)}</button></div>` : ''}
    ${sectionTitle('Quick actions')}
    <div class="grid grid-cols-4 gap-2">${[['user-plus', 'Admit', 'admit'], ['indian-rupee', 'Collect', 'collectFee'], ['clipboard-check', 'Roll call', 'rollCall'], ['sparkles', 'Find seat', 'findSeat']].map(([i, l, a]) => html`<button class="card flex flex-col items-center gap-1.5 px-1 py-3 text-[11px] font-bold transition active:scale-95" data-act="${a}"><span class="flex h-9 w-9 items-center justify-center rounded-xl bg-acc-bg text-acc-fg">${ic(i, 19)}</span>${l}</button>`)}</div>
    ${sectionTitle('Hall right now', html`<button class="btn btn-g btn-xs" data-act="goTab" data-tab="seats">Open seats ${ic('chevron-right', 13)}</button>`)}
    <div class="card p-3">${hallMap(live.hour)}<div class="mt-3 flex items-center gap-3 text-xs text-mute"><span>${hs.util}% of seat-hours sold</span><span>·</span><span>${plural(hs.emptySeats, 'seat')} totally free</span><span>·</span><span>${hs.shared} shared</span></div></div>
    ${recent.length ? html`${sectionTitle('Recent activity', html`<button class="btn btn-g btn-xs" data-act="openHistory">See all ${ic('chevron-right', 13)}</button>`)}<div class="card divide-y divide-line">${recent.map((a) => html`<div class="flex items-start gap-3 px-3.5 py-2.5"><span class="mt-0.5 text-faint">${ic(a.type === 'pay' ? 'indian-rupee' : a.type === 'admit' ? 'user-plus' : a.type === 'leave' ? 'door-open' : a.type === 'undo' ? 'undo-2' : 'history', 15)}</span><div class="min-w-0 flex-1 text-[13px]">${a.text}</div><div class="shrink-0 text-[11px] text-faint">${fmtDay(dstr(new Date(a.t)))}</div></div>`)}</div>` : ''}
  </section>`;
}

register({
  cleanerToday: () => { toggleCleaner(todayStr()); toast('Cleaner marked present'); },
  dismissInstall: () => { lsSet('saavli.noInstall', '1'); document.querySelector('[data-act=dismissInstall]')?.closest('.card')?.remove(); },
});
export default { id: 'today', label: 'Today', icon: 'sun', render, badge: () => attention().filter((a) => a.tone === 'bad' || a.tone === 'warn').length };
