const test = require('node:test'), assert = require('node:assert');
require('../web/sample-catalog.js'); require('../web/sample-tv.js'); require('../web/words.js');
const C = require('../web/load-catalog.js'), E = require('../web/engine.js'), TV = require('../web/tv-engine.js'), R = require('../web/next/reason.js'), F = require('../web/next/flow.js');
require('../web/more-films.js');
const films = E.prepare(C.unpackMore(globalThis.MORE_FILMS, globalThis.SAMPLE_CATALOG).films), tv = E.prepare(globalThis.SAMPLE_TV);
const WORDS = globalThis.WORDS, film = t => films.find(f => f.t === t) || assert.fail(t), show = t => tv.find(f => f.t === t) || assert.fail(t);
const store = () => { const m = {}; return { getItem: k => k in m ? m[k] : null, setItem: (k, v) => { m[k] = String(v); }, removeItem: k => { delete m[k]; } }; };
const round = (o, ...picks) => R.set({ kind: 'movie', genre: null, first: null, traits: ['tense', 'scary'], people: 1, words: WORDS, ...o, picks: picks.map(p => ({ near: [], loved: [], next: null, ...p })) });
const count = s => s.split(/\s+/).length;

test('a comparison needs both films measured, and close on what it speaks of', () => {
  const a = { id: 'tt1' }, b = { id: 'tt2' }, c = { id: 'tt3' }, pack = (...n) => Buffer.from(Int8Array.from(n).buffer).toString('base64');
  const words = { scales: { names: ['tense', 'scary', 'funny'], films: { tt1: pack(30, 20, 5), tt2: pack(32, 5, 30) } } };
  assert.deepEqual(R.against(a, b, words), { as: ['tense'], more: ['scary'], less: ['funny'] });
  assert.deepEqual(R.against(a, c, words), { as: [], more: [], less: [] });
  assert.equal(R.numbers(c, words), null); assert.equal(R.numbers(a, null), null);
  assert.equal(R.numbers({ id: 'constructor' }, words), null);
});

test('only a film they loved is called loved, and never in a group', () => {
  const a = film('The Shining'), item = film('Prisoners');
  const text = o => round(o.round, { role: 'safe', item, near: [a], loved: o.loved || [] })[0].text;
  assert.doesNotMatch(text({}), /loved/);
  assert.match(text({ loved: [a] }), /You loved The Shining/);
  assert.doesNotMatch(text({ loved: [a], round: { people: 2 } }), /loved/);
});

test('a show says where to stop, and a canceled one says so', () => {
  const say = t => { const item = show(t); return round({ kind: 'tv', traits: ['dark'] }, { role: 'start', item, facts: TV.facts(item, false), plan: TV.plan(item, false) })[0]; };
  assert.match(say('Broadchurch').text, /Season 1 solves the case completely, so you can stop there\.$/); assert.ok(say('Broadchurch').tells);
  assert.match(say('Firefly').text, /Canceled after 14 episodes/); assert.match(say('Firefly').short, /no proper ending/);
});

test('reasons on screen stay as they are, and a second title is not named without need', () => {
  const keep = { text: 'Kept.', short: 'Kept.', pattern: 'spirit', names: [film('The Shining').i] };
  const [a, b] = round({}, { role: 'safe', item: film('Psycho'), keep }, { role: 'dare', item: film('Rear Window'), near: [film('The Shining')] });
  assert.equal(a, keep); assert.deepEqual(b.names, []);
});

test('every show with a stopping point says why it is one', () => {
  for (const item of tv.filter(s => s.stop)) {
    const entry = WORDS.tv[`${item.t}|${item.y}`];
    assert.ok(entry?.[4] && entry[5], item.t); assert.match(entry[4], new RegExp(`\\b${item.stop}\\b`), item.t);
    const [a] = round({ kind: 'tv', traits: null }, { role: 'start', item, facts: TV.facts(item, false), plan: TV.plan(item, false) });
    assert.ok(a.text.endsWith(entry[4]) && a.short.endsWith(entry[5]) && a.tells, a.text);
  }
  for (const [key, entry] of Object.entries(WORDS.tv)) if (entry[4]) assert.ok(tv.find(s => `${s.t}|${s.y}` === key).stop, key);
});

/* Every genre, niche and group, with films and shows, with the written lines and without. */
test('every route: short enough, true words, varied, and the same picks with or without the lines', () => {
  const play = (kind, genre, group, time) => {
    const f = F.create({ cats: { movie: films, tv }, local: store(), session: store(), day: 3 });
    f.setKind(kind); f.setGenre(genre); f.setNiche(null); if (time) f.setTime(time);
    if (!f.kinds()[group]) return null;
    f.setLike(0, group); return f;
  };
  const seen = new Set(); let rounds = 0;
  for (const kind of ['movie', 'tv']) for (const genre of [null, 'Crime', 'Comedy', 'Drama', 'Sci-fi', 'Animation', 'Thriller', 'Fantasy']) for (const g of [0, 1, 2]) for (const time of kind === 'tv' ? ['weekend', 'weeks'] : [null]) {
    const f = play(kind, genre, g, time); if (!f) continue;
    globalThis.WORDS = undefined; const bare = play(kind, genre, g, time); globalThis.WORDS = WORDS;
    assert.deepEqual(f.S.picks.map(p => p.i), bare.S.picks.map(p => p.i));
    rounds++;
    const near = f.kinds()[g].films.map(x => x.i), patterns = f.S.picks.map(p => p.say?.pattern).filter(x => x && x !== 'time' && x !== 'aside');
    assert.equal(new Set(patterns).size, patterns.length, patterns.join());
    for (const p of f.S.picks) {
      if (p.i === null) continue;
      const { item, why, short } = f.pick(p);
      seen.add(p.say.pattern);
      assert.ok(why && short && count(why) <= R.MOST, why); assert.ok(count(short) <= R.SHORT, short);
      assert.doesNotMatch(why + short, /(sadness|darkness|loneliness) carry |undefined|null|NaN|\.\.|  |gamble|You loved/);
      assert.ok(p.say.names.every(i => near.includes(i) && i !== item.i), why);
      for (const w of Object.keys(R.NOUN)) if (new RegExp(`(Still|It's) ${w}\\b`).test(why)) assert.ok(item.tags.some(t => t[0] === w), `${item.t} is not ${w}`);
    }
    for (const p of bare.S.picks) if (p.i !== null) assert.ok(bare.pick(p).why);
  }
  assert.ok(rounds > 40 && seen.size >= 10, `${rounds} ${seen.size}`);
});
