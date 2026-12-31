// views/index.js - registers every screen and feature module (they add their own actions) and exposes what the shell needs.
import today from './today.js';
import seats from './seats.js';
import students from './students.js';
import fees from './fees.js';
import calendar from './calendar.js';
import revenue from './revenue.js';
import './msg.js';
import './rollcall.js';
import './receipt.js';
import './print.js';
import './backup.js';
import './history.js';
import './outlook.js';
import './match.js';
import './lab.js';
import './letterhead.js';
import './feerules.js';
import './charges.js';
import './deposits.js';
import './budgets.js';
import './prefs.js';
import { openSettings } from './settings.js';
import { openOnboarding } from './onboard.js';
import { openPalette } from './palette.js';
import { S } from '../store.js';
import { daysBetween, todayStr } from '../util.js';
import { actions } from '../ui.js';

export const VIEWS = [today, seats, students, fees, calendar, revenue];
export { openPalette, openOnboarding, openSettings };
export const backupDue = () => {
  const st = S.settings; if (st.demo || !S.students.length) return false;
  if (st.lastBackupDate) return daysBetween(st.lastBackupDate, todayStr()) >= st.backupFreqDays;
  return S.students.length >= 5 || !st.startedOn || daysBetween(st.startedOn, todayStr()) >= 2; // never backed up: nudge once there is real data to lose
};
// App-shortcut and link actions are a fixed allow-list, so a crafted link can never trigger anything destructive.
const DEEP = { admit: 'admit', collect: 'collectFee', rollcall: 'rollCall', radar: ['rollCall', { tab: 'radar' }], message: 'msgStudio', find: 'findSeat', close: 'openDayClose' };
export function handleDeepLink({ go }) {
  const q = new URLSearchParams(location.search);
  if (q.get('tab')) go(q.get('tab'));
  if (q.get('seat') && actions.openSeat) actions.openSeat({ seat: q.get('seat') });
  const hit = DEEP[q.get('action')]; if (hit) { const [name, arg] = Array.isArray(hit) ? hit : [hit, {}]; if (actions[name]) actions[name](arg); }
  if (q.has('tab') || q.has('seat') || q.has('action') || q.has('source')) history.replaceState(null, '', location.pathname);
}
