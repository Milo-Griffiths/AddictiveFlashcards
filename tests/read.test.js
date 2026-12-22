// Unit tests for the "In words" reading speed (read.js). Run: node --test tests/
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'read.js'), 'utf8');
// read.js is a browser script that defines `const Read`; run it in a fresh context and hand Read back
function load(globals = {}) {
  const ctx = vm.createContext({ ...globals });
  vm.runInContext(`${SRC}\n;globalThis.__Read = Read;`, ctx);
  return ctx.__Read;
}

test('syllables: words, including ones that are not said the way they are spelled', () => {
  const R = load();
  const words = { is: 1, chance: 1, probability: 5, function: 2, value: 2, values: 2, square: 1, squared: 1, counted: 2, simple: 2, ranges: 2,
    precisely: 3, statement: 2, element: 3, integers: 3, everywhere: 3, bijection: 3, isomorphism: 5, area: 3, real: 1, union: 2, CDF: 3, w: 3, x: 1 };
  for (const [w, n] of Object.entries(words)) assert.equal(R.syllables(w), n, w);
});

test('syllables: numbers and symbols count as they are said', () => {
  const R = load();
  const said = { '7': 2, '0': 2, '12': 1, '21': 3, '100': 3, '342': 7, '1,000': 3, '3.14': 4,
    'x² ≤ 9': 6, 'f(x)': 3, 'f⁻¹(y)': 5, 'f<sup>−1</sup>(y)': 5, 'f<sub>X</sub>(s)': 4, '2<sup>n</sup>': 4, '|A|': 3, 'P(A | B)': 6, '(b − a)': 4, 'x<y and y>z': 11 };
  // x² ≤ 9: "x squared is at most nine"; f(x): "f of x"; 342: "three hundred and forty-two"
  for (const [p, n] of Object.entries(said)) assert.equal(R.syllables(p), n, p);
});

test('normal speed: a moment to look, then the time its syllables take', () => {
  const R = load();
  assert.equal(R.dur('X', 'normal'), 700);                                    // never quicker than this
  assert.equal(R.dur('the number of elements in A', 'normal'), 450 + 190 * 9);
});

test('phrases as long on screen but with more to say get more time', () => {
  const R = load();
  assert.ok(R.dur('x² ≤ 9', 1) > R.dur('though', 1));
  assert.ok(R.dur('any id in a city', 1) > R.dur('which stretched', 1));
});

test('commas and full stops add a breath', () => {
  const R = load();
  const p = 'B has happened', n = R.dur(p, 1);
  assert.ok(R.dur(`${p},`, 1) > n);
  assert.ok(R.dur(`${p}.`, 1) > R.dur(`${p},`, 1));
});

test('a long phrase gets all the time it needs, with no cut-off', () => {
  const R = load();
  const p = 'the probability that at least one of the events happens';
  assert.equal(R.dur(`${p} ${p}`, 1), 450 + 190 * 2 * R.syllables(p));
});

test('each speed scales the time per phrase', () => {
  const R = load();
  const p = 'whenever s lies between a and b';
  const n = R.dur(p, 'normal');
  assert.equal(R.dur(p, 'slow'), Math.round(n * 1.5));
  assert.equal(R.dur(p, 'fast'), Math.round(n * 0.7));
  assert.equal(R.dur(p, 'faster'), Math.round(n * 0.5));
});

test('slower settings always give more time, for short, medium and capped phrases', () => {
  const R = load();
  for (const p of ['is', 'the number of elements in A', 'y'.repeat(150)]) {
    const t = ['slow', 'normal', 'fast', 'faster'].map((s) => R.dur(p, s));
    for (let i = 1; i < t.length; i++) assert.ok(t[i - 1] > t[i], `${p}: ${t}`);
  }
});

test('an unknown or missing speed falls back to normal', () => {
  const R = load();
  assert.equal(R.dur('is', 'warp'), 700);
  assert.equal(R.dur('is', undefined), 700);
});

test('with no speed given, the saved setting (cfg.readSpeed) is used', () => {
  assert.equal(load({ cfg: { readSpeed: 'slow' } }).dur('is'), 1050);
  assert.equal(load({ cfg: { readSpeed: 'faster' } }).dur('is'), 350);
  assert.equal(load({ cfg: {} }).dur('is'), 700);
});

test('HTML tags in a phrase are not read out', () => {
  const R = load();
  assert.equal(R.dur('the <b>density</b> of <i>X</i>', 'normal'), R.dur('the density of X', 'normal'));
});

test('the Settings slider covers exactly the speeds read.js allows, with normal in reach', () => {
  const R = load();
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const tag = /<input id="sReadSp"[^>]*>/.exec(html);
  assert.ok(tag, 'Settings has the reading speed slider');
  const at = (a) => parseFloat(new RegExp(`${a}="([^"]+)"`).exec(tag[0])[1]);
  assert.match(tag[0], /type="range"/);
  assert.equal(at('min'), R.MIN);
  assert.equal(at('max'), R.MAX);
  assert.equal(at('value'), 1);
  const steps = (1 - at('min')) / at('step');
  assert.ok(Math.abs(steps - Math.round(steps)) < 1e-9, 'normal (1×) is a stop on the slider');
});

test('a slider speed is how many times faster than normal', () => {
  const R = load();
  const p = 'whenever s lies between a and b', n = R.dur(p, 1);
  assert.equal(n, R.dur(p, 'normal'));
  assert.equal(R.dur(p, 2), Math.round(n / 2));
  assert.equal(R.dur(p, 0.5), n * 2);
  assert.equal(R.dur(p, 1.5), Math.round(n / 1.5));
  assert.equal(R.dur(p, '1.5'), Math.round(n / 1.5));   // a value straight off the slider
});

test('a faster slider position always gives less time per phrase', () => {
  const R = load();
  for (const p of ['is', 'the number of elements in A', 'y'.repeat(150)]) {
    let last = Infinity;
    for (let v = 0.5; v <= 2.001; v += 0.1) { const d = R.dur(p, v); assert.ok(d < last, `${p} at ${v}`); last = d; }
  }
});

test('speeds outside the slider are kept within it', () => {
  const R = load();
  assert.equal(R.dur('is', 9), R.dur('is', 2));
  assert.equal(R.dur('is', 0.1), R.dur('is', 0.5));
  assert.equal(R.dur('is', 0), 700);
  assert.equal(R.dur('is', -3), 700);
});

test('older saved speed names still mean the same as before', () => {
  const R = load();
  assert.equal(R.speedOf('normal'), 1);
  assert.equal(R.speedOf('faster'), 2);
  assert.ok(Math.abs(R.speedOf('slow') - 1 / 1.5) < 1e-9);
  assert.equal(load({ cfg: { readSpeed: 1.5 } }).dur('is'), Math.round(700 / 1.5));
});

const line = { s: 'a', p: [['x', 'x'], [' = ', 'equals'], ['1', '1.']] };

test('hasReadings: false with no readings anywhere', () => {
  const R = load();
  assert.equal(R.hasReadings({}, []), false);
  assert.equal(R.hasReadings(null, [[{ q: 'a', a: 'b' }]]), false);
});

test('hasReadings: an empty entry is not a reading', () => {
  const R = load();
  assert.equal(R.hasReadings({ 123: [] }, [[]]), false);
});

test('hasReadings: true when the readings file has one for any note', () => {
  const R = load();
  assert.equal(R.hasReadings({ 123: [line] }, []), true);
});

test('hasReadings: true when a card on the phone carries its own reading (demo deck, shared decks)', () => {
  const R = load();
  assert.equal(R.hasReadings({}, [[{ q: 'a' }, { q: 'b', rd: [line] }], []]), true);
  assert.equal(R.hasReadings({}, [[], [{ rd: [line] }]]), true);   // in the cards saved for later days
});

test('hasReadings: uses the app globals (rdAll, deck, ahead) when called with no arguments', () => {
  assert.equal(load({ rdAll: {}, deck: [], ahead: [] }).hasReadings(), false);
  assert.equal(load({ rdAll: { 5: [line] }, deck: [], ahead: [] }).hasReadings(), true);
  assert.equal(load({ rdAll: {}, deck: [{ rd: [line] }], ahead: [] }).hasReadings(), true);
});
