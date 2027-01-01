# Do Wikipedia views work as popularity?

Tested 31 December 2026 on MovieLens 32M. The method and the pass mark were written down before any views were collected, in the ticket. Every number is in [the results file](wikipedia-popularity-results.txt).

## The answer

**No. It failed both rules.** Wikipedia views alone can't stand in for popularity.

A hit means one of three suggested films was one the person later rated 4 stars or more.

| At January 2019 | Hits | Rule |
|---|---|---|
| **Wikipedia, best setting** | **21.7%** | Needed 29.0% |
| Films most liked in the last year (MovieLens) | 32.0% | The mark to come within 3 points of |
| Films most liked of all time (MovieLens) | 24.2% | Had to be clearly beaten. It lost by 2.5 points [1.0 to 3.8] |
| Random films | 1.4% | |

With everything frozen, it did worse at two other dates: 15.8% at July 2017 and 13.9% at January 2021. The films it suggested were also disliked more often: 12.4%, against 7.7% for last year's favourites.

## Why

Views show what people are looking up, not what they like. In December 2018 its top action films were Aquaman, Spider-Man: Into the Spider-Verse and Bumblebee, all in cinemas that month.

## What was asked for

- **Time windows.** One month was best on the tuning half (23.5%). Longer was steadily worse: 16.2% at 12 months and 12.8% for everything.
- **Traffic spikes.** Three ways of softening them were tried. None beat one plain month by enough to be chosen. Spikes were real: Christmas films in December, Halloween films in October, and an Avengers film months before it came out.
- **Missing articles.** 1.6% of films had none, and 0.5% of the films people went on to love. Counting only films with an article changed the result by 0.1 points.
- **Renamed articles.** Adding views from old names helped by 0.7 points. One film was left out because its old names weren't fully looked up.
- **No help from the future.** Views were cut at the test date before use, settings were chosen on separate people, and the final group was scored once.
- **Collecting.** Answers are cached, and requests stayed under Wikimedia's limits.

## film-tone's quality score, on its own

It was built from later ratings, so its results at 2017, 2019 and 2021 are unfair and didn't count. The one fair look is January 2022, on its measured films only:

| At January 2022 | Hits | Disliked |
|---|---|---|
| film-tone quality | 16.2% | 5.8% |
| Wikipedia | 8.1% | 15.2% |
| Both mixed | 21.2% | 7.4% |
| Most liked of all time | 21.3% | 6.6% |
| Most liked in the last year | 25.4% | 7.0% |

**The mix is the useful find.** Quality weeds out films people look up and don't like, and views weed out good films nobody has heard of. Together they matched the all-time list, from data a public app may use. Treat that as a lead: the share of each (40% quality) was chosen at 2019, where quality knew the future.

## Checked a second way

A separate short script read the raw views and scored the one-month rule on simpler, easier rounds. The numbers can't be compared, but the order was the same: 18% for Wikipedia and 72% for all-time favourites.

## What this means

- Don't rank by Wikipedia views alone.
- For public data, mix quality and views, and test the mix again in the app's own scoring.
- Last year's MovieLens favourites are still the best list, and using them needs GroupLens' permission.
