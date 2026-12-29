'use strict';
/* The colour of the iPhone's status bar, and the dimming behind a sheet, moving as one.
   iOS paints the strip behind the clock itself, in the colour of the frontmost solid, full-width fixed element at the
   top edge. #sbar is one that is always in front of everything, holding the colour the top of the page has: the theme's
   header (--bar) under the dimming of every sheet that's open, one on top of another. It paints nothing itself
   (background-clip: text on an empty element: style.css), it only has a colour for iOS to read.
   How iOS follows it (WebKit: WKColorExtensionView, Page::updateFixedContainerEdges):
   - it only looks again when a fixed element comes or goes, so each new colour comes with one that does (`poke`);
   - it then fades from the last colour to the new one over 0.1 s, whatever the page is doing.
   Left to that, the strip runs on its own clock and visibly drifts from the dimming. So the dimming is moved here,
   frame by frame, and the strip is given the colour of the next frame each time: iOS starts each fade from the last
   colour given, which is then exactly what the page shows. A closing sheet leaves its dimming behind to fade out. */
const Tint = (() => {
  const bar = document.getElementById('sbar'), root = document.documentElement, $id = (id) => document.getElementById(id);
  const DIM = ['stats', 'sheet', 'topics', 'ex', 'report', 'edit'], LAYERS = [...DIM, 'recap', 'zoom', 'scan'];   // DIM: the ones with a .scrim moved here
  const IN = 220, OUT = 180, ease = (p) => p * (2 - p);
  const rgba = (c) => { const m = (c || '').match(/[\d.]+/g); return m && m.length >= 3 ? [+m[0], +m[1], +m[2], m[3] == null ? 1 : +m[3]] : [0, 0, 0, 0]; };
  const over = (a, k, b) => a.slice(0, 3).map((v, i) => v * a[3] * k + b[i] * (1 - a[3] * k));
  const poker = document.createElement('i'); poker.style.cssText = 'position:fixed;left:0;bottom:0;width:0;height:0;pointer-events:none;display:none'; poker.setAttribute('aria-hidden', 'true');
  document.body.append(poker);
  const poke = () => { poker.style.display = poker.style.display ? '' : 'none'; };

  // each sheet's dimming: how far in it is (k, 0 to 1), and where it's going
  const dims = new Map();
  for (const id of DIM) { const el = $id(id); if (el) dims.set(el, { el, scrim: el.querySelector(':scope > .scrim'), open: !el.hidden, k: el.hidden ? 0 : 1, from: 0, t0: 0, moving: false, ghost: null }); }
  const at = (d, t) => { if (!d.moving) return d.k; const p = d.t0 ? Math.min(1, Math.max(0, (t - d.t0) / (d.open ? IN : OUT))) : 0; return d.from + ((d.open ? 1 : 0) - d.from) * ease(p); };

  // the colour at the top of the page; ahead: at that moment instead of now
  function colour(ahead = null) {
    const hex = getComputedStyle(root).getPropertyValue('--bar').trim();
    const base = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    let c = base;
    if (document.body.classList.contains('drained')) {   // a big streak lost: the header greys for a moment too (style.css)
      const l = 0.213 * c[0] + 0.715 * c[1] + 0.072 * c[2]; c = c.map((v) => (v * 0.08 + l * 0.92) * 0.75);
    }
    // bottom to top, as they're stacked (z-index, then order in the page)
    const open = LAYERS.map($id).filter((el) => el && (!el.hidden || (dims.get(el) || {}).ghost))
      .map((el) => [+getComputedStyle((dims.get(el) || {}).ghost || el).zIndex || 0, el]).sort((a, b) => a[0] - b[0] || (a[1].compareDocumentPosition(b[1]) & 4 ? -1 : 1));
    for (const [, el] of open) {
      if (el.id === 'recap') { c = base; continue; }   // a page of its own, with the header's colour
      if (el.id === 'scan') { c = [0, 0, 0]; continue; }
      const d = dims.get(el), s = d ? d.ghost || d.scrim : el.querySelector(':scope > .zscrim');
      if (s) { const cs = getComputedStyle(s); c = over(rgba(cs.backgroundColor), d ? (ahead == null ? d.k : at(d, ahead)) : +cs.opacity, c); }
    }
    return '#' + c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
  }

  let now = '', meta = '';
  function set(c) { if (c === now) return; now = c; bar.style.backgroundColor = c; poke(); }
  // Android's status bar follows the theme-color tag: a fresh one, because iOS ignores a change to the old one
  function tag(c) {
    if (c === meta) return; meta = c;
    const old = document.querySelector('meta[name=theme-color]'), m = document.createElement('meta');
    m.name = 'theme-color'; m.content = c; if (old) old.remove(); document.head.appendChild(m);
  }

  let raf = 0, last = 0;
  const zoomOpen = () => { const z = $id('zoom'); return !!z && !z.hidden; };   // (zoom.js fades and drags its own backdrop)
  function frame(t) {
    raf = 0;
    const step = last && t - last < 60 ? Math.max(8, t - last) : 16.7; last = t;
    let more = zoomOpen();
    for (const d of dims.values()) if (d.moving) {
      if (!d.t0) d.t0 = t;   // from the first frame drawn, so a slow start doesn't skip any of it
      d.k = at(d, t); (d.ghost || d.scrim).style.opacity = d.k;
      if (t - d.t0 >= (d.open ? IN : OUT)) { d.moving = false; if (d.ghost) { d.ghost.remove(); d.ghost = null; } d.scrim.style.opacity = ''; } else more = true;
    }
    set(colour(t + step));
    if (more) raf = requestAnimationFrame(frame); else last = 0;
  }
  const run = () => { if (!raf) raf = requestAnimationFrame(frame); };

  function changed() {
    const shut = [], opened = [];
    for (const d of dims.values()) { const o = !d.el.hidden; if (o !== d.open) { d.open = o; (o ? opened : shut).push(d); } }
    // one sheet in place of another: the dimming stays as it is
    const handed = shut.length && opened.length ? Math.max(...shut.map((d) => d.k)) : 0;
    for (const d of shut) {
      if (handed || d.k <= 0) { d.k = 0; d.moving = false; d.scrim.style.opacity = ''; continue; }
      const g = d.ghost = document.createElement('div');
      g.className = 'dimout'; g.setAttribute('aria-hidden', 'true');
      g.style.cssText = `z-index:${getComputedStyle(d.el).zIndex};opacity:${d.k}`; d.el.before(g);
      Object.assign(d, { from: d.k, t0: 0, moving: true });
    }
    for (const d of opened) {
      const from = Math.max(d.ghost ? d.k : 0, handed);
      if (d.ghost) { d.ghost.remove(); d.ghost = null; }
      Object.assign(d, { k: from, from, t0: 0, moving: from < 1 }); d.scrim.style.opacity = from < 1 ? from : '';
    }
    tag(colour(Infinity));
    if (zoomOpen() || [...dims.values()].some((d) => d.moving)) run(); else set(colour());
  }
  function draw() { tag(colour(Infinity)); if (!raf) set(colour()); }
  const watch = new MutationObserver(changed);
  for (const id of LAYERS) { const el = $id(id); if (el) watch.observe(el, { attributes: true, attributeFilter: ['hidden', 'class'] }); }
  watch.observe(document.body, { attributes: true, attributeFilter: ['class'] });
  watch.observe(root, { attributes: true, attributeFilter: ['data-theme'] });
  const again = () => { now = meta = ''; draw(); };
  addEventListener('pageshow', again);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') again(); });
  draw();
  return { draw, colour };
})();
