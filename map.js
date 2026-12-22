'use strict';
/* Lecture map: the Map tab of the topics sheet. One tile per lecture, grouped by topic. A tile fills from the
   bottom as its cards are learned (out of their first learning steps) and gets darker the more of them you keep
   missing. Tapping one studies the whole lecture (studyLecture in app.js). Loaded after app.js.

   What it draws is kept on the phone (IDB 'lmap': the card ids, not just counts) and saved after syncs, so the map
   works with no connection, even if it was never opened with one. Answers still waiting on the phone are added on
   top, so it keeps up while you study offline. */
const LecMap = (() => {
  const DAYS = 30, DAY = 864e5;
  const box = $('#mapPick');
  let data = null, busy = null, starting = false;

  // which decks and topics a saved map was made for: after a change of deck it's no use
  const sig = () => JSON.stringify([scopeQ(), deckTopics]);

  /* ---------- data: {at, sig, lecs: {key: [card ids]}, learned: [ids], miss: {id: [days with an Again]}} ---------- */
  async function gather() {
    const s = sig(), live = `${scopeSp()}-is:suspended`;
    const keys = lectureKeys(await anki('getTags', {}, 8000));
    // the phone's own search can't look for Again alone, so it gives every card answered lately
    const queries = [`${live} is:review`, `${live} rated:${DAYS}${onLocal() ? '' : ':1'}`, ...keys.map((k) => `${live} ${lecQ(k)}`)];
    const [learned, rated, ...ids] = (await anki('multi', { actions: queries.map((query) => ({ action: 'findCards', params: { query } })) }, 30000)).map(resIds);
    const lecs = {}, mine = new Set();
    keys.forEach((k, i) => { if (ids[i].length) { lecs[k] = ids[i]; for (const id of ids[i]) mine.add(id); } });
    const ask = rated.filter((id) => mine.has(id)), miss = {}, from = Date.now() - DAYS * DAY;
    const logs = ask.length ? await anki('getReviewsOfCards', { cards: ask.map(String) }, 30000) : {};
    for (const [id, list] of Object.entries(logs || {})) {
      const days = [...new Set(list.filter((r) => r.ease === 1 && r.id >= from).map((r) => ankiDay(r.id)))];
      if (days.length) miss[id] = days;
    }
    return { at: Date.now(), sig: s, lecs, learned: learned.filter((id) => mine.has(id)), miss };
  }
  // The latest map from Anki (or the decks on this phone), kept for offline. Asked for twice at once, it's worked out once.
  function refresh() {
    return busy || (busy = gather().then(async (d) => {
      if (d.sig !== sig()) return;                             // the deck was changed meanwhile
      data = d; await IDB.set('lmap', d);
    }).finally(() => { busy = null; }));
  }
  async function saved() {
    const d = await IDB.get('lmap');
    if (d && d.sig === sig()) return d;
    // never saved: the lecture cards kept for studying offline (cacheLectures) still say what's learned
    const lc = Object.values((await IDB.get('lcache')) || {}).filter((c) => c.lec && inScope(c.deck || ''));
    if (!lc.length) return null;
    const lecs = {};
    for (const c of lc) (lecs[c.lec] || (lecs[c.lec] = [])).push(c.id);
    return { at: 0, sig: sig(), lecs, learned: lc.filter((c) => c.phase === 'review' || c.phase === 'relearn').map((c) => c.id), miss: {} };
  }
  // after a sync, so the map is there offline
  async function save() {
    if (cfg.demo || onLocal() || !hasSource() || (data && data.sig === sig() && Date.now() - data.at < 10 * 60e3)) return;
    try { await refresh(); } catch (e) { console.warn('could not save the lecture map', e); }
  }

  // one row per lecture: how many cards, how many learned, how many you keep missing (Again on 2+ days of the last 30)
  function rows(d) {
    const learned = new Set(d.learned), miss = new Map(), gone = new Set(), oldest = ankiDay(Date.now() - DAYS * DAY);
    for (const [id, days] of Object.entries(d.miss)) miss.set(+id, new Set(days.filter((x) => x >= oldest)));
    for (const a of queue) {                                   // answers Anki hasn't had yet
      if (a.suspend) { gone.add(a.cardId); continue; }
      if (a.ease >= 3) learned.add(a.cardId);
      if (a.ease === 1) { if (!miss.has(a.cardId)) miss.set(a.cardId, new Set()); miss.get(a.cardId).add(ankiDay(a.t)); }
    }
    return Object.entries(d.lecs).map(([k, all]) => {
      const ids = all.filter((id) => !gone.has(id));
      return { k, t: lecTopic(k), total: ids.length, learned: ids.filter((id) => learned.has(id)).length,
        missed: ids.filter((id) => miss.has(id) && miss.get(id).size > 1).length };
    }).filter((r) => r.total);
  }
  // how dark a tile is, 0 to 3, by the share of its cards you keep missing
  const shade = (r) => { const s = r.missed / r.total; return !r.missed ? 0 : s < 0.08 ? 1 : s < 0.2 ? 2 : 3; };

  /* ---------- drawing ---------- */
  function tile(r) {
    const n = lecNum(r.k), num = n < 999 ? `L${n}` : '';
    const say = `${num ? `Lecture ${n}, ` : ''}${lecTitle(r.k)}: ${r.learned} of ${r.total} learned${r.missed ? `, ${r.missed} you keep missing` : ''}. Study it`;
    return `<button type="button" class="lmt" data-lec="${esc2(r.k)}" data-shade="${shade(r)}" aria-label="${esc2(say)}" style="--f:${r.learned / r.total}">
      <i></i><span class="lmh"><b>${num}</b><small>${r.learned}/${r.total}</small></span><span class="lmn">${esc2(lecTitle(r.k))}</span>
      <small class="lmm">${r.missed ? `${r.missed} missed` : ''}</small></button>`;
  }
  function draw(fresh) {
    if (starting) return;
    const list = data ? rows(data) : [];
    if (!list.length) {
      box.innerHTML = `<p class="muted">${cfg.demo ? "The demo cards don't belong to lectures, so there's no map of them."
        : !hasSource() ? 'Connect to Anki in Settings to see your lectures.'
        : busy ? 'Reading your lectures…'
        : data ? 'Lectures appear here once your cards have Lecture:: tags, or your topic decks have decks inside them.'
        : "Can't reach Anki right now. The map is kept on this phone after the next sync."}</p>`;
      return;
    }
    const topics = [...new Set(list.map((r) => r.t))].sort(topicOrder);
    box.innerHTML = `<div class="lmkey"><span><i class="lmk"></i>Fills as you learn it</span><span><i class="lmk dark"></i>Darker where you keep missing cards</span></div>`
      + topics.map((t) => {
        const l = list.filter((r) => r.t === t).sort((a, b) => byLec(a.k, b.k)), sum = (f) => l.reduce((n, r) => n + r[f], 0);
        return `<section><p class="lechead">${esc2(topicName(t))} <span>· ${sum('learned')} of ${sum('total')} learned</span></p><div class="lmgrid">${l.map(tile).join('')}</div></section>`;
      }).join('')
      + `<p class="muted lmnote">Tap a lecture to study all of it. Missed means Again on two or more days in the last ${DAYS}.</p>`;
    box.classList.toggle('in', !!fresh);
  }
  const showing = () => !box.hidden && !$('#topics').hidden;
  // the Map tab was opened: what's kept on the phone at once, then the latest
  async function open() {
    if (cfg.demo) { data = null; draw(); return; }
    if (!data || data.sig !== sig()) data = await saved();
    const p = hasSource() ? refresh() : Promise.resolve();
    draw(true);
    try { await p; } catch (e) { console.warn('lecture map: showing the saved one', e); }
    if (showing()) draw(false);
  }
  box.addEventListener('click', async (e) => {
    const b = e.target.closest('.lmt');
    if (!b || starting) return;
    starting = true; b.classList.add('busy');
    try { await studyLecture(b.dataset.lec, b.querySelector('.lmn')); } finally { starting = false; b.classList.remove('busy'); }
  });
  return { open, save, draw, rows: () => (data ? rows(data) : []) };
})();
