/* How should someone's ratings shape the ranking? docs/research/history-ranking.md

     python pipeline/experiments/history_rank.py      first: the people
     node pipeline/experiments/history_rank.js        tuning, choose, then the fresh people once. At most 4 processes.
     node pipeline/experiments/history_rank.js report the tables again, from the saved parts

   engine.js as committed at COMMIT, patched in memory. web/ is never changed.
   Writes raw/films/history-rank/ and docs/research/history-ranking-results.txt.

   DECLARED BEFORE THE FIRST RUN
   Settings: SETTINGS below. Each alone first, on the tuning people.
   A setting is eligible if, on the tuning people, against the app: the popularity-proof score (mean of Your Vibe and
   Switch It Up) falls by at most 0.005, hits (any pick) fall by at most 0.5 point, and the disliked share rises by at
   most 1.0 point.
     loved (app or fixed 8) and weight: of the eligible, the highest popularity-proof score. The app counts as eligible.
     sequel bonus: of the eligible, the most effective Your Vibe films.
     strength: of the eligible, the highest popularity-proof score.
     rotation: of the eligible, the fewest repeats; if none is eligible, the one losing fewest hits, marked failed.
   The 'shift' settings imitate shows in a file. They are measurements and are never chosen.
   combo: chosen loved rule + weight + sequel bonus. combo+rotation: that and the chosen rotation.
   The fresh people are looked at once: the app, the shifts, each family's choice and the two combos. */
'use strict';
const fs = require('node:fs'), path = require('node:path'), { spawn, execFileSync } = require('node:child_process');
const { patched, ask, longList } = require('./app_picks.js');
const ROOT = path.resolve(__dirname, '../..'), DIR = path.join(ROOT, 'raw/films/history-rank');
const OUT = path.join(ROOT, 'docs/research/history-ranking-results.txt');
const COMMIT = 'f911101', AT_ONCE = 4, DRAWS = 500, ROLES = ['safe', 'bridge', 'dare'];
const AUC_EVERY = 3, ROTATE_EVERY = 6, DAYS = 14, PEOPLE_IN_TABLE = 600;

/* ---------------------------------------------------------------- settings */

const HISTORY = 'if (history.length) add(q, norm(mean(history.map(f => f.u))), 0.35);';
const weighted = strength => [HISTORY, `if (history.length) add(q, norm(history.reduce((m, f) => (add(m, f.u, globalThis.__w(f.i)), m), new Float32Array(dims))), ${strength});`];
const BEST = 'const best = (pool, score, role, tells) => { let b = null, s = -Infinity; for (const f of pool) if (!taken.has(f.i)) { const x = score(f); if (x > s && (!tells || tells(f))) { s = x; b = f; } }';
const RECORD = 'const best = (pool, score, role, tells) => { if (globalThis.__rec && !globalThis.__rec[role]) globalThis.__rec[role] = score;';
/* Random but seeded among the films within a margin of the best. */
const rotate = margin => `let b = null; const got = []; let top = -Infinity, low = Infinity;
    for (const f of pool) if (!taken.has(f.i)) { const x = score(f); if (x >= top - ${margin} && (!tells || tells(f))) { got.push([f, x]); if (x > top) top = x; } }
    for (const [f, x] of got) if (x >= top - ${margin}) { const h = globalThis.__mix(f.i); if (h < low) { low = h; b = f; } }`;
/* The best, unless it was shown lately and another within the margin was not. */
const soft = margin => `let b = null, s = -Infinity, other = null, o = -Infinity; const recent = globalThis.__recent;
    for (const f of pool) if (!taken.has(f.i)) { const x = score(f); if (tells && x <= Math.min(s, o)) continue; if (tells && !tells(f)) continue; if (x > s) { s = x; b = f; } if (x > o && !recent.has(f.i)) { o = x; other = f; } }
    if (b && recent.has(b.i) && other && o >= s - ${margin}) b = other;`;
const NEXT = 'next: 0.6,';
const bonus = x => [NEXT, `next: ${x},`];
const GENRE_ONLY = ['(!shelf && followsLoved(f) ? WEIGHT.next : 0)', '(!shelf && followsLoved(f) && (!genre || f.g[0] === genre) ? WEIGHT.next : 0)'];
const MATCH2 = [
  ['const match = f => fit(f, ps);', 'const match = f => fit(f, ps);\n    const boost = people.some(p => (p.history || []).length) ? 2 : 1;'],
  ['WEIGHT.match * near(f)', 'WEIGHT.match * boost * near(f)'],
  ['WEIGHT.match * far(f)', 'WEIGHT.match * boost * far(f)']];

/* A setting: loved (rule), w (weights for ratings), strength (history weight), patch, rot ['hard'|'soft', margin]. */
const SETTINGS = {
  app: { fam: 'app', name: 'the app (films-only average)' },
  fixed8: { fam: 'loved', name: 'loved: fixed 8 and up', loved: 'fixed' },
  shift15: { fam: 'shift', name: 'loved: average raised 0.15', shift: 0.15 },
  shift30: { fam: 'shift', name: 'loved: average raised 0.3', shift: 0.3 },
  shift50: { fam: 'shift', name: 'loved: average raised 0.5', shift: 0.5 },
  w123: { fam: 'weight', name: '8/9/10 weigh 1/2/3', w: r => r >= 10 ? 3 : r >= 9 ? 2 : 1 },
  w11520: { fam: 'weight', name: '8/9/10 weigh 1/1.5/2', w: r => r >= 10 ? 2 : r >= 9 ? 1.5 : 1 },
  w135: { fam: 'weight', name: '8/9/10 weigh 1/3/5', w: r => r >= 10 ? 5 : r >= 9 ? 3 : 1 },
  wrel: { fam: 'weight', name: 'weight = rating minus own average, at least 0.5', w: (r, avg) => Math.max(0.5, r - avg) },
  next03: { fam: 'sequel', name: 'sequel bonus 0.3', patch: [bonus(0.3)] },
  next02: { fam: 'sequel', name: 'sequel bonus 0.2', patch: [bonus(0.2)] },
  next01: { fam: 'sequel', name: 'sequel bonus 0.1', patch: [bonus(0.1)] },
  next005: { fam: 'sequel', name: 'sequel bonus 0.05', patch: [bonus(0.05)] },
  next0: { fam: 'sequel', name: 'sequel bonus 0', patch: [bonus(0)] },
  nextgenre: { fam: 'sequel', name: 'bonus 0.6, first-listed genre only', patch: [GENRE_ONLY] },
  hist07: { fam: 'strength', name: 'history weight 0.7', strength: 0.7 },
  hist10: { fam: 'strength', name: 'history weight 1.0', strength: 1.0 },
  match2: { fam: 'strength', name: 'match weight x2 with history', patch: MATCH2 },
  rot005: { fam: 'rotation', name: 'rotate within 0.005', rot: ['hard', 0.005] },
  rot01: { fam: 'rotation', name: 'rotate within 0.01', rot: ['hard', 0.01] },
  rot02: { fam: 'rotation', name: 'rotate within 0.02', rot: ['hard', 0.02] },
  soft01: { fam: 'rotation', name: 'shown in 7 days steps aside, 0.01', rot: ['soft', 0.01] },
  soft02: { fam: 'rotation', name: 'shown in 7 days steps aside, 0.02', rot: ['soft', 0.02] }
};
/* Added after the fresh people had been looked at, so these run on the tuning people only. They were never used to choose.
     node pipeline/experiments/history_rank.js extra     about two minutes; writes docs/research/history-ranking-extra.txt */
const STEP = ['soft', 0.01], EXTRA = {
  mixednext02: { fam: 'extra', name: 'average raised 0.3, sequel bonus 0.2', shift: 0.3, patch: [bonus(0.2)] },
  histgenre: { fam: 'extra', name: 'history 1.0, sequel in one genre', strength: 1.0, patch: [GENRE_ONLY] },
  histstep: { fam: 'extra', name: 'history 1.0, step aside', strength: 1.0, rot: STEP },
  genrestep: { fam: 'extra', name: 'sequel in one genre, step aside', patch: [GENRE_ONLY], rot: STEP },
  all3: { fam: 'extra', name: 'history 1.0, sequel in one genre, step aside', strength: 1.0, patch: [GENRE_ONLY], rot: STEP }
};
const FAMILIES = ['loved', 'weight', 'sequel', 'strength', 'rotation'];

function combos() {
  return JSON.parse(fs.readFileSync(path.join(DIR, 'choice.json'), 'utf8'));
}
function setting(key) {
  if (key !== 'combo' && key !== 'comborot') return SETTINGS[key] || EXTRA[key];
  const c = combos().chosen, out = { fam: 'combo', name: key === 'combo' ? 'combination' : 'combination + rotation', patch: [] };
  for (const fam of ['loved', 'weight', 'sequel']) {
    const s = SETTINGS[c[fam]];
    if (s.loved) out.loved = s.loved;
    if (s.w) out.w = s.w;
    out.patch.push(...(s.patch || []));
  }
  if (key === 'comborot') out.rot = SETTINGS[c.rotation].rot;
  return out;
}

/* ---------------------------------------------------------------- the engine and the people */

const hash = (...xs) => { let h = 2166136261; for (const x of xs) { h = Math.imul(h ^ x, 16777619); h ^= h >>> 13; h = Math.imul(h, 0x5bd1e995); h ^= h >>> 15; } return h >>> 0; };
function random(seed) {
  return () => {
    seed = seed + 0x6D2B79F5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
let SALT = 0, WEIGHTS = new Map();
globalThis.__mix = i => hash(SALT, i);
globalThis.__w = i => WEIGHTS.get(i) ?? 1;
globalThis.__recent = new Set();

let engineText;
function engine(def, plain) {
  engineText ||= execFileSync('git', ['show', `${COMMIT}:web/engine.js`], { cwd: ROOT, encoding: 'utf8' });
  const patch = [...(plain ? [] : def.patch || [])];
  if (!plain) {
    patch.push(weighted(def.strength || 0.35));
    patch.push(def.rot ? [BEST, `${RECORD} ${def.rot[0] === 'hard' ? rotate(def.rot[1]) : soft(def.rot[1])}`] : [BEST, `${RECORD} ${BEST.slice(BEST.indexOf('{') + 2)}`]);
  }
  const module = { exports: {} };
  new Function('module', patched(engineText, patch))(module);
  return module.exports;
}

/* Films at the date, groups and rounds, all from the app as it is, so every setting answers the same rounds. */
function world(set) {
  const input = JSON.parse(fs.readFileSync(path.join(DIR, `${set}.json`), 'utf8')), out = new Set(input.out), Base = engine({}, true);
  const films = Base.prepare(longList().map(f => ({ ...f, k: input.fame[f.i] ?? f.k, teach: !!f.teach || out.has(f.i) })));
  const groups = Object.fromEntries(input.genres.map(g => [g, Base.groups(films, g, { seed: 0 })]));
  const nine = Object.fromEntries(input.genres.map(g => [g, new Set(groups[g].flatMap(x => x.films.map(f => f.i)))]));
  const rounds = [];
  input.people.forEach((person, p) => {
    for (const g of input.genres) if (groups[g].length && person.later.some(i => films[i].g.includes(g) && !films[i].teach && !nine[g].has(i))) rounds.push([p, g]);
  });
  return { input, films, groups, rounds, Base };
}

/* What a person's file says under a setting: what importers.js would call loved and disliked, and each loved film's weight. */
const barFor = (person, def) => def.loved === 'fixed' ? 8 : Math.max(8, Math.min(person.avg + (def.shift || 0), 9));
function reading(person, def) {
  const bar = barFor(person, def), loved = [], disliked = [], weights = new Map();
  person.seen.forEach((i, n) => {
    const r = person.ratings[n];
    if (r >= bar) { loved.push(i); weights.set(i, def.w ? def.w(r, person.avg) : 1); }
    else if (r <= 4) disliked.push(i);
  });
  return { seen: person.seen, loved, disliked, told: person.told, weights };
}
/* The group they would tap, from the app's own reading of their file. */
function tapped(w, p, genre) {
  const person = w.input.people[p], loved = reading(person, {}).loved.map(i => w.films[i]), here = loved.filter(f => f.g.includes(genre)), from = here.length ? here : loved;
  const kinds = w.groups[genre];
  if (!from.length) return Math.floor(random(7 + 1000003 * person.user + 31 * genre.length + genre.charCodeAt(0))() * kinds.length);
  const mean = new Float32Array(from[0].u.length);
  for (const f of from) for (let i = 0; i < mean.length; i++) mean[i] += f.u[i] / from.length;
  let best = 0;
  kinds.forEach((g, j) => { if (w.Base.dot(g.center, mean) > w.Base.dot(kinds[best].center, mean)) best = j; });
  return best;
}
/* Picks as film numbers by role, and whether Your Vibe is the next film of a loved series. */
function picksFor(E, w, file, genre, kind) {
  const group = w.groups[genre][kind], shown = w.groups[genre].flatMap(g => g.films.map(f => f.i));
  const o = ask(w.films, file, genre, group, shown, true);
  WEIGHTS = file.weights;
  const found = E.picks(w.films, o), safe = found.find(x => x.role === 'safe');
  return { ids: ROLES.map(r => found.find(x => x.role === r)?.film.i ?? -1), next: safe && /This is the next one/.test(safe.why) ? safe.film.i : -1, o };
}

/* ---------------------------------------------------------------- part 1: the rounds */

/* Per person sums: hits, dislikes, sequel share, and the popularity-proof score. */
function roundsPart(key, set) {
  const def = setting(key), E = engine(def), w = world(set), { films, input, rounds, groups } = w, by = new Map();
  /* Ten fame bands, equal in number, over the films that can be suggested at the date. */
  const able = films.filter(f => !f.teach).sort((a, b) => a.k - b.k || a.i - b.i), band = new Int8Array(films.length);
  able.forEach((f, j) => { band[f.i] = Math.floor(10 * j / able.length); });
  const series = new Map(); for (const f of films) if (f.s) { if (!series.has(f.s)) series.set(f.s, []); series.get(f.s).push(f); }
  const files = new Map(), sets = input.people.map(p => ({ later: new Set(p.later), rated: new Set(p.later_rated), disliked: new Set(p.later_disliked) }));
  const of = p => {
    if (!by.has(p)) by.set(p, { rounds: 0, hit: 0, roleHit: [0, 0, 0], rated: [0, 0, 0], disliked: [0, 0, 0], picks: 0, safes: 0, next: 0, rotRounds: 0, rotHit: 0, rotRoleHit: [0, 0, 0], rotRated: [0, 0, 0], rotDisliked: [0, 0, 0], auc: [0, 0, 0], pairs: [0, 0, 0], loved: 0, cut: 0 });
    return by.get(p);
  };
  input.people.forEach((person, p) => {
    const file = reading(person, def);
    files.set(p, file);
  });
  rounds.forEach(([p, genre], n) => {
    const file = files.get(p), t = of(p), s = sets[p], kind = tapped(w, p, genre);
    const tally = (ids, share, prefix) => {
      const name = x => prefix ? prefix + x[0].toUpperCase() + x.slice(1) : x;
      t[name('hit')] += ids.some(i => s.later.has(i)) * share;
      ids.forEach((i, j) => {
        if (i < 0) return;
        t[name('roleHit')][j] += s.later.has(i) * share; t[name('rated')][j] += s.rated.has(i) * share; t[name('disliked')][j] += s.disliked.has(i) * share;
      });
    };
    if (def.rot) {
      if (n % ROTATE_EVERY) return;
      /* Fourteen days, the same answers, nothing marked. */
      const days = [];
      for (let d = 0; d < DAYS; d++) {
        SALT = hash(31, p, d);
        globalThis.__recent = new Set(days.slice(Math.max(0, d - 7)).flat());
        const got = picksFor(E, w, file, genre, kind);
        days.push(got.ids.filter(i => i >= 0));
        tally(got.ids, 1 / DAYS, 'rot');
      }
      globalThis.__recent = new Set();
      t.rotRounds++;
      return;
    }
    const aucNow = n % AUC_EVERY === 0;
    globalThis.__rec = aucNow ? {} : null;
    const got = picksFor(E, w, file, genre, kind), recorded = globalThis.__rec;
    globalThis.__rec = null;
    t.rounds++; tally(got.ids, 1);
    if (got.ids[0] >= 0) { t.safes++; t.next += got.next >= 0; }
    /* The same rounds as the rotations use, so they are compared like with like. */
    if (n % ROTATE_EVERY === 0) { tally(got.ids, 1, 'rot'); t.rotRounds++; }
    if (!aucNow) return;
    const seen = new Set(file.seen), shown = new Set(groups[genre].flatMap(g => g.films.map(f => f.i)));
    const open = films.filter(f => !f.teach && !seen.has(f.i) && !shown.has(f.i) && !(f.s && series.get(f.s).some(x => x.n < f.n && !seen.has(x.i))));
    const pools = [open.filter(f => f.g.includes(genre)), open.filter(f => !f.g.includes(genre)), open.filter(f => f.g.includes(genre))];
    ROLES.forEach((role, j) => {
      /* Hear Me Out orders by quality and uses match only to break ties. */
      const score = recorded[role];
      if (!score) return;
      const loved = pools[j].filter(f => s.later.has(f.i));
      if (!loved.length) return;
      const never = Array.from({ length: 10 }, () => []);
      for (const f of pools[j]) if (!s.rated.has(f.i)) never[band[f.i]].push(score(f));
      for (const x of never) x.sort((a, b) => a - b);
      const below = (a, v) => { let lo = 0, hi = a.length; while (lo < hi) { const m = lo + hi >> 1; if (a[m] < v) lo = m + 1; else hi = m; } return lo; };
      const upto = (a, v) => { let lo = 0, hi = a.length; while (lo < hi) { const m = lo + hi >> 1; if (a[m] <= v) lo = m + 1; else hi = m; } return lo; };
      for (const f of loved) {
        const a = never[band[f.i]];
        if (!a.length) continue;
        const v = score(f);
        t.auc[j] += (below(a, v) + upto(a, v)) / 2 / a.length; t.pairs[j]++;
      }
    });
  });
  /* What the loved rule does to each person. */
  input.people.forEach((person, p) => { if (by.has(p)) { const t = by.get(p); t.loved = files.get(p).loved.length; t.cut = barFor(person, def) > 8 ? 1 : 0; t.never = person.never ? 1 : 0; } });
  return { people: [...by] };
}

/* ---------------------------------------------------------------- part 2: every genre and group, and 14 days */

function tablePart(key, set) {
  const def = setting(key), E = engine(def), w = world(set), { input, groups } = w;
  const rand = random(41), order = input.people.map((_, p) => [rand(), p]).sort((a, b) => a[0] - b[0]).map(x => x[1]).slice(0, PEOPLE_IN_TABLE);
  const contexts = input.genres.flatMap(g => groups[g].map((_, k) => [g, k]));
  const table = [], days = [];
  for (const p of order) {
    const file = reading(input.people[p], def);
    SALT = hash(31, p, 0); globalThis.__recent = new Set();
    table.push(contexts.map(([g, k]) => { const got = picksFor(E, w, file, g, k); return [...got.ids, got.next]; }));
    if (!def.rot) continue;
    const draw = random(hash(43, p));
    const usual = contexts[Math.floor(draw() * contexts.length)];
    const run = same => {
      const shown = [];
      for (let d = 0; d < DAYS; d++) {
        const [g, k] = same ? usual : contexts[Math.floor(draw() * contexts.length)];
        SALT = hash(31, p, d);
        globalThis.__recent = new Set(shown.slice(Math.max(0, d - 7)).flat());
        shown.push(picksFor(E, w, file, g, k).ids.filter(i => i >= 0));
      }
      return shown;
    };
    days.push([run(true), run(false)]);
  }
  return { people: order, contexts: contexts.map(c => c.join('|')), table, days };
}

/* ---------------------------------------------------------------- measures */

const file = name => path.join(DIR, name + '.json');
const load = name => JSON.parse(fs.readFileSync(file(name), 'utf8'));
const sum = (xs, f) => xs.reduce((s, x) => s + f(x), 0);

/* Bootstrap over people; b given: the difference, over the same people. [value, low, high] */
function boot(a, b, of) {
  const ids = [...a.keys()].filter(p => !b || b.has(p)), rand = random(29), value = some => of(some.map(p => a.get(p))) - (b ? of(some.map(p => b.get(p))) : 0), draws = [];
  for (let d = 0; d < DRAWS; d++) draws.push(value(Array.from(ids, () => ids[Math.floor(rand() * ids.length)])));
  draws.sort((x, y) => x - y);
  return [value(ids), draws[Math.floor(0.025 * DRAWS)], draws[Math.ceil(0.975 * DRAWS) - 1]];
}
const rot = (x, on) => on ? 'rot' + x[0].toUpperCase() + x.slice(1) : x;
const HIT = on => ts => { const some = ts.filter(t => t[rot('rounds', on)]); return sum(some, t => t[rot('hit', on)] / t[rot('rounds', on)]) / some.length; };
const HITR = (j, on) => ts => { const some = ts.filter(t => t[rot('rounds', on)]); return sum(some, t => t[rot('roleHit', on)][j] / t[rot('rounds', on)]) / some.length; };
const DIS = on => ts => sum(ts, t => sum(t[rot('disliked', on)], x => x)) / Math.max(1e-9, sum(ts, t => sum(t[rot('rated', on)], x => x)));
const DISR = (j, on) => ts => sum(ts, t => t[rot('disliked', on)][j]) / Math.max(1e-9, sum(ts, t => t[rot('rated', on)][j]));
const AUC = j => ts => { const some = ts.filter(t => t.pairs[j]); return sum(some, t => t.auc[j] / t.pairs[j]) / some.length; };
const SEQ = ts => { const some = ts.filter(t => t.safes); return sum(some, t => t.next / t.safes) / some.length; };

const roundsOf = (key, set) => new Map(load(`${set}-rounds-${key}`).people);

/* From the table of every genre and group. */
function breadth(key, set) {
  const T = load(`${set}-table-${key}`), N = T.table.length;
  const roles = ROLES.map((_, j) => {
    const all = new Map(); let n = 0;
    for (const person of T.table) for (const row of person) if (row[j] >= 0) { all.set(row[j], (all.get(row[j]) || 0) + 1); n++; }
    return { films: all.size, effective: Math.exp(-sum([...all.values()], x => x / n * Math.log(x / n))) };
  });
  const everything = new Map(); let n = 0;
  for (const person of T.table) for (const row of person) for (const i of row.slice(0, 3)) if (i >= 0) { everything.set(i, (everything.get(i) || 0) + 1); n++; }
  /* How often another person gets the same film for the same genre, group and pick. */
  const counts = T.contexts.map((_, c) => ROLES.map((__, j) => { const m = new Map(); for (const person of T.table) m.set(person[c][j], (m.get(person[c][j]) || 0) + 1); return m; }));
  const per = new Map(T.table.map((person, u) => {
    const own = ROLES.map((_, j) => new Set(person.map(row => row[j]).filter(i => i >= 0)).size);
    const films = new Set(person.flatMap(row => row.slice(0, 3)).filter(i => i >= 0)).size;
    const overlap = ROLES.map((_, j) => sum(person.map((row, c) => [row, c]), ([row, c]) => row[j] < 0 ? 0 : (counts[c][j].get(row[j]) - 1) / (N - 1)) / person.length);
    /* One next film filling Your Vibe in several genres. */
    const where = new Map();
    person.forEach((row, c) => { if (row[3] >= 0) { if (!where.has(row[3])) where.set(row[3], new Set()); where.get(row[3]).add(T.contexts[c].split('|')[0]); } });
    const most = Math.max(0, ...[...where.values()].map(s => s.size));
    /* Fourteen days with a fresh genre and group each day. With rotation, from the simulation; else from the table. */
    let repeatSame = 1, repeatFresh, distinct;
    const repeats = shown => { const ever = new Set(); let again = 0, later = 0; shown.forEach((day, d) => { if (d) for (const i of day) { later++; again += ever.has(i); } day.forEach(i => ever.add(i)); }); return [again / Math.max(1, later), ever.size]; };
    if (T.days.length) { repeatSame = repeats(T.days[u][0])[0]; [repeatFresh, distinct] = repeats(T.days[u][1]); }
    else {
      const draw = random(hash(43, T.people[u]));
      draw();
      const shown = Array.from({ length: DAYS }, () => person[Math.floor(draw() * person.length)].slice(0, 3).filter(i => i >= 0));
      [repeatFresh, distinct] = repeats(shown);
    }
    return [T.people[u], { own, films, overlap, seq2: most >= 2, seq3: most >= 3, repeatSame, repeatFresh, distinct }];
  }));
  return { roles, films: everything.size, effective: Math.exp(-sum([...everything.values()], x => x / n * Math.log(x / n))), per };
}
const MEAN = f => ts => sum(ts, f) / ts.length;

/* ---------------------------------------------------------------- choosing */

function tuneRows() {
  const base = roundsOf('app', 'tune'), keys = Object.keys(SETTINGS);
  return keys.map(k => {
    const got = roundsOf(k, 'tune'), on = !!SETTINGS[k].rot, B = breadth(k, 'tune'), per = [...B.per.values()];
    const auc = on ? 0 : (boot(got, base, AUC(0))[0] + boot(got, base, AUC(1))[0]) / 2;
    const hit = boot(got, base, HIT(on))[0], dis = boot(got, base, DIS(on))[0];
    return { k, fam: SETTINGS[k].fam, auc, hit, dis, safe: B.roles[0].effective, repeat: MEAN(t => t.repeatSame)(per), ok: auc >= -0.005 && hit >= -0.005 && dis <= 0.01 };
  });
}
function choose() {
  const rows = tuneRows(), app = rows.find(r => r.k === 'app'), chosen = {}, failed = [];
  for (const fam of FAMILIES) {
    const mine = rows.filter(r => r.fam === fam), ok = mine.filter(r => r.ok);
    if (fam === 'loved' || fam === 'weight' || fam === 'strength') chosen[fam] = [app, ...ok].sort((a, b) => b.auc - a.auc)[0].k;
    else if (fam === 'sequel') chosen[fam] = [app, ...ok].sort((a, b) => b.safe - a.safe)[0].k;
    else if (ok.length) chosen[fam] = ok.sort((a, b) => a.repeat - b.repeat)[0].k;
    else { chosen[fam] = mine.sort((a, b) => b.hit - a.hit)[0].k; failed.push(fam); }
  }
  fs.writeFileSync(file('choice'), JSON.stringify({ chosen, failed }));
}
const freshKeys = () => { const c = combos().chosen; return [...new Set(['app', 'shift15', 'shift30', 'shift50', ...FAMILIES.map(f => c[f]), 'combo', 'comborot'])]; };

/* ---------------------------------------------------------------- the report */

const pc = x => (100 * x).toFixed(1) + '%';
const ci = ([v, lo, hi], scale = 100, places = 1) => { const f = x => (x > 0 ? '+' : '') + (scale * x).toFixed(places); return `${f(v)} [${f(lo)},${f(hi)}]`; };
const plain = ([v, lo, hi], scale = 100, places = 1) => `${(scale * v).toFixed(places)} [${(scale * lo).toFixed(places)},${(scale * hi).toFixed(places)}]`;

function report() {
  const lines = [], say = (s = '') => lines.push(s), { chosen, failed } = combos();
  const table = (cols, rows) => {
    const w = cols.map((_, j) => Math.max(...[cols, ...rows].map(r => String(r[j]).length)));
    for (const r of [cols, ...rows]) say('  ' + r.map((x, j) => j ? String(x).padStart(w[j]) : String(x).padEnd(w[j])).join('  '));
  };
  const name = k => setting(k).name;
  say(`Printed by pipeline/experiments/history_rank.js. Films only. engine.js as committed at ${COMMIT}.`);
  say();
  say('Definitions. hits: rounds where a pick was later loved (8+), mean over people. disliked: of picks the person rated');
  say('later, the share rated 4 or less. proof (popularity-proof score): within ten equal fame bands of the films that role');
  say('could take, how often the score puts a later-loved film above one the person never rated; 0.5 is guessing; it uses');
  say(`every ${AUC_EVERY}rd round. films, effective: over ${PEOPLE_IN_TABLE} people, each asked every genre and group once. own: different films`);
  say('one person meets over those. same pick: how often another person gets the same film for the same genre, group and pick.');
  say(`repeat: share of picks on days 2-${DAYS} already shown. Differences are the setting minus the app, [95% range over people].`);
  say(`Rotations are judged over ${DAYS} days on every ${ROTATE_EVERY}th round, against the app on the same rounds, and have no proof score`);
  say('of their own: they do not change the score.');

  for (const [set, keys, title] of [['tune', Object.keys(SETTINGS).concat(['combo', 'comborot']), 'TUNING PEOPLE (January 2022, app_picks half 0). Settings are chosen here.'],
    ['fresh', freshKeys(), 'FRESH PEOPLE (January 2020, in neither app_picks test). Looked at once.']]) {
    const base = roundsOf('app', set), B0 = breadth('app', set), got = new Map(keys.map(k => [k, roundsOf(k, set)])), B = new Map(keys.map(k => [k, breadth(k, set)]));
    const on = k => !!setting(k).rot, vals = m => [...m.values()];
    say(`\n${'='.repeat(100)}\n${title}`);
    say(`${base.size.toLocaleString('en-US')} people, ${sum(vals(base), t => t.rounds).toLocaleString('en-US')} rounds.`);
    say(`The app: hits ${plain(boot(base, null, HIT(false)))}, disliked ${plain(boot(base, null, DIS(false)))}.`);
    table(['the app, by pick', 'hits', 'disliked', 'proof', 'films', 'effective', 'own', 'same pick'], ROLES.map((r, j) => [r,
      plain(boot(base, null, HITR(j))), plain(boot(base, null, DISR(j))), plain(boot(base, null, AUC(j)), 1, 3), B0.roles[j].films, B0.roles[j].effective.toFixed(0),
      MEAN(t => t.own[j])(vals(B0.per)).toFixed(1), pc(MEAN(t => t.overlap[j])(vals(B0.per)))]));

    say('\n1. Relevance: hits and disliked, minus the app');
    table(['setting', 'hits, any', 'safe', 'bridge', 'dare', 'disliked, all', 'safe', 'bridge', 'dare'], keys.filter(k => k !== 'app').map(k => {
      const a = got.get(k), o = on(k);
      return [name(k), ci(boot(a, base, HIT(o))), ...[0, 1, 2].map(j => ci(boot(a, base, HITR(j, o)))), ci(boot(a, base, DIS(o))), ...[0, 1, 2].map(j => ci(boot(a, base, DISR(j, o))))];
    }));
    say('\n2. Popularity-proof score, minus the app (in thousandths)');
    table(['setting', 'Your Vibe', 'Switch It Up', 'Hear Me Out'], keys.filter(k => k !== 'app' && !on(k)).map(k => [name(k), ...[0, 1, 2].map(j => ci(boot(got.get(k), base, AUC(j)), 1000, 1))]));

    say('\n3. Variety over everyone (no ranges for counts: resampling people drops films)');
    table(['setting', 'films', 'effective', 'safe films', 'safe eff.', 'bridge films', 'bridge eff.', 'dare films', 'dare eff.'], keys.map(k => {
      const b = B.get(k); return [name(k), b.films, b.effective.toFixed(0), ...b.roles.flatMap(r => [r.films, r.effective.toFixed(0)])];
    }));
    say('\n4. One person, and how alike two people are, minus the app (own: films; same pick: points)');
    table(['setting', 'own films', 'own safe', 'own bridge', 'own dare', 'same pick safe', 'same bridge', 'same dare'], keys.filter(k => k !== 'app').map(k => {
      const a = B.get(k).per, z = B0.per;
      return [name(k), ci(boot(a, z, MEAN(t => t.films)), 1), ...[0, 1, 2].map(j => ci(boot(a, z, MEAN(t => t.own[j])), 1)), ...[0, 1, 2].map(j => ci(boot(a, z, MEAN(t => t.overlap[j]))))];
    }));
    table(['the app', 'own films', 'same pick safe', 'same bridge', 'same dare'], [['all genres and groups', plain(boot(B0.per, null, MEAN(t => t.films)), 1),
      ...[0, 1, 2].map(j => plain(boot(B0.per, null, MEAN(t => t.overlap[j]))))]]);
    say(`\n5. ${DAYS} days, nothing marked as watched`);
    table(['setting', 'repeat, same answers', 'repeat, fresh answers', 'films in 14 days, fresh'], keys.map(k => {
      const p = B.get(k).per; return [name(k), plain(boot(p, null, MEAN(t => t.repeatSame))), plain(boot(p, null, MEAN(t => t.repeatFresh))), MEAN(t => t.distinct)(vals(p)).toFixed(1)];
    }));
    say('\n6. Sequels. next film: share of Your Vibe picks in rounds. 2+ genres: share of people with one next film in Your Vibe in that many.');
    table(['setting', 'Your Vibe is a next film', '2+ genres', '3+ genres'], keys.filter(k => !on(k)).map(k => {
      const p = B.get(k).per; return [name(k), plain(boot(got.get(k), null, SEQ)), plain(boot(p, null, MEAN(t => +t.seq2))), plain(boot(p, null, MEAN(t => +t.seq3)))];
    }));
    say('\n7. The loved rule. cut above 8: share of people none of whose 8s count as loved.');
    table(['rule', 'cut above 8', 'loved films per person', 'people with none'], keys.filter(k => k === 'app' || ['loved', 'shift'].includes(SETTINGS[k]?.fam)).map(k => {
      const a = got.get(k); return [name(k), pc(MEAN(t => t.cut)(vals(a))), MEAN(t => t.loved)(vals(a)).toFixed(1), pc(MEAN(t => +!t.loved)(vals(a)))];
    }));
    if (set === 'fresh') {
      const strict = m => new Map([...m].filter(([, t]) => t.never)), b = strict(base);
      say(`\n8. The ${b.size} fresh people who were never test people at any cut, minus the app`);
      table(['setting', 'hits', 'disliked'], ['combo', 'comborot'].map(k => [name(k), ci(boot(strict(got.get(k)), b, HIT(on(k)))), ci(boot(strict(got.get(k)), b, DIS(on(k))))]));
    }
  }
  say('\nChoice made on the tuning people, by the rule at the top of the script:');
  for (const f of FAMILIES) say(`  ${f}: ${SETTINGS[chosen[f]].name}${failed.includes(f) ? ' (none passed: the one losing fewest hits)' : ''}`);
  say('\nEligibility on the tuning people (proof and hits and disliked minus the app):');
  table(['setting', 'proof, thousandths', 'hits', 'disliked', 'passes'], tuneRows().filter(r => r.k !== 'app').map(r => [SETTINGS[r.k].name,
    SETTINGS[r.k].rot ? 'same score' : (1000 * r.auc).toFixed(1), (100 * r.hit).toFixed(1), (100 * r.dis).toFixed(1), r.ok ? 'yes' : 'no']));
  fs.writeFileSync(OUT, lines.join('\n') + '\n');
  console.log(lines.join('\n'));
}

function extra() {
  const set = 'tune', base = roundsOf('app', set), B0 = breadth('app', set), lines = ['Printed by pipeline/experiments/history_rank.js extra. Tuning people only, added after the main run. Minus the app, [95% range over people].', 'The app starts from a films-only average, which is what separate averages would give. "Average raised 0.3" imitates a file with shows in it.', 'The same measures as history-ranking-results.txt. repeat and next film are plain values, not differences.', ''];
  const rows = [['setting', 'hits', 'disliked', 'films', 'own films', 'repeat, same', 'repeat, fresh', 'next film', '2+ genres']];
  for (const k of ['app', 'shift30', 'next02', 'mixednext02', 'nextgenre', 'hist10', 'soft01', ...Object.keys(EXTRA).slice(1)]) {
    const a = roundsOf(k, set), b = breadth(k, set), p = b.per, o = !!setting(k).rot;
    rows.push([setting(k).name, k === 'app' ? '-' : ci(boot(a, base, HIT(o))), k === 'app' ? '-' : ci(boot(a, base, DIS(o))), b.films, k === 'app' ? '-' : ci(boot(p, B0.per, MEAN(t => t.films)), 1),
      ...[t => t.repeatSame, t => t.repeatFresh].map(f => pc(MEAN(f)([...p.values()]))), o ? '-' : pc(SEQ([...a.values()])), pc(MEAN(t => +t.seq2)([...p.values()]))]);
  }
  const w = rows[0].map((_, j) => Math.max(...rows.map(r => String(r[j]).length)));
  lines.push(...rows.map(r => r.map((x, j) => j ? String(x).padStart(w[j]) : String(x).padEnd(w[j])).join('  ')));
  fs.writeFileSync(path.join(ROOT, 'docs/research/history-ranking-extra.txt'), lines.join('\n') + '\n'); console.log(lines.join('\n'));
}

/* ---------------------------------------------------------------- running */

async function pool(jobs) {
  let next = 0;
  const one = async () => {
    while (next < jobs.length) {
      const job = jobs[next++], start = Date.now();
      await new Promise((done, fail) => {
        const child = spawn(process.execPath, ['--max-old-space-size=1500', __filename, 'part', ...job], { stdio: ['ignore', 'inherit', 'inherit'] });
        child.on('close', code => code ? fail(new Error(`${job.join(' ')}: ${code}`)) : done());
      });
      console.error(`[${((Date.now() - start) / 1000).toFixed(0)}s] ${job.join(' ')}  (${next}/${jobs.length})`);
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, one));
}
const jobsFor = (keys, set) => keys.flatMap(k => [['rounds', k, set], ['table', k, set]]);

async function main() {
  await pool(jobsFor(Object.keys(SETTINGS), 'tune'));
  choose();
  await pool(jobsFor(['combo', 'comborot'], 'tune'));
  await pool(jobsFor(freshKeys(), 'fresh'));
  report();
}

module.exports = { HISTORY, BEST, soft, GENRE_ONLY, COMMIT, world, reading, tapped, hash, random };

if (require.main === module) {
  const [what, ...rest] = process.argv.slice(2);
  if (what === 'part') {
    const [kind, key, set] = rest;
    fs.writeFileSync(file(`${set}-${kind}-${key}`), JSON.stringify((kind === 'rounds' ? roundsPart : tablePart)(key, set)));
  } else if (what === 'report') report();
  else if (what === 'extra') pool(jobsFor(Object.keys(EXTRA), 'tune')).then(extra);
  else main().catch(err => { console.error(err); process.exitCode = 1; });
}
