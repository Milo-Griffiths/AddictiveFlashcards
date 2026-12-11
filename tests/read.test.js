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

test('normal speed keeps the original timing: short phrases get at least 1.15 s', () => {
  const R = load();
  assert.equal(R.dur('is', 'normal'), 1150);
  assert.equal(R.dur('X', 'normal'), 1150);
  // 700 + 50 per character in between
  const p = 'The density of X at s';   // 21 characters
  assert.equal(R.dur(p, 'normal'), 700 + 50 * p.length);
});

test('long phrases are capped so a step never drags', () => {
  const R = load();
  assert.equal(R.dur('x'.repeat(200), 'normal'), 3400);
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
  assert.equal(R.dur('is', 'warp'), 1150);
  assert.equal(R.dur('is', undefined), 1150);
});

test('with no speed given, the saved setting (cfg.readSpeed) is used', () => {
  assert.equal(load({ cfg: { readSpeed: 'slow' } }).dur('is'), 1725);
  assert.equal(load({ cfg: { readSpeed: 'faster' } }).dur('is'), 575);
  assert.equal(load({ cfg: {} }).dur('is'), 1150);
});

test('HTML tags in a phrase do not count towards its length', () => {
  const R = load();
  assert.equal(R.dur('f<sub>X</sub>(s) is a density', 'normal'), R.dur('fX(s) is a density', 'normal'));
});

test('the speed list offered in Settings matches the speeds read.js knows', () => {
  const R = load();
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const sel = /<select id="sReadSp">([\s\S]*?)<\/select>/.exec(html);
  assert.ok(sel, 'Settings has the reading speed select');
  const values = [...sel[1].matchAll(/value="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(values.sort(), Object.keys(R.SPEEDS).sort());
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
