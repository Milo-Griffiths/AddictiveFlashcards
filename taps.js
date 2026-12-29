'use strict';
/* Making sure a tap on a button does what it says (iPhone Home Screen apps especially).
   1. A press that never turns into a click. A finger went down and up on a button, but iOS sent no click: press it here.
   2. A tap that lands just under the header, in the gap above the card or on the card's top edge, was meant for the
      header button above it: press that, and never flip the card (Taps.header, used by the stage in app.js).
   3. After typing, iOS 26 can leave the page shifted where the keyboard pushed it, so what you see and what you touch
      no longer line up. Put it back once the keyboard is gone. */
const Taps = (() => {
  const SLOP = 14, HOLD = 700, WAIT = 320;
  let press = null, ghost = 0;   // ghost: until when a click is iOS's own late one for a press already dealt with (it could land on the sheet that press opened)
  addEventListener('pointerdown', (e) => {
    ghost = 0;   // a new touch: its click is a real one
    if (press) clearTimeout(press.timer);
    const b = e.isPrimary && e.pointerType !== 'mouse' && e.target.closest ? e.target.closest('button') : null;
    press = b && !b.disabled ? { b, id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now() } : null;
  }, true);
  addEventListener('pointermove', (e) => { if (press && !press.up && e.pointerId === press.id && Math.hypot(e.clientX - press.x, e.clientY - press.y) > SLOP) press = null; }, true);
  addEventListener('pointercancel', () => { if (press && !press.up) press = null; }, true);   // it became a scroll
  addEventListener('pointerup', (e) => {
    const p = press; if (!p || p.up || e.pointerId !== p.id) return;
    if (performance.now() - p.t > HOLD) { press = null; return; }
    p.up = true;
    p.timer = setTimeout(() => {
      if (press === p) press = null;
      if (!p.b.isConnected || p.b.disabled || !p.b.getClientRects().length) return;
      ghost = performance.now() + 500;
      p.b.click();
    }, WAIT);
  }, true);
  addEventListener('click', (e) => {
    const b = e.target.closest && e.target.closest('button');
    if (press && b === press.b) { clearTimeout(press.timer); press = null; }
    if (e.isTrusted && performance.now() < ghost) { ghost = 0; e.preventDefault(); e.stopImmediatePropagation(); }
  }, true);

  // The tap at (x, y) on the stage: true if it belonged to the header (and has been dealt with)
  function header(x, y, card, tapped = true) {   // tapped: from the touch itself, so its click is still to come
    const top = document.getElementById('top').getBoundingClientRect(), edge = card.getBoundingClientRect().top;
    if (y > Math.max(edge, top.bottom) + SLOP) return false;
    let best = null, far = 10;
    for (const b of document.querySelectorAll('#top button')) {
      const r = b.getBoundingClientRect(); if (r.width < 20 || b.disabled || getComputedStyle(b).pointerEvents === 'none') continue;
      const d = Math.max(r.left - x, x - r.right, 0);
      if (d < far) { far = d; best = b; }
    }
    if (best) { if (tapped) ghost = performance.now() + 500; best.click(); return true; }
    return y < edge;   // the gap above the card: nothing there to flip
  }

  // the header's own padding, beside and under its buttons, belongs to them too
  document.getElementById('top').addEventListener('click', (e) => { if (!e.target.closest('button') && e.isTrusted) header(e.clientX, e.clientY, document.getElementById('top'), false); });

  const typing = () => { const a = document.activeElement; return !!a && (a.isContentEditable || a.matches('input:not([type=checkbox]):not([type=range]), textarea, select')); };
  function settle() {
    if (typing()) return;
    const vv = window.visualViewport;
    if (!scrollY && !document.body.scrollTop && !(vv && vv.offsetTop > 0 && vv.scale === 1)) return;
    scrollTo(0, 1); scrollTo(0, 0); document.body.scrollTop = 0;
  }
  const soon = () => { for (const ms of [60, 350, 800]) setTimeout(settle, ms); };
  document.addEventListener('focusout', soon);
  if (window.visualViewport) visualViewport.addEventListener('resize', soon);
  document.addEventListener('visibilitychange', soon);
  return { header };
})();
