/* TV is a different promise from a film. A film has to suit tonight. A show has to be worth finishing.
   So this scores "will you get to the end, and be glad?", and it knows about time, hooks, endings and when to stop.
   It shares only taste and grouping with engine.js. */
(function (root) {
  const E = root.Engine || require('./engine.js');
  const BUDGET = { any: [0, Infinity], weekend: [0, 12], weeks: [0, 40], long: [30, Infinity] };
  const DECLINE = 0.1; // the story does finish, but sags after its best seasons

  /* How much of a show we are recommending, and what that means. Time, score, facts and the season bar all follow from it.
     ending: they want a story that finishes. stopResolves is checked by hand; unchecked counts as no. */
  function plan(s, ending = false) {
    const early = !!s.stop && (!ending || !!s.stopResolves);
    const seasons = early ? s.stop : s.seasons, resolves = early ? !!s.stopResolves : s.end === 'E';
    const declines = ending && !!s.stop && !early && resolves;
    const advice = declines ? `The best run ends after season ${s.stop}, but the story finishes at the end.`
      : early ? `Stop after season ${s.stop}.` : s.end === 'O' ? 'Still going.' : s.end === 'C' ? 'No proper ending, so know that going in.' : 'Finished, start to end.';
    return { seasons, hours: (early ? s.stopEps : s.eps) * s.mins / 60, stops: early, resolves, declines, eligible: !ending || resolves, advice };
  }
  const hours = (s, ending) => plan(s, ending).hours;
  const fits = (s, budget, ending) => { const [a, b] = BUDGET[budget || 'any'], p = plan(s, ending); return p.eligible && p.hours >= a && p.hours <= b; };

  /* What stops people finishing: a slow start, no ending, a decline with no clean place to stop. */
  function finish(s, ending) {
    const slow = Math.min(0.3, 0.05 * (s.hook - 1) * Math.min(1, s.mins / 45)), open = ending ? 0 : s.end === 'C' ? 0.22 : s.end === 'O' ? 0.08 : 0;
    return 0.35 * s.q - slow - open - (plan(s, ending).declines ? DECLINE : 0);
  }

  /* Dropping a show says more than skipping a film, so it pushes back harder. */
  function taste(p, dims) {
    const q = Float32Array.from(E.taste(p, dims));
    for (const d of p.dropped || []) for (let i = 0; i < dims; i++) q[i] -= 0.4 * d.u[i] / p.dropped.length;
    return E.norm(q);
  }

  function facts(s, ending) {
    const p = plan(s, ending), h = p.hours, R = Math.round;
    return {
      hours: R(h), evenings: Math.max(1, Math.ceil(h / 2)), watch: p.seasons, of: s.seasons, stops: p.stops,
      length: h < 3 ? `About ${R(h * 60 / 10) * 10} minutes in all` : `About ${R(h)} hours`,
      advice: p.advice,
      hook: s.hook <= 1 ? 'Gets going in the first episode.' : `Give it ${s.hook} episodes.`
    };
  }

  /* people: [{ group, loved, dropped, history }]   ending: true means the story must finish where we say to stop
     only: the one role being refilled, so the other two don't hold shows back from it
     niche: a feel word every pick that stays in the genre must have. without: a word the reasons must not use */
  function picks(shows, { genre, budget = 'any', ending = false, people, seen = new Set(), skip = new Set(), anchors = [], only = null, niche, without }) {
    const dims = shows[0].u.length, ps = people.map(p => taste(p, dims));
    const open = shows.filter(s => !seen.has(s.i) && !skip.has(s.i) && plan(s, ending).eligible), taken = new Set(), out = [];
    const score = s => E.fit(s, ps) + finish(s, ending);
    const best = (pool, role) => { const s = pool.filter(x => !taken.has(x.i)).sort((a, b) => score(b) - score(a))[0]; if (s && (!only || only === role)) taken.add(s.i); return s; };
    const why = (s, lead, not) => { const near = E.closest(s, anchors), sh = near ? E.sharedTraits(s, near, 2, not, without) : []; return near ? (sh.length ? `${lead}${lead ? E.and(sh) : E.cap(E.and(sh))}, like ${E.name(near)}.` : `${lead || 'C'}${lead ? 'close' : 'lose'} to ${E.name(near)}.`) : ''; };
    const push = (role, s, text) => s && out.push({ role, film: s, why: text, facts: facts(s, ending) });
    const home = open.filter(s => E.inGenre(s, genre) && E.inNiche(s, niche)), inTime = s => fits(s, budget, ending);

    /* The first two always fit the time given. If nothing does, the place stays empty and the app says so. */
    const first = best(home.filter(inTime), 'start');
    if (first) push('start', first, why(first, ''));
    const from = genre || first?.g[0];
    const bridge = from && best(open.filter(s => !s.g.includes(from) && inTime(s)), 'bridge');
    if (bridge) push('bridge', bridge, why(bridge, genre ? `${E.not(from)}, but ` : 'A change of genre: ', from));
    /* The third pick argues with the time you gave: something short, or if you asked for short, something worth more. */
    const long = x => hours(x, ending) > 12;
    /* Looking outside the genre would leave the niche too. The place stays empty, and the app decides how to widen. */
    const elsewhere = test => niche ? [] : open.filter(test);
    if (budget === 'weekend') { const s = best(home.filter(long), 'long') || best(elsewhere(long), 'long'); if (s) push('long', s, `Longer than a weekend, and worth it. ${why(s, '')}`); }
    else { const short = x => !long(x), s = best(home.filter(short), 'quick') || best(elsewhere(short), 'quick'); if (s) push('quick', s, why(s, '')); }
    return out;
  }
  const api = { picks, plan, hours, facts, finish, fits, BUDGET };
  root.TV = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof window === 'undefined' ? globalThis : window);
