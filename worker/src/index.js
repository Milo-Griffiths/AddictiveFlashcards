/* Flow Cards reminder server. Phones sign themselves up from Flow's settings; once an hour it sends a push
   to each phone whose reminder time it is, unless that phone already said today's goal is done. The push
   carries no card data: the phone writes the words itself from its own cards.
   It also holds decks shared by QR code for a while (decks.js).
   KV keys: `vapid` (this server's push key pair, made on first use), `p:<id>` per phone and `d:<code>` per shared deck. */
import { makeVapid, sendPush } from './push.js';
import { decks } from './decks.js';

const SUBJECT = 'https://github.com/Milo-Griffiths/AddictiveFlashcards';
const json = (body, status, cors) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...cors } });
const idOf = async (endpoint) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(endpoint)))].slice(0, 12).map((b) => b.toString(16).padStart(2, '0')).join('');
// Flow's day starts at 4am, like Anki's
const studyDay = (tz, now = Date.now()) => new Date(now - 4 * 3600e3).toLocaleDateString('en-CA', { timeZone: tz });
const hourIn = (tz, now = Date.now()) => +new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hourCycle: 'h23', timeZone: tz }).format(now);
const validTz = (tz) => { try { new Intl.DateTimeFormat('en-GB', { timeZone: tz }); return true; } catch { return false; } };

async function vapid(env) {
  let v = await env.SUBS.get('vapid', 'json');
  if (!v) { v = await makeVapid(); await env.SUBS.put('vapid', JSON.stringify(v)); }
  return v;
}
function cleanSub(s) {
  const sub = s && s.sub;
  if (!sub || typeof sub.endpoint !== 'string' || !/^https:\/\//.test(sub.endpoint) || sub.endpoint.length > 1000 || !sub.keys || !sub.keys.p256dh || !sub.keys.auth) return null;
  const at = (Array.isArray(s.at) ? s.at : []).map(Number).filter((h) => Number.isInteger(h) && h >= 0 && h < 24).slice(0, 4);
  return { sub: { endpoint: sub.endpoint, keys: { p256dh: String(sub.keys.p256dh), auth: String(sub.keys.auth) } },
    tz: validTz(s.tz) ? s.tz : 'Europe/London', at, day: String(s.day || ''), met: !!s.met };
}

export default {
  async fetch(req, env) {
    const origin = req.headers.get('Origin') || '';
    const allowed = (env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
    const ok = allowed.includes(origin) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
    const cors = ok ? { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'GET, POST', 'Access-Control-Allow-Headers': 'Content-Type', Vary: 'Origin' } : {};
    if (req.method === 'OPTIONS') return new Response(null, { status: ok ? 204 : 403, headers: cors });
    const path = new URL(req.url).pathname;
    if (req.method === 'GET' && path === '/') return new Response('Flow Cards reminder server is running.\n');
    if (!ok) return json({ error: 'This site is not allowed to use this reminder server.' }, 403, cors);

    const deck = await decks(req, env, (body, status) => json(body, status, cors), cors);
    if (deck) return deck;

    if (req.method === 'GET' && path === '/key') return json({ key: (await vapid(env)).pub }, 200, cors);
    if (req.method !== 'POST') return json({ error: 'Not found' }, 404, cors);
    let body; try { body = await req.json(); } catch { return json({ error: 'Bad request' }, 400, cors); }
    const endpoint = body && body.sub && body.sub.endpoint;
    if (typeof endpoint !== 'string') return json({ error: 'No subscription' }, 400, cors);
    const key = 'p:' + (await idOf(endpoint));

    if (path === '/sub') {                      // sign up, or change times
      const rec = cleanSub(body);
      if (!rec) return json({ error: 'Bad subscription' }, 400, cors);
      const old = await env.SUBS.get(key);
      if (!old) {
        const { keys } = await env.SUBS.list({ prefix: 'p:' });
        if (keys.length >= +(env.MAX_PHONES || 20)) return json({ error: 'This reminder server is full.' }, 429, cors);
      }
      await env.SUBS.put(key, JSON.stringify(rec));
      return json({ ok: true }, 200, cors);
    }
    if (path === '/progress') {                 // today's goal done, or not any more
      const rec = await env.SUBS.get(key, 'json');
      if (!rec) return json({ error: 'Not signed up' }, 404, cors);
      const day = String(body.day || ''), met = !!body.met;
      if (rec.day !== day || rec.met !== met) { rec.day = day; rec.met = met; await env.SUBS.put(key, JSON.stringify(rec)); }
      return json({ ok: true }, 200, cors);
    }
    if (path === '/unsub') { await env.SUBS.delete(key); return json({ ok: true }, 200, cors); }
    if (path === '/test') {                     // send one now, to check it works
      const rec = await env.SUBS.get(key, 'json');
      if (!rec) return json({ error: 'Not signed up' }, 404, cors);
      let status = 0;
      try { status = await sendPush(rec.sub, JSON.stringify({ kind: 'test' }), await vapid(env), SUBJECT); } catch (e) { console.error('test push failed', e); }
      if (status === 404 || status === 410) await env.SUBS.delete(key);
      return json({ ok: status >= 200 && status < 300, status }, 200, cors);
    }
    return json({ error: 'Not found' }, 404, cors);
  },

  async scheduled(event, env, ctx) {
    ctx.waitUntil(remindAll(env, event.scheduledTime || Date.now()));
  },
};

export async function remindAll(env, now = Date.now(), fetcher = fetch) {
  const v = await vapid(env), sent = [];
  let cursor;
  do {
    const page = await env.SUBS.list({ prefix: 'p:', cursor });
    for (const { name } of page.keys) {
      const rec = await env.SUBS.get(name, 'json');
      if (!rec || !rec.at.includes(hourIn(rec.tz, now))) continue;
      if (rec.met && rec.day === studyDay(rec.tz, now)) continue;   // already done today: no nagging
      try {
        const status = await sendPush(rec.sub, JSON.stringify({ kind: 'remind' }), v, SUBJECT, fetcher);
        if (status === 404 || status === 410) await env.SUBS.delete(name);
        sent.push([name, status]);
      } catch (e) { console.error('push failed', name, e); }
    }
    cursor = page.list_complete ? null : page.cursor;
  } while (cursor);
  console.log('reminders', JSON.stringify(sent));
  return sent;
}
