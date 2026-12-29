// Opening the app from cold with nothing reachable, and studying for two days, against real Anki.
// Run: node --test tests/offline-cold.e2e.test.js (same setup as mirror-anki.e2e.test.js; skipped without it)
// The service worker is on, so the app itself has to come from the phone. Three kinds of "offline":
//   down: no signal, everything fails at once; asleep: the internet works, the computer never answers;
//   weak: one bar of signal, nothing at all ever answers.
// The app is closed and opened again, every button used, then Anki comes back and must have every answer once.
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

let chromium = null;
try { ({ chromium } = require('playwright')); } catch {}
const { PY, NEW, OLD, FAKETIME, DAY, START, harness, BUILD, STATE } = require('./anki/lib.js');
const skip = !chromium || !PY || !NEW || !FAKETIME ? 'needs Playwright, ANKI_PY, ANKI_CONNECT and libfaketime' : false;
const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };

// a server that can be up, down (drops the connection) or silent (never answers)
function switchable(handle) {
  const s = { mode: 'up' };
  const srv = http.createServer((q, r) => (s.mode === 'up' ? handle(q, r) : s.mode === 'down' ? q.socket.destroy() : undefined));
  return new Promise((ok) => srv.listen(0, '127.0.0.1', () => ok(Object.assign(s, { url: `http://127.0.0.1:${srv.address().port}`, stop: () => { srv.closeAllConnections(); srv.close(); } }))));
}

async function run(t, { net, mirror, old = false }) {
  const A = await harness(old ? OLD : NEW, old);
  const app = await switchable((q, r) => {
    const f = path.join(ROOT, decodeURIComponent(new URL(q.url, 'http://x').pathname).replace(/\/$/, '/index.html'));
    if (!f.startsWith(ROOT) || !fs.existsSync(f)) { r.writeHead(404); return r.end(); }
    r.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r);
  });
  const anki = await switchable((q, r) => { const p = http.request(A.url + q.url, { method: q.method, headers: q.headers }, (x) => { r.writeHead(x.statusCode, x.headers); x.pipe(r); }); p.on('error', () => r.destroy()); q.pipe(p); });
  const browser = await chromium.launch(), ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, timezoneId: 'UTC' });
  t.after(async () => { await browser.close(); app.stop(); anki.stop(); A.stop(); });
  const cids = await A.ctl(BUILD(true, path.join(os.tmpdir(), `fc-clock-${new URL(A.url).port}`)));
  const rows = (await A.ctl(STATE(cids)));
  const errors = []; let now = START;
  await ctx.addInitScript(([url, mirror]) => {
    if (!localStorage.getItem('fc.cfg')) localStorage.setItem('fc.cfg', JSON.stringify({ url, source: 'anki', deck: 'Course', mirror, sound: false, haptics: false, streakFx: false, autoEx: 'off', ankiweb: false }));
  }, [anki.url, mirror]);
  const open = async () => { const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(String(e))); await p.clock.setFixedTime(now); await p.goto(app.url + '/', { waitUntil: 'commit' }); return p; };
  A.setTime(now);
  let page = await open();
  await page.waitForFunction((m) => typeof syncing !== 'undefined' && !syncing && deck.length > 0 && (!m || mirrorReady), mirror, { timeout: 60000 });
  await page.evaluate(() => navigator.serviceWorker.ready); await page.waitForFunction(async () => (await caches.keys()).length === 1);
  await page.waitForTimeout(500);

  anki.mode = net === 'down' ? 'down' : 'silent'; app.mode = net === 'down' ? 'down' : net === 'weak' ? 'silent' : 'up';
  const log = [], given = {};   // card id -> how many answers
  for (let day = 0; day < 2; day++) {
    now = START + day * DAY;
    await page.close();
    const t0 = Date.now(); page = await open();
    await page.waitForFunction(() => typeof cur !== 'undefined' && !!cur, null, { timeout: 60000 });
    const took = Date.now() - t0;
    if (process.env.COLD_DEBUG) console.log(net, mirror, 'day', day, 'first card after', took, 'ms');
    assert.ok(took < 6000, `a card on screen quickly (${took} ms)`);
    await page.evaluate(() => { warm = { left: 0, at: Date.now() }; });
    // through the real buttons: flip, then answer
    for (let i = 0; i < 80; i++) {
      now += 40e3; await page.clock.setFixedTime(now);
      const c = await page.evaluate(() => {
        if (!cur) { render(true); }
        if (!cur) return null;
        const x = { id: cur.id, echo: !!cur.echo, repeat: !!cur.repeat };
        if (!curEl.classList.contains('revealed')) reveal();
        return x;
      });
      if (!c) { const more = await page.evaluate(() => view().length); if (!more || i > 60) break; now += 11 * 60e3; continue; }
      const ease = i % 7 === 3 ? 1 : 3;
      await page.evaluate((e) => answer(e), ease);
      log.push([c.id, now, ease, c.echo, c.repeat]); if (!c.echo) given[c.id] = (given[c.id] || 0) + 1;
      if (i === 2) { await page.evaluate(() => undo()); given[c.id]--; }
    }
    // killed as it closes: the answers are saved in the copy, but the app dies before they leave the queue
    if (mirror) await page.evaluate(async () => {
      const q = structuredClone(queue); await flush(true); await new Promise((r) => setTimeout(r, 300));
      queue = q; await IDB.set('queue', q); IDB.set = async () => {}; window.flushNow = async () => {};
    });
    // nothing about the app needs a connection
    await page.evaluate(() => openSheet()); assert.equal(await page.isVisible('#sheet'), true); await page.evaluate(() => closeSheet());
    await page.evaluate(() => openStats()); await page.waitForTimeout(300); await page.evaluate(() => closeSheet());
    now += 60e3; await page.clock.setFixedTime(now); await page.waitForTimeout(1200);
  }
  assert.ok(Object.values(given).filter(Boolean).length >= 8, `studied ${Object.keys(given).length} cards`);
  // killed mid-session, then opened again with Anki back
  await page.waitForTimeout(1500); await page.close();
  anki.mode = app.mode = 'up'; now += 3600e3; A.setTime(now);
  page = await open();
  await page.waitForFunction((at) => typeof syncing !== 'undefined' && !syncing && syncedAt >= at && !syncErr && !queue.length && !mirrorWaiting, now, { timeout: 60000 });
  const after = await A.ctl(STATE(cids)), bad = [];
  for (const cid of cids) {
    const sent = after[cid].rows.length - rows[cid].rows.length - after[cid].rows.slice(rows[cid].rows.length).filter((z) => z[6] === 4 && z[1] === 0).length, want = given[cid] || 0;
    // (without the whole deck on the phone only a card's first answers of a day can be sent: see README, Offline repeats)
    if (mirror ? sent !== want : (want > 0) !== (sent > 0)) bad.push(`${cid}: ${want} given, ${sent} in Anki`);
  }
  if (bad.length && process.env.COLD_DEBUG) { const x = +bad[0].split(':')[0]; console.log('ROWS', x, JSON.stringify(after[x].rows.slice(rows[x].rows.length)), 'GIVEN', JSON.stringify(log.filter((l) => l[0] === x))); }
  assert.deepEqual(bad, []);
  if (mirror) assert.ok((await page.evaluate(() => $('#status .st').textContent)).indexOf('↑') < 0);
  assert.deepEqual(errors, []);
}
for (const net of ['down', 'asleep', 'weak']) for (const mirror of [true, false]) {
  test(`opened from cold, ${net}, ${mirror ? 'whole deck' : 'days ahead'}`, { skip, timeout: 150000 }, (t) => run(t, { net, mirror }));
}

test('scripts that arrive slowly: the card waits for them', { skip: !chromium && 'Playwright is not installed' }, async (t) => {
  const app = await switchable((q, r) => {
    const f = path.join(ROOT, decodeURIComponent(new URL(q.url, 'http://x').pathname).replace(/\/$/, '/index.html'));
    if (!fs.existsSync(f)) { r.writeHead(404); return r.end(); }
    setTimeout(() => { r.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r); }, slow && f.endsWith('read.js') ? 1500 : 0);
  });
  let slow = false;
  const browser = await chromium.launch(), ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' }), page = await ctx.newPage(), errors = [];
  t.after(async () => { await browser.close(); app.stop(); });
  page.on('pageerror', (e) => errors.push(e.message));
  await ctx.addInitScript(() => localStorage.setItem('fc.cfg', JSON.stringify({ url: 'http://127.0.0.1:9', source: 'anki', sound: false })));
  await page.goto(app.url + '/');
  await page.evaluate(() => IDB.set('deck', [{ id: 1, note: 1, q: 'front', a: 'back', tags: [], deck: 'D' }]));
  slow = true; await page.reload();
  await page.waitForFunction(() => cur && curEl && /front/.test(curEl.textContent));
  assert.deepEqual(errors, []);
});
