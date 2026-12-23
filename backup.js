'use strict';
/* Back up and restore everything the app keeps on this device. Loaded after app.js and uses its helpers
   (cfg, LS, IDB, Local, $, haptic, SFX…).

   iOS deletes all of a Home Screen app's saved data when the app is removed, and nothing a web app does can
   stop that. So Settings → Back up your progress packs everything into one file the person keeps in Files or
   iCloud Drive: localStorage (settings, stats, streak records), the app's IndexedDB (cached cards, unsent
   answers, explanations, reminder snapshot), the whole phone collection (cards with their schedules, notes,
   answer history, pictures) and the copy of an Anki deck kept on the phone (mirror.js), with any answers
   not yet written back to Anki. Restore puts it all back exactly as it was and
   reloads. Works the same with Anki on a computer, where it mostly keeps unsent answers, stats and settings. */
const Backup = (() => {
  const FORMAT = 'flow-cards-backup', VERSION = 1;
  const PHONE_STORES = ['cards', 'notes', 'revlog', 'media', 'meta'];   // local.js; cards/notes/revlog are keyed by id
  // the makeLocal() stores (local.js): decks imported on the phone, and the copy of an Anki deck (mirror.js)
  const COLS = { phone: () => Local.store.open(), mirror: () => (typeof Mirror !== 'undefined' ? Mirror.store.open() : null) };
  const KEYED = new Set(['cards', 'notes', 'revlog']);

  /* ---------- turning stored values into JSON and back ---------- */
  // IndexedDB holds Blobs (pictures), byte arrays, Maps and the like, which JSON can't. They're written as
  // {"__fc": kind, …}. Blobs are read afterwards, all at once, since reading one is async.
  const b64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
  const unb64 = (s) => { const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; };
  function pack(v, blobs) {
    if (v === null || typeof v !== 'object') return v;
    if (v instanceof Blob) { const o = { __fc: 'blob', type: v.type, b64: '' }; blobs.push([o, v]); return o; }
    if (v instanceof ArrayBuffer) return { __fc: 'ab', b64: b64(new Uint8Array(v)) };
    if (ArrayBuffer.isView(v)) return { __fc: 'view', name: v.constructor.name, b64: b64(new Uint8Array(v.buffer, v.byteOffset, v.byteLength)) };
    if (v instanceof Date) return { __fc: 'date', t: v.getTime() };
    if (v instanceof Map) return { __fc: 'map', e: [...v].map(([k, x]) => [pack(k, blobs), pack(x, blobs)]) };
    if (v instanceof Set) return { __fc: 'set', e: [...v].map((x) => pack(x, blobs)) };
    if (Array.isArray(v)) return v.map((x) => pack(x, blobs));
    // an object that happens to have its own "__fc" key goes as a list of entries, so it isn't mistaken for one of ours
    if ('__fc' in v) return { __fc: 'obj', e: Object.keys(v).map((k) => [k, pack(v[k], blobs)]) };
    const o = {};
    for (const k of Object.keys(v)) o[k] = pack(v[k], blobs);
    return o;
  }
  async function packAll(v) {
    const blobs = [], out = pack(v, blobs);
    for (const [o, blob] of blobs) o.b64 = b64(new Uint8Array(await blob.arrayBuffer()));
    return out;
  }
  function unpack(k, v) {
    if (!v || typeof v !== 'object' || Array.isArray(v) || typeof v.__fc !== 'string') return v;
    switch (v.__fc) {
      case 'blob': return new Blob([unb64(v.b64)], { type: v.type || '' });
      case 'ab': return unb64(v.b64).buffer;
      case 'view': { const u = unb64(v.b64), T = self[v.name]; return T && T.BYTES_PER_ELEMENT ? new T(u.buffer, 0, u.byteLength / T.BYTES_PER_ELEMENT) : u; }
      case 'date': return new Date(v.t);
      case 'map': return new Map(v.e);
      case 'set': return new Set(v.e);
      case 'obj': return Object.fromEntries(v.e);
      default: return v;
    }
  }

  /* ---------- reading and writing the device's storage ---------- */
  const req = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  const done = (t) => new Promise((res, rej) => { t.oncomplete = () => res(); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error || new Error('Saving was cancelled')); });
  // the app's own key-value database (app.js IDB), opened directly so the raw keys ("phone." ones too) come along
  const appDb = () => new Promise((res, rej) => {
    const r = indexedDB.open('flowcards', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });

  async function collect() {
    const ls = {};
    for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && k.startsWith('fc.')) ls[k] = localStorage.getItem(k); }
    const db = await appDb();
    let kv;
    try { const t = db.transaction('kv'), s = t.objectStore('kv'); const [keys, vals] = await Promise.all([req(s.getAllKeys()), req(s.getAll())]); kv = keys.map((k, i) => [k, vals[i]]); }
    finally { db.close(); }
    const cols = {};
    for (const [name, opener] of Object.entries(COLS)) {
      const pdb = await opener(); if (!pdb) continue;
      const t = pdb.transaction(PHONE_STORES), out = cols[name] = {};
      await Promise.all(PHONE_STORES.map(async (n) => {
        const s = t.objectStore(n);
        if (KEYED.has(n)) out[n] = await req(s.getAll());
        else { const [keys, vals] = await Promise.all([req(s.getAllKeys()), req(s.getAll())]); out[n] = keys.map((k, i) => [k, vals[i]]); }
      }));
    }
    return { ls, kv, phone: cols.phone, mirror: cols.mirror };
  }

  const stamp = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  // A language deck can hold hundreds of megabytes of sound, more than a phone can pack into one file. Past this much, the
  // sounds stay out, and importing the deck file again after a restore brings them back.
  const MAX_SOUND = 60e6;
  function trimSounds(data) {
    const cols = [data.phone, data.mirror].filter(Boolean), isSound = ([n, b]) => b instanceof Blob && !!CardSound.typeOf(n);
    const size = cols.reduce((s, c) => s + (c.media || []).filter(isSound).reduce((t, [, b]) => t + b.size, 0), 0);
    if (size <= MAX_SOUND) return false;
    for (const c of cols) c.media = (c.media || []).filter((m) => !isSound(m));
    return true;
  }
  // everything into one file: {format, version, at, source, ls, kv, phone, mirror}
  async function build() {
    const at = Date.now(), data = await collect(), noSounds = trimSounds(data);
    const body = { format: FORMAT, version: VERSION, at, source: cfg.source, ls: data.ls, kv: await packAll(data.kv), phone: await packAll(data.phone), mirror: data.mirror ? await packAll(data.mirror) : null };
    const file = new File([JSON.stringify(body)], `Flow Cards backup ${stamp(new Date(at))}.json`, { type: 'application/json' });
    return { file, noSounds, ...describe(body) };
  }
  // what a backup holds, in words people care about
  function describe(b) {
    const p = b.phone || {}, cards = (p.cards || []).length, answers = (p.revlog || []).length;
    const decks = new Set((p.cards || []).map((c) => c.did)).size;
    let ankiCfg = {}; try { ankiCfg = JSON.parse((b.ls || {})['fc.cfg'] || '{}'); } catch {}
    const unsent = ((b.kv || []).find(([k]) => k === 'queue') || [0, []])[1];
    const mirrored = ((b.mirror || {}).cards || []).length;
    return { at: b.at, source: ankiCfg.source || b.source, cards, answers, decks, anki: !!ankiCfg.url, mirrored, unsent: Array.isArray(unsent) ? unsent.length : 0 };
  }

  async function read(file) {
    let b;
    try { b = JSON.parse(await file.text(), unpack); } catch { throw new Error("That file isn't a Flow Cards backup."); }
    if (!b || b.format !== FORMAT) throw new Error("That file isn't a Flow Cards backup.");
    if (b.version > VERSION) throw new Error('That backup is from a newer version of the app. Reload the app, then try again.');
    return { backup: b, ...describe(b) };
  }

  // Replaces everything on this device with the backup, then reloads. Nothing the app holds in memory is
  // saved after this starts (app.js `restoring`), so it can't write over what was just put back.
  async function restore(b) {
    restoring = true;
    try {
      // a reinstalled app isn't signed up for reminders any more, even if the backup says it was
      const ls = { ...b.ls };
      let subscribed = false;
      try { const reg = navigator.serviceWorker && await navigator.serviceWorker.getRegistration(); subscribed = !!(reg && reg.pushManager && await reg.pushManager.getSubscription()); } catch {}
      if (!subscribed && ls['fc.cfg']) { try { const c = JSON.parse(ls['fc.cfg']); if (c.rOn) { c.rOn = false; c.rServer = ''; ls['fc.cfg'] = JSON.stringify(c); } } catch {} }
      ls['fc.backupAt'] = JSON.stringify(b.at);

      for (const [name, opener] of Object.entries(COLS)) {
        const pdb = await opener(); if (!pdb) continue;
        const pt = pdb.transaction(PHONE_STORES, 'readwrite'), from = b[name] || {};
        for (const n of PHONE_STORES) {
          const s = pt.objectStore(n); s.clear();
          for (const x of from[n] || []) if (KEYED.has(n)) s.put(x); else s.put(x[1], x[0]);
        }
        await done(pt);
      }
      const db = await appDb();
      try {
        const t = db.transaction('kv', 'readwrite'), s = t.objectStore('kv'); s.clear();
        for (const [k, v] of b.kv || []) s.put(v, k);
        await done(t);
      } finally { db.close(); }
      for (const k of Object.keys(localStorage)) if (k.startsWith('fc.')) localStorage.removeItem(k);
      for (const [k, v] of Object.entries(ls)) localStorage.setItem(k, v);
    } catch (e) { restoring = false; throw e; }
  }

  // Through the share sheet (Save to Files, iCloud Drive, AirDrop…), otherwise a download. Must run straight from a tap.
  async function send(file) {
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file] }); return 'shared'; } catch (e) { if (e && e.name === 'AbortError') return 'cancelled'; throw e; }
    }
    const url = URL.createObjectURL(file), a = document.createElement('a');
    a.href = url; a.download = file.name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    return 'downloaded';
  }

  return { build, read, restore, send, describe, _: { pack, packAll, unpack } };
})();

/* ---------- Settings → Back up your progress ---------- */
// Making a backup is two taps, like sharing a deck: the first packs it, the second opens the share sheet
// (iOS only allows that straight from a tap). Restoring is two taps too, so a stray one can't replace anything.
let bkFile = null, bkPending = null;
const BK_NOTE = 'Removing the app from your Home Screen deletes your progress with it. Keep a backup in Files or iCloud Drive, and restore it after adding the app again.';
const bkWhen = (t) => new Date(t).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
function bkMsg(t = BK_NOTE, cls = '') { const m = $('#bkMsg'); m.textContent = t; m.className = cls; }
function bkWhat(d) {
  const n = (x) => x.toLocaleString('en-GB'), bits = [];
  if (d.cards) bits.push(`${n(d.decks)} deck${d.decks === 1 ? '' : 's'} with ${n(d.cards)} card${d.cards === 1 ? '' : 's'} and ${n(d.answers)} answer${d.answers === 1 ? '' : 's'}`);
  if (d.anki) bits.push(d.mirrored ? `your Anki settings and its ${n(d.mirrored)} cards kept on the phone` : 'your Anki settings');
  if (d.unsent) bits.push(`${n(d.unsent)} answer${d.unsent === 1 ? '' : 's'} not yet sent to Anki`);
  return bits.length ? bits.join(', ') : 'your settings and stats';
}
function backupUI() {
  const make = $('#bkMake'), rest = $('#bkRestore');
  $('#gBackup').hidden = !!cfg.demo;
  if (!make.disabled) {
    make.className = bkFile ? 'primary' : 'ghost';
    make.textContent = bkFile ? 'Save the backup' : 'Make a backup';
  }
  if (!rest.disabled) {
    rest.className = bkPending ? 'primary' : 'ghost';
    rest.textContent = bkPending ? 'Restore this backup' : 'Restore a backup';
  }
}
function backupSum() {
  const at = LS.get('backupAt', 0);
  if (!at) return 'No backup yet';
  const days = Math.floor((Date.now() - at) / 864e5);
  return `Last backup ${days <= 0 ? 'today' : days === 1 ? 'yesterday' : `${days} days ago`}`;
}
$('#bkMake').onclick = async () => {
  const b = $('#bkMake');
  if (bkFile) {
    try {
      const r = await Backup.send(bkFile.file);
      if (r === 'shared' || r === 'downloaded') {
        LS.set('backupAt', bkFile.at);
        bkMsg(r === 'shared' ? 'Done. If you picked Save to Files, it’s kept there even if the app is removed. After adding the app again, tap Restore a backup and pick this file.'
          : `Saved ${bkFile.file.name}. Keep it somewhere safe; after adding the app again, tap Restore a backup and pick it.`, 'ok');
        bkFile = null; haptic(2); SFX.pick(true);
      }
    } catch (e) { console.warn('backup share failed', e); bkMsg("Couldn't open the share sheet. " + ((e && e.message) || ''), 'err'); }
    backupUI(); sumUI();
    return;
  }
  bkPending = null;
  b.disabled = true; b.textContent = 'Packing…'; haptic(1); SFX.pick(true);
  try {
    if (!cfg.demo && typeof persist === 'function') await persist();   // what's on screen right now goes in too
    if (typeof saveAhead === 'function') saveAhead(true);
    bkFile = await Backup.build();
    bkMsg(`Ready: ${bkWhat(bkFile)} (${fileSize(bkFile.file.size)}). Tap Save, then pick Save to Files and choose iCloud Drive.${bkFile.noSounds ? ' The cards’ sounds were too big to include: import the deck file again after restoring to get them back.' : ''}`, 'ok');
    haptic(2);
  } catch (e) { console.warn('backup failed', e); bkFile = null; bkMsg("Couldn't make a backup. " + ((e && e.message) || ''), 'err'); }
  finally { b.disabled = false; backupUI(); }
};
$('#bkRestore').onclick = async () => {
  if (!bkPending) { $('#bkFile').click(); return; }
  const b = $('#bkRestore'), mk = $('#bkMake');
  b.disabled = mk.disabled = true; b.textContent = 'Restoring…'; haptic(1);
  try {
    await Backup.restore(bkPending.backup);
    bkMsg('Restored. Opening your cards…', 'ok'); haptic(2); SFX.pick(true);
    setTimeout(() => location.reload(), 600);
  } catch (e) {
    console.warn('restore failed', e);
    bkMsg("Couldn't restore that backup. " + ((e && e.message) || ''), 'err');
    b.disabled = mk.disabled = false; bkPending = null; backupUI();
  }
};
$('#bkFile').onchange = async (e) => {
  const file = e.target.files && e.target.files[0]; e.target.value = '';
  if (!file) return;
  openGroup('gBackup');
  bkFile = null;
  try {
    bkPending = await Backup.read(file);
    bkMsg(`This backup from ${bkWhen(bkPending.at)} has ${bkWhat(bkPending)}. Restoring replaces everything the app has saved on this phone now. Tap the button again to restore.`);
    haptic(1); SFX.pick(false);
  } catch (err) { bkPending = null; bkMsg(err.message, 'err'); haptic(2); }
  backupUI();
};
// a freshly added app on the phone with no decks offers the restore right where it asks for a deck
$('#sRestore').onclick = () => $('#bkFile').click();
$('#gBackup').addEventListener('toggle', () => { if (!$('#gBackup').open && bkPending && !$('#bkRestore').disabled) { bkPending = null; bkMsg(); backupUI(); } });
bkMsg(); backupUI();
