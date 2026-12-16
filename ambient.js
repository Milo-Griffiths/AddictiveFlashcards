/* Night shift and wear and tear: two touches each theme takes in its own way (ambient.css).

   Night shift: late at night (10 pm to 5 am) <html data-night> turns each theme's lamp on: a desk lamp on Paper,
   green phosphor on Terminal, the backlight on LCD... Only the room around the words changes: the text keeps its
   colours (or swaps to ones at least as readable), and nothing is ever hidden or locked.

   Wear and tear: each card ages with the number of times you've reviewed it (Anki's review count, `reps`).
   makeCard sets <article class="card" data-wear="1|2|3"> from 5 / 12 / 25 reviews: a crease and a stain first,
   then frayed edges and pin holes, then a torn corner. The marks stay in the card's margins and background,
   never on top of the words.

   Both can be turned off in Settings → Look. Loaded before app.js; cfg is read only when called. */
const Ambient = (() => {
  const LEVELS = [5, 12, 25];
  const NIGHT_FROM = 22, NIGHT_TO = 5;
  let forced = { night: null, wear: null };   // previews and tests: Ambient.force({ night: true, wear: 3 })

  const levelOf = (n) => LEVELS.filter((x) => n >= x).length;
  const isNight = (d = new Date()) => { const h = d.getHours(); return h >= NIGHT_FROM || h < NIGHT_TO; };
  // how worn this card looks (0 = fresh)
  const wearOf = (c) => forced.wear ?? (cfg.wear !== false && c ? levelOf(c.reps || 0) : 0);

  function apply() {
    const night = forced.night ?? (cfg.nightShift !== false && isNight());
    if (night) document.documentElement.dataset.night = ''; else delete document.documentElement.dataset.night;
  }
  function force(o = {}) { forced = { night: o.night ?? null, wear: o.wear ?? null }; apply(); }

  // the clock crosses 10 pm or 5 am while the app is open, or it comes back from the background
  setInterval(apply, 60e3);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') apply(); });

  return { apply, wearOf, levelOf, isNight, force, LEVELS };
})();
