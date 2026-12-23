// Mirror cards: a definition card you know well sometimes comes back the other way round, showing the answer and
// asking for the term ("In Haskell, what is a functor?" → "In Haskell, what's the term for this?").
// It's made here from the card's own text, so there's nothing to write and nothing in Anki changes. The mirrored
// showing is a bonus: it comes later on a day you've already reviewed the card, and its grade is never sent.
// (mirror.js is something else: the copy of the whole deck kept on the phone.)
//
// Most cards don't turn round well, and a bad one is worse than none, so `of` only accepts a question that plainly
// names one term, and an answer that describes it in words without giving it away. When in doubt it returns null.
const Reverse = (() => {
  const GAP = 8;          // at least this many other cards between a card and its mirror
  const A_DAY = 5;        // mirrors a day, at most
  const REST = 21;        // days before the same card is mirrored again
  const KNOWN = 7;        // the card's interval (days) from which it counts as known
  const CHANCE = 1 / 3;   // how often a card that could be mirrored is

  const KIND = 'command|function|flag|option|operator|keyword|method|instruction|statement|tool|utility|directive|qualifier|specifier|combinator|type ?class|system call|signal|clause|register|gate';
  const NAMED = 'law|theorem|principle|rule|lemma|axiom|identity|inequality|paradox';
  // a term with one of these in it is really a longer question ("the difference between…", "the output if…")
  const NOT_TERM = /\b(?:and|or|vs|versus|between|if|when|where|that|which|who|whose|why|how|with|from|for|to|by|on|at|in|into|than|not|does|do|is|are|was|were|has|have|can|you|your|we|it|its|this|these|those|following|above|below|used|called|using|given|after|before|about|one|two|three|four|five|six|seven|eight|nine|ten|first|second|third|last|next|each|every|all|any|main|most|more|only|same|other|another|different|common|default|maximum|minimum|best|worst|average|usual|correct|key|many|some|there)\b/i;
  // "the … size" asks for a fact about something, not what the thing is
  const FACT = /\b(?:difference|purpose|result|output|value|type|types|complexity|role|effect|effects|order|size|number|cost|time|speed|range|probability|formula|equation|answer|name|names|syntax|signature|advantages?|disadvantages?|benefits?|drawbacks?|point|goal|aim|reasons?|causes?|examples?|steps?|parts?|stages?|components?|properties|rules|laws|kinds?|length|width|height|depth|year|date|capital|symbol|unit|units|definition|meaning|format|limit|precedence|state|status|return|requirements?|conditions?|problem|solution|structure|function)$/i;

  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const words = (t) => t.match(/\p{L}{2,}/gu) || [];
  const plain = (h) => h.replace(/<br\s*\/?>|<\/?(?:div|p)\b[^>]*>/gi, ' ').replace(/<[^>]+>/g, '').replace(/&nbsp;| /g, ' ')
    .replace(/&(?:#39|rsquo);/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
  const cap = (s) => (/^[a-z][a-z' ]/.test(s) ? s[0].toUpperCase() + s.slice(1) : s);   // not σ-algebra

  // the question as one line, with code as `code`; null if it holds anything but words and code
  function line(q) {
    const s = q.replace(/`/g, '').replace(/<code\b[^>]*>([\s\S]*?)<\/code>/gi, '`$1`').replace(/<\/?(?:b|i|u|em|strong|span|div|p|font)\b[^>]*>/gi, '')
      .replace(/(?:<br\s*\/?>\s*)+$/i, '');
    return /<[a-z!/]/i.test(s) ? null : s.replace(/&nbsp;| /g, ' ').replace(/&(?:#39|rsquo);|’/g, "'").replace(/\s+/g, ' ').trim();
  }

  const FORMS = [
    ['short', /^what (?:does|do) (?:the (?:acronym|abbreviation|initials|letters) )?(.+?) stand for\?$/i],
    ['does', new RegExp(`^what does (?:the )?(.+?)(?: (${KIND}))? do\\?$`, 'i')],
    ['does', new RegExp(`^what is (?:the )?(.+?)(?: (${KIND}))? used for\\?$`, 'i')],
    ['is', /^what (?:is|are) meant by (?:the term )?(?:an? |the )?(.+?)\?$/i],
    ['is', /^what does (?:the (?:term|word|phrase) )?(.+?) mean\?$/i],
    ['is', /^(?:define|give the definition of|what is the definition of) (?:the term )?(?:an? |the )?(.+?)[.?]?$/i],
    ['the', /^what (?:is|are) the (.+?)\?$/i],
    ['is', /^what (?:is|are) (?:an? )?(.+?)\?$/i],
  ];

  // { form, where, term, kind } for a question that asks what one named thing is, or null
  function termOf(q) {
    let s = line(q); if (!s) return null;
    let where = '';
    const m = s.match(/^((?:in|on|within|for) [^,?.]{1,60}), (?=what|define|give)/i);
    if (m) { where = m[1]; s = s.slice(m[0].length); }
    for (const [form, re] of FORMS) {
      const f = s.match(re); if (!f) continue;
      let term = f[1].trim(), kind = (f[2] || '').toLowerCase();
      const at = !where && term.match(/^(.+?) in (`?[A-Z][\w+#]*`?)$/);   // "What is a functor in Haskell?"
      if (at) { term = at[1]; where = 'In ' + at[2]; }
      const quoted = term.match(/^["“'‘](.+)["”'’]$/); if (quoted) term = quoted[1];
      const code = term.match(/^`([^`]+)`$/);
      if (code) {   // one name or flag, not a whole expression
        if (!/^(?:-{1,2})?[\w.:#$@-]{1,24}$|^(?:&(?:lt|gt|amp);|[^\w\s`]){1,4}$/.test(code[1])) return null;
      } else {
        const bare = term.replace(/ \([^()]+\)$/, ''), n = bare.split(' ').length;
        if (term.length > 60 || n > 5 || /[`,;:=?!/<>&"“”[\]{}]|\.(?!\w)|^\d+$/.test(bare) || !/\p{L}{2}/u.test(bare)) return null;
        const named = new RegExp(`^(?:${NAMED}) of `, 'i');
        const rest = bare.replace(named, '');
        if (/\bof\b/i.test(rest) || NOT_TERM.test(rest)) return null;
        if (form === 'the' && FACT.test(bare)) return null;
        if (form === 'does' && !kind) return null;   // "what does the kernel do?" describes a job many things could have
      }
      const nm = !kind && plain(term).match(new RegExp(`(?:^|\\s)(${NAMED})(?: of |$)`, 'i'));
      if (code && form === 'does' && !kind && /^-/.test(code[1])) kind = 'flag';
      if (nm && plain(term).toLowerCase() !== nm[1].toLowerCase()) kind = nm[1].toLowerCase();
      const own = plain(term.replace(/`/g, ''));
      if (where && new RegExp(`(^|[^\\p{L}])${esc(own)}([^\\p{L}]|$)`, 'iu').test(plain(where.replace(/`/g, '')))) return null;
      return { form, where, term, kind };
    }
    return null;
  }

  // the answer with the term blanked out wherever it names itself, or null if it isn't a description that stands alone
  function clueOf(a, t) {
    const pic = /<(?:img|svg)\b/i.test(a);
    let h = a.replace(/<img\b[^>]*>|<svg\b[\s\S]*?<\/svg>/gi, '');   // its labels could name the term: it waits for the reveal
    if (/<(?:pre|table|ul|ol|li|video|object|hr)\b/i.test(h)) return null;
    h = h.replace(/^(?:\s|&nbsp;|<br\s*\/?>)+|(?:\s|&nbsp;|<br\s*\/?>)+$/gi, '');
    if ((h.match(/<br\b|<\/div>|<\/p>/gi) || []).length > 2) return null;
    if (pic && /\b(?:diagram|picture|image|figure|shown|above|below)\b/i.test(h)) return null;
    const raw = t.term.replace(/`/g, ''), par = raw.match(/^(.+?) \(([^()]+)\)$/), names = par ? [par[1], par[2]] : [raw];
    let hits = 0;
    for (const n of names) {
      const word = /^\p{L}/u.test(n) && /\p{L}$/u.test(n);
      const re = new RegExp(word ? `(?<!\\p{L})${esc(n)}(?:e?s)?(?!\\p{L})` : `(?<![\\w-])${esc(n)}(?![\\w-])`, 'giu');
      h = h.split(/(<[^>]+>)/).map((p, i) => (i % 2 ? p : p.replace(re, () => { hits++; return '_____'; }))).join('');
    }
    if (hits > 2) return null;
    const text = plain(h), ws = words(text);
    const named = new RegExp(`^(?:${NAMED})$`).test(t.kind);
    if (ws.length < (t.form === 'short' ? 2 : t.form === 'does' ? 3 : named ? 0 : 4) || text.length < 8 || text.length > 260) return null;
    if (/^(?:yes|no|true|false|it depends|nothing|both|neither|same)\b/i.test(text) || /^(?:\d+[.)]|[-•])\s/.test(text)) return null;
    const code = (h.match(/<code\b[^>]*>[\s\S]*?<\/code>/gi) || []).map(plain).join('').length;
    if (code > text.length / 2) return null;
    // given away: every word of the name is still there in some form ("hash table": "a table filled by a hash function")
    if (t.form !== 'short') for (const n of names) {
      const own = words(n).filter((w) => w.length > 2 && !new RegExp(`^(?:the|${NAMED}|${KIND})$`, 'i').test(w)).map((w) => w.toLowerCase());
      const there = ws.map((w) => w.toLowerCase());
      if (own.length && own.every((w) => { const stem = w.slice(0, Math.max(4, Math.min(6, w.length - 2))); return there.some((x) => x.startsWith(stem)); })) return null;
    }
    return h;
  }

  const show = (s) => s.replace(/`([^`]+)`/g, '<code>$1</code>');
  // the card turned round: { q, a }, or null when it wouldn't work well that way
  function of(c) {
    if (!c || !c.q || !c.a) return null;
    if (/\\[([]|\[\$|\[latex\]|class=["']?latex\b|data-snd=/i.test(c.q + c.a)) return null;   // a formula isn't words, and the word's own sound would give it away
    const t = termOf(c.q); if (!t) return null;
    const clue = clueOf(c.a, t); if (!clue) return null;
    const ask = t.form === 'short' ? "what's the abbreviation for this?" : t.form === 'does' ? (t.kind ? `which ${t.kind} does this?` : 'what would you write to do this?')
      : t.kind ? `which ${t.kind} is this?` : /^`/.test(t.term) ? 'what would you write for this?' : "what's the term for this?";
    const pics = (c.a.match(/<img\b[^>]*>|<svg\b[\s\S]*?<\/svg>/gi) || []).join('');
    return { q: `${t.where ? show(t.where) + ', ' + ask : ask[0].toUpperCase() + ask.slice(1)}<br><br>${clue}`, a: `<b>${show(cap(t.term))}</b>${pics ? '<br>' + pics : ''}` };
  }

  /* ----- when one turns up ----- */
  const on = () => cfg.flip !== false;
  // `card` was just graded and has left today's cards. Sometimes its mirror joins them, a good few cards further on.
  function after(card, ease) {
    if (!on() || practice || ease < 3 || card.flip || card.repeat || card.isNew || card.learn || !((card.ivl || 0) >= KNOWN)) return null;
    if (view().filter((c) => !c.notBefore).length < GAP) return null;
    const day = ankiDay(), log = LS.get('flips', {}), old = dayAfter(day, -REST);
    if ((log[card.id] || '') > old || Object.values(log).filter((d) => d === day).length >= A_DAY) return null;
    if (!cfg.demo && Math.random() >= CHANCE) return null;   // the demo always shows its one
    const m = of(card); if (!m) return null;
    const c = { ...card, ...m, flip: day, next: null, notBefore: 0, extra: null, stay: null };
    deck.splice(posAfter(GAP + ((Math.random() * 5) | 0)), 0, c); total++;
    for (const k of Object.keys(log)) if (log[k] <= old) delete log[k];
    log[card.id] = day; LS.set('flips', log);
    return c;
  }
  // that grade was undone, so its mirror goes too
  function undo(id) {
    const n = deck.length; deck = deck.filter((c) => !(c.flip && c.id === id)); total -= n - deck.length;
    const log = LS.get('flips', {}); delete log[id]; LS.set('flips', log);
  }
  // yesterday's leave with their day, before the real card can come round again
  const expire = () => clear((c) => c.flip !== ankiDay());
  // switched off in Settings: the ones still waiting leave
  function clear(which = () => true) {
    const list = practice ? practice.saved : null, was = list ? list.deck : deck, left = was.filter((c) => !(c.flip && which(c)));
    if (left.length === was.length) return;
    if (list) { list.deck = left; list.total -= was.length - left.length; if (list.cur && list.cur.flip && which(list.cur)) list.cur = null; }
    else { deck = left; total -= was.length - left.length; if (cur && cur.flip && which(cur)) cur = null; render(!cur); }
    persist();
  }
  return { of, on, after, undo, clear, expire, GAP, A_DAY, REST };
})();
