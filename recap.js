'use strict';
/* Term in review: five cards you swipe through at the end of each term (reviews, longest streak, hardest lecture,
   most improved topic, and all four together). Loaded after stats.js, whose saved data (LS 'statsData') it reads, so it
   opens with no connection. The totals and the streak come from each day's counts; the hardest lecture and the most
   improved topic need every answer, so gatherStats adds them up per term (tally below) and saves them with the rest.
   - It never opens by itself: for three weeks after a term ends, "All caught up" shows a button until it's been opened.
   - Stats lists every term there is anything to show for, any time, the current one as "so far".
   A new theme needs a line in WORDS here and a look at recap.css. */
const Recap = (() => {
  /* ---------- terms: University of Bristol dates. Days between terms belong to neither ---------- */
  const SPRING_END = { 2027: '03-21', 2028: '04-02' };         // moves with Easter; other years are a guess
  const NAMES = { spring: 'Spring', summer: 'Summer', autumn: 'Autumn' };
  function yearTerms(y) {
    const end = `${y}-${SPRING_END[y] || '03-28'}`;
    return [['spring', `${y}-01-01`, end], ['summer', addDays(end, 1), `${y}-05-30`], ['autumn', `${y}-09-01`, `${y}-12-20`]]
      .map(([s, from, to]) => ({ id: `${y}-${s}`, name: `${NAMES[s]} term`, season: s, year: y, from, to }));
  }
  const termOf = (day) => yearTerms(+day.slice(0, 4)).find((t) => day >= t.from && day <= t.to) || null;
  const byId = (id) => yearTerms(+id.slice(0, 4)).find((t) => t.id === id);

  /* ---------- adding up (called by gatherStats) ----------
     answers: [time, right (0/1), lecture, topic] of every review of a learned card. First steps with a new card are left
     out, since getting those wrong is just learning. Each topic's answers are split in half by order, to compare
     how you did early in the term with how you did later. */
  function tally(answers) {
    const terms = {}, lists = {}, memo = {};
    for (const [at, right, lec, topic] of answers.sort((a, b) => a[0] - b[0])) {
      const day = dayKey(at), t = day in memo ? memo[day] : (memo[day] = termOf(day));
      if (!t) continue;
      const row = terms[t.id] || (terms[t.id] = { lecs: {}, topics: {} });
      if (lec) { const l = row.lecs[lec] || (row.lecs[lec] = [0, 0]); l[0]++; l[1] += right; }
      if (topic) { const k = lists[t.id] || (lists[t.id] = {}); (k[topic] || (k[topic] = [])).push(right); }
    }
    const sum = (l) => l.reduce((a, b) => a + b, 0);
    for (const [id, topics] of Object.entries(lists)) for (const [k, l] of Object.entries(topics)) {
      const half = Math.floor(l.length / 2), a = l.slice(0, half), b = l.slice(half);
      terms[id].topics[k] = [a.length, sum(a), b.length, sum(b)];
    }
    return terms;
  }

  /* ---------- one term's numbers ---------- */
  const MIN_LEC = 10, MIN_HALF = 15;   // fewer answers than this says more about luck than about you
  function numbers(term) {
    const today = dayKey(Date.now()), last = term.to < today ? term.to : today, pend = pendingByDay(), days = [];
    for (let k = term.from; k <= last; k = addDays(k, 1)) days.push([k, dayN(k, pend)]);
    while (days.length > 1 && !days[0][1]) days.shift();         // count from the first day you studied, not from before you had the app
    const on = days.filter(([, n]) => n), total = on.reduce((s, [, n]) => s + n, 0);
    const busiest = on.reduce((a, b) => (b[1] > a[1] ? b : a), ['', 0]);
    let run = 0, streak = { n: 0 };
    days.forEach(([k, n], i) => { run = n ? run + 1 : 0; if (run > streak.n) streak = { n: run, from: days[i - run + 1][0], to: k }; });
    const T = S.terms && (S.terms[term.id] || { lecs: {}, topics: {} });
    const lecs = T && Object.entries(T.lecs).filter(([, [n]]) => n >= MIN_LEC).map(([k, [n, ok]]) => ({ k, n, ok, r: ok / n })).sort((a, b) => a.r - b.r || b.n - a.n);
    const topics = T && Object.entries(T.topics).filter(([, v]) => v[0] >= MIN_HALF && v[2] >= MIN_HALF)
      .map(([t, [n1, ok1, n2, ok2]]) => ({ t, a: pct(ok1, n1), b: pct(ok2, n2) })).sort((x, y) => (y.b - y.a) - (x.b - x.a));
    return { term, today, over: today > term.to, days, total, on: on.length, ms: on.reduce((s, [k]) => s + dayMs(k), 0), busiest, streak, lecs, topics };
  }
  // the terms there's something to show for, newest first
  function terms() {
    const today = dayKey(Date.now()), pend = pendingByDay(), n = {};
    for (const k of new Set([...Object.keys(S.days), ...Object.keys(pend), ...(S.demo ? [] : Object.keys(appTime))])) {
      const t = k <= today && termOf(k); if (t) n[t.id] = (n[t.id] || 0) + dayN(k, pend);
    }
    return Object.keys(n).filter((id) => n[id]).map(byId).sort((a, b) => (a.from < b.from ? 1 : -1));
  }

  /* ---------- the cards ---------- */
  // each theme's own name for the thing: the first card's heading, the last card's, and Status's window tab
  const WORDS = {
    classic: ['Your term in review', 'That was your term'], paper: ['Term report', 'Report ends'], print: ['The term in print', 'Final edition'],
    terminal: ['$ review --term', '$ exit 0'], graphite: ['The term, sketched', 'The whole sketch'], chalk: ['What we did this term', 'Class dismissed'],
    blueprint: ['Term, as built', 'Signed off'], riso: ['Term, run one', 'Full print run'], letterpress: ['The term, set in type', 'Colophon'],
    status: ['Season record', 'Season cleared'], lcd: ['Term stats', 'Final score'], cork: ['Pinned this term', 'The whole board'],
  };
  const date = (k, o = { day: 'numeric', month: 'short' }) => new Date(k + 'T12:00').toLocaleDateString('en-GB', o);
  const plural = (n, w) => `${fmtN(n)} ${w}${n === 1 ? '' : 's'}`;
  const hero = (n, unit) => `<div class="rch"><div class="rcn" data-n="${n}">${fmtN(n)}</div><div class="rcu">${unit}</div></div>`;
  const lecLabel = (k) => `${esc(topicName(lecTopic(k)))}${lecNum(k) < 999 ? ` · Lecture ${lecNum(k)}` : ''}`;
  const bar = (label, p, cls = '') => `<div class="rcb ${cls}"><div class="rcbl"><div>${label}</div><div>${p}%</div></div><div class="rct"><i style="--w:${p / 100}"></i></div></div>`;
  const NEEDS = 'This one needs your full review history. It fills in the next time Anki is in reach.';

  function weeks(d) {   // one bar a week, Monday to Sunday
    const w = [];
    d.days.forEach(([k, n], i) => { if (!i || new Date(k + 'T12:00').getDay() === 1) w.push([k, 0]); w[w.length - 1][1] += n; });
    const max = Math.max(1, ...w.map(([, n]) => n));
    return `<div class="rcv"><div class="rcw" role="img" aria-label="Reviews each week, up to ${fmtN(max)}">${w.map(([k, n], i) => `<i class="${n === max ? 'top' : ''}" style="--h:${n / max};--i:${i}" title="Week of ${date(k)}: ${fmtN(n)}"></i>`).join('')}</div>
      <div class="rcx"><div>${date(d.days[0][0])}</div><div>reviews a week</div><div>${date(d.days[d.days.length - 1][0])}</div></div></div>`;
  }
  function calendar(d) {   // a square a day, a column a week, the streak filled in
    const lead = (new Date(d.days[0][0] + 'T12:00').getDay() + 6) % 7, s = d.streak;
    const cells = d.days.map(([k, n]) => `<i class="${s.n && k >= s.from && k <= s.to ? 'run' : n ? 'on' : ''}"></i>`).join('');
    return `<div class="rcv"><div class="rcc" style="--c:${Math.ceil((lead + d.days.length) / 7)}" role="img" aria-label="Every day of the term, with the streak marked">${'<b></b>'.repeat(lead)}${cells}</div>
      <div class="rck"><div><i class="run"></i>The streak</div><div><i class="on"></i>Studied</div><div><i></i>Day off</div></div></div>`;
  }
  function slides(d) {
    const w = WORDS[document.documentElement.dataset.theme || 'classic'] || WORDS.classic, s = d.streak;
    const hard = d.lecs && d.lecs[0] && d.lecs[0].r < 1 ? d.lecs[0] : null, up = d.topics && d.topics[0] && d.topics[0].b > d.topics[0].a ? d.topics[0] : null;
    const steady = !up && d.topics && d.topics.length ? [...d.topics].sort((x, y) => y.b - x.b)[0] : null;
    const row = (k, v, sub = '') => `<div class="rcr"><div>${k}</div><div>${v}${sub ? `<small>${sub}</small>` : ''}</div></div>`;
    return [
      ['Reviews', `<h3>${w[0]}</h3>${hero(d.total, d.total === 1 ? 'review' : 'reviews')}${weeks(d)}
        <p>You studied on ${d.on} of ${plural(d.days.length, 'day')}, for ${fmtMin(d.ms).replace(/ /g, '\u00a0')} in all. Your busiest was ${date(d.busiest[0], { weekday: 'long', day: 'numeric', month: 'long' })}, with ${fmtN(d.busiest[1])}.</p>`],
      ['Longest streak', `<h3>Longest streak</h3>${hero(s.n, s.n === 1 ? 'day' : 'days in a row')}${calendar(d)}
        <p>${s.n > 1 ? `${date(s.from, { day: 'numeric', month: 'long' })} to ${date(s.to, { day: 'numeric', month: 'long' })}${s.to === d.today ? ', and still going' : ''}.` : 'Two days running makes a streak.'}</p>`],
      ['Hardest lecture', `<h3>Hardest lecture</h3>${hard ? `<div class="rcq${lecTitle(hard.k).length > 26 ? ' long' : ''}">${esc(lecTitle(hard.k))}</div><div class="rcs">${lecLabel(hard.k)}</div>
        <div class="rcv">${bar('You recalled', pct(hard.ok, hard.n), 'big')}</div><p>${fmtN(hard.n - hard.ok)} missed out of ${plural(hard.n, 'review')}.</p>
        ${d.lecs.length > 1 ? `<div class="rcnext"><div class="rcs">Next hardest</div>${d.lecs.slice(1, 3).map((l) => bar(esc(lecTitle(l.k)), pct(l.ok, l.n))).join('')}</div>` : ''}`
        : `<p class="rcnone">${!d.lecs ? NEEDS : d.lecs.length ? 'None. You recalled every lecture’s cards every time.' : `No lecture has ${MIN_LEC} reviews yet, so it’s too soon to say.`}</p>`}`],
      ['Most improved topic', `<h3>${steady ? 'Steadiest topic' : 'Most improved topic'}</h3>${up ? `<div class="rcq">${esc(topicName(up.t))}</div><div class="rcs">Up ${plural(up.b - up.a, 'point')}</div>
        <div class="rcv">${bar('Earlier in the term', up.a, 'was')}${bar('Later in the term', up.b, 'big')}</div><p>How many you recalled in the first half of your ${esc(topicName(up.t))} reviews, and in the second.</p>`
        : steady ? `<div class="rcq">${esc(topicName(steady.t))}</div><div class="rcv">${bar('Earlier in the term', steady.a, 'was')}${bar('Later in the term', steady.b, 'big')}</div><p>No topic’s recall went up between the two halves of the term. This one ended the highest.</p>`
        : `<p class="rcnone">${!d.topics ? NEEDS : `A topic needs ${MIN_HALF * 2} reviews before its two halves can be compared.`}</p>`}`],
      ['All of it', `<h3>${d.over ? w[1] : 'So far'}</h3><div class="rcs">${d.term.name} ${d.term.year}</div><div class="rcl">${row('Reviews', fmtN(d.total))}${row('Longest streak', plural(s.n, 'day'))}
        ${hard ? row('Hardest lecture', esc(lecTitle(hard.k)), lecLabel(hard.k)) : ''}${up ? row('Most improved', esc(topicName(up.t)), `${up.a}% to ${up.b}%`) : ''}</div>`],
    ];
  }

  /* ---------- the page ---------- */
  const box = $('#recap'), track = $('#rcTrack'), dots = $('#rcDots'), next = $('#rcNext');
  let term = null, at = 0, stub = null;
  const isOpen = () => !box.hidden;
  const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  function draw() {
    const d = numbers(term), list = slides(d);
    $('#rcTitle').textContent = `${term.name} ${term.year}${d.over ? '' : ' so far'}`;
    track.innerHTML = list.map(([name, html], i) => `<section class="rcp" aria-label="${name}, ${i + 1} of ${list.length}"><div class="card ruled" data-tone="${i % 4}" data-tab="Season log ${i + 1}/${list.length}"><div class="body">${html}</div></div></section>`).join('');
    dots.innerHTML = '<i></i>'.repeat(list.length);
    Interact.plain(track);
  }
  // the card in view: its bars grow and its number counts up the first time it's seen
  function show(i, quiet) {
    at = i;
    [...dots.children].forEach((x, j) => x.classList.toggle('on', j === i));
    next.firstChild.textContent = i === track.children.length - 1 ? 'Done' : 'Next';
    [...track.children].forEach((x, j) => { x.inert = j !== i; });
    const c = track.children[i]; if (c.classList.contains('in')) return;
    c.classList.add('in'); if (quiet) { c.classList.add('still'); return; }
    const n = c.querySelector('[data-n]'); if (!n || calm()) return;
    const to = +n.dataset.n, t0 = performance.now();
    const step = (t) => { const k = Math.min(1, Math.max(0, (t - t0) / 800)); n.textContent = fmtN(Math.round(to * (1 - Math.pow(1 - k, 3)))); if (k < 1 && n.isConnected) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  }
  function go(i) {
    if (i < 0) return;
    if (i >= track.children.length) { close(); return; }
    want = i; scrollToCard(i); settle();
  }
  const scrollToCard = (i) => track.scrollTo({ left: i * track.clientWidth, behavior: calm() ? 'auto' : 'smooth' });
  // a swipe still settling as Next or an arrow is pressed drags the card back again: once it's all still, go where was asked
  let want = -1, still = 0;
  function settle() {
    clearTimeout(still);
    still = setTimeout(() => { const i = want; want = -1; if (isOpen() && i >= 0 && i < track.children.length && i !== at) scrollToCard(i); }, 150);
  }
  track.addEventListener('touchstart', () => { want = -1; }, { passive: true });
  track.addEventListener('scroll', () => {
    const i = Math.max(0, Math.min(track.children.length - 1, Math.round(track.scrollLeft / track.clientWidth)));
    if (isOpen() && i !== at) { show(i); SFX.pick(true); }
    if (want >= 0) settle();
  }, { passive: true });
  addEventListener('resize', () => { if (isOpen()) track.scrollLeft = at * track.clientWidth; });

  // what's saved on the phone, or only its own daily counts if Stats has never loaded
  function load() {
    if (cfg.demo) { if (!S || !S.demo) S = demoStats(); return; }
    if (!S || S.demo || S === stub) S = LS.get('statsData', null) || (stub = { at: 0, days: {}, topics: [], reviews: 0 });
  }
  const stale = (t) => !cfg.demo && (!S.terms || dayKey(S.at) <= t.to);   // saved before the term's last day was over
  function open(id) {
    load();
    term = id ? byId(id) : terms()[0];
    if (!term) return;
    if (stale(term) && hasSource()) refreshStats(false);       // redraws through fresh() if Anki answers
    draw(); box.hidden = false; track.scrollLeft = 0; show(0);
    if (!cfg.demo && dayKey(Date.now()) > term.to) LS.set('recapSeen', [...new Set([...LS.get('recapSeen', []), term.id])]);
    button(); haptic(1); SFX.open(); box.focus({ preventScroll: true });
  }
  function close() {
    if (!isOpen()) return;
    box.hidden = true; want = -1; track.textContent = ''; if (S === stub) S = null;
    haptic(1); SFX.close();
  }
  // newer numbers arrived: the same card stays in view
  function fresh() {
    if (isOpen()) { const i = at; draw(); track.scrollLeft = i * track.clientWidth; show(i, true); }
    button();
  }

  /* ---------- where it's offered ---------- */
  // a term that ended in the last three weeks, with enough in it to look back on
  function ended() {
    const today = dayKey(Date.now());
    return [today, addDays(today, -21)].flatMap((k) => yearTerms(+k.slice(0, 4))).find((t) => t.to < today && t.to >= addDays(today, -21)) || null;
  }
  function button() {
    const b = $('#doneRecap'), t = !cfg.demo && !practice && ended();
    b.hidden = true;
    if (!t || LS.get('recapSeen', []).includes(t.id)) return;
    const was = S; load(); const n = numbers(t).total; if (S === stub) S = was;
    if (n < 50) return;
    b.dataset.term = t.id; b.firstChild.textContent = `${t.name} in review`; b.hidden = false;
  }
  // after a sync: once a term is over, save its numbers while Anki is in reach, so the recap is whole offline
  async function save() {
    const t = ended(); if (cfg.demo || !hasSource() || !t) return;
    const was = S; load(); const old = stale(t); if (S === stub) S = was;
    if (old) await refreshStats(false);
  }
  // Stats: a row for each of the last few terms
  function section() {
    const list = terms().slice(0, 4), today = dayKey(Date.now());
    return list.length ? sec('Term in review', `<div class="rcrows">${list.map((t) => `<button type="button" class="ghost" data-recap="${t.id}"><span>${t.name} ${t.year}</span><small>${t.to < today ? '' : 'so far '}›</small></button>`).join('')}</div>`) : '';
  }

  $('#doneRecap').onclick = (e) => open(e.currentTarget.dataset.term);
  $('#rcClose').onclick = close;
  next.onclick = () => { haptic(1); go(at + 1); };
  stBody.addEventListener('click', (e) => { const b = e.target.closest('[data-recap]'); if (b) open(b.dataset.recap); });
  // while it's open the keys are its own, not the card's underneath
  addEventListener('keydown', (e) => {
    if (!isOpen()) return;
    e.stopImmediatePropagation();
    if (e.key === 'Escape') close();
    else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); const i = at + (e.key === 'ArrowRight' ? 1 : -1); if (i < track.children.length) go(i); }
  }, true);
  button();   // "All caught up" may already be showing
  return { open, close, fresh, button, save, section, tally, termOf, terms, numbers, get isOpen() { return isOpen(); } };
})();
