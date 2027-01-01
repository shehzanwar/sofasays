# Why the picks meet so few films

Research only, 31 December 2026. The engine is not changed. Films only, not shows.

All numbers come from [catalog-concentration-results.txt](catalog-concentration-results.txt), printed by `pipeline/experiments/concentration.js`. "§4" means section 4 of that file.

**Read this first.** The people are those of the final test in [app-picks.md](app-picks.md). They had been looked at once already. So everything here about liking is exploratory. MovieLens people are not our visitors.

## Findings

1. **The app is very concentrated.** New visitors meet 136 of the 2,082 films in 3,000 picks. Imported histories meet 282. The 20 most picked films take 47% and 39% of all picks. (§1)
2. **More visitors will not fix it.** Twelve times as many new-visitor rounds give 143 films, not 136. Every screen a new visitor can answer their way to gives 143 films in the first picks, and 274 with six swaps on each. Imported histories reach 410 films in 24,000 picks. (§1)
3. **It is almost all famous films.** No new-visitor pick is under 0.5 fame. With a history, 0.5% are. Of the films the app may suggest, 37% are under 0.5 fame. (§1)
4. **The picks cannot change on their own.** With the same genre and group, and nothing marked, 100% of picks on days 2 to 14 are repeats. Swapping does not help: the swapped films return the next day. The engine takes the single top score (`engine.js:278`). A swap hides a film for 12 hours only (`flow.js:7`). The day changes posters and which group "Surprise me" uses, nothing else in the choice. (§6)
5. **Fame and quality outweigh taste.** In one genre, one step (standard deviation) of fame moves the Your Vibe score by 0.104. Quality moves it 0.056. Match moves it 0.035 (`engine.js:252`). (§3)
6. **Fame and quality are also where the hits are.** Dropping both and using match alone more than doubles the films (136 to 300, and 282 to 518). It costs 6 to 7 points of hits. (§4)
7. **Hear Me Out is a fixed list.** Rules cut a genre from about 388 films to 80, then the best quality wins (`engine.js:304-312`). (§3)
8. **The feel-word rule does not cause it.** Without it, films go from 136 to 137 and from 282 to 280. Hits on hidden ratings rise by 0.7 to 0.8 points without it (range above zero). (§4)
9. **The sequel bonus adds variety, it does not take it away.** With an imported history, 27% of first-round Your Vibe picks are the next film of a loved series. Without the bonus there are 136 different Your Vibe films, not 152. (§9)
10. **Simple lists are worse, random ones far worse.** "Most popular in the genre" meets 65 films for new visitors, and "best quality" 70. Random picks meet 1,376 but lose 14 to 19 points of hits. (§2, §7)
11. **The history does change the picks, within a small set.** 300 histories with the same genre and group get 12 to 23 different Your Vibe films. In Action, 95% get the same Switch It Up film. (§5)

## Terms

- **Films:** different films among the picks.
- **Coverage:** films divided by the 2,082 that can be suggested.
- **Effective:** the number of equally used films that would be as spread, from the entropy of the shares.
- **Gini:** 0 means every film is used equally, 1 means one film takes all. Never-picked films count.
- **Top 20:** share of picks taken by the 20 most picked films.
- **Hit:** a round where a pick was a film the person loved later.
- **Disliked:** of the picks the person rated later, the share they disliked.
- **Repeat:** share of picks on days 2 to 14 already shown to that person.

## Causes, one at a time

Each was changed alone in an in-memory copy of the code. The shares do not add up. Numbers are new / imported. Hits are with history / new, in points against the app. (§4)

| Cause | Where (commit f911101) | Films when changed (app: 136 / 282) | Hits |
|---|---|---|---|
| Single top score, no randomness (random within 0.05) | `engine.js:278` | 245 / 340 | -5.1 / -3.1 |
| Fame weight | `engine.js:252, 286, 296` | 162 / 284 | -2.2 / -1.3 |
| Quality weight | same | 164 / 305 | -1.3 / -0.9 |
| Fame and quality together | same | 300 / 518 | -6.2 / -6.9 |
| Match weight, four times as much | `engine.js:252` | 177 / 320 | -0.8 / -0.5 |
| Dare ordered by match, not quality | `engine.js:311` | 190 / 635 | -3.4 / -1.6 |
| Dare fame floor removed | `engine.js:309-310` | 136 / 282 | 0.0 / +3.0 |
| Dare quality floor of 0.75 removed | `engine.js:306` | 137 / 284 | 0.0 / 0.0 |
| Dare match bands removed | `engine.js:304-312` | 133 / 229 | +1.3 / +0.6 |
| Feel-word preference removed | `engine.js:281` | 137 / 280 | +0.7 / +0.8 |
| Tapped group left out of taste | `engine.js:170` | 81 / 292 | -0.0 / +0.6 |
| Example posters allowed as picks | `flow.js:332` | 127 / 277 | not measured |
| No sequel bonus | `engine.js:252, 286` | 136 / 268 | -1.3 / 0.0 |

- **The tapped group** is what gives new visitors any variety. Without it they meet 81 films.
- **The dare fame floor** does nothing in the one-visit rounds, because the app's current fame values put every top film above it. The hidden-rating test uses fame as it was at the test date, and there removing it gains 3.0 points. Treat that as a lead, not a result: it conflicts with the direction in [app-picks.md](app-picks.md), which found gains from leaning towards famous films.
- **Causes not switched off:** the 2,082 itself. The rule that lets a film be suggested (`pipeline/build_films.py`, `may_suggest`) was not tested.

## The sequel bonus (asked after the first run)

Imported histories only. Hidden-rating numbers are from the held-out half (odd-numbered people). (§9)

| Bonus | Your Vibe that is a next film | Different Your Vibe films | Your Vibe hits | Any-pick hits | Disliked, Your Vibe |
|---|---|---|---|---|---|
| 0.6 (the app) | 27.2% | 152 | 10.5% | 20.7% | 5.0% |
| 0.2 | 19.0% | 143 | -0.5 [-1.1, +0.1] | -0.6 [-1.2, -0.1] | -0.5 [-1.3, +0.3] |
| none | 2.9% | 136 | -0.5 [-1.3, +0.2] | -0.7 [-1.4, +0.0] | -0.4 [-1.5, +0.8] |

- On hidden ratings the share of next films is 25.0%, 10.2% and 1.0% (these are other rounds than the 27.2% column).
- The app's next-film picks were later loved 14.4% of the time. All its Your Vibe picks: 10.5%. The two averages are not taken the same way, so compare them loosely.
- A lower bonus does not widen variety, and may lose a little.

## Baselines

Same contexts: two picks in the genre, one outside, seen films and examples left out. (§2)

| List | Films, new | Films, imported | Top 20, new | Under 0.5 fame, new |
|---|---|---|---|---|
| The app | 136 | 282 | 47.3% | 0.0% |
| Most popular in the genre | 65 | 171 | 80.3% | 0.0% |
| Best quality in the genre | 70 | 175 | 79.2% | 0.0% |
| Sampled by popularity | 1,273 | 1,303 | 10.4% | 15.0% |
| Random eligible | 1,376 | 1,368 | 9.3% | 25.7% |

## Six variants

Settings were listed in the script before the first run. Each was chosen on even-numbered people and rounds, then reported once on the odd-numbered ones. A setting passed if hits fell at most 1.0 point and disliked rose at most 2.0. Hits and disliked are minus the app, in points, with 95% ranges over 1,020 people. (§7)

| Chosen setting | Films, new / imported | Hits, history | Hits, new | Disliked, history | 14-day repeat, same answers |
|---|---|---|---|---|---|
| The app | 131 / 232 | 20.7% | 16.3% | 5.3% | 100% |
| No feel-word preference | 132 / 232 | +0.9 [+0.4, +1.3] | +0.8 [+0.4, +1.2] | -0.3 [-0.8, +0.2] | 100% |
| Rotate within 0.02 (failed the rule) | 185 / 246 | -2.5 [-3.6, -1.5] | -0.6 [-1.7, +0.3] | +0.0 [-0.9, +1.0] | 63.5% |
| Hide the last day's picks | 131 / 232 | -2.0 [-3.1, -0.9] | -1.2 [-2.2, -0.1] | -0.4 [-1.2, +0.5] | 92.3% |
| No fame weight with history | 131 / 248 | -2.7 [-3.9, -1.6] | 0.0 | +0.2 [-0.7, +1.2] | 100% |
| Hear Me Out under 0.7 fame with history | 131 / 227 | -0.7 [-1.4, -0.1] | 0.0 | -0.4 [-1.1, +0.1] | 100% |
| Match weight 0.14 | 167 / 266 | -0.8 [-1.6, +0.1] | -0.9 [-1.8, -0.1] | -0.2 [-0.9, +0.4] | 100% |

- The counts of films here are from 500 rounds each, half of §1.
- Effective films rise from 81 / 126 to 116 / 147 with rotation, and to 100 / 156 with match 0.14.
- **The rule was too kind.** It averaged new visitors with histories. Settings that act only with history looked half as costly as they are. Three chosen settings lose 2 points or more with history on the held-out half.
- Hiding recent days also has a use the table hides. Across 7 visits, the chance that any visit showed a later-loved film rose by about 10 points. (§7)

## What is worth a proper trial

1. **Match weight 0.14.** More films at a cost under 1 point. It does nothing for repeats.
2. **Something against repeats.** Repeating 100% of the time is a fact about the code, not an estimate. Rotation within 0.02 cut it to 64%, but cost 2.5 points with history. Try a smaller margin, or rotation only after a film has been shown.
3. **Dropping the feel-word preference**, as a separate question. It does not help variety. It gains under 1 point. It would also mean some reasons have no shared word to say.

Not worth it on this evidence: a lower fame weight with history, a reserved unknown slot in Hear Me Out, a smaller sequel bonus.

A second study, [history-ranking.md](history-ranking.md), tests smaller rotation margins and how ratings should count.

## What this data cannot support

- **How our visitors behave.** Genres, niches and groups were drawn evenly. Nobody has measured what people tap.
- **That a lesser-known pick is worse.** A film nobody rated counts as a miss. People rate films they have already chosen to watch, so lesser-known films are undercounted.
- **Predicted enjoyment.** There is none. Hits and dislikes are offline stand-ins.
- **A clean test.** These people were used before. Feel words and quality come from text written after the test date.
- **Whether repeats annoy.** No one was asked. The 14-day person never marks anything watched, which makes repeats as bad as they can be. It used 60 people.
- **Discovery for one person.** A famous film can be new to someone. Fame measures how known a film is in general.

## What others have measured

Only sources that were opened and read.

- Aggregate diversity is the number of different items in anyone's top-N list. Re-ranking raises it at some cost to precision. [Adomavicius and Kwon, DiveRS 2011](https://ceur-ws.org/Vol-816/divers2011.pdf).
- Popularity bias has been measured as the average popularity of recommended items, the share of long-tail items per list, and how much of the long tail gets shown. Average popularity alone can hide differences. Their re-ranking widened long-tail coverage on MovieLens for a small loss of ranking accuracy. [Abdollahpouri, Burke and Mobasher, 2019](https://arxiv.org/abs/1901.07555).
- Calibration asks whether a list's genres match the history's proportions. In Table 2, recall at 10 goes from 0.209 to 0.199 at a middle setting and to 0.090 at a strong one. We did not measure calibration. [Steck, 2018](https://salanghei.github.io/download/paper/CalibratedRecommendations.pdf), DOI 10.1145/3240323.3240372.
- In simulations, common recommenders can reduce the diversity of sales overall even while single users find new items. [Fleder and Hosanagar, working paper](https://ideas.repec.org/p/net/wpaper/0710.html) (abstract only).
- A survey found no agreed definition of popularity bias, mostly offline studies, and few tests with users. [Klimashevskaia and others](https://arxiv.org/abs/2308.01118).
- Ratings people choose to give differ from ratings of random items, so missing ratings are not random. [Marlin and others, UAI 2007](https://arxiv.org/abs/1206.5267).

## Run it again

```
node pipeline/experiments/concentration.js          # everything; about an hour on a shared machine, 4 processes
node pipeline/experiments/concentration.js report   # the tables from the saved parts
```

It needs `raw/films/rounds.json` and Git. It reads `web/engine.js` and `web/next/flow.js` from commit `f911101`, because `web/` was being changed while it ran. The other files in `web/` are read as they are on disk. Parts go to `raw/films/concentration/`.
