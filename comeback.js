/* Comeback cards: a card you used to keep missing, and now get right, gets a tiny flourish of its own. Your old
   misses appear as a row of small marks on a slip at the foot of the card, each is made good, and it's signed off
   in the theme's own hand (a pen tick on Paper, hearts refilling on LCD, a gold star on Cork...).
   - A comeback is a review you got right (Good or Easy) on a card missed MISSES or more times that had been away
     for at least AWAY days. Getting it back minutes or a day after missing it doesn't count, nor does practice.
   - Once per comeback: it's remembered on the phone (LS 'comebacks', card id → misses at the time), and the same
     card only gets another after MISSES more misses.
   - It never waits for a tap or takes one, and it goes early once you turn the next card.
   Everything comes from the card's own copy on the phone, so it needs no Anki and no network.
   Settings → Sound and vibration → Celebrate streaks and comebacks turns it off. Looks are in comeback.css.
   Loaded before app.js; LS and the theme are read only when called. */
const Comeback = (() => {
  const MISSES = 3, AWAY = 4, SHOW = 2100, LEAST = 1300, MOST = 6;   // LEAST: shown this long even if you've moved on; MOST: marks drawn at most

  // how many misses this answer makes up for, or 0 if it isn't a comeback
  function of(card, ease, seen = LS.get('comebacks', {})) {
    const misses = card.lapses || 0, away = card.gap || card.ivl || 0;   // gap: an offline repeat's own wait
    if (ease < 3 || card.isNew || card.learn || card.relearn || away < AWAY) return 0;
    return misses - (seen[card.id] || 0) >= MISSES ? misses : 0;
  }
  // remember it, and give back what was there before (for undo)
  function note(card, misses) {
    const seen = LS.get('comebacks', {}), was = seen[card.id] || 0;
    seen[card.id] = misses; LS.set('comebacks', seen);
    return { id: card.id, was };
  }
  function forget({ id, was }) {
    const seen = LS.get('comebacks', {});
    if (was) seen[id] = was; else delete seen[id];
    LS.set('comebacks', seen); clear();
  }

  // ---- the drawings: miss in a 14-unit box, hit in a 22-unit box. .d paths draw themselves in, .f shapes fade in ----
  const p = (d, cls = '') => `<path d="${d}"${cls && ` class="${cls}"`} pathLength="1"/>`;
  const cross = p('M3 3.4 C6 6 8.4 8.2 11 11') + p('M11 3 C8.6 5.6 5.8 8.4 3.2 11.2');
  const tick = p('M3.5 12 C6 14 7.6 16 9 18.5 C11.5 12.5 14.8 7.6 19.5 3.5', 'd');
  const pixels = (rows) => rows.flatMap((r, y) => [...r].map((ch, x) => (ch === ' ' ? '' : `<rect x="${x}" y="${y}" width="1.02" height="1.02"${ch === 'o' ? ' class="f"' : ''}/>`))).join('');
  const star = (r, k = .42) => 'M' + Array.from({ length: 10 }, (_, i) => { const a = i * Math.PI / 5 - Math.PI / 2, q = i % 2 ? r * k : r; return `${(11 + Math.cos(a) * q).toFixed(1)} ${(11 + Math.sin(a) * q).toFixed(1)}`; }).join('L') + 'Z';
  const LOOKS = {
    classic: { word: 'Comeback', miss: '<circle cx="7" cy="7" r="3"/>', hit: '<path class="f" d="M11 1 C11.8 7.6 14.4 10.2 21 11 C14.4 11.8 11.8 14.4 11 21 C10.2 14.4 7.6 11.8 1 11 C7.6 10.2 10.2 7.6 11 1Z"/>' },
    paper: { word: 'Got it this time', miss: cross, hit: tick },
    print: { word: 'Corrected', miss: p('M3 3 L11 11') + p('M11 3 L3 11'), hit: p('M3 12 L9 18 L20 4', 'd') },
    terminal: { word: 'recovered', miss: '<text x="7" y="11.5">x</text>', hit: '', ok: '[ok]' },
    graphite: { word: 'Comeback', miss: p('M4.5 11.5 L9.5 2.5'), hit: p('M11 2 A9 9 0 1 1 10.9 2', 'd') + p('M7 11.4 L10 14.4 L15.4 8', 'd') },
    chalk: { word: 'Got it!', miss: cross, hit: tick },
    blueprint: { word: (n) => `Rev ${n + 1} passed`, miss: '<circle cx="7" cy="7" r="5"/>' + p('M4.6 4.6 L9.4 9.4') + p('M9.4 4.6 L4.6 9.4'), hit: p('M11 2 A9 9 0 1 1 10.9 2', 'd') + p('M7 11.4 L10 14.4 L15.4 8', 'd') },
    riso: { word: 'Comeback', miss: '<circle cx="7" cy="7" r="4"/>', hit: `<path class="f under" d="${star(10, .5)}"/><path class="f" d="${star(10, .5)}"/>` },
    letterpress: { word: 'At long last', miss: '<path d="M7 2.5 L11.5 7 L7 11.5 L2.5 7Z"/>', hit: '<path class="f" d="M11 20 C10.4 15 10.4 11 11 2 C11.6 11 11.6 15 11 20Z M10.4 13 C5 13.4 2.6 10 2.4 5.6 C7 6 10 8.4 10.4 13Z M11.6 13 C17 13.4 19.4 10 19.6 5.6 C15 6 12 8.4 11.6 13Z"/>' },
    status: { word: 'Weakness beaten', miss: '<path d="M7 1.8 L12.2 7 L7 12.2 L1.8 7Z"/>', hit: p('M5 12 L11 6 L17 12', 'd') + p('M5 18 L11 12 L17 18', 'd') },
    lcd: { word: '1UP', miss: pixels([' XX XX ', 'XooXooX', 'XoooooX', ' XoooX ', '  XoX  ', '   X   ']), box: '-.2 -.6 7.4 7.4', hit: '' },
    cork: { word: 'Got it!', miss: cross, hit: `<path class="f" d="${star(10.5, .5)}"/>` },
  };

  let el = null, timer = 0, since = 0;
  function clear() { clearTimeout(timer); if (el) el.remove(); el = null; }
  function leave() {   // the next card was turned, or its time is up: fade out, once it has been seen
    if (!el || el.classList.contains('bye')) return;
    clearTimeout(timer);
    const left = since + LEAST - Date.now();
    if (left > 0) { timer = setTimeout(leave, left); return; }
    el.classList.add('bye'); timer = setTimeout(clear, 180);
  }
  function play(misses) {
    clear();
    const k = LOOKS[document.documentElement.dataset.theme] || LOOKS.classic, n = Math.min(misses, MOST);
    el = document.createElement('div'); el.id = 'comeback'; el.style.setProperty('--n', n);
    el.setAttribute('role', 'status'); el.setAttribute('aria-label', `Comeback: missed ${misses} times before, right this time`);
    el.innerHTML = `<span class="ms">${Array.from({ length: n }, (_, i) => `<svg viewBox="${k.box || '0 0 14 14'}" style="--i:${i}" aria-hidden="true">${k.miss}</svg>`).join('')}</span>`
      + (k.hit ? `<svg class="hit" viewBox="0 0 22 22" aria-hidden="true">${k.hit}</svg>` : k.ok ? `<i class="hit">${k.ok}</i>` : '')
      + `<b>${typeof k.word === 'function' ? k.word(misses) : k.word}</b>`;
    document.body.appendChild(el); since = Date.now();
    timer = setTimeout(leave, SHOW);
  }
  return { of, note, forget, play, leave, clear, themes: Object.keys(LOOKS), MISSES, AWAY };
})();
