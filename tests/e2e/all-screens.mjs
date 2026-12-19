import { launch, URL_, check, summary, ORIGIN, SP, SITE } from './lib.mjs';
const TABS = ['today', 'seats', 'students', 'fees', 'calendar', 'revenue'];
const SHEETS = [
  ['openSeat', { seat: 7 }], ['openStudent', 'FIRST'], ['collectFee', {}], ['admit', {}], ['findSeat', {}], ['repack', {}], ['msgStudio', {}],
  ['rollCall', {}], ['rollCall', { tab: 'radar' }], ['openDayClose', {}], ['openDay', { date: 'TODAY' }], ['settings', {}], ['openData', {}], ['setHall', {}], ['setPay', {}], ['setRates', {}], ['setTeam', {}], ['setLook', {}], ['setSecurity', {}], ['setAbout', {}], ['seatSticker', { seat: 3 }], ['waitAdd', {}],
];
let allErrs = [];
for (const [w, h] of [[390, 844], [1280, 800]]) {
  const { b, pg, errs } = await launch({ w, h });
  await pg.goto(URL_, { waitUntil: 'networkidle' }); await pg.click('[data-act=loadDemo]'); await pg.waitForTimeout(900);
  for (const dark of [false, true]) {
    if (dark !== await pg.evaluate(() => document.documentElement.classList.contains('dark'))) { await pg.evaluate(() => document.querySelector('#hdr [data-act=toggleTheme]').click()); await pg.waitForTimeout(400); }
    const tag = `${w}${dark ? 'd' : 'l'}`;
    for (const t of TABS) {
      await pg.evaluate((x) => window.saavli.go(x), t); await pg.waitForTimeout(450);
      const ov = await pg.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      check(`[${tag}] ${t}: no horizontal overflow`, ov <= 1, `overflow ${ov}px`);
      if (t === 'revenue') await pg.screenshot({ path: `${SP}/rev_${tag}.png` });
    }
    await pg.evaluate(() => window.saavli.go('today'));
    for (const [name, arg] of SHEETS) {
      const a = typeof arg === 'string' || arg.date === 'TODAY' ? await pg.evaluate((x) => ({ id: window.saavli.S.students.find((s) => s.status === 'ACTIVE').id, date: new Date().toLocaleDateString('en-CA') }), 0) : null;
      const d = arg === 'FIRST' ? { id: a.id } : arg.date === 'TODAY' ? { date: a.date } : arg;
      await pg.evaluate(async ([n, dd]) => { const { actions } = await import('./js/ui.js'); actions[n](dd); }, [name, d]); await pg.waitForTimeout(350);
      const r = await pg.evaluate(() => { const s = document.querySelector('#sheetRoot .sheet'); return s ? { has: true, over: s.scrollWidth - s.clientWidth } : { has: false }; });
      check(`[${tag}] sheet ${name}${arg && arg.tab ? ':' + arg.tab : ''} opens, fits`, r.has && r.over <= 1, JSON.stringify(r));
      if (dark && w === 390 && ['collectFee', 'setRates', 'msgStudio'].includes(name)) await pg.screenshot({ path: `${SP}/sheet_${name}_${tag}.png` });
      await pg.keyboard.press('Escape'); await pg.waitForTimeout(150);
      if (await pg.locator('#sheetRoot .sheet').count()) await pg.evaluate(async () => { const { closeSheet } = await import('./js/ui.js'); closeSheet(); });
    }
  }
  // accessibility: every button / input has a name
  const bad = await pg.evaluate(() => [...document.querySelectorAll('button, [role=button]')].filter((e) => e.offsetParent && !(e.textContent.trim() || e.getAttribute('aria-label') || e.getAttribute('title'))).map((e) => e.outerHTML.slice(0, 90)));
  check(`[${w}] every visible button has a name`, bad.length === 0, bad.slice(0, 3).join(' | '));
  allErrs = allErrs.concat(errs); await b.close();
}
summary(allErrs);
