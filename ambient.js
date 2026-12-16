/* Wear and tear: each card ages with the number of times you've reviewed it (Anki's review count, `reps`).
   makeCard sets <article class="card" data-wear="1|2|3"> from 5 / 12 / 25 reviews, and every theme shows it its
   own way (ambient.css): Cork notes fray, pick up pin holes and lose a corner, Paper creases and, much later, gets
   a coffee ring, LCD cracks... The marks stay in the card's margins and background, never on top of the words.
   Settings → Look turns it off. Loaded before app.js; cfg is read only when called. */
const Ambient = (() => {
  const LEVELS = [5, 12, 25];
  let forced = null;   // previews and tests: Ambient.force(3)
  const levelOf = (n) => LEVELS.filter((x) => n >= x).length;
  // how worn this card looks (0 = fresh)
  const wearOf = (c) => forced ?? (cfg.wear !== false && c ? levelOf(c.reps || 0) : 0);
  const force = (lv = null) => { forced = lv; };
  return { wearOf, levelOf, force, LEVELS };
})();
