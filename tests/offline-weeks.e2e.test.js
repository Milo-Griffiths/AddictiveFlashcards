// Browser tests for studying weeks away from Anki (Settings → Your cards → Study without Anki). Run: node --test tests/*.test.js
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
        ? { id, nid: id, did: 1, ord: 0, type: 2, queue: 2, due: today + i - 3, ivl: 10, left: 0, reps: 3, lapses: 0, s: 12, d: 5, lr: Date.now() - 5 * 864e5, first: Date.now() - 20 * 864e5 }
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
  await sync(true, true); if (!$('#sheet').hidden) closeSheet();
  return { deck: deck.length, ahead: ahead.map((c) => c.day), today: ankiDay() };
});
const days = (r) => r.ahead.map((d) => Math.round((new Date(d + 'T12:00') - new Date(r.today + 'T12:00')) / 864e5));

test('studying weeks away from Anki', { skip: !chromium && 'Playwright is not installed' }, async (t) => {
  const srv = await serve(), url = `http://localhost:${srv.address().port}/`;
  const browser = await chromium.launch();
  t.after(async () => { await browser.close(); srv.close(); });
  const fresh = async () => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
    const page = await ctx.newPage(), errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(url);
    await page.waitForFunction(() => typeof Local !== 'undefined' && typeof sync === 'function');
    await page.waitForFunction(() => !$('#sheet').hidden);
    return { page, errors };
  };

  await t.test('a sync downloads as far ahead as the setting says', async () => {
    const { page, errors } = await fresh();
    await setup(page);
    const week = days(await run(page));
    assert.ok(week.length > 0 && Math.max(...week) === 6, `1 week reaches day ${Math.max(...week)}`);
    await page.evaluate(() => { openSheet(); openGroup('gCards'); });
    assert.equal(await page.$eval('#sAhead', (e) => e.value), '7');
    await page.selectOption('#sAhead', '28');
    assert.equal(await page.evaluate(() => cfg.aheadDays), 28);
    await page.evaluate(() => closeSheet());
    await page.waitForFunction(() => ahead.some((c) => c.day > dayAfter(ankiDay(), 20)), null, { timeout: 15000 });
    const month = days(await run(page));
    assert.equal(Math.max(...month), 27);
    const reviews = month.length - week.length;
    assert.ok(reviews >= 20, `${reviews} more cards for weeks 2-4`);
    assert.deepEqual(errors, []);
  });

  await t.test('cards seen offline keep coming back within the window', async () => {
    const { page, errors } = await fresh();
    await setup(page);
    await page.evaluate(() => { cfg.aheadDays = 28; saveCfg(); });
    await run(page);
    const r = await page.evaluate(() => {
      online = false;
      warm = { left: 0, at: Date.now() };   // no warm-up: this test picks the card to answer
      const gaps = {
        firstGood: offlineGap({ next: ['10m', '2d', '5d', '9d'], phase: 'review', ivl: 3 }, 3),
        graduated: offlineGap({ next: null, phase: 'learn', ints: [1, 4] }, 3),
        graduatedEasy: offlineGap({ next: null, phase: 'new', ints: [2, 5] }, 4),
        relearned: offlineGap({ next: null, phase: 'relearn' }, 3),
        repeatGood: offlineGap({ repeat: true, next: null, phase: 'review', gap: 4 }, 3),
        repeatHard: offlineGap({ repeat: true, next: null, phase: 'review', gap: 4 }, 2),
        repeatEasy: offlineGap({ repeat: true, next: null, phase: 'review', gap: 4 }, 4),
      };
      // a repeat answered Good comes back again (it used to be the end of the line until the next sync)
      const c = { ...deck[0], repeat: true, isNew: false, learn: false, phase: 'review', next: null, gap: 3 };
      deck.unshift(c); cur = null; render(true);
      const q0 = queue.length, a0 = ahead.length;
      answer(3, 'up', 0, 0);
      const back = ahead.filter((x) => x.id === c.id);
      // a review card answered Again, relearned today, comes back tomorrow
      const d = deck.find((x) => !x.isNew && !x.repeat && x.phase === 'review'); deck.splice(deck.indexOf(d), 1); deck.unshift(d); cur = null; render(true);
      answer(1, 'left', 0, 0);
      const re = deck.find((x) => x.id === d.id && x.phase === 'relearn'); deck.splice(deck.indexOf(re), 1); re.notBefore = 0; deck.unshift(re); cur = null; render(true);
      answer(3, 'up', 0, 0);
      return { gaps, sent: queue.length - q0, back: back.map((x) => [x.day, x.gap, x.repeat]), tomorrow: dayAfter(ankiDay(), 1), relearnBack: ahead.filter((x) => x.id === d.id).map((x) => x.day), grew: ahead.length - a0 };
    });
    assert.deepEqual(r.gaps, { firstGood: 5, graduated: 1, graduatedEasy: 5, relearned: 1, repeatGood: 10, repeatHard: 5, repeatEasy: 14 });
    assert.equal(r.sent, 2, 'only the relearned card\'s answers were queued for Anki, not the repeat\'s');
    assert.equal(r.back.length, 1);
    assert.equal(r.back[0][1], 8); assert.equal(r.back[0][2], true);
    assert.deepEqual(r.relearnBack, [r.tomorrow]);
    assert.deepEqual(errors, []);
  });
});
