'use strict';
/* Flow Cards — swipe-through Anki reviews over AnkiConnect.
   Offline-first: the morning's cards are cached in IndexedDB, answers are queued
   locally and pushed with `answerCards` whenever AnkiConnect is reachable.
   The newest answers are held back for UNDO_MS so they can still be undone.
   Cards can also live on the phone itself (Settings → Card source): local.js then answers the same
   AnkiConnect requests from decks imported on the phone, so the rest of the app works the same way. */

const $ = (s) => document.querySelector(s);
const EASE = { left: 1, down: 2, up: 3, right: 4 };          // Again, Hard, Good, Easy
const LABEL = { 1: 'Again', 2: 'Hard', 3: 'Good', 4: 'Easy' };
const COLOR = { 1: '#ff5c7a', 2: '#ffa64d', 3: '#57e39b', 4: '#5cc8ff' };
const GOLD = ['#ffd75e', '#ffc94d', '#ffb43b', '#fff1b8', '#ffe08a'];
const UNDO_MS = 12000;
const MOBILE = /iPhone|iPad|Android/.test(navigator.userAgent);

/* ---------- storage ---------- */
// The demo deck lives only in memory: while it's open, nothing that belongs to your real deck (cards, answers,
// stats, streak records) is written, so leaving the demo, or closing the app, brings your own deck back as it was.
const DEMO_LS = new Set(['stats', 'records', 'appTime', 'comebacks', 'flips', 'firstTry', 'warm', 'echo']);
const DEMO_IDB = new Set(['deck', 'meta', 'queue', 'tags', 'ex', 'exq', 'lcache', 'ahead', 'bench', 'mistakes']);
// Anki on a computer and the decks on this phone each keep their own cards, answers, stats and search, so
// switching between them never mixes the two. Anki's keys keep their old names; the phone's start "phone.".
const SHARED = new Set(['cfg', 'hinted', 'glHint', 'zoomHint', 'stRange', 'stTopic', 'tab', 'remind', 'backupAt']);
// set while a backup is being restored, so nothing the app still holds in memory is saved over it before the reload
let restoring = false;
const nsKey = (k) => (SHARED.has(k) || cfg.source !== 'phone' ? k : 'phone.' + k);
const LS = {
  get(k, d) { try { const v = localStorage.getItem('fc.' + nsKey(k)); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { if (restoring || (cfg.demo && DEMO_LS.has(k))) return; try { localStorage.setItem('fc.' + nsKey(k), JSON.stringify(v)); } catch {} },
};
const IDB = (() => {
  let dbp;
  const open = () => dbp || (dbp = new Promise((res, rej) => {
    const r = indexedDB.open('flowcards', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  }));
  const tx = async (mode, fn) => {
    const db = await open();
    return new Promise((res, rej) => {
      const t = db.transaction('kv', mode); const req = fn(t.objectStore('kv'));
      t.oncomplete = () => res(req && req.result); t.onerror = () => rej(t.error);
    });
  };
  return {
    get: (k) => tx('readonly', (s) => s.get(nsKey(k))).catch(() => undefined),
    set: (k, v) => (restoring || (cfg.demo && DEMO_IDB.has(k)) ? Promise.resolve() : tx('readwrite', (s) => s.put(v, nsKey(k))).catch(() => {})),
  };
})();

const cfg = Object.assign(
  { url: '', key: '', deck: '', newLimit: 20, revLimit: 300, ankiweb: true, sound: true, haptics: true, streakFx: true, wear: false, demo: false, topic: '',
    autoEx: 'hard', exSkipRead: true, readSpeed: 1, pTopics: [], pSize: 50, pNew: false, pMode: 'random', mixNew: true, flip: true, aheadDays: 7, mirror: false, cardAudio: true, learnBy: {}, weakFirst: false, lecture: '', pLectures: [], decks: null, topicsFrom: 'auto' },
  LS.get('cfg', {})
);
if (!(cfg.v >= 2)) { cfg.sound = true; cfg.haptics = true; cfg.v = 2; }
// wear and tear used to be on by default and saved as on for everyone: turn it off once, then it's your choice
if (cfg.v < 3) { cfg.wear = false; cfg.v = 3; }
// streak milestone effects, the card's heat border and the streak-lost effects (Settings → Look → Celebrate streaks)
const streakFx = () => cfg.streakFx !== false;
// demo is never saved, so reopening the app always starts on your own deck
cfg.demo = false;
// where the cards come from: 'anki' (AnkiConnect on a computer) or 'phone' (decks imported on this phone).
// A phone that has never been pointed at Anki starts on the phone, so it works with no computer at all.
if (cfg.source !== 'anki' && cfg.source !== 'phone') cfg.source = !cfg.url && MOBILE ? 'phone' : 'anki';
const onPhone = () => cfg.source === 'phone';
// Settings → Keep the whole deck on this phone (mirror.js): once downloaded, the app studies from that copy,
// connected or not, and each sync sends the answers back to Anki
let mirrorReady = false, mirrorWaiting = 0, mirrorKinds = null;   // what's in the copy that Anki doesn't have yet, and of what kinds
const mirrorOn = () => !!cfg.mirror && !onPhone() && !!cfg.url && !cfg.demo && mirrorReady;
const onLocal = () => onPhone() || mirrorOn();
const hasSource = () => onPhone() || !!cfg.url;
const saveCfg = () => LS.set('cfg', { ...cfg, demo: false });
saveCfg();

/* ---------- state ---------- */
let deck = [];        // remaining cards (cards answered "again" are re-inserted)
let queue = [];       // answers waiting to be pushed: {uid, cardId, ease, t, days: how long until it's next due}, or suspends: {uid, cardId, suspend: true, t}
let tagQueue = [];    // flags waiting to be pushed as note tags: {note, on, tag} (no tag = bad explanation)
// Cards for the coming days, downloaded ahead so you can study for a week (or up to 4, Settings → Study without Anki)
// without reaching Anki.
// Each has `day` (the Anki day it's released on). `repeat` cards are the app's own re-showing of a card you
// already answered offline: their answers stay on the phone, since Anki only takes the first one (see answer()).
let ahead = [];
// the week ahead can be a few MB (images are inlined), so it's saved a moment after it changes rather than on
// every answer, and straight away when the app is hidden
let aheadT = 0;
const saveAhead = (now) => { clearTimeout(aheadT); if (now === true) IDB.set('ahead', ahead); else aheadT = setTimeout(() => IDB.set('ahead', ahead), 1500); };
// Cards on the phone that the settings leave out just now: in a deck you're not studying, over the day's review
// limit, or new cards while "New cards a day" is 0. They're kept so a setting changed with Anki out of reach can
// bring them back (see planHere). Each sync starts it afresh.
let bench = [];
const saveBench = () => IDB.set('bench', bench);
const AHEAD_DAYS = [7, 14, 28];
const aheadN = () => (AHEAD_DAYS.includes(+cfg.aheadDays) ? +cfg.aheadDays : 7) - 1;   // days after today (6 = a week)
// Anki's day starts at 4am (or the hour that collection is set to, once the whole deck is on the phone)
const rollHour = () => (cfg.mirror && cfg.rollHour != null ? cfg.rollHour : 4);
const ankiDay = (ms = Date.now()) => new Date(ms - rollHour() * 3600e3).toLocaleDateString('en-CA');
const dayAfter = (k, n) => { const d = new Date(k + 'T12:00'); d.setDate(d.getDate() + n); return d.toLocaleDateString('en-CA'); };
// days in one of Anki's interval labels ("10m", "3d", "1.5mo"…); 0 for anything due again today
function labelDays(s) {
  const m = /([\d.]+)\s*(m|h|d|w|mo|y)\b/.exec(s || '');
  if (!m) return 0;
  return Math.round(+m[1] * ({ m: 0, h: 0, d: 1, w: 7, mo: 30, y: 365 }[m[2]]));
}
let practice = null;  // practice session: {topics, stats, saved: review state while practising}
let exAll = null;     // last downloaded explanations file {noteId: html}
// Notes on parts of an answer, tapped open on the card: {noteId: [[text, note], …]} (see interact.js)
let glAll = {};
const glOf = (c) => (c && !c.flip && (c.gl || glAll[c.note])) || null;   // (a mirror card's notes could name the term it asks for)
// Plain-English readings of a card's formulas, played karaoke-style (see Read below):
// {noteId: [{s: 'q'|'a', p: [[formula piece, its meaning in words], …]}, …]}
let rdAll = {};
const rdOf = (c) => (c && !c.flip && (c.rd || rdAll[c.note])) || null;
const BAD_TAG = 'FlowCards::BadExplanation';
// Card reports (the flag on a revealed card). Each is a note tag, so they can all be found in Anki later,
// e.g. tag:FlowCards::Report::* in the browser. "Bad explanation" reuses the explanation sheet's flag.
const REPORTS = {
  answer: ['Wrong answer', 'FlowCards::Report::WrongAnswer'],
  question: ['Unclear question', 'FlowCards::Report::UnclearQuestion'],
  image: ['Confusing image', 'FlowCards::Report::ConfusingImage'],
  note: ['Unhelpful note', 'FlowCards::Report::BadNote'],   // a gold word's note (only offered on cards that have notes)
};
let history = [];     // undo stack
// Today's mistakes: every card you pressed Again on today (reviews or practice), kept on the phone so you can
// replay them as practice. {day, cards: {cardId: card}}; it empties itself when Anki's day rolls over at 4am.
let mistakes = { day: '', cards: {} };
const todaysMistakes = () => (mistakes.day === ankiDay() ? Object.values(mistakes.cards) : []);
function addMistake(card) {
  if (mistakes.day !== ankiDay()) mistakes = { day: ankiDay(), cards: {} };
  if (mistakes.cards[card.id]) return false;
  const { why, repeat, notBefore, next, learn, day, echo: _e, ...c } = card;
  mistakes.cards[card.id] = c; IDB.set('mistakes', mistakes);
  return true;
}
// Echo cards: missed today and not got right since. Anki's own learning steps normally bring a missed card back
// within the session, and getting it right then settles it. When they don't (steps longer than the session, or
// none), the card is shown once more after the last card, so you finish on a right answer. An echo is only
// practice: nothing about it is sent to Anki or counted.
let echo = LS.get('echo', { day: '', ids: [] });
const echoIds = () => (echo.day === ankiDay() ? echo.ids : []);
function setEcho(ids) { echo = { day: ankiDay(), ids }; LS.set('echo', echo); }
const echoCards = () => (practice ? [] : echoIds().map((id) => mistakes.day === echo.day && mistakes.cards[id]).filter((c) => c && inTopic(c) && (!c.deck || cfg.demo || inScope(c.deck)))
  .map((c) => ({ ...c, echo: true, isNew: false, next: null, notBefore: 0 })));
// Warm-up: the first few cards of a session (nothing answered for an hour) are well-known ones picked from what's
// already due today, so only the order changes, never which cards you get or how many.
const WARM = 3, SESSION_GAP = 3600e3;
let warm = LS.get('warm', { left: WARM, at: 0 }), warmed = new Set();   // warmed: the cards on the stage shown as warm-ups
const newSession = () => Date.now() - warm.at > SESSION_GAP;
const warmLeft = () => (practice || cfg.demo ? 0 : newSession() ? WARM : warm.left);
function warmCards(cards) {   // the well-known ones, best known first
  const missed = mistakes.day === ankiDay() ? mistakes.cards : {};
  const rank = (c) => (c.isNew || c.learn || c.echo || c.flip || missed[c.id] || (c.phase && c.phase !== 'review') ? 0
    : c.ivl >= 21 && c.lapses <= 1 ? 2 : c.ivl >= 7 && !c.lapses ? 1 : 0);
  return cards.filter(rank).sort((a, b) => rank(b) - rank(a) || a.lapses - b.lapses || b.ivl - a.ivl);
}
// Back in the app after an hour or more, on a card not flipped yet: begin with the warm-up. That card waits at the front.
function startSession() {
  if (!cur || cur.echo || drag || !warmLeft() || !newSession() || (curEl && curEl.classList.contains('revealed'))) return;
  const now = Date.now(), w = warmCards(view().filter((c) => !c.notBefore || c.notBefore <= now)), at = deck.indexOf(cur);
  if (!w.length || w.includes(cur) || at < 0) return;
  deck.unshift(...deck.splice(at, 1)); cur = null; render(true);
}
function dropMistake(id) { if (mistakes.cards[id]) { delete mistakes.cards[id]; IDB.set('mistakes', mistakes); } }
let cur = null, curEl = null, nextEl = null;
let pin = null;       // the card the next render must show (an undone answer, or the one on screen when the app closed)
let total = 0, doneCount = 0, combo = 0;
let syncErr = null, syncedAt = LS.get('syncedAt', 0), syncFails = 0;   // the last sync's failure ({kind, message}: net.js), and when one last worked
let online = false, syncing = false, lastFetch = 0, retryAt = 0, fetchDay = null;
let phoneCards = 0;   // cards in the decks on this phone (Settings → Card source)
let stats = LS.get('stats', {});
let records = LS.get('records', {});
// Anki logs 0 s for answers sent through AnkiConnect, so time spent here is kept on the phone instead:
// {ankiDay: [ms, answers]}. Each answer counts the time the card was on screen, capped at 60 s like Anki.
let tone = -1;   // counts cards shown, for the Cork theme's rotating note colours
const toneOf = new WeakMap();   // the note colour each card was shown on, so its explanation can match
let appTime = LS.get('appTime', {}), shownAt = Date.now();   // all-time bests (best combo) and goals already celebrated
// Today's numbers start again with Anki's day (4am), not at midnight, so studying late is one day everywhere.
// True if they just did.
function rollStats() {
  if (stats.day === ankiDay()) return false;
  stats = { day: ankiDay(), reviewed: 0, best: 0, correct: 0 }; return true;
}
rollStats();
const TOPICS = { Architecture: 'Architecture', Haskell: 'Haskell', C: 'C', SoftwareTools: 'Software Tools', Maths: 'Maths', Psychology: 'Psychology', Geography: 'Geography' };
const topicName = (t) => TOPICS[t] || (byDecks() ? String(t).split('::').pop() : String(t).split('::').pop().replace(/_/g, ' '));   // (a tag can't hold a space)
// Milo's topics in course order, the rest after them as they came; with decks as topics, A to Z
const topicOrder = (a, b) => (byDecks() ? a.localeCompare(b) : (Object.keys(TOPICS).indexOf(a) + 1 || 99) - (Object.keys(TOPICS).indexOf(b) + 1 || 99));

/* ---------- which decks, and where topics come from ---------- */
// The decks you study (Settings → Decks and topics → Which deck): [] = all of them, else the one deck or the several
// picked. A deck inside another picked deck is left out: its cards are already in.
function scopeDecks() {
  const l = cfg.decks && cfg.decks.length ? cfg.decks : cfg.deck ? [cfg.deck] : [];
  return l.filter((d) => !l.some((p) => d !== p && d.startsWith(p + '::')));
}
// a deck name in an Anki search: quoted, and its own * and _ taken literally (in a search they're wildcards)
const dq = (d) => '"' + String(d).replace(/[\\"*_]/g, '\\$&') + '"';
const scopeQ = () => { const l = scopeDecks(); return l.length === 1 ? `deck:${dq(l[0])}` : l.length ? '(' + l.map((d) => 'deck:' + dq(d)).join(' OR ') + ')' : ''; };
const scopeSp = () => (scopeQ() ? scopeQ() + ' ' : '');
const inScope = (d) => { const l = scopeDecks(); return !l.length || l.some((p) => d === p || d.startsWith(p + '::')); };
// Milo's cards are one Anki deck split into topics by tags, Topic::<topic>, and lectures by
// Lecture::<topic>::<NN>_<title>. Other people keep each subject as a deck of its own. Then each deck is a topic
// and its subdecks are its lectures, everywhere topics are used (picker, stats, learn-by dates, weakest first,
// whole lecture, practice, mixing). That happens on its own when the collection has no Topic:: tags, or by
// choice (Settings → Decks and topics → Topics). A topic is then keyed by its full deck name and a lecture by its
// subdeck's ("Biology::Cells"), the same shape as a lecture tag, so the rest of the app treats them alike.
// Which decks are topics: the ones just under what you study (with all decks, the top-level decks; with several
// picked, those), going down a level while there's only one, and leaving out decks with no cards. Worked out
// at each sync (findTopicDecks) and kept, so it holds offline; null = topics come from tags.
const TOPIC_TAG = /^Topic::[^:]+$/;
const TOPICS_HINT = '<p class="muted">Topics appear once your cards have Topic:: tags, or once you study more than one deck.</p>';
let deckTopics = LS.get('deckTopics', null);
const byDecks = () => Array.isArray(deckTopics);
const topicQ = (t) => (byDecks() ? `deck:${dq(t)}` : `tag:${q('Topic::' + t)}`);
const lecQ = (k) => (byDecks() ? `deck:${dq(k)}` : `tag:${q('Lecture::' + k)}`);
const subdecks = (names, p) => names.filter((d) => d.startsWith(p + '::') && !d.slice(p.length + 2).includes('::'));
// every topic, from Anki's tag list (or the deck topics)
const topicKeys = (tags) => (byDecks() ? [...deckTopics] : (tags || []).filter((x) => TOPIC_TAG.test(x)).map((x) => x.slice(7)));
// every lecture, or one topic's, from Anki's tag list (or the subdecks of the deck topics)
function lectureKeys(tags, t) {
  if (byDecks()) { const names = LS.get('decks', []) || []; return deckTopics.filter((x) => !t || x === t).flatMap((x) => subdecks(names, x)); }
  return (tags || []).filter((x) => (t ? x.startsWith(`Lecture::${t}::`) : /^Lecture::[^:]+::.+$/.test(x))).map((x) => x.slice(9));
}
// the topic a lecture belongs to (a deck topic's name can have :: in it too)
const lecTopic = (k) => (byDecks() ? k.slice(0, k.lastIndexOf('::')) : String(k).split('::')[0]);
// a card's topic and lecture from the deck it's in
function deckTopicOf(d) {
  let best = null;
  for (const t of deckTopics || []) if ((d === t || d.startsWith(t + '::')) && (!best || t.length > best.length)) best = t;
  return best;
}
const deckLecOf = (d, t) => (t && d.length > t.length ? t + '::' + d.slice(t.length + 2).split('::')[0] : null);
// `count` says how many cards a deck has: Anki's answer, or (offline) the cards on the phone.
async function findTopicDecks(names, tags, count = (d) => findIds(`deck:${dq(d)}`).then((r) => r.length)) {
  const mode = cfg.topicsFrom || 'auto';
  if (mode === 'tags' || (mode === 'auto' && (tags || []).some((x) => TOPIC_TAG.test(x)))) return null;
  const picked = scopeDecks(), several = picked.length > 1;
  let list = several ? picked : picked.length ? subdecks(names, picked[0]) : names.filter((d) => !d.includes('::'));
  for (let i = 0; i < 8; i++) {
    const n = await Promise.all(list.map(count));
    list = list.filter((_, j) => n[j]);
    if (several || list.length !== 1) break;
    const kids = subdecks(names, list[0]);
    if (!kids.length) break;
    list = kids;
  }
  return list.length > 1 || (mode === 'decks' && list.length) ? list.sort((a, b) => a.localeCompare(b)) : null;
}
// A new answer to which decks are topics: cards, counts and lists saved under the old topics are worked out again.
function setDeckTopics(list) {
  if (JSON.stringify(list) === JSON.stringify(deckTopics)) return false;
  deckTopics = list; LS.set('deckTopics', list);
  for (const k of ['ptopics', 'pcounts', 'plecs', 'rlecs', 'lbOrder']) try { localStorage.removeItem('fc.' + nsKey(k)); } catch {}
  LS.set('lcacheAt', 0); LS.set('searchAt', 0);
  if (cfg.topic && !(list || []).includes(cfg.topic)) { cfg.topic = ''; cfg.lecture = ''; }
  cfg.pTopics = cfg.pTopics.filter((t) => (list || []).includes(t)); cfg.pLectures = [];
  saveCfg();
  return true;
}
// Lectures come from note tags Lecture::<Topic>::<NN>_<Title>, e.g. Lecture::C::11_Pointers; a card keeps
// the part after "Lecture::" (C::11_Pointers) as `lec`.
const lecNum = (k) => { const m = /::(\d+)_/.exec(k || ''); return m ? +m[1] : 999; };
const lecTitle = (k) => (k || '').split('::').pop().replace(/^\d+_/, '').replace(/_/g, ' ');
const lecName = (k) => (lecNum(k) < 999 ? `${lecNum(k)} · ` : '') + lecTitle(k);
const byLec = (a, b) => lecNum(a) - lecNum(b) || a.localeCompare(b);
const inTopic = (c) => !!practice || ((!cfg.topic || c.topic === cfg.topic) && (!cfg.lecture || c.lec === cfg.lecture));
const view = () => deck.filter(inTopic);
// index in `deck` just before the (n+1)-th card of the current topic, for re-inserting "again" cards
function posAfter(n) {
  let seen = 0;
  for (let i = 0; i < deck.length; i++) if (inTopic(deck[i])) { if (seen === n) return i; seen++; }
  return deck.length;
}
// While practising, the review session is parked in practice.saved; only that is ever saved as "the deck".
const persist = () => {
  const r = practice ? practice.saved : { deck, doneCount, total, combo };
  return Promise.all([IDB.set('queue', queue), IDB.set('tags', tagQueue),
    IDB.set('deck', r.deck), IDB.set('meta', { doneCount: r.doneCount, total: r.total, combo: r.combo })]);
};

/* ---------- AnkiConnect ---------- */
async function anki(action, params = {}, timeout = 8000) {
  if (onPhone()) return Local.call(action, params);   // decks on this phone answer the same requests
  if (mirrorOn() && (action !== 'deckNames' || !online)) return Mirror.call(action, params);   // so does the copy of an Anki deck
  if (!cfg.url) throw new Error('No AnkiConnect URL set');
  const body = { action, version: 6, params };
  if (cfg.key) body.key = cfg.key;
  try {
    const j = await Net.post(cfg.url.replace(/\/+$/, ''), body, timeout);
    if (!j || typeof j !== 'object') throw Net.fail('http', 'That address answered, but not as AnkiConnect');
    if (j.error) throw Net.fail('anki', typeof j.error === 'string' ? j.error : JSON.stringify(j.error));
    return j.result;
  } catch (e) {
    if (mirrorOn()) return Mirror.call(action, params);   // the deck list, with Anki out of reach: the copy's own
    throw e;
  }
}

// Every request to Anki costs a round trip (a phone on 4G reaching a Mac over Tailscale: ~100-200 ms), and Anki
// answers one request at a time anyway. So requests made in the same moment go to Anki together as one `multi`
// (ak), and while a sync downloads the day's cards the same search is asked only once (akMemo). A whole sync is
// then a couple of round trips instead of a few dozen.
let akMemo = null;
const AK_PURE = new Set(['findCards', 'findNotes', 'getTags', 'deckNames', 'getDeckConfig']);
// one action's answer inside a `multi` (sent with version 6, so it's {result, error})
const unwrap = (r) => {
  if (r && typeof r === 'object' && !Array.isArray(r) && 'result' in r && 'error' in r) { if (r.error) throw new Error(r.error); return r.result; }
  return r;
};
const ak = (() => {
  let wait = null;
  function send(list) {
    if (list.length === 1) { const x = list[0]; anki(x.action, x.params, x.timeout).then(x.ok, x.rej); return; }
    const timeout = Math.min(120000, Math.max(...list.map((x) => x.timeout)) + list.reduce((s, x) => s + x.more, 0));
    anki('multi', { actions: list.map((x) => ({ action: x.action, version: 6, params: x.params })) }, timeout).then(
      (res) => list.forEach((x, i) => { try { x.ok(unwrap(res[i])); } catch (e) { x.rej(e); } }),
      (e) => list.forEach((x) => x.rej(e)));
  }
  return (action, params = {}, timeout = 8000, more = 500) => {   // more: how much longer a batch may take for having this in it
    const key = akMemo && AK_PURE.has(action) ? action + JSON.stringify(params) : null;
    if (key && akMemo.has(key)) return akMemo.get(key);
    const p = new Promise((ok, rej) => {
      if (!wait) { wait = []; setTimeout(() => { const list = wait; wait = null; send(list); }, 0); }
      wait.push({ action, params, timeout, more, ok, rej });
    });
    if (key) { const memo = akMemo; memo.set(key, p); p.catch(() => memo.delete(key)); }
    return p;
  };
})();
// runs async jobs a few at a time (separate requests, so one big download doesn't hold up the rest)
async function pool(jobs, n = 4) {
  const out = new Array(jobs.length); let next = 0;
  await Promise.all(Array.from({ length: Math.min(n, jobs.length) }, async () => { while (next < jobs.length) { const i = next++; out[i] = await jobs[i](); } }));
  return out;
}

const q = (s) => '"' + s.replace(/"/g, '\\"') + '"';
const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', avif: 'image/avif' };

function clean(html) {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/\[sound:[^\]]*\]|\[anki:play:[^\]]*\]/g, '')
    .replace(/<audio[\s\S]*?<\/audio>/gi, '')
    .replace(/\[\[type:[^\]]+\]\]/g, '')
    .trim();
}
function splitAnswer(question, answer) {
  const a = clean(answer);
  const m = a.split(/<hr id=["']?answer["']?\s*\/?>/i);
  if (m.length > 1) return m.slice(1).join('').trim();
  const qq = clean(question);
  return a.startsWith(qq) ? a.slice(qq.length).trim() : a;
}

// Card diagrams are SVGs drawn in Classic's dark palette (README: Images). Redraw them in the theme's own colours:
// the dark panel drops away so the diagram sits on the card, greys follow the theme's ink, and each highlight
// colour becomes that theme's own shade of it (--dg-gold, --dg-green, --dg-red, --dg-blue in themes.css).
const SVG_SRC = /^data:image\/svg\+xml/i, svgCache = new Map();
let svgPal = null;
function themePalette() {
  if (svgPal) return svgPal;
  const p = document.createElement('i'); p.style.display = 'none'; document.body.appendChild(p);
  const rgb = (v) => { p.style.color = ''; p.style.color = `var(${v})`; const m = getComputedStyle(p).color.match(/[\d.]+/g).map(Number); return m.slice(0, 3); };
  svgPal = { key: document.documentElement.dataset.theme || 'classic' };
  for (const k of ['--text', '--dim', '--dg-gold', '--dg-green', '--dg-red', '--dg-blue']) svgPal[k] = rgb(k);
  p.remove(); return svgPal;
}
function recolourSvg(txt) {
  const P = themePalette(), hex = (c) => '#' + c.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');
  const lum = ([r, g, b]) => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  const L0 = lum([28, 28, 36]), L1 = lum([242, 242, 245]);   // Classic's panel and text
  const map = (c, a) => {
    const [r, g, b] = c, mx = Math.max(r, g, b), mn = Math.min(r, g, b), sat = mx ? (mx - mn) / mx : 0;
    let out;
    if (sat > 0.35 && mx > 90) {   // a highlight: match it to the nearest of the four highlight jobs by hue
      const h = (() => { const d = mx - mn; let x = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; x *= 60; return x < 0 ? x + 360 : x; })();
      const jobs = [[45, '--dg-gold'], [150, '--dg-green'], [350, '--dg-red'], [-10, '--dg-red'], [200, '--dg-blue']];
      out = P[jobs.reduce((best, j) => Math.abs(h - j[0]) < Math.abs(h - best[0]) ? j : best)[1]];
    } else {
      const t = (lum(c) - L0) / (L1 - L0);
      if (t <= 0.04) return a == null ? 'transparent' : 'transparent';   // the panel itself
      if (Math.abs(lum(c) - lum([139, 139, 153])) < 0.04) out = P['--dim'];
      // other greys: the theme's ink, as see-through as the grey was dark, so a box tint suits any card colour
      // (Cork's notes change colour from card to card)
      else { const k = Math.max(0, Math.min(1, t)); if (k > 0.97) out = P['--text']; else return `rgba(${P['--text'].join(',')},${+(k * (a == null ? 1 : parseFloat(a) / (String(a).endsWith('%') ? 100 : 1))).toFixed(3)})`; }
    }
    return a == null ? hex(out) : `rgba(${out.map(Math.round).join(',')},${a})`;
  };
  const toRgb = (h) => { h = h.slice(1); if (h.length <= 4) h = [...h].map((x) => x + x).join(''); return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)); };
  return txt
    .replace(/#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})\b/gi, (m) => map(toRgb(m.length > 7 ? m.slice(0, 7) : m.length === 5 ? m.slice(0, 4) : m)))
    .replace(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+%?))?\s*\)/gi, (m, r, g, b, a) => map([+r, +g, +b], a))
    .replace(/(fill|stroke|stop-color|color)(\s*[=:]\s*["']?)(white|black)\b/gi, (m, p, q, w) => p + q + map(w.toLowerCase() === 'white' ? [255, 255, 255] : [0, 0, 0]));
}
// a diagram's |B|^|A| or 2^n drawn as a raised, smaller exponent (tspans), like the card text around it
function svgPowers(txt) {
  if (!/<text[\s\S]*\^/.test(txt)) return txt;
  try {
    const doc = new DOMParser().parseFromString(txt, 'image/svg+xml'), NS = 'http://www.w3.org/2000/svg';
    if (doc.querySelector('parsererror')) return txt;
    const tw = doc.createTreeWalker(doc.documentElement, NodeFilter.SHOW_TEXT), ns = [];
    while (tw.nextNode()) if (tw.currentNode.data.includes('^') && tw.currentNode.parentNode.closest('text')) ns.push(tw.currentNode);
    let hit = false;
    for (const n of ns) {
      const ps = findPows(n.data); if (!ps.length) continue;
      hit = true; const out = []; let at = 0;
      ps.forEach(([c, e0, e1, end], i) => {
        out.push(doc.createTextNode(n.data.slice(at, c)));
        const up = doc.createElementNS(NS, 'tspan'); up.setAttribute('dy', '-0.45em'); up.setAttribute('font-size', '72%'); up.textContent = n.data.slice(e0, e1);
        out.push(up);
        at = end;
        const rest = n.data.slice(at, i + 1 < ps.length ? ps[i + 1][0] : undefined);
        const down = doc.createElementNS(NS, 'tspan'); down.setAttribute('dy', '0.324em'); down.textContent = rest || '\u200b';
        out.push(down); at += rest.length;
      });
      n.replaceWith(...out);
    }
    return hit ? new XMLSerializer().serializeToString(doc) : txt;
  } catch { return txt; }
}
function themeSvgImg(img) {
  const src = img.dataset.osrc || img.getAttribute('src') || '';
  if (!SVG_SRC.test(src)) return false;
  const P = themePalette(); if (img.dataset.th === P.key) return img.classList.contains('tsvg');
  const key = P.key + '|' + src; let out = svgCache.get(key);
  if (!out) {
    try {
      const i = src.indexOf(','), head = src.slice(0, i), body = src.slice(i + 1);
      const txt = /;base64/i.test(head) ? new TextDecoder().decode(Uint8Array.from(atob(body), (ch) => ch.charCodeAt(0))) : decodeURIComponent(body);
      // only diagrams drawn in the app's own dark style; any other SVG is shown as it is
      const pw = svgPowers(txt), own = /#1c1c24|#15151b/i.test(txt);
      out = own || pw !== txt ? 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(own ? recolourSvg(pw) : pw) : src;
    } catch { out = src; }
    svgCache.set(key, out);
  }
  if (out === src) { img.dataset.th = P.key; return false; }
  img.dataset.osrc = src; img.dataset.th = P.key; img.classList.add('tsvg');
  if (img.getAttribute('src') !== out) img.src = out;
  return true;
}
// theme a diagram as soon as it is put on the page, so the dark original never flashes
new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) if (n.nodeType === 1)
  for (const img of n.tagName === 'IMG' ? [n] : n.querySelectorAll('img')) if (img.closest('.card, #exBody, #exCard')) themeSvgImg(img);
}).observe(document.documentElement, { childList: true, subtree: true });
function rethemeImgs() { svgPal = null; for (const img of document.querySelectorAll('img[data-osrc]')) themeSvgImg(img); }

// A picture that is mostly white or see-through is a drawing (a diagram, a plot, handwriting). Its white is
// turned see-through once (cached), so each theme's own card shows behind the lines, and dark themes redraw
// the lines light (.ink in themes.css). Photos and screenshots are left as they are.
const inkCache = new Map();
function markInk(img) {
  if (img.dataset.ink) return;
  const src = img.currentSrc || img.src, hit = inkCache.get(src);
  if (hit !== undefined) { img.dataset.ink = hit ? 1 : 0; img.classList.toggle('ink', !!hit); if (hit && hit !== src) img.src = hit; return; }
  img.dataset.ink = 0;
  try {
    const n = 40, c = document.createElement('canvas'); c.width = c.height = n;
    let x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0, n, n);
    let d = x.getImageData(0, 0, n, n).data, light = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i + 3] < 40 || (d[i] > 232 && d[i + 1] > 232 && d[i + 2] > 232)) light++;
    if (light / (n * n) <= 0.55) { inkCache.set(src, null); return; }
    const k = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
    const w = c.width = Math.max(1, Math.round(img.naturalWidth * k)), h = c.height = Math.max(1, Math.round(img.naturalHeight * k));
    x = c.getContext('2d'); x.drawImage(img, 0, 0, w, h);
    const id = x.getImageData(0, 0, w, h); d = id.data;
    for (let i = 0; i < d.length; i += 4) {   // white becomes see-through, keeping each line's own colour
      const a = Math.max(255 - d[i], 255 - d[i + 1], 255 - d[i + 2]) / 255;
      if (a <= 0) { d[i + 3] = 0; continue; }
      for (let j = 0; j < 3; j++) d[i + j] = 255 - (255 - d[i + j]) / a;
      d[i + 3] = Math.round(d[i + 3] * a);
    }
    x.putImageData(id, 0, 0);
    const out = c.toDataURL('image/png');
    inkCache.set(src, out); inkCache.set(out, out);
    img.dataset.ink = 1; img.classList.add('ink'); img.src = out;
  } catch { inkCache.set(src, null); }   // a picture from another site can't be read: leave it as it is
}
document.addEventListener('load', (e) => { if (e.target.tagName === 'IMG' && e.target.closest('.card, #exBody, #exCard') && !themeSvgImg(e.target)) markInk(e.target); }, true);

// Pictures are kept on the phone by file name (IDB 'media'), so a sync only downloads the ones it hasn't seen
// before. After the cards are up, the pictures that came from the phone are checked against Anki in the
// background (checkMedia), and any that changed in Anki are swapped in. Decks kept on the phone skip all this:
// their pictures are already on the phone.
let mediaMap = null, mediaDirty = false, mediaReused = new Set(), mediaCheckedAt = 0;
const MEDIA_KEEP = 30;   // days a picture no card has used stays saved
const mediaUri = (n, b64) => `data:${MIME[n.split('.').pop().toLowerCase()] || 'image/png'};base64,${b64}`;
async function downloadMedia(list, track) {
  const map = {}, parts = [];
  for (let i = 0; i < list.length; i += 40) parts.push(list.slice(i, i + 40));
  let done = 0;
  if (track) Load.at('media', 0, list.length);
  await pool(parts.map((chunk) => async () => {
    const res = await anki('multi', { actions: chunk.map((n) => {
      let f = n; try { f = decodeURIComponent(n); } catch {}
      return { action: 'retrieveMediaFile', version: 6, params: { filename: f } };
    }) }, 30000).catch(() => []);
    chunk.forEach((n, j) => { let b64 = null; try { b64 = unwrap(res[j]); } catch {} if (typeof b64 === 'string' && b64) map[n] = mediaUri(n, b64); });
    done += chunk.length; if (track) Load.at('media', done, list.length);
  }));
  return map;
}
async function saveMedia() {
  if (!mediaDirty || !mediaMap) return;
  mediaDirty = false;
  const old = dayAfter(ankiDay(), -MEDIA_KEEP);
  for (const [n, e] of Object.entries(mediaMap)) if (e.t < old) delete mediaMap[n];
  await IDB.set('media', mediaMap);
}
async function inlineMedia(cards, track) {
  const names = new Set();
  const re = /<img[^>]+src=["']?([^"' >]+)/gi;
  for (const c of cards) for (const h of [c.q, c.a]) { let m; while ((m = re.exec(h))) if (!/^(https?:|data:)/i.test(m[1])) names.add(m[1]); }
  if (!names.size) return;
  let map = {};
  if (onLocal() || cfg.demo) map = await downloadMedia([...names], track);
  else {
    if (!mediaMap) mediaMap = (await IDB.get('media')) || {};
    const t = ankiDay(), need = [];
    for (const n of names) {
      const e = mediaMap[n];
      if (!e) { need.push(n); continue; }
      map[n] = e.d; mediaReused.add(n);
      if (e.t !== t) { e.t = t; mediaDirty = true; }
    }
    if (need.length) {
      const got = await downloadMedia(need, track);
      for (const [n, d] of Object.entries(got)) { map[n] = d; mediaMap[n] = { d, t }; mediaReused.delete(n); mediaDirty = true; }
    }
    saveMedia();
  }
  if (track) Load.at('media', names.size, names.size);
  const sub = (h) => h.replace(/(<img[^>]+src=["']?)([^"' >]+)/gi, (all, pre, src) => map[src] ? pre + map[src] : all);
  for (const c of cards) { c.q = sub(c.q); c.a = sub(c.a); }
}
// After a sync: download again the pictures that came from the phone and swap in any that changed in Anki
// (at most every 10 minutes; the cards are already up, so this never holds anything up).
async function checkMedia() {
  if (onLocal() || cfg.demo || !mediaMap || !mediaReused.size || Date.now() - mediaCheckedAt < 10 * 60e3) return;
  mediaCheckedAt = Date.now();
  const list = [...mediaReused]; mediaReused = new Set();
  const got = await downloadMedia(list), swap = new Map();
  for (const [n, d] of Object.entries(got)) {
    const e = mediaMap[n];
    if (e && e.d !== d) { swap.set(e.d, d); e.d = d; mediaDirty = true; }
  }
  saveMedia();
  if (!swap.size) return;
  const fix = (c) => { if (c) for (const k of ['q', 'a']) for (const [a, b] of swap) if (c[k] && c[k].includes(a)) c[k] = c[k].split(a).join(b); };
  const curHit = cur && [...swap.keys()].some((a) => (cur.q + cur.a).includes(a));
  for (const list of [deck, ahead, bench, practice ? practice.saved.deck : []]) for (const c of list) fix(c);
  fix(cur);
  if (curHit && curEl && curEl.isConnected) redrawCur();
  persist(); saveAhead(); saveBench();
}

/* ---------- learn-by dates ---------- */
// A topic with a learn-by date (Stats → Topics) gets an even share of its new cards each day, so every one
// has been seen by that date: its unseen cards spread over the days left, today included and the date itself
// not (on the day you're only reviewing). They come first each day, in the order they were added (course
// order) unless "Weakest lecture first" is on, and count towards the daily new-card limit; if the goals add up to more than the limit, they still
// get their share and the Topics page says so, with the earliest dates that would fit. With "Weakest lecture
// first" on, they come from the lecture you know least instead (see weakestFirst).
const daysUntil = (iso) => Math.round((new Date(iso + 'T12:00') - new Date(new Date().toLocaleDateString('en-CA') + 'T12:00')) / 864e5);
const lbDays = (iso) => Math.max(1, daysUntil(iso));           // days left to see new cards in, today included
function learnPace(unseen, introducedToday, days) {
  if (days < 0 || !(unseen + introducedToday)) return 0;
  return Math.max(0, Math.ceil((unseen + introducedToday) / Math.max(1, days)) - introducedToday);
}
const activeGoals = () => Object.entries(cfg.learnBy || {}).filter(([, d]) => d && daysUntil(d) >= 0).sort((a, b) => a[1].localeCompare(b[1]));
// Exam dates from before learn-by dates become learn-by dates on the same day (in both sources' settings).
function migrateExams() {
  const move = (o) => {
    if (!o || !o.exams) return false;
    if (Object.keys(o.exams).length) o.learnBy = { ...o.exams, ...(o.learnBy || {}) };
    delete o.exams; return true;
  };
  let moved = move(cfg);
  for (const s of Object.values(cfg.bySrc || {})) moved = move(s) || moved;
  if (moved) { saveCfg(); try { localStorage.removeItem('fc.exOrder'); localStorage.removeItem('fc.phone.exOrder'); } catch {} }
}
migrateExams();
// a search sent with others (ak); one that fails counts as finding nothing, like a failed action inside a `multi`
const findIds = (query, more) => ak('findCards', { query }, 15000, more).then((r) => (Array.isArray(r) ? r : []), () => []);
const resIds = (r) => { const v = r && r.result !== undefined ? r.result : r; return Array.isArray(v) ? v : []; };   // one result of a `multi`

// Today's new cards. Anki hands them out in the order they were added, so a deck imported topic by topic
// gives you a whole day of one topic. With "Mix topics" on, deal them round-robin across Topic:: tags
// instead (each topic still in its own added order), so the day's quota is spread over every topic.
// Topics with a learn-by date go first, each with its share for the day (see learnPace), and the rest of
// the day's quota is then filled as usual.
async function pickNew(scope, cap, days = 1) {
  const base = `${scope} is:new -is:suspended -is:buried`;
  const goal = await goalNew(scope, base, days);
  const rest = await pickNewRest(base, cap - goal.length, new Set(goal));
  return [...goal, ...rest];
}
async function goalNew(scope, base, days = 1) {
  const goals = activeGoals();
  if (!goals.length) return [];
  try {
    const res = await Promise.all(goals.map(([t]) => Promise.all([
      findIds(`${base} ${topicQ(t)}`),
      findIds(`${scope} -is:suspended ${topicQ(t)} introduced:1`),
    ])));
    const groups = [], order = {};
    for (const [i, [t, date]] of goals.entries()) {
      let [fresh, intro] = res[i];
      if (cfg.weakFirst) try { const w = await weakestFirst(scope, base, t, fresh); fresh = w.ids; order[t] = w.lecs; } catch {}
      groups.push(fresh.slice(0, learnPace(fresh.length, intro.length, lbDays(date)) * days));
    }
    LS.set('lbOrder', order);                                  // shown on the stats page under each topic
    if (!cfg.mixNew) return [...new Set(groups.flat())];
    const out = [], seen = new Set();                          // deal the topics round-robin, like the rest
    for (let i = 0; groups.some((g) => i < g.length); i++) for (const g of groups) if (i < g.length && !seen.has(g[i])) { seen.add(g[i]); out.push(g[i]); }
    return out;
  } catch { return []; }
}
// With "Weakest lecture first" on (Stats → Topics), a learn-by topic's new cards go weakest lecture first. Each lecture's mastery is roughly the average chance you'd
// recall one of its cards today (Anki's FSRS retrievability, read in bands with prop:r queries), with unseen
// cards counting as 0. So a lecture you've barely started comes before one you mostly know, and lectures you
// haven't touched at all go in course order. Cards keep their added order within a lecture; cards with no
// Lecture:: tag go last. Returns the reordered ids and the lectures in that order (only ones with new cards).
const weakQueries = (live, base, k) => { const lq = `${live} ${lecQ(k)}`; return [lq, `${base} ${lecQ(k)}`, `${lq} -is:new prop:r>=0.5`, `${lq} -is:new prop:r>=0.7`, `${lq} -is:new prop:r>=0.9`]; };
async function weakestFirst(scope, base, topic, fresh) {
  if (fresh.length < 2) return { ids: fresh, lecs: [] };
  const tags = lectureKeys(await ak('getTags', {}, 5000), topic);   // lecture keys (subdecks when decks are topics)
  if (!tags.length) return { ids: fresh, lecs: [] };
  const live = `${scope} -is:suspended`;
  const res = await Promise.all(tags.flatMap((t) => weakQueries(live, base, t)).map((s) => findIds(s)));
  const want = new Set(fresh), taken = new Set(), lecs = [];
  tags.forEach((t, i) => {
    const [all, nw, r5, r7, r9] = res.slice(i * 5, i * 5 + 5).map((r) => r.length);
    const ids = res[i * 5 + 1].filter((id) => want.has(id) && !taken.has(id));
    if (!all || !ids.length) return;
    ids.forEach((id) => taken.add(id));
    const studied = all - nw;   // each band counts at a typical recall for it; studied cards under 50% count 0.3
    const recall = 0.95 * r9 + 0.8 * (r7 - r9) + 0.6 * (r5 - r7) + 0.3 * Math.max(0, studied - r5);
    lecs.push({ k: t, m: recall / all, ids });
  });
  lecs.sort((a, b) => a.m - b.m || byLec(a.k, b.k));
  const ids = [...lecs.flatMap((l) => l.ids), ...fresh.filter((id) => !taken.has(id))];
  return { ids, lecs: lecs.map(({ k, m }) => ({ k, m: Math.round(m * 100) })) };
}
async function pickNewRest(base, cap, skip) {
  if (cap <= 0) return [];
  const all = (await ak('findCards', { query: base })).filter((id) => !skip.has(id));
  if (!cfg.mixNew || all.length <= cap) return all.slice(0, cap);
  try {
    const topics = topicKeys(await ak('getTags', {}, 5000));
    if (topics.length < 2) return all.slice(0, cap);
    const res = await Promise.all(topics.map((t) => ak('findCards', { query: `${base} ${topicQ(t)}` }, 15000).catch(() => null)));
    const seen = new Set(), groups = [];
    for (const ids of res) {
      if (!Array.isArray(ids)) continue;
      const g = ids.filter((id) => !seen.has(id)); g.forEach((id) => seen.add(id));
      if (g.length) groups.push(g);
    }
    const rest = all.filter((id) => !seen.has(id));          // cards with no topic make a group of their own
    if (rest.length) groups.push(rest);
    groups.sort((a, b) => a[0] - b[0]);                       // stable: topics you added first go first
    const out = [];
    for (let i = 0; out.length < cap && groups.some((g) => i < g.length); i++) {
      for (const g of groups) if (i < g.length && out.length < cap) out.push(g[i]);
    }
    return out;
  } catch { return all.slice(0, cap); }
}

async function fetchDeck() {
  Load.use(FETCH_PLAN);
  Load.at('find', 0, 1);
  akMemo = new Map();
  try { return await fetchDeckNow(); } finally { akMemo = null; }
}
// The searches picking new cards (see pickNew), asked up front with the first request. The tags come from the
// last sync; if Anki has new ones, those few searches simply follow once getTags answers.
function warmNew(scope, base, tags) {
  const live = `${scope} -is:suspended`, quiet = (p) => p.catch(() => {});
  quiet(ak('findCards', { query: base }));
  for (const [t] of activeGoals()) {
    findIds(`${base} ${topicQ(t)}`); findIds(`${scope} -is:suspended ${topicQ(t)} introduced:1`);
    if (cfg.weakFirst) for (const k of lectureKeys(tags, t)) weakQueries(live, base, k).forEach((s) => findIds(s));
  }
  if (cfg.mixNew) for (const t of topicKeys(tags)) quiet(ak('findCards', { query: `${base} ${topicQ(t)}` }, 15000));
}
async function fetchDeckNow() {
  const scope = scopeQ(), live = `${scope} -is:suspended -is:buried`, picked = scopeDecks();
  const rootsOf = (decks) => (picked.length ? picked : decks.filter((d) => !d.includes('::')));
  const lastDecks = LS.get('decks', null), lastTags = LS.get('tagList', []);
  // The explanation and key-word files are big and rarely change, so cards are built from the copies on
  // this phone and the files are fetched afresh after the cards are up (refreshExtras). The very first time,
  // with nothing saved, the cards come up first and their explanations follow a few seconds later.
  if (!exAll) exAll = await IDB.get('ex');
  extrasDue = true;
  const rc = onLocal() ? null : await loadRows();
  // Everything that doesn't wait on another answer goes in the first request: the deck list, Anki's own daily
  // limits, what's due, the week ahead, each deck's learning steps and the searches that pick new cards.
  const namesP = ak('deckNames');
  const statsP = (async () => { // respect Anki's own daily limits when available
    const guess = picked.length ? picked : lastDecks && rootsOf(lastDecks);
    let st = guess ? await ak('getDeckStats', { decks: guess }).catch(() => null) : null;
    const roots = rootsOf(await namesP);
    if (!st || roots.join('\n') !== guess.join('\n')) st = await ak('getDeckStats', { decks: roots });
    return Object.values(st);
  })().catch(() => null);
  // new cards already started today count towards the day's limit, wherever they came from (a lecture you
  // chose to study, an earlier sync): Anki's own count only covers its limit, not this app's
  const introP = ak('findCards', { query: `${scope} introduced:1` }).catch(() => null);
  const dueP = ak('findCards', { query: `${scope} is:due -is:suspended -is:buried` });
  const lateP = askLate(live), missedP = askMissed(live);
  const learnP = ak('findCards', { query: `${scope} is:learn -is:due -is:suspended -is:buried` });   // learning cards due later today
  // the coming week: the reviews Anki has due on each day
  const AHEAD = mirrorOn() ? 0 : aheadN();   // with the whole deck on the phone, every later day comes from it
  const daysP = Promise.all(Array.from({ length: AHEAD }, (_, i) => ak('findCards', { query: `${live} prop:due=${i + 1}` }, 15000)));
  daysP.catch(() => {});
  const tagsP = ak('getTags', {}, 5000).then((t) => { LS.set('tagList', t); return t; }, () => null);
  const modsP = rc ? askMods(rc) : Promise.resolve(null);
  for (const d of (lastDecks || []).filter(inScope)) ak('getDeckConfig', { deck: d }).catch(() => {});
  warmNew(scope, `${scope} is:new -is:suspended -is:buried`, lastTags);

  const [decks, st, intro, dueIds, learn, mods, late, missed] = await Promise.all([namesP, statsP, introP, dueP, learnP, modsP, lateP, missedP]);
  const due = longestWaiting(dueIds, late, missed);
  LS.set('decks', decks);
  tagsP.catch(() => {});
  // which decks are topics (if any) before the new cards are picked: mixing and learn-by dates go by topic
  try { const tags = await tagsP; if (tags) setDeckTopics(await findTopicDecks(decks, tags)); } catch {}
  let revCap = cfg.revLimit, newCap = cfg.newLimit;
  if (st) {
    revCap = Math.min(revCap, st.reduce((s, d) => s + d.review_count + d.learn_count, 0));
    newCap = Math.min(newCap, st.reduce((s, d) => s + d.new_count, 0));
  }
  if (intro) newCap = Math.min(newCap, Math.max(0, cfg.newLimit - intro.length));
  const fresh = await pickNew(scope, newCap);
  // what planHere and limitMsg need: new cards started today, how many are left unseen, and how many more
  // Anki's own limits allow today
  if (!onPhone()) {
    const unseen = await findIds(`${scope} is:new -is:suspended -is:buried`);
    LS.set('dayPlan', { day: ankiDay(), intro: intro ? intro.length : 0, unseen: unseen.length, newLeft: st ? st.reduce((s, d) => s + d.new_count, 0) : null });
  }
  const ids = [...new Set([...due.slice(0, Math.max(revCap, 0)), ...learn, ...fresh])];
  Load.at('ahead', 0, 1);
  // ...and each day's share of new cards
  const have = new Set(ids), dayOf = new Map(), today = ankiDay();
  try {
    const res = await daysP;
    res.forEach((r, i) => { for (const id of resIds(r)) if (!have.has(id) && !dayOf.has(id)) dayOf.set(id, i + 1); });
    const later = (await pickNew(scope, fresh.length + AHEAD * cfg.newLimit, AHEAD + 1)).filter((id) => !have.has(id) && !dayOf.has(id));
    const per = Math.max(1, Math.ceil(later.length / AHEAD));
    later.forEach((id, j) => dayOf.set(id, Math.min(AHEAD, 1 + Math.floor(j / per))));
  } catch (e) { console.warn('could not fetch the week ahead', e); }
  // reviews over "Most reviews a day" come down too (up to 300), so the number can be raised offline
  const held = new Set();
  if (!mirrorOn() && !onPhone()) {
    const most = st ? st.reduce((s, d) => s + d.review_count + d.learn_count, 0) : due.length;
    for (const id of due.slice(Math.max(revCap, 0), Math.min(most, Math.max(revCap, 0) + 300))) if (!have.has(id) && !dayOf.has(id)) held.add(id);
  }
  const good = rc ? stillGood(rc, mods, decks) : null;
  const info = await cardsInfo([...ids, ...dayOf.keys(), ...held], true, good);
  if (rc) keepRows(rc, info, good);
  const [steps, cards] = await Promise.all([deckSteps(info), buildCards(info, exAll || {}, () => ({}), true)]);
  const byId = new Map(info.map((c) => [c.cardId, c]));
  for (const c of cards) {
    const row = byId.get(c.id);
    Object.assign(c, phaseOf(row, steps), dayOf.has(c.id) ? { day: dayAfter(today, dayOf.get(c.id)), notBefore: 0, ...(missed.has(c.id) ? { missed: true } : {}) } : {});
  }
  return { today: weave(cards.filter((c) => !c.day && !held.has(c.id))), ahead: cards.filter((c) => c.day), bench: cards.filter((c) => held.has(c.id)) };
}
// each deck's learning / relearning steps (minutes), so offline re-shows match Anki's timing
async function deckSteps(info) {
  const steps = {};
  await Promise.all([...new Set(info.map((c) => c.deckName))].map(async (d) => {
    try { const k = await ak('getDeckConfig', { deck: d }); steps[d] = [k.new.delays, k.lapse.delays, k.new.ints]; } catch {}
  }));
  return steps;
}
// where a card is in Anki's learning steps, from its cardsInfo row
function phaseOf(c, steps) {
  const [learnSteps, lapseSteps, ints] = steps[c.deckName] || [[1, 10], [10]];
  const phase = c.type === 0 ? 'new' : c.type === 1 ? 'learn' : c.type === 3 ? 'relearn' : 'review';
  const list = phase === 'relearn' ? lapseSteps : learnSteps;
  const left = (c.left || 0) % 1000;
  return {
    phase, steps: learnSteps, lapse: lapseSteps, ints: ints || [1, 4],
    step: phase === 'learn' || phase === 'relearn' ? Math.max(0, list.length - left) : 0,
    // intraday learning cards (queue 1) carry an epoch-seconds due time
    notBefore: c.queue === 1 && c.due > 1e9 ? Math.max(0, c.due * 1000) : 0,
  };
}
// Anki lists due cards by card number. In that order, stopping part-way through each day would show the same
// low-numbered cards day after day and never reach the rest, so the ones waiting longest come first. Asked as
// a few searches, since a list of due cards doesn't say when each was due: [from, to) days ago, longest first.
const LATE = [[90, 0], [60, 90], [30, 60], [21, 30], [14, 21], [10, 14], ...[9, 8, 7, 6, 5, 4, 3, 2, 1, 0].map((n) => [n, n + 1])];
const QUICK = 20;   // (these take a few ms each, and shouldn't make the wait for a sleeping computer longer)
const askLate = (live) => Promise.all(LATE.map(([a, b]) => findIds(`${live} is:due prop:due<=${-a}${b ? ` prop:due>${-b}` : ''}`, QUICK)));
// Cards you got wrong the last time you saw them, in the past week, are the easiest to forget again, so they don't
// wait behind the rest: wrong on the day j days ago, and not answered on any day since.
const askMissed = (live) => Promise.all([0, 1, 2, 3, 4, 5, 6, 7].map((j) => findIds(`${live} rated:${j + 1}:1${j ? ` -rated:${j}` : ''}`, QUICK))).then((r) => new Set(r.flat()));
// Cards due the same day are shuffled, differently each day but the same all day, so a sync doesn't reorder
// them. Cards in no group (a learning step that's up) go first.
function longestWaiting(ids, late, missed) {
  const at = new Map(), day = ankiDay(), mix = new Map();
  late.forEach((l, i) => { for (const id of l) if (!at.has(id)) at.set(id, missed.has(id) ? 1 : i + 2); });
  for (const id of ids) { let h = 2166136261; for (const ch of `${day}:${id}`) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); h = Math.imul(h ^ (h >>> 15), 2246822507); mix.set(id, (h ^ (h >>> 13)) >>> 0); }
  return ids.slice().sort((a, b) => (at.get(a) || 0) - (at.get(b) || 0) || mix.get(a) - mix.get(b) || a - b);
}
// reviews in the order above, new cards woven in every ~4th slot
function weave(cards) {
  const revs = cards.filter((c) => !c.isNew), news = cards.filter((c) => c.isNew), out = [];
  while (revs.length || news.length) {
    for (let k = 0; k < 3 && revs.length; k++) out.push(revs.shift());
    if (news.length) out.push(news.shift());
  }
  return out;
}
// A new day has started: move its downloaded cards into today's deck (or the parked one while practising).
function releaseAhead() {
  Reverse.expire();
  const t = ankiDay(), due = ahead.filter((c) => c.day <= t);
  // cards today's limits held back get their turn on the new day
  if (bench.length && !mirrorOn() && LS.get('benchDay', t) !== t) { LS.set('benchDay', t); setTimeout(() => planHere().catch((e) => console.warn(e))); }
  if (!due.length) return false;
  ahead = ahead.filter((c) => c.day > t);
  const into = practice ? practice.saved : null, list = into ? into.deck : deck, have = new Set(list.map((c) => c.id));
  const add = weave(due.filter((c) => !have.has(c.id)).map((c) => ({ ...c, day: undefined })));
  // the ones you got wrong don't wait behind the cards left over from before (the one on screen stays first)
  const soon = add.filter((c) => c.missed), on = into ? into.cur : cur;
  list.splice(on && list[0] === on ? 1 : 0, 0, ...soon); list.push(...add.filter((c) => !c.missed));
  if (into) into.total += add.length; else total += add.length;
  persist(); saveAhead();
  return add.length > 0;
}

// Cards downloaded earlier the same Anki day are used again when Anki says nothing about them has changed:
// the card (its schedule and deck), its note (text and tags) and its note type (templates) all keep their
// modification times, and within one day the button intervals stay the same too. A card whose deck was
// renamed is downloaded again. Anything Anki can't vouch for (an older AnkiConnect without these
// actions) is downloaded as before. Decks on this phone skip this: they're read straight from the phone.
let rowCache = null;   // {day, url, cards: {id: cardsInfo row}, notes: {id: notesInfo row}, models: [names]}
async function loadRows() {
  if (!rowCache) rowCache = (await IDB.get('rows')) || null;
  if (!rowCache || rowCache.day !== ankiDay() || rowCache.url !== cfg.url) rowCache = { day: ankiDay(), url: cfg.url, cards: {}, notes: {}, models: rowCache ? rowCache.models : [] };
  return rowCache;
}
// asked with the first request of a sync: has anything changed since?
function askMods(rc) {
  const cards = Object.keys(rc.cards).map(Number), notes = Object.keys(rc.notes).map(Number), none = () => null;
  if (!rc.models.length) return Promise.resolve(null);
  return Promise.all([
    cards.length ? ak('cardsModTime', { cards }, 15000).catch(none) : [],
    notes.length ? ak('notesModTime', { notes }, 15000).catch(none) : [],
    ak('findModelsByName', { modelNames: rc.models }, 15000).catch(none),
  ]).then(([cm, nm, mm]) => ({ cm, nm, mm }));
}
// the cached rows Anki vouches for: {cards: Map, notes: Map, models: {name: mod}}
function stillGood(rc, mods, decks) {
  const out = { cards: new Map(), notes: new Map(), models: {} };
  if (!mods || !Array.isArray(mods.mm)) return out;
  for (const m of mods.mm) if (m && m.name && m.mod != null) out.models[m.name] = m.mod;
  if (!Array.isArray(mods.cm) || !Array.isArray(mods.nm)) return out;
  const nm = new Map(mods.nm.map((n) => [n.noteId, n.mod])), cm = new Map(mods.cm.map((c) => [c.cardId, c.mod])), names = new Set(decks);
  for (const [id, n] of Object.entries(rc.notes)) if (n.mod != null && nm.get(+id) === n.mod) out.notes.set(+id, n);
  for (const [id, r] of Object.entries(rc.cards)) {
    if (r.mod == null || cm.get(+id) !== r.mod || !out.notes.has(r.note) || !names.has(r.deckName)) continue;
    if (r._model == null || out.models[r.modelName] !== r._model) continue;
    out.cards.set(+id, r);
  }
  return out;
}
function keepRows(rc, info, good) {
  const cards = {}, notes = {}, models = new Set(rc.models);
  for (const r of info) {
    if (r.modelName) models.add(r.modelName);
    const m = good.models[r.modelName];
    if (r.mod == null || m == null) continue;
    const { notes: _, ...row } = r;
    cards[r.cardId] = { ...row, _model: r._model != null ? r._model : m };
  }
  for (const n of info.notes || []) if (n && n.noteId && n.mod != null) notes[n.noteId] = n;
  rowCache = { day: rc.day, url: rc.url, cards, notes, models: [...models].slice(-20) };
  IDB.set('rows', rowCache);
}

// Cards come in batches of 100, a few batches at a time, each with its notes (for the tags) in the same
// request. An older AnkiConnect can't find notes by card, so buildCards then asks for those notes itself.
// `reuse` (from stillGood) holds rows that don't need downloading again.
async function cardsInfo(ids, track, reuse) {
  const parts = [], notes = [], kept = [], order = ids;
  if (reuse) {
    const want = [];
    for (const id of ids) { const r = reuse.cards.get(id); if (r) { kept.push({ ...r }); notes.push(reuse.notes.get(r.note)); } else want.push(id); }
    ids = want;
  }
  for (let i = 0; i < ids.length; i += 100) parts.push(ids.slice(i, i + 100));
  let done = 0;
  if (track) Load.at('cards', 0, ids.length);
  const res = await pool(parts.map((part) => async () => {
    const [ci, ni] = await Net.again((ms) => anki('multi', { actions: [
      { action: 'cardsInfo', version: 6, params: { cards: part } },
      { action: 'notesInfo', version: 6, params: { query: 'cid:' + part.join(',') } },
    ] }, ms), 60000);
    const rows = await CardSound.resolve(unwrap(ci));   // the file names of its sounds (cardsound.js)
    try { notes.push(...unwrap(ni)); } catch {}
    done += part.length; if (track) Load.at('cards', done, ids.length);
    return rows;
  }));
  await CardSound.resolve(kept);   // (rows saved earlier today by a version that didn't)
  let info = res.flat();
  if (kept.length) { const byId = new Map([...kept, ...info].map((r) => [r.cardId, r])); info = order.map((id) => byId.get(id)).filter(Boolean); }
  if (track) Load.at('cards', ids.length, ids.length);
  info.notes = notes;
  return info;
}

// Turns AnkiConnect cardsInfo rows into our card objects (topic + flag from note tags, explanation, inlined images).
async function buildCards(info, ex, extra = () => ({}), track) {
  const noteIds = [...new Set(info.map((c) => c.note))], topicOf = {}, lecOf = {}, tagsOfNote = {}, bad = new Set(), reps = {};
  const got = new Map((info.notes || []).filter((n) => n && n.noteId).map((n) => [n.noteId, n]));
  const missing = noteIds.filter((id) => !got.has(id)), parts = [];
  for (let i = 0; i < missing.length; i += 200) parts.push(missing.slice(i, i + 200));
  if (track) Load.at('tags', 0, 1);
  for (const list of await pool(parts.map((p) => () => Net.again((ms) => anki('notesInfo', { notes: p }, ms), 40000)))) for (const n of list) if (n && n.noteId) got.set(n.noteId, n);
  {
    for (const n of got.values()) {
      const tags = tagsNow(n.noteId, n.tags);
      tagsOfNote[n.noteId] = tags;
      const t = tags.find((x) => x.startsWith('Topic::'));
      if (t) topicOf[n.noteId] = t.slice(7);
      const l = tags.find((x) => x.startsWith('Lecture::'));
      if (l) lecOf[n.noteId] = l.slice(9);
      if (tags.some((x) => x.toLowerCase() === BAD_TAG.toLowerCase())) bad.add(n.noteId);
      const lower = tags.map((x) => x.toLowerCase());
      reps[n.noteId] = Object.keys(REPORTS).filter((k) => lower.includes(REPORTS[k][1].toLowerCase()));
    }
  }
  // flags still waiting to be sent win over what Anki says
  for (const f of tagQueue) {
    if (!f.tag || f.tag === BAD_TAG) { f.on ? bad.add(f.note) : bad.delete(f.note); continue; }
    const k = Object.keys(REPORTS).find((x) => REPORTS[x][1] === f.tag); if (!k) continue;
    const r = new Set(reps[f.note] || []); f.on ? r.add(k) : r.delete(k); reps[f.note] = [...r];
  }
  typedAnswer(info);   // (cards kept from before this was handled)
  const cards = info.map((c) => ({
    id: c.cardId, note: c.note, deck: c.deckName, isNew: c.type === 0, learn: c.type === 1 || c.type === 3,
    lapses: c.lapses || 0, ivl: c.interval > 0 ? c.interval : 0, relearn: c.type === 3,   // how hard it has been (Status names each card by it)
    reps: c.reps || 0,   // how often you've reviewed it (each card wears with it: ambient.js)
    phase: 'review', notBefore: 0,
    ...(byDecks() ? { topic: deckTopicOf(c.deckName), lec: deckLecOf(c.deckName, deckTopicOf(c.deckName)) } : { topic: topicOf[c.note] || null, lec: lecOf[c.note] || null }),
    ...(byDecks() ? { tagT: topicOf[c.note] || null, tagL: lecOf[c.note] || null } : {}),   // its tags' own, in case topics go back to coming from tags
    tags: tagsOfNote[c.note] || [],
    ex: (ex || {})[c.note] || null, bad: bad.has(c.note), reports: reps[c.note] || [],
    q: clean(CardSound.html(c.question)), a: splitAnswer(CardSound.html(c.question), CardSound.html(c.answer)),
    next: (c.nextReviews || []).map((s) => s.replace(/[⁨⁩]/g, '')),
    ...extra(c),
  }));
  await inlineMedia(cards, track);
  return cards;
}

// a note's tags with the changes made here that Anki hasn't had yet
function tagsNow(note, tags) {
  let l = tags || [];
  for (const f of tagQueue) if (f.note === note && f.tag) { const k = f.tag.toLowerCase(); l = l.filter((t) => t.toLowerCase() !== k); if (f.on) l.push(f.tag); }
  return l;
}

// Explanations are stored in Anki's media folder as one JSON file ({noteId: html}),
// so they sync with AnkiWeb without changing any note type.
const EX_FILE = '_flowcards_explanations.json', GL_FILE = '_flowcards_glosses.json', RD_FILE = '_flowcards_readings.json';
const loadExplanations = () => loadMediaJson(EX_FILE);
// null if Anki couldn't be asked (so a saved copy isn't wiped), {} if the file isn't there
async function loadMediaJson(filename, timeout = 30000) {
  try {
    const b64 = await anki('retrieveMediaFile', { filename }, timeout);
    if (!b64) return {};
    const bytes = Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0));
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch { return null; }
}
// After a sync: fetch the explanation and key-word files in the background and, if they changed, update
// the cards already on the phone (the one on screen keeps what it shows until the next card).
let extrasDue = false, extrasBusy = false;
async function refreshExtras() {
  if (!extrasDue || extrasBusy || cfg.demo) return;
  extrasDue = false; extrasBusy = true;
  try {
    const [ex, gl, rd] = await Promise.all([loadMediaJson(EX_FILE, 120000), loadMediaJson(GL_FILE, 120000), loadMediaJson(RD_FILE, 120000)]);
    if (gl && JSON.stringify(gl) !== JSON.stringify(glAll)) { glAll = gl; IDB.set('gl', gl); }
    if (rd && JSON.stringify(rd) !== JSON.stringify(rdAll)) { rdAll = rd; IDB.set('rd', rd); if (curEl && cur) showReadBtn(curEl, cur); if (!$('#sheet').hidden) readSpeedUI(); }
    if (ex) ExStore.over(ex);   // explanations written here that Anki hasn't had yet stay
    if (ex && JSON.stringify(ex) !== JSON.stringify(exAll)) {
      const first = !exAll && cur && !cur.ex;   // the very first sync: the card on screen gets its Explain button now
      exAll = ex; IDB.set('ex', ex);
      const lists = [deck, ahead, bench, practice ? practice.saved.deck : []];
      for (const list of lists) for (const c of list) if (c && c.note) c.ex = ex[c.note] || null;
      persist(); saveAhead(); saveBench();
      if (first && cur.note && ex[cur.note] && curEl && curEl.isConnected && !drag) { cur.ex = ex[cur.note]; redrawCur(); }
    }
  } finally { extrasBusy = false; }
}

// One send at a time: leaving the app sends everything, and if a send was already under way the same answers (or
// flags) would reach Anki twice.
let sendChain = Promise.resolve();
const inTurn = (fn) => { const p = sendChain.then(fn); sendChain = p.catch(() => {}); return p; };
const sending = new Set();   // uids on their way to Anki right now: too late to undo
const flush = (all) => inTurn(() => flushNow(all));
// Answers whose last sending was cut off (the app was closed or the signal went before Anki's reply came back): Anki may
// have them already, and sending them again would review the card twice. So its history is asked first: a review with the
// same grade, logged since that sending began, is this answer. (Anki's clock may be a little off from the phone's; if an
// earlier answer to the same card went just before, only a few seconds are allowed, so that one isn't mistaken for it.)
async function alreadySent(answers) {
  const tried = answers.filter((a) => a.tried); if (!tried.length || onLocal()) return [];
  let logs;
  try { logs = await anki('getReviewsOfCards', { cards: [...new Set(tried.map((a) => a.cardId))] }, 20000); } catch (e) { if (e.kind === 'anki') return []; throw e; }
  const used = new Set(), got = [], sent = LS.get('sentAt', {});
  for (const a of tried) {
    const prev = sent[a.cardId] || 0, from = a.tried - (a.tried - prev < 600e3 ? 3e3 : 120e3);
    const r = ((logs || {})[a.cardId] || []).filter((r) => r.id >= from && +r.ease === a.ease && !used.has(r.id)).sort((x, y) => x.id - y.id)[0];
    if (r) { used.add(r.id); got.push(a); }
  }
  return got;
}
// new cards Anki has now had count towards its allowance for the day
function countSent(answers) {
  const n = answers.filter((a) => a.fresh).length, p = LS.get('dayPlan', null);
  if (n && p) LS.set('dayPlan', p.day === ankiDay() ? { ...p, intro: p.intro + n, newLeft: p.newLeft == null ? null : Math.max(0, p.newLeft - n) } : { day: ankiDay(), intro: n, unseen: null, newLeft: null });
}
function noteSent(answers) {
  const now = Date.now(), m = Object.fromEntries(Object.entries(LS.get('sentAt', {})).filter(([, t]) => now - t < 3600e3));
  for (const a of answers) m[a.cardId] = now;
  LS.set('sentAt', m);
}
async function flushNow(all) {
  if (!queue.length || cfg.demo) return;
  const cutoff = all ? Infinity : Date.now() - UNDO_MS;
  const batch = queue.filter((a) => a.t <= cutoff);
  if (!batch.length) return;
  const done = (list) => { const sent = new Set(list.map((a) => a.uid)); queue = queue.filter((a) => !sent.has(a.uid)); IDB.set('queue', queue); };
  // answers go first and leave the queue as soon as Anki has them, so a failed suspend never sends them twice
  let answers = batch.filter((a) => !a.suspend); const sus = batch.filter((a) => a.suspend);
  for (const a of batch) sending.add(a.uid);
  updateUndo();
  try {
  const there = await alreadySent(answers);
  if (there.length) { const from = Math.min(...there.map((a) => a.tried)); done(there); noteSent(there); countSent(there); noteLate(there, from, Date.now()); answers = answers.filter((a) => !there.includes(a)); }
  if (answers.length) {
    const s0 = Date.now();
    if (!onLocal()) { for (const a of answers) a.tried = s0; await IDB.set('queue', queue); }   // before it goes, in case the reply never comes
    await anki('answerCards', { answers: answers.map(({ cardId, ease, t, ms }) => (onLocal() ? { cardId, ease, t, ms } : { cardId, ease })) }, 20000);
    done(answers);
    if (!onLocal()) { countSent(answers); noteSent(answers); noteLate(answers, s0, Date.now()); }
  }
  if (sus.length) { await anki('suspend', { cards: sus.map((a) => a.cardId) }, 20000); done(sus); }
  } finally { for (const a of batch) sending.delete(a.uid); }
  if (cfg.ankiweb && !queue.length && !mirrorOn()) anki('sync', {}, 60000).catch(() => {});
  updateUndo();
}

// AnkiConnect stamps an answer with the moment it arrives, so cards studied offline land in Anki's log on the
// day they were sent. Answers sent on a later day are noted here (card, when answered, when sent), so the
// stats page can put each one back on the day it was really studied (see gatherStats), counted once.
const LATE_KEEP = 400 * 864e5;
function noteLate(answers, s0, s1) {
  const late = answers.filter((a) => ankiDay(a.t) !== ankiDay(s0) || ankiDay(a.t) !== ankiDay(s1));
  if (!late.length) return;
  const list = LS.get('lateAns', []).filter((e) => e.s0 > s1 - LATE_KEEP);
  for (const a of late) list.push({ c: a.cardId, t: a.t, s0, s1 });
  LS.set('lateAns', list.slice(-5000));
}

// Flags become note tags in Anki (bad explanation, card reports), so a later batch can find them by tag.
const flushTags = () => inTurn(flushTagsNow);
async function flushTagsNow() {
  if (!tagQueue.length || cfg.demo) return;
  const batch = tagQueue.slice(), last = new Map();
  for (const f of batch) if (f.note) last.set((f.tag || BAD_TAG) + '\n' + f.note, f.on);   // only the final state per tag and note matters
  const byTag = {};
  for (const [k, v] of last) { const [tag, note] = k.split('\n'); (byTag[tag] = byTag[tag] || { on: [], off: [] })[v ? 'on' : 'off'].push(+note); }
  // (removals first: taking off a tag also takes off the tags under it in Anki, and those are put back)
  for (const [tag, { off }] of Object.entries(byTag)) if (off.length) await anki('removeTags', { notes: off, tags: tag });
  for (const [tag, { on }] of Object.entries(byTag)) if (on.length) await anki('addTags', { notes: on, tags: tag });
  tagQueue = tagQueue.slice(batch.length);
  IDB.set('tags', tagQueue);
}

let flushTimer = 0;
function scheduleFlush() {
  clearTimeout(flushTimer);
  if (!queue.length || cfg.demo) return;
  const oldest = Math.min(...queue.map((a) => a.t));
  const wait = Math.max(500, oldest + UNDO_MS - Date.now() + 200, retryAt - Date.now());
  flushTimer = setTimeout(async () => { await sync(false); scheduleFlush(); }, wait);
}

// Settings that decide which cards you get (daily numbers, deck, topics, mixing, learn-by dates) take effect at
// once from the cards on the phone, reachable or not. `refetchDue` is kept until Anki has been asked again, so a
// change made offline is followed by a full sync as soon as Anki answers, however long that takes.
let applyN = 0;
async function settingsApply() {
  if (cfg.demo || !hasSource()) return;
  LS.set('refetchDue', true);
  if (!onLocal()) await planHere().catch((e) => console.warn('could not re-plan', e));
  const n = ++applyN;
  while (syncing) { await new Promise((r) => setTimeout(r, 150)); if (n !== applyN) return; }   // a sync already under way finishes first, and only the last change needs its own
  await sync(true, true, true);
  // a deck that was never downloaded is the one thing the phone can't do by itself
  if (!online && !onPhone() && (mirrorOn() ? !Mirror.covers(scopeDecks()) : scopeDecks().length && !deck.length && !ahead.length)) toast('Saved · cards not on this phone yet download when Anki is next reachable');
}

// Puts a freshly picked day in place of the old one, keeping the card on screen and anything added to today.
async function takeDeck(got) {
  const fresh = got.today, pending = new Set(queue.map((a) => a.cardId));
  ahead = got.ahead.filter((c) => !pending.has(c.id)); saveAhead();   // Anki's own schedule replaces any offline repeats
  bench = (got.bench || []).filter((c) => !pending.has(c.id)); saveBench(); LS.set('benchDay', ankiDay());
  rollStats();
  // cards brought in today from a lecture you chose to study (see studyLecture) aren't in Anki's list for
  // today unless they're due, so keep the ones you haven't answered yet
  const freshIds = new Set(fresh.map((c) => c.id));
  const extras = (list) => list.filter((c) => !freshIds.has(c.id) && (c.flip ? c.flip === ankiDay() && Reverse.on() : (c.extra === ankiDay() || c.stay === ankiDay()) && !pending.has(c.id)));   // (and today's mirror cards)
  if (practice) { // refresh the parked review session; leave the practice deck alone
    const s = practice.saved;
    s.deck = [...fresh.filter((c) => !pending.has(c.id)), ...extras(s.deck)]; s.cur = null; s.history = [];
    s.doneCount = Math.min(s.doneCount, stats.reviewed); s.total = s.doneCount + s.deck.length;
    persist();
  } else {
    // The card on screen stays on screen. Anki's list can leave it out even though it's still waiting
    // (today's review cap counts cards in Anki's order, not ours), so ask about it before letting it go.
    if (cur && cur.flip && (freshIds.has(cur.id) || cur.flip !== ankiDay())) cur = null;   // the real card is due again: it comes instead of its mirror
    const on = cur && !cur.echo ? cur : null;   // an echo isn't part of the day's cards
    let keep = on && (on.flip ? true : fresh.find((c) => c.id === on.id));
    if (on && !keep && !pending.has(on.id)) {
      try { keep = (await anki('findCards', { query: `${scopeSp()}cid:${on.id} (is:due OR is:new OR is:learn) -is:suspended -is:buried` })).length > 0; } catch {}
      if (cur !== on || practice) return takeDeck(got);   // graded, or practice begun, while asking: look again, or that card would come back
    }
    if (keep && keep !== true) Object.assign(cur, { topic: keep.topic, lec: keep.lec });   // topics may have changed (decks as topics)
    const kept = extras(deck).filter((c) => c !== cur);
    if (on && (on.extra === ankiDay() || on.stay === ankiDay()) && !pending.has(on.id)) keep = true;
    deck = [...fresh.filter((c) => (!on || c.id !== on.id) && !pending.has(c.id)), ...kept];
    if (on && keep) deck.unshift(on);
    doneCount = Math.min(doneCount, stats.reviewed); total = doneCount + deck.length;
    history = []; persist(); render(true);
  }
}

// A phone that locks itself cuts its downloads off, so the screen stays on during a sync you asked for.
const stayAwake = async () => { try { return await navigator.wakeLock.request('screen'); } catch { return null; } };
// `here`: settings changed, so with the whole deck on the phone pick today again from the copy before
// asking Anki anything.
async function sync(refetch = true, all = false, here = false) {
  if (cfg.demo || syncing || !hasSource()) { setStatus(); return; }
  const owed = !refetch && !onPhone() && !!LS.get('refetchDue', false);   // settings changed since Anki was last asked
  // a new day with the whole deck here: today's cards are picked from it at once, not after Anki has failed to answer
  if (refetch && mirrorOn() && (LS.get('dayPlan', null) || {}).day !== ankiDay()) here = true;
  syncing = true; setStatus();
  // The big loading screen is for when there's nothing on the phone yet, or you asked for more cards;
  // a refresh in the background (back in the app, a new topic) shows a small bar on the done screen instead.
  if (refetch) Load.begin(!$('#sheet').hidden && onPhone() ? $('#sMsg') : null, !Load.asked && (deck.length || doneCount || ahead.length || stats.reviewed));
  const asked = Load.asked, awake = asked ? await stayAwake() : null;
  Load.asked = false; Net.touch(); Net.note(refetch ? 'sync' : 'sync (send only)');
  let watch = 0, over = false;
  const work = async () => {
    await flush(all);
    await flushTags();
    let picked = false;   // today already picked from the copy, and nothing newer came
    if (cfg.mirror && !onPhone() && cfg.url) {
      if (here && mirrorOn()) { await takeDeck(await fetchDeck()); picked = true; lastFetch = Date.now(); fetchDay = ankiDay(); }
      // the whole deck on the phone: send what happened here, then bring the copy up to date. With Anki out of
      // reach, study goes on from the copy.
      const err = await syncMirror(refetch || owed, asked);
      if (over) return;
      if (err) { syncErr = err; if (refetch) LS.set('refetchDue', true); }
      // no copy yet: if Anki is answering, today's cards can still come the ordinary way
      if (err && !mirrorReady && err.kind !== 'anki' && err.message !== 'unsupported') throw err;
      online = !err; if (!err) { retryAt = 0; picked = false; } else retryAt = Date.now() + 30000;
    } else if (!owed) { online = true; retryAt = 0; }
    if ((refetch && !picked) || (owed && (online || !mirrorOn()))) {
      const key = settingsKey(), got = await fetchDeck();
      if (over) return;
      if (!mirrorOn()) { online = true; retryAt = 0; }
      lastFetch = Date.now(); fetchDay = ankiDay();
      if (online && !syncErr && key === settingsKey()) LS.set('refetchDue', false);
      Search.build();   // refresh the offline search index in the background (at most every 12 hours)
      await takeDeck(got);
    }
  };
  syncErr = null;
  try {
    // Nothing asked and nothing answered for over a minute means something here has hung (iOS can leave this phone's
    // storage unanswered for good): say so instead of syncing forever.
    await Promise.race([work(), new Promise((_, no) => { watch = setInterval(() => { if (Net.idle() > 75000) no(Net.fail('storage', 'The sync stopped moving')); }, 2000); })]);
  } catch (e) {
    over = true; online = false; retryAt = Date.now() + 30000; syncErr = e;
    if (refetch && !onPhone()) LS.set('refetchDue', true);   // tried again by itself as soon as Anki answers
    console.warn('sync failed', e);
  } finally {
    clearInterval(watch); syncing = false; Load.end();
    if (awake) awake.release().catch(() => {});
    if (syncErr) { retryAt = Date.now() + Math.min(300e3, 30e3 * 2 ** syncFails++); Net.note('sync failed', null, `${syncErr.kind || 'app'}: ${syncErr.message}`); }
    else { syncFails = 0; if (!onPhone()) { syncedAt = Date.now(); LS.set('syncedAt', syncedAt); } Net.note('sync done'); }
    await mirrorCount(); setStatus(); updateUndo();
    if (!cur) showDone();
    SyncUI.draw(); SyncUI.diagnose(syncErr);
  }
  if (online) ExStore.send().catch((e) => console.warn('could not send explanations', e)).then(refreshExtras).catch((e) => console.warn('could not refresh explanations', e))
    .then(() => checkMedia()).catch((e) => console.warn('could not check pictures', e)).then(() => cacheLectures()).then(async () => CardSound.keep([deck, ahead, bench, practice ? practice.saved.deck : [], Object.values((await IDB.get('lcache')) || {}), Object.values((await IDB.get('pcache')) || {})])).then(() => LecMap.save()).then(() => Recap.save());
}
// the settings that decide today's cards, to tell whether they changed while a sync was running
const settingsKey = () => JSON.stringify([cfg.newLimit, cfg.revLimit, cfg.deck, cfg.decks, cfg.topicsFrom, cfg.mixNew, cfg.learnBy, cfg.weakFirst, cfg.aheadDays]);

/* ---------- planning the days with Anki out of reach ---------- */
// The days ahead, picked again from the cards already on the phone by the same rules fetchDeck asks Anki by:
// which decks, which topics, how many new cards and reviews, mixing and learn-by dates. New cards that don't fit
// today move to the days after, and come forward when the number goes up. Only the phone's plan changes; the
// next sync asks Anki afresh.
async function planHere() {
  if (cfg.demo || onLocal() || !hasSource()) return;
  const every = [...(practice ? practice.saved.deck : deck), ...ahead, ...bench];
  // topics first: which decks are topics can change with the deck or the setting
  const names = LS.get('decks', []) || [], tags = LS.get('tagList', []) || [];
  const topics = await findTopicDecks(names, tags, async (d) => every.filter((c) => c.deck === d || (c.deck || '').startsWith(d + '::')).length);
  if (setDeckTopics(topics)) {
    const retopic = (c) => {
      if (byDecks()) { if (c.tagT === undefined) { c.tagT = c.topic || null; c.tagL = c.lec || null; } c.topic = c.deck ? deckTopicOf(c.deck) : null; c.lec = c.deck ? deckLecOf(c.deck, c.topic) : null; }
      else if (c.tagT !== undefined) { c.topic = c.tagT; c.lec = c.tagL; }
    };
    every.forEach(retopic);
    for (const k of ['pcache', 'lcache']) { const m = await IDB.get(k); if (m) { Object.values(m).forEach(retopic); await IDB.set(k, m); } }
    LS.set('ptopics', topicKeys(tags).sort(topicOrder));
  }
  // (nothing below waits, so no answer can slip in between)
  const day = ankiDay(), park = practice ? practice.saved : null, list = park ? park.deck : deck, onScreen = park ? null : cur;
  const inn = (c) => !c.deck || inScope(c.deck);
  const p = LS.get('dayPlan', null), same = p && p.day === day;
  const started = queue.filter((a) => a.fresh && ankiDay(a.t) === day).length, intro = (same ? p.intro : 0) + started;
  // today's cards that stay whatever the numbers say: in their learning steps, coming back, or from a lecture you chose
  const fixed = (c) => c.learn || c.repeat || c.extra === day || c.stay === day;
  const out = [], stay = [], revs = [], fresh = [], later = [], seen = new Set();
  for (const [from, cards] of [['deck', list], ['ahead', ahead], ['bench', bench]]) for (const c of cards) {
    if (c.flip) { if (c.flip === day && inn(c)) stay.push(c); continue; }   // a mirror card goes with its day and its deck
    if (from !== 'deck' && !c.repeat && seen.has(c.id)) continue;
    seen.add(c.id);
    const today = from === 'deck' || !c.day || c.day <= day;
    if (!inn(c)) out.push(c);
    else if (today && fixed(c)) stay.push(c);
    else if (c.isNew) fresh.push(c);
    else if (today) revs.push(c);
    else later.push(c);
  }
  let newCap = Math.max(0, cfg.newLimit - intro);
  if (same && p.newLeft != null) newCap = Math.min(newCap, Math.max(0, p.newLeft - started));
  const revCap = Math.max(0, cfg.revLimit), days = dealNew(fresh, newCap);
  // the card you're looking at isn't taken away because a number went down
  const first = (l) => (onScreen && l.includes(onScreen) ? [onScreen, ...l.filter((c) => c !== onScreen)] : l);
  const now = first(days[0]);
  if (onScreen && onScreen.isNew && inn(onScreen) && !fixed(onScreen) && !now.includes(onScreen)) {
    for (const d of days) { const i = d.indexOf(onScreen); if (i >= 0) d.splice(i, 1); }
    now.unshift(onScreen);
  }
  const reviews = first(revs), put = (c) => { delete c.day; return c; };
  const next = [...weave([...stay.filter((c) => c.learn), ...reviews.slice(0, revCap), ...now].map(put)), ...stay.filter((c) => !c.learn)];
  if (onScreen && next.includes(onScreen)) next.unshift(...next.splice(next.indexOf(onScreen), 1));
  days.slice(1, -1).forEach((l, i) => l.forEach((c) => { c.day = dayAfter(day, i + 1); later.push(c); }));
  ahead = later;
  bench = [...out, ...reviews.slice(revCap).map(put), ...days[days.length - 1].map(put)];
  if (park) { park.deck = next; park.cur = null; park.history = []; park.total = park.doneCount + next.length; }
  else {
    deck = next; total = doneCount + deck.length; history = [];
    if (cur && !cur.echo && !deck.includes(cur)) cur = null;
  }
  LS.set('benchDay', day); persist(); saveAhead(); saveBench();
  if (!park) render(true);
  setStatus(); updateUndo();
}
// New cards dealt out over the days: [today, tomorrow, …, not for now]. Learn-by topics get their share first
// (goalNew), then the rest in the order they were added, a topic at a time if "Mix topics" is on (pickNewRest).
function dealNew(cards, cap) {
  const left = cards.slice().sort((a, b) => a.id - b.id), days = [];
  const take = (l) => { for (const c of l) left.splice(left.indexOf(c), 1); return l; };
  const robin = (groups) => { const o = []; for (let i = 0; groups.some((g) => i < g.length); i++) for (const g of groups) if (i < g.length) o.push(g[i]); return o; };
  const S = LS.get('statsData', null) || {}, order = {}, nb = LS.get('newBy', {}), began = (t) => (nb.day === ankiDay() && nb.n[t]) || 0;
  const goals = activeGoals().map(([t, date]) => {
    const row = (S.topics || []).find((r) => r.t === t), mine = left.filter((c) => c.topic === t);
    let sorted = mine;
    if (cfg.weakFirst) {   // how well each lecture is known, from the last stats: known cards ~95%, learning ~75%
      const m = new Map();
      for (const l of S.lectures || []) if (l.t === t && l.total) m.set(l.k, (0.95 * l.known + 0.75 * (l.total - l.unseen - l.known)) / l.total);
      const lecs = [...new Set(mine.map((c) => c.lec).filter(Boolean))].sort((a, b) => (m.get(a) || 0) - (m.get(b) || 0) || byLec(a, b));
      sorted = [...lecs.flatMap((k) => mine.filter((c) => c.lec === k)), ...mine.filter((c) => !c.lec)];
      order[t] = lecs.map((k) => ({ k, m: Math.round((m.get(k) || 0) * 100) }));
    }
    // all of the topic's unseen cards count, not only those on the phone
    const unseen = Math.max(mine.length, row ? row.unseen : 0), n = lbDays(date);
    return { sorted, first: learnPace(unseen, began(t), n), share: learnPace(unseen, 0, n), until: daysUntil(date) };
  });
  if (goals.length) LS.set('lbOrder', order);
  for (let d = 0; d === 0 || (left.length && cfg.newLimit > 0 && d < 400); d++) {
    const mine = goals.map((g) => (d < Math.max(1, g.until) ? g.sorted.filter((c) => left.includes(c)).slice(0, d ? g.share : g.first) : []));
    const got = take(cfg.mixNew !== false ? robin(mine) : mine.flat());
    let n = Math.max(0, (d ? cfg.newLimit : cap) - got.length);
    if (n && left.length) {
      let rest = left;
      if (cfg.mixNew !== false) {
        const by = new Map(); for (const c of left) (by.get(c.topic) || by.set(c.topic, []).get(c.topic)).push(c);
        const none = by.get(null) || by.get(undefined); by.delete(null); by.delete(undefined);
        rest = robin([...by.values(), ...(none ? [none] : [])]);
      }
      got.push(...take(rest.slice(0, n)));
    }
    days.push(got);
  }
  return [...days, left];
}

// One sync of the whole deck kept on the phone (mirror.js). Null if Anki took everything and the copy is up to date, otherwise the error.
let mirrorPulledAt = 0;
async function syncMirror(full, asked) {
  // a quick sync (answers waiting) only sends; the copy itself is brought up to date on the normal syncs
  try {
    Load.use(MIRROR_PLAN);
    // A computer that's asleep doesn't refuse, it just never answers, and the sync's own requests wait up to a
    // minute. The copy is here to study from, so ask once, briefly, before starting.
    if (mirrorReady) await (asked ? Net.again((ms) => Mirror.reach(cfg.url, cfg.key, ms), 12000) : Mirror.reach(cfg.url, cfg.key));   // (a slow computer gets longer when you asked)
    const r = await Mirror.sync({ url: cfg.url, key: cfg.key, scope: scopeDecks().join('\n'), track: (k, d, n) => Load.at(k, d, n),
      media: full || !mirrorPulledAt, extras: full && Date.now() - mirrorPulledAt > 6 * 3600e3, pullCards: full || !mirrorReady });
    if (r.pulled && r.media !== false) mirrorPulledAt = Date.now();
    mirrorReady = true;
    const info = Mirror.info();
    if (info && info.roll != null && cfg.rollHour !== info.roll) { cfg.rollHour = info.roll; saveCfg(); }
    if (cfg.ankiweb && r.sent) Mirror.ankiweb().catch(() => {});
    mirrorMsg(null);
    return null;
  } catch (e) {
    console.warn('whole-deck sync failed', e);
    if (e && e.message === 'unsupported') {   // an AnkiConnect that can't take the answers back: study ahead instead
      cfg.mirror = false; saveCfg(); mirrorReady = false;
      toast("This AnkiConnect can't keep the whole deck in step. Using the days ahead instead.");
      renderMirrorUI();
    }
    mirrorMsg(e);
    return e || Net.fail('app', 'unknown');
  }
}
async function mirrorCount() {
  mirrorKinds = cfg.mirror && !onPhone() ? await Mirror.waitingFor() : null;
  mirrorWaiting = mirrorKinds ? mirrorKinds.answers + mirrorKinds.edits + mirrorKinds.notes + mirrorKinds.tags : 0;
}
// Settings: the whole-deck switch, and the days-ahead choice it replaces while it's on
const MIR_INTRO = 'Every card comes to the phone once, then only what changes. Study for as long as you like with Anki closed: each card is scheduled here exactly as Anki would, and it all goes back to Anki at the next sync.';
function renderMirrorUI() {
  $('#sMirror').checked = !!cfg.mirror;
  $('#sAheadRow').hidden = $('#sAheadMsg').hidden = !!cfg.mirror;
  mirrorMsg();
}
function ago(ms) {
  const m = Math.round((Date.now() - ms) / 60000);
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`;
}
let mirrorErr = null, mirrorMsgN = 0;
async function mirrorMsg(e) {
  const el = $('#sMirMsg'), n = ++mirrorMsgN;
  if (e !== undefined) mirrorErr = e;
  e = mirrorErr;
  if (!cfg.mirror) { el.textContent = MIR_INTRO; el.className = 'muted fine'; return; }
  if (e && !mirrorReady) {
    el.textContent = e.message === 'unsupported' ? "This AnkiConnect can't take answers back, so the whole deck can't be kept here."
      : 'The whole deck isn’t here yet. ' + SyncUI.explain(e).join(' ');
    el.className = 'fine err'; return;
  }
  const info = Mirror.info();
  let cards = 0; try { cards = (await Mirror.store.load()).cards.size; } catch {}
  if (n !== mirrorMsgN) return;   // a newer message is on its way
  const parts = [cards ? `${cards.toLocaleString()} card${cards === 1 ? '' : 's'} on this phone` : 'Downloading the deck…'];
  if (info && info.syncedAt) parts.push(`last synced with Anki ${ago(info.syncedAt)}`);
  if (mirrorWaiting) parts.push(`${mirrorWaiting} change${mirrorWaiting === 1 ? '' : 's'} waiting to go to Anki`);
  el.textContent = parts.join(' · ') + '.';
  el.className = 'muted fine';
}

/* ---------- loading bar ---------- */
// Downloading a day of cards takes a few rounds of AnkiConnect requests (finding them, their content and
// notes in batches of 100, then any pictures not already on the phone in batches of 40), so the bar
// moves through one slice per step and, inside a slice, by how many of those batches are done.
// It shows on the stage when there's no card to study yet, and in Settings / Practice when they started it.
// It only appears if loading takes longer than a moment, so a quick sync never flickers.
const FETCH_PLAN = {
  find: [0, .08, "Asking Anki for today's cards"], ahead: [.08, .14, 'Looking at the days ahead'],
  cards: [.14, .6, 'Downloading cards'], tags: [.6, .68, 'Reading topics and tags'], media: [.68, 1, 'Downloading pictures'],
};
const MIRROR_PLAN = {
  send: [0, .05, 'Sending your answers to Anki'], find: [.05, .12, 'Asking Anki what changed'],
  cards: [.12, .8, 'Downloading the whole deck'], media: [.8, 1, 'Downloading pictures'],
};
const PRACTICE_PLAN = {
  find: [0, .14, 'Finding cards to practise'], cards: [.14, .55, 'Downloading cards'],
  tags: [.55, .7, 'Reading topics and tags'], media: [.7, 1, 'Downloading pictures'],
};
const Load = {
  on: false, shown: false, quiet: false, asked: false, p: 0, steps: FETCH_PLAN, msg: null, timer: 0, hideT: 0, was: '', label: '', count: '',
  begin(msg, quiet) {
    clearTimeout(this.timer); clearTimeout(this.hideT);
    Object.assign(this, { on: true, shown: false, quiet: !!quiet, p: 0, msg: msg || null, steps: FETCH_PLAN, label: 'Connecting to Anki', count: '' });
    if (this.msg) this.was = this.msg.textContent;
    this.paint();
    // with nothing to study it shows at once (instead of a flash of "All caught up"); otherwise only if it's slow
    if (!cur && !msg && !quiet && $('#sheet').hidden) this.show(); else this.timer = setTimeout(() => this.show(), 250);
  },
  use(plan) { this.steps = plan; },
  // step `k` of the plan, `done` of `of` batches through it
  at(k, done, of) {
    Net.touch();
    if (!this.on || !this.steps[k]) return;
    const [a, b, label] = this.steps[k];
    this.p = Math.max(this.p, a + (b - a) * (of ? Math.min(1, done / of) : 0));
    this.label = label;
    this.count = (k === 'cards' || k === 'media') && of > 1 ? `${Math.min(done, of).toLocaleString('en-GB')} of ${of.toLocaleString('en-GB')}` : '';
    this.paint();
  },
  paint() {
    const pct = Math.round(this.p * 100);
    for (const b of document.querySelectorAll('.ld')) { b.firstElementChild.style.width = pct + '%'; b.setAttribute('aria-valuenow', pct); }
    $('#load .ldLbl').textContent = SyncUI.waitText() || this.label;
    $('#load .ldCnt').textContent = this.count;
    $('#dLoad .ldLbl').textContent = 'Checking Anki for new cards';
    if (this.msg && this.shown && this.on) this.msg.textContent = this.label + (this.count ? ` · ${this.count}` : '') + '…';
    SyncUI.draw();
  },
  show() {
    if (!this.on) return;
    this.shown = true;
    $('#load').hidden = !!cur || this.quiet; if (!cur && !this.quiet) $('#done').hidden = true;
    $('#dLoad').hidden = !this.quiet;
    $('#sLd').hidden = this.msg !== $('#sMsg');
    $('#pLd').hidden = this.msg !== $('#pMsg');
    this.paint();
  },
  end() {
    clearTimeout(this.timer);
    if (!this.on) return;
    this.on = false; $('#ldWhy').hidden = true;
    if (!this.shown) return;
    this.p = 1; this.paint();
    // let the bar reach the end before it goes
    this.hideT = setTimeout(() => {
      this.shown = false;
      $('#load').hidden = $('#sLd').hidden = $('#pLd').hidden = $('#dLoad').hidden = true;
      $('#done').hidden = !!cur;
      if (this.msg && /…$/.test(this.msg.textContent)) this.msg.textContent = this.was;
    }, 350);
  },
};

function setStatus() {
  const el = $('#status'), t = el.querySelector('.n'), st = el.querySelector('.st');
  const waiting = queue.length + tagQueue.length + mirrorWaiting + ExStore.count();
  el.className = 'pill ' + (syncing ? 'busy' : waiting ? 'pending' : online || cfg.demo ? 'ok' : '') + (practice ? ' practice' : '');
  const left = view().length + (cur && cur.echo ? echoCards().length : 0);
  // the count of cards left always comes first; sync state is secondary (the dot colour shows it too)
  // (no "syncing" word: the dot blinks blue while it syncs, and the extra text crowded the header)
  // waiting answers show as "↑3" (3 waiting to upload) so it fits beside a long topic name on a phone
  const state = cfg.demo ? '' : waiting ? `↑${waiting}` : online || syncing || onPhone() ? '' : syncErr && !['network', 'timeout', 'http', 'stopped'].includes(syncErr.kind) ? 'sync problem' : 'offline';
  t.textContent = !hasSource() && !cfg.demo ? 'Set up' : `${left} left`;
  st.textContent = !hasSource() && !cfg.demo ? '' : state ? `· ${state}` : '';
  el.setAttribute('aria-label', `${left} cards left` + (waiting ? `, ${waiting} waiting to sync` : '') + '. Tap to sync now.' + (syncErr && !syncing ? ' The last sync failed.' : ''));
  // the topic / practice button says what you're looking at
  const b = $('#topicBtn');
  $('#topicLbl').textContent = practice ? 'Practice' : cfg.topic ? topicName(cfg.topic) + (cfg.lecture ? ` · ${lecNum(cfg.lecture) < 999 ? 'L' + lecNum(cfg.lecture) : lecTitle(cfg.lecture)}` : '') : 'All topics';
  b.className = 'tbtn' + (practice ? ' practice' : cfg.topic ? ' topic' : '');
  fitHeader();
}
// The cards-left count never shrinks. If the header is too narrow, the topic label shortens first,
// and the small sync note (↑3 / offline / demo) is dropped before the label gets cut short.
function fitHeader() {
  const st = $('#status .st'), lbl = $('#topicLbl');
  st.hidden = false;
  if (lbl.scrollWidth > lbl.clientWidth + 1) st.hidden = true;
}

/* ---------- rendering ---------- */
// Status (a game's system window) names every card after what it's been like for you, the way Cork gives every
// note its own colour: a card you keep missing is a boss, one you've known for months is a side quest or a slime.
// Within a kind the name is fixed per card (by its id), so a card keeps its name from day to day.
const QUESTS = {
  boss: [['!! BOSS !!', 'BOSS INTEL'], ['!! RAID BOSS', 'BOSS INTEL']],
  elite: [['! ELITE', 'ELITE INTEL'], ['! MINI-BOSS', 'MINI-BOSS INTEL']],
  rematch: [['! REMATCH', 'REMATCH INFO'], ['! RETRY', 'RETRY INFO']],
  fresh: [['+ NEW QUEST', 'QUEST INFO'], ['+ NEW AREA', 'AREA MAPPED'], ['? UNKNOWN', 'DISCOVERED']],
  train: [['TRAINING', 'LESSON'], ['TUTORIAL', 'LESSON']],
  quest: [['!  QUEST', 'QUEST INFO'], ['!  MISSION', 'MISSION INFO'], ['!  BOUNTY', 'BOUNTY INFO'], ['! DAILY QUEST', 'QUEST INFO']],
  easy: [['SIDE QUEST', 'QUEST INFO'], ['ERRAND', 'ERRAND INFO'], ['FETCH QUEST', 'QUEST INFO'], ['SLIME', 'SLIME INFO']],
  master: [['VICTORY LAP', 'VICTORY LAP'], ['LEGENDARY', 'LEGEND INFO']],
};
function questOf(c) {
  const missed = !!(mistakes.day === ankiDay() && mistakes.cards[c.id]) || (practice && practice.mode === 'mistakes');
  const lapses = c.lapses || 0, ivl = c.ivl || 0;
  return lapses >= 6 ? 'boss' : lapses >= 3 ? 'elite' : missed || c.relearn ? 'rematch' : c.isNew ? 'fresh' : c.learn ? 'train'
    : ivl >= 120 && lapses <= 1 ? 'master' : ivl >= 21 && !lapses ? 'easy' : 'quest';
}
// one side of a card (or its explanation) as HTML: its maths, its colours and its sounds (cardtext.js, cardsound.js)
function drawSide(el, html) {
  el.replaceChildren(Safe.frag(Tex.html(CardSound.html(html))));   // (cards saved before sounds were played still hold their marks)
  Ink.fix(el); CardSound.setup(el); Tex.fill(el);
}
function makeCard(c, isNext) {
  const el = document.createElement('article');
  el.className = 'card' + (isNext ? ' next' : ''); el._card = c;
  const qk = questOf(c), names = QUESTS[qk], [qf, qb] = names[Math.abs(Math.round(+c.id || 0)) % names.length];
  el.dataset.quest = qk; el.dataset.qf = qf; el.dataset.qb = qb;
  const worn = Ambient.wearOf(c); if (worn) { el.dataset.wear = worn; Ambient.folds(el, c.id); }   // the more you've reviewed it, the more worn it looks
  const seen = Ambient.birthday(c);
  el.innerHTML = `<div class="wr" aria-hidden="true"></div><div class="lbl"></div>${seen ? `<div class="bday" role="img" aria-label="One year old today, seen ${seen} time${seen === 1 ? '' : 's'}">seen ${seen}×</div>` : ''}
    <div class="body"><div class="q"></div><div class="a"></div></div>
    <div class="exr"><button class="exb" type="button" hidden>Explain</button><button class="exb rdb" type="button" hidden>In words</button></div>
    <div class="foot"><span class="tag"></span><span class="iv"></span><button class="edt" type="button" aria-label="Edit this card" hidden>
      <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/></svg></button><button class="sus" type="button" aria-label="Suspend this card in Anki" hidden>
      <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M10 9v6M14 9v6"/></svg></button><button class="rep" type="button" aria-label="Report a problem with this card" hidden>
      <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 21V4"/><path d="M5 4h11l-2 4 2 4H5"/></svg></button></div><div class="tint"></div>`;
  drawSide(el.querySelector('.q'), c.q); drawSide(el.querySelector('.a'), c.a);
  dashList(el.querySelector('.q')); dashList(el.querySelector('.a'));
  proofList(el.querySelector('.q')); proofList(el.querySelector('.a'));
  formatCode(el.querySelector('.body'), langOf(c), true, mathsy(c));
  glossCard(el.querySelector('.q'), el.querySelector('.a'), glOf(c));
  Interact.plain(el.querySelector('.body'));
  // (these two come first, so a long topic can't push them off a narrow card)
  el.querySelector('.tag').textContent = (practice ? '' : c.echo ? 'Echo · ' : warmed.has(c) ? 'Warm-up · ' : '') + (c.topic ? topicName(c.topic) : (c.deck || '').split('::').pop())
    + (practice ? (c.why ? ` · ${c.why}` : ' · practice') : c.flip ? ' · mirror' : c.echo || warmed.has(c) ? '' : c.repeat ? ' · offline repeat' : c.isNew ? ' · new' : c.learn ? ' · learning' : '');
  FirstTry.mark(el, c);   // right on its very first try: a tiny "1st", this once (touches.js)
  const b = el.querySelector('.exb');
  b.addEventListener('click', (e) => { e.stopPropagation(); openExplain(c); });
  const kb = el.querySelector('.rdb');
  kb.addEventListener('click', (e) => { e.stopPropagation(); Read.open(c, el.classList.contains('revealed')); });
  showReadBtn(el, c);
  const rb = el.querySelector('.rep');
  rb.addEventListener('click', (e) => { e.stopPropagation(); openReport(c); });
  rb.classList.toggle('on', !!((c.reports && c.reports.length) || c.bad));
  const sb = el.querySelector('.sus');
  sb.addEventListener('click', (e) => { e.stopPropagation(); if (c === cur) suspendCard(); });
  const eb = el.querySelector('.edt');
  eb.addEventListener('click', (e) => { e.stopPropagation(); openEdit(c); });
  return el;
}

// "In words" shows on a card whose formulas have a reading (written, or worked out from a maths card's symbols):
// on the question side only if the question has one, so it never gives the answer away
function showReadBtn(el, c) {
  const b = el.querySelector('.rdb'), has = !!Read.linesFor(c, el.classList.contains('revealed'));
  if (b.hidden === has) { b.hidden = !has; if (el === curEl) fit(el); }
}
// How far the card's words and pictures run past the bottom of what's showing. The blank space under them (the
// card's padding, a trailing <br>) doesn't count: scrollHeight includes it, so a card could look finished and
// still "scroll", which took the swipe up that was meant to grade it.
function hiddenBelow(body) {
  if (body.scrollHeight <= body.clientHeight + 2) return 0;
  let low = -Infinity;
  const range = document.createRange(), walk = document.createTreeWalker(body, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
  for (let n; (n = walk.nextNode());) {
    if (n.nodeType === 3 ? !n.data.trim() : !/^(img|svg|video|canvas|table|pre|hr|button)$/i.test(n.nodeName)) continue;
    range.selectNode(n);
    for (const r of range.getClientRects()) if (r.height) low = Math.max(low, r.bottom);
  }
  return Math.max(0, low - body.getBoundingClientRect().bottom);
}
// Run `measure` with the card as it will be once its animations have settled (the question shrinking, the answer rising in)
function settled(el, measure) {
  const running = el.getAnimations({ subtree: true }).map((a) => [a, a.currentTime]);
  for (const [a] of running) { const end = a.effect && a.effect.getComputedTiming().endTime; if (isFinite(end)) a.currentTime = end; }
  try { return measure(); } finally { for (const [a, t] of running) a.currentTime = t; }
}
// A picture that only just misses fitting is made up to a quarter smaller, so there's no sliver left to scroll.
// If that isn't enough it keeps its full size and the card scrolls.
function fitImgs(body) {
  const imgs = [...body.querySelectorAll('img')].filter((i) => i.offsetHeight > 60).map((i) => [i, i.offsetWidth, i.offsetHeight]);
  if (!imgs.length || hiddenBelow(body) <= 2) return false;
  for (let f = .95; f > .74; f -= .05) {
    for (const [i, w, h] of imgs) { i.classList.add('fitted'); i.style.setProperty('--fw', w * f + 'px'); i.style.setProperty('--fh', h * f + 'px'); }
    if (hiddenBelow(body) <= 2) return true;
  }
  for (const [i] of imgs) i.classList.remove('fitted');
  return false;
}
// A table too wide for the card loses its fixed widths, then gets smaller, and only then breaks inside words: a card
// can't scroll sideways (that swipe grades it), so what ran off its edge couldn't be read.
function fitTables(body) {
  for (const t of body.querySelectorAll('table')) {
    if (t.parentElement.closest('table')) continue;
    t.classList.remove('tfit', 'tsnap'); t.style.removeProperty('--tf');
    const room = t.parentElement.clientWidth || body.clientWidth, wide = () => t.offsetWidth > room + 1;
    if (!room || !wide()) continue;
    t.classList.add('tfit');
    for (let f = .95; wide() && f > .6; f -= .07) t.style.setProperty('--tf', f.toFixed(2));
    if (wide()) t.classList.add('tsnap');
  }
}
function fit(el) { // shrink text until it fits, then allow internal scrolling
  const body = el.querySelector('.body');
  body.classList.remove('long'); body.style.fontSize = '';
  for (const i of body.querySelectorAll('img.fitted')) i.classList.remove('fitted');
  Tex.narrow(body);
  let fs = parseFloat(getComputedStyle(body).fontSize) || 24;   // start from the theme's own size, so every theme shrinks the same way
  // formulas kept whole are measured at the size the text ends up at: shrink first, then let any still too wide wrap
  const shrink = () => { while (body.scrollHeight > body.clientHeight + 2 && fs > 15) { fs -= 1.5; body.style.fontSize = fs + 'px'; } };
  // a side of a formula (P(S) + P(T) − P(S ∩ T)) that can't fit its line would have to break after a + or −:
  // up to three steps smaller text first, so it doesn't
  for (let tries = 0; ; tries++) {
    for (const g of body.querySelectorAll('.mnb-off')) g.classList.remove('mnb-off');
    shrink();
    const side = unglueWide(body).some((g) => g.classList.contains('ms') || g.classList.contains('mf') && !g.querySelector(':scope > .ms'));
    if (!side || tries >= 8 || fs <= 16) break;
    fs -= 1.5; body.style.fontSize = fs + 'px';
  }
  shrink();
  Ruled.draw(el);
  fitTables(body);
  if (settled(el, () => fitImgs(body))) Ruled.draw(el);
  body.classList.toggle('long', settled(el, () => hiddenBelow(body)) > 2);
  // a diagram that hasn't loaded yet has no height, so measure again once it has
  // (also when a loaded image swaps its src later, as themeSvgImg does for diagrams)
  for (const img of body.querySelectorAll('img')) if (!img.fitL) { img.fitL = true; img.addEventListener('load', () => fit(el)); }
}

// Paper: the card is a sheet of lined paper with one even rule spacing, and the words are written on the rules.
// The card's text uses the rule spacing as its line height (so every line of a paragraph, the small question,
// code, sits one rule apart), then each block is nudged down so its first line lands on the next rule, and a
// line holding a stacked fraction or a sum's limits is made exactly two (or more) rules tall, the way you'd
// write it by hand. Other themes keep their own backgrounds.
const Ruled = (() => {
  const STACKS = '.frac, .lim, .tex', bases = new Map();
  if (document.fonts) document.fonts.addEventListener('loadingdone', () => bases.clear());
  const isBlock = (e) => !getComputedStyle(e).display.startsWith('inline');
  // where the baseline sits in a plain line of `el`'s text, from the top of the line
  function baseOf(el, P) {
    const cs = getComputedStyle(el), key = [cs.fontFamily, cs.fontStyle, cs.fontWeight, cs.fontSize, P].join('|');
    if (!bases.has(key)) {
      const d = document.createElement('div'), m = document.createElement('i');
      d.style.cssText = `position:absolute;left:0;top:0;visibility:hidden;white-space:nowrap;font:${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize}/${P}px ${cs.fontFamily}`;
      m.style.cssText = 'display:inline-block;width:0;height:0;vertical-align:baseline';
      d.append('Hx', m); document.body.appendChild(d);
      bases.set(key, m.getBoundingClientRect().bottom - d.getBoundingClientRect().top);
      d.remove();
    }
    return bases.get(key);
  }
  const probe = () => { const s = document.createElement('i'); s.className = 'rsp'; s.setAttribute('aria-hidden', 'true'); return s; };
  // undo the last layout's nudges and spacers
  function reset(body) {
    for (const s of body.querySelectorAll('.rsp')) s.remove();
    for (const e of body.querySelectorAll('[data-rmt], [data-rmb]')) {
      if ('rmt' in e.dataset) { e.style.marginTop = e.dataset.rmt; delete e.dataset.rmt; }
      if ('rmb' in e.dataset) { e.style.marginBottom = e.dataset.rmb; delete e.dataset.rmb; }
    }
  }
  function nudge(e, side, px) {
    const k = side === 'top' ? 'rmt' : 'rmb', prop = side === 'top' ? 'marginTop' : 'marginBottom';
    if (!(k in e.dataset)) e.dataset[k] = e.style[prop];
    e.style[prop] = (parseFloat(getComputedStyle(e)[prop]) || 0) + px + 'px';
  }
  // a line with a fraction or sum limits: spacers either side of it make the line box a whole number of
  // rules tall with the baseline still on a rule, so the lines after it stay on the rules too
  function stacks(body, P, k) {
    for (const a of body.querySelectorAll(STACKS)) {
      if (a.parentElement.closest(STACKS) || !a.getClientRects().length) continue;
      const host = a.parentElement, up = probe(), dn = probe();
      host.insertBefore(up, a); host.insertBefore(dn, a);
      const base = up.getBoundingClientRect().bottom, r = a.getBoundingClientRect(), B = baseOf(host, P);
      const above = Math.max(0, Math.ceil(((base - r.top) * k - B - 1) / P));
      const below = Math.max(0, Math.ceil(((r.bottom - base) * k - (P - B) - 1) / P));
      up.style.verticalAlign = (B + above * P) + 'px';
      dn.style.verticalAlign = -(P - B + below * P) + 'px';
    }
  }
  // every line of text in reading order: its baseline, and the text node it starts with
  function lines(body, top, k) {
    const out = [], range = document.createRange(), walk = document.createTreeWalker(body, NodeFilter.SHOW_TEXT), asc = new Map();
    for (let t; (t = walk.nextNode());) {
      if (!t.data.trim()) continue;
      const el = t.parentElement;
      if (!el || el.closest(STACKS + ', .fx, sup, sub, .wr, .lbl')) continue;
      range.selectNodeContents(t);
      for (const r of range.getClientRects()) {
        if (r.width < .5) continue;
        // the baseline: a zero-size marker would move the text, so take it from the font's ascent in this line
        if (!asc.has(el)) asc.set(el, ascentOf(el, getComputedStyle(el)));
        const y = (r.top - top) * k + asc.get(el);
        const l = out[out.length - 1];
        if (l && Math.abs(l.y - y) < 4) continue;
        out.push({ y, node: t });
      }
    }
    return out;
  }
  const ascents = new Map();
  function ascentOf(el, cs) {   // text rects run from the font's ascent line, whatever the line height
    const key = [cs.fontFamily, cs.fontStyle, cs.fontWeight, cs.fontSize].join('|');
    if (!ascents.has(key)) {
      const d = document.createElement('span'), m = document.createElement('i');
      d.style.cssText = `position:absolute;left:0;top:0;visibility:hidden;white-space:nowrap;font:${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize}/normal ${cs.fontFamily}`;
      m.style.cssText = 'display:inline-block;width:0;height:0;vertical-align:baseline';
      d.append('Hx', m); document.body.appendChild(d);
      const r = d.getClientRects()[0];
      ascents.set(key, m.getBoundingClientRect().bottom - r.top);
      d.remove();
    }
    return ascents.get(key);
  }
  // push a line down by px: grow the margin of the nearest block before it (or of the block it opens), as long
  // as that doesn't also move the line before it, which is already on its rule
  function push(body, node, px, prevNode) {
    const moves = (e) => !!(e.compareDocumentPosition(prevNode) & Node.DOCUMENT_POSITION_FOLLOWING) && !e.contains(prevNode);
    for (let n = node; n && n !== body; n = n.parentElement) {
      for (let p = n.previousSibling; p; p = p.previousSibling) {
        if (p.nodeType !== 1 || !isBlock(p) || !p.getClientRects().length) continue;
        if (moves(p)) return false;
        nudge(p, 'bottom', px); return true;
      }
      if (n.nodeType === 1 && n !== node && isBlock(n) && n.parentElement !== body.parentElement) {
        if (n.contains(prevNode)) continue;
        nudge(n, 'top', px); return true;
      }
    }
    return false;
  }
  function layout(el) {
    const body = el.querySelector('.body');
    let lay = el.querySelector(':scope > .rules');
    if (!lay) {
      lay = document.createElement('div'); lay.className = 'rules'; lay.setAttribute('aria-hidden', 'true');
      lay.innerHTML = '<div></div>'; el.prepend(lay);
      body.addEventListener('scroll', () => { lay.firstChild.style.transform = `translateY(${-body.scrollTop}px)`; }, { passive: true });
    }
    el.classList.add('ruled');
    reset(body);
    // laid out once, straight away, as it will be after the flip, so nothing moves when the animation ends
    settled(el, () => place(el, body, lay));
  }
  function place(el, body, lay) {
    const L = lay.getBoundingClientRect();
    if (!L.height) return;
    const k = lay.offsetHeight / L.height;   // the card may be scaled mid-animation: measure in its own pixels
    const P = parseFloat(getComputedStyle(body).lineHeight) || 32;
    stacks(body, P, k);
    // line by line, put each block's first line on the next rule down. A nudge moves every line after it by the
    // same amount, so carry that on without measuring again; measure once at the end in case a margin collapsed
    let ls;
    for (let pass = 0; pass < 3; pass++) {
      ls = lines(body, L.top, k);
      let moved = false;
      for (let i = 1; i < ls.length; i++) {
        const off = ((ls[i].y - ls[0].y) % P + P) % P, d = off < .35 || off > P - .35 ? 0 : P - off;
        if (d && push(body, ls[i].node, d, ls[i - 1].node)) { moved = true; for (let j = i; j < ls.length; j++) ls[j].y += d; }
      }
      if (!moved) break;
    }
    // the first line's baseline exactly, from a zero-size marker (the font's ascent can be a pixel out)
    let origin = P;
    if (ls.length) {
      const m = probe(); ls[0].node.parentNode.insertBefore(m, ls[0].node);
      origin = (m.getBoundingClientRect().bottom - L.top) * k; m.remove();
    }
    const st = body.scrollTop, H = Math.max(lay.offsetHeight, body.scrollHeight) + P;
    const o = origin + st + 1, ys = [];
    for (let y = o - Math.floor(o / P) * P; y < H; y += P) if (y > 4) ys.push(y);
    const inner = lay.firstChild;
    inner.style.transform = `translateY(${-st}px)`;
    inner.innerHTML = ys.map((y) => `<i style="top:${(y - .5).toFixed(1)}px"></i>`).join('');
  }
  function clear(el) {
    el.classList.remove('ruled');
    const lay = el.querySelector(':scope > .rules'); if (lay) lay.remove();
    const body = el.querySelector('.body'); if (body) reset(body);
  }
  function draw(el) {
    if (!el) return;
    if (document.documentElement.dataset.theme !== 'paper') return clear(el);
    layout(el);
  }
  return { draw };
})();

// `arrive`: a card was just graded, so spring the next one forward
// The first card's swipe hint sits low on the card, out of the way of its text: with no room for it there, it isn't shown
function hintUI() {
  const h = $('#hint'); h.hidden = LS.get('hinted', false) || !curEl; if (h.hidden) return;
  h.firstElementChild.hidden = curEl.classList.contains('revealed');   // "tap to flip"
  const top = h.getBoundingClientRect().top, body = curEl.querySelector('.body'), range = document.createRange();
  h.hidden = settled(curEl, () => {
    let low = 0;
    for (const s of body.querySelectorAll(curEl.classList.contains('revealed') ? '.q, .a' : '.q')) { range.selectNodeContents(s); for (const r of range.getClientRects()) if (r.height) low = Math.max(low, r.bottom); }
    for (const b of curEl.querySelectorAll('.exr button')) { const r = b.getBoundingClientRect(); low = Math.max(low, r.bottom); }
    return low > top;
  });
}
function render(force, arrive) {
  const stage = $('#stage');
  const v = view(), now = Date.now();
  // Rebuilding the stage (a background sync finishing, the new day's cards arriving at 4am) must not turn
  // a card you've already flipped back to its question: if the same card stays on top, keep it revealed.
  const prev = cur, wasRevealed = !!(curEl && curEl.isConnected && curEl.classList.contains('revealed'));
  const scrolled = wasRevealed ? curEl.querySelector('.body').scrollTop : 0;
  let ready = v.filter((c) => !c.notBefore || c.notBefore <= now);
  if (!ready.length) ready = v.filter((c) => c.notBefore <= now + 20 * 60e3).sort((a, b) => a.notBefore - b.notBefore);
  if (!ready.length) ready = echoCards();
  // the card on screen stays unless the caller cleared it (cur = null) or asked for another (pin)
  const same = (a, b) => a === b || (a.echo && b.echo && a.id === b.id), want = pin || cur; pin = null;
  const stays = want && (want.echo ? echoIds().includes(want.id) : v.includes(want)) ? want : null;
  const left = warmLeft(), easy = left ? warmCards(ready) : [];
  if (force || !cur) { const was = cur; cur = stays || easy[0] || ready[0] || null; if (cur !== was) { shownAt = Date.now(); tone++; } }
  stage.innerHTML = '';
  curEl = nextEl = null;
  $('#done').hidden = !!cur || (Load.shown && !Load.quiet);
  $('#load').hidden = !!cur || !Load.shown || Load.quiet;
  heat();
  if (!cur) { $('#hint').hidden = true; CardSound.stop(); showCombo(); showDone(); setStatus(); return; }
  const other = (c) => !same(c, cur), nextEasy = left > 1 ? easy.find(other) : null;   // one warm-up fewer once this card is done
  const nx = nextEasy || ready.find(other);
  warmed = new Set([easy.includes(cur) || warmed.has(cur) ? cur : null, nextEasy]);
  if (nx) { nextEl = makeCard(nx, true); if (arrive) nextEl.classList.add('enter'); stage.appendChild(nextEl); }
  curEl = makeCard(cur, false); stage.appendChild(curEl);
  // Cork: each note has its own paper colour, so the one peeking out behind is the one that comes forward
  curEl.dataset.tone = tone % 4; if (nextEl) nextEl.dataset.tone = (tone + 1) % 4;
  toneOf.set(cur, tone % 4);
  if (arrive) {
    const c = curEl;
    c.classList.add('arrive');
    setTimeout(() => c.classList.remove('arrive'), 800);   // after the shine has crossed
  }
  if (wasRevealed && cur === prev && !arrive) {
    curEl.classList.add('revealed'); revealedUI(curEl, cur);   // revealedUI ends with fit()
    curEl.querySelector('.body').scrollTop = scrolled;
  } else fit(curEl);
  hintUI();
  if (cur !== prev) CardSound.shown(cur, nx);
  setStatus();
}

// The receipt on the done screen: how the day's study (or a practice round) went, as a small card in the theme's
// own style. s = { reviewed, correct, best, day? }. The date is the day the numbers belong to, which until 4am
// is still yesterday.
function showReceipt(s, n = s.reviewed) {
  const el = $('#receipt');
  el.hidden = !s.reviewed;
  if (el.hidden) return;
  el.classList.toggle('prac', !!practice);
  el.querySelector('.rcT').dataset.t = practice ? 'Practice receipt' : 'Study receipt';
  const day = s.day || ankiDay(), t = el.querySelector('time');
  t.dateTime = day;
  t.textContent = new Date(day + 'T12:00').toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
  el.querySelector('.rcN').textContent = n;
  el.querySelector('.rcP').textContent = Math.round((s.correct / s.reviewed) * 100) + '%';
  el.querySelector('.rcB').textContent = '×' + s.best;
}

function showDone() {
  if (typeof Recap !== 'undefined') Recap.button();   // recap.js: a term that has just ended
  $('#done2').hidden = !practice;
  const nm = todaysMistakes().length, replaying = practice && practice.mode === 'mistakes';
  $('#doneMistakes').hidden = !nm || (practice && !replaying);
  $('#doneMistakes').textContent = replaying ? 'Replay them again' : `Replay today's mistakes · ${nm}`;
  $('#done .big').textContent = practice ? 'Practice complete' : 'All caught up';
  // a sync that failed: say so here, instead of "all caught up" on a phone with no cards
  const failed = !practice && !!syncErr && !syncing && !cfg.demo && !onPhone();
  $('#doneFail').hidden = !failed;
  if (failed) $('#doneFailTxt').textContent = SyncUI.explain(syncErr).join(' ');
  if (failed && !stats.reviewed && !deck.length && !ahead.length) { $('#done .big').textContent = 'No cards here yet'; $('#doneStats').textContent = ''; $('#doneMistakes').hidden = true; $('#refresh').hidden = true; showReceipt(stats); return; }
  if (practice) {
    const s = practice.stats;
    $('#refresh').textContent = 'Practice again';
    $('#refresh').hidden = replaying;
    showReceipt(s, practice.size);
    $('#doneStats').textContent = '';
    if (!practice.cheered) { practice.cheered = true; celebrate(1); }
    return;
  }
  $('#refresh').hidden = false;
  showReceipt(stats);
  const waiting = view().filter((c) => c.notBefore > Date.now());
  if (waiting.length) {
    const mins = Math.max(1, Math.ceil((Math.min(...waiting.map((c) => c.notBefore)) - Date.now() - 20 * 60e3) / 60e3));
    $('#refresh').textContent = 'Check for more';
    $('#doneStats').textContent = `${waiting.length} in learning · next one in ${mins} min`;
    return;
  }
  const others = cfg.topic ? view().length === 0 && deck.length : 0;
  $('#refresh').textContent = others ? 'Show all topics' : 'Check for more';
  if (others) { $('#doneStats').textContent = `No ${cfg.lecture ? lecName(cfg.lecture) : topicName(cfg.topic)} cards left · ${others} in other topics`; return; }
  // what's already on the phone for tomorrow, so you know you can study without the Mac
  const tmr = ahead.filter((c) => c.day === dayAfter(ankiDay(), 1)).length;
  const later = tmr ? `${tmr} card${tmr === 1 ? '' : 's'} ready for tomorrow` : '';
  $('#doneStats').textContent = stats.reviewed
    ? later
    : onPhone() && !phoneCards && !cfg.demo ? 'Import a deck in Settings to start.'
    : (hasSource() || cfg.demo ? 'Nothing due right now.' + (later && ' · ' + later) : 'Connect to AnkiConnect in settings to start.');
  if (stats.reviewed && !showDone.shown) { showDone.shown = true; celebrate(1); }
}

/* ---------- reveal & answer ---------- */
function reveal() {
  if (!curEl || curEl.classList.contains('revealed')) return;
  curEl.classList.add('revealed', 'flip');
  setTimeout(() => curEl && curEl.classList.remove('flip'), 340);
  revealedUI(curEl, cur); Comeback.leave();
  const r = curEl.getBoundingClientRect();
  FX.ring(r.left + r.width / 2, r.top + r.height / 2, 26, 'rgba(255,255,255,.9)');
  haptic(1); SFX.reveal();
  CardSound.side(cur, 'a');
}

function revealedUI(el, c) {
  if (!practice && c.next && c.next.length === 4) el.querySelector('.iv').textContent = `good · ${c.next[2]}`;
  if (c.ex) el.querySelector('.exb').hidden = false;
  showReadBtn(el, c);
  el.querySelector('.rep').hidden = false;
  el.querySelector('.sus').hidden = false;
  el.querySelector('.edt').hidden = false;
  if (el.querySelector('.body .gl, .body [data-note]') && !LS.get('glHint', false)) { LS.set('glHint', true); setTimeout(() => toast('Tap a highlighted word for a note'), 500); }
  fit(el);   // last, so it measures the space left once the Explain button is showing
  if (el === curEl) hintUI();
}

// A tap that just misses a note in the question (between its wrapped lines, or a few px off) still opens it,
// so a fat-finger miss doesn't flip the card and show the answer
function nearNote(q, e, pad = 10) {
  if (!q) return null;
  for (const g of q.querySelectorAll('.gl, [data-note]'))
    for (const r of g.getClientRects())
      if (e.clientX > r.left - pad && e.clientX < r.right + pad && e.clientY > r.top - pad && e.clientY < r.bottom + pad) return g;
  return null;
}

// Lines written as "- one<br>- two" become a real list: left-aligned, with each wrapped line hanging under its
// own bullet, instead of a centred block where a wrapped formula looks like a new item. Only lines at the top
// level of the card count (code keeps its own <br>s), and only runs of two or more "- " lines.
function dashList(root) {
  if (!root) return;
  const lines = [[]];
  for (const n of [...root.childNodes]) { if (n.nodeName === 'BR') lines.push([]); else lines[lines.length - 1].push(n); }
  const isItem = (l) => { const t = l.find((n) => n.textContent.trim()); return !!t && t.nodeType === 3 && /^\s*[-•]\s/.test(t.data); };
  let i = 0;
  while (i < lines.length) {
    let j = i; while (j < lines.length && isItem(lines[j])) j++;
    if (j - i >= 2) {
      const ul = document.createElement('ul'); ul.className = 'dl';
      lines[i][0].before(ul);
      for (let k = i; k < j; k++) {
        const li = document.createElement('li'), t = lines[k].find((n) => n.textContent.trim());
        t.data = t.data.replace(/^\s*[-•]\s+/, '');
        li.append(...lines[k]); ul.append(li);
      }
      // the <br>s that separated the items (and the one after the last item) go
      for (let k = i; k < j; k++) { const br = ul.nextSibling; if (br && br.nodeName === 'BR') br.remove(); }
      if (ul.previousSibling && ul.previousSibling.nodeName === 'BR') ul.previousSibling.remove();
    }
    i = Math.max(j, i + 1);
  }
}

// Numbered proof lines ("1 Assume p<br>2 Assume ¬p<br>3 ⊥ by ¬ elimination on 1, 2<br>4 ¬¬p by ¬ introduction on 2, 3")
// are set out the way a natural-deduction proof is written: line numbers in a column on the left, and every line
// inside an assumption's scope indented, until the rule that discharges the assumption steps back out.
// "¬ introduction on 2, 3", "implication elim", or the short "⇒I 1-3" / "(∧E)"; a letter alone counts as I or E only
// beside line numbers or in a reason, so the formula ∀e. P(e) isn't read as ∀ elimination
const PF_SYM = '¬\\s*¬|~\\s*~|[¬~⇒→⊃∧∨∀∃⇔↔⊥]';
const PF_RULE = new RegExp(`(${PF_SYM}|double negation|negation|implication|conditional|conjunction|disjunction|universal|existential|\\band|\\bor|\\bnot)[\\s-]*(introduction|intro|elimination|elim)(?![a-z])`
  + `|(${PF_SYM})[\\s-]*([IE])(?=[\\s,:.([]*\\d)|(?:\\bby |[(\\[])(${PF_SYM})\\s*([IE])(?=[)\\]]|$)`, 'gi');
const PF_CONTRA = /\b(?:RAA|PBC|reductio(?: ad absurdum)?|(?:proof )?by contradiction)\b/i;
// what one proof line does: `opens` a scope (an assumption, or an arbitrary x), and the `rule` it uses with the lines it cites
function proofLine(t) {
  const out = { opens: /^(?:assume|suppose|assumption)\b/i.test(t) || /\bassumption\)?[.\]]?$/i.test(t) ? 'assume' : /^(?:let|take|fix|consider)\b/i.test(t) ? 'any' : '', rule: '', cites: [] };
  if (out.opens === 'assume') return out;
  let m = null; for (const x of t.matchAll(PF_RULE)) m = x;
  const c = m ? null : t.match(PF_CONTRA);
  if (!m && !c) return out;
  if (m) {
    const op = (m[1] || m[3] || m[5]).toLowerCase().replace(/\s/g, ''), kind = (m[2] || m[4] || m[6])[0].toLowerCase() === 'i' ? 'I' : 'E';
    out.rule = (/^(¬¬|~~|double)/.test(op) ? '¬¬' : /^([¬~]|neg|not)/.test(op) ? '¬' : /^([⇒→⊃]|imp|cond)/.test(op) ? '⇒' : /^(∨|disj|or)/.test(op) ? '∨' : /^(∀|univ)/.test(op) ? '∀' : /^(∃|exis)/.test(op) ? '∃' : '·') + kind;
  } else out.rule = /^⊥/.test(t) ? '·' : 'RAA';
  const at = m || c, nums = t.slice(at.index + at[0].length).matchAll(/(\d+)(?:\s*[-–—]\s*(\d+))?/g);
  for (const [, a, b] of nums) for (let k = +a; k <= Math.min(+(b || a), +a + 99); k++) out.cites.push(k);
  return out;
}
// how far in each line of a proof sits: the number of assumptions it is inside that get discharged further down.
// An assumption that is never discharged is just a premise, so it doesn't indent anything. null: not a proof
function proofDepths(texts) {
  const L = texts.map(proofLine), n = L.length, open = [], scopes = [], top = [];
  if (!L.some((l) => l.rule) || !L.some((l) => l.opens === 'assume' || l.cites.length)) return null;
  // close the scope opened at line `a` (and anything left open inside it); its last line is `end`
  const close = (a, end) => { scopes.push([a, end]); open.length = open.indexOf(a); };
  for (let i = 0; i < n; i++) {
    const { rule, opens } = L[i], cites = L[i].cites.map((c) => c - 1).filter((c) => c >= 0 && c < i);
    if (/^(⇒I|¬I|RAA|∀I)$/.test(rule)) {
      const can = open.filter((a) => L[a].opens === (rule === '∀I' ? 'any' : 'assume'));
      const a = can.filter((x) => cites.includes(x)).pop() ?? (rule === '∀I' && cites.length ? can.filter((x) => cites.some((c) => c > x)).pop() : can[can.length - 1]);
      if (a != null) close(a, i - 1);
    } else if (rule === '∨E' || rule === '∃E') {
      // the cases: assumptions made after the ∨ (or ∃) being used, cited themselves or by the line each case ends on
      const from = Math.min(...cites), used = new Set(cites.filter((c) => c > from).map((c) => (open.includes(c) ? c : top[c])));
      const as = open.filter((a) => a > from && L[a].opens === 'assume' && used.has(a));
      if (rule === '∃E' && as.length) close(as[as.length - 1], i - 1);
      if (rule === '∨E' && as.length >= 2) { const [a, b] = as.slice(-2); close(b, i - 1); close(a, b - 1); }
    }
    if (opens) open.push(i);
    top[i] = open[open.length - 1];
  }
  return texts.map((_, i) => scopes.filter(([a, b]) => i >= a && i <= b).length);
}
function proofList(root) {
  if (!root) return;
  const BLOCK = /^(DIV|P)$/;
  for (const box of [root, ...root.querySelectorAll('div, p, li, td, blockquote')]) {
    if (box.closest('pre, code, svg, .pf')) continue;
    // the box's lines, each with the <br> that ends it; a <div> or <p> is a line of its own (how Anki's editor saves them)
    const lines = []; let line = null;
    const start = () => { line = { nodes: [], end: null, block: null }; lines.push(line); };
    for (const n of [...box.childNodes]) {
      if (n.nodeType === 1 && BLOCK.test(n.nodeName)) { lines.push({ nodes: [n], end: null, block: n }); line = null; continue; }
      if (!line && n.nodeType === 3 && !n.data.trim()) continue;
      if (!line) start();
      if (n.nodeName === 'BR') { line.end = n; line = null; } else line.nodes.push(n);
    }
    const parsed = lines.map((l) => {
      if (l.nodes.some((n) => n.nodeType === 1 && (n.matches('pre, table, ul, ol, img, svg') || n.querySelector('pre, table, ul, ol, img, svg, div, p')))) return null;
      if (l.block && [...l.block.querySelectorAll('br')].some((b) => b.nextSibling)) return null;   // several lines: looked at as a box of its own
      const m = l.nodes.map((n) => n.textContent).join('').match(/^\s*(\d{1,2})[.):]?\s+(?=\S)/);
      return m && { n: +m[1], skip: m[0].length, label: m[0].trim(), text: l.nodes.map((n) => n.textContent).join('').slice(m[0].length).replace(/\s+/g, ' ').trim() };
    });
    for (let i = 0; i < lines.length; i++) {
      if (!parsed[i] || parsed[i].n !== 1) continue;
      let j = i + 1; while (j < lines.length && parsed[j] && parsed[j].n === j - i + 1) j++;
      const depths = j - i >= 2 && proofDepths(parsed.slice(i, j).map((p) => p.text));
      if (!depths) continue;
      const ol = document.createElement('ol'); ol.className = 'pf' + (j - i > 9 ? ' pf2' : '');
      lines[i].nodes[0].before(ol);
      for (let k = i; k < j; k++) {
        const li = document.createElement('li'), no = document.createElement('span'), src = lines[k].block;
        no.className = 'pfn'; no.textContent = parsed[k].label + ' ';
        li.style.setProperty('--in', depths[k - i]);
        li.append(...(src ? src.childNodes : lines[k].nodes));
        if (src) src.remove();
        if (li.lastChild && li.lastChild.nodeName === 'BR') li.lastChild.remove();
        // take the number out of the text (it may sit in a <b> of its own)
        const tw = document.createTreeWalker(li, NodeFilter.SHOW_TEXT); let cut = parsed[k].skip;
        while (cut > 0 && tw.nextNode()) { const t = tw.currentNode, c = Math.min(cut, t.data.length); t.data = t.data.slice(c); cut -= c; }
        // "on 2, 3" stays together when a long line wraps
        const tw2 = document.createTreeWalker(li, NodeFilter.SHOW_TEXT);
        while (tw2.nextNode()) tw2.currentNode.data = tw2.currentNode.data.replace(/\b(?:on|from|lines?) \d+(?:(?:, ?| and |, and | ?[-–] ?)\d+){0,2}(?!\d)/g, (s) => s.replace(/ /g, '\u00a0'));
        // and neither does a line end in the middle of a range like 2–3
        const tw3 = document.createTreeWalker(li, NodeFilter.SHOW_TEXT), rs = [];
        while (tw3.nextNode()) if (/\d[-–]\d/.test(tw3.currentNode.data)) rs.push(tw3.currentNode);
        for (const t of rs) t.replaceWith(...t.data.split(/(\d+[-–]\d+)/).filter(Boolean).map((x) => {
          if (!/^\d+[-–]\d+$/.test(x)) return x;
          const sp = document.createElement('span'); sp.className = 'nb'; sp.textContent = x; return sp;
        }));
        li.prepend(no); ol.append(li);
        if (lines[k].end) lines[k].end.remove();
      }
      i = j - 1;
    }
  }
}

// Key-word notes: key words in the question can be tapped before you answer; the answer gets the rest,
// so a word that's already noted in the question isn't highlighted a second time
function glossCard(q, a, list) {
  Interact.gloss(q, list);
  const done = (q && q.__glTexts) || [];
  Interact.gloss(a, Array.isArray(list) ? list.filter(([t]) => !done.includes(t)) : list);
}

/* ---------- explanation sheet ---------- */
let exCard = null;
let exReadId = null;   // card whose explanation you opened yourself while it was on screen
// `auto`: opened by itself after Hard/Again, when the card has already flown away, so recap it at the top
// `auto` = 'view': opened from Stats → Struggling cards, which may have no explanation yet
function openExplain(c, auto) {
  if (!c || (!c.ex && auto !== 'view')) return;
  exCard = c;
  $('#ex').dataset.tone = toneOf.get(c) ?? 0;
  if (!auto) exReadId = c.id;
  Read.stop(); delete $('#ex').dataset.mode;   // read by choice: don't pop it up again when this card is graded
  const lang = langOf(c), recap = $('#exCard');
  recap.hidden = !auto;
  if (auto) {
    recap.innerHTML = '<div class="rq"></div><div class="ra"></div>';
    drawSide(recap.firstChild, c.q); drawSide(recap.lastChild, c.a);
    dashList(recap.firstChild); dashList(recap.lastChild);
    proofList(recap.firstChild); proofList(recap.lastChild);
    formatCode(recap, lang, true, mathsy(c));
    glossCard(recap.firstChild, recap.lastChild, glOf(c));
    wrapTables(recap);
  }
  drawSide($('#exBody'), c.ex ? safeHtml(c.ex) : '<p class="muted">No explanation for this card yet.</p>');
  $('#ex h2').textContent = c.ex ? 'Explanation' : 'Card';
  $('#exBad').hidden = !c.ex; $('#exEdit').hidden = false; $('#exEdit').innerHTML = c.ex ? '<b>Edit it</b><small>Change it in your own words</small>' : '<b>Write an explanation</b><small>It shows here and after Hard or Again</small>'; $('#exAct').classList.toggle('one', !c.ex);
  proofList($('#exBody'));
  formatCode($('#exBody'), lang, false, mathsy(c));
  wrapTables($('#exBody'));
  Interact.setup($('#exBody'));   // step-through diagrams and switches
  Interact.plain($('#exBody')); Interact.plain(recap);
  for (const d of document.querySelectorAll('#exBody svg, #exBody img, #exCard img')) d.onclick = (e) => { if (e.target.closest('[data-in], .gl, [data-note]')) return; e.stopPropagation(); Zoom.open(d); };
  $('#exTopic').textContent = c.topic ? topicName(c.topic) : '';
  updateBadBtn();
  const wasOpen = !$('#ex').hidden;
  $('#ex').hidden = false; $('#exPanel').scrollTop = 0;
  Tex.narrow($('#exPanel'));
  haptic(1); if (!wasOpen) SFX.open();
}
// Wide tables get their own sideways-scrolling box, so the sheet itself never scrolls left or right
function wrapTables(root) {
  for (const t of root.querySelectorAll('table')) {
    if (t.parentElement.classList.contains('tscroll')) continue;
    const box = document.createElement('div');
    box.className = 'tscroll';
    t.replaceWith(box); box.appendChild(t);
    // let code like student.studies wrap after a dot or underscore, so the table usually fits without scrolling
    for (const code of t.querySelectorAll('code')) {
      const tw = document.createTreeWalker(code, NodeFilter.SHOW_TEXT), texts = [];
      while (tw.nextNode()) texts.push(tw.currentNode);
      for (const n of texts) {
        const parts = n.data.match(/[^._]+[._]*|[._]+/g) || [];   // "student.studies" -> ["student.", "studies"]
        if (parts.length < 2) continue;
        n.replaceWith(...parts.flatMap((s, i) => i ? [document.createElement('wbr'), s] : [s]));
      }
    }
  }
}
// `silent`: closed as a side effect (grading a card), which plays its own sound
const closeExplain = (silent) => {
  const wasOpen = !$('#ex').hidden;
  $('#ex').hidden = true; exCard = null; Zoom.close(true); Interact.hideNote(); Read.stop();
  if (wasOpen && silent !== true) { haptic(1); SFX.close(); }
};

// Explanations may contain inline SVG diagrams. Strip anything that could run code before showing them.
const safeHtml = (html) => Safe.html(html);   // cardtext.js
$('#exPanel').addEventListener('scroll', (e) => e.currentTarget.classList.toggle('scrolled', e.currentTarget.scrollTop > 4), { passive: true });
$('#ex .scrim').onclick = closeExplain;
$('#exClose').onclick = closeExplain;

function updateBadBtn() {
  const b = $('#exBad'), on = !!(exCard && exCard.bad);
  b.classList.toggle('on', on);
  b.innerHTML = on ? '<b>Flagged for a rewrite</b><small>Tap to unflag</small>' : '<b>Bad explanation?</b><small>Flag it to be rewritten</small>';
}
// Flags apply to the note, so every copy of it (review deck, parked deck, week ahead, practice cache) is updated.
function markNote(note, card, fn) {
  const mark = (list) => { for (const c of list || []) if (c.note === note) fn(c); };
  mark(deck); mark(ahead); mark(bench); if (practice) mark(practice.saved.deck); mark(history.map((h) => h.card)); mark(Object.values(mistakes.cards)); IDB.set('mistakes', mistakes); fn(card);
  if (curEl && cur && cur.note === note) curEl.querySelector('.rep').classList.toggle('on', !!((cur.reports && cur.reports.length) || cur.bad));
  IDB.get('pcache').then((pc) => { if (pc) { mark(Object.values(pc)); IDB.set('pcache', pc); } });
  saveAhead(); saveBench();
}

/* ---------- report a card ---------- */
// The faint flag at the bottom right of a revealed card. One tap per problem, tap again to undo.
let repCard = null, repChanged = false;
function openReport(c) {
  repCard = c; repChanged = false;
  const hasImg = /<img|<svg/i.test(c.q + c.a);
  const opts = [...Object.keys(REPORTS).filter((k) => (k !== 'image' || hasImg) && (k !== 'note' || glOf(c))).map((k) => [k, REPORTS[k][0]]), ...(c.ex ? [['ex', 'Bad explanation']] : [])];
  const box = $('#repList'); box.innerHTML = '';
  for (const [k, label] of opts) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'repopt'; b.dataset.k = k;
    b.innerHTML = '<span></span><i></i>'; b.firstChild.textContent = label;
    b.classList.toggle('on', k === 'ex' ? !!c.bad : (c.reports || []).includes(k));
    b.onclick = () => toggleReport(k, b);
    box.appendChild(b);
  }
  $('#report').hidden = false; haptic(1); SFX.open();
}
function toggleReport(k, b) {
  const c = repCard; if (!c) return;
  const on = !b.classList.contains('on'); b.classList.toggle('on', on); repChanged = true;
  if (k === 'ex') {
    markNote(c.note, c, (x) => { x.bad = on; });
    if (!cfg.demo && c.note) tagQueue.push({ note: c.note, on, tag: BAD_TAG });
  } else {
    markNote(c.note, c, (x) => { const r = new Set(x.reports || []); on ? r.add(k) : r.delete(k); x.reports = [...r]; });
    if (!cfg.demo && c.note) tagQueue.push({ note: c.note, on, tag: REPORTS[k][1] });
  }
  persist(); setStatus(); haptic(1); SFX.pick(on);
}
function closeReport() {
  if ($('#report').hidden) return;
  $('#report').hidden = true; SFX.close();
  if (repChanged) {
    const any = repCard && ((repCard.reports || []).length || repCard.bad);
    toast(any ? (cfg.demo ? 'Reported (demo: not sent)' : onPhone() ? 'Reported · tagged on the card' : 'Reported · tagged in Anki on next sync') : 'Report removed');
    if (!cfg.demo) sync(false);
  }
  repCard = null;
}
$('#report .scrim').onclick = closeReport;
$('#repDone').onclick = closeReport;
$('#exBad').onclick = () => {
  if (!exCard) return;
  const on = !exCard.bad, note = exCard.note;
  markNote(note, exCard, (c) => { c.bad = on; });
  if (!cfg.demo && note) tagQueue.push({ note, on, tag: BAD_TAG });
  persist(); updateBadBtn(); setStatus();
  toast(on ? (onPhone() ? 'Flagged · tagged on the card' : 'Flagged · tagged in Anki on next sync') : 'Flag removed');
  haptic(1); SFX.tick();
  if (!cfg.demo) sync(false);
};
$('#exEdit').onclick = () => { const c = exCard; if (!c) return; closeExplain(true); openEdit(c, 'ex'); };
/* ---------- edit a card ---------- */
// The faint pencil beside the pause and flag buttons on a revealed card. It changes the note's text in Anki
// (AnkiConnect updateNoteFields, or the phone's own copy in phone mode) and nothing else: the card keeps its
// schedule and history, and its explanation and key-word notes stay with it (they're keyed by note id).
// Fields are edited as they look on the card; the HTML button shows the source instead. Under them are the card's
// explanation and its tags (cardedit.js). Those two can be changed with Anki out of reach too: they wait on the phone.
let edCard = null, edBusy = false, edSrc = false, edNew = false, edNote = null, edDupOk = false;
const ED_IMG = /(<img\b[^>]*?\bsrc=)(?:"([^"]*)"|'([^']*)'|([^"'\s>]+))/gi;
const escA = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
function edMsg(text, bad) { const m = $('#edMsg'); m.textContent = text || ''; m.hidden = !text; m.classList.toggle('bad', !!bad); }
// the pictures in the fields, so they show in the editor (Anki keeps them as file names)
async function edMedia(html) {
  const names = new Set(); let m;
  ED_IMG.lastIndex = 0;
  while ((m = ED_IMG.exec(html))) { const src = m[2] ?? m[3] ?? m[4]; if (!/^(https?:|data:)/i.test(src)) names.add(src); }
  const map = {}, list = [...names];
  if (!list.length) return map;
  const res = await anki('multi', { actions: list.map((n) => {
    let f = n; try { f = decodeURIComponent(n); } catch {}
    return { action: 'retrieveMediaFile', params: { filename: f } };
  }) }, 20000).catch(() => []);
  list.forEach((n, j) => {
    const r = res[j], b64 = r && (r.result !== undefined ? r.result : r);
    if (typeof b64 === 'string' && b64) map[n] = `data:${MIME[n.split('.').pop().toLowerCase()] || 'image/png'};base64,${b64}`;
  });
  return map;
}
const edShow = (html, media) => Safe.hold(html).replace(ED_IMG, (all, pre, a, b, c) => {
  const src = a ?? b ?? c;
  return media[src] ? `${pre}"${media[src]}" data-src="${escA(src)}"` : all;
});
// what a field holds now, as Anki should store it
function edValue(f) {
  if (edSrc) return f._ta.value;
  const ed = f._ed;
  if (ed.innerHTML === f._shown) return f._raw;      // untouched: give back exactly what Anki had
  const t = Safe.parse(ed.innerHTML);   // (a template's content: no picture loads and nothing runs)
  for (const img of t.querySelectorAll('img[data-src]')) { img.setAttribute('src', img.dataset.src); img.removeAttribute('data-src'); }
  let h = Safe.release(((b) => { b.content.append(t); return b.innerHTML; })(document.createElement('template')));
  // the browser's own line breaks: <div> per line, a stray <br> at the end, styled spans from deleting across formatting
  if (!/<div\b/i.test(f._raw)) h = h.replace(/<div><br><\/div>/gi, '<br>').replace(/<div>/gi, '<br>').replace(/<\/div>/gi, '').replace(/^<br>/i, '');
  if (!/&nbsp;/i.test(f._raw)) h = h.replace(/&nbsp;/g, ' ');   // Chrome types a space at the end of a line as &nbsp;
  if (!/<span\b[^>]*style=/i.test(f._raw)) h = h.replace(/<span style="[^"]*">([\s\S]*?)<\/span>/gi, '$1');
  return h.replace(/<br>$/i, '');
}
function edField(name, value, media) {
  const f = document.createElement('div'); f.className = 'edf'; f.dataset.name = name;
  const lbl = document.createElement('span'); lbl.className = 'edl'; lbl.textContent = name;
  const ed = document.createElement('div'); ed.className = 'fld rich'; ed.contentEditable = 'true'; ed.spellcheck = true;
  ed.setAttribute('role', 'textbox'); ed.setAttribute('aria-multiline', 'true'); ed.setAttribute('aria-label', name);
  const ta = document.createElement('textarea'); ta.className = 'fld src'; ta.spellcheck = false; ta.hidden = true;
  ta.setAttribute('autocapitalize', 'off'); ta.setAttribute('autocorrect', 'off'); ta.setAttribute('aria-label', name + ' (HTML)');
  f.append(lbl, ed, ta);
  f._raw = f._orig = value; f._ed = ed; f._ta = ta; f._media = media;
  ed.innerHTML = edShow(value, media); f._shown = ed.innerHTML;
  ta.value = value;
  ed.addEventListener('paste', (e) => {   // pasted text comes in plain, not with another page's styles
    const t = e.clipboardData && e.clipboardData.getData('text/plain'); if (t == null) return;
    e.preventDefault(); document.execCommand('insertText', false, t);
  });
  const grow = () => { ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight + 2, 320) + 'px'; };
  ta.addEventListener('input', grow); f._grow = grow;
  return f;
}
function edMode(src) {
  const fields = [...$('#edFields').children, ...(ExBox.f ? [ExBox.f] : [])];
  for (const f of fields) {
    const v = edValue(f);
    if (src) { f._ta.value = v; } else { f._raw = v; f._ed.innerHTML = edShow(f._safe ? safeHtml(v) : v, f._media); f._shown = f._ed.innerHTML; }
  }
  if (!src && ExBox.f) ExBox.blank();
  edSrc = src;
  for (const f of fields) { f._ed.hidden = src; f._ta.hidden = !src; if (src) f._grow(); }
  $('#edHtml').setAttribute('aria-pressed', String(src)); $('#edHtml').classList.toggle('on', src);
}
// the sheet as Edit card (a card shown) or New card
function edLayout(isNew) {
  edNew = isNew; edNote = null; edDupOk = false;
  $('#edit h2').textContent = isNew ? 'New card' : 'Edit card';
  $('#edSave').textContent = isNew ? 'Add' : 'Save';
  $('#edMeta').hidden = !isNew; $('#edDel').hidden = isNew; $('#edDel').disabled = true;
  ExBox.clear(); TagBox.start(null);
  edAsk(false);
}
// `part` = 'ex': opened to write the explanation, so go straight to it
async function openEdit(c, part) {
  if (!c) return;
  edCard = c; edSrc = false; edBusy = false; edLayout(false);
  $('#edFields').innerHTML = ''; edMsg('Loading…');
  $('#edWhere').textContent = c.topic ? topicName(c.topic) : (c.deck || '').split('::').pop();
  $('#edit').dataset.tone = toneOf.get(c) ?? 0;
  $('#edHtml').setAttribute('aria-pressed', 'false'); $('#edHtml').classList.remove('on');
  $('#edSave').disabled = true; $('#edHtml').disabled = true;
  $('#edit').hidden = false; $('#edit .panel').scrollTop = 0; haptic(1); SFX.open();
  const rest = (tags, media) => {
    ExBox.start(cfg.demo || !c.note ? c.ex : (exAll || {})[c.note] || c.ex, media);
    if (tags) TagBox.start(tags);
    if (part !== 'ex') return;
    $('#edEx').scrollIntoView({ block: 'center' });
    if (matchMedia('(pointer: fine)').matches) ExBox.f._ed.focus();
  };
  try {
    let fields;
    if (cfg.demo || !c.note) fields = [['Front', c.q], ['Back', c.a]];   // demo cards have no note behind them
    else {
      const [n] = await anki('notesInfo', { notes: [c.note] }, 10000);
      if (!n || !n.fields) throw new Error('gone');
      edNote = n;
      fields = Object.entries(n.fields).sort((a, b) => a[1].order - b[1].order).map(([k, v]) => [k, v.value]);
    }
    if (!exAll && !cfg.demo) exAll = (await IDB.get('ex')) || null;
    const media = cfg.demo ? {} : await edMedia(fields.map((f) => f[1]).join('') + ((exAll || {})[c.note] || c.ex || ''));
    if (edCard !== c || $('#edit').hidden) return;
    for (const [name, value] of fields) $('#edFields').appendChild(edField(name, value, media));
    rest(cfg.demo || !c.note ? null : tagsNow(c.note, edNote.tags), media);
    // a field with its own styles or scripts can only be edited as HTML
    if (fields.some(([, v]) => /<(style|script)\b/i.test(v))) edMode(true);
    edMsg(''); $('#edSave').disabled = false; $('#edHtml').disabled = false; $('#edDel').disabled = false;
  } catch (e) {
    if (edCard !== c) return;
    $('#edDel').disabled = e.message !== 'gone';   // a card Anki no longer has can still go from the phone
    if (e.message !== 'gone' && !onLocal()) {   // Anki out of reach: its explanation and tags can still change, and wait here
      rest(c.tags || null, {});
      $('#edSave').disabled = false; $('#edHtml').disabled = false;
      edMsg(`Can’t reach Anki, so only the explanation${c.tags ? ' and tags' : ''} can change for now. To edit the card itself offline, turn on “Keep the whole deck on this phone” in Settings → Study without Anki while Anki is open.`);
      return;
    }
    edMsg(e.message === 'gone' ? 'This card isn’t in Anki any more.' : 'Couldn’t open this card.', true);
  }
}
function closeEdit() {
  if ($('#edit').hidden) return;
  document.activeElement && document.activeElement.blur && document.activeElement.blur();
  $('#edit').hidden = true; SFX.close(); edCard = null; edNew = false;
}
// Every copy of the edited cards on the phone (review deck, parked deck, week ahead, undo history,
// practice cache, search index) shows the new text straight away.
function edApply(byId, note, fields) {
  const fix = (c) => { const n = c && byId.get(c.id); if (n) { c.q = n.q; c.a = n.a; if (c.flip) Object.assign(c, Reverse.of(n)); } };
  for (const list of [deck, ahead, bench, practice ? practice.saved.deck : [], history.map((h) => h.card), Object.values(mistakes.cards)]) for (const c of list || []) fix(c);
  if (cur) fix(cur);
  // reworded so it no longer turns round: a mirror still waiting goes
  const dud = (c) => c.flip && c !== cur && byId.has(c.id) && !Reverse.of(byId.get(c.id)), was = deck.length;
  deck = deck.filter((c) => !dud(c)); total -= was - deck.length;
  if (!cfg.demo) {
    IDB.get('pcache').then((pc) => { if (pc) { Object.values(pc).forEach(fix); IDB.set('pcache', pc); } });
    persist(); saveAhead(); saveBench(); IDB.set('mistakes', mistakes);
    if (note && fields) Search.noteChanged(note, fields);
  }
  if (cur && curEl && byId.has(cur.id)) redrawCur();
}
function redrawCur() {
  const was = curEl, el = makeCard(cur, false);
  el.dataset.tone = was.dataset.tone;
  was.replaceWith(el); curEl = el;
  if (was.classList.contains('revealed')) { el.classList.add('revealed'); revealedUI(el, cur); } else fit(el);
}
async function saveEdit() {
  if (edNew) return saveAdd();
  if (!edCard || edBusy || $('#edSave').disabled) return;
  const c = edCard, changed = {};
  for (const f of $('#edFields').children) { const v = edValue(f); if (v !== f._orig) changed[f.dataset.name] = v; }
  // the explanation and tags as they are now, or undefined where they weren't touched
  const ex = ExBox.dirty() ? ExBox.value() : undefined, tags = TagBox.dirty() ? TagBox.value() : undefined;
  const wasTags = edNote ? tagsNow(c.note, edNote.tags) : c.tags || [];
  // kept on the phone first, so nothing here can fail; Anki gets them with the sync that follows
  const extras = async () => {
    if (ex !== undefined) await ExBox.save(c, ex);
    const moved = tags !== undefined && TagBox.save(c, wasTags, tags);
    if (moved) await persist();
    return ex !== undefined || moved;
  };
  const sendExtras = () => { setStatus(); if (!cfg.demo && c.note) sync(false); };
  if (!Object.keys(changed).length) {
    edBusy = true; const did = await extras(); edBusy = false;
    closeEdit();
    if (!did) return;
    if (cur && curEl && (cur.id === c.id || (c.note && cur.note === c.note))) redrawCur();
    toast(cfg.demo ? 'Saved (demo: only on this screen)' : onPhone() ? 'Saved' : online ? 'Saved · on its way to Anki' : 'Saved · goes to Anki at the next sync'); haptic(1); SFX.pick(true);
    sendExtras();
    return;
  }
  edBusy = true; $('#edSave').disabled = true; edMsg('Saving…');
  try {
    if (cfg.demo || !c.note) {
      const q = changed.Front ?? c.q, a = changed.Back ?? c.a;
      await extras(); closeEdit(); edApply(new Map([[c.id, { q, a }]]));
      toast('Saved (demo: only on this screen)'); haptic(1); SFX.pick(true);
      return;
    }
    const res = await anki('updateNoteFields', { note: { id: c.note, fields: changed } }, 15000);
    const later = mirrorOn() && res && res.sent === false;   // the whole deck is on the phone: Anki gets it at the next sync
    // Anki skips the change if the note is open in its Browse window, so check it took
    const [n] = await anki('notesInfo', { notes: [c.note] }, 10000);
    const nf = (n && n.fields) || {};
    if (!Object.entries(changed).every(([k, v]) => nf[k] && nf[k].value === v)) {
      edMsg('Anki didn’t take the change. If this card is open in Anki’s Browse window, close it there and save again.', true);
      return;
    }
    const more = await extras(); closeEdit();
    toast(onPhone() ? 'Saved' : later ? 'Saved · goes to Anki at the next sync' : 'Saved to Anki'); haptic(1); SFX.pick(true);
    if (later) { await mirrorCount(); setStatus(); }
    const names = Object.keys(nf).sort((a, b) => nf[a].order - nf[b].order);
    try {
      const fresh = await buildCards(await cardsInfo((n.cards && n.cards.length) ? n.cards : [c.id]), exAll || (await IDB.get('ex')) || {});
      edApply(new Map(fresh.map((x) => [x.id, x])), c.note, names.map((k) => nf[k].value));
    } catch { toast('Saved · the new text shows on the next sync'); }
    if (more) sendExtras();
  } catch (e) {
    edMsg(onLocal() ? 'Couldn’t save: ' + (e.message || e) : 'Couldn’t save: can’t reach Anki. Your changes are still here, so try again in a moment.', true);
  } finally {
    edBusy = false; if (!$('#edit').hidden) $('#edSave').disabled = false;
  }
}
// a stray tap beside the sheet doesn't throw away what you typed: × does that
const edDirty = () => [...$('#edFields').children].some((f) => edValue(f) !== f._orig) || ExBox.dirty() || TagBox.dirty();
$('#edit .scrim').onclick = () => { if (!$('#edAsk').hidden) { edAsk(false); return; } if (edDirty()) { edMsg('Tap Save to keep your changes, or × to discard them.'); haptic(1); } else closeEdit(); };
$('#edClose').onclick = closeEdit;
// iOS lays the keyboard over the page: lift the sheet above it so the field you're typing in stays in view
if (window.visualViewport) {
  const vv = visualViewport, ed = $('#edit');
  const kb = () => {
    const h = ed.hidden ? 0 : Math.max(0, Math.round(innerHeight - vv.height - vv.offsetTop));
    ed.style.setProperty('--kb', h + 'px'); ed.classList.toggle('kb', h > 60);
  };
  vv.addEventListener('resize', kb); vv.addEventListener('scroll', kb);
}
$('#edSave').onclick = saveEdit;
$('#edHtml').onclick = () => { edMode(!edSrc); haptic(1); SFX.tick(); };

/* ---------- delete a card ---------- */
// The bin in the Edit card sheet. It asks first, then deletes the card's note in Anki (AnkiConnect deleteNotes:
// Anki can only delete whole notes, so a note's other cards, such as a reversed card, go too), with the cards'
// review history. With the whole deck on the phone it goes from the phone at once and from Anki when it can be
// reached (straight away, or at the next sync). On the phone's own decks it just goes.
function edAsk(on) {
  $('#edAsk').hidden = !on; $('#edRow').hidden = on;
  if (!on) return;
  const others = edNote && edNote.cards ? edNote.cards.filter((id) => id !== (edCard && edCard.id)).length : 0;
  $('#edAskT').textContent = (others ? `Delete this card and the ${others} other card${others > 1 ? 's' : ''} made from the same note?`
    : 'Delete this card?') + (cfg.demo ? ' (Demo: only on this screen.)'
    : ` ${onPhone() ? 'It goes from this phone' : 'It goes from Anki too'}, with its review history. This can’t be undone.`);
  $('#edAskYes').disabled = false;
  $('#edAskYes').focus({ preventScroll: true });
}
$('#edDel').onclick = () => { if (!edCard || edBusy || edNew) return; edMsg(''); edAsk(true); haptic(1); SFX.tick(); };
$('#edAskNo').onclick = () => { edAsk(false); haptic(1); SFX.pick(false); };
$('#edAskYes').onclick = deleteCard;
async function deleteCard() {
  if (!edCard || edBusy) return;
  const c = edCard, note = cfg.demo ? null : c.note;
  edBusy = true; $('#edAskYes').disabled = true; edMsg('Deleting…');
  try {
    let later = false;
    if (note) {
      const res = await anki('deleteNotes', { notes: [note] }, 15000);
      later = mirrorOn() && res && res.sent === false;   // the whole deck is on the phone: Anki hears at the next sync
    }
    const ids = new Set([c.id, ...((edNote && edNote.cards) || [])]);
    closeEdit();
    dropCards(ids, note);
    toast(cfg.demo ? 'Deleted (demo: only on this screen)' : onPhone() ? 'Card deleted' : later ? 'Deleted · goes from Anki at the next sync' : 'Deleted from Anki');
    haptic(2); SFX.suspend();
    if (later) { await mirrorCount(); setStatus(); }
  } catch (e) {
    edMsg(onLocal() ? 'Couldn’t delete: ' + (e.message || e) : 'Couldn’t delete: can’t reach Anki. Try again in a moment.', true);
    $('#edAskYes').disabled = false;
  } finally { edBusy = false; }
}
// Takes deleted cards out of everything the phone holds: today's deck, the week ahead, the practice deck,
// undo history, answers waiting to be sent, the practice cache and search. The card on screen falls away.
function dropCards(ids, note) {
  const gone = (x) => !!x && (ids.has(x.id) || (note != null && x.note === note));
  const wasCur = gone(cur), before = deck.length;
  deck = deck.filter((c) => !gone(c));
  total = Math.max(doneCount, total - (before - deck.length));
  if (ahead.some(gone)) { ahead = ahead.filter((c) => !gone(c)); saveAhead(); }
  if (bench.some(gone)) { bench = bench.filter((c) => !gone(c)); saveBench(); }
  if (practice) { const s = practice.saved; s.deck = s.deck.filter((c) => !gone(c)); s.total = s.doneCount + s.deck.length; }
  Object.values(mistakes.cards).filter(gone).forEach((c) => dropMistake(c.id));
  history = history.filter((h) => !gone(h.card));
  queue = queue.filter((a) => !ids.has(a.cardId));
  if (note != null) { tagQueue = tagQueue.filter((f) => f.note !== note); ExStore.drop(note); }
  if (!cfg.demo) {
    IDB.get('pcache').then((pc) => { if (!pc) return; for (const [k, v] of Object.entries(pc)) if (gone(v)) delete pc[k]; IDB.set('pcache', pc); });
    if (note != null) Search.noteRemoved(note);
  }
  persist();
  if (wasCur && curEl) {
    const el = curEl;
    closeExplain(true); Interact.hideNote();
    // it drops away and fades, like a card into the bin
    el.classList.remove('arrive');
    el.style.transition = 'transform .45s cubic-bezier(.5,0,.75,.4), opacity .45s';
    el.style.transform = 'translateY(120px) rotate(-6deg) scale(.7)'; el.style.opacity = '0';
    $('#fly').appendChild(el);
    cur = null; curEl = null; nextEl = null;
    setTimeout(() => el.remove(), 470);
    render(true, true);
  } else if (before !== deck.length) render(true);
  setStatus(); updateUndo();
}

/* ---------- add a card ---------- */
// The + beside search at the top of the topics sheet (and "Add a card" when you're all caught up) opens the same
// sheet as New card: the fields of a note type, which deck it goes in, and its tags. From a card, its deck, note type
// and topic tags of the card on screen are filled in, so a card on the same subject is quick to add. It's made in Anki with
// AnkiConnect addNote and comes up with your new cards. With the whole deck on the phone and Anki out of reach
// it waits on the phone and goes to Anki at the next sync; on the phone's own decks it's added there.
async function edTypeFields(model, keep) {
  const names = await anki('modelFieldNames', { modelName: model }, 10000);
  const old = keep ? [...$('#edFields').children].map((f) => [f.dataset.name, edValue(f)]) : [];
  const was = new Map(old);
  $('#edFields').innerHTML = '';
  names.forEach((name, i) => $('#edFields').appendChild(edField(name, was.get(name) ?? (old[i] && !names.includes(old[i][0]) ? old[i][1] : ''), {})));
  for (const f of $('#edFields').children) f._orig = '';
  if (edSrc) edMode(true);
  edMsg(/cloze/i.test(model) ? 'Put {{c1::…}} around each part to hide.' : '');
}
async function openAdd(from) {
  edCard = from || null; edSrc = false; edBusy = false; edLayout(true);
  $('#edFields').innerHTML = ''; edMsg('Loading…');
  $('#edWhere').textContent = onPhone() ? 'On this phone' : 'Goes into Anki';
  $('#edit').dataset.tone = from ? toneOf.get(from) ?? 0 : 0;
  $('#edHtml').setAttribute('aria-pressed', 'false'); $('#edHtml').classList.remove('on');
  $('#edSave').disabled = true; $('#edHtml').disabled = true;
  $('#edDeck').innerHTML = ''; $('#edType').innerHTML = '';
  $('#edit').hidden = false; $('#edit .panel').scrollTop = 0; haptic(1); SFX.open();
  try {
    if (cfg.demo) throw new Error('demo');
    const [n] = from && from.note ? await anki('notesInfo', { notes: [from.note] }, 10000).catch(() => []) : [];
    const [decks, models] = await Promise.all([anki('deckNames', {}, 10000), anki('modelNames', {}, 10000)]);
    if (!edNew || $('#edit').hidden) return;
    const deckList = decks.filter((d) => !/^Flow Cards · moving/.test(d)).sort((a, b) => a.localeCompare(b));
    // the shown card's deck, else the deck being studied
    const want = (from && from.deck) || (typeof scopeDecks === 'function' && scopeDecks()[0]) || cfg.deck || '';
    const deckName = deckList.find((d) => d === want) || deckList.find((d) => d.toLowerCase() === want.toLowerCase())
      || deckList.find((d) => d !== 'Default') || deckList[0] || 'Default';
    if (!deckList.includes(deckName)) deckList.unshift(deckName);
    for (const d of deckList) $('#edDeck').add(new Option(d.split('::').join(' › '), d, false, d === deckName));
    const model = (n && models.includes(n.modelName) && n.modelName) || models.find((m) => m === 'Basic') || models.find((m) => !/cloze/i.test(m)) || models[0];
    if (!model) throw new Error('no note types');
    for (const m of models) $('#edType').add(new Option(m, m, false, m === model));
    $('#edTypeRow').hidden = models.length < 2;
    TagBox.start(n && n.tags ? tagsNow(from.note, n.tags) : []);
    await edTypeFields(model, false);
    ExBox.start('', {});
    $('#edSave').disabled = false; $('#edHtml').disabled = false;
    setTimeout(() => { const f = $('#edFields .fld.rich'); if (f && !$('#edit').hidden && matchMedia('(pointer: fine)').matches) f.focus(); }, 60);
  } catch (e) {
    if (!edNew) return;
    edMsg(e.message === 'demo' ? 'The demo deck can’t take new cards. Connect your own deck in Settings to add some.'
      : onLocal() ? 'Couldn’t open: ' + (e.message || e) : 'Can’t reach Anki right now. To add cards offline, turn on “Keep the whole deck on this phone” in Settings → Study without Anki while Anki is open.', true);
  }
}
$('#edType').onchange = async () => {
  $('#edSave').disabled = true;
  try { await edTypeFields($('#edType').value, true); } catch { edMsg('Couldn’t load that card type.', true); }
  $('#edSave').disabled = false; haptic(1); SFX.tick();
};
$('#edDeck').onchange = () => { haptic(1); SFX.tick(); };
async function saveAdd() {
  if (!edNew || edBusy || $('#edSave').disabled) return;
  const fields = {};
  for (const f of $('#edFields').children) fields[f.dataset.name] = edValue(f).trim();
  const first = $('#edFields').firstElementChild;
  const empty = (h) => !String(h || '').replace(/<(?!img\b)[^>]*>|&nbsp;|\s/gi, '');
  if (!first || empty(fields[first.dataset.name])) { edMsg(`Write the ${first ? first.dataset.name.toLowerCase() : 'front'} of the card first.`, true); haptic(1); return; }
  const note = { deckName: $('#edDeck').value, modelName: $('#edType').value, fields,
    tags: TagBox.value(), options: { allowDuplicate: edDupOk } };
  const ex = ExBox.value();
  if (ex && mirrorOn()) note.explanation = ex;   // the copy keeps it with the new card until Anki has made it (Mirror.made)
  edBusy = true; $('#edSave').disabled = true; edMsg('Adding…');
  try {
    const res = await anki('addNote', { note }, 15000);
    const later = mirrorOn() && res && res.sent === false;
    if (ex && !mirrorOn() && res) await ExStore.put(res, ex);
    TagBox.used(note.tags); LS.set('tagList', [...new Set([...(LS.get('tagList', []) || []), ...note.tags])]);
    closeEdit();
    if (ExStore.count()) { setStatus(); sync(false); }
    toast(onPhone() ? 'Card added' : later ? 'Added · goes to Anki at the next sync' : 'Added to Anki · it comes up with your new cards');
    haptic(1); SFX.pick(true);
    if (later) { await mirrorCount(); setStatus(); }
  } catch (e) {
    const m = String(e.message || e);
    if (/duplicate/i.test(m)) { edDupOk = true; edMsg('There’s already a card with this front. Tap Add again to add it anyway.', true); }
    else if (/no cards|empty/i.test(m)) edMsg('That card type needs more filled in to make a card.', true);
    else edMsg(onLocal() ? 'Couldn’t add: ' + m : 'Couldn’t add: can’t reach Anki. Your card is still here, so try again in a moment.', true);
  } finally {
    edBusy = false; if (!$('#edit').hidden) $('#edSave').disabled = false;
  }
}
$('#doneAdd').onclick = () => openAdd(cur || null);
$('#tAdd').onclick = () => { closeTopics(); openAdd(cur || null); };

/* ---------- code formatting ---------- */
// Cards keep code as <code>line<br>line</code>; explanations use <pre> and <code>.
// Multi-line <code> becomes a left-aligned block, `backticks` in card text become inline code,
// and C / Haskell get light syntax colouring (other topics just get the monospace look).
// Software Tools mixes shell, Makefiles, C (unit tests) and the odd Haskell, and plenty of its code chips aren't code
// at all (a line of /etc/passwd, a path, a regex, ls -l output), so each snippet there is guessed on its own and
// anything that isn't a program is left in plain monospace rather than coloured as if it were one
// (a language chosen for the card's topic or tag comes first, and a topic named after a language gets it: cardfmt.js)
function langOf(c) {
  if (!c) return null;
  const set = Fmt.of(c, 'c');
  if (set) return set === 'off' ? null : set;
  return { C: 'c', Haskell: 'hs', SoftwareTools: 'auto' }[c.topic] || (c.topic in TOPICS ? null : Fmt.byName(c));
}
// programs a shell line can start with: a word is only coloured as a command when it is one of these (or a ./path),
// so prose, regexes and table rows in a code chip ("why does the standalone bit matter\?") stay plain
const SH_CMDS = new Set(('alias apropos apt apt-get arch awk base64 basename bash bc bg brew bunzip2 bzip2 cabal cal cat cc cd chgrp chmod '
  + 'chown chroot clang clang++ clear cmake cmp code column comm command cp cpp crontab csh curl cut dash date dd declare df diff dig dirname dirs disown '
  + 'dmesg dnf docker du echo ed egrep emacs env eval exec exit expand export expr factor false fdisk fg fgrep file find finger fish fmt fold free '
  + 'g++ gcc gdb getopts ghc ghci git gpg grep groups gsed gunzip gzip hash head help hexdump history host hostname htop id ifconfig info install ip '
  + 'java javac jobs join journalctl jq kill killall ld ldd less let ln local locate logger ls lsblk lsof make man md5sum mesg mkdir mktemp more '
  + 'mount mv nano nc nice nl nm node nohup npm objdump od open passwd paste patch perl pgrep ping pip pip3 pkill popd printenv printf ps pushd '
  + 'pwd python python3 read readelf readlink realpath reboot renice rev rg rm rmdir rsync ruby scp screen sed sendmail seq service set sftp sh '
  + 'sha256sum shift shopt shuf shutdown sleep sort source split sqlite3 ss ssh ssh-add ssh-agent ssh-copy-id ssh-keygen ssh-keyscan stack stat '
  + 'strace strings stty su sudo systemctl tac tail tar tee test time timeout tldr tmux top touch tr trap tree true type ulimit umask unalias uname '
  + 'unexpand uniq unset unzip updatedb uptime useradd usermod valgrind vi vim wait wall watch wc wget whatis whereis which who whoami write xargs '
  + 'xdg-open xxd xz yes zcat zip zsh afl-fuzz').split(' '));
const SH_KW_START = /^(?:(?:if|while|until|elif)\s+\[|for\s+\w+\s+in\b|case\s+\S+\s+in\b|function\s+\w+)/;   // not C's if (…) / for (…), nor "for many inputs"
// a word that runs a program: a known command, or a path to one (./prog, /bin/cp, ~/bin/x)
const isCmd = (w) => SH_CMDS.has(w) || /^(?:\.{1,2}|~)?\/[\w.+/-]*[\w+-]$/.test(w) && !/\/$/.test(w);
// does some line of this run a program? (first word, or after | && || ; $( , past VAR=x and sudo)
function hasShellCmd(text) {
  for (let l of text.split('\n')) {
    l = l.replace(/^[ \t]*\$[ \t]+/, '').trim();
    if (!l || /^#/.test(l)) continue;
    if (SH_KW_START.test(l) || /^[A-Za-z_]\w*\(\)\s*\{/.test(l)) return true;
    for (const seg of l.split(/\|\|?|&&|;|\$\(|`/)) {
      const ws = seg.trim().split(/\s+/).filter((w) => !/^[A-Za-z_]\w*=/.test(w));
      while (ws.length > 1 && /^(?:if|while|until|then|do|else|elif|!|sudo|time|exec|nohup|xargs|env)$/.test(ws[0])) ws.shift();
      if (ws[0] && isCmd(ws[0])) return true;
    }
  }
  return false;
}
// a sentence (an error message, a label) rather than code: "No instance for (Num String) arising from…"
const isMessage = (l) => /^[A-Z][a-z]+:?(?:\s+[a-z]{2,}[,:]?){2,}/.test(l.trim());
// one line that is data, not a command
function isDataLine(l) {
  l = l.trim();
  if (!l) return true;
  if (/^[-dlcbps][-rwxsStT]{9}[.+@]?(?:\s|$)/.test(l)) return true;                         // -rw-r--r-- (ls -l output)
  if (/^[^\s:=|;&<>$`'"(){}]*(?::[^:\n|;&<>$`]*){2,}$/.test(l)) return true;                 // colon records: passwd, group, PATH lists, gcc's file:line:col
  if (/^[\w./-]+:\d+(?::\d+)?:\s/.test(l)) return true;                                        // a compiler message, main.c:3:5: error: …
  if (/^:/.test(l)) return true;                                                              // a vim command like :wq
  if (/^(?:Ctrl|Cmd|Alt|Option|Shift|Meta|[CM])[-+]\S/.test(l)) return true;                  // a key, Ctrl-D / C-x
  if (/^[A-Z][a-z]/.test(l) && !/(?:^|\s)-\w|[|;&<>$]/.test(l)) return true;                  // a message or a name: "No such file or directory", Makefile
  if (!/\s/.test(l)) return !/^(?:\$|--?[A-Za-z]|[A-Za-z_]\w*=|\d+$)/.test(l);                  // one token: a path, file, regex, glob, word… (but $VAR, -flag, X=1, 42 are shell)
  return false;
}
function guessLang(text) {
  const bare = text.replace(/'[^'\n]{2,}'|"(?:[^"\\\n]|\\.)*"/g, '""');   // what's in quotes (an awk program, a message) says nothing
  if (/^[ \t]*sqlite>/m.test(text)) return 'sql';
  if (/^\s*(?:SELECT|INSERT|CREATE|UPDATE|DELETE|DROP|ALTER|COMMIT|ROLLBACK|PRAGMA)\b|^\s*BEGIN(?:\s+TRANSACTION)?\s*;|\b(?:PRIMARY|FOREIGN)\s+KEY\b|\bREFERENCES\b|\b(?:WHERE|FROM|ORDER\s+BY|GROUP\s+BY)\s+\w|^\s*(?:ORDER|GROUP)\s+BY\b|^\s*LIMIT\s+\d/m.test(bare)) return 'sql';
  if (/#include|\b(?:int|void|char|float|double|struct|unsigned|bool|size_t)\b[\s*]+\w+\s*[(=;,[]|(?<![\\\s]);\s*(?:\}|$)|(?<![$\w])[A-Za-z_]\w*\([^()\n]*\)(?!\s*\{)|->\w|\b(?:NULL|assert|return)\b/m.test(bare)
    && !/^\s*[\w-]+\s*\(\)\s*\{/m.test(bare) && !hasShellCmd(text)) return 'c';
  if (/^\s*\w+\s*::|\bwhere\b|\s->\s.*=|^\s*import\s+[A-Z]|\w+\s*<-\s|\\\w+\s*->/m.test(bare) && !hasShellCmd(text)) return 'hs';
  const lines = text.split('\n');
  if (/^(?![A-Z][a-z])[\w.%/$()-]+(?:[ \t]+[\w.%/$()-]+)*[ \t]*:(?![=:])(?:[ \t]|$)/m.test(text) && (/\n\t|\n {4}\S|\$[(@<^]/.test(text) || /^[\w.%/-]+[ \t]*:[ \t]*[\w%/-]+\.\w+/.test(text))) return 'make';
  if (/^[A-Za-z_]\w*[ \t]+(?:[:+?]?=|::=)(?:[ \t]|$)/m.test(text)) return 'make';   // CC = gcc (shell allows no spaces round =)
  if (lines.every(isDataLine)) return null;
  // only colour it as shell when it runs something we know (a regex, a table row or a sentence has no command in it)
  // (tests like [ "$x" -eq 5 ], $VARs, redirections and && / || are shell even with no command named)
  return hasShellCmd(text) || /^[ \t]*\$[ \t]/m.test(text) || /^[A-Za-z_]\w*=\S/m.test(text)
    || /(?:^|\s)\[\[?(?:\s|$)|\$(?:\{|[A-Za-z_]\w*|\d|[(?@*#!$-])|(?:^|\s)\d?>>?(?:&\d)?(?=[\s\w./~]|$)|&&|\|\|/m.test(text) ? 'sh' : null;
}
// languages Milo's own cards don't use, looked for first when a topic is set to "Mixed, work it out"
function guessWide(text) {
  if (/^\s*(?:def\s+\w+\s*\(.*\)\s*(?:->.*)?:|class\s+\w+(?:\(.*\))?:|elif\b.*:|from\s+[\w.]+\s+import\b|import\s+[a-z_][\w.]*(?:\s+as\s+\w+)?\s*$|for\s+.+\s+in\s+.+:|(?:if|while|with|try|except)\b[^;{]*:\s*(?:#.*)?$)|\bprint\(|\blambda\s+\w+:|\bself\.\w/m.test(text)) return 'py';
  if (/\b(?:public|private|protected)\s+(?:static\s+|final\s+|abstract\s+|override\s+)*[\w<>[\]]+[\s(]|\bSystem\.out\.|\bConsole\.(?:Write|Read)|^\s*import\s+java|^\s*using\s+[A-Z][\w.]*;/m.test(text)) return 'java';
  if (/\b(?:const|let|var)\s+[\w${}[\], ]+\s*=|\bfunction\b\s*\*?\s*\w*\s*\(|=>\s*[\w({[]|\bconsole\.\w+\(|\bdocument\.\w|===/.test(text) && !/^\s*\w+\s*::/m.test(text)) return 'js';
  return null;
}
const HL = (() => {
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const span = (cls, s) => (cls ? `<span class="hl-${cls}">${esc(s)}</span>` : esc(s));
  const words = (s) => new Set(s.split(' '));
  const C_KW = words('auto break case continue default do else for goto if return sizeof switch while typedef struct union enum static extern register const volatile inline restrict _Bool _Static_assert NULL true false EOF');
  const C_TY = words('int char short long float double void unsigned signed bool size_t ssize_t FILE ptrdiff_t intptr_t uintptr_t');
  const SH_KW = words('if then else elif fi for while until do done case esac in function return export local select time');
  const HS_KW = words('module import qualified as hiding where let in case of if then else do data type newtype class instance deriving infixl infixr infix forall');
  const SQL_KW = words('SELECT FROM WHERE AND OR NOT NULL IS IN LIKE BETWEEN AS ON JOIN INNER LEFT RIGHT OUTER CROSS NATURAL USING GROUP BY ORDER HAVING LIMIT OFFSET DISTINCT ALL UNION EXCEPT INTERSECT INSERT INTO VALUES UPDATE SET DELETE CREATE TABLE VIEW INDEX DROP ALTER ADD COLUMN PRIMARY FOREIGN KEY REFERENCES UNIQUE DEFAULT CHECK CONSTRAINT BEGIN COMMIT ROLLBACK TRANSACTION PRAGMA ASC DESC CASE WHEN THEN ELSE END EXISTS IF CASCADE');
  const SQL_TY = words('INTEGER INT TEXT REAL BLOB NUMERIC VARCHAR CHAR BOOLEAN DATE DATETIME FLOAT DOUBLE');
  const PY_KW = words('False None True and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield match case');
  const PY_TY = words('int float str bool list dict set tuple bytes object complex frozenset self cls range type');
  const JS_KW = words('async await break case catch class const continue debugger default delete do else export extends false finally for from function get if import in instanceof let new null of return set static super switch this throw true try typeof undefined var void while with yield interface enum implements readonly');
  const JS_TY = words('string number boolean any unknown never Array Object String Number Boolean Map Set Promise Date Math JSON Error');
  const JV_KW = words('abstract assert break case catch class const continue default do else enum extends false final finally for foreach goto if implements import in instanceof interface internal is namespace native new null out override package private protected public readonly record ref return sealed static super switch synchronized this throw throws transient true try using var virtual volatile while yield get set async await');
  const JV_TY = words('int char short long float double void boolean bool byte string decimal object');
  const OPCH = '-!#$%&*+./<=>?@\\\\^|~:';
  const RE = {
    c: new RegExp([
      String.raw`(?<com>\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$))`,
      String.raw`(?<pre>^[ \t]*#[^\n]*)`,
      String.raw`(?<str>"(?:[^"\\\n]|\\.)*"?|'(?:[^'\\\n]|\\.)*'?)`,
      String.raw`(?<num>(?<![\w.])(?:0[xX][\da-fA-F]+|\d+\.?\d*(?:[eE][+-]?\d+)?|\.\d+(?:[eE][+-]?\d+)?)[uUlLfF]*)`,
      String.raw`(?<id>[A-Za-z_]\w*)`,
    ].join('|'), 'gm'),
    // shell works in whole words: /usr/local/bin is one word (not the keyword "local"), goblin:1000 is one word (no number in it)
    sh: new RegExp([
      String.raw`(?<prm>^[ \t]*\$(?=[ \t]))`,
      String.raw`(?<com>(?<!\S)#[^\n]*)`,
      String.raw`(?<str>"(?:[^"\\\n]|\\.)*"?|'[^'\n]*'?)`,
      String.raw`(?<pre>\$(?:\{[^}\n]*\}|\w+|[@#?*!$0-9-]|\(\(?)?)`,
      String.raw`(?<op>(?<!\S)\d?>&\d|(?<!\S)\d>>?|\|\||&&|[|;&]|>>?|<)`,
      String.raw`(?<flag>(?<!\S)--?[A-Za-z0-9][\w.-]*)`,
      String.raw`(?<asg>(?<![^\s;&|(])[A-Za-z_]\w*(?==))`,
      String.raw`(?<num>(?<![^\s(])\d+(?=[\s|;&<>)]|$))`,
      String.raw`(?<id>(?:[^\s|;&<>()"'\x60$\\]|\\.)+)`,
    ].join('|'), 'gm'),
    sql: new RegExp([
      String.raw`(?<com>--[^\n]*)`,
      String.raw`(?<str>'(?:[^'\n]|'')*'?|"[^"\n]*"?)`,
      String.raw`(?<num>(?<![\w.])\d+(?:\.\d+)?(?![\w.]))`,
      String.raw`(?<id>\.?[A-Za-z_]\w*)`,
    ].join('|'), 'gm'),
    py: new RegExp([
      String.raw`(?<com>#[^\n]*)`,
      String.raw`(?<str>(?<!\w)(?:[rRbBfFuU]{1,2})?(?:"""[\s\S]*?(?:"""|$)|'''[\s\S]*?(?:'''|$)|"(?:[^"\\\n]|\\.)*"?|'(?:[^'\\\n]|\\.)*'?))`,
      String.raw`(?<pre>^[ \t]*@[\w.]+)`,
      String.raw`(?<num>(?<![\w.])(?:0[xXbBoO][\da-fA-F_]+|\d[\d_]*\.?\d*(?:[eE][+-]?\d+)?|\.\d+)j?)`,
      String.raw`(?<id>[A-Za-z_]\w*)`,
    ].join('|'), 'gm'),
    js: new RegExp([
      String.raw`(?<com>\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$))`,
      String.raw`(?<str>"(?:[^"\\\n]|\\.)*"?|'(?:[^'\\\n]|\\.)*'?|\x60(?:[^\x60\\]|\\[\s\S])*\x60?)`,
      String.raw`(?<num>(?<![\w.$])(?:0[xXbBoO][\da-fA-F_]+|\d[\d_]*\.?\d*(?:[eE][+-]?\d+)?|\.\d+)n?)`,
      String.raw`(?<id>[A-Za-z_$][\w$]*)`,
      String.raw`(?<op>=>)`,
    ].join('|'), 'gm'),
    java: new RegExp([
      String.raw`(?<com>\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$))`,
      String.raw`(?<pre>@[A-Za-z]\w*|^[ \t]*#[^\n]*)`,
      String.raw`(?<str>"(?:[^"\\\n]|\\.)*"?|'(?:[^'\\\n]|\\.)*'?)`,
      String.raw`(?<num>(?<![\w.])(?:0[xXbB][\da-fA-F_]+|\d[\d_]*\.?\d*(?:[eE][+-]?\d+)?|\.\d+)[fFdDlLmM]?)`,
      String.raw`(?<id>[A-Za-z_]\w*)`,
    ].join('|'), 'gm'),
    hs: new RegExp([
      String.raw`(?<com>(?<![${OPCH}])--+(?![${OPCH}])[^\n]*|\{-[\s\S]*?(?:-\}|$))`,
      String.raw`(?<str>"(?:[^"\\\n]|\\.)*"?|(?<![\w'])'(?:[^'\\\n]|\\.)')`,
      String.raw`(?<num>(?<![\w.'])\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)`,
      String.raw`(?<id>[A-Za-z_][\w']*)`,
      String.raw`(?<op>::|->|=>|<-|\x60[^\x60\n]+\x60|(?<![${OPCH}])[=|\\](?![${OPCH}]))`,
    ].join('|'), 'gm'),
  };
  // a command: first word on a line, or after a pipe, && / ||, ; ( or $( , or after if/while/then/do/sudo/xargs/…
  const SH_CMD = /(?:^|[|;&({!]|\$\(|(?:^|\s)(?:sudo|then|do|else|elif|if|while|until|time|exec|xargs|env|nohup|watch|command|builtin)\s)\s*(?:\$\s+)?$/;
  function kind(lang, id, text, end, start) {
    const before = text.slice(text.lastIndexOf('\n', start - 1) + 1, start);
    if (lang === 'c') {
      if (C_KW.has(id)) return 'k';
      if (C_TY.has(id) || /_t$/.test(id)) return 't';
      return /^\s*\(/.test(text.slice(end)) ? 'f' : '';
    }
    if (lang === 'sh') {
      const cmd = SH_CMD.test(before);
      if (SH_KW.has(id) && (cmd || (id === 'in' && /\b(?:for|select|case)\s+\S+\s+$/.test(before)))) return 'k';
      return cmd && isCmd(id) ? 'f' : '';   // only a program we know: not a word of a sentence, a regex or a table cell
    }
    if (lang === 'sql') {
      if (id[0] === '.') return /^\s*(?:sqlite>\s*)?$/.test(before) ? 'f' : '';   // .tables, .schema: sqlite's own commands
      const u = id.toUpperCase();
      if (id === u && SQL_KW.has(u)) return 'k';                                      // keywords as written in capitals only
      if (id === u && SQL_TY.has(u)) return 't';
      return /^\s*\(/.test(text.slice(end)) && /^(?:COUNT|SUM|AVG|MIN|MAX|LOWER|UPPER|LENGTH|COALESCE|ROUND)$/i.test(id) ? 'f' : '';
    }
    if (lang === 'py' || lang === 'js' || lang === 'java') {
      const [kw, ty] = { py: [PY_KW, PY_TY], js: [JS_KW, JS_TY], java: [JV_KW, JV_TY] }[lang], dot = /\.\s*$/.test(before), call = /^\s*\(/.test(text.slice(end));
      if (!dot && kw.has(id)) return 'k';
      if (!dot && ty.has(id)) return 't';
      if (/^[A-Z]\w*[a-z]/.test(id) && !dot) return 't';                               // a class, by its capital
      return call ? 'f' : '';
    }
    if (HS_KW.has(id)) return 'k';
    if (/^[A-Z]/.test(id)) return 't';
    return /^\s*$/.test(before) ? 'f' : '';     // a name at the start of a line is (usually) being defined
  }
  function lex(text, lang) {
    const re = RE[lang];
    re.lastIndex = 0; let out = '', last = 0, m;
    while ((m = re.exec(text))) {
      if (!m[0]) { re.lastIndex++; continue; }
      const g = m.groups;
      const cls = g.prm ? 'd' : g.com ? 'c' : g.pre || g.asg ? 'p' : g.str ? 's' : g.num ? 'n' : g.flag ? 't' : g.op ? 'o' : g.id ? kind(lang, g.id, text, re.lastIndex, m.index) : '';
      out += esc(text.slice(last, m.index)) + span(cls, m[0]);
      last = re.lastIndex;
    }
    return out + esc(text.slice(last));
  }
  // a terminal session: only the lines after a "$ " prompt (and their \ continuations) are commands, the rest is output
  function shell(text) {
    if (!/^[ \t]*\$[ \t]/m.test(text) || !text.includes('\n')) return lex(text, 'sh');
    let cont = false;
    return text.split('\n').map((l) => {
      const code = cont || /^[ \t]*\$[ \t]/.test(l); cont = code && /\\$/.test(l);
      return code ? lex(l, 'sh') : esc(l);
    }).join('\n');
  }
  // Makefile: targets, variables and $(…) / $@ $< $^, with each recipe line coloured as shell
  const MKVAR = /\$(?:\([^)]*\)|\{[^}]*\}|[@<^?*%+])/g;
  function make(text) {
    return text.split('\n').map((l) => {
      let m;
      if (/^\t| {4}/.test(l)) {   // a recipe: shell, with make's own $(VAR) / $@ / $< kept whole
        const ws = l.match(/^\s*/)[0], vs = [];
        const body = l.slice(ws.length).replace(MKVAR, (v) => `\u0001${vs.push(v) - 1}\u0002`);
        return esc(ws) + lex(body, 'sh').replace(/\u0001(\d+)\u0002/g, (m, i) => span('p', vs[i]));
      }
      if (/^\s*#/.test(l)) return span('c', l);
      const vars = (s) => esc(s).replace(MKVAR, (v) => span('p', v));
      if ((m = l.match(/^(\s*)([A-Za-z_][\w.]*)(\s*(?:[:+?!]?=|::=))(.*)$/))) return esc(m[1]) + span('p', m[2]) + span('o', m[3]) + vars(m[4]);
      if ((m = l.match(/^(\s*)([^:#=\n]+?)(\s*::?)(?!=)(.*)$/))) return esc(m[1]) + `<span class="hl-f">${vars(m[2])}</span>` + span('o', m[3]) + vars(m[4]);
      return vars(l);
    }).join('\n');
  }
  // an interactive session (ghci>, sqlite>, $): the prompt is dim, what's typed after it is code, and the
  // program's replies are left plain unless they are code themselves (ghci's "map :: (a -> b) -> …")
  function session(text, lang, prompt) {
    let cont = false;
    return text.split('\n').map((l) => {
      let m, note = '';
      if (!cont && (m = l.match(/^(.*?\S)(\s{2,}#\s.*)$/)) && !/^[ \t]*\$/.test(l)) { l = m[1]; note = span('c', m[2]); }   // "ghci> :r    # reload"
      if ((m = l.match(/^([ \t]*)\$([ \t]+)(.*)$/))) { cont = /\\$/.test(l); return esc(m[1]) + span('d', '$') + esc(m[2]) + shell(m[3]) + note; }
      if (cont) { cont = /\\$/.test(l); return lex(l, 'sh') + note; }
      if ((m = l.match(prompt))) {
        const [, ws, p, gap, rest] = m, c = (rest.match(/^:\S*/) || [''])[0];
        const typed = c ? span('d', c) + (/^:(?:t|type|k|kind|i|info)$/.test(c) ? lex(rest.slice(c.length), lang) : esc(rest.slice(c.length))) : lex(rest, lang);
        return esc(ws) + span('d', p) + esc(gap) + typed + note;
      }
      // a reply: ghci's types and definitions are code, its messages ("No instance for …", "*** Exception") and sqlite's rows are not
      return (lang === 'hs' && !isMessage(l) && !/^\s*(?:\*\*\*|<interactive>)/.test(l) ? lex(l, lang) : esc(l)) + note;
    }).join('\n');
  }
  // a line of a C / Haskell card that is really a terminal command (gcc …, ./prog, ghci File.hs)
  const toolLine = (l) => /^[ \t]*(?:\$[ \t]+)?(?:gcc|clang|cc|ghc|ghci|cabal|stack|make|valgrind|gdb|lldb|\.{1,2}\/[\w.-]+)(?=\s|$)/.test(l);
  const plainLines = (text) => text.split('\n').every((l) => !l.trim() || isMessage(l));
  return function hl(text, lang) {
    if (lang === 'mix') lang = guessWide(text) || 'auto';
    if (lang === 'auto') lang = guessLang(text);
    if ((lang === 'py' || lang === 'js' || lang === 'java') && text.split('\n').every((l) => !l.trim() || /^[ \t]*(?:\$[ \t]+)?(?:python3?|pip3?|node|npm|npx|javac?|dotnet)\s+[\w./-]/.test(l) && !/[=(;]/.test(l))) lang = 'sh';   // how to run it
    if (lang === 'hs' && /^[ \t]*ghci>/m.test(text)) return session(text, 'hs', /^([ \t]*)(ghci>|λ>|Prelude>)([ \t]?)(.*)$/);
    if (lang === 'sql' && /^[ \t]*sqlite>/m.test(text)) return session(text, 'sql', /^([ \t]*)(sqlite>|\.\.\.>)([ \t]?)(.*)$/);
    if ((lang === 'c' || lang === 'hs') && text.split('\n').some(toolLine) && text.split('\n').every((l) => !l.trim() || toolLine(l) || /^\s*#\s/.test(l))) lang = 'sh';
    if (/^(c|hs|sql|py|js|java)$/.test(lang) && plainLines(text)) return esc(text);   // an error message, not code
    if (lang === 'sh') return shell(text);
    if (lang === 'make') return make(text);
    return RE[lang] ? lex(text, lang) : esc(text);
  };
})();
function codeText(el) {
  const c = el.cloneNode(true);
  c.querySelectorAll('br').forEach((b) => b.replaceWith('\n'));
  return c.textContent.replace(/ /g, ' ').replace(/\n$/, '');
}
function formatCode(root, lang, isCard, maths) {
  if (isCard) { // `like this` in plain card text → inline code
    const tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), hits = [];
    while (tw.nextNode()) if (/`[^`\n]+`/.test(tw.currentNode.data) && !tw.currentNode.parentElement.closest('code,pre')) hits.push(tw.currentNode);
    for (const n of hits) {
      const tmp = document.createElement('span');
      tmp.innerHTML = n.data.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/`([^`\n]+)`/g, '<code>$1</code>');
      n.replaceWith(...tmp.childNodes);
    }
    for (const el of [...root.querySelectorAll('code')]) {
      if (el.closest('pre') || !(el.querySelector('br') || el.textContent.includes('\n'))) continue;
      const pre = document.createElement('pre');
      pre.textContent = codeText(el); el.replaceWith(pre);
      if (pre.nextSibling && pre.nextSibling.nodeName === 'BR') pre.nextSibling.remove();
    }
  }
  for (const el of root.querySelectorAll('pre, code')) {
    if (el.tagName === 'CODE' && el.closest('pre')) continue;
    if ([...el.querySelectorAll('*')].some((n) => !/^(BR|CODE)$/.test(n.nodeName))) continue; // leave rich markup alone
    if (el.tagName === 'PRE') el.classList.add('code');
    el.innerHTML = HL(codeText(el), lang);
  }
  // inline code wraps only at spaces: keep a short token like `-l` or `--ignore-case` whole, so a line never ends on a bare "-"
  for (const el of root.querySelectorAll('code')) {
    if (el.closest('pre')) continue;
    const tw = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), ts = [];
    while (tw.nextNode()) if (/\S-|-\S/.test(tw.currentNode.data)) ts.push(tw.currentNode);
    for (const n of ts) {
      const parts = n.data.split(/(\S*-\S*)/);
      n.replaceWith(...parts.filter(Boolean).map((t) => {
        if (!t.includes('-') || /\s/.test(t) || t.length > 24) return document.createTextNode(t);
        const sp = document.createElement('span'); sp.className = 'nb'; sp.textContent = t; return sp;
      }));
    }
    // a long run with no spaces (a passwd line) may only break after a : , ; = & or ?, never mid-word; a path stays whole
    // unless it is too long for a line by itself, and then it breaks before a /
    const tw2 = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), ls = [];
    while (tw2.nextNode()) if (/\S{13,}/.test(tw2.currentNode.data) && !tw2.currentNode.parentElement.closest('.nb')) ls.push(tw2.currentNode);
    for (const n of ls) {
      const bits = n.data.replace(/\S{13,}/g, (w) => w.replace(/([:,;=&?])(?=.)/g, '$1\u0000').split('\u0000').map((p) => (p.length > 24 ? p.replace(/(?<=.)(?=\/)/g, '\u0000') : p)).join('\u0000')).split('\u0000');
      if (bits.length < 2) continue;
      n.replaceWith(...bits.flatMap((t, i) => (i ? [document.createElement('wbr'), t] : [t])));
    }
  }
  formatMath(root, maths);
}

// Maths in card text, outside code. Cards write sums with Unicode limits (Σᵢ₌₁ⁿ i): those tiny letters come from a
// fallback font in most themes and sit squashed beside the Σ, so a big operator with limits is set as a small stack,
// upper limit over the sign and lower limit under it, glued to the term after it. A limit (limₙ→∞ e(n)/n, also
// lim_{n→∞} or lim<sub>n→∞</sub>) is set the same way, n→∞ under the lim, and never breaks from what it is the limit of.
// A line also never breaks inside a short bracketed expression like n(n + 1)/2, and breaks after an = or + rather than before it.
const BIG_OP = new RegExp(`(?<![A-Za-z])(lim|[Σ∑∏⋃⋂])(?:_\\{([^{}]{1,20})\\}|_\\(([^()]{1,20})\\)|([${Interact.SUB}]+(?: ?(?:→|->) ?(?:[−-]?∞|[${Interact.SUB}]+|[0-9A-Za-z]{1,3}[⁺⁻]?)|∈[A-Za-zℕℤℚℝ𝔹])?))?(?:\\^\\{([^{}]{1,20})\\}|([${Interact.SUP}]+))? ?`, 'g');
const BIG_END = /(?<![A-Za-z])(lim|[Σ∑∏⋃⋂])$/;
// the stack: the sign (or lim) with its limits, as span.lim > .op .lo .up
function limStack(op, lo, up) {
  const lim = document.createElement('span'); lim.className = op === 'lim' ? 'lim lw' : 'lim';
  for (const [cls, t] of [['op', op], ['lo', lo], ['up', up]]) {
    const c = document.createElement('span'); c.className = cls; c.textContent = t; lim.appendChild(c);
  }
  return lim;
}
const MATH_OP = /(?<=\S) (?=[=+−×÷·≤≥≠<>→⇒⇔↔∧∨∪∩∈≡:] )/g;
const BRACKETED = /[^\s()]*\([^()]{1,20}\)(?:\([^()]{1,20}\)|[^\s(),;:!?])*/g;
// a/b in maths text, as [start, numerator end, denominator start, end] spans: the numerator runs back from the / over a term like n(n + 1)
// or (n² + 3n + 2), the denominator forward over a number, letter or bracketed group. Prose with a slash (and/or,
// I/O, truth table/behaviour), paths, dates and chains like 12/10/2026 are left alone.
const FRAC_STOP = new Set([...' \u00a0\t\n,;:=+−-<>≤≥≠→⇒⇔↔∧∨∈∪∩≡±|[]{}"\'']);
// whether numbers with a slash on this card are fractions: its topic or deck says maths, or its own words and signs do
const MATHS_TOPIC = /math|statistic|calculus|algebra|probabilit|arithmetic|trigonometry|geometry\b/i;
const MATHS_TEXT = /[√∫∑Σ∏π∞÷]|\bP\([^)]{1,30}\)|\d\s*[=+×]\s*\d|\b(?:fractions?|simplif\w+|probabilit\w+|numerator|denominator|integral|derivative|equation|quadratic)\b/i;
const NOT_FRACTION = /\bBP\b|blood pressure|mm\s?Hg|systolic|diastolic|\bvision\b|visual acuity|time signature/i;
function mathsy(c) {
  if (!c) return false;
  const set = Fmt.of(c, 'm');   // chosen for its topic or tag: 'off' leaves everything but LaTeX as it was typed
  if (set) return set === 'off' ? 'off' : true;
  if (MATHS_TOPIC.test(`${c.topic || ''} ${c.deck || ''}`)) return true;
  const t = `${c.q || ''} ${c.a || ''}`.replace(/<[^>]*>/g, ' ');
  return MATHS_TEXT.test(t) && !NOT_FRACTION.test(t);
}
const FRAC_FN = /^(log|ln|sin|cos|tan|exp|max|min|mod|lim|gcd|lcm|deg|var)/i;
// `maths`: the card is about maths (mathsy below). On any other, two plain numbers or two labels aren't taken for a
// fraction: a blood pressure of 120/80, open 24/7, 20/20 vision, a date, the S1/S2 heart sounds.
function findFracs(s, maths = true) {
  const out = [];
  const close = (i) => { let d = 0; for (let k = i; k < s.length; k++) { if (s[k] === '(') d++; else if (s[k] === ')' && --d === 0) return k; } return -1; };
  const open = (i) => { let d = 0; for (let k = i; k >= 0; k--) { if (s[k] === ')') d++; else if (s[k] === '(' && --d === 0) return k; } return -1; };
  for (let sl = s.indexOf('/'); sl >= 0; sl = s.indexOf('/', sl + 1)) {
    if (s[sl - 1] === '/' || s[sl + 1] === '/' || out.length && sl < out[out.length - 1][3]) continue;   // a slash inside the last fraction
    // n! / (k!(n−k)!) is written with spaces: allowed when a side is clearly a formula (a factorial or brackets)
    const sp = s[sl - 1] === ' ' && s[sl + 1] === ' ', ne = sp ? sl - 1 : sl, ds = sp ? sl + 2 : sl + 1;
    let a = ne - 1;
    while (a >= 0) {
      if (s[a] === ')') { const o = open(a); if (o < 0) break; a = o - 1; }
      else if (s[a] === '(' || s[a] === '/' || FRAC_STOP.has(s[a])) break;
      else a--;
    }
    a++;
    let b = ds;
    while (b < s.length) {
      if (s[b] === '(') { const c = close(b); if (c < 0) break; b = c + 1; }
      else if (s[b] === '.' && /\d/.test(s[b - 1] || '') && /\d/.test(s[b + 1] || '')) b++;
      else if (s[b] === ')' || s[b] === '/' || s[b] === '.' || s[b] === '·' || s[b] === '×' || FRAC_STOP.has(s[b]) || s[b] === '?' || s[b] === '!' && !/[\w)]/.test(s[b - 1] || '')) break;
      else b++;
    }
    const num = s.slice(a, ne), den = s.slice(ds, b), both = num + ' ' + den;
    if (!num || !den || s[b] === '/' || s[a - 1] === '/') continue;               // chains: dates, paths
    if (sp && (!/[!(]/.test(both) || / \/ /.test(s.slice(Math.max(0, a - 12), a)) || / \/ /.test(s.slice(b, b + 12)))) continue;  // 119 / 2 in C prose, Pascal rows 1 / 1 1 / 1 2 1
    if (/[A-Za-z]{2,}/.test(both.replace(/[A-Za-z]+(?=\()/g, (w) => (FRAC_FN.test(w) && w.length <= 4 ? '' : w)).replace(/\b(log|ln|sin|cos|tan|exp|mod|max|min)\b/g, ''))) continue;  // words: and/or, km/h
    if (!/[\d()√π²³ⁿ]/.test(both) && !(num.length === 1 && den.length === 1 && /[a-z]/.test(both))) continue;  // I/O, A/B
    if (/^\d{4}$/.test(num) && /^\d+$/.test(den)) continue;                                   // 2026/27
    if (s[a - 1] === '[' && s[b] === ']' || s[b] === ':' || /%$/.test(num) && /%$/.test(den) || num === '0' && den === '1') continue;  // P[t/x], T1/T2: labels, 10%/5%, 0/1 bits
    if (/[:.]$/.test(num)) continue;
    if (!maths && (/^[\d.]+$/.test(num) && /^[\d.]+[a-z]?$/i.test(den) || /^[A-Za-z]+[\d₀-₉]*[+−-]?$/.test(num) && /^[A-Za-z]+[\d₀-₉]*[+−-]?$/.test(den))) continue;
    if (s[a - 2] === '^' && /[({]/.test(s[a - 1])) continue;                                   // 2^(n/2): the whole power is raised, slash and all
    while (out.length && out[out.length - 1][0] >= a) out.pop();   // (5/12)/(7/12) is one fraction; the inner slashes stay inline
    out.push([a, ne, ds, b]);
  }
  return out;
}
// x^y, x^{…}, x^(…) and x^|A| as [base end, caret, exponent start, exponent end, closing mark length]: a caret
// straight after a value, never XOR written with spaces (x ^ y), a unary ^x or a regex [^abc]
const POW = /(?<=[A-Za-z0-9)|}\]′'²³ⁿᵢ])\^(?:\{([^{}]{1,24})\}|\(([^()]{1,24})\)|(\|[^|\s]{1,10}\|)|([−-]?[A-Za-z0-9′ᵢⁿ₀-₉]+))/g;
function findPows(s) {
  const out = [];
  for (const m of s.matchAll(POW)) {
    if (s[m.index - 1] === ']' && !/[A-Za-z0-9]\[/.test(s.slice(0, m.index))) continue;
    const wrap = m[1] != null || m[2] != null ? 1 : 0;   // { } and ( ) are hidden; | | stay, they are part of |A|
    out.push([m.index, m.index + 1 + wrap, m.index + m[0].length - wrap, m.index + m[0].length]);
  }
  return out;
}
function formatMath(root, maths) {
  if (maths === 'off') return;
  const skip = (n) => n.parentElement.closest('code, pre, svg, .tex, .lim, .mnb, .nb, .frac, [data-in], [data-val]');
  const texts = () => { const tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), r = []; while (tw.nextNode()) if (!skip(tw.currentNode)) r.push(tw.currentNode); return r; };
  // limits written as HTML: Σ<sub>i=1</sub><sup>n</sup>, lim<sub>n→∞</sub>
  for (const s of [...root.querySelectorAll('sub, sup')]) {
    const t = s.previousSibling;
    if (!s.parentNode || !t || t.nodeType !== 3 || skip(t)) continue;
    const m = t.data.match(BIG_END); if (!m) continue;
    const parts = [s], o = s.nextSibling;
    if (o && o.nodeType === 1 && /^SU[BP]$/.test(o.tagName) && o.tagName !== s.tagName) parts.push(o);
    const of = (tag) => (parts.find((e) => e.tagName === tag) || { textContent: '' }).textContent.trim();
    const lim = limStack(m[1], Interact.unscript(of('SUB')), Interact.unscript(of('SUP')));
    t.data = t.data.slice(0, m.index);
    parts[parts.length - 1].after(lim); parts.forEach((e) => e.remove());
    const nx = lim.nextSibling;
    if (nx && nx.nodeType === 3 && nx.data[0] === ' ') nx.data = '\u00a0' + nx.data.slice(1);
  }
  for (const n of texts()) {
    if (!/[Σ∑∏⋃⋂]|lim/.test(n.data)) continue;
    const out = []; let at = 0;
    for (const m of n.data.matchAll(BIG_OP)) {
      const lo = m[2] ?? m[3] ?? m[4], up = m[5] ?? m[6];
      if (!lo && !up) {
        if (m[1] !== 'lim' && m[0].endsWith(' ')) { out.push(n.data.slice(at, m.index) + m[1] + '\u00a0'); at = m.index + m[0].length; }
        continue;
      }
      out.push(n.data.slice(at, m.index)); at = m.index + m[0].length;
      out.push(limStack(m[1], Interact.unscript(lo || '').replace(/ ?-> ?| ?→ ?/, '→'), Interact.unscript(up || '')));
      if (m[0].endsWith(' ')) out.push('\u00a0');   // the sum stays on the line with what it sums
    }
    if (out.length) n.replaceWith(...out, n.data.slice(at));
  }
  // a/b → numerator over a bar over denominator. The slash and any brackets the stack makes redundant stay in the
  // text, hidden, so copying and key-word notes still see "n(n + 1)/2"
  const part = (cls, t) => {
    const sp = document.createElement('span'); sp.className = cls;
    const c = t[0] === '(' && t.endsWith(')') && (() => { let d = 0; for (let k = 0; k < t.length; k++) { if (t[k] === '(') d++; else if (t[k] === ')' && --d === 0) return k === t.length - 1; } return false; })();
    if (c) { const o = document.createElement('span'), e = document.createElement('span'); o.className = e.className = 'fx'; o.textContent = '('; e.textContent = ')'; sp.append(o, t.slice(1, -1), e); }
    else sp.textContent = t;
    return sp;
  };
  for (const n of texts()) {
    if (!n.data.includes('/') || n.parentElement.closest('sup, sub, a')) continue;
    const fr = findFracs(n.data, maths); if (!fr.length) continue;
    const out = []; let at = 0;
    for (const [a, ne, ds, b] of fr) {
      out.push(n.data.slice(at, a)); at = b;
      const f = document.createElement('span'); f.className = 'frac';
      const bar = document.createElement('span'); bar.className = 'fx'; bar.textContent = n.data.slice(ne, ds);
      f.append(part('fn', n.data.slice(a, ne)), bar, part('fd', n.data.slice(ds, b)));
      out.push(f);
    }
    n.replaceWith(...out, n.data.slice(at));
  }
  // powers written with a caret (|B|^{|A|}, 2^(n−1)) as real superscripts; the caret and brackets stay, hidden
  const tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), pts = [];
  while (tw.nextNode()) if (tw.currentNode.data.includes('^') && !tw.currentNode.parentElement.closest('code, pre, svg, .tex, sup, sub, [data-in], [data-val]')) pts.push(tw.currentNode);
  for (const n of pts) {
    const ps = findPows(n.data); if (!ps.length) continue;
    const out = []; let at = 0;
    const hid = (t) => { const h = document.createElement('span'); h.className = 'fx'; h.textContent = t; return h; };
    for (const [c, e0, e1, end] of ps) {
      out.push(n.data.slice(at, c), hid(n.data.slice(c, e0)));
      const sup = document.createElement('sup'); sup.className = 'pw'; sup.textContent = n.data.slice(e0, e1); out.push(sup);
      if (end > e1) out.push(hid(n.data.slice(e1, end)));
      at = end;
    }
    n.replaceWith(...out, n.data.slice(at));
  }
  glueFormulas(root, skip);
  for (const n of texts()) {
    if (n.parentElement.closest('table')) continue;   // table cells are narrow already: let them wrap anywhere
    let d = n.data.replace(MATH_OP, '\u00a0');
    const out = []; let at = 0;
    for (const m of d.matchAll(BRACKETED)) {
      const inner = m[0].slice(m[0].indexOf('('));
      // maths, not a remark in brackets: short, and no words of four letters or more inside
      if (m[0].length > 22 || /[A-Za-z]{4,}/.test(inner) || !(m[0].indexOf('(') > 0 || /[+−×=·/*^<>≤≥]/.test(inner))) continue;
      out.push(d.slice(at, m.index)); at = m.index + m[0].length;
      const sp = document.createElement('span'); sp.className = 'mnb'; sp.textContent = m[0]; out.push(sp);
    }
    if (out.length) n.replaceWith(...out, d.slice(at));
    else if (d !== n.data) n.data = d;
  }
  // a stack and the term after it (lim e(n)/n, Σ i²) go on one line together: the stack and a stacked fraction are
  // boxes, and a line may break between two boxes even with a no-break space between them
  for (const lim of root.querySelectorAll('.lim')) {
    let n = lim.nextSibling;
    if (!n || n.nodeType !== 3 || n.data[0] !== '\u00a0' || lim.parentElement.closest('.limg')) continue;
    const g = document.createElement('span'); g.className = 'mnb limg';
    lim.before(g); g.append(lim);
    // and the word it is written against, back to the last space: the "P(" of P(⋃ Eᵢ) stays with the ⋃
    for (let pv = g.previousSibling; pv;) {
      const pp = pv.previousSibling;
      if (pv.nodeType === 3) {
        const k = Math.max(pv.data.lastIndexOf(' '), pv.data.lastIndexOf('\n'), pv.data.lastIndexOf('\t'));
        if (k === pv.data.length - 1) break;
        if (k >= 0) { g.prepend(pv.splitText(k + 1)); break; }
      } else if (pv.nodeName === 'BR' || /^(block|list-item|table)/.test(getComputedStyle(pv).display)) break;
      g.prepend(pv); pv = pp;
    }
    while (n) {
      const nx = n.nextSibling;
      if (n.nodeType === 3) {
        const k = n.data.search(/[ \t\n]/);
        if (k === 0) break;
        if (k > 0) { n.splitText(k); g.append(n); break; }
      } else if (n.nodeName === 'BR' || /^(block|list-item|table)/.test(getComputedStyle(n).display)) break;
      g.append(n); n = nx;
    }
  }
}

// A formula in running text (P(S ∪ T) = P(S) + P(T) − P(S ∩ T)) is kept on one line when it fits. When it doesn't,
// it breaks at its loosest operator first, as you'd read it: at ⇔ or ⇒ before ∨, at ∨ before =, at = before +,
// so each side stays whole and a line never ends in the middle of P(S) + P(T) − P(S ∩ T). Every level is a
// span.mnb, and unglueWide lets one that is wider than its line wrap after all, at its own operators only.
// A sub/superscript, fraction or Σ stack inside a formula counts as part of its term.
const F_BOX = '\ue000', F_SP = '[ \u00a0]';
const F_LEVELS = [['⇔', '↔', '≡'], ['⇒', '→'], ['∨'], ['∧'], ['=', '≤', '≥', '≠', '<', '>', '∈', '∉', '⊆', '⊂', '⊇', '⊃', '≈'],
  ['+', '−', '-', '∪', '∖', '⊕'], ['×', '·', '∩', '⊼']];
const F_OP = `(?:${F_LEVELS.flat().map((o) => o.replace(/[+\-]/g, '\\$&')).join('|')})`;
const F_TERM = `(?:[${F_BOX}Σ∑∏⋃⋂]\u00a0)*(?:[^\\s()]*(?:\\((?:[^()]|\\([^()]*\\))*\\)[^\\s(),;:]*)+|[^\\s(),;:]+)`;   // a Σ stack and its no-break space start a term
const FORMULA = new RegExp(`${F_TERM}(?:${F_SP}${F_OP}${F_SP}${F_TERM})+`, 'g');
const F_PAREN = /[^\s()]*\((?:[^()]|\([^()]*\))*\)/g;
const F_FN = /^(P|E|Pr|Var|var|Cov|min|max|log|ln|lg|sin|cos|tan|exp|gcd|lcm|mod|deg|det|dim|abs|sqrt|tri|trap)$/;
function mathTerm(t) {
  t = t.replaceAll(F_BOX, 'x').replace(/[.,;:!?]+$/, '');
  if (!t) return false;
  const o = t.indexOf('(');
  if (o >= 0) {
    const name = t.slice(0, o).replace(/[^A-Za-z]/g, '');
    return (!name || name.length <= 2 || F_FN.test(name)) && !/[A-Za-z]{4,}/.test(t.slice(o).replace(/[A-Za-z]+(?=\()/g, ''));
  }
  return t.length <= 14 && !/[A-Za-z]{7,}/.test(t);   // a short word (even + odd) is fine; prose has longer ones
}
function glueFormulas(root, skip) {
  // an element's own text, with each child element as one placeholder character, and a way back to (node, offset)
  const flat = (parent) => {
    const kids = [...parent.childNodes]; let s = ''; const at = [];
    for (const k of kids) { at.push(s.length); s += k.nodeType === 3 ? k.data : k.nodeName === 'BR' ? '\n' : F_BOX; }
    const pos = (i) => { let j = kids.length - 1; while (j > 0 && at[j] > i) j--; return [kids[j], i - at[j]]; };
    return { s, pos };
  };
  // wrap [a, b) of parent's flat text in span.mnb; ranges go last to first so earlier offsets stay right
  const wrap = (parent, ranges, cls) => {
    const { pos } = flat(parent), out = [];
    for (const [a, b] of [...ranges].sort((x, y) => y[0] - x[0])) {
      const r = document.createRange(), [n0, o0] = pos(a), [n1, o1] = pos(b - 1);
      if (n0.nodeType === 3) r.setStart(n0, o0); else r.setStartBefore(n0);
      if (n1.nodeType === 3) r.setEnd(n1, o1 + 1); else r.setEndAfter(n1);
      const sp = document.createElement('span'); sp.className = cls;
      sp.append(r.extractContents()); r.insertNode(sp); out.push(sp);
    }
    return out;
  };
  // top-level operators (outside brackets, spaced) in a piece of flat text
  const opsIn = (t) => { let d = 0; for (let i = 0; i < t.length; i++) { const ch = t[i]; if (ch === '(') d++; else if (ch === ')') d = Math.max(0, d - 1); else if (!d && /[ \u00a0]/.test(t[i - 1] || '') && /[ \u00a0]/.test(t[i + 1] || '') && F_LEVELS.some((l) => l.includes(ch))) return true; } return false; };
  // inside a formula (or one side of it): split at the loosest operator outside brackets, keep each side whole
  const nest = (sp) => {
    const { s } = flat(sp), ops = [];
    let d = 0;
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if (ch === '(') d++; else if (ch === ')') d = Math.max(0, d - 1);
      else if (!d && /[ \u00a0]/.test(s[i - 1] || '') && /[ \u00a0]/.test(s[i + 1] || '')) {
        const lv = F_LEVELS.findIndex((l) => l.includes(ch)); if (lv >= 0) ops.push([i, lv]);
      }
    }
    if (ops.length) {
      const lv = Math.min(...ops.map((o) => o[1])), cuts = ops.filter((o) => o[1] === lv).map((o) => o[0]);
      const sides = [], plain = []; let from = 0;
      for (const c of [...cuts, s.length + 1]) {
        const a = from, b = c - 1; from = c + 2; const t = s.slice(a, b);
        if (!t.trim() || cuts.length === 0) continue;
        if (opsIn(t)) sides.push([a, b]); else if (/\S[ \u00a0]\S/.test(t) && !/^[^\s()]*\((?:[^()]|\([^()]*\))*\)[.,;:]?$/.test(t)) plain.push([a, b]);
      }
      for (const side of wrap(sp, sides, 'mnb ms')) nest(side);
      wrap(sp, plain, 'mnb');
    }
    // a bracketed group with a space in it, like P(S ∩ T), never wraps inside
    const { s: s2 } = flat(sp), groups = [];
    for (const m of s2.matchAll(F_PAREN)) if (/[ \u00a0]/.test(m[0]) && mathTerm(m[0])) groups.push([m.index, m.index + m[0].length]);
    wrap(sp, groups, 'mnb');
  };
  const parents = new Set(), tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (tw.nextNode()) {
    const n = tw.currentNode;
    if (/[ \u00a0]\S[ \u00a0]/.test(n.data) && !skip(n) && !n.parentElement.closest('table, sub, sup, a')) parents.add(n.parentElement);
  }
  for (const p of parents) {
    const { s } = flat(p), hits = [];
    for (let m, re = new RegExp(FORMULA); (m = re.exec(s));) {
      const pre = s.slice(0, m.index), terms = m[0].split(new RegExp(`${F_SP}${F_OP}${F_SP}`));
      // the inside of a term's brackets (the S ∪ T of P(S ∪ T)) is not a formula of its own
      let open = -1; { const st = []; for (let i = 0; i < pre.length; i++) if (pre[i] === '(') st.push(i); else if (pre[i] === ')') st.pop(); open = st.length ? st[st.length - 1] : -1; }
      const inside = open >= 0 && !/[\s(]/.test(pre[open - 1] || ' ');
      const bad = terms.findIndex((t) => !mathTerm(t));
      if (inside || bad >= 0) {
        // prose in front (P(exactly 1 fish) = …): try again from the next term
        if (bad > 0 && !inside) { const keep = m[0].indexOf(terms[bad]); const sub = m[0].slice(0, keep).replace(new RegExp(`${F_SP}${F_OP}${F_SP}$`), ''); if (terms.slice(0, bad).length >= 2) hits.push([m.index, m.index + sub.length]); }
        re.lastIndex = m.index + (bad > 0 ? m[0].indexOf(terms[bad]) : terms[0].length + 1);
        continue;
      }
      hits.push([m.index, m.index + m[0].length]);
    }
    for (const sp of wrap(p, hits, 'mnb mf')) {
      // if it does wrap after all, it wraps after an operator, not before one
      const t2 = document.createTreeWalker(sp, NodeFilter.SHOW_TEXT); while (t2.nextNode()) t2.currentNode.data = t2.currentNode.data.replace(MATH_OP, '\u00a0');
      nest(sp);
    }
    // a bracketed group out in the text, like (1 − 1/n), stays whole too
    const { s: s3 } = flat(p), loose = [];
    for (const m of s3.matchAll(F_PAREN)) {
      const a = m.index, b = a + m[0].length;
      if (/[ \u00a0]/.test(m[0]) && opsIn(m[0].slice(m[0].indexOf('(') + 1, -1)) && mathTerm(m[0]) && !hits.some(([x, y]) => a < y && b > x)) loose.push([a, b]);
    }
    wrap(p, loose, 'mnb');
  }
}

// a kept-whole expression wider than its line (a wide theme font on a small phone) may wrap after all
function unglueWide(root) {
  const off = [];
  for (const g of root.querySelectorAll('.mnb')) {
    const box = g.closest('p, td') || root, cs = getComputedStyle(box);
    let w = box.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    // a list grows to fit what it holds, so measure against the card, less the list's own indent
    const li = g.closest('li'), ul = li && li.parentElement;
    if (li && ul && box.contains(ul)) w -= li.getBoundingClientRect().left - ul.getBoundingClientRect().left + parseFloat(getComputedStyle(li).paddingLeft);
    if (w > 0 && g.getBoundingClientRect().width > w - 4) { g.classList.add('mnb-off'); off.push(g); }
  }
  return off;
}

/* ---------- topic picker ---------- */
function showTab(tab) {
  LS.set('tab', tab);
  for (const b of $('#tabs').children) b.classList.toggle('on', b.dataset.tab === tab);
  $('#reviewPick').hidden = tab !== 'review'; $('#practicePick').hidden = tab !== 'practice';
  $('#mapPick').hidden = tab !== 'map';
  if (tab === 'map') LecMap.open();   // map.js
}
for (const b of $('#tabs').children) b.onclick = () => { showTab(b.dataset.tab); haptic(1); SFX.pick(); };
function openTopics() {
  Search.reset();
  $('#tabs').hidden = !!practice;
  if (practice) $('#reviewPick').hidden = $('#practicePick').hidden = $('#mapPick').hidden = true;
  else showTab(LS.get('tab', 'review'));
  $('#practiceNow').hidden = !practice;
  if (practice) {
    const s = practice.stats;
    $('#pNowStats').textContent = `${{ hard: 'Hardest cards', fade: 'Fading', mistakes: 'Today’s mistakes' }[practice.mode] || 'Random'} · ${practice.topics.length ? practice.topics.map(topicName).join(', ') : 'all topics'} · ${view().length} left`
      + (s.reviewed ? ` · ${Math.round((s.correct / s.reviewed) * 100)}% recalled` : '') + '. Nothing here is sent to Anki.';
    $('#topics').hidden = false;
    return;
  }
  openPracticePick();
  const counts = {};
  for (const c of deck) if (c.topic) counts[c.topic] = (counts[c.topic] || 0) + 1;
  // topics with nothing due today are listed too (from Anki's tags), so you can still study one of their lectures
  for (const t of LS.get('ptopics', [])) if (!counts[t]) counts[t] = 0;
  const list = [['', 'All topics', deck.length], ...Object.keys(counts).sort(topicOrder).map((t) => [t, topicName(t), counts[t]])];
  const box = $('#topicList'); box.innerHTML = '';
  for (const [t, name, n] of list) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'chip' + ((cfg.topic || '') === t ? ' on' : '');
    b.innerHTML = '<span></span><b></b>';
    b.firstChild.textContent = name; b.lastChild.textContent = n;
    b.onclick = () => setTopic(t);
    box.appendChild(b);
  }
  if (list.length === 1) box.insertAdjacentHTML('beforeend', TOPICS_HINT);
  lecPick = null;
  drawReviewLectures();
  refreshLectureCounts(cfg.topic);
  $('#topics').hidden = false;
}
// The chosen topic's lectures, as small chips under the topics, each with how many of its cards are due today.
// Every lecture is listed, not only ones with cards today. Picking one offers two ways to study it: just its
// cards due today, or the whole lecture (see studyLecture).
let lecPick = null;   // the lecture chip you tapped, waiting for you to choose how to study it
function drawReviewLectures() {
  const box = $('#lecList'), counts = {}, t = cfg.topic;
  // each card once (a card you're re-learning can be in the list twice), and not the ones a whole-lecture
  // study added: those weren't due
  const seenId = new Set();
  for (const c of deck) if (t && c.topic === t && c.lec && !c.extra && !seenId.has(c.id)) { seenId.add(c.id); counts[c.lec] = (counts[c.lec] || 0) + 1; }
  const all = LS.get('rlecs', {});
  for (const k of Object.keys(all)) if (t && k.startsWith(t + '::') && all[k][0] && !(k in counts)) counts[k] = 0;
  const keys = Object.keys(counts).sort(byLec);
  box.hidden = !keys.length; box.innerHTML = '';
  if (!keys.length) return;
  box.insertAdjacentHTML('beforeend', `<p class="lechead">${esc2(topicName(t))} lectures <span>· due today</span></p>`);
  const wrap = document.createElement('div'); wrap.className = 'lecs'; box.appendChild(wrap);
  const sel = lecPick ?? (cfg.lecture || '');
  for (const [k, name, n] of [['', 'All', keys.reduce((a, k2) => a + counts[k2], 0)], ...keys.map((k2) => [k2, lecName(k2), counts[k2]])]) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'lec' + (sel === k ? ' on' : '');
    b.innerHTML = '<span></span><b></b>'; b.firstChild.textContent = name; b.lastChild.textContent = n;
    b.onclick = () => {
      if (!k) { lecPick = null; setLecture(''); return; }
      lecPick = k; drawReviewLectures(); haptic(1); SFX.pick();
      box.querySelector('.lecgo').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    };
    wrap.appendChild(b);
  }
  if (!lecPick) return;
  // the two ways to study the lecture you tapped
  const k = lecPick, due = counts[k] || 0, a = all[k], go = document.createElement('div');
  go.className = 'lecgo';
  const whole = a ? Math.max(a[0], due) : 0, nw = a ? a[1] : 0;   // (a count saved earlier can be behind)
  go.innerHTML = '<button type="button" class="primary"></button><button type="button" class="ghost"></button><p class="muted"></p>';
  const [bAll, bDue, note] = go.children;
  bAll.textContent = `Whole lecture${whole ? ` · ${whole}` : ''}`;
  bDue.textContent = due ? `Due today only · ${due}` : 'Nothing due today';
  bDue.disabled = !due;
  const lname = lecNum(k) < 999 ? `Lecture ${lecNum(k)} · ${lecTitle(k)}` : lecTitle(k);
  note.textContent = `Every card in ${lname}, due or not${nw ? `, with ${nw} new` : ''}. Answers go to Anki as usual`
    + (nw ? `, and new cards count towards your ${cfg.newLimit} a day.` : '.');
  bAll.onclick = () => studyLecture(k, bAll);
  bDue.onclick = () => { lecPick = null; setLecture(k); };
  box.appendChild(go);
}
// each lecture's card count and how many of those are new, for the chosen topic (cached for offline)
async function refreshLectureCounts(t) {
  if (!t || cfg.demo || !hasSource()) return;
  try {
    const scope = scopeSp();
    const lecs = lectureKeys(await anki('getTags', {}, 5000), t);
    const res = (await anki('multi', { actions: lecs.flatMap((k) => [`${scope}${lecQ(k)} -is:suspended`, `${scope}${lecQ(k)} -is:suspended is:new`]
      .map((query) => ({ action: 'findCards', params: { query } }))) }, 15000)).map(resIds);
    const all = LS.get('rlecs', {});
    for (const k of Object.keys(all)) if (k.startsWith(t + '::')) delete all[k];
    lecs.forEach((k, i) => { all[k] = [res[i * 2].length, res[i * 2 + 1].length]; });
    LS.set('rlecs', all);
    if (!$('#topics').hidden && !practice && cfg.topic === t) drawReviewLectures();
  } catch {}
}
// Study a whole lecture: bring every card of it that isn't already in today's list (cards not due yet, new
// cards) into today, and show only that lecture. Answers go to Anki like any other review, so studying a card
// early moves its next date. Each new card you answer from it takes one of today's new-card places (see
// answer), so the day's total new cards stays the same. The added cards stay until you've answered them
// Every card with a Lecture:: tag, downloaded after a sync (at most every 12 hours) and kept on the phone, so
// "Whole lecture" works with no connection to Anki. Answers to them wait in the queue like any others.
let lcBusy = false;
async function cacheLectures() {
  if (cfg.demo || onLocal() || !hasSource() || lcBusy || Date.now() - LS.get('lcacheAt', 0) < 12 * 3600e3) return;
  lcBusy = true;
  try {
    const lecs = byDecks() ? lectureKeys(null) : null;   // with decks as topics, every subdeck of a topic deck
    if (lecs && !lecs.length) { await IDB.set('lcache', {}); LS.set('lcacheAt', Date.now()); return; }
    const which = lecs ? '(' + lecs.map(lecQ).join(' OR ') + ')' : 'tag:Lecture::*';
    const info = await cardsInfo(await anki('findCards', { query: `${scopeSp()}${which} -is:suspended` }, 20000));
    const steps = await deckSteps(info), out = {};
    for (const c of await buildCards(info, exAll || (await IDB.get('ex')) || {}, (r) => phaseOf(r, steps))) out[c.id] = c;
    await IDB.set('lcache', out); LS.set('lcacheAt', Date.now());
  } catch (e) { console.warn('could not save the lectures for offline', e); } finally { lcBusy = false; }
}
// or the day ends, through syncs too.
async function studyLecture(k, btn) {
  const t = lecTopic(k);
  if (cfg.demo || !hasSource()) { lecPick = null; setLecture(k); return; }
  btn.disabled = true; const label = btn.textContent; btn.textContent = 'Loading cards…';
  let added = []; const before = new Set(history);
  const have = new Set([...deck.map((c) => c.id), ...queue.map((a) => a.cardId)]);
  try {
    if (!online && !onLocal()) throw new Error('offline');
    const ids = (await anki('findCards', { query: `${scopeSp()}${lecQ(k)} -is:suspended -is:buried` }, 10000)).filter((id) => !have.has(id));
    if (ids.length) {
      const info = await cardsInfo(ids);
      // learning cards first, then reviews in the order Anki has them due, then new ones in course order
      const rank = (c) => (c.type === 1 || c.type === 3 ? 0 : c.type === 2 ? 1 : 2);
      info.sort((a, b) => rank(a) - rank(b) || a.due - b.due);
      const steps = await deckSteps(info), day = ankiDay();
      const ex = exAll || (await IDB.get('ex')) || {};
      added = await buildCards(info, ex, (c) => ({ ...phaseOf(c, steps), extra: day }));
    }
  } catch (e) {
    // offline: the copy of every lecture card kept on the phone (see cacheLectures); answers wait for Anki as usual
    const lc = (await IDB.get('lcache')) || {}, day = ankiDay(), rank = (c) => (c.phase === 'new' ? 2 : c.phase === 'review' ? 1 : 0);
    added = Object.values(lc).filter((c) => c.lec === k && !have.has(c.id)).sort((a, b) => rank(a) - rank(b)).map((c) => ({ ...c, extra: day }));
    if (!added.length && !Object.keys(lc).length) {
      console.warn('could not load the lecture', e);
      btn.disabled = false; btn.textContent = label;
      toast(onPhone() ? "Couldn't load that lecture" : "Can't reach Anki · showing what's due today");
      lecPick = null; setLecture(k); return;
    }
  }
  // while they were loading you may have gone on studying: a card answered, brought in or begun as practice since then
  // isn't added a second time
  btn.disabled = false; btn.textContent = label;
  if (practice) return toast('End practice to study that lecture');
  const since = new Set([...deck.map((c) => c.id), ...queue.map((a) => a.cardId), ...history.filter((h) => !before.has(h)).map((h) => h.card.id)]);
  added = added.filter((c) => !since.has(c.id));
  // after the lecture's cards that were already due today
  // the lecture's cards that were already due today stay too, even if a sync's smaller new-card share would
  // leave them out: studying a lecture gives you all of it, past the daily new-card limit if need be
  const today = ankiDay();
  let at = 0; deck.forEach((c, i) => { if (c.lec === k) { at = i + 1; c.stay = today; } });
  deck.splice(at, 0, ...weave(added));
  total += added.length;
  cfg.topic = t; cfg.lecture = k; lecPick = null; saveCfg(); persist();
  $('#topics').hidden = true;
  cur = null; render(true); setStatus(); haptic(1); SFX.pick();
  const nw = added.filter((c) => c.isNew).length;
  toast(added.length ? `Added ${added.length} more from ${lecName(k)}${nw ? ` · ${nw} new` : ''}` : `Every ${lecName(k)} card is already here`);
}
const esc2 = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// Choosing a topic applies it (all of its lectures) and closes the sheet, like choosing a lecture does.
// Its lectures are listed under the topics the next time the sheet opens, to narrow it to one.
function setTopic(t) {
  cfg.topic = t; cfg.lecture = ''; saveCfg();
  $('#topics').hidden = true;
  cur = null; render(true); haptic(1); SFX.pick();
}
function setLecture(k) {
  cfg.lecture = k; saveCfg();
  $('#topics').hidden = true;
  cur = null; render(true); haptic(1); SFX.pick();
}
$('#topicBtn').onclick = () => { openTopics(); SFX.open(); };
function closeTopics() {
  const p = $('#topics .panel');
  p.classList.remove('dragging', 'settle', 'away'); p.style.transform = '';
  $('#topics').hidden = true; SFX.close();
}
$('#topics .scrim').onclick = closeTopics;
$('#tClose').onclick = () => { closeTopics(); haptic(1); };
// Pull the sheet down to close it: drag its top (handle, search row), or anywhere once it's scrolled to the top.
// Let go past a third of its height, or with a quick flick, and it closes; otherwise it springs back.
(() => {
  const p = $('#topics .panel');
  let d = null;
  p.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 1 || e.target.closest('input')) { d = null; return; }
    const head = !!e.target.closest('#tHead');
    d = (head || p.scrollTop <= 0) ? { y: e.touches[0].clientY, t: Date.now(), dy: 0, on: false, head } : null;
  }, { passive: true });
  p.addEventListener('touchmove', (e) => {
    if (!d) return;
    const dy = e.touches[0].clientY - d.y;
    if (!d.on) {
      if (dy < -4 || (!d.head && p.scrollTop > 0)) { d = null; return; }   // scrolling up through the list
      if (dy < 8) return;
      d.on = true; d.y += 8; p.classList.add('dragging'); p.classList.remove('settle');
    }
    d.dy = Math.max(0, e.touches[0].clientY - d.y);
    p.style.transform = `translateY(${d.dy}px)`;
    if (e.cancelable) e.preventDefault();
  }, { passive: false });
  const end = () => {
    if (!d || !d.on) { d = null; return; }
    const v = d.dy / Math.max(1, Date.now() - d.t), far = d.dy > Math.min(220, p.offsetHeight / 3);
    p.classList.remove('dragging');
    if (far || (v > 0.6 && d.dy > 40)) {
      p.style.transform = ''; p.classList.add('away');
      setTimeout(closeTopics, 200); haptic(1);
    } else { p.classList.add('settle'); p.style.transform = ''; setTimeout(() => p.classList.remove('settle'), 240); }
    d = null;
  };
  p.addEventListener('touchend', end); p.addEventListener('touchcancel', end);
})();

/* ---------- practice mode ---------- */
// Go through cards from chosen topics, due or not. Answers stay on the phone: nothing is queued for Anki.
const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };
// no topics picked = every topic. "Hardest" needs answer history, so it never includes unstudied cards.
const hardMode = () => cfg.pMode === 'hard';
const fadeMode = () => cfg.pMode === 'fade';
const ranked = () => hardMode() || fadeMode();     // modes that pick and order cards instead of shuffling
const withNew = () => cfg.pNew && !ranked();
// Fading: cards whose chance of recall (Anki's FSRS retrievability) is under 95% right now, lowest first.
// Anki answers "prop:r<x" queries, so a few thresholds put every card in a band without downloading anything.
const FADE_MAX = 0.95, FADE_BANDS = [0.5, 0.6, 0.7, 0.8, 0.9, FADE_MAX];
// lectures only narrow practice when exactly one topic is picked (they're shown under it)
const pLecs = (topics) => (topics.length === 1 ? cfg.pLectures.filter((k) => k.startsWith(topics[0] + '::')) : []);
const practiceQuery = (topics, lecs = pLecs(topics)) => scopeSp()
  + (lecs.length ? '(' + lecs.map(lecQ).join(' OR ') + ') '
    : topics.length ? '(' + topics.map(topicQ).join(' OR ') + ') ' : '')
  + '-is:suspended' + (withNew() ? '' : ' -is:new') + (fadeMode() ? ` prop:r<${FADE_MAX}` : '');

// How badly you've been doing on a card, 0..1, from Anki's review log. Recent answers count most
// (each older one ×0.75), Hard counts as 0.6 of an Again, answers while first learning a card count
// half, and the +1 in the denominator stops one unlucky answer from ranking a card at the top.
function hardness(log) {
  const rs = [...log].sort((a, b) => b.id - a.id).slice(0, 12);
  let num = 0, den = 0, bad = 0;
  rs.forEach((r, k) => {
    const w = Math.pow(0.75, k) * (r.type === 0 ? 0.5 : 1);
    const b = r.ease === 1 ? 1 : r.ease === 2 ? 0.6 : 0;
    num += w * b; den += w;
    if (k < 6 && b) bad++;
  });
  return { score: num / (den + 1), why: rs.length ? `missed ${bad} of last ${Math.min(6, rs.length)}` : '' };
}

function openPracticePick() {
  const known = LS.get('ptopics', null);
  const local = [...new Set(deck.map((c) => c.topic).filter(Boolean))];
  drawPracticeTopics(known || local.sort(topicOrder), LS.get('pcounts', {}));
  for (const b of $('#pSize').children) b.classList.toggle('on', +b.dataset.n === cfg.pSize);
  $('#pNew').checked = cfg.pNew; $('#pMsg').textContent = '';
  const nm = todaysMistakes().length;
  $('#pMistakes').hidden = !nm; $('#pMistakes').textContent = `Replay today's mistakes · ${nm}`;
  drawMode();
  refreshPracticeCounts();
}
// Random / Hardest switch, and a start button that says exactly what you'll get
function drawMode() {
  for (const b of $('#pMode').children) b.classList.toggle('on', b.dataset.mode === cfg.pMode);
  $('#pNewRow').hidden = ranked();
  $('#pModeNote').textContent = hardMode()
    ? `The cards you've pressed Hard or Again on most, judged from your recent answers${onPhone() ? '' : ' in Anki'}. Worst first.`
    : fadeMode() ? "The cards you're most likely to have forgotten by now, including ones that aren't due yet. Most faded first."
    : 'A shuffled mix, whether or not the cards are due.';
  updateStartLabel();
}
function updateStartLabel() {
  const picked = cfg.pTopics.filter((t) => drawnTopics.includes(t));
  const n = cfg.pSize ? String(cfg.pSize) : 'all';
  const lecs = pLecs(picked).sort(byLec);
  const from = lecs.length ? `${topicName(picked[0])} ${lecs.length > 3 ? `(${lecs.length} lectures)` : lecs.map((k) => 'L' + (lecNum(k) < 999 ? lecNum(k) : lecTitle(k))).join(', ')}`
    : picked.length ? picked.map(topicName).join(', ') : 'all topics';
  $('#pStart').textContent = `Start · ${n} ${hardMode() ? 'hardest' : fadeMode() ? 'fading' : 'random'} from ${from}`;
}
for (const b of $('#pMode').children) b.onclick = () => { cfg.pMode = b.dataset.mode; saveCfg(); drawMode(); refreshPracticeCounts(); haptic(1); SFX.pick(); };
let drawnTopics = [];
function drawPracticeTopics(list, counts) {
  const box = $('#pTopics'); box.innerHTML = '';
  drawnTopics = list.filter((t) => counts[t] !== 0);
  for (const t of drawnTopics) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'chip' + (cfg.pTopics.includes(t) ? ' on' : '');
    b.innerHTML = '<span></span><b></b>';
    b.firstChild.textContent = topicName(t); b.lastChild.textContent = counts[t] ?? '';
    b.onclick = () => {
      cfg.pTopics = cfg.pTopics.includes(t) ? cfg.pTopics.filter((x) => x !== t) : [...cfg.pTopics, t];
      saveCfg(); b.classList.toggle('on'); drawPracticeLectures(); updateStartLabel(); haptic(1); SFX.pick(b.classList.contains('on'));
    };
    box.appendChild(b);
  }
  if (!box.children.length) box.innerHTML = TOPICS_HINT;
  drawPracticeLectures();
  updateStartLabel();
}
// With one topic picked, its lectures appear as small chips: pick any number, or none for the whole topic.
function drawPracticeLectures() {
  const box = $('#pLectures'), picked = cfg.pTopics.filter((t) => drawnTopics.includes(t));
  const all = LS.get('plecs', {}), t = picked.length === 1 ? picked[0] : null;
  const keys = t ? Object.keys(all).filter((k) => k.startsWith(t + '::') && all[k] !== 0).sort(byLec) : [];
  box.hidden = !keys.length; box.innerHTML = '';
  if (!keys.length) return;
  box.insertAdjacentHTML('beforeend', `<p class="lechead">${esc2(topicName(t))} lectures <span>· none picked = all of them</span></p>`);
  const wrap = document.createElement('div'); wrap.className = 'lecs'; box.appendChild(wrap);
  for (const k of keys) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'lec' + (cfg.pLectures.includes(k) ? ' on' : '');
    b.innerHTML = '<span></span><b></b>'; b.firstChild.textContent = lecName(k); b.lastChild.textContent = all[k] ?? '';
    b.onclick = () => {
      cfg.pLectures = cfg.pLectures.includes(k) ? cfg.pLectures.filter((x) => x !== k) : [...cfg.pLectures, k];
      saveCfg(); b.classList.toggle('on'); updateStartLabel(); haptic(1); SFX.pick(b.classList.contains('on'));
    };
    wrap.appendChild(b);
  }
}
// real per-topic card counts from Anki when it's reachable (cached for offline)
async function refreshPracticeCounts() {
  if (cfg.demo || !hasSource()) return;
  try {
    const tags = await anki('getTags', {}, 5000), topics = topicKeys(tags);
    const res = await anki('multi', { actions: topics.map((t) => ({ action: 'findCards', params: { query: practiceQuery([t], []) } })) }, 10000);
    const counts = {};
    topics.forEach((t, i) => { const r = res[i]; const ids = r && (r.result !== undefined ? r.result : r); counts[t] = Array.isArray(ids) ? ids.length : 0; });
    topics.sort(topicOrder);
    LS.set('ptopics', topics); LS.set('pcounts', counts);
    // and each lecture's count, for the lecture chips
    const lecs = lectureKeys(tags);
    if (lecs.length) {
      const lr = await anki('multi', { actions: lecs.map((k) => ({ action: 'findCards', params: { query: practiceQuery([], [k]) } })) }, 15000);
      const lc = {}; lecs.forEach((k, i) => { lc[k] = resIds(lr[i]).length; });
      LS.set('plecs', lc);
    } else LS.set('plecs', {});
    if (!$('#topics').hidden && !practice) drawPracticeTopics(topics, counts);
  } catch {}
}
for (const b of $('#pSize').children) b.onclick = () => {
  cfg.pSize = +b.dataset.n; saveCfg();
  for (const x of $('#pSize').children) x.classList.toggle('on', x === b);
  updateStartLabel(); haptic(1); SFX.pick();
};
$('#pNew').onchange = (e) => { cfg.pNew = e.target.checked; saveCfg(); refreshPracticeCounts(); SFX.pick(e.target.checked); };

async function loadPracticeCards(topics) {
  const want = cfg.pSize || Infinity;
  const pool = (await IDB.get('pcache')) || {};
  const scoreKey = fadeMode() ? 'fadeScores' : 'hardScores';
  const scores = LS.get(scoreKey, {});           // last ranking, so "Hardest" and "Fading" also work offline
  if (!cfg.demo && hasSource()) {
    try {
      Load.use(PRACTICE_PLAN); Load.at('find', 0, 1);
      let ids = await anki('findCards', { query: practiceQuery(topics) }, 10000);
      if (hardMode()) {
        // rank by the review log (cheap), then download only the cards we'll show
        const logs = await anki('getReviewsOfCards', { cards: ids.map(String) }, 30000);
        for (const id of ids) { const h = hardness(logs[id] || []); if (h.score > 0.05) scores[id] = [h.score, h.why]; else delete scores[id]; }
        LS.set('hardScores', scores);
        ids = ids.filter((id) => scores[id]).sort((a, b) => scores[b][0] - scores[a][0]).slice(0, want);
      } else if (fadeMode()) {
        // which band each card falls in: the lowest threshold it's under (score: higher = more faded)
        const base = practiceQuery(topics).replace(/ prop:r<[\d.]+$/, '');
        const bands = (await anki('multi', { actions: FADE_BANDS.map((t) => ({ action: 'findCards', params: { query: `${base} prop:r<${t}` } })) }, 15000)).map(resIds);
        for (const id of Object.keys(scores)) delete scores[id];
        for (let b = FADE_BANDS.length - 1; b >= 0; b--) for (const id of bands[b]) scores[id] = [1 - FADE_BANDS[b] + Math.random() * 0.01, `fading · under ${Math.round(FADE_BANDS[b] * 100)}%`];
        LS.set(scoreKey, scores);
        ids = ids.filter((id) => scores[id]).sort((a, b) => scores[b][0] - scores[a][0]).slice(0, want);
      } else ids = shuffle(ids).slice(0, want);
      const ex = exAll || (await IDB.get('ex')) || (await loadExplanations()) || {};
      let cards = await buildCards(await cardsInfo(ids, true), ex, undefined, true);
      if (ranked()) cards = cards.sort((a, b) => scores[b.id][0] - scores[a.id][0]).map((c) => ({ ...c, why: scores[c.id][1] }));
      // keep them for offline practice next time (bounded, newest first)
      for (const c of cards) pool[c.id] = c;
      const keys = Object.keys(pool); if (keys.length > 1500) for (const k of keys.slice(0, keys.length - 1500)) delete pool[k];
      IDB.set('pcache', pool);
      online = true;
      return cards;
    } catch (e) { console.warn('practice fetch failed', e); }
  }
  // offline: whatever we already have on the phone for these topics
  const have = new Map();
  for (const c of [...Object.values(pool), ...(practice ? practice.saved.deck : deck).filter((c) => !c.flip)]) {
    const lecs = pLecs(topics);
    if ((!topics.length || topics.includes(c.topic)) && (!lecs.length || lecs.includes(c.lec)) && (withNew() || !c.isNew) && (!ranked() || scores[c.id])) have.set(c.id, c);
  }
  if (have.size) toast('Offline · practising cards saved on this phone');
  if (!ranked()) return shuffle([...have.values()]).slice(0, want);
  return [...have.values()].sort((a, b) => scores[b.id][0] - scores[a.id][0]).slice(0, want).map((c) => ({ ...c, why: scores[c.id][1] }));
}

async function startPractice(topics) {
  $('#pMsg').textContent = hardMode() ? 'Finding your hardest cards…' : fadeMode() ? 'Finding your fading cards…' : 'Loading cards…'; $('#pStart').disabled = true;
  let cards;
  if (!cfg.demo && hasSource()) Load.begin($('#pMsg'));
  try {
    if (cfg.demo) {
      cards = shuffle(deck.filter((c) => !c.flip && (!topics.length || topics.includes(c.topic)))).slice(0, cfg.pSize || Infinity);
      if (ranked()) toast('The demo has no answer history, so these are random');
    } else cards = await loadPracticeCards(topics);
  } finally { $('#pStart').disabled = false; Load.end(); }
  if (!cards.length) {
    $('#pMsg').textContent = hardMode()
      ? "No cards you've been missing" + (topics.length ? ' in those topics' : '') + (online ? '. Nice!' : ' saved on this phone. Connect to Anki to rank them.')
      : fadeMode() ? 'Nothing fading' + (topics.length ? ' in those topics' : '') + (online ? ". You'd remember them all right now." : ' saved on this phone. Connect to Anki to find them.')
      : onPhone() ? 'No cards for those topics yet.' : 'No cards for those topics on this phone yet. Connect to Anki once to download them.';
    return;
  }
  beginPractice(cards, { topics, mode: cfg.pMode });
}
// Replay today's mistakes: the cards you pressed Again on today, shuffled, as practice (never sent to Anki)
function startMistakes() {
  const cards = todaysMistakes();
  if (!cards.length) { toast('No mistakes today'); return; }
  beginPractice(shuffle(cards.map((c) => ({ ...c, why: 'missed today' }))), { topics: [], mode: 'mistakes' }, true);
}
function beginPractice(cards, { topics, mode }, rewind) {
  cards = cards.map((c) => ({ ...c, next: null, notBefore: 0, learn: false }));
  if (!practice) practice = { saved: { deck, doneCount, total, combo, history, cur } };
  Object.assign(practice, { topics, mode, size: cards.length, stats: { reviewed: 0, correct: 0, best: 0 }, cheered: false });
  deck = cards; doneCount = 0; total = cards.length; combo = 0; history = []; cur = null;
  document.body.classList.add('practice');
  $('#topics').hidden = true;
  render(true); showCombo(); updateUndo(); haptic(2); if (rewind) SFX.rewind(); else SFX.open();
}
function endPractice() {
  if (!practice) return;
  const s = practice.saved; practice = null;
  ({ deck, doneCount, total, combo, history } = s); cur = null; pin = s.cur;   // back to the card you left
  document.body.classList.remove('practice');
  $('#topics').hidden = true;
  render(true); showCombo(); updateUndo(); setStatus(); haptic(1);
}
$('#pStart').onclick = () => startPractice(cfg.pTopics.filter((t) => drawnTopics.includes(t)));
$('#pEnd').onclick = endPractice;
$('#done2').onclick = endPractice;
$('#doneMistakes').onclick = startMistakes;
$('#pMistakes').onclick = startMistakes;

// new cards started today on this phone, by topic: they count towards a learn-by topic's share for the day (dealNew)
function countNew(t, by) {
  let b = LS.get('newBy', null); if (!b || b.day !== ankiDay()) b = { day: ankiDay(), n: {} };
  b.n[t] = Math.max(0, (b.n[t] || 0) + by); LS.set('newBy', b);
}
let uidSeq = Date.now();
let lastAnswerAt = 0;   // when the last card was graded (to catch grades made by swiping home)
function answer(ease, dir, px, py) {
  if (!cur || !curEl) return;
  lastAnswerAt = Date.now();
  if (!practice && rollStats()) { doneCount = 0; total = deck.length; showDone.shown = false; }   // the app stayed open past 4am
  CardSound.stop();
  const card = cur, el = curEl;
  const st = practice ? practice.stats : stats;
  const h = { uid: ++uidSeq, card: { ...card }, orig: card, ease, dir, combo, doneCount, stats: { ...st }, reinserted: null, aheadOut: [], aheadIn: null, echoes: echoIds().slice(), warm: { ...warm } };
  // practice never reaches Anki, and neither do offline repeats: Anki only gets a card's first answer, since it
  // stamps every answer with the moment it arrives, and two at once would wreck that card's schedule
  const tookMs = Math.min(60000, Date.now() - shownAt);
  // (with the whole deck on the phone there are no offline repeats: every answer is scheduled for real)
  // (answers still held back for undo haven't reached the copy yet, so they're played first)
  const held = mirrorOn() && !practice ? queue.filter((a) => a.cardId === card.id && !a.suspend).map(({ ease, t, ms }) => ({ ease, t, ms })) : [];
  const bonus = card.flip || card.echo;   // a mirror card or an echo: never sent to Anki, and not one of the day's reviews
  const mirrorNext = mirrorOn() && !practice && !bonus ? Mirror.next(card.id, ease, Date.now(), held) : undefined;
  if (!cfg.demo && !practice && !card.repeat && !bonus && card.isNew) { h.began = card.topic || ''; countNew(h.began, 1); }
  if (!cfg.demo && !practice && !card.repeat && !bonus) queue.push({ uid: h.uid, cardId: card.id, ease, t: Date.now(), ms: tookMs, ...(card.isNew ? { fresh: true } : {}), ...(card.next ? { days: labelDays(card.next[ease - 1]) } : {}) });
  if (!cfg.demo && !practice && !bonus) h.first = FirstTry.answered(card, ease);
  if (!card.echo) { const at = deck.indexOf(card); deck.splice(at < 0 ? 0 : at, 1); }
  closeExplain(true); Interact.hideNote();

  if (card.echo) {
    // not part of the day's cards: got right, it's done; missed, it goes behind any other echoes (below)
  } else if (practice) {
    // no scheduling: Again comes back in a few cards, Hard a bit later, Good/Easy are done
    if (ease <= 2) {
      const again = { ...card };
      deck.splice(Math.min(deck.length, ease === 1 ? 3 : 7), 0, again); h.reinserted = again;
    } else doneCount++;
  } else if (card.flip) doneCount++;   // a mirror card is a bonus: whatever the grade, nothing is scheduled
  else {
    // Follow Anki's learning steps locally (with their real delays) so the day works offline
    // and cards come back exactly when Anki would show them, not sooner or more often.
    let ns = nextStep(card, ease);
    // the copy of the whole deck knows exactly when (and whether) it comes back today
    if (mirrorNext !== undefined) ns = mirrorNext == null ? null : { ...(ns || {}), wait: mirrorNext / 60e3 };
    if (ns) {
      const again = { ...card, ...ns, isNew: false, learn: true, next: null, notBefore: Date.now() + ns.wait * 60e3 };
      if (mirrorNext != null) again.next = Mirror.labelsAfter(card.id, [...held, { ease, t: Date.now(), ms: tookMs }], again.notBefore);
      deck.splice(posAfter(3), 0, again); h.reinserted = again;
    } else { doneCount++; h.flipped = !!Reverse.after(card, ease); }
    if (card.extra && card.isNew && !card.repeat) {
      // a new card from a lecture you chose to study takes one of today's new-card places: the last new card
      // still waiting in today's list gives up its place (it comes back on a later day)
      let i = deck.length - 1;
      while (i >= 0 && !(deck[i].isNew && !deck[i].extra && !deck[i].learn && deck[i].lec !== card.lec)) i--;   // never one from the lecture you're studying
      if (i >= 0) { h.gaveWay = { card: deck[i], at: i }; deck.splice(i, 1); total--; }
    }
    // Anki reschedules this card from this answer, so drop any copy downloaded for later on, and (in case
    // you're still offline then) bring it back on the day Anki would, as an offline repeat. Repeats keep
    // coming back the same way, so a few weeks offline still works the cards you've seen.
    if (!card.repeat) {
      h.aheadOut = ahead.filter((c) => c.id === card.id);
      if (h.aheadOut.length) ahead = ahead.filter((c) => c.id !== card.id);
    }
    const d = ns ? 0 : offlineGap(card, ease);
    if (d >= 1 && d <= aheadN() && !mirrorOn()) {
      h.aheadIn = { ...card, repeat: true, isNew: false, learn: false, phase: 'review', step: 0, next: null, notBefore: 0, gap: d, day: dayAfter(ankiDay(), d), missed: ease === 1 || !!(mistakes.day === ankiDay() && mistakes.cards[card.id]) };
      ahead.push(h.aheadIn);
    }
    if (h.aheadIn || h.aheadOut.length) saveAhead();
  }

  if (ease === 1 && !card.flip && !(practice && practice.mode === 'mistakes')) h.mistake = addMistake(card);
  if (!practice) { warm = { left: Math.max(0, warmLeft() - 1), at: Date.now() }; LS.set('warm', warm); }
  if (!card.flip && (ease > 1 || !practice)) {   // missed: owed an echo until it's got right (in practice counts too)
    const rest = echoIds().filter((id) => id !== card.id);
    if (ease === 1) rest.push(card.id);
    if (ease === 1 || rest.length !== echoIds().length) setEcho(rest);
  }
  // (a mirror card or an echo isn't a review, so it's left out of the day's numbers; a mirror can add to the streak but not end it)
  if (!bonus) { st.reviewed++; if (ease > 1) st.correct++; }
  const broke = ease <= 2 && combo >= 3 && !card.flip ? combo : 0;   // Again and Hard both end the streak
  combo = ease > 2 ? combo + 1 : card.flip ? combo : 0;
  st.best = Math.max(st.best, combo);
  if (!practice && !bonus) {
    // the phone's own record of each day's study: the day streak and the daily goal count from it, since
    // Anki only gets these answers once it's reachable, and stamps them with that moment, not this one
    const k = ankiDay(), d = appTime[k] || (appTime[k] = [0, 0]), ms = Math.min(60000, Date.now() - shownAt);
    d[0] += ms; d[1]++; h.time = [k, ms];
    const keys = Object.keys(appTime).sort(); if (keys.length > 800) delete appTime[keys[0]];
    LS.set('appTime', appTime); Season.draw();
    if (typeof remindTick === 'function') remindTick();   // daily goal + reminder snapshot (remind.js)
  }
  if (!practice && combo > (records.bestCombo || 0)) { records.bestCombo = combo; LS.set('records', records); }
  if (!practice) LS.set('stats', stats);
  LS.set('hinted', true); $('#hint').hidden = true;
  // a card you used to keep missing, right again after days away: a small flourish, once (comeback.js)
  const made = !practice && !bonus && streakFx() ? Comeback.of(card, ease) : 0;
  if (made) h.comeback = Comeback.note(card, made);
  history.push(h); if (history.length > 30) history.shift();
  persist();

  // feedback
  if (ease === 1) {
    haptic(2);
    if (broke < 10 || !streakFx()) SFX.again();   // a big lost streak has its own, heavier sound
  } else reward(ease);
  if (broke && streakFx()) comboBreak(broke);
  showCombo();

  // fly out, in the theme's own style (answer.js): the card's exit, a mark on it and its particles
  el.classList.remove('arrive', 'flip');   // graded before it finished arriving: let the fly-out take over
  $('#fly').appendChild(el);   // keeps flying while the stage is rebuilt underneath it
  // (a theme can take the card itself for a lost streak instead: Cork tears it in half)
  const breakKind = broke >= 5 && streakFx() ? BREAKS.find(([min]) => broke >= min)[1] : '';
  if (!(breakKind && typeof StreakFX !== 'undefined' && StreakFX.tear(el, breakKind))) AnswerFX.play(el, ease, dir, px, py, combo);
  if (made) Comeback.play(made);
  cur = null; curEl = null; nextEl = null;
  render(true, true);

  // Missed it? Show the explanation straight away (Settings → Show explanation automatically).
  // …unless you already opened it yourself on this showing of the card (Settings → Skip if I've already read it).
  const autoAt = cfg.autoEx === 'hard' ? 2 : cfg.autoEx === 'again' ? 1 : 0;
  const alreadyRead = cfg.exSkipRead && exReadId === card.id;
  exReadId = null;
  // (after a lost streak of 5 or more, wait for its animation to play out first)
  const exWait = Math.max(broke >= 50 ? 2300 : broke >= 20 ? 1800 : broke >= 5 ? 1300 : 380, breakKind && typeof StreakFX !== 'undefined' ? StreakFX.lostMs(breakKind) : 0);
  if (card.ex && ease <= autoAt && !alreadyRead) setTimeout(() => { if ($('#ex').hidden && $('#sheet').hidden) openExplain(card, true); }, exWait);

  scheduleFlush(); setStatus(); updateUndo();
}
// Days until an offline repeat of a card that just left today's queue. A card's first answer uses the interval
// Anki showed on its button. After that (a card that graduated from its learning steps today, or a repeat)
// there's no word from Anki, so it follows Anki's rules roughly: graduating intervals from the deck's
// options, 1 day after relearning, and the gap since it was last seen grown by about what Anki gives
// (Hard ×1.2, Good ×2.5, Easy ×3.5). Anki itself only gets the first answer; it reschedules on the next sync.
function offlineGap(card, ease) {
  if (!card.repeat && card.next && card.next[ease - 1]) { const d = labelDays(card.next[ease - 1]); if (d) return d; }
  const ph = card.phase || (card.isNew ? 'new' : card.learn ? 'learn' : 'review');
  if (ph === 'new' || ph === 'learn') { const ints = card.ints || [1, 4]; return Math.max(1, ease === 4 ? ints[1] || 4 : ints[0] || 1); }
  if (ph === 'relearn') return 1;
  const g = Math.max(1, card.gap || card.ivl || 1);
  return Math.max(ease === 2 ? 1 : g + 1, Math.round(g * [0, 1, 1.2, 2.5, 3.5][ease]));
}
// Anki (v3) learning-step rules. Returns the card's next local state, or null if it leaves today's queue.
function nextStep(card, ease) {
  const phase = card.phase || (card.isNew ? 'new' : card.learn ? 'learn' : 'review');
  const learnSteps = card.steps && card.steps.length ? card.steps : [1, 10];
  const lapseSteps = card.lapse && card.lapse.length ? card.lapse : [10];
  // no relearning steps: Anki sends a missed card straight to another day, unless its Again button says today
  if (phase === 'review' && card.lapse && !card.lapse.length && !(card.next && card.next[0] && !labelDays(card.next[0]))) return null;
  if (phase === 'review') return ease === 1 ? { phase: 'relearn', step: 0, wait: lapseSteps[0] } : null;
  const list = phase === 'relearn' ? lapseSteps : learnSteps;
  const p = phase === 'relearn' ? 'relearn' : 'learn';
  const step = phase === 'new' ? 0 : Math.min(card.step || 0, list.length - 1);
  if (ease === 4) return null;                                        // Easy graduates
  if (ease === 1) return { phase: p, step: 0, wait: list[0] };        // Again: back to the first step
  if (ease === 2) {                                                   // Hard: repeat this step
    const w = step === 0 ? (list.length > 1 ? (list[0] + list[1]) / 2 : list[0] * 1.5) : list[step];
    return { phase: p, step, wait: w };
  }
  return step + 1 < list.length ? { phase: p, step: step + 1, wait: list[step + 1] } : null; // Good: next step or graduate
}

// Suspend: the pause button on a revealed card. Takes every copy of the card out of today's deck, the week
// ahead and a parked review session, and suspends it in Anki on the next sync (held back like answers, so
// Undo can still take it back). The streak is left alone: suspending isn't an answer.
function suspendCard() {
  if (!cur || !curEl) return;
  const card = cur, el = curEl, id = card.id;
  const h = { uid: ++uidSeq, suspend: true, card: { ...card }, deckBefore: deck.slice(), aheadOut: ahead.filter((c) => c.id === id),
    savedBefore: practice ? practice.saved.deck.slice() : null, combo, doneCount, total, echoes: echoIds().slice() };
  setEcho(h.echoes.filter((x) => x !== id));
  if (!cfg.demo && id) queue.push({ uid: h.uid, cardId: id, suspend: true, t: Date.now() });
  deck = deck.filter((c) => c.id !== id);
  total = Math.max(doneCount, total - (h.deckBefore.length - deck.length));   // (its mirror can go with it; an echo was never one of them)
  if (h.aheadOut.length) { ahead = ahead.filter((c) => c.id !== id); saveAhead(); }
  if (practice) { const s = practice.saved; s.deck = s.deck.filter((c) => c.id !== id); s.total = s.doneCount + s.deck.length; }
  closeExplain(true); Interact.hideNote();
  history.push(h); if (history.length > 30) history.shift();
  persist();
  // it sinks away, greyed out, rather than flying off like an answer
  el.classList.remove('arrive');
  el.style.transition = 'transform .4s cubic-bezier(.5,0,.75,.4), opacity .4s, filter .4s';
  el.style.transform = 'translateY(60px) scale(.82)'; el.style.opacity = '0'; el.style.filter = 'grayscale(1) brightness(.6)';
  $('#fly').appendChild(el);
  cur = null; curEl = null; nextEl = null;
  setTimeout(() => el.remove(), 420);
  render(true, true);
  toast(cfg.demo ? 'Suspended (demo: not sent) · Undo to bring it back' : onPhone() ? 'Suspended · Undo to bring it back' : 'Suspended in Anki · Undo to bring it back');
  haptic(2); SFX.suspend();
  scheduleFlush(); setStatus(); updateUndo();
}
function undoSuspend(h) {
  queue = queue.filter((a) => a.uid !== h.uid);
  const back = h.deckBefore.find((c) => c.id === h.card.id) || h.card;
  deck = h.card.echo ? h.deckBefore : [back, ...h.deckBefore.filter((c) => c !== back)];
  setEcho(h.echoes); pin = h.card.echo ? h.card : back;
  if (h.aheadOut.length) { ahead.push(...h.aheadOut); saveAhead(); }
  if (practice && h.savedBefore) { const s = practice.saved; s.deck = h.savedBefore; s.total = s.doneCount + s.deck.length; }
  combo = h.combo; doneCount = h.doneCount; total = h.total;
  persist(); render(true);
  if (curEl) { // rises back up into place
    curEl.classList.add('revealed'); revealedUI(curEl, cur);
    curEl.style.transition = 'none'; curEl.style.transform = 'translateY(60px) scale(.82)'; curEl.style.opacity = '0';
    void curEl.offsetWidth;
    curEl.style.transition = 'transform .38s cubic-bezier(.2,1.2,.4,1), opacity .25s';
    curEl.style.transform = ''; curEl.style.opacity = '';
  }
  showCombo(); setStatus(); updateUndo(); scheduleFlush();
  toast('Unsuspended'); SFX.undo(); haptic(1);
}

const OFF = (dir) => ({ left: [-innerWidth * 1.3, 0, -20], right: [innerWidth * 1.3, 0, 20], up: [0, -innerHeight * 1.1, 0], down: [0, innerHeight * 1.1, 0] }[dir] || [0, -innerHeight, 0]);

/* Rewards escalate with the combo. Every 5 in a row is a milestone, and each one is its own show,
   bigger than the last: a comet, fireworks, lightning, a supernova, a galaxy, an aurora, an inferno,
   a lightning storm, a meteor storm, and at 50 the legendary finale. Past 50 the cycle repeats, stronger. */
const TIERS = {
  5:  ['comet', 'On a roll'],
  10: ['fireworks', 'Fireworks'],
  15: ['lightning', 'Electric'],
  20: ['supernova', 'Supernova'],
  25: ['galaxy', 'Galactic'],
  30: ['aurora', 'Aurora'],
  35: ['inferno', 'Inferno'],
  40: ['storm', 'Thunderstorm'],
  45: ['meteors', 'Meteor storm'],
  50: ['legend', 'Legendary'],
};
function tierOf(c) {
  if (c < 5 || c % 5) return null;
  const lap = Math.floor((c - 5) / 50);             // 0 for 5–50, 1 for 55–100, …
  const [kind, name] = TIERS[c - lap * 50];
  return { kind, name: lap ? `${name} ${'+'.repeat(Math.min(lap, 3))}` : name, power: 1 + lap, rank: (c - lap * 50) / 5 };
}
function reward(ease) {   // the burst itself is the theme's (answer.js)
  const c = combo;
  SFX.good(ease, c);
  haptic(c >= 5 ? 2 : 1);
  const t = tierOf(c);
  if (t && streakFx()) setTimeout(() => showTier(t, c), 110);
}
function showTier(t, c) {
  const W = innerWidth, H = innerHeight, cx = W / 2, cy = H * 0.42, p = t.power;
  const ms = { comet: document.documentElement.dataset.theme ? 1900 : 1300, fireworks: 1700, lightning: 1600, supernova: 2000, galaxy: 3000, aurora: 2300, inferno: 2300, storm: 2300, meteors: 2400, legend: 3200 }[t.kind];
  milestone(`×${c}`, t.name, t.kind, ms);
  SFX.tier(t.kind, p);
  haptic(t.rank >= 5 ? 3 : 2);
  if (typeof StreakFX !== 'undefined' && StreakFX.play(t.kind, p, cx, cy)) return;   // the theme's own version (streak.js)
  ({
    comet: () => { for (let i = 0; i < p; i++) setTimeout(() => FX.comet(i % 2), i * 260); flash('gold'); },
    fireworks: () => { FX.fireworks(3 + p); setTimeout(() => flash('gold'), 650); },
    lightning: () => { FX.lightning(cx, cy, 3 + p, 1); flash('electric'); quake(1); },
    supernova: () => { FX.supernova(cx, cy, p); setTimeout(() => { flash('white'); quake(2); }, 620); },
    galaxy: () => { FX.galaxy(cx, cy, p); flash('cosmic'); },
    aurora: () => { FX.aurora(p); flash('aurora'); },
    inferno: () => { FX.inferno(p); flash('fire'); quake(1); },
    storm: () => { FX.storm(cx, cy, p); flash('storm'); quake(2); },
    meteors: () => { FX.meteors(14 + p * 8); flash('fire'); },
    legend: () => { FX.legend(cx, cy, p); flash('rainbow'); quake(3); celebrate(4 + p); },
  })[t.kind]();
}

function showCombo() {
  const el = $('#combo');
  el.textContent = combo >= 2 ? `×${combo}` : '';
  el.classList.toggle('on', combo >= 2);
  const h = streakFx() ? combo : 0;
  el.dataset.heat = h >= 50 ? 'legend' : h >= 25 ? 'hot' : h >= 10 ? 'warm' : '';   // colours come from the theme
  el.classList.toggle('legend', h >= 50);
  el.classList.remove('pop'); void el.offsetWidth; if (combo >= 2) el.classList.add('pop');
  heat();
}
function heat() { // the card border warms up as a streak builds
  const c = streakFx() ? combo : 0;
  document.body.classList.toggle('warm', c >= 5 && c < 10);
  document.body.classList.toggle('hot', c >= 10 && c < 25);
  document.body.classList.toggle('blaze', c >= 25 && c < 50);
  document.body.classList.toggle('legend', c >= 50);
}
/* Losing a streak hurts more the bigger it was, in step with the milestones it had reached:
   under 5 the combo just drops off the header; from 5 the number cracks in two; from 10 it shatters
   like glass; from 20 it collapses into a black hole; from 35 it burns to ash; and a streak of 50 or
   more falls like a legend: the screen cracks, the colour drains away and the number glitches apart.
   Every theme but Classic tells these five moments its own way (StreakFX.lose in streak.js). */
const BREAKS = [
  [50, 'fallen', 'Legend fallen'],
  [35, 'ash', 'Burnt out'],
  [20, 'implode', 'Collapsed'],
  [10, 'glass', 'Shattered'],
  [5, 'crack', 'Streak broken'],
];
function comboBreak(n) {
  const el = $('#broke');
  el.textContent = `×${n}`;
  el.classList.remove('go'); void el.offsetWidth; el.classList.add('go');
  const b = BREAKS.find(([min]) => n >= min);
  if (!b) return;
  const [, kind, name] = b, W = innerWidth, H = innerHeight, x = W / 2, y = H * 0.42;
  setTimeout(() => {
    const themed = typeof StreakFX !== 'undefined';
    const words = (themed && StreakFX.lostName(kind)) || name;
    lostText(`×${n}`, words, kind);
    SFX.lose(kind, n);
    haptic(kind === 'crack' ? 2 : 3);
    if (kind === 'fallen') setTimeout(() => haptic(3), 650);
    if (themed && StreakFX.lose(kind, n, x, y, words)) return;   // the theme's own version (streak.js)
    ({
      crack: () => FX.cracks(x, y, 1),
      glass: () => { FX.glass(x, y, 1); drain(900); quake(1); },
      implode: () => { FX.blackhole(x, y); drain(1400); setTimeout(() => quake(2), 900); },
      ash: () => { FX.ash(x, y); drain(1800); flash('ember'); quake(2); },
      fallen: () => { FX.cracks(x, y, 3); setTimeout(() => FX.glass(x, y, 2), 650); drain(2400); flash('fallen'); quake(3); },
    })[kind]();
  }, 140);
}
// The lost number in the middle of the screen. It's drawn as several copies, each clipped to one piece,
// so it can crack, fly apart, get sucked away or crumble.
const PIECES = {
  crack: ['polygon(0 0,100% 0,100% 44%,72% 58%,50% 40%,28% 62%,0 48%)', 'polygon(0 48%,28% 62%,50% 40%,72% 58%,100% 44%,100% 100%,0 100%)'],
  glass: ['polygon(0 0,55% 0,42% 45%,0 30%)', 'polygon(55% 0,100% 0,100% 40%,42% 45%)', 'polygon(0 30%,42% 45%,30% 100%,0 100%)',
    'polygon(42% 45%,100% 40%,100% 100%,70% 100%)', 'polygon(42% 45%,70% 100%,30% 100%)'],
};
PIECES.fallen = PIECES.glass;
function lostText(text, name, kind) {
  const el = $('#lost'), pcs = PIECES[kind] || [null];
  el.innerHTML = '<div class="num"></div><small></small>';
  const num = el.firstChild;
  pcs.forEach((clip, i) => {
    const b = document.createElement('b');
    b.textContent = text;
    if (clip) b.style.clipPath = b.style.webkitClipPath = clip;
    // each piece gets its own direction and spin
    const a = (i / pcs.length) * 6.283 + 0.6;
    b.style.setProperty('--dx', Math.round(Math.cos(a) * (kind === 'crack' ? 30 : 140)) + 'px');
    b.style.setProperty('--dy', Math.round((kind === 'crack' ? (i ? 120 : 60) : Math.sin(a) * 90 + 160)) + 'px');
    b.style.setProperty('--r', Math.round((i % 2 ? 1 : -1) * (kind === 'crack' ? 14 : 30 + i * 12)) + 'deg');
    num.appendChild(b);
  });
  el.lastChild.textContent = name;
  el.className = ''; void el.offsetWidth; el.className = 'go l-' + kind;
}
// the colour drains out of the screen for a moment
function drain(ms) {
  const b = document.body;
  b.classList.remove('drained'); void b.offsetWidth; b.classList.add('drained');
  clearTimeout(drain.t); drain.t = setTimeout(() => b.classList.remove('drained'), ms);
}
function milestone(text, name, kind, ms = 1300) {
  const el = $('#mile');
  el.innerHTML = '<b></b><small></small>';
  el.firstChild.textContent = text; el.lastChild.textContent = name || '';
  el.className = ''; void el.offsetWidth;
  el.className = 'go t-' + (kind || 'plain');
  el.style.setProperty('--ms', ms + 'ms');
}
// the whole stage shudders on the big ones (strength 1–3)
function quake(n = 1) {
  const el = $('#stage');
  el.classList.remove('quake1', 'quake2', 'quake3'); void el.offsetWidth; el.classList.add('quake' + Math.min(3, n));
  clearTimeout(quake.t); quake.t = setTimeout(() => el.classList.remove('quake1', 'quake2', 'quake3'), 900);
}
function flash(kind) {
  const el = $('#flash');
  el.className = ''; void el.offsetWidth; el.className = kind;
  clearTimeout(flash.t); flash.t = setTimeout(() => { el.className = ''; }, 2400);
}
let toastT = 0;
function toast(text) {
  const el = $('#toast'); el.textContent = text; el.classList.add('on');
  clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('on'), 2200);
}
function celebrate(tier = 1) {
  const W = innerWidth, n = 4 + Math.round(tier * 3);
  for (let i = 0; i < n; i++) setTimeout(() => FX.confetti(W * (0.1 + Math.random() * 0.8), -10, 30 + tier * 10), i * 80);
}

/* ---------- undo ---------- */
function canUndo() {
  const h = history[history.length - 1];
  return !!h && (cfg.demo || !!practice || !!h.card.repeat || !!h.card.flip || !!h.card.echo || queue.some((a) => a.uid === h.uid && !sending.has(a.uid)));
}
function updateUndo() {
  const u = $('#undo'), on = canUndo();
  if (u.classList.contains('on') !== on) { u.classList.toggle('on', on); setTimeout(fitHeader, 260); }  // after its width animates
}
let refitT;
addEventListener('resize', () => {
  fitHeader();
  refit(150);   // a rotation changes the card's room, so size its text again
});
function refit(ms) { clearTimeout(refitT); refitT = setTimeout(() => { fitHeader(); if (curEl && curEl.isConnected) fit(curEl); }, ms); }
// a theme's font arriving late changes how much room the text takes, so measure again
if (document.fonts) document.fonts.addEventListener('loadingdone', () => refit(50));
setInterval(updateUndo, 1000);
setInterval(() => { if (!cur && view().length && $('#sheet').hidden) render(true); }, 30000);
// past 4am with the app open: bring in the new day's downloaded cards
setInterval(() => { if (releaseAhead() && !practice) { render(!cur); setStatus(); } }, 60000);
// with the whole deck on the phone, the new day's cards come from the copy (no Anki needed)
setInterval(() => { if (mirrorOn() && fetchDay && fetchDay !== ankiDay() && !syncing && !practice) sync(true); }, 60000);
Mirror.onMade((note, ex) => ExStore.put(note, ex));   // a card added offline now has its note in Anki
Mirror.onChange(() => { mirrorCount().then(() => { setStatus(); if (!$('#sheet').hidden) mirrorMsg(); }); });

function undo() {
  const h = history[history.length - 1];
  if (!h) return;
  if (sending.has(h.uid)) { toast('Sending to Anki · too late to undo'); return; }
  if (!canUndo()) { toast(onPhone() ? 'Too late to undo' : 'Already synced to Anki'); history = []; updateUndo(); return; }
  history.pop();
  if (h.suspend) return undoSuspend(h);
  queue = queue.filter((a) => a.uid !== h.uid);
  if (h.time && appTime[h.time[0]]) {   // an undone answer doesn't count towards the day
    const d = appTime[h.time[0]]; d[0] = Math.max(0, d[0] - h.time[1]); d[1] = Math.max(0, d[1] - 1); LS.set('appTime', appTime); Season.draw();
  }
  if (h.began != null) countNew(h.began, -1);
  if (h.mistake) dropMistake(h.card.id);
  if (h.comeback) Comeback.forget(h.comeback);
  FirstTry.undo(h.first);
  if (h.gaveWay) { deck.splice(Math.min(h.gaveWay.at, deck.length), 0, h.gaveWay.card); total++; }
  if (h.flipped) Reverse.undo(h.card.id);
  if (h.reinserted) { const i = deck.indexOf(h.reinserted); if (i >= 0) deck.splice(i, 1); }
  if (h.aheadIn) ahead = ahead.filter((c) => c !== h.aheadIn);
  if (h.aheadOut && h.aheadOut.length) ahead.push(...h.aheadOut);
  if (h.aheadIn || (h.aheadOut && h.aheadOut.length)) saveAhead();
  setEcho(h.echoes); warm = h.warm; LS.set('warm', warm);
  // the same card object goes back, so undoing the answer before it can still find the copy it had put in the deck
  const back = Object.assign(h.orig, h.card);
  if (!back.echo) deck.unshift(back);
  pin = back;
  combo = h.combo; doneCount = h.doneCount; total = doneCount + deck.length;
  if (practice) practice.stats = h.stats; else { stats = h.stats; LS.set('stats', stats); }
  persist();
  render(true);
  // fly back in from where it left, already flipped
  if (curEl) {
    curEl.classList.add('revealed'); revealedUI(curEl, cur);
    const off = OFF(h.dir);
    curEl.style.transition = 'none';
    curEl.style.transform = `translate(${off[0]}px, ${off[1]}px) rotate(${off[2]}deg)`;
    void curEl.offsetWidth;
    curEl.style.transition = 'transform .38s cubic-bezier(.2,1.2,.4,1)';
    curEl.style.transform = '';
  }
  showCombo(); setStatus(); updateUndo(); scheduleFlush();
  SFX.undo(); haptic(1);
}
$('#undo').onclick = undo;

/* ---------- gestures ---------- */
let drag = null;
const stage = $('#stage');

// A link, or a hint to open, under a touch. The card captures the pointer (and on an iPhone its haptic switch covers the
// question), so the touch itself never says which.
function actAt(e) {
  const revealed = curEl.classList.contains('revealed'), side = revealed ? '.q, .a' : '.q';
  const el = document.elementsFromPoint(e.clientX, e.clientY).map((x) => x.closest('a[href], summary')).find((x) => x && curEl.contains(x) && x.closest(side));
  return el && (el.localName === 'summary' || /^(https?:|mailto:|tel:)/i.test(el.getAttribute('href'))) ? el : null;
}
let linkDue = null;
function press(el) {
  if (el.localName === 'summary') { const d = el.closest('details'), c = curEl; d.open = !d.open; haptic(1); SFX.tick(); return fit(c); }
  linkDue = { href: el.href, at: performance.now() };   // opened by the click that follows: a phone only opens a new page from that
}
// (the browser's own answer to that click would open it a second time)
stage.addEventListener('click', (e) => {
  if (e.target.closest('a[href], summary') && e.isTrusted) e.preventDefault();
  if (linkDue && performance.now() - linkDue.at < 700) { const { href } = linkDue; linkDue = null; e.preventDefault(); window.open(href, '_blank', 'noopener'); }
}, true);

stage.addEventListener('pointerdown', (e) => {
  SFX.unlock();
  if (!curEl || !$('#sheet').hidden || !$('#ex').hidden || !$('#topics').hidden || !$('#stats').hidden || !$('#report').hidden || !$('#edit').hidden || Zoom.isOpen) return;
  if (e.clientY > curEl.getBoundingClientRect().bottom) return;   // the strip under the card is the iPhone's home bar
  const body = curEl.querySelector('.body');
  const btn = e.target.closest('button');   // a swipe can start on a button too; a tap there is the button's own
  drag = { btn, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, t0: performance.now(), mode: null, armed: false,
    body, img: curEl.classList.contains('revealed') ? e.target.closest('.body img') : null,
    gl: e.target.closest('.q .gl, .q [data-note]') || nearNote(curEl.querySelector('.q'), e) || (curEl.classList.contains('revealed') ? e.target.closest('.a .gl, .a [data-note]') : null),
    act: actAt(e), noteClosed: Interact.closedNote(e), samples: [[e.clientX, e.clientY, performance.now()]] };
  curEl.classList.remove('arrive');
  curEl.style.transition = 'none';
  // a finger on the card's haptic switch stays with it anyway; capturing it to the stage could stop the switch ticking
  // (and capturing a press on a button would take its click away, so that waits until it turns into a swipe)
  if (!btn && !e.target.classList.contains('hsw')) stage.setPointerCapture(e.pointerId);
});

stage.addEventListener('pointermove', (e) => {
  if (!drag || !curEl) return;
  const dx = e.clientX - drag.x0, dy = e.clientY - drag.y0;
  const stepY = e.clientY - drag.y;
  drag.x = e.clientX; drag.y = e.clientY;
  drag.samples.push([e.clientX, e.clientY, performance.now()]); if (drag.samples.length > 6) drag.samples.shift();

  if (!drag.mode && Math.hypot(dx, dy) > (drag.btn ? 14 : 8)) {   // (a finger rolls a little as it presses a button)
    const b = drag.body, vertical = Math.abs(dy) > Math.abs(dx);
    const canScroll = vertical && (dy < 0 ? hiddenBelow(b) > 2 : b.scrollTop > 0);   // only blank space left below: the swipe grades
    drag.mode = canScroll ? 'scroll' : 'drag';
    if (drag.btn) { tapTick = 0; try { stage.setPointerCapture(e.pointerId); } catch {} }
  }
  if (drag.mode === 'scroll') { drag.body.scrollTop -= stepY; return; }
  if (drag.mode !== 'drag') return;

  const revealed = curEl.classList.contains('revealed');
  const rx = revealed ? dx : dx * 0.25; // before flip, sideways is muted
  curEl.style.transform = `translate(${rx}px, ${dy}px) rotate(${rx * 0.05}deg)`;
  const dir = dirOf(dx, dy);
  const amt = Math.min(1, Math.hypot(dx, dy) / 140);
  const tint = curEl.querySelector('.tint'), lbl = curEl.querySelector('.lbl');
  if (revealed && dir) {
    const ease = EASE[dir];
    tint.style.background = COLOR[ease]; tint.style.opacity = amt * 0.2;
    lbl.style.color = COLOR[ease]; lbl.style.opacity = amt;
    const iv = cur.next && cur.next[ease - 1];
    lbl.textContent = LABEL[ease] + (iv ? ` · ${iv}` : '');
    if (amt > 0.6 && Math.random() < 0.5) FX.spark(e.clientX, e.clientY, COLOR[ease]);
    const armed = Math.hypot(dx, dy) > 90;
    if (armed && !drag.armed) { haptic(1); SFX.tick(); }
    drag.armed = armed;
  } else if (!revealed && dy < 0) {
    lbl.textContent = 'reveal'; lbl.style.color = '#fff'; lbl.style.opacity = amt * 0.7; tint.style.opacity = 0;
  } else { tint.style.opacity = 0; lbl.style.opacity = 0; }
});

const endDrag = (e) => {
  if (!drag || !curEl) { drag = null; return; }
  // iOS cancels the touch when it takes over a system gesture (swipe home, Control Center…):
  // that's never an answer, so snap the card back instead of grading it
  if (e && e.type === 'pointercancel') {
    drag = null;
    curEl.style.transition = 'transform .35s cubic-bezier(.2,1.4,.4,1)'; curEl.style.transform = '';
    curEl.querySelector('.tint').style.opacity = 0; curEl.querySelector('.lbl').style.opacity = 0;
    return;
  }
  const d = drag; drag = null;
  if (d.btn && d.mode) swipedAt = performance.now();
  const dx = d.x - d.x0, dy = d.y - d.y0, dist = Math.hypot(dx, dy);
  const s0 = d.samples[0], s1 = d.samples[d.samples.length - 1];
  const v = Math.hypot(s1[0] - s0[0], s1[1] - s0[1]) / Math.max(1, s1[2] - s0[2]);
  const revealed = curEl.classList.contains('revealed');
  const reset = () => {
    if (!curEl) return;
    curEl.style.transition = 'transform .35s cubic-bezier(.2,1.4,.4,1)';
    curEl.style.transform = '';
    curEl.querySelector('.tint').style.opacity = 0; curEl.querySelector('.lbl').style.opacity = 0;
  };
  if (d.mode === 'scroll') return;
  if (!d.mode) { // tap
    if (d.btn) return reset();
    if (Taps.header(d.x0, d.y0, curEl)) return reset();   // meant for a header button (taps.js)
    if (performance.now() - d.t0 < 400) {
      if (d.gl) { reset(); Nudge.found(); return Interact.note(d.gl); }                     // an underlined part: show its note
      if (d.act) { reset(); return press(d.act); }                          // a link or a hint on the card
      if (d.img) { reset(); return Zoom.open(d.img); }
      if (d.noteClosed) return reset();                                     // this tap only closed a note: don't flip
      reveal();
    }   // a revealed card's image: enlarge it
    return reset();
  }
  const dir = dirOf(dx, dy);
  const flung = dist > 90 || (v > 0.55 && dist > 30);
  if (!revealed) { if (flung && dir === 'up') reveal(); return reset(); }
  if (flung && dir) return answer(EASE[dir], dir, d.x, d.y);
  reset();
};
stage.addEventListener('pointerup', endDrag);
stage.addEventListener('pointercancel', endDrag);
// a swipe that started on a button doesn't press it as well
let swipedAt = -1e9;
stage.addEventListener('click', (e) => { if (performance.now() - swipedAt < 80) { e.preventDefault(); e.stopPropagation(); } }, true);

function dirOf(dx, dy) {
  if (Math.hypot(dx, dy) < 24) return null;
  return Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 'left' : 'right') : (dy < 0 ? 'up' : 'down');
}

// keyboard (desktop testing): space flips, arrows grade, z / backspace undoes
addEventListener('keydown', (e) => {
  if (Zoom.isOpen) {
    if (e.key === 'Escape' || e.key === ' ') { e.preventDefault(); Zoom.close(); }
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); Interact.zoomStep(e.key === 'ArrowRight' ? 1 : -1); }
    return;
  }
  if (!$('#report').hidden) { if (e.key === 'Escape') closeReport(); return; }
  if (!$('#edit').hidden) { if (e.key === 'Escape') closeEdit(); else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); saveEdit(); } return; }
  if (!$('#ex').hidden) {
    if (e.key === 'Escape' || e.key === 'e') closeExplain();
    else if (Read.on && e.key === ' ') { e.preventDefault(); Read.toggle(); }
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); Interact.go(Interact.firstStepper($('#exBody')), e.key === 'ArrowRight' ? 1 : -1); }
    return;
  }
  if (!$('#stats').hidden) { if (e.key === 'Escape') closeStats(); return; }
  if (e.key === '/' && $('#sheet').hidden && $('#topics').hidden) { e.preventDefault(); openTopics(); SFX.open(); Search.focus(); return; }
  if (!$('#topics').hidden && e.key === 'Escape' && document.activeElement !== $('#sQ')) { closeTopics(); return; }
  if (!$('#sheet').hidden && e.key === 'Escape' && $('#scan').hidden) {   // back a step at a time: the search, the page, then Settings itself
    if (sPage) showPage('', true); else if (!SetFind.clear()) { closeSheet(); SFX.close(); }
    return;
  }
  if (!$('#sheet').hidden || !$('#topics').hidden) return;
  if (e.key === 'e' && cur && curEl && curEl.classList.contains('revealed')) return openExplain(cur);
  if (e.key === 'w' && cur && curEl) return Read.open(cur, curEl.classList.contains('revealed'));
  if (e.key === 'r' && !e.metaKey && !e.ctrlKey) return CardSound.again();   // Anki's own shortcut
  if (e.key === 'z' || e.key === 'Backspace') { e.preventDefault(); return undo(); }
  if (e.key === '@' && cur && curEl && curEl.classList.contains('revealed')) return suspendCard();   // Anki's own shortcut
  if (!curEl) return;
  const map = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' };
  if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); reveal(); }
  else if (map[e.key]) {
    e.preventDefault();
    if (!curEl.classList.contains('revealed')) { if (map[e.key] === 'up') reveal(); return; }
    answer(EASE[map[e.key]], map[e.key]);
  }
});

/* ---------- haptics ---------- */
// Android has navigator.vibrate. The iPhone has no vibration API at all: the only haptic a web app can
// get is the tick iOS plays when a native <input type=checkbox switch> flips. Up to iOS 26.4 a script
// could flip a hidden one (#hap), but from iOS 26.5 Apple only plays it for a real finger on the switch.
// So on the iPhone the card, until it's revealed, gets an invisible switch laid over it (Hap below): the
// finger lands on the switch, iOS ticks, and the tap carries on to the card.
// Buttons can't have the switch itself on top: it keeps every touch that starts on it, so a list of buttons
// won't scroll. They get an invisible <label> with the switch hidden inside. A label leaves touches alone, so
// the list scrolls, and a real tap on it still flips the switch and ticks.
// Swipes can't tick that way, so answers and milestones still lean on the older path, which iOS
// versions that allow it (and iOS 27, where it's reported working again) still play.
const hapEl = $('#hap');
const IOS_HAP = !navigator.vibrate && /iPhone|iPod|iPad/.test(navigator.userAgent);
let tapTick = 0;   // when a finger last touched an overlay switch (it has already ticked)
// Strength (Settings): on Android it sets how long the motor runs. iOS only has one fixed, light tick,
// so there "strong" stacks quick extra ticks onto each pulse (where iOS lets a script tick at all, see
// above) and "light" keeps to a single tick.
const VIB = {
  light: [10, [12, 60, 14], [16, 50, 16, 50, 30]],
  medium: [18, [22, 60, 28], [30, 50, 30, 50, 70]],
  strong: [40, [45, 50, 55], [60, 40, 60, 40, 120]],
};
function haptic(n = 1) {
  if (!cfg.haptics) return;
  const lv = VIB[cfg.hapLevel] ? cfg.hapLevel : 'medium';
  if (navigator.vibrate) { navigator.vibrate(VIB[lv][Math.min(n, 3) - 1]); return; }
  const per = lv === 'strong' ? 3 : 1, gap = lv === 'strong' ? 45 : 90;   // ticks per pulse
  if (lv === 'light') n = 1;
  const tapped = performance.now() - tapTick < 450;   // the finger already ticked once
  for (let i = 0; i < n; i++) for (let j = 0; j < per; j++) {
    if (tapped && i === 0 && j === 0) continue;
    setTimeout(() => { try { hapEl.click(); } catch {} }, (i * (per - 1) * gap) + i * 90 + j * gap);
  }
}
const Hap = (() => {
  if (!IOS_HAP) return { sync() {} };
  const SEL = 'button, #stage .card';
  function arm(el) {
    if (el.querySelector(':scope > .hsw')) return;
    const sw = document.createElement('input');
    sw.type = 'checkbox'; sw.setAttribute('switch', ''); sw.tabIndex = -1;
    let s = sw;
    if (el.matches('button')) { s = document.createElement('label'); s.appendChild(sw); }   // the card does its own scrolling (stage's pointermove)
    s.className = 'hsw'; s.setAttribute('aria-hidden', 'true');
    if (getComputedStyle(el).position === 'static') el.style.position = 'relative';
    el.appendChild(s);
  }
  const scan = (root) => { if (root.matches && root.matches(SEL)) arm(root); if (root.querySelectorAll) root.querySelectorAll(SEL).forEach(arm); };
  new MutationObserver((recs) => {
    for (const r of recs) {
      if (r.target.matches && r.target.matches(SEL)) arm(r.target);   // its contents were replaced
      for (const n of r.addedNodes) if (n.nodeType === 1 && !n.classList.contains('hsw')) scan(n);
    }
  }).observe(document.body, { childList: true, subtree: true });
  document.addEventListener('pointerdown', (e) => { if (e.target.classList && e.target.classList.contains('hsw')) tapTick = performance.now(); }, true);
  document.addEventListener('pointercancel', () => { tapTick = 0; }, true);   // it became a scroll: no tick after all
  // the label passes its tap on to the switch as a second click, which must not press the button again
  for (const ev of ['click', 'input', 'change']) addEventListener(ev, (e) => { if (e.target.matches && e.target.matches('label.hsw > input')) e.stopImmediatePropagation(); }, true);
  const sync = () => document.body.classList.toggle('nohap', !cfg.haptics);
  scan(document.body); sync();
  return { sync };
})();

/* ---------- sound ---------- */
// One small band, so everything sounds like it belongs together: a soft wooden mallet for taps and
// answers, a glassy FM chime for sparkle, a warm pad for chords, a round low thump for weight, and
// filtered noise only as "air" under the bigger moments. Everything sits in C major pentatonic (C minor
// for losses) and rings into one shared room reverb, so sounds overlap into each other instead of
// clashing. Answers climb the scale one step per card in a row.
const SFX = (() => {
  let ac, out, wet, ret;
  let kit = {};   // the theme's sound kit (KITS below)
  const PENTA = [0, 2, 4, 7, 9];
  const C = (k) => 261.63 * Math.pow(2, (k + (kit.key || 0)) / 12);   // semitones above middle C (moved into the theme's key)
  // step i of C pentatonic from C4: 0 = C4, 5 = C5, 9 = A5
  const note = (i) => C((kit.scale || PENTA)[i % 5] + 12 * Math.floor(i / 5));
  // iOS stops Web Audio in two ways: 'suspended', and Safari's own 'interrupted' (after a call, Siri,
  // a notification, another app's audio, or locking the phone). Any non-running state is resumed, a
  // context that still won't run is thrown away and rebuilt, and coming back from the background always
  // starts a fresh one (iOS can leave an old one "running" but silent).
  let stale = false;
  function room(a, secs = 2.2) {
    const len = Math.floor(a.sampleRate * secs), ir = a.createBuffer(2, len, a.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch); let lp = 0;
      for (let i = 0; i < len; i++) {
        const k = i / len;
        lp += ((Math.random() * 2 - 1) - lp) * (0.55 - 0.4 * k);      // darker as it decays, like a real room
        d[i] = lp * Math.pow(1 - k, 2.6) * (i < a.sampleRate * 0.012 ? i / (a.sampleRate * 0.012) : 1);
      }
    }
    return ir;
  }
  function build() {
    try {
      ac = new (window.AudioContext || window.webkitAudioContext)();
      const comp = ac.createDynamicsCompressor();
      comp.threshold.value = -16; comp.knee.value = 14; comp.ratio.value = 3; comp.attack.value = 0.004; comp.release.value = 0.2;
      const top = ac.createBiquadFilter(); top.type = 'lowpass'; top.frequency.value = 10500; top.Q.value = 0.5;
      out = ac.createGain(); out.gain.value = 0.9;
      out.connect(top).connect(comp).connect(ac.destination);
      wet = ac.createGain(); wet.gain.value = 1;
      const rv = ac.createConvolver(); ret = ac.createGain();
      rv.buffer = room(ac); ret.gain.value = kit.wet ?? 0.42;
      wet.connect(rv).connect(ret).connect(out);
    } catch { ac = null; }
  }
  function drop() { const a = ac; ac = null; out = null; wet = null; ret = null; if (a) a.close().catch(() => {}); }
  function ctx() {
    if (!cfg.sound) return null;
    if (ac && (stale || ac.state === 'closed')) drop();
    stale = false;
    if (!ac) build();
    if (!ac) return null;
    if (ac.state !== 'running') {
      const a = ac;
      a.resume().catch(() => {});
      clearTimeout(ctx.t);
      ctx.t = setTimeout(() => { if (ac === a && a.state !== 'running') drop(); }, 800);
    }
    return ac;
  }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') stale = true; });
  addEventListener('pageshow', (e) => { if (e.persisted) stale = true; });
  // touchend / click count as a user gesture on iOS (pointerdown/touchstart don't always), so wake audio on those
  for (const ev of ['touchend', 'click', 'keydown']) document.addEventListener(ev, () => { if (cfg.sound && (!ac || ac.state !== 'running' || stale)) ctx(); }, { capture: true, passive: true });

  // route a voice's gain node to the mix: optional stereo position and a send into the room
  function route(a, g, pan, send) {
    let node = g;
    if (pan && a.createStereoPanner) { const p = a.createStereoPanner(); p.pan.value = pan; g.connect(p); node = p; }
    node.connect(out);
    if (send && wet) { const sg = a.createGain(); sg.gain.value = send; node.connect(sg).connect(wet); }
  }
  // a pulse wave of the given duty cycle (0.125 / 0.25 / 0.5), the chiptune sound; cached per context
  function pulse(a, d) {
    a.__pw = a.__pw || {};
    if (!a.__pw[d]) {
      const n = 40, re = new Float32Array(n), im = new Float32Array(n);
      for (let i = 1; i < n; i++) re[i] = (2 / (i * Math.PI)) * Math.sin(i * Math.PI * d);
      a.__pw[d] = a.createPeriodicWave(re, im);
    }
    return a.__pw[d];
  }
  // a plain oscillator with a clean attack and an exponential tail
  function tone(f, { t = 0, dur = 0.2, type = 'sine', vol = 0.2, to = null, attack = 0.004, filter = null, send = 0, pan = 0 } = {}) {
    const a = ctx(); if (!a) return;
    const s = a.currentTime + t, o = a.createOscillator(), g = a.createGain();
    if (type.startsWith('pulse')) o.setPeriodicWave(pulse(a, +type.slice(5) / 100)); else o.type = type;
    o.frequency.setValueAtTime(f, s);
    if (to) o.frequency.exponentialRampToValueAtTime(to, s + dur);
    g.gain.value = 0.0001; g.gain.setValueAtTime(0.0001, s); g.gain.exponentialRampToValueAtTime(vol, s + attack); g.gain.exponentialRampToValueAtTime(0.0001, s + dur);
    let node = o;
    if (filter) { const fl = a.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.value = filter; node.connect(fl); node = fl; }
    node.connect(g); route(a, g, pan, send); o.start(s); o.stop(s + dur + 0.05);
  }
  // a soft wooden mallet (marimba-ish): a round fundamental, a quick bright overtone and a tiny knock
  function malletC(f, { t = 0, dur = 0.55, vol = 0.2, bright = 1, send = 0.18, pan = 0 } = {}) {
    tone(f, { t, dur, vol, attack: 0.003, send, pan });
    tone(f * 3.93, { t, dur: dur * 0.16, vol: vol * 0.22 * bright, attack: 0.002, send: send * 0.5, pan });
    tone(f * 2, { t, dur: 0.035, type: 'triangle', vol: vol * 0.18 * bright, attack: 0.001, pan });
  }
  // a glassy chime: FM with a bright metallic attack that melts into a pure ringing tone
  function chimeC(f, { t = 0, dur = 1.3, vol = 0.08, send = 0.45, pan = 0, ratio = 3.5, depth = 1.1 } = {}) {
    const a = ctx(); if (!a) return;
    const s = a.currentTime + t, o = a.createOscillator(), m = a.createOscillator(), mg = a.createGain(), g = a.createGain();
    o.frequency.value = f; m.frequency.value = f * ratio;
    mg.gain.setValueAtTime(f * depth, s); mg.gain.exponentialRampToValueAtTime(f * 0.01, s + Math.min(0.5, dur * 0.4));
    m.connect(mg).connect(o.frequency);
    g.gain.value = 0.0001; g.gain.setValueAtTime(0.0001, s); g.gain.exponentialRampToValueAtTime(vol, s + 0.003); g.gain.exponentialRampToValueAtTime(0.0001, s + dur);
    o.connect(g); route(a, g, pan, send);
    o.start(s); m.start(s); o.stop(s + dur + 0.05); m.stop(s + dur + 0.05);
  }
  // a warm pad chord: two gently detuned triangles per note, swelling in and fading out through a soft filter
  function padC(ks, { t = 0, dur = 2, vol = 0.04, attack = 0.35, cutoff = 1700, send = 0.55, lift = 0 } = {}) {
    const a = ctx(); if (!a) return;
    const s = a.currentTime + t, g = a.createGain(), fl = a.createBiquadFilter();
    fl.type = 'lowpass'; fl.frequency.setValueAtTime(cutoff * 0.5, s); fl.frequency.linearRampToValueAtTime(cutoff, s + attack); fl.Q.value = 0.6;
    g.gain.value = 0.0001; g.gain.setValueAtTime(0.0001, s); g.gain.exponentialRampToValueAtTime(vol, s + attack); g.gain.exponentialRampToValueAtTime(0.0001, s + dur);
    fl.connect(g); route(a, g, 0, send);
    ks.forEach((k, j) => [-5, 5].forEach((cents, side) => {
      const o = a.createOscillator(), p = a.createStereoPanner ? a.createStereoPanner() : null;
      o.type = 'triangle'; o.frequency.value = C(k + lift); o.detune.value = cents;
      if (p) { p.pan.value = (side ? 0.35 : -0.35) * (j % 2 ? 1 : 0.6); o.connect(p).connect(fl); } else o.connect(fl);
      o.start(s); o.stop(s + dur + 0.05);
    }));
  }
  // a round low thump that gives weight without a harsh hit
  function thumpC({ t = 0, f = 70, vol = 0.24, dur = 0.4 } = {}) {
    tone(f * 2.2, { t, dur, vol, to: f * 0.6, attack: 0.003 });
    noise({ t, dur: 0.05, vol: vol * 0.15, f: 1400 });
  }
  // the voices everything plays on, swapped by the theme's kit
  const mallet = (f, o) => (kit.mallet || malletC)(f, o || {});
  const chime = (f, o) => (kit.chime || chimeC)(f, o || {});
  const pad = (ks, o) => (kit.pad || padC)(ks, o || {});
  const thump = (o) => (kit.thump || thumpC)(o || {});
  // filtered noise: the "air" of a whoosh, a rumble, rain or embers. Kept quiet and filtered.
  let nbuf = null;
  function noise({ t = 0, dur = 0.4, vol = 0.05, type = 'lowpass', f = 1200, to = null, q = 0.7, attack = 0.01, send = 0, pan = 0 } = {}) {
    const a = ctx(); if (!a) return;
    vol *= kit.air ?? 1;
    if (!nbuf || nbuf.sampleRate !== a.sampleRate) {
      nbuf = a.createBuffer(1, a.sampleRate * 2, a.sampleRate);
      const d = nbuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    const s = a.currentTime + t, src = a.createBufferSource(), fl = a.createBiquadFilter(), g = a.createGain();
    src.buffer = nbuf; src.loop = true; fl.type = type; fl.Q.value = q; fl.frequency.value = f; fl.frequency.setValueAtTime(f, s);
    if (to) fl.frequency.exponentialRampToValueAtTime(to, s + dur);
    g.gain.value = 0.0001; g.gain.setValueAtTime(0.0001, s); g.gain.exponentialRampToValueAtTime(vol, s + attack); g.gain.exponentialRampToValueAtTime(0.0001, s + dur);
    src.connect(fl).connect(g); route(a, g, pan, send); src.start(s, Math.random()); src.stop(s + dur + 0.05);
  }
  const spread = (j, n) => n > 1 ? (j / (n - 1) - 0.5) * 0.6 : 0;   // an arpeggio drifts left to right
  // the shared celebration: a quick mallet run up a C major chord that lands on a ringing pad, with
  // chimes sparkling on top (more for bigger tiers). `lift` raises it so each tier lands higher.
  function fanfare(tier = 1, lift = 0, t0 = 0) {
    [0, 4, 7, 12].forEach((k, j) => mallet(C(k + lift), { t: t0 + j * 0.06, vol: 0.15, dur: 0.5, pan: spread(j, 4), send: 0.25 }));
    const land = t0 + 0.26;
    mallet(C(16 + lift), { t: land, vol: 0.17, dur: 1, send: 0.35 });
    pad([-12, 0, 4, 7, 14], { t: land, dur: 1.6 + tier * 0.3, vol: 0.035 + tier * 0.006, attack: 0.05, lift });
    thump({ t: land, f: C(-24 + lift) / 2, vol: 0.18 });
    const sparkle = [24, 28, 31, 36, 31, 40];
    for (let j = 0; j < Math.min(2 + tier, sparkle.length); j++) chime(C(sparkle[j] + lift), { t: land + 0.08 + j * 0.085, dur: 1.1, vol: 0.04, pan: spread(j, 6) });
  }
  const base = {
    unlock() { ctx(); },
    // a swipe passing the point where it will count: a tiny wooden tick
    tick() { mallet(C(24), { dur: 0.06, vol: 0.08, bright: 0.5, send: 0 }); },
    // panels: two notes rising a fifth to open, falling to close
    open() { mallet(C(12), { dur: 0.25, vol: 0.09 }); mallet(C(19), { t: 0.05, dur: 0.35, vol: 0.08 }); },
    close() { mallet(C(19), { dur: 0.25, vol: 0.08 }); mallet(C(12), { t: 0.05, dur: 0.3, vol: 0.07, bright: 0.6 }); },
    // choosing a topic / chip / tab: one light mallet note, brighter when switching something on
    pick(on = true) { mallet(on ? C(16) : C(12), { dur: 0.22, vol: 0.12, bright: on ? 1 : 0.5, send: 0.1 }); },
    // flipping a card: a breath of air and a soft note
    reveal() { noise({ dur: 0.2, vol: 0.025, type: 'bandpass', f: 700, to: 2600, q: 1, attack: 0.08 }); mallet(C(7), { t: 0.03, dur: 0.4, vol: 0.09, bright: 0.6 }); },
    // answers climb the pentatonic scale one step per card in a row, then hover at the top
    good(ease, c) {
      const i = c <= 9 ? c : 8 + (c % 2), f = note(i);
      if (ease === 2) { mallet(f / 2, { dur: 0.45, vol: 0.2, bright: 0.55 }); return; }   // hard: the same step, an octave down and muted
      mallet(f, { dur: 0.6, vol: 0.24 });
      if (c >= 3) chime(f * 2, { t: 0.015, dur: 0.7, vol: 0.012 + Math.min(c, 20) * 0.0012, send: 0.5 });   // a shimmer that grows with the streak
      if (ease === 4) mallet(f * 1.5, { t: 0.07, dur: 0.6, vol: 0.13, pan: 0.2 });   // easy: a fifth on top
    },
    // a miss: two soft low notes falling a minor third, no buzz
    again() { mallet(C(-9), { dur: 0.35, vol: 0.14, bright: 0.55 }); mallet(C(-12), { t: 0.1, dur: 0.55, vol: 0.15, bright: 0.45 }); thump({ t: 0.1, f: 45, vol: 0.08 }); },
    // goals reached: a chime arpeggio over a soft C major pad
    streak(c) {
      const run = c >= 15 ? [16, 19, 24, 28] : [16, 19, 24];
      run.forEach((k, j) => chime(C(k), { t: j * 0.07, dur: 1 + j * 0.1, vol: 0.07, pan: spread(j, run.length) }));
      pad([-12, 0, 4, 7], { dur: 1.5, vol: 0.035, attack: 0.08 });
    },
    milestone(tier) { fanfare(tier); },
    // undo: the answer run backwards, two notes falling
    undo() { mallet(C(19), { dur: 0.2, vol: 0.08 }); mallet(C(14), { t: 0.06, dur: 0.3, vol: 0.08, bright: 0.6 }); },
    // suspending a card: a soft fall into a muffled thump, like a drawer closing
    suspend() { mallet(C(7), { dur: 0.25, vol: 0.1 }); mallet(C(0), { t: 0.08, dur: 0.35, vol: 0.1, bright: 0.4 }); thump({ t: 0.13, f: 40, vol: 0.14 }); },
    // sounds for the particle effects themselves (fireworks, lightning, meteors): quiet so they sit under the music
    whoosh() { noise({ dur: 0.6, vol: 0.03, type: 'bandpass', f: 500, to: 2400, q: 1.2, attack: 0.35, send: 0.2 }); },
    pop() { thump({ f: 55, vol: 0.14, dur: 0.3 }); noise({ dur: 0.35, vol: 0.04, f: 1600, to: 200, send: 0.3 }); },
    zap(p = 1) { noise({ dur: 0.08, vol: 0.05, type: 'highpass', f: 3500 }); noise({ t: 0.04, dur: 0.9 + p * 0.3, vol: 0.07, f: 220, to: 60, attack: 0.05, send: 0.3 }); },
    thud() { thump({ f: 36, vol: 0.16 }); },
    // losing a streak: heavier and longer the bigger it was, always in C minor
    lose(kind) {
      if (kind === 'crack') {
        mallet(C(15), { dur: 0.08, vol: 0.07, bright: 1.4, send: 0 });                 // the crack
        mallet(C(-5), { t: 0.06, dur: 0.45, vol: 0.15, bright: 0.4 });
        mallet(C(-9), { t: 0.2, dur: 0.7, vol: 0.15, bright: 0.3 });
        thump({ t: 0.2, f: 42, vol: 0.1 });
      } else if (kind === 'glass' || kind === 'fallen') {
        const big = kind === 'fallen';
        if (big) { thump({ f: 30, vol: 0.28, dur: 1.2 }); noise({ dur: 1.6, vol: 0.09, f: 400, to: 50, attack: 0.02, send: 0.4 }); }
        const t0 = big ? 0.6 : 0, shards = [27, 31, 34, 36, 39, 43];   // C minor pentatonic, high
        noise({ t: t0, dur: 0.18, vol: 0.05, type: 'highpass', f: 4000 });
        for (let j = 0; j < 11; j++) chime(C(shards[(Math.random() * shards.length) | 0]), { t: t0 + 0.02 + Math.random() * 0.5, dur: 0.5, vol: 0.022, pan: Math.random() * 0.8 - 0.4, ratio: 2.76, depth: 1.6 });
        [7, 3, 0, -5].forEach((k, j) => mallet(C(k + (big ? -12 : 0)), { t: t0 + 0.25 + j * 0.17, dur: 0.6, vol: 0.13, bright: 0.4, send: 0.3 }));   // a falling minor line
        pad(big ? [-24, -12, -9, -5] : [-12, -9, -5], { t: t0 + 0.8, dur: big ? 2.6 : 1.6, vol: big ? 0.045 : 0.03, attack: 0.2, cutoff: 1100 });
      } else if (kind === 'implode') {
        tone(C(0), { dur: 1.1, vol: 0.1, to: C(-30), attack: 0.02, send: 0.3 });        // everything sinking into the centre
        tone(C(7), { dur: 1.0, type: 'triangle', vol: 0.05, to: C(-24), filter: 1200, send: 0.3 });
        noise({ dur: 1.1, vol: 0.05, type: 'bandpass', f: 2600, to: 150, attack: 0.7, send: 0.3 });
        thump({ t: 1.15, f: 30, vol: 0.26, dur: 0.7 });                                    // the snap shut
        pad([-24, -12, -9], { t: 1.15, dur: 1.6, vol: 0.03, attack: 0.05, cutoff: 900 });
      } else if (kind === 'ash') {
        noise({ dur: 1.8, vol: 0.05, f: 800, to: 180, attack: 0.05, send: 0.3 });        // the flare dying down
        for (let j = 0; j < 9; j++) noise({ t: Math.random() * 1.5, dur: 0.03, vol: 0.025, type: 'highpass', f: 3000, pan: Math.random() - 0.5 });
        [3, -2, -5, -9].forEach((k, j) => mallet(C(k), { t: 0.15 + j * 0.3, dur: 0.8, vol: 0.13, bright: 0.35, send: 0.35 }));
        pad([-24, -12, -9, -5], { t: 0.1, dur: 2.2, vol: 0.035, attack: 0.4, cutoff: 1000 });
      }
    },
    // each milestone has its own sound to match its picture, all built from the same fanfare and voices
    tier(kind, p = 1) {
      const lift = Math.min(7, (p - 1) * 2);
      if (kind === 'comet') {
        noise({ dur: 0.7, vol: 0.03, type: 'bandpass', f: 3000, to: 700, q: 1.5, attack: 0.2, pan: -0.3 });
        [16, 19, 24].forEach((k, j) => chime(C(k + lift), { t: 0.15 + j * 0.07, dur: 1 + j * 0.15, vol: 0.075, pan: spread(j, 3) }));
        pad([-12, 0, 4, 7], { t: 0.15, dur: 1.3, vol: 0.03, attack: 0.06, lift });
      } else if (kind === 'fireworks') {
        noise({ dur: 0.5, vol: 0.025, type: 'bandpass', f: 600, to: 3000, attack: 0.4 });   // the launch
        fanfare(1, lift, 0.55);
      } else if (kind === 'lightning') {
        noise({ dur: 0.06, vol: 0.05, type: 'highpass', f: 4000 });
        [19, 23, 26, 31].forEach((k, j) => chime(C(k + lift), { t: 0.12 + j * 0.05, dur: 1.1, vol: 0.06, pan: spread(j, 4), ratio: 2.5 }));
        noise({ t: 0.08, dur: 1.4, vol: 0.08, f: 160, to: 50, attack: 0.08, send: 0.4 });   // distant thunder
        pad([-12, -5, 2, 7], { t: 0.12, dur: 1.6, vol: 0.03, attack: 0.1, lift });
      } else if (kind === 'supernova') {
        tone(C(-12 + lift), { dur: 0.6, vol: 0.06, to: C(12 + lift), attack: 0.5, type: 'triangle', filter: 1400, send: 0.3 });
        noise({ dur: 0.6, vol: 0.04, type: 'bandpass', f: 250, to: 4000, attack: 0.55 });
        noise({ t: 0.6, dur: 1.4, vol: 0.06, f: 1800, to: 80, send: 0.4 });
        fanfare(2, lift + 2, 0.5);
      } else if (kind === 'galaxy') {   // stars rushing in, a long shimmering rise, and the two galaxies colliding at 1.85s
        noise({ dur: 0.9, vol: 0.05, type: 'bandpass', f: 300, to: 3200, q: 1.2, attack: 0.6, send: 0.5 });
        [0, 7, 12, 16, 19, 24, 28, 31, 36].forEach((k, j) => chime(C(k + lift), { t: 0.1 + j * 0.09, dur: 1.4, vol: 0.045, pan: spread(j, 9), send: 0.65 }));
        pad([-12, -5, 0, 4], { dur: 3, vol: 0.04, attack: 0.5, lift });
        thump({ t: 1.85, f: 34, vol: 0.22, dur: 0.9 });
        noise({ t: 1.85, dur: 1.1, vol: 0.06, f: 2600, to: 120, send: 0.5 });
        [24, 31, 36, 40].forEach((k, j) => chime(C(k + lift), { t: 1.9 + j * 0.06, dur: 1.2, vol: 0.04, pan: spread(j, 4), send: 0.7 }));
      } else if (kind === 'aurora') {
        pad([-12, -5, 2, 7, 11, 14], { dur: 2.8, vol: 0.045, attack: 0.8, cutoff: 2000, lift });
        [26, 31, 33, 38].forEach((k, j) => chime(C(k + lift), { t: 0.5 + j * 0.24, dur: 1.5, vol: 0.035, pan: spread(j, 4), send: 0.7 }));
      } else if (kind === 'inferno') {
        noise({ dur: 2.2, vol: 0.05, f: 300, to: 900, attack: 0.5, send: 0.2 });
        for (let j = 0; j < 8; j++) noise({ t: 0.2 + Math.random() * 1.8, dur: 0.03, vol: 0.025, type: 'highpass', f: 3000, pan: Math.random() - 0.5 });
        fanfare(3, lift + 3, 0.3);
      } else if (kind === 'storm') {
        noise({ dur: 2.4, vol: 0.018, type: 'highpass', f: 2500, attack: 0.4 });   // rain
        noise({ t: 0.4, dur: 1.8, vol: 0.1, f: 170, to: 40, attack: 0.1, send: 0.4 });   // thunder
        fanfare(3, lift + 5, 0.6);
      } else if (kind === 'meteors') {
        [36, 31, 28, 24].forEach((k, j) => chime(C(k + lift), { t: j * 0.09, dur: 0.6, vol: 0.035, pan: 0.4 - j * 0.25 }));
        fanfare(3, lift + 7, 0.5);
      } else if (kind === 'legend') {
        thump({ f: 30, vol: 0.22, dur: 0.9 });
        fanfare(3, lift, 0);
        fanfare(3, lift + 5, 0.75);
        [24, 28, 31, 36, 31, 36, 40].forEach((k, j) => chime(C(k + lift), { t: 1.5 + j * 0.09, dur: 1.4, vol: 0.04, pan: spread(j, 7), send: 0.7 }));
        pad([-24, -12, 0, 4, 7, 12], { t: 1.5, dur: 2.6, vol: 0.05, attack: 0.08, lift });
      }
    },
    // replaying today's mistakes: three quick falling notes (a tape rewinding), then a chime to start
    rewind() {
      [24, 19, 16].forEach((k, j) => mallet(C(k), { t: j * 0.05, dur: 0.12, vol: 0.06, bright: 0.6 }));
      chime(C(12), { t: 0.2, dur: 0.9, vol: 0.07 }); chime(C(19), { t: 0.26, dur: 1, vol: 0.05 });
    },
    // enlarging an image: an airy glide up with a glint on top; putting it back: the same, falling to rest
    zoomIn() { noise({ dur: 0.25, vol: 0.025, type: 'bandpass', f: 600, to: 2400, attack: 0.1 }); chime(C(19), { t: 0.1, dur: 0.8, vol: 0.035 }); },
    zoomOut() { noise({ dur: 0.22, vol: 0.022, type: 'bandpass', f: 2200, to: 600, attack: 0.02 }); mallet(C(7), { t: 0.12, dur: 0.3, vol: 0.07, bright: 0.5 }); },
    // stats opening: a quick, quiet run of chimes rising with the bars
    chart() { [0, 4, 7, 11, 14, 19].forEach((k, j) => chime(C(k + 12), { t: j * 0.05, dur: 0.7, vol: 0.025, pan: spread(j, 6) })); },
    // tapping a day: a tiny mallet note, higher the busier the day was (level 0..4)
    cell(l = 0) { mallet(C([7, 12, 16, 19, 24][l] || 12), { dur: 0.18, vol: 0.07, send: 0.08 }); },
    // learn-by date saved: two chimes a fifth apart, like a confirmation
    set() { chime(C(12), { dur: 0.9, vol: 0.07 }); chime(C(19), { t: 0.09, dur: 1.1, vol: 0.07 }); },
  };

  /* ---------- a sound kit per theme ----------
     Every theme plays the same moments in the same shape (a step up the scale per card in a row, a
     soft miss, bigger milestones, heavier losses), but on its own instruments. A kit can swap the four
     voices (mallet, chime, pad, thump), move the key, change how much room reverb there is, scale the
     noise, and replace particular moments (`over`) with its own sound effects. Classic is the default. */
  const rnd = (a, b) => a + Math.random() * (b - a);
  // small sound effects the kits are built from
  const click = (t = 0, vol = 0.05, f = 5000) => noise({ t, dur: 0.012, vol, type: 'highpass', f, attack: 0.001 });
  // paper: a page turning, a flutter of air that ends in a soft flap
  function flip(t = 0, vol = 0.05) {
    for (let j = 0; j < 5; j++) noise({ t: t + j * 0.028, dur: 0.05, vol: vol * (0.5 + j * 0.12), type: 'bandpass', f: 1400 + j * 350, q: 0.9, attack: 0.008, pan: -0.25 + j * 0.12 });
    noise({ t: t + 0.15, dur: 0.12, vol: vol * 1.1, f: 900, to: 300, attack: 0.004 });
  }
  // pencil: a few quick grainy strokes
  function scratch(t = 0, n = 3, vol = 0.04, gap = 0.06) {
    for (let j = 0; j < n; j++) noise({ t: t + j * gap + rnd(0, 0.012), dur: rnd(0.035, 0.06), vol: vol * rnd(0.7, 1), type: 'bandpass', f: rnd(3200, 4600), q: 2.2, attack: 0.006 });
  }
  // a pencil tick mark: a short stroke down and a longer one up
  function check(t = 0, vol = 0.04) {
    noise({ t, dur: 0.04, vol: vol * 0.8, type: 'bandpass', f: 3000, to: 2400, q: 2, attack: 0.005 });
    noise({ t: t + 0.05, dur: 0.09, vol, type: 'bandpass', f: 3400, to: 4400, q: 2, attack: 0.008 });
  }
  // typewriter: one key striking the platen
  function clack(t = 0, vol = 0.09, low = 1) {
    noise({ t, dur: 0.018, vol, type: 'bandpass', f: 3200, q: 1.1, attack: 0.001 });
    noise({ t: t + 0.004, dur: 0.05, vol: vol * 0.6 * low, type: 'bandpass', f: 900, q: 1.4, attack: 0.002 });
    tone(150 * low, { t, dur: 0.05, vol: vol * 0.8, to: 90, attack: 0.002 });
  }
  // typewriter: the carriage return, a ratchet that speeds up, then the end stop
  function carriage(t = 0) {
    noise({ t, dur: 0.38, vol: 0.025, type: 'bandpass', f: 700, to: 1800, q: 1.5, attack: 0.05 });
    for (let j = 0; j < 9; j++) click(t + 0.36 * Math.sqrt(j / 9), 0.02, 3500);
    clack(t + 0.4, 0.1, 0.8);
  }
  // typewriter: the little bell near the end of a line
  const ding = (t = 0, f = C(31), vol = 0.06) => { tone(f, { t, dur: 1.1, vol, send: 0.3 }); tone(f * 2.76, { t, dur: 0.25, vol: vol * 0.3, send: 0.3 }); };
  // chalk: a stick of chalk tapping the board
  function tap(t = 0, vol = 0.07) {
    noise({ t, dur: 0.02, vol, type: 'bandpass', f: 2400, q: 2.5, attack: 0.001 });
    tone(180, { t, dur: 0.06, vol: vol * 0.7, to: 120, attack: 0.002 });
  }
  // chalk: a stroke across the board, slightly gritty
  function stroke(t = 0, dur = 0.18, vol = 0.04) {
    for (let j = 0; j < Math.round(dur / 0.018); j++) noise({ t: t + j * 0.018, dur: 0.03, vol: vol * rnd(0.5, 1), type: 'bandpass', f: rnd(2600, 3800), q: 3, attack: 0.004 });
  }
  // a soft rub (chalk eraser) or a crumple of paper (cork)
  function rub(t = 0, dur = 0.35, vol = 0.05, f = 700) {
    for (let j = 0; j < 6; j++) noise({ t: t + j * dur / 6, dur: dur / 4, vol: vol * rnd(0.6, 1), type: 'bandpass', f: f * rnd(0.8, 1.3), q: 1.5, attack: dur / 14 });
  }
  function rustle(t = 0, dur = 0.3, vol = 0.035) {
    for (let j = 0; j < Math.round(dur / 0.022); j++) noise({ t: t + rnd(0, dur), dur: rnd(0.02, 0.05), vol: vol * rnd(0.4, 1), type: 'bandpass', f: rnd(1800, 5200), q: 1.4, attack: 0.004, pan: rnd(-0.3, 0.3) });
  }
  // cork: a push pin going into the board
  function pin(t = 0, vol = 0.07) {
    click(t, vol * 0.6, 6000);
    noise({ t: t + 0.004, dur: 0.05, vol: vol * 0.5, type: 'bandpass', f: 1100, q: 2, attack: 0.002 });
    tone(240, { t: t + 0.004, dur: 0.06, vol: vol * 0.6, to: 130, attack: 0.002 });
  }
  // cork: a sticky note peeling off
  function peel(t = 0, vol = 0.04) {
    noise({ t, dur: 0.22, vol, type: 'bandpass', f: 900, to: 3600, q: 1.2, attack: 0.03 });
    for (let j = 0; j < 6; j++) click(t + 0.03 + j * 0.03 + rnd(0, 0.01), vol * 0.35, 4000);
  }
  // letterpress: the press coming down on the card
  function press(t = 0, vol = 0.14) {
    thumpC({ t, f: 34, vol, dur: 0.35 });
    noise({ t, dur: 0.1, vol: vol * 0.35, f: 700, to: 200, attack: 0.002 });
    noise({ t: t + 0.12, dur: 0.12, vol: vol * 0.15, type: 'bandpass', f: 1600, q: 1, attack: 0.03 });   // the card lifting off
  }
  // chiptune: a narrow pulse wave, the sound of an old handheld
  const blip = (f, o = {}) => tone(f, { dur: 0.09, type: 'pulse25', vol: 0.06, attack: 0.002, ...o });
  // misregistered print: the same voice twice, a hair apart in time and pitch, like two ink layers
  const twice = (voice) => (f, o = {}) => { voice(f, o); voice(f * 1.008, { ...o, t: (o.t || 0) + 0.014, vol: (o.vol || 0.2) * 0.45, pan: -(o.pan || 0) - 0.3 }); };

  // status window: a dark synth pad (detuned saws under a soft filter, with a sub an octave down)
  function synthPad(ks, { t = 0, dur = 2, vol = 0.04, attack = 0.35, cutoff = 1300, send = 0.5, lift = 0 } = {}) {
    const a = ctx(); if (!a) return;
    const s = a.currentTime + t, g = a.createGain(), fl = a.createBiquadFilter();
    fl.type = 'lowpass'; fl.Q.value = 0.8; fl.frequency.setValueAtTime(cutoff * 0.4, s); fl.frequency.linearRampToValueAtTime(cutoff, s + attack + 0.2);
    g.gain.value = 0.0001; g.gain.setValueAtTime(0.0001, s); g.gain.exponentialRampToValueAtTime(vol * 0.7, s + attack); g.gain.exponentialRampToValueAtTime(0.0001, s + dur);
    fl.connect(g); route(a, g, 0, send);
    ks.forEach((k, j) => [-9, 9].forEach((cents, side) => {
      const o = a.createOscillator(), p = a.createStereoPanner ? a.createStereoPanner() : null;
      o.type = 'sawtooth'; o.frequency.value = C(k + lift); o.detune.value = cents;
      if (p) { p.pan.value = side ? 0.4 : -0.4; o.connect(p).connect(fl); } else o.connect(fl);
      o.start(s); o.stop(s + dur + 0.05);
    }));
    tone(C(ks[0] + lift) / 2, { t, dur, vol: vol * 1.4, attack });
  }
  // status window: the system notification, two bright pings a fourth apart
  const sysDing = (t = 0, v = 1) => { chimeC(C(27), { t, dur: 0.7, vol: 0.05 * v, ratio: 2, depth: 0.6, send: 0.5 }); chimeC(C(32), { t: t + 0.09, dur: 1.1, vol: 0.06 * v, ratio: 2, depth: 0.6, send: 0.55 }); };
  // status window: a holographic panel sweeping open (dir 1) or shut (dir -1)
  function holo(t = 0, dir = 1, v = 1) {
    noise({ t, dur: 0.2, vol: 0.035 * v, type: 'bandpass', f: dir > 0 ? 900 : 5000, to: dir > 0 ? 5000 : 900, q: 1.4, attack: 0.06 });
    tone(dir > 0 ? C(7) : C(31), { t, dur: 0.14, vol: 0.035 * v, to: dir > 0 ? C(31) : C(7), attack: 0.01, send: 0.3 });
    click(t + 0.12, 0.03 * v, 7000);
  }
  // status window: a few rapid random digital blips
  const glitch = (t = 0, n = 4, vol = 0.03) => { for (let j = 0; j < n; j++) tone(rnd(1200, 4000), { t: t + j * 0.022 + rnd(0, 0.01), dur: 0.015, type: 'square', vol, attack: 0.001, filter: 6000, pan: rnd(-0.4, 0.4) }); };
  // status window: a rising swell that builds to the hit
  function riser(t = 0, dur = 0.4, v = 0.5) {
    noise({ t, dur: dur + 0.05, vol: 0.05 * v, type: 'bandpass', f: 300, to: 5000, q: 1.2, attack: dur * 0.9 });
    tone(C(-12), { t, dur: dur + 0.05, type: 'sawtooth', vol: 0.05 * v, to: C(12), attack: dur * 0.9, filter: 1800 });
  }
  // status window: a heavy cinematic hit: stacked saws opening up and closing, over a deep boom
  function hit(t = 0, k = -12, v = 1, minor = false) {
    const a = ctx(); if (!a) return;
    const s = a.currentTime + t, g = a.createGain(), fl = a.createBiquadFilter(), dur = 1.6 * v + 0.4;
    fl.type = 'lowpass'; fl.Q.value = 1.5; fl.frequency.setValueAtTime(250, s); fl.frequency.exponentialRampToValueAtTime(2400, s + 0.06); fl.frequency.exponentialRampToValueAtTime(350, s + dur);
    g.gain.value = 0.0001; g.gain.setValueAtTime(0.0001, s); g.gain.exponentialRampToValueAtTime(0.05 * v, s + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, s + dur);
    fl.connect(g); route(a, g, 0, 0.45);
    [0, 7, 12, minor ? 15 : 16].forEach((d, j) => [-7, 7].forEach((c) => {
      const o = a.createOscillator(); o.type = 'sawtooth'; o.frequency.value = C(k + d); o.detune.value = c + j;
      o.connect(fl); o.start(s); o.stop(s + dur + 0.05);
    }));
    thumpC({ t, f: C(k) / 4, vol: 0.2 * v, dur: 0.9 });
    noise({ t, dur: 0.5, vol: 0.05 * v, f: 2400, to: 150, send: 0.4 });
  }
  const ORDER = ['comet', 'fireworks', 'lightning', 'supernova', 'galaxy', 'aurora', 'inferno', 'storm', 'meteors', 'legend'];

  const KITS = {
    classic: {},
    // an index card on cream paper: felt piano and a music box, page turns and pencil marks
    paper: {
      key: -3, wet: 0.36,
      mallet: (f, { t = 0, dur = 0.55, vol = 0.2, bright = 1, send = 0.2, pan = 0 } = {}) => {
        tone(f, { t, dur, vol, attack: 0.006, send, pan, filter: 1800 });
        tone(f * 2, { t, dur: dur * 0.5, vol: vol * 0.22 * bright, attack: 0.006, send, pan, filter: 1800 });
        tone(f * 3, { t, dur: dur * 0.25, vol: vol * 0.08 * bright, attack: 0.006, pan, filter: 1800 });
      },
      chime: (f, { t = 0, dur = 1.1, vol = 0.08, send = 0.45, pan = 0 } = {}) => {   // a music box tine
        tone(f, { t, dur, vol, attack: 0.002, send, pan });
        tone(f * 4.2, { t, dur: 0.08, vol: vol * 0.25, attack: 0.001, pan });
      },
      pad: (ks, o = {}) => padC(ks, { ...o, cutoff: 1000 }),
      over: {
        tick: () => scratch(0, 1, 0.15),
        reveal: () => { flip(0, 0.05); mallet(C(7), { t: 0.14, dur: 0.4, vol: 0.08, bright: 0.6 }); },
        open: () => flip(0, 0.14),
        close: () => noise({ dur: 0.12, vol: 0.3, f: 900, to: 300, attack: 0.004 }),
        pick: (on = true) => { scratch(0, 1, 0.03); base.pick(on); },
        good: (ease, c) => { check(0, 0.035); base.good(ease, c); },
        again: () => { scratch(0, 5, 0.04, 0.045); mallet(C(-9), { t: 0.1, dur: 0.35, vol: 0.13, bright: 0.5 }); mallet(C(-12), { t: 0.2, dur: 0.55, vol: 0.14, bright: 0.4 }); },
        undo: () => { rub(0, 0.25, 0.04, 2500); base.undo(); },
        lose: (kind) => {
          if (kind === 'crack') { click(0, 0.09, 3000); base.lose(kind); }   // the pencil lead snaps
          else if (kind === 'glass') { rustle(0, 0.5, 0.06); base.lose(kind); }   // the page tears
          else base.lose(kind);
        },
      },
    },
    // a printed timetable: a typewriter's keys, carriage and bell over an electric piano
    print: {
      key: 2, wet: 0.3,
      mallet: (f, { t = 0, dur = 0.55, vol = 0.2, bright = 1, send = 0.18, pan = 0 } = {}) => {   // a soft electric piano (FM)
        const a = ctx(); if (!a) return;
        const s = a.currentTime + t, o = a.createOscillator(), m = a.createOscillator(), mg = a.createGain(), g = a.createGain();
        o.frequency.value = f; m.frequency.value = f;
        mg.gain.setValueAtTime(f * 1.4 * bright, s); mg.gain.exponentialRampToValueAtTime(f * 0.05, s + dur * 0.6);
        m.connect(mg).connect(o.frequency);
        g.gain.value = 0.0001; g.gain.setValueAtTime(0.0001, s); g.gain.exponentialRampToValueAtTime(vol * 0.85, s + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, s + dur * 1.2);
        o.connect(g); route(a, g, pan, send); o.start(s); m.start(s); o.stop(s + dur * 1.2 + 0.05); m.stop(s + dur * 1.2 + 0.05);
      },
      chime: (f, o = {}) => ding(o.t || 0, f, (o.vol || 0.08) * 0.9),
      over: {
        tick: () => clack(0, 0.08),
        reveal: () => { clack(0, 0.09); clack(0.07, 0.07); },
        open: () => { clack(0, 0.07); noise({ t: 0.03, dur: 0.15, vol: 0.02, type: 'bandpass', f: 900, to: 1800, attack: 0.03 }); },
        close: () => clack(0, 0.08, 0.8),
        pick: () => clack(0, 0.07),
        good: (ease, c) => { clack(0, 0.07); base.good(ease, c); },
        again: () => { clack(0, 0.09, 0.7); clack(0.03, 0.08, 0.6); mallet(C(-9), { t: 0.08, dur: 0.4, vol: 0.13 }); mallet(C(-12), { t: 0.18, dur: 0.6, vol: 0.14 }); },
        undo: () => { clack(0, 0.06); clack(0.06, 0.05); },
        suspend: () => { clack(0, 0.08); base.suspend(); },
        streak: (c) => { ding(0, C(31), 0.07); base.streak(c); },
        tier: (kind, p) => { carriage(0); ding(0.42, C(31), 0.06); base.tier(kind, p); },
        lose: (kind) => { clack(0, 0.1, 0.6); clack(0.025, 0.09, 0.5); base.lose(kind); },   // the keys jam
      },
    },
    // an amber monitor: PC-speaker square beeps and keyboard clicks, no room at all
    terminal: {
      key: -3, wet: 0.1, air: 0.7,
      mallet: (f, { t = 0, dur = 0.55, vol = 0.2, pan = 0 } = {}) => tone(f, { t, dur: Math.min(dur, 0.22), type: 'square', vol: vol * 0.6, attack: 0.002, filter: 3200, pan, send: 0.05 }),
      chime: (f, { t = 0, dur = 1, vol = 0.08, pan = 0 } = {}) => tone(f, { t, dur: Math.min(dur, 0.3), type: 'square', vol: vol * 0.6, attack: 0.002, filter: 4200, pan, send: 0.1 }),
      pad: (ks, { t = 0, dur = 2, vol = 0.04, lift = 0 } = {}) => {   // a held chord played as a fast arpeggio
        for (let j = 0, n = Math.min(40, Math.floor(dur / 0.05)); j < n; j++) tone(C(ks[j % ks.length] + lift + 12), { t: t + j * 0.05, dur: 0.05, type: 'square', vol: vol * 0.7 * (1 - j / n), attack: 0.002, filter: 2400 });
      },
      thump: ({ t = 0, f = 70, vol = 0.24, dur = 0.4 } = {}) => tone(f * 2, { t, dur: dur * 0.6, type: 'triangle', vol: vol * 0.9, to: f * 0.7, attack: 0.002 }),
      over: {
        tick: () => click(0, 0.04, 4000),
        reveal: () => { tone(C(12), { dur: 0.05, type: 'square', vol: 0.05, filter: 3200 }); tone(C(19), { t: 0.055, dur: 0.07, type: 'square', vol: 0.05, filter: 3200 }); },
        open: () => { click(0, 0.04, 4000); tone(C(12), { t: 0.01, dur: 0.05, type: 'square', vol: 0.04, filter: 3000 }); tone(C(24), { t: 0.06, dur: 0.05, type: 'square', vol: 0.035, filter: 3000 }); },
        close: () => { click(0, 0.04, 4000); tone(C(24), { t: 0.01, dur: 0.05, type: 'square', vol: 0.035, filter: 3000 }); tone(C(12), { t: 0.06, dur: 0.06, type: 'square', vol: 0.04, filter: 3000 }); },
        pick: (on = true) => { click(0, 0.035, 4000); tone(on ? C(19) : C(12), { t: 0.005, dur: 0.05, type: 'square', vol: 0.045, filter: 3000 }); },
        again: () => { tone(C(-12), { dur: 0.12, type: 'square', vol: 0.06, filter: 1400 }); tone(C(-12), { t: 0.17, dur: 0.2, type: 'square', vol: 0.06, filter: 1400 }); },   // the error beep, twice
      },
    },
    // the quiet dark: plain soft sine tones, little reverb, almost no noise
    graphite: {
      key: 0, wet: 0.24, air: 0.45,
      mallet: (f, { t = 0, dur = 0.55, vol = 0.2, send = 0.12, pan = 0 } = {}) => { tone(f, { t, dur: dur * 0.7, vol: vol * 0.85, attack: 0.008, send, pan }); tone(f * 2, { t, dur: dur * 0.2, vol: vol * 0.08, attack: 0.008, pan }); },
      chime: (f, { t = 0, dur = 1, vol = 0.08, send = 0.3, pan = 0 } = {}) => tone(f, { t, dur, vol: vol * 0.8, attack: 0.01, send, pan }),
      pad: (ks, o = {}) => padC(ks, { ...o, cutoff: 900, vol: (o.vol || 0.04) * 0.8 }),
      thump: (o = {}) => thumpC({ ...o, vol: (o.vol || 0.24) * 0.7 }),
      over: { tick: () => tone(C(24), { dur: 0.03, vol: 0.03 }), reveal: () => mallet(C(7), { dur: 0.35, vol: 0.09 }) },
    },
    // a school blackboard: chalk taps and strokes, a glockenspiel, an eraser for a miss
    chalk: {
      key: 5, wet: 0.4,
      mallet: (f, o = {}) => { tap(o.t || 0, (o.vol || 0.2) * 0.25); malletC(f, { ...o, bright: (o.bright ?? 1) * 0.5, vol: (o.vol || 0.2) * 0.9 }); },
      chime: (f, { t = 0, dur = 1, vol = 0.08, send = 0.4, pan = 0 } = {}) => {   // glockenspiel
        tone(f, { t, dur, vol, attack: 0.002, send, pan });
        tone(f * 2.76, { t, dur: dur * 0.3, vol: vol * 0.3, attack: 0.002, send, pan });
        tone(f * 5.4, { t, dur: dur * 0.1, vol: vol * 0.12, attack: 0.001, pan });
      },
      over: {
        tick: () => tap(0, 0.1),
        reveal: () => { stroke(0, 0.18, 0.04); mallet(C(7), { t: 0.16, dur: 0.35, vol: 0.08 }); },
        pick: (on = true) => { tap(0, 0.06); base.pick(on); },
        again: () => { rub(0, 0.4, 0.05, 650); mallet(C(-9), { t: 0.12, dur: 0.35, vol: 0.12 }); mallet(C(-12), { t: 0.22, dur: 0.55, vol: 0.13 }); },
        undo: () => rub(0, 0.25, 0.2, 700),
        lose: (kind) => { if (kind === 'crack') { click(0, 0.1, 2500); tap(0.01, 0.08); } base.lose(kind); },   // the chalk snaps
      },
    },
    // a technical drawing: clean sine tones, exact fifths, the click of a mechanical pencil
    blueprint: {
      key: 5, wet: 0.32,
      mallet: (f, { t = 0, dur = 0.55, vol = 0.2, bright = 1, send = 0.15, pan = 0 } = {}) => {
        click(t, vol * 0.12 * bright, 7000);
        tone(f, { t, dur, vol: vol * 0.95, attack: 0.002, send, pan });
        tone(f * 2, { t, dur: 0.05, type: 'triangle', vol: vol * 0.12 * bright, attack: 0.001, pan });
      },
      chime: (f, { t = 0, dur = 1.1, vol = 0.08, send = 0.4, pan = 0 } = {}) => { tone(f, { t, dur, vol, attack: 0.003, send, pan }); tone(f * 1.5, { t, dur: dur * 0.6, vol: vol * 0.3, attack: 0.003, send, pan }); },
      pad: (ks, o = {}) => padC(ks, { ...o, cutoff: 2200 }),
      over: {
        tick: () => click(0, 0.05, 6000),
        reveal: () => { click(0, 0.05, 6000); click(0.06, 0.05, 6000); noise({ t: 0.08, dur: 0.18, vol: 0.02, type: 'bandpass', f: 1500, q: 2, attack: 0.05 }); mallet(C(7), { t: 0.1, dur: 0.35, vol: 0.08 }); },
        pick: (on = true) => { click(0, 0.04, 6000); base.pick(on); },
      },
    },
    // a two-colour risograph: bubbly pops and a toy xylophone, printed twice slightly out of register
    riso: {
      key: 7, wet: 0.3,
      mallet: twice((f, { t = 0, dur = 0.5, vol = 0.2, send = 0.15, pan = 0 } = {}) => {   // a bubble pop: a quick drop onto the note
        const a = ctx(); if (!a) return;
        const s = a.currentTime + t, o = a.createOscillator(), g = a.createGain();
        o.frequency.setValueAtTime(f * 1.6, s); o.frequency.exponentialRampToValueAtTime(f, s + 0.03);
        g.gain.value = 0.0001; g.gain.setValueAtTime(0.0001, s); g.gain.exponentialRampToValueAtTime(vol, s + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, s + dur * 0.6);
        o.connect(g); route(a, g, pan, send); o.start(s); o.stop(s + dur + 0.05);
      }),
      chime: twice((f, { t = 0, dur = 0.8, vol = 0.08, send = 0.35, pan = 0 } = {}) => { tone(f, { t, dur: dur * 0.6, type: 'triangle', vol, attack: 0.002, send, pan }); tone(f * 4, { t, dur: 0.06, vol: vol * 0.25, attack: 0.001, pan }); }),
      over: {
        reveal: () => { noise({ dur: 0.09, vol: 0.04, type: 'bandpass', f: 800, to: 3500, attack: 0.02 }); mallet(C(7), { t: 0.06, dur: 0.35, vol: 0.1 }); },
        again: () => { tone(C(0), { dur: 0.3, vol: 0.13, to: C(-14), attack: 0.004, send: 0.15 }); tone(C(0) * 1.01, { t: 0.014, dur: 0.3, vol: 0.06, to: C(-14), pan: -0.3 }); },   // a rubbery bwomp
      },
    },
    // cotton card stock pressed in a press: low wooden knocks and the thud of the platen
    letterpress: {
      key: -2, wet: 0.3,
      mallet: (f, { t = 0, dur = 0.5, vol = 0.2, bright = 1, send = 0.15, pan = 0 } = {}) => {   // a wood block
        noise({ t, dur: 0.02, vol: vol * 0.2 * bright, type: 'bandpass', f: f * 3, q: 3, attack: 0.001 });
        tone(f, { t, dur: dur * 0.5, type: 'triangle', vol, attack: 0.002, filter: 1300, send, pan });
        tone(f * 2.4, { t, dur: 0.05, vol: vol * 0.2 * bright, attack: 0.001, pan });
      },
      chime: (f, o = {}) => chimeC(f * 0.5, { ...o, ratio: 1.4, depth: 0.6 }),   // a warm, low tubular bell
      pad: (ks, o = {}) => padC(ks, { ...o, cutoff: 1200 }),
      over: {
        tick: () => noise({ dur: 0.02, vol: 0.25, type: 'bandpass', f: 1200, q: 2, attack: 0.001 }),
        reveal: () => { press(0, 0.11); mallet(C(7), { t: 0.12, dur: 0.35, vol: 0.08 }); },
        close: () => press(0, 0.14),
        again: () => { press(0, 0.12); mallet(C(-9), { t: 0.08, dur: 0.4, vol: 0.12 }); mallet(C(-12), { t: 0.2, dur: 0.6, vol: 0.13 }); },
        suspend: () => { press(0.1, 0.12); base.suspend(); },
      },
    },
    // a game's system window: crisp notification pings in a dark minor key, holographic panel sweeps,
    // ominous low synth swells under everything, and a riser into a big "level up" hit for milestones
    status: {
      key: -3, wet: 0.5, scale: [0, 3, 5, 7, 10],   // minor pentatonic: mysterious rather than cheerful
      mallet: (f, { t = 0, dur = 0.55, vol = 0.2, bright = 1, send = 0.3, pan = 0 } = {}) => {   // a system ping
        click(t, vol * 0.08 * bright, 8000);
        tone(f, { t, dur: dur * 0.8, vol: vol * 0.75, attack: 0.002, send, pan });
        tone(f * 2, { t, dur: dur * 0.45, vol: vol * 0.3 * bright, attack: 0.002, send, pan });
        chimeC(f * 3, { t, dur: dur * 0.3, vol: vol * 0.06 * bright, send, pan, ratio: 1.5, depth: 0.8 });
      },
      chime: (f, o = {}) => chimeC(f, { ...o, ratio: 3.01, depth: 1.4, send: 0.55 }),
      pad: (ks, o = {}) => synthPad(ks, o),
      thump: ({ t = 0, f = 70, vol = 0.24, dur = 0.4 } = {}) => { tone(f * 1.6, { t, dur: dur * 1.6, vol, to: f * 0.5, attack: 0.003 }); noise({ t, dur: 0.08, vol: vol * 0.2, f: 900, attack: 0.002 }); },
      over: {
        tick: () => { click(0, 0.03, 8000); tone(2000, { dur: 0.025, vol: 0.025 }); },
        reveal: () => { holo(0, 1, 0.8); sysDing(0.1, 0.5); },
        open: () => { holo(0, 1, 0.7); sysDing(0.06, 0.8); },   // a new system window
        close: () => { holo(0, -1, 1.3); },
        pick: (on = true) => { click(0, 0.03, 8000); mallet(on ? C(24) : C(19), { dur: 0.25, vol: 0.09 }); },
        good: (ease, c) => { base.good(ease, c); if (ease === 4) chime(note(Math.min(c, 9)) * 4, { t: 0.08, dur: 0.6, vol: 0.025 }); },
        again: () => {   // access denied
          [C(-5), C(-10)].forEach((f, j) => tone(f, { t: j * 0.1, dur: 0.09, type: 'sawtooth', vol: 0.07, filter: 1100, attack: 0.003 }));
          thump({ t: 0.1, f: 40, vol: 0.12 }); glitch(0.02, 3, 0.02);
        },
        undo: () => holo(0, -1, 1.2),
        streak: (c) => { sysDing(0, 1); [12, 15, 19, 24].forEach((k, j) => chime(C(k), { t: 0.25 + j * 0.07, dur: 1.1, vol: 0.05, pan: spread(j, 4) })); synthPad([-12, 0, 4, 7], { t: 0.25, dur: 1.6, vol: 0.03, attack: 0.08 }); },
        // milestones: an ominous riser, the system chime, then a heavy hit and a climbing run of pings
        tier: (kind, p = 1) => {
          const r = Math.max(0, ORDER.indexOf(kind)), lift = Math.min(7, r) + Math.min(5, (p - 1) * 2), at = 0.35 + r * 0.03;
          riser(0, at, 0.5 + r * 0.05);
          sysDing(at - 0.02, 1);
          hit(at, lift - 12, 0.7 + r * 0.03);
          const run = [0, 3, 7, 12, 15, 19, 24, 27].slice(0, 4 + Math.ceil(r / 2));
          run.forEach((k, j) => mallet(C(k + lift), { t: at + 0.12 + j * 0.065, dur: 0.7, vol: 0.13, pan: spread(j, run.length) }));
          const top = at + 0.12 + run.length * 0.065;
          [24, 31, 36].forEach((k, j) => chime(C(k + lift), { t: top + j * 0.08, dur: 1.4, vol: 0.04, pan: spread(j, 3) }));
          synthPad([-12, 0, 4, 7, 11], { t: top, dur: 2 + r * 0.1, vol: 0.035 + r * 0.002, attack: 0.1, lift });   // it resolves to major: you levelled up
          if (kind === 'legend') { sysDing(top + 0.5, 1); hit(top + 0.6, lift - 7, 1); }
        },
        // losing a streak: a glitch, the power draining away, and a dark low swell
        lose: (kind) => {
          const big = { crack: 0, glass: 1, implode: 2, ash: 3, fallen: 4 }[kind] || 0;
          glitch(0, 4 + big * 2, 0.03);
          tone(C(7), { t: 0.05, dur: 0.6 + big * 0.25, type: 'sawtooth', vol: 0.06, to: C(-24), filter: 1400, send: 0.3 });   // powering down
          [3, 0, -2, -5].slice(0, 2 + Math.min(2, big)).forEach((k, j) => mallet(C(k - (big > 2 ? 12 : 0)), { t: 0.2 + j * 0.2, dur: 0.6, vol: 0.12, bright: 0.5 }));
          synthPad(big > 2 ? [-24, -12, -9, -5] : [-12, -9, -5], { t: 0.3, dur: 1.4 + big * 0.4, vol: 0.03 + big * 0.006, attack: 0.25, cutoff: 900 });
          if (big >= 1) hit(0.3, -15, 0.5 + big * 0.12, true);
          thump({ t: 0.3, f: 32, vol: 0.14 + big * 0.03, dur: 0.6 });
        },
      },
    },
    // an old handheld's green screen: narrow pulse waves, pitch slides and a chip echo
    lcd: {
      key: 2, wet: 0.08, air: 0.6,
      mallet: (f, { t = 0, dur = 0.55, vol = 0.2, pan = 0 } = {}) => {
        const d = Math.min(dur, 0.18);
        blip(f, { t, dur: d, vol: vol * 0.7, pan, type: 'pulse12' });
        blip(f, { t: t + 0.11, dur: d, vol: vol * 0.22, pan: -pan, type: 'pulse12' });   // the echo
      },
      chime: (f, { t = 0, dur = 1, vol = 0.08, pan = 0 } = {}) => { blip(f, { t, dur: Math.min(dur, 0.22), vol: vol * 0.8, pan }); blip(f, { t: t + 0.13, dur: 0.15, vol: vol * 0.25, pan }); },
      pad: (ks, { t = 0, dur = 2, vol = 0.04, lift = 0 } = {}) => {
        for (let j = 0, n = Math.min(48, Math.floor(dur / 0.04)); j < n; j++) blip(C(ks[j % ks.length] + lift + 12), { t: t + j * 0.04, dur: 0.04, vol: vol * 0.8 * (1 - j / n), type: 'pulse12' });
      },
      thump: ({ t = 0, f = 70, vol = 0.24, dur = 0.4 } = {}) => { tone(f * 2, { t, dur: dur * 0.5, type: 'triangle', vol: vol * 0.8, to: f * 0.6, attack: 0.002 }); noise({ t, dur: 0.06, vol: vol * 0.2, f: 2000, attack: 0.001 }); },
      over: {
        tick: () => blip(C(31), { dur: 0.025, vol: 0.03, type: 'pulse12' }),
        reveal: () => { blip(C(12), { dur: 0.05, vol: 0.05 }); blip(C(17), { t: 0.05, dur: 0.08, vol: 0.05 }); },
        open: () => blip(C(12), { dur: 0.1, vol: 0.05, to: C(24) }),
        close: () => blip(C(24), { dur: 0.1, vol: 0.045, to: C(12) }),
        pick: (on = true) => blip(on ? C(24) : C(19), { dur: 0.05, vol: 0.05, type: 'pulse12' }),
        again: () => { blip(C(4), { dur: 0.35, vol: 0.11, to: C(-14) }); },   // a little damage slide
        undo: () => { blip(C(19), { dur: 0.05, vol: 0.045 }); blip(C(12), { t: 0.06, dur: 0.07, vol: 0.045 }); },
      },
    },
    // a sticky note on a cork board: push pins, paper rustles, a soft marimba
    cork: {
      key: -5, wet: 0.28,
      mallet: (f, o = {}) => malletC(f, { ...o, bright: (o.bright ?? 1) * 0.45 }),
      over: {
        tick: () => pin(0, 0.1),
        reveal: () => { peel(0, 0.04); mallet(C(7), { t: 0.18, dur: 0.35, vol: 0.08 }); },
        open: () => rustle(0, 0.22, 0.12),
        close: () => { rustle(0, 0.12, 0.03); pin(0.12, 0.06); },
        pick: (on = true) => { pin(0, 0.06); if (on) mallet(C(16), { t: 0.02, dur: 0.2, vol: 0.07 }); },
        again: () => { rustle(0, 0.35, 0.05); mallet(C(-9), { t: 0.1, dur: 0.35, vol: 0.12 }); mallet(C(-12), { t: 0.2, dur: 0.55, vol: 0.13 }); },   // a crumpled note
        suspend: () => { peel(0, 0.04); pin(0.25, 0.07); },
        streak: (c) => { pin(0, 0.06); base.streak(c); },
        lose: (kind) => { if (kind === 'crack' || kind === 'glass') { pin(0, 0.08); rustle(0.03, 0.4, 0.05); } base.lose(kind); },   // the pin pops out, the note falls
      },
    },
  };
  const api = {
    // switch kits; the room's reverb level follows the theme
    theme(t) { kit = KITS[t] || KITS.classic; if (ret) ret.gain.value = kit.wet ?? 0.42; },
    // a short taste of the theme, played when it's picked
    sample() { api.reveal(); setTimeout(() => { api.good(3, 2); setTimeout(() => api.good(4, 3), 160); }, 260); },
  };
  for (const k of Object.keys(base)) api[k] = (...a) => { const o = kit.over && kit.over[k]; return o ? o(...a) : base[k](...a); };
  return api;
})();

/* ---------- particles ---------- */
const FX = (() => {
  const cv = $('#fx'), cx = cv.getContext('2d');
  let W, H, dpr, P = [], waves = [], E = [], raf = 0;
  const size = () => { dpr = Math.min(devicePixelRatio || 1, 3); /* full sharpness on 3× iPhones */ W = innerWidth; H = innerHeight; cv.width = W * dpr; cv.height = H * dpr; cx.setTransform(dpr, 0, 0, dpr, 0, 0); };
  size(); addEventListener('resize', size);
  const PAL = ['#ffc94d', '#ff8a4d', '#ff5c7a', '#ff7ad9', '#5cc8ff', '#57e39b', '#ffffff'];
  const pick = (a) => a[(Math.random() * a.length) | 0];
  // The canvas covers the whole screen, the iOS status bar's edge included, so it's hidden while nothing is drawn:
  // iOS 26+ colours the status bar from the fixed element at the top of the page, and an empty canvas isn't one.
  const kick = () => { if (!raf) { cv.style.visibility = 'visible'; raf = requestAnimationFrame(tick); } };
  const add = (p, force) => { if (P.length < 1600 || force) P.push(Object.assign({ rot: 0, vr: 0, glow: true, kind: 'dot', drag: 0.94, g: 0.18, f: 0 }, p)); kick(); };
  // an effect drawn straight onto the canvas each frame (lightning, light rays, aurora curtains…): draw(k 0..1, seconds)
  const effect = (dur, draw, delay = 0) => { E.push({ t: -delay, dur, draw }); kick(); };
  const rnd = (a, b) => a + Math.random() * (b - a);
  const hsl = (h, l = 62) => `hsl(${h % 360},100%,${l}%)`;
  function tick() {
    cx.clearRect(0, 0, W, H);
    for (let i = E.length - 1; i >= 0; i--) {
      const e = E[i]; e.t += 1 / 60;
      if (e.t < 0) continue;
      const k = e.t / e.dur; if (k >= 1) { E.splice(i, 1); continue; }
      cx.save(); const more = e.draw(k, e.t); cx.restore();
      if (more === false) E.splice(i, 1);   // an effect can end itself early (streak.js runs some on the clock)
    }
    for (let i = waves.length - 1; i >= 0; i--) {
      const w = waves[i]; w.t += 1 / 60;
      const k = w.t / w.dur; if (k >= 1) { waves.splice(i, 1); continue; }
      const e = 1 - Math.pow(1 - k, 3);
      cx.globalCompositeOperation = 'lighter';
      cx.globalAlpha = (1 - k) * 0.8; cx.strokeStyle = w.c; cx.lineWidth = 2 + (1 - k) * 8;
      cx.beginPath(); cx.arc(w.x, w.y, w.r * e, 0, 6.283); cx.stroke();
    }
    for (let i = P.length - 1; i >= 0; i--) {
      const p = P[i];
      p.life -= p.decay; p.f++;
      if (p.life <= 0 || p.y > H + 60 || p.y < -400 || p.x < -400 || p.x > W + 400) { P.splice(i, 1); if (p.die && p.life <= 0) p.die(p); continue; }
      if (p.orbit) { // spiralling round a centre until it's flung out
        const o = p.orbit; o.a += o.w; o.r = Math.max(4, o.r + o.dr);
        const nx = o.cx + Math.cos(o.a) * o.r, ny = o.cy + Math.sin(o.a) * o.r * o.tilt;
        p.vx = nx - p.x; p.vy = ny - p.y; p.x = nx; p.y = ny;
        if (p.f >= o.until) { p.orbit = null; const sp = o.fling; p.vx = p.vx * sp + Math.cos(o.a) * sp * 2.2; p.vy = p.vy * sp + Math.sin(o.a) * sp * 2.2 * o.tilt; }
      } else {
        if (p.home) { p.vx += (p.home[0] - p.x) * p.home[2]; p.vy += (p.home[1] - p.y) * p.home[2]; }
        if (p.wob) p.vx += Math.sin(p.f * 0.15 + p.wob) * 0.08;
        p.vx *= p.drag; p.vy = p.vy * p.drag + p.g; p.x += p.vx; p.y += p.vy;
      }
      p.rot += p.vr;
      if (p.step && p.step(p) === false) { P.splice(i, 1); continue; }
      cx.globalCompositeOperation = p.blend || (p.glow ? 'lighter' : 'source-over');
      cx.globalAlpha = p.flat ? 1 : Math.min(1, p.life * 1.4) * (p.alpha || 1);
      const col = p.cs ? p.cs[Math.min(p.cs.length - 1, ((1 - p.life) * p.cs.length) | 0)] : p.c;
      cx.fillStyle = col;
      if (p.trail) { // a streak behind it, for comets, meteors and rockets
        cx.strokeStyle = col; cx.lineCap = 'round'; cx.lineWidth = p.s;
        cx.beginPath(); cx.moveTo(p.x - p.vx * p.trail, p.y - p.vy * p.trail); cx.lineTo(p.x, p.y); cx.stroke();
        if (p.kind === 'dot') continue;
      }
      if (p.kind === 'flame') {
        const r = p.s * (1 + (1 - p.life) * (p.grow || 1.5));
        cx.globalAlpha *= 0.55;
        cx.beginPath(); cx.arc(p.x, p.y, r, 0, 6.283); cx.fill();
      } else if (p.kind === 'rect' || p.kind === 'shard') {
        cx.save(); cx.translate(p.x, p.y); cx.rotate(p.rot);
        if (p.kind === 'shard') { cx.beginPath(); cx.moveTo(-p.s, -p.s * 0.6); cx.lineTo(p.s, -p.s * 0.2); cx.lineTo(-p.s * 0.2, p.s); cx.closePath(); cx.fill(); }
        else cx.fillRect(-p.s, -p.s * 0.45, p.s * 2, p.s * 0.9);
        cx.restore();
      } else if (p.kind === 'sq') { // a square: a pixel snapped to the screen's grid (LCD), or a spinning diamond
        if (p.snap) { const q = p.snap; cx.fillRect(Math.round(p.x / q) * q, Math.round(p.y / q) * q, p.s, p.s); }
        else { cx.save(); cx.translate(p.x, p.y); cx.rotate(p.rot); const r = p.s * (0.5 + p.life * 0.5); cx.fillRect(-r / 2, -r / 2, r, r); cx.restore(); }
      } else if (p.kind === 'txt') { // a character (terminal glyphs)
        cx.font = p.font; cx.textAlign = 'center'; cx.textBaseline = 'middle'; cx.fillText(p.t, p.x, p.y);
      } else if (p.kind === 'star') {
        const r = p.s * (0.5 + p.life * 0.5) * (0.7 + 0.3 * Math.sin(p.rot * 4));
        cx.fillRect(p.x - r * 2, p.y - 0.6, r * 4, 1.2); cx.fillRect(p.x - 0.6, p.y - r * 2, 1.2, r * 4);
        cx.beginPath(); cx.arc(p.x, p.y, r * 0.6, 0, 6.283); cx.fill();
      } else {
        cx.beginPath(); cx.arc(p.x, p.y, p.s * (0.4 + p.life * 0.6), 0, 6.283); cx.fill();
      }
    }
    cx.globalAlpha = 1; cx.globalCompositeOperation = 'source-over';
    raf = P.length || waves.length || E.length ? requestAnimationFrame(tick) : 0;
    if (!raf) { cx.clearRect(0, 0, W, H); cv.style.visibility = 'hidden'; }
  }
  return {
    add, effect, ctx: cx,   // for the per-theme answer animations (answer.js)
    // celebratory burst; `gold` (0..1) mixes in gold glitter as the streak grows
    burst(x, y, n, color, power = 1, gold = 0) {
      for (let i = 0; i < n; i++) {
        const a = Math.random() * 6.283, sp = (2 + Math.random() * 7) * power;
        const g = Math.random() < gold;
        add({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 2, s: g ? 2 + Math.random() * 2 : 1.5 + Math.random() * 3,
          life: 1, decay: 0.012 + Math.random() * 0.02, c: g ? pick(GOLD) : Math.random() < 0.25 ? '#fff' : color,
          kind: g && Math.random() < 0.4 ? 'star' : 'dot', vr: 0.2 });
      }
    },
    ring(x, y, n, color) {
      for (let i = 0; i < n; i++) {
        const a = (i / n) * 6.283, sp = 5 + Math.random();
        add({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, g: 0, drag: 0.9, s: 1.6, life: 1, decay: 0.035, c: color });
      }
    },
    wave(x, y, c, r, dur) { waves.push({ x, y, c, r, dur, t: 0 }); kick(); },
    spark(x, y, color) {
      add({ x, y, vx: (Math.random() - 0.5) * 3, vy: (Math.random() - 0.5) * 3, g: 0.05, drag: 0.95, s: 1.5 + Math.random() * 2, life: 0.8, decay: 0.03, c: color });
    },
    // "again": dull red/grey shards that crack off and drop heavily — no glow
    shatter(x, y) {
      const cols = ['#7a2a38', '#5a2430', '#4a4a55', '#3a3a44', '#ff5c7a'];
      for (let i = 0; i < 34; i++) {
        const a = Math.PI + (Math.random() - 0.5) * 2.4; // mostly sideways/down, not a radial firework
        const sp = 1 + Math.random() * 3.5;
        add({ x: x + (Math.random() - 0.5) * 40, y: y + (Math.random() - 0.5) * 40,
          vx: Math.cos(a) * sp * (Math.random() < 0.5 ? -1 : 1), vy: -Math.random() * 1.5,
          g: 0.42, drag: 0.985, s: 3 + Math.random() * 5, life: 1, decay: 0.012, c: cols[i % cols.length],
          kind: 'shard', rot: Math.random() * 6, vr: (Math.random() - 0.5) * 0.25, glow: false });
      }
      for (let i = 0; i < 14; i++) add({ x: x + (Math.random() - 0.5) * 80, y, vx: (Math.random() - 0.5) * 0.6, vy: 0.5 + Math.random(),
        g: 0.03, drag: 0.98, s: 6 + Math.random() * 8, life: 0.6, decay: 0.012, c: 'rgba(60,60,70,.35)', glow: false }); // smoke
    },
    // 10-in-a-row: big gold explosion with shockwaves
    explode(x, y, tier = 1) {
      const n = 160 + tier * 70, sp0 = 6 + tier * 1.5;
      for (let i = 0; i < n; i++) {
        const a = Math.random() * 6.283, sp = Math.random() * sp0 + 2;
        add({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, g: 0.08, drag: 0.955, s: 1.5 + Math.random() * 3.5,
          life: 1, decay: 0.006 + Math.random() * 0.012, c: tier >= 2 && Math.random() < 0.3 ? pick(PAL) : pick(GOLD),
          kind: Math.random() < 0.3 ? 'star' : 'dot', vr: 0.3 });
      }
      for (let k = 0; k < 2 + tier; k++) setTimeout(() => this.wave(x, y, k % 2 ? '#fff1b8' : '#ffc94d', Math.max(W, H) * (0.5 + k * 0.15), 0.9), k * 110);
      setTimeout(() => { // glittering embers drifting down
        for (let i = 0; i < 60 * tier; i++) add({ x: Math.random() * W, y: -10 - Math.random() * 200, vx: (Math.random() - 0.5), vy: 1 + Math.random() * 2,
          g: 0.02, drag: 0.99, s: 1 + Math.random() * 2, life: 1, decay: 0.004, c: pick(GOLD), kind: 'star', vr: 0.2 });
      }, 250);
    },
    // ---------- streak milestones (see showTier) ----------
    // ×5: a comet streaks across the screen, shedding gold sparks
    comet(flip = 0, opts = {}) {
      const y0 = H * rnd(0.12, 0.26), y1 = H * rnd(0.5, 0.62), frames = opts.frames || 46;
      const x0 = flip ? W + 60 : -60, x1 = flip ? -60 : W + 60;
      const cols = opts.cols || GOLD;
      add({ x: x0, y: y0, vx: (x1 - x0) / frames, vy: (y1 - y0) / frames, g: 0, drag: 1, s: opts.size || 7, life: 1, decay: 1 / (frames + 10),
        c: '#fff6cf', trail: 5, kind: 'dot', step: (p) => {
          for (let j = 0; j < 3; j++) add({ x: p.x + rnd(-4, 4), y: p.y + rnd(-4, 4), vx: -p.vx * rnd(0.05, 0.25) + rnd(-1, 1), vy: -p.vy * rnd(0.05, 0.25) + rnd(-0.5, 1.2),
            g: 0.05, drag: 0.96, s: rnd(1, 2.6), life: 1, decay: rnd(0.015, 0.03), c: pick(cols), kind: Math.random() < 0.35 ? 'star' : 'dot', vr: 0.25 });
          if (opts.hit && p.f === (frames * 0.55 | 0)) opts.hit(p.x, p.y);
        } }, true);
      effect(frames / 60 + 0.2, (k) => { // the comet's soft glowing head
        const x = x0 + (x1 - x0) * Math.min(1, k * 1.15), y = y0 + (y1 - y0) * Math.min(1, k * 1.15), r = (opts.size || 7) * 5;
        const g = cx.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, 'rgba(255,240,200,.9)'); g.addColorStop(1, 'rgba(255,200,80,0)');
        cx.globalCompositeOperation = 'lighter'; cx.fillStyle = g; cx.beginPath(); cx.arc(x, y, r, 0, 6.283); cx.fill();
      });
    },
    // ×10: rockets climb from the bottom and burst, each in a different shape and colour
    fireworks(n = 4, rainbow = false) {
      const SH = ['peony', 'ring', 'willow', 'crackle', 'palm'];
      const PALS = [['#ff5c7a', '#ff9bb0', '#fff'], ['#5cc8ff', '#b5e8ff', '#fff'], GOLD, ['#57e39b', '#c4ffd9', '#fff'], ['#c49cff', '#ff7ad9', '#fff']];
      for (let i = 0; i < n; i++) setTimeout(() => {
        const x = W * (0.15 + 0.7 * ((i + 0.5) / n)) + rnd(-20, 20), top = H * rnd(0.16, 0.36);
        const g = 0.4, vy = -Math.sqrt(2 * g * (H + 10 - top)) * 0.985;   // reaches the top in under a second
        const shape = SH[i % SH.length], pal = rainbow ? [hsl(i * 67), hsl(i * 67 + 40, 75), '#fff'] : PALS[i % PALS.length];
        SFX.whoosh();
        add({ x, y: H + 10, vx: rnd(-0.6, 0.6), vy, g, drag: 1, s: 2.4, life: 1, decay: 0.004, c: '#fff1b8', trail: 3, step: (p) => {
          add({ x: p.x, y: p.y + 4, vx: rnd(-0.4, 0.4), vy: rnd(0.5, 1.5), g: 0.02, drag: 0.96, s: rnd(1, 2), life: 0.7, decay: 0.035, c: '#ffc94d' });
          if (p.vy > -0.8) { this.shell(p.x, p.y, shape, pal); return false; }
        } }, true);
      }, i * 230);
    },
    shell(x, y, shape, pal) {
      SFX.pop();
      this.wave(x, y, pal[0], 120, 0.6);
      const n = shape === 'ring' ? 70 : shape === 'willow' ? 110 : shape === 'palm' ? 8 : 130;
      for (let i = 0; i < n; i++) {
        const a = shape === 'ring' ? (i / n) * 6.283 : Math.random() * 6.283;
        const sp = shape === 'ring' ? 6 : shape === 'willow' ? rnd(1.5, 5) : rnd(1, 7.5);
        const base = { x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp * (shape === 'ring' ? 0.55 : 1), s: rnd(1.6, 3), life: 1, c: pick(pal), vr: 0.3 };
        if (shape === 'willow') add({ ...base, g: 0.035, drag: 0.965, decay: rnd(0.006, 0.01), c: pick(GOLD), trail: 4, s: 1.6, kind: 'star' });
        else if (shape === 'crackle') add({ ...base, g: 0.07, drag: 0.94, decay: rnd(0.02, 0.03), die: (p) => { // a second pop of white sparks
          for (let j = 0; j < 5; j++) add({ x: p.x, y: p.y, vx: rnd(-2.5, 2.5), vy: rnd(-2.5, 2.5), g: 0.03, drag: 0.9, s: 1.4, life: 0.6, decay: 0.04, c: '#fff', kind: 'star' });
        } });
        else if (shape === 'palm') { // a few fat fronds that droop as they fall
          for (let j = 0; j < 14; j++) add({ ...base, vx: Math.cos(a) * (3 + j * 0.35), vy: Math.sin(a) * (3 + j * 0.35) - 1, g: 0.06, drag: 0.955, decay: 0.01 + j * 0.0006, s: 3 - j * 0.12, trail: 2 });
        }
        else add({ ...base, g: 0.06, drag: 0.955, decay: rnd(0.009, 0.016), kind: Math.random() < 0.3 ? 'star' : 'dot', trail: shape === 'ring' ? 2 : 0 });
      }
    },
    // ×15: forked lightning cracks down onto the middle of the screen
    lightning(x, y, n = 3, power = 1, opts = {}) {
      const bolt = (x0, y0, x1, y1, d) => { // midpoint displacement, with branches
        let pts = [[x0, y0], [x1, y1]];
        for (let r = 0; r < 6; r++) {
          const out = [pts[0]];
          for (let i = 1; i < pts.length; i++) {
            const [ax, ay] = pts[i - 1], [bx, by] = pts[i], len = Math.hypot(bx - ax, by - ay);
            out.push([(ax + bx) / 2 + rnd(-0.5, 0.5) * len * 0.45, (ay + by) / 2 + rnd(-0.2, 0.2) * len * 0.3], [bx, by]);
          }
          pts = out;
        }
        const br = [];
        if (d < 2) for (let i = 8; i < pts.length - 8; i += 14) if (Math.random() < 0.5) {
          const [bx, by] = pts[i], a = Math.atan2(y1 - y0, x1 - x0) + rnd(-0.9, 0.9), l = rnd(40, 130);
          br.push(...bolt(bx, by, bx + Math.cos(a) * l, by + Math.sin(a) * l, d + 1));
        }
        return [{ pts, w: d ? 1.5 : 3 }, ...br];
      };
      const col = opts.col || '#9fd8ff';
      for (let i = 0; i < n; i++) {
        const delay = opts.spread ? rnd(0, opts.spread) : i * 0.09;
        const tx = x + rnd(-40, 40) * (i ? 1 : 0.2), ty = y + rnd(-20, 30);
        const segs = bolt(W * rnd(0.05, 0.95), -20, tx, ty, 0);
        effect(0.5, (k) => {
          const a = k < 0.12 ? 1 : k < 0.2 ? 0.25 : k < 0.32 ? 0.95 : (1 - k) * 1.2;   // strike, flicker, restrike, fade
          cx.globalCompositeOperation = 'lighter'; cx.lineJoin = 'round'; cx.lineCap = 'round';
          for (const pass of [[10, col, 0.18], [4, col, 0.5], [1.4, '#ffffff', 1]]) {
            cx.strokeStyle = pass[1]; cx.globalAlpha = a * pass[2];
            for (const sg of segs) { cx.lineWidth = pass[0] * sg.w / 3; cx.beginPath(); sg.pts.forEach(([px, py], j) => j ? cx.lineTo(px, py) : cx.moveTo(px, py)); cx.stroke(); }
          }
        }, delay);
        setTimeout(() => { // sparks fly where it hits
          SFX.zap(power);
          for (let j = 0; j < 40 * power; j++) { const a = rnd(Math.PI, 6.283), sp = rnd(2, 8); add({ x: tx, y: ty, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, g: 0.2, drag: 0.95, s: rnd(1, 2.4), life: 1, decay: rnd(0.02, 0.04), c: Math.random() < 0.5 ? '#fff' : col, trail: 2 }); }
          this.wave(tx, ty, col, 160, 0.5);
        }, delay * 1000);
      }
    },
    // ×20: everything is pulled into the centre, then detonates in a white-gold flash with turning light rays
    supernova(x, y, power = 1) {
      const R = Math.max(W, H) * 0.7;
      for (let i = 0; i < 160; i++) {
        const a = Math.random() * 6.283, r = rnd(R * 0.4, R);
        add({ x: x + Math.cos(a) * r, y: y + Math.sin(a) * r, vx: -Math.sin(a) * 3, vy: Math.cos(a) * 3, g: 0, drag: 0.9, home: [x, y, 0.012], s: rnd(1, 2.2), life: 1, decay: 0.026, c: pick(['#fff', '#fff1b8', '#9fd8ff']), trail: 3 });
      }
      effect(0.62, (k) => { // a core that swells as it feeds
        const r = 6 + k * k * 46, g = cx.createRadialGradient(x, y, 0, x, y, r * 2.4);
        g.addColorStop(0, '#fff'); g.addColorStop(0.35, 'rgba(255,230,160,.8)'); g.addColorStop(1, 'rgba(255,200,80,0)');
        cx.globalCompositeOperation = 'lighter'; cx.fillStyle = g; cx.beginPath(); cx.arc(x, y, r * 2.4, 0, 6.283); cx.fill();
      });
      setTimeout(() => {
        this.explode(x, y, 2 + power);
        this.rays(x, y, 1.8, 14, (i) => i % 2 ? 'rgba(255,241,184,' : 'rgba(255,201,77,');
      }, 620);
    },
    rays(x, y, dur, n, col) {
      const L = Math.hypot(W, H);
      effect(dur, (k, t) => {
        const a0 = t * 0.6, fade = k < 0.15 ? k / 0.15 : 1 - (k - 0.15) / 0.85;
        cx.globalCompositeOperation = 'lighter';
        for (let i = 0; i < n; i++) {
          const a = a0 + (i / n) * 6.283, w = 0.09;
          const g = cx.createLinearGradient(x, y, x + Math.cos(a) * L, y + Math.sin(a) * L);
          g.addColorStop(0, col(i) + (0.5 * fade) + ')'); g.addColorStop(1, col(i) + '0)');
          cx.fillStyle = g; cx.beginPath(); cx.moveTo(x, y);
          cx.lineTo(x + Math.cos(a - w) * L, y + Math.sin(a - w) * L); cx.lineTo(x + Math.cos(a + w) * L, y + Math.sin(a + w) * L); cx.fill();
        }
      });
    },
    // ×25: a spiral galaxy of pink, violet and blue stars turns around the centre, then flings itself apart
    galaxy(x, y, power = 1) {
      const cols = ['#ff7ad9', '#c49cff', '#5cc8ff', '#ffffff', '#ffd1f2'], arms = 3 + power;
      for (let i = 0; i < 260 + power * 80; i++) {
        const arm = i % arms, d = Math.random(), r = 12 + d * Math.min(W, H) * 0.42;
        add({ x, y, vx: 0, vy: 0, g: 0, drag: 0.985, s: rnd(1, 2.6) * (1.3 - d * 0.5), life: 1, decay: rnd(0.008, 0.012), c: pick(cols), kind: Math.random() < 0.3 ? 'star' : 'dot', vr: 0.2,
          orbit: { cx: x, cy: y, a: (arm / arms) * 6.283 + d * 3.4 + rnd(-0.25, 0.25), r, w: 0.11 - d * 0.06, dr: -0.08, tilt: 0.62, until: 66 + ((Math.random() * 10) | 0), fling: 1.3 } });
      }
      effect(1.6, (k) => { // a glowing core and nebula haze
        const a = Math.sin(k * Math.PI), r = Math.min(W, H) * 0.45;
        const g = cx.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, `rgba(255,240,255,${0.7 * a})`); g.addColorStop(0.2, `rgba(255,122,217,${0.3 * a})`); g.addColorStop(0.6, `rgba(120,90,255,${0.15 * a})`); g.addColorStop(1, 'rgba(60,40,160,0)');
        cx.globalCompositeOperation = 'lighter'; cx.fillStyle = g; cx.translate(x, y); cx.scale(1, 0.62); cx.beginPath(); cx.arc(0, 0, r, 0, 6.283); cx.fill();
      });
      setTimeout(() => this.wave(x, y, '#c49cff', Math.max(W, H) * 0.6, 0.9), 1100);
    },
    // ×30: shimmering aurora curtains ripple across the sky, under a field of twinkling stars
    aurora(power = 1) {
      const bands = [[150, 0], [175, 1.7], [280, 3.1], [130, 4.4]].slice(0, 2 + power);
      effect(2.6, (k, t) => {
        const fade = k < 0.25 ? k / 0.25 : k > 0.7 ? (1 - k) / 0.3 : 1;
        cx.globalCompositeOperation = 'lighter';
        bands.forEach(([hue, ph], b) => {
          const top = H * (0.08 + b * 0.07), hgt = H * 0.34;
          for (let xx = 0; xx <= W; xx += 8) {
            const wv = Math.sin(xx * 0.012 + t * 1.6 + ph) * 26 + Math.sin(xx * 0.031 - t * 2.3 + ph) * 12;
            const y0 = top + wv, g = cx.createLinearGradient(0, y0, 0, y0 + hgt);
            const al = fade * 0.32 * (0.6 + 0.4 * Math.sin(xx * 0.05 + t * 3 + b));
            g.addColorStop(0, `hsla(${hue},100%,70%,0)`); g.addColorStop(0.25, `hsla(${hue},100%,65%,${al})`); g.addColorStop(1, `hsla(${hue + 30},100%,55%,0)`);
            cx.fillStyle = g; cx.fillRect(xx, y0, 9, hgt);
          }
        });
      });
      for (let i = 0; i < 90 * power; i++) setTimeout(() => add({ x: rnd(0, W), y: rnd(0, H * 0.75), vx: 0, vy: rnd(-0.2, 0.1), g: 0, drag: 1, s: rnd(1, 2.8), life: 1, decay: rnd(0.01, 0.02), c: pick(['#fff', '#c4ffd9', '#b5e8ff', '#e2ccff']), kind: 'star', vr: 0.3 }), rnd(0, 1800));
      setTimeout(() => this.burst(W / 2, H * 0.42, 120, '#57e39b', 1.4, 0), 300);
    },
    // ×35: a wall of fire roars up from the bottom of the screen, throwing embers
    inferno(power = 1) {
      const FIRE = ['#fff6cf', '#ffe08a', '#ffb43b', '#ff7a2e', '#ff3d2e', '#8a1c1c'];
      let f = 0;
      const total = 95 + power * 20;
      const spawn = () => {
        if (++f > total) return;
        const strong = Math.sin((f / total) * Math.PI);
        for (let j = 0; j < 7 * power; j++) add({ x: rnd(-20, W + 20), y: H + 10, vx: rnd(-0.5, 0.5), vy: -rnd(4, 9) * (0.6 + strong), g: -0.02, drag: 0.97, s: rnd(9, 20), grow: 1.2,
          life: 1, decay: rnd(0.018, 0.03), cs: FIRE, kind: 'flame', wob: rnd(0, 6) });
        if (f % 2 === 0) add({ x: rnd(0, W), y: H, vx: rnd(-1, 1), vy: -rnd(4, 11), g: -0.01, drag: 0.985, s: rnd(1, 2.2), life: 1, decay: rnd(0.006, 0.012), cs: ['#fff1b8', '#ffc94d', '#ff7a2e'], wob: rnd(0, 6), trail: 2 });
        requestAnimationFrame(spawn);
      };
      spawn();
      effect(2.2, (k) => { // the heat glow along the bottom
        const a = Math.sin(k * Math.PI) * 0.6, g = cx.createLinearGradient(0, H, 0, H * 0.35);
        g.addColorStop(0, `rgba(255,90,30,${a})`); g.addColorStop(1, 'rgba(255,60,20,0)');
        cx.globalCompositeOperation = 'lighter'; cx.fillStyle = g; cx.fillRect(0, H * 0.35, W, H * 0.65);
      });
    },
    // ×40: a thunderstorm: bolt after bolt across the whole sky, and rain
    storm(x, y, power = 1) {
      this.lightning(x, y, 4 + power * 2, power + 1, { spread: 1.4, col: '#c49cff' });
      setTimeout(() => this.lightning(x, y, 2, power + 1, { col: '#9fd8ff' }), 500);
      for (let i = 0; i < 160 * power; i++) setTimeout(() => add({ x: rnd(-W * 0.2, W), y: -10, vx: 2.5, vy: rnd(14, 20), g: 0, drag: 1, s: 1.1, life: 1, decay: 0.02, c: 'rgba(170,200,255,.55)', trail: 1.4, glow: false }), rnd(0, 2000));
    },
    // ×45: meteors rain down at an angle and burst into fire where they land
    meteors(n = 20) {
      for (let i = 0; i < n; i++) setTimeout(() => {
        const x = rnd(W * 0.1, W * 1.5), sp = rnd(8, 13), floor = H * rnd(0.55, 0.95);
        add({ x, y: -30, vx: -sp * 0.55, vy: sp, g: 0.05, drag: 1, s: rnd(3, 5.5), life: 1, decay: 0.003, c: '#ffe08a', trail: 4, step: (p) => {
          add({ x: p.x, y: p.y, vx: rnd(-0.8, 0.8), vy: rnd(-1.5, -0.2), g: 0.03, drag: 0.95, s: rnd(1.5, 3.5), life: 0.8, decay: rnd(0.03, 0.05), cs: ['#fff1b8', '#ffb43b', '#ff5c2e', '#6a2a2a'] });
          if (p.y >= floor) {
            for (let j = 0; j < 26; j++) { const a = rnd(Math.PI * 1.05, Math.PI * 1.95), s2 = rnd(2, 7); add({ x: p.x, y: p.y, vx: Math.cos(a) * s2, vy: Math.sin(a) * s2, g: 0.25, drag: 0.97, s: rnd(1.4, 3), life: 1, decay: rnd(0.02, 0.035), cs: ['#fff6cf', '#ffc94d', '#ff7a2e', '#7a2a2a'], kind: Math.random() < 0.5 ? 'shard' : 'dot', rot: rnd(0, 6), vr: 0.3 }); }
            this.wave(p.x, p.y, '#ff9a3b', 70, 0.4);
            if (Math.random() < 0.4) { SFX.thud(); quake(1); }
            return false;
          }
        } }, true);
      }, i * 85 + rnd(0, 60));
    },
    // ×50: the legendary finale: rainbow rays, rainbow fireworks, comets from both sides, and a gold rain
    legend(x, y, power = 1) {
      this.rays(x, y, 3, 18, (i) => `hsla(${i * 20},100%,65%,`);
      this.explode(x, y, 4);
      for (let i = 0; i < 120; i++) { const a = (i / 120) * 6.283; add({ x, y, vx: Math.cos(a) * 9, vy: Math.sin(a) * 9, g: 0, drag: 0.94, s: 2.6, life: 1, decay: 0.018, c: hsl(i * 3), trail: 3 }); }
      setTimeout(() => this.fireworks(5 + power, true), 450);
      setTimeout(() => { this.comet(0, { cols: ['#ff7ad9', '#5cc8ff', '#57e39b', '#ffd75e'], size: 9 }); this.comet(1, { cols: ['#ffd75e', '#ff5c7a', '#c49cff'], size: 9 }); }, 900);
      setTimeout(() => { for (let i = 0; i < 200 * power; i++) add({ x: rnd(0, W), y: rnd(-H * 0.4, -10), vx: rnd(-0.5, 0.5), vy: rnd(1, 3), g: 0.02, drag: 0.99, s: rnd(1, 2.4), life: 1, decay: 0.004, c: pick(GOLD), kind: 'star', vr: 0.2 }); }, 1500);
      effect(3.2, (k, t) => { // a turning rainbow halo round the number
        const r = Math.min(W, H) * (0.22 + 0.05 * Math.sin(t * 3)), a = Math.sin(k * Math.PI);
        cx.globalCompositeOperation = 'lighter'; cx.lineWidth = 6; cx.globalAlpha = a * 0.8;
        for (let i = 0; i < 36; i++) { cx.strokeStyle = hsl(i * 10 + t * 200); cx.beginPath(); cx.arc(x, y, r, (i / 36) * 6.283 + t, ((i + 1) / 36) * 6.283 + t); cx.stroke(); }
      });
    },
    // ---------- streaks lost (see comboBreak) ----------
    // cracks race out from the number across the screen, hang there, then fade
    cracks(x, y, power = 1) {
      const lines = [];
      const n = 3 + power * 3, L = Math.hypot(W, H) * (0.25 + power * 0.22);
      for (let i = 0; i < n; i++) {
        const a0 = (i / n) * 6.283 + rnd(-0.3, 0.3), walk = (sx, sy, a, len, d) => {
          const pts = [[sx, sy]]; let px = sx, py = sy;
          const steps = Math.max(4, (len / 22) | 0);
          for (let s = 0; s < steps; s++) {
            a += rnd(-0.45, 0.45); px += Math.cos(a) * len / steps; py += Math.sin(a) * len / steps; pts.push([px, py]);
            if (d < 2 && Math.random() < 0.18) walk(px, py, a + rnd(-1, 1), len * rnd(0.25, 0.45), d + 1);
          }
          lines.push({ pts, w: d ? 1 : 2, d });
        };
        walk(x + Math.cos(a0) * 34, y + Math.sin(a0) * 22, a0, L * rnd(0.6, 1), 0);
      }
      const hold = 0.9 + power * 0.4;
      effect(hold + 0.6, (k, t) => {
        const grow = Math.min(1, t / 0.18), fade = t < hold ? 1 : 1 - (t - hold) / 0.6;
        cx.lineJoin = 'round'; cx.lineCap = 'round';
        for (const ln of lines) {
          const m = Math.max(2, Math.ceil(ln.pts.length * Math.min(1, grow * (ln.d ? 0.8 : 1) + (ln.d ? 0.2 : 0))));
          for (const [w, c, al] of [[ln.w + 3, 'rgba(0,0,0,.6)', 0.7], [ln.w, 'rgba(235,240,255,.95)', 1]]) {
            cx.globalAlpha = fade * al; cx.strokeStyle = c; cx.lineWidth = w;
            cx.beginPath(); for (let j = 0; j < m; j++) j ? cx.lineTo(ln.pts[j][0], ln.pts[j][1]) : cx.moveTo(ln.pts[j][0], ln.pts[j][1]); cx.stroke();
          }
        }
      });
      for (let i = 0; i < 18 * power; i++) { const a = rnd(0, 6.283), sp = rnd(1, 4); add({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 1, g: 0.3, drag: 0.98, s: rnd(1.5, 3.5), life: 1, decay: 0.015, c: pick(['#c9cdd8', '#8a8f9c', '#fff']), kind: 'shard', rot: rnd(0, 6), vr: rnd(-0.3, 0.3), glow: false }); }
    },
    // the number bursts into glass: pale shards that tumble down, glinting as they turn
    glass(x, y, power = 1) {
      for (let i = 0; i < 90 * power; i++) {
        const a = rnd(0, 6.283), sp = rnd(2, 10) * (0.8 + power * 0.2);
        add({ x: x + rnd(-50, 50), y: y + rnd(-25, 25), vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 3, g: 0.32, drag: 0.985, s: rnd(2.5, 8), life: 1, decay: rnd(0.008, 0.014),
          c: pick(['rgba(220,235,255,.85)', 'rgba(170,200,240,.7)', 'rgba(255,255,255,.95)', 'rgba(140,160,200,.6)']), kind: 'shard', rot: rnd(0, 6), vr: rnd(-0.35, 0.35), glow: false,
          step: (p) => { if (Math.random() < 0.02) add({ x: p.x, y: p.y, vx: 0, vy: 0, g: 0, drag: 1, s: rnd(2, 4), life: 0.5, decay: 0.05, c: '#fff', kind: 'star' }); } });
      }
      this.wave(x, y, 'rgba(220,235,255,.9)', Math.max(W, H) * 0.45, 0.5);
    },
    // the streak's colour is torn away and sucked into a black hole, which swallows the number and snaps shut
    blackhole(x, y) {
      const R = Math.max(W, H) * 0.55;
      for (let i = 0; i < 220; i++) {
        const a = rnd(0, 6.283), r = rnd(60, R);
        add({ x: x + Math.cos(a) * r, y: y + Math.sin(a) * r, vx: -Math.sin(a) * 4, vy: Math.cos(a) * 4, g: 0, drag: 0.93, home: [x, y, 0.01], s: rnd(1, 2.6), life: 1, decay: rnd(0.014, 0.022),
          c: pick(['#ffd75e', '#ff7ad9', '#c49cff', '#ffb43b', '#fff']), trail: 3, step: (p) => Math.hypot(p.x - x, p.y - y) > 10 });
      }
      effect(1.3, (k) => { // a dark disc with a thin bright rim, growing, then collapsing to a point
        const r = (k < 0.7 ? k / 0.7 : 1 - (k - 0.7) / 0.3 * 1) * 70 + 2;
        const g = cx.createRadialGradient(x, y, 0, x, y, r * 3);
        g.addColorStop(0, 'rgba(0,0,0,1)'); g.addColorStop(0.3, 'rgba(0,0,0,.95)'); g.addColorStop(0.36, 'rgba(255,200,140,.55)'); g.addColorStop(0.5, 'rgba(120,60,160,.25)'); g.addColorStop(1, 'rgba(0,0,0,0)');
        cx.fillStyle = g; cx.beginPath(); cx.arc(x, y, r * 3, 0, 6.283); cx.fill();
      });
      setTimeout(() => { // it snaps shut with a dull pulse
        this.wave(x, y, 'rgba(160,120,255,.8)', Math.max(W, H) * 0.5, 0.6);
        for (let i = 0; i < 40; i++) { const a = rnd(0, 6.283), sp = rnd(3, 9); add({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, g: 0, drag: 0.92, s: rnd(1, 2), life: 0.8, decay: 0.03, c: '#8a8f9c', glow: false }); }
      }, 1250);
    },
    // the number catches fire and crumbles: embers that cool to grey ash and drift down, under rising smoke
    ash(x, y) {
      let f = 0;
      const spawn = () => {
        if (++f > 70) return;
        for (let j = 0; j < 6; j++) add({ x: x + rnd(-90, 90), y: y + rnd(-25, 25), vx: rnd(-0.6, 0.6), vy: rnd(-2.5, -0.5), g: 0.04, drag: 0.97, s: rnd(1.5, 3.2), life: 1, decay: rnd(0.006, 0.011),
          cs: ['#fff1b8', '#ffb43b', '#ff5c2e', '#7a3a2a', '#5a5a62', '#45454c', '#3a3a40'], wob: rnd(0, 6), kind: Math.random() < 0.4 ? 'shard' : 'dot', rot: rnd(0, 6), vr: 0.05, glow: false });
        if (f % 3 === 0) add({ x: x + rnd(-70, 70), y: y + rnd(-10, 20), vx: rnd(-0.3, 0.3), vy: rnd(-1.6, -0.8), g: -0.01, drag: 0.99, s: rnd(10, 18), grow: 2.5, life: 1, decay: 0.008, c: 'rgba(70,70,80,.5)', kind: 'flame', glow: false });
        requestAnimationFrame(spawn);
      };
      spawn();
      effect(1.6, (k) => { // the last heat dying away under it
        const a = Math.sin(k * Math.PI) * 0.5 * (1 - k), g = cx.createRadialGradient(x, y, 0, x, y, 160);
        g.addColorStop(0, `rgba(255,110,40,${a})`); g.addColorStop(1, 'rgba(255,60,20,0)');
        cx.globalCompositeOperation = 'lighter'; cx.fillStyle = g; cx.beginPath(); cx.arc(x, y, 160, 0, 6.283); cx.fill();
      });
    },
    confetti(x, y, n) {
      for (let i = 0; i < n; i++) add({ x, y, vx: (Math.random() - 0.5) * 10, vy: Math.random() * 6 + 2, g: 0.12, drag: 0.985, s: 3 + Math.random() * 3,
        life: 1, decay: 0.006 + Math.random() * 0.006, c: pick(PAL), kind: 'rect', rot: Math.random() * 6, vr: (Math.random() - 0.5) * 0.3 });
    },
  };
})();

/* ---------- settings ---------- */
let shared = null;   // the deck file packed by Share this deck: {deck, file} (see shareUI)
// Which deck: all of them, one, or several (cfg.decks: an array while "Several decks" is chosen, ticked in the
// list under it; none ticked studies them all)
const SEVERAL = '\u0001several';
const several = () => Array.isArray(cfg.decks);
function fillDecks(names) {
  const sel = $('#sDeck'), picked = several() ? cfg.decks : [];
  const list = [...new Set([...(names || []), ...(cfg.deck ? [cfg.deck] : []), ...picked])].sort((a, b) => a.localeCompare(b));
  const multi = list.length > 1 || several();
  sel.innerHTML = '<option value="">All decks</option>' + list.map(() => '<option></option>').join('') + (multi ? '<option></option>' : '');
  list.forEach((n, i) => { sel.options[i + 1].value = n; sel.options[i + 1].textContent = n.replace(/::/g, ' › '); });
  if (multi) { const o = sel.options[list.length + 1]; o.value = SEVERAL; o.textContent = scopeDecks().length > 1 ? `${scopeDecks().length} decks` : 'Several decks…'; }
  sel.value = several() ? SEVERAL : cfg.deck;
  drawDeckMulti(list);
  topicsUI();
  shareUI();
}
function drawDeckMulti(list) {
  const box = $('#sDeckMulti');
  box.hidden = !several();
  if (box.hidden) { box.innerHTML = ''; return; }
  const picked = cfg.decks, under = (d) => picked.some((p) => d !== p && d.startsWith(p + '::'));
  box.innerHTML = list.map((d, i) => `<label class="tog${d.includes('::') ? ' sub' : ''}"><input type="checkbox" data-i="${i}"><span></span></label>`).join('')
    + `<p class="dnote">${picked.length > 1 ? (byDecks() ? 'Each deck you tick is a topic.' : 'Studying the decks you tick.') : 'Tick two or more decks. With none ticked you study them all.'}</p>`;
  box._list = list;
  box.querySelectorAll('input').forEach((inp) => {
    const d = list[+inp.dataset.i];
    inp.nextElementSibling.textContent = d.replace(/::/g, ' › ');
    inp.checked = picked.includes(d) || under(d); inp.disabled = under(d);   // inside a ticked deck: already in
  });
}
$('#sDeckMulti').onchange = (e) => {
  const inp = e.target.closest('input'); if (!inp || !several()) return;
  const d = $('#sDeckMulti')._list[+inp.dataset.i];
  cfg.decks = inp.checked ? [...cfg.decks.filter((x) => !x.startsWith(d + '::')), d] : cfg.decks.filter((x) => x !== d);
  saveCfg(); cardsDirty = true; SFX.pick(inp.checked);
  fillDecks(LS.get('decks', []));
};
// Topics come from: Topic:: tags, each deck, or whichever fits (decks when no card has a Topic:: tag)
function topicsUI() {
  $('#sTopicsFrom').value = ['tags', 'decks'].includes(cfg.topicsFrom) ? cfg.topicsFrom : 'auto';
  const hide = !!cfg.demo || !hasSource();
  $('#sTopicsRow').hidden = $('#sTopicsMsg').hidden = hide;
  if (hide) return;
  const names = (deckTopics || []).map(topicName), more = names.length > 4 ? ` and ${names.length - 4} more` : '';
  $('#sTopicsMsg').textContent = cardsDirty ? 'Changes when Settings closes.'
    : byDecks() ? `Each deck is a topic: ${names.slice(0, 4).join(', ')}${more}. Its subdecks are its lectures.`
    : (LS.get('tagList', []) || []).some((x) => TOPIC_TAG.test(x)) ? 'From the Topic::name tags on your cards, and lectures from Lecture:: tags.'
    : 'No topics yet: study more than one deck, or tag your cards Topic::name.';
}
$('#sTopicsFrom').onchange = (e) => { cfg.topicsFrom = e.target.value; saveCfg(); cardsDirty = true; topicsUI(); SFX.pick(); };
function openSheet(msg, cls) {
  $('#sUrl').value = cfg.url || (MOBILE ? '' : 'http://localhost:8765');
  $('#sKey').value = cfg.key; $('#sNew').value = cfg.newLimit; $('#sRev').value = cfg.revLimit;
  $('#sWeb').checked = cfg.ankiweb; $('#sSound').checked = cfg.sound; $('#sCardAudio').checked = cfg.cardAudio !== false; $('#sHap').checked = cfg.haptics; $('#sStreak').checked = streakFx(); $('#sWear').checked = !!cfg.wear; $('#sHapLv').value = VIB[cfg.hapLevel] ? cfg.hapLevel : 'medium'; $('#sHapRow').hidden = !cfg.haptics;
  $('#sMix').checked = cfg.mixNew !== false;
  $('#sFlip').checked = Reverse.on();
  $('#sSeason').checked = cfg.seasons !== false;
  FmtUI.settings();
  $('#sAhead').value = String(aheadN() + 1);
  renderMirrorUI();
  $('#sAutoEx').value = cfg.autoEx; $('#sSkipRead').checked = cfg.exSkipRead;
  $('#sSkipRow').hidden = cfg.autoEx === 'off';
  readSpeedUI();
  const m = $('#sMsg'); m.textContent = msg || ''; m.className = cls || '';
  shared = null; shareMsg();
  fillDecks(LS.get('decks', []));
  cardsDirty = false;
  $('#sheet').hidden = false; SyncUI.mode(''); SyncUI.draw();
  if (typeof SetFind !== 'undefined') SetFind.clear();
  // nothing set up yet, or something to fix: straight to where the cards come from; otherwise the list of pages
  showPage(!hasSource() || cls === 'err' || (onPhone() && !phoneCards && !cfg.demo) ? 'gCards' : '');
  $('#sheet .panel').scrollTop = 0;
  readSpeedUI();   // again, now Settings is showing, so the sample plays
  syncSourceUI();
  sumUI();
  if (hasSource() && !cfg.demo) anki('deckNames', {}, 4000).then((d) => { LS.set('decks', d); fillDecks(d); sumUI(); }).catch(() => {});
}
// Every setting saves the moment it changes. The ones that change which cards you get (deck, daily
// numbers, the Anki address) fetch the day's cards again when Settings closes.
let cardsDirty = false;
function closeSheet() {
  $('#sheet').hidden = true;
  if (readEx) readEx.stop();
  if (cardsDirty && hasSource() && !cfg.demo) {   // a sync already under way finishes first, then this one runs
    cardsDirty = false;
    settingsApply();
  }
}
// Anki's own daily limit still holds, so a bigger number here does nothing: say so rather than look broken
function limitMsg() {
  const p = LS.get('dayPlan', null), el = $('#sNewMsg');
  const most = p && p.day === ankiDay() && p.newLeft != null && p.unseen > p.newLeft ? p.intro + p.newLeft : Infinity;
  el.hidden = !!cfg.demo || onPhone() || cfg.newLimit <= most;
  if (!el.hidden) el.textContent = `Anki's own limit allows ${most} new card${most === 1 ? '' : 's'} today, so that's what you'll get. To have more, raise it in Anki's deck options.`;
}
// the one line under each group's name, saying how it's set
const THEME_NAMES = { lcd: 'LCD' };
function sumUI() {
  const sd = scopeDecks(), on = (b) => (b ? 'on' : 'off'), deckName = sd.length > 1 ? `${sd.length} decks` : sd.length ? sd[0].split('::').pop() : 'all decks';
  const phoneN = document.querySelectorAll('#sDecks .pdeck').length;
  $('#sumCards').textContent = cfg.demo ? 'Demo deck (your own cards are safe)'
    : onPhone() ? (phoneN ? `On this phone · ${phoneN === 1 ? '1 deck' : `${phoneN} decks`}` : 'On this phone · no decks yet')
    : cfg.url ? 'Anki on your computer' : 'Not set up yet';
  $('#sumDeck').textContent = cfg.demo ? 'Demo deck' : (deckName[0].toUpperCase() + deckName.slice(1)) + (hasSource() ? (byDecks() ? ' · each deck is a topic' : (LS.get('tagList', []) || []).some((x) => TOPIC_TAG.test(x)) ? ' · topics from tags' : '') : '');
  $('#sumOffline').textContent = cfg.mirror ? 'The whole deck is on this phone' : `Up to ${aheadN() + 1 === 7 ? '1 week' : `${(aheadN() + 1) / 7} weeks`} at a time`;
  $('#sumShare').textContent = 'Send yours, or add a friend’s';
  $('#sumFmt').textContent = FmtUI.sum();
  $('#shPick').hidden = $('#sDeck').options.length < 3;   // only one deck: nothing else to share
  $('#sumDaily').textContent = `${cfg.newLimit} new · up to ${cfg.revLimit} reviews`;
  limitMsg();
  $('#sumEx').textContent = { hard: 'Shown after Hard or Again', again: 'Shown after Again', off: 'Only when you tap Explain' }[cfg.autoEx] || '';
  const t = cfg.theme && THEMES[cfg.theme] ? cfg.theme : 'classic';
  $('#sumLook').textContent = THEME_NAMES[t] || t[0].toUpperCase() + t.slice(1);

  $('#sumFeel').textContent = `Sound ${on(cfg.sound)} · vibration ${cfg.haptics ? (VIB[cfg.hapLevel] ? cfg.hapLevel : 'medium') : 'off'}`;
  if (typeof remindSum === 'function') $('#sumRemind').textContent = remindSum();
  if (typeof backupSum === 'function') $('#sumBackup').textContent = backupSum();
}
for (const ev of ['change', 'input']) $('#sheet .panel').addEventListener(ev, () => { sumUI(); setTimeout(sumUI); });   // (again, for what a setting does a moment later)
$('#sheet .panel').addEventListener('click', (e) => { if (e.target.closest('button')) setTimeout(sumUI); });
/* The pages of Settings. Each row of the list is a <details>; opening one shows it alone, with its name at the top
   and an arrow back to the list, which is left scrolled where it was. '' is the list itself. */
let sPage = '', sListTop = 0;
const sPanel = $('#sheet .panel');
function showPage(id, tapped) {
  const from = sPage, on = id && $('#' + id);
  if (from === '' && id) sListTop = sPanel.scrollTop;
  sPage = id;
  for (const g of document.querySelectorAll('#sGroups .grp')) g.open = g === on;
  if (id) $('#sheet').dataset.page = id; else delete $('#sheet').dataset.page;
  $('#sBack').hidden = !id;
  $('#sHead h2').textContent = on ? on.querySelector('.gt b').textContent : 'Settings';
  sPanel.scrollTop = id ? 0 : from ? sListTop : 0;
  readSpeedUI();
  if (!tapped) return;   // opened by the app itself: no sound, and the keyboard's place is left alone
  SFX.pick(!!id); haptic(1);
  const to = id ? $('#sBack') : from && $('#' + from + ' > summary');
  if (to) to.focus({ preventScroll: true });
}
function openGroup(id) { showPage(id); }
$('#sGroups').addEventListener('click', (e) => {
  const s = e.target.closest('.grp > summary'); if (!s) return;
  e.preventDefault(); showPage(s.parentNode.id, true);
});
// anything else that opens or shuts one (the browser's own Find in page, say) lands on the right page too
for (const g of document.querySelectorAll('#sGroups .grp')) g.addEventListener('toggle', () => {
  if (g.open && sPage !== g.id) showPage(g.id);
  else if (!g.open && sPage === g.id && !document.querySelector('#sGroups .grp[open]')) showPage('');
});
$('#sBack').onclick = () => showPage('', true);
for (const b of document.querySelectorAll('#sGroups [data-go]')) b.onclick = () => showPage(b.dataset.go, true);
$('#gear').onclick = () => openSheet();
$('#status').onclick = () => { if (onPhone() || cfg.demo) { Load.asked = true; sync(true, true); } else if (cfg.url) { SyncUI.open(true); SFX.open(); } else openSheet(); };
$('#sheet .scrim').onclick = () => { closeSheet(); SFX.close(); };
$('#sClose').onclick = () => { closeSheet(); SFX.close(); };
// instant-apply toggles, no connection needed
$('#sSound').onchange = (e) => { cfg.sound = e.target.checked; saveCfg(); if (cfg.sound) SFX.pick(true); };
$('#sHap').onchange = (e) => { cfg.haptics = e.target.checked; saveCfg(); Hap.sync(); $('#sHapRow').hidden = !cfg.haptics; haptic(1); SFX.pick(e.target.checked); };
$('#sCardAudio').onchange = (e) => { cfg.cardAudio = e.target.checked; saveCfg(); if (!cfg.cardAudio) CardSound.stop(); SFX.pick(e.target.checked); };
$('#sStreak').onchange = (e) => { cfg.streakFx = e.target.checked; saveCfg(); showCombo(); SFX.pick(e.target.checked); };
$('#sHapLv').onchange = (e) => { cfg.hapLevel = e.target.value; saveCfg(); haptic(2); SFX.pick(); };
// "In words" reading speed: a slider, 0.5× to 2× normal, with a sample formula that plays at that speed
let readEx = null;
const readVal = (v) => Math.abs(v - 1) < 0.01 ? 'Normal' : `${v.toFixed(1)}×`;
$('#sReadSp').oninput = (e) => {
  const v = Read.speedOf(+e.target.value);
  cfg.readSpeed = v; $('#sReadVal').textContent = readVal(v);
  if (readEx) readEx.restart();
};
$('#sReadSp').onchange = () => { saveCfg(); SFX.pick(); };
// only worth showing once a card of yours has a written reading
function readSpeedUI() {
  const row = $('#sReadRow'), v = Read.speedOf(cfg.readSpeed);
  row.hidden = !Read.hasReadings();
  $('#sReadSp').value = v; $('#sReadVal').textContent = readVal(v);
  if (row.hidden || $('#sheet').hidden || !$('#gEx').open) { if (readEx) readEx.stop(); return; }
  if (!readEx) readEx = Read.sample($('#sReadEx'));
  if (!readEx.running) readEx.restart();   // already playing: leave it (opening the group calls this twice)
}
$('#sWeb').onchange = (e) => { cfg.ankiweb = e.target.checked; saveCfg(); SFX.pick(e.target.checked); };
$('#sAhead').onchange = (e) => {
  const more = +e.target.value > aheadN() + 1;
  cfg.aheadDays = +e.target.value; saveCfg(); cardsDirty = true;
  if (more && !online) toast('Saved · the extra days download when Anki is next reachable');
};
$('#sMirror').onchange = async (e) => {
  const box = e.target; SFX.pick(box.checked);
  if (box.checked) {
    if (!cfg.url) { box.checked = false; const m = $('#sMirMsg'); m.textContent = 'Connect to Anki first, then the whole deck can come to this phone.'; m.className = 'fine err'; return; }
    cfg.mirror = true; mirrorErr = null; saveCfg(); renderMirrorUI();
    Load.asked = true; return sync(true, true);
  }
  // off: everything answered here goes to Anki first, so nothing is lost
  box.disabled = true;
  try {
    if (await Mirror.ready()) await Mirror.sync({ url: cfg.url, key: cfg.key, scope: scopeDecks().join('\n'), pullCards: false, media: false });
  } catch (err) {
    box.disabled = false; box.checked = true;
    $('#sMirMsg').textContent = "Couldn't reach Anki to send what you studied here. It stays on the phone until Anki is open.";
    $('#sMirMsg').className = 'fine err'; return;
  }
  await Mirror.wipe();
  cfg.mirror = false; mirrorReady = false; mirrorWaiting = 0; mirrorKinds = null; saveCfg();
  box.disabled = false; renderMirrorUI();
  Load.asked = true; sync(true, true);
};
$('#sMix').onchange = (e) => { cfg.mixNew = e.target.checked; saveCfg(); SFX.pick(e.target.checked); settingsApply(); };
$('#sAutoEx').onchange = (e) => { cfg.autoEx = e.target.value; saveCfg(); SFX.pick(); $('#sSkipRow').hidden = cfg.autoEx === 'off'; };
// theme: applied at once; the <head> script re-applies it before the first paint on the next launch
// the colour each header looks (its paper texture averaged out), which is also --bar in themes.css (#sbar)
const THEMES = { classic: '#0a0a0d', paper: '#e6dfcf', print: '#f1eee7', terminal: '#0d0c0a', graphite: '#121315', chalk: '#5a3d26', blueprint: '#163a6b', riso: '#e7e3dc', letterpress: '#e5decf', status: '#04060f', lcd: '#2c2f2a', cork: '#6e4a2a' };
function applyTheme(t) {
  if (!THEMES[t]) t = 'classic';
  const root = document.documentElement;
  if (t === 'classic') root.removeAttribute('data-theme'); else root.dataset.theme = t;
  if (typeof Tint !== 'undefined') Tint.draw();   // the iPhone's status bar (tint.js)
  SFX.theme(t);
  for (const b of document.querySelectorAll('#sTheme button')) b.setAttribute('aria-checked', b.dataset.theme === t);
  if (document.body) Ink.redo();       // and colours written on the cards are checked against it
  if (document.body) rethemeImgs();   // card diagrams take the new theme's colours
  if (document.body) Season.draw();
  if (typeof refit === 'function') refit(0);   // each theme has its own type size, so size the card for it
  if (document.body && !$('#sheet').hidden) sumUI();
}
applyTheme(cfg.theme);
for (const b of document.querySelectorAll('#sTheme button')) b.onclick = () => { cfg.theme = b.dataset.theme; saveCfg(); applyTheme(cfg.theme); SFX.sample(); haptic(1); };
$('#sWear').onchange = (e) => { cfg.wear = e.target.checked; saveCfg(); if (cur) render(); SFX.pick(e.target.checked); };
$('#sFlip').onchange = (e) => { cfg.flip = e.target.checked; saveCfg(); if (!cfg.flip) Reverse.clear(); SFX.pick(e.target.checked); };
$('#sSeason').onchange = (e) => { cfg.seasons = e.target.checked; saveCfg(); Season.draw(); SFX.pick(e.target.checked); };
$('#sSkipRead').onchange = (e) => { cfg.exSkipRead = e.target.checked; saveCfg(); SFX.pick(e.target.checked); };

// deck and daily numbers: saved as you change them, and the cards are fetched again when Settings closes
const numIn = (el, min, max, dflt) => { const v = Math.round(+el.value); return Number.isFinite(v) && el.value !== '' ? Math.min(max, Math.max(min, v)) : dflt; };
function cardsChanged() {
  const next = { deck: $('#sDeck').value === SEVERAL ? '' : $('#sDeck').value, newLimit: numIn($('#sNew'), 0, 9999, cfg.newLimit), revLimit: numIn($('#sRev'), 1, 99999, cfg.revLimit) };
  if (next.deck === cfg.deck && next.newLimit === cfg.newLimit && next.revLimit === cfg.revLimit) return;
  Object.assign(cfg, next); saveCfg(); cardsDirty = true; shareUI();
}
$('#sDeck').onchange = () => {
  const v = $('#sDeck').value;
  if (v === SEVERAL && !several()) { cfg.decks = cfg.deck ? [cfg.deck] : []; cfg.deck = ''; saveCfg(); cardsDirty = true; }
  else if (v !== SEVERAL && several()) { cfg.decks = null; saveCfg(); cardsDirty = true; }
  cardsChanged(); fillDecks(LS.get('decks', [])); SFX.pick();
};
for (const id of ['#sNew', '#sRev']) { $(id).oninput = cardsChanged; $(id).onchange = () => { cardsChanged(); const el = $(id); el.value = id === '#sNew' ? cfg.newLimit : cfg.revLimit; }; }
// the Anki address and password save as you type; Connect checks them and loads the cards straight away
$('#sUrl').oninput = $('#sKey').oninput = () => { cfg.url = $('#sUrl').value.trim(); cfg.key = $('#sKey').value.trim(); saveCfg(); cardsDirty = true; };
$('#sSave').onclick = async () => {
  const url = $('#sUrl').value.trim();
  Object.assign(cfg, { url, key: $('#sKey').value.trim() });
  cardsChanged();
  if (cfg.demo) await exitDemo(true);
  saveCfg();                         // settings are always saved, even offline
  const m = $('#sMsg'); m.className = ''; m.textContent = url ? 'Connecting…' : '';
  if (!url) { m.className = 'err'; m.textContent = "Type your computer's Anki address first."; return; }
  try {
    const v = await anki('version', {}, 5000);
    m.className = 'ok'; m.textContent = `Connected (AnkiConnect v${v}).`;
    cardsDirty = false; Load.asked = true;
    $('#sheet .panel').scrollTop = 0;
    for (let i = 0; syncing && i < 100; i++) await new Promise((r) => setTimeout(r, 100));   // one already under way finishes first
    await sync(true, true);
    if (syncErr) m.textContent = ''; else closeSheet();   // what went wrong is in the sync box
  } catch (e) {
    m.className = 'err'; $('#sheet .panel').scrollTop = 0;
    m.textContent = 'Saved, but not connected. ' + SyncUI.explain(e).join(' ');
  }
};
$('#sDemo').onclick = () => (cfg.demo ? exitDemo() : startDemo());

/* ---------- where the cards come from: Anki on a computer, or decks on this phone ---------- */
// Switching reloads the app, so nothing from one leaks into the other. Each keeps its own deck choice,
// topic and learn-by dates (cfg.bySrc), and its own cards, answers and stats (see nsKey).
const SRC_CFG = ['deck', 'decks', 'topicsFrom', 'topic', 'lecture', 'learnBy', 'pTopics', 'pLectures'];
const SRC_BLANK = { deck: '', decks: null, topicsFrom: 'auto', topic: '', lecture: '', learnBy: {}, pTopics: [], pLectures: [] };
function syncSourceUI() {
  const phone = onPhone();
  for (const b of $('#sSrc').children) { const on = b.dataset.src === cfg.source; b.classList.toggle('on', on); b.setAttribute('aria-checked', on); }
  $('#sPhone').hidden = !phone; $('#sAnki').hidden = $('#gOffline').hidden = $('#sWebRow').hidden = phone;
  $('#sSave').textContent = 'Connect';
  if (phone) drawPhoneDecks();
  shareUI();
}
function sourceTexts() {
  const phone = onPhone();
  $('#repNote').textContent = phone ? 'Saved as a tag on the card. Tap again to undo.' : 'Tagged in Anki so it can be fixed later. Tap again to undo.';
  $('#pNote').textContent = phone ? "Extra practice that doesn't count: it never changes when your cards are due."
    : "Extra practice that doesn't count: your answers stay on this phone and are never sent to Anki.";
}
sourceTexts();
async function switchSource(src, after) {
  if (src === cfg.source) return;
  if (!cfg.demo) {
    // answers still held back for undo go first, so none are left behind in the deck you're leaving
    if (queue.length || tagQueue.length || ExStore.count()) await Promise.race([sync(false, true), new Promise((r) => setTimeout(r, 4000))]);
    await persist(); await IDB.set('ahead', ahead);
  }
  const mine = {}; for (const k of SRC_CFG) mine[k] = cfg[k];
  cfg.bySrc = { ...(cfg.bySrc || {}), [cfg.source]: JSON.parse(JSON.stringify(mine)) };
  Object.assign(cfg, JSON.parse(JSON.stringify({ ...SRC_BLANK, ...((cfg.bySrc || {})[src] || {}) })));
  cfg.source = src; cfg.demo = false; saveCfg();
  try { sessionStorage.setItem('fc.after', JSON.stringify(after || { sheet: true })); } catch {}
  location.reload();
}
for (const b of $('#sSrc').children) b.onclick = () => { if (b.dataset.src === cfg.source) return; SFX.pick(true); haptic(1); switchSource(b.dataset.src); };

const escD = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
async function drawPhoneDecks() {
  const box = $('#sDecks');
  let list = [];
  try { list = await Local.decks(); } catch (e) { console.warn('phone decks', e); }
  phoneCards = list.reduce((n, d) => n + d.cards, 0);
  box.innerHTML = list.length
    ? list.map((d, i) => `<div class="pdeck"><div><b>${escD(d.name.replace(/::/g, ' › '))}</b><small>${d.cards.toLocaleString('en-GB')} card${d.cards === 1 ? '' : 's'}${d.due ? ` · ${d.due} due` : ''}${d.fresh ? ` · ${d.fresh} new` : ''}</small></div><button type="button" class="ghost" data-i="${i}">Remove</button></div>`).join('')
    : '<p class="muted pnone">No decks on this phone yet.</p>';
  box._list = list;
  $('#sImport').textContent = list.length ? 'Import another deck' : 'Import a deck file';
  $('#sRestore').hidden = !!list.length;
  shareUI();
}
// Remove takes two taps, so a stray one can't delete a deck and its progress.
$('#sDecks').onclick = async (e) => {
  const b = e.target.closest('button[data-i]'); if (!b) return;
  const d = $('#sDecks')._list[+b.dataset.i]; if (!d) return;
  if (!b.classList.contains('sure')) {
    b.classList.add('sure'); b.textContent = 'Tap to remove'; haptic(1); SFX.pick(false);
    setTimeout(() => { if (b.isConnected) { b.classList.remove('sure'); b.textContent = 'Remove'; } }, 3500);
    return;
  }
  b.disabled = true;
  await Local.removeDeck(d.name);
  for (const c of Object.values(mistakes.cards)) if (c.deck === d.name || (c.deck || '').startsWith(d.name + '::')) dropMistake(c.id);
  if (cfg.deck && (cfg.deck === d.name || cfg.deck.startsWith(d.name + '::'))) { cfg.deck = ''; saveCfg(); }
  if (several()) { cfg.decks = cfg.decks.filter((x) => x !== d.name && !x.startsWith(d.name + '::')); saveCfg(); }
  await drawPhoneDecks();
  const names = await anki('deckNames').catch(() => []); LS.set('decks', names); fillDecks(names);
  const m = $('#sMsg'); m.className = ''; m.textContent = `Removed ${d.name}.`;
  haptic(2); SFX.suspend();
  if (onPhone() && !cfg.demo) {
    if (!phoneCards) { deck = []; ahead = []; queue = []; history = []; cur = null; doneCount = 0; total = 0; await persist(); saveAhead(true); render(true); }
    else sync(true, true);
  }
};
$('#sImport').onclick = () => $('#sFile').click();
$('#sFile').onchange = (e) => {
  const file = e.target.files && e.target.files[0]; e.target.value = '';
  if (file) importDeck(file);
};
// Adds a deck file to the phone. `check` goes over what's in it first (decks from a link: qrshare.js). True if it worked.
async function importDeck(file, check) {
  const m = $('#sMsg'), btn = $('#sImport');
  btn.disabled = true; m.className = '';
  const say = (t) => { m.textContent = t; };
  try {
    const parsed = await Apkg.read(file, say);
    if (check) await check(parsed);
    say(`Saving ${parsed.cards.length.toLocaleString('en-GB')} cards…`);
    const r = await Local.merge(parsed);
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});   // ask the browser to keep it
    const name = r.decks.length === 1 ? `“${r.decks[0]}”` : `${r.decks.length} decks`;
    const msg = (r.addedCards ? `Added ${r.addedCards.toLocaleString('en-GB')} card${r.addedCards === 1 ? '' : 's'}` : 'No new cards')
      + (r.keptCards ? `${r.addedCards ? ', and' : ','} updated ${r.keptCards.toLocaleString('en-GB')} you already had` : '') + ` from ${name}.`
      + (parsed.skipped ? ` ${parsed.skipped} image occlusion note${parsed.skipped === 1 ? ' was' : 's were'} left out (they only work in Anki).` : '');
    haptic(2); SFX.pick(true);
    if (!onPhone()) { await switchSource('phone', { toast: msg }); return true; }
    if (cfg.demo) await exitDemo(true);
    m.className = 'ok'; m.textContent = msg;
    await drawPhoneDecks();
    const names = await anki('deckNames').catch(() => []); LS.set('decks', names); fillDecks(names);
    await sync(true, true);
    return true;
  } catch (err) {
    console.warn('import failed', err);
    m.className = 'err'; m.textContent = (err && err.message) || "Couldn't import that file.";
    haptic(2);
    return false;
  } finally { btn.disabled = false; }
}
/* ---------- sharing a deck with a friend (share.js) ---------- */
// Two taps: the first packs the deck chosen above (which can take a while with lots of pictures), the second
// opens the share sheet, which iOS only allows straight from a tap. Changing the deck starts again.
const SHARE_NOTE = 'Sends the cards, explanations, pictures and sounds as one file. Your progress stays here.';
function shareMsg(t = SHARE_NOTE, cls = '') { const m = $('#shMsg'); m.textContent = t; m.className = 'muted fine' + (cls ? ' ' + cls : ''); }
const shareDeck = () => ($('#sDeck').value === SEVERAL ? '' : $('#sDeck').value);   // several decks: all of them
function shareUI() {
  const box = $('#sShareBox'), b = $('#sShare'), d = shareDeck();
  box.hidden = !!cfg.demo || !hasSource() || (onPhone() && !phoneCards);
  if (b.disabled) return;   // still packing
  if (shared && shared.deck !== d) { shared = null; shareMsg(); }
  b.className = shared ? 'primary' : 'ghost';
  b.textContent = shared ? `Send “${shared.file.name}”` : d ? `Share “${d.split('::').pop()}”` : 'Share all decks';
  if (typeof QrShare !== 'undefined') QrShare.draw(d);
}
$('#sDeck').addEventListener('change', shareUI);
const fileSize = (n) => (n < 1e6 ? `${Math.max(1, Math.round(n / 1e3))} KB` : `${(n / 1e6).toFixed(1)} MB`);
$('#sShare').onclick = async () => {
  const b = $('#sShare'), d = shareDeck(), n = (x) => x.toLocaleString('en-GB');
  if (shared && shared.deck === d) {
    try {
      const r = await Share.send(shared.file, d);
      if (r === 'shared') { shareMsg('Sent. Your friend opens the file with Flow Cards: Settings → Card source → On this phone → Import a deck file.', 'ok'); haptic(2); SFX.pick(true); }
      else if (r === 'downloaded') shareMsg(`Saved ${shared.file.name}. Send it to your friend, who imports it in Settings → Card source → On this phone.`, 'ok');
    } catch (e) { console.warn('share failed', e); shareMsg("Couldn't open the share sheet. " + ((e && e.message) || ''), 'err'); }
    return;
  }
  b.disabled = true; b.textContent = 'Packing…'; haptic(1); SFX.pick(true);
  try {
    const r = await Share.build(d, (t, i, of) => shareMsg(of ? `${t} ${n(i)} of ${n(of)}` : t));
    shared = { deck: d, file: r.file, cards: r.cards };
    const bits = [`${n(r.cards)} card${r.cards === 1 ? '' : 's'}`];
    if (r.explained) bits.push(`${n(r.explained)} explanation${r.explained === 1 ? '' : 's'}`);
    if (r.pictures) bits.push(`${n(r.pictures)} picture${r.pictures === 1 ? '' : 's'}`);
    shareMsg(`Ready: ${bits.join(', ')} (${fileSize(r.file.size)}).${r.missing ? ` ${r.missing} picture${r.missing === 1 ? " couldn't" : "s couldn't"} be found.` : ''} Send the file with AirDrop, Messages or anything else, or make a QR code: that puts a copy online for 30 days for anyone with the code.`, 'ok');
    haptic(2);
  } catch (e) {
    console.warn('pack failed', e);
    shareMsg((e && e.message && !/fetch|abort/i.test(e.message)) ? e.message : (onPhone() ? "Couldn't pack this deck." : "Couldn't reach Anki to pack this deck. Check it's open, then try again."), 'err');
  } finally { b.disabled = false; shareUI(); }
};
function startDemo() {
  if (practice) endPractice();
  if (!cfg.demo) { persist(); saveAhead(true); }   // save your real deck as it is before the demo replaces it in memory
  cfg.demo = true; document.body.classList.add('demo'); syncDemoBtn();
  // a spread of histories, so the demo shows worn cards and Status's card names
  deck = DEMO.map((c, i) => ({ topic: null, ex: null, reps: [130, 30, 70, 2, 90, 160][i % 6], lapses: [0, 1, 4, 0, 7, 0][i % 6], ivl: [45, 6, 9, 3, 2, 200][i % 6],
    ...c, id: i + 1, deck: 'Demo', isNew: false, next: ['1m', '2d', '4d', '9d'] }));
  setEcho([]);
  queue = []; history = []; cur = null; doneCount = 0; combo = 0; total = deck.length; online = false; showDone.shown = false;
  closeSheet(); render(true); showCombo(); updateUndo(); setStatus();
  toast('Demo deck · tap Exit demo to go back');
}
const syncDemoBtn = () => { $('#sDemo').textContent = cfg.demo ? 'Exit demo deck' : 'Try demo deck'; shareUI(); if (typeof backupUI === 'function') backupUI(); };
// Back to your own deck: reload everything the demo kept in memory from what's saved on the phone.
async function loadSaved() {
  deck = ((await IDB.get('deck')) || []).filter((c) => c.deck !== 'Demo');   // drop demo cards older versions saved
  queue = (await IDB.get('queue')) || [];
  tagQueue = (await IDB.get('tags')) || [];
  await ExStore.load();
  ahead = ((await IDB.get('ahead')) || []).filter((c) => c.deck !== 'Demo');
  bench = (await IDB.get('bench')) || [];
  mistakes = (await IDB.get('mistakes')) || { day: '', cards: {} };
  echo = LS.get('echo', { day: '', ids: [] }); warm = LS.get('warm', { left: WARM, at: 0 });
  const meta = (await IDB.get('meta')) || {};
  doneCount = meta.doneCount || 0; total = meta.total || deck.length; combo = meta.combo || 0;
  stats = LS.get('stats', {}); records = LS.get('records', {}); appTime = LS.get('appTime', {}); Season.draw();
  if (rollStats()) { doneCount = 0; total = deck.length; }
}
async function exitDemo(fromSettings) {
  if (!cfg.demo) return;
  if (practice) { practice = null; document.body.classList.remove('practice'); }
  cfg.demo = false; document.body.classList.remove('demo'); syncDemoBtn();
  history = []; cur = null; online = false; showDone.shown = false; lastFetch = 0;
  await loadSaved();
  releaseAhead();
  render(true); showCombo(); updateUndo(); setStatus(); haptic(1);
  if (fromSettings === true) return;   // Connect carries on from here with the new settings
  closeSheet();
  if (onPhone() && !phoneCards) openSheet('Import a deck to start studying on this phone.');
  else if (hasSource()) sync(true, true);
  else openSheet('Connect to Anki on your computer to load your own deck.');
}
$('#demoExit').onclick = () => exitDemo();
$('#refresh').onclick = () => practice ? startPractice(practice.topics)
  : (cfg.topic && deck.length) ? setTopic('') : cfg.demo ? startDemo() : (Load.asked = true, sync(true, true));

const DEMO = [
  { q: 'In the <code>grep</code> command, what do the <code>-i</code> and <code>-v</code> flags do?', a: '<code>-i</code> makes the search case-insensitive, and <code>-v</code> prints only the lines that do <b>not</b> match.', topic: 'SoftwareTools',
    gl: [['-i', 'Short for `--ignore-case`'], ['-v', 'Short for `--invert-match`']] },
  { q: 'Write a C function returning the larger of two ints.', a: '<code>int max(int a, int b) {<br>&nbsp;&nbsp;return a &gt; b ? a : b; // ternary<br>}</code>', topic: 'C',
    ex: '<p>The conditional operator <code>a &gt; b ? a : b</code> picks one of two values, so the whole body is one <code>return</code>.</p><pre>int m = max(3, 7);   // 7\nprintf("%d\\n", m);</pre>' },
  { q: 'Define <code>map</code> recursively.', a: '<code>map :: (a -&gt; b) -&gt; [a] -&gt; [b]<br>map _ [] = []<br>map f (x:xs) = f x : map f xs</code>', topic: 'Haskell',
    ex: '<p>Empty list in, empty list out. Otherwise apply <code>f</code> to the head and <code>map</code> the tail.</p><pre>map (*2) [1,2,3]   -- [2,4,6]\nmap show [True]    -- ["True"]</pre>' },
  { q: 'Capital of Australia?', a: 'Canberra', topic: 'Geography' },
  { q: 'Big-O of binary search?', a: '<b>O(log n)</b>', topic: 'C', ex: "<p>Each comparison <b>halves</b> the part of the array still in play: n → n/2 → n/4 → … → 1. The number of halvings is log₂ n.</p><p>For a million items that's about 20 steps.</p><p><b>Requirement:</b> the array must already be sorted.</p>" },
  { q: 'Who proposed the multi-store model of memory?', a: 'Atkinson &amp; Shiffrin (1968)', topic: 'Psychology' },
  { q: 'H₂O is the chemical formula for…', a: 'Water' },
  { q: 'The powerhouse of the cell', a: 'Mitochondria' },
  { q: 'Longest river in the world?', a: 'The Nile (≈6,650 km)<br><small>Amazon is close behind</small>', topic: 'Geography' },
  { q: 'What does HTTP stand for?', a: 'HyperText Transfer Protocol', topic: 'SoftwareTools', ivl: 30 },
  { q: 'Capacity of short-term memory (Miller)?', a: '7 ± 2 items', topic: 'Psychology' },
  { q: 'In probability, what is the density function of X ~ Uniform(a, b)?', a: 'f<sub>X</sub>(s) = 1/(b − a) for a &lt; s &lt; b, and 0 otherwise.', topic: 'Maths',
    rd: [{ s: 'q', p: [['X', 'X'], [' ~ ', 'is a random number spread'], ['Uniform(a, b)', 'evenly between a and b']] },
      { s: 'a', p: [['f<sub>X</sub>(s)', 'The density of X at the point s'], [' = ', 'is'], ['1/(b − a)', '1 divided by the width of the range (b − a)'],
        [' for a < s < b', 'whenever s lies between a and b,'], [', and 0 otherwise', 'and 0 everywhere else'], ['.', '']] }] },
  { q: 'Derivative of sin(x)?', a: 'cos(x)', topic: 'Maths' },
  { q: 'Smallest prime number?', a: '2', topic: 'Maths' },
  { q: 'Capital of Canada?', a: 'Ottawa', topic: 'Geography' },
  { q: 'A stack is LIFO or FIFO?', a: 'LIFO — last in, first out', topic: 'C', ex: '<p><b>LIFO</b>: last in, first out, like a stack of plates. You add to the top and take from the top.</p><p>A <b>queue</b> is the FIFO one, like a line at a shop.</p>' },
  { q: 'Speed of light (approx.)?', a: '3 × 10⁸ m/s' },
  { q: 'Who wrote "1984"?', a: 'George Orwell' },
  { q: 'Binary for 10?', a: '1010', topic: 'Architecture' },
  { q: 'Largest planet?', a: 'Jupiter' },
  { q: 'Capital of Japan?', a: 'Tokyo', topic: 'Geography' },
  { q: 'What is a closure?', a: 'A function bundled with references to its surrounding scope', topic: 'Haskell' },
  { q: 'Milgram studied…', a: 'Obedience to authority', topic: 'Psychology' },
  { q: 'Chemical symbol for gold?', a: 'Au' },
];

/* ---------- boot ---------- */
(async function boot() {
  // the scripts after this one may still be arriving (a slow signal), and drawing a card needs them
  if (document.readyState === 'loading') await new Promise((r) => document.addEventListener('DOMContentLoaded', r, { once: true }));
  let after = null;
  try { after = JSON.parse(sessionStorage.getItem('fc.after') || 'null'); sessionStorage.removeItem('fc.after'); } catch {}
  if (after && after.toast) setTimeout(() => toast(after.toast), 400);
  await loadSaved();
  glAll = (await IDB.get('gl')) || {};
  rdAll = (await IDB.get('rd')) || {};
  releaseAhead();
  // back on the card that was on screen when the app last left, flipped if it was
  const was = LS.get('onScreen', null), at = was ? deck.findIndex((c) => c.id === was.id) : -1;
  if (at >= 0 && inTopic(deck[at])) { deck.unshift(...deck.splice(at, 1)); if (was.revealed || !newSession()) pin = deck[0]; }   // (a new session warms up first)
  render(true); showCombo();
  if (was && was.revealed && cur && cur.id === was.id && curEl) { curEl.classList.add('revealed'); revealedUI(curEl, cur); }
  if (onPhone()) {
    phoneCards = await Local.count();
    if (!phoneCards) { render(true); return openSheet('Import a deck to start studying on this phone. No computer needed.'); }
    if (after && after.sheet) openSheet('Now using the decks on this phone.', 'ok');
    return sync(true, true);
  }
  if (cfg.mirror) { mirrorReady = await Mirror.ready(); await mirrorCount(); setStatus(); }
  if (after && after.sheet && cfg.url) openSheet('Now using Anki on your computer.', 'ok');
  if (!cfg.url) {
    if (!MOBILE) { // first run on desktop: try localhost silently
      cfg.url = 'http://localhost:8765';
      try { await anki('version', {}, 2500); saveCfg(); return sync(true, true); } catch { if (cfg.url !== 'http://localhost:8765') return; cfg.url = ''; }   // (an address set meanwhile stays)
    }
    return openSheet('Connect to Anki on your computer, or try the demo deck.');
  }
  sync(true, true, !cur);   // (nothing to study yet, like the first launch of a day: pick it from the whole deck here before looking for Anki)
})();

// Graded and then the app left the screen moments later: that was the swipe up to go home (or into the app
// switcher), not an answer. iOS can report leaving late, so look back 1.5 s, and listen to every signal it
// may send first (blur, pagehide, visibilitychange). Runs before anything is sent to Anki.
function takeBackIfLeaving() {
  if (Date.now() - lastAnswerAt < 1500 && history.length) { lastAnswerAt = 0; undo(); }
}
// Remember the card on screen (and whether it was flipped) whenever the app leaves, so coming back to a page
// that reloaded meanwhile (an update installing, or iOS clearing the app from memory) shows that same card.
function saveOnScreen() {
  if (cfg.demo) return;   // the demo never touches your real deck
  LS.set('onScreen', cur && !practice ? { id: cur.id, revealed: !!(curEl && curEl.classList.contains('revealed')) } : null);
}
addEventListener('blur', takeBackIfLeaving);
addEventListener('pagehide', () => { takeBackIfLeaving(); saveOnScreen(); });
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') { takeBackIfLeaving(); saveOnScreen(); }
  if (cfg.demo) return;
  if (document.visibilityState === 'visible') {
    if (releaseAhead() && !practice) { render(!cur); setStatus(); }
    startSession();
    sync(Date.now() - lastFetch > 5 * 60e3 || !deck.length);
  }
  else { persist(); saveAhead(true); if (queue.length) flush(true).catch(() => {}); flushTags().catch(() => {}); }  // leaving the app: push everything
});
addEventListener('online', () => sync(!deck.length));
// (with the whole deck on the phone, answers and changes wait in the copy instead of the queue)
setInterval(() => { if ((queue.length || tagQueue.length || ExStore.count() || LS.get('refetchDue', false) || (mirrorWaiting && !online)) && document.visibilityState === 'visible' && Date.now() > retryAt) sync(false); }, 60000);

// Home-screen apps on iOS resume instead of reloading, so they can run an old version for days.
// Check for an update whenever the app comes back, and reload into it as soon as it's installed.
if ('serviceWorker' in navigator) {
  const hadController = !!navigator.serviceWorker.controller;
  let reloading = false;
  navigator.serviceWorker.register('sw.js').then((reg) => {
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); });
  }).catch(() => {});
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || reloading) return;
    reloading = true; persist(); saveOnScreen(); setTimeout(() => location.reload(), 300);
  });
}
