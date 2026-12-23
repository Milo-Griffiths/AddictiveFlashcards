'use strict';
/* Cards made for Anki in general, not for Flow: LaTeX maths, and colours pasted in from a white page.
   Loaded before app.js. Neither changes the card in Anki; both work on what's drawn. */

/* ---------- LaTeX ----------
   Anki writes maths as \( … \) and \[ … \] (MathJax), or the older [$]…[/$], [$$]…[/$$] and [latex]…[/latex], which
   Anki on a computer hands over as a picture with the source in its alt text. KaTeX (vendor/katex, kept offline by sw.js)
   draws all of them. It's only loaded once a card needs it.
   Tex.html(html) marks the maths before the card is built; Tex.fill(el) draws it, now or as soon as KaTeX is in.
   Maths KaTeX can't read stays as it was written. Code is left alone, so a card about `\(` in sed keeps it. */
const Tex = (() => {
  const SRC = /<(pre|code|textarea|svg)\b[\s\S]*?<\/\1>|`[^`\n<]+`|(<img\b[^>]*\bclass=["']?latex\b[^>]*>)|\\\(([\s\S]+?)\\\)|\\\[([\s\S]+?)\\\]|\[\$\$\]([\s\S]+?)\[\/\$\$\]|\[\$\]([\s\S]+?)\[\/\$\]|\[latex\]([\s\S]+?)\[\/latex\]|<[^>]+>/gi;
  const MAYBE = /\\[([]|\[\$|\[latex\]|class=["']?latex\b/i;
  const NO_LATEX = /LaTeX image generation is disabled in the preferences\./g;   // what Anki adds after a formula it wouldn't draw
  const attr = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const box = document.createElement('textarea');
  const decode = (s) => { box.innerHTML = s; return box.value; };
  // the formula's own text: line breaks and tags an editor put inside it aren't part of it
  const source = (h) => decode(h.replace(/<br\s*\/?>|<\/?(?:div|p)\b[^>]*>/gi, ' ').replace(/<[^>]+>/g, '')).replace(/\u00a0/g, ' ').trim();
  const mark = (src, display, raw) => `<span class="tex wait${display ? ' texd' : ''}" data-s="${attr(src)}" data-raw="${attr(raw)}"></span>`;
  // [latex] holds ordinary LaTeX text with its maths inside $…$, so it can come out as several pieces
  function latex(src, raw) {
    const whole = /^\$\$([\s\S]+)\$\$$|^\\\[([\s\S]+)\\\]$|^\\begin\{(?:displaymath|math)\}([\s\S]+)\\end\{(?:displaymath|math)\}$/.exec(src);
    if (whole) return mark((whole[1] || whole[2] || whole[3]).trim(), true, raw);
    const bits = src.split(/(?<!\\)\$/);
    if (bits.length === 3 && !bits[0].trim() && !bits[2].trim()) {
      const d = /^\s*\\displaystyle\b/.test(bits[1]);
      return mark(bits[1].replace(/^\s*\\displaystyle\b/, '').trim(), d, raw);
    }
    if (bits.length > 1 && bits.length % 2) return bits.map((b, i) => (i % 2 ? mark(b.trim(), false, attr('$' + b + '$')) : attr(b))).join('');
    return /[\\^_]/.test(src) ? mark(src, /^\\begin\{/.test(src), raw) : attr(src);
  }
  function html(h) {
    if (!h || !MAYBE.test(h)) return h;
    let img = false;
    const out = h.replace(SRC, (all, skip, pic, inl, disp, dd, d, tx) => {
      if (pic) {
        const m = /\balt=(?:"([^"]*)"|'([^']*)')/i.exec(pic), s = m && decode(m[1] ?? m[2]).trim();
        if (!s) return all;
        img = true; return latex(s, pic);
      }
      if (inl != null) return mark(source(inl), false, all);
      if (disp != null) return mark(source(disp), true, all);
      if (dd != null) return mark(source(dd), true, all);
      if (d != null) return mark(source(d), false, all);
      if (tx != null) return latex(source(tx), all);
      return all;
    });
    return img ? out.replace(NO_LATEX, '') : out;
  }
  let loading = null;
  const ready = () => typeof katex !== 'undefined' && loading === true;
  function load() {
    if (loading) return;
    const add = (tag, o) => new Promise((ok, no) => { const e = Object.assign(document.createElement(tag), o); e.onload = ok; e.onerror = no; document.head.appendChild(e); });
    loading = Promise.all([add('link', { rel: 'stylesheet', href: 'vendor/katex/katex.css' }), add('script', { src: 'vendor/katex/katex.js' }).then(() => add('script', { src: 'vendor/katex/mhchem.js' }))])
      .then(() => { loading = true; }, (e) => { loading = null; console.warn('could not load the maths', e); })
      .then(() => {
        const late = [...document.querySelectorAll('.tex.wait')];
        for (const s of late) if (ready()) draw(s); else asWritten(s);
        // the formulas have their size now, so the cards holding them are measured again
        for (const el of new Set(late.map((s) => s.closest('.card')))) if (el && el.isConnected) fit(el);
      });
  }
  function asWritten(s) {
    s.classList.remove('wait', 'texd'); s.classList.add('raw');
    if (/^<img/i.test(s.dataset.raw)) s.innerHTML = s.dataset.raw; else s.textContent = source(s.dataset.raw);
  }
  function draw(s) {
    try {
      s.innerHTML = katex.renderToString(s.dataset.s, { displayMode: s.classList.contains('texd'), throwOnError: true, strict: 'ignore', output: 'html' });
      s.setAttribute('role', 'math'); s.setAttribute('aria-label', s.dataset.s); s.classList.remove('wait');
    } catch { asWritten(s); }
  }
  function fill(root) {
    const list = root.querySelectorAll('.tex.wait'); if (!list.length) return;
    if (ready()) list.forEach(draw); else load();
  }
  // A formula breaks after its = and + like any line. One that can't (a wide matrix, a long fraction) is drawn
  // smaller until it fits, since swiping sideways on a card grades it.
  function narrow(root) {
    for (const s of root.querySelectorAll('.tex:not(.wait, .raw)')) {
      s.style.fontSize = '';
      const room = (s.closest('.q, .a, #exBody, .rq, .ra') || root).clientWidth; if (!room) continue;
      let wide = 0, all = 0; for (const b of s.querySelectorAll('.katex-html > .katex-base')) { wide = Math.max(wide, b.offsetWidth); all += b.offsetWidth; }
      if (s.classList.contains('texd') && all * .7 < room) wide = all;   // one on its own line stays on one line if it only has to be a little smaller
      if (wide > room) s.style.fontSize = Math.max(.4, Math.floor((room / wide) * 97) / 100) + 'em';
    }
  }
  const has = (h) => MAYBE.test(h || '');
  // for one-line previews (search, stats): the formula's source without its brackets
  const plain = (h) => (has(h) ? String(h).replace(/<img\b[^>]*\bclass=["']?latex\b[^>]*\balt="([^"]*)"[^>]*>/gi, '$1').replace(NO_LATEX, '').replace(/\\[()[\]]|\[\/?\${1,2}\]|\[\/?latex\]/g, '') : h);
  return { html, fill, narrow, has, plain };
})();

/* ---------- colours written on a card ----------
   Text pasted into Anki often carries its page's colours along: black writing, a white background. On a dark theme that's
   unreadable. Black, white and greys that only repeat the page's defaults go, so the theme's own ink shows; a colour
   chosen on purpose (red for a warning) stays, made lighter or darker only as far as it needs to be read. */
const Ink = (() => {
  const cx = document.createElement('canvas').getContext('2d');
  function parse(v) {   // any CSS colour as [r, g, b], or null if it's see-through, inherited or not a colour
    if (!v || /^(?:inherit|initial|unset|currentcolor|transparent)$/i.test(v.trim())) return null;
    cx.fillStyle = '#010203'; cx.fillStyle = v; const a = cx.fillStyle;
    cx.fillStyle = '#040506'; cx.fillStyle = v; if (a !== cx.fillStyle) return null;
    if (a[0] === '#') return [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16));
    const m = a.match(/[\d.]+/g).map(Number); return m[3] < .15 ? null : m.slice(0, 3);
  }
  const lum = (c) => { const [r, g, b] = c.map((v) => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * g + .0722 * b; };
  const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };
  const grey = (c) => Math.max(...c) - Math.min(...c) < 26;
  const css = (c) => `rgb(${c.map(Math.round).join(',')})`;
  const themed = () => { const s = getComputedStyle(document.documentElement); return { card: parse(s.getPropertyValue('--card').trim()) || [21, 21, 27], text: parse(s.getPropertyValue('--text').trim()) || [242, 242, 245] }; };
  const WITH = '[style*="color" i], [style*="background" i], font[color], [bgcolor]';
  const OURS = '.tex, .snd, svg';
  function fix(root) {
    const els = [...root.querySelectorAll(WITH + ', [data-ink]')].filter((e) => !e.closest(OURS));
    if (!els.length) return;
    const T = themed(), state = new Map();
    const above = (el, k) => { for (let p = el.parentElement; p && p !== root.parentElement; p = p.parentElement) { const s = state.get(p); if (s && s[k]) return s[k]; } return null; };
    for (const el of els) {
      if (el.dataset.ink == null) el.dataset.ink = el.getAttribute('style') || ''; else el.setAttribute('style', el.dataset.ink);
      const s = {}; state.set(el, s);
      let fg = parse(el.style.color || el.getAttribute('color'));
      let bg = parse(el.style.backgroundColor || el.getAttribute('bgcolor'));
      if (bg && grey(bg) && (lum(bg) > .7 || lum(bg) < .03)) { bg = null; el.style.background = 'none'; }
      if (bg) s.bg = bg;
      const on = bg || above(el, 'bg'), back = on || T.card;
      if (fg && grey(fg) && !on && (lum(fg) < .03 || lum(fg) > .9 || contrast(fg, back) < 4.5)) { fg = null; el.style.color = above(el, 'fg') ? 'var(--text)' : 'inherit'; }
      if (fg && contrast(fg, back) < 4) {
        const to = contrast(T.text, back) >= 4.5 ? T.text : lum(back) > .18 ? [17, 17, 17] : [255, 255, 255], was = fg;
        for (let k = .1; k <= 1.001 && contrast(fg, back) < 4.5; k += .1) fg = was.map((v, i) => v + (to[i] - v) * k);
        el.style.color = css(fg);
      } else if (!fg && bg && contrast(above(el, 'fg') || T.text, bg) < 4.5) {   // a highlighter under the theme's own ink
        fg = lum(bg) > .18 ? [17, 17, 17] : [255, 255, 255]; el.style.color = css(fg);
      }
      if (fg) s.fg = fg;
    }
  }
  // another theme: work the colours out again from what the card says
  function redo() { for (const r of document.querySelectorAll('.card .q, .card .a, #exCard > div, #exBody')) fix(r); }
  return { fix, redo, _: { parse, contrast } };
})();
