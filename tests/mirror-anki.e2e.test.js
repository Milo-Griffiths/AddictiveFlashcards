// The whole deck on the phone (mirror.js) against real Anki. Run: node --test tests/mirror-anki.e2e.test.js
//
// Two copies of the same collection run behind the real AnkiConnect add-on (tests/anki/harness.py):
// A is the one the phone syncs with, B is the control. For two weeks of fake days the phone studies from its
// copy and syncs with A every few days, while B is given exactly the same answers, at the same moments, by
// Anki itself. After every sync, A must hold what B holds: every card's schedule and the review history.
// Run for the AnkiConnect of today (the 2026 rewrite) and the one before it, with FSRS and with SM-2.
//
// Needs Python with `anki` (pip install anki==26.11 aqt[qt6]==26.11 jsonschema), libfaketime, and checkouts of
// FooSoft/anki-connect: ANKI_PY=/path/to/python ANKI_CONNECT=/path/to/anki-connect (master)
// ANKI_CONNECT_OLD=/path/to/anki-connect-25.11.9.0. Skipped without them.
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

let chromium = null;
try { ({ chromium } = require('playwright')); } catch {}
const ROOT = path.join(__dirname, '..');
const { PY, NEW, OLD, FAKETIME, DAY, START, harness, BUILD, ANSWER, STATE } = require('./anki/lib.js');
const skip = !chromium || !PY || !NEW || !OLD || !FAKETIME ? 'needs Playwright, ANKI_PY, ANKI_CONNECT, ANKI_CONNECT_OLD and libfaketime' : false;

const PAGE = `<!DOCTYPE html><meta charset="utf-8"><script>window.cfg = {};</script>
<script src="/net.js"></script><script src="/cardsound.js"></script><script src="/local.js"></script><script src="/sched.js"></script><script src="/mirror.js"></script>`;
function serve() {
  return new Promise((ok) => {
    const srv = http.createServer((req, res) => {
      const p = new URL(req.url, 'http://x').pathname;
      if (p === '/') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(PAGE); }
      const f = path.join(ROOT, decodeURIComponent(p));
      if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'content-type': 'text/javascript' }); fs.createReadStream(f).pipe(res);
    }).listen(0, '127.0.0.1', () => ok(srv));
  });
}

// how the phone answers: a fixed spread of ratings, the same every run
const rating = (cid, reps) => { const h = (Number(BigInt(cid) % 9973n) * 31 + reps * 17) % 20; return h < 3 ? 1 : h < 6 ? 2 : h < 17 ? 3 : 4; };

async function run(t, { old, fsrs }) {
  const A = await harness(old ? OLD : NEW, old), B = await harness(old ? OLD : NEW, old);
  const srv = await serve(), browser = await chromium.launch(), page = await browser.newPage();
  t.after(async () => { A.stop(); B.stop(); srv.close(); await browser.close(); });
  try {
    const clockA = path.join(os.tmpdir(), `fc-clock-${new URL(A.url).port}`), clockB = path.join(os.tmpdir(), `fc-clock-${new URL(B.url).port}`);
    const cids = await A.ctl(BUILD(fsrs, clockA)); const cidsB = await B.ctl(BUILD(fsrs, clockB));
    assert.deepEqual(cidsB, cids, 'A and B start the same');
    await page.clock.setFixedTime(START);
    await page.goto(`http://127.0.0.1:${srv.address().port}/`);
    const sync = async (ms) => {
      A.setTime(ms); await page.clock.setFixedTime(ms);
      return page.evaluate(async (url) => Mirror.sync({ url, scope: 'Course' }), A.url);
    };
    const first = await sync(START);
    assert.equal(first.cards, cids.length, 'every card of the deck is on the phone');
    const info = await page.evaluate(() => Mirror.info());
    assert.equal(info.mode, old ? 'old' : 'new'); assert.equal(info.fsrs, fsrs);
    const scm = await A.ctl('out = col.db.scalar("select scm from col")');

    let answered = 0;
    const check = async (label) => {
      const pend = new Set(await page.evaluate(async () => [...(await Mirror._.L.load()).cards.values()].filter((c) => c.dirty).map((c) => c.id)));
      const [a, b] = [await A.ctl(STATE(cids)), await B.ctl(STATE(cids))];
      const phone = await page.evaluate(async () => Object.fromEntries([...(await Mirror._.L.load()).cards.values()].map((c) => [c.id, { type: c.type, queue: c.queue, ivl: c.ivl, reps: c.reps, mem: c.mem }])));
      const bad = [];
      for (const cid of cids) {
        const x = a[cid], y = b[cid], p = phone[cid];
        if (pend.has(cid)) {                                   // still in its learning steps (new AnkiConnect): the phone has it
          if (old) bad.push(`${cid} pending with the old AnkiConnect`);
          if (p.reps !== y.reps || p.type !== y.type || p.ivl !== y.ivl) bad.push(`${cid} phone ${JSON.stringify(p)} != control ${y.reps}/${y.type}/${y.ivl}`);
          const h = (r) => JSON.stringify(r.filter((z) => !(z[6] === 4 && z[1] === 0)));
          if (h(x.rows) !== h(y.rows)) bad.push(`${cid} in its steps, history\n  A ${h(x.rows)}\n  B ${h(y.rows)}`);
          continue;
        }
        const keys = ['type', 'queue', 'due', 'ivl', 'factor', 'reps', 'lapses', 'tags', 'did'];
        if (old) keys.push('left', 'lrt', 'dr', 'decay');
        else if (x.type !== 2) keys.push('left');
        for (const k of keys) if (JSON.stringify(x[k]) !== JSON.stringify(y[k])) bad.push(`${cid} ${k}: ${JSON.stringify(x[k])} != ${JSON.stringify(y[k])}`);
        if (!!x.mem !== !!y.mem) bad.push(`${cid} mem ${x.mem} != ${y.mem}`);
        else if (x.mem) {
          // A hair apart is right. The new AnkiConnect can't write the memory: Anki works it out again from the
          // history (as it does when FSRS settings change), while the phone keeps the exact one. The old one writes
          // the phone's, but can't read Anki's: on a card's first answer on the phone, sched.js works it out from
          // the history, as Anki does for a card with none.
          const tol = 5e-3;
          const rel = (u, v) => Math.abs(u - v) / Math.max(1, Math.abs(v));
          if (rel(x.mem[0], y.mem[0]) > tol || rel(x.mem[1], y.mem[1]) > tol) bad.push(`${cid} mem ${x.mem} != ${y.mem}`);
          if (!old && p.mem && (rel(p.mem.stability, y.mem[0]) > 1e-6 || rel(p.mem.difficulty, y.mem[1]) > 1e-6)) bad.push(`${cid} phone mem ${JSON.stringify(p.mem)} != ${y.mem}`);
        }
        // the history: every answer, at the same moment (the new AnkiConnect also logs its due-date change)
        // (an FSRS row's "factor" is the difficulty at that moment, so with the old AnkiConnect it can be a hair apart too)
        const rows = (r) => r.filter((z) => !(z[6] === 4 && z[1] === 0));
        const ra = rows(x.rows), rb = rows(y.rows);
        const same = ra.length === rb.length && ra.every((z, i) => z.every((v, j) => (j === 4 && old && fsrs ? Math.abs(v - rb[i][j]) <= 3 : v === rb[i][j])));
        if (!same) bad.push(`${cid} history\n  A ${ra.map((z) => z.join(',')).join(' | ')}\n  B ${rb.map((z) => z.join(',')).join(' | ')}`);
      }
      assert.equal(bad.length, 0, `${label}: ${bad.length} differences\n${bad.slice(0, 25).join('\n')}`);
      const studied = cids.filter((cid) => !pend.has(cid) && b[cid].reps > 0).length;
      if (process.env.MIRROR_DEBUG) console.log(label, Object.values(phone).map((p) => p.type + ':' + p.queue).sort().join(' '), { answered, compared: cids.length - pend.size, studied, pending: pend.size, maxMemDiff: Math.max(0, ...cids.filter((c) => a[c].mem && b[c].mem && !pend.has(c)).map((c) => Math.abs(a[c].mem[0] - b[c].mem[0]) / b[c].mem[0])) });
    };

    for (let day = 0; day < 14; day++) {
      for (const hour of [10, 13, 19]) {
        let t0 = START + day * DAY + (hour - 10) * 3600e3;
        // what the phone has due now (and new cards, up to the deck's limit): answered one by one
        for (let round = 0; round < 3; round++) {
          await page.clock.setFixedTime(t0);
          const todo = await page.evaluate(async () => {
            const due = await Mirror.call('findCards', { query: 'deck:Course is:due' });
            const st = Object.values(await Mirror.call('getDeckStats', { decks: ['Course'] }))[0];
            const fresh = (await Mirror.call('findCards', { query: 'deck:Course is:new -is:suspended' })).slice(0, st.new_count);
            const info = await Mirror.call('cardsInfo', { cards: [...due, ...fresh] });
            return info.map((c) => [c.cardId, c.reps]);
          });
          if (!todo.length) break;
          for (const [cid, reps] of todo) {
            const r = rating(cid, reps), ms = 3000 + (cid % 7) * 1000;
            await page.clock.setFixedTime(t0);
            await page.evaluate(async ([cid, r, t, ms]) => Mirror.call('answerCards', { answers: [{ cardId: cid, ease: r, t, ms }] }), [cid, r, t0, ms]);
            B.setTime(t0); await B.ctl(ANSWER(cid, r, ms));
            answered++; t0 += 61e3;
          }
          t0 += 25 * 60e3;
        }
      }
      if (day % 3 === 2 || day === 13) {
        const r = await sync(START + day * DAY + 10.5 * 3600e3);
        assert.ok(r.sent >= 0);
        await check(`day ${day}`);
      }
    }
    assert.ok(answered > 80, `studied enough (${answered})`);

    // Lapses: cards back in their (re)learning steps at a sync. The old AnkiConnect writes them as they are;
    // the new one can't, so they wait on the phone until they leave the steps.
    const give = async (cid, r, t) => {
      await page.clock.setFixedTime(t);
      await page.evaluate(async ([cid, r, t]) => Mirror.call('answerCards', { answers: [{ cardId: cid, ease: r, t, ms: 4000 }] }), [cid, r, t]);
      B.setTime(t); await B.ctl(ANSWER(cid, r, 4000));
    };
    const reviews = await page.evaluate(async () => (await Mirror.call('findCards', { query: 'deck:Course is:review -is:suspended' })).slice(0, 6));
    let t = START + 14 * DAY;
    for (const cid of reviews) { await give(cid, 1, t); t += 60e3; }
    await sync(t + 60e3);
    const waiting = await page.evaluate(async () => [...(await Mirror._.L.load()).cards.values()].filter((c) => c.dirty).length);
    assert.equal(waiting, old ? 0 : reviews.length, 'cards in their steps wait on the phone only with the new AnkiConnect');
    assert.deepEqual(await page.evaluate(() => Mirror.waitingFor()), { answers: 0, edits: 0, notes: 0, tags: 0, steps: old ? 0 : reviews.length }, 'their answers are not waiting');
    await sync(t + 90e3); await sync(t + 100e3);              // syncing again changes nothing and logs nothing twice
    await check('lapsed, at a sync');
    // one of them suspended on the phone, then brought back: Anki follows, and the phone keeps its place in the steps
    const one = reviews[5], was = await page.evaluate(async (id) => { const c = (await Mirror._.L.load()).cards.get(id); return [c.type, c.left, c.due, c.reps]; }, one);
    for (const [act, off] of [['suspend', true], ['unsuspend', false]]) {
      await page.evaluate(([act, id]) => Mirror.call(act, { cards: [id] }), [act, one]);
      await sync(t + (off ? 110e3 : 130e3)); await sync(t + (off ? 120e3 : 140e3));
      assert.equal((await A.ctl(STATE([one])))[one].queue === -1, off, act + ' reaches Anki');
      assert.equal((await page.evaluate(() => Mirror.waitingFor())).answers, 0);
    }
    assert.deepEqual(await page.evaluate(async (id) => { const c = (await Mirror._.L.load()).cards.get(id); return [c.type, c.left, c.due, c.reps]; }, one), was);
    t += 3600e3;
    for (const cid of reviews) { await give(cid, 3, t); t += 60e3; }
    await sync(t + 60e3);
    await check('after their first step');
    t = START + 15 * DAY;
    for (const cid of reviews) {
      await page.clock.setFixedTime(t);
      const due = await page.evaluate(async (cid) => (await Mirror.call('findCards', { query: `cid:${cid} is:due` })).length, cid);
      if (due) { await give(cid, 3, t); t += 60e3; }
    }
    await sync(t + 60e3);
    await check('out of their steps');
    const left = await page.evaluate(async () => [...(await Mirror._.L.load()).cards.values()].filter((c) => c.dirty || c.susp).map((c) => ({ id: c.id, type: c.type, queue: c.queue, due: c.due, left: c.left, dirty: c.dirty, susp: c.susp })));
    assert.deepEqual(left, [], 'nothing left to send');

    // A tag added on the phone reaches Anki
    const nid = await page.evaluate(async () => (await Mirror.call('cardsInfo', { cards: [(await Mirror.call('findCards', { query: 'deck:Course' }))[0]] }))[0].note);
    await page.evaluate(async (nid) => Mirror.call('addTags', { notes: [nid], tags: 'flowcards::bad-explanation' }), nid);
    await sync(t + 120e3);
    assert.ok((await A.ctl(`out = col.get_note(${nid}).tags`)).includes('flowcards::bad-explanation'));

    // Studied in Anki (or AnkiDroid) as well as on the phone since the last sync: Anki's schedule stays, and the
    // phone's answer still goes into the history
    const both = reviews[0];
    t = START + 20 * DAY;
    A.setTime(t); await A.ctl(ANSWER(both, 3, 5000));
    const ankiSide = (await A.ctl(STATE([both])))[both];
    await page.clock.setFixedTime(t + 3600e3);
    await page.evaluate(async ([cid, t]) => Mirror.call('answerCards', { answers: [{ cardId: cid, ease: 1, t, ms: 4000 }] }), [both, t + 3600e3]);
    await sync(t + 2 * 3600e3);
    const after = (await A.ctl(STATE([both])))[both];
    for (const k of ['type', 'queue', 'due', 'ivl', 'reps', 'lapses']) assert.equal(after[k], ankiSide[k], `Anki's ${k} stays`);
    assert.ok(after.rows.some((z) => z[0] === t + 3600e3 && z[1] === 1), "the phone's answer is in Anki's history");
    const phoneNow = await page.evaluate(async (cid) => { const c = (await Mirror._.L.load()).cards.get(cid); return { reps: c.reps, ivl: c.ivl, dirty: !!c.dirty }; }, both);
    assert.deepEqual(phoneNow, { reps: ankiSide.reps, ivl: ankiSide.ivl, dirty: false }, 'the phone takes Anki\'s schedule');

    // and nothing left behind: no helper deck, and no change that would make AnkiWeb ask for a full sync
    assert.deepEqual(await A.ctl('out = [d.name for d in col.decks.all_names_and_ids()]').then((n) => n.filter((x) => /Flow Cards/.test(x))), []);
    assert.equal(await A.ctl('out = col.db.scalar("select scm from col")'), scm, 'no full sync needed');
  } catch (e) { console.error('A log:', A.log().slice(-3000)); throw e; }
}

test('new AnkiConnect, FSRS: two weeks on the phone land in Anki as if studied there', { skip, timeout: 900000 }, (t) => run(t, { old: false, fsrs: true }));
test('new AnkiConnect, SM-2', { skip, timeout: 900000 }, (t) => run(t, { old: false, fsrs: false }));
test('old AnkiConnect, FSRS', { skip, timeout: 900000 }, (t) => run(t, { old: true, fsrs: true }));
test('old AnkiConnect, SM-2', { skip, timeout: 900000 }, (t) => run(t, { old: true, fsrs: false }));
