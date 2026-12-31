// Browser tests for sharing a deck by QR code, link and code, against the real server code (worker/) with a stand-in KV.
// Run: node --test tests/*.test.js. Needs Playwright with a Chromium; skipped if it isn't installed.
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

let chromium = null;
try { ({ chromium } = require('playwright')); } catch {}
const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.png': 'image/png', '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.webmanifest': 'application/manifest+json' };
const THEMES = ['classic', 'paper', 'print', 'terminal', 'graphite', 'chalk', 'blueprint', 'riso', 'letterpress', 'status', 'lcd', 'cork'];
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1';
const SCANNED = 'ABCD2345';

function kv() {
  const m = new Map(), text = (v) => (typeof v === 'string' ? v : Buffer.from(v).toString());
  return { m,
    async get(k, t) { const e = m.get(k); return e ? (t === 'json' ? JSON.parse(text(e.v)) : text(e.v)) : null; },
    async getWithMetadata(k) { const e = m.get(k); return e ? { value: new Blob([e.v]).stream(), metadata: e.metadata } : { value: null, metadata: null }; },
    async put(k, v, o = {}) { m.set(k, { v, metadata: o.metadata, ttl: o.expirationTtl }); },
    async delete(k) { m.delete(k); },
    async list({ prefix }) { return { keys: [...m.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })), list_complete: true }; } };
}
// a camera that sees only this QR code (grey y4m frames)
function qrVideo(text) {
  const qrcode = require('../vendor/qrcode.js'), qr = qrcode(0, 'M'); qr.addData(text); qr.make();
  const n = qr.getModuleCount(), W = 640, H = 480, s = 9, x0 = (W - n * s) >> 1, y0 = (H - n * s) >> 1, y = Buffer.alloc(W * H, 235);
  for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) { const i = Math.floor((r - y0) / s), j = Math.floor((c - x0) / s); if (i >= 0 && j >= 0 && i < n && j < n && qr.isDark(i, j)) y[r * W + c] = 16; }
  const frame = Buffer.concat([Buffer.from('FRAME\n'), y, Buffer.alloc((W * H) / 2, 128)]);
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'qr-')), 'cam.y4m');
  fs.writeFileSync(f, Buffer.concat([Buffer.from(`YUV4MPEG2 W${W} H${H} F10:1 Ip A1:1 C420jpeg\n`), frame, frame, frame]));
  return f;
}

test('the shared-deck server', async () => {
  const { default: worker } = await import('../worker/src/index.js');
  const env = { SUBS: kv(), ALLOWED_ORIGINS: 'https://flow.example', MAX_DECKS: '2' };
  const call = (p, o = {}, origin = 'https://flow.example') => worker.fetch(new Request('https://s.example' + p, { ...o, headers: { Origin: origin, ...(o.headers || {}) } }), env);
  const zip = (n = 10) => { const b = new Uint8Array(n); b.set([0x50, 0x4b, 3, 4]); return b; };
  const up = (q = '', body = zip()) => call('/deck?name=French&cards=3' + q, { method: 'POST', body });

  assert.equal((await call('/deck?name=x', { method: 'POST', body: zip() }, 'https://other.example')).status, 403);
  assert.equal((await up('', new TextEncoder().encode('hello'))).status, 400);
  assert.equal((await up('', zip(24 * 1024 * 1024 + 1))).status, 413);
  const a = await (await up()).json();
  assert.match(a.code, /^[2-9A-HJKMNP-TV-Z]{8}$/);
  assert.equal(env.SUBS.m.get('d:' + a.code).ttl, 30 * 86400);
  const info = await (await call(`/deck/${a.code}/info`)).json();
  assert.deepEqual([info.name, info.cards, info.size, 'token' in info], ['French', 3, 10, false]);
  assert.equal((await (await call('/deck/' + a.code)).arrayBuffer()).byteLength, 10);
  // the same phone replaces its deck; a wrong token gets a new code; then the server is full
  assert.equal((await (await up(`&code=${a.code}&token=${a.token}`, zip(20))).json()).code, a.code);
  assert.notEqual((await (await up(`&code=${a.code}&token=nope`)).json()).code, a.code);
  assert.equal((await up()).status, 429);
  assert.equal((await call(`/deck/${a.code}/stop?token=nope`, { method: 'POST' })).status, 403);
  assert.equal((await call(`/deck/${a.code}/stop?token=${a.token}`, { method: 'POST' })).status, 200);
  assert.equal((await call(`/deck/${a.code}/info`)).status, 404);
  assert.equal((await call('/deck/p:abc/info')).status, 404);
  assert.match((await (await call('/key')).json()).key, /^[\w-]+$/);   // reminders still work
});

test('sharing a deck by QR code', { skip: !chromium && 'Playwright is not installed' }, async (t) => {
  const { default: worker } = await import('../worker/src/index.js');
  const srv = await new Promise((ok) => { const s = http.createServer((req, res) => {
    const f = path.join(ROOT, decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/\/$/, '/index.html'));
    if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
  }).listen(0, () => ok(s)); });
  const url = `http://localhost:${srv.address().port}/`, env = { SUBS: kv(), ALLOWED_ORIGINS: '' };
  const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${qrVideo(`${url}#d=${SCANNED}`)}`] });
  t.after(async () => { await browser.close(); srv.close(); });
  let down = false;
  const phone = async (hash = '', opt = {}) => {
    const { source = 'phone', ...rest } = opt;
    const ctx = await browser.newContext({ viewport: { width: 390, height: 780 }, serviceWorkers: 'block', ...rest });
    await ctx.route('https://addictiveflashcards.*/**', async (r) => {
      if (down) return r.abort();
      const q = r.request(), res = await worker.fetch(new Request(q.url(), { method: q.method(), headers: { ...(await q.allHeaders()), origin: url.slice(0, -1) }, body: q.method() === 'POST' ? q.postDataBuffer() : undefined }), env);
      await r.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body: Buffer.from(await res.arrayBuffer()) });
    });
    const page = await ctx.newPage(), errors = []; page.on('pageerror', (e) => errors.push(e.message));
    await page.addInitScript((source) => { if (!localStorage.getItem('fc.cfg')) localStorage.setItem('fc.cfg', JSON.stringify({ source, sound: false })); window.shared_ = []; navigator.share = async (x) => { window.shared_.push(x); }; }, source);
    await page.goto(url + hash); await page.waitForFunction(() => typeof QrShare !== 'undefined');
    return { page, errors };
  };
  const fill = (page, cards) => page.evaluate(async ([cards, PNG]) => {
    const M = { id: 1, name: 'Basic', type: 0, flds: ['Front', 'Back'], tmpls: [{ name: 'Card 1', qfmt: '{{Front}}', afmt: '{{FrontSide}}<hr id=answer>{{Back}}' }] };
    const notes = [], cs = [];
    cards.forEach(([q, a], i) => { const id = 1001 + i; notes.push({ id, guid: 'g' + id, mid: 1, tags: ['Topic::French'], flds: [q, a] }); cs.push({ id, nid: id, did: 5, ord: 0, type: 0, queue: 0, due: i + 1, ivl: 0, left: 0, reps: 0, lapses: 0, s: 0, d: 0, lr: 0, first: 0 }); });
    await Local.merge({ models: { 1: M }, decks: { 5: { id: 5, name: 'French', conf: null } }, notes, cards: cs, revlog: [], media: { 'a.png': await (await fetch('data:image/png;base64,' + PNG)).blob(), [EX_FILE]: new Blob([JSON.stringify({ 1001: '<p>From Latin</p><img src=x onerror="window.pwned=1">' })]) } });
    await sync(true, true); openSheet(); openGroup('gShare'); $('#sDeck').value = 'French'; $('#sDeck').dispatchEvent(new Event('change'));
  }, [cards, PNG]);
  const texts = (page) => page.evaluate(async () => { const ids = await Local.call('findCards', { query: 'deck:*' }); return (await Local.call('cardsInfo', { cards: ids })).map((c) => c.question).sort(); });

  const evil = 'evil <b onclick="window.pwned=1">x</b><script>window.pwned=1</script>';
  const me = await phone(); await fill(me.page, [['bonjour <img src="a.png">', 'hello'], ['merci', 'thanks'], [evil, 'y']]);
  let code = '';

  await t.test('makes a QR code that reads back as the link', async () => {
    const { page } = me;
    assert.equal(await page.isHidden('#sQr'), true);
    await page.click('#sShare'); await page.waitForSelector('#sQr:visible');
    await page.click('#sQr'); await page.waitForSelector('#qrBox:visible');
    code = (await page.textContent('#qrCode')).replace('-', '');
    const read = await page.evaluate(async () => {
      await new Promise((r) => { const s = document.createElement('script'); s.src = 'vendor/jsqr.js'; s.onload = r; document.head.append(s); });
      const i = new Image(); i.src = 'data:image/svg+xml,' + encodeURIComponent(document.querySelector('#qrPic svg').outerHTML.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300"')); await i.decode();
      const c = document.createElement('canvas'); c.width = c.height = 300; const x = c.getContext('2d'); x.drawImage(i, 0, 0, 300, 300);
      return jsQR(x.getImageData(0, 0, 300, 300).data, 300, 300).data;
    });
    assert.equal(read, `${url}#d=${code}`);
    await page.click('#qrSend');
    assert.equal(await page.evaluate(() => window.shared_[0].url), read);
    env.SUBS.m.set('d:' + SCANNED, env.SUBS.m.get('d:' + code));   // what the test camera sees
  });

  await t.test('a friend adds it from the link, with pictures and explanations but nothing that runs', async () => {
    const { page, errors } = await phone('#d=' + code);
    await page.waitForSelector('#gotAdd:visible');
    assert.equal(await page.textContent('#gotName'), 'French');
    assert.match(await page.textContent('#gotAbout'), /^3 cards/);
    assert.equal((await texts(page)).length, 0);   // nothing is added without a tap
    await page.click('#gotAdd'); await page.waitForSelector('#sMsg.ok');
    assert.match(await page.textContent('#sMsg'), /Added 3 cards from “French”/);
    assert.equal(await page.isHidden('#sGot'), true); assert.equal(new URL(page.url()).hash, '');
    const got = (await texts(page)).join('|');
    assert.match(got, /bonjour/); assert.doesNotMatch(got, /onclick|<script/i);
    const ex = await page.evaluate(async () => atob((await Local.call('retrieveMediaFile', { filename: EX_FILE }))));
    assert.match(ex, /From Latin/); assert.doesNotMatch(ex, /onerror/);
    assert.ok(await page.evaluate(() => Local.call('retrieveMediaFile', { filename: 'a.png' })));
    assert.deepEqual(errors, []);
  });

  await t.test('a friend types the code, or scans it', async () => {
    const { page, errors } = await phone();
    await page.click('text=Got a code from a friend?'); await page.waitForSelector('#sCode:visible');
    await page.fill('#sCode', 'hello'); await page.click('#sCodeGo');
    assert.match(await page.textContent('#getMsg'), /8 letters/);
    await page.fill('#sCode', `${code.slice(0, 4)} - ${code.slice(4)}`.toLowerCase()); await page.press('#sCode', 'Enter');
    await page.waitForSelector('#gotAdd:visible'); assert.equal(await page.textContent('#gotName'), 'French');
    await page.click('#gotNo'); assert.equal(await page.isHidden('#sGot'), true);
    await page.click('#sScan'); await page.waitForSelector('#gotAdd:visible', { timeout: 15000 });
    assert.equal(await page.isHidden('#scan'), true);
    assert.equal(await page.evaluate(() => document.querySelector('#scanVid').srcObject), null);
    await page.click('#gotAdd'); await page.waitForSelector('#sMsg.ok');
    assert.equal((await texts(page)).length, 3);
    assert.deepEqual(errors, []);
  });

  await t.test('an iPhone browser tab shows the code for the Home Screen app', async () => {
    const { page } = await phone('#d=' + code, { userAgent: IPHONE });
    await page.waitForSelector('#gotCode:visible');
    assert.equal((await page.textContent('#gotCode')).replace('-', ''), code);
    assert.match(await page.textContent('#gotAdd'), /Copy the code/);
    await page.click('#gotHere'); assert.match(await page.textContent('#gotAdd'), /Add this deck/);
    await page.click('#gotAdd'); await page.waitForSelector('#sMsg.ok');
  });

  await t.test('someone using Anki can keep the file, or add it to the phone', async () => {
    const { page } = await phone('#d=' + code, { source: 'anki' });
    await page.waitForSelector('#gotFile:visible');
    await page.click('#gotAdd');
    await page.waitForFunction(() => typeof cfg !== 'undefined' && cfg.source === 'phone' && typeof QrShare !== 'undefined');
    await page.waitForTimeout(500);
    assert.equal(await page.isHidden('#sGot'), true);   // the reload doesn't offer it again
    assert.equal((await texts(page)).length, 3);
  });

  await t.test('updating keeps the code, stopping ends it, and no connection is explained', async () => {
    const { page, errors } = me;
    await page.evaluate(() => { closeSheet(); openSheet(); openGroup('gShare'); });
    await page.click('#sShare'); await page.waitForFunction(() => /Update/.test(document.querySelector('#sQr').textContent));
    await page.click('#sQr'); await page.waitForFunction(() => shared === null && !document.querySelector('#qrBox').hidden);
    assert.equal((await page.textContent('#qrCode')).replace('-', ''), code);
    await page.click('#qrStop'); assert.ok(env.SUBS.m.has('d:' + code));
    await page.click('#qrStop'); await page.waitForSelector('#qrBox', { state: 'hidden' });
    assert.equal(env.SUBS.m.has('d:' + code), false);
    const friend = await phone('#d=' + code); await friend.page.waitForFunction(() => /expired/.test(document.querySelector('#gotAbout').textContent));
    down = true;
    await page.click('#sShare'); await page.waitForSelector('#sQr:visible'); await page.click('#sQr');
    await page.waitForFunction(() => /Couldn't reach the server/.test(document.querySelector('#qrMsg').textContent));
    assert.equal(await page.isDisabled('#sQr'), false); down = false;
    assert.deepEqual(errors, []);
  });

  await t.test('fits a small phone in every theme', async () => {
    const { page } = me; await page.click('#sQr'); await page.waitForSelector('#qrBox:visible');
    await page.setViewportSize({ width: 320, height: 568 });
    await page.evaluate((c) => { location.hash = 'd=' + c; }, SCANNED); await page.waitForSelector('#gotAdd:visible');
    for (const th of THEMES) {
      const bad = await page.evaluate((th) => { cfg.theme = th; applyTheme(th); openGroup('gShare');
        return [...document.querySelectorAll('#sGot *, #sGet *, #sShareBox *')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && !e.closest('svg, .hsw') && (r.right > 321 || r.left < 0 || e.scrollWidth > e.clientWidth + 1 && e.clientWidth && e.tagName !== 'INPUT'); }).map((e) => e.id || e.tagName); }, th);
      assert.deepEqual(bad, [], th);
      if (process.env.SHOTS) for (const id of ['sGot', 'sGet', 'sShareBox']) await page.locator('#' + id).screenshot({ path: `${process.env.SHOTS}/${th}-${id}.png` });
    }
  });
});
