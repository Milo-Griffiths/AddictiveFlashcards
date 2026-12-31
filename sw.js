// App-shell cache so the app opens instantly and works offline.
importScripts('remind-text.js');
const V = 'flow-v137';
const SHELL = ['./', 'index.html', 'style.css', 'themes.css', 'ambient.css', 'ambient.js', 'season.js', 'comeback.js', 'comeback.css', 'reverse.js', 'cardtext.js', 'cardsound.js', 'cardfmt.js', 'exstore.js', 'cardedit.js', 'vendor/katex/katex.js', 'vendor/katex/mhchem.js', 'vendor/katex/katex.css', 'recap.js', 'recap.css', 'touches.js', 'touches.css', 'net.js', 'syncui.js', 'taps.js', 'tint.js', 'app.js', 'map.js', 'map.css', 'answer.js', 'streak.js', 'streak.css', 'local.js', 'sched.js', 'mirror.js', 'apkg.js', 'share.js', 'stats.js', 'zoom.js', 'read.js', 'interact.js', 'search.js', 'remind.js', 'remind-text.js', 'backup.js', 'qrshare.js', 'setfind.js', 'manifest.webmanifest', 'icons/card-180.png', 'icons/card-192.png', 'icons/card-512.png', 'icons/card-maskable-512.png',
  'fonts/archivo-400-900.woff2', 'fonts/caveat-500-700.woff2', 'fonts/chakra-petch-400.woff2', 'fonts/chakra-petch-600.woff2', 'fonts/chakra-petch-700.woff2', 'fonts/courier-prime-400.woff2', 'fonts/courier-prime-700.woff2', 'fonts/fraunces-400-800.woff2', 'fonts/ibm-plex-mono-400.woff2', 'fonts/ibm-plex-mono-500.woff2', 'fonts/ibm-plex-mono-700.woff2', 'fonts/ibm-plex-sans.woff2', 'fonts/newsreader-400-700.woff2', 'fonts/newsreader-italic-400.woff2', 'fonts/patrick-hand-400.woff2', 'fonts/pixelify-sans-400-700.woff2', 'fonts/shantell-sans-400-700.woff2', 'fonts/silkscreen-400.woff2', 'fonts/silkscreen-700.woff2',
  'vendor/katex/fonts/KaTeX_AMS-Regular.woff2', 'vendor/katex/fonts/KaTeX_Caligraphic-Bold.woff2', 'vendor/katex/fonts/KaTeX_Caligraphic-Regular.woff2', 'vendor/katex/fonts/KaTeX_Fraktur-Bold.woff2', 'vendor/katex/fonts/KaTeX_Fraktur-Regular.woff2', 'vendor/katex/fonts/KaTeX_Main-Bold.woff2', 'vendor/katex/fonts/KaTeX_Main-BoldItalic.woff2', 'vendor/katex/fonts/KaTeX_Main-Italic.woff2', 'vendor/katex/fonts/KaTeX_Main-Regular.woff2', 'vendor/katex/fonts/KaTeX_Math-BoldItalic.woff2', 'vendor/katex/fonts/KaTeX_Math-Italic.woff2', 'vendor/katex/fonts/KaTeX_SansSerif-Bold.woff2', 'vendor/katex/fonts/KaTeX_SansSerif-Italic.woff2', 'vendor/katex/fonts/KaTeX_SansSerif-Regular.woff2', 'vendor/katex/fonts/KaTeX_Script-Regular.woff2', 'vendor/katex/fonts/KaTeX_Size1-Regular.woff2', 'vendor/katex/fonts/KaTeX_Size2-Regular.woff2', 'vendor/katex/fonts/KaTeX_Size3-Regular.woff2', 'vendor/katex/fonts/KaTeX_Size4-Regular.woff2', 'vendor/katex/fonts/KaTeX_Typewriter-Regular.woff2'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(V).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== V).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
// Network-first for our own files (so pushes to GitHub show up), falling back to the copy here offline.
// A weak signal doesn't fail, it just never answers: after WAIT the copy here is used. The rest of that launch then
// comes from here too, so it opens at once and never mixes two versions; an answer that comes too late isn't kept.
const WAIT = 2500;
let weakUntil = 0;
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith((async () => {
    const mine = () => caches.match(e.request, { ignoreSearch: true });
    if (Date.now() < weakUntil) { const r = await mine(); if (r) return r; }
    let late = false, tm = 0;
    const net = fetch(e.request).then((r) => {
      if (!late) { const copy = r.clone(); caches.open(V).then((c) => c.put(e.request, copy)); }
      return r;
    });
    const slow = new Promise((ok) => { tm = setTimeout(async () => { const r = await mine(); if (r) { late = true; weakUntil = Date.now() + 15000; ok(r); } }, WAIT); });   // (nothing here to use: keep waiting)
    try { return await Promise.race([net, slow]); } catch { return (await mine()) || caches.match('index.html'); } finally { clearTimeout(tm); }
  })());
});

/* ---------- study reminders ----------
   A scheduled GitHub Action sends an empty push at the times picked in Settings → Reminders. The words are
   worked out here, on the phone, from the snapshot the app keeps in IndexedDB, so they can say how many cards
   are due, how long that is and how the streak stands. iOS requires every push to show a notification. */
function readSnap() {
  return new Promise((res) => {
    const r = indexedDB.open('flowcards', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');   // same shape the app makes, if the app never ran
    r.onerror = () => res(null);
    r.onsuccess = () => {
      try {
        const q = r.result.transaction('kv').objectStore('kv').get('remind');
        q.onsuccess = () => res(q.result || null); q.onerror = () => res(null);
      } catch { res(null); }
    };
  });
}
self.addEventListener('push', (e) => {
  e.waitUntil(readSnap().then((snap) => {
    let msg; try { msg = reminderText(snap); } catch { msg = { title: 'Time for your flashcards', body: '', due: 0 }; }
    if (self.navigator.setAppBadge) (msg.due ? self.navigator.setAppBadge(msg.due) : self.navigator.clearAppBadge()).catch(() => {});
    return self.registration.showNotification(msg.title, { body: msg.body, tag: 'flow-remind', icon: 'icons/card-192.png', badge: 'icons/card-192.png', data: { url: './' } });
  }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((cs) => {
    const c = cs.find((x) => 'focus' in x);
    return c ? c.focus() : self.clients.openWindow('./');
  }));
});
