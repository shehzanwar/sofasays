/* Reads an IMDb ratings CSV, any Letterboxd CSV, or the whole Letterboxd export ZIP. Everything stays in the browser. */
(function (root) {
  function parseCSV(text) {
    const rows = []; let row = [], cell = '', q = false;
    text = text.replace(/^\uFEFF/, '');
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
      else if (c === '"') q = true;
      else if (c === ',') { row.push(cell); cell = ''; }
      else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
      else cell += c;
    }
    if (cell || row.length) { row.push(cell); rows.push(row); }
    const head = (rows.shift() || []).map(h => h.trim());
    return rows.filter(r => r.some(x => x)).map(r => Object.fromEntries(head.map((h, i) => [h, (r[i] || '').trim()])));
  }

  /* IMDb's "Title Type": a film, a show, or 'none' of the two (episodes, games, podcasts). null if the file doesn't say. */
  const TYPES = { movie: 'movie', tvmovie: 'movie', short: 'movie', tvshort: 'movie', video: 'movie', tvspecial: 'movie', tvseries: 'tv', tvminiseries: 'tv' };
  const typeOf = s => { const t = (s || '').toLowerCase().replace(/[^a-z]/g, ''); return t ? TYPES[t] || 'none' : null; };

  /* -> [{ title, year, id, rating 0-10 or null, type 'movie', 'tv', 'none' or null }] */
  function readCSV(text) {
    const rows = parseCSV(text); if (!rows.length) throw new Error('That file has no rows in it.');
    const has = k => k in rows[0], num = x => x === '' || x == null || isNaN(+x) ? null : +x;
    if (has('Const') && has('Title')) return { source: 'IMDb', rows: rows.map(r => ({ title: r.Title, year: num(r.Year), id: r.Const, rating: num(r['Your Rating']), type: typeOf(r['Title Type']) })) };
    if (has('Name') && has('Year')) return { source: 'Letterboxd', rows: rows.map(r => ({ title: r.Name, year: num(r.Year), id: null, rating: num(r.Rating) == null ? null : num(r.Rating) * 2, type: 'movie' })) };
    throw new Error("That doesn't look like an IMDb or Letterboxd export.");
  }

  /* Pulls named files out of a ZIP without a library. */
  async function unzip(buf, wanted) {
    const d = new DataView(buf), b = new Uint8Array(buf), out = {};
    let e = b.length - 22; while (e >= 0 && d.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0) throw new Error('That ZIP file could not be opened.');
    let p = d.getUint32(e + 16, true);
    for (let n = d.getUint16(e + 10, true); n > 0; n--) {
      const method = d.getUint16(p + 10, true), size = d.getUint32(p + 20, true), nl = d.getUint16(p + 28, true), at = d.getUint32(p + 42, true);
      const name = new TextDecoder().decode(b.subarray(p + 46, p + 46 + nl));
      if (wanted.includes(name)) {
        const start = at + 30 + d.getUint16(at + 26, true) + d.getUint16(at + 28, true), raw = b.slice(start, start + size);
        out[name] = method === 0 ? new TextDecoder().decode(raw)
          : await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
      }
      p += 46 + nl + d.getUint16(p + 30, true) + d.getUint16(p + 32, true);
    }
    return out;
  }

  async function readFile(file) {
    const buf = await file.arrayBuffer(), b = new Uint8Array(buf);
    if (b[0] === 0x50 && b[1] === 0x4b) {
      const f = await unzip(buf, ['ratings.csv', 'watched.csv']);
      if (!f['ratings.csv'] && !f['watched.csv']) throw new Error('No ratings.csv or watched.csv in that ZIP.');
      const seen = new Map();
      for (const n of ['watched.csv', 'ratings.csv']) if (f[n] && f[n].trim().includes('\n')) for (const r of readCSV(f[n]).rows) seen.set(key(r.title) + r.year, r);
      return { source: 'Letterboxd', rows: [...seen.values()] };
    }
    return readCSV(new TextDecoder().decode(buf));
  }

  const key = s => s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/&/g, 'and').replace(/[^\p{L}\p{N}]+/gu, '');

  /* A file's average rating for its films, or for its shows: people rate the two differently. Episodes and games count for
     neither. Rows from a file that doesn't say what they are count for both. */
  const average = (rows, kind) => {
    const rated = rows.filter(r => r.rating != null && r.type !== 'none' && (!kind || !r.type || r.type === kind)).map(r => r.rating);
    return rated.length ? rated.reduce((a, b) => a + b, 0) / rated.length : 0;
  };
  /* What a file's rating out of 10 says, given that average. "Loved" means 8 or more, or 9 or more for someone who rates nearly everything high. */
  const verdict = (rating, avg) => rating == null ? null : rating >= Math.max(8, Math.min(avg, 9)) ? 'loved' : rating <= 4 ? 'disliked' : null;

  /* Match by IMDb id, else by title with the year within one, the exact year first. A film with another id is another film.
     With a `kind`, rows of the other kind are left for that list: they are neither matched nor in `rest`. */
  function match(rows, films, kind) {
    const byId = new Map(), byTitle = new Map();
    for (const f of films) { if (f.id) byId.set(f.id, f); const k = key(f.t); (byTitle.get(k) || byTitle.set(k, []).get(k)).push(f); }
    const hits = [], rest = [], other = { movie: 'tv', tv: 'movie' }[kind];
    for (const r of rows) {
      if (other && r.type === other) continue;
      let f = null;
      if (!kind || r.type !== 'none') {
        f = r.id && byId.get(r.id);
        if (!f) {
          const near = (byTitle.get(key(r.title)) || []).filter(x => !(r.id && x.id) && (r.year == null || Math.abs(x.y - r.year) <= 1));
          f = near.find(x => x.y === r.year) || near[0];
        }
      }
      if (f) hits.push({ film: f, rating: r.rating, row: r }); else rest.push(r);
    }
    const avg = average(rows, kind), said = what => hits.filter(h => verdict(h.rating, avg) === what).map(h => h.film);
    return { total: rows.length, average: avg, matched: hits.length, rest, hits, seen: hits.map(h => h.film), loved: said('loved'), disliked: said('disliked') };
  }

  const api = { parseCSV, readCSV, readFile, unzip, match, key, average, verdict };
  root.Importers = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof window === 'undefined' ? globalThis : window);
