'use strict';
/* Daily goal and study reminders. Loaded after app.js and uses its helpers (cfg, LS, IDB, $, toast…).

   iOS only lets a home-screen web app show a notification when a push arrives from a server, and this app
   is a static GitHub Pages site. So a small free reminder server (worker/, on Cloudflare) sends the pushes.
   Turning reminders on signs this phone up there with its reminder times and time zone; nothing else is
   needed, so it works the same on anyone's phone. The phone tells the server when today's goal is done,
   so it skips that day's reminders. The push itself carries no words or card data: the service worker
   writes them from the snapshot below (remind-text.js). */

// The reminder server's address, from deploying worker/ (see the README). Empty: reminders aren't available.
const REMIND_SERVER = 'https://addictiveflashcards.milogriffiths-747.workers.dev';

Object.assign(cfg, Object.assign({ rGoal: 'all', rAt1: 19, rAt2: -1, rOn: false }, cfg));
delete cfg.rKeys;   // from the first version, which signed pushes on the phone
DEMO_IDB.add('remind');

const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4)), (c) => c.charCodeAt(0));
const hourName = (h) => (h === 0 ? 'midnight' : h === 12 ? 'noon' : h < 12 ? `${h} am` : `${h - 12} pm`);

/* ---------- snapshot for the service worker ---------- */
function studyDays() {
  const sd = (LS.get('statsData', null) || {}).days || {};
  const set = new Set([...Object.keys(appTime).filter((k) => appTime[k][1] > 0), ...Object.keys(sd).filter((k) => sd[k] && sd[k][0] > 0)]);
  return [...set].sort().slice(-120);
}
function doneToday() {
  const k = ankiDay(), sd = (LS.get('statsData', null) || {}).days || {};
  return Math.max((appTime[k] || [0, 0])[1], (sd[k] || [0])[0] || 0);
}
function snapshot() {
  const today = ankiDay(), byDay = {};
  for (const c of ahead) if (c.day > today && !c.repeat) byDay[c.day] = (byDay[c.day] || 0) + 1;
  const recent = Object.keys(appTime).sort().slice(-14).map((k) => appTime[k]);
  const ms = recent.reduce((t, d) => t + d[0], 0), n = recent.reduce((t, d) => t + d[1], 0);
  return {
    day: today, at: Date.now(), goal: cfg.rGoal, done: doneToday(),
    left: (practice ? practice.saved.deck : deck).filter((c) => !c.flip).length, byDay, studied: studyDays(),
    msPer: n >= 20 ? Math.round(ms / n) : 9000,
    learnBy: activeGoals().map(([t, d]) => [topicName(t), d]),
  };
}
let snapT = 0;
function saveSnap(now) {
  clearTimeout(snapT);
  const go = () => {
    if (cfg.demo) return;
    const s = snapshot(), msg = reminderText(s); IDB.set('remind', s);
    reportProgress(s.day, msg.met);
    // the home-screen icon shows what's left today, once notifications are allowed
    if (cfg.rOn && navigator.setAppBadge && window.Notification && Notification.permission === 'granted') {
      const left = msg.due;
      (left ? navigator.setAppBadge(left) : navigator.clearAppBadge()).catch(() => {});
    }
  };
  if (now) go(); else snapT = setTimeout(go, 2000);
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') saveSnap(true); });
setInterval(() => { if (document.visibilityState === 'visible') saveSnap(); }, 120000);
setTimeout(() => saveSnap(), 4000);

/* ---------- daily goal ---------- */
// called by answer() after every review (not practice)
// eslint-disable-next-line no-unused-vars
function remindTick() {
  saveSnap();
  const goal = +cfg.rGoal || 0, today = ankiDay();
  if (!goal || cfg.demo || LS.get('goalHit', '') === today || doneToday() < goal) return;
  LS.set('goalHit', today);
  setTimeout(() => { toast(`Daily goal reached: ${goal} cards`); celebrate(2); SFX.streak(15); haptic(2); }, 900);
}

/* ---------- the reminder server ---------- */
const server = (path, body) => fetch(REMIND_SERVER.replace(/\/$/, '') + path, body === undefined ? {} : {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), keepalive: true,
}).then(async (r) => { const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || `server answered ${r.status}`); return j; });
const signedUp = () => cfg.rOn && cfg.rServer === REMIND_SERVER;

async function subscribe() {
  const reg = await navigator.serviceWorker.ready;
  const { key } = await server('/key');
  let sub = await reg.pushManager.getSubscription();
  // a subscription made for another key (an older version, or another server) can't receive this server's pushes
  if (sub && sub.options && sub.options.applicationServerKey && b64u(sub.options.applicationServerKey) !== key) { await sub.unsubscribe(); sub = null; }
  return sub || reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: unb64u(key) });
}
const reminderHours = () => [cfg.rAt1, cfg.rAt2].filter((h) => h >= 0).filter((h, i, a) => a.indexOf(h) === i).sort((a, b) => a - b);
async function signUp() {
  const sub = await subscribe(), s = snapshot();
  await server('/sub', { sub: sub.toJSON(), tz: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/London', at: reminderHours(), day: s.day, met: reminderText(s).met });
  cfg.rDue = false; cfg.rOn = true; cfg.rServer = REMIND_SERVER; cfg.rSent = s.day + ':' + reminderText(s).met; saveCfg();
  return sub;
}
// With no connection, a change to the reminders is kept (cfg.rDue) and goes to the server when there is one.
const offlineErr = (e) => !navigator.onLine || e instanceof TypeError || (e && e.name === 'NetworkError');   // fetch failed before any answer
function signUpLater() {
  cfg.rDue = true; saveCfg();
  drawRemind(signedUp() ? 'Saved. The new times start once this phone is online.' : 'Saved. Reminders start once this phone is online.');
}
let rBusy = false;
async function remindRetry() {
  if (!cfg.rDue || rBusy || cfg.demo || !navigator.onLine || pushSupport() || Notification.permission !== 'granted') return;
  rBusy = true;
  try { await signUp(); if (!$('#sheet').hidden) drawRemind(); } catch (e) { console.warn('reminders still waiting', e); } finally { rBusy = false; }
}
addEventListener('online', () => setTimeout(remindRetry, 1500));
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') remindRetry(); });
setTimeout(remindRetry, 5000);
async function currentSub() { const reg = await navigator.serviceWorker.ready; return reg.pushManager.getSubscription(); }
// only when it changes: a new day, or the goal reached
function reportProgress(day, met) {
  const k = day + ':' + met;
  if (!signedUp() || cfg.rSent === k) return;
  currentSub().then((sub) => sub && server('/progress', { sub: { endpoint: sub.endpoint }, day, met }))
    .then(() => { cfg.rSent = k; saveCfg(); }).catch(() => {});
}
function pushSupport() {
  const ios = /iPhone|iPad/.test(navigator.userAgent);
  if (!REMIND_SERVER) return "Reminders aren't set up for this copy of Flow yet.";
  if (ios && !navigator.standalone) return 'Reminders only work in the Home Screen app. In Safari, tap Share, then Add to Home Screen, and open Flow from there.';
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !window.Notification) {
    return ios ? 'This iPhone can\'t get web app notifications. It needs iOS 16.4 or later.' : 'This browser can\'t get push notifications.';
  }
  if (Notification.permission === 'denied') return ios ? 'Notifications are turned off for Flow. Turn them on in the iPhone\'s Settings → Notifications → Flow.' : 'Notifications are blocked for this site in the browser\'s settings.';
  return '';
}

/* ---------- settings ---------- */
const GOALS = [['all', "Finish today's cards"], ['20', '20 cards'], ['30', '30 cards'], ['50', '50 cards'], ['75', '75 cards'], ['100', '100 cards'], ['150', '150 cards'], ['200', '200 cards']];
$('#rGoal').innerHTML = GOALS.map(([v, t]) => `<option value="${v}">${t}</option>`).join('');
const HOURS = Array.from({ length: 18 }, (_, i) => i + 6);  // 6 am to 11 pm
$('#rAt1').innerHTML = HOURS.map((h) => `<option value="${h}">${hourName(h)}</option>`).join('');
$('#rAt2').innerHTML = '<option value="-1">No second one</option>' + HOURS.map((h) => `<option value="${h}">${hourName(h)}</option>`).join('');

function drawRemind(note, cls) {
  $('#rGoal').value = cfg.rGoal; $('#rAt1').value = cfg.rAt1; $('#rAt2').value = cfg.rAt2;
  const why = pushSupport(), m = $('#rMsg');
  const on = signedUp() && !why && Notification.permission === 'granted';
  $('#rOn').hidden = on || !!why;
  $('#rOn').textContent = cfg.rOn && !on && !why ? 'Turn reminders back on' : 'Turn on reminders';
  $('#rOnRow').hidden = !on;
  m.className = note ? cls || '' : why ? 'err' : '';
  m.textContent = note || why || (on
    ? `Reminders at ${reminderHours().map(hourName).join(' and ')}, skipped once today's goal is done.`
    : cfg.rDue ? 'Saved. Reminders start once this phone is online.'
    : cfg.rOn ? 'Reminders have moved to a new server. Tap below to keep getting them.'
    : 'Get a nudge each day with how many cards are due and how your streak is doing.');
  if (typeof sumUI === 'function' && !$('#sheet').hidden) sumUI();
}
// the line under "Daily goal and reminders" in Settings
function remindSum() {
  const g = (GOALS.find(([v]) => v === String(cfg.rGoal)) || GOALS[0])[1];
  const on = signedUp() && !pushSupport() && Notification.permission === 'granted';
  return `${g === "Finish today's cards" ? "Finish today's cards" : `Goal ${g}`} · ${on ? `reminder at ${reminderHours().map(hourName).join(' and ')}` : 'no reminders'}`;
}
$('#rGoal').onchange = (e) => { cfg.rGoal = e.target.value; saveCfg(); SFX.pick(); saveSnap(true); };
async function timeChanged() {
  saveCfg(); SFX.pick(); drawRemind();
  if (!signedUp()) return;
  try { await signUp(); drawRemind(); } catch (e) { if (offlineErr(e)) return signUpLater(); drawRemind(`Couldn't update the reminder times: ${e.message || e}`, 'err'); }
}
$('#rAt1').onchange = (e) => { cfg.rAt1 = +e.target.value; timeChanged(); };
$('#rAt2').onchange = (e) => { cfg.rAt2 = +e.target.value; timeChanged(); };

$('#rOn').onclick = async () => {
  try {
    // must be asked straight from the tap, or iOS ignores it
    const p = await Notification.requestPermission();
    if (p !== 'granted') return drawRemind('Flow needs permission to send notifications. You can allow it in the iPhone\'s Settings → Notifications → Flow.', 'err');
    drawRemind('Setting up…');
    await signUp();
    saveSnap(true); haptic(2); SFX.pick(true);
    drawRemind();
  } catch (e) {
    if (offlineErr(e)) return signUpLater();
    console.warn('reminder setup failed', e);
    drawRemind(`Couldn't set up reminders: ${e.message || e}`, 'err');
  }
};
$('#rOff').onclick = async () => {
  try {
    const sub = await currentSub();
    if (sub) { await server('/unsub', { sub: { endpoint: sub.endpoint } }).catch(() => {}); await sub.unsubscribe(); }
  } catch {}
  cfg.rDue = false; cfg.rOn = false; cfg.rServer = ''; saveCfg(); SFX.pick(false);
  if (navigator.clearAppBadge) navigator.clearAppBadge().catch(() => {});
  drawRemind('Reminders are off.');
};
$('#rTest').onclick = async () => {
  const b = $('#rTest');
  b.disabled = true; drawRemind('Sending a test…');
  try {
    let sub = await currentSub();
    if (!sub) sub = await signUp();
    saveSnap(true);
    const r = await server('/test', { sub: { endpoint: sub.endpoint } });
    drawRemind(r.ok ? 'Sent. It should arrive in a few seconds.' : r.status ? `The push service said no (${r.status}). Try turning reminders off and on.` : "The server couldn't reach the push service. Try again in a minute.", r.ok ? 'ok' : 'err');
  } catch (e) { drawRemind(`Couldn't send a test: ${e.message || e}`, 'err'); }
  b.disabled = false;
};
const openSheetBase = openSheet;
// eslint-disable-next-line no-func-assign
openSheet = function (...a) { openSheetBase(...a); drawRemind(); };
if (!$('#sheet').hidden) drawRemind();   // app.js may have opened Settings before this file loaded
