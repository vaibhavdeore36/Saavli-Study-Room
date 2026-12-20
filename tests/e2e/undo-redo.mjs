// Undo and redo from the screens: the toast's buttons, the command palette, and the refusal when later work depends on a change.
import { launch, URL_, check, summary } from './lib.mjs';
const { b, pg, errs } = await launch({ w: 390, h: 844 });
await pg.goto(URL_, { waitUntil: 'networkidle' });
await pg.click('[data-act=loadDemo]'); await pg.waitForTimeout(800);
const day = await pg.evaluate(() => new Date().toLocaleDateString('en-CA'));
const count = () => pg.evaluate(async (d) => (await import('./js/store.js')).S.calendarLogs[d]?.expenses.length || 0, day);
const toastText = async () => (await pg.locator('#toastRoot').innerText()).replace(/\s+/g, ' ').trim();

const n0 = await count();
const ids = await pg.evaluate(async (d) => {
  const ops = await import('./js/ops.js'); const { S } = await import('./js/store.js');
  ops.addExpense(d, { service: 'Electricity / AC', amount: 111, note: 'undo test one', mode: 'Cash' }); ops.addExpense(d, { service: 'Electricity / AC', amount: 222, note: 'undo test two', mode: 'Cash' });
  return S.calendarLogs[d].expenses.slice(-2).map((e) => e.id);
}, day);
check('two test expenses added', (await count()) === n0 + 2);
const del = (id) => pg.evaluate(async ([d, i]) => { const { actions } = await import('./js/ui.js'); actions.calDelExp({ date: d, id: i }); }, [day, id]);

// toast: remove, undo, redo
await del(ids[0]); await pg.waitForTimeout(150);
check('removing shows a toast with an Undo button', (await count()) === n0 + 1 && (await toastText()).includes('Expense removed') && await pg.locator('#toastRoot [data-act=toastAct]').innerText() === 'Undo', await toastText());
await pg.click('#toastRoot [data-act=toastAct]'); await pg.waitForTimeout(150);
check('Undo brings the expense back and offers Redo', (await count()) === n0 + 2 && (await toastText()).includes('Undone: Expense removal') && (await pg.locator('#toastRoot [data-act=toastAct]').innerText()) === 'Redo', await toastText());
await pg.click('#toastRoot [data-act=toastAct]'); await pg.waitForTimeout(150);
check('Redo removes it again and offers Undo', (await count()) === n0 + 1 && (await toastText()).includes('Redone: Expense removal') && (await pg.locator('#toastRoot [data-act=toastAct]').innerText()) === 'Undo', await toastText());

// two steps deep, through the command palette
await del(ids[1]); await pg.waitForTimeout(100);
check('both test expenses are removed', (await count()) === n0);
const palette = async (q) => { await pg.keyboard.press('Control+k'); await pg.waitForSelector('#palInput'); await pg.keyboard.type(q); await pg.waitForTimeout(150); return (await pg.locator('#palList').innerText()).replace(/\s+/g, ' '); };
let list = await palette('undo'); check('the palette offers Undo with the change it would undo', list.includes('Undo: Expense removal'), list);
await pg.keyboard.press('Enter'); await pg.waitForTimeout(300);
check('palette Undo restores the second expense', (await count()) === n0 + 1);
list = await palette('undo'); check('a second Undo is offered (several steps deep)', list.includes('Undo: Expense removal'), list); await pg.keyboard.press('Enter'); await pg.waitForTimeout(300);
check('and restores the first as well', (await count()) === n0 + 2);
list = await palette('redo'); check('the palette offers Redo', list.includes('Redo: Expense removal'), list); await pg.keyboard.press('Enter'); await pg.waitForTimeout(300);
check('palette Redo applies the change again', (await count()) === n0 + 1);

// a change that later work depends on cannot be undone
await pg.evaluate(async () => { const ui = await import('./js/ui.js'); ui.toast('x'); });
const refusal = await pg.evaluate(async () => {
  const ops = await import('./js/ops.js'); const store = await import('./js/store.js'); const ui = await import('./js/ui.js');
  const s = store.S.students.find((x) => x.status === 'ACTIVE');
  const p = ops.recordPayment(s.id, { months: ['2027-02'], amount: 100, mode: 'Cash', date: new Date().toLocaleDateString('en-CA') }); const h = store.undoHandle();
  ops.voidPayment(s.id, p.id, 'test'); const before = JSON.stringify(store.S.students.find((x) => x.id === s.id).payments);
  ui.doUndo(h); return { same: before === JSON.stringify(store.S.students.find((x) => x.id === s.id).payments), toast: document.querySelector('#toastRoot').innerText.replace(/\s+/g, ' ') };
});
check('undoing the payment after it was voided is refused with a clear message', refusal.same && /Can't undo "Payment"/.test(refusal.toast), JSON.stringify(refusal));

// the audit trail keeps what happened, and the Today screen shows the undo lines
const log = await pg.evaluate(async () => (await import('./js/store.js')).S.activity.filter((a) => a.type === 'undo').map((a) => a.text));
check('the audit trail records each undo and redo', log.includes('Undid: Expense removal') && log.includes('Redone: Expense removal'.replace('Redone', 'Redid')), JSON.stringify(log));
await pg.evaluate(async () => (await import('./js/nav.js')).go('today')); await pg.waitForTimeout(300);
check('Today lists them under Recent activity', (await pg.locator('main').innerText()).includes('Undid:') || (await pg.locator('body').innerText()).includes('Undid:'));
summary(errs); await b.close();
