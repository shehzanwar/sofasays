# Ranking settings

31 December 2026. **Built the same day.** Further ranking changes are paused. Language weighting and the other ranking experiments stay exploratory. Films only, except setting 1. "Today" below means the app before the change.

**Read the exact gains as exploratory.** Hear Me Out's lighter history and the most-telling-genre rule were both chosen after the new people had been looked at. So no group of people is left that gives a clean measure of the final combination. All numbers are from MovieLens people, in brackets with 95% ranges. "Hits" are rounds where a pick was a film the person later loved.

## The five settings

| | Before | Built | Why |
|---|---|---|---|
| 1. Averages in a file | One over everything | Films and shows each use their own. Episodes and games count for neither | It corrects a mistake. It hardly moves picks |
| 2. Imported ratings in the taste | 0.35 | 1.0 for Your Vibe and Switch It Up. Hear Me Out keeps 0.35 | More relevant picks |
| 3. Films shown in the last seven days | No effect | Step aside if another is within 0.01 | Far fewer repeats |
| 4. Pull of the next film in a series | 0.6 in all its genres | 0.6 in one genre, the most telling one | One sequel stops filling Your Vibe |
| 5. Ratings of 8, 9 and 10 | Count the same | No change | Four weightings did nothing useful |

Also no change: rotation margins stay the same for all three roles, and language stays out of the ranking for now.

## Settings 2, 3 and 4 together

| Against today | Tuning people (2,756) | New people (1,338) |
|---|---|---|
| Hits | +1.1 [+0.7, +1.5] from 22.9% | +1.2 [+0.5, +1.8] from 18.0% |
| Your Vibe hits | +0.5 [+0.1, +0.8] | +1.0 [+0.5, +1.6] |
| Switch It Up hits | +1.2 [+1.0, +1.5] | +1.0 [+0.7, +1.4] |
| Hear Me Out hits | -0.2 [-0.4, +0.0] | -0.7 [-1.2, -0.4] |
| Disliked | +0.1 [-0.3, +0.5] | +0.2 [-0.3, +0.8] |
| Repeats over 14 days, answers changing | 48.3% to 39.7% | 45.8% to 36.1% |
| Visits with no film shown before | 23.9% to 29.0% | 27.7% to 33.4% |
| Visits with all three shown before | 24.3% to 10.9% | 23.5% to 8.6% |
| Different films one person meets in 14 days | +3.4 from 23.1 | +3.8 from 24.2 |
| Different films over every genre and group, asked once | -2.5 from 41.6 | -3.4 from 43.7 |
| One sequel in Your Vibe in two or more genres | 49.5% to 1.8% of people | 43.0% to 1.7% |

The two rows on whole visits count days 2 to 14, over the tuning people in the breadth table (512) and all 1,338 new people ([trios-results.txt](trios-results.txt)). The owner's independent recount gave the same 23.5% to 8.6%. Every later ranking report should include both rows.

**What each does alone** (new people, [settings-check.md](settings-check.md)): history 1.0 everywhere gives hits +0.9 [+0.2, +1.6] and raises repeats by 4.2 points. Stepping aside takes 13.4 points off repeats and costs 0.3 hits [-0.6, -0.0]. The sequel rule changes hits by +0.1 [-0.2, +0.4]. They don't get in each other's way.

**Why Hear Me Out is treated apart.** With 1.0 everywhere, its hits fell by 1.3 points on the new people. Keeping 0.35 there gave 0.6 back [+0.2, +0.9], and 0.4 [+0.1, +0.6] on the tuning people. The idea came after the new people had been looked at once, so that is a second look, not a clean check. The rest of the drop comes mostly from stepping aside: -0.4 [-0.7, -0.2].

## As built

- **Same as tested.** 3,479 sets of film picks match the tested setting exactly, films and reasons. All 1,488 TV calls with unchanged taste are identical (built-check-results.txt).
- **TV averages, checked apart.** In 300 made-up files, the shows counted as loved changed in 101, always by the rule. Picks moved only where those shows had changed.
- **One change beyond the proposal, for groups.** The pull of a sequel now needs everyone to have loved the film before it. With one person enough, a file put the next film in Your Vibe for 17.3% of pairs, and left the other person with a poor match in 4.8%. Now that is 2.0% and 0.8%.
- **One file doesn't take over a group.** With the 1.0 weight, the person without a file matches Your Vibe and Switch It Up slightly better than when nobody has one (+2.8 and +2.3 points). Hear Me Out is unchanged within the noise (-1.0 [-2.8, +0.9]) ([group-influence-results.txt](group-influence-results.txt)). A file counts as one average, however long it is.
- **The seven-day memory** holds a film's title, year and when it was suggested. Films suggested in the last 12 hours don't step aside, so tonight's picks stay put. Groups, shows and picking for a friend neither use it nor add to it. It isn't in the saved link, and "Clear everything" wipes it.
- **Files imported earlier** are read again from the ratings the app kept. Titles with no rating kept stay as they were. A rating made by hand always wins, "fine" included.
- **Speed.** About 1 ms for a set of picks, as before.

Next is playtesting with real people, not more tuning.

## Questions asked

- **Rotation by role.** Larger margins for Your Vibe and Switch It Up worked with today's history weight, but failed with the stronger one (hits -0.3 [-0.6, -0.0]). Keep 0.01 for all three.
- **The main genre of a sequel.** Our long list keeps genres in a fixed order, so the first one is not the main one: Toy Story 3 would count as Drama. The proposal uses the most telling genre (Animation, Horror, Sci-fi, Fantasy, Action, Romance, Comedy, Crime, Thriller, Drama). On the new people it matched the first-genre rule, also on a second look.
- **Language.** It is a preference of its own for some people ([language-preference.md](language-preference.md)). A strong lift overshot, and a mild one is unchecked. Pushing films down hurt. No setting yet.
- **Personal wording.** Past ratings can't answer it (personal-writing.md). It needs people.
- **Shows.** TV ranking keeps its own rules. An earlier version of this change was run through the TV engine 1,488 times with no difference. It was run again on the built code, with the same result. Setting 1 does change which shows count as loved.

## Written descriptions needed

How often all three films on screen would have a written line ([coverage-results.txt](coverage-results.txt)). "Swaps" counts every screen through six swaps. "A week" is seven daily visits.

| Films written | New, swaps | 15 rated, swaps | Imported, first | Imported, swaps | Imported, a week |
|---|---|---|---|---|---|
| 225 today | 89.3% | 84.2% | 85.6% | 75.3% | 81.1% |
| 225 proposed | 88.8% | 85.0% | 85.6% | 75.2% | 83.2% |
| 300 today | 95.4% | 95.2% | 95.6% | 85.4% | 93.9% |
| 300 proposed | 95.4% | 94.6% | 94.8% | 86.2% | 93.9% |
| 350 proposed | 96.9% | 98.5% | 98.0% | 91.1% | 96.1% |
| 400 proposed | 97.9% | 99.2% | 99.2% | 94.8% | 97.5% |

**The proposed ranking doesn't change how many we need.** 300 covers about 95% of screens for everyone except people with an imported history who swap a lot (86%). Films without a line still get a true computed reason.

## Limits

- Repeats count films the app suggested, not films someone looked at: generated-and-viewed.md.
- The gain is about one round in a hundred. It is real in these tests, and small.
- The history gain was +1.0, +3.6 and +0.9 on three groups of people. Its size isn't settled.
- A pick someone never rated counts as a miss, so discovery is undercounted. A famous film can still be new to someone.
- Groups were tested only for balance between two people, not for enjoyment. Nothing was tested on people using the app.
- One person's own file and blind tests were kept apart. They did not choose any setting.
