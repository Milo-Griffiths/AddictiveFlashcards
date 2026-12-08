'use strict';
/* Daily goal and study reminders. Loaded after app.js and uses its helpers (cfg, LS, IDB, $, toast…).

   iOS only lets a home-screen web app show a notification when a push arrives from a server, and this app
   is a static GitHub Pages site. So a scheduled GitHub Action in this repo (.github/workflows/reminders.yml)
   sends the push. Turning reminders on here makes a key pair and a push subscription on the phone and wraps
   them, with the chosen times, into a setup code; that code is saved once as the repo secret FLOW_REMINDER.
   The push itself carries no words: the service worker writes them from the snapshot below (remind-text.js). */

Object.assign(cfg, Object.assign({ rGoal: 'all', rAt1: 19, rAt2: -1, rOn: false, rKeys: null }, cfg));
DEMO_IDB.add('remind');

const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4)), (c) => c.charCodeAt(0));
const ghRepo = () => {   // where the app is served from: <owner>.github.io/<repo>/
  const pages = location.hostname.endsWith('.github.io');
  const owner = pages ? location.hostname.split('.')[0] : 'Milo-Griffiths';
  const repo = pages ? location.pathname.split('/')[1] || `${owner}.github.io` : 'AddictiveFlashcards';
  return `https://github.com/${owner}/${repo}`;
};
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
    left: (practice ? practice.saved.deck : deck).length, byDay, studied: studyDays(),
    msPer: n >= 20 ? Math.round(ms / n) : 9000,
    learnBy: activeGoals().map(([t, d]) => [topicName(t), d]),
  };
}
let snapT = 0;
function saveSnap(now) {
  clearTimeout(snapT);
  const go = () => {
    if (cfg.demo) return;
    const s = snapshot(); IDB.set('remind', s);
    // the home-screen icon shows what's left today, once notifications are allowed
    if (cfg.rOn && navigator.setAppBadge && window.Notification && Notification.permission === 'granted') {
      const left = reminderText(s).due;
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

/* ---------- turning reminders on ---------- */
async function vapidKeys() {
  if (cfg.rKeys) return cfg.rKeys;
  const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const jwk = await crypto.subtle.exportKey('jwk', kp.privateKey);
  cfg.rKeys = { pub: b64u(await crypto.subtle.exportKey('raw', kp.publicKey)), priv: jwk.d };
  saveCfg();
  return cfg.rKeys;
}
async function subscribe() {
  const reg = await navigator.serviceWorker.ready;
  const keys = await vapidKeys();
  let sub = await reg.pushManager.getSubscription();
  if (sub && sub.options && sub.options.applicationServerKey && b64u(sub.options.applicationServerKey) !== keys.pub) { await sub.unsubscribe(); sub = null; }
  return sub || reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: unb64u(keys.pub) });
}
const reminderHours = () => [cfg.rAt1, cfg.rAt2].filter((h) => h >= 0).filter((h, i, a) => a.indexOf(h) === i).sort((a, b) => a - b);
async function setupCode() {
  const sub = await subscribe();
  const body = { v: 1, sub: sub.toJSON(), pub: cfg.rKeys.pub, priv: cfg.rKeys.priv,
    tz: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/London', at: reminderHours() };
  return 'flow1.' + b64u(new TextEncoder().encode(JSON.stringify(body)));
}
function pushSupport() {
  const ios = /iPhone|iPad/.test(navigator.userAgent);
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
$('#rGh').href = `${ghRepo()}/settings/secrets/actions/new`;

let codeStale = false;   // times changed since the code was copied
function drawRemind() {
  $('#rGoal').value = cfg.rGoal; $('#rAt1').value = cfg.rAt1; $('#rAt2').value = cfg.rAt2;
  const why = pushSupport(), m = $('#rMsg');
  const on = cfg.rOn && !why && Notification.permission === 'granted';
  $('#rOn').hidden = on || !!why;
  $('#rSetup').hidden = !on;
  $('#rPreview').hidden = !on;
  m.className = why ? 'err' : '';
  m.textContent = why || (on
    ? (codeStale ? 'You changed the times. Copy the code again and replace the FLOW_REMINDER secret on GitHub with it.'
      : `Reminders at ${reminderHours().map(hourName).join(' and ')}, once the setup code is saved on GitHub.`)
    : 'Get a nudge each day with how many cards are due and how your streak is doing.');
}
$('#rGoal').onchange = (e) => { cfg.rGoal = e.target.value; saveCfg(); SFX.pick(); saveSnap(true); };
const timeChanged = () => { saveCfg(); SFX.pick(); if (cfg.rOn) codeStale = true; drawRemind(); };
$('#rAt1').onchange = (e) => { cfg.rAt1 = +e.target.value; timeChanged(); };
$('#rAt2').onchange = (e) => { cfg.rAt2 = +e.target.value; timeChanged(); };

$('#rOn').onclick = async () => {
  const m = $('#rMsg');
  try {
    // must be asked straight from the tap, or iOS ignores it
    const p = await Notification.requestPermission();
    if (p !== 'granted') { m.className = 'err'; m.textContent = 'Flow needs permission to send notifications. You can allow it in the iPhone\'s Settings → Notifications → Flow.'; return; }
    m.className = ''; m.textContent = 'Setting up…';
    await subscribe();
    cfg.rOn = true; saveCfg(); saveSnap(true); haptic(2); SFX.pick(true);
    drawRemind();
  } catch (e) {
    console.warn('reminder setup failed', e);
    m.className = 'err'; m.textContent = `Couldn't set up reminders: ${e.message || e}`;
  }
};
$('#rCopy').onclick = async () => {
  const b = $('#rCopy'), box = $('#rCode');
  const codeP = setupCode();
  try {
    // iOS only lets a tap write to the clipboard if the write starts straight away, so hand it the promise
    if (window.ClipboardItem && navigator.clipboard.write) {
      await navigator.clipboard.write([new ClipboardItem({ 'text/plain': codeP.then((c) => new Blob([c], { type: 'text/plain' })) })]);
    } else await navigator.clipboard.writeText(await codeP);
    codeStale = false; box.hidden = true; drawRemind();
    b.textContent = 'Copied ✓'; haptic(1); SFX.pick(true);
    setTimeout(() => { b.textContent = 'Copy code'; }, 2500);
  } catch (e) {
    // couldn't copy: show the code so it can be selected by hand
    try {
      box.value = await codeP; box.hidden = false; codeStale = false; drawRemind();
      box.select(); $('#rMsg').textContent = 'Select the code below and copy it.';
    } catch (e2) { $('#rMsg').className = 'err'; $('#rMsg').textContent = `Couldn't make the code: ${e2.message || e2}`; }
  }
};
$('#rPreview').onclick = async () => {
  const msg = reminderText(snapshot());
  const reg = await navigator.serviceWorker.ready;
  reg.showNotification(msg.title, { body: msg.body, tag: 'flow-remind', icon: 'icons/card-192.png' }).catch(() => {});
  toast(`${msg.title} · ${msg.body}`);
};
const openSheetBase = openSheet;
// eslint-disable-next-line no-func-assign
openSheet = function (...a) { openSheetBase(...a); drawRemind(); };
if (!$('#sheet').hidden) drawRemind();   // app.js may have opened Settings before this file loaded
