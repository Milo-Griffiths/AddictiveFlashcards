/* Theme seasons: over a term, each theme's page slowly gathers small details of its own as your reviews add up.
   Chalk gets dust and smudges, Cork spare pins and scraps, Terminal a log of your past days, Blueprint pencil notes...
   It is only for the feel: nothing is locked, counted or announced.
   - The total comes from appTime (the phone's own record of each day's answers), so it needs no Anki and no network.
   - Each theme has a list of marks in order. Mark i starts at STEPS[i] reviews and fades in over the next stretch,
     so nothing ever pops into view.
   - Marks stay in the strip round the card (16px each side, and under it), never behind the words: Chalk's and
     Blueprint's cards are see-through. The layer (#season) is under the cards and takes no taps.
   Settings → Look turns it off. Loaded before app.js; cfg and appTime are read only when called. */
const Season = (() => {
  const STEPS = [100, 250, 450, 750, 1100, 1600, 2200, 3000, 4000, 5200, 6600, 8200];
  const SIDE = 16, UNDER = 28;   // the page left showing beside and below the card (.card in style.css)
  let forced = null, drawn = '';
  const total = () => forced ?? Object.values(appTime || {}).reduce((n, d) => n + ((d && d[1]) || 0), 0);
  // how far in mark i is, 0 to 1
  const inkOf = (i, n) => {
    const from = STEPS[i], to = STEPS[i + 1] || from * 1.25;
    return Math.max(0, Math.min(1, (n - from) / (to - from)));
  };
  const f = (n) => +n.toFixed(1);
  const rng = (h) => () => {   // mulberry32: the same marks in the same places every time
    h = (h + 0x6d2b79f5) | 0; let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  // ---- drawing helpers: each returns SVG ----
  const line = (d, c, w = 1, o = 1) => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" opacity="${o}"/>`;
  const dot = (x, y, r, c, o = 1) => `<circle cx="${f(x)}" cy="${f(y)}" r="${f(r)}" fill="${c}" opacity="${f(o * 100) / 100}"/>`;
  const at = (x, y, s, rot = 0) => `<g transform="translate(${f(x)} ${f(y)}) rotate(${rot})">${s}</g>`;
  const text = (s, c, px) => `<text fill="${c}" font-size="${px}">${s}</text>`;
  const soft = (x, y, rx, ry, c, o) => `<radialGradient id="sg${f(x)}-${f(y)}"><stop offset="0" stop-color="${c}" stop-opacity="${o}"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></radialGradient><ellipse cx="${f(x)}" cy="${f(y)}" rx="${rx}" ry="${ry}" fill="url(#sg${f(x)}-${f(y)})"/>`;
  // specks scattered over a box
  const specks = (r, n, x, y, w, h, c, lo = .4, hi = 1.1, o = .5) => Array.from({ length: n }, () => dot(x + r() * w, y + r() * h, lo + r() * (hi - lo), c, o * (.4 + r() * .6))).join('');

  /* Every theme: (g) => up to 12 marks, first to last. g = { w, h: the page under the header; r: random numbers;
     L, R: the middle of each side strip; low: a line below the card and the card waiting under it } */
  const MARKS = {
    classic: ({ w, h, r, L, R, low }) => {   // far-off stars
      const star = (x, y, s) => dot(x, y, s, '#ffc94d', .5) + dot(x, y, s * 3, '#ffc94d', .07);
      const spots = [[R, .22, .9], [L, .68, .8], [R, .81, .7], [L, .31, 1], [R, .52, .7], [L, .9, .8], [R, .36, .8], [L, .12, .7]];
      return [...spots.map(([x, y, s]) => star(x + (r() - .5) * 7, h * y, s)),
        star(w * .3, low, .8), star(w * .72, low + 2, .9), star(w * .52, low - 1, .7), specks(r, 9, 8, low - 3, w - 16, 7, '#ffe6ae', .3, .6, .5)];
    },
    paper: ({ w, h, r, L, R, low }) => {   // pencil tallies in the margin
      const tally = (x, y, n) => at(x, y, Array.from({ length: Math.min(4, n) }, (_, i) => line(`M${f(-4 + r())} ${f(i * 3.2)} L${f(3.4 + r())} ${f(i * 3.2 + r() - .5)}`, '#4a4a52', .9, .38)).join('') + (n > 4 ? line('M-3.5 11.5 L3.5 -2', '#4a4a52', .9, .38) : ''));
      return [tally(L, h * .2, 5), tally(L, h * .2 + 20, 5), tally(L, h * .2 + 40, 3), soft(w - 4, h * .78, 13, 40, '#4a4a52', .13),
        tally(R, h * .34, 5), tally(R, h * .34 + 20, 5), specks(r, 5, 3, h * .7, 10, 60, '#1d2740', .5, 1, .4), tally(L, h * .56, 5), tally(L, h * .56 + 20, 4),
        soft(w * .24, low + 2, 46, 7, '#4a4a52', .14), line(`M${f(w * .6)} ${low} q12 -3 24 0 t24 0 t20 -1`, '#4a4a52', .9, .28), tally(R, h * .62, 5)];
    },
    print: ({ w, h, r, L, R, low }) => {   // a printer's proof: crop marks, register crosses, colour patches, stray ink
      const cross = (x, y) => at(x, y, `<circle r="3.2" fill="none" stroke="#111" stroke-width=".6" opacity=".4"/>` + line('M-5.5 0H5.5M0 -5.5V5.5', '#111', .6, .4));
      const patch = (x, y, c) => `<rect x="${f(x - 2.5)}" y="${f(y)}" width="5" height="5" fill="${c}" opacity=".38"/>`;
      return [cross(L, h * .5), line(`M3 ${f(h - 7)}h7M7 ${f(h - 10)}v7`, '#111', .7, .4), patch(L, h * .7, '#0091c8'), patch(L, h * .7 + 7, '#d5207e'), patch(L, h * .7 + 14, '#e8c400'), patch(L, h * .7 + 21, '#111'),
        line(`M${w - 10} ${f(h - 7)}h7M${w - 7} ${f(h - 10)}v7`, '#111', .7, .4), specks(r, 6, 2, h * .2, 11, 70, '#111', .4, .8, .4), cross(w * .5, low),
        specks(r, 8, w * .15, low - 2, w * .25, 6, '#e0301e', .4, .8, .4), at(L + 2, h * .4, text('PROOF', '#1118', 6.5), -90), specks(r, 6, 2, h * .82, 11, 60, '#111', .4, .8, .4)];
    },
    terminal: ({ h, L, R, log }) => {   // your past days, newest first, up the sides like a scrolled-off log
      const col = (x, y, i) => (log[i] ? at(x + 2.5, y, text(log[i], 'rgba(255,176,0,.3)', 7.5), -90) : '');
      const gap = h / Math.max(1, Math.min(6, Math.floor((h - 14) / 100)));   // each line is about 90px long
      return Array.from({ length: 12 }, (_, i) => col(i % 2 ? L : R, h - 14 - Math.floor(i / 2) * gap, i)).filter((_, i) => h - 14 - Math.floor(i / 2) * gap > 90);
    },
    graphite: ({ w, h, r, L, R, low }) => {   // soft pencil shading worked in from the edges
      const hatch = (x, y, n, len = 7) => Array.from({ length: n }, (_, i) => line(`M${f(x - len / 2 + r())} ${f(y + i * 3.4 + 4)} l${f(len - r() * 2)} ${f(-5 - r())}`, '#c9ccd4', .7, .16)).join('');
      return [hatch(R, h * .74, 6), hatch(L, h * .28, 5), hatch(R, h * .74 + 20, 6), soft(4, h * .62, 12, 50, '#c9ccd4', .07), hatch(L, h * .28 + 17, 6), hatch(R, h * .4, 5),
        hatch(w * .2, low - 4, 1, 30), soft(w - 4, h * .16, 12, 46, '#c9ccd4', .07), hatch(L, h * .86, 7), hatch(w * .7, low - 4, 1, 44), hatch(R, h * .4 + 17, 6), soft(w * .5, low + 4, 90, 7, '#c9ccd4', .07)];
    },
    chalk: ({ w, h, r, L, R, low }) => {   // dust in the corners, wiped-out marks
      const c = '#f4f1e6', dust = (x, y, bw, bh, n) => specks(r, n, x, y, bw, bh, c, .3, .9, .34);
      return [dust(1, h - 34, 34, 32, 16), dust(w - 40, h - 26, 38, 24, 14), soft(6, h - 8, 44, 20, c, .1), dust(20, low - 1, w * .5, 9, 22), soft(w - 3, h * .3, 11, 44, c, .11),
        line(`M${L - 3} ${f(h * .44)}l2.5 3 4 -7`, c, 1.3, .2), dust(w * .5, low - 1, w * .45, 9, 22), soft(w - 8, h - 6, 60, 18, c, .11), soft(3, h * .16, 11, 36, c, .1),
        line(`M${R - 3} ${f(h * .6)}h6M${R - 3} ${f(h * .6 + 4)}h6`, c, 1.2, .2), dust(1, h * .55, 13, h * .3, 14), soft(w * .5, h, 110, 13, c, .1)];
    },
    blueprint: ({ w, h, L, R, low }) => {   // a checker's pencil
      const c = '#ffd9a0', o = .42;
      const dim = (x, a, b) => line(`M${x} ${f(a)}V${f(b)}M${x - 2} ${f(a + 4)}l2 -4 2 4M${x - 2} ${f(b - 4)}l2 4 2 -4`, c, .7, o);
      const note = (x, y, s, rot = -90) => at(x + 2.5, y, `<g opacity="${o}">${text(s, c, 7.5)}</g>`, rot);
      return [dim(L, h * .3, h * .44), note(L, h * .52, '1:50'), line(`M${R - 4} ${f(h * .27)}l3 4 5 -9`, c, .9, o), line(`M${f(w * .3)} ${low}h50M${f(w * .3)} ${low - 3}v6M${f(w * .3 + 50)} ${low - 3}v6`, c, .7, o),
        note(R, h * .6, 'see rev. 2'), at(L, h * .72, line('M0 -5L5 4H-5Z', c, .8, o)), line(`M${R - 5} ${f(h * .7)}l10 -3M${R - 5} ${f(h * .7 + 4)}l10 -3`, c, .8, o), note(L, h * .9, 'checked'),
        dim(R, h * .78, h * .9), `<circle cx="${R}" cy="${f(h * .14)}" r="4.5" fill="none" stroke="${c}" stroke-width=".8" opacity="${o}"/>`, note(w * .6 - 2.5, low + 2.5, 'rev. 3 ok', 0), line(`M${L - 4} ${f(h * .16)}l3 4 5 -9`, c, .9, o)];
    },
    riso: ({ w, h, r, L, R, low }) => {   // halftone and roller specks where the inks strayed
      const P = '#ff48b0', B = '#0078bf';
      const tone = (x, y, cols, rows, c) => Array.from({ length: cols * rows }, (_, i) => dot(x + (i % cols) * 4, y + Math.floor(i / cols) * 4, 1.5 - Math.floor(i / cols) / rows, c, .3)).join('');
      return [tone(3, h * .62, 3, 6, P), specks(r, 6, 2, h * .2, 11, 80, B, .5, 1, .35), tone(w * .12, low - 2, 9, 2, B), specks(r, 6, w - 8, h * .4, 6, 80, P, .5, 1, .4), tone(5, h * .62 + 2, 3, 6, B),
        specks(r, 7, w * .5, low - 2, w * .4, 6, P, .5, 1, .35), tone(3, h * .34, 3, 5, B), specks(r, 6, 2, h * .8, 11, 80, P, .5, 1, .35), tone(w * .6, low - 2, 9, 2, P), specks(r, 5, 2, h * .5, 11, 50, B, .5, 1, .35),
        tone(4, h * .9, 3, 5, P), line(`M${f(w * .3)} ${low + 1}h34`, B, 1.6, .14)];
    },
    letterpress: ({ w, h, L, R, low }) => {   // printer's flowers pressed into the page without ink
      const press = (d) => `<g fill="none" stroke-width=".9" stroke-linecap="round" stroke-linejoin="round"><path d="${d}" stroke="#fff" opacity=".7" transform="translate(.7 .8)"/><path d="${d}" stroke="#7d6c50" opacity=".42"/></g>`;
      const flower = 'M0 -1.2C-2 -3 -1.4 -5 0 -5.4C1.4 -5 2 -3 0 -1.2M1.2 0C3 -2 5 -1.4 5.4 0C5 1.4 3 2 1.2 0M0 1.2C2 3 1.4 5 0 5.4C-1.4 5 -2 3 0 1.2M-1.2 0C-3 2 -5 1.4 -5.4 0C-5 -1.4 -3 -2 -1.2 0';
      const gem = 'M0 -3L2.4 0L0 3L-2.4 0Z', rule = 'M0 -9V9';
      return [[L, .5, flower], [R, .5, flower], [L, .47, gem], [R, .47, gem], [L, .53, gem], [R, .53, gem], [0, 0, flower], [L, .43, rule], [R, .43, rule], [L, .57, rule], [R, .57, rule]]
        .map(([x, y, d]) => at(x || w * .5, y ? h * .5 + (y - .5) * 480 : low + 1, press(d))).concat(at(w * .5 - 16, low + 1, press(gem)) + at(w * .5 + 16, low + 1, press(gem)));
    },
    status: ({ w, h, L, R, low }) => {   // small glyphs waking round the window
      const c = '#7fd4ff', GLYPHS = ['M0 -4L2.5 0L0 4L-2.5 0Z', 'M-2.5 -3L0 0L-2.5 3M.5 -3L3 0L.5 3', 'M-2.5 -4V4H2.5', 'M0 -4L3 3H-3ZM0 -.5V.5', 'M-2.5 -4H2.5V4M-2.5 0H0', 'M-3 -3H3M-3 0H1M-3 3H-1'];
      const glyph = (x, y, i) => at(x, y, line(GLYPHS[i % 6], c, .9, .34));
      return [[R, .3], [L, .7], [R, .34], [L, .66], [R, .38], [L, .62], [w * .5, 0], [R, .26], [L, .74], [w * .5 - 14, 0], [w * .5 + 14, 0], [L, .58]].map(([x, y], i) => glyph(x, y ? h * y : low, i));
    },
    lcd: ({ w, h, r, L, R, low }) => {   // a well-used handheld: hairline scuffs on the case
      const scuff = (x, y, dx, dy) => line(`M${f(x)} ${f(y)}l${dx} ${dy}`, '#d9dccf', .6, .3) + line(`M${f(x + .8)} ${f(y + .8)}l${dx} ${dy}`, '#000', .6, .25);
      const screw = (x, y) => at(x, y, `<circle r="3.2" fill="#23251f" stroke="#54584e" stroke-width=".7" opacity=".7"/>` + line('M-1.8 -1.2L1.8 1.2', '#767b6e', .8, .6));
      return [scuff(4, h * .66, 7, -13), screw(L, h - 9), scuff(w - 11, h * .3, 6, 16), scuff(w * .22, low + 4, 26, -5), screw(R, h - 9), scuff(3, h * .24, 8, 9), scuff(5, h * .69, 5, -10),
        scuff(w * .64, low - 1, 34, 4), scuff(w - 12, h * .72, 8, -11), soft(3, h * .45, 10, 44, '#d9dccf', .08), scuff(w - 9, h * .33, 4, 11), specks(r, 12, 6, low - 2, w - 12, 9, '#d9dccf', .3, .6, .4)];
    },
    cork: ({ w, h, r, low }) => {   // spare pins, old pin holes, corners of notes long gone
      const hole = (x, y) => dot(x + .5, y + .6, 1.3, '#ecc795', .5) + dot(x, y, 1.1, '#4a2f16', .55);
      const pin = (x, y, c) => soft(x + 1.5, y + 2.5, 5, 4, '#2a1808', .4) + dot(x, y, 3.3, c, .8) + dot(x - 1, y - 1.1, 1, '#fff', .5);
      const scrap = (x, y, c, rot) => at(x, y, `<path d="M-7 -5L6 -6L7 3L3 5L0 3.4L-3 5.4L-7 4Z" fill="#2a1808" opacity=".16" transform="translate(1 1.6)"/><path d="M-7 -5L6 -6L7 3L3 5L0 3.4L-3 5.4L-7 4Z" fill="${c}" opacity=".6"/>`, rot);
      const y = low + 3;
      return [hole(w * .2, y) + hole(w * .2 + 9, y - 3), pin(w * .86, y, '#5f8f6a'), hole(5, h * .3) + hole(4, h * .33), scrap(w * .12, y, '#efe6d0', -8), hole(w * .56, y + 1), hole(w - 4, h * .16),
        pin(w * .12, y - 1, '#b9773a'), hole(w * .7, y - 2) + hole(w * .74, y + 2), pin(w * .8, y + 1, '#4f7fa8'), scrap(w * .45, y, '#cfe0e6', 12), hole(4, h * .7) + hole(6, h * .74), pin(w * .45, y - 1, '#b0453c')];
    },
  };

  // Terminal's log: one line for each day you studied, newest first. Real days, from the phone's own record.
  const logLines = () => Object.keys(appTime || {}).filter((k) => appTime[k] && appTime[k][1] > 0).sort().reverse().slice(1, 13)
    .map((k) => `${k.slice(5)} ${appTime[k][1]} cards ${Math.max(1, Math.round(appTime[k][0] / 60000))}m`);

  // Called after each answer and undo, on a theme change and when the screen changes size. Redraws only when it would look different.
  function draw() {
    if (typeof appTime === 'undefined') return;   // a resize while the page is still loading: app.js draws once it's in
    const box = document.getElementById('season'); if (!box) return;
    const n = total(), theme = document.documentElement.dataset.theme || 'classic';
    if (cfg.seasons === false || n < STEPS[0]) { if (box.firstChild) box.textContent = ''; drawn = ''; return; }
    const w = box.clientWidth, h = box.clientHeight; if (!w || !h) return;
    const log = theme === 'terminal' ? logLines() : [];
    const key = [theme, w, h, Math.floor(n / 10), log[0]].join(); if (key === drawn) return;
    const safeB = parseFloat(getComputedStyle(box).paddingBottom) || 0;
    const marks = MARKS[theme]({ w, h, log, r: rng(theme.length * 7919 + theme.charCodeAt(0)), L: SIDE / 2, R: w - SIDE / 2, low: h - safeB - UNDER + (safeB > 12 ? 30 : 21) });
    box.innerHTML = `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${marks.map((m, i) => { const o = inkOf(i, n); return o && m ? `<g opacity="${o.toFixed(2)}">${m}</g>` : ''; }).join('')}</svg>`;
    drawn = key;
  }
  addEventListener('resize', draw);
  return { draw, total, inkOf, STEPS, force: (n = null) => { forced = n; drawn = ''; draw(); } };   // force: previews and tests
})();
