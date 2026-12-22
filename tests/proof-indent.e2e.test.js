// Browser tests for setting out numbered proofs with indented scopes (proofList in app.js). Run: node --test tests/*.test.js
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
test('numbered proofs are indented by assumption scope', { skip: !chromium && 'Playwright is not installed' }, async (t) => {
  const srv = await serve(), url = `http://localhost:${srv.address().port}/`;
  const browser = await chromium.launch();
  t.after(async () => { await browser.close(); srv.close(); });
  const ctx = await browser.newContext({ viewport: { width: 320, height: 640 }, serviceWorkers: 'block' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url);
  await page.waitForFunction(() => typeof proofList === 'function');
  // each proof's lines as "depth|text", and what is left around them
  const run = (html) => page.evaluate((html) => {
    const d = document.createElement('div'); d.innerHTML = html; proofList(d);
    const lines = [...d.querySelectorAll('ol.pf li')].map((l) => l.style.getPropertyValue('--in') + '|' + l.textContent.replaceAll('\u00a0', ' '));
    for (const o of d.querySelectorAll('ol.pf')) o.replaceWith('[proof]');
    return { lines, rest: d.innerHTML };
  }, html);
  const depths = async (...ls) => (await run(ls.map((l, i) => `${i + 1} ${l}`).join('<br>'))).lines.map((l) => l.split('|')[0]).join('');

  await t.test('¬ introduction: the discharged assumption is indented, the premise is not', async () => {
    const r = await run('To prove ¬φ, assume φ, and conclude ¬φ.<br><br>Formal Example:<br>1 Assume p<br>2 Assume ¬p<br>3 ⊥ by ¬ elimination on 1, 2<br>4 ¬¬p by ¬ introduction on 2, 3');
    assert.deepEqual(r.lines, ['0|1 Assume p', '1|2 Assume ¬p', '1|3 ⊥ by ¬ elimination on 1, 2', '0|4 ¬¬p by ¬ introduction on 2, 3']);
    assert.equal(r.rest, 'To prove ¬φ, assume φ, and conclude ¬φ.<br><br>Formal Example:<br>[proof]');
  });
  await t.test('nested scopes', async () => {
    assert.equal(await depths('Assume p', 'Assume q', 'p ∧ q by ∧ introduction on 1, 2', 'q ⇒ (p ∧ q) by ⇒ introduction on 2, 3', 'p ⇒ (q ⇒ (p ∧ q)) by ⇒ introduction on 1, 4'), '12210');
    assert.equal(await depths('Assume p', 'Assume q', 'q ⇒ p by ⇒I 2, 1', 'p ⇒ q ⇒ p by ⇒I 1-3'), '1210');
  });
  await t.test('∨ elimination: the two cases sit side by side', async () => {
    const cases = (cite) => depths('p ∨ q', 'Assume p', 'q ∨ p by ∨ introduction on 2', 'Assume q', 'q ∨ p by ∨ introduction on 4', `q ∨ p by ∨ elimination on ${cite}`);
    for (const c of ['1, 2, 3, 4, 5', '1, 2-3, 4–5', '1, 3, 5']) assert.equal(await cases(c), '011110', c);
    // the same when the disjunction is itself an assumption that is discharged later
    assert.equal(await depths('Assume p ∨ q', 'Assume p', 'q ∨ p by ∨I 2', 'Assume q', 'q ∨ p by ∨I 4', 'q ∨ p by ∨E 1, 2-3, 4-5', '(p ∨ q) ⇒ (q ∨ p) by ⇒I 1-6'), '1222210');
    // from two implications, whose assumptions are already discharged
    assert.equal(await depths('Assume p ∨ q', 'Assume p', 'r by ⇒E 1, 2', 'p ⇒ r by ⇒I 2, 3', 'Assume q', 'r by ⇒E 1, 5', 'q ⇒ r by ⇒I 5, 6', 'r by ∨ elimination on 1, 4, 7'), '01101100');
  });
  await t.test('∃ elimination, ∀ introduction and proof by contradiction', async () => {
    assert.equal(await depths('∃x. P(x)', 'Assume P(a)', '∃y. P(y) by ∃ introduction on 2', '∃y. P(y) by ∃ elimination on 1, 2, 3'), '0110');
    assert.equal(await depths('∀x. P(x)', 'Let a be arbitrary', 'P(a) by ∀ elimination on 1', '∀y. P(y) by ∀ introduction on 2, 3'), '0110');
    assert.equal(await depths('¬¬p', 'Assume ¬p', '⊥ by ¬E 1, 2', 'p by contradiction on 2, 3'), '0110');
  });
  await t.test('premises only, or no discharge: lined up, not indented', async () => {
    assert.equal(await depths('Assume p ⇒ q', 'Assume p', 'q by ⇒ elimination on 1, 2'), '000');
    assert.equal(await depths('Assume p', '¬¬p by ¬¬ introduction on 1'), '00');
  });
  await t.test('lines saved as <div>s, with dots, or numbered in bold', async () => {
    const want = ['1|1. Assume p', '0|2. p ⇒ p by ⇒ introduction on 1'];
    assert.deepEqual((await run('<div>1. Assume p</div><div>2. p ⇒ p by ⇒ introduction on 1<br></div>')).lines, want);
    assert.deepEqual((await run('Proof<div>1. Assume p<br>2. p ⇒ p by ⇒ introduction on 1</div>')).lines, want);
    assert.deepEqual((await run('<b>1.</b> Assume <i>p</i><br><b>2.</b>&nbsp;p ⇒ p by ⇒ introduction on 1')).lines, want);
  });
  await t.test('other numbered lines are left exactly as they are', async () => {
    for (const h of ['1 Prove S(0)<br>2 Assume S(k)<br>3 Prove S(k + 1)', '1 ∀e. P(e)<br>2 ∃i. i &gt; 3', '1 apple<br>2 pears', 'Assume p<br>p by ∧ elimination on 1',
      '<pre>1 Assume p\n2 p ⇒ p by ⇒ introduction on 1</pre>', '2 Assume p<br>3 p ⇒ p by ⇒ introduction on 2', '<ol><li>Assume p</li><li>⇒ introduction on 1</li></ol>']) {
      const r = await run(h); assert.deepEqual(r.lines, [], h);
    }
  });

  assert.deepEqual(errors, []);
});
