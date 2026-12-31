// Browser tests for faster syncs, the grouped Settings and plain-text symbols. Run: node --test tests/*.test.js
// Anki is played by a deck kept in the browser (local.js) behind a stand-in AnkiConnect address, with the
// extra actions a recent AnkiConnect has (modification times, note types by name). Needs Playwright.
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

let chromium = null;
try { ({ chromium } = require('playwright')); } catch {}
const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
function serve() {
  return new Promise((ok) => {
    const srv = http.createServer((req, res) => {
      const f = path.join(ROOT, decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/\/$/, '/index.html'));
      if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' });
      fs.createReadStream(f).pipe(res);
    }).listen(0, () => ok(srv));
  });
}

// 60 notes, every third with a picture; 40 studied (some due), 20 new. `old`: an AnkiConnect without the
// newer actions (no modification times, no notesInfo by query).
async function setup(page, old = false) {
  await page.evaluate(async (old) => {
    cfg.source = 'anki'; cfg.url = 'http://anki.test'; cfg.newLimit = 5; cfg.revLimit = 300; saveCfg();
    const M = { id: 1, name: 'Basic', type: 0, flds: ['Front', 'Back'], tmpls: [{ name: 'Card 1', qfmt: '{{Front}}', afmt: '{{FrontSide}}<hr id=answer>{{Back}}' }] };
    const d = new Date(Date.now() - 4 * 3600e3), today = Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5);
    const notes = [], cards = [], media = {}; let pos = 0;
    for (let i = 0; i < 60; i++) {
      const id = 1000 + i, t = ['C', 'Maths', 'Haskell'][i % 3];
      const img = i % 3 === 0 ? `<img src="p${id}.svg">` : '';
      if (img) media[`p${id}.svg`] = new Blob([`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><text y="9">${i}</text></svg>`], { type: 'image/svg+xml' });
      notes.push({ id, guid: 'g' + id, mid: 1, tags: ['Topic::' + t, `Lecture::${t}::0${1 + (i % 4)}_L`], flds: [`${t} question ${i}`, `answer ${i} ${img}`] });
      cards.push(i < 40
        ? { id, nid: id, did: 1, ord: 0, type: 2, queue: 2, due: today + (i % 10) - 3, ivl: 10, left: 0, reps: 3, lapses: 0, s: 12, d: 5, lr: Date.now() - 5 * 864e5, first: Date.now() - 20 * 864e5 }
        : { id, nid: id, did: 1, ord: 0, type: 0, queue: 0, due: ++pos, ivl: 0, left: 0, reps: 0, lapses: 0, s: 0, d: 0, lr: 0, first: 0 });
    }
    await Local.merge({ models: { 1: M }, decks: { 1: { id: 1, name: 'Test', conf: null } }, notes, cards, revlog: [], media });
    const col = await Local.load(), local = Local.call;
    const h = (x) => [...JSON.stringify(x)].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) | 0, 7);
    const ext = old ? {} : {
      cardsModTime: ({ cards }) => cards.filter((id) => col.cards.has(id)).map((id) => ({ cardId: id, mod: h(col.cards.get(id)) })),
      notesModTime: ({ notes }) => notes.filter((id) => col.notes.has(id)).map((id) => ({ noteId: id, mod: h(col.notes.get(id)) })),
      findModelsByName: ({ modelNames }) => Object.values(col.models).filter((m) => modelNames.includes(m.name)).map((m) => ({ ...m, mod: h(m) })),
    };
    window.__log = [];
    const one = async (action, params) => {
      window.__log.push(action + (params && params.filename ? ':' + params.filename : params && params.cards ? ':' + params.cards.length : ''));
      if (ext[action]) return ext[action](params);
      if (old && action === 'notesInfo' && params.query) throw new Error('unexpected keyword argument query');
      if (action === 'multi') {
        const out = [];
        for (const a of params.actions) { try { out.push({ result: await one(a.action, a.params || {}), error: null }); } catch (e) { out.push({ result: null, error: String(e.message || e) }); } }
        return out;
      }
      const r = await local(action, params);
      if (!old && action === 'cardsInfo') r.forEach((x) => { x.mod = h(col.cards.get(x.cardId)); });
      if (!old && action === 'notesInfo') r.forEach((x) => { if (x.noteId) x.mod = h(col.notes.get(x.noteId)); });
      return r;
    };
    window.__http = 0;
    const realFetch = window.fetch;
    window.fetch = async (u, o) => {
      if (!String(u).startsWith('http://anki.test')) return realFetch(u, o);
      const bd = JSON.parse(o.body); if (!(bd.action === 'retrieveMediaFile' && /^_flowcards_/.test(bd.params.filename))) window.__http++;
      const b = bd;
      try { const r = await one(b.action, b.params); return { json: async () => ({ result: r, error: null }) }; }
      catch (e) { return { json: async () => ({ result: null, error: String(e.message || e) }) }; }
    };
    window.__col = col;
  }, old);
}
const run = (page) => page.evaluate(async () => {
  window.__log = []; window.__http = 0;
  await sync(true, true); if (!$('#sheet').hidden) closeSheet();
  return { http: window.__http, log: window.__log.slice(), deck: deck.map((c) => [c.id, c.q, c.a, c.topic, c.lec, c.phase, c.next.join()]), ahead: ahead.map((c) => [c.id, c.day, c.a]) };
});
const settle = (page) => page.evaluate(() => new Promise((r) => setTimeout(r, 600)));

test('faster syncs, grouped settings, plain symbols', { skip: !chromium && 'Playwright is not installed' }, async (t) => {
  const srv = await serve(), url = `http://localhost:${srv.address().port}/`;
  const browser = await chromium.launch();
  t.after(async () => { await browser.close(); srv.close(); });
  const fresh = async () => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
    const page = await ctx.newPage(), errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(url);
    await page.waitForFunction(() => typeof Local !== 'undefined' && typeof sync === 'function');
    // a first run with no Anki ends by opening Settings; wait for that, so it can't land in the middle of a test
    await page.waitForFunction(() => !$('#sheet').hidden);
    return { page, errors };
  };

  await t.test('a repeat sync is a couple of requests, with the same cards a full download gives', async () => {
    const { page, errors } = await fresh();
    await setup(page);
    const first = await run(page); await settle(page);
    const second = await run(page); await settle(page);
    const third = await run(page);
    assert.ok(first.deck.length > 5);
    assert.deepEqual(third.deck, first.deck);
    assert.deepEqual(third.ahead, first.ahead);
    assert.ok(third.http <= 2, `third sync took ${third.http} requests`);   // explanation files, fetched in the background after, not counted
    assert.ok(!third.log.some((a) => /^retrieveMediaFile:p/.test(a)), 'pictures came from the phone');
    assert.ok(!third.log.includes('cardsInfo'), 'unchanged cards were not downloaded again');
    assert.ok(second.http <= 4, `second sync took ${second.http} requests`);
    assert.match(third.deck.find((c) => /data:image/.test(c[2]))[2], /data:image\/svg\+xml;base64,/);
    assert.deepEqual(errors, []);
  });

  await t.test('a card edited in Anki, or a changed template, is downloaded again', async () => {
    const { page } = await fresh();
    await setup(page);
    await run(page); await settle(page); await run(page); await settle(page);
    const id = await page.evaluate(async () => { const c = deck[1]; await Local.call('updateNoteFields', { note: { id: c.note, fields: { Back: 'EDITED' } } }); return c.id; });
    const r = await run(page);
    assert.match(r.deck.find((c) => c[0] === id)[2], /EDITED/);
    assert.deepEqual(r.log.filter((a) => a.startsWith('cardsInfo')), ['cardsInfo:1']);   // only the edited card
    await page.evaluate(() => { __col.models[1].name += ''; __col.models[1].tmpls[0].afmt += ' '; });   // the note type changes
    const r2 = await run(page);
    assert.deepEqual(r2.log.filter((a) => a.startsWith('cardsInfo')), [`cardsInfo:${r2.deck.length + r2.ahead.length}`]);   // every card again
  });

  await t.test('a picture changed in Anki is swapped in after the sync', async () => {
    const { page } = await fresh();
    await setup(page);
    await run(page); await settle(page);
    const id = await page.evaluate(() => deck.find((c) => /data:image/.test(c.a)).note);
    await page.evaluate(async (id) => {
      const db = await new Promise((ok) => { const r = indexedDB.open('flowcards-phone', 1); r.onsuccess = () => ok(r.result); });
      await new Promise((ok) => { const t = db.transaction('media', 'readwrite'); t.objectStore('media').put(new Blob(['<svg xmlns="http://www.w3.org/2000/svg">CHANGED</svg>']), `p${id}.svg`); t.oncomplete = ok; });
      mediaCheckedAt = 0;
    }, id);
    await run(page);
    await page.waitForFunction((id) => atob(deck.find((c) => c.note === id).a.match(/base64,([^"']+)/)[1]).includes('CHANGED'), id, { timeout: 5000 });
  });

  await t.test('an older AnkiConnect still gets every card, tags included', async () => {
    const { page, errors } = await fresh();
    await setup(page, true);
    const a = await run(page); await settle(page);
    const b = await run(page);
    assert.deepEqual(b.deck, a.deck);
    assert.ok(a.deck.every((c) => c[3] && c[4]), 'topic and lecture from the tags');
    assert.deepEqual(errors, []);
  });

  await t.test('settings: one page at a time, a summary line each, changes saved without a Save button', async () => {
    const { page, errors } = await fresh();
    await setup(page);
    await run(page); await settle(page);
    await page.evaluate(() => openSheet());
    assert.equal(await page.isVisible('#sNew'), false);
    assert.equal(await page.textContent('#sumDaily'), '5 new · up to 300 reviews');
    await page.click('#gDaily summary');
    assert.equal(await page.isVisible('#sNew'), true);
    assert.equal(await page.isVisible('#gFeel summary'), false);
    await page.click('#sBack'); await page.click('#gFeel summary');
    await page.waitForFunction(() => !$('#gDaily').open);
    await page.click('#sBack');
    await page.click('#gDaily summary');
    await page.fill('#sNew', '7');
    assert.equal(await page.evaluate(() => LS.get('cfg', {}).newLimit), 7);
    assert.equal(await page.textContent('#sumDaily'), '7 new · up to 300 reviews');
    // closing fetches the day's cards again with the new number
    await page.evaluate(() => closeSheet());
    await page.waitForFunction(() => deck.filter((c) => c.isNew).length === 7, null, { timeout: 15000 });
    assert.deepEqual(errors, []);
  });

  await t.test('symbols show as plain text, emoji become plain symbols, key-word notes still match', async () => {
    const { page } = await fresh();
    const r = await page.evaluate(() => {
      const c = { id: 1, note: 1, topic: 'Maths', q: 'What is X ∪ Y? 🔥', a: 'a ∈ X ∪ Y ↔ a ∈ X ∨ a ∈ Y ✅', next: [], gl: [['↔', 'if and only if']] };
      const el = makeCard(c, false);
      return { text: el.querySelector('.body').textContent, notes: el.querySelectorAll('.gl, [data-note]').length };
    });
    assert.ok(r.text.includes('↔︎'), 'the arrow asks for text style');
    assert.ok(!r.text.includes('🔥'));
    assert.ok(r.text.includes('✓') && !r.text.includes('✅'));
    assert.equal(r.notes, 1);
  });
});
