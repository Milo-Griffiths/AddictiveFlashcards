'use strict';
/* Interactive cards. Three things an explanation (or a card's answer) can use, all written as plain
   data-* attributes so nothing executable ever comes from a card. safeHtml() keeps data-* attributes.

   1. Step-through: an inline <svg> whose parts carry data-step="2" (shown from step 2 on),
      data-step="2-3" (only steps 2 to 3) or data-step="-1" (only step 1). A part with data-say gives
      the caption for the step it starts on. Text steps: <div data-steps> (or <ol data-steps>); each
      child is a step, shown cumulatively; data-steps="one" shows only the current child.
   2. Toggles: data-in="A" makes a part tappable; it flips the input A between 0 and 1 (data-init="1"
      starts it at 1). data-on="expr" colours a part green / dim by whether expr is true, and
      data-val="expr" sets a <text> or element to expr's value. Expressions are evaluated here, never
      with eval: numbers, names, ( ), ~ ! and postfix ' (NOT), * / %, + -, << >>, < > <= >=, == !=,
      & ^ |, && ||, and c ? a : b. Inputs share a scope: the nearest [data-scope], else the <svg>.
   3. Notes: <span data-note="…"> anywhere, or, on a card's question and answer, a list from
      _flowcards_glosses.json ({noteId: [[text, note], …]}): the first occurrence of each text turns
      gold, and a tap shows its note in a small bubble. `backticks` in a note become code. */
const Interact = (() => {
  /* ---------- expressions ---------- */
  const TOK = /\s*(\d+(?:\.\d+)?|[A-Za-z_]\w*|==|!=|<=|>=|<<|>>|&&|\|\||[-+*/%&|^~!()<>?:'])/y;
  function compile(src) {
    const toks = []; TOK.lastIndex = 0;
    while (TOK.lastIndex < src.length) {
      if (/^\s*$/.test(src.slice(TOK.lastIndex))) break;
      const m = TOK.exec(src); if (!m) throw new Error('bad expression: ' + src);
      toks.push(m[1]);
    }
    let i = 0;
    const peek = () => toks[i], take = (t) => (toks[i] === t ? (i++, true) : false);
    const bin = (next, ops) => () => {
      let l = next();
      for (;;) {
        const op = ops[peek()]; if (!op) return l;
        i++; const a = l, b = next(); l = (e) => op(a(e), b(e));
      }
    };
    const b01 = (x) => (x ? 1 : 0);
    const atom = () => {
      const t = toks[i++];
      if (t === '(') { const e = cond(); if (!take(')')) throw new Error('missing )'); return post(e); }
      if (t !== undefined && /^\d/.test(t)) { const v = +t; return post(() => v); }
      if (t !== undefined && /^[A-Za-z_]/.test(t)) return post((e) => +e[t] || 0);
      throw new Error('unexpected ' + t);
    };
    const post = (e) => { while (take("'")) { const a = e; e = (x) => b01(!a(x)); } return e; };
    const unary = () => {
      if (take('~') || take('!')) { const a = unary(); return (e) => b01(!a(e)); }
      if (take('-')) { const a = unary(); return (e) => -a(e); }
      if (take('+')) return unary();
      return atom();
    };
    const mul = bin(unary, { '*': (a, b) => a * b, '/': (a, b) => (b ? a / b : 0), '%': (a, b) => (b ? a % b : 0) });
    const add = bin(mul, { '+': (a, b) => a + b, '-': (a, b) => a - b });
    const sh = bin(add, { '<<': (a, b) => a << b, '>>': (a, b) => a >> b });
    const rel = bin(sh, { '<': (a, b) => b01(a < b), '>': (a, b) => b01(a > b), '<=': (a, b) => b01(a <= b), '>=': (a, b) => b01(a >= b) });
    const eq = bin(rel, { '==': (a, b) => b01(a === b), '!=': (a, b) => b01(a !== b) });
    const and = bin(eq, { '&': (a, b) => a & b });
    const xor = bin(and, { '^': (a, b) => a ^ b });
    const or = bin(xor, { '|': (a, b) => a | b });
    const land = bin(or, { '&&': (a, b) => b01(a && b) });
    const lor = bin(land, { '||': (a, b) => b01(a || b) });
    function cond() {
      const c = lor();
      if (!take('?')) return c;
      const a = cond(); if (!take(':')) throw new Error('missing :');
      const b = cond();
      return (e) => (c(e) ? a(e) : b(e));
    }
    const f = cond();
    if (i < toks.length) throw new Error('unexpected ' + toks[i]);
    return f;
  }
  const cache = new Map();
  function ev(src, env) {
    try {
      let f = cache.get(src);
      if (!f) { f = compile(src); cache.set(src, f); }
      const v = f(env);
      return Number.isFinite(v) ? v : 0;
    } catch (err) { console.warn(err.message); return NaN; }
  }
  const fmt = (v) => (Number.isNaN(v) ? '?' : Number.isInteger(v) ? String(v) : String(+v.toFixed(3)));

  const tick = () => { try { haptic(1); SFX.tick(); } catch {} };
  const pick = (on) => { try { haptic(1); SFX.pick(on); } catch {} };

  /* ---------- toggles ---------- */
  const scopeOf = (el) => el.closest('[data-scope]') || el.closest('svg') || el.parentElement;
  let link = null;   // {src: scope on the page, copy: the same diagram in the zoom view}
  function initScope(sc) {
    if (sc.__env) return;
    const env = {};
    for (const n of sc.querySelectorAll('[data-in]')) {
      const k = n.dataset.in; if (!(k in env)) env[k] = +n.dataset.init ? 1 : 0;
      n.setAttribute('role', 'button'); n.setAttribute('tabindex', '0');
    }
    sc.__env = env;
    paint(sc);
    // a short tip the first time a diagram with switches appears in a sheet
    const svg = sc.matches('svg') ? sc : sc.querySelector('svg');
    if (svg && !sc.querySelector('.ix-tip') && !(sc.nextElementSibling && sc.nextElementSibling.classList.contains('ix-tip'))) {
      const p = document.createElement('p'); p.className = 'say ix-tip'; p.textContent = 'Tap the inputs to switch them';
      sc.after(p);
    }
  }
  function paint(sc, env = sc.__env) {
    if (!env) return;
    const own = (n) => scopeOf(n) === sc || sc === link?.copy;
    for (const n of sc.querySelectorAll('[data-on]')) {
      if (!own(n)) continue;
      const v = ev(n.dataset.on, env);
      n.classList.toggle('ix-on', !!v && !Number.isNaN(v)); n.classList.toggle('ix-off', !v || Number.isNaN(v));
    }
    for (const n of sc.querySelectorAll('[data-in]')) {
      if (!own(n)) continue;
      const v = env[n.dataset.in]; n.classList.toggle('ix-on', !!v); n.classList.toggle('ix-off', !v);
      n.setAttribute('aria-pressed', v ? 'true' : 'false');
      n.setAttribute('aria-label', `${n.dataset.in} = ${v ? 1 : 0}, tap to switch`);
    }
    for (const n of sc.querySelectorAll('[data-val]')) if (own(n)) n.textContent = fmt(ev(n.dataset.val, env));
  }
  function toggle(n) {
    const sc = link && link.copy.contains(n) ? link.src : scopeOf(n);
    if (!sc.__env) initScope(sc);
    const k = n.dataset.in;
    sc.__env[k] = sc.__env[k] ? 0 : 1;
    paint(sc);
    if (link && link.src === sc) paint(link.copy, sc.__env);
    pick(!!sc.__env[k]);
  }

  /* ---------- step-through ---------- */
  function range(s) {
    // "2" from step 2 on, "2-3" steps 2 to 3, "-1" only step 1, "2-" from step 2 on
    const m = /^\s*(\d*)\s*(-?)\s*(\d*)\s*$/.exec(s || ''); if (!m) return [1, Infinity];
    const a = m[1] ? +m[1] : 1;
    if (!m[2]) return [a, Infinity];
    return [a, m[3] ? +m[3] : Infinity];
  }
  function stepsOf(el) {
    if (el.hasAttribute('data-steps')) return [...el.children].map((c, i) => [c, [i + 1, i + 1], c.dataset.say || '']);
    return [...el.querySelectorAll('[data-step]')].map((c) => [c, range(c.dataset.step), c.dataset.say || '']);
  }
  function countOf(parts) {
    let n = 1;
    for (const [, [a, b]] of parts) n = Math.max(n, a, Number.isFinite(b) ? b : 0);
    return n;
  }
  function show(el, k, into = el) {
    const parts = stepsOf(into), text = el.hasAttribute('data-steps'), one = el.dataset.steps === 'one';
    let say = '';
    for (const [c, [a, b], s] of parts) {
      const on = text ? (one ? a === k : a <= k) : a <= k && k <= b;
      c.classList.toggle('st-hide', !on);
      c.classList.toggle('st-now', on && a === k && k > 1);
      c.classList.toggle('st-past', text && !one && on && a < k);
      if (on && a === k && s) say = s;
    }
    return say;
  }
  function initSteps(el) {
    if (el.__st) return;
    const parts = stepsOf(el); if (!parts.length) return;
    const n = el.hasAttribute('data-steps') ? parts.length : countOf(parts);
    if (n < 2) return;
    const bar = document.createElement('div');
    bar.className = 'stepper';
    bar.innerHTML = '<button type="button" class="sp" aria-label="Previous step">‹</button><span class="sc"></span><button type="button" class="sn" aria-label="Next step">›</button>';
    const say = document.createElement('p'); say.className = 'say';
    const after = el.parentElement && el.parentElement.classList.contains('tscroll') ? el.parentElement : el;
    after.after(bar, say);
    el.__st = { k: 1, n, bar, say };
    bar.querySelector('.sp').onclick = (e) => { e.stopPropagation(); go(el, -1); };
    bar.querySelector('.sn').onclick = (e) => { e.stopPropagation(); go(el, 1); };
    for (const b of bar.querySelectorAll('button')) b.addEventListener('pointerdown', (e) => { if (!b.closest('#stage')) e.stopPropagation(); });   // on the card, a swipe can start here
    draw(el);
  }
  function draw(el) {
    const st = el.__st, s = show(el, st.k);
    st.bar.querySelector('.sc').textContent = `${st.k} / ${st.n}`;
    st.bar.querySelector('.sp').disabled = st.k <= 1;
    st.bar.querySelector('.sn').disabled = st.k >= st.n;
    st.say.textContent = s;
    if (zbar && zbar.__el === el) {
      show(el, st.k, link ? link.copy : zbar.__copy);
      zbar.querySelector('.sc').textContent = `${st.k} / ${st.n}`;
      zbar.querySelector('.sp').disabled = st.k <= 1;
      zbar.querySelector('.sn').disabled = st.k >= st.n;
      zbar.querySelector('.zsay').textContent = s;
    }
  }
  function go(el, d) {
    const st = el && el.__st; if (!st) return false;
    const k = Math.max(1, Math.min(st.n, st.k + d));
    if (k === st.k) return false;
    st.k = k; draw(el); tick();
    return true;
  }

  /* ---------- the zoom view ---------- */
  // zoom.js shows a copy of the diagram: keep its step and switches in step with the original
  let zbar = null;
  function zoomed(src, copy) {
    unzoom();
    const sc = src.closest('[data-scope]') || src;
    if (sc.__env) { link = { src: sc, copy }; paint(copy, sc.__env); }
    if (src.__st) {
      zbar = document.createElement('div');
      zbar.className = 'zstep';
      zbar.innerHTML = '<p class="zsay"></p><div class="stepper"><button type="button" class="sp" aria-label="Previous step">‹</button><span class="sc"></span><button type="button" class="sn" aria-label="Next step">›</button></div>';
      zbar.__el = src; zbar.__copy = copy;
      zbar.querySelector('.sp').onclick = () => go(src, -1);
      zbar.querySelector('.sn').onclick = () => go(src, 1);
      document.getElementById('zoom').appendChild(zbar);
      draw(src);
    }
  }
  function unzoom() { if (zbar) zbar.remove(); zbar = null; link = null; }
  const zoomStep = (d) => (zbar ? go(zbar.__el, d) : false);

  /* ---------- notes ---------- */
  // Wrap the first occurrence of each text in `root` (it may cross highlighted code spans) in .gl spans.
  // Glue the dot to the word: wrap the last character of `el` in a nowrap span that carries the dot,
  // so the line can never break between the word and its dot.
  function tailDot(el) {
    const tw = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let t = null;
    while (tw.nextNode()) if (tw.currentNode.data.trim()) t = tw.currentNode;
    if (!t || (t.parentElement && t.parentElement.closest('.gl-nw'))) return;
    const i = t.data.trimEnd().length - 1;   // the last visible character, ending in a whole code point
    const start = i > 0 && /[\udc00-\udfff]/.test(t.data[i]) ? i - 1 : i;
    const piece = t.splitText(start);
    if (piece.data.length > i + 1 - start) piece.splitText(i + 1 - start);
    const nw = document.createElement('span'); nw.className = 'gl-nw';
    piece.replaceWith(nw); nw.appendChild(piece);
  }
  // Unicode sub/superscripts (ᵢ₌₁, ⁿ) and their plain letters, one for one, so a note written as "Σᵢ₌₁ⁿ i" still
  // finds a sum whose limits the app has set as real small text (formatMath in app.js)
  const SUB = '₀₁₂₃₄₅₆₇₈₉₊₋₌₍₎ₐₑₒₓₔₕₖₗₘₙₚₛₜᵢᵣᵤᵥⱼ', SUB_P = '0123456789+−=()aeoxəhklmnpstiruvj';
  const SUP = '⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾ⁿⁱᵃᵇᶜᵈᵉᶠᵍʰʲᵏˡᵐᵒᵖʳˢᵗᵘᵛʷˣʸᶻ', SUP_P = '0123456789+−=()niabcdefghjklmoprstuvwxyz';
  const SCRIPT = new RegExp(`[${SUB}${SUP}]`, 'g');
  const unscript = (s) => s.replace(SCRIPT, (ch) => { const i = SUB.indexOf(ch); return i >= 0 ? SUB_P[i] : SUP_P[SUP.indexOf(ch)]; });
  // a note on a formula gets a soft underline, not the raised dot, which would read as an exponent
  // (a combining mark such as the bar in S̄ counts too: the dot would sit on top of the bar and hide it)
  const isMath = (t) => /[Σ∑∏∫⋃⋂∎∈∉∩∪¬∧∨√≤≥≠ℕℤℚℝ𝔹⌈⌊⇒⇔→↔∀∃πλμµσ\u0300-\u036f]/u.test(t) || unscript(t) !== t || /[A-Za-z0-9)] = \S/.test(t);
  function gloss(root, list) {
    if (root) root.querySelectorAll('[data-note]').forEach(tailDot);
    if (!root || !Array.isArray(list) || !list.length) return;
    root.__notes = []; root.__glTexts = [];   // __glTexts: the texts that found a match here
    list.forEach(([text, note]) => {
      if (!text || !note) return;
      const nodes = [], tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      while (tw.nextNode()) nodes.push(tw.currentNode);
      let full = '';
      const at = nodes.map((n) => { const s = full.length; full += n.data; return s; });
      const norm = (s) => unscript(s.replace(/\u00a0/g, ' '));
      const hay = norm(full), needle = norm(text), W = /[A-Za-z0-9_]/;
      // whole words only: tr must not light up inside string
      const whole = (i) => (!W.test(needle[0]) || !W.test(hay[i - 1] || '')) && (!W.test(needle[needle.length - 1]) || !W.test(hay[i + needle.length] || ''));
      // and not overlapping a part already wrapped
      const taken = (i) => nodes.some((n, j) => n.parentElement.closest('.gl') && at[j] < i + text.length && at[j] + n.data.length > i);
      let idx = hay.indexOf(needle);
      while (idx >= 0 && (!whole(idx) || taken(idx))) idx = hay.indexOf(needle, idx + 1);
      if (idx < 0) return;
      root.__glTexts.push(text);
      const id = root.__notes.push(note) - 1, end = idx + text.length;
      let last = null;
      const inMath = (n) => n.parentElement.closest('.frac, .lim');
      const math = (isMath(text) || nodes.some((n, j) => at[j] < end && at[j] + n.data.length > idx && inMath(n))) && !nodes.some((n, j) => at[j] < end && at[j] + n.data.length > idx && n.parentElement.closest('code, pre'));
      nodes.forEach((n, j) => {
        const s = at[j], e = s + n.data.length;
        if (e <= idx || s >= end) return;
        let mid = n;
        if (idx > s) mid = mid.splitText(idx - s);
        if (end < e) mid.splitText(end - Math.max(s, idx));
        const span = document.createElement('span');
        span.className = math ? 'gl gl-m' : 'gl'; span.dataset.gl = id;
        mid.replaceWith(span); span.appendChild(mid); last = span;
      });
      if (last && !math) { last.classList.add('gl-end'); tailDot(last); }   // the note's dot goes after its last piece only
      if (last && math) wholeMath(root, id);
    });
  }
  // A formula note in pieces (∪E<sub>i</sub> is split by the <sub>) gets its underline from one span around all of
  // them: an underline drawn on the <sub> piece alone sits lower and thinner, so the line looked cut off
  function wholeMath(root, id) {
    // pieces inside a stacked Σ/⋃/lim keep their own span (coloured, no underline: it would run through the limits);
    // spaces at either end are no part of the line either
    let ps = [...root.querySelectorAll(`.gl[data-gl="${id}"]`)].filter((p) => !p.closest('.lim'));
    const blank = (p) => !p.textContent.trim();
    while (ps.length && blank(ps[0])) { const p = ps.shift(); p.replaceWith(...p.childNodes); }
    while (ps.length && blank(ps[ps.length - 1])) { const p = ps.pop(); p.replaceWith(...p.childNodes); }
    // and a space at the start of the first piece (the no-break space after the ⋃) moves out in front of it
    const t0 = ps[0] && ps[0].firstChild;
    if (t0 && t0.nodeType === 3) { const m = t0.data.match(/^[\s\u00a0]+/); if (m) ps[0].before(t0.data.slice(0, m[0].length)), t0.data = t0.data.slice(m[0].length); }
    if (ps.length < 2) return;
    const r = document.createRange(); r.setStartBefore(ps[0]); r.setEndAfter(ps[ps.length - 1]);
    const box = r.commonAncestorContainer;
    if (box.nodeType !== 1 || box.closest('.lim, .frac')) return;
    const top = (n) => { while (n.parentNode !== box) n = n.parentNode; return n; };
    const a = top(ps[0]), b = top(ps[ps.length - 1]), kids = [];
    for (let n = a; n; n = n.nextSibling) { kids.push(n); if (n === b) break; }
    if (kids.some((n) => n.nodeType === 1 && !/^(SUB|SUP|SPAN|I|EM|B)$/.test(n.tagName))) return;
    const w = document.createElement('span'); w.className = 'gl gl-m'; w.dataset.gl = id;
    a.before(w); w.append(...kids);
    for (const p of ps) p.replaceWith(...p.childNodes);
  }
  let bub = null, bubFor = null;
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  function note(t) {
    const holder = t.dataset.note != null ? null : findNotes(t);
    const text = t.dataset.note != null ? t.dataset.note : holder ? holder.__notes[+t.dataset.gl] : '';
    if (!text) return;
    if (bubFor === t) return hideNote();
    hideNote(true);
    const group = holder ? [...holder.querySelectorAll(`.gl[data-gl="${t.dataset.gl}"]`)] : [t];
    group.forEach((g) => g.classList.add('gl-on'));
    bub = document.createElement('div');
    bub.id = 'gloss'; bub.setAttribute('role', 'status');
    // take the colour of what it's on (Cork notes come in four paper colours)
    const toned = t.closest('[data-tone]'); if (toned) bub.dataset.tone = toned.dataset.tone;
    bub.innerHTML = esc(plainStr(text)).replace(/`([^`]+)`/g, '<code>$1</code>');
    document.body.appendChild(bub);
    bubFor = t; bub.__group = group;
    // above the word if there's room, else below; kept on screen
    const r = group.reduce((u, g) => { const b = g.getBoundingClientRect(); return u ? { left: Math.min(u.left, b.left), right: Math.max(u.right, b.right), top: Math.min(u.top, b.top), bottom: Math.max(u.bottom, b.bottom) } : b; }, null);
    const w = bub.offsetWidth, h = bub.offsetHeight, cx = (r.left + r.right) / 2;
    const left = Math.max(10, Math.min(innerWidth - w - 10, cx - w / 2));
    const above = r.top - h - 10 > 60;
    bub.style.left = left + 'px';
    bub.style.top = (above ? r.top - h - 10 : r.bottom + 10) + 'px';
    bub.style.setProperty('--ax', Math.max(14, Math.min(w - 14, cx - left)) + 'px');
    bub.classList.add(above ? 'up' : 'down');
    tick();
  }
  function findNotes(t) { let p = t.parentElement; while (p && !p.__notes) p = p.parentElement; return p; }
  function hideNote() {
    if (!bub) return;
    bub.__group.forEach((g) => g.classList.remove('gl-on'));
    bub.remove(); bub = null; bubFor = null;
  }
  // any touch outside the bubble closes it (a tap on another note opens that one instead)
  document.addEventListener('pointerdown', (e) => {
    if (bub && !e.target.closest('#gloss') && e.target.closest('.gl,[data-note]') !== bubFor) { hideNote(); closedBy = e; }
  }, true);
  // the touch that just closed a note (so the card can treat it as "close the note", not "flip")
  let closedBy = null;
  const closedNote = (e) => closedBy === e;
  addEventListener('resize', () => hideNote());
  document.addEventListener('scroll', () => hideNote(), true);

  // Taps in sheets (explanations). The card itself handles its own taps (it captures the pointer).
  document.addEventListener('click', (e) => {
    if (e.target.closest('#stage, #zoom')) return;
    const n = e.target.closest('[data-in]');
    if (n) { e.stopPropagation(); return toggle(n); }
    const g = e.target.closest('.gl,[data-note]');
    if (g) { e.stopPropagation(); note(g); }
  }, true);
  document.addEventListener('keydown', (e) => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.closest && e.target.closest('[data-in]')) { e.preventDefault(); e.stopPropagation(); toggle(e.target.closest('[data-in]')); }
  }, true);

  /* ---------- set up a block of HTML ---------- */
  function setup(root) {
    if (!root) return;
    const scopes = new Set();
    for (const n of root.querySelectorAll('[data-in]')) scopes.add(scopeOf(n));
    for (const sc of scopes) initScope(sc);
    for (const el of root.querySelectorAll('svg, [data-steps]')) if (el.hasAttribute('data-steps') || el.querySelector('[data-step]')) initSteps(el);
  }
  // first stepper in a block, for the ← / → keys
  const firstStepper = (root) => [...(root ? root.querySelectorAll('svg, [data-steps]') : [])].find((el) => el.__st);
  const hasAny = (html) => /data-(step|steps|in|note)\b/.test(html || '');

  /* ---------- no emoji ---------- */
  // Cards are text, never emoji. Real emoji (🔥, ✅) are swapped for a plain symbol or dropped, and symbols an
  // iPhone draws as an emoji picture when the theme's font doesn't have them (↔ in Cork's handwriting, ▶, ✔, ™)
  // get the text-style selector U+FE0E, which makes them plain text in the theme's ink. Runs last, on what's
  // shown only, so Anki's text, key-word matching and formula layout never see it.
  const SWAP = { '✅': '✓', '☑': '✓', '✔': '✓', '✖': '×', '❌': '✗', '❎': '✗', '⭐': '★', '🌟': '★', '❗': '!', '❕': '!', '❓': '?', '❔': '?',
    '➕': '+', '➖': '−', '➗': '÷', '👉': '→', '👈': '←', '👆': '↑', '👇': '↓', '⬅': '←', '➡': '→', '⬆': '↑', '⬇': '↓', '↔': '↔', '↕': '↕',
    '🔁': '↻', '🔄': '↻', '▶': '▸', '◀': '◂', '⏩': '»', '⏪': '«', '💯': '100', '🆗': 'OK', '🆕': 'new', '🔝': 'top' };
  const MOD = /[\uFE0F\u20E3\u200D\u{1F3FB}-\u{1F3FF}\u{E0020}-\u{E007F}]/gu;
  const EMOJI = /(?:\p{Emoji_Presentation}|\p{Extended_Pictographic}\uFE0F)(?:[\u{1F3FB}-\u{1F3FF}]|\uFE0F|[\u{E0020}-\u{E007F}]|\u200D\p{Extended_Pictographic}\uFE0F?)*|\p{Regional_Indicator}{2}/gu;
  const MAYBE = /[\u00a9\u00ae\u203c-\u3299\u{1F000}-\u{1FFFF}\uFE0F]/u;
  function plainStr(s) {
    if (!s || !MAYBE.test(s)) return s;
    return s.replace(/([0-9#*])\uFE0F?\u20E3/g, '$1')
      .replace(EMOJI, (m) => SWAP[[...m.replace(MOD, '')][0]] ?? '')
      .replace(/\uFE0F/g, '')
      .replace(/(\p{Extended_Pictographic})(?!\uFE0E)/gu, '$1\uFE0E');
  }
  function plain(root) {
    if (!root) return root;
    const tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (tw.nextNode()) { const n = tw.currentNode, t = plainStr(n.data); if (t !== n.data && !n.parentElement.closest('[contenteditable],textarea,.tex')) n.data = t; }
    return root;
  }

  return { setup, gloss, note, hideNote, closedNote, toggle, go, zoomed, unzoom, zoomStep, firstStepper, hasAny, ev, compile, unscript, SUB, SUP, plain, plainStr };
})();
