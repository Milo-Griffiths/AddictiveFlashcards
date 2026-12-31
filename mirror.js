'use strict';
/* The whole Anki deck, kept on this phone (Settings → Study without Anki → Keep the whole deck on this phone).

   Every card of the deck is downloaded once, then only what changed. While it's on, the app studies from this
   copy, even with no connection, and schedules each answer itself with sched.js: Anki's own FSRS / SM-2 rules,
   with the deck's own settings, checked answer for answer against Anki. The copy lives in its own IndexedDB
   database ('flowcards-mirror', a makeLocal() store from local.js), so it answers the same AnkiConnect requests
   the rest of the app sends.

   Whenever Anki can be reached, sync() first sends back what happened on the phone, then downloads what changed:
   - the true review history: every answer as Anki would have logged it, at the moment it was given;
   - each card's schedule: due date, interval, ease, review and lapse counts, and FSRS memory.
   How depends on the AnkiConnect version on the computer:
   - 'old' (before its 2026 rewrite): setSpecificValueOfCard writes every field of the card, as Anki would have.
   - 'new' (the rewrite, 26.10+): it won't write a card's type, steps or FSRS memory. Due dates go through
     setDueDate, the counts through its metadata edit, and Anki works the FSRS memory out again from the review
     history (moving a card to another deck and back makes it do that). Two things can't be written: for a card
     still in its learning steps the answers go to Anki's history at once, but its schedule stays on the phone until
     it leaves them; and Anki keeps its old "last review"
     time, so if you study that card in Anki before the phone sees it again, Anki counts the days since the
     review before (that one interval comes out a little long).
   A card you also studied in Anki or AnkiDroid since the last sync keeps Anki's schedule; the phone's answers
   still go into its history. */

const Mirror = (() => {
  const DAY = 86400, TEMP_DECK = 'Flow Cards · moving (safe to delete if empty)';
  const EXTRAS = ['_flowcards_explanations.json', '_flowcards_glosses.json', '_flowcards_readings.json'];
  let meta = null, ops = [], conn = { url: '', key: '' }, buriedNow = [], changed = () => {}, made = async () => {}, busy = null, down = false;   // down: Anki didn't answer last time it was asked

  /* ---------- the phone's copy ---------- */
  const hooks = {
    answer: (c, ease, at, ms, col) => answer(c, ease, at, ms, col),
    labels: (c, now) => labels(c, now),
    limits: (d) => {
      const p = d && d.preset;
      return { newLimit: p && p.new ? p.new.perDay ?? 20 : 20, revLimit: p && p.rev ? p.rev.perDay ?? 200 : 200 };
    },
    siblings: () => buriedNow.splice(0),
    saved: () => changed(),
    tagOp: (nids, tags, on) => { if (nids.length && tags.length) { ops.push({ nids, tags, on }); saveMeta().catch(() => {}); } },
    edit: (note) => edit(note),
    add: (note) => add(note),
    del: (nids) => del(nids),
  };
  const L = makeLocal({ db: 'flowcards-mirror', mirror: hooks }), S = L.store;

  async function init() {
    if (meta) return meta;
    const db = await S.open(), t = db.transaction('meta');
    const [m, o] = await Promise.all([S.req(t.objectStore('meta').get('mirror')), S.req(t.objectStore('meta').get('ops'))]);
    meta = m || null; ops = o || [];
    if (meta) S.setRoll(meta.roll ?? 4);
    return meta;
  }
  const saveMeta = () => S.write((s) => { s('meta').put(meta, 'mirror'); s('meta').put(ops, 'ops'); }, ['meta']);

  // Sched's view of a card (its numbers as Anki keeps them; days are this phone's day numbers)
  const toSched = (c) => ({
    id: c.id, type: c.type, queue: c.queue, due: c.queue === 1 ? Math.floor(c.due / 1000) : c.due, ivl: c.ivl || 0,
    factor: c.factor || 0, left: c.left || 0, reps: c.reps || 0, lapses: c.lapses || 0, mem: c.mem || null,
    lrt: c.lr ? Math.floor(c.lr / 1000) : null, decay: c.decay ?? null,
  });
  function optsFor(c, d, at, col) {
    const today = S.dayNo(at);
    return { fsrs: !!meta.fsrs, shortTermWithSteps: !!meta.stws, dr: d.dr || null, today,
      nextDayAt: Math.floor(S.dayStart(today + 1) / 1000), now: Math.floor(at / 1000), revlog: col.revlog.get(c.id) || [] };
  }
  // One answer applied to card c (changed in place), with the history it had: the outcome and its log row
  function step(c, ease, at, ms, d, revlog) {
    const conf = d.preset, today = S.dayNo(at);
    const o = Sched.outcomes(toSched(c), conf, { fsrs: !!meta.fsrs, shortTermWithSteps: !!meta.stws, dr: d.dr || null, today,
      nextDayAt: Math.floor(S.dayStart(today + 1) / 1000), now: Math.floor(at / 1000), revlog })[ease - 1], k = o.card;
    Object.assign(c, {
      type: k.type, queue: k.queue, due: k.queue === 1 ? k.due * 1000 : k.due, ivl: k.ivl, factor: k.factor, left: k.left,
      reps: k.reps, lapses: k.lapses, mem: k.mem, s: k.mem ? k.mem.stability : 0, d: k.mem ? k.mem.difficulty : 0,
      dr: k.dr, decay: k.decay, lr: at, first: c.first || at, dirty: true,
    });
    // Anki caps the time it logs at the deck's "maximum answer seconds"
    const cap = (conf.maxTaken || 60) * 1000;
    // (Anki's own rows carry usn -1 too until AnkiWeb has them, so the phone's unsent answers are marked `mine`)
    const log = { id: at, cid: c.id, usn: -1, mine: 1, ease, ivl: o.log.ivl, lastIvl: o.log.lastIvl, factor: o.log.factor, time: Math.max(0, Math.min(Math.round(ms || 0), cap)), type: o.log.type };
    return { o, log };
  }
  function answer(c, ease, at, ms, col) {
    const d = col.decks[c.did];
    if (!d || !d.preset || !meta) return false;
    const conf = d.preset, before = c.queue;
    const { o, log } = step(c, ease, at, ms, d, col.revlog.get(c.id) || []);
    (col.revlog.get(c.id) || col.revlog.set(c.id, []).get(c.id)).push(log);
    if (o.leeched) {                                          // Anki tags a leech (and suspends it if the deck says so)
      const n = col.notes.get(c.nid);
      if (n && !n.tags.some((t) => t.toLowerCase() === 'leech')) { n.tags.push('leech'); S.write((s) => s('notes').put(n), ['notes']).catch(() => {}); }
      hooks.tagOp([c.nid], ['leech'], true);
    }
    // Anki buries the card's siblings for the rest of the day if the deck says so (only the kinds gathered
    // after the one answered: answering a new card never buries a review)
    const g = { 1: 0, 4: 0, 3: 1, 2: 2, 0: 3 }[before] ?? 9;
    const buryNew = !!(conf.new && conf.new.bury), buryRev = !!(conf.rev && conf.rev.bury) && g <= 2, buryDay = !!conf.buryInterdayLearning && g <= 1;
    if (buryNew || buryRev || buryDay) {
      const today = S.dayNo(at);
      for (const s of col.cards.values()) {
        if (s.nid !== c.nid || s.id === c.id) continue;
        if ((buryNew && s.queue === 0) || (buryRev && s.queue === 2) || (buryDay && s.queue === 3)) { s.bury = today; buriedNow.push(s); }
      }
    }
    return log;
  }
  // what each button would show: 10m, 1d, 3.5mo …
  function labels(c, now) {
    const col = S.col(), d = col && col.decks[c.did];
    if (!d || !d.preset || !meta) return [];
    return Sched.outcomes(toSched(c), d.preset, optsFor(c, d, now, col)).map((o) => S.label(o.secs >= DAY ? { queue: 2, ivl: Math.round(o.secs / DAY) } : { queue: 1, wait: o.secs * 1000 }));
  }

  /* ---------- talking to Anki ---------- */
  const base = () => conn.url.replace(/\/+$/, '');
  const post = Net.post;
  async function legacy(action, params = {}, timeout = 30000) {
    const body = { action, version: 6, params }; if (conn.key) body.key = conn.key;
    const j = await post(base(), body, timeout);
    if (!j || typeof j !== 'object') throw Net.fail('http', "That address answered, but not as AnkiConnect");
    if (j.error) throw Net.fail('anki', typeof j.error === 'string' ? j.error : JSON.stringify(j.error));
    return j.result;
  }
  // the same, asked again if nothing comes back (reading only: see Net.again)
  const read = (action, params, timeout = 60000) => Net.again((ms) => legacy(action, params, ms), timeout);
  const readAll = (list, timeout = 60000) => Net.again((ms) => multi(list, ms), timeout);
  // several actions in one request: [{result} | {error}] (one failing doesn't stop the rest)
  async function multi(list, timeout = 60000) {
    if (!list.length) return [];
    const res = await legacy('multi', { actions: list.map(([action, params]) => ({ action, version: 6, params: params || {} })) }, timeout);
    return res.map((r) => (r && typeof r === 'object' && !Array.isArray(r) && 'error' in r ? r : { result: r, error: null }));
  }
  const must = (r) => { if (r.error) throw Net.fail('anki', String(r.error)); return r.result; };
  let rpcId = 0;
  async function v1(method, params = {}, timeout = 30000) {
    const headers = conn.key ? { Authorization: 'Bearer ' + conn.key } : {};
    const j = await post(base() + '/api/v1', { jsonrpc: '2.0', id: ++rpcId, method, params }, timeout, headers);
    if (!j || j.error || !('result' in j)) throw Net.fail('anki', (j && j.error && (j.error.message || j.error.data || JSON.stringify(j.error))) || 'no answer');
    return j.result;
  }
  const chunks = (a, n) => { const out = []; for (let i = 0; i < a.length; i += n) out.push(a.slice(i, i + n)); return out; };
  async function pool(jobs, n = 3) {
    const out = new Array(jobs.length); let next = 0;
    await Promise.all(Array.from({ length: Math.min(n, jobs.length) }, async () => { while (next < jobs.length) { const i = next++; out[i] = await jobs[i](); } }));
    return out;
  }

  // Which AnkiConnect is on the computer, and what it can write. null: it can't keep a copy in step.
  async function isNew() {
    try {
      const c = await Net.again((ms) => v1('collection.get', {}, ms), 16000);
      if (c && c.scheduler) return { mode: 'new', fsrs: c.scheduler === 'fsrs' };
    } catch (e) { if (e.kind === 'timeout' || e.kind === 'stopped') throw e; }   // no answer says nothing about which one it is
    return null;
  }
  async function detect() {
    const now = await isNew();
    if (now) return now;
    // before the rewrite: setSpecificValueOfCard and insertReviews must both be there (2023 and later)
    const [ver, ins, ids] = await readAll([['version'], ['insertReviews', { reviews: [] }], ['findCards', { query: '-is:new' }]], 16000);
    if (must(ver) < 6 || ins.error) return null;
    const one = (ids.result || [])[0];
    if (one) {
      // asked without warning_check, a protected key is refused before anything is written
      const [sv] = await multi([['setSpecificValueOfCard', { card: one, keys: ['type'], newValues: [0] }]], 8000);
      if (sv.error) return null;
    }
    return { mode: 'old', fsrs: null };
  }

  // Anki's "today" (days since the collection began), from a card due on a known day: `prop:due<=k` asks
  // whether due - today <= k, so a few rounds of 48 questions find it.
  async function ankiToday(card, due) {
    let lo = -200000, hi = 200000;                            // due - today is in (lo, hi]
    while (hi - lo > 1) {
      const step = Math.max(1, Math.ceil((hi - lo) / 48)), ks = [];
      for (let k = lo + step; k < hi; k += step) ks.push(k);
      if (!ks.length) break;
      const res = await readAll(ks.map((k) => ['findCards', { query: `cid:${card} prop:due<=${k}` }]), 20000);
      let nlo = lo, nhi = hi;
      ks.forEach((k, i) => { const yes = (must(res[i]) || []).length > 0; if (yes) nhi = Math.min(nhi, k); else nlo = Math.max(nlo, k); });
      if (nlo === lo && nhi === hi) break;
      lo = nlo; hi = nhi;
    }
    return due - hi;
  }

  /* ---------- download ---------- */
  const firstAt = (log) => { const r = (log || []).find((x) => x.ease > 0); return r ? r.id : 0; };
  const lastAt = (log) => {   // time_of_last_review.sql: Anki's last review when it keeps none on the card
    let t = 0; for (const r of log || []) if (r.ease >= 1 && r.ease <= 4 && (r.type !== 3 || r.factor !== 0) && r.id > t) t = r.id;
    return t;
  };
  const isDayDue = (type, queue, due) => !(type === 0 || queue === 1 || queue === 4 || due > 1e9);

  // Downloads what changed in Anki since last time (everything, the first time or after `full`).
  async function pull(scope, track = () => {}, full = false) {
    const col = await Net.within(L.load());
    track('find', 0, 6);
    const deckMap = await read('deckNamesAndIds', {}, 40000);
    // scope: the deck studied, or several separated by new lines ('' = every deck)
    const scopes = scope ? scope.split('\n') : [];
    const inScope = (name) => !scopes.length || scopes.some((s) => name === s || name.startsWith(s + '::'));
    const deckNames = Object.keys(deckMap).filter(inScope);
    const dq = (s) => `deck:"${s.replace(/[\\"*_]/g, '\\$&')}"`;
    const q = scopes.length === 1 ? dq(scopes[0]) : scopes.length ? '(' + scopes.map(dq).join(' OR ') + ')' : 'deck:*';
    track('find', 1, 6);
    const [idsR, modelsR, fsrsR, statR] = await readAll([
      ['findCards', { query: `${q} -deck:filtered` }],
      ['modelNames'],
      ...(meta.mode === 'old' ? [['findCards', { query: 'prop:s>0' }]] : [['version']]),
      ['findCards', { query: '-is:new' }],
    ], 60000);
    const ids = must(idsR);
    // FSRS on? The new AnkiConnect says; with the old one, FSRS keeps a memory on every reviewed card
    if (meta.mode === 'new') {
      try { const c = await v1('collection.get', {}, 8000); meta.fsrs = c.scheduler === 'fsrs'; } catch {}
      try { const t = await v1('statistics.getToday', {}, 8000); const h = new Date(t.nextDayAt).getHours(); if (Number.isFinite(h)) meta.roll = h; } catch {}
    } else {
      const withMem = fsrsR.error ? [] : fsrsR.result || [];
      meta.fsrs = withMem.length > 0 ? true : (statR.result || []).length > 0 ? false : null;
    }
    S.setRoll(meta.roll ?? 4);
    // deck presets (one per deck: Anki's own settings for it)
    track('find', 2, 6);
    const presets = await readAll(deckNames.map((name) => ['getDeckConfig', { deck: name }]), 60000);
    const decks = {};
    deckNames.forEach((name, i) => {
      const p = presets[i].result;
      if (p && typeof p === 'object' && p.new) decks[deckMap[name]] = { id: deckMap[name], name, preset: p, dr: null };
    });
    if (meta.fsrs == null) meta.fsrs = Object.values(decks).some((d) => (d.preset.fsrsParams6 || d.preset.fsrsParams5 || d.preset.fsrsWeights || []).length > 0);
    const deckOf = (name) => { const d = Object.values(decks).find((x) => x.name === name); return d ? d.id : null; };

    // which cards and notes changed
    const have = col.cards, wanted = new Set(ids);
    const gone = [...have.keys()].filter((id) => !wanted.has(id));
    const cm = new Map();
    track('find', 3, 6);
    for (const part of chunks(ids, 2000)) for (const r of await read('cardsModTime', { cards: part }, 60000)) if (r && r.cardId) cm.set(r.cardId, r.mod);
    let todo = full ? ids.slice() : ids.filter((id) => { const c = have.get(id); return !c || c.amod !== cm.get(id) || !col.decks[c.did] || CardSound.marked({ question: c.q, answer: c.a }); });
    track('find', 4, 6);
    const nids = [...new Set([...have.values()].filter((c) => wanted.has(c.id)).map((c) => c.nid))], nm = new Map();
    for (const part of chunks(nids, 2000)) for (const r of await read('notesModTime', { notes: part }, 60000)) if (r && r.noteId) nm.set(r.noteId, r.mod);
    const noteChanged = new Set(nids.filter((n) => { const x = col.notes.get(n); return !x || x.amod !== nm.get(n); }));
    track('find', 5, 6);
    // a note type's templates changed (findModelsByName carries its mod time): its cards look different
    const modelMods = {}, modelFull = {};
    try { for (const m of await read('findModelsByName', { modelNames: must(modelsR) }, 30000)) if (m && m.name) { modelMods[m.name] = m.mod; modelFull[m.name] = m; } } catch {}
    // the templates, so a card edited on the phone can be drawn again there before Anki has the change
    const tmplsOf = (name, prev) => { const m = modelFull[name]; return m && Array.isArray(m.tmpls) ? m.tmpls.map((t) => ({ name: t.name, ord: t.ord, qfmt: t.qfmt || '', afmt: t.afmt || '' })) : (prev && prev.tmpls) || []; };
    const typeOf = (name, prev) => (modelFull[name] && modelFull[name].type != null ? modelFull[name].type : (prev && prev.type) || 0);
    const modelChanged = new Set(Object.keys(modelMods).filter((n) => col.models[n] && col.models[n].amod !== modelMods[n]));
    const todoSet = new Set(todo);
    for (const c of have.values()) if (wanted.has(c.id) && !todoSet.has(c.id) && (noteChanged.has(c.nid) || modelChanged.has((col.notes.get(c.nid) || {}).mid))) { todo.push(c.id); todoSet.add(c.id); }
    // a card still waiting to go to Anki keeps the phone's schedule (push decides what happens to it)
    todo = todo.filter((id) => { const c = have.get(id); return !c || !c.dirty || c.amod !== cm.get(id); });

    // download them: content and schedule, their notes, history and (new AnkiConnect) FSRS memory
    const fields = meta.mode === 'new' ? { fields: ['cardId', 'note', 'deckName', 'modelName', 'css', 'ord', 'type', 'queue', 'due', 'interval', 'factor', 'reps', 'lapses', 'left', 'mod', 'question', 'answer', 'flags', 'fields'] } : {};
    // Each batch is saved as it arrives. If the phone locks, the app closes or Anki goes quiet half way, the next sync
    // carries on from there: a card saved with Anki's own modification time isn't asked for again. What says a note or
    // a note type is up to date (its `amod`) is only moved on at the end, so its other cards aren't forgotten.
    const models = { ...col.models }, busyCards = new Set(todo.filter((id) => (have.get(id) || {}).dirty)), putIds = new Set(), sounds = {};
    let done = 0, offP = null, saved = 0;
    const dayIn = (d) => (meta.offset == null ? null : d + meta.offset);
    // today's day number in Anki, to turn its due days into this phone's (from the first card due on a known day)
    const placeDays = (rows) => {
      if (offP || (meta.offsetDay === S.dayNo() && meta.offset != null)) return offP;
      const live = rows.find((r) => r.queue === 2 || r.queue === 3);
      if (live) offP = ankiToday(live.cardId || live.id, live.cardId ? live.due : live.adue).then((t) => { meta.offset = S.dayNo() - t; meta.offsetDay = S.dayNo(); }).catch((e) => { offP = null; throw e; });
      return offP;
    };
    const noteRow = (n, last) => {
      const flds = Object.entries(n.fields || {}).sort((a, b) => a[1].order - b[1].order), old = col.notes.get(n.noteId);
      const amod = nm.get(n.noteId) ?? n.mod ?? null;
      if (n.modelName && !models[n.modelName]) models[n.modelName] = { id: n.modelName, name: n.modelName, css: '', amod: modelMods[n.modelName] ?? null, type: typeOf(n.modelName), flds: flds.map(([k]) => k), tmpls: tmplsOf(n.modelName) };
      return { id: n.noteId, guid: '', mid: n.modelName, flds: flds.map(([, v]) => v.value), tags: n.tags || [], amod: last || !old ? amod : old.amod };
    };
    // the decks first: a card is only any use with its deck
    await Net.within(S.write((s) => { s('meta').put({ ...col.decks, ...decks }, 'decks'); s('meta').put(meta, 'mirror'); }, ['meta']));
    async function save(rows, notes, logs, mems) {
      await placeDays(rows);
      const putCards = [], dropLogs = [], putLogs = [], putNotes = [...notes.values()].map((n) => noteRow(n, false));
      for (const r of rows) {
        const did = deckOf(r.deckName); if (did == null) continue;
        const old = have.get(r.cardId), log = logs.get(r.cardId) || [], m = mems.get(r.cardId);
        if (old && old.dirty && !busyCards.has(old.id)) continue;   // answered on the phone while this was on its way
        const unsent = old ? (col.revlog.get(old.id) || []).filter((x) => x.mine) : [];
        const dayDue = isDayDue(r.type, r.queue, r.due);
        if (r.modelName) models[r.modelName] = { ...(models[r.modelName] || {}), id: r.modelName, name: r.modelName, css: r.css || '', amod: modelChanged.has(r.modelName) ? col.models[r.modelName].amod : modelMods[r.modelName] ?? null, type: typeOf(r.modelName, models[r.modelName]),
          flds: r.fields ? Object.entries(r.fields).sort((a, b) => a[1].order - b[1].order).map(([k]) => k) : (models[r.modelName] || {}).flds || [], tmpls: tmplsOf(r.modelName, models[r.modelName]) };
        const allLog = [...log, ...unsent.filter((u) => !log.some((x) => x.id === u.id))].sort((a, b) => a.id - b.id);
        // The FSRS memory. A card the phone just sent keeps the phone's own: exactly what Anki would hold had you
        // studied it there (the new AnkiConnect can't write it, so Anki works its own out again from the history,
        // as it does whenever its FSRS settings change: a hair different). Otherwise Anki's: the new AnkiConnect
        // reports it; the old one can't, and then (as in Anki) sched.js works it out from the review history.
        const mem = old && old.wrote ? old.mem : m ? m.mem : old && old.amod === r.mod ? old.mem : null;
        putCards.push({
          id: r.cardId, nid: r.note, did, ord: r.ord, type: r.type, queue: r.queue,
          due: r.queue === 1 || (!dayDue && r.type !== 0) ? r.due * 1000 : dayDue ? dayIn(r.due) : r.due, adue: dayDue ? r.due : null,
          ivl: r.interval || 0, factor: r.factor || 0, left: r.left || 0, reps: r.reps || 0, lapses: r.lapses || 0, flags: r.flags || 0,
          mem, s: mem ? mem.stability : 0, d: mem ? mem.difficulty : 0, dr: m ? m.dr ?? null : null, decay: null,
          lr: lastAt(allLog) || 0, first: firstAt(allLog) || 0, q: r.question, a: r.answer, amod: r.mod,
          dirty: false, susp: false, bury: old ? old.bury : undefined, ans: old ? old.ans : undefined,
        });
        putIds.add(r.cardId);
        dropLogs.push(...(col.revlog.get(r.cardId) || []).filter((x) => !x.mine).map((x) => x.id));
        putLogs.push(...log);
      }
      await Net.within(S.write((s) => {
        for (const id of dropLogs) s('revlog').delete(id);
        for (const r of putLogs) s('revlog').put(r);
        for (const n of putNotes) s('notes').put(n);
        for (const c of putCards) s('cards').put(c);
        s('meta').put(models, 'models'); s('meta').put(meta, 'mirror');
      }, ['cards', 'notes', 'revlog', 'meta']));
      saved += putCards.length;
    }
    async function fetchPart(part) {
      const rows = [], notes = new Map(), logs = new Map(), mems = new Map();
      const ask = [
        ['cardsInfo', { cards: part, ...fields }],
        ['notesInfo', { query: 'cid:' + part.join(',') }],
        ['getReviewsOfCards', { cards: part }],
      ];
      let got;
      // a slow computer that can't manage a hundred cards in time may manage fifty
      try { got = await multi(ask, part.length > 25 ? 30000 : 60000); } catch (e) {
        if (e.kind === 'timeout' && part.length > 12) { const h = part.length >> 1; await fetchPart(part.slice(0, h)); return fetchPart(part.slice(h)); }
        if (e.kind !== 'timeout' && e.kind !== 'network' && e.kind !== 'http') throw e;
        got = await readAll(ask, 60000);
      }
      const [ci, ni, rv] = got;
      rows.push(...must(ci).filter((r) => r && r.cardId));
      for (const n of must(ni)) if (n && n.noteId) notes.set(n.noteId, n);
      const rv1 = must(rv) || {};
      for (const [id, list] of Object.entries(rv1)) logs.set(+id, (list || []).map((r) => ({ id: r.id, cid: +id, usn: r.usn, ease: r.ease, ivl: r.ivl, lastIvl: r.lastIvl, factor: r.factor, time: r.time, type: r.type })));
      if (meta.mode === 'new' && meta.fsrs) {
        const got = await Net.again((ms) => v1('cards.getMany', { ids: part.map(String) }, ms), 60000);
        for (const it of got.items || []) {
          const r = it.result; if (!r) continue;
          const m = r.scheduling && r.scheduling.fsrsMemory;
          mems.set(+r.id, { mem: m ? { stability: m.stabilityDays, difficulty: m.difficulty } : null, dr: r.scheduling ? r.scheduling.desiredRetention : null });
        }
      }
      // the file names of the cards' sounds, from their templates (cardsound.js)
      await CardSound.resolve(rows, async (names) => {
        const want = names.filter((n) => !(n in sounds));
        if (want.length) { const res = await readAll(want.map((modelName) => ['modelTemplates', { modelName }]), 30000); want.forEach((n, i) => { sounds[n] = res[i].result ? Object.values(res[i].result) : null; }); }
        const out = {}; for (const n of names) if (sounds[n]) out[n] = sounds[n];
        return out;
      });
      await save(rows, notes, logs, mems);
      done += part.length; track('cards', done, todo.length);
    }
    track('cards', 0, todo.length);
    try {
      await pool(chunks(todo, 100).map((part) => () => fetchPart(part)), 2);
      if (!offP) await placeDays([...have.values()].filter((c) => !c.dirty && c.adue != null && wanted.has(c.id)));
      // notes whose text or tags changed: marked as up to date now that all their cards are here
      const last = [];
      for (const part of chunks([...noteChanged], 200)) for (const n of await read('notesInfo', { notes: part }, 60000)) if (n && n.noteId) last.push(noteRow(n, true));
      for (const [name, m] of Object.entries(models)) if (modelFull[name]) { m.tmpls = tmplsOf(name, m); m.type = typeOf(name, m); m.amod = modelMods[name]; }
      const keepNotes = new Set([...have.values()].filter((c) => wanted.has(c.id)).map((c) => c.nid));
      const goneNotes = [...new Set(gone.map((id) => have.get(id).nid))].filter((n) => !keepNotes.has(n));
      await Net.within(S.write((s) => {
        for (const id of gone) { s('cards').delete(id); for (const r of col.revlog.get(id) || []) s('revlog').delete(r.id); }
        for (const id of goneNotes) s('notes').delete(id);
        for (const n of last) s('notes').put(n);
        s('meta').put(models, 'models'); s('meta').put(decks, 'decks');
        s('meta').put(meta, 'mirror'); s('meta').put(ops, 'ops');
      }, ['cards', 'notes', 'revlog', 'meta']));
    } finally { S.forget(); }                                 // read afresh next time, also when it was cut off half way
    // cards whose due day couldn't be placed yet (no card in Anki was due on a known day): place them now
    if (meta.offset != null) {
      const c2 = await L.load(), fix = [...c2.cards.values()].filter((c) => c.adue != null && c.due == null);
      if (fix.length) { for (const c of fix) c.due = c.adue + meta.offset; await S.write((s) => { for (const c of fix) s('cards').put(c); }, ['cards']); }
    }
    await keepEdits();
    return { cards: ids.length, downloaded: saved, removed: gone.length };
  }

  // pictures the cards show, and Flow Cards' own explanation files, kept with the copy
  async function pullMedia(track = () => {}, extras = true) {
    const col = await L.load(), db = await S.open();
    const have = new Set(await S.req(db.transaction('media').objectStore('media').getAllKeys()));
    const names = new Set(), re = /<img\b[^>]*?\bsrc=(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi;
    for (const c of col.cards.values()) for (const h of [c.q, c.a]) { let m; while ((m = re.exec(h || ''))) { const v = m[1] ?? m[2] ?? m[3]; if (!/^(https?:|data:)/i.test(v)) names.add(v); }
      for (const n of CardSound.names(h)) names.add(n); }
    const want = [...names].filter((n) => !have.has(n)).concat(extras ? EXTRAS : []);
    let done = 0;
    track('media', 0, want.length);
    await pool(chunks(want, 20).map((part) => async () => {
      const res = await readAll(part.map((filename) => ['retrieveMediaFile', { filename }]), 90000);
      const put = [];
      part.forEach((name, i) => {
        const b64 = res[i].result; if (!b64) return;
        const bin = atob(b64), bytes = new Uint8Array(bin.length);
        for (let j = 0; j < bin.length; j++) bytes[j] = bin.charCodeAt(j);
        put.push([name, new Blob([bytes])]);
      });
      if (put.length) await S.write((s) => { for (const [n, b] of put) s('media').put(b, n); }, ['media']);
      done += part.length; track('media', done, want.length);
    }), 2);
  }

  /* ---------- upload ---------- */
  const rowOf = (r) => [r.id, r.cid, -1, r.ease, r.ivl, r.lastIvl, r.factor, r.time || 0, r.type];
  // review history in: all in one go, or one by one (a clash with an id already in Anki moves this one on a millisecond)
  async function sendRows(rows) {
    if (!rows.length) return;
    try { await legacy('insertReviews', { reviews: rows.map(rowOf) }, 120000); return; } catch (e) { if (e.kind === 'stopped') throw e; console.warn('history in one go failed, sending one by one', e); }
    // Anki may have taken them already (its answer got lost, or the last sync was cut off after this step): never log one twice
    const there = new Set(), cids = [...new Set(rows.map((r) => r.cid))];
    for (const part of chunks(cids, 200)) for (const [cid, list] of Object.entries((await read('getReviewsOfCards', { cards: part }, 60000)) || {})) for (const x of list || []) there.add(cid + ':' + x.id + ':' + x.ease);
    rows = rows.filter((r) => !there.has(r.cid + ':' + r.id + ':' + r.ease));
    for (const r of rows) {
      let ok = false;
      for (let k = 0; k < 20 && !ok; k++) {
        try { await legacy('insertReviews', { reviews: [rowOf({ ...r, id: r.id + k })] }, 30000); ok = true; if (k) r.id += k; } catch (e) { if (k === 19) throw e; }
      }
    }
  }
  async function homeBack() {
    if (!meta.moving) return;
    const by = {};
    for (const [id, name] of Object.entries(meta.moving)) (by[name] = by[name] || []).push(+id);
    for (const [name, cards] of Object.entries(by)) await legacy('changeDeck', { cards, deck: name }, 60000);
    meta.moving = null; await saveMeta();
    try { if (!(await legacy('findCards', { query: `deck:"${TEMP_DECK}"` })).length) await legacy('deleteDecks', { decks: [TEMP_DECK], cardsToo: true }, 30000); } catch {}
  }
  // Sends the phone's answers, suspensions and tags to Anki. Returns how many cards it wrote.
  async function push() {
    const col = await Net.within(L.load());
    await homeBack();                                         // a sync cut off half way: put cards back in their decks
    await sendNotes();                                        // cards deleted and added on the phone
    const dirty = [...col.cards.values()].filter((c) => c.dirty || c.susp || (col.revlog.get(c.id) || []).some((r) => r.mine));
    if (!dirty.length && !ops.length) return 0;
    if (!dirty.length && !ops.some((o) => o.nids)) { await sendEdits(); return 0; }
    const mods = new Map();
    for (const part of chunks(dirty.map((c) => c.id), 2000)) for (const r of await read('cardsModTime', { cards: part }, 60000)) if (r && r.cardId) mods.set(r.cardId, r.mod);
    const today = S.dayNo(), sent = [], rows = [], review = [], fsrsMove = [], suspend = [], unsuspend = [], held = [];
    for (const c of dirty) {
      const unsent = (col.revlog.get(c.id) || []).filter((r) => r.mine);
      if (!mods.has(c.id)) { sent.push({ c, rows: unsent, drop: true }); continue; }       // deleted in Anki
      if (mods.get(c.id) !== c.amod) { rows.push(...unsent); sent.push({ c, rows: unsent }); continue; }   // studied in Anki too: Anki's schedule stays
      if (!unsent.length && !c.dirty) { (c.queue === -1 ? suspend : unsuspend).push(c.id); sent.push({ c, rows: [] }); continue; }
      // In its steps: its answers go into Anki's history now, its schedule once it leaves them (`dirty` till then)
      if (stepping(c)) {
        if (unsent.length || c.susp) held.push({ c, rows: unsent, susp: c.susp });
        rows.push(...unsent); if (c.susp) (c.queue === -1 ? suspend : unsuspend).push(c.id);
        continue;
      }
      rows.push(...unsent); review.push(c); sent.push({ c, rows: unsent });
    }
    // 1. the review history (before the memory is worked out from it)
    await sendRows(rows);
    // 2. the schedule
    if (meta.mode === 'old') {
      const acts = [];
      for (const c of review) {
        const dueA = c.queue === 1 ? Math.floor(c.due / 1000) : c.type === 0 ? c.due : meta.offset != null ? c.due - meta.offset : null;
        if (dueA == null) acts.push(['setDueDate', { cards: [c.id], days: String(Math.max(0, c.due - today)) }]);
        const keys = ['type', 'queue', 'ivl', 'factor', 'left', 'reps', 'lapses', 'memory_state', 'last_review_time', 'desired_retention', 'decay'];
        const vals = [c.type, c.queue, c.ivl, c.factor, c.left, c.reps, c.lapses, c.mem ? { stability: c.mem.stability, difficulty: c.mem.difficulty } : null, Math.floor(c.lr / 1000), c.dr ?? null, c.decay ?? null];
        if (dueA != null) { keys.push('due'); vals.push(dueA); }
        acts.push(['setSpecificValueOfCard', { card: c.id, keys, newValues: vals, warning_check: true }]);
      }
      for (const part of chunks(acts, 50)) for (const r of await multi(part, 120000)) { const v = must(r); if (Array.isArray(v) && v[0] !== true) throw new Error('Anki refused a card: ' + JSON.stringify(v[0])); }
    } else {
      const byDays = {};
      for (const c of review) (byDays[Math.max(0, c.due - today)] = byDays[Math.max(0, c.due - today)] || []).push(c.id);
      const acts = Object.entries(byDays).map(([n, cards]) => ['setDueDate', { cards, days: String(n) }]);
      for (const c of review) {
        const keys = ['ivl', 'reps', 'lapses'], vals = [c.ivl, c.reps, c.lapses];
        if (c.factor >= 1300) { keys.push('factor'); vals.push(c.factor); }
        acts.push(['setSpecificValueOfCard', { card: c.id, keys, newValues: vals, warning_check: true }]);
        if (meta.fsrs) fsrsMove.push(c);
      }
      for (const part of chunks(acts, 50)) for (const r of await multi(part, 120000)) { const v = must(r); if (Array.isArray(v) && v[0] !== true) throw new Error('Anki refused a card: ' + JSON.stringify(v[0])); }
      // FSRS memory: moving a card makes Anki work it out again from the history (that now has these answers)
      if (fsrsMove.length) {
        meta.moving = {};
        for (const c of fsrsMove) meta.moving[c.id] = (col.decks[c.did] || {}).name;
        await saveMeta();
        await legacy('createDeck', { deck: TEMP_DECK }, 30000);
        await legacy('changeDeck', { cards: fsrsMove.map((c) => c.id), deck: TEMP_DECK }, 60000);
        await homeBack();
      }
    }
    for (const c of review) if (c.queue === -1) suspend.push(c.id);           // a leech the deck suspends (setDueDate un-suspends)
    if (suspend.length) await legacy('suspend', { cards: suspend }, 60000);
    if (unsuspend.length) await legacy('unsuspend', { cards: unsuspend }, 60000);
    // (suspending one that stays here changed it in Anki: that's the phone's doing, not a review there)
    const touched = held.filter((h) => h.susp).map((h) => h.c.id), amods = new Map();
    if (touched.length) for (const r of await read('cardsModTime', { cards: touched }, 60000)) if (r && r.cardId) amods.set(r.cardId, r.mod);
    // 3. card edits, then tags (leech, reports and flags made on the phone)
    await sendEdits();
    const tagOps = ops.filter((o) => o.nids);
    for (const o of tagOps) await legacy(o.on ? 'addTags' : 'removeTags', { notes: o.nids, tags: o.tags.join(' ') }, 60000);
    // done: mark it all as sent
    const pushed = new Set();
    await S.write((s) => {
      for (const { c, rows: rs, drop } of sent) {
        if (drop) { s('cards').delete(c.id); for (const r of col.revlog.get(c.id) || []) s('revlog').delete(r.id); continue; }
        for (const r of rs) { delete r.mine; s('revlog').put(r); }
        c.dirty = false; c.susp = false; c.amod = -1;           // read back from Anki on this sync's download
        c.wrote = review.includes(c);
        s('cards').put(c); pushed.add(c.id);
      }
      for (const { c, rows: rs, susp } of held) {
        for (const r of rs) { delete r.mine; s('revlog').put(r); }
        if (susp) { c.susp = false; if (amods.has(c.id)) c.amod = amods.get(c.id); s('cards').put(c); }
        pushed.add(c.id);
      }
      ops = ops.filter((o) => !tagOps.includes(o)); s('meta').put(ops, 'ops');
    }, ['cards', 'revlog', 'meta']);
    S.forget();
    return pushed.size;
  }

  /* ---------- note edits ---------- */
  // An edit shows on the phone at once (the note, and its cards drawn again from their note type's templates)
  // and waits in `ops` as {edit: noteId, fields, at, base} until Anki has it: sent straight away when Anki can be
  // reached, otherwise at the next sync. base: the note's modification time in Anki when it was edited, to
  // tell whether Anki changed it too.
  const editsOf = () => ops.filter((o) => o.edit);
  function drawNote(col, nid, before) {
    const n = col.notes.get(nid), m = n && col.models[n.mid];
    if (!n) return [];
    const names = (m && m.flds) || [], cards = [...col.cards.values()].filter((c) => c.nid === nid);
    for (const c of cards) {
      // Anki's drawing starts with the note type's styles: keep them
      const style = (/^\s*<style>[\s\S]*?<\/style>/.exec(c.q || '') || [''])[0];
      if (m && m.tmpls && m.tmpls.length) {
        const q0 = c.q, a0 = c.a; c.q = null; c.a = null;
        try { const r = S.render(c); c.q = style + r.question; c.a = style + r.answer; } catch { c.q = q0; c.a = a0; }
      } else if (before) {
        // no templates on the phone yet: swap each changed field's old text for the new
        names.forEach((k, i) => {
          const was = before[i] || '', now = n.flds[i] || '';
          if (was && was !== now) { c.q = String(c.q || '').split(was).join(now); c.a = String(c.a || '').split(was).join(now); }
        });
      }
    }
    return cards;
  }
  // the edit on the phone's copy (no Anki needed)
  function editHere(col, note, at) {
    const n = col.notes.get(+note.id);
    if (!n) throw new Error('note was not found');
    const names = (col.models[n.mid] || { flds: [] }).flds, before = n.flds.slice(), flds = n.flds.slice();
    for (const [k, v] of Object.entries(note.fields || {})) {
      const i = names.indexOf(k);
      if (i < 0) throw new Error(`field ${k} was not found`);
      flds[i] = String(v);
    }
    n.flds = flds;
    const cards = drawNote(col, n.id, before);
    const was = ops.find((o) => o.edit === n.id);
    if (was) { Object.assign(was.fields, note.fields); was.at = at; }
    else ops.push({ edit: n.id, fields: { ...note.fields }, at, base: n.amod ?? null });
    return { n, cards };
  }
  async function edit(note) {
    const col = await L.load(), { n, cards } = editHere(col, note, Date.now());
    await S.write((s) => { s('notes').put(n); for (const c of cards) s('cards').put(c); s('meta').put(ops, 'ops'); }, ['notes', 'cards', 'meta']);
    changed();
    let sent = false;
    if (conn.url && !busy && !down) { try { sent = (await sendEdits([n.id], 8000)).includes(n.id); } catch {} }
    return { sent };
  }
  // Sends waiting edits (all, or these notes'). If Anki changed the note too since, the newer change wins.
  // Returns the notes now settled; an edit Anki didn't take (the note open in its Browse window) keeps waiting.
  async function sendEdits(only = null, timeout = 30000) {
    const list = editsOf().filter((o) => !only || only.includes(o.edit));
    if (!list.length) return [];
    const mods = new Map();
    for (const r of await legacy('notesModTime', { notes: list.map((o) => o.edit) }, timeout)) if (r && r.noteId) mods.set(r.noteId, r.mod);
    const done = [], send = [];
    for (const o of list) {
      if (!mods.has(o.edit)) { done.push(o.edit); continue; }                       // deleted in Anki
      const m = mods.get(o.edit);
      if (o.base != null && m !== o.base && m * 1000 > o.at) { done.push(o.edit); continue; }   // Anki's is newer
      send.push(o);
    }
    if (send.length) {
      const res = await multi(send.map((o) => ['updateNoteFields', { note: { id: o.edit, fields: o.fields } }]), timeout);
      const info = await legacy('notesInfo', { notes: send.map((o) => o.edit) }, timeout);
      send.forEach((o, i) => {
        const f = (info[i] && info[i].fields) || {};
        if (!res[i].error && Object.entries(o.fields).every(([k, v]) => f[k] && f[k].value === v)) done.push(o.edit);
        // Anki took it but keeps the text a little differently: stop after a few goes rather than wait forever
        else if (!res[i].error && (o.tries = (o.tries || 0) + 1) >= 3) done.push(o.edit);
      });
    }
    const settled = new Set(done);
    ops = ops.filter((o) => !(o.edit && settled.has(o.edit) && list.includes(o)));
    await saveMeta();
    // read back from Anki on the next download (its own drawing of the cards)
    if (done.length) {
      const col = await L.load(), put = [];
      for (const nid of done) { const n = col.notes.get(nid); if (n) { n.amod = -1; put.push(n); } }
      await S.write((s) => { for (const n of put) s('notes').put(n); }, ['notes']);
    }
    changed();
    return done;
  }
  // after a download: edits still waiting stay on the phone's copy
  async function keepEdits() {
    const list = editsOf();
    if (!list.length) return;
    const col = await L.load(), put = new Set(), cards = new Set();
    for (const o of list) {
      const n = col.notes.get(o.edit); if (!n) continue;
      const names = (col.models[n.mid] || { flds: [] }).flds, before = n.flds.slice();
      for (const [k, v] of Object.entries(o.fields)) { const i = names.indexOf(k); if (i >= 0) n.flds[i] = String(v); }
      put.add(n); for (const c of drawNote(col, n.id, before)) cards.add(c);
    }
    await S.write((s) => { for (const n of put) s('notes').put(n); for (const c of cards) s('cards').put(c); }, ['notes', 'cards']);
  }

  /* ---------- new and deleted notes ---------- */
  // A deleted note goes from the phone's copy at once (with its cards and their history) and waits in `ops` as
  // {del: noteId, at}. A new note waits as {add: key, note: {deckName, modelName, fields, tags}, ex, at}: it isn't on
  // the phone's copy until Anki has made it, so its cards (with Anki's own ids) come down with the next download.
  // Both are sent straight away when Anki can be reached, otherwise at the next sync, before anything else.
  async function add(note) {
    const col = await L.load();
    const m = note && Object.values(col.models).find((x) => x.name === note.modelName);
    if (!m) throw new Error('model was not found: ' + (note && note.modelName));
    const fields = {}; for (const f of m.flds) fields[f] = String((note.fields || {})[f] ?? '');
    if (!fields[m.flds[0]] || !fields[m.flds[0]].replace(/<[^>]*>|&nbsp;|\s/g, '')) throw new Error('cannot create note because it is empty');
    const tags = (Array.isArray(note.tags) ? note.tags : String(note.tags || '').split(/\s+/)).filter(Boolean);
    const o = { add: 'n' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7), note: { deckName: note.deckName, modelName: m.name, fields, tags }, at: Date.now(), ...(note.explanation ? { ex: note.explanation } : {}) };
    ops.push(o); await saveMeta(); changed();
    let sent = false;
    if (conn.url && !busy && !down) { try { sent = (await sendNotes([o.add], 8000)).includes(o.add); } catch {} }
    return { sent };
  }
  async function del(nids) {
    const col = await L.load(), gone = new Set(nids), at = Date.now();
    const cards = [...col.cards.values()].filter((c) => gone.has(c.nid));
    // edits and tags still waiting for these notes have nothing to go to now
    ops = ops.filter((o) => !(o.edit && gone.has(o.edit)));
    for (const o of ops) if (o.nids) o.nids = o.nids.filter((n) => !gone.has(n));
    ops = ops.filter((o) => !o.nids || o.nids.length);
    for (const nid of gone) ops.push({ del: nid, at });
    await S.write((s) => {
      for (const id of gone) s('notes').delete(id);
      for (const c of cards) { s('cards').delete(c.id); for (const r of col.revlog.get(c.id) || []) s('revlog').delete(r.id); }
      s('meta').put(ops, 'ops');
    }, ['notes', 'cards', 'revlog', 'meta']);
    for (const id of gone) col.notes.delete(id);
    for (const c of cards) { col.cards.delete(c.id); col.revlog.delete(c.id); }
    changed();
    let sent = false;
    if (conn.url && !busy && !down) { try { const done = await sendNotes(nids, 8000); sent = nids.every((n) => done.includes(n)); } catch {} }
    return { sent };
  }
  // Sends waiting deletions and new notes (all, or these: note ids / add keys). Returns those Anki now has.
  async function sendNotes(only = null, timeout = 30000) {
    const list = ops.filter((o) => (o.add || o.del) && (!only || only.includes(o.add || o.del)));
    if (!list.length) return [];
    const done = new Set();
    const dels = list.filter((o) => o.del);
    if (dels.length) { await legacy('deleteNotes', { notes: dels.map((o) => o.del) }, timeout); for (const o of dels) done.add(o); }
    const adds = list.filter((o) => o.add);
    if (adds.length) {
      // the deck is made first if it isn't there (createDeck leaves one that is alone)
      const res = await multi(adds.flatMap((o) => [['createDeck', { deck: o.note.deckName }], ['addNote', { note: { ...o.note, options: { allowDuplicate: true } } }]]), timeout);
      for (const [i, o] of adds.entries()) {
        const r = res[2 * i + 1];
        if (!r.error && r.result) { if (o.ex) await made(r.result, o.ex); done.add(o); }   // its explanation is kept by note id, known only now
        // Anki keeps refusing it (its note type gone, say): stop after a few syncs rather than hold the rest up
        else if ((o.tries = (o.tries || 0) + 1) >= 5) { console.warn('Anki would not add a card', o.note, r.error); done.add(o); }
      }
    }
    ops = ops.filter((o) => !done.has(o));
    await saveMeta();
    changed();
    return [...done].map((o) => o.add || o.del);
  }

  /* ---------- the whole sync ---------- */
  // scopes are deck names, one a line ('' = every deck); a deck holds its subdecks
  const within = (a, b) => !b || (!!a && a.split('\n').every((x) => b.split('\n').some((y) => x === y || x.startsWith(y + '::'))));
  function widen(have, want) {
    if (within(want, have)) return have;
    if (!want) return '';
    const all = [...new Set([...have.split('\n'), ...want.split('\n')])];
    return all.filter((x) => !all.some((y) => x !== y && x.startsWith(y + '::'))).join('\n');
  }
  // Sends, then downloads. Throws if Anki can't be reached or can't keep a copy in step (then nothing changed).
  function sync(opts = {}) { return busy || (busy = run(opts).finally(() => { busy = null; })); }
  let asked = false;   // which AnkiConnect it is has been asked since the app opened
  async function run({ url, key, scope = '', track = () => {}, full = false, media = true, extras = true, pullCards = true }) {
    await init();
    conn = { url, key: key || '' };
    // Another deck picked: the copy grows to hold it too, and keeps the ones it has, so you can go back and forth
    // between them with Anki out of reach. Nothing here is lost or downloaded twice.
    if (meta && meta.url === url) scope = widen(meta.scope || '', scope);
    // AnkiConnect may have been updated since (Anki updates add-ons by itself), and the two versions are written to differently
    if (meta && meta.url === url && !asked) { const now = await isNew(); if (now ? meta.mode !== 'new' : meta.mode !== 'old') { const k = now || await detect(); if (k) { meta.mode = k.mode; await saveMeta(); } } asked = true; }
    if (!meta || meta.url !== url || full) {
      const kind = await detect();
      if (!kind) throw new Error('unsupported');
      const fresh = !meta || meta.url !== url;
      if (fresh && meta) await push();                        // if it can't be sent, the old copy stays
      if (fresh) await wipe();
      meta = { ...(meta || {}), mode: kind.mode, fsrs: kind.fsrs, url, scope, roll: (meta && meta.roll) ?? 4, offset: fresh ? null : meta.offset, offsetDay: fresh ? null : meta.offsetDay, moving: fresh ? null : meta.moving };
      await saveMeta();
    }
    track('send', 0, 1);
    const sent = await push();
    if (!pullCards && meta.syncedAt) return { sent, pulled: false };
    const got = await pull(scope, track, full);
    meta.scope = scope;
    meta.syncedAt = Date.now(); await saveMeta();             // the cards are all here: pictures that fail now come next time
    if (media) { try { await pullMedia(track, extras); got.media = true; } catch (e) { if (e.kind === 'stopped') throw e; console.warn('pictures cut short', e); got.media = false; } }
    return { ...got, sent, pulled: true };
  }
  async function wipe() {
    await S.write((s) => { for (const st of ['cards', 'notes', 'revlog', 'media']) s(st).clear(); s('meta').clear(); }, ['cards', 'notes', 'revlog', 'media', 'meta']);
    S.forget(); ops = []; meta = null;
  }
  // a card in its learning steps, which today's AnkiConnect can't write into Anki
  const stepping = (c) => !!meta && meta.mode === 'new' && (c.type === 1 || c.type === 3);
  // What's still to send, by kind. `steps` isn't: those answers are in Anki, and only the card's next date is to come,
  // when it leaves its learning steps.
  async function waitingFor() {
    const w = { answers: 0, edits: 0, notes: 0, tags: 0, steps: 0 };
    try {
      const col = await L.load();
      for (const c of col.cards.values()) {
        if (!c.dirty && !c.susp) continue;
        if (!c.susp && stepping(c) && !(col.revlog.get(c.id) || []).some((r) => r.mine)) w.steps++; else w.answers++;
      }
      for (const o of ops) w[o.edit ? 'edits' : o.nids ? 'tags' : 'notes']++;
    } catch {}
    return w;
  }
  async function pending() {
    const w = await waitingFor(); return w.answers + w.edits + w.notes + w.tags;
  }
  const ready = async () => { await init(); return !!(meta && meta.syncedAt); };

  // After answering: when this card comes back today (ms from `at`), or null if not today. Same rules as the
  // answer itself, so a card in its learning steps comes back exactly when Anki would show it.
  // A scratch copy of a card with answers played on it ([{ease, t, ms}], oldest first): the app holds each answer
  // back for a few seconds so it can be undone, so the copy may not have the latest ones yet.
  function replay(cardId, answers) {
    const col = S.col(), c0 = col && col.cards.get(cardId), d = c0 && col.decks[c0.did];
    if (!c0 || !d || !d.preset || !meta || c0.queue === -1) return undefined;
    const c = JSON.parse(JSON.stringify(c0)), revlog = [...(col.revlog.get(cardId) || [])];
    for (const a of answers) revlog.push(step(c, a.ease, a.t, a.ms, d, revlog).log);
    return { c, d, revlog };
  }
  function next(cardId, ease, at, before = []) {
    const r = replay(cardId, [...before, { ease, t: at, ms: 0 }]);
    return !r ? undefined : r.c.queue === 1 ? r.c.due - at : null;
  }
  // the buttons' labels for a card when it comes back at `at`, after those answers
  function labelsAfter(cardId, answers, at) {
    const r = replay(cardId, answers);
    if (!r) return null;
    const today = S.dayNo(at);
    return Sched.outcomes(toSched(r.c), r.d.preset, { fsrs: !!meta.fsrs, shortTermWithSteps: !!meta.stws, dr: r.d.dr || null, today,
      nextDayAt: Math.floor(S.dayStart(today + 1) / 1000), now: Math.floor(at / 1000), revlog: r.revlog })
      .map((o) => S.label(o.secs >= DAY ? { queue: 2, ivl: Math.round(o.secs / DAY) } : { queue: 1, wait: o.secs * 1000 }));
  }
  // Is Anki there? Throws if it doesn't answer within a few seconds.
  const reach = (url, key, ms = 4000) => { if (busy) return busy; conn = { url, key: key || '' }; return legacy('version', {}, ms).then(() => { down = false; }, (e) => { down = true; throw e; }); };
  // are these decks ([] = all of them) in the copy?
  const covers = (scopes) => !!meta && within(scopes.join('\n'), meta.scope || '');
  const ankiweb = () => legacy('sync', {}, 120000);

  return { call: L.call, sync, init, ready, pending, waitingFor, wipe, next, labelsAfter, reach, covers, ankiweb, onChange: (f) => { changed = f; }, onMade: (f) => { made = f; }, direct: legacy, info: () => meta, store: S,
    // for tests
    _: { L, detect, pull, push, ankiToday, toSched } };
})();
