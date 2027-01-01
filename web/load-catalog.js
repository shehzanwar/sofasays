/* Loads the real catalog made by pipeline/build_catalog.py: catalog.json plus vectors.bin (one signed byte per number). */
/* After running the pipeline, set this to 'data' to use the full catalog in place of the sample. */
if (typeof window !== 'undefined') window.CATALOG_URL = '';

(function (root) {
  function unpack(meta, bytes) {
    if (bytes.length !== meta.films.length * meta.dims) throw new Error('catalog.json and vectors.bin do not match. Build them again.');
    return meta.films.map(([id, t, y, g, k, q], i) => ({ i, id, t, y, g, k, q, tags: [], v: Float32Array.from(bytes.subarray(i * meta.dims, (i + 1) * meta.dims)) }));
  }
  async function load(base) {
    const [a, b] = await Promise.all([fetch(base + '/catalog.json'), fetch(base + '/vectors.bin')]);
    if (!a.ok || !b.ok) throw new Error('Catalog not found at ' + base);
    return unpack(await a.json(), new Int8Array(await b.arrayBuffer()));
  }
  /* The longer film list, web/more-films.js. Its first lines are the sample's films, which keep their own words and
     scores and gain an id and the 40 scales. Posters and scores are kept off the films, so no engine can read them. */
  function unpackMore(more, sample) {
    const steps = unpackSteps(more, sample);
    for (;;) { const { done, value } = steps.next(); if (done) return value; }
  }
  /* The same, a hundred films at a time, so a page can draw and answer taps in between. */
  function* unpackSteps(more, sample) {
    const bad = () => { throw new Error('The longer film list is damaged. Build it again.'); };
    if (more.v !== 1) bad();
    const lines = more.films.split('\n'), raw = atob(more.scales), posters = {}, scores = {};
    if (lines.length < sample.length || raw.length !== lines.length * 40) bad();
    const percent = s => /^\d+$/.test(s) && +s <= 100 ? +s / 100 : bad();
    /* A quality ending in ~ is a guess, written on the line that was stretched to pass the mark, and may be over 100. q is
       the number at most 1. r, which orders films, shrinks it back to the model's own narrower spread. */
    const quality = s => {
      if (!s.endsWith('~')) return { q: percent(s) };
      const n = s.slice(0, -1), { mid, spread } = more.guess || {};
      if (!/^\d+$/.test(n) || !(mid >= 0 && spread > 0)) bad();
      return { q: Math.min(1, n / 100), r: Math.min(1, Math.max(0.2, mid + spread * (n / 100 - mid))) };
    };
    const read = (line, i) => {
      const parts = line.split('|');
      if (parts.length !== 10) bad();
      const [t, y, id, genres, fame, said, words, series, poster, score] = parts, own = sample[i], v = new Float32Array(40);
      /* One signed byte a number. */
      for (let j = 0; j < 40; j++) v[j] = raw.charCodeAt(i * 40 + j) << 24 >> 24;
      if (own) return own.t === t && String(own.y) === y ? { ...own, i, id: id || null, v } : bad();
      if (!t || !/^\d{4}$/.test(y) || !/^(..)*$/.test(words)) bad();
      const f = {
        i, t, y: +y, g: [...genres].map(c => more.genres[parseInt(c, 36)] || bad()), k: fame ? percent(fame) : 0, ...(fame || said ? quality(said) : { q: 0 }), v,
        tags: (words.match(/../g) || []).map(([w, n]) => [more.words[parseInt(w, 36)] || bad(), parseInt(n, 36) || bad()]), id: id || null, teach: !fame
      };
      if (!f.g.length && !f.teach) bad();
      if (series) { const m = series.match(/^(.+):(\d+)$/) || bad(); f.s = m[1]; f.n = +m[2]; }
      if (poster) posters[t + '|' + y] = poster;
      if (score) scores[t + '|' + y] = Number.isFinite(+score) ? +score : bad();
      return f;
    };
    const films = [];
    for (let i = 0; i < lines.length; i++) {
      films.push(read(lines[i], i));
      if (i % 100 === 99) yield;
    }
    return { films, posters, scores };
  }
  /* A script tag, because a page opened by double-clicking can't fetch. null if it doesn't arrive. */
  function more(document) {
    return new Promise(done => {
      const s = document.createElement('script'), end = list => { clearTimeout(late); done(list || null); };
      const late = setTimeout(end, 20000);
      s.src = 'more-films.js'; s.onload = () => end(root.MORE_FILMS); s.onerror = () => end();
      document.head.appendChild(s);
    });
  }
  root.Catalog = { load, unpack, unpackMore, unpackSteps, more };
  if (typeof module !== 'undefined') module.exports = root.Catalog;
})(typeof window === 'undefined' ? globalThis : window);
