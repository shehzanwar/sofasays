/* The only file that touches the page: routing, clicks, the pick strip, the sheets and links. */
{
const app = document.getElementById('app'), sheet = document.getElementById('sheet'), said = document.getElementById('said');
const calm = matchMedia('(prefers-reduced-motion: reduce)');
/* Whether another device could open this page's address. */
const web = /^https?:$/.test(location.protocol);
let flow, S, current = null, target = null, busy = false, visit = 0, opened = null, install = null, pasting = false;
/* The longer film list on its way, or null once it has arrived or failed. An import, a link and a genre wait for it. */
let loading = null;

const storage = name => { try { return window[name]; } catch { return null; } };
const $ = selector => app.querySelector(selector);
const focus = el => el?.focus({ preventScroll: true });
const wanted = () => location.hash.slice(1) || 'genre';
/* Whether the address is holding someone's films. */
const linked = () => location.hash.startsWith('#films=');
const address = (how, name, state) => { try { history[how + 'State'](state, '', '#' + name); return true; } catch { return false; } };

const wait = ms => new Promise(done => setTimeout(done, ms));
const parse = html => { const box = document.createElement('div'); box.innerHTML = html; return box; };

/* ---------- The longer film list ---------- */
/* Resolves once the screen has been painted and has stopped moving, so reading the list never makes it stutter. */
const settled = () => Promise.race([wait(500), new Promise(done => requestAnimationFrame(() => setTimeout(done)))
  .then(() => Promise.allSettled(document.getAnimations().map(a => a.finished)))]);
/* Runs the steps in short turns, so the screen can draw and a tap is answered between them. A page nobody is looking at
   has nothing to draw, and its timers are slow, so it runs straight through. So does a round that can't be shown without
   the list, before there is a flow. */
async function inTurns(steps) {
  for (let end = performance.now() + 8;;) {
    const { done, value } = steps.next();
    if (done) return value;
    if (performance.now() < end || document.hidden || !flow) continue;
    await wait(0);
    end = performance.now() + 8;
  }
}
/* Ready for flow.js, or null if it didn't come or is damaged. */
async function longList() {
  const data = await Catalog.more(document);
  if (!data) return null;
  await settled();
  try {
    const got = await inTurns(Catalog.unpackSteps(data, window.SAMPLE_CATALOG));
    Poster.add(got.posters, got.scores);
    return await inTurns(Engine.prepareSteps(got.films));
  } catch (err) { console.error(err); return null; }
}

/* Files nothing waits for, in script tags like the longer list. Without words.js, a reason is only the part flow.js puts
   together. A page drawn before outside.js arrives, or without it, shows only the audience's score. */
function late(src) {
  const script = document.createElement('script');
  script.src = src;
  script.onerror = () => script.remove();
  document.head.appendChild(script);
}

/* ---------- Posters: each fades in over its cover, unless the device already had it ---------- */
const loaded = new Set(), born = new WeakMap(), preloads = new Map();
function settle(root) {
  for (const img of root.querySelectorAll('.poster img:not(.ready)')) {
    if (loaded.has(img.src) || (img.complete && img.naturalWidth)) { img.decoding = 'sync'; img.classList.add('instant', 'ready'); }
    else born.set(img, performance.now());
  }
}
/* Resolves when every poster in `els` can be drawn, or after 300ms. */
const drawn = els => Promise.race([wait(300), Promise.all(els.map(el => el.querySelector('img:not(.full)')).map(img =>
  !img || img.classList.contains('ready') ? null : new Promise(done => img.addEventListener('ready', done, { once: true }))))]);
function preload(item, size = S.kind === 'tv' ? 'small' : 'large') {
  const src = Poster.url(S.kind, item, size);
  if (!src) return Promise.resolve(false);
  if (!preloads.has(src)) {
    const img = new Image();
    img.src = src;
    preloads.set(src, img.decode().then(() => { loaded.add(img.src); return true; }, () => { preloads.delete(src); return false; }));
  }
  return preloads.get(src);
}

/* ---------- Changes within a screen ----------
   The old part is laid over the new one and fades away, so the new one is live at once. */
const FADE = 220, OUT = 90;
const SCREENS = { genre: Views.genre, niche: Views.niche, time: Views.time, picks: Views.picks, compare: Views.compare };
/* How long the torn ticket is on screen before moving on. */
const TEAR = 220;
const boxOf = (el, host) => {
  const a = el.getBoundingClientRect(), b = host.getBoundingClientRect();
  return { left: a.left - b.left, top: a.top - b.top + host.scrollTop, width: a.width, height: a.height, padding: getComputedStyle(el).padding };
};
const clearGhosts = host => host.querySelectorAll(':scope > .ghost').forEach(g => g.remove());
function leave(host, el, box, ms, hold) {
  el.classList.remove('rise'); /* moving it into the ghost would start the entrance again */
  const ghost = document.createElement('div');
  ghost.className = 'ghost';
  ghost.inert = true;
  ghost.setAttribute('aria-hidden', 'true');
  for (const node of [el, ...el.querySelectorAll('*')]) for (const a of [...node.attributes]) if (a.name === 'id' || a.name === 'tabindex' || (a.name.startsWith('data-') && a.name !== 'data-c')) node.removeAttribute(a.name);
  for (const side of ['left', 'top', 'width', 'height']) el.style[side] = box[side] + 'px';
  el.style.padding = box.padding;
  ghost.append(el);
  host.append(ghost);
  const go = () => {
    /* Words go first. A pick's words then take their backing with them, so a poster that grew under them never shows through the letters. */
    const info = el.matches('.info, .item');
    (el.matches('.info') ? [...el.children] : el.querySelectorAll('.words, .sel')).forEach(w => w.animate({ opacity: [1, 0] }, { duration: OUT, fill: 'forwards' }));
    ghost.animate({ opacity: [1, 0] }, { duration: ms, delay: info ? OUT : 0, easing: 'ease-out', fill: 'forwards' }).onfinish = () => ghost.remove();
  };
  hold ? hold.then(go) : go();
}
/* New words come up 8px as the old ones go. */
const rise = (el, delay = 60) => el.animate([{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 150, delay, easing: 'ease-out', fill: 'backwards' });
const slide = (el, from) => Math.abs(from) > .5 && el.animate([{ transform: `translateY(${from}px)` }, { transform: 'none' }], { duration: FADE, easing: 'ease-out' });
/* Hold the old posters over the new ones until those can be drawn, so no covers flash past. */
function crossfade(host, old, box, fresh, ms = FADE) {
  fresh.dataset.held = '';
  const hold = drawn(fresh.matches('.poster') ? [fresh] : [...fresh.querySelectorAll('.poster')]);
  hold.then(() => delete fresh.dataset.held);
  leave(host, old, box, ms, hold);
  return hold;
}

/* The tall phones' groups put words under two small posters, where a long pair may not fit: smaller words first, and
   where that isn't enough either, the whole screen takes the other layout (.plain). style.css does both. */
function fit() {
  const screen = $('.screen.like'), words = screen ? [...screen.querySelectorAll('.bands > .band > .words')] : [];
  if (!words.length) return;
  screen.classList.remove('plain');
  for (const w of words) w.classList.remove('small');
  /* The other layouts don't place the words on a grid. */
  if (getComputedStyle(words[0]).gridColumnStart === 'auto') return;
  const over = w => w.scrollWidth > w.clientWidth || w.scrollHeight > w.clientHeight;
  for (const w of words) if (over(w)) { w.classList.add('small'); if (over(w)) screen.classList.add('plain'); }
}
addEventListener('resize', fit);
/* Measured again once the app's own type has arrived. */
document.fonts?.addEventListener('loadingdone', fit);

const draw = name => Object.hasOwn(SCREENS, name) ? SCREENS[name](flow) : Views.like(flow, +name.slice(4));

/* Show a screen. `move` means we came from another one: crossfade, and tell the screen reader where we are. */
function show(name, move) {
  current = name; target = null; busy = false; visit++;
  const paint = () => {
    app.innerHTML = draw(name);
    fit();
    settle(app);
    if (name === 'picks') bindStrip();
    if (name === 'compare') $('.item.on')?.scrollIntoView({ block: 'nearest' });
    if (name === 'genre' || name === 'niche') slideshow();
    if (move) focus($('h1'));
  };
  if (move && document.startViewTransition && !calm.matches) document.startViewTransition(() => { paint(); app.firstElementChild.classList.add('enter'); }).finished.then(remind);
  else { paint(); remind(); }
}
/* Redraw what a change to the owner's films can alter. */
function refresh() {
  if (current === 'genre') { $('.genre .links').innerHTML = Views.links(flow); return; }
  /* Taking on the longer list can send a round back to its groups. */
  const name = flow.reach(current);
  if (name !== current) address('replace', name, history.state);
  show(name, false);
}

/* The address names the screen, so the phone's Back button goes back one question. */
function arrive() {
  if (linked()) return openLink();
  if (sheet.open && sheet.dataset.name === 'add') sheet.close();
  const name = flow.reach(wanted());
  if (name !== wanted()) address('replace', name, history.state);
  if (name === current) return;
  if (sheet.open) sheet.close();
  show(name, current !== null);
}
function go(step) {
  const name = flow.reach(step);
  if (name === current) return show(name, false);
  if (!address('push', name, { from: current })) location.hash = name;
  show(name, true);
}
function goBack() {
  const prev = flow.prev(current);
  if (!prev) return;
  if (history.state?.from === prev) history.back();
  else { address('replace', prev, null); arrive(); }
}

/* ---------- Picks: a strip of posters, and the chosen one's details under it ----------
   The strip is a plain sideways scroller, so it follows the finger. The poster nearest the middle is the chosen one,
   S.tab, and select() is what changes it. With three picks the strip holds them three times over: once it stops on a
   copy, it jumps to the same poster in the middle set, where there is room to go on either way. */
const strip = () => $('.strip');
const count = () => S.picks.length;
/* Where the middle set starts, the real one, and whether a slide is outside it. */
const first = () => count() > 2 ? count() * (Views.SETS - 1) / 2 : 0;
const copy = k => count() > 2 && (k < first() || k >= first() + count());
/* The scroll position that centres a slide. */
const leftOf = k => { const s = strip(), el = s.children[k]; return el.offsetLeft - (s.clientWidth - el.offsetWidth) / 2; };
function nearest() {
  const at = strip().scrollLeft, all = [...strip().children].map((_, k) => Math.abs(leftOf(k) - at));
  return all.indexOf(Math.min(...all));
}
const move = (k, how = 'instant') => strip().scrollTo({ left: leftOf(k), behavior: how });
/* `aim` is the slide a tap or key is scrolling to. `measured` is the size the strip was placed at. */
let aim = null, finger = false, timer = 0, measured = '';
const size = () => `${strip().clientWidth},${strip().firstElementChild.offsetWidth}`;
function place() {
  aim = null;
  measured = size();
  move(first() + S.tab);
}
const onStrip = () => current === 'picks' && !!strip()?.clientWidth;
function select(i) {
  if (!flow.choose(i)) return;
  names();
  drawDetail();
  said.textContent = titleOf(S.picks[i].role).textContent;
}
/* The role over the posters, and the neighbours' names under them. The same buttons stay, so focus stays. */
function names() {
  const next = parse(Views.picks(flow));
  $('h1').textContent = next.querySelector('h1').textContent;
  const sides = [...app.querySelectorAll('.beside')], held = sides.indexOf(document.activeElement);
  [...next.querySelectorAll('.beside')].forEach((fresh, i) => {
    sides[i].innerHTML = fresh.innerHTML;
    sides[i].hidden = fresh.hidden;
  });
  /* With two, the name that was pressed goes: focus moves to the other. */
  if (held >= 0 && sides[held].hidden) focus(sides[1 - held]);
}
/* One step left or right: a tap on a neighbour, its name, or an arrow key. */
function step(by) {
  const n = count();
  if (n < 2) return;
  /* A step still on its way is finished first, so quick presses add up. */
  if (aim !== null) { move(aim); select(aim % n); }
  let k = aim ?? nearest();
  if (copy(k)) { k = first() + k % n; move(k); }
  if (k + by < 0 || k + by >= strip().children.length) return;
  aim = k + by;
  move(aim, calm.matches ? 'instant' : 'smooth');
}
/* The strip has stopped: on a copy, jump to the real one. Never while a finger is on it. */
function stopped() {
  clearTimeout(timer);
  if (finger || !onStrip() || size() !== measured) return;
  const k = nearest(), n = count();
  /* Still on its way: more scrolling will follow. The end of the jump before a step can be told late. */
  if ((aim !== null && k !== aim) || Math.abs(leftOf(k) - strip().scrollLeft) > 2) return;
  aim = null;
  if (copy(k)) move(first() + k % n);
  select(k % n);
}
const later = () => { clearTimeout(timer); timer = setTimeout(stopped, 140); };
function follow() {
  /* A change of size moves the strip by itself, before place() has put it back. */
  if (!onStrip() || size() !== measured) return;
  select(nearest() % count());
  later();
}
/* Turning the phone, resizing and a font arriving all change the posters' size: the pick stays. */
const sized = new ResizeObserver(() => { if (onStrip() && size() !== measured) place(); });
function bindStrip() {
  const el = strip();
  finger = false;
  clearTimeout(timer);
  place();
  sized.disconnect();
  sized.observe(el);
  el.addEventListener('scroll', follow, { passive: true });
  el.addEventListener('scrollend', stopped);
  /* A finger or a wheel takes over from a step. */
  el.addEventListener('touchstart', () => { finger = true; aim = null; }, { passive: true });
  el.addEventListener('wheel', () => { aim = null; }, { passive: true });
  const up = e => { finger = e.touches.length > 0; if (!finger) later(); };
  for (const type of ['touchend', 'touchcancel']) el.addEventListener(type, up, { passive: true });
}

/* ---------- Redrawing one pick, or one row of Compare ----------
   Only the parts that changed move. Rating the same title changes only what is said and the buttons.
   A new title changes all the words, which move as one block. */
const PARTS = { rate: ['.say', '.acts', '.gone p'], swap: ['.info', '.acts', '.gone p'] };
const partsOf = (page, slots) => slots.flatMap(slot => [...page.querySelectorAll(slot)].slice(0, 1).map(el => ({ slot, el, text: slot === '.acts' ? el.textContent : el.innerHTML })));
function drawDetail() {
  const page = $('.side > .detail'), p = S.picks[S.tab];
  clearGhosts(page);
  const same = page.dataset.role === p.role && page.dataset.i === String(p.i), top = page.querySelector('.scroll')?.scrollTop;
  const slots = PARTS[same ? 'rate' : 'swap'];
  const olds = partsOf(page, slots).map(o => ({ ...o, box: boxOf(o.el, page) }));
  /* Outside scores that arrived after this title was drawn wait for the next one, so nothing moves under the reader. */
  const outside = same && !page.hasAttribute('data-outside') ? null : window.OUTSIDE;
  const next = parse(Views.pageBody(flow, p, outside));
  /* On a screen that has just arrived, new words would play the entrance again and move. */
  next.querySelectorAll('.rise').forEach(el => el.classList.remove('rise'));
  page.replaceChildren(...next.childNodes);
  Object.assign(page.dataset, { role: p.role, i: p.i });
  page.toggleAttribute('data-outside', !!outside);
  if (same) page.querySelector('.scroll').scrollTop = top;
  if (calm.matches) return;
  const news = partsOf(page, slots);
  for (const { slot, el, text, box } of olds) {
    const now = news.find(n => n.slot === slot);
    if (now && now.text === text) slide(now.el, box.top - boxOf(now.el, page).top);
    else leave(page, el, box, OUT);
  }
  for (const { slot, text, el } of news) if (!olds.some(o => o.slot === slot && o.text === text)) rise(el, OUT); /* once the old words are gone */
}
/* The posters a change of title has made wrong, copies and all. The one in view fades. */
function drawStrip() {
  clearGhosts(strip());
  const inView = nearest();
  const next = parse(Views.picks(flow)).querySelectorAll('.slide');
  [...strip().children].forEach((slot, k) => {
    const fresh = next[k];
    if (fresh.hasAttribute('aria-label')) slot.setAttribute('aria-label', fresh.getAttribute('aria-label'));
    if (slot.dataset.i === fresh.dataset.i) return;
    slot.dataset.i = fresh.dataset.i;
    clearGhosts(slot);
    const old = slot.firstElementChild, poster = fresh.firstElementChild, box = boxOf(old, slot);
    old.replaceWith(poster);
    settle(slot);
    if (k === inView && !calm.matches) crossfade(slot, old, box, poster);
  });
}
function drawRow(role) {
  const list = $('.ranked'), old = list.querySelector(`:scope > .item[data-role="${role}"]`), at = S.picks.findIndex(p => p.role === role);
  if (!old || at < 0) return;
  clearGhosts(list);
  const p = S.picks[at], same = old.dataset.i === String(p.i), top = list.scrollTop;
  const outside = same && !old.hasAttribute('data-outside') ? null : window.OUTSIDE;
  const next = parse(Views.row(flow, at, outside)).firstElementChild;
  /* The same title keeps its loaded poster. */
  if (same) next.querySelector('.poster').replaceWith(old.querySelector('.poster').cloneNode(true));
  const box = boxOf(old, list);
  old.replaceWith(next);
  settle(list);
  list.scrollTop = top;
  if (calm.matches) return;
  if (same) next.querySelectorAll('.why, .sel').forEach(el => rise(el, 0));
  else leave(list, old, box, FADE);
}
function redraw(role) {
  if (current === 'compare') return drawRow(role);
  drawStrip();
  if (S.picks[S.tab].role === role) drawDetail();
}

/* What an empty place says can depend on what has just left another one. */
const redrawEmpty = but => S.picks.filter(p => p.i === null && p.role !== but).forEach(p => redraw(p.role));
/* A phone tab can stay open for days, so look again on coming back to it. */
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && flow && (current === 'picks' || current === 'compare') && S.picks.some(p => p.i === null)) { flow.refill(); show(current, false); }
});

/* Other groups of the same kind: only the three bands change. */
function more() {
  flow.more();
  const host = $('.bands'), next = [...parse(draw(current)).querySelectorAll('.band')];
  clearGhosts(host);
  const olds = [...host.querySelectorAll(':scope > .band')];
  if (!olds.length || olds.length !== next.length) { show(current, false); return focus($('[data-more]')); }
  const boxes = olds.map(el => boxOf(el, host));
  olds.forEach((el, i) => el.replaceWith(next[i]));
  fit();
  settle(host);
  if (!calm.matches) olds.forEach((el, i) => crossfade(host, el, boxes[i], next[i]).then(() => rise(next[i].querySelector('.words'))));
}

/* "Must have an ending": only the time rows change, and the switch keeps focus.
   A row that says the same slides to its new place; one that changed fades into its new words. */
function setEnding(on) {
  flow.setEnding(on);
  const host = $('.rows');
  clearGhosts(host);
  const same = el => el.textContent + el.querySelector('img')?.getAttribute('src');
  const olds = new Map([...host.querySelectorAll(':scope > .row')].map(el => [el.dataset.budget, { el, box: boxOf(el, host) }]));
  const rows = [...parse(Views.time(flow)).querySelectorAll('.row')].map(fresh => {
    const old = olds.get(fresh.dataset.budget);
    if (!old || same(old.el) !== same(fresh)) return { fresh, el: fresh, old };
    old.el.setAttribute('aria-pressed', fresh.getAttribute('aria-pressed'));
    return { el: old.el, old };
  });
  host.replaceChildren(...rows.map(r => r.el));
  settle(host);
  if (calm.matches) return;
  for (const [budget, { el, box }] of olds) if (!rows.some(r => r.el.dataset.budget === budget)) leave(host, el, box, OUT);
  for (const { fresh, el, old } of rows) {
    if (!old) rise(el, OUT);
    else if (!fresh) slide(el, old.box.top - boxOf(el, host).top);
    else crossfade(host, old.el, old.box, el).then(() => rise(el.querySelector('.words')));
  }
}

/* A longer time was allowed: the third role can change with it, so everything about the picks is drawn again. */
function anyLength() {
  flow.anyLength();
  if (current === 'compare') show(current, false);
  else { names(); drawStrip(); drawDetail(); }
  const title = titleOf(S.picks[S.tab].role);
  said.textContent = title.textContent;
  focus(title);
}

/* Movies or shows: the switch stays put while the poster and genres change. */
function setKind(kind) {
  flow.setKind(kind);
  app.querySelectorAll('[data-kind]').forEach(b => b.setAttribute('aria-pressed', b.dataset.kind === kind));
  $('.ticket').setAttribute('aria-pressed', S.genre === null);
  const next = parse(Views.genre(flow)), screen = $('.screen'), heading = $('h1'), was = heading.getBoundingClientRect().top;
  clearGhosts(screen);
  const chips = $('.chips'), box = boxOf(chips, screen), fresh = next.querySelector('.chips');
  chips.replaceWith(fresh);
  changeHero(next.querySelector('.hero .poster'));
  slideshow();
  if (calm.matches) return;
  leave(screen, chips, box, OUT);
  rise(fresh);
  slide(heading, was - heading.getBoundingClientRect().top);
}
function changeHero(fresh, ms) {
  const hero = $('.hero');
  clearGhosts(hero);
  const old = hero.querySelector('.poster');
  if (!fresh || !old) { old?.remove(); if (fresh) hero.prepend(fresh); return; }
  const box = boxOf(old, hero);
  old.replaceWith(fresh);
  settle(hero);
  if (!calm.matches) crossfade(hero, old, box, fresh, ms);
}

/* ---------- The opening slideshow ----------
   A few well-known posters take turns, each shown only once it has loaded. It stays still when the device asks for less
   motion or less data, when it's paused, and while a sheet is open or the page is out of sight. */
const TURN = 5000, BLEND = 900, TURNS = 10;
let showing = 0, paused = false;
async function slideshow() {
  const mine = ++showing, live = () => mine === showing && (current === 'genre' || current === 'niche');
  const still = () => paused || busy || calm.matches || navigator.connection?.saveData || sheet.open || document.hidden;
  const pause = $('.pause'), first = $('.hero .cover')?.textContent;
  const all = flow.faces(S.genre || null).filter(f => f.t !== first && Poster.light(S.kind, f));
  for (let i = all.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [all[i], all[j]] = [all[j], all[i]]; }
  const queue = all.slice(0, TURNS);
  pause.hidden = calm.matches || !!navigator.connection?.saveData || queue.length < 2;
  pause.setAttribute('aria-pressed', paused);
  for (let i = 0; queue.length > 1; i = (i + 1) % queue.length) {
    await wait(TURN);
    while (live() && still()) await wait(500);
    if (!live()) return;
    if (!await preload(queue[i], 'large')) { queue.splice(i--, 1); continue; }
    if (live() && !still()) changeHero(parse(Poster.html(S.kind, queue[i], 'large')).firstElementChild, BLEND);
  }
}

/* A genre tap shows a poster from that genre before moving on, but never holds you for more than 650ms. */
async function pickGenre(chip, genre) {
  const next = () => { flow.setGenre(genre); go(flow.next('genre')); };
  app.querySelectorAll('.chip').forEach(c => c.setAttribute('aria-pressed', c === chip));
  const here = visit;
  if (loading && S.kind === 'movie') { /* give the longer list a second to arrive */
    busy = true;
    await Promise.race([loading, wait(1000)]);
    if (here !== visit) return;
  }
  const face = genre && flow.face(genre);
  if (calm.matches || (genre && !face)) return next();
  busy = true;
  const started = performance.now();
  if (!genre) { await wait(TEAR); return here === visit && next(); } /* "Surprise me": the ticket tears first */
  const ready = await Promise.race([preload(face), wait(300).then(() => false)]);
  if (here !== visit) return;
  const shown = $('.hero .cover')?.textContent;
  if (ready && shown !== face.t) {
    changeHero(parse(Poster.html(S.kind, face, 'large')).firstElementChild);
    await wait(Math.min(300, 650 - (performance.now() - started)));
    if (here !== visit) return;
  }
  next();
}
const chipUnder = e => e.target.closest?.('[data-genre]');
document.addEventListener('pointerdown', e => {
  const genre = chipUnder(e)?.dataset.genre, face = genre && !calm.matches && flow.face(genre);
  if (face) preload(face);
});
function ask(role) {
  const before = S.asking;
  S.asking = role; flow.save();
  if (before && before !== role) redraw(before);
  redraw(role);
}
/* A pick's title, or what its empty place says. The old words fading out come after the new, so the first match is it. */
const titleOf = role => current === 'compare' ? $(`.ranked > .item[data-role="${role}"] > .entry`)
  : $('.side > .detail > .scroll h2') || $('.side > .detail > .gone p');
/* Where "Any good?" is, to be read out. */
const question = role => current === 'compare' ? $(`.ranked > .item[data-role="${role}"] > .sel .ask`) : $('.side > .detail > .scroll .ask .sub');

/* ---------- Sheets ---------- */
function openSheet(name, extra) {
  sheet.dataset.name = name;
  sheet.innerHTML = Views[name](flow, extra);
  sheet.showModal();
  sheet.scrollTop = 0;
}
sheet.addEventListener('close', () => {
  if (sheet.open) return; /* another sheet has already taken its place */
  dropLink();
  const name = sheet.dataset.name === 'qr' ? 'films' : sheet.dataset.name; /* the code is part of Your films */
  focus($(`[data-open="${name}"]`) || (name === 'films' ? $('h1') : null));
});
sheet.addEventListener('click', e => { if (e.target === sheet) sheet.close(); });
/* The person the history sheet is for. */
const whose = () => +(sheet.querySelector('[data-whose][aria-pressed="true"]')?.dataset.whose || 0);
/* A file or a link has been read: say so, and offer what it makes possible. */
function imported() {
  sheet.querySelector('.status').textContent = S.note;
  const friend = sheet.querySelector('.shelf');
  if (friend) friend.innerHTML = Views.shelf(flow);
  refresh();
}

/* ---------- Links that hold someone's films ---------- */
/* A link was opened, at first load or while the app was open. Ask before adding anything. */
function openLink() {
  const text = location.hash.slice(1);
  if (current === null) show(flow.reach('genre'), false);
  if (sheet.open && sheet.dataset.name === 'add' && opened === text) return;
  if (sheet.open) sheet.close();
  opened = text;
  openSheet('add', loading ? null : text);
  loading?.then(() => {
    if (!sheet.open || sheet.dataset.name !== 'add' || opened !== text || !linked()) return;
    sheet.innerHTML = Views.add(flow, text);
    focus(sheet.querySelector('button'));
  });
}
/* Once answered, the films leave the address, so a reload or Back doesn't ask again. */
function dropLink() {
  if (linked() && !address('replace', current, history.state)) location.replace('#' + current);
}
/* The button pastes while the field is empty, so nobody has to press and hold on a phone. Then it adds. */
const pasteLabel = () => { sheet.querySelector('[data-paste]').textContent = sheet.querySelector('[data-link]').value.trim() ? 'Add' : 'Paste'; };
async function paste() {
  const field = sheet.querySelector('[data-link]'), people = S.n;
  if (!field.value.trim()) {
    let copied = '';
    try { copied = await navigator.clipboard.readText(); } catch { return field.focus(); } /* not allowed: paste by hand */
    if (!field.isConnected || S.n !== people) return;
    if (!copied.includes('films=') && !flow.peek(copied)) { sheet.querySelector('.status').textContent = Views.NOTHING; return; }
    field.value = copied;
    pasteLabel();
  }
  if (loading) {
    if (pasting) return;
    pasting = true;
    sheet.querySelector('.status').textContent = 'Reading it…';
    await loading;
    pasting = false;
    if (!field.isConnected || S.n !== people) return;
  }
  if (!flow.addFilms(field.value, whose())) { sheet.querySelector('.status').textContent = Views.DAMAGED; return; }
  field.value = '';
  pasteLabel();
  imported();
}
/* The link that brings the owner's films back: what is shared, copied and put in the code. */
const savedLink = () => `${location.href.split('#')[0]}#films=${flow.filmsText()}`;
/* Share the link where a phone can, else copy it, else show it to be copied by hand. */
async function saveFilms() {
  const url = savedLink();
  const said = sheet.querySelector('.saved'), box = sheet.querySelector('.address');
  navigator.storage?.persist?.()?.catch(() => {});
  said.textContent = '';
  box.hidden = true;
  if (matchMedia('(pointer: coarse)').matches && navigator.share) {
    try { await navigator.share({ url }); return; }
    catch (err) { if (err.name === 'AbortError') return; }
  }
  try { await navigator.clipboard.writeText(url); said.textContent = 'Link copied'; }
  catch {
    said.textContent = 'Copy this link';
    box.value = url;
    box.hidden = false;
    box.focus();
    box.setSelectionRange(0, url.length, 'backward'); /* all of it, showing where it starts */
    box.scrollLeft = 0;
  }
}
/* ---------- The QR code ---------- */
/* The library is fetched the first time a code is asked for, so it never slows the first screen. */
let library = null, made = null;
const loadQR = () => library ||= new Promise(done => {
  const script = document.createElement('script');
  script.src = 'next/qr.js';
  script.onload = done;
  script.onerror = () => { library = null; script.remove(); done(); }; /* try again next time */
  document.head.append(script);
});
async function showCode() {
  openSheet('qr');
  focus(sheet.querySelector('[data-return]'));
  const place = sheet.querySelector('.code');
  await loadQR();
  if (!place.isConnected) return;
  const got = Views.code(window.QR, savedLink());
  made = got.made;
  place.innerHTML = got.html;
  paintCode();
}
/* Whole device pixels to a module, so no edge is blurred. The quiet zone is 4 modules on each side. */
function paintCode() {
  const canvas = sheet.querySelector('.code canvas');
  if (!canvas) return;
  const modules = made.size + 8, ratio = devicePixelRatio || 1;
  /* As wide as the sheet, up to 360px, and smaller on a screen too short to show all of it. */
  const room = Math.min(360, canvas.parentNode.clientWidth, Math.max(240, innerHeight * .92 - 264));
  const each = Math.max(1, Math.floor(room * ratio / modules));
  canvas.width = canvas.height = modules * each;
  canvas.style.width = canvas.style.height = canvas.width / ratio + 'px';
  const pen = canvas.getContext('2d');
  pen.fillStyle = '#fff';
  pen.fillRect(0, 0, canvas.width, canvas.height);
  pen.fillStyle = '#000';
  for (let y = 0; y < made.size; y++) for (let x = 0; x < made.size; x++) if (made.get(x, y)) pen.fillRect((x + 4) * each, (y + 4) * each, each, each);
}
addEventListener('resize', paintCode);
document.addEventListener('input', e => { if (e.target.matches?.('[data-link]')) pasteLabel(); });
function forget(button) {
  const [kind, ...key] = button.dataset.forget.split('|');
  const at = [...sheet.querySelectorAll('[data-forget]')].indexOf(button), top = sheet.querySelector('.list').scrollTop, outer = sheet.scrollTop;
  flow.forget(kind, key.join('|'));
  sheet.innerHTML = Views.films(flow, web);
  const list = sheet.querySelector('.list'), left = sheet.querySelectorAll('[data-forget]');
  if (list) list.scrollTop = top;
  sheet.scrollTop = outer;
  focus(left[Math.min(at, left.length - 1)] || sheet.querySelector('[data-close]'));
  refresh();
}

/* ---------- The one reminder, and the home screen ---------- */
const home = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone ? null
  : /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) ? 'ios'
  : install ? 'prompt' : null;
function remind() {
  if (current !== 'genre' || sheet.open || linked() || !flow.remindDue()) return;
  flow.reminded();
  openSheet('reminder', home());
}
addEventListener('beforeinstallprompt', e => {
  e.preventDefault();
  install = e;
  if (sheet.open && sheet.dataset.name === 'reminder') sheet.querySelector('.home').innerHTML = parse(Views.reminder(flow, home())).querySelector('.home').innerHTML;
});
addEventListener('storage', e => {
  if (flow && e.key === 'whatcha-shown') return flow.reshown();
  if (!flow || (e.key !== null && e.key !== 'whatcha-v2' && e.key !== 'whatcha-waiting')) return;
  flow.reload();
  if (!sheet.open) refresh();
});

/* ---------- One handler for every tap ---------- */
document.addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b || !flow || busy) return;
  const d = { ...b.dataset }; /* A copy: a redraw strips the old button while it fades. */
  if ('close' in d) sheet.close();
  else if (d.open) openSheet(d.open, web); /* only Your films looks at `web` */
  else if ('qr' in d) showCode();
  else if ('return' in d) { openSheet('films', web); focus(sheet.querySelector('[data-qr]')); }
  else if (d.people) {
    flow.setPeople(+d.people);
    const who = $('.who');
    if (who) {
      const next = parse(Views.genre(flow)).querySelector('.who');
      who.innerHTML = next.innerHTML;
      who.setAttribute('aria-label', next.getAttribute('aria-label'));
    }
    sheet.close();
  }
  else if ('back' in d) goBack();
  else if (d.kind) { if (d.kind !== S.kind) setKind(d.kind); }
  else if ('genre' in d) pickGenre(b, d.genre || null);
  else if ('niche' in d) { flow.setNiche(d.niche || null); go(flow.next('niche')); } /* "Any" is empty */
  else if (d.budget) { flow.setTime(d.budget); go(flow.next('time')); }
  else if (d.like || 'any' in d) {
    const person = +current.slice(4);
    flow.setLike(person, d.like ? +d.like : null);
    go(flow.next('like' + person));
  }
  else if ('more' in d) more();
  else if (d.step) step(+d.step);
  else if (d.to) { /* a poster in the strip: one of the two beside the chosen one */
    const by = [...strip().children].indexOf(b) - (aim ?? nearest());
    if (by) step(Math.sign(by));
  }
  else if ('compare' in d) go('compare');
  else if (d.row) { flow.choose(+d.row); goBack(); } /* back to the strip, on that pick */
  else if (d.seen) { ask(d.seen); focus(question(d.seen)); /* so "Any good?" is heard */ }
  else if (d.never) { S.asking = null; flow.save(); redraw(d.never); focus($(`.acts [data-seen="${d.never}"]`)); }
  else if (d.swap) {
    flow.swap(d.swap); redraw(d.swap); redrawEmpty(d.swap);
    const title = titleOf(d.swap);
    said.textContent = title.textContent;
    focus($(`[data-swap="${d.swap}"]`) || title);
  }
  else if (d.rate) { flow.rate(d.role, d.rate); redraw(d.role); redrawEmpty(d.role); focus(titleOf(d.role)); }
  else if (d.bring) {
    const empty = S.picks.filter(p => p.i === null).map(p => p.role);
    flow.bringBack(d.bring); empty.forEach(redraw);
    const title = titleOf(d.bring);
    said.textContent = title.textContent;
    focus(title);
  }
  else if (d.whose) {
    sheet.querySelectorAll('[data-whose]').forEach(x => x.setAttribute('aria-pressed', x === b));
    sheet.querySelector('[data-file]').value = ''; /* so the same file can be read again for someone else */
    sheet.querySelector('[data-link]').value = '';
    pasteLabel();
  }
  else if ('add' in d) {
    flow.addFilms(opened, 0);
    said.textContent = S.note;
    sheet.close();
    refresh();
  }
  else if ('pause' in d) { paused = !paused; b.setAttribute('aria-pressed', paused); }
  else if ('paste' in d) paste();
  else if ('save' in d) saveFilms();
  else if (d.forget) forget(b);
  else if ('clear' in d) { sheet.querySelector('.clear').innerHTML = Views.sure(); focus(sheet.querySelector('[data-keep]')); }
  else if ('keep' in d) { sheet.querySelector('.clear').innerHTML = Views.clear(); focus(sheet.querySelector('[data-clear]')); }
  else if ('wipe' in d) { flow.forgetAll(); sheet.close(); show('genre', false); }
  else if ('install' in d) { install?.prompt(); install = null; b.remove(); }
  else if ('anytime' in d) anyLength();
  else if ('again' in d) go('genre');
  else if ('restart' in d) { flow.restart(); go('genre'); }
});

document.addEventListener('keydown', e => {
  if (e.key === 'Enter' && e.target.matches?.('[data-link]')) return paste();
  const by = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
  if (!by || current !== 'picks' || sheet.open || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
  e.preventDefault();
  step(by);
});

document.addEventListener('change', async e => {
  const el = e.target;
  if ('ending' in el.dataset) setEnding(el.checked);
  else if ('shelf' in el.dataset) flow.setShelf(el.checked);
  else if ('file' in el.dataset) {
    const file = el.files[0];
    if (!file) return;
    const status = sheet.querySelector('.status'), people = S.n;
    const who = whose();
    status.textContent = 'Reading it…';
    try {
      const read = await Importers.readFile(file);
      await loading; /* so it is matched against the whole list */
      if (S.n !== people) return;
      flow.importRows(read, who);
      /* The input is left alone, so it still names the file that was read. */
      if (el.isConnected) imported(); else refresh();
    } catch (err) {
      status.textContent = `${err.message} Choose the CSV or ZIP exactly as it was downloaded.`;
      el.value = '';
    }
  }
});

/* A poster stays hidden until it is ready to draw whole. One that arrives at once was already here, so it doesn't fade. */
document.addEventListener('load', e => {
  const img = e.target;
  if (!(img instanceof HTMLImageElement) || !img.closest('.poster')) return;
  img.decode().catch(() => {}).then(() => {
    loaded.add(img.src);
    if (performance.now() - (born.get(img) ?? -Infinity) < 80) img.classList.add('instant');
    img.classList.add('ready');
    img.dispatchEvent(new Event('ready'));
  });
}, true);
/* A poster that fails to load is removed, leaving what is underneath. */
document.addEventListener('error', e => { if (e.target instanceof HTMLImageElement && e.target.closest('.poster')) e.target.remove(); }, true);
addEventListener('popstate', () => flow && arrive());
addEventListener('hashchange', () => flow && arrive());

(async () => {
  let movie = null;
  if (window.CATALOG_URL) try { movie = Engine.prepare(await Catalog.load(window.CATALOG_URL), false); } catch (err) { console.error(err); }
  const day = Math.floor((Date.now() - new Date().getTimezoneOffset() * 6e4) / 864e5);
  const sample = Engine.prepare(window.SAMPLE_CATALOG), session = storage('sessionStorage');
  /* A round saved on the longer list needs it before it can be read. */
  const early = !movie && Flow.needsMore(session, sample.length), longer = early ? await longList() : null;
  flow = Flow.create({ cats: { movie: movie || sample, tv: Engine.prepare(window.SAMPLE_TV) }, longer, local: storage('localStorage'), session, day, visit: Math.floor(Math.random() * 1e6),
    zone: Intl.DateTimeFormat().resolvedOptions().timeZone, languages: navigator.languages });
  S = flow.S;
  if (early) flow.short = !longer;
  /* Otherwise the first screen comes first. */
  else if (!movie) loading = settled().then(longList)
    .then(list => { if (list) flow.grow(list); else flow.short = true; })
    .catch(err => console.error(err))
    .then(() => { loading = null; });
  arrive();
  late('words.js');
  settled().then(() => late('outside.js'));
})();
}
