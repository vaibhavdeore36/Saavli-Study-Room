// backup.js - backups (plain JSON or AES-GCM encrypted), restore with a preview, safety snapshots, demo data and erase.
// The data only lives in this browser, so this screen is the insurance policy. V3 backups are accepted and converted.
import { S, SCHEMA, meta, emptyState, replaceState, commit, saveNow, saveSnapshot, listSnapshots, restoreSnapshot, logActivity, ledger, matchSeal } from '../store.js';
import { importAny } from '../migrate.js';
import { html, todayStr, daysBetween, fmtDate, b64, clone, shareOrDownload, plural, sum, inr } from '../util.js';
import { ic, register, actions, openSheet, sheetHead, refreshSheet, closeSheet, toast, confirmBox, promptBox } from '../ui.js';
import { saveSettings } from '../ops.js';
import { statTile } from '../parts.js';

const te = new TextEncoder(), td = new TextDecoder();
async function aesKey(pass, salt, iter) {
  const k = await crypto.subtle.importKey('raw', te.encode(pass), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, k, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
export async function encryptBackup(obj, pass) {
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12)), iter = 250000;
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aesKey(pass, salt, iter), te.encode(JSON.stringify(obj)));
  return JSON.stringify({ saavli: 'enc1', iter, salt: b64.enc(salt), iv: b64.enc(iv), data: b64.enc(ct) });
}
export async function decryptBackup(f, pass) {
  if (!(f.iter >= 1000 && f.iter <= 2e6)) throw new Error('This encrypted file is damaged.');
  try { return JSON.parse(td.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64.dec(f.iv) }, await aesKey(pass, b64.dec(f.salt), f.iter), b64.dec(f.data)))); }
  catch { throw new Error('Wrong password, or the file is damaged.'); }
}

const slug = (s) => String(s).trim().replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'Saavli';
const ago = (d) => { if (!d) return 'never'; const n = daysBetween(d, todayStr()); return n <= 0 ? 'today' : n === 1 ? 'yesterday' : `${n} days ago`; };
/** The data plus a wrapper: who made it, when, and the ledger seal (where the history stood), so a restore can tell how it relates to this device. */
export function backupObject() { const o = clone(S); o.settings.lock = null; o.app = 'saavli-pwa'; o.exportedAt = new Date().toISOString(); o.ledger = { seq: ledger.head.seq, hash: ledger.head.hash }; return o; }
/** What the seal in a backup says about this device's history, in words (or null when the backup has no seal). */
async function sealNote(l) {
  if (!l || !(l.seq >= 1) || typeof l.hash !== 'string') return null;
  const r = await matchSeal(l.seq, l.hash), n = r.head - l.seq;
  if (r.state === 'match') return n === 0 ? { tone: 'ok', text: 'Same history as this device right now: nothing has changed since this backup was made.' } : { tone: 'ok', text: `Part of this device's own history, made at change #${l.seq}. The ${plural(n, 'change')} made since then ${n === 1 ? 'is' : 'are'} not in this backup and will be replaced.` };
  if (r.state === 'differs') return { tone: 'warn', text: `Its history differs from this device's at change #${l.seq}: it was made on another device, or the data on one of them was altered.` };
  if (r.state === 'ahead') return { tone: 'info', text: `Made later than this device's history (#${r.head}), so most likely on another device.` };
  return { tone: 'info', text: 'Made earlier than the history this device keeps, so it cannot be matched to it.' };
}

async function makeBackup(pass) {
  const text = pass ? await encryptBackup(backupObject(), pass) : JSON.stringify(backupObject());
  const name = `${slug(S.settings.hallName)}-backup-${todayStr()}${pass ? '-encrypted.txt' : '.json'}`;
  const r = await shareOrDownload(new File([text], name, { type: pass ? 'text/plain' : 'application/json' }), { title: `${S.settings.hallName} backup`, text: 'Saavli backup file' });
  if (r === 'cancelled') return;
  saveSettings({ lastBackupDate: todayStr() }, pass ? 'Encrypted backup created' : 'Backup created');
  toast(r === 'shared' ? 'Backup shared. Keep that copy safe.' : `Saved ${name} to your downloads`, { type: 'ok', ms: 4500 });
}
async function askNewPassword() {
  const a = await promptBox({ title: 'Choose a backup password', text: 'You need this password to restore the file. It cannot be recovered, so write it down somewhere safe.', ok: 'Next', input: { label: 'Password (6+ characters)', type: 'password', required: true } });
  if (!a) return null;
  if (a.length < 6) { toast('Use at least 6 characters', { type: 'warn' }); return null; }
  const b = await promptBox({ title: 'Type it once more', ok: 'Create backup', input: { label: 'Confirm password', type: 'password', required: true } });
  if (b === null) return null;
  if (a !== b) { toast('The two passwords did not match', { type: 'bad' }); return null; }
  return a;
}

/* ---------- restore ---------- */
let pending = null;
async function readBackup(file) {
  if (file.size > 80e6) return toast('That file is too big to be a Saavli backup', { type: 'bad' });
  try {
    let o; try { o = JSON.parse(await file.text()); } catch { throw new Error('This file is not a Saavli backup.'); }
    if (o && o.saavli === 'enc1') {
      const pass = await promptBox({ title: 'Backup password', text: 'This backup is encrypted.', ok: 'Unlock', input: { label: 'Password', type: 'password', required: true } });
      if (!pass) return;
      o = await decryptBackup(o, pass);
    }
    pending = { st: importAny(o), v3: !(o.schema >= SCHEMA), name: file.name, at: o.exportedAt || '', seal: await sealNote(o.ledger) };
    openSheet(previewSheet, { push: true });
  } catch (e) { toast(String(e.message || e), { type: 'bad', ms: 5000 }); }
}
/** Open the restore preview for an already-parsed backup object (used by onboarding for old V3 data on this device). */
export function previewImport(obj, name) { try { pending = { st: importAny(obj), v3: !(obj.schema >= SCHEMA), name, at: '', local: true }; openSheet(previewSheet, { push: true }); } catch (e) { toast(String(e.message || e), { type: 'bad' }); } }
function pickFile() {
  const inp = Object.assign(document.createElement('input'), { type: 'file', accept: '.json,.txt,.saavli,application/json,text/plain' });
  inp.style.display = 'none'; document.body.appendChild(inp);
  inp.addEventListener('change', async () => { const f = inp.files[0]; inp.remove(); if (f) await readBackup(f); });
  inp.addEventListener('cancel', () => inp.remove()); inp.click();
}
const live = (p) => p.filter((x) => !x.voided);
function previewSheet() {
  if (!pending) return html`${sheetHead('Restore')}<p class="muted">Nothing selected.</p>`;
  const { st, v3, name, at, seal } = pending, act = st.students.filter((s) => s.status === 'ACTIVE').length, pays = st.students.flatMap((s) => live(s.payments));
  return html`${sheetHead('Restore this backup?', name)}
    <div class="grid grid-cols-2 gap-2">${statTile('Active students', act)}${statTile('Past students', st.students.length - act)}${statTile('Receipts', pays.length)}${statTile('Fees recorded', inr(sum(pays, (p) => p.amount)))}</div>
    <div class="mt-3 space-y-1 text-[13px] text-mute"><div>${st.settings.hallName} · ${plural(st.settings.totalSeats, 'seat')} · ${plural(Object.keys(st.calendarLogs).length, 'day')} of logs · ${plural(st.waitlist.length, 'waitlist entry', 'waitlist entries')}</div>${at ? html`<div>Backup made on ${fmtDate(at.slice(0, 10))}</div>` : ''}</div>
    ${seal ? html`<div class="mt-3 rounded-xl border p-3 text-[13px] ${seal.tone === 'ok' ? 'border-ok-bd bg-ok-bg text-ok-fg' : seal.tone === 'warn' ? 'border-warn-bd bg-warn-bg text-warn-fg' : 'border-info-bd bg-info-bg text-info-fg'}">${ic(seal.tone === 'ok' ? 'shield-check' : 'fingerprint', 14)} <b>History seal.</b> ${seal.text}</div>` : ''}
    ${v3 ? html`<div class="mt-3 rounded-xl border border-info-bd bg-info-bg p-3 text-[13px] text-info-fg">${ic('info', 14)} This is an older Saavli V3 backup. It will be converted: students, fees, calendar logs and the waitlist carry over.</div>` : ''}
    <div class="mt-3 rounded-xl border border-warn-bd bg-warn-bg p-3 text-[13px] text-warn-fg">${ic('triangle-alert', 14)} This replaces everything on this device. A safety snapshot is saved first, so you can go back from Backup and data.</div>
    <div class="mt-4 flex gap-2"><button class="btn btn-s flex-1" data-act="sheetBack">Cancel</button><button class="btn btn-bad flex-1" data-act="restoreApply">Replace my data</button></div>`;
}
export async function applyRestore() {
  if (!pending) return;
  const { st, local } = pending, lock = S.settings.lock; pending = null;
  await saveSnapshot('before-restore');
  // restoring from a file means a backup exists; data found in this same browser is not a backup of itself
  st.settings.lock = lock || null; st.settings.lastBackupDate = local ? '' : todayStr(); st.settings.startedOn ||= todayStr();
  replaceState(st); logActivity('backup', 'Data restored from a backup file', null, false); commit('restore'); await saveNow();
  closeSheet(); toast(`Restored ${plural(st.students.length, 'student')} from the backup`, { type: 'ok', ms: 4500 });
}

/* ---------- snapshots, demo, erase ---------- */
let snaps = null, est = null;
const WHY = { daily: 'Daily automatic', manual: 'Saved by you', 'before-restore': 'Before a restore', 'before-erase': 'Before erasing', 'before-demo': 'Before loading demo data', 'before-snapshot-restore': 'Before going back' };
function loadMeta() {
  listSnapshots().then((l) => { snaps = l; refreshSheet(); });
  try { navigator.storage.estimate().then(async (e) => { est = { ...e, persisted: navigator.storage.persisted ? await navigator.storage.persisted() : null }; refreshSheet(); }); } catch { /* unsupported */ }
}
const mb = (n) => (n / 1048576 < 10 ? (n / 1048576).toFixed(1) : Math.round(n / 1048576)) + ' MB';
function dataSheet() {
  const d = S.settings.lastBackupDate, stale = !d || daysBetween(d, todayStr()) >= S.settings.backupFreqDays;
  return html`${sheetHead('Backup and data', 'Your data lives only on this device')}
    <div class="card p-4"><div class="flex items-start gap-3"><span class="mt-0.5 ${stale ? 'text-warn-fg' : 'text-ok-fg'}">${ic(stale ? 'shield-alert' : 'shield-check', 22)}</span><div><div class="text-sm font-bold">Last backup: ${ago(d)}</div><p class="muted mt-0.5">A backup protects you if the phone is lost, reset, or its browser data is cleared.</p></div></div>
      <div class="mt-3 grid gap-2 sm:grid-cols-2"><button class="btn btn-p" data-act="backupDownload">${ic('download', 16)}Back up now</button><button class="btn btn-s" data-act="backupEncrypted">${ic('lock', 16)}Encrypted backup</button></div>
      <p class="muted mt-2">On a phone, Back up now opens the share sheet: send the file to yourself on WhatsApp or save it to Drive. Use the encrypted one whenever the file leaves your device, because a plain backup contains phone numbers.</p></div>
    <div class="card mt-3 p-4"><div class="text-sm font-bold">Restore</div><p class="muted mt-0.5">Pick a backup file from this app, an encrypted one, or the old V3 backup.</p><button class="btn btn-s mt-3" data-act="restorePick">${ic('upload', 16)}Choose a backup file</button></div>
    <div class="card mt-3 p-4"><div class="flex items-center"><div class="text-sm font-bold">Safety snapshots</div><button class="btn btn-g btn-xs ml-auto" data-act="snapSave">${ic('plus', 12)}Save one now</button></div><p class="muted mt-0.5">Kept automatically every day and before any restore or erase. The latest ten stay on this device.</p>
      ${snaps === null ? html`<div class="skel mt-3 h-10"></div>` : !snaps.length ? html`<p class="muted mt-3">No snapshots yet.</p>` : html`<div class="mt-2 divide-y divide-line">${snaps.map((x) => html`<div class="flex items-center gap-2 py-2"><div class="min-w-0 flex-1"><div class="truncate text-[13px] font-semibold">${WHY[x.reason] || x.reason}</div><div class="text-[11px] text-faint">${new Date(x.at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })} · ${plural(x.students, 'student')}</div></div><button class="btn btn-s btn-xs" data-act="snapRestore" data-id="${x.id}">Go back to this</button></div>`)}</div>`}</div>
    ${est ? html`<div class="mt-3 flex items-center gap-2 px-1 text-[12px] text-mute">${ic('database', 14)}Using ${mb(est.usage || 0)} of the browser's allowance. Storage is ${est.persisted ? 'protected from automatic cleanup' : 'not yet marked as protected, so keep backups'}.${!meta.dbOk ? ' Running on the limited fallback store.' : ''}</div>` : ''}
    <div class="card mt-3 border-bad-bd p-4"><div class="text-sm font-bold text-bad-fg">Danger zone</div><div class="mt-3 grid gap-2 sm:grid-cols-2">${S.settings.demo ? html`<button class="btn btn-p" data-act="leaveDemo">${ic('house', 16)}Leave demo, start fresh</button>` : html`<button class="btn btn-s" data-act="loadDemo">${ic('sparkles', 16)}Load demo data</button>`}<button class="btn btn-bad" data-act="eraseAll">${ic('trash-2', 16)}Erase students and fees</button></div><p class="muted mt-2">Both save a safety snapshot first. Erase keeps your hall settings.</p></div>`;
}
export function openData(push = true) { snaps = null; est = null; loadMeta(); openSheet(dataSheet, { live: true, push, size: 'wide' }); }

register({
  backupDownload: () => makeBackup(null),
  backupEncrypted: async () => { const p = await askNewPassword(); if (p) await makeBackup(p); },
  restorePick: pickFile, restoreApply: applyRestore, openData: () => openData(true),
  snapSave: async () => { await saveSnapshot('manual'); snaps = await listSnapshots(); refreshSheet(); toast('Snapshot saved', { type: 'ok' }); },
  snapRestore: async (d) => {
    if (!(await confirmBox({ title: 'Go back to this snapshot?', text: 'Your current data is snapshotted first, so you can come back.', ok: 'Go back', danger: true }))) return;
    if (await restoreSnapshot(Number(d.id))) { closeSheet(); toast('Snapshot restored', { type: 'ok' }); } else toast('That snapshot is gone', { type: 'bad' });
  },
  loadDemo: async () => {
    if (S.students.length && !S.settings.demo && !(await confirmBox({ title: 'Replace your data with demo data?', text: 'Your real data is snapshotted first, but demo data is for trying the app only.', ok: 'Load demo', danger: true }))) return;
    await saveSnapshot('before-demo'); const { buildDemo } = await import('../demo.js'); const lock = S.settings.lock;
    const st = buildDemo(); st.settings.lock = lock || null; replaceState(st); commit('demo'); await saveNow(); closeSheet(); toast('Demo data loaded. Erase it in Backup and data when you are ready.', { type: 'info', ms: 5000 });
  },
  leaveDemo: async () => {
    if (!(await confirmBox({ title: 'Leave the demo and start fresh?', text: 'The sample students and fees are removed, then you set up your own hall.', ok: 'Start fresh', danger: true }))) return;
    await saveSnapshot('before-erase'); replaceState(emptyState()); commit('erase'); await saveNow(); closeSheet();
    if (actions.obSetup) actions.obSetup(); else toast('Demo data removed', { type: 'info' });
  },
  eraseAll: async () => {
    const t = await promptBox({ title: 'Erase all students, fees and logs?', text: `Type ERASE to confirm. This removes ${plural(S.students.length, 'student')} and every receipt. A safety snapshot is saved first.`, ok: 'Erase', danger: true, input: { label: 'Type ERASE', required: true } });
    if (!t) return; if (t.toUpperCase() !== 'ERASE') return toast('Nothing erased: the word did not match', { type: 'warn' });
    await saveSnapshot('before-erase'); const keep = clone(S.settings); keep.demo = false; keep.receiptSeq = 0;
    replaceState({ ...emptyState(), settings: keep }); commit('erase'); await saveNow(); closeSheet(); toast('Everything was erased. Your settings are kept.', { type: 'info' });
  },
});
