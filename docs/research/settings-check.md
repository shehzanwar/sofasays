# Do the recommended settings hold together?

**Newer:** giving 1.0 only to Your Vibe and Switch It Up was tried afterwards ([settings-check-extra.txt](settings-check-extra.txt)) and did better. The current proposal is in [ranking-proposal.md](ranking-proposal.md).

31 December 2026. Films only. Nothing in `web/` was changed. Numbers are printed in [settings-check-results.txt](settings-check-results.txt) by `pipeline/experiments/settings_check.js`, or are the difference of two numbers there. Ranges are bootstrap 95% over people. This follows [history-ranking.md](history-ranking.md).

## Findings

1. **The three changes add up cleanly.** On the new people, interactions between history weight, step aside and the sequel rule were all within 0.2 points of zero on hits. All three together, against the app: hits +0.7 [-0.1, +1.4] from 18.0%, repeats with fresh answers 45.8% to 35.9%, one next film in two or more genres 43.0% to 1.9%.
2. **History weight 1.0 passed, by less than before.** Own effect on hits +0.9 [+0.2, +1.6] (the earlier "fresh" people gave +3.6). Disliked +0.2 [-0.3, +0.7]. Repeats with fresh answers +4.2 points. One person meets 3.1 fewer films over all genres and groups.
3. **Both history and step aside lower Hear Me Out hits.** History -0.9 [-1.4, -0.4], step aside -0.4 [-0.7, -0.2]. All three changes: 4.9% to 3.6%. Your Vibe and Switch It Up each gain 1.0. This is the main cost.
4. **Step aside passed.** Repeats with fresh answers -13.4 points, with the same answers -15.5. Films one person meets in 14 days +5.2. Hits -0.3 [-0.6, -0.0].
5. **Restricting the sequel bonus to one genre passed, but "first-listed" does not mean "main".** All 1,951 long-list films that can be suggested have their genres in one fixed order (Horror, Thriller, Drama, Comedy, Sci-fi, ...). So Toy Story 3 and Inside Out 2 would get the bonus only under Drama, and Terminator 2 only under Thriller. Only the hand-tagged sample has an order someone chose.
6. **Per-role margins passed with history 0.35 and failed with history 1.0.** Margins 0.02 (Your Vibe), 0.02 (Switch It Up) and 0.01 (Hear Me Out), against 0.01 everywhere: with 0.35, repeats -5.0 points and hits +0.1 [-0.1, +0.3]. With 1.0, repeats -5.8 but hits -0.3 [-0.6, -0.0], past the limit of 0.2. So keep 0.01 everywhere if history goes to 1.0.
7. **1.0 does not drown films marked in the app.** With 5 films marked and the rest imported, leaving the 5 out changed some pick in 58.8% of rounds at 0.35 and 54.5% at 1.0. For Your Vibe, 12.9% and 9.8%. Hits held: 24.0% and 24.7%. The marks matter somewhat less, not much less.
8. **TV is untouched.** `web/tv-engine.js` gave identical picks, reasons and facts with and without the change: 1,488 calls, 4,463 picks, 0 differences.

## History value (tuning people)

| history | hits | disliked | popularity-proof score | own films | passes |
|---|---|---|---|---|---|
| 0.7 | +0.5 | -0.1 | +0.009 | -1.6 | yes |
| 1.0 | +1.0 | +0.1 | +0.014 | -3.4 | yes |
| 1.4 | +1.6 | +0.2 | +0.018 | -5.4 | no |
| 2.0 | +1.9 | +0.1 | +0.022 | -7.3 | no |

Against 0.35. 1.4 and 2.0 find more later-loved films, but one person would meet more than 4 fewer films. That limit, not relevance, is what stops at 1.0.

The gain does not clearly depend on how many loved films a file holds. At 1.0: +1.1 for few (under 79), +0.7 for medium, +1.2 for many (189 or more). Nobody here is a person with a very short history: the people needed 5 or more likes.

## Rotation by role (tuning people)

Repeats with the same answers, in that role:

| margin | Your Vibe | Switch It Up | Hear Me Out |
|---|---|---|---|
| 0 | 100% | 100% | 100% |
| 0.005 | 97.6% | 96.6% | 73.4% |
| 0.01 | 95.5% | 91.4% | 72.3% |
| 0.02 | 90.3% | 77.9% | 68.5% (fails) |
| 0.04 | 80.2% (fails) | 55.4% (fails) | 64.0% (fails) |

**Margins do not mean the same thing by role.** Hear Me Out is ordered by quality alone, with match only breaking ties. Its margin is in quality: 0.01 is one point of the whole-percent score. There are only 81 different quality values, so near the top many films tie or sit one point apart. For Thriller, 39 films are within 0.01 below the top-tenth mark. That is why a tiny margin already moves Hear Me Out a lot. For Your Vibe and Switch It Up the score mixes match, quality and fame.

Step aside never moves a next film that still has its bonus: +0.6 is far beyond any margin.

## The other sequel rules

- **Bonus dropped for a week once a next film has been shown.** It cut next films in Your Vibe from 15.6% to 3.0%. Over 14 days, people with one next film in two genres went from 30.7% to 15.5%, just short of halving (15.35%). Not confirmed. It does nothing within one sitting.
- **Bonus in the series' most telling genre** (`build_films.py`'s order: Animation, Horror, Sci-fi, Fantasy, Action, Romance, Comedy, Crime, Thriller, Drama). Tried after the new people were looked at, on tuning people only, so it is exploratory. It matched first-listed: hits -0.0 [-0.3, +0.2], two-genre share 49.5% to 1.8%, next films 9.3% (first-listed 11.3%).

## Proposed settings, not applied

All in `web/engine.js` unless said. TV stays as it is.

### 1. History weight 1.0

```js
// line 168
function taste({ group, loved = [], disliked = [], history = [] }, dims, pull = 0.35) {
// line 172
    if (history.length) add(q, norm(mean(history.map(f => f.u))), pull);
// line 274
    const dims = films[0].u.length, ps = people.map(p => taste(p, dims, 1));
```

### 2. Step aside, margin 0.01

```js
// line 273: add to the arguments of picks
..., niche, without, recent = new Set() }) {

// line 278
const best = (pool, score, role, tells) => {
  let b = null, s = -Infinity, other = null, o = -Infinity;
  for (const f of pool) if (!taken.has(f.i)) {
    const x = score(f);
    if (tells && (x <= Math.min(s, o) || !tells(f))) continue;
    if (x > s) { s = x; b = f; }
    if (x > o && !recent.has(f.i)) { o = x; other = f; }
  }
  if (b && recent.has(b.i) && other && o >= s - 0.01) b = other;
  if (b && (!only || only === role)) { taken.add(b.i); if (b.s) for (const f of seriesOf(b, films)) taken.add(f.i); }
  return b;
};
```

This code was run against the tested version: 1,512 calls, 0 differences. `web/next/flow.js` must also remember what was shown. That part is the sketch in [history-ranking.md](history-ranking.md) and **has not been run**.

### 3. Sequel bonus in one genre

The checked version, on line 286:

```js
(!shelf && followsLoved(f) && (!genre || f.g[0] === genre) ? WEIGHT.next : 0)
```

The version I would ship, because the genre it picks makes sense (tuning people only):

```js
// beside WEIGHT
const TELLING = ['Animation', 'Horror', 'Sci-fi', 'Fantasy', 'Action', 'Romance', 'Comedy', 'Crime', 'Thriller', 'Drama'];
// line 286
(!shelf && followsLoved(f) && (!genre || genre === TELLING.find(g => f.g.includes(g))) ? WEIGHT.next : 0)
```

## How it was tested

- **New people:** 1,607, of whom 1,338 had rounds (6,501). None was a test person at any date an earlier experiment used (January 2016, July 2017, January 2019, 2020, 2021, 2022 and 2023). Their ratings will have been among the training rows of earlier experiments, which the app does not use. Taken at six dates from January 2017 to July 2021.
- Settings, limits and rules were written at the top of the script before the first run. The new people's picks were run once. The tables were printed again later from the saved results, to add sections 6 and 7.
- All eight combinations used the same rounds and the same 14 days.
- The tuning run and the new-people run each took a little under 20 minutes, over the 15 asked for.

## Limits and doubts

- **The new people are unlike the others.** To have been skipped at every later date they must have stopped liking films soon after their date. Their later window is short and the app's hit rate for them is lower (18.0%, against 22.9% and 27.7%). This may be why the history gain shrank.
- **The history gain has been +1.0, +3.6 and +0.9** on three groups. It is positive each time. Its size is not settled.
- **Why history lowers Hear Me Out hits is not tested.** Giving 1.0 only to Your Vibe and Switch It Up might keep the gain without that cost. That is an idea, not a result.
- MovieLens people rate what they chose to watch. An unrated pick counts as a miss. A famous film can still be a discovery for one person, so fame is not scored as good or bad.
- No group visits, no TV relevance, no real use over days. The 14 days assume nothing is marked.

## Rerun

```
python pipeline/experiments/settings_check.py      # the new people
node pipeline/experiments/settings_check.js tune
node pipeline/experiments/settings_check.js new
node pipeline/experiments/settings_check.js tv
node pipeline/experiments/settings_check.js genre
```

It reuses `history_rank.js` and `history_rank.py` (run those first for the tuning people). The only edit to `history_rank.js` is an `exports` line.
