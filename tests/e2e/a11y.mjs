// Accessibility: axe-core (WCAG 2 A/AA and best practice) on every tab and the busiest sheets, in light and dark.
// Needs axe-core:  npm i --no-save axe-core   (or set AXE_PATH to axe.min.js)
import { createRequire } from 'node:module';
import fs from 'node:fs';
import { launch, URL_, check, summary } from './lib.mjs';
const axeSource = fs.readFileSync(process.env.AXE_PATH || createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
const { b, pg, errs } = await launch({ w: 390, h: 844 });
await pg.goto(URL_, { waitUntil: 'networkidle' });
await pg.evaluate(async () => { const { buildDemo } = await import('./js/demo.js'); const { replaceState, commit } = await import('./js/store.js'); replaceState(buildDemo()); commit('demo'); }); // like loading the demo in the app: the journal starts from this state, so an Undo below only takes back its own change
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
  // "Match a statement" has several steps: the first, the piles (with the sample statement), the search for a student, and the column check
  const ODD = ['Foo,Bar,Baz', '12/12/2026,UPI-ASHA PATIL-x@ybl-HDFC0000001-634200099001-PAY,600.00', '13/12/2026,UPI-GAURAV JOSHI-y@ybl-HDFC0000001-634200099002-PAY,800.00'].join('\n');
  for (const [name, steps] of [['first step', []], ['ready pile', [['mtSample', {}]]], ['to check card', [['mtSample', {}], ['mtTab', { tab: 'look' }]]], ['to check search', [['mtSample', {}], ['mtTab', { tab: 'look' }], ['mtFind', {}]]],
    ['in books pile', [['mtSample', {}], ['mtTab', { tab: 'books' }]]], ['settled pile', [['mtSample', {}], ['mtTab', { tab: 'rest' }]]], ['column check', 'ODD']]) {
    await pg.evaluate(async ([st, odd]) => {
      const { actions } = await import('./js/ui.js'); actions.openMatch();
      if (st === 'ODD') { const ta = document.querySelector('textarea[data-input=mtText]'); ta.value = odd; ta.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('[data-act=mtRead]').click(); }
      else for (const [a, x] of st) actions[a](x);
    }, [steps, ODD]);
    await pg.waitForTimeout(450);
    const v = await scan(); check(`match a statement: ${name} (${theme}) has no accessibility violations`, v.length === 0, v.join(' | '));
    await pg.evaluate(async () => { const { closeSheet } = await import('./js/ui.js'); closeSheet(); }); await pg.waitForTimeout(200);
  }
  // "Price lab": a rise, a cut, a percent change, nothing chosen, both tabs, a typed cost, the question before changing fees and the done screen
  const LAB = [['change fees', []], ['a cut', [['labDir', { d: 'down' }]]], ['a percent change', [['labKind', { k: 'percent' }]]], ['no fee chosen', [['labNone', {}]]], ['break-even', [['labTab', { tab: 'even' }]]],
    ['break-even with a cost typed', [['labTab', { tab: 'even' }], 'COST']], ['the question before changing fees', 'ASK'], ['fees changed', 'DONE']];
  for (const [name, steps] of LAB) {
    await pg.evaluate(async (st) => {
      const { actions } = await import('./js/ui.js'); actions.openLab({});
      if (Array.isArray(st)) for (const s of st) { if (s === 'COST') { const i = document.querySelector('#labCost'); i.value = '60000'; i.dispatchEvent(new Event('input', { bubbles: true })); } else actions[s[0]](s[1]); }
    }, steps);
    if (steps === 'ASK' || steps === 'DONE') { await pg.click('[data-act=labApply]'); await pg.waitForSelector('#dialogRoot .sheet'); }
    if (steps === 'DONE') { await pg.click('#dialogRoot button:has-text("Change fees")'); await pg.waitForSelector('#labDoneTitle'); }
    await pg.waitForTimeout(450);
    const v = await scan(); check(`price lab: ${name} (${theme}) has no accessibility violations`, v.length === 0, v.join(' | '));
    if (steps === 'ASK') { await pg.click('#dialogRoot button:has-text("Cancel")'); await pg.waitForTimeout(200); }
    if (steps === 'DONE') { await pg.click('[data-act=labUndo]'); await pg.waitForTimeout(200); }
    await pg.evaluate(async () => { const { closeSheet } = await import('./js/ui.js'); closeSheet(); }); await pg.waitForTimeout(200);
  }
  // "Fee rules": no rules yet and two rules typed; then the Collect screen with the advance discount: the hint, the choice, given, and switched off again
  for (const [name, rules] of [['no rules yet', false], ['two rules', true]]) {
    await pg.evaluate(async () => { const { actions } = await import('./js/ui.js'); actions.setFeeRules({}); });
    await pg.waitForSelector('form[data-form=setFeeRules]');
    if (rules) { await pg.click('[data-act=frAdd]'); await pg.click('[data-act=frAdd]'); }
    await pg.waitForTimeout(450);
    const v = await scan(); check(`fee rules: ${name} (${theme}) has no accessibility violations`, v.length === 0, v.join(' | '));
    await pg.evaluate(async () => { const { closeSheet } = await import('./js/ui.js'); closeSheet(); }); await pg.waitForTimeout(200);
  }
  await pg.evaluate(async () => { const { saveSettings } = await import('./js/ops.js'); saveSettings({ advanceDiscounts: [{ months: 3, pct: 5 }, { months: 6, pct: 10 }] }, 'rules for the accessibility check'); });
  for (const [name, steps] of [['the hint before a rule is reached', []], ['the advance discount offered and given', ['3']], ['the advance discount switched off', ['3', 'off']]]) {
    await pg.evaluate(async (st) => {
      const E = await import('./js/engine.js'), { actions } = await import('./js/ui.js'), s = E.activeStudents().find((x) => x.status === 'ACTIVE' && E.feeSummary(x).arrears.length === 0);
      actions.collectFee({ id: s.id }); if (st.includes('3')) actions.collectAhead({ n: '3' }); if (st.includes('off')) actions.collectDisc({ on: '0' });
    }, steps);
    await pg.waitForTimeout(450);
    const v = await scan(); check(`collect fees with ${name} (${theme}) has no accessibility violations`, v.length === 0, v.join(' | '));
    await pg.evaluate(async () => { const { closeSheet } = await import('./js/ui.js'); closeSheet(); }); await pg.waitForTimeout(200);
  }
  // "One-time charges": the Admit form with the admission fee ticked; the admission fee form fresh, with the second-charge warning, and paid by UPI
  await pg.evaluate(async () => { const { saveSettings } = await import('./js/ops.js'); saveSettings({ admissionFee: 500 }, 'usual admission fee for the accessibility check'); });
  for (const name of ['the Admit form with the admission fee ticked', 'the admission fee form', 'the admission fee form with the second-charge warning and a UPI reference']) {
    await pg.evaluate(async (name) => {
      const E = await import('./js/engine.js'), { actions } = await import('./js/ui.js'), ops = await import('./js/ops.js'), s = E.activeStudents().find((x) => x.status === 'ACTIVE');
      if (/Admit/.test(name)) { actions.admit({}); document.querySelector('form[data-form=admit] input[name=admFee]').click(); return; }
      if (/warning/.test(name)) ops.recordCharge(s.id, { kind: 'admission', amount: 500, mode: 'Cash' });
      actions.charges({ id: s.id }); if (/UPI/.test(name)) actions.chargeMode({ mode: 'UPI' }, document.querySelector('form[data-form=chargeSave]'));
    }, name);
    await pg.waitForTimeout(450);
    const v = await scan(); check(`${name} (${theme}) has no accessibility violations`, v.length === 0, v.join(' | '));
    await pg.evaluate(async () => { const { closeSheet } = await import('./js/ui.js'); closeSheet(); closeSheet(); }); await pg.waitForTimeout(200);
  }
  await pg.evaluate(async () => { const { saveSettings } = await import('./js/ops.js'); saveSettings({ admissionFee: 0 }, 'usual admission fee removed after the accessibility check'); });
  await pg.evaluate(async () => { const { saveSettings } = await import('./js/ops.js'); saveSettings({ advanceDiscounts: [] }, 'rules removed after the accessibility check'); });
  // "Security deposit": the Fee rules field, the Admit tick box, the deposit form, the profile card (taken and cancelled), the settle sheet (refused and good), the list, the day close, and the tabs that show it
  await pg.evaluate(async () => { const { saveSettings } = await import('./js/ops.js'); saveSettings({ depositAmount: 2000 }, 'usual security deposit for the accessibility check'); });
  if (!dark) await pg.evaluate(async () => {
    const E = await import('./js/engine.js'), ops = await import('./js/ops.js'), { todayStr } = await import('./js/util.js'), d = todayStr();
    const act = E.activeStudents().filter((x) => x.status === 'ACTIVE'), a = act.find((x) => E.feeSummary(x).arrears.length >= 2), c = act.find((x) => x.id !== a.id && E.feeSummary(x).arrears.length === 0);
    ops.takeDeposit(a.id, { amount: 3000, mode: 'Cash', date: d });
    ops.takeDeposit(c.id, { amount: 1500, mode: 'UPI', date: d, ref: '634512340555' });
    const w = ops.takeDeposit(c.id, { amount: 500, mode: 'Cash', date: d }); ops.voidDeposit(c.id, w.id, 'Entered twice');
    ops.markLeft(c.id, { date: d, reason: 'Exam over' }); window.__dep = { a: a.id, c: c.id };
  });
  for (const name of ['fee rules with a usual security deposit', 'the Admit form with the security deposit ticked', 'the deposit form', 'the deposit form with a UPI reference', 'the profile with the deposit card, one entry cancelled', 'the settle sheet with a refusal', 'the settle sheet with good figures', 'the list of deposits held', 'the day-close sheet with deposit lines']) {
    await pg.evaluate(async (name) => {
      const { actions } = await import('./js/ui.js'), { todayStr } = await import('./js/util.js'), { a, c } = window.__dep;
      if (/fee rules/.test(name)) actions.setFeeRules({});
      else if (/Admit/.test(name)) { actions.admit({}); document.querySelector('form[data-form=admit] input[name=depTake]').click(); }
      else if (/deposit form/.test(name)) { actions.charges({ id: a, kind: 'deposit' }); if (/UPI/.test(name)) actions.chargeMode({ mode: 'UPI' }, document.querySelector('form[data-form=chargeSave]')); }
      else if (/profile/.test(name)) actions.openStudent({ id: c });
      else if (/settle sheet/.test(name)) {
        actions.depSettle({ id: a }); const f = document.querySelector('form[data-form=depSettleSave]'), set = (n, v) => { const i = f.querySelector(`[name=${n}]`); i.value = v; i.dispatchEvent(new Event('input', { bubbles: true })); };
        if (/refusal/.test(name)) set('apply', '99999'); else { set('apply', '2400'); set('keep', '200'); set('why', 'Broken key'); }
      } else if (/list/.test(name)) actions.depList({});
      else if (/day-close/.test(name)) actions.openDayClose({ date: todayStr() });
    }, name);
    await pg.waitForTimeout(450);
    const v = await scan(); check(`${name} (${theme}) has no accessibility violations`, v.length === 0, v.join(' | '));
    await pg.evaluate(async () => { const { closeSheet } = await import('./js/ui.js'); closeSheet(); closeSheet(); closeSheet(); }); await pg.waitForTimeout(200);
  }
  for (const tab of ['today', 'revenue']) {
    await pg.evaluate((t) => window.saavli.go(t), tab); await pg.waitForTimeout(500);
    const v = await scan(); check(`${tab} with deposits held, one student left (${theme}) has no accessibility violations`, v.length === 0, v.join(' | '));
  }
  await pg.evaluate(async () => { const { saveSettings } = await import('./js/ops.js'); saveSettings({ depositAmount: 0 }, 'usual security deposit removed after the accessibility check'); });
  // "Expense budgets": Today's card, the Calendar's bars (over, close, fine and no limit), the sheet with limits and with a mistake typed, and the hint under the expense form
  if (!dark) await pg.evaluate(async () => {
    const O = await import('./js/ops.js'), { todayStr } = await import('./js/util.js'), day = todayStr();
    for (const c of ['Repairs', 'Tea and Snacks', 'Stationery']) O.addCategory(c);
    O.addExpense(day, { service: 'Repairs', amount: 1200, mode: 'Cash' }); O.addExpense(day, { service: 'Tea and Snacks', amount: 1700, mode: 'Cash' });
    O.setBudgets({ Repairs: 800, 'Tea and Snacks': 2000, Stationery: 3000 }, 'budgets for the accessibility check');
  });
  for (const tab of ['today', 'calendar']) {
    await pg.evaluate((t) => window.saavli.go(t), tab); await pg.waitForTimeout(450);
    const v = await scan(); check(`${tab} with budgets over, close and fine (${theme}) has no accessibility violations`, v.length === 0, v.join(' | '));
  }
  for (const [name, mistake] of [['limits set', false], ['a mistake typed', true]]) {
    await pg.evaluate(async () => { const { actions } = await import('./js/ui.js'); actions.budgets(); });
    await pg.waitForSelector('form[data-form=setBudgets]');
    if (mistake) await pg.fill('input[data-name="Other Maintenance"]', 'abc');
    await pg.waitForTimeout(450);
    const v = await scan(); check(`expense budgets sheet: ${name} (${theme}) has no accessibility violations`, v.length === 0, v.join(' | '));
    await pg.evaluate(async () => { const { closeSheet } = await import('./js/ui.js'); closeSheet(); }); await pg.waitForTimeout(200);
  }
  await pg.evaluate(async () => { const { actions } = await import('./js/ui.js'), { todayStr } = await import('./js/util.js'); actions.calDay({ date: todayStr() }); });
  await pg.waitForSelector('form[data-form=calExpense]');
  for (const [name, cat, amt] of [['no limit', 'Other Maintenance', ''], ['within the limit', 'Stationery', '100'], ['close to it', 'Stationery', '2500'], ['over it', 'Repairs', '50']]) {
    await pg.selectOption('form[data-form=calExpense] select[name=service]', cat); await pg.fill('form[data-form=calExpense] input[name=amount]', amt); await pg.waitForTimeout(200);
    const v = await scan(); check(`the expense form's budget hint, ${name} (${theme}) has no accessibility violations`, v.length === 0, v.join(' | '));
  }
  await pg.evaluate(async () => { const { closeSheet } = await import('./js/ui.js'); closeSheet(); }); await pg.waitForTimeout(200);
  // "Receipts and letterhead": as it first opens, and filled in (a logo, a phone number, an address and a footer note typed)
  for (const [name, filled] of [['first opened', false], ['with a logo and text typed', true]]) {
    await pg.evaluate(async () => { const { actions } = await import('./js/ui.js'); actions.setReceipt({}); });
    await pg.waitForSelector('#rcPreview');
    if (filled) {
      await pg.fill('input[name=hallPhone]', '98200 12345'); await pg.fill('textarea[name=hallAddress]', 'Shop 4, Station Road, Kalyan (W)'); await pg.fill('textarea[name=receiptNote]', 'Fees once paid are not refundable.');
      const png = await pg.evaluate(() => { const c = document.createElement('canvas'); c.width = 240; c.height = 160; const x = c.getContext('2d'); x.fillStyle = '#7c2d12'; x.fillRect(0, 0, 240, 160); x.fillStyle = '#fde68a'; x.font = '800 96px sans-serif'; x.fillText('SSR', 40, 112); return c.toDataURL('image/png').split(',')[1]; });
      await pg.setInputFiles('#rcFile', { name: 'logo.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
      await pg.waitForSelector('#rcLogoBox img');
    }
    await pg.waitForTimeout(700);
    const v = await scan(); check(`receipts and letterhead: ${name} (${theme}) has no accessibility violations`, v.length === 0, v.join(' | '));
    await pg.evaluate(async () => { const { closeSheet } = await import('./js/ui.js'); closeSheet(); }); await pg.waitForTimeout(200);
  }
  for (const [name, action, arg] of SHEETS) {
    await pg.evaluate(async ([a, x]) => { const { actions } = await import('./js/ui.js'); const { S } = await import('./js/store.js'); actions[a](x === 'FIRST' ? { id: S.students.find((s) => s.status === 'ACTIVE').id } : x); }, [action, arg]);
    await pg.waitForTimeout(450);
    const v = await scan(); check(`${name} sheet (${theme}) has no accessibility violations`, v.length === 0, v.join(' | '));
    await pg.evaluate(async () => { const { closeSheet } = await import('./js/ui.js'); closeSheet(); }); await pg.waitForTimeout(200);
  }
}
summary(errs); await b.close();
