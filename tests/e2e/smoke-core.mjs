import { launch, URL_, SP, summary, step, pageToday } from './lib.mjs';
const { b, pg, errs } = await launch({ w: 390, h: 1500 });
const DAY = await pageToday(pg);
await pg.goto(URL_, { waitUntil: 'networkidle' });
await pg.evaluate(async () => { const { buildDemo } = await import('./js/demo.js'); const { replaceState } = await import('./js/store.js'); replaceState(buildDemo()); const { closeSheet } = await import('./js/ui.js'); closeSheet(); });
await step('students tab', async () => { await pg.click('#bnav [data-tab=students]'); await pg.waitForSelector('#stuBody .card'); await pg.screenshot({ path: `${SP}/stu_list.png` }); });
await step('open profile', async () => { await pg.click('#stuBody button[data-act=openStudent]'); await pg.waitForSelector('#sheetRoot .sheet'); await pg.waitForTimeout(300); await pg.screenshot({ path: `${SP}/stu_profile.png` }); });
await step('close sheet via X', async () => { await pg.click('#sheetRoot [data-act=closeSheet]'); await pg.waitForSelector('#sheetRoot .sheet', { state: 'detached' }); });
await step('fees tab', async () => { await pg.click('#bnav [data-tab=fees]'); await pg.click('[data-act=feeView][data-v=list]'); await pg.waitForSelector('#feeBody .card'); await pg.screenshot({ path: `${SP}/fees_tab.png` }); });
let before = 0;
await step('collect flow', async () => {
  before = await pg.evaluate(() => window.saavli.S.students.reduce((a, s) => a + s.payments.length, 0));
  await pg.click('#feeBody [data-act=collectFee]'); await pg.waitForSelector('form[data-form=collect]'); await pg.waitForTimeout(200); await pg.screenshot({ path: `${SP}/collect.png` });
  await pg.click('form[data-form=collect] button.btn-p'); await pg.waitForSelector('text=Payment recorded'); await pg.waitForTimeout(200); await pg.screenshot({ path: `${SP}/collect_done.png` });
  const after = await pg.evaluate(() => window.saavli.S.students.reduce((a, s) => a + s.payments.length, 0));
  if (after !== before + 1) throw new Error(`payments ${before} -> ${after}`);
});
await step('admit flow', async () => {
  await pg.click('#sheetRoot [data-act=closeSheet]').catch(() => {}); await pg.click('#bnav [data-tab=students]');
  const n0 = await pg.evaluate(() => window.saavli.S.students.length);
  await pg.click('#hdr [data-act=admit]'); await pg.waitForSelector('form[data-form=admit]');
  await pg.fill('input[name=name]', 'Test Student'); await pg.fill('input[name=phone]', '9876501234');
  await pg.selectOption('select[name=start0]', '18'); await pg.selectOption('select[name=end0]', '22'); await pg.waitForTimeout(200);
  await pg.screenshot({ path: `${SP}/admit.png` });
  await pg.click('form[data-form=admit] > button.btn-p'); await pg.waitForSelector('text=The seat is booked');
  const n1 = await pg.evaluate(() => window.saavli.S.students.length); if (n1 !== n0 + 1) throw new Error(`students ${n0} -> ${n1}`);
  await pg.screenshot({ path: `${SP}/admit_done.png` });
});
summary(errs); await b.close();
