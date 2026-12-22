// Browser test: the day's receipt on the done screen (showReceipt in app.js). Run: node --test tests/*.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

let chromium = null;
try { ({ chromium } = require('playwright')); } catch {}
const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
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
const read = (page) => page.evaluate(() => {
  const v = (s) => document.querySelector('#receipt ' + s).textContent;
  return { shown: document.querySelector('#receipt').checkVisibility(), n: v('.rcN'), p: v('.rcP'), b: v('.rcB'), day: document.querySelector('#receipt time').dateTime, title: document.querySelector('.rcT').dataset.t, line: document.querySelector('#doneStats').textContent };
});

test('session receipt', { skip: !chromium && 'Playwright is not installed' }, async (t) => {
  const srv = await serve(), browser = await chromium.launch();
  t.after(async () => { await browser.close(); srv.close(); });
  const ctx = await browser.newContext({ viewport: { width: 320, height: 568 } });
  const page = await ctx.newPage(), errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://localhost:${srv.address().port}/`);
  await page.waitForFunction(() => typeof startDemo === 'function' && typeof Season !== 'undefined');
  await page.evaluate(() => { startDemo(); LS.set('hinted', true); cfg.autoEx = 'never'; });
  await page.waitForTimeout(600);
  await page.evaluate(() => { if (!$('#sheet').hidden) closeSheet(); });

  await t.test('nothing studied: no receipt', async () => {
    const r = await page.evaluate(() => { window.keep = deck; stats = { day: ankiDay(), reviewed: 0, best: 0, correct: 0 }; deck = []; cur = null; render(true); return $('#receipt').hidden; });
    assert.equal(r, true);
  });

  await t.test('finishing real answers shows the count, recall and best streak, and undo takes it back', async () => {
    await page.evaluate(() => { deck = keep.slice(0, 4); cur = null; render(true); });
    for (const e of [3, 3, 4]) { await page.evaluate((e) => { reveal(); answer(e); }, e); await page.waitForTimeout(80); }
    await page.evaluate(() => { reveal(); answer(2); });
    await page.waitForTimeout(100);
    const r = await read(page);
    assert.deepEqual([r.shown, r.n, r.p, r.b, r.title], [true, '4', '100%', '×3', 'Study receipt']);
    assert.equal(r.day, await page.evaluate(() => ankiDay()));
    await page.evaluate(() => undo());
    assert.equal((await read(page)).shown, false);
    await page.evaluate(() => { reveal(); answer(3); });
    assert.equal((await read(page)).b, '×4');
  });

  await t.test('cards still in learning: the receipt shows with the wait under it', async () => {
    await page.evaluate(() => { window.done = deck; deck = [{ ...keep[0], notBefore: Date.now() + 40 * 60e3 }]; cur = null; render(true); });
    const r = await read(page);
    assert.ok(r.shown); assert.match(r.line, /^1 in learning · next one in \d+ min$/);
    await page.evaluate(() => { deck = done; cur = null; render(true); });
  });

  await t.test('practice has its own receipt and leaves the day alone', async () => {
    await page.evaluate(() => { beginPractice(keep.slice(0, 2), { topics: [], mode: 'mix' }); });
    for (const e of [3, 3]) { await page.evaluate((e) => { reveal(); answer(e); }, e); await page.waitForTimeout(80); }
    let r = await read(page);
    assert.deepEqual([r.shown, r.n, r.p, r.b, r.title], [true, '2', '100%', '×2', 'Practice receipt']);
    await page.evaluate(() => endPractice());
    r = await read(page);
    assert.deepEqual([r.n, r.b, r.title], ['4', '×4', 'Study receipt']);
  });

  await t.test('every theme and screen: everything fits, and the last button can be reached', async () => {
    await page.evaluate(() => { stats = { day: '2026-09-30', reviewed: 1284, correct: 1284, best: 1284 }; ahead = Array.from({ length: 120 }, (_, i) => ({ id: 9e9 + i, day: dayAfter(ankiDay(), 1) })); });
    for (const theme of THEMES) for (const [width, height] of [[320, 568], [375, 667], [390, 844], [667, 375]]) {
      await page.setViewportSize({ width, height });
      const r = await page.evaluate(async (theme) => {
        applyTheme(theme); cur = null; render(true); await document.fonts.ready; $('#receipt').getAnimations().forEach((a) => a.finish());
        const box = $('#receipt'), D = $('#done'), over = [];
        for (const row of box.querySelectorAll('.rcH, dl > div')) {
          const [a, b] = [...row.children].map((x) => { const g = document.createRange(); g.selectNodeContents(x); const c = x.getBoundingClientRect(); return { l: c.left, r: c.right }; });
          const o = row.getBoundingClientRect();
          if (a.r > b.l - 4 || b.r > o.right + 1 || row.scrollWidth > row.clientWidth + 1) over.push(row.textContent);
        }
        D.scrollTop = 0; const top = D.querySelector('.big').getBoundingClientRect().top, head = $('#top').getBoundingClientRect().bottom;
        D.scrollTop = 1e6; const last = $('#doneStatsBtn').getBoundingClientRect(); const hit = document.elementFromPoint(last.left + last.width / 2, last.top + last.height / 2);
        const need = D.scrollHeight - D.clientHeight; D.scrollTop = 0;
        return { over, clear: top >= head - 1, reach: last.bottom <= innerHeight && hit === $('#doneStatsBtn'), wide: D.scrollWidth > D.clientWidth, need };
      }, theme);
      const at = `${theme} ${width}x${height} ${JSON.stringify(r)}`;
      assert.deepEqual(r.over, [], at); assert.ok(r.clear, at); assert.ok(r.reach, at); assert.ok(!r.wide, at);
      if (height > 400) assert.equal(r.need, 0, at);
    }
  });
  assert.deepEqual(errors, []);
});
