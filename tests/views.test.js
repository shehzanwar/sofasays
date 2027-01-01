const test = require('node:test'), assert = require('node:assert');
require('../web/sample-catalog.js'); require('../web/sample-tv.js'); require('../web/scores.js');
const E = require('../web/engine.js'), Flow = require('../web/next/flow.js'), Views = require('../web/next/views.js');

const catalogs = () => ({ movie: E.prepare(structuredClone(globalThis.SAMPLE_CATALOG)), tv: E.prepare(structuredClone(globalThis.SAMPLE_TV)) });
const make = (cats = catalogs()) => Flow.create({ cats, day: 3 });
/* A flow that has answered everything, so every screen has something to show. */
function ready(kind, genre = 'Comedy', cats) {
  const f = make(cats);
  f.setKind(kind); f.setGenre(genre); if (kind === 'tv') f.setTime('weeks'); f.setLike(0, 0);
  return f;
}
const screens = f => ({ genre: Views.genre(f), ...(f.niches().length ? { niche: Views.niche(f) } : {}), ...(f.isTV() ? { time: Views.time(f) } : {}), like: Views.like(f, 0), picks: Views.picks(f), compare: Views.compare(f) });
const count = (html, part) => html.split(part).length - 1;
const posters = html => html.match(/<span class="poster">.*?<\/span>(<img[^>]*>)*<\/span>/g) || [];

test('every title on every screen has a poster', () => {
  /* The strip holds the three picks several times over, so it goes round. */
  const want = { genre: 1, niche: 1, time: 4, like: 9, picks: 3 * Views.SETS, compare: 3 };
  for (const kind of ['movie', 'tv']) for (const [name, html] of Object.entries(screens(ready(kind)))) {
    assert.equal(html.split('class="poster"').length - 1, want[name], `${kind} ${name}`);
    const found = posters(html);
    assert.equal(found.length, want[name], `${kind} ${name}`);
    for (const p of found) assert.match(p, /<img/, `${kind} ${name}: ${p}`);
  }
});

test('titles are escaped', () => {
  const bad = `<img src=x onerror=alert(1)>"'&`;
  for (let i = 0; i < 3; i++) {
    const cats = catalogs(), f = ready('movie', 'Comedy', cats);
    const hit = f.pick(f.S.picks[i]).item;
    hit.t = bad;
    f.choose(i);
    assert.match(Views.picks(f), /&lt;img src=x/); assert.match(Views.compare(f), /&lt;img src=x/);
    for (const html of Object.values(screens(f))) assert.ok(!html.includes('<img src=x'));
  }
  const cats = catalogs();
  for (const film of cats.movie) film.t = bad;
  const f = ready('movie', 'Comedy', cats);
  for (const html of Object.values(screens(f))) assert.ok(!html.includes('<img src=x'));
});

test('seen it asks before it swaps', () => {
  for (const [kind, third] of [['movie', 'Not for me'], ['tv', 'Dropped it']]) {
    const f = ready(kind), role = f.S.picks[0].role;
    const before = Views.pageBody(f, f.S.picks[0]);
    assert.match(before, /<div class="ask off">/);
    assert.ok(!before.includes('Loved it'));
    f.S.asking = role;
    const html = Views.pageBody(f, f.S.picks[0]);
    assert.match(html, /<div class="ask">/);
    assert.match(html, /<p class="sub reason off">/);
    for (const word of ['Any good?', 'Loved it', 'It was fine', third, 'Never mind']) assert.ok(html.includes(word), word);
  }
});

test('an empty role offers a way out', () => {
  const f = ready('movie');
  f.S.picks[1] = { role: 'bridge', i: null, why: '' };
  f.choose(1);
  const html = Views.picks(f);
  assert.ok(html.includes("That's everything I've got"));
  assert.ok(html.includes('Pick another genre'));
  assert.ok(html.includes('Start over'));
  /* The empty place keeps its turn in the strip, as a plain shape. */
  assert.equal(posters(html).length, 2 * Views.SETS); assert.equal(count(html, '<span class="poster blank"></span>'), Views.SETS);
  assert.ok(html.includes('Compare<'));
  assert.equal(count(Views.compare(f), '<span class="poster blank"></span>'), 1);
});

test('about carries the exact TMDB line', () => {
  assert.ok(Views.about(ready('movie')).includes('This product uses the TMDB API but is not endorsed or certified by TMDB.'));
});

test('the old trait shapes are gone', () => {
  for (const kind of ['movie', 'tv']) {
    const f = ready(kind);
    for (const html of [...Object.values(screens(f)), Views.people(f), Views.history(f), Views.about(f)]) {
      assert.ok(!html.includes('class="disc"'));
      assert.ok(!html.includes('class="art"'));
    }
  }
});

test('questions are headings, and only the chosen pick has details', () => {
  const f = ready('movie');
  f.setPeople(2);
  assert.ok(Views.like(f, 1).includes('Person 2, which feels closest?'));
  f.setLike(0, 0); f.setLike(1, 1); f.choose(1);
  const html = Views.picks(f), chosen = f.pick(f.S.picks[1]);
  assert.match(html, /<h1 class="role rise" tabindex="-1">Switch It Up<\/h1>/);
  assert.ok(html.indexOf('<h1') < html.indexOf('data-back'));
  assert.equal(count(html, '<div class="detail"'), 1); assert.equal(count(html, '<h2'), 1); assert.equal(count(html, 'class="acts'), 1);
  assert.match(html, new RegExp(`<div class="detail" data-role="bridge" data-i="${f.S.picks[1].i}"`));
  assert.ok(html.includes(`<h2 tabindex="-1">${Views.esc(chosen.item.t)}</h2>`));
});

test('the strip goes round: the chosen poster, its neighbours, and unheard copies at the ends', () => {
  const f = ready('movie');
  const slides = () => [...Views.picks(f).matchAll(/<button class="slide"([^>]*)>/g)].map(m => m[1]);
  let all = slides();
  const sets = Array.from({ length: Views.SETS }, (_, i) => i), middle = (Views.SETS - 1) / 2;
  assert.deepEqual(all.map(a => +a.match(/data-to="(\d)"/)[1]), sets.flatMap(() => [0, 1, 2]));
  assert.deepEqual(all.map(a => a.includes('aria-hidden="true"')), sets.flatMap(i => Array(3).fill(i !== middle)));
  for (const a of all) assert.match(a, /tabindex="-1"/);
  assert.match(all[3 * middle], /aria-label="Your Vibe: /);
  /* With two there is nothing to go round, and with one nothing beside it. */
  f.S.picks = f.S.picks.slice(0, 2); all = slides();
  assert.deepEqual(all.map(a => +a.match(/data-to="(\d)"/)[1]), [0, 1]); assert.ok(all.every(a => !a.includes('aria-hidden')));
  assert.ok(Views.picks(f).includes('Compare<'));
  f.S.picks = f.S.picks.slice(0, 1);
  assert.equal(slides().length, 1); assert.ok(!Views.picks(f).includes('data-compare'));
});

test('the neighbours are named, in the order round the loop', () => {
  assert.deepEqual([0, 1, 2].map(t => Views.around(3, t)), [[2, 1], [0, 2], [1, 0]]);
  assert.deepEqual([0, 1].map(t => Views.around(2, t)), [[null, 1], [0, null]]);
  assert.deepEqual(Views.around(1, 0), [null, null]);
  const f = ready('movie');
  const beside = () => [...Views.picks(f).matchAll(/<button class="beside" data-step="(-?1)"( hidden)?>(.*?)<\/button>/g)].map(m => m[2] ? null : m[3].replace(/<[^>]+>/g, ''));
  assert.deepEqual(beside(), ['‹ Hear Me Out', 'Switch It Up ›']);
  f.choose(2); assert.deepEqual(beside(), ['‹ Switch It Up', 'Your Vibe ›']);
  f.choose(0); f.S.picks = f.S.picks.slice(0, 2); assert.deepEqual(beside(), [null, 'Switch It Up ›']);
  assert.ok(Views.picks(f).includes('Compare<'));
  f.S.picks = f.S.picks.slice(0, 1); assert.deepEqual(beside(), [null, null]);
});

test('a film says its year, genres and length, and a show how long it takes', () => {
  const film = ready('movie'), p = film.S.picks[0], item = film.pick(p).item;
  const meta = (f, q, all) => Views.pageBody(f, q, all).match(/<p class="meta">(.*?)<\/p>/)[1].replace(/<span.*<\/span>/, '');
  const all = { films: { tt1: [null, null, null, 127] }, ids: { [`${item.t}|${item.y}`]: 'tt1' }, shows: {} };
  assert.equal(meta(film, p, all), `${item.y} · ${Views.esc(item.g.join(', '))} · 2h\u00a07m`);
  assert.equal(meta(film, p, null), `${item.y} · ${Views.esc(item.g.join(', '))}`);
  const tv = ready('tv'), q = { ...tv.S.picks[0], say: undefined }, show = tv.pick(q).item;
  const said = (more, over) => {
    const was = { ...show };
    Object.assign(show, more);
    try {
      const html = Views.pageBody(tv, q, null);
      assert.equal(html.includes('<p class="over">Longer than you asked for.</p>'), !!over);
      return [meta(tv, q, null), (html.match(/<p class="stop">(.*?)<\/p>/) || [])[1]];
    } finally { Object.assign(show, was); }
  };
  assert.deepEqual(said({ seasons: 3, eps: 24, mins: 45, stop: 1, stopEps: 8, stopResolves: true, end: 'E', hook: 1 }), ['Season 1 of 3 · about 6\u00a0hours', 'Stop after season 1. Gets going in the first episode.']);
  assert.deepEqual(said({ seasons: 4, eps: 32, mins: 45, stop: 2, stopEps: 16, end: 'E', hook: 3 }), ['Seasons 1 to 2 of 4 · about 12\u00a0hours', 'Stop after season 2. Give it 3 episodes.']);
  assert.deepEqual(said({ seasons: 1, eps: 6, mins: 50, stop: null, end: 'E', hook: 1 }), ['1 season · about 5\u00a0hours', 'Finished, start to end. Gets going in the first episode.']);
  assert.deepEqual(said({ seasons: 3, eps: 64, mins: 45, stop: null, end: 'O', hook: 2 }, true), ['3 seasons so far · about 48\u00a0hours', 'Give it 2 episodes.']);
  assert.ok(!Views.picks(tv).includes('class="seasons"') && !Views.compare(tv).includes('class="seasons"'));
});

test('a long title is marked, so it can be set smaller', () => {
  const cats = catalogs(), f = ready('movie', 'Comedy', cats), item = f.pick(f.S.picks[0]).item;
  item.t = 'A'.repeat(24); assert.ok(Views.picks(f).includes('<div class="info rise">'));
  item.t = 'A'.repeat(25); assert.ok(Views.picks(f).includes('<div class="info long rise">'));
});

test('compare lists the picks in role order, with the buttons under the chosen one', () => {
  for (const kind of ['movie', 'tv']) {
    const f = ready(kind);
    f.choose(1);
    const html = Views.compare(f);
    assert.match(html, /<h1 class="role rise" tabindex="-1">Tonight’s picks<\/h1>/);
    assert.deepEqual([...html.matchAll(/<b>([^<]*)<\/b><strong>/g)].map(m => m[1]), ['Your Vibe', 'Switch It Up', 'Hear Me Out']);
    assert.deepEqual([...html.matchAll(/<div class="(item[^"]*)" data-role="(\w+)"/g)].map(m => m[1]), ['item', 'item on', 'item']);
    assert.equal(count(html, '<div class="sel"'), 1); assert.equal(count(html, 'Where to watch'), 1);
    assert.equal(count(html, '<button class="entry" data-row='), 3);
    for (const p of f.S.picks) assert.ok(html.includes(Views.esc(p.say.short)), p.say.short);
    /* The row is one button, and nothing is inside it that can be tapped. */
    for (const row of html.match(/<button class="entry".*?<\/button>/gs)) assert.ok(!/<a |<button.*<button/s.test(row), row);
    assert.equal(count(html, '<p class="rates'), 1);
    /* A show's row gives its time advice once: in the reason, or under it. */
    assert.equal(count(html, '<span class="stop">'), f.S.picks.filter(p => { const { item, facts, short, tellsShort } = f.pick(p); return Views.advice(item, facts, tellsShort, short).length; }).length);
    if (kind === 'tv') for (const s of html.match(/<span class="stop">.*?<\/span>/g) || []) assert.equal(s.replace(/<[^>]+>/g, '').split('. ').length, 1, s);
  }
});

test('any good? on compare takes the reason\'s place in the chosen row', () => {
  const f = ready('movie');
  f.choose(1);
  assert.ok(!Views.compare(f).includes('Any good?'));
  assert.ok(!Views.compare(f).includes('Loved it'));
  f.S.asking = 'bridge';
  const html = Views.compare(f);
  assert.match(html, /<span class="why"><span class="reason off">.+?<\/span><span class="ask">Any good\?<\/span><\/span>/);
  assert.match(html, /<div class="ask"[^>]*><button class="quiet" data-never="bridge">Never mind<\/button><\/div>/);
  assert.match(html, /<p class="rates off">|<div class="told off">/);
  assert.equal(count(html, 'data-rate='), 3); assert.equal(count(html, 'data-swap='), 0); assert.equal(count(html, 'reason off'), 1);
  f.setPeople(2); f.setLike(0, 0); f.setLike(1, 1); f.S.asking = f.S.picks[0].role;
  assert.ok(Views.compare(f).includes('Only for tonight.'));
});

test('a show over the time asked for says so on both screens', () => {
  const f = ready('tv'); f.S.budget = 'weekend';
  const over = f.S.picks.findIndex(p => f.pick(p).over);
  assert.ok(over >= 0);
  f.choose(over);
  assert.ok(Views.picks(f).includes('Longer than you asked for.'));
  assert.equal(count(Views.compare(f), '<span class="over">Longer than you asked for.</span>'), f.S.picks.filter(p => f.pick(p).over).length);
});

test('a catalog with nothing suitable still draws', () => {
  const cats = catalogs();
  cats.tv = [];
  const f = make(cats);
  f.setKind('tv');
  assert.doesNotThrow(() => { Views.genre(f); Views.time(f); });
});

test('choosing who is watching is the only step on that sheet', () => {
  const f = ready('movie');
  assert.ok(!Views.people(f).includes('data-close'));
  assert.ok(!Views.people(f).includes('Done'));
  for (const html of [Views.history(f), Views.about(f)]) assert.ok(html.includes('data-close'));
});

test('an import only has to fill the status line and the friend switch', () => {
  const f = ready('movie');
  assert.equal(Views.shelf(f), '');
  assert.match(Views.history(f), /class="shelf"><\/div>/);
  f.importRows({ source: 'IMDb', rows: ['Heat|1995', 'Arrival|2016', 'The Godfather|1972'].map(x => ({ title: x.split('|')[0], year: +x.split('|')[1], rating: 10 })) });
  assert.match(Views.shelf(f), /type="checkbox" role="switch" data-shelf/);
  assert.ok(Views.history(f).includes(Views.shelf(f)));
  assert.ok(Views.history(f).includes('I know 3 of your 3 titles.'));
});

test('the opening posters take turns, and can be paused', () => {
  const Poster = require('../web/next/poster.js');
  for (const kind of ['movie', 'tv']) {
    const flow = make(); flow.setKind(kind);
    const some = flow.faces(null).filter(f => Poster.light(kind, f));
    assert.ok(some.length >= 12, `${kind}: ${some.length}`);
    for (const f of some) assert.ok(Poster.url(kind, f, 'large'), f.t);
    for (const f of flow.faces('Horror')) assert.ok(f.g.includes('Horror'));
    assert.match(Views.genre(flow), /<button class="pause" data-pause aria-pressed="false" aria-label="Pause the posters">/);
  }
});

test('the niche screen', () => {
  const f = make(); f.setGenre('Thriller');
  const html = Views.niche(f);
  assert.match(html, /What kind of thriller\?/);
  assert.deepEqual([...html.matchAll(/data-niche="([^"]*)"[^>]*>([^<]+)</g)].map(m => [m[1], m[2]]), [['', 'Any thriller'], ['twisty', 'Twisty'], ['dark', 'Dark']]);
  assert.match(html, /data-back/);
  assert.ok(!/data-(genre|kind|open|people)/.test(html));
  assert.match(html, /<button class="pause" data-pause/);
  assert.equal(html.split('aria-pressed="true"').length - 1, 0);
  f.setNiche(null); assert.match(Views.niche(f), /data-niche="" aria-pressed="true"/);
  f.setNiche('dark'); assert.match(Views.niche(f), /data-niche="dark" aria-pressed="true"/);
  f.setGenre('Crime'); assert.match(Views.niche(f), /What kind of crime film\?/);
  f.setKind('tv'); f.setGenre('Action'); assert.match(Views.niche(f), /Any action show/);
});

/* The slot holds the reason and the question in one place, so asking moves nothing. */
test('a pick reads title, facts, then what the app says and the scores', () => {
  for (const kind of ['movie', 'tv']) {
    const f = ready(kind), p = f.S.picks[0];
    const html = Views.pageBody(f, p);
    assert.match(html, /<div class="info[^"]*"><h2 tabindex="-1">.*?<\/h2><p class="meta">.*?<\/p>(<p class="(stop|over)">.*?<\/p>)*<div class="say"><div class="told"><p class="sub reason">.+?<\/p>\n<p class="rates">.*?<\/p><\/div><div class="ask off"><p class="sub" tabindex="-1">Any good\?<\/p><div><button class="quiet" data-never="\w+">Never mind<\/button><\/div><\/div><\/div><\/div><\/div>\n<div class="acts">/s);
    p.why = p.say.text = '';
    assert.match(Views.pageBody(f, p), /<div class="told"><p class="sub reason"><\/p>\n<p class="rates">.*?<\/p><\/div><div class="ask off">/);
    f.setPeople(2); f.S.asking = p.role;
    assert.match(Views.pageBody(f, p), /Never mind<\/button><p class="tonight">Only for tonight\.<\/p>/);
  }
});

test('surprise me is a ticket on the genre screen, and a quiet link on the next', () => {
  const f = make();
  const ticket = on => `<button class="chip ticket" data-genre="" aria-pressed="${on}"><span>Surprise me</span><i></i></button>`;
  assert.ok(Views.genre(f).includes(ticket(false)));
  assert.ok(Views.genre(f).includes('What genre you thinkin\u2019?'));
  f.setGenre(null);
  assert.ok(Views.genre(f).includes(ticket(true)));
  assert.ok(Views.like(f, 0).includes('<button class="quiet" data-any>Surprise me</button>'));
});

test('which feels closest: the heading is read first, and offers different ones', () => {
  const html = Views.like(ready('movie'), 0);
  assert.ok(html.indexOf('<h1') < html.indexOf('data-back') && html.indexOf('data-back') < html.indexOf('class="bands"'));
  assert.ok(html.includes('>Different ones</button>') && !html.includes('Show me'));
});

test('both typefaces are credited', () => {
  assert.ok(Views.about(ready('movie')).includes('Libre Franklin and Gabarito'));
});

test('a missing poster has a warm cover that cream words read on', () => {
  const css = require('fs').readFileSync(__dirname + '/../web/next/style.css', 'utf8');
  const light = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(c => c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4).reduce((sum, c, i) => sum + c * [.2126, .7152, .0722][i], 0);
  const cream = light(css.match(/--white: (#\w{6})/)[1]);
  const covers = [...css.matchAll(/\.cover\[data-c="\d"\] \{ background: (#\w{6});/g)].map(m => m[1]);
  assert.equal(new Set(covers).size, 5);
  for (const c of covers) assert.ok((cream + .05) / (light(c) + .05) >= 7, c);
});

test('the audience\'s score shows before the other scores arrive, without a link, and is unseen while asking', () => {
  for (const t of ['No such film', 'constructor']) assert.equal(Views.rates('movie', { t, y: 1900 }, null), '');
  for (const kind of ['movie', 'tv']) {
    const f = ready(kind), p = f.S.picks[0], item = f.pick(p).item, key = `${item.t}|${item.y}`, was = SCORES[kind][key];
    const says = `Audience score on ${kind === 'tv' ? 'TVmaze' : 'TMDB'}, 8.0 out of 10`;
    SCORES[kind][key] = 8;
    const line = off => `<p class="rates${off}"><span role="img" aria-label="${says}" title="${says}"><svg><b>8.0</b></span></p>`;
    assert.equal(plain(rates(Views.pageBody(f, p, null))), line(''));
    f.S.asking = p.role;
    assert.equal(plain(rates(Views.pageBody(f, p, null))), line(' off'));
    delete SCORES[kind][key];
    assert.ok(!Views.pageBody(f, p, null).includes('class="rates'));
    SCORES[kind][key] = was;
  }
});

test('only the picks show a score, and every sample title has one', () => {
  for (const kind of ['movie', 'tv']) {
    const html = screens(ready(kind));
    for (const [name, page] of Object.entries(html)) assert.equal(count(page, 'class="rates"'), name === 'picks' || name === 'compare' ? 1 : 0, `${kind} ${name}`);
    for (const s of kind === 'tv' ? SAMPLE_TV : SAMPLE_CATALOG) assert.match(Views.rates(kind, s, null), /<b>\d\.\d<\/b>/, s.t);
  }
});

test('scores never reach the choosing', () => {
  const read = f => require('node:fs').readFileSync(require('node:path').join(__dirname, '../web', f), 'utf8');
  for (const file of ['engine.js', 'tv-engine.js', 'next/flow.js']) for (const word of ['SCORES', 'OUTSIDE', 'outside.js']) assert.ok(!read(file).includes(word), `${file} ${word}`);
});

test('about credits the longer list\'s sources', () => {
  const html = Views.about(ready('movie'));
  const words = html.replace(/<[^>]+>/g, '');
  assert.ok(words.includes("How films feel comes from film-tone, made from MovieLens' Tag Genome 2021 (CC BY-NC 3.0). GroupLens doesn't endorse this app."));
  assert.ok(words.includes('Film facts come from Wikidata and Wikipedia.'));
  for (const href of ['https://github.com/datasets/film-tone', 'https://grouplens.org/datasets/movielens/tag-genome-2021/', 'https://creativecommons.org/licenses/by-nc/3.0/', 'https://www.wikidata.org', 'https://www.wikipedia.org']) assert.ok(html.includes(`href="${href}"`), href);
});

test('a link waits for the list before saying what is in it', () => {
  const html = Views.add(ready('movie'), null);
  assert.match(html, /<p class="status" role="status">Reading it…<\/p>/);
  assert.ok(!html.includes('data-add'));
});

test('the longer list\'s posters and scores are added without replacing any', () => {
  const Poster = require('../web/next/poster.js'), had = SCORES.movie['Heat|1995'], poster = POSTERS.movie['Heat|1995'];
  Poster.add({ 'Heat|1995': '/other.jpg', 'Zed|1990': '/zed.jpg' }, { 'Heat|1995': 0.1, 'Zed|1990': 6 });
  assert.equal(POSTERS.movie['Heat|1995'], poster); assert.equal(SCORES.movie['Heat|1995'], had);
  assert.equal(Poster.url('movie', { t: 'Zed', y: 1990 }), 'https://image.tmdb.org/t/p/w342/zed.jpg');
  assert.ok(Views.rates('movie', { t: 'Zed', y: 1990 }, null).includes('Audience score on TMDB, 6.0 out of 10'));
});

test('titles from a file that nobody knows yet are mentioned, and can be cleared', () => {
  const f = make(), row = title => ({ title, year: 1999, id: null, rating: 8, type: 'movie' });
  assert.doesNotMatch(Views.links(f), /Your films/);
  f.importRows({ source: 'IMDb', rows: [row('No Such Film')] });
  assert.match(Views.links(f), /Your films/);
  assert.match(Views.films(f, true), /1 title I don't know yet/); assert.match(Views.films(f, true), /data-clear/);
  f.forgetAll();
  assert.match(Views.films(f, true), /Nothing kept yet/);
});

/* Scores from IMDb and Rotten Tomatoes, as web/outside.js holds them. */
function outsideFor(kind, item, imdb, critics, page, crowdPage = null) {
  const key = `${item.t}|${item.y}`;
  return kind === 'tv' ? { films: {}, ids: {}, shows: { [key]: ['tt0306414', imdb, critics, page, crowdPage] } }
    : { films: { tt0113277: [imdb, critics, page, null, crowdPage] }, ids: { [key]: 'tt0113277' }, shows: {} };
}
const shown = (kind = 'movie') => {
  const f = ready(kind), p = f.S.picks[0], item = f.pick(p).item;
  return { f, p, item, page: all => Views.pageBody(f, p, all) };
};
const rates = html => (html.match(/<p class="rates[^"]*">.*?<\/p>/) || [''])[0];
/* Which score symbols are drawn, and the markup with each drawing shortened. */
const symbols = html => [...html.matchAll(/<svg class="sym (\w+)"/g)].map(m => m[1]);
const plain = html => html.replace(/<svg.*?<\/svg>/g, '<svg>');

test('a pick links to its IMDb, critics\' and audience scores', () => {
  for (const [kind, path, site, base] of [['movie', 'm/heat_1995', 'TMDB', 'https://www.themoviedb.org/movie/'], ['tv', 'tv/the_wire', 'TVmaze', 'https://www.tvmaze.com/shows/']]) {
    const { item, page } = shown(kind), id = kind === 'tv' ? 'tt0306414' : 'tt0113277', crowd = SCORES[kind][`${item.t}|${item.y}`].toFixed(1);
    const html = page(outsideFor(kind, item, 8, 92, path, 949));
    const link = (href, says, value) => `<a href="${href}" target="_blank" rel="noopener noreferrer" aria-label="${says}" title="${says}"><svg><b>${value}</b></a>`;
    assert.equal(plain(rates(html)), `<p class="rates">${link(`https://www.imdb.com/title/${id}/`, 'IMDb score 8.0 out of 10, opens IMDb', '8.0')}${
      link(`https://www.rottentomatoes.com/${path}`, 'Rotten Tomatoes critics, 92 percent, opens Rotten Tomatoes', '92%')}${
      link(`${base}949`, `Audience score on ${site}, ${crowd} out of 10, opens ${site}`, crowd)}</p>`);
    assert.deepEqual(symbols(rates(html)), ['star', 'tom', 'pop']);
    assert.match(html, /<div class="told"><p class="sub reason">.*?<\/p>\n<p class="rates">.*?<\/p><\/div>/);
  }
});

test('a missing score disappears, and 0% does not', () => {
  const { item, page } = shown(), key = `${item.t}|${item.y}`;
  const one = page(outsideFor('movie', item, 8.4, null, null));
  assert.ok(rates(one).includes('<b>8.4</b>') && !one.includes('rottentomatoes'));
  assert.deepEqual(symbols(one), ['star', 'pop']);
  const zero = page(outsideFor('movie', item, null, 0, 'm/x'));
  assert.ok(rates(zero).includes('<b>0%</b>') && !zero.includes('imdb.com'));
  assert.deepEqual(symbols(zero), ['tom', 'pop']);
  for (const none of [outsideFor('movie', item, null, null, null), { films: {}, ids: {}, shows: {} }, null, undefined]) assert.equal(page(none), page(null));
  assert.deepEqual(symbols(page(null)), ['pop']);
  const was = SCORES.movie[key];
  delete SCORES.movie[key];
  assert.deepEqual(symbols(page(outsideFor('movie', item, 8.4, 92, 'm/x', 949))), ['star', 'tom']);
  assert.ok(!page(null).includes('class="rates'));
  SCORES.movie[key] = was;
});

test('a film from the longer list is found by its own id', () => {
  const { item, page } = shown();
  item.id = 'tt0000009';
  assert.ok(page({ films: { tt0000009: [7.1, null, null] }, ids: {}, shows: {} }).includes('/title/tt0000009/'));
});

test('outside scores are unseen while asking, in the same room', () => {
  const { f, p, item, page } = shown(), all = outsideFor('movie', item, 8.4, 92, 'm/heat_1995');
  const before = rates(page(all));
  f.S.asking = p.role;
  assert.equal(rates(page(all)), before.replace('class="rates"', 'class="rates off"'));
  const css = require('fs').readFileSync(__dirname + '/../web/next/style.css', 'utf8');
  assert.match(css, /\.rates\.off \{ visibility: hidden; \}/);
  assert.match(css, /\.rates > \* \{[^}]*min-height: 44px/);
  assert.ok(!(css.match(/\.rates[^{]*\{[^}]*\}/g).join('')).includes('--sub'), 'coral is the app talking');
});

test('an id that isn\'t one makes no link', () => {
  const { item, page } = shown(), key = `${item.t}|${item.y}`;
  for (const bad of ['m/x"><img src=x>', 'javascript:alert(1)', 'm/a/b', '//x.test', 'x/heat']) {
    const html = page(outsideFor('movie', item, 8, 90, bad));
    assert.ok(!html.includes('rottentomatoes') && !html.includes('<img src=x>') && !html.includes('alert'), bad);
  }
  for (const bad of ['tt1"onmouseover="x', 'nm0000001', '']) {
    const html = page({ films: { [bad]: [8, null, null] }, ids: { [key]: bad }, shows: {} });
    assert.deepEqual(symbols(html), ['pop'], bad);
  }
  assert.deepEqual(symbols(page(outsideFor('movie', item, '<b>', '<i>', 'm/x'))), ['pop']);
  for (const bad of ['949"onmouseover="x', -1, 0, 1.5, '949']) assert.ok(!page(outsideFor('movie', item, 8, 90, 'm/x', bad)).includes('themoviedb'), String(bad));
});

test('a pick page says whether it was drawn with outside scores', () => {
  const f = ready('movie');
  assert.ok(!Views.picks(f).includes('data-outside') && !Views.compare(f).includes('data-outside'));
  globalThis.OUTSIDE = { films: {}, ids: {}, shows: {} };
  try { assert.equal(count(Views.picks(f), ' data-outside'), 1); assert.equal(count(Views.compare(f), ' data-outside'), 3); }
  finally { delete globalThis.OUTSIDE; }
});

/* The public repository leaves IMDb's and the critics' scores out. */
const scored = Object.values(require('../web/outside.js').films).some(f => typeof f[0] === 'number');
delete globalThis.OUTSIDE;
test('the shipped file fits the page', { skip: !scored && 'no scores in this copy' }, () => {
  const all = require('../web/outside.js');
  delete globalThis.OUTSIDE;
  for (const [kind, sample] of [['movie', SAMPLE_CATALOG], ['tv', SAMPLE_TV]]) {
    const linked = sample.filter(s => Views.rates(kind, s, all).includes('imdb.com/title/tt'));
    assert.ok(linked.length >= sample.length * 0.95, `${kind}: ${linked.length} of ${sample.length}`);
  }
  for (const s of SAMPLE_CATALOG) assert.ok(Views.rates('movie', s, all).includes('themoviedb.org/movie/'), s.t);
  for (const s of SAMPLE_TV) assert.ok(Views.rates('tv', s, all).includes('tvmaze.com/shows/'), s.t);
  for (const [page] of [...Object.values(all.films).map(v => [v[2]]), ...Object.values(all.shows).map(v => [v[3]])]) if (page) assert.match(page, /^(m|tv)\/[\w-]+(\/s\d+)?$/);
});

test('the score symbols are our own, unheard, and the same whatever the score, beside cream numbers', () => {
  const { item, page } = shown(), at = (imdb, critics) => rates(page(outsideFor('movie', item, imdb, critics, 'm/x'))).match(/<svg.*?<\/svg>/g);
  assert.deepEqual(at(9.9, 99), at(1.2, 3));
  for (const drawn of at(8, 90)) {
    assert.match(drawn, /^<svg class="sym (star|tom|pop)" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">/);
    assert.ok(!/<text|<image|href|currentColor|var\(/i.test(drawn), drawn);
  }
});

test('about explains the three symbols in one line', () => {
  const html = Views.about(ready('movie'));
  const line = html.match(/<p>The star .*?<\/p>/)[0];
  assert.deepEqual(symbols(line), ['star', 'tom', 'pop']);
  assert.equal(line.replace(/<[^>]+>/g, '').replace(/\s+/g, ' '), "The star is IMDb's score out of 10. The tomato is the share of critics on Rotten Tomatoes who liked it. The popcorn is the audience's score out of 10: TMDB's for films, and TVmaze's for shows.");
});

test('a hyphenated word in a group is marked to stay whole', () => {
  const f = ready('movie'), kinds = f.kinds();
  kinds[0].traits = ['action-packed', 'full of schemes'];
  f.kinds = () => kinds;
  assert.ok(Views.like(f, 0).includes('<span class="words rise"><span class="whole">Action-packed</span> and full of schemes</span>'));
});

test('about credits IMDb and Rotten Tomatoes, and keeps the old lines', () => {
  const html = Views.about(ready('movie')), words = html.replace(/<[^>]+>/g, '');
  for (const line of ['IMDb scores: information courtesy of IMDb.', "Critics' scores are from Rotten Tomatoes, via Wikidata.", "Sofa Says isn't affiliated with or endorsed by IMDb or Rotten Tomatoes.",
    'Film posters and scores come from TMDB. This product uses the TMDB API but is not endorsed or certified by TMDB.', 'Show posters and scores come from TVmaze, under CC BY-SA.']) assert.ok(words.includes(line), line);
  assert.ok(html.includes('href="https://www.imdb.com"'));
});

test('the top row: the name, movies or shows, and who is watching as a figure', () => {
  const f = make();
  let html = Views.genre(f);
  const top = () => html.slice(html.indexOf('<div class="top">'), html.indexOf('<div class="hero">'));
  assert.match(top(), /<span class="name">Sofa Says<\/span>.*data-kind="movie" aria-pressed="true".*data-kind="tv" aria-pressed="false".*data-open="people"/s);
  assert.match(top(), /<button class="who" data-open="people" aria-haspopup="dialog" aria-label="Just me"><svg[^>]*aria-hidden="true".*?<\/svg><\/button>/);
  for (const [n, words] of [[2, 'Two of us'], [3, 'Three of us']]) {
    f.setPeople(n); html = Views.genre(f);
    assert.match(top(), new RegExp(`aria-label="${words}"><svg.*?</svg><b>${n}</b></button>`));
  }
});

test('a drawn sofa sits on the opening poster, unheard, and the ticket comes last', () => {
  const f = make();
  const html = Views.genre(f);
  assert.match(html, /<div class="hero">.*<svg class="sofa"[^>]*aria-hidden="true".*<\/svg><button class="pause"/s);
  assert.match(html, /<\/div>\n<div class="end rise"><button class="chip ticket".*?<\/button><div class="links">.*Use my ratings.*About/s);
  assert.ok(!html.slice(html.indexOf('class="chips'), html.indexOf('class="end')).includes('ticket'));
});

test('the niche screen has the back button in the top row', () => {
  const f = make(); f.setGenre('Thriller');
  assert.match(Views.niche(f), /<div class="top"><button class="back" data-back.*?<\/button><button class="name" data-restart[^>]*>Sofa Says<\/button><\/div>/);
});

test('the middle group is mirrored, and each shows its first film large', () => {
  const f = ready('movie');
  const html = Views.like(f, 0);
  assert.deepEqual([...html.matchAll(/<button class="(band[^"]*)" data-like/g)].map(m => m[1]), ['band', 'band flip', 'band']);
  const first = f.kinds()[0].films[0].t;
  assert.ok(html.split('class="three">')[1].split('class="cover"')[1].includes(`>${first.replace(/&/g, '&amp;').replace(/'/g, '&#39;')}<`));
});

test('a long word in a group gives the words more room', () => {
  const f = ready('movie');
  for (const [word, long] of [['tense', false], ['atmospheric', true]]) {
    f.kinds = () => [0, 1, 2].map(() => ({ traits: [word], films: [] }));
    assert.equal(Views.like(f, 0).includes('class="screen like long"'), long, word);
  }
  /* A hyphenated word is kept on one line, so it counts whole. */
  f.kinds = () => [{ traits: ['action-packed'], films: [] }];
  assert.ok(Views.like(f, 0).includes('class="screen like longest"'));
});

test('running times', () => {
  const all = { films: { tt1: [8, null, null, 127], tt2: [8, null, null, 120], tt3: [8, null, null, 58], tt4: [8, null, null, null] }, ids: { 'Heat|1995': 'tt1' }, shows: {} };
  const of = (id, kind = 'movie') => Views.length(kind, { t: 'X', y: 2000, id }, all);
  assert.deepEqual(['tt1', 'tt2', 'tt3', 'tt4', 'tt9'].map(id => of(id)), ['2h 7m', '2h', '58m', '', '']);
  assert.equal(Views.length('movie', { t: 'Heat', y: 1995 }, all), '2h 7m');
  assert.equal(Views.length('movie', { t: 'constructor', y: 1 }, all), '');
  assert.equal(of('tt1', 'tv'), '');
  assert.equal(Views.length('movie', { t: 'Heat', y: 1995 }, undefined), '');
  assert.equal(Views.length('movie', { t: 'Heat', y: 1995 }, null), '');
});

test('most films in the app have a running time', () => {
  const all = require('../web/outside.js');
  delete globalThis.OUTSIDE;
  const timed = SAMPLE_CATALOG.filter(s => Views.length('movie', s, all));
  assert.ok(timed.length >= SAMPLE_CATALOG.length * 0.9, `${timed.length} of ${SAMPLE_CATALOG.length}`);
});

test('rose, not coral, is the colour the app talks in, and the icon', () => {
  const read = f => require('fs').readFileSync(__dirname + '/../web/' + f, 'utf8');
  assert.match(read('next/style.css'), /--sub: #d9a5aa/);
  assert.ok(!read('next/style.css').includes('ff987d') && !read('icons/icon.svg').includes('ff987d'));
  assert.ok(read('icons/icon.svg').includes('#d9a5aa'));
});

test('every screen after the first has a way home', () => {
  const f = make(); assert.doesNotMatch(Views.genre(f), /data-restart/);
  f.setGenre('Thriller'); assert.match(Views.niche(f), /<button class="name" data-restart/);
  f.setNiche(null); assert.match(Views.like(f, 0), /class="home" data-restart aria-label="Sofa Says, start over"/);
  f.setLike(0, 0); for (const s of ['picks', 'compare']) assert.match(Views[s](f), /class="home" data-restart/);
  f.setKind('tv'); f.setGenre('Crime'); assert.match(Views.time(f), /class="home" data-restart/);
});
