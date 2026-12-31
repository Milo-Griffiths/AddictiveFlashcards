// Browser tests for the pages of Settings and "Find a setting". Run: node --test tests/*.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

let chromium = null;
for (const p of ['playwright', '/opt/node22/lib/node_modules/playwright']) { try { ({ chromium } = require(p)); break; } catch {} }
const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };
const serve = () => new Promise((ok) => {
  const srv = http.createServer((req, res) => {
    const p = path.join(ROOT, decodeURIComponent(req.url.split('?')[0]).replace(/\/$/, '/index.html'));
    fs.readFile(p, (e, b) => { if (e) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': TYPES[path.extname(p)] || 'application/octet-stream' }); res.end(b); });
  });
  srv.listen(0, () => ok(srv));
});

test('Settings pages and search', { skip: !chromium && 'Playwright is not installed' }, async (t) => {
  const srv = await serve(), browser = await chromium.launch();
  t.after(async () => { await browser.close(); srv.close(); });
  const page = await (await browser.newContext({ viewport: { width: 320, height: 640 }, serviceWorkers: 'block' })).newPage(), errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://localhost:${srv.address().port}/`);
  await page.waitForFunction(() => typeof SetFind !== 'undefined' && !$('#sheet').hidden);

  await t.test('with nothing set up it opens on the card source, demo deck included', async () => {
    assert.equal(await page.textContent('#sHead h2'), 'Card source');
    assert.equal(await page.isVisible('#sDemo'), true);
  });
  // from here on: connected to an Anki that never answers, as with no signal
  await page.evaluate(() => {
    cfg.source = 'anki'; cfg.url = 'https://mac.example.ts.net'; LS.set('decks', ['Biology', 'Chemistry']); LS.set('tagList', ['Topic::Maths']);
    window.anki = anki = () => new Promise(() => {}); openSheet();
  });

  await t.test('every row opens its own page, and back returns to the list where it was', async () => {
    const ids = await page.$$eval('#sGroups .grp', (l) => l.map((g) => g.id)); assert.equal(ids.length, 11);
    for (const id of ids) {
      await page.locator(`#${id} > summary`).scrollIntoViewIfNeeded();
      const at = await page.$eval('#sheet .panel', (p) => p.scrollTop), name = await page.textContent(`#${id} .gt b`);
      assert.ok((await page.textContent(`#${id} .gsum`)).trim(), `${id} says how it's set`);
      await page.click(`#${id} > summary`);
      assert.equal(await page.textContent('#sHead h2'), name);
      assert.deepEqual(await page.$$eval('#sGroups .gbody', (l) => l.filter((b) => b.getBoundingClientRect().height).map((b) => b.parentNode.id)), [id]);
      assert.equal(await page.isVisible('#sFind'), false);
      await page.click('#sBack');
      assert.equal(await page.textContent('#sHead h2'), 'Settings');
      assert.equal(await page.$eval('#sheet .panel', (p) => p.scrollTop), at, id);
    }
  });

  await t.test('search finds settings by name or a similar word, and opens the page at the setting', async () => {
    const first = (q) => page.evaluate((q) => (SetFind.find(q)[0] || {}).name, q);
    assert.equal(await first('dark'), 'Theme'); assert.equal(await first('haptic'), 'Vibration');
    assert.equal(await first('cork'), 'Cork theme'); assert.equal(await first('new cards'), 'New cards a day');
    assert.equal(await first('zzz'), undefined);
    // everything in its list is really there
    for (const [q, name] of [['wear', 'Wear and tear'], ['ankiweb', 'Back up to AnkiWeb after studying'], ['restore', 'Restore a backup'], ['weeks', 'Study without Anki for up to']])
      assert.ok(await page.evaluate(([q, name]) => SetFind.find(q).some((h) => h.name === name), [q, name]), name);
    await page.fill('#sFindQ', 'wear');
    assert.equal(await page.isVisible('#gCards'), false);
    await page.click('#sHits button');
    assert.equal(await page.textContent('#sHead h2'), 'Look');
    const r = await page.$eval('#sWear', (e) => { const b = e.getBoundingClientRect(); return [b.top, b.bottom, !!e.closest('.found')]; });
    assert.ok(r[0] > 60 && r[1] < 640 && r[2], JSON.stringify(r));
    await page.keyboard.press('Escape'); assert.equal(await page.isVisible('#sHits button'), true, 'back to the results');
    await page.keyboard.press('Escape'); assert.equal(await page.isVisible('#gCards'), true, 'then the list');
    await page.keyboard.press('Escape'); assert.equal(await page.isVisible('#sheet'), false, 'then closed');
  });

  await t.test("Anki's settings aren't listed or found when the cards are on this phone", async () => {
    await page.evaluate(() => { cfg.source = 'phone'; openSheet(); showPage(''); });
    assert.equal(await page.isVisible('#gOffline'), false);
    assert.equal(await page.evaluate(() => SetFind.find('whole deck').length + SetFind.find('address').length + SetFind.find('ankiweb').filter((h) => h.page === 'gBackup').length), 0);
    assert.ok(await page.evaluate(() => SetFind.find('import').length));
    await page.evaluate(() => { cfg.source = 'anki'; openSheet(); });
  });

  await t.test('nothing spills over sideways on a small phone, in any theme', async () => {
    const bad = await page.evaluate(() => {
      const out = [];
      for (const th of Object.keys(THEMES)) {
        cfg.theme = th; applyTheme(th);
        for (const id of ['', ...[...document.querySelectorAll('#sGroups .grp')].map((g) => g.id)]) {
          showPage(id);
          const p = $('#sheet .panel'); if (p.scrollWidth > p.clientWidth + 1) out.push(`${th} ${id} scrolls sideways`);
          for (const e of p.querySelectorAll('#sHead *, #sGroups *, #sFind')) { if (e.closest('svg, .hsw, #sReadEx')) continue; const r = e.getBoundingClientRect(); if (r.width && r.height && (r.left < -1 || r.right > 321)) out.push(`${th} ${id} ${e.id || e.className || e.tagName}`); }
        }
      }
      return out;
    });
    assert.deepEqual(bad.slice(0, 8), []);
  });
  assert.deepEqual(errors, []);
});
