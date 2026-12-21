// Versioned upgrades: older data is brought up step by step, newer data is never touched, and a failed step changes nothing.
process.env.TZ = 'Asia/Kolkata';
import test from 'node:test';
import assert from 'node:assert/strict';
import { BASE_SCHEMA, MIGRATIONS, stepsFrom, inspect, upgrade, describeFormat } from '../js/core/migrations.js';
import { SCHEMA, normalize, emptyState } from '../js/store.js';
import { importAny } from '../js/migrate.js';

// A pretend history: format 13 is today's, 14 adds a student field, 15 renames a setting.
const STEPS = [
  { from: 13, to: 14, note: 'Every student gets a check-in token.', up(s) { for (const st of s.students) st.qr ||= `qr-${st.id}`; } },
  { from: 14, to: 15, note: 'The reminder wording setting is now called "signature".', up(s) { if ('waSignature' in s.settings) { s.settings.signature ??= s.settings.waSignature; delete s.settings.waSignature; } } },
];
const data13 = () => ({ ...emptyState(), schema: 13, students: [{ id: 'stu_a', name: 'Asha', status: 'ACTIVE', slots: [], payments: [] }, { id: 'stu_b', name: 'Bala', status: 'LEFT', slots: [], payments: [] }] });

test('the real list of steps is complete and in order, ending at the format the app uses', () => {
  assert.equal(BASE_SCHEMA, 13);
  assert.equal(MIGRATIONS.length, SCHEMA - BASE_SCHEMA, 'one step for every format after the first');
  MIGRATIONS.forEach((m, i) => { assert.equal(m.from, BASE_SCHEMA + i); assert.equal(m.to, m.from + 1); assert.ok(m.note && m.note.length > 15, 'a note the owner can read'); assert.equal(typeof m.up, 'function'); });
  assert.deepEqual(stepsFrom(SCHEMA, SCHEMA), []);
});

test('older data goes through every step in order, on a copy', () => {
  const o = data13(), r = upgrade(o, { current: 15, steps: STEPS });
  assert.deepEqual([r.from, r.to, r.state.schema], [13, 15, 15]);
  assert.deepEqual(r.applied.map((a) => `${a.from}>${a.to}`), ['13>14', '14>15']);
  assert.deepEqual(r.state.students.map((s) => s.qr), ['qr-stu_a', 'qr-stu_b']);
  assert.equal(r.state.settings.signature, 'Saavli Study Room (Kalyan W.)'); assert.equal('waSignature' in r.state.settings, false);
  assert.equal(o.schema, 13); assert.equal(o.students[0].qr, undefined); assert.ok('waSignature' in o.settings, 'the original object is left exactly as it was');
});

test('steps are safe to run twice: upgrading already-upgraded data changes nothing', () => {
  const once = upgrade(data13(), { current: 15, steps: STEPS }).state;
  const again = { ...JSON.parse(JSON.stringify(once)), schema: 13 }; // the other tab saved with an old stamp
  assert.deepEqual(upgrade(again, { current: 15, steps: STEPS }).state, once);
});

test('data at the current format, or without a number, is returned as it is', () => {
  const cur = { ...emptyState(), students: [] }; assert.equal(upgrade(cur, { current: SCHEMA }).state, cur, 'the very same object, no copy');
  const loose = { students: [] }; assert.equal(upgrade(loose, { current: 15, steps: STEPS }).state, loose);
  const newer = { schema: 99, students: [] }; assert.equal(upgrade(newer, { current: 15, steps: STEPS }).state, newer, 'newer data is never rewritten here');
});

test('a step that fails leaves the original untouched and says which step', () => {
  const bad = [{ from: 13, to: 14, note: 'Breaks.', up() { throw new Error('unexpected shape'); } }]; const o = data13();
  assert.throws(() => upgrade(o, { current: 14, steps: bad }), /Upgrading from data format 13 to 14 failed: unexpected shape/);
  assert.equal(o.schema, 13); assert.equal(o.students.length, 2);
});

test('a gap in the list of steps is reported, not skipped', () => {
  assert.throws(() => upgrade(data13(), { current: 15, steps: [STEPS[1]] }), /no upgrade step from data format 13 to 14/);
  assert.throws(() => upgrade(data13(), {}), /needs the current data format/);
});

test('inspect: what a file is, compared with this version', () => {
  const v3 = inspect({ students: [] }, 15, STEPS); assert.deepEqual([v3.kind, v3.schema], ['v3', null]);
  assert.equal(inspect({ schema: 12, students: [] }, 15, STEPS).kind, 'v3', 'numbers below the first Saavli format are treated like V3');
  assert.equal(inspect({ schema: '14' }, 15, STEPS).kind, 'v3');
  const old = inspect({ schema: 13 }, 15, STEPS); assert.deepEqual([old.kind, old.relation, old.steps.length], ['saavli', 'older', 2]); assert.deepEqual(old.notes, STEPS.map((s) => s.note));
  assert.equal(inspect({ schema: 15 }, 15, STEPS).relation, 'same');
  assert.deepEqual(inspect({ schema: 16 }, 15, STEPS), { kind: 'saavli', schema: 16, relation: 'newer', steps: [], notes: [] });
});

test('describeFormat says it in plain words', () => {
  assert.match(describeFormat(inspect({}, 15, STEPS), 15).text, /Saavli V3 backup.*converted/);
  assert.deepEqual(describeFormat(inspect({ schema: 13 }, 15, STEPS), 15), { tone: 'info', text: 'This backup uses an earlier data format (13). It will be upgraded to the current one (15): Every student gets a check-in token. The reminder wording setting is now called "signature".' });
  assert.equal(describeFormat(inspect({ schema: 15 }, 15, STEPS), 15), null);
  const newer = describeFormat(inspect({ schema: 16 }, 15, STEPS), 15); assert.equal(newer.tone, 'bad'); assert.match(newer.text, /newer version of Saavli \(data format 16; this version reads up to 15\)/);
});

test('normalize upgrades, then fills what is missing, and never claims a newer format', () => {
  const st = normalize(data13(), { current: 15, steps: STEPS });
  assert.equal(st.schema, 15); assert.equal(st.students[0].qr, 'qr-stu_a'); assert.equal(st.settings.signature, 'Saavli Study Room (Kalyan W.)');
  assert.deepEqual(st.waitlist, [], 'defaults are still filled');
  assert.equal(normalize({ schema: 99, students: [] }).schema, 99, 'data from a format this code does not understand keeps its own number');
  assert.equal(normalize({ students: [] }).schema, SCHEMA, 'unnumbered partial data counts as current');
});

test('backups: older formats open, newer ones are refused with a clear message', () => {
  const cur = JSON.parse(JSON.stringify({ ...emptyState(), schema: SCHEMA, app: 'saavli-pwa', exportedAt: '2026-12-21T00:00:00Z' }));
  const st = importAny(cur); assert.equal(st.schema, SCHEMA); assert.equal('app' in st, false, 'the backup envelope is not data');
  assert.throws(() => importAny({ ...cur, schema: SCHEMA + 1 }), new RegExp(`newer version of Saavli \\(data format ${SCHEMA + 1}; this version reads up to ${SCHEMA}\\)`));
  assert.throws(() => importAny({ hello: 1 }), /does not look like a Saavli backup/);
});
