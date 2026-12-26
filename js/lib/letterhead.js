// letterhead.js - what may be kept as the hall's receipt letterhead (phone, address, footer note, logo). Pure.
// The Settings screen cleans what is typed with these rules, and data that comes from outside (a backup file, a hand-edited file,
// an older version) is cleaned with the same rules when it is loaded, so a damaged file cannot slow the app down or break receipts.

/** The most each part may hold. The logo is counted in characters of its data address (about 65 KB of picture). */
export const LIMITS = { phone: 40, address: 160, note: 160, logo: 90_000 };

// text and numbers are kept (a phone number saved as a number is still a phone number); anything else is nothing
const text = (v) => (typeof v === 'string' ? v : typeof v === 'number' && Number.isFinite(v) ? String(v) : '');
const oneLine = (t, n) => text(t).replace(/\s+/g, ' ').trim().slice(0, n);

/** An address typed on several lines, as one line: breaks become commas, stray commas at the ends of a line are dropped. */
export const addressLine = (t) => text(t).split(/\n+/).map((x) => x.replace(/\s+/g, ' ').replace(/[\s,]+$/, '').trim()).filter(Boolean).join(', ').slice(0, LIMITS.address);

/** A logo is a small raster picture kept as a data address. A web address, a vector picture or anything too big is not a logo: "" (none). */
export const cleanLogo = (v) => (typeof v === 'string' && v.length <= LIMITS.logo && /^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/.test(v) ? v : '');

/** The four letterhead settings, cleaned. Anything that is not text becomes empty. Cleaning twice changes nothing. */
export function cleanLetterhead(s = {}) {
  return { hallPhone: oneLine(s.hallPhone, LIMITS.phone), hallAddress: addressLine(s.hallAddress), receiptNote: oneLine(s.receiptNote, LIMITS.note), hallLogo: cleanLogo(s.hallLogo) };
}
