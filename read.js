/* ---------- "In words": a card's formulas read out in plain English, karaoke style ----------
   Readings come from Anki media _flowcards_readings.json, keyed by note id:
     {noteId: [{s: 'q' | 'a', p: [[formula piece, what it means in words], …]}, …]}
   Each line is one formula from the card (s: on the question or the answer). Its pieces, joined, are the
   formula as the card writes it; their meanings, joined, read as one plain-English sentence. Playing lights
   up one piece and its meaning together, like the words in a lyric video. Tapping a piece or a phrase jumps
   to it and pauses. A piece with no meaning (a full stop, say) is shown but never lit.
   Pieces and meanings are text, with <sub> <sup> <b> <i> allowed. */
const Read = (() => {
  let steps = [], k = -1, timer = 0, playing = false, box = null;
  // A maths card with no written reading yet (a card added later, say) still gets one, worked out from its
  // symbols: each symbol on the card is lit with what it means. It can't say what the whole formula means
  // (that needs the written reading), so it says so at the top. Only symbols whose meaning doesn't depend on
  // the card are listed.
  const SYM = [
    ['∀', 'for every'], ['∃', 'there is at least one'], ['∄', 'there is no'],
    ['∈', 'is an element of (belongs to)'], ['∉', 'is not an element of'],
    ['⊆', 'is a subset of: everything in the left set is also in the right one'],
    ['⊂', 'is a strict subset of: inside the right set, but not equal to it'],
    ['∪', 'union: everything in either set, or both'], ['∩', 'intersection: only what is in both sets'],
    ['∅', 'the empty set, with nothing in it'],
    ['¬', 'not'], ['∧', 'and: true only when both sides are true'], ['∨', 'or: true when at least one side is true'],
    ['⇒', 'implies: if the left side is true, the right side is too'],
    ['⇔', 'if and only if: both sides are true, or both are false'],
    ['↔', 'if and only if: both sides are true, or both are false'],
    ['≡', 'is equivalent to: always has the same truth value'],
    ['↦', 'maps to: the input on the left gives the output on the right'],
    ['∘', 'composed with: apply the right-hand function first, then the left'],
    ['≠', 'is not equal to'], ['≤', 'is at most (less than or equal to)'], ['≥', 'is at least (greater than or equal to)'],
    ['≈', 'is approximately'], ['≅', 'is isomorphic to: the same shape, matched up one-to-one'],
    ['Σ', 'add up: the sum of the terms that follow'], ['∑', 'add up: the sum of the terms that follow'],
    ['∏', 'multiply together: the product of the terms that follow'],
    ['∫', 'integral: the area under the curve'], ['√', 'square root'], ['∞', 'infinity'],
    ['⌈', 'round up to a whole number'], ['⌊', 'round down to a whole number'],
    ['ℕ', 'the natural numbers: 0, 1, 2, 3 and so on'], ['ℤ', 'the integers: whole numbers, negative ones too'],
    ['ℚ', 'the rational numbers: fractions of whole numbers'], ['ℝ', 'the real numbers: every point on the number line'],
    ['𝔹', 'the Booleans: true and false'], ['⊤', 'true'], ['⊥', 'false (in a proof, a contradiction)'],
    ['∴', 'therefore'],
  ];
  const SYM_RE = new RegExp(`[${SYM.map(([c]) => c).join('')}]`, 'gu');
  function symbolsIn(html) {
    const d = document.createElement('div');
    d.innerHTML = html || '';
    for (const x of d.querySelectorAll('code, pre, svg, img, script, style')) x.remove();
    return [...new Set(d.textContent.match(SYM_RE) || [])];
  }
  // (Maths layout, chosen for a topic or tag, decides it too: cardfmt.js)
  const isMaths = (c) => { const set = typeof Fmt === 'undefined' ? '' : Fmt.of(c, 'm'); return set ? set === 'on' : /math/i.test(`${c.topic || ''} ${c.deck || ''}`); };
  // the written reading if there is one, else one worked out from the symbols (null if neither)
  function linesFor(c, revealed) {
    if (c.flip) return null;   // a mirror card's sides are swapped, so its readings would give the term away
    const rd = rdOf(c);
    if (rd) {
      const l = rd.filter((x) => x && Array.isArray(x.p) && (revealed || x.s === 'q'));
      return l.length ? l : null;
    }
    if (!isMaths(c)) return null;
    if (Tex.has(c.q + c.a)) return null;      // LaTeX says ∑ as \sum, so the symbols found would be only half of it
    const q = symbolsIn(c.q), a = revealed ? symbolsIn(c.a).filter((x) => !q.includes(x)) : [];
    const mean = new Map(SYM), line = (s, syms) => ({ s, auto: true, p: syms.map((x) => [x, `${x} means ${mean.get(x)}.`]) });
    const out = [];
    if (q.length) out.push(line('q', q));
    if (a.length) out.push(line('a', a));
    return out.length ? out : null;
  }
  const esc = (t) => String(t || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/&lt;(\/?)(sub|sup|b|i)&gt;/g, '<$1$2>');
  /* ----- how long a phrase takes to say -----
     A phrase is timed by the syllables it has when read out, not by how many letters it takes to write:
     "x² ≤ 9" is short on screen but is said "x squared is at most nine". */
  // words the spelling rules below get wrong
  const SAID = {
    area: 3, being: 2, business: 2, create: 2, created: 3, creates: 2, idea: 3, ideas: 3, every: 2, everything: 3,
    everywhere: 3, everyone: 3, people: 2, real: 1, reals: 1, really: 2, science: 2, something: 2, sometimes: 2, someone: 2,
    somewhere: 2, therefore: 2, whereas: 2, else: 1, elsewhere: 2, maybe: 2, once: 1, integer: 3, integers: 3,
    boolean: 3, booleans: 3, theorem: 3, theorems: 3, poisson: 2, bayes: 1, coefficient: 4, coefficients: 4,
    variable: 4, variables: 4, variance: 3, average: 3, different: 3, difference: 3, several: 3, general: 3,
    interval: 3, intervals: 3, hence: 1, isn: 2, doesn: 2, wasn: 2, hasn: 2, didn: 2, couldn: 2, wouldn: 2, aren: 1,
    nonempty: 3, rated: 2, naive: 2, bijection: 3, codomain: 3, axiom: 3, axioms: 3, iid: 3,
    element: 3, elements: 3, complement: 3, complements: 3, unique: 2, uniqueness: 3, uniquely: 3, genuine: 3, continuity: 5,
    beyond: 2, anyone: 3, earlier: 3, pigeonhole: 3, going: 2, seeing: 2, logically: 3, automatically: 5, th: 1, nth: 1,
  };
  function wordSyl(word) {
    const w = word.toLowerCase();
    if (Object.hasOwn(SAID, w)) return SAID[w];
    if (w.length === 1) return w === 'w' ? 3 : 1;                                   // a letter, said by its name
    if (!/[aeiouy]/.test(w))                                                         // spelled out: "CDF", "bc"
      return [...w].reduce((n, c) => n + wordSyl(c), 0);
    let n = (w.match(/[aeiouy]+/g) || []).length;
    if (/[^aeiouy]e$/.test(w) && !/[^aeiouylr]le$/.test(w)) n--;                     // silent e: "square", not "simple"
    if (/[^aeiouytd]ed$/.test(w) && !/[^aeiouylr]led$/.test(w)) n--;                  // "mapped", not "counted"
    if (/[^aeiouyscgzxh]es$/.test(w) && !/[^aeiouylr]les$/.test(w)) n--;              // "values", not "ranges"
    if (/[^aeiouy]e(ly|ment|ments|less|ness|ful)$/.test(w)) n--;                      // "precisely", "statement"
    n += (w.match(/i(?:a(?!g?e)|o(?!u?s?n|us)|um|et)|[^qg]ua(?!r)|eo(?!u)|ying|uou/g) || []).length;   // two vowels, both said
    n -= (w.match(/[ct]ia/g) || []).length;                                          // "initial"
    if (/sms?$/.test(w)) n++;                                                        // "morphism"
    return Math.max(1, n);
  }
  const ONES = [2, 1, 1, 1, 1, 1, 1, 2, 1, 1, 1, 3, 1, 2, 2, 2, 2, 3, 2, 2];           // zero … nineteen
  const TENS = [0, 0, 2, 2, 2, 2, 2, 3, 2, 2];                                       // twenty … ninety
  function numSyl(t) {
    const [whole, frac] = t.replace(/,/g, '').split('.');
    const digits = (d) => [...d].reduce((n, c) => n + ONES[+c], 0);
    const under = (n) => (n < 20 ? (n ? ONES[n] : 0) : n < 100 ? TENS[Math.floor(n / 10)] + (n % 10 ? ONES[n % 10] : 0)
      : ONES[Math.floor(n / 100)] + 2 + (n % 100 ? 1 + under(n % 100) : 0));           // "… hundred and …"
    const v = +whole;
    const n = whole.length > 6 ? digits(whole) : v === 0 ? 2 : v < 1000 ? under(v) : under(Math.floor(v / 1000)) + 2 + under(v % 1000);
    return n + (frac ? 1 + digits(frac) : 0);                                        // "point" then each digit
  }
  // symbols, by how they are said ("≤" is "is at most"). Anything not listed (brackets, dashes) is silent.
  const SIGN = {
    '+': 1, '−': 2, '=': 2, '≠': 3, '<': 3, '>': 3, '≤': 3, '≥': 3, '≈': 5, '≡': 5, '≅': 5, '×': 1, '·': 1, '÷': 3, '/': 2, '±': 4,
    '%': 2, '!': 3, '|': 2, '&': 1, '∀': 2, '∃': 3, '∄': 4, '∈': 1, '∉': 2, '⊆': 3, '⊂': 3, '∪': 2, '∩': 4, '∅': 4, '¬': 1, '∧': 1, '∨': 1,
    '⇒': 2, '→': 1, '⇔': 5, '↔': 5, '↦': 2, '∘': 2, 'Σ': 2, '∑': 2, '∏': 2, '∫': 3, '√': 2, '∞': 4, '⌈': 2, '⌊': 2, 'ℕ': 1, 'ℤ': 1, 'ℚ': 1,
    'ℝ': 1, '𝔹': 1, '𝒫': 2, '⊤': 1, '⊥': 2, '∴': 2, '…': 3, 'Ω': 3, 'ω': 3, 'λ': 2, 'μ': 1, 'σ': 2, 'π': 1, 'Φ': 1, 'φ': 1, 'ε': 3, 'δ': 2, 'α': 2, 'β': 2, 'θ': 2,
    '²': 1, '³': 1,
  };
  const SUPS = '⁰¹²³⁴⁵⁶⁷⁸⁹', SUBS = '₀₁₂₃₄₅₆₇₈₉';
  const plainWords = (t) => String(t || '').replace(/(?:⁻¹|<sup>[−-]1<\/sup>)(\()?/g, (m, b) => (b ? ' inverse of (' : ' inverse '))
    .replace(/<sup>\s*2\s*<\/sup>/g, '²').replace(/<sup>\s*3\s*<\/sup>/g, '³')
    .replace(/<\/sub>(?=\()/g, '').replace(/<sup>/g, ' to the ').replace(/<\/?su[bp]>/g, ' ').replace(/<\/?[bi]>/g, '')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&')
    .replace(/[⁻⁺⁰¹⁴-⁹ⁱⁿᵏᵐˣ²³]+/g, (m) => (m === '²' || m === '³' ? m
      : ` to the ${[...m].map((c) => (SUPS.includes(c) ? SUPS.indexOf(c) : c === '⁻' ? '−' : c === '⁺' ? '+' : c.normalize('NFKC'))).join('')} `))
    .replace(/[₀-₉]+/g, (m) => ` ${[...m].map((c) => SUBS.indexOf(c)).join('')} `)
    .replace(/[ₐ-ₜᵢ-ᵥⱼ]/g, (c) => ` ${c.normalize('NFKC')} `)
    .replace(/[’‘]/g, "'");
  const TOKEN = /\d+(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?|\p{Script=Latin}+|[^\s]/gu;
  function syllables(words) {
    const t = plainWords(words).replace(/'(?:s|t|re|ve|ll|d)\b/g, '')
      .replace(/(^|[^\p{L}])([a-zA-Z])(?=\([^)])/gu, '$1$2 of ')                       // f(x) is "f of x"
      .replace(/\|([^|\s][^|]{0,11})\|/g, 'size of $1')                                     // |A|
      .replace(/(\d)-(?=\d)/g, '$1 to ').replace(/(^|[\s(=])-(?=[\d\p{L}])/gu, '$1−');
    let n = 0;
    for (const x of t.match(TOKEN) || []) n += /^\d/.test(x) ? numSyl(x) : /^\p{Script=Latin}/u.test(x) ? wordSyl(x.normalize('NFD').replace(/\p{M}/gu, '')) : SIGN[x] || 0;
    return n;
  }
  // the breaths in a phrase: a short one at a comma or bracket, a longer one at a full stop or colon
  function pauses(words) {
    const t = plainWords(words).replace(/\d[.,](?=\d)/g, '0').trim();
    return 120 * (t.match(/,(?=\s|$)|\s\(|\)(?=\s)|\s[–—]\s/g) || []).length + 250 * (t.match(/[.;:?](?=\s|$)/g) || []).length;
  }
  // At normal speed: a moment to find the piece that lit up, then a steady reading pace, then the pauses.
  // Nothing is cut short: a long phrase gets all the time its syllables need.
  const LOOK = 450, SYL = 190, LEAST = 700;
  // Settings → "In words" reading speed (a slider) scales the whole thing: the speed is how many times
  // faster than normal, 0.5× to 2×. Older saves used names, which still work.
  const SPEEDS = { slow: 1 / 1.5, normal: 1, fast: 1 / 0.7, faster: 2 };
  const MIN = 0.5, MAX = 2;
  const speedOf = (speed) => {
    const n = typeof speed === 'number' ? speed : typeof speed === 'string' && speed in SPEEDS ? SPEEDS[speed] : parseFloat(speed);
    return Number.isFinite(n) && n > 0 ? Math.min(MAX, Math.max(MIN, n)) : 1;
  };
  const factor = (speed) => 1 / speedOf(speed);
  const dur = (words, speed = (typeof cfg !== 'undefined' && cfg.readSpeed) || 1) =>
    Math.round(factor(speed) * Math.max(LEAST, LOOK + SYL * syllables(words) + pauses(words)));
  // does any card on this phone have a written reading (not just the automatic one)?
  function hasReadings(all = typeof rdAll !== 'undefined' ? rdAll : {}, lists = typeof deck !== 'undefined' ? [deck, ahead] : []) {
    if (all && Object.values(all).some((l) => Array.isArray(l) && l.length)) return true;
    return lists.some((list) => (list || []).some((c) => c && Array.isArray(c.rd) && c.rd.length));
  }
  const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };

  function build(lines) {
    steps = [];
    const wrap = el('div', 'kar'), both = new Set(lines.map((l) => l.s)).size > 1;
    let side = null;
    if (lines.some((l) => l.auto)) wrap.appendChild(el('p', 'kauto', '<b>Automatic</b>This card has no written reading yet, so this one is worked out from its symbols. It says what each symbol means, not what the whole formula means.'));
    for (const l of lines) {
      const line = el('div', 'kl');
      if (both && l.s !== side) line.appendChild(el('div', 'kside', l.s === 'q' ? 'In the question' : 'In the answer'));
      side = l.s;
      const f = el('div', 'kf' + (l.auto ? ' ksym' : '')), words = el('p', 'ke');
      for (const [piece, mean] of l.p) {
        const i = steps.length, said = (mean || '').trim();
        // spaces around a piece stay outside its highlight
        const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(piece || '');
        let fs = null;
        if (m[1]) f.append(m[1]);
        if (m[2]) { fs = el('span', said ? 'ks' : 'kn', esc(m[2])); f.appendChild(fs); }
        if (m[3]) f.append(m[3]);
        if (!said) continue;
        const ws = el('span', 'kw', esc(said));
        if (words.childNodes.length) words.append(' ');
        words.appendChild(ws);
        for (const x of [fs, ws]) if (x) x.dataset.k = i;
        if (l.auto) f.append(' ');
        steps.push({ f: fs, w: ws, line, said });
      }
      formatMath(f);
      line.append(f, words);
      wrap.appendChild(line);
    }
    const ctl = el('div', 'kctl');
    ctl.innerHTML = `<button class="ghost kb" type="button" aria-label="Back one">
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 6l-6 6 6 6"/></svg></button><button class="primary kp" type="button"></button><button class="ghost kb" type="button" aria-label="On one">
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg></button>`;
    const [back, play, on] = ctl.children;
    back.onclick = () => { pause(); go(Math.max(0, (k >= steps.length ? steps.length : k) - 1)); };
    on.onclick = () => { pause(); go(Math.min(steps.length, k + 1)); };
    play.onclick = () => (playing ? pause() : resume());
    wrap.appendChild(ctl);
    wrap.addEventListener('click', (e) => {
      const t = e.target.closest('[data-k]');
      if (!t) return;
      e.stopPropagation(); pause(); go(+t.dataset.k); haptic(1);
    });
    return wrap;
  }

  // light step i (-1: nothing yet, steps.length: the whole sentence read)
  function go(i, auto) {
    k = i;
    steps.forEach((s, j) => {
      for (const x of [s.f, s.w]) if (x) { x.classList.toggle('on', j === i); x.classList.toggle('past', j < i); }
    });
    box.classList.toggle('end', i >= steps.length);
    box.classList.toggle('fresh', i < 0);
    const s = steps[i];
    if (s) {
      const panel = $('#exPanel'), r = s.line.getBoundingClientRect(), pr = panel.getBoundingClientRect();
      const head = panel.querySelector('.head').getBoundingClientRect().bottom;
      if (r.top < head || r.bottom > pr.bottom) panel.scrollBy({ top: r.top < head ? r.top - head - 8 : Math.min(r.top - head - 8, r.bottom - pr.bottom + 16), behavior: auto ? 'smooth' : 'auto' });
    }
    label();
  }
  function label() {
    const p = box && box.querySelector('.kp');
    if (p) p.textContent = playing ? 'Pause' : k >= steps.length ? 'Play again' : k < 0 ? 'Play' : 'Play on';
  }
  function tick() {
    if (!playing) return;
    if (k + 1 >= steps.length) { go(steps.length, true); playing = false; label(); return; }
    go(k + 1, true);
    timer = setTimeout(tick, dur(steps[k].said));
  }
  function resume() {
    clearTimeout(timer); playing = true;
    if (k >= steps.length) go(-1);
    if (k < 0) { label(); timer = setTimeout(tick, 350); return; }
    label(); timer = setTimeout(tick, dur(steps[k].said));   // carry on after the one that's lit
  }
  function pause() { clearTimeout(timer); playing = false; label(); }
  function stop() { clearTimeout(timer); playing = false; steps = []; k = -1; box = null; }

  // `revealed`: the answer is showing, so its formulas may be read too
  function open(c, revealed) {
    const lines = linesFor(c, revealed);
    if (!lines) return;
    stop();
    const ex = $('#ex'), wasOpen = !ex.hidden;
    exCard = null;
    ex.dataset.mode = 'read'; ex.dataset.tone = toneOf.get(c) ?? 0;
    $('#exCard').hidden = true; $('#exBad').hidden = true;
    $('#ex h2').textContent = 'In plain English';
    $('#exTopic').textContent = (c.topic ? topicName(c.topic) : '') + (lines.some((l) => l.auto) ? (c.topic ? ' · ' : '') + 'automatic' : '');
    const body = $('#exBody');
    body.innerHTML = '';
    box = build(lines);
    body.appendChild(Interact.plain(box));
    go(-1);
    ex.hidden = false; $('#exPanel').scrollTop = 0;
    haptic(1); if (!wasOpen) SFX.open();
    playing = true; label();
    timer = setTimeout(tick, 600);   // a moment to see the whole formula first
  }
  const toggle = () => { if (box) (playing ? pause() : resume()); };

  // Settings: a short formula that plays over and over at the chosen speed, to judge it by.
  // It stops by itself once Settings closes or the row is hidden.
  const SAMPLE = [['P(', 'the chance'], ['A', 'that A happens,'], [' | ', 'given that'], ['B', 'B has happened'], [')', '']];
  function sample(host) {
    let t = null, i = -1;
    const f = el('div', 'kf'), words = el('p', 'ke'), st = [];
    for (const [piece, said] of SAMPLE) {
      const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(piece);
      if (m[1]) f.append(m[1]);
      const fs = el('span', said ? 'ks' : 'kn', esc(m[2]));
      f.appendChild(fs);
      if (m[3]) f.append(m[3]);
      if (!said) continue;
      const ws = el('span', 'kw', esc(said));
      if (words.childNodes.length) words.append(' ');
      words.appendChild(ws);
      st.push({ f: fs, w: ws, said });
    }
    host.innerHTML = ''; host.classList.add('kar'); host.append(f, words);
    const show = (j) => {
      i = j;
      st.forEach((s, n) => { for (const x of [s.f, s.w]) { x.classList.toggle('on', n === j); x.classList.toggle('past', n < j); } });
      host.classList.toggle('end', j >= st.length);
    };
    const stopS = () => { clearTimeout(t); t = null; };
    const gone = () => !host.isConnected || !!host.closest('[hidden]');
    const step = () => {
      if (gone()) return stopS();
      if (i + 1 >= st.length) { show(st.length); t = setTimeout(() => { show(-1); t = setTimeout(step, 500); }, 1400); return; }
      show(i + 1);
      t = setTimeout(step, dur(st[i].said));
    };
    const restart = () => { stopS(); show(-1); if (!gone()) t = setTimeout(step, 350); };
    show(-1);
    return { restart, stop: stopS, get step() { return i; }, get running() { return !!t; } };
  }
  return { open, stop, toggle, linesFor, dur, syllables, speedOf, hasReadings, sample, SPEEDS, MIN, MAX, get on() { return !!box; } };
})();
