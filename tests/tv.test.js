const test = require('node:test'), assert = require('node:assert');
require('../web/sample-catalog.js'); require('../web/sample-tv.js');
const E = require('../web/engine.js'), TV = require('../web/tv-engine.js');
const shows = E.prepare(globalThis.SAMPLE_TV), by = t => shows.find(s => s.t === t) || assert.fail(t);
const count = E.genresOf(shows), genres = Object.keys(count);
const ask = (genre, o = {}, n = 0) => { const g = E.groups(shows, genre)[n]; return TV.picks(shows, { genre, people: [{ group: g.center }], anchors: g.films, skip: new Set(g.films.map(f => f.i)), ...o }); };
test('show data is sane', () => { assert.equal(new Set(shows.map(s => s.t)).size, shows.length); for (const s of shows) { assert.ok(s.eps >= s.seasons && s.mins > 5 && s.hook >= 1 && s.hook <= s.eps, s.t); if (s.stop) assert.ok(s.stop < s.seasons && s.stopEps < s.eps, s.t); } for (const g of genres) assert.ok(count[g] >= 6, g); });
test('hours count only the part worth watching', () => { assert.equal(Math.round(TV.hours(by('Dexter'))), 42); assert.match(TV.facts(by('Dexter')).advice, /season 4/); assert.equal(Math.round(TV.hours(by('Chernobyl'))), 5); });
test('Start and Bridge always fit the time given', () => { for (const g of [null, ...genres]) for (let n = 0; n < 3; n++) for (const b of ['weekend', 'weeks', 'long']) for (const ending of [false, true]) for (const p of ask(g, { budget: b, ending }, n)) if (p.role === 'start' || p.role === 'bridge') assert.ok(TV.fits(p.film, b, ending), `${g} ${b} ${p.film.t}`); });
test('third pick argues with the time given', () => { for (const g of genres) { const a = ask(g, { budget: 'weekend' }).find(p => p.role === 'long'), b = ask(g, { budget: 'weeks' }).find(p => p.role === 'quick'); if (a) assert.ok(TV.hours(a.film) > 12); assert.ok(b && TV.hours(b.film) <= 12, g); } });
test('asking for an ending only returns a story that resolves where we say to stop', () => { for (const g of genres) for (const p of ask(g, { ending: true })) assert.ok(TV.plan(p.film, true).resolves, p.film.t); });
test('a slow start or missing ending costs a show', () => { const a = by('Firefly'); assert.ok(TV.finish({ ...a, end: 'E' }) > TV.finish(a)); assert.ok(TV.finish({ ...a, hook: 1 }) > TV.finish({ ...a, hook: 8 })); });
test('dropping a show moves the picks away from it', () => { const g = E.groups(shows, 'Crime')[0], d = by('The Wire'), P = x => TV.picks(shows, { genre: 'Crime', people: [{ group: g.center, ...x }], anchors: g.films })[0].film; assert.ok(E.dot(P({ dropped: [d] }).u, d.u) <= E.dot(P({}).u, d.u)); });

const screens = () => [null, ...genres.filter(g => count[g] >= 7)].flatMap(g => [0, 1, 2, 3, 4, 5].map(seed => ({ g, seed, gs: E.groups(shows, g, { seed }) })));
test('every word in a label is a tag of every poster shown with it', () => { for (const { g, seed, gs } of screens()) for (const x of gs) for (const w of x.traits) for (const f of x.films) assert.ok(f.tags.some(t => t[0] === w && t[1] > 0), `${g} seed ${seed}: ${f.t} is not "${w}"`); });
test('no label is blank, and no two on a screen say the same', () => { for (const { g, seed, gs } of screens()) { for (const x of gs) assert.ok(x.traits.length, `${g} seed ${seed}`); assert.equal(new Set(gs.map(x => [...x.traits].sort().join())).size, gs.length, `${g} seed ${seed}`); } });
test('labels do not move the groups: same centres and sizes without tags', () => { const bare = shows.map(s => ({ ...s, tags: undefined })); for (const { g, seed, gs } of screens()) E.groups(bare, g, { seed }).forEach((x, n) => { assert.deepEqual(gs[n].center, x.center); assert.equal(gs[n].size, x.size); }); });
test('shows without tags get no label and three posters', () => { const bare = shows.map(s => ({ ...s, tags: undefined })); for (const g of [null, ...genres]) for (const x of E.groups(bare, g)) { assert.deepEqual(x.traits, []); assert.equal(x.films.length, 3); } });

test('only the checked shows resolve at their early stop', () => {
  assert.deepEqual(shows.filter(s => s.stop && s.stopResolves).map(s => s.t).sort(), ['Arrested Development', 'Broadchurch', 'True Detective']);
});
test('one plan says how much to watch', () => {
  const at = (t, ending) => { const p = TV.plan(by(t), ending); return [p.seasons, Math.round(p.hours), p.resolves, p.eligible, p.declines]; };
  assert.deepEqual(at('Dexter', false), [4, 42, false, true, false]);
  assert.deepEqual(at('Dexter', true), [8, 85, true, true, true]);
  assert.deepEqual(at('True Detective', false), [1, 8, true, true, false]);
  assert.deepEqual(at('True Detective', true), [1, 8, true, true, false]);
  assert.equal(TV.plan(by('Westworld'), true).eligible, false);
  assert.equal(TV.plan(by('Firefly'), true).eligible, false);
  assert.match(TV.plan(by('Dexter'), true).advice, /best run ends after season 4.*finishes at the end/);
  for (const s of shows) for (const ending of [false, true]) {
    const p = TV.plan(s, ending), f = TV.facts(s, ending);
    assert.equal(TV.hours(s, ending), p.hours, s.t); assert.deepEqual([f.watch, f.hours, f.advice], [p.seasons, Math.round(p.hours), p.advice], s.t);
    assert.equal(TV.fits(s, 'weekend', ending), p.eligible && p.hours <= 12, s.t);
  }
});
test('a decline costs a show a little when its whole run is recommended', () => {
  const s = by('Dexter'), plain = { ...s, stop: undefined, stopEps: undefined };
  assert.ok(TV.finish(s, true) < TV.finish(plain, true));
  assert.equal(TV.finish(s), TV.finish(plain));
});
test('picks stay in the niche, and reasons can leave a word out', () => {
  let found = 0;
  for (let n = 0; n < 3; n++) for (const budget of ['any', 'weekend', 'weeks', 'long']) for (const p of ask('Crime', { niche: 'dark', budget }, n)) if (p.role !== 'bridge') { assert.ok(E.inNiche(p.film, 'dark'), `${budget} ${p.role} ${p.film.t}`); found++; }
  assert.ok(found);
  const titles = shows.map(E.name).sort((a, b) => b.length - a.length), untitled = why => titles.reduce((s, t) => s.split(t).join(''), why);
  for (const g of [null, ...genres]) for (let n = 0; n < 3; n++) for (const budget of ['any', 'weekend']) for (const p of ask(g, { without: 'dark', budget }, n)) assert.doesNotMatch(untitled(p.why), /\bdark\b/i);
});

/* The film picks' weights are no business of the show picks: every genre, group, time and ending, as they were. */
test('show picks are exactly what they were', () => {
  const seen = [null, ...genres].map(g => [g, E.groups(shows, g).map((x, n) => ['any', 'weekend', 'weeks', 'long'].map(budget => [false, true].map(ending => ask(g, { budget, ending }, n).map(p => [p.role, p.film.t, p.why, p.facts]))))]);
  assert.equal(require('node:crypto').createHash('sha1').update(JSON.stringify(seen).replaceAll('Gets going in', 'Hooks you in')).digest('hex'), '6b123f4c13c5f18685f51d6a515b7d348bea4207');
});
