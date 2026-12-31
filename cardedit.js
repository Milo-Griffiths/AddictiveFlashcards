'use strict';
/* The parts of the Edit card / New card sheet beside the card's own text: its tags, and how cards with a tag are drawn.

   Tags are chips. × takes one off; typing finds the tags you already use, and offers to make a new tag or a new topic
   (a tag Topic::<name>, which is where topics come from unless each deck is a topic). Nothing changes until Save.
   Tapping a tag's name opens its maths layout and code colours (cardfmt.js), which every card with that tag shares,
   and which change at once. */

/* ---------- maths layout and code colours, for one topic, lecture, tag or deck ---------- */
const FmtUI = (() => {
  const MATHS = [['', 'Auto'], ['on', 'On'], ['off', 'Off']];
  let n = 0;
  // fills `box` with the two choices for `key`; `changed` runs after either changes
  function draw(box, key, changed = () => {}) {
    const id = 'fmt' + ++n, now = Fmt.get(key);
    box.innerHTML = `<div class="edf"><span class="edl" id="${id}">Maths layout</span><div class="seg three" role="radiogroup" aria-labelledby="${id}">${
      MATHS.map(([v, name]) => `<button type="button" role="radio" data-v="${v}">${name}</button>`).join('')}</div></div>
      <label class="edf"><span class="edl">Code colours</span><select class="fld">${Fmt.LANGS.map(([v, name]) => `<option value="${v}">${name}</option>`).join('')}</select></label>`;
    const btns = [...box.querySelectorAll('.seg button')], sel = box.querySelector('select');
    const mark = (v) => { for (const b of btns) { const on = b.dataset.v === (v || ''); b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on)); } };
    mark(now.m); sel.value = now.c || '';
    for (const b of btns) b.onclick = () => { Fmt.set(key, 'm', b.dataset.v); mark(b.dataset.v); redraw(); haptic(1); SFX.pick(); changed(); };
    sel.onchange = () => { Fmt.set(key, 'c', sel.value); redraw(); haptic(1); SFX.pick(); changed(); };
  }
  // the card on screen, and the one behind it
  function redraw() {
    if (cur && curEl && curEl.isConnected) redrawCur();
    if (nextEl && nextEl._card) { const el = makeCard(nextEl._card, true); el.dataset.tone = nextEl.dataset.tone; nextEl.replaceWith(el); nextEl = el; }
  }

  // Settings → Maths and code: pick a topic (or a tag, or a deck), then its two choices
  const pick = $('#sFmtFor'), box = $('#sFmt');
  function settings() {
    const tags = LS.get('tagList', []) || [], keep = pick.value;
    const topics = cfg.demo ? [...new Set(DEMO.map((c) => c.topic).filter(Boolean))].map((t) => 'tag:Topic::' + t)
      : byDecks() ? deckTopics.map((t) => 'deck:' + t) : topicKeys(tags).sort(topicOrder).map((t) => 'tag:Topic::' + t);
    const others = cfg.demo ? [] : tags.filter((t) => !/^(topic|lecture)::/i.test(t) && !TagBox.HIDE.test(t)).map((t) => 'tag:' + t);
    const lone = cfg.demo || topics.length ? [] : (LS.get('decks', []) || []).map((d) => 'deck:' + d);   // one deck and no topics: the deck itself
    pick.innerHTML = '';
    const group = (name, keys) => {
      if (!keys.length) return;
      const g = document.createElement('optgroup'); g.label = name;
      for (const k of keys) g.appendChild(new Option(Fmt.label(k), k));
      pick.appendChild(g);
    };
    group('Topics', topics); group('Decks', lone); group('Tags', others);
    const any = !!pick.options.length;
    $('#sFmtRow').hidden = box.hidden = !any; $('#sFmtNone').hidden = any;
    if (!any) return;
    const mine = cur && Fmt.keysOf(cur).find((k) => [...pick.options].some((o) => o.value === k && (o.value.startsWith('deck:') || /^tag:topic::/i.test(k))));
    pick.value = [...pick.options].some((o) => o.value === keep) ? keep : mine || pick.options[0].value;
    draw(box, pick.value, summary); summary();
  }
  // which ones have been changed, so they can be found again
  function summary() {
    const set = [...pick.options].filter((o) => Object.keys(Fmt.get(o.value)).length).map((o) => o.textContent);
    $('#sFmtSet').textContent = set.length ? `Changed for ${set.slice(0, 4).join(', ')}${set.length > 4 ? ` and ${set.length - 4} more` : ''}.` : '';
  }
  pick.onchange = () => { draw(box, pick.value, summary); SFX.tick(); };
  // the line under "Maths and code" in Settings
  const sum = () => { const n = [...pick.options].filter((o) => Object.keys(Fmt.get(o.value)).length).length; return !pick.options.length ? 'Automatic' : n ? `Changed for ${n} of ${pick.options.length}` : 'Automatic for everything'; };
  return { draw, settings, redraw, sum };
})();

/* ---------- tags ---------- */
const TagBox = (() => {
  const HIDE = /^(leech|marked|flowcards::.*)$/i;   // Anki's and the app's own marks: kept, but not shown
  const box = $('#edTagBox'), chips = $('#edTagList'), inp = $('#edTags'), sug = $('#edTagSug'), fmt = $('#edTagFmt');
  let tags = [], orig = '', known = [], open = null;
  const same = (a, b) => a.toLowerCase() === b.toLowerCase();
  const has = (t) => tags.some((x) => same(x, t));
  // what someone typed, as a tag: Anki's tags have no spaces, and these few signs mean something in its searches
  const tidy = (s) => s.trim().replace(/[*"\\,]/g, '').replace(/\s*::\s*/g, '::').replace(/\s+/g, '_').replace(/^(::)+|(::)+$/g, '');
  const topicOfTags = (l) => { const t = l.find((x) => x.startsWith('Topic::')); return t ? t.slice(7) : null; };
  const text = (t) => { const k = Fmt.kindOf('tag:' + t); return [k === 'topic' ? 'Topic' : k === 'lecture' ? 'Lecture' : '', Fmt.label('tag:' + t)]; };

  function start(list) {
    tags = (list || []).filter((t) => !HIDE.test(t)); orig = tags.join(' '); open = null;
    inp.value = ''; box.hidden = !list; known = LS.get('tagList', []) || [];
    draw();
    if (list && !cfg.demo) anki('getTags', {}, 8000).then((l) => { known = l || known; if (!$('#edit').hidden) suggest(); }).catch(() => {});
  }
  function add(t) {
    t = known.find((k) => same(k, t)) || t;   // written the way it already is in Anki
    if (!t || has(t)) return;
    if (/^Topic::/.test(t)) {                 // a card has one topic: the new one takes over, and a lecture of the old one goes
      tags = tags.filter((x) => !/^Topic::/.test(x) && !(/^Lecture::/.test(x) && !x.startsWith(`Lecture::${t.slice(7)}::`)));
    } else if (/^Lecture::/.test(t)) tags = tags.filter((x) => !/^Lecture::/.test(x));
    tags.push(t);
  }
  // text left in the box counts as a tag when you save
  function commit() {
    for (const p of inp.value.split(',')) { const t = tidy(p); if (t) add(t); }
    inp.value = '';
  }
  function draw() {
    if (open && !has(open)) open = null;
    chips.innerHTML = '';
    for (const t of tags) {
      const [kind, name] = text(t), c = document.createElement('span');
      c.className = 'lec etag' + (open === t ? ' on' : '');
      c.innerHTML = `<button type="button" class="etn">${kind ? `<small>${kind}</small> ` : ''}<span></span></button><button type="button" class="etx">×</button>`;
      const [n, x] = c.querySelectorAll('button');
      n.querySelector('span').textContent = name; n.setAttribute('aria-expanded', String(open === t));
      n.setAttribute('aria-label', `${kind ? kind + ' ' : 'Tag '}${name}: maths and code`); x.setAttribute('aria-label', `Take off ${name}`);
      n.onclick = () => { open = open === t ? null : t; draw(); haptic(1); SFX.tick(); };
      x.onclick = () => { tags = tags.filter((y) => y !== t); draw(); haptic(1); SFX.pick(false); };
      chips.appendChild(c);
    }
    chips.hidden = !tags.length;
    fmt.hidden = !open;
    if (open) { const [, name] = text(open); fmt.innerHTML = '<p class="muted"></p><div class="fmt2"></div>'; fmt.firstChild.textContent = `How every card tagged ${name} is shown`; FmtUI.draw(fmt.lastChild, 'tag:' + open); }
    $('#edTagHint').hidden = !tags.length || !!open;
    suggest();
  }
  // up to 6: tags that match what's typed (or, with nothing typed, ones used lately, then topics), and a new one
  function suggest() {
    const typed = inp.value.trim(), t = tidy(inp.value), low = typed.toLowerCase(), topic = topicOfTags(tags), fromTags = !byDecks();
    const pool = known.filter((k) => !HIDE.test(k) && !has(k)), name = (k) => Fmt.label('tag:' + k).toLowerCase();
    let list;
    if (typed) {
      const rank = (k) => (name(k).startsWith(low) ? 0 : name(k).includes(low) || k.toLowerCase().includes(t.toLowerCase()) ? 1 : 9);
      list = pool.map((k) => [rank(k), k]).filter(([r]) => r < 9).sort((a, b) => a[0] - b[0] || a[1].localeCompare(b[1])).map(([, k]) => k);
    } else {
      const late = (LS.get('tagLate', []) || []).filter((k) => pool.includes(k));
      const near = topic ? pool.filter((k) => k.startsWith(`Lecture::${topic}::`)) : fromTags ? pool.filter((k) => TOPIC_TAG.test(k)) : [];
      list = [...new Set([...late, ...near])];
    }
    sug.innerHTML = '';
    const btn = (label, tag, cls = '') => {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'lec ' + cls;
      const [kind] = label ? [''] : text(tag);
      b.innerHTML = `${kind ? `<small>${kind}</small> ` : ''}<span></span>`; b.querySelector('span').textContent = label || text(tag)[1];
      b.onmousedown = (e) => e.preventDefault();   // the keyboard stays up for the next one
      b.onclick = () => { add(tag); inp.value = ''; draw(); haptic(1); SFX.pick(); };
      sug.appendChild(b);
    };
    for (const k of list.slice(0, 6)) btn('', k);
    if (t) {
      const plain = !t.includes('::'), taken = (x) => has(x) || known.some((k) => same(k, x));
      if (fromTags && plain && !taken('Topic::' + t)) btn(`+ New topic “${typed}”`, 'Topic::' + t, 'new');
      if (!taken(t)) btn(`+ New tag “${typed}”`, t, 'new');
    }
    sug.hidden = !sug.children.length;
  }
  inp.oninput = () => { if (inp.value.includes(',')) { commit(); draw(); } else suggest(); };
  inp.onkeydown = (e) => {
    if (e.key === 'Enter') { e.preventDefault(); commit(); draw(); } else if (e.key === 'Backspace' && !inp.value && tags.length) { tags.pop(); draw(); }
  };
  const dirty = () => !box.hidden && (tags.join(' ') !== orig || !!inp.value.trim());
  const value = () => { commit(); draw(); return tags.slice(); };
  function used(list) { LS.set('tagLate', [...new Set([...list, ...(LS.get('tagLate', []) || [])])].slice(0, 6)); }

  // Saves `now` as the card's tags: every copy on the phone at once, Anki with the next send. Hidden marks stay as they are.
  function save(c, was, now) {
    const off = was.filter((t) => !HIDE.test(t) && !now.some((x) => same(x, t))), on = now.filter((t) => !was.some((x) => same(x, t)));
    if (!off.length && !on.length) return false;
    const all = [...was.filter((t) => !off.includes(t)), ...on];
    // Anki takes off the tags under a tag along with it (biology takes biology::cells too): put back the ones still wanted
    const back = all.filter((t) => !on.includes(t) && off.some((o) => t.toLowerCase().startsWith(o.toLowerCase() + '::')));
    if (c.note && !cfg.demo) {
      for (const tag of off) tagQueue.push({ note: c.note, on: false, tag });
      for (const tag of [...on, ...back]) tagQueue.push({ note: c.note, on: true, tag });
      LS.set('tagList', [...new Set([...(LS.get('tagList', []) || []), ...on])]);
      used(on);
    }
    const topic = topicOfTags(all), l = all.find((t) => t.startsWith('Lecture::')), lec = l ? l.slice(9) : null;
    eachCopy(c, (x) => { x.tags = all; if (byDecks()) { x.tagT = topic; x.tagL = lec; } else { x.topic = topic; x.lec = lec; } });
    if (c.note && !byDecks()) Search.topicChanged(c.note, topic);
    return true;
  }
  return { HIDE, start, dirty, value, used, save };
})();

// Runs `fn` on every copy of a card's note on the phone (a demo card has no note: just that card)
function eachCopy(c, fn) {
  if (cfg.demo || !c.note) { for (const x of [...deck, ...history.map((h) => h.card), cur, c]) if (x && x.id === c.id) fn(x); return; }
  markNote(c.note, c, fn);
  if (cur && cur.note === c.note) fn(cur);
  IDB.get('lcache').then((m) => { if (!m) return; for (const x of Object.values(m)) if (x && x.note === c.note) fn(x); IDB.set('lcache', m); });
  persist();
}

/* ---------- the explanation ---------- */
// The box under the card's fields. It's drawn with the same editor as they are (edField), so the HTML button works on it.
const ExBox = {
  f: null,
  start(html, media) {
    const box = $('#edEx'); box.innerHTML = '';
    this.f = edField('Explanation', html || '', media || {});
    this.f._ed.classList.add('exf'); this.f._ed.dataset.ph = 'Optional: why it’s right, an example, a way to remember it';
    // shown without anything that could run, and without what the card would leave out anyway
    this.f._safe = true; this.f._ed.innerHTML = edShow(safeHtml(this.f._raw), this.f._media); this.f._shown = this.f._ed.innerHTML;
    box.appendChild(this.f); this.blank();
    this.f._ed.addEventListener('input', () => this.blank());
    box.hidden = false;
  },
  clear() { this.f = null; $('#edEx').innerHTML = ''; $('#edEx').hidden = true; },
  // a box emptied by deleting still holds a stray <br>, which would hide the hint
  blank() { const ed = this.f._ed; ed.classList.toggle('blank', !ed.textContent.trim() && !ed.querySelector('img, svg, table, hr')); },
  dirty() { return !!this.f && edValue(this.f) !== this.f._orig; },
  // null when there's nothing in it
  value() {
    const h = this.f ? edValue(this.f).trim() : '', t = document.createElement('template'); t.innerHTML = h;
    return t.content.textContent.trim() || t.content.querySelector('img, svg, table, hr') ? h : null;
  },
  async save(c, html) {
    if (c.note && !cfg.demo) await ExStore.put(c.note, html);
    if (c.bad && c.note && !cfg.demo) tagQueue.push({ note: c.note, on: false, tag: BAD_TAG });   // rewritten: no longer a bad one
    eachCopy(c, (x) => { x.ex = html; x.bad = false; });
    if (c.note) Search.exChanged(c.note);
  },
};
