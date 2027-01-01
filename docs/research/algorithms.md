# How should Sofa Says pick?

Checked 30 December 2026. **[s]** means I saw only a search summary or abstract of that source, not the full text. Unmarked sources I read at least in part.

## The answer

Add "people who liked these also liked", built on the PC from MovieLens ratings with a simple item-to-item model (try EASE and nearest neighbours). Ship a short neighbour list per film. Blend in a little popularity and quality, and use plot vectors for unrated films. Keep genre, three groups, three picks. No neural network.

The method is well shown on public data, not on our app. Measure it first.

## What to build, in order

| # | Step | Evidence | How sure |
|---|---|---|---|
| 1 | Make `pipeline/backtest.py` test the real flow (genre, groups, three picks) against popularity in the genre | It now scores a formula of its own, not `picks()` | Certain, from the code |
| 2 | Build the full catalogue (already planned) | 131 films is too few for any method | Judgement |
| 3 | Add neighbour lists from MovieLens 32M | Simple item models are very strong ([reproduction study](https://arxiv.org/pdf/1911.07698)) | Well shown on public data |
| 4 | Blend: neighbours first, plot similarity for unrated films, small popularity and quality terms. Tune the weights on held-out users | Netflix says [a good dose of popularity helps](https://gwern.net/doc/reinforcement-learning/exploration/2015-gomezuribe.pdf) | Popularity: well shown. Our blend: plausible |
| 5 | Give the third pick a floor on fit | Satisfaction [rose with diversity and fell with novelty](https://digital.library.txstate.edu/handle/10877/5321) [s] | Plausible |
| 6 | Reasons that name the linking film | See "Explanations" | Plausible |
| 7 | Log real choices on the device, with an export button | Offline tests [cannot see what people would have done](https://gwern.net/doc/reinforcement-learning/exploration/2015-gomezuribe.pdf) | Well shown |
| 8 | TV: keep content plus rules | I found no suitable open ratings data for shows | See "TV" |

## Methods

**Simple against neural.** Of 12 reproducible neural methods, [11 were beaten by simple ones](https://arxiv.org/pdf/1911.07698). Graph models such as LightGCN also need [classic baselines beside them](https://arxiv.org/pdf/2308.00404). In a follow-up, plain item neighbours [sometimes won clearly](https://arxiv.org/html/2503.07823v2) [s].

**EASE** is an item-to-item table with a [one-step solution](https://arxiv.org/pdf/1905.03375). On MovieLens 20M its NDCG@100 (a ranking score, higher is better) was 0.420. Popularity scored 0.191, SLIM 0.401, the neural Mult-VAE 0.426. About 60% of its weights are negative, and removing them hurt.

**iALS** (matrix factorisation) is [competitive when tuned well](https://arxiv.org/pdf/2110.14037) [s], with more tuning than EASE.

**Not worth it here:** graph models; two-tower models (we can score 50,000 films by brute force); sequence models (they need an ordered history, which most users won't give; I did not check their reproduction studies); LLM rankers (no live LLM, and an [audit](https://faisalse.github.io/LLM-reproducibility-audit_) [s] found reproducibility gaps).

**Films with no ratings.** Options: a plain blend, [EASE with side information](https://doi.org/10.1145/3383313.3418480) [s], or a model where a film is [the sum of its features](https://github.com/lyst/lightfm). Start with the blend.

### In the browser

Add up the neighbour weights of the films the user tapped or imported. No per-user training. Sizes below are arithmetic (2 bytes per id, 1 per weight, uncompressed).

| What ships | 10,000 titles | 50,000 titles |
|---|---|---|
| Top 50 neighbours each | 1.5 MB | 7.5 MB |
| Top 100 neighbours each | 3 MB | 15 MB |
| 64 factors (iALS) | 0.64 MB | 3.2 MB |
| Plot vectors we already use (1024 numbers) | 10 MB | 51 MB |
| Full EASE table | 100 MB | 2.5 GB |

So keep only each film's strongest weights, positive and negative, and measure the loss. ([Sparse versions exist](https://arxiv.org/pdf/1910.09645) [s].) Training full EASE takes at least 0.4 GB for 10,000 films and 10 GB for 50,000.

### Data, and the "biggest database"

[MovieLens 32M](https://grouplens.org/datasets/movielens/32m/) has 32 million ratings, 200,948 users and 87,585 films, collected October 2023. Its licence allows research use, forbids commercial use, and allows sharing transformed data under the same conditions ([README copy on GitHub](https://github.com/golekhushal-cmd/ml-32m); the [official page](https://files.grouplens.org/datasets/movielens/ml-32m-README.html) failed a certificate check here). I take a neighbour list to be transformed data: credit GroupLens and keep its terms. `links.csv` joins it to IMDb ids. Leave its TMDB column unread.

A bigger list is not a better list. Films with enough ratings get neighbour scores; the rest, including all films after late 2023, are content only and must earn a place.

## Learning taste in few questions

- Choosing between **groups of films** [took under half the time of rating 15 films, and people were happier](https://experts.umn.edu/en/publications/using-groups-of-items-to-bootstrap-new-users-in-recommender-syste/) [s]. This is the closest support for our question. It asked for more than one tap.
- Choosing between sets of films [beat other methods on 15 of 24 measures](https://interactivesystems.info/publications/choice-based-preference-elicitation-for-collaborative-filtering-recommender-systems) [s].
- Choosing [took less effort than rating](https://doi.org/10.1145/2792838.2799681) [s], but it can [push picks towards popular films](https://ceur-ws.org/Vol-1679/paper4.pdf) [s].
- Which films you show [changes both effort and accuracy](https://doi.org/10.1145/502716.502737) [s]. Films everyone likes say little; unknown films get no answer. Show known films that split opinion.

Worth trying (untested): build the three groups from rating neighbours as well as plots, and let a second tap name the poster that appeals most.

## Picking three

- Small, varied sets [satisfied as much as top-ranked lists and were easier to choose from](https://doi.org/10.1007/s11257-016-9178-6) [s]. Our three roles are sensible.
- If someone's history is half comedy, half thriller, the picks should not all be one. This is [calibration](https://doi.org/10.1145/3240323.3240372) [s], done by re-ranking. It costs a little accuracy.
- If a few films dominate test users' picks, shrink the popularity term.

## Groups

- People choosing for others [use averaging, least misery and mixes of them](https://link.springer.com/chapter/10.1007/1-4020-2164-X_5) [s].
- One 2024 study [suggests adding scores when you don't know how alike the group is](https://repository.tudelft.nl/record/uuid:a0704267-bfd6-48d6-b551-98b9b8d3befb) [s]. It measured opinions, not real choices.
- Against real group choices, [no rule clearly won](https://www.ec.tuwien.ac.at/~dimitris/publications/IC2S2-17.pdf) [s]. That study was about travel.

Our 0.7 lowest plus 0.3 average is a fair compromise. No study supports those numbers. Leave it.

## Watching is not liking

MovieLens records ratings, not what people chose to start. Netflix measures [how often an offered title gets played](https://gwern.net/doc/reinforcement-learning/exploration/2015-gomezuribe.pdf), and found similar-title lists with more popularity did better. It also cites research that people give up after 60 to 90 seconds. So show picks fast.

### TV

- With 1,060 Netflix users, a model guessed whether someone would continue or drop a season [68% of the time, where guessing gets 50%](https://par.nsf.gov/servlets/purl/10323133). Finishing is only partly predictable.
- Netflix said viewers were [hooked somewhere between about episode 2 and 8](https://csmonitor.com/Technology/2015/0925/Netflix-knows-exactly-how-and-when-we-get-hooked-on-TV-shows) [s], a press report from 2015. Our "give it N episodes" advice has a basis, but our numbers are untested.
- Open ratings data for TV is weak. [Amazon Reviews 2023](https://amazon-reviews-2023.github.io/) has Movies and TV, but its page states no licence. My search was short.

## Explanations

- Explanations [can raise acceptance](https://doi.org/10.1145/358916.358995) [s]. A chart of similar people's ratings persuaded most.
- Persuading is not the same as helping. In film studies, [personalised explanations could please people more yet help them judge worse](https://doi.org/10.1007/s11257-011-9117-5) [s].

So: state checkable facts. "People who liked Heat also liked this" only when the neighbour list says so. Keep trait words true.

## Testing three picks honestly

**Offline, on the PC:**

1. Cut all ratings at one date. Train only on what came before. Ignoring time [lets models learn from the future](https://arxiv.org/abs/2010.11060).
2. Hold out whole test users. Give the app 0, 3 or 20 of each one's earlier likes.
3. Only offer films that existed at the cut date. Count votes as of then, not today's IMDb counts.
4. Simulate the tap from the earlier likes, never from the films to be found.
5. Score **hit@3**: did any of the three picks turn out to be a film they later rated 4 stars or more? Also record: how often picks were later rated low, how popular they were, and how many different films get picked.
6. Compare with most popular in genre, best rated in genre, plot vectors, and each new model. Rank against every film, [not a random sample](https://doi.org/10.1145/3394486.3403226) [s].
7. Use the same split for every method, because [the split can change the winner](https://arxiv.org/pdf/2007.13237) [s]. Bootstrap over users for a range.

A good pick the person never watched counts as a miss.

**With a few real users:** ask "did you pick one?" and later "did you watch it, and were you glad?". Report counts, not percentages. At 30 sessions, a 50% rate is uncertain by about 18 points either way. To compare two rankers, [mix their picks on one screen](https://netflixtechblog.com/interleaving-in-online-experiments-at-netflix-a04ee392ec55) [s] and see which get chosen. It needs far fewer people than an A/B test, but a handful still shows only big differences. Watching someone use it (a playtest sheet) teaches more.

## Our engine

**Sensible:** genre first; three picks with different jobs; rating pulled towards the average when votes are few; a group rule that protects the least happy; reasons from real traits; separate TV rules.

**Weak, worst first:**

1. **No "people who liked this" signal.** Taste is plot similarity. Plots say what happens, not how it feels or whether it is liked.
2. **Weights are guesses** (0.35 quality, 0.1 known, 0.35 history), and the backtest doesn't run `picks()`.
3. **The dare can work against the user.** It subtracts fit. On the 30 sample routes (genre times tapped group), 22 dares had negative similarity to the tapped taste. None came from the tapped group, but the code doesn't guarantee its reason stays true.
4. **A big import is averaged into one vector**, at low weight. Mixed tastes blur. Summing neighbour scores per film keeps them apart.

## Projects worth learning from

Licence and last push are from GitHub's API. "Read" means I read the relevant code.

| Project | Licence, last push | The idea to take |
|---|---|---|
| [LensKit](https://github.com/lenskit/lkpy) | MIT, Dec 2026 | **Read.** [EASE](https://github.com/lenskit/lkpy/blob/main/src/lenskit/knn/ease.py) is: count pairs, add a penalty, invert, divide, zero the diagonal. NumPy can do it |
| [implicit](https://github.com/benfred/implicit) | MIT, May 2026 | **Read.** [Item neighbours with BM25 weighting, keeping only the top K](https://github.com/benfred/implicit/blob/main/implicit/nearest_neighbours.py) |
| [Jellyfin](https://github.com/jellyfin/jellyfin) | GPL-2.0, Dec 2026 | **Read.** [Similar films by shared people and labels](https://github.com/jellyfin/jellyfin/blob/master/Emby.Server.Implementations/Library/SimilarItems/MovieSimilarItemsProvider.cs); a director counts five times a genre. Take the idea, not the code |
| [Elliot](https://github.com/sisinflab/elliot) | Apache-2.0, Dec 2026 | Compare methods from one config on one split |
| [RecBole](https://github.com/RUCAIBox/RecBole) | MIT, Dec 2026 | A reference to check our numbers against |
| [LightFM](https://github.com/lyst/lightfm) | Apache-2.0, Jul 2024 | Item as a sum of features. Quiet project |
| [localrecs](https://github.com/rdpharr/jellyfin-plugin-localrecs) | GPL-3.0, Sep 2026 | **Read in part.** A separate path for new users |

[Cornac](https://github.com/PreferredAI/cornac) (Apache-2.0), [Surprise](https://github.com/NicolasHug/Surprise) (BSD-3) and [Microsoft Recommenders](https://github.com/recommenders-team/recommenders) (MIT) add little here. I read no Trakt companion's ranking code.

## What I could not verify

- How well any of this works here. No new model was trained.
- Whether cutting EASE to top neighbours keeps its accuracy.
- How many of our catalogue films MovieLens covers well.
- Whether better open TV data exists.
