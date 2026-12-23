// Browser tests for features meeting each other (mirror cards, echoes, warm-ups, practice, reminders) and for
// answers and cards surviving a bad moment: a sync or a send half done, midnight, days offline.
// Run: node --test tests/*.test.js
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

test('features together', { skip: !chromium && 'Playwright is not installed' }, async (t) => {
  const srv = await serve(), url = `http://localhost:${srv.address().port}/`;
  const browser = await chromium.launch();
  t.after(async () => { await browser.close(); srv.close(); });
  const fresh = async (o = {}) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
    const page = await ctx.newPage(), errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    if (o.at) await page.clock.install({ time: new Date(o.at) });
    await page.goto(url);
    await page.waitForFunction(() => typeof Local !== 'undefined' && !$('#sheet').hidden);
    await setup(page, o);
    return { page, errors };
  };


  // puts a mirror of `id` in today's cards, as if it had just been graded
  const FLIP = (id, day) => { const c = { ...DEMO_CARD(id), flip: day || ankiDay(), next: null, notBefore: 0 }; deck.splice(2, 0, c); total++; return c; };
  const withFlip = (page) => page.evaluate((f) => {
    window.DEMO_CARD = (id) => ({ ...deck[0], id, note: id, q: 'mirrored', a: 'term', ivl: 30, lapses: 0, isNew: false, learn: false, phase: 'review' });
    window.addFlip = eval('(' + f + ')');
  }, FLIP.toString());

  await t.test('a card graded while a sync is asking about it does not come back', async () => {
    const { page, errors } = await fresh({ cards: 4, anki: 'up' });
    const r = await page.evaluate(async () => {
      const id = cur.id, got = { today: deck.filter((c) => c.id !== id), ahead: [], bench: [] };
      let go1; const real = window.anki, gate = new Promise((ok) => { go1 = ok; });
      window.anki = async (a, p, t) => { if (a === 'findCards') await gate; return real(a, p, t); };
      const p = takeDeck(got); go(3); go1(); await p; window.anki = real;
      return { back: deck.some((c) => c.id === id), sums: total === doneCount + deck.length, n: queue.length };
    });
    assert.deepEqual(r, { back: false, sums: true, n: 1 }); assert.deepEqual(errors, []);
  });

  await t.test('two sends at once: Anki gets each answer once, and one on its way cannot be undone', async () => {
    const { page } = await fresh({ cards: 4, anki: 'up' });
    const r = await page.evaluate(async () => {
      let open1; const gate = new Promise((ok) => { open1 = ok; }), real = window.anki;
      window.anki = async (a, p, t) => { if (a === 'answerCards') await gate; return real(a, p, t); };
      const id = go(3), one = flush(true), two = flush(true);
      await new Promise((ok) => setTimeout(ok, 50));
      undo(); const undone = cur.id === id;
      open1(); await one; await two; window.anki = real;
      return { id, undone, sent: __sent, left: queue.length };
    });
    assert.deepEqual(r.sent, [[r.id, 3]]); assert.equal(r.undone, false); assert.equal(r.left, 0);
  });

  await t.test('mirror cards stay out of practice, search, reminders and warm-ups', async () => {
    const { page, errors } = await fresh({ cards: 8, anki: 'down' }); await withFlip(page);
    const r = await page.evaluate(async () => {
      addFlip(2001);
      const left = snapshot().left, n = deck.length, warm = warmCards(deck).some((c) => c.flip);
      await startPractice([]);
      return { left: n - left, warm, practice: practice && deck.some((c) => c.flip), many: deck.length > 0 };
    });
    assert.deepEqual(r, { left: 1, warm: false, practice: false, many: true }); assert.deepEqual(errors, []);
  });

  await t.test("yesterday's mirror goes, and never blocks the real card when it comes round offline", async () => {
    const { page } = await fresh({ cards: 6, anki: 'down' }); await withFlip(page);
    const r = await page.evaluate(() => {
      const c = addFlip(2001, dayAfter(ankiDay(), -1));
      ahead.push({ ...c, q: 'real', flip: undefined, repeat: true, day: ankiDay() });
      releaseAhead(); const same = deck.filter((x) => x.id === 2001);
      return { n: same.length, q: same[0] && same[0].q, sums: total === doneCount + deck.length };
    });
    assert.deepEqual(r, { n: 1, q: 'real', sums: true });
  });

  await t.test('re-planning offline keeps the real card for its later day, and the mirror for today', async () => {
    const { page } = await fresh({ cards: 6, anki: 'down' }); await withFlip(page);
    const r = await page.evaluate(async () => {
      const c = addFlip(2001);
      ahead.push({ ...c, q: 'real', flip: undefined, day: dayAfter(ankiDay(), 5) });
      await planHere();
      return { ahead: ahead.filter((x) => x.id === 2001).length, flips: deck.filter((x) => x.flip).length, bench: bench.some((x) => x.flip) };
    });
    assert.deepEqual(r, { ahead: 1, flips: 1, bench: false });
  });

  await t.test('undoing a card graded twice puts it back once', async () => {
    const { page } = await fresh({ cards: 6 });
    const r = await page.evaluate(() => {
      const id = go(1); pin = deck.find((c) => c.id === id); render(true); go(3);
      undo(); undo();
      return { n: deck.filter((c) => c.id === id).length, on: cur.id === id, sums: total === doneCount + deck.length, q: queue.length };
    });
    assert.deepEqual(r, { n: 1, on: true, sums: true, q: 0 });
  });

  await t.test('practice gives back the card you left, and suspending keeps the count right', async () => {
    const { page } = await fresh({ cards: 8 });
    const r = await page.evaluate(() => {
      go(3); const id = deck[deck.length - 1].id; pin = deck[deck.length - 1]; render(true);
      const at = cur.id === id; beginPractice([{ ...deck[0] }], { topics: [], mode: 'random' }); endPractice();
      const back = cur.id === id; suspendCard();
      return { at, back, sums: total === doneCount + deck.length };
    });
    assert.deepEqual(r, { at: true, back: true, sums: true });
  });

  await t.test("Coming up, offline since two days ago, starts from today", async () => {
    const { page } = await fresh({ cards: 6 });
    const bars = await page.evaluate(() => {
      S = { ...demoStats(), at: Date.now() - 2 * 864e5, forecast: [5, 1, 2, 30, ...Array(26).fill(4)] };
      const el = document.createElement('div'); el.innerHTML = secForecast(null); return [...el.querySelectorAll('.fc em')].slice(0, 3).map((x) => x.textContent);
    });
    assert.deepEqual(bars, ['8', '30', '4']);
  });

  await t.test("studying past midnight is still the same day; 4 am starts a new one", async () => {
    const { page } = await fresh({ cards: 8, anki: 'down', at: '2026-12-22T23:50:00' });
    const day = await page.evaluate(() => { go(3); go(3); return stats.day; });
    await page.clock.setSystemTime(new Date('2026-12-23T00:30:00'));
    const late = await page.evaluate(async () => { await sync(true, true); go(3); await persist(); return [stats.day, stats.reviewed]; });
    assert.equal(day, '2026-12-22'); assert.deepEqual(late, ['2026-12-22', 3]);
    await page.clock.setSystemTime(new Date('2026-12-23T04:30:00'));
    const next = await page.evaluate(() => { go(3); return [stats.day, stats.reviewed, doneCount, total === doneCount + deck.length]; });
    assert.deepEqual(next, ['2026-12-23', 1, 1, true]);
  });
});
