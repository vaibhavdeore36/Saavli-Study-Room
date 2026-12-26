// The amount in words on a receipt: Indian numbering (thousand, lakh, crore), checked against known cases and by reading the words back into a number.
import test from 'node:test';
import assert from 'node:assert/strict';
import { inWords, rupeesInWords, WORDS_MAX } from '../js/lib/words.js';

test('known amounts, the way a receipt writes them', () => {
  const cases = [[0, 'Zero'], [1, 'One'], [10, 'Ten'], [13, 'Thirteen'], [19, 'Nineteen'], [20, 'Twenty'], [21, 'Twenty-One'], [45, 'Forty-Five'], [99, 'Ninety-Nine'], [100, 'One Hundred'], [101, 'One Hundred One'],
    [110, 'One Hundred Ten'], [999, 'Nine Hundred Ninety-Nine'], [1000, 'One Thousand'], [1200, 'One Thousand Two Hundred'], [1250, 'One Thousand Two Hundred Fifty'], [9999, 'Nine Thousand Nine Hundred Ninety-Nine'],
    [10000, 'Ten Thousand'], [12345, 'Twelve Thousand Three Hundred Forty-Five'], [99999, 'Ninety-Nine Thousand Nine Hundred Ninety-Nine'], [100000, 'One Lakh'], [150000, 'One Lakh Fifty Thousand'],
    [100001, 'One Lakh One'], [1234567, 'Twelve Lakh Thirty-Four Thousand Five Hundred Sixty-Seven'], [10000000, 'One Crore'], [12345678, 'One Crore Twenty-Three Lakh Forty-Five Thousand Six Hundred Seventy-Eight'],
    [100000000, 'Ten Crore'], [WORDS_MAX, 'Nine Hundred Ninety-Nine Crore Ninety-Nine Lakh Ninety-Nine Thousand Nine Hundred Ninety-Nine']];
  for (const [n, w] of cases) assert.equal(inWords(n), w, `${n}`);
});

test('the receipt line says Rupees ... Only, and nothing when there is nothing sensible to say', () => {
  assert.equal(rupeesInWords(1200), 'Rupees One Thousand Two Hundred Only');
  assert.equal(rupeesInWords(150000), 'Rupees One Lakh Fifty Thousand Only');
  assert.equal(rupeesInWords(1199.6), 'Rupees One Thousand Two Hundred Only', 'rounded to whole rupees, like every payment');
  for (const bad of [0, -5, NaN, undefined, null, 'abc', WORDS_MAX + 1, Infinity]) assert.equal(rupeesInWords(bad), '', String(bad));
  assert.equal(inWords(-1), ''); assert.equal(inWords('x'), '');
});

// read the words back into a number with a separate, simple parser: the two must agree
const UNIT = Object.fromEntries('One Two Three Four Five Six Seven Eight Nine Ten Eleven Twelve Thirteen Fourteen Fifteen Sixteen Seventeen Eighteen Nineteen'.split(' ').map((w, i) => [w, i + 1]));
const TEN = { Twenty: 20, Thirty: 30, Forty: 40, Fifty: 50, Sixty: 60, Seventy: 70, Eighty: 80, Ninety: 90 };
const BIG = { Thousand: 1e3, Lakh: 1e5, Crore: 1e7 };
function parse(words) {
  if (words === 'Zero') return 0;
  let total = 0, current = 0;
  for (const tok of words.replace(/-/g, ' ').split(' ')) {
    if (UNIT[tok]) current += UNIT[tok]; else if (TEN[tok]) current += TEN[tok];
    else if (tok === 'Hundred') current *= 100; else if (BIG[tok]) { total += current * BIG[tok]; current = 0; } else throw new Error(`unknown word ${tok} in "${words}"`);
  }
  return total + current;
}
test('every boundary and a few thousand random amounts read back to the same number', () => {
  const edges = []; for (const base of [1, 10, 100, 1e3, 1e4, 1e5, 1e6, 1e7, 1e8, 1e9]) for (const d of [-1, 0, 1]) if (base + d >= 0 && base + d <= WORDS_MAX) edges.push(base + d);
  let seed = 12345; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const random = Array.from({ length: 4000 }, () => Math.floor(rnd() ** 2 * WORDS_MAX));
  for (const n of [...edges, ...random, ...Array.from({ length: 2000 }, (_, i) => i)]) assert.equal(parse(inWords(n)), n, `${n}: ${inWords(n)}`);
});
