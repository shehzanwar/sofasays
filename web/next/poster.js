/* Poster addresses and markup. Load after posters.js. The cover always sits under the image: style.css shows it
   when there's none, when it fails or when it's slow. Display only: none of this reaches the engines. */
(function (root) {
  if (typeof module !== 'undefined' && !root.POSTERS) require('../posters.js');
  const BASE = {
    movie: { small: 'https://image.tmdb.org/t/p/w342', large: 'https://image.tmdb.org/t/p/w780' },
    tv: { small: 'https://static.tvmaze.com/uploads/images/medium_portrait/', large: 'https://static.tvmaze.com/uploads/images/original_untouched/' }
  };
  const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const esc = s => String(s).replace(/[&<>"']/g, c => ESC[c]);

  function url(kind, item, size = 'small') {
    const path = (root.POSTERS || {})[kind]?.[`${item.t}|${item.y}`];
    return path ? BASE[kind][size] + path : null;
  }

  function html(kind, item, size = 'small') {
    let h = 0;
    for (const c of String(item.t)) h = (h * 31 + c.codePointAt(0)) >>> 0;
    const img = (src, attr = '') => src ? `<img${attr} src="${esc(src)}" alt="" decoding="async">` : '';
    // TVmaze originals are heavy and there is no middle size: show the small one until the full one arrives.
    const images = kind === 'tv' && size === 'large'
      ? img(url(kind, item, 'small')) + img(url(kind, item, size), ' class="full"')
      : img(url(kind, item, size));
    return `<span class="poster"><span class="cover" data-c="${h % 5}">${esc(item.t)}</span>` + images + '</span>';
  }

  /* TVmaze's full posters run from 80 KB to over 2 MB. These well-known shows' are under 400 KB (measured
     31 December 2026), so the opening slideshow uses only them. Film posters are all small enough. */
  const LIGHT = new Set(["Breaking Bad", "The Wire", "The Sopranos", "Better Call Saul", "Band of Brothers", "The Office", "Parks and Recreation", "Community", "30 Rock", "Arrested Development", "Veep", "Derry Girls", "Lost", "Twin Peaks", "True Detective", "The Americans", "Mad Men", "Peaky Blinders", "Battlestar Galactica", "Firefly", "Avatar: The Last Airbender", "Arcane", "Cowboy Bebop", "Death Note", "Samurai Champloo", "Monster", "Gravity Falls", "Over the Garden Wall", "Normal People", "One Day", "Pride and Prejudice", "Sherlock", "Unbelievable", "Ripley", "Buffy the Vampire Slayer", "Penny Dreadful", "Daredevil", "Justified", "Sacred Games"]);
  const light = (kind, item) => kind === 'movie' || LIGHT.has(item.t);

  /* The longer list's film posters and scores. What is already here stays. */
  function add(posters, scores) {
    for (const [name, more] of [['POSTERS', posters], ['SCORES', scores]]) { const all = root[name] ||= {}; all.movie = { ...more, ...all.movie }; }
  }

  const Poster = { url, html, light, add };
  root.Poster = Poster;
  if (typeof module !== 'undefined') module.exports = Poster;
})(typeof window === 'undefined' ? globalThis : window);
