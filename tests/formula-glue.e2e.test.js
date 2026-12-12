// Browser tests for keeping formulas in running text whole (glueFormulas in app.js). Run: node --test tests/*.test.js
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
test('formulas break at their loosest operator', { skip: !chromium && 'Playwright is not installed' }, async (t) => {
  const srv = await serve(), url = `http://localhost:${srv.address().port}/`;
  const browser = await chromium.launch();
  t.after(async () => { await browser.close(); srv.close(); });
  const ctx = await browser.newContext({ viewport: { width: 320, height: 640 }, serviceWorkers: 'block' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url);
  await page.waitForFunction(() => typeof formatMath === 'function');
  const nb = (s) => s.replaceAll(' ', ' ');
  // the whole formulas (.mf), the sides that may not break inside (.ms) and the kept-whole groups (plain .mnb)
  const glue = (html) => page.evaluate((html) => {
    const d = document.createElement('div'); d.innerHTML = html; document.body.append(d); formatMath(d);
    const t = (sel) => [...d.querySelectorAll(sel)].map((g) => g.textContent);
    const r = { mf: t('.mf'), ms: t('.ms'), mnb: t('.mnb:not(.mf):not(.ms)') }; d.remove(); return r;
  }, html);

  await t.test('P(S ∪ T) = P(S) + P(T) − P(S ∩ T): the right side stays whole', async () => {
    const r = await glue('P(S ∪ T) = P(S) + P(T) − P(S ∩ T)');
    assert.deepEqual(r.mf.map(nb), ['P(S ∪ T) = P(S) + P(T) − P(S ∩ T)']);
    assert.deepEqual(r.ms.map(nb), ['P(S) + P(T) − P(S ∩ T)']);
    assert.deepEqual(r.mnb.map(nb), ['P(S ∪ T)', 'P(S ∩ T)']);
  });

  await t.test('∨ splits before ∈, and the formula starts at the bracket', async () => {
    const r = await glue('∀e. (e ∈ ⋃ Aᵢ ↔ e ∈ A₁ ∨ … ∨ e ∈ Aₙ)');
    assert.equal(nb(r.mf[0]), 'e ∈ ⋃ Aᵢ ↔ e ∈ A₁ ∨ … ∨ e ∈ Aₙ');
    assert.ok(r.ms.map(nb).includes('e ∈ A₁'), r.ms.join(' | '));
  });

  await t.test('a sum with Σ is one formula', async () => {
    const r = await glue('x × y = Σ yᵢ · x · 2ⁱ.');
    assert.equal(r.mf.length, 1);
    assert.equal(nb(r.mf[0]), 'x × y = Σ yᵢ · x · 2ⁱ.');
  });

  await t.test('prose in front is left out', async () => {
    const r = await glue('P(exactly 1 fish) = 0.3 + 0.2');
    assert.deepEqual(r.mf.map(nb), ['0.3 + 0.2']);
  });

  assert.deepEqual(errors, []);
});
