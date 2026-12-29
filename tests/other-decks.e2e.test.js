// Browser tests for cards not written with Flow in mind: LaTeX, pasted colours, sounds, and slashes that aren't fractions.
// Run: node --test tests/*.test.js. Uses decks on the phone (local.js) and a stand-in AnkiConnect, so it needs no Anki.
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
const THEMES = ['classic', 'paper', 'print', 'terminal', 'graphite', 'chalk', 'blueprint', 'riso', 'letterpress', 'status', 'lcd', 'cork'];
// a second of quiet hiss as a real .wav
const WAV = (() => { const n = 8000, b = Buffer.alloc(44 + n); b.write('RIFF', 0); b.writeUInt32LE(36 + n, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(8000, 24); b.writeUInt32LE(8000, 28); b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34); b.write('data', 36); b.writeUInt32LE(n, 40); for (let i = 0; i < n; i++) b[44 + i] = 126 + (i % 5); return b.toString('base64'); })();

// `/__anki` answers as AnkiConnect does (what a real one returns for these cards), until `state.up` is false
const state = { up: true };
const ROW = { cardId: 11, note: 1, modelName: 'Vocab', ord: 0, deckName: 'French', type: 0, queue: 0, due: 1, interval: 0, factor: 0, reps: 0, lapses: 0, left: 0, mod: 1, nextReviews: ['1m', '6m', '10m', '4d'],
  question: '<style>.card{color:black}</style>[anki:play:q:0]bonjour[anki:play:q:1][anki:play:q:2]',
  answer: '<style>.card{color:black}</style>[anki:play:q:0]bonjour[anki:play:q:1][anki:play:q:2]<hr id=answer>hello <img class=latex alt="&#x24;x&#x5E;2&#x24;" src="latex-1.png">[anki:play:a:0] [anki:play:a:1]LaTeX image generation is disabled in the preferences.',
  fields: { Word: { value: 'bonjour', order: 0 }, Meaning: { value: 'hello [$]x^2[/$]', order: 1 }, Audio: { value: '[sound:b.wav]', order: 2 }, Audio2: { value: '[sound:x &amp; y.wav]', order: 3 } } };
function connect({ action, params = {} }) {
  if (action === 'multi') return params.actions.map((a) => (a.version === 6 ? { result: connect(a), error: null } : connect(a)));
  if (action === 'findCards') return /is:new|cid:/.test(params.query || '') && !/-is:new/.test(params.query) ? [11] : [];
  if (action === 'cardsInfo') return (params.cards || []).includes(11) ? [JSON.parse(JSON.stringify(ROW))] : [];
  if (action === 'notesInfo') return [{ noteId: 1, tags: [], fields: ROW.fields, modelName: 'Vocab', mod: 1, cards: [11] }];
  if (action === 'modelTemplates') return { 'Card 1': { Front: '{{Audio}}{{Word}}{{tts en_US:Word}}{{Audio2}}', Back: '{{FrontSide}}<hr id=answer>{{Meaning}}{{Audio2}} {{Audio}}' } };
  if (action === 'retrieveMediaFile') return ['b.wav', 'x & y.wav'].includes(params.filename) ? WAV : false;
  if (action === 'deckNames') return ['French'];
  if (action === 'getDeckStats') return { 1: { new_count: 5, learn_count: 0, review_count: 0 } };
  if (action === 'version') return 6;
  return [];
}
function serve() {
  return new Promise((ok) => {
    const srv = http.createServer((req, res) => {
      const p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      if (p === '/__anki') {
        if (!state.up) return req.socket.destroy();
        let b = ''; req.on('data', (d) => { b += d; }); req.on('end', () => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(b ? JSON.stringify({ result: connect(JSON.parse(b)), error: null }) : 'AnkiConnect'); });
        return;
      }
      const f = path.join(ROOT, p.replace(/\/$/, '/index.html'));
      if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' });
      fs.createReadStream(f).pipe(res);
    }).listen(0, () => ok(srv));
  });
}

test('decks not made for Flow', { skip: !chromium && 'Playwright is not installed' }, async (t) => {
  const srv = await serve(), url = `http://localhost:${srv.address().port}/`;
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  t.after(async () => { await browser.close(); srv.close(); });
  const fresh = async (width = 390) => {
    const ctx = await browser.newContext({ viewport: { width, height: 700 }, serviceWorkers: 'block' });
    const page = await ctx.newPage(), errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    // what was played, in order (the moment of silence that unlocks an iPhone's sound isn't one)
    await page.addInitScript(() => { window.played = []; const p = HTMLMediaElement.prototype.play; HTMLMediaElement.prototype.play = function () { if (!this.src.startsWith('data:')) window.played.push(this.src); return p.call(this); }; });
    await page.goto(url);
    await page.waitForFunction(() => typeof CardSound !== 'undefined' && typeof sync === 'function' && typeof Mirror !== 'undefined');
    return { page, errors };
  };
  // puts cards on the phone and shows the first; [front, back, tags]
  const phone = (page, list) => page.evaluate(async ([list, WAV]) => {
    cfg.source = 'phone'; cfg.newLimit = 99; cfg.mixNew = false; saveCfg();
    const M = { id: 1, name: 'Basic', type: 0, flds: ['Front', 'Back'], tmpls: [{ name: 'Card 1', qfmt: '{{Front}}', afmt: '{{FrontSide}}<hr id=answer>{{Back}}' }] };
    const notes = [], cards = [], blob = await (await fetch('data:audio/wav;base64,' + WAV)).blob();
    list.forEach(([q, a, tags], i) => { const id = 1001 + i; notes.push({ id, guid: 'g' + id, mid: 1, tags: tags || [], flds: [q, a] });
      cards.push({ id, nid: id, did: 1, ord: 0, type: 0, queue: 0, due: i + 1, ivl: 0, left: 0, reps: 0, lapses: 0, s: 0, d: 0, lr: 0, first: 0 }); });
    await Local.merge({ models: { 1: M }, decks: { 1: { id: 1, name: 'Mixed', conf: null } }, notes, cards, revlog: [], media: { 'a.wav': blob, 'b.wav': blob } });
    await sync(true, true); if (!$('#sheet').hidden) closeSheet();
  }, [list, WAV]);
  const show = async (page, i, theme) => {
    await page.evaluate(([i, theme]) => { if (theme) { cfg.theme = theme; applyTheme(theme); } const l = window.all || (window.all = [...deck]); deck = [l[i], ...l.filter((_, j) => j !== i)]; cur = null; render(); reveal(); }, [i, theme]);
    await page.waitForFunction(() => !document.querySelector('.tex.wait'));
  };

  await t.test('LaTeX is drawn, breaks or shrinks to fit, and stays out of code', async () => {
    const { page, errors } = await fresh(320);
    await phone(page, [
      ['What is \\(\\frac{a}{b}\\)?', '\\[\\int_0^1 x^2\\,dx = \\frac{1}{3}\\]'],
      ['Old [$]x &lt; y^2[/$] and [latex]the $\\alpha$ particle[/latex]', '[$$]\\sum_{i=1}^n i[/$$]'],
      ['In sed, group with <code>\\(ab\\)</code> or `\\(cd\\)`', 'yes'],
      ['Bad \\(\\frac{a\\) here', 'x'],
      ['Long', '\\[a_1 + a_2 + a_3 + a_4 + a_5 + a_6 + a_7 + a_8 + a_9 + a_{10} + a_{11} + a_{12} = \\text{total}\\]<br>\\(\\begin{pmatrix} 100000 &amp; 200000 &amp; 300000 &amp; 400000 &amp; 500000 \\end{pmatrix}\\)'],
      ['\\(\\ce{H2O}\\)', 'water'],
    ]);
    await show(page, 0);
    assert.equal(await page.locator('.card:not(.next) .katex').count(), 2);
    assert.doesNotMatch(await page.textContent('.card:not(.next) .body'), /\\/);
    await show(page, 1);
    assert.equal(await page.locator('.card:not(.next) .katex').count(), 3);
    assert.match(await page.textContent('.card:not(.next) .q'), /the .* particle/);
    await show(page, 2);
    assert.equal(await page.locator('.card:not(.next) .tex').count(), 0);
    assert.deepEqual(await page.$$eval('.card:not(.next) .q code', (c) => c.map((x) => x.textContent)), ['\\(ab\\)', '\\(cd\\)']);
    await show(page, 3);
    assert.match(await page.textContent('.card:not(.next) .q'), /Bad \\\(\\frac\{a\\\) here/);
    await show(page, 5);
    assert.equal(await page.locator('.card:not(.next) .katex').count(), 1);
    for (const th of THEMES) {
      await show(page, 4, th);
      const over = await page.evaluate(() => { const b = curEl.querySelector('.body').getBoundingClientRect(); const all = [...curEl.querySelectorAll('.katex-base')]; return [all.length > 10, all.filter((x) => { const r = x.getBoundingClientRect(); return r.right > b.right + 1 || r.left < b.left - 1; }).length]; });
      assert.deepEqual(over, [true, 0], th);
    }
    assert.deepEqual(errors, []);
  });

  await t.test('pasted colours can be read in every theme, and a chosen colour stays', async () => {
    const { page, errors } = await fresh();
    await phone(page, [['<span style="color: rgb(0, 0, 0); background-color: rgb(255,255,255)" id="k">Black</span> <font color="#ffffff" id="w">white</font>',
      '<span style="color:#c00000" id="r">red</span> <span style="background-color: yellow" id="y">marked</span> <span style="color:navy" id="n">navy</span>']]);
    for (const th of THEMES) {
      await show(page, 0, th); await page.waitForTimeout(450);
      const r = await page.evaluate(() => {
        const card = Ink._.parse(getComputedStyle(curEl).getPropertyValue('--card')), out = {};
        for (const id of ['k', 'w', 'r', 'y', 'n']) { const e = curEl.querySelector('#' + id), s = getComputedStyle(e), fg = Ink._.parse(s.color), bg = Ink._.parse(s.backgroundColor); out[id] = { c: Ink._.contrast(fg, bg || card), fg, bg }; }
        return { ...out, plain: Ink._.parse(getComputedStyle(curEl.querySelector('.q')).color) };
      });
      assert.deepEqual(r.k.fg, r.plain, th); assert.deepEqual(r.w.fg, r.plain, th); assert.equal(r.k.bg, null, th);
      for (const id of ['r', 'n']) assert.ok(r[id].c >= 3, `${th} ${id} ${r[id].c}`);
      assert.ok(r.y.bg && r.y.c >= 4.5, `${th} marked ${r.y.c}`);
      assert.ok(r.r.fg[0] > r.r.fg[2] + 20, `${th}: red is still red`);
    }
    assert.deepEqual(errors, []);
  });

  await t.test('only fractions are stacked', async () => {
    const { page } = await fresh();
    const cards = [['Normal blood pressure?', '120/80 mmHg'], ['Open 24/7 on 5/6', 'S1/S2, 20/20'], ['Half of n?', 'n/2'], ['P(heads) + P(tails)?', '1/2 + 1/2'], ['One half', '1/2', ['Topic::Maths']]];
    await phone(page, cards);
    const got = []; for (let i = 0; i < cards.length; i++) { await show(page, i); got.push(await page.locator('.card:not(.next) .frac').count()); }
    assert.deepEqual(got, [0, 0, 1, 2, 1]);
  });

  await t.test('sounds of a deck on the phone play by side, and by their button', async () => {
    const { page, errors } = await fresh();
    await phone(page, [['[sound:a.wav]', 'le chien [sound:b.wav]'], ['next', 'x']]);
    await page.waitForFunction(() => played.length === 1);
    assert.equal(await page.locator('.card:not(.next) .q.sndonly button.snd').count(), 1);
    await page.click('.card:not(.next) .q button.snd');       // stops it, or plays it again: never flips the card
    assert.equal(await page.evaluate(() => curEl.classList.contains('revealed')), false);
    await page.evaluate(() => { CardSound.stop(); played.length = 0; reveal(); });
    await page.waitForFunction(() => played.length === 1);
    assert.equal(await page.evaluate(() => document.querySelector('.card:not(.next) .a button.snd').classList.contains('on')), true);
    // turned off, only the button plays
    await page.evaluate(() => { cfg.cardAudio = false; CardSound.stop(); played.length = 0; cur = null; render(); });
    await page.waitForTimeout(600);
    assert.equal(await page.evaluate(() => played.length), 0);
    await page.click('.card:not(.next) .q button.snd');
    await page.waitForFunction(() => played.length === 1);
    // sharing the deck takes the sounds along
    const names = await page.evaluate(async () => { const { file } = await Share.build('Mixed'); const p = await Apkg.read(file); return { media: Object.keys(p.media).sort(), flds: p.notes.map((n) => n.flds) }; });
    assert.deepEqual(names.media, ['a.wav', 'b.wav']);
    assert.match(names.flds[0][0], /^\[sound:a\.wav\]$/);
    assert.equal(names.flds[0][1].split('[sound:').length, 2);
    assert.deepEqual(errors, []);
  });

  await t.test('sounds from Anki on a computer get their names back and play with Anki closed', async () => {
    const { page, errors } = await fresh();
    await page.waitForFunction(() => !$('#sheet').hidden && !syncing);   // the first run looks for Anki on this computer, then opens Settings
    await page.evaluate(async () => { cfg.source = 'anki'; cfg.url = location.origin + '/__anki'; saveCfg(); await sync(true, true); if (!$('#sheet').hidden) closeSheet(); });
    assert.deepEqual(await page.evaluate(() => [CardSound.names(cur.q), CardSound.names(cur.a)]), [['b.wav', 'x & y.wav'], ['x & y.wav', 'b.wav']]);
    await page.evaluate(() => reveal());
    await page.waitForFunction(() => curEl.querySelectorAll('.a .katex').length === 1);
    assert.doesNotMatch(await page.textContent('.card:not(.next) .body'), /anki:play|disabled/);
    await page.waitForFunction(async () => { const db = await CardSound._.open(); return new Promise((ok) => { const r = db.transaction('files').objectStore('files').count(); r.onsuccess = () => ok(r.result === 2); }); });
    state.up = false;
    try {
      await page.reload(); await page.waitForFunction(() => typeof cur !== 'undefined' && !!cur);
      await page.evaluate(() => { played.length = 0; if (!$('#sheet').hidden) closeSheet(); CardSound.again(); });
      await page.waitForFunction(() => played.length >= 1);
    } finally { state.up = true; }
    assert.deepEqual(errors, []);
  });
});
