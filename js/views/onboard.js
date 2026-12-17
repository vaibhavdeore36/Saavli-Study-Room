// onboard.js - first run: set up the hall, explore with demo data, or bring data in (backup file or the old V3 on this device).
import { S, findLegacyV3 } from '../store.js';
import { html, todayStr, hourLabel } from '../util.js';
import { saveSettings } from '../ops.js';
import { ic, register, forms, openSheet, sheetHead, field, options, toast, readForm, closeSheet } from '../ui.js';
import { previewImport } from './backup.js';
import { checkHall, UPI_RE } from './settings.js';

const choice = (icon, title, sub, act, tone = 'border-line bg-card') => html`<button class="flex w-full items-center gap-3 rounded-2xl border p-3.5 text-left transition hover:bg-card2 ${tone}" data-act="${act}"><span class="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-acc-bg text-acc-fg">${ic(icon, 22)}</span><span class="min-w-0 flex-1"><span class="block text-sm font-extrabold">${title}</span><span class="block text-[12px] text-mute">${sub}</span></span>${ic('chevron-right', 16, 'text-faint')}</button>`;

function welcome() {
  const old = findLegacyV3();
  return html`<div class="pb-1 text-center"><img src="icons/favicon.svg" class="mx-auto h-16 w-16 rounded-2xl shadow-lg" alt=""><h2 class="mt-3 text-xl font-extrabold">Welcome to Saavli</h2>
    <p class="muted mx-auto mt-1 max-w-xs">Seats, fees, attendance and messages for your study hall. It works offline and keeps your data on this device.</p></div>
    <div class="mt-4 space-y-2.5">
      ${old ? choice('history', 'Bring over your old data', `Found ${old.students.length} students from Saavli V3 on this device`, 'obLegacy', 'border-acc-bd bg-acc-bg') : ''}
      ${choice('house', 'Set up my study hall', 'Name, seats, timings and fees. About a minute.', 'obSetup')}
      ${choice('sparkles', 'Explore with demo data', 'Fifty sample students so you can try every screen. Erase it any time.', 'loadDemo')}
      ${choice('upload', 'Restore a backup', 'A backup from this app, or the old V3 file.', 'restorePick')}
    </div>
    <button class="btn btn-g btn-block mt-3" data-act="closeSheet">Skip for now</button>`;
}

const hours = (a, b, sel) => options(Array.from({ length: b - a + 1 }, (_, i) => [a + i, hourLabel(a + i)]), sel);
function setup() {
  const s = S.settings;
  return html`${sheetHead('Set up your hall', 'You can change all of this later in Settings')}<form data-form="obSetup" class="space-y-3" novalidate>
    ${field('Hall name', html`<input name="hallName" class="field" value="${s.hallName}" maxlength="60" required>`)}
    <div class="grid grid-cols-2 gap-3">${field('Location', html`<input name="hallLocation" class="field" value="${s.hallLocation}" maxlength="60">`)}${field('Your name', html`<input name="admin" class="field" value="${s.admins[0]}" maxlength="30" required>`, 'Shown on receipts and logs')}</div>
    <div class="grid grid-cols-3 gap-3">${field('Seats', html`<input name="totalSeats" class="field" inputmode="numeric" value="${s.totalSeats}">`)}${field('Opens', html`<select name="openHour" class="field">${hours(0, 23, s.openHour)}</select>`)}${field('Closes', html`<select name="closeHour" class="field">${hours(1, 24, s.closeHour)}</select>`)}</div>
    <div class="grid grid-cols-2 gap-3">${field('Usual monthly fee (₹)', html`<input name="defaultMonthlyFee" class="field" inputmode="numeric" value="${s.defaultMonthlyFee}">`)}${field('Fee due day', html`<input name="feeDueDay" class="field" inputmode="numeric" value="${s.feeDueDay}">`, 'Day of the month')}</div>
    ${field('UPI ID (optional)', html`<input name="upiId" class="field" placeholder="name@bank" autocapitalize="off" autocomplete="off" spellcheck="false">`, 'Lets you show a payment QR with the exact amount')}
    <button class="btn btn-p btn-block">Start using Saavli</button></form>`;
}

forms.obSetup = (f) => {
  const d = readForm(f), n = (k) => Math.round(Number(d[k])), upi = d.upiId.trim();
  const patch = { hallName: d.hallName.trim(), hallLocation: d.hallLocation.trim(), totalSeats: n('totalSeats'), openHour: Number(d.openHour), closeHour: Number(d.closeHour), feeDueDay: n('feeDueDay'), defaultMonthlyFee: n('defaultMonthlyFee') };
  const err = checkHall({ ...patch, churnDays: S.settings.churnDays }); if (err) return toast(err, { type: 'bad', ms: 5000 });
  if (upi && !UPI_RE.test(upi)) return toast('That UPI ID does not look right. It should look like name@bank.', { type: 'bad', ms: 5000 });
  const admin = d.admin.trim() || 'Admin';
  saveSettings({ ...patch, upiId: upi, admins: [admin], actingAs: admin, startedOn: todayStr() }, 'Hall set up');
  closeSheet(); toast('All set. Admit your first student whenever you are ready.', { type: 'ok', ms: 5000 });
};
register({
  obSetup: () => openSheet(setup, { push: true, size: 'wide' }),
  obLegacy: () => { const o = findLegacyV3(); if (o) previewImport(o, 'Saavli V3 data on this device'); },
});
export const openOnboarding = () => openSheet(welcome, { size: 'wide' });
