// The registry: features plug into Today and the search palette, in a fixed order, and a faulty one never breaks the screen.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRegistry, POINTS, registry } from '../js/core/registry.js';

const item = (title, extra = {}) => ({ tone: 'warn', icon: 'clock', title, text: 'Something to look at.', act: 'openDues', btn: 'Open', ...extra });
const cmd = (label, extra = {}) => ({ label, icon: 'search', run: () => {}, ...extra });
const make = () => { const logged = []; const r = createRegistry({ log: (m) => logged.push(m) }); return { r, logged }; };

test('contributions come back in order, then by id, and each item says where it came from', () => {
  const { r } = make();
  r.register('attention', { id: 'zeta', order: 50, provide: () => [item('Z')] });
  r.register('attention', { id: 'alpha', provide: () => [item('A1'), item('A2')] });          // default order 100
  r.register('attention', { id: 'beta', provide: () => [item('B')] });                         // same order as alpha: id decides
  r.register('attention', { id: 'first', order: -1, provide: () => [item('F')] });
  assert.deepEqual(r.collect('attention').map((i) => `${i.from}:${i.title}`), ['first:F', 'zeta:Z', 'alpha:A1', 'alpha:A2', 'beta:B']);
  assert.deepEqual(r.list('attention').map((c) => c.id), ['first', 'zeta', 'alpha', 'beta']);
});

test('registering an id again replaces it; the returned function removes it', () => {
  const { r } = make();
  r.register('commands', { id: 'a', provide: () => [cmd('Old')] });
  const off = r.register('commands', { id: 'a', provide: () => [cmd('New')] });
  assert.deepEqual(r.collect('commands').map((i) => i.label), ['New']);
  assert.equal(r.has('commands', 'a'), true); off(); assert.equal(r.has('commands', 'a'), false); assert.deepEqual(r.collect('commands'), []);
  r.register('commands', { id: 'b', provide: () => [cmd('B')] }); assert.equal(r.unregister('commands', 'b'), true); assert.equal(r.unregister('commands', 'b'), false);
});

test('mistakes in registering are thrown at once, where the developer sees them', () => {
  const { r } = make();
  assert.throws(() => r.register('nowhere', { id: 'x', provide: () => [] }), /Unknown extension point "nowhere"/);
  assert.throws(() => r.register('attention', { provide: () => [] }), /needs an id/);
  assert.throws(() => r.register('attention', { id: 'x' }), /must give provide/);
  assert.throws(() => r.register('attention', { id: 'x', provide: () => [], order: 'late' }), /order must be a number/);
  assert.throws(() => r.register('attention', { id: 'x', provide: () => [], enabled: true }), /enabled must be a function/);
  assert.throws(() => r.collect('nowhere'));
});

test('a contribution that throws is skipped and noted once; the others still show', () => {
  const { r, logged } = make();
  r.register('attention', { id: 'good', provide: () => [item('Fine')] });
  r.register('attention', { id: 'broken', order: 1, provide: () => { throw new Error('boom'); } });
  assert.deepEqual(r.collect('attention').map((i) => i.title), ['Fine']);
  assert.deepEqual(r.collect('attention').map((i) => i.title), ['Fine']);
  assert.equal(r.faults.length, 2); assert.match(r.faults[0].message, /failed: boom/); assert.equal(r.faults[0].id, 'broken');
  assert.equal(logged.length, 1, 'the same problem is logged once, not on every repaint');
});

test('malformed items are dropped one by one, with the reason', () => {
  const { r } = make();
  r.register('attention', { id: 'mixed', provide: () => [item('Keep'), { ...item('No button'), btn: '' }, { ...item('Odd tone'), tone: 'purple' }, null, 'text', item('Keep too')] });
  assert.deepEqual(r.collect('attention').map((i) => i.title), ['Keep', 'Keep too']);
  assert.deepEqual(r.faults.map((f) => f.message), ['item 2 dropped: btn (the button label) is missing', 'item 3 dropped: tone must be bad, warn, info or ok', 'item 4 dropped: not an object', 'item 5 dropped: not an object']);
  r.register('commands', { id: 'c', provide: () => [cmd('Good'), { label: 'No icon', run() {} }, { label: 'Not callable', icon: 'x', run: 'go' }, cmd('Bad words', { words: 3 })] });
  assert.deepEqual(r.collect('commands').map((i) => i.label), ['Good']);
});

test('provide() must return a list or nothing; nothing is fine', () => {
  const { r } = make();
  r.register('attention', { id: 'quiet', provide: () => null }); r.register('attention', { id: 'quiet2', provide: () => undefined }); r.register('attention', { id: 'wrong', provide: () => item('x') });
  assert.deepEqual(r.collect('attention'), []);
  assert.deepEqual(r.faults.map((f) => f.message), ['provide() must return a list']);
});

test('enabled() switches a contribution off; a failing enabled() counts as off', () => {
  const { r } = make(); let on = true;
  r.register('commands', { id: 'switch', enabled: () => on, provide: () => [cmd('Maybe')] });
  r.register('commands', { id: 'faulty', enabled: () => { throw new Error('no settings yet'); }, provide: () => [cmd('Never')] });
  assert.deepEqual(r.collect('commands').map((i) => i.label), ['Maybe']);
  on = false; assert.deepEqual(r.collect('commands'), []);
  assert.match(r.faults.at(-1).message, /enabled\(\) failed: no settings yet/);
});

test('the context reaches provide(), and the items it returns are copied, not shared', () => {
  const { r } = make(); const mine = item('Mine'); let seen;
  r.register('attention', { id: 'ctx', provide: (ctx) => { seen = ctx; return [mine]; } });
  const [got] = r.collect('attention', { today: '2026-12-21', hour: 9 });
  assert.deepEqual(seen, { today: '2026-12-21', hour: 9 });
  assert.equal(got.from, 'ctx'); assert.equal('from' in mine, false, 'the module\'s own object is left alone'); got.title = 'changed'; assert.equal(mine.title, 'Mine');
});

test('every extension point documents itself, and the app-wide registry starts empty', () => {
  for (const [name, p] of Object.entries(POINTS)) { assert.equal(typeof p.about, 'string', name); assert.ok(p.about.length > 20, name); assert.equal(typeof p.check, 'function', name); }
  assert.deepEqual(Object.keys(POINTS).sort(), ['attention', 'commands']);
  for (const k of Object.keys(POINTS)) assert.deepEqual(registry.list(k), [], `${k}: modules register when their screens load, not at import`);
});
