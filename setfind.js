'use strict';
/* "Find a setting" at the top of Settings: type a word, tap a result, and its page opens with that setting marked.
   Loaded after app.js (showPage). Everything it knows is in LIST, so it works offline. A new setting needs a line
   here: [what to point at, its name, other words people might type]. The page comes from where it is in index.html.
   A setting that isn't on offer right now (Anki's, while the cards are on this phone, say) isn't found either. */
const SetFind = (() => {
  const LIST = [
    ['#sSrc', 'Anki on a computer, or on this phone', 'source switch laptop mac pc iphone'],
    ['#sImport', 'Import a deck file', 'apkg colpkg csv text add download ankiweb upload'],
    ['#sDecks', 'Remove a deck', 'delete decks'],
    ['#sUrl', 'Your computer’s Anki address', 'connect connection url tailscale ankiconnect link'],
    ['#sKey', 'AnkiConnect password', 'api key'],
    ['#sDeck', 'Which deck', 'choose several all decks subject'],
    ['#sTopicsFrom', 'Topics come from', 'tags lectures'],
    ['#sMirror', 'Keep the whole deck on this phone', 'offline download copy without'],
    ['#sAhead', 'Study without Anki for up to', 'offline weeks days ahead download'],
    ['#sCode', 'Add a friend’s deck', 'code qr share'],
    ['#sScan', 'Scan a QR code', 'camera friend add deck'],
    ['#sShare', 'Share your deck', 'send friend export qr link file airdrop'],
    ['#sNew', 'New cards a day', 'limit daily number more fewer'],
    ['#sRev', 'Most reviews a day', 'limit daily number maximum cap due'],
    ['#sMix', 'Mix topics in new cards', 'shuffle order interleave random'],
    ['#sFlip', 'Mirror cards', 'reverse flip backwards definitions'],
    ['#rGoal', 'Daily goal', 'target cards streak'],
    ['#rAt1', 'Reminder times', 'notification notifications nudge remind alert hour'],
    ['#rOn', 'Turn on reminders', 'notification notifications nudge alert'],
    ['#rOff', 'Turn off reminders', 'notification notifications stop'],
    ['#sAutoEx', 'Show the explanation by itself', 'explain automatic hard again popup never'],
    ['#sSkipRead', 'Skip explanations I’ve already read', 'explain again seen'],
    ['#sReadSp', '“In words” reading speed', 'maths slower faster formula'],
    ['#sTheme', 'Theme', 'look colour color style appearance dark light mode background font'],
    ['#sStreak', 'Celebrate streaks and comebacks', 'animation animations effects fireworks combo'],
    ['#sSeason', 'Slow changes', 'season details theme effects background'],
    ['#sWear', 'Wear and tear', 'worn old cards effects'],
    ['#sSound', 'Sound', 'mute quiet noise audio volume effects'],
    ['#sCardAudio', 'Play sounds on cards by themselves', 'audio autoplay pronunciation voice'],
    ['#sHap', 'Vibration', 'haptic haptics buzz tick feel'],
    ['#sHapLv', 'How strong the vibration is', 'haptic haptics strength light medium'],
    ['#sFmtFor', 'Maths and code by topic', 'layout fractions powers latex colours colors syntax highlighting programming'],
    ['#bkMake', 'Make a backup', 'save progress export files icloud lose'],
    ['#bkRestore', 'Restore a backup', 'progress import recover'],
    ['#sWeb', 'Back up to AnkiWeb after studying', 'sync cloud'],
    ...[...document.querySelectorAll('#sTheme button')].map((b) => [b, `${b.textContent.trim()} theme`, `look style ${/^(paper|print|riso|letterpress|lcd|cork)$/.test(b.dataset.theme) ? 'light' : 'dark'}`]),
  ];
  const sheet = $('#sheet'), inp = $('#sFindQ'), out = $('#sHits');
  const words = (t) => t.toLowerCase().replace(/['’]/g, '').split(/[^a-z0-9]+/).filter(Boolean);
  // every word typed must start a word of the setting's name, its page's name or its other words; names count most
  function find(q) {
    const ask = words(q); if (!ask.length) return [];
    const hits = [];
    LIST.forEach(([at, name, more], i) => {
      const el = typeof at === 'string' ? $(at) : at, page = el && el.closest('.grp');
      if (!page || page.hidden || el.closest('[hidden]')) return;
      const title = page.querySelector('.gt b').textContent;
      let score = 0;
      for (const w of ask) {
        const by = (t) => words(t).findIndex((x) => x.startsWith(w)), n = by(name);
        const s = n === 0 ? 4 : n > 0 ? 3 : by(title) >= 0 ? 2 : by(more) >= 0 ? 1 : 0;
        if (!s) return;
        score += s;
      }
      hits.push({ el, name, title, page: page.id, score, i });
    });
    return hits.sort((a, b) => b.score - a.score || a.i - b.i).slice(0, 12);
  }
  function draw() {
    const q = inp.value.trim(), hits = find(q);
    sheet.classList.toggle('finding', !!q); out.hidden = !q;
    out.replaceChildren(...hits.map((h) => {
      const b = document.createElement('button'), n = document.createElement('b'), p = document.createElement('small');
      b.type = 'button'; b.className = 'sfHit'; n.textContent = h.name; p.textContent = h.title;
      b.append(n, p); b.onclick = () => go(h);
      return b;
    }));
    if (q && !hits.length) { const p = document.createElement('p'); p.className = 'muted'; p.textContent = `No setting found for “${q}”.`; out.append(p); }
  }
  let mark = 0;
  function go(h) {
    inp.blur(); showPage(h.page, true);
    const row = h.el.closest('#sTheme button, .tog, label') || h.el;
    for (const x of document.querySelectorAll('#sheet .found')) x.classList.remove('found');
    void row.offsetWidth; row.classList.add('found');
    row.scrollIntoView({ block: 'center' });
    clearTimeout(mark); mark = setTimeout(() => row.classList.remove('found'), 2200);
  }
  // true if there was something to clear
  function clear() { const had = !!inp.value; inp.value = ''; draw(); return had; }
  inp.addEventListener('input', draw);
  inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); const h = find(inp.value)[0]; if (h) go(h); } });
  return { find, clear, draw };
})();
