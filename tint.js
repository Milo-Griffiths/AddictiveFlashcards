'use strict';
/* The colour of the iPhone's status bar. iOS takes it from the frontmost solid, full-width fixed element at the top edge,
   so #sbar is one that is always in front of everything, holding exactly the colour the top of the page has right now:
   the theme's header (--bar), under the dimming of every sheet that's open, one on top of another. It paints nothing
   itself (background-clip: text on an empty element: style.css), it only has a colour for iOS to read.
   iOS keeps an old colour until the element's shape changes, so each new colour comes with a one pixel nudge. */
const Tint = (() => {
  const bar = document.getElementById('sbar'), root = document.documentElement;
  const LAYERS = ['stats', 'sheet', 'topics', 'ex', 'report', 'edit', 'recap', 'zoom', 'scan'];
  const rgba = (c) => { const m = (c || '').match(/[\d.]+/g); return m && m.length >= 3 ? [+m[0], +m[1], +m[2], m[3] == null ? 1 : +m[3]] : [0, 0, 0, 0]; };
  const over = (a, b) => a.slice(0, 3).map((v, i) => v * a[3] + b[i] * (1 - a[3]));
  let now = '', nudge = 0;
  function colour() {
    const cs = getComputedStyle(root), hex = cs.getPropertyValue('--bar').trim();
    const base = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    let c = base;
    if (document.body.classList.contains('drained')) {   // a big streak lost: the header greys for a moment too (style.css)
      const l = 0.213 * c[0] + 0.715 * c[1] + 0.072 * c[2]; c = c.map((v) => (v * 0.08 + l * 0.92) * 0.75);
    }
    // bottom to top, as they're stacked (z-index, then order in the page)
    const open = LAYERS.map((id) => document.getElementById(id)).filter((el) => el && !el.hidden)
      .map((el) => [+getComputedStyle(el).zIndex || 0, el]).sort((a, b) => a[0] - b[0] || (a[1].compareDocumentPosition(b[1]) & 4 ? -1 : 1));
    for (const [, el] of open) {
      if (el.id === 'recap') { c = base; continue; }   // a page of its own, with the header's colour
      if (el.id === 'scan') { c = [0, 0, 0]; continue; }
      const s = el.querySelector(':scope > .scrim, :scope > .zscrim');
      if (s) c = over(rgba(getComputedStyle(s).backgroundColor), c);
    }
    return '#' + c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
  }
  function draw() {
    const c = colour(); if (c === now) return;
    now = c; bar.style.backgroundColor = c;
    // a fresh tag, because iOS ignores a change to the old one (Android's status bar follows it too)
    const old = document.querySelector('meta[name=theme-color]'), m = document.createElement('meta');
    m.name = 'theme-color'; m.content = c; if (old) old.remove(); document.head.appendChild(m);
    bar.classList.add('nudge'); cancelAnimationFrame(nudge);
    nudge = requestAnimationFrame(() => { nudge = requestAnimationFrame(() => bar.classList.remove('nudge')); });
  }
  const watch = new MutationObserver(draw);
  for (const id of LAYERS) { const el = document.getElementById(id); if (el) watch.observe(el, { attributes: true, attributeFilter: ['hidden', 'class'] }); }
  watch.observe(document.body, { attributes: true, attributeFilter: ['class'] });
  watch.observe(root, { attributes: true, attributeFilter: ['data-theme'] });
  addEventListener('pageshow', () => { now = ''; draw(); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { now = ''; draw(); } });
  draw();
  return { draw, colour };
})();
