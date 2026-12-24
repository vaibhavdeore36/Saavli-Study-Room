// match.js - "Match a statement": drop in a bank or UPI statement and see who paid, instead of typing each payment.
// Reading the file is lib/statement.js and finding the student is lib/matching.js (both pure and tested); saving is in ops.js.
// This file shows the result in four piles and wires the buttons. A match is only a proposal: nothing is recorded until the owner accepts it,
// and everything that is recorded can be undone in one step. The statement itself is never stored, only the reference and the payer's name.
import { html, raw, inr, plural, fmtDate, todayStr, addDays, daysBetween, ymLabelFull, toCSV } from '../util.js';
import { S, meta } from '../store.js';
import { activeStudents, feeSummary } from '../engine.js';
import { recordFromStatement, linkReceipts, dismissCredits, restoreCredit } from '../ops.js';
import { ic, register, actions, inputs, openSheet, sheetHead, refreshSheet, empty, toast, toastUndo, options } from '../ui.js';
import { registry } from '../core/registry.js';
import { readStatement, modeOf } from '../lib/statement.js';
import { matchAll, plan, openMonths } from '../lib/matching.js';

const PAGE = 25, FIND = 8;
const TABS = [['ready', 'Ready'], ['look', 'To check'], ['books', 'In books'], ['rest', 'Settled']];
const fresh = () => ({
  step: 'add', text: '', pasted: '', name: '', err: '', res: null, table: null, cols: null,
  mt: null, key: '', tab: 'ready', hold: new Set(), asNew: new Set(), sel: new Map(), skip: new Set(), pick: new Map(), find: false, q: '', limit: { ready: PAGE, books: PAGE, rest: PAGE, unseen: 10 },
});
let m = fresh(); // what the open screen is showing: the step, the statement, and the choices made so far (nothing of it is saved)

/** The matching is worked out once per change of data (and per day), however often the screen repaints. */
function current() {
  const key = `${meta.rev}|${todayStr()}`;
  if (!m.mt || m.key !== key) { m.mt = matchAll({ credits: m.res.credits, range: m.res.range }); m.key = key; }
  return m.mt;
}
/** What a credit is for the owner: a "sure" one they doubted, or a "booked" one they say is new, is looked at like any other. */
const kindOf = (it) => (((it.kind === 'sure' && m.hold.has(it.credit.key)) || (it.kind === 'booked' && m.asNew.has(it.credit.key))) ? (it.pick ? 'check' : 'none') : it.kind);
function piles() {
  const mt = current(), p = { ready: [], look: [], books: [], rest: [] };
  for (const it of mt.items) { const k = kindOf(it); (k === 'sure' ? p.ready : k === 'check' || k === 'none' ? p.look : k === 'booked' ? p.books : p.rest).push(it); }
  p.look.sort((a, b) => (b.pick ? b.pick.score : -1) - (a.pick ? a.pick.score : -1) || a.n - b.n); // the likely ones first
  return { mt, p };
}
const isOn = (key, dflt) => (m.sel.has(key) ? m.sel.get(key) : dflt);
const itemOf = (key) => current().items.find((x) => x.credit.key === key) || null;

/* ---------- small pieces ---------- */
const seatsOf = (s) => [...new Set(s.slots.map((x) => x.seat))];
const seatChip = (s) => { const n = seatsOf(s); return n.length ? html`<span class="chip chip-seat">${n.length > 1 ? 'Seats' : 'Seat'} ${n.map((x) => `#${x}`).join(', ')}</span>` : ''; };
const said = (c) => String(c.text || '').replace(/\s+/g, ' ').trim();
const clip = (t, n) => (t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t);
const letter = (i) => (i < 26 ? String.fromCharCode(65 + i) : letter(Math.floor(i / 26) - 1) + String.fromCharCode(65 + (i % 26)));
const sum = (list) => list.reduce((n, it) => n + it.credit.amount, 0);
const when = (days) => (days === 0 ? 'on the same day' : days > 0 ? `${plural(days, 'day')} later` : `${plural(-days, 'day')} earlier`);
const note = (tone, text) => html`<div role="${tone === 'bad' ? 'alert' : 'status'}" class="rounded-xl border p-3 text-[13px] font-semibold ${tone === 'bad' ? 'border-bad-bd bg-bad-bg text-bad-fg' : tone === 'ok' ? 'border-ok-bd bg-ok-bg text-ok-fg' : 'border-warn-bd bg-warn-bg text-warn-fg'}">${text}</div>`;
/** Repaint, then put the keyboard back where it was (the repaint replaces the buttons). */
const keep = (sel) => { refreshSheet(); const el = sel && document.querySelector(sel); if (el) el.focus({ preventScroll: true }); };
const go = (step) => { m.step = step; keep('#mtStep'); const sh = document.querySelector('#sheetRoot .sheet'); if (sh) sh.scrollTop = 0; };

/* ---------- step 1: add the statement ---------- */
function addStep() {
  return html`<div id="mtStep" tabindex="-1" class="outline-none" aria-label="Add a statement">
    <p class="text-[13px] text-mute">Drop in your bank or UPI statement and I will find who paid, so you do not have to type each payment. Nothing is saved until you approve it.</p>
    <div class="mt-4 grid gap-3">
      <label class="btn btn-p btn-block filebtn min-h-[48px] cursor-pointer">${ic('file-spreadsheet', 18)}Choose a statement file<input type="file" class="sr-only" accept=".csv,.tsv,.txt,text/csv,text/plain" data-change="mtFile"></label>
      <div class="flex items-center gap-3 text-[11px] font-bold uppercase tracking-wide text-faint" aria-hidden="true"><span class="h-px flex-1 bg-line"></span>or paste<span class="h-px flex-1 bg-line"></span></div>
      <textarea class="field min-h-[130px] font-mono text-[12px]" rows="6" spellcheck="false" autocomplete="off" aria-label="Pasted statement" placeholder="Paste the rows of the statement, or the credit alerts the bank sent you" data-input="mtText">${m.pasted}</textarea>
      <button class="btn btn-p btn-block" data-act="mtRead" ${m.pasted.trim() ? '' : 'disabled'}>${ic('clipboard-paste', 16)}Read what I pasted</button>
    </div>
    ${m.err ? html`<div class="mt-3">${note('bad', m.err)}</div>` : ''}
    ${S.settings.demo ? html`<button class="btn btn-s btn-block mt-3" data-act="mtSample">${ic('sparkles', 15)}Try it with a sample statement</button>` : ''}
    <details class="mt-4 rounded-2xl border border-line bg-card p-3"><summary class="cursor-pointer text-[13px] font-bold">Where do I get the statement?</summary><div class="mt-2 space-y-1.5 text-[12px] text-mute">
      <p>In your bank's net banking or app, open the account statement, choose the dates, and download it as <b>CSV</b>. If you only get Excel or PDF, open it and save it as CSV, or select the rows and paste them here.</p>
      <p>You can also paste the credit alerts (SMS or email) your bank sends. UPI apps are not needed: the bank statement already shows each payment that came in.</p></div></details>
    <p class="muted mt-4 flex gap-2">${ic('lock', 14, 'mt-px')}<span>Your statement is read on this device and never sent anywhere. Only the payments you approve are saved, with the bank reference and the payer's name.</span></p></div>`;
}
const looksBinary = (t) => {
  const head = t.slice(0, 4000);
  if (/^PK\u0003\u0004/.test(head)) return 'That is an Excel file. Open it, choose Save as, pick CSV, and choose the CSV file here. Or select the rows, copy them and paste them below.';
  if (/^%PDF/.test(head)) return 'That is a PDF. Most banks can also give the statement as a CSV or Excel file. Or select the rows in the PDF, copy them and paste them below.';
  if (head.includes('\u0000') || (head.match(/\uFFFD/g) || []).length > 20) return 'I cannot read that kind of file. Use a CSV or text file, or copy the rows and paste them below.';
  return '';
};
/** Read the text and go to the right step: the piles, the column check, or back here with a reason. */
function load(text, name = '') {
  m = { ...fresh(), text, name, pasted: name ? '' : text };
  const bad = looksBinary(text); if (bad) { m.err = bad; m.text = ''; return keep('#mtStep'); }
  let res; try { res = readStatement(text, { today: todayStr() }); } catch { m.err = 'Something in that file confused me. Try a CSV download, or paste the rows.'; return keep('#mtStep'); }
  m.res = res; m.table = res.table;
  if (!res.credits.length && res.table && res.kind === 'none') { m.cols = colsFrom(res.table); m.err = res.notes[0] || ''; return go('columns'); }
  if (res.kind === 'none') { m.err = res.notes[0] || 'I could not find any money received in that.'; m.res = null; return keep('#mtStep'); }
  start();
}
function start() {
  const { p } = piles(); m.tab = ['ready', 'look', 'books', 'rest'].find((k) => p[k].length) || 'ready'; go('deck');
}

/* ---------- step 2: check the columns (only when the statement could not be read for sure) ---------- */
const colsFrom = (t) => ({ header: t.header, date: t.map.date, text: [...t.map.text], ref: t.map.ref, credit: t.map.credit });
const nameOf = (t, i) => String((t.rows[m.cols.header] || [])[i] || '').trim() || `Column ${letter(i)}`;
const widthOf = (t) => Math.min(14, Math.max(...t.rows.slice(0, 40).map((r) => r.length)));
function columnsStep() {
  const t = m.table, c = m.cols, w = widthOf(t), cols = Array.from({ length: w }, (_, i) => i);
  const pick = (k, none) => [...(none ? [[-1, none]] : c[k] < 0 ? [[-1, 'Choose a column']] : []), ...cols.map((i) => [i, `${letter(i)}: ${clip(nameOf(t, i), 26)}`])];
  const sel = (k, label, none, hint) => html`<div><label class="lbl" for="mtc-${k}">${label}</label><select id="mtc-${k}" class="field" data-change="mtCol" data-k="${k}">${options(pick(k, none), c[k])}</select>${hint ? html`<div class="mt-1 text-[11px] text-faint">${hint}</div>` : ''}</div>`;
  const rows = t.rows.slice(c.header + 1, c.header + 6), hot = (i) => i === c.date || i === c.credit || i === c.ref || c.text.includes(i);
  const rowName = (r, i) => `Row ${i + 1}: ${clip(r.filter(Boolean).slice(0, 4).join(' · '), 44) || '(empty)'}`;
  return html`<div id="mtStep" tabindex="-1" class="outline-none" aria-label="Check the columns">
    <p class="text-[13px] text-mute">${m.err ? m.err : 'Tell me which column is which, and I will read the statement again.'}</p>
    <div class="mt-4 grid gap-3 sm:grid-cols-2">
      <div class="sm:col-span-2"><label class="lbl" for="mtc-header">Row with the column titles</label><select id="mtc-header" class="field" data-change="mtCol" data-k="header">${options(t.rows.slice(0, 15).map((r, i) => [i, rowName(r, i)]), c.header)}</select></div>
      ${sel('date', 'Date', '', '')}${sel('credit', 'Money received', '', 'The column that only has money coming in, often called Deposit or Credit.')}
      ${sel('ref', 'Reference (optional)', 'None', 'A column with the transaction number, if the statement has one.')}</div>
    <div class="mt-4"><div class="lbl" id="mtc-text">Details: the columns that say who paid</div><div class="flex flex-wrap gap-1.5" role="group" aria-labelledby="mtc-text">${cols.map((i) => html`<button type="button" class="fchip ${c.text.includes(i) ? 'on' : ''}" aria-pressed="${String(c.text.includes(i))}" data-act="mtColText" data-i="${i}">${letter(i)}: ${clip(nameOf(t, i), 22)}</button>`)}</div></div>
    <div class="mt-4"><div class="lbl">What the first rows look like</div><div class="overflow-x-auto rounded-xl border border-line"><table class="w-full text-left text-[12px]"><thead><tr>${cols.map((i) => html`<th scope="col" class="whitespace-nowrap border-b border-line px-2 py-1.5 text-[11px] font-extrabold ${hot(i) ? 'bg-acc-bg text-acc-fg' : 'bg-card2 text-mute'}">${letter(i)}: ${clip(nameOf(t, i), 16)}</th>`)}</tr></thead>
      <tbody>${rows.map((r) => html`<tr>${cols.map((i) => html`<td class="max-w-[180px] truncate border-b border-line px-2 py-1.5 ${hot(i) ? 'bg-acc-bg/40' : ''}"><span class="pii">${clip(String(r[i] ?? ''), 34)}</span></td>`)}</tr>`)}</tbody></table></div></div>
    <div class="mt-4 grid gap-2 sm:grid-cols-2"><button class="btn btn-s" data-act="mtBackAdd">${ic('arrow-left', 15)}Back</button><button class="btn btn-p" data-act="mtColsRead">${ic('check', 16)}Read the statement</button></div></div>`;
}

/* ---------- step 3: the piles ---------- */
function deckStep() {
  const { mt, p } = piles(), r = m.res, total = r.credits.reduce((n, c) => n + c.amount, 0);
  const left = p.ready.length + p.look.length + p.books.length, tab = m.tab;
  const from = r.range ? `${fmtDate(r.range.from)} to ${fmtDate(r.range.to)}` : '';
  const sees = r.seen.debits || r.seen.repeats || r.seen.other ? ` I skipped ${[r.seen.debits ? `${plural(r.seen.debits, 'payment')} going out` : '', r.seen.repeats ? `${plural(r.seen.repeats, 'repeated line')}` : '', r.seen.other ? `${plural(r.seen.other, 'row')} I could not read` : ''].filter(Boolean).join(', ')}.` : '';
  const how = m.table && r.kind === 'table' ? (() => { const t = m.table, mp = t.map, nm = (i) => String((t.rows[t.header] || [])[i] || '').trim() || `column ${letter(i)}`; return `Date from “${nm(mp.date)}”. Details from ${mp.text.map((i) => `“${nm(i)}”`).join(' and ')}. Money received from “${nm(mp.credit >= 0 ? mp.credit : mp.amount)}”.${mp.ref >= 0 ? ` Reference from “${nm(mp.ref)}”.` : ''}`; })() : r.kind === 'messages' ? 'I read these as bank credit alerts, one payment each.' : '';
  const head = html`<div class="card p-3.5"><div class="flex flex-wrap items-center gap-x-3 gap-y-2"><div class="min-w-0 flex-1 basis-52"><div class="text-[15px] font-extrabold">${plural(r.credits.length, 'payment')} received · <span class="tnum">${inr(total)}</span></div>
        <div class="muted">${from ? `${from} · ` : ''}${m.name ? clip(m.name, 40) : 'pasted text'}</div></div>
      <div class="flex gap-1.5">${m.table ? html`<button class="btn btn-s btn-xs" data-act="mtCols">${ic('columns-3', 13)}Columns</button>` : ''}<button class="btn btn-s btn-xs" data-act="mtBackAdd">${ic('file-spreadsheet', 13)}Another statement</button></div></div>
    ${how || sees ? html`<p class="muted mt-2">${how}${sees}</p>` : ''}</div>
    ${r.notes.length ? html`<div class="mt-2 space-y-2">${r.notes.map((t) => note('warn', t))}</div>` : ''}`;
  if (!r.credits.length) return html`<div id="mtStep" tabindex="-1" class="outline-none" aria-label="Statement read">${head}${empty('inbox', 'No money received in this statement', 'Every row was a payment going out, or I could not read the rows. Check the columns, or try the statement that shows deposits.')}</div>`;
  const tabs = html`<div class="seg mt-3 w-full" role="tablist" aria-label="Piles of payments">${TABS.map(([k, l]) => html`<button id="mt-tab-${k}" class="flex min-w-0 flex-1 flex-col items-center gap-0.5 !px-1 !py-1.5" role="tab" aria-selected="${String(tab === k)}" aria-controls="mtPanel" data-act="mtTab" data-tab="${k}"><span class="text-[11px] leading-tight">${l}</span><span class="tnum text-[15px] font-extrabold leading-tight">${p[k].length}</span></button>`)}</div>`;
  const body = tab === 'look' ? lookPanel(p.look) : tab === 'books' ? booksPanel(p.books, mt.unseen) : tab === 'rest' ? restPanel(p.rest) : readyPanel(p.ready);
  return html`<div id="mtStep" tabindex="-1" class="outline-none" aria-label="Statement read">${head}
    ${!left ? html`<div class="mt-3">${note('ok', 'All matched. Nothing is left to record, link or check in this statement.')}</div>` : ''}
    ${tabs}<div id="mtPanel" role="tabpanel" aria-labelledby="mt-tab-${tab}" class="mt-4">${body}</div></div>`;
}

/* Ready: the payer is clear and the amount is exactly what is owed. Record them together. */
function readyPanel(list) {
  const on = list.filter((it) => isOn(it.credit.key, true)), shown = list.slice(0, m.limit.ready);
  if (!list.length) return empty('check-check', 'Nothing is ready to record', 'Credits whose payer is clear and whose amount is exactly what is owed appear here. Look at the other piles.');
  return html`<p class="muted -mt-1 mb-2 px-1">These name the student clearly, and each amount is exactly what the student owes. Untick any you doubt, then record the rest together. One Undo takes them all back.</p>
    <div class="mb-2 flex flex-wrap items-center gap-2 px-1"><button class="btn btn-g btn-xs" data-act="mtTickAll" data-on="${on.length === list.length ? 'no' : 'yes'}">${ic('check-check', 13)}${on.length === list.length ? 'Untick all' : 'Tick all'}</button><span class="muted">${on.length} of ${list.length} ticked</span></div>
    <ul class="card divide-y divide-line overflow-hidden" aria-label="Payments ready to record">${shown.map(readyRow)}</ul>
    ${list.length > shown.length ? html`<button class="btn btn-s btn-block mt-3" data-act="mtMore" data-list="ready">Show ${Math.min(PAGE, list.length - shown.length)} more (${list.length - shown.length} hidden)</button>` : ''}
    <div class="sticky bottom-0 z-10 -mx-1 mt-3 bg-bg/95 px-1 py-2 backdrop-blur"><button class="btn btn-p btn-block min-h-[46px]" data-act="mtRecordReady" ${on.length ? '' : 'disabled'}>${ic('check', 16)}${on.length ? `Record ${plural(on.length, 'payment')} · ${inr(sum(on))}` : 'Tick the payments to record'}</button></div>`;
}
function readyRow(it) {
  const c = it.credit, x = it.pick, s = x.s, on = isOn(c.key, true);
  return html`<li class="flex gap-3 px-3.5 py-3" data-key="${c.key}"><input type="checkbox" class="mt-1 h-5 w-5 shrink-0 accent-[rgb(var(--acc))]" data-change="mtTick" data-key="${c.key}" ${on ? raw('checked') : ''} aria-label="Record ${inr(c.amount)} from ${s.name}">
    <div class="min-w-0 flex-1"><div class="flex flex-wrap items-center gap-x-2 gap-y-1"><span class="pii text-[14px] font-extrabold">${s.name}</span>${seatChip(s)}<span class="tnum ml-auto text-[15px] font-extrabold">${inr(c.amount)}</span></div>
      <div class="muted mt-0.5">${fmtDate(c.date)} · <span class="pii">${clip(said(c), 64)}</span></div>
      <div class="mt-1.5 flex flex-wrap items-center gap-1.5"><span class="chip chip-ok">Pays ${x.plan.label}</span>${x.reasons.slice(0, 2).map((t) => html`<span class="chip chip-mute">${t}</span>`)}<button class="btn btn-g btn-xs ml-auto" data-act="mtHold" data-key="${c.key}">Not this</button></div></div></li>`;
}

/* To check: one credit at a time, with the likely students to choose from. */
const chosen = (it) => {
  const id = m.pick.get(it.credit.key);
  if (id) { const s = S.students.find((x) => x.id === id); if (s) return it.cands.find((x) => x.s.id === id) || { s, idStrength: 0, reasons: ['Chosen by you'], plan: plan(s, it.credit.amount) }; }
  return it.cands[0] || null;
};
const canTake = (x) => x.s.status !== 'LEFT' || openMonths(x.s).length > 0; // a student who left and owes nothing cannot be paid for
function lookPanel(list) {
  if (!list.length) return empty('check-check', 'Nothing left to check', 'Every payment has been recorded, linked or set aside.');
  const order = [...list.filter((it) => !m.skip.has(it.credit.key)), ...list.filter((it) => m.skip.has(it.credit.key))], it = order[0], c = it.credit, sk = m.skip.has(c.key), x = chosen(it);
  m.deckKey = c.key; // the credit the search results belong to
  const who = it.cands.slice(0, 3).map((y) => y.s.id), extra = x && !who.includes(x.s.id) ? [x] : [];
  const shown = [...extra, ...it.cands.slice(0, 3)], total = list.length, skipped = list.filter((y) => m.skip.has(y.credit.key)).length;
  const planNote = !x ? '' : !canTake(x) ? note('warn', `${x.s.name} has left and owes nothing, so this cannot be recorded to them. Choose someone else, or set it aside.`)
    : x.plan.fit === 'part' ? note('warn', `${inr(c.amount)} is less than what ${x.s.name} owes for ${x.plan.label}. It will be recorded as a part payment and ${inr(x.plan.left)} stays pending.`)
      : x.plan.fit === 'extra' ? note('warn', `${inr(c.amount)} is ${inr(x.plan.extra)} more than ${x.s.name} owes. The extra is added to ${ymLabelFull(x.plan.months.at(-1))}, as in Collect.`) : '';
  return html`<div id="mtCard" tabindex="-1" class="outline-none" aria-label="Payment to check">
    <div class="mb-2 flex flex-wrap items-center gap-2 px-1"><h3 class="text-[13px] font-extrabold uppercase tracking-wide text-mute">${total === 1 ? 'Last one to check' : `Next of ${total} to check`}</h3>${sk ? html`<span class="chip chip-mute">Skipped earlier</span>` : skipped ? html`<span class="muted">${skipped} skipped</span>` : ''}${it.shared ? html`<span class="chip chip-warn">Same student has another payment here</span>` : ''}</div>
    <div class="card p-4"><div class="flex flex-wrap items-baseline justify-between gap-2"><div class="tnum text-[26px] font-extrabold leading-none">${inr(c.amount)}</div><div class="text-[13px] font-bold">${fmtDate(c.date)}</div></div>
      <p class="pii mt-2 break-words text-[13px] text-mute">${clip(said(c), 220) || 'No details in the statement'}</p>
      <div class="mt-2 flex flex-wrap gap-1.5"><span class="chip chip-mute">${modeOf(c.text)}</span>${c.ref ? html`<span class="chip chip-mute">Ref ${c.ref.startsWith('h') ? 'none' : c.ref}</span>` : ''}${c.payer ? html`<span class="chip chip-info"><span class="pii">Paid by ${clip(c.payer, 28)}</span></span>` : ''}${it.repeat ? html`<span class="chip chip-warn">Same line appears twice</span>` : ''}</div>
      ${it.repeat ? html`<p class="muted mt-2">A line that looks exactly the same appears more than once. Record this only if that many payments were really made.</p>` : ''}</div>
    <div class="mt-4"><div class="lbl" id="mtWho">${shown.length ? 'Who paid this?' : 'I could not tell who paid this'}</div>
      <div role="radiogroup" aria-labelledby="mtWho" class="space-y-2">${shown.map((y) => cand(it, y, x))}</div>
      <button class="btn btn-s btn-block mt-2" data-act="mtFind" aria-expanded="${String(m.find)}" aria-controls="mtFindBox">${ic('search', 15)}${shown.length ? 'Someone else…' : 'Find the student…'}</button>
      <div id="mtFindBox" class="${m.find ? '' : 'hidden'} mt-2"><div class="relative">${ic('search', 15, 'pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-faint')}<input class="field !pl-9" type="search" placeholder="Search name, mobile or seat" value="${m.q}" data-input="mtFindQ" aria-label="Search for a student" autocomplete="off"></div>
        <div id="mtFindList" class="mt-1 max-h-[40dvh] overflow-y-auto">${m.find ? findList() : ''}</div></div></div>
    ${planNote ? html`<div class="mt-3">${planNote}</div>` : ''}
    <div class="mt-4 grid gap-2"><button class="btn btn-p btn-block min-h-[46px]" data-act="mtRecordOne" data-key="${c.key}" ${x && canTake(x) ? '' : 'disabled'}>${ic('check', 16)}${x ? `Record ${inr(c.amount)} to ${x.s.name}` : 'Choose who paid'}</button>
      <div class="grid grid-cols-2 gap-2"><button class="btn btn-s" data-act="mtSkip" data-key="${c.key}" ${total > 1 ? '' : 'disabled'}>${ic('skip-forward', 15)}Skip for now</button><button class="btn btn-s" data-act="mtAside" data-key="${c.key}">${ic('circle-slash', 15)}Not a fee</button></div></div></div>`;
}
function cand(it, y, x) {
  const on = !!x && x.s.id === y.s.id, owes = feeSummary(y.s).arrearsAmt;
  const line = y.plan.fit === 'exact' ? `Pays ${y.plan.label}, exactly what is owed` : y.plan.fit === 'part' ? `Pays part of ${y.plan.label}; ${inr(y.plan.left)} stays pending` : `${inr(it.credit.amount)} is more than is owed`;
  return html`<button class="flex w-full items-start gap-3 rounded-xl border p-3 text-left transition active:scale-[.99] ${on ? 'border-ink bg-card2' : 'border-line bg-card'}" role="radio" aria-checked="${String(on)}" data-act="mtChoose" data-key="${it.credit.key}" data-sid="${y.s.id}">
    <span class="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 ${on ? 'border-ink bg-ink text-bg' : 'border-line'}" aria-hidden="true">${on ? ic('check', 12) : ''}</span>
    <span class="min-w-0 flex-1"><span class="flex flex-wrap items-center gap-1.5"><span class="pii text-[14px] font-extrabold">${y.s.name}</span>${seatChip(y.s)}${y.s.status === 'LEFT' ? html`<span class="chip chip-mute">Left</span>` : ''}</span>
      <span class="mt-0.5 block text-[12px] font-semibold text-mute">${line}${owes ? ` · owes ${inr(owes)}` : ''}</span>
      <span class="mt-1 flex flex-wrap gap-1">${y.reasons.slice(0, 3).map((t) => html`<span class="chip chip-mute">${t}</span>`)}</span></span></button>`;
}
function findList() {
  const t = m.q.trim().toLowerCase(), words = t.split(/\s+/).filter(Boolean);
  const hit = (s) => { const hay = `${s.name} ${s.phone} ${s.parentName || ''} ${seatsOf(s).map((n) => `#${n} ${n}`).join(' ')}`.toLowerCase(); return words.every((w) => hay.includes(w)); };
  const list = S.students.filter((s) => !words.length || hit(s)).sort((a, b) => (a.status === 'LEFT') - (b.status === 'LEFT') || feeSummary(b).arrearsAmt - feeSummary(a).arrearsAmt || a.name.localeCompare(b.name)).slice(0, FIND);
  if (!list.length) return html`<div class="muted px-2 py-3">Nobody found. Try a different name, a mobile number or a seat.</div>`;
  return list.map((s) => { const o = feeSummary(s).arrearsAmt; return html`<button class="flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left hover:bg-card2" data-act="mtChoose" data-key="${m.deckKey}" data-sid="${s.id}"><span class="min-w-0 flex-1"><span class="pii block truncate text-[13px] font-bold">${s.name}</span><span class="block truncate text-[11px] text-mute">${seatsOf(s).map((n) => `#${n}`).join(' ')}${s.status === 'LEFT' ? ' · left' : ''}${o ? ` · owes ${inr(o)}` : ''}</span></span></button>`; });
}

/* In books: credits that match a receipt already recorded. Link them instead of recording twice. */
function booksPanel(list, unseen) {
  const sure = list.filter((it) => it.booked.sure), on = list.filter((it) => isOn(it.credit.key, it.booked.sure)), shown = list.slice(0, m.limit.books);
  const body = list.length ? html`<p class="muted -mt-1 mb-2 px-1">Each of these matches a receipt you already recorded, with the same amount around the same day. Linking adds the bank reference to the receipt. No money is recorded twice.</p>
    <div class="mb-2 flex flex-wrap items-center gap-2 px-1"><span class="muted">${on.length} of ${list.length} ticked${list.length > sure.length ? ` · ${plural(list.length - sure.length, 'doubtful one')} not ticked` : ''}</span></div>
    <ul class="card divide-y divide-line overflow-hidden" aria-label="Payments that match a receipt">${shown.map(bookRow)}</ul>
    ${list.length > shown.length ? html`<button class="btn btn-s btn-block mt-3" data-act="mtMore" data-list="books">Show ${Math.min(PAGE, list.length - shown.length)} more (${list.length - shown.length} hidden)</button>` : ''}
    <div class="sticky bottom-0 z-10 -mx-1 mt-3 bg-bg/95 px-1 py-2 backdrop-blur"><button class="btn btn-p btn-block min-h-[46px]" data-act="mtLinkAll" ${on.length ? '' : 'disabled'}>${ic('link-2', 16)}${on.length ? `Link ${plural(on.length, 'receipt')}` : 'Tick the receipts to link'}</button></div>`
    : empty('link-2', 'No receipt matches a payment', 'When a payment in the statement matches a receipt you already recorded, it appears here to be linked.');
  const un = unseen.slice(0, m.limit.unseen);
  return html`${body}${unseen.length ? html`<h3 class="mb-2 mt-6 px-1 text-[13px] font-extrabold uppercase tracking-wide text-mute">In your books, not in this statement</h3>
    <p class="muted -mt-1 mb-2 px-1">These UPI or bank receipts have no matching payment in the statement. Check that each one really came through the bank.</p>
    <ul class="card divide-y divide-line overflow-hidden" aria-label="Receipts the statement does not show">${un.map(({ s, p }) => html`<li class="flex items-center gap-3 px-3.5 py-2.5"><div class="min-w-0 flex-1"><div class="flex flex-wrap items-center gap-1.5"><span class="pii text-[13px] font-extrabold">${s.name}</span><span class="chip chip-mute">${p.mode}</span></div><div class="muted">${p.receiptNo} · ${fmtDate(p.date)}</div></div><span class="tnum text-[14px] font-extrabold">${inr(p.amount)}</span><button class="btn btn-s btn-xs" data-act="openStudent" data-id="${s.id}">Open</button></li>`)}</ul>
    ${unseen.length > un.length ? html`<button class="btn btn-s btn-block mt-3" data-act="mtMore" data-list="unseen">Show ${Math.min(10, unseen.length - un.length)} more (${unseen.length - un.length} hidden)</button>` : ''}` : ''}`;
}
function bookRow(it) {
  const c = it.credit, { s, p, sure, days } = it.booked, on = isOn(c.key, sure);
  return html`<li class="flex gap-3 px-3.5 py-3" data-key="${c.key}"><input type="checkbox" class="mt-1 h-5 w-5 shrink-0 accent-[rgb(var(--acc))]" data-change="mtTick" data-key="${c.key}" ${on ? raw('checked') : ''} aria-label="Link ${inr(c.amount)} to receipt ${p.receiptNo}">
    <div class="min-w-0 flex-1"><div class="flex flex-wrap items-baseline justify-between gap-x-2"><span class="tnum text-[15px] font-extrabold">${inr(c.amount)}</span><span class="muted">${fmtDate(c.date)}</span></div>
      <div class="muted mt-0.5"><span class="pii">${clip(said(c), 70)}</span></div>
      <div class="mt-1.5 flex flex-wrap items-center gap-1.5 text-[12px]">${ic('link-2', 13, 'text-mute')}<span class="font-bold">${p.receiptNo}</span><span class="pii font-semibold">${s.name}</span><span class="text-mute">· receipt ${fmtDate(p.date)}, ${when(days)}</span></div>
      ${sure ? '' : html`<div class="mt-2 flex flex-wrap items-center gap-1.5"><span class="chip chip-warn">Not sure it is the same payment</span><button class="btn btn-g btn-xs ml-auto" data-act="mtNew" data-key="${c.key}">It is a new payment</button></div>`}</div></li>`;
}

/* Settled: recorded earlier, or set aside. */
function restPanel(list) {
  const done = list.filter((it) => it.kind === 'done'), aside = list.filter((it) => it.kind === 'ignored');
  if (!list.length) return empty('inbox', 'Nothing settled yet', 'Payments already recorded with their bank reference, or set aside as not fees, are listed here.');
  const lim = m.limit.rest, shownDone = done.slice(0, lim), shownAside = aside.slice(0, Math.max(0, lim - shownDone.length));
  return html`${done.length ? html`<h3 class="mb-2 px-1 text-[13px] font-extrabold uppercase tracking-wide text-mute">Already recorded (${done.length})</h3>
      <ul class="card divide-y divide-line overflow-hidden" aria-label="Payments already recorded">${shownDone.map((it) => html`<li class="flex items-center gap-3 px-3.5 py-2.5"><span class="text-ok">${ic('circle-check', 18)}</span><div class="min-w-0 flex-1"><div class="pii truncate text-[13px] font-bold">${it.done.s.name}</div><div class="muted">${it.done.p.receiptNo} · ${fmtDate(it.credit.date)}</div></div><span class="tnum text-[14px] font-extrabold">${inr(it.credit.amount)}</span></li>`)}</ul>` : ''}
    ${aside.length ? html`<h3 class="mb-2 mt-5 px-1 text-[13px] font-extrabold uppercase tracking-wide text-mute">Set aside, not fees (${aside.length})</h3>
      <ul class="card divide-y divide-line overflow-hidden" aria-label="Payments set aside">${shownAside.map((it) => html`<li class="flex items-center gap-3 px-3.5 py-2.5"><span class="text-faint">${ic('circle-slash', 18)}</span><div class="min-w-0 flex-1"><div class="pii truncate text-[13px] font-bold">${clip(said(it.credit), 60) || 'No details'}</div><div class="muted">${fmtDate(it.credit.date)}</div></div><span class="tnum text-[14px] font-extrabold">${inr(it.credit.amount)}</span><button class="btn btn-s btn-xs" data-act="mtBring" data-key="${it.credit.key}">Bring back</button></li>`)}</ul>` : ''}
    ${list.length > lim ? html`<button class="btn btn-s btn-block mt-3" data-act="mtMore" data-list="rest">Show ${Math.min(PAGE, list.length - lim)} more (${list.length - lim} hidden)</button>` : ''}`;
}

/* ---------- the sheet ---------- */
function render() {
  const sub = m.step === 'columns' ? 'Check the columns' : m.step === 'deck' && m.res ? 'Who paid what' : 'Find who paid';
  return html`${sheetHead('Match a statement', sub)}${m.step === 'columns' && m.table ? columnsStep() : m.step === 'deck' && m.res ? deckStep() : addStep()}`;
}
const entry = (it, x) => ({ sid: x.s.id, months: x.plan.months, amount: it.credit.amount, date: it.credit.date, mode: modeOf(it.credit.text), ref: it.credit.key, payer: it.credit.payer });
const recorded = (made, from = '') => { const n = made.length, amount = made.reduce((a, p) => a + p.amount, 0); toastUndo(n === 1 && from ? `Recorded ${inr(amount)} from ${from}` : `Recorded ${plural(n, 'payment')} · ${inr(amount)}`); };

register({
  openMatch: () => { m = fresh(); openSheet(render, { live: true, push: true, size: 'wide', onClose: () => { m = fresh(); } }); },
  mtBackAdd: () => { m = { ...fresh(), pasted: '' }; go('add'); },
  mtRead: () => { if (m.pasted.trim()) load(m.pasted, ''); },
  mtSample: () => load(sampleCsv(), 'Sample statement'),
  mtTab: (d) => { if (TABS.some(([k]) => k === d.tab)) { m.tab = d.tab; keep(`#mt-tab-${d.tab}`); } },
  mtMore: (d) => { if (d.list in m.limit) { m.limit[d.list] += d.list === 'unseen' ? 10 : PAGE; keep(`[data-act="mtMore"][data-list="${d.list}"]`); } },
  mtTickAll: (d) => { const { p } = piles(); for (const it of p.ready) m.sel.set(it.credit.key, d.on === 'yes'); keep('[data-act="mtTickAll"]'); },
  mtHold: (d) => { m.hold.add(d.key); toast('Moved to “To check”', { type: 'info' }); keep('#mt-tab-ready'); },
  mtNew: (d) => { m.asNew.add(d.key); toast('Moved to “To check”', { type: 'info' }); keep('#mt-tab-books'); },
  mtRecordReady: () => {
    const { p } = piles(), rows = p.ready.filter((it) => isOn(it.credit.key, true)); if (!rows.length) return;
    const made = recordFromStatement(rows.map((it) => entry(it, it.pick)));
    if (made.length) recorded(made); else toast('Nothing was recorded: those payments are already in the books', { type: 'warn' });
    keep('#mt-tab-ready');
  },
  mtLinkAll: () => {
    const { p } = piles(), rows = p.books.filter((it) => isOn(it.credit.key, it.booked.sure)); if (!rows.length) return;
    const n = linkReceipts(rows.map((it) => ({ sid: it.booked.s.id, pid: it.booked.p.id, ref: it.credit.key, payer: it.credit.payer })));
    if (n) toastUndo(n === 1 ? 'Receipt linked to its bank payment' : `${n} receipts linked to their bank payments`); else toast('Nothing was linked', { type: 'warn' });
    keep('#mt-tab-books');
  },
  mtChoose: (d) => { m.pick.set(d.key, d.sid); m.find = false; m.q = ''; keep(`[data-act="mtChoose"][data-sid="${d.sid}"]`); },
  mtFind: () => { m.find = !m.find; refreshSheet(); if (m.find) document.querySelector('#mtFindBox input')?.focus({ preventScroll: true }); },
  mtRecordOne: (d) => {
    const it = itemOf(d.key), x = it && chosen(it); if (!it || !x || !canTake(x)) return;
    const made = recordFromStatement([entry(it, x)]);
    if (made.length) recorded(made, x.s.name); else toast('That payment is already in the books', { type: 'warn' });
    m.find = false; m.q = ''; keep('#mtCard');
  },
  mtSkip: (d) => { m.skip.add(d.key); m.find = false; keep('#mtCard'); },
  mtAside: (d) => {
    const it = itemOf(d.key); if (!it) return;
    if (dismissCredits([{ key: it.credit.key, date: it.credit.date, amount: it.credit.amount, text: said(it.credit) }])) toastUndo(`Set aside ${inr(it.credit.amount)}: not a fee`);
    m.find = false; keep('#mtCard');
  },
  mtBring: (d) => { if (restoreCredit(d.key)) toastUndo('Brought back for matching'); keep('#mt-tab-rest'); },
  mtCols: () => { m.cols = colsFrom(m.table); m.err = ''; go('columns'); },
  mtColText: (d) => { const i = Number(d.i), t = m.cols.text, at = t.indexOf(i); if (at >= 0) t.splice(at, 1); else t.push(i), t.sort((a, b) => a - b); keep(`[data-act="mtColText"][data-i="${i}"]`); },
  mtColsRead: () => {
    const c = m.cols; if (c.date < 0 || c.credit < 0 || !c.text.length) return toast('Choose the date, the details and the money received', { type: 'bad' });
    let res; try { res = readStatement(m.text, { today: todayStr(), map: { header: c.header, date: c.date, text: c.text, ref: c.ref, credit: c.credit } }); } catch { return toast('I could not read it with those columns', { type: 'bad' }); }
    if (!res.credits.length) { m.err = 'No money received was found with those columns. Check them and try again.'; return keep('#mtStep'); }
    m.res = res; m.table = { ...res.table, certain: true }; m.mt = null; m.hold = new Set(); m.asNew = new Set(); m.sel = new Map(); m.skip = new Set(); m.pick = new Map(); m.err = ''; start();
  },
});
inputs.mtText = (el) => { m.pasted = el.value; m.text = el.value; m.name = ''; m.err = ''; const b = document.querySelector('[data-act="mtRead"]'); if (b) b.disabled = !el.value.trim(); };
inputs.mtFile = async (el) => {
  const f = el.files && el.files[0]; el.value = ''; if (!f) return;
  if (f.size > 8_000_000) { m.err = 'That file is too big to be a statement (more than 8 MB). Download a shorter range of dates.'; return keep('#mtStep'); }
  let text; try { text = await f.text(); } catch { m.err = 'I could not open that file.'; return keep('#mtStep'); }
  load(text, f.name);
};
inputs.mtTick = (el) => { m.sel.set(el.dataset.key, el.checked); keep(`input[data-change="mtTick"][data-key="${CSS.escape(el.dataset.key)}"]`); };
inputs.mtFindQ = (el) => { m.q = el.value; const box = document.querySelector('#mtFindList'); if (box) box.innerHTML = String(findList()); };
inputs.mtCol = (el) => {
  const k = el.dataset.k, v = Number(el.value), c = m.cols;
  if (k === 'header') { c.header = v; } else c[k] = v;
  keep(`#mtc-${k}`);
};

/* ---------- a statement to try in the demo hall ---------- */
/** Worked out from the hall's own people: some that are clear, some that need a look, one that is already in the books, and some that are not fees. */
function sampleCsv() {
  const today = todayStr(), dmy = (d) => d.split('-').reverse().join('/');
  let n = 0; const rrn = () => String(634200000000 + (++n) * 7919);
  const owing = activeStudents().filter((s) => feeSummary(s).arrearsAmt > 0 && /\S\s+\S/.test(s.name)).slice(0, 6), rows = [];
  const owes = (s) => (openMonths(s)[0] || { bal: 0 }).bal;
  const bank = (who, mid, ref) => `UPI-${who.toUpperCase()}-${mid}@OKHDFCBANK-HDFC0000001-${ref}-PAYMENT FROM PHONE`;
  const add = (ago, text, amount) => rows.push({ date: addDays(today, -ago), text, amount });
  owing.forEach((s, i) => {
    const r = rrn(), a = owes(s), first = s.name.split(/\s+/)[0];
    if (i === 0) add(2, bank(s.name, `${first.toLowerCase()}.pay`, r), a);
    else if (i === 1) add(3, bank(s.parentName || s.name, 'family', r), a);
    else if (i === 2 && s.phone) add(4, `UPI/${r}/${String(s.phone).replace(/\D/g, '').slice(-10)}@ybl/PAYMENT FROM PHONE`, a);
    else if (i === 3) add(5, bank(first, 'pay', r), a);
    else if (i === 4) add(6, bank(s.name, 'part', r), Math.max(100, a - 100));
    else if (i === 5) add(7, bank(s.name, 'again', r), a);
  });
  add(8, bank('Gurudev Traders', 'gurudev', rrn()), 2500);
  const booked = S.students.flatMap((s) => s.payments.filter((p) => !p.voided && !p.ref && p.mode === 'UPI' && daysBetween(p.date, today) <= 20 && daysBetween(p.date, today) >= 1).map((p) => ({ s, p }))).slice(0, 2);
  for (const { s, p } of booked) rows.push({ date: p.date, text: bank(s.name, 'books', rrn()), amount: p.amount });
  add(9, 'CREDIT INTEREST CAPITALISED', 312);
  rows.sort((a, b) => a.date.localeCompare(b.date));
  const out = [['Date', 'Narration', 'Chq./Ref.No.', 'Withdrawal Amt.', 'Deposit Amt.', 'Closing Balance']];
  let bal = 48210;
  for (const r of rows) { bal += r.amount; out.push([dmy(r.date), r.text, '', '', r.amount.toFixed(2), bal.toFixed(2)]); }
  out.splice(2, 0, [dmy(addDays(today, -9)), 'ATM WDL CASH WITHDRAWAL', '', '2000.00', '', String(bal - 2000)]);
  return toCSV(out);
}

/* ---------- what this feature adds to other screens ---------- */
registry.register('commands', {
  id: 'match.commands', order: 30,
  provide: () => [{ label: 'Match a bank or UPI statement', icon: 'landmark', words: 'bank statement upi csv reconcile reconciliation match credits utr passbook import deposit received', run: () => actions.openMatch() }],
});
