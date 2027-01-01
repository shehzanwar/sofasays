"""Turns film-tone's scores into our feel words and our 0.2-1 quality.

    python pipeline/film_tone.py           how many films reach the engine's quality mark
    python pipeline/film_tone.py --read 1  also 20 films per word, to judge by hand; another number, another 20

Reads raw/film-tone and our hand-tagged films, and --read what film_facts.py gathered. Tried out in experiments/film_tone_check.py.
"""
import csv, json, pathlib, random, re, subprocess, sys, unicodedata
import numpy as np

ROOT = pathlib.Path(__file__).resolve().parents[1]
RAW = ROOT / "raw"
SPREAD = 0.6  # film-tone's README: estimates vary about 0.6 times as much as measured scores
# Each word that passed the reading in docs/research/feel-words-read.md, and its own rule:
#   film-tone's column; the genres a film needs one of; the genres that bar it; what one of its Wikidata labels must say;
#   which share of the hand films we didn't give the word it must beat (None: no such bar);
#   the share of the weakest, among those that pass the rest, left out.
WORDS = {
    "scary":            ("scary",      "Horror",                       "Comedy",              "", .9, .3),
    "tense":            ("tense",      "Horror Thriller Crime Action", "",                    "", .9, 0),
    "funny":            ("funny",      "Comedy",                       "",                    "", .9, .35),
    "romantic":         ("romantic",   "Romance",                      "",                    "", .9, .3),
    "violent":          ("violent",    "Horror Thriller Crime Action", "",                    "", .9, .2),
    "action-packed":    ("fast",       "Action",                       "",                    "", .9, 0),
    "slow-burning":     ("meditative", "Drama",                        "Comedy Action Crime", "", .9, .65),
    "true to life":     ("true_story", "", "", r"biograph|biopic|document|docudrama|true (story|crime)|based on (real|actual)", .9, 0),
    "about growing up": ("growing_up", "", "", r"coming[ -]of[ -]age|\bteen|youth|high school|childhood", .9, .1),
    "full of schemes":  ("crime",      "", "", r"heist|caper|con artist|\bspy\b|espionage|conspiracy", .5, 0),
    "satirical":        ("political",  "", "", r"satir|parody|spoof|mockument", None, 0),
    "gory":             ("violent",    "", "", r"splatter|body horror|zombie|gore|cannibal|slasher", .8, .2),
    "sad":              ("sad",        "Drama",                        "",                    "", .9, 0),
    "epic":             ("spectacle",  "",                             "Comedy", r"epic|sword|fantasy adventure|space opera|high fantasy", .8, 0),
    "warm":             ("warm",       "Comedy Animation Drama",       "Horror Crime Thriller Action", "", .9, .5),
}
# "warm" also needs these scales below zero.
BELOW_ZERO = {"warm": ("bleak", "disturbing")}
# Hand-tagged titles that film-tone lists under another name.
ELSEWHERE = {"Glass Onion": "Glass Onion: A Knives Out Mystery", "Dune: Part One": "Dune", "Se7en": "Seven"}


def rows_of(path):
    with open(path, encoding="utf-8") as f:
        return list(csv.DictReader(f))


def load():
    """film-tone's rows, and which of them were measured (the rest are estimates)."""
    rows = rows_of(RAW / "film-tone" / "film-tone.csv")
    return rows, np.array([r["basis"] == "measured" for r in rows])


def key(s):
    return re.sub(r"[\W_]+", "", unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower())


def hand_films(rows):
    """Our hand-tagged films that film-tone has too: t, y, g (genres), k (how well known, 0.2-1), w (words), q (0.2-1), s and n (series), i (row)."""
    js = ("require('./web/sample-catalog.js');console.log(JSON.stringify(SAMPLE_CATALOG.map(f=>"
          "({t:f.t,y:f.y,g:f.g,k:f.k,w:f.tags.map(x=>x[0]),q:f.q,s:f.s,n:f.n}))))")
    ours = json.loads(subprocess.run(["node", "-e", js], cwd=ROOT, capture_output=True, check=True).stdout.decode("utf-8"))
    where = {(key(r["title"]), int(r["year"])): i for i, r in enumerate(rows)}
    found = []
    for f in ours:  # release years can differ by one between sources
        k = key(ELSEWHERE.get(f["t"], f["t"]))
        i = next((where[k, f["y"] + d] for d in (0, -1, 1) if (k, f["y"] + d) in where), None)
        if i is not None:
            found.append({**f, "i": i})
    return found


def stretched(v, measured):
    """Give the estimates the spread of the measured scores, around their own average."""
    out, mid = v.copy(), v[~measured].mean() if not measured.all() else 0
    out[~measured] = mid + (v[~measured] - mid) / SPREAD
    return out


def column(rows, name, measured):
    return stretched(np.array([float(r[name]) for r in rows]), measured)


def given_words(rows, measured, hand, known):
    """{word: each film's strength, in the order of rows}: 0 for not given, else 2, or 3 from the median up.

    The median, and the weakest share, are of the films with better than average quality.
    hand: what hand_films returns. known: what film_facts.facts returns.
    """
    cols = {c: column(rows, c, measured) for c in
            {rule[0] for rule in WORDS.values()}.union(*BELOW_ZERO.values())}
    good = column(rows, "quality", measured)
    better = good > round(float(good.mean()), 2)  # the average to two places, as it was when the words were read
    facts = [known.get(r["wikidata_id"], {}) for r in rows]
    genres = [set(f.get("genres", [])) for f in facts]
    labels = [" | ".join(f.get("labels", [])) for f in facts]
    out = {}
    for word, (col, need, barred, label, share, weakest) in WORDS.items():
        x = cols[col]
        need, barred = set(need.split()), set(barred.split())
        ok = np.array([(not need or bool(need & g)) and not barred & g and (not label or bool(re.search(label, said)))
                       for g, said in zip(genres, labels)])
        if share is not None:  # beat that share of the hand films without the word, not tie
            other = np.sort([x[f["i"]] for f in hand if word not in f["w"]])
            ok &= x > other[int(np.ceil(share * len(other))) - 1]
        for c in BELOW_ZERO.get(word, ()):
            ok &= cols[c] < 0
        strength = np.zeros(len(rows), int)
        if (ok & better).any():
            ok &= x >= np.quantile(x[ok & better], weakest)
            strength[ok] = 2
            strength[ok & (x >= np.median(x[ok & better]))] = 3
        out[word] = strength
    return out


def app_quality(values):
    """Every film's quality on our 0.2-1 scale, from its stretched film-tone quality."""
    # Not fitted to our hand scores: those films are all good, so a fit puts 87% of films over the
    # engine's 0.75 mark. This line puts film-tone's own 0.75 at the engine's 0.75.
    return np.clip(.6 + .2 * values, .2, 1)


def to_read(rows, measured, good, got, seed):
    """20 films that got one word, half of them estimates where possible. got: true for those to choose from."""
    ok = np.flatnonzero(got)
    rng = random.Random(seed)
    guessed, known = [i for i in ok if not measured[i]], [i for i in ok if measured[i]]
    rng.shuffle(guessed)
    rng.shuffle(known)
    return [f"{rows[i]['title']} ({rows[i]['year']})" for i in (guessed[:10] + known)[:20]]


def main(argv):
    sys.stdout.reconfigure(encoding="utf-8")
    rows, measured = load()
    good = column(rows, "quality", measured)
    ours = app_quality(good)
    print("our q = 0.6 + 0.2 x stretched quality, kept in 0.2-1")
    print(f"0.75 or more on our scale, which hear-me-out needs: {100 * np.mean(ours[measured] >= .75):.0f}% of measured, "
          f"{100 * np.mean(ours[~measured] >= .75):.0f}% of estimated")
    if "--read" in argv:
        from film_facts import facts  # here, because film_facts imports this file
        seed = int(argv[argv.index("--read") + 1])
        known, hand = facts(), hand_films(rows)
        by_hand = {f["i"] for f in hand}  # they keep their own words, so there is nothing to judge
        # only those that may be suggested: ids, a genre, a known place in any series, and quality enough
        may = np.where(measured, good > good.mean(), good >= .75)
        for i, r in enumerate(rows):
            f = known.get(r["wikidata_id"], {})
            may[i] &= bool(f.get("genres") and f.get("imdb") and f.get("tmdb")) and f["series"] != "unknown" \
                and i not in by_hand
        for word, strength in given_words(rows, measured, hand, known).items():
            got = may & (strength > 0)
            print(f"\n## {word} ({got.sum():,} may be suggested)")
            for name in to_read(rows, measured, good, got, seed):
                print(f"  {name}")


if __name__ == "__main__":
    main(sys.argv[1:])
