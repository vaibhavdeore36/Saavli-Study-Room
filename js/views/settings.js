// settings.js - the Settings hub and the money/hall screens (hall, UPI and messages, rate card).
// Team, appearance, security and about live in prefs.js. Each screen is a pushed sheet with a back arrow.
import { S, ledger } from '../store.js';
import { html, raw, esc, hourLabel, rangeLabel, daysBetween, todayStr, inr, ord } from '../util.js';
import { MODES, LANGS } from '../store.js';
import { activeStudents, budgetStatus } from '../engine.js';
import { saveSettings } from '../ops.js';
import { ic, register, actions, forms, inputs, openSheet, sheetHead, refreshSheet, field, options, toast, readForm } from '../ui.js';
import { qrSvg } from './receipt.js';
import { BUILD } from '../version.js';

const row = (icon, title, sub, act) => html`<button class="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left transition hover:bg-card2" data-act="${act}"><span class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-acc-bg text-acc-fg">${ic(icon, 18)}</span><span class="min-w-0 flex-1"><span class="block text-sm font-bold">${title}</span><span class="block truncate text-[12px] text-mute">${sub}</span></span>${ic('chevron-right', 16, 'text-faint')}</button>`;
const hoursOpts = (a, b, sel) => options(Array.from({ length: b - a + 1 }, (_, i) => [a + i, hourLabel(a + i)]), sel);

const budgetsRow = () => { const rows = budgetStatus(), over = rows.filter((r) => r.state === 'over').length; return row('target', 'Expense budgets', rows.length ? `${rows.length} set${over ? ` · ${over} over this month` : ''}` : 'A monthly limit for each kind of spending, with a warning when it is close or over', 'budgets'); };

function hub() {
  const s = S.settings, d = s.lastBackupDate ? daysBetween(s.lastBackupDate, todayStr()) : null;
  const dark = document.documentElement.classList.contains('dark');
  return html`${sheetHead('Settings', `${s.hallName} · acting as ${s.actingAs}`)}
    <div class="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-4"><button class="btn btn-s" data-act="palette">${ic('search', 15)}Search</button><button class="btn btn-s" data-act="toggleTheme">${ic(dark ? 'sun' : 'moon', 15)}${dark ? 'Light' : 'Dark'} mode</button>
      <button class="btn btn-s" data-act="togglePrivacy" aria-pressed="${String(!!s.privacy)}">${ic(s.privacy ? 'eye-off' : 'eye', 15)}Privacy ${s.privacy ? 'on' : 'off'}</button>${s.lock ? html`<button class="btn btn-s" data-act="lockApp">${ic('lock', 15)}Lock now</button>` : ''}</div>
    <div class="card divide-y divide-line p-1">
      ${row('house', 'Hall and fees', `${s.totalSeats} seats · ${hourLabel(s.openHour)} to ${hourLabel(s.closeHour)} · fee due by the ${ord(s.feeDueDay)}`, 'setHall')}
      ${row('indian-rupee', 'UPI, messages and language', s.upiId ? `${s.upiId} · messages in ${LANGS[s.defaultLang]}` : 'Add your UPI ID to show a payment QR', 'setPay')}
      ${row('file-text', 'Receipts and letterhead', [s.hallLogo ? 'Logo' : '', s.hallPhone, s.hallAddress ? 'address' : '', s.receiptNote ? 'footer note' : ''].filter(Boolean).join(' · ') || 'Add your logo, phone and address to every receipt', 'setReceipt')}
      ${row('percent', 'Fee rules', [s.advanceDiscounts.length ? `Advance discount: ${s.advanceDiscounts.map((t) => `${t.pct}% for ${t.months}+ months`).join(', ')}` : '', s.admissionFee > 0 ? `Admission fee ${inr(s.admissionFee)}` : '', s.depositAmount > 0 ? `Deposit ${inr(s.depositAmount)}` : ''].filter(Boolean).join(' · ') || 'Discounts and charges you decide by hand, such as paying months in advance', 'setFeeRules')}
      ${row('coins', 'Rate card', s.rateCard.enabled ? 'On: the fee follows the hours per day' : 'Off: every student gets the default fee', 'setRates')}
      ${row('brush-cleaning', 'Cleaning and expense lists', `${S.cleanerServices.length} services · ${S.expenseCategories.length} categories`, 'setLists')}
      ${budgetsRow()}
      ${row('users', 'Team', `${s.admins.join(', ')}`, 'setTeam')}
      ${row('moon', 'Appearance and privacy', `${s.theme === 'system' ? 'Follows your phone' : s.theme === 'dark' ? 'Dark' : 'Light'} theme · privacy mode ${s.privacy ? 'on' : 'off'}`, 'setLook')}
      ${row('lock', 'Security', s.lock ? `PIN lock on · auto-locks after ${s.lock.auto} min away` : 'PIN lock is off', 'setSecurity')}
      ${row('history', 'History and verification', `Every change and who made it · ledger #${ledger.head.seq}`, 'openHistory')}
      ${row('database', 'Backup and data', d === null ? 'No backup yet' : d === 0 ? 'Last backup today' : `Last backup ${d} days ago`, 'openData')}
      ${row('info', 'About and install', `Version ${BUILD} · works offline`, 'setAbout')}
    </div>`;
}
export const openSettings = () => openSheet(hub, { live: true, size: 'wide' });
const sub = (render, live = false) => openSheet(render, { push: true, size: 'wide', live });

/* ---------- hall ---------- */
function hallSheet() {
  const s = S.settings, n = (name, v, extra = '') => raw(`name="${name}" class="field" value="${esc(v)}" ${extra}`);
  return html`${sheetHead('Hall and fees')}<form data-form="setHall" class="space-y-3" novalidate>
    ${field('Hall name', html`<input ${n('hallName', s.hallName, 'maxlength="60" required')}>`)}
    <div class="grid grid-cols-2 gap-3">${field('Location', html`<input ${n('hallLocation', s.hallLocation, 'maxlength="60"')}>`)}${field('Registration no. (optional)', html`<input ${n('regNo', s.regNo, 'maxlength="40"')}>`)}</div>
    <div class="grid grid-cols-3 gap-3">${field('Seats', html`<input ${n('totalSeats', s.totalSeats, 'inputmode="numeric"')}>`)}${field('Opens', html`<select name="openHour" class="field">${hoursOpts(0, 23, s.openHour)}</select>`)}${field('Closes', html`<select name="closeHour" class="field">${hoursOpts(1, 24, s.closeHour)}</select>`)}</div>
    <div class="grid grid-cols-3 gap-3">${field('Fee due day', html`<input ${n('feeDueDay', s.feeDueDay, 'inputmode="numeric"')}>`, 'Day of the month')}${field('Default fee (₹)', html`<input ${n('defaultMonthlyFee', s.defaultMonthlyFee, 'inputmode="numeric"')}>`, 'Per month')}${field('Ghost alert (days)', html`<input ${n('churnDays', s.churnDays, 'inputmode="numeric"')}>`, 'Absent for this long')}</div>
    <p class="muted">A month turns into an arrear only after the due day: until then it shows as "due". The ghost alert flags regular students who stop coming for this many days. Seats and hours can only shrink if nobody is using what you remove.</p>
    <button class="btn btn-p btn-block">Save</button></form>`;
}
export function checkHall(p) {
  if (!p.hallName) return 'Give the hall a name.';
  if (!(p.totalSeats >= 1 && p.totalSeats <= 300)) return 'Seats must be between 1 and 300.';
  if (!(p.closeHour > p.openHour)) return 'Closing time must be after opening time.';
  if (!(p.feeDueDay >= 1 && p.feeDueDay <= 28)) return 'The due day must be between 1 and 28.';
  if (!(p.defaultMonthlyFee >= 0 && p.defaultMonthlyFee <= 100000)) return 'Enter a sensible default fee.';
  if (!(p.churnDays >= 2 && p.churnDays <= 30)) return 'The ghost alert must be between 2 and 30 days.';
  const slots = activeStudents().flatMap((s) => s.slots.map((x) => ({ ...x, name: s.name })));
  const high = slots.find((x) => x.seat > p.totalSeats);
  if (high) return `Seat ${high.seat} is still used by ${high.name}. Move them first, then reduce the seat count.`;
  const out = slots.find((x) => x.start < p.openHour || x.end > p.closeHour);
  if (out) return `${out.name} has a slot at ${rangeLabel(out.start, out.end)}, outside those hours.`;
  return '';
}
forms.setHall = (f) => {
  const d = readForm(f), n = (k) => Math.round(Number(d[k]));
  const patch = { hallName: d.hallName.trim(), hallLocation: d.hallLocation.trim(), regNo: d.regNo.trim(), totalSeats: n('totalSeats'), openHour: Number(d.openHour), closeHour: Number(d.closeHour), feeDueDay: n('feeDueDay'), defaultMonthlyFee: n('defaultMonthlyFee'), churnDays: n('churnDays') };
  const err = checkHall(patch); if (err) return toast(err, { type: 'bad', ms: 5500 });
  saveSettings(patch, 'Hall settings updated'); toast('Hall settings saved', { type: 'ok' }); actions.sheetBack();
};

/* ---------- UPI, messages, language ---------- */
export const UPI_RE = /^[A-Za-z0-9._-]{2,}@[A-Za-z][A-Za-z0-9.-]{1,}$/;
const qrFor = (id, name) => (UPI_RE.test(id) && typeof qrcode === 'function' ? qrSvg(`upi://pay?pa=${encodeURIComponent(id)}&pn=${encodeURIComponent(name || S.settings.hallName)}&cu=INR`, { size: 150 }) : '');
function paySheet() {
  const s = S.settings, q = qrFor(s.upiId, s.upiName);
  return html`${sheetHead('UPI, messages and language')}<form data-form="setPay" data-input="payPreview" class="space-y-3" novalidate>
    <div class="grid gap-3 sm:grid-cols-2">${field('UPI ID', html`<input name="upiId" class="field" value="${s.upiId}" placeholder="name@bank" autocapitalize="off" autocomplete="off" spellcheck="false">`, 'Students scan a QR with the exact amount')}${field('Name on the QR', html`<input name="upiName" class="field" value="${s.upiName}" placeholder="${s.hallName}" maxlength="50">`)}</div>
    <div class="flex items-center gap-3 rounded-xl border border-line bg-card2 p-3"><div id="upiPrev" class="h-[150px] w-[150px] shrink-0 overflow-hidden rounded-lg bg-white">${raw(q)}</div><p class="muted">${q ? 'Scan this with any UPI app to check the ID before you save.' : 'Type your UPI ID to see a test QR here.'}</p></div>
    <div class="grid grid-cols-2 gap-3">${field('Usual payment mode', html`<select name="defaultMode" class="field">${options(MODES, s.defaultMode)}</select>`)}${field('Message language', html`<select name="defaultLang" class="field">${options(Object.entries(LANGS), s.defaultLang)}</select>`, 'Students can have their own')}</div>
    ${field('Message signature', html`<input name="waSignature" class="field" value="${s.waSignature}" maxlength="80">`, 'Added at the end of WhatsApp messages')}
    <button class="btn btn-p btn-block">Save</button></form>`;
}
inputs.payPreview = (el, ev) => {
  if (!['upiId', 'upiName'].includes(ev.target.name)) return;
  const f = el.closest('form') || el, box = document.getElementById('upiPrev'); if (!box) return;
  box.innerHTML = qrFor(f.elements.upiId.value.trim(), f.elements.upiName.value.trim());
};
forms.setPay = (f) => {
  const d = readForm(f), id = d.upiId.trim();
  if (id && !UPI_RE.test(id)) return toast('That UPI ID does not look right. It should look like name@bank.', { type: 'bad', ms: 5000 });
  saveSettings({ upiId: id, upiName: d.upiName.trim(), defaultMode: d.defaultMode, defaultLang: d.defaultLang, waSignature: d.waSignature.trim() }, 'Payment and message settings updated');
  toast('Saved', { type: 'ok' }); actions.sheetBack();
};

/* ---------- rate card ---------- */
let rc = null;
const sorted = (t) => [...t].filter((x) => x.upTo > 0).sort((a, b) => a.upTo - b.upTo);
function feeAt(h) { const t = sorted(rc.tiers).find((x) => h <= x.upTo); return rc.enabled && t ? t.fee : S.settings.defaultMonthlyFee; }
function ratesSheet() {
  return html`${sheetHead('Rate card', 'Price the seat by how long the student sits')}<form data-form="setRates" data-input="rcSync" data-change="rcSync" class="space-y-3" novalidate>
    <label class="flex items-center gap-3 rounded-xl border border-line bg-card p-3"><input type="checkbox" name="enabled" class="h-5 w-5 accent-[rgb(var(--acc))]" ${rc.enabled ? raw('checked') : ''}><span><span class="block text-sm font-bold">Use the rate card</span><span class="muted">The fee suggestion follows the hours per day when you admit someone. You can still change it for any student.</span></span></label>
    <div class="space-y-2">${rc.tiers.map((t, i) => html`<div class="flex items-end gap-2"><div class="flex-1"><label class="lbl">Up to (hours a day)</label><input name="upTo" class="field" inputmode="decimal" value="${t.upTo}"></div><div class="flex-1"><label class="lbl">Monthly fee (₹)</label><input name="fee" class="field" inputmode="numeric" value="${t.fee}"></div><button type="button" class="btn btn-g !px-2" data-act="rcDel" data-i="${i}" aria-label="Remove this tier">${ic('trash-2', 16)}</button></div>`)}</div>
    <button type="button" class="btn btn-s btn-sm" data-act="rcAdd">${ic('plus', 14)}Add a tier</button>
    <div id="rcEx" class="rounded-xl bg-card2 p-3 text-[13px] text-mute">${rcExample()}</div>
    <button class="btn btn-p btn-block">Save rate card</button></form>`;
}
const rcExample = () => raw([3, 6, 9, 12, 16].map((h) => `${h} h → <b class="text-ink">${inr(feeAt(h))}</b>`).join(' · ') + `<div class="mt-1 text-[11px] text-faint">Longer than the last tier uses the default fee, ${inr(S.settings.defaultMonthlyFee)}.</div>`);
const syncRc = (f) => {
  const u = [...f.querySelectorAll('[name=upTo]')], e = [...f.querySelectorAll('[name=fee]')];
  rc.enabled = f.elements.enabled.checked; rc.tiers = u.map((x, i) => ({ upTo: Number(x.value) || 0, fee: Number(e[i].value) || 0 }));
};
inputs.rcSync = (f) => { if (f.tagName !== 'FORM') f = f.closest('form'); syncRc(f); const ex = document.getElementById('rcEx'); if (ex) ex.innerHTML = String(rcExample()); };
forms.setRates = (f) => {
  syncRc(f); const t = sorted(rc.tiers);
  if (rc.enabled && !t.length) return toast('Add at least one tier, or switch the rate card off.', { type: 'bad' });
  if (new Set(t.map((x) => x.upTo)).size !== t.length) return toast('Two tiers have the same hours. Each tier needs its own limit.', { type: 'bad' });
  if (t.some((x) => x.fee < 0 || x.fee > 100000)) return toast('Enter a sensible fee for every tier.', { type: 'bad' });
  saveSettings({ rateCard: { enabled: rc.enabled, tiers: t } }, 'Rate card updated'); toast('Rate card saved', { type: 'ok' }); actions.sheetBack();
};

register({
  setHall: () => sub(hallSheet), setPay: () => sub(paySheet),
  setRates: () => { rc = { enabled: S.settings.rateCard.enabled, tiers: S.settings.rateCard.tiers.map((t) => ({ ...t })) }; sub(ratesSheet, true); },
  rcAdd: (d, el) => { syncRc(el.closest('form')); const last = sorted(rc.tiers).pop(); rc.tiers.push({ upTo: last ? last.upTo + 4 : 4, fee: last ? last.fee + 200 : S.settings.defaultMonthlyFee }); refreshSheet(); },
  rcDel: (d, el) => { syncRc(el.closest('form')); rc.tiers.splice(Number(d.i), 1); refreshSheet(); },
});
