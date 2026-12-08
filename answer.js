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

  // Chalk: a chalk stroke on the board and a puff of dust; Again is wiped off with the eraser
  const ROUGH = '<defs><filter id="af-rough" x="-10%" y="-10%" width="120%" height="120%"><feTurbulence type="fractalNoise" baseFrequency="1.1" numOctaves="1" seed="3"/><feDisplacementMap in="SourceGraphic" scale="3.5"/></filter></defs>';
  const dust = (x, y, n, sp = [0.3, 2.2], o = {}) => spray(x, y, n, () => ({ c: `rgba(240,240,230,${rnd(0.35, 0.75).toFixed(2)})`, s: rnd(1, 2.6), g: 0.035, drag: 0.95, decay: rnd(0.008, 0.016), ...o }), sp);
  T.chalk = (c) => {
    const [ox, oy] = out(c), M = { w: 7, filter: ROUGH, op: 0.92 };
    if (c.ease === 1) {
      fly(c, [[0], [0.25, c.d[0] * 14 || -14, 0, 0, 1, 1, 0.8], [1, c.d[0] ? ox : -innerWidth * 1.2, 0, 0, 1, 1, 0]], 320, 'cubic-bezier(.45,0,.75,.45)');
      // the eraser's wide smear of dust across the card
      for (let i = 0; i < 6; i++) dust(c.rect.left + (c.rect.width * i) / 5, c.cy + rnd(-60, 60), 7, [0.2, 1.4], { c: 'rgba(230,230,220,.45)', s: rnd(2, 4) });
      return;
    }
    const tick = 'M22 56 L42 76 L82 22';
    if (c.ease === 2) mark(c, ['M14 56 C24 44 34 44 40 56 S56 68 62 56 S78 44 86 56'], { ...M, w: 6, dur: 150 });
    else if (c.ease === 3) mark(c, [tick], { ...M, dur: 120 });
    else mark(c, [tick, 'M14 90 C40 86 62 86 88 88'], { ...M, dur: 170 });
    fly(c, [[0], [0.3, c.d[0] * 6, c.d[1] * 6], [1, ox, oy, c.d[0] * 12, 1, 1, 0.2]], c.ease === 2 ? 360 : 320, 'cubic-bezier(.45,0,.75,.45)');
    setTimeout(() => dust(c.cx + 30, c.cy - 34, c.ease === 2 ? 8 : c.ease === 4 ? 26 : 16), 100);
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

  // Status: the panel locks on (corner brackets snap out), a scan sweeps it, and it shoots away;
  // Again glitches red and collapses
  T.status = (c) => {
    const [ox, oy] = out(c), { left, top, right, bottom, width, height } = c.rect;
    const brackets = (col, grow, dur = 0.35) => FX.effect(dur, (k) => {
      const cx = FX.ctx, e = 1 - Math.pow(1 - k, 3), g = grow * e, L = 26;
      cx.globalCompositeOperation = 'lighter'; cx.globalAlpha = 1 - k; cx.strokeStyle = col; cx.lineWidth = 2.5; cx.shadowColor = col; cx.shadowBlur = 10;
      cx.beginPath();
      for (const [x, y, sx, sy] of [[left - g, top - g, 1, 1], [right + g, top - g, -1, 1], [left - g, bottom + g, 1, -1], [right + g, bottom + g, -1, -1]]) {
        cx.moveTo(x, y + sy * L); cx.lineTo(x, y); cx.lineTo(x + sx * L, y);
      }
      cx.stroke();
    });
    if (c.ease === 1) {
      fly(c, [[0], [0.12, -10, 0, 0, 1, 1, 0.6], [0.24, 8, 0, 0, 1, 1, 1], [0.36, -4, 0, 0, 1, 1, 0.5], [0.55, 0, 0, 0, 1, 0.02, 1], [1, 0, 0, 0, 0, 0.02, 0]], 360, 'linear', '50% 50%');
      FX.effect(0.3, (k) => { // red slices tearing across the panel
        const cx = FX.ctx; cx.globalCompositeOperation = 'lighter'; cx.fillStyle = c.col;
        for (let i = 0; i < 5; i++) { cx.globalAlpha = (1 - k) * rnd(0.15, 0.4); cx.fillRect(left + rnd(-20, 20), top + rnd(0, height), width, rnd(2, 10)); }
      });
      brackets(c.col, -10, 0.3);
      return;
    }
    brackets(c.col, c.ease === 2 ? 6 : c.ease === 4 ? 28 : 16);
    FX.effect(0.2, (k) => { // the scan line sweeping down the panel
      const cx = FX.ctx, y = top + height * k, g = cx.createLinearGradient(0, y - 40, 0, y + 4);
      g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, c.col);
      cx.globalCompositeOperation = 'lighter'; cx.globalAlpha = 0.5 * (1 - k * 0.5); cx.fillStyle = g; cx.fillRect(left, y - 40, width, 44);
    });
    fly(c, [[0], [0.28, 0, 0, 0, 1.02, 1.02], [1, ox, oy, 0, 0.7, 0.7, 0]], c.ease === 4 ? 300 : c.ease === 2 ? 340 : 320, 'cubic-bezier(.6,0,.4,1)');
    const n = c.ease === 2 ? 6 : c.ease === 4 ? 26 + c.combo : 14 + c.combo;
    spray(c.x, c.y, n, () => ({ kind: 'sq', c: pick([c.col, c.col, '#e3f3ff']), s: rnd(3, 6), rot: 0.785, vr: rnd(-0.1, 0.1), g: c.ease === 4 ? -0.08 : 0, drag: 0.93, decay: rnd(0.02, 0.035), glow: true }), [1.5, c.ease === 4 ? 7 : 5]);
  };

  // LCD: everything moves in chunky steps; a pixel icon pops up on the screen and breaks apart
  const ICONS = {
    1: ['X...X', '.X.X.', '..X..', '.X.X.', 'X...X'],
    2: ['.....', '.....', 'XXXXX', '.....', '.....'],
    3: ['....X', '...X.', 'X.X..', '.X...', '.....'],
    4: ['..X..', '.XXX.', 'XXXXX', '.XXX.', '..X..'],
  };
  T.lcd = (c) => {
    const [ox, oy] = out(c), q = 8, ink = cssVar('--text') || '#1e3412', rows = ICONS[c.ease];
    const st = { easing: 'steps(1, end)' };   // blinks off and on twice, then it's gone
    if (c.ease === 1) fly(c, [[0, 0, 0, 0, 1, 1, 1, st], [0.2, 0, 0, 0, 1, 1, 0, st], [0.4, 0, 0, 0, 1, 1, 1, st], [0.6, 0, 0, 0, 1, 1, 0, st], [0.8, 0, 0, 0, 1, 1, 1, st], [1, 0, 0, 0, 1, 1, 0]], 360, 'linear');
    else fly(c, [[0], [1, ox, oy, 0, 1, 1, 1]], c.ease === 4 ? 260 : c.ease === 2 ? 320 : 280, 'steps(5, end)');
    const x0 = Math.round((c.cx - 2.5 * q * 2) / q) * q, y0 = Math.round((c.cy - 2.5 * q * 2) / q) * q;
    rows.forEach((row, j) => [...row].forEach((ch, i) => {
      if (ch !== 'X') return;
      for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) {   // each icon pixel is 2×2 screen pixels
        const hold = 8 + j, dx = i - 2, dy = j - 2;
        P({ kind: 'sq', snap: q, s: q - 1, flat: true, c: ink, x: x0 + (i * 2 + a) * q, y: y0 + (j * 2 + b) * q, g: 0, drag: 1, decay: 1 / 32,
          step: (p) => { if (p.f === hold) { p.vx = dx * 1.6 + rnd(-1, 1); p.vy = c.ease === 4 ? dy * 1.6 - 3 : dy * 1.2 - 1; p.g = c.ease === 4 ? 0.05 : 0.35; p.drag = 0.97; } } });
      }
    }));
  };

  // Cork: the sticky note is unpinned and flutters off the board; Again screws it up into a ball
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
      fly(c, [[0], [0.4, 0, 30, -40, 0.42, 0.42, 1, { borderRadius: '42%' }], [1, c.d[0] * innerWidth * 0.4, innerHeight, -180, 0.22, 0.22, 1, { borderRadius: '50%' }]], 420, 'cubic-bezier(.4,0,.9,.5)', '50% 50%');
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
      // gone in well under half a second whatever happens (a theme's exit is at most ~420 ms)
      setTimeout(() => el.remove(), 460);
    },
    themes: Object.keys(T),
  };
})();
