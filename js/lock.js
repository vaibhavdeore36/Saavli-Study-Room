// lock.js - optional PIN screen. It is a privacy screen (PBKDF2-hashed PIN, throttled retries), not disk encryption:
// for real encryption use "Encrypted backup" in Settings.
import { S } from './store.js';
import { saveSettings } from './ops.js';
import { $, b64, html, raw } from './util.js';
import { ic, toast, forms } from './ui.js';

const enc = new TextEncoder();
async function derive(pin, salt, iter) {
  const key = await crypto.subtle.importKey('raw', enc.encode(pin), 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, key, 256));
}
const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no look-alikes (0/O, 1/I); 256 % 32 == 0, so no modulo bias
const newCode = () => { const c = [...crypto.getRandomValues(new Uint8Array(8))].map((x) => ALPHA[x % 32]).join(''); return `${c.slice(0, 4)}-${c.slice(4)}`; };
const flat = (c) => String(c).toUpperCase().replace(/[^A-Z0-9]/g, '');
/** Sets the PIN and returns a one-time recovery code (shown once; only its hash is stored). */
export async function setPin(pin, auto = 5) {
  const salt = crypto.getRandomValues(new Uint8Array(16)), rs = crypto.getRandomValues(new Uint8Array(16)), iter = 150000, code = newCode();
  const lock = { salt: b64.enc(salt), hash: b64.enc(await derive(pin, salt, iter)), iter, auto, rec: { salt: b64.enc(rs), hash: b64.enc(await derive(flat(code), rs, iter)) } };
  saveSettings({ lock }, 'PIN lock enabled');
  return code;
}
async function checkRecovery(code) {
  const l = S.settings.lock; if (!l || !l.rec) return false;
  return b64.enc(await derive(flat(code), b64.dec(l.rec.salt), l.iter)) === l.rec.hash;
}
export const clearPin = () => saveSettings({ lock: null }, 'PIN lock disabled');
export async function checkPin(pin) {
  const l = S.settings.lock; if (!l) return true;
  const h = await derive(pin, b64.dec(l.salt), l.iter);
  return b64.enc(h) === l.hash;
}

let locked = false, entry = '', fails = 0, until = 0, hiddenAt = 0, recover = false;
export const isLocked = () => locked;
function paint(msg = '') {
  const n = 4, root = $('#lockRoot');
  const head = html`<img src="icons/favicon.svg" class="h-14 w-14 rounded-2xl shadow-lg" alt=""><div class="text-center"><div class="text-base font-extrabold">${S.settings.hallName}</div><div class="muted mt-0.5">${msg || (recover ? 'Enter your recovery code' : 'Enter your PIN to continue')}</div></div>`;
  const body = recover
    ? html`<form data-form="lockRecover" class="w-full max-w-[260px] space-y-3"><input name="code" class="field text-center font-mono tracking-widest" placeholder="XXXX-XXXX" autocomplete="off" autocapitalize="characters" spellcheck="false" required><button class="btn btn-p btn-block">Remove the PIN</button><button type="button" class="btn btn-g btn-block" data-act="pinForgot">Back to PIN</button></form>`
    : html`<div class="flex gap-3" aria-hidden="true">${Array.from({ length: n }, (_, i) => html`<span class="pin-dot ${i < entry.length ? 'on' : ''}"></span>`)}</div>
      <div class="grid w-full max-w-[260px] grid-cols-3 gap-2.5">${['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', '<'].map((k) => k === '' ? raw('<span></span>') : html`<button class="pin-key" data-act="pinKey" data-k="${k}" aria-label="${k === '<' ? 'Delete' : k}">${k === '<' ? ic('arrow-left', 20) : k}</button>`)}</div>
      <button class="btn btn-g btn-sm" data-act="pinForgot">Forgot PIN?</button>`;
  root.innerHTML = String(html`<div class="fixed inset-0 z-[95] flex flex-col items-center justify-center gap-5 bg-bg px-6" role="dialog" aria-modal="true" aria-label="App locked">${head}${body}</div>`);
  if (recover) { const i = root.querySelector('input'); if (i) i.focus(); }
}
export function lockNow() { if (!S.settings.lock) return; locked = true; recover = false; entry = ''; paint(); }
async function press(k) {
  if (!locked) return;
  if (Date.now() < until) return paint(`Too many tries. Wait ${Math.ceil((until - Date.now()) / 1000)}s`);
  if (k === '<') entry = entry.slice(0, -1); else if (entry.length < 4) entry += k;
  paint();
  if (entry.length === 4) {
    if (await checkPin(entry)) { locked = false; entry = ''; fails = 0; $('#lockRoot').innerHTML = ''; }
    else { fails++; entry = ''; if (fails >= 5) { until = Date.now() + 30000; fails = 0; } paint('Wrong PIN'); if (navigator.vibrate) navigator.vibrate(120); }
  }
}
export function initLock(actions) {
  actions.pinKey = (d) => press(d.k);
  actions.pinForgot = () => { recover = !recover; entry = ''; paint(); };
  forms.lockRecover = async (f) => {
    if (Date.now() < until) return paint(`Too many tries. Wait ${Math.ceil((until - Date.now()) / 1000)}s`);
    if (await checkRecovery(f.elements.code.value)) { locked = false; recover = false; entry = ''; fails = 0; $('#lockRoot').innerHTML = ''; clearPin(); toast('PIN removed. Set a new one in Settings, Security.', { type: 'info', ms: 5000 }); }
    else { fails++; if (fails >= 5) { until = Date.now() + 30000; fails = 0; } paint('That code did not match'); }
  };
  addEventListener('keydown', (e) => { if (!locked || recover) return; if (/^\d$/.test(e.key)) press(e.key); else if (e.key === 'Backspace') press('<'); });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) hiddenAt = Date.now();
    else if (S.settings.lock && !locked && hiddenAt && Date.now() - hiddenAt > (S.settings.lock.auto ?? 5) * 60000) lockNow();
  });
  if (S.settings.lock) lockNow();
}
export const pinToast = () => toast('PIN lock is on. Keep your PIN safe: it cannot be recovered.', { type: 'warn', ms: 5000 });
