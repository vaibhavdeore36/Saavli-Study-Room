// util.js - pure helpers: safe HTML templating, dates (local time!), money, hours, CSV, ids.

/* ---------- Safe HTML templating ----------
 * html`...` escapes every interpolated value unless it is itself html`` output or raw().
 * Arrays are joined. null / undefined / true / false render as nothing. */
class Safe { constructor(s) { this.s = s; } toString() { return this.s; } }
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ESC[c]);
export const raw = (s) => new Safe(String(s ?? ''));
const part = (v) => v instanceof Safe ? v.s : Array.isArray(v) ? v.map(part).join('') : (v === null || v === undefined || typeof v === 'boolean') ? '' : esc(v);
export function html(strings, ...vals) {
  let out = strings[0];
  for (let i = 0; i < vals.length; i++) out += part(vals[i]) + strings[i + 1];
  return new Safe(out);
}
export const isSafe = (v) => v instanceof Safe;

/* ---------- DOM ---------- */
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
export const setHTML = (el, safe) => { if (el) el.innerHTML = String(safe); };

/* ---------- Dates (always LOCAL time; never toISOString().slice) ---------- */
export const MONTHS = ['', 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const MONTHS_FULL = ['', 'January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const pad = (n) => String(n).padStart(2, '0');
export const dstr = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const todayStr = () => dstr(new Date());
export const parseD = (ds) => { const [y, m, d] = ds.split('-').map(Number); return new Date(y, m - 1, d); };
export const addDays = (ds, n) => { const d = parseD(ds); d.setDate(d.getDate() + n); return dstr(d); };
export const daysBetween = (a, b) => Math.round((parseD(b) - parseD(a)) / 864e5);
export const dow = (ds) => parseD(ds).getDay();
export const daysInMonth = (y, m) => new Date(y, m, 0).getDate();
export const fmtDate = (ds) => { if (!ds) return ''; const [y, m, d] = ds.split('-').map(Number); return `${d} ${MONTHS[m]} ${y}`; };
export const fmtDay = (ds) => { if (!ds) return ''; const [, m, d] = ds.split('-').map(Number); return `${d} ${MONTHS[m]}`; };
export const fmtLong = (ds) => `${DAYS[dow(ds)]}, ${fmtDate(ds)}`;
export const nowClock = () => { const d = new Date(); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
/** Current time as a decimal hour snapped to a half hour, e.g. 14:40 -> 14.5 */
export const nowHour = () => { const d = new Date(); return d.getHours() + (d.getMinutes() >= 30 ? 0.5 : 0); };

/* Year-month keys: '2026-12' */
export const curYm = () => todayStr().slice(0, 7);
export const ymIdx = (ym) => { const [y, m] = ym.split('-').map(Number); return y * 12 + m - 1; };
export const ymFromIdx = (i) => `${Math.floor(i / 12)}-${pad((i % 12) + 1)}`;
export const ymAdd = (ym, n) => ymFromIdx(ymIdx(ym) + n);
export const ymRange = (a, b) => { const out = []; for (let i = ymIdx(a); i <= ymIdx(b); i++) out.push(ymFromIdx(i)); return out; };
export const ymLabel = (ym) => { const [y, m] = ym.split('-').map(Number); return `${MONTHS[m]} ${y}`; };
export const ymLabelFull = (ym) => { const [y, m] = ym.split('-').map(Number); return `${MONTHS_FULL[m]} ${y}`; };
export const ymYear = (ym) => Number(ym.slice(0, 4));
export const ymMonth = (ym) => Number(ym.slice(5, 7));
/** Compact label for a list of months: ['2026-12','2027-01','2027-02'] -> 'Dec 2026 - Feb 2027' (per contiguous run) */
export function ymRunsLabel(list) {
  const s = [...new Set(list)].sort(); if (!s.length) return '';
  const runs = []; let a = s[0], b = s[0];
  for (let i = 1; i < s.length; i++) { if (ymIdx(s[i]) === ymIdx(b) + 1) b = s[i]; else { runs.push([a, b]); a = b = s[i]; } }
  runs.push([a, b]);
  return runs.map(([x, y]) => x === y ? ymLabel(x) : `${ymLabel(x)} – ${ymLabel(y)}`).join(', ');
}

/* ---------- Money & numbers ---------- */
const nf = new Intl.NumberFormat('en-IN');
export const num = (n) => nf.format(Math.round(Number(n) || 0));
export const inr = (n) => `${Number(n) < 0 ? '-' : ''}₹${nf.format(Math.abs(Math.round(Number(n) || 0)))}`;
/** Money as HTML (blurs in privacy mode) */
export const rupee = (n) => raw(`<span class="money tnum">${inr(n)}</span>`);
export const sum = (arr, f = (x) => x) => arr.reduce((a, x) => a + (Number(f(x)) || 0), 0);
export const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
export const pct = (a, b) => (b > 0 ? Math.round((a / b) * 100) : 0);
export const plural = (n, one, many) => `${n} ${n === 1 ? one : (many || one + 's')}`;
/** A bank reference worth showing (a UTR or UPI reference), not the private fingerprint kept for a statement line that has none. */
export const isUtr = (ref) => !!ref && !/^h[a-z0-9]+(#\d+)?$/.test(ref);
export const ord = (n) => { const v = n % 100, t = ['th', 'st', 'nd', 'rd']; return n + (t[(v - 20) % 10] || t[v] || t[0]); }; // 1st, 2nd, 3rd, 4th, 21st

/* ---------- Hours (decimal hours, half-hour steps) ---------- */
export function hourLabel(h) {
  const hr = Math.floor(h), min = h % 1 === 0.5 ? '30' : '00';
  const h24 = hr % 24, per = h24 >= 12 ? 'PM' : 'AM', d = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${d}:${min} ${per}`;
}
export const rangeLabel = (a, b) => `${hourLabel(a)} – ${hourLabel(b)}`;
export const hoursLabel = (h) => `${h % 1 ? h.toFixed(1) : h}h`;
export const overlaps = (aS, aE, bS, bE) => aS < bE && bS < aE;
export const hourOptions = (open, close, isEnd, selected) => {
  const out = [];
  for (let h = isEnd ? open + 0.5 : open; h <= (isEnd ? close : close - 0.5); h += 0.5) out.push({ v: h, label: hourLabel(h), sel: h === selected });
  return out;
};
export const toMin = (hhmm) => { const [h, m] = (hhmm || '0:0').split(':').map(Number); return h * 60 + m; };

/* ---------- Ids, phones ---------- */
export const uid = (p = 'id') => `${p}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
export const digits = (p) => String(p || '').replace(/\D/g, '');
export const phone10 = (p) => digits(p).slice(-10);
export const phoneOk = (p) => /^[6-9]\d{9}$/.test(phone10(p));
export const waNumber = (p) => { const d = digits(p); return d.length === 10 ? `91${d}` : d.length === 11 && d[0] === '0' ? `91${d.slice(1)}` : d; };
export const waLink = (phone, text) => { const n = waNumber(phone); return n.length >= 10 ? `https://wa.me/${n}?text=${encodeURIComponent(text)}` : `https://wa.me/?text=${encodeURIComponent(text)}`; };
export const initials = (name) => String(name || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();

/* ---------- Collections ---------- */
export const groupBy = (arr, f) => arr.reduce((m, x) => { (m[f(x)] ||= []).push(x); return m; }, {});
export const uniq = (arr) => [...new Set(arr)];
export const debounce = (fn, ms = 200) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
export const clone = (o) => (typeof structuredClone === 'function' ? structuredClone(o) : JSON.parse(JSON.stringify(o)));
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ---------- CSV / files ---------- */
export function toCSV(rows) {
  const cell = (c) => {
    let s = c === null || c === undefined ? '' : String(c);
    if (typeof c === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`; // spreadsheet formula-injection guard
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return '﻿' + rows.map((r) => r.map(cell).join(',')).join('\r\n'); // BOM keeps Marathi/Hindi names intact in Excel
}
export function downloadBlob(name, blob) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
}
export const downloadText = (name, text, type = 'text/plain') => downloadBlob(name, new Blob([text], { type: `${type};charset=utf-8` }));

/* Share a file through the native share sheet when possible, else download it. Returns 'shared' | 'downloaded' | 'cancelled' */
export async function shareOrDownload(file, { title = '', text = '' } = {}) {
  try {
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title, text });
      return 'shared';
    }
  } catch (e) { if (e && e.name === 'AbortError') return 'cancelled'; }
  downloadBlob(file.name, file);
  return 'downloaded';
}

export const b64 = {
  enc: (buf) => { let s = ''; const b = new Uint8Array(buf); for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return btoa(s); },
  dec: (str) => Uint8Array.from(atob(str), (c) => c.charCodeAt(0)),
};

/* ---------- Safe localStorage (can throw in private mode / blocked storage) ---------- */
export const lsGet = (k, d = null) => { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch { return d; } };
export const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch { /* ignore */ } };
