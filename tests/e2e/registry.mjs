// Feature modules plug into Today and the search palette through the registry; a faulty one never breaks either screen.
import { launch, URL_, check, summary, SP } from './lib.mjs';
const { b, pg, errs } = await launch({ w: 1100, h: 900 });
await pg.goto(URL_, { waitUntil: 'networkidle' }); await pg.click('[data-act=loadDemo]'); await pg.waitForTimeout(900);

await pg.evaluate(() => {
  const { registry } = window.saavli;
  registry.register('attention', { id: 'e2e-good', order: 500, provide: () => [{ tone: 'warn', icon: 'clock', title: 'E2E module item', text: 'Added by a feature module.', act: 'openHistory', btn: 'Show it' }] });
  registry.register('attention', { id: 'e2e-broken', order: 1, provide: () => { throw new Error('module exploded'); } });
  registry.register('attention', { id: 'e2e-malformed', order: 2, provide: () => [{ tone: 'warn', title: 'No icon, no button' }] });
  registry.register('commands', { id: 'e2e-cmd', provide: () => [{ label: 'E2E module command', icon: 'sparkles', words: 'zzqq', run: () => { window.__ran = (window.__ran || 0) + 1; } }] });
  registry.register('commands', { id: 'e2e-broken-cmd', provide: () => { throw new Error('command module exploded'); } });
  window.saavli.go('today');
});
await pg.waitForTimeout(400);

const main = () => pg.locator('#main').innerText();
let t = await main();
check('Today still renders with a broken module registered', /Needs your attention/i.test(t) && /Hall right now/i.test(t) && /Quick actions/i.test(t));
check('the module\'s item is on Today, after the built-in ones', /E2E module item/.test(t) && t.indexOf('E2E module item') > t.indexOf('Needs your attention'));
check('the malformed item was left out', !/No icon, no button/.test(t));
const faults = await pg.evaluate(() => window.saavli.registry.faults.map((f) => `${f.id}: ${f.message}`));
check('both faults are recorded for diagnostics', faults.some((f) => /e2e-broken: failed: module exploded/.test(f)) && faults.some((f) => /e2e-malformed: item 1 dropped/.test(f)), faults.join(' | '));
check('and logged once each in the console, not on every repaint', errs.filter((e) => /feature "e2e-broken" \(attention\)/.test(e)).length === 1, errs.join(' | '));

await pg.click('#main [data-act=openHistory]:has-text("Show it")'); await pg.waitForSelector('#sheetRoot >> text=History');
check('the item\'s button runs the action the module named', await pg.locator('#sheetRoot').innerText().then((x) => /History/.test(x)));
await pg.keyboard.press('Escape'); await pg.waitForTimeout(300);

await pg.keyboard.press('Control+k'); await pg.waitForSelector('#palInput');
await pg.fill('#palInput', 'zzqq'); await pg.waitForTimeout(150);
const list = await pg.locator('#palList').innerText();
check('the palette lists the module\'s command', /E2E module command/.test(list), list);
await pg.keyboard.press('Enter'); await pg.waitForTimeout(250);
check('choosing it runs it', await pg.evaluate(() => window.__ran) === 1);
await pg.keyboard.press('Control+k'); await pg.waitForSelector('#palInput'); await pg.fill('#palInput', 'admit'); await pg.waitForTimeout(150);
check('built-in commands still work beside a broken module', /Admit a student/.test(await pg.locator('#palList').innerText()));
await pg.keyboard.press('Escape'); await pg.waitForTimeout(200);

await pg.evaluate(() => { window.saavli.registry.unregister('attention', 'e2e-good'); window.saavli.go('today'); });
await pg.waitForTimeout(300);
check('removing the contribution removes its item', !/E2E module item/.test(await main()));

// the expected warnings are part of what was just tested; anything else is still reported
const expected = errs.filter((e) => /feature "e2e-/.test(e)).length; errs.splice(0, errs.length, ...errs.filter((e) => !/feature "e2e-/.test(e)));
check('exactly the expected module warnings were logged (one per fault)', expected === 3, String(expected));
await pg.screenshot({ path: `${SP}/registry.png` });
summary(errs); await b.close();
