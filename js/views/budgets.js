// budgets.js - Settings > "Expense budgets": a monthly limit for each kind of spending. Nothing is stopped: the app tells you where you stand on the
// Calendar (Expenses by category), on Today, and when you record an expense that brings a category close to or over its limit. A limit counts what was
// logged as an expense in that calendar month; leave a box empty for no limit. Nothing is saved until Save.
import { html, inr, rupee, plural, ymLabel, ymAdd, curYm } from '../util.js';
import { S } from '../store.js';
import { ic, register, actions, forms, inputs, openSheet, sheetHead, toast, field } from '../ui.js';
import { registry } from '../core/registry.js';
import { sectionTitle } from '../parts.js';
import { setBudgets } from '../ops.js';
import { allExpenses, budgetStatus } from '../engine.js';
import { checkAmount } from '../lib/charges.js';
import { checkBudgets, cleanBudgets, standing, standingText, monthSpend, usualSpends, budgetsText } from '../lib/budgets.js';

/** The kinds of spending a limit can be set for, in two lists: the expense categories, then the cleaning services (the Calendar offers both when an expense is recorded). */
const groups = () => [['Expense categories', S.expenseCategories], ['Cleaning services', S.cleanerServices.filter((x) => !S.expenseCategories.includes(x))]].filter(([, list]) => list.length);
const names = () => groups().flatMap(([, list]) => list);
const FILL = { ok: 'bg-ok', near: 'bg-warn', over: 'bg-bad' }, TONE = { ok: 'text-mute', near: 'text-warn-fg', over: 'text-bad-fg' };

let bd = null; // { vals: { category: the limit as typed } } until Save
const shown = new Map(); // what each status block shows now, so typing in one box does not make the screen reader read out the other seven

/** How much of a limit is used, as a bar that is full and red once it is over. */
export const budgetBar = (name, st) => html`<div class="bar-bg" role="progressbar" aria-label="${name}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.min(100, st.pct)}" aria-valuetext="${st.pct}% of the monthly budget"><div class="absolute inset-y-0 left-0 rounded-full ${FILL[st.state]}" style="width:${Math.min(100, st.pct)}%"></div></div>`;

/** The rows of the Calendar's "Expenses by category" card: the categories that have a budget first (against their limit), then the rest as before. */
export function expenseRows(ym, byCat, maxCat) {
  const rows = budgetStatus(ym), has = new Set(rows.map((r) => r.name)), rest = byCat.filter(([c]) => !has.has(c));
  return html`${rows.map((r) => html`<div><div class="flex items-baseline justify-between gap-2 text-[13px]"><span class="min-w-0 font-semibold">${r.name}</span><span class="shrink-0">${rupee(r.spent)} <span class="text-mute">of ${inr(r.limit)}</span></span></div>
      <div class="mt-1">${budgetBar(r.name, r)}</div><div class="mt-0.5 text-[12px] font-semibold ${TONE[r.state]}">${r.state === 'over' ? `${inr(r.over)} over the budget` : r.left === 0 ? 'At the limit' : `${inr(r.left)} left`}</div></div>`)}
    ${rows.length && rest.length ? html`<div class="border-t border-line pt-2.5 text-[11px] font-bold uppercase tracking-wide text-faint">No budget</div>` : ''}
    ${rest.map(([c, v]) => html`<div><div class="flex justify-between text-[13px]"><span class="font-semibold">${c}</span>${rupee(v)}</div><div class="bar-bg mt-1"><div class="absolute inset-y-0 left-0 rounded-full ${rows.length ? 'bg-faint/70' : 'bg-bad/70'}" style="width:${(v / maxCat) * 100}%"></div></div></div>`)}`;
}
/** Does any category have a budget in this month's list (so the Calendar card shows even for a month with no spending)? */
export const hasBudgets = () => budgetStatus().length > 0;

/** What to say after an expense is recorded: only when its category is close to its limit or over it (null otherwise). */
export function budgetNote(service, ym) {
  const r = budgetStatus(ym).find((x) => x.name === service);
  if (!r || r.state === 'ok') return null;
  return { type: r.state === 'over' ? 'bad' : 'warn', text: `${service}: ${standingText(r)} ${ym === curYm() ? 'this month' : `in ${ymLabel(ym)}`}.` };
}

/** The line under the expense form: where the chosen category stands, or where it would stand after this amount. Empty when it has no budget. */
export function budgetHint(service, date, amount = 0) {
  const ym = String(date).slice(0, 7), r = budgetStatus(ym).find((x) => x.name === service);
  if (!r) return '';
  const extra = Math.max(0, Math.round(Number(amount)) || 0), st = standing(r.spent + extra, r.limit);
  return html`<span class="font-semibold ${TONE[st.state]}">${extra ? 'With this' : 'Budget'}: ${standingText(st)} ${ym === curYm() ? 'this month' : `in ${ymLabel(ym)}`}.</span>`;
}
inputs.calExpHint = (el) => {
  const f = el.closest('form') || el, out = document.getElementById('calBudget');
  if (out && f.elements && f.elements.service) out.innerHTML = String(budgetHint(f.elements.service.value, f.elements.date.value, f.elements.amount.value));
};

/* ---------- the sheet ---------- */

const same = (a, b) => { const x = Object.keys(a).sort(), y = Object.keys(b).sort(); return x.length === y.length && x.every((k, i) => k === y[i] && a[k] === b[k]); };

/** What the typed limit means for this month: an error in words, "no limit", or the bar and the figures. */
function status(name, text, spent) {
  const r = checkAmount(text, { blankOk: true });
  if (r.error) return html`<p class="text-[12px] font-semibold text-bad-fg">${r.error}</p>`;
  if (!r.amount) return html`<p class="text-[12px] text-mute">No limit.</p>`;
  const st = standing(spent, r.amount);
  return html`${budgetBar(name, st)}<p class="mt-1 text-[12px] font-semibold ${TONE[st.state]}">${standingText(st)} this month</p>`;
}

const shownStatus = (i, name, text, spent) => { const s = status(name, text, spent); shown.set(`bdS${i}`, String(s)); return s; };

const hintOf = (spent, last, usual) => (spent || last || usual ? `This month ${inr(spent)} · last month ${inr(last)}${usual ? ` · usually ${inr(usual)}` : ''}` : 'No spending recorded yet');

function sheet() {
  const ym = curYm(), all = allExpenses(), spend = monthSpend(all, ym), last = monthSpend(all, ymAdd(ym, -1)), usual = usualSpends(all, ym), gs = groups();
  let i = -1;
  const card = (name) => {
    i++; const u = usual.get(name) || 0;
    return html`<section class="card p-3">
      ${field(`${name} (₹ a month)`, html`<input name="b" data-name="${name}" data-i="${i}" class="field" inputmode="numeric" value="${bd.vals[name] ?? ''}" autocomplete="off" placeholder="No limit">`, hintOf(spend.get(name) || 0, last.get(name) || 0, u))}
      ${u ? html`<button type="button" class="btn btn-g btn-xs mt-1.5" data-act="bdUse" data-name="${name}" data-amount="${u}">Use ${inr(u)}</button>` : ''}
      <div id="bdS${i}" class="mt-2" aria-live="polite">${shownStatus(i, name, bd.vals[name] ?? '', spend.get(name) || 0)}</div></section>`;
  };
  return html`${sheetHead('Expense budgets', 'A monthly limit for each kind of spending')}
    <form data-form="setBudgets" data-input="bdSync" class="space-y-3" novalidate>
      <p class="muted">Choose a limit for the spending you want to watch. Nothing is stopped: Today and the Calendar show where you stand, and you are told when an expense brings a kind of spending close to its limit or over it. It counts what you record as expenses, month by month. Leave a box empty for no limit.</p>
      ${gs.length ? gs.map(([title, list]) => html`<div>${sectionTitle(title)}<div class="space-y-3">${list.map(card)}</div></div>`)
        : html`<p class="card p-3 text-[13px] text-mute">There are no expense categories yet. Add some under Settings, then Cleaning and expense lists.</p>`}
      ${gs.length ? html`<button class="btn btn-p btn-block">Save budgets</button>` : ''}
    </form>`;
}

/** Read every box into the typed state and redraw only the small status under each (the boxes themselves are left alone, so typing is never interrupted). */
function sync(f) {
  const spend = monthSpend(allExpenses(), curYm());
  for (const inp of f.querySelectorAll('input[name=b]')) {
    const name = inp.dataset.name; bd.vals[name] = inp.value;
    const out = document.getElementById(`bdS${inp.dataset.i}`), h = String(status(name, inp.value, spend.get(name) || 0));
    if (out && shown.get(out.id) !== h) { out.innerHTML = h; shown.set(out.id, h); }
  }
}
inputs.bdSync = (el) => { if (bd) sync(el.closest('form') || el); };

forms.setBudgets = (f) => {
  if (!bd) return;
  sync(f);
  const r = checkBudgets(bd.vals, names());
  if (r.error) return toast(r.error, { type: 'bad', ms: 6000 });
  const now = cleanBudgets(S.settings.budgets);
  if (same(r.budgets, now)) return toast('Nothing changed.', { type: 'info' });
  const n = Object.keys(r.budgets).length;
  setBudgets(r.budgets, n ? `Monthly budgets set: ${budgetsText(r.budgets)}` : 'Monthly budgets removed');
  const over = budgetStatus().filter((x) => x.state === 'over').length;
  toast(`Saved. ${n ? `${plural(n, 'budget')} set.` : 'No budgets set.'}${over ? ` ${plural(over, 'kind', 'kinds')} of spending ${over === 1 ? 'is' : 'are'} already over this month.` : ''}`, { type: over ? 'warn' : 'ok', ms: 4500 });
  actions.sheetBack();
};

register({
  budgets: () => { const saved = S.settings.budgets || {}; bd = { vals: Object.fromEntries(names().map((n) => [n, saved[n] ? String(saved[n]) : ''])) }; openSheet(sheet, { push: true, size: 'wide', live: true, onClose: () => { bd = null; } }); },
  bdUse: (d, el) => {
    const f = el.closest('form'), inp = f && [...f.querySelectorAll('input[name=b]')].find((x) => x.dataset.name === d.name);
    if (!inp) return; inp.value = d.amount; sync(f); inp.focus();
  },
});

/** Today: one card when any kind of spending is over its limit this month, or close to it. */
registry.register('attention', {
  id: 'budgets.watch', order: 45,
  provide: () => {
    const rows = budgetStatus(), over = rows.filter((r) => r.state === 'over'), near = rows.filter((r) => r.state === 'near');
    if (!over.length && !near.length) return [];
    const list = over.length ? over : near, one = list.length === 1 ? list[0].name : '';
    const title = over.length ? (one ? `${one} is over its budget` : `${over.length} kinds of spending are over budget`) : (one ? `${one} is close to its budget` : `${near.length} kinds of spending are close to their budget`);
    const text = `${[...over, ...near].slice(0, 3).map((r) => `${r.name} ${inr(r.spent)} of ${inr(r.limit)}`).join(' · ')} in ${ymLabel(curYm())}.`;
    return [{ tone: over.length ? 'bad' : 'warn', icon: 'target', title, text, act: 'budgets', btn: 'See budgets' }];
  },
});
registry.register('commands', {
  id: 'budgets.commands', order: 33,
  provide: () => [{ label: 'Expense budgets', icon: 'target', words: 'budget budgets limit monthly spending expenses overspend over budget electricity cleaner salary maintenance', run: () => actions.budgets() }],
});
