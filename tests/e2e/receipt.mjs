// Receipts and letterhead: the Settings screen (live preview, logo, save), and the receipt as an image and as a PDF from every button.
// The PDFs are saved and read back with real PDF programs (qpdf, poppler) when this machine has them: what the file says is what the screen showed.
// Covers: preview follows typing without stealing the cursor, nothing saved until Save, logo picture rules, the sample PDF, History wording,
// the PDF from the payment sheet, a student's payment list and the Fees tab, a voided receipt, a hall with no letterhead, narrow and wide screens, the palette.
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { launch, URL_, check, summary, SP } from './lib.mjs';

const { b, pg, errs } = await launch({ w: 390, h: 844 });
await pg.goto(URL_, { waitUntil: 'networkidle' }); await pg.click('[data-act=loadDemo]'); await pg.waitForTimeout(700);
await pg.evaluate(() => { document.querySelector('#toastRoot').innerHTML = ''; });

const ev = (fn, arg) => pg.evaluate(fn, arg);
const settle = () => pg.waitForTimeout(250);
const have = (cmd) => spawnSync('which', [cmd]).status === 0;
const pdftext = (path) => spawnSync('pdftotext', ['-layout', path, '-'], { encoding: 'utf8' }).stdout.replace(/\s+/g, ' '); // one line of single spaces: a long address may wrap on the page
const pdfinfo = (path) => spawnSync('pdfinfo', [path], { encoding: 'utf8' }).stdout;
const qpdfOk = (path) => { const r = spawnSync('qpdf', ['--check', path], { encoding: 'utf8' }); return r.status === 0 && /No syntax or stream encoding errors/.test(r.stdout); };
const toastText = () => pg.locator('#toastRoot').innerText();
const clearToasts = () => ev(() => { document.querySelector('#toastRoot').innerHTML = ''; });
const grab = async (name, click, ms = 15000) => { const [dl] = await Promise.all([pg.waitForEvent('download', { timeout: ms }).catch(() => null), click()]); if (!dl) return null; const path = `${SP}/${name}`; await dl.saveAs(path); return { path, file: dl.suggestedFilename() }; };
const preview = () => ev(() => document.getElementById('rcPreview').src);
const previewReady = () => pg.waitForFunction(() => { const i = document.getElementById('rcPreview'); return i && i.src.startsWith('data:image/png') && i.naturalWidth === 840; }, null, { timeout: 8000 });
const changed = (was) => pg.waitForFunction((w) => document.getElementById('rcPreview').src !== w, was, { timeout: 8000 });
/** A PNG as base64: a logo of the given size, plain or full of noise. */
const makePng = (w, h, noise) => ev(({ w, h, noise }) => {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d');
  if (noise) { const d = x.createImageData(w, h); for (let i = 0; i < d.data.length; i += 4) { d.data[i] = Math.random() * 255; d.data[i + 1] = Math.random() * 255; d.data[i + 2] = Math.random() * 255; d.data[i + 3] = 255; } x.putImageData(d, 0, 0); }
  else { x.fillStyle = '#7c2d12'; x.fillRect(0, 0, w, h); x.fillStyle = '#fde68a'; x.font = `800 ${h * 0.6}px sans-serif`; x.textAlign = 'center'; x.fillText('SSR', w / 2, h * 0.7); }
  return c.toDataURL('image/png').split(',')[1];
}, { w, h, noise });
const settings = () => ev(async () => { const { S } = await import('./js/store.js'); return { ...S.settings, lock: null }; });
const openLetterhead = async () => { await pg.click('#hdr [data-act=settings]'); await pg.waitForSelector('[data-act=setReceipt]'); await pg.click('[data-act=setReceipt]'); await pg.waitForSelector('#rcPreview'); await previewReady(); };
const closeAll = async () => { for (let i = 0; i < 4; i++) { await ev(async () => { const { closeSheet } = await import('./js/ui.js'); closeSheet(); }); await pg.waitForTimeout(120); } };
const PDF_TOOLS = have('pdftotext') && have('pdfinfo') && have('qpdf');

// 1 the Settings row
await pg.click('#hdr [data-act=settings]'); await pg.waitForSelector('[data-act=setReceipt]');
const row = await pg.locator('[data-act=setReceipt]').innerText();
check('Settings has a "Receipts and letterhead" row that invites you to fill it in', /Receipts and letterhead/.test(row) && /Add your logo, phone and address/.test(row), row);

// 2 the screen and its live preview
await pg.click('[data-act=setReceipt]'); await pg.waitForSelector('#rcPreview'); await previewReady();
check('the screen has a title, and a preview that is the real receipt (840 px wide) with a text alternative', /Receipts and letterhead/.test(await pg.locator('#sheetTitle').innerText()) && /Preview of a receipt/.test(await ev(() => document.getElementById('rcPreview').alt)));
check('the fields are labelled for screen readers', await pg.getByLabel('Phone on receipts').count() === 1 && await pg.getByLabel('Address').count() === 1 && await pg.getByLabel('Footer note').count() === 1);
const before = await preview();
await pg.getByLabel('Phone on receipts').fill('98200 12345'); await changed(before);
check('typing a phone number redraws the preview', (await preview()) !== before);
const addr = 'Shop 4, Station Road, Near Railway Station, Kalyan (W) 421301';
await pg.getByLabel('Address').fill(addr);
const note = 'Fees once paid are not refundable.';
const noteBox = pg.getByLabel('Footer note'); await noteBox.click(); await noteBox.pressSequentially(note, { delay: 12 });
check('typing keeps the cursor in the box and every letter', await noteBox.inputValue() === note && await ev(() => document.activeElement && document.activeElement.name) === 'receiptNote');
check('nothing is saved while typing', (await settings()).hallPhone === '' && (await settings()).receiptNote === '');
await pg.waitForTimeout(500); await previewReady();

// 3 the logo: a good picture, a file that is not a picture, a picture full of noise, remove, again
let was = await preview();
await pg.setInputFiles('#rcFile', { name: 'logo.png', mimeType: 'image/png', buffer: Buffer.from(await makePng(600, 400, false), 'base64') });
await pg.waitForFunction(() => /Logo ready/.test(document.querySelector('#toastRoot').innerText)); await changed(was);
check('a logo picture is accepted and shown in the box and in the preview', await pg.locator('#rcLogoBox img[alt="Your logo"]').count() === 1 && await pg.locator('[data-act=rcClearLogo]').count() === 1);
const logo1 = await ev(() => document.querySelector('#rcLogoBox img').src);
const dims = await ev((src) => new Promise((res) => { const i = new Image(); i.onload = () => res([i.naturalWidth, i.naturalHeight]); i.src = src; }), logo1);
check('it was made small: 240 px on the long side, same shape', dims[0] === 240 && dims[1] === 160, dims.join('x'));
await clearToasts(); was = await preview();
await pg.setInputFiles('#rcFile', { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('not a picture') });
await pg.waitForFunction(() => /Choose a picture file/.test(document.querySelector('#toastRoot').innerText));
check('a file that is not a picture is refused with a plain message, and the logo stays', (await ev(() => document.querySelector('#rcLogoBox img').src)) === logo1);
await clearToasts();
await pg.setInputFiles('#rcFile', { name: 'photo.png', mimeType: 'image/png', buffer: Buffer.from(await makePng(900, 900, true), 'base64') });
await pg.waitForFunction(() => /Logo ready/.test(document.querySelector('#toastRoot').innerText));
const noisy = await ev(() => document.querySelector('#rcLogoBox img').src);
check('a big, noisy picture is shrunk until it is light (under 90,000 characters)', noisy.startsWith('data:image/png') && noisy.length <= 90000 && noisy !== logo1, String(noisy.length));
await pg.click('[data-act=rcClearLogo]'); await settle();
check('Remove clears the logo box', await pg.locator('#rcLogoBox img').count() === 0 && await pg.locator('[data-act=rcClearLogo]').count() === 0);
await pg.setInputFiles('#rcFile', { name: 'logo.png', mimeType: 'image/png', buffer: Buffer.from(await makePng(600, 400, false), 'base64') }); await settle(); await clearToasts();
check('still nothing saved before Save (phone, address, note and logo)', JSON.stringify(Object.values((({ hallPhone, hallAddress, receiptNote, hallLogo }) => ({ hallPhone, hallAddress, receiptNote, hallLogo }))(await settings()))) === '["","","",""]');

// 4 a sample PDF from the typed (not yet saved) text
if (PDF_TOOLS) {
  const sample = await grab('rc-sample.pdf', () => pg.click('[data-act=rcSamplePdf]'));
  check('"Save a sample receipt as PDF" downloads a PDF', !!sample && sample.file === 'Sample-receipt.pdf', sample ? sample.file : 'no download');
  const t = sample ? pdftext(sample.path) : '';
  check('the sample is a valid PDF and carries the text typed above, before saving', !!sample && qpdfOk(sample.path) && t.includes('Phone 98200 12345') && t.includes(addr) && t.includes(note), t.slice(0, 300));
}

// 5 Save, then the hub and History
await clearToasts(); await pg.click('form[data-form=setReceipt] .btn-p'); await pg.waitForFunction(() => /Saved/.test(document.querySelector('#toastRoot').innerText));
const st = await settings();
check('Save keeps the phone, the address (one line), the footer note and the logo', st.hallPhone === '98200 12345' && st.hallAddress === addr && st.receiptNote === note && st.hallLogo.startsWith('data:image/png') && st.hallLogo.length <= 90000, JSON.stringify([st.hallPhone, st.hallAddress, st.receiptNote, st.hallLogo.slice(0, 20)]));
await settle();
check('it goes back to Settings, whose row now lists what is set', /Logo · 98200 12345 · address · footer note/.test(await pg.locator('[data-act=setReceipt]').innerText()));
const last = await ev(async () => { const { ledger } = await import('./js/store.js'); const e = ledger.tail.filter((x) => x.op === 'settings').at(-1); return e && e.text; });
check('History records it as one step: "Receipt letterhead updated"', last === 'Receipt letterhead updated', String(last));
await pg.click('#sheetRoot [data-act=openHistory]'); await pg.waitForSelector('#sheetRoot details[data-hk]'); await settle();
const hrow = pg.locator('#sheetRoot details', { hasText: 'Receipt letterhead updated' }).first();
await hrow.locator('summary').click(); await hrow.locator('ul li').first().waitFor({ state: 'visible' });
const hist = await hrow.innerText(), histAll = await pg.locator('#sheetRoot .sheet').innerText();
check('History says what changed in words: the phone, and the logo as "a picture", not a wall of code', /Phone on receipts/.test(hist) && /98200 12345/.test(hist) && /Logo on receipts/.test(hist) && /a picture/.test(hist) && !/data:image/.test(histAll), hist.slice(0, 300));
await closeAll();

// 6 real receipts: a payment with a bank reference and a payer, for a student whose name is in Devanagari
const rec = await ev(async () => {
  const { S, mutate } = await import('./js/store.js'), ops = await import('./js/ops.js'), { curYm, ymRunsLabel } = await import('./js/util.js');
  const s = S.students.find((x) => x.status === 'ACTIVE'); mutate(() => { s.name = 'अनिता देशमुख'; });
  const p = ops.recordPayment(s.id, { amount: 1250, mode: 'UPI', months: [curYm()], ref: '412345678901', payer: 'Rakesh Deshmukh' }); return { sid: s.id, pid: p.id, no: p.receiptNo, hall: S.settings.hallName, months: ymRunsLabel(p.months) };
});
await ev(async (r) => { const { actions } = await import('./js/ui.js'); actions.openStudent({ id: r.sid }); }, rec); await pg.waitForSelector('#sheetRoot [data-act=receiptPdf]');
const pdf1 = await grab('rc-profile.pdf', () => pg.locator(`#sheetRoot [data-act=receiptPdf][data-pid="${rec.pid}"]`).click());
check('the PDF button on a payment row downloads Receipt-<number>.pdf', !!pdf1 && pdf1.file === `Receipt-${rec.no}.pdf`, pdf1 ? pdf1.file : 'no download');
const head = pdf1 ? readFileSync(pdf1.path).subarray(0, 8).toString('latin1') : '';
check('and it is a PDF file', head.startsWith('%PDF-1.4'), head);
if (PDF_TOOLS && pdf1) {
  const t = pdftext(pdf1.path), info = pdfinfo(pdf1.path);
  check('qpdf finds nothing wrong with the receipt', qpdfOk(pdf1.path));
  check('one A5 page, titled with the receipt and the student, authored by the hall', /Pages:\s+1/.test(info) && /Page size:\s+419\.53 x 595\.28/.test(info) && info.includes(`Fee receipt ${rec.no} - अनिता देशमुख`) && /Author:\s+Saavli Study Room/.test(info), info);
  for (const [what, w] of [['the hall', 'Saavli Study Room'], ['the phone', 'Phone 98200 12345'], ['the address', addr], ['the footer note', note], ['the receipt number', rec.no], ['the student (Devanagari)', 'अनिता देशमुख'], ['the amount with the rupee sign', '₹1,250'],
    ['the amount in words', 'Rupees One Thousand Two Hundred Fifty Only'], ['the bank reference', '412345678901'], ['who paid', 'Rakesh Deshmukh'], ['the title', 'FEE RECEIPT'], ['the month it pays for', rec.months], ['the ledger seal', 'Ledger seal']]) check(`the PDF text has ${what}`, t.includes(w), `"${w}" in ${t.slice(0, 400)}`);
}
// the image share still works, unchanged in size
const shareBtn = pg.locator(`#sheetRoot [data-act=receiptShare][aria-label="Share receipt"][data-pid="${rec.pid}"]`); await shareBtn.waitFor(); // the payment row's own button (the header has a WhatsApp one for the same receipt)
const png = await grab('rc-profile.png', () => shareBtn.click());
const pngW = png ? readFileSync(png.path).readUInt32BE(16) : 0;
check('the receipt image is still shared as a PNG, 840 px wide', !!png && png.file === `Receipt-${rec.no}.png` && pngW === 840, png ? `${png.file} ${pngW}` : 'no download');
await closeAll();

// 7 the Fees tab's recent receipts
await ev(() => window.saavli.go('fees')); await settle();
await pg.waitForSelector(`#main [data-act=receiptPdf][data-pid="${rec.pid}"]`, { timeout: 5000 }).catch(() => {});
const feesBtn = pg.locator(`#main [data-act=receiptPdf][data-pid="${rec.pid}"]`);
if (await feesBtn.count()) { const d = await grab('rc-fees.pdf', () => feesBtn.click()); check('the Fees tab has the same PDF button on recent receipts', !!d && d.file === `Receipt-${rec.no}.pdf`, d ? d.file : 'no download'); }
else check('the Fees tab has the same PDF button on recent receipts', false, 'no button for the newest receipt');

// 8 the payment sheet right after collecting
await pg.click('[data-act=feeView][data-v=list]'); await settle(); await pg.click('[data-act=feeFilter][data-f=ARREARS]'); await settle(); // the list has a Collect button on each student; the seat map does not
await pg.locator('#feeBody [data-act=collectFee]').first().click(); await pg.waitForSelector('form[data-form=collect]');
await ev(() => document.querySelector('form[data-form=collect]').requestSubmit()); await pg.waitForSelector('#sheetRoot [data-act=receiptPdf]');
const labels = await pg.locator('#sheetRoot .btn-block').allInnerTexts();
check('the "Payment recorded" sheet offers the image, the PDF and the WhatsApp text, in that order', /Share receipt image/.test(labels[0]) && /Share receipt as PDF/.test(labels[1]) && /Send receipt as WhatsApp text/.test(labels[2]), labels.join(' | '));
const pdf2 = await grab('rc-collect.pdf', () => pg.click('#sheetRoot [data-act=receiptPdf]'));
check('its PDF button downloads a receipt PDF', !!pdf2 && /^Receipt-SR-\d+\.pdf$/.test(pdf2.file), pdf2 ? pdf2.file : 'no download');
await closeAll();

// 9 a voided receipt and a hall with no letterhead details, made straight from the code
const make = (over, void_) => ev(async ({ sid, pid, over, void_ }) => {
  const R = await import('./js/views/receipt.js'), { S } = await import('./js/store.js'), s = S.students.find((x) => x.id === sid), p = { ...s.payments.find((x) => x.id === pid), voided: !!void_ };
  const pdf = await R.receiptPdf(s, p, { over, sample: false }); let bin = ''; for (let i = 0; i < pdf.data.length; i += 8192) bin += String.fromCharCode(...pdf.data.subarray(i, i + 8192)); return btoa(bin);
}, { sid: rec.sid, pid: rec.pid, over, void_ });
if (PDF_TOOLS) {
  const vPath = `${SP}/rc-void.pdf`, bPath = `${SP}/rc-bare.pdf`;
  writeFileSync(vPath, Buffer.from(await make(null, true), 'base64')); writeFileSync(bPath, Buffer.from(await make({ hallPhone: '', hallAddress: '', receiptNote: '', hallLogo: '', regNo: '' }, false), 'base64'));
  const v = pdftext(vPath), bare = pdftext(bPath);
  check('a voided receipt says "Amount (cancelled)" and has no amount in words', qpdfOk(vPath) && v.includes('Amount (cancelled)') && !/Rupees .* Only/.test(v), v.slice(0, 400));
  check('a hall with no letterhead details gets a plain receipt: no phone, no address, no note, but the amount in words', qpdfOk(bPath) && !/Phone/.test(bare) && !bare.includes(addr) && !bare.includes(note) && /Rupees One Thousand Two Hundred Fifty Only/.test(bare), bare.slice(0, 400));
}

// 11 a browser that cannot draw rounded corners still makes the receipt; a browser that cannot make the picture says so instead of doing nothing
await ev(() => { window.__keep = { rr: CanvasRenderingContext2D.prototype.roundRect, blob: HTMLCanvasElement.prototype.toBlob, data: CanvasRenderingContext2D.prototype.getImageData }; CanvasRenderingContext2D.prototype.roundRect = undefined; });
const squared = await ev(async ({ sid, pid }) => { const R = await import('./js/views/receipt.js'), { S } = await import('./js/store.js'), s = S.students.find((x) => x.id === sid), cv = await R.renderReceipt(s, s.payments.find((x) => x.id === pid)); return [cv.width, cv.height]; }, rec);
check('without rounded-corner support (older iPhones) the receipt is still drawn, 840 px wide', squared[0] === 840 && squared[1] > 600, squared.join('x'));
await ev(() => { CanvasRenderingContext2D.prototype.roundRect = window.__keep.rr; });
await ev(async (r) => { const { actions } = await import('./js/ui.js'); actions.openStudent({ id: r.sid }); }, rec);
const shareBtn2 = pg.locator(`#sheetRoot [data-act=receiptShare][aria-label="Share receipt"][data-pid="${rec.pid}"]`); await shareBtn2.waitFor();
await clearToasts(); await ev(() => { HTMLCanvasElement.prototype.toBlob = function (cb) { cb(null); }; });
const none1 = await grab('rc-none.png', () => shareBtn2.click(), 2500);
await pg.waitForFunction(() => /could not make the receipt image/.test(document.querySelector('#toastRoot').innerText), null, { timeout: 5000 }).catch(() => {});
check('when the picture cannot be made, the image button says so and saves nothing', none1 === null && /could not make the receipt image/.test(await toastText()), `${none1 && none1.file} | ${await toastText()}`);
await ev(() => { HTMLCanvasElement.prototype.toBlob = window.__keep.blob; });
await clearToasts(); await ev(() => { CanvasRenderingContext2D.prototype.getImageData = function () { throw new Error('no pixels'); }; });
const none2 = await grab('rc-none.pdf', () => pg.locator(`#sheetRoot [data-act=receiptPdf][data-pid="${rec.pid}"]`).click(), 2500);
await pg.waitForFunction(() => /could not make the PDF/.test(document.querySelector('#toastRoot').innerText), null, { timeout: 5000 }).catch(() => {});
check('when the PDF cannot be made, the PDF button says so and saves nothing', none2 === null && /could not make the PDF/.test(await toastText()), `${none2 && none2.file} | ${await toastText()}`);
await ev(() => { CanvasRenderingContext2D.prototype.getImageData = window.__keep.data; });
const again = await grab('rc-again.png', () => shareBtn2.click());
check('and both work again as soon as the browser can', !!again && again.file === `Receipt-${rec.no}.png`, again ? again.file : 'no download');
await closeAll();

// 10 sizes, and the search palette
for (const [w, h] of [[320, 700], [1100, 800]]) {
  await pg.setViewportSize({ width: w, height: h }); await openLetterhead();
  const over = await ev(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), sheetOver = await ev(() => { const s = document.querySelector('#sheetRoot .sheet'); return s.scrollWidth - s.clientWidth; });
  check(`no sideways scroll at ${w} px`, over <= 0 && sheetOver <= 0, `${over} / ${sheetOver}`); await closeAll();
}
await pg.setViewportSize({ width: 390, height: 844 });
await pg.keyboard.press('Control+k'); await pg.waitForSelector('#palInput'); await pg.fill('#palInput', 'letterhead'); await settle();
check('search finds "Receipts: letterhead, logo and footer note"', /letterhead/i.test(await pg.locator('#palList').innerText()));
await pg.keyboard.press('Enter'); await pg.waitForSelector('#rcPreview'); await previewReady();
check('and opens the screen', /Receipts and letterhead/.test(await pg.locator('#sheetTitle').innerText()));
await closeAll();
summary(errs); await b.close();
