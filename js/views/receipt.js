// receipt.js - shareable receipt image (canvas -> PNG -> native share sheet) and QR generation for UPI collection.
import { inr, fmtDate, ymRunsLabel, rangeLabel, shareOrDownload } from '../util.js';
import { S, ledger } from '../store.js';
import { sealLabel } from '../core/journal.js';
import { studentById, feeSummary } from '../engine.js';
import { register, toast } from '../ui.js';

export function qrSvg(text, { size = 220, fg = '#111', bg = '#fff' } = {}) {
  if (typeof qrcode !== 'function') return '';
  const q = qrcode(0, 'M'); q.addData(text); q.make();
  const n = q.getModuleCount(), m = 2; let d = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += `M${c + m} ${r + m}h1v1h-1z`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n + 2 * m} ${n + 2 * m}" width="${size}" height="${size}" shape-rendering="crispEdges" role="img" aria-label="QR code"><rect width="100%" height="100%" fill="${bg}"/><path d="${d}" fill="${fg}"/></svg>`;
}
export const upiLink = (amount, note = '') => `upi://pay?pa=${encodeURIComponent(S.settings.upiId)}&pn=${encodeURIComponent(S.settings.upiName || S.settings.hallName)}${amount > 0 ? `&am=${Math.round(amount)}` : ''}&cu=INR${note ? `&tn=${encodeURIComponent(note)}` : ''}`;

export async function renderReceipt(s, p) {
  try { await Promise.all([document.fonts.load('800 38px "Inter Variable"', '₹Aa'), document.fonts.load('500 22px "Inter Variable"', '₹Aa')]); } catch { /* fall back to system font */ }
  const W = 840, P = 48, F = '"Inter Variable", system-ui, sans-serif', cv = document.createElement('canvas'), f = feeSummary(s);
  const rows = [['Student', s.name], ['Seat and time', s.slots.map((x) => `#${x.seat}  ${rangeLabel(x.start, x.end)}`).join('   ')], ['Fee for', ymRunsLabel(p.months)], ['Paid on', `${fmtDate(p.date)}  ·  ${p.mode}`]];
  if (p.note) rows.push(['Note', p.note]);
  const ctx0 = cv.getContext('2d'); ctx0.font = `700 24px ${F}`;
  const wrap = (t, max) => { const out = []; let line = ''; for (const w of String(t).split(/\s+/)) { const tryL = line ? `${line} ${w}` : w; if (ctx0.measureText(tryL).width > max && line) { out.push(line); line = w; } else line = tryL; } if (line) out.push(line); return out; };
  const laid = rows.map(([k, v]) => ({ k, lines: wrap(v, W - 330 - P) }));
  const bodyH = laid.reduce((a, r) => a + Math.max(1, r.lines.length) * 34 + 16, 0), pending = f.arrearsAmt > 0 && !p.voided;
  const H = 150 + 90 + bodyH + 190 + (pending ? 60 : 0) + 160;
  cv.width = W; cv.height = H; const c = cv.getContext('2d');
  c.fillStyle = '#fff'; c.fillRect(0, 0, W, H);
  const g = c.createLinearGradient(0, 0, W, 150); g.addColorStop(0, '#f7ae2b'); g.addColorStop(1, '#a8480a'); c.fillStyle = g; c.fillRect(0, 0, W, 150);
  c.fillStyle = '#fff'; c.font = `800 38px ${F}`; c.fillText(S.settings.hallName, P, 70); c.font = `500 22px ${F}`; c.globalAlpha = 0.92; c.fillText(`${S.settings.hallLocation}${S.settings.regNo ? `  ·  Reg. ${S.settings.regNo}` : ''}`, P, 108); c.globalAlpha = 1;
  c.fillStyle = '#92400e'; c.font = `800 22px ${F}`; c.fillText('FEE RECEIPT', P, 205); c.textAlign = 'right'; c.fillStyle = '#1c1917'; c.fillText(p.receiptNo, W - P, 205); c.textAlign = 'left';
  c.strokeStyle = '#e8e3da'; c.lineWidth = 2; c.beginPath(); c.moveTo(P, 228); c.lineTo(W - P, 228); c.stroke();
  let y = 270;
  for (const r of laid) { c.fillStyle = '#78716c'; c.font = `500 22px ${F}`; c.fillText(r.k, P, y); c.fillStyle = '#1c1917'; c.font = `700 24px ${F}`; r.lines.forEach((l, i) => c.fillText(l, 330, y + i * 34)); y += Math.max(1, r.lines.length) * 34 + 16; }
  y += 10; c.fillStyle = '#ecfdf5'; c.strokeStyle = '#a7f3d0'; c.lineWidth = 2; c.beginPath(); c.roundRect(P, y, W - 2 * P, 150, 22); c.fill(); c.stroke();
  c.fillStyle = '#065f46'; c.font = `600 22px ${F}`; c.fillText(p.voided ? 'Amount (cancelled)' : 'Amount received', P + 28, y + 46); c.font = `800 68px ${F}`; c.fillText(inr(p.amount), P + 28, y + 118);
  y += 150 + 44;
  if (pending) { c.fillStyle = '#9f1239'; c.font = `700 22px ${F}`; c.fillText(`Still pending: ${inr(f.arrearsAmt)} (${ymRunsLabel(f.arrearMonths)})`, P, y); y += 60; }
  c.fillStyle = '#44403c'; c.font = `600 22px ${F}`; c.fillText(`Received by ${p.by || S.settings.actingAs}.  Thank you!`, P, y + 10);
  c.fillStyle = '#a8a29e'; c.font = `500 17px ${F}`; c.fillText('Computer-generated receipt from Saavli. No signature needed.', P, H - 64);
  c.font = '500 16px ui-monospace, Menlo, Consolas, monospace'; c.fillText(`Ledger seal ${sealLabel(ledger.seal())}`, P, H - 34); // lets the hall prove later that its records up to here were not altered
  if (p.voided) { c.save(); c.translate(W / 2, H / 2); c.rotate(-0.5); c.globalAlpha = 0.2; c.fillStyle = '#e11d48'; c.font = `800 190px ${F}`; c.textAlign = 'center'; c.fillText('VOID', 0, 60); c.restore(); }
  return cv;
}
export async function shareReceipt(sid, pid) {
  const s = studentById(sid) || S.students.find((x) => x.id === sid), p = s && s.payments.find((x) => x.id === pid); if (!p) return;
  const cv = await renderReceipt(s, p), blob = await new Promise((r) => cv.toBlob(r, 'image/png')), file = new File([blob], `Receipt-${p.receiptNo}.png`, { type: 'image/png' });
  const res = await shareOrDownload(file, { title: `Receipt ${p.receiptNo}`, text: `Fee receipt ${p.receiptNo} for ${s.name}: ${inr(p.amount)}` });
  if (res === 'downloaded') toast('Receipt image saved. Attach it in WhatsApp or print it.', { type: 'info' });
}
register({ receiptShare: (d) => shareReceipt(d.id, d.pid) });
