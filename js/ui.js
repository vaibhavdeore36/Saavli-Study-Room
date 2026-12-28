// ui.js - shared UI toolkit: icons, delegated events, sheets, dialogs, toasts, theme and small components.
import { html, raw, esc, $, initials, hourOptions, plural } from './util.js';
import { ICONS } from './icons.js';
import { S, undo, redo, canUndo, canRedo, undoHandle } from './store.js';
import { feeSummary, cfg } from './engine.js';

export const ic = (name, size = 18, cls = '') => raw(`<svg class="shrink-0 ${esc(cls)}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`);

/* ---------- delegated events: data-act / data-form / data-input / data-change ---------- */
export const actions = {}, forms = {}, inputs = {};
export const register = (o) => Object.assign(actions, o);
const overlays = []; // closers for Escape handling, topmost last

export function initEvents() {
  document.addEventListener('click', (ev) => {
    const el = ev.target.closest('[data-act]'); if (!el || el.disabled) return;
    const fn = actions[el.dataset.act]; if (!fn) { console.warn('No action:', el.dataset.act); return; }
    if (el.tagName === 'A') ev.preventDefault();
    fn(el.dataset, el, ev);
  });
  document.addEventListener('submit', (ev) => { const f = ev.target.closest('form[data-form]'); if (!f) return; ev.preventDefault(); const fn = forms[f.dataset.form]; if (fn) fn(f, ev); });
  document.addEventListener('input', (ev) => { const el = ev.target.closest('[data-input]'); if (el && inputs[el.dataset.input]) inputs[el.dataset.input](el, ev); });
  document.addEventListener('change', (ev) => { const el = ev.target.closest('[data-change]'); if (el && inputs[el.dataset.change]) inputs[el.dataset.change](el, ev); });
  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape' && overlays.length) { ev.preventDefault(); overlays[overlays.length - 1](); }
    if (ev.key === 'Tab') trapFocus(ev);
  });
  addEventListener('popstate', () => {
    if (suppressPop > 0) { suppressPop--; return; }
    if (cur) { cur.histPushed = false; hideSheet(); }
  });
}
function trapFocus(ev) {
  const box = $('#dialogRoot .sheet') || $('#sheetRoot .sheet'); if (!box) return;
  const f = [...box.querySelectorAll('a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])')].filter((e) => e.offsetParent !== null);
  if (!f.length) return;
  const first = f[0], last = f[f.length - 1];
  if (ev.shiftKey && (document.activeElement === first || document.activeElement === box)) { ev.preventDefault(); last.focus(); }
  else if (!ev.shiftKey && document.activeElement === last) { ev.preventDefault(); first.focus(); }
}

/* ---------- Sheets (bottom sheet on phones, centred dialog on desktop) ---------- */
let cur = null, suppressPop = 0;
const sheetEl = () => $('#sheetRoot .sheet');
function paintSheet(fresh) {
  const root = $('#sheetRoot'), body = typeof cur.render === 'function' ? cur.render() : cur.render;
  let sh = sheetEl();
  if (!sh) {
    root.innerHTML = String(html`<div class="sheet-wrap" data-act="sheetBackdrop"><div class="sheet ${cur.size}" role="dialog" aria-modal="true" tabindex="-1"></div></div>`);
    sh = sheetEl();
  }
  const top = sh.scrollTop; sh.className = `sheet ${cur.size}`;
  sh.innerHTML = String(html`<div class="grab"></div>${body}`);
  // the dialog is named by its title (sheetHead), or by a plain fallback
  if (sh.querySelector('#sheetTitle')) { sh.setAttribute('aria-labelledby', 'sheetTitle'); sh.removeAttribute('aria-label'); } else { sh.setAttribute('aria-label', 'Details'); sh.removeAttribute('aria-labelledby'); }
  if (!fresh) sh.scrollTop = top;
  if (fresh) { const af = sh.querySelector('[autofocus]'); (af || sh).focus({ preventScroll: true }); }
}
/** openSheet(renderFnOrHtml, {size:'wide'|'xl', live:true, onClose}). Calling it while a sheet is open swaps the content. */
export function openSheet(render, opts = {}) {
  const was = cur;
  // drawing the same sheet again (a re-render) is not a new step back: it keeps the sheet it came from
  cur = { render, live: !!opts.live, size: opts.size || '', onClose: opts.onClose || null, prev: opts.push && was ? (was.render === render ? was.prev : { render: was.render, live: was.live, size: was.size, prev: was.prev }) : null, histPushed: was ? was.histPushed : false, lastFocus: was ? was.lastFocus : document.activeElement };
  paintSheet(!was);
  if (!was) { overlays.push(closeSheet); document.body.style.overflow = 'hidden'; }
  if (!cur.histPushed) { history.pushState({ sheet: 1 }, ''); cur.histPushed = true; }
}
export const sheetOpen = () => !!cur;
/** Re-render a `live` sheet after data changed (keeps scroll position, skips forms so typing is never lost). */
export function refreshSheet() { if (cur && cur.live && !$('#dialogRoot .sheet')) paintSheet(false); }
function hideSheet() {
  if (!cur) return; const c = cur; cur = null;
  $('#sheetRoot').innerHTML = ''; document.body.style.overflow = '';
  const i = overlays.indexOf(closeSheet); if (i >= 0) overlays.splice(i, 1);
  if (c.lastFocus && c.lastFocus.focus) try { c.lastFocus.focus({ preventScroll: true }); } catch { /* element gone */ }
  if (c.onClose) c.onClose();
}
export function closeSheet() {
  if (!cur) return;
  const pushed = cur.histPushed; hideSheet();
  if (pushed) { suppressPop++; history.back(); }
}
actions.closeSheet = () => closeSheet();
/** Step back to the sheet that opened this one (opened with {push:true}). */
actions.sheetBack = () => { if (!cur || !cur.prev) return closeSheet(); const p = cur.prev; Object.assign(cur, { render: p.render, live: p.live, size: p.size, prev: p.prev }); paintSheet(false); const sh = sheetEl(); if (sh) sh.scrollTop = 0; };
actions.sheetBackdrop = (d, el, ev) => { if (ev.target === el) closeSheet(); };

/* ---------- Dialogs: confirm / prompt (sit above sheets) ---------- */
let dlgRes = null;
export function dialog({ title, text = '', ok = 'Confirm', cancel = 'Cancel', danger = false, input = null }) {
  return new Promise((resolve) => {
    dlgRes = resolve;
    // the role sits on the backdrop: a form may not take the alertdialog role (axe: aria-allowed-role), and focus lands inside it either way
    $('#dialogRoot').innerHTML = String(html`<div class="sheet-wrap !z-[70] !items-center" role="alertdialog" aria-modal="true" aria-label="${title}" data-act="dlgBackdrop">
      <form class="sheet !max-w-sm !rounded-2xl" tabindex="-1" data-form="dlg">
        <div class="text-base font-extrabold">${title}</div>
        ${text ? html`<p class="mt-1.5 text-sm text-mute">${text}</p>` : ''}
        ${input ? html`<label class="lbl mt-3">${input.label || ''}</label><input name="v" class="field" autofocus value="${input.value || ''}" placeholder="${input.placeholder || ''}" type="${input.type || 'text'}" ${input.required ? raw('required') : ''}>` : ''}
        <div class="mt-4 flex gap-2"><button type="button" class="btn btn-s flex-1" data-act="dlgCancel">${cancel}</button><button type="submit" class="btn flex-1 ${danger ? 'btn-bad' : 'btn-p'}">${ok}</button></div>
      </form></div>`);
    overlays.push(closeDialogCancel);
    const f = $('#dialogRoot form'); (f.querySelector('input') || f).focus();
  });
}
function endDialog(val) {
  $('#dialogRoot').innerHTML = ''; const i = overlays.indexOf(closeDialogCancel); if (i >= 0) overlays.splice(i, 1);
  const r = dlgRes; dlgRes = null; if (r) r(val);
}
const closeDialogCancel = () => endDialog(null);
actions.dlgCancel = () => endDialog(null);
actions.dlgBackdrop = (d, el, ev) => { if (ev.target === el) endDialog(null); };
forms.dlg = (f) => endDialog({ value: (f.elements.v ? f.elements.v.value.trim() : '') });
export const confirmBox = async (o) => !!(await dialog(o));
export const promptBox = async (o) => { const r = await dialog({ ...o, input: o.input || { label: '' } }); return r ? r.value : null; };

/* ---------- Toasts ---------- */
let toastT = null, toastFn = null;
export function toast(msg, { type = 'ok', action = null, ms } = {}) {
  const root = $('#toastRoot'); toastFn = action ? action.fn : null;
  const tone = type === 'bad' ? 'bg-bad-bg text-bad-fg border-bad-bd' : type === 'warn' ? 'bg-warn-bg text-warn-fg border-warn-bd' : type === 'info' ? 'bg-card text-ink border-line' : 'bg-ok-bg text-ok-fg border-ok-bd';
  root.innerHTML = String(html`<div role="status" class="pointer-events-auto mx-auto flex max-w-md items-center gap-2 rounded-2xl border px-3.5 py-2.5 text-[13px] font-semibold shadow-lg animate-pop ${tone}">
    ${ic(type === 'bad' ? 'circle-x' : type === 'warn' ? 'triangle-alert' : type === 'info' ? 'info' : 'circle-check', 16)}<span class="min-w-0 flex-1">${msg}</span>
    ${action ? html`<button class="rounded-lg bg-ink px-2.5 py-1 text-xs font-bold text-bg" data-act="toastAct">${action.label}</button>` : ''}</div>`);
  clearTimeout(toastT); toastT = setTimeout(() => { root.innerHTML = ''; }, ms || (action ? 6500 : 3200));
}
actions.toastAct = () => { const f = toastFn; toastFn = null; $('#toastRoot').innerHTML = ''; if (f) f(); };
/** Undo from a toast or the palette and say what happened. A handle pins the undo to the change a toast announced. */
export function doUndo(handle) {
  const r = undo(handle);
  if (r.ok) toast(`Undone: ${r.label}`, { type: 'info', action: canRedo() ? { label: 'Redo', fn: doRedo } : null });
  else if (r.reason === 'conflict') toast(`Can't undo "${r.label}": it was changed afterwards`, { type: 'warn', ms: 5000 });
  else toast('Nothing to undo', { type: 'info' });
}
export function doRedo() {
  const r = redo();
  if (r.ok) toast(`Redone: ${r.label}`, { type: 'info', action: canUndo() ? { label: 'Undo', fn: () => doUndo() } : null });
  else if (r.reason === 'conflict') toast(`Can't redo "${r.label}": things changed since`, { type: 'warn', ms: 5000 });
  else toast('Nothing to redo', { type: 'info' });
}
/** Success toast with an Undo button for the change that was just made. */
export const toastUndo = (msg) => { const h = undoHandle(); toast(msg, { action: h ? { label: 'Undo', fn: () => doUndo(h) } : null }); };

/* ---------- Theme / privacy ---------- */
export function applyTheme() {
  const mode = S.settings.theme, dark = mode === 'dark' || (mode === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  const h = document.documentElement; h.classList.toggle('dark', dark); h.classList.toggle('privacy', !!S.settings.privacy);
  const m = $('meta[name=theme-color]'); if (m) m.setAttribute('content', dark ? '#3e2414' : '#80401a');
  try { localStorage.setItem('saavli.theme', mode); localStorage.setItem('saavli.privacy', S.settings.privacy ? '1' : '0'); } catch { /* storage blocked */ }
}
let renderer = () => {};
export const setRenderer = (f) => { renderer = f; };
/** Ask the shell to repaint the current screen (views call this after changing local UI state). */
export const rerender = () => renderer();
try { matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme); } catch { /* old browser */ }

/* ---------- Small components ---------- */
export const hue = (s) => [...String(s)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 360, 7);
export const avatar = (name, size = 36) => html`<span class="inline-flex shrink-0 select-none items-center justify-center rounded-full font-bold text-white" style="width:${size}px;height:${size}px;font-size:${Math.round(size * 0.38)}px;background:hsl(${hue(name)} 42% 31%)">${initials(name)}</span>`;
export const seatPill = (n, cls = '') => html`<span class="inline-flex min-w-[28px] items-center justify-center rounded-lg bg-ink px-1.5 py-0.5 text-[11px] font-extrabold text-bg ${cls}">#${n}</span>`;

export function feeChip(s) {
  const f = feeSummary(s);
  if (f.status === 'ARREARS') return html`<span class="chip chip-bad">${ic('triangle-alert', 11)}${plural(f.arrears.length, 'mo')} pending</span>`;
  if (f.status === 'DUE') return html`<span class="chip chip-warn">${ic('clock', 11)}Due by ${S.settings.feeDueDay}th</span>`;
  if (f.status === 'ADVANCE') return html`<span class="chip chip-info">${ic('piggy-bank', 11)}+${plural(f.advance, 'mo')} advance</span>`;
  return html`<span class="chip chip-ok">${ic('check', 11)}Paid</span>`;
}

export const empty = (icon, title, text = '', cta = '') => html`<div class="flex flex-col items-center px-6 py-10 text-center"><div class="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-card2 text-faint">${ic(icon, 26)}</div><div class="text-sm font-bold">${title}</div>${text ? html`<p class="muted mt-1 max-w-xs">${text}</p>` : ''}${cta ? html`<div class="mt-4">${cta}</div>` : ''}</div>`;
export const sheetHead = (title, sub = '', right = '', titleCls = '') => html`<div class="mb-4 flex items-start gap-2">${cur && cur.prev ? html`<button class="btn btn-g btn-sm -ml-2 !px-2" data-act="sheetBack" aria-label="Back">${ic('arrow-left', 18)}</button>` : ''}<div class="min-w-0 flex-1"><h2 id="sheetTitle" class="h-title truncate ${titleCls}">${title}</h2>${sub ? html`<div class="muted mt-0.5">${sub}</div>` : ''}</div>${right}<button class="btn btn-g btn-sm !px-2" data-act="closeSheet" aria-label="Close">${ic('x', 18)}</button></div>`;
let fieldSeq = 0;
/** A labelled control. The label is tied to the first input, select or textarea in `control`, so screen readers announce it. */
export const field = (label, control, hint = '', cls = '') => {
  const markup = Array.isArray(control) ? control.map(String).join('') : String(control);
  let forId = '';
  const body = markup.replace(/<(input|select|textarea)\b([^>]*)>/i, (m, tag, attrs) => {
    const own = attrs.match(/\sid="([^"]+)"/); if (own) { forId = own[1]; return m; }
    forId = `fld-${++fieldSeq}`; return `<${tag} id="${forId}"${attrs}>`;
  });
  return html`<div class="${cls}"><label class="lbl" ${raw(forId ? `for="${forId}"` : '')}>${label}</label>${raw(body)}${hint ? html`<div class="mt-1 text-[11px] text-faint">${hint}</div>` : ''}</div>`;
};
export const options = (list, selected) => list.map((o) => { const [v, l] = Array.isArray(o) ? o : [o, o]; return html`<option value="${v}" ${String(v) === String(selected) ? 'selected' : ''}>${l}</option>`; });
export const hourSelect = (name, isEnd, selected, extra = '') => { const { open, close } = cfg(); return html`<select name="${name}" class="field field-sm" ${raw(/aria-label=/.test(extra) ? '' : `aria-label="${isEnd ? 'To time' : 'From time'}"`)} ${raw(extra)}>${hourOptions(open, close, isEnd, selected).map((o) => html`<option value="${o.v}" ${o.sel ? 'selected' : ''}>${o.label}</option>`)}</select>`; };
export const seatSelect = (name, selected, extra = '') => html`<select name="${name}" class="field field-sm" ${raw(/aria-label=/.test(extra) ? '' : 'aria-label="Seat"')} ${raw(extra)}>${Array.from({ length: cfg().seats }, (_, i) => html`<option value="${i + 1}" ${i + 1 === Number(selected) ? 'selected' : ''}>Seat ${i + 1}</option>`)}</select>`;
export const kv = (k, v) => html`<div class="flex items-baseline justify-between gap-3 py-1.5 text-[13px]"><span class="text-mute">${k}</span><span class="text-right font-semibold">${v}</span></div>`;

export async function copyText(text, okMsg = 'Copied to clipboard') {
  try { await navigator.clipboard.writeText(text); }
  catch { const t = document.createElement('textarea'); t.value = text; t.style.position = 'fixed'; t.style.opacity = '0'; document.body.appendChild(t); t.select(); try { document.execCommand('copy'); } catch { /* ignore */ } t.remove(); }
  toast(okMsg);
}
export const readForm = (f) => Object.fromEntries(new FormData(f).entries());
export const openUrl = (u) => window.open(u, '_blank', 'noopener');
