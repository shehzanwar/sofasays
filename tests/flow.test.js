const test = require('node:test'), assert = require('node:assert');
require('../web/sample-catalog.js'); require('../web/sample-tv.js');
const E = require('../web/engine.js'), TV = require('../web/tv-engine.js'), Flow = require('../web/next/flow.js'), Views = require('../web/next/views.js');
const cats = { movie: E.prepare(globalThis.SAMPLE_CATALOG), tv: E.prepare(globalThis.SAMPLE_TV) };

const store = (init = {}) => { const m = { ...init }; return { getItem: k => k in m ? m[k] : null, setItem: (k, v) => { m[k] = String(v); }, removeItem: k => { delete m[k]; }, data: m }; };
const make = (o = {}) => Flow.create({ cats, local: store(), session: store(), day: 3, ...o });
const id = f => f.t + '|' + f.y;
const items = f => f.S.picks.map(p => f.pick(p).item);
const titles = f => items(f).map(x => x && x.t);
const roles = f => f.S.picks.map(p => p.role);
const films = (f, genre = 'Comedy', n = 2) => { f.setGenre(genre); f.setLike(0, n); return f; };
const shows = (f, genre = 'Crime', budget = 'weekend', n = 0) => { f.setKind('tv'); f.setGenre(genre); f.setTime(budget); f.setLike(0, n); return f; };
const rows = (...names) => ({ source: 'IMDb', rows: names.map(([t, rating = 10]) => { const f = cats.movie.find(x => x.t === t) || cats.tv.find(x => x.t === t) || assert.fail(t); return { title: t, year: f.y, id: null, rating }; }) });

test('three answers give three film picks', () => {
  const f = films(make());
  assert.deepEqual(roles(f), ['safe', 'bridge', 'dare']);
  assert.equal(new Set(titles(f)).size, 3);
  for (const p of f.S.picks) { const x = f.pick(p); assert.ok(x.item && x.why && x.label); }
  assert.deepEqual(f.S.picks.map(p => f.pick(p).label), ['Your Vibe', 'Switch It Up', 'Hear Me Out']);
  assert.equal(f.reach('picks'), 'picks');
});

test('shows ask about time', () => {
  const f = make(); f.setKind('tv');
  assert.ok(f.isTV()); assert.equal(f.list(), cats.tv);
  assert.deepEqual(f.steps(), ['genre', 'time', 'like0', 'picks', 'compare']);
  assert.equal(f.next('genre'), 'time'); assert.equal(f.prev('like0'), 'time'); assert.equal(f.prev('genre'), null); assert.equal(f.next('picks'), 'compare');
  f.setGenre('Crime'); f.setNiche(null); assert.equal(f.reach('like0'), 'time');
  f.setTime('weekend'); f.setLike(0, 0);
  assert.equal(f.S.picks[0].role, 'start'); assert.equal(f.S.picks[2].role, 'long');
  const x = f.pick(f.S.picks[0]); assert.ok(x.item); assert.deepEqual(x.facts, TV.facts(x.item)); assert.equal(x.label, 'Your Vibe');
});

test('every genre works for one, two and three people', () => {
  for (const kind of ['movie', 'tv']) {
    const f = make(); f.setKind(kind);
    assert.ok(f.genres().length >= 3 && f.genres().length <= 14);
    for (const genre of [null, ...f.genres()]) for (const n of [1, 2, 3]) {
      const at = `${kind} ${genre} ${n}`;
      f.setPeople(n); f.setGenre(genre); f.setNiche(null); if (f.isTV()) f.setTime('any');
      assert.ok(f.kinds().length >= 2, at);
      for (let p = 0; p < n; p++) { assert.equal(f.reach('picks'), 'like' + p, at); f.setLike(p, p % f.kinds().length); }
      assert.equal(f.reach('picks'), 'picks', at);
      assert.equal(f.S.picks.length, 3, at);
      /* Several people can leave no dare that is a fair match for each of them. */
      assert.ok(items(f).every((x, i) => x || (n > 1 && f.S.picks[i].role === 'dare')), at + ' ' + titles(f));
      assert.ok(f.face(genre) && E.inGenre(f.face(genre), genre), at);
    }
  }
});

test('the main pick falls back to an example rather than coming up empty', () => {
  const f = make(); f.setKind('tv'); f.setPeople(3); f.setGenre('Romance'); f.setTime('any');
  const examples = [];
  for (let p = 0; p < 3; p++) { examples.push(...f.kinds()[p].films); f.setLike(p, p); }
  const shown = new Set(); let fell = false;
  for (let n = 0; n < 10 && f.S.picks[0].i !== null; n++) {
    const { item, why } = f.pick(f.S.picks[0]);
    assert.ok(item.g.includes('Romance'), item.t);
    assert.ok(!titles(f).slice(1).includes(item.t), item.t);
    assert.ok(why && !why.includes(E.name(item)), why);
    assert.ok(!shown.has(item.t), item.t); shown.add(item.t);
    /* Shows that weren't on the last screen come first, and then the ones that were. */
    const old = examples.includes(item); assert.ok(old || !fell, item.t); fell = old;
    f.swap('start');
  }
  assert.ok(shown.size > 1 && fell);
});

test('a later screen with nothing answered goes to genre', () => {
  const f = make();
  assert.equal(f.S.genre, undefined);
  assert.equal(f.reach('picks'), 'genre'); assert.equal(f.reach('rubbish'), 'genre'); assert.equal(f.reach(''), 'genre'); assert.equal(f.reach('time'), 'genre');
  f.setGenre('Thriller'); assert.equal(f.reach('picks'), 'niche'); assert.equal(f.reach('genre'), 'genre');
  f.setGenre(null); assert.equal(f.reach('picks'), 'like0');
});

test('switching kind or people drops old answers', () => {
  let f = films(make());
  f.setKind('movie'); f.setPeople(1); assert.equal(f.S.picks.length, 3);
  f.setKind('tv'); assert.deepEqual(f.S.picks, []); assert.equal(f.reach('picks'), 'genre'); assert.equal(f.S.genre, undefined); assert.equal(f.S.budget, null);
  f = films(make());
  f.setPeople(2); assert.deepEqual(f.S.picks, []); assert.equal(f.reach('picks'), 'like0');
  f.setLike(0, 1); f.setLike(1, null); assert.deepEqual(f.S.likes, [[0, 1], 'any']);
  f.setLike(0, 0); assert.deepEqual(f.S.likes, [[0, 0]]); assert.deepEqual(f.S.picks, []); assert.equal(f.reach('picks'), 'like1');
  f = shows(make()); f.setGenre('Drama'); assert.equal(f.S.budget, null); assert.equal(f.reach('picks'), 'niche');
});

test('time or ending changes clear picks, and the picks screen is never empty', () => {
  const f = shows(make());
  f.setEnding(true); assert.deepEqual(f.S.picks, []);
  assert.equal(f.reach('picks'), 'picks'); assert.equal(f.S.picks.length, 3);
  for (const x of items(f)) assert.ok(!x || TV.plan(x, true).resolves);
  f.setTime('long'); assert.deepEqual(f.S.picks, []); assert.equal(f.reach('picks'), 'picks'); assert.equal(f.S.picks[2].role, 'quick');
});

test('different ones moves the seed, and a like remembers it', () => {
  const f = make(); f.setGenre('Comedy'); const a = f.kinds();
  f.more(); assert.equal(f.S.seed, 1); assert.notDeepEqual(f.kinds().map(g => g.films.map(id)), a.map(g => g.films.map(id)));
  f.setLike(0, 2); assert.deepEqual(f.S.likes, [[1, 2]]); assert.equal(f.S.seed, 0);
});

test('swap never repeats', () => {
  for (const f of [films(make()), shows(make(), 'Drama', 'any')]) {
    const role = f.S.picks[0].role, seen = new Set(titles(f));
    for (let n = 0; n < 10; n++) {
      f.swap(role); const p = f.S.picks[0], x = f.pick(p).item;
      assert.equal(p.role, role); assert.equal(f.S.picks.length, 3);
      if (!x) continue;
      assert.ok(!seen.has(x.t), x.t); seen.add(x.t);
    }
    assert.ok(seen.size > 5);
  }
});

test('loving a film brings its sequel', () => {
  const marked = () => store({ 'whatcha-v2': JSON.stringify({ movie: { seen: { 'The Godfather|1972': 1 }, loved: { 'The Godfather|1972': 1 }, disliked: {} } }) });
  const imported = () => { const f = make(); f.importRows(rows(['The Godfather'])); return f; };
  for (const start of [() => make({ local: marked() }), imported]) for (const n of [0, 1, 2, null]) {
    const f = films(start(), 'Crime', n), x = f.pick(f.S.picks[0]);
    assert.equal(x.item.t, 'The Godfather Part II', `like ${n}`);
  }
});

test('not for me and dropped it push picks away', () => {
  const real = { movie: E.picks, tv: TV.picks };
  let last;
  E.picks = (l, o) => { last = o; return real.movie(l, o); };
  TV.picks = (l, o) => { last = o; return real.tv(l, o); };
  try {
    for (const [f, key, other] of [[films(make()), 'disliked', 'dropped'], [shows(make()), 'dropped', 'disliked']]) {
      f.setPeople(2); f.setLike(0, 0); f.setLike(1, 1);
      const role = f.S.picks[0].role, gone = f.pick(f.S.picks[0]).item;
      f.rate(role, 'no');
      assert.deepEqual(last.people[0][key].map(x => x.t), [gone.t]);
      assert.equal(last.people[0][other], undefined);
      assert.deepEqual(last.people[1][key].map(x => x.t), [gone.t]); // rated together, so it counts for both
      assert.ok(last.seen.has(gone.i));
      for (let n = 0; n < 5; n++) { f.swap(role); assert.ok(!titles(f).includes(gone.t)); }
      f.restart(); f.setGenre(key === 'disliked' ? 'Comedy' : 'Crime'); if (f.isTV()) f.setTime('weekend'); f.setLike(0, 0); f.setLike(1, 1);
      assert.ok(!titles(f).includes(gone.t));
    }
  } finally { E.picks = real.movie; TV.picks = real.tv; }
});

test('rating marks the title and swaps it', () => {
  const local = store(), f = films(make({ local }));
  const [a, b, c] = items(f);
  f.S.asking = 'safe'; f.rate('safe', 'loved'); assert.equal(f.S.asking, null);
  f.rate('bridge', 'fine'); f.rate('dare', 'no');
  const m = JSON.parse(local.data['whatcha-v2']).movie;
  assert.deepEqual(Object.keys(m.seen).sort(), [a, b, c].map(id).sort());
  assert.deepEqual(Object.keys(m.loved), [id(a)]); assert.deepEqual(Object.keys(m.disliked), [id(c)]);
  for (const x of [a, b, c]) assert.ok(!titles(f).includes(x.t));
});

test('running out gives an empty pick, not an error', () => {
  const seen = Object.fromEntries(cats.movie.filter(x => x.g.includes('Animation')).map(x => [id(x), 1]));
  const f = films(make({ local: store({ 'whatcha-v2': JSON.stringify({ movie: { seen, loved: {}, disliked: {} } }) }) }), 'Animation', 0);
  assert.equal(f.S.picks.length, 3);
  assert.equal(f.S.picks[0].i, null);
  for (const x of items(f)) assert.ok(x === null || !x.g.includes('Animation'), x && x.t);
  const empty = f.S.picks.find(p => p.i === null); assert.ok(empty);
  assert.equal(f.pick(empty).item, null); assert.ok(f.pick(empty).label);
  f.swap(empty.role); f.rate(empty.role, 'loved'); assert.equal(f.S.picks.length, 3);
  for (let n = 0; n < 200; n++) { f.swap('bridge'); }
  assert.equal(f.S.picks[1].i, null);
  const none = Flow.create({ cats, local: store({ 'whatcha-v2': JSON.stringify({ movie: { seen: Object.fromEntries(cats.movie.map(x => [id(x), 1])) } }) }), session: null, day: 0 });
  films(none); assert.deepEqual(items(none), [null, null, null]); assert.equal(none.reach('picks'), 'picks');
});

test('blocked or broken storage still works', () => {
  const blocked = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };
  const broken = v => store({ 'whatcha-v2': v, 'whatcha-v1': v, 'whatcha-now': v });
  const all = [blocked, null, ...['{oops', '{"seen":5}', 'null', '5', '{"movie":{"seen":5}}', '{"kind":"movie","n":1,"picks":[{"role":"safe","i":9999}]}'].map(broken)];
  for (const s of all) {
    const f = films(make({ local: s, session: s }));
    assert.equal(items(f).filter(Boolean).length, 3);
    f.rate('safe', 'loved'); f.swap('dare'); assert.equal(items(f).filter(Boolean).length, 3);
  }
});

test('a saved round with the wrong shape or missing titles is ignored', () => {
  const session = store(); films(make({ session }));
  const good = JSON.parse(session.data['whatcha-now']);
  for (const bad of [{ kind: 'radio' }, { n: 9 }, { genre: 'Nope' }, { budget: 'soon' }, { likes: [[0]] }, { likes: 'x' }, { picks: [{ role: 'safe', i: 9999, why: '' }] }, { picks: [null] }, { skip: [-1] }, { history: {} }, { history: { movie: { loved: [9999], disliked: [] }, tv: { loved: [], disliked: [] } } }]) {
    const f = make({ session: store({ 'whatcha-now': JSON.stringify({ ...good, ...bad }) }) });
    assert.equal(f.S.genre, undefined, JSON.stringify(bad)); assert.deepEqual(f.S.picks, []);
  }
});

test('answers survive a reload', () => {
  const session = store(), local = store(), a = films(make({ session, local }));
  a.swap('safe');
  const b = make({ session, local });
  assert.deepEqual(b.S, a.S); assert.deepEqual(titles(b), titles(a)); assert.equal(b.reach('picks'), 'picks');
  for (const [genre, step] of [[null, 'like0'], [undefined, 'genre']]) {
    const s = store(), x = make({ session: s });
    if (genre === null) x.setGenre(null); else x.setPeople(2);
    const y = make({ session: s }); assert.equal(y.S.genre, genre); assert.equal(y.reach('picks'), step);
  }
  const c = make({ session }); c.S.tab = 2; c.save(); assert.equal(make({ session }).S.tab, 2);
});

test('old marks carry over', () => {
  const v1 = JSON.stringify({ seen: { 'Heat|1995': 1 }, loved: { 'Heat|1995': 1 } });
  const local = store({ 'whatcha-v1': v1 });
  const f = films(make({ local }), 'Crime', 0);
  for (let n = 0; n < 15; n++) { assert.ok(!titles(f).includes('Heat')); f.swap('safe'); }
  f.rate('dare', 'fine');
  assert.equal(JSON.parse(local.data['whatcha-v2']).movie.loved['Heat|1995'], 1);
  assert.equal(local.data['whatcha-v1'], v1);
});

test('importing history marks it seen and says what it recognized', () => {
  const local = store(), f = films(make({ local })), had = titles(f)[0];
  const file = rows([had], ['Heat'], ['Breaking Bad']); file.rows.push({ title: 'Unknown Film', year: 1900, id: null, rating: 5 });
  f.importRows(file);
  assert.equal(f.S.note, 'I know 2 of your 3 films and 1 of your 1 show.');
  assert.ok(!titles(f).includes(had)); assert.equal(f.S.picks.length, 3);
  const m = JSON.parse(local.data['whatcha-v2']); assert.equal(Object.keys(m.tv.fileLoved).length, 1);
  assert.equal(m.tv.seen['Breaking Bad|2008'], 1); assert.equal(m.movie.seen['Heat|1995'], 1);
});

test('picking for a friend uses only loved films', () => {
  const mine = ['Superbad', 'Booksmart', 'Hot Fuzz', 'Groundhog Day', 'Coco', 'Heat', 'The Godfather', 'Get Out', 'Scream', 'WALL-E'];
  const f = films(make()); assert.ok(!f.canShelf());
  f.importRows(rows(...mine.map(t => [t]))); assert.ok(f.canShelf());
  f.setShelf(true); assert.ok(f.S.shelf);
  const got = titles(f).filter(Boolean); assert.ok(got.length >= 2);
  for (const t of got) assert.ok(mine.includes(t), t);
  const gone = got[0]; f.rate(f.S.picks.find(p => p.i != null).role, 'no');
  f.setLike(0, 2); assert.ok(!titles(f).includes(gone));
  for (const t of titles(f).filter(Boolean)) assert.ok(mine.includes(t), t);
  f.setKind('tv'); assert.ok(!f.canShelf()); f.setGenre('Crime'); f.setTime('any'); f.setLike(0, 0);
  assert.ok(items(f).every(Boolean));
  f.restart(); assert.equal(f.S.shelf, false); assert.equal(f.S.kind, 'tv'); assert.equal(f.reach('picks'), 'genre'); assert.ok(f.films().loved.length);
});

test('time examples are four different shows that fit', () => {
  const f = make(); f.setKind('tv');
  for (const genre of [null, ...f.genres()]) for (let day = 0; day < 7; day++) {
    const g = make({ day }); g.setKind('tv'); g.setGenre(genre);
    const t = g.times();
    const want = ['weekend', 'weeks', 'long', 'any'].filter(b => b === 'any' || cats.tv.some(s => E.inGenre(s, genre) && TV.fits(s, b)));
    assert.deepEqual(t.map(x => x.id), want);
    assert.deepEqual(t.map(x => x.label), want.map(b => ({ weekend: 'A weekend', weeks: 'A few weeks', long: 'The long haul', any: 'No limit' })[b]));
    if (!genre) assert.equal(new Set(t.map(x => x.item.t)).size, t.length);
    for (const x of t) {
      assert.ok(TV.fits(x.item, x.id), `${genre} ${x.id} ${x.item.t}`);
      const l = TV.facts(x.item).length; assert.equal(x.length, l[0].toLowerCase() + l.slice(1));
      if (genre) assert.ok(x.item.g.includes(genre), `${genre} ${x.id}`);
    }
  }
});

test('the opening poster changes with each visit, is well known, and is never RRR', () => {
  for (const kind of ['movie', 'tv']) {
    const first = Array.from({ length: 200 }, (_, visit) => { const f = make({ visit }); f.setKind(kind); return f.face(null); });
    assert.notEqual(first[0], first[1]);
    assert.ok(new Set(first).size > 20, kind);
    for (const x of first) assert.ok(x.k >= 0.8 && x.q >= 0.8 && x.t !== 'RRR', x.t);
  }
});

/* ---------- Every route, checked from the raw show data rather than from the engine's own sums ---------- */
const TRAIT_WORDS = Object.values(globalThis.TRAITS);
const namesOnlyItsTraits = (why, item, list, at) => {
  const bare = list.reduce((s, x) => s.split(E.name(x)).join('_'), why);
  for (const w of TRAIT_WORDS) if (new RegExp('(^|[^a-z-])' + w + '($|[^a-z-])', 'i').test(bare)) assert.ok(item.tags.some(t => t[0] === w), at + ': ' + item.t + ' is not ' + w + ' in "' + why + '"');
};
const point = (s, ending) => {
  const early = !!s.stop && (!ending || !!s.stopResolves);
  return { ok: !ending || (early ? !!s.stopResolves : s.end === 'E'), seasons: early ? s.stop : s.seasons, hours: (early ? s.stopEps : s.eps) * s.mins / 60 };
};
const within = { weekend: h => h <= 12, weeks: h => h <= 40, long: h => h >= 30, any: () => true };
/* Not in the worst third of its genre, for each person. */
function aboveFloor(film, genre, people, at) {
  const pool = cats.movie.filter(x => E.inGenre(x, genre));
  if (pool.length < 6) return;
  const tastes = people.map(p => E.taste(p, film.u.length));
  for (const of of [...tastes.map(t => x => E.dot(x.u, t)), x => E.fit(x, tastes)])
    assert.ok(pool.filter(x => of(x) < of(film)).length >= Math.floor(pool.length / 3), at + ': Dare too poor a match, ' + film.t);
}
function walk(kind, check) {
  const real = E.picks; let last;
  E.picks = (l, o) => { last = o; return real(l, o); };
  try {
    const probe = make(); probe.setKind(kind);
    for (const genre of [null, ...probe.genres()]) for (const n of [1, 2]) for (const budget of kind === 'tv' ? Object.keys(within) : [null]) for (const ending of kind === 'tv' ? [false, true] : [false]) for (let g = 0; g < 3; g++) {
      const f = make(); f.setKind(kind); f.setPeople(n); f.setGenre(genre); if (kind === 'tv') { f.setEnding(ending); f.setTime(budget); }
      if (!f.kinds()[g]) continue;
      for (let p = 0; p < n; p++) f.setLike(p, (g + p) % f.kinds().length);
      const at = [genre, 'group ' + g, budget, ending ? 'ending' : '', n].join(' ');
      check(f, { genre, budget, ending, at, people: () => last.people });
      for (const role of roles(f)) for (let s = 0; s < 6; s++) { f.swap(role); check(f, { genre, budget, ending, at: at + ' swap ' + role + ' ' + s, people: () => last.people }); }
    }
  } finally { E.picks = real; }
}

test('every film route: no repeats, true reasons, and no Dare below the floor', () => {
  let dares = 0;
  walk('movie', (f, { genre, at, people }) => {
    const shown = titles(f).filter(Boolean);
    assert.equal(new Set(shown).size, shown.length, at);
    for (const p of f.S.picks) {
      const { item, why, role } = f.pick(p);
      if (!item) continue;
      namesOnlyItsTraits(why, item, cats.movie, at);
      if (role !== 'dare') continue;
      dares++; aboveFloor(item, genre, people(), at);
    }
  });
  assert.ok(dares > 500);
});

test('every show route: in time, resolved where we say, one story for hours, seasons and advice', () => {
  walk('tv', (f, { budget, ending, at }) => {
    const shown = titles(f).filter(Boolean);
    assert.equal(new Set(shown).size, shown.length, at);
    for (const p of f.S.picks) {
      const { item, why, role, facts } = f.pick(p);
      if (!item) continue;
      namesOnlyItsTraits(why, item, cats.tv, at);
      const x = point(item, ending);
      assert.ok(x.ok, at + ': no ending, ' + item.t);
      if (role === 'start' || role === 'bridge') assert.ok(within[budget](x.hours), at + ': out of time, ' + item.t + ' ' + x.hours);
      if (role === 'long') assert.ok(x.hours > 12, at);
      if (role === 'quick') assert.ok(x.hours <= 12, at);
      if (budget === 'weekend' && x.hours > 12) assert.ok(f.pick(p).over, at);
      assert.doesNotMatch(why, /Nothing here matches/);
      assert.deepEqual([facts.watch, facts.of, facts.hours], [x.seasons, item.seasons, Math.round(x.hours)], at + ' ' + item.t);
      if (x.seasons < item.seasons && !f.S.niche) assert.ok(why.includes(`eason ${x.seasons}`) || why.includes(`1 to ${x.seasons} are`) || Views.pageBody(f, p).includes(`Stop after season ${x.seasons}.`), at + ': where to stop is missing, ' + why);
      if (x.seasons < item.seasons) assert.match(facts.advice, new RegExp('^Stop after season ' + x.seasons + '\\.'), at);
      else assert.doesNotMatch(facts.advice, /^Stop/, at);
      /* The words under the title say how much of it that is, and how long it takes. */
      const meta = Views.pageBody(f, p).match(/<p class="meta">([^<]*)/)[1];
      const much = x.seasons < item.seasons ? `${x.seasons > 1 ? `Seasons 1 to ${x.seasons}` : 'Season 1'} of ${item.seasons}` : `${item.seasons} seasons?( so far)?`;
      assert.match(meta, new RegExp(`^${much} · `), at + ' ' + item.t);
      assert.ok(meta.replace(/\u00a0/g, ' ').endsWith(facts.length.slice(1)), at + ' ' + item.t);
    }
  });
});

test('the time screen only offers times this genre can fill, with true examples', () => {
  const seenDrama = store({ 'whatcha-v2': JSON.stringify({ movie: {}, tv: { seen: Object.fromEntries(cats.tv.filter(s => s.g.includes('Crime') && s.eps * s.mins <= 12 * 60).map(s => [id(s), 1])) } }) });
  for (const local of [store(), seenDrama]) for (const ending of [false, true]) {
    const f = make({ local }); f.setKind('tv');
    for (const genre of [null, ...f.genres()]) {
      f.setGenre(genre); f.setEnding(ending);
      const marks = JSON.parse(local.data['whatcha-v2'] || '{"tv":{"seen":{}}}').tv.seen || {};
      const fits = b => cats.tv.filter(s => E.inGenre(s, genre) && !marks[id(s)] && point(s, ending).ok && within[b](point(s, ending).hours));
      const rows = f.times();
      assert.deepEqual(rows.map(r => r.id), Object.keys(within).filter(b => b === 'any' || fits(b).length), genre + ' ' + ending);
      for (const r of rows) {
        const x = point(r.item, ending);
        assert.ok(x.ok && within[r.id](x.hours), genre + ' ' + r.id + ' ' + r.item.t);
        if (fits(r.id).length) assert.ok(fits(r.id).includes(r.item), genre + ' ' + r.id + ' ' + r.item.t);
        const l = TV.facts(r.item, ending).length; assert.equal(r.length, l[0].toLowerCase() + l.slice(1));
        assert.equal(TV.facts(r.item, ending).hours, Math.round(x.hours));
      }
    }
  }
});

test('flipping the switch clears a time that is no longer offered', () => {
  const only = cats.tv.filter(s => s.g.includes('Horror') && s.eps * s.mins <= 12 * 60 && s.end === 'E').map(s => [id(s), 1]);
  const f = make({ local: store({ 'whatcha-v2': JSON.stringify({ tv: { seen: Object.fromEntries(only) } }) }) });
  f.setKind('tv'); f.setGenre('Horror'); f.setTime('weekend'); f.setEnding(true);
  assert.equal(f.S.budget, null); assert.equal(f.reach('like0'), 'time');
  f.setTime('any'); f.setEnding(false); assert.equal(f.S.budget, 'any');
});

test('when the shows that fit run out, the page says so and can allow any length', () => {
  const f = shows(make(), 'Horror', 'weekend');
  const skipped = [];
  for (let n = 0; n < 40 && f.S.picks[0].i !== null; n++) { skipped.push(f.S.picks[0].i); f.swap('start'); }
  const empty = f.pick(f.S.picks[0]);
  assert.equal(empty.item, null);
  assert.deepEqual(empty.gone, { text: "You've swapped away the rest of the horror that fits a weekend", any: true, back: true });
  const html = Views.pageBody(f, f.S.picks[0]);
  assert.match(html, /You&#39;ve swapped away the rest of the horror that fits a weekend/);
  assert.match(html, /class="btn" data-anytime>Any length is fine/);
  assert.match(html, /Pick another genre/);
  const likes = JSON.stringify(f.S.likes);
  f.anyLength();
  assert.deepEqual([f.S.budget, f.S.genre, JSON.stringify(f.S.likes)], ['any', 'Horror', likes]);
  assert.deepEqual(roles(f), ['start', 'bridge', 'quick']);
  assert.ok(f.S.picks[0].i !== null);
  for (const i of skipped) assert.ok(!f.S.picks.some(p => p.i === i));
  for (let n = 0; n < 40 && f.S.picks[0].i !== null; n++) f.swap('start');
  assert.deepEqual(f.pick(f.S.picks[0]).gone, { text: "You've swapped away the rest of the horror", any: false, back: true });
  /* The plain pages are still there for when nothing swapped away could help. */
  const seen = Object.fromEntries(cats.tv.map(s => [id(s), 1]));
  const g = shows(make({ local: store({ 'whatcha-v2': JSON.stringify({ tv: { seen } }) }) }), 'Horror', 'weekend');
  for (const p of g.S.picks) assert.equal(g.pick(p).gone, null);
  assert.match(Views.picks(g), /That&#39;s everything I&#39;ve got|That's everything I've got/);
});

test('a visit saved before the time rule changed is picked again', () => {
  const session = store(), a = shows(make({ session }), 'Horror', 'weekend');
  const saved = JSON.parse(session.data['whatcha-now']);
  const long = cats.tv.find(s => s.t === 'Buffy the Vampire Slayer');
  saved.picks[0] = { role: 'start', i: long.i, why: ' Nothing here matches the time you gave, so this one runs 103 hours.' };
  saved.skip = [a.S.picks[0].i];
  const b = make({ session: store({ 'whatcha-now': JSON.stringify(saved) }) });
  assert.equal(b.S.genre, 'Horror'); assert.equal(b.reach('picks'), 'picks');
  assert.deepEqual(b.S.skip, saved.skip);
  assert.ok(b.S.picks[0].i !== saved.skip[0] && b.S.picks[0].i !== long.i);
});

test('a Dare with no tags claims no trait, and tiny genres still work', () => {
  const bare = { movie: E.prepare(globalThis.SAMPLE_CATALOG.map(x => ({ ...x, tags: [] }))), tv: cats.tv };
  const f = films(Flow.create({ cats: bare, day: 3 }));
  const dare = f.pick(f.S.picks[2]);
  assert.ok(dare.item && dare.why);
  namesOnlyItsTraits(dare.why, { ...dare.item, tags: [] }, bare.movie, 'bare');
  const few = E.prepare(globalThis.SAMPLE_CATALOG.slice(0, 5).map(x => ({ ...x, g: ['Horror'], q: 1 })));
  assert.equal(E.picks(few, { genre: 'Horror', people: [{ group: few[0].u }] }).map(p => p.role).join(), 'safe,dare');
});

test('a missing Dare says why, not that everything is gone', () => {
  const f = make(); f.setPeople(3); f.setGenre('Animation'); for (let p = 0; p < 3; p++) f.setLike(p, p);
  assert.equal(f.S.picks[2].i, null);
  assert.deepEqual(f.pick(f.S.picks[2]).gone, { text: "I've no long shot left for all of you", any: false });
});

/* ---------- Fame, Swap, groups and guests ---------- */
const HOUR = 36e5;
const clock = (t = 1_000_000_000_000) => { const c = () => t; c.add = ms => { t += ms; }; return c; };
/* What the engines were last asked for. */
function spy(fn) {
  const real = { movie: E.picks, tv: TV.picks }, seen = {};
  E.picks = (l, o) => { seen.o = o; return real.movie(l, o); };
  TV.picks = (l, o) => { seen.o = o; return real.tv(l, o); };
  try { fn(seen); } finally { E.picks = real.movie; TV.picks = real.tv; }
}
const movieMarks = f => ({ movie: { seen: Object.fromEntries(f.map(x => [id(x), 1])), loved: {}, disliked: {} } });
const answer = (f, kind, genre, n = f.S.n, budget = 'any') => {
  f.setKind(kind); f.setPeople(n); f.setGenre(genre); if (kind === 'tv') f.setTime(budget);
  for (let p = 0; p < n; p++) f.setLike(p, p % f.kinds().length);
  return f;
};

test('the Dare asks less fame the more someone has told us, and never rewards being unknown', () => {
  const v = Float32Array.of(1, 0), film = (i, t, q, k) => ({ i, t, y: 2000, g: ['Horror'], q, k, u: v, tags: [] });
  const list = [film(0, 'Safe', 1, 1), film(1, 'Famous', 0.85, 1), film(2, 'Obscure', 0.95, 0.1)];
  const dare = (...told) => E.picks(list, { genre: 'Horror', people: told.map(n => ({ group: v, told: n })) }).find(p => p.role === 'dare').film.t;
  assert.equal(E.TOLD, 20);
  assert.equal(dare(undefined), 'Famous'); assert.equal(dare(0), 'Famous');
  assert.equal(dare(10), 'Famous'); // still asks for .25
  assert.equal(dare(18), 'Obscure'); assert.equal(dare(20), 'Obscure'); assert.equal(dare(500), 'Obscure');
  /* The group's average, with a newcomer counting in full. */
  assert.equal(dare(20, 0), 'Famous'); assert.equal(dare(500, 16), 'Obscure');
  /* With no floor left, two equally good films are not told apart by fame. */
  const even = [list[0], film(1, 'Famous', 0.9, 1), film(2, 'Obscure', 0.9, 0)];
  assert.equal(E.picks(even, { genre: 'Horror', people: [{ group: v, told: 20 }] })[1].film.t, 'Famous');
});

test('what someone has told us: films marked in any way, and every film row of their file', () => spy(last => {
  const told = () => last.o.people.map(p => p.told);
  const three = cats.movie.slice(0, 3);
  const local = store({ 'whatcha-v2': JSON.stringify({ movie: { seen: { [id(three[0])]: 1 }, loved: { [id(three[1])]: 1 }, disliked: { [id(three[2])]: 1, [id(three[0])]: 1 } }, tv: { seen: { 'Dark|2017': 1 } } }) });
  const session = store(), f = films(make({ local, session }));
  assert.deepEqual(told(), [3]); // shows don't count
  const file = rows(['Heat'], ['Breaking Bad']);
  file.rows.push({ title: 'Unknown Film', year: 1900, id: null, rating: 5 }, { title: 'Unknown Film', year: 1900, id: null, rating: 6 }, { title: 'Another', year: 1901, id: null, rating: null });
  f.importRows(file);
  assert.deepEqual(told(), [6]); // three marks, Heat and two the sample doesn't know
  films(make({ local })); assert.deepEqual(told(), [6]); // and it lasts
  f.importRows(file); assert.deepEqual(told(), [6]);
  answer(f, 'movie', 'Comedy', 2); assert.deepEqual(told(), [6, 0]);
}));

test('a swapped title stays away for 12 hours, whatever changes, even after closing the page', () => {
  for (const kind of ['movie', 'tv']) for (const n of [1, 2, 3]) {
    const probe = make(); probe.setKind(kind);
    for (const genre of [null, ...probe.genres()]) {
      const now = clock(), local = store(), f = make({ local, now }), at = `${kind} ${genre} ${n}`;
      answer(f, kind, genre, n);
      const gone = new Set();
      for (const role of roles(f)) for (let s = 0; s < 2; s++) {
        const p = f.S.picks.find(x => x.role === role);
        if (p.i !== null) gone.add(id(f.list()[p.i]));
        f.swap(role);
      }
      const check = (g, why) => { for (const p of g.S.picks) if (p.i !== null) assert.ok(!gone.has(id(g.list()[p.i])), `${at} ${why}: ${g.list()[p.i].t}`); };
      check(f, 'swapping');
      check(answer(f, kind, genre, n), 'same answers again');
      if (kind === 'tv') { f.setEnding(true); f.reach('like0'); f.setTime('any'); f.setEnding(false); for (let p = 0; p < n; p++) f.setLike(p, (p + 1) % f.kinds().length); check(f, 'ending and time'); }
      f.restart(); check(answer(f, kind, genre, n), 'start over');
      now.add(12 * HOUR - 1);
      check(answer(make({ local, now }), kind, genre, n), 'reopened');
    }
  }
});

test('after 12 hours it can come back, and old entries are dropped', () => {
  const now = clock(), local = store(), f = films(make({ local, now }));
  const first = titles(f)[0], key = id(items(f)[0]);
  f.swap('safe');
  assert.deepEqual(JSON.parse(local.data['whatcha-swaps']), { movie: { [key]: now() }, tv: {} });
  now.add(12 * HOUR);
  assert.equal(titles(films(make({ local, now })))[0], first);
  const g = films(make({ local, now })); g.swap('bridge');
  assert.ok(!(key in JSON.parse(local.data['whatcha-swaps']).movie));
});

test('a clock that goes back never keeps a title away for longer than 12 hours', () => {
  const now = clock(), local = store(), f = films(make({ local, now }));
  const first = titles(f)[0]; f.swap('safe');
  now.add(-24 * HOUR);
  assert.equal(titles(films(make({ local, now })))[0], first);
});

test('unreadable swaps count as none, and blocked storage still remembers for the visit', () => {
  for (const bad of ['{oops', '5', 'null', '{"movie":5}', '{"movie":{"Heat|1995":"x"},"tv":null}']) {
    const f = films(make({ local: store({ 'whatcha-swaps': bad }) }));
    assert.equal(items(f).filter(Boolean).length, 3); f.swap('safe'); assert.equal(items(f).filter(Boolean).length, 3);
  }
  const blocked = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };
  const f = films(make({ local: blocked, session: blocked })), first = titles(f)[0];
  f.swap('safe'); f.restart(); films(f); assert.ok(!titles(f).includes(first));
});

test('a swap says nothing about taste, and films and shows are kept apart', () => spy(last => {
  const local = store(), f = films(make({ local }));
  const before = JSON.stringify(last.o.people), seen = last.o.seen.size;
  for (const role of roles(f)) f.swap(role);
  films(f);
  assert.equal(JSON.stringify(last.o.people), before); assert.equal(last.o.seen.size, seen);
  assert.equal(local.data['whatcha-v2'], undefined);
  shows(f); f.swap('start');
  const s = JSON.parse(local.data['whatcha-swaps']);
  assert.deepEqual([Object.keys(s.movie).length, Object.keys(s.tv).length], [3, 1]);
}));

/* Swap one place until it is empty. */
const drain = (f, role) => { for (let n = 0; n < 600 && f.S.picks.find(p => p.role === role).i !== null; n++) f.swap(role); return f.S.picks.find(p => p.role === role); };

test('every empty place says something true, and the first button brings the swapped ones back', () => {
  for (const kind of ['movie', 'tv']) for (const n of [1, 2, 3]) {
    const probe = make(); probe.setKind(kind);
    for (const genre of [null, ...probe.genres()]) for (const budget of kind === 'tv' ? ['weekend', 'any'] : [null]) for (let at = 0; at < 3; at++) {
      const local = store(), f = answer(make({ local }), kind, genre, n, budget), role = f.S.picks[at].role;
      const empty = drain(f, role), where = `${kind} ${genre} ${n} ${budget} ${role}`;
      assert.equal(empty.i, null, where);
      const { gone } = f.pick(empty), html = Views.pageBody(f, empty);
      if (gone?.back) {
        assert.match(gone.text, /swapped/, where);
        assert.match(html, new RegExp(`class="btn main" data-bring="${role}">Bring back swapped ${kind === 'tv' ? 'shows' : 'films'}<`), where);
        if (gone.any) assert.match(html, /data-anytime/, where);
        f.bringBack(role);
        assert.equal(Object.keys(JSON.parse(local.data['whatcha-swaps'])[kind]).length, 0, where);
        const after = f.S.picks[at];
        /* It fills the place, or the page now offers a longer time truthfully. */
        if (after.i === null) assert.ok(f.pick(after).gone?.any, where);
      } else {
        assert.doesNotMatch(html, /swapped|data-bring/, where);
        /* Nothing swapped away could have gone here. */
        f.bringBack(role);
        assert.equal(f.S.picks[at].i, null, where);
      }
    }
  }
});

test('the wording when titles have been swapped away', () => {
  const f = films(make(), 'Horror', 0);
  assert.deepEqual(f.pick(drain(f, 'safe')).gone, { text: "You've swapped away the rest of the horror", any: false, back: true });
  const t = shows(make(), 'Horror', 'weekend');
  assert.deepEqual(t.pick(drain(t, 'start')).gone, { text: "You've swapped away the rest of the horror that fits a weekend", any: true, back: true });
  assert.match(Views.pageBody(t, t.S.picks[0]), /data-bring="start">Bring back swapped shows<\/button><button class="btn" data-anytime>/);
});

test('bringing swapped titles back does not bring back the ones rated', () => {
  const f = films(make(), 'Horror', 0), rated = titles(f)[0];
  f.setPeople(2); f.setLike(0, 0); f.setLike(1, 1);
  const inGroup = titles(f)[0]; f.rate('safe', 'fine');
  drain(f, 'safe'); f.bringBack('safe');
  for (let n = 0; n < 100 && f.S.picks[0].i !== null; n++) { assert.notEqual(titles(f)[0], inGroup); f.swap('safe'); }
  assert.ok(rated);
  /* The friend shelf ignores what has been seen, so this round's rated titles are held back separately. */
  const mine = ['Superbad', 'Booksmart', 'Hot Fuzz', 'Groundhog Day', 'Coco', 'Heat', 'The Godfather', 'Get Out', 'Scream', 'WALL-E'];
  const g = films(make()); g.importRows(rows(...mine.map(x => [x]))); g.setShelf(true);
  const role = g.S.picks.find(p => p.i !== null).role, title = g.pick(g.S.picks.find(p => p.role === role)).item.t;
  g.rate(role, 'fine');
  for (const p of g.S.picks) if (p.i === null && g.pick(p).gone?.back) g.bringBack(p.role);
  g.bringBack(role);
  for (let n = 0; n < 30; n++) { assert.ok(!titles(g).includes(title)); g.swap(role); }
});

test('the owner answers first, and their loved and disliked are theirs alone', () => spy(last => {
  const [a, b] = cats.movie.filter(x => x.g.includes('Comedy'));
  const local = store({ 'whatcha-v2': JSON.stringify({ movie: { seen: { [id(a)]: 1, [id(b)]: 1 }, loved: { [id(a)]: 1 }, disliked: { [id(b)]: 1 } } }) });
  for (const n of [2, 3]) {
    const f = answer(make({ local }), 'movie', 'Comedy', n);
    assert.deepEqual(last.o.people[0].loved, [a]); assert.deepEqual(last.o.people[0].disliked, [b]);
    for (const p of last.o.people.slice(1)) { assert.deepEqual(p.loved, []); assert.ok(!(p.disliked || []).length); }
    assert.ok(last.o.seen.has(a.i) && last.o.seen.has(b.i));
    assert.ok(Views.like(f, 0).includes('You first: which feels closest?'));
    assert.ok(Views.like(f, 1).includes('Person 2, which feels closest?'));
  }
  assert.ok(Views.like(films(make()), 0).includes('>Which feels closest?<'));
}));

test('in a group, the sequel line does not say "you" of one person\'s loved film', () => {
  const f = make(); f.setPeople(2);
  for (const who of [0, 1]) f.importRows(rows(['The Godfather']), who);
  answer(f, 'movie', 'Crime', 2);
  assert.match(f.S.picks[0].why, /^One of you loved The Godfather\. This is the next one\.$/);
});

test('ratings made in a group hold for that group only, and count for everyone in it', () => {
  for (const kind of ['movie', 'tv']) for (const n of [2, 3]) for (const [how, key] of [['loved', 'loved'], ['no', kind === 'tv' ? 'dropped' : 'disliked'], ['fine', null]]) spy(last => {
    const now = clock(), local = store(), session = store(), at = `${kind} ${n} ${how}`;
    const genre = kind === 'tv' ? 'Crime' : 'Comedy', f = answer(make({ local, session, now }), kind, genre, n);
    const item = f.pick(f.S.picks[0]).item;
    f.rate(f.S.picks[0].role, how);
    assert.equal(local.data['whatcha-v2'], undefined, at);
    const held = g => {
      answer(g, kind, genre, n);
      assert.ok(last.o.seen.has(item.i), at);
      for (const p of last.o.people) if (key) assert.ok(p[key].includes(item), at);
      assert.ok(!titles(g).includes(item.t), at);
    };
    held(f);
    f.restart(); held(f);
    held(make({ local, session, now }));
    const over = g => { answer(g, kind, genre, g.S.n); assert.ok(!last.o.seen.has(item.i), at); for (const p of last.o.people) assert.ok(!key || !(p[key] || []).includes(item), at); };
    over(answer(make({ local, now }), kind, genre, n)); // a new visit
    const copy = () => store({ ...session.data });
    now.add(12 * HOUR); over(make({ local, session: copy(), now })); now.add(-12 * HOUR);
    f.setPeople(1); over(f);
    f.setPeople(n); over(f);
  });
});

test('one person\'s ratings are saved as before, and survive a group', () => {
  const local = store(), f = films(make({ local })), item = f.pick(f.S.picks[0]).item;
  f.rate('safe', 'loved'); f.setPeople(2); f.setPeople(1);
  assert.equal(JSON.parse(local.data['whatcha-v2']).movie.loved[id(item)], 1);
});

test('the group "Any good?" page says it is only for tonight', () => {
  const f = films(make()); f.S.asking = 'safe';
  assert.doesNotMatch(Views.picks(f), /tonight/);
  f.setPeople(2); f.setLike(0, 0); f.setLike(1, 1); f.S.asking = 'safe';
  assert.match(Views.picks(f), /<p class="tonight">Only for tonight\.<\/p>/);
});

test('the history sheet asks whose it is only when there is a group', () => {
  const f = make();
  assert.doesNotMatch(Views.history(f), /data-whose|Whose/);
  f.setPeople(2);
  assert.match(Views.history(f), /Whose is it\?.*data-whose="0" aria-pressed="true">Mine<.*data-whose="1" aria-pressed="false">Person 2</s);
  assert.doesNotMatch(Views.history(f), /Person 3/);
  f.setPeople(3); assert.match(Views.history(f), /data-whose="2" aria-pressed="false">Person 3</);
  assert.ok(Views.history(f).indexOf('Whose is it?') < Views.history(f).indexOf('type="file"'));
});

test('a guest\'s history is used for that guest only, saved nowhere, and gone with the group', () => {
  for (const n of [2, 3]) for (let who = 1; who < n; who++) spy(last => {
    const now = clock(), local = store(), session = store(), f = answer(make({ local, session, now }), 'movie', 'Comedy', n);
    const had = titles(f)[0];
    f.importRows(rows([had], ['Heat', 2], ['Breaking Bad']), who);
    assert.equal(local.data['whatcha-v2'], undefined);
    assert.deepEqual(f.films(), { loved: [], seen: [], disliked: [] });
    assert.equal(f.note(), `Person ${who + 1}'s IMDb file: I know 2 of 2 films and 1 of 1 show. Nothing is saved.`);
    const heat = cats.movie.find(x => x.t === 'Heat');
    answer(f, 'movie', 'Comedy', n);
    last.o.people.forEach((p, i) => {
      assert.equal((p.history || []).map(x => x.t).join(), i === who ? had : '', `person ${i}`);
      assert.equal((p.disliked || []).includes(heat), i === who);
      assert.equal(p.told, i === who ? 2 : 0);
    });
    assert.ok(last.o.seen.has(heat.i)); assert.ok(!titles(f).includes(had));
    const clean = g => { for (const p of last.o.people) { assert.ok(!(p.history || []).length); assert.ok(!(p.disliked || []).length); } assert.ok(!last.o.seen.has(heat.i)); assert.equal(g.note(), ''); };
    const kept = answer(make({ local, session, now }), 'movie', 'Comedy', n); assert.ok(last.o.seen.has(heat.i)); kept.restart(); answer(kept, 'movie', 'Comedy', n); assert.ok(last.o.seen.has(heat.i));
    now.add(12 * HOUR);
    const late = make({ local, session: store({ ...session.data }), now }); answer(late, 'movie', 'Comedy', n); clean(late);
    now.add(-12 * HOUR);
    for (const other of [1, 2, 3].filter(x => x !== n)) { f.importRows(rows([had], ['Heat', 2]), who); answer(f, 'movie', 'Comedy', other); clean(f); answer(f, 'movie', 'Comedy', n); clean(f); }
  });
});

test('a guest file never lands on the owner, and "Picking for a friend" still uses the owner\'s films', () => {
  const local = store(), f = films(make({ local }));
  f.importRows(rows(['Heat']), 1); // nobody else is here
  assert.deepEqual(f.films().loved, []); assert.equal(local.data['whatcha-v2'], undefined);
  const mine = ['Superbad', 'Booksmart', 'Hot Fuzz', 'Groundhog Day', 'Coco', 'Heat', 'The Godfather', 'Get Out', 'Scream', 'WALL-E'];
  f.importRows(rows(...mine.map(x => [x])));
  answer(f, 'movie', 'Comedy', 2); f.importRows(rows(['Superbad'], ['Coco']), 1); assert.ok(f.canShelf());
  f.setShelf(true);
  for (const t of titles(f).filter(Boolean)) { assert.ok(mine.includes(t), t); assert.notEqual(t, 'Superbad'); }
  f.importRows(rows(['Heat']), 0); assert.match(f.note(), /^Your IMDb file: I know that title\.$/);
});

test('shows a guest has seen don\'t decide the time examples', () => {
  const f = make(); f.setPeople(2); f.setKind('tv'); f.setGenre('Horror');
  const short = cats.tv.filter(s => s.g.includes('Horror') && TV.fits(s, 'weekend'));
  f.importRows(rows(...short.map(s => [s.t])), 1);
  assert.ok(!f.times().some(t => t.id === 'weekend'));
});

/* Made by the flow.js in the commit before these changes: a film visit with a swap and a rating, and a group of two on shows. */
const BEFORE = {
  film: {
    local: { 'whatcha-v2': '{"movie":{"seen":{"Parasite|2019":1},"loved":{"Parasite|2019":1},"disliked":{}},"tv":{"seen":{},"loved":{},"disliked":{}}}' },
    session: { 'whatcha-now': '{"kind":"movie","n":1,"genre":"Comedy","budget":null,"ending":false,"likes":[[0,2]],"seed":0,"skip":[21,39],"picks":[{"role":"safe","i":28,"why":"Funny and stylish, like Game Night."},{"role":"bridge","i":16,"why":"Not comedy, but satirical and scary in the way Scream is."},{"role":"dare","i":15,"why":"Funny like Game Night, but deadpan and silly. Worth the gamble."}],"tab":0,"asking":null,"shelf":false,"history":{"movie":{"loved":[],"disliked":[]},"tv":{"loved":[],"disliked":[]}},"note":""}' }
  },
  group: {
    local: { 'whatcha-v2': '{"movie":{"seen":{},"loved":{},"disliked":{}},"tv":{"seen":{"Death Note|2006":1},"loved":{},"disliked":{"Death Note|2006":1}}}' },
    session: { 'whatcha-now': '{"kind":"tv","n":2,"genre":"Crime","budget":"weeks","ending":false,"likes":[[0,0],[0,1]],"seed":0,"skip":[16,56],"picks":[{"role":"start","i":81,"why":"Action-packed and violent, like Banshee."},{"role":"bridge","i":40,"why":"Not crime, but stylish and dark, like Hannibal."},{"role":"quick","i":74,"why":"Stylish and atmospheric, like Hannibal."}],"tab":0,"asking":null,"shelf":false,"history":{"movie":{"loved":[],"disliked":[]},"tv":{"loved":[],"disliked":[]}},"note":""}' }
  }
};

test('visits and marks saved by the version before still load', () => {
  for (const [name, saved, swapped, rated] of [['film', BEFORE.film, 'Hot Fuzz', 'Parasite'], ['group', BEFORE.group, 'Barry', 'Death Note']]) {
    const local = store({ ...saved.local }), was = JSON.parse(saved.session['whatcha-now']);
    const f = make({ local, session: store({ ...saved.session }) });
    assert.deepEqual([f.S.kind, f.S.n, f.S.genre, f.S.likes], [was.kind, was.n, was.genre, was.likes], name);
    assert.deepEqual(f.S.picks, was.picks, name); assert.equal(f.reach('picks'), 'picks');
    /* What was swapped before now stays away too. */
    assert.ok(Object.keys(JSON.parse(local.data['whatcha-swaps'])[was.kind]).some(k => k.startsWith(swapped + '|')), name);
    f.restart(); f.setGenre(was.genre); if (f.isTV()) f.setTime(was.budget); was.likes.forEach((l, p) => f.setLike(p, l[1]));
    assert.ok(!titles(f).includes(swapped) && !titles(f).includes(rated), name);
    assert.equal(local.data['whatcha-v2'], saved.local['whatcha-v2']);
  }
});

/* ---------- Niches ---------- */
test('a genre with niches asks for one', () => {
  const f = make(); f.setGenre('Thriller');
  assert.equal(f.next('genre'), 'niche'); assert.equal(f.reach('picks'), 'niche');
  f.setNiche('twisty'); assert.equal(f.reach('picks'), 'like0'); assert.equal(f.prev('like0'), 'niche');
  for (const g of f.kinds()) assert.ok(g.films.every(x => E.inNiche(x, 'twisty')));
  f.setNiche('silly'); assert.equal(f.S.niche, null);
  f.setGenre('Fantasy'); assert.equal(f.S.niche, undefined); assert.equal(f.next('genre'), 'like0'); assert.equal(f.reach('niche'), 'genre');
  f.setGenre(null); assert.equal(f.next('genre'), 'like0');
});

test('picks stay in the niche or say so', () => {
  let widened = 0;
  for (const kind of ['movie', 'tv']) {
    const probe = make(); probe.setKind(kind);
    for (const genre of probe.genres()) {
      probe.setGenre(genre);
      for (const niche of probe.niches()) for (const budget of kind === 'tv' ? ['weekend', 'weeks', 'long', 'any'] : [null]) for (const n of [1, 2]) for (let g = 0; g < 3; g++) {
        const f = make(); f.setKind(kind); f.setPeople(n); f.setGenre(genre); f.setNiche(niche); if (kind === 'tv') f.setTime(budget);
        if (!f.kinds()[g]) continue;
        for (let p = 0; p < n; p++) f.setLike(p, (g + p) % f.kinds().length);
        const check = at => {
          const shown = titles(f).filter(Boolean);
          assert.equal(new Set(shown).size, shown.length, at + ' ' + shown);
          const filled = f.S.picks.map(p => ({ ...f.pick(p), role: p.role })).filter(x => x.item);
          for (const { item, why, role } of filled) {
            if (role === 'bridge') continue;
            const less = /^Less /.test(why);
            assert.equal(less, !E.inNiche(item, niche), `${at} ${role} ${item.t}: ${why}`);
            if (!less) continue;
            widened++;
            const rest = [...f.list()].sort((a, b) => b.t.length - a.t.length).reduce((s, x) => s.split(E.name(x)).join('_').split(x.t).join('_'), why.slice(`Less ${niche}.`.length));
            assert.doesNotMatch(rest, new RegExp('\\b' + niche + '\\b', 'i'), `${at} ${role} ${item.t}: ${why}`);
          }
          return filled;
        };
        const at = [kind, genre, niche, budget, n, 'group ' + g].join(' ');
        /* As first filled, the wider genre never brings in a second film of a series either. */
        const first = check(at).map(x => x.item);
        for (const a of first) if (a.s && !E.inNiche(a, niche)) assert.equal(first.filter(b => b.s === a.s).length, 1, at + ' ' + a.s);
        for (let s = 0; s < 2; s++) { f.swap(f.S.picks[0].role); check(at + ' swap ' + s); }
      }
    }
  }
  assert.ok(widened);
});

test('every title in the niche already seen', () => {
  const seen = cats.movie.filter(x => x.g.includes('Thriller') && E.inNiche(x, 'twisty'));
  const f = make({ local: store({ 'whatcha-v2': JSON.stringify(movieMarks(seen)) }) });
  f.setGenre('Thriller'); f.setNiche('twisty'); f.setLike(0, 0);
  const { item, why } = f.pick(f.S.picks[0]);
  assert.ok(item.g.includes('Thriller') && !E.inNiche(item, 'twisty'), item.t);
  assert.match(why, /^Less twisty than you asked\. /);
  /* The friend shelf widens too, before anything else gives up. */
  const g = make(); g.importRows(rows(...['Superbad', 'Hot Fuzz', 'Zodiac'].map(t => [t])));
  g.setShelf(true); g.setGenre('Thriller'); g.setNiche('twisty'); g.setLike(0, 0);
  assert.equal(g.pick(g.S.picks[0]).item.t, 'Zodiac'); assert.match(g.pick(g.S.picks[0]).why, /^Less twisty than you asked\./);
});

test('a visit from before niches keeps its picks', () => {
  const session = store(), a = films(make({ session }), 'Thriller', 0);
  const old = JSON.parse(session.data['whatcha-now']); delete old.niche;
  const b = make({ session: store({ 'whatcha-now': JSON.stringify(old) }) });
  assert.equal(b.S.niche, null); assert.equal(b.reach('picks'), 'picks'); assert.deepEqual(b.S.picks, a.S.picks);
});

test('a saved niche is kept only while it is on offer, and a new start forgets it', () => {
  const session = store(), a = make({ session });
  a.setGenre('Thriller'); a.setNiche('twisty');
  assert.equal(make({ session }).S.niche, 'twisty');
  const good = JSON.parse(session.data['whatcha-now']);
  for (const bad of [{ niche: 'silly' }, { niche: 5 }, { genre: 'Fantasy' }]) {
    const f = make({ session: store({ 'whatcha-now': JSON.stringify({ ...good, ...bad }) }) });
    assert.equal(f.S.genre, undefined, JSON.stringify(bad)); assert.equal(f.S.niche, undefined);
  }
  a.restart(); assert.equal(a.S.niche, undefined);
  a.setGenre('Thriller'); a.setNiche('twisty'); a.setKind('tv'); assert.equal(a.S.niche, undefined);
});

test('films and shows use the same three names, whatever the time', () => {
  for (const budget of ['weekend', 'weeks', 'long', 'any']) {
    const f = make(); f.setKind('tv'); f.setGenre('Crime'); f.setTime(budget); f.setLike(0, 0);
    assert.deepEqual(f.S.picks.map(p => f.pick(p).label), ['Your Vibe', 'Switch It Up', 'Hear Me Out'], budget);
  }
});

/* ---------- Titles the app doesn't know yet ---------- */
const WAITING = 'whatcha-waiting';
/* The same films with more on the end, as after a longer list. Ids are what say a list can be trusted with a row's id. */
const longer = (...more) => ({ tv: cats.tv, movie: E.prepare([...cats.movie, ...more.map(([t, y, extra]) => ({ ...cats.movie[0], t, y, k: 0.3, q: 0.6, s: undefined, ...extra }))].map((f, i) => ({ ...f, id: f.id || 'tt' + i }))) });
const file = (...list) => ({ source: 'IMDb', rows: list.map(([title, rating = 10, type = 'movie', year = 1990]) => ({ title, year, id: null, rating, type })) });
const saved = (local, key = 'whatcha-v2') => local.data[key] === undefined ? undefined : JSON.parse(local.data[key]);

test('a title the app lacks is kept, and marked by the file\'s own rule when the list has it', () => {
  const local = store();
  /* An average of 9 means only 9 and up is loved. */
  make({ local }).importRows(file(['Zed One', 10], ['Zed Two', 8], ['Zed Three', 9], ['Zed Four', 9]));
  assert.equal(saved(local).unknown, 4);
  assert.deepEqual(saved(local, WAITING), { v: 1, rows: [['Zed One', 1990, null, 10, 'movie'], ['Zed Two', 1990, null, 8, 'movie'], ['Zed Three', 1990, null, 9, 'movie'], ['Zed Four', 1990, null, 9, 'movie']] });
  make({ local, cats: longer(['Zed One', 1990], ['Zed Two', 1990]) });
  const m = saved(local);
  assert.deepEqual(m.movie.fileLoved, { 'Zed One|1990': 1 });
  assert.deepEqual(m.movie.seen, { 'Zed One|1990': 1, 'Zed Two|1990': 1 });
  assert.deepEqual(m.movie.fileRating, { 'Zed One|1990': 10, 'Zed Two|1990': 8 });
  assert.equal(m.unknown, 2);
  assert.deepEqual(saved(local, WAITING).rows.map(r => r[0]), ['Zed Three', 'Zed Four']);
  make({ local, cats: longer(['Zed Three', 1990], ['Zed Four', 1990]) });
  assert.equal(saved(local).unknown, 0); assert.equal(local.data[WAITING], undefined);
});

test('rows that are neither never wait, and a row waits only if neither list has it', () => {
  const local = store(), f = make({ local });
  f.importRows(file(['Some Episode', 9, 'none'], ['Heat', 9, null, 1995], ['Nowhere', 3, null], ['Dark', 9, 'tv', 2017], ['Lost Show', 9, 'tv']));
  assert.deepEqual(saved(local, WAITING).rows.map(r => r[0]), ['Nowhere', 'Lost Show']);
  assert.equal(saved(local).unknown, 2);
});

test('a title already marked keeps its mark, and leaves the waiting list', () => {
  const local = store({ [WAITING]: JSON.stringify({ v: 1, avg: 7, rows: [['Heat', 1995, null, 10, 'movie']] }), 'whatcha-v2': JSON.stringify({ movie: { seen: { 'Heat|1995': 1 }, disliked: { 'Heat|1995': 1 } } }) });
  make({ local, cats: longer() });
  const m = saved(local).movie;
  assert.deepEqual([m.fileLoved, m.fileRating, m.loved, m.disliked], [{}, {}, {}, { 'Heat|1995': 1 }]);
  assert.equal(local.data[WAITING], undefined);
});

test('a film list without ids never takes a waiting row that has one', () => {
  const local = store({ [WAITING]: JSON.stringify({ v: 1, avg: 7, rows: [['Heat', 1995, 'tt999', 10, 'movie']] }) });
  make({ local });
  assert.equal(local.data['whatcha-v2'], undefined); assert.equal(saved(local, WAITING).rows.length, 1);
});

test('a removed film stays removed when the list grows, and clearing wipes what waits', () => {
  const local = store(), f = make({ local });
  f.importRows(file(['Heat', 10, 'movie', 1995], ['Zed One', 10]));
  f.forget('movie', 'Heat|1995');
  assert.ok(!('Heat|1995' in saved(local).movie.fileRating));
  const grown = make({ local, cats: longer(['Zed One', 1990]) });
  assert.deepEqual(grown.films().loved.map(x => x.t), ['Zed One']); assert.deepEqual(grown.films().seen, []);
  grown.forget('movie', 'Zed One|1990');
  assert.deepEqual(make({ local, cats: longer(['Zed One', 1990]) }).films().loved, []);
  f.importRows(file(['Zed Two', 10]));
  f.forgetAll();
  assert.equal(local.data[WAITING], undefined);
  assert.deepEqual(make({ local, cats: longer(['Zed Two', 1990]) }).films().loved, []);
});

test('a hand rating replaces the file\'s rating', () => {
  const local = store(), f = make({ local });
  films(f);
  const item = f.pick(f.S.picks[0]).item;
  f.importRows(file([item.t, 7, 'movie', item.y]));
  assert.equal(saved(local).movie.fileRating[id(item)], 7);
  f.S.picks[0] = { role: 'safe', i: item.i, why: '' };
  f.rate('safe', 'loved');
  assert.ok(!(id(item) in saved(local).movie.fileRating));
});

test('a guest\'s rows are never kept', () => {
  const local = store(), f = make({ local });
  f.setPeople(2);
  f.importRows(file(['Zed One']), 1);
  assert.equal(local.data[WAITING], undefined); assert.equal(local.data['whatcha-v2'], undefined);
});

test('another tab\'s waiting rows are taken too', () => {
  const local = store(), f = make({ local, cats: longer() });
  make({ local }).importRows(file(['Zed One']));
  f.reload(); f.forget('movie', 'Nothing|1990');
  assert.equal(saved(local, WAITING).rows.length, 1);
});

test('full or blocked storage never throws, and marks come before what waits', () => {
  const full = store(), set = full.setItem;
  full.setItem = (k, v) => { if (k === WAITING) throw new Error('full'); set(k, v); };
  full.data[WAITING] = JSON.stringify({ v: 1, avg: 7, rows: [['Old', 1990, null, 10, 'movie']] });
  make({ local: full }).importRows(file(['Heat', 10, 'movie', 1995], ['Zed One']));
  assert.equal(saved(full).movie.fileLoved['Heat|1995'], 1);
  assert.equal(full.data[WAITING], undefined); // the earlier file's rows are not left behind
  /* No room for the marks while the old rows are there. */
  const tight = store({ [WAITING]: 'x'.repeat(500) }), write = tight.setItem;
  tight.setItem = (k, v) => { if (k === 'whatcha-v2' && tight.data[WAITING]) throw new Error('full'); write(k, v); };
  make({ local: tight }).importRows(file(['Heat', 10, 'movie', 1995]));
  assert.equal(saved(tight).movie.fileLoved['Heat|1995'], 1);
  const no = () => { throw new Error('blocked'); };
  for (const local of [{ getItem: no, setItem: no, removeItem: no }, null]) {
    const f = make({ local });
    assert.doesNotThrow(() => { f.importRows(file(['Zed One'])); f.forget('movie', 'Zed One|1990'); f.forgetAll(); });
  }
});

test('a damaged list of waiting rows counts as empty, row by row', () => {
  for (const bad of ['{', 'null', '[]', '{"v":2,"rows":[["Zed One",1990,null,10,"movie"]]}', '{"v":1,"rows":"Zed One"}']) {
    const local = store({ [WAITING]: bad });
    assert.deepEqual(make({ local, cats: longer(['Zed One', 1990]) }).films().seen, [], bad);
  }
  const rows = [null, 'Zed One', ['Zed One'], ['Zed One', '1990', null, 10, 'movie'], ['Zed One', 1990, 5, 10, 'movie'], ['Zed One', 1990, null, 11, 'movie'],
    ['Zed One', 1990, null, '10', 'movie'], ['Zed One', 1990, null, 10, 'none'], ['x'.repeat(301), 1990, null, 10, 'movie'], [{}, 1990, null, 10, 'movie'], ['Zed Two', 1990, null, 10, 'movie']];
  const local = store({ [WAITING]: JSON.stringify({ v: 1, avg: 'high', rows }) });
  const f = make({ local, cats: longer(['Zed One', 1990], ['Zed Two', 1990]) });
  assert.deepEqual(f.films().loved.map(x => x.t), ['Zed Two']); assert.deepEqual(f.films().seen, []);
});

test('a file\'s ratings outlast a visit, and are not in the link', () => {
  const local = store(), f = make({ local });
  f.importRows(file(['Heat', 7, 'movie', 1995]));
  const text = f.filmsText();
  make({ local }).importRows(file(), 0); // nothing to read
  local.data['whatcha-v2'] = JSON.stringify({ movie: { seen: { 'Heat|1995': 1 }, fileRating: { 'Heat|1995': 7, 'Bad|1': 'x', 'Worse|1': 99 } } });
  const next = make({ local });
  next.forget('movie', 'Nothing|1990');
  assert.deepEqual(saved(local).movie.fileRating, { 'Heat|1995': 7 });
  assert.equal(next.filmsText(), text);
});

/* ---------- The longer list, taken on between rounds ---------- */
/* The sample with 40 more well-known comedies and dramas, a new kind of film that only teaches, and ids on all of them. */
const big = () => longer(
  ...Array.from({ length: 40 }, (_, i) => [`Zed ${i}`, 1990, { g: [i % 2 ? 'Comedy' : 'Drama'], k: 0.9, q: 0.95, v: cats.movie[i % 7].v, tags: cats.movie[i % 7].tags }]),
  ['Only Teaches', 1990, { g: ['Comedy'], k: 0.9, q: 0.95, teach: true }]).movie;
const short = () => ({ movie: E.prepare(structuredClone(globalThis.SAMPLE_CATALOG)), tv: cats.tv });
const FIRST = globalThis.SAMPLE_CATALOG.length;
const zed = x => x.t.startsWith('Zed');

test('the longer list is taken at once before a genre is chosen', () => {
  const mine = short(), was = mine.movie, f = make({ cats: mine }), more = big();
  f.grow(more);
  assert.equal(f.list(), more); assert.equal(mine.movie, was); // the caller's catalog is left alone
  assert.ok(!f.full); // the longer list isn't the IMDb catalog the About sheet credits
});

test('a round never changes list halfway', () => {
  for (const [start, take] of [[f => f.setGenre('Comedy'), f => f.setGenre('Drama')], [f => films(f), f => f.setKind('tv')], [f => films(f), f => f.forgetAll()]]) {
    const f = make({ cats: short() }), more = big();
    start(f);
    const before = f.list(), groups = JSON.stringify(f.kinds().map(g => g.films.map(x => x.t)));
    f.grow(more);
    assert.equal(f.list(), before); assert.equal(JSON.stringify(f.kinds().map(g => g.films.map(x => x.t))), groups);
    take(f);
    if (f.isTV()) f.setKind('movie');
    assert.equal(f.list(), more);
  }
});

test('the next genre brings groups from the longer list', () => {
  const f = make({ cats: short() }), more = big();
  films(f);
  f.grow(more); f.setGenre('Comedy');
  assert.ok(f.kinds().some(g => g.films.some(zed)));
});

test('a show round doesn\'t hold the list back', () => {
  const f = make({ cats: short() }), more = big();
  shows(f); const picks = titles(f);
  f.grow(more);
  assert.deepEqual(titles(f), picks);
  f.setKind('movie'); assert.equal(f.list(), more);
});

test('a file or a link takes a held list first, and the round goes back to the groups', () => {
  for (const add of [f => f.importRows(file(['Zed 1', 10])), f => { const other = make({ cats: { movie: big(), tv: cats.tv } }); other.importRows(file(['Zed 1', 10])); assert.equal(f.peek(other.filmsText()).missing, 0); assert.equal(f.addFilms(other.filmsText()).added, 1); }]) {
    const f = make({ cats: short() }), more = big();
    films(f); f.grow(more);
    add(f);
    assert.equal(f.list(), more);
    assert.deepEqual([f.S.genre, f.S.likes, f.S.picks, f.S.skip], ['Comedy', [], [], []]);
    assert.equal(f.reach('picks'), 'like0');
    assert.deepEqual(f.films().loved.map(x => x.t), ['Zed 1']);
  }
});

test('an import after the list has come is matched against it, once', () => {
  const local = store(), f = make({ local, cats: short() });
  f.grow(big());
  f.importRows(file(['Zed 1'], ['Heat', 10, 'movie', 1995], ['Nowhere']));
  assert.equal(f.S.note, 'I know 2 of your 3 titles.');
  assert.deepEqual(saved(local, WAITING).rows.map(r => r[0]), ['Nowhere']);
});

test('refreshing mid-round keeps a pick from the longer list', () => {
  const session = store(), local = store(), more = big(), f = make({ session, local, cats: short() });
  assert.ok(!Flow.needsMore(session, FIRST));
  f.grow(more); films(f);
  f.S.picks[0] = { role: 'safe', i: FIRST + 1, why: 'Because.' }; f.save();
  assert.ok(Flow.needsMore(session, FIRST));
  const again = make({ session, local, cats: short(), longer: more });
  assert.equal(again.list(), more); assert.equal(again.S.picks[0].i, FIRST + 1); assert.equal(again.pick(again.S.picks[0]).item, more[FIRST + 1]);
  /* Without the list, the visit starts fresh. */
  assert.equal(make({ session, local, cats: short() }).S.genre, undefined);
});

test('the saved round says when it needs the longer list', () => {
  const round = o => store({ 'whatcha-now': JSON.stringify({ kind: 'movie', genre: 'Comedy', picks: [{ i: 3 }], skip: [4], ...o }) });
  assert.ok(!Flow.needsMore(round({}), FIRST));
  for (const o of [{ picks: [{ i: FIRST }] }, { skip: [FIRST] }, { kind: 'tv', genre: undefined, picks: [], skip: [], group: { guests: { 1: { movie: { loved: [FIRST], disliked: [], seen: [] } } } } },
    /* Its groups and niches came from the longer list, so it mustn't come back on the short one. */
    { long: true }, { long: true, genre: null }]) assert.ok(Flow.needsMore(round(o), FIRST), JSON.stringify(o));
  assert.ok(!Flow.needsMore(round({ long: true, genre: undefined }), FIRST));
  assert.ok(!Flow.needsMore(round({ kind: 'tv', picks: [{ i: 999 }], skip: [999] }), FIRST));
  for (const bad of [store(), store({ 'whatcha-now': '{' }), store({ 'whatcha-now': '{"kind":"movie","picks":3,"skip":{},"group":7}' }), null]) assert.ok(!Flow.needsMore(bad, FIRST));
});

test('the opening screen uses only the first films, and no screen offers one that only teaches', () => {
  const f = make({ cats: short(), longer: big() });
  for (let visit = 0; visit < 40; visit++) assert.ok(!zed(make({ cats: short(), longer: big(), visit }).face(null)));
  assert.ok(f.faces(null).every(x => x.i < FIRST));
  assert.ok(f.faces('Comedy').some(zed) && !f.faces('Comedy').some(x => x.teach));
  for (let day = 0; day < 60; day++) assert.ok(!make({ cats: short(), longer: big(), day }).face('Comedy').teach);
  /* A genre's poster comes from a held list too, so the tap shows the same one as the screen after it. */
  const held = make({ cats: short() }); films(held); held.grow(big());
  assert.ok(held.faces('Comedy').some(zed));
});

test('loved films that only teach are yours, but offer no shelf', () => {
  const f = make({ cats: short(), longer: big().map((x, i) => i >= FIRST && i < FIRST + 3 ? { ...x, teach: true } : x) });
  f.importRows(file(['Zed 0'], ['Zed 1'], ['Zed 2']));
  assert.equal(f.films().loved.length, 3);
  assert.ok(!f.canShelf());
});

test('every film the old app could save is in the longer list under the same name', () => {
  require('../web/load-catalog.js');
  const sample = globalThis.SAMPLE_CATALOG, scales = Buffer.alloc((sample.length) * 40, 1).toString('base64');
  const lines = sample.map(x => [x.t, x.y, 'tt1', '0', '50', '50', '', '', '', ''].join('|')).join('\n');
  const got = globalThis.Catalog.unpackMore({ v: 1, words: [], genres: ['Drama'], films: lines, scales }, sample).films;
  assert.deepEqual(got.map(id), sample.map(id));
});

test('the import says how many it knows, films and shows apart', () => {
  const said = (rows, o = {}, who = 0) => { const f = make(o); if (o.n) f.setPeople(o.n); if (o.short) f.short = true; f.importRows(file(...rows), who); return f.S.note; };
  const heat = ['Heat', 9, 'movie', 1995], dark = ['Dark', 9, 'tv', 2017], no = ['Nowhere'], lost = ['Lost Show', 9, 'tv'], game = ['A Game', 9, 'none'];
  assert.equal(said([heat, no, game]), 'I know 1 of your 2 titles.');
  assert.equal(said([heat, heat, no]), 'I know 1 of your 2 titles.');
  assert.equal(said([heat, no, dark, lost, game]), 'I know 1 of your 2 films and 1 of your 2 shows.');
  assert.equal(said([heat, dark]), 'I know 1 of your 1 film and 1 of your 1 show.');
  assert.equal(said([dark, lost]), 'I know 1 of your 2 shows.');
  assert.equal(said([heat]), 'I know that title.');
  assert.equal(said([no]), "I don't know that title yet.");
  assert.equal(said([game]), 'There are no films or shows in that file.');
  assert.equal(said([heat, no], { short: true }), "Only my short list loaded, so I know 1 of your 2 titles. I've kept the rest to try again.");
  assert.equal(said([heat, no, dark], { short: true }), "Only my short list loaded, so I know 1 of your 2 films and 1 of your 1 show. I've kept the rest to try again.");
  assert.equal(said([no], { short: true }), "Only my short list loaded, so I don't know that title yet. I've kept it to try again.");
  assert.equal(said([heat], { short: true }), 'I know that title.');
  assert.equal(said([heat, no], { n: 2 }), 'Your IMDb file: I know 1 of your 2 titles.');
  assert.equal(said([heat, no], { n: 2 }, 1), "Person 2's IMDb file: I know 1 of 2 titles. Nothing is saved.");
  assert.equal(said([heat, no], { n: 2, short: true }, 1), "Person 2's IMDb file: Only my short list loaded, so I know 1 of 2 titles. Nothing is saved.");
  /* Nothing was kept, so it doesn't say so. */
  const no2 = () => { throw new Error('blocked'); };
  assert.equal(said([heat, no], { short: true, local: { getItem: no2, setItem: no2 } }), 'Only my short list loaded, so I know 1 of your 2 titles.');
});

/* ---------- Swipe and Compare ---------- */
test('compare is a step after the picks, and changes nothing', () => {
  const session = store(), local = store(), f = films(make({ session, local }));
  assert.equal(f.prev('compare'), 'picks'); assert.equal(f.next('compare'), null);
  f.choose(2); f.S.asking = f.S.picks[2].role; f.save();
  const before = JSON.stringify(f.S), kept = JSON.stringify(local.data);
  assert.equal(f.reach('compare'), 'compare');
  assert.equal(JSON.stringify(f.S), before); assert.equal(JSON.stringify(local.data), kept);
  /* An empty place is not filled here, as it is on the picks. */
  f.S.picks[1] = { role: 'bridge', i: null, why: '' };
  assert.equal(f.reach('compare'), 'compare'); assert.equal(f.S.picks[1].i, null);
  assert.equal(f.reach('picks'), 'picks'); assert.notEqual(f.S.picks[1].i, null);
});

test('compare falls back as the picks do', () => {
  const f = make();
  assert.equal(f.reach('compare'), 'genre');
  f.setGenre('Comedy'); f.setNiche(null); assert.equal(f.reach('compare'), 'like0');
  f.setKind('tv'); f.setGenre('Crime'); f.setNiche(null); assert.equal(f.reach('compare'), 'time');
  f.setTime('weeks'); f.setLike(0, 0);
  /* Cleared picks are made by the picks screen, so that is where it goes. */
  f.setTime('long'); assert.equal(f.reach('compare'), 'picks'); assert.equal(f.S.picks.length, 3);
  f.S.picks = f.S.picks.slice(0, 2); assert.equal(f.reach('compare'), 'compare');
  f.S.picks = f.S.picks.slice(0, 1); assert.equal(f.reach('compare'), 'picks');
});

test('the chosen pick changes on its own, and comes back after a reload', () => {
  const session = store(), f = films(make({ session })), picks = JSON.stringify([f.S.picks, f.S.seed, f.S.skip]);
  assert.equal(f.choose(1), true); assert.equal(f.S.tab, 1);
  for (const bad of [1, 3, -1, 1.5, '2', undefined]) { assert.equal(f.choose(bad), false, String(bad)); assert.equal(f.S.tab, 1); }
  assert.equal(JSON.stringify([f.S.picks, f.S.seed, f.S.skip]), picks);
  const again = make({ session });
  assert.equal(again.reach('compare'), 'compare'); assert.equal(again.S.tab, 1); assert.deepEqual(again.S.picks, f.S.picks);
});

test('a show over the time asked for says so', () => {
  const f = shows(make());
  for (const p of f.S.picks) {
    const x = f.pick(p);
    if (x.item) assert.equal(x.over, TV.plan(x.item).hours > 12, x.label);
  }
  assert.equal(f.pick(f.S.picks[2]).over, true, 'the third pick is longer than a weekend on purpose');
  f.S.budget = 'any'; assert.ok(f.S.picks.every(p => f.pick(p).over === false));
  /* Shorter than the long haul asks is not over it. */
  f.S.budget = 'long'; assert.ok(f.S.picks.every(p => f.pick(p).over === false));
  assert.equal(films(make()).pick(films(make()).S.picks[0]).over, false);
});

/* ---------- Films and shows have their own averages ---------- */
/* Eight films at 7, and shows, an episode and a game at 10. Mixed, the average is over 8, so an 8 would not count. */
const mixed = () => ({ source: 'IMDb', rows: [
  ...cats.movie.slice(20, 28).map(f => ({ title: f.t, year: f.y, id: null, rating: 7, type: 'movie' })),
  ...cats.tv.slice(10, 20).map(s => ({ title: s.t, year: s.y, id: null, rating: 10, type: 'tv' })),
  ...Array.from({ length: 10 }, (_, i) => ({ title: 'Episode ' + i, year: 2000, id: null, rating: 10, type: 'none' })),
  { title: 'Heat', year: 1995, id: null, rating: 8, type: 'movie' }, { title: 'Dark', year: 2017, id: null, rating: 8, type: 'tv' }, { title: 'Zed One', year: 1990, id: null, rating: 8, type: 'movie' }
] });

test('an 8 is read against the average of its own kind, for the owner, a guest and a title found later', () => {
  const local = store(), f = make({ local });
  f.importRows(mixed());
  const m = saved(local);
  assert.ok(m.movie.fileLoved['Heat|1995']); assert.ok(!m.tv.fileLoved['Dark|2017']); // 8 is high for films here and low for shows
  assert.ok(Math.abs(m.average.movie - 7.2) < 1e-9 && m.average.tv > 9.8);
  make({ local, cats: longer(['Zed One', 1990]) });
  assert.ok(saved(local).movie.fileLoved['Zed One|1990']);
  const g = make(); g.setPeople(2); g.importRows(mixed(), 1);
  const theirs = g.S.group.guests[1];
  assert.ok(theirs.movie.loved.includes(cats.movie.find(x => x.t === 'Heat').i));
  assert.ok(!theirs.tv.loved.includes(cats.tv.find(x => x.t === 'Dark').i));
});

test('a file saved under the one average is read again from the ratings kept, and hand ratings stand', () => {
  const rating = Object.fromEntries([...cats.movie.slice(20, 28).map(f => [id(f), 7]), ['Heat|1995', 8], ['Alien|1979', 8]]);
  const old = { movie: { seen: { 'Heat|1995': 1, 'Alien|1979': 1, 'Jaws|1975': 1 }, disliked: { 'Alien|1979': 1 }, fileLoved: { 'Jaws|1975': 1 }, fileRating: rating }, tv: { seen: { 'Dark|2017': 1 }, fileLoved: { 'Dark|2017': 1 }, fileRating: { 'Dark|2017': 8, ...Object.fromEntries(cats.tv.slice(10, 20).map(s => [id(s), 10])) } } };
  const local = store({ 'whatcha-v2': JSON.stringify(old), [WAITING]: JSON.stringify({ v: 1, avg: 8.6, rows: [['Zed One', 1990, null, 8, 'movie']] }) });
  make({ local });
  const m = saved(local);
  assert.ok(m.movie.fileLoved['Heat|1995']); assert.ok(!m.tv.fileLoved['Dark|2017']);
  assert.ok(m.movie.fileLoved['Jaws|1975']); // no rating was kept for it, so it stays as it was
  assert.ok(!m.movie.fileLoved['Alien|1979'] && m.movie.disliked['Alien|1979']);
  const once = local.data['whatcha-v2'];
  make({ local }); assert.equal(local.data['whatcha-v2'], once);
  make({ local, cats: longer(['Zed One', 1990]) });
  assert.ok(saved(local).movie.fileLoved['Zed One|1990']);
});

test('a file brought in again never overrules a rating made by hand', () => {
  for (const [how, rating] of [['loved', 2], ['no', 10], ['fine', 10]]) {
    const local = store(), f = films(make({ local })), item = items(f)[0], key = id(item);
    f.rate(f.S.picks[0].role, how);
    f.importRows(file([item.t, rating, 'movie', item.y]));
    const m = saved(local).movie;
    assert.ok(!m.fileLoved[key] && !m.fileDisliked[key], how);
    assert.ok(f.films()[how === 'no' ? 'disliked' : how === 'fine' ? 'seen' : 'loved'].some(x => x.key === key), how);
    assert.equal(f.films().loved.some(x => x.key === key), how === 'loved');
    f.forget('movie', key); f.importRows(file([item.t, 10, 'movie', item.y]));
    assert.ok(saved(local).movie.fileLoved[key], 'once removed, the file may speak: ' + how);
  }
});

/* ---------- What was suggested in the last week ---------- */
const SHOWN = 'whatcha-shown', DAY = 24 * HOUR;
const recentOf = last => [...(last.o.recent || [])].sort((a, b) => a - b);
const keyed = f => f.S.picks.filter(p => p.i !== null).map(p => id(f.list()[p.i])).sort();

test('films suggested on earlier nights step aside, tonight\'s don\'t, and after seven days all is forgotten', () => spy(last => {
  const local = store(), now = clock(); let f = films(make({ local, now }));
  const first = items(f).map(x => x.i).sort((a, b) => a - b), t0 = now();
  assert.deepEqual(Object.keys(saved(local, SHOWN)).sort(), keyed(f));
  now.add(HOUR); films(f); assert.deepEqual(recentOf(last), []); // the same night
  now.add(DAY); f = films(make({ local, now })); assert.deepEqual(recentOf(last), first);
  local.data[SHOWN] = JSON.stringify(Object.fromEntries(first.map(i => [id(cats.movie[i]), [t0]])));
  now.add(5 * DAY); films(make({ local, now })); assert.deepEqual(recentOf(last), first);
  local.data[SHOWN] = JSON.stringify(Object.fromEntries(first.map(i => [id(cats.movie[i]), [t0]])));
  now.add(DAY); make({ local, now });
  assert.equal(local.data[SHOWN], undefined); // opening the app is enough to drop it
}));

test('opening the app again keeps the round, whatever was suggested', () => {
  const local = store(), session = store(), now = clock(), f = films(make({ local, session, now })), was = JSON.stringify(f.S.picks);
  f.choose(1);
  for (const gap of [0, HOUR, DAY, 6 * DAY, 20 * DAY]) {
    now.add(gap);
    const g = make({ local, session, now });
    assert.equal(g.reach('picks'), 'picks'); assert.equal(JSON.stringify(g.S.picks), was); assert.equal(g.S.tab, 1);
  }
});

test('suggestions are not ratings or swaps, and are not in the link', () => {
  const local = store(), f = make({ local }), text = f.filmsText();
  films(f);
  assert.ok(local.data[SHOWN]); assert.equal(local.data['whatcha-v2'], undefined); assert.equal(local.data['whatcha-swaps'], undefined);
  assert.equal(f.filmsText(), text); assert.deepEqual(f.films(), { loved: [], seen: [], disliked: [] });
});

test('a group, a friend\'s picks and shows neither use nor add suggestions', () => spy(last => {
  const local = store(), now = clock(); films(make({ local, now })); now.add(DAY);
  const was = local.data[SHOWN];
  for (const n of [2, 3]) {
    const f = make({ local, now }); f.setPeople(n); f.importRows(rows(['Heat']), 1);
    answer(f, 'movie', 'Comedy', n); f.swap(f.S.picks[0].role); f.rate(f.S.picks[1].role, 'loved');
    assert.deepEqual(recentOf(last), []); assert.equal(local.data[SHOWN], was); assert.equal(local.data['whatcha-v2'], undefined);
  }
  shows(make({ local, now })); assert.equal(last.o.recent, undefined); assert.equal(local.data[SHOWN], was);
  const shelf = make({ now }); shelf.importRows(rows(['Heat'], ['The Godfather'], ['Pulp Fiction'], ['Parasite'])); shelf.setShelf(true); films(shelf);
  assert.ok(!shelf.remembers);
}));

test('after a group, the owner\'s next picks are what they would have been', () => {
  const run = group => {
    const local = store(), now = clock(); films(make({ local, now })); now.add(2 * DAY);
    if (group) { const g = make({ local, now }); g.setPeople(3); g.importRows(rows(['Pulp Fiction'], ['Heat']), 1); answer(g, 'movie', 'Comedy', 3); g.rate(g.S.picks[0].role, 'loved'); g.rate(g.S.picks[1].role, 'no'); g.setPeople(1); now.add(DAY); }
    else now.add(DAY);
    return titles(films(make({ local, now }), 'Drama'));
  };
  assert.deepEqual(run(true), run(false));
});

test('clearing and removing wipe what was suggested, and the sheet says it is kept', () => {
  const local = store(), f = films(make({ local })), one = keyed(f)[0];
  assert.match(Views.links(f), /data-open="films"/); assert.match(Views.films(f, true), /suggested this week.*data-clear/s); assert.match(Views.sure(), /suggested this week/);
  f.forget('movie', one); assert.ok(!f.S.picks.some(p => p.i !== null && id(f.list()[p.i]) === one) || saved(local, SHOWN)[one]);
  f.forgetAll();
  assert.equal(local.data[SHOWN], undefined); assert.ok(!f.remembers); assert.match(Views.films(f, true), /Nothing kept yet/);
});

test('a cleared memory in one tab is cleared in the other, and damaged memory counts as none', () => {
  const local = store(), a = films(make({ local })), b = make({ local });
  assert.ok(b.remembers); a.forgetAll(); b.reshown(); assert.ok(!b.remembers);
  for (const bad of ['{', 'null', '[]', '5', '{"Heat|1995":"x"}', '{"Heat|1995":[null,"1",{}]}', '{"Heat|1995":[9e15]}']) {
    const f = make({ local: store({ [SHOWN]: bad }) });
    assert.ok(!f.remembers, bad); assert.equal(items(films(f)).filter(Boolean).length, 3);
  }
});
