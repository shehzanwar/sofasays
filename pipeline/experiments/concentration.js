/* Why do the picks meet so few of the films, and what would widen them? docs/research/catalog-concentration.md

     node pipeline/experiments/concentration.js           everything: about an hour on a shared machine, at most 4 processes
     node pipeline/experiments/concentration.js report    the tables again, from the saved parts (a few seconds)

   Reads web/ and raw/films/rounds.json (made by app_picks.py). web/ is never changed: a variant is a copy of the
   text of engine.js or flow.js as committed at COMMIT, with exact strings replaced, held in memory. Writes parts to raw/films/concentration/
   and docs/research/catalog-concentration-results.txt. Films only.

   DECLARED BEFORE THE FIRST RUN
   Six variants, each with the settings in VARIANTS below: noword, rotate, repeat, famehist, discovery, match.
   People and simulated rounds are split in two by an even or odd number. A is for choosing, B for reporting.
   A setting passes if, on A, hits (mean of new and with history) fall by at most 1.0 point and the disliked share
   rises by at most 2.0 points (the limits of app-picks.md). Of those that pass, take the most effective catalog
   size (mean of new and imported visitors, A); for repeat, the fewest repeats. If none passes, take the smallest
   fall in hits and say so. */
'use strict';
const fs = require('node:fs'), path = require('node:path'), { spawn, execFileSync } = require('node:child_process');
const { patched, ask, longList } = require('./app_picks.js');
const ROOT = path.resolve(__dirname, '../..'), WEB = path.join(ROOT, 'web');
const PARTS = path.join(ROOT, 'raw/films/concentration'), ROUNDS = path.join(ROOT, 'raw/films/rounds.json');
const OUT = path.join(ROOT, 'docs/research/catalog-concentration-results.txt');
const AT_ONCE = 4, DRAWS = 1000, ROLES = ['safe', 'bridge', 'dare'];

/* ---------------------------------------------------------------- patches */

const BEST = 'const best = (pool, score, role, tells) => { let b = null, s = -Infinity; for (const f of pool) if (!taken.has(f.i)) { const x = score(f); if (x > s && (!tells || tells(f))) { s = x; b = f; } }';
const rotate = margin => [BEST, `const best = (pool, score, role, tells) => { const got = []; let b = null, top = -Infinity, low = Infinity;
    for (const f of pool) if (!taken.has(f.i)) { const x = score(f); if (x >= top - ${margin} && (!tells || tells(f))) { got.push([f, x]); if (x > top) top = x; } }
    for (const [f, x] of got) if (x >= top - ${margin}) { const h = globalThis.__mix(f.i); if (h < low) { low = h; b = f; } }`];
const NOWORD = ['const prefer = (pool, score, role, tells) => best(pool, score, role, tells) || best(pool, score, role);', 'const prefer = (pool, score, role) => best(pool, score, role);'];
const DARE = 'const dare = best(famous.filter(middle), worth, \'dare\') || best(famous, worth, \'dare\') || best(good, worth, \'dare\');';
const slot = quiet => [DARE, `const quiet = ${quiet};
    const dare = best(quiet.filter(middle), worth, 'dare') || best(quiet, worth, 'dare') || best(famous.filter(middle), worth, 'dare') || best(famous, worth, 'dare') || best(good, worth, 'dare');`];
const famehist = x => [
  ['const match = f => fit(f, ps);', `const match = f => fit(f, ps);\n    const famed = people.every(p => (p.told || 0) >= TOLD) ? ${x} : 1;`],
  ['WEIGHT.safe.fame * f.k + (', 'WEIGHT.safe.fame * famed * f.k + ('],
  ['WEIGHT.bridge.rank * rank(f) + WEIGHT.bridge.fame * f.k', 'WEIGHT.bridge.rank * rank(f) + WEIGHT.bridge.fame * famed * f.k']];
const weight = (from, to) => [from, to];
const POSTERS = ['...(shelf || reuse ? [] : examples.map(f => f.i))]),', ']),'];
const PENALTY = ['skip: new Set([...skip, ', 'skip: new Set([...(root.__pen || []), ...skip, '];

const CAUSES = {
  noword: { name: 'no feel-word preference (engine.js:281)', patch: [NOWORD] },
  nofame: { name: 'no fame weight, Your Vibe and Switch It Up (252)', patch: [weight('fame: 0.5 }, bridge: { rank: 0.3, fame: 0.35 }', 'fame: 0 }, bridge: { rank: 0.3, fame: 0 }')] },
  noqual: { name: 'no quality weight, same two picks (252)', patch: [weight('safe: { rank: 0.6, fame: 0.5 }, bridge: { rank: 0.3,', 'safe: { rank: 0, fame: 0.5 }, bridge: { rank: 0,')] },
  matchonly: { name: 'no fame and no quality: match alone', patch: [weight('safe: { rank: 0.6, fame: 0.5 }, bridge: { rank: 0.3, fame: 0.35 }', 'safe: { rank: 0, fame: 0 }, bridge: { rank: 0, fame: 0 }')] },
  match0: { name: 'no match in the score of those two (252)', patch: [weight('match: 0.035,', 'match: 0,')] },
  match4: { name: 'match weight four times as much (252)', patch: [weight('match: 0.035,', 'match: 0.14,')] },
  nofloor: { name: 'Hear Me Out: no fame floor (310)', patch: [weight('floor: 0.5 };', 'floor: 0 };')] },
  noq75: { name: 'Hear Me Out: no 0.75 quality floor (306)', patch: [weight('f.q >= 0.75 && ', '')] },
  noband: { name: 'Hear Me Out: no match bands (305-312)', patch: [weight('const [low, high] = thirds(all, match), floors = ps.map(p => thirds(all, f => dot(f.u, p))[0]);', 'const low = -Infinity, high = Infinity, floors = ps.map(() => -Infinity);')] },
  bymatch: { name: 'Hear Me Out: ordered by match, not quality (311)', patch: [weight('const worth = f => rank(f) + 0.001 * match(f);', 'const worth = f => match(f);')] },
  nogroup: { name: 'tapped group left out of taste (170)', patch: [weight('if (group) add(q, group, 1);', '')] },
  ties: { name: 'random choice among scores within 0.05 (278)', patch: [rotate(0.05)] },
  posters: { name: 'example posters may be picked (flow.js:332)', flow: [POSTERS] },
  /* Added while the first run was going, on a second question. Measured only: never one of the choices. */
  smallnext: { name: 'next-in-series bonus 0.2, not 0.6 (252)', patch: [weight('next: 0.6,', 'next: 0.2,')] },
  nonext: { name: 'no next-in-series bonus (252)', patch: [weight('next: 0.6,', 'next: 0,')] }
};
const VARIANTS = {
  app: { name: 'the app as it is', set: 'app' },
  noword: { name: 'no feel-word preference', set: 'noword', patch: [NOWORD] },
  'rotate.02': { name: 'rotate within 0.02', set: 'rotate', patch: [rotate(0.02)] },
  'rotate.05': { name: 'rotate within 0.05', set: 'rotate', patch: [rotate(0.05)] },
  'rotate.10': { name: 'rotate within 0.10', set: 'rotate', patch: [rotate(0.1)] },
  'repeat1': { name: 'hide last 1 day of picks', set: 'repeat', window: 1, flow: [PENALTY] },
  'repeat3': { name: 'hide last 3 days of picks', set: 'repeat', window: 3, flow: [PENALTY] },
  'repeat13': { name: 'hide last 13 days of picks', set: 'repeat', window: 13, flow: [PENALTY] },
  'famehist.50': { name: 'fame x0.50 with history', set: 'famehist', patch: famehist(0.5) },
  'famehist.25': { name: 'fame x0.25 with history', set: 'famehist', patch: famehist(0.25) },
  'famehist0': { name: 'fame x0 with history', set: 'famehist', patch: famehist(0) },
  'disc50h': { name: 'dare under 0.5 fame, with history', set: 'discovery', patch: [slot('unseen === 0 ? good.filter(f => f.k < 0.5) : []')] },
  'disc70h': { name: 'dare under 0.7 fame, with history', set: 'discovery', patch: [slot('unseen === 0 ? good.filter(f => f.k < 0.7) : []')] },
  'disc70a': { name: 'dare 0.3-0.7 fame, everyone', set: 'discovery', patch: [slot('good.filter(f => f.k < 0.7 && f.k >= 0.3 * unseen)')] },
  'match.07': { name: 'match weight 0.07', set: 'match', patch: [weight('match: 0.035,', 'match: 0.07,')] },
  'match.14': { name: 'match weight 0.14', set: 'match', patch: [weight('match: 0.035,', 'match: 0.14,')] }
};
const SETS = ['noword', 'rotate', 'repeat', 'famehist', 'discovery', 'match'];
const BASELINES = { popular: 'most popular in the genre', quality: 'best quality in the genre', sampled: 'sampled by popularity', random: 'random eligible' };
const defs = key => VARIANTS[key] || CAUSES[key] || {};

/* ---------------------------------------------------------------- loading */

const hash = (...xs) => { let h = 2166136261; for (const x of xs) { h = Math.imul(h ^ x, 16777619); h ^= h >>> 13; h = Math.imul(h, 0x5bd1e995); h ^= h >>> 15; } return h >>> 0; };
function random(seed) {
  return () => {
    seed = seed + 0x6D2B79F5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
let SALT = 0;
globalThis.__mix = i => hash(SALT, i);

/* The ranking code as committed, so that work going on in web/ can't move the numbers while this runs. */
const COMMIT = 'f911101';
const source = name => execFileSync('git', ['show', `${COMMIT}:web/${name}`], { cwd: ROOT, encoding: 'utf8' });
function engineWith(patch) {
  const module = { exports: {} };
  new Function('module', patched(source('engine.js'), patch || []))(module);
  return module.exports;
}
/* flow.js on a given engine, with groups and niches worked out once: they depend only on the film list. */
function flowWith(E, flowPatch) {
  const groups = new Map(), niches = new Map();
  const memo = {
    ...E,
    groups: (films, genre, o = {}) => { const k = `${genre}|${o.seed || 0}|${o.niche || ''}`; if (!groups.has(k)) groups.set(k, E.groups(films, genre, o)); return groups.get(k); },
    niches: (films, genre) => { if (!niches.has(genre)) niches.set(genre, E.niches(films, genre)); return niches.get(genre); }
  };
  const window = { Engine: memo, TV: require(path.join(WEB, 'tv-engine.js')), Importers: require(path.join(WEB, 'importers.js')), Films: require(path.join(WEB, 'next/films.js')) };
  const module = { exports: {} };
  new Function('window', 'module', patched(source('next/flow.js'), flowPatch || []))(window, module);
  return { Flow: module.exports, window, E: memo };
}
function app(key) {
  const def = defs(key), E = engineWith(def.patch), films = E.prepare(longList());
  require(path.join(WEB, 'sample-tv.js'));
  return { def, films, tv: E.prepare(globalThis.SAMPLE_TV), ...flowWith(E, def.flow) };
}
const box = at => ({ getItem: k => at[k] ?? null, setItem: (k, v) => { at[k] = v; }, removeItem: k => { delete at[k]; } });

/* What a visitor of one kind has told the app, as who_sees_what.js has it. */
function marksFor(who, person, films) {
  if (!person) return null;
  const key = i => `${films[i].t}|${films[i].y}`, keys = is => Object.fromEntries(is.map(i => [key(i), 1]));
  const { seen, loved, disliked, told } = person;
  if (who === 'imported') return { movie: { seen: keys(seen), fileLoved: keys(loved), fileDisliked: keys(disliked) }, tv: {}, unknown: Math.max(0, told - seen.length) };
  const few = new Set([...seen].sort((a, b) => films[b].k - films[a].k).slice(0, 15));
  return { movie: { seen: keys([...few]), loved: keys(loved.filter(i => few.has(i))), disliked: keys(disliked.filter(i => few.has(i))) }, tv: {} };
}
const readPeople = () => JSON.parse(fs.readFileSync(ROUNDS)).people.filter(p => p.seen.length >= 20);

/* ---------------------------------------------------------------- one visit, many visitors */

const WHO = ['new', 'established', 'imported', 'swapping'];
/* Rounds as pipeline/who_sees_what.js plays them, with the same seeds, so the app's own numbers come out the same.
   Returns [film, role, half] for every pick shown, and for the app the context of each round. */
function visits(key, who, n) {
  const { films, tv, Flow } = app(key), rand = random(7 + WHO.indexOf(who)), some = xs => xs[Math.floor(rand() * xs.length)];
  const people = who === 'established' || who === 'imported' ? readPeople() : [], out = [], contexts = [];
  for (let r = 0; r < n; r++) {
    const half = r % 2, store = {};
    SALT = hash(7, r, WHO.indexOf(who));
    if (people.length) {
      let p;
      do p = Math.floor(rand() * people.length); while (p % 2 !== half);
      store['whatcha-v2'] = JSON.stringify(marksFor(who, people[p], films));
    }
    const flow = Flow.create({ cats: { movie: films, tv }, local: box(store), session: box({}), day: 2 * Math.floor(rand() * 180) + half });
    flow.setGenre(some([null, ...flow.genres()]));
    if (rand() < 0.5 && flow.niches().length) flow.setNiche(some(flow.niches())); else flow.setNiche(null);
    for (let i = Math.floor(rand() * 3); i > 0; i--) flow.more();
    flow.setLike(0, rand() < 0.1 ? null : Math.floor(rand() * 3));
    const show = p => { if (p && p.i !== null) out.push([p.i, p.role, half, /This is the next one/.test(p.why) ? 1 : 0]); };
    const first = out.length;
    flow.S.picks.forEach(show);
    for (let i = first; i < out.length; i++) out[i][4] = 1; /* the first round */
    if (who === 'swapping') for (let i = 0; i < 6; i++) { const role = ROLES[i % 3]; flow.swap(role); show(flow.S.picks.find(p => p.role === role)); }
    if (key === 'app' && (who === 'new' || who === 'imported')) {
      const shown = flow.kinds().flatMap(g => g.films.map(f => f.i));
      const seen = who === 'imported' ? Object.keys(JSON.parse(store['whatcha-v2']).movie.seen) : [];
      contexts.push({ half, genre: flow.S.genre, niche: flow.S.niche || null, shown, seen });
    }
  }
  return { picks: out, contexts };
}

/* ---------------------------------------------------------------- one person, fourteen days */

const DAYS = 14, HABITUALS = 60;
const COMBOS = ['new', 'imported'].flatMap(w => ['same', 'fresh'].flatMap(h => [false, true].map(s => [w, h, s])));
/* habit: 'same' answers every day, or 'fresh' answers. swaps: each of the three swapped once a day. */
function fortnight(key, who, habit, swaps) {
  const { def, films, tv, Flow, window } = app(key);
  const people = who === 'imported' ? readPeople() : [];
  let again = 0, later = 0, distinct = 0, picks = 0;
  const all = [];
  for (let u = 0; u < HABITUALS; u++) {
    const rand = random(1000 + u), some = xs => xs[Math.floor(rand() * xs.length)], store = {}, shown = [], ever = new Set();
    if (people.length) store['whatcha-v2'] = JSON.stringify(marksFor(who, people[(u * 11) % people.length], films));
    let usual = null;
    for (let day = 0; day < DAYS; day++) {
      SALT = hash(11, u, day);
      window.__pen = def.window ? shown.slice(Math.max(0, day - def.window), day).flat() : [];
      const flow = Flow.create({ cats: { movie: films, tv }, local: box(store), session: box({}), day, now: () => day * 864e5 + 1e12 });
      const answers = habit === 'same' && usual ? usual : { genre: some([null, ...flow.genres()]), tap: Math.floor(rand() * 3) };
      usual = answers;
      flow.setGenre(answers.genre); flow.setNiche(null); flow.setLike(0, answers.tap);
      const today = [];
      const show = p => { if (p && p.i !== null) today.push(p.i); };
      flow.S.picks.forEach(show);
      if (swaps) for (const role of ROLES) { flow.swap(role); show(flow.S.picks.find(p => p.role === role)); }
      for (const i of today) { picks++; if (day) { later++; if (ever.has(i)) again++; } all.push(i); }
      for (const i of today) ever.add(i);
      shown.push(today);
    }
    distinct += ever.size;
  }
  return { repeat: again / later, each: distinct / HABITUALS, picks: picks / HABITUALS, distinct: new Set(all).size };
}

/* ---------------------------------------------------------------- enjoyment on hidden ratings */

/* As app_picks.js: fame and candidates at the date, person x genre rounds, the group nearest what they loved. */
function enjoyInput(E) {
  const input = JSON.parse(fs.readFileSync(ROUNDS, 'utf8')), out = new Set(input.out);
  const films = E.prepare(longList().map(f => ({ ...f, k: input.fame[f.i] ?? f.k, teach: !!f.teach || out.has(f.i) })));
  const groups = Object.fromEntries(input.genres.map(g => [g, E.groups(films, g, { seed: 0 })]));
  const nine = Object.fromEntries(input.genres.map(g => [g, new Set(groups[g].flatMap(x => x.films.map(f => f.i)))]));
  const rounds = [];
  input.people.forEach((person, p) => {
    for (const g of input.genres) if (groups[g].length && person.later.some(i => films[i].g.includes(g) && !films[i].teach && !nine[g].has(i))) rounds.push([p, g]);
  });
  const sets = input.people.map(p => ({ later: new Set(p.later), rated: new Set(p.later_rated), disliked: new Set(p.later_disliked) }));
  const tapped = (p, genre) => {
    const person = input.people[p], loved = person.loved.map(i => films[i]), here = loved.filter(f => f.g.includes(genre)), from = here.length ? here : loved;
    const kinds = groups[genre];
    if (!from.length) return kinds[Math.floor(random(7 + 1000003 * person.user + 31 * genre.length + genre.charCodeAt(0))() * kinds.length)];
    const mean = new Float32Array(from[0].u.length);
    for (const f of from) for (let i = 0; i < mean.length; i++) mean[i] += f.u[i] / from.length;
    let best = 0;
    kinds.forEach((g, j) => { if (E.dot(g.center, mean) > E.dot(kinds[best].center, mean)) best = j; });
    return kinds[best];
  };
  return { input, films, groups, rounds, sets, tapped };
}

/* Per person sums. Each round gives: hit (any pick), hit by role, rated and disliked by role, and quality and fame.
   visit: the picks of one visit, as film numbers by role (-1 empty). Several visits are averaged. */
function tally() {
  const by = new Map();
  return {
    add(p, sets, films, visitsPicks) {
      if (!by.has(p)) by.set(p, { rounds: 0, hit: 0, ever: 0, roleHit: [0, 0, 0], rated: [0, 0, 0], disliked: [0, 0, 0], q: 0, k: 0, quiet: 0, n: 0 });
      const t = by.get(p), V = visitsPicks.length, ever = visitsPicks.flat().some(i => sets.later.has(i));
      t.rounds++; t.ever += ever;
      for (const picks of visitsPicks) {
        t.hit += picks.some(i => sets.later.has(i)) / V;
        picks.forEach((i, j) => {
          if (i < 0) return;
          t.roleHit[j] += sets.later.has(i) / V; t.rated[j] += sets.rated.has(i) / V; t.disliked[j] += sets.disliked.has(i) / V;
          t.q += (films[i].r ?? films[i].q) / V; t.k += films[i].k / V; t.quiet += (films[i].k < 0.5) / V; t.n += 1 / V;
        });
      }
    },
    out: () => [...by].map(([p, t]) => [p, t])
  };
}

const VISITS = 7, EVERY_ROUND = 3;
function enjoy(key) {
  const def = defs(key), E = engineWith(def.patch), base = enjoyInput(engineWith()), { films, rounds, sets, tapped, input, groups } = base;
  const result = {};
  const repeated = def.set === 'repeat' || key === 'app7';
  for (const history of [true, false]) {
    const t = tally();
    rounds.forEach(([p, genre], n) => {
      if (repeated && n % EVERY_ROUND) return;
      SALT = hash(13, n);
      const person = input.people[p], shown = groups[genre].flatMap(g => g.films.map(f => f.i));
      const o = ask(films, person, genre, tapped(p, genre), shown, history);
      const visit = extra => {
        const found = E.picks(films, { ...o, skip: new Set([...o.skip, ...extra]) });
        return ROLES.map(role => found.find(x => x.role === role)?.film.i ?? -1);
      };
      const got = [visit([])];
      if (def.set === 'repeat') for (let d = 1; d < VISITS; d++) got.push(visit(got.slice(Math.max(0, d - def.window), d).flat().filter(i => i >= 0)));
      t.add(p, sets[p], films, got);
    });
    result[history ? 'history' : 'fresh'] = t.out();
  }
  return result;
}

/* The simple lists: two from the genre and one outside it, on the same rounds, never seen, shown or out of series. */
function listMaker(films) {
  const byFame = [...films].sort((a, b) => b.k - a.k || (b.r ?? b.q) - (a.r ?? a.q) || a.i - b.i);
  const byQuality = [...films].sort((a, b) => (b.r ?? b.q) - (a.r ?? a.q) || a.i - b.i);
  const series = new Map();
  for (const f of films) if (f.s) { if (!series.has(f.s)) series.set(f.s, []); series.get(f.s).push(f); }
  return (kind, genre, niche, shown, seen, salt) => {
    const rand = random(salt), taken = new Set(shown);
    const ok = f => !f.teach && !taken.has(f.i) && !seen.has(f.i) && !(f.s && series.get(f.s).some(x => x.n < f.n && !seen.has(x.i)));
    const take = (test) => {
      let best = null;
      if (kind === 'popular' || kind === 'quality') best = (kind === 'popular' ? byFame : byQuality).find(f => ok(f) && test(f));
      else {
        const pool = films.filter(f => ok(f) && test(f));
        if (kind === 'random') best = pool[Math.floor(rand() * pool.length)];
        else { let at = rand() * pool.reduce((s, f) => s + f.k, 0); best = pool.find(f => (at -= f.k) <= 0) || pool[pool.length - 1]; }
      }
      if (best) taken.add(best.i);
      return best;
    };
    const inside = f => (!genre || f.g.includes(genre)) && (!niche || (f.tags || []).some(t => t[0] === niche && t[1] >= 2));
    const safe = take(inside), from = genre || safe?.g[0];
    const bridge = take(f => !f.g.includes(from)), dare = take(inside);
    return [safe, bridge, dare].map(f => f ? f.i : -1);
  };
}
function enjoyList(kind) {
  const { films, rounds, sets, input, groups } = enjoyInput(engineWith()), make = listMaker(films), result = {};
  for (const history of [true, false]) {
    const t = tally();
    rounds.forEach(([p, genre], n) => {
      const seen = new Set(input.people[p].seen), shown = groups[genre].flatMap(g => g.films.map(f => f.i));
      /* A new visitor's seen films stay off too, as they can't be a hit. */
      t.add(p, sets[p], films, [make(kind, genre, null, shown, seen, hash(17, n))]);
    });
    result[history ? 'history' : 'fresh'] = t.out();
  }
  return result;
}
function visitsList(kind, contexts) {
  const films = engineWith().prepare(longList()), make = listMaker(films), at = new Map(films.map(f => [`${f.t}|${f.y}`, f.i])), out = [];
  contexts.forEach((c, n) => make(kind, c.genre, c.niche, c.shown, new Set(c.seen.map(k => at.get(k))), hash(19, n)).forEach((i, j) => { if (i >= 0) out.push([i, ROLES[j], c.half]); }));
  return { picks: out };
}

/* ---------------------------------------------------------------- what the engine can reach at all */

/* Every screen a new visitor can answer their way to: genre, niche, three presses of "different ones", a tap or Surprise me. */
function reach() {
  const { films, tv, Flow } = app('app'), first = new Set(), byRole = ROLES.map(() => new Set()), swapped = new Set();
  let states = 0;
  const flow = () => Flow.create({ cats: { movie: films, tv }, local: box({}), session: box({}), day: 0 });
  const genres = [null, ...flow().genres()];
  for (const genre of genres) {
    const probe = flow(); probe.setGenre(genre);
    for (const niche of [null, ...probe.niches()]) for (let seed = 0; seed < 3; seed++) for (let tap = 0; tap < 3; tap++) {
      const f = flow(); f.setGenre(genre); f.setNiche(niche); for (let i = 0; i < seed; i++) f.more(); f.setLike(0, tap);
      states++;
      f.S.picks.forEach(p => { if (p.i !== null) { first.add(p.i); byRole[ROLES.indexOf(p.role)].add(p.i); swapped.add(p.i); } });
      for (let s = 0; s < 6; s++) { const role = ROLES[s % 3]; f.swap(role); const p = f.S.picks.find(x => x.role === role); if (p && p.i !== null) swapped.add(p.i); }
    }
  }
  return { states, first: first.size, roles: byRole.map(s => s.size), swapped: swapped.size };
}

/* The same answers from many imported histories: how much does the history change the pick? */
function personal(key) {
  const { films, tv, Flow } = app(key), people = readPeople().slice(0, 300), out = [];
  const genres = ['Drama', 'Comedy', 'Thriller', 'Action', 'Horror', 'Sci-fi'];
  for (const genre of genres) {
    const got = ROLES.map(() => []);
    for (const [u, person] of people.entries()) {
      SALT = hash(23, u);
      const f = Flow.create({ cats: { movie: films, tv }, local: box({ 'whatcha-v2': JSON.stringify(marksFor('imported', person, films)) }), session: box({}), day: 0 });
      f.setGenre(genre); f.setNiche(null); f.setLike(0, 0);
      f.S.picks.forEach(p => { if (p.i !== null) got[ROLES.indexOf(p.role)].push(p.i); });
    }
    out.push(got.map(ids => {
      const c = new Map(); for (const i of ids) c.set(i, (c.get(i) || 0) + 1);
      return { distinct: c.size, top: Math.max(...c.values()) / ids.length };
    }));
  }
  return { people: people.length, genres, out };
}

/* How far each part of the score moves, over every film that can be suggested in a genre; and the dare's funnel. */
function terms() {
  const E = engineWith(), films = E.prepare(longList()), open = films.filter(f => !f.teach);
  const sd = xs => { const m = xs.reduce((a, b) => a + b, 0) / xs.length; return Math.sqrt(xs.reduce((a, b) => a + (b - m) * (b - m), 0) / xs.length); };
  const genres = Object.keys(E.genresOf(films)).filter(g => open.filter(f => f.g.includes(g)).length >= 20);
  const rows = genres.map(g => {
    const pool = open.filter(f => f.g.includes(g));
    const kinds = E.groups(films, g), funnel = kinds.map(kind => {
      const taste = E.taste({ group: kind.center }, 40), match = f => E.fit(f, [taste]);
      const s = pool.map(match).sort((a, b) => a - b), n = s.length, low = s[Math.ceil(n / 3)], high = s[n - Math.floor(n / 3)];
      const good = pool.filter(f => f.q >= 0.75 && match(f) >= low), famous = good.filter(f => f.k >= 0.5);
      return [pool.length, pool.filter(f => f.q >= 0.75).length, good.length, famous.length, famous.filter(f => match(f) < high).length];
    });
    return { g, quality: sd(pool.map(f => f.r ?? f.q)), fame: sd(pool.map(f => f.k)), funnel: funnel[0] ? funnel[0].map((_, i) => funnel.reduce((s, x) => s + x[i], 0) / funnel.length) : [] };
  });
  const share = f => open.filter(f).length / open.length;
  return { rows, suggested: open.length, quiet: open.filter(f => f.k < 0.5).length, meanFame: open.reduce((s, f) => s + f.k, 0) / open.length, quietShare: share(f => f.k < 0.5), k: open.map(f => f.k), ids: open.map(f => f.i) };
}

/* ---------------------------------------------------------------- the next film of a loved series */

/* On the hidden ratings, with history: how often Your Vibe is a next film, and what became of those. */
function nextOnRatings(key) {
  const E = engineWith(defs(key).patch), { films, rounds, sets, tapped, input, groups } = enjoyInput(engineWith());
  const by = new Map();
  for (const [p, genre] of rounds) {
    const o = ask(films, input.people[p], genre, tapped(p, genre), groups[genre].flatMap(g => g.films.map(f => f.i)), true);
    const safe = E.picks(films, o).find(x => x.role === 'safe');
    if (!by.has(p)) by.set(p, { rounds: 0, next: 0, nextHit: 0, nextRated: 0, nextDisliked: 0 });
    const t = by.get(p), next = !!safe && /This is the next one/.test(safe.why);
    t.rounds++;
    if (next) { t.next++; t.nextHit += sets[p].later.has(safe.film.i); t.nextRated += sets[p].rated.has(safe.film.i); t.nextDisliked += sets[p].disliked.has(safe.film.i); }
  }
  return [...by];
}

/* ---------------------------------------------------------------- running the parts */

const file = name => path.join(PARTS, name + '.json');
const fortnights = key => Object.fromEntries(COMBOS.filter(c => fs.existsSync(file(`fortnight-${key}-${c.join('_')}`))).map(c => [c.join('|'), load(`fortnight-${key}-${c.join('_')}`)]));
const save = (name, x) => fs.writeFileSync(file(name), JSON.stringify(x));
const load = name => JSON.parse(fs.readFileSync(file(name), 'utf8'));

function part(args) {
  const [what, key, who, extra] = args;
  if (what === 'visits') save(`visits-${key}-${who}${extra ? '-' + extra : ''}`, visits(key, who, Number(extra) || (who === 'swapping' ? 320 : 1000)));
  else if (what === 'list') save(`visits-${key}-${who}`, visitsList(key, load(`visits-app-${who}`).contexts));
  else if (what === 'fortnight') { const [w, h, s] = who.split('|'); save(`fortnight-${key}-${who.replaceAll('|', '_')}`, fortnight(key, w, h, s === 'true')); }
  else if (what === 'enjoy') save(`enjoy-${key}`, BASELINES[key] ? enjoyList(key) : enjoy(key));
  else if (what === 'next') save(`next-${key}`, nextOnRatings(key));
  else if (what === 'reach') save('reach', reach());
  else if (what === 'terms') save('terms', terms());
  else if (what === 'personal') save(`personal-${key}`, personal(key));
}
async function pool(jobs) {
  let next = 0;
  const one = async () => {
    while (next < jobs.length) {
      const job = jobs[next++], start = Date.now();
      await new Promise((done, fail) => {
        const child = spawn(process.execPath, ['--max-old-space-size=1500', __filename, 'part', ...job.map(String)], { stdio: ['ignore', 'inherit', 'inherit'] });
        child.on('close', code => code ? fail(new Error(`${job.join(' ')}: ${code}`)) : done());
      });
      console.error(`[${((Date.now() - start) / 1000).toFixed(0)}s] ${job.join(' ')}  (${next}/${jobs.length})`);
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, one));
}

/* ---------------------------------------------------------------- measures */

function concentration(picks, T, { role, half } = {}) {
  const mine = picks.filter(x => (!role || x[1] === role) && (half === undefined || x[2] === half));
  const c = new Map(); for (const [i] of mine) c.set(i, (c.get(i) || 0) + 1);
  const n = mine.length, counts = [...c.values()].sort((a, b) => b - a), N = T.suggested;
  const asc = [...counts].reverse(), zeros = N - asc.length;
  let weighted = 0; asc.forEach((x, j) => { weighted += (zeros + j + 1) * x; });
  const fame = new Map(T.ids.map((id, j) => [id, T.k[j]]));
  return {
    n, distinct: c.size, coverage: c.size / N, effective: Math.exp(-counts.reduce((s, x) => s + x / n * Math.log(x / n), 0)),
    gini: 2 * weighted / (N * n) - (N + 1) / N, top20: counts.slice(0, 20).reduce((a, b) => a + b, 0) / n,
    fame: mine.reduce((s, x) => s + fame.get(x[0]), 0) / n, quiet: mine.filter(x => fame.get(x[0]) < 0.5).length / n
  };
}

/* Bootstrap over people: the same draws for every setting, so differences are paired. */
function measures(result, half) {
  const rows = result.filter(([p]) => half === undefined || p % 2 === half);
  return new Map(rows);
}
function stats(A, B, of) {
  /* of(list of sums) gives a number. B: the setting to subtract, over the same people, or null. */
  const ids = [...A.keys()].filter(p => !B || B.has(p)), rand = random(29);
  const value = some => of(some.map(p => A.get(p))) - (B ? of(some.map(p => B.get(p))) : 0);
  const draws = [];
  for (let d = 0; d < DRAWS; d++) draws.push(value(Array.from(ids, () => ids[Math.floor(rand() * ids.length)])));
  draws.sort((a, b) => a - b);
  return [value(ids), draws[Math.floor(0.025 * DRAWS)], draws[Math.ceil(0.975 * DRAWS) - 1]];
}
const sum = (xs, f) => xs.reduce((s, x) => s + f(x), 0);
const HIT = ts => sum(ts, t => t.hit / t.rounds) / ts.length;
const EVER = ts => sum(ts, t => t.ever / t.rounds) / ts.length;
const DIS = ts => sum(ts, t => t.disliked[0] + t.disliked[1] + t.disliked[2]) / Math.max(1e-9, sum(ts, t => t.rated[0] + t.rated[1] + t.rated[2]));
const HITR = j => ts => sum(ts, t => t.roleHit[j] / t.rounds) / ts.length;
const DISR = j => ts => sum(ts, t => t.disliked[j]) / Math.max(1e-9, sum(ts, t => t.rated[j]));
const QUAL = ts => sum(ts, t => t.q) / sum(ts, t => t.n);
const QUIET = ts => sum(ts, t => t.quiet) / sum(ts, t => t.n);

const pc = x => (100 * x).toFixed(1) + '%';
const ci = ([v, lo, hi], signed = true) => { const f = x => (signed && x > 0 ? '+' : '') + (100 * x).toFixed(1); return `${f(v)} [${f(lo)},${f(hi)}]`; };

/* ---------------------------------------------------------------- the report */

function report() {
  const lines = [], say = (s = '') => lines.push(s), T = load('terms'), head = (...c) => c;
  const table = (cols, rows) => {
    const w = cols.map((_, j) => Math.max(...[cols, ...rows].map(r => String(r[j]).length)));
    for (const r of [cols, ...rows]) say('  ' + r.map((x, j) => j ? String(x).padStart(w[j]) : String(x).padEnd(w[j])).join('  '));
  };
  const C = c => [c.distinct, pc(c.coverage), c.effective.toFixed(0), c.gini.toFixed(3), pc(c.top20), c.fame.toFixed(2), pc(c.quiet)];
  const CH = head('films', 'coverage', 'effective', 'Gini', 'top 20', 'mean fame', 'fame<0.5');
  const V = (key, who, extra) => load(`visits-${key}-${who}${extra ? '-' + extra : ''}`).picks;

  say(`Printed by pipeline/experiments/concentration.js. Films only. engine.js and flow.js as committed at ${COMMIT}.`);
  say('People: raw/films/rounds.json, which holds the people of the FINAL test of app-picks.md (ratings before 2023-01-01,');
  say('half 1). They have been looked at once already. Everything below that uses them is exploratory.');
  say();
  say('Definitions. films: different films among the picks. coverage: films / films that can be suggested. effective:');
  say('exp(entropy) of the shares, the number of equally used films that would be as spread. Gini: over every film that');
  say('can be suggested, never-picked ones included; 0 even, 1 all one film. top 20: share of picks taken by the 20 most');
  say('picked films. mean fame: average fame (0 to 1) of the picks. fame<0.5: share of picks under 0.5 fame.');
  say(`Films that can be suggested: ${T.suggested}. Under 0.5 fame: ${T.quiet} (${pc(T.quietShare)}). Mean fame: ${T.meanFame.toFixed(2)}.`);

  say('\n=== 1. The app as it is: one visit each (rounds as who_sees_what.js plays them)');
  table(['visitor', 'picks', ...CH], WHO.map(w => { const c = concentration(V('app', w), T); return [w, c.n, ...C(c)]; }));
  say('\nBy pick:');
  table(['visitor, pick', 'picks', ...CH], ['new', 'imported'].flatMap(w => ROLES.map(r => { const c = concentration(V('app', w), T, { role: r }); return [`${w} ${r}`, c.n, ...C(c)]; })));
  say('\nMore visitors do not add many more films:');
  table(['visitor, rounds', 'picks', ...CH], ['new', 'imported'].flatMap(w => [['', 1000], ['4000', 4000], [w === 'new' ? '12000' : '8000', w === 'new' ? 12000 : 8000]].map(([e, n]) => { const c = concentration(V('app', w, e), T); return [`${w} ${n}`, c.n, ...C(c)]; })));
  const R = load('reach');
  say(`\nEvery screen a new visitor can answer their way to (${R.states} of genre, niche, three presses of "different ones" and a tap):`);
  say(`  films in the first three picks: ${R.first} (Your Vibe ${R.roles[0]}, Switch It Up ${R.roles[1]}, Hear Me Out ${R.roles[2]}). With six swaps on each: ${R.swapped}.`);

  say('\n=== 2. Baselines on the same contexts (genre, niche, examples and seen films left out), two in the genre and one outside');
  for (const w of ['new', 'imported']) {
    say(`\n${w}:`);
    table(['list', 'picks', ...CH], [['app', 'the app'], ...Object.entries(BASELINES)].map(([k, name]) => { const c = concentration(V(k, w), T); return [name, c.n, ...C(c)]; }));
  }

  say('\n=== 3. What the parts of the score weigh');
  const avg = f => T.rows.reduce((s, r) => s + f(r), 0) / T.rows.length;
  say(`  One standard deviation inside a genre, averaged over ${T.rows.length} genres, in score points (Your Vibe):`);
  say(`  match ${(0.035).toFixed(3)} (the weight itself), quality ${(0.6 * avg(r => r.quality)).toFixed(3)} (0.6 x ${avg(r => r.quality).toFixed(3)}), fame ${(0.5 * avg(r => r.fame)).toFixed(3)} (0.5 x ${avg(r => r.fame).toFixed(3)}).`);
  say('  Hear Me Out, films left after each rule (average over genres and their three groups, nothing seen):');
  const F = [0, 1, 2, 3, 4].map(i => avg(r => r.funnel[i] || 0).toFixed(0));
  say(`  in genre ${F[0]}, quality 0.75+ ${F[1]}, match above worst third ${F[2]}, fame 0.5+ ${F[3]}, middle third ${F[4]}. Then the best quality wins.`);

  say('\n=== 4. Causes: each one switched off or changed ALONE. Not additive.');
  const app1 = { new: concentration(V('app', 'new'), T), imported: concentration(V('app', 'imported'), T) };
  for (const w of ['new', 'imported']) {
    say(`\n${w} visitors, one visit:`);
    table(['change (line of web/engine.js)', 'films', 'effective', 'change', 'Gini', 'top 20', 'mean fame', 'fame<0.5'],
      [['app', { name: 'none: the app' }], ...Object.entries(CAUSES)].map(([k, d]) => {
        const c = concentration(V(k, w), T);
        return [d.name, c.distinct, c.effective.toFixed(0), (c.effective - app1[w].effective >= 0 ? '+' : '') + (c.effective - app1[w].effective).toFixed(0), c.gini.toFixed(3), pc(c.top20), c.fame.toFixed(2), pc(c.quiet)];
      }));
  }
  const E = key => load(`enjoy-${key}`), base = E('app');
  say(`\nCheck against app-picks-results.txt: on all ${base.history.length} people the app hits ${pc(HIT(base.history.map(x => x[1])))} with history and ${pc(HIT(base.fresh.map(x => x[1])))} new.`);
  say('\nThe same changes on hidden ratings, all people, minus the app, in points [95% range over people]:');
  table(['change', 'hits, history', 'disliked, history', 'hits, new', 'disliked, new'], Object.entries(CAUSES).filter(([k]) => fs.existsSync(file(`enjoy-${k}`))).map(([k, d]) => {
    const got = E(k);
    return [d.name, ...['history', 'fresh'].flatMap(s => [ci(stats(measures(got[s]), measures(base[s]), HIT)), ci(stats(measures(got[s]), measures(base[s]), DIS))])];
  }));
  say('  (The example-poster rule is not here: these rounds never pick an example.)');

  say('\n=== 5. Personal discovery: the same genre and group, 300 imported histories');
  const P = load('personal-app');
  table(['genre', 'Your Vibe films', 'most common', 'Switch It Up films', 'most common', 'Hear Me Out films', 'most common'],
    P.genres.map((g, j) => [g, ...P.out[j].flatMap(x => [x.distinct, pc(x.top)])]));

  say('\n=== 6. One person, 14 days, nothing marked as watched. repeat: share of picks on days 2-14 already shown to them.');
  say('  Same: the same genre and group every day. Fresh: a new genre and group drawn each day. 60 people.');
  const Fa = fortnights('app');
  table(['visitor, answers, swaps', 'repeat', 'own films in 14 days', 'picks seen', 'films, all 60'], Object.entries(Fa).map(([k, x]) => {
    const [w, h, s] = k.split('|'); return [`${w}, ${h}, ${s === 'true' ? '3 swaps a day' : 'no swaps'}`, pc(x.repeat), x.each.toFixed(1), x.picks.toFixed(0), x.distinct];
  }));

  say('\n=== 7. Variants. Chosen on half A, by the rule at the top of the script.');
  const simA = (key, half) => { const k = VARIANTS[key].set === 'repeat' ? 'app' : key; return (concentration(V(k, 'new'), T, { half }).effective + concentration(V(k, 'imported'), T, { half }).effective) / 2; };
  const repeats = key => { const x = fortnights(key); return ['new|same|false', 'imported|same|false', 'new|fresh|false', 'imported|fresh|false'].reduce((s, k) => s + x[k].repeat, 0) / 4; };
  const baseFor = key => VARIANTS[key].set === 'repeat' ? E('app7') : base;
  const delta = (key, s, half, of) => { const got = E(key), b = baseFor(key); return stats(measures(got[s], half), measures(b[s], half), of); };
  const onA = Object.keys(VARIANTS).filter(k => k !== 'app').map(k => {
    const hit = (delta(k, 'history', 0, HIT)[0] + delta(k, 'fresh', 0, HIT)[0]) / 2;
    const dis = (delta(k, 'history', 0, DIS)[0] + delta(k, 'fresh', 0, DIS)[0]) / 2;
    return { k, set: VARIANTS[k].set, hit, dis, effective: simA(k, 0), repeat: repeats(k), pass: hit >= -0.01 && dis <= 0.02 };
  });
  say('\nHalf A, every setting (hits and disliked: mean of new and with history, minus the app, points):');
  table(['setting', 'effective', 'repeat, 14 days', 'hits', 'disliked', 'passes'],
    [['the app as it is', simA('app', 0).toFixed(0), pc(repeats('app')), '0.0', '0.0', ''],
      ...onA.map(x => [VARIANTS[x.k].name, x.effective.toFixed(0), pc(x.repeat), (100 * x.hit).toFixed(1), (100 * x.dis).toFixed(1), x.pass ? 'yes' : 'no'])]);
  const chosen = SETS.map(set => {
    const mine = onA.filter(x => x.set === set), ok = mine.filter(x => x.pass);
    return ok.length ? ok.sort((a, b) => set === 'repeat' ? a.repeat - b.repeat : b.effective - a.effective)[0] : mine.sort((a, b) => b.hit - a.hit)[0];
  });
  say('\nHalf B, the chosen setting of each variant. Looked at once.');
  say('Concentration, one visit (half B rounds):');
  for (const w of ['new', 'imported']) {
    say(`\n${w}:`);
    table(['setting', 'picks', ...CH], [['app', ''], ...chosen.map(x => [x.k, x.pass ? '' : ' (failed on A)'])].map(([k, note]) => {
      const c = concentration(V(VARIANTS[k].set === 'repeat' ? 'app' : k, w), T, { half: 1 }); return [VARIANTS[k].name + note, c.n, ...C(c)];
    }));
  }
  say('\n  (Hiding recent days changes nothing on a first visit, so its row is the app.)');
  say('\nOne person over 14 days, same answers, no swaps and 3 swaps (new visitors):');
  table(['setting', 'repeat', 'with swaps', 'own films', 'with swaps'], [{ k: 'app' }, ...chosen].map(({ k }) => {
    const x = fortnights(k), a = x['new|same|false'], b = x['new|same|true'];
    return [VARIANTS[k].name, pc(a.repeat), pc(b.repeat), a.each.toFixed(1), b.each.toFixed(1)];
  }));
  say('\nEnjoyment, half B. The app\'s own numbers, then each setting minus it, points [95% range over people].');
  say('quality: mean ranking quality of the picks (the app\'s own data, 0 to 1). The repeat row averages 7 visits on a');
  say(`third of the rounds, against the app on the same third. ever: any of those visits' picks was later loved.`);
  for (const [s, label] of [['history', 'WITH HISTORY'], ['fresh', 'NEW VISITOR']]) {
    const b = measures(base[s], 1);
    say(`\n${label}: ${b.size} people. App: hits ${pc(HIT([...b.values()]))} ${ci(stats(b, null, HIT), false)}, disliked ${pc(DIS([...b.values()]))} ${ci(stats(b, null, DIS), false)}, quality ${QUAL([...b.values()]).toFixed(3)}, fame<0.5 ${pc(QUIET([...b.values()]))}.`);
    say(`  App by pick: hits ${ROLES.map((r, j) => `${r} ${pc(HITR(j)([...b.values()]))}`).join(', ')}; disliked ${ROLES.map((r, j) => `${r} ${pc(DISR(j)([...b.values()]))}`).join(', ')}.`);
    table(['setting', 'hits', 'disliked', 'safe hits', 'bridge hits', 'dare hits', 'quality', 'fame<0.5'], chosen.map(({ k }) => {
      const got = measures(E(k)[s], 1), ref = measures(baseFor(k)[s], 1);
      return [VARIANTS[k].name, ci(delta(k, s, 1, HIT)), ci(delta(k, s, 1, DIS)), ...[0, 1, 2].map(j => ci(delta(k, s, 1, HITR(j)))),
        (QUAL([...got.values()]) - QUAL([...ref.values()])).toFixed(3), pc(QUIET([...got.values()]))];
    }));
    say('  Disliked by pick, minus the app:');
    table(['setting', 'safe', 'bridge', 'dare'], chosen.map(({ k }) => [VARIANTS[k].name, ...[0, 1, 2].map(j => ci(delta(k, s, 1, DISR(j))))]));
    say('  Baselines, half B, minus the app:');
    table(['list', 'hits', 'disliked', 'safe hits', 'bridge hits', 'dare hits', 'quality', 'fame<0.5'], Object.entries(BASELINES).map(([k, name]) => {
      const got = measures(E(k)[s], 1);
      return [name, ci(stats(got, b, HIT)), ci(stats(got, b, DIS)), ...[0, 1, 2].map(j => ci(stats(got, b, HITR(j)))), (QUAL([...got.values()]) - QUAL([...b.values()])).toFixed(3), pc(QUIET([...got.values()]))];
    }));
  }
  const rep = chosen.find(x => x.set === 'repeat').k;
  say(`\nRepeat, ever a later-loved film across 7 visits, half B: ${ci(stats(measures(E(rep).history, 1), measures(E('app7').history, 1), EVER))} with history, ${ci(stats(measures(E(rep).fresh, 1), measures(E('app7').fresh, 1), EVER))} new.`);

  say('\n=== 8. Personal discovery under the chosen variants: mean different films per genre and pick across 300 histories');
  table(['setting', 'Your Vibe', 'Switch It Up', 'Hear Me Out'], ['app', ...chosen.map(x => x.k)].filter(k => fs.existsSync(file(`personal-${k}`))).map(k => {
    const x = load(`personal-${k}`); return [VARIANTS[k].name, ...[0, 1, 2].map(j => (x.out.reduce((s, g) => s + g[j].distinct, 0) / x.out.length).toFixed(1))];
  }));
  if (fs.existsSync(file('next-app'))) {
    say('\n=== 9. The next film of a loved series (the bonus of 0.6, engine.js:252 and 286). Asked after the first run: not a chosen variant.');
    const keys = [['app', 'bonus 0.6 (the app)'], ['smallnext', 'bonus 0.2'], ['nonext', 'no bonus']];
    say('Imported histories, 1,000 simulated rounds, the first three picks of each round:');
    table(['setting', 'Your Vibe that is a next film', 'different Your Vibe films', 'effective', 'of those, next films', 'different films, all picks'], keys.map(([k, name]) => {
      const all = V(k, 'imported'), safe = all.filter(x => x[1] === 'safe' && x[4]), next = safe.filter(x => x[3]);
      const c = concentration(safe, T);
      return [name, pc(next.length / safe.length), c.distinct, c.effective.toFixed(0), new Set(next.map(x => x[0])).size, concentration(all, T).distinct];
    }));
    say('\nHidden ratings, with history, held-out half B (odd-numbered people). Points are minus the app [95% range over people].');
    const app9 = measures(base.history, 1);
    table(['setting', 'Your Vibe is a next film', 'hits, Your Vibe', 'disliked, Your Vibe', 'hits, any pick', 'disliked, all'], keys.map(([k, name]) => {
      const got = measures(E(k).history, 1), n = [...new Map(load('next-' + k)).entries()].filter(([p]) => p % 2 === 1).map(x => x[1]);
      const share9 = sum(n, t => t.next / t.rounds) / n.length;
      return [name, pc(share9), ...(k === 'app'
        ? [pc(HITR(0)([...got.values()])), pc(DISR(0)([...got.values()])), pc(HIT([...got.values()])), pc(DIS([...got.values()]))]
        : [ci(stats(got, app9, HITR(0))), ci(stats(got, app9, DISR(0))), ci(stats(got, app9, HIT)), ci(stats(got, app9, DIS))])];
    }));
    say('\nThe app\'s next-film picks themselves (half B), beside all its Your Vibe picks:');
    const n = load('next-app').filter(([p]) => p % 2 === 1).map(x => x[1]), total = sum(n, t => t.next);
    say(`  next films: ${total} picks, later loved ${pc(sum(n, t => t.nextHit) / total)}, rated later ${pc(sum(n, t => t.nextRated) / total)}, disliked among those rated ${pc(sum(n, t => t.nextDisliked) / sum(n, t => t.nextRated))}.`);
    say(`  all Your Vibe: later loved ${pc(HITR(0)([...app9.values()]))} (mean over people), disliked among those rated ${pc(DISR(0)([...app9.values()]))}.`);
  }
  fs.writeFileSync(OUT, lines.join('\n') + '\n');
  console.log(lines.join('\n'));
}

async function main() {
  fs.mkdirSync(PARTS, { recursive: true });
  const settings = Object.keys(VARIANTS), causes = Object.keys(CAUSES), jobs = [['terms'], ['reach']];
  for (const who of WHO) jobs.push(['visits', 'app', who]);
  for (const who of ['new', 'imported']) {
    for (const n of [4000, who === 'new' ? 12000 : 8000]) jobs.push(['visits', 'app', who, n]);
    for (const k of new Set([...causes, ...settings.filter(k => k !== 'app' && VARIANTS[k].set !== 'repeat')])) jobs.push(['visits', k, who]);
  }
  for (const k of settings) { for (const c of COMBOS) if (k === 'app' || !c[2] || (c[0] === 'new' && c[1] === 'same')) jobs.push(['fortnight', k, c.join('|')]); jobs.push(['enjoy', k]); }
  jobs.push(['personal', 'app']);
  for (const k of settings) if (k !== 'app' && VARIANTS[k].set !== 'repeat') jobs.push(['personal', k]);
  for (const k of [...causes.filter(k => k !== 'posters' && !VARIANTS[k]), 'app7', ...Object.keys(BASELINES)]) jobs.push(['enjoy', k]);
  for (const k of ['app', 'smallnext', 'nonext']) jobs.push(['next', k]);
  await pool(jobs);
  /* These need the app's contexts, made above. */
  await pool(Object.keys(BASELINES).flatMap(k => ['new', 'imported'].map(w => ['list', k, w])));
  report();
}

if (require.main === module) {
  const [what, ...rest] = process.argv.slice(2);
  if (what === 'part') part(rest);
  else if (what === 'report') report();
  else main().catch(err => { console.error(err); process.exitCode = 1; });
}
