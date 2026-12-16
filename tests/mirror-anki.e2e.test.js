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
const { spawn } = require('node:child_process');

let chromium = null;
try { ({ chromium } = require('playwright')); } catch {}
const ROOT = path.join(__dirname, '..');
const PY = process.env.ANKI_PY, NEW = process.env.ANKI_CONNECT, OLD = process.env.ANKI_CONNECT_OLD;
const FAKETIME = ['/usr/lib/x86_64-linux-gnu/faketime/libfaketime.so.1', '/usr/lib/faketime/libfaketime.so.1'].find((f) => fs.existsSync(f));
const skip = !chromium || !PY || !NEW || !OLD || !FAKETIME ? 'needs Playwright, ANKI_PY, ANKI_CONNECT, ANKI_CONNECT_OLD and libfaketime' : false;

const PAGE = `<!DOCTYPE html><meta charset="utf-8"><script>window.cfg = {};</script>
<script src="/local.js"></script><script src="/sched.js"></script><script src="/mirror.js"></script>`;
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

const DAY = 864e5, START = Date.parse('2026-12-01T10:00:00Z');
const stamp = (ms) => new Date(ms).toISOString().replace('T', ' ').slice(0, 19);
// one Anki behind the add-on, with its own clock
async function harness(addon, old) {
  const port = 20000 + Math.floor(Math.random() * 20000), clock = path.join(os.tmpdir(), `fc-clock-${port}`);
  fs.writeFileSync(clock, stamp(START - 40 * DAY));
  const p = spawn(PY, [path.join(__dirname, 'anki', 'harness.py'), '--addon', addon, '--port', String(port), ...(old ? ['--old'] : [])], {
    env: { ...process.env, LD_PRELOAD: FAKETIME, FAKETIME_TIMESTAMP_FILE: clock, FAKETIME_NO_CACHE: '1', QT_QPA_PLATFORM: 'offscreen', TZ: 'UTC' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  p.stderr.on('data', (d) => { log += d; });
  await new Promise((ok, no) => { p.stdout.on('data', (d) => { if (String(d).includes('ready')) ok(); }); p.on('exit', () => no(new Error('harness died: ' + log))); });
  const url = `http://127.0.0.1:${port}`;
  const ctl = async (py, reset = false) => {
    const r = await fetch(url + '/__ctl', { method: 'POST', body: JSON.stringify({ py, reset }) });
    const j = await r.json(); if (j.error) throw new Error(j.error + log.slice(-2000)); return j.out;
  };
  return { url, ctl, setTime: (ms) => fs.writeFileSync(clock, stamp(ms)), stop: () => p.kill(), log: () => log };
}

// The same collection in A and B: two decks with their own presets, some cards already studied for weeks.
const BUILD = (fsrs, clockFile) => `
import json
CLOCK = ${JSON.stringify(clockFile)}
def at(s):
    open(CLOCK, 'w').write(s)
col.set_config('fsrs', ${fsrs ? 'True' : 'False'})
col.set_config('rollover', 4)
did = col.decks.id('Course'); sub = col.decks.id('Course::Part 2')
conf = col.decks.config_dict_for_deck_id(did)
conf['new'].update(delays=[1, 10], perDay=6, ints=[1, 4, 0], bury=False); conf['rev'].update(perDay=200, bury=False, maxIvl=36500)
conf['lapse'].update(delays=[10], leechFails=3, leechAction=1, minInt=1, mult=0.0); conf['buryInterdayLearning'] = False
conf['desiredRetention'] = 0.88
conf['fsrsParams6'] = ${fsrs ? '[0.25, 1.1, 2.6, 9.0, 6.8, 0.75, 2.6, 0.002, 1.7, 0.18, 0.85, 1.5, 0.07, 0.3, 1.5, 0.55, 2.0, 0.6, 0.1, 0.07, 0.17]' : '[]'}
col.decks.update_config(conf)
c2 = col.decks.add_config_returning_id('Part 2')
conf2 = col.decks.get_config(c2)
conf2['new'].update(delays=[5, 60, 1440], perDay=4, ints=[2, 5, 0], bury=False); conf2['rev'].update(perDay=200, bury=False)
conf2['lapse'].update(delays=[10, 1440], leechFails=4, leechAction=0); conf2['buryInterdayLearning'] = False
conf2['desiredRetention'] = 0.92
col.decks.update_config(conf2)
d = col.decks.get(sub); d['conf'] = c2; col.decks.save(d)
basic = col.models.by_name('Basic'); rev = col.models.by_name('Basic (and reversed card)')
ids = []
for i in range(28):
    n = col.new_note(rev if i % 5 == 0 else basic)
    n['Front'] = 'front %d' % i; n['Back'] = 'back %d <b>bold</b>' % i
    n.tags = ['Topic::T%d' % (i % 3)]
    col.add_note(n, sub if i % 3 == 2 else did)
    ids.append(n.id)
# three weeks of history for the first notes' cards
from anki.scheduler.v3 import CardAnswer
import random
rng = random.Random(7)
cids = [c for nid in ids[:12] for c in col.get_note(nid).card_ids()]
for day in range(-30, -2, 2):
    for k, cid in enumerate(cids):
        at('%s %02d:%02d:00' % (__import__('datetime').date.fromordinal(__import__('datetime').date(2026, 12, 1).toordinal() + day).isoformat(), 9 + k // 20, (k * 3) % 60))
        card = col.get_card(cid)
        if card.queue in (-1, -2, -3): continue
        if card.type == 2 and card.due > col.sched.today: continue
        states = col._backend.get_scheduling_states(cid)
        card.start_timer()
        r = rng.choice([CardAnswer.AGAIN, CardAnswer.GOOD, CardAnswer.GOOD, CardAnswer.GOOD, CardAnswer.HARD, CardAnswer.EASY])
        col.sched.answer_card(col.sched.build_answer(card=card, states=states, rating=r))
out = [c for nid in ids for c in col.get_note(nid).card_ids()]
`;
const ANSWER = (cid, rating, ms) => `
from anki.scheduler.v3 import CardAnswer
card = col.get_card(${cid})
states = col._backend.get_scheduling_states(${cid})
card.start_timer()
a = col.sched.build_answer(card=card, states=states, rating=[CardAnswer.AGAIN, CardAnswer.HARD, CardAnswer.GOOD, CardAnswer.EASY][${rating - 1}])
a.milliseconds_taken = ${ms}
col.sched.answer_card(a)
out = True`;
const STATE = (cids) => `
out = {}
for cid in ${JSON.stringify(cids)}:
    c = col.get_card(cid)
    m = c.memory_state
    rows = col.db.all('select id, ease, ivl, lastIvl, factor, time, type from revlog where cid=? order by id', cid)
    out[cid] = dict(type=c.type, queue=c.queue, due=c.due, ivl=c.ivl, factor=c.factor, left=c.left, reps=c.reps, lapses=c.lapses,
        mem=[m.stability, m.difficulty] if m else None, lrt=c.last_review_time, dr=c.desired_retention, decay=c.decay,
        tags=col.get_note(c.nid).tags, did=c.did, rows=rows)
`;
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
    await check('lapsed, at a sync');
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
