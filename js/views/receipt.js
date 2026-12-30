// receipt.js - the fee receipt, and the QR code for UPI collection.
// A receipt is one picture, drawn once on a canvas by renderReceipt: the hall's letterhead (name, address, phone, registration, logo),
// the payment (or a deposit receipt, or the voucher for a deposit that was settled), the amount in figures and in words, the hall's own footer note. It is shared as an image (PNG) or as a PDF; the PDF
// (lib/pdf.js) holds that same picture, twice as sharp, with the receipt's words laid over it invisibly so they can be searched and copied.
import { inr, fmtDate, ymRunsLabel, rangeLabel, shareOrDownload, isUtr, curYm, todayStr } from '../util.js';
import { S, ledger } from '../store.js';
import { sealLabel } from '../core/journal.js';
import { studentById, feeSummary } from '../engine.js';
import { register, toast } from '../ui.js';
import { rupeesInWords } from '../lib/words.js';
import { buildPdf, pngRows, placeOnPage, PAGES } from '../lib/pdf.js';
import { kindInfo, refundRows, asReceipt } from '../lib/charges.js';

export function qrSvg(text, { size = 220, fg = '#111', bg = '#fff' } = {}) {
  if (typeof qrcode !== 'function') return '';
  const q = qrcode(0, 'M'); q.addData(text); q.make();
  const n = q.getModuleCount(), m = 2; let d = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += `M${c + m} ${r + m}h1v1h-1z`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n + 2 * m} ${n + 2 * m}" width="${size}" height="${size}" shape-rendering="crispEdges" role="img" aria-label="QR code"><rect width="100%" height="100%" fill="${bg}"/><path d="${d}" fill="${fg}"/></svg>`;
}
export const upiLink = (amount, note = '') => `upi://pay?pa=${encodeURIComponent(S.settings.upiId)}&pn=${encodeURIComponent(S.settings.upiName || S.settings.hallName)}${amount > 0 ? `&am=${Math.round(amount)}` : ''}&cu=INR${note ? `&tn=${encodeURIComponent(note)}` : ''}`;

/* ---------------------------------------------------------------- the picture */

export const RECEIPT_W = 840;
const P = 48, LABEL_W = 330, F = '"Inter Variable", system-ui, sans-serif', MONO = 'ui-monospace, Menlo, Consolas, monospace';
const px = (font) => Number(/(\d+(?:\.\d+)?)px/.exec(font)?.[1] || 20);
const same = (a, b) => String(a || '').toLowerCase().replace(/\s+/g, ' ').trim() === String(b || '').toLowerCase().replace(/\s+/g, ' ').trim();
export const loadImage = (src) => new Promise((res) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = src; });
/** A rounded box path, or a square one where the browser cannot draw rounded corners (Safari before 16): the receipt is still made. */
const roundBox = (c, x, y, w, h, r) => (typeof c.roundRect === 'function' ? c.roundRect(x, y, w, h, r) : c.rect(x, y, w, h));

/** A made-up student and payment, to show what a receipt looks like before there is a real one (the Settings preview). Nothing here is saved. */
export function sampleReceipt() {
  return [{ id: 'sample', name: 'Anita Deshmukh', slots: [{ seat: 12, start: 8, end: 12 }], payments: [] },
    { id: 'sample-pay', receiptNo: 'SR-0000', date: todayStr(), amount: 1200, mode: 'UPI', months: [curYm()], ref: '412345678901', by: S.settings.actingAs, note: '' }];
}

/**
 * Draws the receipt and returns the canvas.
 *   scale   1 for sharing as an image, 2 for the PDF (the layout is the same, only sharper)
 *   over    hall details to use instead of the saved ones, so Settings can show a change before it is saved
 *   record  an array to be filled with every piece of text as { s, x, y, size, width } in receipt pixels (the PDF's invisible words)
 *   sample  a receipt for show: no "still pending" line
 */
export async function renderReceipt(s, p, { scale = 1, over = null, record = null, sample = false } = {}) {
  try { await Promise.all([document.fonts.load('800 38px "Inter Variable"', '₹Aa'), document.fonts.load('700 24px "Inter Variable"', '₹Aa'), document.fonts.load('500 22px "Inter Variable"', '₹Aa')]); } catch { /* fall back to the system font */ }
  const W = RECEIPT_W, hall = { ...S.settings, ...(over || {}) }, logo = hall.hallLogo ? await loadImage(hall.hallLogo) : null;
  const kind = kindInfo(p), f = sample ? null : feeSummary(s), pending = !!f && !kind && f.arrearsAmt > 0 && !p.voided, words = p.voided ? '' : rupeesInWords(p.amount); // a one-time charge pays no month: no "still pending" line; a deposit settled with nothing handed back has no words

  /** Everything is drawn by this one function. With H = 0 it only measures (on a scratch canvas) and returns the height the receipt needs. */
  const draw = (c, H, rec) => {
    const text = (t, x, y) => {
      if (rec) { const w = c.measureText(t).width, a = c.textAlign; rec.push({ s: String(t), x: a === 'right' ? x - w : a === 'center' ? x - w / 2 : x, y, size: px(c.font), width: w }); }
      c.fillText(t, x, y);
    };
    const wrap = (font, t, max) => {
      c.font = font; const out = []; let line = '';
      for (const w of String(t).split(/\s+/).filter(Boolean)) { const tryL = line ? `${line} ${w}` : w; if (c.measureText(tryL).width > max && line) { out.push(line); line = w; } else line = tryL; }
      if (line) out.push(line); return out;
    };
    c.textAlign = 'left'; c.textBaseline = 'alphabetic'; c.fillStyle = '#fff'; c.fillRect(0, 0, W, H || 4000);

    // letterhead: the hall's name (made smaller, then split in two, rather than run off the page), where it is, and how to reach it
    const tx = logo ? P + 132 : P, tw = W - P - tx;
    let ns = 38; c.font = `800 ${ns}px ${F}`; while (ns > 26 && c.measureText(hall.hallName).width > tw) { ns -= 2; c.font = `800 ${ns}px ${F}`; }
    const one = c.measureText(hall.hallName).width <= tw, nameLines = one ? [hall.hallName] : wrap(`800 28px ${F}`, hall.hallName, tw).slice(0, 2), nameSize = one ? ns : 28;
    const where = [hall.hallLocation, hall.regNo ? `Reg. ${hall.regNo}` : ''].filter(Boolean).join('  ·  ');
    const addr = hall.hallAddress ? wrap(`500 20px ${F}`, hall.hallAddress, tw).slice(0, 2) : [], phone = hall.hallPhone ? `Phone  ${hall.hallPhone}` : '';
    const head = []; let y = 32 - 6;
    for (const t of nameLines) { y += nameSize + 6; head.push([t, `800 ${nameSize}px ${F}`, y, 1]); }
    if (where) { y += 38; head.push([where, `500 22px ${F}`, y, 0.92]); }
    for (const t of addr) { y += 28; head.push([t, `500 20px ${F}`, y, 0.88]); }
    if (phone) { y += 28; head.push([phone, `600 20px ${F}`, y, 0.95]); }
    const band = Math.max(150, y + 34, logo ? 168 : 0);
    const g = c.createLinearGradient(0, 0, W, band); g.addColorStop(0, '#f7ae2b'); g.addColorStop(1, '#a8480a'); c.fillStyle = g; c.fillRect(0, 0, W, band);
    c.fillStyle = '#fff'; for (const [t, font, yy, a] of head) { c.font = font; c.globalAlpha = a; text(t, tx, yy); } c.globalAlpha = 1;
    if (logo) { // on a white tile so any logo, light or dark, can be read
      const ly = (band - 112) / 2; c.fillStyle = '#fff'; c.beginPath(); roundBox(c, P, ly, 112, 112, 20); c.fill();
      const nw = logo.naturalWidth || 92, nh = logo.naturalHeight || 92, k = Math.min(92 / nw, 92 / nh), w = nw * k, h = nh * k; c.drawImage(logo, P + (112 - w) / 2, ly + (112 - h) / 2, w, h);
    }

    // title and number
    c.fillStyle = '#92400e'; c.font = `800 22px ${F}`; text(kind ? kind.title : 'FEE RECEIPT', P, band + 55); c.textAlign = 'right'; c.fillStyle = '#1c1917'; text(p.receiptNo, W - P, band + 55); c.textAlign = 'left';
    c.strokeStyle = '#e8e3da'; c.lineWidth = 2; c.beginPath(); c.moveTo(P, band + 78); c.lineTo(W - P, band + 78); c.stroke();

    // what was paid, by whom, for what
    const rows = [['Student', s.name], ['Seat and time', s.slots.map((x) => `#${x.seat}  ${rangeLabel(x.start, x.end)}`).join('   ')]];
    if (kind && kind.refund) rows.push(...refundRows(p)); else rows.push([kind ? 'Paid for' : 'Fee for', kind ? kind.forText : ymRunsLabel(p.months)]); // a settled deposit says what happened to the money
    rows.push([(kind && kind.dateLabel) || 'Paid on', kind && kind.noMode ? fmtDate(p.date) : `${fmtDate(p.date)}  ·  ${p.fromDeposit ? 'From security deposit' : p.mode}`]);
    if (p.discount > 0) rows.push(['Full fee', inr(p.amount + p.discount)], ['Discount', `${inr(p.discount)} off  ·  ${p.discNote || 'Advance payment'}`]); // the months were settled at the full fee for less cash
    if (p.ref) rows.push([isUtr(p.ref) ? 'UTR' : 'Reference', p.ref]);
    if (p.payer && !same(p.payer, s.name)) rows.push(['Paid by', p.payer]);
    if (p.note) rows.push(['Note', p.note]);
    y = band + 120;
    for (const r of rows) {
      const lines = wrap(`700 24px ${F}`, r[1], W - LABEL_W - P);
      c.fillStyle = '#78716c'; c.font = `500 22px ${F}`; text(r[0], P, y); c.fillStyle = '#1c1917'; c.font = `700 24px ${F}`; lines.forEach((l, i) => text(l, LABEL_W, y + i * 34)); y += Math.max(1, lines.length) * 34 + 16;
    }

    // the amount, in figures and in words
    y += 10; const wl = words ? wrap(`600 20px ${F}`, words, W - 2 * P - 56) : [], boxH = 150 + (wl.length ? 12 + wl.length * 28 : 0);
    c.fillStyle = '#ecfdf5'; c.strokeStyle = '#a7f3d0'; c.lineWidth = 2; c.beginPath(); roundBox(c, P, y, W - 2 * P, boxH, 22); c.fill(); c.stroke();
    c.fillStyle = '#065f46'; c.font = `600 22px ${F}`; text(p.voided ? 'Amount (cancelled)' : (kind && kind.amountLabel) || 'Amount received', P + 28, y + 46); c.font = `800 68px ${F}`; text(inr(p.amount), P + 28, y + 118);
    c.font = `600 20px ${F}`; wl.forEach((l, i) => text(l, P + 28, y + 118 + 36 + i * 28));
    y += boxH + 44;

    if (pending) { c.fillStyle = '#9f1239'; c.font = `700 22px ${F}`; text(`Still pending: ${inr(f.arrearsAmt)} (${ymRunsLabel(f.arrearMonths)})`, P, y); y += 60; }
    c.fillStyle = '#44403c'; c.font = `600 22px ${F}`; text(kind && kind.byLabel ? `${kind.byLabel} ${p.by || S.settings.actingAs}.  Please keep this voucher.` : `Received by ${p.by || S.settings.actingAs}.  Thank you!`, P, y + 10); y += 10;
    const note = hall.receiptNote ? wrap(`600 19px ${F}`, hall.receiptNote, W - 2 * P).slice(0, 4) : [];
    if (note.length) { c.fillStyle = '#57534e'; c.font = `600 19px ${F}`; y += 12; for (const l of note) { y += 28; text(l, P, y); } }
    y += 42; c.fillStyle = '#a8a29e'; c.font = `500 17px ${F}`; text('Computer-generated receipt from Saavli. No signature needed.', P, y);
    y += 30; c.font = `500 16px ${MONO}`; text(`Ledger seal ${sealLabel(ledger.seal())}`, P, y); // lets the hall prove later that its records up to here were not altered
    if (p.voided && H) { c.save(); c.translate(W / 2, H / 2); c.rotate(-0.5); c.globalAlpha = 0.2; c.fillStyle = '#e11d48'; c.font = `800 190px ${F}`; c.textAlign = 'center'; c.fillText('VOID', 0, 60); c.restore(); }
    return y + 34;
  };

  const H = Math.ceil(draw(document.createElement('canvas').getContext('2d'), 0, null)), cv = document.createElement('canvas');
  cv.width = W * scale; cv.height = H * scale; const c = cv.getContext('2d'); c.scale(scale, scale);
  draw(c, H, record);
  return cv;
}

/* ---------------------------------------------------------------- sharing */

/** What the receipt is called in a title or a share text: 'Fee receipt', 'Admission fee receipt', 'Security deposit receipt', 'Deposit refund voucher'. */
const receiptName = (p) => (kindInfo(p) ? kindInfo(p).doc : 'Fee receipt');
/** A student's payment, or one of their deposit records drawn in the same shape (a deposit receipt, a refund voucher). */
const recordOf = (s, id) => s.payments.find((x) => x.id === id) || asReceipt((Array.isArray(s.deposits) ? s.deposits : []).find((x) => x && x.id === id));
const find = (sid, pid) => { const s = studentById(sid) || S.students.find((x) => x.id === sid), p = s && recordOf(s, pid); return p ? [s, p] : null; };

export async function shareReceipt(sid, pid) {
  const hit = find(sid, pid); if (!hit) return; const [s, p] = hit; let file;
  try {
    const cv = await renderReceipt(s, p), blob = await new Promise((r) => cv.toBlob(r, 'image/png'));
    if (!blob) throw new Error('no picture');
    file = new File([blob], `Receipt-${p.receiptNo}.png`, { type: 'image/png' });
  } catch { return toast('This device could not make the receipt image. Send the receipt as a WhatsApp text instead.', { type: 'bad', ms: 5000 }); }
  const res = await shareOrDownload(file, { title: `Receipt ${p.receiptNo}`, text: `${receiptName(p)} ${p.receiptNo} for ${s.name}: ${inr(p.amount)}` });
  if (res === 'downloaded') toast('Receipt image saved. Attach it in WhatsApp or print it.', { type: 'info' });
}

/** The receipt's picture as the PDF page wants it: lossless and compressed, or a JPEG where the browser cannot compress. */
async function pdfImage(cv) {
  const w = cv.width, h = cv.height;
  if (typeof CompressionStream === 'function') {
    const src = cv.getContext('2d').getImageData(0, 0, w, h).data, rgb = new Uint8Array(w * h * 3);
    for (let i = 0, j = 0; i < src.length; i += 4) { rgb[j++] = src[i]; rgb[j++] = src[i + 1]; rgb[j++] = src[i + 2]; } // the canvas is opaque white underneath: alpha is dropped
    const z = await new Response(new Blob([pngRows(rgb, w, h)]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer();
    return { w, h, data: new Uint8Array(z), filter: 'flate' };
  }
  const blob = await new Promise((r) => cv.toBlob(r, 'image/jpeg', 0.92));
  return { w, h, data: new Uint8Array(await blob.arrayBuffer()), filter: 'dct' };
}

/** The receipt as a PDF file (A5, the same picture as the image, with its words searchable): { data, name }. */
export async function receiptPdf(s, p, { over = null, sample = false } = {}) {
  const record = [], cv = await renderReceipt(s, p, { scale: 2, record, over, sample }), space = { w: RECEIPT_W, h: cv.height / 2 }, page = PAGES.A5;
  const data = buildPdf({
    page, space, box: placeOnPage(page, space), image: await pdfImage(cv), text: record,
    info: { title: `${receiptName(p)} ${p.receiptNo} - ${s.name}`, author: (over && over.hallName) || S.settings.hallName, subject: kindInfo(p) ? kindInfo(p).doc : `Fee receipt for ${ymRunsLabel(p.months)}`, keywords: `receipt, ${kindInfo(p) ? kindInfo(p).label.toLowerCase() : 'fee'}, ${p.receiptNo}`, created: p.date },
  });
  return { data, name: `Receipt-${p.receiptNo}.pdf` };
}
export async function shareReceiptPdf(sid, pid) {
  const hit = find(sid, pid); if (!hit) return; const [s, p] = hit; let pdf;
  try { pdf = await receiptPdf(s, p); } catch { return toast('This device could not make the PDF. Try the receipt image or the WhatsApp text instead.', { type: 'bad', ms: 5000 }); }
  const file = new File([pdf.data], pdf.name, { type: 'application/pdf' });
  const res = await shareOrDownload(file, { title: `Receipt ${p.receiptNo}`, text: `${receiptName(p)} ${p.receiptNo} for ${s.name}: ${inr(p.amount)}` });
  if (res === 'downloaded') toast('Receipt PDF saved. Attach it in WhatsApp or print it.', { type: 'info' });
}
register({ receiptShare: (d) => shareReceipt(d.id, d.pid), receiptPdf: (d) => shareReceiptPdf(d.id, d.pid) });
