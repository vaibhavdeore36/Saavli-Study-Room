// app.js - boot, shell (header / rail / bottom nav / banners), render loop, deep links.
import { S, meta, loadStore, subscribe, commit, ledger, readJournal } from './store.js';
import { $, html, raw, fmtLong, todayStr, hourLabel, plural, downloadText } from './util.js';
import { initEvents, register, actions, applyTheme, setRenderer, ic, toast, refreshSheet, sheetOpen, closeSheet, openSheet, sheetHead } from './ui.js';
import { initPwa, onPwa, pwa, applyUpdate, installApp, canInstall, isIOS, setBadge } from './pwa.js';
import { initLock, lockNow, isLocked } from './lock.js';
import { feeSummary, activeStudents, cfg } from './engine.js';
import { saveSettings } from './ops.js';
import { BUILD } from './version.js';
import { VIEWS, openPalette, openOnboarding, openSettings, handleDeepLink, backupDue } from './views/index.js';
import { setNav } from './nav.js';
import { registry } from './core/registry.js';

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
  saveRawCopy: () => { if (meta.blocked && meta.blocked.raw) downloadText(`saavli-data-copy-${todayStr()}.json`, JSON.stringify(meta.blocked.raw, null, 2), 'application/json'); },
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
  const v = VIEWS.find((x) => x.id === tab), lockOn = !!S.settings.lock, dark = document.documentElement.classList.contains('dark'), { open, close } = cfg();
  const dot = !meta.dbOk ? ['bg-bad', 'Browser storage is restricted'] : backupDue() ? ['bg-amber-400', 'A backup is due'] : ['bg-emerald-400', 'Everything is saved on this device'];
  $('#hdr').innerHTML = String(html`<div class="mx-auto max-w-6xl px-2 pt-2 sm:px-4"><div class="hb flex items-center gap-2.5 rounded-3xl px-3 py-2.5 text-white shadow-card sm:gap-3 sm:px-4">
    <button class="hb-tile !h-10 !w-10 sm:!h-11 sm:!w-11 !rounded-2xl max-[380px]:hidden lg:hidden ${lockOn ? 'max-sm:hidden' : ''}" data-act="goTab" data-tab="today" aria-label="Go to Today">${ic('book-open', 22)}</button>
    <div class="min-w-0 flex-1 lg:hidden"><h1 class="truncate text-base font-extrabold leading-tight sm:text-lg">${S.settings.hallName}</h1><div class="truncate text-[11.5px] text-white/80 sm:text-xs">${S.settings.hallLocation} • ${plural(S.settings.totalSeats, 'Seat')}<span class="hidden sm:inline"> • ${hourLabel(open)} – ${hourLabel(close)}</span></div></div>
    <div class="hidden min-w-0 flex-1 lg:block"><h1 class="truncate text-lg font-extrabold leading-tight">${v.label}</h1><div class="truncate text-xs text-white/80">${fmtLong(todayStr())}</div></div>
    <div class="flex shrink-0 items-center gap-1.5">
      <button class="hb-tile hidden sm:flex lg:hidden" data-act="palette" aria-label="Search">${ic('search', 19)}</button>
      <button class="hidden min-h-[40px] items-center gap-2 rounded-xl border border-white/25 bg-white/15 px-3 text-xs font-bold text-white transition hover:bg-white/25 lg:inline-flex" data-act="palette">${ic('search', 14)}Search or jump to… <span class="rounded border border-white/30 px-1.5 text-[10px]">Ctrl K</span></button>
      <button class="hb-tile hidden sm:flex" data-act="togglePrivacy" aria-label="Privacy mode" aria-pressed="${String(!!S.settings.privacy)}">${ic(S.settings.privacy ? 'eye-off' : 'eye', 19)}</button>
      <button class="hb-tile hidden sm:flex" data-act="toggleTheme" aria-label="Toggle dark mode">${ic(dark ? 'sun' : 'moon', 19)}</button>
      ${lockOn ? html`<button class="hb-tile" data-act="lockApp" aria-label="Lock app">${ic('lock', 19)}</button>` : ''}
      <button class="hb-btn !px-3 sm:!px-3.5" data-act="admit">${ic('plus', 16)}Admit</button>
      <button class="hb-tile" data-act="settings" aria-label="Settings" title="${dot[1]}">${ic('sliders-horizontal', 20)}<span class="absolute -right-1 -top-1 h-3 w-3 rounded-full border-2 border-[#8b4018] ${dot[0]}"></span></button>
    </div></div></div>`);
}
const railItem = (v) => { const n = navBadge(v); return html`<button class="flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left text-sm font-bold transition ${v.id === tab ? 'bg-acc-bg text-acc-fg' : 'text-mute hover:bg-card2'}" data-act="goTab" data-tab="${v.id}" ${v.id === tab ? raw('aria-current="page"') : ''}>${ic(v.icon, 19)}<span class="flex-1">${v.label}</span>${n ? html`<span class="chip chip-bad">${n}</span>` : ''}</button>`; };
function paintRail() {
  $('#rail').innerHTML = String(html`<div class="m-3 flex items-center gap-3 rounded-2xl px-3 py-3 text-white hb"><span class="hb-tile !h-10 !w-10">${ic('book-open', 20)}</span><div class="min-w-0"><div class="truncate text-sm font-extrabold">${S.settings.hallName}</div><div class="truncate text-[11px] text-white/80">${S.settings.hallLocation}</div></div></div>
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
  $('#bnav').innerHTML = String(html`<div class="pointer-events-auto mx-auto grid max-w-xl grid-cols-6 gap-0.5 rounded-[26px] border border-line bg-card/95 p-1.5 shadow-nav backdrop-blur">${VIEWS.map((v) => { const n = navBadge(v); return html`<button class="navbtn ${v.id === tab ? 'on' : ''}" data-act="goTab" data-tab="${v.id}" ${v.id === tab ? raw('aria-current="page"') : ''}><span class="relative">${ic(v.icon, 22)}${n ? html`<span class="absolute -right-2.5 -top-1.5 min-w-[16px] rounded-full bg-bad px-1 text-center text-[9px] font-bold leading-4 text-white">${n > 99 ? '99+' : n}</span>` : ''}</span>${v.label}</button>`; })}</div>`);
}
function paintBanners() {
  const b = [];
  if (S.settings.demo) b.push(['demo', 'info', 'sparkles', 'You are exploring demo data. Nothing here is real.', html`<button class="btn btn-d btn-xs" data-act="leaveDemo">Start fresh</button>`]);
  if (!pwa.online) b.push(['offline', 'warn', 'wifi-off', 'You are offline. Everything keeps working and your data stays on this device.', '']);
  if (pwa.waiting) b.push(['update', 'info', 'refresh-cw', 'A new version of Saavli is ready.', html`<button class="btn btn-d btn-xs" data-act="applyUpdate">Update now</button>`]);
  if (!meta.dbOk) b.push(['db', 'bad', 'database', 'Browser storage is restricted. Data is saved in a limited fallback: download a backup now.', html`<button class="btn btn-d btn-xs" data-act="backupNow">Backup</button>`]);
  else if (backupDue() && !dismissed.has('backup')) b.push(['backup', 'warn', 'shield-check', S.settings.lastBackupDate ? 'It has been a while since your last backup. A backup protects you if the phone is lost.' : 'You have not backed up yet. A backup protects you if the phone is lost.', html`<button class="btn btn-d btn-xs" data-act="backupNow">Back up</button><button class="btn btn-g btn-xs" data-act="dismissBanner" data-id="backup" aria-label="Dismiss">${ic('x', 14)}</button>`]);
  const tone = { warn: 'bg-warn-bg text-warn-fg border-warn-bd', info: 'bg-info-bg text-info-fg border-info-bd', bad: 'bg-bad-bg text-bad-fg border-bad-bd' };
  $('#banners').innerHTML = String(html`<div class="mx-auto max-w-6xl space-y-2 px-2 pt-1 sm:px-4">${b.map(([id, t, icon, msg, act]) => html`<div class="flex items-center gap-2 rounded-2xl border px-3 py-2 text-xs font-semibold ${tone[t]}" role="status">${ic(icon, 15)}<span class="min-w-0 flex-1">${msg}</span>${act}</div>`)}</div>`);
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

/* ---------- blocked: stored data is newer than this code, or could not be opened ---------- */
function showBlocked() {
  const b = meta.blocked; if (!b || document.getElementById('blocked')) return;
  const el = document.createElement('div'); el.id = 'blocked';
  el.className = 'fixed inset-0 z-[300] flex items-center justify-center overflow-y-auto bg-bg p-4';
  el.setAttribute('role', 'alertdialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-labelledby', 'blockedTitle'); el.setAttribute('aria-describedby', 'blockedText');
  el.innerHTML = String(html`<div class="card w-full max-w-md p-5 text-center">
    <div class="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-warn-bg text-warn-fg">${ic(b.kind === 'newer' ? 'refresh-cw' : 'shield-alert', 24)}</div>
    <h1 id="blockedTitle" class="mt-3 text-lg font-extrabold">${b.title}</h1><p id="blockedText" class="mt-2 text-sm text-mute">${b.message}</p>
    <div class="mt-4 grid gap-2"><button class="btn btn-p" data-act="reload">Reload</button>${b.raw ? html`<button class="btn btn-s" data-act="saveRawCopy">${ic('download', 16)}Download a copy of my data</button>` : ''}</div></div>`);
  const app = document.getElementById('app'); if (app) app.inert = true; // nothing underneath can be reached while this is up
  document.body.appendChild(el); el.querySelector('button').focus();
}

/* ---------- render loop ---------- */
let raf = 0;
function schedule() { if (raf) return; raf = requestAnimationFrame(() => { raf = 0; paint(); }); }
function typing() { const a = document.activeElement; return a && $('#main').contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName); }
function paint(force = true) {
  if (meta.blocked) return showBlocked();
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
  if (meta.blocked) { subscribe(() => schedule()); $('#boot').remove(); showBlocked(); return; } // nothing else may start: the stored data must stay exactly as it is
  applyTheme(); initPwa((m) => toast(m, { type: 'info' })); initLock(actions);
  onPwa(() => paint(false)); subscribe(() => schedule());
  $('#boot').remove(); $('#app').classList.remove('hidden');
  addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); if (!isLocked()) openPalette(); } });
  paint();
  if (first) openOnboarding(); else handleDeepLink({ go });
  setInterval(tick, 60000);
  window.saavli = { S, go, commit, ledger, readJournal, registry }; // handy for support and tests
}
boot().catch((e) => {
  console.error(e); const b = $('#boot'); if (!b) return;
  b.textContent = ''; const box = document.createElement('div'); box.className = 'max-w-xs p-4 text-center text-sm';
  box.textContent = `Could not start the app: ${String(e.message || e)}`;
  const btn = document.createElement('button'); btn.className = 'btn btn-p mt-3'; btn.textContent = 'Reload'; btn.addEventListener('click', () => location.reload());
  box.append(document.createElement('br'), btn); b.append(box);
});
