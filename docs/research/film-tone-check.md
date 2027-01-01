# Is film-tone fair to new films, and are its feel words true?

Checked 31 December 2026, after an outside review of the bigger film list design. Run `python pipeline/experiments/film_tone_check.py` for the numbers. MovieLens ratings are used only to check, and nothing from them ships.

## New films start with a handicap. Stretching fixes most of it

film-tone guesses the scores of nearly every film after 2013, and its guesses are cautious. Its own notes say to stretch them first, by dividing their spread by 0.6. For films from 2014 on with 200 or more ratings:

| | Pass the 0.75 quality mark | Of those, truly good | Good films found |
|---|---|---|---|
| Truly | 24% | | |
| Guesses as published | 14% | 66% | 38% |
| **Guesses, stretched** | **22%** | **63%** | **56%** |

Measured films pass more often than guessed ones (32% against 18%), but that gap is mostly age, not caution. Only 22% of measured films from 2000 to 2013 pass, because the old films in the list are the ones people still watch.

**Can't be checked:** the 890 films from 2024 on. The MovieLens ratings end in October 2023.

## Feel words need a second opinion

Each word's bar lets through 1 in 10 of the hand-tagged films that don't have the word. Stretching helps here too: "tense" finds 48% of the true films, up from 28%. But with twelve words the wrong ones add up: about 2.4 words a film, one of them not ours. Only 59% of the words it gave were ones we gave too. Some of the rest are fair (Se7en is tense). Others are plainly wrong: The Shawshank Redemption came out funny and romantic, and Good Will Hunting action-packed.

Asking for a matching genre as well raises that to 68%, and fixes romantic, action-packed and funny (97% or more). Still weak: true to life, full of schemes, about growing up, slow-burning.

So a word has to pass the bar, fit the genre, and then survive a reading by hand.

## How many films that leaves

Before checking genres and posters: 1,959 films with two or more words and better than average quality, 508 of them from 2014 on. The design's "about 3,000" came from looser words.

## The mix of quality and views holds up

[The first test](wikipedia-popularity.md) chose the share of quality with knowledge of the future. `python pipeline/experiments/mix_share.py` chose it again on half the people at January 2022, then checked the other half. [All numbers](mix-share-results.txt).

| Measured films only | January 2022 | January 2023 |
|---|---|---|
| Mix, 60% quality (chosen fairly) | 20.9% | 17.6% |
| Mix, 40% quality (the old share) | 21.2% | 17.2% |
| Most liked of all time | 21.3% | 18.6% |
| Most liked in the last year | 25.4% | 22.0% |

Anything from 40% to 70% scores about the same. The mix is level with the all-time list at both dates, and about 4.5 points behind last year's favourites.
