// app.js - boot, shell (header / rail / bottom nav / banners), render loop, deep links.
import { S, meta, loadStore, subscribe, commit } from './store.js';
import { $, html, raw, fmtLong, todayStr } from './util.js';
import { initEvents, register, actions, applyTheme, setRenderer, ic, toast, refreshSheet, sheetOpen, closeSheet, openSheet, sheetHead } from './ui.js';
import { initPwa, onPwa, pwa, applyUpdate, installApp, canInstall, isIOS, setBadge } from './pwa.js';
import { initLock, lockNow, isLocked } from './lock.js';
import { feeSummary, activeStudents } from './engine.js';
import { saveSettings } from './ops.js';
import { BUILD } from './version.js';
import { VIEWS, openPalette, openOnboarding, openSettings, handleDeepLink, backupDue } from './views/index.js';
import { setNav } from './nav.js';

let tab = 'today';
try { tab = localStorage.getItem('saavli.tab') || 'today'; } catch { /* ignore */ }
if (!VIEWS.some((v) => v.id === tab)) tab = 'today';
export const currentTab = () => tab;

/* ---------- navigation ---------- */
function go(id, { scroll = true } = {}) {
  if (!VIEWS.some((v) => v.id === id)) return;
  if (sheetOpen()) closeSheet();
  tab = id; try { localStorage.setItem('saavli.tab', id); } catch { /* ignore */ }
  paint(); if (scroll) window.scrollTo({ top: 0 });
}
register({
  goTab: (d) => go(d.tab),
  palette: () => openPalette(),
  settings: () => openSettings(),
  toggleTheme: () => { const dark = document.documentElement.classList.contains('dark'); saveSettings({ theme: dark ? 'light' : 'dark' }, 'Theme changed'); applyTheme(); },
  togglePrivacy: () => { saveSettings({ privacy: !S.settings.privacy }, 'Privacy mode toggled'); applyTheme(); toast(S.settings.privacy ? 'Privacy mode on: amounts and names are blurred. Tap to reveal.' : 'Privacy mode off', { type: 'info' }); },
  lockApp: () => lockNow(),
  installApp: async () => { if (canInstall()) await installApp(); else openInstallHelp(); },
  applyUpdate: () => applyUpdate(),
  reload: () => location.reload(),
  dismissBanner: (d) => { dismissed.add(d.id); paintBanners(); },
  backupNow: () => actions.backupDownload && actions.backupDownload(),
});
const dismissed = new Set();

function openInstallHelp() {
  openSheet(() => html`${sheetHead('Install Saavli', 'Works offline, opens like an app')}
    <ol class="space-y-3 text-sm">${isIOS()
      ? html`<li>1. Tap the <b>Share</b> button in Safari.</li><li>2. Choose <b>Add to Home Screen</b>.</li><li>3. Tap <b>Add</b>. Saavli now opens full screen and works offline.</li>`
      : html`<li>1. Open the browser menu (⋮).</li><li>2. Choose <b>Install app</b> or <b>Add to Home screen</b>.</li><li>3. Confirm. If you do not see it, the app may already be installed or the browser does not support it.</li>`}</ol>
    <p class="muted mt-4">Your data stays on this device. Use Settings → Backup regularly.</p>`);
}

/* ---------- chrome ---------- */
const navBadge = (v) => { try { return v.badge ? v.badge() : 0; } catch { return 0; } };
function paintHeader() {
  const v = VIEWS.find((x) => x.id === tab), lockOn = !!S.settings.lock, dark = document.documentElement.classList.contains('dark');
  $('#hdr').innerHTML = String(html`<div class="mx-auto flex max-w-6xl items-center gap-2 px-3 py-2 sm:px-5">
    <button class="flex min-w-0 items-center gap-2.5 lg:hidden" data-act="goTab" data-tab="today" aria-label="Go to Today"><img src="icons/favicon.svg" class="h-8 w-8 rounded-xl" alt="">
      <span class="min-w-0 text-left"><span class="block truncate text-sm font-extrabold leading-tight">${S.settings.hallName}</span><span class="block text-[11px] text-mute">${fmtLong(todayStr())}</span></span></button>
    <div class="hidden min-w-0 lg:block"><h1 class="text-lg font-extrabold leading-tight">${v.label}</h1><div class="muted">${fmtLong(todayStr())}</div></div>
    <div class="ml-auto flex items-center gap-1">
      <button class="btn btn-s btn-sm hidden lg:inline-flex" data-act="palette">${ic('search', 14)}Search or jump to… <span class="kbd">Ctrl K</span></button>
      <button class="btn btn-g btn-sm !px-2 lg:hidden" data-act="palette" aria-label="Search">${ic('search', 19)}</button>
      <button class="btn btn-g btn-sm !px-2" data-act="togglePrivacy" aria-label="Privacy mode" aria-pressed="${!!S.settings.privacy}">${ic(S.settings.privacy ? 'eye-off' : 'eye', 19)}</button>
      <button class="btn btn-g btn-sm !px-2" data-act="toggleTheme" aria-label="Toggle dark mode">${ic(dark ? 'sun' : 'moon', 19)}</button>
      ${lockOn ? html`<button class="btn btn-g btn-sm !px-2" data-act="lockApp" aria-label="Lock app">${ic('lock', 19)}</button>` : ''}
      <button class="btn btn-g btn-sm !px-2 lg:hidden" data-act="settings" aria-label="Settings">${ic('settings', 19)}</button>
    </div></div>`);
}
const railItem = (v) => { const n = navBadge(v); return html`<button class="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-semibold transition ${v.id === tab ? 'bg-acc-bg text-acc-fg' : 'text-mute hover:bg-card2'}" data-act="goTab" data-tab="${v.id}" ${v.id === tab ? raw('aria-current="page"') : ''}>${ic(v.icon, 19)}<span class="flex-1">${v.label}</span>${n ? html`<span class="chip chip-bad">${n}</span>` : ''}</button>`; };
function paintRail() {
  $('#rail').innerHTML = String(html`<div class="flex items-center gap-3 border-b border-line px-4 py-4"><img src="icons/favicon.svg" class="h-10 w-10 rounded-xl" alt=""><div class="min-w-0"><div class="truncate text-sm font-extrabold">${S.settings.hallName}</div><div class="muted truncate">${S.settings.hallLocation}</div></div></div>
    <nav class="flex-1 space-y-1 overflow-y-auto px-3 py-3" aria-label="Sections">${VIEWS.map(railItem)}
      <div class="px-3 pb-1 pt-4 text-[10px] font-bold uppercase tracking-wider text-faint">Quick actions</div>
      <button class="btn btn-s btn-block !justify-start" data-act="admit">${ic('user-plus', 16)}Admit student</button>
      <button class="btn btn-s btn-block !justify-start" data-act="collectFee">${ic('indian-rupee', 16)}Collect fee</button>
      <button class="btn btn-s btn-block !justify-start" data-act="rollCall">${ic('clipboard-check', 16)}Roll call</button>
      <button class="btn btn-s btn-block !justify-start" data-act="msgStudio">${ic('message-circle', 16)}Message studio</button></nav>
    <div class="space-y-1 border-t border-line px-3 py-3">
      ${canInstall() ? html`<button class="btn btn-acc btn-block" data-act="installApp">${ic('smartphone', 16)}Install app</button>` : ''}
      <button class="btn btn-g btn-block !justify-start" data-act="settings">${ic('settings', 16)}Settings</button>
      <div class="px-3 pt-1 text-[10px] text-faint">${pwa.online ? 'Online' : 'Offline'} · build ${BUILD}</div></div>`);
}
function paintNav() {
  $('#bnav').innerHTML = String(html`${VIEWS.map((v) => { const n = navBadge(v); return html`<button class="navbtn ${v.id === tab ? 'on' : ''}" data-act="goTab" data-tab="${v.id}" ${v.id === tab ? raw('aria-current="page"') : ''}><span class="relative">${ic(v.icon, 22)}${n ? html`<span class="absolute -right-2.5 -top-1.5 min-w-[16px] rounded-full bg-bad px-1 text-center text-[9px] font-bold leading-4 text-white">${n > 99 ? '99+' : n}</span>` : ''}</span>${v.label}</button>`; })}`);
}
function paintBanners() {
  const b = [];
  if (S.settings.demo) b.push(['demo', 'info', 'sparkles', 'You are exploring demo data. Nothing here is real.', html`<button class="btn btn-d btn-xs" data-act="leaveDemo">Start fresh</button>`]);
  if (!pwa.online) b.push(['offline', 'warn', 'wifi-off', 'You are offline. Everything keeps working and your data stays on this device.', '']);
  if (pwa.waiting) b.push(['update', 'info', 'refresh-cw', 'A new version of Saavli is ready.', html`<button class="btn btn-d btn-xs" data-act="applyUpdate">Update now</button>`]);
  if (!meta.dbOk) b.push(['db', 'bad', 'database', 'Browser storage is restricted. Data is saved in a limited fallback: download a backup now.', html`<button class="btn btn-d btn-xs" data-act="backupNow">Backup</button>`]);
  else if (backupDue() && !dismissed.has('backup')) b.push(['backup', 'warn', 'shield-check', S.settings.lastBackupDate ? 'It has been a while since your last backup. A backup protects you if the phone is lost.' : 'You have not backed up yet. A backup protects you if the phone is lost.', html`<button class="btn btn-d btn-xs" data-act="backupNow">Back up</button><button class="btn btn-g btn-xs" data-act="dismissBanner" data-id="backup" aria-label="Dismiss">${ic('x', 14)}</button>`]);
  const tone = { warn: 'bg-warn-bg text-warn-fg border-warn-bd', info: 'bg-info-bg text-info-fg border-info-bd', bad: 'bg-bad-bg text-bad-fg border-bad-bd' };
  $('#banners').innerHTML = String(html`<div class="mx-auto max-w-6xl space-y-2 px-3 pt-2 sm:px-5">${b.map(([id, t, icon, msg, act]) => html`<div class="flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold ${tone[t]}" role="status">${ic(icon, 15)}<span class="min-w-0 flex-1">${msg}</span>${act}</div>`)}</div>`);
}
function paintMain() {
  const v = VIEWS.find((x) => x.id === tab), el = $('#main'), y = window.scrollY;
  try { el.innerHTML = String(v.render()); } catch (e) {
    console.error(e);
    el.innerHTML = String(html`<div class="card m-2 p-5 text-center"><div class="text-sm font-bold text-bad-fg">This screen hit a problem</div><p class="muted mt-1">Your data is safe. Try reloading. ${String(e.message || e)}</p><button class="btn btn-p mt-3" data-act="reload">Reload</button></div>`);
    return;
  }
  window.scrollTo({ top: y }); if (v.after) { try { v.after(); } catch (e) { console.error(e); } }
}

/* ---------- render loop ---------- */
let raf = 0;
function schedule() { if (raf) return; raf = requestAnimationFrame(() => { raf = 0; paint(); }); }
function typing() { const a = document.activeElement; return a && $('#main').contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName); }
function paint(force = true) {
  if (!meta.ready || $('#app').classList.contains('hidden')) return;
  paintHeader(); paintRail(); paintNav(); paintBanners();
  if (force || !typing()) paintMain();
  refreshSheet(); syncBadge();
}
function syncBadge() { try { setBadge(activeStudents().filter((s) => feeSummary(s).status === 'ARREARS').length); } catch { /* ignore */ } }
const tick = () => { if (document.hidden || isLocked() || typing() || sheetOpen()) return; paint(false); };

/* ---------- boot ---------- */
window.addEventListener('error', (e) => { console.error(e.error || e.message); });
window.addEventListener('unhandledrejection', (e) => { console.error(e.reason); });
async function boot() {
  initEvents(); setRenderer(schedule); setNav(go);
  const first = await loadStore();
  applyTheme(); initPwa((m) => toast(m, { type: 'info' })); initLock(actions);
  onPwa(() => paint(false)); subscribe(() => schedule());
  $('#boot').remove(); $('#app').classList.remove('hidden');
  addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); if (!isLocked()) openPalette(); } });
  paint();
  if (first) openOnboarding(); else handleDeepLink({ go });
  setInterval(tick, 60000);
  window.saavli = { S, go, commit }; // handy for support and tests
}
boot().catch((e) => {
  console.error(e); const b = $('#boot'); if (!b) return;
  b.textContent = ''; const box = document.createElement('div'); box.className = 'max-w-xs p-4 text-center text-sm';
  box.textContent = `Could not start the app: ${String(e.message || e)}`;
  const btn = document.createElement('button'); btn.className = 'btn btn-p mt-3'; btn.textContent = 'Reload'; btn.addEventListener('click', () => location.reload());
  box.append(document.createElement('br'), btn); b.append(box);
});
