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
  const esc = (t) => String(t || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/&lt;(\/?)(sub|sup|b|i)&gt;/g, '<$1$2>');
  // long enough to read the phrase: about 20 characters a second, never rushed, never dragging
  const dur = (words) => Math.min(3400, Math.max(1150, 700 + 50 * words.replace(/<[^>]+>/g, '').length));
  const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };

  function build(lines) {
    steps = [];
    const wrap = el('div', 'kar'), both = new Set(lines.map((l) => l.s)).size > 1;
    let side = null;
    for (const l of lines) {
      const line = el('div', 'kl');
      if (both && l.s !== side) line.appendChild(el('div', 'kside', l.s === 'q' ? 'In the question' : 'In the answer'));
      side = l.s;
      const f = el('div', 'kf'), words = el('p', 'ke');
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
        steps.push({ f: fs, w: ws, line, ms: dur(said) });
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
    timer = setTimeout(tick, steps[k].ms);
  }
  function resume() {
    clearTimeout(timer); playing = true;
    if (k >= steps.length) go(-1);
    if (k < 0) { label(); timer = setTimeout(tick, 350); return; }
    label(); timer = setTimeout(tick, steps[k].ms);   // carry on after the one that's lit
  }
  function pause() { clearTimeout(timer); playing = false; label(); }
  function stop() { clearTimeout(timer); playing = false; steps = []; k = -1; box = null; }

  // `revealed`: the answer is showing, so its formulas may be read too
  function open(c, revealed) {
    const rd = rdOf(c), lines = (rd || []).filter((l) => l && Array.isArray(l.p) && (revealed || l.s === 'q'));
    if (!lines.length) return;
    stop();
    const ex = $('#ex'), wasOpen = !ex.hidden;
    exCard = null;
    ex.dataset.mode = 'read'; ex.dataset.tone = toneOf.get(c) ?? 0;
    $('#exCard').hidden = true; $('#exBad').hidden = true;
    $('#ex h2').textContent = 'In plain English';
    $('#exTopic').textContent = c.topic ? topicName(c.topic) : '';
    const body = $('#exBody');
    body.innerHTML = '';
    box = build(lines);
    body.appendChild(box);
    go(-1);
    ex.hidden = false; $('#exPanel').scrollTop = 0;
    haptic(1); if (!wasOpen) SFX.open();
    playing = true; label();
    timer = setTimeout(tick, 600);   // a moment to see the whole formula first
  }
  const toggle = () => { if (box) (playing ? pause() : resume()); };
  return { open, stop, toggle, get on() { return !!box; } };
})();
