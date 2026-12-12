// Browser tests for studying a whole lecture from the Review tab. Run: node --test tests/*.test.js
// Uses a deck on the phone (local.js), so it needs no Anki. Needs Playwright with a Chromium; skipped if it isn't installed.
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

// 10 new C cards, Maths L1 (4 new + 2 reviews not due for days), Maths L2 (3 new); 5 new cards a day
async function setup(page) {
  await page.evaluate(async () => {
    cfg.source = 'phone'; cfg.newLimit = 5; cfg.mixNew = true; saveCfg();
    const M = { id: 1, name: 'Basic', type: 0, flds: ['Front', 'Back'], tmpls: [{ name: 'Card 1', qfmt: '{{Front}}', afmt: '{{FrontSide}}<hr id=answer>{{Back}}' }] };
    const d = new Date(Date.now() - 4 * 3600e3), today = Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5);
    const notes = [], cards = []; let id = 1000, pos = 0;
    const add = (topic, lec, n, review) => { for (let i = 0; i < n; i++) { id++;
      notes.push({ id, guid: 'g' + id, mid: 1, tags: ['Topic::' + topic, `Lecture::${topic}::${lec}`], flds: [`${topic} ${lec} q${i}`, 'a'] });
      cards.push(review ? { id, nid: id, did: 1, ord: 0, type: 2, queue: 2, due: today + 5 + i, ivl: 10, left: 0, reps: 3, lapses: 0, s: 12, d: 5, lr: Date.now() - 5 * 864e5, first: Date.now() - 20 * 864e5 }
        : { id, nid: id, did: 1, ord: 0, type: 0, queue: 0, due: ++pos, ivl: 0, left: 0, reps: 0, lapses: 0, s: 0, d: 0, lr: 0, first: 0 }); } };
    add('C', '01_Intro', 10); add('Maths', '01_Logic', 4); add('Maths', '01_Logic', 2, true); add('Maths', '02_Sets', 3);
    await Local.merge({ models: { 1: M }, decks: { 1: { id: 1, name: 'Test', conf: null } }, notes, cards, revlog: [], media: {} });
    await sync(true, true); if (!$('#sheet').hidden) closeSheet();
    cfg.topic = 'Maths'; saveCfg();
  });
}
const pickLecture = async (page, name) => {
  await page.click('#topicBtn');
  await page.waitForSelector(`#lecList .lec:has-text("${name}")`);
  await page.click(`#lecList .lec:has-text("${name}")`);
  await page.click('#lecList .lecgo .primary');
  await page.waitForFunction(() => $('#topics').hidden);
};
const shape = (page) => page.evaluate(() => ({ deck: deck.map((c) => c.lec + (c.extra ? '*' : '')), total, doneCount }));

test('study a whole lecture', { skip: !chromium && 'Playwright is not installed' }, async (t) => {
  const srv = await serve(), url = `http://localhost:${srv.address().port}/`;
  const browser = await chromium.launch();
  t.after(async () => { await browser.close(); srv.close(); });
  const fresh = async () => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
    const page = await ctx.newPage(), errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(url);
    await page.waitForFunction(() => typeof Local !== 'undefined' && typeof sync === 'function');
    await setup(page);
    return { page, errors };
  };

  await t.test('lists lectures with nothing due, and brings in every card of the one picked', async () => {
    const { page, errors } = await fresh();
    await page.click('#topicBtn');
    await page.waitForSelector('#lecList .lec:has-text("Sets")');
    await page.click('#lecList .lec:has-text("Sets")');
    assert.match(await page.textContent('#lecList .lecgo .primary'), /Whole lecture · 3/);
    assert.equal(await page.isDisabled('#lecList .lecgo .ghost'), true);   // nothing of it is due today
    await page.click('#lecList .lecgo .primary');
    await page.waitForFunction(() => $('#topics').hidden);
    const v = await page.evaluate(() => ({ lbl: $('#topicLbl').textContent, view: view().map((c) => c.lec) }));
    assert.equal(v.lbl, 'Maths · L2');
    assert.deepEqual(v.view, ['Maths::02_Sets', 'Maths::02_Sets', 'Maths::02_Sets']);
    assert.deepEqual(errors, []);
  });

  await t.test('cards not due yet come in too, and answering one early goes to Anki', async () => {
    const { page } = await fresh();
    await pickLecture(page, 'Logic');
    assert.deepEqual(await page.evaluate(() => view().map((c) => c.phase)), ['new', 'new', 'review', 'review', 'new', 'new']);
    const r = await page.evaluate(async () => {
      while (cur.isNew) { curEl.classList.add('revealed'); answer(4, 'right'); }
      const c = cur; curEl.classList.add('revealed'); answer(3, 'right'); await flush(true);
      return (await anki('cardsInfo', { cards: [c.id] }))[0].reps;
    });
    assert.equal(r, 4);
  });

  await t.test("each new card from it takes one of today's new-card places, and Undo gives it back", async () => {
    const { page } = await fresh();
    await pickLecture(page, 'Sets');
    const before = await shape(page);
    assert.equal(before.total, 8);
    await page.evaluate(() => { curEl.classList.add('revealed'); answer(4, 'right'); });
    const after = await shape(page);
    assert.equal(after.total, 7);
    assert.equal(after.deck.filter((k) => !k.endsWith('*')).length, 4);   // one of the day's 5 new cards gave way
    await page.evaluate(() => undo());
    assert.deepEqual(await shape(page), before);
  });

  await t.test("after a sync the day's new cards are still 5 in all, and the lecture's unanswered cards stay", async () => {
    const { page } = await fresh();
    await pickLecture(page, 'Sets');
    const s = await page.evaluate(async () => {
      for (let i = 0; i < 2; i++) { curEl.classList.add('revealed'); answer(4, 'right'); }
      await sync(true, true);
      return { deck: deck.map((c) => c.lec + (c.extra ? '*' : '')), view: view().length };
    });
    assert.equal(s.deck.filter((k) => !k.endsWith('*')).length, 3);   // 5 a day, 2 already done from the lecture
    assert.deepEqual(s.deck.filter((k) => k.endsWith('*')), ['Maths::02_Sets*']);
    assert.equal(s.view, 1);
  });
  await t.test("a lecture's cards already due today are never dropped, and you get all of it past the limit", async () => {
    const { page } = await fresh();
    await page.evaluate(async () => { cfg.newLimit = 2; saveCfg(); await sync(true, true); });   // today: one C and one Logic new card
    await pickLecture(page, 'Logic');
    const n0 = await page.evaluate(() => view().length);
    const r = await page.evaluate(async () => {
      // put the lecture's card from today's own new cards last (as if put back after an Again), behind the added ones
      const own = deck.find((c) => c.lec === cfg.lecture && c.isNew && !c.extra); deck.splice(deck.indexOf(own), 1); deck.push(own); cur = null; render(true);
      const ids = new Set(view().map((c) => c.id)), seen = new Set();
      for (let k = 0; k < 40 && cur; k++) { seen.add(cur.id); curEl.classList.add('revealed'); answer(4, 'right'); if (k === 2) await sync(true, true); }
      return { all: [...ids].every((id) => seen.has(id)), left: view().length };
    });
    assert.equal(n0, 6);
    assert.equal(r.all, true);   // every Logic card was shown, though its 4 new ones plus the day's others pass 5
    assert.equal(r.left, 0);
  });
  await t.test('works offline from the lecture cards saved on the phone', async () => {
    const { page } = await fresh();
    await page.evaluate(async () => {
      const info = await cardsInfo(await anki('findCards', { query: 'tag:Lecture::*' }));
      const out = {}; for (const c of await buildCards(info, {}, (r) => phaseOf(r, {}))) out[c.id] = c;
      cfg.source = 'anki'; cfg.url = 'http://127.0.0.1:9'; online = false;   // Anki out of reach (and its own saved data)
      await IDB.set('lcache', out); LS.set('rlecs', { 'Maths::02_Sets': [3, 3] });
    });
    await pickLecture(page, 'Sets');
    const v = await page.evaluate(() => ({ view: view().map((c) => c.lec), lbl: $('#topicLbl').textContent }));
    assert.deepEqual(v.view, ['Maths::02_Sets', 'Maths::02_Sets', 'Maths::02_Sets']);
    await page.evaluate(() => { curEl.classList.add('revealed'); answer(4, 'right'); });
    assert.equal(await page.evaluate(() => queue.length), 1);   // the answer waits for Anki
  });
});
