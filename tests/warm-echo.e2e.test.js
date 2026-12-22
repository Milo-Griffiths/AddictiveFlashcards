// Browser tests for the warm-up (a session opens with well-known cards) and echo cards (a missed card Anki won't
// bring back this session is shown once more at the end). Run: node --test tests/*.test.js
// Anki is a deck kept in the browser (local.js), studied directly or behind a stand-in AnkiConnect address.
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

// Due today, in this order: 4 hard cards (1001-1004), 4 well-known (1005-1008, the last one best known), and 4 new.
// `relearn`: the deck's relearning steps in minutes. `anki`: 'up' or 'down' puts it behind an AnkiConnect address.
async function setup(page, { relearn = [10], anki = null, cards: only = 12 } = {}) {
  await page.evaluate(async ({ relearn, anki, only }) => {
    cfg.source = anki ? 'anki' : 'phone'; cfg.url = anki ? 'http://anki.test' : ''; cfg.newLimit = 5; cfg.autoEx = 'off'; saveCfg();
    const M = { id: 1, name: 'Basic', type: 0, flds: ['Front', 'Back'], tmpls: [{ name: 'Card 1', qfmt: '{{Front}}', afmt: '{{FrontSide}}<hr id=answer>{{Back}}' }] };
    const d = new Date(Date.now() - 4 * 3600e3), today = Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5);
    const notes = [], cards = [];
    for (let i = 0; i < only; i++) {
      const id = 1001 + i, known = i >= 4 && i < 8;
      notes.push({ id, guid: 'g' + id, mid: 1, tags: ['Topic::' + (i % 2 ? 'C' : 'Maths')], flds: ['question ' + id, 'answer'] });
      cards.push(i < 8
        ? { id, nid: id, did: 1, ord: 0, type: 2, queue: 2, due: today - 8 + i, ivl: known ? 26 + i : 4, left: 0, reps: 9, lapses: known ? 0 : 3, s: known ? 30 : 4, d: 5, lr: Date.now() - 5 * 864e5, first: Date.now() - 90 * 864e5 }
        : { id, nid: id, did: 1, ord: 0, type: 0, queue: 0, due: i, ivl: 0, left: 0, reps: 0, lapses: 0, s: 0, d: 0, lr: 0, first: 0 });
    }
    await Local.merge({ models: { 1: M }, decks: { 1: { id: 1, name: 'Test', conf: null } }, notes, cards, revlog: [], media: {} });
    const local = Local.call;
    window.__sent = []; window.__up = anki !== 'down';
    const call = async (action, params) => {
      if (action === 'answerCards') __sent.push(...params.answers.map((a) => [a.cardId, a.ease]));
      if (action === 'multi') return Promise.all(params.actions.map(async (a) => { try { return { result: await call(a.action, a.params || {}), error: null }; } catch (e) { return { result: null, error: String(e.message || e) }; } }));
      const r = await local(action, params);
      // with no relearning steps, Anki's Again button says a day
      if (action === 'cardsInfo' && !relearn.length) r.forEach((c) => { if (c.type === 2) c.nextReviews = ['1d', ...c.nextReviews.slice(1)]; });
      if (action === 'getDeckConfig') return { ...r, lapse: { ...r.lapse, delays: relearn } };
      return r;
    };
    Local.call = call;
    const realFetch = window.fetch;
    window.fetch = async (u, o) => {
      if (!String(u).startsWith('http://anki.test')) return realFetch(u, o);
      if (!window.__up) throw new TypeError('Failed to fetch');
      const b = JSON.parse(o.body);
      try { return { json: async () => ({ result: null, error: null, ...(await call(b.action, b.params).then((result) => ({ result }))) }) }; } catch (e) { return { json: async () => ({ result: null, error: String(e.message || e) }) }; }
    };
    const up = window.__up; window.__up = true;
    await sync(true, true); if (!$('#sheet').hidden) closeSheet();
    window.__up = up; if (!up) online = false;
    window.go = (ease) => { const c = cur; curEl.classList.add('revealed'); answer(ease, { 1: 'left', 2: 'down', 3: 'up', 4: 'right' }[ease]); return c.id; };
    window.tag = () => curEl.querySelector('.tag').textContent;
  }, { relearn, anki, only });
}

test('warm-up and echo cards', { skip: !chromium && 'Playwright is not installed' }, async (t) => {
  const srv = await serve(), url = `http://localhost:${srv.address().port}/`;
  const browser = await chromium.launch();
  t.after(async () => { await browser.close(); srv.close(); });
  const fresh = async (o) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
    const page = await ctx.newPage(), errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(url);
    await page.waitForFunction(() => typeof Local !== 'undefined' && !$('#sheet').hidden);
    await setup(page, o);
    return { page, errors };
  };

  await t.test('a session opens with three well-known cards, then the usual order; same cards, same number', async () => {
    const { page, errors } = await fresh();
    const r = await page.evaluate(() => {
      const plan = deck.map((c) => c.id), before = total, seen = [], peeked = [], tags = [];
      while (cur) { tags.push(tag()); const nx = nextEl && nextEl.querySelector('.q').textContent; seen.push(go(4)); if (cur) peeked.push(nx === curEl.querySelector('.q').textContent); }
      return { plan, before, after: total, seen, tags, peeked, reviewed: stats.reviewed };
    });
    assert.deepEqual(r.seen.slice(0, 3), [1008, 1007, 1006]);
    assert.deepEqual(r.seen.slice(3), r.plan.filter((id) => ![1008, 1007, 1006].includes(id)));
    assert.deepEqual(r.tags.map((x) => /^Warm-up · /.test(x)), r.seen.map((_, i) => i < 3));
    assert.ok(r.peeked.every(Boolean), 'the card peeking out behind is the one that comes next');
    assert.equal(r.after, r.before); assert.equal(r.reviewed, r.plan.length);
    assert.deepEqual(errors, []);
  });

  await t.test('Undo and a sync part way through keep the card on screen and the count of warm-ups', async () => {
    const { page } = await fresh();
    const r = await page.evaluate(async () => {
      const a = go(3); undo(); const back = cur.id, left = warmLeft();
      go(3); const b = cur.id; await sync(true, true); const same = cur.id;
      return { a, back, left, b, same, then: [go(3), go(3), tag()] };
    });
    assert.equal(r.back, r.a); assert.equal(r.left, 3); assert.equal(r.same, r.b);
    assert.deepEqual(r.then.slice(0, 2), [1007, 1006]); assert.doesNotMatch(r.then[2], /Warm-up/);
  });

  await t.test('coming back: soon keeps the card, after an hour warms up again, a flipped card always stays', async () => {
    const { page } = await fresh();
    const r = await page.evaluate(() => {
      go(3); go(3); go(3);
      const at = cur.id, out = {};
      startSession(); out.soon = cur.id === at;
      warm.at -= 2 * 3600e3;
      curEl.classList.add('revealed'); startSession(); out.flipped = cur.id === at; curEl.classList.remove('revealed');
      startSession(); out.later = cur.id; out.tag = tag(); go(3); out.next = cur.id === at;
      return out;
    });
    assert.deepEqual([r.soon, r.flipped, r.later, r.next], [true, true, 1005, true]); assert.match(r.tag, /Warm-up/);
  });

  await t.test("relearning that brings the card back this session is enough: no echo on top", async () => {
    const { page } = await fresh({ cards: 3 });
    const r = await page.evaluate(() => { const ids = [go(1)]; while (cur) { ids.push(go(3)); if (ids.length > 20) break; } return { ids, owed: echoIds() }; });
    assert.deepEqual(r.ids.slice().sort(), [1001, 1001, 1002, 1003]); assert.deepEqual(r.owed, []);
  });

  for (const anki of ['up', 'down']) await t.test(`no relearning steps, Anki ${anki}: one echo at the end, which Anki never hears about`, async () => {
    const { page, errors } = await fresh({ cards: 4, relearn: [], anki });
    const r = await page.evaluate(async () => {
      const first = go(1), mid = [go(3), go(3), go(3)];
      const out = { first, mid, echo: cur && cur.id, tag: tag(), pill: $('#status .n').textContent, done: [doneCount, total], n: stats.reviewed, q: queue.length };
      const ahead0 = JSON.stringify(ahead.map((c) => [c.id, c.day]));
      go(1); out.again = cur && cur.id; undo(); out.undone = cur && cur.id && cur.echo; go(3);
      out.end = [!cur, $('#done').hidden, echoIds().length, stats.reviewed, queue.length, ahead0 === JSON.stringify(ahead.map((c) => [c.id, c.day]))];
      window.__up = true; await sync(false, true); out.sent = __sent; return out;
    });
    assert.equal(r.echo, r.first); assert.match(r.tag, /^Echo · /); assert.equal(r.pill, '1 left');
    assert.deepEqual(r.done, [4, 4]); assert.equal(r.n, 4); assert.equal(r.q, 4);
    assert.equal(r.again, r.first); assert.equal(r.undone, true);
    assert.deepEqual(r.end, [true, false, 0, 4, 4, true]);
    assert.deepEqual(r.sent, [[r.first, 1], ...r.mid.map((id) => [id, 3])]);
    assert.deepEqual(errors, []);
  });

  await t.test('relearning steps longer than the session: the echo ends it, and the real card still comes back', async () => {
    const { page } = await fresh({ cards: 3, relearn: [60], anki: 'down' });
    const r = await page.evaluate(async () => {
      const first = go(1); go(3); go(3);
      const e = [cur.id, cur.echo]; await sync(true, true); const kept = [cur.id, cur.echo]; go(3);
      return { first, e, kept, cur: !!cur, waiting: deck.map((c) => [c.id, c.phase]), text: $('#doneStats').textContent };
    });
    assert.deepEqual(r.e, [r.first, true]); assert.deepEqual(r.kept, r.e); assert.equal(r.cur, false);
    assert.deepEqual(r.waiting, [[r.first, 'relearn']]); assert.match(r.text, /1 in learning/);
  });

  await t.test('an echo survives closing the app, and can be suspended and brought back', async () => {
    const { page } = await fresh({ cards: 3, relearn: [], anki: 'down' });
    const id = await page.evaluate(async () => { const f = go(1); go(3); go(3); await persist(); return f; });
    await page.reload();
    await page.waitForFunction(() => cur && cur.echo);
    const r = await page.evaluate(() => {
      const a = cur.id, d = deck.length; suspendCard(); const gone = !cur; undo();
      return { a, gone, back: cur.id, echo: cur.echo, deck: deck.length === d };
    });
    assert.deepEqual(r, { a: id, gone: true, back: id, echo: true, deck: true });
  });
});
