/* Every screen and sheet as HTML text. No page code here, so Node can test it.
   Actions are data- attributes, read by the one click handler in main.js.
   Headings come first in each screen, so a screen reader hears them first; style.css places them. */
(function (root) {
  const E = root.Engine || require('../engine.js'), Poster = root.Poster || require('./poster.js'), Where = root.Where || require('./where.js');
  const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const esc = s => String(s).replace(/[&<>"']/g, c => ESC[c]);

  const PEOPLE = ['Just me', 'Two of us', 'Three of us'];
  const WHOSE = ['Mine', 'Person 2', 'Person 3'];
  const poster = (flow, item, size) => item ? Poster.html(flow.S.kind, item, size) : '';
  const heading = (text, cls = 'sub') => `<h1 class="${cls} rise" tabindex="-1">${text}</h1>`;
  const back = `<button class="back" data-back aria-label="Back"><svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round"/></svg></button>`;
  const button = (cls, attrs, text) => `<button class="${cls}" ${attrs}>${text}</button>`;
  const icon = (size, body) => `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true">${body}</svg>`;
  const PERSON = icon(24, '<circle cx="12" cy="8" r="4"/><path d="M4 21c.6-4.5 3.8-7 8-7s7.4 2.5 8 7"/>');
  /* The sofa from behind, watching the film. Drawn, so it takes its colours here rather than from style.css. */
  const SOFA = `<svg class="sofa" viewBox="0 0 230 92" aria-hidden="true"><path d="M30 80h14l-4 12h-8zM186 80h14l-2 12h-8z" fill="#5a313c"/><path d="M28 22Q28 4 46 4H184Q202 4 202 22V82H28Z" fill="#d9a5aa"/><path d="M4 48Q4 32 19 32T34 48V84H12Q4 84 4 76ZM226 48Q226 32 211 32T196 48V84H218Q226 84 226 76Z" fill="#c58f95"/><path d="M34 74H196V84H34Z" fill="#a9747b"/><path d="M115 5V74" stroke="#a9747b" stroke-width="2.5"/></svg>`;
  const NAME = '<span class="name">Sofa Says</span>';
  /* The way home from every screen after the first: the name where there is room, or the sofa. */
  const HOME = '<button class="name" data-restart aria-label="Sofa Says, start over">Sofa Says</button>';
  const COUCH = `<button class="home" data-restart aria-label="Sofa Says, start over">${SOFA}</button>`;
  /* The three score symbols, drawn here with their own colours: a star for IMDb, a tomato for the critics, and popcorn for
     the audience. None is anyone's logo, and each is the same whatever the score. */
  const symbol = (name, drawn) => `<svg class="sym ${name}" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">${drawn}</svg>`;
  const STAR = symbol('star', '<path fill="#f7be2d" d="M12 1.5l3.1 6.8 7.4.8-5.5 5 1.5 7.3L12 17.7l-6.5 3.7L7 14.1l-5.5-5 7.4-.8z"/>');
  const TOMATO = symbol('tom', '<path fill="#e8442e" d="M12 7.200c1.300-.8 2.800-1.100 4.300-.9 3.600.4 6.200 3.300 6.200 7.300 0 5.300-4.400 9.200-10.500 9.200S1.500 18.900 1.500 13.600c0-4 2.600-6.900 6.200-7.300 1.500-.2 3 .1 4.300.9z"/><path fill="#6cb244" d="M10.700 1l2.700-.3-.2 4 5.800-1.300-3 3.400 3.300 2.600-4.900-.5L12 12.300 9.600 8.900l-4.900.5L8 6.800 5 3.400l5.800 1.300z"/>');
  const POPCORN = symbol('pop', '<path fill="#fff6ea" d="M5 10.4C2.600 10.300 2 7.200 4.300 6.300 3.900 3.900 6.700 2.700 8.300 4 9.300 1 14.700 1 15.700 4c1.600-1.300 4.400-.1 4 2.300 2.300.9 1.700 4-.7 4.100z"/><path fill="#fff6ea" d="M3.500 10.400h17L18 23H6z"/><path fill="#e8442e" d="M3.500 10.400h3.700L8.800 23H6zM10 10.400h4L13.400 23h-2.800zM16.800 10.400h3.700L18 23h-2.800z"/><path fill="none" stroke="#c9a98f" stroke-width=".9" stroke-linecap="round" d="M8.300 4.300c.1 1.200.8 2 1.900 2.300M15.600 4.300c-.1 1.100-.7 1.800-1.600 2.200"/>');

  /* The quiet links under the genres. Redrawn on their own when the owner's films change. */
  function links(flow) {
    const open = (name, text) => button('quiet', `data-open="${name}" aria-haspopup="dialog"`, text);
    const some = flow.waits || flow.remembers || Object.values(flow.films()).some(list => list.length);
    return open('history', 'Use my ratings') + (some ? open('films', 'Your films') : '') + open('about', 'About');
  }

  /* The poster both genre screens open on, with its pause button. */
  function hero(flow) {
    const face = flow.face(flow.S.genre || null) || flow.face(null);
    return `<div class="hero">${poster(flow, face, 'large')}${SOFA}<button class="pause" data-pause aria-pressed="false" aria-label="Pause the posters"><span>Paused</span></button></div>`;
  }

  function genre(flow) {
    const S = flow.S;
    const kind = (k, label) => button('seg', `data-kind="${k}" aria-pressed="${S.kind === k}"`, label);
    const chip = (value, label) => button('chip', `data-genre="${esc(value)}" aria-pressed="${S.genre === (value || null)}"`, esc(label));
    /* "Surprise me" is a cinema ticket: the words, then an empty stub for style.css to tear off. */
    const ticket = button('chip ticket', `data-genre="" aria-pressed="${S.genre === null}"`, '<span>Surprise me</span><i></i>');
    /* A figure, with how many for a group. The words are its name. */
    const who = button('who', `data-open="people" aria-haspopup="dialog" aria-label="${PEOPLE[S.n - 1]}"`, PERSON + (S.n > 1 ? `<b>${S.n}</b>` : ''));
    return `<section class="screen genre">
${heading('What genre you thinkin’?')}
<div class="top">${NAME}<div class="switcher" role="group" aria-label="Movies or shows">${kind('movie', 'Movies')}${kind('tv', 'Shows')}</div>${who}</div>
${hero(flow)}
<div class="chips rise">${flow.genres().map(g => chip(g, g)).join('')}</div>
<div class="end rise">${ticket}<div class="links">${links(flow)}</div></div>
</section>`;
  }

  /* The genre screen with fewer, narrower buttons, so the poster gets the room. */
  function niche(flow) {
    const S = flow.S, noun = S.genre === 'Action' || S.genre === 'Crime' ? `${S.genre.toLowerCase()} ${flow.isTV() ? 'show' : 'film'}` : S.genre.toLowerCase();
    const chip = (word, label) => button('chip', `data-niche="${esc(word)}" aria-pressed="${S.niche === (word || null)}"`, esc(label));
    return `<section class="screen genre niche">
${heading(`What kind of ${esc(noun)}?`)}
<div class="top">${back}${HOME}</div>
${hero(flow)}
<div class="chips rise">${chip('', `Any ${noun}`)}${flow.niches().map(w => chip(w, E.cap(w))).join('')}</div>
</section>`;
  }

  function time(flow) {
    const rows = flow.times().map(t => `<button class="row" data-budget="${t.id}" aria-pressed="${flow.S.budget === t.id}">${poster(flow, t.item, 'small') || '<span class="poster"></span>'}<span class="words rise"><b>${t.label}</b>${t.item ? `<span>${esc(t.item.t)}, ${esc(whole(t.length))}</span>` : ''}</span></button>`).join('');
    return `<section class="screen time">
${heading('How long have you got?')}
${back}${COUCH}
<div class="rows">${rows}</div>
<label class="ending rise"><span>Must have an ending</span><input type="checkbox" role="switch" data-ending${flow.S.ending ? ' checked' : ''}></label>
</section>`;
  }

  function like(flow, person) {
    let longest = 0;
    const bands = flow.kinds().map((g, n) => {
      const words = g.traits.length ? E.cap(E.and(g.traits)) : 'More like these';
      const label = `${words}: ${g.films.map(f => f.t).join(', ')}`;
      const most = Math.max(...words.split(' ').map(w => w.length));
      longest = Math.max(longest, most);
      const said = esc(words).replace(/[^ ]+-[^ ]+/g, '<span class="whole">$&</span>');
      return `<button class="band${n === 1 ? ' flip' : ''}" data-like="${n}"${most > 9 ? ' data-long' : ''} aria-label="${esc(label)}"><span class="three">${g.films.map(f => poster(flow, f, 'small')).join('')}</span><span class="words rise">${said}</span></button>`;
    }).join('');
    /* A long word needs a wider column beside the posters. A hyphenated one is kept whole. */
    return `<section class="screen like${longest > 11 ? ' longest' : longest > 9 ? ' long' : ''}">
${heading(flow.S.n > 1 ? `${person ? `Person ${person + 1},` : 'You first:'} which feels closest?` : 'Which feels closest?')}
${back}${COUCH}
<div class="bands">${bands || '<p class="none">Not enough here to choose between.</p>'}</div>
<div class="links rise">${button('quiet', 'data-more', 'Different ones')}${button('quiet', 'data-any', 'Surprise me')}</div>
</section>`;
  }

  /* A title's scores, each a link to its own page. Display only: they never help choose a pick.
     IMDb's and the critics' come from outside.js, so they wait for that file. The audience's come from scores.js: TMDB's for
     films and TVmaze's for shows. Its page is in outside.js too, and without one it is a score and no link. */
  const IMDB_ID = /^tt\d+$/, RT_PAGE = /^(m|tv)\/[\w-]+(\/s\d+)?$/;
  const CROWD = { movie: ['TMDB', 'https://www.themoviedb.org/movie/'], tv: ['TVmaze', 'https://www.tvmaze.com/shows/'] };
  function rates(kind, item, all = root.OUTSIDE) {
    const own = (map, key) => map && Object.hasOwn(map, key) ? map[key] : null, key = `${item.t}|${item.y}`;
    let id, values;
    if (kind === 'tv') [id, ...values] = own(all?.shows, key) || [];
    else { id = item.id || own(all?.ids, key); values = own(all?.films, id) || []; }
    /* Films keep their length between the two. */
    const [imdb, critics, page] = values, crowd = own(root.SCORES?.[kind], key), crowdPage = values[kind === 'tv' ? 3 : 4], [site, base] = CROWD[kind];
    const one = (href, label, opens, drawn, value) => href
      ? `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer" aria-label="${esc(`${label}, opens ${opens}`)}" title="${esc(`${label}, opens ${opens}`)}">${drawn}<b>${esc(value)}</b></a>`
      : `<span role="img" aria-label="${esc(label)}" title="${esc(label)}">${drawn}<b>${esc(value)}</b></span>`;
    let html = '';
    if (typeof imdb === 'number' && IMDB_ID.test(id)) html += one(`https://www.imdb.com/title/${id}/`, `IMDb score ${imdb.toFixed(1)} out of 10`, 'IMDb', STAR, imdb.toFixed(1));
    if (Number.isInteger(critics) && RT_PAGE.test(page)) html += one(`https://www.rottentomatoes.com/${page}`, `Rotten Tomatoes critics, ${critics} percent`, 'Rotten Tomatoes', TOMATO, `${critics}%`);
    if (typeof crowd === 'number') html += one(Number.isInteger(crowdPage) && crowdPage > 0 ? base + crowdPage : '', `Audience score on ${site}, ${crowd.toFixed(1)} out of 10`, site, POPCORN, crowd.toFixed(1));
    return html;
  }

  /* A film's running time, from outside.js: "2h 7m", or "" where it isn't known. Display only. */
  function length(kind, item, all = root.OUTSIDE) {
    if (kind === 'tv' || !all) return '';
    const own = (map, key) => Object.hasOwn(map, key) ? map[key] : null;
    const id = item.id || own(all.ids, `${item.t}|${item.y}`), minutes = own(all.films, id)?.[3];
    if (!minutes) return '';
    const h = Math.floor(minutes / 60), m = minutes % 60;
    return [h && `${h}h`, m && `${m}m`].filter(Boolean).join(' ');
  }

  /* A number and its unit never part at the end of a line. */
  const whole = length => length.replace(/(\d) (?=hours|minutes)/, '$1\u00a0');

  /* A film's year, genres and length. A show's length, and how much of it that is. */
  function facts(flow, item, f, outside) {
    if (!f) return [item.years || item.y, item.g.join(', '), length(flow.S.kind, item, outside).replace(' ', '\u00a0')].filter(Boolean).join(' · ');
    const many = f.of > 1 ? 's' : '';
    const much = f.stops ? `${f.watch > 1 ? `Seasons 1 to ${f.watch}` : 'Season 1'} of ${f.of}` : `${f.of} season${many}${item.end === 'O' ? ' so far' : ''}`;
    return `${much} · ${f.length.charAt(0).toLowerCase()}${whole(f.length.slice(1))}`;
  }
  /* Where to stop or how it ends, and how soon it hooks. "So far" already says a show is still going. */
  /* What the reason hasn't said already. A slow start is always worth a mention. */
  const advice = (item, f, tells, why = '') => !f ? [] : tells ? [item.hook >= 3 && !why.includes('Give it') ? f.hook : ''].filter(Boolean) : [item.end === 'O' && !f.stops ? '' : f.advice, f.hook].filter(Boolean);
  const OVER = 'Longer than you asked for.';
  const shape = (flow, item, size) => poster(flow, item, size) || '<span class="poster blank"></span>';

  /* The three buttons, or while asking the three answers in their place. */
  function buttons(flow, role, item, asking) {
    const act = (how, label) => button('btn', `data-rate="${how}" data-role="${role}"`, label);
    return asking
      ? `<div class="acts asking">${act('loved', 'Loved it')}${act('fine', 'It was fine')}${act('no', flow.isTV() ? 'Dropped it' : 'Not for me')}</div>`
      : `<div class="acts"><a class="btn main" href="${esc(Where.url(item.t, flow.zone, flow.languages))}" target="_blank" rel="noopener">Where to watch</a>${button('btn', `data-seen="${role}"`, 'Seen it')}${button('btn', `data-swap="${role}"`, 'Swap')}</div>`;
  }
  /* What an empty place says, and the ways on. */
  function empty(flow, role, gone) {
    const again = cls => button(cls, 'data-again', 'Pick another genre');
    const longer = cls => button(cls, 'data-anytime', 'Any length is fine');
    const ways = gone?.back ? button('btn main', `data-bring="${role}"`, `Bring back swapped ${flow.isTV() ? 'shows' : 'films'}`) + (gone.any ? longer('btn') : '') + again('btn')
      : gone?.any ? longer('btn main') + again('btn') : again('btn main') + button('btn', 'data-restart', 'Start over');
    return { text: gone ? esc(gone.text) : "That's everything I've got", ways: `<div class="acts stack">${ways}</div>` };
  }
  const never = (role, n) => `${button('quiet', `data-never="${role}"`, 'Never mind')}${n > 1 ? '<p class="tonight">Only for tonight.</p>' : ''}`;

  /* The chosen pick's words and buttons, under its poster.
     `outside` is what outside.js holds. main.js passes null for a pick that was first drawn without it. */
  function pageBody(flow, p, outside = root.OUTSIDE) {
    const S = flow.S, { role, item, why, tells, facts: f, over, gone } = flow.pick(p);
    if (!item) {
      const { text, ways } = empty(flow, role, gone);
      return `<div class="scroll gone"><p class="sub" tabindex="-1">${text}</p></div>
${ways}`;
    }
    const asking = S.asking === role, off = hidden => hidden ? ' off' : '';
    const scores = rates(S.kind, item, outside), line = scores ? `\n<p class="rates${off(asking)}">${scores}</p>` : '';
    const tips = advice(item, f, tells, why);
    const stop = tips.length ? `<p class="stop">${esc(tips.join(' '))}</p>` : '';
    /* The reason with its scores, and the question, share one slot, one of them unseen, so asking moves nothing.
       The scores are unseen while asking, so they can't sway the answer. */
    const say = `<div class="say"><div class="told"><p class="sub reason${off(asking)}">${esc(why || '')}</p>${line}</div><div class="ask${off(!asking)}"><p class="sub" tabindex="-1">Any good?</p><div>${never(role, S.n)}</div></div></div>`;
    return `<div class="scroll"><div class="info${item.t.length > 24 ? ' long' : ''} rise"><h2 tabindex="-1">${esc(item.t)}</h2><p class="meta">${esc(facts(flow, item, f, outside))}</p>${stop}${over ? `<p class="over">${OVER}</p>` : ''}${say}</div></div>
${buttons(flow, role, item, asking)}`;
  }

  /* Which picks sit left and right of the chosen one. Three go round; two don't. */
  const around = (n, tab) => n > 2 ? [(tab + n - 1) % n, (tab + 1) % n] : [tab > 0 ? tab - 1 : null, tab + 1 < n ? tab + 1 : null];
  const chosen = flow => Math.min(flow.S.tab, Math.max(0, flow.S.picks.length - 1));
  const COMPARE = '<svg viewBox="0 0 26 20" width="26" height="20" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M8.5 2h9v16h-9zM5.5 4.5H2v11h3.5M20.5 4.5H24v11h-3.5"/></svg>';

  /* The posters side by side. With three, copies of them all sit at each end, unheard, so the strip goes round. Two lots
     each side leave room for several quick swipes before it has stopped and can jump back to the middle. */
  const SETS = 5;
  function strip(flow) {
    const S = flow.S, loop = S.picks.length > 2;
    const slides = copy => S.picks.map((p, i) => {
      const { label, item } = flow.pick(p);
      const name = copy ? 'aria-hidden="true"' : `aria-label="${esc(item ? `${label}: ${item.t}` : label)}"`;
      return `<button class="slide" data-to="${i}" data-i="${p.i}" tabindex="-1" ${name}>${shape(flow, item, 'large')}</button>`;
    }).join('');
    return loop ? Array.from({ length: SETS }, (_, set) => slides(set !== (SETS - 1) / 2)).join('') : slides(false);
  }

  function picks(flow) {
    const S = flow.S, n = S.picks.length, tab = chosen(flow), p = S.picks[tab];
    const beside = around(n, tab).map((i, side) => {
      const name = i === null ? '' : flow.pick(S.picks[i]).label;
      return `<button class="beside" data-step="${side ? 1 : -1}"${i === null ? ' hidden' : ''}>${side ? `${name} <span aria-hidden="true">›</span>` : `<span aria-hidden="true">‹</span> ${name}`}</button>`;
    }).join('');
    const compare = n > 1 ? button('compare', 'data-compare', `${COMPARE}Compare`) : '';
    return `<section class="screen picks${flow.isTV() ? ' shows' : ''}">
<div class="head">${heading(flow.pick(p).label, 'role')}${back}${compare}${COUCH}</div>
<div class="reel"><div class="strip" tabindex="-1">${strip(flow)}</div></div>
<div class="names">${beside}</div>
<div class="side"><div class="detail" data-role="${p.role}" data-i="${p.i}"${root.OUTSIDE ? ' data-outside' : ''}>${pageBody(flow, p)}</div></div>
</section>`;
  }

  /* One row of Compare. The row is one button, so the chosen one's scores and buttons sit under it, outside it. */
  function row(flow, i, outside = root.OUTSIDE) {
    const S = flow.S, p = S.picks[i], { role, label, item, short: why, tellsShort: tells, facts: f, over, gone } = flow.pick(p);
    const on = i === chosen(flow), asking = on && !!item && S.asking === role, off = hidden => hidden ? ' off' : '';
    const nothing = item ? null : empty(flow, role, gone);
    const tip = item && advice(item, f, tells, why)[0];
    const words = !item ? `<span class="why"><span>${nothing.text}</span></span>`
      : `<strong>${esc(item.t)}</strong><span class="meta">${esc(facts(flow, item, f, outside))}</span>${tip ? `<span class="stop">${esc(tip)}</span>` : ''}${over ? `<span class="over">${OVER}</span>` : ''}<span class="why"><span${asking ? ' class="reason off"' : ''}>${esc(why || '')}</span>${asking ? '<span class="ask">Any good?</span>' : ''}</span>`;
    let sel = '';
    if (on && !item) sel = `<div class="sel">${nothing.ways}</div>`;
    else if (on) {
      const scores = rates(S.kind, item, outside);
      sel = `<div class="sel"><div class="say"><div class="told${off(asking)}">${scores ? `<p class="rates${off(asking)}">${scores}</p>` : ''}</div><div class="ask${off(!asking)}"${asking ? ' role="group" aria-label="Any good?" tabindex="-1"' : ''}>${never(role, S.n)}</div></div>${buttons(flow, role, item, asking)}</div>`;
    }
    return `<div class="item${on ? ' on' : ''}" data-role="${role}" data-i="${p.i}"${root.OUTSIDE && outside ? ' data-outside' : ''}><button class="entry" data-row="${i}">${shape(flow, item, 'small')}<span class="words"><b>${label}</b>${words}</span></button>${sel}</div>`;
  }

  function compare(flow) {
    return `<section class="screen compare">
<div class="head">${heading('Tonight’s picks', 'role')}${back}${COUCH}</div>
<div class="ranked">${flow.S.picks.map((p, i) => row(flow, i)).join('')}</div>
</section>`;
  }

  const DONE = '<button class="btn main done" data-close>Done</button>';
  const sheet = (title, body, done = DONE) => `<div class="sheet"><h2 id="sheet-title">${title}</h2>${body}${done}</div>`;

  function people(flow) {
    return sheet('Who\'s watching?', `<div class="choices" role="group" aria-labelledby="sheet-title">${PEOPLE.map((label, i) => button('btn', `data-people="${i + 1}" aria-pressed="${flow.S.n === i + 1}"`, label)).join('')}</div>`, '');
  }

  function history(flow) {
    const n = flow.S.n, note = flow.note();
    const whose = n > 1 ? `<p id="whose">Whose is it?</p>
<div class="whose" role="group" aria-labelledby="whose">${WHOSE.slice(0, n).map((label, i) => button('btn', `data-whose="${i}" aria-pressed="${!i}"`, label)).join('')}</div>
` : '';
    return sheet('Use my ratings', `${whose}<p id="file-help">Add the CSV from IMDb's Your ratings page, or the ZIP from Letterboxd's data export. It's read on this device and never uploaded.</p>
<input type="file" id="file" data-file accept=".csv,.zip" aria-label="IMDb CSV or Letterboxd ZIP" aria-describedby="file-help">
<label for="link">Or paste your saved link</label>
<div class="pasting"><input type="text" id="link" data-link inputmode="url" autocomplete="off" autocapitalize="off" spellcheck="false">${button('btn', 'data-paste', 'Paste')}</div>
<p class="status" role="status">${esc(note)}</p>
<div class="shelf">${shelf(flow)}</div>`);
  }
  /* Offered once there are enough loved films. Redrawn on its own, so the file input keeps its file. */
  function shelf(flow) {
    return flow.canShelf() ? `<label class="check"><span>Picking for a friend: only films I loved</span><input type="checkbox" role="switch" data-shelf${flow.S.shelf ? ' checked' : ''}></label>` : '';
  }

  const link = (href, text) => `<a href="${href}" target="_blank" rel="noopener">${text}</a>`;
  function about(flow) {
    const data = flow.full ? `
<p>Genres, ratings and votes: ${link('https://developer.imdb.com/non-commercial-datasets/', 'IMDb non-commercial datasets')}.</p>
<p>Plots: ${link('https://huggingface.co/datasets/NiklasAbraham/MoviePlotEmbeddingsDataset', 'Movie Plot Embeddings Dataset')}, CC BY-NC 4.0.</p>` : '';
    /* The app's name stays larger than TMDB's logo, as TMDB asks. */
    return sheet('Sofa Says', `<p class="status tagline">Picking shouldn't take all night.</p>
<h3>Privacy</h3>
<p>No account. What you rate stays on this device and is never uploaded.</p>
<p>The device also remembers which films were suggested in the last seven days, so they don't keep coming back. "Clear everything" under "Your films" wipes that too.</p>
<p>TMDB and TVmaze send the posters, and Cloudflare hosts the app, so all three can see your visit. "Where to watch" opens JustWatch.</p>
<h3>Credits</h3>
<a class="logo" href="https://www.themoviedb.org" target="_blank" rel="noopener"><img src="next/tmdb.svg" alt="TMDB" width="56" height="24"></a>
<p>Film posters and scores come from ${link('https://www.themoviedb.org', 'TMDB')}. This product uses the TMDB API but is not endorsed or certified by TMDB.</p>
<p>Show posters and scores come from ${link('https://www.tvmaze.com', 'TVmaze')}, under ${link('https://creativecommons.org/licenses/by-sa/4.0/', 'CC BY-SA')}.</p>
<p>The star ${STAR} is IMDb's score out of 10. The tomato ${TOMATO} is the share of critics on Rotten Tomatoes who liked it. The popcorn ${POPCORN} is the audience's score out of 10: TMDB's for films, and TVmaze's for shows.</p>
<p>IMDb scores: information courtesy of ${link('https://www.imdb.com', 'IMDb')}.</p>
<p>Critics' scores are from Rotten Tomatoes, via ${link('https://www.wikidata.org', 'Wikidata')}. Sofa Says isn't affiliated with or endorsed by IMDb or Rotten Tomatoes.</p>
<p>How films feel comes from ${link('https://github.com/datasets/film-tone', 'film-tone')}, made from MovieLens' ${link('https://grouplens.org/datasets/movielens/tag-genome-2021/', 'Tag Genome 2021')} (${link('https://creativecommons.org/licenses/by-nc/3.0/', 'CC BY-NC 3.0')}). GroupLens doesn't endorse this app.</p>
<p>Film facts come from ${link('https://www.wikidata.org', 'Wikidata')} and ${link('https://www.wikipedia.org', 'Wikipedia')}.</p>${data}
<p>Type: Libre Franklin and Gabarito, ${link('https://openfontlicense.org', 'SIL Open Font License')}.</p>
<p>QR codes: ${link('https://github.com/davidje13/lean-qr', 'lean-qr')}, MIT License.</p>`);
  }

  const DAMAGED = 'That link is incomplete. Ask for it again, or copy all of it.';
  const NOTHING = "There's no saved link to paste. Copy it first.";
  const HOWS = [['loved', 'Loved'], ['seen', 'Seen'], ['disliked', 'Not for me']];
  const counts = n => HOWS.filter(([how]) => n[how]).map(([how, label]) => `${n[how]} ${label.toLowerCase()}`).join(', ');
  const SAVE = button('btn main', 'data-save', 'Save my films');
  /* Where "Link copied" is said, and the link itself when it can't be copied. */
  const SAVED = `<p class="status saved" role="status"></p>
<input class="address" type="text" readonly hidden aria-label="Your saved link">`;

  /* `web` is false when the page is a file: another device couldn't open its address, so there is no code. */
  function films(flow, web) {
    const mine = flow.films(), n = Object.fromEntries(HOWS.map(([how]) => [how, mine[how].length]));
    const waits = flow.waits ? `<p class="small">Also kept: ${flow.waits} title${flow.waits === 1 ? '' : 's'} I don't know yet.</p>` : '';
    const lately = flow.remembers ? '<p class="small">I remember which films I suggested this week, so you don\'t keep getting the same ones.</p>' : '';
    if (!n.loved && !n.seen && !n.disliked) return sheet('Your films', waits || lately ? `<p class="none">${waits ? 'None of your titles are ones I know yet.' : 'You haven\'t rated anything yet.'}</p>${waits}${lately}<div class="clear">${button('quiet', 'data-clear', 'Clear everything')}</div>` : '<p class="none">Nothing kept yet.</p>');
    const row = f => `<li><span>${esc(f.t)} <span class="year">${f.y}</span></span>${button('quiet', `data-forget="${esc(f.kind + '|' + f.key)}" aria-label="Remove ${esc(f.t)} (${f.y})"`, 'Remove')}</li>`;
    const list = HOWS.filter(([how]) => n[how]).map(([how, label]) => `<h3>${label}</h3><ul>${mine[how].map(row).join('')}</ul>`).join('');
    const where = flow.kept ? '<p class="small">Kept on this device.</p>' : "<p class=\"status\">This browser won't remember these. Save the link to keep them.</p>";
    return sheet('Your films', `<div><p>${counts(n)}</p>${where}${waits}${lately}</div>
<div class="pair">${SAVE}${web ? button('btn', 'data-qr', 'Show QR code') : ''}</div>
<p class="small">${web ? 'Send yourself the link, or scan the code with another device. Anyone with either can see your list.' : 'The link brings your films back on any device. Anyone who has it can see them.'}</p>
${SAVED}
<div class="list" tabindex="0" role="region" aria-label="Your list">${list}</div>
<div class="clear">${button('quiet', 'data-clear', 'Clear everything')}</div>`);
  }
  /* "Clear everything" asks once more, where the button was. */
  const sure = () => `<p class="status">Clear every film and show on this device, and what I suggested this week?</p>
<div class="whose">${button('btn', 'data-wipe', 'Yes, clear them')}${button('btn', 'data-keep', 'Keep them')}</div>`;
  const clear = () => button('quiet', 'data-clear', 'Clear everything');

  /* The saved link as a QR code. The library arrives after the sheet, so the code is filled in by main.js. */
  /* Someone with only this phone can't scan it, so the link is offered here too. */
  const qr = () => sheet('Scan with your other device', `<div class="code"></div>
${button('btn', 'data-save', 'Only have this device? Send the link')}
${SAVED}`, button('btn done', 'data-return', 'Back'));
  /* What goes in the sheet. `QR` is the library, or nothing if it didn't load. Past version 25 the squares get too small to scan. */
  function code(QR, url) {
    let made;
    try {
      const L = QR.correction.L;
      made = QR.generate(url, { minCorrectionLevel: L, maxCorrectionLevel: L, maxVersion: 25 });
    } catch (err) {
      /* 4 is the library's "too much data". */
      return { html: `<p class="status">${err.code === 4 ? 'Your list is too long for a code.' : "The code couldn't be made."} Use the link instead.</p>` };
    }
    return { made, html: '<canvas role="img" aria-label="QR code with your films"></canvas><p class="small">Anyone who scans it can see your list.</p>' };
  }

  /* A link that has been opened. No text means the film list it has to be read against is still coming. */
  function add(flow, text) {
    if (text === null) return sheet('Your films link', '<p class="status" role="status">Reading it…</p>');
    const got = flow.peek(text);
    const say = message => sheet('Your films link', `<p class="status">${message}</p>`);
    if (!got) return say(DAMAGED);
    const found = got.loved + got.seen + got.disliked;
    const lacks = got.missing ? `${got.missing} ${got.missing === 1 ? "isn't" : "aren't"} in this app.` : '';
    if (!found) return say(lacks ? `Nothing to add. ${lacks}` : 'That link has no films in it.');
    if (!got.fresh) return say(`Everything in that link is already here. ${lacks}`.trim());
    return sheet('Add these films?', `<p>${counts(got)}.</p>
<p>${got.fresh} ${got.fresh === 1 ? 'is' : 'are'} new here. ${lacks}</p>
${button('btn main', 'data-add', 'Add them')}`, button('btn done', 'data-close', 'Not now'));
  }

  /* Shown once. `home` is how this device reaches the home screen: 'ios', 'prompt', or null where it can't. */
  function reminder(flow, home) {
    const how = home === 'ios' ? `<p>Safari clears sites you haven't opened for 7 days. Tap Share, then "Add to Home Screen". It starts empty, so open "Use my ratings" there and tap "Paste".</p>`
      : home === 'prompt' ? button('btn', 'data-install', 'Add to home screen') : '';
    return sheet('Your films are kept on this device', `<p>Save a link as well, in case this device loses them. Anyone with the link can see your list.</p>
${SAVE}
${SAVED}
<div class="home">${how}</div>`, button('btn done', 'data-close', 'Done'));
  }

  const Views = { advice, genre, niche, links, time, like, picks, compare, row, around, SETS, people, history, shelf, about, films, qr, code, sure, clear, add, reminder, rates, length, pageBody, esc, DAMAGED, NOTHING };
  root.Views = Views;
  if (typeof module !== 'undefined') module.exports = Views;
})(typeof window === 'undefined' ? globalThis : window);
