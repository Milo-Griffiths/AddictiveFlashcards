// Browser test: night shift and wear and tear (ambient.js) and Status's card names. Run: node --test tests/*.test.js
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


const THEMES = ['classic', 'paper', 'print', 'terminal', 'graphite', 'chalk', 'blueprint', 'riso', 'letterpress', 'status', 'lcd', 'cork'];

test('night shift, wear and tear, Status card names', { skip: !chromium && 'Playwright is not installed' }, async (t) => {
  const srv = await serve(), url = `http://localhost:${srv.address().port}/`;
  const browser = await chromium.launch();
  t.after(async () => { await browser.close(); srv.close(); });
  const ctx = await browser.newContext({ viewport: { width: 320, height: 568 }, serviceWorkers: 'block' });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  // a phone that has already counted 650 answers, on Paper
  await page.addInitScript(() => {
    if (localStorage.getItem('seeded')) return;
    localStorage.setItem('seeded', '1');
    localStorage.setItem('fc.cfg', JSON.stringify({ theme: 'paper' }));
    localStorage.setItem('fc.appTime', JSON.stringify({ '2026-12-01': [1, 400], '2026-12-02': [1, 250] }));
  });
  await page.goto(url);
  await page.waitForFunction(() => typeof Ambient !== 'undefined' && typeof startDemo === 'function');

  await t.test('the theme in use is credited with the answers already given', async () => {
    assert.equal(await page.evaluate(() => Ambient.uses('paper')), 650);
    assert.equal(await page.evaluate(() => document.documentElement.dataset.wear), '2');
    assert.equal(await page.evaluate(() => Ambient.uses('cork')), 0);
  });

  await t.test('night shift runs from 10 pm to 5 am', async () => {
    const at = (h, m = 0) => page.evaluate(([h, m]) => Ambient.isNight(new Date(2026, 0, 1, h, m)), [h, m]);
    assert.equal(await at(21, 59), false); assert.equal(await at(22), true); assert.equal(await at(4, 59), true); assert.equal(await at(5), false);
  });

  await page.evaluate(() => { startDemo(); LS.set('hinted', true); });
  await page.waitForTimeout(600);
  await page.evaluate(() => { if (!$('#sheet').hidden) closeSheet(); });

  await t.test('the effects sit under the card and never catch a tap, in every theme', async () => {
    for (const theme of THEMES) {
      const r = await page.evaluate((theme) => {
        applyTheme(theme); Ambient.force({ night: true, wear: 3 }); render();
        const rc = curEl.getBoundingClientRect(), hit = document.elementFromPoint(rc.left + rc.width / 2, rc.top + rc.height / 2);
        const layers = [...curEl.querySelectorAll('.wr, .nt')].map((e) => [getComputedStyle(e).zIndex, getComputedStyle(e).pointerEvents]);
        return { onCard: curEl.contains(hit) && !hit.matches('.wr, .nt'), layers, wide: document.documentElement.scrollWidth > innerWidth };
      }, theme);
      assert.ok(r.onCard, theme); assert.ok(!r.wide, theme);
      assert.deepEqual(r.layers, [['-1', 'none'], ['-1', 'none']], theme);
    }
    await page.evaluate(() => Ambient.force({}));
  });

  await t.test('answers in the demo deck leave the wear alone', async () => {
    const before = await page.evaluate(() => Ambient.uses());
    await page.evaluate(() => answer(3)); await page.waitForTimeout(500);
    assert.equal(await page.evaluate(() => Ambient.uses()), before);
  });

  await t.test('Status names cards by how they have gone', async () => {
    const kinds = await page.evaluate(() => {
      applyTheme('status');
      const k = (o) => questOf({ id: 1, lapses: 0, ivl: 0, ...o });
      return [k({ lapses: 6 }), k({ lapses: 3 }), k({ relearn: true }), k({ isNew: true }), k({ learn: true }), k({ ivl: 5 }), k({ ivl: 30 }), k({ ivl: 200 })];
    });
    assert.deepEqual(kinds, ['boss', 'elite', 'rematch', 'fresh', 'train', 'quest', 'easy', 'master']);
    const tab = await page.evaluate(() => { Object.assign(cur, { lapses: 7 }); curEl.classList.remove('revealed'); render(); return getComputedStyle(curEl, '::before').content; });
    assert.match(tab, /BOSS/);
  });

  await t.test('Settings can turn both off', async () => {
    await page.evaluate(() => { openSheet(); openGroup('gLook'); });
    await page.locator('#sWear').scrollIntoViewIfNeeded();
    await page.click('#sWear'); await page.click('#sNight');
    assert.deepEqual(await page.evaluate(() => [cfg.wear, cfg.nightShift, 'wear' in document.documentElement.dataset, 'night' in document.documentElement.dataset]), [false, false, false, false]);
  });
  assert.deepEqual(errors, []);
});
