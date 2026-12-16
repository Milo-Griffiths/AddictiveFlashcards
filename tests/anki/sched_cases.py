"""Writes tests/fixtures/sched-cases.json: random cards answered by real Anki (pip `anki`), for tests/sched.test.js.

Each case is a deck preset, a card state, and what Anki did with each of the four answers (the card's new
fields and its review-log row). Run under a frozen clock so learning due times are reproducible:
  FAKETIME="2026-12-16 10:00:00" LD_PRELOAD=.../libfaketime.so.1 python sched_cases.py [count]
"""
import json, os, random, sys, tempfile, time
from anki.collection import Collection
from anki.scheduler.v3 import CardAnswer
from anki.cards_pb2 import FsrsMemoryState

N = int(sys.argv[1]) if len(sys.argv) > 1 else 400
OUT = sys.argv[3] if len(sys.argv) > 3 else os.path.join(os.path.dirname(__file__), '..', 'fixtures', 'sched-cases.json')
rng = random.Random(int(sys.argv[2]) if len(sys.argv) > 2 else 20261216)
path = os.path.join(tempfile.mkdtemp(), 'c.anki2')
col = Collection(path)
col.db.execute('update col set crt=?', col.crt - 400 * 86400)   # a collection made long ago, so day numbers look real
col.close(); col = Collection(path)
did = col.decks.id('Default')
m = col.models.by_name('Basic')
RATINGS = [CardAnswer.AGAIN, CardAnswer.HARD, CardAnswer.GOOD, CardAnswer.EASY]
DEFAULT6 = [0.212, 1.2931, 2.3065, 8.2956, 6.4133, 0.8334, 3.0194, 0.001, 1.8722, 0.1666, 0.796, 1.4835, 0.0614, 0.2629, 1.6483, 0.6014, 1.8729, 0.5425, 0.0912, 0.0658, 0.1542]

def rand_steps(kind):
    pick = rng.random()
    if pick < 0.15: return []
    if kind == 'learn':
        return rng.choice([[1, 10], [1], [10], [1, 10, 60], [5, 30, 1440], [15, 1440, 4320], [0.5, 3], [25]])
    return rng.choice([[10], [1, 10], [30], [10, 1440], [5]])

def rand_params():
    p = rng.random()
    if p < 0.3: return []
    w = [x * rng.uniform(0.6, 1.5) for x in DEFAULT6]
    if p < 0.4: w[17] = 0; w[18] = 0   # short term off
    if p < 0.5: return w[:19]          # FSRS-5 style
    return w

def rand_revlog(now):
    # a plausible-but-messy history: learning steps, reviews, lapses, filtered/cram, manual (set due / reset), rescheduled
    rows, t = [], (now - rng.randint(10, 200) * 86400) * 1000
    for _ in range(rng.randint(1, 9)):
        t += rng.randint(60, 40 * 86400) * 1000
        if t > now * 1000 - 60000: break
        kind = rng.choices([0, 1, 2, 3, 4, 5], [4, 6, 2, 1, 1, 1])[0]
        ease = 0 if kind in (4, 5) else rng.randint(1, 4)
        if kind == 0: ivl = rng.choice([-60, -600, -86400, 1, 3])
        elif kind == 2: ivl = rng.choice([-600, 1])
        else: ivl = rng.randint(1, 60)
        factor = 0 if (kind in (3, 4) and rng.random() < 0.5) else rng.choice([2500, 2300, 1300, 1050, 2800])
        rows.append(dict(id=t, ease=ease, ivl=ivl, lastIvl=rng.randint(0, 30), factor=factor, type=kind))
    return rows

cases = []
for i in range(N):
    fsrs = rng.random() < 0.65
    col.set_config('fsrs', fsrs)
    stws = rng.random() < 0.3
    col.set_config('fsrsShortTermWithStepsEnabled', stws)
    conf = col.decks.config_dict_for_deck_id(did)
    conf['new']['delays'] = rand_steps('learn')
    conf['new']['ints'] = [rng.choice([1, 1, 2, 3]), rng.choice([4, 4, 5, 7]), 0]
    conf['new']['initialFactor'] = rng.choice([2500, 2500, 2300, 2800])
    conf['lapse']['delays'] = rand_steps('relearn')
    conf['lapse']['mult'] = rng.choice([0.0, 0.0, 0.5, 0.2])
    conf['lapse']['minInt'] = rng.choice([1, 1, 2])
    conf['lapse']['leechFails'] = rng.choice([8, 8, 3, 1, 0])
    conf['lapse']['leechAction'] = rng.choice([0, 1])
    conf['rev']['ease4'] = rng.choice([1.3, 1.3, 1.5])
    conf['rev']['hardFactor'] = rng.choice([1.2, 1.2, 1.0, 0.8])
    conf['rev']['ivlFct'] = rng.choice([1.0, 1.0, 0.8, 1.2])
    conf['rev']['maxIvl'] = rng.choice([36500, 36500, 100, 30])
    params = rand_params() if fsrs else []
    conf['fsrsParams6'] = params if len(params) == 21 else []
    conf['fsrsParams5'] = params if len(params) == 19 else []
    conf['fsrsWeights'] = []
    conf['desiredRetention'] = rng.choice([0.9, 0.9, 0.85, 0.95, 0.8])
    conf['sm2Retention'] = rng.choice([0.9, 0.9, 0.85, 0.8])
    conf['ignoreRevlogsBeforeDate'] = rng.choice(['', '', '', '2026-11-01', '2026-12-10'])
    deck_dr = rng.choice([None, None, None, 80, 93])
    col.decks.update_config(conf)

    n = col.new_note(m); n['Front'] = 'q%d' % i; n['Back'] = 'a'; col.add_note(n, did)
    cid = n.card_ids()[0]
    today = col.sched.today
    now = int(time.time())
    t = rng.choice([0, 1, 1, 2, 2, 3])
    lsteps, rsteps = conf['new']['delays'], conf['lapse']['delays']
    st = dict(type=t, reps=rng.randint(0, 30), lapses=rng.randint(0, 12), factor=rng.choice([2500, 1300, 2100, 3100]))
    if t == 0:
        st.update(queue=0, due=rng.randint(1, 500), ivl=0, left=0, reps=0, lapses=0, factor=0, mem=None, lrt=None)
    else:
        mem = {'stability': round(rng.uniform(0.05, 400), 4), 'difficulty': round(rng.uniform(1, 10), 4)} if fsrs and rng.random() < 0.95 else None
        lrt_days = rng.randint(0, 120)
        lrt = now - lrt_days * 86400 - rng.randint(0, 80000)
        if rng.random() < 0.15: lrt = None
        if t == 2:
            ivl = rng.randint(1, 200)
            st.update(queue=2, due=today + rng.randint(-60, 3), ivl=ivl, left=0, mem=mem, lrt=lrt)
        else:
            steps = lsteps if t == 1 else rsteps
            total = len(steps)
            rem = rng.randint(1, max(1, total)) if total else 0
            st.update(queue=1, due=now - rng.randint(0, 3000), ivl=0 if t == 1 else rng.randint(1, 60), left=rem, mem=mem, lrt=lrt)
            if t == 1: st['factor'] = 0 if rng.random() < 0.5 else 2500
    st['revlog'] = rand_revlog(now) if t != 0 and (st['mem'] is None or rng.random() < 0.3) else []
    def setstate():
        c = col.get_card(cid)
        c.type, c.queue, c.due, c.ivl, c.factor, c.left, c.reps, c.lapses = st['type'], st['queue'], st['due'], st['ivl'], st['factor'], st['left'], st['reps'], st['lapses']
        c.memory_state = FsrsMemoryState(stability=st['mem']['stability'], difficulty=st['mem']['difficulty']) if st['mem'] else None
        c.last_review_time = st['lrt']
        col.update_card(c)
        col.db.execute('delete from revlog')
        col.tags.bulk_remove([n.id], 'leech')
        for r in st['revlog']:
            col.db.execute('insert into revlog (id,cid,usn,ease,ivl,lastIvl,factor,time,type) values (?,?,0,?,?,?,?,?,?)',
                           r['id'], cid, r['ease'], r['ivl'], r['lastIvl'], r['factor'], 5000, r['type'])
        d = col.decks.get(did); d['desiredRetention'] = deck_dr; col.decks.save(d)
    res = []
    ok = True
    for r in RATINGS:
        setstate()
        c = col.get_card(cid)
        try:
            states = col._backend.get_scheduling_states(cid)
            c.start_timer()
            before = int(time.time())
            col.sched.answer_card(col.sched.build_answer(card=c, states=states, rating=r))
        except Exception as e:
            ok = False; print('skip', i, e); break
        c = col.get_card(cid)
        log = col.db.first('select ease, ivl, lastIvl, factor, type from revlog where cid=? order by id desc limit 1', cid)
        tags = col.get_note(n.id).tags
        res.append(dict(type=c.type, queue=c.queue, due=c.due, ivl=c.ivl, factor=c.factor, left=c.left, reps=c.reps, lapses=c.lapses,
                        mem={'stability': c.memory_state.stability, 'difficulty': c.memory_state.difficulty} if c.memory_state else None,
                        lrt=c.last_review_time, dr=c.desired_retention, decay=c.decay, leech='leech' in tags,
                        log=dict(ease=log[0], ivl=log[1], lastIvl=log[2], factor=log[3], type=log[4]), now=before))
    if not ok: continue
    nd = col.sched._timing_today().next_day_at if hasattr(col.sched, '_timing_today') else None
    cases.append(dict(fsrs=fsrs, shortTermWithSteps=stws, deckDr=deck_dr / 100 if deck_dr else None,
                      conf={k: conf[k] for k in ('new', 'lapse', 'rev', 'fsrsParams6', 'fsrsParams5', 'fsrsWeights', 'desiredRetention', 'sm2Retention', 'ignoreRevlogsBeforeDate')},
                      card=dict(id=cid, **st), today=today, now=now, nextDayAt=nd, out=res))
os.makedirs(os.path.dirname(OUT), exist_ok=True)
json.dump(cases, open(OUT, 'w'))
print('wrote', len(cases), 'cases')
