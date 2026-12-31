// Browser test for Settings → Back up your progress: make a backup on one "install", restore it on a fresh one
// (new browser context = an app removed and added again) and check every schedule, answer, picture and setting
// came back. Run: node --test tests/*.test.js. Needs Playwright with a Chromium; skipped if it isn't installed.
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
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

// everything the app keeps, in a comparable shape (pictures as bytes)
const dump = (page) => page.evaluate(async () => {
  const ls = {}; for (const k of Object.keys(localStorage).sort()) if (k.startsWith('fc.') && k !== 'fc.backupAt') ls[k] = localStorage.getItem(k);
  const db = await Local.store.open(), t = db.transaction(['cards', 'notes', 'revlog', 'media', 'meta']);
  const get = (s, m) => new Promise((r) => { const q = t.objectStore(s)[m](); q.onsuccess = () => r(q.result); });
  const [cards, notes, revlog, meta, blobs] = await Promise.all([get('cards', 'getAll'), get('notes', 'getAll'), get('revlog', 'getAll'), get('meta', 'getAllKeys'), get('media', 'getAll')]);
  const media = [];
  for (const b of blobs) media.push([b.type, [...new Uint8Array(await b.arrayBuffer())].join(',')]);
  const kv = await new Promise((r) => { const o = indexedDB.open('flowcards', 1); o.onsuccess = () => { const s = o.result.transaction('kv').objectStore('kv'); const q = s.getAllKeys(); q.onsuccess = () => r(q.result.sort()); }; });
  return { ls, cards, notes, revlog, meta, media, kv };
});

test('back up on one install, restore on a fresh one', { skip: !chromium && 'Playwright is not installed' }, async (t) => {
  const srv = await serve(), url = `http://localhost:${srv.address().port}/`;
  const browser = await chromium.launch();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fc-backup-'));
  t.after(async () => { await browser.close(); srv.close(); fs.rmSync(tmp, { recursive: true, force: true }); });
  const open = async () => {
    const ctx = await browser.newContext({ viewport: { width: 375, height: 667 }, serviceWorkers: 'block', acceptDownloads: true, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' });
    const page = await ctx.newPage(), errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(url);
    await page.waitForFunction(() => typeof Backup !== 'undefined' && typeof sync === 'function');
    return { ctx, page, errors };
  };

  // the first install: a phone deck with a picture, some answers, a theme and a streak record
  const a = await open();
  await a.page.evaluate(async () => {
    cfg.source = 'phone'; cfg.theme = 'cork'; cfg.newLimit = 7; saveCfg();
    const M = { id: 1, name: 'Basic', type: 0, flds: ['Front', 'Back'], tmpls: [{ name: 'Card 1', qfmt: '{{Front}}', afmt: '{{FrontSide}}<hr id=answer>{{Back}}' }] };
    const notes = [], cards = [];
    for (let i = 1; i <= 12; i++) {
      notes.push({ id: i, guid: 'g' + i, mid: 1, tags: ['Topic::T'], flds: [`q${i}${i === 1 ? ' <img src="pic.png">' : ''}`, 'a' + i] });
      cards.push({ id: i, nid: i, did: 1, ord: 0, type: 0, queue: 0, due: i, ivl: 0, left: 0, reps: 0, lapses: 0, s: 0, d: 0, lr: 0, first: 0 });
    }
    const png = new Blob([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 255, 1, 2])], { type: 'image/png' });
    await Local.merge({ models: { 1: M }, decks: { 1: { id: 1, name: 'Test', conf: null } }, notes, cards, revlog: [], media: { 'pic.png': png } });
    await sync(true, true); if (!$('#sheet').hidden) closeSheet();
    for (const id of [1, 2, 3]) await Local.call('answerCards', { answers: [{ cardId: id, ease: 3 }] });
    LS.set('records', { best: 42 });
  });
  // what a sync goes on saving in the background once it's done (stats for the term just over, the map…) has to be in first
  await a.page.evaluate(() => persist());
  let before = await dump(a.page);
  for (let last = null; JSON.stringify(last) !== JSON.stringify(before);) { last = before; await a.page.waitForTimeout(400); await a.page.waitForFunction(() => !syncing); before = await dump(a.page); }
  assert.equal(before.revlog.length, 3);
  assert.equal(before.media.length, 1);

  // Settings → Back up your progress → Make a backup → Save (a download here: no share sheet in Chromium)
  await a.page.evaluate(() => { openSheet(); openGroup('gBackup'); });
  assert.match(await a.page.textContent('#sumBackup'), /No backup yet/);
  await a.page.click('#bkMake');
  await a.page.waitForFunction(() => /^Save the backup/.test($('#bkMake').textContent));
  assert.match(await a.page.textContent('#bkMsg'), /1 deck with 12 cards and 3 answers/);
  const [dl] = await Promise.all([a.page.waitForEvent('download'), a.page.click('#bkMake')]);
  const file = path.join(tmp, dl.suggestedFilename());
  await dl.saveAs(file);
  assert.match(path.basename(file), /^Flow Cards backup \d{4}-\d\d-\d\d\.json$/);
  await a.page.waitForFunction(() => /Last backup today/.test($('#sumBackup').textContent));
  assert.deepEqual(a.errors, []);

  // a fresh install: no decks, so the phone box offers the restore
  const b = await open();
  await b.page.waitForFunction(() => !$('#sheet').hidden);
  await b.page.evaluate(() => openGroup('gCards'));
  assert.equal(await b.page.isVisible('#sRestore'), true);
  // something that isn't a backup is refused
  const junk = path.join(tmp, 'junk.json'); fs.writeFileSync(junk, '{"hello":1}');
  await b.page.setInputFiles('#bkFile', junk);
  await b.page.waitForFunction(() => $('#bkMsg').classList.contains('err'));
  assert.match(await b.page.textContent('#bkMsg'), /isn't a Flow Cards backup/);
  // the real one asks first, then restores and reloads
  await b.page.setInputFiles('#bkFile', file);
  await b.page.waitForFunction(() => /^Restore this backup/.test($('#bkRestore').textContent));
  assert.equal(await b.page.evaluate(() => $('#gBackup').open), true);
  assert.match(await b.page.textContent('#bkMsg'), /12 cards and 3 answers/);
  // compared before the app opens again: from then on it syncs and saves things of its own
  await b.page.evaluate(() => { const real = window.setTimeout; window.setTimeout = (f, ms, ...x) => { if (ms === 600 && /reload/.test(f)) { window.reopen = f; return 0; } return real(f, ms, ...x); }; });
  await b.page.click('#bkRestore');
  await b.page.waitForFunction(() => !!window.reopen);
  const after = await dump(b.page);
  await Promise.all([b.page.waitForEvent('load'), b.page.evaluate(() => { setTimeout(window.reopen, 0); })]);
  await b.page.waitForFunction(() => typeof Backup !== 'undefined' && typeof sync === 'function');
  for (const k of ['ls', 'cards', 'notes', 'revlog', 'meta', 'media']) assert.deepEqual(after[k], before[k], k);
  for (const k of before.kv) assert.ok(after.kv.includes(k), 'kv ' + k);
  assert.equal(await b.page.evaluate(() => document.documentElement.dataset.theme), 'cork');
  assert.equal(await b.page.evaluate(() => cfg.source), 'phone');
  await b.page.waitForFunction(() => deck.length > 0);
  assert.deepEqual(b.errors, []);
});

test('stored values survive the round trip', { skip: !chromium && 'Playwright is not installed' }, async (t) => {
  const srv = await serve(), browser = await chromium.launch();
  t.after(async () => { await browser.close(); srv.close(); });
  const page = await (await browser.newContext({ serviceWorkers: 'block' })).newPage();
  await page.goto(`http://localhost:${srv.address().port}/`);
  await page.waitForFunction(() => typeof Backup !== 'undefined');
  const ok = await page.evaluate(async () => {
    const { packAll, unpack } = Backup._;
    const v = { a: [1, 'x', null], m: new Map([['k', new Set([1, 2])]]), d: new Date(5), u: new Uint16Array([1, 65535]), ab: new Uint8Array([9, 8]).buffer, b: new Blob(['hi'], { type: 'text/plain' }), tricky: { __fc: 'blob', n: 1 } };
    const r = JSON.parse(JSON.stringify(await packAll(v)), unpack);
    return r.a.length === 3 && r.m.get('k').has(2) && r.d.getTime() === 5 && r.u instanceof Uint16Array && r.u[1] === 65535
      && new Uint8Array(r.ab)[1] === 8 && (await r.b.text()) === 'hi' && r.b.type === 'text/plain' && r.tricky.__fc === 'blob' && r.tricky.n === 1;
  });
  assert.equal(ok, true);
});
