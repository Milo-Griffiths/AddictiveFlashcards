'use strict';
/* The words of a study reminder. Shared by the service worker (which shows the real notification when a push
   arrives) and the app (for the Preview button), so the two always say the same thing.
   `snap` is the snapshot the app keeps in IndexedDB under 'remind' (see remind.js): it was taken the last time
   the app was open, so everything here is worked out again for the moment the reminder fires. */

// eslint-disable-next-line no-unused-vars
function reminderText(snap, now = Date.now()) {
  const dayOf = (ms) => new Date(ms - 4 * 3600e3).toLocaleDateString('en-CA');      // Anki's day starts at 4am
  const shift = (k, n) => { const d = new Date(k + 'T12:00'); d.setDate(d.getDate() + n); return d.toLocaleDateString('en-CA'); };
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  const today = dayOf(now);
  if (!snap || !snap.day || snap.day < shift(today, -6)) {
    return { title: 'Time for your flashcards', body: 'Open Flow to fetch today\'s cards.', due: 0 };
  }
  const fresh = snap.day === today;
  const done = fresh ? snap.done || 0 : 0;
  // what's still due today: cards left over from the last session, plus anything released since
  let due = fresh ? snap.left || 0 : (snap.left || 0) + Object.entries(snap.byDay || {})
    .filter(([k]) => k > snap.day && k <= today).reduce((t, [, n]) => t + n, 0);
  due = Math.max(0, due);

  const studied = new Set(snap.studied || []);
  if (done) studied.add(today);
  let k = studied.has(today) ? today : shift(today, -1), streak = 0;
  while (studied.has(k)) { streak++; k = shift(k, -1); }
  const lost = !streak && studied.has(shift(today, -2));     // missed yesterday after a run

  const goal = snap.goal === 'all' ? 'all' : +snap.goal || 0;
  const met = goal === 'all' ? done > 0 && due === 0 : goal ? done >= goal : false;
  const mins = (n) => Math.max(1, Math.round((n * (snap.msPer || 9000)) / 60000));
  // the nearest learn-by date in the next three weeks (older phones still send exam dates)
  const goal1 = (snap.learnBy || snap.exams || []).map(([t, d]) => [t, Math.round((new Date(d + 'T12:00') - new Date(today + 'T12:00')) / 864e5)])
    .filter(([, n]) => n >= 0 && n <= 21).sort((a, b) => a[1] - b[1])[0];
  const goalBit = goal1 ? (goal1[1] === 0 ? `learn ${goal1[0]} by today` : `${plural(goal1[1], 'day')} to learn ${goal1[0]}`) : '';
  const flame = streak ? `🔥 ${streak}-day streak` : '';
  const join = (...xs) => xs.filter(Boolean).join(' · ');

  if (met) {
    return { title: "Today's goal is done ✓",
      body: join(flame, due ? `${plural(due, 'more card')} due if you fancy it` : 'Nothing else due. Nice work.'), due, met };
  }
  if (done) {
    const left = goal === 'all' || !goal ? due : Math.max(0, goal - done);
    return { title: goal === 'all' || !goal ? `${plural(left, 'card')} left for today` : `${left} more to hit today's goal of ${goal}`,
      body: join(`About ${mins(left)} min`, flame, goalBit), due, met };
  }
  if (!due) {
    return { title: streak ? `Keep your ${streak}-day streak going` : 'Nothing due right now',
      body: join('Open Flow to check for new cards', goalBit), due, met };
  }
  const todo = goal && goal !== 'all' ? Math.min(goal, due) : due;
  return {
    title: streak ? `Keep your ${streak}-day streak going 🔥` : lost ? 'Start a new streak today' : 'Time for today\'s cards',
    body: join(`${plural(due, 'card')} due`, `about ${mins(todo)} min`, goalBit),
    due,
    met,
  };
}
