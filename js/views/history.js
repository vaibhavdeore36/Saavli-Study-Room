// history.js - the History screen: every change with who made it and when, exactly what changed (before and after, in plain
// words), and a check that the data and the history still agree. The history is the hash-chained journal (core/journal.js);
// this file only reads and presents it. Opened from Settings, the command palette, Today and a student's profile.
import { html, raw, fmtLong, fmtDate, dstr, todayStr, addDays, plural } from '../util.js';
import { S, ledger, readJournal, verifyHistory, matchSeal } from '../store.js';
import { explain, classify, touches, GROUPS, short } from '../core/explain.js';
import { parseSeal, sealLabel } from '../core/journal.js';
import { ic, register, forms, inputs, openSheet, sheetHead, refreshSheet, copyText, empty } from '../ui.js';

const PAGE = 100, MAX_LINES = 30;
let h = null; // the open screen: { filter, student, rows, more, busy, open (keys of open <details>), raw, check, culprit, lookup, sealText }
const fresh = (student) => ({ filter: 'all', student: student || null, rows: [], more: true, busy: false, open: new Set(), raw: new Set(), check: null, lookup: null, sealText: '' });
const cache = new WeakMap(); // explanations are worked out once per entry
const explained = (e) => { let x = cache.get(e); if (!x) { x = explain(e, { S }); cache.set(e, x); } return x; };

const clock = (t) => new Date(t).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
const when = (e) => `${fmtDate(dstr(new Date(e.t)))}, ${clock(e.t)}`;
const dayName = (d) => (d === todayStr() ? 'Today' : d === addDays(todayStr(), -1) ? 'Yesterday' : fmtLong(d));
const repaint = () => refreshSheet();

/* ---------- loading ---------- */
const shown = (me) => me.rows.filter((e) => (me.filter === 'all' || classify(e).groups.includes(me.filter)) && (!me.student || touches(e, me.student)));
async function page(me) {
  if (h !== me || me.busy || !me.more) return;
  me.busy = true; repaint();
  let got = []; try { got = await readJournal({ before: me.rows.length ? me.rows.at(-1).seq : Infinity, limit: PAGE }); } catch { /* shown as the end of the list */ }
  if (h !== me) return;
  me.busy = false; me.rows.push(...got); if (got.length < PAGE) me.more = false;
}
/** Keep reading older entries until the current filter has something to show (bounded, so a rare filter cannot freeze the screen). */
async function fill(me, want = 12) {
  for (let i = 0; i < 8 && h === me && me.more && shown(me).length < want; i++) await page(me);
  if (h === me) repaint();
}

/* ---------- the check ---------- */
async function check(depth) {
  const me = h; if (!me) return;
  me.check = { depth, running: true }; me.culprit = null; repaint();
  const r = await verifyHistory({ depth });
  if (h !== me) return;
  me.check = { depth, running: false, r };
  const bad = r.ok === false ? (r.deep && r.deep.ok === false ? r.deep : r.chain) : null;
  if (bad && bad.seq) { try { const [e] = await readJournal({ before: bad.seq + 1, limit: 1 }); if (h === me && e && e.seq === bad.seq) me.culprit = e; } catch { /* the entry itself may be what is broken */ } }
  if (h === me) repaint();
}
function verdict(c) {
  if (!c || c.running) return { tone: 'info', icon: 'fingerprint', title: 'Checking the history…', text: 'Comparing every recent change with the data stored on this device.' };
  const r = c.r;
  if (r.ok === true) {
    const from = r.deep.from, n = plural(r.entries, 'entry', 'entries');
    return c.depth === 'all'
      ? { tone: 'ok', icon: 'shield-check', title: 'The whole history checks out', text: `${n} checked, back to ${when(from)}. Nothing was changed outside the app.` }
      : { tone: 'ok', icon: 'shield-check', title: 'History is intact', text: `The data matches the history. ${n} checked since the checkpoint of ${when(from)}.` };
  }
  if (r.ok === false) {
    const f = r.deep && r.deep.ok === false ? r.deep : r.chain;
    return { tone: 'bad', icon: 'shield-alert', title: 'The data and the history do not match', text: f.seq ? `At change #${f.seq}${f.at ? ` (${when({ t: f.at })})` : ''}: ${f.why}.` : `${f.why}.`, bad: true };
  }
  return { tone: 'info', icon: 'fingerprint', title: 'Nothing to compare yet', text: r.why || (r.deep && r.deep.why) || 'The history has no checkpoint yet.' };
}

/* ---------- checking a seal from a receipt or a backup ---------- */
export async function checkSeal(text) {
  const s = parseSeal(text);
  if (!s) return { ok: null, text: 'Type the seal the way it is printed, for example #4821 · 9f3a1c07.' };
  const r = await matchSeal(s.seq, s.hex);
  if (r.state === 'ahead') return { ok: false, text: `The history on this device only goes up to #${r.head}. This seal is from a later point, so it comes from another device or a newer copy of the data.` };
  if (r.state === 'gone') return { ok: null, text: `Change #${s.seq} is not kept on this device any more, so this seal cannot be checked here.` };
  if (r.state === 'differs') return { ok: false, text: `Change #${s.seq} is in the history, but its fingerprint is different. The seal comes from another history, or the history was altered after the seal was printed.` };
  return { ok: true, text: `Matches. Change #${s.seq} (${when(r.entry)}) is exactly as it was when the seal was printed. Use "Check everything" to confirm nothing before it was altered.` };
}

/* ---------- drawing ---------- */
const TONE = { ok: 'border-ok-bd bg-ok-bg text-ok-fg', bad: 'border-bad-bd bg-bad-bg text-bad-fg', info: 'border-line bg-card2 text-ink' };
const MARK = { add: ['+', 'text-ok-fg', 'Added'], del: ['−', 'text-bad-fg', 'Removed'], set: ['~', 'text-acc-fg', 'Changed'], note: ['•', 'text-faint', ''] };

function sealCard(me) {
  const v = verdict(me.check), seal = ledger.seal(), running = !me.check || me.check.running;
  return html`<div class="rounded-2xl border p-3.5 ${TONE[v.tone]}" role="status" aria-live="polite">
    <div class="flex items-start gap-3"><span class="mt-0.5">${ic(v.icon, 22)}</span><div class="min-w-0 flex-1"><div class="text-sm font-extrabold">${v.title}</div><p class="mt-0.5 text-[13px] opacity-90">${v.text}</p>
      ${me.culprit ? html`<p class="mt-1.5 text-[12px]"><b>${me.culprit.st ? 'Compared against this checkpoint:' : 'That change:'}</b> <span class="pii">${me.culprit.text}</span> · ${me.culprit.by || 'unknown'} · ${when(me.culprit)}</p>` : ''}
      ${v.bad ? html`<p class="mt-1.5 text-[12px] opacity-90">This does not say who or why, only where the record stops agreeing. Take a backup first so nothing is lost, then compare with your last backup.</p>` : ''}</div></div>
    <div class="mt-3 flex flex-wrap items-center gap-2">
      <button class="btn btn-d btn-sm" data-act="histCheck" data-depth="all" ${running ? raw('disabled') : ''}>${ic('shield-check', 14)}Check everything</button>
      ${v.bad ? html`<button class="btn btn-s btn-sm" data-act="backupDownload">${ic('download', 14)}Back up now</button>` : ''}
      <button class="btn btn-s btn-sm ml-auto" data-act="histCopySeal" aria-label="Copy the ledger seal">${ic('copy', 14)}<span class="font-mono">${sealLabel(seal)}</span></button></div>
    <details class="mt-2.5 text-[12px] opacity-90" data-hk="what" ${me.open.has('what') ? raw('open') : ''}><summary class="cursor-pointer font-semibold">What does this check?</summary>
      <p class="mt-1.5">Every change is chained to the one before it with a fingerprint, and the data on this device is compared with that history. If the stored data or the history is edited outside this app, the check fails and points at the first change that no longer fits.</p>
      <p class="mt-1.5">It cannot stop someone who can rewrite the data and the history together. That is what the seal is for: copy it, and it is printed on receipts and saved with backups, so you can show later that nothing before that point was changed.</p></details></div>`;
}

const sealLookup = (me) => html`<details class="mt-3 rounded-2xl border border-line bg-card p-3" data-hk="seal" ${me.open.has('seal') ? raw('open') : ''}><summary class="cursor-pointer text-[13px] font-bold">Check a seal from a receipt or a backup</summary>
  <form class="mt-2.5 flex gap-2" data-form="histSeal" novalidate><label class="sr-only" for="sealText">Seal</label><input id="sealText" name="seal" data-input="histSealText" class="field font-mono" placeholder="#4821 · 9f3a1c07" value="${me.sealText}" autocomplete="off" autocapitalize="off" spellcheck="false"><button class="btn btn-s">Check</button></form>
  ${me.lookup ? html`<p class="mt-2 text-[13px] ${me.lookup.ok === true ? 'text-ok-fg' : me.lookup.ok === false ? 'text-bad-fg' : 'text-mute'}" role="status">${me.lookup.text}</p>` : ''}</details>`;

function lineHtml(l) {
  const [mark, cls, word] = MARK[l.kind] || MARK.note;
  const val = (t) => (l.mono ? html`<span class="font-mono">${t}</span>` : t);
  const body = l.kind === 'set' && l.from !== undefined ? html`: <s class="text-faint">${l.from}</s> → <b>${l.to}</b>` : l.text !== undefined ? html`${l.label ? ': ' : ''}<b class="font-semibold">${val(l.text)}</b>` : '';
  return html`<li class="flex gap-2 text-[13px] leading-snug"><span class="mt-px w-3 shrink-0 text-center font-extrabold ${cls}" aria-hidden="true">${mark}</span><div class="min-w-0 flex-1">${word ? html`<span class="sr-only">${word}: </span>` : ''}${l.who ? html`<span class="${l.pii ? 'pii ' : ''}font-semibold">${l.who}</span><span class="text-faint"> · </span>` : ''}${l.label ? html`<span class="text-mute">${l.label}</span>` : ''}${body}</div></li>`;
}
const rawPatch = (e) => JSON.stringify(e.ch.map((o) => (o.p[0] === 'settings' && o.p[1] === 'lock' ? { ...o, a: o.a ? '[hidden]' : o.a, b: o.b ? '[hidden]' : o.b } : o)), null, 1);

function rawBlock(e) {
  const text = rawPatch(e);
  return html`<pre class="mt-2 max-h-60 overflow-auto whitespace-pre-wrap break-all rounded-lg bg-card p-2 font-mono text-[10px] text-ink">${text.length > 8000 ? `${text.slice(0, 8000)}\n… cut here` : text}</pre>`;
}
function entryRow(e, me) {
  const { icon } = classify(e), x = explained(e), isOpen = me.open.has(`e${e.seq}`), flagged = me.culprit && me.culprit.seq === e.seq;
  if (e.kind === 'checkpoint') {
    return html`<div data-hk="e${e.seq}" class="flex items-center gap-2.5 rounded-xl px-3 py-1.5 text-[12px] text-faint ${flagged ? 'border border-bad-bd bg-bad-bg !text-bad-fg' : ''}">${ic(icon, 14)}<span class="min-w-0 flex-1 truncate">${e.op === 'start' ? 'History started' : 'Checkpoint'}${e.stats ? ` · ${plural(e.stats.students, 'student')}, ${plural(e.stats.payments, 'receipt')}` : ''} · <span class="font-mono">${short(e.st)}</span></span><span class="shrink-0">${clock(e.t)} · #${e.seq}</span></div>`;
  }
  const lines = x.lines.slice(0, MAX_LINES), more = x.lines.length - lines.length;
  return html`<details class="group rounded-2xl border ${flagged ? 'border-bad-bd bg-bad-bg' : 'border-line bg-card'}" data-hk="e${e.seq}" ${isOpen ? raw('open') : ''}>
    <summary class="flex cursor-pointer items-start gap-3 rounded-2xl p-3 [&::-webkit-details-marker]:hidden"><span class="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${e.kind === 'restore' ? 'bg-warn-bg text-warn-fg' : 'bg-acc-bg text-acc-fg'}">${ic(icon, 16)}</span>
      <span class="min-w-0 flex-1"><span class="pii block text-[13px] font-bold leading-snug">${e.text}</span>
        <span class="mt-0.5 block text-[11px] text-faint">${e.by || 'Unknown'} · ${clock(e.t)} · #${e.seq}${e.kind === 'undo' || e.kind === 'redo' ? html` · <span class="font-semibold text-mute">${e.kind === 'undo' ? 'Undo' : 'Redo'}</span>` : ''}${e.kind === 'restore' ? html` · <span class="font-semibold text-warn-fg">whole data replaced</span>` : ''}</span></span>
      ${ic('chevron-down', 16, 'mt-1.5 text-faint transition group-open:rotate-180')}</summary>
    <div class="px-3 pb-3"><ul class="pii space-y-1.5 border-t border-line pt-2.5">${lines.map(lineHtml)}</ul>
      ${more > 0 ? html`<p class="mt-1.5 text-[12px] text-mute">and ${plural(more, 'more change')} in this entry. Show the raw patch below to see them all.</p>` : ''}
      ${x.hidden ? html`<p class="mt-1.5 text-[11px] text-faint">${plural(x.hidden, 'internal bookkeeping change')} not listed (seat log, receipt counter).</p>` : ''}
      <div class="mt-2.5 rounded-xl bg-card2 p-2.5 text-[11px] text-mute"><div>Change #${e.seq} · ${e.kind}${e.of ? ` · reverses #${e.of}` : ''} · device ${e.dev || 'unknown'}</div>
        <div class="mt-1 break-all font-mono">fingerprint ${e.hash}</div><div class="break-all font-mono">follows ${e.prev}</div>
        ${e.ch ? (me.raw.has(e.seq) ? rawBlock(e) : html`<button class="btn btn-s btn-xs mt-2" data-act="histRaw" data-seq="${e.seq}">Show the raw patch</button>`) : ''}</div></div></details>`;
}

function listHtml(me) {
  const rows = shown(me), more = me.more ? html`<div class="mt-3 text-center"><button class="btn btn-s btn-sm" data-act="histMore" ${me.busy ? raw('disabled') : ''}>${me.busy ? 'Loading…' : 'Load older changes'}</button></div>` : '';
  if (!rows.length) {
    if (me.busy) return html`<div class="space-y-2" aria-busy="true"><div class="skel h-14"></div><div class="skel h-14"></div></div>`;
    const all = me.filter === 'all' && !me.student;
    return html`${empty('history', all ? 'No changes recorded yet' : 'Nothing matches this filter', all ? 'Every change you make from now on is listed here.' : 'Try another filter, or look further back.')}${more}`;
  }
  const out = []; let day = '';
  for (const e of rows) {
    const d = dstr(new Date(e.t));
    if (d !== day) { day = d; out.push(html`<h3 class="mb-1.5 mt-4 px-1 text-[11px] font-extrabold uppercase tracking-wide text-mute first:mt-0">${dayName(d)}</h3>`); }
    out.push(html`<div class="mb-1.5">${entryRow(e, me)}</div>`);
  }
  return html`${out}${me.more ? more : html`<p class="mt-4 text-center text-[11px] text-faint">That is everything this device has kept.</p>`}`;
}

function render() {
  const me = h; if (!me) return html``;
  const who = me.student ? S.students.find((s) => s.id === me.student) : null, newer = me.rows.length ? ledger.head.seq - me.rows[0].seq : 0;
  return html`${sheetHead('History', who ? html`Changes to <span class="pii">${who.name}</span>` : 'Every change: who made it, when, and what exactly changed')}
    ${sealCard(me)}${sealLookup(me)}
    <div class="no-scrollbar -mx-5 mt-4 flex gap-1.5 overflow-x-auto px-5" role="group" aria-label="Filter changes">${GROUPS.map(([id, label]) => html`<button class="fchip ${me.filter === id ? 'on' : ''}" data-act="histFilter" data-f="${id}" aria-pressed="${String(me.filter === id)}">${label}</button>`)}
      ${me.student ? html`<button class="fchip t-acc" data-act="histAllPeople">${ic('x', 13)}Only this student</button>` : ''}</div>
    ${newer > 0 ? html`<div class="mt-3"><button class="btn btn-acc btn-sm btn-block" data-act="histRefresh">${ic('refresh-cw', 14)}${plural(newer, 'newer change')}: show them</button></div>` : ''}
    <div class="mt-3" id="histList">${listHtml(me)}</div>`;
}

/** Opens the History screen; pass a student id to see only the changes that touched that student. */
export function openHistory({ student = null } = {}) {
  const me = h = fresh(student);
  openSheet(render, { live: true, push: true, size: 'wide', onClose: () => { if (h === me) h = null; } });
  page(me).then(() => fill(me)); check('recent');
}

document.addEventListener('toggle', (ev) => { // remember which parts are open, so a repaint does not close them
  const d = ev.target; if (!h || !d || !d.matches || !d.matches('details[data-hk]')) return;
  if (d.open) h.open.add(d.dataset.hk); else h.open.delete(d.dataset.hk);
}, true);

register({
  openHistory: (d) => openHistory({ student: d && d.student ? d.student : null }),
  histFilter: (d) => { if (!h) return; h.filter = d.f; repaint(); fill(h); },
  histAllPeople: () => { if (!h) return; h.student = null; repaint(); fill(h); },
  histMore: () => { if (h) page(h).then(() => repaint()); },
  histRefresh: () => { if (!h) return; const me = h; me.rows = []; me.more = true; page(me).then(() => fill(me)); check('recent'); },
  histCheck: (d) => check(d.depth === 'all' ? 'all' : 'recent'),
  histRaw: (d) => { if (!h) return; h.raw.add(Number(d.seq)); repaint(); },
  histCopySeal: () => { const s = ledger.seal(); copyText(`Saavli ledger ${sealLabel(s)} (${s.hash})`, 'Ledger seal copied'); },
});
inputs.histSealText = (el) => { if (h) h.sealText = el.value; };
forms.histSeal = async (f) => {
  const me = h; if (!me) return; me.sealText = f.elements.seal.value.trim();
  const r = await checkSeal(me.sealText); if (h !== me) return; me.lookup = r; me.open.add('seal'); repaint();
  const inp = document.getElementById('sealText'); if (inp) inp.focus({ preventScroll: true });
};
