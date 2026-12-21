// palette.js - Ctrl/Cmd+K (or the search button): jump to a screen, run an action, or find a student by name, phone, parent or seat.
// It lives in its own overlay, so it also works on top of an open sheet.
import { S, canUndo, canRedo, undoLabel, redoLabel } from '../store.js';
import { html, $, digits } from '../util.js';
import { actions, register, inputs, ic, avatar, feeChip, toast, doUndo, doRedo } from '../ui.js';
import { go } from '../nav.js';
import { slotsText } from '../parts.js';
import { cfg } from '../engine.js';
import { registry } from '../core/registry.js';

const SCREENS = [['today', 'Today', 'sun'], ['seats', 'Seats', 'armchair'], ['students', 'Students', 'users'], ['fees', 'Fees', 'indian-rupee'], ['calendar', 'Calendar', 'calendar-days'], ['revenue', 'Revenue', 'chart-column']];
const call = (name, d = {}) => () => (actions[name] ? actions[name](d) : toast('That is not available yet', { type: 'warn' }));
const commands = () => [
  ['Admit a student', 'user-plus', 'new add join register', call('admit')], ['Collect a fee', 'indian-rupee', 'payment receive money cash upi', call('collectFee')],
  ['Take roll call', 'clipboard-check', 'attendance present', call('rollCall')], ['Ghost radar', 'ghost', 'absent missing dropout churn', call('rollCall', { tab: 'radar' })],
  ['Message studio', 'message-circle', 'whatsapp remind send', call('msgStudio')], ['Find a free seat', 'search', 'available vacancy', call('findSeat')],
  ['Repack seats', 'shuffle', 'optimise optimize consolidate free up', call('repack')], ["Close today's cash", 'calculator', 'day close reconcile', call('openDayClose')],
  ["Print this month's report", 'printer', 'pdf export', call('printReport')], ['Print seat QR stickers', 'qr-code', 'labels print', call('stickersAll')],
  ['Back up now', 'download', 'save export', call('backupDownload')], ['Open history', 'history', 'audit log changes who changed ledger verify tamper seal receipt check', call('openHistory')], ['Open Settings', 'settings', 'preferences hall upi rate card', call('settings')],
  ['Switch light or dark', 'moon', 'theme', call('toggleTheme')], ['Toggle privacy mode', 'eye-off', 'blur hide', call('togglePrivacy')],
  ...(S.settings.lock ? [['Lock the app', 'lock', 'pin', call('lockApp')]] : []),
  ...(canUndo() ? [[`Undo: ${undoLabel()}`, 'undo-2', 'revert back undo last change', () => doUndo()]] : []),
  ...(canRedo() ? [[`Redo: ${redoLabel()}`, 'redo-2', 'redo again restore', () => doRedo()]] : []),
  ...registry.collect('commands').map((c) => [c.label, c.icon, c.words || '', c.run]), // feature modules add their own (core/registry.js)
];

const box = (icon) => html`<span class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-card2 text-mute">${ic(icon, 17)}</span>`;
function studentHits(q, seatNo) {
  const t = q.toLowerCase().split(/\s+/).filter(Boolean), d = digits(q), out = [];
  for (const s of S.students) {
    const hay = `${s.name} ${s.parentName || ''} ${s.exam || ''}`.toLowerCase();
    const nameHit = t.every((x) => hay.includes(x)), phoneHit = d.length >= 3 && (digits(s.phone).includes(d) || digits(s.parentPhone).includes(d)), seatHit = !!seatNo && s.slots.some((x) => x.seat === seatNo);
    if (!(nameHit || phoneHit || seatHit)) continue;
    out.push({ s, rank: (s.status === 'ACTIVE' ? 0 : 2) + (s.name.toLowerCase().startsWith(t[0]) ? 0 : 1) });
  }
  return out.sort((a, b) => a.rank - b.rank || a.s.name.localeCompare(b.s.name)).slice(0, 7).map((x) => x.s);
}
function build(q) {
  const t = q.toLowerCase().split(/\s+/).filter(Boolean), has = (label, words = '') => { const h = `${label} ${words}`.toLowerCase(); return t.every((x) => h.includes(x)); };
  const seatNo = Number((q.trim().match(/^(?:#|seat\s*)?(\d{1,3})$/i) || [])[1]) || 0, groups = [];
  if (q) {
    const st = studentHits(q, seatNo);
    if (st.length) groups.push(['Students', st.map((s) => ({ lead: avatar(s.name, 36), label: html`<span class="pii">${s.name}</span>`, sub: html`${s.exam} · ${slotsText(s)}`, right: s.status === 'ACTIVE' ? feeChip(s) : html`<span class="chip chip-mute">Left</span>`, run: call('openStudent', { id: s.id }) }))]);
    if (seatNo >= 1 && seatNo <= cfg().seats) {
      const who = S.students.filter((s) => s.status === 'ACTIVE' && s.slots.some((x) => x.seat === seatNo)).map((s) => s.name);
      groups.push(['Seats', [{ lead: box('armchair'), label: `Seat ${seatNo}`, sub: who.length ? who.join(', ') : 'Free all day', run: call('openSeat', { seat: seatNo }) }]]);
    }
  }
  const go_ = SCREENS.filter(([, l]) => has(l, 'go open')).map(([id, l, icon]) => ({ lead: box(icon), label: `Go to ${l}`, run: () => go(id) }));
  const cm = commands().filter(([l, , w]) => has(l, w)).map(([l, icon, , run]) => ({ lead: box(icon), label: l, run }));
  if (cm.length) groups.push(['Actions', cm]); if (go_.length) groups.push(['Go to', go_]);
  return groups;
}

let q = '', sel = 0, flat = [], lastFocus = null;
function paintList() {
  const groups = build(q); flat = groups.flatMap(([, rows]) => rows); let i = -1;
  if (sel >= flat.length) sel = Math.max(0, flat.length - 1);
  $('#palList').innerHTML = String(flat.length ? html`${groups.map(([title, rows]) => html`<div class="px-2.5 pb-1 pt-2 text-[10px] font-bold uppercase tracking-wider text-faint">${title}</div>${rows.map((r) => { i++; return html`<button class="flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left ${i === sel ? 'bg-acc-bg' : 'hover:bg-card2'}" data-act="palRun" data-i="${i}" role="option" id="pal-${i}" aria-selected="${String(i === sel)}">${r.lead}<span class="min-w-0 flex-1"><span class="block truncate text-sm font-semibold">${r.label}</span>${r.sub ? html`<span class="block truncate text-[11px] text-mute">${r.sub}</span>` : ''}</span>${r.right || ''}</button>`; })}`)}`
    : html`<div class="px-4 py-8 text-center text-sm text-mute">Nothing matches "${q}". Try a name, a phone number or a seat like #12.</div>`);
  const el = document.getElementById(`pal-${sel}`); if (el) el.scrollIntoView({ block: 'nearest' });
}
export function closePalette() {
  const r = $('#paletteRoot'); if (!r.firstChild) return; r.innerHTML = '';
  if (lastFocus && document.contains(lastFocus)) lastFocus.focus({ preventScroll: true }); lastFocus = null;
}
function run(i) { const r = flat[i]; if (!r) return; closePalette(); setTimeout(r.run, 0); }
export function openPalette() {
  q = ''; sel = 0; lastFocus = document.activeElement;
  $('#paletteRoot').innerHTML = String(html`<div class="fixed inset-0 z-[80] flex items-start justify-center bg-black/45 p-3 pt-[9vh]" data-act="palBackdrop">
    <div class="w-full max-w-lg overflow-hidden rounded-2xl border border-line bg-card shadow-2xl" role="dialog" aria-modal="true" aria-label="Search and commands">
      <div class="flex items-center gap-2 border-b border-line px-3.5">${ic('search', 18, 'text-faint')}<input id="palInput" class="h-12 min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-faint" placeholder="Search students, seats or actions" data-input="palQuery" autocomplete="off" spellcheck="false" role="combobox" aria-expanded="true" aria-controls="palList"><span class="kbd">Esc</span></div>
      <div id="palList" class="max-h-[56vh] overflow-y-auto p-1.5" role="listbox"></div>
      <div class="hidden border-t border-line px-3.5 py-1.5 text-[11px] text-faint sm:block">Up and down to move · Enter to open · Esc to close</div></div></div>`);
  paintList(); const inp = $('#palInput'); inp.focus();
  inp.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); sel = Math.min(flat.length - 1, sel + 1); paintList(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); sel = Math.max(0, sel - 1); paintList(); }
    else if (e.key === 'Enter') { e.preventDefault(); run(sel); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closePalette(); }
    else if (e.key === 'Tab') e.preventDefault();
  });
}
inputs.palQuery = (el) => { q = el.value.trim(); sel = 0; paintList(); };
register({ palRun: (d) => run(Number(d.i)), palBackdrop: (d, el, ev) => { if (ev.target === el) closePalette(); }, palClose: closePalette });
