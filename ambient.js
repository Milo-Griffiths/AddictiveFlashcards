/* Wear and tear: each card ages with the number of times you've reviewed it (Anki's review count, `reps`).
   makeCard sets <article class="card" data-wear="1|2|3"> from 25 / 60 / 120 reviews, and every theme shows it its
   own way (ambient.css): Cork notes fray, pick up pin holes and lose a corner, Paper creases and, much later, gets
   a coffee ring, LCD cracks... The marks stay in the card's margins and background, never on top of the words.
   Off unless you turn it on in Settings → Look. Loaded before app.js; cfg is read only when called.

   Card birthdays: on the day a card turns one year old it carries a tiny cake and how many times you've seen it.
   A card's id is the moment it was made, so this needs nothing from Anki. */
const Ambient = (() => {
  const LEVELS = [25, 60, 120];
  let forced = null;   // previews and tests: Ambient.force(3)
  const levelOf = (n) => LEVELS.filter((x) => n >= x).length;
  // how worn this card looks (0 = fresh)
  const wearOf = (c) => forced ?? (cfg.wear && c ? levelOf(c.reps || 0) : 0);
  const force = (lv = null) => { forced = lv; };
  // Where a card was folded (Paper's creases): picked from the card id, so the same card always shows the same folds
  // and no two cards share them. Sets --f1a/--f1p (first fold's angle and place), --f2a/--f2p (a second, crossing
  // fold; +180deg turns a valley into a ridge) and --fnx/--fny (where the unevenness along them falls).
  const folds = (el, id) => {
    let h = (Math.abs(Math.round(+id || 0)) % 4294967296) ^ Math.floor(Math.abs(+id || 0) / 4294967296) * 0x9e3779b9;
    const r = () => {   // mulberry32
      h = (h + 0x6d2b79f5) | 0; let t = Math.imul(h ^ (h >>> 15), 1 | h);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const a1 = r() * 180, a2 = a1 + 50 + r() * 80;   // the second fold crosses the first at 50-130 degrees
    const set = (k, v) => el.style.setProperty(k, v);
    set('--f1a', `${(a1 + (r() < 0.5 ? 180 : 0)).toFixed(1)}deg`); set('--f1p', `${(24 + r() * 52).toFixed(1)}%`);
    set('--f2a', `${(a2 + (r() < 0.5 ? 180 : 0)).toFixed(1)}deg`); set('--f2p', `${(22 + r() * 56).toFixed(1)}%`);
    set('--fnx', `${Math.round(r() * 300)}px`); set('--fny', `${Math.round(r() * 300)}px`);
  };
  // how many times you've seen this card if it turns one today (Anki's day, from 4am), otherwise 0
  const birthday = (c) => {
    const [y, m, d] = ankiDay(+c.id).split('-').map(Number);
    const on = new Date(y + 1, m - 1, d, 12).toLocaleDateString('en-CA');   // made on 29 February: 1 March
    return on === ankiDay() ? c.reps || 0 : 0;
  };
  return { birthday, wearOf, levelOf, force, folds, LEVELS };
})();
