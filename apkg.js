'use strict';
/* Reads a deck file on the phone, with no computer: an Anki package (.apkg, or a whole collection .colpkg), in
   the old format (collection.anki2 / .anki21) or the newer one (zstd-compressed collection.anki21b and media),
   or a plain text / CSV file with a question and an answer on each line. Loaded only when you import, along with
   the libraries it needs (vendor/: fflate unzips, fzstd decompresses, sql.js reads Anki's SQLite database).
   Returns what Local.merge() takes: {models, decks, notes, cards, revlog, media, skipped}. */

const Apkg = (() => {
  const script = (src) => new Promise((res, rej) => {
    const s = document.createElement('script'); s.src = src;
    s.onload = res; s.onerror = () => rej(new Error("Couldn't load the importer. Check your connection and try again."));
    document.head.appendChild(s);
  });
  let libs = null;
  const loadLibs = () => libs || (libs = (async () => {
    await Promise.all([script('vendor/fflate.js'), script('vendor/fzstd.js'), script('vendor/sql-wasm.js')]);
    return initSqlJs({ locateFile: (f) => 'vendor/' + f });
  })().catch((e) => { libs = null; throw e; }));

  // pictures, sounds and JSON (Flow Cards' explanations) are kept: video can't play on a card here
  const KEEP = { test: (n) => /\.(png|jpe?g|gif|webp|svg|avif|bmp|ico|json)$/i.test(n) || !!CardSound.typeOf(n) };
  const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', avif: 'image/avif', bmp: 'image/bmp', ico: 'image/x-icon', json: 'application/json' };
  const isZstd = (b) => b && b.length > 3 && b[0] === 0x28 && b[1] === 0xb5 && b[2] === 0x2f && b[3] === 0xfd;
  const unz = (b) => (isZstd(b) ? fzstd.decompress(b) : b);
  const utf8 = new TextDecoder();

  /* ---------- protobuf (just enough for Anki's note types, decks and media list) ---------- */
  function pb(buf) {
    const out = {}; let i = 0;
    const varint = () => { let r = 0, s = 1, b; do { b = buf[i++]; r += (b & 0x7f) * s; s *= 128; } while (b & 0x80 && i < buf.length); return r; };
    while (i < buf.length) {
      const key = varint(), f = Math.floor(key / 8), wt = key % 8; let v;
      if (wt === 0) v = varint();
      else if (wt === 2) { const n = varint(); v = buf.subarray(i, i + n); i += n; }
      else if (wt === 5) { v = buf.subarray(i, i + 4); i += 4; }
      else if (wt === 1) { v = buf.subarray(i, i + 8); i += 8; }
      else break;
      (out[f] || (out[f] = [])).push(v);
    }
    return out;
  }
  const pbStr = (m, f) => (m[f] && m[f][0] instanceof Uint8Array ? utf8.decode(m[f][0]) : '');
  const pbNum = (m, f) => (m[f] && typeof m[f][0] === 'number' ? m[f][0] : 0);
  const pbFloats = (m, f) => {   // packed (one length-delimited run) or one fixed32 per value
    const out = [];
    for (const v of m[f] || []) {
      if (!(v instanceof Uint8Array)) continue;
      const dv = new DataView(v.buffer, v.byteOffset, v.byteLength);
      for (let k = 0; k + 4 <= v.byteLength; k += 4) out.push(+dv.getFloat32(k, true).toFixed(4));
    }
    return out;
  };

  /* ---------- the collection database ---------- */
  const rows = (db, sql) => { const r = db.exec(sql)[0]; return r ? r.values.map((v) => Object.fromEntries(r.columns.map((c, i) => [c, v[i]]))) : []; };
  const hasTable = (db, t) => rows(db, `select name from sqlite_master where type='table' and name='${t}'`).length > 0;
  const steps = (a) => (Array.isArray(a) ? a.map(Number).filter((x) => x > 0) : null);

  function readCollection(SQL, bytes) {
    let db = new SQL.Database(bytes);
    if (hasTable(db, 'notetypes')) {
      // the newer schema sorts names with Anki's own "unicase" collation, which only Anki has: drop it to read the tables
      db.exec("PRAGMA writable_schema=ON; UPDATE sqlite_master SET sql=replace(sql,' COLLATE unicase','') WHERE sql LIKE '%unicase%'; PRAGMA writable_schema=OFF;");
      const fixed = db.export(); db.close(); db = new SQL.Database(fixed);
    }
    try {
      const [colRow] = rows(db, 'select * from col');
      const crt = +colRow.crt || Math.floor(Date.now() / 1000);
      const models = {}, decks = {}, confs = {};
      if (hasTable(db, 'notetypes')) {
        for (const r of rows(db, 'select id, name, config from notetypes')) {
          const k = pb(r.config || new Uint8Array());
          models[r.id] = { id: r.id, name: r.name, type: pbNum(k, 1) === 1 ? 1 : 0, flds: [], tmpls: [] };
        }
        for (const r of rows(db, 'select ntid, ord, name from fields order by ntid, ord')) if (models[r.ntid]) models[r.ntid].flds[r.ord] = r.name;
        for (const r of rows(db, 'select ntid, ord, name, config from templates order by ntid, ord')) {
          if (!models[r.ntid]) continue;
          const k = pb(r.config || new Uint8Array());
          models[r.ntid].tmpls[r.ord] = { name: r.name, qfmt: pbStr(k, 1), afmt: pbStr(k, 2) };
        }
        for (const r of rows(db, 'select id, config from deck_config')) {
          const k = pb(r.config || new Uint8Array());
          confs[r.id] = { learn: pbFloats(k, 1), relearn: pbFloats(k, 2), newPerDay: pbNum(k, 9) || 20, revPerDay: pbNum(k, 10) || 200 };
        }
        for (const r of rows(db, 'select id, name, kind from decks')) {
          const k = pb(r.kind || new Uint8Array());
          if (k[2]) continue;                                    // a filtered deck: its cards go back to their own decks
          const normal = k[1] && k[1][0] instanceof Uint8Array ? pb(k[1][0]) : {};
          decks[r.id] = { id: r.id, name: String(r.name).split('\x1f').join('::'), confId: pbNum(normal, 1) || 1 };
        }
      } else {
        const ms = JSON.parse(colRow.models || '{}'), ds = JSON.parse(colRow.decks || '{}'), cs = JSON.parse(colRow.dconf || '{}');
        for (const m of Object.values(ms)) {
          models[m.id] = { id: +m.id, name: m.name, type: m.type === 1 ? 1 : 0,
            flds: [...(m.flds || [])].sort((a, b) => a.ord - b.ord).map((f) => f.name),
            tmpls: [...(m.tmpls || [])].sort((a, b) => a.ord - b.ord).map((t) => ({ name: t.name, qfmt: t.qfmt || '', afmt: t.afmt || '' })) };
        }
        for (const c of Object.values(cs)) confs[c.id] = { learn: steps(c.new && c.new.delays) || [1, 10], relearn: steps(c.lapse && c.lapse.delays) || [10], newPerDay: (c.new && c.new.perDay) || 20, revPerDay: (c.rev && c.rev.perDay) || 200 };
        for (const d of Object.values(ds)) if (!d.dyn) decks[d.id] = { id: +d.id, name: d.name, confId: d.conf || 1 };
      }
      for (const d of Object.values(decks)) { d.conf = confs[d.confId] || null; delete d.confId; }
      const notes = rows(db, 'select id, guid, mid, tags, flds from notes').map((n) => ({
        id: n.id, guid: String(n.guid), mid: n.mid, tags: String(n.tags || '').trim().split(/\s+/).filter(Boolean), flds: String(n.flds).split('\x1f'),
      }));
      const revlog = rows(db, 'select id, cid, ease, ivl, lastIvl, factor, time, type from revlog');
      const cards = rows(db, 'select id, nid, did, ord, type, queue, due, ivl, factor, reps, lapses, left, odue, odid, data from cards order by type, due, id');
      return { crt, models, decks, notes, cards, revlog };
    } finally { db.close(); }
  }

  // Anki's scheduling fields → the phone's (see local.js): review days counted from the collection's start become
  // real days, intraday learning times become ms, and cards without FSRS memory get one from their interval and ease.
  function convertCards(raw) {
    const L = Local._, crtDay = L.dayNo(raw.crt * 1000 + 12 * 3600e3), W = L.W;
    const last = new Map(), first = new Map();
    for (const r of raw.revlog) {
      if (!(r.ease >= 1)) continue;
      if (!last.has(r.cid) || r.id > last.get(r.cid)) last.set(r.cid, r.id);
      if (!first.has(r.cid) || r.id < first.get(r.cid)) first.set(r.cid, r.id);
    }
    const out = [];
    for (const c of raw.cards) {
      let data = {}; try { data = JSON.parse(c.data || '{}') || {}; } catch {}
      let did = c.did, due = c.due, queue = c.queue, type = c.type;
      if (c.odid) { did = c.odid; if (c.odue) due = c.odue; }       // was in a filtered deck: back home
      const suspended = queue === -1;
      const card = { id: c.id, nid: c.nid, did, ord: c.ord, type, queue: 0, due: 0, ivl: Math.max(0, c.ivl || 0), left: (c.left || 0) % 1000,
        reps: c.reps || 0, lapses: c.lapses || 0, s: 0, d: 0, lr: 0, first: first.get(c.id) || 0 };
      if (type === 0 || type > 3) { Object.assign(card, { type: 0, queue: 0, due, ivl: 0, left: 0, reps: 0, lapses: 0 }); }
      else if (type === 2) { card.queue = 2; card.due = crtDay + due; }
      else {   // learning / relearning: due is a time today (epoch seconds), or a day for steps of a day or more
        card.queue = 1; card.due = due > 1e9 ? due * 1000 : L.dayStart(crtDay + due);
      }
      if (type !== 0 && type <= 3) {
        card.lr = data.lrt ? data.lrt * 1000 : last.get(c.id) || (type === 2 ? L.dayStart(card.due - card.ivl) + 8 * 3600e3 : Date.now());
        if (data.s > 0 && data.d > 0) { card.s = +data.s; card.d = Math.min(10, Math.max(1, +data.d)); }
        else if (type === 1) { card.s = W[2]; card.d = Math.min(10, Math.max(1, W[4] - Math.exp(W[5] * 2) + 1)); }
        else {   // Anki's own estimate from the old scheduler's interval and ease
          const s = Math.max(0.1, card.ivl || 1), ease = (c.factor || 2500) / 1000;
          card.s = s;
          card.d = Math.min(10, Math.max(1, 11 - (ease - 1) / (Math.exp(W[8]) * Math.pow(s, -W[9]) * (Math.exp(0.1 * W[10]) - 1))));
        }
      }
      if (suspended) card.queue = -1;
      out.push(card);
    }
    return out;
  }

  async function readPackage(buf, progress) {
    const SQL = await loadLibs();
    progress('Unpacking…');
    const head = fflate.unzipSync(buf, { filter: (f) => /^(collection\.anki21b|collection\.anki21|collection\.anki2|media)$/.test(f.name) });
    const colName = ['collection.anki21b', 'collection.anki21', 'collection.anki2'].find((n) => head[n]);
    if (!colName) throw new Error("This doesn't look like an Anki deck file.");
    const raw = readCollection(SQL, unz(head[colName]));
    // the media list: JSON {"0": "name.png"} in old files, a compressed protobuf list in new ones
    let names = {};
    if (head.media && head.media.length) {
      const m = unz(head.media);
      if (isZstd(head.media)) (pb(m)[1] || []).forEach((e, i) => { const name = pbStr(pb(e), 1); if (name) names[i] = name; });
      else { try { names = JSON.parse(utf8.decode(m)); } catch { names = {}; } }
    }
    const want = new Set(Object.keys(names).filter((k) => KEEP.test(names[k])));
    const media = {};
    if (want.size) {
      progress('Unpacking pictures…');
      // a hundred at a time: a language deck can hold thousands of sounds, too much for a phone to unpack at once
      const all = [...want];
      for (let i = 0; i < all.length; i += 100) {
        if (i) { progress(`Unpacking pictures and sounds… ${i.toLocaleString('en-GB')} of ${all.length.toLocaleString('en-GB')}`); await new Promise((r) => setTimeout(r)); }
        const part = new Set(all.slice(i, i + 100)), files = fflate.unzipSync(buf, { filter: (f) => part.has(f.name) });
        for (const [k, bytes] of Object.entries(files)) {
          const name = names[k], ext = name.split('.').pop().toLowerCase();
          media[name] = new Blob([unz(bytes)], { type: MIME[ext] || CardSound.typeOf(name) || 'application/octet-stream' });
        }
      }
    }
    // Image Occlusion cards need Anki's own drawing code: leave them out rather than show the answer on the front
    const io = new Set(Object.values(raw.models).filter((m) => m.tmpls.some((t) => /image-occlusion/i.test(t.qfmt + t.afmt))).map((m) => m.id));
    const notes = raw.notes.filter((n) => raw.models[n.mid] && !io.has(n.mid)), keep = new Set(notes.map((n) => n.id));
    const all = convertCards(raw), cards = all.filter((c) => keep.has(c.nid) && raw.decks[c.did]);
    const strays = all.filter((c) => keep.has(c.nid) && !raw.decks[c.did]);
    if (strays.length) {   // a card whose deck wasn't exported goes to Default
      const def = Object.values(raw.decks).find((d) => d.id === 1) || (raw.decks[1] = { id: 1, name: 'Default', conf: null });
      for (const c of strays) { c.did = def.id; cards.push(c); }
    }
    const models = {}; for (const id of new Set(notes.map((n) => n.mid))) models[id] = raw.models[id];
    const used = new Set(cards.map((c) => c.did)), decks = {};
    for (const [id, d] of Object.entries(raw.decks)) if (used.has(+id)) decks[id] = d;
    const keepCards = new Set(cards.map((c) => c.id));
    return { models, decks, notes, cards, revlog: raw.revlog.filter((r) => keepCards.has(r.cid) && r.ease >= 1), media,
      skipped: raw.notes.length - notes.length };
  }

  /* ---------- text / CSV ---------- */
  function splitRows(text, sep) {
    const out = []; let row = [], f = '', i = 0, q = false, start = true;
    while (i < text.length) {
      const ch = text[i];
      if (q) {
        if (ch === '"') { if (text[i + 1] === '"') { f += '"'; i += 2; continue; } q = false; i++; continue; }
        f += ch; i++; continue;
      }
      if (start && ch === '"') { q = true; start = false; i++; continue; }
      if (ch === sep) { row.push(f); f = ''; start = true; i++; continue; }
      if (ch === '\n' || ch === '\r') { row.push(f); out.push(row); row = []; f = ''; start = true; i += ch === '\r' && text[i + 1] === '\n' ? 2 : 1; continue; }
      f += ch; start = false; i++;
    }
    if (f || row.length) { row.push(f); out.push(row); }
    return out;
  }
  const hash = (s) => { let h1 = 0xdeadbeef, h2 = 0x41c6ce57; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); h1 = Math.imul(h1 ^ c, 2654435761); h2 = Math.imul(h2 ^ c, 1597334677); } h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909); h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909); return (4294967296 * (2097151 & h2) + (h1 >>> 0)); };
  const escHtml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br>');
  const TEXT_MODEL = { id: 1700000000001, name: 'Flow Cards Basic', type: 0, flds: ['Front', 'Back'], tmpls: [{ name: 'Card 1', qfmt: '{{Front}}', afmt: '{{FrontSide}}<hr id=answer>{{Back}}' }] };
  function readText(text, fileName) {
    text = text.replace(/^﻿/, '');
    const head = {}, lines = text.split(/\r?\n/);
    let skip = 0;
    for (const l of lines) { const m = /^#([a-z ]+):(.*)$/i.exec(l); if (!m) break; head[m[1].trim().toLowerCase()] = m[2].trim(); skip++; }
    const body = lines.slice(skip).join('\n');
    const SEPS = { tab: '\t', comma: ',', semicolon: ';', pipe: '|', space: ' ', colon: ':' };
    let sep = head.separator ? SEPS[head.separator.toLowerCase()] || head.separator : null;
    if (!sep) sep = /\t/.test(body) ? '\t' : /\.csv$/i.test(fileName) || /,/.test(body) ? ',' : ';';
    const html = /^(true|yes)$/i.test(head.html || '');
    const col = (k) => (head[k + ' column'] ? +head[k + ' column'] - 1 : -1);
    const tagCol = col('tags'), deckCol = col('deck'), skipCols = new Set([tagCol, deckCol, col('notetype'), col('guid')].filter((x) => x >= 0));
    const baseDeck = head.deck || (fileName || 'Imported').replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').trim() || 'Imported';
    const decks = {}, notes = [], cards = [];
    const deckId = (name) => { const id = 1700000000000 + (hash('deck:' + name) % 1e9); decks[id] = decks[id] || { id, name, conf: null }; return id; };
    let pos = 0, at = Date.now();
    for (const r of splitRows(body, sep)) {
      const vals = r.filter((_, i) => !skipCols.has(i));
      if (!vals.length || vals.every((v) => !v.trim())) continue;
      const [front = '', back = '', ...rest] = vals;
      if (!front.trim()) continue;
      const f = html ? front : escHtml(front.trim()), b = html ? [back, ...rest].filter(Boolean).join('<br>') : [back, ...rest].map((x) => escHtml(x.trim())).filter(Boolean).join('<br>');
      const dname = deckCol >= 0 && r[deckCol] ? r[deckCol].trim() : baseDeck, did = deckId(dname);
      const id = at++, guid = 'fc' + hash(dname + '\x1f' + strip(f)).toString(36);
      notes.push({ id, guid, mid: TEXT_MODEL.id, tags: tagCol >= 0 && r[tagCol] ? r[tagCol].trim().split(/\s+/) : [], flds: [f, b] });
      cards.push({ id, nid: id, did, ord: 0, type: 0, queue: 0, due: ++pos, ivl: 0, left: 0, reps: 0, lapses: 0, s: 0, d: 0, lr: 0, first: 0 });
    }
    if (!notes.length) throw new Error('No cards found. Put the question and answer on each line, separated by a tab or a comma.');
    return { models: { [TEXT_MODEL.id]: TEXT_MODEL }, decks, notes, cards, revlog: [], media: {}, skipped: 0 };
  }
  const strip = (h) => String(h).replace(/<[^>]*>/g, '').trim();

  async function read(file, progress = () => {}) {
    progress('Reading the file…');
    const buf = new Uint8Array(await file.arrayBuffer());
    if (buf[0] === 0x50 && buf[1] === 0x4b) return readPackage(buf, progress);
    if (/\.(apkg|colpkg)$/i.test(file.name || '')) throw new Error("This deck file looks damaged. Try downloading it again.");
    const text = utf8.decode(buf);
    if (/\u0000/.test(text.slice(0, 2000))) throw new Error("This isn't a deck file Flow Cards can read. Use an Anki .apkg file, or a text / CSV file.");
    return readText(text, file.name || '');
  }
  return { read, libs: loadLibs, _: { readText, pb } };
})();
