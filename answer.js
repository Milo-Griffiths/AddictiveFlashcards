/* Flow Cards — how a card leaves when you answer it, in each theme's own style.
   Every theme has its own move for Again, Hard, Good and Easy: the card's exit, a mark on the card as it goes
   (a pencil tick, a rubber stamp, a chalk stroke…) and a few particles. Hard is always quieter than Good,
   Easy a little more than Good, and Again its own thing.
   It must never slow a review down: the next card is live underneath straight away, the leaving card
   ignores touches, and every exit is over within about a third of a second. */
const AnswerFX = (() => {
  const NAME = { 1: 'again', 2: 'hard', 3: 'good', 4: 'easy' };
  const WORD = { 1: 'Again', 2: 'Hard', 3: 'Good', 4: 'Easy' };
  const DIR = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] };
  const rnd = (a, b) => a + Math.random() * (b - a);
  const pick = (a) => a[(Math.random() * a.length) | 0];
  const cssVar = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  const SVGNS = 'http://www.w3.org/2000/svg';

  // ---------- the card's exit ----------
  // frames: [[offset, dx, dy, rot, sx, sy, opacity, extra]] relative to where the swipe left the card
  function fly(c, frames, dur, easing = 'cubic-bezier(.45,0,.75,.45)', origin) {
    const { el, base } = c;
    if (origin) el.style.transformOrigin = origin;
    // `easing` is the last stretch (the flight itself); the little moves before it ease out
    const kf = frames.map(([offset, dx = 0, dy = 0, rot = 0, sx = 1, sy = sx, op = 1, extra = {}], i) => ({
      offset, opacity: op, transform: `${base} translate(${dx}px, ${dy}px) rotate(${rot}deg) scale(${sx}, ${sy})`,
      easing: i === frames.length - 2 ? easing : 'cubic-bezier(.2,.7,.3,1)', ...extra,
    }));
    return el.animate(kf, { duration: dur, fill: 'forwards' });
  }
  // how far off screen in the swipe's direction (k = 1: just past the edge)
  const out = (c, k = 1) => [c.d[0] * innerWidth * 1.3 * k, c.d[1] * innerHeight * 1.15 * k];

  // ---------- marks drawn on the leaving card ----------
  // paths are drawn in, one after another, over `dur` ms (pathLength=1 so any path draws the same way)
  function mark(c, paths, o = {}) {
    const svg = document.createElementNS(SVGNS, 'svg');
    svg.setAttribute('viewBox', '0 0 100 100'); svg.setAttribute('class', 'amark' + (o.cls ? ' ' + o.cls : ''));
    const size = o.size || 120;
    svg.style.width = svg.style.height = size + 'px';
    if (o.at) { svg.style.left = o.at[0] + 'px'; svg.style.top = o.at[1] + 'px'; }
    if (o.filter) svg.innerHTML = o.filter;
    const per = (o.dur || 120) / paths.length;
    paths.forEach((p, i) => {
      const e = document.createElementNS(SVGNS, 'path');
      e.setAttribute('d', p.d || p); e.setAttribute('pathLength', '1');
      e.setAttribute('stroke', p.color || o.color || c.col); e.setAttribute('stroke-width', p.w || o.w || 7);
      if (p.op || o.op) e.setAttribute('opacity', p.op || o.op);
      if (o.filter) e.setAttribute('filter', 'url(#af-rough)');
      if (p.dx || p.dy) e.setAttribute('transform', `translate(${p.dx || 0} ${p.dy || 0})`);
      svg.appendChild(e);
      if (o.instant) return;
      e.style.strokeDasharray = '1 1'; e.style.strokeDashoffset = '1';
      e.animate([{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], { duration: per, delay: (p.after ?? i) * per, easing: 'cubic-bezier(.3,.6,.4,1)', fill: 'forwards' });
    });
    c.el.appendChild(svg);
    return svg;
  }
  // a rubber stamp slammed onto the card
  function stamp(c, text, rot) {
    const s = document.createElement('div');
    s.className = 'astamp'; s.textContent = text; s.style.color = c.col; s.style.setProperty('--r', rot + 'deg');
    c.el.appendChild(s);
    s.animate([{ transform: `translate(-50%,-50%) rotate(${rot}deg) scale(2.3)`, opacity: 0 },
      { transform: `translate(-50%,-50%) rotate(${rot}deg) scale(.94)`, opacity: 0.92, offset: 0.75 },
      { transform: `translate(-50%,-50%) rotate(${rot}deg) scale(1)`, opacity: 0.9 }], { duration: 110, easing: 'cubic-bezier(.5,0,1,.6)', fill: 'forwards' });
  }

  // ---------- canvas helpers ----------
  const P = (o) => FX.add(Object.assign({ life: 1, decay: 0.02, s: 2, glow: false, g: 0.15, drag: 0.95, vx: 0, vy: 0 }, o));
  function spray(x, y, n, o, speed = [1, 5], angle = [0, 6.283]) {
    for (let i = 0; i < n; i++) {
      const a = rnd(angle[0], angle[1]), sp = rnd(speed[0], speed[1]);
      P(Object.assign({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp }, typeof o === 'function' ? o(i) : o));
    }
  }
  // a thin circle that opens out and fades
  const ring = (x, y, col, r, dur = 0.45, w = 1.5, delay = 0, a0 = 0.8) => FX.effect(dur, (k) => {
    const cx = FX.ctx, e = 1 - Math.pow(1 - k, 3);
    cx.globalAlpha = (1 - k) * a0; cx.strokeStyle = col; cx.lineWidth = w;
    cx.beginPath(); cx.arc(x, y, 6 + r * e, 0, 6.283); cx.stroke();
  }, delay);

  /* ---------- the themes ----------
     each gets c = { el, rect, cx, cy (card centre), x, y (where the finger let go), d (direction), ease, col (the theme's
     colour for that answer), heat (streak 0..1), combo } and starts the card's exit plus its own touches */
  const T = {};

  // Classic: the glowing burst, sharper for Good, brighter and rising for Easy, a dull drop for Again
  T.classic = (c) => {
    const [ox, oy] = out(c), r = c.d[0] * 20, gold = c.combo >= 3 ? 0.25 + Math.min(c.combo, 20) / 40 : 0, pw = 1 + c.heat * 1.2;
    if (c.ease === 1) {
      fly(c, [[0], [0.18, -c.d[0] * 10, -6, -c.d[0] * 3], [1, c.d[0] * innerWidth * 0.5, innerHeight * 0.95, c.d[0] ? c.d[0] * 30 : 18, 0.94, 0.94, 0]], 380, 'cubic-bezier(.5,0,.85,.5)');
      FX.shatter(c.x, c.y); flash('again'); return;
    }
    if (c.ease === 2) {
      fly(c, [[0], [1, ox * 0.9, oy * 0.9, r * 0.5, 0.95, 0.95, 0]], 330, 'cubic-bezier(.4,0,.7,.5)');
      FX.burst(c.x, c.y, 14, c.col, 0.6, 0); return;
    }
    const easy = c.ease === 4;
    fly(c, [[0], [0.25, c.d[0] * 14, c.d[1] * 14, r * 0.1, easy ? 1.05 : 1.03], [1, ox, oy, r * (easy ? 1.3 : 1), 1, 1, 0]], easy ? 270 : 300);
    FX.burst(c.x, c.y, (easy ? 40 : 28) + c.combo * 3, c.col, (easy ? 1.25 : 1) * pw, gold);
    ring(c.x, c.y, c.col, easy ? 130 : 90, 0.45, 2.5);
    if (easy) {
      ring(c.x, c.y, '#ffffff', 170, 0.55, 1.5, 0.06, 0.5);
      spray(c.x, c.y, 14, () => ({ kind: 'star', c: pick(['#fff', c.col, '#fff1b8']), s: rnd(2, 4), g: -0.06, drag: 0.97, decay: rnd(0.012, 0.02), glow: true, vr: 0.2 }), [1, 4], [-2.6, -0.5]);
    }
    if (c.combo >= 3) FX.wave(c.x, c.y, '#ffd75e', 60 + c.combo * 4, 0.35);
  };

  // Paper: a pencil mark on the index card (a tick, a ringed tick, a wobble, a cross) as it slides off the desk
  T.paper = (c) => {
    const [ox, oy] = out(c), r = c.d[0] * 8 + (c.d[1] ? 3 : 0);
    const ink = c.col, M = { w: 6, color: ink, op: 0.92 };
    const tick = 'M24 54 C30 60 36 68 41 74 C52 56 64 40 80 24';
    if (c.ease === 1) {
      mark(c, ['M26 26 C40 42 58 60 76 76', 'M76 24 C60 40 42 58 24 78'], { ...M, dur: 130 });
      fly(c, [[0], [0.32, 0, 6, -1.5], [1, c.d[0] * innerWidth * 0.35, innerHeight, c.d[0] ? c.d[0] * -14 : -10, 0.96, 0.96, 0.2]], 400, 'cubic-bezier(.5,0,.85,.5)');
      setTimeout(() => spray(c.cx, c.cy + 30, 12, () => ({ kind: 'rect', c: pick(['#e7a7a0', '#d99088', '#c9bfb0']), s: rnd(1.6, 3), g: 0.3, rot: rnd(0, 6), vr: rnd(-0.2, 0.2), decay: 0.016 }), [1, 3], [-2.8, -0.3]), 120);
      return;
    }
    if (c.ease === 2) mark(c, ['M16 54 C24 42 32 42 38 54 S52 66 60 54 S76 42 84 54'], { ...M, w: 5, dur: 140 });
    else if (c.ease === 3) mark(c, [tick], { ...M, dur: 110 });
    else mark(c, ['M50 7 C76 6 94 26 93 50 C92 76 72 94 48 93 C24 92 7 74 8 49 C9 28 26 9 54 9', { d: tick, after: 1 }], { ...M, w: 5.5, dur: 170 });
    fly(c, [[0], [0.32, c.d[0] * 6, c.d[1] * 6, r * 0.1], [1, ox, oy, r, 1, 1, 0.3]], c.ease === 2 ? 380 : 340, 'cubic-bezier(.45,0,.75,.45)');
    // graphite flecks off the pencil
    setTimeout(() => spray(c.cx + 26, c.cy - 24, c.ease === 4 ? 10 : 6, () => ({ kind: 'rect', c: 'rgba(40,45,60,.75)', s: rnd(0.8, 1.8), g: 0.25, rot: rnd(0, 6), vr: 0.2, decay: 0.03 }), [0.5, 2.5]), 100);
  };

  // Print: a rubber stamp slammed on, then the sheet feeds straight out like paper from a press
  T.print = (c) => {
    const [ox, oy] = out(c);
    stamp(c, WORD[c.ease], c.ease === 1 ? 7 : c.ease === 2 ? -4 : -9);
    const hold = c.ease === 2 ? 0.28 : 0.32;
    if (c.ease === 1) fly(c, [[0], [0.3, 0, 0], [1, c.d[0] * innerWidth * 0.2, innerHeight * 1.05, 0, 1, 1, 1]], 380, 'cubic-bezier(.5,0,.8,.5)');
    else fly(c, [[0], [hold, 0, 0], [1, ox, oy, 0, 1, 1, 1]], c.ease === 4 ? 330 : 360, 'cubic-bezier(.5,0,.8,.5)');
    // ink speckles thrown off the stamp
    setTimeout(() => spray(c.cx, c.cy, c.ease === 2 ? 5 : 10, () => ({ c: c.col, s: rnd(0.8, 2.2), g: 0, drag: 0.86, decay: 0.05 }), [2, 6]), 80);
  };

  // Terminal: the screen switches off like a CRT, glyphs spilling out; Again glitches and drops
  const MONO = (px, w = 600) => `${w} ${px}px "IBM Plex Mono", ui-monospace, monospace`;
  T.terminal = (c) => {
    const amber = cssVar('--accent') || '#ffb000', ox = c.d[0] * 24, oy = c.d[1] * 24;
    if (c.ease === 1) {
      const st = { easing: 'steps(1, end)' };
      fly(c, [[0, 0, 0, 0, 1, 1, 1, st], [0.1, -14, 0, 0, 1, 1, 1, st], [0.2, 12, 0, 0, 1, 1, 0.7, st], [0.3, -8, 0, 0, 1.02, 0.98, 1, st],
        [0.4, 0, 0, 0, 1, 1, 1, { easing: 'cubic-bezier(.55,0,.9,.55)' }], [1, 0, innerHeight * 1.05, 0, 1, 1, 0.5]], 400, 'linear');
      P({ kind: 'txt', t: 'ERR', font: MONO(30, 700), c: c.col, x: c.cx, y: c.cy, g: 0.25, vy: -3, decay: 0.035 });
      spray(c.cx, c.cy, 12, () => ({ kind: 'txt', t: pick(['#', '!', '?', 'x', '/']), font: MONO(rnd(14, 20)), c: pick([c.col, amber]), g: 0.35, decay: 0.02 }), [1, 4], [-3, -0.2]);
      return;
    }
    const dur = c.ease === 2 ? 320 : c.ease === 4 ? 240 : 270, mid = c.ease === 2 ? 0.55 : 0.45;
    fly(c, [[0], [mid, ox, oy, 0, 1.01, 0.012], [1, ox, oy, 0, 0, 0.012, 0]], dur, 'cubic-bezier(.6,0,.4,1)', '50% 50%');
    // the bright line it collapses to
    const { left, right } = c.rect, y = c.cy + oy;
    FX.effect(0.32, (k) => {
      const cx = FX.ctx, a = k < 0.4 ? k / 0.4 : 1 - (k - 0.4) / 0.6, w = (right - left) * (k < 0.5 ? 1 : 1 - (k - 0.5) * 2);
      cx.globalCompositeOperation = 'lighter'; cx.globalAlpha = a * 0.9; cx.fillStyle = amber;
      cx.fillRect(c.cx - w / 2 + ox, y - 1.5, w, 3); cx.globalAlpha = a * 0.3; cx.fillRect(c.cx - w / 2 + ox, y - 6, w, 12);
    }, (dur * mid) / 1000 - 0.08);
    const n = c.ease === 2 ? 4 : c.ease === 4 ? 22 : 12;
    setTimeout(() => {
      if (c.ease !== 2) P({ kind: 'txt', t: c.ease === 4 ? '>> OK' : 'OK', font: MONO(26, 700), c: c.col, x: c.cx, y: y - 8, g: -0.04, decay: 0.04, glow: true });
      spray(c.cx, y, n + c.combo, () => ({ kind: 'txt', t: pick(['0', '1', '>', '_', '+', '*']), font: MONO(rnd(12, 18)), c: c.ease === 2 ? cssVar('--dim') : pick([amber, c.col]), g: c.ease === 4 ? -0.05 : 0.05, drag: 0.94, decay: rnd(0.018, 0.03), glow: c.ease !== 2 }), [1, c.ease === 4 ? 6 : 4], c.ease === 4 ? [-2.8, -0.3] : [0, 6.283]);
    }, dur * mid - 40);
  };

  // Graphite: quiet. A short fade and drift, and one thin ring (two for Easy)
  T.graphite = (c) => {
    const k = c.ease === 4 ? 90 : c.ease === 2 ? 40 : 64;
    if (c.ease === 1) { fly(c, [[0], [1, 0, 46, 0, 0.96, 0.96, 0]], 280, 'cubic-bezier(.3,0,.6,1)'); flash('again'); return; }
    fly(c, [[0], [1, c.d[0] * k, c.d[1] * k, c.d[0] * 2, 0.97, 0.97, 0]], c.ease === 2 ? 260 : 220, 'cubic-bezier(.3,0,.6,1)');
    ring(c.x, c.y, c.col, c.ease === 2 ? 36 : 64, 0.5, 1.5, 0, c.ease === 2 ? 0.45 : 0.8);
    if (c.ease === 4) ring(c.x, c.y, c.col, 110, 0.6, 1, 0.08, 0.5);
  };

  // Chalk: a big chalk stroke on the board, grainy like real chalk, dust falling off it as it's drawn;
  // Again is wiped off with the board eraser, leaving a pale smear
  const CHALK = '<defs><filter id="af-rough" x="-10%" y="-10%" width="120%" height="120%" filterUnits="userSpaceOnUse">'
    + '<feTurbulence type="fractalNoise" baseFrequency="1.4" numOctaves="2" seed="7" result="n"/>'
    + '<feColorMatrix in="n" type="matrix" values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 -2.4 1.75" result="m"/>'
    + '<feComposite in="SourceGraphic" in2="m" operator="in" result="g"/><feDisplacementMap in="g" in2="n" scale="3"/></filter></defs>';
  const dust = (x, y, n, sp = [0.3, 2.2], o = {}) => spray(x, y, n, () => ({ c: `rgba(240,240,230,${rnd(0.35, 0.75).toFixed(2)})`, s: rnd(1, 2.6), g: 0.035, drag: 0.95, decay: rnd(0.008, 0.016), ...o }), sp);
  // dust that falls off the stroke where the chalk is, as it's drawn: pts are the stroke's corners in the mark's 0–100 box
  const dustAlong = (c, pts, size, dur) => {
    const map = ([x, y]) => [c.cx + (x - 50) * size / 100, c.cy + (y - 50) * size / 100], steps = 8;
    for (let s = 0; s < pts.length - 1; s++) for (let i = 0; i < steps; i++) {
      const k = i / steps, [x, y] = map([pts[s][0] + (pts[s + 1][0] - pts[s][0]) * k, pts[s][1] + (pts[s + 1][1] - pts[s][1]) * k]);
      setTimeout(() => P({ x: x + rnd(-3, 3), y: y + rnd(-2, 4), vx: rnd(-0.3, 0.3), vy: rnd(0, 0.6), c: `rgba(240,240,230,${rnd(0.4, 0.8).toFixed(2)})`, s: rnd(0.8, 2), g: 0.06, drag: 0.97, decay: rnd(0.012, 0.022) }),
        ((s + k) / (pts.length - 1)) * dur);
    }
  };
  T.chalk = (c) => {
    const [ox, oy] = out(c), size = 190, M = { w: 9, filter: CHALK, size, op: 0.95 };
    if (c.ease === 1) {
      // the eraser sweeps across in the swipe's direction (left by default), the writing smears away under it, then the card drops
      const { left, right, top, height, width } = c.rect, dir = c.d[0] > 0 ? 1 : -1, x0 = dir > 0 ? left - 40 : right + 40, span = width + 80, band = 64;
      FX.effect(0.42, (k) => {
        const cx = FX.ctx, e = Math.min(1, k / 0.55), x = x0 + dir * span * e, a = k < 0.55 ? 1 : 1 - (k - 0.55) / 0.45;
        cx.globalAlpha = 0.16 * a; cx.fillStyle = '#e8e8de';   // the smear left behind
        cx.fillRect(Math.min(x0, x), top, Math.abs(x - x0), height);
        if (k < 0.6) { const g = cx.createLinearGradient(x - band, 0, x + band, 0);   // the felt pad itself, a soft pale band
          g.addColorStop(0, 'rgba(232,232,222,0)'); g.addColorStop(0.5, 'rgba(232,232,222,.32)'); g.addColorStop(1, 'rgba(232,232,222,0)');
          cx.globalAlpha = a; cx.fillStyle = g; cx.fillRect(x - band, top, band * 2, height); }
      });
      for (let i = 0; i < 7; i++) setTimeout(() => { const x = x0 + dir * span * (i / 6);
        dust(x, top + height * rnd(0.2, 0.85), 6, [0.2, 1.2], { c: 'rgba(230,230,220,.5)', s: rnd(1.5, 3.5), g: 0.05 }); }, (i / 6) * 230);
      fly(c, [[0], [0.55, dir * 6, 0, 0, 1, 1, 0.3], [1, dir * 10, innerHeight * 0.35, 0, 0.98, 0.98, 0]], 420, 'cubic-bezier(.45,0,.75,.45)');
      return;
    }
    const tick = [[18, 56], [40, 80], [84, 18]], toD = (p) => 'M' + p.map((q) => q.join(' ')).join(' L');
    if (c.ease === 2) { const w = [[12, 56], [26, 42], [40, 58], [54, 42], [68, 58], [82, 44], [90, 52]];
      mark(c, ['M12 56 C20 40 32 40 40 56 S60 72 68 56 S84 42 90 50'], { ...M, w: 8, dur: 170 }); dustAlong(c, w, size, 170); }
    else if (c.ease === 3) { mark(c, [toD(tick)], { ...M, dur: 140 }); dustAlong(c, tick, size, 140); }
    else { mark(c, [toD(tick), 'M10 92 C38 88 64 88 92 90', 'M16 99 C40 96 62 96 86 98'], { ...M, dur: 210 }); dustAlong(c, tick, size, 110); }
    const hold = c.ease === 2 ? 0.45 : c.ease === 4 ? 0.5 : 0.4;
    fly(c, [[0], [hold, c.d[0] * 4, c.d[1] * 4], [1, ox, oy, c.d[0] * 8, 1, 1, 0.2]], c.ease === 4 ? 400 : 370, 'cubic-bezier(.45,0,.75,.45)');
  };

  // Blueprint: drafted — construction lines through the point, a compass circle, and a dead-straight exit
  T.blueprint = (c) => {
    const [ox, oy] = out(c), white = 'rgba(242,246,255,.95)', M = { w: 1.8, color: white };
    const cross = ['M50 2 V98', 'M2 50 H98'];
    if (c.ease === 1) mark(c, [{ d: 'M22 22 L78 78', color: c.col, w: 3 }, { d: 'M78 22 L22 78', color: c.col, w: 3 }, 'M50 16 A34 34 0 1 1 49.9 16'], { ...M, dur: 150 });
    else if (c.ease === 2) mark(c, [...cross, 'M50 22 A28 28 0 1 1 49.9 22'], { ...M, dur: 150 });
    else if (c.ease === 3) mark(c, [...cross, 'M50 16 A34 34 0 1 1 49.9 16', { d: 'M36 50 L46 60 L66 38', color: c.col, w: 3.5 }], { ...M, dur: 160 });
    else mark(c, [...cross, 'M50 16 A34 34 0 1 1 49.9 16', 'M50 6 A44 44 0 1 0 50.1 6', { d: 'M36 50 L46 60 L66 38', color: c.col, w: 3.5 }], { ...M, dur: 180 });
    // construction lines out to the edges of the sheet
    FX.effect(0.42, (k) => {
      const cx = FX.ctx, e = Math.min(1, k * 3), a = (1 - k) * 0.55;
      cx.globalAlpha = a; cx.strokeStyle = white; cx.lineWidth = 1; cx.setLineDash([6, 4]);
      cx.beginPath(); cx.moveTo(c.cx - innerWidth * e, c.cy); cx.lineTo(c.cx + innerWidth * e, c.cy);
      cx.moveTo(c.cx, c.cy - innerHeight * e); cx.lineTo(c.cx, c.cy + innerHeight * e); cx.stroke();
    });
    if (c.ease === 1) fly(c, [[0], [0.35, 0, 0], [1, 0, innerHeight * 1.05, 0, 1, 1, 0.3]], 380, 'cubic-bezier(.65,0,.35,1)');
    else fly(c, [[0], [c.ease === 2 ? 0.38 : 0.34, 0, 0], [1, ox, oy]], c.ease === 4 ? 330 : 360, 'cubic-bezier(.65,0,.35,1)');
  };

  // Riso: a squashy bounce, then dots printed in two inks slightly out of register
  T.riso = (c) => {
    const [ox, oy] = out(c), pink = cssVar('--accent') || '#ff48b0';
    const pairs = (x, y, n, sp, o = {}) => { for (let i = 0; i < n; i++) {
      const a = rnd(0, 6.283), v = rnd(sp[0], sp[1]), s = rnd(2, 4.5), base = { kind: 'dot', s, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 1, g: 0.12, drag: 0.93, decay: 0.022, ...o };
      P({ ...base, x: x + 4, y: y + 3, c: pink, alpha: 0.7 }); P({ ...base, x, y, c: o.c || c.col, alpha: 0.75 });
    } };
    if (c.ease === 1) {
      fly(c, [[0], [0.2, 0, 0, 0, 1.03, 0.95], [0.4, 0, -6, -2, 0.98, 1.02], [1, c.d[0] * innerWidth * 0.3, innerHeight, c.d[0] * -10 || -8, 0.95, 0.95, 0.3]], 400, 'cubic-bezier(.5,0,.8,.5)');
      pairs(c.x, c.y, 12, [1, 3], { g: 0.35, decay: 0.016 });
      return;
    }
    if (c.ease === 2) fly(c, [[0], [0.25, 0, 0, 0, 1.02, 0.98], [1, ox, oy, c.d[0] * 6, 0.97, 0.97, 0]], 340, 'cubic-bezier(.45,0,.75,.45)');
    else fly(c, [[0], [0.18, 0, 0, 0, 1.05, 0.94], [0.36, c.d[0] * 10, c.d[1] * 10, 0, 0.97, 1.04], [1, ox, oy, c.d[0] * 14, 1, 1, 0]], c.ease === 4 ? 320 : 340, 'cubic-bezier(.45,0,.75,.45)');
    pairs(c.x, c.y, c.ease === 2 ? 7 : c.ease === 4 ? 24 + c.combo : 15 + c.combo, c.ease === 2 ? [1, 3] : [2, c.ease === 4 ? 8 : 6]);
  };

  // Letterpress: the card is pressed under the platen, takes a debossed mark, and lifts away
  T.letterpress = (c) => {
    const [ox, oy] = out(c), hi = 'rgba(255,255,255,.75)';
    const seal = (d, w = 4.5) => [{ d, color: hi, dy: 1.4, w }, { d, w }];
    const circ = 'M50 12 A38 38 0 1 1 49.9 12';
    const icon = { 1: ['M28 28 L72 72', 'M72 28 L28 72'], 2: ['M22 50 H78'], 3: [circ, 'M32 52 L45 65 L70 36'], 4: [circ, 'M50 24 V76', 'M24 50 H76', 'M32 32 L68 68', 'M68 32 L32 68'] }[c.ease];
    const svg = mark(c, icon.flatMap((d) => seal(d, c.ease === 4 && d !== circ ? 3.5 : 4.5)), { instant: true, size: 110 });
    svg.animate([{ opacity: 0, transform: 'translate(-50%,-50%) scale(1.12)' }, { opacity: 1, transform: 'translate(-50%,-50%) scale(1)' }], { duration: 90, delay: 50, easing: 'ease-out', fill: 'backwards' });
    if (c.ease === 1) fly(c, [[0], [0.2, 0, 2, 0, 0.965], [0.38, 0, 0, 0, 0.98], [1, c.d[0] * innerWidth * 0.2, innerHeight * 1.05, c.d[0] * 4, 0.98, 0.98, 0.8]], 400, 'cubic-bezier(.5,0,.8,.5)');
    else fly(c, [[0], [0.2, 0, 2, 0, c.ease === 2 ? 0.975 : 0.96], [0.38, c.d[0] * 4, c.d[1] * 4, 0, 1], [1, ox, oy, c.d[0] * 6, 1, 1, 0.6]], c.ease === 4 ? 330 : 360, 'cubic-bezier(.5,0,.8,.5)');
  };

  // Status: the system window closes. It glows in the answer's colour, folds down to a bright line,
  // and the line zips off in the swipe's direction shedding diamond sparks. Again glitches red and the line dies in place.
  const tintTo = (c, col, frames, dur) => { const t = c.el.querySelector('.tint'); if (!t) return; t.style.background = col; t.animate(frames.map((o) => ({ opacity: o })), { duration: dur, fill: 'forwards' }); };
  T.status = (c) => {
    const { left, width, height } = c.rect, [ox, oy] = out(c), white = '#e3f3ff';
    const line = (at, len, col, a0 = 1) => FX.effect(len, (k) => {   // the glow of the folded line, where it folds
      const cx = FX.ctx; cx.globalCompositeOperation = 'lighter'; cx.globalAlpha = (1 - k) * a0; cx.fillStyle = col; cx.shadowColor = col; cx.shadowBlur = 18;
      cx.fillRect(left, c.cy - 2, width, 4);
    }, at);
    const sparks = (n, sp, rise) => spray(0, 0, n, () => ({ x: left + rnd(0, width), y: c.cy + rnd(-3, 3), kind: 'sq', c: pick([c.col, c.col, white]), s: rnd(3, 6), rot: 0.785, vr: rnd(-0.1, 0.1),
      g: rise, drag: 0.93, decay: rnd(0.025, 0.04), glow: true }), sp);
    if (c.ease === 1) {
      tintTo(c, c.col, [0, 0.3, 0.05, 0.35, 0.1, 0.4], 200);
      const st = { easing: 'steps(1, end)' };
      fly(c, [[0, 0, 0, 0, 1, 1, 1, st], [0.1, -10, 0, 0, 1, 1, 1, st], [0.2, 8, 0, 0, 1, 1, 1, st], [0.3, -5, 0, 0, 1, 1, 1, st],
        [0.45, 0, 0, 0, 1, 1, 1, { easing: 'cubic-bezier(.6,0,.9,.4)' }], [0.75, 0, 0, 0, 1, 0.012, 1], [1, 0, 0, 0, 0.4, 0.012, 0]], 420, 'linear', '50% 50%');
      FX.effect(0.22, (k) => { // red slices tearing across the panel
        const cx = FX.ctx; cx.globalCompositeOperation = 'lighter'; cx.fillStyle = c.col;
        for (let i = 0; i < 5; i++) { cx.globalAlpha = (1 - k) * rnd(0.15, 0.4); cx.fillRect(left + rnd(-20, 20), c.rect.top + rnd(0, height), width, rnd(2, 10)); }
      });
      line(0.3, 0.2, c.col, 0.8);
      return;
    }
    const fold = c.ease === 2 ? 0.5 : 0.4, dur = c.ease === 4 ? 360 : c.ease === 2 ? 400 : 380;
    tintTo(c, c.col, [0, c.ease === 2 ? 0.3 : 0.55, 0.8], dur * fold);
    fly(c, [[0, 0, 0, 0, 1, 1, 1, { easing: 'cubic-bezier(.6,0,.4,1)' }], [fold, 0, 0, 0, 1.01, 0.012], [1, ox, oy, 0, c.d[1] ? 0.4 : 1, 0.012, c.ease === 2 ? 0 : 1]], dur, 'cubic-bezier(.55,0,.9,.6)', '50% 50%');
    const at = (dur * fold) / 1000;
    line(at - 0.04, 0.22, c.col, c.ease === 2 ? 0.5 : 1);
    setTimeout(() => {
      if (c.ease === 2) { sparks(5, [0.5, 1.5], 0); return; }
      sparks(c.ease === 4 ? 26 + c.combo : 14 + c.combo, [1, c.ease === 4 ? 5 : 3.5], c.ease === 4 ? -0.06 : 0);
      if (c.ease === 4) ring(c.cx, c.cy, c.col, 120, 0.4, 2);
    }, dur * fold - 20);
  };

  // LCD: a pixel screen doesn't tilt. The card snaps straight, a pixel icon blinks up on it, and it steps
  // off in a few chunky jumps; Again's cross blinks and the screen goes blank. Nothing is left over the next card.
  const ICONS = {
    1: ['X.....X', '.X...X.', '..X.X..', '...X...', '..X.X..', '.X...X.', 'X.....X'],
    2: ['.......', '.......', '.......', 'XXXXXXX', '.......', '.......', '.......'],
    3: ['.......', '......X', '.....X.', 'X...X..', '.X.X...', '..X....', '.......'],
    4: ['...X...', '..XXX..', 'XXXXXXX', '.XXXXX.', '..XXX..', '.XX.XX.', 'X.....X'],
  };
  T.lcd = (c) => {
    const ink = cssVar('--text') || '#1e3412', q = 13, rows = ICONS[c.ease], n = rows.length;
    const svg = document.createElementNS(SVGNS, 'svg');
    // on a little framed panel in the screen's own colour, so it reads clearly over the card's text
    const bg = getComputedStyle(c.el).backgroundColor || '#9bb43a';
    svg.setAttribute('class', 'amark lcd'); svg.setAttribute('viewBox', `-1.6 -1.6 ${n + 3.2} ${n + 3.2}`); svg.style.width = svg.style.height = (n + 3.2) * q + 'px';
    svg.innerHTML = `<rect x="-1.2" y="-1.2" width="${n + 2.4}" height="${n + 2.4}" fill="${bg}" stroke="${ink}" stroke-width=".4"/>` + rows.map((r, j) => [...r].map((ch, i) => (ch === 'X' ? `<rect x="${i}" y="${j}" width=".9" height=".9" fill="${ink}"/>` : '')).join('')).join('');
    c.el.appendChild(svg);
    const st = { easing: 'steps(1, end)' };
    svg.animate([{ opacity: 0, ...st }, { opacity: 1, offset: 0.25, ...st }, { opacity: c.ease === 1 ? 0 : 1, offset: 0.5, ...st }, { opacity: 1, offset: 0.75 }, { opacity: 1 }], { duration: 160, fill: 'forwards' });
    c.base = '';   // snaps straight
    if (c.ease === 1) {
      fly(c, [[0, 0, 0, 0, 1, 1, 1, st], [0.45, 0, 0, 0, 1, 1, 0, st], [0.6, 0, 0, 0, 1, 1, 1, st], [0.8, 0, 0, 0, 1, 1, 0, st], [1, 0, 0, 0, 1, 1, 0]], 380, 'linear');
      return;
    }
    // straight, then off in 4 jumps
    const [ox, oy] = out(c), hold = c.ease === 2 ? 0.48 : 0.42;
    fly(c, [[0, 0, 0, 0, 1, 1, 1, st], [hold, 0, 0, 0, 1, 1, 1, { easing: 'steps(4, end)' }], [1, ox, oy]], c.ease === 4 ? 320 : 360, 'steps(4, end)');
    if (c.ease === 2) return;
    // a few pixels spark off the icon's corners, in steps, and are gone at once
    const x0 = c.cx, y0 = c.cy, k = c.ease === 4 ? 10 : 6;
    setTimeout(() => { for (let i = 0; i < k; i++) { const a = (i / k) * 6.283 + 0.4;
      P({ kind: 'sq', snap: 6, s: 5, flat: true, c: ink, x: x0 + Math.cos(a) * 80, y: y0 + Math.sin(a) * 80, vx: Math.cos(a) * 3, vy: Math.sin(a) * 3, g: 0, drag: 1, decay: 1 / 14 }); } }, 90);
  };

  // Cork: the sticky note is unpinned and flutters off the board; Again comes loose at one corner, swings and drops
  T.cork = (c) => {
    const [ox, oy] = out(c), { top } = c.rect;
    c.el.classList.add('unpin');
    // the pin pops out in its own colour (each note colour has its own pin)
    const cols = (getComputedStyle(c.el, '::before').backgroundImage.match(/rgba?\([^)]*\)/g) || []);
    const pinY = top + 21, pin = (vx, vy) => {
      P({ kind: 'dot', c: cols[1] || '#d2452f', s: 11, x: c.cx, y: pinY, vx, vy, g: 0.6, drag: 0.99, decay: 0.02 });
      P({ kind: 'dot', c: cols[0] || '#ff9a8a', s: 4, x: c.cx - 3, y: pinY - 3, vx, vy, g: 0.6, drag: 0.99, decay: 0.02 });
    };
    if (c.ease === 1) {
      // the pin comes out and the note, still stuck at one top corner, swings down from it and then drops off the board
      const side = c.d[0] > 0 ? -1 : 1;   // swiped left: it hangs from its top-right corner
      fly(c, [[0, 0, 0, 0, 1, 1, 1, { easing: 'cubic-bezier(.3,0,.5,1)' }], [0.42, 0, 0, -side * 28], [0.55, 0, 0, -side * 22, 1, 1, 1, { easing: 'cubic-bezier(.5,0,.9,.6)' }], [1, side * -30, innerHeight * 1.05, -side * 38]], 460, 'linear', side > 0 ? '100% 0' : '0 0');
      pin(rnd(-2, 2), -6);
      return;
    }
    pin(c.d[0] * 3 + rnd(-1.5, 1.5), -7 - (c.ease === 4 ? 2 : 0));
    const sway = c.d[0] || (Math.random() < 0.5 ? -1 : 1);
    if (c.ease === 2) fly(c, [[0], [0.3, c.d[0] * 6, c.d[1] * 6 + 4, sway * 3], [1, ox, oy, sway * 14, 1, 1, 1]], 380, 'cubic-bezier(.45,0,.75,.45)', '50% 0');
    else if (c.ease === 3) fly(c, [[0], [0.28, c.d[0] * 8, c.d[1] * 8 + 6, sway * 6, 1.02], [1, ox, oy, sway * 32, 1, 1, 1]], 360, 'cubic-bezier(.45,0,.75,.45)', '50% 0');
    else fly(c, [[0], [0.25, c.d[0] * 8, c.d[1] * 8 + 6, sway * 8, 1.03], [0.55, ox * 0.35, oy * 0.35, -sway * 10, 1.02], [1, ox, oy, sway * 40, 1, 1, 1]], 340, 'cubic-bezier(.45,0,.75,.45)', '50% 0');
  };

  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  return {
    // send the answered card on its way. el is already detached from the stage's control (moved into #fly).
    play(el, ease, dir, x, y, combo = 0) {
      const theme = document.documentElement.dataset.theme || 'classic';
      const rect = el.getBoundingClientRect();
      el.getAnimations().forEach((a) => a.cancel());
      const base = el.style.transform && el.style.transform !== 'none' ? el.style.transform : '';
      el.style.transition = 'none';
      const c = { el, base, rect, cx: rect.left + rect.width / 2, cy: rect.top + rect.height / 2, x: x ?? rect.left + rect.width / 2, y: y ?? rect.top + rect.height / 2,
        d: DIR[dir] || [0, -1], ease, col: cssVar('--' + NAME[ease]), combo: Math.min(combo, 40), heat: Math.min(combo, 30) / 30 };
      if (reduced.matches) { el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 160, fill: 'forwards' }); if (ease === 1) flash('again'); }
      else (T[theme] || T.classic)(c);
      // gone in well under half a second whatever happens (a theme's exit is at most ~460 ms)
      setTimeout(() => el.remove(), 500);
    },
    themes: Object.keys(T),
  };
})();
