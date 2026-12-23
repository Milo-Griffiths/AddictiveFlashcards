'use strict';
/* Explanations written in the app (the Explanation box when you edit or add a card).

   Every deck's explanations live in one file in Anki's media folder, _flowcards_explanations.json ({noteId: html}).
   A change shows on the phone at once and waits here (IDB 'exq': {noteId: {h: html or null, at}}) until Anki has it.
   Sending one reads the file from Anki first, changes only the notes written here, puts it back and reads it again to
   be sure, so explanations added on another device or by a script are never lost. A file that can't be read is never
   written over. */
const ExStore = (() => {
  let wait = {}, told = false;
  const count = () => (cfg.demo ? 0 : Object.keys(wait).length);
  const load = async () => { wait = (await IDB.get('exq')) || {}; };
  const save = () => IDB.set('exq', wait);
  // what's waiting, on top of a freshly downloaded file
  function over(ex) { for (const [k, w] of Object.entries(wait)) { if (w.h) ex[k] = w.h; else delete ex[k]; } return ex; }

  // a new explanation for a note (null: none)
  async function put(note, html) {
    if (!exAll) exAll = (await IDB.get('ex')) || {};
    if (html) exAll[note] = html; else delete exAll[note];
    wait[note] = { h: html || null, at: Date.now() };
    await Promise.all([IDB.set('ex', exAll), save()]);
  }
  // the note is gone: nothing to send for it
  function drop(note) { if (wait[note]) { delete wait[note]; save(); } }

  const b64 = (text) => { const u = new TextEncoder().encode(text); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); };
  async function read(call) {
    const got = await call('retrieveMediaFile', { filename: EX_FILE }, 120000);
    if (!got) return null;
    let ex = null;
    try { ex = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(got), (ch) => ch.charCodeAt(0)))); } catch {}
    if (!ex || typeof ex !== 'object' || Array.isArray(ex)) { const e = new Error(`${EX_FILE} can't be read, so it was left alone`); e.badFile = true; throw e; }
    return ex;
  }
  const send = () => inTurn(sendNow);
  async function sendNow() {
    if (!count()) return;
    const call = mirrorOn() ? Mirror.direct : anki, mine = { ...wait };
    try {
      // no file there yet (or this computer hasn't had it from AnkiWeb): start from the copy on the phone, not from nothing
      const ex = (await read(call)) || { ...(exAll || {}) }, was = JSON.stringify(ex);
      for (const [k, w] of Object.entries(mine)) { if (w.h) ex[k] = w.h; else delete ex[k]; }
      const text = JSON.stringify(ex);
      if (text !== was || Object.values(mine).some((w) => w.h)) {
        const data = b64(text);
        await call('storeMediaFile', { filename: EX_FILE, data }, 120000);
        const back = (await read(call)) || {};
        if (!Object.entries(mine).every(([k, w]) => (w.h ? back[k] === w.h : !(k in back)))) throw new Error('Anki did not keep the explanations');
        if (mirrorOn()) await Mirror.call('storeMediaFile', { filename: EX_FILE, data });   // the phone's own copy of the file
      }
      for (const [k, w] of Object.entries(mine)) if (wait[k] === w) delete wait[k];   // (one changed again meanwhile keeps waiting)
      await save();
    } catch (e) {
      if (e.badFile && !told) { told = true; toast('Anki’s explanations file can’t be read, so yours are kept on this phone'); }
      throw e;
    } finally { setStatus(); }
  }
  return { count, load, over, put, drop, send };
})();
