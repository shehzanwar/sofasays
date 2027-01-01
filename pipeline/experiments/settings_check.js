/* Do the recommended settings hold together, and on new people? docs/research/settings-check.md

     python pipeline/experiments/settings_check.py     first: the new people
     node pipeline/experiments/settings_check.js tune  tuning people: history value, both kinds of mark, rotation by role
     node pipeline/experiments/settings_check.js new   the new people, once
     node pipeline/experiments/settings_check.js report
     node pipeline/experiments/settings_check.js genre the sequel bonus's genre, tuning people (added after `new`)
     node pipeline/experiments/settings_check.js tv    TV picks with and without the change, the proposed code against the
                                                       tested code, and sequels' genre order
   Each run: at most 3 processes. engine.js as committed at COMMIT, patched in memory. web/ is never changed.
   Writes raw/films/settings-check/ and docs/research/settings-check-results.txt.

   DECLARED BEFORE THE FIRST RUN

   Every setting is judged on the same people and rounds. Each round is 14 days of the same answers, nothing marked;
   hits and disliked are the mean over the 14 days (a setting that cannot change between days is worked out once).
   A "fresh answers" run takes a new genre and group each day, the same ones for every setting.

   1. HISTORY VALUE (tuning people). 0.7, 1.0, 1.4, 2.0 against 0.35. Eligible: the popularity-proof score (mean of Your
      Vibe and Switch It Up) falls by at most 0.005, hits fall by at most 0.5 point, disliked rises by at most 1.0
      point, and one person meets at most 4 fewer different films over all genres and groups. The tuned value is the
      eligible one with the highest popularity-proof score; if none, 0.35.
   2. ROTATION BY ROLE (tuning people, history 0.35). Margins 0, 0.005, 0.01, 0.02, 0.04 on one role at a time. For
      each role: eligible if hits (any pick) fall by at most 0.2 point and that role's disliked share rises by at most
      1.0 point. Take the eligible margin with the fewest repeats in that role; if none, that role does not step aside.
   3. NEW PEOPLE, looked at once. All eight of: history (0.35 or tuned) x step aside 0.01 (off, on) x sequel bonus in
      the first-listed genre only (off, on). Also: the per-role margins (history 0.35 and tuned), and the other sequel
      rule, "a next film shown in the last 7 days loses its bonus" (alone, and with tuned history and step aside).
      Confirmed, if on the new people:
        history: the range of its own effect on hits is above 0, disliked up at most 1.0 point, own films down at most 4.
        step aside: repeats with fresh answers fall by 5 points or more, hits fall by at most 0.5 point.
        first-listed sequel rule (and the weekly one, judged alone against the app): people with one next film in 2+
          genres at least halved (first-listed: single sitting; weekly: over the 14 days), hits fall by at most 0.5
          point, disliked up at most 1.0, popularity-proof score down at most 0.005.
        per-role margins instead of 0.01 everywhere: fewer repeats with fresh answers, and hits no more than 0.2 point
          under the uniform margin's. */
'use strict';
const fs = require('node:fs'), path = require('node:path'), { spawn, execFileSync } = require('node:child_process');
const { patched, ask, longList } = require('./app_picks.js');
const hr = require('./history_rank.js');
const { hash, random } = hr;
const ROOT = path.resolve(__dirname, '../..'), DIR = path.join(ROOT, 'raw/films/settings-check');
const OUT = path.join(ROOT, 'docs/research/settings-check-results.txt');
const AT_ONCE = 4, DRAWS = 500, ROLES = ['safe', 'bridge', 'dare'], NAMES = ['Your Vibe', 'Switch It Up', 'Hear Me Out'];
const DAYS = 14, TABLE_TUNE = 600, ROTATE_EVERY = 3;
const NEW_SETS = ['2021-07-01', '2020-07-01', '2019-07-01', '2018-07-01', '2018-01-01', '2017-01-01'].map(c => `../settings-check/new-${c}`);
const HISTORIES = [0.35, 0.7, 1.0, 1.4, 2.0], MARGINS = [0, 0.005, 0.01, 0.02, 0.04];
const file = name => path.join(DIR, name + '.json');
const load = name => JSON.parse(fs.readFileSync(file(name), 'utf8'));
const choice = () => load('choice');

/* ---------------------------------------------------------------- settings */

const ONCE = ['(!shelf && followsLoved(f) ? WEIGHT.next : 0)', '(!shelf && followsLoved(f) && !globalThis.__nexted.has(f.i) ? WEIGHT.next : 0)'];
/* ADDED AFTER THE NEW PEOPLE WERE LOOKED AT, tried on tuning people only: the bonus in the series' most telling genre
   (build_films.py's own order for which genre says most), because the first-listed genre is only the fixed list order. */
const TELLING = ['(!shelf && followsLoved(f) ? WEIGHT.next : 0)',
  "(!shelf && followsLoved(f) && (!genre || genre === ['Animation', 'Horror', 'Sci-fi', 'Fantasy', 'Action', 'Romance', 'Comedy', 'Crime', 'Thriller', 'Drama'].find(g => f.g.includes(g))) ? WEIGHT.next : 0)"];
/* ALSO ADDED AFTER THE NEW PEOPLE WERE LOOKED AT: the stronger history for Your Vibe and Switch It Up only. Hear Me Out
   keeps 0.35. `node settings_check.js gentle` tries it on both groups and writes settings-check-extra.txt. The new
   people's picks are therefore seen a second time, so that half is no longer a clean check. */
const GENTLE = [
  ['const [low, high] = thirds(all, match), floors = ps.map(p => thirds(all, f => dot(f.u, p))[0]);', 'const mild = people.map(p => taste({ ...p, history: [] , mild: p.history }, dims)), close = f => fit(f, mild);\n    const [low, high] = thirds(all, close), floors = mild.map(p => thirds(all, f => dot(f.u, p))[0]);'],
  ['match(f) >= low && ps.every((p, j) =>', 'close(f) >= low && mild.every((p, j) =>'],
  ['middle = f => match(f) < high;', 'middle = f => close(f) < high;'],
  ['rank(f) + 0.001 * match(f);', 'rank(f) + 0.001 * close(f);'],
  ['function taste({ group, loved = [], disliked = [], history = [] }, dims) {', 'function taste({ group, loved = [], disliked = [], history = [], mild = [] }, dims) {'],
  ['    if (disliked.length)', '    if (mild.length) add(q, norm(mean(mild.map(f => f.u))), 0.35);\n    if (disliked.length)']];
const off = [-1, -1, -1], all = m => [m, m, m];
const def = ({ h = 0.35, margins = off, sequel = null, gentle = false }) => ({ h, margins, sequel, gentle });
const NAME = { first: 'sequel in first genre', once: 'sequel bonus once a week', telling: 'sequel in most telling genre' };
const label = d => [`history ${d.h}`, d.margins.every(m => m < 0) ? '' : d.margins.every(m => m === d.margins[0]) ? `step aside ${d.margins[0]}` : `step aside by role ${d.margins.map(m => m < 0 ? 'off' : m).join('/')}`, NAME[d.sequel] || '', d.gentle ? 'Hear Me Out keeps 0.35' : ''].filter(Boolean).join(', ');

/* Every setting by key. Keys that need the tuned value or margins are made after `tune`. */
function settings(key) {
  let m;
  if ((m = key.match(/^h([\d.]+)$/))) return def({ h: +m[1] });
  if ((m = key.match(/^role(\d)-([\d.]+)$/))) return def({ margins: off.map((x, j) => j === +m[1] ? +m[2] : x) });
  if (key === 'telling') return def({ sequel: 'telling' });
  if (key === 'gentleH') return def({ h: 1, gentle: true });
  if (key === 'full') return def({ h: 1, margins: all(0.01), sequel: 'telling' });
  if (key === 'fullgentle') return def({ h: 1, margins: all(0.01), sequel: 'telling', gentle: true });
  const c = choice();
  if ((m = key.match(/^f([01])([01])([01])$/))) return def({ h: +m[1] ? c.history : 0.35, margins: +m[2] ? all(0.01) : off, sequel: +m[3] ? 'first' : null });
  if (key === 'perrole') return def({ margins: c.margins });
  if (key === 'histperrole') return def({ h: c.history, margins: c.margins });
  if (key === 'once') return def({ sequel: 'once' });
  if (key === 'histonce') return def({ h: c.history, margins: all(0.01), sequel: 'once' });
  throw new Error('No setting ' + key);
}
const FACTORIAL = ['f000', 'f100', 'f010', 'f001', 'f110', 'f101', 'f011', 'f111'];
const NEW_KEYS = () => [...FACTORIAL, 'perrole', 'histperrole', 'once', 'histonce'];
const ROLE_KEYS = ROLES.flatMap((_, j) => MARGINS.map(x => `role${j}-${x}`));

let engineText;
function engine(d, source) {
  engineText ||= execFileSync('git', ['show', `${hr.COMMIT}:web/engine.js`], { cwd: ROOT, encoding: 'utf8' });
  const patch = [[hr.HISTORY, hr.HISTORY.replace('0.35', String(d.h))],
    [hr.BEST, `const best = (pool, score, role, tells) => { if (globalThis.__rec && !globalThis.__rec[role]) globalThis.__rec[role] = score; const margin = globalThis.__margins[role]; ${hr.soft('margin')}`]];
  if (d.sequel) patch.push({ first: hr.GENRE_ONLY, once: ONCE, telling: TELLING }[d.sequel]);
  if (d.gentle) patch.push(...GENTLE);
  const module = { exports: {} };
  new Function('module', patched(source || engineText, patch))(module);
  return module.exports;
}
function arm(d) {
  globalThis.__margins = { safe: d.margins[0], bridge: d.margins[1], dare: d.margins[2] };
  globalThis.__recent = new Set(); globalThis.__nexted = new Set();
}

/* One set of picks. marks: loved films marked in the app (they count in their genre, as in flow.js); the rest are history. */
function picksFor(E, w, read, genre, kind, marks) {
  const group = w.groups[genre][kind], shown = w.groups[genre].flatMap(g => g.films.map(f => f.i));
  const o = ask(w.films, read, genre, group, shown, true);
  if (marks) {
    o.people[0].loved = marks.map(i => w.films[i]).filter(f => f.g.includes(genre));
    o.people[0].history = o.people[0].history.filter(f => !marks.includes(f.i));
  }
  const found = E.picks(w.films, o), safe = found.find(x => x.role === 'safe');
  return { ids: ROLES.map(r => found.find(x => x.role === r)?.film.i ?? -1), next: safe && /This is the next one/.test(safe.why) ? safe.film.i : -1 };
}

/* 14 days. at(d): the genre and group that day. Steps aside and the weekly rule look 7 days back. */
function days(E, w, read, d, at, seed) {
  const moves = d.margins.some(m => m >= 0), weekly = d.sequel === 'once', out = [];
  for (let day = 0; day < DAYS; day++) {
    const [g, k] = at(day), past = out.slice(Math.max(0, day - 7));
    globalThis.__recent = new Set(moves ? past.flatMap(x => x.ids) : []);
    globalThis.__nexted = new Set(weekly ? past.map(x => x.next).filter(i => i >= 0) : []);
    out.push({ ...picksFor(E, w, read, g, k), genre: g });
  }
  globalThis.__recent = new Set(); globalThis.__nexted = new Set();
  return out;
}
/* Share of the picks on days 2-14 that were shown on an earlier day: [again, picks], for all and by role. */
function repeats(run) {
  const ever = new Set(), out = [[0, 0], [0, 0], [0, 0], [0, 0]];
  run.forEach((day, d) => {
    if (d) day.ids.forEach((i, j) => { if (i >= 0) for (const x of [0, j + 1]) { out[x][0] += ever.has(i); out[x][1]++; } });
    day.ids.forEach(i => { if (i >= 0) ever.add(i); });
  });
  return out;
}

/* ---------------------------------------------------------------- rounds */

const blank = () => ({ rounds: 0, hit: 0, roleHit: [0, 0, 0], rated: [0, 0, 0], disliked: [0, 0, 0], safes: 0, next: 0, auc: [0, 0, 0], pairs: [0, 0, 0], rep: [[0, 0], [0, 0], [0, 0], [0, 0]], history: 0 });

/* The popularity-proof score, as in history_rank.js: a later-loved film against never-rated films about as famous. */
function proofMaker(w) {
  const { films, groups } = w;
  const able = films.filter(f => !f.teach).sort((a, b) => a.k - b.k || a.i - b.i), band = new Int8Array(films.length);
  able.forEach((f, j) => { band[f.i] = Math.floor(10 * j / able.length); });
  const series = new Map(); for (const f of films) if (f.s) { if (!series.has(f.s)) series.set(f.s, []); series.get(f.s).push(f); }
  const below = (a, v, strict) => { let lo = 0, hi = a.length; while (lo < hi) { const m = lo + hi >> 1; if (strict ? a[m] < v : a[m] <= v) lo = m + 1; else hi = m; } return lo; };
  return (t, scores, seenIds, sets, genre) => {
    const seen = new Set(seenIds), shown = new Set(groups[genre].flatMap(g => g.films.map(f => f.i)));
    const open = films.filter(f => !f.teach && !seen.has(f.i) && !shown.has(f.i) && !(f.s && series.get(f.s).some(x => x.n < f.n && !seen.has(x.i))));
    const pools = [open.filter(f => f.g.includes(genre)), open.filter(f => !f.g.includes(genre)), open.filter(f => f.g.includes(genre))];
    ROLES.forEach((role, j) => {
      const score = scores[role];
      if (!score) return;
      const loved = pools[j].filter(f => sets.later.has(f.i));
      if (!loved.length) return;
      const never = Array.from({ length: 10 }, () => []);
      for (const f of pools[j]) if (!sets.rated.has(f.i)) never[band[f.i]].push(score(f));
      for (const x of never) x.sort((a, b) => a - b);
      for (const f of loved) {
        const a = never[band[f.i]];
        if (!a.length) continue;
        const v = score(f);
        t.auc[j] += (below(a, v, true) + below(a, v, false)) / 2 / a.length; t.pairs[j]++;
      }
    });
  };
}

function tally(t, ids, share, s) {
  t.hit += ids.some(i => s.later.has(i)) * share;
  ids.forEach((i, j) => {
    if (i < 0) return;
    t.roleHit[j] += s.later.has(i) * share; t.rated[j] += s.rated.has(i) * share; t.disliked[j] += s.disliked.has(i) * share;
  });
}
const setsOf = p => ({ later: new Set(p.later), rated: new Set(p.later_rated), disliked: new Set(p.later_disliked) });

function roundsPart(key, sets, every) {
  const d = settings(key), E = engine(d), by = [];
  const timed = d.margins.some(m => m >= 0) || d.sequel === 'once';
  for (const set of sets) {
    const w = hr.world(set), proof = proofMaker(w), people = new Map();
    w.rounds.forEach(([p, genre], n) => {
      if (n % every) return;
      const person = w.input.people[p];
      if (!people.has(p)) { const read = hr.reading(person, {}); people.set(p, { read, sets: setsOf(person), t: { ...blank(), history: read.loved.length } }); }
      const { read, sets: s, t } = people.get(p), kind = hr.tapped(w, p, genre);
      arm(d);
      globalThis.__rec = {};
      const first = picksFor(E, w, read, genre, kind), scores = globalThis.__rec;
      globalThis.__rec = null;
      proof(t, scores, read.seen, s, genre);
      const run = timed ? days(E, w, read, d, () => [genre, kind]) : Array(DAYS).fill(first);
      t.rounds++;
      for (const day of run) {
        tally(t, day.ids, 1 / DAYS, s);
        if (day.ids[0] >= 0) { t.safes += 1 / DAYS; t.next += (day.next >= 0) / DAYS; }
      }
      repeats(run).forEach(([a, b], j) => { t.rep[j][0] += a; t.rep[j][1] += b; });
    });
    for (const [p, { t }] of people) by.push([w.input.people[p].user, t]);
  }
  return { people: by };
}

/* Both kinds of mark: 5 random loved films marked in the app, two different draws, and the same history with no marks. */
function marksPart(h) {
  const d = def({ h: +h }), E = engine(d), w = hr.world('tune'), people = new Map(), out = new Map();
  w.rounds.forEach(([p, genre], n) => {
    if (n % ROTATE_EVERY) return;
    const person = w.input.people[p];
    if (!people.has(p)) {
      const read = hr.reading(person, {});
      const draw = seed => { const r = random(hash(seed, person.user)); return read.loved.map(i => [r(), i]).sort((a, b) => a[0] - b[0]).slice(0, 5).map(x => x[1]); };
      people.set(p, read.loved.length >= 10 ? { read, sets: setsOf(person), A: draw(11), B: draw(12) } : null);
    }
    const x = people.get(p);
    if (!x) return;
    if (!out.has(person.user)) out.set(person.user, { rounds: 0, marked: 0, ab: [0, 0, 0, 0], none: [0, 0, 0, 0], hit: 0, hitNone: 0 });
    const t = out.get(person.user), kind = hr.tapped(w, p, genre);
    arm(d);
    const a = picksFor(E, w, x.read, genre, kind, x.A).ids, b = picksFor(E, w, x.read, genre, kind, x.B).ids;
    /* The same history as draw A, with its marks ignored. */
    const bare = { ...x.read, loved: x.read.loved.filter(i => !x.A.includes(i)), seen: x.read.seen };
    const c = picksFor(E, w, bare, genre, kind).ids;
    t.rounds++;
    t.marked += x.A.some(i => w.films[i].g.includes(genre));
    for (const [to, other] of [[t.ab, b], [t.none, c]]) { to[0] += a.some((i, j) => i !== other[j]); a.forEach((i, j) => { to[j + 1] += i !== other[j]; }); }
    t.hit += a.some(i => x.sets.later.has(i)); t.hitNone += c.some(i => x.sets.later.has(i));
  });
  return { people: [...out] };
}

/* ---------------------------------------------------------------- every genre and group, and 14 days of fresh answers */

function tablePart(key, sets, limit) {
  const d = settings(key), E = engine(d), parts = [];
  for (const set of sets) {
    const w = hr.world(set), { input, groups } = w;
    const rand = random(41), order = input.people.map((_, p) => [rand(), p]).sort((a, b) => a[0] - b[0]).map(x => x[1]).slice(0, limit);
    const contexts = input.genres.flatMap(g => groups[g].map((_, k) => [g, k]));
    const people = order.map(p => {
      const person = input.people[p], read = hr.reading(person, {});
      arm(d);
      const row = contexts.map(([g, k]) => { const got = picksFor(E, w, read, g, k); return [...got.ids, got.next]; });
      const draw = random(hash(43, person.user));
      const order14 = Array.from({ length: DAYS }, () => contexts[Math.floor(draw() * contexts.length)]);
      const run = days(E, w, read, d, day => order14[day]);
      const nexts = new Map();
      for (const day of run) if (day.next >= 0) { if (!nexts.has(day.next)) nexts.set(day.next, new Set()); nexts.get(day.next).add(day.genre); }
      return { user: person.user, row, shown: run.map(x => x.ids), repeat: repeats(run), seq2days: [...nexts.values()].some(s => s.size >= 2) };
    });
    parts.push({ contexts: contexts.map(c => c.join('|')), people });
  }
  return { parts };
}

/* ---------------------------------------------------------------- measures */

const sum = (xs, f) => xs.reduce((s, x) => s + f(x), 0);
const mean = f => ts => { let s = 0, n = 0; for (const t of ts) { const x = f(t); if (x === x) { s += x; n++; } } return s / Math.max(1, n); };
/* Bootstrap over people of a weighted sum of settings: terms [[weight, map]]. [value, low, high] */
function boot(terms, of) {
  const ids = [...terms[0][1].keys()].filter(p => terms.every(([, m]) => m.has(p))), rand = random(29), draws = [];
  const rows = terms.map(([w, m]) => [w, ids.map(p => m.get(p))]);
  const value = at => sum(rows, ([w, xs]) => w * of(at ? at.map(i => xs[i]) : xs));
  const at = new Array(ids.length);
  for (let d = 0; d < DRAWS; d++) {
    for (let i = 0; i < at.length; i++) at[i] = Math.floor(rand() * ids.length);
    draws.push(value(at));
  }
  draws.sort((x, y) => x - y);
  return [value(null), draws[Math.floor(0.025 * DRAWS)], draws[Math.ceil(0.975 * DRAWS) - 1]];
}
const HIT = mean(t => t.hit / t.rounds);
const HITR = j => mean(t => t.roleHit[j] / t.rounds);
const DIS = ts => sum(ts, t => sum(t.disliked, x => x)) / Math.max(1e-9, sum(ts, t => sum(t.rated, x => x)));
const DISR = j => ts => sum(ts, t => t.disliked[j]) / Math.max(1e-9, sum(ts, t => t.rated[j]));
const AUC = j => mean(t => t.auc[j] / t.pairs[j]);
const PROOF = ts => (AUC(0)(ts) + AUC(1)(ts)) / 2;
const NEXTSHARE = mean(t => t.next / t.safes);
const REP = j => mean(t => t.rep[j][0] / t.rep[j][1]);

const roundsOf = (set, key) => new Map(load(`${set}-rounds-${key}`).people);

/* Per person from the table, and the films met by everyone. */
function breadth(set, key) {
  const { parts } = load(`${set}-table-${key}`), per = new Map(), single = [new Map(), new Map(), new Map(), new Map()], later = new Set();
  let n = [0, 0, 0, 0];
  const count = (j, i) => { single[j].set(i, (single[j].get(i) || 0) + 1); n[j]++; };
  for (const { contexts, people } of parts) {
    const N = people.length, counts = contexts.map((_, c) => ROLES.map((__, j) => { const m = new Map(); for (const p of people) m.set(p.row[c][j], (m.get(p.row[c][j]) || 0) + 1); return m; }));
    for (const p of people) {
      for (const row of p.row) row.slice(0, 3).forEach((i, j) => { if (i >= 0) { count(0, i); count(j + 1, i); } });
      p.shown.forEach(ids => ids.forEach(i => { if (i >= 0) later.add(i); }));
      const where = new Map();
      p.row.forEach((row, c) => { if (row[3] >= 0) { if (!where.has(row[3])) where.set(row[3], new Set()); where.get(row[3]).add(contexts[c].split('|')[0]); } });
      per.set(p.user, {
        own: new Set(p.row.flatMap(r => r.slice(0, 3)).filter(i => i >= 0)).size,
        days14: new Set(p.shown.flat().filter(i => i >= 0)).size,
        same: ROLES.map((_, j) => N < 2 ? NaN : sum(p.row.map((row, c) => [row, c]), ([row, c]) => row[j] < 0 ? 0 : (counts[c][j].get(row[j]) - 1) / (N - 1)) / p.row.length),
        seq2: [...where.values()].some(s => s.size >= 2), seq2days: p.seq2days,
        repeat: p.repeat.map(([a, b]) => a / Math.max(1, b))
      });
    }
  }
  const eff = j => Math.exp(-sum([...single[j].values()], x => x / n[j] * Math.log(x / n[j])));
  return { per, films: [0, 1, 2, 3].map(j => single[j].size), effective: [0, 1, 2, 3].map(eff), films14: later.size };
}
const OWN = mean(t => t.own), DAYS14 = mean(t => t.days14), SEQ2 = mean(t => +t.seq2), SEQ2D = mean(t => +t.seq2days);
const FRESH = j => mean(t => t.repeat[j]), SAME = j => mean(t => t.same[j]);

/* ---------------------------------------------------------------- choosing, on the tuning people */

function historyRows() {
  const base = roundsOf('tune', 'h0.35'), B = breadth('tune', 'h0.35');
  return HISTORIES.slice(1).map(h => {
    const a = roundsOf('tune', `h${h}`), b = breadth('tune', `h${h}`);
    const proof = boot([[1, a], [-1, base]], PROOF), hit = boot([[1, a], [-1, base]], HIT), dis = boot([[1, a], [-1, base]], DIS), own = boot([[1, b.per], [-1, B.per]], OWN);
    return { h, a, b, proof, hit, dis, own, ok: proof[0] >= -0.005 && hit[0] >= -0.005 && dis[0] <= 0.01 && own[0] >= -4 };
  });
}
function roleRows() {
  const base = roundsOf('tune', 'h0.35'), B = breadth('tune', 'h0.35');
  const baseThird = new Map(load('tune-rounds-h0.35-third').people);
  return ROLES.flatMap((_, j) => MARGINS.map(m => {
    const a = roundsOf('tune', `role${j}-${m}`), b = breadth('tune', `role${j}-${m}`);
    const hit = boot([[1, a], [-1, baseThird]], HIT), role = boot([[1, a], [-1, baseThird]], HITR(j)), dis = boot([[1, a], [-1, baseThird]], DISR(j));
    return { j, m, hit, role, dis, same: REP(j + 1)([...a.values()]), fresh: FRESH(j + 1)([...b.per.values()]), baseFresh: FRESH(j + 1)([...B.per.values()]), ok: hit[0] >= -0.002 && dis[0] <= 0.01 };
  }));
}
function chooseHistory() {
  const ok = historyRows().filter(r => r.ok).sort((a, b) => b.proof[0] - a.proof[0]);
  fs.writeFileSync(file('choice'), JSON.stringify({ history: ok[0]?.h ?? 0.35 }));
}
function chooseMargins() {
  const rows = roleRows();
  const margins = ROLES.map((_, j) => rows.filter(r => r.j === j && r.ok).sort((a, b) => a.same - b.same || a.m - b.m)[0]?.m ?? -1);
  fs.writeFileSync(file('choice'), JSON.stringify({ ...choice(), margins }));
}

/* ---------------------------------------------------------------- running */

async function pool(jobs) {
  let next = 0;
  const one = async () => {
    while (next < jobs.length) {
      const job = jobs[next++], start = Date.now();
      await new Promise((done, fail) => {
        const child = spawn(process.execPath, ['--max-old-space-size=2000', __filename, 'part', ...job], { stdio: ['ignore', 'inherit', 'inherit'] });
        child.on('close', code => code ? fail(new Error(`${job.join(' ')}: ${code}`)) : done());
      });
      console.error(`[${((Date.now() - start) / 1000).toFixed(0)}s] ${job.join(' ')}  (${next}/${jobs.length})`);
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, one));
}
/* part kind, name of the saved file, setting */
function part(kind, set, key) {
  const sets = set === 'new' ? NEW_SETS : ['tune'];
  if (kind === 'rounds') return [`${set}-rounds-${key}`, roundsPart(key, sets, key.startsWith('role') ? ROTATE_EVERY : 1)];
  if (kind === 'third') return [`${set}-rounds-${key}-third`, roundsPart(key, sets, ROTATE_EVERY)];
  if (kind === 'table') return [`${set}-table-${key}`, tablePart(key, sets, set === 'new' ? Infinity : TABLE_TUNE)];
  return [`tune-marks-${key}`, marksPart(key)];
}
const jobs = (keys, set) => keys.flatMap(k => [['rounds', set, k], ['table', set, k]]);

async function tune() {
  await pool(jobs(HISTORIES.map(h => `h${h}`), 'tune'));
  chooseHistory();
  await pool([['third', 'tune', 'h0.35'], ...jobs(ROLE_KEYS, 'tune'), ...[...new Set([0.35, 1, choice().history])].map(h => ['marks', 'tune', String(h)])]);
  chooseMargins();
  console.log(JSON.stringify(choice()));
}

/* ---------------------------------------------------------------- the report */

const pc = x => (100 * x).toFixed(1) + '%';
const ci = ([v, lo, hi], scale = 100, places = 1) => { const f = x => (x > 0 ? '+' : '') + (scale * x).toFixed(places); return `${f(v)} [${f(lo)},${f(hi)}]`; };
const plain = ([v, lo, hi], scale = 100, places = 1) => `${(scale * v).toFixed(places)} [${(scale * lo).toFixed(places)},${(scale * hi).toFixed(places)}]`;

function report() {
  const lines = [], say = (s = '') => lines.push(s), c = choice();
  const table = (cols, rows) => {
    const w = cols.map((_, j) => Math.max(...[cols, ...rows].map(r => String(r[j]).length)));
    for (const r of [cols, ...rows]) say('  ' + r.map((x, j) => j ? String(x).padStart(w[j]) : String(x).padEnd(w[j])).join('  '));
  };
  const diff = (a, b, of) => boot([[1, a], [-1, b]], of);
  say(`Printed by pipeline/experiments/settings_check.js. Films only. engine.js as committed at ${hr.COMMIT}.`);
  say('Hits and disliked: mean over 14 days of the same answers. proof: popularity-proof score (0.5 is guessing), the mean of');
  say('Your Vibe and Switch It Up, differences in thousandths. own: different films one person meets over every genre and group.');
  say('14 days: different films one person meets with fresh answers. repeat: share of picks on days 2-14 already shown.');
  say('2+ sitting / 2+ days: share of people with one next film as Your Vibe in two or more genres, over every genre and group');
  say('once, or over 14 days of fresh answers. [95% range over people]');

  /* Tuning: history */
  const H = historyRows(), base = roundsOf('tune', 'h0.35'), B = breadth('tune', 'h0.35');
  say(`\n${'='.repeat(100)}\n1. HISTORY VALUE, tuning people (${base.size.toLocaleString('en-US')})`);
  say(`history 0.35: hits ${plain(boot([[1, base]], HIT))}, own films ${plain(boot([[1, B.per]], OWN), 1)}, repeat fresh ${plain(boot([[1, B.per]], FRESH(0)))}.`);
  table(['minus 0.35', 'hits', 'disliked', 'proof', 'own films', 'repeat fresh', 'films, all', 'same pick, bridge', 'passes'], H.map(r => [
    `history ${r.h}`, ci(r.hit), ci(r.dis), ci(r.proof, 1000), ci(r.own, 1), ci(diff(r.b.per, B.per, FRESH(0))), r.b.films[0], ci(diff(r.b.per, B.per, SAME(1))), r.ok ? 'yes' : 'no']));
  say(`  films, all, at 0.35: ${B.films[0]}. Tuned value: ${c.history}.`);
  say('\n  Gain in hits by how many loved films the file holds (thirds of people):');
  const sizes = [...base.values()].map(t => t.history).sort((a, b) => a - b), cut = [sizes[Math.floor(sizes.length / 3)], sizes[Math.floor(2 * sizes.length / 3)]];
  const third = t => t.history < cut[0] ? 0 : t.history < cut[1] ? 1 : 2, only = (m, k) => new Map([...m].filter(([, t]) => third(t) === k));
  const groups = [`few (under ${cut[0]})`, `medium (${cut[0]} to ${cut[1] - 1})`, `many (${cut[1]} or more)`];
  table(['minus 0.35', ...groups], H.map(r => [`history ${r.h}`, ...[0, 1, 2].map(k => ci(diff(only(r.a, k), only(base, k), HIT)))]));
  table(['at 0.35', ...groups], [['hits', ...[0, 1, 2].map(k => plain(boot([[1, only(base, k)]], HIT)))], ['people', ...[0, 1, 2].map(k => only(base, k).size)]]);

  /* Tuning: marks */
  say(`\n2. BOTH KINDS OF MARK, tuning people with 10 or more loved films: 5 marked in the app, the rest in the file. Every ${ROTATE_EVERY}rd round.`);
  say('  A, B: two different draws of the 5. none: the history of draw A with its marks left out. changed: share of rounds.');
  table(['history', 'people', 'a mark in the genre', 'A vs B: any pick', 'Vibe', 'Switch', 'Hear', 'A vs none: any', 'Vibe', 'Switch', 'Hear', 'hits, marks', 'hits, marks minus none'],
    [...new Set([0.35, 1, c.history])].map(h => {
      const m = new Map(load(`tune-marks-${h}`).people), share = f => mean(t => f(t) / t.rounds);
      return [h, m.size, pc(share(t => t.marked)([...m.values()])), ...[0, 1, 2, 3].map(j => pc(share(t => t.ab[j])([...m.values()]))), ...[0, 1, 2, 3].map(j => pc(share(t => t.none[j])([...m.values()]))),
        plain(boot([[1, m]], share(t => t.hit))), ci(boot([[1, m]], ts => share(t => t.hit)(ts) - share(t => t.hitNone)(ts)))];
    }));

  /* Tuning: roles */
  const R = roleRows();
  say(`\n3. ROTATION BY ROLE, tuning people, history 0.35, every ${ROTATE_EVERY}rd round. One role steps aside at a time.`);
  table(['role, margin', 'hits, any', 'hits, that role', 'disliked, that role', 'repeat, same', 'repeat, fresh', 'fresh without', 'passes'], R.map(r => [
    `${NAMES[r.j]} ${r.m}`, ci(r.hit), ci(r.role), ci(r.dis), pc(r.same), pc(r.fresh), pc(r.baseFresh), r.ok ? 'yes' : 'no']));
  say(`  Chosen: ${c.margins.map((m, j) => `${NAMES[j]} ${m < 0 ? 'off' : m}`).join(', ')}.`);

  /* New people */
  const keys = NEW_KEYS(), got = new Map(keys.map(k => [k, roundsOf('new', k)])), Br = new Map(keys.map(k => [k, breadth('new', k)])), app = got.get('f000');
  say(`\n${'='.repeat(100)}\n4. NEW PEOPLE (${app.size.toLocaleString('en-US')} with rounds, ${sum([...app.values()], t => t.rounds).toLocaleString('en-US')} rounds). Looked at once.`);
  const M = [
    ['hits', got, HIT, 100], ['hits, Your Vibe', got, HITR(0), 100], ['hits, Switch It Up', got, HITR(1), 100], ['hits, Hear Me Out', got, HITR(2), 100],
    ['disliked', got, DIS, 100], ['proof, thousandths', got, PROOF, 1000], ['proof, Hear Me Out', got, AUC(2), 1000],
    ['own films', Br, OWN, 1], ['films in 14 days', Br, DAYS14, 1], ['repeat, same answers', got, REP(0), 100], ['repeat, fresh answers', Br, FRESH(0), 100],
    ['next film share of Vibe', got, NEXTSHARE, 100], ['2+ genres, sitting', Br, SEQ2, 100], ['2+ genres, 14 days', Br, SEQ2D, 100],
    ['same pick, Vibe', Br, SAME(0), 100], ['same pick, Switch', Br, SAME(1), 100], ['same pick, Hear', Br, SAME(2), 100]];
  const cell = (M_, k) => M_[1] === got ? got.get(k) : Br.get(k).per;
  const level = (m, k) => { const v = m[2]([...cell(m, k).values()]); return m[3] === 1000 ? v.toFixed(3) : m[3] === 1 ? v.toFixed(1) : pc(v); };

  say('\n  4a. The eight combinations: H = history ' + c.history + ', S = step aside 0.01, G = sequel bonus in first-listed genre only.');
  const short = k => k === 'f000' ? 'app' : ['H', 'S', 'G'].filter((_, j) => +k[j + 1]).join('+');
  table(['measure', ...FACTORIAL.map(short)], M.map(m => [m[0], ...FACTORIAL.map(k => level(m, k))]));
  table(['count', ...FACTORIAL.map(short)], [['films, all', ...FACTORIAL.map(k => Br.get(k).films[0])], ['effective films', ...FACTORIAL.map(k => Br.get(k).effective[0].toFixed(0))],
    ...NAMES.map((n, j) => [`films, ${n}`, ...FACTORIAL.map(k => Br.get(k).films[j + 1])]), ['films in 14 days, all', ...FACTORIAL.map(k => Br.get(k).films14)]]);

  say('\n  4b. Each one\'s own effect (averaged over the other two) and the interactions.');
  const EFFECTS = [['H', [0]], ['S', [1]], ['G', [2]], ['HxS', [0, 1]], ['HxG', [0, 2]], ['SxG', [1, 2]], ['HxSxG', [0, 1, 2]]];
  const weights = on => FACTORIAL.map(k => [on.reduce((w, j) => w * (+k[j + 1] ? 1 : -1), 1) * [0.25, 0.5, 1][on.length - 1], k]);
  const effect = (m, on) => boot(weights(on).map(([w, k]) => [w, cell(m, k)]), m[2]);
  table(['measure', ...EFFECTS.map(e => e[0])], M.map(m => [m[0], ...EFFECTS.map(([, on]) => ci(effect(m, on), m[3] === 1000 ? 1000 : m[3]))]));

  say('\n  4c. Other arms, minus the app');
  const others = ['f111', 'perrole', 'histperrole', 'once', 'histonce'];
  const names = others.map(k => label(settings(k)));
  others.forEach((k, j) => say(`  ${String.fromCharCode(65 + j)}: ${names[j]}`));
  table(['measure', ...others.map((_, j) => String.fromCharCode(65 + j))], M.map(m => [m[0], ...others.map(k => ci(diff(cell(m, k), cell(m, 'f000'), m[2]), m[3] === 1000 ? 1000 : m[3]))]));
  table(['count', 'app', ...others.map((_, j) => String.fromCharCode(65 + j))], [['films, all', Br.get('f000').films[0], ...others.map(k => Br.get(k).films[0])],
    ['films in 14 days, all', Br.get('f000').films14, ...others.map(k => Br.get(k).films14)]]);
  table(['measure', 'app', ...others.map((_, j) => String.fromCharCode(65 + j))], M.map(m => [m[0], level(m, 'f000'), ...others.map(k => level(m, k))]));

  say('\n  4d. Per-role margins minus 0.01 everywhere (history 0.35, then tuned)');
  table(['measure', 'history 0.35', `history ${c.history}`], M.map(m => [m[0], ci(diff(cell(m, 'perrole'), cell(m, 'f010'), m[2]), m[3]), ci(diff(cell(m, 'histperrole'), cell(m, 'f110'), m[2]), m[3])]));

  /* The declared verdicts */
  const by = name => M.find(m => m[0] === name), h = by('hits');
  const yes = x => x ? 'CONFIRMED' : 'not confirmed';
  say('\n5. VERDICTS by the rules at the top of the script');
  const H1 = effect(h, [0]), Hd = effect(by('disliked'), [0]), Ho = effect(by('own films'), [0]);
  say(`  history ${c.history}: hits ${ci(H1)}, disliked ${ci(Hd)}, own films ${ci(Ho, 1)}: ${yes(c.history !== 0.35 && H1[1] > 0 && Hd[0] <= 0.01 && Ho[0] >= -4)}`);
  const S1 = effect(h, [1]), Sr = effect(by('repeat, fresh answers'), [1]);
  say(`  step aside: repeats, fresh ${ci(Sr)}, hits ${ci(S1)}: ${yes(Sr[0] <= -0.05 && S1[0] >= -0.005)}`);
  const sequel = (k, measure) => {
    const a = (m, x) => diff(cell(m, x), cell(m, 'f000'), m[2]);
    const two = by(measure), half = two[2]([...cell(two, k).values()]) <= two[2]([...cell(two, 'f000').values()]) / 2;
    const hit = a(h, k), dis = a(by('disliked'), k), proof = a(by('proof, thousandths'), k);
    return `${level(two, 'f000')} to ${level(two, k)}, hits ${ci(hit)}, disliked ${ci(dis)}, proof ${ci(proof, 1000)}: ${yes(half && hit[0] >= -0.005 && dis[0] <= 0.01 && proof[0] >= -0.005)}`;
  };
  say(`  sequel in first-listed genre: ${sequel('f001', '2+ genres, sitting')}`);
  say(`  sequel bonus once a week: ${sequel('once', '2+ genres, 14 days')}`);
  for (const [a, b, name] of [['perrole', 'f010', 'per-role margins, history 0.35'], ['histperrole', 'f110', `per-role margins, history ${c.history}`]]) {
    const rep = diff(Br.get(a).per, Br.get(b).per, FRESH(0)), hit = diff(got.get(a), got.get(b), HIT);
    say(`  ${name} against 0.01 everywhere: repeats, fresh ${ci(rep)}, hits ${ci(hit)}: ${yes(rep[0] < 0 && hit[0] >= -0.002)}`);
  }

  if (fs.existsSync(file('tune-rounds-telling'))) {
    say(`\n${'='.repeat(100)}\n6. WHICH GENRE GETS THE SEQUEL BONUS, tuning people only. Added after the new people were looked at: exploratory.`);
    const a0 = roundsOf('tune', 'h0.35'), B0 = breadth('tune', 'h0.35');
    table(['minus the app', 'hits', 'disliked', 'proof', 'own films', 'next film share of Vibe', '2+ genres, sitting'], [['f001', 'first-listed genre'], ['telling', 'most telling genre']].map(([k, n]) => {
      const a = roundsOf('tune', k), b = breadth('tune', k);
      return [n, ci(diff(a, a0, HIT)), ci(diff(a, a0, DIS)), ci(diff(a, a0, PROOF), 1000), ci(diff(b.per, B0.per, OWN), 1),
        `${pc(NEXTSHARE([...a0.values()]))} to ${pc(NEXTSHARE([...a.values()]))}`, `${pc(SEQ2([...B0.per.values()]))} to ${pc(SEQ2([...b.per.values()]))}`];
    }));
  }
  if (fs.existsSync(path.join(DIR, 'tv.txt'))) say(`\n${'='.repeat(100)}\n7. TV, the proposed code, and genre order (the tv command)\n` + fs.readFileSync(path.join(DIR, 'tv.txt'), 'utf8'));
  fs.writeFileSync(OUT, lines.join('\n') + '\n');
  console.log(lines.join('\n'));
}

/* ---------------------------------------------------------------- TV, the proposed code, and genre order */

/* The change as it was proposed, on engine.js as committed at COMMIT. What was built is checked by built_check.js. */
const committed = () => execFileSync('git', ['show', `${hr.COMMIT}:web/engine.js`], { cwd: ROOT, encoding: 'utf8' }).replace(/\r\n/g, '\n');
function proposed(history) {
  const source = committed();
  const head = source.split('\n').find(l => l.trim().startsWith('const best = (pool, score, role, tells) =>'));
  return patched(source, [
    ['function taste({ group, loved = [], disliked = [], history = [] }, dims) {', 'function taste({ group, loved = [], disliked = [], history = [] }, dims, pull = 0.35) {'],
    [hr.HISTORY, hr.HISTORY.replace('0.35', 'pull')],
    ['const dims = films[0].u.length, ps = people.map(p => taste(p, dims));', `const dims = films[0].u.length, ps = people.map(p => taste(p, dims, ${history}));`],
    ['niche, without }) {\n    const dims = films[0]', 'niche, without, recent = new Set() }) {\n    const dims = films[0]'],
    [head, `    const best = (pool, score, role, tells) => {
      let b = null, s = -Infinity, other = null, o = -Infinity;
      for (const f of pool) if (!taken.has(f.i)) {
        const x = score(f);
        if (tells && (x <= Math.min(s, o) || !tells(f))) continue;
        if (x > s) { s = x; b = f; }
        if (x > o && !recent.has(f.i)) { o = x; other = f; }
      }
      if (b && recent.has(b.i) && other && o >= s - 0.01) b = other;
      if (b && (!only || only === role)) { taken.add(b.i); if (b.s) for (const f of seriesOf(b, films)) taken.add(f.i); }
      return b;
    };`],
    ['(!shelf && followsLoved(f) ? WEIGHT.next : 0)', hr.GENRE_ONLY[1]]]);
}
const run = (text, req) => { const module = { exports: {} }; new Function('module', 'require', text)(module, req); return module.exports; };

function tv() {
  const kept = [], print = console.log;
  console.log = x => { kept.push(x); print(x); };
  const c = choice(), before = committed(), after = proposed(c.history);
  require(path.join(ROOT, 'web/sample-catalog.js'));
  require(path.join(ROOT, 'web/sample-tv.js'));
  const tvText = fs.readFileSync(path.join(ROOT, 'web/tv-engine.js'), 'utf8');
  const engines = [before, after].map(t => { const E = run(t, require); const TV = run(tvText, () => E); return { E, TV, shows: E.prepare(globalThis.SAMPLE_TV.map(s => ({ ...s }))) }; });
  const genres = [undefined, ...[...new Set(globalThis.SAMPLE_TV.flatMap(s => s.g))].sort()], rand = random(5), some = n => Array.from({ length: n }, () => Math.floor(rand() * globalThis.SAMPLE_TV.length));
  let calls = 0, differ = 0, shown = 0;
  const groups = engines[0].E.groups;
  for (const genre of genres) {
    const kinds = genre ? groups(engines[0].shows, genre, { seed: 0 }) : [null];
    for (const [k] of kinds.entries()) for (const budget of Object.keys(engines[0].TV.BUDGET)) for (const ending of [false, true]) for (let who = 0; who < 6; who++) {
      /* One to three people, with and without loved, dropped and imported history. */
      const people = Array.from({ length: 1 + who % 3 }, () => ({ loved: who ? some(2) : [], dropped: who > 1 ? some(1) : [], history: who > 2 ? some(20) : [] }));
      const seen = new Set(who > 3 ? some(10) : []);
      const [a, b] = engines.map(({ E, TV, shows }) => {
        const at = ids => ids.map(i => shows[i]), g = genre ? E.groups(shows, genre, { seed: 0 })[k] : null;
        return JSON.stringify(TV.picks(shows, { genre, budget, ending, seen, anchors: g ? g.films : [], people: people.map(p => ({ group: g?.center, loved: at(p.loved), dropped: at(p.dropped), history: at(p.history) })) }).map(x => [x.role, x.film.i, x.why, x.facts]));
      });
      calls++; differ += a !== b; shown += JSON.parse(a).length;
    }
  }
  console.log(`TV: web/tv-engine.js run with web/engine.js as it was and with the proposed change (history ${c.history}): ${calls} calls over ${genres.length - 1} genres and no genre, every group, every time limit, both endings, 1-3 people; ${shown} picks; ${differ} calls differ.`);

  /* The proposed engine text against the tested patch, on films. */
  const w = hr.world('tune'), tested = engine(def({ h: c.history, margins: all(0.01), sequel: 'first' })), written = run(after, require);
  let n = 0, unequal = 0, changed = 0;
  const now = run(before, require);
  w.rounds.forEach(([p, genre], r) => {
    if (r % 30) return;
    const read = hr.reading(w.input.people[p], {}), kind = hr.tapped(w, p, genre);
    const group = w.groups[genre][kind], shownIds = w.groups[genre].flatMap(g => g.films.map(f => f.i));
    const o = ask(w.films, read, genre, group, shownIds, true);
    let recent = new Set();
    for (let day = 0; day < 3; day++) {
      arm(def({ margins: all(0.01) }));
      globalThis.__recent = recent;
      const x = tested.picks(w.films, o).map(y => y.film.i), y = written.picks(w.films, { ...o, recent }).map(z => z.film.i), z = now.picks(w.films, o).map(v => v.film.i);
      n++; unequal += x.join() !== y.join(); changed += y.join() !== z.join();
      recent = new Set([...recent, ...x]);
    }
  });
  console.log(`Films: the proposed code against the tested patch, ${n} calls with a growing 'recent' set: ${unequal} differ. Against the app as it is, ${changed} differ.`);

  /* Where the genre order comes from. */
  const films = longList(), order = 'Horror Thriller Drama Comedy Sci-fi Action Crime Romance Animation Fantasy'.split(' ');
  const inOrder = f => f.g.every((g, i) => !i || order.indexOf(f.g[i - 1]) < order.indexOf(g));
  const sample = new Set(globalThis.SAMPLE_CATALOG.map(f => f.t + f.y)), longOnes = films.filter(f => !f.teach && !sample.has(f.t + f.y));
  console.log(`\nGenre order. Long list, films that can be suggested, without the sample's: ${longOnes.length}; genres in the fixed list order: ${longOnes.filter(inOrder).length}.`);
  const sequels = films.filter(f => !f.teach && f.n > 1);
  const firsts = order.map(g => `${g} ${sequels.filter(f => f.g[0] === g).length}`).join(', ');
  console.log(`Later films of a series that can be suggested: ${sequels.length}; with more than one genre ${sequels.filter(f => f.g.length > 1).length}. First-listed genre: ${firsts}.`);
  console.log('The 20 best known (title, year: genres as listed; * = hand-written sample order):');
  for (const f of sequels.sort((a, b) => b.k - a.k || a.t.localeCompare(b.t)).slice(0, 20)) console.log(`  ${sample.has(f.t + f.y) ? '*' : ' '} ${f.t}, ${f.y}: ${f.g.join(', ')}`);

  /* What a margin means for Hear Me Out. */
  const qs = films.filter(f => !f.teach).map(f => f.r ?? f.q), steps = [...new Set(qs.map(q => Math.round(q * 1e4) / 1e4))].length;
  console.log(`\nQuality of suggestible films: ${steps} different values; measured films are whole percents.`);
  for (const g of order) {
    const q = films.filter(f => !f.teach && f.g.includes(g)).map(f => f.r ?? f.q).sort((a, b) => b - a), top = q[Math.floor(q.length / 10)];
    console.log(`  ${g.padEnd(9)} films within 0.01 / 0.04 below the top-tenth mark (${top.toFixed(3)}): ${q.filter(x => x <= top && x >= top - 0.01).length} / ${q.filter(x => x <= top && x >= top - 0.04).length} of ${q.length}`);
  }
  console.log = print;
  fs.writeFileSync(path.join(DIR, 'tv.txt'), kept.join('\n') + '\n');
}

function extra() {
  const out = ['Printed by pipeline/experiments/settings_check.js gentle. Minus the app, [95% range over people], unless marked "plain".', 'The new people had been looked at once before, so these are a second look.', ''];
  for (const [set, base, keys] of [['tune', 'h0.35', ['h1', 'gentleH', 'full', 'fullgentle']], ['new', 'f000', ['f100', 'gentleH', 'f111', 'full', 'fullgentle']]]) {
    const z = roundsOf(set, base), Z = breadth(set, base);
    out.push(set === 'tune' ? 'TUNING PEOPLE' : 'NEW PEOPLE', ['setting', 'hits', 'Your Vibe', 'Switch It Up', 'Hear Me Out', 'disliked', 'own films', 'films in 14 days', 'repeat, fresh: plain', '2+ genres: plain', 'films, all: plain'].join(' | '));
    for (const k of [base, ...keys]) {
      const a = roundsOf(set, k), b = breadth(set, k), d = (of, one = 100) => k === base ? plain(boot([[1, a]], of), one) : ci(boot([[1, a], [-1, z]], of), one), t = of => k === base ? plain(boot([[1, b.per]], of), 1) : ci(boot([[1, b.per], [-1, Z.per]], of), 1), per = [...b.per.values()];
      out.push([label(settings(k)), d(HIT), d(HITR(0)), d(HITR(1)), d(HITR(2)), d(DIS), t(OWN), t(DAYS14), pc(FRESH(0)(per)), pc(SEQ2(per)), b.films[0]].join(' | '));
    }
    const pair = (x, y) => [HIT, HITR(2)].map(of => ci(boot([[1, roundsOf(set, x)], [-1, roundsOf(set, y)]], of))).join(' | ');
    out.push('Hear Me Out at 0.35 against 1.0 (hits | Hear Me Out hits): history only ' + pair('gentleH', set === 'tune' ? 'h1' : 'f100') + ' ; all three ' + pair('fullgentle', 'full'), '');
  }
  fs.writeFileSync(path.join(ROOT, 'docs/research/settings-check-extra.txt'), out.join('\n')); console.log(out.join('\n'));
}

/* How much of one visit's three picks the person had already met, in 14 days of changing answers: days 2 to 14, people
   with rounds in the main tables, each counted once. fresh: no pick shown before. repeated: all of them shown before. */
function trios(set, key) {
  const counted = roundsOf(set, set === 'tune' ? 'h0.35' : 'f000'), people = new Map(load(`${set}-table-${key}`).parts.flatMap(x => x.people).filter(p => counted.has(p.user)).map(p => [p.user, p])), fresh = new Map(), repeated = new Map();
  for (const [user, p] of people) {
    const ever = new Set(), n = [0, 0, 0];
    p.shown.forEach((ids, d) => {
      const some = ids.filter(i => i >= 0), had = some.filter(i => ever.has(i)).length;
      if (d && some.length) { n[0]++; n[1] += !had; n[2] += had === some.length; }
      some.forEach(i => ever.add(i));
    });
    fresh.set(user, n[1] / n[0]); repeated.set(user, n[2] / n[0]);
  }
  return { fresh, repeated };
}
function trioReport() {
  const out = ['Printed by pipeline/experiments/settings_check.js trios. Three picks a day for 14 days, answers changing, nothing marked. Days 2 to 14.', 'Share of visits, the mean over people. [95% range over people] for the change.', ''];
  for (const [set, base] of [['tune', 'h0.35'], ['new', 'f000']]) {
    const A = trios(set, base), B = trios(set, 'fullgentle');
    out.push(`${set === 'tune' ? 'TUNING PEOPLE' : 'NEW PEOPLE'} (${A.fresh.size})`);
    for (const [name, text] of [['fresh', 'no film shown before'], ['repeated', 'all three shown before']]) out.push(`  ${text}: ${pc(mean(x => x)([...A[name].values()]))} before, ${pc(mean(x => x)([...B[name].values()]))} now, change ${ci(boot([[1, B[name]], [-1, A[name]]], mean(x => x)))}`);
  }
  fs.writeFileSync(path.join(ROOT, 'docs/research/trios-results.txt'), out.join('\n') + '\n'); console.log(out.join('\n'));
}

module.exports = { engine, settings, arm, committed, run };

if (require.main === module) {
  const [what, ...rest] = process.argv.slice(2);
  fs.mkdirSync(DIR, { recursive: true });
  if (what === 'part') { const [name, data] = part(...rest); fs.writeFileSync(file(name), JSON.stringify(data)); }
  else if (what === 'tune') tune().catch(err => { console.error(err); process.exitCode = 1; });
  else if (what === 'new') pool(jobs(NEW_KEYS(), 'new')).then(report).catch(err => { console.error(err); process.exitCode = 1; });
  else if (what === 'report') report();
  else if (what === 'genre') pool(jobs(['f001', 'telling'], 'tune')).then(report).catch(err => { console.error(err); process.exitCode = 1; });
  else if (what === 'gentle') pool([...jobs(['gentleH', 'full', 'fullgentle'], 'tune'), ...jobs(['gentleH', 'full', 'fullgentle'], 'new')]).then(extra).catch(err => { console.error(err); process.exitCode = 1; });
  else if (what === 'tv') tv();
  else if (what === 'trios') trioReport();
  else console.log('tune, new, report, genre, gentle, tv or trios');
}
