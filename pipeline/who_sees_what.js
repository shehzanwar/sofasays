/* Which films people would be shown, and how much of that a set of written descriptions covers.

     node pipeline/who_sees_what.js            about a minute; writes raw/films/shown.json and prints the coverage
     node pipeline/who_sees_what.js --again    a second; chooses again from the rounds already played

   It plays rounds in the real app's rules (web/next/flow.js) for three kinds of visitor:
     new          nothing told
     established  15 well-known films rated in the app
     imported     a whole history imported
   In some of the rounds, all three picks are then swapped twice. Some people also come back every day for a week.
   ENGINE=<file> plays another copy of engine.js, to see what a change to the ranking would do. Its rounds aren't saved.
   The histories are real people's from MovieLens (raw/films/rounds.json, made by experiments/app_picks.py). They stay on
   this computer. Nothing here changes what the app picks.
   Half the rounds choose the films. The other half, with other people and other days, say how well that worked.
   Genres, niches and groups are drawn evenly, because nobody has measured how often real visitors tap each one. */
const fs = require('node:fs'), path = require('node:path'), { spawn } = require('node:child_process');
const ROOT = path.join(__dirname, '..'), WEB = path.join(ROOT, 'web'), OUT = path.join(ROOT, 'raw/films/shown.json');
const WHO = ['new', 'established', 'imported'], ROUNDS = 1000, SWAPS = 300, WEEKS = 80;
/* Lesser-known films come first, then half the places go to Hear Me Out, then the most shown. */
const SIZES = [225, 300, 350, 400], EACH_GENRE = 14, QUIET = 25, DARES = 0.5;
/* Fame is 0 to 1. Under this is a lesser-known film. */
const LESSER = 0.5;

function random(seed) {
  return () => {
    seed = seed + 0x6D2B79F5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
function load() {
  for (const f of ['sample-catalog', 'sample-tv', 'more-films']) require(path.join(WEB, f + '.js'));
  if (process.env.ENGINE) {
    const at = path.join(WEB, 'engine.js'), Module = require('node:module'), m = new Module(at);
    m.filename = at; m.paths = Module._nodeModulePaths(WEB); m._compile(fs.readFileSync(process.env.ENGINE, 'utf8'), at); m.loaded = true; require.cache[at] = m;
  }
  const E = require(path.join(WEB, 'engine.js')), C = require(path.join(WEB, 'load-catalog.js'));
  return { films: E.prepare(C.unpackMore(globalThis.MORE_FILMS, globalThis.SAMPLE_CATALOG).films), tv: E.prepare(globalThis.SAMPLE_TV), Flow: require(path.join(WEB, 'next/flow.js')) };
}

/* One kind of visitor: every film shown, as [film, role, half, round, 1 if it came from a swap, 2 if from a week of visits]. */
function play(who) {
  const { films, tv, Flow } = load(), rand = random(7 + WHO.indexOf(who)), some = xs => xs[Math.floor(rand() * xs.length)];
  const people = who === 'established' || who === 'imported' ? JSON.parse(fs.readFileSync(path.join(ROOT, 'raw/films/rounds.json'))).people.filter(p => p.seen.length >= 20) : [];
  const key = i => `${films[i].t}|${films[i].y}`, keys = is => Object.fromEntries(is.map(i => [key(i), 1])), out = [];
  for (let w = 0; w < ROUNDS + WEEKS; w++) {
    const half = w % 2, visits = w < ROUNDS ? 1 : 7, recent = new Set(), store = {}, marks = { movie: {}, tv: {} };
    if (people.length) {
      let p;
      do p = Math.floor(rand() * people.length); while (p % 2 !== half);
      const { seen, loved, disliked, told } = people[p];
      if (who === 'imported') Object.assign(marks, { movie: { seen: keys(seen), fileLoved: keys(loved), fileDisliked: keys(disliked) }, unknown: Math.max(0, told - seen.length) });
      else {
        const few = new Set([...seen].sort((a, b) => films[b].k - films[a].k).slice(0, 15));
        marks.movie = { seen: keys([...few]), loved: keys(loved.filter(i => few.has(i))), disliked: keys(disliked.filter(i => few.has(i))) };
      }
      store['whatcha-v2'] = JSON.stringify(marks);
    }
    const box = at => ({ getItem: k => at[k] ?? null, setItem: (k, v) => { at[k] = v; }, removeItem: k => { delete at[k]; } });
    const start = Math.floor(rand() * 180);
    for (let v = 0; v < visits; v++) {
      const n = w < ROUNDS ? w : ROUNDS + (w - ROUNDS) * 7 + v;
      /* Only a trial engine reads this: what this person was shown on earlier days. */
      globalThis.RECENT = new Set(recent);
      const flow = Flow.create({ cats: { movie: films, tv }, local: box(store), session: box({}), day: 2 * start + half + 2 * v });
      flow.setGenre(some([null, ...flow.genres()]));
      if (rand() < 0.5 && flow.niches().length) flow.setNiche(some(flow.niches())); else flow.setNiche(null);
      for (let i = Math.floor(rand() * 3); i > 0; i--) flow.more();
      flow.setLike(0, rand() < 0.1 ? null : Math.floor(rand() * 3));
      const show = (p, swapped) => { if (p && p.i !== null) out.push([p.i, p.role, half, n, swapped]); };
      flow.S.picks.forEach(p => show(p, visits > 1 ? 2 : 0));
      if (w < SWAPS) for (let i = 0; i < 6; i++) { const role = ['safe', 'bridge', 'dare'][i % 3]; flow.swap(role); show(flow.S.picks.find(p => p.role === role), 1); }
      for (const p of flow.S.picks) if (p.i !== null) recent.add(p.i);
    }
  }
  return out;
}

/* The films to write about. */
function choose(films, shown, want = SIZES[0]) {
  const share = new Map(), dare = new Map(), add = (map, i, x) => map.set(i, (map.get(i) || 0) + x);
  for (const who of WHO) {
    const mine = shown[who].filter(x => x[2] === 0);
    for (const [i, role] of mine) { add(share, i, 1 / mine.length); if (role === 'dare') add(dare, i, 1 / mine.length); }
  }
  const most = by => [...by.keys()].sort((a, b) => by.get(b) - by.get(a) || a - b), ranked = most(share), picked = new Set();
  const atLeast = (n, from, ok) => { let have = [...picked].filter(ok).length; for (const i of from) { if (have >= n) break; if (ok(i) && !picked.has(i)) { picked.add(i); have++; } } };
  /* The app hardly ever shows these, so they come from everything it could suggest, best first. */
  const good = films.filter(f => !f.teach && f.k < LESSER).sort((a, b) => (b.r ?? b.q) - (a.r ?? a.q) || a.i - b.i).map(f => f.i);
  atLeast(QUIET, good, i => films[i].k < LESSER);
  for (const g of new Set(films.flatMap(f => f.g))) atLeast(EACH_GENRE, ranked, i => films[i].g.includes(g));
  atLeast(DARES * want, most(dare), i => dare.has(i));
  for (const i of [...ranked, ...good]) { if (picked.size >= want) break; picked.add(i); }
  return [...picked].sort((a, b) => (share.get(b) || 0) - (share.get(a) || 0) || a - b);
}
const ROLES = { all: 'every pick', safe: 'Your Vibe', bridge: 'Switch It Up', dare: 'Hear Me Out', round: 'all three at once' };
/* What these films cover of the other half's picks, as { role: { visitor: share } }. With swaps, only the rounds that had
   them; over a week, only the people who came back; and "all three at once" looks at every set of three that was on screen: the first, then one after each swap. */
function covered(shown, chosen, over = 'first') {
  const set = new Set(chosen), out = Object.fromEntries(Object.keys(ROLES).map(r => [r, {}]));
  for (const who of WHO) {
    const mine = shown[who].filter(x => x[2] === 1 && (over === 'swaps' ? x[3] < SWAPS : over === 'week' ? x[4] === 2 : !x[4])), part = some => some.filter(x => set.has(x[0])).length / some.length;
    let on, round = null, whole = 0, sets = 0;
    for (const x of mine) { if (x[3] !== round) { on = {}; round = x[3]; } on[x[1]] = x[0]; const now = Object.values(on); if (now.length === 3) { sets++; whole += now.every(i => set.has(i)); } }
    for (const role in ROLES) out[role][who] = role === 'all' ? part(mine) : role === 'round' ? whole / sets : part(mine.filter(x => x[1] === role));
  }
  return out;
}

async function main() {
  const shown = process.argv[2] === '--again' ? JSON.parse(fs.readFileSync(OUT)).shown : Object.fromEntries(await Promise.all(WHO.map(who => new Promise((done, fail) => {
    let text = '';
    const child = spawn(process.execPath, ['--max-old-space-size=1500', __filename, who], { stdio: ['ignore', 'pipe', 'inherit'] });
    child.stdout.on('data', d => { text += d; }); child.on('close', code => code ? fail(new Error(`${who}: ${code}`)) : done([who, JSON.parse(text)]));
  }))));
  const { films } = load(), chosen = choose(films, shown), percent = x => `${(100 * x).toFixed(1)}%`;
  console.log(`${films.filter(f => !f.teach).length} films can be suggested. Share of the other half's picks that would have a description:`);
  require(path.join(WEB, 'words.js')); const done = films.filter(f => globalThis.WORDS.movie[`${f.t}|${f.y}`]).map(f => f.i);
  for (const list of [done, ...SIZES.map(n => choose(films, shown, n))]) {
    const got = ['first', 'swaps', 'week'].map(over => covered(shown, list, over));
    console.log(`\n${`${list.length} films${list === done ? ', written so far' : ''}`.padEnd(30)}`, ['', ' + swaps', ', a week'].map(x => WHO.map(w => (w + x).padStart(20)).join('')).join(''));
    for (const role in ROLES) console.log(ROLES[role].padEnd(30), got.map(g => WHO.map(w => percent(g[role][w]).padStart(20)).join('')).join(''));
  }
  console.log('\ndifferent films shown'.padEnd(27), WHO.map(w => String(new Set(shown[w].map(x => x[0])).size).padStart(12)).join(''));
  console.log('picks played'.padEnd(26), WHO.map(w => String(shown[w].length).padStart(12)).join(''));
  const g = {}; for (const i of chosen) for (const x of films[i].g) g[x] = (g[x] || 0) + 1;
  console.log('\nby genre', g, '\nlesser known', chosen.filter(i => films[i].k < LESSER).length);
  if (!process.env.ENGINE) fs.writeFileSync(OUT, JSON.stringify({ chosen: chosen.map(i => `${films[i].t}|${films[i].y}`), shown }));
}
if (require.main === module) { if (WHO.includes(process.argv[2])) process.stdout.write(JSON.stringify(play(process.argv[2]))); else main().catch(err => { console.error(err); process.exitCode = 1; }); }
module.exports = { choose, covered, WHO };
