/* The app's side of app_picks.py: web/engine.js, run on rounds made from hidden ratings.

     node app_picks.js --list                  the longer film list, as JSON
     node app_picks.js --check                 every variant of the engine still patches
     node app_picks.js job.json answers.json   the three picks for every round of one variant

   A job: { input: path of rounds.json, variant: name, cap, engine?: another engine module (for the tests) }.
   web/engine.js is never changed. A variant is a copy of its text with exact strings replaced. */
'use strict';
const fs = require('fs'), path = require('path');
const WEB = path.resolve(__dirname, '../../web');
const SEED = 7;

/* Exact strings of web/engine.js. A patch that no longer finds its string stops the run. */
const WEIGHT = 'match: 0.035,';
const FLOORS = 'mild.every((p, j) => dot(f.u, p) >= floors[j])';
/* The engine takes a film it can give a true word for before any other. Without that line's first half it takes any. */
const PREFER = 'const prefer = (pool, score, role, tells) => best(pool, score, role, tells) || best(pool, score, role);';
const ANY = [PREFER, 'const prefer = (pool, score, role) => best(pool, score, role);'];
const WORTH = 'const worth = f => rank(f) + 0.001 * close(f);';
const lift = w => [WORTH, `const worth = f => rank(f) + ${w} * unseen * f.k + 0.001 * close(f);`];
/* With nothing told, no dare from the genre's 30 best known (ties with the 30th count), if others remain. */
const CEILING = ['const famous = good.filter(f => f.k >= WEIGHT.floor * unseen), ',
  `const floored = good.filter(f => f.k >= WEIGHT.floor * unseen), top = unseen === 1 ? all.map(f => f.k).sort((a, b) => b - a)[29] ?? -1 : Infinity,
      quiet = floored.filter(f => f.k < top), famous = quiet.length ? quiet : floored, `];
/* The app as it was before its weights were chosen: see `tuned`. */
const OLD = { rq: null, m: null, safeQ: 0.35, safeK: 0.1, bridgeQ: 0.3, bridgeK: 0, dareC: 0.5, floor: 0 };
const VARIANTS = {
  app: {}, words: { words: true }, nomatch: { patch: [[WEIGHT, 'match: 0,'], [FLOORS, 'true']] },
  before: { setting: OLD }, any: { patch: [ANY] },
  lift05: { patch: [lift(0.05)] }, lift10: { patch: [lift(0.1)] },
  cap05: { patch: [lift(0.05), CEILING] }, cap10: { patch: [lift(0.1), CEILING] }
};

function patched(source, patch) {
  for (const [from, to] of patch) {
    const n = source.split(from).length - 1;
    if (n !== 1) throw new Error(`web/engine.js has changed: expected one "${from}", found ${n}`);
    source = source.replace(from, () => to);
  }
  return source;
}

function engine(patch) {
  const module = { exports: {} };
  new Function('module', patched(fs.readFileSync(path.join(WEB, 'engine.js'), 'utf8'), patch || []))(module);
  return module.exports;
}

function longList() {
  require(path.join(WEB, 'sample-catalog.js'));
  const Catalog = require(path.join(WEB, 'load-catalog.js'));
  const window = {};
  new Function('window', fs.readFileSync(path.join(WEB, 'more-films.js'), 'utf8'))(window);
  const more = window.MORE_FILMS || globalThis.MORE_FILMS;
  return Catalog.unpackMore(more, globalThis.SAMPLE_CATALOG).films;
}

/* A setting: the engine with its weights as parameters, for the older settings and app_tuning.py's search.
   rq: which ranking quality ('own' is the app's; else input.rq[rq], else the film's q). Eligibility keeps the film's q.
   m: null for the raw cosine, else the weight of the cosine standardised within the role's pool, in units of 0.1.
   dareC: the dare's fame penalty when nothing is told (negative is a bonus). floor: least fame for a dare then, and
   only then. What a setting leaves out is as in OLD. */
function tuned(setting) {
  const s = { ...OLD, ...setting };
  const felt = s.m === null ? 'const felt = () => f => fit(f, ps);'
    : `const felt = pool => { const v = pool.map(f => fit(f, ps)), mid = v.reduce((a, b) => a + b, 0) / v.length;
        const sd = Math.sqrt(v.reduce((a, b) => a + (b - mid) * (b - mid), 0) / v.length) || 1; return f => ${s.m} * 0.1 * (fit(f, ps) - mid) / sd; };`;
  const PUSH = 'const push = (role, film, why, next) => film && out.push({ role, film, why, ...(next ? { next } : {}) });';
  return [
    [PUSH, `${PUSH}\n    ${felt}`],
    ANY,
    ['const safe = prefer(home, ', 'const feltHome = felt(home); const safe = prefer(home, '],
    ['WEIGHT.match * near(f) + WEIGHT.safe.rank * rank(f) + WEIGHT.safe.fame * f.k +', `feltHome(f) + (${s.safeQ}) * f.rq + (${s.safeK}) * f.k +`],
    ['const bridge = prefer(away, ', 'const feltAway = felt(away); const bridge = prefer(away, '],
    ['WEIGHT.match * far(f) + WEIGHT.bridge.rank * rank(f) + WEIGHT.bridge.fame * f.k', `feltAway(f) + (${s.bridgeQ}) * f.rq + (${s.bridgeK}) * f.k`],
    [WORTH, `const worth = f => f.rq - (${s.dareC}) * unseen * f.k + 0.001 * close(f);`],
    ['const famous = good.filter(f => f.k >= WEIGHT.floor * unseen), ', `const famous = unseen === 1 ? good.filter(f => f.k >= ${s.floor}) : good, `]
  ];
}

/* mulberry32: the same numbers on every run. */
function random(seed) {
  return () => {
    seed = seed + 0x6D2B79F5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

/* The films as this variant sees them, prepared once as main.js does. */
function ready(E, films, input, wordsOnly) {
  const out = new Set(input.out), list = films.map(f => ({ ...f, k: input.fame[f.i] ?? f.k, teach: !!f.teach || out.has(f.i) }));
  if (!wordsOnly) return E.prepare(list);
  const words = [...new Set(list.flatMap(f => (f.tags || []).map(t => t[0])))].sort();
  for (const f of list) {
    f.v = new Float32Array(words.length);
    for (const [w, s] of f.tags || []) f.v[words.indexOf(w)] = s;
  }
  E.prepare(list);
  /* A film with no words is like nothing, not like the opposite of the average. */
  for (const f of list) if (!(f.tags || []).length) f.u = new Float32Array(words.length);
  return list;
}

/* Person x genre rounds: they later loved a film of the genre that isn't one of the nine examples.
   Always worked out with the app as it is, so every variant answers the same rounds. */
function rounds(input, films, groups, cap) {
  const all = [];
  const nine = {};
  for (const g of input.genres) nine[g] = new Set((groups[g] || []).flatMap(x => x.films.map(f => f.i)));
  input.people.forEach((person, p) => {
    for (const g of input.genres) {
      if (groups[g]?.length && person.later.some(i => films[i].g.includes(g) && !films[i].teach && !nine[g].has(i))) all.push([p, g]);
    }
  });
  const rand = random(SEED);
  const some = all.map((r, i) => [rand(), i]).sort((a, b) => a[0] - b[0]).slice(0, cap).map(x => x[1]).sort((a, b) => a - b);
  return { eligible: all.length, rounds: some.map(i => all[i]) };
}

/* The group a person would tap: nearest to what they loved before, in this genre if they loved any there. */
function tapped(E, films, groups, person, p, genre) {
  const loved = person.loved.map(i => films[i]), here = loved.filter(f => f.g.includes(genre));
  const from = here.length ? here : loved;
  if (!from.length) return Math.floor(random(SEED + 1000003 * person.user + 31 * genre.length + genre.charCodeAt(0))() * groups.length);
  const mean = new Float32Array(from[0].u.length);
  for (const f of from) for (let i = 0; i < mean.length; i++) mean[i] += f.u[i] / from.length;
  let best = 0;
  groups.forEach((g, j) => { if (E.dot(g.center, mean) > E.dot(groups[best].center, mean)) best = j; });
  return best;
}

/* What flow.js hands the engine for one person and no niche, with an imported file or with nothing. */
function ask(films, person, genre, group, shown, history) {
  const at = ids => ids.map(i => films[i]);
  return {
    genre,
    people: [{ group: group.center, loved: [], told: history ? person.told : 0, history: history ? at(person.loved) : [], disliked: history ? at(person.disliked) : [] }],
    seen: new Set(history ? person.seen : []),
    /* A new visitor has told the app nothing. What they have seen is still left off, as it can't be a hit. */
    skip: new Set(history ? shown : [...shown, ...person.seen]),
    anchors: group.films
  };
}

function answer(job) {
  const input = JSON.parse(fs.readFileSync(job.input, 'utf8')), variant = job.settings ? {} : VARIANTS[job.variant];
  if (!variant) throw new Error('No variant ' + job.variant);
  const fake = job.engine ? require(path.resolve(job.engine)) : null;
  const Base = fake || engine();
  const source = input.films || longList();
  const baseFilms = ready(Base, source, input), films = variant.words ? ready(Base, source, input, true) : baseFilms;
  const groupsOf = list => Object.fromEntries(input.genres.map(g => [g, Base.groups(list, g, { seed: 0 })]));
  const baseGroups = groupsOf(baseFilms), groups = variant.words ? groupsOf(films) : baseGroups;
  const made = rounds(input, baseFilms, baseGroups, job.cap), dims = films[0].u.length;

  const rankBy = setting => { for (const f of films) f.rq = setting.rq === 'own' ? f.r ?? f.q : input.rq?.[setting.rq]?.[f.i] ?? f.q; };
  const answered = E => made.rounds.map(([p, genre]) => {
    const person = input.people[p], kinds = groups[genre], group = kinds[tapped(E, films, kinds, person, p, genre)];
    const shown = kinds.flatMap(g => g.films.map(f => f.i));
    const one = history => {
      const o = ask(films, person, genre, group, shown, history), taste = E.taste(o.people[0], dims);
      const found = E.picks(films, o), of = role => found.find(x => x.role === role)?.film;
      const picks = ['safe', 'bridge', 'dare'].map(of);
      return { picks: picks.map(f => f ? f.i : -1), match: picks.map(f => f ? Math.round(1e4 * E.dot(f.u, taste)) / 1e4 : null) };
    };
    return { p, genre, shown, history: one(true), fresh: one(false) };
  });
  if (!job.settings) {
    if (variant.setting) rankBy(variant.setting);
    return { eligible: made.eligible, rounds: answered(fake || engine(variant.setting ? tuned(variant.setting) : variant.patch)) };
  }
  /* Many settings: only the picks, in the order of the rounds. */
  const runs = job.settings.map(setting => {
    rankBy(setting);
    const got = answered(engine(tuned(setting)));
    return { history: got.map(r => r.history.picks), fresh: got.map(r => r.fresh.picks) };
  });
  return { eligible: made.eligible, rounds: made.rounds.map(([p, genre]) => ({ p, genre, shown: groups[genre].flatMap(g => g.films.map(f => f.i)) })), runs };
}

function main(argv) {
  if (argv[0] === '--list') {
    const list = longList().map(f => ({ i: f.i, id: f.id, t: f.t, y: f.y, g: f.g, k: f.k, q: f.q, teach: !!f.teach, s: f.s || null, n: f.n || null }));
    process.stdout.write(JSON.stringify(list));
  } else if (argv[0] === '--check') {
    for (const v of Object.values(VARIANTS)) engine(v.setting ? tuned(v.setting) : v.patch);
    engine(tuned({}));
    console.log(Object.keys(VARIANTS).join(' '));
  } else {
    const [job, out] = argv;
    fs.writeFileSync(out, JSON.stringify(answer(JSON.parse(fs.readFileSync(job, 'utf8')))));
  }
}

module.exports = { patched, engine, VARIANTS, ask, longList };
if (require.main === module) main(process.argv.slice(2));
