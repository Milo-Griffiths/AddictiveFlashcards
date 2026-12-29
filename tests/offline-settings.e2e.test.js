// Browser tests for changing settings with Anki out of reach. Run: node --test tests/*.test.js
// Two set-ups: the whole deck kept on the phone (the copy is written straight into the phone's storage), and
// the days ahead (Anki played by a deck in the browser). "Out of reach" is both kinds a phone meets: requests
// that fail at once (no signal) and requests that never answer (the computer is asleep). Needs Playwright.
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

// Two decks, Sci and Lang: 90 notes in topics C, Maths and Haskell; the first 30 due for review, 60 new.
const DATA = () => {
  const d = new Date(Date.now() - 4 * 3600e3), today = Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5);
  const notes = [], cards = [];
  for (let i = 0; i < 90; i++) {
    const id = 1000 + i, t = ['C', 'Maths', 'Haskell'][i % 3];
    notes.push({ id, guid: 'g' + id, mid: 1, amod: 1, tags: ['Topic::' + t, `Lecture::${t}::0${1 + (i % 4)}_L`], flds: [`${t} question ${i}`, `answer ${i}`] });
    const base = { id, nid: id, did: i % 2 ? 2 : 1, ord: 0, amod: 1, factor: 2500, q: `${t} question ${i}`, a: `${t} question ${i}<hr id=answer>answer ${i}` };
    cards.push(i < 30
      ? { ...base, type: 2, queue: 2, due: today - 1, ivl: 10, left: 0, reps: 3, lapses: 0, s: 12, d: 5, mem: { stability: 12, difficulty: 5 }, lr: Date.now() - 11 * 864e5, first: Date.now() - 20 * 864e5 }
      : { ...base, type: 0, queue: 0, due: i, ivl: 0, left: 0, reps: 0, lapses: 0, s: 0, d: 0, mem: null, lr: 0, first: 0 });
  }
  return { notes, cards };
};
const PRESET = (perDay) => ({ name: 'Default', maxTaken: 60, new: { delays: [1, 10], ints: [1, 4, 0], initialFactor: 2500, perDay, bury: false }, rev: { perDay: 500, ease4: 1.3, hardFactor: 1.2, ivlFct: 1, maxIvl: 36500, bury: false }, lapse: { delays: [10], mult: 0, minInt: 1, leechFails: 8, leechAction: 1 }, desiredRetention: 0.9, fsrsParams6: [] });

// what the phone holds after "Keep the whole deck on this phone" finished downloading
async function seedWhole(page, perDay = 100) {
  await page.evaluate(async ({ make, preset }) => {
    const { notes, cards } = (0, eval)('(' + make + ')')();
    const M = { id: 'Basic', name: 'Basic', type: 0, amod: 1, css: '', flds: ['Front', 'Back'], tmpls: [{ name: 'Card 1', ord: 0, qfmt: '{{Front}}', afmt: '{{FrontSide}}<hr id=answer>{{Back}}' }] };
    for (const n of notes) n.mid = 'Basic';
    await Mirror.store.write((s) => {
      for (const n of notes) s('notes').put(n);
      for (const c of cards) s('cards').put(c);
      s('meta').put({ Basic: M }, 'models');
      s('meta').put({ 1: { id: 1, name: 'Sci', preset, dr: null }, 2: { id: 2, name: 'Lang', preset, dr: null } }, 'decks');
      s('meta').put({ mode: 'new', fsrs: false, url: 'http://anki.test', scope: '', roll: 4, offset: 0, offsetDay: null, moving: null, syncedAt: Date.now() - 3600e3 }, 'mirror');
      s('meta').put([], 'ops');
    }, ['notes', 'cards', 'meta']);
    localStorage.setItem('fc.cfg', JSON.stringify({ ...cfg, source: 'anki', url: 'http://anki.test', mirror: true, newLimit: 5, revLimit: 300, mixNew: false, sound: false, v: 2 }));
  }, { make: String(DATA), preset: PRESET(perDay) });
}
const news = (page) => page.evaluate(() => deck.filter((c) => c.isNew).length);
const setNew = async (page, n, id = '#sNew') => {
  await page.evaluate(() => { openSheet(); openGroup('gDaily'); });
  await page.fill(id, String(n)); await page.dispatchEvent(id, 'change');
  await page.click('#sClose');
};

test('settings with Anki out of reach', { skip: !chromium && 'Playwright is not installed' }, async (t) => {
  const srv = await serve(), url = `http://localhost:${srv.address().port}/`;
  const browser = await chromium.launch();
  t.after(async () => { await browser.close(); srv.close(); });
  const fresh = async () => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
    const page = await ctx.newPage(), errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(url);
    await page.waitForFunction(() => typeof Mirror !== 'undefined' && typeof sync === 'function' && !$('#sheet').hidden);
    return { page, errors };
  };

  for (const how of ['no signal', 'computer asleep']) {
    await t.test(`whole deck on the phone, ${how}`, async () => {
      const { page, errors } = await fresh();
      await seedWhole(page);
      await page.route('http://anki.test/**', (r) => { if (how === 'no signal') r.abort(); });
      await page.reload();
      await page.waitForFunction(() => deck.length > 0 && !syncing, null, { timeout: 12000 });
      assert.equal(await news(page), 5);
      const within = (n, ms) => page.waitForFunction((n) => deck.filter((c) => c.isNew).length === n, n, { timeout: ms });
      await setNew(page, 12); await within(12, 3000);
      await setNew(page, 3); await within(3, 7000);   // (straight after: the last sync is still giving up)
      const reviews = () => page.evaluate(() => deck.filter((c) => !c.isNew).length);
      assert.equal(await reviews(), 30);
      await setNew(page, 7, '#sRev'); await page.waitForFunction(() => deck.filter((c) => !c.isNew).length <= 8, null, { timeout: 7000 });
      await setNew(page, 300, '#sRev'); await page.waitForFunction(() => deck.filter((c) => !c.isNew).length === 30, null, { timeout: 7000 });
      // one deck, then all of them again
      const pick = async (d) => { await page.evaluate(() => { openSheet(); openGroup('gCards'); }); await page.selectOption('#sDeck', d); await page.click('#sClose'); };
      await pick('Lang'); await page.waitForFunction(() => deck.filter((c) => c !== cur).every((c) => c.deck === 'Lang'), null, { timeout: 7000 });
      await pick(''); await page.waitForFunction(() => new Set(deck.map((c) => c.deck)).size === 2, null, { timeout: 7000 });
      // mixing, and a learn-by date
      const topics = () => page.evaluate(() => new Set(deck.filter((c) => c.isNew).map((c) => c.topic)).size);
      await page.evaluate(() => { cfg.learnBy = { Haskell: dayAfter(new Date().toLocaleDateString('en-CA'), 2) }; saveCfg(); return settingsApply(); });
      assert.equal(await page.evaluate(() => deck.filter((c) => c.isNew && c.topic === 'Haskell').length), 10, '20 unseen Haskell cards over 2 days');
      await page.evaluate(() => { cfg.learnBy = {}; saveCfg(); return settingsApply(); });
      assert.equal(await topics(), 3);
      // adding a card doesn't wait on a computer that isn't there
      const t0 = Date.now();
      await page.evaluate(() => openAdd(cur)); await page.waitForFunction(() => !$('#edSave').disabled, null, { timeout: 3000 });
      await page.evaluate(() => { for (const f of $('#edFields').children) f._ed.innerHTML = 'typed offline'; return saveAdd(); });
      assert.equal(await page.isHidden('#edit'), true); assert.ok(Date.now() - t0 < 3000, `added in ${Date.now() - t0} ms`);
      assert.equal(await page.evaluate(() => mirrorWaiting), 1);
      assert.equal(await page.evaluate(() => LS.get('refetchDue')), true, 'Anki is asked again when it answers');
      assert.deepEqual(errors, []);
      await page.context().close();
    });
  }

  await t.test("whole deck: Anki's own limit is explained", async () => {
    const { page } = await fresh();
    await seedWhole(page, 8);
    await page.route('http://anki.test/**', (r) => r.abort());
    await page.reload(); await page.waitForFunction(() => deck.length > 0 && !syncing);
    await page.evaluate(() => { openSheet(); openGroup('gDaily'); });
    assert.equal(await page.isHidden('#sNewMsg'), true);
    await page.fill('#sNew', '20');
    await page.waitForFunction(() => /allows 8 new cards today/.test($('#sNewMsg').textContent) && !$('#sNewMsg').hidden);
    await page.context().close();
  });

  for (const how of ['no signal', 'computer asleep']) {
    await t.test(`days ahead, ${how}`, async () => {
      const { page, errors } = await fresh();
      // Anki: the browser's own local deck behind a stand-in address
      await page.evaluate(async (make) => {
        const { notes, cards } = (0, eval)('(' + make + ')')();
        const M = { id: 1, name: 'Basic', type: 0, flds: ['Front', 'Back'], tmpls: [{ name: 'Card 1', qfmt: '{{Front}}', afmt: '{{FrontSide}}<hr id=answer>{{Back}}' }] };
        await Local.merge({ models: { 1: M }, decks: { 1: { id: 1, name: 'Sci', conf: null }, 2: { id: 2, name: 'Lang', conf: null } }, notes, cards, revlog: [], media: {} });
        Object.assign(cfg, { source: 'anki', url: 'http://anki.test', newLimit: 5, revLimit: 20, mixNew: false, sound: false }); saveCfg();
        // (a deck kept in the browser takes the app's own numbers as its limits; Anki's here are higher)
        const answerAs = async (action, params) => {
          if (action === 'multi') { const out = []; for (const a of params.actions) { try { out.push({ result: await answerAs(a.action, a.params || {}), error: null }); } catch (e) { out.push({ result: null, error: String(e.message || e) }); } } return out; }
          const r = await Local.call(action, params);
          if (action === 'getDeckStats') { const v = Object.values(r)[0]; return { 1: { ...v, new_count: 60, review_count: 30, learn_count: 0 } }; }
          return r;
        };
        const real = window.fetch; window.__up = true; window.__sent = [];
        window.fetch = async (u, o) => {
          if (!String(u).startsWith('http://anki.test')) return real(u, o);
          if (window.__up === 'no signal') throw new TypeError('Failed to fetch');
          if (window.__up !== true) return new Promise((_, no) => o.signal.addEventListener('abort', () => no(new Error('aborted'))));
          const b = JSON.parse(o.body);
          if (b.action === 'answerCards') window.__sent.push(...b.params.answers);
          try { const r = await answerAs(b.action, b.params); return { json: async () => ({ result: r, error: null }) }; }
          catch (e) { return { json: async () => ({ result: null, error: String(e.message || e) }) }; }
        };
        await sync(true, true); closeSheet();
      }, String(DATA));
      await page.waitForFunction(() => !syncing);
      const state = () => page.evaluate(() => ({ nw: deck.filter((c) => c.isNew).length, rev: deck.filter((c) => !c.isNew).length, ids: [...deck, ...ahead, ...bench].map((c) => c.id).sort() }));
      const s0 = await state();
      assert.deepEqual([s0.nw, s0.rev], [5, 20]);
      assert.equal(new Set(s0.ids).size, s0.ids.length);
      await page.evaluate((h) => { window.__up = h; }, how);
      const check = async (nw, rev, why) => {
        await page.waitForFunction(([a, b]) => deck.filter((c) => c.isNew).length === a && deck.filter((c) => !c.isNew).length === b, [nw, rev], { timeout: 3000 }).catch(() => {});
        const s = await state(); assert.deepEqual([s.nw, s.rev], [nw, rev], why); assert.deepEqual(s.ids, s0.ids, why + ': no card lost or doubled');
      };
      await setNew(page, 12); await check(12, 20, 'more new cards');
      assert.deepEqual(await page.evaluate(() => { const n = {}; for (const c of ahead) if (c.isNew) n[c.day] = (n[c.day] || 0) + 1; return Object.values(n).slice(0, 1); }), [12], 'and 12 tomorrow');
      await setNew(page, 28, '#sRev'); await check(12, 28, 'more reviews');
      await setNew(page, 10, '#sRev'); await check(12, 10, 'fewer reviews');
      await setNew(page, 0); await check(0, 10, 'no new cards');
      await setNew(page, 6); await check(6, 10, 'new cards again');
      // the deck, and back
      const pick = async (d) => { await page.evaluate(() => { openSheet(); openGroup('gCards'); }); await page.selectOption('#sDeck', d); await page.click('#sClose'); };
      await pick('Lang');
      assert.ok(await page.waitForFunction(() => deck.length && deck.every((c) => c.deck === 'Lang'), null, { timeout: 3000 }));
      await pick(''); await check(6, 10, 'both decks again');
      // decks as topics, and back to tags
      const from = async (v) => { await page.evaluate(() => { openSheet(); openGroup('gCards'); }); await page.selectOption('#sTopicsFrom', v); await page.click('#sClose'); };
      await from('decks'); await page.waitForFunction(() => deck.every((c) => c.topic === c.deck), null, { timeout: 3000 });
      await from('auto'); await page.waitForFunction(() => deck.every((c) => ['C', 'Maths', 'Haskell'].includes(c.topic)), null, { timeout: 3000 });
      // mixing
      const mix = async (on) => { await page.evaluate(() => { openSheet(); openGroup('gDaily'); }); await page.setChecked('#sMix', on); await page.click('#sClose'); };
      await mix(true); await check(6, 10, 'mixed');
      // two new cards studied: they count towards today's number, unsent or not
      const nid = await page.evaluate(() => { warm = { left: 0, at: Date.now() }; const l = []; for (let i = 0; i < 2; i++) { const c = deck.find((x) => x.isNew); deck.splice(deck.indexOf(c), 1); deck.unshift(c); cur = null; render(true); l.push(cur.id); answer(4, 'up', 0, 0); } return l; });
      await setNew(page, 9);
      await page.waitForFunction(() => deck.filter((c) => c.isNew).length === 7, null, { timeout: 3000 });
      // saved on the phone: still so after the app is closed and opened
      const kept = await page.evaluate(async () => { await persist(); return [(await IDB.get('deck')).filter((c) => c.isNew).length, (await IDB.get('bench')).length]; });
      assert.deepEqual(kept, [7, await page.evaluate(() => bench.length)]);
      // Anki answers again: the answers go, and the day is fetched with the new numbers without being asked to
      // (a changed setting waits for the sync under way, then starts its own up to 150 ms later: wait for that too)
      await page.waitForFunction(() => { if (syncing) window.__idle = 0; else window.__idle = window.__idle || performance.now(); return window.__idle && performance.now() - window.__idle > 500; }, null, { timeout: 60000 });
      await page.evaluate(() => { window.__up = true; retryAt = 0; return sync(false, true); });
      assert.deepEqual(await page.evaluate(() => window.__sent.map((a) => a.cardId)), nid);
      assert.equal(await page.evaluate(() => LS.get('refetchDue')), false);
      const end = await state();
      assert.equal(end.rev, 10);
      assert.equal(end.nw, 7, "Anki's pick agrees");
      assert.deepEqual(errors, []);
      await page.context().close();
    });
  }

  await t.test('reminder times changed with no connection reach the server later', async () => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
    const page = await ctx.newPage(); let up = false; const got = [];
    await page.route('https://*.workers.dev/**', (r) => { if (!up) return r.abort(); if (r.request().url().endsWith('/sub')) got.push(JSON.parse(r.request().postData()).at); return r.fulfill({ json: {}, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' } }); });
    await page.goto(url); await page.waitForFunction(() => typeof drawRemind === 'function' && !$('#sheet').hidden);
    // (a test browser has no push service and refuses notifications: only that part is made up)
    await page.evaluate(() => { Object.defineProperty(Notification, 'permission', { get: () => 'granted' }); window.subscribe = async () => { await server('/key'); return { toJSON: () => ({ endpoint: 'x' }) }; }; cfg.rOn = true; cfg.rServer = REMIND_SERVER; openSheet(); openGroup('gRemind'); });
    await page.selectOption('#rAt1', '8');
    await page.waitForFunction(() => /^Saved/.test($('#rMsg').textContent));
    assert.equal(await page.evaluate(() => LS.get('cfg').rAt1), 8);
    up = true; await page.evaluate(() => dispatchEvent(new Event('online')));
    await page.waitForFunction(() => !cfg.rDue, null, { timeout: 5000 });
    assert.deepEqual(got, [[8]]);
    await ctx.close();
  });
});
