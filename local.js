'use strict';
/* Decks kept on this phone, for studying with no computer.
   Cards imported from an Anki deck file (see apkg.js) live in their own IndexedDB database, 'flowcards-phone',
   and are scheduled here with FSRS-6, Anki's own scheduler, using its default settings (90% desired retention).
   The rest of the app doesn't know the difference: Local.call() answers the same AnkiConnect requests the app
   sends to Anki on a computer (findCards, cardsInfo, answerCards, …), so every feature works the same way. */

// makeLocal({db, mirror}) makes another store like it: mirror.js keeps a copy of a whole Anki deck in one,
// scheduled by sched.js with the deck's own Anki settings (opt.mirror holds those hooks).
function makeLocal(opt = {}) {
  const DB = opt.db || 'flowcards-phone', M = opt.mirror || null;
  /* ---------- days ---------- */
  // Anki's day starts at 4am (a copy of an Anki deck follows that collection's own hour). A day is a whole
  // number (days since 1970) so due dates compare as numbers.
  let ROLL = 4;
  const dayNo = (ms = Date.now()) => { const d = new Date(ms - ROLL * 3600e3); return Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5); };
  const dayStart = (n) => { const d = new Date(n * 864e5); return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), ROLL).getTime(); };
  const LEARN_AHEAD = 20 * 60e3;                                // like Anki: learning cards due within 20 min count as due

  /* ---------- FSRS-6 (Anki's default parameters) ---------- */
  const W = [0.212, 1.2931, 2.3065, 8.2956, 6.4133, 0.8334, 3.0194, 0.001, 1.8722, 0.1666, 0.796, 1.4835, 0.0614, 0.2629, 1.6483, 0.6014, 1.8729, 0.5425, 0.0912, 0.0658, 0.1542];
  const DECAY = -W[20], FACTOR = Math.pow(0.9, 1 / DECAY) - 1, RETAIN = 0.9, S_MIN = 0.001, S_MAX = 36500, MAX_IVL = 36500;
  const clampD = (d) => Math.min(10, Math.max(1, d));
  const clampS = (s) => Math.min(S_MAX, Math.max(S_MIN, s));
  const retr = (t, s) => Math.pow(1 + FACTOR * t / s, DECAY);
  const initD = (g) => W[4] - Math.exp(W[5] * (g - 1)) + 1;    // not clamped: the mean reversion uses it as is
  const nextD = (d, g) => { const nd = d + (-W[6] * (g - 3)) * (10 - d) / 9; return clampD(W[7] * (initD(4) - nd) + nd); };
  function nextS(s, d, t, g) {
    if (t === 0) {                                              // a second answer the same day (learning steps)
      let inc = Math.exp(W[17] * (g - 3 + W[18])) * Math.pow(s, -W[19]);
      if (g >= 2) inc = Math.max(inc, 1);                       // (as Anki does: only Again lowers it the same day)
      return clampS(s * inc);
    }
    const r = retr(t, s);
    if (g === 1) {
      const f = W[11] * Math.pow(d, -W[12]) * (Math.pow(s + 1, W[13]) - 1) * Math.exp((1 - r) * W[14]);
      return clampS(Math.min(f, s / Math.exp(W[17] * W[18])));
    }
    const mult = g === 2 ? W[15] : g === 4 ? W[16] : 1;
    return clampS(s * (1 + Math.exp(W[8]) * (11 - d) * Math.pow(s, -W[9]) * (Math.exp((1 - r) * W[10]) - 1) * mult));
  }
  // the memory after answering g: {s, d}; mem is null for a card never answered
  const remember = (mem, t, g) => (mem ? { s: nextS(mem.s, mem.d, t, g), d: nextD(mem.d, g) } : { s: clampS(W[g - 1]), d: clampD(initD(g)) });
  const ivlOf = (s) => Math.min(MAX_IVL, Math.max(1, Math.round(s / FACTOR * (Math.pow(RETAIN, 1 / DECAY) - 1))));

  // Anki's interval fuzz, so cards learnt together don't all come back on the same day. Seeded by the card and
  // its review count, so the interval shown while you drag is the one you get.
  function fuzz(ivl, min, seed) {
    if (ivl < 2.5) return Math.max(min, ivl);
    let delta = 1;
    for (const [a, b, f] of [[2.5, 7, 0.15], [7, 20, 0.1], [20, Infinity, 0.05]]) delta += f * Math.max(0, Math.min(ivl, b) - a);
    const lo = Math.max(min, Math.max(2, Math.round(ivl - delta))), hi = Math.max(lo, Math.min(MAX_IVL, Math.round(ivl + delta)));
    let h = (Math.floor(seed) % 2147483647) >>> 0; h = Math.imul(h ^ (h >>> 16), 2246822519); h = Math.imul(h ^ (h >>> 13), 3266489917); h = (h ^ (h >>> 16)) >>> 0;
    return Math.min(hi, lo + Math.floor((h / 4294967296) * (hi - lo + 1)));
  }

  /* ---------- the scheduler ---------- */
  const DEFAULT_CONF = { learn: [1, 10], relearn: [10], newPerDay: 20, revPerDay: 200 };
  const confOf = (c) => { const d = col && col.decks[c.did]; return (d && d.conf && d.conf.learn) ? d.conf : DEFAULT_CONF; };
  const memOf = (c) => (c.s > 0 && c.d > 0 ? { s: c.s, d: c.d } : null);
  const elapsed = (c, now) => (c.lr ? Math.max(0, dayNo(now) - dayNo(c.lr)) : 0);
  const hardWait = (steps, i) => (i === 0 ? (steps.length > 1 ? (steps[0] + steps[1]) / 2 : Math.min(steps[0] * 1.5, steps[0] + 1440)) : steps[i]);

  // The card's next state for each answer: [again, hard, good, easy], each {type, queue, due, ivl, left, s, d, lapses}
  // plus wait (ms until it's shown again). Mirrors Anki's v3 rules: learning steps, then FSRS intervals.
  function outcomes(c, now = Date.now()) {
    const conf = confOf(c), t = elapsed(c, now), mem = memOf(c), today = dayNo(now), seed = c.id + (c.reps || 0);
    const mems = [1, 2, 3, 4].map((g) => remember(mem, c.type === 0 ? 0 : t, g));
    const review = (g, ivl) => ({ type: 2, queue: 2, due: today + ivl, ivl, left: 0, ...mems[g - 1], lapses: c.lapses || 0, wait: ivl * 864e5 });
    const learn = (g, type, left, mins) => ({ type, queue: 1, due: now + mins * 60e3, ivl: 0, left, ...mems[g - 1], lapses: c.lapses || 0, wait: mins * 60e3 });
    if (c.type === 2) {                                         // a review card
      const steps = conf.relearn;
      const againIvl = ivlOf(mems[0].s);
      const again = steps.length ? { ...learn(1, 3, steps.length, steps[0]), ivl: againIvl } : review(1, againIvl);
      again.lapses = (c.lapses || 0) + 1;
      let h = fuzz(ivlOf(mems[1].s), 1, seed), g = fuzz(ivlOf(mems[2].s), 1, seed + 1), e = fuzz(ivlOf(mems[3].s), 1, seed + 2);
      h = Math.min(h, g); g = Math.max(g, h + 1); e = Math.max(e, g + 1);
      return [again, review(2, h), review(3, g), review(4, e)];
    }
    // new, learning or relearning: walk the steps
    const relearn = c.type === 3, steps = relearn ? conf.relearn : conf.learn, type = relearn ? 3 : 1;
    const i = c.type === 0 ? 0 : Math.max(0, Math.min(steps.length - 1, steps.length - (c.left || 0)));
    const grad = (g) => {                                       // leave the steps: a review card again
      const good = fuzz(ivlOf(mems[2].s), 1, seed + 1);
      return review(g, g === 4 ? fuzz(Math.max(ivlOf(mems[3].s), good + 1), good + 1, seed + 2) : g === 2 ? Math.min(good, fuzz(ivlOf(mems[1].s), 1, seed)) : good);
    };
    if (!steps.length) return [1, 2, 3, 4].map(grad);
    return [
      learn(1, type, steps.length, steps[0]),
      learn(2, type, steps.length - i, hardWait(steps, i)),
      i + 1 < steps.length ? learn(3, type, steps.length - i - 1, steps[i + 1]) : grad(3),
      grad(4),
    ];
  }
  const label = (o) => {
    if (o.queue === 2) { const d = o.ivl; return d < 30 ? `${d}d` : d < 365 ? `${+(d / 30).toFixed(1)}mo` : `${+(d / 365).toFixed(1)}y`; }
    const m = o.wait / 60e3; return m < 60 ? `${Math.max(1, Math.round(m))}m` : m < 1440 ? `${+(m / 60).toFixed(1)}h` : `${+(m / 1440).toFixed(1)}d`;
  };

  /* ---------- storage ---------- */
  // cards: {id, nid, did, ord, type (0 new, 1 learn, 2 review, 3 relearn), queue (0 new, 1 learn, 2 review, -1 suspended),
  //   due (new: position, learn: ms, review: day), ivl, left (steps left), reps, lapses, s, d (FSRS memory), lr (last answer, ms), first (first answer, ms)}
  // notes: {id, guid, mid, flds: [html], tags: [..]}   revlog: {id (ms), cid, ease, ivl, lastIvl, factor, time, type}
  // meta 'models': {id: {id, name, type (1 = cloze), flds: [names], tmpls: [{name, qfmt, afmt}]}}   meta 'decks': {id: {id, name, conf}}
  let dbp = null, col = null, loading = null;
  const open = () => dbp || (dbp = new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => {
      const db = r.result;
      for (const s of ['cards', 'notes', 'revlog']) db.createObjectStore(s, { keyPath: 'id' });
      db.createObjectStore('media'); db.createObjectStore('meta');
    };
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  }));
  const req = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  async function write(fn, stores = ['cards', 'notes', 'revlog', 'media', 'meta']) {
    const db = await open();
    return new Promise((res, rej) => {
      const t = db.transaction(stores, 'readwrite');
      fn((s) => t.objectStore(s));
      t.oncomplete = () => res(); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error || new Error('Saving was cancelled'));
    });
  }
  async function load() {
    if (col) return col;
    return loading || (loading = (async () => {
      const db = await open(), t = db.transaction(['cards', 'notes', 'revlog', 'meta']);
      const [cards, notes, revlog, models, decks] = await Promise.all([
        req(t.objectStore('cards').getAll()), req(t.objectStore('notes').getAll()), req(t.objectStore('revlog').getAll()),
        req(t.objectStore('meta').get('models')), req(t.objectStore('meta').get('decks')),
      ]);
      col = { cards: new Map(cards.map((c) => [c.id, c])), notes: new Map(notes.map((n) => [n.id, n])), revlog: new Map(), models: models || {}, decks: decks || {} };
      for (const r of revlog.sort((a, b) => a.id - b.id)) (col.revlog.get(r.cid) || col.revlog.set(r.cid, []).get(r.cid)).push(r);
      loading = null;
      return col;
    })().catch((e) => { loading = null; throw e; }));
  }

  /* ---------- search (the part of Anki's search language the app uses) ---------- */
  // Anki buries a card for the rest of the day (queue -2 / -3); a copy of an Anki deck also buries a card's
  // siblings for the day after one is answered (c.bury = that day), as Anki does when its deck says to.
  const buried = (c, today) => c.queue === -2 || c.queue === -3 || c.bury === today;
  const isDue = (c, x) => !buried(c, x.today) && ((c.queue === 2 && c.due <= x.today) || (c.queue === 3 && c.due <= x.today) || (c.queue === 1 && c.due <= x.now + LEARN_AHEAD));
  const glob = (p) => new RegExp('^' + p.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$', 'is');
  const strip = (h) => String(h || '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
  function tokens(s) {
    const out = []; let i = 0;
    while (i < s.length) {
      const ch = s[i];
      if (/\s/.test(ch)) { i++; continue; }
      if (ch === '(' || ch === ')') { out.push(ch); i++; continue; }
      let t = '', quoted = false;
      while (i < s.length && !/\s/.test(s[i]) && s[i] !== '(' && s[i] !== ')') {
        if (s[i] === '"') {                                      // "deck:a b" or deck:"a b", with \" inside
          quoted = true; i++;
          while (i < s.length && s[i] !== '"') { if (s[i] === '\\' && i + 1 < s.length) i++; t += s[i++]; }
          i++;
        } else if (s[i] === '\\' && i + 1 < s.length) { t += s[i + 1]; i += 2; } else t += s[i++];
      }
      out.push(!quoted && /^(or|and)$/i.test(t) ? t.toUpperCase() : { t });
    }
    return out;
  }
  function parse(query) {
    const tk = tokens(query); let i = 0;
    const orExpr = () => { const xs = [andExpr()]; while (tk[i] === 'OR') { i++; xs.push(andExpr()); } return xs.length > 1 ? { or: xs } : xs[0]; };
    const andExpr = () => {
      const xs = [];
      while (i < tk.length && tk[i] !== ')' && tk[i] !== 'OR') { if (tk[i] === 'AND') { i++; continue; } xs.push(unary()); }
      return { and: xs };
    };
    const unary = () => {
      const x = tk[i];
      if (x === '(') { i++; const e = orExpr(); if (tk[i] === ')') i++; return e; }
      i++;
      if (typeof x !== 'object') return { and: [] };
      let t = x.t, neg = false;
      if (t.startsWith('-') && t.length > 1) { neg = true; t = t.slice(1); }
      else if (t === '-' && tk[i] === '(') { i++; const e = orExpr(); if (tk[i] === ')') i++; return { not: e }; }
      const term = { term: t };
      return neg ? { not: term } : term;
    };
    return orExpr();
  }
  function termTest(t) {
    const m = /^([a-z_]+):([\s\S]*)$/i.exec(t);
    if (!m) { const re = glob('*' + t + '*'); return (c, n) => n.flds.some((f) => re.test(strip(f))); }
    const key = m[1].toLowerCase(), v = m[2];
    if (key === 'deck') {
      if (v === '*') return () => true;
      const re = glob(v), kid = glob(v + '::*');
      return (c) => { const d = col.decks[c.did], name = d ? d.name : ''; return re.test(name) || kid.test(name); };
    }
    if (key === 'tag') {
      if (v.toLowerCase() === 'none') return (c, n) => !n.tags.length;
      const re = glob(v), kid = glob(v + '::*');
      return (c, n) => n.tags.some((x) => re.test(x) || kid.test(x));
    }
    if (key === 'is') {
      const k = v.toLowerCase();
      if (k === 'new') return (c) => c.type === 0;
      if (k === 'learn') return (c) => c.queue === 1 || c.queue === 3;
      if (k === 'review') return (c) => c.type === 2 || c.type === 3;
      if (k === 'suspended') return (c) => c.queue === -1;
      if (k === 'buried') return (c, n, x) => buried(c, x.today);
      if (k === 'due') return (c, n, x) => isDue(c, x);
      return () => false;
    }
    if (key === 'nid') { const ids = new Set(v.split(',').map(Number)); return (c) => ids.has(c.nid); }
    if (key === 'cid') { const ids = new Set(v.split(',').map(Number)); return (c) => ids.has(c.id); }
    if (key === 'flag') { const k = +v; return (c) => ((c.flags || 0) & 7) === k; }
    if (key === 'introduced') { const n = Math.max(1, +v || 1); return (c, _, x) => !!c.first && c.first >= dayStart(x.today - n + 1); }
    if (key === 'rated' && v.includes(':')) {   // rated:7:1 = answered Again in the last 7 days
      const [n, ease] = v.split(':').map(Number);
      return (c, _, x) => (col.revlog.get(c.id) || []).some((r) => r.ease === ease && r.id >= dayStart(x.today - Math.max(1, n || 1) + 1));
    }
    if (key === 'rated') { const n = Math.max(1, +v || 1); return (c, _, x) => !!c.lr && c.lr >= dayStart(x.today - n + 1); }
    if (key === 'prop') {
      const p = /^([a-z]+)(<=|>=|!=|=|<|>)(-?[\d.]+)$/i.exec(v);
      if (!p) return () => false;
      const [, prop, op, num] = p, k = +num;
      const cmp = { '<': (a) => a < k, '>': (a) => a > k, '<=': (a) => a <= k, '>=': (a) => a >= k, '=': (a) => a === k, '!=': (a) => a !== k }[op];
      const pl = prop.toLowerCase();
      if (pl === 'ivl') return (c) => c.type === 2 && cmp(c.ivl || 0);
      if (pl === 'due') return (c, _, x) => (c.queue === 2 || c.queue === 3 ? cmp(c.due - x.today) : c.queue === 1 ? cmp(dayNo(c.due) - x.today) : false);
      if (pl === 'reps') return (c) => cmp(c.reps || 0);
      if (pl === 'lapses') return (c) => cmp(c.lapses || 0);
      if (pl === 'r') return (c, _, x) => c.type !== 0 && c.s > 0 && cmp(+retr(elapsed(c, x.now), c.s).toFixed(4));
      if (pl === 's') return (c) => c.s > 0 && cmp(c.s);
      if (pl === 'd') return (c) => c.d > 0 && cmp(c.d);
      return () => false;
    }
    // field:text
    return (c, n) => {
      const mdl = col.models[n.mid]; if (!mdl) return false;
      const f = mdl.flds.findIndex((x) => x.toLowerCase() === key);
      return f >= 0 && glob(v).test(strip(n.flds[f]));
    };
  }
  function compile(e) {
    if (e.or) { const xs = e.or.map(compile); return (c, n, x) => xs.some((f) => f(c, n, x)); }
    if (e.and) { const xs = e.and.map(compile); return (c, n, x) => xs.every((f) => f(c, n, x)); }
    if (e.not) { const f = compile(e.not); return (c, n, x) => !f(c, n, x); }
    return termTest(e.term);
  }
  function find(query) {
    const test = compile(parse(String(query || ''))), x = { today: dayNo(), now: Date.now() }, out = [];
    for (const c of col.cards.values()) { const n = col.notes.get(c.nid); if (n && test(c, n, x)) out.push(c.id); }
    return out.sort((a, b) => a - b);
  }

  /* ---------- card templates ---------- */
  const isEmpty = (v) => /^(?:\s|&nbsp;|<\/?(?:br|div)\s*\/?>)*$/i.test(v || '');
  const CLOZE = /\{\{c(\d+(?:,\d+)*)::((?:(?!\{\{c\d)[\s\S])*?)(?:::((?:(?!\{\{c\d)[\s\S])*?))?\}\}/;
  function cloze(text, num, answer, only) {
    let s = text || '', guard = 0;
    const picked = [];
    while (CLOZE.test(s) && guard++ < 500) {
      s = s.replace(CLOZE, (all, ns, body, hint) => {
        const on = ns.split(',').map(Number).includes(num);
        if (on) picked.push(body);
        if (!on) return body;
        return answer ? `<span class="cloze">${body}</span>` : `<span class="cloze">[${hint ? hint : '...'}]</span>`;
      });
    }
    return only ? picked.join(', ') : s;
  }
  const furigana = (s, mode) => String(s).replace(/ ?([^ >]+?)\[(.+?)\]/g, (all, base, read) => (mode === 'kana' ? read : mode === 'kanji' ? base : `<ruby><rb>${base}</rb><rt>${read}</rt></ruby>`));
  function renderTemplate(tpl, ctx) {
    // a tree of {{#Field}}…{{/Field}} sections, {{^Field}}…{{/Field}} inverted sections and {{filters:Field}} tags
    const parts = String(tpl || '').split(/(\{\{[\s\S]*?\}\})/);
    const root = { kids: [] }, stack = [root];
    for (const p of parts) {
      const m = /^\{\{([\s\S]*)\}\}$/.exec(p);
      if (!m) { if (p) stack[stack.length - 1].kids.push(p); continue; }
      const inner = m[1].trim();
      if (inner[0] === '#' || inner[0] === '^') { const node = { sec: inner.slice(1).trim(), inv: inner[0] === '^', kids: [] }; stack[stack.length - 1].kids.push(node); stack.push(node); }
      else if (inner[0] === '/') { if (stack.length > 1) stack.pop(); }
      else if (inner[0] === '!') continue;
      else stack[stack.length - 1].kids.push({ tag: inner });
    }
    const field = (name) => (Object.prototype.hasOwnProperty.call(ctx.fields, name) ? ctx.fields[name]
      : Object.entries(ctx.fields).find(([k]) => k.toLowerCase() === name.toLowerCase())?.[1] ?? null);
    const tag = (spec) => {
      const bits = spec.split(':'), name = bits.pop().trim(), filters = bits.map((f) => f.trim()).reverse();
      let v = name === 'FrontSide' ? ctx.front || '' : name === 'Tags' ? ctx.tags.join(' ') : name === 'Deck' ? ctx.deck
        : name === 'Subdeck' ? ctx.deck.split('::').pop() : name === 'Card' ? ctx.card : name === 'Type' ? ctx.type : name === 'CardFlag' ? '' : field(name);
      if (v == null) v = '';
      for (const f of filters) {
        const fl = f.toLowerCase().split(' ')[0];
        if (fl === 'text') v = strip(v);
        else if (fl === 'cloze') v = ctx.cloze ? cloze(v, ctx.ord + 1, ctx.answer) : v;
        else if (fl === 'cloze-only') v = ctx.cloze ? cloze(v, ctx.ord + 1, ctx.answer, true) : v;
        else if (fl === 'type') v = `[[type:${spec.trim().replace(/^type:/i, '')}]]`;   // (its box: typedAnswer in cardsound.js)
        else if (fl === 'tts' || fl === 'tts-voices') v = fl === 'tts' && ctx.av ? '[anki:tts]' : '';   // (av: counting its sounds, cardsound.js)
        else if (fl === 'furigana' || fl === 'kana' || fl === 'kanji') v = furigana(v, fl);
        else if (fl === 'hint') v = isEmpty(v) ? '' : `<details><summary>Hint</summary>${v}</details>`;
      }
      return v;
    };
    const run = (node) => node.kids.map((k) => {
      if (typeof k === 'string') return k;
      if (k.tag !== undefined) return tag(k.tag);
      const name = k.sec.split(':').pop().trim(), v = field(name);
      const has = k.sec.startsWith('cloze:') && ctx.cloze ? new RegExp(`\\{\\{c(\\d+,)*${ctx.ord + 1}(,\\d+)*::`).test(v || '') : !isEmpty(v);
      return has !== k.inv ? run(k) : '';
    }).join('');
    return run(root);
  }
  function render(c) {
    if (c.q != null) return { question: c.q, answer: c.a };   // a copy of an Anki card: Anki drew it
    const n = col.notes.get(c.nid), m = n && col.models[n.mid];
    if (!m) return { question: '', answer: '' };
    const fields = {}; m.flds.forEach((f, i) => { fields[f] = n.flds[i] || ''; });
    const isCloze = m.type === 1, t = m.tmpls[isCloze ? 0 : c.ord] || m.tmpls[0] || { qfmt: '', afmt: '' };
    const d = col.decks[c.did];
    const ctx = { fields, tags: n.tags, deck: d ? d.name : '', card: t.name || '', type: m.name, ord: c.ord, cloze: isCloze };
    const question = renderTemplate(t.qfmt, { ...ctx, answer: false });
    const answer = renderTemplate(t.afmt, { ...ctx, answer: true, front: question });
    return { question, answer };
  }

  /* ---------- answering ---------- */
  let lastLog = 0;
  function applyAnswer(c, ease, at, ms) {
    if (!c || c.queue === -1) return false;
    if (M) { const log = M.answer(c, ease, Math.max(at, lastLog + 1), ms, col); if (log) lastLog = log.id; return log; }
    const o = outcomes(c, at)[ease - 1];
    const logType = c.type === 0 || c.type === 1 ? 0 : c.type === 2 ? 1 : 2;
    const id = lastLog = Math.max(at, lastLog + 1);
    const log = { id, cid: c.id, usn: -1, ease, ivl: o.queue === 2 ? o.ivl : -Math.round(o.wait / 1000), lastIvl: c.type === 2 ? c.ivl : 0, factor: Math.round((o.d || 0) * 100), time: 0, type: logType };
    Object.assign(c, { type: o.type, queue: o.queue, due: o.due, ivl: o.ivl, left: o.left, s: o.s, d: o.d, lapses: o.lapses, reps: (c.reps || 0) + 1, lr: at, first: c.first || at });
    (col.revlog.get(c.id) || col.revlog.set(c.id, []).get(c.id)).push(log);
    return log;
  }

  /* ---------- media ---------- */
  async function mediaB64(name) {
    const db = await open(), blob = await req(db.transaction('media').objectStore('media').get(name));
    if (!blob) return false;
    const buf = new Uint8Array(await blob.arrayBuffer());
    let s = ''; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
    return btoa(s);
  }

  /* ---------- AnkiConnect, answered from this phone ---------- */
  const deckIdByName = (name) => Object.values(col.decks).find((d) => d.name.toLowerCase() === String(name).toLowerCase());
  const allDeckNames = () => {
    const names = new Set();
    for (const d of Object.values(col.decks)) { const p = d.name.split('::'); for (let i = 1; i <= p.length; i++) names.add(p.slice(0, i).join('::')); }
    return [...names].sort();
  };
  // Anki allows spaces in file names (<img src="my pic.png">); the app reads a src up to the first space, so encode them
  const srcSpaces = (h) => h.replace(/(<img\b[^>]*?\bsrc=)(["'])(.*?)\2/gi, (all, pre, qt, src) => pre + qt + src.replace(/ /g, '%20') + qt);
  const tagsOf = (s) => (Array.isArray(s) ? s : String(s || '').split(/\s+/)).filter(Boolean);
  const ACTIONS = {
    version: () => 6,
    sync: () => null,
    deckNames: () => allDeckNames(),
    getTags: () => { const s = new Map(); for (const n of col.notes.values()) for (const t of n.tags) if (!s.has(t.toLowerCase())) s.set(t.toLowerCase(), t); return [...s.values()].sort(); },
    findCards: ({ query }) => find(query),
    findNotes: ({ query }) => [...new Set(find(query).map((id) => col.cards.get(id).nid))].sort((a, b) => a - b),
    // Today's counts. The app's own limits (Settings → New cards / Review cap) are the deck's limits here,
    // shared by every deck on the phone, so the counts for all the decks asked about come back as one total.
    getDeckStats: ({ decks }) => {
      const roots = (decks || []).map((n) => n.toLowerCase());
      const inScope = (c) => { const d = col.decks[c.did], nm = d ? d.name.toLowerCase() : ''; return roots.some((r) => nm === r || nm.startsWith(r + '::')); };
      const x = { today: dayNo(), now: Date.now() }, start = dayStart(x.today);
      let fresh = 0, learn = 0, due = 0, introduced = 0, reviewed = 0, all = 0;
      for (const c of col.cards.values()) {
        if (!inScope(c)) continue;
        all++;
        if (c.first && c.first >= start) introduced++;
        if (c.queue === -1 || buried(c, x.today)) continue;
        if (c.type === 0) fresh++;
        else if ((c.queue === 1 || c.queue === 3) && isDue(c, x)) learn++;
        else if (c.queue === 2 && c.due <= x.today) due++;
        const log = col.revlog.get(c.id);
        if (log) for (let i = log.length - 1; i >= 0 && log[i].id >= start; i--) if (log[i].type === 1) { reviewed++; break; }
      }
      const first = deckIdByName(decks && decks[0]) || { id: 1, name: (decks && decks[0]) || '' };
      // a copy of an Anki deck keeps to that deck's own daily limits, as Anki would
      const lim = M ? M.limits(first) : { newLimit: cfg.newLimit, revLimit: cfg.revLimit };
      return { [first.id]: { deck_id: first.id, name: first.name, total_in_deck: all, learn_count: learn,
        new_count: Math.max(0, Math.min(fresh, lim.newLimit - introduced)), review_count: Math.max(0, Math.min(due, lim.revLimit - reviewed)) } };
    },
    getDeckConfig: ({ deck }) => {
      const d = deckIdByName(deck);
      if (M) return (d && d.preset) || false;                 // Anki's own preset for that deck
      const k = (d && d.conf) || DEFAULT_CONF; return { new: { delays: k.learn, perDay: k.newPerDay }, lapse: { delays: k.relearn }, rev: { perDay: k.revPerDay } };
    },
    cardsInfo: ({ cards }) => {
      const now = Date.now();
      return (cards || []).map((id) => {
        const c = col.cards.get(+id); if (!c) return {};
        const n = col.notes.get(c.nid), m = col.models[n.mid] || { flds: [], tmpls: [] }, d = col.decks[c.did], r = render(c);
        const fields = {}; m.flds.forEach((f, i) => { fields[f] = { value: n.flds[i] || '', order: i }; });
        return {
          cardId: c.id, note: c.nid, deckName: d ? d.name : 'Default', modelName: m.name, ord: c.ord, fields, fieldOrder: c.ord,
          question: srcSpaces(r.question), answer: srcSpaces(r.answer), css: (M && m.css) || '', type: c.type, queue: c.queue,
          due: c.queue === 1 ? Math.floor(c.due / 1000) : c.due, interval: c.ivl || 0, reps: c.reps || 0, lapses: c.lapses || 0, left: c.left || 0,
          factor: M ? c.factor || 0 : Math.round((c.d || 0) * 100), mod: Math.floor((c.lr || 0) / 1000),
          nextReviews: c.queue === -1 ? [] : M ? M.labels(c, now) : outcomes(c, now).map(label),
        };
      });
    },
    notesInfo: ({ notes, query }) => (notes || (query != null ? [...new Set(find(query).map((id) => col.cards.get(id).nid))] : [])).map((id) => {
      const n = col.notes.get(+id); if (!n) return {};
      const m = col.models[n.mid] || { flds: [] }, fields = {};
      m.flds.forEach((f, i) => { fields[f] = { value: n.flds[i] || '', order: i }; });
      const cards = [...col.cards.values()].filter((c) => c.nid === n.id).map((c) => c.id).sort((a, b) => a - b);
      return { noteId: n.id, modelName: m.name, tags: n.tags.slice(), fields, cards };
    }),
    getReviewsOfCards: ({ cards }) => {
      const out = {};
      for (const id of cards || []) out[id] = (col.revlog.get(+id) || []).map((r) => ({ ...r }));
      return out;
    },
    retrieveMediaFile: ({ filename }) => mediaB64(filename),
    // (in the copy of an Anki deck this changes the copy only: exstore.js sends the file to Anki itself)
    storeMediaFile: async ({ filename, data }) => {
      const bin = atob(data), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
      await write((s) => s('media').put(new Blob([u]), filename), ['media']);
      return filename;
    },
    answerCards: async ({ answers }) => {
      const changed = [], logs = [], res = [];
      for (const a of answers || []) {
        const c = col.cards.get(+a.cardId);
        // The app can be killed after an answer is saved here but before it leaves the queue, and is then given again
        // at the next launch. `ans`, saved with the card itself, holds when its latest answers were given: count each once.
        if (c && a.t && (c.ans || []).includes(+a.t)) { res.push(true); continue; }
        const log = applyAnswer(c, Math.min(4, Math.max(1, +a.ease || 3)), +a.t || Date.now(), +a.ms || 0);
        res.push(!!log);
        if (log) { if (a.t) c.ans = [...(c.ans || []), +a.t].slice(-30); changed.push(c); logs.push(log); }
      }
      const sibs = M ? M.siblings() : [];                      // siblings it buried for the day
      if (changed.length) await write((s) => { for (const c of [...changed, ...sibs]) s('cards').put(c); for (const l of logs) s('revlog').put(l); }, ['cards', 'revlog']);
      if (M && M.saved) M.saved();
      return res;
    },
    suspend: async ({ cards }) => {
      const changed = (cards || []).map((id) => col.cards.get(+id)).filter((c) => c && c.queue !== -1);
      for (const c of changed) { c.queue = -1; if (M) c.susp = true; }
      if (changed.length) await write((s) => { for (const c of changed) s('cards').put(c); }, ['cards']);
      if (M && changed.length && M.saved) M.saved();
      return changed.length > 0;
    },
    unsuspend: async ({ cards }) => {
      const changed = (cards || []).map((id) => col.cards.get(+id)).filter((c) => c && c.queue === -1);
      // a learning card waiting for a later day (an Anki copy: due is a day number) goes back to that queue
      for (const c of changed) { c.queue = c.type === 0 ? 0 : c.type === 2 ? 2 : c.due > 1e11 ? 1 : M ? 3 : 1; if (M) c.susp = true; }
      if (changed.length) await write((s) => { for (const c of changed) s('cards').put(c); }, ['cards']);
      if (M && changed.length && M.saved) M.saved();
      return changed.length > 0;
    },
    addTags: async ({ notes, tags }) => {
      const add = tagsOf(tags), changed = [];
      for (const id of notes || []) {
        const n = col.notes.get(+id); if (!n) continue;
        for (const t of add) if (!n.tags.some((x) => x.toLowerCase() === t.toLowerCase())) n.tags.push(t);
        changed.push(n);
      }
      if (M) M.tagOp(changed.map((n) => n.id), add, true);
      if (changed.length) await write((s) => { for (const n of changed) s('notes').put(n); }, ['notes']);
      return null;
    },
    // Only the note's text changes: its cards keep their schedule and history.
    updateNoteFields: async ({ note }) => {
      if (M) return M.edit(note);                              // an Anki copy: the edit goes to Anki, then comes back
      const n = note && col.notes.get(+note.id);
      if (!n) throw new Error('note was not found');
      const names = (col.models[n.mid] || { flds: [] }).flds, flds = n.flds.slice();
      for (const [k, v] of Object.entries(note.fields || {})) {
        const i = names.indexOf(k);
        if (i < 0) throw new Error(`field ${k} was not found`);
        flds[i] = String(v);
      }
      n.flds = flds;
      await write((s) => s('notes').put(n), ['notes']);
      return null;
    },
    // Note types and their fields, for the New card sheet
    modelNames: () => Object.values(col.models).map((m) => m.name).sort(),
    modelFieldNames: ({ modelName }) => {
      const m = Object.values(col.models).find((x) => x.name === modelName);
      if (!m) throw new Error('model was not found: ' + modelName);
      return m.flds.slice();
    },
    // A new note, with a new card for each of its note type's cards that has something on its front (as Anki
    // does). The cards start as new cards, after the ones already waiting.
    addNote: async ({ note }) => {
      if (M) return M.add(note);                               // an Anki copy: the note goes to Anki, then comes back
      const m = note && Object.values(col.models).find((x) => x.name === note.modelName);
      if (!m) throw new Error('model was not found: ' + (note && note.modelName));
      const flds = m.flds.map((f) => String((note.fields || {})[f] ?? ''));
      if (isEmpty(flds[0])) throw new Error('cannot create note because it is empty');
      let d = deckIdByName(note.deckName || 'Default'), newDeck = null;
      if (!d) { let id = 1; for (const k of Object.keys(col.decks)) id = Math.max(id, +k + 1); d = newDeck = { id, name: note.deckName || 'Default', conf: DEFAULT_CONF }; }
      let id = Date.now(); while (col.notes.has(id)) id++;
      const n = { id, guid: 'fc' + id.toString(36) + Math.random().toString(36).slice(2, 8), mid: m.id, flds, tags: tagsOf(note.tags) };
      col.notes.set(n.id, n);
      let maxPos = 0; for (const c of col.cards.values()) if (c.type === 0 && c.due > maxPos) maxPos = c.due;
      const ords = [];
      if (m.type === 1) {                                      // cloze: one card per {{cN::…}}
        const nums = new Set(); let x; const re = /\{\{c(\d+)::/g;
        for (const f of flds) while ((x = re.exec(f))) nums.add(+x[1] - 1);
        ords.push(...[...nums].sort((a, b) => a - b));
      } else {
        // a card whose front comes out the same with every field empty has nothing on it
        const blank = { ...n, flds: flds.map(() => '') };
        (m.tmpls || []).forEach((t, ord) => {
          const probe = { id: -1, nid: n.id, did: d.id, ord };
          const full = strip(render(probe).question).trim();
          col.notes.set(n.id, blank); const none = strip(render(probe).question).trim(); col.notes.set(n.id, n);
          if (full && full !== none) ords.push(ord);
        });
        if (!ords.length && m.tmpls && m.tmpls.length) ords.push(0);
      }
      const cards = [];
      let cid = id; for (const ord of ords) { while (col.cards.has(cid)) cid++; cards.push({ id: cid, nid: n.id, did: d.id, ord, type: 0, queue: 0, due: ++maxPos, ivl: 0, left: 0, reps: 0, lapses: 0, s: 0, d: 0, lr: 0, first: 0 }); cid++; }
      if (!cards.length) { col.notes.delete(n.id); throw new Error('cannot create note because it would have no cards'); }
      const decks = newDeck ? { ...col.decks, [newDeck.id]: newDeck } : col.decks;
      await write((s) => { s('notes').put(n); for (const c of cards) s('cards').put(c); if (newDeck) s('meta').put(decks, 'decks'); }, ['notes', 'cards', 'meta']);
      col.decks = decks;
      for (const c of cards) col.cards.set(c.id, c);
      return n.id;
    },
    // Notes go with all their cards and the cards' review history
    deleteNotes: async ({ notes }) => {
      if (M) return M.del((notes || []).map(Number));
      const gone = new Set((notes || []).map(Number)), cards = [...col.cards.values()].filter((c) => gone.has(c.nid));
      await write((s) => {
        for (const id of gone) s('notes').delete(id);
        for (const c of cards) { s('cards').delete(c.id); for (const r of col.revlog.get(c.id) || []) s('revlog').delete(r.id); }
      }, ['notes', 'cards', 'revlog']);
      for (const id of gone) col.notes.delete(id);
      for (const c of cards) { col.cards.delete(c.id); col.revlog.delete(c.id); }
      return null;
    },
    removeTags: async ({ notes, tags }) => {
      const drop = new Set(tagsOf(tags).map((t) => t.toLowerCase())), changed = [];
      for (const id of notes || []) { const n = col.notes.get(+id); if (!n) continue; n.tags = n.tags.filter((x) => !drop.has(x.toLowerCase())); changed.push(n); }
      if (M) M.tagOp(changed.map((n) => n.id), tagsOf(tags), false);
      if (changed.length) await write((s) => { for (const n of changed) s('notes').put(n); }, ['notes']);
      return null;
    },
  };
  async function call(action, params = {}) {
    await load();
    if (action === 'multi') {
      const out = [];
      for (const a of (params.actions || [])) {
        try { out.push({ result: await call(a.action, a.params || {}), error: null }); } catch (e) { out.push({ result: null, error: String(e.message || e) }); }
      }
      return out;
    }
    const fn = ACTIONS[action];
    if (!fn) throw new Error(`unsupported action ${action}`);
    return fn(params);
  }

  /* ---------- importing (the file itself is read by apkg.js) ---------- */
  // Adds a parsed deck file to the phone. A note already here (same Anki id or guid) is updated in place and
  // keeps its progress, so importing a newer copy of a deck only brings in the changes.
  async function merge(p, keepProgress = true) {
    await load();
    const byGuid = new Map([...col.notes.values()].map((n) => [n.guid, n]));
    const cardKey = new Map([...col.cards.values()].map((c) => [c.nid + ':' + c.ord, c]));
    const deckByName = new Map(Object.values(col.decks).map((d) => [d.name.toLowerCase(), d]));
    const newModels = {}, newDecks = {}, putNotes = [], putCards = [], putLogs = [];
    let nextId = Date.now(), added = 0, updated = 0, addedCards = 0, keptCards = 0;
    const freshId = (taken) => { while (taken.has(nextId)) nextId++; return nextId++; };
    // note types: same id = same note type in Anki
    for (const m of Object.values(p.models)) newModels[m.id] = m;
    // decks are matched by name
    const did = {};
    for (const d of Object.values(p.decks)) {
      let mine = deckByName.get(d.name.toLowerCase());
      if (!mine) {
        let id = d.id; while (col.decks[id] || newDecks[id]) id++;
        mine = { id, name: d.name, conf: d.conf || DEFAULT_CONF };
        deckByName.set(d.name.toLowerCase(), mine);
      } else if (d.conf) mine = { ...mine, conf: d.conf };
      newDecks[mine.id] = mine; did[d.id] = mine.id;
    }
    const nid = {}, cid = {};
    for (const n of p.notes) {
      const old = byGuid.get(n.guid);
      if (old) { nid[n.id] = old.id; putNotes.push({ ...old, mid: n.mid, flds: n.flds, tags: n.tags }); updated++; continue; }
      const id = col.notes.has(n.id) ? freshId(col.notes) : n.id;
      nid[n.id] = id; putNotes.push({ ...n, id }); added++;
    }
    let maxPos = 0; for (const c of col.cards.values()) if (c.type === 0 && c.due > maxPos) maxPos = c.due;
    const taken = new Set(col.cards.keys());
    for (const c of p.cards) {
      const n = nid[c.nid]; if (n == null) continue;
      const old = cardKey.get(n + ':' + c.ord);
      if (old) {   // already studying it here: keep this phone's progress, just follow the card's deck
        putCards.push({ ...old, did: did[c.did] ?? old.did }); cid[c.id] = old.id; keptCards++; continue;
      }
      const id = taken.has(c.id) ? freshId(taken) : c.id; taken.add(id);
      const card = { ...c, id, nid: n, did: did[c.did] ?? Object.values(newDecks)[0]?.id ?? 1 };
      if (!keepProgress || card.type === 0) Object.assign(card, { type: 0, queue: card.queue === -1 && keepProgress ? -1 : 0, ivl: 0, left: 0, reps: 0, lapses: 0, s: 0, d: 0, lr: 0, first: 0 });
      if (card.type === 0) card.due = ++maxPos;
      cid[c.id] = id; putCards.push(card); addedCards++;
    }
    if (keepProgress) {
      for (const r of p.revlog || []) {
        const c = cid[r.cid]; if (c == null) continue;
        const have = col.revlog.get(c) || [];
        if (have.some((x) => x.id === r.id)) continue;
        putLogs.push({ ...r, cid: c });
      }
    }
    // Flow Cards' explanation and note files are keyed by note id: add this deck's entries to the ones already
    // on the phone (under the ids its notes have here), instead of replacing every other deck's
    const media = { ...(p.media || {}) };
    for (const name of ['_flowcards_explanations.json', '_flowcards_glosses.json', '_flowcards_readings.json']) {
      if (!media[name]) continue;
      try {
        const incoming = JSON.parse(await media[name].text());
        const db = await open(), have = await req(db.transaction('media').objectStore('media').get(name));
        const mine = have ? JSON.parse(await have.text()) : {};
        for (const [k, v] of Object.entries(incoming)) mine[nid[k] ?? k] = v;
        media[name] = new Blob([JSON.stringify(mine)], { type: 'application/json' });
      } catch (e) { console.warn('could not merge', name, e); }
    }
    const models = { ...col.models, ...newModels }, decks = { ...col.decks, ...newDecks };
    await write((s) => {
      for (const n of putNotes) s('notes').put(n);
      for (const c of putCards) s('cards').put(c);
      for (const r of putLogs) s('revlog').put(r);
      for (const [name, blob] of Object.entries(media)) s('media').put(blob, name);
      s('meta').put(models, 'models'); s('meta').put(decks, 'decks');
    });
    col.models = models; col.decks = decks;
    for (const n of putNotes) col.notes.set(n.id, n);
    for (const c of putCards) col.cards.set(c.id, c);
    for (const r of putLogs) (col.revlog.get(r.cid) || col.revlog.set(r.cid, []).get(r.cid)).push(r);
    for (const l of col.revlog.values()) l.sort((a, b) => a.id - b.id);
    const names = [...new Set(p.cards.map((c) => (decks[did[c.did]] || {}).name).filter(Boolean))];
    return { added, updated, addedCards, keptCards, cards: putCards.length, decks: names };
  }

  // The decks on the phone, top level only (subdecks are counted in): [{name, cards, due}]
  async function decks() {
    await load();
    const x = { today: dayNo(), now: Date.now() }, rows = new Map();
    for (const c of col.cards.values()) {
      const d = col.decks[c.did]; if (!d) continue;
      const root = d.name.split('::')[0], r = rows.get(root) || rows.set(root, { name: root, cards: 0, fresh: 0, due: 0 }).get(root);
      r.cards++;
      if (c.queue === 0) r.fresh++;
      else if ((c.queue === 2 && c.due <= x.today) || (c.queue === 1 && c.due <= x.now + LEARN_AHEAD)) r.due++;
    }
    return [...rows.values()].sort((a, b) => a.name.localeCompare(b.name));
  }
  // Removes a top-level deck (and its subdecks), its cards, their history, and pictures no other card uses.
  async function removeDeck(root) {
    await load();
    const low = root.toLowerCase(), gone = new Set(Object.values(col.decks).filter((d) => d.name.toLowerCase() === low || d.name.toLowerCase().startsWith(low + '::')).map((d) => d.id));
    const cards = [...col.cards.values()].filter((c) => gone.has(c.did)), cardIds = new Set(cards.map((c) => c.id));
    const nids = new Set(cards.map((c) => c.nid));
    for (const c of col.cards.values()) if (!cardIds.has(c.id)) nids.delete(c.nid);   // a note with a card left elsewhere stays
    const decks = { ...col.decks }; for (const id of gone) delete decks[id];
    const used = new Set();
    const re = /<img\b[^>]*?\bsrc=(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi;
    for (const n of col.notes.values()) if (!nids.has(n.id)) for (const f of n.flds) { for (const s of CardSound.names(f)) used.add(s); let m; while ((m = re.exec(f))) { const v = m[1] ?? m[2] ?? m[3]; used.add(v); try { used.add(decodeURIComponent(v)); } catch {} } }
    const db = await open(), names = await req(db.transaction('media').objectStore('media').getAllKeys());
    const keepJson = Object.keys(decks).length > 0;
    await write((s) => {
      for (const id of cardIds) { s('cards').delete(id); for (const r of col.revlog.get(id) || []) s('revlog').delete(r.id); }
      for (const id of nids) s('notes').delete(id);
      for (const name of names) if (!used.has(name) && !(keepJson && /\.json$/i.test(name))) s('media').delete(name);
      s('meta').put(decks, 'decks');
    });
    for (const id of cardIds) { col.cards.delete(id); col.revlog.delete(id); }
    for (const id of nids) col.notes.delete(id);
    col.decks = decks;
    return cards.length;
  }
  const count = async () => { try { await load(); return col.cards.size; } catch { return 0; } };

  // for mirror.js: its own store's insides (it writes Anki's cards in and reads the answers out)
  const store = { write, load, open, req, col: () => col, forget: () => { col = null; }, setRoll: (h) => { ROLL = h; }, render: (c) => render(c), dayNo, dayStart, label, find: (q) => find(q), isDue, buried, LEARN_AHEAD };
  return { call, merge, decks, removeDeck, count, load, store,
    // for tests
    _: { outcomes, remember, retr, ivlOf, fuzz, label, render, renderTemplate, cloze, find: (q) => find(q), dayNo, dayStart, W, col: () => col } };
}
const Local = makeLocal();
