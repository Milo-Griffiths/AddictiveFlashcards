// sched.js against real Anki: tests/fixtures/sched-cases.json holds random cards and what Anki 26.11 did with
// each answer (made by tests/anki/sched_cases.py). Run: node --test tests/sched.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const Sched = require('../sched.js');
const cases = require('./fixtures/sched-cases.json');

const near = (a, b) => Math.abs(a - b) <= 1e-4 * Math.max(1, Math.abs(b));
test('every answer matches what Anki did', () => {
  const bad = [];
  for (const [i, k] of cases.entries()) {
    const card = { ...k.card };
    const outs = Sched.outcomes(card, k.conf, { fsrs: k.fsrs, shortTermWithSteps: k.shortTermWithSteps, today: k.today, nextDayAt: k.nextDayAt, now: k.out[0].now, dr: k.deckDr, revlog: k.card.revlog });
    k.out.forEach((want, e) => {
      const got = outs[e], c = got.card, diffs = [];
      for (const f of ['type', 'queue', 'due', 'ivl', 'factor', 'left', 'reps', 'lapses', 'lrt']) if (c[f] !== want[f]) diffs.push(`${f} ${c[f]} != ${want[f]}`);
      if (!!c.mem !== !!want.mem) diffs.push(`mem ${JSON.stringify(c.mem)} != ${JSON.stringify(want.mem)}`);
      else if (c.mem && (!near(c.mem.stability, want.mem.stability) || !near(c.mem.difficulty, want.mem.difficulty))) diffs.push(`mem ${JSON.stringify(c.mem)} != ${JSON.stringify(want.mem)}`);
      if (k.fsrs && (c.dr !== Math.fround(want.dr) || c.decay !== Math.fround(want.decay))) diffs.push(`dr/decay ${c.dr}/${c.decay} != ${want.dr}/${want.decay}`);
      if (got.leeched !== want.leech) diffs.push(`leech ${got.leeched} != ${want.leech}`);
      for (const f of ['ease', 'ivl', 'lastIvl', 'factor', 'type']) if (got.log[f] !== want.log[f]) diffs.push(`log.${f} ${got.log[f]} != ${want.log[f]}`);
      if (diffs.length) bad.push(`case ${i} (fsrs ${k.fsrs}, type ${k.card.type}) ease ${e + 1}: ${diffs.join('; ')}`);
    });
  }
  assert.equal(bad.length, 0, `${bad.length} answers differ:\n${bad.slice(0, 30).join('\n')}`);
});
