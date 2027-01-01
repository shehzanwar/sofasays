/* Can one person's imported file take over a group's picks? node pipeline/experiments/group_influence.js

   Two people tap different groups of films in the same genre. Person A has a whole imported history (real people from
   MovieLens, raw/films/rounds.json). Person B has told us nothing. The same round is played with and without A's file.
   Each pick is placed among all the films that could take its role, by how well it matches each person's own taste with
   no history: 100% is the best match, 50% the middle. B's number is what the file costs B. A's own gain is measured
   against A's taste with the file. Both orders are played, so being person 1 doesn't matter.
   share: pairs where the first pick is the next film of a series only A loved. */
const fs = require('node:fs'), path = require('node:path');
const ROOT = path.join(__dirname, '../..'), WEB = path.join(ROOT, 'web');
for (const f of ['sample-catalog', 'more-films']) require(path.join(WEB, f + '.js'));
const C = require(path.join(WEB, 'load-catalog.js')), source = fs.readFileSync(path.join(WEB, 'engine.js'), 'utf8').replace(/\r\n/g, '\n');
const PER = 400;
function engine(patch) {
  let text = source;
  for (const [a, b] of patch) { if (text.split(a).length !== 2) throw new Error('engine.js has changed: ' + a); text = text.replace(a, () => b); }
  const module = { exports: {} }; new Function('module', text)(module); return module.exports;
}
const PULL = 'taste(p, dims, WEIGHT.history)';
const VERSIONS = {
  'as built': [],
  'history 0.35 in groups': [[PULL, 'taste(p, dims, people.length > 1 ? 0.35 : WEIGHT.history)']]
};
VERSIONS['one person is enough for a sequel'] = [['loves.every(l => l.has(prev.i))', 'loves.some(l => l.has(prev.i))']];
function random(seed) { return () => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const E0 = engine([]), films = E0.prepare(C.unpackMore(globalThis.MORE_FILMS, globalThis.SAMPLE_CATALOG).films), dims = films[0].u.length;
const everyone = JSON.parse(fs.readFileSync(path.join(ROOT, 'raw/films/rounds.json'))).people.filter(p => p.loved.length >= 10);
const rand = random(11), some = xs => xs[Math.floor(rand() * xs.length)], genres = Object.keys(E0.genresOf(films)), made = new Map();
const groupsOf = g => made.get(g) || made.set(g, E0.groups(films, g, { seed: 0 })).get(g);
const rounds = Array.from({ length: PER }, () => {
  const genre = some(genres), gs = groupsOf(genre), a = Math.floor(rand() * gs.length), b = (a + 1 + Math.floor(rand() * (gs.length - 1))) % gs.length;
  return { genre, a: gs[a], b: gs[b], who: some(everyone), first: rand() < 0.5 };
});
const place = (f, pool, q) => { const x = E0.dot(f.u, q); let n = 0; for (const g of pool) n += E0.dot(g.u, q) < x; return n / Math.max(1, pool.length - 1); };
const open = films.filter(f => !f.teach), ROLES = ['safe', 'bridge', 'dare'], pc = x => (100 * x).toFixed(1).padStart(6) + '%';
const avg = xs => xs.reduce((s, x) => s + x, 0) / xs.length;
function range(xs) { const r = random(3), out = Array.from({ length: 400 }, () => avg(xs.map(() => xs[Math.floor(r() * xs.length)]))).sort((a, b) => a - b); return `[${(100 * out[10]).toFixed(1)}, ${(100 * out[389]).toFixed(1)}]`; }
console.log(`${PER} pairs. A has a file, B has none. Match is a percentile among the films that could take the role.\n`);
for (const [name, patch] of Object.entries(VERSIONS)) {
  const E = engine(patch), rows = [];
  for (const r of rounds) {
    const at = is => is.map(i => films[i]), history = at(r.who.loved), disliked = at(r.who.disliked), seen = new Set(r.who.seen);
    const play = file => {
      const A = { group: r.a.center, loved: [], history: file ? history : [], disliked: file ? disliked : [], told: file ? r.who.told : 0 }, B = { group: r.b.center, loved: [], history: [], told: 0 };
      return E.picks(films, { genre: r.genre, people: r.first ? [A, B] : [B, A], seen, skip: new Set([...r.a.films, ...r.b.films].map(f => f.i)), anchors: [...r.a.films, ...r.b.films] });
    };
    const before = play(false), after = play(true), qb = E0.taste({ group: r.b.center }, dims), qa = E0.taste({ group: r.a.center }, dims), full = E0.taste({ group: r.a.center, history }, dims, 1);
    for (const role of ROLES) {
      const x = before.find(p => p.role === role), y = after.find(p => p.role === role); if (!x || !y) continue;
      const pool = open.filter(f => role === 'bridge' ? !f.g.includes(r.genre) : f.g.includes(r.genre));
      rows.push({ role, b0: place(x.film, pool, qb), b1: place(y.film, pool, qb), a0: place(x.film, pool, full), a1: place(y.film, pool, full), tap0: place(x.film, pool, qa), tap1: place(y.film, pool, qa), same: x.film === y.film, next: !!y.next });
    }
  }
  console.log(name);
  for (const role of ROLES) {
    const some = rows.filter(r => r.role === role), d = some.map(r => r.b1 - r.b0);
    console.log(`  ${role.padEnd(7)} B ${pc(avg(some.map(r => r.b0)))} ->${pc(avg(some.map(r => r.b1)))} (${(100 * avg(d)).toFixed(1)} ${range(d)})   A, with the file ${pc(avg(some.map(r => r.a0)))} ->${pc(avg(some.map(r => r.a1)))}   same film ${pc(avg(some.map(r => +r.same)))}   next film ${pc(avg(some.map(r => +r.next)))}   B in the lowest quarter ${pc(avg(some.map(r => +(r.b0 < 0.25))))} ->${pc(avg(some.map(r => +(r.b1 < 0.25))))}`);
  }
}
