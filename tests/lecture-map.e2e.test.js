// Browser tests for the lecture map (map.js), the Map tab of the topics sheet. Run: node --test tests/*.test.js
// Needs Playwright with a Chromium; skipped if it isn't installed. "Anki" here is the phone's own store answering
// the AnkiConnect requests, so nothing else has to run.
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

// Maths L1: 4 cards, 2 learned, one of them missed on two days. L2: 3 new. C L1: 5 learned, one missed twice in one day.
async function setup(page) {
  await page.evaluate(async () => {
    cfg.source = 'phone'; cfg.newLimit = 5; saveCfg();
    const M = { id: 1, name: 'Basic', type: 0, flds: ['Front', 'Back'], tmpls: [{ name: 'Card 1', qfmt: '{{Front}}', afmt: '{{FrontSide}}<hr id=answer>{{Back}}' }] };
    const DAY = 864e5, now = Date.now(), d = new Date(now - 4 * 3600e3), today = Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY);
    const notes = [], cards = [], revlog = []; let id = 1000, pos = 0;
    const add = (topic, lec, learned, misses = []) => { id++;
      notes.push({ id, guid: 'g' + id, mid: 1, tags: ['Topic::' + topic, `Lecture::${topic}::${lec}`], flds: [`${lec} q${id}`, 'a'] });
      cards.push(learned ? { id, nid: id, did: 1, ord: 0, type: 2, queue: 2, due: today + 5, ivl: 10, left: 0, reps: 3, lapses: 0, s: 12, d: 5, lr: now - DAY, first: now - 20 * DAY }
        : { id, nid: id, did: 1, ord: 0, type: 0, queue: 0, due: ++pos, ivl: 0, left: 0, reps: 0, lapses: 0, s: 0, d: 0, lr: 0, first: 0 });
      for (const ago of misses) revlog.push({ id: Math.round(now - ago * DAY) + id, cid: id, usn: 0, ease: 1, ivl: 1, lastIvl: 1, factor: 0, time: 5000, type: 1 });
    };
    add('Maths', '01_Logic', true, [3, 6]); add('Maths', '01_Logic', true, [40, 50]); add('Maths', '01_Logic'); add('Maths', '01_Logic');
    for (let i = 0; i < 3; i++) add('Maths', '02_Sets');
    add('C', '01_Intro', true, [3, 3.001]); for (let i = 0; i < 4; i++) add('C', '01_Intro', true);
    await Local.merge({ models: { 1: M }, decks: { 1: { id: 1, name: 'Test', conf: null } }, notes, cards, revlog, media: {} });
    await sync(true, true); if (!$('#sheet').hidden) closeSheet();
  });
}
const openMap = async (page) => {
  await page.click('#topicBtn');
  await page.click('#tabs [data-tab=map]');
  await page.waitForSelector('.lmt');
};
const tiles = (page) => page.$$eval('.lmt', (l) => l.map((b) => [b.dataset.lec, b.querySelector('.lmh small').textContent, b.querySelector('.lmm').textContent, +b.dataset.shade]));

test('lecture map', { skip: !chromium && 'Playwright is not installed' }, async (t) => {
  const srv = await serve(), url = `http://localhost:${srv.address().port}/`;
  const browser = await chromium.launch();
  t.after(async () => { await browser.close(); srv.close(); });
  const fresh = async () => {
    const ctx = await browser.newContext({ viewport: { width: 320, height: 568 }, serviceWorkers: 'block' });
    const page = await ctx.newPage(), errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(url);
    await page.waitForFunction(() => typeof LecMap !== 'undefined' && typeof sync === 'function');
    await setup(page);
    return { page, errors };
  };
  // from here on the app thinks its cards come from Anki on a computer, answered from the phone's store until __down
  const asAnki = (page) => page.evaluate(async () => {
    const real = anki; window.__down = false; window.__asked = [];
    window.anki = async (action, params) => {
      if (window.__down) throw new Error('offline');
      window.__asked.push(...(action === 'multi' ? params.actions.map((a) => a.params.query) : []));
      const strip = (a) => (a && a.params && a.params.query ? { ...a, params: { query: a.params.query.replace(/rated:30:1/, 'rated:30') } } : a);
      return Local.call(action, action === 'multi' ? { actions: params.actions.map(strip) } : params);
    };
    cfg.source = 'anki'; cfg.url = 'http://127.0.0.1:9'; online = true; void real;
  });

  await t.test('a tile per lecture, by topic, filled by cards learned and darker where cards keep being missed', async () => {
    const { page, errors } = await fresh();
    await openMap(page);
    await page.waitForFunction(() => LecMap.rows().some((r) => r.missed));
    // missed on two days counts; twice in one day, or over a month ago, doesn't
    assert.deepEqual(await tiles(page), [['C::01_Intro', '5/5', '', 0], ['Maths::01_Logic', '2/4', '1 missed', 3], ['Maths::02_Sets', '0/3', '', 0]]);
    assert.equal(await page.$eval('.lmt[data-lec="Maths::01_Logic"]', (b) => b.style.getPropertyValue('--f')), '0.5');
    assert.deepEqual(errors, []);
  });

  await t.test('tapping a tile studies the whole lecture', async () => {
    const { page, errors } = await fresh();
    await openMap(page);
    await page.click('.lmt[data-lec="Maths::01_Logic"]');
    await page.waitForFunction(() => $('#topics').hidden);
    assert.deepEqual(await page.evaluate(() => [$('#topicLbl').textContent, view().length, view().every((c) => c.lec === 'Maths::01_Logic')]), ['Maths · L1', 4, true]);
    assert.deepEqual(errors, []);
  });

  await t.test('with Anki out of reach: the map saved after a sync, plus the answers waiting on the phone', async () => {
    const { page, errors } = await fresh();
    await asAnki(page);
    await page.evaluate(async () => {
      await LecMap.save(); await cacheLectures();              // what a sync does at the end; the map was never opened
      window.__down = true; online = false;
    });
    assert.ok(await page.evaluate(() => window.__asked.some((x) => / rated:30:1$/.test(x))));
    await openMap(page);
    assert.deepEqual((await tiles(page))[1], ['Maths::01_Logic', '2/4', '1 missed', 3]);
    await page.click('.lmt[data-lec="Maths::02_Sets"]');
    await page.waitForFunction(() => $('#topics').hidden);
    assert.equal(await page.evaluate(() => view().length), 3);
    await page.evaluate(() => { curEl.classList.add('revealed'); answer(4, 'right'); });
    await page.click('#topicBtn');                             // the sheet remembers the Map tab
    await page.waitForSelector('.lmt');
    assert.deepEqual((await tiles(page))[2], ['Maths::02_Sets', '1/3', '', 0]);
    assert.deepEqual(errors, []);
  });

  await t.test('with Anki out of reach and no map saved yet, it is made from the lectures kept on the phone', async () => {
    const { page } = await fresh();
    await asAnki(page);
    await page.evaluate(async () => { await cacheLectures(); window.__down = true; online = false; });
    await openMap(page);
    assert.deepEqual((await tiles(page)).map((r) => r.slice(0, 2)), [['C::01_Intro', '5/5'], ['Maths::01_Logic', '2/4'], ['Maths::02_Sets', '0/3']]);
  });

  await t.test('words on tiles are readable in every theme, and nothing is cut off on a small phone', async () => {
    const { page } = await fresh();
    await openMap(page);
    const bad = await page.evaluate(async () => {
      const out = [], cv = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
      const rgb = (c) => { cv.clearRect(0, 0, 1, 1); cv.fillStyle = c; cv.fillRect(0, 0, 1, 1); return [...cv.getImageData(0, 0, 1, 1).data].slice(0, 3); };
      const lum = (c) => rgb(c).map((v) => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }).reduce((s, v, i) => s + v * [.2126, .7152, .0722][i], 0);
      const con = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + .05) / (y + .05); };
      for (const b of $('#sTheme').children) {
        const th = b.dataset.theme; applyTheme(th); await document.fonts.ready;
        const el = $('.lmt'), fill = el.querySelector('i'), ink = getComputedStyle(el).color;
        const bgs = [['empty', getComputedStyle(el).backgroundColor]];
        for (const s of [0, 1, 2, 3]) { el.dataset.shade = s; bgs.push([s, getComputedStyle(fill).backgroundColor]); }
        el.dataset.shade = 0;
        for (const [n, c] of bgs) if (con(ink, c) < 4.5) out.push(`${th} ${n} contrast ${con(ink, c).toFixed(2)}`);
        const l = bgs.slice(1).map((x) => lum(x[1]));
        if (!l.every((v, i) => !i || v < l[i - 1])) out.push(`${th} doesn't get darker: ${l.map((v) => v.toFixed(3))}`);
        const nm = el.querySelector('.lmn'), was = nm.textContent; nm.textContent = 'Adders and Subtractors in Verilog';   // a long name stops after two lines
        if (nm.offsetHeight > 2.2 * parseFloat(getComputedStyle(nm).lineHeight)) out.push(`${th} long name runs past two lines`);
        nm.textContent = was;
        const p = $('#topics .panel'); if (p.scrollWidth > p.clientWidth) out.push(`${th} sheet overflows`);
        for (const x of document.querySelectorAll('.lmh, .lmm, #tabs button')) if (x.scrollWidth > x.clientWidth + 1) out.push(`${th} ${x.className || x.textContent} cut off`);
      }
      return out;
    });
    assert.deepEqual(bad, []);
  });
});
