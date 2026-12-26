// letterhead.js - Settings > "Receipts and letterhead": the phone, address, logo and footer note printed on every receipt,
// with a preview that is the real receipt (made-up student) redrawn as you type. Nothing is saved until Save.
// Hall name, location and registration number stay in "Hall and fees"; they show in the preview too.
import { html, raw, esc, downloadBlob } from '../util.js';
import { S } from '../store.js';
import { ic, register, actions, forms, inputs, openSheet, sheetHead, field, toast, readForm } from '../ui.js';
import { registry } from '../core/registry.js';
import { saveSettings } from '../ops.js';
import { renderReceipt, receiptPdf, sampleReceipt, loadImage } from './receipt.js';

const MAX_LOGO = 90_000; // characters of the picture's data address; about 65 KB, so the saved data and every backup stay light
let logo = null; // null = keep the saved logo, '' = removed, otherwise a new picture (a data address); not saved until Save
const current = () => (logo === null ? S.settings.hallLogo || '' : logo);
const BLANK = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==';

/** What the form says now, cleaned up the way Save keeps it. */
function typed(f) {
  const d = f ? readForm(f) : {}, one = (t, n) => String(t || '').replace(/\s+/g, ' ').trim().slice(0, n);
  const address = String(d.hallAddress ?? S.settings.hallAddress ?? '').split(/\n+/).map((x) => x.replace(/\s+/g, ' ').replace(/[\s,]+$/, '').trim()).filter(Boolean).join(', ').slice(0, 160);
  return { hallPhone: one(d.hallPhone ?? S.settings.hallPhone, 40), hallAddress: address, receiptNote: one(d.receiptNote ?? S.settings.receiptNote, 160), hallLogo: current() };
}

function sheet() {
  const s = S.settings;
  return html`${sheetHead('Receipts and letterhead', 'What every receipt shows')}
    <figure class="m-0 rounded-2xl border border-line bg-card2 p-3"><img id="rcPreview" src="${BLANK}" alt="Preview of a receipt with your letterhead and a made-up student" class="mx-auto block w-full max-w-[360px] rounded-lg bg-white shadow" style="aspect-ratio: 840 / 1100">
      <figcaption class="muted mt-2 text-center">A made-up student, to show how a receipt will look. Nothing here is saved until you press Save.</figcaption></figure>
    <form data-form="setReceipt" data-input="rcLive" class="mt-4 space-y-3" novalidate>
      ${field('Phone on receipts', html`<input name="hallPhone" class="field" value="${s.hallPhone || ''}" inputmode="tel" maxlength="40" autocomplete="off" placeholder="For example 98200 12345">`, 'Optional')}
      ${field('Address', html`<textarea name="hallAddress" class="field" rows="2" maxlength="200" placeholder="Shop 4, Station Road, Kalyan (W) 421301">${s.hallAddress || ''}</textarea>`, 'Optional. Printed under the hall name.')}
      ${field('Footer note', html`<textarea name="receiptNote" class="field" rows="2" maxlength="200" placeholder="Fees once paid are not refundable.">${s.receiptNote || ''}</textarea>`, 'Optional. Printed at the bottom of every receipt.')}
      <div><span class="lbl">Logo</span><div id="rcLogoBox">${logoBox()}</div></div>
      <input type="file" id="rcFile" accept="image/*" class="hidden" data-change="rcLogo" aria-label="Choose a logo picture" tabindex="-1">
      <button class="btn btn-p btn-block">Save</button>
      <button type="button" class="btn btn-s btn-block" data-act="rcSamplePdf">${ic('file-text', 16)}Save a sample receipt as PDF</button>
    </form>`;
}
function logoBox() {
  const src = current();
  return html`<div class="flex items-center gap-3"><div class="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-line bg-white">${src ? html`<img src="${src}" alt="Your logo" class="max-h-full max-w-full object-contain">` : html`<span class="text-faint">${ic('image', 28)}</span>`}</div>
    <div class="min-w-0 flex-1"><div class="flex flex-wrap gap-2"><button type="button" class="btn btn-s btn-sm" data-act="rcPick">${ic('upload', 14)}${src ? 'Change picture' : 'Choose a picture'}</button>${src ? html`<button type="button" class="btn btn-g btn-sm" data-act="rcClearLogo">${ic('trash-2', 14)}Remove</button>` : ''}</div>
      <p class="muted mt-1.5">Shown on a white tile at the top left of every receipt. A square picture on a plain background works best.</p></div></div>`;
}
const repaintLogo = () => { const box = document.getElementById('rcLogoBox'); if (box) box.innerHTML = String(logoBox()); };

/* ---------- the preview ---------- */
let seq = 0, timer = 0;
async function paintPreview() {
  const img = document.getElementById('rcPreview'); if (!img) return;
  const mine = ++seq, [s, p] = sampleReceipt(), cv = await renderReceipt(s, p, { sample: true, over: typed(document.querySelector('form[data-form=setReceipt]')) });
  if (mine !== seq || !document.getElementById('rcPreview')) return; // a newer picture is on its way, or the screen was closed
  img.style.aspectRatio = `${cv.width} / ${cv.height}`; img.src = cv.toDataURL('image/png');
}
inputs.rcLive = () => { clearTimeout(timer); timer = setTimeout(paintPreview, 250); };

/* ---------- the logo ---------- */
/** A picture file as a small PNG data address (240 px at most; smaller if it is still heavy), or an Error saying what is wrong with it. */
async function readLogo(file) {
  if (!/^image\//.test(file.type)) throw new Error('Choose a picture file: PNG, JPG or WebP.');
  if (file.size > 10 * 1024 * 1024) throw new Error('That picture is too large. Choose one under 10 MB.');
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImage(url); if (!img) throw new Error('That picture could not be opened. Try a PNG or JPG.');
    const nw = img.naturalWidth || 240, nh = img.naturalHeight || 240;
    for (const side of [240, 160, 96]) {
      const k = Math.min(1, side / Math.max(nw, nh)), cv = document.createElement('canvas'); cv.width = Math.max(1, Math.round(nw * k)); cv.height = Math.max(1, Math.round(nh * k));
      cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height); const out = cv.toDataURL('image/png'); if (out.length <= MAX_LOGO) return out;
    }
    throw new Error('That picture is too detailed for a logo. Try a simpler one.');
  } finally { URL.revokeObjectURL(url); }
}
inputs.rcLogo = async (el) => {
  const file = el.files && el.files[0]; el.value = ''; if (!file) return;
  try { logo = await readLogo(file); repaintLogo(); paintPreview(); toast('Logo ready. Press Save to keep it.', { type: 'info' }); } catch (e) { toast(e.message, { type: 'bad', ms: 5000 }); }
};

forms.setReceipt = (f) => {
  const patch = typed(f); if (logo === null) delete patch.hallLogo;
  saveSettings(patch, 'Receipt letterhead updated'); toast('Saved. New receipts use it.', { type: 'ok' }); actions.sheetBack();
};

register({
  setReceipt: () => { logo = null; openSheet(sheet, { push: true, size: 'wide', onClose: () => { logo = null; clearTimeout(timer); seq++; } }); requestAnimationFrame(paintPreview); },
  rcPick: () => document.getElementById('rcFile')?.click(),
  rcClearLogo: () => { logo = ''; repaintLogo(); paintPreview(); },
  rcSamplePdf: async () => {
    const [s, p] = sampleReceipt();
    try { const pdf = await receiptPdf(s, p, { sample: true, over: typed(document.querySelector('form[data-form=setReceipt]')) }); downloadBlob('Sample-receipt.pdf', new Blob([pdf.data], { type: 'application/pdf' })); toast('Sample saved. Open it to see the PDF a student would get.', { type: 'ok' }); }
    catch { toast('This device could not make the PDF.', { type: 'bad' }); }
  },
});
registry.register('commands', {
  id: 'receipts.letterhead', order: 30,
  provide: () => [{ label: 'Receipts: letterhead, logo and footer note', icon: 'file-text', words: 'receipt letterhead logo address phone footer note pdf print header', run: () => actions.setReceipt() }],
});
