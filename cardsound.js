'use strict';
/* Sound on cards: [sound:word.mp3], as Anki writes it. Each one becomes a button on the card, and plays by itself when
   its side comes up (Settings → Sound and vibration). Loaded before app.js and uses its helpers when called.

   Where the sounds come from: decks on this phone (local.js) and the copy of an Anki deck (mirror.js) keep them with
   their pictures. For Anki on a computer they're downloaded after each sync for every card on the phone (keep below),
   into a database of their own: it's only a copy, so backups leave it out. */
const CardSound = (() => {
  const TAG = /\[sound:([^\]]*)\]/g, MARK = /\[anki:play:([qa]):(\d+)\]/g;
  const AUDIO = { mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', flac: 'audio/flac', weba: 'audio/webm', '3gp': 'audio/3gpp', spx: 'audio/ogg' };
  const typeOf = (n) => AUDIO[String(n).split('.').pop().toLowerCase()] || null;
  const box = document.createElement('textarea');
  const decode = (s) => { box.innerHTML = s; return box.value; };

  /* ---------- what AnkiConnect says ----------
     It takes the file names out and leaves [anki:play:q:0], the first sound of the question. The names are in the
     note's fields, so the card's template says which come first. `templates(names)` gives {note type: [{Front, Back}]}. */
  const askTemplates = async (names) => {
    const res = await anki('multi', { actions: names.map((modelName) => ({ action: 'modelTemplates', version: 6, params: { modelName } })) }, 15000), out = {};
    names.forEach((n, i) => { const r = unwrap(res[i]); if (r) out[n] = Object.values(r); });
    return out;
  };
  const marked = (r) => !!r && (/\[anki:play:/.test(r.question || '') || /\[anki:play:/.test(r.answer || ''));
  async function resolve(rows, templates = askTemplates) {
    typedAnswer(rows);
    const need = rows.filter(marked); if (!need.length) return rows;
    let T; try { T = await templates([...new Set(need.map((r) => r.modelName))]); } catch (e) { console.warn('could not read the card templates', e); return rows; }
    for (const r of need) {
      const list = T[r.modelName]; if (!list || !list.length || !r.fields) continue;
      const cloze = list.length === 1 && /\{\{(?:[^}]*:)?cloze(?:-only)?:/i.test(list[0].Front), t = list[cloze ? 0 : r.ord] || list[0];
      const fields = {}; for (const [k, v] of Object.entries(r.fields)) fields[k] = v.value;
      const names = (tpl, answer) => {
        const h = Local._.renderTemplate(tpl, { fields, tags: [], deck: r.deckName || '', card: '', type: r.modelName, ord: r.ord, cloze, answer, front: '', av: true });
        return [...h.matchAll(/\[sound:([^\]]*)\]|\[anki:tts\]/g)].map((m) => m[1] || '');   // (Anki counts its spoken text too)
      };
      const by = { q: names(t.Front, false), a: names(t.Back, true) };
      const put = (h) => String(h || '').replace(MARK, (_, side, i) => (by[side][+i] ? `[sound:${by[side][+i]}]` : ''));
      r.question = put(r.question); r.answer = put(r.answer);
    }
    return rows;
  }

  /* ---------- on the card ---------- */
  const html = (h) => String(h || '').replace(TAG, (_, n) => `<span class="snd" data-snd="${n.replace(/"/g, '&quot;')}"></span>`).replace(MARK, '');
  const names = (h) => [...String(h || '').matchAll(/data-snd="([^"]*)"|\[sound:([^\]]*)\]/g)].map((m) => decode(m[1] ?? m[2])).filter(typeOf);
  const ICON = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 5 6 9H3v6h3l5 4z"/><path class="w1" d="M15.5 8.5a5 5 0 0 1 0 7"/><path class="w2" d="M18.3 5.7a9 9 0 0 1 0 12.6"/></svg>';
  function setup(root) {
    const list = root.querySelectorAll('span.snd'); if (!list.length) return;
    // a side with nothing but sound gets bigger buttons
    if (!root.textContent.trim() && !root.querySelector('img, svg')) root.classList.add('sndonly');
    for (const s of list) {
      const n = s.dataset.snd;
      if (!typeOf(n)) { s.className = 'sndno'; s.textContent = 'Video: open this card in Anki to watch it'; continue; }
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'snd'; b.dataset.snd = n; b.innerHTML = ICON; b.setAttribute('aria-label', 'Play the sound');
      b.onclick = (e) => { e.stopPropagation(); if (now === n && b.classList.contains('on')) return stop(); play([n], { by: 'tap', btn: b }); };
      s.replaceWith(b);
    }
  }

  /* ---------- the files ---------- */
  let dbp = null;
  const open = () => dbp || (dbp = new Promise((ok, no) => {
    const r = indexedDB.open('flowcards-sound', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('files');   // {b: Blob, t: the last day a card here used it}
    r.onsuccess = () => ok(r.result); r.onerror = () => { dbp = null; no(r.error); };
  }));
  const tx = async (mode, fn) => { const db = await open(); return new Promise((ok, no) => { const t = db.transaction('files', mode), q = fn(t.objectStore('files')); t.oncomplete = () => ok(q && q.result); t.onerror = t.onabort = () => no(t.error); }); };
  function blobOf(n, b64) { const s = atob(b64), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return new Blob([u], { type: typeOf(n) }); }
  async function fetchFile(n) {
    if (onLocal()) { const b64 = await anki('retrieveMediaFile', { filename: n }, 20000); return b64 ? blobOf(n, b64) : null; }
    const have = await tx('readonly', (s) => s.get(n)).catch(() => null); if (have) return have.b;
    const b64 = await anki('retrieveMediaFile', { filename: n }, 20000); if (!b64) return null;
    const b = blobOf(n, b64); tx('readwrite', (s) => s.put({ b, t: ankiDay() }, n)).catch(() => {});
    return b;
  }
  const urls = new Map(), asking = new Map();   // ready to play at once: a phone only lets sound start straight from a touch
  const urlOf = (n) => {
    if (urls.has(n)) { const u = urls.get(n); urls.delete(n); urls.set(n, u); return Promise.resolve(u); }
    if (!asking.has(n)) asking.set(n, fetchFile(n).then((b) => {
      if (!b) return null;
      const u = URL.createObjectURL(b); urls.set(n, u);
      for (const [k, v] of urls) { if (urls.size <= 16) break; if (k !== now) { urls.delete(k); URL.revokeObjectURL(v); } }
      return u;
    }).finally(() => asking.delete(n)));
    return asking.get(n);
  };
  const ahead = (...cards) => { for (const c of cards) if (c) for (const n of names(c.q + c.a)) urlOf(n).catch(() => {}); };
  // After a sync with Anki on a computer: every sound of the cards on the phone, so they play with Anki closed.
  // One not used by any card here for a month goes.
  let keeping = false;
  async function keep(lists) {
    if (keeping || onLocal() || cfg.demo || !hasSource()) return;
    const want = new Set(); for (const l of lists) for (const c of l || []) if (c) for (const n of names(c.q + c.a)) want.add(n);
    keeping = true;
    try {
      const t = ankiDay(), have = new Set(await tx('readonly', (s) => s.getAllKeys())), need = [...want].filter((n) => !have.has(n));
      if (LS.get('sndDay', '') !== t && have.size) {
        const old = dayAfter(t, -30);
        await tx('readwrite', (s) => { const r = s.openCursor(); r.onsuccess = () => { const c = r.result; if (!c) return; if (want.has(c.key)) c.update({ ...c.value, t }); else if (c.value.t < old) c.delete(); c.continue(); }; });
        LS.set('sndDay', t);
      }
      for (let i = 0; i < need.length; i += 10) {
        const part = need.slice(i, i + 10), res = await anki('multi', { actions: part.map((filename) => ({ action: 'retrieveMediaFile', version: 6, params: { filename } })) }, 60000), got = [];
        part.forEach((n, j) => { let b = null; try { b = unwrap(res[j]); } catch {} if (typeof b === 'string' && b) got.push([n, blobOf(n, b)]); });
        if (got.length) await tx('readwrite', (s) => { for (const [n, b] of got) s.put({ b, t }, n); });
      }
    } catch (e) { console.warn('could not save the sounds for offline', e); } finally { keeping = false; }
  }

  /* ---------- playing ----------
     One <audio> for everything. An iPhone only lets it start from a touch, but once it has, the same one may go on to
     the next card's sound by itself, so the first touch on a deck with sounds plays a moment of silence on it. */
  const SILENCE = 'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQQAAAAAAAAA';
  const au = new Audio(); au.preload = 'auto';
  let run = 0, now = null, unlocked = false, refused = null;
  const light = (n) => { now = n; for (const b of document.querySelectorAll('button.snd')) b.classList.toggle('on', n != null && b.dataset.snd === n); };
  function stop() { run++; refused = null; if (now != null) { au.pause(); light(null); } }
  function play(list, how = {}) {
    stop();
    const mine = run, left = [...list];
    const step = () => {
      if (mine !== run) return;
      const n = left.shift(); if (n == null) return light(null);
      const go = (u) => {
        if (mine !== run) return;
        if (!u) { if (how.by === 'tap') toast(onLocal() || online ? 'This sound is missing from the deck' : 'This sound isn’t on the phone yet'); return step(); }
        light(n); au.onended = step; au.onerror = null; au.src = u;
        au.play().then(() => { unlocked = true; }, (e) => {
          if (mine !== run) return;
          light(null);
          if (e.name === 'NotAllowedError') refused = { list: [n, ...left], at: performance.now() };
          else if (e.name !== 'AbortError') { if (how.by === 'tap') toast('This device can’t play that sound'); step(); }
        });
      };
      if (urls.has(n)) go(urls.get(n)); else urlOf(n).then(go, () => go(null));
    };
    step();
  }
  for (const ev of ['touchend', 'click', 'keydown']) document.addEventListener(ev, () => {
    if (document.readyState === 'loading') return;   // touched before app.js arrived
    if (refused && performance.now() - refused.at < 800) { const l = refused.list; return play(l); }
    if (unlocked || now != null || cfg.cardAudio === false || ![cur, behind].some((c) => c && names(c.q + c.a).length)) return;
    au.onended = null; au.src = SILENCE; au.play().then(() => { unlocked = true; }, () => {});
  });
  // A side has come up. If something covers the card (an explanation opening after a miss), it waits until that's closed.
  const busy = () => document.hidden || Zoom.isOpen || ['#sheet', '#ex', '#topics', '#stats', '#report', '#edit', '#recap'].some((s) => { const e = $(s); return e && !e.hidden; });
  let timer = 0;
  function side(c, which) {
    clearTimeout(timer); stop();
    if (!c) return;
    const list = names(which === 'q' ? c.q : c.a);
    if (cfg.cardAudio === false || !list.length) return;
    if (which === 'a' && !busy()) return play(list);   // straight from the tap that flipped it
    const wait = () => { if (cur !== c) return; if (busy()) { timer = setTimeout(wait, 300); return; } play(list); };
    timer = setTimeout(wait, 220);
  }
  let behind = null;
  // a new card on top (and the one behind it, to have ready)
  function shown(c, next) { behind = next || null; ahead(c, next); side(c, 'q'); }
  const again = () => { if (cur && curEl) { const a = curEl.classList.contains('revealed') ? names(cur.a) : []; play(a.length ? a : names(cur.q), { by: 'tap' }); } };
  document.addEventListener('visibilitychange', () => { if (document.hidden) { clearTimeout(timer); stop(); } });
  return { resolve, marked, html, names, setup, keep, shown, side, stop: () => { clearTimeout(timer); stop(); }, again, typeOf, AUDIO, _: { au, open } };
})();

/* ---------- "type in the answer" ----------
   Flow has no box to type in, so on these cards the question leaves it out and the answer shows what you'd have typed.
   Anki hands the box over as [[type:Field]]; a deck on this phone is drawn the same way by local.js. */
function typedAnswer(rows) {
  const BOX = /\[\[type:([^\]]+)\]\]/g, flat = (h) => String(h || '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
  for (const r of rows || []) {
    if (!r || !/\[\[type:/.test((r.question || '') + (r.answer || ''))) continue;
    r.question = (r.question || '').replace(BOX, '');
    const a = r.answer || '', at = a.search(/<hr id=["']?answer/i), rest = flat(a.slice(Math.max(0, at)).replace(BOX, ''));
    r.answer = a.replace(BOX, (_, spec, pos) => {
      if (pos < at) return '';   // the question again, above the line
      const bits = spec.split(':'), f = r.fields && r.fields[bits.pop()]; if (!f) return '';
      let v = f.value || '';
      if (bits.includes('cloze')) v = [...v.matchAll(new RegExp(`\\{\\{c${(r.ord || 0) + 1}::([\\s\\S]*?)(?:::[\\s\\S]*?)?\\}\\}`, 'g'))].map((m) => m[1]).join(', ');
      return flat(v) && rest.includes(flat(v)) ? '' : v;   // (some templates show it as well)
    });
  }
  return rows;
}
