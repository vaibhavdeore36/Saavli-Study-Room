// outlook.js - "Money outlook": how old the overdue money is, how well fees get collected, and what next month should bring.
// The numbers come from lib/receivables.js (pure and tested); this file only presents them and wires the buttons. It opens from
// the Fees tab, from Today (as a feature contribution, see core/registry.js) and from the command palette.
import { html, inr, rupee, plural, pct, ord, fmtDate, ymLabelFull, ymRunsLabel, todayStr, toCSV, downloadText } from '../util.js';
import { S, meta } from '../store.js';
import { cfg } from '../engine.js';
import { ic, register, actions, openSheet, sheetHead, refreshSheet, empty, copyText } from '../ui.js';
import { progress } from '../parts.js';
import { registry } from '../core/registry.js';
import { BUCKETS, aging, narrow, collection, usuallyLate, forecast } from '../lib/receivables.js';

const TABS = [['overdue', 'Overdue'], ['collection', 'Collection'], ['next', 'Next month']];
const PAGE = 12;
const fresh = (d = {}) => ({ tab: TABS.some(([k]) => k === d.tab) ? d.tab : 'overdue', filter: new Set(d.f === 'old' ? ['d90', 'd90p'] : BUCKETS.some((b) => b.id === d.f) ? [d.f] : []), limit: PAGE });
let o = fresh(); // what the open screen is showing: the tab, the age groups picked, how many students are listed

/** The sums are worked out once per change of data (and per day), however often the screen or Today asks. */
let memo = { key: '', val: new Map() };
const once = (name, make) => {
  const key = `${meta.rev}|${todayStr()}`; if (memo.key !== key) memo = { key, val: new Map() };
  if (!memo.val.has(name)) memo.val.set(name, make());
  return memo.val.get(name);
};
const agingNow = () => once('aging', () => aging());

/* ---------- small pieces ---------- */
const TONE = { ok: 'border-ok-bd bg-ok-bg text-ok-fg', bad: 'border-bad-bd bg-bad-bg text-bad-fg', warn: 'border-warn-bd bg-warn-bg text-warn-fg', info: 'border-info-bd bg-info-bg text-info-fg', none: 'border-line bg-card text-ink' };
const TEXT = { ok: 'text-ok-fg', bad: 'text-bad-fg', warn: 'text-warn-fg', info: 'text-info-fg' };
const CHIP = { ok: 'chip-ok', bad: 'chip-bad', warn: 'chip-warn', info: 'chip-info' };
const BAR = { d30: 'bg-amber-400', d60: 'bg-orange-500', d90: 'bg-rose-500', d90p: 'bg-red-800' };
const tile = (label, value, sub, tone = 'none') => html`<div class="stat ${TONE[tone]}"><div class="text-[11px] font-extrabold uppercase tracking-wide opacity-80">${label}</div><div class="tnum mt-1 text-[22px] font-extrabold leading-tight">${value}</div><div class="mt-0.5 text-[12px] font-semibold opacity-90">${sub}</div></div>`;
const heading = (title, right = '') => html`<div class="mb-2 mt-5 flex flex-wrap items-center gap-2 px-1"><h3 class="text-[13px] font-extrabold uppercase tracking-wide text-mute">${title}</h3><span class="ml-auto flex flex-wrap items-center gap-1.5">${right}</span></div>`;
const seatsOf = (s) => [...new Set(s.slots.map((x) => x.seat))];
const seatChip = (s) => { const n = seatsOf(s); return n.length ? html`<span class="chip chip-seat">${n.length > 1 ? 'Seats' : 'Seat'} ${n.map((x) => `#${x}`).join(', ')}</span>` : ''; };
const level = (v, good, fair) => (v === null ? 'none' : v >= good ? 'ok' : v >= fair ? 'warn' : 'bad'); // a percentage's colour
const bucket = (id) => BUCKETS.find((b) => b.id === id);
const note = (summary, ...paras) => html`<details class="mt-4 rounded-2xl border border-line bg-card p-3"><summary class="cursor-pointer text-[13px] font-bold">${summary}</summary><div class="mt-2 space-y-1.5 text-[12px] text-mute">${paras.map((p) => html`<p>${p}</p>`)}</div></details>`;

/* ---------- Overdue ---------- */
function studentRow(r) {
  const s = r.s, b = bucket(r.bucket), partial = r.total > r.amount;
  return html`<article class="card p-3.5" data-row="${s.id}"><div class="flex flex-wrap items-start gap-x-3 gap-y-2"><div class="min-w-0 flex-1 basis-48">
      <div class="flex flex-wrap items-center gap-1.5"><button class="pii text-left text-[15px] font-extrabold leading-tight text-acc-fg" data-act="openStudent" data-id="${s.id}">${s.name}</button>${seatChip(s)}${r.left ? html`<span class="chip chip-mute">Left</span>` : ''}</div>
      <div class="mt-1 text-[13px] font-bold ${TEXT[b.tone]}">${plural(r.days, 'day')} overdue</div>
      <div class="muted mt-0.5">${ymRunsLabel(r.months.map((m) => m.ym))}${partial ? html` · ${rupee(r.total)} owed in all` : ''}</div></div>
    <div class="text-right"><div class="text-[17px] font-extrabold">${rupee(r.amount)}</div><span class="chip ${CHIP[b.tone]} mt-1">${b.short} days</span></div></div>
    <div class="mt-3 flex flex-wrap gap-1.5"><button class="btn btn-p btn-xs" data-act="collectFee" data-id="${s.id}">${ic('indian-rupee', 13)}Collect</button><button class="btn btn-wa btn-xs" data-act="msgStudio" data-tpl="arrears" data-ids="${s.id}">${ic('message-circle', 13)}Remind</button></div></article>`;
}
function ageBar(a) {
  return html`<div class="card mt-3 p-3.5"><div class="flex flex-wrap items-baseline justify-between gap-x-3"><h3 class="text-[13px] font-bold">How old is the overdue money</h3><span class="muted">days since the due date · tap a group to see who</span></div>
    <div class="mt-3 flex h-3 w-full gap-px overflow-hidden rounded-full bg-line" aria-hidden="true">${a.byBucket.filter((b) => b.amount > 0).map((b) => html`<span class="${BAR[b.id]}" style="flex:${b.amount} 1 0%;min-width:6px"></span>`)}</div>
    <div class="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4" role="group" aria-label="Show students by how long the money has been overdue">${a.byBucket.map((b) => { const on = o.filter.has(b.id);
      return html`<button class="rounded-xl border p-2.5 text-left transition active:scale-[.98] ${on ? 'border-ink bg-card2' : 'border-line bg-card'} ${b.amount || on ? '' : 'opacity-60'}" data-act="olBucket" data-b="${b.id}" aria-pressed="${String(on)}" ${b.amount || on ? '' : 'disabled'}>
        <span class="flex items-center gap-1.5 text-[11px] font-bold text-mute"><span class="h-2.5 w-2.5 shrink-0 rounded-sm ${BAR[b.id]}"></span>${b.label}</span><span class="mt-1 block text-[16px] font-extrabold">${rupee(b.amount)}</span><span class="muted block">${b.amount ? plural(b.students, 'student') : 'None'}</span></button>`; })}</div></div>`;
}
function overdueTab() {
  const a = agingNow(), ids = [...o.filter], rows = narrow(a.rows, ids), top = a.rows[0], day = cfg().dueDay;
  const tiles = html`<div class="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
    ${tile('Overdue now', rupee(a.total), a.total ? `${plural(a.students, 'student')} · ${plural(a.bills, 'month')} of fees` : 'Everything due is paid', a.total ? 'bad' : 'ok')}
    ${tile('Oldest', top ? plural(top.days, 'day') : '-', top ? `since ${fmtDate(top.months[0].dueDate)}` : 'Nothing overdue', top ? bucket(top.bucket).tone : 'none')}
    ${tile('Still to fall due', rupee(a.soon.amount), a.soon.amount ? `${plural(a.soon.students, 'student')} · due the ${ord(day)}` : `Nothing waiting for the ${ord(day)}`, a.soon.amount ? 'info' : 'none')}
    ${tile('Owed by leavers', rupee(a.left.amount), a.left.amount ? `${plural(a.left.students, 'student')} who left` : 'Nobody who left owes', a.left.amount ? 'warn' : 'none')}</div>`;
  if (!a.total) return html`${tiles}${empty('party-popper', 'Nothing is overdue', 'Every fee that has passed its due date has been paid.')}`;
  const names = ids.map((id) => bucket(id).label.toLowerCase());
  const tools = html`<button class="btn btn-wa btn-xs" data-act="msgStudio" data-tpl="arrears" data-ids="${rows.map((r) => r.s.id).join(',')}" ${rows.length ? '' : 'disabled'}>${ic('zap', 13)}Remind ${rows.length}</button><button class="btn btn-s btn-xs" data-act="olCopy">${ic('copy', 13)}Copy</button><button class="btn btn-s btn-xs" data-act="olExport">${ic('download', 13)}CSV</button>`;
  return html`${tiles}${ageBar(a)}
    ${heading('Students', tools)}
    ${ids.length ? html`<p class="muted -mt-1 mb-2 px-1">Showing the fees that are ${names.join(' or ')} overdue. <button class="font-bold text-acc-fg underline" data-act="olAll">Show everything</button></p>` : ''}
    ${rows.length ? html`<div class="space-y-2.5">${rows.slice(0, o.limit).map(studentRow)}</div>${rows.length > o.limit ? html`<button class="btn btn-s btn-block mt-3" data-act="olMore">Show ${Math.min(PAGE, rows.length - o.limit)} more (${rows.length - o.limit} hidden)</button>` : ''}` : empty('check', 'Nobody in this group', 'Pick another age group or show everything.')}
    ${note('How this is counted', `A month's fee falls due on the ${ord(day)}. It is overdue from the day after, and its age is the number of days since that due date.`, 'Students who have left are included, because the money is still owed. The total matches the arrears on the Fees tab.', 'A student with fees of different ages appears in each group they have fees in, with only that group\'s amount.')}`;
}

/* ---------- Collection ---------- */
function monthRow(r) {
  const w = (n) => (r.billed ? Math.round((n / r.billed) * 1000) / 10 : 0);
  return html`<li class="px-3.5 py-3"><div class="flex items-baseline justify-between gap-3"><div class="text-[13px] font-bold">${ymLabelFull(r.ym)}${r.open ? html` <span class="chip chip-info ml-1">still open</span>` : ''}</div><div class="text-[13px]"><span class="font-extrabold">${pct(r.onTime, r.billed)}%</span> <span class="text-mute">on time</span></div></div>
    <div class="mt-2 flex h-2.5 w-full overflow-hidden rounded-full bg-line" aria-hidden="true"><span class="bg-emerald-500" style="width:${w(r.onTime)}%"></span><span class="bg-amber-400" style="width:${w(r.later)}%"></span><span class="bg-rose-500" style="width:${w(r.owed)}%"></span></div>
    <div class="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-[12px] text-mute"><span><b class="text-ok-fg">${rupee(r.onTime)}</b> on time</span><span><b class="text-warn-fg">${rupee(r.later)}</b> later</span><span><b class="text-bad-fg">${rupee(r.owed)}</b> unpaid</span><span class="ml-auto">of ${rupee(r.billed)} · ${plural(r.students, 'student')}</span></div></li>`;
}
function lateRow(x) {
  const s = x.s;
  return html`<div class="flex items-center gap-3 px-3.5 py-2.5" data-late="${s.id}"><div class="min-w-0 flex-1"><div class="flex flex-wrap items-center gap-1.5"><button class="pii text-left text-[13px] font-extrabold text-acc-fg" data-act="openStudent" data-id="${s.id}">${s.name}</button>${seatChip(s)}</div>
    <div class="muted mt-0.5">Late in ${x.late} of ${plural(x.n, 'month')}${x.avgDays === null ? ', unpaid so far' : ` · about ${plural(x.avgDays, 'day')} after the due date`}</div></div>
    <button class="btn btn-wa btn-xs shrink-0" data-act="msgStudio" data-tpl="due" data-ids="${s.id}">${ic('bell', 13)}Remind early</button></div>`;
}
function collectionTab() {
  const c = once('collection', () => collection()), late = once('late', () => usuallyLate()), h = c.hall, day = cfg().dueDay, none = !h.months;
  if (!c.rows.length) return empty('hourglass', 'No fees to look at yet', 'Once fees have fallen due, you will see here how quickly they get paid.');
  return html`<div class="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
    ${tile('Paid on time', none ? '-' : `${h.onTimePct}%`, none ? 'No finished month yet' : `by the ${ord(day)} of the month`, level(none ? null : h.onTimePct, 70, 50))}
    ${tile('Paid in the end', none ? '-' : `${h.paidPct}%`, none ? 'No finished month yet' : 'of the fees that fell due', level(none ? null : h.paidPct, 90, 75))}
    ${tile('Average delay', h.avgDaysLate === null ? '-' : plural(h.avgDaysLate, 'day'), h.avgDaysLate === null ? (none ? 'No finished month yet' : 'Nobody paid late') : 'for fees paid late', 'none')}
    ${tile('Months counted', String(h.months), h.months ? 'finished months' : 'This month is still open', 'none')}</div>
    ${heading('Month by month', html`<span class="muted">newest first</span>`)}
    <ul class="card divide-y divide-line overflow-hidden" aria-label="Collection by month">${[...c.rows].reverse().map(monthRow)}</ul>
    ${heading('Usually pay late', late.length > 1 ? html`<button class="btn btn-wa btn-xs" data-act="msgStudio" data-tpl="due" data-ids="${late.map((x) => x.s.id).join(',')}">${ic('bell', 13)}Remind ${late.length} early</button>` : '')}
    ${late.length ? html`<div class="card divide-y divide-line overflow-hidden">${late.map(lateRow)}</div><p class="muted mt-2 px-1">Students who paid after the due date in at least half of their finished months. A reminder a few days before the ${ord(day)} often helps.</p>`
      : h.months >= 3 ? html`<div class="card flex items-center gap-3 p-4">${ic('circle-check', 22, 'text-ok')}<div class="text-[13px] font-semibold">Nobody has a habit of paying late.</div></div>`
        : html`<div class="muted rounded-xl border border-dashed border-line p-3">This needs at least 3 finished months of fees to tell. Come back later.</div>`}
    ${note('How this is counted', `On time means paid on or before the ${ord(day)}. Later means paid after it. Unpaid means nothing received yet.`, 'The percentages and the average delay use finished months only; the month in progress is listed but left out, because its fees are still coming in. The last 6 months are counted.', 'A month where a student paid only part by the due date counts as late for that student.')}`;
}

/* ---------- Next month ---------- */
const CONF = { good: ['chip-ok', 'Good basis'], fair: ['chip-info', 'Fair basis'], low: ['chip-warn', 'Thin basis'], none: ['chip-mute', 'No basis yet'] };
const line = (label, sub, value, bar = '') => html`<div class="py-3"><div class="flex items-baseline justify-between gap-3"><div class="min-w-0"><div class="text-[13px] font-bold">${label}</div><div class="muted">${sub}</div></div><div class="shrink-0 text-right text-[15px] font-extrabold">${value}</div></div>${bar ? html`<div class="mt-2">${bar}</div>` : ''}</div>`;
function nextTab() {
  const f = once('forecast', () => forecast()), day = cfg().dueDay, [chip, chipText] = CONF[f.confidence];
  if (!f.students) return empty('calendar-days', `Nothing falls due in ${f.label}`, 'No active student has a fee next month. Admit students, or check their stay dates.');
  const basis = { good: `Worked out from the last ${plural(f.history, 'finished month')} of payments.`, fair: `Worked out from ${plural(f.history, 'finished month')} of payments. A few more months will make it steadier.`, low: 'Only one finished month so far, so treat this as a rough guide.', none: 'No month has finished yet, so there is nothing to estimate from. Only the fees falling due are shown.' }[f.confidence];
  const hero = f.cash
    ? html`<div class="rounded-2xl border border-acc-bd bg-acc-bg p-4 text-acc-fg"><div class="text-[11px] font-extrabold uppercase tracking-wide opacity-80">Expected in ${f.label}</div>
        <div class="mt-2 grid grid-cols-2 gap-3"><div><div class="tnum text-[24px] font-extrabold leading-tight">${rupee(f.cash.cautious)}</div><div class="text-[12px] font-semibold opacity-90">cautious: paid by the ${ord(day)}</div></div>
          <div><div class="tnum text-[24px] font-extrabold leading-tight">${rupee(f.cash.likely)}</div><div class="text-[12px] font-semibold opacity-90">likely: by the end of the month</div></div></div>
        ${f.old.expected ? html`<p class="mt-2.5 text-[12px] opacity-90">Both include about ${rupee(f.old.expected)} of today's overdue money that usually comes back within a month.</p>` : ''}</div>`
    : html`<div class="rounded-2xl border border-line bg-card2 p-4"><div class="text-[11px] font-extrabold uppercase tracking-wide text-mute">Falling due in ${f.label}</div><div class="tnum mt-1 text-[24px] font-extrabold leading-tight">${rupee(f.billed)}</div><div class="muted mt-0.5">No estimate yet</div></div>`;
  const oldLine = f.old.overdue === 0 ? line('Old dues that may come back', 'Nothing is overdue now', rupee(0))
    : f.old.expected === null ? line('Old dues that may come back', `Not enough history to say how much of the ${inr(f.old.overdue)} overdue now will come back`, '-')
      : line('Old dues that may come back', `${inr(f.old.overdue)} is overdue now; about ${Math.round(f.old.rate * 100)}% of overdue money has come back within a month`, rupee(f.old.expected));
  return html`${hero}
    <div class="card mt-3 divide-y divide-line px-3.5">${line(`Fees falling due in ${f.label}`, `${plural(f.students, 'student')}, at each student's own fee`, rupee(f.billed))}
      ${f.cash ? html`${line(`Paid by the ${ord(day)}`, `${pct(f.onTime, f.billed)}% of the fees · the hall's record is ${f.hallOnTimePct}%`, rupee(f.onTime), progress(f.onTime, f.billed, 'bg-ok'))}
      ${line('Paid by the end of the month', `${pct(f.byEnd, f.billed)}% of the fees · the hall's record is ${f.hallByEndPct}%`, rupee(f.byEnd), progress(f.byEnd, f.billed, 'bg-acc'))}${oldLine}` : ''}</div>
    <div class="mt-3 flex flex-wrap items-center gap-2"><span class="chip ${chip}">${chipText}</span><span class="muted min-w-0 flex-1 basis-56">${basis}</span></div>
    ${note('How this is worked out', 'Each student\'s own record over the last 6 months (how often they paid by the due date, and by the end of the month) is blended with the hall\'s average. A new student starts near the average; a long record is trusted more.', 'Old dues: of the money that was overdue 30, 60 and 90 days ago, how much came in during the following 30 days.', 'It uses the fee plans already saved. It cannot know about students who have not been admitted yet, or who are about to leave.')}`;
}

/* ---------- the sheet ---------- */
function render() {
  const t = o.tab;
  return html`${sheetHead('Money outlook', html`As of ${fmtDate(todayStr())}`)}
    <div class="seg w-full" role="tablist" aria-label="Money outlook">${TABS.map(([k, l]) => html`<button id="ol-tab-${k}" class="flex-1 max-sm:!px-2 ${t === k ? 'on' : ''}" role="tab" aria-selected="${String(t === k)}" aria-controls="olPanel" data-act="olTab" data-tab="${k}">${l}</button>`)}</div>
    <div id="olPanel" role="tabpanel" aria-labelledby="ol-tab-${t}" class="mt-4">${t === 'collection' ? collectionTab() : t === 'next' ? nextTab() : overdueTab()}</div>`;
}
/** Repaint, then put the keyboard back where it was (the repaint replaces the buttons). */
const keep = (sel) => { refreshSheet(); const el = sel && document.querySelector(sel); if (el) el.focus({ preventScroll: true }); };

/* ---------- copy and export of the overdue list ---------- */
function shown() { const a = agingNow(); return { a, rows: narrow(a.rows, [...o.filter]) }; }
function summaryText({ a, rows }) {
  const ids = [...o.filter], at = (r) => (seatsOf(r.s).length ? ` (${seatsOf(r.s).map((n) => `#${n}`).join(', ')})` : '');
  return [`${S.settings.hallName}: overdue fees on ${fmtDate(a.today)}`, `Overdue: ${inr(a.total)} from ${plural(a.students, 'student')}${a.left.amount ? `, of which ${inr(a.left.amount)} from ${plural(a.left.students, 'student')} who left` : ''}`,
    ...a.byBucket.map((b) => `${b.label}: ${b.amount ? `${inr(b.amount)} (${plural(b.students, 'student')})` : 'none'}`),
    ...(rows.length ? ['', `${ids.length ? `${ids.map((id) => bucket(id).label).join(' and ')}, longest` : 'Longest'} overdue first:`, ...rows.slice(0, 10).map((r, i) => `${i + 1}. ${r.s.name}${at(r)} ${inr(r.amount)}, ${plural(r.days, 'day')}`), ...(rows.length > 10 ? [`and ${rows.length - 10} more`] : [])] : [])].join('\n');
}
function csvRows({ rows }) {
  return [['Name', 'Mobile', 'Seats', 'Status', 'Overdue months', 'Oldest month', 'Days overdue', 'Age group', 'Amount overdue', 'Owed in all'],
    ...rows.map((r) => [r.s.name, r.s.phone, seatsOf(r.s).map((n) => `#${n}`).join(' '), r.left ? 'Left' : 'Active', r.months.map((m) => m.ym).join(' '), r.oldest, r.days, bucket(r.bucket).label, r.amount, r.total])];
}

register({
  openOutlook: (d = {}) => { o = fresh(d); openSheet(render, { live: true, push: true, size: 'wide' }); },
  olTab: (d) => { o.tab = TABS.some(([k]) => k === d.tab) ? d.tab : 'overdue'; o.limit = PAGE; keep(`#ol-tab-${o.tab}`); },
  olBucket: (d) => { if (o.filter.has(d.b)) o.filter.delete(d.b); else if (bucket(d.b)) o.filter.add(d.b); o.limit = PAGE; keep(`[data-act="olBucket"][data-b="${d.b}"]`); },
  olAll: () => { o.filter.clear(); o.limit = PAGE; keep('#ol-tab-overdue'); },
  olMore: () => { const from = o.limit; o.limit += PAGE; keep(); document.querySelectorAll('#olPanel article[data-row]')[from]?.querySelector('button.pii')?.focus(); }, // keyboard lands on the first new student
  olCopy: () => copyText(summaryText(shown()), 'Overdue summary copied'),
  olExport: () => { const x = shown(); downloadText(`saavli-overdue-${x.a.today}.csv`, toCSV(csvRows(x)), 'text/csv'); },
});

/* ---------- what this feature adds to other screens ---------- */
registry.register('attention', {
  id: 'money.aging', order: 20,
  provide: () => {
    const a = agingNow(), old = a.byBucket.filter((b) => b.from > 60), amount = old.reduce((n, b) => n + b.amount, 0);
    if (!amount) return [];
    const n = a.rows.filter((r) => r.days > 60).length, worst = a.byBucket.find((b) => b.id === 'd90p').amount > 0;
    return [{ tone: worst ? 'bad' : 'warn', icon: 'hourglass', title: `${inr(amount)} overdue for more than 60 days`, text: `${plural(n, 'student')}; the oldest is ${plural(a.rows[0].days, 'day')} past the due date.`, act: 'openOutlook', tab: 'overdue', f: 'old', btn: 'Review' }];
  },
});
registry.register('commands', {
  id: 'money.commands', order: 20,
  provide: () => [
    { label: 'Overdue money by age', icon: 'hourglass', words: 'aging ageing arrears receivable overdue dues old outstanding money outlook', run: () => actions.openOutlook({ tab: 'overdue' }) },
    { label: 'Collection efficiency', icon: 'percent', words: 'on time late paying habits collect rate money outlook', run: () => actions.openOutlook({ tab: 'collection' }) },
    { label: 'Next month forecast', icon: 'trending-up', words: 'expected income cash flow projection estimate money outlook', run: () => actions.openOutlook({ tab: 'next' }) },
  ],
});
