// msg.js - Message Studio: WhatsApp reminders, receipts and nudges in English, Marathi and Hindi, to the student or the
// parent, one tap per person (WhatsApp does not allow silent bulk sending), with a persistent sent-tracker per day.
import { html, inr, ymLabel, ymAdd, curYm, ymRunsLabel, rangeLabel, fmtDate, todayStr, waLink, phoneOk, plural } from '../util.js';
import { S, LANGS } from '../store.js';
import { activeStudents, studentById, feeSummary, feeFor, churnList } from '../engine.js';
import { mutate } from '../store.js';
import { ic, register, inputs, openSheet, sheetHead, copyText, avatar, empty } from '../ui.js';
import { kindInfo, asReceipt } from '../lib/charges.js';

const SAL = { en: (v) => `Namaste ${v.first},`, mr: (v) => `नमस्कार ${v.first},`, hi: (v) => `नमस्ते ${v.first},` };
const SAL_PARENT = { en: (v) => `Namaste ${v.parent}, this is ${v.hall} regarding ${v.name}.`, mr: (v) => `नमस्कार ${v.parent}, ${v.hall} कडून ${v.name} बद्दल.`, hi: (v) => `नमस्ते ${v.parent}, ${v.hall} की ओर से ${v.name} के बारे में।` };
export const TPL = {
  arrears: { icon: 'bell', label: 'Fee pending', en: 'A gentle reminder: the fee of {amount} for {months} is pending. Please pay {payHow}. Thank you!', mr: 'सौम्य आठवण: {months} ची फी {amount} बाकी आहे. कृपया {payHow} भरावी. धन्यवाद!', hi: 'विनम्र याद दिलाना: {months} की फीस {amount} बाकी है। कृपया {payHow} जमा करें। धन्यवाद!' },
  due: { icon: 'clock', label: 'Fee due soon', en: 'The fee of {amount} for {month} is due by the {day}th. Please pay {payHow}. Thank you!', mr: '{month} ची फी {amount} दर महिन्याच्या {day} तारखेपर्यंत भरायची आहे. कृपया {payHow} भरावी. धन्यवाद!', hi: '{month} की फीस {amount} हर महीने की {day} तारीख तक जमा करनी है। कृपया {payHow} जमा करें। धन्यवाद!' },
  receipt: { icon: 'receipt', label: 'Payment receipt', en: 'Receipt {no}: {amount} received for {months} on {date} ({mode}). Seat #{seat}, {time}. Thank you! - {hall}', mr: 'पावती {no}: {months} साठी {amount} मिळाले ({date}, {mode}). जागा #{seat}, वेळ {time}. धन्यवाद! - {hall}', hi: 'रसीद {no}: {months} के लिए {amount} प्राप्त हुए ({date}, {mode})। सीट #{seat}, समय {time}। धन्यवाद! - {hall}' },
  welcome: { icon: 'party-popper', label: 'Welcome', en: 'Welcome to {hall}! Seat #{seat} ({time}) is reserved. Monthly fee {fee}. Wishing you a great start to your preparation!', mr: '{hall} मध्ये स्वागत आहे! जागा #{seat} ({time}) राखीव आहे. मासिक फी {fee}. अभ्यासासाठी खूप शुभेच्छा!', hi: '{hall} में आपका स्वागत है! सीट #{seat} ({time}) आरक्षित है। मासिक फीस {fee}। पढ़ाई के लिए शुभकामनाएँ!' },
  seatChange: { icon: 'shuffle', label: 'Seat changed', en: 'The seat has changed to #{seat} ({time}) from tomorrow. Timings stay the same. Sorry for the inconvenience. - {hall}', mr: 'उद्यापासून जागा बदलून #{seat} ({time}) झाली आहे. वेळ तीच राहील. गैरसोयीबद्दल क्षमस्व. - {hall}', hi: 'कल से सीट बदलकर #{seat} ({time}) हो गई है। समय वही रहेगा। असुविधा के लिए खेद है। - {hall}' },
  ghost: { icon: 'ghost', label: 'We miss you', en: 'We have missed you at {hall}! Hope all is well. Seat #{seat} is waiting for you. If you need to change timings or need any support, just tell us.', mr: '{hall} मध्ये तुमची आठवण येतेय! सगळं ठीक आहे ना? जागा #{seat} तुमची वाट पाहतेय. वेळ बदलायची असेल किंवा काही मदत हवी असेल तर कळवा.', hi: '{hall} में आपकी कमी खल रही है! सब ठीक है ना? सीट #{seat} आपका इंतज़ार कर रही है। समय बदलना हो या कोई मदद चाहिए तो बताइए।' },
  feeNotice: { icon: 'coins', label: 'Fee change', en: 'From {fromMonth}, the monthly fee at {hall} will be {newFee} (it is {oldFee} now). Thank you for studying with us. - {hall}', mr: '{fromMonth} पासून {hall} ची मासिक फी {newFee} होईल (सध्या {oldFee}). आमच्यासोबत अभ्यास केल्याबद्दल धन्यवाद. - {hall}', hi: '{fromMonth} से {hall} की मासिक फीस {newFee} होगी (अभी {oldFee})। हमारे साथ पढ़ाई करने के लिए धन्यवाद। - {hall}' },
  custom: { icon: 'pencil', label: 'Custom', en: 'Dear students, ', mr: 'प्रिय विद्यार्थी, ', hi: 'प्रिय विद्यार्थियों, ' },
};
/** A receipt that came with an advance discount says so next to the amount, in the student's language. */
const DISC = { en: (d) => ` (after a ${d} advance discount)`, mr: (d) => ` (${d} आगाऊ सवलतीनंतर)`, hi: (d) => ` (${d} अग्रिम भुगतान छूट के बाद)` };
/** A receipt for a one-time charge (not a month's fee) has its own words: what it was for, and no months. */
const WHAT = {
  admission: { en: 'the admission fee', mr: 'प्रवेश शुल्क', hi: 'प्रवेश शुल्क' },
  deposit: { en: 'a refundable security deposit', mr: 'परत मिळणारी सुरक्षा ठेव', hi: 'वापस मिलने वाली सुरक्षा जमा राशि' },
  kept: { en: 'a deduction from the security deposit', mr: 'सुरक्षा ठेवीतून कपात', hi: 'सुरक्षा जमा राशि से कटौती' },
};
/** A deposit that was settled: what went back, or (when nothing did) what became of it. {detail} says what was used for fees and what was kept. */
const VOUCHER = {
  refund: {
    en: 'Deposit refund {no}: {amount} handed back on {date} ({mode}). {detail} Thank you! - {hall}',
    mr: 'ठेव परतावा {no}: {amount} परत दिले ({date}, {mode}). {detail} धन्यवाद! - {hall}',
    hi: 'जमा राशि वापसी {no}: {amount} लौटाए गए ({date}, {mode}). {detail} धन्यवाद! - {hall}',
  },
  settled: {
    en: 'Deposit settlement {no}: your deposit of {held} was settled on {date}. {detail} Thank you! - {hall}',
    mr: 'ठेव समायोजन {no}: तुमची {held} ची ठेव {date} रोजी समायोजित केली. {detail} धन्यवाद! - {hall}',
    hi: 'जमा राशि समायोजन {no}: आपकी {held} की जमा राशि {date} को समायोजित की गई। {detail} धन्यवाद! - {hall}',
  },
};
const DETAIL = {
  en: { held: (h) => `Deposit held: ${h}.`, applied: (a) => `${a} used for unpaid fees.`, kept: (k, w) => `${k} kept${w ? ` (${w})` : ''}.` },
  mr: { held: (h) => `ठेव: ${h}.`, applied: (a) => `${a} थकीत फीसाठी वापरले.`, kept: (k, w) => `${k} ठेवून घेतले${w ? ` (${w})` : ''}.` },
  hi: { held: (h) => `जमा राशि: ${h}।`, applied: (a) => `${a} बकाया फीस के लिए उपयोग किए।`, kept: (k, w) => `${k} रखे गए${w ? ` (${w})` : ''}।` },
};
const refundDetail = (p, lang) => { const D = DETAIL[lang], c = p.calc || {}; return [D.held(inr(p.held)), c.applied > 0 ? D.applied(inr(c.applied)) : '', c.kept > 0 ? D.kept(inr(c.kept), c.why) : ''].filter(Boolean).join(' '); };
const KIND_RECEIPT = {
  en: 'Receipt {no}: {amount} received as {what} on {date} ({mode}). Thank you! - {hall}',
  mr: 'पावती {no}: {what} म्हणून {amount} मिळाले ({date}, {mode}). धन्यवाद! - {hall}',
  hi: 'रसीद {no}: {what} के रूप में {amount} प्राप्त ({date}, {mode}). धन्यवाद! - {hall}',
};
const PAY = { en: ['by UPI ({upi}) or cash at the desk', 'at the desk'], mr: ['UPI ({upi}) किंवा रोख रक्कम काउंटरवर', 'काउंटरवर'], hi: ['UPI ({upi}) या नकद काउंटर पर', 'काउंटर पर'] };

/** The payment a receipt message is about: the one named, or the newest that is not void. */
const payOf = (s, pid) => (pid ? s.payments.find((x) => x.id === pid) || asReceipt((Array.isArray(s.deposits) ? s.deposits : []).find((x) => x && x.id === pid)) || undefined : s.payments.find((x) => !x.voided));
/** The wording of a template for this student: a receipt for the admission fee or a deposit reads differently from a receipt for a month's fee, and a refund has its own. */
export function templateFor(tpl, s, lang, pid = null) {
  const p = tpl === 'receipt' ? payOf(s, pid) : null, info = p ? kindInfo(p) : null;
  return info && info.refund ? VOUCHER[p.kind][lang] : info ? KIND_RECEIPT[lang] : TPL[tpl][lang];
}
export function vars(s, tpl, lang, ctx = {}) {
  const f = feeSummary(s), sl = s.slots, pay = (S.settings.upiId ? PAY[lang][0] : PAY[lang][1]).replace('{upi}', S.settings.upiId);
  const p = payOf(s, ctx.pid), kind = tpl === 'receipt' && p && kindInfo(p) ? p.kind : '';
  const up = (s.feePlan || []).filter((x) => x.from >= curYm()).slice(-1)[0]; // the latest fee change from this month on, for the fee-change notice
  return { newFee: inr(up ? up.fee : f.fee), oldFee: inr(up ? feeFor(s, ymAdd(up.from, -1)) : f.fee), fromMonth: ymLabel(up ? up.from : curYm()), first: s.name.split(' ')[0], name: s.name, parent: (s.parentName || '').split(' ')[0] || { en: 'Sir/Madam', mr: 'सर/मॅडम', hi: 'महोदय/महोदया' }[lang], hall: S.settings.hallName, seat: sl.map((x) => x.seat).join(', '), time: sl.map((x) => rangeLabel(x.start, x.end)).join(', '),
    fee: inr(f.fee), amount: tpl === 'receipt' && p ? inr(p.amount) + (p.discount > 0 ? DISC[lang](inr(p.discount)) : '') : tpl === 'due' ? inr(f.dueAmt || f.arrearsAmt || f.fee) : inr(f.arrearsAmt || f.fee), months: kind ? kindInfo(p).label : tpl === 'receipt' && p ? ymRunsLabel(p.months) : ymRunsLabel(f.arrearMonths), what: kind && WHAT[kind] ? WHAT[kind][lang] : '', held: p && p.held ? inr(p.held) : '', detail: kind && kindInfo(p).refund ? refundDetail(p, lang) : '', month: f.dueSoon[0] ? ymLabel(f.dueSoon[0].ym) : ymLabel(f.curMonth ? f.curMonth.ym : todayStr().slice(0, 7)),
    day: S.settings.feeDueDay, payHow: pay, upi: S.settings.upiId, no: p ? p.receiptNo : '', date: p ? fmtDate(p.date) : '', mode: p ? p.mode : '' };
}
const fill = (t, v) => t.replace(/\{(\w+)\}/g, (m, k) => (k in v ? v[k] : m));
export function buildMessage(tpl, s, { lang = 'own', to = 'student', text = null, pid = null } = {}) {
  const L = lang === 'own' ? (s.lang || 'en') : lang, v = vars(s, tpl, L, { pid }), body = text !== null && lang !== 'own' ? text : templateFor(tpl, s, L, pid);
  const greet = tpl === 'custom' && text !== null ? '' : (to === 'parent' && s.parentPhone ? SAL_PARENT[L](v) : SAL[L](v)) + ' ';
  return (greet + fill(body, v)).trim();
}

let st = { tpl: 'arrears', lang: 'own', to: 'student', aud: '@arrears', ids: [], text: null, pid: null, q: '' };
const tokens = { '@arrears': 'Pending fees', '@due': 'Due soon', '@ghosts': 'Ghost seats', '@all': 'Everyone' };
function recipients() {
  const act = activeStudents();
  if (st.aud === '@arrears') return act.filter((s) => feeSummary(s).status === 'ARREARS');
  if (st.aud === '@due') return act.filter((s) => feeSummary(s).status === 'DUE');
  if (st.aud === '@ghosts') return churnList().filter((x) => x.a.risk !== 'NONE').map((x) => x.s);
  if (st.aud === '@all') return act;
  return st.ids.map((id) => studentById(id)).filter(Boolean);
}
const qKey = () => `${st.tpl}:${todayStr()}`;
const sentMap = () => (S.queues[qKey()] || { sent: {} }).sent;
const target = (s) => (st.to === 'parent' && s.parentPhone ? s.parentPhone : s.phone);
const text = (s) => buildMessage(st.tpl, s, { lang: st.lang, to: st.to, text: st.text, pid: st.pid });

function render() {
  const list = recipients(), sent = sentMap(), todo = list.filter((s) => !sent[s.id] && phoneOk(target(s))), first = list[0];
  const single = st.aud === 'picked' && st.ids.length === 1;
  return html`${sheetHead('Message studio', 'WhatsApp reminders in the right language')}
    <div class="no-scrollbar -mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">${Object.entries(TPL).map(([k, t]) => html`<button class="fchip ${st.tpl === k ? 'on' : ''}" data-act="msgTpl" data-tpl="${k}">${ic(t.icon, 13)}${t.label}</button>`)}</div>
    <div class="mt-3 grid grid-cols-2 gap-3"><div><div class="lbl">Language</div><select class="field field-sm" data-change="msgLang">${[['own', "Student's own"], ...Object.entries(LANGS)].map(([k, l]) => html`<option value="${k}" ${st.lang === k ? 'selected' : ''}>${l}</option>`)}</select></div>
      <div><div class="lbl">Send to</div><div class="seg w-full">${[['student', 'Student'], ['parent', 'Parent']].map(([k, l]) => html`<button class="flex-1 ${st.to === k ? 'on' : ''}" data-act="msgTo" data-to="${k}">${l}</button>`)}</div></div></div>
    ${single ? '' : html`<div class="lbl mt-3">Audience</div><div class="flex flex-wrap gap-1.5">${st.ids.length > 1 ? html`<button class="fchip ${st.aud === 'picked' ? 'on' : ''}" data-act="msgAud" data-aud="picked">Selected ${st.ids.length}</button>` : ''}${Object.entries(tokens).map(([k, l]) => html`<button class="fchip ${st.aud === k ? 'on' : ''}" data-act="msgAud" data-aud="${k}">${l}</button>`)}</div>`}
    <div class="lbl mt-3">Preview ${first ? html`<span class="normal-case text-faint">for ${first.name}</span>` : ''}</div>
    ${first ? html`<div id="msgPreview" class="rounded-2xl rounded-tl-sm border border-ok-bd bg-ok-bg p-3 text-[13px] leading-relaxed text-ink whitespace-pre-wrap">${text(first)}</div>` : html`<div class="muted rounded-xl border border-dashed border-line p-3">No one to message in this group right now.</div>`}
    ${st.lang !== 'own' ? html`<details class="mt-2" ${st.tpl === 'custom' ? 'open' : ''}><summary class="cursor-pointer text-xs font-semibold text-acc-fg">Edit wording</summary><textarea class="field mt-2 text-[13px]" rows="4" data-input="msgText" aria-label="Message template">${st.text !== null ? st.text : first ? templateFor(st.tpl, first, st.lang, st.pid) : TPL[st.tpl][st.lang]}</textarea><div class="muted mt-1">Use {first} {name} {amount} {months} {seat} {time} {hall}. Each person gets their own details.</div></details>` : ''}
    <div class="mt-4 flex items-center gap-2"><div class="text-[13px] font-bold">${plural(list.length, 'recipient')}</div><span class="muted">${Object.keys(sent).filter((id) => list.some((s) => s.id === id)).length} sent today</span>
      ${todo.length ? html`<button class="btn btn-wa btn-sm ml-auto" data-act="msgNext">${ic('send', 14)}Send next (${todo.length} left)</button>` : ''}${first ? html`<button class="btn btn-s btn-sm ${todo.length ? '' : 'ml-auto'}" data-act="msgCopy">${ic('copy', 14)}Copy</button>` : ''}</div>
    <div class="mt-2 max-h-[40dvh] space-y-1 overflow-y-auto">${list.length ? list.map((s) => { const ok = phoneOk(target(s)), done = !!sent[s.id]; return html`<div class="row flex items-center gap-3 py-2">${avatar(s.name, 34)}<div class="min-w-0 flex-1"><div class="pii truncate text-[13px] font-bold">${s.name}</div><div class="muted">${ok ? (st.to === 'parent' && s.parentPhone ? `Parent ${s.parentPhone}` : s.phone) : 'No valid number'}</div></div>
      ${done ? html`<span class="chip chip-ok">${ic('check', 11)}Sent</span>` : ''}<button class="btn ${done ? 'btn-s' : 'btn-wa'} btn-sm" data-act="msgSend" data-id="${s.id}" ${ok ? '' : 'disabled'}>${ic('message-circle', 14)}${done ? 'Again' : 'WhatsApp'}</button></div>`; }) : empty('users', 'Nobody to message', 'Pick another audience above.')}</div>`;
}
function markSent(id) { mutate((d) => { const q = (d.queues[qKey()] ||= { tpl: st.tpl, date: todayStr(), sent: {} }); q.sent[id] = new Date().toISOString(); const keys = Object.keys(d.queues).sort(); while (keys.length > 40) delete d.queues[keys.shift()]; }, { log: false }); }
function send(id) {
  const s = studentById(id); if (!s || !phoneOk(target(s))) return;
  window.open(waLink(target(s), text(s)), '_blank', 'noopener'); markSent(id);
}
const open = () => openSheet(render, { live: true, size: 'wide', push: true });
register({
  msgStudio: (d) => {
    const ids = (d.ids || '').split(',').filter(Boolean), tok = ids.find((x) => x.startsWith('@'));
    st = { tpl: d.tpl && TPL[d.tpl] ? d.tpl : 'arrears', lang: 'own', to: 'student', aud: tok || (ids.length ? 'picked' : '@arrears'), ids: tok ? [] : ids, text: null, pid: d.pid || null };
    const s0 = !d.tpl && ids.length && !tok ? studentById(ids[0]) : null;
    if (s0) { const f = feeSummary(s0); st.tpl = f.status === 'ARREARS' ? 'arrears' : f.status === 'DUE' ? 'due' : 'custom'; }
    open();
  },
  msgTpl: (d) => { st.tpl = d.tpl; st.text = null; open(); },
  msgTo: (d) => { st.to = d.to; open(); },
  msgAud: (d) => { st.aud = d.aud; open(); },
  msgSend: (d) => send(d.id),
  msgNext: () => { const s = recipients().find((x) => !sentMap()[x.id] && phoneOk(target(x))); if (s) send(s.id); },
  msgCopy: () => { const f = recipients()[0]; if (f) copyText(text(f), 'Message copied. Paste it into a WhatsApp broadcast list.'); },
});
inputs.msgLang = (el) => { st.lang = el.value; st.text = null; open(); };
inputs.msgText = (el) => { st.text = el.value; const f = recipients()[0], p = document.getElementById('msgPreview'); if (f && p) p.textContent = text(f); };
