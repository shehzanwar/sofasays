# Is a film's original language a preference of its own?

31 December 2026. Films only. Nothing in `web/` or `tests/` was changed. Every number here is printed in [language-preference-results.txt](language-preference-results.txt) by `pipeline/experiments/language.py` and `language.js`. Ranges in brackets are 95%.

## Answer

**Yes, by the rules declared before the first look, for "English or not".** Language adds something that fame, quality, genre, era and the app's taste match don't. It is strong for some people and small on average. For single languages the evidence is mostly too thin: only Japanese passed.

## Findings

1. **Language and fame are badly tangled in the app's list.** 630 of 2,082 suggestable films are not in English (30.3%). They are 67.5% of the films with fame under 0.35 and 8.0% of those with fame 0.80 or more. Median fame is 0.68 for English films and 0.35 for the others.
2. **A second blind test can still be balanced.** Split at median fame (0.60): 516 lesser-known English films and 137 well-known non-English ones. With quality at or above the median: 216 and 89.
3. **Past language lean predicts what people watch next.** Against matched films they never rated, held-out people with the highest third of leans later rated non-English films about as often (17.7% against 17.8%). The lowest third did so less than half as often (7.4% against 17.1%).
4. **The effect survives the controls.** Someone at the 90th percentile of the lean has 2.29 times [2.03, 2.54] the odds, against the median person, of taking a non-English film over an otherwise equal English one. Made-up "languages" of English films gave 1.09, 1.07 and 1.12.
5. **It adds little to overall accuracy.** Held-out log loss improves by 0.0073 [0.0052, 0.0095]. The app's taste match is worth 0.0461. The gain is in the people with high leans (0.0142) and low leans (0.0082), and is nil in the middle.
6. **People differ in how much they enjoy it.** A person's own non-English effect agrees between two random halves of their ratings (correlation 0.591 [0.555, 0.622]). Placebos gave 0.012 to 0.043. The true spread between people is 0.309 stars. The average effect after that comparison is near zero (+0.021). This covers only people with enough films of both kinds: 5,238 of 30,000.
7. **Among films people did rate, non-English ones are rated higher**: +0.271 stars [+0.261, +0.282] for the same person, with the app's quality, fame, year and genres held equal. Do not read this as "people like foreign films more". People pick which ones to watch, and the app's quality score may undervalue them.
8. **The vectors mostly know the language, and it still adds.** The 40 numbers alone tell a non-English film from an English one with AUC 0.917 on suggestable films (fame, quality, year and genres: 0.853). So the taste match carries some of it. Finding 5 is what is left over.
9. **Single languages.**

| Language | Odds, 90th percentile against median | Passed |
|---|---|---|
| Japanese | 2.51 | Yes |
| Spanish | 1.71 | No: gain not clearly above zero |
| Italian | 1.56 | No: same |
| French | 1.49 | No |
| German, Russian, Swedish, Hindi | 1.02 to 1.45 | No |
| Korean, Chinese | not tested | Under 25 candidate films |

   25 of the 62 Japanese films are animation, so "Japanese" may partly mean anime. Eight languages were tested, and the Swedish and Russian gains are tiny.

## Two versions, simulated

Lean here is what the app could work out from an imported file: the non-English films in it, against the 6.0% usual among the tuning people. A non-English film gets `b × lean` added to its score in all three picks.

- **up:** only a lean above zero counts. b = 1.2 was chosen.
- **both:** a lean below zero also pushes such films down. b = 0.6 was chosen.

Held-out people, difference from the app in points:

| | Hits | Disliked | Non-English picks (app → version) |
|---|---|---|---|
| **up**, everyone | +1.5 [+0.8, +2.2] | -0.4 [-0.8, -0.1] | 19.7% → 33.6% |
| **up**, top third by lean | +4.5 [+2.6, +6.3] | -1.2 [-2.1, -0.1] | 21.1% → 61.6% |
| **up**, lean zero or below | no change | no change | 18.9% → 18.9% |
| **both**, everyone | +0.7 [-0.1, +1.4] | -0.1 [-0.4, +0.2] | 19.7% → 21.6% |
| **both**, lean zero or below | -1.2 [-1.9, -0.5] | +0.4 [+0.1, +0.7] | 18.9% → 5.9% |

- **Do not push foreign films down.** For people with few of them, "both" lost hits and cut their non-English picks to about a third. It would close the door on discovery, and it did worse.
- **"up" has a cost too.** People with a lean above zero met 37.0 different films over all genres and groups, against 41.6 now. Their non-English share went from 18.0% to 48.6%.
- **b = 1.2 looks too strong.** It was the largest value tried. On the tuning people it tied with 0.6 on hits (37.9% both). It gives the top third far more non-English picks (61.6%) than the share of such films that the highest third later rated (17.7%, a different measure).

## One proposal, not applied

**A small lift for non-English films, only for people whose imported file shows a lean above zero.** Start at b = 0.6, not 1.2. That choice is my judgement: 0.6 was run on the tuning people only (hits 37.9% against 36.4% for the app, disliked 4.9% against 5.1%, non-English picks 28.8%), never on the held-out people. So treat it as something to try with real users, not as a proven setting.

It would need a language flag for each film in the list, from Wikidata (CC0). No penalty for anyone, and nothing changes without a file. A visible "include films in other languages" choice is the other honest route. I did not simulate it.

## How it was tested

- **Language:** Wikidata property [P364](https://www.wikidata.org/wiki/Property:P364), original language, looked up by IMDb id ([P345](https://www.wikidata.org/wiki/Property:P345)) through the [query service](https://query.wikidata.org/), under [CC0](https://www.wikidata.org/wiki/Wikidata:Licensing). Cached in `raw/films/languages.json`. Covered: 99.5% of all films, 99.7% of suggestable ones.
- **Several languages:** 315 suggestable films have more than one, 230 of them with English, and those count as English. That is wrong for some: The Square and Force Majeure are mostly Swedish. Counting any other language instead still gave a gain (odds 1.65, log loss 0.0037), smaller than the main test.
- **Spot check:** 20 suggestable films drawn with a fixed seed, listed in the results file. The values matched what I know of the films. That is my own knowledge, not a second source.
- **Ratings:** [MovieLens 32M](https://grouplens.org/datasets/movielens/32m/) (`raw/ml-32m`).
- **Watching:** 2,929 people to fit, 3,013 held out. History is before 2020. Each later-rated film is set against 5 never-rated films of the same main genre, era, fame quarter and quality third. The model also holds each person's own leans to fame, popularity, quality, year and genres. 18,871 of 126,367 later films had no match and were left out.
- **Enjoyment:** each film's average and each person's level are removed first, then each person's own slopes on quality, fame, year and genres.
- **Rules:** written at the top of `language.py` before the first run. Added afterwards: the placebos for watching, and the counts for untested languages. The simulation's rule was written before its first run.
- The held-out half was looked at for the tests and for one run of the two versions. Re-runs after tidying the scripts gave identical numbers.

## What this cannot support

- **Watching is not wanting.** A person may rate what was easy to find.
- **Unrated is not unwanted.** A pick they never rated counts as a miss.
- **MovieLens is an English-language site.** Its people chose it. Non-English films are 4.6% of their ratings here. Viewers elsewhere, or with another first language, may behave very differently.
- **Subtitles, dubbing and availability were not measured.** A lean may reflect what a person could get.
- **It is not a cause.** The lean may stand for something else, such as an interest in festival films, that the controls don't hold.
- **Today's facts on past dates.** Vectors and quality come from text written after 2020.
- **Nothing about TV, groups, or films marked inside the app.**
- **Nothing about any one person.** No personal ratings files were read.

## Rerun

```
python -X utf8 pipeline/experiments/language.py fetch   # once, asks Wikidata
python -X utf8 pipeline/experiments/language.py
node pipeline/experiments/language.js
python -X utf8 pipeline/experiments/language.py         # puts the simulation in the results file
```

The Python script takes about a minute and the simulation a few minutes.
