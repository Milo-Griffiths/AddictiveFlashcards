// Writing a card's explanation, its tags, and how a tag's maths and code are shown (cardedit.js, exstore.js, cardfmt.js).
// Run: node --test tests/card-extras.e2e.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

let chromium = null;
try { ({ chromium } = require('playwright')); } catch {}

const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
const EX = '_flowcards_explanations.json';
// a stand-in for Anki: serves the app, and answers AnkiConnect requests from `db`
function serve(db) {
  const act = {
    version: () => 6, deckNames: () => ['Uni'], getTags: () => [...new Set(db.notes.flatMap((n) => n.tags))],
    findCards: () => db.notes.map((n) => n.id * 10), findNotes: () => db.notes.map((n) => n.id),
    notesInfo: ({ notes }) => notes.map((id) => { const n = db.notes.find((x) => x.id === id); return n ? { noteId: id, modelName: 'Basic', tags: [...n.tags], fields: { Front: { value: n.q, order: 0 }, Back: { value: n.a, order: 1 } }, cards: [id * 10] } : {}; }),
    cardsInfo: ({ cards }) => cards.map((id) => { const n = db.notes.find((x) => x.id === id / 10); return { cardId: id, note: n.id, deckName: 'Uni', modelName: 'Basic', type: 0, queue: 0, due: 1, interval: 0, reps: 0, lapses: 0, question: n.q, answer: `${n.q}<hr id=answer>${n.a}`, nextReviews: ['1m', '6m', '10m', '4d'] }; }),
    updateNoteFields: ({ note }) => { const n = db.notes.find((x) => x.id === note.id); if (note.fields.Front != null) n.q = note.fields.Front; if (note.fields.Back != null) n.a = note.fields.Back; return null; },
    // like Anki: taking off a tag takes off the ones under it
    removeTags: ({ notes, tags }) => { for (const n of db.notes) if (notes.includes(n.id)) n.tags = n.tags.filter((t) => t !== tags && !t.startsWith(tags + '::')); return null; },
    addTags: ({ notes, tags }) => { for (const n of db.notes) if (notes.includes(n.id) && !n.tags.includes(tags)) n.tags.push(tags); return null; },
    addNote: ({ note }) => { const id = 9000 + db.notes.length; db.notes.push({ id, q: note.fields.Front, a: note.fields.Back, tags: note.tags }); return id; },
    modelNames: () => ['Basic'], modelFieldNames: () => ['Front', 'Back'],
    retrieveMediaFile: ({ filename }) => (db.media[filename] ? Buffer.from(db.media[filename]).toString('base64') : false),
    storeMediaFile: ({ filename, data }) => { db.media[filename] = Buffer.from(data, 'base64').toString('utf8'); db.stored++; return filename; },
    getDeckStats: () => ({}), getDeckConfig: () => null, multi: ({ actions }) => actions.map((a) => { try { return { result: run(a.action, a.params || {}), error: null }; } catch (e) { return { result: null, error: String(e.message) }; } }),
  };
  const run = (a, p) => { if (!act[a]) throw new Error('unsupported action ' + a); return act[a](p); };
  return new Promise((ok) => {
    const srv = http.createServer((req, res) => {
      if (req.method === 'POST') {
        let b = ''; req.on('data', (d) => { b += d; }); req.on('end', () => {
          if (db.off) return req.socket.destroy();
          const { action, params } = JSON.parse(b); let out;
          try { out = { result: run(action, params || {}), error: null }; } catch (e) { out = { result: null, error: String(e.message) }; }
          res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(out));
        });
        return;
      }
      const f = path.join(ROOT, decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/\/$/, '/index.html'));
      if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' });
      fs.createReadStream(f).pipe(res);
    }).listen(0, () => ok(srv));
  });
}

const newDb = () => ({ off: false, stored: 0, media: { [EX]: JSON.stringify({ 777: '<p>Someone else’s note</p>', 2: '<p>Old <b>words</b></p>' }) }, notes: [
  { id: 1, q: 'What is a loop?', a: '<code>for x in xs:<br>&nbsp;&nbsp;print(x)</code>', tags: ['code', 'code::loops', 'leech'] },
  { id: 2, q: 'Half of 1?', a: 'x/2 where x = 1', tags: ['Topic::Sums', 'Lecture::Sums::02_Halves', 'FlowCards::BadExplanation'] },
  { id: 3, q: 'Third', a: 'three', tags: [] }] });

async function open(t, source) {
  const db = newDb(), srv = await serve(db), url = `http://localhost:${srv.address().port}/`;
  const browser = await chromium.launch(), ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  t.after(async () => { await browser.close(); srv.close(); });
  const page = await ctx.newPage(), errors = []; page.on('pageerror', (e) => errors.push(String(e)));
  await page.addInitScript(([url, source]) => { if (!localStorage.getItem('fc.cfg')) localStorage.setItem('fc.cfg', JSON.stringify({ url, source, sound: false, haptics: false, streakFx: false, autoEx: 'off', ankiweb: false, flip: false })); }, [url, source]);
  await page.goto(url);
  await page.waitForFunction(() => typeof TagBox !== 'undefined' && typeof backupUI === 'function');
  if (source === 'phone') await page.evaluate(async (notes) => {
    const m = { id: 1, name: 'Basic', type: 0, flds: ['Front', 'Back'], tmpls: [{ name: 'Card 1', qfmt: '{{Front}}', afmt: '{{FrontSide}}<hr id=answer>{{Back}}' }] };
    await Local.merge({ models: { 1: m }, decks: { 1: { id: 1, name: 'Uni', conf: null } }, revlog: [], media: {},
      notes: notes.map((n) => ({ id: n.id, guid: 'g' + n.id, mid: 1, tags: n.tags, flds: [n.q, n.a] })),
      cards: notes.map((n, i) => ({ id: n.id * 10, nid: n.id, did: 1, ord: 0, type: 0, queue: 0, due: i, ivl: 0, left: 0, reps: 0, lapses: 0, s: 0, d: 0, lr: 0, first: 0 })) });
    await sync(true, true); if (!$('#sheet').hidden) closeSheet();
  }, db.notes);
  await page.waitForFunction(() => !syncing && cur && deck.length === 3);
  return { page, db, errors };
}
// brings a note's card up, flipped, and opens its editor
async function edit(page, note) {
  await page.waitForFunction(() => !syncing);
  await page.evaluate((n) => { const i = deck.findIndex((c) => c.note === n); deck.unshift(...deck.splice(i, 1)); cur = null; pin = deck[0]; render(true); reveal(); }, note);
  assert.equal(await page.evaluate(() => cur.note), note);
  await page.click('.card:not(.next) .edt');
  await page.waitForFunction(() => !$('#edSave').disabled);
}
const save = async (page) => { await page.click('#edSave'); await page.waitForFunction(() => $('#edit').hidden); };
const settle = (page) => page.waitForFunction(() => !syncing && !ExStore.count() && !tagQueue.length);
const chips = (page) => page.$$eval('#edTagList .etag', (l) => l.map((x) => x.textContent.replace('×', '')));

test('explanations and tags, with Anki on a computer', { skip: !chromium && 'Playwright is not installed' }, async (t) => {
  const { page, db, errors } = await open(t, 'anki');

  await t.test('a new explanation shows at once and joins the ones already in Anki’s file', async () => {
    await edit(page, 1);
    await page.click('.exf'); await page.keyboard.type('It repeats, once per item & stops');
    await save(page);
    assert.equal(await page.isVisible('.card:not(.next) .exb:not(.rdb)'), true, 'the Explain button is there straight away');
    await settle(page);
    assert.deepEqual(JSON.parse(db.media[EX]), { 777: '<p>Someone else’s note</p>', 2: '<p>Old <b>words</b></p>', 1: 'It repeats, once per item &amp; stops' });
    await page.click('.card:not(.next) .exb:not(.rdb)');
    assert.equal(await page.textContent('#exBody'), 'It repeats, once per item & stops');
    // Edit in the explanation sheet opens it to change
    await page.click('#exEdit');
    await page.waitForFunction(() => !$('#edSave').disabled);
    assert.equal(await page.textContent('.exf'), 'It repeats, once per item & stops');
    await page.click('#edClose');
  });

  await t.test('rewriting a flagged one takes the flag off; emptying it removes it', async () => {
    await edit(page, 2);
    await page.click('.exf'); await page.keyboard.press('End'); await page.keyboard.type(' and more');
    await save(page); await settle(page);
    assert.equal(JSON.parse(db.media[EX])[2], '<p>Old <b>words and more</b></p>');
    assert.equal(db.notes[1].tags.includes('FlowCards::BadExplanation'), false);
    await edit(page, 2);
    await page.click('.exf'); await page.keyboard.press('Control+A'); await page.keyboard.press('Delete');
    await save(page); await settle(page);
    assert.equal(2 in JSON.parse(db.media[EX]), false);
    assert.equal(await page.isVisible('.card:not(.next) .exb:not(.rdb)'), false);
  });

  await t.test('tags: chips, new topic, tag under a removed one kept, hidden marks untouched', async () => {
    await edit(page, 1);
    assert.deepEqual(await chips(page), ['code', 'code › loops']);
    await page.click('#edTagList .etag:first-child .etx');
    await page.fill('#edTags', 'Cell bio');
    await page.click('#edTagSug button:has-text("New topic")');
    await page.fill('#edTags', 'exam 2'); await page.press('#edTags', 'Enter');
    assert.deepEqual(await chips(page), ['code › loops', 'Topic Cell bio', 'exam 2']);
    await save(page);
    assert.equal(await page.evaluate(() => cur.topic), 'Cell_bio');
    assert.match(await page.textContent('.card:not(.next) .tag'), /Cell bio/);
    await settle(page);
    assert.deepEqual([...db.notes[0].tags].sort(), ['Topic::Cell_bio', 'code::loops', 'exam_2', 'leech']);
    // the new topic is in the picker
    await page.click('#topicBtn');
    await page.waitForSelector('#topicList .chip:has-text("Cell bio")');
    await page.evaluate(() => closeTopics());
  });

  await t.test('another topic replaces the old one and its lecture', async () => {
    await edit(page, 2);
    assert.deepEqual(await chips(page), ['Topic Sums', 'Lecture 2 · Halves']);
    await page.fill('#edTags', 'cell');
    await page.click('#edTagSug button:has-text("Cell bio")');
    assert.deepEqual(await chips(page), ['Topic Cell bio']);
    await save(page); await settle(page);
    assert.deepEqual(db.notes[1].tags, ['Topic::Cell_bio']);
  });

  await t.test('Anki out of reach: both still change, wait on the phone through a reload, and go when it’s back', async () => {
    db.off = true;
    await edit(page, 3);
    assert.match(await page.textContent('#edMsg'), /Can’t reach Anki, so only the explanation and tags/);
    await page.click('.exf'); await page.keyboard.type('offline words');
    await page.fill('#edTags', 'later');
    await save(page);
    assert.equal(await page.evaluate(() => cur.ex), 'offline words');
    await page.waitForFunction(() => !syncing);
    await page.reload();
    await page.waitForFunction(() => typeof backupUI === 'function' && !syncing && cur && ExStore.count() === 1 && tagQueue.length === 1);
    assert.match(await page.textContent('#status .st'), /↑2/);
    // meanwhile someone else writes to the file
    db.media[EX] = JSON.stringify({ ...JSON.parse(db.media[EX]), 555: 'theirs' });
    db.off = false;
    await page.evaluate(() => { retryAt = 0; return sync(true); }); await settle(page);
    const ex = JSON.parse(db.media[EX]);
    assert.equal(ex[3], 'offline words'); assert.equal(ex[555], 'theirs'); assert.equal(ex[777], '<p>Someone else’s note</p>');
    assert.deepEqual(db.notes[2].tags, ['later']);
  });

  await t.test('a file that can’t be read is never written over', async () => {
    const good = db.media[EX]; db.media[EX] = '{"broken'; const n = db.stored;
    await edit(page, 3);
    await page.click('.exf'); await page.keyboard.type('!!'); await save(page);
    await page.waitForFunction(() => !syncing); await page.waitForTimeout(300);
    assert.equal(db.media[EX], '{"broken'); assert.equal(db.stored, n);
    assert.equal(await page.evaluate(() => ExStore.count()), 1, 'it waits');
    db.media[EX] = good; await page.evaluate(() => sync(true)); await settle(page);
    assert.match(JSON.parse(db.media[EX])[3], /!!/);
  });

  await t.test('a new card takes its explanation along', async () => {
    await page.evaluate(() => openAdd(null));
    await page.waitForFunction(() => !$('#edSave').disabled);
    await page.click('#edFields .edf[data-name=Front] .fld.rich'); await page.keyboard.type('Newest');
    await page.click('#edFields .edf[data-name=Back] .fld.rich'); await page.keyboard.type('Yes');
    await page.click('.exf'); await page.keyboard.type('Because');
    await save(page); await settle(page);
    const n = db.notes.find((x) => x.q === 'Newest');
    assert.equal(JSON.parse(db.media[EX])[n.id], 'Because');
  });
  assert.deepEqual(errors, []);
});

test('explanations and tags on a phone-only deck, and in the demo', { skip: !chromium && 'Playwright is not installed' }, async (t) => {
  const { page, errors } = await open(t, 'phone');
  await edit(page, 1);
  await page.click('.exf'); await page.keyboard.type('on the phone');
  await page.fill('#edTags', 'mine'); await save(page); await settle(page);
  const got = await page.evaluate(async () => ({ ex: await loadMediaJson(EX_FILE), tags: (await Local.call('notesInfo', { notes: [1] }))[0].tags }));
  assert.deepEqual(got, { ex: { 1: 'on the phone' }, tags: ['code', 'code::loops', 'leech', 'mine'] });
  await page.reload();
  await page.waitForFunction(() => typeof backupUI === 'function' && !syncing && cur);
  assert.equal(await page.evaluate(() => deck.find((c) => c.note === 1).ex), 'on the phone');
  // HTML that could run never does, in the box or on the card
  await edit(page, 3);
  await page.click('#edHtml');
  await page.fill('#edEx textarea', '<b>hi</b><img src=x onerror="window.pwned=1">');
  await page.click('#edHtml');
  await page.waitForTimeout(200);
  assert.equal(await page.evaluate(() => window.pwned), undefined);
  await save(page);
  // demo: only on screen
  await page.evaluate(() => startDemo()); await page.waitForFunction(() => cfg.demo && cur);
  await page.evaluate(() => reveal()); await page.click('.card:not(.next) .edt'); await page.waitForFunction(() => !$('#edSave').disabled);
  await page.click('.exf'); await page.keyboard.type('demo words'); await save(page);
  assert.match(await page.evaluate(() => cur.ex), /demo words/);
  assert.equal(await page.evaluate(() => ExStore.count()), 0);
  assert.deepEqual(errors, []);
});

test('maths layout and code colours for a tag or topic', { skip: !chromium && 'Playwright is not installed' }, async (t) => {
  const { page, errors } = await open(t, 'anki');
  await edit(page, 1);
  assert.equal(await page.$$eval('.card:not(.next) [class^=hl-]', (l) => l.length), 0, 'plain by default');
  await page.click('#edTagList .etag:first-child .etn');
  await page.selectOption('#edTagFmt select', 'py');
  await page.click('#edClose');
  assert.deepEqual(await page.$$eval('.card:not(.next) .hl-k, .card:not(.next) .hl-f', (l) => l.map((x) => x.textContent)), ['for', 'in', 'print']);
  // Settings: the topic's maths off and on
  const fracs = () => page.evaluate(() => { const c = deck.find((x) => x.note === 2); return makeCard(c).querySelectorAll('.frac').length; });
  assert.equal(await fracs(), 1);
  await page.evaluate(() => { openSheet(); openGroup('gLook'); });
  await page.selectOption('#sFmtFor', 'tag:Topic::Sums');
  await page.click('#sFmt .seg button[data-v=off]');
  assert.equal(await fracs(), 0);
  assert.match(await page.textContent('#sFmtSet'), /Sums/);
  await page.reload(); await page.waitForFunction(() => typeof backupUI === 'function' && !syncing && cur);
  assert.equal(await fracs(), 0, 'kept');
  assert.deepEqual(await page.evaluate(() => ['Python 101', 'Java', 'JavaScript', 'C', 'C++', 'C#', 'Vitamin C', 'History', 'SQL', "Children's TV", 'Intro to Linux'].map(Fmt._.named)), ['py', 'java', 'js', 'c', 'c', 'java', null, null, 'sql', null, 'sh']);
  assert.deepEqual(errors, []);
});
