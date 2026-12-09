/* Flow Cards — streak milestones in each theme's own style.
   Every 5 in a row is a milestone with its own show (comet, fireworks, lightning, supernova, galaxy, aurora,
   inferno, storm, meteors, legend at 50; then the cycle repeats, stronger). Classic keeps its glowing light show
   (FX in app.js). Every other theme retells the same ten moments in its own medium: pen doodles on the index
   card, flat poster shapes for Print, ASCII for Terminal, hairlines for Graphite, chalk on the board, drafting
   for Blueprint, two misregistered inks for Riso, engraving and a wax seal for Letterpress, a HUD for Status,
   real pixels for LCD and cut paper and pins for Cork. Colours come from the theme's own inks, so they always
   read on its background. Each show is about as long as the classic one, and nothing waits on it.
   Losing a streak (5+ crack, 10+ glass, 20+ implode, 35+ ash, 50+ fallen) gets the same treatment in L: struck out in red pen
   and marked "see me" on Paper, a kernel panic and the tube switching off on Terminal, a falling chart on Graphite, the duster
   on Chalk, REJECTED on Blueprint, slipping drums on Riso, an obituary on Letterpress, a system failure on Status,
   GAME OVER on LCD, and pins popping out of notes on Cork. */
const StreakFX = (() => {
  const TAU = Math.PI * 2;
  const rnd = (a, b) => a + Math.random() * (b - a);
  const pick = (a) => a[(Math.random() * a.length) | 0];
  const eo = (k) => 1 - Math.pow(1 - Math.min(1, Math.max(0, k)), 3);
  const back = (k) => { k = Math.min(1, Math.max(0, k)); const s = 1.7; return 1 + (s + 1) * Math.pow(k - 1, 3) + s * Math.pow(k - 1, 2); };
  const env = (k, a = 0.12, b = 0.72) => (k < a ? k / a : k > b ? Math.max(0, (1 - k) / (1 - b)) : 1);   // fade in, hold, fade out
  const later = (ms, f) => setTimeout(f, ms);
  const P = (o) => FX.add(Object.assign({ life: 1, decay: 0.02, s: 2, glow: false, g: 0.1, drag: 0.96, vx: 0, vy: 0 }, o));
  const effect = (dur, draw, delay) => FX.effect(dur, (k, t) => draw(FX.ctx, k, t), delay);
  const sfx = (n, ...a) => { try { SFX[n](...a); } catch (e) { /* sound is optional */ } };

  // ---------- shapes, as lists of points ----------
  const G = {
    arc(x, y, r, a0 = 0, a1 = TAU, n = 48, ry = r, rot = 0) {
      const out = [], cr = Math.cos(rot), sr = Math.sin(rot);
      for (let i = 0; i <= n; i++) { const a = a0 + (a1 - a0) * (i / n), px = Math.cos(a) * r, py = Math.sin(a) * ry; out.push([x + px * cr - py * sr, y + px * sr + py * cr]); }
      return out;
    },
    spiral(x, y, r0, r1, a0, turns, n = 140, sq = 1) {
      const out = [];
      for (let i = 0; i <= n; i++) { const k = i / n, r = r0 + (r1 - r0) * k, a = a0 + turns * TAU * k; out.push([x + Math.cos(a) * r, y + Math.sin(a) * r * sq]); }
      return out;
    },
    // a forked-looking jagged line by midpoint displacement
    zig(x0, y0, x1, y1, rounds = 5, rough = 0.45) {
      let pts = [[x0, y0], [x1, y1]];
      for (let r = 0; r < rounds; r++) {
        const out = [pts[0]];
        for (let i = 1; i < pts.length; i++) {
          const [ax, ay] = pts[i - 1], [bx, by] = pts[i], len = Math.hypot(bx - ax, by - ay);
          out.push([(ax + bx) / 2 + rnd(-0.5, 0.5) * len * rough, (ay + by) / 2 + rnd(-0.2, 0.2) * len * rough * 0.6], [bx, by]);
        }
        pts = out;
      }
      return pts;
    },
    wave(x0, x1, y, amp, len, ph = 0, n = 64) {
      const out = [];
      for (let i = 0; i <= n; i++) { const x = x0 + (x1 - x0) * (i / n); out.push([x, y + Math.sin((x / len) * TAU + ph) * amp]); }
      return out;
    },
    star(x, y, r1, r2, n = 5, rot = -Math.PI / 2) {
      const out = [];
      for (let i = 0; i <= n * 2; i++) { const a = rot + (i / (n * 2)) * TAU, r = i % 2 ? r2 : r1; out.push([x + Math.cos(a) * r, y + Math.sin(a) * r]); }
      return out;
    },
    // the classic zigzag bolt, its top at y - s and its tip at y + s
    bolt(x, y, s = 60, rot = 0) {
      const U = [[-0.18, -1], [0.34, -1], [0.06, -0.22], [0.36, -0.22], [-0.26, 1], [-0.04, 0.12], [-0.34, 0.12], [-0.18, -1]];
      const cr = Math.cos(rot), sr = Math.sin(rot);
      return U.map(([u, v]) => [x + (u * cr - v * sr) * s, y + (u * sr + v * cr) * s]);
    },
    // a flame, its base at (x, y), tip `h` above; lean pushes the tip sideways, m sharpens it
    flame(x, y, w, h, lean = 0, m = 1.6, n = 36) {
      const out = [];
      for (let i = 0; i <= n; i++) {
        const th = (i / n) * TAU, fy = (1 + Math.cos(th)) / 2;   // 1 at the tip, 0 at the base
        const lick = Math.sin(fy * 11 + x * 0.13 + (th > Math.PI ? 1.7 : 0)) * w * 0.09 * fy * (1 - fy) * 4;   // tongues up the sides
        out.push([x + (w / 2) * Math.sin(th) * Math.pow(Math.abs(Math.sin(th / 2)), m) + lean * fy * fy + lick, y - h * fy]);
      }
      return out;
    },
    // a bumpy cloud with a flat bottom
    cloud(x, y, w, n = 64) {
      const out = [], rx = w / 2, ry = w / 4, ph = rnd(0, 3);
      for (let i = 0; i <= n; i++) {
        const a = (i / n) * TAU, bump = 1 + 0.16 * Math.abs(Math.sin(a * 3.5 + ph));
        let px = Math.cos(a) * rx * bump, py = Math.sin(a) * ry * bump;
        if (py > ry * 0.45) py = ry * 0.45;
        out.push([x + px, y + py]);
      }
      return out;
    },
    // a hand's wobble
    jit(pts, j = 2) { const ph = rnd(0, 9), f = rnd(0.15, 0.35); return pts.map(([x, y], i) => [x + Math.sin(i * f + ph) * j, y + Math.cos(i * f * 1.3 + ph) * j]); },
    rot(pts, x, y, a) { const c = Math.cos(a), s = Math.sin(a); return pts.map(([px, py]) => [x + (px - x) * c - (py - y) * s, y + (px - x) * s + (py - y) * c]); },
  };
  // a polyline, measured so any fraction of it can be drawn
  const mk = (pts) => { const L = [0]; for (let i = 1; i < pts.length; i++) L.push(L[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])); return { pts, L, len: L[L.length - 1] || 1 }; };
  function sub(ln, f) {
    if (f >= 1) return ln.pts;
    const d = ln.len * Math.max(0, f), out = [ln.pts[0]];
    for (let i = 1; i < ln.pts.length; i++) {
      if (ln.L[i] <= d) { out.push(ln.pts[i]); continue; }
      const [ax, ay] = ln.pts[i - 1], [bx, by] = ln.pts[i], s = (d - ln.L[i - 1]) / (ln.L[i] - ln.L[i - 1] || 1);
      out.push([ax + (bx - ax) * s, ay + (by - ay) * s]); break;
    }
    return out;
  }
  // a point (and direction) a fraction of the way along a polyline
  function at(ln, f) {
    const d = ln.len * Math.min(1, Math.max(0, f));
    for (let i = 1; i < ln.pts.length; i++) if (ln.L[i] >= d) {
      const [ax, ay] = ln.pts[i - 1], [bx, by] = ln.pts[i], s = (d - ln.L[i - 1]) / (ln.L[i] - ln.L[i - 1] || 1);
      return [ax + (bx - ax) * s, ay + (by - ay) * s, Math.atan2(by - ay, bx - ax)];
    }
    const n = ln.pts.length - 1; return [ln.pts[n][0], ln.pts[n][1], 0];
  }
  const trace = (c, pts, close) => { c.beginPath(); for (let i = 0; i < pts.length; i++) i ? c.lineTo(pts[i][0], pts[i][1]) : c.moveTo(pts[i][0], pts[i][1]); if (close) c.closePath(); };
  const center = (pts) => { let x = 0, y = 0; for (const p of pts) { x += p[0]; y += p[1]; } return [x / pts.length, y / pts.length]; };

  /* Lines drawn in, as if by hand: each line draws over the first `inn` of its life, holds, and fades over the last `out`.
     pen(c, pts, alpha, i, drawing) paints a line; lines can start one after another (`stagger` seconds). */
  function drawn(lines, o = {}) {
    const L = lines.map(mk), { dur = 1.2, inn = 0.3, out = 0.3, delay = 0, stagger = 0, pen } = o;
    effect(dur + stagger * L.length, (c, k, t) => {
      for (let i = 0; i < L.length; i++) {
        const lt = t - i * stagger; if (lt <= 0) continue;
        const kk = lt / dur; if (kk >= 1) continue;
        const f = Math.min(1, kk / inn), a = kk > 1 - out ? (1 - kk) / out : 1;
        c.save(); pen(c, sub(L[i], f), a, i, f < 1); c.restore();
      }
    }, delay);
  }
  // a shape that pops in about (x, y), holds, and fades: draw(c, alpha, k, t) in coordinates centred on (x, y)
  function pop(x, y, dur, draw, o = {}) {
    const { delay = 0, inn = 0.16, out = 0.3, from = 0, spin = 0, ease = back, steps = 0 } = o;
    effect(dur, (c, k, t) => {
      let kk = t / (dur * inn); if (steps) kk = Math.floor(kk * steps) / steps;
      const s = from + (1 - from) * ease(kk), a = k > 1 - out ? (1 - k) / out : 1;
      c.translate(x, y); if (spin) c.rotate(spin * t); c.scale(s, s);
      draw(c, a, k, t);
    }, delay);
  }
  // the whole screen tinted for a moment
  const wash = (col, dur = 0.6, peak = 0.3, blend = 'source-over', delay = 0) => effect(dur, (c, k) => {
    c.globalCompositeOperation = blend; c.globalAlpha = peak * (1 - k) * Math.min(1, k * 8); c.fillStyle = col; c.fillRect(0, 0, innerWidth, innerHeight);
  }, delay);

  // ---------- pens ----------
  const colOf = (col, i) => (typeof col === 'function' ? col(i) : Array.isArray(col) ? col[i % col.length] : col);
  // a plain line: ink on paper (multiply), light on a dark screen (lighter + glow), or flat
  const pen = (col, w = 2, o = {}) => (c, pts, a, i) => {
    const cl = colOf(col, i);
    c.globalCompositeOperation = o.blend || 'source-over'; c.globalAlpha = a * (o.alpha ?? 1);
    c.strokeStyle = cl; c.lineWidth = typeof w === 'function' ? w(i) : w; c.lineCap = o.cap || 'round'; c.lineJoin = 'round';
    if (o.dash) c.setLineDash(o.dash);
    if (o.glow) { c.shadowColor = cl; c.shadowBlur = o.glow; }
    trace(c, pts, o.close); c.stroke();
  };
  // chalk: three broken, slightly offset passes, so the stroke is grainy; dust falls off the tip as it's drawn
  const chalk = (col, w = 4, o = {}) => {
    const passes = [0, 1, 2].map(() => ({ dx: rnd(-1.2, 1.2), dy: rnd(-1.2, 1.2), dash: [rnd(7, 16), rnd(0.8, 2.4), rnd(3, 10), rnd(0.6, 1.8)], off: rnd(0, 30), a: rnd(0.5, 0.75), w: w * rnd(0.55, 0.95) }));
    return (c, pts, a, i, drawing) => {
      const cl = colOf(col, i); c.strokeStyle = cl; c.lineCap = 'round'; c.lineJoin = 'round';
      for (const p of passes) {
        c.globalAlpha = a * p.a * (o.alpha ?? 1); c.lineWidth = p.w; c.setLineDash(p.dash); c.lineDashOffset = p.off;
        c.save(); c.translate(p.dx, p.dy); trace(c, pts, o.close); c.stroke(); c.restore();
      }
      if (drawing && pts.length && Math.random() < (o.dust ?? 0.4)) { const [x, y] = pts[pts.length - 1]; dust(x, y, 1); }
    };
  };
  const dust = (x, y, n = 1, o = {}) => { for (let i = 0; i < n; i++) P({ x: x + rnd(-3, 3), y: y + rnd(-2, 3), vx: rnd(-0.4, 0.4), vy: rnd(-0.2, 0.6), c: `rgba(238,237,228,${rnd(0.3, 0.7).toFixed(2)})`, s: rnd(0.8, 2.2), g: 0.04, drag: 0.96, decay: rnd(0.01, 0.02), ...o }); };

  // where the milestone's number sits (showTier passes it), and a few spots around it for bursts
  const spots = (n, x, y) => Array.from({ length: n }, (_, i) => {
    const W = innerWidth, H = innerHeight, row = i % 2;
    return [W * (0.16 + 0.68 * ((i + 0.5) / n)) + rnd(-14, 14), row ? y + rnd(90, 170) : Math.max(70, y - rnd(110, 190))];
  });

  // a straight line as many points, so a hand's wobble (G.jit) can bend it and a pen can draw part of it
  const seg = (x0, y0, x1, y1, n = 16) => Array.from({ length: n + 1 }, (_, i) => [x0 + (x1 - x0) * (i / n), y0 + (y1 - y0) * (i / n)]);
  // a jagged crack as a closed shape about (x, y): thick in the middle, pointed at both ends
  const crackShape = (x, y, len, th, rot = 0) => {
    const n = 14, top = [], bot = [];
    for (let i = 0; i <= n; i++) { const k = i / n, px = x - len / 2 + len * k, w = th * Math.sin(k * Math.PI), py = y + (i % 2 ? -1 : 1) * rnd(4, 12) * Math.sin(k * Math.PI); top.push([px, py - w / 2]); bot.unshift([px, py + w / 2]); }
    return G.rot([...top, ...bot], x, y, rot);
  };
  /* Loose things that fall and tumble (pieces, scraps, sorts, notes): each body has x, y and may have vx, vy, g, drag, rot, vr,
     wob and t0 (seconds it waits, still, before it falls). draw(c, b, k, t) draws one in its own coordinates. */
  function bodies(list, dur, draw, o = {}) {
    const { delay = 0, out = 0.25, inn = 0, floor = 0, bounce = 0.4, onHit } = o;
    effect(dur, (c, k, t) => {
      const a = (k > 1 - out ? (1 - k) / out : 1) * (inn ? Math.min(1, k / inn) : 1);
      for (const b of list) {
        if (t >= (b.t0 || 0)) {
          const d = b.drag ?? 0.99; b.vx = (b.vx || 0) * d; b.vy = ((b.vy || 0) + (b.g ?? 0.32)) * d;
          if (b.wob) b.vx += Math.sin(t * 5 + b.wob) * 0.12;
          b.x += b.vx; b.y += b.vy; b.rot = (b.rot || 0) + (b.vr || 0);
          if (floor && b.y > floor - (b.r || 0)) { b.y = floor - (b.r || 0); if (onHit && !b.hit && b.vy > 2) { b.hit = 1; onHit(b); } b.vy *= -bounce; b.vx *= 0.8; b.vr = (b.vr || 0) * 0.7; }
        }
        c.save(); c.globalAlpha = a; c.translate(b.x, b.y); c.rotate(b.rot || 0); draw(c, b, k, t); c.restore();
      }
    }, delay);
  }

  const S = {};   // S[theme][kind]({ x, y, p }) : x, y is the number's centre, p the lap's power (1 for 5–50)
  const TEAR = {};   // TEAR[theme][kind](cardEl): a theme that takes the answered card itself for a lost streak
  const L = {};   // L[theme][kind]({ x, y, n }) : a streak of n lost (see comboBreak in app.js); L[theme].names can rename the moments

  /* ================= PAPER: pen and pencil doodles on the index card ================= */
  {
    const NAVY = '#1d2740', RED = '#c2412d', BLUE = '#2f5d9a', GREEN = '#3d7a4f', GOLD = '#a86f00', VIOLET = '#6a4bb0', ORANGE = '#c96a1b';
    const INKS = [RED, BLUE, GREEN, VIOLET, GOLD, NAVY];
    const ink = (col, w = 2.2, o = {}) => pen(col, w, { blend: 'multiply', alpha: 0.92, ...o });
    const pencil = (w = 1.3, o = {}) => pen('rgba(58,60,72,.7)', w, { blend: 'multiply', ...o });
    const flecks = (x, y, n, col = 'rgba(40,45,60,.7)', sp = [0.5, 3]) => { for (let i = 0; i < n; i++) { const a = rnd(0, TAU), v = rnd(sp[0], sp[1]); P({ kind: 'rect', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 1, c: col, s: rnd(0.7, 1.6), g: 0.2, rot: rnd(0, 6), vr: 0.2, decay: rnd(0.02, 0.035), blend: 'multiply' }); } };
    // an ink starburst: rays, each with a dot at its end, or a ring of loops
    const doodleBurst = (x, y, col, r, kind, delay = 0) => {
      const n = kind === 'loops' ? 9 : 12, rays = [];
      for (let i = 0; i < n; i++) {
        const a = (i / n) * TAU + rnd(-0.12, 0.12), r1 = r * rnd(0.8, 1.05);
        if (kind === 'loops') { const lx = x + Math.cos(a) * r * 0.7, ly = y + Math.sin(a) * r * 0.7; rays.push(G.jit(G.arc(lx, ly, r * 0.22, a + Math.PI, a + Math.PI + TAU * 0.92, 18), 0.8)); }
        else rays.push(G.jit([[x + Math.cos(a) * r * 0.22, y + Math.sin(a) * r * 0.22], [x + Math.cos(a) * r1, y + Math.sin(a) * r1]].flatMap((p, j, A) => j ? [[(A[0][0] + p[0]) / 2, (A[0][1] + p[1]) / 2], p] : [p]), 0.6));
      }
      drawn(rays, { dur: 1.15, inn: 0.22, out: 0.35, delay, pen: ink(col, 2.2) });
      if (kind === 'dots') later(delay * 1000 + 230, () => rays.forEach((ln) => { const [px, py] = ln[ln.length - 1]; P({ x: px, y: py, c: col, s: 2.6, g: 0, drag: 1, decay: 0.022, blend: 'multiply' }); }));
      later(delay * 1000, () => sfx('pop'));
    };
    // a paper plane on a pencil loop
    const plane = (c, x, y, a, s = 1.6) => {
      c.save(); c.translate(x, y); c.rotate(a); c.scale(s, s);
      c.globalCompositeOperation = 'source-over'; c.lineJoin = 'round';
      c.fillStyle = '#fbf8f0'; c.strokeStyle = NAVY; c.lineWidth = 1.3 / s;
      trace(c, [[14, 0], [-12, -9], [-6, 0], [-12, 9]], true); c.fill(); c.stroke();
      c.beginPath(); c.moveTo(14, 0); c.lineTo(-6, 0); c.stroke();
      c.fillStyle = 'rgba(29,39,64,.12)'; trace(c, [[14, 0], [-6, 0], [-12, 9]], true); c.fill();
      c.restore();
    };
    S.paper = {
      comet({ y, p }) {
        const W = innerWidth;
        for (let n = 0; n < p; n++) later(n * 300, () => {
          const y0 = y - rnd(120, 170), path = mk(G.jit([...G.wave(-40, W * 0.42, y0, 14, 260, 0, 24), ...G.arc(W * 0.5, y0 - 34, 36, Math.PI * 0.5, Math.PI * 2.5, 30).map(([px, py]) => [px - 0, py]),
            ...G.wave(W * 0.58, W + 60, y0 + 6, 18, 240, 1, 24)], 1.2));
          effect(1.25, (c, k) => {
            const f = eo(k / 0.9), tr = sub(path, f);
            c.globalCompositeOperation = 'multiply'; c.globalAlpha = k > 0.75 ? (1 - k) / 0.25 : 1;
            c.strokeStyle = 'rgba(58,60,72,.6)'; c.lineWidth = 1.3; c.setLineDash([5, 5]); c.lineCap = 'round'; trace(c, tr); c.stroke(); c.setLineDash([]);
            const [px, py, a] = at(path, f); plane(c, px, py, a);
          });
          later(400, () => flecks(W * 0.5, y0 - 34, 6));
        });
      },
      fireworks({ x, y, p }) {
        const n = 3 + p, K = ['dots', 'rays', 'loops'];
        spots(n, x, y).forEach(([bx, by], i) => {
          const d = i * 0.22, H = innerHeight;
          drawn([G.jit(G.wave(bx + rnd(-30, 30), bx, 0, 0, 1, 0, 2).map(([px], j) => [j ? bx : px, j ? by + 18 : H + 10]), 1)], { dur: 0.6, inn: 0.4, out: 0.5, delay: d, pen: pencil(1.3, { dash: [4, 5] }) });
          doodleBurst(bx, by, INKS[i % INKS.length], rnd(42, 58), K[i % 3], d + 0.24);
        });
      },
      lightning({ x, y, p }) {
        for (let i = 0; i < 1 + p; i++) {
          const bx = x + (i ? (i % 2 ? -1 : 1) * rnd(90, 130) : 0), by = y - (i ? 40 : 70), s = i ? 46 : 70, rot = i ? rnd(-0.3, 0.3) : 0.12;
          const B = G.jit(G.bolt(bx, by, s, rot), 0.8), d = i * 0.12;
          drawn([B], { dur: 1.4, inn: 0.16, out: 0.3, delay: d, pen: ink(RED, 2.6) });
          // hatching inside the outline, drawn just after it
          effect(1.2, (c, k) => {
            c.save(); trace(c, B, true); c.clip();
            c.globalCompositeOperation = 'multiply'; c.globalAlpha = Math.min(1, k * 6) * (k > 0.7 ? (1 - k) / 0.3 : 1) * 0.75; c.strokeStyle = RED; c.lineWidth = 1.2;
            c.beginPath(); for (let h = -s * 2; h < s * 2; h += 6) { c.moveTo(bx + h - s, by - s * 1.2); c.lineTo(bx + h + s, by + s * 1.2); } c.stroke(); c.restore();
          }, d + 0.2);
          // little zap marks at the tip
          const [tx, ty] = B[4], zaps = [-0.5, 0.4, 1.4].map((a) => [[tx + Math.cos(a + 1) * 10, ty + Math.sin(a + 1) * 10], [tx + Math.cos(a + 1) * 22, ty + Math.sin(a + 1) * 22]]);
          drawn(zaps, { dur: 1, inn: 0.15, delay: d + 0.22, pen: ink(NAVY, 1.8) });
          later(d * 1000 + 60, () => { sfx('zap', p); if (!i) quake(1); });
        }
      },
      supernova({ x, y, p }) {
        drawn([G.jit(G.spiral(x, y, 170, 8, 0, 3.2, 160, 0.8), 1)], { dur: 1, inn: 0.62, out: 0.25, pen: pencil(1.4) });
        later(640, () => {
          sfx('pop'); quake(1);
          const n = 22 + p * 4, R = Math.hypot(innerWidth, innerHeight) * 0.55, rays = [];
          for (let i = 0; i < n; i++) { const a = (i / n) * TAU + rnd(-0.05, 0.05), r0 = rnd(56, 70), r1 = r0 + rnd(R * 0.35, R * (i % 2 ? 0.6 : 0.9)); rays.push(G.jit([[x + Math.cos(a) * r0, y + Math.sin(a) * r0 * 0.8], [x + Math.cos(a) * r1, y + Math.sin(a) * r1 * 0.8]], 0.6)); }
          drawn(rays, { dur: 1.3, inn: 0.18, out: 0.4, pen: ink((i) => (i % 2 ? RED : NAVY), (i) => (i % 2 ? 1.6 : 2.4)) });
          [0, 0.1, 0.2].forEach((d, j) => drawn([G.jit(G.arc(x, y, 80 + j * 34, rnd(0, 6), rnd(0, 6) + TAU * 1.05, 60, (80 + j * 34) * 0.8), 1.4)], { dur: 1.2, inn: 0.25, out: 0.4, delay: d, pen: ink([RED, GOLD, BLUE][j], 2) }));
          for (let i = 0; i < 30 + p * 10; i++) { const a = rnd(0, TAU), v = rnd(2, 7); P({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, c: pick([NAVY, RED, BLUE]), s: rnd(1.2, 3.2), g: 0.12, drag: 0.94, decay: rnd(0.012, 0.022), blend: 'multiply' }); }
        });
      },
      galaxy({ x, y, p }) {
        const arms = 3 + p, stars = [];
        for (let a = 0; a < arms; a++) for (let i = 0; i < 16; i++) stars.push({ arm: a, d: i / 15, g: i % 3 ? '·' : pick(['*', '+', '*']), col: [VIOLET, BLUE, NAVY, RED][a % 4], j: rnd(-0.12, 0.12) });
        effect(2.1, (c, k, t) => {
          const spin = t * 1.1, fl = k > 0.62 ? eo((k - 0.62) / 0.38) * 1.6 : 0, a0 = k > 0.82 ? (1 - k) / 0.18 : Math.min(1, k * 5);
          c.globalCompositeOperation = 'multiply'; c.textAlign = 'center'; c.textBaseline = 'middle';
          for (const s of stars) {
            const r = (14 + s.d * Math.min(innerWidth, innerHeight) * 0.42) * (1 + fl), ang = (s.arm / arms) * TAU + s.d * 3.4 + spin * (1.3 - s.d * 0.6) + s.j;
            if (s.d > Math.min(1, k * 3.2)) continue;
            c.globalAlpha = a0 * 0.92; c.fillStyle = s.col; c.font = `700 ${s.g === '·' ? 22 : 15 + (1 - s.d) * 6}px "Courier Prime", monospace`;
            c.fillText(s.g, x + Math.cos(ang) * r, y + Math.sin(ang) * r * 0.62);
          }
        });
        drawn([G.jit(G.spiral(x, y, 2, 26, 0, 1.6, 50, 0.62), 0.6)], { dur: 1.9, inn: 0.2, out: 0.3, pen: ink(VIOLET, 1.8) });
      },
      aurora({ y, p }) {
        const W = innerWidth, bands = [[GREEN, 0], [BLUE, 1.7], [VIOLET, 3.1], [GREEN, 4.4]].slice(0, 2 + p);
        effect(2.6, (c, k, t) => {
          const f = eo(k / 0.5), a = k > 0.75 ? (1 - k) / 0.25 : 1;
          c.globalCompositeOperation = 'multiply'; c.lineCap = 'round';
          bands.forEach(([col, ph], b) => {
            const top = y - 230 + b * 34; c.strokeStyle = col; c.lineWidth = 1.4; c.globalAlpha = a * 0.55;
            c.beginPath();
            for (let xx = 4; xx < W * f; xx += 4.5) {
              const wv = Math.sin(xx * 0.014 + t * 1.3 + ph) * 22 + Math.sin(xx * 0.035 - t * 1.8 + ph) * 8, h = 34 + Math.sin(xx * 0.05 + ph + t) * 14;
              c.moveTo(xx, top + wv); c.lineTo(xx + 7, top + wv + h);
            }
            c.stroke();
          });
        });
        for (let i = 0; i < 16 * p; i++) later(rnd(200, 1800), () => P({ kind: 'txt', t: pick(['+', '*', '·']), font: '700 16px "Courier Prime", monospace', x: rnd(10, W - 10), y: rnd(y - 300, y + 120), c: pick([NAVY, BLUE, VIOLET]), g: 0, drag: 1, decay: 0.02, blend: 'multiply' }));
      },
      inferno({ p }) {
        const W = innerWidth, H = innerHeight, n = 7 + p * 2, fl = Array.from({ length: n }, (_, i) => ({ x: W * ((i + 0.5) / n) + rnd(-10, 10), w: rnd(44, 70), h: rnd(110, 220), ph: rnd(0, 6) }));
        effect(2.3, (c, k, t) => {
          const grow = eo(k / 0.35) * (k > 0.7 ? 1 - (k - 0.7) / 0.3 : 1);
          c.globalCompositeOperation = 'multiply'; c.lineJoin = 'round';
          for (const f of fl) {
            const fh = f.h * grow * (1 + 0.1 * Math.sin(t * 11 + f.ph)), lean = Math.sin(t * 6 + f.ph) * 10;
            c.globalAlpha = 0.9; c.strokeStyle = RED; c.lineWidth = 2.4; trace(c, G.flame(f.x, H + 6, f.w, fh, lean), true); c.stroke();
            c.strokeStyle = ORANGE; c.lineWidth = 1.8; trace(c, G.flame(f.x + lean * 0.2, H + 6, f.w * 0.55, fh * 0.6, lean * 0.6, 2), true); c.stroke();
          }
        });
        for (let i = 0; i < 4 + p; i++) drawn([G.jit(G.spiral(rnd(30, W - 30), H - rnd(160, 260), 4, 26, rnd(0, 6), 1.4, 40), 1).map(([px, py], j) => [px, py - j * 2.2])], { dur: 1.6, inn: 0.5, out: 0.4, delay: rnd(0.3, 0.9), pen: pencil(1.2) });
        for (let i = 0; i < 30 * p; i++) later(rnd(0, 1600), () => P({ x: rnd(0, W), y: H - rnd(0, 60), vx: rnd(-0.6, 0.6), vy: -rnd(2, 5), g: -0.02, drag: 0.98, c: pick([RED, ORANGE, GOLD]), s: rnd(1.2, 2.4), decay: rnd(0.012, 0.02), wob: rnd(0, 6), blend: 'multiply' }));
      },
      storm({ x, y, p }) {
        const W = innerWidth, cl = G.jit(G.cloud(x, y - 175, Math.min(270, W * 0.68)), 1.4);
        drawn([cl, G.jit(cl, 2.4)], { dur: 2.3, inn: 0.18, out: 0.2, pen: ink(NAVY, (i) => (i ? 1.2 : 2.2)) });
        for (let i = 0; i < 2 + p * 2; i++) later(380 + i * rnd(220, 340), () => {
          const sx = x + rnd(-110, 110), B = G.zig(sx, y - 140, sx + rnd(-60, 60), y + rnd(40, 160), 4, 0.5);
          drawn([B], { dur: 0.7, inn: 0.12, out: 0.4, pen: ink(RED, 2.6) }); sfx('zap', p + 1); if (i % 2 === 0) quake(1);
        });
        for (let i = 0; i < 70 * p; i++) later(rnd(250, 2100), () => P({ x: x + rnd(-150, 150), y: y - 140, vx: 1.2, vy: rnd(7, 10), g: 0, drag: 1, c: BLUE, s: 1.2, trail: 1.6, decay: 0.022, blend: 'multiply' }));
      },
      meteors({ p }) {
        const W = innerWidth, H = innerHeight;
        for (let i = 0; i < 9 + p * 4; i++) later(i * 150 + rnd(0, 80), () => {
          const col = pick([NAVY, BLUE, RED, NAVY]), floor = H * rnd(0.5, 0.9), sp = rnd(8, 11);
          P({ x: rnd(W * 0.2, W * 1.3), y: -20, vx: -sp * 0.55, vy: sp, g: 0.04, drag: 1, s: rnd(3.5, 5.5), c: col, trail: 4, decay: 0.002, blend: 'multiply', step: (q) => {
            if (q.y < floor) return;
            // the ink drop splats: a blob with spikes, droplets thrown round it
            const bx = q.x, by = q.y, r = rnd(8, 13), blob = G.arc(bx, by, r, 0, TAU, 22).map(([px, py], j) => { const s = j % 3 ? rnd(0.85, 1.1) : rnd(1.3, 1.8); return [bx + (px - bx) * s, by + (py - by) * s]; });
            effect(1, (c, k) => { c.globalCompositeOperation = 'multiply'; c.globalAlpha = 0.9 * (k > 0.6 ? (1 - k) / 0.4 : 1); c.fillStyle = col; trace(c, blob, true); c.fill(); });
            for (let j = 0; j < 9; j++) { const a = rnd(Math.PI, TAU), v = rnd(1.5, 4.5); P({ x: bx, y: by, vx: Math.cos(a) * v, vy: Math.sin(a) * v, c: col, s: rnd(1.2, 2.4), g: 0.3, drag: 0.96, decay: 0.03, blend: 'multiply' }); }
            if (Math.random() < 0.35) sfx('thud');
            return false;
          } });
        });
      },
      legend({ x, y, p }) {
        quake(2);
        const star = G.star(x, y - 6, 165, 70, 5);
        drawn([G.jit(star, 1.2), G.jit(star, 2.6)], { dur: 3.1, inn: 0.16, out: 0.18, stagger: 0.12, pen: ink((i) => (i ? GOLD : RED), (i) => (i ? 1.6 : 2.8)) });
        const ul = y + 70;
        drawn([G.jit(G.wave(x - 110, x + 110, ul, 3, 50, 0, 30), 0.6), G.jit(G.wave(x - 96, x + 104, ul + 8, 3, 46, 1, 30), 0.6)], { dur: 2.8, inn: 0.12, out: 0.2, delay: 0.45, stagger: 0.12, pen: ink(RED, 2) });
        spots(5 + p, x, y).forEach(([bx, by], i) => doodleBurst(bx, by, INKS[i % INKS.length], rnd(36, 52), ['dots', 'rays', 'loops'][i % 3], 0.5 + i * 0.2));
        later(1100, () => { const W = innerWidth; for (let i = 0; i < 70 * p; i++) P({ kind: 'rect', x: rnd(0, W), y: rnd(-200, -10), vx: rnd(-0.6, 0.6), vy: rnd(1, 2.6), g: 0.03, drag: 0.99, wob: rnd(0, 6), s: rnd(2.5, 4.5), rot: rnd(0, 6), vr: rnd(-0.15, 0.15), c: pick(INKS), decay: 0.006, blend: 'multiply' }); });
      },
    };
    // ---- streaks lost on Paper: corrected, torn, scribbled out, spilt on, and marked by the teacher ----
    L.paper = {
      // a red pen strikes the number out, and a little sad face is doodled beside it
      crack({ x, y }) {
        drawn([G.jit(seg(x - 96, y + 8, x + 96, y - 8, 18), 1.2), G.jit(seg(x - 88, y + 17, x + 92, y + 2, 18), 1.2)], { dur: 1.6, inn: 0.14, out: 0.3, stagger: 0.12, pen: ink(RED, 2.8) });
        const fx = Math.min(x + 104, innerWidth - 30), fy = y - 66;
        drawn([G.jit(G.arc(fx, fy, 20, -1.4, -1.4 + TAU * 1.03, 30), 0.8), G.jit(G.arc(fx, fy + 15, 10, Math.PI * 1.15, Math.PI * 1.85, 12), 0.5), seg(fx - 7, fy - 7, fx - 7, fy - 3, 2), seg(fx + 7, fy - 7, fx + 7, fy - 3, 2)],
          { dur: 1.4, inn: 0.2, out: 0.3, delay: 0.3, stagger: 0.06, pen: ink(NAVY, 2) });
        later(120, () => flecks(x + 90, y, 8, 'rgba(194,65,45,.7)'));
      },
      // the page tears straight across, and scraps of it flutter down
      glass({ x, y }) {
        const W = innerWidth, ty = y + 78, tear = mk(Array.from({ length: 27 }, (_, i) => [-10 + (W + 20) * (i / 26), ty + (i % 2 ? -9 : 7) + rnd(-5, 5)]));
        effect(1.8, (c, k) => {
          const part = sub(tear, eo(k / 0.22)); c.globalAlpha = k > 0.7 ? (1 - k) / 0.3 : 1; c.lineJoin = 'miter';
          c.strokeStyle = '#fffdf6'; c.lineWidth = 8; trace(c, part); c.stroke();   // the torn fibres, paler than the page
          c.globalCompositeOperation = 'multiply'; c.strokeStyle = 'rgba(29,39,64,.85)'; c.lineWidth = 1.6; trace(c, part); c.stroke();
          c.translate(0, 6); c.strokeStyle = 'rgba(29,39,64,.25)'; c.lineWidth = 1; trace(c, part); c.stroke();
        });
        bodies(Array.from({ length: 12 }, (_, i) => { const s = rnd(6, 12); return { x: (W * (i + 0.5)) / 12, y: ty, vx: rnd(-1.5, 1.5), vy: rnd(-3, -0.5), g: 0.12, drag: 0.985, rot: rnd(0, 6), vr: rnd(-0.15, 0.15), wob: rnd(0, 6), t0: (i / 12) * 0.3,
          pts: [[-s, -s * 0.6], [s * rnd(0.6, 1), -s * 0.7], [s, s * 0.5], [-s * 0.7, s * rnd(0.4, 0.8)]] }; }),
          1.9, (c, b) => { c.fillStyle = '#fbf8f0'; c.strokeStyle = NAVY; c.lineWidth = 1; trace(c, b.pts, true); c.fill(); c.stroke(); });
        quake(1); drain(900);
      },
      // scribbled out, furiously, in pen and then red
      implode({ x, y }) {
        const pts = [];
        for (let i = 0; i <= 70; i++) { const k = i / 70, w = 120 * (0.6 + 0.4 * Math.sin(k * Math.PI)); pts.push([x + Math.sin(i * 1.35) * w * rnd(0.75, 1), y - 34 + k * 68 + rnd(-5, 5)]); }
        drawn([G.jit(pts, 1.5)], { dur: 2, inn: 0.42, out: 0.25, pen: ink(NAVY, 2.2, { alpha: 0.8 }) });
        drawn([G.jit(pts.map(([px, py]) => [px + rnd(-8, 8), py + rnd(-6, 6)]).reverse(), 1.5)], { dur: 1.6, inn: 0.45, out: 0.3, delay: 0.4, pen: ink(RED, 1.6, { alpha: 0.7 }) });
        later(900, () => { flecks(x, y, 14); quake(1); });
        drain(1400);
      },
      // the ink bottle goes over: ink runs down the page in drips and splats at the bottom
      ash() {
        const W = innerWidth, H = innerHeight, drips = Array.from({ length: 9 }, (_, i) => ({ x: W * ((i + 0.5) / 9) + rnd(-14, 14), w: rnd(5, 12), v: rnd(0.45, 0.95), t0: rnd(0, 0.5), col: i % 3 ? NAVY : BLUE }));
        const edge = Array.from({ length: 30 }, (_, i) => [(W * i) / 29, rnd(18, 46)]);
        effect(2.4, (c, k, t) => {
          c.globalCompositeOperation = 'multiply'; c.globalAlpha = (k > 0.78 ? (1 - k) / 0.22 : 1) * 0.88;
          const spill = eo(k / 0.25); c.fillStyle = NAVY; c.beginPath(); c.moveTo(0, 0); for (const [ex, ey] of edge) c.lineTo(ex, ey * spill); c.lineTo(W, 0); c.closePath(); c.fill();
          for (const d of drips) {
            const len = 30 + (H * d.v - 30) * eo(Math.max(0, t - d.t0) / 1.6); c.fillStyle = d.col;
            c.fillRect(d.x - d.w / 2, 0, d.w, len); c.beginPath(); c.arc(d.x, len, d.w * 0.75, 0, TAU); c.fill();
          }
        });
        quake(1); drain(1800);
      },
      // the teacher's red pen: a cross right through it all, and "see me", circled
      fallen({ x, y }) {
        const W = innerWidth, H = innerHeight, sy = Math.min(H - 150, y + 215);
        quake(2);
        drawn([G.jit(seg(W * 0.08, H * 0.18, W * 0.92, H * 0.7, 24), 2), G.jit(seg(W * 0.92, H * 0.16, W * 0.1, H * 0.72, 24), 2)], { dur: 2.8, inn: 0.1, out: 0.2, stagger: 0.18, pen: ink(RED, 4) });
        effect(2.3, (c, k) => {
          c.globalCompositeOperation = 'multiply'; c.globalAlpha = (k > 0.8 ? (1 - k) / 0.2 : 1) * 0.95; c.fillStyle = RED; c.font = 'italic 700 32px "Newsreader", Georgia, serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
          c.beginPath(); c.rect(x - 70, sy - 30, 140 * Math.min(1, k / 0.2), 60); c.clip(); c.fillText('see me', x, sy);
        }, 0.55);
        drawn([G.jit(G.arc(x, sy, 78, -2.6, -2.6 + TAU * 1.08, 50, 30), 1.5)], { dur: 2, inn: 0.25, out: 0.25, delay: 0.95, pen: ink(RED, 2.4) });
        later(600, () => flecks(x, y, 20, 'rgba(194,65,45,.7)'));
        drain(2400);
      },
    };
  }

  /* ================= PRINT: flat poster shapes, hard black shadows, halftone dots ================= */
  {
    const K = '#111', RED = '#e2341d', BLUE = '#1f4fd1', GREEN = '#1f7a45', ORANGE = '#ff7a1a', YEL = '#ffcc1a';
    const INKS = [RED, BLUE, K, ORANGE, GREEN];
    // a flat shape with a hard offset shadow
    const slab = (c, pts, col, sh = 5, line = 0) => {
      c.save(); c.translate(sh, sh); c.fillStyle = K; trace(c, pts, true); c.fill(); c.restore();
      c.fillStyle = col; trace(c, pts, true); c.fill();
      if (line) { c.strokeStyle = K; c.lineWidth = line; c.lineJoin = 'miter'; c.stroke(); }
    };
    const dots = (x, y, n, col = K, sp = [2, 7]) => { for (let i = 0; i < n; i++) { const a = rnd(0, TAU), v = rnd(sp[0], sp[1]); P({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, c: col, s: rnd(1.5, 3.2), g: 0.12, drag: 0.92, decay: rnd(0.025, 0.04), flat: true }); } };
    // a sunburst of wedges that bursts open and closes
    const sunburst = (x, y, r, col, n = 12, delay = 0, dur = 1, spin = 0.4) => effect(dur, (c, k, t) => {
      const open = k < 0.2 ? back(k / 0.2) : k > 0.7 ? 1 - eo((k - 0.7) / 0.3) : 1, R = r * Math.max(0, open), a0 = t * spin;
      if (R < 1) return;
      const wedges = [];
      for (let i = 0; i < n; i++) { const a = a0 + (i / n) * TAU, w = Math.PI / n * 0.55; wedges.push([[x + Math.cos(a - w) * R * 0.3, y + Math.sin(a - w) * R * 0.3], [x + Math.cos(a) * R, y + Math.sin(a) * R], [x + Math.cos(a + w) * R * 0.3, y + Math.sin(a + w) * R * 0.3]]); }
      for (const wg of wedges) { c.save(); c.translate(4, 4); c.fillStyle = K; trace(c, wg, true); c.fill(); c.restore(); }
      c.fillStyle = col; for (const wg of wedges) { trace(c, wg, true); c.fill(); }
      c.fillStyle = K; c.beginPath(); c.arc(x, y, R * 0.18, 0, TAU); c.fill();
    }, delay);
    const confetti = (n, from = 'top') => { const W = innerWidth, H = innerHeight; for (let i = 0; i < n; i++) {
      const sh = pick(['rect', 'sq', 'dot']), base = { kind: sh, c: pick(INKS.concat(YEL)), s: rnd(3, 6), rot: rnd(0, 6), vr: rnd(-0.2, 0.2), decay: rnd(0.006, 0.01), flat: true, wob: rnd(0, 6), drag: 0.985 };
      if (from === 'top') P({ ...base, x: rnd(0, W), y: rnd(-260, -10), vy: rnd(1.5, 3.5), g: 0.05 });
      else { const left = i % 2, a = left ? rnd(-1.35, -0.95) : rnd(-2.2, -1.8), v = rnd(9, 16); P({ ...base, x: left ? -5 : W + 5, y: H * 0.8, vx: Math.cos(a) * v, vy: Math.sin(a) * v, g: 0.22 }); }
    } };
    S.print = {
      comet({ y, p }) {
        const W = innerWidth;
        for (let n = 0; n < p; n++) later(n * 260, () => {
          const y0 = y - rnd(130, 170) + n * 50, y1 = y0 + rnd(60, 110), hist = [];
          effect(1.1, (c, k) => {
            const f = eo(k / 0.8), hx = -60 + (W + 160) * f, hy = y0 + (y1 - y0) * f;
            hist.push([hx, hy]); if (hist.length > 26) hist.shift();
            const a = k > 0.8 ? (1 - k) / 0.2 : 1; c.globalAlpha = a;
            // halftone trail: dots shrinking away from the head
            hist.forEach(([px, py], i) => { const s = (i / hist.length) * 9; c.fillStyle = K; for (const off of [-14, 0, 14]) { c.beginPath(); c.arc(px, py + off * (1 - i / hist.length * 0.3), s * (off ? 0.55 : 1), 0, TAU); c.fill(); } });
            c.save(); c.translate(5, 5); c.fillStyle = K; c.beginPath(); c.arc(hx, hy, 17, 0, TAU); c.fill(); c.restore();
            c.fillStyle = RED; c.beginPath(); c.arc(hx, hy, 17, 0, TAU); c.fill();
          });
        });
      },
      fireworks({ x, y, p }) {
        const H = innerHeight;
        spots(3 + p, x, y).forEach(([bx, by], i) => {
          const d = i * 0.22, col = INKS[i % INKS.length];
          // the rocket: a black bar shooting up, in steps
          effect(0.3, (c, k) => { const yy = H - (H - by) * eo(k); c.fillStyle = K; c.fillRect(bx - 3, yy, 6, 26); }, d);
          sunburst(bx, by, rnd(48, 66), col, 12, d + 0.28, 1.1);
          later(d * 1000 + 280, () => { sfx('pop'); dots(bx, by, 16, col === K ? RED : K); });
        });
      },
      lightning({ x, y, p }) {
        for (let i = 0; i < 1 + p; i++) {
          const bx = x + (i ? (i % 2 ? -1 : 1) * rnd(95, 130) : 18), by = y - (i ? 30 : 60), s = i ? 50 : 78, rot = i ? rnd(-0.3, 0.3) : 0.15, d = i * 0.14;
          pop(bx, by, 1.5, (c, a) => { c.globalAlpha = a; slab(c, G.bolt(0, 0, s, rot), YEL, 7, 3); }, { delay: d, inn: 0.1, from: 1.6, ease: eo, steps: 3 });
          later(d * 1000 + 90, () => { sfx('zap', p); dots(bx, by + s, 22); if (!i) quake(1); });
        }
      },
      supernova({ x, y, p }) {
        // a target of rings ripples out, then a black starburst spins open
        for (let j = 0; j < 4 + p; j++) effect(1.3, (c, k) => {
          const r = 20 + eo(k) * (Math.max(innerWidth, innerHeight) * 0.7), a = k > 0.6 ? (1 - k) / 0.4 : 1;
          c.globalAlpha = a; c.strokeStyle = j % 2 ? K : RED; c.lineWidth = 16 * (1 - k * 0.5); c.beginPath(); c.arc(x, y, r, 0, TAU); c.stroke();
        }, 0.1 + j * 0.12);
        later(500, () => { sfx('pop'); quake(2); });
        sunburst(x, y, Math.min(innerWidth, innerHeight) * 0.5, K, 16, 0.5, 1.4, 0.7);
      },
      galaxy({ x, y, p }) {
        const arms = 3 + p, R = Math.min(innerWidth, innerHeight) * 0.46;
        effect(2.1, (c, k, t) => {
          const spin = t * 1.3, fl = k > 0.68 ? eo((k - 0.68) / 0.32) * 1.4 : 0, a = k > 0.85 ? (1 - k) / 0.15 : 1, grow = eo(k / 0.3);
          c.globalAlpha = a;
          for (let arm = 0; arm < arms; arm++) for (let i = 0; i < 22; i++) {
            const d = i / 21; if (d > grow) continue;
            const r = (16 + d * R) * (1 + fl), ang = (arm / arms) * TAU + d * 3.2 + spin * (1.2 - d * 0.5), px = x + Math.cos(ang) * r, py = y + Math.sin(ang) * r * 0.6;
            c.fillStyle = arm % 2 ? BLUE : K; c.beginPath(); c.arc(px, py, (1 - d) * 7 + 1.4, 0, TAU); c.fill();
          }
        });
      },
      aurora({ y, p }) {
        const W = innerWidth, bands = [RED, ORANGE, BLUE, GREEN].slice(0, 2 + p);
        effect(2.4, (c, k, t) => {
          const f = eo(k / 0.4), a = k > 0.78 ? (1 - k) / 0.22 : 1;
          c.globalAlpha = a;
          bands.forEach((col, b) => {
            const top = y - 240 + b * 30, wv = (xx) => top + Math.sin(xx * 0.016 + t * 2 + b * 0.9) * 22;
            const pts = []; for (let xx = -10; xx <= W * f + 10; xx += 10) pts.push([xx, wv(xx)]);
            const band = pts.concat(pts.slice().reverse().map(([px, py]) => [px, py + 18]));
            slab(c, band, col, 4);
          });
        });
      },
      inferno({ p }) {
        const W = innerWidth, H = innerHeight, n = 6 + p, fl = Array.from({ length: n }, (_, i) => ({ x: W * ((i + 0.5) / n), w: W / n * 1.5, h: rnd(140, 250) }));
        let seed = [];
        effect(2.3, (c, k, t) => {
          const step = Math.floor(t * 10), grow = eo(k / 0.3) * (k > 0.7 ? 1 - (k - 0.7) / 0.3 : 1);
          if (seed.step !== step) { seed = fl.map(() => [rnd(-14, 14), rnd(0.9, 1.1)]); seed.step = step; }   // screenprint flicker: the shapes jump, they don't flow
          fl.forEach((f, i) => {
            const [lean, s] = seed[i], h = f.h * grow * s;
            if (h < 4) return;
            slab(c, G.flame(f.x, H + 8, f.w, h, lean), RED, 5);
            slab(c, G.flame(f.x, H + 8, f.w * 0.66, h * 0.68, lean * 0.7, 2), ORANGE, 0);
            slab(c, G.flame(f.x, H + 8, f.w * 0.34, h * 0.4, lean * 0.4, 2.4), YEL, 0);
          });
        });
        quake(1);
      },
      storm({ x, y, p }) {
        const W = innerWidth;
        for (let i = 0; i < 2 + p * 2; i++) later(150 + i * rnd(240, 360), () => {
          const bx = x + rnd(-130, 130), s = rnd(44, 66);
          pop(bx, y - rnd(20, 90), 0.75, (c, a) => { c.globalAlpha = a; slab(c, G.bolt(0, 0, s, rnd(-0.25, 0.25)), i % 2 ? BLUE : K, 6, 0); }, { inn: 0.12, from: 1.5, ease: eo, steps: 2, out: 0.25 });
          sfx('zap', p + 1); if (i % 2 === 0) quake(1);
        });
        for (let i = 0; i < 70 * p; i++) later(rnd(0, 2000), () => P({ kind: 'rect', x: rnd(-W * 0.2, W), y: -12, vx: 3, vy: rnd(13, 17), g: 0, drag: 1, s: rnd(3, 5), rot: Math.atan2(16, 3), c: K, decay: 0.02, flat: true }));
      },
      meteors({ p }) {
        const W = innerWidth, H = innerHeight;
        for (let i = 0; i < 9 + p * 4; i++) later(i * 150 + rnd(0, 60), () => {
          const floor = H * rnd(0.5, 0.9), sp = rnd(9, 12);
          P({ x: rnd(W * 0.25, W * 1.3), y: -20, vx: -sp * 0.55, vy: sp, g: 0.04, drag: 1, s: rnd(5, 7), c: K, trail: 3.5, decay: 0.002, flat: true, step: (q) => {
            if (q.y < floor) return;
            const bx = q.x, by = q.y, r = rnd(22, 32), rot = rnd(0, 1);
            pop(bx, by, 0.6, (c, a) => { c.globalAlpha = a; slab(c, G.star(0, 0, r, r * 0.5, 9, rot), pick([RED, ORANGE, YEL]), 4, 2.5); }, { inn: 0.25, from: 0.2, out: 0.35 });
            if (Math.random() < 0.35) sfx('thud');
            return false;
          } });
        });
      },
      legend({ x, y, p }) {
        quake(3);
        sunburst(x, y, Math.min(innerWidth, innerHeight) * 0.62, K, 20, 0, 3.2, 0.35);
        // the badge itself: a jagged red seal behind the number
        pop(x, y + 8, 3.2, (c, a, k, t) => { c.globalAlpha = a; c.rotate(Math.sin(t * 2) * 0.05); slab(c, G.star(0, 0, 122, 104, 24, t * 0.2), RED, 7, 0); }, { inn: 0.1, out: 0.14 });
        later(400, () => confetti(90 * p, 'sides'));
        later(1200, () => confetti(60 * p, 'top'));
      },
    };
    // ---- streaks lost on Print: flat shapes slammed down, with hard shadows ----
    const hardShape = (c, pts, col, sh = 4, shc = K) => { c.save(); c.translate(sh, sh); c.fillStyle = shc; trace(c, pts, true); c.fill(); c.restore(); c.fillStyle = col; trace(c, pts, true); c.fill(); };
    const shards = (x, y, n, power = 1) => bodies(Array.from({ length: n }, (_, i) => { const a = rnd(0, TAU), v = rnd(3, 10) * power, s = rnd(10, 24);
      return { x: x + rnd(-40, 40), y: y + rnd(-20, 20), vx: Math.cos(a) * v, vy: Math.sin(a) * v - 4, g: 0.38, drag: 0.985, rot: rnd(0, 6), vr: rnd(-0.2, 0.2), col: [RED, BLUE, K, YEL, ORANGE][i % 5], pts: [[-s, -s * 0.4], [s * 0.8, -s * 0.7], [s * rnd(-0.2, 0.6), s]] }; }),
      1.9, (c, b) => slab(c, b.pts, b.col, 3));
    L.print = {
      // a black crack slams through the number
      crack({ x, y }) {
        const C1 = crackShape(0, 0, Math.min(280, innerWidth * 0.8), 13, -0.12);
        pop(x, y, 1.6, (c, a) => { c.globalAlpha = a; hardShape(c, C1, K, 4, RED); }, { inn: 0.06, from: 1.4, ease: eo, out: 0.3 });
        later(60, () => { dots(x, y, 24, K, [2, 6]); sfx('thud'); });
      },
      // it breaks into flat shards of every ink, which drop away
      glass({ x, y }) { shards(x, y, 26); later(20, () => dots(x, y, 30, RED, [3, 9])); quake(1); drain(900); },
      // bands of flat colour close in on it like a target, and it's gone with a thump
      implode({ x, y }) {
        const R = Math.hypot(innerWidth, innerHeight) * 0.6, cols = [RED, K, YEL, BLUE];
        effect(1.45, (c, k) => {
          const sh = eo(k / 0.95); c.lineWidth = 13; c.globalAlpha = Math.min(1, k * 6);
          for (let i = 0; i < 6; i++) { const r = R * ((i + 1) / 6) * (1 - sh); if (r < 3) continue;
            c.strokeStyle = K; c.beginPath(); c.arc(x + 4, y + 4, r, 0, TAU); c.stroke(); c.strokeStyle = cols[i % 4]; c.beginPath(); c.arc(x, y, r, 0, TAU); c.stroke(); }
        });
        later(1350, () => { pop(x, y, 0.6, (c, a) => { c.globalAlpha = a; c.fillStyle = K; c.beginPath(); c.arc(0, 0, 30, 0, TAU); c.fill(); }, { from: 0.2, inn: 0.3, out: 0.6 }); dots(x, y, 40, K, [3, 9]); quake(2); sfx('thud'); });
        drain(1500);
      },
      // the colour runs out: grey halftone climbs up the poster, and grey flakes fall
      ash({ x, y }) {
        const W = innerWidth, H = innerHeight, g = 14;
        effect(2.4, (c, k) => {
          const top = H - H * 0.62 * eo(k / 0.6); c.globalAlpha = (k > 0.7 ? (1 - k) / 0.3 : 1) * 0.5; c.fillStyle = '#8a8680'; c.beginPath();
          for (let yy = H, row = 0; yy > top; yy -= g, row++) { const r = g * 0.48 * Math.min(1, (yy - top) / 160); for (let xx = (row % 2) * g / 2; xx < W + g; xx += g) { c.moveTo(xx + r, yy); c.arc(xx, yy, r, 0, TAU); } }
          c.fill();
        });
        for (let i = 0; i < 60; i++) later(rnd(0, 1200), () => P({ kind: pick(['rect', 'sq']), x: x + rnd(-90, 90), y: y + rnd(-25, 25), vx: rnd(-0.6, 0.6), vy: rnd(-1, 0.5), g: 0.06, drag: 0.98, c: pick(['#8a8680', '#5e5a55', K]), s: rnd(2.5, 5), rot: rnd(0, 6), vr: rnd(-0.1, 0.1), wob: rnd(0, 6), decay: rnd(0.008, 0.012), flat: true }));
        drain(1800);
      },
      // cancelled: a black bar slams across the poster, and everything else breaks up and falls
      fallen({ x, y }) {
        const W = innerWidth, by = Math.min(innerHeight - 70, y + 112);
        quake(3);
        pop(x, by, 2.6, (c, a) => {
          c.globalAlpha = a; c.rotate(-0.16); const w = W * 1.4, h = 62;
          c.fillStyle = RED; c.fillRect(-w / 2 + 6, -h / 2 + 6, w, h); c.fillStyle = K; c.fillRect(-w / 2, -h / 2, w, h);
          c.fillStyle = '#fff'; c.font = '900 34px "Archivo", "Helvetica Neue", sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('CANCELLED', 0, 2);
        }, { inn: 0.06, from: 2.2, ease: eo, out: 0.18 });
        later(80, () => sfx('thud'));
        later(600, () => { shards(x, y, 34, 1.3); dots(x, y, 50, K, [3, 10]); });
        drain(2400);
      },
    };
  }

  /* ================= TERMINAL: ASCII on an amber phosphor screen ================= */
  {
    const AMB = '#ffb000', GRN = '#9bd36a', CYN = '#6cc4d9', RED = '#ff5f4a', ORG = '#ff7a1a', TXT = '#eadfc8', PUR = '#d9a6ff';
    const MONO = (px, w = 500) => `${w} ${px}px "IBM Plex Mono", ui-monospace, monospace`;
    const glyph = (o) => P({ kind: 'txt', font: MONO(o.size || 16, o.w), glow: true, ...o });
    // glowing characters are drawn once into little sprites and stamped from there: a canvas shadow on every
    // character of every frame is far too slow on a phone
    const SPR = new Map();
    const spr = (ch, col, px, blur) => {
      const key = ch + col + px + blur; let s = SPR.get(key);
      if (!s) {
        const dpr = Math.min(devicePixelRatio || 1, 3), w = Math.ceil(px * 0.9 + blur * 2 + 4), h = Math.ceil(px * 1.4 + blur * 2), cv = document.createElement('canvas');
        cv.width = w * dpr; cv.height = h * dpr; const g = cv.getContext('2d'); g.scale(dpr, dpr);
        g.font = MONO(px, 700); g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = col;
        if (blur) { g.shadowColor = col; g.shadowBlur = blur; } g.fillText(ch, w / 2, h / 2);
        s = { cv, w, h }; if (SPR.size > 400) SPR.clear(); SPR.set(key, s);
      }
      return s;
    };
    const stampG = (c, ch, col, px, x, y, blur = 8) => { if (ch === ' ') return; const s = spr(ch, col, px, blur); c.drawImage(s.cv, x - s.w / 2, y - s.h / 2, s.w, s.h); };
    const sprayG = (x, y, n, cols, chars, sp = [1, 6], o = {}) => { for (let i = 0; i < n; i++) { const a = rnd(0, TAU), v = rnd(sp[0], sp[1]); glyph({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, t: pick(chars), c: pick(cols), size: rnd(12, 18), g: 0.08, drag: 0.94, decay: rnd(0.015, 0.03), ...o }); } };
    // text drawn along a path one character after another, like it's being typed
    const typed = (pts, o) => {
      const ln = mk(pts), step = o.step || 11, n = Math.max(2, (ln.len / step) | 0), chars = [];
      for (let i = 0; i <= n; i++) { const [px, py] = at(ln, i / n), [qx, qy] = at(ln, Math.min(1, (i + 1) / n)), sl = Math.atan2(qy - py, qx - px); chars.push([px, py, o.ch ? o.ch(sl, i) : Math.abs(Math.cos(sl)) < 0.38 ? '|' : Math.cos(sl) * Math.sin(sl) > 0 ? '\\' : '/']); }
      effect(o.dur || 0.6, (c, k, t) => {
        const shown = Math.min(chars.length, Math.ceil((t / (o.type || 0.12)) * chars.length)), fl = o.flicker ? (k < 0.12 ? 1 : k < 0.2 ? 0.25 : k < 0.3 ? 1 : (1 - k) * 1.3) : 1 - Math.max(0, (k - 0.7) / 0.3);
        c.globalCompositeOperation = 'lighter'; c.globalAlpha = Math.max(0, Math.min(1, fl));
        for (let i = 0; i < shown; i++) stampG(c, chars[i][2], o.col, o.size || 16, chars[i][0], chars[i][1], 10);
      }, o.delay || 0);
      return chars;
    };
    const scan = (dur = 0.5, col = 'rgba(255,176,0,1)', delay = 0) => effect(dur, (c, k) => {   // the screen flares, in scanlines
      c.globalCompositeOperation = 'lighter'; c.globalAlpha = 0.14 * (1 - k); c.fillStyle = col;
      for (let yy = 0; yy < innerHeight; yy += 4) c.fillRect(0, yy, innerWidth, 2);
    }, delay);
    S.terminal = {
      comet({ y, p }) {
        const W = innerWidth;
        for (let n = 0; n < p; n++) later(n * 260, () => {
          const y0 = y - rnd(120, 170), y1 = y0 + rnd(70, 120), fr = 52;
          glyph({ t: '@', size: 26, w: 700, c: AMB, x: -30, y: y0, vx: (W + 60) / fr, vy: (y1 - y0) / fr, g: 0, drag: 1, decay: 1 / (fr + 6), step: (q) => {
            if (q.f % 2) glyph({ t: pick(['=', '-', '~', '*', '.']), size: rnd(13, 18), c: pick([AMB, AMB, ORG, TXT]), x: q.x - q.vx * 1.5, y: q.y + rnd(-6, 6), vx: -q.vx * 0.1, vy: rnd(-0.3, 0.6), g: 0.02, drag: 0.95, decay: rnd(0.025, 0.04) });
          } });
        });
      },
      fireworks({ x, y, p }) {
        const H = innerHeight, PALS = [[AMB, ORG], [GRN, TXT], [CYN, TXT], [RED, AMB], [PUR, CYN]];
        spots(3 + p, x, y).forEach(([bx, by], i) => later(i * 220, () => {
          sfx('whoosh');
          const fr = 34;
          glyph({ t: '|', size: 18, w: 700, c: TXT, x: bx, y: H + 10, vx: 0, vy: -(H + 10 - by) / fr, g: 0, drag: 1, decay: 0.002, step: (q) => {
            glyph({ t: '.', c: AMB, x: q.x, y: q.y + 10, vx: rnd(-0.3, 0.3), vy: rnd(0.5, 1.5), g: 0.02, decay: 0.05, size: 14 });
            if (q.y > by) return;
            sfx('pop');
            const pal = PALS[i % PALS.length], ring = i % 2 === 0, n = ring ? 24 : 36;
            for (let j = 0; j < n; j++) { const a = ring ? (j / n) * TAU : rnd(0, TAU), v = ring ? 4.2 : rnd(1, 5.5); glyph({ x: q.x, y: q.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v * (ring ? 0.7 : 1), t: ring ? '*' : pick(['*', '+', 'o', '.', '\'']), c: pick(pal), size: rnd(13, 18), g: 0.06, drag: 0.95, decay: rnd(0.014, 0.022) }); }
            return false;
          } });
        }));
      },
      lightning({ x, y, p }) {
        for (let i = 0; i < 1 + p; i++) {
          const tx = x + (i ? rnd(-90, 90) : rnd(-10, 10)), ty = y - 30 + rnd(0, 30), d = i * 0.12;
          typed(G.zig(innerWidth * rnd(0.15, 0.85), -10, tx, ty, 3, 0.5), { col: i % 2 ? AMB : CYN, flicker: true, dur: 0.6, type: 0.1, delay: d, size: 18 });
          later(d * 1000 + 100, () => { sfx('zap', p); sprayG(tx, ty, 22, [AMB, TXT, CYN], ['*', '+', '\'', '.'], [2, 7], { g: 0.2 }); });
        }
        scan(0.5, 'rgba(108,196,217,1)', 0.08); quake(1);
      },
      supernova({ x, y, p }) {
        const W = innerWidth, H = innerHeight;
        for (let i = 0; i < 110; i++) { const a = rnd(0, TAU), r = rnd(Math.max(W, H) * 0.3, Math.max(W, H) * 0.7); glyph({ t: pick(['.', '.', ':', '*']), c: pick([AMB, TXT]), size: 14, x: x + Math.cos(a) * r, y: y + Math.sin(a) * r, home: [x, y, 0.012], vx: -Math.sin(a) * 2.5, vy: Math.cos(a) * 2.5, g: 0, drag: 0.9, decay: 0.026 }); }
        effect(0.62, (c, k) => { c.globalCompositeOperation = 'lighter'; c.font = MONO(14 + k * k * 60, 700); c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = AMB; c.shadowColor = AMB; c.shadowBlur = 20; c.fillText('@', x, y); });
        later(620, () => {
          sfx('pop'); quake(2); scan(0.8);
          sprayG(x, y, 160 + p * 60, [AMB, ORG, TXT, RED], ['#', '@', '%', '&', '*', '+', '='], [1, 9], { g: 0.05, decay: rnd(0.01, 0.018) });
          // a square ring of # expanding
          effect(0.9, (c, k) => {
            const r = 20 + eo(k) * Math.max(W, H) * 0.55; c.globalCompositeOperation = 'lighter'; c.globalAlpha = 1 - k;
            for (let s = -r; s <= r; s += 12) { stampG(c, '#', AMB, 16, x + s, y - r); stampG(c, '#', AMB, 16, x + s, y + r); stampG(c, '#', AMB, 16, x - r, y + s); stampG(c, '#', AMB, 16, x + r, y + s); }
          });
        });
      },
      galaxy({ x, y, p }) {
        const arms = 3 + p, cols = [AMB, CYN, PUR, TXT];
        for (let i = 0; i < 180 + p * 60; i++) {
          const arm = i % arms, d = Math.random(), r = 14 + d * Math.min(innerWidth, innerHeight) * 0.42;
          glyph({ x, y, t: d < 0.2 ? '@' : pick(['*', '.', '+', 'o', '.']), c: pick(cols), size: 12 + (1 - d) * 6, g: 0, drag: 0.985, decay: rnd(0.008, 0.012),
            orbit: { cx: x, cy: y, a: (arm / arms) * TAU + d * 3.4 + rnd(-0.2, 0.2), r, w: 0.1 - d * 0.055, dr: -0.08, tilt: 0.62, until: 66 + ((Math.random() * 10) | 0), fling: 1.3 } });
        }
      },
      aurora({ y, p }) {
        const W = innerWidth, bands = [[GRN, 0], [CYN, 1.7], [PUR, 3.1], [GRN, 4.4]].slice(0, 2 + p);
        effect(2.6, (c, k, t) => {
          const a = env(k, 0.2, 0.72), cols = Math.ceil(W / 10);
          c.globalCompositeOperation = 'lighter';
          bands.forEach(([col, ph], b) => {
            for (let i = 0; i < cols; i++) {
              const xx = i * 10 + 5, wv = Math.sin(xx * 0.014 + t * 1.6 + ph) * 24 + Math.sin(xx * 0.03 - t * 2 + ph) * 10;
              for (let r = 0; r < 4; r++) { c.globalAlpha = a * (0.9 - r * 0.2) * (0.6 + 0.4 * Math.sin(xx * 0.05 + t * 4 + b + r)); stampG(c, r ? (r === 3 ? '.' : ':') : '~', col, 16, xx, y - 250 + b * 36 + wv + r * 13, 6); }
            }
          });
        });
        for (let i = 0; i < 30 * p; i++) later(rnd(0, 1800), () => glyph({ t: pick(['*', '.', '+']), c: pick([TXT, CYN, GRN]), x: rnd(0, W), y: rnd(y - 320, y + 140), g: 0, drag: 1, decay: 0.02, size: 13 }));
      },
      inferno({ p }) {
        // the old demoscene fire: heat rises cell by cell and is drawn as ever-denser characters
        const W = innerWidth, H = innerHeight, cw = 9, ch = 13, cols = Math.ceil(W / cw) + 1, rows = Math.ceil((H * 0.55) / ch), RAMP = ' .,:;+*%#@';
        const heat = new Float32Array(cols * rows); let last = -1;
        const FIRE = (v) => (v > 0.85 ? '#fff6cf' : v > 0.65 ? '#ffd060' : v > 0.45 ? AMB : v > 0.25 ? ORG : RED);
        effect(2.3, (c, k, t) => {
          const step = Math.floor(t * 30);
          if (step !== last) {
            last = step; const src = k < 0.62 ? Math.min(1, 0.6 + k * 2) * (0.85 + 0.15 * p) : 0;
            for (let x = 0; x < cols; x++) heat[(rows - 1) * cols + x] = src * rnd(0.75, 1);
            for (let y = 0; y < rows - 1; y++) for (let x = 0; x < cols; x++) { const from = (y + 1) * cols + Math.min(cols - 1, Math.max(0, x + ((Math.random() * 3) | 0) - 1)); heat[y * cols + x] = Math.max(0, heat[from] - rnd(0, 0.075)); }
          }
          c.globalCompositeOperation = 'lighter';
          const y0 = H - rows * ch;
          for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
            const v = heat[y * cols + x]; if (v < 0.12) continue;
            c.globalAlpha = Math.min(1, v * 1.6); stampG(c, RAMP[Math.min(RAMP.length - 1, (v * RAMP.length) | 0)], FIRE(v), 13, x * cw, y0 + y * ch, 0);
          }
        });
        quake(1);
      },
      storm({ x, y, p }) {
        const W = innerWidth;
        for (let i = 0; i < 3 + p * 2; i++) later(i * rnd(260, 380), () => {
          const tx = x + rnd(-130, 130), ty = y + rnd(-40, 140);
          typed(G.zig(W * rnd(0.1, 0.9), -10, tx, ty, 3, 0.5), { col: i % 2 ? PUR : CYN, flicker: true, dur: 0.55, type: 0.08, size: 18 });
          sfx('zap', p + 1); scan(0.35, 'rgba(217,166,255,1)'); if (i % 2 === 0) quake(1);
        });
        for (let i = 0; i < 120 * p; i++) later(rnd(0, 2100), () => glyph({ t: '/', c: 'rgba(108,196,217,.7)', size: 14, x: rnd(0, W * 1.2), y: -10, vx: -2.2, vy: rnd(10, 14), g: 0, drag: 1, decay: 0.02, glow: false }));
      },
      meteors({ p }) {
        const W = innerWidth, H = innerHeight;
        for (let i = 0; i < 12 + p * 5; i++) later(i * 120 + rnd(0, 60), () => {
          const floor = H * rnd(0.55, 0.93), sp = rnd(8, 12);
          glyph({ t: 'O', size: 20, w: 700, c: AMB, x: rnd(W * 0.2, W * 1.3), y: -20, vx: -sp * 0.55, vy: sp, g: 0.04, drag: 1, decay: 0.002, step: (q) => {
            glyph({ t: '\\', size: 15, c: pick([ORG, RED, AMB]), x: q.x + 6, y: q.y - 10, vx: 0, vy: 0, g: 0, decay: 0.06 });
            if (q.y < floor) return;
            sprayG(q.x, q.y, 14, [AMB, ORG, RED, TXT], ['*', '.', '#', '\''], [2, 6], { g: 0.3 });
            if (Math.random() < 0.4) { sfx('thud'); quake(1); }
            return false;
          } });
        });
      },
      legend({ x, y, p }) {
        quake(3); scan(0.9);
        const w = Math.min(innerWidth - 24, 330), h = 124, L = x - w / 2, T = y - 66, cw = 11.5;
        const box = []; for (let s = 0; s <= w; s += cw) box.push([L + s, T, s ? (s + cw > w ? '+' : '=') : '+']);
        for (let s = cw; s < h; s += 14) box.push([L + w, T + s, '|']);
        for (let s = w; s >= 0; s -= cw) box.push([L + s, T + h, s && s + cw <= w ? '=' : '+']);
        for (let s = h - 14; s > 0; s -= 14) box.push([L, T + s, '|']);
        effect(3.2, (c, k, t) => {
          const n = Math.min(box.length, (t / 0.5) * box.length) | 0, a = k > 0.85 ? (1 - k) / 0.15 : 1;
          c.globalCompositeOperation = 'lighter';
          for (let i = 0; i < n; i++) { c.globalAlpha = a * (0.75 + 0.25 * Math.sin(t * 9 + i)); stampG(c, box[i][2], AMB, 16, box[i][0], box[i][1], 8); }
          c.font = MONO(16, 700); c.textAlign = 'center'; c.textBaseline = 'middle'; c.shadowBlur = 8;
          // a progress bar filling under the words
          const bar = Math.min(10, Math.floor(Math.max(0, t - 0.5) / 0.12)); c.globalAlpha = a; c.fillStyle = GRN; c.shadowColor = GRN;
          c.fillText(`[${'#'.repeat(bar)}${'.'.repeat(10 - bar)}] ${bar * 10}%`, x, T - 18);
        });
        later(500, () => this.terminal.fireworks({ x, y, p: 2 + p }));
        later(1300, () => { for (let i = 0; i < 90 * p; i++) later(rnd(0, 900), () => glyph({ t: pick(['1', '0', '*', '+', '#']), c: pick([AMB, GRN, CYN, PUR, RED]), size: 14, x: rnd(0, innerWidth), y: -10, vx: 0, vy: rnd(3, 6), g: 0.02, drag: 1, decay: 0.007 })); });
      },
    };
    // ---- streaks lost on Terminal: the process dies, louder each time ----
    const hx = (n) => Array.from({ length: n }, () => '0123456789abcdef'[(Math.random() * 16) | 0]).join('');
    const crackCh = (sl) => { const s = Math.abs(Math.sin(sl)); return s < 0.35 ? '-' : s > 0.85 ? '|' : Math.sin(sl) * Math.cos(sl) > 0 ? '\\' : '/'; };
    // lines of text printed down the screen, scrolling once they reach the bottom
    const printout = (lines, dur, o = {}) => effect(dur, (c, k, t) => {
      const H = innerHeight, lh = o.lh || 15, top = o.top || 64, shown = Math.min(lines.length, Math.floor(t * (o.rate || 30))), over = Math.max(0, top + shown * lh - (H - 30));
      c.globalCompositeOperation = 'lighter'; c.globalAlpha = (o.alpha || 0.85) * (o.fade === false ? 1 : 1 - Math.max(0, (k - 0.8) / 0.2)); c.font = MONO(o.size || 11); c.textAlign = 'left'; c.textBaseline = 'top';
      for (let i = 0; i < shown; i++) { const yy = top + i * lh - over; if (yy < 40) continue; c.fillStyle = typeof o.col === 'function' ? o.col(i) : o.col || AMB; c.fillText(lines[i], 10, yy); }
    }, o.delay || 0);
    L.terminal = {
      names: { crack: 'Process killed', glass: 'Segmentation fault', implode: 'Stack overflow', ash: 'Core dumped', fallen: 'Kernel panic' },
      // a crack types itself out of the number to both edges of the screen, in red
      crack({ x, y }) {
        for (const s of [-1, 1]) typed(G.zig(x + s * 62, y + rnd(-6, 6), x + s * (innerWidth * 0.5 + 10), y + rnd(-40, 40), 3, 0.5), { col: RED, size: 16, dur: 1.5, type: 0.35, step: 10, ch: crackCh });
        later(40, () => sprayG(x, y, 14, [RED, AMB], ['.', ',', "'", '`'], [1, 4], { g: 0.2 }));
        scan(0.4, 'rgba(255,95,74,1)');
      },
      // the number bursts into stray characters that rain down the screen
      glass({ x, y }) {
        sprayG(x, y, 80, [AMB, AMB, RED, TXT], ['0', '1', '#', '%', '&', '$', '@', '*', '/', '\\', '?'], [2, 9], { g: 0.28, drag: 0.985, decay: 0.012 });
        scan(0.5, 'rgba(255,95,74,1)'); quake(1); drain(900);
      },
      // code from all over the screen is pulled into the number until the stack gives way
      implode({ x, y }) {
        const R = Math.max(innerWidth, innerHeight) * 0.6;
        for (let i = 0; i < 150; i++) { const a = rnd(0, TAU), r = rnd(80, R);
          later(rnd(0, 500), () => glyph({ t: pick(['{', '}', '(', ')', ';', '0', '1', '<', '>', '[', ']']), x: x + Math.cos(a) * r, y: y + Math.sin(a) * r * 0.9, c: pick([AMB, AMB, ORG, TXT]), size: rnd(12, 18),
            vx: -Math.sin(a) * 2, vy: Math.cos(a) * 2, g: 0, drag: 0.92, home: [x, y, 0.012], decay: 0.008, step: (q) => Math.hypot(q.x - x, q.y - y) > 12 })); }
        later(1150, () => { scan(0.5, 'rgba(255,95,74,1)'); sprayG(x, y, 30, [RED, AMB], ['x', '#', '!'], [2, 7]); quake(2); });
        drain(1400);
      },
      // a memory dump scrolls past while the number's characters cool from white-hot to nothing
      ash({ x, y }) {
        printout(Array.from({ length: 70 }, () => `0x${hx(8)}  ${Array.from({ length: 8 }, () => hx(2)).join(' ')}  ${hx(4)}`), 2.3, { col: '#8a6418', alpha: 0.6, rate: 32 });
        for (let i = 0; i < 60; i++) later(rnd(0, 1200), () => glyph({ t: pick(['#', '%', '*', '+', '.', '0']), x: x + rnd(-80, 80), y: y + rnd(-20, 20), vx: rnd(-0.5, 0.5), vy: rnd(-1.5, 0.3), g: 0.05, drag: 0.98, size: rnd(12, 18),
          cs: ['#fff3da', AMB, ORG, RED, '#7a2a1a', '#3a1a10'], decay: rnd(0.008, 0.013) }));
        drain(1800);
      },
      // kernel panic: the trace prints down the screen, then the tube switches off
      fallen({ x, y, n }) {
        const W = innerWidth, H = innerHeight, fns = ['combo_break', 'streak_free', 'answer_again', 'do_exit', 'sched_lose', 'memory_fade', 'flow_stop'];
        const lines = ['Kernel panic - not syncing: streak lost', `CPU: 0 PID: 1 Comm: flow Tainted: x${n}`, 'Call Trace:', ...Array.from({ length: 34 }, () => ` [<${hx(12)}>] ${pick(fns)}+0x${hx(2)}/0x${hx(3)}`), '---[ end Kernel panic ]---'];
        printout(lines, 1.35, { col: (i) => (i < 2 ? RED : AMB), rate: 34, fade: false });
        scan(0.4, 'rgba(255,95,74,1)'); quake(2);
        effect(1.2, (c, k) => {
          // the picture squeezes to a white line, the line to a dot, the dot fades; then the screen comes back
          const hk = eo(Math.min(1, k / 0.28)), wk = eo(Math.max(0, (k - 0.28) / 0.22)), bh = Math.max(2, H * (1 - hk)), bw = Math.max(3, W * (1 - wk));
          c.globalAlpha = k > 0.82 ? (1 - k) / 0.18 : 1; c.fillStyle = '#050403';
          c.fillRect(0, 0, W, y - bh / 2); c.fillRect(0, y + bh / 2, W, H); c.fillRect(0, y - bh / 2, x - bw / 2, bh); c.fillRect(x + bw / 2, y - bh / 2, W, bh);
          const glow = hk * hk * (1 - Math.max(0, (k - 0.5) / 0.25));
          if (glow > 0) { c.globalCompositeOperation = 'lighter'; c.globalAlpha = Math.min(1, glow); const g = c.createRadialGradient(x, y, 0, x, y, Math.max(12, bw * 0.6));
            g.addColorStop(0, '#fff3da'); g.addColorStop(0.3, 'rgba(255,176,0,.7)'); g.addColorStop(1, 'rgba(255,176,0,0)'); c.fillStyle = g; c.fillRect(x - bw / 2 - 20, y - bh / 2 - 6, bw + 40, bh + 12); }
        }, 1.35);
        later(1350, () => sfx('thud'));
        drain(2400);
      },
    };
  }

  /* ================= GRAPHITE: quiet hairlines, one ring at a time, no shaking ================= */
  {
    const TX = '#e8e8e6', ACC = '#f07858', GRN = '#6cc59a', BLU = '#7aa7e8', GLD = '#e3a35a', VIO = '#b59cf0', DIM = '#8d8f94';
    const hair = (col, w = 1.2, o = {}) => pen(col, w, { alpha: 0.9, ...o });
    const ring = (x, y, r, col, dur = 1, delay = 0, w = 1.2, dots = 0) => effect(dur, (c, k, t) => {
      const R = 4 + r * eo(k), a = 1 - k; c.globalAlpha = a; c.strokeStyle = col; c.lineWidth = w; c.beginPath(); c.arc(x, y, R, 0, TAU); c.stroke();
      if (dots) { c.fillStyle = col; for (let i = 0; i < dots; i++) { const an = (i / dots) * TAU + t * 0.8; c.beginPath(); c.arc(x + Math.cos(an) * R, y + Math.sin(an) * R, 1.8, 0, TAU); c.fill(); } }
    }, delay);
    const streak = (x0, y0, x1, y1, col, dur = 0.9, delay = 0, len = 0.35) => effect(dur, (c, k) => {
      const h = eo(k / 0.85), tl = Math.max(0, h - len), hx = x0 + (x1 - x0) * h, hy = y0 + (y1 - y0) * h, tx = x0 + (x1 - x0) * tl, ty = y0 + (y1 - y0) * tl;
      const g = c.createLinearGradient(tx, ty, hx, hy); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, col);
      c.globalAlpha = k > 0.85 ? (1 - k) / 0.15 : 1; c.strokeStyle = g; c.lineWidth = 1.4; c.lineCap = 'round'; c.beginPath(); c.moveTo(tx, ty); c.lineTo(hx, hy); c.stroke();
      c.fillStyle = col; c.beginPath(); c.arc(hx, hy, 2.4, 0, TAU); c.fill();
    }, delay);
    S.graphite = {
      comet({ y, p }) { const W = innerWidth; for (let i = 0; i < p; i++) streak(-20, y - 150 + i * 30, W + 20, y - 60 + i * 30, TX, 1.1, i * 0.25); },
      fireworks({ x, y, p }) {
        const cols = [ACC, BLU, GRN, GLD, VIO];
        spots(3 + p, x, y).forEach(([bx, by], i) => { const d = i * 0.2; ring(bx, by, 46, cols[i % 5], 1.1, d, 1.2, 12); ring(bx, by, 26, cols[i % 5], 0.8, d + 0.08, 1); later(d * 1000, () => sfx('pop')); });
      },
      lightning({ x, y, p }) {
        for (let i = 0; i < 1 + p; i++) { const tx = x + (i ? rnd(-80, 80) : 0), ty = y - 46, d = i * 0.14, B = G.zig(innerWidth * rnd(0.2, 0.8), -10, tx, ty, 6, 0.4);
          effect(0.7, (c, k) => { c.globalAlpha = k < 0.1 ? 1 : k < 0.18 ? 0.2 : (1 - k) * 1.2; c.strokeStyle = i ? BLU : TX; c.lineWidth = 1.3; c.lineJoin = 'round'; trace(c, B); c.stroke(); }, d);
          ring(tx, ty, 40, i ? BLU : TX, 0.8, d + 0.05); later(d * 1000, () => sfx('zap', p)); }
      },
      supernova({ x, y, p }) {
        for (let i = 0; i < 60; i++) { const a = rnd(0, TAU), r = rnd(160, 320); P({ x: x + Math.cos(a) * r, y: y + Math.sin(a) * r, home: [x, y, 0.01], g: 0, drag: 0.9, c: TX, s: 1.4, decay: 0.025, alpha: 0.8 }); }
        later(600, () => {
          sfx('pop'); ring(x, y, Math.max(innerWidth, innerHeight) * 0.5, GLD, 1.4, 0, 1.4); ring(x, y, 120, TX, 1, 0.1, 1);
          const rays = []; for (let i = 0; i < 24 + p * 6; i++) { const a = (i / (24 + p * 6)) * TAU; rays.push([[x + Math.cos(a) * 70, y + Math.sin(a) * 70], [x + Math.cos(a) * 170, y + Math.sin(a) * 170]]); }
          drawn(rays, { dur: 1.2, inn: 0.3, out: 0.5, pen: hair(GLD, 1, { alpha: 0.6 }) });
        });
      },
      galaxy({ x, y, p }) {
        const orbits = [[70, 0.3, BLU], [110, -0.4, VIO], [150, 0.15, ACC], [190, -0.2, GRN]].slice(0, 2 + p);
        effect(2.1, (c, k, t) => {
          const a = env(k, 0.15, 0.75);
          orbits.forEach(([r, tilt, col], i) => {
            c.globalAlpha = a * 0.45; c.strokeStyle = col; c.lineWidth = 1; trace(c, G.arc(x, y, r, 0, TAU, 72, r * 0.38, tilt)); c.stroke();
            const an = t * (1.6 - i * 0.25) + i * 1.7, [px, py] = G.arc(x, y, r, an, an, 1, r * 0.38, tilt)[0];
            c.globalAlpha = a; c.fillStyle = col; c.beginPath(); c.arc(px, py, 3, 0, TAU); c.fill();
          });
        });
      },
      aurora({ y, p }) {
        const W = innerWidth, cols = [GRN, '#6cbdb0', BLU, '#9aa4ec', VIO].slice(0, 3 + p);
        effect(2.4, (c, k, t) => {
          const f = eo(k / 0.45), a = k > 0.75 ? (1 - k) / 0.25 : 1;
          cols.forEach((col, i) => { c.globalAlpha = a * 0.8; c.strokeStyle = col; c.lineWidth = 1.1; trace(c, G.wave(0, W * f, y - 200 + i * 12, 22 - i * 2, 260 - i * 14, t * 1.4 + i * 0.4, 80)); c.stroke(); });
        });
      },
      inferno({ p }) {
        const W = innerWidth, H = innerHeight;
        effect(2.2, (c, k) => { const a = Math.sin(k * Math.PI) * 0.14, g = c.createLinearGradient(0, H, 0, H * 0.6); g.addColorStop(0, `rgba(240,120,88,${a})`); g.addColorStop(1, 'rgba(240,120,88,0)'); c.fillStyle = g; c.fillRect(0, H * 0.6, W, H * 0.4); });
        for (let i = 0; i < 80 * p; i++) later(rnd(0, 1700), () => P({ x: rnd(0, W), y: H + 4, vx: rnd(-0.3, 0.3), vy: -rnd(2, 4.5), g: -0.01, drag: 0.99, wob: rnd(0, 6), c: pick([ACC, GLD, ACC]), s: rnd(1, 1.8), decay: rnd(0.008, 0.014) }));
      },
      storm({ x, y, p }) {
        const W = innerWidth;
        for (let i = 0; i < 2 + p; i++) later(200 + i * 420, () => { const B = G.zig(W * rnd(0.2, 0.8), -10, x + rnd(-100, 100), y + rnd(-20, 120), 6, 0.4);
          effect(0.6, (c, k) => { c.globalAlpha = k < 0.1 ? 1 : k < 0.18 ? 0.2 : (1 - k) * 1.2; c.strokeStyle = VIO; c.lineWidth = 1.3; trace(c, B); c.stroke(); }); sfx('zap', p + 1); });
        for (let i = 0; i < 90 * p; i++) later(rnd(0, 2000), () => P({ x: rnd(-W * 0.2, W), y: -10, vx: 1.6, vy: rnd(11, 15), g: 0, drag: 1, s: 0.9, c: 'rgba(200,205,215,.4)', trail: 1.6, decay: 0.02 }));
      },
      meteors({ p }) {
        const W = innerWidth, H = innerHeight;
        for (let i = 0; i < 8 + p * 3; i++) { const x1 = rnd(W * 0.05, W * 0.9), y1 = H * rnd(0.45, 0.9), d = i * 0.17; streak(x1 + 260, y1 - 420, x1, y1, pick([TX, GLD, ACC]), 0.8, d, 0.4); ring(x1, y1, 24, DIM, 0.7, d + 0.68); }
      },
      legend({ x, y, p }) {
        const cols = [GLD, ACC, BLU, GRN, VIO];
        cols.forEach((col, i) => ring(x, y, 90 + i * 40, col, 2.6, i * 0.18, 1.2, 6 + i * 2));
        effect(3.1, (c, k, t) => {
          const a = env(k, 0.15, 0.7) * 0.35, L = Math.hypot(innerWidth, innerHeight);
          c.strokeStyle = GLD; c.lineWidth = 1; c.globalAlpha = a;
          c.beginPath(); for (let i = 0; i < 18; i++) { const an = t * 0.3 + (i / 18) * TAU; c.moveTo(x + Math.cos(an) * 80, y + Math.sin(an) * 80); c.lineTo(x + Math.cos(an) * L, y + Math.sin(an) * L); } c.stroke();
        });
        later(900, () => this.graphite.fireworks({ x, y, p: 2 + p }));
      },
    };
    // ---- streaks lost on Graphite: quiet, hairline, and never shaking ----
    L.graphite = {
      // one hairline splits the number, and the halves slide apart
      crack({ x, y }) {
        effect(1.6, (c, k) => {
          const w = innerWidth * 0.46 * eo(k / 0.3), s = eo(Math.max(0, (k - 0.3) / 0.7)) * 10; c.globalAlpha = k > 0.6 ? (1 - k) / 0.4 : 1;
          c.strokeStyle = ACC; c.lineWidth = 1.2; c.beginPath(); c.moveTo(x - w, y - s); c.lineTo(x - 8, y - s); c.moveTo(x + 8, y + s); c.lineTo(x + w, y + s); c.stroke();
        });
      },
      // a ring round the number breaks into arcs, which drift apart and fall
      glass({ x, y }) {
        const n = 10, R = 84, segs = Array.from({ length: n }, (_, i) => ({ a: (i / n) * TAU, v: rnd(0.6, 1.4), sp: rnd(-0.6, 0.6) }));
        effect(1.9, (c, k) => {
          const out = eo(Math.max(0, (k - 0.15) / 0.85)); c.globalAlpha = k < 0.08 ? k / 0.08 : 1 - out; c.strokeStyle = TX; c.lineWidth = 1.2;
          for (const s of segs) { const mid = s.a + Math.PI / n, gap = 0.04 + out * 0.05;
            c.save(); c.translate(x + Math.cos(mid) * out * 90 * s.v, y + Math.sin(mid) * out * 90 * s.v + out * out * 80); c.rotate(out * s.sp); c.beginPath(); c.arc(0, 0, R, s.a + gap, s.a + TAU / n - gap); c.stroke(); c.restore(); }
        });
        drain(900);
      },
      // rings close in on the number, one after another, to a single point
      implode({ x, y }) {
        const R = Math.max(innerWidth, innerHeight) * 0.6;
        for (let i = 0; i < 4; i++) effect(1.1, (c, k) => { c.globalAlpha = Math.min(1, k * 3) * (1 - k * 0.4); c.strokeStyle = i % 2 ? DIM : TX; c.lineWidth = 1.2; c.beginPath(); c.arc(x, y, R * (1 - eo(k)) + 4, 0, TAU); c.stroke(); }, i * 0.22);
        effect(0.9, (c, k) => { c.globalAlpha = 1 - k; c.fillStyle = ACC; c.beginPath(); c.arc(x, y, 3, 0, TAU); c.fill(); c.strokeStyle = ACC; c.lineWidth = 1; c.beginPath(); c.arc(x, y, 6 + eo(k) * 60, 0, TAU); c.stroke(); }, 1.6);
        drain(1400);
      },
      // the underline recedes and the number turns to fine dust that settles
      ash({ x, y }) {
        effect(1.6, (c, k) => { const l = eo(k / 0.8); c.globalAlpha = 1 - k * 0.5; c.strokeStyle = ACC; c.lineWidth = 1.2; c.beginPath(); c.moveTo(x - 80 + 160 * l, y + 34); c.lineTo(x + 80, y + 34); c.stroke(); });
        for (let i = 0; i < 120; i++) later(rnd(0, 900), () => P({ x: x + rnd(-80, 80), y: y + rnd(-22, 22), vx: rnd(-0.3, 0.3), vy: rnd(-0.4, 0.4), g: 0.03, drag: 0.98, s: rnd(0.6, 1.6), c: pick([TX, DIM, DIM, ACC]), decay: rnd(0.007, 0.012), wob: rnd(0, 6) }));
        drain(1800);
      },
      // the streak as a chart: a long climb to its peak, then straight off the bottom
      fallen({ x, y, n }) {
        const W = innerWidth, H = innerHeight, base = Math.min(H - 60, y + 150), peak = [Math.min(W - 70, x + 40), y - 92], rise = [];
        for (let i = 0; i <= 24; i++) { const k = i / 24; rise.push([16 + (peak[0] - 16) * k, base - (base - peak[1]) * Math.pow(k, 1.6) + rnd(-5, 5) * (1 - k) * (i ? 1 : 0)]); }
        rise[24] = peak;
        drawn([seg(16, base, W - 16, base, 2)], { dur: 2.7, inn: 0.1, out: 0.2, pen: hair(DIM, 1) });
        drawn([rise], { dur: 2.7, inn: 0.32, out: 0.2, pen: hair(TX, 1.3) });
        drawn([[peak, [peak[0] + 24, H + 20]]], { dur: 1.8, inn: 0.22, out: 0.25, delay: 0.9, pen: hair(ACC, 1.6) });
        effect(1.9, (c, k) => { c.globalAlpha = env(k, 0.1, 0.7); c.fillStyle = ACC; c.beginPath(); c.arc(peak[0], peak[1], 3, 0, TAU); c.fill();
          c.fillStyle = DIM; c.font = '500 11px "IBM Plex Sans", system-ui, sans-serif'; c.textAlign = 'left'; c.textBaseline = 'middle'; c.fillText(`${n}`, peak[0] + 8, peak[1] - 8); }, 0.85);
        drain(2400);
      },
    };
  }

  /* ================= CHALK: grainy strokes on the board, and dust ================= */
  {
    const WH = '#eeede6', YEL = '#f4d77a', GRN = '#a8e6a3', BLU = '#9fd3f2', ORG = '#f6b26b', PNK = '#f49ab0', VIO = '#d3b8f5';
    const COLS = [YEL, PNK, BLU, GRN, VIO, ORG];
    const burst = (x, y, col, r, kind, delay = 0) => {
      const n = kind === 'dash' ? 16 : 11, rays = [];
      for (let i = 0; i < n; i++) { const a = (i / n) * TAU + rnd(-0.1, 0.1), r0 = kind === 'dash' ? r * 0.6 : r * 0.2, r1 = r * rnd(0.85, 1.05);
        rays.push(G.jit([[x + Math.cos(a) * r0, y + Math.sin(a) * r0], [x + Math.cos(a) * (r0 + r1) / 2, y + Math.sin(a) * (r0 + r1) / 2], [x + Math.cos(a) * r1, y + Math.sin(a) * r1]], 0.8)); }
      drawn(rays, { dur: 1.2, inn: 0.22, out: 0.35, delay, pen: chalk(col, 4.5, { dust: 0.25 }) });
      later(delay * 1000 + 250, () => { sfx('pop'); for (let i = 0; i < 12; i++) dust(x + rnd(-r, r), y + rnd(-r, r), 1, { g: 0.05 }); });
    };
    const clap = (x, y, n) => { for (let i = 0; i < n * 2; i++) { const a = rnd(0, TAU), v = rnd(0.5, 3.5); P({ kind: 'flame', x: x + rnd(-10, 10), y: y + rnd(-10, 10), vx: Math.cos(a) * v, vy: Math.sin(a) * v, c: 'rgba(238,237,228,.16)', s: rnd(3, 8), grow: 2.5, g: 0.01, drag: 0.95, decay: rnd(0.008, 0.014) }); } };
    S.chalk = {
      comet({ y, p }) {
        const W = innerWidth;
        for (let n = 0; n < p; n++) later(n * 300, () => {
          const path = mk(G.arc(W / 2, y + 260, W * 0.95, Math.PI * 1.14, Math.PI * 1.86, 60));
          effect(1.3, (c, k, t) => {
            const f = eo(k / 0.85), a = k > 0.8 ? (1 - k) / 0.2 : 1, [hx, hy] = at(path, f);
            for (let j = -1; j <= 1; j++) { c.save(); c.translate(0, j * 7); chalk(j ? YEL : WH, j ? 2.5 : 3.5, { dust: 0 })(c, sub(path, f).slice(-18), a * (j ? 0.6 : 1), 0, false); c.restore(); }
            c.save(); chalk(YEL, 3.5, { close: true, dust: 0 })(c, G.star(hx, hy, 20, 9, 5, t * 3), a, 0, false); c.restore();
            if (Math.random() < 0.6) dust(hx, hy, 1);
          });
        });
      },
      fireworks({ x, y, p }) {
        const H = innerHeight;
        spots(3 + p, x, y).forEach(([bx, by], i) => {
          const d = i * 0.22;
          drawn([[[bx + rnd(-20, 20), H], [bx, by + 16]]], { dur: 0.6, inn: 0.4, out: 0.5, delay: d, pen: chalk(WH, 2.5, { dust: 0.6 }) });
          burst(bx, by, COLS[i % COLS.length], rnd(44, 60), i % 2 ? 'dash' : 'rays', d + 0.24);
        });
      },
      lightning({ x, y, p }) {
        for (let i = 0; i < 1 + p; i++) {
          const bx = x + (i ? (i % 2 ? -1 : 1) * rnd(90, 125) : 14), by = y - (i ? 36 : 66), s = i ? 48 : 72, d = i * 0.12, B = G.jit(G.bolt(bx, by, s, i ? rnd(-0.3, 0.3) : 0.12), 1);
          drawn([B], { dur: 1.4, inn: 0.16, out: 0.3, delay: d, pen: chalk(YEL, 5, { close: true }) });
          effect(1.15, (c, k) => {   // chalk hatching inside
            c.save(); trace(c, B, true); c.clip(); const hat = []; for (let h = -s * 2; h < s * 2; h += 7) hat.push([[bx + h - s, by - s * 1.2], [bx + h + s, by + s * 1.2]]);
            hat.forEach((ln) => chalk(YEL, 2, { dust: 0 })(c, ln, Math.min(1, k * 5) * (k > 0.7 ? (1 - k) / 0.3 : 1) * 0.6, 0, false)); c.restore();
          }, d + 0.2);
          later(d * 1000 + 60, () => { sfx('zap', p); if (!i) quake(1); clap(bx, by + s, 6); });
        }
      },
      supernova({ x, y, p }) {
        drawn([G.jit(G.spiral(x, y, 170, 8, 0, 3, 150, 0.8), 1.2)], { dur: 1, inn: 0.62, out: 0.25, pen: chalk(WH, 3.5) });
        later(640, () => {
          sfx('pop'); quake(1); clap(x, y, 14 + p * 4);
          const n = 20 + p * 4, R = Math.hypot(innerWidth, innerHeight) * 0.5, rays = [];
          for (let i = 0; i < n; i++) { const a = (i / n) * TAU, r0 = rnd(60, 72), r1 = r0 + rnd(R * 0.3, R * (i % 2 ? 0.55 : 0.85)); rays.push([[x + Math.cos(a) * r0, y + Math.sin(a) * r0 * 0.8], [x + Math.cos(a) * r1, y + Math.sin(a) * r1 * 0.8]]); }
          drawn(rays, { dur: 1.3, inn: 0.2, out: 0.4, pen: chalk((i) => (i % 2 ? ORG : YEL), 4.5, { dust: 0.15 }) });
          [0, 0.12].forEach((d, j) => drawn([G.jit(G.arc(x, y, 92 + j * 40, rnd(0, 6), rnd(0, 6) + TAU * 1.03, 60, (92 + j * 40) * 0.8), 1.6)], { dur: 1.2, inn: 0.25, out: 0.4, delay: d, pen: chalk(j ? PNK : WH, 4) }));
        });
      },
      galaxy({ x, y, p }) {
        const arms = 3 + p, cols = [PNK, VIO, BLU, WH];
        const lines = Array.from({ length: arms }, (_, a) => G.spiral(x, y, 8, Math.min(innerWidth, innerHeight) * 0.44, (a / arms) * TAU, 0.55, 40, 0.62));
        effect(2.1, (c, k, t) => {
          const f = eo(k / 0.4), a = k > 0.75 ? (1 - k) / 0.25 : 1, rot = t * 0.9;
          lines.forEach((ln, i) => { const L = mk(G.rot(ln, x, y, rot)); c.save(); chalk(cols[i % 4], 5, { dust: 0.08 })(c, sub(L, f), a, 0, f < 1); c.restore(); });
        });
        for (let i = 0; i < 40 * p; i++) later(rnd(100, 1500), () => { const a = rnd(0, TAU), r = rnd(30, 170); dust(x + Math.cos(a) * r, y + Math.sin(a) * r * 0.62, 1, { s: rnd(1.5, 3), c: pick(['rgba(255,255,250,.85)', 'rgba(244,215,122,.8)']), g: 0 }); });
      },
      aurora({ y, p }) {
        // the broad side of the chalk, dragged across in soft wavy bands
        const W = innerWidth, bands = [[GRN, 0], [BLU, 1.7], [VIO, 3.1], [GRN, 4.4]].slice(0, 2 + p).map(([col, ph]) => ({ col, ph, pen: chalk(col, 24, { dust: 0, alpha: 0.5 }) }));
        effect(2.6, (c, k, t) => {
          const f = eo(k / 0.5), a = k > 0.72 ? (1 - k) / 0.28 : 1;
          bands.forEach((b, i) => { c.save(); b.pen(c, G.wave(-10, (W + 20) * f, y - 230 + i * 34, 20, 240, t * 1.2 + b.ph, 60), a * 0.55, 0, false); c.restore(); });
        });
      },
      inferno({ p }) {
        const W = innerWidth, H = innerHeight, n = 6 + p * 2, fl = Array.from({ length: n }, (_, i) => ({ x: W * ((i + 0.5) / n) + rnd(-10, 10), w: rnd(46, 72), h: rnd(120, 230), ph: rnd(0, 6), o: chalk(ORG, 4, { close: true, dust: 0 }), i: chalk(YEL, 3, { close: true, dust: 0 }) }));
        effect(2.3, (c, k, t) => {
          const grow = eo(k / 0.35) * (k > 0.7 ? 1 - (k - 0.7) / 0.3 : 1);
          for (const f of fl) { const fh = f.h * grow * (1 + 0.1 * Math.sin(t * 10 + f.ph)), lean = Math.sin(t * 5 + f.ph) * 10; if (fh < 6) continue;
            c.save(); f.o(c, G.flame(f.x, H + 6, f.w, fh, lean), 1, 0, false); f.i(c, G.flame(f.x, H + 6, f.w * 0.5, fh * 0.55, lean * 0.6, 2), 0.9, 0, false); c.restore(); }
        });
        for (let i = 0; i < 40 * p; i++) later(rnd(0, 1700), () => dust(rnd(0, W), H - rnd(20, 120), 1, { g: -0.02, vy: -rnd(1, 2.5), c: pick(['rgba(246,178,107,.8)', 'rgba(244,215,122,.8)', 'rgba(244,154,176,.7)']) }));
      },
      storm({ x, y, p }) {
        const W = innerWidth, cl = G.jit(G.cloud(x, y - 175, Math.min(270, W * 0.68)), 1.6);
        drawn([cl], { dur: 2.3, inn: 0.2, out: 0.2, pen: chalk(WH, 4.5, { close: true }) });
        for (let i = 0; i < 2 + p * 2; i++) later(400 + i * rnd(220, 340), () => {
          const sx = x + rnd(-110, 110); drawn([G.zig(sx, y - 140, sx + rnd(-60, 60), y + rnd(40, 160), 4, 0.5)], { dur: 0.7, inn: 0.12, out: 0.4, pen: chalk(YEL, 4.5) });
          sfx('zap', p + 1); if (i % 2 === 0) quake(1);
        });
        for (let i = 0; i < 70 * p; i++) later(rnd(250, 2100), () => P({ x: x + rnd(-150, 150), y: y - 140, vx: 1.2, vy: rnd(7, 10), g: 0, drag: 1, c: 'rgba(159,211,242,.7)', s: 1.6, trail: 1.6, decay: 0.022 }));
      },
      meteors({ p }) {
        const W = innerWidth, H = innerHeight;
        for (let i = 0; i < 9 + p * 4; i++) later(i * 150 + rnd(0, 80), () => {
          const floor = H * rnd(0.5, 0.9), sp = rnd(8, 11), col = pick([WH, ORG, YEL]), rock = chalk(col, 3, { close: true, dust: 0 }), tail = chalk(col, 2, { dust: 0 });
          const m = { x: rnd(W * 0.2, W * 1.3), y: -20 };
          effect(3, (c, k, t) => {
            if (m.done) return; m.x -= sp * 0.55; m.y += sp;
            rock(c, G.arc(m.x, m.y, 9, 0, TAU, 12), 1, 0, false);
            for (let j = -1; j <= 1; j++) tail(c, [[m.x + 10 + j * 6, m.y - 10 + j * 6 - 10], [m.x + 40 + j * 6, m.y - 60 + j * 6]], 0.7, 0, false);
            if (m.y >= floor) { m.done = true; burst(m.x, m.y, col, 26, 'rays'); clap(m.x, m.y, 4); if (Math.random() < 0.35) sfx('thud'); }
          });
        });
      },
      legend({ x, y, p }) {
        quake(2);
        const star = G.star(x, y - 6, 165, 70, 5);
        drawn([G.jit(star, 1.4), G.jit(star, 2.8)], { dur: 3.1, inn: 0.16, out: 0.18, stagger: 0.12, pen: chalk((i) => (i ? WH : YEL), (i) => (i ? 3 : 5.5), { close: true }) });
        drawn([G.jit(G.wave(x - 110, x + 110, y + 70, 3, 50, 0, 30), 0.8)], { dur: 2.8, inn: 0.12, out: 0.2, delay: 0.45, pen: chalk(PNK, 5) });
        spots(5 + p, x, y).forEach(([bx, by], i) => burst(bx, by, COLS[i % COLS.length], rnd(36, 52), i % 2 ? 'dash' : 'rays', 0.5 + i * 0.2));
        later(1500, () => { clap(innerWidth * 0.2, innerHeight * 0.75, 18 * p); clap(innerWidth * 0.8, innerHeight * 0.75, 18 * p); });
      },
    };
    // ---- streaks lost on Chalk: the chalk snaps, it's crossed out, wiped off, and the board is cleaned ----
    const stick = (c, b) => { c.fillStyle = WH; c.fillRect(b.l, -5, b.w, 10); c.fillStyle = 'rgba(0,0,0,.1)'; c.fillRect(b.l, 1, b.w, 4); c.fillStyle = 'rgba(255,255,255,.5)'; c.fillRect(b.l + (b.l ? b.w - 5 : 0), -5, 5, 10); };
    // a board duster: a wooden back over a felt pad, wiping along a path and leaving a smear
    const duster = (path, dur, delay = 0) => {
      const P0 = mk(path);
      effect(dur, (c, k) => {
        const f = eo(k / 0.65), [hx, hy, a] = at(P0, f), al = k > 0.78 ? (1 - k) / 0.22 : 1;
        c.globalAlpha = al * 0.15; c.strokeStyle = WH; c.lineCap = 'round'; c.lineWidth = 60; trace(c, sub(P0, f)); c.stroke(); c.globalAlpha = al * 0.08; c.lineWidth = 76; c.stroke();
        if (f < 1 && Math.random() < 0.7) dust(hx + rnd(-36, 36), hy + 14, 1, { vy: rnd(0, 1) });
        c.globalAlpha = al; c.translate(hx, hy); c.rotate(a * 0.3 - 0.08);
        c.fillStyle = 'rgba(0,0,0,.25)'; c.fillRect(-38, -12, 80, 32);
        c.fillStyle = '#9a6a3c'; c.fillRect(-42, -18, 84, 24); c.fillStyle = 'rgba(60,30,10,.35)'; for (let i = -30; i < 40; i += 13) c.fillRect(i, -16, 2, 20);
        c.fillStyle = '#d9d5c9'; c.fillRect(-42, 6, 84, 10); c.fillStyle = 'rgba(238,237,228,.6)'; c.fillRect(-42, 14, 84, 3);
      }, delay);
    };
    L.chalk = {
      // a stick of chalk snaps in two above the number and the halves drop, in a puff of dust
      crack({ x, y }) {
        const sy = y - 86;
        bodies([{ x: x - 1, y: sy, vx: -1.6, vy: -2.5, vr: -0.12, l: -40, w: 40, t0: 0.25, g: 0.4 }, { x: x + 1, y: sy, vx: 1.4, vy: -2, vr: 0.15, l: 0, w: 38, t0: 0.25, g: 0.4 }], 1.6, stick, { floor: innerHeight - 30, bounce: 0.3, inn: 0.05 });
        later(250, () => { for (let i = 0; i < 14; i++) dust(x, sy, 1, { vx: rnd(-1.5, 1.5), vy: rnd(-1.5, 0.5) }); clap(x, sy, 4); });
      },
      // a big chalk cross over it
      glass({ x, y }) {
        drawn([G.jit(seg(x - 92, y - 52, x + 92, y + 52, 14), 1.5), G.jit(seg(x + 92, y - 52, x - 92, y + 52, 14), 1.5)], { dur: 1.8, inn: 0.16, out: 0.3, stagger: 0.16, pen: chalk(PNK, 6, { dust: 0.6 }) });
        later(500, () => clap(x, y, 6));
        drain(900);
      },
      // the duster wipes it off the board
      implode({ x, y }) {
        const W = innerWidth; duster(Array.from({ length: 41 }, (_, i) => [-60 + (W + 120) * (i / 40), y + Math.sin((i / 40) * TAU * 1.5) * 26]), 1.9);
        later(1300, () => clap(x, y, 10));
        drain(1400);
      },
      // the number crumbles to chalk dust, which pours down the board
      ash({ x, y }) {
        clap(x, y, 20); later(300, () => clap(x, y + 20, 14));
        for (let i = 0; i < 160; i++) later(rnd(0, 1100), () => dust(x + rnd(-90, 90), y + rnd(-25, 25), 1, { vy: rnd(0, 1.2), g: 0.06, decay: rnd(0.006, 0.012), s: rnd(0.8, 2.6) }));
        drain(1800);
      },
      // a big sad face is drawn round the number, and then the whole board is wiped
      fallen({ x, y }) {
        const W = innerWidth, R = Math.min(150, W * 0.42), fy = y - 6;
        quake(2);
        drawn([G.jit(G.arc(x, fy, R, -1.4, -1.4 + TAU * 1.04, 64), 2), G.jit(G.arc(x, fy + R * 0.95, R * 0.4, Math.PI * 1.2, Math.PI * 1.8, 20), 1.4), G.jit(seg(x - R * 0.32, fy - R * 0.55, x - R * 0.3, fy - R * 0.3, 4), 0.6), G.jit(seg(x + R * 0.32, fy - R * 0.55, x + R * 0.3, fy - R * 0.3, 4), 0.6)],
          { dur: 2.4, inn: 0.2, out: 0.18, stagger: 0.08, pen: chalk([YEL, PNK, WH, WH], 5) });
        duster(Array.from({ length: 61 }, (_, i) => { const k = i / 60; return [-60 + (W + 120) * (k < 0.5 ? k * 2 : 2 - k * 2), fy - R * 0.6 + R * 1.4 * k + Math.sin(k * TAU * 2) * 20]; }), 1.6, 1.1);
        later(2200, () => clap(x, y, 16));
        drain(2400);
      },
    };
  }

  /* ================= BLUEPRINT: drafted with ruler and compass, dimensioned ================= */
  {
    const WH = 'rgba(242,246,255,.95)', CY = '#bfe0ff', YEL = '#ffd38a', ORG = '#ff9d6c', GRN = '#9be7c0', VIO = '#e0c8ff';
    const line = (col = WH, w = 1.4, dash) => pen(col, w, { dash, cap: 'butt' });
    const label = (x, y, text, col = CY, dur = 1.2, delay = 0, align = 'center') => effect(dur, (c, k) => {
      c.globalAlpha = env(k, 0.15, 0.7); c.fillStyle = col; c.font = '500 11px "IBM Plex Mono", monospace'; c.textAlign = align; c.textBaseline = 'middle'; c.fillText(text, x, y);
    }, delay);
    const cross = (x, y, r, col = WH, dur = 1.1, delay = 0) => drawn([[[x - r, y], [x + r, y]], [[x, y - r], [x, y + r]]], { dur, inn: 0.2, delay, pen: line(col, 1, [5, 3]) });
    const compass = (x, y, r, col, dur = 1.2, delay = 0) => {
      const a0 = rnd(0, TAU);
      drawn([G.arc(x, y, r, a0, a0 + TAU, 64)], { dur, inn: 0.3, out: 0.3, delay, pen: line(col, 1.6) });
      drawn([[[x, y], [x + Math.cos(a0) * r, y + Math.sin(a0) * r]]], { dur: dur * 0.6, inn: 0.2, delay, pen: line(col, 1, [3, 3]) });
    };
    const arrow = (c, x0, y0, x1, y1, col) => { const a = Math.atan2(y1 - y0, x1 - x0); c.strokeStyle = col; c.fillStyle = col; c.lineWidth = 1.2; c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke(); trace(c, [[x1, y1], [x1 - Math.cos(a - 0.35) * 9, y1 - Math.sin(a - 0.35) * 9], [x1 - Math.cos(a + 0.35) * 9, y1 - Math.sin(a + 0.35) * 9]], true); c.fill(); };
    S.blueprint = {
      comet({ y, p }) {
        const W = innerWidth;
        for (let n = 0; n < p; n++) later(n * 300, () => {
          const y0 = y - 120 - n * 40, path = mk(G.arc(W / 2, y0 + 300, W * 0.8, Math.PI * 1.1, Math.PI * 1.9, 60));
          drawn([path.pts], { dur: 1.3, inn: 0.5, out: 0.3, pen: line(CY, 1, [6, 4]) });
          effect(1.3, (c, k) => {
            const f = eo(k / 0.75), [hx, hy, a] = at(path, f), al = k > 0.8 ? (1 - k) / 0.2 : 1;
            c.globalAlpha = al; c.strokeStyle = WH; c.lineWidth = 1.6; c.beginPath(); c.arc(hx, hy, 8, 0, TAU); c.stroke();
            c.lineWidth = 1; c.beginPath(); c.moveTo(hx - 13, hy); c.lineTo(hx + 13, hy); c.moveTo(hx, hy - 13); c.lineTo(hx, hy + 13); c.stroke();
            arrow(c, hx + Math.cos(a) * 14, hy + Math.sin(a) * 14, hx + Math.cos(a) * 48, hy + Math.sin(a) * 48, YEL);
          });
          label(W / 2, y0 - 28, 'TRAJ. A', CY, 1.3, 0.3);
        });
      },
      fireworks({ x, y, p }) {
        const cols = [WH, YEL, GRN, ORG, VIO];
        spots(3 + p, x, y).forEach(([bx, by], i) => {
          const d = i * 0.22, r = rnd(30, 44), col = cols[i % 5];
          cross(bx, by, r + 14, CY, 1.2, d); compass(bx, by, r, col, 1.2, d + 0.05); compass(bx, by, r * 0.55, col, 1.1, d + 0.12);
          const sp = []; for (let j = 0; j < 12; j++) { const a = (j / 12) * TAU; sp.push([[bx + Math.cos(a) * r * 0.55, by + Math.sin(a) * r * 0.55], [bx + Math.cos(a) * r, by + Math.sin(a) * r]]); }
          drawn(sp, { dur: 1, inn: 0.3, delay: d + 0.2, pen: line(col, 1) });
          label(bx + r + 6, by - r - 6, `R${Math.round(r)}`, CY, 1.1, d + 0.25, 'left');
          later(d * 1000 + 100, () => sfx('pop'));
        });
      },
      lightning({ x, y, p }) {
        for (let i = 0; i < 1 + p; i++) {
          const tx = x + (i ? rnd(-90, 90) : 0), ty = y - 40, d = i * 0.14, B = G.zig(innerWidth * rnd(0.2, 0.8), -10, tx, ty, 3, 0.55);
          drawn([B], { dur: 1.2, inn: 0.14, out: 0.35, delay: d, pen: line(i ? CY : YEL, 2.2) });
          effect(1.1, (c, k) => {   // a dot at every vertex, and an angle marked at two of them
            c.globalAlpha = env(k, 0.2, 0.65); c.fillStyle = WH; c.strokeStyle = CY; c.lineWidth = 1;
            B.forEach(([px, py], j) => { if (j && j < B.length - 1) { c.beginPath(); c.arc(px, py, 2.4, 0, TAU); c.fill(); } });
            [2, 5].forEach((j) => { const [px, py] = B[j] || B[1]; c.beginPath(); c.arc(px, py, 14, -0.6, 0.6); c.stroke(); });
          }, d + 0.1);
          label(tx + 22, ty + 18, `${Math.round(rnd(28, 62))}°`, CY, 1, d + 0.2, 'left');
          later(d * 1000 + 60, () => { sfx('zap', p); if (!i) quake(1); });
        }
      },
      supernova({ x, y, p }) {
        const W = innerWidth, H = innerHeight, lines = [];
        for (let i = 0; i < 14; i++) { const a = (i / 14) * TAU + 0.1, R = Math.hypot(W, H); lines.push([[x + Math.cos(a) * R, y + Math.sin(a) * R], [x, y]]); }
        drawn(lines, { dur: 0.9, inn: 0.65, out: 0.3, pen: line(CY, 1, [6, 4]) });
        later(620, () => {
          sfx('pop'); quake(1);
          for (let j = 0; j < 5 + p; j++) effect(1.4, (c, k) => { const r = 20 + eo(k) * (60 + j * 44); c.globalAlpha = 1 - k; c.strokeStyle = j % 2 ? YEL : WH; c.lineWidth = 1.4; if (j % 2) c.setLineDash([6, 4]); c.beginPath(); c.arc(x, y, r, 0, TAU); c.stroke(); }, j * 0.06);
          const rays = []; for (let i = 0; i < 24; i++) { const a = (i / 24) * TAU; rays.push([[x + Math.cos(a) * 60, y + Math.sin(a) * 60], [x + Math.cos(a) * 230, y + Math.sin(a) * 230]]); }
          drawn(rays, { dur: 1.2, inn: 0.25, out: 0.5, pen: line(WH, 1) });
          label(x + 140, y - 150, `Ø${Math.round(rnd(380, 460))}`, YEL, 1.3, 0.2);
        });
      },
      galaxy({ x, y, p }) {
        const orbits = [[70, 0.25], [115, -0.35], [160, 0.12], [200, -0.18]].slice(0, 2 + p);
        orbits.forEach(([r, tilt], i) => drawn([G.arc(x, y, r, 0, TAU, 80, r * 0.4, tilt)], { dur: 2.1, inn: 0.3, out: 0.25, delay: i * 0.1, pen: line(i % 2 ? CY : WH, 1.2, i % 2 ? [6, 4] : null) }));
        cross(x, y, 220, CY, 2.1);
        effect(2.1, (c, k, t) => {
          const a = env(k, 0.25, 0.75);
          orbits.forEach(([r, tilt], i) => { const an = t * (2 - i * 0.35) + i * 1.9, [px, py] = G.arc(x, y, r, an, an, 1, r * 0.4, tilt)[0];
            c.globalAlpha = a; c.fillStyle = [YEL, GRN, ORG, VIO][i]; c.beginPath(); c.arc(px, py, 5, 0, TAU); c.fill(); c.strokeStyle = WH; c.lineWidth = 1; c.beginPath(); c.arc(px, py, 9, 0, TAU); c.stroke(); });
        });
      },
      aurora({ y, p }) {
        const W = innerWidth, y0 = y - 190, cols = [GRN, CY, VIO, YEL].slice(0, 2 + p);
        drawn([[[12, y0 + 50], [W - 12, y0 + 50]], [[16, y0 - 50], [16, y0 + 70]]], { dur: 2.5, inn: 0.2, out: 0.2, pen: line(WH, 1.2) });
        effect(2.5, (c, k) => { c.globalAlpha = env(k, 0.2, 0.8); c.strokeStyle = WH; c.lineWidth = 1; c.beginPath(); for (let xx = 40; xx < W; xx += 30) { c.moveTo(xx, y0 + 46); c.lineTo(xx, y0 + 54); } c.stroke(); });
        effect(2.5, (c, k, t) => {
          const f = eo(k / 0.5), a = k > 0.78 ? (1 - k) / 0.22 : 1;
          cols.forEach((col, i) => { c.globalAlpha = a; c.strokeStyle = col; c.lineWidth = 1.6; trace(c, G.wave(16, 16 + (W - 28) * f, y0, 38 - i * 6, 200 + i * 40, t * 1.5 + i * 1.3, 90)); c.stroke(); });
        }, 0.15);
        label(W - 18, y0 - 56, 'f(t) = A·sin(ωt)', CY, 2.4, 0.3, 'right');
      },
      inferno({ p }) {
        const W = innerWidth, H = innerHeight, n = 5 + p, fl = Array.from({ length: n }, (_, i) => ({ x: W * ((i + 0.5) / n), w: W / n * 1.3, h: rnd(130, 220), ph: rnd(0, 6) }));
        effect(2.3, (c, k, t) => {
          const grow = eo(k / 0.35) * (k > 0.72 ? 1 - (k - 0.72) / 0.28 : 1);
          fl.forEach((f) => {
            const h = f.h * grow * (1 + 0.05 * Math.sin(t * 7 + f.ph)); if (h < 6) return;
            const pts = G.flame(f.x, H + 4, f.w, h, Math.sin(t * 3 + f.ph) * 12, 2.2, 18);   // straight-edged: a drafted outline
            c.strokeStyle = ORG; c.lineWidth = 1.6; trace(c, pts, true); c.stroke();
            c.save(); trace(c, pts, true); c.clip(); c.strokeStyle = 'rgba(255,157,108,.6)'; c.lineWidth = 1; c.beginPath();   // section hatching at 45°
            for (let h2 = -300; h2 < 300; h2 += 8) { c.moveTo(f.x + h2 - 150, H + 4); c.lineTo(f.x + h2 + 150, H - 296); } c.stroke(); c.restore();
          });
          const top = H + 4 - Math.max(...fl.map((f) => f.h)) * grow;
          c.globalAlpha = env(k, 0.3, 0.7); arrow(c, 14, H - 10, 14, top, CY); label(22, (top + H) / 2, 'H', CY, 0.05, 0, 'left');
        });
        quake(1);
      },
      storm({ x, y, p }) {
        const W = innerWidth, H = innerHeight;
        effect(2.3, (c, k, t) => {   // a field of wind vectors, swinging
          c.globalAlpha = env(k, 0.15, 0.75) * 0.7;
          for (let gx = 30; gx < W; gx += 60) for (let gy = 100; gy < H - 100; gy += 70) { const a = 0.9 + Math.sin(gx * 0.02 + gy * 0.015 + t * 2) * 0.5; arrow(c, gx, gy, gx + Math.cos(a) * 22, gy + Math.sin(a) * 22, CY); }
        });
        for (let i = 0; i < 2 + p * 2; i++) later(300 + i * rnd(260, 360), () => { const sx = x + rnd(-120, 120);
          drawn([G.zig(sx, -10, sx + rnd(-50, 50), y + rnd(0, 150), 3, 0.55)], { dur: 0.7, inn: 0.12, out: 0.4, pen: line(i % 2 ? YEL : WH, 2.2) }); sfx('zap', p + 1); if (i % 2 === 0) quake(1); });
        for (let i = 0; i < 50 * p; i++) later(rnd(0, 2000), () => P({ x: rnd(-W * 0.2, W), y: -10, vx: 2.4, vy: rnd(11, 14), g: 0, drag: 1, s: 1, c: 'rgba(191,224,255,.6)', trail: 2.2, decay: 0.02 }));
      },
      meteors({ p }) {
        const W = innerWidth, H = innerHeight, gy = H * 0.86;
        drawn([[[0, gy], [W, gy]]], { dur: 2.4, inn: 0.15, out: 0.2, pen: line(WH, 1.4) });
        effect(2.4, (c, k) => { c.globalAlpha = env(k, 0.15, 0.8) * 0.7; c.strokeStyle = WH; c.lineWidth = 1; c.beginPath(); for (let xx = 0; xx < W; xx += 12) { c.moveTo(xx, gy); c.lineTo(xx - 8, gy + 8); } c.stroke(); });
        for (let i = 0; i < 7 + p * 3; i++) later(i * 190, () => {
          const x1 = rnd(W * 0.08, W * 0.92), x0 = x1 + 300, y0 = gy - 300;
          drawn([[[x0, y0], [x1, gy]]], { dur: 1, inn: 0.3, out: 0.4, pen: line(CY, 1, [5, 4]) });
          effect(0.32, (c, k) => { const f = eo(k), mx = x0 + (x1 - x0) * f, my = y0 + (gy - y0) * f; c.fillStyle = YEL; c.beginPath(); c.arc(mx, my, 5, 0, TAU); c.fill(); });
          later(320, () => { drawn([G.arc(x1, gy, 18, Math.PI, TAU, 20)], { dur: 0.9, inn: 0.2, pen: line(ORG, 1.6) }); label(x1, gy + 22, '45°', CY, 0.9); if (Math.random() < 0.35) sfx('thud'); });
        });
      },
      legend({ x, y, p }) {
        quake(2);
        // a compass rose round the number
        effect(3.2, (c, k, t) => {
          const a = env(k, 0.12, 0.82), rot = t * 0.15, draw = eo(k / 0.25);
          c.globalAlpha = a; c.strokeStyle = WH; c.lineWidth = 1.4;
          c.beginPath(); c.arc(x, y, 128, rot, rot + TAU * draw); c.stroke();
          c.beginPath(); c.arc(x, y, 140, -rot, -rot + TAU * draw); c.stroke();
          c.lineWidth = 1; c.beginPath(); for (let i = 0; i < 72 * draw; i++) { const an = rot + (i / 72) * TAU, l = i % 9 ? 6 : 14; c.moveTo(x + Math.cos(an) * 128, y + Math.sin(an) * 128); c.lineTo(x + Math.cos(an) * (128 - l), y + Math.sin(an) * (128 - l)); } c.stroke();
          c.strokeStyle = YEL; c.lineWidth = 1.4; trace(c, G.star(x, y, 200 * draw, 26, 8, rot - Math.PI / 2), true); c.setLineDash([6, 4]); c.stroke(); c.setLineDash([]);
        });
        // and the drawing's title block, stamped APPROVED
        const W = innerWidth, H = innerHeight, bw = 170, bh = 58, bx = W - bw - 14, by = H - bh - 46;
        drawn([[[bx, by], [bx + bw, by], [bx + bw, by + bh], [bx, by + bh], [bx, by]], [[bx, by + 22], [bx + bw, by + 22]], [[bx + 70, by + 22], [bx + 70, by + bh]]], { dur: 3, inn: 0.15, out: 0.18, delay: 0.3, pen: line(WH, 1.2) });
        label(bx + 8, by + 11, 'FLOW CARDS · SHEET 50', CY, 2.9, 0.5, 'left'); label(bx + 8, by + 40, 'SCALE 1:1', CY, 2.9, 0.55, 'left');
        pop(bx + 120, by + 40, 2.5, (c, a) => { c.globalAlpha = a; c.rotate(-0.18); c.strokeStyle = ORG; c.lineWidth = 2; c.strokeRect(-44, -12, 88, 24); c.fillStyle = ORG; c.font = '700 12px "IBM Plex Mono", monospace'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('APPROVED', 0, 1); }, { delay: 0.9, from: 2, ease: eo, inn: 0.06 });
        later(500, () => this.blueprint.fireworks({ x, y, p: 2 + p }));
      },
    };
    // ---- streaks lost on Blueprint: a fault marked on the drawing, an exploded view, a collapse, a revision, a rejection ----
    const balloon = (c, x, y, t, col = YEL) => { c.strokeStyle = col; c.lineWidth = 1; c.beginPath(); c.arc(x, y, 8, 0, TAU); c.stroke(); c.fillStyle = col; c.font = '500 10px "IBM Plex Mono", monospace'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(t, x, y + 0.5); };
    const exploded = (x, y, n = 7, spread = 1) => {
      const parts = Array.from({ length: n }, (_, i) => { const a = (i / n) * TAU + rnd(-0.2, 0.2), s = rnd(14, 24); return { a, d: rnd(90, 150) * spread, pts: [[-s, -s * 0.5], [s * 0.9, -s * 0.8], [s * rnd(0.1, 0.7), s]], r: rnd(-0.6, 0.6) }; });
      effect(2, (c, k) => {
        const f = eo(Math.min(1, k / 0.5)); c.globalAlpha = k > 0.75 ? (1 - k) / 0.25 : Math.min(1, k * 6);
        parts.forEach((p, i) => {
          const px = x + Math.cos(p.a) * p.d * f, py = y + Math.sin(p.a) * p.d * f * 0.85;
          c.setLineDash([3, 3]); c.strokeStyle = CY; c.lineWidth = 1; c.beginPath(); c.moveTo(x + Math.cos(p.a) * 30, y + Math.sin(p.a) * 22); c.lineTo(px, py); c.stroke(); c.setLineDash([]);
          c.save(); c.translate(px, py); c.rotate(p.r * f); c.strokeStyle = WH; c.lineWidth = 1.4; c.lineJoin = 'miter'; trace(c, p.pts, true); c.stroke(); c.restore();
          if (f > 0.6) balloon(c, px + Math.cos(p.a) * 32, py + Math.sin(p.a) * 28, String.fromCharCode(65 + i));
        });
      });
    };
    L.blueprint = {
      // a fracture is drafted through the number and marked with a leader and a note
      crack({ x, y }) {
        const Z = G.zig(x - 130, y + 4, x + 130, y - 6, 4, 0.35), [px, py] = Z[Math.floor(Z.length * 0.35)];
        drawn([Z], { dur: 1.7, inn: 0.25, out: 0.3, pen: line(ORG, 1.8) });
        drawn([[[px, py], [px + 20, py - 56], [px + 92, py - 56]]], { dur: 1.4, inn: 0.25, delay: 0.3, pen: line(CY, 1) });
        label(px + 56, py - 66, 'FRACTURE', ORG, 1.4, 0.4);
      },
      // an exploded view: the pieces drawn apart along dashed leaders, each with its callout
      glass({ x, y }) { exploded(x, y); drain(900); },
      // a frame drafted round the number buckles under the load and comes down
      implode({ x, y }) {
        const w = Math.min(150, innerWidth * 0.4), h = 72;
        effect(2, (c, k) => {
          const b = eo(Math.max(0, (k - 0.3) / 0.4)), top = y - h + b * h * 1.6, bot = y + h, a = (k > 0.8 ? (1 - k) / 0.2 : 1) * Math.min(1, k / 0.12);
          c.globalAlpha = a; c.strokeStyle = WH; c.lineWidth = 1.5; c.lineCap = 'butt';
          c.beginPath(); c.moveTo(x - w - 10, top); c.lineTo(x + w + 10, top); c.moveTo(x - w - 20, bot); c.lineTo(x + w + 20, bot); c.stroke();
          for (const [u, dir] of [[-1, -1], [-0.6, 1], [0.6, -1], [1, 1]]) { c.beginPath(); for (let j = 0; j <= 12; j++) { const v = j / 12, yy = top + (bot - top) * v, xx = x + u * w + Math.sin(v * Math.PI) * b * 34 * dir; j ? c.lineTo(xx, yy) : c.moveTo(xx, yy); } c.stroke(); }
          c.setLineDash([2, 4]); c.strokeStyle = CY; c.lineWidth = 1; c.beginPath(); for (let gx = x - w - 20; gx < x + w + 20; gx += 8) { c.moveTo(gx, bot); c.lineTo(gx - 6, bot + 8); } c.stroke(); c.setLineDash([]);   // the ground
          for (let i = 0; i < 4; i++) { const ax = x - w * 0.75 + i * w * 0.5; arrow(c, ax, top - 44, ax, top - 6, ORG); }
          c.fillStyle = ORG; c.font = '500 11px "IBM Plex Mono", monospace'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('LOAD > LIMIT', x, top - 56);
        });
        later(1350, () => { quake(2); for (let i = 0; i < 30; i++) P({ x: x + rnd(-w, w), y: y + h, vx: rnd(-2, 2), vy: rnd(-3, -0.5), g: 0.15, c: pick([CY, WH]), s: rnd(1, 2), decay: 0.03, glow: false }); });
        drain(1400);
      },
      // a revision cloud is drawn round it, marked and hatched out
      ash({ x, y }) {
        const rx = Math.min(150, innerWidth * 0.4), ry = 70, cloud = [];
        for (let i = 0; i <= 160; i++) { const th = (i / 160) * TAU, b = 1 + 0.07 * Math.abs(Math.sin(th * 11)); cloud.push([x + Math.cos(th) * rx * b, y + 6 + Math.sin(th) * ry * b]); }
        drawn([cloud], { dur: 2.3, inn: 0.3, out: 0.25, pen: line(ORG, 1.6) });
        effect(1.8, (c, k) => {
          const f = eo(k / 0.5); c.globalAlpha = (k > 0.7 ? (1 - k) / 0.3 : 1) * 0.7; trace(c, cloud, true); c.clip(); c.strokeStyle = CY; c.lineWidth = 1; c.beginPath();
          for (let h = -rx * 2; h < -rx * 2 + rx * 4 * f; h += 9) { c.moveTo(x + h, y - ry - 10); c.lineTo(x + h + ry * 2 + 20, y + ry + 30); } c.stroke();
        }, 0.6);
        effect(2, (c, k) => { const tx = x + rx * 0.82, ty = y - ry + 2; c.globalAlpha = env(k, 0.1, 0.75); c.strokeStyle = ORG; c.lineWidth = 1.4; trace(c, [[tx, ty - 12], [tx + 12, ty + 9], [tx - 12, ty + 9]], true); c.stroke();
          c.fillStyle = ORG; c.font = '600 10px "IBM Plex Mono", monospace'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('1', tx, ty + 3); }, 0.3);
        label(x - rx * 0.15, y - ry - 14, 'REV 1: DELETED', ORG, 2, 0.5);
        drain(1800);
      },
      // stamped REJECTED, while the drawing comes apart into an exploded view
      fallen({ x, y }) {
        quake(2); exploded(x, y, 9, 1.25);
        pop(x, y - 112, 2.6, (c, a) => {
          c.globalAlpha = a * 0.92; c.rotate(-0.14); c.strokeStyle = ORG; c.fillStyle = ORG; c.lineWidth = 3; c.strokeRect(-104, -26, 208, 52); c.lineWidth = 1; c.strokeRect(-98, -20, 196, 40);
          c.font = '700 26px "Archivo", sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('REJECTED', 0, 1);
        }, { delay: 0.35, inn: 0.08, from: 1.8, ease: eo, out: 0.2 });
        later(380, () => sfx('thud'));
        drain(2400);
      },
    };
  }

  /* ================= RISO: two inks, slightly out of register, in dots and flat shapes ================= */
  {
    const PNK = '#ff48b0', BLU = '#0078bf', YEL = '#ffe800';
    const ink = (c) => { c.globalCompositeOperation = 'multiply'; };
    // anything printed twice, once in each ink, the second pass a little off
    const two = (c, draw, off = [3, 2], cols = [PNK, BLU], alpha = 0.85) => { ink(c); cols.forEach((col, i) => { c.save(); if (i) c.translate(off[0], off[1]); c.globalAlpha *= alpha; draw(c, col, i); c.restore(); }); };
    const dotsP = (x, y, n, sp = [2, 7], o = {}) => { for (let i = 0; i < n; i++) { const a = rnd(0, TAU), v = rnd(sp[0], sp[1]), s = rnd(2, 4.5), base = { vx: Math.cos(a) * v, vy: Math.sin(a) * v - 1, s, g: 0.1, drag: 0.93, decay: rnd(0.016, 0.026), blend: 'multiply', ...o };
      P({ ...base, x: x + 3, y: y + 2, c: PNK, alpha: 0.8 }); P({ ...base, x, y, c: BLU, alpha: 0.8 }); } };
    // a halftone disc: dots shrinking towards the edge
    const halftone = (c, x, y, r, col, grid = 8) => { c.fillStyle = col; for (let gx = -r; gx <= r; gx += grid) for (let gy = -r; gy <= r; gy += grid) { const d = Math.hypot(gx, gy) / r; if (d > 1) continue; c.beginPath(); c.arc(x + gx, y + gy, (grid / 2) * (1 - d * 0.85), 0, TAU); c.fill(); } };
    S.riso = {
      comet({ y, p }) {
        const W = innerWidth;
        for (let n = 0; n < p; n++) later(n * 280, () => {
          const y0 = y - rnd(130, 170), y1 = y0 + rnd(60, 110), hist = [];
          effect(1.15, (c, k) => {
            const f = eo(k / 0.8), hx = -60 + (W + 160) * f, hy = y0 + (y1 - y0) * f; hist.push([hx, hy]); if (hist.length > 22) hist.shift();
            c.globalAlpha = k > 0.8 ? (1 - k) / 0.2 : 1;
            two(c, (c2, col) => { hist.forEach(([px, py], i) => { c2.fillStyle = col; c2.beginPath(); c2.arc(px, py, (i / hist.length) * 11, 0, TAU); c2.fill(); }); c2.beginPath(); c2.arc(hx, hy, 20, 0, TAU); c2.fill(); }, [5, 4]);
          });
        });
      },
      fireworks({ x, y, p }) {
        spots(3 + p, x, y).forEach(([bx, by], i) => {
          const d = i * 0.22, r = rnd(44, 62), cols = i % 2 ? [BLU, PNK] : [PNK, BLU];
          effect(1.15, (c, k) => {
            const R = r * eo(k / 0.3) * (k > 0.7 ? 1 + (k - 0.7) * 0.5 : 1); c.globalAlpha = k > 0.65 ? (1 - k) / 0.35 : 1;
            two(c, (c2, col, j) => { for (let ringN = 1; ringN <= 4; ringN++) { const rr = (R * ringN) / 4, m = 6 + ringN * 5; c2.fillStyle = col; for (let q = 0; q < m; q++) { const a = (q / m) * TAU + ringN * 0.3 + j * 0.2; c2.beginPath(); c2.arc(bx + Math.cos(a) * rr, by + Math.sin(a) * rr, 5.5 - ringN, 0, TAU); c2.fill(); } } }, [4, 3], cols);
          }, d);
          later(d * 1000, () => sfx('pop'));
        });
      },
      lightning({ x, y, p }) {
        for (let i = 0; i < 1 + p; i++) {
          const bx = x + (i ? (i % 2 ? -1 : 1) * rnd(95, 130) : 16), by = y - (i ? 32 : 62), s = i ? 50 : 76, rot = i ? rnd(-0.3, 0.3) : 0.14, d = i * 0.14, B = G.bolt(bx, by, s, rot);
          effect(1.5, (c, k, t) => {
            const a = k < 0.06 ? k / 0.06 : k > 0.7 ? (1 - k) / 0.3 : 1, off = [4 + Math.sin(t * 9) * 3, 3 + Math.cos(t * 7) * 2];
            c.globalAlpha = a; two(c, (c2, col) => { c2.fillStyle = col; trace(c2, B, true); c2.fill(); }, off, [YEL, PNK], 0.95);
            c.globalAlpha = a; two(c, (c2, col) => { c2.strokeStyle = col; c2.lineWidth = 3; trace(c2, B, true); c2.stroke(); }, [-3, -2], [BLU], 0.9);
          }, d);
          later(d * 1000 + 60, () => { sfx('zap', p); dotsP(bx, by + s, 14); if (!i) quake(1); });
        }
      },
      supernova({ x, y, p }) {
        for (let i = 0; i < 70; i++) { const a = rnd(0, TAU), r = rnd(170, 340); P({ x: x + Math.cos(a) * r, y: y + Math.sin(a) * r, home: [x, y, 0.012], g: 0, drag: 0.9, c: i % 2 ? PNK : BLU, s: rnd(2.5, 4), decay: 0.025, blend: 'multiply' }); }
        later(600, () => {
          sfx('pop'); quake(2);
          for (let j = 0; j < 4 + p; j++) effect(1.4, (c, k) => {
            const r = 16 + eo(k) * (70 + j * 52); c.globalAlpha = (1 - k) * 0.9; ink(c); c.lineWidth = 18; c.strokeStyle = [PNK, BLU, YEL][j % 3]; c.beginPath(); c.arc(x + (j % 2) * 4, y + (j % 2) * 3, r, 0, TAU); c.stroke();
          }, j * 0.08);
          dotsP(x, y, 50 + p * 20, [2, 9]);
        });
      },
      galaxy({ x, y, p }) {
        const arms = 3 + p, R = Math.min(innerWidth, innerHeight) * 0.44;
        effect(2.1, (c, k, t) => {
          const spin = t * 1.2, fl = k > 0.68 ? eo((k - 0.68) / 0.32) * 1.4 : 0, grow = eo(k / 0.3); c.globalAlpha = k > 0.85 ? (1 - k) / 0.15 : 1;
          two(c, (c2, col, j) => { c2.fillStyle = col; for (let arm = 0; arm < arms; arm++) for (let i = 0; i < 24; i++) { const d = i / 23; if (d > grow) continue;
            const r = (14 + d * R) * (1 + fl), ang = (arm / arms) * TAU + d * 3.3 + spin * (1.2 - d * 0.5) + j * 0.06; c2.beginPath(); c2.arc(x + Math.cos(ang) * r, y + Math.sin(ang) * r * 0.62, (1 - d) * 6 + 1.6, 0, TAU); c2.fill(); } }, [4, 3]);
        });
      },
      aurora({ y, p }) {
        const W = innerWidth, bands = [[PNK, 0], [BLU, 1.7], [YEL, 3.1], [PNK, 4.4]].slice(0, 2 + p);
        effect(2.5, (c, k, t) => {
          const a = env(k, 0.2, 0.72); ink(c);
          bands.forEach(([col, ph], b) => {
            const top = y - 260 + b * 38, pts = G.wave(-20, W + 20, top, 24, 240 + b * 30, t * 1.4 + ph, 50), band = pts.concat(pts.slice().reverse().map(([px, py]) => [px, py + 70]));
            const g = c.createLinearGradient(0, top - 30, 0, top + 100); g.addColorStop(0, col); g.addColorStop(1, 'rgba(255,255,255,0)');
            c.globalAlpha = a * 0.6; c.fillStyle = g; trace(c, band, true); c.fill();
          });
        });
      },
      inferno({ p }) {
        // yellow under pink: where the inks overlap they print a hot orange-red
        const W = innerWidth, H = innerHeight, n = 6 + p, fl = Array.from({ length: n }, (_, i) => ({ x: W * ((i + 0.5) / n), w: W / n * 1.5, h: rnd(150, 260), ph: rnd(0, 6) }));
        effect(2.3, (c, k, t) => {
          const grow = eo(k / 0.3) * (k > 0.7 ? 1 - (k - 0.7) / 0.3 : 1); ink(c); c.globalAlpha = 0.9;
          for (const f of fl) { const h = f.h * grow * (1 + 0.08 * Math.sin(t * 9 + f.ph)), lean = Math.sin(t * 4 + f.ph) * 12; if (h < 4) continue;
            c.fillStyle = YEL; trace(c, G.flame(f.x, H + 8, f.w, h, lean), true); c.fill();
            c.fillStyle = PNK; trace(c, G.flame(f.x + 5, H + 8, f.w * 0.72, h * 0.75, lean * 0.8, 2), true); c.fill(); }
        });
        for (let i = 0; i < 30 * p; i++) later(rnd(0, 1600), () => P({ x: rnd(0, W), y: H - rnd(0, 80), vx: rnd(-0.5, 0.5), vy: -rnd(2, 4), g: -0.02, drag: 0.98, c: pick([PNK, BLU]), s: rnd(2, 3.5), decay: 0.014, blend: 'multiply', wob: rnd(0, 6) }));
      },
      storm({ x, y, p }) {
        const W = innerWidth;
        effect(2.3, (c, k) => { c.globalAlpha = env(k, 0.15, 0.8) * 0.9; two(c, (c2, col) => halftone(c2, x, y - 190, 110, col, 9), [5, 4], [BLU, BLU], 0.6); });
        for (let i = 0; i < 2 + p * 2; i++) later(350 + i * rnd(240, 340), () => {
          const bx = x + rnd(-110, 110), B = G.bolt(bx, y - rnd(20, 70), rnd(44, 62), rnd(-0.3, 0.3));
          effect(0.7, (c, k) => { c.globalAlpha = k < 0.1 ? 1 : (1 - k) * 1.1; two(c, (c2, col) => { c2.fillStyle = col; trace(c2, B, true); c2.fill(); }, [5, 3], [PNK, YEL], 0.95); });
          sfx('zap', p + 1); if (i % 2 === 0) quake(1);
        });
        for (let i = 0; i < 70 * p; i++) later(rnd(250, 2100), () => P({ x: x + rnd(-160, 160), y: y - 120, vx: 1, vy: rnd(7, 10), g: 0, drag: 1, c: BLU, s: 2.2, trail: 1.4, decay: 0.022, blend: 'multiply' }));
      },
      meteors({ p }) {
        const W = innerWidth, H = innerHeight;
        for (let i = 0; i < 9 + p * 4; i++) later(i * 150 + rnd(0, 80), () => {
          const floor = H * rnd(0.5, 0.9), sp = rnd(8, 11), x0 = rnd(W * 0.2, W * 1.3);
          for (const [col, dx] of [[PNK, 4], [BLU, 0]]) P({ x: x0 + dx, y: -20 + dx * 0.6, vx: -sp * 0.55, vy: sp, g: 0.04, drag: 1, s: 6, c: col, trail: 3.5, decay: 0.002, blend: 'multiply', alpha: 0.85, step: (q) => { if (q.y < floor) return; if (col === BLU) { dotsP(q.x, q.y, 10, [1.5, 5], { g: 0.25 }); if (Math.random() < 0.35) sfx('thud'); } return false; } });
        });
      },
      legend({ x, y, p }) {
        quake(3);
        effect(3.2, (c, k, t) => {
          const s = k < 0.1 ? back(k / 0.1) : 1, a = k > 0.86 ? (1 - k) / 0.14 : 1, R = 170 * s; c.globalAlpha = a;
          two(c, (c2, col, j) => { c2.fillStyle = col; trace(c2, G.star(x, y, R, R * 0.72, 16, t * 0.25 + j * 0.06), true); c2.fill(); }, [7, 5], [YEL, PNK], 0.75);
          two(c, (c2, col) => halftone(c2, x, y, R * 0.95, col, 12), [0, 0], [BLU], 0.22);
        });
        later(500, () => { const W = innerWidth, H = innerHeight; for (let i = 0; i < 110 * p; i++) { const left = i % 2, a = left ? rnd(-1.35, -0.95) : rnd(-2.2, -1.8), v = rnd(9, 16);
          P({ kind: pick(['dot', 'sq', 'rect']), x: left ? -5 : W + 5, y: H * 0.8, vx: Math.cos(a) * v, vy: Math.sin(a) * v, g: 0.22, drag: 0.985, wob: rnd(0, 6), c: pick([PNK, BLU, YEL]), s: rnd(3, 6), rot: rnd(0, 6), vr: rnd(-0.2, 0.2), decay: rnd(0.006, 0.01), blend: 'multiply' }); } });
        later(700, () => this.riso.fireworks({ x, y, p: 2 + p }));
      },
    };
    // ---- streaks lost on Riso: the two inks slip, scatter, swirl away, run dry and jam ----
    L.riso = {
      // a crack printed in both inks, its passes drifting further out of register
      crack({ x, y }) {
        const C1 = crackShape(0, 0, Math.min(270, innerWidth * 0.78), 11, -0.1);
        effect(1.7, (c, k) => { const off = 2 + eo(k) * 12; c.globalAlpha = k > 0.7 ? (1 - k) / 0.3 : Math.min(1, k * 8); c.translate(x, y); two(c, (c2, col) => { c2.fillStyle = col; trace(c2, C1, true); c2.fill(); }, [off, off * 0.6]); });
        later(60, () => dotsP(x, y, 14));
      },
      // the halftone breaks up: dots of both inks spill out and fall
      glass({ x, y }) {
        effect(0.6, (c, k) => { c.globalAlpha = 1 - k; two(c, (c2, col) => halftone(c2, x, y, 60 + k * 80, col, 10), [4, 3]); });
        dotsP(x, y, 70, [2, 9], { g: 0.3, drag: 0.985, decay: 0.01 });
        quake(1); drain(900);
      },
      // a halftone whirlpool closes in on the number and takes it
      implode({ x, y }) {
        const R = Math.max(innerWidth, innerHeight) * 0.55;
        effect(1.5, (c, k, t) => {
          const r = R * (1 - eo(k)) + 8; c.globalAlpha = Math.min(1, k * 5);
          two(c, (c2, col, j) => { c2.fillStyle = col; for (let ring = 1; ring <= 9; ring++) { const rr = (r * ring) / 9, m = 6 + ring * 4; for (let q = 0; q < m; q++) { const an = (q / m) * TAU + t * (2 + ring * 0.3) + j * 0.3; c2.beginPath(); c2.arc(x + Math.cos(an) * rr, y + Math.sin(an) * rr, 2 + ring * 0.5, 0, TAU); c2.fill(); } } }, [5, 3]);
        });
        later(1400, () => { dotsP(x, y, 40, [3, 9]); quake(2); sfx('thud'); });
        drain(1500);
      },
      // the drum runs dry: streaky, broken bands of thinning ink roll down the page
      ash({ x, y }) {
        const W = innerWidth, H = innerHeight, lines = Array.from({ length: 16 }, (_, i) => ({ dy: i * 6, al: rnd(0.15, 0.6), dash: [rnd(20, 90), rnd(4, 30)], off: rnd(0, 60) }));
        effect(2.3, (c, k) => {
          const yy = -100 + (H + 200) * (k / 0.9), a = env(k, 0.05, 0.75);
          two(c, (c2, col) => { c2.strokeStyle = col; c2.lineWidth = 3.5; for (const l of lines) { c2.globalAlpha = a * l.al; c2.setLineDash(l.dash); c2.lineDashOffset = l.off; c2.beginPath(); c2.moveTo(0, yy + l.dy); c2.lineTo(W, yy + l.dy); c2.stroke(); } }, [0, 5]);
        });
        for (let i = 0; i < 40; i++) later(rnd(0, 1400), () => { const base = { x: x + rnd(-100, 100), y: y + rnd(-30, 30), vx: rnd(-0.3, 0.3), vy: rnd(0, 0.6), g: 0.04, drag: 0.98, s: rnd(1, 2.4), decay: rnd(0.008, 0.014), blend: 'multiply', alpha: 0.7 };
          P({ ...base, c: PNK }); P({ ...base, x: base.x + 3, y: base.y + 2, c: BLU }); });
        drain(1800);
      },
      // the drums slip completely: a huge print in both inks slides apart as the paper jams
      fallen({ x, y }) {
        quake(3);
        effect(2.6, (c, k, t) => {
          const off = eo(k / 0.55) * 70 + Math.sin(t * 30) * 3 * (1 - k); c.globalAlpha = (k > 0.8 ? (1 - k) / 0.2 : Math.min(1, k * 8)) * 0.7;
          two(c, (c2, col, j) => { c2.fillStyle = col; trace(c2, G.star(x, y, Math.min(170, innerWidth * 0.45), 96, 12, t * 0.3 * (j ? -1 : 1)), true); c2.moveTo(x + 78, y); c2.arc(x, y, 78, 0, TAU, true); c2.fill('evenodd'); }, [off, off * 0.45], [PNK, BLU], 0.6);   // a hole in the middle keeps the number readable
        });
        later(300, () => dotsP(x, y, 60, [3, 11], { g: 0.25, decay: 0.012 }));
        later(1000, () => { dotsP(x - 90, y + 60, 25); dotsP(x + 90, y - 60, 25); sfx('thud'); quake(1); });
        drain(2400);
      },
    };
  }

  /* ================= LETTERPRESS: pressed ornaments, fine engraving, a wax seal ================= */
  {
    const RED = '#8c2f39', NAVY = '#2d4f6e', GOLD = '#a8782a', GREEN = '#4f6b3a', INK = '#2e2a2b', HI = 'rgba(255,255,255,.75)';
    // pressed into the paper: a pale edge underneath, the ink on top
    const press = (c, draw, col) => { c.save(); c.translate(0, 1.2); draw(c, HI); c.restore(); draw(c, col); };
    const inkLine = (col, w = 1.4, o = {}) => (c, pts, a, i) => { c.globalAlpha = a; press(c, (c2, cl) => { c2.strokeStyle = cl; c2.lineWidth = w; c2.lineCap = 'round'; c2.lineJoin = 'round'; trace(c2, pts, o.close); c2.stroke(); }, colOf(col, i)); };
    const rosette = (x, y, r, col, delay = 0, n = 12) => pop(x, y, 1.2, (c, a) => {
      c.globalAlpha = a;
      press(c, (c2, cl) => { c2.fillStyle = cl; for (let i = 0; i < n; i++) { const an = (i / n) * TAU; c2.save(); c2.rotate(an); c2.translate(r, 0); trace(c2, [[-6, 0], [0, -3.5], [6, 0], [0, 3.5]], true); c2.fill(); c2.restore(); }
        c2.strokeStyle = cl; c2.lineWidth = 1.2; c2.beginPath(); c2.arc(0, 0, r * 0.62, 0, TAU); c2.stroke(); c2.beginPath(); c2.arc(0, 0, 3, 0, TAU); c2.fill(); }, col);
    }, { delay, inn: 0.12, from: 1.15, ease: eo, out: 0.35 });
    const guilloche = (x, y, R, a, b, m, n, t, sq = 1) => { const pts = []; for (let i = 0; i <= 360; i++) { const th = (i / 360) * TAU, r = R + a * Math.sin(m * th + t) + b * Math.sin(n * th - t * 0.7); pts.push([x + Math.cos(th) * r, y + Math.sin(th) * r * sq]); } return pts; };
    const engrave = (c, pts, col, gap = 4) => { const [mx, my] = center(pts); c.save(); trace(c, pts, true); c.clip(); c.strokeStyle = col; c.lineWidth = 1.1; c.beginPath(); for (let h = -260; h < 260; h += gap) { c.moveTo(mx - 260, my + h); c.lineTo(mx + 260, my + h); } c.stroke(); c.restore(); };
    S.letterpress = {
      comet({ y, p }) {
        const W = innerWidth;
        for (let n = 0; n < p; n++) later(n * 300, () => {
          const y0 = y - 140 + n * 36, path = mk(G.wave(-30, W + 30, y0, 14, W * 1.1, 0.3, 60));
          effect(1.3, (c, k) => {
            const f = eo(k / 0.8), a = k > 0.78 ? (1 - k) / 0.22 : 1, tr = sub(path, f), [hx, hy] = at(path, f);
            c.globalAlpha = a; press(c, (c2, cl) => { c2.strokeStyle = cl; c2.lineWidth = 3; trace(c2, tr); c2.stroke(); c2.lineWidth = 1; c2.save(); c2.translate(0, 6); trace(c2, tr); c2.stroke(); c2.restore(); }, GOLD);
            press(c, (c2, cl) => { c2.fillStyle = cl; trace(c2, G.star(hx, hy, 13, 5, 8, k * 6), true); c2.fill(); }, RED);
          });
        });
      },
      fireworks({ x, y, p }) { const cols = [RED, NAVY, GOLD, GREEN]; spots(3 + p, x, y).forEach(([bx, by], i) => { rosette(bx, by, rnd(28, 40), cols[i % 4], i * 0.22, 10 + (i % 3) * 2); later(i * 220, () => sfx('pop')); }); },
      lightning({ x, y, p }) {
        for (let i = 0; i < 1 + p; i++) {
          const bx = x + (i ? (i % 2 ? -1 : 1) * rnd(95, 130) : 16), by = y - (i ? 32 : 62), s = i ? 48 : 74, rot = i ? rnd(-0.3, 0.3) : 0.14, d = i * 0.15;
          pop(bx, by, 1.5, (c, a) => { c.globalAlpha = a; const B = G.bolt(0, 0, s, rot); press(c, (c2, cl) => { c2.strokeStyle = cl; c2.lineWidth = 2; c2.lineJoin = 'miter'; trace(c2, B, true); c2.stroke(); engrave(c2, B, cl, 3.2); }, i ? NAVY : RED); }, { delay: d, inn: 0.1, from: 1.12, ease: eo });
          later(d * 1000 + 60, () => { sfx('zap', p); if (!i) quake(1); });
        }
      },
      supernova({ x, y, p }) {
        // an engraved sunburst: fine rays, alternately long and short, pressed in gold, then a second ring in red
        [[GOLD, 64, 72 + p * 12, 0], [RED, 50, 36, 0.35]].forEach(([col, r0, n, d], j) => {
          const rays = []; for (let i = 0; i < n; i++) { const a = (i / n) * TAU, l = i % 2 ? 0.6 : 1; rays.push([[x + Math.cos(a) * r0, y + Math.sin(a) * r0], [x + Math.cos(a) * (r0 + (j ? 70 : 190) * l), y + Math.sin(a) * (r0 + (j ? 70 : 190) * l)]]); }
          drawn(rays, { dur: 1.7, inn: 0.3, out: 0.35, delay: 0.3 + d, pen: inkLine(col, j ? 1.6 : 1) });
        });
        drawn([G.arc(x, y, 60, 0, TAU, 60)], { dur: 2, inn: 0.2, out: 0.3, pen: inkLine(RED, 2) });
        later(360, () => { sfx('pop'); quake(1); });
      },
      galaxy({ x, y, p }) {
        // a guilloche rosette, the fine pattern on a banknote, turning as it's drawn
        const sets = [[NAVY, 110, 22, 10, 9, 15], [GOLD, 130, 18, 8, 12, 7], [RED, 80, 14, 8, 7, 11]].slice(0, 1 + p);
        effect(2.1, (c, k, t) => {
          const f = eo(k / 0.45), a = k > 0.78 ? (1 - k) / 0.22 : 1;
          sets.forEach(([col, R, A, B, m, n], i) => { const ln = mk(guilloche(x, y, R, A, B, m, n, t * (i % 2 ? -0.5 : 0.5), 0.8)); c.globalAlpha = a; press(c, (c2, cl) => { c2.strokeStyle = cl; c2.lineWidth = 1; trace(c2, sub(ln, f)); c2.stroke(); }, col); });
        });
      },
      aurora({ y, p }) {
        const W = innerWidth, sets = [[GREEN, 0], [NAVY, 1.6], [GOLD, 3]].slice(0, 1 + p);
        effect(2.5, (c, k, t) => {
          const f = eo(k / 0.5), a = k > 0.75 ? (1 - k) / 0.25 : 1;
          sets.forEach(([col, ph], s) => { for (let i = 0; i < 7; i++) { c.globalAlpha = a * 0.9; c.strokeStyle = col; c.lineWidth = 0.9; trace(c, G.wave(-5, (W + 10) * f, y - 230 + s * 50 + i * 4, 18 + i * 1.5, 220 + i * 6, t * 1.2 + ph + i * 0.18, 70)); c.stroke(); } });
        });
      },
      inferno({ p }) {
        // woodcut flames: solid red, cut through with fine white lines
        const W = innerWidth, H = innerHeight, n = 5 + p, fl = Array.from({ length: n }, (_, i) => ({ x: W * ((i + 0.5) / n), w: W / n * 1.4, h: rnd(140, 240), ph: rnd(0, 6) }));
        effect(2.3, (c, k, t) => {
          const grow = eo(k / 0.35) * (k > 0.72 ? 1 - (k - 0.72) / 0.28 : 1);
          fl.forEach((f) => { const h = f.h * grow * (1 + 0.05 * Math.sin(t * 6 + f.ph)); if (h < 6) return; const pts = G.flame(f.x, H + 6, f.w, h, Math.sin(t * 3 + f.ph) * 10, 1.8);
            c.fillStyle = RED; trace(c, pts, true); c.fill(); c.strokeStyle = INK; c.lineWidth = 1.6; c.stroke(); engrave(c, pts, 'rgba(247,242,232,.85)', 5);
            c.fillStyle = '#b8743a'; trace(c, G.flame(f.x, H + 6, f.w * 0.55, h * 0.55, 0, 2.2), true); c.fill(); c.fillStyle = GOLD; trace(c, G.flame(f.x, H + 6, f.w * 0.28, h * 0.3, 0, 2.4), true); c.fill(); });
        });
        quake(1);
      },
      storm({ x, y, p }) {
        const W = innerWidth, cl = G.cloud(x, y - 175, Math.min(290, W * 0.75));
        pop(0, 0, 2.3, (c, a) => { c.globalAlpha = a; press(c, (c2, cl2) => { c2.strokeStyle = cl2; c2.lineWidth = 2; trace(c2, cl, true); c2.stroke(); engrave(c2, cl, cl2, 5); }, NAVY); }, { inn: 0.08, from: 1, out: 0.2 });
        for (let i = 0; i < 2 + p * 2; i++) later(420 + i * rnd(240, 340), () => { const bx = x + rnd(-100, 100), s = rnd(40, 56);
          pop(bx, y - rnd(30, 80), 0.75, (c, a) => { c.globalAlpha = a; press(c, (c2, cl2) => { c2.fillStyle = cl2; trace(c2, G.bolt(0, 0, s, rnd(-0.2, 0.2)), true); c2.fill(); }, RED); }, { inn: 0.1, from: 1.12, ease: eo, out: 0.3 });
          sfx('zap', p + 1); if (i % 2 === 0) quake(1); });
        for (let i = 0; i < 60 * p; i++) later(rnd(250, 2100), () => P({ x: x + rnd(-140, 140), y: y - 130, vx: 0, vy: rnd(7, 10), g: 0, drag: 1, c: NAVY, s: 1, trail: 2, decay: 0.022 }));
      },
      meteors({ p }) {
        const W = innerWidth, H = innerHeight;
        for (let i = 0; i < 8 + p * 3; i++) later(i * 170, () => {
          const x1 = rnd(W * 0.08, W * 0.92), y1 = H * rnd(0.45, 0.88), x0 = x1 + 240, y0 = y1 - 380, col = pick([GOLD, RED, NAVY]);
          effect(0.5, (c, k) => { const f = eo(k / 0.8), mx = x0 + (x1 - x0) * f, my = y0 + (y1 - y0) * f, tx = x0 + (x1 - x0) * Math.max(0, f - 0.3), ty = y0 + (y1 - y0) * Math.max(0, f - 0.3);
            c.globalAlpha = k > 0.8 ? (1 - k) / 0.2 : 1; press(c, (c2, cl) => { c2.strokeStyle = cl; c2.lineWidth = 1; c2.beginPath(); c2.moveTo(tx, ty); c2.lineTo(mx, my); c2.moveTo(tx + 5, ty); c2.lineTo(mx + 5, my); c2.stroke(); c2.fillStyle = cl; trace(c2, G.star(mx, my, 9, 4, 5), true); c2.fill(); }, col); });
          later(420, () => { rosette(x1, y1, 14, col, 0, 8); if (Math.random() < 0.35) sfx('thud'); });
        });
      },
      legend({ x, y, p }) {
        quake(1);
        // a guilloche ring round the number
        effect(3.2, (c, k, t) => { const ln = mk(guilloche(x, y, 150, 10, 6, 18, 26, t * 0.6, 0.85)); c.globalAlpha = env(k, 0.1, 0.82); press(c, (c2, cl) => { c2.strokeStyle = cl; c2.lineWidth = 1; trace(c2, sub(ln, eo(k / 0.3))); c2.stroke(); }, GOLD); });
        // the wax seal, pressed under the words
        const sx = x, sy = innerHeight * 0.72;
        pop(sx, sy, 3, (c, a, k, t) => {
          c.globalAlpha = a; const blob = G.arc(0, 0, 40, 0, TAU, 40).map(([px, py], i) => { const s = 1 + 0.07 * Math.sin(i * 2.3) + 0.04 * Math.sin(i * 5.1); return [px * s, py * s]; });
          c.save(); c.shadowColor = 'rgba(60,20,20,.45)'; c.shadowBlur = 6; c.shadowOffsetY = 3; c.fillStyle = '#9a2a32'; trace(c, blob, true); c.fill(); c.restore();
          c.strokeStyle = 'rgba(60,10,15,.55)'; c.lineWidth = 2; c.beginPath(); c.arc(0, 0, 28, 0, TAU); c.stroke();
          c.strokeStyle = 'rgba(255,190,190,.35)'; c.lineWidth = 1; c.beginPath(); c.arc(0, 1, 28, 0, TAU); c.stroke();
          c.fillStyle = 'rgba(60,10,15,.55)'; trace(c, G.star(0, 0, 17, 7, 5), true); c.fill(); c.fillStyle = 'rgba(255,190,190,.3)'; trace(c, G.star(0, 1, 17, 7, 5), true); c.fill();
        }, { delay: 0.4, inn: 0.06, from: 1.25, ease: eo, out: 0.15 });
        later(400, () => sfx('thud'));
        later(700, () => this.letterpress.fireworks({ x, y, p: 2 + p }));
        later(1000, () => { const W = innerWidth; for (let i = 0; i < 50 * p; i++) P({ kind: 'rect', x: rnd(0, W), y: rnd(-200, -10), vx: rnd(-0.5, 0.5), vy: rnd(1, 2.5), g: 0.03, drag: 0.99, wob: rnd(0, 6), s: rnd(2.5, 5), rot: rnd(0, 6), vr: rnd(-0.12, 0.12), c: pick(['#c9a24e', '#b8862e', '#e0c27a']), decay: 0.006 }); });
      },
    };
    // ---- streaks lost on Letterpress: the plate cracks, the type spills, a mourning border, a broken seal, an obituary ----
    const mourning = (x, y, dur = 2.1) => {
      const fw = Math.min(150, innerWidth * 0.42), fh = 80;
      effect(dur, (c, k) => {
        const W = innerWidth, H = innerHeight, f = eo(Math.min(1, k / 0.5)), lerp = (a, b) => a + (b - a) * f, L0 = lerp(8, x - fw), R0 = lerp(W - 8, x + fw), T0 = lerp(8, y - fh), B0 = lerp(H - 8, y + fh);
        c.globalAlpha = k > 0.8 ? (1 - k) / 0.2 : Math.min(1, k * 6);
        press(c, (c2, cl) => { c2.strokeStyle = cl; c2.fillStyle = cl; c2.lineWidth = 6; c2.strokeRect(L0, T0, R0 - L0, B0 - T0); c2.lineWidth = 1.2; c2.strokeRect(L0 + 9, T0 + 9, R0 - L0 - 18, B0 - T0 - 18);
          for (const [px, py] of [[L0, T0], [R0, T0], [R0, B0], [L0, B0]]) { trace(c2, [[px, py - 10], [px + 10, py], [px, py + 10], [px - 10, py]], true); c2.fill(); } }, INK);
      });
      later(dur * 240, () => sfx('thud'));
    };
    // a red wax seal that cracks into three and falls
    const sealBreak = (sx, sy, t0 = 0.55, dur = 2.3) => {
      const R = 40, edge = G.arc(0, 0, R, 0, TAU, 28).map(([px, py], i) => { const s = i % 3 ? rnd(0.96, 1.05) : rnd(1.08, 1.17); return [px * s, py * s]; }), cuts = [0, 2.1, 4.2].map((a) => a + rnd(-0.25, 0.25));
      const seal = (c) => {
        c.fillStyle = 'rgba(60,10,15,.25)'; c.save(); c.translate(1, 3); trace(c, edge, true); c.fill(); c.restore();
        c.fillStyle = '#9b2f35'; trace(c, edge, true); c.fill();
        c.strokeStyle = '#6e1f26'; c.lineWidth = 3; c.beginPath(); c.arc(0, 0, R * 0.68, 0, TAU); c.stroke(); c.strokeStyle = 'rgba(255,200,190,.3)'; c.lineWidth = 1; c.beginPath(); c.arc(-0.5, -1, R * 0.68 + 2, 0, TAU); c.stroke();
        c.font = '800 30px "Fraunces", Georgia, serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = 'rgba(255,200,190,.3)'; c.fillText('F', -1, 0); c.fillStyle = '#5e1820'; c.fillText('F', 0, 1.5);
      };
      bodies(cuts.map((a0, i) => { const a1 = i < 2 ? cuts[i + 1] : cuts[0] + TAU, mid = (a0 + a1) / 2; return { x: sx, y: sy, a0, a1, vx: Math.cos(mid) * 1.8, vy: -1 + Math.sin(mid) * 1.5, vr: rnd(-0.08, 0.08), g: 0.32, t0 }; }), dur, (c, b, k, t) => {
        c.save(); c.beginPath(); c.moveTo(0, 0); c.arc(0, 0, R * 1.3, b.a0, b.a1); c.closePath(); c.clip(); seal(c); c.restore();
      }, { inn: 0.06 });
      later(t0 * 1000, () => sfx('thud'));
    };
    L.letterpress = {
      // the plate cracks: a crack pressed into the paper through the number, chips flying off it
      crack({ x, y }) {
        const Z = G.zig(x - 140, y + 2, x + 140, y - 4, 4, 0.3), m = Z[Math.floor(Z.length * 0.6)];
        drawn([Z, G.zig(m[0], m[1], m[0] + rnd(10, 40), m[1] + 46, 3, 0.4)], { dur: 1.7, inn: 0.18, out: 0.3, stagger: 0.1, pen: inkLine(INK, 2.2) });
        later(80, () => { for (let i = 0; i < 12; i++) { const a = rnd(Math.PI, TAU), v = rnd(1, 4); P({ kind: 'sq', x: x + rnd(-40, 40), y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, c: INK, s: rnd(2, 3.5), rot: rnd(0, 6), vr: 0.2, g: 0.3, decay: 0.025, flat: true }); } });
      },
      // the forme gives way and its metal type spills out, letters back to front
      glass({ x, y }) {
        bodies(Array.from({ length: 16 }, () => { const a = rnd(-Math.PI * 0.9, -Math.PI * 0.1), v = rnd(3, 9); return { x: x + rnd(-50, 50), y: y + rnd(-10, 10), vx: Math.cos(a) * v, vy: Math.sin(a) * v, g: 0.4, rot: rnd(0, 6), vr: rnd(-0.2, 0.2), ch: pick('STREAKLOSTFLOW&?'.split('')), w: rnd(16, 22) }; }), 1.9, (c, b) => {
          const w = b.w, h = w * 1.25; c.fillStyle = '#8d8a85'; c.fillRect(-w / 2, -h / 2, w, h); c.fillStyle = '#b5b1aa'; c.fillRect(-w / 2, -h / 2, w, 3); c.fillStyle = '#5d5a56'; c.fillRect(-w / 2, h * 0.25, w, 1.5);
          c.scale(-1, 1); c.fillStyle = '#2e2a2b'; c.font = `800 ${w * 0.8}px "Fraunces", Georgia, serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(b.ch, 0, 1);
        }, { floor: innerHeight - 24, bounce: 0.3, onHit: () => { if (Math.random() < 0.3) sfx('thud'); } });
        drain(900);
      },
      // a black mourning border closes in from the edges of the page to frame it
      implode({ x, y }) { mourning(x, y); later(1100, () => quake(1)); drain(1400); },
      // a wax seal above it cracks into three and falls
      ash({ x, y }) { sealBreak(x, y - 124); drain(1800); },
      // an obituary: framed in black, "In memoriam" over it, a rule beneath, and the seal broken
      fallen({ x, y }) {
        quake(2); mourning(x, y, 2.7); sealBreak(x, y - 128, 1, 2.7);
        effect(2.5, (c, k) => {
          c.globalAlpha = env(k, 0.12, 0.8); c.textAlign = 'center'; c.textBaseline = 'middle';
          press(c, (c2, cl) => { c2.fillStyle = cl; c2.strokeStyle = cl; c2.font = 'italic 600 19px "Fraunces", Georgia, serif'; c2.fillText('In memoriam', x, y - 52);
            c2.lineWidth = 1.2; c2.beginPath(); c2.moveTo(x - 46, y + 62); c2.lineTo(x - 8, y + 62); c2.moveTo(x + 8, y + 62); c2.lineTo(x + 46, y + 62); c2.stroke(); trace(c2, [[x, y + 57], [x + 5, y + 62], [x, y + 67], [x - 5, y + 62]], true); c2.fill(); }, INK);
        }, 0.6);
        drain(2400);
      },
    };
  }

  /* ================= STATUS: a holographic system HUD ================= */
  {
    const CY = '#5ec2ff', TL = '#6cf2c2', GD = '#ffc85e', RD = '#ff5e7e', VI = '#b08cff', WH = '#e3f3ff';
    // a soft glow without canvas shadows (which are far too slow over big shapes on a phone): a wide faint stroke under a thin bright one
    const glowStroke = (c, w = 2) => { const a = c.globalAlpha; c.globalAlpha = a * 0.22; c.lineWidth = w * 4.5; c.stroke(); c.globalAlpha = a * 0.4; c.lineWidth = w * 2.2; c.stroke(); c.globalAlpha = a; c.lineWidth = w; c.stroke(); };
    const dia = (x, y, n, cols, sp = [1, 5], o = {}) => { for (let i = 0; i < n; i++) { const a = rnd(0, TAU), v = rnd(sp[0], sp[1]); P({ kind: 'sq', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, c: pick(cols), s: rnd(3, 6), rot: 0.785, vr: rnd(-0.05, 0.05), g: 0, drag: 0.94, decay: rnd(0.02, 0.035), glow: true, ...o }); } };
    const hex = (x, y, r, rot = 0) => G.arc(x, y, r, rot, rot + TAU, 6);
    const hexRing = (x, y, r, col, dur = 0.8, delay = 0) => effect(dur, (c, k) => { c.globalCompositeOperation = 'lighter'; c.globalAlpha = 1 - k; c.strokeStyle = col; trace(c, hex(x, y, 6 + r * eo(k), Math.PI / 6), true); glowStroke(c, 2); }, delay);
    const slices = (dur = 0.3, col = CY, n = 6, delay = 0) => effect(dur, (c, k) => { c.globalCompositeOperation = 'lighter'; c.fillStyle = col; for (let i = 0; i < n; i++) { c.globalAlpha = (1 - k) * rnd(0.08, 0.25); c.fillRect(0, rnd(0, innerHeight), innerWidth, rnd(2, 12)); } }, delay);
    const sweep = (dur = 0.7, col = CY, delay = 0) => effect(dur, (c, k) => { const yy = innerHeight * eo(k), g = c.createLinearGradient(0, yy - 60, 0, yy); g.addColorStop(0, 'rgba(94,194,255,0)'); g.addColorStop(1, col); c.globalCompositeOperation = 'lighter'; c.globalAlpha = 0.35 * (1 - k * 0.6); c.fillStyle = g; c.fillRect(0, yy - 60, innerWidth, 60); c.globalAlpha = 0.9 * (1 - k); c.fillRect(0, yy - 1, innerWidth, 2); }, delay);
    const bolt = (pts, col, dur = 0.5, delay = 0) => effect(dur, (c, k) => {
      const a = k < 0.12 ? 1 : k < 0.2 ? 0.25 : k < 0.32 ? 0.95 : (1 - k) * 1.2; c.globalCompositeOperation = 'lighter'; c.lineJoin = 'round';
      for (const [w, cl, al] of [[8, col, 0.2], [3, col, 0.6], [1.2, '#ffffff', 1]]) { c.strokeStyle = cl; c.globalAlpha = a * al; c.lineWidth = w; trace(c, pts); c.stroke(); }
    }, delay);
    const brackets = (c, x, y, w, h, l, col) => { c.strokeStyle = col; c.beginPath();
      for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const px = x + sx * w / 2, py = y + sy * h / 2; c.moveTo(px - sx * l, py); c.lineTo(px, py); c.lineTo(px, py - sy * l); } glowStroke(c, 2.5); };
    S.status = {
      comet({ y, p }) {
        const W = innerWidth;
        for (let n = 0; n < p; n++) later(n * 260, () => { const y0 = y - rnd(120, 170), y1 = y0 + rnd(50, 90), fr = 44;
          P({ kind: 'sq', x: -30, y: y0, vx: (W + 60) / fr, vy: (y1 - y0) / fr, s: 9, rot: 0.785, c: WH, g: 0, drag: 1, decay: 1 / (fr + 6), glow: true, trail: 6, step: (q) => { dia(q.x, q.y, 2, [CY, TL, WH], [0.3, 1.5]); } });
        });
        sweep(0.9, CY, 0.1);
      },
      fireworks({ x, y, p }) {
        const PALS = [[CY, WH], [TL, WH], [GD, WH], [VI, CY], [RD, GD]];
        spots(3 + p, x, y).forEach(([bx, by], i) => { const d = i * 0.22, pal = PALS[i % 5];
          hexRing(bx, by, 52, pal[0], 0.9, d); hexRing(bx, by, 30, pal[1], 0.7, d + 0.06);
          later(d * 1000, () => { sfx('pop'); dia(bx, by, 22, pal, [1.5, 5.5]); });
        });
      },
      lightning({ x, y, p }) {
        for (let i = 0; i < 1 + p; i++) { const tx = x + (i ? rnd(-90, 90) : 0), ty = y - 40 + rnd(0, 30), d = i * 0.1;
          bolt(G.zig(innerWidth * rnd(0.1, 0.9), -10, tx, ty, 6, 0.42), i % 2 ? TL : CY, 0.5, d);
          later(d * 1000, () => { sfx('zap', p); dia(tx, ty, 20, [CY, WH], [2, 7], { g: 0.15 }); hexRing(tx, ty, 50, CY, 0.5); }); }
        slices(0.35, CY, 8, 0.05); quake(1);
      },
      supernova({ x, y, p }) {
        // targeting brackets close in from the corners, then the hit
        effect(0.65, (c, k) => { const e = eo(k), w = innerWidth - 20 - (innerWidth - 140) * e, h = innerHeight - 120 - (innerHeight - 260) * e; c.globalCompositeOperation = 'lighter'; brackets(c, x, y, w, h, 26, CY); });
        later(620, () => {
          sfx('pop'); quake(2); sweep(0.6, WH);
          dia(x, y, 90 + p * 30, [CY, TL, WH, GD], [2, 10]);
          for (let j = 0; j < 3 + p; j++) hexRing(x, y, 90 + j * 70, j % 2 ? TL : CY, 1, j * 0.08);
          effect(0.7, (c, k) => { const g = c.createRadialGradient(x, y, 0, x, y, 200); g.addColorStop(0, `rgba(227,243,255,${0.8 * (1 - k)})`); g.addColorStop(1, 'rgba(94,194,255,0)'); c.globalCompositeOperation = 'lighter'; c.fillStyle = g; c.fillRect(x - 200, y - 200, 400, 400); });
        });
      },
      galaxy({ x, y, p }) {
        const rings = [[78, 1.2, CY, [10, 6]], [112, -0.8, TL, [2, 8]], [146, 0.5, VI, [24, 8]], [180, -0.35, GD, [4, 4]]].slice(0, 2 + p);
        effect(2.1, (c, k, t) => {
          const a = env(k, 0.15, 0.75), s = eo(k / 0.25); c.globalCompositeOperation = 'lighter';
          rings.forEach(([r, w, col, dash]) => { c.globalAlpha = a; c.strokeStyle = col; c.setLineDash(dash); c.lineDashOffset = -t * w * 60;
            c.beginPath(); c.ellipse(x, y, r * s, r * s * 0.62, 0, 0, TAU); glowStroke(c, 2); c.setLineDash([]);
            const an = t * w * 1.4; c.fillStyle = WH; c.save(); c.translate(x + Math.cos(an) * r * s, y + Math.sin(an) * r * s * 0.62); c.rotate(0.785); c.fillRect(-4, -4, 8, 8); c.restore(); });
        });
        later(1300, () => dia(x, y, 60, [CY, TL, VI, WH], [3, 9]));
      },
      aurora({ y, p }) {
        // an aura: light columns rising from the floor, motes drifting up
        const W = innerWidth, H = innerHeight, n = 7 + p * 2, cols = Array.from({ length: n }, (_, i) => ({ x: W * ((i + 0.5) / n), w: rnd(14, 30), h: rnd(0.45, 0.8), col: pick([[94, 194, 255], [108, 242, 194], [176, 140, 255]]), ph: rnd(0, 6) }));
        effect(2.5, (c, k, t) => {
          const a = env(k, 0.2, 0.72); c.globalCompositeOperation = 'lighter';
          for (const cl of cols) { const top = H - H * cl.h * eo(k / 0.4), g = c.createLinearGradient(0, H, 0, top), [r, gg, b] = cl.col, al = a * (0.35 + 0.2 * Math.sin(t * 5 + cl.ph));
            g.addColorStop(0, `rgba(${r},${gg},${b},${al})`); g.addColorStop(1, `rgba(${r},${gg},${b},0)`); c.fillStyle = g; c.fillRect(cl.x - cl.w / 2, top, cl.w, H - top); }
        });
        for (let i = 0; i < 60 * p; i++) later(rnd(0, 1800), () => P({ kind: 'sq', x: rnd(0, W), y: H + 4, vy: -rnd(3, 6), vx: 0, s: rnd(2.5, 4.5), rot: 0.785, c: pick([CY, TL, VI, WH]), g: -0.02, drag: 0.99, decay: rnd(0.008, 0.014), glow: true }));
      },
      inferno({ p }) {
        const W = innerWidth, H = innerHeight;
        effect(2.3, (c, k, t) => {
          const a = env(k, 0.15, 0.7), g = c.createLinearGradient(0, H, 0, H * 0.3); g.addColorStop(0, `rgba(255,94,126,${0.45 * a})`); g.addColorStop(0.5, `rgba(255,200,94,${0.18 * a})`); g.addColorStop(1, 'rgba(255,200,94,0)');
          c.globalCompositeOperation = 'lighter'; c.fillStyle = g; c.fillRect(0, H * 0.3, W, H * 0.7);
          c.globalAlpha = a * 0.5; c.strokeStyle = GD; c.lineWidth = 1.2; for (let gx = 0; gx < W + 40; gx += 34) for (let r = 0; r < 3; r++) { trace(c, hex(gx + (r % 2) * 17, H - 20 - r * 30 - Math.sin(t * 4 + gx) * 4, 16, Math.PI / 6), true); c.stroke(); }
        });
        for (let i = 0; i < 140 * p; i++) later(rnd(0, 1800), () => P({ kind: 'sq', x: rnd(0, W), y: H + 4, vy: -rnd(4, 9), vx: rnd(-0.5, 0.5), s: rnd(3, 7), rot: 0.785, vr: rnd(-0.05, 0.05), c: pick([GD, RD, GD, WH]), g: -0.03, drag: 0.98, decay: rnd(0.012, 0.02), glow: true, wob: rnd(0, 6) }));
        quake(1);
      },
      storm({ x, y, p }) {
        const W = innerWidth;
        for (let i = 0; i < 4 + p * 2; i++) later(i * rnd(240, 340), () => { const tx = x + rnd(-130, 130), ty = y + rnd(-30, 150);
          bolt(G.zig(W * rnd(0.05, 0.95), -10, tx, ty, 6, 0.45), i % 2 ? VI : CY, 0.5); slices(0.3, i % 2 ? VI : CY, 10); sfx('zap', p + 1); if (i % 2 === 0) quake(1); });
        for (let i = 0; i < 110 * p; i++) later(rnd(0, 2000), () => P({ x: rnd(-W * 0.2, W), y: -10, vx: 2.5, vy: rnd(14, 19), g: 0, drag: 1, s: 1, c: 'rgba(94,194,255,.55)', trail: 1.4, decay: 0.02, glow: true }));
      },
      meteors({ p }) {
        const W = innerWidth, H = innerHeight;
        for (let i = 0; i < 12 + p * 6; i++) later(i * 110 + rnd(0, 60), () => { const floor = H * rnd(0.5, 0.92), sp = rnd(9, 13), col = pick([CY, GD, TL]);
          P({ kind: 'sq', x: rnd(W * 0.2, W * 1.4), y: -30, vx: -sp * 0.55, vy: sp, s: 6, rot: 0.785, c: WH, g: 0.03, drag: 1, decay: 0.002, glow: true, trail: 5, step: (q) => {
            if (q.y < floor) return; dia(q.x, q.y, 12, [col, WH], [1.5, 5], { g: 0.1 }); hexRing(q.x, q.y, 34, col, 0.5); if (Math.random() < 0.35) { sfx('thud'); quake(1); } return false; } });
        });
      },
      legend({ x, y, p }) {
        quake(2); sweep(0.9, GD);
        // the system window opens round the number
        effect(3.2, (c, k, t) => {
          const a = env(k, 0.06, 0.85), open = eo(k / 0.18), w = Math.min(innerWidth - 30, 320) * open, h = 190 * Math.min(1, open * 1.4), L = x - w / 2, T = y - h / 2 + 8, cut = 14;
          c.globalCompositeOperation = 'lighter'; c.globalAlpha = a;
          c.fillStyle = 'rgba(16,42,92,.35)'; trace(c, [[L + cut, T], [L + w, T], [L + w, T + h - cut], [L + w - cut, T + h], [L, T + h], [L, T + cut]], true); c.fill();
          c.strokeStyle = CY; glowStroke(c, 2);
          brackets(c, x, y + 8, w + 22 + Math.sin(t * 6) * 4, h + 22 + Math.sin(t * 6) * 4, 18, GD);
          c.globalAlpha = a * 0.5; c.fillStyle = CY; const sy = T + ((t * 140) % h); c.fillRect(L + 2, sy, w - 4, 2);   // a scanline inside
        });
        later(500, () => { for (let j = 0; j < 4; j++) hexRing(x, y, 160 + j * 60, j % 2 ? GD : CY, 1, j * 0.1); dia(x, y, 120 * p, [GD, CY, TL, WH], [3, 11]); });
        later(1100, () => { const W = innerWidth; for (let i = 0; i < 90 * p; i++) later(rnd(0, 1000), () => P({ kind: 'sq', x: rnd(0, W), y: -10, vy: rnd(2, 5), vx: 0, s: rnd(3, 5), rot: 0.785, c: pick([GD, GD, CY, WH]), g: 0.02, drag: 1, decay: 0.007, glow: true })); });
      },
    };
    // ---- streaks lost on Status: warnings, a broken shield, lost signal, a terminated process, a system failure ----
    const panel = (c, L0, T0, w, h, cut = 12, fill = 'rgba(92,16,32,.35)', col = RD) => { c.fillStyle = fill; trace(c, [[L0 + cut, T0], [L0 + w, T0], [L0 + w, T0 + h - cut], [L0 + w - cut, T0 + h], [L0, T0 + h], [L0, T0 + cut]], true); c.fill(); c.strokeStyle = col; glowStroke(c, 1.6); };
    L.status = {
      names: { crack: 'Warning', glass: 'Shield broken', implode: 'Signal lost', ash: 'Streak terminated', fallen: 'System failure' },
      // a red warning triangle flickers up over the number
      crack({ x, y }) {
        pop(x, y - 92, 1.6, (c, a, k, t) => {
          c.globalCompositeOperation = 'lighter'; c.globalAlpha = a * (k < 0.3 && Math.floor(t * 14) % 2 ? 0.35 : 1); c.strokeStyle = RD; c.lineJoin = 'round';
          trace(c, [[0, -26], [28, 22], [-28, 22]], true); glowStroke(c, 2.5); c.fillStyle = RD; c.font = '700 26px "Chakra Petch", sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('!', 0, 7);
        }, { inn: 0.1, from: 0.6, ease: eo });
        slices(0.3, RD, 6); later(40, () => dia(x, y, 14, [RD, WH], [1, 4]));
      },
      // the hex shield round the number shows, cracks and breaks apart
      glass({ x, y }) {
        const hx6 = hex(x, y, 92, Math.PI / 6);
        effect(0.5, (c, k) => { c.globalCompositeOperation = 'lighter'; c.globalAlpha = k < 0.5 ? 1 : (1 - k) * 2; c.strokeStyle = CY; trace(c, hx6, true); glowStroke(c, 2); c.strokeStyle = RD; trace(c, G.zig(x - 70, y - 40, x + 60, y + 50, 3, 0.4)); glowStroke(c, 1.5); });
        later(420, () => {
          bodies(hx6.slice(0, 6).map(([ax, ay], i) => { const [bx, by] = hx6[i + 1], mx = (ax + bx) / 2, my = (ay + by) / 2, a = Math.atan2(my - y, mx - x);
            return { x: mx, y: my, len: Math.hypot(bx - ax, by - ay), rot: Math.atan2(by - ay, bx - ax), vx: Math.cos(a) * 3, vy: Math.sin(a) * 3 - 2, vr: rnd(-0.1, 0.1), g: 0.2 }; }), 1.4, (c, b) => {
            c.globalCompositeOperation = 'lighter'; c.strokeStyle = CY; c.beginPath(); c.moveTo(-b.len / 2 + 4, 0); c.lineTo(b.len / 2 - 4, 0); glowStroke(c, 2); });
          dia(x, y, 50, [CY, RD, WH], [2, 8], { g: 0.18 }); hexRing(x, y, 140, RD, 0.6); slices(0.35, RD, 8); quake(1);
        });
        drain(900);
      },
      // the signal meter loses its bars one by one while hex rings fall in on the number
      implode({ x, y }) {
        effect(2, (c, k) => {
          const left = Math.max(0, 4 - Math.floor(k * 6)), bx = x - 26, by = y - 66; c.globalCompositeOperation = 'lighter'; c.globalAlpha = env(k, 0.05, 0.85);
          for (let i = 0; i < 4; i++) { const h = 8 + i * 8, on = i < left; c.fillStyle = on ? (left <= 1 ? RD : CY) : 'rgba(94,194,255,.18)'; c.fillRect(bx + i * 14, by - h, 9, h); }
          if (!left && k % 0.2 < 0.12) { c.fillStyle = RD; c.font = '600 11px "Chakra Petch", sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('NO SIGNAL', x, by + 10); }
        });
        for (let i = 0; i < 4; i++) effect(1, (c, k) => { c.globalCompositeOperation = 'lighter'; c.globalAlpha = Math.min(1, k * 4) * (1 - k * 0.5); c.strokeStyle = i % 2 ? VI : CY; trace(c, hex(x, y, 6 + 320 * (1 - eo(k)), Math.PI / 6), true); glowStroke(c, 2); }, 0.2 + i * 0.2);
        later(1400, () => { dia(x, y, 40, [CY, VI, WH], [2, 7]); slices(0.4, VI, 8); quake(2); });
        drain(1400);
      },
      // a monitor window opens and the streak's meter drains from full to nothing, then the window shuts
      ash({ x, y, n }) {
        effect(2.3, (c, k) => {
          const open = k < 0.12 ? eo(k / 0.12) : k > 0.86 ? 1 - eo((k - 0.86) / 0.14) : 1, w = Math.min(innerWidth - 30, 300) * open, h = 182 * Math.min(1, open * 1.3), L0 = x - w / 2, T0 = y - 72;
          if (w < 4) return;
          c.globalCompositeOperation = 'lighter'; panel(c, L0, T0, w, h);
          const f = 1 - eo(Math.max(0, (k - 0.15) / 0.55)), mw = w - 24, mx = L0 + 12, my = T0 + h - 24;
          c.fillStyle = RD; c.font = '600 11px "Chakra Petch", sans-serif'; c.textBaseline = 'middle'; c.textAlign = 'left'; c.fillText('STREAK MONITOR', L0 + 14, T0 + 14);
          c.textAlign = 'right'; c.fillText(`${Math.round(n * f)} / ${n}`, L0 + w - 12, T0 + 14);
          c.strokeStyle = RD; c.lineWidth = 1; c.strokeRect(mx, my, mw, 10); c.fillStyle = f > 0.3 ? GD : RD; c.fillRect(mx + 2, my + 2, Math.max(0, (mw - 4) * f), 6);
        });
        later(1300, () => slices(0.35, RD, 6));
        drain(1800);
      },
      // red alert: the screen pulses red, error windows pile up, then the HUD shuts down with a sweep
      fallen({ x, y }) {
        const W = innerWidth, H = innerHeight;
        quake(3);
        effect(2.6, (c, k, t) => { const pulse = Math.pow(Math.max(0, Math.sin(t * Math.PI * 2.4)), 2) * (1 - k); c.globalCompositeOperation = 'lighter'; c.globalAlpha = pulse * 0.4;
          const g = c.createRadialGradient(x, y, 40, x, y, Math.max(W, H) * 0.8); g.addColorStop(0, 'rgba(255,94,126,0)'); g.addColorStop(1, RD); c.fillStyle = g; c.fillRect(0, 0, W, H); });
        for (let i = 0; i < 6; i++) {
          const wx = rnd(W * 0.25, W * 0.75), wy = i % 2 ? rnd(y + 95, Math.max(y + 100, H - 90)) : rnd(110, Math.max(115, y - 100)), code = `ERR 0x${Math.floor(rnd(4096, 65535)).toString(16).toUpperCase()}`;
          pop(wx, wy, 2.3 - i * 0.15, (c, a) => { c.globalCompositeOperation = 'lighter'; c.globalAlpha = a; panel(c, -64, -22, 128, 44, 8);
            c.fillStyle = RD; c.font = '600 11px "Chakra Petch", sans-serif'; c.textAlign = 'left'; c.textBaseline = 'middle'; c.fillText(code, -54, -8); c.fillStyle = WH; c.fillText('PROCESS FAILED', -54, 8); c.textAlign = 'right'; c.fillStyle = RD; c.fillText('×', 56, -8); },
            { delay: 0.15 + i * 0.15, inn: 0.06, from: 0.3, ease: eo, out: 0.15 });
          later(150 + i * 150, () => sfx('pop'));
        }
        later(1700, () => { sweep(0.8, RD); slices(0.5, RD, 12); });
        drain(2400);
      },
    };
  }

  /* ================= LCD: real pixels, on the screen only, in steps ================= */
  {
    const INK = '#1e3412', MID = '#5f7a26', SCREEN = '#9bb43a', q = 6;
    const screen = () => {
      const el = (typeof curEl !== 'undefined' && curEl && curEl.isConnected) ? curEl : document.querySelector('#stage .card');
      const r = el && el.getBoundingClientRect();
      return r && r.width > 80 ? r : { left: 12, top: 96, width: innerWidth - 24, height: innerHeight - 230 };
    };
    // frame(step, set, grid, k) puts pixels with set(x, y, tone) (tone 2 is the faint one); return 'invert' to flash the screen
    function lcd(dur, frame, o = {}) {
      const r = screen(), GW = Math.floor(r.width / q), GH = Math.floor(r.height / q), ox = r.left + (r.width - GW * q) / 2, oy = r.top + (r.height - GH * q) / 2;
      const g = { GW, GH, cx: Math.round(GW / 2), cy: Math.max(4, Math.min(GH - 4, Math.round((innerHeight * 0.42 - oy) / q))) };
      const fps = o.fps || 12; let last = -1, cells = [], inv = false;
      FX.effect(dur, (k, t) => {
        const step = Math.floor(t * fps);
        if (step !== last) { last = step; cells = []; const set = (x, y, tone = 1) => { x = Math.round(x); y = Math.round(y); if (x >= 0 && y >= 0 && x < GW && y < GH) cells.push(x, y, tone); }; inv = frame(step, set, g, k) === 'invert'; }
        const c = FX.ctx; c.save(); c.beginPath(); c.rect(r.left, r.top, r.width, r.height); c.clip();
        if (inv) { c.fillStyle = INK; c.fillRect(r.left, r.top, r.width, r.height); }
        for (let i = 0; i < cells.length; i += 3) { c.fillStyle = inv ? SCREEN : cells[i + 2] === 2 ? MID : INK; c.fillRect(ox + cells[i] * q, oy + cells[i + 1] * q, q - 1, q - 1); }
        c.restore();
      }, o.delay || 0);
    }
    const line = (set, x0, y0, x1, y1, tone = 1) => { const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) | 0; for (let i = 0; i <= n; i++) set(x0 + (x1 - x0) * (i / (n || 1)), y0 + (y1 - y0) * (i / (n || 1)), tone); };
    const sprite = (set, rows, x, y, tone = 1, sc = 1) => rows.forEach((row, j) => [...row].forEach((ch, i) => { if (ch === '.') return;
      for (let a = 0; a < sc; a++) for (let b = 0; b < sc; b++) set(x + (i - (row.length >> 1)) * sc + a, y + (j - (rows.length >> 1)) * sc + b, ch === '+' ? 2 : tone); }));
    // a burst: a ring of pixels spreading a cell a step, with 8 rays, faint as it ends
    const burst = (set, x, y, s, R = 7) => { if (s > R + 2) return; const r = Math.min(s, R), tone = s > R - 1 ? 2 : 1; const n = 8 + r * 3;
      for (let i = 0; i < n; i++) { const a = (i / n) * TAU; set(x + Math.cos(a) * r, y + Math.sin(a) * r, tone); }
      if (s <= R) for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU; set(x + Math.cos(a) * (r + 2), y + Math.sin(a) * (r + 2), 2); } };
    const ROCK = ['.XX.', 'XXXX', 'XX+X', '.XX.'], CROWN = ['X..X..X', 'XX.X.XX', 'XXXXXXX', 'X+X+X+X', 'XXXXXXX'], CLOUD = ['.....XXX.......', '....XXXXX.XXX..', '..XXXXXXXXXXXX.', '.XXXXXXXXXXXXXX', 'XXXXXXXXXXXXXXX', 'XXXXXXXXXXXXXXX', '.XXXXXXXXXXXXX.'];
    S.lcd = {
      comet({ p }) {
        lcd(1.4, (s, set, g) => { for (let n = 0; n < p; n++) { const st = s - n * 3, hx = -4 + st * 4.4, hy = g.cy - 16 + n * 6 + st * 0.9; if (st < 0) continue;
          for (let i = 0; i < 16; i++) { const tone = i < 6 ? 1 : 2; if (i % 2 && i > 8) continue; const tx = hx - 2 - i * 1.6, ty = hy - i * 0.45, th = i < 4 ? 1 : i < 9 ? 0 : -1;
            for (let d = -th; d <= th; d++) set(tx, ty + d, tone); }
          for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) set(hx + a, hy + b, 1); set(hx + 2, hy, 1); set(hx, hy - 2, 2); set(hx, hy + 2, 2); } });
      },
      fireworks({ p }) {
        lcd(1.7, (s, set, g) => { for (let i = 0; i < 3 + p; i++) { const bx = Math.round(g.GW * (0.18 + 0.64 * ((i + 0.5) / (3 + p)))), by = g.cy + (i % 2 ? 14 : -15), st = s - i * 3; if (st < 0) continue;
          if (st < 4) { line(set, bx, g.GH - 1 - st * ((g.GH - by) / 4), bx, g.GH - 1 - st * ((g.GH - by) / 4) + 2); continue; }
          if (st === 4) sfx('pop'); burst(set, bx, by, st - 4); } });
      },
      lightning({ p }) {
        const bolts = []; lcd(1.3, (s, set, g) => {
          if (!bolts.length) for (let i = 0; i < 1 + p; i++) bolts.push(G.zig(rnd(4, g.GW - 4), 0, g.cx + (i ? rnd(-12, 12) : 0), g.cy - 5, 3, 0.5));
          if (s === 0 || s === 3) { sfx('zap', p); return 'invert'; }
          if (s > 9) return;
          if (s % 2 || s > 6) bolts.forEach((B) => { for (let i = 1; i < B.length; i++) line(set, B[i - 1][0], B[i - 1][1], B[i][0], B[i][1], s > 6 ? 2 : 1); });
          if (s > 1) burst(set, g.cx, g.cy - 5, s - 1, 5);
        });
      },
      supernova({ p }) {
        lcd(2, (s, set, g) => {
          if (s < 7) { for (let i = 0; i < 40; i++) { const a = (i / 40) * TAU, R = 40 - s * 5.5; set(g.cx + Math.cos(a) * R, g.cy + Math.sin(a) * R * 0.8, 1); set(g.cx + Math.cos(a) * (R + 3), g.cy + Math.sin(a) * (R + 3) * 0.8, 2); } return; }
          if (s === 7) { sfx('pop'); quake(1); return 'invert'; }
          const r = (s - 8) * 2; for (let d = 0; d < 2 + p; d++) { const rr = r - d * 5; if (rr < 1) continue; for (let i = 0; i <= rr; i++) { const tone = rr > 26 ? 2 : 1; set(g.cx + i, g.cy + (rr - i), tone); set(g.cx - i, g.cy + (rr - i), tone); set(g.cx + i, g.cy - (rr - i), tone); set(g.cx - i, g.cy - (rr - i), tone); } }
          if (s === 9) return 'invert';
        });
      },
      galaxy({ p }) {
        const arms = 3 + p; lcd(2.1, (s, set, g, k) => { const rot = s * 0.18, R = Math.min(g.GW, g.GH) * 0.45, fl = k > 0.7 ? 1 + (k - 0.7) * 4 : 1;
          for (let a = 0; a < arms; a++) for (let i = 0; i < 40; i++) { const d = i / 39, ang = (a / arms) * TAU + d * 3.2 + rot, r = (3 + d * R) * fl, px = g.cx + Math.cos(ang) * r, py = g.cy + Math.sin(ang) * r * 0.62; set(px, py, d > 0.65 ? 2 : 1); if (d < 0.45) set(px, py + 1, 1); }
          set(g.cx, g.cy, 1); set(g.cx + 1, g.cy, 1); set(g.cx, g.cy + 1, 1); set(g.cx + 1, g.cy + 1, 1); });
      },
      aurora({ p }) {
        lcd(2.4, (s, set, g) => { for (let b = 0; b < 2 + p; b++) for (let x = 0; x < g.GW; x++) { const y = g.cy - 22 + b * 5 + Math.round(Math.sin(x * 0.25 + s * 0.5 + b) * 3);
          set(x, y, 1); if ((x + s) % 2) set(x, y + 1, 2); if ((x + s + b) % 3 === 0) set(x, y + 2, 2); } }, { fps: 10 });
      },
      inferno({ p }) {
        // the old pixel fire: heat rises cell by cell and cools as it goes
        let F = null; lcd(2.3, (s, set, g, k) => {
          const FH = Math.min(g.GH, 34); if (!F) F = new Float32Array(g.GW * FH);
          for (let x = 0; x < g.GW; x++) F[(FH - 1) * g.GW + x] = k < 0.62 ? rnd(0.75, 1) * (0.9 + 0.1 * p) : 0;
          for (let y = 0; y < FH - 1; y++) for (let x = 0; x < g.GW; x++) { const src = (y + 1) * g.GW + Math.min(g.GW - 1, Math.max(0, x + ((Math.random() * 3) | 0) - 1)); F[y * g.GW + x] = Math.max(0, F[src] - rnd(0, 0.05)); }
          for (let y = 0; y < FH; y++) for (let x = 0; x < g.GW; x++) { const v = F[y * g.GW + x]; if (v > 0.55) set(x, g.GH - FH + y, 1); else if (v > 0.3 && (x + y) % 2) set(x, g.GH - FH + y, 2); }
        }, { fps: 15 });
      },
      storm({ p }) {
        const drops = Array.from({ length: 40 * p }, () => [rnd(0, 80), rnd(-60, 0)]); let bolts = [];
        lcd(2.3, (s, set, g) => {
          for (const d of drops) { const y = (d[1] + s * 3) % (g.GH + 10), x = (d[0] - s * 0.8 + g.GW * 4) % g.GW; set(x, y, 2); set(x - 0.3, y + 1, 2); }
          sprite(set, CLOUD, g.cx, g.cy - 24, 1, 2);
          if (s % 7 === 2) { bolts = [G.zig(g.cx + rnd(-8, 8), g.cy - 17, g.cx + rnd(-16, 16), g.cy + rnd(4, 18), 3, 0.5)]; sfx('zap', p + 1); return 'invert'; }
          if (s % 7 < 5) bolts.forEach((B) => { for (let i = 1; i < B.length; i++) line(set, B[i - 1][0], B[i - 1][1], B[i][0], B[i][1]); });
        });
      },
      meteors({ p }) {
        const rocks = Array.from({ length: 8 + p * 4 }, (_, i) => ({ t0: i * 2, x0: rnd(20, 90), floor: rnd(0.55, 0.92) }));
        lcd(2.4, (s, set, g) => {
          for (const r of rocks) { const st = s - r.t0; if (st < 0) continue; const x = r.x0 * g.GW / 70 - st * 2, y = -3 + st * 3.4, fy = g.GH * r.floor;
            if (y < fy) { sprite(set, ROCK, x, y, 1, 2); line(set, x + 4, y - 5, x + 9, y - 13, 2); line(set, x + 5, y - 4, x + 10, y - 12, 2); }
            else { const b = Math.floor((y - fy) / 3.4); if (b === 0 && Math.random() < 0.35) sfx('thud'); burst(set, x + (y - fy) / 1.7, fy, b, 4); } }
        });
      },
      legend({ p }) {
        quake(1);
        lcd(3.2, (s, set, g) => {
          if (s === 0 || s === 2) return 'invert';
          // chasing lights round the edge of the screen
          const per = 2 * (g.GW + g.GH); for (let i = 0; i < per; i += 1) { if ((i + s) % 4) continue; const e = i < g.GW ? [i, 0] : i < g.GW + g.GH ? [g.GW - 1, i - g.GW] : i < 2 * g.GW + g.GH ? [2 * g.GW + g.GH - i - 1, g.GH - 1] : [0, per - i - 1]; set(e[0], e[1]); set(e[0] + (e[0] ? -1 : 1), e[1] + (e[1] ? -1 : 1), 2); }
          if (s % 6 < 4) sprite(set, CROWN, g.cx, g.cy - 17, 1, 2);
          for (let i = 0; i < 4 + p; i++) { const st = (s - 4 - i * 4) % 14; if (st >= 0) burst(set, Math.round(g.GW * (0.16 + 0.68 * (i / (3 + p)))), g.cy + (i % 2 ? 16 : -26) + (i > 3 ? 30 : 0), st, 5); }
        });
      },
    };
    // ---- streaks lost on LCD: pixels crack, scatter, are sucked in, drop like sand, and it's game over ----
    const F35 = { G: ['XXX', 'X..', 'X.X', 'X.X', 'XXX'], A: ['.X.', 'X.X', 'XXX', 'X.X', 'X.X'], M: ['X.X', 'XXX', 'XXX', 'X.X', 'X.X'], E: ['XXX', 'X..', 'XX.', 'X..', 'XXX'],
      O: ['XXX', 'X.X', 'X.X', 'X.X', 'XXX'], V: ['X.X', 'X.X', 'X.X', 'X.X', '.X.'], R: ['XX.', 'X.X', 'XX.', 'X.X', 'X.X'] };
    const SKULL = ['.XXXXX.', 'XXXXXXX', 'X..X..X', 'X..X..X', 'XXX.XXX', '.XXXXX.', '.X.X.X.'];
    L.lcd = {
      // a crack of pixels steps out of the number to both edges
      crack() {
        const Z = G.zig(0, 0, 1, 0, 3, 0.5);
        lcd(1.5, (s, set, g) => {
          if (s > 13 && s % 2) return; const reach = Math.min(1, s / 6), half = g.GW / 2;
          for (const side of [-1, 1]) for (let i = 1; i < Z.length; i++) { if (Z[i][0] > reach) break; const P0 = (p) => [g.cx + side * (7 + p[0] * half), g.cy + p[1] * half * 0.5]; const [ax, ay] = P0(Z[i - 1]), [bx, by] = P0(Z[i]); line(set, ax, ay, bx, by); }
        });
      },
      // the screen flashes and a block of pixels flies apart and falls
      glass() {
        const px = Array.from({ length: 70 }, () => ({ x: rnd(-9, 9), y: rnd(-4, 4), vx: rnd(-1.6, 1.6), vy: rnd(-2.2, 0.2) }));
        lcd(1.8, (s, set, g) => { if (s === 0) return 'invert'; const t = s - 1; for (const p of px) set(g.cx + p.x + p.vx * t, g.cy + p.y + p.vy * t + 0.18 * t * t, t > 14 ? 2 : 1); });
        drain(900);
      },
      // pixels spiral in from all round and vanish into the number, which goes off with a flash
      implode() {
        const px = Array.from({ length: 160 }, () => ({ a: rnd(0, TAU), r: rnd(8, 60) }));
        lcd(2, (s, set, g) => {
          const t = s / 24; for (const p of px) { const r = p.r * Math.max(0, 1 - t * 1.3), a = p.a + t * 4; if (r >= 1) set(g.cx + Math.cos(a) * r, g.cy + Math.sin(a) * r * 0.8, r < 6 ? 1 : 2); }
          if (s >= 19) burst(set, g.cx, g.cy, s - 19, 6);
          if (s === 19) return 'invert';
        });
        drain(1400);
      },
      // the number's pixels drop to the bottom of the screen like sand and pile up
      ash() {
        const px = Array.from({ length: 120 }, () => ({ x: rnd(-14, 14), y: rnd(-4, 4), d: (rnd(0, 10) | 0), v: rnd(0.8, 1.6) })); let land;
        lcd(2.4, (s, set, g) => {
          if (!land) { const cols = {}; land = px.map((p) => { const cx = Math.round(g.cx + p.x); cols[cx] = (cols[cx] || 0) + 1; return [cx, g.GH - 1 - cols[cx]]; }); }
          px.forEach((p, i) => { const t = Math.max(0, s - p.d), yy = Math.min(land[i][1], g.cy + p.y + t * t * 0.12 * p.v + t * 0.3); set(land[i][0], yy, yy >= land[i][1] ? 2 : 1); });
        });
        drain(1800);
      },
      // GAME OVER: the screen blinks, a skull, and the words spelt out a letter at a time
      fallen() {
        quake(1);
        lcd(2.8, (s, set, g) => {
          if (s < 3) return s % 2 ? undefined : 'invert';
          if (s > 26 && s % 4 >= 2) return;
          sprite(set, SKULL, g.cx, g.cy - 27, 1, 2);
          const word = 'GAME OVER', shown = Math.min(word.length, s - 5);
          for (let i = 0; i < shown; i++) if (F35[word[i]]) sprite(set, F35[word[i]], g.cx + (i - (word.length - 1) / 2) * 4, g.cy - 12);
        });
        drain(2400);
      },
    };
  }

  /* ================= CORK: cut paper, pins, string and stickers on the board ================= */
  {
    const PAPERS = ['#fde98b', '#bfe6f5', '#ffcfdc', '#d4efbd', '#fffaf0'], BRIGHT = ['#f7c948', '#5fb0dd', '#f0789a', '#7cc36a', '#f39a3a', '#ffffff'];
    const EDGE = 'rgba(90,60,30,.55)', YARN = '#c0392b';
    const shadow = (c, on = true) => { if (on) { c.shadowColor = 'rgba(50,25,0,.42)'; c.shadowBlur = 4; c.shadowOffsetX = 1; c.shadowOffsetY = 3; } else c.shadowColor = 'transparent'; };
    const paper = (c, pts, col, edge = EDGE) => { c.save(); shadow(c); c.fillStyle = col; trace(c, pts, true); c.fill(); c.restore(); c.strokeStyle = edge; c.lineWidth = 1; trace(c, pts, true); c.stroke(); };
    const pin = (c, x, y, col = '#d2452f', r = 7) => { c.save(); shadow(c); c.fillStyle = col; c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill(); c.restore(); c.fillStyle = 'rgba(255,255,255,.55)'; c.beginPath(); c.arc(x - r * 0.3, y - r * 0.35, r * 0.35, 0, TAU); c.fill(); };
    const confetti = (x, y, n, sp = [3, 9], up = true) => { for (let i = 0; i < n; i++) { const a = up ? rnd(-Math.PI * 0.95, -Math.PI * 0.05) : rnd(0, TAU), v = rnd(sp[0], sp[1]);
      P({ kind: pick(['rect', 'rect', 'sq', 'dot']), x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, c: pick(BRIGHT), s: rnd(3, 5.5), rot: rnd(0, 6), vr: rnd(-0.25, 0.25), g: 0.16, drag: 0.96, wob: rnd(0, 6), decay: rnd(0.008, 0.014), flat: true }); } };
    const popBurst = (x, y, col, r, delay = 0) => pop(x, y, 1, (c, a, k) => { c.globalAlpha = a; paper(c, G.star(0, 0, r, r * 0.68, 12, k * 0.6), col); }, { delay, inn: 0.16, out: 0.3 });
    S.cork = {
      comet({ y, p }) {
        const W = innerWidth;
        for (let n = 0; n < p; n++) later(n * 300, () => {
          const path = mk(G.wave(-40, W + 40, y - 150 + n * 40, 26, W * 0.9, 0.5, 60));
          effect(1.3, (c, k, t) => {
            const f = eo(k / 0.85), a = k > 0.82 ? (1 - k) / 0.18 : 1, [hx, hy] = at(path, f); c.globalAlpha = a;
            c.save(); shadow(c); c.strokeStyle = YARN; c.lineWidth = 2; c.lineCap = 'round'; trace(c, sub(path, f)); c.stroke(); c.restore();
            paper(c, G.star(hx, hy, 22, 10, 5, t * 4), '#f7c948');
          });
          later(300, () => confetti(W * 0.4, y - 150, 10, [1, 4], false));
        });
      },
      fireworks({ x, y, p }) {
        spots(3 + p, x, y).forEach(([bx, by], i) => { const d = i * 0.22; popBurst(bx, by, PAPERS[i % PAPERS.length], rnd(26, 34), d); later(d * 1000 + 60, () => { sfx('pop'); confetti(bx, by, 26, [2, 8], false); }); });
      },
      lightning({ x, y, p }) {
        for (let i = 0; i < 1 + p; i++) {
          const bx = x + (i ? (i % 2 ? -1 : 1) * rnd(95, 130) : 16), by = y - (i ? 32 : 62), s = i ? 48 : 74, rot = i ? rnd(-0.35, 0.35) : 0.16, d = i * 0.15, B = G.bolt(0, 0, s, rot);
          pop(bx, by, 1.6, (c, a, k) => { c.globalAlpha = a; paper(c, B, '#f7c948'); if (k > 0.12) pin(c, B[1][0] * 0.5 + B[0][0] * 0.5, B[0][1] + 10, ['#d2452f', '#2a6bb8', '#3a9a4a'][i % 3]); }, { delay: d, inn: 0.1, from: 1.4, ease: eo });
          later(d * 1000 + 60, () => { sfx('zap', p); if (!i) quake(1); });
        }
      },
      supernova({ x, y, p }) {
        // a paper sun: its rays fly in and stick on, it turns, then bursts into confetti
        const n = 12;
        effect(1.5, (c, k, t) => {
          const a = k > 0.86 ? (1 - k) / 0.14 : 1, rot = t * 0.8; c.globalAlpha = a;
          for (let i = 0; i < n; i++) { const an = rot + (i / n) * TAU, inF = eo(Math.min(1, (t - i * 0.025) / 0.45)), r0 = 62 + (1 - inF) * 300;
            paper(c, [[x + Math.cos(an - 0.13) * r0, y + Math.sin(an - 0.13) * r0], [x + Math.cos(an) * (r0 + 46), y + Math.sin(an) * (r0 + 46)], [x + Math.cos(an + 0.13) * r0, y + Math.sin(an + 0.13) * r0]], i % 2 ? '#f7c948' : '#f39a3a'); }
          paper(c, G.arc(x, y, 60 * eo(k / 0.2), 0, TAU, 40), '#fde98b');
        });
        later(1300, () => { sfx('pop'); quake(2); confetti(x, y, 110 + p * 40, [3, 12], false); });
      },
      galaxy({ x, y, p }) {
        // the detective board: pins in a spiral, joined up with red string
        const n = 14 + p * 4, pts = G.spiral(x, y, 18, Math.min(innerWidth, innerHeight) * 0.42, rnd(0, 6), 1.5, n - 1, 0.7), cols = ['#d2452f', '#2a6bb8', '#3a9a4a', '#f2b632'];
        effect(2.2, (c, k, t) => {
          const shown = Math.min(n, Math.floor(t / 0.075) + 1), a = k > 0.82 ? (1 - k) / 0.18 : 1; c.globalAlpha = a;
          c.save(); shadow(c); c.strokeStyle = YARN; c.lineWidth = 1.8; trace(c, pts.slice(0, shown)); c.stroke(); c.restore();
          for (let i = 0; i < shown; i++) pin(c, pts[i][0], pts[i][1], cols[i % 4], 6);
        });
      },
      aurora({ y, p }) {
        const W = innerWidth, cols = ['#7cc36a', '#5fb0dd', '#b08cff', '#f0789a'].slice(0, 2 + p);
        effect(2.5, (c, k, t) => {
          const f = eo(k / 0.45), a = k > 0.78 ? (1 - k) / 0.22 : 1; c.globalAlpha = a;
          cols.forEach((col, b) => { const top = y - 240 + b * 34, pts = G.wave(-20, -20 + (W + 40) * f, top, 18, 200 + b * 40, t * 2 + b, 50), band = pts.concat(pts.slice().reverse().map(([px, py]) => [px, py + 18]));
            paper(c, band, col, 'rgba(60,40,20,.35)'); c.strokeStyle = 'rgba(255,255,255,.35)'; c.lineWidth = 1; c.beginPath(); for (let i = 2; i < pts.length - 2; i += 3) { c.moveTo(pts[i][0], pts[i][1] + 2); c.lineTo(pts[i][0], pts[i][1] + 16); } c.stroke(); });   // crepe crinkles
          if (f > 0.05) pin(c, 14, y - 232, '#d2452f', 6);
        });
      },
      inferno({ p }) {
        const W = innerWidth, H = innerHeight, n = 5 + p, fl = Array.from({ length: n }, (_, i) => ({ x: W * ((i + 0.5) / n) + rnd(-8, 8), w: W / n * 1.5, h: rnd(150, 250), ph: rnd(0, 6) }));
        effect(2.3, (c, k, t) => {
          const grow = eo(k / 0.3) * (k > 0.72 ? 1 - (k - 0.72) / 0.28 : 1);
          fl.forEach((f) => { const h = f.h * grow, fl2 = Math.sin(t * 8 + f.ph) * 8; if (h < 6) return;
            paper(c, G.flame(f.x, H + 10, f.w, h, fl2, 1.5, 20), '#e0452f'); paper(c, G.flame(f.x, H + 10, f.w * 0.66, h * 0.66, fl2 * 0.8, 1.8, 18), '#f39a3a'); paper(c, G.flame(f.x, H + 10, f.w * 0.34, h * 0.38, fl2 * 0.5, 2, 16), '#f7c948'); });
        });
        quake(1);
      },
      storm({ x, y, p }) {
        const W = innerWidth, cl = G.cloud(x, y - 180, Math.min(280, W * 0.72));
        pop(0, 0, 2.3, (c, a) => { c.globalAlpha = a; paper(c, cl, '#eef1f4'); pin(c, x, y - 196, '#2a6bb8'); }, { inn: 0.08, from: 1, out: 0.18 });
        for (let i = 0; i < 2 + p * 2; i++) later(400 + i * rnd(240, 340), () => { const bx = x + rnd(-100, 100), s = rnd(40, 56);
          pop(bx, y - rnd(40, 90), 0.8, (c, a) => { c.globalAlpha = a; paper(c, G.bolt(0, 0, s, rnd(-0.25, 0.25)), '#f7c948'); }, { inn: 0.12, from: 1.4, ease: eo, out: 0.3 }); sfx('zap', p + 1); if (i % 2 === 0) quake(1); });
        const drops = Array.from({ length: 26 * p }, () => ({ x: x + rnd(-130, 130), t0: rnd(0.2, 1.9), v: rnd(6, 9) }));
        effect(2.6, (c, k, t) => { for (const d of drops) { const dt = t - d.t0; if (dt < 0) continue; const yy = y - 150 + dt * 60 * d.v; if (yy > innerHeight + 20) continue; paper(c, G.flame(d.x, yy + 12, 10, 18, 0, 1.4, 14), '#5fb0dd', 'rgba(30,60,90,.4)'); } });
      },
      meteors({ p }) {
        // crumpled paper balls lobbed onto the board, bouncing to the bottom
        const W = innerWidth, H = innerHeight, floor = H - 40, balls = Array.from({ length: 7 + p * 3 }, (_, i) => {
          const r = rnd(16, 24); return { t0: i * 0.16, x: rnd(W * 0.4, W * 1.1), y: -30, vx: -rnd(3, 6), vy: rnd(4, 8), r, rot: rnd(0, 6), vr: rnd(-0.2, 0.2), col: pick(['#ffffff', '#f4efe6', '#e9eef3']),
            shape: G.arc(0, 0, r, 0, TAU, 11).map(([px, py]) => { const s = rnd(0.78, 1.12); return [px * s, py * s]; }), creases: Array.from({ length: 3 }, () => [[rnd(-r, r) * 0.6, rnd(-r, r) * 0.6], [rnd(-r, r) * 0.6, rnd(-r, r) * 0.6]]) }; });
        effect(2.6, (c, k, t) => {
          const a = k > 0.86 ? (1 - k) / 0.14 : 1; c.globalAlpha = a;
          for (const b of balls) { if (t < b.t0) continue; b.vy += 0.5; b.x += b.vx; b.y += b.vy; b.rot += b.vr;
            if (b.y > floor - b.r) { b.y = floor - b.r; if (b.vy > 3 && !b.hit) { b.hit = 1; if (Math.random() < 0.4) sfx('thud'); } b.vy *= -0.45; b.vx *= 0.8; b.vr *= 0.8; }
            c.save(); c.translate(b.x, b.y); c.rotate(b.rot); paper(c, b.shape, b.col, 'rgba(70,50,30,.75)'); c.strokeStyle = 'rgba(70,50,30,.5)'; c.lineWidth = 1; c.beginPath(); for (const [[x0, y0], [x1, y1]] of b.creases) { c.moveTo(x0, y0); c.lineTo(x1, y1); } c.stroke(); c.restore(); }
        });
      },
      legend({ x, y, p }) {
        quake(2);
        // a prize rosette pinned under the words
        const rx = x, ry = innerHeight * 0.68;
        pop(rx, ry, 3.1, (c, a, k, t) => {
          c.globalAlpha = a; c.rotate(Math.sin(t * 3) * 0.05);
          paper(c, [[-16, 10], [-30, 74], [-18, 66], [-8, 78], [0, 14]], '#2a6bb8'); paper(c, [[16, 10], [30, 74], [18, 66], [8, 78], [0, 14]], '#2a6bb8');
          paper(c, G.star(0, 0, 44, 36, 22), '#2a6bb8'); paper(c, G.star(0, 0, 33, 28, 18), '#f7c948'); paper(c, G.arc(0, 0, 21, 0, TAU, 30), '#fffaf0');
          c.fillStyle = '#2a2418'; c.font = '700 15px "Shantell Sans", sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('1st', 0, 1);
          pin(c, 0, -30, '#d2452f');
        }, { delay: 0.3, inn: 0.14, out: 0.15 });
        // gold star stickers stuck on round the number
        for (let i = 0; i < 6 + p * 2; i++) { const a = (i / (6 + p * 2)) * TAU + 0.3, r = rnd(130, 170); pop(x + Math.cos(a) * r, y - 10 + Math.sin(a) * r * 0.8, 2.6, (c, al) => { c.globalAlpha = al; paper(c, G.star(0, 0, 13, 6, 5, rnd(-0.3, 0.3)), '#f2b632', 'rgba(140,90,0,.6)'); }, { delay: 0.5 + i * 0.09, inn: 0.1, out: 0.2 }); }
        later(450, () => { const W = innerWidth, H = innerHeight; for (const [sx, a0] of [[-5, -1.15], [W + 5, -2]]) for (let i = 0; i < 60 * p; i++) { const a = a0 + rnd(-0.2, 0.2), v = rnd(9, 16);
          P({ kind: pick(['rect', 'sq', 'dot']), x: sx, y: H * 0.82, vx: Math.cos(a) * v, vy: Math.sin(a) * v, c: pick(BRIGHT), s: rnd(3, 6), rot: rnd(0, 6), vr: rnd(-0.25, 0.25), g: 0.22, drag: 0.985, wob: rnd(0, 6), decay: rnd(0.006, 0.01), flat: true }); } sfx('pop'); });
        later(900, () => this.cork.fireworks({ x, y, p: 1 + p }));
      },
    };
    // ---- streaks lost on Cork: the lost streak is a note pinned to the board, and the board deals with it ----
    // (Cork hides the usual lost number, see streak.css: the note carries it instead)
    const NW = 176, NH = 116, clamp = (v) => Math.min(1, Math.max(0, v));
    const rectPts = () => [[-NW / 2, -NH / 2], [NW / 2, -NH / 2], [NW / 2, NH / 2], [-NW / 2, NH / 2]];
    const tape = (c, x0, y0, rot = 0.05, w = 64) => { c.save(); c.translate(x0, y0); c.rotate(rot); c.fillStyle = 'rgba(240,228,190,.82)'; c.fillRect(-w / 2, -10, w, 20); c.fillStyle = 'rgba(255,255,255,.25)'; c.fillRect(-w / 2, -10, w, 4); c.restore(); };
    // the note: the number in marker, the moment's name in red under it
    const card = (c, n, name, o = {}) => {
      const pts = o.pts || rectPts(); paper(c, pts, o.col || '#fffaf0', 'rgba(90,60,30,.35)');
      if (o.text === false) return;
      c.save(); trace(c, pts, true); c.clip(); c.globalAlpha *= o.textAlpha ?? 1; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillStyle = o.ink || '#2a2418'; c.font = '700 50px "Shantell Sans", sans-serif'; c.fillText(`×${n}`, 0, -12);
      c.fillStyle = o.red || '#d2452f'; c.font = '700 13px "Shantell Sans", sans-serif'; c.fillText(String(name || '').toUpperCase().split('').join(' '), 0, 34); c.restore();
    };
    const pinsOff = (pts, t0) => bodies(pts.map(([px, py]) => ({ x: px, y: py, vx: rnd(-3, 3), vy: rnd(-7, -4), g: 0.38, vr: 0.3, t0 })), t0 + 1.4, (c, b, k, t) => { if (t >= t0) pin(c, 0, 0, '#d2452f', 7); });
    // a metal wastepaper bin at (bx, by), its rim at by - 50
    const bin = (c, bx, by, rot = 0) => {
      c.save(); c.translate(bx, by); c.rotate(rot);
      paper(c, [[-50, -50], [50, -50], [40, 50], [-40, 50]], '#9aa3ab', 'rgba(40,40,40,.55)');
      c.strokeStyle = 'rgba(40,40,40,.3)'; c.lineWidth = 2; c.beginPath(); for (let i = -3; i <= 3; i++) { c.moveTo(i * 13, -44); c.lineTo(i * 10.5, 46); } c.stroke();
      c.fillStyle = '#6f777e'; c.beginPath(); c.ellipse(0, -50, 50, 9, 0, 0, TAU); c.fill(); c.fillStyle = '#3b4146'; c.beginPath(); c.ellipse(0, -49, 44, 6, 0, 0, TAU); c.fill();
      c.restore();
    };
    // the note is screwed up into a ball and lobbed into a bin that rises from the bottom of the screen
    const binIt = (x, y, n, name, delay = 0, sink = true) => {
      const H = innerHeight, bx = x, by = H - 72, ball = G.arc(0, 0, 32, 0, TAU, 16).map(([px, py]) => { const s = rnd(0.72, 1.15); return [px * s, py * s]; });
      const flat = ball.map(([px, py]) => { const a = Math.atan2(py, px), r = Math.min(NW / 2 / Math.abs(Math.cos(a) || 1e-6), NH / 2 / Math.abs(Math.sin(a) || 1e-6)); return [Math.cos(a) * r, Math.sin(a) * r]; });
      const creases = Array.from({ length: 6 }, () => [[rnd(-24, 24), rnd(-24, 24)], [rnd(-24, 24), rnd(-24, 24)]]);
      effect(2.4, (c, k, t) => {
        const cr = eo(clamp((t - 0.5) / 0.45)), fly = clamp((t - 1.0) / 0.55), al = k > 0.9 ? (1 - k) / 0.1 : 1;
        c.globalAlpha = al;
        const rise = eo(clamp((t - 0.75) / 0.35)) * (sink ? 1 - eo(clamp((t - 2.0) / 0.4)) : 1), land = t - 1.55, wob = land > 0 ? Math.sin(land * 22) * 0.07 * Math.exp(-land * 4) : 0;
        if (fly < 1) {
          const ex = bx, ey = by - 46, px = x + (ex - x) * fly, py = (1 - fly) * (1 - fly) * y + 2 * (1 - fly) * fly * (Math.min(y, ey) - 130) + fly * fly * ey, s = 1 - fly * 0.25;
          c.save(); c.translate(px, py); c.rotate(-0.03 + cr * 0.5 + fly * 7); c.scale(s, s);
          const pts = flat.map(([fx, fy], i) => [fx + (ball[i][0] - fx) * cr, fy + (ball[i][1] - fy) * cr]);
          card(c, n, name, { pts, textAlpha: 1 - cr });
          if (cr > 0) { c.globalAlpha = al * cr; c.strokeStyle = 'rgba(90,60,30,.5)'; c.lineWidth = 1.2; c.beginPath(); for (const [[x0, y0], [x1, y1]] of creases) { c.moveTo(x0, y0); c.lineTo(x1, y1); } c.stroke(); }
          if (t < 0.5) pin(c, 0, -NH / 2 + 10, '#d2452f', 7);
          c.restore();
        }
        if (rise > 0) { c.globalAlpha = al; bin(c, bx, by + (1 - rise) * 170, wob); }
      }, delay);
      later(delay * 1000 + 480, () => sfx('pop'));
      later(delay * 1000 + 1550, () => { sfx('thud'); quake(1); });
    };
    // 10+: the flashcard you just missed is torn in half down the middle (StreakFX.tear, called instead of the usual exit)
    let toreAt = -1e9;
    const tearCard = (el) => {
      const r = el.getBoundingClientRect(), base = el.style.transform && el.style.transform !== 'none' ? el.style.transform : '';
      el.getAnimations().forEach((a) => a.cancel());
      // a ragged line down the middle: big zigzags with fine fibres on them
      const pts = []; let u = 50 + rnd(-4, 4);
      for (let i = 0; i <= 30; i++) { u = Math.min(64, Math.max(36, u + rnd(-3.2, 3.2) + (i % 3 === 0 ? rnd(-4, 4) : 0))); pts.push([u + rnd(-0.6, 0.6), (i * 100) / 30]); }
      const edge = pts.map(([pu, pv]) => `${pu.toFixed(2)}% ${pv.toFixed(2)}%`).join(', '), [ub] = pts[pts.length - 1];
      const paperCol = getComputedStyle(el).backgroundColor || '#fde98b', D = 1500;
      const T = (dx, dy, rot, ry = 0, sc = 1) => `${base} translate(${dx}px, ${dy}px) rotate(${rot}deg) perspective(900px) rotateY(${ry}deg) scale(${sc})`;
      [-1, 1].forEach((s) => {
        const h = el.cloneNode(true); h.classList.remove('arrive', 'flip'); h.style.transition = 'none';
        h.style.clipPath = h.style.webkitClipPath = s < 0 ? `polygon(-5% -5%, ${edge}, -5% 105%)` : `polygon(105% -5%, ${edge}, 105% 105%)`;
        // the torn edge: pale, fibrous paper showing through, with a soft shadow just inside it
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), d = 'M' + pts.map(([pu, pv]) => `${pu} ${pv}`).join(' L');
        svg.setAttribute('viewBox', '0 0 100 100'); svg.setAttribute('preserveAspectRatio', 'none');
        svg.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:5;overflow:visible';
        svg.innerHTML = `<path d="${d}" fill="none" stroke="rgba(70,45,20,.22)" stroke-width="16" vector-effect="non-scaling-stroke" transform="translate(${-s * 0.6} 0)"/>`
          + `<path d="${d}" fill="none" stroke="#fffdf6" stroke-width="7" stroke-dasharray="3 1 5 1 2 1" vector-effect="non-scaling-stroke"/>`
          + `<path d="${d}" fill="none" stroke="#fffdf6" stroke-width="4" vector-effect="non-scaling-stroke"/>`;
        h.appendChild(svg);
        h.style.transformOrigin = `${ub}% 100%`;   // both halves hinge on the bottom of the tear while it runs down the card
        el.parentNode.appendChild(h);
        if (s > 0) h.classList.add('unpin');
        h.animate([
          { offset: 0, transform: T(0, 0, 0) },
          { offset: 0.06, transform: T(s * 1.2, -1, s * 0.3) }, { offset: 0.11, transform: T(-s * 1, 1, -s * 0.2) }, { offset: 0.16, transform: T(s * 0.8, 0, s * 0.2), easing: 'cubic-bezier(.3,0,.6,1)' },
          { offset: 0.42, transform: T(s * 4, 0, s * 7, s * 6), easing: 'cubic-bezier(.4,0,.8,.5)' },   // the rip runs down and the halves open into a V
          { offset: 1, transform: T(s * innerWidth * 0.34, innerHeight * 1.08, s * 34, s * 38, 0.94), opacity: 0.95 },
        ], { duration: D, fill: 'forwards' });
        setTimeout(() => h.remove(), D + 60);
      });
      el.remove(); toreAt = performance.now();
      // fibres and scraps come off the tear as it runs from top to bottom, and the pin flies out
      pts.forEach(([pu, pv], i) => later(240 + i * 13, () => {
        const px = r.left + (r.width * pu) / 100, py = r.top + (r.height * pv) / 100;
        for (let j = 0; j < 2; j++) P({ kind: 'rect', x: px + rnd(-3, 3), y: py, vx: rnd(-1.6, 1.6), vy: rnd(-1.8, 0.4), c: pick(['#fffdf6', '#fffaf0', paperCol]), s: rnd(1.2, 3), rot: rnd(0, 6), vr: rnd(-0.2, 0.2), g: 0.1, drag: 0.97, wob: rnd(0, 6), decay: rnd(0.012, 0.02), flat: true });
      }));
      later(200, () => { sfx('whoosh'); bodies([{ x: r.left + r.width / 2, y: r.top + 21, vx: rnd(-2, 2), vy: -7, g: 0.38, vr: 0.3 }], 1.2, (c) => pin(c, 0, 0, '#d2452f', 7)); });
      return true;
    };
    // 50+: the missed card is torn into four, and the pieces are flung off
    const tearFour = (el) => {
      const r = el.getBoundingClientRect(), base = el.style.transform && el.style.transform !== 'none' ? el.style.transform : '';
      el.getAnimations().forEach((a) => a.cancel());
      const uc = 50 + rnd(-6, 6), vc = 48 + rnd(-6, 6), rag = (a, b, n) => Array.from({ length: n + 1 }, (_, i) => { const k = i / n, j = i && i < n ? rnd(-2.6, 2.6) : 0; return [a[0] + (b[0] - a[0]) * k + (a[0] === b[0] || Math.abs(b[0] - a[0]) < 20 ? j : 0), a[1] + (b[1] - a[1]) * k + (Math.abs(b[1] - a[1]) < 20 ? j : 0)]; });
      const C = [uc, vc], up = rag([50 + rnd(-5, 5), 0], C, 14), down = rag(C, [50 + rnd(-5, 5), 100], 14), left = rag([0, 50 + rnd(-5, 5)], C, 14), right = rag(C, [100, 50 + rnd(-5, 5)], 14);
      const P2 = (pts) => pts.map(([a, b]) => `${a.toFixed(2)}% ${b.toFixed(2)}%`).join(', '), rev = (a) => a.slice().reverse();
      const pieces = [
        { s: [-1, -1], poly: `-5% -5%, ${P2(up)}, ${P2(rev(left))}` },
        { s: [1, -1], poly: `105% -5%, ${P2(up)}, ${P2(right)}, 105% ${right[right.length - 1][1]}%` },
        { s: [-1, 1], poly: `-5% 105%, ${P2(rev(down))}, ${P2(rev(left))}, -5% ${left[0][1]}%` },
        { s: [1, 1], poly: `105% 105%, ${P2(rev(down))}, ${P2(right)}` },
      ];
      const d = [up, down, left, right].map((l) => 'M' + l.map(([a, b]) => `${a} ${b}`).join(' L')).join(' ');
      const T = (dx, dy, rot, ry = 0) => `${base} translate(${dx}px, ${dy}px) rotate(${rot}deg) perspective(900px) rotateY(${ry}deg)`;
      pieces.forEach(({ s: [sx, sy], poly }) => {
        const h = el.cloneNode(true); h.classList.remove('arrive', 'flip'); h.style.transition = 'none'; h.style.clipPath = h.style.webkitClipPath = `polygon(${poly})`;
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.setAttribute('viewBox', '0 0 100 100'); svg.setAttribute('preserveAspectRatio', 'none');
        svg.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:5;overflow:visible';
        svg.innerHTML = `<path d="${d}" fill="none" stroke="rgba(70,45,20,.22)" stroke-width="16" vector-effect="non-scaling-stroke"/><path d="${d}" fill="none" stroke="#fffdf6" stroke-width="7" stroke-dasharray="3 1 5 1 2 1" vector-effect="non-scaling-stroke"/><path d="${d}" fill="none" stroke="#fffdf6" stroke-width="4" vector-effect="non-scaling-stroke"/>`;
        h.appendChild(svg); h.style.transformOrigin = `${uc}% ${vc}%`; el.parentNode.appendChild(h); if (sy > 0 || sx > 0) h.classList.add('unpin');
        h.animate([
          { offset: 0, transform: T(0, 0, 0) }, { offset: 0.08, transform: T(sx * 1.5, -1, sx * 0.4) }, { offset: 0.14, transform: T(-sx * 1.2, 1, -sx * 0.3) },
          { offset: 0.24, transform: T(sx * 8, sy * 6, sx * sy * 3, sx * 5), easing: 'cubic-bezier(.2,.7,.4,1)' },
          { offset: 0.5, transform: T(sx * innerWidth * 0.22, sy * 40 - 70, sx * 40, sx * 30), easing: 'cubic-bezier(.4,0,.9,.6)' },
          { offset: 1, transform: T(sx * innerWidth * 0.42, innerHeight * 1.1, sx * 120, sx * 70), opacity: 0.95 },
        ], { duration: 1500, fill: 'forwards' });
        setTimeout(() => h.remove(), 1560);
      });
      el.remove();
      later(330, () => { sfx('whoosh'); for (const l of [up, down, left, right]) for (const [a, b] of l) P({ kind: 'rect', x: r.left + (r.width * a) / 100, y: r.top + (r.height * b) / 100, vx: rnd(-2.4, 2.4), vy: rnd(-3, 0.5), c: pick(['#fffdf6', '#fffaf0']), s: rnd(1.2, 3), rot: rnd(0, 6), vr: rnd(-0.2, 0.2), g: 0.12, drag: 0.97, wob: rnd(0, 6), decay: rnd(0.012, 0.02), flat: true }); });
      return true;
    };
    TEAR.cork = { glass: tearCard, fallen: tearFour };
    L.cork = {
      ms: { fallen: 3400 },
      // the pin pops out and the note swings off the board
      crack({ x, y, n, name }) {
        bodies([{ x, y: y - NH / 2 + 10, rot: -0.03, g: 0.3, t0: 0.75, vr: 0.035, wob: 2, drag: 0.985 }], 2.1, (c, b, k, t) => { c.translate(0, NH / 2 - 10); card(c, n, name); if (t < 0.75) pin(c, 0, -NH / 2 + 10, '#d2452f', 7); }, { inn: 0.04 });
        pinsOff([[x, y - NH / 2 + 10]], 0.75);
        later(750, () => sfx('pop'));
      },
      // the note is ripped in two down the middle, both pins give, and the halves fall apart
      glass({ x, y, n, name }) {
        if (performance.now() - toreAt < 1000) { document.getElementById('lost').classList.add('torn'); drain(900); return; }   // the card itself was torn: the lost number shows over it
        const tear = Array.from({ length: 9 }, (_, i) => [rnd(-8, 8), -NH / 2 + (NH * i) / 8]), half = (s) => [[s * NW / 2, -NH / 2], ...tear, [s * NW / 2, NH / 2]];
        bodies([-1, 1].map((s) => ({ x, y, s, pts: half(s), vx: s * 1.9, vy: -1.6, vr: s * 0.06, t0: 0.7, g: 0.34, rot: -0.03 })), 2.2, (c, b, k, t) => {
          const shake = t > 0.45 && t < 0.7 ? Math.sin(t * 90) * 1.2 : 0; c.translate(b.s * shake, 0);
          card(c, n, name, { pts: b.pts }); if (t < 0.7) pin(c, b.s * (NW / 2 - 16), -NH / 2 + 10, '#d2452f', 7);
        }, { inn: 0.04 });
        pinsOff([[x - NW / 2 + 16, y - NH / 2 + 10], [x + NW / 2 - 16, y - NH / 2 + 10]], 0.7);
        later(700, () => { sfx('pop'); for (let i = 0; i < 14; i++) P({ kind: 'rect', x: x + rnd(-6, 6), y: y + rnd(-NH / 2, NH / 2), vx: rnd(-2, 2), vy: rnd(-2, 1), c: '#fffaf0', s: rnd(2, 3.5), rot: rnd(0, 6), vr: 0.2, g: 0.15, wob: rnd(0, 6), decay: 0.015, flat: true }); });
        drain(900);
      },
      // screwed up into a ball and thrown in the bin
      implode({ x, y, n, name }) { binIt(x, y, n, name); drain(1400); },
      // the note catches light and burns up from the bottom, leaving ash and smoke
      ash({ x, y, n, name }) {
        const front = (px, yl, t) => yl + Math.sin(px * 0.09 + t * 3) * 6 + Math.sin(px * 0.23 - t * 5) * 3, T0 = -NH / 2 - 10, B0 = NH / 2 + 10;
        effect(2.6, (c, k, t) => {
          const burn = clamp((t - 0.45) / 1.7), yl = B0 - (B0 - T0) * burn; if (burn >= 1) return;
          c.translate(x, y); c.rotate(-0.03);
          c.save(); c.beginPath(); c.moveTo(-NW, -NH); c.lineTo(NW, -NH); for (let px = NW / 2 + 6; px >= -NW / 2 - 6; px -= 6) c.lineTo(px, front(px, yl, t)); c.closePath(); c.clip();
          card(c, n, name); tape(c, 0, -NH / 2, 0.04);
          if (burn > 0) { c.lineJoin = 'round'; c.beginPath(); for (let px = -NW / 2 - 6; px <= NW / 2 + 6; px += 6) c.lineTo(px, front(px, yl, t)); c.strokeStyle = 'rgba(120,60,20,.35)'; c.lineWidth = 26; c.stroke(); c.strokeStyle = 'rgba(50,25,10,.85)'; c.lineWidth = 9; c.stroke(); }
          c.restore();
          if (burn > 0) {
            c.beginPath(); for (let px = -NW / 2; px <= NW / 2; px += 6) c.lineTo(px, front(px, yl, t)); c.strokeStyle = '#f39a3a'; c.lineWidth = 3; c.stroke();
            for (let px = -NW / 2 + 8; px < NW / 2; px += 20) { const fy = front(px, yl, t), h = 14 + Math.sin(t * 13 + px) * 6;
              c.fillStyle = '#f0602a'; trace(c, G.flame(px, fy + 2, 16, h + 6, Math.sin(t * 9 + px) * 4, 1.6, 14), true); c.fill(); c.fillStyle = '#f7c948'; trace(c, G.flame(px, fy + 2, 8, h * 0.6, 0, 1.8, 12), true); c.fill(); }
          }
        });
        for (let i = 0; i < 50; i++) later(450 + i * 34, () => { const yl = y + B0 - (B0 - T0) * ((i * 34) / 1700);
          P({ x: x + rnd(-NW / 2, NW / 2), y: yl, vx: rnd(-0.4, 0.4), vy: rnd(-1.6, -0.4), g: -0.01, drag: 0.98, cs: ['#f7c948', '#f0602a', '#7a4a2a', '#6a6a6a'], s: rnd(1.5, 3), decay: 0.015 });
          if (i % 2) P({ kind: 'rect', x: x + rnd(-NW / 2, NW / 2), y: yl, vx: rnd(-0.5, 0.5), vy: rnd(0, 1), g: 0.05, drag: 0.98, wob: rnd(0, 6), c: pick(['#3a332c', '#4a443e', '#5d5650']), s: rnd(2, 4), rot: rnd(0, 6), vr: rnd(-0.1, 0.1), decay: 0.01, flat: true });
          if (i % 5 === 0) P({ kind: 'flame', x: x + rnd(-60, 60), y: yl - 10, vx: rnd(-0.3, 0.3), vy: -rnd(0.8, 1.5), g: -0.01, drag: 0.99, s: rnd(10, 16), grow: 2.5, c: 'rgba(90,80,70,.45)', decay: 0.009 }); });
        later(450, () => sfx('whoosh'));
        drain(1800);
      },
      // 50+: the board comes down. The missed card is torn into four, the string snaps, the pins give one by one and the
      // whole board of cards swings off its last pin and crashes down; a sign is left swinging on the bare cork, then a new board goes up
      fallen({ x, y, n, name }) {
        const W = innerWidth, H = innerHeight, D = 3300, st = document.getElementById('stage'), top = document.getElementById('top');
        quake(3);
        // the string across the board snaps and its ends swing down
        const sy = Math.max(80, y - 150), Lw = W / 2 - 14;
        effect(2.2, (c, k, t) => {
          const tt = Math.max(0, t - 0.15), th = t < 0.15 ? 0 : Math.PI / 2 - (Math.PI / 2) * Math.cos(tt * 5) * Math.exp(-tt * 2.2); c.globalAlpha = k > 0.8 ? (1 - k) / 0.2 : 1;
          for (const s of [-1, 1]) { const ax = s < 0 ? 14 : W - 14, ex = ax - s * Math.cos(th) * Lw, ey = sy + Math.sin(th) * Lw;
            c.save(); shadow(c); c.strokeStyle = YARN; c.lineWidth = 2.4; c.beginPath(); c.moveTo(ax, sy); c.quadraticCurveTo((ax + ex) / 2, (sy + ey) / 2 + 14 * Math.cos(th), ex, ey); c.stroke(); c.restore(); pin(c, ax, sy, '#f7c948', 7); }
        });
        later(150, () => sfx('pop'));
        // the board of cards: one pin pops and it swings from the other, hangs, then that one goes and it all crashes down
        if (st && st.animate && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
          const r = st.getBoundingClientRect(), crumbs = (px, py, m = 14) => { for (let i = 0; i < m; i++) P({ kind: pick(['sq', 'dot']), x: px + rnd(-8, 8), y: py, vx: rnd(-2.5, 2.5), vy: rnd(-3, 0.5), c: pick(['#8a5a2b', '#a8743f', '#6b4520', '#c48a4e']), s: rnd(1.5, 3.2), g: 0.3, decay: 0.02, flat: true }); };
          st.style.pointerEvents = 'none'; st.style.transformOrigin = '10% 3%'; top.style.transformOrigin = '0 50%';
          const o = (v) => v / D, F = (offset, tf, op = 1, easing) => ({ offset, transform: tf, opacity: op, ...(easing ? { easing } : {}) });
          st.animate([
            F(0, 'none'), F(o(700), 'none', 1, 'cubic-bezier(.3,1.6,.5,1)'), F(o(1000), 'rotate(10deg)'), F(o(1180), 'rotate(6.5deg)'), F(o(1350), 'rotate(8.5deg)'), F(o(1550), 'rotate(7.8deg)', 1, 'cubic-bezier(.55,0,1,.55)'),
            F(o(2150), 'translateY(118vh) rotate(26deg)', 1), F(o(2160), 'translateY(118vh) rotate(26deg)', 0), F(o(2700), 'translateY(-115vh)', 0), F(o(2710), 'translateY(-115vh)', 1, 'cubic-bezier(.2,.9,.3,1.12)'),
            F(1, 'none'),
          ], { duration: D });
          top.animate([F(0, 'none'), F(o(1550), 'none', 1, 'cubic-bezier(.3,1.6,.5,1)'), F(o(1800), 'rotate(5deg)'), F(o(2000), 'rotate(3deg)'), F(o(2700), 'rotate(3.5deg)', 1, 'cubic-bezier(.2,1.6,.4,1)'), F(1, 'none')], { duration: D });
          setTimeout(() => { st.style.pointerEvents = ''; st.style.transformOrigin = ''; top.style.transformOrigin = ''; }, D + 30);
          later(700, () => { sfx('pop'); crumbs(r.right - r.width * 0.1, r.top + 14); bodies([{ x: r.right - r.width * 0.1, y: r.top + 14, vx: 3, vy: -8, g: 0.4, vr: 0.3 }], 1.3, (c) => pin(c, 0, 0, '#2a6bb8', 7)); });
          later(1550, () => { sfx('pop'); crumbs(r.left + r.width * 0.1, r.top + 14); bodies([{ x: r.left + r.width * 0.1, y: r.top + 14, vx: -3, vy: -8, g: 0.4, vr: -0.3 }], 1.3, (c) => pin(c, 0, 0, '#2a6bb8', 7)); });
          later(1800, () => { sfx('pop'); crumbs(top.getBoundingClientRect().right - 20, top.getBoundingClientRect().top + 20, 8); });
          later(2100, () => { sfx('thud'); quake(3); crumbs(W / 2, H - 6, 40); });
          later(2720, () => sfx('pop'));
        }
        // a sign left swinging on the bare board, then it drops as the new board goes up
        const sw = Math.min(250, W * 0.68), sh = 120;
        effect(1.75, (c, k, t) => {
          const drop = Math.max(0, t - 0.85), ang = Math.sin(t * 4.2) * 0.22 * Math.exp(-t * 0.9) + drop * drop * 2, py = y - 70 + (t < 0.25 ? -260 * Math.pow(1 - t / 0.25, 2) : 0) + drop * drop * 3200;
          c.globalAlpha = Math.min(1, t * 6);
          c.save(); c.translate(x, py); c.rotate(ang);
          if (drop <= 0) { c.save(); shadow(c); c.strokeStyle = YARN; c.lineWidth = 2; c.beginPath(); c.moveTo(-sw * 0.36, 10); c.lineTo(0, -46); c.lineTo(sw * 0.36, 10); c.stroke(); c.restore(); pin(c, 0, -46, '#d2452f', 8); }
          paper(c, [[-sw / 2, 6], [sw / 2, 2], [sw / 2 - 4, sh], [-sw / 2 + 3, sh + 4]], '#fffaf0');
          c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = '#2a2418'; c.font = '700 58px "Shantell Sans", sans-serif'; c.fillText(`×${n}`, 0, 50);
          c.fillStyle = '#d2452f'; c.font = '700 15px "Shantell Sans", sans-serif'; c.fillText(String(name || '').toUpperCase().split('').join(' '), 0, 96);
          // crossed out in red marker
          if (t > 0.55) { const f = Math.min(1, (t - 0.55) / 0.25); c.strokeStyle = 'rgba(210,69,47,.9)'; c.lineWidth = 7; c.lineCap = 'round'; c.beginPath(); c.moveTo(-sw * 0.38, 18); c.lineTo(-sw * 0.38 + sw * 0.76 * f, 18 + 66 * f); c.stroke();
            if (t > 0.8) { const g = Math.min(1, (t - 0.8) / 0.25); c.beginPath(); c.moveTo(sw * 0.38, 18); c.lineTo(sw * 0.38 - sw * 0.76 * g, 18 + 66 * g); c.stroke(); } }
          c.restore();
        }, 1.75);
        later(2350, () => sfx('pop'));
        drain(2600);
      },
    };
  }

  return {
    // run the theme's own show for this milestone; false means the theme has none (Classic), so the caller does its own
    play(kind, power, x, y) {
      const theme = document.documentElement.dataset.theme, set = theme && S[theme];
      if (!set || !set[kind]) return false;
      set[kind].call(S, { x, y, p: power });
      return true;
    },
    // the theme's own show for a lost streak (crack 5+, glass 10+, implode 20+, ash 35+, fallen 50+); false means Classic's
    lose(kind, n, x, y, name = '') {
      const theme = document.documentElement.dataset.theme, set = theme && L[theme];
      if (!set || !set[kind]) return false;
      set[kind].call(L, { x, y, n, name });
      return true;
    },
    // instead of the card's usual exit: true if the theme does something to the card itself for this lost streak
    tear(el, kind) { const set = TEAR[document.documentElement.dataset.theme]; return !!(set && set[kind] && !matchMedia('(prefers-reduced-motion: reduce)').matches && set[kind](el)); },
    // the theme's own words for that moment, if it has them (Terminal's "Segmentation fault", Status's "System failure")
    // how long a theme's lost-streak show runs, if longer than the usual (before the explanation may open)
    lostMs(kind) { const set = L[document.documentElement.dataset.theme]; return (set && set.ms && set.ms[kind]) || 0; },
    lostName(kind) { const set = L[document.documentElement.dataset.theme]; return (set && set.names && set.names[kind]) || ''; },
    themes: Object.keys(S),
    kinds: ['comet', 'fireworks', 'lightning', 'supernova', 'galaxy', 'aurora', 'inferno', 'storm', 'meteors', 'legend'],
  };
})();
