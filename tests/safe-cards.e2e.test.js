// Browser tests for decks that come from anyone: nothing on a card can run, hints and links work, "type in the answer"
// cards have an answer, wide tables fit; and for answers whose reply from Anki got lost, which must not be sent twice.
// Run: node --test tests/*.test.js. Needs Playwright with a Chromium; skipped if it isn't installed.
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

let chromium = null;
try { ({ chromium } = require('playwright')); } catch {}
const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };

// Anki on a computer with one card: it logs every answer it's given, but can lose its reply on the way back
const A = { log: [] };
const ROW = { cardId: 11, note: 1, deckName: 'D', modelName: 'Typed', ord: 0, type: 2, queue: 2, interval: 5, due: 0, reps: 1, lapses: 0, nextReviews: ['10m', '2d', '5d', '9d'],
  question: 'type it [[type:Back]]', answer: 'type it [[type:Back]]<hr id=answer>[[type:Back]]', fields: { Front: { value: 'type it', order: 0 }, Back: { value: 'typed answer', order: 1 } } };
function connect({ action, params = {} }) {
  if (action === 'multi') return params.actions.map((a) => (a.version === 6 ? { result: connect(a), error: null } : connect(a)));
  if (action === 'answerCards') { for (const a of params.answers) A.log.push({ id: Date.now() + A.log.length, ease: a.ease, type: 1 }); return params.answers.map(() => true); }
  if (action === 'getReviewsOfCards') return Object.fromEntries(params.cards.map((c) => [c, A.log]));
  if (action === 'findCards') return !A.log.length && !/is:new|is:learn/.test(params.query || '') ? [11] : [];
  if (action === 'cardsInfo') return (params.cards || []).includes(11) ? [JSON.parse(JSON.stringify(ROW))] : [];
  if (action === 'notesInfo') return [{ noteId: 1, tags: [], fields: ROW.fields, modelName: 'Typed', mod: 1, cards: [11] }];
  if (action === 'deckNames') return ['D'];
  if (action === 'getDeckStats') return { 1: { new_count: 0, learn_count: 0, review_count: 1 } };
  if (action === 'version') return 6;
  return action === 'retrieveMediaFile' ? false : [];
}
function serve() {
  return new Promise((ok) => {
    const srv = http.createServer((req, res) => {
      const p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      if (p === '/__anki') {
        let b = ''; req.on('data', (d) => { b += d; });
        req.on('end', () => {
          const q = b ? JSON.parse(b) : null, result = q ? connect(q) : 'AnkiConnect';
          res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ result, error: null }));
        });
        return;
      }
      const f = path.join(ROOT, p.replace(/\/$/, '/index.html'));
      if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' });
      fs.createReadStream(f).pipe(res);
    }).listen(0, () => ok(srv));
  });
}

test('decks from anyone', { skip: !chromium && 'Playwright is not installed' }, async (t) => {
  const srv = await serve(), url = `http://localhost:${srv.address().port}/`;
  const browser = await chromium.launch();
  t.after(async () => { await browser.close(); srv.close(); srv.closeAllConnections(); });
  const fresh = async () => {
    const ctx = await browser.newContext({ viewport: { width: 320, height: 568 }, serviceWorkers: 'block', hasTouch: true, reducedMotion: 'reduce' });
    const page = await ctx.newPage(), errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(url);
    await page.waitForFunction(() => document.readyState === 'complete' && typeof sync === 'function' && !$('#sheet').hidden);
    return { ctx, page, errors };
  };
  // [front, back, tags]; the note type's two templates can be given
  const phone = (page, list, tmpl) => page.evaluate(async ([list, tmpl]) => {
    cfg.source = 'phone'; cfg.newLimit = 99; cfg.mixNew = false; saveCfg();
    const M = { id: 1, name: 'Basic', type: 0, flds: ['Front', 'Back'], tmpls: [tmpl || { name: 'Card 1', qfmt: '{{Front}}', afmt: '{{FrontSide}}<hr id=answer>{{Back}}' }] }, notes = [], cards = [];
    list.forEach(([q, a, tags], i) => { const id = 1001 + i; notes.push({ id, guid: 'g' + id, mid: 1, tags: tags || [], flds: [q, a] });
      cards.push({ id, nid: id, did: 1, ord: 0, type: 0, queue: 0, due: i + 1, ivl: 0, left: 0, reps: 0, lapses: 0, s: 0, d: 0, lr: 0, first: 0 }); });
    await Local.merge({ models: { 1: M }, decks: { 1: { id: 1, name: '<img src=x onerror="window.ran=\'deck\'">', conf: null } }, notes, cards, revlog: [], media: {} });
    await sync(true, true); if (!$('#sheet').hidden) closeSheet();
  }, [list, tmpl]);
  const show = (page, i) => page.evaluate((i) => { const l = window.all || (window.all = [...deck].sort((a, b) => a.id - b.id)); deck = [...l]; pin = l[i]; render(true); }, i);

  await t.test('nothing on a card can run, on any screen, and editing keeps what was there', async () => {
    const { page, errors } = await fresh(), run = (n) => `(window.ran=(window.ran||[])).push('${n}')`;
    const front = `<img src=x onerror="${run('img')}">one`;
    await phone(page, [
      [front, `<svg onload="${run('svg')}"></svg><details open ontoggle="${run('toggle')}"><summary>s</summary>x</details><a href="java&#10;script:${run('link')}">l</a>two`, [`Topic::<img/src=x/onerror=window.ran=['topic']>`]],
      [`<span class="tex wait" data-s="\\bad{" data-raw="&lt;img src=x onerror=&quot;${run('tex')}&quot;&gt;">m</span>\\(x\\)`, '<iframe srcdoc="<script>parent.ran=[1]</script>"></iframe>x'],
      ['<div id="hint" class="card revealed">mine</div><div id="sheet">s</div>', '<div class="foot" style="position:fixed;inset:0">over</div>'],
    ]);
    await page.evaluate(() => { const evil = '<img src=x onerror="window.ran=[\'extra\']">'; for (const c of deck) { c.ex = evil; c.gl = [['one', evil]]; c.rd = [{ s: 'q', p: [[evil, evil]] }]; } });
    for (const i of [0, 1, 2]) {
      await show(page, i);
      await page.evaluate(() => { reveal(); openExplain(cur); closeExplain(); Read.open(cur, true); closeExplain(); return openEdit(cur); });
      if (i === 0) assert.equal(await page.evaluate(() => { const f = $('#edFields').children[0]; f._ed.append('!'); return edValue(f); }), front.replace('src=x', 'src="x"') + '!');
      await page.waitForTimeout(150); await page.evaluate(() => closeEdit());
    }
    assert.deepEqual(await page.evaluate(() => [curEl.querySelectorAll('#hint, #sheet, .q .card').length, getComputedStyle(curEl.querySelector('.a div')).position]), [0, 'static']);
    await page.evaluate(() => { openSheet(); openGroup('gCards'); closeSheet(); openTopics(); for (const x of ['practice', 'map', 'review']) showTab(x); closeTopics(); openStats(); });
    for (const x of ['now', 'topics', 'history']) await page.click('#stTab-' + x);
    await page.waitForTimeout(200);
    assert.equal(await page.evaluate(() => window.ran), undefined);
    assert.deepEqual(errors, []);
  });

  await t.test('Anki’s hints open and links go to a new page, without flipping the card; a wide table fits', async () => {
    const { ctx, page, errors } = await fresh();
    await phone(page, [
      ['Q <a class=hint href="#"\nonclick="this.style.display=\'none\';\ndocument.getElementById(\'hint97c6\').style.display=\'block\';\nreturn false;" draggable=false>\nExtra</a>\n<div id="hint97c6" class=hint style="display: none">secret</div>', `<a href="${url}icons/icon.svg">site</a>`],
      ['wide', '<table width=600><tr><td>one<td>two<td>three<td>four</tr><tr><td>aaaaaaaaaaaaaa<td>bbbbbbbbbbbbbbbbbb<td>cccccccccccccc<td>ddddddddddddd</tr></table>'],
    ]);
    const tap = async (sel) => { await page.waitForTimeout(450); const r = await page.locator(`.card:not(.next) ${sel}`).boundingBox(); await page.touchscreen.tap(r.x + r.width / 2, r.y + r.height / 2); await page.waitForTimeout(100); };
    await show(page, 0); assert.doesNotMatch(await page.innerText('.card:not(.next) .q'), /secret/);
    await tap('summary');
    assert.match(await page.innerText('.card:not(.next) .q'), /Extra\s*secret/);
    assert.equal(await page.evaluate(() => curEl.classList.contains('revealed')), false);
    await page.evaluate(() => reveal());
    const [pop] = await Promise.all([ctx.waitForEvent('page'), tap('.a a')]);
    assert.match(pop.url(), /icon\.svg$|about:blank/); assert.equal(ctx.pages().length, 2);
    await show(page, 1); await page.evaluate(() => reveal());
    assert.ok(await page.evaluate(() => { const t = curEl.querySelector('table').getBoundingClientRect(), b = curEl.getBoundingClientRect(); return t.left >= b.left && t.right <= b.right; }), 'the table is inside the card');
    assert.deepEqual(errors, []);
  });

  await t.test('“type in the answer” cards on this phone show the answer', async () => {
    const { page } = await fresh();
    await phone(page, [['ask', 'typed']], { name: 'Card 1', qfmt: '{{Front}}\n\n{{type:Back}}', afmt: '{{Front}}\n\n<hr id=answer>\n\n{{type:Back}}' });
    assert.deepEqual(await page.evaluate(() => [cur.q, cur.a]), ['ask', 'typed']);
  });

  await t.test('a lecture that loads while you study never brings a card in twice', async () => {
    const { page, errors } = await fresh();
    await phone(page, Array.from({ length: 6 }, (_, i) => ['q' + i, 'a', ['Topic::T', 'Lecture::T::01_L']]));
    await page.evaluate(async () => {
      const gone = deck.splice(3); render(true);          // three of the lecture's cards aren't in today's list
      const real = window.cardsInfo; window.cardsInfo = async (...a) => { const r = await real(...a); deck.push(gone[0]); return r; };   // one arrives (a sync) meanwhile
      await studyLecture('T::01_L', document.createElement('button')); window.cardsInfo = real;
    });
    const ids = await page.evaluate(() => deck.map((c) => c.id));
    assert.equal(ids.length, 6); assert.equal(new Set(ids).size, 6);
    assert.deepEqual(errors, []);
  });

  await t.test('an answer Anki took, but whose reply was lost, isn’t sent again', async () => {
    const { page, errors } = await fresh();
    await page.evaluate(async () => { cfg.source = 'anki'; cfg.url = location.origin + '/__anki'; cfg.ankiweb = false; saveCfg(); await sync(true, true); if (!$('#sheet').hidden) closeSheet(); });
    assert.deepEqual(await page.evaluate(() => [cur.q, cur.a]), ['type it', 'typed answer']);
    await page.route('**/__anki', async (r) => { if (/answerCards/.test(r.request().postData() || '')) { await r.fetch(); return r.abort(); } return r.continue(); });
    await page.evaluate(async () => { reveal(); answer(3, 'up', 9, 9); await flush(true).catch(() => {}); });
    assert.equal(A.log.length, 1); assert.equal(await page.evaluate(() => queue.length), 1, 'still waiting, as far as the phone knows');
    await page.unroute('**/__anki');
    await page.evaluate(() => flush(true));
    assert.equal(await page.evaluate(() => queue.length), 0); assert.equal(A.log.length, 1, 'reviewed once in Anki');
    // one that never arrived does go
    A.log.length = 0; await page.evaluate(() => { LS.set('sentAt', {}); queue.push({ uid: ++uidSeq, cardId: 11, ease: 3, t: Date.now(), tried: Date.now() }); return flush(true); });
    assert.equal(A.log.length, 1);
    assert.deepEqual(errors, []);
  });
});
