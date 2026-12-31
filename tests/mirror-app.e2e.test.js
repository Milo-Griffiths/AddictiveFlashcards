// The whole app with "Keep the whole deck on this phone" switched on, against real Anki behind the real
// AnkiConnect add-on (tests/anki/harness.py). Run: node --test tests/mirror-app.e2e.test.js
// Switch it on in Settings, study with Anki out of reach (into the next day), then sync: Anki gets every answer
// with its real time and the phone's schedule, the status pill empties, and switching it off clears the copy.
// Needs the same setup as tests/mirror-anki.e2e.test.js; skipped without it.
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

async function run(t, fsrs, old = false) {
  const A = await harness(old ? OLD : NEW, old), srv = await serve();
  const browser = await chromium.launch(), ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, timezoneId: 'UTC', serviceWorkers: 'block' });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
  t.after(async () => { A.stop(); srv.close(); await browser.close(); });
  try {
    const clock = path.join(os.tmpdir(), `fc-clock-${new URL(A.url).port}`);
    const all = await A.ctl(BUILD(fsrs, clock));
    A.setTime(START);
    await page.clock.setFixedTime(START);
    await page.addInitScript((url) => {
      if (!localStorage.getItem('fc.cfg')) localStorage.setItem('fc.cfg', JSON.stringify({ url, source: 'anki', deck: 'Course', sound: false, haptics: false, streakFx: false, autoEx: 'off', ankiweb: false }));
    }, A.url);
    await page.goto(`http://127.0.0.1:${srv.address().port}/`);
    const idle = () => page.waitForFunction(() => !syncing && deck.length > 0, null, { timeout: 60000 });
    await idle();
    const before = await page.evaluate(() => deck.map((c) => c.id).sort());

    // switch it on: the whole deck comes down, and today's cards are the same ones Anki gave
    await page.evaluate(() => { openSheet(); openGroup('gOffline'); });
    await page.click('#sMirror');
    await page.waitForFunction(() => mirrorReady && !syncing, null, { timeout: 120000 });
    assert.equal(await page.isHidden('#sAheadRow'), true, 'the days-ahead choice hides');
    const onPhone = await page.evaluate(async () => (await Mirror.store.load()).cards.size);
    assert.equal(onPhone, all.length, 'every card of the deck is on the phone');
    assert.match(await page.textContent('#sMirMsg'), new RegExp(`${onPhone} cards on this phone`));
    await page.evaluate(() => closeSheet());
    assert.deepEqual(await page.evaluate(() => deck.map((c) => c.id).sort()), before, "today's cards don't change");

    // Anki out of reach: study on, into the next day
    await page.route(A.url + '/**', (r) => r.abort());
    let now = START + 3600e3;
    const study = async (n) => {
      const done = [];
      for (let i = 0; i < n; i++) {
        now += 40e3; await page.clock.setFixedTime(now);
        const id = await page.evaluate(() => { if (!cur) return null; const id = cur.id; reveal(); answer([3, 3, 1, 3, 4][doneCount % 5]); return id; });
        if (id == null) break;
        done.push(id); await page.waitForTimeout(80);
      }
      now += 15e3; await page.clock.setFixedTime(now);   // past the undo window
      await page.waitForFunction(() => !syncing); await page.evaluate(() => sync(false)); await page.waitForFunction(() => !syncing);
      return done;
    };
    const day1 = await study(8);
    assert.equal(day1.length, 8);
    const rowsAt = async () => A.ctl(`out = col.db.scalar("select count() from revlog where type != 4")`);
    await page.unroute(A.url + '/**'); const rows0 = await rowsAt(); await page.route(A.url + '/**', (r) => r.abort());
    const waiting1 = await page.evaluate(() => mirrorWaiting);
    assert.equal(waiting1, new Set(day1).size, 'each studied card waits on the phone');
    assert.equal(await page.evaluate(() => queue.length), 0, 'answers went into the copy');
    assert.match(await page.textContent('#status .st'), /↑\d+/, 'the pill shows them waiting');

    now = START + DAY + 2 * 3600e3; await page.clock.setFixedTime(now);
    await page.evaluate(() => sync(true)); await page.waitForFunction(() => !syncing);
    const due2 = await page.evaluate(async () => (await Mirror.call('findCards', { query: 'deck:Course is:due' })).length);
    assert.ok(due2 > 0 && (await page.evaluate(() => deck.length)) > 0, 'the next day\'s cards come from the copy, Anki closed');
    const day2 = await study(5);

    // edit a card with Anki out of reach: it shows at once and waits for the sync
    const ed = await page.evaluate(async () => {
      if (!curEl.classList.contains('revealed')) reveal();
      const c = cur; await openEdit(c);
      for (let i = 0; i < 50 && $('#edSave').disabled; i++) await new Promise((r) => setTimeout(r, 50));
      const f = $('#edFields').children[0];
      const was = edValue(f), now = was + ' <i>edited</i>';
      f._ed.innerHTML = now;
      const before = mirrorWaiting;
      await saveEdit();
      return { id: c.id, note: c.note, name: f.dataset.name, now: edValue(f), q: cur && cur.id === c.id ? cur.q : null, toast: $('#toast') ? $('#toast').textContent : '', before, after: mirrorWaiting };
    });
    assert.ok(ed.q && ed.q.includes('<i>edited</i>'), 'the card shows the new text at once');
    assert.equal(ed.after, ed.before + 1, 'the edit waits to go to Anki');
    const drawnHere = await page.evaluate(async (nid) => [...(await Mirror.store.load()).cards.values()].filter((c) => c.nid === nid).map((c) => [c.id, c.q, c.a]), ed.note);
    const notes = await page.evaluate(async (skip) => [...(await Mirror.store.load()).notes.values()].filter((x) => x.id !== skip).slice(0, 2).map((x) => x.id), ed.note);
    const [early, other] = notes;
    // Anki changed a note before the phone's edit of it (since the last sync): the phone's edit still goes, and
    // Anki's change to the other field stays. Then Anki changes the other one after the phone's edit: Anki's wins.
    await page.unroute(A.url + '/**');
    A.setTime(now - 60e3); await A.ctl(`n = col.get_note(${early}); n['Front'] = 'anki front'; col.update_note(n); out = True`);
    await page.route(A.url + '/**', (r) => r.abort());
    await page.evaluate(async (ids) => { for (const id of ids) await Mirror.call('updateNoteFields', { note: { id, fields: { Back: 'phone back' } } }); }, notes);
    await page.unroute(A.url + '/**');
    now += 600e3; A.setTime(now);
    await A.ctl(`n = col.get_note(${other}); n['Back'] = 'anki back'; col.update_note(n); out = True`);
    await page.route(A.url + '/**', (r) => r.abort());
    const studied = [...day1, ...day2];

    // Anki back: everything goes over
    await page.unroute(A.url + '/**');
    now += 3600e3; A.setTime(now); await page.clock.setFixedTime(now);
    await page.evaluate(() => sync(true)); await page.waitForFunction(() => !syncing, null, { timeout: 120000 });
    const phone = await page.evaluate(async (ids) => {
      const col = await Mirror.store.load();
      return ids.map((id) => { const c = col.cards.get(id); return { id, type: c.type, queue: c.queue, ivl: c.ivl, reps: c.reps, lapses: c.lapses, dirty: !!c.dirty }; });
    }, [...new Set(studied)]);
    const anki = await A.ctl(STATE([...new Set(studied)]));
    for (const p of phone) {
      if (p.dirty) { assert.ok(p.queue === 1 || p.queue === 3, `only cards in their steps wait (${p.id})`); continue; }
      const a = anki[p.id];
      for (const k of ['type', 'queue', 'ivl', 'reps', 'lapses']) assert.equal(a[k], p[k], `card ${p.id} ${k} in Anki matches the phone`);
    }
    const ankiNote = await A.ctl(`n = col.get_note(${ed.note}); out = n[${JSON.stringify(ed.name)}]`);
    assert.equal(ankiNote, ed.now, "Anki has the phone's edit");
    assert.equal(await A.ctl(`out = col.get_note(${other})['Back']`), 'anki back', "Anki's later change is kept");
    assert.deepEqual(await A.ctl(`n = col.get_note(${early}); out = [n['Front'], n['Back']]`), ['anki front', 'phone back'], "an earlier change in Anki and the phone's edit both stay");
    const shown = await page.evaluate(async (id) => (await Mirror.store.load()).cards.get(id).q, ed.id);
    assert.ok(shown.includes('<i>edited</i>'), 'the phone shows Anki\'s drawing of the edited card');
    const drawnAnki = await page.evaluate(async (nid) => [...(await Mirror.store.load()).cards.values()].filter((c) => c.nid === nid).map((c) => [c.id, c.q, c.a]), ed.note);
    assert.deepEqual(drawnHere, drawnAnki, 'the phone drew the edited card just as Anki does');
    const sentRows = (await rowsAt()) - rows0;
    const held = new Set(phone.filter((p) => p.dirty).map((p) => p.id)), keptBack = held.size;
    assert.equal(sentRows, studied.length, 'Anki has every answer, those of cards still in their steps too');
    const waitingAfter = await page.evaluate(() => mirrorWaiting);
    assert.equal(waitingAfter, 0, 'nothing waits');
    assert.doesNotMatch(await page.textContent('#status .st'), /↑/);
    assert.equal(await page.evaluate(() => mirrorKinds.steps), keptBack);
    assert.ok(old || keptBack > 0, 'some cards are still in their steps');
    await page.evaluate(() => { SyncUI.open(false); });
    assert.equal(await page.textContent('#syTitle'), 'Up to date with Anki');
    if (keptBack) assert.match(await page.textContent('#syTxt'), new RegExp(`${keptBack} cards? you're still learning.*your answers are in Anki`));
    await page.evaluate(() => { closeSheet(); });

    // switch it off: what's left goes first, then the copy is cleared
    await page.evaluate(() => { openSheet(); openGroup('gOffline'); });
    await page.click('#sMirror');
    await page.waitForFunction(() => !cfg.mirror && !syncing, null, { timeout: 120000 });
    assert.equal(await page.isVisible('#sAheadRow'), true);
    assert.equal(await page.evaluate(async () => { const c = await Mirror.store.load(); return c.cards.size; }), 0, 'the copy is cleared');
    assert.deepEqual(errors, []);
  } catch (e) { console.error('Anki log:', A.log().slice(-3000)); throw e; }
}

test('whole deck on the phone, in the app: FSRS', { skip, timeout: 600000 }, (t) => run(t, true));
test('whole deck on the phone, in the app: SM-2', { skip, timeout: 600000 }, (t) => run(t, false));
test('whole deck on the phone, in the app: old AnkiConnect', { skip: skip || (!OLD && 'needs ANKI_CONNECT_OLD'), timeout: 600000 }, (t) => run(t, true, true));

// Settings changed with Anki out of reach: the numbers and the deck. The copy grows to hold a newly picked deck
// without losing what waits on the phone, and keeps the first one.
async function runDecks(t, old) {
  const A = await harness(old ? OLD : NEW, old), srv = await serve();
  const browser = await chromium.launch(), ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, timezoneId: 'UTC', serviceWorkers: 'block' });
  const page = await ctx.newPage(), errors = []; page.on('pageerror', (e) => errors.push(String(e)));
  t.after(async () => { A.stop(); srv.close(); await browser.close(); });
  const all = await A.ctl(BUILD(true, path.join(os.tmpdir(), `fc-clock-${new URL(A.url).port}`)));
  A.setTime(START); await page.clock.setFixedTime(START);
  await page.addInitScript((url) => {
    if (!localStorage.getItem('fc.cfg')) localStorage.setItem('fc.cfg', JSON.stringify({ url, source: 'anki', deck: 'Course::Part 2', mirror: true, newLimit: 1, sound: false, haptics: false, streakFx: false, autoEx: 'off', ankiweb: false }));
  }, A.url);
  await page.goto(`http://127.0.0.1:${srv.address().port}/`);
  await page.waitForFunction(() => mirrorReady && !syncing && deck.length > 0, null, { timeout: 60000 });
  const size = () => page.evaluate(async () => (await Mirror.store.load()).cards.size), part = await size();
  assert.ok(part > 0 && part < all.length);
  await page.route(A.url + '/**', (r) => r.abort());
  const news = () => page.evaluate(() => deck.filter((c) => c.isNew).length);
  assert.equal(await news(), 1);
  await page.evaluate(() => { cfg.newLimit = 3; saveCfg(); return settingsApply(); });
  assert.equal(await news(), 3, 'more new cards, Anki closed');
  // one card done and one left in its learning steps
  const ids = await page.evaluate(() => { warm = { left: 0, at: Date.now() }; return [4, 3].map((e) => { const c = deck.find((x) => x.isNew); deck.splice(deck.indexOf(c), 1); deck.unshift(c); cur = null; render(true); answer(e); return c.id; }); });
  await page.evaluate(() => { cfg.deck = 'Course'; saveCfg(); return settingsApply(); });
  assert.equal(await size(), part, 'nothing is lost by picking another deck offline');
  assert.match(await page.textContent('#toast'), /not on this phone yet/);
  await page.unroute(A.url + '/**'); await page.evaluate(() => sync(false));
  assert.equal(await size(), all.length, 'the rest of the deck comes down by itself');
  const st = await A.ctl(STATE(ids)), here = await page.evaluate(async (ids) => { const c = await Mirror.store.load(); return ids.map((id) => ({ reps: c.cards.get(id).reps, dirty: !!c.cards.get(id).dirty })); }, ids);
  assert.equal(st[ids[0]].reps, 1); assert.deepEqual(here.map((x) => x.reps), [1, 1]);
  assert.ok(here[1].dirty || st[ids[1]].reps === 1, 'the card in its steps is in Anki or still waiting');
  // back to the first deck, and out again, with Anki closed
  await page.route(A.url + '/**', (r) => r.abort());
  for (const [d, only] of [['Course::Part 2', true], ['Course', false]]) {
    await page.evaluate((d) => { cfg.deck = d; saveCfg(); return settingsApply(); }, d);
    assert.equal(await page.evaluate(() => deck.filter((c) => c !== cur).every((c) => c.deck === 'Course::Part 2')), only, d);
  }
  assert.deepEqual(errors, []);
}
test('settings changed offline, whole deck: new AnkiConnect', { skip, timeout: 120000 }, (t) => runDecks(t, false));
test('settings changed offline, whole deck: old AnkiConnect', { skip: skip || (!OLD && 'needs ANKI_CONNECT_OLD'), timeout: 120000 }, (t) => runDecks(t, true));
