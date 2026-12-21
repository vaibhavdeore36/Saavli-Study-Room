// migrations.js - versioned upgrades of the stored data.
//
// Every data format the app has stored has a number (`schema`). A change that only adds an optional field needs no step here,
// because normalize() fills in defaults. A change to what existing records look like gets a step that turns format N into N + 1,
// so data saved by any earlier version (a backup file, a safety snapshot, this device after an update) still opens.
//
// Rules for a step:   { from: N, to: N + 1, note: 'what it does, in plain words', up(state) }
//   - up() edits the private copy it is given, in place, and must be safe to run twice (fill what is missing, never redo work);
//   - note is shown to the owner in the restore preview and in the history, so it says what changes for them;
//   - add a unit test with a small data sample from format N before releasing the step.
// Data from a NEWER format is never opened or edited by older code: backups are refused with a clear message and the app stops
// writing (see store.js), because an older version cannot know what it would damage.
import { copy } from './diff.js';

/** The first format the app ever stored. Saavli V3 files carry no number and are converted first (migrate.js). */
export const BASE_SCHEMA = 13;
/** The steps, oldest first. Empty while the data format is still the base one. */
export const MIGRATIONS = [];

const isFormat = (n) => Number.isInteger(n) && n >= BASE_SCHEMA;

/** The steps that take format `from` up to `current`. Throws when the list has a gap, which would be a mistake in this file. */
export function stepsFrom(from, current, steps = MIGRATIONS) {
  const out = [];
  for (let v = from; v < current; v++) {
    const s = steps.find((x) => x.from === v);
    if (!s || s.to !== v + 1) throw new Error(`There is no upgrade step from data format ${v} to ${v + 1}.`);
    out.push(s);
  }
  return out;
}

/**
 * What a data object is, compared with the format this version of the app uses:
 * { kind: 'v3' | 'saavli', schema, relation: 'older' | 'same' | 'newer', steps, notes }.
 * 'v3' is anything without a Saavli format number; it is converted rather than upgraded.
 */
export function inspect(o, current, steps = MIGRATIONS) {
  const n = o && typeof o === 'object' ? o.schema : undefined;
  if (!isFormat(n)) return { kind: 'v3', schema: null, relation: 'older', steps: [], notes: [] };
  if (n > current) return { kind: 'saavli', schema: n, relation: 'newer', steps: [], notes: [] };
  const todo = stepsFrom(n, current, steps);
  return { kind: 'saavli', schema: n, relation: n === current ? 'same' : 'older', steps: todo, notes: todo.map((s) => s.note) };
}

/**
 * Brings data up to `current`. Works on a private copy, so a step that fails leaves the original untouched.
 * Data with no number, or already at (or beyond) `current`, is returned as it is (the very same object).
 * Returns { state, from, to, applied: [{ from, to, note }] }.
 */
export function upgrade(o, { current, steps = MIGRATIONS } = {}) {
  if (!Number.isInteger(current)) throw new Error('upgrade needs the current data format.');
  const from = isFormat(o && o.schema) ? o.schema : current;
  if (from >= current) return { state: o, from, to: from, applied: [] };
  const todo = stepsFrom(from, current, steps), state = copy(o), applied = [];
  for (const s of todo) {
    try { s.up(state); } catch (e) { throw new Error(`Upgrading from data format ${s.from} to ${s.to} failed: ${(e && e.message) || e}`); }
    state.schema = s.to; applied.push({ from: s.from, to: s.to, note: s.note });
  }
  return { state, from, to: current, applied };
}

/** What to tell the owner about a file, from inspect(): null when there is nothing to say, else { tone: 'info' | 'bad', text }. */
export function describeFormat(info, current) {
  if (info.kind === 'v3') return { tone: 'info', text: 'This is an older Saavli V3 backup. It will be converted: students, fees, calendar logs and the waitlist carry over.' };
  if (info.relation === 'newer') return { tone: 'bad', text: `This was saved by a newer version of Saavli (data format ${info.schema}; this version reads up to ${current}). Update the app, then open the file again.` };
  if (info.relation === 'older') return { tone: 'info', text: `This backup uses an earlier data format (${info.schema}). It will be upgraded to the current one (${current})${info.notes.length ? `: ${info.notes.join(' ')}` : '.'}` };
  return null;
}
