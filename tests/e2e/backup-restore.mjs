import fs from 'node:fs';
import { launch, URL_, check, summary, ORIGIN, SP, SITE } from './lib.mjs';
import { fileURLToPath } from 'node:url';
const FIXTURE = fileURLToPath(new URL('../fixtures/v3-sample.json', import.meta.url));
const { b, pg, errs } = await launch({ w: 390, h: 844 });
await pg.goto(URL_, { waitUntil: 'networkidle' });
await pg.click('[data-act=loadDemo]'); await pg.waitForTimeout(1200);
const prompt = async (v) => { await pg.waitForSelector('#dialogRoot input[name=v]'); await pg.fill('#dialogRoot input[name=v]', v); await pg.click('#dialogRoot button[type=submit]'); await pg.waitForTimeout(150); };
const n0 = await pg.evaluate(() => window.saavli.S.students.length), name0 = await pg.evaluate(() => window.saavli.S.students[0].name);
await pg.click('#hdr [data-act=settings]'); await pg.click('[data-act=openData]'); await pg.waitForSelector('text=Last backup');
await pg.waitForTimeout(500); await pg.screenshot({ path: `${SP}/data.png` });
check('snapshots listed', await pg.locator('[data-act=snapRestore]').count() >= 1);
// plain backup download
const [dl] = await Promise.all([pg.waitForEvent('download'), pg.click('[data-act=backupDownload]')]);
const plainPath = `${SP}/plain-backup.json`; await dl.saveAs(plainPath);
const plain = JSON.parse(fs.readFileSync(plainPath, 'utf8'));
check('plain backup file name', /backup-\d{4}-\d{2}-\d{2}\.json$/.test(dl.suggestedFilename()), dl.suggestedFilename());
check('backup holds all students, no PIN data', plain.students.length === n0 && plain.settings.lock === null && plain.app === 'saavli-pwa' && plain.schema >= 13);
check('lastBackupDate recorded', await pg.evaluate(() => window.saavli.S.settings.lastBackupDate === new Date().toLocaleDateString('en-CA')));
// encrypted backup
await pg.click('[data-act=backupEncrypted]'); await prompt('abc'); check('short password refused', (await pg.locator('#toastRoot').innerText()).includes('6 characters'));
const [dl2] = await Promise.all([pg.waitForEvent('download'), (async () => { await pg.click('[data-act=backupEncrypted]'); await prompt('secret-pass'); await prompt('secret-pass'); })()]);
const encPath = `${SP}/enc-backup.txt`; await dl2.saveAs(encPath); const encText = fs.readFileSync(encPath, 'utf8');
check('encrypted file is opaque', JSON.parse(encText).saavli === 'enc1' && !encText.includes(name0) && !encText.includes('students'));
// erase everything, then restore the plain one
await pg.click('[data-act=eraseAll]'); await prompt('nope'); check('erase needs the exact word', await pg.evaluate(() => window.saavli.S.students.length) === n0);
await pg.click('[data-act=eraseAll]'); await prompt('erase'); await pg.waitForTimeout(600);
check('erase clears students, keeps settings', await pg.evaluate(() => window.saavli.S.students.length === 0 && window.saavli.S.settings.hallName.length > 0 && window.saavli.S.settings.demo === false));
await pg.click('#hdr [data-act=settings]'); await pg.click('[data-act=openData]');
const pick = async (path) => { const [fc] = await Promise.all([pg.waitForEvent('filechooser'), pg.click('#sheetRoot [data-act=restorePick]')]); await fc.setFiles(path); };
await pick(plainPath); await pg.waitForSelector('text=Restore this backup?'); await pg.screenshot({ path: `${SP}/restore_preview.png` });
check('preview counts students', (await pg.locator('#sheetRoot .sheet').innerText()).includes('Active students'));
await pg.click('[data-act=restoreApply]'); await pg.waitForTimeout(800);
check('plain restore brings everyone back', await pg.evaluate(() => window.saavli.S.students.length) === n0);
// encrypted restore: wrong password, then right
await pg.click('#hdr [data-act=settings]'); await pg.click('[data-act=openData]');
await pick(encPath); await prompt('wrong-pass'); await pg.waitForTimeout(400);
check('wrong password refused', (await pg.locator('#toastRoot').innerText()).includes('Wrong password'));
await pick(encPath); await prompt('secret-pass'); await pg.waitForSelector('text=Restore this backup?');
await pg.click('[data-act=restoreApply]'); await pg.waitForTimeout(800);
check('encrypted restore works', await pg.evaluate(() => window.saavli.S.students.length) === n0);
// V3 file restore
await pg.click('#hdr [data-act=settings]'); await pg.click('[data-act=openData]');
await pick(FIXTURE); await pg.waitForSelector('text=Restore this backup?');
check('V3 file recognised', (await pg.locator('#sheetRoot .sheet').innerText()).includes('older Saavli V3 backup'));
await pg.screenshot({ path: `${SP}/restore_v3.png` });
await pg.click('[data-act=restoreApply]'); await pg.waitForTimeout(900);
check('V3 restore converts 85 students', await pg.evaluate(() => window.saavli.S.students.length) === 85);
await pg.evaluate(() => window.saavli.go('fees')); await pg.waitForTimeout(500);
check('fees screen renders V3 data', (await pg.locator('#main').innerText()).length > 200);
// junk file
fs.writeFileSync(`${SP}/junk.json`, '{not json');
await pg.click('#hdr [data-act=settings]'); await pg.click('[data-act=openData]'); await pick(`${SP}/junk.json`); await pg.waitForTimeout(400);
check('junk file refused politely', (await pg.locator('#toastRoot').innerText()).includes('not a Saavli backup'));
// snapshot restore
await pg.waitForTimeout(500);
await pg.click('[data-act=snapRestore] >> nth=0'); await pg.waitForSelector('#dialogRoot form'); await pg.click('#dialogRoot button[type=submit]'); await pg.waitForTimeout(900);
check('snapshot restore works', await pg.evaluate(() => window.saavli.S.students.length) > 0);
summary(errs); await b.close();
