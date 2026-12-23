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
  /* like effect, but on the clock rather than counted in frames: a phone that can't keep up drops frames instead of playing the
     show in slow motion, so it stays in step with its sounds and timers (FX drops an effect whose draw returns false) */
  const timed = (dur, draw, delay) => { let t0 = 0; FX.effect(dur * 4 + 1, (k, t) => { const now = performance.now(); t0 = t0 || now; const tw = (now - t0) / 1000; if (tw >= dur) return false; draw(FX.ctx, tw / dur, tw); }, delay); };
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

  /* ---------- a galaxy: the motion every theme's ×25 shares, each drawing the stars in its own medium ----------
     Its story, over `dur` seconds: stars fall in from far beyond the screen, swirling, and settle into spiral arms (by
     `gather`); the disc turns, its inner stars faster than its outer ones as in a real galaxy, while it slowly tips over
     towards you. With `mate` (seconds), a small companion galaxy dives in from a corner, its pull drawing tidal tails out
     of the disc, and merges with the core at that moment. From `end` the disc flings itself out past the edges of the
     screen (or with collapse, falls into its core). The disc is bigger than the screen: it's a galaxy.
     g.at(t) moves every star to time t: s.x, s.y on screen, s.a its opacity, s.z from 1 (nearest you) to -1;
     g.pt(r, ang) maps a point of the disc (r from 0 to 1) at that time to the screen; g.arm(i, n) is the middle of arm i. */
  function galaxy(x, y, o = {}) {
    const W = innerWidth, H = innerHeight;
    const { n = 420, arms = 4, R = Math.hypot(W, H) * 0.37, dur = 3, gather = 0.8, end = 2.3, tilt = [0.92, 0.56], roll = [-0.42, -0.16],
      spin = 1, wind = 2.2, mate = 0, mateN = Math.round(n * 0.22), mateAt = -0.95, collapse = false, fling = 3 } = o;
    const om = (r) => (spin * 1.1) / (0.3 + r);   // how fast the disc turns at r, in radians a second
    const twist = (r) => Math.log(1 + r * 7) * wind;   // how far round an arm has wound by r
    const star = (i, isMate) => {
      const r = Math.pow(Math.random(), 0.8), arm = i % arms, bulge = r < 0.14 || Math.random() < 0.12;
      return { i, arm, r, mate: isMate, bulge, a0: bulge ? rnd(0, TAU) : (arm / arms) * TAU + twist(r) + (Math.random() + Math.random() - 1) * 0.5 * (1.2 - r * 0.6),
        sz: Math.random(), tone: Math.random(), d: rnd(0, 0.3), rs: rnd(1.3, 2.2), sw: rnd(1.4, 3), x: -99, y: -99, a: 0, z: 0, px: -99, py: -99 };
    };
    const stars = Array.from({ length: n }, (_, i) => star(i, false)), mates = mate ? Array.from({ length: mateN }, (_, i) => star(i, true)) : [];
    const g = { x, y, R, dur, end, mate, arms, stars, mates, all: stars.concat(mates), t: 0, tl: tilt[0], phi: roll[0], mr: 9, ma: mateAt, mx: -999, my: -999, near: 0, e: 0, om, twist };
    // disc coordinates (radius r as a share of R, angle) to the screen, with the tilt and roll of the moment
    const scr = (rr, ang, cx = x, cy = y, sc = R, tl = g.tl) => { const u = Math.cos(ang) * rr * sc, v = Math.sin(ang) * rr * sc * tl, c = Math.cos(g.phi), s = Math.sin(g.phi); return [cx + u * c - v * s, cy + u * s + v * c]; };
    // the companion's pull stretches the disc along the line to it (tides), and from `end` the whole disc flies apart
    const shape = (r, ang) => {
      let rr = r;
      if (g.near) rr *= 1 + g.near * 0.55 * r * r * Math.cos(2 * (ang - g.ma));
      if (g.e) rr = collapse ? rr * (1 - eo(g.e)) : rr * (1 + g.e * g.e * fling * (0.45 + r));
      return rr;
    };
    g.pt = (r, ang) => scr(shape(r, ang), ang);
    g.arm = (i, m = 40, r0 = 0.03, r1 = 1) => Array.from({ length: m + 1 }, (_, j) => { const r = r0 + (r1 - r0) * (j / m), ang = (i / arms) * TAU + twist(r) + om(r) * g.t + g.e * 0.6; return g.pt(r, ang); });
    g.at = (t) => {
      g.t = t; const k = Math.min(1, t / dur);
      g.tl = tilt[0] + (tilt[1] - tilt[0]) * eo(k); g.phi = roll[0] + (roll[1] - roll[0]) * k;
      g.e = t > end ? Math.min(1, (t - end) / (dur - end)) : 0;
      if (mate) {
        // the companion swings in from far off along a curve and reaches the core at `mate`
        const q = Math.min(1, Math.max(0, (t - 0.45) / (mate - 0.45))), qq = q * q * (3 - 2 * q);
        g.mr = 1.6 * (1 - qq); g.ma = mateAt + qq * 2.3;
        [g.mx, g.my] = scr(g.mr, g.ma);
        g.near = t < mate ? q * q : Math.max(0.55, 1 - (t - mate) * 0.9);
      }
      const fade = 1 - Math.max(0, (t - (dur - 0.45)) / 0.45);
      for (const s of g.all) {
        s.px = s.x; s.py = s.y;
        const f = eo((t - s.d) / gather), a = Math.min(1, Math.max(0, (t - s.d) / 0.2)) * fade;
        if (!s.mate) {
          const ang = s.a0 + om(s.r) * t - (1 - f) * s.sw + g.e * 0.6, rr = s.rs + (s.r - s.rs) * f;
          [s.x, s.y] = scr(shape(rr, ang), ang); s.z = Math.sin(ang); s.a = a;
        } else {
          // the companion's own little disc, turning fast; once merged it sinks into the core
          const sink = t > mate ? Math.max(0.3, 1 - (t - mate) * 1.6) : 1, ang = s.a0 + t * 2.6;
          const [cx, cy] = t > mate ? [x, y] : [g.mx, g.my];
          [s.x, s.y] = scr(s.r * 0.2 * sink, ang, cx, cy, R, 0.7); s.z = Math.sin(ang); s.a = (t < 0.45 ? 0 : Math.min(1, (t - 0.45) / 0.3)) * fade;
        }
      }
      return g;
    };
    return g;
  }
  // a soft round glow, drawn once into a shared sheet and stamped from it (canvas shadows over hundreds of stars are far too slow
  // on a phone, and a new little canvas for every colour stalls the first frames that use it)
  const GLOW = new Map();
  let sheet = null;
  const glowSpr = (col, core = 0.18) => {
    const key = col + core; let slot = GLOW.get(key);
    if (slot === undefined) {
      if (!sheet) { sheet = document.createElement('canvas'); sheet.width = 64 * 8; sheet.height = 64 * 4; }
      if (GLOW.size >= 32) GLOW.clear();
      slot = GLOW.size; GLOW.set(key, slot);
      const g = sheet.getContext('2d'), ox = (slot % 8) * 64 + 32, oy = ((slot / 8) | 0) * 64 + 32, gr = g.createRadialGradient(ox, oy, 0, ox, oy, 32);
      gr.addColorStop(0, '#ffffff'); gr.addColorStop(core, col); gr.addColorStop(0.45, col.replace(/rgb\((.*)\)/, 'rgba($1,.35)')); gr.addColorStop(1, col.replace(/rgb\((.*)\)/, 'rgba($1,0)'));
      g.clearRect(ox - 32, oy - 32, 64, 64); g.fillStyle = gr; g.fillRect(ox - 32, oy - 32, 64, 64);
    }
    return slot;
  };
  const glowAt = (c, col, px, py, r, core) => { const n = glowSpr(col, core); c.drawImage(sheet, (n % 8) * 64, ((n / 8) | 0) * 64, 64, 64, px - r, py - r, r * 2, r * 2); };

  // many small dots or lines in a few draw calls, one per colour and (rounded) opacity: hundreds of separate fills are slow on a phone.
  // dotBatch's list holds [x, y, r, colour, opacity] (diamonds with dia: true); lineBatch's holds [x0, y0, x1, y1, width, colour, opacity]
  const groupBy = (list, key) => { const m = new Map(); for (const d of list) { const k = key(d); if (k === null) continue; let g = m.get(k); if (!g) m.set(k, (g = [])); g.push(d); } return m; };
  const dotBatch = (c, list, dia = false) => {
    for (const [k, ds] of groupBy(list, (d) => (d[4] < 0.03 ? null : d[3] + '|' + Math.round(d[4] * 6)))) {
      c.globalAlpha = +k.split('|')[1] / 6; c.fillStyle = ds[0][3]; c.beginPath();
      for (const [x, y, r] of ds) { if (dia) { c.moveTo(x, y - r); c.lineTo(x + r, y); c.lineTo(x, y + r); c.lineTo(x - r, y); c.closePath(); } else { c.moveTo(x + r, y); c.arc(x, y, r, 0, TAU); } }
      c.fill();
    }
  };
  const lineBatch = (c, list) => {
    c.lineCap = 'round';
    for (const [k, ls] of groupBy(list, (l) => (l[6] < 0.03 ? null : l[5] + '|' + Math.round(l[6] * 6) + '|' + Math.round(l[4] * 2)))) {
      const [, a, w] = k.split('|'); c.globalAlpha = +a / 6; c.lineWidth = +w / 2; c.strokeStyle = ls[0][5]; c.beginPath();
      for (const [x0, y0, x1, y1] of ls) { c.moveTo(x0, y0); c.lineTo(x1, y1); }
      c.stroke();
    }
  };
  // a short streak behind a moving star, at most `max` long (so a dropped frame doesn't draw a line across the screen)
  const tail = (s, f = 1, max = 36) => { const dx = (s.px - s.x) * f, dy = (s.py - s.y) * f, d = Math.hypot(dx, dy), m = d > max ? max / d : 1; return [s.x + dx * m, s.y + dy * m]; };
  // a band of width w0 at the start of a line to w1 at its end, as a closed shape (paper strips, poster swirls), and a line moved sideways by d
  const ribbon = (pts, w0, w1) => {
    const a = [], b = [];
    pts.forEach(([px, py], i) => { const [ax, ay] = pts[Math.max(0, i - 1)], [bx, by] = pts[Math.min(pts.length - 1, i + 1)], n = Math.atan2(by - ay, bx - ax) + Math.PI / 2, w = (w0 + (w1 - w0) * (i / (pts.length - 1 || 1))) / 2;
      a.push([px + Math.cos(n) * w, py + Math.sin(n) * w]); b.unshift([px - Math.cos(n) * w, py - Math.sin(n) * w]); });
    return a.concat(b);
  };
  const beside = (pts, d) => ribbon(pts, d * 2, d * 2).slice(0, pts.length);

  // ---------- things that move as they would in the world ----------
  const clamp01 = (k) => Math.min(1, Math.max(0, k));
  // how far something crossing the screen has got: it gathers a little speed at the start and then keeps it (easing out brakes it to a crawl)
  const cruise = (k) => { k = clamp01(k); return k < 0.2 ? (k * k) / 0.36 : (k - 0.1) / 0.9; };
  // the stretch of a line just behind a point `f` of the way along it, from there backwards: a comet's tail
  const behind = (ln, f, len, n = 18) => Array.from({ length: n + 1 }, (_, i) => at(ln, Math.max(0, f - len * (i / n))).slice(0, 2));
  /* A paper aeroplane's flight, worked out from the forces on it: lift grows with the square of its speed and bends its path, gravity
     slows it as it climbs and speeds it up as it dives, and drag wears it down. Thrown hard it loops, slowing over the top; then it
     swoops and climbs again, a little less each time, as it settles into a glide. Gives [x, y, angle] for every 1/120 s until it's off the right of the screen; `v0` is the
     throw (1 is its natural gliding speed) and `s` scales the whole flight. */
  function glider(v0, dir, s = 1) {
    const V = 190 * s, g = 560 * s, L = g / (V * V), D = L / 13, dt = 1 / 120, out = [];
    let x = -30, y = 0, v = V * v0, a = dir;   // a is the angle of climb
    for (let i = 0; i < 1200 && x < innerWidth + 40; i++) {
      out.push([x, y, -a]);
      const lift = Math.min(1, 0.12 + (i * dt / 0.34) ** 2);   // it leaves the hand nearly straight, and the air takes hold of it over the first third of a second
      a += ((L * lift * v * v - g * Math.cos(a)) / v) * dt; v = Math.max(V * 0.25, v - (g * Math.sin(a) + D * v * v) * dt);
      x += v * Math.cos(a) * dt; y -= v * Math.sin(a) * dt;
    }
    return out;
  }
  /* A bolt that strikes from (x0, y0) to (x1, y1): flat, kinked shapes, thick at the top and pointed where it lands, with forks.
     strike() shoots it down in a tenth of a second, blinks it once as lightning does, holds it and lets it fade: draw(c, shape, alpha) */
  const boltShapes = (x0, y0, x1, y1, w, forks = 2) => {
    const n = Math.max(3, Math.min(6, Math.round(Math.hypot(x1 - x0, y1 - y0) / 62))), sp = [], sd = Math.random() < 0.5 ? 1 : -1;
    for (let i = 0; i <= n; i++) { const k = i / n, j = i && i < n ? 1 : 0; sp.push([x0 + (x1 - x0) * k + j * sd * (i % 2 ? 1 : -1) * w * rnd(0.6, 1.05), y0 + (y1 - y0) * (k + j * (i % 2 ? 0.035 : -0.035))]); }
    const half = (i) => (w / 2) * (1 - (i / n) * 0.75) * (i === n ? 0 : 1), out = [[...sp.map(([px, py], i) => [px - half(i), py]), ...sp.map(([px, py], i) => [px + half(i), py]).reverse()]];
    for (let f = 0; f < forks; f++) {
      const i = 2 + f * 2; if (i >= n) break;
      const [px, py] = sp[i], d = Math.sign(px - (sp[i - 1][0] + sp[i + 1][0]) / 2) || 1, l = w * rnd(1.5, 2.2), q = w * 0.24;
      out.push([[px - q, py - q], [px + d * l * 0.55, py + l * 0.35], [px + d * l * 0.45, py + l * 0.6], [px + d * l, py + l * 1.35], [px + d * l * 0.2, py + l * 0.66], [px + d * l * 0.3, py + l * 0.46], [px - q, py + q]]);
    }
    return out;
  };
  function strike(x0, y0, x1, y1, w, dur, draw, o = {}) {
    const B = boltShapes(x0, y0, x1, y1, w, o.forks);
    timed(dur, (c, k, t) => {
      if (t > 0.13 && t < 0.18) return;
      if (t < 0.1) { c.beginPath(); c.rect(-99, y0 - 20, innerWidth + 198, (y1 - y0 + 20) * Math.max(0.2, t / 0.1)); c.clip(); }
      const a = k > 0.6 ? (1 - k) / 0.4 : 1;
      for (let i = B.length - 1; i >= 0; i--) draw(c, B[i], a);
    }, o.delay || 0);
  }
  /* A firework, as it really goes: the rocket climbs slowing down, and the stars burst out fast, are braked by the air and then sink.
     draw(c, stars, alpha, t) gets each star's place now (x, y) and a moment ago (px, py), with its index i and its own size z. */
  function firework(x, y, o, draw, rise) {
    const { n = 14, v = 230, dur = 1.35, delay = 0, up = 0.42, ring = 0, sink = 120 } = o, K = 3.4, H = innerHeight;
    const st = Array.from({ length: n }, (_, i) => ({ i, a: (i / n) * TAU + (ring ? 0 : rnd(-0.1, 0.1)), v: ring ? v : v * rnd(0.72, 1.08), z: rnd(0.7, 1.2) }));
    const put = (s, t) => { const q = (1 - Math.exp(-K * Math.max(0, t))) / K; return [x + Math.cos(s.a) * s.v * q, y + Math.sin(s.a) * s.v * q + (sink * (Math.max(0, t) - q)) / K * 2]; };
    let lit = 0;
    timed(up + dur, (c, k, t) => {
      if (t < up) { const q = 1 - Math.pow(1 - t / up, 2), q0 = 1 - Math.pow(1 - Math.max(0, t / up - 0.22), 2); if (rise) rise(c, x, H + 10 - (H + 10 - y) * q, H + 10 - (H + 10 - y) * q0, t); return; }
      if (!lit) { lit = 1; sfx('pop'); if (o.hit) o.hit(x, y); }
      const u = t - up; for (const s of st) { [s.x, s.y] = put(s, u); [s.px, s.py] = put(s, u - 0.16); }
      draw(c, st, u > dur * 0.6 ? 1 - (u - dur * 0.6) / (dur * 0.4) : 1, u);
    }, delay);
  }
  /* Meteors: each falls along a slant, speeding up, and lands on the screen. draw(c, x, y, angle, length) paints one, its tail `length`
     long behind it; hit(x, y, i) is where it lands. */
  function meteorRain(n, gap, draw, hit) {
    const W = innerWidth, H = innerHeight, slots = Array.from({ length: n }, (_, i) => (i * 0.618 + 0.2) % 1);   // spread over the width, never two in a row side by side
    slots.forEach((u, i) => {
      const x1 = W * (0.08 + 0.84 * u), y1 = H * rnd(0.56, 0.93), dx = 0.5, x0 = x1 + dx * (y1 + 50), T = 0.62, ang = Math.atan2(y1 + 50, x1 - x0); let done = 0;
      timed(T + 0.4, (c, k, t) => {
        const q = t / T; if (q >= 1) { if (!done) { done = 1; hit(x1, y1, i); } return; }
        const f = 0.7 * q + 0.3 * q * q; draw(c, x0 + (x1 - x0) * f, -50 + (y1 + 50) * f, ang, 110 * Math.min(1, q * 3), i);
      }, i * gap);
    });
  }
  // a meteor's tail: wide at the head, drawn out to a point
  const taper = (x, y, a, len, w) => { const cs = Math.cos(a), sn = Math.sin(a), b = (d, u) => [x - cs * d - sn * u, y - sn * d + cs * u]; return [b(0, -w), b(len * 0.45, -w * 0.42), b(len, 0), b(len * 0.45, w * 0.42), b(0, w)]; };

  const S = {};   // S[theme][kind]({ x, y, p }) : x, y is the number's centre, p the lap's power (1 for 5–50)
  const TEAR = {};   // TEAR[theme][kind](cardEl): a theme that takes the answered card itself for a lost streak
  const L = {};   // L[theme][kind]({ x, y, n }) : a streak of n lost (see comboBreak in app.js); L[theme].names can rename the moments

  /* ================= CLASSIC: light in the dark (only the ×25 and ×35 here; Classic's other shows are FX in app.js) ================= */
  {
    const CORE = 'rgb(255,236,200)', GOLD = 'rgb(255,201,77)', PINK = 'rgb(255,122,217)', VIOLET = 'rgb(196,156,255)', BLUE = 'rgb(92,200,255)', WHITE = 'rgb(255,255,255)';
    S.classic = {
      // ×35: a real fire. Heat rises cell by cell from the bottom of the screen, spreading and cooling unevenly as it goes (so it breaks
      // into tongues), on a small grid that's stretched smoothly over the screen: a few thousand cells, cheap even on a phone.
      inferno({ p }) {
        const W = innerWidth, H = innerHeight, q = Math.max(5, W / 80), GW = Math.ceil(W / q) + 2, GH = Math.ceil((H * 0.62) / q);
        let heat = new Float32Array(GW * GH), next = new Float32Array(GW * GH), last = -1;
        const cv = document.createElement('canvas'); cv.width = GW; cv.height = GH; const cx = cv.getContext('2d'), img = cx.createImageData(GW, GH);
        // the unevenness: smooth noise that drifts up with the flames
        const NH = 64, grain = Array.from({ length: NH * GW }, () => Math.random()), noise = new Float32Array(NH * GW);
        for (let y = 0; y < NH; y++) for (let x = 0; x < GW; x++) { let s = 0; for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) s += grain[((y + j + NH) % NH) * GW + ((x + i + GW) % GW)]; noise[y * GW + x] = clamp01((s / 25 - 0.5) * 4 + 0.5); }
        const STOPS = [[0, 60, 8, 12], [0.3, 200, 34, 18], [0.55, 255, 112, 26], [0.78, 255, 196, 70], [1, 255, 248, 214]], PAL = new Uint8ClampedArray(256 * 4);
        for (let i = 0; i < 256; i++) { const v = i / 255, j = Math.max(1, STOPS.findIndex((s) => s[0] >= v)), a = STOPS[j - 1], b = STOPS[j], f = (v - a[0]) / (b[0] - a[0]); for (let m = 0; m < 3; m++) PAL[i * 4 + m] = a[m + 1] + (b[m + 1] - a[m + 1]) * f; PAL[i * 4 + 3] = 255 * clamp01((v - 0.05) * 2.8); }
        timed(2.6, (c, k, t) => {
          const step = Math.floor(t * 60); let todo = Math.min(4, step - last); last = step;
          while (todo-- > 0) {
            const n = step - todo, src = k < 0.6 ? Math.min(1, 0.55 + t * 1.4) : Math.max(0, 1 - (k - 0.6) / 0.14);
            for (let x = 0; x < GW; x++) { const u = 0.72 + 0.28 * Math.sin(x * 0.33 + n * 0.05) * Math.sin(x * 0.13 - n * 0.037 + 2); heat[(GH - 1) * GW + x] = heat[(GH - 2) * GW + x] = src * u * rnd(0.85, 1.1); }
            for (let y = 0; y < GH - 2; y++) { const ny = ((y + n) % NH) * GW; for (let x = 0; x < GW; x++) { const l = x ? x - 1 : 0, r = x < GW - 1 ? x + 1 : x, b = (y + 1) * GW;
              next[y * GW + x] = Math.max(0, (heat[b + l] + heat[b + x] * 2 + heat[b + r] + heat[b + GW + x]) * 0.2 - (0.001 + 0.032 * noise[ny + x]) / (0.9 + 0.1 * p)); } }
            next.copyWithin((GH - 2) * GW, 0, 0); for (let x = 0; x < GW * 2; x++) next[(GH - 2) * GW + x] = heat[(GH - 2) * GW + x];
            [heat, next] = [next, heat];
          }
          for (let i = 0; i < GW * GH; i++) { const v = Math.min(255, (heat[i] * 255) | 0) * 4; img.data[i * 4] = PAL[v]; img.data[i * 4 + 1] = PAL[v + 1]; img.data[i * 4 + 2] = PAL[v + 2]; img.data[i * 4 + 3] = PAL[v + 3]; }
          cx.putImageData(img, 0, 0); c.imageSmoothingEnabled = true; c.imageSmoothingQuality = 'high'; c.drawImage(cv, -q, H - GH * q + q, GW * q, GH * q);
        });
        for (let i = 0; i < 70 * p; i++) later(rnd(150, 1700), () => P({ x: rnd(0, W), y: H - rnd(40, 200), vx: rnd(-0.6, 0.6), vy: -rnd(3, 7), g: -0.02, drag: 0.985, s: rnd(0.9, 2), decay: rnd(0.009, 0.016), cs: ['#fff1b8', '#ffc94d', '#ff7a2e', '#a83020'], glow: true, wob: rnd(0.1, 6), trail: 1.5 }));
        flash('fire'); quake(1);
      },
      // ×25: a jump through hyperspace into deep space, where a galaxy far bigger than the screen gathers out of falling stars. A second
      // galaxy dives in from the corner, pulling tidal tails out of the first, and the two cores collide in a white flash; then the
      // merged galaxy flings itself apart in streaks of light.
      galaxy({ x, y, p }) {
        const W = innerWidth, H = innerHeight, D = 3, MATE = 1.85;
        const g = galaxy(x, y, { n: 760 + p * 160, mate: MATE, dur: D, end: 2.3 });
        const col = new Map(g.all.map((s) => [s, s.mate ? pick([GOLD, WHITE, PINK]) : s.r < 0.2 ? pick([CORE, GOLD, WHITE]) : s.tone < 0.42 ? BLUE : s.tone < 0.72 ? VIOLET : s.tone < 0.9 ? PINK : WHITE]));
        const neb = g.stars.filter((s) => !s.bulge && s.r > 0.25).slice(0, 7).map((s, i) => ({ s, r: rnd(34, 58), c: [PINK, VIOLET, BLUE][i % 3] }));
        const far = Array.from({ length: 90 }, () => [rnd(0, W), rnd(0, H), rnd(0.6, 1.8), rnd(0, 6)]);
        const warp = Array.from({ length: 110 }, () => ({ a: rnd(0, TAU), r: rnd(8, 90), v: rnd(0.6, 1.4), c: pick(['#ffffff', '#bfe6ff', '#e2ccff']) }));
        timed(D, (c, k, t) => {
          g.at(t);
          c.globalCompositeOperation = 'lighter';
          c.globalAlpha = env(k, 0.2, 0.8) * 0.8; c.fillStyle = '#fff';
          for (const [fx, fy, fs, ph] of far) { const tw = 0.5 + 0.5 * Math.sin(t * 6 + ph); c.globalAlpha = env(k, 0.2, 0.8) * 0.75 * tw; c.fillRect(fx, fy, fs, fs); }
          // hyperspace: streaks of light rush out past you, then the jump drops you here
          if (t < 0.7) for (const w of warp) {
            const q = t / 0.7, r0 = w.r * Math.exp(q * 4.2 * w.v), r1 = r0 * (1.15 + q * 0.9);
            c.globalAlpha = Math.sin(Math.min(1, q * 1.05) * Math.PI) * 0.85; c.strokeStyle = w.c; c.lineWidth = 1 + q * 2; c.lineCap = 'round';
            c.beginPath(); c.moveTo(x + Math.cos(w.a) * r0, y + Math.sin(w.a) * r0); c.lineTo(x + Math.cos(w.a) * r1, y + Math.sin(w.a) * r1); c.stroke();
          }
          // nebulae along the arms
          for (const nb of neb) { if (nb.s.a <= 0) continue; c.globalAlpha = nb.s.a * 0.22; glowAt(c, nb.c, nb.s.x, nb.s.y, nb.r, 0.01); }
          // the core: a slow pulse of warm light with diffraction spikes
          const pulse = 1 + Math.sin(t * 5) * 0.08, core = Math.min(1, t / 0.6) * (1 - g.e) * (k > 0.9 ? (1 - k) / 0.1 : 1);
          c.globalAlpha = core * 0.55; glowAt(c, VIOLET, x, y, 120 * pulse, 0.02);
          c.globalAlpha = core; glowAt(c, CORE, x, y, 70 * pulse, 0.2);
          // the milky glow of each arm, under its stars
          c.lineCap = 'round'; c.lineJoin = 'round';
          for (let i = 0; i < g.arms; i++) { const pts = g.arm(i, 26, 0.06, 0.95); c.globalAlpha = Math.min(1, Math.max(0, (t - 0.35) / 0.6)) * (1 - g.e) * 0.13; c.strokeStyle = i % 2 ? '#8a6cff' : '#5cc8ff'; c.lineWidth = 22; trace(c, pts); c.stroke(); }
          // the companion's core, on its way in
          if (t > 0.45 && t < MATE) { c.globalAlpha = Math.min(1, (t - 0.45) / 0.3); glowAt(c, GOLD, g.mx, g.my, 46, 0.25); }
          // the stars: points of light, streaking as they're flung out
          const dots = [], lines = [];
          for (const s of g.all) {
            if (s.a <= 0.01) continue;
            const cl = col.get(s), sz = (0.9 + s.sz * s.sz * 3) * (1 + s.z * 0.22) * (s.r < 0.2 ? 1.25 : 1);
            if (g.e > 0.02 || t - s.d < 0.75) lines.push([...tail(s), s.x, s.y, sz * 0.7, cl, s.a]);
            if (s.sz > 0.86 || s.r < 0.08) { c.globalAlpha = s.a; glowAt(c, cl, s.x, s.y, sz * 2.4, 0.22); } else dots.push([s.x, s.y, sz * 0.75, cl, s.a]);   // only the bright ones glow
          }
          lineBatch(c, lines); dotBatch(c, dots);
          // the collision: a white flash
          if (t > MATE && t < MATE + 0.5) { const q = (t - MATE) / 0.5; c.globalAlpha = (1 - q) * 0.9; glowAt(c, WHITE, x, y, 120 + q * 420, 0.3); }
        });
        flash('deep');   // deep space falls over the screen (a CSS layer: a canvas fill this big every frame is slow on a phone)
        later(MATE * 1000, () => { flash('cosmic'); quake(2); FX.wave(x, y, '#e2ccff', Math.max(W, H) * 0.75, 1); later(120, () => FX.wave(x, y, '#ff7ad9', Math.max(W, H) * 0.6, 0.9)); });
      },
    };
  }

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
    // a folded paper dart seen from the side and a little above, nose to the right; roll tips its wings
    const plane = (c, x, y, a, s = 1.6, roll = 0) => {
      const far = [[18, 0], [-15, -10 - roll * 6], [-9, -1]], near = [[18, 0], [-17, 6 - roll * 5], [-9, -1]], keel = [[18, 0], [-9, -1], [-12, 9]];
      c.save(); c.globalCompositeOperation = 'source-over'; c.lineJoin = 'round';
      c.save(); c.translate(x + 7 * s, y + 13 * s); c.rotate(a); c.scale(s, s); c.fillStyle = 'rgba(29,39,64,.1)'; trace(c, [[18, 0], far[1], [-9, -1], near[1]], true); c.fill(); c.restore();   // its shadow on the card
      c.translate(x, y); c.rotate(a); c.scale(s, s); c.strokeStyle = NAVY; c.lineWidth = 1.25 / s;
      for (const [pts, col] of [[far, '#f3eee1'], [keel, '#d9d6cf'], [near, '#fffdf7']]) { c.fillStyle = col; trace(c, pts, true); c.fill(); c.stroke(); }
      c.restore();
    };
    S.paper = {
      // ×5: a paper aeroplane, thrown across the card. It flies as a real one does (see glider): thrown hard, it loops, hanging at the
      // top and rushing at the bottom, then settles into a long glide, leaving a pencilled dotted line that fades behind it.
      comet({ y, p }) {
        const s = Math.min(2.2, Math.max(0.82, innerWidth / 390));
        for (let n = 0; n < p; n++) later(n * 650, () => {
          const fl = glider(n % 2 ? 2 : 2.6, n % 2 ? 0.1 : -0.1, s), top = Math.min(...fl.map((q) => q[1])), y0 = Math.max(76, y - 225 * Math.min(s, 1.2)) - top, T = fl.length / 120;
          // the dotted line: a dash every 10 px along the flight, each with the moment it was passed
          const dash = []; let gone = 0;
          for (let i = 1; i < fl.length; i++) { const d = Math.hypot(fl[i][0] - fl[i - 1][0], fl[i][1] - fl[i - 1][1]); if (((gone + d) / 10 | 0) > (gone / 10 | 0)) dash.push([fl[i][0], fl[i][1] + y0, fl[i][2], i / 120]); gone += d; }
          timed(T + 1.1, (c, k, t) => {
            c.globalCompositeOperation = 'multiply'; c.strokeStyle = 'rgb(58,60,72)'; c.lineWidth = 1.4; c.lineCap = 'round';
            for (const [dx, dy, a, at0] of dash) { const age = t - at0 - 0.07; if (age < 0 || age > 1.3) continue; c.globalAlpha = 0.6 * (1 - age / 1.3); c.beginPath(); c.moveTo(dx - Math.cos(a) * 2.5, dy - Math.sin(a) * 2.5); c.lineTo(dx + Math.cos(a) * 2.5, dy + Math.sin(a) * 2.5); c.stroke(); }
            c.globalAlpha = 1; const i = Math.min(fl.length - 1, (t * 120) | 0), [px, py, a] = fl[i]; if (t < T) plane(c, px, py + y0, a, 1.5 * Math.min(s, 1.25), Math.sin(t * 2.3) * 0.35);
          });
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
          const sd = i % 2 ? -1 : 1, tx = x + (i ? sd * rnd(104, 124) : 12), ty = y + (i ? rnd(30, 60) : -52), x0 = tx + (i ? sd * -30 : 46), d = i * 0.16;
          const B = boltShapes(x0, -14, tx, ty, i ? 24 : 36, 0)[0], hat = []; for (let h = -14; h < ty + 60; h += 6) hat.push(h);
          drawn([G.jit(B.concat([B[0]]), 0.8)], { dur: 1.4, inn: 0.16, out: 0.3, delay: d, pen: ink(RED, 2.6) });
          // hatching inside the outline, scribbled down it just afterwards
          effect(1.2, (c, k) => {
            c.save(); trace(c, B, true); c.clip();
            c.globalCompositeOperation = 'multiply'; c.globalAlpha = (k > 0.7 ? (1 - k) / 0.3 : 1) * 0.75; c.strokeStyle = RED; c.lineWidth = 1.2;
            c.beginPath(); for (const h of hat.slice(0, Math.ceil(hat.length * Math.min(1, k * 4)))) { c.moveTo(Math.min(x0, tx) - 60, h - 40); c.lineTo(Math.max(x0, tx) + 60, h + 40); } c.stroke(); c.restore();
          }, d + 0.2);
          // little zap marks where it lands
          drawn([-0.5, 0.55, 1.57, 2.6, 3.6].map((a) => [[tx + Math.cos(a) * 9, ty + 4 + Math.sin(a) * 9], [tx + Math.cos(a) * 21, ty + 4 + Math.sin(a) * 21]]), { dur: 1, inn: 0.15, delay: d + 0.22, pen: ink(NAVY, 1.8) });
          later(d * 1000 + 200, () => { sfx('zap', p); flecks(tx, ty, 8); if (!i) quake(1); });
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
      // ×25: a star chart doodled right across the card and redrawn like a flip-book as it turns: inked arms, stippled stars, doodled
      // five-point stars, and "you are here" pencilled in by the number. A scribbled companion galaxy dives in, and the two collide
      // in an ink burst before the stars scatter off the page.
      galaxy({ x, y, p }) {
        const D = 3, MATE = 1.85, g = galaxy(x, y, { n: 400 + p * 80, mate: MATE, mateN: 70, dur: D, end: 2.35, fling: 2.4 });
        const bright = g.stars.filter((s) => !s.bulge && s.sz > 0.8 && s.r > 0.2).slice(0, 18), cols = [VIOLET, BLUE, VIOLET, NAVY];
        let fr = -1, wob = [];
        const arrow = mk(G.jit([[x + 98, y + 176], [x + 96, y + 130], [x + 80, y + 84], [x + 54, y + 48]], 1.2)), note = 'you are here!';
        timed(D, (c, k, t) => {
          g.at(t);
          // a flip-book: the hand's wobble is redrawn 12 times a second, so the lines boil like drawn animation
          if (Math.floor(t * 12) !== fr) { fr = Math.floor(t * 12); wob = Array.from({ length: 4 * 40 }, () => [rnd(-1.6, 1.6), rnd(-1.6, 1.6)]); }
          c.globalCompositeOperation = 'multiply'; c.lineCap = 'round'; c.lineJoin = 'round';
          const grow = eo(t / 0.9), arm = Math.min(1, t / 0.5) * (1 - g.e) * (k > 0.88 ? (1 - k) / 0.12 : 1);
          for (let i = 0; i < g.arms; i++) {
            const pts = g.arm(i, 38, 0.04, 0.05 + 0.9 * grow).map(([px, py], j) => [px + wob[i * 40 + j][0], py + wob[i * 40 + j][1]]);
            c.globalAlpha = arm * 0.9; c.strokeStyle = cols[i]; c.lineWidth = 2.4; trace(c, pts); c.stroke();
            c.globalAlpha = arm * 0.55; c.lineWidth = 1.1; trace(c, beside(pts, 5 + i % 2 * 2)); c.stroke();
          }
          // stippled stars, tapped in with the pen; flung off with little motion lines
          const dots = [], lines = [];
          for (const s of g.all) {
            if (s.a <= 0.02) continue; const cl = s.mate ? RED : s.tone < 0.5 ? NAVY : s.tone < 0.8 ? BLUE : VIOLET;
            dots.push([s.x, s.y, 0.9 + s.sz * 1.7, cl, s.a * 0.85]);
            if (g.e > 0.05) lines.push([s.x, s.y, ...tail(s, 3, 26), 1, cl, s.a * 0.85]);
          }
          c.globalCompositeOperation = 'source-over'; dotBatch(c, dots); lineBatch(c, lines); c.globalCompositeOperation = 'multiply';
          for (const s of bright) { if (s.a <= 0.02) continue; c.globalAlpha = s.a; c.strokeStyle = s.tone < 0.5 ? GOLD : RED; c.lineWidth = 1.6; trace(c, G.star(s.x, s.y, 8, 3.4, 5, t * 0.8 + s.i), true); c.stroke(); }
          // the companion: a little scribbled spiral on its way in
          if (t > 0.45 && t < MATE) { c.globalAlpha = Math.min(1, (t - 0.45) / 0.3); c.strokeStyle = RED; c.lineWidth = 1.8; trace(c, G.jit(G.spiral(g.mx, g.my, 2, 22, t * 3, 2.2, 40, 0.7), 1)); c.stroke(); }
          // "you are here!", pencilled in beside the number
          if (t > 0.85) {
            const q = t - 0.85, a = k > 0.86 ? (1 - k) / 0.14 : 1;
            c.save(); pencil(1.4)(c, sub(arrow, eo(q / 0.3)), a); c.restore();
            if (q > 0.3) { const [hx, hy] = arrow.pts[3]; c.globalAlpha = a * 0.8; c.strokeStyle = 'rgba(58,60,72,.8)'; c.lineWidth = 1.4; c.beginPath(); c.moveTo(hx + 10, hy + 2); c.lineTo(hx, hy); c.lineTo(hx + 3, hy + 11); c.stroke(); }
            c.globalAlpha = a; c.fillStyle = RED; c.font = 'italic 700 19px "Newsreader", Georgia, serif'; c.textAlign = 'left'; c.textBaseline = 'middle';
            c.fillText(note.slice(0, Math.max(0, Math.floor((q - 0.2) * 30))), Math.min(x + 62, innerWidth - c.measureText(note).width - 10), y + 194);
          }
        });
        later(MATE * 1000, () => { doodleBurst(x, y, RED, 96, 'rays'); doodleBurst(x, y, GOLD, 64, 'loops', 0.08); flecks(x, y, 26); quake(1); });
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
        const W = innerWidth, cy = Math.max(120, y - 175), cl = G.jit(G.cloud(x, cy, Math.min(270, W * 0.68)), 1.4);
        drawn([cl, G.jit(cl, 2.4)], { dur: 2.3, inn: 0.18, out: 0.2, pen: ink(NAVY, (i) => (i ? 1.2 : 2.2)) });
        for (let i = 0; i < 2 + p * 2; i++) later(380 + i * rnd(220, 340), () => {
          const sx = x + rnd(-110, 110), B = G.zig(sx, cy + 35, sx + rnd(-60, 60), y + rnd(40, 160), 4, 0.5);
          drawn([B], { dur: 0.7, inn: 0.12, out: 0.4, pen: ink(RED, 2.6) }); sfx('zap', p + 1); if (i % 2 === 0) quake(1);
        });
        for (let i = 0; i < 70 * p; i++) later(rnd(250, 2100), () => P({ x: x + rnd(-150, 150), y: cy + 35, vx: 1.2, vy: rnd(7, 10), g: 0, drag: 1, c: BLUE, s: 1.2, trail: 1.6, decay: 0.022, blend: 'multiply' }));
      },
      meteors({ p }) {
        // drops of ink flicked across the page: a round head drawn out behind, and a splat where each one lands
        const cols = Array.from({ length: 40 }, () => pick([NAVY, BLUE, RED, NAVY]));
        meteorRain(10 + p * 4, 0.14, (c, x, y, a, len, i) => {
          c.globalCompositeOperation = 'multiply'; c.globalAlpha = 0.92; c.fillStyle = cols[i % 40]; trace(c, taper(x, y, a, len * 0.62, 5.5), true); c.fill(); c.beginPath(); c.arc(x, y, 6, 0, TAU); c.fill();
        }, (bx, by, i) => {
          const col = cols[i % 40], r = rnd(9, 15), m = 26, blob = Array.from({ length: m }, (_, j) => { const a = (j / m) * TAU, s = j % 3 ? rnd(0.85, 1.05) : rnd(1.35, 2); return [Math.cos(a) * r * s, Math.sin(a) * r * s * 0.8]; });
          pop(bx, by, 1.1, (c, a) => { c.globalCompositeOperation = 'multiply'; c.globalAlpha = 0.9 * a; c.fillStyle = col; trace(c, blob, true); c.fill(); }, { inn: 0.09, from: 0.3, ease: eo, out: 0.4 });
          for (let j = 0; j < 10; j++) { const a = rnd(Math.PI, TAU), v = rnd(2, 5.5); P({ x: bx, y: by, vx: Math.cos(a) * v - 0.8, vy: Math.sin(a) * v, c: col, s: rnd(1.2, 2.8), g: 0.3, drag: 0.97, decay: 0.026, blend: 'multiply' }); }
          if (Math.random() < 0.35) sfx('thud');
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
    const sunburst = (x, y, r, col, n = 12, delay = 0, dur = 1, spin = 0.4, hub = 0.18) => effect(dur, (c, k, t) => {
      const open = k < 0.2 ? back(k / 0.2) : k > 0.7 ? 1 - eo((k - 0.7) / 0.3) : 1, R = r * Math.max(0, open), a0 = t * spin;
      if (R < 1) return;
      const wedges = [];
      for (let i = 0; i < n; i++) { const a = a0 + (i / n) * TAU, w = Math.PI / n * 0.55; wedges.push([[x + Math.cos(a - w) * R * 0.3, y + Math.sin(a - w) * R * 0.3], [x + Math.cos(a) * R, y + Math.sin(a) * R], [x + Math.cos(a + w) * R * 0.3, y + Math.sin(a + w) * R * 0.3]]); }
      for (const wg of wedges) { c.save(); c.translate(4, 4); c.fillStyle = K; trace(c, wg, true); c.fill(); c.restore(); }
      c.fillStyle = col; for (const wg of wedges) { trace(c, wg, true); c.fill(); }
      if (hub) { c.fillStyle = K; c.beginPath(); c.arc(x, y, R * hub, 0, TAU); c.fill(); }
    }, delay);
    const confetti = (n, from = 'top') => { const W = innerWidth, H = innerHeight; for (let i = 0; i < n; i++) {
      const sh = pick(['rect', 'sq', 'dot']), base = { kind: sh, c: pick(INKS.concat(YEL)), s: rnd(3, 6), rot: rnd(0, 6), vr: rnd(-0.2, 0.2), decay: rnd(0.006, 0.01), flat: true, wob: rnd(0, 6), drag: 0.985 };
      if (from === 'top') P({ ...base, x: rnd(0, W), y: rnd(-260, -10), vy: rnd(1.5, 3.5), g: 0.05 });
      else { const left = i % 2, a = left ? rnd(-1.35, -0.95) : rnd(-2.2, -1.8), v = rnd(9, 16); P({ ...base, x: left ? -5 : W + 5, y: H * 0.8, vx: Math.cos(a) * v, vy: Math.sin(a) * v, g: 0.22 }); }
    } };
    S.print = {
      // ×5: a poster comet: a red star with three flat flames streaming behind it along its curve, each on a hard black shadow
      comet({ y, p }) {
        const W = innerWidth;
        for (let n = 0; n < p; n++) later(n * 380, () => {
          const y0 = Math.max(178, y - 92) + n * 30, path = mk(Array.from({ length: 41 }, (_, i) => { const u = i / 40; return [-50 + (W + 330) * u, y0 - Math.sin(u * 2.75 + 0.1) * 96]; })); let shed = 0;
          timed(1.9, (c, k, t) => {
            const f = cruise(k), [hx, hy] = at(path, f), L = Math.min(f, 200 / path.len), flick = (i) => 1 + 0.12 * Math.sin(t * 26 + i * 2);
            [[RED, 1, 30], [ORANGE, 0.74, 21], [YEL, 0.46, 12]].forEach(([col, l, w], i) => slab(c, ribbon(behind(path, f, L * l * flick(i), 14), w, 1), col, i ? 0 : 5, i ? 0 : 2));
            slab(c, G.star(hx, hy, 25, 11, 5, t * 3.4), RED, 4, 2.5);
            if (t > shed) { shed = t + 0.05; dots(hx - 60, hy + rnd(-8, 8), 1, pick([K, RED, ORANGE]), [0.4, 1.6]); }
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
          const sd = i % 2 ? -1 : 1, tx = x + (i ? sd * rnd(108, 128) : 14), ty = y + (i ? rnd(34, 64) : -50), d = i * 0.2;
          strike(tx + (i ? -sd * 34 : 54), -20, tx, ty, i ? 34 : 50, 1.35, (c, B, a) => { c.globalAlpha = a; slab(c, B, YEL, 6, 3); }, { delay: d, forks: 1 });
          pop(tx, ty, 0.8, (c, a) => { c.globalAlpha = a; slab(c, G.star(0, 0, i ? 26 : 34, 13, 9), '#fff', 4, 2.5); }, { delay: d + 0.09, inn: 0.16, from: 0.3, out: 0.3 });
          later(d * 1000 + 100, () => { sfx('zap', p); dots(tx, ty, 22); if (!i) quake(1); });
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
      // ×25: a pulp sci-fi poster: a sunburst behind, a galaxy of flat swirling arms with hard black shadows and halftone stars, a ringed
      // planet drifting across and a rocket roaring through. A companion galaxy dives into the core and hits it in a big yellow star.
      galaxy({ x, y, p }) {
        const W = innerWidth, H = innerHeight, D = 3, MATE = 1.85, g = galaxy(x, y, { n: 260 + p * 60, mate: MATE, mateN: 50, dur: D, end: 2.35, fling: 2.6 });
        const cols = [RED, BLUE, ORANGE, GREEN], dotCol = new Map(g.all.map((s) => [s, s.mate ? RED : s.tone < 0.62 ? K : pick(INKS)]));
        const rocket = mk(G.wave(-60, W + 80, 0, 0, 1, 0, 2).map(([px], i) => [px, i ? H * 0.12 : H * 0.86]));
        timed(D, (c, k, t) => {
          g.at(t);
          const grow = eo(t / 0.8), out = (1 - g.e) * (k > 0.9 ? (1 - k) / 0.1 : 1);
          // the arms: flat swirls of poster colour, each on its hard black shadow
          if (out > 0) for (let i = 0; i < g.arms; i++) { c.globalAlpha = out; slab(c, ribbon(g.arm(i, 30, 0.05, 0.05 + 0.92 * grow), 34, 3), cols[i], 5, 2); }
          // halftone stars
          for (const s of g.all) { if (s.a <= 0.02) continue; c.globalAlpha = s.a; c.fillStyle = dotCol.get(s); c.beginPath(); c.arc(s.x, s.y, 1.3 + s.sz * 3, 0, TAU); c.fill(); }
          // the companion: a little flat swirl on its way in
          if (t > 0.45 && t < MATE) { c.globalAlpha = Math.min(1, (t - 0.45) / 0.3); slab(c, ribbon(G.spiral(g.mx, g.my, 3, 34, t * 4, 1.1, 18, 0.8), 12, 2), YEL, 3, 1.5); }
          // a ringed planet drifts across the poster
          const pq = (t - 0.3) / 2.6;
          if (pq > 0 && pq < 1) {
            const px = -50 + (W + 100) * pq, py = H * 0.74 - pq * 60;
            c.globalAlpha = 1; c.save(); c.translate(px, py); c.rotate(-0.35);
            c.strokeStyle = K; c.lineWidth = 5; c.beginPath(); c.ellipse(0, 0, 58, 15, 0, Math.PI, TAU); c.stroke();
            c.fillStyle = K; c.beginPath(); c.arc(5, 5, 32, 0, TAU); c.fill(); c.fillStyle = ORANGE; c.beginPath(); c.arc(0, 0, 32, 0, TAU); c.fill();
            c.fillStyle = RED; c.beginPath(); c.ellipse(0, 8, 30, 6, 0, 0, TAU); c.fill();
            c.strokeStyle = K; c.lineWidth = 2; c.beginPath(); c.arc(0, 0, 32, 0, TAU); c.stroke();
            c.lineWidth = 5; c.beginPath(); c.ellipse(0, 0, 58, 15, 0, 0, Math.PI); c.stroke(); c.restore();
          }
          // a rocket roars through, corner to corner, with speed lines behind it
          const rq = (t - 0.75) / 0.9;
          if (rq > 0 && rq < 1) {
            const [rx, ry, ra] = at(rocket, eo(rq));
            c.globalAlpha = 1; c.strokeStyle = K; c.lineWidth = 3; c.lineCap = 'butt';
            for (const d of [-9, 0, 9]) { c.beginPath(); c.moveTo(rx - Math.cos(ra) * 40 - Math.sin(ra) * d, ry - Math.sin(ra) * 40 + Math.cos(ra) * d); c.lineTo(rx - Math.cos(ra) * (90 + Math.abs(d) * 3) - Math.sin(ra) * d, ry - Math.sin(ra) * (90 + Math.abs(d) * 3) + Math.cos(ra) * d); c.stroke(); }
            c.save(); c.translate(rx, ry); c.rotate(ra);
            slab(c, [[-30, -6], [-42, 0], [-30, 6]], YEL, 0, 0);
            slab(c, [[-14, -8], [-26, -18], [-24, -6]], BLUE, 3, 2); slab(c, [[-14, 8], [-26, 18], [-24, 6]], BLUE, 3, 2);
            slab(c, [[26, 0], [12, -9], [-24, -9], [-28, 0], [-24, 9], [12, 9]], '#fff', 4, 2.5);
            c.fillStyle = RED; trace(c, [[26, 0], [12, -9], [12, 9]], true); c.fill(); c.strokeStyle = K; c.lineWidth = 2; c.stroke();
            c.fillStyle = BLUE; c.beginPath(); c.arc(0, 0, 4.5, 0, TAU); c.fill(); c.stroke(); c.restore();
          }
        });
        sunburst(x, y, Math.hypot(W, H) * 0.62, YEL, 18, 0, D, 0.5, 0);
        later(MATE * 1000, () => {
          quake(2); dots(x, y, 50, K, [3, 10]); dots(x, y, 30, RED, [2, 8]);
          pop(x, y, 0.9, (c, a) => { c.globalAlpha = a; slab(c, G.star(0, 0, 120, 76, 14), YEL, 7, 3); }, { inn: 0.14, from: 0.2, out: 0.35 });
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
        const W = innerWidth, cl = G.cloud(0, 0, Math.min(300, W * 0.78)), cy = Math.max(124, y - 178);
        for (let i = 0; i < 2 + p * 2; i++) later(320 + i * rnd(270, 350), () => {
          const sd = i % 2 ? 1 : -1, sx = x + sd * rnd(84, 108), tx = x + sd * Math.min(W / 2 - 24, rnd(112, 150)), ty = y + rnd(60, 190);
          strike(sx, cy + 20, tx, ty, 28, 0.7, (c, B, a) => { c.globalAlpha = a; slab(c, B, i % 2 ? YEL : RED, 5, 2.5); });
          later(90, () => dots(tx, ty, 14)); sfx('zap', p + 1); if (i % 2 === 0) quake(1);
        });
        // heavy rain, in hard slanted strokes that all fall together
        const drops = Array.from({ length: 34 + p * 12 }, () => [rnd(-0.1, 1.15), rnd(0, 1), rnd(0.85, 1.25)]);
        timed(2.4, (c, k, t) => { const H = innerHeight, span = H - cy; c.globalAlpha = 1; c.strokeStyle = BLUE; c.lineWidth = 3; c.lineCap = 'butt'; c.beginPath();
          for (const [u, v, s] of drops) { const d = (v + t * 1.25 * s) % 1, yy = cy + d * span; if (t < d / (1.25 * s) || t > 2.4 - (1 - d) * 0.5) continue; const xx = u * W - d * 70; c.moveTo(xx, yy); c.lineTo(xx - 3.5, yy + 20); } c.stroke(); });
        pop(x, cy, 2.4, (c, a, k, t) => { c.globalAlpha = a; c.translate(Math.sin(t * 2.2) * 5, 0); slab(c, cl, '#fff', 7, 3); c.save(); trace(c, cl, true); c.clip(); c.fillStyle = K; for (let gx = -150; gx <= 150; gx += 9) for (let gy = -4; gy <= 60; gy += 9) { c.beginPath(); c.arc(gx + (((gy + 4) / 9) % 2) * 4.5, gy, Math.min(4.2, 1 + (gy + 4) * 0.1), 0, TAU); c.fill(); } c.restore(); }, { inn: 0.09, out: 0.14 });
      },
      meteors({ p }) {
        meteorRain(10 + p * 4, 0.14, (c, x, y, a, len) => {
          slab(c, taper(x, y, a, len, 13), RED, 4, 2); slab(c, taper(x, y, a, len * 0.62, 8), YEL, 0);
          slab(c, G.arc(x, y, 12, 0, TAU, 9).map(([px, py], j) => [px + (j % 2 ? 2 : -1), py]), K, 0);
        }, (bx, by, i) => {
          const r = rnd(28, 42), rot = rnd(0, 1), col = [ORANGE, YEL, RED][i % 3];
          pop(bx, by, 0.75, (c, a) => { c.globalAlpha = a; slab(c, G.star(0, 0, r, r * 0.52, 10, rot), col, 5, 2.5); slab(c, G.star(0, 0, r * 0.5, r * 0.25, 8, rot), '#fff', 0, 2); }, { inn: 0.2, from: 0.2, out: 0.35 });
          dots(bx, by, 9); if (Math.random() < 0.35) { sfx('thud'); quake(1); }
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
      // ×5: on a roll, so `sl`: the little ASCII steam train that catches you out when you mistype ls. It chugs across a character at a
      // time, its rods turning, puffing smoke that drifts back over its wagons.
      comet({ y, p }) {
        const W = innerWidth, px = Math.max(10, Math.min(13, W / 32)), CW = px * 0.6, LH = px * 1.16, T = 2.7;
        const ENG = ['      ++      _____ ', '      ||      |[_]| ', '  /---------- |   | ', ' |  =======  ||   |_', ' |___________||___|_'], ROD = ['//(O)==(O)==(O) o-o ', '//(O)--(O)--(O) o-o '];
        const CAR = (s) => [' ____________ ', ` |${' '.repeat(10)}| `, ` |${s.padStart(5 + Math.ceil(s.length / 2)).padEnd(10)}| `, ` |${' '.repeat(10)}|_`, ' |__________|_', '  (o)    (o)  '];
        const rows = ENG.concat(['']), cars = [CAR(`x${combo || 5}`), CAR('FLOW')], full = rows.map((r, i) => i < 5 ? r + cars.map((k) => k[i]).join('') : ''), len = full[0].length;
        for (let n = 0; n < p; n++) {
          const top = Math.max(100, y - 178) + n * 12, puffs = []; let puffed = -1;
          timed(T + 0.9, (c, k, t) => {
            const steps = (W + len * CW + 20) / CW, st = Math.floor(clamp01(t / T) * steps), x0 = W + 10 - st * CW;
            c.globalCompositeOperation = 'lighter'; c.font = MONO(px, 700); c.textAlign = 'left'; c.textBaseline = 'middle';
            if (t < T) {
              c.globalAlpha = 1; c.fillStyle = AMB; full.forEach((r, i) => c.fillText(r.slice(0, 20), x0, top + i * LH));
              c.fillStyle = TXT; c.fillText(ROD[(st >> 1) % 2], x0, top + 5 * LH); cars.forEach((r, j) => { c.fillStyle = [CYN, GRN][j]; r.forEach((ln, i) => c.fillText(ln, x0 + (20 + j * 14) * CW, top + i * LH)); });
              if (((st / 7) | 0) !== puffed) { puffed = (st / 7) | 0; puffs.push({ x: x0 + 6.5 * CW, y: top - LH * 0.8, t }); }
            }
            c.textAlign = 'center';
            for (const q of puffs) { const age = t - q.t; if (age > 1.1) continue; const i = Math.min(5, (age * 5.5) | 0); c.globalAlpha = (1 - age / 1.1) * 0.8; c.fillStyle = TXT; c.fillText(['(@@)', '(  @)', '( @ )', '(  )', 'O', '.'][i], q.x + age * 34, q.y - LH * Math.floor(eo(age) * 3)); }
          }, n * 0.9);
        }
        later(300, () => sfx('whoosh'));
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
      // ×25: ./galaxy runs and draws itself in ASCII, like donut.c: the whole screen becomes a grid of characters, brighter where the
      // stars are thicker, turning as the galaxy turns. The log at the top spots M31 on a collision course; it comes in, in violet,
      // and the two merge in a flare of the tube. Then the galaxy flies apart and the screen clears, line by line.
      galaxy({ x, y, p }) {
        const W = innerWidth, H = innerHeight, D = 3, MATE = 1.85, CW = 9, CH = 16, GW = Math.ceil(W / CW), GH = Math.ceil(H / CH);   // 15px Plex Mono is 9px a character
        const g = galaxy(x, y, { n: 1500 + p * 300, mate: MATE, mateN: 300, dur: D, end: 2.3 });
        const RAMP = '.,-~:;=!*#$@', den = new Float32Array(GW * GH), mate = new Uint8Array(GW * GH);
        const log = [[0, '$ ./galaxy --stars 1e11'], [0.4, '[ OK ] gravity on'], [0.8, '[ OK ] 4 spiral arms'], [1.15, '[WARN] M31 on collision course'], [1.85, '[ OK ] merged: 2e11 stars'], [2.45, '$ clear']];
        timed(D, (c, k, t) => {
          g.at(t); den.fill(0); mate.fill(0);
          for (const s of g.all) {
            if (s.a <= 0.02) continue; const gx = (s.x / CW) | 0, gy = (s.y / CH) | 0;
            if (gx < 0 || gy < 0 || gx >= GW || gy >= GH) continue; const j = gy * GW + gx; den[j] += s.a * (s.mate ? 1.6 : 1); if (s.mate) mate[j] = 1;
          }
          // the core burns brightest
          const core = Math.min(1, t / 0.6) * (1 - g.e), ccx = Math.round(x / CW - 0.5), ccy = Math.round(y / CH - 0.5);
          for (let dy = -5; dy <= 5; dy++) for (let dx = -8; dx <= 8; dx++) { const gx = ccx + dx, gy = ccy + dy; if (gx < 0 || gy < 0 || gx >= GW || gy >= GH) continue; den[gy * GW + gx] += core * 7 * Math.exp(-(dx * dx * 0.07 + dy * dy * 0.22)); }
          // `clear` wipes the screen from the top down
          const wipe = t > 2.5 ? ((t - 2.5) / 0.4) * GH : -1;
          // each row is printed as one line of text per colour (spaces where another colour goes): far fewer draws than a character at a time
          c.globalCompositeOperation = 'lighter'; c.font = MONO(15, 700); c.textAlign = 'left'; c.textBaseline = 'middle';
          const INKS = [['#c88d1c', 0.8], [AMB, 0.95], ['#fff3da', 1], [PUR, 1]], rows = INKS.map(() => new Array(GW));
          for (let gy = 0; gy < GH; gy++) {
            if (gy < wipe) continue;
            for (const r of rows) r.fill(' ');
            let any = false;
            for (let gx = 0; gx < GW; gx++) {
              const j = gy * GW + gx, d = den[j]; if (d < 0.4) continue;
              const i = Math.min(11, Math.floor(d * 2.2)); any = true;
              rows[mate[j] ? 3 : i > 9 ? 2 : i > 3 ? 1 : 0][gx] = RAMP[i];
              if (i > 8 && !mate[j]) { c.globalAlpha = 0.5; stampG(c, RAMP[i], AMB, 15, gx * CW + CW / 2, gy * CH + CH / 2, 6); }   // the core glows
            }
            if (any) INKS.forEach(([col, a], n) => { const str = rows[n].join(''); if (!str.trim()) return; c.globalAlpha = a; c.fillStyle = col; c.fillText(str, 0, gy * CH + CH / 2); });
          }
          // the program's log, typed at the top of the screen
          c.globalAlpha = k > 0.94 ? (1 - k) / 0.06 : 1; c.font = MONO(12); c.textAlign = 'left'; c.textBaseline = 'top';
          log.filter(([at]) => t > at).forEach(([at, line], i) => { c.fillStyle = line.startsWith('[WARN') ? RED : line.startsWith('$') ? TXT : GRN; c.fillText(line.slice(0, Math.floor((t - at) * 60)) + (t - at < 0.6 && Math.floor(t * 6) % 2 ? '_' : ''), 12, 64 + i * 16); });
        });
        later(MATE * 1000, () => { scan(0.6); quake(1); sprayG(x, y, 46, [AMB, PUR, TXT], ['*', '@', '#', '+', '.'], [2, 9]); });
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
          glyph({ t: 'O', size: 20, w: 700, c: AMB, x: W * rnd(0.08, 0.94) + 0.55 * (floor + 20), y: -20, vx: -sp * 0.55, vy: sp, g: 0, drag: 1, decay: 0.002, step: (q) => {
            glyph({ t: '/', size: 15, c: pick([ORG, RED, AMB]), x: q.x + 6, y: q.y - 10, vx: 0, vy: 0, g: 0, decay: 0.06 });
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
      // ×5: a comet in hairlines: a point of light on a long shallow arc, its tail a fan of fine lines that trail along the curve
      comet({ y, p }) {
        const W = innerWidth;
        for (let n = 0; n < p; n++) {
          const y0 = Math.max(172, y - 88) + n * 26, path = mk(Array.from({ length: 49 }, (_, i) => { const u = i / 48; return [-20 + (W + 260) * u, y0 - Math.sin(u * 2.6 + 0.25) * 92]; }));
          const fan = Array.from({ length: 11 }, (_, i) => ({ u: (i - 5) / 5, l: rnd(0.6, 1), col: i % 4 === 1 ? GLD : i % 4 === 3 ? ACC : TX }));
          timed(2.1, (c, k, t) => {
            const f = cruise(k), [hx, hy] = at(path, f), L = Math.min(f, 210 / path.len); c.lineCap = 'round'; c.lineWidth = 1;
            for (const s of fan) {
              const pts = behind(path, f, L * s.l, 14); let [ax, ay] = pts[0];
              for (let i = 1; i <= 14; i++) { const [bx, by] = pts[i], q = i / 14, off = s.u * 24 * Math.pow(q, 1.3) + Math.sin(q * 7 - t * 9 + s.u * 4) * 1.6 * q; c.globalAlpha = 0.85 * (1 - q) * (1 - Math.abs(s.u) * 0.35); c.strokeStyle = s.col; c.beginPath(); c.moveTo(ax, ay); c.lineTo(bx, by + off); c.stroke(); ax = bx; ay = by + off; }
            }
            c.globalAlpha = 0.16; c.fillStyle = GLD; c.beginPath(); c.arc(hx, hy, 10, 0, TAU); c.fill(); c.globalAlpha = 1; c.fillStyle = '#fff'; c.beginPath(); c.arc(hx, hy, 3.2, 0, TAU); c.fill();
          }, n * 0.35);
        }
      },
      fireworks({ x, y, p }) {
        const cols = [ACC, BLU, GRN, GLD, VIO];
        spots(3 + p, x, y).forEach(([bx, by], i) => { const col = cols[i % 5];
          firework(bx, by, { n: 26, v: rnd(210, 260), delay: i * 0.2, sink: 95 }, (c, st, a, t) => {
            c.lineCap = 'round'; c.lineWidth = 1.1; c.strokeStyle = col; c.globalAlpha = a * 0.85; c.beginPath(); for (const s of st) { c.moveTo(s.px, s.py); c.lineTo(s.x, s.y); } c.stroke();
            c.globalAlpha = a; c.fillStyle = TX; c.beginPath(); for (const s of st) { c.moveTo(s.x + 1.3 * s.z, s.y); c.arc(s.x, s.y, 1.3 * s.z, 0, TAU); } c.fill();
            if (t < 0.5) { c.globalAlpha = (1 - t / 0.5) * 0.6; c.beginPath(); c.arc(bx, by, 6 + eo(t / 0.5) * 30, 0, TAU); c.stroke(); }
          }, (c, rx, ry, r0) => { const g = c.createLinearGradient(0, ry, 0, r0 + 1); g.addColorStop(0, TX); g.addColorStop(1, 'rgba(232,232,230,0)'); c.strokeStyle = g; c.lineWidth = 1.2; c.beginPath(); c.moveTo(rx, ry); c.lineTo(rx, r0); c.stroke(); });
        });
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
      // ×25: a long exposure. Star trails wheel round the number in hairlines, filling the screen like a night sky photographed for
      // hours; then the trails bend into the arms of a galaxy and turn with it, while the exposure counts up into billions of years.
      // Quiet, no shaking.
      galaxy({ x, y, p }) {
        const W = innerWidth, H = innerHeight, D = 3, R = Math.hypot(W, H) * 0.5, n = 220 + p * 50;
        const st = Array.from({ length: n }, (_, i) => ({ r: 0.04 + Math.pow(Math.random(), 0.75) * 0.96, a0: rnd(0, TAU), arm: i % 4, j: (Math.random() + Math.random() - 1) * 0.28, col: Math.random() < 0.7 ? TX : pick([BLU, VIO, GLD, ACC, GRN]), w: rnd(0.6, 1.2) }));
        timed(D, (c, k, t) => {
          // m: 0 is the star trails, 1 the galaxy; the sky turns as one, the galaxy faster in the middle
          const m = eo(Math.max(0, (t - 0.95) / 1.05)), tl = 1 - 0.4 * m, L = 1.25 - 0.8 * m, fade = env(k, 0.06, 0.82);
          c.lineCap = 'round'; c.lineJoin = 'round';
          for (const s of st) {
            const om = 1.1 * (1 - m) + m * (0.95 / (0.28 + s.r)), base = s.a0 + m * ((s.arm / 4) * TAU + Math.log(1 + s.r * 7) * 2.2 + s.j - s.a0), rr = s.r * R * (1 - 0.15 * m);
            const t0 = Math.max(0, t - L), pts = [];
            for (let q = 0; q <= 16; q++) { const tau = t0 + (t - t0) * (q / 16), a = base + om * tau - 0.4; pts.push([x + Math.cos(a) * rr, y + Math.sin(a) * rr * tl]); }
            c.globalAlpha = fade * (0.35 + 0.5 * s.r); c.strokeStyle = s.col; c.lineWidth = s.w; trace(c, pts); c.stroke();
            const [hx, hy] = pts[16]; c.globalAlpha = fade; c.fillStyle = s.col; c.beginPath(); c.arc(hx, hy, s.w + 0.6, 0, TAU); c.fill();
          }
          // the exposure, counting up
          c.globalAlpha = fade * 0.85; c.fillStyle = DIM; c.font = '400 11px "IBM Plex Sans", sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
          c.fillText(`exposure  ${(Math.pow(k, 2.2) * 13.6).toFixed(1)} billion years`, x, Math.min(H - 70, y + 250));
        });
        ring(x, y, Math.hypot(W, H) * 0.5, BLU, 1.4, 1.9, 1, 24);
      },
      aurora({ y, p }) {
        const W = innerWidth, cols = [GRN, '#6cbdb0', BLU, '#9aa4ec', VIO].slice(0, 3 + p);
        effect(2.4, (c, k, t) => {
          const f = eo(k / 0.45), a = k > 0.75 ? (1 - k) / 0.25 : 1;
          cols.forEach((col, i) => { c.globalAlpha = a * 0.8; c.strokeStyle = col; c.lineWidth = 1.1; trace(c, G.wave(0, W * f, y - 200 + i * 12, 22 - i * 2, 260 - i * 14, t * 1.4 + i * 0.4, 80)); c.stroke(); });
        });
      },
      inferno({ p }) {
        // flames in hairlines: each a few nested outlines, swaying and licking up out of a low warm glow, with embers over them
        const W = innerWidth, H = innerHeight, n = 6 + p, fl = Array.from({ length: n }, (_, i) => ({ x: W * ((i + 0.5) / n) + rnd(-8, 8), w: (W / n) * 1.55, h: rnd(130, 235), ph: rnd(0, 6) }));
        timed(2.4, (c, k, t) => {
          const a = env(k, 0.18, 0.68), g = c.createLinearGradient(0, H, 0, H * 0.6); g.addColorStop(0, `rgba(240,120,88,${0.24 * a})`); g.addColorStop(1, 'rgba(240,120,88,0)'); c.fillStyle = g; c.fillRect(0, H * 0.6, W, H * 0.4);
          const grow = eo(k / 0.32) * (k > 0.68 ? 1 - eo((k - 0.68) / 0.32) : 1); c.lineWidth = 1.1; c.lineJoin = 'round';
          for (const f of fl) for (let j = 0; j < 4; j++) {
            const s = 1 - j * 0.22, h = f.h * grow * s * (1 + 0.09 * Math.sin(t * 7 + f.ph + j)), lean = Math.sin(t * 3.4 + f.ph + j * 0.5) * 15 * s; if (h < 5) continue;
            c.globalAlpha = 0.8 - j * 0.1; c.strokeStyle = [ACC, ACC, GLD, TX][j]; trace(c, G.flame(f.x, H + 4, f.w * s, h, lean, 1.7)); c.stroke();
          }
        });
        for (let i = 0; i < 50 * p; i++) later(rnd(200, 1700), () => P({ x: rnd(0, W), y: H - rnd(0, 120), vx: rnd(-0.3, 0.3), vy: -rnd(2, 4.5), g: -0.01, drag: 0.99, wob: rnd(0, 6), c: pick([ACC, GLD, TX]), s: rnd(0.9, 1.7), decay: rnd(0.008, 0.014) }));
      },
      storm({ x, y, p }) {
        const W = innerWidth, H = innerHeight;
        for (let i = 0; i < 3 + p; i++) later(180 + i * 440, () => {
          const sd = i % 2 ? -1 : 1, B = G.zig(x + sd * rnd(20, 90), -10, x + sd * rnd(80, 150), H * rnd(0.6, 0.74), 6, 0.36), forks = [14, 27, 38].map((j) => { const [fx, fy] = B[j + ((Math.random() * 5) | 0)], s = Math.random() < 0.5 ? -1 : 1; return G.zig(fx, fy, fx + s * rnd(35, 85), fy + rnd(50, 120), 4, 0.4); }), [ex, ey] = B[B.length - 1];
          timed(0.75, (c, k) => {
            const a = k < 0.1 ? 1 : k < 0.17 ? 0.15 : Math.pow(1 - k, 1.3) * 1.25; c.lineJoin = 'round';
            c.globalAlpha = a * 0.05; c.fillStyle = VIO; c.fillRect(0, 0, W, H);   // the sky lights up, faintly
            c.strokeStyle = VIO; c.globalAlpha = a * 0.22; c.lineWidth = 6; trace(c, B); c.stroke();
            c.strokeStyle = '#efeaff'; c.globalAlpha = Math.min(1, a); c.lineWidth = 1.7; trace(c, B); c.stroke(); c.lineWidth = 0.9; c.globalAlpha *= 0.75; for (const f of forks) { trace(c, f); c.stroke(); }
          });
          ring(ex, ey, 44, VIO, 0.9, 0.04); sfx('zap', p + 1);
        });
        // rain, and the little rings it makes where it lands
        for (let i = 0; i < 80 * p; i++) later(rnd(0, 1900), () => { const fy = H * rnd(0.72, 0.97); P({ x: rnd(-W * 0.1, W), y: -10, vx: 1.6, vy: rnd(14, 18), g: 0, drag: 1, s: 1, c: 'rgba(200,205,215,.55)', glow: false, trail: 1.7, decay: 0.005, step: (q) => { if (q.y < fy) return; if (Math.random() < 0.5) effect(0.45, (c, k) => { c.globalAlpha = (1 - k) * 0.6; c.strokeStyle = TX; c.lineWidth = 0.8; c.beginPath(); c.ellipse(q.x, fy, 2 + k * 10, 0.8 + k * 3.2, 0, 0, TAU); c.stroke(); }); return false; } }); });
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
          const path = mk(G.arc(W / 2, y - 110 + W * 0.95, W * 0.95, Math.PI * 1.14, Math.PI * 1.86, 60));
          timed(1.9, (c, k, t) => {
            const f = cruise(k / 0.92), a = k > 0.86 ? (1 - k) / 0.14 : 1, [hx, hy] = at(path, f);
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
      // ×25: a lesson on the board. The teacher chalks a galaxy as wide as the board, arm by arm, taps in the stars, rubs nebulae in
      // with a thumb, and labels it: THE MILKY WAY across the top, "you are here" pointing at the number, a ruled line for 100 000
      // light years. Then the number is ringed twice, hard, in a cloud of dust.
      galaxy({ x, y, p }) {
        const W = innerWidth, H = innerHeight, D = 3, R = Math.hypot(W, H) * 0.3, rot = -0.35, arms = 4;
        const P2 = (r, a, tl = 0.62) => { const u = Math.cos(a) * r * R, v = Math.sin(a) * r * R * tl; return [x + u * Math.cos(rot) - v * Math.sin(rot), y + u * Math.sin(rot) + v * Math.cos(rot)]; };
        const armPts = (i, d = 0) => Array.from({ length: 41 }, (_, j) => { const r = 0.05 + 0.95 * (j / 40); return P2(r + d, (i / arms) * TAU + Math.log(1 + r * 7) * 2.2); });
        const lines = [], cols = [];
        for (let i = 0; i < arms; i++) { lines.push(G.jit(armPts(i), 1.2), G.jit(armPts(i, 0.03), 1.5)); cols.push(COLS[i % 6], WH); }
        drawn(lines, { dur: 2.55, inn: 0.32, out: 0.2, stagger: 0.07, pen: chalk((i) => (i % 2 ? WH : [PNK, BLU, VIO, YEL][(i / 2) | 0]), (i) => (i % 2 ? 3 : 9), { dust: 0.3 }) });
        // stars tapped in along the arms, each with a puff of dust; then nebulae rubbed in with a thumb
        const dots = Array.from({ length: 90 + p * 20 }, (_, i) => { const r = 0.08 + Math.pow(Math.random(), 0.8) * 0.9, a = ((i % arms) / arms) * TAU + Math.log(1 + r * 7) * 2.2 + (Math.random() + Math.random() - 1) * 0.35, [dx, dy] = P2(r, a);
          return { x: dx, y: dy, t0: rnd(0.45, 1.6), s: rnd(1.4, 3.6), c: pick([WH, WH, YEL, PNK, BLU]) }; });
        const smudge = [{ x, y, r: 70, t0: 0.8, c: WH }].concat(Array.from({ length: 7 }, (_, i) => { const r = rnd(0.25, 0.75), [sx, sy] = P2(r, ((i % arms) / arms) * TAU + Math.log(1 + r * 7) * 2.2); return { x: sx, y: sy, r: rnd(30, 52), t0: 1 + i * 0.08, c: [PNK, BLU, VIO][i % 3] }; }));
        dots.forEach((d) => later(d.t0 * 1000, () => dust(d.x, d.y, 2)));
        timed(D, (c, k, t) => {
          const out = k > 0.86 ? (1 - k) / 0.14 : 1;
          for (const m of smudge) { if (t < m.t0) continue; const q = eo((t - m.t0) / 0.4); c.globalAlpha = 0.24 * q * out; const g2 = c.createRadialGradient(m.x, m.y, 0, m.x, m.y, m.r * q); g2.addColorStop(0, m.c); g2.addColorStop(1, 'rgba(0,0,0,0)'); c.fillStyle = g2; c.beginPath(); c.ellipse(m.x, m.y, m.r * q * 1.4, m.r * q * 0.8, rot, 0, TAU); c.fill(); }
          for (const d of dots) { if (t < d.t0) continue; c.globalAlpha = 0.85 * out * Math.min(1, (t - d.t0) * 10); c.fillStyle = d.c; c.beginPath(); c.arc(d.x, d.y, d.s, 0, TAU); c.fill(); c.globalAlpha *= 0.4; c.beginPath(); c.arc(d.x + 1, d.y - 1, d.s * 1.6, 0, TAU); c.fill(); }
          // the labels, written in as the lesson goes on
          c.fillStyle = WH; c.textBaseline = 'middle';
          const say = (text, tx, ty, t0, size, align = 'center') => { if (t < t0) return; c.globalAlpha = 0.9 * out; c.font = `${size}px "Patrick Hand", "Chalkboard SE", cursive`; c.textAlign = align; c.fillText(text.slice(0, Math.floor((t - t0) * 28)), align === 'left' ? Math.min(tx, W - c.measureText(text).width - 10) : tx, ty); };
          say('THE MILKY WAY', x, Math.max(84, y - 236), 0.3, 30);
          say('you are here', x + 52, y + 150, 1.0, 22, 'left');
          say('100 000 light years', x, Math.min(H - 110, y + 276), 1.3, 20);
        });
        const ty = Math.max(84, y - 236) + 20, dy = Math.min(H - 110, y + 276) + 18, L = W * 0.42;
        drawn([G.jit(seg(x - 104, ty, x + 104, ty), 1)], { dur: 2.4, inn: 0.15, out: 0.2, delay: 0.55, pen: chalk(YEL, 3.5) });
        drawn([G.jit([[x + 76, y + 134], [x + 74, y + 100], [x + 62, y + 68], [x + 48, y + 48]], 1.5), [[x + 62, y + 50], [x + 48, y + 48], [x + 50, y + 62]]], { dur: 1.85, inn: 0.2, out: 0.2, delay: 0.95, stagger: 0.15, pen: chalk(WH, 3) });
        drawn([seg(x - L, dy, x + L, dy), [[x - L + 10, dy - 7], [x - L, dy], [x - L + 10, dy + 7]], [[x + L - 10, dy - 7], [x + L, dy], [x + L - 10, dy + 7]], [[x - L, dy - 10], [x - L, dy + 10]], [[x + L, dy - 10], [x + L, dy + 10]]], { dur: 1.6, inn: 0.25, out: 0.25, delay: 1.25, stagger: 0.03, pen: chalk(BLU, 2.6) });
        // and the number, ringed twice, hard
        drawn([G.jit(G.arc(x, y - 10, 98, -2.2, -2.2 + TAU * 1.9, 90, 62, -0.06), 2)], { dur: 1.1, inn: 0.4, out: 0.25, delay: 1.85, pen: chalk(YEL, 6, { dust: 0.9 }) });
        later(2150, () => { sfx('pop'); clap(x, y - 10, 14); for (let i = 0; i < 26; i++) dust(x + rnd(-100, 100), y - 10 + rnd(-60, 60), 1, { g: 0.06 }); });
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
        const W = innerWidth, cy = Math.max(120, y - 175), cl = G.jit(G.cloud(x, cy, Math.min(270, W * 0.68)), 1.6);
        drawn([cl], { dur: 2.3, inn: 0.2, out: 0.2, pen: chalk(WH, 4.5, { close: true }) });
        for (let i = 0; i < 2 + p * 2; i++) later(400 + i * rnd(220, 340), () => {
          const sx = x + rnd(-110, 110); drawn([G.zig(sx, cy + 35, sx + rnd(-60, 60), y + rnd(40, 160), 4, 0.5)], { dur: 0.7, inn: 0.12, out: 0.4, pen: chalk(YEL, 4.5) });
          sfx('zap', p + 1); if (i % 2 === 0) quake(1);
        });
        for (let i = 0; i < 70 * p; i++) later(rnd(250, 2100), () => P({ x: x + rnd(-150, 150), y: cy + 35, vx: 1.2, vy: rnd(7, 10), g: 0, drag: 1, c: 'rgba(159,211,242,.7)', s: 1.6, trail: 1.6, decay: 0.022 }));
      },
      meteors({ p }) {
        const W = innerWidth, H = innerHeight;
        for (let i = 0; i < 9 + p * 4; i++) later(i * 150 + rnd(0, 80), () => {
          const floor = H * rnd(0.5, 0.9), sp = rnd(8, 11), col = pick([WH, ORG, YEL]), rock = chalk(col, 3, { close: true, dust: 0 }), tail = chalk(col, 2, { dust: 0 });
          const m = { x: W * rnd(0.08, 0.94) + 0.55 * (floor + 20), y: -20 };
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
      // ×5: a projectile, worked through. A ball is thrown in from the left and bounces across a datum line under gravity: its path is
      // plotted behind it, its horizontal velocity arrow never changes, and its vertical one shrinks, flips and grows.
      comet({ y, p }) {
        const W = innerWidth, T = 2.2, g = 1250, e = 0.74;
        for (let n = 0; n < p; n++) {
          const gy = Math.max(136, y - 92) + n * 14, h0 = Math.max(48, Math.min(118, gy - 104)), vx = (W + 60) / T, tb = [Math.sqrt((2 * h0) / g)], vb = [Math.sqrt(2 * g * h0)];
          // each bounce comes up at 74% of the speed it landed with; once that's next to nothing the ball just rolls
          while (tb[tb.length - 1] < T) { const v = vb[vb.length - 1] * e; if (v < 70) { vb.push(0); tb.push(Infinity); } else { vb.push(v); tb.push(tb[tb.length - 1] + (2 * v) / g); } }
          const pos = (t) => { const i = tb.findIndex((b) => t < b); if (i === 0) return [-30 + vx * t, gy - h0 + (g * t * t) / 2, g * t]; const u = t - tb[i - 1], v = vb[i]; if (!v) return [-30 + vx * t, gy, 0]; return [-30 + vx * t, gy - v * u + (g * u * u) / 2, -v + g * u]; };
          const R = 9, path = Array.from({ length: 133 }, (_, i) => { const [px, py] = pos((i / 133) * T); return [px, py - R]; }); let hits = 0;
          timed(T + 0.5, (c, k, t) => {
            const al = k > 0.84 ? (1 - k) / 0.16 : 1, d = eo(t / 0.35); c.globalAlpha = al;
            c.strokeStyle = WH; c.lineWidth = 1.4; c.beginPath(); c.moveTo(0, gy); c.lineTo(W * d, gy); c.stroke(); c.lineWidth = 0.8; c.globalAlpha = al * 0.6; c.beginPath(); for (let xx = 8; xx < W * d; xx += 12) { c.moveTo(xx, gy); c.lineTo(xx - 6, gy + 6); } c.stroke();
            c.globalAlpha = al; c.strokeStyle = CY; c.lineWidth = 1; c.setLineDash([6, 4]); trace(c, path.slice(0, Math.max(1, Math.ceil((t / T) * 133)))); c.stroke(); c.setLineDash([]);
            while (hits < tb.length && t > tb[hits]) { const [bx] = pos(tb[hits] - 1e-4); effect(0.5, (c2, q) => { c2.globalAlpha = 1 - q; c2.strokeStyle = YEL; c2.lineWidth = 1.2; c2.beginPath(); c2.ellipse(bx, gy, 6 + eo(q) * 22, 2 + eo(q) * 5, 0, 0, TAU); c2.stroke(); }); hits++; }
            if (t >= T) return;
            const [bx, by0, vy] = pos(t), by = by0 - R; c.lineWidth = 1.6; c.strokeStyle = WH; c.fillStyle = '#1b4583'; c.beginPath(); c.arc(bx, by, R, 0, TAU); c.fill(); c.stroke();
            c.lineWidth = 1; c.beginPath(); const rr = t * 9; for (const q of [rr, rr + Math.PI / 2]) { c.moveTo(bx - Math.cos(q) * R, by - Math.sin(q) * R); c.lineTo(bx + Math.cos(q) * R, by + Math.sin(q) * R); } c.stroke();
            arrow(c, bx + R + 2, by, bx + R + 32, by, YEL); if (Math.abs(vy) > 60) { const s = Math.sign(vy); arrow(c, bx, by + s * (R + 2), bx, by + s * (R + 8) + vy * 0.075, ORG); }
            c.font = 'italic 500 11px "IBM Plex Mono", monospace'; c.textAlign = 'left'; c.textBaseline = 'middle'; c.fillStyle = YEL; c.fillText('vx', bx + R + 35, by); if (Math.abs(vy) > 160) { c.fillStyle = ORG; c.fillText('vy', bx + 7, by + Math.sign(vy) * (R + 12) + vy * 0.06); }
          }, n * 0.45);
          label(W - 34, gy - h0 - 24, 'g = 9.81 m/s²', CY, 2.2, 0.25, 'right');
        }
      },
      fireworks({ x, y, p }) {
        // shells, plotted: a dashed climb with its height marked, a set-out centre, then every star's falling path drawn as a curve
        const cols = [WH, YEL, GRN, ORG, VIO];
        spots(3 + p, x, y).forEach(([bx, by], i) => {
          const col = cols[i % 5], d = i * 0.22, v = rnd(225, 275), hist = [];
          firework(bx, by, { n: 14, v, delay: d, ring: 1, sink: 150, dur: 1.45 }, (c, st, a, t) => {
            hist.push(st.map((s) => [s.x, s.y])); c.globalAlpha = a * 0.75; c.strokeStyle = CY; c.lineWidth = 1; c.setLineDash([4, 3]); c.beginPath(); for (let j = 0; j < st.length; j++) { c.moveTo(bx, by); for (const h of hist) c.lineTo(h[j][0], h[j][1]); } c.stroke(); c.setLineDash([]);
            c.globalAlpha = a; c.strokeStyle = col; c.lineWidth = 1.5; c.beginPath(); for (const s of st) { c.moveTo(s.x + 3.4, s.y); c.arc(s.x, s.y, 3.4, 0, TAU); } c.stroke();
            const r = (v / 3.4) * (1 - Math.exp(-3.4 * t)); c.globalAlpha = a * 0.6; c.lineWidth = 1; c.beginPath(); c.arc(bx, by, r * 0.55, 0, TAU); c.moveTo(bx - 9, by); c.lineTo(bx + 9, by); c.moveTo(bx, by - 9); c.lineTo(bx, by + 9); c.stroke();
          }, (c, rx, ry) => { c.strokeStyle = CY; c.lineWidth = 1; c.setLineDash([6, 4]); c.beginPath(); c.moveTo(rx, innerHeight); c.lineTo(rx, ry); c.stroke(); c.setLineDash([]); arrow(c, rx, ry + 16, rx, ry, col); });
          label(Math.min(innerWidth - 44, bx + 58), by - 58, `R${Math.round(v / 3.4)}`, CY, 1.1, d + 0.6, 'left');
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
      // ×25: drawing No. 25, GALAXY, GENERAL ARRANGEMENT. Construction circles and rays are set out with compass and ruler, four
      // logarithmic spiral arms are drafted over them, the stars are marked as crosses, a dimension is run across it and the title
      // block filled in. Then the drawing comes to life: the arms start to turn, faster and faster, the stars swirling with them,
      // and APPROVED is stamped across it.
      galaxy({ x, y, p }) {
        const W = innerWidth, H = innerHeight, D = 3, g = galaxy(x, y, { n: 120 + p * 30, R: Math.hypot(W, H) * 0.34, tilt: [1, 1], roll: [0, 0], dur: 99, end: 99, gather: 0.01, spin: 0.9 });
        const arrowHead = (c, ax, ay, d) => { trace(c, [[ax, ay], [ax - d * 9, ay - 4], [ax - d * 9, ay + 4]], true); c.fill(); };
        const R = g.R, clock = (t) => (t < 1.45 ? 0 : Math.pow(t - 1.45, 2) * 1.6);   // the drawing's own time: still while it's drafted, then turning
        [0.16, 0.34, 0.58, 0.86].forEach((f, i) => compass(x, y, R * f, i % 2 ? CY : 'rgba(191,224,255,.55)', 2.75 - i * 0.08, i * 0.08));
        drawn(Array.from({ length: 8 }, (_, i) => { const a = (i / 8) * TAU + 0.2; return [[x + Math.cos(a) * R * 0.08, y + Math.sin(a) * R * 0.08], [x + Math.cos(a) * R * 0.95, y + Math.sin(a) * R * 0.95]]; }),
          { dur: 2.6, inn: 0.18, out: 0.2, delay: 0.1, stagger: 0.03, pen: line('rgba(191,224,255,.45)', 1, [5, 4]) });
        timed(D, (c, k, t) => {
          const tt = clock(t), out = k > 0.85 ? (1 - k) / 0.15 : 1; g.at(tt);
          // the arms, drafted from the core out, then turning
          const f = eo((t - 0.45) / 0.8);
          if (f > 0) for (let i = 0; i < 4; i++) { c.globalAlpha = out; c.strokeStyle = WH; c.lineWidth = 1.8; c.lineCap = 'butt'; trace(c, g.arm(i, 56, 0.03, 0.03 + 0.97 * f)); c.stroke();
            c.globalAlpha = out * 0.6; c.strokeStyle = CY; c.lineWidth = 1; c.setLineDash([3, 4]); trace(c, beside(g.arm(i, 40, 0.06, 0.06 + 0.9 * f), 9)); c.stroke(); c.setLineDash([]); }
          // stars marked as crosses, once their arm is drawn; they leave arcs behind as it spins up
          for (const s of g.stars) {
            if (t < 0.6 + s.r * 0.8) continue; const a = Math.min(1, (t - 0.6 - s.r * 0.8) * 6) * out, z = 2.5 + s.sz * 3;
            c.globalAlpha = a; c.strokeStyle = s.tone < 0.75 ? WH : YEL; c.lineWidth = 1.1;
            c.beginPath(); c.moveTo(s.x - z, s.y); c.lineTo(s.x + z, s.y); c.moveTo(s.x, s.y - z); c.lineTo(s.x, s.y + z); c.stroke();
            if (tt > 0.05) { c.globalAlpha = a * 0.5; const r = Math.hypot(s.x - x, s.y - y), a1 = Math.atan2(s.y - y, s.x - x), sw = Math.min(1.4, g.om(s.r) * tt * 0.35); c.beginPath(); c.arc(x, y, r, a1 - sw, a1); c.stroke(); }
          }
          // labels on the arms' ends, when they're on the sheet
          c.font = '500 10px "IBM Plex Mono", monospace'; c.textAlign = 'center'; c.textBaseline = 'middle';
          if (t > 1.1) for (let i = 0; i < 4; i++) { const [lx, ly] = g.pt(0.62, (i / 4) * TAU + g.twist(0.62) + g.om(0.62) * tt); if (lx < 20 || lx > W - 20 || ly < 80 || ly > H - 80) continue; c.globalAlpha = out * Math.min(1, (t - 1.1) * 4); c.fillStyle = CY; c.fillText('ARM ' + 'ABCD'[i], lx, ly - 12); }
        });
        // a dimension across it, and the title block in the corner
        const dy = Math.min(H - 190, y + R * 0.62), L = W * 0.44;
        drawn([[[x - L, dy], [x + L, dy]], [[x - L, dy - 8], [x - L, dy + 8]], [[x + L, dy - 8], [x + L, dy + 8]]], { dur: 1.9, inn: 0.25, out: 0.2, delay: 0.9, pen: line(CY, 1) });
        label(x, dy, 'Ø 100 000 LY', YEL, 1.9, 1, 'center');   // drawn last, so on top of its gap in the line
        effect(1.9, (c, k) => { c.globalAlpha = env(k, 0.2, 0.8); c.fillStyle = '#1d4f9a'; c.fillRect(x - 50, dy - 7, 100, 14); c.strokeStyle = CY; c.fillStyle = CY; c.lineWidth = 1; arrowHead(c, x - L, dy, -1); arrowHead(c, x + L, dy, 1); }, 0.9);
        const bx = W - 200, by = H - 150, rows = ['GALAXY · GEN. ARRANGEMENT', 'SCALE 1 : 10²¹', 'DRG No. 25'];
        drawn([[[bx, by], [bx + 188, by], [bx + 188, by + 66], [bx, by + 66], [bx, by]], [[bx, by + 24], [bx + 188, by + 24]], [[bx, by + 45], [bx + 188, by + 45]]], { dur: 2.2, inn: 0.3, out: 0.2, delay: 0.6, stagger: 0.05, pen: line(WH, 1) });
        rows.forEach((r, i) => label(bx + 8, by + 12 + i * 21.5, r, i ? CY : WH, 2.1, 0.9 + i * 0.18, 'left'));
        // APPROVED
        pop(x, Math.min(H - 250, y + 150), 1.1, (c, a) => {
          c.globalAlpha = a * 0.92; c.rotate(-0.14); c.strokeStyle = GRN; c.fillStyle = GRN; c.lineWidth = 3; c.strokeRect(-110, -26, 220, 52); c.lineWidth = 1; c.strokeRect(-104, -20, 208, 40);
          c.font = '700 26px "Archivo", sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('APPROVED', 0, 1);
        }, { delay: 1.9, inn: 0.08, from: 1.8, ease: eo, out: 0.3 });
        later(1950, () => sfx('thud'));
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
      // ×5: a comet in three inks: ribbons of yellow, pink and blue stream along its curve and overprint where they cross
      comet({ y, p }) {
        const W = innerWidth;
        for (let n = 0; n < p; n++) later(n * 380, () => {
          const y0 = Math.max(180, y - 90) + n * 30, path = mk(Array.from({ length: 41 }, (_, i) => { const u = i / 40; return [-50 + (W + 340) * u, y0 - Math.sin(u * 2.7 + 0.15) * 96]; }));
          timed(1.95, (c, k, t) => {
            const f = cruise(k), [hx, hy] = at(path, f), L = Math.min(f, 230 / path.len); ink(c);
            [[YEL, -9, 26, 1], [PNK, 7, 22, 0.9], [BLU, 0, 13, 0.72]].forEach(([col, off, w, l], i) => { const pts = behind(path, f, L * l, 18).map(([px, py], j) => [px, py + off * (j / 18) * 1.6 + Math.sin(j * 0.55 - t * 13 + i * 2) * j * 0.3]); c.globalAlpha = 0.88; c.fillStyle = col; trace(c, ribbon(pts, w, 1), true); c.fill(); });
            c.globalAlpha = 0.9; c.fillStyle = YEL; c.beginPath(); c.arc(hx - 3, hy - 2, 19, 0, TAU); c.fill(); c.fillStyle = PNK; trace(c, G.star(hx, hy, 23, 12, 8, t * 3), true); c.fill(); halftone(c, hx + 3, hy + 2, 17, BLU, 6);
            for (let j = 1; j < 9; j++) { const [qx, qy] = at(path, Math.max(0, f - L * j * 0.13)); c.fillStyle = j % 2 ? BLU : PNK; c.globalAlpha = 0.8; c.beginPath(); c.arc(qx, qy + (j % 2 ? 1 : -1) * (14 + j * 2.4), 3.6 - j * 0.35, 0, TAU); c.fill(); }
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
          const sd = i % 2 ? -1 : 1, tx = x + (i ? sd * rnd(106, 126) : 14), ty = y + (i ? rnd(34, 64) : -50), d = i * 0.2;
          strike(tx + (i ? -sd * 32 : 52), -20, tx, ty, i ? 32 : 48, 1.35, (c, B, a) => {
            c.globalAlpha = a; two(c, (c2, col) => { c2.fillStyle = col; trace(c2, B, true); c2.fill(); }, [6, 4], [YEL, PNK], 0.95);
            c.globalAlpha = a * 0.9; ink(c); c.strokeStyle = BLU; c.lineWidth = 3; c.lineJoin = 'miter'; c.save(); c.translate(-3, -2); trace(c, B, true); c.stroke(); c.restore();
          }, { delay: d, forks: 1 });
          later(d * 1000 + 100, () => { sfx('zap', p); dotsP(tx, ty, 16); if (!i) quake(1); });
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
      // ×25: the drums print a galaxy. The sheet feeds through and it appears in strips, pink and blue, a little out of register, with
      // halftone nebulae and a flat yellow core. A companion galaxy prints in, in blue; as the two collide the drums slip and the inks
      // swing apart, then settle. Finally the sheet is pulled out of the machine.
      galaxy({ x, y, p }) {
        const W = innerWidth, H = innerHeight, D = 3, MATE = 1.85, g = galaxy(x, y, { n: 320 + p * 70, mate: MATE, mateN: 60, dur: D, end: 2.35, fling: 1.6 });
        const neb = g.stars.filter((s) => !s.bulge && s.r > 0.28).slice(0, 7).map((s, i) => ({ s, r: rnd(28, 44), col: i % 2 ? BLU : PNK }));
        timed(D, (c, k, t) => {
          g.at(t);
          const feed = eo(t / 0.55) * (H + 40), lift = t > 2.4 ? Math.pow((t - 2.4) / 0.6, 2) * H * 1.1 : 0;   // the sheet comes in from the top, and goes out the same way
          const slip = t > MATE ? Math.max(0, 1 - (t - MATE) / 0.45) * Math.sin((t - MATE) * 40) * 16 : 0, off = [3 + slip, 2 - slip * 0.4];
          c.save(); c.translate(0, -lift); c.beginPath(); c.rect(0, lift, W, feed); c.clip();
          ink(c); c.globalAlpha = 0.85 * (1 - g.e * 0.3); c.fillStyle = YEL; c.beginPath(); c.arc(x, y, 64 * (1 + Math.sin(t * 4) * 0.05), 0, TAU); c.fill();
          for (const nb of neb) { if (nb.s.a <= 0.02) continue; ink(c); c.globalAlpha = nb.s.a * 0.75; halftone(c, nb.s.x, nb.s.y, nb.r, nb.col, 9); }
          c.globalAlpha = 1;
          two(c, (c2, col, j) => {
            c2.fillStyle = col;
            for (const s of g.all) { if (s.a <= 0.02 || (s.mate && j === 0)) continue; c2.globalAlpha = s.a * 0.85; c2.beginPath(); c2.arc(s.x, s.y, 1.3 + s.sz * 2.8, 0, TAU); c2.fill(); }
            for (let i = 0; i < g.arms; i++) { c2.globalAlpha = 0.5 * (1 - g.e); c2.strokeStyle = col; c2.lineWidth = 7; c2.lineCap = 'round'; trace(c2, g.arm(i, 30, 0.08, 0.08 + 0.85 * eo(t / 0.9))); c2.stroke(); }
          }, off);
          c.restore();
        });
        later(MATE * 1000, () => { quake(1); dotsP(x, y, 40, [2, 9]); });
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
        const W = innerWidth, cw = Math.min(310, W * 0.8), cl = G.cloud(0, 0, cw), cy = Math.max(124, y - 176), H = innerHeight;
        const drops = Array.from({ length: 40 + p * 14 }, () => [rnd(-0.05, 1.12), rnd(0, 1), rnd(0.85, 1.2)]);
        timed(2.4, (c, k, t) => { const span = H - cy; ink(c); for (const [col, o] of [[PNK, 3], [BLU, 0]]) { c.globalAlpha = 0.75; c.strokeStyle = col; c.lineWidth = 3; c.lineCap = 'round'; c.beginPath();
          for (const [u, v, s] of drops) { const d = (v + t * 1.2 * s) % 1; if (t < d / (1.2 * s) || t > 2.4 - (1 - d) * 0.5) continue; const xx = u * W - d * 40 + o, yy = cy + 10 + d * span + o * 0.6; c.moveTo(xx, yy); c.lineTo(xx - 1.6, yy + 14); } c.stroke(); } });
        for (let i = 0; i < 2 + p * 2; i++) later(320 + i * rnd(270, 350), () => {
          const sd = i % 2 ? 1 : -1, tx = x + sd * Math.min(W / 2 - 24, rnd(112, 150)), ty = y + rnd(60, 190);
          strike(x + sd * rnd(84, 108), cy + 24, tx, ty, 28, 0.75, (c, B, a) => { c.globalAlpha = a; two(c, (c2, col) => { c2.fillStyle = col; trace(c2, B, true); c2.fill(); }, [5, 3], [YEL, PNK], 0.95); });
          later(90, () => dotsP(tx, ty, 9)); sfx('zap', p + 1); if (i % 2 === 0) quake(1);
        });
        // the cloud: flat pink under blue halftone, which thickens towards its base
        pop(x, cy, 2.4, (c, a, k, t) => {
          c.translate(Math.sin(t * 2.2) * 5, 0); ink(c); c.globalAlpha = a * 0.5; c.fillStyle = PNK; c.save(); c.translate(5, 4); trace(c, cl, true); c.fill(); c.restore();
          c.globalAlpha = a * 0.92; c.save(); trace(c, cl, true); c.clip(); c.fillStyle = BLU; c.beginPath(); for (let gx = -cw; gx <= cw; gx += 9) for (let j = -9; j <= 9; j++) { const gy = j * 8, r = Math.min(6.4, 2.6 + (gy + 60) * 0.045); c.moveTo(gx + (j & 1) * 4.5 + r, gy); c.arc(gx + (j & 1) * 4.5, gy, r, 0, TAU); } c.fill(); c.restore();
        }, { inn: 0.09, out: 0.14 });
      },
      meteors({ p }) {
        meteorRain(10 + p * 4, 0.14, (c, x, y, a, len) => {
          ink(c); c.globalAlpha = 0.9; c.fillStyle = YEL; trace(c, taper(x - 4, y - 1, a, len, 13), true); c.fill(); c.fillStyle = PNK; trace(c, taper(x + 3, y + 2, a, len * 0.78, 10), true); c.fill(); c.fillStyle = BLU; c.beginPath(); c.arc(x, y, 9, 0, TAU); c.fill();
        }, (bx, by) => {
          const r = rnd(26, 40), rot = rnd(0, 1);
          pop(bx, by, 0.85, (c, a) => { c.globalAlpha = a; two(c, (c2, col) => { c2.fillStyle = col; trace(c2, G.star(0, 0, r, r * 0.55, 11, rot), true); c2.fill(); }, [4, 3], [YEL, PNK], 0.95); c.globalAlpha = a; ink(c); halftone(c, 0, 0, r * 0.55, BLU, 6); }, { inn: 0.2, from: 0.2, out: 0.4 });
          dotsP(bx, by, 7, [1.5, 5], { g: 0.25 }); if (Math.random() < 0.35) sfx('thud');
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
          timed(2.1, (c, k) => {
            const f = cruise(k / 0.85), a = k > 0.85 ? (1 - k) / 0.15 : 1, tr = sub(path, f), [hx, hy] = at(path, f);
            c.globalAlpha = a; press(c, (c2, cl) => { c2.strokeStyle = cl; c2.lineWidth = 3; trace(c2, tr); c2.stroke(); c2.lineWidth = 1; c2.save(); c2.translate(0, 6); trace(c2, tr); c2.stroke(); c2.restore(); }, GOLD);
            press(c, (c2, cl) => { c2.fillStyle = cl; trace(c2, G.star(hx, hy, 13, 5, 8, k * 6), true); c2.fill(); }, RED);
          });
        });
      },
      fireworks({ x, y, p }) {
        // printer's flowers that open: diamonds fly out in two rings, turning with their rays, and sink as they fade
        const cols = [RED, NAVY, GOLD, GREEN];
        spots(3 + p, x, y).forEach(([bx, by], i) => {
          const col = cols[i % 4], n = 12 + (i % 2) * 2;
          firework(bx, by, { n: n * 2, v: rnd(200, 235), delay: i * 0.22, ring: 1, sink: 70, dur: 1.4 }, (c, st, a, t) => {
            c.globalAlpha = a;
            press(c, (c2, cl) => {
              c2.fillStyle = cl; c2.strokeStyle = cl; c2.lineWidth = 1.1; c2.beginPath();
              for (const s of st) { const inner = s.i % 2, m = inner ? 0.56 : 1, sx = bx + (s.x - bx) * m, sy = by + (s.y - by) * m, l = (inner ? 4.5 : 8) * (0.6 + 0.4 * eo(t / 0.3)), w = inner ? 2.2 : 3.4, cs = Math.cos(s.a), sn = Math.sin(s.a);
                c2.moveTo(sx + cs * l, sy + sn * l); c2.lineTo(sx - sn * w, sy + cs * w); c2.lineTo(sx - cs * l, sy - sn * l); c2.lineTo(sx + sn * w, sy - cs * w); c2.closePath(); }
              c2.fill(); c2.beginPath(); for (const s of st) if (s.i % 2 === 0) { const q0 = 0.3, q1 = 0.46; c2.moveTo(bx + (s.x - bx) * q0, by + (s.y - by) * q0); c2.lineTo(bx + (s.x - bx) * q1, by + (s.y - by) * q1); } c2.stroke();
              c2.beginPath(); c2.arc(bx, by + (st[0].y - by) * 0, 3.4, 0, TAU); c2.fill();
            }, col);
          }, (c, rx, ry, r0) => press(c, (c2, cl) => { c2.strokeStyle = cl; c2.fillStyle = cl; c2.lineWidth = 1.2; c2.setLineDash([1, 4]); c2.lineCap = 'round'; c2.beginPath(); c2.moveTo(rx, r0); c2.lineTo(rx, ry); c2.stroke(); c2.setLineDash([]); trace(c2, [[rx, ry - 7], [rx + 3.2, ry], [rx, ry + 7], [rx - 3.2, ry]], true); c2.fill(); }, col));
        });
      },
      lightning({ x, y, p }) {
        for (let i = 0; i < 1 + p; i++) {
          const sd = i % 2 ? -1 : 1, tx = x + (i ? sd * rnd(106, 126) : 14), ty = y + (i ? rnd(34, 64) : -50), d = i * 0.2, col = i ? NAVY : RED;
          strike(tx + (i ? -sd * 32 : 52), -20, tx, ty, i ? 30 : 46, 1.4, (c, B, a) => { c.globalAlpha = a; c.fillStyle = '#f4efe4'; trace(c, B, true); c.fill(); press(c, (c2, cl) => { c2.strokeStyle = cl; c2.lineWidth = 2; c2.lineJoin = 'miter'; trace(c2, B, true); c2.stroke(); }, col); engrave(c, B, col, 3.2); }, { delay: d, forks: 1 });
          // engraved rays where it strikes
          drawn(Array.from({ length: 11 }, (_, j) => { const a = (j / 11) * TAU + 0.2, r = j % 2 ? 24 : 34; return [[tx + Math.cos(a) * 13, ty + Math.sin(a) * 13], [tx + Math.cos(a) * r, ty + Math.sin(a) * r]]; }), { dur: 0.95, inn: 0.14, out: 0.4, delay: d + 0.1, pen: inkLine(GOLD, 1.3) });
          later(d * 1000 + 100, () => { sfx('zap', p); if (!i) quake(1); });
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
      // ×25: a plate from an old star atlas, engraved and pressed. A graduated ring turns round the number, four arms are cut in fine
      // parallel lines, stars are struck as little six-pointed engravings, and a ribbon reads VIA LACTEA. A sheen of gold leaf sweeps
      // across it, then the plate lifts off the paper.
      galaxy({ x, y, p }) {
        const W = innerWidth, H = innerHeight, D = 3, RR = Math.min(W * 0.41, H * 0.3), g = galaxy(x, y, { n: 220 + p * 50, R: RR * 1.25, tilt: [0.86, 0.72], roll: [-0.3, -0.2], dur: D, end: 99, spin: 0.7 });
        const struck = g.stars.filter((s) => !s.bulge && s.sz > 0.84).slice(0, 26), ticks = 72;
        timed(D, (c, k, t) => {
          g.at(t);
          const out = k > 0.82 ? (1 - k) / 0.18 : 1, lift = 1 + (k > 0.82 ? eo((k - 0.82) / 0.18) * 0.12 : 0), draw = eo(t / 0.9), turn = t * 0.12;
          c.translate(x, y); c.scale(lift, lift); c.translate(-x, -y); c.globalAlpha = out;
          // the graduated ring, cut as it turns
          press(c, (c2, cl) => {
            c2.strokeStyle = cl; c2.fillStyle = cl; c2.lineWidth = 1.3;
            c2.beginPath(); c2.arc(x, y, RR, -Math.PI / 2, -Math.PI / 2 + TAU * draw); c2.stroke();
            c2.beginPath(); c2.arc(x, y, RR + 12, -Math.PI / 2, -Math.PI / 2 + TAU * draw); c2.stroke();
            c2.lineWidth = 0.9; c2.beginPath();
            for (let i = 0; i < ticks * draw; i++) { const a = turn + (i / ticks) * TAU, l = i % 6 ? 5 : 12; c2.moveTo(x + Math.cos(a) * RR, y + Math.sin(a) * RR); c2.lineTo(x + Math.cos(a) * (RR + l), y + Math.sin(a) * (RR + l)); }
            c2.stroke();
            c2.font = '600 8px "Fraunces", Georgia, serif'; c2.textAlign = 'center'; c2.textBaseline = 'middle';
            for (let i = 0; i < 12 * draw; i++) { const a = turn + (i / 12) * TAU; c2.save(); c2.translate(x + Math.cos(a) * (RR + 22), y + Math.sin(a) * (RR + 22)); c2.rotate(a + Math.PI / 2); c2.fillText(String(i * 30), 0, 0); c2.restore(); }
          }, NAVY);
          // the arms, cut in three fine lines each
          const f = eo((t - 0.25) / 0.9);
          if (f > 0) for (let i = 0; i < g.arms; i++) { const mid = g.arm(i, 44, 0.05, 0.05 + 0.85 * f); press(c, (c2, cl) => { c2.strokeStyle = cl; c2.lineWidth = 0.9; for (const d of [-4, 0, 4]) { trace(c2, d ? beside(mid, d) : mid); c2.stroke(); } }, i % 2 ? NAVY : INK); }
          // stippled stars, and the bright ones struck as six-pointed engravings
          c.fillStyle = INK;
          for (const s of g.stars) { if (s.a <= 0.02) continue; c.globalAlpha = s.a * out * 0.85; c.fillRect(s.x - 0.8, s.y - 0.8, 1.6 + s.sz, 1.6 + s.sz); }
          c.globalAlpha = out;
          for (const s of struck) { if (s.a <= 0.02) continue; press(c, (c2, cl) => { c2.fillStyle = cl; trace(c2, G.star(s.x, s.y, 7, 2, 6, s.i), true); c2.fill(); }, s.tone < 0.5 ? RED : GOLD); }
          // the ribbon over the top, and the gold leaf
          const rib = Math.min(1, Math.max(0, (t - 0.55) / 0.35)), ry = Math.max(88, y - RR - 46);
          if (rib > 0) {
            c.save(); c.translate(x, ry); c.scale(back(rib), 1);
            press(c, (c2, cl) => { c2.fillStyle = cl; trace(c2, [[-118, -14], [-96, -2], [-118, 12], [-74, 12], [-74, -14]], true); c2.fill(); trace(c2, [[118, -14], [96, -2], [118, 12], [74, 12], [74, -14]], true); c2.fill(); }, '#6a232b');
            press(c, (c2, cl) => { c2.fillStyle = cl; trace(c2, [...G.wave(-86, 86, -18, 3, 172, 0, 20), ...G.wave(86, -86, 8, 3, 172, 0, 20)], true); c2.fill(); }, RED);
            c.fillStyle = '#f3e7d2'; c.font = 'italic 600 15px "Fraunces", Georgia, serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('V I A   L A C T E A', 0, -4);
            c.restore();
          }
          const sh = (t - 1.75) / 0.8;
          if (sh > 0 && sh < 1) {
            c.save(); c.beginPath(); c.arc(x, y, RR + 12, 0, TAU); c.clip();
            const gx = x - RR * 2 + sh * RR * 4, gr = c.createLinearGradient(gx - 70, y - 70, gx + 70, y + 70);
            gr.addColorStop(0, 'rgba(214,170,80,0)'); gr.addColorStop(0.5, 'rgba(232,196,110,.55)'); gr.addColorStop(1, 'rgba(214,170,80,0)');
            c.globalAlpha = out; c.fillStyle = gr; c.fillRect(x - RR - 20, y - RR - 20, RR * 2 + 40, RR * 2 + 40); c.restore();
          }
        });
        later(1750, () => sfx('thud'));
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
        const W = innerWidth, cl0 = Math.max(120, y - 175), cl = G.cloud(x, cl0, Math.min(290, W * 0.75));
        // engraved rain: fine slanted pairs of lines, all falling together
        const H = innerHeight, cy = cl0 + 15, drops = Array.from({ length: 36 + p * 12 }, () => [rnd(-0.05, 1.1), rnd(0, 1), rnd(0.85, 1.2)]);
        timed(2.4, (c, k, t) => { c.globalAlpha = 0.75; c.strokeStyle = NAVY; c.lineWidth = 1.1; c.beginPath(); for (const [u, v, s] of drops) { const d = (v + t * 1.1 * s) % 1; if (t < d / (1.1 * s) || t > 2.4 - (1 - d) * 0.5) continue; const xx = u * W - d * 40, yy = cy + d * (H - cy); c.moveTo(xx, yy); c.lineTo(xx - 2, yy + 17); c.moveTo(xx + 3, yy + 3); c.lineTo(xx + 1.6, yy + 13); } c.stroke(); });
        for (let i = 0; i < 2 + p * 2; i++) later(340 + i * rnd(270, 350), () => {
          const sd = i % 2 ? 1 : -1, tx = x + sd * Math.min(W / 2 - 24, rnd(112, 150)), ty = y + rnd(60, 190);
          strike(x + sd * rnd(84, 108), cl0 + 29, tx, ty, 26, 0.8, (c, B, a) => { c.globalAlpha = a; press(c, (c2, cl2) => { c2.fillStyle = cl2; trace(c2, B, true); c2.fill(); }, RED); engrave(c, B, 'rgba(247,242,232,.8)', 4); });
          sfx('zap', p + 1); if (i % 2 === 0) quake(1);
        });
        pop(0, 0, 2.4, (c, a) => { c.globalAlpha = a; c.fillStyle = '#f4efe4'; trace(c, cl, true); c.fill(); press(c, (c2, cl2) => { c2.strokeStyle = cl2; c2.lineWidth = 2; trace(c2, cl, true); c2.stroke(); }, NAVY); engrave(c, cl, NAVY, 4); }, { inn: 0.08, from: 1, out: 0.16 });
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
      // ×5: a fighter crosses the scanner, banking through an S on its afterburner, with a tracking bracket and its speed locked to it
      comet({ y, p }) {
        const W = innerWidth, T = 2;
        for (let n = 0; n < p; n++) {
          const y0 = Math.max(126, y - 142) + n * 34, path = mk(Array.from({ length: 61 }, (_, i) => { const u = i / 60; return [-40 + (W + 100) * u, y0 - Math.sin(u * TAU * 0.95) * 44]; }));
          timed(T + 0.45, (c, k, t) => {
            const f = t / T, h = Math.min(1, f), fade = f > 1 ? 1 - (t - T) / 0.45 : 1; c.globalCompositeOperation = 'lighter'; c.lineCap = 'round'; c.lineJoin = 'round';
            // two vapour trails off the wingtips, fading back along the path
            const L = Math.min(h, 0.52); for (const off of [-7, 7]) { const pts = behind(path, h, L, 26); for (let i = 1; i <= 26; i++) { const q = i / 26; c.globalAlpha = 0.75 * (1 - q) * fade; c.strokeStyle = off < 0 ? CY : TL; c.lineWidth = 2.4 * (1 - q) + 0.5; c.beginPath(); c.moveTo(pts[i - 1][0], pts[i - 1][1] + off); c.lineTo(pts[i][0], pts[i][1] + off); c.stroke(); } }
            if (f >= 1) return;
            const [hx, hy, a] = at(path, f), bank = Math.cos(f * TAU * 0.95 + 0.6);
            c.save(); c.translate(hx, hy); c.rotate(a);
            const fl = 20 + Math.sin(t * 60) * 5; c.globalAlpha = 0.9; c.fillStyle = CY; trace(c, [[-9, -4], [-9 - fl, 0], [-9, 4]], true); c.fill(); c.fillStyle = WH; trace(c, [[-9, -2], [-9 - fl * 0.5, 0], [-9, 2]], true); c.fill();
            c.globalCompositeOperation = 'source-over'; c.globalAlpha = 1; const w = 13 * (0.62 + 0.38 * Math.abs(bank)); const ship = [[20, 0], [2, -4], [-12, -w], [-8, -3], [-10, 0], [-8, 3], [-12, w], [2, 4]]; c.fillStyle = '#0d2a4f'; trace(c, ship, true); c.fill(); c.strokeStyle = WH; c.globalCompositeOperation = 'lighter'; glowStroke(c, 1.6); c.restore();
            if (f > 0.12) { const q = eo((f - 0.12) / 0.14), s = 118 - 58 * q; c.globalAlpha = 0.55 + 0.45 * q; brackets(c, hx, hy, s, s * 0.8, 9, q < 1 ? CY : GD);
              const right = hx < W - 130; c.globalAlpha = q; c.font = '600 11px "Chakra Petch", sans-serif'; c.textBaseline = 'middle'; c.textAlign = right ? 'left' : 'right'; c.fillStyle = GD; c.fillText(`MACH ${(4 + f * 1.4).toFixed(1)}`, hx + (right ? 38 : -38), hy - 28); }
          }, n * 0.4);
        }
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
      // ×25: a deep-space scan. A radar sweep finds a galaxy, brackets lock on to it and readouts type in beside it, while a holographic
      // disc of rings and spokes turns under its stars and MAPPING climbs to 100%. Then WARP: every star stretches into a streak flying
      // past you and the screen flares.
      galaxy({ x, y, p }) {
        const W = innerWidth, H = innerHeight, D = 3, WARP = 2.05, g = galaxy(x, y, { n: 420 + p * 90, dur: D, end: WARP, fling: 4.5, tilt: [0.7, 0.5] });
        const col = new Map(g.stars.map((s) => [s, s.r < 0.2 ? WH : s.tone < 0.45 ? CY : s.tone < 0.75 ? TL : s.tone < 0.92 ? VI : GD]));
        const reads = [[16, Math.max(84, y - 210), 'left', ['TARGET   MILKY WAY', 'STARS    2.5 × 10¹¹', 'ARMS     4']], [W - 16, Math.min(H - 190, y + 200), 'right', ['CORE     SGR A*', 'MASS     4.1M SUNS', 'RANGE    25 000 LY']]];
        timed(D, (c, k, t) => {
          g.at(t); c.globalCompositeOperation = 'lighter';
          const out = k > 0.9 ? (1 - k) / 0.1 : 1, w = t > WARP ? (t - WARP) / (D - WARP) : 0;
          // the sweep
          if (t < 1.2) { const a = t * 6.5, q = Math.min(1, t / 0.2) * (1 - Math.max(0, (t - 0.9) / 0.3)); c.globalAlpha = 0.7 * q; c.strokeStyle = CY; c.beginPath(); c.moveTo(x, y); c.lineTo(x + Math.cos(a) * H, y + Math.sin(a) * H); glowStroke(c, 1.5);
            c.globalAlpha = 0.12 * q; c.fillStyle = CY; c.beginPath(); c.moveTo(x, y); c.arc(x, y, H * 0.7, a - 0.35, a); c.closePath(); c.fill(); }
          // the holographic disc: rings and spokes under the stars
          const holo = Math.min(1, Math.max(0, (t - 0.5) / 0.4)) * (1 - w) * out;
          if (holo > 0) { c.globalAlpha = holo * 0.3; c.strokeStyle = CY;
            for (const r of [0.25, 0.5, 0.75, 1]) { trace(c, Array.from({ length: 49 }, (_, i) => g.pt(r, (i / 48) * TAU)), true); c.lineWidth = 1; c.stroke(); }
            c.globalAlpha = holo * 0.22; c.beginPath(); for (let i = 0; i < 12; i++) { const a = (i / 12) * TAU + t * 0.4, [ax, ay] = g.pt(0.08, a), [bx, by] = g.pt(1, a); c.moveTo(ax, ay); c.lineTo(bx, by); } c.stroke(); }
          // the arms, glowing, then the stars, and in the warp their streaks
          if (holo > 0) for (let i = 0; i < g.arms; i++) { c.globalAlpha = holo * 0.5; c.strokeStyle = i % 2 ? TL : CY; trace(c, g.arm(i, 30, 0.05, 0.05 + 0.9 * eo((t - 0.3) / 0.8))); glowStroke(c, 1.3); }
          const dots = [], lines = [];
          for (const s of g.stars) {
            if (s.a <= 0.02) continue; const cl = col.get(s);
            if (w > 0) { const dx = s.x - x, dy = s.y - y, L = eo(w) * 0.55; lines.push([s.x - dx * L, s.y - dy * L, s.x, s.y, 1.2 + s.sz * 1.6, cl, s.a * out]); }
            else dots.push([s.x, s.y, 1.2 + s.sz * 2, cl, s.a * out]);
          }
          dotBatch(c, dots, true); lineBatch(c, lines);
          // lock on: brackets close in on the core
          if (t > 0.75 && w < 1) { const q = eo((t - 0.75) / 0.4), bw = W * 0.9 - (W * 0.9 - 190) * q, bh = H * 0.6 - (H * 0.6 - 120) * q; c.globalAlpha = (q < 1 ? 0.6 : 1) * (1 - w) * (Math.floor(t * 8) % 2 || q < 1 ? 1 : 0.6); brackets(c, x, y - 6, bw, bh, 16, q < 1 ? CY : GD); }
          // readouts with leader lines
          c.font = '600 11px "Chakra Petch", sans-serif'; c.textBaseline = 'middle';
          reads.forEach(([rx, ry, al, lines], j) => { const t0 = 1 + j * 0.25; if (t < t0) return; c.globalAlpha = out * (1 - w); c.textAlign = al; c.fillStyle = WH;
            lines.forEach((ln, i) => c.fillText(ln.slice(0, Math.floor((t - t0 - i * 0.08) * 50)), rx, ry + i * 15));
            c.strokeStyle = CY; c.lineWidth = 1; c.beginPath(); const lx = al === 'left' ? rx + 120 : rx - 120, ly = ry + (j ? -10 : 40); c.moveTo(al === 'left' ? rx : rx, ly); c.lineTo(lx, ly); c.lineTo(x + (al === 'left' ? -60 : 60), y + (j ? 40 : -40)); c.stroke(); });
          // MAPPING …%, then WARP
          const by = Math.min(H - 130, y + 290), m = Math.min(1, Math.max(0, (t - 0.6) / 1.2));
          if (t > 0.6) { c.globalAlpha = out * (t > WARP + 0.3 ? 0 : 1); c.strokeStyle = CY; c.lineWidth = 1; c.strokeRect(x - 90, by, 180, 6); c.fillStyle = m < 1 ? CY : GD; c.fillRect(x - 89, by + 1, 178 * m, 4);
            c.textAlign = 'center'; c.fillStyle = m < 1 ? WH : GD; c.fillText(t > WARP ? '» WARP «' : m < 1 ? `MAPPING  ${Math.round(m * 100)}%` : (Math.floor(t * 8) % 2 ? 'WARP READY' : ''), x, by - 12); }
          
        });
        later(WARP * 1000, () => { slices(0.4, CY, 8); sweep(0.6); hexRing(x, y, Math.max(W, H) * 0.6, CY, 0.8); quake(1); });
      },
      aurora({ y, p }) {
        // curtains of light: rays standing on slow waves across the top of the screen, each its own height, rippling along; motes sink out of them
        const W = innerWidth, step = 8, n = Math.ceil(W / step) + 1, SETS = [[[108, 242, 194], 0, 0], [[94, 194, 255], 2.1, 46], [[176, 140, 255], 4.4, 92], [[108, 242, 194], 5.6, 130]].slice(0, 2 + p);
        const base = Math.max(210, y - 95);
        timed(2.5, (c, k, t) => {
          const a = env(k, 0.2, 0.7); c.globalCompositeOperation = 'lighter';
          SETS.forEach(([[r, g, b], ph, dy], j) => {
            const L = 190, gr = c.createLinearGradient(0, -L, 0, 0); gr.addColorStop(0, `rgba(${r},${g},${b},0)`); gr.addColorStop(0.75, `rgba(${r},${g},${b},.42)`); gr.addColorStop(0.97, `rgba(${r},${g},${b},.95)`); gr.addColorStop(1, `rgba(${r},${g},${b},0)`); c.fillStyle = gr;
            for (let i = 0; i < n; i++) {
              const xx = i * step, yy = base - 118 + dy + Math.sin(xx * 0.013 + t * 0.9 + ph) * 26 + Math.sin(xx * 0.031 - t * 1.4 + ph) * 9, lum = 0.35 + 0.65 * Math.pow(0.5 + 0.5 * Math.sin(xx * 0.045 - t * 2.6 + ph * 2 + Math.sin(xx * 0.012) * 3), 1.5), sc = 0.55 + 0.45 * Math.sin(xx * 0.021 + t * 1.1 + ph) ** 2;
              c.globalAlpha = a * lum * 0.8; c.save(); c.translate(xx, yy); c.scale(1, sc * eo(k / 0.3)); c.fillRect(0, -L, 4, L); c.restore();
            }
          });
        });
        for (let i = 0; i < 34 * p; i++) later(rnd(200, 1700), () => P({ kind: 'sq', x: rnd(0, W), y: base - rnd(0, 130), vy: rnd(0.4, 1.4), vx: rnd(-0.2, 0.2), s: rnd(2.5, 4.5), rot: 0.785, c: pick([CY, TL, VI, WH]), g: 0.01, drag: 0.99, decay: rnd(0.012, 0.02), glow: true }));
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
        meteorRain(10 + p * 5, 0.13, (c, x, y, a, len, i) => {
          const col = i % 3 ? CY : GD; c.globalCompositeOperation = 'lighter'; c.fillStyle = col; c.globalAlpha = 0.25; trace(c, taper(x, y, a, len * 1.3, 9), true); c.fill(); c.globalAlpha = 0.75; trace(c, taper(x, y, a, len, 4.5), true); c.fill(); c.globalAlpha = 1; c.fillStyle = WH; trace(c, taper(x, y, a, len * 0.5, 2.5), true); c.fill();
          c.save(); c.translate(x, y); c.rotate(Math.PI / 4 + i); c.fillRect(-4.5, -4.5, 9, 9); c.restore();
        }, (bx, by, i) => {
          const col = i % 3 ? CY : GD; hexRing(bx, by, 42, col, 0.7); hexRing(bx, by, 22, WH, 0.45); dia(bx, by, 9, [col, WH], [2, 6], { g: 0.18 });
          effect(0.35, (c, k) => { c.globalCompositeOperation = 'lighter'; c.globalAlpha = 1 - k; c.fillStyle = col; const w = 70 * (1 - k * 0.4); trace(c, [[bx - w, by], [bx, by - 2.5], [bx + w, by], [bx, by + 2.5]], true); c.fill(); });
          if (Math.random() < 0.35) { sfx('thud'); quake(1); }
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
    // the cells under the milestone or lost-streak lettering stay clear, like the text area of a game screen, so the words read
    // without a blank patch painted behind them
    const clear = () => {
      const out = [];
      for (const box of ['#mile', '#lost']) {
        const el = document.querySelector(box); if (!el || +getComputedStyle(el).opacity < 0.05) continue;
        for (const part of el.querySelectorAll(':scope > b, :scope > small, :scope > .num')) { const b = part.getBoundingClientRect(); if (b.width) out.push([b.left - 8, b.top - 4, b.right + 8, b.bottom + 4]); }
      }
      return out;
    };
    // frame(step, set, grid, k) puts pixels with set(x, y, tone) (tone 2 is the faint one); return 'invert' to flash the screen
    function lcd(dur, frame, o = {}) {
      const r = screen(), GW = Math.floor(r.width / q), GH = Math.floor(r.height / q), ox = r.left + (r.width - GW * q) / 2, oy = r.top + (r.height - GH * q) / 2;
      const g = { GW, GH, cx: Math.round(GW / 2), cy: Math.max(4, Math.min(GH - 4, Math.round((innerHeight * 0.42 - oy) / q))) };
      const fps = o.fps || 12; let last = -1, cells = [], inv = false;
      FX.effect(dur, (k, t) => {
        const step = Math.floor(t * fps);
        if (step !== last) {
          last = step; cells = []; const keep = clear();
          const set = (x, y, tone = 1) => { x = Math.round(x); y = Math.round(y); if (x < 0 || y < 0 || x >= GW || y >= GH) return;
            const px = ox + x * q, py = oy + y * q; for (const [l, tp, rr, b] of keep) if (px + q > l && px < rr && py + q > tp && py < b) return; cells.push(x, y, tone); };
          inv = frame(step, set, g, k) === 'invert';
          document.documentElement.classList.toggle('lcd-inv', inv);   // the lettering inverts with the screen (streak.css)
        }
        const c = FX.ctx; c.save(); c.beginPath(); c.rect(r.left, r.top, r.width, r.height); c.clip();
        if (inv) { c.fillStyle = INK; c.fillRect(r.left, r.top, r.width, r.height); }
        for (let i = 0; i < cells.length; i += 3) { c.fillStyle = inv ? SCREEN : cells[i + 2] === 2 ? MID : INK; c.fillRect(ox + cells[i] * q, oy + cells[i + 1] * q, q - 1, q - 1); }
        c.restore();
      }, o.delay || 0);
      later(((o.delay || 0) + dur) * 1000 + 200, () => document.documentElement.classList.remove('lcd-inv'));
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
      // ×5: on a roll, so a game of snake. It winds in from the left, eats three pellets, a block longer each time, and winds off the screen.
      comet({ p }) {
        let way = null, food = null;
        lcd(3.6, (s, set, g) => {
          const N = Math.ceil(g.GW / 3) + 1, ry = Math.round((g.cy - 11) / 3), a = Math.round(N * 0.24), b = Math.round(N * 0.5), d = Math.round(N * 0.76);
          if (!way) {
            way = []; let cx = -1, cy = ry; const go = (tx, ty) => { while (cx !== tx || cy !== ty) { cx += Math.sign(tx - cx); if (cx === tx || ty === cy) cy += cx === tx ? Math.sign(ty - cy) : 0; way.push([cx, cy]); } };
            way.push([cx, cy]); for (const [tx, ty] of [[a, ry], [a, ry - 4], [b, ry - 4], [b, ry - 1], [d, ry - 1], [d, ry - 5], [N + 20, ry - 5]]) go(tx, ty);
            food = [[a, ry - 2], [b - 2, ry - 4], [d - 3, ry - 1]].map(([fx, fy]) => [fx, fy, way.findIndex((w) => w[0] === fx && w[1] === fy)]);
          }
          const block = (bx, by, tone = 1) => { for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) set(bx * 3 + i, by * 3 + j, tone); };
          const ate = food.filter((f) => s >= f[2]).length, len = 5 + p * 2 + ate * 2;
          for (const [fx, fy, w] of food) { if (s < w) { if (s % 6 < 4) block(fx, fy); } else if (s - w < 4) burst(set, fx * 3, fy * 3, s - w + 1, 4); if (s === w) sfx('pop'); }
          for (let i = 0; i < len; i++) { const w = way[s - i], v = way[s - i - 1]; if (!w) continue; block(w[0], w[1]); if (v && i < len - 1) { const mx = (w[0] + v[0]) * 1.5, my = (w[1] + v[1]) * 1.5; if (w[1] === v[1]) { set(Math.max(w[0], v[0]) * 3 - 1, my); set(Math.max(w[0], v[0]) * 3 - 1, my + 1); } else { set(mx, Math.max(w[1], v[1]) * 3 - 1); set(mx + 1, Math.max(w[1], v[1]) * 3 - 1); } } }
        }, { fps: 17 });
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
      // ×25: a level of a handheld game. Stars scroll past as your little ship flies up the screen; a pixel galaxy swirls into being
      // round the number and the ship circles it; a second galaxy crashes in (the screen flashes inverted, twice); then the ship
      // jumps to warp as the galaxy bursts apart into pixels.
      galaxy({ p }) {
        const D = 3, MATE = 1.85, SHIP = ['..X..', '..X..', '.XXX.', 'XX+XX', 'X.X.X'];
        let g = null, sky = null;
        lcd(D, (s, set, gr, k) => {
          const t = s / 12;
          if (!g) { g = galaxy(gr.cx, gr.cy, { n: 240 + p * 60, R: gr.GW * 0.8, tilt: [0.95, 0.72], mate: MATE, mateN: 50, dur: D, end: 2.35, fling: 2.2 }); sky = Array.from({ length: 34 }, () => [Math.random() * gr.GW, Math.random() * gr.GH, Math.random() < 0.5 ? 1 : 0.5]); }
          g.at(t);
          // the starfield scrolling down, slowing as you arrive
          const sp = 3 * (1 - Math.min(1, t / 1.2)) + 0.3;
          for (const st of sky) { st[1] = (st[1] + sp * st[2]) % gr.GH; set(st[0], st[1], 2); }
          for (let i = 0; i < g.arms && t < 2.6; i++) { const pts = g.arm(i, 26, 0.1, 0.1 + 0.85 * eo(t / 0.9)); for (let j = 1; j < pts.length; j++) { const tone = j > 20 ? 2 : 1; line(set, pts[j - 1][0], pts[j - 1][1], pts[j][0], pts[j][1], tone); if (j < 16) line(set, pts[j - 1][0] + 1, pts[j - 1][1], pts[j][0] + 1, pts[j][1], tone); } }
          for (const st of g.all) if (st.a > 0.3) set(st.x, st.y, st.sz > 0.55 || st.mate ? 1 : 2);
          if (t > 0.3 && t < 2.35) { const r = 1 + (s % 4 < 2 ? 1 : 0); for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) if (i * i + j * j <= r * r + 1) set(gr.cx + i, gr.cy + j, 1); }
          // the ship: up from the bottom, round the galaxy, then off to warp
          let sx, sy;
          if (t < 0.9) { sx = gr.cx; sy = gr.GH - 4 - (gr.GH - 4 - (gr.cy + gr.GH * 0.3)) * eo(t / 0.9); }
          else if (t < 2.35) { const a = Math.PI / 2 - (t - 0.9) * 3.2; sx = gr.cx + Math.cos(a) * gr.GW * 0.36; sy = gr.cy + Math.sin(a) * gr.GH * 0.3; }
          else { const q = (t - 2.35) / 0.65; sx = gr.cx + Math.cos(Math.PI / 2 - 1.45 * 3.2) * gr.GW * 0.36; sy = gr.cy + Math.sin(Math.PI / 2 - 1.45 * 3.2) * gr.GH * 0.3 - q * q * gr.GH * 1.5; for (let i = 1; i < 12 * q; i++) set(sx, sy + 3 + i, 2); }
          sprite(set, SHIP, sx, sy, 1);
          // the crash, and the galaxy bursting apart
          if (t > 2.35) [[gr.cx, gr.cy, 9], [gr.cx - 12, gr.cy - 9, 6], [gr.cx + 12, gr.cy + 8, 6]].forEach(([bx, by, R], i) => burst(set, bx, by, s - 28 - i * 2, R));
          if ((t >= MATE && t < MATE + 0.09) || (t >= MATE + 0.17 && t < MATE + 0.26)) return 'invert';
        });
        later(MATE * 1000, () => quake(1));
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
        const rocks = Array.from({ length: 8 + p * 4 }, (_, i) => ({ t0: i * 2, u: 0.1 + 0.8 * ((i * 0.618 + 0.2) % 1), floor: rnd(0.55, 0.92) }));
        lcd(2.7, (s, set, g) => {
          for (const r of rocks) { const st = s - r.t0; if (st < 0) continue; const y = -3 + st * 4.8, fy = g.GH * r.floor, x = r.u * g.GW + (fy - y) * 0.58;
            if (y < fy) { sprite(set, ROCK, x, y, 1, 2); line(set, x + 4, y - 5, x + 9, y - 13, 2); line(set, x + 5, y - 4, x + 10, y - 12, 2); }
            else { const b = Math.floor((y - fy) / 4.8); if (b === 0 && Math.random() < 0.35) sfx('thud'); burst(set, r.u * g.GW, fy, b, 4); } }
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
          timed(2.1, (c, k, t) => {
            const f = cruise(k / 0.85), a = k > 0.85 ? (1 - k) / 0.15 : 1, [hx, hy] = at(path, f); c.globalAlpha = a;
            c.save(); shadow(c); c.strokeStyle = YARN; c.lineWidth = 2; c.lineCap = 'round'; trace(c, sub(path, f)); c.stroke(); c.restore();
            paper(c, G.star(hx, hy, 22, 10, 5, t * 4), '#f7c948');
          });
          later(800, () => confetti(W * 0.45, y - 150, 10, [1, 4], false));
        });
      },
      fireworks({ x, y, p }) {
        // cut-paper rockets on a string: each opens into a layered paper flower, throwing out strips that curl as they fall
        spots(3 + p, x, y).forEach(([bx, by], i) => {
          const col = ['#f0789a', '#5fb0dd', '#f39a3a', '#7cc36a'][i % 4], alt = PAPERS[(i + 1) % PAPERS.length], r = rnd(30, 38), cutL = (c, pts, cl) => { c.save(); c.translate(1, 3); c.fillStyle = 'rgba(50,25,0,.24)'; trace(c, pts, true); c.fill(); c.restore(); c.fillStyle = cl; trace(c, pts, true); c.fill(); c.strokeStyle = EDGE; c.lineWidth = 0.8; c.stroke(); };
          firework(bx, by, { n: 12, v: rnd(230, 275), delay: i * 0.22, sink: 130, dur: 1.5, hit: () => confetti(bx, by, 14, [2, 7], false) }, (c, st, a, t) => {
            c.globalAlpha = a;
            for (const s of st) { const an = Math.atan2(s.y - s.py, s.x - s.px), l = 11 * s.z, w = Math.sin(t * 7 + s.i) * 5, pts = [[s.x - Math.cos(an) * l * 2, s.y - Math.sin(an) * l * 2], [s.x - Math.cos(an) * l + Math.sin(an) * w, s.y - Math.sin(an) * l - Math.cos(an) * w], [s.x, s.y]]; cutL(c, ribbon(pts, 3, 7), s.i % 2 ? col : '#f7c948'); }
            const o = back(clamp01(t / 0.28)), layer = (R, rr, m, cl, d) => { if (o > 0.05) cutL(c, G.star(bx, by, R * o, rr * o, m, d + t * 0.5), cl); };
            layer(r, r * 0.66, 12, col, 0); layer(r * 0.7, r * 0.44, 10, alt, 0.4); layer(r * 0.36, r * 0.24, 8, '#f7c948', 0.8);
          }, (c, rx, ry, r0) => { c.strokeStyle = YARN; c.lineWidth = 1.6; c.beginPath(); c.moveTo(rx, r0 + 40); c.quadraticCurveTo(rx + 7, (ry + r0) / 2 + 24, rx, ry + 14); c.stroke(); cutL(c, [[rx, ry - 16], [rx + 6, ry - 5], [rx + 6, ry + 9], [rx + 11, ry + 16], [rx - 11, ry + 16], [rx - 6, ry + 9], [rx - 6, ry - 5]], col); });
        });
      },
      lightning({ x, y, p }) {
        for (let i = 0; i < 1 + p; i++) {
          const sd = i % 2 ? -1 : 1, tx = x + (i ? sd * rnd(112, 130) : 14), ty = y + (i ? rnd(56, 84) : -66), d = i * 0.2, x0 = tx + (i ? -sd * 32 : 52);
          strike(x0, -20, tx, ty, i ? 32 : 48, 1.45, (c, B, a) => { c.globalAlpha = a; paper(c, B, '#f7c948'); }, { delay: d, forks: 1 });
          popBurst(tx, ty, i ? '#ffffff' : '#f39a3a', i ? 20 : 26, d + 0.1);
          later(d * 1000 + 100, () => { sfx('zap', p); confetti(tx, ty, 12, [2, 6]); if (!i) quake(1); });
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
      // ×25: a space project on the board. Four spiral arms of cut paper swing in and are pinned at the centre, foil star stickers are
      // slapped on one by one and glitter is shaken over it all; then it catches the wind and spins like a pinwheel, faster and faster,
      // flinging the glitter off, before the arms come loose and flutter down.
      galaxy({ x, y }) {
        const W = innerWidth, H = innerHeight, D = 3, R = Math.min(Math.hypot(W, H) * 0.34, 330), arms = 4, cols = ['#5fb0dd', '#f0789a', '#7cc36a', '#f39a3a'];
        const spin = (t) => (t < 1.45 ? 0 : 0.5 * 9 * Math.pow(t - 1.45, 2));   // still, then whirling
        const armAt = (i, r, rot) => { const a = (i / arms) * TAU + Math.log(1 + r * 6) * 2 + rot; return [x + Math.cos(a) * r * R, y + Math.sin(a) * r * R * 0.8]; };
        const stickers = Array.from({ length: 20 }, (_, j) => ({ arm: j % arms, r: 0.3 + ((j / arms) | 0) * 0.13 + rnd(-0.03, 0.03), t0: 0.75 + j * 0.032, col: j % 3 ? '#f2c94c' : '#d8dde6', rot: rnd(0, 6) }));
        const fall = Array.from({ length: arms }, () => ({ vx: rnd(-1.5, 1.5), vr: rnd(-0.03, 0.03) }));
        timed(D, (c, k, t) => {
          const rot = spin(t), out = k > 0.9 ? (1 - k) / 0.1 : 1;
          for (let i = 0; i < arms; i++) {
            // each strip swings in from off to the side, and at the end comes loose and drops
            const q = back(Math.min(1, Math.max(0, (t - i * 0.1) / 0.55))), sw = (1 - q) * 1.4, drop = t > 2.4 ? t - 2.4 : 0;
            if (q <= 0) continue;
            const pts = Array.from({ length: 31 }, (_, j) => armAt(i, 0.06 + 0.92 * (j / 30), rot + sw));
            c.save(); c.globalAlpha = out; c.translate(fall[i].vx * drop * 60, drop * drop * 900); c.translate(x, y); c.rotate(fall[i].vr * drop * 60); c.translate(-x, -y);
            const strip = ribbon(pts, 30, 6); c.fillStyle = 'rgba(50,25,0,.28)'; c.save(); c.translate(1.5, 3.5); trace(c, strip, true); c.fill(); c.restore();   // a cast shadow without canvas blur, which is slow over shapes this big
            c.fillStyle = cols[i]; trace(c, strip, true); c.fill(); c.strokeStyle = EDGE; c.lineWidth = 1; c.stroke();
            for (const st of stickers) { if (st.arm !== i || t < st.t0) continue; const [sx, sy] = armAt(i, st.r, rot + sw), z = back(Math.min(1, (t - st.t0) / 0.18));
              c.save(); c.translate(sx, sy); c.scale(1.6 - 0.6 * z, 1.6 - 0.6 * z); c.rotate(st.rot + rot); c.fillStyle = st.col; trace(c, G.star(0, 0, 9, 4, 5), true); c.fill(); c.strokeStyle = 'rgba(120,80,20,.5)'; c.lineWidth = 1; c.stroke();
              c.fillStyle = 'rgba(255,255,255,.75)'; trace(c, G.star(-1.5, -1.5, 3.5, 1.4, 5), true); c.fill(); c.restore(); }
            c.restore();
          }
          if (t < 2.4) { c.globalAlpha = out; pin(c, x, y, '#d2452f', 10); }
        });
        // glitter shaken over it, then flung off as it spins
        later(1100, () => { for (let i = 0; i < 110; i++) P({ kind: 'sq', x: x + rnd(-R, R), y: rnd(-120, -10), vx: rnd(-0.5, 0.5), vy: rnd(2, 5), c: pick(['#f2c94c', '#ffffff', '#f0789a', '#bfe6f5']), s: rnd(2, 3.5), rot: rnd(0, 6), vr: rnd(-0.3, 0.3), g: 0.12, drag: 0.97, wob: rnd(0, 6), decay: rnd(0.012, 0.02), flat: true }); });
        later(1900, () => { for (let i = 0; i < 70; i++) { const a = rnd(0, TAU), r = rnd(0.2, 1) * R; P({ kind: 'sq', x: x + Math.cos(a) * r, y: y + Math.sin(a) * r * 0.8, vx: -Math.sin(a) * rnd(6, 12), vy: Math.cos(a) * rnd(6, 12) * 0.8, c: pick(['#f2c94c', '#ffffff', '#f0789a']), s: rnd(2, 3.5), rot: rnd(0, 6), vr: 0.4, g: 0.1, drag: 0.96, decay: rnd(0.015, 0.025), flat: true }); } sfx('pop'); });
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
        const W = innerWidth, cl = G.cloud(0, 0, Math.min(280, W * 0.72)), cy = Math.max(128, y - 180), H = innerHeight;
        const drops = Array.from({ length: 26 * p }, () => ({ x: x + rnd(-150, 150), t0: rnd(0.2, 1.7), v: rnd(330, 420) }));
        timed(2.6, (c, k, t) => { for (const d of drops) { const dt = t - d.t0; if (dt < 0) continue; const yy = cy + 28 + d.v * dt + 260 * dt * dt; if (yy > H + 20) continue; c.fillStyle = '#5fb0dd'; trace(c, G.flame(d.x, yy + 12, 10, 19, 0, 1.4, 12), true); c.fill(); c.strokeStyle = 'rgba(30,60,90,.45)'; c.lineWidth = 1; c.stroke(); } });
        for (let i = 0; i < 2 + p * 2; i++) later(360 + i * rnd(270, 350), () => {
          const sd = i % 2 ? 1 : -1, tx = x + sd * Math.min(W / 2 - 24, rnd(120, 150)), ty = y + rnd(80, 200);
          strike(x + sd * rnd(88, 108), cy + 24, tx, ty, 26, 0.8, (c, B, a) => { c.globalAlpha = a; paper(c, B, '#f7c948'); }); sfx('zap', p + 1); if (i % 2 === 0) quake(1);
        });
        // the cloud hangs from its pin, swinging a little
        pop(x, cy - 34, 2.6, (c, a, k, t) => { c.globalAlpha = a; c.rotate(Math.sin(t * 5) * 0.06 * Math.exp(-t * 0.8)); c.translate(0, 34); paper(c, cl, '#eef1f4'); pin(c, 0, -34, '#2a6bb8'); }, { inn: 0.08, from: 1, out: 0.16 });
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
      const theme = document.documentElement.dataset.theme || 'classic', set = S[theme];   // Classic has only its galaxy and inferno here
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
