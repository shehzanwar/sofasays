<p align="center"><img src="web/icons/icon-192.png" width="96" alt="Sofa Says icon"></p>

<h1 align="center">Sofa Says</h1>

<p align="center"><b>Picking shouldn't take all night.</b><br>A movie and TV picker that runs entirely in the browser.</p>

<p align="center"><a href="https://sofasays.pages.dev">Open the public version</a></p>

Pick a genre, say which of three groups of films feels closest, and get three picks, each with a reason. It works for one to three people, with no account.

The public version may be behind the code here.

## The three picks

| Pick | What it is |
|---|---|
| **Your Vibe** | The closest match. If you loved a film with a sequel, it may be the next one |
| **Switch It Up** | The same feeling in a genre you didn't ask for |
| **Hear Me Out** | A well-made film a little further from what you chose |

## What it does

- **Learns from you.** Mark films as seen, loved or disliked, or load your ratings from an IMDb CSV or a Letterboxd CSV or ZIP.
- **Works for groups.** Two or three people each answer, and the picks lean toward whoever would like them least.
- **Treats shows as shows.** They have their own rules for time, how soon they get going, endings and where to stop.
- **Keeps your data on your device.** There is no account and no tracking, and imported files are never uploaded. Posters load from TMDB and TVmaze.
- **Moves with you.** A link or QR code carries your films to another device.

It knows 11,173 films and can suggest 2,082 of them, plus 88 shows.

## Run it

Open `web/index.html` in a browser. There is nothing to install or build. To serve it instead:

```
python -m http.server -d web
```

## How it works

```
genre → kind → which group feels closest → three picks
```

1. Every title is a list of numbers describing how it feels, such as how dark, funny or tense it is.
2. Films in a genre are split into three groups. Each group gets three posters and a label, and no film or label word is repeated.
3. Your answer and your history become a point among those numbers. Films are scored by how close they are, how good they are and how well known.
4. Reasons are written after the picks are chosen, from traits the titles really share.

There is no server and no live AI model. The engines contain no page code, so they can be tested on their own.

| Path | Job |
|---|---|
| `web/engine.js` | Groups, taste and film picks |
| `web/tv-engine.js` | The separate rules for shows |
| `web/importers.js` | Reads IMDb and Letterboxd files on the device |
| `web/next/flow.js` | Answers, marks and picks |
| `web/next/reason.js` | Puts each reason into words |
| `web/next/views.js`, `main.js` | The screens, and the taps |
| `pipeline/` | Builds the film list, posters and scores |
| `pipeline/experiments/` | The studies behind the ranking |
| `tests/` | Tests for the app and the pipeline |

## Develop

You need Node and Python 3.12. `python3` must be on your PATH for one of the tests.

```
node --test tests/*.test.js
python tests/test_pipeline.py
```

The other `tests/test_*.py` files run the same way.

The data the app needs is included, except IMDb's and Rotten Tomatoes' scores, which aren't ours to hand out. Without them the app shows only audience scores. `pipeline/build_outside.py` gathers them for your own use.

Some studies in `pipeline/experiments/` compare with earlier versions that aren't in this repository, so they can't be rerun here.

To rebuild the film list, install `pipeline/requirements.txt`, put [film-tone](https://github.com/datasets/film-tone)'s CSV at `raw/film-tone/film-tone.csv`, then run in order:

```
python pipeline/film_facts.py     # who each film is, from Wikidata
python pipeline/film_extras.py    # page views, posters and scores
python pipeline/build_films.py    # writes web/more-films.js
```

To see whether it predicts your own taste better than a list of popular films, run `python pipeline/backtest.py ratings.csv`. It runs on your computer. Git ignores CSV files in the project's main folder, so your ratings can't be added by accident.

### Read more

- [Visual language](DESIGN.md)
- [How the ranking was chosen](docs/research/ranking-proposal.md)
- [Why films and shows are separate](docs/research/movies-vs-tv.md)

## Data and credit

| What | Source |
|---|---|
| How films feel | [film-tone](https://github.com/datasets/film-tone), CC BY-NC 3.0, made from MovieLens' Tag Genome 2021 |
| Film ids, genres and series | [Wikidata](https://www.wikidata.org), CC0 |
| How well known a film is | Wikipedia page views, CC0 |
| Film posters and audience scores | [TMDB](https://www.themoviedb.org) |
| Show posters and audience scores | [TVmaze](https://www.tvmaze.com), CC BY-SA |
| IMDb scores, not in this repository | Information courtesy of [IMDb](https://www.imdb.com), from its [non-commercial datasets](https://developer.imdb.com/non-commercial-datasets/) |
| Critics' scores, not in this repository | Rotten Tomatoes, via Wikidata |
| Optional full catalog | [Movie Plot Embeddings Dataset](https://huggingface.co/datasets/NiklasAbraham/MoviePlotEmbeddingsDataset), CC BY-NC 4.0 |

This product uses the TMDB API but is not endorsed or certified by TMDB. Sofa Says isn't affiliated with or endorsed by IMDb or Rotten Tomatoes. Posters and scores are only shown, and never help choose a pick.

## License

No license has been chosen for the code, so all rights are reserved. Some of the data is for non-commercial use only, so the app has to stay free.
