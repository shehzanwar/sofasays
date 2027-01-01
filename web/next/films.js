/* A person's films as address-safe text, for a link. No page code here, so Node can test it.
   Bytes: version, then for films and for shows five lists (a count, then 4 bytes a title), then the count of
   unrecognised films, then a 32-bit check over all of it. The whole thing is base64url.
   Whatever comes back in is treated as hostile: it is read or refused, and nothing throws. */
(function (root) {
  const I = root.Importers || require('../importers.js');
  const VERSION = 1, LONGEST = 100000;
  const KINDS = ['movie', 'tv'], LISTS = ['seen', 'loved', 'disliked', 'fileLoved', 'fileDisliked'];

  /* FNV-1a, 32 bits. */
  function hash(bytes) {
    let h = 0x811c9dc5;
    for (const b of bytes) h = Math.imul(h ^ b, 0x01000193) >>> 0;
    return h;
  }
  const four = n => [n >>> 24, n >>> 16 & 255, n >>> 8 & 255, n & 255];
  const code = (kind, item) => hash(new TextEncoder().encode(`${kind}|${I.key(String(item.t)) || item.t}|${item.y}`));

  function write(lists) {
    const bytes = [VERSION];
    /* A count: 7 bits a byte, smallest first. */
    const count = n => { for (; n > 127; n = Math.floor(n / 128)) bytes.push(n % 128 + 128); bytes.push(n); };
    for (const kind of KINDS) {
      /* "seen" holds only what is in no other list: reading puts the rest back. */
      const listed = new Set(LISTS.slice(1).flatMap(what => lists[kind][what]));
      for (const what of LISTS) {
        const codes = [...new Set(lists[kind][what])].filter(c => what !== 'seen' || !listed.has(c));
        count(codes.length);
        for (const c of codes) bytes.push(...four(c));
      }
    }
    count(Math.min(lists.unknown || 0, 0xfffffff));
    bytes.push(...four(hash(bytes)));
    return btoa(bytes.map(b => String.fromCharCode(b)).join('')).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function read(text) {
    if (typeof text !== 'string' || text.length > LONGEST || !/^[A-Za-z0-9_-]+$/.test(text) || text.length % 4 === 1) return null;
    const bytes = Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
    const end = bytes.length - 4;
    if (end < 1 || bytes[0] !== VERSION) return null;
    const number = at => ((bytes[at] << 24) | (bytes[at + 1] << 16) | (bytes[at + 2] << 8) | bytes[at + 3]) >>> 0;
    if (number(end) !== hash(bytes.subarray(0, end))) return null;
    let at = 1;
    const count = () => {
      let n = 0;
      for (let shift = 0; shift < 28 && at < end; shift += 7) {
        const b = bytes[at++];
        n += (b & 127) * 2 ** shift;
        if (b < 128) return n;
      }
      return null;
    };
    const out = {};
    for (const kind of KINDS) {
      out[kind] = {};
      for (const what of LISTS) {
        const n = count();
        if (n === null || n * 4 > end - at) return null;
        out[kind][what] = Array.from({ length: n }, (_, i) => number(at + i * 4));
        at += n * 4;
      }
      out[kind].seen = [...new Set(LISTS.flatMap(what => out[kind][what]))];
    }
    out.unknown = count();
    return out.unknown === null || at !== end ? null : out;
  }

  /* The films part of a whole link, of "films=...", or of the text alone, even inside a longer message.
     Messages break long links, so if the first unbroken stretch can't be read, the spaces go. */
  function find(text) {
    if (typeof text !== 'string' || text.length > 2 * LONGEST) return null;
    const from = text.lastIndexOf('films='), first = from < 0 ? '' : /^[A-Za-z0-9_-]*/.exec(text.slice(from + 6))[0];
    if (read(first)) return first;
    const bare = text.replace(/[\s\u200B-\u200D\u2060\uFEFF]+/g, ''), at = bare.indexOf('films=');
    const part = at < 0 ? bare : bare.slice(at + 6).split('&')[0];
    return /^[A-Za-z0-9_-]+$/.test(part) ? part : null;
  }

  const api = { write, read, code, find };
  root.Films = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof window === 'undefined' ? globalThis : window);
