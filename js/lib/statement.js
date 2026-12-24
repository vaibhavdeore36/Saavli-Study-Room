// statement.js - reading a bank or UPI statement into plain "credits": money that came in, with its date, amount, reference and narration.
//
// Text in, data out. Nothing here reads the saved data or changes it, so every rule can be tested with a few lines of text.
// It understands
//   - tables (CSV, tab, semicolon or | separated) from banks and UPI apps, with the header row anywhere in the first lines;
//   - rows copied out of a sheet;
//   - alert messages ("Rs 2,500.00 credited to A/c XX1234 on 01-12-26 from VPA rahul@okhdfcbank (UPI 634512345678)"), one per line or paragraph.
// Anything it cannot read is counted and reported. It never guesses an amount or a date.
import { pad, daysInMonth } from '../util.js';

const MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 }; // by the first three letters
export const MAX_CREDITS = 5000;

/* ---------------------------------------------------------------- numbers and dates */

/**
 * A money amount as text -> { value, sign } or null. sign is 1 for money in (a + sign, "Cr"), -1 for money out (a - sign, brackets, "Dr"), 0 when the text does not say.
 * Understands Indian grouping (1,23,456.50), ₹ / Rs. / INR and trailing Cr / Dr. The value is never negative.
 */
export function parseAmount(s) {
  let t = String(s ?? '').trim(); if (!t) return null;
  let sign = 0;
  if (/^\(.*\)$/.test(t)) { sign = -1; t = t.slice(1, -1); }
  const tail = t.match(/\b(cr|dr)\.?$/i); if (tail) { sign = tail[1].toLowerCase() === 'cr' ? 1 : -1; t = t.slice(0, tail.index); }
  t = t.replace(/(?:rs\.?|inr|₹)/ig, '').replace(/\s+/g, '');
  if (/^[+-]/.test(t)) { sign = t[0] === '-' ? -1 : 1; t = t.slice(1); }
  t = t.replace(/,/g, '');
  if (!/^\d+(\.\d+)?$/.test(t)) return null;
  const value = Math.round(Number(t) * 100) / 100; return Number.isFinite(value) ? { value, sign } : null;
}

const valid = (y, m, d) => y >= 2000 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= daysInMonth(y, m);
const iso = (y, m, d) => (valid(y, m, d) ? `${y}-${pad(m)}-${pad(d)}` : null);
const year4 = (y) => (y < 100 ? 2000 + y : y);

/** A date as text -> 'YYYY-MM-DD' or null. Day first by default (01/12/2026 is 1 December); a time of day after the date is ignored. */
export function parseDate(s, dayFirst = true) {
  const t = String(s ?? '').trim(); if (!t) return null;
  let m = t.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?![\d])/); if (m) return iso(+m[1], +m[2], +m[3]);
  m = t.match(/^(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{2}|\d{4})(?!\d)/); if (m) { const a = +m[1], b = +m[2]; return dayFirst ? iso(year4(+m[3]), b, a) : iso(year4(+m[3]), a, b); }
  m = t.match(/^(\d{1,2})[-/. ]?([A-Za-z]{3,9})[-/. ,]*(\d{2}|\d{4})(?!\d)/); if (m && MON[m[2].slice(0, 3).toLowerCase()]) return iso(year4(+m[3]), MON[m[2].slice(0, 3).toLowerCase()], +m[1]);
  m = t.match(/^([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{2}|\d{4})(?!\d)/); if (m && MON[m[1].slice(0, 3).toLowerCase()]) return iso(year4(+m[3]), MON[m[1].slice(0, 3).toLowerCase()], +m[2]);
  return null;
}

/* ---------------------------------------------------------------- references and names */

/** The reference the bank gives a transfer (UPI/IMPS 12 digits, NEFT/RTGS UTR), found inside a narration; '' when there is none. */
export function refIn(text) {
  const t = String(text || '');
  let m = t.match(/\bUTR(?: ?(?:no|number|#))?[:.\s-]*([A-Z0-9]{8,22})\b/i); if (m && /\d/.test(m[1])) return m[1].toUpperCase();
  m = t.match(/(?<![\d@.])(\d{12})(?![\d@])/); if (m) return m[1];
  m = t.match(/\b([A-Z]{4}[A-Z0-9]\d{10,18})\b/i) || t.match(/\b(N\d{15})\b/i); if (m) return m[1].toUpperCase(); // NEFT / RTGS: bank code + digits, or N + 15 digits
  return '';
}
/** A reference taken from a dedicated column: kept when it looks like an identifier (not words like "TRANSFER FROM 4897..."), without padding zeros. */
export function cleanRef(v) {
  let t = String(v ?? '').trim().replace(/\s+/g, ''); if (!t) return '';
  if (/^\d+$/.test(t)) { t = t.replace(/^0+/, ''); return t.length >= 6 ? t : ''; }
  return /^[A-Za-z0-9]{8,24}$/.test(t) && /\d/.test(t) ? t.toUpperCase() : '';
}

const BANKS = new Set(['HDFC', 'SBIN', 'SBI', 'ICIC', 'ICICI', 'UTIB', 'AXIS', 'KKBK', 'KOTAK', 'BARB', 'BOB', 'PUNB', 'PNB', 'CNRB', 'CANARA', 'IDIB', 'YESB', 'YES', 'FDRL', 'INDB', 'IDFB', 'BKID', 'MAHB', 'UBIN', 'SRCB', 'COSB', 'JAKA', 'KARB', 'RATN', 'SIBL', 'TMBL', 'AIRP', 'PYTM', 'PAYTM', 'IBKL', 'USFB', 'NSPB', 'ESFB', 'AUBL', 'UCBA', 'CBIN', 'ORBC', 'ALLA', 'VIJB', 'DLXB', 'KVBL', 'DCBL', 'TJSB', 'SVCB']);
const NOISE = new Set(['UPI', 'IMPS', 'NEFT', 'RTGS', 'CR', 'DR', 'P2A', 'P2M', 'P2P', 'PAYMENT', 'PAYMENTS', 'PAID', 'FROM', 'TO', 'BY', 'PHONE', 'PHONEPE', 'GPAY', 'GOOGLE', 'PAY', 'BHIM', 'TRANSFER', 'TRF', 'BANK', 'FEE', 'FEES', 'REF', 'NO', 'REFNO', 'MOB', 'MOBILE', 'CREDIT', 'CREDITED', 'RECEIVED', 'COLLECT', 'REQUEST', 'AC', 'ACCOUNT', 'THRU', 'VIA', 'THROUGH', 'ONLINE', 'NA', 'NIL', 'XX', 'VPA', 'LTD', 'LIMITED', 'MR', 'MRS', 'MS', 'MISS', 'SHRI', 'SMT', 'SRI', 'KUM', 'DR', 'UPIID']);
const isBank = (w) => BANKS.has(w.toUpperCase().replace(/[^A-Z]/g, '')) || /\bbank$/i.test(w) || /^[A-Z]{4}0[A-Z0-9]{6}$/i.test(w);
const nameLike = (w) => /^[A-Za-z][A-Za-z .'’]{1,40}$/.test(w) && w.replace(/[^A-Za-z]/g, '').length >= 3;
const prettyVpa = (v) => String(v).replace(/[._-]+/g, ' ').replace(/\d+/g, ' ').replace(/\s+/g, ' ').trim();

/** Who paid, as the statement says it ("RAHUL SHARMA"); '' when the narration does not say. A guess for display and for remembering payers, never for money. */
export function payerIn(text) {
  const t = String(text || '').replace(/\s+/g, ' ').trim(); if (!t) return '';
  const lead = t.match(/^(UPI|IMPS|NEFT|RTGS)\b/i);
  if (lead) {
    const parts = t.split(/[/]/).length > 2 ? t.split('/') : t.split('-');
    for (const raw of parts.slice(1)) {
      const w = raw.trim(); if (!w || /^\d+$/.test(w) || w.includes('@') || isBank(w) || NOISE.has(w.toUpperCase()) || /^payment\b|^upi\b|^pay(ment)? (from|to)\b/i.test(w)) continue;
      if (nameLike(w)) return w.replace(/\s+/g, ' ').trim();
    }
  }
  const vpa = (user) => { const p = prettyVpa(user); return p.replace(/\s/g, '').length >= 3 ? p.toUpperCase() : ''; };
  let m = t.match(/\b(?:from|by)\s+(?:VPA\s+)?([a-z0-9._-]{3,})@[a-z][a-z0-9]+/i); if (m && vpa(m[1])) return vpa(m[1]); // "from VPA rahul.s@okhdfcbank"
  m = t.match(/\b(?:from|by)\s+(?:VPA\s+)?([A-Za-z][A-Za-z .'’]{2,38}?)(?=\s+(?:on|via|ref|upi|imps|neft|vpa|at|a\/c|ac|to|for|using|through)\b|[,.;()@\d|/]|$)/i);
  if (m && nameLike(m[1].trim()) && !NOISE.has(m[1].trim().toUpperCase())) return m[1].trim();
  m = t.match(/([a-z][a-z0-9._-]{2,})@[a-z][a-z0-9]{1,}/i); if (m && vpa(m[1])) return vpa(m[1]);
  return '';
}

/** How the money came: a bank transfer (NEFT, IMPS, RTGS, cheque, deposit) is 'Bank'; anything else a statement shows, UPI. */
export const modeOf = (text) => (/\b(NEFT|IMPS|RTGS|CHQ|CHEQUE|CLG|CLEARING|CDM|DEPOSIT|TRF|TRANSFER)\b/i.test(String(text || '')) ? 'Bank' : 'UPI');

/* ---------------------------------------------------------------- tables */

const DELIMS = [',', '\t', ';', '|'];
function parseRows(text, d) {
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"' && cell.trim() === '') { q = true; cell = ''; }
    else if (c === d) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); cell = ''; rows.push(row); row = []; }
    else cell += c;
  }
  row.push(cell); rows.push(row);
  return rows.map((r) => r.map((x) => x.trim())).filter((r) => r.some((x) => x !== ''));
}

/** Cut text into rows and cells. The separator is the one that gives the most rows the same number of cells; null when the text is not a table. */
export function splitRows(text) {
  const t = String(text ?? '').replace(/^\uFEFF/, ''); if (!t.trim()) return { delimiter: null, rows: [] };
  const head = t.slice(0, 8000); let best = null;
  for (const d of DELIMS) {
    const rows = parseRows(head, d).slice(0, 40), counts = new Map();
    for (const r of rows) if (r.length >= 2) counts.set(r.length, (counts.get(r.length) || 0) + 1);
    const top = [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0];
    if (top && (!best || top[1] > best.score || (top[1] === best.score && top[0] > best.cols))) best = { d, score: top[1], cols: top[0] }; // on a tie the one that makes more columns is the real separator
  }
  if (!best || best.score < 2) return { delimiter: null, rows: parseRows(t, '\u0000') };
  return { delimiter: best.d, rows: parseRows(t, best.d) };
}

const norm = (h) => String(h ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
/** What a column heading means: 'date' | 'text' | 'ref' | 'credit' | 'debit' | 'amount' | 'type' | 'balance' | ''. */
export function roleOf(h) {
  const n = norm(h); if (!n) return '';
  if (/balance|^bal$/.test(n)) return 'balance';
  if (/^(credit|deposit|receipt|received)|^cr$|(deposit|credit)(amt|amount|inr|rs)|amountcredited|^cramt/.test(n)) return 'credit';
  if (/^(debit|withdrawal|paidout)|^dr$|(withdrawal|debit)(amt|amount|inr|rs)|amountdebited|^dramt/.test(n)) return 'debit';
  if (/^(type|drcr|crdr|creditdebit|debitcredit|transactiontype|txntype|trantype)$/.test(n)) return 'type';
  if (/utr|upiref|refno|referenceno|referencenumber|chqrefno|chequeno|chequenumber|chqno|transactionid|txnid|instrumentno|^ref$|^reference$/.test(n)) return 'ref';
  if (/^(amount|amt|transactionamount|txnamount)(inr|rs)?$/.test(n)) return 'amount';
  if (/date|dt$/.test(n)) return 'date';
  if (/narration|description|particulars|remark|details|memo|^note|comment|payer|sender|name$/.test(n)) return 'text';
  return '';
}
const dateRank = (h) => { const n = norm(h); return /^(txn|tran|transaction|posting|booking)/.test(n) ? 0 : /^(date|datetime|dateandtime)$/.test(n) ? 1 : /^value/.test(n) ? 3 : 2; };

/** The columns of one row as { date, text: [..], ref, credit, debit, amount, type } (indexes, -1 when absent), plus how many headings were understood. */
function columnsOf(row) {
  const map = { date: -1, text: [], ref: -1, credit: -1, debit: -1, amount: -1, type: -1 }; let known = 0;
  row.forEach((h, i) => {
    const r = roleOf(h); if (!r || r === 'balance') return; known++;
    if (r === 'text') map.text.push(i);
    else if (r === 'date') { if (map.date < 0 || dateRank(h) < dateRank(row[map.date])) map.date = i; }
    else if (map[r] < 0) map[r] = i;
  });
  return { map, known };
}
const hasMoney = (m) => m.credit >= 0 || m.amount >= 0;
function findHeader(rows) {
  for (let i = 0; i < Math.min(rows.length, 40); i++) { const { map, known } = columnsOf(rows[i]); if (known >= 3 && map.date >= 0 && hasMoney(map)) return { header: i, map }; }
  return null;
}

/** Whether the dates in a column are day-first (01/12/2026 = 1 December, the Indian way) or month-first, judged from every value. */
function dayFirstOf(cells) {
  let a = 0, b = 0;
  for (const c of cells) { const m = String(c).match(/^(\d{1,2})[-/. ](\d{1,2})[-/. ]\d{2,4}/); if (m) { if (+m[1] > 12) a++; if (+m[2] > 12) b++; } }
  return !(b > 0 && a === 0);
}

const IN = /\b(cr|credit|credited|received|receive|deposit|deposited|in)\b/i, OUT = /\b(dr|debit|debited|paid|sent|send|withdraw|withdrawal|withdrawn|purchase|spent|out)\b/i;
const DIRECT_OUT = /\b(paid to|sent to|debited|withdraw|purchase|payment to|transferred to)\b/i;

/** FNV-1a: a short, stable fingerprint for statement lines that carry no reference. */
function fnv(s) { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(36); }
const squash = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim();

function makeCredit({ date, value, text, ref, row }) {
  const amount = Math.round(value), paise = Math.round((value - amount) * 100) / 100;
  const cleanText = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 240);
  const r = ref || refIn(cleanText);
  return { key: r || `h${fnv(`${date}|${value}|${squash(cleanText)}`)}`, date, amount, paise, ref: r, payer: payerIn(cleanText), text: cleanText, row };
}

/** Give repeated lines of one file different keys, and drop a second line that carries the very same reference (a statement pasted twice). */
function finish(list, seen) {
  const out = [], byKey = new Map();
  for (const c of list) {
    const n = (byKey.get(c.key) || 0) + 1; byKey.set(c.key, n);
    if (n > 1 && c.ref) { seen.repeats++; continue; }
    out.push(n > 1 ? { ...c, key: `${c.key}#${n}`, again: n } : c); // `again`: the same date, amount and words as a line before it, and no reference to tell them apart
  }
  out.sort((a, b) => a.date.localeCompare(b.date) || a.row - b.row);
  return out;
}

/* ---------------------------------------------------------------- messages */

const AMT = /(?:rs\.?|inr|₹)\s*([\d,]+(?:\.\d{1,2})?)/i, AMT_AFTER = /([\d,]+(?:\.\d{1,2})?)\s*(?:rs\b|inr\b|\/-)/i;
const BAL = /\b(?:avl|available|clear|closing|total|current|ledger)?\s*\.?\s*bal(?:ance)?\b[\s:.-]*(?:is\s*)?(?:rs\.?|inr|₹)?\s*[\d,]+(?:\.\d+)?/ig;
const DATE_IN_TEXT = [/\b(\d{4}-\d{2}-\d{2})\b/, /\b(\d{1,2}[-/.]\d{1,2}[-/.](?:\d{4}|\d{2}))\b/, /\b(\d{1,2}[-/. ]?(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*[-/. ,]*(?:\d{4}|\d{2}))\b/i];
function dateInText(t, dayFirst) { for (const re of DATE_IN_TEXT) { const m = t.match(re); if (m) { const d = parseDate(m[1], dayFirst); if (d) return d; } } return null; }

function readMessages(text, today, seen, notes) {
  const paras = String(text).split(/\n\s*\n/).map((p) => p.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const units = paras.length > 1 ? paras : String(text).split(/\n/).map((p) => p.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const df = dayFirstOf(units.flatMap((u) => u.match(/\b\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}\b/g) || []));
  const out = []; let undated = 0; const dates = [];
  units.forEach((u, i) => {
    seen.rows++;
    if (/\b(debited|withdrawn|spent|purchase|paid to|sent to)\b/i.test(u)) { seen.debits++; return; }
    if (!/\b(credited|received|deposited|credit|cr)\b/i.test(u)) { seen.other++; return; }
    const body = u.replace(BAL, ' '), m = body.match(AMT) || body.match(AMT_AFTER), a = m && parseAmount(m[1]);
    if (!a || !(a.value > 0)) { seen.other++; return; }
    let date = dateInText(u, df); if (date) dates.push(date); else { date = today; undated++; }
    out.push(makeCredit({ date, value: a.value, text: u, ref: '', row: i }));
  });
  if (undated) notes.push(`${undated === 1 ? '1 message has' : `${undated} messages have`} no date, so today's date is used for ${undated === 1 ? 'it' : 'them'}.`);
  return { credits: out, dates };
}

/* ---------------------------------------------------------------- the whole statement */

/**
 * Read pasted or loaded text. Returns
 *   { kind: 'table' | 'messages' | 'none', credits, seen: { rows, debits, other, repeats }, range: { from, to } | null, notes,
 *     table: { rows, header, map, names, certain } | null }
 * credits are { key, date, amount, paise, ref, payer, text, row } in date order (plus `again: 2, 3...` on a line identical to an earlier one that has no reference).
 * `key` is the reference when there is one, otherwise a fingerprint of the line, so the same line is recognised the next time the same statement is read.
 * options: { today, map } - `map` is a choice of columns made by the owner: { header, date, text: [i], ref, credit } (indexes), used instead of looking for them.
 */
export function readStatement(input, { today, map: chosen } = {}) {
  const seen = { rows: 0, debits: 0, other: 0, repeats: 0 }, notes = [], text = String(input ?? '');
  const none = (why) => ({ kind: 'none', credits: [], seen, range: null, notes: why ? [why] : notes, table: null });
  if (!text.trim()) return none('');
  const { delimiter, rows } = splitRows(text);
  let found = null;
  if (rows.length && delimiter) {
    if (chosen) found = { header: chosen.header ?? 0, map: { date: chosen.date ?? -1, text: chosen.text ?? [], ref: chosen.ref ?? -1, credit: chosen.credit ?? -1, debit: -1, amount: -1, type: -1 } };
    else found = findHeader(rows);
  }
  if (found) return readTable(rows, found, { today, seen, notes, chosen: !!chosen });
  const msg = readMessages(text, today, seen, notes);
  if (!msg.credits.length) {
    if (delimiter && rows.length > 1) return { ...none(''), notes: ['I could not tell which columns hold the date and the money received. Choose them below.'], table: { rows, header: 0, map: { date: -1, text: [], ref: -1, credit: -1, debit: -1, amount: -1, type: -1 }, names: rows[0], certain: false } };
    return none('I could not find any money received in this. Paste the rows of a bank or UPI statement, or the credit alerts the bank sent.');
  }
  const credits = finish(msg.credits, seen), ds = msg.dates.length ? msg.dates : credits.map((c) => c.date);
  return { kind: 'messages', credits, seen, range: { from: ds.reduce((a, b) => (a < b ? a : b)), to: ds.reduce((a, b) => (a > b ? a : b)) }, notes, table: null };
}

function readTable(rows, { header, map }, { today, seen, notes, chosen }) {
  const body = rows.slice(header + 1), names = rows[header], at = (r, i) => (i >= 0 && i < r.length ? r[i] : '');
  const df = dayFirstOf(body.map((r) => at(r, map.date)));
  const signed = map.amount >= 0 && map.credit < 0 && body.some((r) => parseAmount(at(r, map.amount))?.sign === -1); // + and - in front of the amounts say in and out
  const certain = map.date >= 0 && (map.text.length > 0) && (map.credit >= 0 || (map.amount >= 0 && (map.type >= 0 || signed)));
  const out = [], dates = [];
  body.forEach((r, i) => {
    const date = parseDate(at(r, map.date), df); if (!date) { seen.other++; return; }
    seen.rows++; dates.push(date);
    const text = map.text.map((k) => at(r, k)).filter(Boolean).join(' | ');
    let value = 0, dir = 0;
    if (map.credit >= 0) {
      const c = parseAmount(at(r, map.credit)), d = map.debit >= 0 ? parseAmount(at(r, map.debit)) : null;
      if (c && c.value > 0) { value = c.value; dir = 1; } else if (d && d.value > 0) dir = -1; else { seen.other++; return; }
    } else if (map.amount >= 0) {
      const a = parseAmount(at(r, map.amount)); if (!a || !(a.value > 0)) { seen.other++; return; }
      value = a.value;
      if (a.sign) dir = a.sign;
      else if (map.type >= 0) { const t = at(r, map.type); dir = IN.test(t) && !OUT.test(t) ? 1 : OUT.test(t) && !IN.test(t) ? -1 : 0; if (!dir) { seen.other++; return; } }
      else if (signed) dir = 1;
      else dir = DIRECT_OUT.test(text) ? -1 : 1; // an amount column that never says in or out: the words of the line decide
    } else { seen.other++; return; }
    if (dir < 0) { seen.debits++; return; }
    const col = map.ref >= 0 ? cleanRef(at(r, map.ref)) : '';
    const inText = refIn(text); // the reference printed in the narration is the bank's own number; a plain "reference" column is used when the narration has none
    out.push(makeCredit({ date, value, text, ref: inText || col, row: header + 1 + i }));
  });
  if (!out.length && !dates.length) return { kind: 'none', credits: [], seen, range: null, notes: ['The columns are there, but none of the rows has a date I can read.'], table: { rows, header, map, names, certain: false } };
  if (dates.length && !chosen && !certain) notes.push('I was not fully sure about the columns. Check that the list below looks right.');
  const credits = finish(out, seen);
  if (credits.length > MAX_CREDITS) { notes.push(`Only the first ${MAX_CREDITS} credits are used. Load the statement in smaller parts.`); credits.length = MAX_CREDITS; }
  const range = dates.length ? { from: dates.reduce((a, b) => (a < b ? a : b)), to: dates.reduce((a, b) => (a > b ? a : b)) } : null;
  return { kind: 'table', credits, seen, range, notes, table: { rows, header, map, names, certain } };
}
