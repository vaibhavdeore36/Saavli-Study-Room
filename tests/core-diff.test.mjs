import test from 'node:test';
import assert from 'node:assert/strict';
import { diff, applyPatch, invert, eq, copy, showPath } from '../js/core/diff.js';

// ---- seeded random states and edits -------------------------------------------------
const rng = (seed) => () => { seed = (seed + 0x6d2b79f5) >>> 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const pick = (r, a) => a[Math.floor(r() * a.length)];
let idn = 0;
const scalar = (r) => pick(r, [Math.floor(r() * 1000), 'v' + Math.floor(r() * 50), r() < 0.5, null, 'नमस्ते', 12.5]);
const obj = (r, depth) => {
  const o = {};
  for (const k of ['name', 'amount', 'flag', 'note', '#hash', '~tilde'].filter(() => r() < 0.6)) o[k] = scalar(r);
  if (depth > 0) {
    if (r() < 0.7) o.items = Array.from({ length: Math.floor(r() * 5) }, () => ({ id: 'i' + ++idn, ...obj(r, depth - 1) }));
    if (r() < 0.5) o.child = obj(r, depth - 1);
    if (r() < 0.5) o.tags = Array.from({ length: Math.floor(r() * 4) }, () => scalar(r));
    if (r() < 0.4) o.slots = Array.from({ length: Math.floor(r() * 3) }, () => ({ seat: Math.floor(r() * 47), start: 8, end: 12 }));
  }
  return o;
};
const state = (r) => ({ settings: obj(r, 1), students: Array.from({ length: 1 + Math.floor(r() * 6) }, () => ({ id: 'stu_' + ++idn, ...obj(r, 3) })), log: { '2026-12-01': obj(r, 2), '2026-12-02': obj(r, 1) } });

/** Walks to a random object somewhere inside the state and edits it. */
function mutate(r, root) {
  const objs = [];
  (function walk(n) { if (n && typeof n === 'object') { if (!Array.isArray(n)) objs.push(n); (Array.isArray(n) ? n : Object.values(n)).forEach(walk); } })(root);
  const o = pick(r, objs);
  const arrays = Object.keys(o).filter((k) => Array.isArray(o[k]));
  const ops = [
    () => { const k = pick(r, ['name', 'amount', 'flag', 'extra' + Math.floor(r() * 3)]); o[k] = scalar(r); },
    () => { const ks = Object.keys(o); if (ks.length) delete o[pick(r, ks)]; },
    () => { o.items = o.items || []; if (!o.items.length || o.items.every((x) => x && x.id)) o.items.splice(Math.floor(r() * (o.items.length + 1)), 0, { id: 'i' + ++idn, ...obj(r, 1) }); },
    () => { const a = o.items; if (a && a.length) a.splice(Math.floor(r() * a.length), 1); },
    () => { const a = o.items; if (a && a.length > 1) { const i = Math.floor(r() * a.length), j = Math.floor(r() * a.length); [a[i], a[j]] = [a[j], a[i]]; } },
    () => { if (arrays.length) { const a = o[pick(r, arrays)]; a.push(scalar(r)); } },
    () => { o.child = obj(r, 1); },
  ];
  pick(r, ops)();
}

test('diff of equal states is empty', () => {
  const r = rng(1); for (let i = 0; i < 50; i++) { const a = state(r); assert.deepEqual(diff(a, copy(a)), []); }
});

test('apply(diff(a,b), a) equals b, and the inverse brings a back (random states)', () => {
  const r = rng(7); let nonEmpty = 0;
  for (let i = 0; i < 400; i++) {
    const a = state(r), b = copy(a); for (let k = 0, n = 1 + Math.floor(r() * 4); k < n; k++) mutate(r, b);
    const patch = diff(a, b); if (patch.length) nonEmpty++;
    const wire = JSON.parse(JSON.stringify(patch)); // patches are stored as JSON
    const fwd = copy(a); assert.deepEqual(applyPatch(fwd, wire), { ok: true, conflicts: [] }, `case ${i}`); assert.ok(eq(fwd, b), `forward case ${i}`);
    const back = copy(b); assert.equal(applyPatch(back, invert(wire)).ok, true, `inverse case ${i}`); assert.ok(eq(back, a), `inverse case ${i}`);
    const fast = copy(a); applyPatch(fast, wire, { check: false }); assert.ok(eq(fast, b), `unchecked case ${i}`);
  }
  assert.ok(nonEmpty > 300, 'the random edits should usually change something');
});

test('patches are independent copies', () => {
  const a = { list: [{ id: 'x', n: 1 }] }, b = { list: [{ id: 'x', n: 1 }, { id: 'y', n: { deep: 1 } }] };
  const patch = diff(a, b); b.list[1].n.deep = 99;
  assert.equal(patch[0].a.n.deep, 1);
});

test('chained patches replay and unwind in order', () => {
  const r = rng(99); const states = [state(r)]; const patches = [];
  for (let i = 0; i < 40; i++) { const next = copy(states.at(-1)); for (let k = 0; k < 2; k++) mutate(r, next); patches.push(diff(states.at(-1), next)); states.push(next); }
  const fwd = copy(states[0]); patches.forEach((p, i) => { assert.equal(applyPatch(fwd, p).ok, true); assert.ok(eq(fwd, states[i + 1]), `forward ${i}`); });
  const back = copy(states.at(-1)); for (let i = patches.length - 1; i >= 0; i--) { assert.equal(applyPatch(back, invert(patches[i])).ok, true); assert.ok(eq(back, states[i]), `back ${i}`); }
});

test('id arrays keep their order and report adds and deletes with positions', () => {
  const a = { l: [{ id: 'a' }, { id: 'b' }, { id: 'c' }] }, b = { l: [{ id: 'a' }, { id: 'n' }, { id: 'c' }, { id: 'm' }] };
  const p = diff(a, b);
  assert.deepEqual(p.map((o) => [o.o, o.p.join('/'), o.at]), [['del', 'l/#b', 1], ['add', 'l/#n', 1], ['add', 'l/#m', 3]]);
  const t = copy(a); applyPatch(t, p); assert.deepEqual(t, b);
});

test('changing one element deep inside a list gives one small operation', () => {
  const a = { students: [{ id: 's1', payments: [{ id: 'p1', amount: 500, voided: false }] }, { id: 's2', payments: [] }] };
  const b = copy(a); b.students[0].payments[0].voided = true;
  assert.deepEqual(diff(a, b), [{ p: ['students', '#s1', 'payments', '#p1', 'voided'], o: 'set', a: true, b: false }]);
  assert.equal(showPath(diff(a, b)[0].p), 'students[s1].payments[p1].voided');
});

test('a reordered list is replaced as a whole', () => {
  const a = { l: [{ id: 'a' }, { id: 'b' }] }, b = { l: [{ id: 'b' }, { id: 'a' }] };
  const p = diff(a, b); assert.equal(p.length, 1); assert.deepEqual(p[0].p, ['l']);
  const t = copy(a); applyPatch(t, p); assert.deepEqual(t, b);
});

test('lists without ids are replaced as a whole', () => {
  const a = { slots: [{ seat: 1, start: 8, end: 12 }] }, b = { slots: [{ seat: 1, start: 8, end: 12 }, { seat: 2, start: 12, end: 16 }] };
  const p = diff(a, b); assert.equal(p.length, 1); assert.equal(p[0].o, 'set');
  const t = copy(a); applyPatch(t, p); assert.deepEqual(t, b);
});

test('keys that look like ids or escapes survive', () => {
  const a = { '#x': 1, '~y': { '#z': 2 } }, b = { '#x': 5, '~y': { '#z': 3, '~w': 1 } };
  const t = copy(a); assert.equal(applyPatch(t, diff(a, b)).ok, true); assert.deepEqual(t, b);
});

test('a conflicting change is refused and nothing is applied', () => {
  const a = { s: { id: 's1', n: 1, m: 1 } }, b = { s: { id: 's1', n: 2, m: 2 } }, patch = diff(a, b);
  const c = copy(a); c.s.n = 7; // somebody else changed n after the patch was recorded
  const before = copy(c); const res = applyPatch(c, patch);
  assert.equal(res.ok, false); assert.equal(res.conflicts.length, 1); assert.deepEqual(c, before, 'no partial application');
  assert.equal(applyPatch(c, patch, { check: false }).ok, true, 'forcing skips the check');
});

test('an older change can be undone while later, unrelated changes stay', () => {
  const s0 = { students: [{ id: 'a', fee: 500 }, { id: 'b', fee: 500 }] };
  const s1 = copy(s0); s1.students[0].fee = 600; const p1 = diff(s0, s1);
  const s2 = copy(s1); s2.students[1].fee = 700;
  const t = copy(s2); assert.equal(applyPatch(t, invert(p1)).ok, true);
  assert.deepEqual(t, { students: [{ id: 'a', fee: 500 }, { id: 'b', fee: 700 }] });
});

test('undoing an add after the element was edited or removed is a conflict', () => {
  const s0 = { l: [{ id: 'a', n: 1 }] }, s1 = { l: [{ id: 'a', n: 1 }, { id: 'b', n: 1 }] }, p = diff(s0, s1);
  const edited = copy(s1); edited.l[1].n = 2; assert.equal(applyPatch(edited, invert(p)).ok, false);
  const gone = copy(s0); assert.equal(applyPatch(gone, invert(p)).ok, false);
});

test('diff speed on a 650-student state with one payment added', () => {
  const r = rng(5); const big = { students: Array.from({ length: 650 }, (_, i) => ({ id: 'stu_' + i, name: 'Student ' + i, phone: '98' + (10000000 + i), slots: [{ seat: i % 47, start: 8, end: 12 }], payments: Array.from({ length: 8 }, (_, j) => ({ id: `pay_${i}_${j}`, date: '2026-11-0' + (1 + j), amount: 500, mode: 'UPI', months: ['2026-11'], note: '' })), notes: [], pinned: r() < 0.1 })), settings: { totalSeats: 47 } };
  const next = JSON.parse(JSON.stringify(big)); next.students[400].payments.push({ id: 'pay_new', date: '2026-12-19', amount: 500, mode: 'Cash', months: ['2026-12'], note: '' });
  const t0 = performance.now(); const p = diff(JSON.parse(JSON.stringify(big)), next); const ms = performance.now() - t0;
  assert.equal(p.length, 1); assert.ok(ms < 60, `${ms.toFixed(1)} ms (includes parsing the baseline copy)`);
});
