// Browser tests for swiping up on cards with a picture (hiddenBelow / fitImgs in app.js). Run: node --test tests/*.test.js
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
const W = 320, H = 693;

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

test('swiping up on a card with a picture', { skip: !chromium && 'Playwright is not installed' }, async (t) => {
  const srv = await serve(), url = `http://localhost:${srv.address().port}/`;
  const browser = await chromium.launch();
  t.after(async () => { await browser.close(); srv.close(); });
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, serviceWorkers: 'block', hasTouch: true, isMobile: true });
  const page = await ctx.newPage(), cdp = await ctx.newCDPSession(page);
  const touch = (type, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: y ? [{ x: W / 2, y }] : [] });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url);
  await page.waitForFunction(() => typeof startDemo === 'function' && !document.querySelector('#sheet').hidden);

  // a revealed card: `n` sentences, a picture, then `after`
  const show = async (n, after = '') => {
    await page.evaluate(([n, after]) => {
      startDemo();
      const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="420"><rect width="600" height="420" fill="#1c1c24"/></svg>';
      cur.q = 'What does the page table entry map?'; cur.ex = 'x';
      cur.a = 'It also holds permission bits for each page. '.repeat(n) + `<br><img src="data:image/svg+xml,${encodeURIComponent(svg)}">` + after;
      render(true); curEl.classList.add('revealed'); revealedUI(curEl, cur);
    }, [n, after]);
    await page.waitForTimeout(450);
    return page.evaluate(() => {
      const b = curEl.querySelector('.body'), i = b.querySelector('img').getBoundingClientRect();
      return { over: b.scrollHeight - b.clientHeight, cut: i.bottom - b.getBoundingClientRect().bottom, long: b.classList.contains('long'), h: i.height, ratio: i.width / i.height };
    });
  };
  // one swipe up; true if it graded the card
  const swipe = async () => {
    const n = await page.evaluate(() => { window.was = cur; return doneCount; });
    await touch('touchStart', 480);
    for (let y = 460; y >= 300; y -= 20) await touch('touchMove', y);
    await touch('touchEnd');
    return page.evaluate((n) => cur !== window.was && doneCount === n + 1, n);
  };

  await t.test('a card whose picture is all showing, or nearly, grades on the first swipe', async () => {
    let blank = 0, shrunk = 0;
    for (let n = 3; n <= 9; n++) {
      const c = await show(n);
      if (c.cut > 2) continue;   // more to see: this one scrolls
      if (c.over > 2) blank++;
      if (c.h < 160) shrunk++;
      assert.ok(!c.long, `${n} sentences: no fade when it all shows`);
      assert.ok(Math.abs(c.ratio - 600 / 420) < .02, `picture keeps its shape (${c.ratio})`);
      assert.ok(await swipe(), `${n} sentences: graded in one swipe (${c.over}px over)`);
    }
    assert.ok(blank && shrunk, `covers blank space (${blank}) and a slightly smaller picture (${shrunk})`);
  });

  await t.test('trailing line breaks are blank space too', async () => {
    const c = await show(5, '<br><br><br>');
    assert.ok(c.over > 2 && !c.long);
    assert.ok(await swipe());
  });

  await t.test('a card with more to read still scrolls first, then grades', async () => {
    const c = await show(18);
    assert.ok(c.long && c.cut > 40);
    assert.equal(await swipe(), false);
    assert.ok(await page.evaluate(() => curEl.querySelector('.body').scrollTop) > 40);
    let n = 1; while (n < 8 && !(await swipe())) n++;
    assert.ok(n < 8, 'graded once the end was reached');
  });

  assert.deepEqual(errors, []);
});
