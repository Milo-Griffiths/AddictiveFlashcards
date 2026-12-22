// Browser test: wear and tear (ambient.js) and Status's card names. Run: node --test tests/*.test.js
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

test('wear and tear, Status card names', { skip: !chromium && 'Playwright is not installed' }, async (t) => {
  const srv = await serve(), url = `http://localhost:${srv.address().port}/`;
  const browser = await chromium.launch();
  t.after(async () => { await browser.close(); srv.close(); });
  const ctx = await browser.newContext({ viewport: { width: 320, height: 568 }, serviceWorkers: 'block' });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url);
  await page.waitForFunction(() => document.readyState === 'complete' && typeof startDemo === 'function');

  await t.test('off by default, and turned off once where it was saved as on', async () => {
    assert.equal(await page.evaluate(() => cfg.wear), false);
    assert.equal(await page.evaluate(() => Ambient.wearOf({ reps: 999 })), 0);
    const reload = async (o) => {
      await page.evaluate((o) => LS.set('cfg', { ...cfg, ...o }), o);
      await page.reload();
      await page.waitForFunction(() => document.readyState === 'complete' && typeof startDemo === 'function');
      return page.evaluate(() => [cfg.wear, cfg.sound]);
    };
    assert.deepEqual(await reload({ v: 2, wear: true, sound: false }), [false, false]);
    assert.deepEqual(await reload({ wear: true }), [true, false]);   // turned on since: stays on
  });

  await t.test('each card wears with its own review count', async () => {
    assert.deepEqual(await page.evaluate(() => [0, 24, 25, 59, 60, 119, 120, 300].map((reps) => Ambient.wearOf({ reps }))), [0, 0, 1, 1, 2, 2, 3, 3]);
    assert.equal(await page.evaluate(() => { cfg.wear = false; const w = Ambient.wearOf({ reps: 999 }); cfg.wear = true; return w; }), 0);
  });

  await page.evaluate(() => { startDemo(); LS.set('hinted', true); });
  await page.waitForTimeout(600);
  await page.evaluate(() => { if (!$('#sheet').hidden) closeSheet(); });

  await t.test('the effects sit under the card and never catch a tap, in every theme', async () => {
    for (const theme of THEMES) {
      const r = await page.evaluate((theme) => {
        applyTheme(theme); Ambient.force(3); render();
        const rc = curEl.getBoundingClientRect(), hit = document.elementFromPoint(rc.left + rc.width / 2, rc.top + rc.height / 2);
        const layers = [...curEl.querySelectorAll('.wr')].map((e) => [getComputedStyle(e).zIndex, getComputedStyle(e).pointerEvents]);
        return { onCard: curEl.contains(hit) && !hit.matches('.wr'), layers, wide: document.documentElement.scrollWidth > innerWidth };
      }, theme);
      assert.ok(r.onCard, theme); assert.ok(!r.wide, theme);
      assert.deepEqual(r.layers, [['-1', 'none']], theme);
    }
    await page.evaluate(() => Ambient.force());
  });

  await t.test('a much-reviewed card carries its wear level', async () => {
    const lv = await page.evaluate(() => { applyTheme('cork'); Object.assign(cur, { reps: 130 }); render(); return curEl.dataset.wear; });
    assert.equal(lv, '3');
  });

  await t.test('a card carries its birthday mark on the day it turns one, clear of the words in every theme', async () => {
    const r = await page.evaluate(() => {
      const now = Date.now; const at = (s) => new Date(s).getTime(), on = (today, made, reps = 7) => { Date.now = () => at(today); try { return Ambient.birthday({ id: at(made), reps }); } finally { Date.now = now; } };
      return [on('2026-12-22T12:00', '2025-12-22T09:00'), on('2026-12-23T03:00', '2025-12-22T09:00'), on('2026-12-22T12:00', '2025-12-23T02:00'),
        on('2026-12-23T05:00', '2025-12-22T09:00'), on('2026-12-21T12:00', '2025-12-22T09:00'), on('2026-12-22T12:00', '2024-12-22T09:00'),
        on('2026-12-22T12:00', '2026-12-22T09:00'), on('2025-03-01T12:00', '2024-02-29T09:00'), on('2026-12-22T12:00', '2025-12-22T09:00', 0), Ambient.birthday({ id: 3, reps: 5 })];
    });
    assert.deepEqual(r, [7, 7, 7, 0, 0, 0, 0, 7, 0, 0]);       // the day runs from 4am, as Anki's does
    for (const theme of THEMES) {
      const bad = await page.evaluate(async (theme) => {
        const d = new Date(); d.setFullYear(d.getFullYear() - 1);
        Object.assign(cur, { id: +d, reps: 1234, q: 'A long question that fills the card from edge to edge. '.repeat(9) });
        applyTheme(theme); render(); await document.fonts.ready; fit(curEl);
        const m = curEl.querySelector('.bday'), b = m.getBoundingClientRect(), c = curEl.getBoundingClientRect(), g = document.createRange(), out = [];
        if (m.textContent !== 'seen 1234×' || getComputedStyle(m).pointerEvents !== 'none') out.push('mark');
        if (b.left < c.left || b.right > c.right) out.push('off the card');
        g.selectNodeContents(curEl.querySelector('.q'));
        const box = curEl.querySelector('.body').getBoundingClientRect();
        for (const t of g.getClientRects()) if (t.top < b.bottom - 1 && t.bottom > b.top && t.right > b.left && t.bottom > box.top) { out.push(`over the words (${Math.round(b.bottom - t.top)}px)`); break; }
        return out;
      }, theme);
      assert.deepEqual(bad, [], theme);
    }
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

  await t.test('Settings can turn it off', async () => {
    await page.evaluate(() => { openSheet(); openGroup('gLook'); });
    await page.locator('#sWear').scrollIntoViewIfNeeded();
    await page.click('#sWear');
    assert.deepEqual(await page.evaluate(() => [cfg.wear, 'wear' in curEl.dataset]), [false, false]);
  });
  assert.deepEqual(errors, []);
});
