/* Two small ways the app could use language, on MovieLens people. docs/research/language-preference.md

     python -X utf8 pipeline/experiments/language.py     first: writes raw/films/language/people.json
     node pipeline/experiments/language.js               writes raw/films/language/simulation.txt. One process.
     python -X utf8 pipeline/experiments/language.py     again, to add it to the results file

   engine.js as committed at 8289bcb, before the ranking settings of 31 December were built, patched in memory. web/ is never changed.

   DECLARED BEFORE THE FIRST RUN
   The lean, as the app could work it out from an imported file: (non-English films in it - BASE x films) / (films + 20),
   BASE being the share in the tuning people's files, one number. A film in another language gets b x lean added to its
   score in all three picks.
     up:   only a lean above 0 counts. Only someone whose history shows it is affected.
     both: a lean below 0 counts too, so the app also offers them less.
   b is one of 0.3, 0.6, 1.2, for each version. On the tuning half: of the b that lose at most 0.5 point of hits and add
   at most 1 point of disliked picks, the most hits. None: the smallest b, marked failed. Held-out half looked at once.
   Rounds and group tapped are app_picks.js's, with history only. */
'use strict';
const fs = require('node:fs'), path = require('node:path');
const { patched, ask, longList } = require('./app_picks.js');
const ROOT = path.resolve(__dirname, '../..'), DIR = path.join(ROOT, 'raw/films/language');
const SEED = 7, ROUNDS = { 0: 6000, 1: 8000 }, VARIETY = 400, BS = [0.3, 0.6, 1.2];

const input = JSON.parse(fs.readFileSync(path.join(DIR, 'people.json'), 'utf8'));
const PATCH = [
  ['niche, without }) {', 'niche, without, tilt = 0 }) {'],
  ['WEIGHT.safe.fame * f.k + (', 'WEIGHT.safe.fame * f.k + tilt * f.ne + ('],
  ["WEIGHT.bridge.fame * f.k, 'bridge'", "WEIGHT.bridge.fame * f.k + tilt * f.ne, 'bridge'"],
  ['const worth = f => rank(f) + 0.001 * match(f);', 'const worth = f => rank(f) + tilt * f.ne + 0.001 * match(f);']
];
const E = (() => {
  const module = { exports: {} };
  new Function('module', patched(require('node:child_process').execFileSync('git', ['show', '8289bcb:web/engine.js'], { cwd: ROOT, encoding: 'utf8' }).replace(/\r\n/g, '\n'), PATCH))(module);
  return module.exports;
})();

const out = new Set(input.out);
const films = E.prepare(longList().map(f => ({ ...f, k: input.fame[f.i] ?? f.k, teach: !!f.teach || out.has(f.i), ne: input.ne[f.i] })));
const groups = Object.fromEntries(input.genres.map(g => [g, E.groups(films, g, { seed: 0 })]));
const dims = films[0].u.length;

function random(seed) {
  return () => {
    seed = seed + 0x6D2B79F5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

const people = input.people.map(p => {
  const n = p.seen.length, ne = p.seen.reduce((s, i) => s + input.ne[i], 0);
  const mean = new Float32Array(dims);
  return { ...p, n, neSeen: ne, mean };
});
const tuning = people.filter(p => p.half === 0);
const BASE = tuning.reduce((s, p) => s + p.neSeen, 0) / tuning.reduce((s, p) => s + p.n, 0);
for (const p of people) p.tilt = (p.neSeen - BASE * p.n) / (p.n + 20);

function tapped(person, genre) {
  const kinds = groups[genre], loved = person.loved.map(i => films[i]), here = loved.filter(f => f.g.includes(genre));
  const from = here.length ? here : loved;
  if (!from.length) return kinds[Math.floor(random(SEED + 1000003 * person.user + 31 * genre.length + genre.charCodeAt(0))() * kinds.length)];
  const mean = new Float32Array(dims);
  for (const f of from) for (let i = 0; i < dims; i++) mean[i] += f.u[i] / from.length;
  let best = kinds[0];
  for (const g of kinds) if (E.dot(g.center, mean) > E.dot(best.center, mean)) best = g;
  return best;
}

function roundsOf(half) {
  const nine = Object.fromEntries(input.genres.map(g => [g, new Set(groups[g].flatMap(x => x.films.map(f => f.i)))]));
  const all = [];
  for (const person of people) if (person.half === half) for (const genre of input.genres)
    if (groups[genre].length && person.later.some(i => films[i].g.includes(genre) && !films[i].teach && !nine[genre].has(i)))
      all.push({ person, genre });
  const rand = random(SEED);
  return all.map((r, i) => [rand(), i]).sort((a, b) => a[0] - b[0]).slice(0, ROUNDS[half]).map(x => x[1]).sort((a, b) => a - b).map(i => all[i]);
}

function picks(person, genre, group, shown, tilt) {
  const o = ask(films, person, genre, group, shown, true);
  return E.picks(films, { ...o, tilt }).map(x => x.film.i);
}

const tiltOf = (person, v) => v.b * (v.shape === 'up' ? Math.max(0, person.tilt) : person.tilt);

/* Per person: rounds, rounds with a hit, picks rated later, of those disliked, picks, non-English picks. */
function run(rounds, v) {
  const by = new Map();
  for (const { person, genre } of rounds) {
    const shown = groups[genre].flatMap(g => g.films.map(f => f.i));
    const got = picks(person, genre, tapped(person, genre), shown, tiltOf(person, v));
    let s = by.get(person);
    if (!s) by.set(person, s = { n: 0, hit: 0, rated: 0, dis: 0, picks: 0, ne: 0 });
    s.n++;
    s.hit += got.some(i => person.later.includes(i)) ? 1 : 0;
    for (const i of got) {
      s.rated += person.later_rated.includes(i) ? 1 : 0;
      s.dis += person.later_disliked.includes(i) ? 1 : 0;
      s.picks++;
      s.ne += films[i].ne;
    }
  }
  return by;
}

const sum = (list, k) => list.reduce((s, x) => s + x[k], 0);
function totals(by, who) {
  const some = who.map(p => by.get(p));
  return {
    hit: some.reduce((s, x) => s + x.hit / x.n, 0) / some.length,
    dis: sum(some, 'dis') / Math.max(1, sum(some, 'rated')),
    ne: sum(some, 'ne') / sum(some, 'picks')
  };
}

/* version minus app, in points, 95% range over people. */
function gap(app, got, who, key) {
  const a = who.map(p => app.get(p)), b = who.map(p => got.get(p)), rand = random(SEED);
  const value = (rows, idx) => {
    if (key === 'hit') return idx.reduce((s, i) => s + rows[i].hit / rows[i].n, 0) / idx.length;
    let top = 0, low = 0;
    for (const i of idx) { top += rows[i].dis; low += rows[i].rated; }
    return top / Math.max(1, low);
  };
  const all = [...who.keys()], draws = [];
  for (let d = 0; d < 1000; d++) {
    const idx = all.map(() => Math.floor(rand() * all.length));
    draws.push(value(b, idx) - value(a, idx));
  }
  draws.sort((x, y) => x - y);
  const f = x => (x >= 0 ? '+' : '') + (100 * x).toFixed(1);
  return `${f(value(b, all) - value(a, all))} [${f(draws[25])}, ${f(draws[974])}]`;
}

const lines = [], say = t => { console.log(t); lines.push(t); };
const pc = x => (100 * x).toFixed(1) + '%';
const APP = { shape: 'up', b: 0 };
const quantile = (a, q) => [...a].sort((x, y) => x - y)[Math.floor(q * (a.length - 1))];

say('E. TWO SIMPLE VERSIONS, app engine patched in memory (pipeline/experiments/language.js).');
say('lean = (non-English films in a file - BASE x films) / (films + 20). A non-English film gets b x lean added to its score.');
say('up: only a lean above 0 counts. both: a lean below 0 counts too. b is 0.3, 0.6 or 1.2, chosen on the tuning half: of those');
say('losing at most 0.5 point of hits and adding at most 1 point of disliked picks, the most hits. Held-out half looked at once.');
say(`BASE share of non-English films in the tuning people's files: ${pc(BASE)}. Held-out people with a lean above 0: ` +
  `${pc(people.filter(p => p.half === 1 && p.tilt > 0).length / people.filter(p => p.half === 1).length)}.`);

const tuneRounds = roundsOf(0), appTune = run(tuneRounds, APP), tuneWho = [...appTune.keys()], a = totals(appTune, tuneWho);
say(`\nTuning half: ${tuneWho.length} people, ${tuneRounds.length} rounds. App: hits ${pc(a.hit)}, disliked ${pc(a.dis)}, non-English picks ${pc(a.ne)}.`);
const chosen = [];
for (const shape of ['up', 'both']) {
  const tried = BS.map(b => {
    const t = totals(run(tuneRounds, { shape, b }), tuneWho);
    say(`  ${shape.padEnd(5)} b=${b}: hits ${pc(t.hit)}, disliked ${pc(t.dis)}, non-English picks ${pc(t.ne)}`);
    return { shape, b, t };
  });
  const fine = tried.filter(x => x.t.hit >= a.hit - 0.005 && x.t.dis <= a.dis + 0.01).sort((x, y) => y.t.hit - x.t.hit || x.b - y.b);
  chosen.push(fine[0] || { ...tried[0], failed: true });
  say(`  ${shape}: chosen b=${chosen.at(-1).b}${chosen.at(-1).failed ? ' (FAILED the limits)' : ''}`);
}

const rounds = roundsOf(1), app = run(rounds, APP), who = [...app.keys()];
const results = chosen.map(v => ({ v, by: run(rounds, v) }));
const leans = who.map(p => p.tilt), third = quantile(leans, 2 / 3);
const sets = [['everyone', who], ['lean 0 or below', who.filter(p => p.tilt <= 0)], ['top third by lean', who.filter(p => p.tilt >= third)]];
say(`\nHeld-out half: ${who.length} people, ${rounds.length} rounds. Differences from the app are in points [95% range].`);
for (const [label, some] of sets) {
  const t = totals(app, some);
  say(`  ${label} (${some.length} people). App: hits ${pc(t.hit)}, disliked ${pc(t.dis)}, non-English picks ${pc(t.ne)}`);
  for (const { v, by } of results) {
    const x = totals(by, some);
    say(`    ${v.shape.padEnd(5)} b=${v.b}: hits ${gap(app, by, some, 'hit')}, disliked ${gap(app, by, some, 'dis')}, non-English picks ${pc(x.ne)}`);
  }
}

/* Variety: every genre and all its groups. Half the sample has a lean above 0, half not, so both have numbers. */
const rand = random(SEED + 1);
const shuffled = who.map(p => [rand(), p]).sort((x, y) => x[0] - y[0]).map(x => x[1]);
say(`\nVariety: different films a person meets over every genre and group (${VARIETY / 2} people a row), and the share that are non-English.`);
for (const [label, some] of [['lean 0 or below', shuffled.filter(p => p.tilt <= 0)], ['lean above 0', shuffled.filter(p => p.tilt > 0)]]) {
  const sample = some.slice(0, VARIETY / 2);
  for (const v of [APP, ...chosen]) {
    let films_ = 0, ne = 0, all = 0;
    const everyone = new Set();
    for (const person of sample) {
      const met = new Set();
      for (const genre of input.genres) {
        const shown = groups[genre].flatMap(g => g.films.map(f => f.i));
        for (const group of groups[genre]) for (const i of picks(person, genre, group, shown, tiltOf(person, v))) {
          met.add(i);
          everyone.add(i);
        }
      }
      films_ += met.size;
      for (const i of met) { ne += films[i].ne; all++; }
    }
    say(`  ${label.padEnd(18)}${v.b ? `${v.shape} b=${v.b}` : 'app'}`.padEnd(34) +
      `films ${(films_ / sample.length).toFixed(1)}, non-English ${pc(ne / all)}, over these people ${everyone.size}`);
  }
}
fs.writeFileSync(path.join(DIR, 'simulation.txt'), lines.join('\n') + '\n');
