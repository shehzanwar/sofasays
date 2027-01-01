const test = require('node:test'), assert = require('node:assert'), { execSync } = require('node:child_process'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
require('../web/sample-catalog.js');
const E = require('../web/engine.js'), I = require('../web/importers.js');
const films = E.prepare(globalThis.SAMPLE_CATALOG), by = t => films.find(f => f.t === t) || assert.fail('no film ' + t);
const genres = Object.keys(E.genresOf(films));
const ask = (genre, extra = {}, n = 0) => { const g = groups(genre)[n]; return E.picks(films, { genre, people: [{ group: g.center }], anchors: g.films, skip: new Set(g.films.map(f => f.i)), ...extra }); };
const groups = (genre, o) => E.groups(films, genre, o);

test('no duplicate films, and every series is numbered from 1', () => {
  assert.equal(new Set(films.map(f => f.t + f.y)).size, films.length);
  for (const s of new Set(films.map(f => f.s).filter(Boolean))) assert.ok(films.some(f => f.s === s && f.n === 1), s);
});
test('the films with sequels in the longer list have their series in the sample', () => {
  for (const [t, s] of [['Insidious', 'Insidious'], ['A Quiet Place', 'A Quiet Place'], ['Die Hard', 'Die Hard'], ['Shaun of the Dead', 'Three Flavours Cornetto trilogy'], ['Infernal Affairs', 'Infernal Affairs']]) assert.deepEqual([by(t).s, by(t).n], [s, 1], t);
});
test('every genre, group and "not sure" gives three different picks', () => {
  for (const g of [null, ...genres]) {
    const gs = groups(g); assert.equal(gs.length, 3, 'groups for ' + g);
    gs.forEach((x, n) => { assert.ok(x.films.length >= 2); const p = ask(g, {}, n); assert.deepEqual(p.map(x => x.role), ['safe', 'bridge', 'dare'], g + n); assert.equal(new Set(p.map(x => x.film.i)).size, 3); for (const y of p) assert.ok(!x.films.includes(y.film)); });
  }
});
test('asking for different ones shows different films', () => {
  for (const g of genres) { const a = groups(g), b = groups(g, { seed: 1 }); assert.ok(b.every((x, n) => x.size <= 3 || x.films.some(f => !a[n].films.includes(f)))); }
});
test('safe and dare stay in the genre, bridge leaves it', () => {
  for (const g of genres) for (let n = 0; n < 3; n++) { const [s, b, d] = ask(g, {}, n); assert.ok(s.film.g.includes(g)); assert.ok(!b.film.g.includes(g)); assert.ok(d.film.g.includes(g)); }
});
test('loving The Godfather gives Part II, and Friday the 13th gives Part 2', () => {
  for (const [a, b, g] of [['The Godfather', 'The Godfather Part II', 'Crime'], ['Friday the 13th', 'Friday the 13th Part 2', 'Horror']]) for (let n = 0; n < 3; n++) {
    const x = groups(g)[n], p = E.picks(films, { genre: g, people: [{ group: x.center, loved: [by(a)] }], seen: new Set([by(a).i]), anchors: [by(a)] });
    assert.equal(p[0].film.t, b); assert.match(p[0].why, /next one/);
  }
});
test('never offers a sequel before the first one is seen, or a film already seen', () => {
  for (const g of genres) for (let n = 0; n < 3; n++) for (const p of ask(g, {}, n)) assert.ok(!p.film.s || p.film.n === 1, p.film.t);
  const seen = new Set(films.filter(f => f.k === 1).map(f => f.i));
  for (const g of genres) for (const p of ask(g, { seen })) assert.ok(!seen.has(p.film.i));
});
test('two people: the pick suits the less happy one better than a pick made for one alone', () => {
  let better = 0, total = 0;
  for (const g of genres) { const [a, b] = groups(g), P = c => ({ group: c }), low = f => Math.min(E.dot(f.u, a.center), E.dot(f.u, b.center));
    const both = E.picks(films, { genre: g, people: [P(a.center), P(b.center)] })[0].film, one = E.picks(films, { genre: g, people: [P(a.center)] })[0].film; total++; if (low(both) >= low(one)) better++; }
  assert.equal(better, total);
});
test('shelf mode only recommends from the shelf', () => {
  const shelf = films.filter(f => f.q === 1).slice(0, 30), p = ask('Horror', { shelf }); assert.ok(p.length); for (const x of p) assert.ok(shelf.includes(x.film));
});
test('IMDb and Letterboxd CSVs', () => {
  const im = I.readCSV('Const,Your Rating,Date Rated,Title,Original Title,URL,Title Type,IMDb Rating,Runtime (mins),Year,Genres\r\ntt0068646,10,2024-01-01,The Godfather,The Godfather,u,Movie,9.2,175,1972,"Crime, Drama"\r\ntt1,3,2024-01-02,"Step Brothers",x,u,Movie,6,98,2008,Comedy\r\n');
  const m = I.match(im.rows, films); assert.equal(im.source, 'IMDb'); assert.deepEqual(m.loved.map(f => f.t), ['The Godfather']); assert.deepEqual(m.disliked.map(f => f.t), ['Step Brothers']);
  const lb = I.readCSV('Date,Name,Year,Letterboxd URI,Rating\n2024-01-01,"Dune: Part One",2021,u,4.5\n2024-01-01,Pride and Prejudice,2005,u,5\n2024-01-01,Unknown Film,2005,u,5\n');
  const l = I.match(lb.rows, films); assert.equal(l.matched, 2); assert.equal(l.loved.length, 2); assert.equal(l.total, 3);
  assert.throws(() => I.readCSV('a,b\n1,2'), /IMDb or Letterboxd/);
});
test('Letterboxd ZIP, ratings win over watched', async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'lb')); fs.writeFileSync(d + '/watched.csv', 'Date,Name,Year,Letterboxd URI\n1,Heat,1995,u\n1,Coco,2017,u\n'); fs.writeFileSync(d + '/ratings.csv', 'Date,Name,Year,Letterboxd URI,Rating\n1,Heat,1995,u,5\n');
  execSync('python3 -c "import zipfile;z=zipfile.ZipFile(\'e.zip\',\'w\',zipfile.ZIP_DEFLATED);z.write(\'watched.csv\');z.write(\'ratings.csv\');z.close()"', { cwd: d });
  const r = await I.readFile(new Blob([fs.readFileSync(d + '/e.zip')])), m = I.match(r.rows, films); assert.equal(m.matched, 2); assert.deepEqual(m.loved.map(f => f.t), ['Heat']);
});

const screens = (list, minimum = 7) => {
  const count = E.genresOf(list);
  return [null, ...Object.keys(count).filter(g => count[g] >= minimum)].flatMap(g => [0, 1, 2, 3, 4, 5].map(seed => ({ g, seed, gs: E.groups(list, g, { seed }) })));
};
test('every word in a label is a tag of every poster shown with it', () => {
  for (const { g, seed, gs } of screens(films)) for (const x of gs) for (const w of x.traits) for (const f of x.films)
    assert.ok(f.tags.some(t => t[0] === w && t[1] > 0), `${g} seed ${seed}: ${f.t} is not "${w}"`);
});
test('no label is blank, and no two on a screen say the same', () => {
  for (const { g, seed, gs } of screens(films)) {
    for (const x of gs) assert.ok(x.traits.length, `${g} seed ${seed}`);
    assert.equal(new Set(gs.map(x => [...x.traits].sort().join())).size, gs.length, `${g} seed ${seed}`);
  }
});
test('labels do not move the groups: same centres and sizes without tags, one film per series', () => {
  const bare = films.map(f => ({ ...f, tags: undefined }));
  for (const { g, seed, gs } of screens(films)) {
    E.groups(bare, g, { seed }).forEach((x, n) => { assert.deepEqual(gs[n].center, x.center); assert.equal(gs[n].size, x.size); });
    for (const x of gs) { const s = x.films.map(f => f.s).filter(Boolean); assert.equal(new Set(s).size, s.length, `${g} seed ${seed}`); }
  }
});
test('films without tags get no label, and the closest well-known posters', () => {
  const bare = films.map(f => ({ ...f, tags: undefined }));
  for (const g of [null, ...genres]) for (const x of E.groups(bare, g)) {
    assert.deepEqual(x.traits, []);
    const near = x.films.map(f => E.dot(x.center, f.u) + f.k * 0.5);
    assert.deepEqual(near, [...near].sort((a, b) => b - a));
  }
});

/* A reason with the titles taken out, since a title may use the word itself. */
const untitled = why => films.map(E.name).sort((a, b) => b.length - a.length).reduce((s, t) => s.split(t).join(''), why);
test('niches come from the tags', () => {
  const films = E.prepare(structuredClone(SAMPLE_CATALOG)); require('../web/sample-tv.js');
  const shows = E.prepare(structuredClone(SAMPLE_TV));
  assert.deepEqual(E.niches(films, 'Thriller'), ['twisty', 'dark']);
  assert.deepEqual(E.niches(films, 'Horror'), []);
  assert.deepEqual(E.niches(films, 'Fantasy'), []);
  assert.deepEqual(E.niches(films, null), []);
  assert.deepEqual(E.niches(shows, 'Comedy'), []);
  for (const all of [films, shows]) for (const g of Object.keys(E.genresOf(all))) for (const w of E.niches(all, g)) {
    const pool = all.filter(f => f.g.includes(g)), some = pool.filter(f => E.inNiche(f, w));
    assert.ok(some.length >= 9 && some.length <= pool.length * 0.6, `${g} ${w}`);
    const bands = E.groups(all, g, { niche: w });
    assert.ok(bands.length === 3 && bands.every(b => b.films.length === 3 && b.traits.length), `${g} ${w}`);
    for (const b of bands) { assert.ok(b.films.every(f => E.inNiche(f, w))); assert.ok(!b.traits.includes(w)); }
  }
});
test('picks stay in the niche, and reasons can leave a word out', () => {
  let dares = 0;
  for (const g of ['Thriller', 'Crime']) for (let n = 0; n < 3; n++) {
    for (const p of ask(g, { niche: 'dark' }, n)) if (p.role !== 'bridge') { assert.ok(E.inNiche(p.film, 'dark'), `${g} ${p.role} ${p.film.t}`); dares += p.role === 'dare'; }
  }
  assert.ok(dares);
  for (const g of [null, ...genres]) for (let n = 0; n < 3; n++) for (const p of ask(g, { without: 'dark' }, n)) assert.doesNotMatch(untitled(p.why), /\bdark\b/i);
});

/* A catalog of its own, so marking a film doesn't change the others' tests. */
const fresh = () => { const list = E.prepare(structuredClone(SAMPLE_CATALOG)); return { list, by: t => list.find(f => f.t === t) || assert.fail('no film ' + t) }; };
test('a film that only teaches is never suggested or shown, but still counts for taste and series order', () => {
  const { list, by } = fresh(), x = by('The Godfather'); x.teach = true;
  const rest = list.filter(f => f !== x);
  assert.deepEqual(E.genresOf(list), E.genresOf(rest));
  let moved = 0, next = 0;
  for (const g of [null, ...genres]) {
    assert.deepEqual(E.niches(list, g), E.niches(rest, g));
    for (let seed = 0; seed < 4; seed++) for (const b of E.groups(list, g, { seed })) {
      assert.ok(!b.films.includes(x));
      const o = { genre: g, people: [{ group: b.center }], anchors: b.films }, love = { ...o, people: [{ group: b.center, loved: [x] }], seen: new Set([x.i]), anchors: [x] };
      const before = E.picks(list, o), after = E.picks(list, love);
      for (const p of [...before, ...after, ...E.picks(list, { ...o, shelf: [x, by('Heat'), by('Coco')] })]) assert.notEqual(p.film, x);
      assert.ok(!before.some(p => p.film.t === 'The Godfather Part II'));
      moved += before.map(p => p.film.t).join() !== after.map(p => p.film.t).join();
      next += after[0]?.film.t === 'The Godfather Part II' && /next one/.test(after[0].why);
    }
  }
  assert.ok(moved && next);
});
test('a reason names an anchor that shares words before a nearer teaching film that shares none', () => {
  const film = (t, v, tags, more) => ({ t, y: 2000, g: ['Drama'], k: 0.5, q: 0.5, v, tags, ...more });
  const list = E.prepare([film('Near', [1, 0.1], [], { teach: true }), film('Far', [0.5, 1], [['warm', 2]], { teach: true }), film('Pick', [1, 0], [['warm', 2]])], false);
  const [near, far] = list, why = anchors => E.picks(list, { genre: 'Drama', people: [{ group: list[2].u }], anchors })[0].why;
  assert.equal(why([near, far]), 'Warm, like Far.');
  assert.equal(why([near]), 'The closest match to Near.');
});
test('for someone who has told us nothing, Hear Me Out takes the better of two films alike but for quality', () => {
  const film = (t, degrees, q) => ({ t, y: 2000, g: ['Drama'], k: 0.5, q, v: [Math.cos(degrees * Math.PI / 180), Math.sin(degrees * Math.PI / 180)] });
  for (const twins of [[film('Good', 50, 0.8), film('Better', 50, 0.95)], [film('Better', 50, 0.95), film('Good', 50, 0.8)]]) {
    const list = E.prepare([{ ...film('Top', 0, 1), k: 1 }, ...[0, 10, 20, 30, 70, 80, 90].map(d => film('Other ' + d, d, 0.5)), ...twins], false); // Top is the safe pick
    const dare = E.picks(list, { genre: 'Drama', people: [{ group: Float32Array.of(1, 0) }] }).find(p => p.role === 'dare');
    assert.equal(dare.film.t, 'Better');
  }
});
/* Dramas all close to one taste, unless given an angle. */
const drama = (t, k, q, { degrees = 0, ...more } = {}) => ({ t, y: 2000, g: ['Drama'], k, q, v: [Math.cos(degrees * Math.PI / 180), Math.sin(degrees * Math.PI / 180)], ...more });
const chosen = (list, told) => Object.fromEntries(E.picks(E.prepare(list, false), { genre: 'Drama', people: [{ group: Float32Array.of(1, 0), told }] }).map(p => [p.role, p.film.t]));
const others = () => [20, 25, 30, 35, 40].map(d => drama('Other ' + d, 0.2, 0.3, { degrees: d }));
test('a much better known, better film is the safe pick over a closer match', () => {
  assert.equal(chosen([drama('Close', 0.2, 0.4), drama('Famous', 1, 1, { degrees: 80 }), ...others()]).safe, 'Famous');
});
test('of two films alike but for how well they match, the closer is the safe pick', () => {
  assert.equal(chosen([drama('Far', 0.6, 0.6, { degrees: 60 }), drama('Near', 0.6, 0.6), ...others()]).safe, 'Near');
});
test('films are ordered by their rank where they have one, and pass the mark for Hear Me Out by their quality', () => {
  assert.equal(chosen([drama('Guess', 0.6, 1, { r: 0.7 }), drama('Sure', 0.6, 0.9)]).safe, 'Sure');
  /* Below the mark on q, a high rank doesn't let a film in. */
  assert.equal(chosen([drama('First', 1, 1), drama('Under', 1, 0.7, { r: 0.99 }), drama('Passes', 0.6, 0.8, { r: 0.76 })]).dare, 'Passes');
  assert.equal(chosen([drama('First', 1, 1), drama('Lower', 0.6, 0.95, { r: 0.8 }), drama('Higher', 0.6, 0.8, { r: 0.9 })]).dare, 'Higher');
});
test('Hear Me Out asks for some fame at first, less as people tell us films, and drops it if nothing has it', () => {
  const list = () => [drama('First', 1, 1), drama('Obscure', 0.4, 0.95), drama('Known', 0.6, 0.8)];
  assert.equal(chosen(list()).dare, 'Known');       // nothing told: at least .5
  assert.equal(chosen(list(), 2).dare, 'Known');    // .45
  assert.equal(chosen(list(), 10).dare, 'Obscure'); // .25
  assert.equal(chosen(list(), 40).dare, 'Obscure');
  assert.equal(chosen([drama('First', 1, 1), drama('Obscure', 0.2, 0.95)]).dare, 'Obscure');
});
test('a role with only one film to choose from still fills', () => {
  const got = chosen([drama('Only', 0.5, 0.9, { degrees: 30 }), { ...drama('Elsewhere', 0.5, 0.9), g: ['Comedy'] }]);
  assert.deepEqual(got, { safe: 'Only', bridge: 'Elsewhere' });
});
test('with nothing marked to teach, the sample gives the same groups and picks, for every genre', () => {
  const seen = [null, ...genres].map(g => [g, groups(g).map((x, n) => [x.films.map(f => f.t), x.traits, ask(g, {}, n).map(p => [p.role, p.film.t, p.why])])]);
  assert.equal(require('node:crypto').createHash('sha1').update(JSON.stringify(seen)).digest('hex'), '19ffa9cadca587d89b2857c870b204d4b6932074');
});

const imdb = (...rows) => I.readCSV(['Const,Your Rating,Title,Title Type,Year', ...rows].join('\n')).rows;
test('a row says whether it is a film, a show or neither', () => {
  const types = ['Movie', 'TV Movie', 'Short', 'tvShort', 'Video', 'TV Special', 'TV Series', 'TV Mini Series', 'tvMiniSeries', 'TV Episode', 'Video Game', 'Podcast Series', ''];
  assert.deepEqual(imdb(...types.map((t, i) => `tt${i},8,Heat,${t},1995`)).map(r => r.type),
    ['movie', 'movie', 'movie', 'movie', 'movie', 'movie', 'tv', 'tv', 'tv', 'none', 'none', 'none', null]);
  assert.equal(I.readCSV('Const,Title,Year\ntt1,Heat,1995').rows[0].type, null);
  assert.equal(I.readCSV('Name,Year\nHeat,1995').rows[0].type, 'movie');
});
test('a show, an episode and a game named like a film match no film, and a show matches no Letterboxd row', () => {
  const rows = imdb('tt1,9,Heat,TV Series,1995', 'tt2,9,Coco,TV Episode,2017', 'tt3,9,Scream,Video Game,1996');
  const m = I.match(rows, films, 'movie');
  assert.equal(m.matched, 0); assert.deepEqual(m.seen, []);
  assert.deepEqual(m.rest.map(r => r.title), ['Coco', 'Scream']); // the show is for the TV list
  assert.deepEqual(I.match(rows, films, 'tv').rest.map(r => r.title), ['Coco', 'Scream']);
  assert.equal(I.match(rows, films, 'tv').matched, 1);
  const lb = I.match(I.readCSV('Name,Year\nHeat,1995').rows, films, 'tv'); assert.equal(lb.matched, 0); assert.deepEqual(lb.rest, []);
  assert.equal(I.match(imdb('tt4,9,Heat,,1995'), films, 'tv').matched, 1);
});
test('a row with an id never takes a film with another id, and one without still matches by name within a year', () => {
  const list = [{ t: 'Dracula', y: 1931, id: 'tt0021814' }, { t: 'Dracula', y: 1931, id: 'tt0021815' }];
  const got = row => I.match(imdb(row), list, 'movie').seen;
  assert.deepEqual(got('tt0021815,9,Dracula,Movie,1931'), [list[1]]);
  const none = I.match(imdb('tt999,9,Dracula,Movie,1931'), list, 'movie'); assert.equal(none.matched, 0); assert.equal(none.rest.length, 1);
  assert.deepEqual(I.match(imdb('tt999,9,Dracula,Movie,1931'), list).seen, []);
  const bare = [{ t: 'Heat', y: 1996 }, { t: 'Heat', y: 1995 }];
  assert.deepEqual(I.match(imdb('tt999,9,Heat,Movie,1995'), bare, 'movie').seen, [bare[1]]); // the exact year first
  assert.deepEqual(I.match(I.readCSV('Name,Year\nHeat,1997').rows, bare, 'movie').seen, [bare[0]]);
  assert.equal(I.match(I.readCSV('Name,Year\nHeat,1998').rows, bare, 'movie').matched, 0);
});

const C = require('../web/load-catalog.js'), sample = globalThis.SAMPLE_CATALOG;
const scales = n => Int8Array.from({ length: n * 40 }, (_, i) => i % 40 ? 1 : Math.floor(i / 40) % 100 - 50);
const line = (t, y, o = {}) => [t, y, o.id ?? '', o.g ?? '0', o.fame ?? '40', o.q ?? '70', o.words ?? '', o.series ?? '', o.poster ?? '', o.score ?? ''].join('|');
const longer = (...extra) => {
  const lines = [...sample.map((f, i) => line(f.t, f.y, { id: 'tt' + i, g: '1', fame: '1', q: '1', poster: '/own.jpg', score: '1.0' })), ...extra];
  return { v: 1, words: ['scary', 'warm'], genres: ['Horror', 'Comedy'], films: lines.join('\n'), scales: Buffer.from(scales(lines.length).buffer).toString('base64') };
};
test('the longer list keeps the sample films where they are and adds the rest', () => {
  const before = structuredClone(sample);
  const { films: all, posters, scores } = C.unpackMore(longer(
    line('New One', 2024, { id: 'tt900', g: '01', fame: '40', q: '75', words: '0312', series: 'new:2', poster: '/abc.jpg', score: '7.8' }),
    line('Teacher', 1960, { fame: '', q: '' })), sample);
  assert.deepEqual(sample, before);
  assert.equal(all.length, sample.length + 2);
  sample.forEach((f, i) => {
    const x = all[i]; assert.notEqual(x, f);
    for (const key of ['t', 'y', 'g', 'k', 'q', 'tags', 's', 'n']) assert.deepEqual(x[key], f[key], `${f.t} ${key}`);
    assert.equal(x.i, i); assert.equal(x.id, 'tt' + i); assert.ok(!x.teach);
    assert.ok(x.v instanceof Float32Array); assert.equal(x.v.length, 40); assert.equal(x.v[0], i % 100 - 50); assert.equal(x.v[39], 1);
  });
  const [n, t] = all.slice(sample.length), at = sample.length;
  assert.deepEqual({ ...n, v: n.v[0] }, { i: at, t: 'New One', y: 2024, g: ['Horror', 'Comedy'], k: 0.4, q: 0.75, v: at % 100 - 50, tags: [['scary', 3], ['warm', 2]], id: 'tt900', s: 'new', n: 2, teach: false });
  assert.equal(t.teach, true); assert.equal(t.k, 0); assert.equal(t.q, 0); assert.equal(t.id, null); assert.ok(!('s' in t));
  assert.deepEqual(posters, { 'New One|2024': '/abc.jpg' }); assert.deepEqual(scores, { 'New One|2024': 7.8 });
  assert.ok(all.every(f => !('poster' in f) && !('score' in f)));
});
test('a longer list that does not fit the sample or itself is refused', () => {
  const refused = more => assert.throws(() => C.unpackMore(more, sample), /longer film list/);
  const good = longer(line('New One', 2024)), change = (from, to) => ({ ...good, films: good.films.replace(from, to) });
  C.unpackMore(good, sample);
  /* A film that only teaches may have no genre. */
  assert.deepEqual(C.unpackMore(longer(line('X', 2000, { g: '', fame: '', q: '' })), sample).films.at(-1).g, []);
  refused(change('Friday the 13th|1980', 'Friday the 14th|1980'));
  refused(change('Halloween|1978', 'Halloween|1979'));
  refused({ ...good, v: 2 });
  refused({ ...good, scales: good.scales.slice(0, -8) });
  refused({ ...longer(), films: longer().films.split('\n').slice(0, -1).join('\n') });
  for (const bad of [line('A|B', 2000), 'Cut|2000|tt1', line('', 2000), line('X', ''), line('X', 2000, { g: '9' }), line('X', 2000, { g: '' }), line('X', 2000, { words: '9' }), line('X', 2000, { words: '03x1' }), line('X', 2000, { fame: 'lots' }), line('X', 2000, { q: '101' }), line('X', 2000, { series: 'x' }), line('X', 2000, { score: 'good' })])
    refused(longer(bad));
});

test('a guessed quality, marked ~, keeps its mark for q and is ordered by its narrower spread', () => {
  const list = { ...longer(line('Guess', 2024, { q: '130~' }), line('Sure', 2024, { q: '88' })), guess: { mid: 0.5, spread: 0.6 } };
  const [guess, sure] = C.unpackMore(list, sample).films.slice(sample.length);
  assert.equal(guess.q, 1); assert.equal(guess.r, 0.98);
  assert.equal(sure.q, 0.88); assert.ok(!('r' in sure));
  assert.throws(() => C.unpackMore({ ...list, guess: undefined }, sample), /longer film list/);
  for (const q of ['~', '8~8', '-1~']) assert.throws(() => C.unpackMore({ ...list, films: list.films.replace('130~', q) }, sample), /longer film list/);
});

/* An example poster to compare with, and films to choose from. The angle is how far each is from the taste. */
const said = (films, { genre = 'Thriller', ...more } = {}) => {
  const list = E.prepare(films.map(([t, degrees, o = {}]) => ({ t, y: 2000, g: [o.g || 'Thriller'], k: 0.5, q: 0.5, tags: [], ...o, v: [Math.cos(degrees * Math.PI / 180), Math.sin(degrees * Math.PI / 180)] })), false);
  const anchors = list.filter(f => f.t.startsWith('Poster'));
  const got = E.picks(list, { genre, people: [{ group: Float32Array.of(1, 0) }], anchors, skip: new Set(anchors.map(f => f.i)), ...more });
  return Object.fromEntries(got.filter(p => p.role !== 'dare').map(p => [p.role, `${p.film.t}: ${p.why}`]));
};
const warm = [['warm', 3]], grim = [['grim', 3]], famous = { k: 0.9, q: 0.9 }, comedy = { g: 'Comedy' };

test('Your Vibe and Switch It Up take a film they can give a true word for, over a better one they cannot', () => {
  const got = said([['Poster', 0, { tags: warm }],
    ['Better', 5, famous], ['Shares', 30, { tags: warm }], ['Other', 5, { ...comedy, ...famous }], ['Kin', 30, { ...comedy, tags: warm }]]);
  assert.deepEqual(got, { safe: 'Shares: Warm, like Poster.', bridge: 'Kin: Not a thriller, but warm in the way Poster is.' });
});
test('the poster named is the nearest one that shares a word', () => {
  const got = said([['Poster Near', 0, { tags: grim }], ['Poster Far', 80, { tags: warm }], ['Pick', 5, { tags: warm }]]);
  assert.equal(got.safe, 'Pick: Warm, like Poster Far.');
});
test('a word the reasons must not use is no shared word', () => {
  const got = said([['Poster', 0, { tags: warm }], ['Better', 5, famous], ['Shares', 30, { tags: warm }], ['Nearest', 1]], { without: 'warm' });
  assert.equal(got.safe, 'Better: One of the best loved in thrillers.');
});
test('with no shared word, a well-known good film is called one of the best loved, and any other a good one', () => {
  /* Nearest is the poster's closest match, so none of the picks may claim to be. */
  const nearest = [['Poster', 0, { tags: warm }], ['Nearest', 1, { k: 0.1, q: 0.1 }], ['Nearest comedy', 1, { ...comedy, k: 0.1, q: 0.1 }]];
  assert.deepEqual(said([...nearest, ['Loved', 40, famous], ['Loved comedy', 40, { ...comedy, ...famous }]]),
    { safe: 'Loved: One of the best loved in thrillers.', bridge: 'Loved comedy: Not a thriller, but one of the best loved films here.' });
  assert.deepEqual(said([...nearest, ['Fair', 40, { k: 0.9, q: 0.7 }], ['Fair comedy', 40, { ...comedy, k: 0.7, q: 0.9 }]]),
    { safe: 'Fair: A good one for tonight.', bridge: 'Fair comedy: Not a thriller, but a good one for tonight.' });
  const any = said([...nearest.map(([t, d, o]) => [t, d, { ...o, g: t === 'Nearest comedy' ? 'Comedy' : 'Thriller' }]), ['Loved', 40, famous], ['Loved comedy', 40, { ...comedy, ...famous }]], { genre: null });
  assert.equal(any.safe, 'Loved: One of the best loved films here.');
});
test('a film is called the closest match only where it is the nearest one on offer', () => {
  const got = said([['Poster', 0, { tags: warm }], ['Only', 40], ['Only comedy', 40, comedy]]);
  assert.deepEqual(got, { safe: 'Only: The closest match to Poster.', bridge: 'Only comedy: Not a thriller, but the closest match to Poster.' });
});
test('the next film of a series they loved needs no shared word', () => {
  const list = E.prepare([{ t: 'One', y: 2000, g: ['Thriller'], k: 0.5, q: 0.5, s: 'x', n: 1, tags: [], v: [1, 0] }, { t: 'Two', y: 2001, g: ['Thriller'], k: 0.5, q: 0.5, s: 'x', n: 2, tags: [], v: [0, 1] },
    { t: 'Poster', y: 2000, g: ['Thriller'], k: 0.5, q: 0.5, tags: warm, v: [1, 0] }, { t: 'Shares', y: 2000, g: ['Thriller'], k: 0.9, q: 0.9, tags: warm, v: [1, 0] }], false);
  const [one, , poster] = list, safe = E.picks(list, { genre: 'Thriller', people: [{ group: poster.u, loved: [one] }], seen: new Set([one.i]), anchors: [poster], skip: new Set([poster.i]) })[0];
  assert.equal(`${safe.film.t}: ${safe.why}`, 'Two: You loved One. This is the next one.');
});

/* A page that only knows how to take a script tag. */
const page = () => { const added = []; return { added, createElement: tag => ({ tag }), head: { appendChild: s => added.push(s) } }; };
test('the longer list is fetched with a script tag, or given up on', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let doc = page(), got = C.more(doc);
  assert.equal(doc.added[0].tag, 'script'); assert.equal(doc.added[0].src, 'more-films.js');
  globalThis.MORE_FILMS = { v: 1 }; doc.added[0].onload();
  assert.deepEqual(await got, { v: 1 });
  delete globalThis.MORE_FILMS;
  doc = page(); got = C.more(doc); doc.added[0].onload(); assert.equal(await got, null);
  doc = page(); got = C.more(doc); doc.added[0].onerror(); assert.equal(await got, null);
  doc = page(); got = C.more(doc); let done = false; got.then(() => done = true);
  t.mock.timers.tick(19999); await null; assert.equal(done, false);
  t.mock.timers.tick(1); assert.equal(await got, null);
});

test('the longer list can be read and prepared a piece at a time, with the same result', () => {
  require('../web/sample-catalog.js'); require('../web/more-films.js');
  const sample = globalThis.SAMPLE_CATALOG, more = globalThis.MORE_FILMS;
  const walk = steps => { let pieces = 0; for (;;) { const r = steps.next(); if (r.done) return { value: r.value, pieces }; pieces++; } };
  const whole = C.unpackMore(more, sample), { value, pieces } = walk(C.unpackSteps(more, sample));
  assert.deepEqual(value, whole);
  assert.ok(pieces >= whole.films.length / 250, `${pieces} pieces`);
  const made = walk(E.prepareSteps(value.films));
  assert.equal(made.value, value.films);
  assert.ok(made.pieces >= 2 * whole.films.length / 250, `${made.pieces} pieces`);
  assert.deepEqual(made.value, E.prepare(whole.films));
  assert.throws(() => walk(C.unpackSteps({ ...more, films: more.films + '\nCut|2000' }, sample)), /longer film list/);
});

test('each kind has its own average, and episodes and games count for neither', () => {
  const r = (type, ...ratings) => ratings.map(rating => ({ rating, type })), all = [...r('movie', 6, 8), ...r('tv', 10), ...r('none', 1, 1, 1), ...r(null, 4)];
  assert.equal(I.average(all, 'movie'), 6); assert.equal(I.average(all, 'tv'), 7); assert.equal(I.average(r('none', 5), 'movie'), 0);
});

test('in a group, a sequel is favored only if everyone loved the film before it, and only in one genre', () => {
  /* Part II is made ordinary here, so only the sequel rule can lift it. */
  const films = E.prepare(globalThis.SAMPLE_CATALOG).map(f => f.t === 'The Godfather Part II' ? { ...f, r: 0.6, k: 0.6 } : f), by = t => films.find(f => f.t === t), one = by('The Godfather'), two = by('The Godfather Part II');
  const first = (genre, ...loved) => E.picks(films, { genre, people: loved.map(history => ({ group: E.groups(films, genre)[0].center, history })), seen: new Set([one.i]), anchors: E.groups(films, genre)[0].films })[0].film;
  assert.equal(E.telling(two), 'Crime');
  assert.equal(first('Crime', [one]), two); assert.notEqual(first('Drama', [one]), two);
  assert.notEqual(first('Crime', [one], []), two); assert.equal(first('Crime', [one], [one]), two);
});

test('a film shown lately gives way only to one that scores almost the same', () => {
  const films = E.prepare(globalThis.SAMPLE_CATALOG), group = E.groups(films, 'Comedy')[0].center, go = recent => E.picks(films, { genre: 'Comedy', people: [{ group }], recent }).map(p => p.film.i);
  const plain = go(new Set());
  /* Two films alike in everything but quality, by 0.005 or by 0.05 of the score, and the rest far behind. */
  for (const [gap, moves] of [[0.005, true], [0.05, false]]) {
    const top = films[plain[0]], twin = { ...top, i: films.length, t: 'Twin', s: undefined, r: 0.95 }, one = { ...top, s: undefined, r: 0.95 + gap / 0.6 };
    const all = [...films.filter(f => f !== top).map(f => ({ ...f, r: 0.1, k: 0.1 })), one, twin].sort((a, b) => a.i - b.i);
    const first = recent => E.picks(all, { genre: 'Comedy', people: [{ group }], recent })[0].film;
    assert.equal(first(new Set()), one, gap);
    assert.equal(first(new Set([one.i])), moves ? twin : one, gap);
    assert.equal(first(new Set([one.i, twin.i])), one, gap);
  }
  assert.deepEqual(go(new Set(films.map(f => f.i))), plain); // with everything shown lately, nothing changes
});

test('always three groups of three, with no film, series or word in two of them, however often they ask for others', () => {
  require('../web/sample-tv.js'); require('../web/more-films.js');
  const lists = [E.prepare(C.unpackMore(globalThis.MORE_FILMS, sample).films), E.prepare(structuredClone(globalThis.SAMPLE_CATALOG)), E.prepare(structuredClone(globalThis.SAMPLE_TV))];
  for (const films of lists) for (const g of [null, ...Object.keys(E.genresOf(films))]) for (const niche of [null, ...E.niches(films, g)]) for (let seed = 0; seed < 4; seed++) {
    const at = `${films.length} ${g} ${niche} ${seed}`, some = E.groups(films, g, { niche, seed, avoid: niche ? [] : E.niches(films, g) }), all = some.flatMap(x => x.films), words = some.flatMap(x => x.traits);
    assert.deepEqual(some.map(x => x.films.length), [3, 3, 3], at);
    assert.equal(new Set(all.map(f => f.s || f.i)).size, 9, at);
    assert.ok(some.every(x => x.traits.length) && new Set(words).size === words.length, `${at} ${words}`);
    for (const x of some) for (const f of x.films) { assert.ok(!f.teach && E.inNiche(f, niche), at); for (const w of x.traits) assert.ok(f.tags.some(t => t[0] === w && t[1] > 0), `${f.t} ${w}`); }
  }
});
