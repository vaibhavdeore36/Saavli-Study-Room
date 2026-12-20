// diff.js - structural diff, apply and invert for JSON-like state. This is what lets the journal record exactly what a
// change touched (before and after), and lets a change be undone or replayed without any per-operation code.
//
// A patch is a list of operations:   { p: path, o: 'set' | 'add' | 'del', a: after, b: before, at: index }
//   path segment  'name'   object key (keys starting with '#' or '~' get a '~' in front)
//                 '#<id>'  the element with that id inside an array whose elements all have unique string ids
// Arrays without ids (slots, fee plans, tags, months ...) are small and are replaced as a whole ('set').
// Order inside id-arrays is kept: every 'add' and 'del' carries the index it applies at, deletes first (high to low),
// then adds (low to high); inverting a patch reverses the list and swaps before and after.
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const liveKeys = (o) => Object.keys(o).filter((k) => o[k] !== undefined);
const isIdArray = (a) => Array.isArray(a) && a.length > 0 && a.every((x) => isObj(x) && typeof x.id === 'string' && x.id !== '') && new Set(a.map((x) => x.id)).size === a.length;
const enc = (k) => (/^[#~]/.test(k) ? `~${k}` : k);
const dec = (s) => (s[0] === '~' ? s.slice(1) : s);
export const copy = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
// Equal subtrees are skipped by comparing their JSON text, which is several times faster than walking them. Different text
// is not proof of a difference (key order), so those pairs still go through the full comparison.
const same = (x, y) => x === y || JSON.stringify(x) === JSON.stringify(y);

/** Deep equality with JSON semantics (undefined properties count as absent). */
export function eq(a, b) {
  if (a === b) return true;
  if (typeof a !== typeof b || a === null || b === null || typeof a !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) return a.length === b.length && a.every((x, i) => eq(x, b[i]));
  const ka = liveKeys(a), kb = liveKeys(b);
  return ka.length === kb.length && ka.every((k) => k in b && eq(a[k], b[k]));
}

/** Patch that turns `a` into `b`. Values stored in the patch are copies, so later edits of a or b cannot change it. */
export function diff(a, b, path = []) {
  if (a === b) return [];
  if (isObj(a) && isObj(b)) {
    const out = [];
    for (const k of new Set([...liveKeys(a), ...liveKeys(b)])) {
      const p = [...path, enc(k)], inA = a[k] !== undefined, inB = b[k] !== undefined;
      if (!inA) out.push({ p, o: 'add', a: copy(b[k]) });
      else if (!inB) out.push({ p, o: 'del', b: copy(a[k]) });
      else if (path.length === 1 && same(a[k], b[k])) continue; // a day in attendance or calendarLogs, say
      else out.push(...diff(a[k], b[k], p));
    }
    return out;
  }
  if (Array.isArray(a) && Array.isArray(b) && (!a.length || isIdArray(a)) && (!b.length || isIdArray(b))) {
    const inB = new Map(b.map((x, i) => [x.id, i])), inA = new Map(a.map((x, i) => [x.id, i]));
    const common = a.filter((x) => inB.has(x.id)).map((x) => x.id), sameOrder = b.filter((x) => inA.has(x.id)).map((x) => x.id);
    if (common.every((id, i) => id === sameOrder[i])) {
      const out = [];
      a.map((x, i) => [x, i]).filter(([x]) => !inB.has(x.id)).reverse().forEach(([x, i]) => out.push({ p: [...path, `#${x.id}`], o: 'del', b: copy(x), at: i }));
      b.forEach((x, i) => { if (!inA.has(x.id)) out.push({ p: [...path, `#${x.id}`], o: 'add', a: copy(x), at: i }); });
      for (const x of a) { const y = inB.has(x.id) ? b[inB.get(x.id)] : undefined; if (y !== undefined && !same(x, y)) out.push(...diff(x, y, [...path, `#${x.id}`])); }
      return out;
    }
  }
  return eq(a, b) ? [] : [{ p: path, o: 'set', a: copy(b), b: copy(a) }];
}

/** The patch that undoes `patch`. */
export const invert = (patch) => patch.map((op) => {
  if (op.o === 'add') return { p: op.p, o: 'del', b: op.a, ...(op.at !== undefined ? { at: op.at } : {}) };
  if (op.o === 'del') return { p: op.p, o: 'add', a: op.b, ...(op.at !== undefined ? { at: op.at } : {}) };
  return { p: op.p, o: 'set', a: op.b, b: op.a };
}).reverse();

function locate(root, path) {
  let node = root;
  for (let i = 0; i < path.length - 1; i++) {
    const s = path[i];
    if (s[0] === '#') { if (!Array.isArray(node)) return null; node = node.find((x) => x.id === s.slice(1)); }
    else { if (!isObj(node)) return null; node = node[dec(s)]; }
    if (node === undefined || node === null) return null;
  }
  return node;
}

/**
 * Applies a patch to `state` in place. With check (the default) every operation first verifies that the current value is
 * the one the patch expects, so an undo never overwrites a later change; nothing is applied when any operation conflicts.
 * Returns { ok, conflicts }. The operations of a patch made by diff() (or invert()) are independent of each other, which is
 * what lets the check pass look at the live state instead of a copy of it.
 */
export function applyPatch(state, patch, { check = true } = {}) {
  if (check) {
    const conflicts = [];
    for (const op of patch) { const c = step(state, op, true); if (c) conflicts.push(c); }
    if (conflicts.length) return { ok: false, conflicts };
  }
  for (const op of patch) step(state, op, false);
  return { ok: true, conflicts: [] };
}

/** One operation. dry: only check that it would apply, change nothing. Returns a conflict description or null. */
function step(root, op, dry) {
  if (!op.p.length) return { path: '', why: 'the whole state cannot be replaced in place' };
  const parent = locate(root, op.p), last = op.p[op.p.length - 1], where = op.p.join('/');
  if (parent === null) return { path: where, why: 'parent missing' };
  if (last[0] === '#') { // element of an id-array
    if (!Array.isArray(parent)) return { path: where, why: 'not a list' };
    const id = last.slice(1), i = parent.findIndex((x) => x.id === id);
    if (op.o === 'add') { if (i >= 0) return { path: where, why: 'already there' }; if (!dry) parent.splice(Math.min(op.at ?? parent.length, parent.length), 0, copy(op.a)); return null; }
    if (op.o === 'del') { if (i < 0) return { path: where, why: 'already gone' }; if (dry && !eq(parent[i], op.b)) return { path: where, why: 'changed since' }; if (!dry) parent.splice(i, 1); return null; }
    return { path: where, why: 'bad operation' };
  }
  if (!isObj(parent)) return { path: where, why: 'not an object' };
  const k = dec(last), has = parent[k] !== undefined;
  if (op.o === 'add') { if (has) return { path: where, why: 'already there' }; if (!dry) parent[k] = copy(op.a); return null; }
  if (op.o === 'del') { if (!has) return { path: where, why: 'already gone' }; if (dry && !eq(parent[k], op.b)) return { path: where, why: 'changed since' }; if (!dry) delete parent[k]; return null; }
  if (!has) return { path: where, why: 'missing' };
  if (dry && !eq(parent[k], op.b)) return { path: where, why: 'changed since' };
  if (!dry) parent[k] = copy(op.a);
  return null;
}

/** Human-readable path: ['students', '#stu_1', 'payments', '#pay_2', 'voided'] -> students[stu_1].payments[pay_2].voided */
export const showPath = (p) => p.map((s, i) => (s[0] === '#' ? `[${s.slice(1)}]` : `${i ? '.' : ''}${dec(s)}`)).join('');
