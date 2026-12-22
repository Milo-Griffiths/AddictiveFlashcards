// Browser test: the first-try badge and the unstuck nudge (touches.js). Run: node --test tests/*.test.js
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
const card = (id, o = {}) => ({ id, note: id, deck: 'D', topic: 'SoftwareTools', lec: null, isNew: true, learn: false, reps: 0, lapses: 0, ivl: 0, notBefore: 0, ex: null, reports: [],
  q: 'What does the <code>grep -i</code> flag do, and why?', a: 'Ignores case', gl: [['grep', 'Searches lines'], ['why', 'Think of case']], next: ['1m', '6m', '10m', '4d'], ...o });

test('first-try badge and unstuck nudge', { skip: !chromium && 'Playwright is not installed' }, async (t) => {
  const srv = await serve(), url = `http://localhost:${srv.address().port}/`;
  const browser = await chromium.launch();
  t.after(async () => { await browser.close(); srv.close(); });
  const ctx = await browser.newContext({ viewport: { width: 320, height: 568 } });
  // a computer that's never there: everything below happens with Anki out of reach
  await ctx.addInitScript(() => { if (!localStorage.getItem('fc.cfg')) localStorage.setItem('fc.cfg', JSON.stringify({ url: 'http://localhost:1', source: 'anki', v: 3, sound: false, autoEx: 'never' })); });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url); await page.waitForFunction(() => typeof Nudge !== 'undefined' && typeof Search !== 'undefined');
  await page.waitForTimeout(500);
  const deal = (cards) => page.evaluate((cards) => {
    closeSheet(); localStorage.removeItem('fc.firstTry');
    deck = cards; queue = []; history = []; cur = null; practice = null; combo = 0; total = cards.length; LS.set('hinted', true); render(true);
  }, cards);
  // answers the card on screen, then brings the same card straight back round
  const grade = (ease) => page.evaluate((ease) => { reveal(); const id = cur.id; answer(ease, 'up'); deck.forEach((c) => { c.notBefore = 0; }); return id; }, ease);
  const again = (id) => page.evaluate((id) => { cur = deck.find((c) => c.id === id); render(); return curEl.querySelectorAll('.foot .ft').length; }, id);
  const badge = () => page.evaluate(() => curEl.querySelectorAll('.foot .ft').length);

  await t.test('right first time: marked the next time only', async () => {
    await deal([card(1), card(2)]);
    assert.equal(await badge(), 0);
    const id = await grade(3);
    assert.equal(await again(id), 1);
    await grade(3);
    assert.equal(await page.evaluate((id) => id in LS.get('firstTry', {}), id), false);
  });

  await t.test('Again or Hard first time, or a card seen before, earns nothing', async () => {
    for (const ease of [1, 2]) {
      await deal([card(1), card(2)]);
      const id = await grade(ease); assert.equal(await again(id), 0);
      await grade(3); assert.deepEqual(await page.evaluate(() => LS.get('firstTry', {})), {});   // right on the second try is not the first
    }
    await deal([card(1, { isNew: false, reps: 9 }), card(2)]);
    await grade(3); assert.deepEqual(await page.evaluate(() => LS.get('firstTry', {})), {});
  });

  await t.test('undo takes it back, and gives it back', async () => {
    await deal([card(1), card(2)]);
    const id = await grade(3);
    await page.evaluate(() => undo()); assert.deepEqual(await page.evaluate(() => LS.get('firstTry', {})), {});
    await grade(3); await again(id); await grade(3); await page.evaluate(() => undo());
    assert.equal(await badge(), 1);
  });

  await t.test('practice neither shows nor uses it up; reviews done elsewhere retire it', async () => {
    await deal([card(1, { isNew: false, reps: 1 }), card(2)]);
    const r = await page.evaluate(() => {
      LS.set('firstTry', { 1: ankiDay() });
      const n = (c) => { const el = document.createElement('div'); el.innerHTML = '<div class="foot"></div>'; FirstTry.mark(el, c); return el.querySelectorAll('.ft').length; };
      const c = deck[0], out = [n(c)];
      practice = { stats: {} }; out.push(n(c)); practice = null;
      out.push(n({ ...c, reps: 2 })); return out;
    });
    assert.deepEqual(r, [1, 0, 0]);
  });

  await t.test('the nudge comes after 30 seconds of looking, once, and stops when it has helped', async () => {
    const stuck = () => page.evaluate(() => curEl.classList.contains('stuck'));
    const wait = (n) => page.evaluate((n) => { for (let i = 0; i < n; i++) Nudge.tick(); }, n);
    await deal([card(1), card(2)]);
    await wait(20); assert.equal(await stuck(), false);
    await page.evaluate(() => { $('#ex').hidden = false; }); await wait(60); assert.equal(await stuck(), false);   // a sheet over the card
    await page.evaluate(() => { $('#ex').hidden = true; }); await wait(12); assert.equal(await stuck(), true);
    await page.evaluate(() => render()); await wait(1); assert.equal(await stuck(), true);   // a background refresh redraws the card
    await page.locator('.card:not(.next) .q .gl').first().click();
    assert.ok(await page.locator('#gloss').isVisible()); assert.equal(await stuck(), false);
    await wait(60); assert.equal(await stuck(), false);
    await page.evaluate(() => { Interact.hideNote(); reveal(); answer(3, 'up'); });
    assert.equal(await stuck(), false); await wait(31); assert.equal(await stuck(), true);   // the next card has its own clock
    await page.evaluate(() => reveal()); await wait(1); assert.equal(await stuck(), false);
  });

  await t.test('every theme: the badge fits the footer, and the nudge moves nothing', async () => {
    await deal([card(1, { isNew: false, learn: true }), card(2)]);
    await page.evaluate(() => { LS.set('firstTry', { 1: ankiDay(), 2: ankiDay() }); });
    for (const theme of THEMES) for (const [width, height] of [[320, 568], [390, 844], [667, 375]]) {
      await page.setViewportSize({ width, height });
      const r = await page.evaluate(async (theme) => {
        applyTheme(theme); await document.fonts.ready; curEl = null; render();
        const box = () => { const b = curEl.querySelector('.q').getBoundingClientRect(); return [b.width, b.height]; };
        const before = box(), g = curEl.querySelector('.q .gl'), plain = getComputedStyle(g).textShadow;
        curEl.classList.add('stuck');
        const after = box(), lit = getComputedStyle(g).animationName !== 'none' && plain !== undefined;
        const f = curEl.querySelector('.foot').getBoundingClientRect(), m = curEl.querySelector('.ft').getBoundingClientRect(), tag = curEl.querySelector('.tag').getBoundingClientRect();
        return { same: before.join() === after.join(), lit, inside: m.left >= f.left && m.top >= f.top - 1 && m.bottom <= f.bottom + 1, gap: tag.left - m.right, tag: tag.width, size: m.height, gone: (curEl.classList.add('revealed'), revealedUI(curEl, cur), curEl.querySelector('.ft').offsetWidth === 0), wide: document.documentElement.scrollWidth > innerWidth };
      }, theme);
      const at = `${theme} ${width}x${height} ${JSON.stringify(r)}`;
      assert.ok(r.same && r.lit && r.inside && r.gone && !r.wide, at); assert.ok(r.gap >= 3 && r.tag > 20 && r.size <= 20, at);
    }
    await page.setViewportSize({ width: 320, height: 568 });
  });

  await t.test('works fully offline, after closing the app', async () => {
    await deal([card(1), card(2)]);
    const id = await grade(3);
    await page.evaluate(() => { lastAnswerAt = 0; persist(); return navigator.serviceWorker.ready; }); await page.waitForTimeout(500); await page.reload(); await page.waitForTimeout(500);
    await ctx.setOffline(true); srv.close(); srv.closeAllConnections();   // the server is really gone
    await page.reload(); await page.waitForFunction(() => typeof Nudge !== 'undefined' && deck.length);
    assert.equal(await again(id), 1);
  });
  assert.deepEqual(errors, []);
});
