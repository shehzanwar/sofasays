/* The app's state and rules. No page code here, so Node can test it.
   Titles are kept by their index i, because the state goes through JSON. */
(function (root) {
  const E = root.Engine || require('../engine.js'), TV = root.TV || require('../tv-engine.js'), I = root.Importers || require('../importers.js'), F = root.Films || require('./films.js'), R = root.Reason || require('./reason.js');
  const MARKS = 'whatcha-v2', OLD = 'whatcha-v1', NOW = 'whatcha-now', SWAPS = 'whatcha-swaps', REMIND = 'whatcha-reminder', WAIT = 'whatcha-waiting', SHOWN = 'whatcha-shown';
  /* How long "Swap" hides a title, and how long a group's session lasts. */
  const NIGHT = 12 * 60 * 60 * 1000;
  /* How long a film that was suggested steps aside for a near equal. */
  const WEEK = 7 * 24 * 60 * 60 * 1000;
  const KINDS = ['movie', 'tv'], MARK = ['seen', 'loved', 'disliked'];
  /* The loved and disliked titles from the owner's last import, kept beside the ones rated by hand. */
  const FILE = ['fileLoved', 'fileDisliked'], KEPT = [...MARK, ...FILE];
  /* Kept beside them, and never in the link: the file's ratings, and the titles the owner called fine by hand. */
  const BESIDE = ['fileRating', 'fine'];
  /* No real file is longer than this. */
  const MOST = 20000;
  /* What each pick is called on screen. The code keeps the short names. */
  /* A show's third pick is a different length, not a gamble, but the brand's three names stay the same. */
  const ROLE = { safe: 'Your Vibe', bridge: 'Switch It Up', dare: 'Hear Me Out', start: 'Your Vibe', quick: 'Hear Me Out', long: 'Hear Me Out' };
  /* How near a loved title must be before a reason mentions it, as a cosine. About 1 pair of films in 100 is this close. */
  const CLOSE = 0.84;
  const TIME = { weekend: 'A weekend', weeks: 'A few weeks', long: 'The long haul', any: 'No limit' };

  const id = f => f.t + '|' + f.y;
  const known = f => f.k >= 0.8 && f.q >= 0.8;
  const obj = x => x !== null && typeof x === 'object' && !Array.isArray(x);
  const whole = x => Number.isInteger(x) && x >= 0;
  const stars = x => typeof x === 'number' && x >= 0 && x <= 10;
  const text = (x, most) => typeof x === 'string' && x.length > 0 && x.length <= most;
  const read = (store, key) => { try { return store.getItem(key); } catch { return null; } };
  const write = (store, key, value) => { try { store.setItem(key, JSON.stringify(value)); return true; } catch { return false; } };
  const erase = (store, key) => { try { store.removeItem(key); } catch {} };
  /* Whether this browser really is storing things: private windows and blocked storage can look as if they do. */
  function stores(store) {
    const key = 'whatcha-test';
    try { store.setItem(key, '1'); const ok = store.getItem(key) === '1'; store.removeItem?.(key); return ok; } catch { return false; }
  }
  const parse = text => { try { return JSON.parse(text); } catch { return null; } };

  /* Whether the saved round can only be read with the longer film list: its groups and picks came from it,
     or it holds a film past the first `first`. */
  function needsMore(session, first) {
    const s = parse(read(session, NOW));
    if (!obj(s)) return false;
    const past = some => Array.isArray(some) && some.some(i => i >= first);
    return (s.kind === 'movie' && ((s.long === true && s.genre !== undefined) || past(s.skip) || (Array.isArray(s.picks) && past(s.picks.map(p => p?.i)))))
      || Object.values(s.group?.guests || {}).some(x => MARK.some(what => past(x?.movie?.[what])));
  }

  /* `longer` is the longer film list, when the saved round needs it from the start. Otherwise it comes later, to grow(). */
  function create({ cats, longer = null, local = null, session = null, day = 0, visit = 0, now = Date.now, zone, languages }) {
    let kept = stores(local), coming = null, short = false;
    /* The films built in come first in the longer list. `full` is the IMDb catalog, which the longer list is not. */
    const first = cats.movie.length, full = !!cats.movie[0]?.id;
    cats = { ...cats, ...(longer ? { movie: longer } : {}) };
    /* Stamped within the last 12 hours. A stamp from the future means the clock went back, so it no longer counts. */
    const live = t => { const age = now() - t; return age >= -60000 && age < NIGHT; };
    const blank = () => ({ movie: { seen: {}, loved: {}, disliked: {} }, tv: { seen: {}, loved: {}, disliked: {} } });
    const turn = (some, at) => some[((at % some.length) + some.length) % some.length];
    const fresh = () => ({ v: 2, group: null, guestNote: false, kind: 'movie', n: 1, genre: undefined, niche: undefined, budget: null, ending: false, likes: [], seed: 0, skip: [], picks: [], tab: 0, asking: null, shelf: false, note: '' });

    /* Marks outlast the visit. Anything unreadable counts as no marks. */
    function loadMarks() {
      /* average: what the owner's file rates films, and shows, on average. null until a file has said. */
      const marks = { ...blank(), unknown: 0, average: null };
      for (const kind of KINDS) for (const what of [...FILE, ...BESIDE]) marks[kind][what] = {};
      const copy = (into, from) => { if (obj(from)) for (const k in from) if (from[k]) into[k] = 1; };
      const saved = read(local, MARKS);
      if (saved !== null) {
        const m = parse(saved);
        for (const kind of KINDS) {
          for (const what of [...KEPT, 'fine']) copy(marks[kind][what], m?.[kind]?.[what]);
          const ratings = m?.[kind]?.fileRating;
          if (obj(ratings)) for (const k in ratings) if (stars(ratings[k])) marks[kind].fileRating[k] = ratings[k];
        }
        if (whole(m?.unknown)) marks.unknown = m.unknown;
        if (obj(m?.average) && KINDS.every(kind => stars(m.average[kind]))) marks.average = { movie: m.average.movie, tv: m.average.tv };
      }
      else { const old = parse(read(local, OLD)); for (const what of ['seen', 'loved']) copy(marks.movie[what], old?.[what]); }
      return marks;
    }

    /* The owner's rows that no title here matched, kept to try again.
       Saved data is read as if hostile: a row that isn't right is left out. */
    function loadWaiting() {
      const saved = parse(read(local, WAIT)), rows = [];
      if (obj(saved) && saved.v === 1 && Array.isArray(saved.rows)) for (const row of saved.rows.slice(0, MOST)) {
        if (!Array.isArray(row) || row.length !== 5) continue;
        const [title, year, id, rating, type] = row;
        if (text(title, 300) && (year === null || (whole(year) && year < 3000)) && (id === null || text(id, 20))
          && (rating === null || stars(rating)) && ['movie', 'tv', null].includes(type)) rows.push({ title, year, id, rating, type });
      }
      return { rows };
    }

    /* The narrower kinds on offer in a genre. Slow on the full catalog, so each is worked out once. */
    const narrow = new Map();
    function nichesOf(kind, genre) {
      const key = `${kind}|${genre}`;
      if (!narrow.has(key)) narrow.set(key, genre ? E.niches(cats[kind], genre) : []);
      return narrow.get(key);
    }

    /* A saved round is used only if every part of it still makes sense. */
    function loadState() {
      const saved = parse(read(session, NOW));
      if (!obj(saved)) return fresh();
      const s = { ...fresh(), ...saved };
      if (!KINDS.includes(s.kind)) return fresh();
      const at = (kind, i) => whole(i) && i < cats[kind].length, all = (kind, a) => Array.isArray(a) && a.every(i => at(kind, i));
      const ok = [1, 2, 3].includes(s.n)
        && (s.genre == null || cats[s.kind].some(f => f.g.includes(s.genre)))
        && (s.budget === null || Object.hasOwn(TIME, s.budget))
        && typeof s.ending === 'boolean' && typeof s.shelf === 'boolean' && typeof s.note === 'string'
        && whole(s.seed) && whole(s.tab) && (s.asking === null || Object.hasOwn(ROLE, s.asking))
        && Array.isArray(s.likes) && s.likes.length <= s.n && s.likes.every(l => l === 'any' || (Array.isArray(l) && l.length === 2 && l.every(whole)))
        && all(s.kind, s.skip)
        && Array.isArray(s.picks) && s.picks.every(p => obj(p) && Object.hasOwn(ROLE, p.role) && typeof p.why === 'string' && (p.i === null || at(s.kind, p.i)) && (p.say === undefined || (obj(p.say) && typeof p.say.text === 'string' && typeof p.say.short === 'string' && Array.isArray(p.say.names))))
        /* Only visits saved by the version before have this. */
        && (s.history === undefined || KINDS.every(k => all(k, s.history?.[k]?.loved) && all(k, s.history?.[k]?.disliked)));
      if (!ok || (s.niche != null && !nichesOf(s.kind, s.genre).includes(s.niche))) return fresh();
      /* A visit from before niches is already past the question, so it counts as "Any". */
      if (s.niche === undefined && (s.budget !== null || s.likes.length)) s.niche = null;
      s.v = saved.v;
      const g = s.group;
      const good = obj(g) && g.n === s.n && s.n > 1 && typeof g.at === 'number'
        && KINDS.every(k => MARK.every(what => obj(g.marks?.[k]?.[what])))
        && obj(g.guests) && Object.entries(g.guests).every(([who, x]) => +who >= 1 && +who < s.n && whole(x?.unknown) && KINDS.every(k => MARK.every(what => all(k, x[k]?.[what]))));
      if (!good) s.group = null;
      return s;
    }

    /* What has been swapped away, by kind: title and year, and when. Old entries are dropped. */
    function loadSwaps() {
      const swaps = { movie: {}, tv: {} }, saved = parse(read(local, SWAPS));
      for (const kind of KINDS) if (obj(saved?.[kind])) for (const [key, t] of Object.entries(saved[kind])) if (typeof t === 'number' && live(t)) swaps[kind][key] = t;
      return swaps;
    }

    /* When each film was suggested to the owner, by title and year, over the last week. It says nothing about taste, and is
       kept apart from marks, ratings and swaps. Older entries are dropped as it is read, and it never goes in the link. */
    const within = t => { const age = now() - t; return age >= -60000 && age <= WEEK; };
    function saveShown(some) { if (Object.keys(some).length) write(local, SHOWN, some); else erase(local, SHOWN); }
    function loadShown() {
      const text = read(local, SHOWN), saved = parse(text), out = {};
      if (obj(saved)) for (const [key, times] of Object.entries(saved)) {
        const some = Array.isArray(times) ? times.filter(t => typeof t === 'number' && within(t)).slice(-16) : [];
        if (some.length) out[key] = some;
      }
      if (text !== null && text !== JSON.stringify(out)) saveShown(out);
      return out;
    }

    const marks = loadMarks(), swaps = loadSwaps(), S = loadState();
    let waiting = loadWaiting(), shown = loadShown();
    const list = () => cats[S.kind], isTV = () => S.kind === 'tv';
    const save = () => {
      if (cats.movie.length > first) S.long = true; else delete S.long;
      write(session, NOW, S);
    };
    /* Marks matter most: if there is no room, what was suggested goes first, then the waiting rows. */
    const saveMarks = () => {
      if (write(local, MARKS, marks)) return true;
      for (const key of [SHOWN, WAIT]) {
        erase(local, key);
        if (write(local, MARKS, marks)) return true;
      }
      return kept = false;
    };
    /* Rows that can't be written are dropped from storage too, so an earlier file's don't stay behind. */
    function saveWaiting() {
      const rows = waiting.rows.map(r => [r.title, r.year, r.id, r.rating, r.type]);
      if (rows.length && write(local, WAIT, { v: 1, rows })) return true;
      erase(local, WAIT);
      return !rows.length;
    }
    const at = ids => ids.map(i => list()[i]);
    const byKey = {};
    function index(kind) {
      byKey[kind] = new Map();
      for (const f of cats[kind]) if (!byKey[kind].has(id(f))) byKey[kind].set(id(f), f);
    }
    KINDS.forEach(index);
    /* The titles in a file list, in the file's order. Ones this catalog doesn't have are left out. */
    const filed = (what, kind = S.kind) => Object.keys(marks[kind][what]).map(key => byKey[kind].get(key)).filter(Boolean);
    const keys = (kind, films) => Object.fromEntries(films.map(f => [id(cats[kind][f]), 1]));

    /* Loved, fine or "not for me", said in the app. It outranks whatever a file says. */
    const byHand = (kind, key) => ['loved', 'disliked', 'fine'].some(what => marks[kind][what][key]);
    /* A file brought in before films and shows had their own averages: work both out from the ratings kept, and read those
       ratings again. A title with no rating kept stays as it was. */
    function separate() {
      if (marks.average) return;
      const rows = [...KINDS.flatMap(kind => Object.values(marks[kind].fileRating).map(rating => ({ rating, type: kind }))), ...waiting.rows];
      if (!rows.some(r => r.rating !== null)) return;
      marks.average = Object.fromEntries(KINDS.map(kind => [kind, I.average(rows, kind)]));
      if (!KINDS.some(kind => Object.keys(marks[kind].fileRating).length)) return; // only waiting rows, so nothing saved changes
      for (const kind of KINDS) {
        const m = marks[kind], ratings = m.fileRating;
        for (const key of Object.keys(ratings)) if (byHand(kind, key)) delete ratings[key];
        for (const [what, how] of [['fileLoved', 'loved'], ['fileDisliked', 'disliked']]) {
          const was = m[what], all = [...new Set([...Object.keys(ratings), ...Object.keys(was)])].filter(key => !byHand(kind, key));
          m[what] = Object.fromEntries(all.filter(key => Object.hasOwn(ratings, key) ? I.verdict(ratings[key], marks.average[kind]) === how : was[key]).map(key => [key, 1]));
        }
      }
      saveMarks();
    }
    /* Try the waiting rows against the titles here now. A title that already has a mark keeps it. */
    function sweep(kinds = KINDS) {
      const left = new Set(waiting.rows);
      for (const kind of kinds) for (const { film, row } of I.match(waiting.rows, cats[kind], kind).hits) {
        if (!left.delete(row)) continue;
        const key = id(film), m = marks[kind];
        if (has(kind, key)) continue;
        m.seen[key] = 1;
        const said = I.verdict(row.rating, marks.average?.[kind] ?? 0);
        if (said) m[said === 'loved' ? 'fileLoved' : 'fileDisliked'][key] = 1;
        if (row.rating !== null) m.fileRating[key] = row.rating;
      }
      const found = waiting.rows.length - left.size;
      if (!found) return;
      marks.unknown = Math.max(0, marks.unknown - found);
      waiting.rows = [...left];
      if (saveMarks()) saveWaiting();
    }

    separate();
    /* A visit saved by the version before held the imported titles itself. */
    if (S.history) {
      let carried = false;
      for (const kind of KINDS) for (const [what, from] of [['fileLoved', 'loved'], ['fileDisliked', 'disliked']]) {
        const had = S.history[kind][from];
        if (!had.length) continue;
        Object.assign(marks[kind][what], keys(kind, had));
        Object.assign(marks[kind].seen, keys(kind, had));
        carried = true;
      }
      if (carried) saveMarks();
      delete S.history;
      save();
    }

    function saveSwaps() {
      for (const kind of KINDS) for (const key in swaps[kind]) if (!live(swaps[kind][key])) delete swaps[kind][key];
      write(local, SWAPS, swaps);
    }
    const hidden = () => list().filter(f => Object.hasOwn(swaps[S.kind], id(f)) && live(swaps[S.kind][id(f)])).map(f => f.i);

    /* A group's ratings and guests' files last until the number of people changes, or 12 hours, or the visit ends. */
    function endGroup() {
      S.group = null;
      if (S.guestNote) { S.note = ''; S.guestNote = false; }
    }
    function together() {
      if (S.group && (S.group.n !== S.n || !live(S.group.at))) endGroup();
      return S.group;
    }
    const join = () => together() || (S.group = { n: S.n, at: now(), marks: blank(), guests: {} });
    const note = () => { together(); return S.note; };

    /* The owner's saved marks, and the ones this group has made together. */
    const own = what => list().filter(f => marks[S.kind][what][id(f)]);
    const shared = what => { const g = together(); return g ? list().filter(f => g.marks[S.kind][what][id(f)]) : []; };
    const guest = person => together()?.guests[person];
    const guests = () => Object.values(together()?.guests || {});
    const union = (...some) => [...new Set(some.flat())];
    /* Titles nobody should be offered. */
    const allSeen = () => union(...MARK.map(own), ...MARK.map(shared), ...guests().map(x => at(x[S.kind].seen)));

    /* How many films a person has told us about: marked in any way, or a row in their file. */
    function told(person) {
      const theirs = person ? guest(person) : null, keys = new Set();
      for (const from of [person ? null : marks.movie, together()?.marks.movie]) if (from) for (const what of MARK) for (const k in from[what]) keys.add(k);
      for (const i of theirs?.movie.seen || []) keys.add(id(cats.movie[i]));
      return keys.size + (person ? theirs?.unknown || 0 : marks.unknown);
    }

    const niches = () => nichesOf(S.kind, S.genre);
    const steps = () => ['genre', ...(niches().length ? ['niche'] : []), ...(isTV() ? ['time'] : []), ...Array.from({ length: S.n }, (_, i) => 'like' + i), 'picks', 'compare'];
    const answered = step => step === 'genre' ? S.genre !== undefined : step === 'niche' ? S.niche !== undefined : step === 'time' ? S.budget !== null : S.likes[+step.slice(4)] != null;
    function reach(step) {
      const all = steps(), to = all.indexOf(step);
      if (to < 0) return 'genre';
      const open = all.slice(0, to).find(s => s !== 'picks' && !answered(s));
      if (open) return open;
      /* Compare only shows what there is: it makes nothing and fills nothing. With no picks, or only one, it is the picks. */
      if (step === 'compare') return S.picks.length > 1 ? step : reach('picks');
      /* A change of time or ending clears the picks. Make them again so the picks screen is never blank. */
      if (step === 'picks') { if (S.picks.length) refill(); else { makePicks(); save(); } }
      return step;
    }
    /* The one way the chosen pick changes: by a swipe, a tap or an arrow key. */
    function choose(i) {
      if (!whole(i) || i >= S.picks.length || i === S.tab) return false;
      S.tab = i; save();
      return true;
    }
    const beside = (step, by) => { const all = steps(), i = all.indexOf(step); return i < 0 ? null : all[i + by] ?? null; };

    function genres() {
      const count = E.genresOf(list());
      return Object.keys(count).filter(g => count[g] >= 7).sort((a, b) => count[b] - count[a]).slice(0, 14);
    }
    /* What can be shown as a poster. The opening screen keeps to the first films. A genre's come from a held list too,
       so the tap shows the same one as the screen after it. */
    const posters = genre => genre ? ((!isTV() && coming) || list()).filter(f => !f.teach && E.inGenre(f, genre)) : isTV() ? list() : list().slice(0, first);
    /* The poster a screen opens on: a new one each visit on the first screen, and each day for a genre.
       The owner doesn't want RRR to be the first thing people see. */
    function face(genre) {
      const pool = posters(genre), famous = pool.filter(f => known(f) && (genre || f.t !== 'RRR'));
      return famous.length ? turn(famous, genre ? day : visit) : [...pool].sort((a, b) => b.k * b.q - a.k * a.q)[0] || null;
    }
    /* The well-known titles that can take turns on the opening screen. */
    const faces = genre => posters(genre).filter(known);
    function showsSeen() {
      const g = together(), seen = new Set(cats.tv.filter(f => MARK.some(what => marks.tv[what][id(f)] || g?.marks.tv[what][id(f)])));
      for (const x of guests()) for (const i of x.tv.seen) seen.add(cats.tv[i]);
      return seen;
    }
    /* Whether this genre has a show to start for a time answer. "No limit" is always offered. */
    const offered = (budget, seen = showsSeen()) => budget === 'any' || cats.tv.some(s => E.inGenre(s, S.genre) && !seen.has(s) && TV.fits(s, budget, S.ending));

    /* One show to stand for each time answer on offer: in the genre if it has one, then not used yet, then well known.
       The narrowest answers choose first, so the wide ones don't use up their shows. */
    function times() {
      const used = new Set(), shows = {}, seen = showsSeen();
      for (const budget of ['weekend', 'long', 'weeks', 'any']) {
        const all = cats.tv.filter(s => TV.fits(s, budget, S.ending)), unseen = all.filter(s => !seen.has(s)), open = unseen.length ? unseen : all;
        const rank = s => (E.inGenre(s, S.genre) ? 4 : 0) + (used.has(s) ? 0 : 2) + (known(s) ? 1 : 0), best = Math.max(...open.map(rank));
        const item = open.length ? turn(open.filter(s => rank(s) === best), day) : null;
        if (item) used.add(item);
        shows[budget] = item;
      }
      return Object.entries(TIME).filter(([budget]) => offered(budget, seen)).map(([budget, label]) => {
        const item = shows[budget], length = item ? TV.facts(item, S.ending).length : '';
        return { id: budget, label, item, length: length.charAt(0).toLowerCase() + length.slice(1) };
      });
    }

    /* Grouping is slow on the full catalog and always the same, so each screen of it is worked out once. */
    const made = new Map();
    function kinds(seed = S.seed) {
      const key = `${S.kind}|${S.genre}|${S.niche || ''}|${seed}`;
      if (!made.has(key)) made.set(key, E.groups(list(), S.genre, { seed, niche: S.niche, avoid: S.niche ? [] : niches() }));
      return made.get(key);
    }
    /* The group a person tapped. "Surprise me" gives each person a different one, changing with the day. */
    function groupOf(person) {
      const like = S.likes[person], tapped = Array.isArray(like) ? kinds(like[0])[like[1]] : null;
      if (tapped) return tapped;
      const all = kinds(0);
      return all.length ? turn(all, person + day) : null;
    }

    /* Films suggested to the owner on earlier nights of the week. Tonight's don't count, nor the ones on screen, so working
       the picks out again doesn't shuffle them. A group, or a friend picking from the owner's films, neither uses this nor adds to it. */
    const alone = () => !isTV() && S.n === 1 && !(S.shelf && canShelf());
    function recent() {
      const here = new Set(S.picks.map(p => p.i));
      return new Set(alone() ? list().filter(f => Object.hasOwn(shown, id(f)) && !here.has(f.i) && shown[id(f)].some(t => within(t) && !live(t))).map(f => f.i) : []);
    }
    function remember() {
      if (!alone()) return;
      for (const key in shown) { shown[key] = shown[key].filter(within); if (!shown[key].length) delete shown[key]; }
      for (const p of S.picks) if (p.i !== null) {
        const key = id(list()[p.i]), times = Object.hasOwn(shown, key) ? shown[key] : [];
        if (!times.some(live)) shown[key] = [...times, now()]; // once a night is enough
      }
      saveShown(shown);
    }

    /* The engine's picks for the answers so far, leaving out `skip`, what is swapped away (if `hide`) and,
       unless `reuse`, the examples on screen. Everyone's taste is their own. Person 1 owns the phone. */
    function run(skip, reuse = false, only = null, budget = S.budget, hide = true, niche = S.niche || null) {
      together();
      const groups = Array.from({ length: S.n }, (_, i) => groupOf(i)), examples = [...new Set(groups.flatMap(g => g ? g.films : []))];
      const history = { loved: filed('fileLoved'), disliked: filed('fileDisliked') }, shelf = S.shelf && canShelf();
      const inGenre = films => films.filter(f => E.inGenre(f, S.genre));
      const mine = shelf ? [] : inGenre(own('loved')), ours = shelf ? [] : inGenre(shared('loved'));
      const people = groups.map((g, i) => {
        const theirs = i ? guest(i)?.[S.kind] : null;
        const disliked = i ? union(at(theirs?.disliked || []), shared('disliked')) : union(own('disliked'), shared('disliked'), shelf ? [] : history.disliked);
        return {
          group: g?.center, loved: union(i ? [] : mine, ours), told: told(i),
          history: i ? at(theirs?.loved || []) : shelf ? [] : history.loved,
          ...(!i || disliked.length ? { [isTV() ? 'dropped' : 'disliked']: disliked } : {})
        };
      });
      /* In a group, reasons compare with the posters people tapped, if anyone tapped one. */
      const tapped = S.n > 1 ? union(S.likes.flatMap((like, i) => Array.isArray(like) ? groups[i]?.films || [] : [])) : [];
      const seen = allSeen();
      const o = {
        genre: S.genre, niche, without: niche ? undefined : S.niche || undefined, people, only, seen: new Set(seen.map(f => f.i)),
        skip: new Set([...skip, ...(hide ? hidden() : []), ...(shelf || reuse ? [] : examples.map(f => f.i))]),
        anchors: tapped.length ? tapped : union(examples, mine, ours)
      };
      if (isTV()) return TV.picks(list(), { ...o, budget, ending: S.ending });
      /* The shelf ignores what the owner has seen, so "not for me", and what a group or a guest has seen, come off here. */
      const out = new Set([...own('disliked'), ...MARK.flatMap(shared), ...guests().flatMap(x => at(x.movie.seen))]);
      return E.picks(list(), { ...o, recent: recent(), shelf: shelf ? history.loved.filter(f => !out.has(f)) : null });
    }
    const pack = (role, p) => p ? { role, i: p.film.i, why: p.why, ...(p.next ? { next: p.next.i } : {}), ...(p.less ? { less: p.less } : {}) } : { role, i: null, why: '' };
    /* These titles, and the rest of any series among them. */
    const kin = ids => { const series = new Set(at(ids).map(f => f.s).filter(Boolean)); return [...ids, ...list().filter(f => series.has(f.s)).map(f => f.i)]; };
    /* A place with nothing in the niche is filled from the wider genre, and says so. Switch It Up leaves the genre anyway.
       The main pick shouldn't be empty just because every title left is one of the examples, so it may be one of them.
       `taken` is what mustn't come back, and `others` what the other places hold. The engine never compares a title
       with itself in the reason. */
    function find(role, found, taken, others, only = null, budget = S.budget, hide = true) {
      const hit = found.find(p => p.role === role);
      if (hit) return hit;
      const skip = [...taken, ...kin(others)];
      if (S.niche && role !== 'bridge') {
        const wide = run(skip, false, only, budget, hide, null).find(p => p.role === role);
        if (wide) return E.inNiche(wide.film, S.niche) ? wide : { ...wide, less: S.niche, why: `Less ${S.niche}. ${wide.why}`.trim() };
      }
      if ((role !== 'safe' && role !== 'start') || (S.shelf && canShelf())) return;
      return run(skip, true, only, budget, hide).find(p => p.role === role);
    }
    /* Always three roles, so a role with nothing left still has its place. */
    function fill(skip, budget = S.budget, hide = true) {
      const found = run(skip, false, null, budget, hide), third = isTV() ? ['start', 'bridge', budget === 'weekend' ? 'long' : 'quick'] : ['safe', 'bridge', 'dare'];
      /* Each place filled here is off the table for the next. */
      const others = found.map(p => p.film.i);
      return third.map(role => {
        const p = find(role, found, skip, others, null, budget, hide);
        if (p) others.push(p.film.i);
        return pack(role, p);
      });
    }
    /* What could go in one place, with the other two left as they are. */
    function place(role, hide = true) {
      const others = S.picks.filter(p => p.role !== role && p.i !== null).map(p => p.i), taken = [...S.skip, ...others];
      return pack(role, find(role, run(taken, false, role, S.budget, hide), taken, others, role, S.budget, hide));
    }
    const put = next => { S.picks = S.picks.map(p => p.role === next.role ? next : p); };
    /* Words for the picks that have none yet. The ones already on screen keep theirs, even if words.js arrives later.
       This runs after the choosing, and nothing here goes back to the engines. */
    function tell() {
      if (S.picks.every(p => p.i === null || p.say)) return;
      const groups = Array.from({ length: S.n }, (_, i) => groupOf(i)), chose = S.likes.filter(Array.isArray).length > 0;
      const near = [...new Set(groups.flatMap((g, i) => g && (Array.isArray(S.likes[i]) || !chose) ? g.films : []))];
      const loved = S.n > 1 ? [] : union(own('loved'), filed('fileLoved')), close = f => loved.filter(a => a.i !== f.i).map(a => [a, E.dot(a.u, f.u)]).filter(x => x[1] >= CLOSE).sort((a, b) => b[1] - a[1]).slice(0, 3).map(x => x[0]);
      const says = R.set({
        kind: S.kind, genre: S.genre, first: S.picks[0]?.i != null ? list()[S.picks[0].i].g[0] : null, people: S.n, words: root.WORDS,
        traits: chose ? union(...groups.map((g, i) => g && Array.isArray(S.likes[i]) ? g.traits : [])) : null, without: S.niche || undefined,
        picks: S.picks.map(p => {
          const item = p.i === null ? null : list()[p.i];
          return { role: p.role, item, near, loved: item ? close(item) : [], next: list()[p.next] || null, less: p.less, why: p.less ? p.why.replace(`Less ${p.less}. `, '') : p.why, keep: p.say || null, ...(item && isTV() ? { facts: TV.facts(item, S.ending), plan: TV.plan(item, S.ending) } : {}) };
        })
      });
      S.picks = S.picks.map((p, i) => p.i === null ? p : { ...p, say: says[i] });
    }
    /* After a title leaves "Your films", no reason may still call it loved. */
    function retell() { S.picks = S.picks.map(({ say, ...p }) => p); tell(); }
    /* Fill any empty place that has something for it again, as when the 12 hours are up. */
    function refill(first) {
      let changed = false;
      for (const role of union(first ? [first] : [], S.picks.map(p => p.role))) {
        if (S.picks.find(p => p.role === role)?.i !== null) continue;
        const next = place(role);
        if (next.i !== null) { put(next); changed = true; }
      }
      if (changed) { remember(); tell(); save(); }
      return changed;
    }
    /* S.skip holds the titles rated in this round. What is swapped away is kept apart, so it outlasts the round. */
    function makePicks(skip = []) { S.picks = fill(skip); S.skip = skip; S.tab = 0; S.asking = null; remember(); tell(); }
    const clearPicks = () => { S.picks = []; S.skip = []; S.tab = 0; S.asking = null; };
    const clearLikes = () => { S.likes = []; S.seed = 0; clearPicks(); };
    const clearTime = () => { S.budget = null; S.ending = false; };

    /* A round never changes list halfway: the longer one joins before a genre is chosen, or waits for the next round. */
    function take() {
      if (!coming) return false;
      cats.movie = coming; coming = null;
      index('movie'); made.clear(); narrow.clear();
      sweep();
      return true;
    }
    function grow(films) { coming = films; if (isTV() || S.genre === undefined) take(); }
    /* A file or a link has to be matched against the whole list, so a film round under way goes back to the groups. */
    function takeNow() {
      if (!take() || isTV() || S.genre === undefined) return;
      if (S.niche && !niches().includes(S.niche)) S.niche = undefined;
      clearLikes();
    }

    function setKind(k) {
      if (k === S.kind || !KINDS.includes(k)) return;
      take();
      S.kind = k; S.genre = S.niche = undefined; clearTime(); clearLikes(); save();
    }
    function setPeople(n) { if (n === S.n || ![1, 2, 3].includes(n)) return; S.n = n; endGroup(); clearLikes(); save(); }
    function setGenre(g) { take(); S.genre = g ?? null; S.niche = undefined; clearTime(); clearLikes(); save(); }
    /* null is "Any". Answering a later question without this one means the same. */
    function setNiche(word) { S.niche = niches().includes(word) ? word : null; clearTime(); clearLikes(); save(); }
    const skipNiche = () => { if (S.niche === undefined) S.niche = null; };
    function setTime(budget) { skipNiche(); S.budget = budget; clearPicks(); save(); }
    function setEnding(on) {
      S.ending = !!on;
      if (S.budget !== null && !offered(S.budget)) S.budget = null;
      clearPicks(); save();
    }
    /* Out of shows for the time given: lift the limit, keeping the genre, the group tapped and everything skipped. */
    function anyLength() { const tab = S.tab; S.budget = 'any'; makePicks(S.skip); S.tab = tab; save(); }
    function more() { S.seed++; save(); }
    function setLike(person, n) {
      skipNiche();
      const who = Math.min(person, S.likes.length, S.n - 1);
      S.likes = [...S.likes.slice(0, who), n === null ? 'any' : [S.seed, n]];
      S.seed = 0; clearPicks();
      if (S.likes.length === S.n) makePicks();
      save();
    }

    /* Would bringing back what is swapped away give this empty place something it hasn't got now? */
    const held = role => hidden().length > 0 && place(role).i === null && place(role, false).i !== null;

    /* Why a role is empty, in words that are true. null leaves the plain "that's everything" page.
       `back` offers the swapped titles again. */
    function gone(role) {
      const spot = S.picks.findIndex(p => p.role === role), noun = S.genre && E.noun(S.genre);
      const wider = isTV() && S.budget !== 'any' ? fill(S.skip, 'any') : null, any = !!wider && wider[spot].i !== null;
      const time = any && (role === 'start' || role === 'bridge') ? TIME[S.budget].replace(/^(A|The) /, m => m.toLowerCase()) : '';
      const ones = role === 'long' ? 'long ones' : role === 'quick' ? 'short ones' : role === 'bridge' ? null : noun;
      const many = ones && ones.endsWith('s');
      /* " that fits a weekend and has an ending" */
      const only = E.and([time && `${many ? 'fit' : 'fits'} ${time}`, S.ending && `${many ? 'have' : 'has'} an ending`].filter(Boolean)), that = only && ` that ${only}`;
      const place = role === 'bridge' ? (noun ? ` outside ${noun}` : ' in other genres') : '';
      /* It could go here now, or once a longer time is allowed. */
      const back = held(role) || (!!wider && !any && hidden().length > 0 && fill(S.skip, 'any', false)[spot].i !== null);
      if (back) {
        if (role === 'dare') return { text: "You've swapped away every long shot I had left", any, back };
        const loved = S.shelf && canShelf();
        return { text: `You've swapped away ${ones ? `the rest of the ${ones}` : 'everything I had left'}${loved ? ' you loved' : ''}${place}${that}`, any, back };
      }
      const others = S.picks.some(p => p.role !== role && p.i === null && held(p.role));
      /* A dare can be missing while the other two are full: nothing good is a fair enough match. */
      if (role === 'dare') return others || S.picks.some(p => p.i !== null) ? { text: `I've no long shot left for ${S.n > 1 ? 'all of you' : 'you'}`, any: false } : null;
      if (!others && (!isTV() || (!any && [...S.picks, ...(wider || [])].every(p => p.i === null)))) return null;
      return { text: `That's ${ones ? `all the ${ones}` : 'everything'} I've got${place}${that}`, any };
    }
    function pick(p) {
      const item = p.i === null ? null : list()[p.i];
      const over = !!item && isTV() && TV.plan(item, S.ending).hours > TV.BUDGET[S.budget || 'any'][1];
      return { role: p.role, label: ROLE[p.role], item, why: p.say?.text || p.why, short: p.say?.short || p.why, tells: !!p.say?.tells, tellsShort: !!p.say?.tellsShort, facts: item && isTV() ? TV.facts(item, S.ending) : null, over, gone: item ? null : gone(p.role) };
    }
    function replace(role) { put(place(role)); S.asking = null; remember(); tell(); save(); }
    /* Not tonight: hidden for 12 hours, whatever changes, and it says nothing about taste. */
    function swap(role) {
      const mine = S.picks.find(p => p.role === role);
      if (!mine) return;
      if (mine.i !== null) { swaps[S.kind][id(list()[mine.i])] = now(); saveSwaps(); }
      replace(role);
    }
    /* In a group they answered together, so the rating is everyone's, and only for this session. */
    function rate(role, how) {
      const mine = S.picks.find(p => p.role === role);
      if (!mine || mine.i === null) return;
      const key = id(list()[mine.i]), m = S.n > 1 ? join().marks[S.kind] : marks[S.kind];
      m.seen[key] = 1;
      if (how === 'loved') { m.loved[key] = 1; delete m.disliked[key]; }
      if (how === 'no') { m.disliked[key] = 1; delete m.loved[key]; }
      if (S.n === 1) {
        /* The newer answer wins over the file's. */
        for (const what of [...FILE, 'fileRating']) delete m[what][key];
        if (how === 'loved' || how === 'no') delete m.fine[key]; else if (!byHand(S.kind, key)) m.fine[key] = 1;
        saveMarks();
        if (read(local, REMIND) === null) write(local, REMIND, 'due');
      }
      S.skip.push(mine.i);
      replace(role);
    }
    function bringBack(role) {
      swaps[S.kind] = {}; saveSwaps();
      S.asking = null;
      refill(role); save();
    }

    /* Films that only teach can't go on the shelf. */
    const shelfful = () => filed('fileLoved', 'movie').filter(f => !f.teach).length >= 3;
    const canShelf = () => !isTV() && shelfful();
    /* What the app knows of a file, with each film and show in it counted once. A guest's is said more briefly. */
    function howMany(titles, guest, stored) {
      const all = titles.length, missed = titles.filter(t => !t.known).length;
      if (!all) return 'There are no films or shows in that file.';
      const part = (some, noun) => `${some.filter(t => t.known).length} of ${guest ? '' : 'your '}${some.length} ${noun}${some.length === 1 ? '' : 's'}`;
      const films = titles.filter(t => !t.show), shows = titles.filter(t => t.show);
      const said = all === 1 ? (missed ? "I don't know that title yet." : 'I know that title.')
        : `I know ${shows.length ? [films.length && part(films, 'film'), part(shows, 'show')].filter(Boolean).join(' and ') : part(films, 'title')}.`;
      if (!short || !missed) return said;
      return `Only my short list loaded, so ${said}${stored ? ` I've kept ${all === 1 ? 'it' : 'the rest'} to try again.` : ''}`;
    }
    function setShelf(on) { S.shelf = !!on; if (S.picks.length) makePicks(); save(); }
    /* `who` is the person the file belongs to. Person 1's is kept on the phone. A guest's is only for this session. */
    function importRows({ source, rows }, who = 0) {
      if (who >= S.n) return; // they're no longer here
      takeNow();
      const found = {}, matched = {}, missed = {};
      for (const kind of KINDS) {
        const m = matched[kind] = I.match(rows, cats[kind], kind);
        missed[kind] = new Set(m.rest);
        found[kind] = { loved: m.loved.map(f => f.i), disliked: m.disliked.map(f => f.i), seen: m.seen.map(f => f.i) };
      }
      /* Each film or show in the file once, and whether either list has it. Episodes and games are neither. */
      const titles = new Map();
      for (const r of rows) {
        if (r.type === 'none') continue;
        const key = r.id || `${I.key(r.title)}|${r.year}`, here = KINDS.filter((kind, i) => r.type !== KINDS[1 - i] && !missed[kind].has(r));
        if (!titles.has(key) || (here.length && !titles.get(key).known)) titles.set(key, { known: here.length > 0, show: r.type === 'tv' || (!r.type && here[0] === 'tv'), row: r });
      }
      /* Ones no list has still count as films they have seen. */
      const rest = [...titles.values()].filter(t => !t.known).map(t => t.row), unknown = rest.length;
      let stored = false;
      if (who) join().guests[who] = { ...found, unknown };
      else {
        for (const kind of KINDS) {
          const open = some => Object.fromEntries(Object.entries(some).filter(([key]) => !byHand(kind, key)));
          marks[kind].fileLoved = open(keys(kind, found[kind].loved));
          marks[kind].fileDisliked = open(keys(kind, found[kind].disliked));
          Object.assign(marks[kind].seen, keys(kind, found[kind].seen));
          marks[kind].fileRating = open(Object.fromEntries(matched[kind].hits.filter(h => h.rating != null).map(h => [id(h.film), h.rating])));
        }
        /* Over the whole file, so a title the list learns later is read by the same rule. */
        marks.average = Object.fromEntries(KINDS.map(kind => [kind, matched[kind].average]));
        marks.unknown = Math.max(marks.unknown, unknown);
        if (!shelfful()) S.shelf = false;
        waiting = { rows: rest.slice(0, MOST).map(r => ({ title: r.title, year: r.year ?? null, id: r.id || null, rating: r.rating ?? null, type: r.type ?? null })) };
        const marked = saveMarks();
        stored = saveWaiting() && marked;
      }
      const whose = who ? `Person ${who + 1}'s ${source} file: ` : S.n > 1 ? `Your ${source} file: ` : '';
      S.note = `${whose}${howMany([...titles.values()], who > 0, stored)}${who ? ' Nothing is saved.' : ''}`;
      S.guestNote = who > 0;
      if (S.picks.length) makePicks(S.skip);
      save();
    }
    /* Picks made before a change to the owner's films are made again, on the same tab. */
    function remake() {
      if (!S.picks.length) return;
      const tab = S.tab;
      makePicks(S.skip);
      S.tab = tab;
    }

    /* ---------- The owner's films: what is kept, and the link that holds it. Never a group's or a guest's. ---------- */
    const has = (kind, key) => KEPT.some(what => marks[kind][what][key]);
    function films() {
      const out = { loved: [], seen: [], disliked: [] };
      for (const kind of KINDS) {
        const m = marks[kind];
        for (const key of union(...KEPT.map(what => Object.keys(m[what])))) {
          const cut = key.lastIndexOf('|');
          if (cut < 0) continue;
          const how = m.disliked[key] || m.fileDisliked[key] ? 'disliked' : m.loved[key] || m.fileLoved[key] ? 'loved' : 'seen';
          out[how].push({ kind, key, t: key.slice(0, cut), y: +key.slice(cut + 1) });
        }
      }
      for (const some of Object.values(out)) some.sort((a, b) => a.t.localeCompare(b.t) || a.y - b.y);
      return out;
    }

    function forget(kind, key) {
      if (!KINDS.includes(kind)) return;
      for (const what of [...KEPT, ...BESIDE]) delete marks[kind][what][key];
      for (const what of MARK) delete S.group?.marks[kind][what][key];
      delete swaps[kind][key];
      if (kind === 'movie') { delete shown[key]; saveShown(shown); }
      /* A row still waiting for this title mustn't bring it back. */
      const cut = key.lastIndexOf('|'), name = I.key(key.slice(0, cut)), year = +key.slice(cut + 1);
      waiting.rows = waiting.rows.filter(r => I.key(r.title) !== name || Math.abs((r.year ?? year) - year) > 1);
      saveMarks(); saveWaiting(); saveSwaps();
      if (kind === S.kind) S.skip = S.skip.filter(i => id(list()[i]) !== key);
      if (!canShelf() && !isTV()) S.shelf = false;
      remake(); retell(); save();
    }

    function forgetAll() {
      Object.assign(marks, { ...blank(), unknown: 0, average: null });
      shown = {};
      for (const kind of KINDS) { for (const what of [...FILE, ...BESIDE]) marks[kind][what] = {}; swaps[kind] = {}; }
      waiting = { rows: [] };
      for (const key of [MARKS, OLD, SWAPS, REMIND, WAIT, SHOWN]) erase(local, key);
      erase(session, NOW);
      Object.assign(S, fresh());
      take();
    }

    function filmsText() {
      const lists = { unknown: marks.unknown };
      for (const kind of KINDS) {
        const m = marks[kind], codes = some => some.map(key => {
          const cut = key.lastIndexOf('|');
          return F.code(kind, { t: key.slice(0, cut), y: key.slice(cut + 1) });
        });
        lists[kind] = {
          seen: codes(Object.keys(m.seen)), loved: codes(Object.keys(m.loved)), disliked: codes(Object.keys(m.disliked)),
          /* A rating by hand already says it. */
          fileLoved: codes(Object.keys(m.fileLoved).filter(key => !m.loved[key])),
          fileDisliked: codes(Object.keys(m.fileDisliked).filter(key => !m.disliked[key]))
        };
      }
      return F.write(lists);
    }

    /* A link's titles, matched to the ones in this app. null if it can't be read. */
    function unpack(text) {
      const part = F.find(text), lists = part === null ? null : F.read(part);
      if (!lists) return null;
      const titles = [];
      let missing = 0;
      for (const kind of KINDS) {
        /* A held list counts: adding the films takes it first. */
        const films = new Map(((kind === 'movie' && coming) || cats[kind]).map(f => [F.code(kind, f), f]));
        const sets = Object.fromEntries(KEPT.map(what => [what, new Set(lists[kind][what])]));
        /* The codes in the order of their own list, so a file's titles keep the file's order. */
        for (const code of union(lists[kind].fileLoved, lists[kind].seen)) {
          const film = films.get(code);
          if (!film) { missing++; continue; }
          const inside = KEPT.filter(what => sets[what].has(code));
          const how = sets.disliked.has(code) || sets.fileDisliked.has(code) ? 'disliked' : sets.loved.has(code) || sets.fileLoved.has(code) ? 'loved' : 'seen';
          titles.push({ kind, i: film.i, key: id(film), inside, how });
        }
      }
      return { titles, missing, unknown: lists.unknown };
    }

    function peek(text) {
      const got = unpack(text);
      if (!got) return null;
      const count = how => got.titles.filter(t => t.how === how).length;
      return { loved: count('loved'), seen: count('seen'), disliked: count('disliked'), missing: got.missing, fresh: got.titles.filter(t => !has(t.kind, t.key)).length };
    }

    /* For the owner, only titles not already here are added: where the two disagree, this phone wins. */
    function addFilms(text, who = 0) {
      if (who >= S.n || !F.read(F.find(text))) return null;
      takeNow();
      const got = unpack(text);
      let added = 0;
      if (who) {
        const theirs = kind => {
          const some = got.titles.filter(t => t.kind === kind), ids = hows => some.filter(t => hows.includes(t.how)).map(t => t.i);
          return { loved: ids(['loved']), disliked: ids(['disliked']), seen: ids(['loved', 'seen', 'disliked']) };
        };
        join().guests[who] = { movie: theirs('movie'), tv: theirs('tv'), unknown: got.unknown + got.missing };
        added = got.titles.length;
      } else {
        for (const t of got.titles) {
          if (has(t.kind, t.key)) continue;
          for (const what of t.inside) marks[t.kind][what][t.key] = 1;
          marks[t.kind].seen[t.key] = 1;
          added++;
        }
        const unknown = Math.max(marks.unknown, got.unknown + got.missing);
        if (added || unknown !== marks.unknown) { marks.unknown = unknown; saveMarks(); }
      }
      const many = n => `${n} title${n === 1 ? '' : 's'}`, lacks = got.missing ? ` ${got.missing} ${got.missing === 1 ? "isn't" : "aren't"} in this app.` : '';
      S.note = who ? `Person ${who + 1}'s link: added ${many(added)}.${lacks} Nothing is saved.`
        : added ? `Added ${many(added)}.${lacks}`
        : got.titles.length ? `Everything in that link is already here.${lacks}`
        : got.missing ? `Nothing added.${lacks}` : 'That link has no films in it.';
      S.guestNote = who > 0;
      remake(); save();
      return { added, missing: got.missing };
    }

    /* Another tab of this app saved something: take it, so this one doesn't write over it. */
    function reload() {
      Object.assign(marks, loadMarks());
      waiting = loadWaiting(); shown = loadShown();
      separate();
      const seen = new Set(allSeen().map(f => f.i));
      for (const p of [...S.picks]) if (p.i !== null && seen.has(p.i)) replace(p.role);
    }

    /* Another tab suggested something, or cleared it. Nothing on screen changes. */
    const reshown = () => { shown = loadShown(); };

    /* One reminder, once ever, after someone has rated something alone. */
    const remindDue = () => kept && parse(read(local, REMIND)) === 'due';
    const reminded = () => { write(local, REMIND, 'done'); };

    function restart() { S.genre = S.niche = undefined; S.shelf = false; S.note = ''; S.guestNote = false; clearTime(); clearLikes(); save(); }

    /* A visit saved before swaps were kept apart has them among the skipped titles. */
    if (S.v !== 2) {
      const rated = S.skip.filter(i => MARK.some(what => marks[S.kind][what][id(list()[i])]));
      for (const i of S.skip) if (!rated.includes(i)) swaps[S.kind][id(list()[i])] = now();
      S.skip = rated; S.v = 2; saveSwaps(); save();
    }
    /* A new release may know more. A film list with no ids can't tell two films of one name apart, so rows with ids wait for one that has them. */
    sweep(cats.movie[0]?.id ? KINDS : ['tv']);
    /* If the group's session ran out while the page was closed, its picks go too. */
    if (S.group && !together()) { clearPicks(); save(); }

    /* A visit saved under older rules may hold a show that is now out of time or doesn't finish: pick those again. */
    const stale = p => p.i !== null && (!TV.plan(list()[p.i], S.ending).eligible || ((p.role === 'start' || p.role === 'bridge') && !TV.fits(list()[p.i], S.budget, S.ending)));
    if (isTV() && S.picks.some(stale)) { const tab = S.tab; makePicks(S.skip); S.tab = tab; save(); }
    if (S.picks.length) refill();

    return {
      S, list, isTV, steps, reach, next: step => beside(step, 1), prev: step => beside(step, -1),
      genres, niches, face, faces, times, kinds: () => kinds(), setKind, setPeople, setGenre, setNiche, setTime, setEnding, anyLength, more, setLike,
      pick, choose, swap, rate, bringBack, refill, note, setShelf, canShelf, importRows, restart, save,
      films, forget, forgetAll, filmsText, peek, addFilms, reload, reshown, remindDue, reminded, grow,
      /* The longer list failed to load. It changes only what an import says. */
      set short(failed) { short = !!failed; },
      /* How many titles from the owner's file are kept without being known. */
      get waits() { return waiting.rows.length; },
      /* Whether any suggestions from the last week are remembered on this device. */
      get remembers() { return Object.values(shown).some(times => times.some(within)); },
      get kept() { return kept; },
      /* The full catalog has IMDb ids. The sample doesn't, and uses neither IMDb's files nor the plots. */
      full, zone, languages
    };
  }

  const api = { create, needsMore };
  root.Flow = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof window === 'undefined' ? globalThis : window);
