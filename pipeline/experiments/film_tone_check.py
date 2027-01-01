"""Can film-tone's scores stand in for our hand tags, and are newer films treated fairly?

    python pipeline/experiments/film_tone_check.py

Reads raw/film-tone, our hand-tagged films, and MovieLens ratings (to check only; nothing from them ships).
Prints the numbers quoted in docs/research/film-tone-check.md. Takes about 10 seconds.
"""
import pathlib, sys
import numpy as np

sys.stdout.reconfigure(encoding="utf-8")
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))
from film_tone import RAW, column, hand_films, load, rows_of, stretched


# The first words tried, before the reading. film_tone.WORDS has the ones that passed it.
# Our word -> film-tone's column, and the genres one of which a film must have before it gets the word.
WORDS = {
    "scary": ("scary", "Horror Thriller"), "tense": ("tense", "Horror Thriller Crime Action"),
    "funny": ("funny", "Comedy"), "deadpan": ("dark_humour", "Comedy"), "romantic": ("romantic", "Romance"),
    "violent": ("violent", "Horror Thriller Crime Action"), "action-packed": ("fast", "Action"),
    "slow-burning": ("meditative", ""), "true to life": ("true_story", ""), "epic": ("spectacle", "Action Fantasy Sci-fi"),
    "full of schemes": ("crime", "Crime Thriller"), "about growing up": ("growing_up", ""),
}


def bars(films, hand):
    """Each word's bar, which lets through 1 in 10 of the hand films we didn't give it.

    films: {film-tone column: scores of every film}. hand: what hand_films returns.
    """
    out = {}
    for word, (col, _) in WORDS.items():
        other = np.sort([films[col][f["i"]] for f in hand if word not in f["w"]])
        out[word] = float(other[int(np.ceil(.9 * len(other))) - 1]) + 1e-9  # a film must beat it, not tie
    return out


def share(x):
    return f"{100 * np.mean(x):3.0f}%" if len(x) else "  - "


def main():
    rows, measured = load()
    year = np.array([int(r["year"]) for r in rows])
    raw = np.array([float(r["quality"]) for r in rows])
    good = stretched(raw, measured)
    print(f"{len(rows):,} films, {measured.sum():,} measured, {(year >= 2024).sum()} from 2024 on, "
          f"{(measured & (year >= 2024)).sum()} of those measured")

    print("\n1. Share with quality of 0.75 or more")
    print("  years          films  measured  as published  stretched")
    for a, b in ((0, 1980), (1980, 2000), (2000, 2014), (2014, 2024), (2024, 2100)):
        at = (year >= a) & (year < b)
        print(f"  {max(a, year.min())}-{min(b - 1, year.max())}{at.sum():>11,}{(at & measured).sum():>10,}{share(raw[at] >= .75):>14}{share(good[at] >= .75):>11}")
    print(f"  all measured {share(raw[measured] >= .75)}, all estimated {share(raw[~measured] >= .75)}")
    print(f"  measured, 2000-2013 {share(raw[measured & (year >= 2000)] >= .75)}")

    print("\n2. Is a good new film found? Films from 2014 on with 200 or more MovieLens ratings")
    movie = {r["wikidata"]: int(r["movieId"]) for r in rows_of(RAW / "wikipedia" / "articles.csv")}
    z = np.load(RAW / "ml-32m" / "ratings.npz")
    stars = z["r"].astype(float)
    n = int(z["m"].max()) + 1
    count = np.bincount(z["m"], minlength=n)
    mean = (np.bincount(z["m"], weights=stars, minlength=n) + 20 * stars.mean()) / (count + 20)
    at = np.array([movie.get(r["wikidata_id"], -1) for r in rows])
    enough = (at >= 0) & (count[at] >= 200)
    line = np.polyfit(mean[at][enough & measured], raw[enough & measured], 1)  # ratings, put on film-tone's scale
    truth = line[0] * mean[at] + line[1]
    new = enough & ~measured & (year >= 2014)
    print(f"  {new.sum():,} films. Truly 0.75 or more: {share(truth[new] >= .75)}. Measured films since 2000: "
          f"{share(truth[enough & measured & (year >= 2000)] >= .75)}")
    for name, v in (("as published", raw), ("stretched", good)):
        passed = new & (v >= .75)
        print(f"  {name:13} pass {share(v[new] >= .75)}, right {share(truth[passed] >= .75)}, good ones found "
              f"{share(v[new & (truth >= .75)] >= .75)}, below average {share(truth[passed] < 0)}")

    hand = hand_films(rows)
    idx = np.array([f["i"] for f in hand])
    est = ~measured[idx]
    print(f"\n3. Feel words on our {len(hand)} hand-tagged films ({est.sum()} estimated).")
    print("  The bar lets through 1 in 10 films we didn't tag. found: true ones it gets. agree: given words we also gave.")
    print("  word               found: published, stretched   (estimated only)   agree: without genre, with genre")
    given, cuts = {k: [] for k in ("raw", "good", "genre")}, {}
    scores = {"raw": {c: np.array([float(r[c]) for r in rows]) for c, _ in WORDS.values()},
              "good": {c: column(rows, c, measured) for c, _ in WORDS.values()}}
    limits = {name: bars(x, hand) for name, x in scores.items()}
    for w, (col, genres) in WORDS.items():
        yes = np.array([w in f["w"] for f in hand])
        fits = np.array([not genres or bool(set(genres.split()) & set(f["g"])) for f in hand])
        hit = {}
        for name, x in scores.items():
            hit[name] = x[col][idx] >= limits[name][w]
            if name == "good":
                cuts[w] = x[col] >= limits[name][w]
        hit["genre"] = hit["good"] & fits
        for k, h in hit.items():
            given[k].append((h & yes).sum()); given[k].append(h.sum())
        print(f"  {w:17}{share(hit['raw'][yes]):>14}{share(hit['good'][yes]):>9}{'':8}({share(hit['raw'][yes & est])},{share(hit['good'][yes & est])})"
              f"{share(yes[hit['good']]):>18}{share(yes[hit['genre']]):>12}")
    for k, label in (("raw", "as published"), ("good", "stretched"), ("genre", "stretched, genre agrees")):
        print(f"  all words, {label}: {sum(given[k][0::2])} of {sum(given[k][1::2])} given words are ones we gave ({share([1] * sum(given[k][0::2]) + [0] * (sum(given[k][1::2]) - sum(given[k][0::2])))})")

    n_words = np.sum(list(cuts.values()), axis=0)
    print("\n4. Films with better than average quality, before checking genre or poster (stretched)")
    for least in (1, 2):
        ok = (n_words >= least) & (good > 0)
        print(f"  {least} or more words: {ok.sum():,}, from 2014 on {(ok & (year >= 2014)).sum()}, from 2024 on {(ok & (year >= 2024)).sum()}")


if __name__ == "__main__":
    main()
