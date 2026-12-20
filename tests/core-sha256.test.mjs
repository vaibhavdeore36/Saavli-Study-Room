import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { sha256 } from '../js/core/sha256.js';

const ref = (s) => createHash('sha256').update(s, 'utf8').digest('hex');

test('sha256: standard test vectors', () => {
  assert.equal(sha256(''), 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  assert.equal(sha256('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  assert.equal(sha256('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq'), '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1');
  assert.equal(sha256('a'.repeat(1000000)), 'cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0');
});

test('sha256: padding boundaries match node:crypto', () => {
  for (let n = 0; n <= 200; n++) { const s = 'x'.repeat(n); assert.equal(sha256(s), ref(s), `length ${n}`); }
});

test('sha256: unicode text is hashed as UTF-8', () => {
  for (const s of ['नमस्ते', 'सावली अभ्यासिका', '😀 receipt ₹1,500', 'é', 'a\u0000b', '\n\t ']) assert.equal(sha256(s), ref(s), s);
});

test('sha256: random strings match node:crypto', () => {
  let x = 12345; const rnd = () => ((x = (x * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  for (let i = 0; i < 300; i++) {
    let s = ''; const n = Math.floor(rnd() * 400);
    for (let j = 0; j < n; j++) s += String.fromCodePoint(rnd() < 0.8 ? 32 + Math.floor(rnd() * 95) : 0x900 + Math.floor(rnd() * 100));
    assert.equal(sha256(s), ref(s));
  }
});

test('sha256: fast enough for a 1 MB state', () => {
  const s = JSON.stringify({ a: 'y'.repeat(1_000_000) }); const t0 = performance.now(); sha256(s); const ms = performance.now() - t0;
  assert.ok(ms < 400, `${ms.toFixed(0)} ms for 1 MB`);
});
