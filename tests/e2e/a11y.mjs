// Accessibility: axe-core (WCAG 2 A/AA and best practice) on every tab and the busiest sheets, in light and dark.
// Needs axe-core:  npm i --no-save axe-core   (or set AXE_PATH to axe.min.js)
import { createRequire } from 'node:module';
import fs from 'node:fs';
import { launch, URL_, check, summary } from './lib.mjs';
const axeSource = fs.readFileSync(process.env.AXE_PATH || createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
const { b, pg, errs } = await launch({ w: 390, h: 844 });
await pg.goto(URL_, { waitUntil: 'networkidle' });
await pg.evaluate(async () => { const { buildDemo } = await import('./js/demo.js'); const { replaceState } = await import('./js/store.js'); replaceState(buildDemo()); });
await pg.evaluate(axeSource); // evaluate is not subject to the page's CSP, addScriptTag is
const scan = () => pg.evaluate(async () => (await axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'best-practice'], resultTypes: ['violations'] })).violations.map((v) => `${v.id}(${v.nodes.length}) e.g. ${v.nodes[0].target.join(' ').slice(0, 70)}`));
const SHEETS = [['student profile', 'openStudent', 'FIRST'], ['collect fees', 'collectFee', {}], ['admit', 'admit', {}], ['settings', 'settings', {}], ['history', 'openHistory', {}],
  ['money outlook: overdue', 'openOutlook', {}], ['money outlook: filtered by age', 'openOutlook', { f: 'old' }], ['money outlook: collection', 'openOutlook', { tab: 'collection' }], ['money outlook: next month', 'openOutlook', { tab: 'next' }]];
for (const dark of [false, true]) {
  const theme = dark ? 'dark' : 'light';
  await pg.evaluate((d) => document.documentElement.classList.toggle('dark', d), dark);
  for (const tab of ['today', 'seats', 'students', 'fees', 'revenue', 'calendar']) {
    await pg.evaluate((t) => window.saavli.go(t), tab); await pg.waitForTimeout(500);
    const v = await scan(); check(`${tab} (${theme}) has no accessibility violations`, v.length === 0, v.join(' | '));
  }
  await pg.evaluate(() => window.saavli.go('today'));
  for (const [name, action, arg] of SHEETS) {
    await pg.evaluate(async ([a, x]) => { const { actions } = await import('./js/ui.js'); const { S } = await import('./js/store.js'); actions[a](x === 'FIRST' ? { id: S.students.find((s) => s.status === 'ACTIVE').id } : x); }, [action, arg]);
    await pg.waitForTimeout(450);
    const v = await scan(); check(`${name} sheet (${theme}) has no accessibility violations`, v.length === 0, v.join(' | '));
    await pg.evaluate(async () => { const { closeSheet } = await import('./js/ui.js'); closeSheet(); }); await pg.waitForTimeout(200);
  }
}
summary(errs); await b.close();
