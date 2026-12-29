// More due than you get through, studied offline: every day must bring the cards that have waited longest, not
// the same few again. Run: node --test tests/backlog.e2e.test.js
// On the phone alone needs Playwright; the other two run against real Anki (same setup as mirror-anki.e2e.test.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

let chromium = null;
try { ({ chromium } = require('playwright')); } catch {}
const { PY, NEW, FAKETIME, DAY, START, harness } = require('./anki/lib.js');
const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
const N = 80, EACH = 12, DAYS = 5;   // cards due, answered a day, days

async function start(t, cfg) {
  const srv = http.createServer((q, r) => {
    const f = path.join(ROOT, decodeURIComponent(new URL(q.url, 'http://x').pathname).replace(/\/$/, '/index.html'));
    if (!f.startsWith(ROOT) || !fs.existsSync(f)) { r.writeHead(404); return r.end(); }
    r.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r);
  });
  await new Promise((ok) => srv.listen(0, ok));
  const browser = await chromium.launch(), ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, timezoneId: 'UTC', serviceWorkers: 'block' });
  t.after(async () => { await browser.close(); srv.closeAllConnections(); srv.close(); });
  await ctx.addInitScript((c) => { if (!localStorage.getItem('fc.cfg')) localStorage.setItem('fc.cfg', JSON.stringify({ sound: false, haptics: false, streakFx: false, autoEx: 'off', ankiweb: false, newLimit: 0, ...c })); }, cfg);
  const errors = [], page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  await page.clock.setFixedTime(START); await page.goto(`http://localhost:${srv.address().port}/`);
  return { page, errors };
}
// five days: open the app, answer a dozen (one of them wrong), close it. Returns each day's cards.
async function study(page) {
  const days = [];
  for (let d = 0; d < DAYS; d++) {
    await page.clock.setFixedTime(START + d * DAY); await page.reload();
    await page.waitForFunction(() => typeof cur !== 'undefined' && !!cur && !syncing, null, { timeout: 60000 });
    days.push(await page.evaluate(async (n) => {
      const out = [];
      while (out.length < n && cur) { if (!out.includes(cur.id)) out.push(cur.id); reveal(); answer(out.length === 6 ? 1 : 3); }
      await flush(true).catch(() => {}); await persist(); return out;
    }, EACH));
  }
  return days;
}
function check(days, dueOn) {
  const all = days.flat(), wrong = days.map((d) => d[5]);   // (a card got wrong and left in its relearning step does come straight back)
  const right = days.map((d, i) => d.filter((id) => !wrong.slice(0, i).includes(id))).flat();
  assert.deepEqual(days.map((d) => d.length), Array(DAYS).fill(EACH));
  assert.equal(new Set(right).size, right.length, 'no card came up on two days while others were still waiting: ' + JSON.stringify(days));
  // apart from the warm-up, nobody jumps the queue: the longest waiting are done
  const waited = [...dueOn].sort((a, b) => a[1] - b[1]).slice(0, DAYS * (EACH - 3) - DAYS).map(([id]) => id);
  assert.deepEqual(waited.filter((id) => !all.includes(id)), []);
}
// every card is due, the lowest numbers most recently, eight to a day

test('decks on this phone', { skip: !chromium && 'Playwright is not installed' }, async (t) => {
  const { page, errors } = await start(t, { source: 'phone' });
  await page.waitForFunction(() => typeof Local !== 'undefined');
  const due = await page.evaluate(async ([N]) => {
    const today = Math.floor((Date.now() - 4 * 3600e3) / 864e5), notes = [], cards = [], out = [];
    for (let i = 0; i < N; i++) {
      const id = 1001 + i, late = Math.floor(i / 8), ivl = 5 + i % 9;
      notes.push({ id, guid: 'g' + id, mid: 1, tags: [], flds: ['q' + i, 'a' + i] }); out.push([id, -late]);
      cards.push({ id, nid: id, did: 1, ord: 0, type: 2, queue: 2, due: today - late, ivl, left: 0, reps: 4, lapses: 0, s: ivl, d: 5, lr: Date.now() - (ivl + late) * 864e5, first: 1 });
    }
    await Local.merge({ models: { 1: { id: 1, name: 'Basic', type: 0, flds: ['F', 'B'], tmpls: [{ name: 'C', qfmt: '{{F}}', afmt: '{{B}}' }] } }, decks: { 1: { id: 1, name: 'D', conf: null } }, notes, cards, revlog: [], media: {} });
    await sync(true, true); return out;
  }, [N]);
  check(await study(page), due);
  assert.deepEqual(errors, []);
});

for (const mirror of [true, false]) {
  test(`${mirror ? 'whole deck' : 'days ahead'} from Anki, then no signal`, { skip: !chromium || !PY || !NEW || !FAKETIME ? 'needs Playwright, ANKI_PY, ANKI_CONNECT and libfaketime' : false, timeout: 150000 }, async (t) => {
    const A = await harness(NEW); t.after(() => A.stop()); A.setTime(START);
    const due = await A.ctl(`
did = col.decks.id('Big')
conf = col.decks.config_dict_for_deck_id(did); conf['rev']['perDay'] = 9999; col.decks.update_config(conf)
m = col.models.by_name('Basic'); out = []
for i in range(${N}):
    n = col.new_note(m); n['Front'] = 'q%d' % i; n['Back'] = 'a%d' % i; col.add_note(n, did)
    c = col.get_card(n.card_ids()[0]); c.type = 2; c.queue = 2; c.ivl = 5 + i % 9; c.factor = 2500; c.reps = 4
    c.due = col.sched.today - i // 8; col.update_card(c); out.append([c.id, -(i // 8)])
`);
    const { page, errors } = await start(t, { source: 'anki', url: A.url, deck: 'Big', mirror });
    await page.waitForFunction(([m, n]) => typeof syncing !== 'undefined' && !syncing && deck.length === n && (!m || mirrorReady), [mirror, N], { timeout: 60000 });
    await page.context().route(A.url + '/**', (r) => r.abort());
    check(await study(page), due);
    assert.deepEqual(errors, []);
  });
}
