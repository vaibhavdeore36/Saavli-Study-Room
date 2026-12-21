// The History screen in a real browser: every change listed with who and when, what changed in plain words, filters, the
// built-in check (also against data edited outside the app), seal lookup, per-student history, and all the ways in.
import { launch, URL_, check, summary, step, SP } from './lib.mjs';
const { b, pg, errs } = await launch({ w: 390, h: 844 });
await pg.goto(URL_, { waitUntil: 'networkidle' });
await pg.click('[data-act=loadDemo]'); await pg.waitForTimeout(800);

// some history to look at: a payment, an expense, a seat tag, a fee change, a void and its undo
const made = await pg.evaluate(async () => {
  const ops = await import('./js/ops.js'); const st = await import('./js/store.js'); const { S } = st;
  const s = S.students.find((x) => x.status === 'ACTIVE'), day = new Date().toLocaleDateString('en-CA');
  const pay = ops.recordPayment(s.id, { months: ['2027-04'], amount: 700, mode: 'UPI', date: day });
  ops.addExpense(day, { service: 'Electricity / AC', amount: 1250, note: 'history test', mode: 'Cash' });
  ops.setSeatTags(3, ['Window']);
  ops.setFee(s.id, s.monthlyFee + 100, '2027-05');
  ops.voidPayment(s.id, pay.id, 'Test void');
  st.undo(); // takes the void back
  await st.saveNow();
  return { id: s.id, name: s.name, receipt: pay.receiptNo, seal: st.ledger.seal() };
});
const sheet = '#sheetRoot .sheet', rows = `${sheet} details[data-hk^=e]`;
const titles = () => pg.$$eval(`${rows} summary .pii`, (els) => els.map((e) => e.textContent.trim()));
const open = async () => { await pg.click('#hdr [data-act=settings]'); await pg.click(`${sheet} [data-act=openHistory]`); await pg.waitForSelector(rows); };
const verdict = () => pg.locator(`${sheet} [role=status]`).first().innerText();
const editState = (fn) => pg.evaluate(([src]) => new Promise((res, rej) => { const f = new Function('st', src); const r = indexedDB.open('saavli-pwa'); r.onerror = () => rej(r.error); r.onsuccess = () => { const tx = r.result.transaction('kv', 'readwrite'), kv = tx.objectStore('kv'), q = kv.get('state'); q.onsuccess = () => { const st = q.result, out = f(st); kv.put(st, 'state'); tx.oncomplete = () => { r.result.close(); res(out); }; }; }; }), [fn]);

await open();
await pg.waitForSelector('text=History is intact', { timeout: 6000 });
check('the History screen opens from Settings and says the history is intact', (await pg.locator('#sheetTitle').innerText()) === 'History' && (await verdict()).includes('The data matches the history'), await verdict());
check('the seal on screen is the real ledger seal', (await pg.locator(`${sheet} [data-act=histCopySeal]`).innerText()).includes(`#${made.seal.seq} · ${made.seal.short}`), JSON.stringify(made.seal));
const t = await titles();
check('every change is listed, newest first, under Today', t.length === 7 && t[0] === 'Undid: Payment void' && t.some((x) => x.startsWith('₹700 from')) && (await pg.locator(`${sheet} h3`).first().textContent()) === 'Today', JSON.stringify(t));
check('the start of the history is shown as a quiet checkpoint line', (await pg.locator(`${sheet} [data-hk^=e]:not(details)`).count()) === 1 && (await pg.locator(`${sheet} [data-hk^=e]:not(details)`).innerText()).includes('History started'));
await pg.screenshot({ path: `${SP}/history-1-list.png` });

// expanding an entry shows exactly what changed, and the fingerprint is the stored one
const expand = async (row) => { await row.locator('summary').click(); await row.locator('ul li').first().waitFor({ state: 'visible' }); return row.innerText(); };
const payRow = pg.locator(`${sheet} details`, { hasText: '(UPI)' });
const body = await expand(payRow);
check('a payment expands to a receipt line with amount, mode and months', body.includes(`Receipt ${made.receipt}`) && body.includes('₹700 · UPI') && body.includes('Apr 2027') && body.includes('Change #'), body);
const stored = await pg.evaluate(async () => { const { readJournal } = await import('./js/store.js'); return (await readJournal({ limit: 50 })).find((e) => e.text.startsWith('₹700 from')); });
check('the fingerprint shown is the stored entry\'s own', body.includes(stored.hash) && body.includes(stored.prev) && body.includes(`#${stored.seq}`));
const feeBody = await expand(pg.locator(`${sheet} details`, { hasText: 'Fee of' }));
check('a fee change shows the schedule before and after', feeBody.includes('Fee schedule') && feeBody.includes('→') && feeBody.includes('₹700 from May 2027'), feeBody.replace(/\n+/g, ' | '));
const voidBody = await expand(pg.locator(`${sheet} details`, { hasText: 'Voided receipt' }));
check('a void reads as one line with its reason', voidBody.includes('reason: Test void'), voidBody);
await pg.screenshot({ path: `${SP}/history-2-expanded.png` });
await payRow.locator('[data-act=histRaw]').click(); await payRow.locator('pre').waitFor();
check('the raw patch can be shown for anyone who wants the detail', (await payRow.locator('pre').innerText()).includes('"p"'));

// the open parts stay open when the screen repaints (here: after a check)
const openBefore = await pg.locator(`${rows}[open]`).count();
await pg.click(`${sheet} [data-act=histCheck][data-depth=all]`); await pg.waitForSelector('text=The whole history checks out', { timeout: 6000 });
check('Check everything passes on untouched data and keeps the open entries open', (await pg.locator(`${rows}[open]`).count()) === openBefore && openBefore === 3 && (await verdict()).includes('8 entries'), `${openBefore} ${await verdict()}`);

// filters
const count = async (f) => { await pg.click(`${sheet} [data-act=histFilter][data-f=${f}]`); await pg.waitForTimeout(150); return (await titles()).length; };
const c = { money: await count('money'), students: await count('students'), hall: await count('hall'), undo: await count('undo'), all: await count('all') };
check('the filters sort changes into Money, Students, Hall and Undo', c.money === 5 && c.students === 1 && c.hall === 1 && c.undo === 1 && c.all === 7, JSON.stringify(c));
check('the chosen filter is marked for screen readers', (await pg.getAttribute(`${sheet} [data-f=all]`, 'aria-pressed')) === 'true' && (await pg.getAttribute(`${sheet} [data-f=money]`, 'aria-pressed')) === 'false');

// checking a seal printed on a receipt or saved in a backup
await pg.locator(`${sheet} summary`, { hasText: 'Check a seal' }).click();
const seal = async (text) => { await pg.fill(`${sheet} #sealText`, text); await pg.click(`${sheet} form[data-form=histSeal] button`); await pg.waitForTimeout(300); return pg.locator(`${sheet} form[data-form=histSeal] ~ p`).innerText(); };
const m1 = await seal(`#${made.seal.seq} · ${made.seal.short}`), m2 = await seal(`#${made.seal.seq} · deadbeef`), m3 = await seal(`#${made.seal.seq + 50} · deadbeef`), m4 = await seal('hello');
check('a seal from this history matches', m1.startsWith('Matches.'), m1);
check('a seal with another fingerprint is refused', m2.includes('fingerprint is different'), m2);
check('a seal from a later point says where this history ends', m3.includes(`only goes up to #${made.seal.seq}`), m3);
check('text that is not a seal gets a hint', m4.includes('the way it is printed'), m4);
check('the seal panel stays open after checking', (await pg.locator(`${sheet} details[data-hk=seal][open]`).count()) === 1);

// keyboard: Enter on an entry opens and closes it
await pg.locator(`${rows} summary`).nth(2).focus(); const was = await pg.locator(rows).nth(2).evaluate((d) => d.open);
await pg.keyboard.press('Enter'); const now = await pg.locator(rows).nth(2).evaluate((d) => d.open);
check('entries open and close from the keyboard', was !== now);

// privacy mode blurs what is listed
await pg.evaluate(() => document.documentElement.classList.add('privacy'));
check('privacy mode blurs the entries', (await pg.locator(`${rows} summary .pii`).first().evaluate((e) => getComputedStyle(e).filter)).includes('blur'));
await pg.evaluate(() => document.documentElement.classList.remove('privacy'));

// the receipt image carries the ledger seal, and that seal matches this history
const stamp = await pg.evaluate(async (id) => {
  const { renderReceipt } = await import('./js/views/receipt.js'); const { S, ledger } = await import('./js/store.js'); const J = await import('./js/core/journal.js');
  const said = []; const orig = CanvasRenderingContext2D.prototype.fillText; CanvasRenderingContext2D.prototype.fillText = function (t, ...a) { said.push(String(t)); return orig.call(this, t, ...a); };
  const s = S.students.find((x) => x.id === id); await renderReceipt(s, s.payments.find((p) => !p.voided)); CanvasRenderingContext2D.prototype.fillText = orig;
  return { said, expect: `Ledger seal ${J.sealLabel(ledger.seal())}` };
}, made.id);
check('the receipt image prints the ledger seal', stamp.said.includes(stamp.expect) && stamp.said.some((t) => t.startsWith('Computer-generated receipt')), JSON.stringify(stamp.said.slice(-3)));
const receiptSeal = stamp.expect.replace('Ledger seal ', '');
await pg.evaluate(async () => (await import('./js/ui.js')).closeSheet()); await pg.waitForTimeout(250);
await open(); await pg.locator(`${sheet} summary`, { hasText: 'Check a seal' }).click();
check('the seal printed on a receipt checks out in History', (await seal(receiptSeal)).startsWith('Matches.'));
await pg.evaluate(async () => (await import('./js/ui.js')).closeSheet()); await pg.waitForTimeout(250);

// the other ways in: command palette, Today, a student
await pg.keyboard.press('Escape'); await pg.waitForTimeout(250);
await pg.keyboard.press('Control+k'); await pg.fill('#palInput', 'history'); await pg.keyboard.press('Enter'); await pg.waitForSelector(rows);
check('the command palette opens History', (await pg.locator('#sheetTitle').innerText()) === 'History');
await pg.evaluate(async () => { (await import('./js/ui.js')).closeSheet(); window.saavli.go('today'); }); await pg.waitForTimeout(400);
await pg.click('#main [data-act=openHistory]'); await pg.waitForSelector(rows);
check('Today\'s "See all" opens History', (await pg.locator('#sheetTitle').innerText()) === 'History');
await pg.evaluate(async () => (await import('./js/ui.js')).closeSheet()); await pg.waitForTimeout(250);
await pg.evaluate(async (id) => (await import('./js/ui.js')).actions.openStudent({ id }), made.id); await pg.waitForSelector(`${sheet} [data-act=openHistory][data-student]`);
await pg.click(`${sheet} [data-act=openHistory][data-student]`); await pg.waitForSelector(rows); await pg.waitForTimeout(300);
const mine = await titles();
check('a student\'s History lists only changes that touched them', mine.length === 4 && mine.every((x) => !x.includes('Expense') && !x.includes('seat')) && (await pg.locator('#sheetRoot .sheet').innerText()).includes(`Changes to ${made.name}`), JSON.stringify(mine));
await pg.click(`${sheet} [data-act=histAllPeople]`); await pg.waitForTimeout(300);
check('"Only this student" can be switched off to see everything', (await titles()).length === 7);
await pg.click(`${sheet} [data-act=sheetBack]`); await pg.waitForTimeout(200);
check('the back arrow returns to the student', (await pg.locator('#sheetTitle').innerText()) === made.name);
await pg.evaluate(async () => (await import('./js/ui.js')).closeSheet()); await pg.waitForTimeout(250);

// data edited outside the app is caught and reported
const original = await editState("const s = st.students[0]; const o = s.name; s.name = 'Edited Outside'; return o;");
await pg.reload({ waitUntil: 'networkidle' }); await pg.waitForTimeout(500);
await open(); await pg.waitForSelector('text=do not match', { timeout: 6000 });
check('data edited outside the app is reported, with a way to back up at once', (await verdict()).includes('The data and the history do not match') && (await pg.locator(`${sheet} [data-act=backupDownload]`).count()) === 1, await verdict());
await pg.screenshot({ path: `${SP}/history-3-mismatch.png` });
await pg.evaluate(async () => (await import('./js/ui.js')).closeSheet()); await pg.waitForTimeout(250);
await editState(`st.students[0].name = ${JSON.stringify(original)};`);
await pg.reload({ waitUntil: 'networkidle' }); await pg.waitForTimeout(500);
await open(); await pg.waitForSelector('text=History is intact', { timeout: 6000 });
check('putting the data back makes the check pass again', true);
await pg.evaluate(async () => (await import('./js/ui.js')).closeSheet()); await pg.waitForTimeout(250);

// a long history is read in pages
await pg.evaluate(async () => { const ops = await import('./js/ops.js'); const day = new Date().toLocaleDateString('en-CA'); for (let i = 0; i < 130; i++) ops.addExpense(day, { service: 'Electricity / AC', amount: 10 + i, note: `bulk ${i}`, mode: 'Cash' }); await (await import('./js/store.js')).saveNow(); });
await open(); await pg.waitForTimeout(500);
const first = await pg.locator('[data-hk^=e]').count();
check('the first page holds 100 entries and offers older ones', first === 100 && (await pg.locator(`${sheet} [data-act=histMore]`).count()) === 1, String(first));
await pg.click(`${sheet} [data-act=histMore]`); await pg.waitForSelector('text=That is everything this device has kept', { timeout: 6000 });
const total = await pg.evaluate(async () => (await (await import('./js/store.js')).readJournal({ limit: 100000 })).length);
check('loading older changes reaches the very first entry, none lost or repeated', (await pg.locator('[data-hk^=e]').count()) === total && total > 130, `${await pg.locator('[data-hk^=e]').count()} of ${total}`);
await pg.screenshot({ path: `${SP}/history-4-long.png` });
summary(errs); await b.close();
