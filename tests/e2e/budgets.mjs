// Expense budgets: a monthly limit for each kind of spending, and the places that tell you where you stand.
// Covers: the Settings row and sheet (a box for every kind of spending, this month / last month / usual figures, "Use the usual amount", the live status under
// each box while typing, mistakes in plain words, nothing saved until Save, "Nothing changed"), History and Undo, the Calendar's "Expenses by category" card
// (bars, over / close / fine, the unbudgeted rest as before), the hint under the expense form and the heads-up after adding an expense, Today's card and its
// button, the search palette, taking every limit away again, and narrow and wide screens.
import { launch, URL_, check, summary, SP } from './lib.mjs';

const { b, pg, errs } = await launch({ w: 390, h: 844 });
await pg.goto(URL_, { waitUntil: 'networkidle' }); await pg.click('[data-act=loadDemo]'); await pg.waitForTimeout(700);
await pg.evaluate(() => { document.querySelector('#toastRoot').innerHTML = ''; });

const part = (t) => console.log(`\n--- ${t}`);
const ev = (fn, arg) => pg.evaluate(fn, arg);
const settle = () => pg.waitForTimeout(250);
const squash = (t) => String(t).replace(/\s+/g, ' ').trim();
const toastText = async () => squash(await pg.locator('#toastRoot').innerText());
const toastHtml = () => pg.locator('#toastRoot').innerHTML();
const clearToasts = () => ev(() => { document.querySelector('#toastRoot').innerHTML = ''; });
const closeAll = async () => { for (let i = 0; i < 5; i++) { await ev(async () => { const { closeSheet } = await import('./js/ui.js'); closeSheet(); }); await pg.waitForTimeout(100); } };
const act = (name, d = {}) => ev(async ([n, d]) => { const { actions } = await import('./js/ui.js'); actions[n](d); }, [name, d]);
const go = async (tab) => { await ev((t) => window.saavli.go(t), tab); await pg.waitForSelector('#main'); await settle(); };
const saved = () => ev(async () => { const { S } = await import('./js/store.js'); return JSON.parse(JSON.stringify(S.settings.budgets)); });
const inr = (n) => `₹${Number(n).toLocaleString('en-IN')}`;
const overflow = () => ev(() => [document.documentElement.scrollWidth - document.documentElement.clientWidth, (() => { const s = document.querySelector('#sheetRoot .sheet'); return s ? s.scrollWidth - s.clientWidth : 0; })()]);
const badge = async () => { const s = pg.locator('#bnav [data-tab=today] span.absolute'); return await s.count() ? Number((await s.innerText()).replace(/\D/g, '')) : 0; };
const shot = (name) => pg.screenshot({ path: `${SP}/budgets-${name}.png` });
const shotEl = (name, loc) => loc.screenshot({ path: `${SP}/budgets-${name}.png` });
const shotTall = async (name) => { const v = pg.viewportSize(); await pg.setViewportSize({ width: v.width, height: 3200 }); await pg.waitForTimeout(200); await pg.screenshot({ path: `${SP}/budgets-${name}.png` }); await pg.setViewportSize(v); await pg.waitForTimeout(200); };
const barCard = () => pg.locator('#main [role=progressbar]').first().locator('xpath=ancestor::div[contains(@class,"card")][1]');
const palette = async (q) => { await pg.keyboard.press('Control+k'); await pg.waitForSelector('#palInput'); await pg.keyboard.type(q); await pg.waitForTimeout(150); return squash(await pg.locator('#palList').innerText()); };

const today = await ev(async () => (await import('./js/util.js')).todayStr());
const ym = today.slice(0, 7);
const back = (m, k) => { const [y, mo] = m.split('-').map(Number), d = new Date(Date.UTC(y, mo - 1 - k, 1)); return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`; };
/** What each kind of spending shows for one month, added up straight from the day logs (not through the budget code). */
const raw = (m) => ev(async (m) => { const { S } = await import('./js/store.js'); const by = {}; for (const [d, l] of Object.entries(S.calendarLogs)) if (d.startsWith(m)) for (const e of l.expenses || []) by[e.service] = (by[e.service] || 0) + e.amount; return by; }, m);
const usualOf = async (name) => { const per = []; for (let k = 1; k <= 6; k++) { const v = (await raw(back(ym, k)))[name] || 0; if (v > 0) per.push(v); } return per.length ? Math.round(per.reduce((a, c) => a + c, 0) / per.length) : 0; };

/** The hall's own kinds of spending, plus five of ours with amounts that land in each state, all dated today so they are in this month whatever the date. */
await ev(async (today) => {
  const O = await import('./js/ops.js');
  for (const c of ['Tea and Snacks', 'Printing', 'Repairs', 'Stationery', 'Water']) O.addCategory(c);
  const add = (service, amount) => O.addExpense(today, { service, amount, mode: 'Cash', note: 'budget test' });
  add('Tea and Snacks', 1700); add('Printing', 1000); add('Repairs', 1200); add('Water', 500);
}, today);
const spent0 = await raw(ym);
const elecUsual = await usualOf('Electricity / AC'), elecLast = (await raw(back(ym, 1)))['Electricity / AC'] || 0;
const box = (name) => pg.locator(`form[data-form=setBudgets] input[data-name="${name}"]`);
const statusOf = async (name) => squash(await pg.locator(`#bdS${await box(name).getAttribute('data-i')}`).innerText());
const typeIn = async (name, v) => { await box(name).fill(v); await pg.waitForTimeout(80); };
const saveBtn = pg.locator('form[data-form=setBudgets] button.btn-p');
const openBudgets = async () => { await act('budgets'); await pg.waitForSelector('form[data-form=setBudgets]'); await settle(); };

part('1 Settings: the row, and the sheet before anything is set');
await pg.click('#hdr [data-act=settings]'); await pg.waitForSelector('#sheetRoot [data-act=budgets]');
const row0 = squash(await pg.locator('#sheetRoot [data-act=budgets]').innerText());
check('Settings has an "Expense budgets" row that says what it is for', /Expense budgets/.test(row0) && /monthly limit for each kind of spending/.test(row0), row0);
await pg.click('#sheetRoot [data-act=budgets]'); await pg.waitForSelector('form[data-form=setBudgets]'); await settle();
const names = await ev(async () => { const { S } = await import('./js/store.js'); return [...S.expenseCategories, ...S.cleanerServices]; });
check('the sheet has one box for every kind of spending (categories and cleaning services)', await pg.locator('form[data-form=setBudgets] input[name=b]').count() === names.length && names.length >= 12, `${names.length} names`);
check('each box is labelled with its name and "(₹ a month)", for screen readers too', (await Promise.all(names.map((n) => pg.getByLabel(`${n} (₹ a month)`, { exact: true }).count()))).every((c) => c === 1));
check('every box starts empty and says "No limit."', (await Promise.all(names.map(async (n) => (await box(n).inputValue()) === '' && (await statusOf(n)) === 'No limit.'))).every(Boolean));
check('each status is a polite live region', await pg.locator('form[data-form=setBudgets] [id^=bdS][aria-live=polite]').count() === names.length);
const elecCard = squash(await box('Electricity / AC').locator('xpath=ancestor::section[1]').innerText());
check('the figures to go by are shown: this month, last month and the usual amount', elecCard.includes(`This month ${inr(spent0['Electricity / AC'] || 0)}`) && elecCard.includes(`last month ${inr(elecLast)}`) && elecCard.includes(`usually ${inr(elecUsual)}`), elecCard);
check('the kinds are in two groups, categories then cleaning services', JSON.stringify(await ev(() => [...document.querySelectorAll('form[data-form=setBudgets] h2')].map((h) => h.innerText.toLowerCase()))) === '["expense categories","cleaning services"]');
check('a kind of spending nothing was ever recorded for says so instead of listing zeros', /No spending recorded yet/.test(squash(await box('Newspapers Arrangement').locator('xpath=ancestor::section[1]').innerText())));
check('a kind of spending with no history has no "usually" and no button to use it', !/usually/.test(squash(await box('Water').locator('xpath=ancestor::section[1]').innerText())) && await box('Newspapers Arrangement').locator('xpath=ancestor::section[1]').locator('[data-act=bdUse]').count() === 0);

part('2 typing: the status follows the box, mistakes are said in words, nothing is saved yet');
await box('Repairs').focus(); await pg.keyboard.type('800'); await pg.waitForTimeout(100);
check('typing a limit shows where this month stands, over, in words', /^₹1,200 of ₹800, ₹400 over this month$/.test(await statusOf('Repairs')), await statusOf('Repairs'));
check('typing did not take the cursor out of the box', await ev(() => document.activeElement && document.activeElement.dataset.name) === 'Repairs');
check('the bar is full and red when over', await pg.locator('#bdS' + await box('Repairs').getAttribute('data-i') + ' [role=progressbar] > div').evaluate((e) => e.style.width === '100%' && e.className.includes('bg-bad')));
await typeIn('Tea and Snacks', '2000'); check('close to the limit says how much is left', /^₹1,700 of ₹2,000, ₹300 left this month$/.test(await statusOf('Tea and Snacks')), await statusOf('Tea and Snacks'));
await typeIn('Printing', '1000'); check('exactly at the limit says so', /^₹1,000 of ₹1,000, at the limit this month$/.test(await statusOf('Printing')), await statusOf('Printing'));
await typeIn('Stationery', '3000'); check('well within the limit is plain and calm', /^₹0 of ₹3,000, ₹3,000 left this month$/.test(await statusOf('Stationery')), await statusOf('Stationery'));
check('the bars are coloured by state: red, amber, amber, green', await ev(() => ['Repairs', 'Tea and Snacks', 'Printing', 'Stationery'].map((n) => { const i = document.querySelector(`input[data-name="${n}"]`).dataset.i; return document.querySelector(`#bdS${i} [role=progressbar] > div`).className.match(/bg-(bad|warn|ok)\b/)[1]; }).join()) === 'bad,warn,warn,ok');
check('the bar has a name and a value for screen readers', await ev(() => { const p = document.querySelector('#bdS' + document.querySelector('input[data-name="Tea and Snacks"]').dataset.i + ' [role=progressbar]'); return p.getAttribute('aria-label') === 'Tea and Snacks' && p.getAttribute('aria-valuenow') === '85' && /85% of the monthly budget/.test(p.getAttribute('aria-valuetext')); }));
await typeIn('Water', 'abc'); check('a box that is not a number is told so, in red, right there', /must be a number/.test(await statusOf('Water')) && await pg.locator(`#bdS${await box('Water').getAttribute('data-i')} p`).evaluate((e) => e.className.includes('text-bad-fg')), await statusOf('Water'));
await shotTall('sheet-typed-390');
await clearToasts(); await saveBtn.click(); await settle();
check('Save with a mistake is refused, naming the kind of spending', /Budget for Water: the amount must be a number/.test(await toastText()), await toastText());
check('and nothing was saved, not even the good boxes', Object.keys(await saved()).length === 0);
check('the sheet stays open with what was typed', await pg.locator('form[data-form=setBudgets]').count() === 1 && await box('Repairs').inputValue() === '800');
await typeIn('Water', '10,00,001'); check('a limit with a zero too many is refused in words', /more than ₹10,00,000/.test(await statusOf('Water')), await statusOf('Water'));
await typeIn('Water', '0'); check('0 means no limit', await statusOf('Water') === 'No limit.');
await typeIn('Water', '');
await closeAll();
check('closing the sheet without Save keeps nothing', Object.keys(await saved()).length === 0);

part('3 "Use the usual amount", then Save');
await pg.click('#hdr [data-act=settings]'); await pg.waitForSelector('#sheetRoot [data-act=budgets]'); await pg.click('#sheetRoot [data-act=budgets]'); await pg.waitForSelector('form[data-form=setBudgets]'); await settle();
check('the sheet opens empty again after the discarded one', await box('Repairs').inputValue() === '');
const useBtn = box('Electricity / AC').locator('xpath=ancestor::section[1]').locator('[data-act=bdUse]');
check(`the button offers the usual amount (${inr(elecUsual)})`, await useBtn.count() === 1 && squash(await useBtn.innerText()) === `Use ${inr(elecUsual)}`, squash(await useBtn.innerText()));
await useBtn.click(); await pg.waitForTimeout(100);
check('pressing it fills the box and shows the status', await box('Electricity / AC').inputValue() === String(elecUsual) && new RegExp(`^${inr(spent0['Electricity / AC'] || 0)} of ${inr(elecUsual)}, `).test(await statusOf('Electricity / AC')), await statusOf('Electricity / AC'));
const elecLimit = 2 * (spent0['Electricity / AC'] || 0) + 1000; // comfortably fine, whatever the date
await typeIn('Electricity / AC', String(elecLimit));
check('a limit that is typed over it replaces it', new RegExp(`of ${inr(elecLimit)}, ${inr(elecLimit - (spent0['Electricity / AC'] || 0))} left`).test(await statusOf('Electricity / AC')), await statusOf('Electricity / AC'));
await typeIn('Repairs', '800'); await typeIn('Tea and Snacks', '2000'); await typeIn('Printing', '1000'); await typeIn('Stationery', '3000');
await clearToasts(); await saveBtn.click(); await settle();
check('Save says how many limits are set and warns that one is already over', /Saved\. 5 budgets set\. 1 kind of spending is already over this month\./.test(await toastText()), await toastText());
check('the toast is amber, because something is over', /bg-warn-bg/.test(await toastHtml()));
const sortedJson = (o) => JSON.stringify(Object.entries(o).sort(([a], [c]) => a.localeCompare(c)));
check('the limits are stored as whole rupees under their names', sortedJson(await saved()) === sortedJson({ 'Electricity / AC': elecLimit, Repairs: 800, 'Tea and Snacks': 2000, Printing: 1000, Stationery: 3000 }), JSON.stringify(await saved()));
await pg.waitForSelector('#sheetRoot [data-act=budgets]');
const row1 = squash(await pg.locator('#sheetRoot [data-act=budgets]').innerText());
check('Save went back to Settings, whose row now counts them', /5 set · 1 over this month/.test(row1), row1);
await pg.click('#sheetRoot [data-act=budgets]'); await pg.waitForSelector('form[data-form=setBudgets]'); await settle();
check('opened again, the boxes show what is saved', await box('Repairs').inputValue() === '800' && await box('Stationery').inputValue() === '3000' && await box('Water').inputValue() === '');
await clearToasts(); await saveBtn.click(); await settle();
check('Save with nothing changed says so and does not write anything', /Nothing changed\./.test(await toastText()) && await pg.locator('form[data-form=setBudgets]').count() === 1);
const entriesBefore = await ev(async () => (await import('./js/store.js')).ledger.head.seq);
await typeIn('Repairs', '800'); await saveBtn.click(); await settle();
check('writing the same figure again is still "nothing changed" and adds no history', await ev(async () => (await import('./js/store.js')).ledger.head.seq) === entriesBefore);
await closeAll();

part('4 History and Undo');
await pg.click('#hdr [data-act=settings]'); await pg.waitForSelector('#sheetRoot [data-act=openHistory]'); await pg.click('#sheetRoot [data-act=openHistory]');
await pg.waitForSelector('#sheetRoot details[data-hk^=e]'); await pg.locator('#sheetRoot details[data-hk^=e] summary').first().click(); await settle();
const hist = squash(await pg.locator('#sheetRoot details[data-hk^=e]').first().innerText());
check('History says what was set, in words', /Monthly budgets set: .*Repairs ₹800/.test(hist) && /Monthly budget: Repairs/.test(hist) && /₹800/.test(hist), hist.slice(0, 300));
await closeAll();
check('the palette offers to undo it by name', /Undo: Budgets/.test(await palette('undo')));
await pg.keyboard.press('Escape'); await closeAll();

part('5 the Calendar: bars against the limits, the rest as before');
await go('calendar');
const cal = squash(await pg.locator('#main').innerText());
check('the card is still called "Expenses by category" and has a Budgets button', /Expenses by category/i.test(cal) && await pg.locator('#main [data-act=budgets]').count() === 1);
const bars = await ev(() => [...document.querySelectorAll('#main [role=progressbar]')].map((p) => ({ name: p.getAttribute('aria-label'), now: p.getAttribute('aria-valuenow'), w: p.firstElementChild.style.width, cls: p.firstElementChild.className.match(/bg-(bad|warn|ok)\b/)[1] })));
check('the five limits are drawn, the most over first, then close, then fine', bars.map((x) => x.name).join(' | ') === 'Repairs | Printing | Tea and Snacks | Electricity / AC | Stationery', bars.map((x) => x.name).join(' | '));
check('with bars red, amber, amber, green, green, full only when it is full or over', bars.map((x) => x.cls).join() === 'bad,warn,warn,ok,ok' && bars[0].w === '100%' && bars[1].w === '100%' && bars[2].w === '85%' && bars[4].w === '0%', JSON.stringify(bars));
for (const [name, rx] of [['Repairs', /Repairs ₹1,200 of ₹800 ₹400 over the budget/], ['Printing', /Printing ₹1,000 of ₹1,000 At the limit/], ['Tea and Snacks', /Tea and Snacks ₹1,700 of ₹2,000 ₹300 left/], ['Stationery', /Stationery ₹0 of ₹3,000 ₹3,000 left/]]) check(`${name} reads "${rx.source.replace(/\\/g, '')}"`, rx.test(cal), cal.slice(cal.indexOf('Expenses by category'), cal.indexOf('Expenses by category') + 700));
check('a kind of spending with no limit (Water) is listed after them, under "No budget", with a plain bar', /No budget.*Water ₹500/i.test(cal) && !bars.some((x) => x.name === 'Water') && !/Water ₹500 of/.test(cal));
const limitsNow = await saved(), unbudgeted = Object.keys(await raw(ym)).filter((n) => !(n in limitsNow));
check('and those bars are grey, not red, so they are not mistaken for "over"', unbudgeted.includes('Water') && await barCard().locator('.bar-bg > div.bg-faint\\/70').count() === unbudgeted.length && await barCard().locator('.bar-bg > div.bg-bad\\/70').count() === 0, unbudgeted.join());
await clearToasts(); await shotEl('calendar-card-390', barCard());

part('6 adding an expense: the hint under the form, and the heads-up afterwards');
await act('calDay', { date: today }); await pg.waitForSelector('form[data-form=calExpense]'); await settle();
const form = pg.locator('form[data-form=calExpense]'), hint = pg.locator('#calBudget'), pick = (n) => form.locator('select[name=service]').selectOption(n);
check('the first kind of spending (Electricity / AC) shows where it stands before anything is typed', new RegExp(`^Budget: ${inr(spent0['Electricity / AC'] || 0)} of ${inr(elecLimit)}, ${inr(elecLimit - (spent0['Electricity / AC'] || 0))} left this month\\.$`).test(squash(await hint.innerText())), squash(await hint.innerText()));
await pick('Stationery'); await pg.waitForTimeout(100);
check('choosing another kind updates it', squash(await hint.innerText()) === 'Budget: ₹0 of ₹3,000, ₹3,000 left this month.', squash(await hint.innerText()));
await form.locator('input[name=amount]').fill('2000'); await pg.waitForTimeout(80);
check('typing an amount shows what it would come to, calmly while it is fine', squash(await hint.innerText()) === 'With this: ₹2,000 of ₹3,000, ₹1,000 left this month.' && await hint.locator('span').evaluate((e) => e.className.includes('text-mute')), squash(await hint.innerText()));
await form.locator('input[name=amount]').fill('2500'); await pg.waitForTimeout(80);
check('close to the limit it turns amber', squash(await hint.innerText()) === 'With this: ₹2,500 of ₹3,000, ₹500 left this month.' && await hint.locator('span').evaluate((e) => e.className.includes('text-warn-fg')), squash(await hint.innerText()));
await form.locator('input[name=amount]').fill('3500'); await pg.waitForTimeout(80);
check('past it, red, with how much over', squash(await hint.innerText()) === 'With this: ₹3,500 of ₹3,000, ₹500 over this month.' && await hint.locator('span').evaluate((e) => e.className.includes('text-bad-fg')), squash(await hint.innerText()));
await shotEl('expense-form-390', form);
await pick('Water'); await pg.waitForTimeout(100);
check('a kind of spending with no limit shows nothing, and takes no room', squash(await hint.innerText()) === '' && await hint.isHidden());
await pick('Stationery'); await form.locator('input[name=amount]').fill('2500'); await clearToasts(); await form.locator('button.btn-s').click(); await settle();
check('adding an expense that brings it close says so: amber, with the figures', /Stationery: ₹2,500 of ₹3,000, ₹500 left this month\./.test(await toastText()) && /bg-warn-bg/.test(await toastHtml()), await toastText());
check('and the expense is recorded', (await raw(ym)).Stationery === 2500);
await pg.waitForSelector('form[data-form=calExpense]'); await pick('Stationery'); await form.locator('input[name=amount]').fill('700'); await clearToasts(); await form.locator('button.btn-s').click(); await settle();
check('an expense that takes it over says so: red, with how much over', /Stationery: ₹3,200 of ₹3,000, ₹200 over this month\./.test(await toastText()) && /bg-bad-bg/.test(await toastHtml()), await toastText());
await pg.waitForSelector('form[data-form=calExpense]'); await pick('Water'); await form.locator('input[name=amount]').fill('100'); await clearToasts(); await form.locator('button.btn-s').click(); await settle();
check('an expense for a kind with no limit gets no heads-up', (await toastText()) === '' && (await raw(ym)).Water === 600, await toastText());
await pg.waitForSelector('form[data-form=calExpense]'); await pick('Repairs'); await form.locator('input[name=amount]').fill('1'); await clearToasts(); await form.locator('button.btn-s').click(); await settle();
check('one already over keeps saying so', /Repairs: ₹1,201 of ₹800, ₹401 over this month\./.test(await toastText()), await toastText());
await closeAll();

part('7 Today: one card, with a button to the sheet');
await go('today');
const card = pg.locator('#main div.rounded-2xl.border').filter({ hasText: 'over budget' }).first();
const ct = squash(await card.innerText());
check('two kinds are over now, so the title says how many', /2 kinds of spending are over budget/.test(ct), ct);
check('the card lists the worst first with their figures, for this month', /Repairs ₹1,201 of ₹800 · Stationery ₹3,200 of ₹3,000 · Printing ₹1,000 of ₹1,000 in /.test(ct), ct);
await shotEl('today-card-390', card);
check('it is a red card with a "See budgets" button', /border-bad-bd/.test(await card.getAttribute('class')) && /See budgets/.test(ct));
const badgeOn = await badge(); check('the Today tab counts it among the things to look at', badgeOn >= 1, String(badgeOn));
await card.locator('[data-act=budgets]').click(); await pg.waitForSelector('form[data-form=setBudgets]'); await settle();
check('the button opens the budgets sheet', await box('Repairs').inputValue() === '800');
await closeAll();

part('8 the search palette');
const found = await palette('budget');
check('searching "budget" offers Expense budgets (and Undo, which is about budgets too)', /Expense budgets/.test(found) && /Undo: Budgets/.test(found), found);
await pg.keyboard.press('Escape');
const byWords = await palette('monthly limit');
check('searching for the words "monthly limit" finds it alone', /Expense budgets/.test(byWords) && !/Undo/.test(byWords), byWords);
await pg.keyboard.press('Enter'); await pg.waitForSelector('form[data-form=setBudgets]'); await settle();
check('and Enter opens the sheet, with the saved limits in it', await box('Repairs').inputValue() === '800');

part('9 narrow and wide screens');
for (const [w, h] of [[320, 640], [390, 844], [1100, 800]]) {
  await pg.setViewportSize({ width: w, height: h }); await settle();
  const [page, sheet] = await overflow();
  check(`the budgets sheet at ${w}px does not scroll sideways`, page <= 0 && sheet <= 0, `${page}/${sheet}`);
  if (w === 390) await shot('sheet-390'); if (w === 320) await shot('sheet-320');
}
await closeAll();
for (const [w, h] of [[320, 640], [1100, 800]]) {
  await pg.setViewportSize({ width: w, height: h }); await go('calendar');
  const [page] = await overflow(); check(`the Calendar at ${w}px does not scroll sideways`, page <= 0, `${page}`);
  const cardBox = await pg.locator('#main [role=progressbar]').first().evaluate((e) => { const r = e.closest('.card').getBoundingClientRect(); return [r.left, r.right, window.innerWidth]; });
  check(`and the card sits inside the screen at ${w}px`, cardBox[0] >= 0 && cardBox[1] <= cardBox[2] + 0.5, cardBox.join());
  if (w === 320) await shotEl('calendar-card-320', barCard());
  await go('today'); const [p2] = await overflow(); check(`Today at ${w}px does not scroll sideways`, p2 <= 0, `${p2}`);
  if (w === 320) await shotEl('today-card-320', pg.locator('#main div.rounded-2xl.border').filter({ hasText: 'over budget' }).first());
}
await pg.setViewportSize({ width: 390, height: 844 });

part('10 taking every limit away');
await pg.click('#hdr [data-act=settings]'); await pg.waitForSelector('#sheetRoot [data-act=budgets]'); await pg.click('#sheetRoot [data-act=budgets]'); await pg.waitForSelector('form[data-form=setBudgets]'); await settle();
for (const n of Object.keys(await saved())) await box(n).fill('');
await pg.waitForTimeout(100);
check('every status says "No limit." again', (await Promise.all(names.map(async (n) => (await statusOf(n)) === 'No limit.'))).every(Boolean));
await clearToasts(); await saveBtn.click(); await settle();
check('Save says no budgets are set', /Saved\. No budgets set\./.test(await toastText()) && /bg-ok-bg/.test(await toastHtml()), await toastText());
check('nothing is stored', Object.keys(await saved()).length === 0);
await pg.waitForSelector('#sheetRoot [data-act=budgets]');
check('the Settings row is back to its first words', /monthly limit for each kind of spending/.test(squash(await pg.locator('#sheetRoot [data-act=budgets]').innerText())));
await closeAll(); await go('today');
check('Today has no budget card any more, and its tab counts one thing fewer', await pg.locator('#main [data-act=budgets]').count() === 0 && await badge() === badgeOn - 1, `${await badge()} vs ${badgeOn}`);
await go('calendar');
check('the Calendar card is the plain one again (no bars against a limit, the Budgets button stays)', await pg.locator('#main [role=progressbar]').count() === 0 && /Repairs ₹1,201/.test(squash(await pg.locator('#main').innerText())) && await pg.locator('#main [data-act=budgets]').count() === 1);
check('the expenses themselves were not touched by any of it', (await raw(ym)).Repairs === 1201 && (await raw(ym)).Stationery === 3200);
await pg.click('#hdr [data-act=settings]'); await pg.waitForSelector('#sheetRoot [data-act=openHistory]'); await pg.click('#sheetRoot [data-act=openHistory]');
await pg.waitForSelector('#sheetRoot details[data-hk^=e]'); await pg.locator('#sheetRoot details[data-hk^=e] summary').first().click(); await settle();
check('History says they were removed', /Monthly budgets removed/.test(squash(await pg.locator('#sheetRoot details[data-hk^=e]').first().innerText())));
await closeAll();

part('11 Undo and Redo bring them back');
const undo = await palette('undo'); check('the palette offers to undo the removal by name', /Undo: Budgets/.test(undo), undo);
await pg.keyboard.press('Enter'); await pg.waitForTimeout(300);
check('Undo puts all five limits back', Object.keys(await saved()).length === 5 && (await saved()).Repairs === 800, JSON.stringify(await saved()));
await go('today'); check('and Today shows the card again', await pg.locator('#main [data-act=budgets]').count() === 1);
const redo = await palette('redo'); check('Redo is offered, and takes them away again', /Redo: Budgets/.test(redo), redo);
await pg.keyboard.press('Enter'); await pg.waitForTimeout(300);
check('Redo removes them', Object.keys(await saved()).length === 0);

part('12 opened from Today, the Calendar or search (not from Settings), Save just closes the sheet');
await openBudgets(); await typeIn('Water', '750'); await clearToasts(); await saveBtn.click(); await settle();
check('Save closes it, because there is no Settings underneath to go back to', await pg.locator('form[data-form=setBudgets]').count() === 0 && (await saved()).Water === 750, JSON.stringify(await saved()));
check('and says one limit is set, with nothing over', /^Saved\. 1 budget set\.$/.test(await toastText()) && /bg-ok-bg/.test(await toastHtml()), await toastText());
await go('today');
check('Water is at 80% of it (₹600 of ₹750), so Today says it is close', /Water is close to its budget/.test(squash(await pg.locator('#main').innerText())), squash(await pg.locator('#main').innerText()).slice(0, 300));

part('13 nothing else was touched, and nothing went wrong');
check('no students or receipts were affected (the books still add up)', await ev(async () => { const E = await import('./js/engine.js'); return E.activeStudents().every((s) => Number.isFinite(E.feeSummary(s).totalPaid)); }));
check('the app logged no page errors or warnings', errs.length === 0, errs.slice(0, 3).join(' | '));

await b.close();
summary(errs);
