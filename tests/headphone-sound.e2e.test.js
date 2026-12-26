// Browser test: headphone sound (cfg.wide, SFX in app.js), rendered offline and measured. Run: node --test tests/*.test.js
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
const THEMES = ['classic', 'paper', 'print', 'terminal', 'graphite', 'chalk', 'blueprint', 'riso', 'letterpress', 'status', 'lcd', 'cork'];

test('headphone sound', { skip: !chromium && 'Playwright is not installed' }, async (t) => {
  const srv = await serve(), url = `http://localhost:${srv.address().port}/`;
  const browser = await chromium.launch();
  t.after(async () => { await browser.close(); srv.close(); });
  const ctx = await browser.newContext({ viewport: { width: 320, height: 568 }, serviceWorkers: 'block' });
  await ctx.addInitScript(() => {
    if (!localStorage.getItem('fc.cfg')) localStorage.setItem('fc.cfg', JSON.stringify({ url: 'http://localhost:1', source: 'anki', v: 3, sound: true, autoEx: 'never' }));
    // every context the app makes is an offline one, to be rendered by hear()
    window.AudioContext = class { constructor() { const o = new OfflineAudioContext(2, 44100 * 1.5, 44100); Object.defineProperty(o, 'state', { value: 'running' }); o.close = () => Promise.resolve(); window.made = o; return o; } };
  });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url); await page.waitForFunction(() => typeof SFX !== 'undefined' && typeof Search !== 'undefined'); await page.waitForTimeout(500);
  // plays a moment on its own: how much louder the right ear is than the left (dB), and the peak
  const hear = (wide, theme, name, ...a) => page.evaluate(async ([wide, theme, name, a]) => {
    cfg.wide = wide; dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));   // starts a fresh context
    SFX.theme(theme); SFX[name](...a);
    const b = await window.made.startRendering(), [L, R] = [b.getChannelData(0), b.getChannelData(1)];
    // (measured above 200 Hz: deep thumps are kept in the middle, and an ear can't place them anyway)
    const loud = (d) => { let sum = 0, lp = 0, lp2 = 0; for (const x of d) { lp += (x - lp) * 0.028; const y = x - lp; lp2 += (y - lp2) * 0.028; sum += (y - lp2) ** 2; } return sum; };
    let peak = 0; for (const d of [L, R]) for (const x of d) peak = Math.max(peak, Math.abs(x));
    return { side: 10 * Math.log10(loud(R) / loud(L)), peak };
  }, [wide, theme, name, a]);

  await t.test('a miss is on the left and an answer on the right, in every theme', async () => {
    for (const th of THEMES) {
      const miss = await hear(true, th, 'again'), good = await hear(true, th, 'good', 3, 2);
      t.diagnostic(`${th}: miss ${miss.side.toFixed(1)} dB, answer ${good.side.toFixed(1)} dB`);
      assert.ok(miss.side < -1, `${th}: miss at ${miss.side} dB`);
      assert.ok(good.side > 2, `${th}: answer at ${good.side} dB`);
      assert.ok(miss.peak < 1 && good.peak < 1, `${th}: clips`);
    }
  });
  await t.test('on speakers both stay in the middle', async () => {
    for (const name of ['again', 'good']) assert.ok(Math.abs((await hear(false, 'classic', name, 3, 2)).side) < 0.5);
  });
  await t.test('the switch saves, says so in the group line, and hides with Sound off', async () => {
    await page.evaluate(() => { cfg.wide = false; openSheet(); document.querySelector('#gFeel').open = true; });
    await page.locator('#sWide').check();
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('fc.cfg')).wide), true);
    await page.waitForFunction(() => /Headphones/.test(document.querySelector('#sumFeel').textContent));
    await page.locator('#sSound').uncheck();
    assert.equal(await page.locator('#sWideRow').isVisible(), false);
  });
  assert.deepEqual(errors, []);
});
