// print.js - printable monthly report and seat QR stickers. Everything prints through #printRoot, so "Save as PDF" works
// from any browser's print dialog, including on a phone.
import { html, raw, $, inr, curYm, ymLabelFull, todayStr, fmtDate, sum, ymRunsLabel, plural } from '../util.js';
import { S } from '../store.js';
import { allPayments, allExpenses, activeStudents, feeSummary, monthDueCollected, inSpell } from '../engine.js';
import { ic, register, openSheet, sheetHead, toast } from '../ui.js';
import { qrSvg } from './receipt.js';

export function printHtml(markup) {
  const r = $('#printRoot'); r.innerHTML = String(markup);
  const done = () => { r.innerHTML = ''; removeEventListener('afterprint', done); };
  addEventListener('afterprint', done); setTimeout(() => window.print(), 80);
}
const CSS = `<style>.rep{font:12px/1.45 "Inter Variable",system-ui,sans-serif;color:#000}.rep h1{font-size:21px;margin:0}.rep h2{font-size:13px;margin:18px 0 6px;border-bottom:1.5px solid #000;padding-bottom:3px;text-transform:uppercase;letter-spacing:.04em}.rep table{width:100%;border-collapse:collapse}.rep td,.rep th{padding:4px 6px;border-bottom:1px solid #ddd;text-align:left}.rep th{font-size:10px;text-transform:uppercase;color:#555}.rep .r{text-align:right}.rep .kpis{display:flex;gap:8px;margin-top:12px}.rep .kpi{flex:1;border:1px solid #999;border-radius:6px;padding:7px 9px}.rep .kpi b{display:block;font-size:16px}.rep .sub{color:#555}.rep .foot{margin-top:22px;font-size:10px;color:#777;border-top:1px solid #ccc;padding-top:6px}</style>`;

export function monthlyReport(ym) {
  const pays = allPayments().filter(({ p }) => p.date.startsWith(ym)), cash = sum(pays, ({ p }) => p.amount), mo = monthDueCollected(ym), exps = allExpenses().filter((e) => e.date.startsWith(ym)), expT = sum(exps, (e) => e.amount);
  const modes = ['Cash', 'UPI', 'Bank', 'Other'].map((m) => [m, sum(pays.filter(({ p }) => p.mode === m), ({ p }) => p.amount), pays.filter(({ p }) => p.mode === m).length]).filter(([, v]) => v);
  const cats = Object.entries(exps.reduce((m, e) => { m[e.service] = (m[e.service] || 0) + e.amount; return m; }, {})).sort((a, b) => b[1] - a[1]);
  const joined = S.students.filter((s) => s.spells.some((sp) => sp.from === ym)), left = S.students.filter((s) => s.spells.some((sp) => sp.to === ym) && s.status === 'LEFT');
  const pend = activeStudents().map((s) => ({ s, f: feeSummary(s) })).filter(({ f }) => f.arrearsAmt > 0).sort((a, b) => b.f.arrearsAmt - a.f.arrearsAmt);
  const logs = Object.entries(S.calendarLogs).filter(([d]) => d.startsWith(ym)), cleaner = logs.filter(([, l]) => l.cleanerPresent).length, adminH = sum(logs.flatMap(([, l]) => l.adminLogs || []), (a) => a.hours);
  return html`<div class="rep">${raw(CSS)}<h1>${S.settings.hallName}</h1><div class="sub">Monthly report · ${ymLabelFull(ym)} · ${S.settings.hallLocation}</div>
    <div class="kpis"><div class="kpi">Fees received<b>${inr(cash)}</b></div><div class="kpi">Collected of this month's fees<b>${mo.due ? Math.round((mo.got / mo.due) * 100) : 0}%</b>${inr(mo.got)} of ${inr(mo.due)}</div><div class="kpi">Expenses<b>${inr(expT)}</b></div><div class="kpi">Net<b>${inr(cash - expT)}</b></div><div class="kpi">Active students<b>${S.students.filter((s) => inSpell(s, ym)).length}</b></div></div>
    <h2>Collections by mode</h2><table><tr><th>Mode</th><th class="r">Receipts</th><th class="r">Amount</th></tr>${modes.map(([m, v, n]) => html`<tr><td>${m}</td><td class="r">${n}</td><td class="r">${inr(v)}</td></tr>`)}<tr><td><b>Total</b></td><td class="r"><b>${pays.length}</b></td><td class="r"><b>${inr(cash)}</b></td></tr></table>
    <h2>Expenses</h2>${cats.length ? html`<table>${cats.map(([c, v]) => html`<tr><td>${c}</td><td class="r">${inr(v)}</td></tr>`)}<tr><td><b>Total</b></td><td class="r"><b>${inr(expT)}</b></td></tr></table>` : html`<div class="sub">No expenses recorded.</div>`}<div class="sub" style="margin-top:4px">Cleaner present ${plural(cleaner, 'day')} · admin hours logged ${Math.round(adminH)}</div>
    <h2>Students</h2><div><b>Joined (${joined.length}):</b> ${joined.map((s) => `${s.name} (#${s.slots.map((x) => x.seat).join(',')})`).join(', ') || 'none'}</div><div style="margin-top:4px"><b>Left (${left.length}):</b> ${left.map((s) => `${s.name}${s.leftReason ? ` - ${s.leftReason}` : ''}`).join(', ') || 'none'}</div>
    <h2>Pending dues (${pend.length}, ${inr(sum(pend, ({ f }) => f.arrearsAmt))})</h2>${pend.length ? html`<table><tr><th>Student</th><th>Seat</th><th>Months</th><th class="r">Amount</th></tr>${pend.map(({ s, f }) => html`<tr><td>${s.name}</td><td>${s.slots.map((x) => `#${x.seat}`).join(', ')}</td><td>${ymRunsLabel(f.arrearMonths)}</td><td class="r">${inr(f.arrearsAmt)}</td></tr>`)}</table>` : html`<div class="sub">No pending dues.</div>`}
    <div class="foot">Generated on ${fmtDate(todayStr())} from Saavli. Figures are taken from the receipts and logs recorded in the app.</div></div>`;
}

const appUrl = () => new URL('./', location.href).href;
export const seatUrl = (n) => `${appUrl()}?seat=${n}`;
function sticker(n) {
  const tags = (S.seatTags[n] || []).join(' · ');
  return html`<div style="border:1.5px dashed #888;border-radius:10px;padding:10px;text-align:center;break-inside:avoid"><div style="font-size:11px;color:#555">${S.settings.hallName}</div><div style="font-size:30px;font-weight:800;line-height:1.1">Seat ${n}</div>${tags ? html`<div style="font-size:10px;color:#555">${tags}</div>` : ''}<div style="display:flex;justify-content:center;margin-top:4px">${raw(qrSvg(seatUrl(n), { size: 130 }))}</div><div style="font-size:9px;color:#777;margin-top:2px">Staff: scan to see who sits here</div></div>`;
}
register({
  printReport: (d) => printHtml(monthlyReport(d.ym || curYm())),
  seatSticker: (d) => { const n = Number(d.seat); openSheet(() => html`${sheetHead(`Seat #${n} sticker`, 'Stick it on the desk. Staff scan it to open this seat.')}<div class="mx-auto max-w-[200px]">${sticker(n)}</div>
    <div class="mt-4 grid gap-2"><button class="btn btn-p btn-block" data-act="stickerPrint" data-seat="${n}">${ic('printer', 16)}Print this sticker</button><button class="btn btn-s btn-block" data-act="stickersAll">${ic('layout-grid', 16)}Print stickers for all ${S.settings.totalSeats} seats (A4)</button></div>
    <p class="muted mt-3">The QR holds a link to this app, not your data, so it is safe to display. It only works on a device that has your Saavli data.</p>`, { push: true }); },
  stickerPrint: (d) => printHtml(html`<div style="width:70mm">${sticker(Number(d.seat))}</div>`),
  stickersAll: () => { printHtml(html`<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8mm">${Array.from({ length: S.settings.totalSeats }, (_, i) => sticker(i + 1))}</div>`); toast('Choose "Save as PDF" or a printer in the dialog', { type: 'info' }); },
});
