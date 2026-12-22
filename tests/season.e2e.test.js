// Browser test: theme seasons (season.js), the faint details round the card. Run: node --test tests/*.test.js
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
const seed = () => { if (!localStorage.getItem('fc.appTime')) localStorage.setItem('fc.appTime', JSON.stringify(Object.fromEntries(Array.from({ length: 14 }, (_, i) => [`2026-11-${10 + i}`, [600000, 100]])))); };

test('theme seasons', { skip: !chromium && 'Playwright is not installed' }, async (t) => {
  const srv = await serve(), url = `http://localhost:${srv.address().port}/`;
  const browser = await chromium.launch();
  t.after(async () => { await browser.close(); srv.close(); });
  const ctx = await browser.newContext({ viewport: { width: 320, height: 568 } });
  await ctx.addInitScript(seed);
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  const ready = async () => {
    await page.waitForFunction(() => typeof Season !== 'undefined' && typeof startDemo === 'function');
    await page.evaluate(() => { startDemo(); LS.set('hinted', true); });
    await page.waitForTimeout(600);
    await page.evaluate(() => { if (!$('#sheet').hidden) closeSheet(); });
  };
  await page.goto(url); await ready();
  const marks = () => page.evaluate(() => document.querySelectorAll('#season svg > g').length);

  await t.test('marks arrive one at a time and fade in', async () => {
    const r = await page.evaluate(() => [0, 99, 100, 175, 250, 1e6].map((n) => { Season.force(n); return [document.querySelectorAll('#season svg > g').length, +(document.querySelector('#season svg > g')?.getAttribute('opacity') || 0)]; }));
    assert.deepEqual(r, [[0, 0], [0, 0], [0, 0], [1, 0.5], [1, 1], [12, 1]]);
  });

  await t.test('every theme: under the card, out of the way of taps, never behind the words', async () => {
    for (const theme of THEMES) for (const [width, height] of [[320, 568], [390, 844], [667, 375], [1280, 800]]) {
      await page.setViewportSize({ width, height });
      const r = await page.evaluate((theme) => {
        applyTheme(theme); Season.force(1e6); render();
        const card = curEl.getBoundingClientRect(), hit = document.elementFromPoint(card.left + 30, card.top + card.height / 2);
        const S = document.querySelector('#season'), edge = 12;
        const inside = [...S.querySelectorAll('path, circle, rect, text, ellipse')].filter((m) => {
          const b = m.getBoundingClientRect();
          return b.right > card.left + edge && b.left < card.right - edge && b.bottom > card.top + edge && b.top < card.bottom - edge;
        }).length;
        const logs = [...S.querySelectorAll('text')].map((m) => m.getBoundingClientRect());
        const clash = logs.some((a, i) => logs.some((b, j) => j > i && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom));
        return { n: S.querySelectorAll('svg > g').length, inside, clash, tap: curEl.contains(hit), pe: getComputedStyle(S).pointerEvents, wide: document.documentElement.scrollWidth > innerWidth };
      }, theme);
      const at = `${theme} ${width}x${height}`;
      assert.ok(r.n > 0, at); assert.equal(r.inside, 0, at); assert.ok(!r.clash, at); assert.ok(r.tap, at); assert.equal(r.pe, 'none', at); assert.ok(!r.wide, at);
    }
    await page.setViewportSize({ width: 320, height: 568 });
  });

  await t.test('the total is the phone’s own count of answers, and an answer and its undo both move it', async () => {
    const r = await page.evaluate(async () => {
      applyTheme('chalk'); Season.force(); const n = [Season.total()];
      reveal(); answer(3, 'up'); n.push(Season.total()); undo(); n.push(Season.total()); return n;
    });
    assert.deepEqual(r, [1400, 1401, 1400]);
    assert.ok(await marks() > 0);
  });

  await t.test('Settings turns it off and on', async () => {
    await page.evaluate(() => { openSheet(); openGroup('gLook'); });
    await page.locator('#sSeason').scrollIntoViewIfNeeded();
    await page.click('#sSeason'); assert.equal(await marks(), 0);
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('fc.cfg')).seasons), false);
    await page.click('#sSeason'); assert.ok(await marks() > 0);
  });

  await t.test('works fully offline', async () => {
    await page.evaluate(() => navigator.serviceWorker.ready); await page.reload(); await page.waitForTimeout(500);
    await ctx.setOffline(true); srv.close(); srv.closeAllConnections();   // the server is really gone
    await page.reload(); await ready();
    assert.ok(await marks() > 0);
    await ctx.setOffline(false);
  });
  assert.deepEqual(errors, []);
});
