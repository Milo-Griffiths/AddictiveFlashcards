// Browser test: the "In words" button can be tapped on the question side, on an iPhone too.
// (On iPhone each card carries an invisible haptic switch over its face until it is revealed;
// the button has to sit above it.) Run: node --test tests/*.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

let chromium = null, devices = {};
try { ({ chromium, devices } = require('playwright')); } catch {}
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

test('In words on the question side', { skip: !chromium && 'Playwright is not installed' }, async (t) => {
  const srv = await serve(), url = `http://localhost:${srv.address().port}/`;
  const browser = await chromium.launch();
  t.after(async () => { await browser.close(); srv.close(); });

  const open = async (phone, size) => {
    const ctx = await browser.newContext(phone
      ? { ...devices['iPhone SE'], ...(size ? { viewport: size } : {}), serviceWorkers: 'block' }
      : { viewport: size || { width: 390, height: 844 }, hasTouch: true, serviceWorkers: 'block' });
    // an iPhone has no navigator.vibrate, which is how the app knows to add its haptic switches
    if (phone) await ctx.addInitScript(() => { delete Navigator.prototype.vibrate; });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(url);
    await page.waitForFunction(() => typeof Read !== 'undefined' && typeof startDemo === 'function');
    // the demo deck's maths card has a written reading for its question, so show it first
    await page.evaluate(() => {
      startDemo(); cfg.autoEx = 'never';
      const i = deck.findIndex((c) => /Uniform/.test(c.q));
      deck.unshift(...deck.splice(i, 1)); cur = null; render(true);
    });
    // a fresh install opens Settings once it has booted; close it if it shows up
    await page.waitForTimeout(600);
    await page.evaluate(() => { if (!$('#sheet').hidden) closeSheet(); });
    await page.waitForFunction(() => $('#sheet').hidden);
    // wait for the card to finish arriving, so the button stays where it was measured
    await page.waitForFunction(() => curEl && !curEl.getAnimations({ subtree: true }).some((a) => a.playState === 'running') && !curEl.classList.contains('arrive'));
    await page.waitForTimeout(100);
    return { page, errors, ctx };
  };

  for (const [name, phone, size] of [
    ['iPhone SE', true], ['iPhone 13 size', true, { width: 390, height: 844 }], ['small Android-like phone', false, { width: 360, height: 640 }],
  ]) {
    await t.test(`a tap opens the question's reading without revealing the card (${name})`, async () => {
      const { page, errors, ctx } = await open(phone, size);
      assert.equal(await page.evaluate(() => /Uniform/.test(cur.q) && !curEl.classList.contains('revealed')), true);
      if (phone) assert.equal(await page.evaluate(() => !!curEl.querySelector(':scope > .hsw')), true, 'haptic switch present');
      const btn = page.locator('#stage .card:not(.next) .rdb');
      assert.equal(await btn.isVisible(), true);
      const box = await btn.boundingBox();
      // the tap must land on the button (or its own switch), not on the card's switch
      const hit = await page.evaluate(([x, y]) => { const e = document.elementFromPoint(x, y); return e.closest('.rdb') ? true : e.id + '.' + e.className; }, [box.x + box.width / 2, box.y + box.height / 2]);
      assert.equal(hit, true, 'nothing covers the button');
      await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
      await page.waitForTimeout(300);
      assert.equal(await page.evaluate(() => !$('#ex').hidden && $('#ex').dataset.mode === 'read'), true, 'reading sheet opens');
      assert.equal(await page.evaluate(() => curEl.classList.contains('revealed')), false, 'card stays on the question');
      // only the question's line is read
      assert.equal(await page.evaluate(() => $('#exBody').textContent.includes('evenly between a and b') && !$('#exBody').textContent.includes('1/(b')), true);
      assert.deepEqual(errors.filter((e) => !/fetch|Failed to/.test(e)), []);
      await ctx.close();
    });
  }

  await t.test('a tap elsewhere on the card still reveals it (iPhone)', async () => {
    const { page, ctx } = await open(true);
    const box = await page.locator('#stage .card:not(.next) .body').boundingBox();
    await page.touchscreen.tap(box.x + box.width / 2, box.y + 20);
    await page.waitForTimeout(500);
    assert.equal(await page.evaluate(() => curEl.classList.contains('revealed')), true);
    await ctx.close();
  });
});
