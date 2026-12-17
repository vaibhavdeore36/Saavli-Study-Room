// pwa.js - service worker registration + update flow, install prompt, online state and the app-icon badge.
export const pwa = { deferred: null, waiting: null, online: navigator.onLine, userUpdate: false, swOk: false };
const subs = new Set();
export const onPwa = (f) => subs.add(f);
const emit = () => subs.forEach((f) => f());
export const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
export const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const canInstall = () => !isStandalone() && !!pwa.deferred;

export function initPwa(notify) {
  addEventListener('online', () => { pwa.online = true; emit(); notify && notify('Back online'); });
  addEventListener('offline', () => { pwa.online = false; emit(); });
  addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); pwa.deferred = e; emit(); });
  addEventListener('appinstalled', () => { pwa.deferred = null; emit(); notify && notify('Saavli installed on this device'); });
  if (!('serviceWorker' in navigator) || location.protocol === 'file:') return;
  navigator.serviceWorker.register('sw.js').then((reg) => {
    pwa.swOk = true;
    const track = (w) => w.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) { pwa.waiting = w; emit(); } });
    if (reg.waiting && navigator.serviceWorker.controller) { pwa.waiting = reg.waiting; emit(); }
    reg.addEventListener('updatefound', () => reg.installing && track(reg.installing));
    const check = () => reg.update().catch(() => {});
    setInterval(check, 60 * 60 * 1000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
  }).catch((e) => console.warn('Service worker failed', e));
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (pwa.userUpdate && !reloaded) { reloaded = true; location.reload(); } });
}
export const applyUpdate = () => { pwa.userUpdate = true; if (pwa.waiting) pwa.waiting.postMessage('SKIP_WAITING'); else location.reload(); };
export async function installApp() {
  const d = pwa.deferred; if (!d) return null;
  d.prompt(); const r = await d.userChoice; pwa.deferred = null; emit(); return r.outcome;
}
export const setBadge = (n) => { try { if (n > 0) navigator.setAppBadge && navigator.setAppBadge(n); else navigator.clearAppBadge && navigator.clearAppBadge(); } catch { /* unsupported */ } };
