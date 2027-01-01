# Should films and TV be two recommendation systems?

Checked 30 December 2026.

**Yes: share the taste model, split everything after it.** What someone likes carries over between the two. What makes a pick good doesn't.

## What the sources say

- Netflix treats finishing a TV season quickly as a strong sign of long-term satisfaction, and finishing a show over weeks then giving it a thumbs-down as a bad one. So for TV, time spent is not the same as being glad you watched. [Netflix TechBlog](https://netflixtechblog.com/recommending-for-long-term-member-satisfaction-at-netflix-ac15cada49ef)
- People plan binges ahead, and prefer shows whose episodes connect. Choosing a show is closer to making a plan than picking for tonight. [UC San Diego](https://www.universityofcalifornia.edu/news/why-you-can-stop-feeling-guilty-about-binge-watching-your-favorite-shows), [paper](https://escholarship.org/content/qt8fq9t7fd/qt8fq9t7fd.pdf)
- A Politecnico di Milano thesis found that knowing which series are binge-worthy improved recommendations, while knowing which viewers are binge-watchers did not. [Thesis](https://www.politesi.polimi.it/retrieve/e4eea443-b19d-4e1f-88d7-8a31c5fe5281/Carretta_Thesis.pdf)
- A RecSys 2024 industry abstract is about exactly this split, series against films in evaluation. Only its title was readable, so nothing here rests on it. [ACM](https://doi.org/10.1145/3640457.3688056)

None of these tests our exact design. The rules below are our reading of them.

## What the split looks like

| | Films (`engine.js`) | TV (`tv-engine.js`) |
|---|---|---|
| Question | Does it suit tonight? | Will you finish it, and be glad? |
| Asks | Genre, which feels closest | Plus time, and whether it needs an ending |
| Picks | Safe bet, bridge, dare | Start tonight, bridge, the quick one (or long haul) |
| Loses points for | Being far from your taste | Plus a slow start, or no ending |
| Bad signal | Seen it | Dropped it, which pushes back harder |
| Follow-up | Next film in the series | How many episodes to give it, when to stop |

Shared: taste vectors, grouping, and favouring the least happy person.

## Data for TV

| Source | Gives | Terms |
|---|---|---|
| [IMDb non-commercial files](https://data.imdb.com/non-commercial-datasets) | `title.episode` links episodes to shows with season and number; `title.ratings` rates each one. Enough to find where a show drops. Updated daily | Personal, non-commercial |
| [TVmaze shows on Hugging Face](https://huggingface.co/datasets/LeData/media-metadata-tvmaze-shows) | 88,297 shows with summary, genres, status, average runtime and IMDb id. Updated June 2026 | Labelled CC0 there, but TVmaze itself says CC BY-SA. Follow TVmaze: credit and share alike |
| [TVmaze API](https://www.tvmaze.com/api) | Newer shows | CC BY-SA, about 20 calls per 10 seconds |

The film embeddings can't be reused: that dataset is feature films only. TV summaries need embedding with the same model, BAAI/bge-m3. TVmaze summaries are a paragraph, not a full plot, so expect weaker matches than for films.

No source gives "how many episodes until it's good". A first guess is the earliest episode whose rating reaches the show's own average. That needs testing.
