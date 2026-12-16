'use strict';
/* Anki's scheduler, on the phone.
   A line-by-line port of Anki 26.11's card states (rslib/src/scheduler/states and answering) and of the FSRS
   crate it uses (fsrs 6.6.2, inference + model), so a card answered here gets exactly what Anki would give it:
   the same learning steps, the same FSRS memory and intervals (or the SM-2 ones when FSRS is off), the same
   leech rule, and the same "random" fuzz, which Anki seeds from the card id and its review count with ChaCha12.
   Anki computes in 32-bit floats; Math.fround keeps every step in 32 bits too.

   Not ported: filtered decks (cards are studied in their home deck here) and the load balancer, which Anki
   only applies while you study in its own window (AnkiConnect's answers never used it either). */

const Sched = (() => {
  const f = Math.fround;
  const DAY = 86400;
  const U32 = (x) => (x < 0 || !(x === x) ? 0 : x >= 4294967295 ? 4294967295 : Math.trunc(x));   // Rust `as u32`
  const rnd = (x) => Math.round(f(x));                                                                // f32::round (x ≥ 0)

  /* ---------- Rust's StdRng (ChaCha12), seeded the way rand_core's seed_from_u64 does ---------- */
  const M64 = (1n << 64n) - 1n;
  function pcg32(st) {                                             // st: [BigInt]; returns 4 bytes, little-endian
    st[0] = (st[0] * 0x5851F42D4C957F2Dn + 0xA17654E46FBE17F3n) & M64;
    const s = st[0];
    const xorshifted = Number((((s >> 18n) ^ s) >> 27n) & 0xFFFFFFFFn) >>> 0;
    const rot = Number(s >> 59n);
    return ((xorshifted >>> rot) | (xorshifted << ((32 - rot) & 31))) >>> 0;
  }
  function chachaBlock(key, counter) {
    const s = new Uint32Array(16);
    s[0] = 0x61707865; s[1] = 0x3320646e; s[2] = 0x79622d32; s[3] = 0x6b206574;
    for (let i = 0; i < 8; i++) s[4 + i] = key[i];
    s[12] = counter >>> 0; s[13] = Math.floor(counter / 4294967296) >>> 0; s[14] = 0; s[15] = 0;
    const x = Uint32Array.from(s);
    const rotl = (v, n) => (v << n) | (v >>> (32 - n));
    const qr = (a, b, c, d) => {
      x[a] = (x[a] + x[b]) >>> 0; x[d] = rotl(x[d] ^ x[a], 16) >>> 0;
      x[c] = (x[c] + x[d]) >>> 0; x[b] = rotl(x[b] ^ x[c], 12) >>> 0;
      x[a] = (x[a] + x[b]) >>> 0; x[d] = rotl(x[d] ^ x[a], 8) >>> 0;
      x[c] = (x[c] + x[d]) >>> 0; x[b] = rotl(x[b] ^ x[c], 7) >>> 0;
    };
    for (let i = 0; i < 6; i++) {                                  // 12 rounds = 6 double rounds
      qr(0, 4, 8, 12); qr(1, 5, 9, 13); qr(2, 6, 10, 14); qr(3, 7, 11, 15);
      qr(0, 5, 10, 15); qr(1, 6, 11, 12); qr(2, 7, 8, 13); qr(3, 4, 9, 14);
    }
    for (let i = 0; i < 16; i++) x[i] = (x[i] + s[i]) >>> 0;
    return x;
  }
  function stdRng(seed) {                                          // seed: BigInt (u64)
    const st = [BigInt.asUintN(64, seed)], key = new Uint32Array(8);
    for (let i = 0; i < 8; i++) key[i] = pcg32(st);                // the bytes are little-endian words already
    let counter = 0, buf = null, pos = 16;
    return { u32() { if (pos >= 16) { buf = chachaBlock(key, counter++); pos = 0; } return buf[pos++]; } };
  }
  // rng.random_range(0.0..1.0) as f32
  function randF32(rng) {
    const bits = (rng.u32() >>> 9) | 0x3F800000;
    const v = new Float32Array(new Uint32Array([bits]).buffer)[0];
    return f(v - 1);
  }
  // rng.random_range(lo..hi) for u32 (rand's default, slightly biased widening-multiply sampler)
  function randU32(rng, lo, hiExcl) {
    const range = BigInt((hiExcl - 1 - lo + 1) >>> 0);
    const m = BigInt(rng.u32()) * range;
    let result = Number(m >> 32n);
    const loOrder = m & 0xFFFFFFFFn;
    if (loOrder > ((0x100000000n - range) & 0xFFFFFFFFn)) {
      const hi2 = (BigInt(rng.u32()) * range) >> 32n;
      if (loOrder + hi2 > 0xFFFFFFFFn) result += 1;
    }
    return (lo + result) >>> 0;
  }
  const fuzzSeed = (id, reps) => BigInt.asUintN(64, BigInt(id) + BigInt(reps >>> 0));
  const fuzzFactor = (id, reps) => randF32(stdRng(fuzzSeed(id, reps)));
  function learningIvlWithFuzz(seed, secs) {
    const upper = secs + U32(Math.floor(Math.min(f(f(secs) * f(0.25)), 300)));
    return secs >= upper ? secs : randU32(stdRng(seed), secs, upper);
  }

  /* ---------- FSRS 6.6.2 ---------- */
  const DEFAULT_W = [0.212, 1.2931, 2.3065, 8.2956, 6.4133, 0.8334, 3.0194, 0.001, 1.8722, 0.1666, 0.796, 1.4835, 0.0614, 0.2629, 1.6483, 0.6014, 1.8729, 0.5425, 0.0912, 0.0658, 0.1542].map(f);
  const S_MIN = f(0.001), S_MAX = 36500, D_MIN = 1, D_MAX = 10;
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  // check_and_fill_parameters + clip_parameters(num_relearning_steps 1, short term off), as FSRS::new does
  function fsrsParams(raw) {
    let w = (raw || []).map(f);
    if (w.length === 0) w = DEFAULT_W.slice();
    else if (w.length === 17) {
      w[4] = f(f(w[5] * 2) + w[4]); w[5] = f(Math.log(f(f(w[5] * 3) + 1)) / 3); w[6] = f(w[6] + 0.5);
      w.push(0, 0, 0, 0.5);
    } else if (w.length === 19) w.push(0, 0.5);
    else if (w.length !== 21) w = DEFAULT_W.slice();
    if (w.some((x) => !Number.isFinite(x))) w = DEFAULT_W.slice();
    const C = [[S_MIN, 100], [S_MIN, 100], [S_MIN, 100], [S_MIN, 100], [D_MIN, D_MAX], [0.001, 4], [0.001, 4], [0.001, 0.75], [0, 4.5], [0, 0.8],
      [0.001, 3.5], [0.001, 5], [0.001, 0.25], [0.001, 0.9], [0, 4], [0, 1], [1, 6], [0, 2], [0, 2], [0, 0.8], [0.1, 0.8]];
    return w.map((x, i) => f(clamp(x, f(C[i][0]), f(C[i][1]))));
  }
  const factorOf = (w) => f(f(Math.exp(f(Math.log(f(0.9)) / f(-w[20])))) - 1);
  const forgetting = (w, t, s) => f(Math.pow(f(f(f(t / s) * factorOf(w)) + 1), f(-w[20])));
  const nextInterval = (w, s, dr) => f(f(s / factorOf(w)) * f(f(Math.pow(f(dr), f(1 / f(-w[20])))) - 1));
  const initS = (w, g) => w[Math.min(3, Math.max(0, g - 1))];
  const initD = (w, g) => f(f(w[4] - f(Math.exp(f(w[5] * Math.max(0, g - 1))))) + 1);
  function step(w, t, g, st, nth) {
    const lastS = clamp(st.stability, S_MIN, S_MAX), lastD = clamp(st.difficulty, D_MIN, D_MAX);
    const r = forgetting(w, t, lastS);
    const hardPenalty = g === 2 ? w[15] : 1, easyBonus = g === 4 ? w[16] : 1;
    const mul = (...xs) => xs.reduce((a, b) => f(a * b));
    const sSuccess = f(lastS * f(mul(f(Math.exp(w[8])), f(11 - lastD), f(Math.pow(lastS, f(-w[9]))), f(f(Math.exp(f(f(1 - r) * w[10]))) - 1), hardPenalty, easyBonus) + 1));
    const pls = mul(w[11], f(Math.pow(lastD, f(-w[12]))), f(f(Math.pow(f(lastS + 1), w[13])) - 1), f(Math.exp(f(f(1 - r) * w[14]))));
    const sFail = Math.min(pls, f(lastS / f(Math.exp(f(w[17] * w[18])))));
    const sinc = f(f(Math.exp(f(w[17] * f(f(g - 3) + w[18])))) * f(Math.pow(lastS, f(-w[19]))));
    const sShort = f(lastS * (g >= 2 ? Math.max(sinc, 1) : sinc));
    let newS = g === 1 ? sFail : sSuccess;
    if (t === 0) newS = sShort;
    const deltaD = f(-w[6] * f(g - 3));
    let newD = f(lastD + f(f(f(10 - lastD) * deltaD) / 9));
    newD = clamp(f(f(w[7] * f(initD(w, 4) - newD)) + newD), D_MIN, D_MAX);
    if (nth === 0 && st.stability === 0) { newS = initS(w, g); newD = clamp(initD(w, g), D_MIN, D_MAX); }
    return { stability: clamp(newS, S_MIN, S_MAX), difficulty: newD };
  }
  // FSRS::next_states: the memory and the (unrounded) interval for each answer
  function nextStates(w, mem, dr, daysElapsed) {
    const cur = mem || { stability: 0, difficulty: 0 }, nth = mem ? 1 : 0;
    const out = {};
    ['again', 'hard', 'good', 'easy'].forEach((k, i) => {
      const memory = step(w, daysElapsed, i + 1, cur, nth);
      out[k] = { memory, interval: nextInterval(w, memory.stability, dr) };
    });
    return out;
  }

  /* ---------- learning steps (steps.rs) ---------- */
  function Steps(list) {
    const steps = (list || []).map(f), total = steps.length;
    const toSecs = (v) => U32(f(v * 60));
    const idx = (remaining) => Math.min(Math.max(0, total - (remaining % 1000)), Math.max(0, total - 1));
    const at = (i) => (i < total ? toSecs(steps[i]) : null);
    const roundDays = (secs) => (secs > DAY ? U32(Math.round(f(f(secs) / DAY))) * DAY : secs);
    return {
      isEmpty: () => total === 0,
      again: () => at(0),
      hard(remaining) {
        const i = idx(remaining);
        let cur = at(i); if (cur == null) cur = total ? toSecs(steps[0]) : null;
        if (cur == null) return null;
        if (i !== 0) return cur;
        const next = at(1);
        if (next != null) return roundDays(Math.floor((cur + next) / 2));
        return roundDays(Math.min(Math.floor((cur * 3) / 2), cur + DAY));
      },
      good: (remaining) => at(idx(remaining) + 1),
      current: (remaining) => at(idx(remaining)) || 0,
      remainingForGood: (remaining) => Math.max(0, total - (idx(remaining) + 1)),
      remainingForFailed: () => total,
    };
  }

  /* ---------- fuzz (fuzz.rs) ---------- */
  const RANGES = [[2.5, 7, 0.15], [7, 20, 0.1], [20, Infinity, 0.05]];
  function fuzzDelta(iv) {
    if (iv < 2.5) return 0;
    let d = f(1); for (const [a, b, k] of RANGES) d = f(d + f(f(k) * Math.max(0, f(Math.min(iv, b) - f(a))))); return d;
  }
  function fuzzBounds(iv) { const d = fuzzDelta(iv); return [rnd(f(iv - d)), rnd(f(iv + d))]; }
  function constrainedBounds(iv, min, max) {
    min = Math.min(min, max);
    iv = clamp(f(iv), min, max);
    let [lo, hi] = fuzzBounds(iv);
    lo = clamp(lo, min, max); hi = clamp(hi, min, max);
    if (hi === lo && hi > 2 && hi < max) hi = lo + 1;
    return [lo, hi];
  }
  function withFuzz(factor, iv, min, max) {
    if (factor == null) return clamp(rnd(iv), min, max);
    const [lo, hi] = constrainedBounds(iv, min, max);
    return U32(Math.floor(f(f(lo) + f(factor * f(1 + hi - lo)))));
  }
  function minFuzzInterval(iv, prev, max) {
    const rounded = rnd(iv), [, hi] = constrainedBounds(iv, 1, max);
    if (rounded > prev) return prev + 1;
    if (prev <= hi) return prev;
    return 0;
  }

  /* ---------- the states (states/*.rs) ---------- */
  const learnS = (remaining, schedSecs, mem) => ({ kind: 'learn', remaining, schedSecs, mem: mem || null });
  const reviewS = (o) => ({ kind: 'review', schedDays: 0, elapsedDays: 0, ease: f(2.5), lapses: 0, leeched: false, mem: null, ...o });
  function minMax(ctx, minimum) { const max = Math.max(ctx.maxIvl, 1); return [clamp(minimum, 1, max), max]; }
  const ctxFuzz = (ctx, iv, min, max) => withFuzz(ctx.fuzz, iv, min, max);
  const shortTerm = (ctx, steps, iv) => ctx.allowShortTerm && (ctx.shortTermWithSteps || steps.isEmpty()) && iv < 0.5;
  const memOf = (ctx, k) => (ctx.fsrs ? ctx.fsrs[k].memory : null);

  function learnNext(st, ctx) {
    const steps = ctx.steps;
    const grad = (k, gIv) => {                                     // leaving the steps on again/hard/good
      const mem = memOf(ctx, k), [mn, mx] = minMax(ctx, 1);
      let iv, short = false;
      if (ctx.fsrs) { iv = ctx.fsrs[k].interval; short = shortTerm(ctx, steps, iv); } else iv = f(gIv);
      if (short) return null;
      return reviewS({ schedDays: ctxFuzz(ctx, Math.max(rnd(iv), 1), mn, mx), ease: ctx.initialEase, mem });
    };
    const again = (() => {
      const mem = memOf(ctx, 'again'), d = steps.again();
      if (d != null) return learnS(steps.remainingForFailed(), d, mem);
      const r = grad('again', ctx.gradGood);
      return r || learnS(steps.remainingForFailed(), U32(f(ctx.fsrs.again.interval * DAY)), mem);
    })();
    const hard = (() => {
      const mem = memOf(ctx, 'hard'), d = steps.hard(st.remaining);
      if (d != null) return learnS(st.remaining, d, mem);
      const r = grad('hard', ctx.gradGood);
      return r || learnS(st.remaining, U32(f(ctx.fsrs.hard.interval * DAY)), mem);
    })();
    const good = (() => {
      const mem = memOf(ctx, 'good'), d = steps.good(st.remaining);
      if (d != null) return learnS(steps.remainingForGood(st.remaining), d, mem);
      const r = grad('good', ctx.gradGood);
      return r || learnS(st.remaining, U32(f(ctx.fsrs.good.interval * DAY)), mem);
    })();
    const easy = (() => {
      let [mn, mx] = minMax(ctx, 1), iv;
      if (ctx.fsrs) { const g = ctxFuzz(ctx, ctx.fsrs.good.interval, mn, mx); mn = g + 1; iv = Math.max(rnd(ctx.fsrs.easy.interval), 1); } else iv = ctx.gradEasy;
      return reviewS({ schedDays: ctxFuzz(ctx, f(iv), mn, mx), ease: ctx.initialEase, mem: memOf(ctx, 'easy') });
    })();
    return [again, hard, good, easy];
  }

  function failingReviewInterval(rv, ctx) {
    if (ctx.fsrs) return [ctx.fsrs.again.interval, ctx.fsrs.again.memory];
    const [mn, mx] = minMax(ctx, ctx.minLapse);
    return [f(ctxFuzz(ctx, f(Math.max(f(rv.schedDays), 1) * ctx.lapseMult), mn, mx)), null];
  }
  function leechMet(lapses, threshold) {
    if (threshold <= 0) return false;
    const half = U32(Math.max(Math.ceil(f(threshold / 2)), 1));
    return lapses >= threshold && (lapses - threshold) % half === 0;
  }
  function constrainPassing(ctx, iv, minimum, fuzz) {
    iv = ctx.fsrs ? iv : f(iv * ctx.ivlMult);
    const [mn, mx] = minMax(ctx, minimum);
    return fuzz ? ctxFuzz(ctx, iv, mn, mx) : clamp(rnd(iv), mn, mx);
  }
  function reviewNext(rv, ctx) {
    const daysLate = rv.elapsedDays - rv.schedDays;
    let h, g, e;
    if (ctx.fsrs) {
      const S = ctx.fsrs;
      h = constrainPassing(ctx, S.hard.interval, Math.max(minFuzzInterval(S.hard.interval, rv.schedDays, ctx.maxIvl), 1), true);
      g = constrainPassing(ctx, S.good.interval, Math.max(minFuzzInterval(S.good.interval, rv.schedDays, ctx.maxIvl), h + 1), true);
      e = constrainPassing(ctx, S.easy.interval, Math.max(minFuzzInterval(S.easy.interval, rv.schedDays, ctx.maxIvl), g + 1), true);
    } else if (daysLate < 0) {
      const sched = f(Math.max(f(rv.schedDays), 1)), el = f(rv.elapsedDays);
      h = constrainPassing(ctx, Math.max(f(el * ctx.hardMult), f(sched * f(ctx.hardMult / 2))), 0, false);
      g = constrainPassing(ctx, Math.max(f(el * rv.ease), sched), 0, false);
      const bonus = f(ctx.easyMult - f(f(ctx.easyMult - 1) / 2));
      e = constrainPassing(ctx, f(Math.max(f(el * rv.ease), sched) * bonus), 0, false);
    } else {
      const cur = f(Math.max(f(rv.schedDays), 1)), late = f(Math.max(daysLate, 0));
      const hf = ctx.hardMult;
      h = constrainPassing(ctx, f(cur * hf), hf <= 1 ? 0 : rv.schedDays + 1, true);
      g = constrainPassing(ctx, f(f(cur + f(late / 2)) * rv.ease), hf <= 1 ? rv.schedDays + 1 : h + 1, true);
      e = constrainPassing(ctx, f(f(f(cur + late) * rv.ease) * ctx.easyMult), g + 1, true);
    }
    const again = (() => {
      const lapses = rv.lapses + 1, leeched = leechMet(lapses, ctx.leechThreshold);
      const [days, mem] = failingReviewInterval(rv, ctx);
      const againReview = reviewS({ schedDays: U32(Math.max(rnd(days), 1)), ease: Math.max(f(rv.ease - f(0.2)), f(1.3)), lapses, leeched, mem });
      const d = ctx.relearnSteps.again();
      if (d != null) return { kind: 'relearn', learning: learnS(ctx.relearnSteps.remainingForFailed(), d, mem), review: againReview };
      if (ctx.allowShortTerm && (ctx.shortTermWithSteps || ctx.relearnSteps.isEmpty()) && days < 0.5)
        return { kind: 'relearn', learning: learnS(ctx.relearnSteps.remainingForFailed(), U32(f(days * DAY)), mem), review: againReview };
      return againReview;
    })();
    return [
      again,
      reviewS({ ...rv, schedDays: h, elapsedDays: 0, ease: Math.max(f(rv.ease - f(0.15)), f(1.3)), mem: memOf(ctx, 'hard') }),
      reviewS({ ...rv, schedDays: g, elapsedDays: 0, mem: memOf(ctx, 'good') }),
      reviewS({ ...rv, schedDays: e, elapsedDays: 0, ease: f(rv.ease + f(0.15)), mem: memOf(ctx, 'easy') }),
    ];
  }
  function relearnNext(st, ctx) {
    const steps = ctx.relearnSteps, rv = st.review, L = st.learning;
    const viaFsrs = (k, remaining) => {
      const mem = memOf(ctx, k), [mn, mx] = minMax(ctx, 1), iv = ctx.fsrs[k].interval;
      const rev = reviewS({ ...rv, schedDays: ctxFuzz(ctx, Math.max(rnd(iv), 1), mn, mx), mem });
      if (shortTerm(ctx, steps, iv)) return { kind: 'relearn', learning: learnS(remaining, U32(f(iv * DAY)), mem), review: rev };
      return rev;
    };
    const again = (() => {
      const [days, mem] = failingReviewInterval(rv, ctx), d = steps.again();
      if (d != null) return { kind: 'relearn', learning: learnS(steps.remainingForFailed(), d, mem), review: reviewS({ ...rv, schedDays: U32(Math.max(rnd(days), 1)), elapsedDays: 0, mem }) };
      if (ctx.fsrs) return viaFsrs('again', steps.remainingForFailed());
      return rv;
    })();
    const hard = (() => {
      const mem = memOf(ctx, 'hard'), d = steps.hard(L.remaining);
      if (d != null) return { kind: 'relearn', learning: learnS(L.remaining, d, mem), review: reviewS({ ...rv, elapsedDays: 0, mem }) };
      if (ctx.fsrs) return viaFsrs('hard', L.remaining);
      return rv;
    })();
    const good = (() => {
      const mem = memOf(ctx, 'good'), d = steps.good(L.remaining);
      if (d != null) return { kind: 'relearn', learning: learnS(steps.remainingForGood(L.remaining), d, mem), review: reviewS({ ...rv, elapsedDays: 0, mem }) };
      if (ctx.fsrs) return viaFsrs('good', steps.remainingForGood(L.remaining));
      return rv;
    })();
    const easy = (() => {
      let days;
      if (ctx.fsrs) {
        let [mn, mx] = minMax(ctx, 1); const g = ctxFuzz(ctx, ctx.fsrs.good.interval, mn, mx); mn = g + 1;
        days = ctxFuzz(ctx, Math.max(rnd(ctx.fsrs.easy.interval), 1), mn, mx);
      } else days = rv.schedDays + 1;
      return reviewS({ ...rv, schedDays: days, elapsedDays: 0, mem: memOf(ctx, 'easy') });
    })();
    return [again, hard, good, easy];
  }
  function nextOf(state, ctx) {
    if (state.kind === 'new') return learnNext(learnS(ctx.steps.remainingForFailed(), 0, null), ctx);
    if (state.kind === 'learn') return learnNext(state, ctx);
    if (state.kind === 'review') return reviewNext(state, ctx);
    return relearnNext(state, ctx);
  }
  const intervalKind = (s) => (s.kind === 'new' ? { secs: 0 } : s.kind === 'learn' ? { secs: s.schedSecs } : s.kind === 'review' ? { days: s.schedDays } : { secs: s.learning.schedSecs });
  const asDays = (k, untilRoll) => (k.secs != null && k.secs >= untilRoll ? { days: Math.floor((k.secs - untilRoll) / DAY) + 1 } : k);
  const revlogIvl = (k) => (k.days != null ? k.days : -k.secs);
  const revlogKind = (s) => (s.kind === 'new' || s.kind === 'learn' ? 0 : s.kind === 'relearn' ? 2 : s.elapsedDays - s.schedDays < 0 ? 3 : 1);

  /* ---------- a card (Anki's numbers) in and out ---------- */
  // card: {id, type (0 new, 1 learn, 2 review, 3 relearn), queue, due (new: position, learn: epoch secs, dayLearn/review: day number),
  //   ivl, factor (permille), left, reps, lapses, mem {stability, difficulty} | null, lrt (last review, epoch secs) | null}
  // conf: one deck preset as Anki stores it ({new: {delays, ints, initialFactor}, lapse: {delays, mult, minInt, leechFails, leechAction},
  //   rev: {ease4, hardFactor, ivlFct, maxIvl}, fsrsParams6/5/fsrsWeights, desiredRetention, maxTaken})
  // opts: {fsrs (bool), shortTermWithSteps (bool), dr (desired retention for this card), today (day number), nextDayAt (secs), now (secs)}
  function rawParams(conf) {
    const a = conf.fsrsParams6 || [], b = conf.fsrsParams5 || [], c = conf.fsrsWeights || [];
    return a.length ? a : b.length ? b : c;
  }
  /* ---------- memory as Anki stores it, or works it out (storage/card/data.rs, fsrs/memory_state.rs, fsrs/params.rs) ---------- */
  // card data JSON keeps s to 4 places, d to 3, dr to 2, decay to 3 (round_to_places in f32)
  const places = (v, n) => { const k = f(Math.pow(10, n)); return f(f(Math.round(f(f(v) * k))) / k); };
  const stored = (m) => (m ? { stability: places(m.stability, 4), difficulty: places(m.difficulty, 3) } : null);
  const decayOf = (raw) => (raw.length === 0 ? f(0.1542) : raw.length < 21 ? f(0.5) : f(raw[20]));
  function memFromSm2(w, ease, ivl, hr) {
    const decay = f(-w[20]);
    const factor = f(f(Math.pow(f(0.9), f(1 / decay))) - 1);
    const s = f(f(f(Math.max(f(ivl), S_MIN)) * factor) / f(f(Math.pow(f(hr), f(1 / decay))) - 1));
    const den = f(f(f(Math.exp(w[8])) * f(Math.pow(s, f(-w[9])))) * f(Math.expm1(f(f(1 - f(hr)) * w[10]))));
    const d = f(11 - f(f(f(ease) - 1) / den));
    if (!Number.isFinite(s) || !Number.isFinite(d)) return null;
    return { stability: s, difficulty: clamp(d, D_MIN, D_MAX) };
  }
  // revlog rows: {id (ms), ease (button), ivl, lastIvl, factor, type (0 learn, 1 review, 2 relearn, 3 filtered, 4 manual, 5 rescheduled)}
  const isCram = (e) => e.type === 3 && e.factor === 0;
  const isReset = (e) => e.type === 4 && e.factor === 0;
  const counts = (e) => e.ease > 0 && !isCram(e);
  function reviewsForFsrs(entries, nextDayAt, ignoreBefore) {
    let firstLearn = null, firstGrade = null, complete = false;
    for (let i = entries.length - 1; i >= 0; i--) {
      const e = entries[i];
      if (isCram(e)) continue;
      const graded = e.ease > 0, within = e.id > ignoreBefore, interday = e.ivl >= 1 || e.ivl <= -86400;
      if (graded && within && interday) firstGrade = i;
      if (graded && e.type === 0) { firstLearn = i; complete = true; }
      else if (isReset(e)) {
        if (firstLearn != null) { complete = true; break; }
        else if (firstGrade != null) { complete = false; break; }
        else return null;
      } else if (firstLearn != null) break;
    }
    if (firstLearn != null && entries[firstLearn].id < ignoreBefore && firstLearn < entries.length - 1) { complete = false; firstLearn = null; }
    let rest;
    if (firstLearn != null) rest = entries.slice(firstLearn);
    else { if (firstGrade == null) return null; rest = entries.slice(firstGrade); }
    rest = rest.filter(counts);
    if (!rest.length) return null;
    const el = (e) => Math.max(0, Math.floor((nextDayAt - Math.floor(e.id / 1000)) / DAY));
    const reviews = rest.map((e, i) => ({ rating: e.ease, deltaT: i ? el(rest[i - 1]) - el(e) : 0 }));
    return { reviews, complete, filtered: rest };
  }
  function ignoreBeforeMs(conf) {
    const s = conf.ignoreRevlogsBeforeDate || '';
    return s ? Date.parse(s + 'T00:00:00Z') : 0;
  }
  // the memory Anki works out for a card that has none yet (moved or imported into an FSRS preset)
  function deriveMemory(w, card, conf, revlog, nextDayAt) {
    const hr = okF(conf.sm2Retention, 0.9, 0.7, 0.97);
    const out = reviewsForFsrs([...revlog].sort((a, b) => a.id - b.id), nextDayAt, ignoreBeforeMs(conf));
    if (out) {
      let reviews = out.reviews, start = null;
      if (!out.complete) {
        const first = out.filtered[0];
        const ease = f((first.factor === 0 ? 2500 : first.factor) / 1000);
        start = memFromSm2(w, ease, f(Math.max(first.ivl, 1)), hr);
        if (!start) return null;
        if (ease <= f(1.1)) start.difficulty = f(f(f(ease - f(0.1)) * 9) + 1);
        reviews = reviews.slice(1);
      }
      return forwardReviews(w, reviews, start);
    }
    if (card.type === 0 || !card.ivl) return null;
    return memFromSm2(w, f((card.factor || 0) / 1000), f(card.ivl), hr);
  }
  function forwardReviews(w, reviews, start) {
    let st, from = 0;
    if (start) st = start;
    else if (!reviews.length) st = { stability: 0, difficulty: 0 };
    else {
      const r = reviews[0].rating;
      st = r === 0 ? { stability: S_MIN, difficulty: D_MIN } : { stability: clamp(initS(w, clamp(r, 1, 4)), S_MIN, S_MAX), difficulty: clamp(initD(w, clamp(r, 1, 4)), D_MIN, D_MAX) };
      from = 1;
    }
    for (let i = from; i < reviews.length; i++) st = step(w, reviews[i].deltaT, reviews[i].rating, st, i);
    return st;
  }
  // last review time Anki uses when the card has none stored (time_of_last_review.sql)
  function lastReviewOf(revlog) {
    let t = null;
    for (const e of revlog || []) if (e.ease >= 1 && e.ease <= 4 && (e.type !== 3 || e.factor !== 0) && (t == null || e.id > t)) t = e.id;
    return t == null ? null : Math.floor(t / 1000);
  }
  // The memory used for this answer: what is stored (as Anki stores it), or worked out like Anki does.
  function memoryFor(card, conf, opts) {
    if (card.mem || !opts.fsrs) return stored(card.mem);
    if (card.type === 0) return null;
    return deriveMemory(fsrsParams(rawParams(conf)), card, conf, opts.revlog || [], opts.nextDayAt);
  }

  // desired retention: the deck's own override (opts.dr) or the preset's
  const drOf = (conf, opts) => opts.dr || okF(conf.desiredRetention, 0.9, 0.7, 0.99);
  // ensure_deck_config_values_valid: Anki swaps any out-of-range preset number for its default when it reads one
  const okU = (v, d, lo, hi) => (v == null || v < lo || v > hi ? d : v);
  const okF = (v, d, lo, hi) => { v = v == null ? NaN : f(v); return Number.isNaN(v) || v < f(lo) || v > f(hi) ? f(d) : v; };
  function context(card, conf, opts, mem) {
    const N = conf.new || {}, Lp = conf.lapse || {}, R = conf.rev || {};
    let fsrs = null, allowShortTerm = false;
    if (opts.fsrs) {
      const raw = rawParams(conf), w = fsrsParams(raw);
      const lrt = card.lrt || lastReviewOf(opts.revlog);
      const elapsed = lrt ? Math.floor(Math.max(0, opts.nextDayAt - lrt) / DAY) : 0;
      fsrs = nextStates(w, mem, f(drOf(conf, opts)), elapsed);
      allowShortTerm = raw.length >= 19 ? f(raw[17]) > 0 && f(raw[18]) > 0 : raw.length === 0;
    }
    const ints = N.ints || [1, 4];
    return {
      fuzz: opts.noFuzz ? null : fuzzFactor(card.id, card.reps || 0),
      fsrs, allowShortTerm, shortTermWithSteps: !!opts.shortTermWithSteps,
      steps: Steps(N.delays || [1, 10]), relearnSteps: Steps(Lp.delays || [10]),
      gradGood: okU(ints[0], 1, 1, 36500), gradEasy: okU(ints[1], 4, 1, 36500), initialEase: okF(f((N.initialFactor ?? 2500) / 1000), 2.5, 1.31, 5),
      hardMult: okF(R.hardFactor, 1.2, 0.5, 1.3), easyMult: okF(R.ease4, 1.3, 1, 5), ivlMult: okF(R.ivlFct, 1, 0.5, 2), maxIvl: okU(R.maxIvl, 36500, 1, 36500),
      leechThreshold: okU(Lp.leechFails, 8, 1, 9999), lapseMult: okF(Lp.mult, 0, 0, 1), minLapse: okU(Lp.minInt, 1, 1, 36500),
    };
  }
  function currentState(card, conf, opts, mem) {
    const N = conf.new || {}, Lp = conf.lapse || {};
    const ease = f((card.factor || 0) / 1000);
    const rem = (card.left || 0) % 1000;
    if (card.type === 0) return { kind: 'new', position: Math.max(0, card.due) };
    if (card.type === 1) return learnS(rem, Steps(N.delays || [1, 10]).current(rem), mem);
    if (card.type === 2) {
      const due = Math.min(card.due, opts.today);
      return reviewS({ schedDays: card.ivl, elapsedDays: Math.max(0, card.ivl - (due - opts.today)), ease, lapses: card.lapses || 0, mem });
    }
    return { kind: 'relearn', learning: learnS(rem, Steps(Lp.delays || [10]).current(rem), mem), review: reviewS({ schedDays: card.ivl, elapsedDays: card.ivl, ease, lapses: card.lapses || 0, mem }) };
  }
  // What each answer would do: [{state, card fields, revlog}, …] for again, hard, good, easy. Nothing is changed.
  function outcomes(card, conf, opts) {
    const mem = memoryFor(card, conf, opts);
    const ctx = context(card, conf, opts, mem), cur = currentState(card, conf, opts, mem), next = nextOf(cur, ctx);
    const untilRoll = Math.max(0, opts.nextDayAt - opts.now);
    return next.map((st, i) => apply(card, conf, opts, cur, st, i + 1, untilRoll));
  }
  function apply(card, conf, opts, cur, next, ease, untilRoll) {
    const c = { ...card, reps: (card.reps || 0) + 1, dr: opts.fsrs ? places(drOf(conf, opts), 2) : null,
      decay: opts.fsrs ? places(decayOf(rawParams(conf)), 3) : card.decay ?? null };
    const seed = fuzzSeed(card.id, card.reps || 0);
    const learnDue = (secs) => U32(opts.now) + learningIvlWithFuzz(seed, secs);
    const placeLearning = (secs) => {
      const k = asDays({ secs }, untilRoll);
      if (k.secs != null) { c.queue = 1; c.due = learnDue(k.secs); } else { c.queue = 3; c.due = opts.today + k.days; }
    };
    let leeched = false, factor;
    if (next.kind === 'learn') {
      c.left = next.remaining; c.type = 1; c.mem = next.mem; placeLearning(next.schedSecs);
      factor = next.mem ? f(f(f(next.mem.difficulty - 1) / 9) + f(0.1)) : 0;
    } else if (next.kind === 'review') {
      Object.assign(c, { queue: 2, type: 2, ivl: next.schedDays, due: opts.today + next.schedDays, factor: Math.round(f(next.ease * 1000)), lapses: next.lapses, left: 0, mem: next.mem });
      leeched = next.leeched;
      factor = next.mem ? f(f(f(next.mem.difficulty - 1) / 9) + f(0.1)) : next.ease;
    } else {   // relearn
      Object.assign(c, { ivl: next.review.schedDays, left: next.learning.remaining, type: 3, lapses: next.review.lapses, factor: Math.round(f(next.review.ease * 1000)), mem: next.learning.mem });
      placeLearning(next.learning.schedSecs);
      leeched = next.review.leeched;
      factor = next.learning.mem ? f(f(f(next.learning.mem.difficulty - 1) / 9) + f(0.1)) : next.review.ease;
    }
    if (leeched && (conf.lapse || {}).leechAction === 0) c.queue = -1;
    c.lrt = U32(opts.now);
    c.mem = stored(c.mem);
    const log = {
      ease, type: revlogKind(cur),
      ivl: revlogIvl(asDays(intervalKind(next), untilRoll)), lastIvl: revlogIvl(asDays(intervalKind(cur), untilRoll)),
      factor: Math.round(f(factor * 1000)),
    };
    // what the button shows: Anki's own wording rules are in the app; give seconds
    const k = asDays(intervalKind(next), untilRoll);
    return { card: c, log, leeched, state: next, secs: k.days != null ? k.days * DAY : k.secs };
  }

  return { outcomes, fsrsParams, nextStates, fuzzFactor, learningIvlWithFuzz, fuzzSeed, withFuzz, leechMet, Steps, DEFAULT_W,
    _: { stdRng, randF32, randU32, step, forgetting, nextInterval, currentState, context, nextOf } };
})();
if (typeof module !== 'undefined') module.exports = Sched;
