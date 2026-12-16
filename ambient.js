/* Night shift and wear and tear: two quiet touches each theme takes in its own way (ambient.css).

   Night shift: late at night (10 pm to 5 am) <html data-night> turns each theme's lamp on: a desk lamp on Paper,
   green phosphor on Terminal, the backlight on LCD... Only the room around the words changes: the text keeps its
   colours (or swaps to ones at least as readable), and nothing is ever hidden or locked.

   Wear and tear: every answer given while a theme is on is counted for that theme (LS 'wear'), and the theme
   ages with it: <html data-wear="1|2|3"> after 150 / 500 / 1500 answers. The marks sit in the card's margins
   and backgrounds (a coffee ring on Paper, pin holes in Cork's board), never on top of the words.
   The first time this runs, the theme you're on is credited with every answer the phone has counted so far.

   Both can be turned off in Settings → Look. Loaded before app.js; LS/cfg/appTime are read only when called. */
const Ambient = (() => {
  const LEVELS = [150, 500, 1500];
  const NIGHT_FROM = 22, NIGHT_TO = 5;
  let forced = { night: null, wear: null };   // previews and tests: Ambient.force({ night: true, wear: 3 })
  let store = null;

  const theme = () => (cfg.theme && THEMES[cfg.theme] ? cfg.theme : 'classic');
  const load = () => {
    if (store) return store;
    store = LS.get('wear', null);
    if (!store || typeof store !== 'object' || !store.t) {
      // credit the theme in use with the answers already given, so a theme you've lived in looks it from day one
      let seen = 0;
      try { for (const d of Object.values(appTime || {})) seen += (d && d[1]) || 0; } catch {}
      store = { t: { [theme()]: seen } };
      if (!cfg.demo) LS.set('wear', store);
    }
    return store;
  };
  const uses = (t = theme()) => load().t[t] || 0;
  const levelOf = (n) => LEVELS.filter((x) => n >= x).length;
  const isNight = (d = new Date()) => { const h = d.getHours(); return h >= NIGHT_FROM || h < NIGHT_TO; };

  function apply() {
    const root = document.documentElement;
    const night = forced.night ?? (cfg.nightShift !== false && isNight());
    const wear = forced.wear ?? (cfg.wear !== false ? levelOf(uses()) : 0);
    if (night) root.dataset.night = ''; else delete root.dataset.night;
    if (wear) root.dataset.wear = wear; else delete root.dataset.wear;
  }
  // one answer (n = 1) or an undone one (n = -1) on the theme in use
  function count(n = 1) {
    if (cfg.demo) return;
    const s = load(), t = theme();
    s.t[t] = Math.max(0, (s.t[t] || 0) + n);
    LS.set('wear', s);
    apply();
  }
  // Settings line: how used the current theme is
  function describe() {
    const n = uses(), lv = levelOf(n);
    const word = ['Brand new', 'Lightly used', 'Well used', 'Much loved'][lv];
    const next = LEVELS[lv];
    return `${word} · ${n.toLocaleString()} answer${n === 1 ? '' : 's'} on this theme` + (next ? ` (more wear at ${next.toLocaleString()})` : '');
  }
  function force(o = {}) { forced = { night: o.night ?? null, wear: o.wear ?? null }; apply(); }

  // the clock crosses 10 pm or 5 am while the app is open, or it comes back from the background
  setInterval(apply, 60e3);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') apply(); });

  return { apply, count, uses, levelOf, isNight, describe, force, LEVELS };
})();
