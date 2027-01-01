/* How alike are the three groups on "Which feels closest?", and what do reasons name? node pipeline/experiments/group_labels.js
   Every genre and niche, films and shows, the first screen and two presses of "Different ones". Nobody's ratings are used.
   Writes docs/research/group-labels-results.txt. It measures and changes nothing.
   Every screen should show three groups of three, with no film or word twice. */
'use strict';
const fs = require('node:fs'), path = require('node:path'), ROOT = path.resolve(__dirname, '../..'), WEB = path.join(ROOT, 'web');
for (const f of ['sample-catalog', 'sample-tv', 'more-films', 'words']) require(path.join(WEB, f + '.js'));
const E = require(path.join(WEB, 'engine.js')), C = require(path.join(WEB, 'load-catalog.js')), F = require(path.join(WEB, 'next/flow.js'));
const cats = { movie: E.prepare(C.unpackMore(globalThis.MORE_FILMS, globalThis.SAMPLE_CATALOG).films), tv: E.prepare(globalThis.SAMPLE_TV) };
const store = () => { const d = {}; return { getItem: k => d[k] ?? null, setItem: (k, v) => { d[k] = String(v); }, removeItem: k => { delete d[k]; } }; };
const f = F.create({ cats, local: store(), session: store(), day: 3 }), out = ['Printed by pipeline/experiments/group_labels.js.'], say = x => { out.push(x); console.log(x); };
const pc = (a, b) => `${(100 * a / Math.max(1, b)).toFixed(0)}% (${a} of ${b})`;
for (const kind of ['movie', 'tv']) {
  f.setKind(kind);
  const t = { screens: 0, share: 0, inside: 0, all: 0, again: 0, agains: 0, empty: 0, twice: 0, slow: 0, labels: 0, two: 0, niche: 0, niches: 0, few: 0, rounds: 0, named: 0, guessed: 0, other: 0, picks: 0, otherPick: 0, otherRound: 0 }, worst = [], every = [], names = {};
  for (const genre of f.genres()) {
    f.setGenre(genre);
    const ns = f.niches(); let bad = 0, n = 0;
    for (const niche of [null, ...ns]) {
      let before = null;
      for (let press = 0; press < 3; press++) {
        f.setGenre(genre); f.setNiche(niche); if (kind === 'tv') f.setTime('any');
        for (let i = 0; i < press; i++) f.more();
        const t0 = performance.now(), gs = f.kinds(); t.slow = Math.max(t.slow, performance.now() - t0); const labels = gs.map(g => g.traits); if (labels.length < 2) continue;
        const words = labels.flat(), share = new Set(words).size < words.length, inside = labels.some((a, i) => labels.some((b, j) => i !== j && a.length && a.every(w => b.includes(w))));
        t.screens++; n++; for (const l of labels) { t.labels++; t.empty += !l.length; t.two += l.length > 1; } t.share += share; bad += share; t.inside += inside; t.all += words.some(w => labels.every(l => l.includes(w))); t.few += gs.length !== 3 || gs.some(g => g.films.length < 3); const ids = gs.flatMap(g => g.films.map(x => x.s || x.i)); t.twice += new Set(ids).size < ids.length;
        if (niche === null && ns.length) { t.niches++; t.niche += labels.some(l => l.some(w => ns.includes(w))); }
        if (before) { t.agains++; t.again += labels.some(l => before.has([...l].sort().join())); }
        before = new Set(labels.map(l => [...l].sort().join()));
        if (share && press === 0) worst.push(`${genre}${niche ? ', ' + niche : ''}: ${labels.map(l => l.join(' and ')).join(' | ')}`);
        if (press === 0 && (niche === null || genre === 'Animation')) every.push(`${genre}${niche ? ', ' + niche : ''}: ${labels.map(l => l.join(' and ') || '(none)').join(' | ')}`);
        if (press === 0) for (let g = 0; g <= gs.length; g++) {
          f.setNiche(niche); if (kind === 'tv') f.setTime('any'); f.setLike(0, g === gs.length ? null : g);
          const near = new Set(gs.flatMap((x, j) => j === g ? [] : x.films.map(y => y.i)));
          if (g < gs.length) { t.otherRound++; let hit = false; for (const p of f.S.picks) if (p.i !== null) { t.picks++; if (near.has(p.i)) { t.otherPick++; hit = true; } } t.other += hit; }
          for (const p of f.S.picks) if (p.say && p.i !== null) { t.rounds++; if (p.say.names.length) { t.named++; } }
        }
      }
    }
    names[genre] = [bad, n];
  }
  say(`\n${kind === 'movie' ? 'FILMS' : 'SHOWS'}: ${t.screens} screens of groups`);
  say(`  the same word in two or more labels        ${pc(t.share, t.screens)}`);
  say(`  one whole label inside another             ${pc(t.inside, t.screens)}`);
  say(`  one word in every label                    ${pc(t.all, t.screens)}`);
  say(`  a label uses a word from the niche screen just before ("Any" chosen)  ${pc(t.niche, t.niches)}`);
  say(`  "Different ones" brings back a label       ${pc(t.again, t.agains)}`);
  say(`  labels with two words ${pc(t.two, t.labels)}, and none at all ${pc(t.empty, t.labels)}`);
  say(`  not three groups of three posters          ${pc(t.few, t.screens)}`);
  say(`  a film or series in two groups              ${pc(t.twice, t.screens)}`);
  say(`  slowest screen of groups ${t.slow.toFixed(0)} ms`);
  say(`  reasons that name a film nobody said they had seen   ${pc(t.named, t.rounds)}`);
  say(`  rounds where a pick is a poster from a group they did NOT tap   ${pc(t.other, t.otherRound)}`);
  say('  same word twice, by genre: ' + Object.entries(names).map(([g, [b, n]]) => `${g} ${b}/${n}`).join(', '));
  say('  some first screens:'); for (const w of every) say('    ' + w);
}
fs.writeFileSync(path.join(ROOT, 'docs/research/group-labels-results.txt'), out.join('\n') + '\n');
