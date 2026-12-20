import { execSync } from 'node:child_process';
import { launch, URL_, check, summary, ORIGIN, SP, SITE, have } from './lib.mjs';
const poppler = have('pdftotext') && have('pdfinfo') && have('pdftoppm'); // poppler-utils; without it the PDF checks are skipped
if (!poppler) console.log('NOTE  poppler-utils not installed: PDF text and page-count checks skipped');
const { b, pg, errs } = await launch({ w: 390, h: 844 });
await pg.goto(URL_, { waitUntil: 'networkidle' });
await pg.click('[data-act=loadDemo]'); await pg.waitForTimeout(1000);
await pg.evaluate(() => window.saavli.go('revenue')); await pg.waitForTimeout(600);
await pg.click('#main [data-act=rvExport]'); await pg.waitForSelector('#sheetRoot .sheet'); await pg.click('#sheetRoot [data-act=printReport]'); await pg.waitForTimeout(300);
const rep = await pg.locator('#printRoot').innerText();
check('report rendered into the print area', rep.includes('Monthly report') && rep.includes('Fees received') && rep.includes('Pending dues'));
check('window.print was called', await pg.evaluate(() => window.__printed >= 1));
await pg.pdf({ path: `${SP}/report.pdf`, format: 'A4', printBackground: true, margin: { top: '12mm', bottom: '12mm', left: '12mm', right: '12mm' } });
if (poppler) {
  const txt = execSync(`pdftotext -layout ${SP}/report.pdf -`).toString();
  check('PDF has the report and none of the app chrome', txt.includes('Monthly report') && !txt.includes('Quick actions') && !txt.includes('Search or jump'), txt.slice(0, 200));
  execSync(`pdftoppm -r 60 -png -f 1 -l 1 ${SP}/report.pdf ${SP}/report`);
}
await pg.evaluate(() => dispatchEvent(new Event('afterprint'))); await pg.waitForTimeout(100);
check('print area cleared after printing', (await pg.locator('#printRoot').innerHTML()) === '');
await pg.evaluate(async () => { const { closeSheet } = await import('./js/ui.js'); closeSheet(); }); await pg.waitForTimeout(250);
// stickers
await pg.evaluate(() => window.saavli.go('seats')); await pg.waitForTimeout(400);
await pg.evaluate(async () => { const { actions } = await import('./js/ui.js'); actions.openSeat({ seat: 7 }); }); await pg.waitForTimeout(500);
await pg.click('#sheetRoot [data-act=seatSticker]'); await pg.waitForTimeout(300);
check('sticker sheet shows a QR', await pg.locator('#sheetRoot svg[aria-label="QR code"]').count() === 1);
await pg.screenshot({ path: `${SP}/sticker.png` });
await pg.click('#sheetRoot [data-act=stickersAll]'); await pg.waitForTimeout(300);
check('all 47 stickers rendered', await pg.locator('#printRoot svg[aria-label="QR code"]').count() === 47);
await pg.pdf({ path: `${SP}/stickers.pdf`, format: 'A4', printBackground: true, margin: { top: '10mm', bottom: '10mm', left: '10mm', right: '10mm' } });
if (poppler) {
  const info = execSync(`pdfinfo ${SP}/stickers.pdf`).toString(); const pages = Number((info.match(/Pages:\s+(\d+)/) || [])[1]);
  check('stickers fit a few A4 pages', pages >= 2 && pages <= 6, `pages=${pages}`);
  execSync(`pdftoppm -r 50 -png -f 1 -l 1 ${SP}/stickers.pdf ${SP}/stickers`);
}
const link = await pg.evaluate(() => document.querySelector('#printRoot svg') && 'ok');
// the QR must decode to a link that opens that seat
const url = await pg.evaluate(async () => { const m = await import('./js/views/print.js'); return m.seatUrl(7); });
check('sticker link format', /\?seat=7$/.test(url), url);
summary(errs); await b.close();
