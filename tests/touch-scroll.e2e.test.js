// Browser test: a finger that starts on a button can still scroll the list, or swipe the card, on an iPhone.
// (On iPhone, buttons carry an invisible haptic switch, and WebKit gives a switch every touch that starts on it.
// Chromium doesn't have that rule, so the test adds it: see `greedy`.) Run: node --test tests/*.test.js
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

test('scrolling and swiping from a button', { skip: !chromium && 'Playwright is not installed' }, async (t) => {
  const srv = await serve(), url = `http://localhost:${srv.address().port}/`;
  const browser = await chromium.launch();
  t.after(async () => { await browser.close(); srv.close(); });
  const ctx = await browser.newContext({ ...devices['iPhone SE'], viewport: { width: 320, height: 568 }, serviceWorkers: 'block' });
  await ctx.addInitScript(() => {
    delete Navigator.prototype.vibrate;   // how the app knows it's an iPhone
    const greedy = (e) => { if (e.target.matches && e.target.matches('input[switch]')) e.preventDefault(); };
    document.addEventListener('touchstart', greedy, { capture: true, passive: false });
  });
  const page = await ctx.newPage(), cdp = await ctx.newCDPSession(page);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url);
  await page.waitForFunction(() => typeof startDemo === 'function' && !document.querySelector('#sheet').hidden);
  await page.waitForTimeout(400);

  const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  const swipeUp = async (x, y, by = 200) => {
    await touch('touchStart', x, y);
    for (let d = 20; d <= by; d += 20) { await touch('touchMove', x, y - d); await page.waitForTimeout(12); }
    await touch('touchEnd');
    await page.waitForTimeout(120);
  };
  const middle = (sel) => page.evaluate((sel) => { const r = document.querySelector(sel).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }, sel);

  // every enabled button showing in `root`: is a switch what a finger would land on?
  const covered = (root) => page.evaluate((root) => {
    const bad = []; let n = 0;
    for (const b of document.querySelectorAll(`${root} button:not(:disabled)`)) {
      b.scrollIntoView({ block: 'center' });
      const r = b.getBoundingClientRect(); if (!r.width || !r.height) continue;
      const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      if (!hit || !b.contains(hit)) continue;
      n++;
      if (hit.matches('input[switch]') || !hit.matches('label.hsw')) bad.push(b.id || b.className || b.textContent);
    }
    return { n, bad };
  }, root);
  // drags up from a button in the lower half of the panel
  const scrolls = async (panel, what) => {
    const from = await page.evaluate((panel) => {
      const p = document.querySelector(panel); p.scrollTop = 0;
      for (const b of [...p.querySelectorAll('button:not(:disabled)')].reverse()) {
        const r = b.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2;
        if (r.width && y > 260 && y < innerHeight - 20 && b.contains(document.elementFromPoint(x, y))) return { x, y, room: p.scrollHeight - p.clientHeight };
      }
      return null;
    }, panel);
    assert.ok(from && from.room > 60, `${what}: a button to drag from, and room to scroll (${JSON.stringify(from)})`);
    await swipeUp(from.x, from.y);
    const top = await page.evaluate((p) => document.querySelector(p).scrollTop, panel);
    assert.ok(top > 50, `${what} scrolled (${top}px)`);
    assert.equal(await page.$eval(panel, (p) => !p.closest('[hidden]') && !!p.offsetHeight), true, `${what} is still open: nothing was pressed`);
  };

  await t.test('Settings', async () => {
    let n = 0;
    for (const id of await page.$$eval('#sheet details.grp', (l) => l.map((d) => d.id))) {   // opening one closes the others
      await page.evaluate((id) => { document.getElementById(id).open = true; }, id);
      await page.waitForTimeout(60);
      const c = await covered('#sheet'); n += c.n; assert.deepEqual(c.bad, [], id);
    }
    assert.ok(n > 25, `buttons checked: ${n}`);
    await page.evaluate(() => { document.querySelectorAll('#sheet details').forEach((d) => { d.open = d.id === 'gLook'; }); });
    await scrolls('#sheet .panel', 'Settings');
  });

  await t.test('Review topics, Practice and Map', async () => {
    await page.evaluate(() => {
      closeSheet(); startDemo(); cfg.autoEx = 'never';
      openTopics();
    });
    for (const tab of await page.$$eval('#tabs button', (bs) => bs.map((b) => b.dataset.tab))) {
      await page.evaluate((tab) => showTab(tab), tab);
      await page.waitForTimeout(300);
      // the demo deck is small: add enough tiles to scroll
      await page.evaluate(() => {
        document.querySelectorAll('#topics .xtra').forEach((x) => x.remove());
        const grid = document.createElement('div'); grid.className = 'lmgrid xtra';
        for (let i = 0; i < 40; i++) grid.insertAdjacentHTML('beforeend', '<button class="lmt"><span class="lmn">Lecture</span></button>');
        document.querySelector('#topics .panel').appendChild(grid);
      });
      await page.waitForTimeout(50);
      const c = await covered('#topics'); assert.ok(c.n > 5); assert.deepEqual(c.bad, [], tab);
      await scrolls('#topics .panel', tab);
    }
    await page.evaluate(() => { document.querySelectorAll('.xtra').forEach((x) => x.remove()); closeTopics(); });
  });

  await t.test('Stats', async () => {
    await page.evaluate(() => openStats());
    await page.waitForTimeout(700);
    const c = await covered('#stats'); assert.ok(c.n > 0); assert.deepEqual(c.bad, []);
    await page.evaluate(() => closeStats());
  });

  await t.test('a tap presses a button once and flips its switch once (the iPhone tick)', async () => {
    await page.evaluate(() => {
      window.presses = 0; window.flips = 0;
      const b = document.createElement('button'); b.id = 'tb'; b.textContent = 'Tap'; b.style.cssText = 'position:fixed;left:100px;top:200px;width:90px;height:50px;z-index:99';
      b.onclick = () => { window.presses++; b.innerHTML = 'Pressed'; };   // replacing its contents mustn't lose the tick
      document.body.appendChild(b);
    });
    await page.waitForTimeout(50);
    await page.evaluate(() => { window.sw = document.querySelector('#tb input'); });
    await page.touchscreen.tap(145, 225);
    assert.deepEqual(await page.evaluate(() => [window.presses, window.sw.checked]), [1, true]);
    await page.waitForTimeout(50);
    await page.touchscreen.tap(145, 225);
    assert.deepEqual(await page.evaluate(() => [window.presses, document.querySelectorAll('#tb > .hsw').length]), [2, 1]);
    await page.evaluate(() => document.querySelector('#tb').remove());
  });

  await t.test('vibration off: no switches in the way, buttons still work', async () => {
    await page.evaluate(() => { cfg.haptics = false; Hap.sync(); openTopics(); });
    await page.waitForTimeout(400);   // the sheet slides in
    assert.equal(await page.$$eval('.hsw', (l) => l.every((x) => getComputedStyle(x).display === 'none')), true);
    await page.touchscreen.tap(...await middle('#tClose'));
    await page.waitForFunction(() => $('#topics').hidden);
    await page.evaluate(() => { openSheet(); });
    assert.equal(await page.$$eval('#sheet .hsw', (l) => l.every((x) => getComputedStyle(x).display === 'none')), true);
    await page.evaluate(() => { closeSheet(); cfg.haptics = true; Hap.sync(); });
  });

  await t.test('on the card: a swipe from a button grades and presses nothing, a tap presses it', async () => {
    const show = async () => {
      await page.evaluate(() => { cur = null; render(true); cur.ex = 'x'; render(true); curEl.classList.add('revealed'); revealedUI(curEl, cur); });
      await page.waitForTimeout(600);
    };
    for (const b of ['.exb:not(.rdb)', '.rep', '.sus', '.edt']) {
      await show();
      const sel = `#stage .card:not(.next) ${b}`;
      const n = await page.evaluate(() => { window.was = cur; return doneCount; });
      await swipeUp(...await middle(sel));
      assert.deepEqual(await page.evaluate((n) => [cur !== window.was, doneCount - n, $('#ex').hidden, $('#report').hidden, $('#edit').hidden], n), [true, 1, true, true, true], `swipe from ${b}`);
      await page.waitForTimeout(500);
    }
    await show();
    await page.touchscreen.tap(...await middle('#stage .card:not(.next) .exb:not(.rdb)'));
    await page.waitForFunction(() => !$('#ex').hidden);
    assert.equal(await page.evaluate(() => curEl.classList.contains('revealed')), true);
  });

  assert.deepEqual(errors, []);
});
