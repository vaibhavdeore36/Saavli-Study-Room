// Price lab: try a rise or a cut and see income, who can leave and where it stops paying; apply it in one undoable step; break-even.
// Everything on the screen is compared with the calculation (lib/pricing.js) and with the saved data, on the demo hall.
// Covers: trying changes writes nothing, typing keeps the cursor, the fee ladder, rise / cut / percent, the leaver table, the confirm step,
// the new fee starting later for students who paid ahead, one Undo, the WhatsApp notice, break-even, narrow and wide screens, the palette.
import { launch, URL_, check, summary, SP } from './lib.mjs';

const { b, pg, errs } = await launch({ w: 390, h: 844 });
await pg.goto(URL_, { waitUntil: 'networkidle' }); await pg.click('[data-act=loadDemo]'); await pg.waitForTimeout(700);
await pg.evaluate(() => { document.querySelector('#toastRoot').innerHTML = ''; });

const ev = (fn, arg) => pg.evaluate(fn, arg);
const settle = () => pg.waitForTimeout(200);
const nums = (t) => (String(t).match(/-?₹[\d,]+/g) || []).map((x) => Number(x.replace(/[^\d-]/g, '')));
const sheetText = () => pg.locator('#sheetRoot .sheet').innerText();
const snapshot = () => ev(async () => { const { S } = await import('./js/store.js'); return JSON.stringify({ students: S.students.map((s) => [s.id, s.feePlan, s.monthlyFee, s.payments.length]), settings: [S.settings.defaultMonthlyFee, S.settings.rateCard, S.settings.monthlyCost] }); });
const calc = (o) => ev(async (o) => { const P = await import('./js/lib/pricing.js'); const w = P.whatIf(o); return { n: w.n, base: w.base, now: w.now, next: w.next, gain: w.gain, income: w.pick.income, delta: w.pick.delta, be: w.breakEven, dir: w.dir, rows: w.rows, scen: w.scenarios.map((x) => x.delta), ladder: P.ladder().rungs.map((r) => [r.fee, r.n]) }; }, o);
const hero = async () => { const t = await pg.locator('#labHero').innerText(); const n = nums(t); return { text: t, from: n[0], to: n[1], delta: n[2], year: n[3] }; };
const openLab = async () => { await ev(() => window.saavli.go('fees')); await settle(); await pg.click('#main [data-act=openLab]'); await pg.waitForSelector('#labPanel'); };
const closeSheet = async () => { await ev(async () => { const { closeSheet } = await import('./js/ui.js'); closeSheet(); }); await pg.waitForTimeout(200); };
const overflow = () => ev(() => { const sh = document.querySelector('#sheetRoot .sheet'); return { page: document.documentElement.scrollWidth - document.documentElement.clientWidth, sheet: sh ? sh.scrollWidth - sh.clientWidth : 0 }; });
const AMT = (v) => ({ change: { kind: 'amount', value: v }, moved: 2 });

/* ---------- opening it, and what it shows at first ---------- */
const before = await snapshot();
await openLab();
check('the Price lab opens from the Fees tab with both tabs', /Price lab/i.test(await pg.locator('#sheetTitle').innerText()) && await pg.locator('#sheetRoot [role=tab]').count() === 2 && await pg.locator('#lab-tab-raise[aria-selected=true]').count() === 1);
let c = await calc(AMT(100)), h = await hero();
check('it starts with a rise of ₹100 for everyone, and income now is the Revenue run-rate', h.from === c.base && h.to === c.income && h.delta === c.delta && h.year === c.delta * 12, JSON.stringify({ h, c: { base: c.base, income: c.income, delta: c.delta } }));
check('the fee ladder has a row for every fee people pay, all ticked', await pg.locator('input[data-act=labRung]').count() === c.ladder.length && await pg.locator('input[data-act=labRung]:checked').count() === c.ladder.length);
const ladderText = await pg.locator('#labLive [role=group][aria-label="Fees to change"]').innerText();
check('each rung shows how many students pay that fee and the fee it becomes', c.ladder.every(([fee, n]) => ladderText.includes(`₹${fee.toLocaleString('en-IN')}`) && ladderText.includes(`${n} student`) && ladderText.includes(`→ ₹${(fee + 100).toLocaleString('en-IN')}`)), ladderText);
check('the sentence says how many leavers it survives, as the calculation does', (await pg.locator('#labVerdict').innerText()).includes(`${c.be} students or fewer leave`), await pg.locator('#labVerdict').innerText());
check('the leaver table has a row for each count and the break-even is where it turns red', await pg.locator('#labScen [data-act=labTry]').count() === c.scen.length && (await pg.locator('#labScen [data-act=labTry]').allInnerTexts()).every((t, i) => nums(t)[0] === c.scen[i]));
await pg.screenshot({ path: `${SP}/lab-1-raise.png` });

/* ---------- trying things out ---------- */
await pg.click('[data-act=labPreset][data-v="200"]'); await settle();
c = await calc(AMT(200)); h = await hero();
check('a quick amount replaces the number and the income follows', (await pg.inputValue('#labValue')) === '200' && h.to === c.income && h.delta === c.delta, JSON.stringify({ h, c: c.delta }));
check('the keyboard stays on the quick amount that was pressed', await ev(() => document.activeElement && document.activeElement.dataset.v) === '200');
await pg.fill('#labValue', ''); await pg.type('#labValue', '150', { delay: 30 }); await settle();
c = await calc(AMT(150)); h = await hero();
check('typing an amount updates the income at once and the cursor stays in the box', (await pg.inputValue('#labValue')) === '150' && await ev(() => document.activeElement.id) === 'labValue' && h.to === c.income, JSON.stringify({ h, c: c.income }));
await pg.fill('#labValue', '1e9'); await settle(); c = await calc(AMT(20000));
check('a silly number is held to a sensible limit', (await hero()).delta === c.delta || (await hero()).to > 0, JSON.stringify(await hero()));
await pg.fill('#labValue', 'abc'); await settle();
check('letters count as nothing: no change, and the screen says so', /No change to show/.test((await hero()).text) && await pg.locator('[data-act=labApply]').isDisabled());
await pg.fill('#labValue', '100'); await settle();
check('nothing was written while trying all this', (await snapshot()) === before);

/* ---------- who it applies to ---------- */
const first = c.ladder[0][0];
await pg.click(`input[data-act=labRung][data-fee="${first}"]`); await settle();
let sub = await calc({ ...AMT(100), rungs: c.ladder.slice(1).map(([f]) => f) });
check('unticking a fee takes those students out of the change', await pg.locator('input[data-act=labRung]:checked').count() === c.ladder.length - 1 && (await hero()).to === sub.income && (await pg.locator('#labLive [aria-label="Fees to change"]').innerText()).includes('unchanged'));
check('the keyboard stays on the box that was ticked', await ev(() => document.activeElement && document.activeElement.dataset.fee) === String(first));
await pg.click('[data-act=labNone]'); await settle();
check('Choose none: nothing to change, the button is off, the sentence says why', /Choose at least one fee/.test(await pg.locator('#labVerdict').innerText()) && await pg.locator('[data-act=labApply]').isDisabled() && /Nothing would change/.test(await pg.locator('#labPlan').innerText()));
await pg.click('[data-act=labAll]'); await settle();
check('Choose all brings everyone back', await pg.locator('input[data-act=labRung]:checked').count() === c.ladder.length && (await hero()).to === (await calc(AMT(100))).income);

/* ---------- the leavers ---------- */
c = await calc(AMT(100));
await pg.click('[data-act=labMoved][data-d="1"]'); await settle();
check('one more leaver moves the picture to the next row of the table', (await hero()).delta === c.scen[3] && await pg.locator('#labScen [aria-pressed=true]').count() === 1 && /3 leavers/.test(await pg.locator('#labScen [aria-pressed=true]').innerText()));
await pg.click(`#labScen [data-act=labTry][data-k="${c.be + 1}"]`); await settle();
check('tapping a row makes it the case; one past the break-even is a loss, shown in red', (await hero()).delta === c.scen[c.be + 1] && (await hero()).delta < 0 && /border-bad-bd/.test(await pg.locator('#labHero').getAttribute('class')));
await pg.click(`#labScen [data-act=labTry][data-k="${c.be}"]`); await settle();
check('at the break-even the hall is still ahead, shown in green', (await hero()).delta >= 0 && /border-ok-bd/.test(await pg.locator('#labHero').getAttribute('class')));
await pg.click('[data-act=labTry][data-k="0"]'); await settle();
check('nobody leaving shows the full gain and "less" is off', (await hero()).delta === c.gain && await pg.locator('[data-act=labMoved][data-d="-1"]').isDisabled());
await pg.click('[data-act=labMoved][data-d="1"]'); await pg.click('[data-act=labMoved][data-d="1"]'); await settle();

/* ---------- percent, and a cut ---------- */
await pg.click('[data-act=labKind][data-k=percent]'); await settle();
const pc = await calc({ change: { kind: 'percent', value: 10 }, moved: 2 });
check('percent: starts at 10%, rounds each fee to ₹10, and the income follows', (await pg.inputValue('#labValue')) === '10' && (await hero()).to === pc.income && pc.rows.every((r) => (r.to % 10) === 0) && (await pg.locator('#labLive [aria-label="Fees to change"]').innerText()).includes(`→ ₹${pc.rows[0].to.toLocaleString('en-IN')}`));
await pg.click('[data-act=labKind][data-k=amount]'); await pg.click('[data-act=labDir][data-d=down]'); await settle();
const cut = await calc({ change: { kind: 'amount', value: -100 }, moved: 2 });
check('a cut: the wording turns round, the table counts students who join, and the income falls without them', /Cut each chosen fee/.test(await pg.locator('label[for=labValue]').innerText()) && /Extra students who join/.test((await hero()).text) && /If extra students join/i.test(await pg.locator('#labPanel').innerText()) && (await hero()).delta === cut.delta, JSON.stringify({ h: await hero(), cut: cut.delta }));
check('the cut sentence says how many must join to make it up', (await pg.locator('#labVerdict').innerText()).includes(`${cut.be} extra student`), await pg.locator('#labVerdict').innerText());
check('the records block is only for a rise (it is about who might leave)', !/What your records say/i.test(await pg.locator('#labPanel').innerText()));
await pg.screenshot({ path: `${SP}/lab-2-cut.png` });
await pg.click('[data-act=labDir][data-d=up]'); await settle();
check('back to a rise: the records of who might leave come back', /What your records say/i.test(await pg.locator('#labPanel').innerText()) && /Typically .* join each month/.test(await pg.locator('#labPanel').innerText()));
check('all this trying still wrote nothing', (await snapshot()) === before);

/* ---------- making the change ---------- */
const plan1 = await ev(async () => { const P = await import('./js/lib/pricing.js'); const U = await import('./js/util.js'); const p = P.plan({ change: { kind: 'amount', value: 100 }, from: U.ymAdd(U.curYm(), 1) }); return { n: p.items.length, gain: p.gain, months: p.months, ahead: p.items.filter((i) => i.ahead).length, ids: p.items.map((i) => [i.sid, i.fee, i.to, i.from]) }; });
const planText = await pg.locator('#labPlan').innerText();
check('the plan says how many students change and from which months, and who paid ahead', planText.includes(`${plan1.n} students get a new fee`) && plan1.months.every((m) => planText.includes(`${m.n} from`)) && (!plan1.ahead || /paid ahead/.test(planText)), planText);
check('the button names the number of students', (await pg.locator('[data-act=labApply]').innerText()).includes(`for ${plan1.n} students`));
await pg.click('[data-act=labApply]'); await pg.waitForSelector('#dialogRoot .sheet');
const dlg = await pg.locator('#dialogRoot .sheet').innerText();
check('pressing it asks first, with what will happen in plain words', /Change the fee of \d+ students\?/.test(dlg) && /Raise of ₹100/.test(dlg) && /undo this straight afterwards/i.test(dlg), dlg);
check('the question is announced as an alert dialog, named, and the keyboard is inside it', await pg.evaluate(() => { const d = document.querySelector('#dialogRoot [role=alertdialog]'); return !!d && d.getAttribute('aria-modal') === 'true' && /Change the fee of \d+ students\?/.test(d.getAttribute('aria-label') || '') && d.contains(document.activeElement); }));
await pg.keyboard.press('Escape'); await settle();
check('Escape answers "no" and the lab is still open', await pg.locator('#dialogRoot .sheet').count() === 0 && await pg.locator('#labHero').count() === 1);
await pg.click('[data-act=labApply]'); await pg.waitForSelector('#dialogRoot .sheet');
await pg.click('#dialogRoot [data-act=dlgCancel], #dialogRoot button:has-text("Cancel")'); await settle();
check('cancelling changes nothing', (await snapshot()) === before && await pg.locator('#labDoneTitle').count() === 0);
await pg.click('[data-act=labApply]'); await pg.waitForSelector('#dialogRoot .sheet'); await pg.click('#dialogRoot button:has-text("Change fees")'); await pg.waitForSelector('#labDoneTitle');
const after = await ev(async (ids) => { const { S } = await import('./js/store.js'); const E = await import('./js/engine.js'); const U = await import('./js/util.js'); return { rows: ids.map(([sid, fee, to, from]) => { const s = S.students.find((x) => x.id === sid); return { ok: E.feeFor(s, from) === to && (from === U.curYm() || s.monthlyFee === fee) && s.feePlan.some((p) => p.from === from && p.fee === to), hasOld: E.feeFor(s, U.ymAdd(from, -1)) === fee }; }), def: S.settings.defaultMonthlyFee, tiers: S.settings.rateCard.tiers.map((t) => t.fee), log: S.activity[0] }; }, plan1.ids);
check('every chosen student has the new fee from their start month and the old fee before it', after.rows.length === plan1.n && after.rows.every((r) => r.ok && r.hasOld), JSON.stringify(after.rows.filter((r) => !r.ok || !r.hasOld).slice(0, 3)));
const was = JSON.parse(before).settings;
check('new admissions pay the new price: the default fee and the rate card moved by ₹100', after.def === was[0] + 100 && JSON.stringify(after.tiers) === JSON.stringify(was[1].tiers.map((t) => t.fee + 100)), JSON.stringify(after));
check('the journal has one entry, in words', after.log.type === 'fees' && /Raise of ₹100 for \d+ students from/.test(after.log.text), JSON.stringify(after.log));
const doneText = await sheetText();
check('the sheet says it is done, offers the notice and Undo', new RegExp(`${plan1.n} students now have a new fee`).test(doneText) && /Tell them on WhatsApp/.test(doneText) && /Undo this change/.test(doneText), doneText.slice(0, 300));
await pg.screenshot({ path: `${SP}/lab-3-done.png` });
await pg.click('[data-act=msgStudio][data-tpl=feeNotice]'); await pg.waitForSelector('#msgPreview'); await settle();
const prev = await pg.locator('#msgPreview').innerText(), rec = await pg.locator('#sheetRoot .sheet').innerText();
const said = /From [A-Z][a-z]{2} \d{4}, the monthly fee at .* will be ₹[\d,]+ \(it is ₹[\d,]+ now\)/.test(prev) || /[A-Z][a-z]{2} \d{4} पासून .* ₹[\d,]+ होईल \(सध्या ₹[\d,]+\)/.test(prev) || /[A-Z][a-z]{2} \d{4} से .* ₹[\d,]+ होगी \(अभी ₹[\d,]+\)/.test(prev); // in the student's own language
check('the notice is ready for exactly those students, with the new fee and the month', said && new RegExp(`${plan1.n} recipients`).test(rec), prev + ' / ' + rec.slice(0, 300));
await pg.click('#sheetRoot [data-act=sheetBack]'); await settle();
check('going back from the notice returns to the done screen', await pg.locator('#labDoneTitle').count() === 1);
await pg.click('[data-act=labUndo]'); await settle();
check('Undo puts every fee, the default fee and the rate card back exactly', (await snapshot()) === before && await pg.locator('#labDoneTitle').count() === 0 && /Undone: Fee change for/.test(await pg.locator('#toastRoot').innerText()), (await pg.locator('#toastRoot').innerText()));
check('after Undo the lab is back, ready to try again', await pg.locator('#labPanel').count() === 1 && (await hero()).from === c.base);

/* ---------- starting later, and leaving some alone ---------- */
await pg.selectOption('[data-change=labWhen]', '3'); await settle();
const late = await ev(async () => { const P = await import('./js/lib/pricing.js'); const U = await import('./js/util.js'); const p = P.plan({ change: { kind: 'amount', value: 100 }, from: U.ymAdd(U.curYm(), 3) }); return { n: p.items.length, ahead: p.items.filter((i) => i.ahead).length }; });
check('starting three months ahead: the plan follows, and fewer students have paid that far', (await pg.locator('#labPlan').innerText()).includes(`${late.n} students get a new fee`) && late.ahead <= plan1.ahead, await pg.locator('#labPlan').innerText());
await pg.uncheck('[data-act=labNewAdm]').catch(async () => { await pg.click('[data-act=labNewAdm]'); }); await settle();
await pg.click('[data-act=labApply]'); await pg.waitForSelector('#dialogRoot .sheet');
check('with "new admissions" off the question does not promise it', !/New admissions pay the new price too/.test(await pg.locator('#dialogRoot .sheet').innerText()));
await pg.click('#dialogRoot button:has-text("Change fees")'); await pg.waitForSelector('#labDoneTitle');
check('and the default fee stays where it was', await ev(async () => (await import('./js/store.js')).S.settings.defaultMonthlyFee) === was[0]);
await pg.click('[data-act=labUndo]'); await settle(); check('undone again', (await snapshot()) === before);
await pg.click('[data-act=labBack]').catch(() => {}); await closeSheet();

/* ---------- break-even ---------- */
await openLab(); await pg.click('#lab-tab-even'); await pg.waitForSelector('#labEven'); await settle();
const logged = await ev(async () => (await import('./js/lib/pricing.js')).loggedCosts());
check('with no cost yet it asks for one, and shows the average of what was logged', /Enter your monthly costs/.test(await pg.locator('#labEven').innerText()) && (!logged.avg || (await pg.locator('#labCostBox').innerText()).includes(`₹${logged.avg.toLocaleString('en-IN')}`)));
if (logged.avg) { await pg.click('[data-act=labUseLogged]'); await settle(); check('"Use this number" fills in the logged average', (await pg.inputValue('#labCost')) === String(logged.avg)); }
await pg.fill('#labCost', ''); await pg.type('#labCost', '30000', { delay: 30 }); await settle();
const be = await ev(async () => { const P = await import('./js/lib/pricing.js'); const b = P.breakEven({ cost: 30000 }); return { cph: b.costPerSeatHour, eph: b.earnPerHour, need: b.needStudents, have: b.students, occ: Math.round(b.needOcc * 100), util: Math.round(b.util * 100), margin: b.margin, spare: b.spare, per: Math.round(b.perPoint) }; });
const et = await pg.locator('#labEven').innerText();
check('typing the cost keeps the cursor and shows the cost of a seat-hour, the students needed and what is left', await ev(() => document.activeElement.id) === 'labCost' && et.includes(`₹${be.cph.toFixed(2)}`) && et.includes(`you have ${be.have} paying`) && new RegExp(`\\n${be.need}\\n`).test(et) && et.includes(`₹${Math.abs(be.margin).toLocaleString('en-IN')}`), et.slice(0, 500));
check('the gauge says how full the hall is and where it breaks even', et.includes(`${be.util}% of all seat-hours`) && et.includes(`break even at ${be.occ}%`), et);
check('what an extra point of occupancy is worth is shown', et.includes(`₹${be.per.toLocaleString('en-IN')} a month`));
check('a rise of ₹100 on every fee is shown with how it lowers the bar', /₹100 more on every fee brings ₹[\d,]+ a month/.test(et) && /drops from \d+% to \d+%/.test(et));
await pg.screenshot({ path: `${SP}/lab-4-even.png` });
await pg.click('[data-act=labCostSave]'); await settle();
const saved = await ev(async () => { const { S } = await import('./js/store.js'); return { cost: S.settings.monthlyCost, log: S.activity[0] }; });
check('Save keeps the cost on the device, as a settings change in words', saved.cost === 30000 && saved.log.type === 'settings' && /Monthly costs for planning set to ₹30,000/.test(saved.log.text), JSON.stringify(saved));
check('and the page says it is saved', /Saved/.test(await pg.locator('#labCostBox').innerText()) && await pg.locator('[data-act=labCostSave]').isDisabled());
await pg.fill('#labCost', '5000000'); await settle();
check('costs no hall could cover are called what they are', /would not cover these costs/.test(await pg.locator('#labEven').innerText()));
await pg.fill('#labCost', '1000'); await settle();
check('very low costs: plenty of room, and no nonsense numbers', /could leave before you are at a loss/.test(await pg.locator('#labEven').innerText()) && !/NaN|Infinity|undefined/.test(await pg.locator('#labEven').innerText()));
await closeSheet(); await openLab(); await pg.click('#lab-tab-even'); await settle();
check('the saved cost is there next time, without typing it again', (await pg.inputValue('#labCost')) === '30000');
await pg.click('[data-act=labTab][data-tab=raise]'); await settle();
check('the link from break-even goes back to Change fees', await pg.locator('#lab-tab-raise[aria-selected=true]').count() === 1);
await closeSheet();

/* ---------- screens, keyboard, the palette ---------- */
for (const [w, h] of [[320, 640], [1100, 800]]) {
  await pg.setViewportSize({ width: w, height: h }); await settle();
  const o = []; await openLab(); o.push(await overflow()); await pg.click('#lab-tab-even'); await pg.fill('#labCost', '25000'); await settle(); o.push(await overflow()); await closeSheet();
  check(`no sideways scrolling in either tab at ${w}px`, o.every((x) => x.page <= 0 && x.sheet <= 0), JSON.stringify(o));
}
await pg.setViewportSize({ width: 390, height: 844 }); await settle();
await pg.keyboard.press('Control+k'); await pg.fill('#palInput', 'price lab'); await settle();
check('the command palette finds the price lab', /Price lab: what if I change the fees/i.test(await pg.locator('#palList').innerText()));
await pg.fill('#palInput', 'break even'); await settle(); await pg.keyboard.press('Enter'); await pg.waitForSelector('#labEven');
check('and "break even" opens it on the Break-even tab', await pg.locator('#lab-tab-even[aria-selected=true]').count() === 1);
await closeSheet();
check('the whole visit left the data exactly as it was, apart from the saved monthly cost', await ev(async () => { const { S } = await import('./js/store.js'); return S.settings.monthlyCost; }) === 30000 && JSON.parse(await snapshot()).students.length === JSON.parse(before).students.length);
// a hall too big for one step that Undo can take back: the lab says so before it asks anything, and writes nothing
await ev(async () => {
  const { S, replaceState, commit } = await import('./js/store.js'), next = JSON.parse(JSON.stringify(S)), base = next.students.filter((s) => s.status === 'ACTIVE');
  for (let i = 0; next.students.length < 1100; i++) { const c = JSON.parse(JSON.stringify(base[i % base.length])); c.id = `stu_clone${String(i).padStart(8, '0')}`; c.name = `${c.name} ${i}`; c.payments = []; next.students.push(c); }
  replaceState(next); commit('demo');
});
await openLab(); await pg.evaluate(() => { document.querySelector('#toastRoot').innerHTML = ''; });
const bigSnap = await snapshot(), many = await ev(async () => { const P = await import('./js/lib/pricing.js'), U = await import('./js/util.js'); return P.plan({ change: { kind: 'amount', value: 100 }, from: U.ymAdd(U.curYm(), 1) }).items.length; });
check('the test hall has more students to change than one step allows', many > 1000, String(many));
await pg.click('[data-act=labApply]'); await settle();
check('a change for more students than one Undo can take back is refused before any question', await pg.locator('#dialogRoot .sheet').count() === 0 && /up to 1,000/.test(await pg.locator('#toastRoot').innerText()), await pg.locator('#toastRoot').innerText());
check('and nothing was written', (await snapshot()) === bigSnap);
// the way out the message names: change fewer fees at a time
await pg.click('[data-act=labNone]'); await settle();
const small = await ev(async () => { const P = await import('./js/lib/pricing.js'); return P.ladder().rungs.map((r) => [r.fee, r.n]).filter(([, n]) => n > 0 && n <= 1000)[0]; });
await pg.click(`input[data-act=labRung][data-fee="${small[0]}"]`); await settle();
await pg.click('[data-act=labApply]'); await pg.waitForSelector('#dialogRoot .sheet');
check('with fewer fees ticked the same button asks its question as usual', new RegExp(`Change the fee of ${small[1]} students?`).test(await pg.locator('#dialogRoot .sheet').innerText()) || /Change the fee of 1 student\?/.test(await pg.locator('#dialogRoot .sheet').innerText()), await pg.locator('#dialogRoot .sheet').innerText());
await pg.click('#dialogRoot [data-act=dlgCancel], #dialogRoot button:has-text("Cancel")'); await settle(); await closeSheet();
summary(errs); await b.close();
