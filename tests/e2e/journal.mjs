// The change journal in a real browser: written together with the data, one chain across reloads and tabs, tamper
// detection on the stored entries, and still working (in memory) when the browser refuses to store anything.
import { launch, fakeClock, URL_, check, summary, step } from './lib.mjs';
const { b, ctx, pg, errs } = await launch({ w: 390, h: 844 });
await pg.goto(URL_, { waitUntil: 'networkidle' });
await pg.click('[data-act=loadDemo]'); await pg.waitForTimeout(800);

/** Reads the journal from storage (after flushing) and verifies the chain against the in-memory head. */
const look = (page) => page.evaluate(async () => {
  const { readJournal, ledger, saveNow } = await import('./js/store.js'); const J = await import('./js/core/journal.js');
  await saveNow(); const rows = (await readJournal({ limit: 100000 })).reverse();
  return { head: ledger.head, pending: ledger.pending.length, fault: ledger.fault, count: rows.length, verify: J.verifyChain(rows, { seal: { seq: ledger.head.seq, hash: ledger.head.hash } }), rows: rows.map((r) => ({ seq: r.seq, kind: r.kind, op: r.op, text: r.text, act: r.act, prev: r.prev, hash: r.hash, st: r.st, stats: r.stats })) };
});
const pay = (page, months) => page.evaluate(async (m) => {
  const ops = await import('./js/ops.js'); const { S } = await import('./js/store.js'); const s = S.students.find((x) => x.status === 'ACTIVE');
  ops.recordPayment(s.id, { months: m, amount: 600, mode: 'Cash', date: new Date().toLocaleDateString('en-CA') }); return { name: s.name, act: S.activity[0].id };
}, months);
const rawState = (page) => page.evaluate(() => new Promise((res, rej) => { const r = indexedDB.open('saavli-pwa'); r.onerror = () => rej(r.error); r.onsuccess = () => { const q = r.result.transaction('kv').objectStore('kv').get('state'); q.onsuccess = () => { r.result.close(); res(q.result); }; }; }));

let j = await look(pg);
check('the history starts with a checkpoint, and loading demo data adds a second one', j.count === 2 && j.rows[0].kind === 'checkpoint' && j.rows[0].op === 'start' && j.rows[1].kind === 'restore' && j.rows[1].op === 'demo' && j.rows[1].stats.students > 10 && !!j.rows[1].st, JSON.stringify(j.rows));
check('the chain verifies against the sealed head', j.verify.ok === true && j.head.seq === 2, JSON.stringify(j.verify));

const p1 = await pay(pg, ['2027-03']); j = await look(pg);
const e2 = j.rows.at(-1);
check('a payment adds an entry that says what happened and links the audit line', j.count === 3 && e2.kind === 'change' && e2.op === 'pay' && e2.text.includes(p1.name) && e2.act === p1.act && e2.prev === j.rows[1].hash, JSON.stringify(e2));
check('nothing is left waiting to be written', j.pending === 0 && j.fault === null && j.verify.ok);

// the stored state and the stored journal agree: undoing every entry after the checkpoint from the stored state gives the checkpoint's fingerprint
const agree = () => pg.evaluate(async () => {
  const { readJournal } = await import('./js/store.js'); const J = await import('./js/core/journal.js'); const D = await import('./js/core/diff.js');
  const db = await new Promise((res, rej) => { const r = indexedDB.open('saavli-pwa'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  const state = await new Promise((res) => { const q = db.transaction('kv').objectStore('kv').get('state'); q.onsuccess = () => res(q.result); }); db.close();
  const rows = (await readJournal({ limit: 100000 })).reverse(); const cp = [...rows].reverse().find((r) => r.kind === 'restore');
  const v = D.copy(J.view(state)); const after = rows.filter((r) => r.seq > cp.seq).reverse(); let bad = null;
  for (const e of after) { if (!e.ch) continue; const r = D.applyPatch(v, D.invert(e.ch)); if (!r.ok) { bad = { seq: e.seq, conflicts: r.conflicts.slice(0, 2) }; break; } }
  return { entries: after.length, bad, match: !bad && J.stateHash(v) === cp.st };
});
let a = await agree();
check('the stored data equals the checkpoint plus every journal entry after it', a.match && a.entries === 1, JSON.stringify(a));

// reload: the same chain continues
const before = j.head; await pg.reload({ waitUntil: 'networkidle' }); await pg.waitForTimeout(500);
j = await look(pg);
check('after a reload the journal picks up where it stopped, with no extra entries', j.head.seq === before.seq && j.head.hash === before.hash && j.verify.ok && j.count === 3, JSON.stringify(j.head));
await pg.evaluate(async () => { const ops = await import('./js/ops.js'); ops.addExpense(new Date().toLocaleDateString('en-CA'), { service: 'Electricity / AC', amount: 321, note: 'journal test', mode: 'UPI' }); });
j = await look(pg);
check('a change after the reload continues the chain', j.count === 4 && j.rows[3].prev === j.rows[2].hash && j.rows[3].op === 'expense' && j.verify.ok, JSON.stringify(j.rows[3]));
a = await agree(); check('stored data still equals checkpoint plus entries', a.match && a.entries === 2, JSON.stringify(a));

// the built-in check: recent and complete, then data edited outside the app
const verify = (depth) => pg.evaluate(async (d) => { const { verifyHistory } = await import('./js/store.js'); const r = await verifyHistory({ depth: d }); return { ok: r.ok, why: r.deep?.why || r.chain?.why || r.why, from: r.deep?.from?.kind, checked: r.deep?.checked, entries: r.entries }; }, depth);
let v = await verify('recent'); check('Check history (recent) passes on untouched data', v.ok === true && v.entries >= 3, JSON.stringify(v));
v = await verify('all'); check('Check history (all) passes and goes back to the demo checkpoint', v.ok === true && v.from === 'restore', JSON.stringify(v));
const editState = (page, fn) => page.evaluate(([src]) => new Promise((res, rej) => { const f = new Function('st', src); const r = indexedDB.open('saavli-pwa'); r.onerror = () => rej(r.error); r.onsuccess = () => { const tx = r.result.transaction('kv', 'readwrite'), kv = tx.objectStore('kv'), q = kv.get('state'); q.onsuccess = () => { const st = q.result, out = f(st); kv.put(st, 'state'); tx.oncomplete = () => { r.result.close(); res(out); }; }; }; }), [fn]);
const oldName = await editState(pg, "const s = st.students[0]; const o = s.name; s.name = 'Edited Outside'; return o;");
await pg.reload({ waitUntil: 'networkidle' }); await pg.waitForTimeout(500);
v = await verify('recent'); check('a student renamed directly in storage is detected as a data/history mismatch', v.ok === false && /does not match the fingerprint/.test(v.why), JSON.stringify(v));
await editState(pg, `st.students[0].name = ${JSON.stringify(oldName)};`); await pg.reload({ waitUntil: 'networkidle' }); await pg.waitForTimeout(500);
v = await verify('recent'); check('putting the name back makes the check pass again', v.ok === true, JSON.stringify(v));

// tampering with the stored entries is detected
const tamper = (page, seq, text) => page.evaluate(([n, t]) => new Promise((res, rej) => { const r = indexedDB.open('saavli-pwa'); r.onerror = () => rej(r.error); r.onsuccess = () => { const key = `j:${String(n).padStart(10, '0')}`, tx = r.result.transaction('kv', 'readwrite'), st = tx.objectStore('kv'), q = st.get(key); q.onsuccess = () => { const e = q.result, old = e.text; e.text = t; st.put(e, key); tx.oncomplete = () => { r.result.close(); res(old); }; }; }; }), [seq, text]);
const original = await tamper(pg, 2, '₹1 from nobody');
j = await look(pg);
check('an entry edited directly in storage is reported at that entry', j.verify.ok === false && j.verify.seq === 2 && /changed after/.test(j.verify.why), JSON.stringify(j.verify));
await tamper(pg, 2, original); j = await look(pg);
check('restoring the entry makes the chain verify again', j.verify.ok === true);

// a second tab: broadcast keeps one chain; a stale head is linked onto what storage holds
const pg2 = await ctx.newPage(); pg2.on('pageerror', (e) => errs.push('[pageerror2] ' + e.message));
await pg2.addInitScript(() => { window.print = () => {}; }); await pg2.goto(URL_, { waitUntil: 'networkidle' }); await pg2.waitForTimeout(500);
await pay(pg, ['2027-04']); await pg.evaluate(async () => (await import('./js/store.js')).saveNow()); await pg2.waitForTimeout(700);
const h1 = await pg.evaluate(async () => (await import('./js/store.js')).ledger.head), h2 = await pg2.evaluate(async () => (await import('./js/store.js')).ledger.head);
check('another tab follows the same head after a save', h1.seq === h2.seq && h1.hash === h2.hash, `${h1.seq} vs ${h2.seq}`);
await pay(pg2, ['2027-05']); j = await look(pg2);
check('the second tab continues the chain from the first tab\'s entries', j.verify.ok && j.rows.at(-1).prev === j.rows.at(-2).hash && j.rows.at(-2).seq === h1.seq, JSON.stringify(j.verify));

// simulate an entry written by another tab that this tab has not heard about yet
await pg2.waitForTimeout(600);
const forged = await pg2.evaluate(async () => {
  const { ledger } = await import('./js/store.js'); const J = await import('./js/core/journal.js');
  const e = { seq: ledger.head.seq + 1, t: new Date().toISOString(), by: 'Other tab', dev: 'd_other', kind: 'note', op: 'note', text: 'written by a tab we have not heard from', prev: ledger.head.hash }; e.hash = J.hashEntry(e);
  await new Promise((res, rej) => { const r = indexedDB.open('saavli-pwa'); r.onerror = () => rej(r.error); r.onsuccess = () => { const tx = r.result.transaction('kv', 'readwrite'); tx.objectStore('kv').add(e, J.jkey(e.seq)); tx.oncomplete = () => { r.result.close(); res(); }; }; });
  return e;
});
await pay(pg2, ['2027-06']); j = await look(pg2);
const mine = j.rows.at(-1), theirs = j.rows.at(-2);
check('an entry written meanwhile by another tab is kept and ours is linked after it', j.verify.ok && theirs.hash === forged.hash && mine.prev === forged.hash && mine.seq === forged.seq + 1 && mine.op === 'pay', JSON.stringify({ v: j.verify, theirs: theirs.seq, mine: mine.seq }));
check('the in-memory head matches storage after the relink', j.head.seq === mine.seq && j.head.hash === mine.hash && j.pending === 0);
await pg2.close();

// storage refused (private mode, quota): the app keeps working and the journal keeps a chain in memory
const ctx2 = await fakeClock(await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-IN', timezoneId: 'Asia/Kolkata' }));
const pg3 = await ctx2.newPage(); const errs3 = []; pg3.on('pageerror', (e) => errs3.push(e.message));
await pg3.addInitScript(() => { window.print = () => {}; Object.defineProperty(window, 'indexedDB', { get() { throw new Error('storage blocked for this test'); }, configurable: true }); });
await pg3.goto(URL_, { waitUntil: 'networkidle' });
await pg3.click('[data-act=loadDemo]'); await pg3.waitForTimeout(600); await pay(pg3, ['2027-03']);
const mem = await pg3.evaluate(async () => { const { ledger, meta } = await import('./js/store.js'); const J = await import('./js/core/journal.js'); await new Promise((r) => setTimeout(r, 500)); return { n: ledger.tail.length, ok: J.verifyChain(ledger.tail).ok, pending: ledger.pending.length, dbOk: meta.dbOk, fault: ledger.fault }; });
check('without storage the app still records a verifiable chain in memory (start, demo, payment)', mem.n === 3 && mem.ok && mem.dbOk === false && mem.fault === null && errs3.length === 0, JSON.stringify({ ...mem, errs3 }));
await ctx2.close();
summary(errs); await b.close();
