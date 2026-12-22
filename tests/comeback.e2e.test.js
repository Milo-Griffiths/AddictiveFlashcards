// Browser test: the comeback flourish (comeback.js). Run: node --test tests/*.test.js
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

test('comeback cards', { skip: !chromium && 'Playwright is not installed' }, async (t) => {
  const srv = await serve(), url = `http://localhost:${srv.address().port}/`;
  const browser = await chromium.launch();
  t.after(async () => { await browser.close(); srv.close(); });
  const ctx = await browser.newContext({ viewport: { width: 320, height: 568 } });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  // the demo's cards, but saved like a real deck's
  const ready = async () => {
    await page.waitForFunction(() => typeof Comeback !== 'undefined' && typeof startDemo === 'function');
    await page.evaluate(() => { startDemo(); LS.set('hinted', true); });
    await page.waitForTimeout(600);
    await page.evaluate(() => { cfg.demo = false; if (!$('#sheet').hidden) closeSheet(); });
  };
  // answers the card on screen after giving it a history; says whether the flourish showed and what was remembered
  const go = (o, ease = 3) => page.evaluate(([o, ease]) => {
    Comeback.clear(); Object.assign(cur, o); const id = cur.id; reveal(); answer(ease, 'up');
    return [!!document.querySelector('#comeback'), LS.get('comebacks', {})[id] || 0];
  }, [o, ease]);
  await page.goto(url); await ready();

  await t.test('only a card often missed and now right after days away', async () => {
    const r = await page.evaluate(() => {
      const f = (o, ease = 3, seen = {}) => Comeback.of({ id: 7, lapses: 4, ivl: 9, ...o }, ease, seen);
      return [f({}), f({}, 4), f({}, 2), f({}, 1), f({ lapses: 2 }), f({ ivl: 3 }), f({ learn: true }), f({ relearn: true }), f({ isNew: true }),
        f({ ivl: 1, gap: 6 }), f({}, 3, { 7: 4 }), f({ lapses: 6 }, 3, { 7: 4 }), f({ lapses: 7 }, 3, { 7: 4 }), Comeback.of({ id: 1 }, 3, {})];
    });
    assert.deepEqual(r, [4, 4, 0, 0, 0, 0, 0, 0, 0, 4, 0, 0, 7, 0]);
  });

  await t.test('shows once, and undo takes it back', async () => {
    assert.deepEqual(await go({ lapses: 5, ivl: 9 }), [true, 5]);
    const id = await page.evaluate(() => { undo(); return cur.id; });
    assert.deepEqual(await page.evaluate((id) => [!!document.querySelector('#comeback'), id in LS.get('comebacks', {})], id), [false, false]);
    assert.deepEqual(await go({}), [true, 5]);
    await page.waitForTimeout(2600);
    assert.equal(await page.evaluate(() => !!document.querySelector('#comeback')), false);   // gone by itself
    assert.deepEqual(await go({ id, lapses: 5, ivl: 20 }), [false, 5]);
    assert.deepEqual(await go({ lapses: 5, ivl: 9 }, 1), [false, 0]);
  });

  await t.test('not in practice, nor with the setting off; the demo leaves nothing behind', async () => {
    assert.deepEqual(await page.evaluate(() => {
      const card = { ...cur, id: 901, lapses: 5, ivl: 9 }, out = [];
      beginPractice([card, { ...card, id: 902 }], { topics: [], mode: 'random' }, true); render(true);
      Comeback.clear(); reveal(); answer(3, 'up'); out.push(!!document.querySelector('#comeback')); endPractice(); render(true); return out;
    }), [false]);
    await page.evaluate(() => { cfg.streakFx = false; });
    assert.deepEqual(await go({ lapses: 5, ivl: 9 }), [false, 0]);
    await page.evaluate(() => { cfg.streakFx = true; cfg.demo = true; });
    assert.deepEqual(await go({ lapses: 5, ivl: 9 }), [true, 0]);
    await page.evaluate(() => { cfg.demo = false; });
  });

  await t.test('every theme: its own look, on screen, and never in the way of a tap', async () => {
    const looks = new Set();
    for (const theme of THEMES) for (const [width, height] of [[320, 568], [390, 844], [667, 375], [1280, 800]]) {
      await page.setViewportSize({ width, height });
      const r = await page.evaluate(async (theme) => {
        applyTheme(theme); render(true); Comeback.play(9); await document.fonts.ready;
        const el = document.querySelector('#comeback'); el.getAnimations({ subtree: true }).forEach((a) => a.finish());
        const b = el.getBoundingClientRect(), kids = [...el.children].map((k) => k.getBoundingClientRect());
        const hit = document.elementFromPoint(b.left + b.width / 2, b.top + 4);
        return { l: b.left, r: b.right, b: b.bottom, w: innerWidth, h: innerHeight, inside: kids.every((k) => k.left >= b.left && k.right <= b.right + 1), tap: !el.contains(hit), html: el.innerHTML + getComputedStyle(el).backgroundColor + getComputedStyle(el).fontFamily };
      }, theme);
      const at = `${theme} ${width}x${height} ${r.l}-${r.r}`;
      assert.ok(r.l >= 4 && r.r <= r.w - 4 && r.b <= r.h, at); assert.ok(r.inside, at); assert.ok(r.tap, at);
      if (width === 320) looks.add(r.html);
    }
    assert.equal(looks.size, THEMES.length);
    assert.deepEqual(await page.evaluate(() => Comeback.themes), THEMES);
    await page.setViewportSize({ width: 320, height: 568 });
  });

  await t.test('works fully offline, and still remembers', async () => {
    const before = await page.evaluate(() => LS.get('comebacks', {}));
    await page.evaluate(() => navigator.serviceWorker.ready); await page.reload(); await page.waitForTimeout(500);
    await ctx.setOffline(true); srv.close(); srv.closeAllConnections();   // the server is really gone
    await page.reload(); await ready();
    assert.deepEqual(await page.evaluate(() => LS.get('comebacks', {})), before);
    assert.deepEqual(await go({ id: 950, lapses: 3, ivl: 4 }), [true, 3]);
    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('#comeback')).position), 'fixed');   // styled offline too
    await ctx.setOffline(false);
  });
  assert.deepEqual(errors, []);
});
