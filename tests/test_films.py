"""python tests/test_films.py   Checks the feel words, quality, facts, fame, pictures and rules of the bigger film list. Needs Node; no data files or network."""
import json, pathlib, subprocess, sys, tempfile
import numpy as np
ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "pipeline"))
from film_tone import SPREAD, WORDS, app_quality, given_words, stretched
from film_facts import facts, fetch, genres_of, series_of, twins
from film_extras import collect_old, fame, jumped, old_names_of, pictures, saved_counts, slim, wanted, MONTHS
import film_extras
from build_films import check_codes, check_keys, check_lines, earlier_present, line, may_suggest, script, without_twins

v, m = np.array([1., 3, 2, 2.6, 1.4]), np.array([True, True, False, False, False])
assert np.allclose(stretched(v, m), [1, 3, 2, 3, 1])

assert list(WORDS) == ["scary", "tense", "funny", "romantic", "violent", "action-packed", "slow-burning", "true to life",
                       "about growing up", "full of schemes", "satirical", "gory", "sad", "epic", "warm"]


def made(films):
    """given_words on a made-up list. films: (genres, labels, {column: score}); the rest score 0, and quality 1.
    Films 0-9 are the hand films, all scoring 0 to 0.9 everywhere and given no word."""
    cols = {c for c, *_ in WORDS.values()} | {"bleak", "disturbing"}
    rows = [{"wikidata_id": f"Q{i}", "quality": "-5", **{c: str(i / 10) for c in cols}} for i in range(10)]
    known = {}
    for i, (genres, labels, scores) in enumerate(films, 10):
        rows.append({"wikidata_id": f"Q{i}", "quality": "1", **{c: "0" for c in cols},
                     **{c: str(v) for c, v in scores.items()}})
        known[f"Q{i}"] = {"genres": genres, "labels": labels}
    hand = [{"i": i, "w": []} for i in range(10)]
    got = given_words(rows, np.ones(len(rows), bool), hand, known)
    assert set(got) == set(WORDS) and all(len(v) == len(rows) for v in got.values())
    return {w: v[10:].tolist() for w, v in got.items()}


# no Comedy, no "funny"; the weakest 35% of those that pass are left out; strength 3 from the median of the rest
got = made([(["Comedy"], [], {"funny": x}) for x in (2, 3, 4, 5, 6)] + [(["Drama"], [], {"funny": 9})])
assert got["funny"] == [0, 0, 2, 3, 3, 0]
# a film must beat the 90th percentile of the hand films we didn't give the word (0.8 here), not tie it
assert made([(["Action"], [], {"fast": x}) for x in (.8, .81, 2)])["action-packed"] == [0, 2, 3]
# a film that is no better than average doesn't move the median
assert made([(["Action"], [], {"fast": 2}), (["Action"], [], {"fast": 3}), (["Action"], [], {"fast": 9, "quality": -9})]
            )["action-packed"] == [2, 3, 3]
# a barred genre, and a word that Wikidata's label must say outright
assert made([(["Horror", "Comedy"], [], {"scary": 5}), (["Horror"], [], {"scary": 5})])["scary"] == [0, 3]
assert made([([], ["drama film"], {"true_story": 5}), ([], ["biographical film"], {"true_story": 5})])["true to life"] == [0, 3]
assert made([([], ["satirical film"], {"political": -20})])["satirical"] == [3], "no bar at all for satirical"
# warm also needs below-zero bleak and disturbing, and no Horror, Crime, Thriller or Action
calm = {"warm": 5, "bleak": -1, "disturbing": -1}
assert made([(["Drama"], [], calm), (["Drama"], [], {**calm, "bleak": 0}), (["Drama"], [], {**calm, "disturbing": 1}),
             (["Drama", "Crime"], [], calm), (["Romance"], [], calm)])["warm"] == [3, 0, 0, 0, 0]

# film-tone's 0.75 sits at the engine's 0.75, its average film at 0.6, all kept inside 0.2 to 1
assert np.allclose(app_quality(np.array([0., .75, -1, 9, -9])), [.6, .75, .4, 1, .2])

# the smallest numbered series of 2 to 10 films; a place in anything bigger is ignored
assert series_of([("Avengers", 4, 4), ("Marvel Cinematic Universe", 22, 35)], False) == ("Avengers", 4)
assert series_of([("BBC's 100 Greatest Films of the 21st Century", 87, 100)], False) is None
assert series_of([], True) == "unknown"          # Aliens follows Alien, and has no number
assert series_of([("Toy Story", 1, 5)], False) == ("Toy Story", 1)
assert series_of([("James Bond", 3, 27)], True) == "unknown"
assert series_of([("Alien", None, 6)], False) is None
assert series_of([("Alone", 1, 1)], False) is None

assert genres_of(["romantic comedy"]) == ["Comedy", "Romance"]
assert genres_of(["film noir"]) == ["Crime"]
assert genres_of(["action thriller"]) == ["Thriller", "Action"]
assert genres_of(["comedy drama", "crime thriller"]) == ["Thriller", "Comedy", "Crime"], "three at most, the most telling"
assert genres_of(["crime film", "heist film", "drama film", "comedy film", "horror film"]) == ["Horror", "Comedy", "Crime"]
assert genres_of(["action thriller", "neo-noir", "crime film", "thriller film", "action film"]) == ["Thriller", "Action", "Crime"]
assert genres_of(["neo-noir", "thriller film", "crime film", "action film"]) == ["Thriller", "Action", "Crime"], "John Wick 2 keeps Action"
assert genres_of(["live-action animated film"]) == ["Animation"], "live-action is not action"
assert genres_of(["comic book film", "bromance"]) == []
assert genres_of(["drama film", "comedy film", "crime film", "animated film"]) == ["Comedy", "Crime", "Animation"], \
    "a cartoon stays a cartoon, however many other labels outrank it"
assert genres_of(["war film"]) == ["Drama"] and genres_of(["war film", "comedy film"]) == ["Comedy"]
assert genres_of(["adventure film"]) == ["Action"] and genres_of(["adventure film", "fantasy film"]) == ["Fantasy"]
assert genres_of(["Western", "melodrama", "documentary film"]) == ["Drama"]
assert genres_of(["sport film"]) == ["Drama"] and genres_of(["pirate film"]) == ["Action"] and genres_of(["biopunk"]) == ["Sci-fi"]

# facts: a preferred id wins, two plain ones leave it empty, and a hand film's series wins and passes its key on
cache = {"series": {"Q1": {"name": "The Godfather", "films": 3}}, "films": {
    "Q10": {"imdb": [["tt1", "Normal"], ["tt2", "Preferred"]], "tmdb": [["5", "Normal"], ["6", "Normal"]],
            "genres": ["crime film"], "series": [["Q1", "1", "Normal"]], "follows": False, "minutes": [175], "article": "The Godfather"},
    "Q11": {"imdb": [["tt3", "Normal"], ["tt4", "Deprecated"]], "tmdb": [], "genres": [],
            "series": [["Q1", "2", "Normal"]], "follows": True, "minutes": [], "article": None},
    "Q12": {"imdb": [], "tmdb": [], "genres": [], "series": [["Q1", "2.5", "Normal"]], "follows": True, "minutes": [], "article": None}}}
f = facts(cache, {})
assert f["Q10"] == {"imdb": "tt2", "tmdb": None, "genres": ["Crime"], "labels": ["crime film"], "series": "The Godfather",
                    "number": 1, "article": "The Godfather", "minutes": 175}
assert f["Q11"]["imdb"] == "tt3" and f["Q12"]["series"] == "unknown" and f["Q12"]["number"] is None
f = facts(cache, {"Q10": ("godfather", 1)})
assert (f["Q10"]["series"], f["Q10"]["number"], f["Q11"]["series"], f["Q11"]["number"]) == ("godfather", 1, "godfather", 2)
# one of ours with no hand-written series takes Wikidata's place only if it is the first one there
assert (facts(cache, {"Q10": (None, None)})["Q10"]["series"], facts(cache, {"Q10": (None, None)})["Q10"]["number"]) == ("The Godfather", 1)
for later in ("Q11", "Q12"):   # number 2, and "unknown"
    f = facts(cache, {later: (None, None)})[later]
    assert (f["series"], f["number"]) == (None, None), later

assert twins([{"wikidata_id": a, "title": t, "year": y} for a, t, y in
              [("Q1", "Hero", "2002"), ("Q2", "hero!", "2002"), ("Q3", "Hero", "1992"), ("Q4", "\u82f1\u96c4", "2002")]]) == [["Q1", "Q2"]]


# a film that follows another only in a list (a ranking, a studio's output) does not follow it; in a series it does
listed = {"series": {"Q1": {"name": "BBC's 100 Greatest Films of the 21st Century", "films": 100},
                     "Q2": {"name": "list of Pixar films", "films": 28}, "Q3": {"name": "Friday the 13th", "films": 13}}, "films": {
    f"Q{i}0": {"imdb": [], "tmdb": [], "genres": [], "series": [[s, "9", "Normal"]], "follows": False, "after_in": [s],
               "minutes": [], "article": None} for i, s in enumerate(["Q1", "Q2", "Q3"], 1)}}
assert [f["series"] for f in facts(listed, {}).values()] == [None, None, "unknown"]
# nor is such a list ever the series, however short, and an era of a studio is a list too
era = {"series": {"Q1": {"name": "Disney Renaissance", "films": 10}}, "films": {"Q10": {
    "imdb": [], "tmdb": [], "genres": ["comedy film"], "types": ["animated feature film", "silent film"],
    "series": [["Q1", "2", "Normal"]], "follows": False, "after_in": [], "minutes": [], "article": None}}}
assert facts(era, {})["Q10"]["series"] is None
assert facts(era, {})["Q10"]["genres"] == ["Comedy", "Animation"], "what kind of film it is can say it is animated"

# a running time over 1000 is in seconds; one not known stays unknown
timed = lambda *m: facts({"series": {}, "films": {"Q10": {"imdb": [], "tmdb": [], "genres": [], "series": [], "follows": False,
                                                          "minutes": list(m), "article": None}}}, {})["Q10"]["minutes"]
assert timed(10809) == 180 and timed(9691, 170) == 162 and timed(600) == 600 and timed(1000) == 1000 and timed() is None


class Fake:
    """Stands in for Wikimedia. Times out on more than two ids at once."""
    def __init__(self): self.sizes = []
    def ask(self, url, kind, form, **_):
        q = form["query"]
        ids = q.split("{", 2)[2].split("}")[0].split()
        self.sizes.append(len(ids))
        if len(ids) > 2:
            return 500, None
        v = lambda x: {"value": x}
        item = lambda i: v("http://www.wikidata.org/entity/" + i[3:])
        if "COUNT" in q:
            rows = [{"series": item(i), "n": v("3")} for i in ids]
        elif "P345" in q:
            rows = [{"item": item(i), "kind": v("imdb"), "value": v("tt" + i[4:]), "rank": v("x#NormalRank")} for i in ids]
        elif "P136" in q:
            rows = [{"item": item(i), "label": v("drama film")} for i in ids]
        elif "wdt:P31 " in q:
            rows = [{"item": item(i), "label": v("film")} for i in ids]
        else:
            rows = [{"item": item(i), "kind": v("series"), "series": v("x/Q9"), "label": v("Nine"), "n": v("1"), "rank": v("x#NormalRank")} for i in ids]
        return 200, {"results": {"bindings": rows}}


path = pathlib.Path(tempfile.mkdtemp()) / "wikidata.json"
fake = Fake()
got = fetch(fake, ["Q1", "Q2", "Q3", "Q4", "Q5"], path, batch=5)
assert facts(got, {})["Q5"] == {"imdb": "tt5", "tmdb": None, "genres": ["Drama"], "labels": ["drama film", "film"],
                                "series": "Nine", "number": 1,
                                "article": None, "minutes": None}
assert max(fake.sizes) == 5 and got["series"] == {"Q9": {"name": "Nine", "films": 3}}
fake.sizes = []
assert fetch(fake, ["Q1", "Q2", "Q3", "Q4", "Q5"], path, batch=5) == got and fake.sizes == [], "a rerun asks for nothing"
# ---- who is gathered: ids, a genre, a known place, good enough, and at least one word
def film(i, quality="1", basis="measured", funny="5"):
    cols = {c for c, *_ in WORDS.values()} | {"bleak", "disturbing"}
    return {"wikidata_id": f"Q{i}", "title": f"F{i}", "year": "2000", "basis": basis, "quality": quality,
            **{c: "0" for c in cols}, "funny": funny}


def known_as(**change):
    return {"imdb": "tt1", "tmdb": "7", "genres": ["Comedy"], "labels": [], "series": None, "article": "A film", **change}


rows = [film(i, "-5", funny=str(i / 10)) for i in range(10)]          # the hand films: none has "funny"
cases = [("fine", {}, {}), ("no imdb", {"imdb": None}, {}), ("no tmdb", {"tmdb": None}, {}), ("no genre", {"genres": []}, {}),
         ("place unknown", {"series": "unknown"}, {}), ("poor", {}, {"quality": "-9"}), ("no word", {"genres": ["Drama"]}, {}),
         ("guessed, under the mark", {}, {"quality": ".7", "basis": "estimated"}),
         ("guessed, over it", {}, {"quality": ".8", "basis": "estimated"}), ("ours, with no word", {"genres": ["Drama"]}, {})]
rows += [film(10 + n, **row) for n, (_, _, row) in enumerate(cases)]
known = {f"Q{10 + n}": known_as(**facts_) for n, (_, facts_, _) in enumerate(cases)}
hand = [{"i": i, "w": [], "k": 1} for i in range(10)] + [{"i": 19, "w": [], "k": .8}]
got = wanted(rows, np.array([r["basis"] == "measured" for r in rows]), known, hand)
# estimates are stretched around their own average, .75, so .7 falls to .67 and .8 rises to .83
assert [cases[f["i"] - 10][0] for f in got if f["i"] >= 10] == ["fine", "guessed, over it", "ours, with no word"]
assert [f["ours"] for f in got if f["i"] >= 10] == [False, False, True]
assert got[-1] == {"i": 19, "id": "Q19", "title": "F19", "year": 2000, "imdb": "tt1", "tmdb": "7", "article": "A film",
                   "ours": True, "k": .8}

# ---- the year of views is fixed, so a run tomorrow asks nothing again
assert len(MONTHS) == 12 and MONTHS[::11] == ["2025-12", "2026-11"] and MONTHS == sorted(set(MONTHS))

# ---- fame: our best known films' middle at 0.95, the 10th percentile of all at 0.2, on a log scale
months = MONTHS
steady = lambda n: {m: n for m in months}
films = [{"id": f"Q{i}", "article": f"Film {i}", "ours": i == 10, "k": 1 if i == 10 else None} for i in range(11)]
views = {f"Film_{i}": steady(10 ** (i / 2) - 1) for i in range(11)}
f = fame(films, views, months)
assert abs(f["Q10"] - .95) < 1e-9 and abs(f["Q1"] - .2) < 1e-9 and f["Q0"] == .2
assert abs(f["Q5"] - (.2 + .75 * 4 / 9)) < 1e-9
huge = {**views, "Film_5": {**views["Film_5"], months[3]: 10 ** 9}}
assert fame(films, huge, months) == f, "one huge month doesn't raise fame"
assert fame(films + [{"id": "Q99", "article": None, "ours": False, "k": None}], views, months)["Q99"] == .2
# months before a film's first views don't count against it; months after it without a count do
new = {**views, "Film_5": {months[-1]: 10 ** 9}}
assert fame(films, new, months)["Q5"] == 1, "one month old: that month"
recent = {**views, "Film_5": {m: views["Film_5"][m] for m in months[-4:]}}
assert fame(films, recent, months) == f, "released during the year"
gone = {**views, "Film_5": {months[0]: 10 ** 9}}
assert fame(films, gone, months)["Q5"] == .2, "a month with no count is a month with no views"
assert fame(films, {**views, "Film_5": {}}, months)["Q5"] == .2

# ---- a renamed article: its earlier views sit under the old name
assert jumped({months[-1]: 50}, months) and jumped({**steady(100), months[-1]: 5000}, months)
assert jumped({m: 40000 if i >= 6 else 160 for i, m in enumerate(months)}, months), "renamed halfway through"
assert not jumped(steady(100), months) and not jumped({}, months)
names = old_names_of({"article": "Starman (1984 film)", "title": "Starman", "year": 1984})
assert {"Starman", "Starman_(film)", "Starman_(1983_film)"} <= set(names) and "Starman_(1984_film)" not in names


class Wiki:
    """Stands in for Wikipedia: "Starman (film)" was moved to the new name in the window's third month."""
    def __init__(self): self.asked = []
    def ask(self, url, kind, form=None, **_):
        self.asked.append(form["letitle"] if form else url)
        if form:
            moved = [{"timestamp": months[2] + "-09T00:00:00Z", "params": {"target_title": "Starman (1984 film)"}}]
            return 200, {"query": {"logevents": moved if form["letitle"] == "Starman_(film)" else []}}
        return 200, {"items": [{"timestamp": m.replace("-", "") + "0100", "views": 700} for m in months[:5]]}


film_extras.FILMS = pathlib.Path(tempfile.mkdtemp())
starman = {"id": "Q1", "article": "Starman (1984 film)", "title": "Starman", "year": 1984}
film_extras.views_path(months).write_text(
    '{"title": "Starman_(1984_film)", "status": 200, "views": {"%s": 40, "%s": 9000}}\n' % (months[2], months[3]), encoding="utf-8")
wiki = Wiki()
collect_old([starman], months, wiki)
got = saved_counts(months)["Starman_(1984_film)"]
assert got == {months[0]: 700, months[1]: 700, months[2]: 740, months[3]: 9000}, "old views count up to the move's month"
wiki.asked = []
collect_old([starman], months, wiki)
assert wiki.asked == [], "a rerun asks for nothing"

# ---- pictures: by TMDB id only, and a score needs 100 votes
row = lambda i, path, avg, votes, title="Hero", date="2002-01-01": [i, path, avg, votes, title, date]
assert slim([{"row": {"id": 1, "poster_path": "/a.jpg", "vote_average": 7, "vote_count": 3, "title": "T",
                      "release_date": "2000-01-01", "averageRating": 9, "numVotes": 9}}]) == [row(1, "/a.jpg", 7, 3, "T", "2000-01-01")]
asked = [{"id": f"Q{i}", "tmdb": str(i), "title": "Hero", "year": 2002} for i in range(1, 8)]
cache = {"main": {"0": [row(1, "/one.jpg", 7.25, 99), row(2, "/two.jpg", 7.86, 100), row(3, None, 6, 500),
                        row(4, "/wrong.jpg", 8, 500, "Another", "1990-05-05"), row(6, "/gone.jpg", 8, 500),
                        row(7, "/renamed.jpg", 8, 500, "Ying xiong", "2003-01-01")]},
         "extra": {"0": [row(1, "/older.jpg", 6, 800), row(3, "/three.jpg", 5, 20), row(5, "/five.jpg", 8.04, 300, "Hero", "")]},
         "filtered": [], "images": {p: p != "/gone.jpg" for p in ["/one.jpg", "/two.jpg", "/three.jpg", "/five.jpg",
                                                                  "/gone.jpg", "/renamed.jpg", "/wrong.jpg"]}}
assert pictures(asked, cache) == {"1": ("/one.jpg", 6), "2": ("/two.jpg", 7.9), "3": ("/three.jpg", 6),
                                  "5": ("/five.jpg", 8.0), "7": ("/renamed.jpg", 8)}
assert pictures(asked[:1], {**cache, "extra": {}})["1"] == ("/one.jpg", None), "99 votes: a poster and no score"
# ---- the list: who may be suggested, the first rule missed in the design's order
def candidate(**change):
    return {"imdb": "tt1", "tmdb": "7", "genres": ["Drama"], "series": None, "number": None, "earlier": True,
            "poster": "/a.jpg", "words": ["sad", "warm"], "quality": .3, "measured": True, "average": .13, "fame": .2, **change}


assert may_suggest(candidate()) is None, "a little-known film that passes the rest"
assert may_suggest(candidate(words=["sad"], quality=.75)) is None
assert may_suggest(candidate(quality=.75, measured=False)) is None
assert may_suggest(candidate(minutes=360)) is None and may_suggest(candidate(minutes=None)) is None, "six hours, or unknown"
assert may_suggest(candidate(minutes=361, poster=None)) == "too long for one evening"
assert may_suggest(candidate(minutes=607, genres=[])) == "no genre", "the genre rule comes first"
for why, change in [("no IMDb id", {"imdb": None}), ("no TMDB id", {"tmdb": None}), ("no genre", {"genres": []}),
                    ("order in series unknown", {"series": "unknown"}),
                    ("an earlier film of the series is missing", {"series": "Alien", "number": 3, "earlier": False}),
                    ("no poster", {"poster": None}), ("too few feel words", {"words": ["sad"], "quality": .74}),
                    ("too few feel words", {"words": [], "quality": 2}), ("quality", {"quality": .13}),
                    ("quality", {"quality": .5, "measured": False})]:
    assert may_suggest(candidate(**change)) == why, (why, change)
assert may_suggest(candidate(imdb=None, poster=None)) == "no IMDb id", "the first rule missed"
assert earlier_present("Alien", 3, {("Alien", 1), ("Alien", 2)}) and not earlier_present("Alien", 3, {("Alien", 2)})
assert earlier_present(None, None, set()) and earlier_present("Alien", 1, set())

# twins: one name and year as the app reads them; the best known stays
row = lambda t, y, views, measured, quality, ours=False: {"t": t, "y": y, "views": views, "measured": measured,
                                                          "quality": quality, "ours": ours}
some = [row("Dracula", 1931, None, True, 0), row("Dracula!", 1931, 900, False, -1), row("Dracula", 1958, None, True, 0),
        row("Fast & Furious", 2009, None, False, 3), row("Fast and Furious", 2009, None, True, 0),
        row("Hero", 2002, None, True, 0), row("H\u00e9ro", 2002, None, True, 1),
        row("Se7en", 1995, None, False, 0, True), row("Se7en", 1995, 10 ** 6, True, 2)]
kept, left = without_twins(some)
assert kept == [some[i] for i in (1, 2, 4, 6, 7)] and left == [some[i] for i in (0, 3, 5, 8)], "ours always stays"

# a saved title is its name and year: none may vanish or change film
old = [("Heat", "1995", "tt1"), ("Ran", "1985", "tt2")]
assert check_keys(old, old + [("Up", "2009", "tt3")]) is None


def refused(what, *args):
    try:
        what(*args)
    except SystemExit as e:
        return str(e)
    raise AssertionError(f"{what.__name__} did not refuse")


assert "Ran (1985)" in refused(check_keys, old, old[:1])
assert "tt9" in refused(check_keys, old, [("Heat", "1995", "tt9"), old[1]])
# web/next/films.js gives each title 32 bits; two films must not share them. These two names do collide.
check_codes([("Heat", 1995), ("Ran", 1985)])
assert "abxfrw (2000)" in refused(check_codes, [("abxfrw", 2000), ("axkexa", 2000)])
good = "Heat|1995|tt1|25|40|75|0312|alien:2|/a.jpg|7.8"
check_lines([good, "Teacher|1960|tt2||||||" + "|"])
for bad in ["A|B" + good, good.replace("Heat", ""), good.replace("1995", "95"), good.replace("|75|", "|101|"),
            good.replace("0312", "031"), good.replace("alien:2", "alien"), good + "|", good + "\n"]:
    refused(check_lines, [bad])

# a guessed film's quality is written on the stretched scale, past 100 if it goes there, and marked ~. The app reads
# back the mark it passes by (q, as before) and the model's own narrower number (r), to within a point
mid = -.2                                                  # film-tone's average estimated film
raws = [.1, .4, .9, 1.2, 1.4, -.1]
made_film = lambda t, raw, measured: {"t": t, "y": 2000, "imdb": "tt1", "genres": ["Drama"], "why": None, "ours": False,
                                      "fame": .5, "poster": "/a.jpg", "score": None, "series": None, "number": None,
                                      "words": [("sad", 3)], "measured": measured,
                                      "quality": raw if measured else mid + (raw - mid) / SPREAD}
some = [made_film(f"Guess {i}", r, False) for i, r in enumerate(raws)] + [made_film("Known", 2.5, True)]
text = [line(f) for f in some]
check_lines(text)
assert all(l.split("|")[5].endswith("~") for l in text[:-1]) and text[-1].split("|")[5] == "100"
assert max(int(l.split("|")[5].rstrip("~")) for l in text[:-1]) > 100
assert line({**some[0], "why": "quality"}).split("|")[5] == ""
page = pathlib.Path(tempfile.mkdtemp()) / "list.js"
page.write_text(script(some, np.zeros((len(some), 40), np.int8), mid), encoding="utf-8")
read = json.loads(subprocess.run(
    ["node", "-e", "const C=require(process.argv[1]),m=require(process.argv[2]);"
     "console.log(JSON.stringify(C.unpackMore(m,[]).films.map(f=>[f.q,f.r??null])))",
     str(ROOT / "web" / "load-catalog.js"), str(page)], capture_output=True, text=True, check=True).stdout)
for raw, (q, r) in zip(raws, read[:-1]):
    assert abs(q - app_quality(np.float64(mid + (raw - mid) / SPREAD))) <= .005, (raw, q)
    assert abs(r - app_quality(np.float64(raw))) <= .01, (raw, r)
assert read[-1] == [1, None]
assert len({r for _, r in read[:-1]}) == len(raws), "the best guesses are not all tied"
print("films ok")
