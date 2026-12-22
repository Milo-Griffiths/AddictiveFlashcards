// Mirror cards: which cards turn round, and that a mirrored showing never touches the schedule. Run: node --test tests/*.test.js
// The browser part uses a deck on the phone (local.js), so it needs no Anki; skipped if Playwright isn't installed.
const vm = require('node:vm');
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

const Reverse = vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'reverse.js'), 'utf8') + ';Reverse');
const turn = (q, a) => { const r = Reverse.of({ q, a }); return r && [r.q, r.a]; };

test('definition cards turn round', () => {
  assert.deepEqual(turn('In Haskell, what is a functor?', 'A type that can be mapped over.'), ["In Haskell, what's the term for this?<br><br>A type that can be mapped over.", '<b>Functor</b>']);
  assert.deepEqual(turn('What is a functor in Haskell?', 'A functor is a type that can be mapped over.'), ["In Haskell, what's the term for this?<br><br>A _____ is a type that can be mapped over.", '<b>Functor</b>']);
  assert.deepEqual(turn('What does HTTP stand for?', 'HyperText Transfer Protocol'), ["What's the abbreviation for this?<br><br>HyperText Transfer Protocol", '<b>HTTP</b>']);
  assert.deepEqual(turn('In <code>grep</code>, what does the <code>-i</code> flag do?', 'Makes the search case-insensitive.'), ['In <code>grep</code>, which flag does this?<br><br>Makes the search case-insensitive.', '<b><code>-i</code></b>']);
  assert.equal(turn('What is the Law of Distributivity?', 'A ∧ (B ∨ C) ≡ (A ∧ B) ∨ (A ∧ C)')[0].slice(0, 18), 'Which law is this?');
  // a diagram's labels could name the term, so it waits for the reveal
  const [q, a] = turn('In C, what is a <b>dangling pointer</b>?', 'A pointer to memory that has been freed.<br><img src="fc_1.svg">');
  assert.ok(!q.includes('<img')); assert.ok(a.includes('<img src="fc_1.svg">'));
});
test('cards that would not work the other way round are left alone', () => {
  for (const [q, a] of [
    ['What is a hash table?', 'A table that stores keys at positions chosen by a hash function.'],   // gives the name away
    ['What is phagocytosis?', 'A white blood cell (phagocyte) engulfs a pathogen and breaks it down.'],
    ['What is the difference between a stack and a queue?', 'A stack is last in, first out; a queue is first in, first out.'],
    ['What is the time complexity of binary search?', 'O(log n), as each step halves what is left.'],
    ['What is the result of composing two injective functions?', 'Another injective function, whatever they are.'],
    ['In C, what is the default value of a global variable?', 'It is always zero before the program starts.'],
    ['What is total war, and how did it reach Britain?', 'War that involves the whole population, not just soldiers.'],
    ['Define <code>map</code> recursively.', '<code>map f (x:xs) = f x : map f xs</code>'],
    ['In Haskell, what does <code>map (+1) [1,2]</code> do?', 'Adds one to every element of the list.'],
    ['What are the four JOIN types?', 'Inner, left, right and full outer joins.'],
    ['Capital of Japan?', 'Tokyo'],
    ['What is a tree?', '<ul><li>One root node</li><li>No cycles anywhere</li></ul>'],
  ]) assert.equal(turn(q, a), null, q);
});

// one well-known definition first, then plain cards; reviews are all due
async function setup(page) {
  await page.evaluate(async () => {
    Math.random = () => 0.1;   // every card that could be mirrored is
    cfg.source = 'phone'; cfg.newLimit = 0; cfg.sound = false; saveCfg();
    const M = { id: 1, name: 'Basic', type: 0, flds: ['Front', 'Back'], tmpls: [{ name: 'Card 1', qfmt: '{{Front}}', afmt: '{{FrontSide}}<hr id=answer>{{Back}}' }] };
    const D = { 1: { id: 1, name: 'Deck', conf: null } }, notes = [], cards = [];
    for (let i = 0; i < 16; i++) { const id = 1001 + i;
      notes.push({ id, guid: 'g' + id, mid: 1, tags: [], flds: i ? [`Question ${i}`, `Answer ${i}`] : ['In Haskell, what is currying?', 'Turning a function of several arguments into a chain of one-argument functions.'] });
      cards.push({ id, nid: id, did: 1, ord: 0, type: 2, queue: 2, due: 0, ivl: 30, left: 0, reps: 5, lapses: 0, s: 30, d: 5, lr: Date.now() - 31 * 864e5, first: 0 }); }
    await Local.merge({ models: { 1: M }, decks: D, notes, cards, revlog: [], media: {} });
    await sync(true, true); if (!$('#sheet').hidden) closeSheet();
    deck.sort((a, b) => a.id - b.id); cur = null; render(true);
  });
}
const grade = (page, ease) => page.evaluate((ease) => { reveal(); answer(ease, { 1: 'left', 2: 'down', 3: 'up', 4: 'right' }[ease]); }, ease);
const state = (page) => page.evaluate(() => ({ left: deck.length, total, doneCount, queue: queue.length, ahead: ahead.length, reviewed: stats.reviewed, today: (appTime[ankiDay()] || [0, 0])[1], mistakes: todaysMistakes().length, combo }));

test('mirror cards in a session', { skip: !chromium && 'Playwright is not installed' }, async (t) => {
  const srv = await serve(), url = `http://localhost:${srv.address().port}/`;
  const browser = await chromium.launch();
  t.after(async () => { await browser.close(); srv.close(); });
  const fresh = async () => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
    const page = await ctx.newPage(), errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(url);
    await page.waitForFunction(() => typeof Local !== 'undefined' && typeof sync === 'function' && !$('#sheet').hidden);
    await setup(page);
    return { page, errors };
  };
  const toMirror = async (page) => { let n = 0; while (!(await page.evaluate(() => !!cur.flip))) { await grade(page, 3); n++; } return n; };

  await t.test('it comes back later, asks for the term, and its grade changes nothing but the count of cards left', async () => {
    const { page, errors } = await fresh();
    assert.equal(await page.evaluate(() => cur.id), 1001);
    await grade(page, 3);
    assert.equal(await page.evaluate(() => deck.filter((c) => c.flip).length), 1);
    assert.ok(await toMirror(page) >= 8);
    assert.match(await page.textContent('.card:not(.next) .q'), /In Haskell, what's the term for this\?Turning a function/);
    assert.match(await page.textContent('.card:not(.next) .tag'), /mirror/);
    const before = await state(page);
    await grade(page, 1);
    const after = await state(page);
    assert.deepEqual(after, { ...before, left: before.left - 1, doneCount: before.doneCount + 1 });
    // undo brings it back, still a mirror
    await page.evaluate(() => undo());
    assert.deepEqual(await state(page), before);
    assert.equal(await page.evaluate(() => !!cur.flip), true);
    assert.equal(await page.textContent('.card:not(.next) .a'), 'Currying');
    assert.deepEqual(errors, []);
  });

  await t.test('undoing the real answer takes its mirror away; Again never makes one', async () => {
    const { page, errors } = await fresh();
    const before = await state(page);
    await grade(page, 3);
    await page.evaluate(() => undo());
    assert.deepEqual(await state(page), before);
    assert.deepEqual(await page.evaluate(() => LS.get('flips', {})), {});
    await grade(page, 1);
    assert.equal(await page.evaluate(() => deck.some((c) => c.flip)), false);
    assert.deepEqual(errors, []);
  });

  await t.test('a sync keeps it (on screen or waiting), an edit rebuilds it, and Settings takes it away', async () => {
    const { page, errors } = await fresh();
    await grade(page, 3);
    await page.evaluate(() => sync(true, true));
    assert.equal(await page.evaluate(() => deck.filter((c) => c.flip).length), 1);
    await page.evaluate(() => { const i = deck.findIndex((c) => c.flip); warm = { left: 0, at: Date.now() }; deck.unshift(...deck.splice(i, 1)); cur = null; render(true); reveal(); });
    await page.evaluate(() => sync(true, true));
    assert.equal(await page.evaluate(() => !!cur.flip && deck[0] === cur && deck.filter((c) => c.flip).length === 1), true);
    await page.evaluate(() => edApply(new Map([[1001, { id: 1001, q: 'In Haskell, what is currying?', a: 'One argument at a time, each call returning a function.' }]])));
    assert.match(await page.textContent('.card:not(.next) .q'), /One argument at a time/);
    await page.evaluate(() => { openSheet(); openGroup('gDaily'); });
    await page.locator('#sFlip').uncheck();
    assert.equal(await page.evaluate(() => deck.some((c) => c.flip) || !!cur.flip), false);
    assert.equal(await page.evaluate(() => total === doneCount + deck.length), true);
    assert.deepEqual(errors, []);
  });

  await t.test('no more than five a day, and not the same card again for three weeks', async () => {
    const { page } = await fresh();
    const made = await page.evaluate(() => {
      const c = deck[0], day = ankiDay(), go = (log) => { LS.set('flips', log); const r = Reverse.after(c, 3); if (r) Reverse.undo(c.id); return !!r; };
      return [go({}), go({ 1: day, 2: day, 3: day, 4: day, 5: day }), go({ 1001: dayAfter(day, -20) }), go({ 1001: dayAfter(day, -21) })];
    });
    assert.deepEqual(made, [true, false, false, true]);
  });
});
