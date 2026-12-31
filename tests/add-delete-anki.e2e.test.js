// Adding and deleting cards against real Anki behind the real AnkiConnect add-on (tests/anki/harness.py):
// 1. Anki reachable: Add makes the note in Anki (in the chosen deck, with its tags); a duplicate front asks
//    before it's added; Delete (after its question) deletes the note and all its cards in Anki.
// 2. The whole deck on the phone, Anki out of reach: a new card and a deletion wait on the phone (the pill counts
//    them, the deleted card goes from the copy at once) and reach Anki at the next sync; the new card's cards
//    then come down into the copy.
// Run: ANKI_PY=… ANKI_CONNECT=… [ANKI_CONNECT_OLD=…] node --test tests/add-delete-anki.e2e.test.js (see mirror-anki).
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

let chromium = null;
try { ({ chromium } = require('playwright')); } catch {}
const { PY, NEW, OLD, FAKETIME, START, harness, BUILD } = require('./anki/lib.js');
const skip = !chromium || !PY || !NEW || !FAKETIME ? 'needs Playwright, ANKI_PY, ANKI_CONNECT and libfaketime' : false;

const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
function serve() {
  return new Promise((ok) => {
    const srv = http.createServer((req, res) => {
      const f = path.join(ROOT, decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/\/$/, '/index.html'));
      if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' });
      fs.createReadStream(f).pipe(res);
    }).listen(0, '127.0.0.1', () => ok(srv));
  });
}

// the + beside search at the top of the topics sheet
async function openNew(page) {
  await page.click('#topicBtn');
  await page.waitForFunction(() => !$('#topics').hidden);
  await page.click('#tAdd');
  await page.waitForFunction(() => !$('#edit').hidden && $('#topics').hidden);
}
// fills the open New card sheet and taps Add
async function addCard(page, { front, back, deck, type, tags }) {
  await page.waitForFunction(() => !$('#edSave').disabled, null, { timeout: 20000 });
  if (type) await page.selectOption('#edType', type);
  if (deck) await page.selectOption('#edDeck', deck);
  await page.click('#edFields .edf[data-name=Front] .fld.rich'); await page.keyboard.type(front);
  await page.click('#edFields .edf[data-name=Back] .fld.rich'); await page.keyboard.type(back);
  if (tags != null) await page.fill('#edTags', tags);   // (what's left in the box is added as you save)
  await page.click('#edSave');
}
async function deleteShown(page) {
  await page.evaluate(() => { if (!curEl.classList.contains('revealed')) reveal(); });
  const c = await page.evaluate(() => ({ id: cur.id, note: cur.note }));
  await page.click('.card:not(.next) .edt');
  await page.waitForFunction(() => !$('#edDel').disabled, null, { timeout: 20000 });
  await page.click('#edDel');
  await page.click('#edAskYes');
  await page.waitForFunction(() => $('#edit').hidden, null, { timeout: 20000 });
  return c;
}
const noteOf = (front) => `ids = col.find_notes('"Front:${front}"')
out = [dict(deck=col.decks.name(col.get_card(c).did), front=col.get_note(n)['Front'], back=col.get_note(n)['Back'], tags=sorted(col.get_note(n).tags), cards=len(col.get_note(n).card_ids())) for n in ids for c in col.get_note(n).card_ids()[:1]]`;

async function run(t, old) {
  const A = await harness(old ? OLD : NEW, old), srv = await serve();
  const browser = await chromium.launch(), ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, timezoneId: 'UTC', serviceWorkers: 'block' });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
  t.after(async () => { A.stop(); srv.close(); await browser.close(); });
  try {
    const clock = path.join(os.tmpdir(), `fc-clock-${new URL(A.url).port}`);
    await A.ctl(BUILD(true, clock));
    A.setTime(START);
    await page.clock.setFixedTime(START);
    await page.addInitScript((url) => {
      if (!localStorage.getItem('fc.cfg')) localStorage.setItem('fc.cfg', JSON.stringify({ url, source: 'anki', deck: 'Course', sound: false, haptics: false, streakFx: false, autoEx: 'off', ankiweb: false }));
    }, A.url);
    await page.goto(`http://127.0.0.1:${srv.address().port}/`);
    await page.waitForFunction(() => !syncing && deck.length > 0 && cur, null, { timeout: 60000 });

    // ---- 1. Anki reachable ----
    await page.evaluate(() => { if (!curEl.classList.contains('revealed')) reveal(); });
    const shownDeck = await page.evaluate(() => cur.deck);
    await openNew(page);
    await page.waitForFunction(() => !$('#edSave').disabled, null, { timeout: 20000 });
    assert.equal(await page.inputValue('#edDeck'), shownDeck, "the shown card's deck");
    assert.match((await page.$$eval('#edTagList .etag', (l) => l.map((x) => x.textContent))).join(), /^Topic T\d×$/, "the shown card's topic tag");
    assert.ok((await page.$$eval('#edDeck option', (o) => o.map((x) => x.value))).includes('Course::Part 2'));
    await addCard(page, { front: 'brand new front', back: 'brand new <b>back</b>', deck: 'Course::Part 2', type: 'Basic', tags: 'Topic::New, extra' });
    await page.waitForFunction(() => $('#edit').hidden, null, { timeout: 20000 });
    assert.match(await page.textContent('#toast'), /Added to Anki/);
    assert.deepEqual(await A.ctl(noteOf('brand new front')), [{ deck: 'Course::Part 2', front: 'brand new front', back: 'brand new &lt;b&gt;back&lt;/b&gt;', tags: ['Topic::New', 'extra'], cards: 1 }]);

    // a duplicate front asks first, then goes in on the second tap
    await openNew(page);
    await addCard(page, { front: 'brand new front', back: 'again', type: 'Basic' });
    await page.waitForFunction(() => /already a card/.test($('#edMsg').textContent), null, { timeout: 20000 });
    assert.equal(await page.isVisible('#edit'), true);
    await page.click('#edSave');
    await page.waitForFunction(() => $('#edit').hidden, null, { timeout: 20000 });
    assert.equal((await A.ctl(noteOf('brand new front'))).length, 2);

    // a reversed note: Delete says so and both cards go
    const rev = await A.ctl(`out = [n for n in col.find_notes('note:"Basic (and reversed card)"')]`);
    await page.evaluate((nids) => { for (let i = 0; i < deck.length && !nids.includes(deck[0].note); i++) deck.push(deck.shift()); cur = null; render(true); }, rev);
    const isRev = await page.evaluate((nids) => nids.includes(cur.note), rev);
    await page.evaluate(() => { if (!curEl.classList.contains('revealed')) reveal(); });
    await page.click('.card:not(.next) .edt');
    await page.waitForFunction(() => !$('#edDel').disabled, null, { timeout: 20000 });
    await page.click('#edDel');
    const ask = await page.textContent('#edAskT');
    if (isRev) assert.match(ask, /and the 1 other card made from the same note\? It goes from Anki too/);
    else assert.match(ask, /^Delete this card\? It goes from Anki too/);
    await page.click('#edAskNo');
    await page.click('#edClose');
    const gone = await deleteShown(page);
    assert.equal(await A.ctl(`out = len(col.find_notes('nid:${gone.note}'))`), 0, 'the note is deleted in Anki');
    assert.equal(await page.evaluate((n) => deck.some((c) => c.note === n), gone.note), false);
    assert.match(await page.textContent('#toast'), /Deleted from Anki/);

    // ---- 2. the whole deck on the phone, Anki out of reach ----
    await page.evaluate(() => { openSheet(); openGroup('gOffline'); });
    await page.click('#sMirror');
    await page.waitForFunction(() => mirrorReady && !syncing, null, { timeout: 120000 });
    await page.evaluate(() => closeSheet());
    await page.waitForFunction(() => !syncing && cur, null, { timeout: 60000 });
    const notesBefore = await A.ctl(`out = col.note_count()`);
    await page.route(A.url + '/**', (r) => r.abort());

    await page.evaluate(() => { if (!curEl.classList.contains('revealed')) reveal(); });
    await openNew(page);
    await addCard(page, { front: 'offline front', back: 'offline back', deck: 'Course', type: 'Basic (and reversed card)', tags: 'Topic::Offline' });
    await page.waitForFunction(() => $('#edit').hidden, null, { timeout: 20000 });
    assert.match(await page.textContent('#toast'), /goes to Anki at the next sync/);
    const off = await deleteShown(page);
    assert.match(await page.textContent('#toast'), /goes from Anki at the next sync/);
    const here = await page.evaluate(async (n) => ({ waiting: mirrorWaiting, cards: [...(await Mirror.store.load()).cards.values()].filter((c) => c.nid === n).length,
      inDeck: deck.some((c) => c.note === n), pill: $('#status .st').textContent }), off.note);
    assert.deepEqual({ ...here, pill: undefined }, { waiting: 2, cards: 0, inDeck: false, pill: undefined }, 'both wait; the deleted card left the copy');
    assert.match(here.pill, /↑2/);
    await page.unroute(A.url + '/**');
    assert.equal(await A.ctl(`out = col.note_count()`), notesBefore, 'Anki has nothing yet');
    assert.equal(await A.ctl(`out = len(col.find_notes('nid:${off.note}'))`), 1);

    // Anki back: the sync sends both, and the new card comes down into the copy
    await page.evaluate(() => sync(true)); await page.waitForFunction(() => !syncing, null, { timeout: 120000 });
    assert.equal(await A.ctl(`out = len(col.find_notes('nid:${off.note}'))`), 0, 'deleted in Anki at the sync');
    assert.deepEqual(await A.ctl(noteOf('offline front')), [{ deck: 'Course', front: 'offline front', back: 'offline back', tags: ['Topic::Offline'], cards: 2 }]);
    const nid = (await A.ctl(`out = list(col.find_notes('"Front:offline front"'))`))[0];
    assert.equal(await page.evaluate(async (n) => [...(await Mirror.store.load()).cards.values()].filter((c) => c.nid === n).length, nid), 2, 'its two cards are in the copy');
    assert.equal(await page.evaluate(() => mirrorWaiting), 0, 'nothing waits');

    // Anki reachable with the copy on: straight to Anki
    await openNew(page);
    await addCard(page, { front: 'online front', back: 'online back', deck: 'Course', type: 'Basic' });
    await page.waitForFunction(() => $('#edit').hidden, null, { timeout: 20000 });
    assert.match(await page.textContent('#toast'), /Added to Anki/);
    assert.equal((await A.ctl(noteOf('online front'))).length, 1);
    assert.equal(await page.evaluate(() => mirrorWaiting), 0);
    assert.deepEqual(errors, []);
  } catch (e) { console.error('Anki log:', A.log().slice(-3000)); throw e; }
}

test('add and delete cards with real Anki', { skip, timeout: 600000 }, (t) => run(t, false));
test('add and delete cards with real Anki: old AnkiConnect', { skip: skip || (!OLD && 'needs ANKI_CONNECT_OLD'), timeout: 600000 }, (t) => run(t, true));
