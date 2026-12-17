// store.js - single source of truth. IndexedDB persistence (localStorage fallback), undo, audit log,
// rolling safety snapshots and cross-tab sync. The state object `S` keeps one stable identity forever.
import { clone, todayStr, uid, debounce } from './util.js';

export const SCHEMA = 13;
export const EXAMS = ['UPSC', 'CA', 'MPSC', 'NEET/JEE/11th 12th', 'MBA', 'Law', 'SSC Exam', 'Railway Exam', 'PG', 'UG', '10th Standard', 'School', 'Other'];
export const MODES = ['UPI', 'Cash', 'Bank', 'Other'];
export const LANGS = { en: 'English', mr: 'मराठी', hi: 'हिन्दी' };

export const DEFAULT_SETTINGS = () => ({
  hallName: 'Saavli Study Room', hallLocation: 'Kalyan (W)', regNo: '',
  totalSeats: 47, openHour: 6, closeHour: 23,
  feeDueDay: 10, defaultMonthlyFee: 600,
  rateCard: { enabled: false, tiers: [{ upTo: 4, fee: 400 }, { upTo: 8, fee: 600 }, { upTo: 12, fee: 800 }, { upTo: 24, fee: 1000 }] },
  defaultMode: 'UPI', upiId: '', upiName: '', waSignature: 'Saavli Study Room (Kalyan W.)',
  defaultLang: 'en', admins: ['Vaibhav'], actingAs: 'Vaibhav',
  theme: 'system', privacy: false, lock: null,
  backupFreqDays: 7, lastBackupDate: '', receiptSeq: 0, templates: {}, churnDays: 5, demo: false,
});

export const emptyState = () => ({
  schema: SCHEMA, settings: DEFAULT_SETTINGS(), students: [], seatLog: {}, waitlist: [],
  calendarLogs: {}, attendance: {}, dayClose: {}, activity: [], queues: {},
  cleanerServices: ['Hall Sweeping & Mopping', 'Washrooms Sanitization', 'RO Water & Filter Check', 'Desks & Charging Points Wipe', 'Newspapers Arrangement'],
  expenseCategories: ['Electricity / AC', 'Cleaner Salary', 'Other Maintenance'], seatTags: {},
});

/** Fill any missing keys so older / partial backups never crash the UI. */
export function normalize(o) {
  const base = emptyState();
  const st = { ...base, ...o, settings: { ...base.settings, ...(o.settings || {}), rateCard: { ...base.settings.rateCard, ...((o.settings || {}).rateCard || {}) } } };
  st.schema = SCHEMA;
  for (const k of ['students', 'waitlist', 'activity', 'cleanerServices', 'expenseCategories']) if (!Array.isArray(st[k])) st[k] = base[k];
  for (const k of ['seatLog', 'calendarLogs', 'attendance', 'dayClose', 'queues', 'seatTags']) if (!st[k] || typeof st[k] !== 'object') st[k] = {};
  if (!st.settings.admins.length) st.settings.admins = ['Admin'];
  if (!st.settings.admins.includes(st.settings.actingAs)) st.settings.actingAs = st.settings.admins[0];
  return st;
}

/* ---------- live state ---------- */
export const S = emptyState();
export const meta = { rev: 0, ready: false, dbOk: true };
const subs = new Set();
export const subscribe = (fn) => { subs.add(fn); return () => subs.delete(fn); };
export function replaceState(next) {
  for (const k of Object.keys(S)) delete S[k];
  Object.assign(S, normalize(next));
  meta.rev++; subs.forEach((f) => f('replace'));
}

/* ---------- IndexedDB ---------- */
const DB = 'saavli-pwa';
let dbp = null;
function db() {
  if (dbp) return dbp;
  dbp = new Promise((res, rej) => {
    if (!('indexedDB' in self)) return rej(new Error('no idb'));
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('kv'); r.result.createObjectStore('snaps', { keyPath: 'id' }); };
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); r.onblocked = () => rej(new Error('blocked'));
  });
  return dbp;
}
async function dbOp(store, mode, fn) {
  const d = await db();
  return new Promise((res, rej) => {
    const t = d.transaction(store, mode); const req = fn(t.objectStore(store));
    t.oncomplete = () => res(req ? req.result : undefined); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error);
  });
}
const LS_KEY = 'saavli.state.fallback';
async function dbGet() {
  try { return await dbOp('kv', 'readonly', (s) => s.get('state')); }
  catch { meta.dbOk = false; try { return JSON.parse(localStorage.getItem(LS_KEY) || 'null'); } catch { return null; } }
}
async function dbPut(obj) {
  try { await dbOp('kv', 'readwrite', (s) => s.put(obj, 'state')); }
  catch { meta.dbOk = false; try { localStorage.setItem(LS_KEY, JSON.stringify(obj)); } catch { /* storage full */ } }
}

/* ---------- snapshots (safety net before restores / resets + one per day) ---------- */
export async function saveSnapshot(reason = 'auto') {
  try {
    const all = await dbOp('snaps', 'readonly', (s) => s.getAll());
    const id = Date.now();
    await dbOp('snaps', 'readwrite', (s) => s.put({ id, reason, at: new Date().toISOString(), students: S.students.length, data: clone(S) }));
    const old = all.sort((a, b) => b.id - a.id).slice(9);
    for (const o of old) await dbOp('snaps', 'readwrite', (s) => s.delete(o.id));
    return id;
  } catch { return null; }
}
export async function listSnapshots() {
  try { return (await dbOp('snaps', 'readonly', (s) => s.getAll())).sort((a, b) => b.id - a.id).map(({ id, reason, at, students }) => ({ id, reason, at, students })); } catch { return []; }
}
export async function restoreSnapshot(id) {
  const snap = await dbOp('snaps', 'readonly', (s) => s.get(id));
  if (!snap) return false;
  await saveSnapshot('before-snapshot-restore'); const lock = S.settings.lock; replaceState(snap.data); S.settings.lock = lock || null; commit('snapshot'); return true;
}

/* ---------- persistence + cross-tab ---------- */
const tabId = uid('tab');
let bc = null;
try { if (typeof document !== 'undefined') bc = new BroadcastChannel('saavli-sync'); } catch { /* unsupported */ }
const flush = () => dbPut(clone(S)).then(() => { try { bc && bc.postMessage({ tabId, rev: meta.rev }); } catch { /* ignore */ } });
const saveSoon = debounce(flush, 250);
export const saveNow = () => flush();

export function commit(reason = 'change') {
  meta.rev++;
  try { localStorage.setItem('saavli.theme', S.settings.theme || 'system'); } catch { /* ignore */ }
  saveSoon();
  subs.forEach((f) => f(reason));
}

/** Run a mutation. opts.undo makes the change undoable; opts.log writes an audit-trail entry. */
let undoSnap = null;
export function mutate(fn, opts = {}) {
  if (opts.undo) undoSnap = { label: opts.undo === true ? 'change' : opts.undo, json: JSON.stringify(S), rev: meta.rev + 1 };
  const out = fn(S);
  if (opts.log) logActivity(opts.log.type, opts.log.text, opts.log.ref, false);
  commit(opts.reason || 'change');
  return out;
}
export const canUndo = () => !!undoSnap;
export function undo() {
  if (!undoSnap) return false;
  const snap = undoSnap; undoSnap = null;
  replaceState(JSON.parse(snap.json)); commit('undo'); return snap.label;
}

export function logActivity(type, text, ref = null, doCommit = true) {
  S.activity.unshift({ id: uid('act'), t: new Date().toISOString(), by: S.settings.actingAs, type, text, ref });
  if (S.activity.length > 500) S.activity.length = 500;
  if (doCommit) commit('activity');
}

/* ---------- boot ---------- */
export async function loadStore() {
  const saved = await dbGet();
  if (saved && Array.isArray(saved.students)) {
    Object.keys(S).forEach((k) => delete S[k]); Object.assign(S, normalize(saved));
    meta.ready = true; meta.firstRun = false;
  } else { meta.firstRun = true; meta.ready = true; }
  try { navigator.storage && navigator.storage.persist && navigator.storage.persist(); } catch { /* ignore */ }
  if (bc) bc.onmessage = async (e) => {
    if (!e.data || e.data.tabId === tabId) return;
    const fresh = await dbGet(); if (fresh) replaceState(fresh);
  };
  // one automatic safety snapshot per day
  if (!meta.firstRun) listSnapshots().then((l) => { if (!l.length || Date.now() - l[0].id > 864e5) saveSnapshot('daily'); });
  addEventListener('pagehide', () => { flush(); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); });
  return meta.firstRun;
}

/** The V3 single-file build kept its data in localStorage under this key (same-origin only). */
export const V3_KEYS = ['saavli_study_room_v12', 'saavli_study_room_v5'];
export function findLegacyV3() {
  for (const k of V3_KEYS) { try { const raw = localStorage.getItem(k); if (raw) { const o = JSON.parse(raw); if (o && Array.isArray(o.students)) return o; } } catch { /* skip */ } }
  return null;
}

export const dayLog = (date, create = false) => {
  let l = S.calendarLogs[date];
  if (!l && create) l = S.calendarLogs[date] = { cleanerPresent: false, servicesDone: [], adminLogs: [], expenses: [], reminders: [] };
  return l || null;
};
export { todayStr };
