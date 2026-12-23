'use strict';
/* How each card's plain maths and code are drawn (cfg.fmt), chosen for a topic, a lecture, a tag or a deck:
   Settings → Look → Maths and code, or by tapping a tag while editing a card.

   cfg.fmt = {'tag:topic::python': {m: 'on' | 'off', c: 'off' | 'mix' | a language}, 'deck:biology': {…}}, names in small
   letters. Nothing set means Automatic: maths layout when the topic or the card itself looks like maths (mathsy in
   app.js), and code coloured by what the topic is called (byName below). LaTeX is always drawn, whatever this says.
   A card with several tags takes the closest setting: its plain tags first, then its lecture, its topic, its deck. */
const Fmt = (() => {
  // what "Code colours" offers
  const LANGS = [['', 'Automatic'], ['off', 'None'], ['mix', 'Mixed, work it out'], ['c', 'C and C++'], ['hs', 'Haskell'], ['java', 'Java and C#'], ['js', 'JavaScript'], ['py', 'Python'], ['sh', 'Shell'], ['sql', 'SQL']];
  const all = () => cfg.fmt || {};
  const get = (key) => all()[key.toLowerCase()] || {};
  function set(key, part, value) {
    const k = key.toLowerCase(), next = { ...all() }, v = { ...next[k] };
    if (value) v[part] = value; else delete v[part];
    if (Object.keys(v).length) next[k] = v; else delete next[k];
    cfg.fmt = next; saveCfg();
  }
  // every key a card can be set by, the closest first
  function keysOf(c) {
    const topic = c.tagT !== undefined ? c.tagT : byDecks() ? null : c.topic, lec = c.tagL !== undefined ? c.tagL : byDecks() ? null : c.lec;
    const tags = c.tags || [], out = tags.filter((t) => !/^(topic|lecture)::/i.test(t)).map((t) => 'tag:' + t);
    if (lec) out.push('tag:Lecture::' + lec);
    if (topic) out.push('tag:Topic::' + topic);
    for (let d = c.deck || ''; d; d = d.includes('::') ? d.slice(0, d.lastIndexOf('::')) : '') out.push('deck:' + d);
    return out;
  }
  function of(c, part) {
    if (!c || !cfg.fmt) return '';
    for (const k of keysOf(c)) { const v = get(k)[part]; if (v) return v; }
    return '';
  }
  // the language a topic's (or deck's) name says it's about
  const NAMES = [['py', /\bpython\d*\b/i], ['js', /\b(javascript|typescript|js|node\.?js|react)\b/i], ['java', /\b(java|c#|csharp|kotlin)(?![\w#])/i], ['sql', /\b(sql|mysql|postgres\w*|sqlite)\b/i],
    ['hs', /\bhaskell\b/i], ['c', /^c$|\bc\+\+|\bcpp\b|\bc (?:programming|language)\b|\bprogramming in c\b/i], ['sh', /\b(bash|shell scripting|unix|linux|command line)\b/i]];
  const named = (s) => { s = String(s || '').replace(/_/g, ' '); const hit = NAMES.find(([, re]) => re.test(s)); return hit ? hit[0] : null; };
  const byName = (c) => named((c.topic || '').split('::').pop()) || named((c.deck || '').split('::').pop());
  // "Maths" for tag:Topic::Maths, "3 · Mitosis" for its lecture tag, "exam 2" for tag:exam_2
  const label = (key) => {
    const s = key.replace(/^(tag|deck):/, '');
    if (key.startsWith('deck:')) return s.split('::').join(' › ');
    if (/^topic::/i.test(s)) return topicName(s.slice(7));
    if (/^lecture::/i.test(s)) return lecName(s.slice(9));
    return s.replace(/_/g, ' ').split('::').join(' › ');
  };
  const kindOf = (key) => (key.startsWith('deck:') ? 'deck' : /^tag:topic::/i.test(key) ? 'topic' : /^tag:lecture::/i.test(key) ? 'lecture' : 'tag');
  return { LANGS, get, set, of, keysOf, byName, label, kindOf, _: { named } };
})();
