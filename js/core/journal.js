// journal.js - the change journal: an append-only, hash-chained record of every change to the hall's data.
//
// Each entry says who changed what and when, carries the exact patch (before and after values, see diff.js) and is
// sealed with SHA-256 over its own content plus the hash of the entry before it. Edit, remove or reorder any entry and
// every hash after it stops matching, so tampering shows up when the chain is verified. The latest hash (the "seal") can
// be printed on receipts and put in backups, which is what makes rewriting the whole chain detectable from outside.
// This is tamper-EVIDENT, not tamper-proof: someone with full access to the browser's storage can recompute a chain.
//
// The journal records by comparing the state with a baseline taken at the previous commit, so no operation has to know
// about it. This file is pure (no storage, no DOM); store.js persists entries in the same transaction as the state.
import { sha256 } from './sha256.js';
import { diff, applyPatch, invert, copy } from './diff.js';

export const GENESIS = '0'.repeat(64);
/** Parts of the state that are not journaled: the audit list is derived from the journal, attendance is daily bulk data. */
export const VOLATILE = ['activity', 'attendance'];
/** Commit reasons that replace the whole state. They are recorded as a checkpoint with state fingerprints, not a patch. */
export const WHOLESALE = new Set(['restore', 'demo', 'erase', 'snapshot']);
/** A patch bigger than this is recorded as a checkpoint too (a bulk import, say) so one entry never holds megabytes. */
export const LIMITS = { bulkOps: 3000, bulkBytes: 300_000 };

const TEXT = { restore: 'Restored from a backup file', demo: 'Loaded demo data', erase: 'Erased all students and fees', snapshot: 'Went back to a safety snapshot', undo: 'Undid a change', redo: 'Redid a change', bulk: 'Large change', migrate: 'Data upgraded to the latest format' };

/** The part of the state the journal tracks. */
export const view = (S) => { const v = {}; for (const k of Object.keys(S)) if (!VOLATILE.includes(k)) v[k] = S[k]; return v; };

const sortKeys = (_, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, v[k]])) : v);
/** JSON with object keys in sorted order, so a hash does not depend on how an object happened to be built. */
export const canon = (v) => JSON.stringify(v, sortKeys);
/** Fingerprint of the tracked state; independent of key order, so a state rebuilt by replaying patches hashes the same. */
export const stateHash = (v) => sha256(canon(v));
export const hashEntry = (e) => { const { hash, ...rest } = e; return sha256(e.prev + canon(rest)); };
/** Storage key of an entry; sorts in sequence order. */
/** The seal as people read and copy it: "#4821 · 9f3a1c07" (sequence number and the first characters of the fingerprint). */
export const sealLabel = (seal) => `#${seal.seq} · ${String(seal.hash || '').slice(0, 8)}`;
/**
 * Reads a seal back from text: "#4821 · 9f3a1c07", "4821 9f3a1c07", "Ledger #4821-9f3a1c07abcd" -> { seq, hex } or null.
 * Only spaces and punctuation may separate the two parts: hex digits that look like letters must never be taken as a separator.
 */
export function parseSeal(text) {
  const m = String(text || '').match(/(\d{1,10})[\s\u00b7\-:|,.]+([0-9a-f]{6,64})\b/i);
  return m ? { seq: Number(m[1]), hex: m[2].toLowerCase() } : null;
}
export const jkey = (seq) => `j:${String(seq).padStart(10, '0')}`;
export const J_LO = 'j:', J_HI = 'j:\uffff';

/* ---------- plain-language summary of a patch, for entries whose operation wrote no audit line of its own ---------- */
const words = (k) => String(k).replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
const VERB = { add: 'added', del: 'removed', set: 'changed' };
const SECTION = { expenses: 'expense', reminders: 'reminder', adminLogs: 'shift', servicesDone: 'cleaning log', cleanerPresent: 'cleaning log' };
const idOf = (seg) => (seg && seg[0] === '#' ? seg.slice(1) : null);
const OPSEC = { expenses: 'expense', reminders: 'reminder', adminLogs: 'shift', servicesDone: 'cleaning', cleanerPresent: 'cleaning' };
/** Best effort: { op, text } such as { op: 'reminder', text: 'Reminder added on 2026-12-19' } or "Updated Asha Kulkarni (slots, seat history)". */
export function describe(ch, S = {}) {
  if (!ch || !ch.length) return { op: '', text: '' };
  const main = ch.find((o) => o.p[0] !== 'seatLog' && !(o.p[0] === 'settings' && o.p[1] === 'receiptSeq')) || ch[0];
  const [top, a, b] = main.p, name = (list, id, fallback) => (list || []).find((x) => x.id === id)?.name || fallback?.name || '';
  let text, op = 'edit';
  if (top === 'students') {
    const id = idOf(a), n = name(S.students, id, main.a || main.b) || 'a student';
    if (main.p.length === 2) { text = main.o === 'add' ? `Added ${n}` : main.o === 'del' ? `Deleted ${n}` : `Updated ${n}`; op = main.o === 'add' ? 'admit' : main.o === 'del' ? 'delete' : 'edit'; }
    else {
      const fields = [...new Set(ch.filter((o) => o.p[0] === 'students' && idOf(o.p[1]) === id && o.p[2]).map((o) => words(o.p[2])))];
      text = `Updated ${n} (${fields.slice(0, 3).join(', ')}${fields.length > 3 ? ', …' : ''})`;
    }
  } else if (top === 'waitlist') { op = 'wait'; text = `Waitlist: ${name(S.waitlist, idOf(a), main.a || main.b) || 'an entry'} ${VERB[main.o]}`; }
  else if (top === 'calendarLogs') { op = OPSEC[b] || 'daylog'; text = `${SECTION[b] ? SECTION[b][0].toUpperCase() + SECTION[b].slice(1) : 'Daily log'} ${b ? VERB[main.o] : 'started'} on ${a}`; }
  else if (top === 'dayClose') { op = 'close'; text = `Day closed ${a}`; }
  else if (top === 'seatTags') { op = 'seat'; text = `Tags of seat #${a} ${VERB[main.o]}`; }
  else if (top === 'expenseCategories') { op = 'settings'; text = 'Expense categories edited'; }
  else if (top === 'cleanerServices') { op = 'settings'; text = 'Cleaner services edited'; }
  else if (top === 'settings') { op = 'settings'; text = `Settings changed: ${[...new Set(ch.filter((o) => o.p[0] === 'settings').map((o) => words(o.p[1])))].slice(0, 4).join(', ')}`; }
  else text = `${words(top)} ${VERB[main.o]}`;
  const more = new Set(ch.map((o) => (o.p[0] === 'seatLog' || (o.p[0] === 'settings' && o.p[1] === 'receiptSeq') ? '' : `${o.p[0]}/${o.p[1] || ''}`))).size - 1;
  return { op, text: more > 0 && top !== 'settings' ? `${text} (+${more} more)` : text };
}

/**
 * Checks that entries (oldest first) form an unbroken chain of untouched entries.
 * anchor: { seq, hash } of the entry just before the first one, when it is known (after compaction it is in the compact entry).
 * seal: { seq, hash } remembered elsewhere (a receipt, a backup); the chain must contain exactly that entry.
 */
export function verifyChain(entries, { anchor = null, seal = null } = {}) {
  let prev = anchor ? anchor.hash : null, seq = anchor ? anchor.seq : null;
  const bad = (e, why) => ({ ok: false, seq: e.seq, why, count: entries.length });
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    if (i === 0 && !anchor && e.seq === 1 && e.prev !== GENESIS) return bad(e, 'the first entry does not start the chain');
    if (seq !== null && e.seq !== seq + 1) return bad(e, e.seq > seq + 1 ? 'entries are missing here' : 'entries are out of order');
    if (prev !== null && e.prev !== prev) return bad(e, 'this entry does not follow the one before it');
    if (hashEntry(e) !== e.hash) return bad(e, 'this entry was changed after it was written');
    prev = e.hash; seq = e.seq;
  }
  if (seal) {
    const at = entries.find((e) => e.seq === seal.seq);
    if (!at) return { ok: false, seq: seal.seq, why: seal.seq > (seq ?? 0) ? 'the history is shorter than the seal says (entries were cut off the end)' : 'the sealed entry is not in the history', count: entries.length };
    if (at.hash !== seal.hash) return { ok: false, seq: seal.seq, why: 'the sealed entry is different from the one that was sealed', count: entries.length };
  }
  return { ok: true, count: entries.length, first: entries[0]?.seq ?? null, last: seq, head: prev };
}

/**
 * Replays the history backwards from the current data and checks it against the fingerprints stored in the history.
 * entries: oldest first (at least back to the newest checkpoint). state: the current data.
 * Going back from the newest entry, every patch is undone (each value must be exactly what the patch says it became) and
 * at every checkpoint the rebuilt state must hash to the stored fingerprint. A mismatch means data was changed outside the
 * app, or that history was altered. depth 'recent' stops at the first checkpoint, 'all' goes back to where history starts.
 * Returns { ok, checked, from } or { ok: false, seq, why, conflicts? }.
 */
export function verifyDeep(entries, state, { depth = 'recent' } = {}) {
  const v = copy(view(state)); let checked = 0, from = null;
  for (let i = entries.length - 1; i >= 0; i--) {
    const e = entries[i];
    if (e.st) { // the state after this entry must be the fingerprinted one
      if (stateHash(v) !== e.st) return { ok: false, seq: e.seq, at: e.t, why: 'the data does not match the fingerprint stored in the history: something was changed outside the app, or the history was altered', checked };
      from = e; checked++;
      if (e.kind === 'restore' || depth === 'recent') break; // a replaced state cannot be replayed further back
    }
    if (e.ch) {
      const r = applyPatch(v, invert(e.ch));
      if (!r.ok) return { ok: false, seq: e.seq, at: e.t, why: 'a value this entry set was changed outside the app afterwards', conflicts: r.conflicts.slice(0, 5), checked };
    }
  }
  return from ? { ok: true, checked, from: { seq: from.seq, t: from.t, kind: from.kind } } : { ok: null, checked, why: 'the history has no checkpoint yet, so the data cannot be compared with it' };
}

const stats = (S) => ({ students: S.students?.length || 0, payments: (S.students || []).reduce((n, s) => n + (s.payments?.length || 0), 0) });

export class Ledger {
  constructor({ dev = 'dev', now = () => new Date().toISOString(), keep = 1000, maxPending = 2000 } = {}) {
    Object.assign(this, { dev, now, keep, maxPending });
    this.head = { seq: 0, hash: GENESIS };
    this.base = null;          // JSON of view(S) as of the last commit or load
    this.seen = new Set();     // ids of audit-log lines already accounted for
    this.pending = [];         // entries not yet written to storage
    this.tail = [];            // newest entries, kept for the history screen and for undo
    this.fault = null;
  }

  /** Start (or restart) tracking from this state without recording anything. */
  rebase(S) { this.base = JSON.stringify(view(S)); this.seen = new Set((S.activity || []).map((a) => a.id)); }
  /** Adopt what storage holds (on load, or when another tab wrote): its head and newest entries. Unwritten entries are dropped. */
  reset(head, tail = []) { this.head = { seq: head.seq, hash: head.hash }; this.tail = tail.slice(-this.keep); this.pending = []; }
  /** Short fingerprint of the whole history so far; print it on a receipt and the history behind it can be checked later. */
  seal() { return { seq: this.head.seq, hash: this.head.hash, short: this.head.hash.slice(0, 8) }; }

  /**
   * Called after every commit. Returns the entry that was written to the chain, or null when nothing worth recording changed.
   * info: optional { text, op, ref, of } to override what the entry says (undo uses it).
   */
  record(S, reason = 'change', info = {}) {
    if (this.base === null) { this.rebase(S); return null; }
    const v = view(S), now = JSON.stringify(v), wholesale = WHOLESALE.has(reason);
    let fresh = [];
    if (wholesale) this.seen = new Set((S.activity || []).map((a) => a.id)); // the audit list was swapped, nothing in it is news
    else { fresh = (S.activity || []).filter((a) => !this.seen.has(a.id)); fresh.forEach((a) => this.seen.add(a.id)); }
    let ch = null, bulk = false;
    if (!wholesale && now !== this.base) {
      ch = diff(JSON.parse(this.base), v);
      if (ch.length > LIMITS.bulkOps || (ch.length > 100 && JSON.stringify(ch).length > LIMITS.bulkBytes)) { ch = null; bulk = true; }
    }
    if (!wholesale && !bulk && !ch?.length && !fresh.length) { this.base = now; return null; }

    const e = { seq: 0, t: this.now(), by: S.settings?.actingAs || '', dev: this.dev };
    const checkpoint = wholesale || bulk;
    e.kind = checkpoint ? 'restore' : reason === 'undo' ? 'undo' : reason === 'redo' ? 'redo' : ch?.length ? 'change' : 'note';
    const guess = describe(ch, S);
    e.op = info.op || fresh[0]?.type || (checkpoint ? reason : guess.op) || reason;
    e.text = info.text || fresh[0]?.text || TEXT[bulk ? 'bulk' : reason] || guess.text || 'Data changed';
    if (fresh.length > 1) e.text += ` (+${fresh.length - 1} more)`;
    const ref = info.ref ?? fresh[0]?.ref; if (ref !== undefined && ref !== null) e.ref = ref;
    if (fresh[0]) e.act = fresh[0].id;
    if (info.of) e.of = info.of;
    if (checkpoint) { e.stats = stats(S); e.bh = stateHash(JSON.parse(this.base)); e.st = stateHash(v); }
    else if (ch?.length) e.ch = ch;
    this.base = now;
    return this.push(e);
  }

  /** Links an entry onto the chain and queues it for storage. */
  push(e) {
    e.seq = this.head.seq + 1; e.prev = this.head.hash; e.hash = hashEntry(e);
    this.head = { seq: e.seq, hash: e.hash };
    this.pending.push(e); this.tail.push(e); if (this.tail.length > this.keep) this.tail.shift();
    return e;
  }

  /**
   * Records a fingerprint of the whole tracked state. Verification anchors on the newest checkpoint, so checking recent
   * history never has to start from the beginning. Anything not yet recorded is written first, so the fingerprint is exact.
   */
  checkpoint(S, { op = 'checkpoint', text = 'Daily checkpoint' } = {}) {
    if (this.base === null) this.rebase(S);
    this.record(S, 'change');
    return this.push({ seq: 0, t: this.now(), by: S.settings?.actingAs || '', dev: this.dev, kind: 'checkpoint', op, text, stats: stats(S), st: stateHash(view(S)) });
  }

  takePending() { const b = this.pending; this.pending = []; return b; }
  /** A write failed: put the entries back in front so they are written next time. */
  requeue(batch) { this.pending = [...batch, ...this.pending].slice(-this.maxPending); }
  /**
   * Called inside the storage transaction with the newest entry that is really stored. If another tab wrote entries in the
   * meantime, this batch (and anything queued behind it) is linked onto them instead; entries are updated in place.
   */
  alignTo(stored, batch) {
    const first = batch[0];
    if (!first || (first.seq === stored.seq + 1 && first.prev === stored.hash)) return false;
    let h = stored;
    for (const e of [...batch, ...this.pending]) { e.seq = h.seq + 1; e.prev = h.hash; e.hash = hashEntry(e); h = { seq: e.seq, hash: e.hash }; }
    this.head = h; return true;
  }
}
