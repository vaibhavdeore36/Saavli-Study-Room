// prefs.js - Settings screens for team, appearance and privacy, security (PIN lock) and About / install.
import { S, meta } from '../store.js';
import { html } from '../util.js';
import { saveSettings, addService, delService, addCategory, delCategory } from '../ops.js';
import { pwa, isStandalone } from '../pwa.js';
import { setPin, clearPin, checkPin } from '../lock.js';
import { BUILD } from '../version.js';
import { ic, register, forms, inputs, openSheet, sheetHead, kv, field, options, avatar, toast, confirmBox, promptBox, copyText, applyTheme, readForm } from '../ui.js';

const sub = (render) => openSheet(render, { push: true, size: 'wide', live: true });

/* ---------- team ---------- */
function teamSheet() {
  const s = S.settings;
  return html`${sheetHead('Team', 'Everyone who works the desk')}
    <p class="muted">Receipts, day closes and logs are stamped with whoever is acting. Switch it when the shift changes.</p>
    <div class="card mt-3 divide-y divide-line">${s.admins.map((a) => html`<div class="flex items-center gap-3 px-3 py-2.5">${avatar(a, 32)}<div class="min-w-0 flex-1"><div class="truncate text-sm font-bold">${a}</div>${a === s.actingAs ? html`<span class="chip chip-ok">Acting now</span>` : ''}</div>
      ${a !== s.actingAs ? html`<button class="btn btn-s btn-xs" data-act="adminAct" data-name="${a}">Switch to ${a}</button>` : ''}${s.admins.length > 1 ? html`<button class="btn btn-g btn-xs !px-2" data-act="adminDel" data-name="${a}" aria-label="Remove ${a}">${ic('trash-2', 14)}</button>` : ''}</div>`)}</div>
    <form data-form="adminAdd" class="mt-3 flex gap-2" novalidate><input name="name" class="field" placeholder="Add a name" maxlength="30" aria-label="New team member"><button class="btn btn-p">Add</button></form>`;
}
forms.adminAdd = (f) => {
  const name = readForm(f).name.trim(); if (!name) return;
  if (S.settings.admins.some((a) => a.toLowerCase() === name.toLowerCase())) return toast('That name is already on the team', { type: 'warn' });
  saveSettings({ admins: [...S.settings.admins, name] }, `Team member added: ${name}`); f.reset();
};

/* ---------- cleaning services and expense categories ---------- */
const listBlock = (title, sub, items, delAct, addAct) => html`<div class="card p-4"><div class="text-sm font-bold">${title}</div><p class="muted mt-0.5">${sub}</p>
  <div class="mt-3 flex flex-wrap gap-2">${items.length ? items.map((n) => html`<span class="inline-flex items-center gap-1 rounded-full border border-line bg-card2 py-1 pl-3 pr-1 text-[13px] font-semibold">${n}<button class="flex h-6 w-6 items-center justify-center rounded-full text-faint hover:bg-bad-bg hover:text-bad-fg" data-act="${delAct}" data-name="${n}" aria-label="Remove ${n}">${ic('x', 14)}</button></span>`) : html`<span class="muted">Nothing yet.</span>`}</div>
  <form data-form="${addAct}" class="mt-3 flex gap-2" novalidate><input name="name" class="field" placeholder="Add one" maxlength="40" aria-label="${title}: new name"><button class="btn btn-p">Add</button></form></div>`;
const listsSheet = () => html`${sheetHead('Cleaning and expense lists', 'The choices you pick from in the daily log')}
  ${listBlock('Cleaning services', 'Tick these off on the days the cleaner works.', S.cleanerServices, 'svcDel', 'svcAdd')}
  <div class="mt-3">${listBlock('Expense categories', 'Used when you record money spent.', S.expenseCategories, 'catDel', 'catAdd')}</div>
  <p class="muted mt-3">Removing a name never changes past entries, they keep the name they were saved with.</p>`;
const addName = (f, list, add, what) => { const n = readForm(f).name.trim(); if (!n) return; if ([...S.cleanerServices, ...S.expenseCategories].some((x) => x.toLowerCase() === n.toLowerCase())) return toast(`"${n}" is already in a list`, { type: 'warn' }); add(n); f.reset(); toast(`${what} added`, { type: 'ok' }); };
forms.svcAdd = (f) => addName(f, S.cleanerServices, addService, 'Service');
forms.catAdd = (f) => addName(f, S.expenseCategories, addCategory, 'Category');

/* ---------- appearance ---------- */
function lookSheet() {
  const s = S.settings;
  return html`${sheetHead('Appearance and privacy')}
    <div class="card p-4"><div class="text-sm font-bold">Theme</div><div class="seg mt-2" role="radiogroup" aria-label="Theme">${[['system', 'Auto'], ['light', 'Light'], ['dark', 'Dark']].map(([k, l]) => html`<button class="${s.theme === k ? 'on' : ''}" role="radio" aria-checked="${String(s.theme === k)}" data-act="setTheme" data-v="${k}">${l}</button>`)}</div>
      <p class="muted mt-2">Auto follows your phone's dark mode. Dark is easier on the eyes in a late-night hall.</p></div>
    <div class="card mt-3 p-4"><div class="flex items-start gap-3"><div class="min-w-0 flex-1"><div class="text-sm font-bold">Privacy mode</div><p class="muted mt-0.5">Blurs money and names so nothing private shows while a student stands at the desk. Press and hold a blurred value to read it. The eye button in the top bar switches it quickly.</p></div>
      <button class="btn ${s.privacy ? 'btn-p' : 'btn-s'} btn-sm" data-act="togglePrivacy" aria-pressed="${String(!!s.privacy)}">${s.privacy ? 'On' : 'Off'}</button></div></div>`;
}

/* ---------- security ---------- */
const askPin = (title, text = '') => promptBox({ title, text, ok: 'Continue', input: { label: '4-digit PIN', type: 'password', required: true } });
const goodPin = (p) => /^\d{4}$/.test(p || '');
async function newPin() {
  const a = await askPin('Choose a 4-digit PIN', 'You will use it to unlock the app. A recovery code is shown next.'); if (a === null) return null;
  if (!goodPin(a)) { toast('The PIN must be exactly 4 digits', { type: 'bad' }); return null; }
  const b = await askPin('Type it once more'); if (b === null) return null;
  if (a !== b) { toast('The two PINs did not match', { type: 'bad' }); return null; }
  return a;
}
const showCode = (code) => openSheet(() => html`${sheetHead('Your recovery code')}
  <p class="text-sm">If you ever forget the PIN, tap <b>Forgot PIN?</b> on the lock screen and type this code. It is shown only once.</p>
  <div class="my-4 rounded-2xl border border-acc-bd bg-acc-bg py-5 text-center font-mono text-3xl font-extrabold tracking-[0.2em] text-acc-fg" data-testid="recovery-code">${code}</div>
  <div class="grid gap-2 sm:grid-cols-2"><button class="btn btn-s" data-act="copyRecovery" data-code="${code}">${ic('copy', 16)}Copy</button><button class="btn btn-p" data-act="closeSheet">I have saved it</button></div>
  <p class="muted mt-3">Write it on paper and keep it away from the desk. Anyone who has this code can remove the PIN.</p>`);
function securitySheet() {
  const l = S.settings.lock;
  return html`${sheetHead('Security')}
    <div class="card p-4"><div class="flex items-start gap-3"><span class="${l ? 'text-ok-fg' : 'text-mute'}">${ic(l ? 'lock' : 'lock-open', 22)}</span><div><div class="text-sm font-bold">${l ? 'PIN lock is on' : 'PIN lock is off'}</div>
      <p class="muted mt-0.5">Covers the app with a 4-digit PIN when you step away, and whenever you press the lock button. It is a privacy screen to keep casual eyes out. It does not encrypt what is stored on the phone, so send encrypted backups when a file leaves the device.</p></div></div>
      ${l ? html`<div class="mt-3 grid gap-2 sm:grid-cols-3"><button class="btn btn-s" data-act="pinChange">Change PIN</button><button class="btn btn-s" data-act="lockApp">Lock now</button><button class="btn btn-bad" data-act="pinRemove">Remove PIN</button></div>
        <div class="mt-3">${field('Lock after being away for', html`<select class="field" data-change="pinAuto" aria-label="Auto-lock delay">${options([[0, 'Right away'], [1, '1 minute'], [5, '5 minutes'], [15, '15 minutes'], [60, '1 hour']], l.auto)}</select>`)}</div>`
        : html`<button class="btn btn-p mt-3" data-act="pinSet">${ic('lock', 16)}Set a PIN</button>`}</div>`;
}
inputs.pinAuto = (el) => { const l = S.settings.lock; if (l) saveSettings({ lock: { ...l, auto: Number(el.value) } }, 'Auto-lock changed'); };

/* ---------- about and install ---------- */
function aboutSheet() {
  return html`${sheetHead('About Saavli', `Version ${BUILD}`)}
    <div class="card divide-y divide-line px-4">${kv('Connection', pwa.online ? 'Online' : 'Offline (everything still works)')}${kv('Installed as an app', isStandalone() ? 'Yes' : 'No')}${kv('Ready for offline use', pwa.swOk ? 'Yes' : 'Getting ready')}${kv('Data is stored in', meta.dbOk ? 'This browser (IndexedDB)' : 'Fallback storage, back up often')}${kv('Students on this device', S.students.length)}</div>
    <div class="mt-3 grid gap-2 sm:grid-cols-2">${!isStandalone() ? html`<button class="btn btn-acc" data-act="installApp">${ic('smartphone', 16)}Install on this device</button>` : ''}<button class="btn btn-s" data-act="checkUpdate">${ic('refresh-cw', 16)}Check for updates</button><button class="btn btn-s" data-act="fixCache">${ic('eraser', 16)}Refresh app files</button></div>
    <p class="muted mt-2">Refresh app files clears the offline copy of the app and downloads it again. Your students, fees and logs are not touched.</p>
    <div class="card mt-3 p-4 text-[13px]"><div class="mb-1 text-sm font-bold">Shortcuts</div><div class="space-y-1 text-mute"><div><span class="kbd">Ctrl</span> <span class="kbd">K</span> search students, seats and actions from anywhere</div><div><span class="kbd">Esc</span> close the open sheet; on Android the back button does the same</div></div></div>`;
}

register({
  setLists: () => sub(listsSheet),
  svcDel: async (d) => { if (await confirmBox({ title: `Remove "${d.name}"?`, text: 'Past days keep it. You can add it back any time.', ok: 'Remove', danger: true })) delService(d.name); },
  catDel: async (d) => { if (await confirmBox({ title: `Remove "${d.name}"?`, text: 'Past expenses keep it. You can add it back any time.', ok: 'Remove', danger: true })) delCategory(d.name); },
  setTeam: () => sub(teamSheet), setLook: () => sub(lookSheet), setSecurity: () => sub(securitySheet), setAbout: () => sub(aboutSheet),
  adminAct: (d) => saveSettings({ actingAs: d.name }, `Now acting as ${d.name}`),
  adminDel: async (d) => {
    if (!(await confirmBox({ title: `Remove ${d.name}?`, text: 'Past receipts and logs keep their name.', ok: 'Remove', danger: true }))) return;
    const left = S.settings.admins.filter((a) => a !== d.name); if (!left.length) return;
    saveSettings({ admins: left, actingAs: S.settings.actingAs === d.name ? left[0] : S.settings.actingAs }, `Team member removed: ${d.name}`);
  },
  setTheme: (d) => { saveSettings({ theme: d.v }, 'Theme changed'); applyTheme(); },
  pinSet: async () => { const pin = await newPin(); if (pin) showCode(await setPin(pin, 5)); },
  pinChange: async () => {
    const cur = await askPin('Enter your current PIN'); if (cur === null) return;
    if (!(await checkPin(cur))) return toast('That is not your current PIN', { type: 'bad' });
    const pin = await newPin(); if (pin) showCode(await setPin(pin, S.settings.lock ? S.settings.lock.auto : 5));
  },
  pinRemove: async () => {
    const cur = await askPin('Enter your PIN to remove the lock'); if (cur === null) return;
    if (!(await checkPin(cur))) return toast('That is not your current PIN', { type: 'bad' });
    await clearPin(); toast('PIN lock removed', { type: 'info' });
  },
  copyRecovery: (d) => copyText(d.code, 'Recovery code copied'),
  checkUpdate: async () => {
    try {
      const r = await navigator.serviceWorker.getRegistration();
      if (!r) return toast('Updates are checked once the app is served over HTTPS or installed.', { type: 'info', ms: 5000 });
      await r.update(); toast(r.waiting || r.installing ? 'An update is downloading. An Update button will appear.' : 'You are on the latest version.', { type: 'info' });
    } catch { toast('Could not check right now. Are you online?', { type: 'warn' }); }
  },
  fixCache: async () => {
    if (!(await confirmBox({ title: 'Refresh the app files?', text: 'The app reloads and downloads its files again. Your data is safe.', ok: 'Refresh' }))) return;
    try { for (const k of await caches.keys()) await caches.delete(k); for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister(); } catch { /* nothing cached */ }
    location.reload();
  },
});
