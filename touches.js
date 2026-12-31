/* Two small touches on a card. Loaded before app.js; LS, cfg and the rest are read only when called.

   FirstTry: a new card answered Good or Easy the very first time gets a tiny "1st" in its footer the next time it
   comes up in review, and only that time. Kept on the phone as {cardId: day}, so it works with Anki out of reach
   and survives a sync rebuilding the cards.

   Nudge: 30 seconds on one card without revealing it, and the key words in its question start to glow faintly
   (they open a hint when tapped). Only time actually looking at the card counts: not with the app in the
   background, and not with a sheet open over it. */
const FirstTry = (() => {
  const KEY = 'firstTry', MAX = 1000;
  const all = () => LS.get(KEY, {});
  // Anki's own review count is 1 by now at most: any more and the card has already come up again somewhere else
  const has = (c) => !!c && !cfg.demo && !practice && !c.isNew && (c.reps || 0) <= 1 && c.id in all();
  // called for every real answer; returns what undo needs to put things back
  function answered(c, ease) {
    const m = all(), was = m[c.id], first = c.isNew && !c.reps && !c.repeat && ease >= 3;
    if (!first && was === undefined) return null;
    if (first) m[c.id] = ankiDay(); else delete m[c.id];
    const ids = Object.keys(m);
    if (ids.length > MAX) for (const id of ids.sort((a, b) => (m[a] < m[b] ? -1 : 1)).slice(0, ids.length - MAX)) delete m[id];
    LS.set(KEY, m);
    return { id: c.id, was };
  }
  function undo(h) {
    if (!h) return;
    const m = all(); if (h.was === undefined) delete m[h.id]; else m[h.id] = h.was;
    LS.set(KEY, m);
  }
  function mark(el, c) {
    if (!has(c)) return;
    const s = document.createElement('span');
    s.className = 'ft'; s.textContent = '1st'; s.setAttribute('role', 'img'); s.setAttribute('aria-label', 'Right first time');
    el.querySelector('.foot').prepend(s);
  }
  return { has, answered, undo, mark };
})();

const Nudge = (() => {
  const AFTER = 30;   // seconds
  let key = '', secs = 0, done = false;
  const covered = () => ['#sheet', '#ex', '#topics', '#stats', '#report', '#edit', '#recap'].some((s) => !$(s).hidden) || Zoom.isOpen;
  function tick() {
    if (!cur || !curEl || document.hidden) return;
    const k = `${cur.id}/${shownAt}`;   // each showing of a card starts afresh; a redraw of the same one doesn't
    if (k !== key) { key = k; secs = 0; done = false; }
    if (curEl.classList.contains('revealed')) done = true;
    if (done) return curEl.classList.remove('stuck');
    if (covered()) return;
    if (++secs >= AFTER) curEl.classList.add('stuck');
  }
  // a key word was opened, so the hint has been found
  function found() { done = true; if (curEl) curEl.classList.remove('stuck'); }
  document.addEventListener('DOMContentLoaded', () => setInterval(tick, 1000));   // (the cards' own script is still on its way on a slow signal)
  return { tick, found, AFTER };
})();
