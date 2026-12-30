// profile.js - the student sheet in the V3 style: name and contact line, tinted membership + arrears box, grey contact box,
// amber notes, a mint "fees paid record", then the extras (seat and timing editor, attendance strip, fee months, seat history)
// and a sticky footer with Edit Details / WhatsApp Receipt / Record Fee.
import { html, inr, rupee, fmtDate, fmtDay, ymLabel, ymRunsLabel, rangeLabel, hoursLabel, addDays, todayStr, phone10, plural, ymIdx, curYm, isUtr } from '../util.js';
import { S, LANGS } from '../store.js';
import { studentById, feeSummary, tenure, attendanceStats, studentHours } from '../engine.js';
import { markPresent } from '../ops.js';
import { kindLabel } from '../lib/charges.js';
import { ic, register, openSheet, refreshSheet, sheetHead, feeChip, kv, toast } from '../ui.js';
import './studentops.js';
import { depositCard } from './deposits.js';

let showAllMonths = false, showAllPays = false;
const MODE_ICON = { UPI: 'smartphone', Cash: 'banknote', Bank: 'wallet', Other: 'coins' };

/** The fee status sentence, with the tone it should be shown in. */
function feeLine(s, f) {
  if (s.status === 'LEFT') return ['text-mute', `Left ${s.leftDate ? fmtDate(s.leftDate) : ''}. ${f.arrears.length ? `${inr(f.arrearsAmt)} was still pending.` : 'All fees settled.'}`];
  if (f.status === 'ARREARS') return ['text-bad-fg', `${plural(f.arrears.length, 'month')} pending: ${ymRunsLabel(f.arrearMonths)}. ${inr(f.arrearsAmt)} to collect.`];
  if (f.status === 'DUE') return ['text-warn-fg', `${ymLabel(f.dueSoon[0].ym)} fee of ${inr(f.dueAmt)} is due by the ${S.settings.feeDueDay}th.`];
  if (f.status === 'ADVANCE') return ['text-info-fg', `Paid ahead until ${ymLabel(f.paidTill)}.`];
  return ['text-ok-fg', 'Fully paid up to date.'];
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
/** One payment as a mint box (grey and struck through when voided). */
function payBox(s, p) {
  const ms = Object.keys(p.alloc || {}).length ? Object.keys(p.alloc).sort() : p.months || [];
  return html`<div class="rounded-2xl border p-3 ${p.voided ? 'border-line bg-card2 opacity-70' : 'border-ok-bd bg-ok-bg'}"><div class="flex items-center gap-2.5"><span class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-card text-ok-fg">${ic(MODE_ICON[p.mode] || 'coins', 16)}</span>
    <div class="min-w-0 flex-1"><div class="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[14px] font-extrabold ${p.voided ? 'line-through' : 'text-ok-fg'}">${rupee(p.amount)}<span class="text-[12px] font-semibold text-mute">${p.mode}</span>${kindLabel(p) ? html`<span class="chip chip-info">${kindLabel(p)}</span>` : p.fromDeposit ? html`<span class="chip chip-info">From deposit</span>` : ''}${p.voided ? html`<span class="chip chip-bad">Voided</span>` : ''}${p.discount > 0 && !p.voided ? html`<span class="chip chip-acc">${inr(p.discount)} discount</span>` : ''}</div>
      <div class="muted">${fmtDate(p.date)}${ms.length ? ` · ${ymRunsLabel(ms)}` : ''} · ${p.receiptNo}${isUtr(p.ref) ? ` · UTR ${p.ref}` : ''}${p.note ? ` · ${p.note}` : ''}</div>${p.voided && p.voidReason ? html`<div class="text-[11px] text-bad-fg">Reason: ${p.voidReason}</div>` : ''}</div>
    ${p.voided ? '' : html`<button class="btn btn-g btn-xs" data-act="receiptShare" data-id="${s.id}" data-pid="${p.id}" aria-label="Share receipt">${ic('share-2', 14)}</button><button class="btn btn-g btn-xs" data-act="receiptPdf" data-id="${s.id}" data-pid="${p.id}" aria-label="Receipt as PDF">${ic('file-text', 14)}</button>${p.fromDeposit ? html`<button class="btn btn-g btn-xs" data-act="depVoid" data-id="${s.id}" data-did="${p.fromDeposit}" aria-label="Cancel the deposit settlement that made this payment">${ic('ban', 14)}</button>` : html`<button class="btn btn-g btn-xs" data-act="payVoid" data-id="${s.id}" data-pid="${p.id}" aria-label="Void payment">${ic('ban', 14)}</button>`}`}</div></div>`;
}
const newest = (s) => [...s.payments].sort((a, b) => b.date.localeCompare(a.date) || String(b.receiptNo || '').localeCompare(String(a.receiptNo || '')));

export function profile(id) {
  const s = studentById(id) || S.students.find((x) => x.id === id);
  if (!s) return html`${sheetHead('Student not found')}<p class="muted">This student no longer exists.</p>`;
  const f = feeSummary(s), t = tenure(s), a = attendanceStats(s), left = s.status === 'LEFT', rows = [...f.rows].reverse(), today = S.attendance[todayStr()] || {};
  const sp = s.spells[s.spells.length - 1], n = ymIdx(curYm()) - ymIdx(sp.from), pays = newest(s), live = pays.filter((p) => !p.voided), [tone, line] = feeLine(s, f);
  const seatsTxt = s.slots.map((sl) => `Seat #${sl.seat} (${rangeLabel(sl.start, sl.end)})`).join(', ');
  const sub = html`${s.exam} • <span class="pii inline-flex items-center gap-1">${ic('phone', 12)}${s.phone}</span>${left ? '' : html` • ${seatsTxt}`}`;
  return html`${sheetHead(s.name, sub, '', 'pii text-acc-fg')}
    <div class="flex flex-wrap gap-1.5">${left ? html`<span class="chip chip-mute">Left${s.leftDate ? ` ${fmtDay(s.leftDate)}` : ''}</span>${s.leftReason ? html`<span class="chip chip-mute">Reason: ${s.leftReason}</span>` : ''}` : feeChip(s)}<span class="chip chip-acc">Joined ${ymLabel(sp.from)}</span>${left ? '' : html`<span class="chip chip-ok">${n < 1 ? 'New this month' : `Since ${plural(n, 'mo')}`}</span>`}
      ${s.pinned ? html`<span class="chip chip-seat">${ic('pin', 11)}Pinned</span>` : ''}${t.rejoined ? html`<span class="chip chip-info">Rejoined</span>` : ''}${a.risk === 'HIGH' ? html`<span class="chip chip-bad">${ic('ghost', 11)}Ghost seat</span>` : a.risk === 'MED' ? html`<span class="chip chip-warn">Irregular</span>` : ''}</div>
    <div class="mt-3 flex flex-wrap gap-2"><a class="btn btn-s btn-sm" href="tel:${phone10(s.phone)}">${ic('phone', 14)}Call</a><button class="btn btn-wa btn-sm" data-act="msgStudio" data-ids="${s.id}">${ic('message-circle', 14)}Message</button>${!left && !today[s.id] ? html`<button class="btn btn-s btn-sm" data-act="stuPresent" data-id="${s.id}">${ic('user-check', 14)}Mark present</button>` : ''}</div>

    <div class="mt-4 rounded-2xl border border-acc-bd bg-acc-bg p-3.5"><div class="ttl-sm">Membership details &amp; arrears</div>
      <div class="mt-1.5 divide-y divide-acc-bd/60">${kv('Current spell', `${ymLabel(sp.from)} – ${sp.to ? ymLabel(sp.to) : 'Present'} (${plural(t.current, 'month')})`)}${t.previous ? kv('Earlier stays', `${plural(t.previous, 'month')} before this spell`) : ''}${kv('Monthly fee', html`${rupee(f.fee)}<span class="text-xs font-semibold text-mute"> /month</span>`)}${kv('Total paid', rupee(f.totalPaid))}
        <div class="py-1.5 text-[13px]"><div class="text-mute">Arrears status</div>${f.arrears.length && !left ? html`<button class="mt-0.5 text-left font-bold underline decoration-dotted underline-offset-4 ${tone}" data-act="collectFee" data-id="${s.id}">${line}</button>` : html`<div class="mt-0.5 font-bold ${tone}">${line}</div>`}</div></div>
      <div class="mt-3 flex flex-wrap gap-2">${left ? html`<button class="btn btn-p btn-sm" data-act="stuRejoin" data-id="${s.id}">${ic('rotate-ccw', 14)}Rejoin</button>` : html`<button class="btn btn-p btn-sm" data-act="collectFee" data-id="${s.id}">${ic('indian-rupee', 14)}Collect fee</button>`}<button class="btn btn-s btn-sm" data-act="stuFee" data-id="${s.id}">Change fee</button><button class="btn btn-s btn-sm" data-act="charges" data-id="${s.id}">${ic('receipt', 14)}Other charges</button>${f.arrears.length && !left ? html`<button class="btn btn-warn btn-sm" data-act="msgStudio" data-tpl="arrears" data-ids="${s.id}">${ic('bell', 14)}Remind</button>` : ''}</div></div>

    ${depositCard(s)}

    <div class="panel mt-3 space-y-1.5 text-[13px]"><div class="ttl-sm !text-mute">Contact &amp; address</div>
      ${s.parentName || s.parentPhone ? html`<div><span class="text-mute">Parent:</span> <b class="pii">${s.parentName}${s.parentPhone ? ` · ${s.parentPhone}` : ''}</b></div>` : ''}${s.address ? html`<div><span class="text-mute">Area:</span> <b>${s.address}</b></div>` : ''}
      <div><span class="text-mute">Language:</span> <b>${LANGS[s.lang] || 'English'}</b> <span class="text-faint">•</span> <span class="text-mute">Admitted:</span> <b>${fmtDate(s.createdAt)}</b></div></div>
    <div class="mt-3 rounded-2xl border border-acc-bd bg-acc-bg p-3.5"><div class="flex items-center gap-2"><div class="ttl-sm">Notes</div><button class="btn btn-g btn-xs ml-auto" data-act="stuNotes" data-id="${s.id}">${ic('pencil', 13)}${s.notes ? 'Edit' : 'Add'}</button></div><p class="mt-1 whitespace-pre-line text-[13px] ${s.notes ? '' : 'text-mute'}">${s.notes || 'No notes yet.'}</p></div>

    <div class="mt-5 flex items-end justify-between gap-3"><div class="ttl-sm !text-ok-fg">Fees paid record</div><div class="text-[12px] text-mute">Total paid <b class="money text-ok-fg">${inr(f.totalPaid)}</b>${live.length ? ` · ${plural(live.length, 'receipt')}` : ''}</div></div>
    ${pays.length ? html`<div class="mt-2 space-y-2">${(showAllPays ? pays : pays.slice(0, 4)).map((p) => payBox(s, p))}</div>${pays.length > 4 ? html`<button class="btn btn-g btn-sm mt-1" data-act="paysToggle">${showAllPays ? 'Show fewer' : `Show all ${pays.length} payments`}</button>` : ''}` : html`<div class="muted mt-2">No payments recorded yet.</div>`}

    ${!left ? html`<div class="ttl-sm mt-5 !text-mute">Seat and timing · ${hoursLabel(studentHours(s))}/day</div><div class="mt-1.5 space-y-1.5">${s.slots.map((sl, i) => html`<div class="row flex items-center gap-3"><button class="flex min-w-0 flex-1 items-center gap-3 text-left" data-act="openSeat" data-seat="${sl.seat}"><span class="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-ink text-xs font-extrabold text-bg">#${sl.seat}</span><span class="text-[13px] font-semibold">${rangeLabel(sl.start, sl.end)}</span></button><button class="btn btn-s btn-xs" data-act="slotMove" data-id="${s.id}" data-idx="${i}">Change</button>${s.slots.length > 1 ? html`<button class="btn btn-g btn-xs" data-act="slotDel" data-id="${s.id}" data-idx="${i}" aria-label="Remove slot">${ic('trash-2', 13)}</button>` : ''}</div>`)}</div><button class="btn btn-g btn-sm mt-1" data-act="slotAdd" data-id="${s.id}">${ic('plus', 14)}Add another time slot</button>` : ''}
    <div class="ttl-sm mt-5 !text-mute">Attendance · last 21 days</div><div class="mt-1.5">${heat(s)}</div><div class="muted mt-1.5">${a.taken ? `Came ${a.present} of ${a.taken} recorded days (${Math.round((a.rate || 0) * 100)}%)` : 'No roll call recorded yet'}${a.last ? ` · last seen ${fmtDay(a.last)}` : ''}${a.streak >= 2 ? ` · missed ${a.streak} in a row` : ''}</div>
    <div class="ttl-sm mt-5 !text-mute">Fee months</div><div class="mt-1 divide-y divide-line">${(showAllMonths ? rows : rows.slice(0, 5)).map(monthRow)}</div>${rows.length > 5 ? html`<button class="btn btn-g btn-sm mt-1" data-act="monthsToggle">${showAllMonths ? 'Show fewer' : `Show all ${rows.length} months`}</button>` : ''}
    ${s.seatHistory.length ? html`<div class="ttl-sm mt-5 !text-mute">Seat change history (${s.seatHistory.length})</div><div class="mt-1.5 space-y-1">${s.seatHistory.slice(0, 6).map((h) => html`<div class="flex gap-2 text-xs"><span class="w-14 shrink-0 text-faint">${fmtDay(h.date)}</span><span>#${h.fromSeat} ${h.fromTime} → #${h.toSeat} ${h.toTime}${h.reason ? ` · ${h.reason}` : ''}</span></div>`)}</div>` : ''}
    <div class="mt-6 flex flex-wrap gap-2 border-t border-line pt-4"><button class="btn btn-s btn-sm" data-act="openHistory" data-student="${s.id}">${ic('history', 14)}History</button>${left ? '' : html`<button class="btn btn-warn btn-sm" data-act="stuLeave" data-id="${s.id}">${ic('door-open', 14)}Mark as left</button>`}<button class="btn btn-bad btn-sm" data-act="stuDelete" data-id="${s.id}">${ic('trash-2', 14)}Delete record</button></div>

    <div class="sheet-foot"><button class="btn btn-d btn-sm flex-1" data-act="stuEdit" data-id="${s.id}">${ic('pencil', 14)}<span>Edit<span class="max-sm:hidden"> Details</span></span></button>
      ${live.length ? html`<button class="btn btn-wao btn-sm flex-1" data-act="receiptShare" data-id="${s.id}" data-pid="${live[0].id}">${ic('message-circle', 14)}<span><span class="max-sm:hidden">WhatsApp </span>Receipt</span></button>` : ''}
      ${left ? html`<button class="btn btn-p btn-sm flex-1" data-act="stuRejoin" data-id="${s.id}">${ic('rotate-ccw', 14)}Rejoin</button>` : html`<button class="btn btn-p btn-sm flex-1" data-act="collectFee" data-id="${s.id}">${ic('indian-rupee', 14)}Record Fee</button>`}</div>`;
}
register({
  openStudent: (d) => { showAllMonths = false; showAllPays = false; openSheet(() => profile(d.id), { live: true, push: true }); },
  monthsToggle: () => { showAllMonths = !showAllMonths; refreshSheet(); },
  paysToggle: () => { showAllPays = !showAllPays; refreshSheet(); },
  stuPresent: (d) => { markPresent(todayStr(), d.id); toast('Marked present'); },
});
