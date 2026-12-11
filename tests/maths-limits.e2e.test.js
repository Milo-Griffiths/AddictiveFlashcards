// Browser tests for limits, sums and unions with bounds (formatMath in app.js). Run: node --test tests/*.test.js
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

test('limits, sums and unions', { skip: !chromium && 'Playwright is not installed' }, async (t) => {
  const srv = await serve(), url = `http://localhost:${srv.address().port}/`;
  const browser = await chromium.launch();
  t.after(async () => { await browser.close(); srv.close(); });
  const ctx = await browser.newContext({ viewport: { width: 320, height: 640 }, serviceWorkers: 'block' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url);
  await page.waitForFunction(() => typeof formatMath === 'function' && typeof Interact !== 'undefined');
  // the stacks in some HTML: [op, under, over] for each, and the text glued to each
  const stacks = (html, gl) => page.evaluate(([html, gl]) => {
    const d = document.createElement('div'); d.className = 'a'; d.style.width = '280px'; d.innerHTML = html;
    document.body.append(d); formatMath(d); if (gl) Interact.gloss(d, gl);
    const r = { lims: [...d.querySelectorAll('.lim')].map((l) => [...l.children].map((c) => c.textContent)),
      glued: [...d.querySelectorAll('.limg')].map((g) => g.textContent),
      split: [...d.querySelectorAll('.limg')].filter((g) => g.getClientRects().length > 1).length,
      gl: [...d.querySelectorAll('.gl')].map((g) => g.textContent), html: d.innerHTML };
    d.remove(); return r;
  }, [html, gl]);

  await t.test('lim with n→∞ under it, kept with its fraction', async () => {
    for (const h of ['frequency: limₙ→∞ e(n)/n, where e(n) is the number of times E occurs in n trials.',
      'frequency: lim<sub>n→∞</sub> e(n)/n, where e(n) is the number of times E occurs in n trials.',
      'frequency: lim_{n→∞} e(n)/n, where e(n) is the number of times E occurs in n trials.']) {
      const r = await stacks(h);
      assert.deepEqual(r.lims, [['lim', 'n→∞', '']], h);
      assert.equal(r.glued[0], 'lim' + 'n→∞' + ' e(n)/n,', h);
      assert.equal(r.split, 0, h);
    }
  });

  await t.test('Σ, ∏ and ⋃ with bounds as Unicode or HTML', async () => {
    assert.deepEqual((await stacks('Σᵢ₌₁ⁿ i = n(n + 1)/2')).lims, [['Σ', 'i=1', 'n']]);
    assert.deepEqual((await stacks('∏ᵢ₌₁ⁿ i = n!')).lims, [['∏', 'i=1', 'n']]);
    const r = await stacks('P(⋃<sub>i=1</sub><sup>∞</sup> E<sub>i</sub>) = Σ<sub>i=1</sub><sup>∞</sup> P(E<sub>i</sub>).');
    assert.deepEqual(r.lims, [['⋃', 'i=1', '∞'], ['Σ', 'i=1', '∞']]);
    assert.equal(r.split, 0);
  });

  await t.test('words and bare signs are left alone', async () => {
    assert.deepEqual((await stacks('its limiting relative frequency, and the limit lim of a sequence')).lims, []);
    assert.deepEqual((await stacks('Σ is the alphabet')).lims, []);
  });

  await t.test('a power with a fraction in it stays one superscript', async () => {
    const r = await stacks('2^(n/2) and (1 + x)^(1/x)');
    assert.equal(r.html.includes('class="frac"'), false);
    assert.equal((r.html.match(/<sup class="pw">/g) || []).length, 2);
  });

  await t.test('a note on ∪Eᵢ is one underlined piece across the subscript', async () => {
    const r = await stacks('P(∪E<sub>i</sub>) = Σ P(E<sub>i</sub>)', [['∪Ei', 'the union']]);
    assert.deepEqual(r.gl, ['∪Ei']);
  });

  await t.test('the probability space card: P( stays with ⋃, underline only under Eᵢ', async () => {
    const r = await stacks('P(⋃<sub>i=1</sub><sup>∞</sup> Eᵢ) = Σ<sub>i=1</sub><sup>∞</sup> P(Eᵢ).', [['⋃i=1∞ Eᵢ', 'the union']]);
    assert.equal(r.glued[0].startsWith('P(⋃'), true, r.glued[0]);
    assert.equal(r.glued[1], 'Σi=1∞\u00a0P(Eᵢ).');
    assert.deepEqual(r.gl, ['⋃', 'i=1', '∞', 'Eᵢ']);   // the stack's pieces (no underline there) and Eᵢ, without the space
  });

  assert.deepEqual(errors, []);
});
