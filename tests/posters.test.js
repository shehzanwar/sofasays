const test = require('node:test'), assert = require('node:assert');
require('../web/sample-catalog.js'); require('../web/sample-tv.js');
const POSTERS = require('../web/posters.js'), Poster = require('../web/next/poster.js');
const samples = { movie: globalThis.SAMPLE_CATALOG, tv: globalThis.SAMPLE_TV };
const shape = { movie: /^\/[\w-]+\.jpg$/, tv: /^\d+\/\d+\.(jpg|png)$/ };

test('every sample film and show has a poster', () => {
  for (const [kind, items] of Object.entries(samples)) {
    const keys = items.map(s => `${s.t}|${s.y}`);
    for (const k of keys) assert.match(POSTERS[kind][k] || '', shape[kind], `${kind} ${k}`);
    assert.deepStrictEqual(Object.keys(POSTERS[kind]).filter(k => !keys.includes(k)), []);
  }
});

test('a film and a show with the same name differ', () => {
  assert.ok(Poster.url('movie', { t: 'What We Do in the Shadows', y: 2014 }, 'small').includes('image.tmdb.org'));
  assert.ok(Poster.url('tv', { t: 'What We Do in the Shadows', y: 2019 }, 'small').includes('static.tvmaze.com'));
});

test('no address means a cover and no image', () => {
  const html = Poster.html('movie', { t: 'Nope <b>', y: 1900 });
  assert.ok(html.includes('Nope &lt;b&gt;'));
  assert.ok(!html.includes('<img'));
});

test('small and large use different sizes', () => {
  const film = samples.movie[0], show = samples.tv[0];
  assert.ok(Poster.url('movie', film, 'small').startsWith('https://image.tmdb.org/t/p/w342/'));
  assert.ok(Poster.url('movie', film, 'large').startsWith('https://image.tmdb.org/t/p/w780/'));
  assert.ok(Poster.url('tv', show, 'small').startsWith('https://static.tvmaze.com/uploads/images/medium_portrait/'));
  assert.ok(Poster.url('tv', show, 'large').startsWith('https://static.tvmaze.com/uploads/images/original_untouched/'));
});

test('a large show has the small image under the full one, everything else has one', () => {
  const film = samples.movie[0], show = samples.tv[0];
  const images = (kind, item, size) => Poster.html(kind, item, size).match(/<img [^>]*>/g);
  const big = images('tv', show, 'large');
  assert.equal(big.length, 2);
  assert.ok(big[0].includes(Poster.url('tv', show, 'small')) && !big[0].includes('class='));
  assert.ok(big[1].includes(Poster.url('tv', show, 'large')) && big[1].includes('class="full"'));
  for (const [kind, item, size] of [['movie', film, 'large'], ['movie', film, 'small'], ['tv', show, 'small']]) assert.equal(images(kind, item, size).length, 1);
});
