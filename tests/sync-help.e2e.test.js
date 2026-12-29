// Browser tests for the sync box, taps and the status bar's colour. Run: node --test tests/sync-help.e2e.test.js
// The last one, a download cut off half way, needs real Anki (see mirror-anki.e2e.test.js) and is skipped without it.
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

let chromium = null, devices = {};
try { ({ chromium, devices } = require('playwright')); } catch {}
const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
const { PY, NEW, OLD, FAKETIME, START, harness, BUILD } = require('./anki/lib.js');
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
const skip = !chromium && 'Playwright is not installed';
async function setUp(t, cfg, opts = {}) {
  const srv = await serve(), browser = await chromium.launch();
  t.after(async () => { await browser.close(); srv.close(); });
  const ctx = await browser.newContext({ ...devices['iPhone SE'], viewport: { width: 320, height: 568 }, serviceWorkers: 'block', timezoneId: 'UTC' });
  await ctx.addInitScript((c) => {
    delete Navigator.prototype.vibrate;   // how the app knows it's an iPhone
    if (c && !localStorage.getItem('fc.cfg')) localStorage.setItem('fc.cfg', JSON.stringify(c));
  }, cfg);
  const page = await ctx.newPage(), errors = []; page.on('pageerror', (e) => errors.push(e.message));
  if (opts.route) await page.route(cfg.url + '/**', opts.route);
  if (opts.before) await opts.before(page);
  await page.goto(`http://localhost:${srv.address().port}/`);
  return { page, ctx, errors };
}
const URL_ = 'https://mac.tail1.ts.net', CFG = { url: URL_, source: 'anki', mirror: true, sound: false, v: 3 };
const text = (page, s) => page.textContent(s);

test('a computer that never answers: says so, offers to start again, and the check names the step', { skip }, async (t) => {
  let mode = 'hang', asked = 0;
  const { page, errors } = await setUp(t, CFG, { route: (r) => { asked++; if (mode === 'hang') return; if (mode === 'down') return r.abort(); return r.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' }, body: '<html>hello</html>' }); } });
  await page.waitForFunction(() => syncing && Net.waiting() > 0);
  assert.equal(await page.isVisible('#load'), true);
  await page.waitForFunction(() => /Waiting for Anki/.test($('#load .ldLbl').textContent), null, { timeout: 12000 });
  await page.waitForFunction(() => /^No answer for 1\d s\. Wake your computer/.test($('#load .ldLbl').textContent), null, { timeout: 12000 });
  await page.click('#ldWhy');
  assert.equal(await page.isVisible('#sySync'), true); assert.equal(await page.isVisible('#sGroups'), false, 'only the sync box');
  assert.match(await text(page, '#syTitle'), /Syncing/);
  await page.waitForFunction(() => /Start again/.test($('#syGo').textContent) && !$('#syGo').disabled, null, { timeout: 25000 });
  // starting again gives up on the old request at once
  const n = asked; mode = 'down';
  await page.click('#syGo');
  await page.waitForFunction(() => !syncing && syncErr && syncErr.kind === 'network', null, { timeout: 15000 });
  assert.ok(asked > n);
  assert.match(await text(page, '#syTitle'), /Couldn't sync/); assert.match(await page.waitForFunction(() => syncErr.why === 'no') && await text(page, '#syTxt'), /Couldn't find your computer.*Tailscale.*by itself/);
  // the check stops at the step that fails and says what to do
  await page.click('#syChk'); await page.waitForSelector('#syList .bad');
  assert.match(await text(page, '#syList .bad'), /Couldn't find your computer.*Tailscale/);
  mode = 'web';
  await page.click('#syChk'); await page.waitForFunction(() => /isn't answering/.test(($('#syList .bad') || {}).textContent || ''));
  // the log can be read and copied, and holds nothing private
  await page.click('#syMore summary'); await page.waitForFunction(() => /sync failed/.test($('#syLog').textContent));
  const log = await text(page, '#syLog');
  assert.match(log, /collection\.get/); assert.doesNotMatch(log, /mac\.tail1/);
  // closing it: the empty screen says so instead of "All caught up"
  await page.click('#syAll'); assert.equal(await page.isVisible('#sGroups'), true);
  await page.click('#sClose'); await page.waitForTimeout(600);
  assert.equal(await page.isVisible('#doneFail'), true); assert.match(await text(page, '#done .big'), /No cards here yet/);
  assert.deepEqual(errors, []);
});

test('says if the computer is asleep or Anki is shut, and syncs by itself once Anki is back', { skip }, async (t) => {
  let mode = 'shut';
  const cors = { 'access-control-allow-origin': '*' };
  const { page, errors } = await setUp(t, { ...CFG, mirror: false }, { route: (r) => {
    const get = r.request().method() === 'GET';
    if (mode === 'shut') return get ? r.fulfill({ status: 502, body: '' }) : r.abort();   // what Tailscale does with Anki shut
    if (mode === 'asleep') return get ? undefined : r.abort();
    const q = JSON.parse(r.request().postData()), one = (a) => ({ result: a.action === 'version' ? 6 : a.action === 'getNumCardsReviewedToday' ? 0 : a.action === 'getDeckConfig' ? null : a.action === 'getReviewsOfCards' ? {} : [], error: null });
    return r.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify(q.action === 'multi' ? { result: q.params.actions.map(one), error: null } : one(q)) });
  } });
  await page.waitForFunction(() => !syncing && syncErr && syncErr.why === 'yes', null, { timeout: 15000 });
  await page.waitForFunction(() => /Your computer is on, but Anki isn't answering\. Open Anki/.test($('#doneFailTxt').textContent) && !$('#done').hidden);
  mode = 'asleep';
  await page.evaluate(() => { sync(true, true); });
  await page.waitForFunction(() => !syncing && syncErr && syncErr.why === 'silent', null, { timeout: 20000 });
  await page.waitForFunction(() => /probably asleep\. Wake it/.test($('#doneFailTxt').textContent));
  mode = 'up';                                                 // nobody taps anything
  await page.waitForFunction(() => !syncing && !syncErr && syncedAt, null, { timeout: 15000 });
  await page.waitForFunction(() => $('#doneFail').hidden && !$('#done').hidden);
  assert.deepEqual(errors, []);
});

test('taps: the header wins near its edge, and a press with no click still presses', { skip }, async (t) => {
  const { page, ctx, errors } = await setUp(t, null);
  const cdp = await ctx.newCDPSession(page);
  const tap = async (x, y, dx = 0) => {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    if (dx) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + dx, y }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };
  const at = (s) => page.evaluate((s) => { const r = document.querySelector(s).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, top: r.top, bottom: r.bottom }; }, s);
  await page.waitForFunction(() => !$('#sheet').hidden); await page.click('#sDemo'); await page.waitForFunction(() => cur && $('#sheet').hidden);
  await page.waitForTimeout(500);
  const gear = await at('#gear'), card = await at('#stage .card:not(.next)');
  for (const y of [gear.y, gear.bottom + 5, card.top - 2, card.top + 8]) {
    await tap(gear.x, y);
    await page.waitForFunction(() => !$('#sheet').hidden, null, { timeout: 2000 });
    assert.equal(await page.evaluate(() => curEl.classList.contains('revealed')), false, `a tap at ${y} doesn't flip the card`);
    await page.waitForTimeout(500); assert.equal(await page.isVisible('#sheet'), true, 'and it stays open');
    await page.evaluate(() => closeSheet()); await page.waitForTimeout(100);
  }
  await tap(160, 330); await page.waitForFunction(() => curEl.classList.contains('revealed'));
  await page.evaluate(() => { const b = [...deck].find((c) => c.ex); pin = b; cur = null; render(true); reveal(); });
  await page.waitForTimeout(600);
  const ex = await at('#stage .card.revealed .exb');
  await tap(ex.x, ex.y, 11);                                   // a finger that rolls a little
  await page.waitForFunction(() => !$('#ex').hidden, null, { timeout: 2000 });
  await page.evaluate(() => closeExplain(true));
  await page.evaluate(() => { window.opened = 0; new MutationObserver(() => { if (!$('#ex').hidden) opened++; }).observe($('#ex'), { attributes: true, attributeFilter: ['hidden'] }); });
  // iOS sending no click at all after the press: it still counts, once
  await page.evaluate(({ x, y }) => {
    const b = curEl.querySelector('.exb');
    for (const type of ['pointerdown', 'pointerup']) b.dispatchEvent(new PointerEvent(type, { bubbles: true, isPrimary: true, pointerId: 7, pointerType: 'touch', clientX: x, clientY: y }));
  }, ex);
  await page.waitForFunction(() => !$('#ex').hidden, null, { timeout: 2000 });
  assert.equal(await page.evaluate(() => opened), 1);
  assert.deepEqual(errors, []);
});

test('the status bar has the colour of the top of the page, whatever is open', { skip }, async (t) => {
  const { page, errors } = await setUp(t, null);
  await page.waitForFunction(() => !$('#sheet').hidden); await page.click('#sDemo'); await page.waitForFunction(() => cur && $('#sheet').hidden);
  const themes = await page.evaluate(() => Object.keys(THEMES)), bad = [];
  await page.setViewportSize({ width: 390, height: 844 });   // (tall enough that no sheet's own shadow reaches the top)
  for (const th of themes) {
    await page.evaluate((x) => applyTheme(x), th);
    for (const open of [[], ['ex'], ['sheet'], ['topics'], ['stats'], ['stats', 'ex'], ['report'], ['edit']]) {
      await page.evaluate((ids) => { for (const id of ['ex', 'sheet', 'topics', 'stats', 'report', 'edit']) document.getElementById(id).hidden = !ids.includes(id); }, open);
      await page.waitForTimeout(300);
      const want = await page.evaluate(() => getComputedStyle($('#sbar')).backgroundColor);
      const shot = await page.screenshot({ clip: { x: 0, y: 0, width: 320, height: 4 }, scale: 'css' });
      const got = await page.evaluate(async (b64) => {
        const i = new Image(); i.src = 'data:image/png;base64,' + b64; await i.decode();
        const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const g = c.getContext('2d'); g.drawImage(i, 0, 0);
        const d = g.getImageData(0, 0, i.width, i.height).data, s = [0, 0, 0]; for (let k = 0; k < d.length; k += 4) for (let j = 0; j < 3; j++) s[j] += d[k + j];
        return s.map((v) => v / (d.length / 4));
      }, shot.toString('base64'));
      const off = Math.max(...want.match(/\d+/g).slice(0, 3).map((v, k) => Math.abs(v - got[k])));
      if (off > 5) bad.push(`${th} [${open}] ${want} vs ${got.map(Math.round)}`);
    }
    await page.evaluate(() => { for (const id of ['ex', 'sheet', 'topics', 'stats', 'report', 'edit']) document.getElementById(id).hidden = true; });
  }
  assert.deepEqual(bad, []); assert.deepEqual(errors, []);
});

for (const old of [false, true]) test(`a whole-deck download cut off half way carries on: ${old ? 'old' : 'new'} AnkiConnect`, { skip: skip || (!PY || !NEW || !OLD || !FAKETIME ? 'needs real Anki' : false) }, async (t) => {
  const A = await harness(old ? OLD : NEW, old); t.after(() => A.stop());
  await A.ctl(BUILD(true, require('node:path').join(require('node:os').tmpdir(), `fc-clock-${new URL(A.url).port}`)));
  A.setTime(START);
  await A.ctl(`
d = col.decks.id('Course'); m = col.models.by_name('Basic')
for i in range(400):
    n = col.new_note(m); n['Front'] = 'more %d' % i; n['Back'] = 'b'; col.add_note(n, d)`);
  let left = 2, seen = [];
  const { page, errors } = await setUp(t, { ...CFG, url: A.url, deck: 'Course' }, {
    before: (p) => p.clock.setFixedTime(START),
    route: (r) => { const b = r.request().postData() || '', big = b.includes('getReviewsOfCards'); if (big) { if (left-- <= 0) return r.abort(); seen.push(b.match(/"cards":\[([^\]]*)\]/)[1].split(',')); } return r.continue(); } });
  await page.waitForFunction(() => syncErr && !syncing, null, { timeout: 40000 });
  const got = await page.evaluate(async () => (await Mirror.store.load()).cards.size);
  assert.equal(got, 200, 'what came is kept'); assert.equal(await page.evaluate(() => mirrorReady), false);
  left = 1e9; seen = [];
  await page.click('#status'); await page.waitForFunction(() => mirrorReady && !syncing && !syncErr, null, { timeout: 40000 });
  const all = await A.ctl('out = len(col.find_cards(\'deck:Course\'))');
  assert.equal(new Set(seen.flat()).size, all - 200, 'only the rest is asked for');
  assert.equal(await page.evaluate(async () => (await Mirror.store.load()).cards.size), all);
  assert.equal(await page.evaluate(async () => [...(await Mirror.store.load()).cards.values()].filter((c) => c.due == null).length), 0, 'every due day is known');
  assert.match(await text(page, '#syTitle'), /Up to date/);
  seen = []; await page.click('#syGo'); await page.waitForFunction(() => !syncing); assert.equal(seen.length, 0, 'nothing is downloaded twice');
  assert.deepEqual(errors, []);
});

// iOS fades its strip from the last colour it was given, so at any frame it shows the colour set the frame before:
// that has to be what the dimming makes of the header right then.
test('the status bar darkens and lightens in step with the dimming', { skip }, async (t) => {
  const { page, errors } = await setUp(t, null);
  await page.waitForFunction(() => !$('#sheet').hidden); await page.click('#sDemo'); await page.waitForFunction(() => cur && $('#sheet').hidden);
  await page.waitForTimeout(400);
  const film = (act) => page.evaluate(async (act) => {
    const num = (c) => c.match(/[\d.]+/g).map(Number), rows = [], base = num(getComputedStyle($('#sbar')).backgroundColor), t0 = performance.now();
    let given = base, pokes = 0; const m = new MutationObserver((l) => { pokes += l.length; }); m.observe(document.body.lastElementChild.tagName === 'I' ? document.body.lastElementChild : [...document.querySelectorAll('body > i')].pop(), { attributes: true, attributeFilter: ['style'] });
    const hdr = window.hdr || (window.hdr = base);   // the header with nothing open
    document.getElementById(act[0]).hidden = act[1];
    if (act[2]) document.getElementById(act[2]).hidden = false;
    while (performance.now() - t0 < 420) {
      await new Promise((r) => requestAnimationFrame(r));
      const l = [...document.querySelectorAll('.scrim, .dimout')].filter((s) => s.getClientRects().length).map((s) => { const c = getComputedStyle(s); return [num(c.backgroundColor), +c.opacity]; });
      const page = l.reduce((b, [c, o]) => b.slice(0, 3).map((v, i) => v + (c[i] - v) * (c[3] ?? 1) * o), hdr);
      rows.push({ t: Math.round(performance.now() - t0), page: page[0], strip: given[0], k: l.map((x) => +x[1].toFixed(2)).join() });
      given = num(getComputedStyle($('#sbar')).backgroundColor);
    }
    return { rows, pokes, left: document.querySelectorAll('.dimout').length };
  }, act);
  for (const th of ['paper', 'print']) {
    await page.evaluate((x) => { delete window.hdr; applyTheme(x); }, th); await page.waitForTimeout(100);
    for (const act of [['ex', false], ['ex', true], ['sheet', false], ['sheet', true, 'topics'], ['topics', true]]) {
      const { rows, pokes, left } = await film(act), off = rows.map((r) => Math.abs(r.page - r.strip)), swap = !!act[2];
      if (process.env.TINT_DEBUG) console.log(th, act.join(), 'worst', Math.max(...off).toFixed(1), 'pokes', pokes, JSON.stringify(rows.map((r) => [r.t, Math.round(r.page), Math.round(r.strip)])));
      assert.ok(off.reduce((x, y) => x + y, 0) / off.length < 1.5 && Math.max(...off) <= 14, `${th} ${act}: ${off.map(Math.round)} apart`);   // (a dropped frame on a busy machine is a step out for one frame)
      if (swap) assert.ok(Math.max(...rows.map((r) => r.page)) - Math.min(...rows.map((r) => r.page)) < 1, 'no flicker from one sheet to another');
      else { assert.ok(pokes >= 5, 'iOS is told at each step'); assert.ok(new Set(rows.map((r) => Math.round(r.page))).size >= 5, 'it fades'); }
      assert.equal(left, 0);
    }
  }
  assert.deepEqual(errors, []);
});
