// Adding and deleting cards from the app, on the phone's own decks (phone mode).
// The + beside search in the topics sheet opens New card with that card's deck, note type and topic tags filled in; Add makes the
// note and its cards. The bin in Edit card asks first; Delete takes the note and all its cards away, everywhere.
// Run: node --test tests/add-delete.e2e.test.js   (the same against real Anki: tests/add-delete-anki.e2e.test.js)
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

// 6 new cards in Biology (every third note has a reversed card too)
async function setup(page) {
  await page.evaluate(async () => {
    cfg.source = 'phone'; cfg.newLimit = 20; cfg.sound = false; cfg.haptics = false; cfg.streakFx = false; saveCfg();
    const B = { id: 1, name: 'Basic', type: 0, flds: ['Front', 'Back'], tmpls: [{ name: 'Card 1', qfmt: '{{Front}}', afmt: '{{FrontSide}}<hr id=answer>{{Back}}' }] };
    const R = { id: 2, name: 'Basic (and reversed card)', type: 0, flds: ['Front', 'Back'], tmpls: [
      { name: 'Card 1', qfmt: '{{Front}}', afmt: '{{FrontSide}}<hr id=answer>{{Back}}' },
      { name: 'Card 2', qfmt: '{{Back}}', afmt: '{{FrontSide}}<hr id=answer>{{Front}}' }] };
    const notes = [], cards = []; let id = 1000, pos = 0;
    for (let i = 0; i < 4; i++) {
      id++; const rev = i === 0;
      notes.push({ id, guid: 'g' + id, mid: rev ? 2 : 1, tags: ['Topic::Cells', 'leech'], flds: [`front ${i}`, `back ${i}`] });
      cards.push({ id: id * 10, nid: id, did: 1, ord: 0, type: 0, queue: 0, due: ++pos, ivl: 0, left: 0, reps: 0, lapses: 0, s: 0, d: 0, lr: 0, first: 0 });
      if (rev) cards.push({ id: id * 10 + 1, nid: id, did: 1, ord: 1, type: 0, queue: 0, due: ++pos, ivl: 0, left: 0, reps: 0, lapses: 0, s: 0, d: 0, lr: 0, first: 0 });
    }
    await Local.merge({ models: { 1: B, 2: R }, decks: { 1: { id: 1, name: 'Biology', conf: null }, 2: { id: 2, name: 'Chemistry', conf: null } }, notes, cards, revlog: [], media: {} });
    await sync(true, true); if (!$('#sheet').hidden) closeSheet();
  });
  await page.waitForFunction(() => cur && curEl);
}
// the + beside search at the top of the topics sheet
async function openNew(page) {
  await page.click('#topicBtn');
  await page.waitForFunction(() => !$('#topics').hidden);
  await page.click('#tAdd');
  await page.waitForFunction(() => !$('#edit').hidden && $('#topics').hidden);
}
const revealIt = (page) => page.evaluate(() => { if (!curEl.classList.contains('revealed')) reveal(); });

test('add and delete cards on the phone', { skip: !chromium && 'Playwright is not installed' }, async (t) => {
  const srv = await serve(), url = `http://localhost:${srv.address().port}/`;
  const browser = await chromium.launch();
  t.after(async () => { await browser.close(); srv.close(); });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  const page = await ctx.newPage(), errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url);
  await page.waitForFunction(() => typeof Local !== 'undefined' && typeof sync === 'function');
  await setup(page);

  await t.test('+ opens New card filled in from the shown card', async () => {
    await page.evaluate(() => { while (cur && cur.note !== 1001) { deck.push(deck.shift()); cur = null; render(true); } });
    await revealIt(page);
    await openNew(page);
    await page.waitForFunction(() => !$('#edSave').disabled);
    assert.equal(await page.textContent('#edit h2'), 'New card');
    assert.equal(await page.isVisible('#edDel'), false, 'no bin on a new card');
    assert.equal(await page.inputValue('#edDeck'), 'Biology');
    assert.equal(await page.inputValue('#edType'), 'Basic (and reversed card)', "the card's own note type");
    assert.deepEqual(await page.$$eval('#edTagList .etag', (l) => l.map((x) => x.textContent)), ['Topic Cells×'], 'topic tags kept, leech left out');
    assert.deepEqual(await page.$$eval('#edFields .edf', (fs) => fs.map((f) => f.dataset.name)), ['Front', 'Back']);
  });

  await t.test('Add needs a front, then makes the note and its cards', async () => {
    await page.click('#edSave');
    assert.match(await page.textContent('#edMsg'), /Write the front/);
    await page.selectOption('#edType', 'Basic');
    await page.selectOption('#edDeck', 'Chemistry');
    await page.click('#edFields .edf[data-name=Front] .fld.rich');
    await page.keyboard.type('What is an ion?');
    await page.click('#edFields .edf[data-name=Back] .fld.rich');
    await page.keyboard.type('A charged atom');
    await page.fill('#edTags', 'Topic::Atoms, new');
    await page.click('#edSave');
    await page.waitForFunction(() => $('#edit').hidden);
    const made = await page.evaluate(async () => {
      const ids = await Local.call('findNotes', { query: '"deck:Chemistry"' });
      const [n] = await Local.call('notesInfo', { notes: ids });
      const info = await Local.call('cardsInfo', { cards: n.cards });
      return { n: ids.length, f: n.fields.Front.value, b: n.fields.Back.value, tags: n.tags, cards: info.map((c) => [c.deckName, c.type, c.queue]) };
    });
    assert.deepEqual(made, { n: 1, f: 'What is an ion?', b: 'A charged atom', tags: ['Topic::Atoms', 'new'], cards: [['Chemistry', 0, 0]] });
    assert.match(await page.textContent('#toast'), /Card added/);
  });

  await t.test('the bin asks first; Keep it keeps the card', async () => {
    const id = await page.evaluate(() => cur.id);
    await page.click('.card:not(.next) .edt');
    await page.waitForFunction(() => !$('#edDel').disabled);
    await page.click('#edDel');
    assert.equal(await page.isVisible('#edAsk'), true);
    assert.equal(await page.isVisible('#edSave'), false, 'Save hides while it asks');
    assert.match(await page.textContent('#edAskT'), /Delete this card and the 1 other card made from the same note\? It goes from this phone/);
    await page.click('#edAskNo');
    assert.equal(await page.isVisible('#edAsk'), false);
    assert.equal(await page.isVisible('#edSave'), true);
    await page.click('#edClose');
    assert.equal(await page.evaluate(() => cur.id), id);
    assert.equal(await page.evaluate(async () => (await Local.call('findCards', { query: 'nid:1001' })).length), 2);
  });

  await t.test('Delete takes the note and both its cards, and the next card comes up', async () => {
    const before = await page.evaluate(() => ({ len: deck.length, total }));
    await page.click('.card:not(.next) .edt');
    await page.waitForFunction(() => !$('#edDel').disabled);
    await page.click('#edDel');
    await page.click('#edAskYes');
    await page.waitForFunction(() => $('#edit').hidden);
    await page.waitForTimeout(600);
    const after = await page.evaluate(async () => ({
      left: deck.filter((c) => c.note === 1001).length, cur: cur && cur.note, len: deck.length, total,
      local: (await Local.call('notesInfo', { notes: [1001] }))[0], cards: await Local.call('findCards', { query: 'deck:*' }),
      flying: $('#fly').children.length,
    }));
    assert.equal(after.left, 0, 'neither card is left in the deck');
    assert.notEqual(after.cur, 1001);
    assert.equal(after.len, before.len - 2);
    assert.equal(after.total, before.total - 2);
    assert.deepEqual(after.local, {}, 'the note is gone from the phone');
    assert.equal(after.cards.includes(10010) || after.cards.includes(10011), false);
    assert.equal(after.flying, 0, 'the old card has fallen away');
    assert.match(await page.textContent('#toast'), /Card deleted/);
  });

  await t.test('after a reload it stays gone', async () => {
    await page.reload();
    await page.waitForFunction(() => typeof sync === 'function' && cur);
    await page.evaluate(() => sync(true, true));
    assert.equal(await page.evaluate(() => deck.some((c) => c.note === 1001)), false);
  });

  await t.test('demo deck: add explains, delete only on screen', async () => {
    await page.evaluate(() => startDemo());
    await page.waitForFunction(() => cfg.demo && cur);
    await revealIt(page);
    await openNew(page);
    await page.waitForFunction(() => !$('#edMsg').hidden && /demo/.test($('#edMsg').textContent));
    await page.click('#edClose');
    const id = await page.evaluate(() => cur.id);
    await page.click('.card:not(.next) .edt');
    await page.waitForFunction(() => !$('#edDel').disabled);
    await page.click('#edDel');
    assert.match(await page.textContent('#edAskT'), /Demo/);
    await page.click('#edAskYes');
    await page.waitForFunction(() => $('#edit').hidden);
    assert.equal(await page.evaluate((id) => deck.some((c) => c.id === id), id), false);
  });

  assert.deepEqual(errors, []);
});
