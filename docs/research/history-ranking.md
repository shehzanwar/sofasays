# How should someone's ratings shape the ranking?

31 December 2026. Films only. Nothing in `web/` was changed. Every number here is printed in [history-ranking-results.txt](history-ranking-results.txt) by `pipeline/experiments/history_rank.js`, or is the difference of two numbers there. Ranges in brackets are bootstrap 95% over people.

## Findings

1. **A stronger pull from imported ratings is the clearest gain.** History weight 1.0 instead of 0.35 gave, on the fresh people, hits +3.6 points [+3.1, +4.1] from 27.7%, and disliked picks -0.5 [-0.9, -0.2]. The popularity-proof score rose by 0.008 (Your Vibe), 0.018 (Switch It Up) and 0.003 (Hear Me Out). Two people got the same pick less often: by 6, 16 and 7 points.
2. **It costs one person some variety.** Each person met 2.9 fewer different films over all genres and groups (42.9 for the app), and repeats over 14 days with fresh answers rose from 46.9% to 50.9%. Across everyone, films rose from 328 to 346.
3. **Letting a film shown in the last 7 days step aside helps repeats at no clear cost.** Margin 0.01: same answers every day went from 100% repeats to 87.9%, fresh answers from 46.9% to 34.9%, films in 14 days from 23.7 to 28.4. Hits -0.0 [-0.5, +0.4], disliked -0.3 [-0.7, +0.1]. Margin 0.02 lost hits on the tuning people (-0.8), and so did random rotation within 0.02 (-1.6). Random rotation within 0.01 passed, but repeated more (88.6% and 42.9% on the tuning people, against 88.3% and 36.9%).
4. **Weighting 8, 9 and 10 differently did nothing useful.** All four versions: hits within -0.1 of the app, and the popularity-proof score very slightly lower (by 0.0005 at most).
5. **What counts as loved barely matters for film picks.** Imitating shows in a file (average up 0.15 to 0.5) moved hits by +0.1 at most on the fresh people. It does change the file's reading: the share of people none of whose 8s count as loved goes from 31.6% to 51.5% at +0.5. A fixed bar of 8 was chosen by the declared rule on a gain of 0.0001 in the score, and then lost 0.2 hits [-0.4, -0.0] on the fresh people. Do not make that change for the sake of the picks.
6. **Cutting the sequel bonus does not widen the films shown.** On the tuning people, Your Vibe films over everyone fell from 232 to 218 at bonus 0, and the effective number from 59 to 47, because different people have different next films. Two people's Your Vibe picks became more alike (+6.8 points). One person met 1.4 more Your Vibe films. Share of Your Vibe picks that are a next film: 18.9% (0.6), 15.8% (0.3), 9.9% (0.2), 4.6% (0.1), 0.4% (0).
7. **One sequel often fills Your Vibe in several genres, and one rule nearly ends that.** With the app, 52.2% of fresh people had one next film as Your Vibe in two or more genres, and 23.0% in three or more. Giving the bonus only in the film's first-listed genre took the tuning figure from 49.5% to 1.8%, with hits +0.0 [-0.2, +0.3]. It was not chosen by the declared rule, so it was never checked on the fresh people.
8. **Doubling the match weight for people with history trades relevance for variety.** Tuning people: 408 films against 378, and 4.0 more per person, but hits -0.6 [-1.0, -0.2]. It missed the limit of -0.5.

## Recommended for a real trial

Two settings. The combination of the two was **not measured**: the declared combinations held only the loved rule, weights and sequel bonus.

### 1. History weight 1.0, films only

`web/tv-engine.js` calls `E.taste` too, so pass the weight in and leave TV alone. In `web/engine.js`:

```js
// line 168
function taste({ group, loved = [], disliked = [], history = [] }, dims, pull = 0.35) {
// line 172
    if (history.length) add(q, norm(mean(history.map(f => f.u))), pull);
// line 274, in picks()
    const dims = films[0].u.length, ps = people.map(p => taste(p, dims, 1));
```

Before a trial, know two things. 1.0 was the largest value tried, so the best value may be higher or lower. It also puts imported ratings above films loved in the app (0.8) and level with the group tapped (1). The people here had no in-app marks, so that balance is untested.

### 2. A film shown in the last 7 days steps aside, margin 0.01

In `web/engine.js`, add `recent = new Set()` to the arguments of `picks`, and replace `best` (line 278):

```js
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

`web/next/flow.js` then has to remember what was shown. This part is a sketch and has not been run:

```js
const SHOWN = 'whatcha-shown', WEEK = 7 * 24 * 60 * 60 * 1000;
const shown = parse(read(local, SHOWN)) || {};            // { filmId: [times] }

// in run(), films only, added to o as `recent`
new Set(list().filter(f => (shown[id(f)] || []).some(t => now() - t >= NIGHT && now() - t < WEEK)).map(f => f.i))

// whenever a film is put on screen (makePicks and a swap)
shown[key] = [...(shown[key] || []).filter(t => now() - t < WEEK), now()];
write(local, SHOWN, shown);
```

Skipping the last 12 hours keeps tonight's picks still when they are worked out again. Clearing saved data must clear this too, and old entries need pruning. The margin is in score units, which mean something different by role: for Hear Me Out it is roughly one hundredth of the quality order.

## How it was tested

- **Tuning people:** 2,756 with rounds (15,117 rounds), ratings before January 2022, the half `app_picks` tuned on. Every setting was tried alone.
- **Fresh people:** 2,981 with rounds (16,600 rounds), ratings before January 2020. They are test people at that date and at neither `app_picks` date (January 2022 half 0, January 2023 half 1), so no choice about the three picks was made or checked on them. They were looked at once.
- **Not all are untouched.** Other experiments (which films are liked together, Wikipedia popularity) looked at people at older dates. Only 506 with rounds were never test people anywhere, and on them only the two combinations were reported.
- Ratings keep ten levels (stars x 2). Early ratings build history; ratings 30 days or more later only judge.
- The settings and the rule for choosing were written at the top of the script before the first run.
- The popularity-proof score compares a later-loved film with films about as famous that the person never rated. Fame is neither rewarded nor punished by it.
- Rotation was judged over 14 days on every sixth round. It cannot change how many films a single visit shows.

## What this cannot support

- **That real users will watch or enjoy more.** MovieLens people rated what they chose to watch. A pick they never rated counts as a miss, which undercounts lesser-known films.
- **Anything about TV.** MovieLens has no shows. The raised averages only imitate the effect of shows on the bar.
- **Why the history gain was larger on the fresh people** (+3.6) than on the tuning people (+1.0). The dates and the films open at those dates differ. I have not tested which matters.
- **A blind forecast.** Feel words and quality were computed from text written after some of the dates.
- **Anything about group visits,** or how marks made inside the app should weigh against imported ratings.
- **One person's history.** These are averages over thousands of people.

## Rerun

```
python pipeline/experiments/history_rank.py      # the people, under a minute
node pipeline/experiments/history_rank.js        # about 15 minutes, 4 processes
node pipeline/experiments/history_rank.js report # tables again from saved parts
```

Both need `raw/ml-32m` with its cache. Saved parts are in `raw/films/history-rank/`.
