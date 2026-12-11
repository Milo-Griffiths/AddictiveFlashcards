// Browser tests for the "In words" reading speed setting. Run: node --test tests/*.test.js
// Needs Playwright with a Chromium; skipped if it isn't installed.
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

test('reading speed setting', { skip: !chromium && 'Playwright is not installed' }, async (t) => {
  const srv = await serve(), url = `http://localhost:${srv.address().port}/`;
  const browser = await chromium.launch();
  t.after(async () => { await browser.close(); srv.close(); });
  const fresh = async () => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(url);
    await page.waitForFunction(() => typeof Read !== 'undefined' && typeof openSheet === 'function');
    return { page, errors };
  };

  await t.test('hidden when none of your cards has a reading', async () => {
    const { page, errors } = await fresh();
    await page.evaluate(() => { rdAll = {}; deck = []; ahead = []; openSheet(); });
    assert.equal(await page.isHidden('#sReadRow'), true);
    assert.deepEqual(errors, []);
  });

  await t.test('shown once the readings file has one, and hidden again if it goes', async () => {
    const { page } = await fresh();
    await page.evaluate(() => { deck = []; ahead = []; rdAll = { 42: [{ s: 'a', p: [['x', 'x']] }] }; openSheet(); });
    assert.equal(await page.isVisible('#sReadRow'), true);
    await page.evaluate(() => { closeSheet(); rdAll = {}; openSheet(); });
    assert.equal(await page.isHidden('#sReadRow'), true);
  });

  await t.test('shown in the demo deck, whose maths card has a reading', async () => {
    const { page } = await fresh();
    await page.evaluate(() => { rdAll = {}; startDemo(); openSheet(); });
    assert.equal(await page.isVisible('#sReadRow'), true);
  });

  await t.test('an automatic reading alone does not count', async () => {
    const { page } = await fresh();
    await page.evaluate(() => { rdAll = {}; ahead = []; deck = [{ id: 1, note: 1, topic: 'Maths', q: '∀x ∈ ℕ. x ≥ 0?', a: 'Yes', next: [] }]; openSheet(); });
    assert.equal(await page.isHidden('#sReadRow'), true);
  });

  await t.test('choosing a speed saves it, and it is still chosen after a reload', async () => {
    const { page } = await fresh();
    await page.evaluate(() => { startDemo(); openSheet(); });
    assert.equal(await page.inputValue('#sReadSp'), 'normal');
    await page.selectOption('#sReadSp', 'slow');
    assert.equal(await page.evaluate(() => cfg.readSpeed), 'slow');
    assert.equal(await page.evaluate(() => LS.get('cfg', {}).readSpeed), 'slow');
    await page.reload();
    await page.waitForFunction(() => typeof Read !== 'undefined');
    await page.evaluate(() => { startDemo(); openSheet(); });
    assert.equal(await page.inputValue('#sReadSp'), 'slow');
  });

  // how long the first lit piece stays lit before the next one lights, while playing
  async function firstStepMs(page, speed) {
    return page.evaluate(async (speed) => {
      cfg.readSpeed = speed;
      closeExplain(true);
      const c = deck.find((x) => x.rd);
      const times = [];
      const obs = new MutationObserver(() => {
        const on = document.querySelector('#exBody .kw.on');
        const k = on ? +on.dataset.k : -1;
        if (k >= 0 && !times[k]) times[k] = performance.now();
      });
      obs.observe(document.querySelector('#exBody'), { subtree: true, attributes: true, attributeFilter: ['class'], childList: true });
      Read.open(c, false);
      await new Promise((ok) => setTimeout(ok, 600 + 1150 * 1.5 + 900));
      obs.disconnect(); closeExplain(true);
      return times[1] - times[0];
    }, speed);
  }

  await t.test('playback follows the chosen speed', async () => {
    const { page, errors } = await fresh();
    await page.evaluate(() => { startDemo(); });
    const normal = await firstStepMs(page, 'normal');
    const slow = await firstStepMs(page, 'slow');
    const fast = await firstStepMs(page, 'faster');
    // the demo card's first piece is "X": 1150 ms at normal speed
    assert.ok(Math.abs(normal - 1150) < 150, `normal ${normal}`);
    assert.ok(Math.abs(slow - 1725) < 150, `slow ${slow}`);
    assert.ok(Math.abs(fast - 575) < 150, `very fast ${fast}`);
    assert.deepEqual(errors, []);
  });

  await t.test('a new speed applies when you press Play again after pausing', async () => {
    const { page } = await fresh();
    await page.evaluate(() => { startDemo(); });
    const gap = await page.evaluate(async () => {
      cfg.readSpeed = 'normal';
      const c = deck.find((x) => x.rd), times = [];
      Read.open(c, false);
      await new Promise((ok) => setTimeout(ok, 800));   // first piece lit
      document.querySelector('#exBody .kp').click();     // pause
      cfg.readSpeed = 'slow';
      const obs = new MutationObserver(() => { if (document.querySelector('#exBody .kw.on[data-k="1"]') && !times[1]) times[1] = performance.now(); });
      obs.observe(document.querySelector('#exBody'), { subtree: true, attributes: true, attributeFilter: ['class'] });
      times[0] = performance.now();
      document.querySelector('#exBody .kp').click();     // play on
      await new Promise((ok) => setTimeout(ok, 1725 + 600));
      obs.disconnect(); closeExplain(true);
      return times[1] - times[0];
    });
    assert.ok(Math.abs(gap - 1725) < 150, `gap ${gap}`);
  });
});
