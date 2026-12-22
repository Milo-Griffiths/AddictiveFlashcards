// Browser test: the stats page's three tabs, a topic's lectures and learn-by date, and a refresh that lands while
// you're using it. Run: node --test tests/*.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

let chromium = null;
try { ({ chromium } = require('playwright')); } catch {}
const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
const serve = () => new Promise((ok) => {
  const srv = http.createServer((req, res) => {
    const f = path.join(ROOT, decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/\/$/, '/index.html'));
    if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); res.end(fs.readFileSync(f));
  }).listen(0, '127.0.0.1', () => ok(srv));
});

test('stats tabs', { skip: !chromium && 'playwright is not installed' }, async (t) => {
  const srv = await serve(), browser = await chromium.launch();
  t.after(async () => { await browser.close(); srv.close(); });
  const page = await browser.newPage({ viewport: { width: 320, height: 568 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${srv.address().port}/`);
  await page.waitForTimeout(500);
  await page.click('#sDemo');
  await page.waitForTimeout(400);
  await page.evaluate(() => { const real = demoStats; demoStats = () => { const s = real(); for (let i = 0; i < 5; i++) s.hard.push({ id: 0, n: 3, text: `Extra ${i}`, topic: 'C' }); return s; }; openStats(); });
  const titles = () => page.$$eval('#stBody h3', (l) => l.map((x) => x.textContent));
  const row = (k) => `.trow[data-topic="${k}"]`;

  await t.test('opens on Now, with the first three missed cards', async () => {
    assert.deepEqual(await titles(), ['Lectures to practise', 'Coming up']);
    assert.equal(await page.locator('.st-tiles .tile').count(), 3);
    assert.equal(await page.locator('.hrow').count(), 3);
    await page.click('[data-allhard]');
    assert.equal(await page.locator('.hrow').count(), 8);
    await page.click('[data-range="30"]');
    assert.equal(await page.locator('.fc').count(), 30);
    assert.deepEqual(await titles(), ['Lectures to practise', 'Coming up']);
    await page.click('[data-range="7"]');
  });

  await t.test('Topics: one open at a time, with its lectures and date', async () => {
    await page.click('#stTab-topics');
    assert.equal(await page.getAttribute('#stTab-topics', 'aria-selected'), 'true');
    await page.click(`${row('C')} .tsum`);
    assert.equal(await page.locator(`${row('C')} .lrow:visible`).count(), 6);
    await page.click(`${row('Haskell')} .tsum`);
    assert.deepEqual(await page.$$eval('.trow.open', (l) => l.map((x) => x.dataset.topic)), ['Haskell']);
    assert.equal(await page.locator('.lb-weak').isVisible(), false);
    const date = await page.evaluate(() => addDays(dayKey(Date.now()), 40));
    await page.fill(`${row('Haskell')} [data-learn]`, date);
    assert.equal(await page.evaluate(() => cfg.learnBy.Haskell), date);
    assert.match(await page.textContent(`${row('Haskell')} .lb-chip`), /^Learn by/);
    assert.equal(await page.locator('.lb-weak').isVisible(), true);
  });

  await t.test('new numbers wait for the date box, and keep the topic open', async () => {
    await page.evaluate(() => {
      window.box = document.querySelector('.trow.open [data-learn]'); box.focus();
      cfg.demo = false; gatherStats = async () => demoStats(); cfg.source = 'anki'; cfg.url = 'http://anki.invalid';
    });
    await page.evaluate(() => refreshStats(false));
    assert.equal(await page.evaluate(() => box.isConnected), true);
    await page.evaluate(() => box.blur());
    await page.waitForTimeout(50);
    assert.equal(await page.evaluate(() => box.isConnected), false);
    assert.equal(await page.getAttribute('.trow.open', 'data-topic'), 'Haskell');
    await page.evaluate(() => { cfg.demo = true; });
    await page.click('.trow.open [data-clear]');
    assert.equal(await page.evaluate(() => cfg.learnBy.Haskell), undefined);
    assert.equal(await page.locator('.trow.open .lb-chip').count(), 0);
  });

  await t.test('History, by arrow key; tapping a day; nothing wider than the screen', async () => {
    await page.focus('#stTab-topics');
    await page.keyboard.press('ArrowRight');
    assert.deepEqual(await titles(), ['Activity', 'Term in review', 'How you grade', 'Records and goals']);
    await page.click('.bars [data-day] >> nth=20');
    assert.doesNotMatch(await page.textContent('#stDayInfo'), /Tap a day/);
    for (const k of ['now', 'topics', 'history']) {
      await page.click(`#stTab-${k}`);
      assert.equal(await page.evaluate(() => stPanel.scrollWidth - stPanel.clientWidth), 0, k);
    }
  });

  await t.test('opens on Now again', async () => {
    await page.click('#stClose');
    await page.evaluate(() => openStats());
    assert.equal(await page.getAttribute('#stTab-now', 'aria-selected'), 'true');
  });
  assert.deepEqual(errors, []);
});
