// Shared by the tests that run against real Anki: one collection behind the real AnkiConnect add-on
// (harness.py), with its own fake clock, and the Python snippets the tests send it.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const PY = process.env.ANKI_PY, NEW = process.env.ANKI_CONNECT, OLD = process.env.ANKI_CONNECT_OLD;
const FAKETIME = ['/usr/lib/x86_64-linux-gnu/faketime/libfaketime.so.1', '/usr/lib/faketime/libfaketime.so.1'].find((f) => fs.existsSync(f));

const DAY = 864e5, START = Date.parse('2026-12-01T10:00:00Z');
const stamp = (ms) => new Date(ms).toISOString().replace('T', ' ').slice(0, 19);
// one Anki behind the add-on, with its own clock
async function harness(addon, old) {
  const port = await new Promise((ok) => { const s = require('node:net').createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); }), clock = path.join(os.tmpdir(), `fc-clock-${port}`);
  fs.writeFileSync(clock, stamp(START - 40 * DAY));
  const p = spawn(PY, [path.join(__dirname, 'harness.py'), '--addon', addon, '--port', String(port), ...(old ? ['--old'] : [])], {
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

module.exports = { PY, NEW, OLD, FAKETIME, DAY, START, stamp, harness, BUILD, ANSWER, STATE };
