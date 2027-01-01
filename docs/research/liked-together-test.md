# Does "liked together" beat popularity?

Tested 30 and 31 December 2026, on MovieLens 32M.

## The answer

**Only for people who bring a history. Not after a tap alone.**

A "hit" means one of the three picks was a film the person later rated 4 stars or more. The thing to beat was the best simple list: films most liked in the last year, with a trace of average rating. It hit 32.0% of the time.

| Rule | Tap alone | Tap plus 3 likes | Tap plus up to 20 likes |
|---|---|---|---|
| 1. More hits, and the whole 95% range above zero | **Fail.** -0.4 points [-0.7, -0.1] | **Fail.** +0.3 points [-0.2, +0.9] | **Pass.** +3.2 points [+2.3, +4.0] |
| 2. It holds after a tap alone | **Fail** | | |
| 3. Picks are not disliked more often | No real gap: 7.8% against 7.7% | Pass: 7.5% against 7.7% | Pass: 7.2% against 7.7% |
| 4. A list of 100 or fewer per film keeps 90% of the gain | No gain to keep | No gain to keep | **Pass with 100** (keeps 97%). Fail with 50 (87%). Close to the line, see below |

By the rule written beforehand, this means: **neighbours are for people who import their ratings.** For someone who only taps, suggest popular recent films.

Read these with the pass:

- **The gain is small.** It is about 3 more hits in every 100 rounds.
- **The final group was scored twice.** In the first run, most blends sat at the edge of the range I let them tune in. I widened the range, tuned again on the tuning group, and ran the final group again. With 20 likes, the gain went from +2.6 to +3.2. Rule 4 with 100 links went from fail (88%) to pass (97%). The first run is kept at the bottom of the [results file](liked-together-results.txt).
- **Rule 4 is not steady.** A list of 100 kept 97% at the 2019 cut, 105% at 2016 and 89% at 2021.

**So one more check was run once, with everything frozen, on a period nobody had looked at (July 2017).** It agreed: nothing after a tap (0.0 points [-0.3, +0.2]), and +3.2 points [+2.4, +3.9] with up to 20 likes. A list of 100 kept 95% of the gain. A second version of the test, written separately, also found nothing after a tap and a gain (+1.9) with 20 likes.

**Other cut dates, same settings.** Gain in points:

| Cut | Tap alone | Plus 3 likes | Plus up to 20 likes |
|---|---|---|---|
| 2016 | +0.1 [-0.1, +0.4] | +1.1 [+0.6, +1.6] | +3.9 [+3.1, +4.7] |
| July 2017 (frozen check) | 0.0 [-0.3, +0.2] | +0.7 [+0.1, +1.2] | +3.2 [+2.4, +3.9] |
| 2019 | -0.4 [-0.7, -0.1] | +0.3 [-0.2, +0.9] | +3.2 [+2.3, +4.0] |
| 2021 | +0.1 [-0.1, +0.3] | +0.4 [-0.2, +0.9] | +1.9 [+1.0, +2.7] |

**What else it showed.**

- **With little to go on, the best blend was almost all popularity.** After a tap alone, the tuned blend was 99.5% simple list. Neighbours on their own did much worse.
- **The tap does carry information.** Keeping the simple list inside the tapped group hit 30.0% with the true tap and 22.1% with a random one. But it still lost to the simple list over the whole genre (32.0%).
- **In the tuned neighbour blends, the tap changed nothing measurable.**
- **Recent popularity matters a lot.** On the tuning group, popularity over the last year hit 31.7%. Over all time it hit 24.2%.
- **The app's three roles** (Safe bet, Bridge, Dare) with 20 likes hit 35.9%, against 32.0% for three from the simple list. The simple list put into the same three roles hit 30.7%. The Dare slot hit far less often than the other two (7.2% against 22.3% and 23.4%).
- **Few or many likes.** With 20 likes known, people with 5 to 19 earlier likes gained +3.6 points [+0.6, +6.8]. People with 100 or more gained +2.7 [+1.7, +3.6].
- **File size.** For 14,373 films: 100 links each is 4.37 MB, 50 is 2.21 MB, 20 is 0.92 MB. This uses 2 bytes per id, 1 per weight, and one scale per film.

## The table

The 2019 cut, final group: 3,454 people and 8,624 rounds. Each cell is hit@3, then the gain over the best simple list in points, with its 95% range.

| Method | Tap alone | Tap plus 3 likes | Tap plus up to 20 likes |
|---|---|---|---|
| 1. Most popular in the genre | 31.9%, -0.1 [-0.2, +0.1] | same | same |
| 2. Best rated in the genre | 24.8%, -7.3 [-8.3, -6.2] | same | same |
| 3. Best mix of 1 and 2 (the one to beat) | 32.0% | same | same |
| 4. Mix, tapped group only | 30.0%, -2.1 [-3.0, -1.2] | same | same |
| 5. Neighbours alone | 24.7%, -7.3 [-8.3, -6.3] | 27.4%, -4.6 [-5.6, -3.5] | 33.8%, +1.8 [+0.7, +2.8] |
| 5. Neighbours plus mix | 31.6%, -0.4 [-0.7, -0.1] | 32.0%, -0.0 [-0.4, +0.4] | 33.8%, +1.8 [+1.0, +2.5] |
| 6. EASE alone | 13.9%, -18.1 [-19.3, -16.9] | 19.5%, -12.5 [-13.7, -11.2] | 29.8%, -2.2 [-3.4, -0.9] |
| 6. EASE plus mix | 31.9%, -0.1 [-0.3, +0.1] | 32.3%, +0.3 [-0.2, +0.9] | 35.2%, +3.2 [+2.3, +4.0] |
| 7. Similar tags alone | 7.5%, -24.6 [-25.7, -23.3] | 11.4%, -20.6 [-21.7, -19.4] | 20.1%, -11.9 [-13.1, -10.6] |
| 7. Similar tags plus mix | 31.6%, -0.4 [-0.8, -0.0] | 32.0%, -0.0 [-0.6, +0.5] | 34.0%, +2.0 [+1.2, +2.8] |

Similar tags stands in for matching on content. **It is not the app's plot vectors.** Those were not tested.

The rules above use the better of 5 and 6, picked on the tuning group: neighbours after a tap alone, EASE otherwise.

## How it was tested

- **A like** is 4 stars or more. A dislike is 2.5 or less.
- **Time.** Models learned only from ratings before 1 January 2019.
- **People.** 7,309 had at least 5 likes before that date and at least 1 like 30 days or more after it. All their ratings were removed from training. A fixed hash split them into a tuning half and a final half.
- **Films.** 14,373 films with at least 20 training ratings. Films the person had already rated, and the nine posters on screen, were taken away.
- **What counted.** Films they rated 30 days or more after the cut.
- **Genres.** Up to 3 per person, drawn from what they liked before the cut. A round counted only if there was a later favourite to find. 5,055 of 21,927 rounds (both halves) had none and were left out. Rounds were averaged within a person, then across people.
- **The tap.** The 300 most popular films of the genre were split into three groups. The person tapped the group closest to their earlier likes.
- **Settings** were chosen on the tuning half only, then used unchanged at all three cuts. See the note above about the second run.
- **Ranges** come from resampling people, paired, 2,000 times.

Checks that passed: no test person in training, no rating after the cut in training, a random list hit 1.2% where chance says 1.3%, and a list that knew the answers hit 100%. Leaving test people in training on purpose raised hits (33.8% to 38.1% for neighbours alone with 20 likes), so the check can see leakage.

Code: `pipeline/experiments/liked_together.py`. Its test: `tests/test_liked_together.py`.

## Limits

- **MovieLens users are film enthusiasts.** Your users may not be.
- **The site itself recommended films to them.** What they rated later was shaped by what it showed them.
- **A good pick they never rated counts as a miss.** Only about a quarter of picks were ever rated afterwards (26.3% for EASE plus mix with 20 likes).
- **Ratings aren't viewing.** A rating does not show they would have pressed play that night.
- **The simple list here is fresh.** It counted likes in the year before the cut. The app would need recent counts too. These ratings stop in October 2023.
- **More than 20 likes was not tried.** An import can hold hundreds.
- **No TV.**
- **The app's plot vectors weren't tested.** Neither was the app's own scoring formula.
- **One person at a time.** Nothing about groups.

## Data

MovieLens 32M from GroupLens, for research and non-commercial use. A neighbour list made from it must be shared under the same conditions.

> F. Maxwell Harper and Joseph A. Konstan. 2015. The MovieLens Datasets: History and Context. ACM Transactions on Interactive Intelligent Systems (TiiS) 5, 4: 19:1-19:19. <https://doi.org/10.1145/2827872>
