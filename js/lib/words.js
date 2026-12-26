// words.js - an amount in words for receipts, the Indian way: thousand, lakh, crore. Pure.
//   rupeesInWords(1200)    -> "Rupees One Thousand Two Hundred Only"
//   rupeesInWords(150000)  -> "Rupees One Lakh Fifty Thousand Only"
// A receipt prints the amount twice (in figures and in words) so a digit cannot be quietly changed afterwards.
const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
/** The most that is written out (999 crore and some); beyond it there is no sensible receipt. */
export const WORDS_MAX = 9_999_999_999;

const tens = (n) => (n < 20 ? ONES[n] : TENS[Math.floor(n / 10)] + (n % 10 ? `-${ONES[n % 10]}` : ''));
const hundreds = (n) => { const h = Math.floor(n / 100), r = n % 100; return [h ? `${ONES[h]} Hundred` : '', r ? tens(r) : ''].filter(Boolean).join(' '); };

/** A whole number in words, "" when it cannot be written (negative, not a number, beyond WORDS_MAX). Zero is "Zero". */
export function inWords(amount) {
  const n = Math.round(Number(amount));
  if (!Number.isFinite(n) || n < 0 || n > WORDS_MAX) return '';
  if (n === 0) return 'Zero';
  const crore = Math.floor(n / 1e7), lakh = Math.floor(n / 1e5) % 100, thousand = Math.floor(n / 1e3) % 100, rest = n % 1000;
  return [crore ? `${hundreds(crore)} Crore` : '', lakh ? `${tens(lakh)} Lakh` : '', thousand ? `${tens(thousand)} Thousand` : '', rest ? hundreds(rest) : ''].filter(Boolean).join(' ');
}

/** "Rupees ... Only", or "" for nothing to write (zero, negative, too large). */
export function rupeesInWords(amount) {
  const n = Math.round(Number(amount));
  return n > 0 && n <= WORDS_MAX ? `Rupees ${inWords(n)} Only` : '';
}
