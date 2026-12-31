'use strict';
/* Sharing a deck with a friend (Settings → Share decks).
   Packs the deck's cards, their explanations, key-word notes and pictures into one Anki package (.apkg) that
   goes out through the phone's share sheet (AirDrop, WhatsApp, Mail…). Your schedule, answers and stats stay
   here: every card in the file is new. The friend imports it in Settings → Card source, or into Anki itself.
   Each card goes out as it looks in the app (its question and its answer, already filled in from the note's
   template), so any note type works the same. A card keeps the same id in every file you share from it, so
   importing a newer copy of the deck updates the cards they already have and keeps their progress
   (Local.merge matches notes by that id). Uses apkg.js's libraries (sql.js writes the database, fflate zips). */

const Share = (() => {
  const OWN_TAG = /^FlowCards::/i;   // flags and reports are yours, not part of the deck
  const IMG = /(<img\b[^>]*?\bsrc=)(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi;
  const now = () => Math.floor(Date.now() / 1000);
  const hash = (s) => { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };
  const idOf = (kind, name) => 1600000000000 + (hash(kind + '\x1f' + name) % 1e11);
  const decode = (s) => { try { return decodeURIComponent(s); } catch { return s; } };
  const strip = (h) => String(h).replace(/<style[\s\S]*?<\/style>/gi, '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
  // Anki checks for duplicates with the first 8 hex digits of the first field's SHA-1
  const csum = async (s) => { const d = new Uint8Array(await crypto.subtle.digest('SHA-1', new TextEncoder().encode(s))); return ((d[0] << 24) >>> 0) + (d[1] << 16) + (d[2] << 8) + d[3]; };
  const fileName = (deck) => ((deck ? deck.split('::').pop() : 'Flashcards').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim() || 'Flashcards') + '.apkg';

  // Anki's old collection format (schema 11), which every version of Anki and Flow Cards' importer can read
  const SCHEMA = `
    create table col (id integer primary key, crt integer not null, mod integer not null, scm integer not null, ver integer not null, dty integer not null, usn integer not null, ls integer not null, conf text not null, models text not null, decks text not null, dconf text not null, tags text not null);
    create table notes (id integer primary key, guid text not null, mid integer not null, mod integer not null, usn integer not null, tags text not null, flds text not null, sfld integer not null, csum integer not null, flags integer not null, data text not null);
    create table cards (id integer primary key, nid integer not null, did integer not null, ord integer not null, mod integer not null, usn integer not null, type integer not null, queue integer not null, due integer not null, ivl integer not null, factor integer not null, reps integer not null, lapses integer not null, left integer not null, odue integer not null, odid integer not null, flags integer not null, data text not null);
    create table revlog (id integer primary key, cid integer not null, usn integer not null, ease integer not null, ivl integer not null, lastIvl integer not null, factor integer not null, time integer not null, type integer not null);
    create table graves (usn integer not null, oid integer not null, type integer not null);
    create index ix_notes_usn on notes (usn);
    create index ix_cards_usn on cards (usn);
    create index ix_revlog_usn on revlog (usn);
    create index ix_cards_nid on cards (nid);
    create index ix_cards_sched on cards (did, queue, due);
    create index ix_revlog_cid on revlog (cid);
    create index ix_notes_csum on notes (csum);`;
  const DCONF = { 1: { id: 1, name: 'Default', mod: 0, usn: 0, maxTaken: 60, autoplay: true, timer: 0, replayq: true, dyn: false,
    new: { bury: false, delays: [1, 10], initialFactor: 2500, ints: [1, 4, 0], order: 1, perDay: 20 },
    lapse: { delays: [10], leechAction: 1, leechFails: 8, minInt: 1, mult: 0 },
    rev: { bury: false, ease4: 1.3, ivlFct: 1, maxIvl: 36500, perDay: 200, hardFactor: 1.2 } } };
  const deckJson = (id, name) => ({ id, name, mod: now(), usn: -1, lrnToday: [0, 0], revToday: [0, 0], newToday: [0, 0], timeToday: [0, 0],
    collapsed: false, browserCollapsed: false, desc: '', dyn: 0, conf: 1, extendNew: 0, extendRev: 0 });
  const modelJson = (id, name, css, did) => ({ id, name, type: 0, mod: now(), usn: -1, sortf: 0, did, css: css || '',
    flds: ['Front', 'Back'].map((n, ord) => ({ name: n, ord, sticky: false, rtl: false, font: 'Arial', size: 20, media: [] })),
    tmpls: [{ name: 'Card 1', ord: 0, qfmt: '{{Front}}', afmt: '{{Back}}', did: null, bqfmt: '', bafmt: '' }],
    latexPre: '\\documentclass[12pt]{article}\n\\special{papersize=3in,5in}\n\\usepackage[utf8]{inputenc}\n\\usepackage{amssymb,amsmath}\n\\pagestyle{empty}\n\\setlength{\\parindent}{0in}\n\\begin{document}\n',
    latexPost: '\\end{document}', latexsvg: false, req: [[0, 'any', [0]]], tags: [], vers: [] });

  // say(text, done, of) reports progress. Returns {file, cards, pictures, explained}.
  async function build(deckName, say = () => {}) {
    say('Finding the cards…');
    const ids = await anki('findCards', { query: (deckName ? `deck:${q(deckName)}` : 'deck:*') + ' -is:suspended' }, 30000);
    if (!ids.length) throw new Error('There are no cards in this deck to share.');
    const info = [];
    for (let i = 0; i < ids.length; i += 100) {
      say('Reading the cards…', i, ids.length);
      info.push(...await anki('cardsInfo', { cards: ids.slice(i, i + 100) }, 30000));
    }
    await CardSound.resolve(info);
    const cards = info.filter((c) => c && c.cardId).sort((a, b) => a.note - b.note || a.ord - b.ord);
    const tags = {}, nids = [...new Set(cards.map((c) => c.note))];
    for (let i = 0; i < nids.length; i += 200) {
      say('Reading the tags…', i, nids.length);
      for (const n of await anki('notesInfo', { notes: nids.slice(i, i + 200) }, 30000)) if (n && n.noteId) tags[n.noteId] = (n.tags || []).filter((t) => !OWN_TAG.test(t));
    }

    // pictures: each one once, under its real file name (the src in the card may be %-encoded)
    const want = new Map();
    const fix = (html) => html.replace(IMG, (all, pre, a, b, c) => {
      const src = a ?? b ?? c;
      if (/^(https?:|data:|blob:)/i.test(src)) return all;
      const name = decode(src).replace(/^\.?\//, '');
      if (!want.has(name)) want.set(name, null);
      return `${pre}"${name.replace(/"/g, '&quot;')}"`;
    });
    // sounds stay as Anki writes them; the answer leaves out the question's, or Anki would play them twice
    const snd = (html) => clean(html.replace(/\[sound:([^\]]*)\]/g, (_, n) => { for (const f of CardSound.names(`[sound:${n}]`)) if (!want.has(f)) want.set(f, null); return `\u0001${n}\u0002`; })).replace(/\u0001([^\u0002]*)\u0002/g, '[sound:$1]');
    const rows = cards.map((c) => {
      let a = c.answer || ''; const q = c.question || '', at = a.search(/<hr id=["']?answer/i);
      if (at > 0) a = a.slice(0, at).replace(/\[sound:[^\]]*\]/g, '') + a.slice(at);
      return { c, front: fix(snd(q)), back: fix(snd(a)) };
    });
    const names = [...want.keys()];
    for (let i = 0; i < names.length; i += 20) {
      say('Packing the pictures…', i, names.length);
      const chunk = names.slice(i, i + 20);
      const res = await anki('multi', { actions: chunk.map((filename) => ({ action: 'retrieveMediaFile', params: { filename } })) }, 60000).catch(() => []);
      chunk.forEach((n, j) => { const r = res[j], b64 = r && (r.result !== undefined ? r.result : r); if (typeof b64 === 'string' && b64) want.set(n, b64); });
    }

    // explanations and key-word notes are keyed by note: each card here is its own note (its card id)
    say('Packing the explanations…');
    const exAllNow = exAll || (await IDB.get('ex')) || (await loadMediaJson(EX_FILE, 120000)) || {};
    const glNow = Object.keys(glAll || {}).length ? glAll : (await IDB.get('gl')) || {};
    const rdNow = Object.keys(rdAll || {}).length ? rdAll : (await IDB.get('rd')) || {};
    const ex = {}, gl = {}, rd = {};
    for (const { c } of rows) {
      if (exAllNow[c.note]) ex[c.cardId] = exAllNow[c.note];
      if (glNow[c.note]) gl[c.cardId] = glNow[c.note];
      if (rdNow[c.note]) rd[c.cardId] = rdNow[c.note];
    }

    say('Writing the file…');
    const SQL = await Apkg.libs();
    const db = new SQL.Database();
    try {
      db.exec(SCHEMA);
      const t = now(), models = {}, decks = { 1: deckJson(1, 'Default') }, deckId = {}, modelId = {};
      for (const { c } of rows) {
        const dn = c.deckName || 'Default';
        if (!deckId[dn]) {
          const parts = dn.split('::');
          for (let i = 1; i <= parts.length; i++) {   // parent decks too, so Anki keeps the tree
            const name = parts.slice(0, i).join('::'), id = name === 'Default' ? 1 : idOf('deck', name);
            if (!decks[id]) decks[id] = deckJson(id, name);
            if (i === parts.length) deckId[dn] = id;
          }
        }
        const mn = c.modelName || 'Basic';
        if (!modelId[mn]) { const id = idOf('model', mn); modelId[mn] = id; models[id] = modelJson(id, `Flow Cards · ${mn}`, c.css, deckId[dn]); }
      }
      db.run('insert into col values (1,?,?,?,11,0,0,0,?,?,?,?,?)', [
        Math.floor(Local._.dayStart(Local._.dayNo()) / 1000), t * 1000, t * 1000,
        JSON.stringify({ nextPos: rows.length + 1, curDeck: Object.values(deckId)[0] || 1, newSpread: 0, collapseTime: 1200, timeLim: 0, estTimes: true, dueCounts: true, curModel: null, sortType: 'noteFld', sortBackwards: false, addToCur: true }),
        JSON.stringify(models), JSON.stringify(decks), JSON.stringify(DCONF), '{}']);
      const addNote = db.prepare('insert into notes values (?,?,?,?,0,?,?,?,?,0,\'\')');
      const addCard = db.prepare('insert into cards values (?,?,?,0,?,0,0,0,?,0,0,0,0,0,0,0,0,\'\')');
      let pos = 0;
      for (const { c, front, back } of rows) {
        const tg = tags[c.note] || [], sf = strip(front);
        addNote.run([c.cardId, 'fcs' + c.cardId.toString(36), modelId[c.modelName || 'Basic'], t, tg.length ? ` ${tg.join(' ')} ` : '', front + '\x1f' + back, sf, await csum(sf)]);
        addCard.run([c.cardId, c.cardId, deckId[c.deckName || 'Default'], t, ++pos]);
      }
      addNote.free(); addCard.free();

      const files = { 'collection.anki2': db.export() }, media = {};
      let k = 0;
      const put = (name, bytes) => { files[String(k)] = bytes; media[k++] = name; };
      const bin = (b64) => { const s = atob(b64), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; };
      let pictures = 0;
      for (const [name, b64] of want) if (b64) { put(name, bin(b64)); pictures++; }
      if (Object.keys(ex).length) put(EX_FILE, new TextEncoder().encode(JSON.stringify(ex)));
      if (Object.keys(gl).length) put(GL_FILE, new TextEncoder().encode(JSON.stringify(gl)));
      if (Object.keys(rd).length) put(RD_FILE, new TextEncoder().encode(JSON.stringify(rd)));
      files.media = new TextEncoder().encode(JSON.stringify(media));
      const zip = fflate.zipSync(files, { level: 6 });
      // "All decks" with one deck at the top is named after that deck
      const roots = [...new Set(rows.map(({ c }) => (c.deckName || 'Default').split('::')[0]))];
      const file = new File([zip], fileName(deckName || (roots.length === 1 ? roots[0] : '')), { type: 'application/octet-stream' });
      return { file, cards: rows.length, pictures, missing: names.length - pictures, explained: Object.keys(ex).length };
    } finally { db.close(); }
  }

  const appUrl = () => location.origin + location.pathname.replace(/index\.html$/, '');
  // Through the share sheet where the phone has one, otherwise a download. Must run straight from a tap.
  async function send(file, deckName) {
    const name = deckName ? deckName.split('::').pop() : file.name.replace(/\.apkg$/, '');
    const text = `Flashcards: ${name}. Open ${appUrl()} on your phone, then Settings → Card source → On this phone → Import a deck file, and pick this file.`;
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: name, text }); return 'shared'; } catch (e) { if (e && e.name === 'AbortError') return 'cancelled'; throw e; }
    }
    const url = URL.createObjectURL(file), a = document.createElement('a');
    a.href = url; a.download = file.name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    return 'downloaded';
  }
  return { build, send, _: { fileName, idOf } };
})();
