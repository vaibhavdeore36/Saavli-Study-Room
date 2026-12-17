// profile.js - the student sheet: fee status, seat slots, month-by-month ledger, receipts, attendance strip, history.
import { html, inr, rupee, fmtDate, fmtDay, ymLabel, ymRunsLabel, rangeLabel, hoursLabel, addDays, todayStr, phone10, plural } from '../util.js';
import { S, LANGS } from '../store.js';
import { studentById, feeSummary, tenure, attendanceStats, studentHours } from '../engine.js';
import { markPresent } from '../ops.js';
import { ic, register, openSheet, refreshSheet, sheetHead, avatar, feeChip, kv, toast } from '../ui.js';
import './studentops.js';

let showAllMonths = false;
const MODE_ICON = { UPI: 'smartphone', Cash: 'banknote', Bank: 'wallet', Other: 'coins' };

function feeLine(s, f) {
  if (s.status === 'LEFT') return `Left ${s.leftDate ? fmtDate(s.leftDate) : ''}. ${f.arrears.length ? `${inr(f.arrearsAmt)} was still pending.` : 'All fees settled.'}`;
  if (f.status === 'ARREARS') return `${plural(f.arrears.length, 'month')} pending: ${ymRunsLabel(f.arrearMonths)}. ${inr(f.arrearsAmt)} to collect.`;
  if (f.status === 'DUE') return `${ymLabel(f.dueSoon[0].ym)} fee of ${inr(f.dueAmt)} is due by the ${S.settings.feeDueDay}th.`;
  if (f.status === 'ADVANCE') return `Paid ahead until ${ymLabel(f.paidTill)}.`;
  return 'Fully paid up to date.';
}
function heat(s) {
  const today = todayStr(), cells = [];
  for (let i = 20; i >= 0; i--) {
    const d = addDays(today, -i), day = S.attendance[d], taken = day && Object.keys(day).some((k) => k !== '_done'), here = day && day[s.id];
    const tone = here ? 'bg-ok' : taken && (i > 0 || day._done) ? 'bg-bad/70' : 'bg-line';
    cells.push(html`<span class="h-6 flex-1 rounded ${tone}" title="${fmtDay(d)}: ${here ? `present ${here}` : taken ? 'absent' : 'not recorded'}"></span>`);
  }
  return html`<div class="flex gap-[3px]" role="img" aria-label="Attendance over the last 21 days">${cells}</div>`;
}
function monthRow(r) {
  const st = r.st === 'PAID' ? html`<span class="chip chip-ok">Paid</span>` : r.st === 'ARREAR' ? html`<span class="chip chip-bad">${r.partial ? `${inr(r.bal)} left` : 'Pending'}</span>` : r.st === 'DUE' ? html`<span class="chip chip-warn">${r.partial ? `${inr(r.bal)} left` : 'Due'}</span>` : html`<span class="chip chip-mute">Upcoming</span>`;
  return html`<div class="flex items-center gap-2 py-1.5 text-[13px]"><span class="w-20 font-semibold">${ymLabel(r.ym)}</span><span class="flex-1 text-mute">${rupee(r.paid)} of ${rupee(r.due)}</span>${st}</div>`;
}
function payRow(s, p) {
  return html`<div class="py-2.5 ${p.voided ? 'opacity-60' : ''}"><div class="flex items-center gap-2"><span class="flex h-8 w-8 items-center justify-center rounded-lg bg-card2 text-mute">${ic(MODE_ICON[p.mode] || 'coins', 15)}</span>
    <div class="min-w-0 flex-1"><div class="flex items-center gap-2 text-[13px] font-bold ${p.voided ? 'line-through' : ''}">${rupee(p.amount)}<span class="font-semibold text-mute">${p.mode}</span>${p.voided ? html`<span class="chip chip-bad">Voided</span>` : ''}</div>
      <div class="muted">${fmtDate(p.date)} · ${ymRunsLabel(p.months)} · ${p.receiptNo}${p.note ? ` · ${p.note}` : ''}</div>${p.voided && p.voidReason ? html`<div class="text-[11px] text-bad-fg">Reason: ${p.voidReason}</div>` : ''}</div>
    ${p.voided ? '' : html`<button class="btn btn-g btn-xs" data-act="receiptShare" data-id="${s.id}" data-pid="${p.id}" aria-label="Share receipt">${ic('share-2', 14)}</button><button class="btn btn-g btn-xs" data-act="payVoid" data-id="${s.id}" data-pid="${p.id}" aria-label="Void payment">${ic('ban', 14)}</button>`}</div></div>`;
}
export function profile(id) {
  const s = studentById(id) || S.students.find((x) => x.id === id);
  if (!s) return html`${sheetHead('Student not found')}<p class="muted">This student no longer exists.</p>`;
  const f = feeSummary(s), t = tenure(s), a = attendanceStats(s), left = s.status === 'LEFT', rows = [...f.rows].reverse(), today = S.attendance[todayStr()] || {};
  return html`${sheetHead(s.name, `${s.exam} · ${LANGS[s.lang] || 'English'}`, html`<button class="btn btn-s btn-sm" data-act="stuEdit" data-id="${s.id}">${ic('pencil', 14)}Edit</button>`)}
    <div class="flex items-center gap-3">${avatar(s.name, 52)}<div class="min-w-0 flex-1"><div class="flex flex-wrap items-center gap-1.5">${left ? html`<span class="chip chip-mute">Left</span>` : feeChip(s)}${s.pinned ? html`<span class="chip chip-acc">${ic('pin', 11)}Pinned</span>` : ''}${t.rejoined ? html`<span class="chip chip-info">Rejoined</span>` : ''}${a.risk === 'HIGH' ? html`<span class="chip chip-bad">${ic('ghost', 11)}Ghost seat</span>` : a.risk === 'MED' ? html`<span class="chip chip-warn">Irregular</span>` : ''}</div>
      <div class="muted mt-1">Member ${t.current} month${t.current === 1 ? '' : 's'}${t.previous ? ` (+${t.previous} earlier)` : ''} · since ${ymLabel(t.joined)}</div></div></div>
    <div class="mt-3 flex flex-wrap gap-2"><a class="btn btn-s btn-sm" href="tel:${phone10(s.phone)}">${ic('phone', 14)}Call</a><button class="btn btn-wa btn-sm" data-act="msgStudio" data-ids="${s.id}">${ic('message-circle', 14)}Message</button>${!left && !today[s.id] ? html`<button class="btn btn-s btn-sm" data-act="stuPresent" data-id="${s.id}">${ic('user-check', 14)}Mark present</button>` : ''}</div>
    <div class="card-tint mt-4 p-3.5"><div class="flex items-center gap-2"><div class="text-[13px] font-bold">Fee</div><span class="ml-auto text-sm font-extrabold">${rupee(f.fee)}<span class="text-xs font-semibold text-mute">/month</span></span></div><p class="mt-1 text-[13px]">${feeLine(s, f)}</p>
      <div class="mt-3 flex gap-2">${left ? html`<button class="btn btn-p btn-sm" data-act="stuRejoin" data-id="${s.id}">${ic('rotate-ccw', 14)}Rejoin</button>` : html`<button class="btn btn-p btn-sm" data-act="collectFee" data-id="${s.id}">${ic('indian-rupee', 14)}Collect fee</button>`}<button class="btn btn-s btn-sm" data-act="stuFee" data-id="${s.id}">Change fee</button>${f.arrears.length && !left ? html`<button class="btn btn-warn btn-sm" data-act="msgStudio" data-tpl="arrears" data-ids="${s.id}">${ic('bell', 14)}Remind</button>` : ''}</div></div>
    ${!left ? html`<div class="lbl mt-5">Seat and timing · ${hoursLabel(studentHours(s))}/day</div><div class="space-y-1.5">${s.slots.map((sl, i) => html`<div class="row flex items-center gap-3"><button class="flex min-w-0 flex-1 items-center gap-3 text-left" data-act="openSeat" data-seat="${sl.seat}"><span class="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-ink text-xs font-extrabold text-bg">#${sl.seat}</span><span class="text-[13px] font-semibold">${rangeLabel(sl.start, sl.end)}</span></button><button class="btn btn-s btn-xs" data-act="slotMove" data-id="${s.id}" data-idx="${i}">Change</button>${s.slots.length > 1 ? html`<button class="btn btn-g btn-xs" data-act="slotDel" data-id="${s.id}" data-idx="${i}" aria-label="Remove slot">${ic('trash-2', 13)}</button>` : ''}</div>`)}</div><button class="btn btn-g btn-sm mt-1" data-act="slotAdd" data-id="${s.id}">${ic('plus', 14)}Add another time slot</button>` : ''}
    <div class="lbl mt-5">Attendance · last 21 days</div>${heat(s)}<div class="muted mt-1.5">${a.taken ? `Came ${a.present} of ${a.taken} recorded days (${Math.round((a.rate || 0) * 100)}%)` : 'No roll call recorded yet'}${a.last ? ` · last seen ${fmtDay(a.last)}` : ''}${a.streak >= 2 ? ` · missed ${a.streak} in a row` : ''}</div>
    <div class="lbl mt-5">Fee months</div><div class="divide-y divide-line">${(showAllMonths ? rows : rows.slice(0, 5)).map(monthRow)}</div>${rows.length > 5 ? html`<button class="btn btn-g btn-sm mt-1" data-act="monthsToggle">${showAllMonths ? 'Show fewer' : `Show all ${rows.length} months`}</button>` : ''}
    <div class="lbl mt-5">Payments${s.payments.length ? ` · ${plural(s.payments.filter((p) => !p.voided).length, 'receipt')}` : ''}</div>${s.payments.length ? html`<div class="divide-y divide-line">${s.payments.map((p) => payRow(s, p))}</div>` : html`<div class="muted">No payments recorded yet.</div>`}
    <div class="lbl mt-5">Details</div><div class="divide-y divide-line">${kv('Mobile', html`<span class="pii">${s.phone}</span>`)}${s.parentName || s.parentPhone ? kv('Parent', html`<span class="pii">${s.parentName}${s.parentPhone ? ` · ${s.parentPhone}` : ''}</span>`) : ''}${s.address ? kv('Area', s.address) : ''}${kv('Total paid', rupee(f.totalPaid))}${kv('Admitted', fmtDate(s.createdAt))}${s.notes ? kv('Notes', s.notes) : ''}</div>
    ${s.seatHistory.length ? html`<div class="lbl mt-5">Seat history</div><div class="space-y-1">${s.seatHistory.slice(0, 6).map((h) => html`<div class="flex gap-2 text-xs"><span class="w-14 shrink-0 text-faint">${fmtDay(h.date)}</span><span>#${h.fromSeat} ${h.fromTime} → #${h.toSeat} ${h.toTime}${h.reason ? ` · ${h.reason}` : ''}</span></div>`)}</div>` : ''}
    <div class="mt-6 flex flex-wrap gap-2 border-t border-line pt-4">${left ? '' : html`<button class="btn btn-warn btn-sm" data-act="stuLeave" data-id="${s.id}">${ic('door-open', 14)}Mark as left</button>`}<button class="btn btn-bad btn-sm" data-act="stuDelete" data-id="${s.id}">${ic('trash-2', 14)}Delete record</button></div>`;
}
register({
  openStudent: (d) => { showAllMonths = false; openSheet(() => profile(d.id), { live: true, push: true }); },
  monthsToggle: () => { showAllMonths = !showAllMonths; refreshSheet(); },
  stuPresent: (d) => { markPresent(todayStr(), d.id); toast('Marked present'); },
});
