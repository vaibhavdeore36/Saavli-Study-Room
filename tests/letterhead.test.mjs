// What may be kept as the hall's receipt letterhead, and what happens to a damaged or hand-edited backup that says otherwise.
process.env.TZ = 'Asia/Kolkata';
import test from 'node:test';
import assert from 'node:assert/strict';
import { LIMITS, addressLine, cleanLogo, cleanLetterhead } from '../js/lib/letterhead.js';
import { normalize, emptyState } from '../js/store.js';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const PREFIX = 'data:image/png;base64,';

test('good values pass through unchanged, and cleaning twice changes nothing', () => {
  const good = { hallPhone: '98200 12345', hallAddress: 'Shop 4, Station Road, Kalyan (W) 421301', receiptNote: 'Fees once paid are not refundable.', hallLogo: PNG };
  assert.deepEqual(cleanLetterhead(good), good);
  const messy = { hallPhone: '  98200   12345 \n', hallAddress: 'Shop 4,\n\n Station Road,,\n', receiptNote: ' one\ttwo \n three ', hallLogo: PNG };
  const once = cleanLetterhead(messy);
  assert.deepEqual(cleanLetterhead(once), once, 'idempotent');
});

test('spaces and line breaks are tidied: phone and note become one line, address lines are joined with commas', () => {
  const c = cleanLetterhead({ hallPhone: '  98200   12345 \n', hallAddress: 'Shop 4,\n\n Station Road,,\nKalyan (W)\n', receiptNote: ' Fees once\n paid are   not refundable. ' });
  assert.equal(c.hallPhone, '98200 12345');
  assert.equal(c.hallAddress, 'Shop 4, Station Road, Kalyan (W)');
  assert.equal(c.receiptNote, 'Fees once paid are not refundable.');
  assert.equal(addressLine(''), '');
  assert.equal(addressLine('\n\n ,\n'), '', 'only breaks and commas is no address');
});

test('text longer than the limit is cut at the limit', () => {
  const c = cleanLetterhead({ hallPhone: '9'.repeat(500), hallAddress: 'a'.repeat(500), receiptNote: 'n'.repeat(500) });
  assert.equal(c.hallPhone.length, LIMITS.phone);
  assert.equal(c.hallAddress.length, LIMITS.address);
  assert.equal(c.receiptNote.length, LIMITS.note);
});

test('anything that is not text becomes empty, and a number is kept as text', () => {
  const c = cleanLetterhead({ hallPhone: 9820012345, hallAddress: { a: 1 }, receiptNote: ['x', 'y'], hallLogo: 42 });
  assert.deepEqual(c, { hallPhone: '9820012345', hallAddress: '', receiptNote: '', hallLogo: '' });
  assert.deepEqual(cleanLetterhead({ hallPhone: NaN, hallAddress: null, receiptNote: undefined }), { hallPhone: '', hallAddress: '', receiptNote: '', hallLogo: '' });
  assert.deepEqual(cleanLetterhead(), { hallPhone: '', hallAddress: '', receiptNote: '', hallLogo: '' }, 'no settings at all');
});

test('a logo is a small raster picture kept as a data address, and nothing else', () => {
  for (const kind of ['png', 'jpeg', 'webp', 'gif']) assert.equal(cleanLogo(`data:image/${kind};base64,QUJD`), `data:image/${kind};base64,QUJD`, kind);
  assert.equal(cleanLogo(PNG), PNG);
  assert.equal(cleanLogo(''), '', 'no logo stays no logo');
  const refused = ['https://example.com/logo.png', 'http://example.com/logo.png', 'javascript:alert(1)', 'data:text/html;base64,PGI+eDwvYj4=', 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=',
    'data:image/svg+xml,<svg onload="x"/>', 'data:image/png,not-base64', 'data:image/png;base64,', 'data:image/png;base64,AB CD', 'data:image/png;base64,AB"onerror="x', 'blob:https://x/1', '/logo.png', null, undefined, 7, {}];
  for (const v of refused) assert.equal(cleanLogo(v), '', String(v).slice(0, 40));
});

test('a logo exactly at the size limit is kept, one character over is not', () => {
  const at = PREFIX + 'A'.repeat(LIMITS.logo - PREFIX.length);
  assert.equal(at.length, LIMITS.logo);
  assert.equal(cleanLogo(at), at);
  assert.equal(cleanLogo(at + 'A'), '');
});

test('loading data cleans the letterhead: a damaged or hand-edited backup keeps no bad logo and no oversize text', () => {
  const s = emptyState();
  const hostile = { ...s, settings: { ...s.settings, hallLogo: 'https://evil.example/x.png', hallPhone: 'p'.repeat(5000), hallAddress: 'line one\nline two\n' + 'x'.repeat(5000), receiptNote: { not: 'text' } } };
  const n = normalize(hostile);
  assert.equal(n.settings.hallLogo, '');
  assert.equal(n.settings.hallPhone.length, LIMITS.phone);
  assert.ok(n.settings.hallAddress.startsWith('line one, line two, xxx') && n.settings.hallAddress.length === LIMITS.address);
  assert.equal(n.settings.receiptNote, '');
  const big = normalize({ ...s, settings: { ...s.settings, hallLogo: PREFIX + 'A'.repeat(2_000_000) } });
  assert.equal(big.settings.hallLogo, '', 'a huge logo is dropped, so it cannot slow every save');
});

test('loading ordinary data leaves a good letterhead exactly as it was, and older data without the fields gets empty ones', () => {
  const s = emptyState(), good = { hallPhone: '98200 12345', hallAddress: 'Shop 4, Station Road', receiptNote: 'Thank you.', hallLogo: PNG };
  const n = normalize({ ...s, settings: { ...s.settings, ...good } });
  for (const [k, v] of Object.entries(good)) assert.equal(n.settings[k], v, k);
  const old = { ...s, settings: { ...s.settings } };
  for (const k of Object.keys(good)) delete old.settings[k];
  const m = normalize(old);
  assert.deepEqual([m.settings.hallPhone, m.settings.hallAddress, m.settings.receiptNote, m.settings.hallLogo], ['', '', '', '']);
});
