const test = require('node:test'), assert = require('node:assert'), fs = require('node:fs');
require('../web/sample-catalog.js'); require('../web/sample-tv.js');
const E = require('../web/engine.js'), Films = require('../web/next/films.js'), Flow = require('../web/next/flow.js'), Views = require('../web/next/views.js');
const cats = { movie: E.prepare(globalThis.SAMPLE_CATALOG), tv: E.prepare(globalThis.SAMPLE_TV) };

const store = (init = {}) => { const m = { ...init }; return { getItem: k => k in m ? m[k] : null, setItem: (k, v) => { m[k] = String(v); }, removeItem: k => { delete m[k]; }, data: m }; };
const blocked = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); }, removeItem() { throw new Error('blocked'); } };
const make = (o = {}) => Flow.create({ cats, local: store(), session: store(), day: 3, ...o });
const id = f => f.t + '|' + f.y;
const film = t => cats.movie.find(x => x.t === t) || cats.tv.find(x => x.t === t) || assert.fail(t);
const rows = (...names) => ({ source: 'IMDb', rows: names.map(([t, rating = 10]) => ({ title: t, year: film(t).y, id: null, rating })) });
const answer = (f, genre = 'Crime', n = 0) => { f.setGenre(genre); for (let p = 0; p < f.S.n; p++) f.setLike(p, n); return f; };
const titles = f => f.S.picks.map(p => f.pick(p).item?.t ?? null);
const names = list => list.map(x => x.t);
const marks = local => JSON.parse(local.data['whatcha-v2']);
const code = (t, kind = 'movie') => Films.code(kind, film(t));

const empty = () => ({ seen: [], loved: [], disliked: [], fileLoved: [], fileDisliked: [] });
const lists = (movie = {}, tv = {}, unknown = 0) => ({ movie: { ...empty(), ...movie }, tv: { ...empty(), ...tv }, unknown });
const sorted = l => ({ unknown: l.unknown, ...Object.fromEntries(['movie', 'tv'].map(k => [k, Object.fromEntries(Object.entries(l[k]).map(([w, a]) => [w, [...a].sort((x, y) => x - y)]))])) });

test('every sample title has its own code', () => {
  const all = [...cats.movie.map(f => Films.code('movie', f)), ...cats.tv.map(f => Films.code('tv', f))];
  assert.equal(all.length, 219);
  assert.equal(new Set(all).size, 219);
  for (const c of all) assert.ok(Number.isInteger(c) && c >= 0 && c < 2 ** 32);
  assert.equal(Films.code('movie', { t: 'WALL·E', y: 2008 }), Films.code('movie', { t: 'wall e', y: 2008 }));
  assert.notEqual(Films.code('movie', { t: '!!!', y: 2008 }), Films.code('movie', { t: '???', y: 2008 }));
});

test('a link reads back what was written, with seen holding every title', () => {
  const l = lists({ seen: [1, 2, 3, 4, 5, 0xffffffff], loved: [2], disliked: [3], fileLoved: [4], fileDisliked: [5] }, { seen: [7], loved: [8] }, 300);
  const text = Films.write(l);
  assert.match(text, /^[A-Za-z0-9_-]+$/);
  assert.deepEqual(sorted(Films.read(text)), sorted({ ...l, tv: { ...l.tv, seen: [7, 8] } }));
  /* A title is written in as few lists as will do. */
  assert.equal(Films.write(lists({ seen: [1, 1], loved: [1] })), Films.write(lists({ loved: [1] })));
});

test('200 titles fit in 1,300 characters', () => {
  const some = Array.from({ length: 200 }, (_, i) => Math.imul(i + 1, 2654435761) >>> 0);
  const text = Films.write(lists({ seen: some, loved: some.slice(0, 50), fileLoved: some.slice(50, 90) }, {}, 70000));
  assert.ok(text.length <= 1300, String(text.length));
});

test('damaged, cut short or not ours reads as null, without throwing', () => {
  const text = Films.write(lists({ seen: [1, 2, 3], loved: [2] }, { seen: [9] }, 4));
  for (let n = 0; n < text.length; n++) assert.equal(Films.read(text.slice(0, n)), null, 'cut at ' + n);
  for (let n = 0; n < text.length - 1; n++) assert.equal(Films.read(text.slice(0, n) + (text[n] === 'A' ? 'B' : 'A') + text.slice(n + 1)), null, 'changed at ' + n);
  for (const bad of [undefined, null, 5, '', 'hello', '====', 'a b', '<img>', text + 'AAAA', 'A'.repeat(2e6)]) assert.equal(Films.read(bad), null, String(bad).slice(0, 20));
  /* Right check, wrong contents: an unknown version, a count bigger than what follows, and bytes left over. */
  const forge = bytes => { let h = 0x811c9dc5; for (const b of bytes) h = Math.imul(h ^ b, 0x01000193) >>> 0; return Buffer.from([...bytes, h >>> 24, h >>> 16 & 255, h >>> 8 & 255, h & 255]).toString('base64url'); };
  const none = [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  assert.ok(Films.read(forge(none)));
  assert.equal(Films.read(forge([2, ...none.slice(1)])), null);
  assert.equal(Films.read(forge([1, 255, 255, 255, 127, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0])), null);
  assert.equal(Films.read(forge([1, 5, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0])), null);
  assert.equal(Films.read(forge([...none, 0])), null);
});

test('the films part is found in whatever was pasted', () => {
  const text = Films.write(lists({ seen: [1, 2, 3] }));
  const broken = `${text.slice(0, 5)}\n ${text.slice(5)}`;
  for (const pasted of [text, `films=${text}`, `#films=${text}`, `  https://example.test/app/#films=${broken}\r\n`, `http://x.test/index.html#films= ${text} `]) assert.equal(Films.find(pasted), text, pasted);
  for (const bad of ['', '   ', 'https://example.test/', 'films=', 'not a link!', null]) assert.equal(Films.find(bad), null, String(bad));
});

test('imported loved and disliked titles are saved, and last between visits', () => {
  const local = store(), f = make({ local });
  f.importRows(rows(['The Godfather'], ['Step Brothers', 2], ['Breaking Bad']));
  const m = marks(local);
  assert.deepEqual([Object.keys(m.movie.fileLoved), Object.keys(m.movie.fileDisliked), Object.keys(m.tv.fileLoved)], [['The Godfather|1972'], ['Step Brothers|2008'], ['Breaking Bad|2008']]);
  const next = answer(make({ local }));
  assert.equal(next.pick(next.S.picks[0]).why, 'You loved The Godfather. This is the next one.');
  /* A new import replaces them, and adds to what has been seen. */
  next.importRows(rows(['Heat']));
  assert.deepEqual(Object.keys(marks(local).movie.fileLoved), ['Heat|1995']);
  assert.deepEqual(marks(local).movie.fileDisliked, {});
  assert.ok(marks(local).movie.seen['The Godfather|1972']);
});

test('saved imports count exactly as they did when they were the visit\'s', () => {
  const real = E.picks; let last;
  E.picks = (l, o) => { last = o; return real(l, o); };
  try {
    const local = store(), f = make({ local });
    f.importRows(rows(['The Godfather'], ['Heat'], ['Coco'], ['Step Brothers', 2]));
    answer(make({ local }));
    assert.deepEqual(names(last.people[0].history), ['The Godfather', 'Heat', 'Coco']);
    assert.deepEqual(names(last.people[0].disliked), ['Step Brothers']);
    assert.deepEqual(last.people[0].loved, []);
    const g = make({ local }); assert.ok(g.canShelf());
    g.setShelf(true); answer(g);
    assert.deepEqual(names(last.shelf), ['The Godfather', 'Heat', 'Coco']);
  } finally { E.picks = real; }
});

test('rating a title by hand takes it off the file lists', () => {
  const mine = ['Superbad', 'Booksmart', 'Hot Fuzz', 'Groundhog Day', 'Coco', 'Heat', 'The Godfather', 'Get Out', 'Scream', 'WALL-E'];
  for (const how of ['loved', 'fine', 'no']) {
    const local = store(), f = make({ local });
    f.importRows(rows(...mine.map(t => [t]))); f.setShelf(true); answer(f, 'Comedy');
    const p = f.S.picks.find(p => p.i !== null), key = id(f.pick(p).item);
    assert.ok(marks(local).movie.fileLoved[key]);
    f.rate(p.role, how);
    assert.ok(!marks(local).movie.fileLoved[key], how);
    assert.equal(!!marks(local).movie.loved[key], how === 'loved');
    assert.equal(!!marks(local).movie.disliked[key], how === 'no');
  }
});

/* Made by the flow.js in Git before this change: one import of six known films and one unknown, then picks. */
const BEFORE = {
  local: { 'whatcha-v2': '{"movie":{"seen":{"The Godfather|1972":1,"Heat|1995":1,"Coco|2017":1,"Step Brothers|2008":1,"Scream|1996":1},"loved":{},"disliked":{}},"tv":{"seen":{"Breaking Bad|2008":1},"loved":{},"disliked":{}},"unknown":1}' },
  session: { 'whatcha-now': '{"v":2,"group":null,"guestNote":false,"kind":"movie","n":1,"genre":"Crime","budget":null,"ending":false,"likes":[[0,0]],"seed":0,"skip":[],"picks":[{"role":"safe","i":72,"why":"You loved The Godfather. This is the next one."},{"role":"bridge","i":86,"why":"Not crime, but epic and dark in the way The Godfather is."},{"role":"dare","i":64,"why":"Tense like Heat, but dark. Worth the gamble."}],"tab":0,"asking":null,"shelf":false,"history":{"movie":{"loved":[71,74,112],"disliked":[25]},"tv":{"loved":[0],"disliked":[]}},"note":"IMDb: read 7 titles and recognised 6."}' }
};

test('a visit saved by the version before carries its imported films over', () => {
  const local = store({ ...BEFORE.local }), session = store({ ...BEFORE.session }), was = JSON.parse(BEFORE.session['whatcha-now']);
  const f = make({ local, session });
  assert.deepEqual(f.S.picks, was.picks);
  assert.equal(f.S.note, was.note);
  const at = (kind, a) => a.map(i => id(cats[kind][i]));
  for (const kind of ['movie', 'tv']) {
    assert.deepEqual(Object.keys(marks(local)[kind].fileLoved), at(kind, was.history[kind].loved));
    assert.deepEqual(Object.keys(marks(local)[kind].fileDisliked), at(kind, was.history[kind].disliked));
  }
  assert.equal(marks(local).unknown, 1);
  /* The next visit still has them, and the old copy in this one is gone. */
  assert.ok(!('history' in JSON.parse(session.data['whatcha-now'])));
  assert.ok(make({ local }).canShelf());
});

test('your films: loved, seen and not for me, sorted, and always the owner\'s', () => {
  const local = store(), f = answer(make({ local }));
  assert.deepEqual(f.films(), { loved: [], seen: [], disliked: [] });
  f.importRows(rows(['The Godfather'], ['Step Brothers', 2], ['Scream', 6], ['Breaking Bad']));
  const mine = f.films();
  assert.deepEqual(names(mine.loved), ['Breaking Bad', 'The Godfather']);
  assert.deepEqual(names(mine.seen), ['Scream']);
  assert.deepEqual(names(mine.disliked), ['Step Brothers']);
  assert.deepEqual(mine.loved[0], { kind: 'tv', key: 'Breaking Bad|2008', t: 'Breaking Bad', y: 2008 });
  f.setPeople(2); answer(f, 'Comedy'); f.rate(f.S.picks[0].role, 'loved'); f.importRows(rows(['Heat']), 1);
  assert.deepEqual(f.films(), mine);
});

test('removing a title removes it everywhere and leaves good picks', () => {
  const local = store(), f = make({ local });
  f.importRows(rows(['The Godfather'])); answer(f);
  f.swap('dare');
  const swapped = Object.keys(JSON.parse(local.data['whatcha-swaps']).movie)[0];
  f.S.tab = 1;
  f.forget('movie', 'The Godfather|1972');
  for (const what of ['seen', 'loved', 'disliked', 'fileLoved', 'fileDisliked']) assert.ok(!('The Godfather|1972' in marks(local).movie[what]), what);
  assert.equal(f.S.tab, 1);
  assert.equal(f.S.picks.length, 3);
  assert.doesNotMatch(f.S.picks.map(p => p.why).join(), /You loved/);
  f.forget('movie', swapped);
  assert.deepEqual(JSON.parse(local.data['whatcha-swaps']).movie, {});
  /* A title rated this round may be offered again once removed. */
  const p = f.S.picks[0], key = id(f.pick(p).item);
  f.rate(p.role, 'loved'); const i = f.S.skip[f.S.skip.length - 1];
  f.forget('movie', key); assert.ok(!f.S.skip.includes(i));
});

test('clear everything leaves nothing, and old marks do not come back', () => {
  const local = store({ 'whatcha-v1': JSON.stringify({ seen: { 'Heat|1995': 1 } }) }), session = store(), f = make({ local, session });
  f.importRows(rows(['The Godfather'])); answer(f); f.swap('safe'); f.rate('dare', 'fine');
  assert.ok(f.remindDue());
  f.forgetAll();
  assert.deepEqual(f.films(), { loved: [], seen: [], disliked: [] });
  assert.ok(!f.remindDue());
  assert.deepEqual(Object.keys(local.data), []);
  assert.equal(f.S.genre, undefined); assert.deepEqual(f.S.picks, []); assert.ok(!f.canShelf());
  const next = make({ local, session });
  assert.deepEqual(next.films(), { loved: [], seen: [], disliked: [] });
  assert.equal(next.S.genre, undefined);
});

/* A phone with a little of everything on it. */
function owner(local = store()) {
  const f = make({ local });
  f.importRows(rows(['The Godfather'], ['Heat'], ['Coco'], ['Step Brothers', 2], ['Scream', 6], ['Breaking Bad']));
  answer(f, 'Comedy'); f.rate('safe', 'loved'); f.rate('bridge', 'no'); f.rate('dare', 'fine');
  return f;
}
const count = l => l.loved.length + l.seen.length + l.disliked.length;

test('a link gives a new phone the same films', () => {
  const a = owner(), text = a.filmsText();
  const local = store(), b = make({ local }), mine = a.films();
  assert.deepEqual(b.peek('https://example.test/#films=' + text), { loved: mine.loved.length, seen: mine.seen.length, disliked: mine.disliked.length, missing: 0, fresh: count(mine) });
  assert.equal(local.data['whatcha-v2'], undefined);
  b.addFilms(text);
  assert.deepEqual(b.films(), mine);
  assert.equal(b.peek(text).fresh, 0);
  assert.equal(b.note(), `Added ${count(mine)} titles.`);
  b.addFilms(text); assert.equal(b.note(), 'Everything in that link is already here.');
  assert.deepEqual(b.films(), mine);
  assert.ok(make({ local }).canShelf());
});

test('adding a link loses and changes nothing on this phone', () => {
  const text = owner().filmsText();
  const local = store(), f = make({ local });
  f.importRows(rows(['Heat', 2], ['Arrival'])); answer(f, 'Crime');
  const before = marks(local);
  f.addFilms(text);
  const after = marks(local);
  assert.ok(after.movie.fileDisliked['Heat|1995'] && !after.movie.fileLoved['Heat|1995']);
  for (const kind of ['movie', 'tv']) for (const [what, had] of Object.entries(before[kind])) for (const key in had) assert.ok(after[kind][what][key], what + key);
  assert.ok(after.movie.fileLoved['The Godfather|1972']);
  const seen = new Set(Object.keys(after.movie.seen));
  for (const t of titles(f).filter(Boolean)) assert.ok(!seen.has(id(film(t))), t);
});

test('a title this app does not have is counted, not added', () => {
  const text = Films.write(lists({ seen: [code('Heat'), 12345], loved: [999] }));
  const f = make();
  assert.deepEqual(f.peek(text), { loved: 0, seen: 1, disliked: 0, missing: 2, fresh: 1 });
  f.addFilms(text);
  assert.deepEqual(names(f.films().seen), ['Heat']);
  assert.equal(f.note(), "Added 1 title. 2 aren't in this app.");
  assert.equal(f.peek('nonsense'), null); assert.equal(f.addFilms('nonsense'), null);
});

test('a friend\'s link is used for them this session only', () => {
  const real = E.picks; let last;
  E.picks = (l, o) => { last = o; return real(l, o); };
  try {
    const text = owner().filmsText();
    const local = store(), session = store(), f = make({ local, session });
    assert.equal(f.addFilms(text, 1), null); // nobody else is here
    f.setPeople(2); f.addFilms(text, 1); answer(f, 'Comedy');
    assert.equal(local.data['whatcha-v2'], undefined);
    assert.deepEqual(f.films(), { loved: [], seen: [], disliked: [] });
    assert.ok(last.people[1].history.includes(film('The Godfather')));
    assert.ok(last.people[1].disliked.includes(film('Step Brothers')));
    assert.ok(!(last.people[0].history || []).length);
    assert.match(f.note(), /^Person 2's link: added \d+ titles\. Nothing is saved\.$/);
    assert.match(Views.picks(make({ local, session })), /Your Vibe/);
  } finally { E.picks = real; }
});

test('kept says whether this browser really stores things', () => {
  assert.equal(make().kept, true);
  assert.equal(make({ local: null }).kept, false);
  assert.equal(make({ local: blocked }).kept, false);
  assert.equal(make({ local: { getItem: () => null, setItem() {} } }).kept, false);
  const local = store(); make({ local }); assert.deepEqual(local.data, {});
});

test('the reminder is due once, after rating something alone', () => {
  const local = store(), f = answer(make({ local }), 'Comedy');
  assert.ok(!f.remindDue());
  f.swap('safe'); assert.ok(!f.remindDue());
  f.rate('safe', 'fine'); assert.ok(f.remindDue()); assert.ok(make({ local }).remindDue());
  f.reminded(); assert.ok(!f.remindDue());
  f.rate('dare', 'loved'); assert.ok(!make({ local }).remindDue());
  const g = make(); g.setPeople(2); answer(g, 'Comedy'); g.rate('safe', 'fine'); assert.ok(!g.remindDue());
});

test('another tab\'s films are not written over', () => {
  const local = store(), a = answer(make({ local }), 'Comedy'), b = make({ local });
  b.addFilms(Films.write(lists({ seen: [Films.code('movie', a.pick(a.S.picks[0]).item)] })));
  const had = titles(a)[0];
  a.reload();
  assert.ok(!titles(a).includes(had));
  a.rate('dare', 'fine');
  assert.ok(marks(local).movie.seen[id(film(had))]);
});

/* ---------- Screens ---------- */
test('the genre screen offers Your films only when there are some', () => {
  const f = make();
  assert.doesNotMatch(Views.genre(f), /Your films|Credits/);
  assert.match(Views.genre(f), />Use my ratings<.*>About</s);
  f.importRows(rows(['Heat']));
  assert.match(Views.genre(f), />Use my ratings<.*data-open="films".*>Your films<.*>About</s);
});

test('the films sheet lists every title with its own Remove button', () => {
  const f = owner(), html = Views.films(f);
  for (const word of ['Loved', 'Seen', 'Not for me', 'Kept on this device.', 'Save my films', 'Clear everything', 'Anyone who has it can see them.']) assert.ok(html.includes(word), word);
  assert.match(html, /aria-label="Remove The Godfather \(1972\)"/);
  assert.ok(Views.films(make({ local: blocked })).includes('Nothing kept yet.'));
  const g = make({ local: blocked }); g.importRows(rows(['Heat']));
  assert.match(Views.films(g), /won&#39;t remember|won't remember/);
  const bad = make({ local: store({ 'whatcha-v2': JSON.stringify({ movie: { seen: { '<img src=x onerror=1>"|2000': 1 } } }) }) });
  assert.ok(!Views.films(bad).includes('<img'));
});

test('opening a link asks, unless it is damaged or already here', () => {
  const a = owner(), text = a.filmsText(), f = make();
  assert.match(Views.add(f, text), /Add these films\?.*data-add>Add them<.*data-close>Not now</s);
  assert.ok(Views.add(f, text.slice(0, -3)).includes('That link is incomplete. Ask for it again, or copy all of it.'));
  const here = Views.add(a, text);
  assert.ok(here.includes('Everything in that link is already here.') && !here.includes('data-add'));
  assert.ok(!Views.add(f, Films.write(lists({ seen: [1] }))).includes('data-add'));
});

test('about says what is private, and names only the data in use', () => {
  const html = Views.about(make());
  assert.ok(html.includes('This product uses the TMDB API but is not endorsed or certified by TMDB.'));
  assert.ok(html.includes('https://openfontlicense.org'));
  assert.ok(html.includes('never uploaded'));
  assert.doesNotMatch(html, /IMDb non-commercial datasets|Plot/);
  const full = { movie: cats.movie.map((f, i) => ({ ...f, id: 'tt' + i })), tv: cats.tv };
  assert.match(Views.about(make({ cats: full })), /IMDb non-commercial datasets.*Movie Plot Embeddings Dataset/s);
});

test('about shows TMDB\'s logo, below the app\'s own name, beside the credit', () => {
  const html = Views.about(make());
  assert.match(html, />Sofa Says<\/h2>/);
  assert.ok(html.includes("Picking shouldn't take all night."));
  assert.match(html, /<a class="logo" href="https:\/\/www\.themoviedb\.org"[^>]*><img src="next\/tmdb\.svg" alt="TMDB" width="56" height="24"><\/a>/);
  assert.ok(html.includes('This product uses the TMDB API but is not endorsed or certified by TMDB.'));
  const headers = fs.readFileSync(__dirname + '/../web/_headers', 'utf8');
  assert.match(headers, /^\/next\/tmdb\.svg\r?\n\s+! Content-Security-Policy$/m);
});

test('the history sheet takes a pasted link', () => {
  assert.match(Views.history(make()), /Or paste your saved link.*data-link.*data-paste>Paste</s);
});

test('the reminder says how to reach the home screen, where there is a way', () => {
  const f = owner();
  assert.match(Views.reminder(f, 'ios'), /7 days.*Tap Share, then "Add to Home Screen"/s);
  assert.match(Views.reminder(f, 'prompt'), /data-install/);
  assert.doesNotMatch(Views.reminder(f, null), /Home Screen|home screen|data-install/);
  for (const home of ['ios', 'prompt', null]) assert.match(Views.reminder(f, home), /Save my films/);
});

/* ---------- The files that ship ---------- */
test('nothing inline, so the security headers hold', () => {
  const html = fs.readFileSync(__dirname + '/../web/index.html', 'utf8'), headers = fs.readFileSync(__dirname + '/../web/_headers', 'utf8');
  assert.doesNotMatch(html, /<script(?![^>]*\ssrc=)|<style|\sstyle=|\son\w+=/);
  assert.match(html, /<link rel="manifest" href="manifest.webmanifest" crossorigin="use-credentials">/);
  assert.match(html, /<meta name="description"/);
  assert.match(html, /<meta name="theme-color" content="#231116">/);
  for (const part of ["default-src 'self'", "connect-src 'self'", "img-src 'self' https://image.tmdb.org https://static.tvmaze.com", "frame-ancestors 'none'", "form-action 'none'", 'X-Content-Type-Options: nosniff', 'Referrer-Policy: no-referrer']) assert.ok(headers.includes(part), part);
  const manifest = JSON.parse(fs.readFileSync(__dirname + '/../web/manifest.webmanifest', 'utf8'));
  assert.deepEqual([manifest.display, manifest.start_url, manifest.scope, manifest.theme_color, manifest.background_color], ['standalone', './', './', '#231116', '#231116']);
  assert.ok(manifest.icons.some(i => i.purpose === 'maskable' && i.sizes === '512x512'));
  for (const i of manifest.icons) assert.equal(fs.readFileSync(__dirname + '/../web/' + i.src).readUInt32BE(16), +i.sizes.split('x')[0], i.src);
});

test('a link is found inside a longer message, whole or broken over lines', () => {
  const empty = { seen: [], loved: [], disliked: [], fileLoved: [], fileDisliked: [] };
  const text = Films.write({ movie: { ...empty, loved: [1, 2, 3], seen: [1, 2, 3, 4] }, tv: empty, unknown: 0 });
  const url = 'https://example.com/#films=' + text;
  for (const said of [url, `My films: ${url} Sent from my iPhone`, `films=${text}\nsee you`, `${url.slice(0, 40)}\n${url.slice(40)}`, ` ${text} `]) assert.equal(Films.find(said), text, said);
});

/* ---------- The QR code ---------- */
const QR = () => require('../web/next/qr.js');

test('Your films offers a QR code beside Save, except when the page is a file', () => {
  const f = owner();
  assert.match(Views.films(f, true), /data-save>Save my films<\/button><button class="btn" data-qr>Show QR code<\/button>/);
  assert.doesNotMatch(Views.films(f, false), /QR|data-qr/);
  assert.match(Views.films(f, false), /class="btn main" data-save>Save my films</);
  assert.doesNotMatch(Views.films(make(), true), /data-qr/);
});

test('the code sheet has its heading and two buttons, the link and back to Your films', () => {
  const html = Views.qr();
  assert.match(html, /<h2 id="sheet-title">Scan with your other device<\/h2>/);
  assert.equal(html.match(/<button/g).length, 2);
  assert.match(html, /data-return>Back</);
});

test('a code is a square of the right size, with its warning', () => {
  const { made, html } = Views.code(QR(), 'https://example.test/#films=abc');
  assert.equal(made.size, 17 + 4 * 2);
  assert.match(html, /<canvas role="img" aria-label="QR code with your films"><\/canvas>/);
  assert.ok(html.includes('Anyone who scans it can see your list.'));
});

test('a list too long for a code says so, and a missing library says so', () => {
  const long = Views.code(QR(), 'https://example.test/#films=' + 'a'.repeat(1400));
  assert.equal(long.made, undefined);
  assert.match(long.html, /^<p class="status">Your list is too long for a code\. Use the link instead\.<\/p>$/);
  assert.equal(Views.code(QR(), 'a'.repeat(1273)).made.size, 17 + 4 * 25); /* version 25 is the last */
  assert.equal(Views.code(QR(), 'a'.repeat(1274)).made, undefined);
  assert.match(Views.code(undefined, 'a').html, /^<p class="status">The code couldn't be made\. Use the link instead\.<\/p>$/);
});

test('about credits the QR library, and its licence ships with it', () => {
  assert.match(Views.about(make()), /SIL Open Font License<\/a>\.<\/p>\n<p>QR codes: <a href="https:\/\/github\.com\/davidje13\/lean-qr"[^>]*>lean-qr<\/a>, MIT License\.<\/p>/);
  const text = fs.readFileSync(__dirname + '/../web/next/qr.js', 'utf8');
  for (const part of ['lean-qr 2.7.4', 'https://github.com/davidje13/lean-qr', 'MIT License', 'Copyright (c) 2021-2025 David Evans', 'The above copyright notice and this permission notice shall be included', 'OUT OF OR IN CONNECTION WITH THE SOFTWARE']) assert.ok(text.includes(part), part);
  assert.doesNotMatch(fs.readFileSync(__dirname + '/../web/index.html', 'utf8'), /qr\.js/);
});

test('someone with only one phone is offered the link where the code is shown', () => {
  assert.match(Views.qr(), /<button[^>]* data-save[^>]*>Only have this device\? Send the link</);
  assert.match(Views.qr(), /class="status saved"/);
});

test('an empty link field offers to paste', () => {
  const flow = Flow.create({ cats, local: store(), session: store() });
  assert.match(Views.history(flow), /data-paste[^>]*>Paste</);
});
