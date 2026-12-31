'use strict';
/* The sync box at the top of Settings: what the sync is doing, what went wrong and what to do about it, a
   connection check that finds which step fails, and a log to copy. The cards-left pill opens it on its own
   (data-mode="sync"), already syncing. app.js keeps `syncErr` (the last failure) and `syncedAt`. */
const SyncUI = (() => {
  const box = $('#sySync'), T = $('#syTitle'), X = $('#syTxt'), go = $('#syGo'), chk = $('#syChk'), list = $('#syList');
  const WAIT = 3000, STUCK = 10000;   // ms unanswered before saying so, and before offering to start again
  const secs = (ms) => `${Math.round(ms / 1000)} s`;
  const local = (u) => /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])/i.test(u);
  const plural = (n, w) => `${n.toLocaleString('en-GB')} ${w}${n === 1 ? '' : 's'}`;

  const LOST = ['network', 'timeout', 'http'];   // failures that mean Anki wasn't there, so it's worth looking for it again

  // what a failure means, in words: [what happened, what to do]. `why` is what diagnose() found out afterwards.
  function explain(e) {
    const u = cfg.url || '', msg = (e && e.message) || '', kind = e && e.kind;
    if (navigator.onLine === false) return ['This phone has no internet connection.', 'Turn on Wi-Fi or mobile data, then try again.'];
    if (location.protocol === 'https:' && /^http:/i.test(u) && !local(u)) return ["The address starts with http, which phones block here.", 'Use the https:// address from Tailscale Serve.'];
    if (local(u) && MOBILE) return ['The address says localhost, which means this phone, not your computer.', 'Use your Tailscale https://….ts.net address.'];
    if (kind === 'stopped') return ['Stopped.', 'Tap Sync now to go again. It carries on from where it got to.'];
    if (LOST.includes(kind) && e.why) {
      if (e.why === 'silent') return [`Your computer isn't answering.`, "It's probably asleep. Wake it and open Anki."];
      if (e.why === 'no') return local(u) ? ["Anki isn't open.", 'Open Anki.'] : [`Couldn't find your computer.`, /\.ts\.net/i.test(u) ? `Turn on Tailscale on this phone and on your computer, and check it's awake.` : "Check that it's on and that the address is right."];
      if (kind === 'timeout') return ['Anki stopped answering.', `Look at Anki on your computer and close any message it has open.`];
      if (kind === 'network') return [`Your computer is on, but Anki isn't answering.`, 'Open Anki on it.'];
    }
    if (kind === 'timeout') return ['Anki stopped answering.', `Wake your computer and open Anki.`];
    if (kind === 'http') return ["Something answered at that address, but it wasn't Anki.", 'Open Anki on your computer and check the address is right.'];
    if (/api key/i.test(msg)) return ['Anki wants a password.', "Enter AnkiConnect's API key in Settings, Card source."];
    if (msg === 'unsupported') return ['This AnkiConnect is too old to keep the whole deck here.', 'In Anki: Tools, Add-ons, Check for Updates. Then restart Anki.'];
    if (kind === 'storage' || /quota|indexed|database|transaction/i.test(msg)) return ["This phone couldn't save the cards.", 'Close the app completely and open it again. If that fails, free up some space on the phone.'];
    if (kind === 'anki') return [`Anki reported a problem: ${msg}`, 'Try again. If it keeps happening, copy the details below.'];
    if (kind && kind !== 'network') return [msg || 'Something went wrong.', 'Try again. If it keeps happening, copy the details below.'];
    if (!kind) return [`Something went wrong in the app: ${msg || 'unknown error'}`, 'Try again. If it keeps happening, copy the details below.'];
    return [`Couldn't reach your computer.`, "Check that it's awake with Anki open."];
  }
  // the slow request being waited for, once it's worth mentioning
  const waitText = () => { const w = Net.waiting(); return w > STUCK ? `No answer for ${secs(w)}. Wake your computer and open Anki.` : w > WAIT ? `Waiting for Anki on your computer · ${secs(w)}` : ''; };

  // what's waiting, in words: "3 answers and 1 edit"
  function kinds() {
    const k = mirrorKinds || {}, parts = [[queue.length + (k.answers || 0), 'answer'], [k.edits || 0, 'edit'], [k.notes || 0, 'added or deleted card'], [tagQueue.length + (k.tags || 0), 'tag change'], [ExStore.count(), 'explanation']].filter((x) => x[0]).map(([n, w]) => (w === 'added or deleted card' && n > 1 ? `${n} added or deleted cards` : plural(n, w)));
    return parts.length > 1 ? parts.slice(0, -1).join(', ') + ' and ' + parts[parts.length - 1] : parts[0] || '';
  }

  const usable = () => !onPhone() && !cfg.demo && !!cfg.url;
  function draw() {
    box.hidden = !usable();
    if (box.hidden || $('#sheet').hidden) return;
    const busy = syncing, stuck = busy && Math.max(Net.waiting(), Net.idle()) > STUCK;
    box.dataset.state = busy ? 'busy' : syncErr ? 'err' : 'ok';
    const waiting = queue.length + tagQueue.length + mirrorWaiting + ExStore.count();
    const mine = waiting ? ` ${kinds()} saved here, still to go to Anki.` : '';
    let a, b;
    if (busy) {
      a = 'Syncing with Anki';
      b = waitText() || (stuck ? `No progress for a while. Wake your computer and open Anki.` : '')
        || (Load.on && Load.label ? Load.label + (Load.count ? ` · ${Load.count}` : '') : 'Sending your answers');
    } else if (syncErr) {
      const [what, fix] = explain(syncErr); a = "Couldn't sync"; b = `${what} ${fix}${LOST.includes(syncErr.kind) ? ' Syncing carries on by itself once Anki answers.' : ''}${mine}`;
    } else if (syncedAt) { 
      const k = mirrorKinds || {}, stuck = (k.edits || 0) + (k.notes || 0);
      a = waiting ? 'Not everything is in Anki yet' : 'Up to date with Anki';
      b = `Last synced ${ago(syncedAt)}.${mine}${stuck && syncedAt > Date.now() - 60000 ? ` If a card is open for editing in Anki on your computer, close it and sync again.` : ''}`
        + (k.steps ? ` ${plural(k.steps, 'card')} you're still learning: your answers are in Anki, and ${k.steps === 1 ? 'its next date follows' : 'their next dates follow'} once you finish ${k.steps === 1 ? 'it' : 'them'} here.` : '');
    }
    else { a = 'Not synced yet'; b = 'Tap Sync now to bring your cards here.'; }
    if (T.textContent !== a) T.textContent = a;
    if (X.textContent !== b) X.textContent = b;
    $('#syLd').hidden = !(busy && Load.on);
    label(go, busy ? (stuck ? 'Start again' : 'Syncing…') : syncErr ? 'Try again' : 'Sync now');
    go.disabled = busy && !stuck;
    chk.disabled = checking;
  }
  // (a button can hold the iPhone's haptic switch, so change only its words)
  function label(b, t) { const n = b.firstChild; if (n && n.nodeType === 3) { if (n.data !== t) n.data = t; } else b.prepend(t); }

  async function start() {
    if (syncing) {   // stuck: give up on what's being waited for, then go again
      Net.stop();
      for (let i = 0; syncing && i < 40; i++) await new Promise((r) => setTimeout(r, 100));
    }
    list.hidden = true; Load.asked = true;
    await sync(true, true);
    draw();
  }
  go.onclick = () => { haptic(1); start(); };

  // After a sync that found no Anki: is the computer silent (asleep), nowhere to be found, or on with Anki shut?
  async function diagnose(e) {
    if (!usable() || !e || !LOST.includes(e.kind) || navigator.onLine === false) return;
    const k = await knock(4000);
    if (syncErr !== e || syncing) return;
    e.why = k; Net.note(`looked for the computer: ${k === 'yes' ? 'it answers' : k === 'silent' ? 'silent' : 'not found'}`);
    if (!cur && !practice) showDone();
    draw();
  }
  // While you're looking at a failed sync, keep looking for Anki, and sync as soon as it answers. (Asked outside Net,
  // so the log isn't filled with it.)
  let looking = false, lookAt = 0;
  async function look() {
    const e = syncErr, seen = $('#sheet').hidden ? !$('#doneFail').hidden && !$('#done').hidden : $('#sheet').dataset.mode === 'sync';
    if (looking || checking || syncing || !seen || !e || !LOST.includes(e.kind) || !usable() || document.visibilityState !== 'visible' || Date.now() < lookAt) return;
    looking = true;
    const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), 5000);
    let there = false;
    try {
      const r = await fetch(cfg.url.replace(/\/+$/, ''), { method: 'POST', body: JSON.stringify({ action: 'version', version: 6, ...(cfg.key ? { key: cfg.key } : {}) }), signal: ctl.signal });
      const j = await r.json(); there = !!j && typeof j === 'object' && 'result' in j;
    } catch {} finally { clearTimeout(tm); looking = false; }
    lookAt = Date.now() + (there ? 30000 : 5000);   // (if it answers but the sync still fails, don't go round and round)
    if (there && syncErr === e && !syncing && !checking) { Net.note('Anki is back'); sync(true, true); }
  }

  /* ---------- the connection check ---------- */
  let checking = false;
  const row = (state, text, fix) => { const li = document.createElement('li'); li.className = state; const s = document.createElement('span'); s.textContent = text; li.append(s); if (fix) { const p = document.createElement('small'); p.textContent = fix; li.append(p); } return li; };
  // Does anything at all answer at the address? The browser won't say what it said, only that it did.
  async function knock(ms) {
    const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), ms), t = Date.now();
    try { await fetch(cfg.url, { mode: 'no-cors', cache: 'no-store', signal: ctl.signal }); return 'yes'; }
    catch { return Date.now() - t >= ms - 50 ? 'silent' : 'no'; } finally { clearTimeout(tm); }
  }
  const direct = (action, params = {}, ms = 8000) => Net.post(cfg.url.replace(/\/+$/, ''), { action, version: 6, params, ...(cfg.key ? { key: cfg.key } : {}) }, ms)
    .then((j) => { if (j && j.error) throw Net.fail('anki', String(j.error)); if (!j || !('result' in j)) throw Net.fail('http', 'not AnkiConnect'); return j.result; });
  async function check() {
    if (checking) return;
    checking = true; list.hidden = false; list.replaceChildren(); draw();
    let now = null;
    const step = (t) => { now = row('doing', t); list.append(now); };
    const ok = (t) => { now.replaceWith(row('ok', t)); };
    const bad = (t, fix) => { now.replaceWith(row('bad', t, fix)); Net.note('check: ' + t); return false; };
    const run = async () => {
      const u = cfg.url;
      step('This phone is online');
      if (navigator.onLine === false) return bad('This phone is offline', 'Turn on Wi-Fi or mobile data.');
      ok('This phone is online');
      step('Checking the address');
      let bits; try { bits = new URL(u); } catch { return bad("The address isn't a web address", 'It should look like https://my-mac.tail1234.ts.net'); }
      if ((location.protocol === 'https:' && bits.protocol === 'http:' && !local(u)) || (local(u) && MOBILE)) { const [a, b] = explain({ kind: 'network' }); return bad(a, b); }
      ok('The address looks right');
      step('Finding your computer');
      const k = await knock(10000);
      if (k === 'silent') return bad('Nothing answered in 10 s', 'The computer is asleep, or Anki is busy or has a message open. Wake it, bring Anki to the front, and check again.');
      if (k === 'no') return bad("Couldn't find your computer", 'Open Tailscale on this phone and on the computer and make sure both are connected. Then check the address.');
      ok('Your computer answers');
      step('Talking to Anki');
      const times = [];
      try { for (let i = 0; i < 3; i++) { const t = Date.now(); await direct('version', {}, 12000); times.push(Date.now() - t); } } catch (e) {
        if (/api key/i.test(e.message)) return bad(cfg.key ? 'Anki says the password is wrong' : 'Anki wants a password', "Enter AnkiConnect's API key in Settings, Card source.");
        if (e.kind === 'timeout') return bad('Anki stopped answering', 'Bring Anki to the front on your computer and close any message it has open.');
        if (e.kind === 'anki') return bad('Anki said: ' + e.message, 'Copy the details below.');
        // Anki shut, or open but not letting this site in: only this one question is answered to any site (it asks on the computer)
        try {
          const p = await direct('requestPermission', {}, 25000);
          if (p && p.permission === 'granted') { ok('Anki lets this app in'); return run2([1]); }
          return bad("Anki isn't letting this app in", 'Check again and press Yes on the computer, or add this site to webCorsOriginList in AnkiConnect’s config.');
        } catch (e2) {
          return e2.kind === 'timeout' ? bad('Anki is asking about this app', 'Press Yes in the message on your computer, then check again.')
            : bad("Your computer is on, but Anki isn't answering", 'Open Anki. If it is open, restart it and check AnkiConnect is installed (Tools, Add-ons).');
        }
      }
      return run2(times);
    };
    const run2 = async (times) => {
      const mid = times.sort((a, b) => a - b)[times.length >> 1];
      if (mid > 1500) { now.isConnected && now.replaceWith(row('warn', `Anki answers, but slowly (${(mid / 1000).toFixed(1)} s)`, 'On a Mac, Anki can be put to sleep in the background. Update AnkiConnect (Tools, Add-ons, Check for Updates) and restart Anki, or keep its window in front.')); }
      else if (now.isConnected) ok(`Anki answers in ${mid} ms`);
      step('Reading your cards');
      try {
        const n = (await direct('findCards', { query: scopeQ() || 'deck:*' }, 20000)).length;
        if (!n) return bad('No cards in the deck you picked', 'Choose another one in Settings, Decks and topics.');
        ok(`${plural(n, 'card')} in your deck`);
      } catch (e) { const [a, b] = explain(e); return bad(a, b); }
      step('Saving on this phone');
      try { await Net.within(IDB.set('check', Date.now()), 8000); if (cfg.mirror) await Net.within(Mirror.store.open(), 8000); }
      catch { return bad("This phone's storage isn't answering", 'Close the app completely and open it again.'); }
      ok('Cards can be saved here');
      return true;
    };
    let good = false;
    try { good = await run(); } catch (e) { bad(e.message || 'The check failed', 'Copy the details below.'); }
    checking = false; draw();
    if (good && syncErr && !syncing) { list.append(row('ok', 'Everything works, so syncing now')); Load.asked = true; sync(true, true); }
  }
  chk.onclick = () => { haptic(1); check(); };

  /* ---------- the log ---------- */
  const line = (x) => `${new Date(x.t).toLocaleTimeString('en-GB')}  ${x.w}${x.ms != null ? `  ${x.ms} ms` : ''}${x.kb ? `  ${x.kb} KB` : ''}${x.e ? `  FAILED: ${x.e}` : ''}`;
  async function report() {
    let v = '?'; try { v = (await caches.keys()).filter((k) => /^flow-v/.test(k)).pop() || '?'; } catch {}
    const info = cfg.mirror ? Mirror.info() : null, u = cfg.url || '';
    return [`Flow ${v} · ${new Date().toString().slice(0, 24)}`,
      navigator.userAgent, `address: ${local(u) ? 'this device' : /\.ts\.net/i.test(u) ? 'Tailscale' : 'other'}, ${u.split(':')[0]} · online: ${navigator.onLine}`,
      `whole deck: ${cfg.mirror ? `on, ${mirrorReady ? 'ready' : 'not finished'}${info ? `, AnkiConnect ${info.mode}` : ''}` : 'off'} · on phone: ${deck.length} today, ${ahead.length} ahead`,
      `waiting: ${queue.length} answers, ${tagQueue.length} tags, ${mirrorWaiting} in the copy${mirrorKinds ? ' ' + JSON.stringify(mirrorKinds) : ''}, ${ExStore.count()} explanations`,
      `last synced: ${syncedAt ? new Date(syncedAt).toString().slice(0, 24) : 'never'}`,
      `last problem: ${syncErr ? `${syncErr.kind || 'app'}: ${syncErr.message}` : 'none'}`, '', ...Net.log().slice(-60).map(line)].join('\n');
  }
  $('#syMore').addEventListener('toggle', async () => { if ($('#syMore').open) $('#syLog').textContent = await report(); });
  $('#syCopy').onclick = async () => {
    const t = $('#syLog').textContent = await report(), b = $('#syCopy');
    try { await navigator.clipboard.writeText(t); label(b, 'Copied'); }
    catch { const r = document.createRange(); r.selectNodeContents($('#syLog')); const s = getSelection(); s.removeAllRanges(); s.addRange(r); label(b, 'Selected: press and hold to copy'); }
    setTimeout(() => label(b, 'Copy details'), 2500);
  };

  // the pill, or "See why": just this box, with the rest of Settings one tap away
  function open(run) {
    openSheet(); mode('sync'); draw();
    if (run && !syncing) start();
  }
  function mode(m) { const s = $('#sheet'); if (m) showPage(''); if (m) s.dataset.mode = m; else delete s.dataset.mode; $('#sHead h2').textContent = m ? 'Sync' : 'Settings'; if (m) $('#sBack').hidden = true; }
  $('#syAll').onclick = () => { mode(''); if (syncErr) openGroup('gCards'); haptic(1); };
  $('#ldWhy').onclick = $('#doneWhy').onclick = () => open(false);
  setInterval(() => { look(); if (syncing) { Load.paint(); $('#ldWhy').hidden = Net.waiting() < WAIT; draw(); } }, 1000);
  return { draw, open, mode, explain, waitText, check, diagnose };
})();
