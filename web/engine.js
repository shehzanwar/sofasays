/* The recommender. No network, no model, no randomness you can't seed.
   A film: { i, t title, y year, g genres[], k known 0-1, q quality 0-1, v vector, r quality for ordering (only where it differs from q), tags [[word, strength]], id imdb id, s series, n number in series, teach true if it only teaches }
   A film that only teaches counts for taste, what has been seen and series order, but is never suggested or shown. */
(function (root) {
  const dot = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };
  const norm = v => { const l = Math.sqrt(dot(v, v)) || 1; return Float32Array.from(v, x => x / l); };
  const mean = vs => { const m = new Float32Array(vs[0].length); for (const v of vs) for (let i = 0; i < m.length; i++) m[i] += v[i] / vs.length; return m; };
  const add = (into, v, w) => { for (let i = 0; i < into.length; i++) into[i] += v[i] * w; };

  /* How many films are prepared before a pause is offered. */
  const PIECE = 100;

  const shown = f => !f.teach;
  /* Each list's series, gathered once: looking through thousands of films for every film is too slow on a phone. */
  const gathered = new WeakMap();
  function seriesOf(f, films) {
    let got = gathered.get(films);
    if (!got || got.length !== films.length) {
      got = { length: films.length, by: new Map() };
      for (const x of films) if (x.s) { if (!got.by.has(x.s)) got.by.set(x.s, []); got.by.get(x.s).push(x); }
      gathered.set(films, got);
    }
    return got.by.get(f.s) || [];
  }

  /* Scale every vector to length 1. Subtracting the average first makes films easier to tell apart. */
  function prepare(films, center = true) {
    const steps = prepareSteps(films, center);
    for (;;) { const { done, value } = steps.next(); if (done) return value; }
  }
  /* The same, a piece at a time, so a page can draw and answer taps in between. */
  function* prepareSteps(films, center = true) {
    const m = center ? new Float32Array(films[0].v.length) : null;
    if (m) for (let i = 0; i < films.length; i++) {
      for (let j = 0, v = films[i].v; j < m.length; j++) m[j] += v[j] / films.length;
      if (i % PIECE === PIECE - 1) yield;
    }
    gathered.delete(films);
    for (let i = 0; i < films.length; i++) {
      const f = films[i];
      f.i = i; f.u = norm(m ? f.v.map((x, j) => x - m[j]) : f.v);
      if (i % PIECE === PIECE - 1) yield;
    }
    return films;
  }

  const inGenre = (f, genre) => !genre || f.g.includes(genre);
  const genresOf = films => { const c = {}; for (const f of films.filter(shown)) for (const g of f.g) c[g] = (c[g] || 0) + 1; return c; };

  /* Each word's average strength over some films. */
  function shares(fs) {
    const o = {};
    for (const f of fs) for (const [w, s] of f.tags || []) o[w] = (o[w] || 0) + s / fs.length;
    return o;
  }

  const strength = (f, w) => (f.tags || []).find(t => t[0] === w)?.[1] || 0;
  /* A niche is a feel word the film has plainly, not just a hint of it. */
  const inNiche = (f, word) => !word || strength(f, word) >= 2;
  const oneEach = fs => { const used = new Set(); return fs.filter(f => !f.s || (!used.has(f.s) && used.add(f.s))); };

  /* Every label of one or two words, with the films that carry all of them, in the order given. */
  function labelsFor(ranked) {
    const words = [...new Set(ranked.flatMap(f => (f.tags || []).filter(t => t[1] > 0).map(t => t[0])))];
    return words.flatMap((w, i) => [[w], ...words.slice(i + 1).map(x => [w, x])])
      .map(label => ({ label, key: [...label].sort().join(), carriers: ranked.filter(f => label.every(w => strength(f, w) > 0)) }));
  }

  /* One group's labels with the posters that would show each, best first. Every word is a tag of every poster.
     k: the group. A film from another group can stand in, and the further it is from this group's center the less it scores.
     usual: how typical the group's best films are. wordy: words that would say little here, as the genre already does. */
  function options(k, show, wordy) {
    const out = [];
    for (const { label, key, carriers } of k.labels) {
      /* Films not seen yet come first, then the most typical. */
      const films = oneEach([...carriers].sort((a, b) => k.last.has(a) - k.last.has(b) || (k.shown.get(a) || 0) - (k.shown.get(b) || 0))).slice(0, show).sort((a, b) => k.near.get(b) - k.near.get(a));
      if (films.length < show) continue;
      const avg = of => films.reduce((s, f) => s + of(f), 0) / films.length;
      const score = label.reduce((s, w) => s + k.lift(w) + 0.3 * avg(f => strength(f, w)), 0) / label.length - 0.8 * label.filter(w => wordy.has(w)).length
        + (label.length > 1 ? 1 : 0) // two words wherever they are true
        - (label.some(w => k.lift(w) > 0) ? 0 : 1) // words just as common elsewhere set nothing apart
        + avg(f => k.near.get(f)) - k.usual
        + (films.includes(k.top) ? 0.5 : 0)
        - 6 * avg(f => +k.last.has(f)) - 0.1 * avg(f => k.shown.get(f) || 0) - (k.said.has(key) ? 4 : 0);
      out.push({ score, key, label, films, traits: [...label].sort((a, b) => k.lift(b) - k.lift(a)) });
    }
    return out.sort((a, b) => b.score - a.score);
  }
  /* One option for each group, the best together, with no word, film or series in two of them. null if there is none. */
  function together(all) {
    let best = null, top = -Infinity;
    const rest = all.map((_, j) => all.slice(j).reduce((s, o) => s + (o[0]?.score ?? -Infinity), 0));
    const clash = (a, b) => a.label.some(w => b.label.includes(w)) || a.films.some(f => b.films.some(x => x === f || (f.s && f.s === x.s)));
    (function next(j, some, sum) {
      if (j === all.length) { if (sum > top) { top = sum; best = some; } return; }
      for (const o of all[j]) {
        if (sum + o.score + (rest[j + 1] || 0) <= top) break;
        if (!some.some(x => clash(x, o))) next(j + 1, [...some, o], sum + o.score);
      }
    })(0, [], 0);
    return best;
  }

  /* Question 2: split the genre into three distinct kinds of film, and show three films from each.
     No film, series or word is in two of them. avoid: words the last question used, which are kept for when nothing else fits. */
  function groups(films, genre, { seed = 0, k = 3, show = 3, niche, avoid = [] } = {}) {
    const big = films[0].u.length > 100; // real embeddings: do less work so phones stay quick
    const pool = films.filter(f => shown(f) && inGenre(f, genre) && inNiche(f, niche)).sort((a, b) => b.k * b.q - a.k * a.q || a.i - b.i).slice(0, big ? 300 : 600);
    if (pool.length < k * 2) return [];
    /* k-means from several starting films; keep the most even split, so no option is a lone oddity. */
    let sets, centers, even = -1;
    for (let start = 0; start < Math.min(big ? 6 : 16, pool.length); start++) {
      const c = [pool[start].u];
      while (c.length < k) {
        let best = null, far = Infinity;
        for (const f of pool) { const near = Math.max(...c.map(x => dot(x, f.u))); if (near < far) { far = near; best = f; } }
        c.push(best.u);
      }
      let s;
      for (let round = 0; round < (big ? 8 : 12); round++) {
        s = c.map(() => []);
        for (const f of pool) { let b = 0, top = -Infinity; c.forEach((x, j) => { const d = dot(x, f.u); if (d > top) { top = d; b = j; } }); s[b].push(f); }
        s.forEach((set, j) => { if (set.length) c[j] = norm(mean(set.map(f => f.u))); });
      }
      const small = Math.min(...s.map(x => x.length));
      if (small > even) { even = small; sets = s; centers = c; }
    }
    /* A genre too small for nine posters borrows the films most like it, for the posters only. */
    const wide = [...pool], whole = mean(pool.map(f => f.u)), room = k * show + show;
    if (oneEach(pool).length < k * show) wide.push(...films.filter(f => shown(f) && !inGenre(f, genre) && inNiche(f, niche)).sort((a, b) => dot(b.u, whole) - dot(a.u, whole)).slice(0, room - pool.length));
    const all = labelsFor(wide).filter(l => !l.label.includes(niche)), wordy = new Set([SAYS[genre], ...avoid]);
    const kinds = sets.map((set, j) => {
      const c = centers[j], typical = f => dot(c, f.u) + f.k * 0.5, near = new Map(wide.map(f => [f, typical(f) - 3 * (Math.max(...centers.map(x => dot(x, f.u))) - dot(c, f.u))]));
      const byNear = (a, b) => near.get(b) - near.get(a) || a.i - b.i, tops = oneEach([...set].sort(byNear)).slice(0, show);
      const here = shares(set), rest = shares(pool.filter(f => !set.includes(f)));
      return { c, set, near, top: tops[0], usual: tops.reduce((s, f) => s + typical(f), 0) / Math.max(1, tops.length), labels: all.map(l => ({ ...l, carriers: [...l.carriers].sort(byNear) })),
        ranked: [...wide].sort(byNear), lift: w => (here[w] || 0) - (rest[w] || 0), shown: new Map(), last: new Set() };
    });
    /* What is up depends on what was up before, so replay the earlier presses of "Different ones". */
    let screen, said = new Set();
    for (let press = 0; press <= seed; press++) {
      /* With too little left that hasn't been up, start over. */
      for (const x of kinds) x.said = said;
      const find = () => together(kinds.map(x => options(x, show, wordy)));
      let picked = find();
      if (!picked && press) { for (const x of kinds) { x.last = new Set(); x.shown.clear(); } picked = find(); }
      if (!picked) { // too few words to tell the three apart: the nearest films, with no label
        const used = new Set(), taken = f => used.has(f) || (f.s && used.has(f.s));
        picked = kinds.map(x => {
          const some = [];
          for (const f of [...x.ranked].sort((a, b) => x.last.has(a) - x.last.has(b))) if (some.length < show && !taken(f)) { some.push(f); used.add(f); if (f.s) used.add(f.s); }
          return { films: some, traits: [], key: '' };
        });
      }
      screen = kinds.map((x, j) => {
        const { films, traits, key } = picked[j];
        x.last = new Set(films);
        for (const f of films) x.shown.set(f, (x.shown.get(f) || 0) + 1);
        return { center: x.c, films, traits, size: x.set.length };
      });
      said = new Set(picked.map(p => p.key));
    }
    return screen;
  }

  /* The narrower kinds inside a genre: feel words that enough of it has, but not most of it.
     Those commoner here than overall come first, and one that mostly repeats an earlier one is dropped. */
  const NICHE = { least: 9, most: 4, share: 0.6, alike: 0.5 };
  function niches(films, genre) {
    if (!genre) return [];
    const list = films.filter(shown), pool = list.filter(f => inGenre(f, genre)), words = [...new Set(list.flatMap(f => (f.tags || []).map(t => t[0])))];
    const usual = w => list.filter(f => inNiche(f, w)).length / list.length;
    const all = words.filter(w => w !== SAYS[genre]).map(w => ({ w, m: pool.filter(f => inNiche(f, w)) }))
      .filter(x => x.m.length >= NICHE.least && x.m.length <= pool.length * NICHE.share
        && (x.m.length >= 30 || groups(films, genre, { niche: x.w }).every(g => g.traits.length))) // three groups need nine films and words of their own; 30 are always enough
      .map(x => ({ ...x, s: x.m.length / pool.length / usual(x.w) }))
      .sort((a, b) => b.s - a.s || b.m.length - a.m.length || (a.w < b.w ? -1 : 1));
    const out = [];
    for (const x of all) if (out.length < NICHE.most && !out.some(o => {
      const both = x.m.filter(f => o.m.includes(f)).length;
      return both / (x.m.length + o.m.length - both) > NICHE.alike;
    })) out.push(x);
    return out.length > 1 ? out.map(x => x.w) : []; // one niche is no choice
  }

  /* One person's taste right now: the group they tapped, films they loved, and any imported history.
     pull: how hard that history pulls. However long it is, it counts as one average, so a long file is no louder than a short one. */
  function taste({ group, loved = [], disliked = [], history = [] }, dims, pull = 0.35) {
    const q = new Float32Array(dims);
    if (group) add(q, group, 1);
    if (loved.length) add(q, mean(loved.map(f => f.u)), 0.8);
    if (history.length) add(q, norm(mean(history.map(f => f.u))), pull);
    if (disliked.length) add(q, norm(mean(disliked.map(f => f.u))), -0.2);
    return norm(q);
  }

  /* Several people: mostly the least happy person's score, so nobody hates the pick. */
  function fit(f, people) {
    const s = people.map(p => dot(f.u, p));
    return 0.7 * Math.min(...s) + 0.3 * s.reduce((a, b) => a + b, 0) / s.length;
  }

  /* The next unseen film in a series, if they have seen an earlier one. Never skips ahead. */
  function isNext(f, films, seen) {
    if (!f.s) return null;
    const before = seriesOf(f, films).filter(x => x.n < f.n);
    return before.length && before.every(x => seen.has(x.i)) ? before.sort((a, b) => b.n - a.n)[0] : null;
  }
  const skipsAhead = (f, films, seen) => !!f.s && seriesOf(f, films).some(x => x.n < f.n && !seen.has(x.i));

  const SAYS = { Romance: 'romantic', Comedy: 'funny', Horror: 'scary', Action: 'action-packed' }; // don't say "not romance, but romantic"
  function sharedTraits(a, b, n = 2, genre, without) {
    const m = new Map((b.tags || []).filter(([w]) => w !== SAYS[genre] && w !== without));
    return (a.tags || []).filter(([w]) => m.has(w)).map(([w, s]) => [w, s * m.get(w)]).sort((x, y) => y[1] - x[1]).slice(0, n).map(x => x[0]);
  }
  const and = ws => ws.length > 1 ? ws.slice(0, -1).join(', ') + ' and ' + ws[ws.length - 1] : ws[0] || '';
  const name = f => f.t.replace(/\.+$/, '');
  const not = genre => genre === 'Thriller' ? 'Not a thriller' : `Not ${genre.toLowerCase()}`;
  const noun = genre => genre === 'Thriller' ? 'thrillers' : genre.toLowerCase();
  /* The nearest anchor. words: what a reason could say the two share. A film that only teaches may have no tags, so where
     one is involved, an anchor with something to say comes before a nearer one with nothing. */
  function closest(f, anchors, words = () => []) {
    const near = anchors.filter(a => a.i !== f.i).map(a => [a, dot(a.u, f.u)]).sort((x, y) => y[1] - x[1]).map(x => x[0]);
    const telling = near.find(a => words(a).length);
    return telling && (telling.teach || near[0].teach) ? telling : near[0];
  }

  const nearestFirst = (f, anchors) => anchors.filter(a => a.i !== f.i).sort((a, b) => dot(b.u, f.u) - dot(a.u, f.u));
  /* What a film pick's reason can truly say: the nearest anchor with a word in common, and the words. */
  function common(f, anchors, genre, without) {
    for (const a of nearestFirst(f, anchors)) { const words = sharedTraits(f, a, 2, genre, without); if (words.length) return { a, words }; }
    return null;
  }
  /* With no word in common, what is still true. "Closest match" only where nothing else on offer is nearer that anchor;
     "best loved" only for a film that is both very good and very well known. */
  function plain(f, pool, anchors, loved) {
    const a = nearestFirst(f, anchors).find(a => pool.every(x => x === f || dot(a.u, x.u) <= dot(a.u, f.u)));
    return a ? `the closest match to ${name(a)}` : rank(f) >= 0.8 && f.k >= 0.8 ? loved : 'a good one for tonight';
  }

  /* Where the worst third and the best third of a genre begin, by how well its films match. A handful has no thirds. */
  function thirds(pool, of) {
    const n = pool.length, s = pool.map(of).sort((a, b) => a - b);
    return n < 6 ? [-Infinity, Infinity] : [s[Math.ceil(n / 3)], s[n - Math.floor(n / 3)]];
  }

  /* The dare's reason: one thing it shares with a film they chose, and one strong trait of its own that film lacks.
     Both are read from the tags. Kept to about three lines on a phone. */
  function gamble(f, anchors, genre, without) {
    const strong = (f.tags || []).filter(t => t[1] >= 2 && t[0] !== SAYS[genre] && t[0] !== without).sort((a, b) => b[1] - a[1]).map(t => t[0]);
    const known = anchors.filter(a => a.i !== f.i).map(a => {
      const shared = sharedTraits(f, a, 1, genre, without)[0] || sharedTraits(f, a, 1, undefined, without)[0];
      return shared && { a, shared, own: strong.filter(w => !strength(a, w)), near: strength(f, shared) * strength(a, shared) + dot(a.u, f.u) };
    }).filter(Boolean).sort((x, y) => !!y.own.length - !!x.own.length || y.near - x.near);
    const end = ' Worth the gamble.', lines = [];
    for (const { a, shared, own } of known) {
      /* "About growing up like City of God" would say something else, so it takes a comma. */
      const lead = `${cap(shared)}${shared.startsWith('about ') ? ',' : ''} like ${name(a)}`;
      if (own.length > 1) lines.push(`${lead}, but ${and(own.slice(0, 2))}.${end}`);
      if (own.length) lines.push(`${lead}, but ${own[0]}.${end}`, `${lead}, but ${own[0]}.`);
      else lines.push(`${lead}.${end}`);
    }
    if (!known.length && strong.length) lines.push(`Something else: ${and(strong.slice(0, 2))}.${end}`);
    if (!lines.length) return 'A good one you might not reach for.' + end;
    return lines.find(l => l.length <= 76) || lines.sort((a, b) => a.length - b.length)[0];
  }

  /* How the three picks weigh things, chosen on hidden ratings: docs/research/app-picks-tuning.txt, setting S8.
     match: a film's cosine to taste, in spreads from the middle of the films that pick could take. rank: quality.
     next: the next film of a series they loved. floor: the least fame Hear Me Out asks of a film when someone has told
     us nothing.
     history: the pull of imported films in the first two picks. The dare and shows keep taste's own, lighter one.
     aside: how close another film must come for it to replace one shown in the last week: docs/research/ranking-proposal.md */
  const WEIGHT = { match: 0.035, safe: { rank: 0.6, fame: 0.5 }, bridge: { rank: 0.3, fame: 0.35 }, next: 0.6, floor: 0.5, history: 1, aside: 0.01 };
  /* The next film of a series is favored in one genre only, so it can't fill the first pick in all of them.
     The genre is the one that says most about it, by the order in pipeline/film_facts.py: our lists put genres in a fixed order. */
  const TELLING = ['Animation', 'Horror', 'Sci-fi', 'Fantasy', 'Action', 'Romance', 'Comedy', 'Crime', 'Thriller', 'Drama'];
  const telling = f => TELLING.find(g => f.g.includes(g));
  /* How many films someone has to tell us about before we stop asking for fame at all. A guess, to test. */
  const TOLD = 20;

  /* A guessed quality has an honest, narrower spread in r. q stays the mark a film passes or misses. */
  const rank = f => f.r ?? f.q;

  /* Each film's match as spreads from the middle of a pool, so a long list doesn't make match matter more.
     A pool of one, or one where every film matches alike, gives 0. */
  function standing(pool, of) {
    const s = pool.map(of), mid = s.reduce((a, b) => a + b, 0) / s.length;
    const sd = Math.sqrt(s.reduce((a, b) => a + (b - mid) * (b - mid), 0) / s.length);
    return f => sd > 1e-6 ? (of(f) - mid) / sd : 0;
  }

  /* Question 4: three picks, each doing a different job.
     people: [{ group, loved, disliked, history, told }]   told: how many films they've marked or imported
     anchors: films to compare with in the reason
     shelf: only recommend from these films (your own loved list)
     only: the one role being refilled, so the other two don't hold titles back from it
     niche: a feel word every pick that stays in the genre must have. without: a word the reasons must not use
     recent: films shown in the last week, which step aside for one that scores almost the same */
  function picks(films, { genre, people, seen = new Set(), skip = new Set(), anchors = [], shelf = null, only = null, niche, without, recent = new Set() }) {
    const dims = films[0].u.length, ps = people.map(p => taste(p, dims, WEIGHT.history)), mild = people.map(p => taste(p, dims));
    const open = (shelf || films).filter(f => shown(f) && !skip.has(f.i) && (shelf || (!seen.has(f.i) && !skipsAhead(f, films, seen))));
    const loves = people.map(p => new Set((p.loved || []).concat(p.history || []).map(f => f.i)));
    const taken = new Set(), out = [];
    const best = (pool, score, role, tells) => {
      /* b is the best film, and other the best of those not shown lately. */
      let b = null, s = -Infinity, other = null, o = -Infinity;
      for (const f of pool) if (!taken.has(f.i)) {
        const x = score(f);
        if (tells && (x <= Math.min(s, o) || !tells(f))) continue;
        if (x > s) { s = x; b = f; }
        if (x > o && !recent.has(f.i)) { o = x; other = f; }
      }
      if (b && recent.has(b.i) && other && o >= s - WEIGHT.aside) b = other;
      if (b && (!only || only === role)) { taken.add(b.i); if (b.s) for (const f of seriesOf(b, films)) taken.add(f.i); }
      return b;
    };
    const push = (role, film, why, next) => film && out.push({ role, film, why, ...(next ? { next } : {}) });
    /* A film we can give a true reason for comes before any we can't. */
    const prefer = (pool, score, role, tells) => best(pool, score, role, tells) || best(pool, score, role);
    const followsLoved = f => { const prev = isNext(f, films, seen); return prev && loves.some(l => l.has(prev.i)) ? prev : null; };
    /* In a group everyone must have loved it, or one person's file would choose the first pick for the others. */
    const pulls = f => { const prev = followsLoved(f); return prev && (!genre || genre === telling(f)) && loves.every(l => l.has(prev.i)); };

    const match = f => fit(f, ps);
    const home = open.filter(f => inGenre(f, genre) && inNiche(f, niche)), near = standing(home, match);
    const safe = prefer(home, f => WEIGHT.match * near(f) + WEIGHT.safe.rank * rank(f) + WEIGHT.safe.fame * f.k + (!shelf && pulls(f) ? WEIGHT.next : 0), 'safe',
      f => followsLoved(f) || common(f, anchors, undefined, without));
    if (safe) {
      const prev = followsLoved(safe), told = common(safe, anchors, undefined, without);
      push('safe', safe, prev ? `${people.length > 1 ? 'One of you' : 'You'} loved ${prev.t}. This is the next one.`
        : told ? `${cap(and(told.words))}, like ${name(told.a)}.`
          : `${cap(plain(safe, home, anchors, genre ? `one of the best loved in ${noun(genre)}` : 'one of the best loved films here'))}.`, prev);
    }
    const from = genre || safe?.g[0];
    const away = open.filter(f => !f.g.includes(from)), far = standing(away, match);
    const bridge = prefer(away, f => WEIGHT.match * far(f) + WEIGHT.bridge.rank * rank(f) + WEIGHT.bridge.fame * f.k, 'bridge', f => common(f, anchors, from, without));
    if (bridge) {
      const told = common(bridge, anchors, from, without);
      push('bridge', bridge, `${genre ? `${not(from)}, but` : 'A change of genre:'} ${told ? `${and(told.words)} in the way ${name(told.a)} is` : plain(bridge, away, anchors, 'one of the best loved films here')}.`);
    }
    /* The dare is a calculated risk: a good film that matches less well, but never badly.
       Bands come from the whole genre, seen films included, so they don't shift as picks are used up.
       The middle third first, so it isn't a second safe bet; then anything else above the worst third. */
    const all = films.filter(f => shown(f) && inGenre(f, genre) && inNiche(f, niche));
    const close = f => fit(f, mild), [low, high] = thirds(all, close), floors = mild.map(p => thirds(all, f => dot(f.u, p))[0]);
    const good = home.filter(f => f.q >= 0.75 && close(f) >= low && mild.every((p, j) => dot(f.u, p) >= floors[j]));
    /* Quality decides, and match only settles a tie. While we know little about what someone has seen, the film must
       also be fairly well known: an unknown one is too much of a gamble. If none is, the floor is dropped. */
    const unseen = people.reduce((s, p) => s + Math.max(0, 1 - (p.told || 0) / TOLD), 0) / people.length;
    const famous = good.filter(f => f.k >= WEIGHT.floor * unseen), middle = f => close(f) < high;
    const worth = f => rank(f) + 0.001 * close(f);
    const dare = best(famous.filter(middle), worth, 'dare') || best(famous, worth, 'dare') || best(good, worth, 'dare');
    if (dare) push('dare', dare, gamble(dare, anchors, genre, without));
    return out;
  }
  const cap = s => s.charAt(0).toUpperCase() + s.slice(1);

  const api = { TOLD, not, noun, prepare, prepareSteps, niches, inNiche, groups, picks, taste, fit, genresOf, dot, isNext, inGenre, telling, sharedTraits, closest, name, and, cap, norm };
  root.Engine = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof window === 'undefined' ? globalThis : window);
