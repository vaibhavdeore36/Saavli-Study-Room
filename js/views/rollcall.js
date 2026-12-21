// rollcall.js - one-tap attendance plus the Ghost Seat Radar: students who pay for a seat but stopped coming.
import { html, inr, todayStr, addDays, fmtDay, fmtLong, rangeLabel, plural, dow, phone10 } from '../util.js';
import { S, mutate } from '../store.js';
import { activeStudents, churnList, liveNow, feeSummary } from '../engine.js';
import { markPresent, markManyPresent, finishRollCall } from '../ops.js';
import { ic, register, inputs, openSheet, sheetHead, avatar, toast, empty } from '../ui.js';
import { progress } from '../parts.js';

let rc = { tab: 'call', date: todayStr(), q: '' };
const log = () => S.attendance[rc.date] || {};
const presentIds = () => Object.keys(log()).filter((k) => k !== '_done');
const kind = (s, hour) => { if (rc.date !== todayStr()) return 'past'; const sl = s.slots; if (sl.some((x) => hour >= x.start && hour < x.end)) return 'now'; if (sl.some((x) => x.start > hour)) return 'later'; return 'done'; };
const ORDER = { now: 0, later: 1, past: 1, done: 2 };

function callTab() {
  const hour = liveNow().hour, t = rc.q.toLowerCase(), l = log(), isToday = rc.date === todayStr();
  const all = activeStudents(), list = all.filter((s) => !t || `${s.name} ${s.slots.map((x) => `#${x.seat}`).join(' ')}`.toLowerCase().includes(t))
    .sort((a, b) => ORDER[kind(a, hour)] - ORDER[kind(b, hour)] || Math.min(...a.slots.map((x) => x.start)) - Math.min(...b.slots.map((x) => x.start)) || a.name.localeCompare(b.name));
  const here = presentIds().length, inSession = all.filter((s) => kind(s, hour) === 'now' && !l[s.id]);
  return html`<div class="flex items-center gap-3"><div class="min-w-0 flex-1"><div class="text-[13px] font-bold">${here} present · ${all.length - here} not marked</div><div class="mt-1.5">${progress(here, all.length, 'bg-ok')}</div></div>
      ${l._done ? html`<span class="chip chip-ok">${ic('check', 11)}Finished</span>` : ''}</div>
    <div class="mt-3 flex flex-wrap items-center gap-2"><input type="date" class="field field-sm !w-auto" value="${rc.date}" max="${todayStr()}" min="${addDays(todayStr(), -14)}" data-change="rcDate" aria-label="Roll call date">
      ${isToday && inSession.length ? html`<button class="btn btn-s btn-sm" data-act="rcAllNow">${ic('check-check', 14)}Mark ${inSession.length} in session</button>` : ''}
      ${l._done ? html`<button class="btn btn-g btn-sm" data-act="rcReopen">Reopen</button>` : html`<button class="btn btn-p btn-sm ml-auto" data-act="rcFinish">${ic('flag', 14)}Finish roll call</button>`}</div>
    <div class="relative mt-3">${ic('search', 15, 'pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-faint')}<input class="field field-sm !pl-9" type="search" placeholder="Find by name or seat" value="${rc.q}" data-input="rcSearch" aria-label="Find student"></div>
    <div id="rcList" class="mt-2 max-h-[48dvh] overflow-y-auto">${rows(list, hour)}</div>`;
}
function rows(list, hour) {
  const l = log();
  return list.length ? list.map((s) => { const k = kind(s, hour), at = l[s.id]; return html`<div class="flex items-center gap-3 rounded-xl px-1.5 py-2 ${at ? 'bg-ok-bg/50' : ''}">${avatar(s.name, 36)}
    <div class="min-w-0 flex-1"><div class="pii truncate text-[13px] font-bold">${s.name}</div><div class="muted truncate">${s.slots.map((x) => `#${x.seat} ${rangeLabel(x.start, x.end)}`).join(' · ')}${k === 'now' ? ' · in session' : k === 'later' ? ' · later' : ''}</div></div>
    <button class="btn ${at ? 'btn-ok' : 'btn-s'} btn-sm min-w-[84px]" data-act="rcMark" data-id="${s.id}" aria-pressed="${String(!!at)}">${at ? html`${ic('check', 14)}${at}` : 'Present'}</button></div>`; }) : empty('users', 'No match');
}
function radarTab() {
  const risky = churnList().filter((x) => x.a.risk !== 'NONE'), high = risky.filter((x) => x.a.risk === 'HIGH'), atRisk = high.reduce((a, x) => a + feeSummary(x.s).fee, 0);
  const days = Array.from({ length: 14 }, (_, i) => addDays(todayStr(), i - 13)), cap = Math.max(1, activeStudents().length);
  return html`<div class="card-tint p-3.5"><div class="text-[13px] font-bold">${high.length ? `${plural(high.length, 'ghost seat')} · ${inr(atRisk)}/month at risk` : 'No ghost seats right now'}</div>
    <p class="muted mt-1">A ghost seat is paid for but unused. Students who stop coming for ${S.settings.churnDays}+ days often leave within weeks, and a kind message now saves many of them.</p>
    ${high.length ? html`<button class="btn btn-wa btn-sm mt-3" data-act="msgStudio" data-tpl="ghost" data-ids="@ghosts">${ic('message-circle', 14)}Nudge all ${high.length}</button>` : ''}</div>
    <div class="mt-3 space-y-1">${risky.length ? risky.map(({ s, a }) => html`<div class="row flex items-center gap-3 py-2">${avatar(s.name, 38)}<button class="min-w-0 flex-1 text-left" data-act="openStudent" data-id="${s.id}"><div class="flex items-center gap-2"><span class="pii truncate text-[13px] font-bold">${s.name}</span><span class="chip ${a.risk === 'HIGH' ? 'chip-bad' : 'chip-warn'}">${a.risk === 'HIGH' ? 'Ghost' : 'Irregular'}</span></div>
      <div class="muted">${a.last ? `Last seen ${fmtDay(a.last)}` : 'Never seen'}${a.streak ? ` · missed ${a.streak} days` : ''} · ${Math.round((a.rate || 0) * 100)}% attendance</div></button>
      <button class="btn btn-wa btn-sm !px-2.5" data-act="msgStudio" data-tpl="ghost" data-ids="${s.id}" aria-label="Nudge ${s.name}">${ic('message-circle', 15)}</button><a class="btn btn-s btn-sm !px-2.5" href="tel:${phone10(s.phone)}" aria-label="Call ${s.name}">${ic('phone', 15)}</a></div>`) : empty('smile', 'Everyone is showing up', 'Run the roll call daily and this radar will spot the quiet drop-offs for you.')}</div>
    <div class="lbl mt-5">Hall footfall · last 14 days</div><div class="flex h-24 items-end gap-1" role="img" aria-label="Daily attendance for the last 14 days">${days.map((d) => { const n = Object.keys(S.attendance[d] || {}).filter((k) => k !== '_done').length; return html`<div class="flex flex-1 flex-col items-center gap-1"><div class="w-full rounded-t ${n ? 'bg-acc' : 'bg-line'}" style="height:${n ? Math.max(6, (n / cap) * 80) : 4}px" title="${fmtDay(d)}: ${n}"></div><span class="text-[9px] text-faint">${'SMTWTFS'[dow(d)]}</span></div>`; })}</div>`;
}
function render() {
  return html`${sheetHead('Roll call', rc.date === todayStr() ? `Today · ${fmtLong(rc.date)}` : fmtLong(rc.date))}
    <div class="seg mb-3 w-full">${[['call', 'Roll call'], ['radar', 'Ghost radar']].map(([k, l]) => html`<button class="flex-1 ${rc.tab === k ? 'on' : ''}" data-act="rcTab" data-tab="${k}">${l}</button>`)}</div>${rc.tab === 'radar' ? radarTab() : callTab()}`;
}
const open = () => openSheet(render, { live: true, size: 'wide' });
register({
  rollCall: (d) => { rc = { tab: d.tab === 'radar' ? 'radar' : 'call', date: todayStr(), q: '' }; open(); },
  rcTab: (d) => { rc.tab = d.tab; open(); },
  rcMark: (d) => markPresent(rc.date, d.id, !log()[d.id]),
  rcAllNow: () => { const hour = liveNow().hour; markManyPresent(rc.date, activeStudents().filter((s) => kind(s, hour) === 'now').map((s) => s.id)); toast('Marked everyone in session as present'); },
  rcFinish: () => { finishRollCall(rc.date); toast(`Roll call finished: ${presentIds().length} present`); },
  rcReopen: () => mutate(() => { delete (S.attendance[rc.date] || {})._done; }, { reason: 'attendance' }),
});
inputs.rcDate = (el) => { if (el.value) { rc.date = el.value; open(); } };
inputs.rcSearch = (el) => { rc.q = el.value.trim(); const t = rc.q.toLowerCase(), h = liveNow().hour, l = document.getElementById('rcList'); if (l) l.innerHTML = String(rows(activeStudents().filter((s) => !t || `${s.name} ${s.slots.map((x) => `#${x.seat}`).join(' ')}`.toLowerCase().includes(t)).sort((a, b) => ORDER[kind(a, h)] - ORDER[kind(b, h)] || a.name.localeCompare(b.name)), h)); };
