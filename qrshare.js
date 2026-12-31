'use strict';
/* Sharing a deck by QR code, link or code, and adding one from a friend. Loaded after remind.js; uses app.js's
   helpers, share.js (packs the deck file) and apkg.js (reads it).

   Sharing puts a copy of the packed file on the reminder server (worker/src/decks.js) for 30 days, under an
   8-letter code. The QR code holds this app's address with the code after the #. On an iPhone, scanning it with
   the Camera opens Safari, which can't reach the Home Screen app's cards, so that page shows the code to type
   in the app instead; scanning from inside Flow skips that step. Anyone can make a link, so a deck that arrives
   this way is never added without a tap, and anything in it that could run as code is taken out first. */
const QrShare = (() => {
  const LETTERS = '23456789ABCDEFGHJKMNPQRSTVWXYZ', CODE = new RegExp(`^[${LETTERS}]{8}$`);
  const MAX = 24 * 1024 * 1024;
  const HASH = /[#&]d=([0-9a-z-]+)/i;
  const iosTab = () => (/iPhone|iPad/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) && !navigator.standalone;
  const pretty = (code) => `${code.slice(0, 4)}-${code.slice(4)}`;
  const plural = (n, w) => `${n.toLocaleString('en-GB')} ${w}${n === 1 ? '' : 's'}`;
  const linkOf = (code) => `${location.origin}${location.pathname.replace(/index\.html$/, '')}#d=${code}`;
  // a code from anything typed, pasted or scanned: the code itself, with or without its dash, or a link holding it
  function codeIn(text) {
    const s = String(text || ''), m = s.match(HASH), c = (m ? m[1] : s).toUpperCase().replace(/[\s-]+/g, '');
    return CODE.test(c) ? c : '';
  }
  async function ask(path, opt) {
    let r;
    try { r = await fetch(REMIND_SERVER.replace(/\/$/, '') + path, opt); } catch { throw new Error("Couldn't reach the server. Check your connection, then try again."); }
    if (r.ok) return r;
    const j = await r.json().catch(() => ({}));
    throw Object.assign(new Error(j.error && j.error !== 'Not found' ? j.error : `The server couldn't do that (${r.status}).`), { status: r.status });
  }
  const libs = {};
  const lib = (src) => libs[src] || (libs[src] = new Promise((res, rej) => {
    const s = document.createElement('script'); s.src = src; s.onload = res;
    s.onerror = () => { delete libs[src]; s.remove(); rej(new Error("Couldn't load that part of the app. Check your connection, then try again.")); };
    document.head.appendChild(s);
  }));

  /* ---------- sharing ---------- */
  // the decks this device has shared: {deck name ('' for all): {code, token, expires}}
  const shares = () => LS.get('shares', {});
  const shareOf = (d) => { const s = shares()[d]; return s && s.expires > Date.now() ? s : null; };
  function keep(d, s) { const all = shares(); if (s) all[d] = s; else delete all[d]; LS.set('shares', all); }
  let open = null, busy = false;   // the deck whose QR code is showing
  function msg(t, cls) { const m = $('#qrMsg'); m.textContent = t || ''; m.className = 'muted fine' + (cls ? ' ' + cls : ''); m.hidden = !t; }
  // called by shareUI(): the buttons that fit the deck picked in Which deck
  function draw(d) {
    const have = shareOf(d), b = $('#sQr'), packed = !!(shared && shared.deck === d);
    if (open !== null && (open !== d || !have)) { open = null; msg(); }
    if (busy) return;
    b.hidden = !packed && (!have || open === d);
    b.className = packed && open !== d ? 'primary' : 'ghost';
    b.textContent = packed ? (have ? 'Update the QR code' : 'Make a QR code') : 'Show the QR code';
    if (packed) $('#sShare').className = 'ghost';
    $('#qrBox').hidden = open !== d;
  }
  async function show(d) {
    const s = shareOf(d); if (!s) return;
    await lib('vendor/qrcode.js');
    const qr = qrcode(0, 'M'); qr.addData(linkOf(s.code)); qr.make();
    const n = qr.getModuleCount(); let path = '';
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.isDark(y, x)) path += `M${x} ${y}h1v1h-1z`;
    $('#qrPic').innerHTML = `<svg viewBox="-4 -4 ${n + 8} ${n + 8}" shape-rendering="crispEdges" role="img" aria-label="QR code for this deck"><path fill="#fff" d="M-4-4h${n + 8}v${n + 8}h-${n + 8}z"/><path fill="#000" d="${path}"/></svg>`;
    $('#qrCode').textContent = pretty(s.code);
    $('#qrStop').textContent = 'Stop sharing'; $('#qrStop').classList.remove('sure');
    msg(`Your friend scans this in Flow (Settings → Share decks → Scan a QR code) or types the code there. It works until ${new Date(s.expires).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}.`);
    open = d; shareUI();
    $('#qrBox').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
  $('#sQr').onclick = async () => {
    const d = shareDeck(), b = $('#sQr'), file = shared && shared.deck === d ? shared.file : null;
    haptic(1); SFX.pick(true);
    if (!file) return show(d).catch((e) => msg(e.message, 'err'));
    if (file.size > MAX) return msg('This deck is too big for a QR code. Send the file instead.', 'err');
    const old = shareOf(d), name = file.name.replace(/\.apkg$/, '');
    busy = true; b.disabled = $('#sShare').disabled = $('#sDeck').disabled = true; b.textContent = 'Uploading…'; msg();
    try {
      const q = new URLSearchParams({ name, cards: shared.cards || 0, ...(old ? { code: old.code, token: old.token } : {}) });
      const s = await (await ask('/deck?' + q, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: file })).json();
      if (!CODE.test(s.code || '')) throw new Error("The server isn't ready for QR codes yet. Send the file instead.");
      keep(d, { code: s.code, token: s.token, expires: s.expires });
      shared = null; shareMsg(); haptic(2);
      await show(d);
    } catch (e) { console.warn('qr share failed', e); msg(e.message, 'err'); } finally {
      busy = false; b.disabled = $('#sShare').disabled = $('#sDeck').disabled = false; shareUI();
    }
  };
  $('#qrSend').onclick = async () => {
    const s = shareOf(open); if (!s) return;
    const name = open ? open.split('::').pop() : 'my flashcards', url = linkOf(s.code);
    const text = `Flashcards: ${name}. In Flow, the code is ${pretty(s.code)}`;
    haptic(1);
    if (navigator.share) { try { await navigator.share({ title: name, text, url }); } catch (e) { if (e.name !== 'AbortError') msg("Couldn't open the share sheet.", 'err'); } return; }
    try { await navigator.clipboard.writeText(url); toast('Link copied'); } catch { msg(url); }
  };
  $('#qrStop').onclick = async () => {   // two taps
    const b = $('#qrStop'), d = open, s = shareOf(d); if (!s) return;
    if (!b.classList.contains('sure')) {
      b.classList.add('sure'); b.textContent = 'Tap to stop'; haptic(1); SFX.pick(false);
      setTimeout(() => { if (!b.disabled) { b.classList.remove('sure'); b.textContent = 'Stop sharing'; } }, 3500);
      return;
    }
    b.disabled = true;
    try {
      await ask(`/deck/${s.code}/stop?token=${s.token}`, { method: 'POST' });
      keep(d, null); open = null; shareUI(); msg('Stopped. The QR code no longer works.', 'ok'); haptic(2);
    } catch (e) { msg(e.message, 'err'); } finally { b.disabled = false; b.classList.remove('sure'); b.textContent = 'Stop sharing'; }
  };

  /* ---------- adding a friend's deck ---------- */
  let got = null;   // the deck on offer at the top of Settings: {code, info, err, file, here}
  // (window.history: app.js's own `history` is your answers)
  const dropHash = () => { if (HASH.test(location.hash)) window.history.replaceState(null, '', location.pathname + location.search); };
  function drawGot() {
    const box = $('#sGot'); box.hidden = !got; if (!got) return;
    const { code, info, err } = got, tab = iosTab() && !got.here;
    $('#gotName').textContent = info ? info.name : err ? "Couldn't get this deck" : 'Finding the deck…';
    $('#gotAbout').textContent = err || (info ? `${plural(info.cards, 'card')} · ${fileSize(info.size)}` : '');
    $('#gotAbout').hidden = !$('#gotAbout').textContent;
    $('#gotCode').textContent = pretty(code); $('#gotCode').hidden = !tab || !info;
    const how = $('#gotHow'); how.hidden = !info || (!tab && onPhone());
    how.textContent = tab ? 'To add it to your Flow app, open Flow from your Home Screen, go to Settings → Share decks, and type this code. No app yet? Tap Share, then Add to Home Screen first.'
      : 'It goes in your decks on this device. Your Anki decks stay as they are, and you can switch between the two in Settings, Card source.';
    $('#gotAdd').hidden = !info && !err; $('#gotAdd').textContent = err ? 'Try again' : tab ? 'Copy the code' : 'Add this deck';
    $('#gotHere').hidden = !info || !tab;
    $('#gotFile').hidden = !info || tab || onPhone(); $('#gotFile').textContent = got.file ? 'Tap to save the file' : 'Save the file for Anki';
  }
  async function offer(code) {
    const me = got = { code };
    drawGot(); $('#sheet .panel').scrollTop = 0;
    try { me.info = await (await ask(`/deck/${code}/info`)).json(); } catch (e) { me.err = e.message; }
    if (got === me) drawGot();
  }
  function leave() { got = null; dropHash(); drawGot(); }
  const download = async (g) => new File([await (await ask(`/deck/${g.code}`)).blob()], Share._.fileName(g.info.name), { type: 'application/octet-stream' });
  $('#gotNo').onclick = () => { leave(); SFX.pick(false); };
  $('#gotHere').onclick = () => { got.here = true; drawGot(); SFX.pick(true); };
  $('#gotAdd').onclick = async () => {
    const g = got, b = $('#gotAdd'); if (!g) return;
    haptic(1); SFX.pick(true);
    if (g.err) return offer(g.code);
    if (iosTab() && !g.here) { try { await navigator.clipboard.writeText(pretty(g.code)); toast('Code copied'); } catch { toast(pretty(g.code)); } return; }
    b.disabled = true; b.textContent = 'Downloading…';
    try {
      const file = await download(g);
      b.textContent = 'Adding…'; dropHash();   // adding can reload the app, which mustn't offer the deck again
      if (await importDeck(file, scrub)) leave();
    } catch (e) { g.err = e.message; } finally { b.disabled = false; drawGot(); }
  };
  $('#gotFile').onclick = async () => {
    const g = got, b = $('#gotFile'); b.disabled = true;
    try {
      if (!g.file) { b.textContent = 'Downloading…'; g.file = await download(g); }
      await Share.send(g.file, g.info.name);
    } catch (e) { if (!g.file) g.err = e.message; } finally { b.disabled = false; drawGot(); }   // (a slow download uses up the tap: the button then asks for another)
  };
  function typed() {
    const inp = $('#sCode'), code = codeIn(inp.value), m = $('#getMsg');
    m.hidden = !!code; m.textContent = code ? '' : 'A code is 8 letters and numbers, like ABCD-2345.';
    if (!code) return;
    inp.value = ''; inp.blur(); haptic(1); offer(code);
  }
  $('#sCodeGo').onclick = typed;
  $('#sCode').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); typed(); } };

  /* ---------- the camera ---------- */
  let cam = null;
  function closeScan() { if (cam) { clearTimeout(cam.t); if (cam.stream) cam.stream.getTracks().forEach((t) => t.stop()); } cam = null; $('#scan').hidden = true; $('#scanVid').srcObject = null; }
  $('#sScan').onclick = async () => {
    const me = cam = {}, m = $('#getMsg'), v = $('#scanVid'); m.hidden = true; haptic(1);
    $('#scanMsg').textContent = "Point the camera at your friend's QR code"; $('#scan').hidden = false;
    try {
      if (!navigator.mediaDevices) throw new Error('none');
      const [stream] = await Promise.all([navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 } }, audio: false })
        .then((s) => { me.stream = s; if (cam !== me) s.getTracks().forEach((t) => t.stop()); return s; }), lib('vendor/jsqr.js')]);
      if (cam !== me) return;
      v.srcObject = stream; await v.play();
    } catch (e) {
      if (cam !== me) return;
      console.warn('camera', e); closeScan();
      m.hidden = false;
      m.textContent = e.name === 'NotAllowedError' ? "Flow isn't allowed to use the camera. Type the code under the QR code instead." : /load that part/.test(e.message) ? e.message : "Couldn't open the camera. Type the code under the QR code instead.";
      return;
    }
    const c = document.createElement('canvas'), x = c.getContext('2d', { willReadFrequently: true });
    const look = () => {
      if (cam !== me) return;
      if (v.videoWidth) {
        const k = Math.min(1, 640 / Math.max(v.videoWidth, v.videoHeight));
        c.width = Math.round(v.videoWidth * k); c.height = Math.round(v.videoHeight * k);
        x.drawImage(v, 0, 0, c.width, c.height);
        const r = jsQR(x.getImageData(0, 0, c.width, c.height).data, c.width, c.height), code = r && codeIn(r.data);
        if (code) { closeScan(); haptic(2); SFX.pick(true); return offer(code); }
        if (r && r.data) $('#scanMsg').textContent = "That QR code isn't a Flow deck";
      }
      me.t = setTimeout(look, 120);
    };
    look();
  };
  $('#scanNo').onclick = () => { closeScan(); SFX.close(); };
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') closeScan(); });

  /* ---------- making a stranger's deck safe ---------- */
  // Cards are drawn as HTML, so take out whatever could run: scripts, frames, event handlers, javascript: links.
  // Text that has none of these is left exactly as it was.
  const BAD = 'script,iframe,frame,object,embed,base,meta,link,form,portal';
  function safeHtml(html) {
    if (typeof html !== 'string' || !/<\s*[a-z]/i.test(html)) return html;
    const root = new DOMParser().parseFromString(`<body>${html}`, 'text/html').body; let hit = false;
    for (const el of root.querySelectorAll('*')) {
      if (el.matches(BAD)) { el.remove(); hit = true; continue; }
      if (/^(animate|set)/i.test(el.localName) && /href|^on/i.test(el.getAttribute('attributeName') || '')) { el.remove(); hit = true; continue; }
      for (const a of [...el.attributes]) {
        // eslint-disable-next-line no-control-regex
        const v = a.value.replace(/[\u0000-\u0020]/g, '');
        if (/^on/i.test(a.name) || /^srcdoc$/i.test(a.name) || (/(^|:)(href|src|action|formaction|data)$/i.test(a.name) && /^(javascript|vbscript|data:text\/html)/i.test(v))) { el.removeAttribute(a.name); hit = true; }
      }
    }
    return hit ? root.innerHTML : html;
  }
  const deep = (v) => (typeof v === 'string' ? safeHtml(v) : Array.isArray(v) ? v.map(deep) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, deep(x)])) : v);
  async function scrub(p) {
    for (const n of p.notes) n.flds = n.flds.map(safeHtml);
    for (const m of Object.values(p.models)) for (const t of m.tmpls || []) if (t) { t.qfmt = safeHtml(t.qfmt); t.afmt = safeHtml(t.afmt); }
    for (const f of [EX_FILE, GL_FILE, RD_FILE]) {
      if (!p.media || !p.media[f]) continue;
      try { p.media[f] = new Blob([JSON.stringify(deep(JSON.parse(await p.media[f].text())))], { type: 'application/json' }); } catch { delete p.media[f]; }
    }
    return p;
  }

  // the app was opened from a link (or a link was followed while it's open)
  function fromLink() {
    const m = location.hash.match(HASH), code = m && codeIn(m[0]);
    if (!code || (got && got.code === code)) return;
    if ($('#sheet').hidden) openSheet();
    offer(code);
  }
  addEventListener('hashchange', fromLink);
  setTimeout(fromLink, 0);
  return { draw, _: { codeIn, safeHtml, scrub, linkOf } };
})();
