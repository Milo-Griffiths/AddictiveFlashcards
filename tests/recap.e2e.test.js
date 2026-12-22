// Browser tests for the term in review (recap.js). Run: node --test tests/*.test.js
// Needs Playwright with a Chromium; skipped if it isn't installed. The cards and their history are in the phone's own store.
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
const THEMES = ['classic', 'paper', 'print', 'terminal', 'graphite', 'chalk', 'blueprint', 'riso', 'letterpress', 'status', 'lcd', 'cork'];

/* History: 40 days in a row from 1 October 2026, then a gap, then 5 days in December.
   Maths L1 is right half the time throughout. C L1 is right half the time at first and always later. Before 1 September and
   after 20 December there are answers that must not count, and so are first steps (type 0) in the recall figures. */
async function setup(page) {
  await page.evaluate(async () => {
    cfg.source = 'phone'; cfg.newLimit = 0; saveCfg();
    const M = { id: 1, name: 'Basic', type: 0, flds: ['Front', 'Back'], tmpls: [{ name: 'Card 1', qfmt: '{{Front}}', afmt: '{{FrontSide}}<hr id=answer>{{Back}}' }] };
    const at = (day, i) => new Date(`${day}T12:00:00`).getTime() + i * 60000, notes = [], cards = [], revlog = [];
    const lecs = [['Maths', '01_Introduction_to_Propositional_and_Predicate_Logic'], ['C', '01_Pointers'], ['Haskell', '02_Types']];
    lecs.forEach(([t, l], i) => { const id = 1001 + i;
      notes.push({ id, guid: 'g' + id, mid: 1, tags: ['Topic::' + t, `Lecture::${t}::${l}`], flds: ['q' + id, 'a'] });
      cards.push({ id, nid: id, did: 1, ord: 0, type: 2, queue: 2, due: 99999, ivl: 10, left: 0, reps: 3, lapses: 0, s: 12, d: 5, lr: Date.now(), first: at('2026-10-01', 0) }); });
    const log = (day, i, cid, ease, type = 1) => revlog.push({ id: at(day, i) + cid, cid, usn: 0, ease, ivl: 1, lastIvl: 1, factor: 0, time: 6000, type });
    const day = (n) => new Date(Date.UTC(2026, 9, 1 + n)).toISOString().slice(0, 10);
    for (let n = 0; n < 40; n++) { log(day(n), 0, 1001, n % 2 ? 3 : 1); log(day(n), 1, 1002, n < 20 && n % 2 ? 1 : 3); }
    for (let n = 0; n < 12; n++) log(day(n), 2, 1003, 1, 0);          // only first steps: no recall figure for Haskell
    for (let n = 70; n < 75; n++) log(day(n), 0, 1003, 3, 0);
    log('2026-08-20', 0, 1001, 1); log('2026-12-21', 0, 1001, 1);     // outside the term
    await Local.merge({ models: { 1: M }, decks: { 1: { id: 1, name: 'Test', conf: null } }, notes, cards, revlog, media: {} });
    await sync(true, true); if (!$('#sheet').hidden) closeSheet();
  });
}
const text = (page, i) => page.evaluate((i) => document.querySelectorAll('#recap .body')[i].textContent.replace(/\s+/g, ' ').trim(), i);

test('term in review', { skip: !chromium && 'Playwright is not installed' }, async (t) => {
  const srv = await serve(), url = `http://localhost:${srv.address().port}/`;
  const browser = await chromium.launch();
  t.after(async () => { await browser.close(); srv.close(); srv.closeAllConnections(); });
  const fresh = async (now = '2026-12-22T15:00:00', opts = {}) => {
    const ctx = await browser.newContext({ viewport: { width: 320, height: 568 }, reducedMotion: 'reduce', serviceWorkers: 'block', hasTouch: true, ...opts });
    const page = await ctx.newPage(), errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.clock.setFixedTime(new Date(now));
    await page.goto(url);
    await page.waitForFunction(() => typeof Recap !== 'undefined' && typeof sync === 'function');
    return { ctx, page, errors };
  };

  await t.test('offered once on "All caught up" after a term ends, with the right numbers', async () => {
    const { page, errors } = await fresh(); await setup(page);
    await page.waitForSelector('#doneRecap:not([hidden])');
    assert.equal(await page.textContent('#doneRecap'), 'Autumn term in review');
    await page.waitForFunction(() => (LS.get('statsData', null) || {}).terms);     // saved by the sync itself, Stats never opened
    await page.click('#doneRecap');
    assert.equal(await page.textContent('#rcTitle'), 'Autumn term 2026');
    assert.match(await text(page, 0), /97 ?reviews.*You studied on 45 of 81 days/);
    assert.match(await text(page, 1), /40 ?days in a row.*1 October to 9 November/);
    assert.match(await text(page, 2), /Introduction to Propositional and Predicate Logic ?Maths · Lecture 1.*50%.*20 missed out of 40 reviews.*Pointers ?75%/);
    assert.match(await text(page, 3), /Most improved topic.*C ?Up 50 points.*50%.*100%/);
    assert.match(await text(page, 4), /97.*40 days.*Predicate Logic.*50% to 100%/);
    await page.click('#rcClose');
    assert.ok(await page.isHidden('#recap')); assert.ok(await page.isHidden('#doneRecap'));
    assert.deepEqual(errors, []);
  });

  await t.test('Next, swiping and the arrow keys move through it, and keys never reach the card underneath', async () => {
    const { ctx, page } = await fresh(); await setup(page);
    await page.evaluate(() => Recap.open('2026-autumn'));
    const at = () => page.evaluate(() => [...document.querySelectorAll('#rcDots i')].findIndex((x) => x.classList.contains('on')));
    const is = (n) => page.waitForFunction((n) => [...document.querySelectorAll('#rcDots i')].findIndex((x) => x.classList.contains('on')) === n, n);
    await page.click('#rcNext'); await is(1);
    const cdp = await ctx.newCDPSession(page);
    const touch = (type, x) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: x ? [{ x, y: 300 }] : [] });
    await touch('touchStart', 270); for (let x = 250; x > 60; x -= 18) { await touch('touchMove', x); await page.waitForTimeout(16); } await touch('touchEnd'); await is(2);
    await page.keyboard.press('ArrowLeft'); await is(1);
    for (const n of [2, 3, 4]) { await page.keyboard.press('ArrowRight'); await is(n); }
    await page.keyboard.press('ArrowRight'); assert.equal(await at(), 4);
    assert.equal(await page.evaluate(() => $('#rcNext').firstChild.textContent), 'Done');
    await page.click('#rcNext'); assert.ok(await page.isHidden('#recap'));
    await page.evaluate(() => Recap.open('2026-autumn')); await page.keyboard.press('Escape'); assert.ok(await page.isHidden('#recap'));
  });

  await t.test('Stats opens any term, and the one under way is "so far"', async () => {
    const { page } = await fresh('2026-11-05T15:00:00'); await setup(page);
    assert.ok(await page.isHidden('#doneRecap'));                                  // mid-term: not offered
    await page.evaluate(() => openStats()); await page.click('#stTab-history');
    await page.click('[data-recap="2026-autumn"]');
    assert.equal(await page.textContent('#rcTitle'), 'Autumn term 2026 so far');
    assert.match(await text(page, 1), /36 ?days in a row.*still going/);
    await page.click('#rcClose'); assert.ok(await page.isVisible('#stats'));
  });

  await t.test('terms: the days between belong to neither', async () => {
    const { page } = await fresh();
    const r = await page.evaluate(() => ['2026-08-31', '2026-09-01', '2026-12-20', '2026-12-21', '2027-01-01', '2027-03-21', '2027-03-22', '2027-05-30', '2027-05-31', '2028-04-02'].map((d) => (Recap.termOf(d) || {}).id || ''));
    assert.deepEqual(r, ['', '2026-autumn', '2026-autumn', '', '2027-spring', '2027-spring', '2027-summer', '2027-summer', '', '2028-spring']);
  });

  await t.test('works fully offline, after a reload, and with a computer that never answers', async () => {
    const { ctx, page, errors } = await fresh('2026-12-22T15:00:00', { serviceWorkers: 'allow' }); await setup(page);
    await page.waitForFunction(() => (LS.get('statsData', null) || {}).terms);
    // the same saved numbers, but the cards come from Anki on a computer that hangs
    await page.evaluate(() => { const s = localStorage.getItem('fc.phone.statsData'); localStorage.setItem('fc.statsData', s); cfg.source = 'anki'; cfg.url = 'http://10.255.255.1:8765'; saveCfg(); return navigator.serviceWorker.ready; });
    await page.reload(); await page.waitForTimeout(500);
    await ctx.setOffline(true); await page.reload();
    await page.waitForFunction(() => typeof Recap !== 'undefined');
    await page.evaluate(() => { window.anki = () => new Promise(() => {}); if (!$('#sheet').hidden) closeSheet(); Recap.open(); });
    assert.match(await text(page, 0), /97 ?reviews/); assert.match(await text(page, 2), /Predicate Logic/); assert.match(await text(page, 3), /Up 50 points/);
    assert.deepEqual(errors, []);
  });

  await t.test('with no history saved yet it still opens on the phone’s own counts, and fills in when Anki answers', async () => {
    const { page, errors } = await fresh(); await setup(page);
    const hold = await page.evaluate(async () => {
      while (stLoading) await new Promise((r) => setTimeout(r, 20));
      localStorage.removeItem('fc.phone.statsData'); S = null;
      appTime = { '2026-12-01': [60000, 30], '2026-12-02': [60000, 40] };
      const real = gatherStats; window.__go = null;
      window.gatherStats = async () => { await new Promise((r) => { window.__go = r; }); return real(); };
      Recap.open('2026-autumn'); return !!window.__go;
    });
    assert.ok(hold);
    assert.match(await text(page, 0), /70 ?reviews/); assert.match(await text(page, 2), /next time Anki is in reach/);
    await page.click('#rcNext'); await page.waitForFunction(() => document.querySelectorAll('#rcDots i')[1].classList.contains('on'));
    await page.evaluate(() => window.__go());
    await page.waitForFunction(() => /Predicate/.test(document.querySelectorAll('#recap .body')[2].textContent));
    assert.ok(await page.evaluate(() => document.querySelectorAll('#rcDots i')[1].classList.contains('on')));   // still on the same card
    assert.deepEqual(errors, []);
  });

  await t.test('every theme: fits, nothing cut off, digits and buttons readable', async () => {
    await Promise.all([0, 1, 2].map(async (part) => {
    const { page } = await fresh(); await setup(page);
    await page.waitForFunction(() => (LS.get('statsData', null) || {}).terms);
    await page.evaluate(() => Recap.open('2026-autumn'));
    for (const [width, height] of [[320, 568], [320, 693], [375, 667], [390, 844], [667, 375], [1280, 800]]) {
      await page.setViewportSize({ width, height });
      for (const theme of THEMES.filter((_, i) => i % 3 === part)) {
        const bad = await page.evaluate(async ({ theme, short }) => {
          applyTheme(theme); Recap.fresh(); await document.fonts.ready;
          const out = [];
          document.querySelectorAll('#recap .body').forEach((b, i) => {
            if (b.scrollWidth > b.clientWidth + 1) out.push(`card ${i} is too wide`);
            if (!short && b.scrollHeight > b.clientHeight + 1) out.push(`card ${i} scrolls by ${b.scrollHeight - b.clientHeight}`);
            const h = b.querySelector('h3'), n = h.nextElementSibling;
            if (n && b.scrollTop === 0 && h.offsetTop + h.offsetHeight > n.offsetTop + 1) out.push(`card ${i}: heading overlaps`);
          });
          const r = $('#rcNext').getBoundingClientRect(); if (r.bottom > innerHeight || r.right > innerWidth) out.push('Next is off the screen');
          if (document.documentElement.scrollWidth > innerWidth) out.push('page too wide');
          return out;
        }, { theme, short: height < 500 });
        assert.deepEqual(bad, [], `${theme} ${width}x${height}`);
      }
    }
    }));
  });
});
