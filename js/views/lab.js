// lab.js - "Price lab": what a change of fees would do to the monthly income, and where the hall breaks even.
// The numbers come from lib/pricing.js (pure and tested); this file presents them and wires the buttons. Trying things out
// changes nothing. Only "Change fees" writes, in one step that Undo takes back. It opens from the Fees tab and the command palette.
import { html, raw, inr, plural, ymLabel, ymAdd, curYm, todayStr } from '../util.js';
import { S, meta, undoHandle } from '../store.js';
import { hallStats, churnList } from '../engine.js';
import { ic, register, actions, inputs, openSheet, sheetHead, refreshSheet, empty, toast, doUndo, confirmBox, field, options } from '../ui.js';
import { registry } from '../core/registry.js';
import { saveSettings, applyFeeChange, FEE_CHANGE_MAX } from '../ops.js';
import { ladder, newFee, whatIf, plan, movement, loggedCosts, breakEven } from '../lib/pricing.js';
import { usuallyLate } from '../lib/receivables.js';

const TABS = [['raise', 'Change fees'], ['even', 'Break-even']];
const PRESETS = { amount: [50, 100, 200, 500], percent: [5, 10, 15] };
const WHEN = ['This month', 'Next month', 'In 2 months', 'In 3 months'];
const LIMIT = { amount: 20000, percent: 200 };
const fresh = (d = {}) => ({ tab: d.tab === 'even' ? 'even' : 'raise', dir: 'up', kind: 'amount', text: '100', rungs: null, moved: 2, when: 1, newAdm: true, done: null, cost: null });
let lab = fresh(); // what the open screen is showing: the tab, the change being tried, the fees picked, the students who leave

/** The sums are worked out once per change of data (and per day), however often the screen repaints. */
let memo = { key: '', val: new Map() };
const once = (name, make) => {
  const key = `${meta.rev}|${todayStr()}`; if (memo.key !== key) memo = { key, val: new Map() };
  if (!memo.val.has(name)) memo.val.set(name, make());
  return memo.val.get(name);
};

/* ---------- the change being tried ---------- */
const magnitude = () => { const n = Math.abs(Number(String(lab.text).replace(/[^\d.]/g, '')) || 0); return Math.min(LIMIT[lab.kind], n); };
const change = () => ({ kind: lab.kind, value: lab.dir === 'down' ? -magnitude() : magnitude() });
const chosen = (L) => L.rungs.map((r) => r.fee).filter((f) => !lab.rungs || lab.rungs.has(f));
const calc = () => { const L = once('ladder', () => ladder()), rungs = chosen(L); return { L, rungs, w: whatIf({ change: change(), rungs, moved: lab.moved }) }; };
const startYm = () => ymAdd(curYm(), lab.when);
/** New admissions pay the new price: the default fee and, when it is on, the rate card tiers move by the same change. */
function admissionPatch() {
  const c = change(), rc = S.settings.rateCard, patch = { defaultMonthlyFee: newFee(S.settings.defaultMonthlyFee, c) };
  if (rc.enabled) patch.rateCard = { tiers: rc.tiers.map((t) => ({ ...t, fee: newFee(t.fee, c) })) };
  return patch;
}

/* ---------- small pieces ---------- */
const TONE = { ok: 'border-ok-bd bg-ok-bg text-ok-fg', bad: 'border-bad-bd bg-bad-bg text-bad-fg', warn: 'border-warn-bd bg-warn-bg text-warn-fg', info: 'border-info-bd bg-info-bg text-info-fg', none: 'border-line bg-card text-ink' };
const signed = (n) => (n > 0 ? `+${inr(n)}` : inr(n));
const dec = (n) => `₹${n.toFixed(2)}`;
const one = (x) => String(Math.round(x * 10) / 10);
const tile = (label, value, sub, tone = 'none') => html`<div class="stat ${TONE[tone]}"><div class="text-[11px] font-extrabold uppercase tracking-wide opacity-80">${label}</div><div class="tnum mt-1 text-[22px] font-extrabold leading-tight">${value}</div><div class="mt-0.5 text-[12px] font-semibold opacity-90">${sub}</div></div>`;
const note = (summary, ...paras) => html`<details class="mt-4 rounded-2xl border border-line bg-card p-3"><summary class="cursor-pointer text-[13px] font-bold">${summary}</summary><div class="mt-2 space-y-1.5 text-[12px] text-mute">${paras.map((p) => html`<p>${p}</p>`)}</div></details>`;
const seg = (label, items, on, act, key) => html`<div class="seg" role="group" aria-label="${label}">${items.map(([k, l]) => html`<button class="${on === k ? 'on' : ''}" aria-pressed="${String(on === k)}" data-act="${act}" data-${key}="${k}">${l}</button>`)}</div>`;

/* ---------- Change fees ---------- */
function controls() {
  const k = lab.kind;
  return html`<div class="card p-3.5">
    <div class="flex flex-wrap items-center gap-2">${seg('Raise or cut the fees', [['up', 'Raise fees'], ['down', 'Cut fees']], lab.dir, 'labDir', 'd')}${seg('Amount or percentage', [['amount', '₹'], ['percent', '%']], k, 'labKind', 'k')}</div>
    <div class="mt-3"><label class="lbl" for="labValue">${lab.dir === 'down' ? 'Cut' : 'Raise'} each chosen fee by (${k === 'amount' ? '₹ a month' : 'percent'})</label>
      <input id="labValue" class="field tnum" inputmode="decimal" autocomplete="off" value="${lab.text}" data-input="labValue" aria-describedby="labHint"></div>
    <p id="labHint" class="muted mt-1.5">${k === 'percent' ? 'A percentage is rounded to the nearest ₹10. ' : ''}Nothing changes until you press "Change fees" at the bottom.</p></div>`;
}
function ladderCard(L, w) {
  const to = new Map(w.rows.map((r) => [r.fee, r.to]));
  return html`<div class="card mt-3 p-3.5"><div class="flex items-baseline justify-between gap-3"><h3 class="text-[13px] font-bold">Who the change applies to</h3><span class="muted">${plural(w.n, 'student')} of ${L.students}</span></div>
    <div class="mt-1.5 divide-y divide-line" role="group" aria-label="Fees to change">${L.rungs.map((r) => { const on = !lab.rungs || lab.rungs.has(r.fee), t = to.get(r.fee);
      return html`<label class="flex cursor-pointer items-center gap-3 py-2.5"><input type="checkbox" class="h-5 w-5 shrink-0 accent-[rgb(var(--acc))]" ${on ? raw('checked') : ''} data-act="labRung" data-fee="${r.fee}"><span class="min-w-0 flex-1"><span class="tnum text-[14px] font-extrabold">${inr(r.fee)}</span> <span class="muted">· ${plural(r.n, 'student')}</span></span><span class="tnum text-[13px] font-bold ${!on ? 'text-faint' : t > r.fee ? 'text-ok-fg' : t < r.fee ? 'text-bad-fg' : 'text-mute'}">${on ? `→ ${inr(t)}` : 'unchanged'}</span></label>`; })}</div>
    ${L.free ? html`<p class="muted mt-1.5">${plural(L.free, 'student')} pay no fee and are left out.</p>` : ''}
    ${L.rungs.length > 1 ? html`<div class="mt-2 flex gap-2"><button class="btn btn-s btn-xs" data-act="labAll">Choose all</button><button class="btn btn-s btn-xs" data-act="labNone">Choose none</button></div>` : ''}</div>`;
}
/** The one sentence that answers "is it worth it?". */
function verdict(w) {
  const be = w.breakEven, each = inr(w.avgNew);
  if (!w.n) return 'Choose at least one fee above.';
  if (w.dir === 'same') return 'Enter an amount above to see what it would do.';
  if (w.dir === 'down') {
    const free = hallStats().emptySeats;
    return `The cut costs ${inr(-w.gain)} a month. It pays for itself once ${plural(be, 'extra student')} join (each brings about ${each}).${be > free ? ` That is more than the ${plural(free, 'completely empty seat')} you have, so some would have to share seats.` : ''}`;
  }
  return be
    ? `You stay ahead for as long as ${be === 1 ? '1 student or fewer leaves' : `${be} students or fewer leave`}. Each leaver costs about ${each}, and the rise brings ${inr(w.gain)} a month.`
    : `The rise brings ${inr(w.gain)} a month, which is less than the ${each} that one leaver costs. A single student leaving would leave you behind.`;
}
function hero(w) {
  const p = w.pick, cut = w.dir === 'down', none = w.dir === 'same' || !w.n, tone = none ? 'none' : p.delta >= 0 ? 'ok' : 'bad', label = cut ? 'Extra students who join because of the cut' : 'Students who leave because of the rise';
  return html`<div id="labHero" class="rounded-2xl border p-4 ${TONE[tone]}"><div class="text-[11px] font-extrabold uppercase tracking-wide opacity-80">Income each month</div>
    <div class="tnum mt-1 text-[24px] font-extrabold leading-tight">${inr(w.base)} <span aria-hidden="true">→</span><span class="sr-only"> becomes </span> ${inr(p.income)}</div>
    <div class="mt-1 text-[13px] font-bold">${none ? 'No change to show yet' : html`${signed(p.delta)} a month · ${signed(p.delta * 12)} in a year`}</div>
    <div class="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2"><span class="text-[13px] font-semibold">${label}:</span>
      <span class="inline-flex items-center gap-2"><button class="btn btn-s btn-sm !px-2.5" data-act="labMoved" data-d="-1" aria-label="One fewer" ${w.moved <= 0 ? 'disabled' : ''}>${ic('minus', 15)}</button><output class="tnum min-w-[2ch] text-center text-[18px] font-extrabold" aria-live="polite">${w.moved}</output><button class="btn btn-s btn-sm !px-2.5" data-act="labMoved" data-d="1" aria-label="One more">${ic('plus', 15)}</button></span></div>
    <p id="labVerdict" class="mt-2.5 text-[12.5px] font-semibold leading-snug" aria-live="polite">${verdict(w)}</p></div>`;
}
function scenarios(w) {
  if (w.dir === 'same' || !w.n) return '';
  const cut = w.dir === 'down', top = Math.max(1, ...w.scenarios.map((x) => Math.abs(x.delta)));
  return html`<h3 class="mb-2 mt-4 px-1 text-[13px] font-extrabold uppercase tracking-wide text-mute">${cut ? 'If extra students join' : 'If students leave'}</h3>
    <div id="labScen" class="card divide-y divide-line overflow-hidden" role="group" aria-label="${cut ? 'Extra students who join' : 'Students who leave'}">${w.scenarios.map((x) => { const on = x.k === w.moved, good = x.delta >= 0;
      return html`<button class="flex w-full items-center gap-3 px-3.5 py-2.5 text-left transition hover:bg-card2 ${on ? 'bg-card2' : ''}" data-act="labTry" data-k="${x.k}" aria-pressed="${String(on)}"><span class="w-24 shrink-0 text-[13px] font-bold">${x.k === 0 ? 'Nobody' : cut ? `${x.k} more` : plural(x.k, 'leaver')}</span>
        <span class="relative h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-line" aria-hidden="true"><span class="absolute inset-y-0 left-0 rounded-full ${good ? 'bg-ok' : 'bg-bad'}" style="width:${Math.max(2, Math.round((Math.abs(x.delta) / top) * 100))}%"></span></span>
        <span class="tnum w-24 shrink-0 text-right text-[13px] font-extrabold ${good ? 'text-ok-fg' : 'text-bad-fg'}">${signed(x.delta)}</span></button>`; })}</div>`;
}
/** What the hall's own records say about who might go. Only facts, no predictions. */
function context(w) {
  if (w.dir === 'down' || !w.n) return '';
  const mv = once('move', () => movement()), risky = once('risky', () => churnList().filter((x) => x.a.risk === 'HIGH').length), late = once('late', () => usuallyLate({ limit: 999 }).length), wait = S.waitlist.filter((x) => x.status === 'WAITING').length;
  const rows = [
    mv && [`Typically ${one(mv.left)} leave and ${one(mv.joined)} join each month`, `from the last ${plural(mv.months, 'finished month')}`],
    risky && [`${plural(risky, 'student')} stopped coming already`, 'a rise is most likely to tip them over'],
    late && [`${plural(late, 'student')} usually pay late`, 'money is tight for them, so a rise may be felt more'],
    wait && [`${plural(wait, 'person', 'people')} on the waitlist`, 'they could take the seats of anyone who leaves'],
  ].filter(Boolean);
  return rows.length ? html`<h3 class="mb-2 mt-4 px-1 text-[13px] font-extrabold uppercase tracking-wide text-mute">What your records say</h3><ul class="card divide-y divide-line">${rows.map(([a, b]) => html`<li class="px-3.5 py-2.5"><div class="text-[13px] font-bold">${a}</div><div class="muted">${b}</div></li>`)}</ul>` : '';
}
function applyCard(w, rungs) {
  const pl = plan({ change: change(), rungs, from: startYm() }), c = change(), def = S.settings.defaultMonthlyFee, def2 = newFee(def, c), rc = S.settings.rateCard.enabled;
  const ahead = pl.items.filter((i) => i.ahead).length, can = pl.items.length > 0 && w.dir !== 'same';
  return html`<div class="card mt-4 p-3.5"><h3 class="text-[13px] font-bold">Make the change</h3>
    <div class="mt-2.5">${field('New fee starts in', html`<select class="field field-sm" data-change="labWhen">${options(WHEN.map((l, i) => [i, `${l} (${ymLabel(ymAdd(curYm(), i))})`]), lab.when)}</select>`)}</div>
    <label class="mt-3 flex cursor-pointer items-start gap-3 rounded-xl border border-line bg-card p-3"><input type="checkbox" class="mt-0.5 h-5 w-5 shrink-0 accent-[rgb(var(--acc))]" ${lab.newAdm ? raw('checked') : ''} data-act="labNewAdm"><span><span class="block text-sm font-bold">New admissions pay the new price too</span><span class="muted">Default fee ${inr(def)} → ${inr(def2)}${rc ? ', and the rate card tiers change by the same amount' : ''}.</span></span></label>
    <div id="labPlan" class="mt-3 rounded-xl bg-card2 p-3 text-[13px]" aria-live="polite">${can ? html`<div class="font-bold">${plural(pl.items.length, 'student')} get a new fee</div>
      <div class="muted mt-0.5">${pl.months.map((m) => `${m.n} from ${ymLabel(m.ym)}`).join(' · ')}</div>
      ${ahead ? html`<div class="muted mt-1">${plural(ahead, 'student')} paid ahead, so the old fee stays until their paid months run out.</div>` : ''}` : html`<div class="font-bold">Nothing would change</div><div class="muted mt-0.5">${w.dir === 'same' ? 'Enter an amount above.' : 'Choose at least one fee above.'}</div>`}
      ${pl.kept.length ? html`<div class="muted mt-1">${plural(pl.kept.length, 'student')} already ha${pl.kept.length === 1 ? 's' : 've'} a later fee change planned and ${pl.kept.length === 1 ? 'is' : 'are'} left as ${pl.kept.length === 1 ? 'they are' : 'they are'}.</div>` : ''}</div>
    <button class="btn btn-p btn-block mt-3" data-act="labApply" ${can ? '' : 'disabled'}>${ic('coins', 16)}Change fees${can ? ` for ${plural(pl.items.length, 'student')}` : ''}</button>
    <p class="muted mt-2">Months already paid, and every receipt, keep their old amounts. You can undo this straight afterwards.</p></div>`;
}
function live() {
  const { L, rungs, w } = calc();
  return html`<div class="mt-2.5 flex flex-wrap gap-1.5" role="group" aria-label="Quick amounts">${PRESETS[lab.kind].map((v) => html`<button class="fchip ${magnitude() === v ? 'on' : ''}" aria-pressed="${String(magnitude() === v)}" data-act="labPreset" data-v="${v}">${lab.kind === 'amount' ? inr(v) : `${v}%`}</button>`)}</div>
    ${ladderCard(L, w)}<div class="mt-3">${hero(w)}</div>${scenarios(w)}${context(w)}${applyCard(w, rungs)}
    ${note('How this is worked out', `Income now is what the fees of the active students add up to this month (${inr(w.base)}). A change adds the new fee minus the old one for each chosen student.`, 'A student who leaves takes away the average new fee of the chosen students. A rise pays off for as long as the leavers\' fees add up to less than the rise.', 'A cut works the other way round: it costs money until enough extra students join to make it up.', 'The students who leave are only a guess you set. The hall\'s own record is shown under "What your records say".')}`;
}
function raiseTab() {
  const L = once('ladder', () => ladder());
  if (!L.students) return empty('users', 'No students pay a fee yet', 'Admit students first, then come back to test a change of fees.');
  return html`${controls()}<div id="labLive">${live()}</div>`;
}

/* ---------- Break-even ---------- */
const costNow = () => Number(String(lab.cost ?? (S.settings.monthlyCost > 0 ? S.settings.monthlyCost : '')).replace(/[^\d.]/g, '')) || 0;
/** The hint under the cost box and its Save button. They change as the number is typed, so they are painted apart from the box itself. */
function costBox() {
  const logged = once('logged', () => loggedCosts()), cost = costNow(), saved = S.settings.monthlyCost > 0 ? S.settings.monthlyCost : 0;
  const hint = logged.avg ? html`Your logged expenses average <b class="text-ink">${inr(logged.avg)}</b> a month (last ${plural(logged.months, 'month')}).${cost !== logged.avg ? html` <button class="font-bold text-acc-fg underline" data-act="labUseLogged">Use this number</button>.` : ''}<span class="mt-1 block">Rent, salaries or bills you have not logged are missing from it, so type your real monthly total.</span>` : 'You have not logged expenses in finished months yet, so type your usual monthly total: rent, salaries, electricity, internet and so on.';
  return html`<p class="muted mt-1.5">${hint}</p><div class="mt-2.5 flex items-center gap-2"><button class="btn btn-s btn-sm" data-act="labCostSave" ${cost > 0 && cost !== saved ? '' : 'disabled'}>${ic('check', 14)}Save this</button>${cost > 0 && cost === saved ? html`<span class="muted">Saved</span>` : ''}</div>`;
}
function evenResults() {
  const be = breakEven({ cost: costNow() });
  if (!be) return html`${empty('calculator', 'Enter your monthly costs', 'Then you will see what a seat-hour costs, how full the hall must be to cover it, and how many students that is.')}`;
  const need = be.needOcc, now = be.util, okOcc = need !== null && be.reachable && now >= need;
  const gauge = html`<div class="card mt-3 p-3.5"><div class="flex flex-wrap items-baseline justify-between gap-x-3"><h3 class="text-[13px] font-bold">How full the hall is</h3><span class="muted">${Math.round(now * 100)}% of all seat-hours are booked</span></div>
    <div class="relative mt-3"><div class="bar-bg">${raw(`<div class="absolute inset-y-0 left-0 rounded-full ${okOcc ? 'bg-ok' : 'bg-bad'}" style="width:${Math.min(100, Math.round(now * 100))}%"></div>`)}</div>${need !== null && need <= 1 ? raw(`<span class="absolute -top-1 h-4 w-0.5 rounded bg-ink" style="left:${Math.round(need * 100)}%" aria-hidden="true"></span>`) : ''}</div>
    <p class="mt-2 text-[12.5px] font-semibold">${need === null ? 'No hours are booked yet.' : !be.reachable ? 'Even a full hall at today\'s prices would not cover these costs.' : `You break even at ${Math.round(need * 100)}% (the dark mark). ${okOcc ? `You are ${Math.round((now - need) * 100)} points above it.` : `You are ${Math.round((need - now) * 100)} points below it.`}`}</p></div>`;
  const margin = be.margin >= 0
    ? `After costs you keep ${inr(be.margin)} a month. About ${plural(be.spare, 'student')} could leave before you are at a loss.`
    : `Costs are ${inr(-be.margin)} more than the fees. About ${plural(-be.spare, 'more student')} at today's average fee would close the gap.`;
  return html`<div class="mt-3 grid grid-cols-2 gap-2.5 lg:grid-cols-4">
      ${tile('A seat-hour costs', dec(be.costPerSeatHour), 'one seat for one hour', 'none')}
      ${tile('A booked hour earns', be.earnPerHour === null ? '-' : dec(be.earnPerHour), be.earnPerHour === null ? 'nothing booked yet' : 'on average', be.earnPerHour !== null && be.earnPerHour >= be.costPerSeatHour ? 'ok' : 'bad')}
      ${tile('Students to cover costs', be.needStudents === null ? '-' : String(be.needStudents), `you have ${be.students} paying`, be.needStudents !== null && be.students >= be.needStudents ? 'ok' : 'bad')}
      ${tile(be.margin >= 0 ? 'Left after costs' : 'Short by', inr(Math.abs(be.margin)), 'each month', be.margin >= 0 ? 'ok' : 'bad')}</div>
    ${gauge}
    <ul class="card mt-3 divide-y divide-line"><li class="px-3.5 py-2.5 text-[13px] font-semibold">${margin}</li>
      ${be.perPoint ? html`<li class="px-3.5 py-2.5"><div class="text-[13px] font-bold">Each extra point of occupancy is worth about ${inr(be.perPoint)} a month</div><div class="muted">${Math.round(be.idleHours)} seat-hours a day are not booked. Selling more of them at today's average price grows income without raising any fee.</div></li>` : ''}
      ${be.bump.needOcc !== null && be.needOcc !== null ? html`<li class="px-3.5 py-2.5"><div class="text-[13px] font-bold">${inr(be.bump.amount)} more on every fee brings ${inr(be.bump.gain)} a month</div><div class="muted">The occupancy you need to break even drops from ${Math.round(be.needOcc * 100)}% to ${Math.round(be.bump.needOcc * 100)}%. <button class="font-bold text-acc-fg underline" data-act="labTab" data-tab="raise">Try it in Change fees</button></div></li>` : ''}</ul>
    ${note('How this is worked out', `Costs are spread over a 30-day month. A seat-hour is one seat for one hour; the hall has ${be.cap * 30} of them a month (${be.cap} a day).`, `Break-even occupancy is the share of seat-hours that must be booked for the fees to equal the costs. It assumes income grows in step with the hours booked, at today's average price of ${be.earnPerHour === null ? 'a booked hour' : dec(be.earnPerHour)} an hour.`, 'Students to cover costs is the monthly cost divided by the average fee of the students who pay.')}`;
}
function evenTab() {
  const saved = S.settings.monthlyCost > 0 ? S.settings.monthlyCost : 0;
  return html`<div class="card p-3.5">${field('Monthly costs to plan with (₹)', html`<input id="labCost" class="field tnum" inputmode="numeric" autocomplete="off" value="${lab.cost ?? (saved || '')}" data-input="labCost">`, '')}<div id="labCostBox">${costBox()}</div></div><div id="labEven">${evenResults()}</div>`;
}

/* ---------- done, and the sheet ---------- */
function done() {
  const d = lab.done;
  return html`${sheetHead('Fees changed', 'The new fees are saved')}
    <div class="rounded-2xl border border-ok-bd bg-ok-bg p-4 text-ok-fg"><div id="labDoneTitle" tabindex="-1" class="text-[16px] font-extrabold">${plural(d.n, 'student')} now ${d.n === 1 ? 'has' : 'have'} a new fee</div>
      <div class="mt-1 text-[13px] font-semibold">From ${ymLabel(d.from)}. Once everyone is on the new fee, the monthly income moves by ${signed(d.gain)}.</div></div>
    <div class="mt-4 grid gap-2"><button class="btn btn-wa btn-block" data-act="msgStudio" data-tpl="feeNotice" data-ids="${d.ids.join(',')}">${ic('message-circle', 16)}Tell them on WhatsApp</button>
      ${d.handle ? html`<button class="btn btn-s btn-block" data-act="labUndo">${ic('undo-2', 16)}Undo this change</button>` : ''}<button class="btn btn-g btn-block" data-act="labBack">Back to the price lab</button></div>
    <p class="muted mt-3">Months already paid, and every receipt, keep their old amounts. Students who paid ahead keep their old fee until the months they paid for are over.</p>`;
}
function render() {
  if (lab.done) return done();
  const t = lab.tab;
  return html`${sheetHead('Price lab', 'Try a change of fees before you make it')}
    <div class="seg w-full" role="tablist" aria-label="Price lab">${TABS.map(([k, l]) => html`<button id="lab-tab-${k}" class="flex-1 max-sm:!px-2 ${t === k ? 'on' : ''}" role="tab" aria-selected="${String(t === k)}" aria-controls="labPanel" data-act="labTab" data-tab="${k}">${l}</button>`)}</div>
    <div id="labPanel" role="tabpanel" aria-labelledby="lab-tab-${t}" class="mt-4">${t === 'even' ? evenTab() : raiseTab()}</div>`;
}
/** Repaint, then put the keyboard back where it was (the repaint replaces the buttons). */
const keep = (sel) => { refreshSheet(); const el = sel && document.querySelector(sel); if (el) el.focus({ preventScroll: true }); };
const paint = (id, fn) => { const b = document.getElementById(id); if (b) b.innerHTML = String(fn()); }; // typing repaints the results only, so the box keeps the cursor

register({
  openLab: (d = {}) => { lab = fresh(d); openSheet(render, { live: true, push: true, size: 'wide' }); },
  labTab: (d) => { lab.tab = d.tab === 'even' ? 'even' : 'raise'; keep(`#lab-tab-${lab.tab}`); },
  labDir: (d) => { lab.dir = d.d === 'down' ? 'down' : 'up'; keep(`[data-act="labDir"][data-d="${lab.dir}"]`); },
  labKind: (d) => { lab.kind = d.k === 'percent' ? 'percent' : 'amount'; lab.text = String(PRESETS[lab.kind][1]); keep(`[data-act="labKind"][data-k="${lab.kind}"]`); },
  labPreset: (d) => { lab.text = String(d.v); keep(`[data-act="labPreset"][data-v="${d.v}"]`); },
  labRung: (d) => { const fee = Number(d.fee), set = new Set(lab.rungs || once('ladder', () => ladder()).rungs.map((r) => r.fee)); if (set.has(fee)) set.delete(fee); else set.add(fee); lab.rungs = set; keep(`[data-act="labRung"][data-fee="${fee}"]`); },
  labAll: () => { lab.rungs = null; keep('[data-act="labAll"]'); },
  labNone: () => { lab.rungs = new Set(); keep('[data-act="labNone"]'); },
  labMoved: (d) => { lab.moved = Math.max(0, calc().w.moved + Number(d.d)); keep(`[data-act="labMoved"][data-d="${d.d}"]`); },
  labTry: (d) => { lab.moved = Number(d.k); keep(`[data-act="labTry"][data-k="${d.k}"]`); },
  labNewAdm: () => { lab.newAdm = !lab.newAdm; keep('[data-act="labNewAdm"]'); },
  labUseLogged: () => { lab.cost = String(once('logged', () => loggedCosts()).avg || ''); keep('#labCost'); },
  labCostSave: () => { const n = Math.round(costNow()); if (!(n > 0)) return; saveSettings({ monthlyCost: n }, `Monthly costs for planning set to ${inr(n)}`); lab.cost = null; toast('Saved', { type: 'ok' }); keep('#labCost'); },
  labBack: () => { lab.done = null; refreshSheet(); },
  labUndo: () => { const h = lab.done && lab.done.handle, before = meta.rev; doUndo(h); if (meta.rev !== before) { lab.done = null; refreshSheet(); } },
  labApply: async () => {
    const { rungs } = calc(), pl = plan({ change: change(), rungs, from: startYm() }); if (!pl.items.length) return toast('Nothing would change with these settings.', { type: 'warn' });
    if (pl.items.length > FEE_CHANGE_MAX) return toast(`That is ${pl.items.length.toLocaleString('en-IN')} students. One change covers up to ${FEE_CHANGE_MAX.toLocaleString('en-IN')}, so that one Undo can always take it back. Untick some fees, apply, then do the rest.`, { type: 'warn', ms: 7000 });
    const c = change(), what = `${c.value < 0 ? 'Cut' : 'Raise'} of ${c.kind === 'amount' ? inr(Math.abs(c.value)) : `${Math.abs(c.value)}%`}`;
    const ok = await confirmBox({ title: `Change the fee of ${plural(pl.items.length, 'student')}?`, text: `${what} (${signed(pl.gain)} a month once everyone is on it). ${pl.months.map((m) => `${m.n} from ${ymLabel(m.ym)}`).join(', ')}.${lab.newAdm ? ' New admissions pay the new price too.' : ''} Past months and receipts are not touched, and you can undo this straight afterwards.`, ok: 'Change fees' });
    if (!ok) return;
    const n = applyFeeChange(pl.items.map((i) => ({ sid: i.sid, fee: i.to, from: i.from })), { settings: lab.newAdm ? admissionPatch() : null, text: `${what} for ${plural(pl.items.length, 'student')} from ${ymLabel(pl.from)}` });
    if (!n) return toast('Nothing was changed.', { type: 'warn' });
    lab.done = { n, ids: pl.items.map((i) => i.sid), gain: pl.gain, from: pl.from, handle: undoHandle() }; keep('#labDoneTitle');
  },
});
inputs.labValue = (el) => { lab.text = el.value; paint('labLive', live); };
inputs.labCost = (el) => { lab.cost = el.value; paint('labCostBox', costBox); paint('labEven', evenResults); }; // the box itself is left alone, so the cursor stays
inputs.labWhen = (el) => { lab.when = Math.max(0, Math.min(3, Number(el.value) || 0)); keep('[data-change="labWhen"]'); };

/* ---------- what this feature adds to other screens ---------- */
registry.register('commands', {
  id: 'money.lab', order: 21,
  provide: () => [
    { label: 'Price lab: what if I change the fees?', icon: 'flask-conical', words: 'raise increase hike cut discount fee price what if simulator churn leave offer', run: () => actions.openLab({ tab: 'raise' }) },
    { label: 'Break-even and cost per seat-hour', icon: 'calculator', words: 'break even breakeven cost seat hour occupancy profit margin expenses price lab', run: () => actions.openLab({ tab: 'even' }) },
  ],
});
