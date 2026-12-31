// store.js - single source of truth. IndexedDB persistence (localStorage fallback), undo, audit log, the change journal,
// rolling safety snapshots and cross-tab sync. The state object `S` keeps one stable identity forever.
import { clone, todayStr, dstr, uid, debounce } from './util.js';
import { Ledger, GENESIS, jkey, J_LO, J_HI, verifyChain, verifyDeep } from './core/journal.js';
import { applyPatch, invert } from './core/diff.js';
import { upgrade, inspect, MIGRATIONS } from './core/migrations.js';
import { cleanLetterhead } from './lib/letterhead.js';
import { cleanTiers } from './lib/feerules.js';
import { cleanAmount } from './lib/charges.js';
import { cleanBudgets } from './lib/budgets.js';

export const SCHEMA = 13;
export const EXAMS = ['UPSC', 'CA', 'MPSC', 'NEET/JEE/11th 12th', 'MBA', 'Law', 'SSC Exam', 'Railway Exam', 'PG', 'UG', '10th Standard', 'School', 'Other'];
export const MODES = ['UPI', 'Cash', 'Bank', 'Other'];
export const LANGS = { en: 'English', mr: 'मराठी', hi: 'हिन्दी' };

export const DEFAULT_SETTINGS = () => ({
  hallName: 'Saavli Study Room', hallLocation: 'Kalyan (W)', regNo: '', hallPhone: '', hallAddress: '', receiptNote: '', hallLogo: '', advanceDiscounts: [], admissionFee: 0, depositAmount: 0, budgets: {},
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
  recon: { dismissed: {} }, // statement matching: credits the owner set aside as "not a fee", by their reference
});

/**
 * Turn stored or imported data into a complete state of the current format: an older format is upgraded step by step
 * (core/migrations.js), then any missing keys are filled so older or partial backups never crash the UI.
 * `env` lets tests pretend the app is at another format version: { current, steps }.
 */
export function normalize(o, env = {}) {
  const current = env.current ?? SCHEMA, { state: u } = upgrade(o, { current, steps: env.steps ?? MIGRATIONS });
  const base = emptyState();
  const st = { ...base, ...u, settings: { ...base.settings, ...(u.settings || {}), rateCard: { ...base.settings.rateCard, ...((u.settings || {}).rateCard || {}) } } };
  st.settings.advanceDiscounts = cleanTiers(st.settings.advanceDiscounts); // the discount tiers: only whole months 2 to 36 and 0.5 to 50 percent
  st.settings.admissionFee = cleanAmount(st.settings.admissionFee); // the default admission fee: whole rupees, or 0 for none
  st.settings.depositAmount = cleanAmount(st.settings.depositAmount); // the default security deposit: whole rupees, or 0 for none
  st.settings.budgets = cleanBudgets(st.settings.budgets); // monthly budgets: { expense category: whole rupees }, only valid amounts
  Object.assign(st.settings, cleanLetterhead(st.settings)); // phone, address, note and logo from a backup or an older file: kept only if they are what the screen could have saved
  st.schema = Math.max(current, Number.isInteger(u.schema) ? u.schema : 0); // data from a newer format keeps its number: this code does not understand it, so it must not claim to
  delete st.app; delete st.exportedAt; delete st.ledger; // the envelope a backup file is wrapped in is not part of the data
  for (const k of ['students', 'waitlist', 'activity', 'cleanerServices', 'expenseCategories']) if (!Array.isArray(st[k])) st[k] = base[k];
  for (const k of ['seatLog', 'calendarLogs', 'attendance', 'dayClose', 'queues', 'seatTags']) if (!st[k] || typeof st[k] !== 'object') st[k] = {};
  const plain = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  if (!plain(st.recon)) st.recon = { dismissed: {} }; else if (!plain(st.recon.dismissed)) st.recon = { ...st.recon, dismissed: {} };
  if (!st.settings.admins.length) st.settings.admins = ['Admin'];
  if (!st.settings.admins.includes(st.settings.actingAs)) st.settings.actingAs = st.settings.admins[0];
  return st;
}

/* ---------- live state ---------- */
export const S = emptyState();
/** blocked: set when the app must not write, because what is stored is newer than this code or could not be read: { kind, title, message, raw }. */
export const meta = { rev: 0, ready: false, dbOk: true, blocked: null };
const subs = new Set();
export const subscribe = (fn) => { subs.add(fn); return () => subs.delete(fn); };
/** Stop all writing. Whatever is stored stays exactly as it is; the screen explains why and offers a copy of the data. */
function block(kind, title, message, raw = null) {
  meta.blocked = { kind, title, message, raw }; meta.ready = false;
  subs.forEach((f) => f('blocked'));
}
const NEWER = (n) => ({ title: 'This device has newer data', message: `The data on this device was saved by a newer version of Saavli (data format ${n}; this version reads up to ${SCHEMA}). Reload to get the latest version. Nothing has been changed or lost.` });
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
/**
 * One storage write: the state and the journal entries that produced it go into a single transaction, so they can never
 * disagree after a crash. Journal entries live in the same object store as the state, under keys "j:0000000042".
 */
async function dbCommit(state, batch) {
  const d = await db();
  return new Promise((res, rej) => {
    const t = d.transaction('kv', 'readwrite'), kv = t.objectStore('kv');
    t.oncomplete = () => res(); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error);
    if (!batch.length) { kv.put(state, 'state'); return; }
    const newest = kv.openCursor(IDBKeyRange.bound(J_LO, J_HI), 'prev');
    newest.onsuccess = () => {
      const top = newest.result ? newest.result.value : null; // another tab may have added entries since we last looked
      ledger.alignTo(top ? { seq: top.seq, hash: top.hash } : { seq: 0, hash: GENESIS }, batch);
      for (const e of batch) kv.add(e, jkey(e.seq)); // add, never put: an entry is never overwritten
      kv.put(state, 'state');
    };
  });
}
async function dbPut(obj, batch = []) {
  try { await dbCommit(obj, batch); meta.dbOk = true; }
  catch { meta.dbOk = false; ledger.requeue(batch); try { localStorage.setItem(LS_KEY, JSON.stringify(obj)); } catch { /* storage full */ } }
}

/* ---------- change journal (see core/journal.js) ---------- */
const deviceId = () => { try { let d = localStorage.getItem('saavli.dev'); if (!d) { d = `d_${Math.random().toString(36).slice(2, 8)}`; localStorage.setItem('saavli.dev', d); } return d; } catch { return 'd_local'; } };
export const ledger = new Ledger({ dev: deviceId(), keep: 300 });
/** Entries from storage, newest first. Pass the seq of the oldest one you have as `before` to get the page after it. */
async function readRange({ before = Infinity, limit = 100 } = {}) {
  const d = await db();
  return new Promise((res, rej) => {
    const t = d.transaction('kv', 'readonly'), out = [];
    const cur = t.objectStore('kv').openCursor(IDBKeyRange.bound(J_LO, before === Infinity ? J_HI : jkey(Math.max(0, before - 1))), 'prev');
    cur.onsuccess = () => { const c = cur.result; if (c && out.length < limit) { out.push(c.value); c.continue(); } };
    t.oncomplete = () => res(out); t.onerror = () => rej(t.error);
  });
}
export async function readJournal(opts = {}) {
  if (ledger.pending.length) await saveNow();
  try { return await readRange(opts); } catch { return ledger.tail.filter((e) => e.seq < (opts.before ?? Infinity)).slice(-(opts.limit ?? 100)).reverse(); }
}
/**
 * How a seal (sequence number and the start of a fingerprint, from a receipt or a backup) relates to the history on this device:
 * 'match' (that change is in this history, exactly as sealed), 'differs' (a change with that number exists but is not the same),
 * 'ahead' (this history has not got that far yet) or 'gone' (older than what this device keeps).
 */
export async function matchSeal(seq, hex) {
  const head = ledger.head.seq;
  if (!(seq >= 1)) return { state: 'gone', head };
  if (seq > head) return { state: 'ahead', head };
  let e; try { [e] = await readJournal({ before: seq + 1, limit: 1 }); } catch { /* treated as gone */ }
  if (!e || e.seq !== seq) return { state: 'gone', head };
  return { state: e.hash.startsWith(String(hex).toLowerCase()) ? 'match' : 'differs', entry: e, head };
}
async function storedJournal() {
  try { const rows = await readRange({ limit: ledger.keep }); if (rows.length) return { head: { seq: rows[0].seq, hash: rows[0].hash }, tail: rows.reverse() }; } catch { /* no storage: the journal lives in memory this session */ }
  return { head: { seq: 0, hash: GENESIS }, tail: [] };
}
/** Stored entries, newest first, until stop(entry) says enough (that entry is included). */
async function readWhile(stop) {
  const d = await db();
  return new Promise((res, rej) => {
    const t = d.transaction('kv', 'readonly'), out = [];
    const cur = t.objectStore('kv').openCursor(IDBKeyRange.bound(J_LO, J_HI), 'prev');
    cur.onsuccess = () => { const c = cur.result; if (!c) return; out.push(c.value); if (!stop(c.value)) c.continue(); };
    t.oncomplete = () => res(out); t.onerror = () => rej(t.error);
  });
}
/** How much history is stored: { count, first, last }. */
export async function journalStats() {
  try {
    const d = await db();
    return await new Promise((res, rej) => {
      const t = d.transaction('kv', 'readonly'), kv = t.objectStore('kv'), range = IDBKeyRange.bound(J_LO, J_HI), out = { count: 0, first: null, last: null };
      kv.count(range).onsuccess = (e) => { out.count = e.target.result; };
      kv.openCursor(range, 'next').onsuccess = (e) => { if (e.target.result) out.first = e.target.result.value; };
      kv.openCursor(range, 'prev').onsuccess = (e) => { if (e.target.result) out.last = e.target.result.value; };
      t.oncomplete = () => res(out); t.onerror = () => rej(t.error);
    });
  } catch { return { count: ledger.tail.length, first: ledger.tail[0] || null, last: ledger.tail.at(-1) || null }; }
}
/**
 * Checks the stored history against itself (every entry's fingerprint and link, and the head the app remembers) and against
 * the current data (replaying the history backwards must land on the fingerprints it holds). depth 'recent' covers the time
 * since the newest checkpoint, 'all' covers everything that is stored.
 * Returns { ok: true | false | null, chain, deep, entries }; null means there was nothing to compare yet.
 */
export async function verifyHistory({ depth = 'recent' } = {}) {
  const stop = depth === 'all' ? () => false : (e) => !!e.st;
  for (let attempt = 0; attempt < 3; attempt++) {
    if (ledger.pending.length) await saveNow(); // best effort: when storage refuses, the entries stay in memory and are checked from there
    const at = ledger.head.seq;
    let rows = null; if (meta.dbOk && !ledger.pending.length) { try { rows = await readWhile(stop); } catch { /* checked from memory instead */ } }
    if (!rows) { rows = []; for (let i = ledger.tail.length - 1; i >= 0; i--) { rows.push(ledger.tail[i]); if (stop(ledger.tail[i])) break; } }
    if (ledger.head.seq !== at) continue; // something changed while reading: try again
    const entries = rows.slice().reverse();
    const chain = verifyChain(entries, { seal: { seq: ledger.head.seq, hash: ledger.head.hash } });
    if (!chain.ok) return { ok: false, chain, entries: entries.length };
    const deep = verifyDeep(entries, S, { depth });
    return { ok: deep.ok, chain, deep, entries: entries.length };
  }
  return { ok: null, why: 'The data kept changing while checking. Try again.' };
}

/**
 * Called once the data is loaded. Anything the upgrade to the current format changed is written as an entry, and a
 * checkpoint is added at the first start of each day (or when there is none yet) so that checking stays quick.
 */
function startHistory(raw) {
  ledger.rebase(raw || S); // the state as it was stored, before the upgrade
  const up = meta.upgraded, steps = up && up.relation === 'older' && up.kind === 'saavli' ? up.steps : [];
  ledger.record(S, 'migrate', { op: 'migrate', ...(steps.length ? { text: `Data upgraded from format ${up.schema} to ${SCHEMA}: ${steps.map((x) => x.note).join(' ')}` } : {}) });
  const lastCheck = lastCheckpoint();
  if (!lastCheck || (ledger.head.seq > lastCheck.seq && dstr(new Date(lastCheck.t)) !== todayStr())) ledger.checkpoint(S, ledger.head.seq === 0 ? { op: 'start', text: 'History started' } : {});
  if (ledger.pending.length) saveSoon();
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
// Writes run one after another, so journal entries reach storage in the order they were made. The entries and the state
// snapshot are taken at the same moment, which is what keeps the two consistent.
let writing = Promise.resolve();
const flush = () => (writing = writing.catch(() => {}).then(async () => {
  if (meta.blocked) return; // what is stored is newer than this code, or unreadable: never write over it
  const batch = ledger.takePending(), snap = clone(S);
  await dbPut(snap, batch);
  try { bc && bc.postMessage({ tabId, rev: meta.rev }); } catch { /* ignore */ }
}));
const saveSoon = debounce(flush, 250);
export const saveNow = () => flush();

/** The newest entry that carries a fingerprint of all the data (from the part of the history kept in memory). */
function lastCheckpoint() { for (let i = ledger.tail.length - 1; i >= 0; i--) if (ledger.tail[i].st) return ledger.tail[i]; return null; }

/** Call after changing S. The journal records what changed; a fault in it never stops the data from being saved. Returns the entry it wrote, or null. */
export function commit(reason = 'change', info) {
  meta.rev++;
  try { localStorage.setItem('saavli.theme', S.settings.theme || 'system'); } catch { /* ignore */ }
  let entry = null;
  try {
    entry = ledger.record(S, reason, info);
    // the first change of a new day (or after a very long run of changes) also gets a checkpoint, so checking never has to look back further than that
    if (entry && !entry.st) { const c = lastCheckpoint(); if (!c || dstr(new Date(c.t)) !== todayStr()) ledger.checkpoint(S, c ? {} : { text: 'Checkpoint' }); }
  } catch (e) { ledger.fault = String((e && e.message) || e); console.warn('journal:', ledger.fault); }
  if (entry && entry.kind !== 'undo' && entry.kind !== 'redo') { redoStack.length = 0; if (entry.kind === 'restore') undoStack.length = 0; } // a new change ends the redo chain; a replaced state ends undo
  saveSoon();
  subs.forEach((f) => f(reason));
  return entry; // the change itself, never a checkpoint that was added after it; null when nothing was recorded
}

/* ---------- undo and redo ----------
 * A change is undone by applying the inverse of its journal patch, so only what that change touched is reverted and anything
 * done since stays. If a later change touched the same values the undo is refused, never forced. The stacks live for the
 * session; older entries can be reviewed in the history. */
const undoStack = [], redoStack = []; // items: { entry, label }
const isCounter = (op) => op.p[0] === 'settings' && op.p[1] === 'receiptSeq'; // only ever goes up: an undone receipt keeps its number
const reversal = (entry) => invert(entry.ch.filter((o) => !isCounter(o)));
export const canUndo = () => undoStack.length > 0;
export const canRedo = () => redoStack.length > 0;
export const undoLabel = () => undoStack.at(-1)?.label || '';
export const redoLabel = () => redoStack.at(-1)?.label || '';
/** Opaque handle to the newest undoable change, so a toast can undo exactly the change it announced. */
export const undoHandle = () => undoStack.at(-1) || null;

/** Run a mutation. opts.undo makes the change undoable; opts.log writes an audit-trail entry. */
export function mutate(fn, opts = {}) {
  const out = fn(S);
  if (opts.log) logActivity(opts.log.type, opts.log.text, opts.log.ref, false);
  const entry = commit(opts.reason || 'change');
  if (opts.undo && entry?.ch) { undoStack.push({ entry, label: opts.undo === true ? 'change' : opts.undo }); if (undoStack.length > 50) undoStack.shift(); }
  return out;
}

/** Undo one change: the newest, or the one a handle names. Returns { ok, label } or { ok: false, reason: 'nothing' | 'conflict', label?, conflicts? }. */
export function undo(handle) {
  const i = handle ? undoStack.indexOf(handle) : undoStack.length - 1;
  if (i < 0) return { ok: false, reason: 'nothing' };
  const item = undoStack[i], res = applyPatch(S, reversal(item.entry));
  if (!res.ok) return { ok: false, reason: 'conflict', label: item.label, conflicts: res.conflicts };
  undoStack.splice(i, 1);
  logActivity('undo', `Undid: ${item.label}`, item.entry.ref ?? null, false);
  const entry = commit('undo', { of: item.entry.seq });
  if (entry?.ch) redoStack.push({ entry, label: item.label });
  return { ok: true, label: item.label };
}
export function redo() {
  const item = redoStack.at(-1);
  if (!item) return { ok: false, reason: 'nothing' };
  const res = applyPatch(S, invert(item.entry.ch));
  if (!res.ok) return { ok: false, reason: 'conflict', label: item.label, conflicts: res.conflicts };
  redoStack.pop();
  logActivity('undo', `Redid: ${item.label}`, item.entry.ref ?? null, false);
  const entry = commit('redo', { of: item.entry.of });
  if (entry?.ch) undoStack.push({ entry, label: item.label });
  return { ok: true, label: item.label };
}

export function logActivity(type, text, ref = null, doCommit = true) {
  S.activity.unshift({ id: uid('act'), t: new Date().toISOString(), by: S.settings.actingAs, type, text, ref });
  if (S.activity.length > 500) S.activity.length = 500;
  if (doCommit) commit('activity');
}

/* ---------- boot ---------- */
export async function loadStore() {
  const saved = await dbGet();
  let raw = null, next = null;
  if (saved && Array.isArray(saved.students)) {
    if (Number.isInteger(saved.schema) && saved.schema > SCHEMA) { const m = NEWER(saved.schema); block('newer', m.title, m.message, saved); return false; }
    // the upgraded copy is made before anything in memory changes, so a failure here leaves the stored data, and the app, untouched
    try { next = normalize(saved); } catch (e) { block('upgrade', 'Your data could not be opened', `Saavli could not upgrade the data on this device: ${String((e && e.message) || e)} Nothing has been changed. Download a copy of your data now.`, saved); return false; }
    meta.upgraded = inspect(saved, SCHEMA); // what the upgrade did, for the history
    raw = clone(saved); // exactly what storage held, kept to see what the upgrade to the current format changes
    Object.keys(S).forEach((k) => delete S[k]); Object.assign(S, next);
    meta.ready = true; meta.firstRun = false;
  } else { meta.firstRun = true; meta.ready = true; }
  const j = await storedJournal(); ledger.reset(j.head, j.tail);
  try { startHistory(raw); } catch (e) { ledger.fault = String((e && e.message) || e); console.warn('journal:', ledger.fault); }
  try { navigator.storage && navigator.storage.persist && navigator.storage.persist(); } catch { /* ignore */ }
  if (bc) bc.onmessage = async (e) => {
    if (!e.data || e.data.tabId === tabId) return;
    // another tab saved: take its data and its journal, and drop any entries of ours that never reached storage
    const [fresh, jr] = await Promise.all([dbGet(), storedJournal()]);
    if (!fresh || meta.blocked) return;
    if (Number.isInteger(fresh.schema) && fresh.schema > SCHEMA) { const m = NEWER(fresh.schema); block('newer', 'Saavli was updated in another window', m.message, fresh); return; }
    try { replaceState(fresh); } catch (e) { block('upgrade', 'Your data could not be opened', `Saavli could not read what the other window saved: ${String((e && e.message) || e)} Nothing has been changed. Download a copy of your data now.`, fresh); return; }
    ledger.reset(jr.head, jr.tail); ledger.rebase(S); undoStack.length = 0; redoStack.length = 0;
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
