'use strict';
/* Every request to Anki goes through here (app.js and mirror.js), so there is one place that knows what's happening:
   what is being waited for and for how long, what went wrong last, and a short log of the latest syncs that Settings
   can show and copy. The log holds what was asked, how long it took and any error; never card text, the address or
   the password. */
const Net = (() => {
  const KEEP = 150, live = new Set();
  let log = [], gen = 0, last = Date.now(), saveT = 0, heard = 0, trying = 0;   // heard: when Anki last answered, or when this wait began; trying: requests between two goes
  try { log = JSON.parse(localStorage.getItem('flow.syncLog') || '[]'); } catch {}
  function note(what, ms, err, size) {
    last = Date.now();
    log.push({ t: last, w: what, ...(ms != null ? { ms: Math.round(ms) } : {}), ...(size ? { kb: Math.round(size / 1024) } : {}), ...(err ? { e: String(err).slice(0, 160) } : {}) });
    if (log.length > KEEP) log = log.slice(-KEEP);
    clearTimeout(saveT); saveT = setTimeout(save, 800);
  }
  function save() { clearTimeout(saveT); try { localStorage.setItem('flow.syncLog', JSON.stringify(log)); } catch {} }

  // kind: 'timeout' (no answer in time), 'network' (the request failed), 'http' (something else answered, not
  // AnkiConnect), 'anki' (Anki said no), 'storage' (this phone's storage), 'stopped' (you pressed Start again)
  function fail(kind, message, more) { return Object.assign(new Error(message), { kind }, more); }
  const nameOf = (body) => (body.method ? body.method : body.action === 'multi' ? 'multi: ' + [...new Set((body.params.actions || []).map((a) => a.action))].slice(0, 4).join(', ') + ` ×${(body.params.actions || []).length}` : body.action);

  // one request, answered with its JSON. Throws an error with a `kind`.
  async function post(url, body, timeout, headers = {}) {
    const me = { ctl: new AbortController(), t0: Date.now(), what: nameOf(body), stopped: false }, at = performance.now();
    let late = false;
    const tm = setTimeout(() => { late = true; me.ctl.abort(); }, timeout);
    if (!live.size && !trying) heard = Date.now();
    live.add(me); last = Date.now();
    try {
      const r = await fetch(url, { method: 'POST', body: JSON.stringify(body), signal: me.ctl.signal, headers });
      let j; try { j = await r.json(); } catch (e) { if (late || me.stopped || e.name !== 'SyntaxError') throw e; throw fail('http', `Something other than AnkiConnect answered (HTTP ${r.status})`, { status: r.status }); }
      note(me.what, performance.now() - at, j && j.error ? j.error.message || (typeof j.error === 'string' ? j.error : 'error') : null, r.headers ? +r.headers.get('content-length') : 0);
      heard = Date.now();
      return j;
    } catch (e) {
      const x = e.kind ? e : me.stopped ? fail('stopped', 'Stopped') : late ? fail('timeout', `No answer in ${Math.round(timeout / 1000)} s`) : fail('network', e.message || 'The request failed');
      note(me.what, performance.now() - at, x.message);
      throw x;
    } finally { clearTimeout(tm); live.delete(me); last = Date.now(); }
  }
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const passing = (e) => e.kind === 'timeout' || e.kind === 'network' || e.kind === 'http';
  // Asks up to three times when nothing came back: a phone changing network, waking up, or a computer that was busy
  // for a moment. Only for reading (asking twice changes nothing). fn is given how long to wait: a short time first,
  // so one lost request doesn't cost a minute, and the whole of it the last time.
  async function again(fn, most = 60000) {
    const g = gen;
    for (let i = 0; ; i++) {
      try { return await fn(Math.round(most / [4, 2, 1][i])); } catch (e) {
        if (i === 2 || !passing(e) || g !== gen) throw e;
        trying++; await wait([600, 2000][i]); setTimeout(() => { trying--; });
        if (g !== gen) throw fail('stopped', 'Stopped');
      }
    }
  }
  // this phone's own storage can hang for good on iOS (the app has to be closed and opened again): don't wait forever
  function within(p, ms = 45000) {
    let tm; const g = gen;
    return Promise.race([p, new Promise((_, no) => { tm = setTimeout(() => no(fail('storage', "This phone's storage isn't answering")), ms); })])
      .catch((e) => { if (!e.kind) e.kind = 'storage'; throw g !== gen ? fail('stopped', 'Stopped') : e; }).finally(() => clearTimeout(tm));
  }
  return {
    post, again, within, note, fail, save,
    stop() { gen++; for (const x of live) { x.stopped = true; x.ctl.abort(); } note('stopped'); },
    touch() { last = Date.now(); },
    // how long since Anki last answered while something is being asked, goes included (ms, 0 = nothing asked), and how
    // long nothing at all has happened
    waiting: () => (live.size || trying ? Date.now() - heard : 0),
    idle: () => (live.size || trying ? 0 : Date.now() - last),
    log: () => log,
  };
})();
addEventListener('pagehide', () => Net.save());
