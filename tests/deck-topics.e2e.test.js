// Browser tests for decks used as topics, and studying several decks at once. Run: node --test tests/*.test.js
// Uses decks on the phone (local.js), so it needs no Anki. Needs Playwright with a Chromium; skipped if it isn't installed.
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

// A friend's collection: each subject its own deck, no tags. Biology has two subdecks (its lectures),
// Default is empty. `tagged` instead gives every card Milo-style Topic:: tags.
async function setup(page, { tagged = false } = {}) {
  await page.evaluate(async (tagged) => {
    cfg.source = 'phone'; cfg.newLimit = 30; cfg.mixNew = true; saveCfg();
    const M = { id: 1, name: 'Basic', type: 0, flds: ['Front', 'Back'], tmpls: [{ name: 'Card 1', qfmt: '{{Front}}', afmt: '{{FrontSide}}<hr id=answer>{{Back}}' }] };
    const decks = { 1: 'Biology', 2: 'Biology::Cells', 3: 'Biology::Genetics', 4: 'Chemistry', 5: 'History', 6: 'Default' };
    const D = {}; for (const [id, name] of Object.entries(decks)) D[id] = { id: +id, name, conf: null };
    const notes = [], cards = []; let id = 1000, pos = 0;
    const add = (did, n) => { for (let i = 0; i < n; i++) { id++;
      const name = decks[did];
      notes.push({ id, guid: 'g' + id, mid: 1, tags: tagged ? ['Topic::' + (did === 5 ? 'Humanities' : 'Science')] : [], flds: [`${name} q${i}`, 'a'] });
      cards.push({ id, nid: id, did, ord: 0, type: 0, queue: 0, due: ++pos, ivl: 0, left: 0, reps: 0, lapses: 0, s: 0, d: 0, lr: 0, first: 0 }); } };
    add(1, 2); add(2, 3); add(3, 4); add(4, 5); add(5, 6);
    await Local.merge({ models: { 1: M }, decks: D, notes, cards, revlog: [], media: {} });
    await sync(true, true); if (!$('#sheet').hidden) closeSheet();
  }, tagged);
}
const topicsOf = (page) => page.evaluate(() => {
  const t = {}; for (const c of deck) t[c.topic + ' / ' + c.lec] = (t[c.topic + ' / ' + c.lec] || 0) + 1; return t;
});

test('decks as topics', { skip: !chromium && 'Playwright is not installed' }, async (t) => {
  const srv = await serve(), url = `http://localhost:${srv.address().port}/`;
  const browser = await chromium.launch();
  t.after(async () => { await browser.close(); srv.close(); });
  const fresh = async (opt) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
    const page = await ctx.newPage(), errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(url);
    await page.waitForFunction(() => typeof Local !== 'undefined' && typeof sync === 'function');
    await setup(page, opt);
    return { page, errors };
  };

  await t.test('with all decks and no Topic:: tags, each deck is a topic and its subdecks are lectures', async () => {
    const { page, errors } = await fresh();
    assert.deepEqual(await page.evaluate(() => deckTopics), ['Biology', 'Chemistry', 'History']);   // Default is empty
    assert.deepEqual(await topicsOf(page), {
      'Biology / null': 2, 'Biology / Biology::Cells': 3, 'Biology / Biology::Genetics': 4, 'Chemistry / null': 5, 'History / null': 6,
    });
    // the Review topic picker, and a lecture under Biology
    await page.click('#topicBtn');
    await page.waitForSelector('#topicList .chip:has-text("Chemistry")');
    const chips = await page.$$eval('#topicList .chip span', (s) => s.map((x) => x.textContent));
    assert.deepEqual(chips, ['All topics', 'Biology', 'Chemistry', 'History']);
    await page.click('#topicList .chip:has-text("Biology")');
    await page.click('#topicBtn');
    await page.waitForSelector('#lecList .lec:has-text("Genetics")');
    await page.click('#lecList .lec:has-text("Genetics")');
    assert.match(await page.textContent('#lecList .lecgo .primary'), /Whole lecture · 4/);
    await page.click('#lecList .lecgo .primary');
    await page.waitForFunction(() => $('#topics').hidden);
    assert.equal(await page.textContent('#topicLbl'), 'Biology · Genetics');
    assert.deepEqual(await page.evaluate(() => [...new Set(view().map((c) => c.deck))]), ['Biology::Genetics']);
    assert.deepEqual(errors, []);
  });

  await t.test('stats, practice counts and search group by deck', async () => {
    const { page, errors } = await fresh();
    const s = await page.evaluate(async () => {
      const st = await gatherStats();
      await refreshPracticeCounts();
      return { topics: st.topics.map((r) => [r.t, r.total]), lecs: st.lectures.map((r) => [r.k, r.t, r.total]), pcounts: LS.get('pcounts', {}) };
    });
    assert.deepEqual(s.topics, [['Biology', 9], ['Chemistry', 5], ['History', 6]]);
    const idx = await page.evaluate(async () => { await Search.build(true); return (await IDB.get('searchIndex')).map((r) => r.t); });
    assert.deepEqual([...new Set(idx)], ['Biology', 'Chemistry', 'History']);
    assert.deepEqual(s.lecs, [['Biology::Cells', 'Biology', 3], ['Biology::Genetics', 'Biology', 4]]);
    {
      const p = await page.evaluate(async () => { cfg.pNew = true; await refreshPracticeCounts(); return [LS.get('pcounts', {}), LS.get('plecs', {})]; });
      assert.deepEqual(p[0], { Biology: 9, Chemistry: 5, History: 6 });
      assert.deepEqual(p[1], { 'Biology::Cells': 3, 'Biology::Genetics': 4 });
    }
    assert.deepEqual(errors, []);
  });

  await t.test('a learn-by date on a deck gives it its share of new cards first', async () => {
    const { page } = await fresh();
    const first = await page.evaluate(async () => {
      cfg.newLimit = 4; cfg.mixNew = false;
      const d = new Date(); d.setDate(d.getDate() + 3); cfg.learnBy = { History: d.toLocaleDateString('en-CA') }; saveCfg();
      cur = null; await sync(true, true);
      return deck.map((c) => c.topic);
    });
    assert.deepEqual(first.slice(0, 2), ['History', 'History']);   // 6 unseen over 3 days: 2 today, first
    assert.equal(first.filter((x) => x === 'History').length, 2);
  });

  await t.test('several decks: only those, and they are the topics', async () => {
    const { page, errors } = await fresh();
    const r = await page.evaluate(async () => {
      cfg.decks = ['Chemistry', 'History']; saveCfg(); await sync(true, true);
      return { topics: deckTopics, decks: [...new Set(deck.map((c) => c.deck))].sort(), n: deck.length };
    });
    assert.deepEqual(r, { topics: ['Chemistry', 'History'], decks: ['Chemistry', 'History'], n: 11 });
    assert.deepEqual(errors, []);
  });

  await t.test('Settings: Several decks, tick two, and the cards follow when Settings closes', async () => {
    const { page, errors } = await fresh();
    await page.evaluate(() => { openSheet(); openGroup('gCards'); });
    await page.selectOption('#sDeck', { label: 'Several decks…' });
    await page.waitForSelector('#sDeckMulti:not([hidden])');
    await page.click('#sDeckMulti label:has-text("Biology") >> nth=0');
    await page.click('#sDeckMulti label:has-text("Chemistry")');
    // a subdeck of a ticked deck is already in
    assert.deepEqual(await page.$$eval('#sDeckMulti input', (l) => l.map((i) => [i.nextElementSibling.textContent, i.checked, i.disabled])), [
      ['Biology', true, false], ['Biology › Cells', true, true], ['Biology › Genetics', true, true], ['Chemistry', true, false], ['Default', false, false], ['History', false, false]]);
    assert.equal(await page.$eval('#sDeck', (s) => s.selectedOptions[0].textContent), '2 decks');
    assert.match(await page.textContent('#sumCards'), /2 decks/);
    await page.evaluate(() => closeSheet());
    await page.waitForFunction(() => !syncing && deck.length === 14 && JSON.stringify(deckTopics) === '["Biology","Chemistry"]');
    // back to one deck: its subdecks are its topics
    await page.evaluate(() => { openSheet(); openGroup('gCards'); });
    await page.selectOption('#sDeck', 'Biology');
    assert.equal(await page.isHidden('#sDeckMulti'), true);
    await page.evaluate(() => closeSheet());
    await page.waitForFunction(() => !syncing && deck.length === 9 && JSON.stringify(deckTopics) === '["Biology::Cells","Biology::Genetics"]');
    assert.deepEqual(errors, []);
  });

  await t.test('Topic:: tags still win when the cards have them (Milo\'s deck), whatever the decks', async () => {
    const { page, errors } = await fresh({ tagged: true });
    assert.equal(await page.evaluate(() => deckTopics), null);
    assert.deepEqual(await page.evaluate(() => [...new Set(deck.map((c) => c.topic))].sort()), ['Humanities', 'Science']);
    // and with several decks picked too
    const r = await page.evaluate(async () => { cfg.decks = ['Chemistry', 'History']; saveCfg(); await sync(true, true); return [deckTopics, [...new Set(deck.map((c) => c.topic))].sort()]; });
    assert.deepEqual(r, [null, ['Humanities', 'Science']]);
    // unless you choose decks
    const d = await page.evaluate(async () => { cfg.topicsFrom = 'decks'; saveCfg(); await sync(true, true); return [deckTopics, [...new Set(deck.map((c) => c.topic))].sort()]; });
    assert.deepEqual(d, [['Chemistry', 'History'], ['Chemistry', 'History']]);
    assert.deepEqual(errors, []);
  });
});
