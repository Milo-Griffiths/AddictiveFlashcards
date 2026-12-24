/* Decks shared by QR code, link or code (Flow's qrshare.js). A phone uploads the deck file it packed; anyone with
   the code can fetch it until it expires. Each deck is one KV value, `d:<code>`, which KV deletes by itself.
   POST /deck?name=&cards=[&code=&token=]   the file as the body → {code, token, expires}. With the code and token
                                            of an earlier upload it replaces that one, so its QR code keeps working.
   GET  /deck/<code>/info                   {name, cards, size, expires}
   GET  /deck/<code>                        the file
   POST /deck/<code>/stop?token=            deletes it */
const LETTERS = '23456789ABCDEFGHJKMNPQRSTVWXYZ';   // none that look like another (0/O, 1/I/L, U/V)
const CODE = new RegExp(`^[${LETTERS}]{8}$`);
export const DAYS = 30;
const MAX_BYTES = 24 * 1024 * 1024;   // KV holds 25 MiB in one value

function newCode() {
  let s = '';
  while (s.length < 8) for (const b of crypto.getRandomValues(new Uint8Array(16))) if (b < 240 && s.length < 8) s += LETTERS[b % 30];
  return s;
}
const newToken = () => [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');

// Answers a /deck request, or returns null if the path isn't one. `reply(body, status)` makes a JSON response.
export async function decks(req, env, reply, cors) {
  const url = new URL(req.url), [, root, code, what] = url.pathname.split('/');
  if (root !== 'deck') return null;
  const p = url.searchParams;

  if (!code) {
    if (req.method !== 'POST') return reply({ error: 'Not found' }, 404);
    const tooBig = () => reply({ error: 'This deck is too big for a QR code. Send the file instead.' }, 413);
    if (+(req.headers.get('Content-Length') || 0) > MAX_BYTES) return tooBig();
    const file = new Uint8Array(await req.arrayBuffer());
    if (file.length > MAX_BYTES) return tooBig();
    if (file.length < 4 || file[0] !== 0x50 || file[1] !== 0x4b) return reply({ error: "That isn't a deck file." }, 400);   // .apkg files are zips
    let id = '', token = '';
    if (CODE.test(p.get('code') || '')) {
      const { metadata } = await env.SUBS.getWithMetadata('d:' + p.get('code'), 'stream').then(done);
      if (metadata && metadata.token === p.get('token')) { id = p.get('code'); token = metadata.token; }
    }
    if (!id) {
      const { keys } = await env.SUBS.list({ prefix: 'd:' });
      if (keys.length >= +(env.MAX_DECKS || 30)) return reply({ error: 'The server is full of shared decks. Send the file instead.' }, 429);
      id = newCode(); token = newToken();
    }
    const expires = Date.now() + DAYS * 864e5;
    const metadata = { name: (p.get('name') || 'Flashcards').slice(0, 80), cards: Math.max(0, Math.floor(+p.get('cards')) || 0), size: file.length, expires, token };
    await env.SUBS.put('d:' + id, file, { expirationTtl: DAYS * 86400, metadata });
    return reply({ code: id, token, expires }, 200);
  }

  const gone = () => reply({ error: "There's no deck with that code. It may have expired, or been stopped by whoever shared it." }, 404);
  if (!CODE.test(code)) return gone();
  if (req.method === 'GET' && (!what || what === 'info')) {
    const { value, metadata } = await env.SUBS.getWithMetadata('d:' + code, 'stream');
    if (!value || !metadata) return gone();
    if (what) { await value.cancel(); const { name, cards, size, expires } = metadata; return reply({ name, cards, size, expires }, 200); }
    return new Response(value, { headers: { 'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-store', ...cors } });
  }
  if (req.method === 'POST' && what === 'stop') {
    const { metadata } = await env.SUBS.getWithMetadata('d:' + code, 'stream').then(done);
    if (metadata && metadata.token !== p.get('token')) return reply({ error: 'Only the phone that shared this deck can stop it.' }, 403);
    if (metadata) await env.SUBS.delete('d:' + code);
    return reply({ ok: true }, 200);
  }
  return reply({ error: 'Not found' }, 404);
}
// only the details were wanted: let go of the file
async function done(r) { if (r.value) await r.value.cancel(); return r; }
