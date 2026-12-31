// Explanations and tags written in the app, against real Anki behind the real AnkiConnect add-on (tests/anki/harness.py):
// 1. Anki reachable: the explanations file is made and added to, and taking off a tag leaves the tags under it.
// 2. The whole deck on the phone, Anki out of reach: a changed explanation, a tag and a new card with its explanation
//    wait on the phone, and join what changed on the computer meanwhile at the next sync.
// Run: ANKI_PY=… ANKI_CONNECT=… [ANKI_CONNECT_OLD=…] node --test tests/card-extras-anki.e2e.test.js (see mirror-anki).
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

let chromium = null;
try { ({ chromium } = require('playwright')); } catch {}
const { PY, NEW, OLD, FAKETIME, START, harness, BUILD } = require('./anki/lib.js');
const skip = !chromium || !PY || !NEW || !FAKETIME ? 'needs Playwright, ANKI_PY, ANKI_CONNECT and libfaketime' : false;

const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
function serve() {
  return new Promise((ok) => {
    const srv = http.createServer((req, res) => {
      const f = path.join(ROOT, decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/\/$/, '/index.html'));
      if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' });
      fs.createReadStream(f).pipe(res);
    }).listen(0, '127.0.0.1', () => ok(srv));
  });
}

// brings a note's card up, flipped, and opens its editor
async function edit(page, note) {
  await page.waitForFunction(() => !syncing, null, { timeout: 60000 });
  await page.evaluate((n) => { const i = deck.findIndex((c) => c.note === n); deck.unshift(...deck.splice(i, 1)); cur = null; pin = deck[0]; render(true); reveal(); }, note);
  await page.click('.card:not(.next) .edt');
  await page.waitForFunction(() => !$('#edSave').disabled, null, { timeout: 20000 });
}
const save = async (page) => { await page.click('#edSave'); await page.waitForFunction(() => $('#edit').hidden, null, { timeout: 20000 }); };
const settle = (page) => page.waitForFunction(() => !syncing && !ExStore.count() && !tagQueue.length, null, { timeout: 60000 });
const FILE = `import os, json
p = os.path.join(col.media.dir(), '_flowcards_explanations.json')
out = json.load(open(p, encoding='utf-8')) if os.path.exists(p) else None`;
const tagsOf = (n) => `out = sorted(col.get_note(${n}).tags)`;

async function run(t, old) {
  const A = await harness(old ? OLD : NEW, old), srv = await serve();
  const browser = await chromium.launch(), ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, timezoneId: 'UTC', serviceWorkers: 'block' });
  const page = await ctx.newPage(), errors = []; page.on('pageerror', (e) => errors.push(String(e)));
  t.after(async () => { A.stop(); srv.close(); await browser.close(); });
  await A.ctl(BUILD(true, path.join(os.tmpdir(), `fc-clock-${new URL(A.url).port}`)));
  A.setTime(START); await page.clock.setFixedTime(START);
  await page.addInitScript((url) => {
    if (!localStorage.getItem('fc.cfg')) localStorage.setItem('fc.cfg', JSON.stringify({ url, source: 'anki', deck: 'Course', sound: false, haptics: false, streakFx: false, autoEx: 'off', ankiweb: false, flip: false }));
  }, A.url);
  await page.goto(`http://127.0.0.1:${srv.address().port}/`);
  await page.waitForFunction(() => !syncing && deck.length > 2 && cur, null, { timeout: 60000 });
  const [n1, n2] = await page.evaluate(() => [...new Set(deck.map((c) => c.note))].slice(0, 2));

  // ---- 1. Anki reachable, no explanations file yet ----
  assert.equal(await A.ctl(FILE), null);
  await A.ctl(`n = col.get_note(${n1}); n.tags = ['bio', 'bio::cells', 'leech']; col.update_note(n); out = 1`);
  await edit(page, n1);
  await page.click('.exf'); await page.keyboard.type('Because é ∑ 😀');
  await page.click('#edTagList .etag:first-child .etx');
  await page.fill('#edTags', 'Topic::Brand new');
  await save(page); await settle(page);
  assert.deepEqual(await A.ctl(FILE), { [n1]: 'Because é ∑ 😀' });
  assert.deepEqual(await A.ctl(tagsOf(n1)), ['Topic::Brand_new', 'bio::cells', 'leech'], 'the tag under the removed one is still there');
  // a second one joins it
  await edit(page, n2); await page.click('.exf'); await page.keyboard.type('two'); await save(page); await settle(page);
  assert.deepEqual(await A.ctl(FILE), { [n1]: 'Because é ∑ 😀', [n2]: 'two' });

  // ---- 2. the whole deck on the phone, Anki out of reach ----
  await page.evaluate(() => { openSheet(); openGroup('gOffline'); });
  await page.click('#sMirror');
  await page.waitForFunction(() => mirrorReady && !syncing, null, { timeout: 120000 });
  await page.evaluate(() => closeSheet());
  await page.waitForFunction(() => !syncing && cur, null, { timeout: 60000 });
  await page.route(A.url + '/**', (r) => r.abort());
  await edit(page, n2);
  await page.click('.exf'); await page.keyboard.press('End'); await page.keyboard.type(' offline');
  await page.fill('#edTags', 'away'); await save(page);
  await page.evaluate(() => openAdd(null));
  await page.waitForFunction(() => !$('#edSave').disabled, null, { timeout: 20000 });
  await page.selectOption('#edType', 'Basic');
  await page.click('#edFields .edf[data-name=Front] .fld.rich'); await page.keyboard.type('made offline');
  await page.click('#edFields .edf[data-name=Back] .fld.rich'); await page.keyboard.type('yes');
  await page.click('.exf'); await page.keyboard.type('its reason');
  await save(page);
  await page.waitForFunction(() => !syncing, null, { timeout: 60000 });
  assert.equal((await A.ctl(FILE))[n2], 'two', 'Anki has nothing yet');
  await A.ctl(`import os, json
p = os.path.join(col.media.dir(), '_flowcards_explanations.json')
d = json.load(open(p, encoding='utf-8')); d['5'] = 'from the computer'
json.dump(d, open(p, 'w', encoding='utf-8')); out = 1`);
  await page.unroute(A.url + '/**');
  await page.evaluate(() => { retryAt = 0; return sync(true); }); await settle(page);
  const made = (await A.ctl(`out = list(col.find_notes('"Front:made offline"'))`))[0];
  assert.deepEqual(await A.ctl(FILE), { 5: 'from the computer', [n1]: 'Because é ∑ 😀', [n2]: 'two offline', [made]: 'its reason' });
  assert.ok((await A.ctl(tagsOf(n2))).includes('away'));
  assert.equal(await page.evaluate(() => mirrorWaiting), 0);
  // the copy's own file has it too, so the next download doesn't bring the old words back
  assert.equal(await page.evaluate(async (n) => (await loadMediaJson(EX_FILE))[n], n2), 'two offline');
  assert.deepEqual(errors, []);
}
test('explanations and tags reach a real Anki', { skip, timeout: 240000 }, (t) => run(t, false));
test('explanations and tags reach a real Anki (older AnkiConnect)', { skip: skip || (!OLD && 'needs ANKI_CONNECT_OLD'), timeout: 240000 }, (t) => run(t, true));
