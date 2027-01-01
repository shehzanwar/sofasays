"""python tests/test_wikipedia_popularity.py   Checks the Wikipedia views test on tiny invented data."""
import json, pathlib, sys, tempfile
ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "pipeline" / "experiments"))
import wikipedia_popularity as wp
import liked_together as lt
import numpy as np

tmp = tempfile.TemporaryDirectory()
n_folders = 0


def folder(articles, views, renamed=()):
    """articles: {movie: title}; views: {title: {month: n}}; renamed: [(old, current, {month: n})]."""
    global n_folders
    n_folders += 1
    out = pathlib.Path(tmp.name) / str(n_folders)
    out.mkdir()
    (out / "articles.csv").write_text("movieId,imdb,wikidata,title,language\n" +
                                      "".join(f"{m},,Q{m},{t},en\n" for m, t in articles.items()), encoding="utf-8")
    rows = [dict(title=t, status=200, views=v) for t, v in views.items()]
    old = [dict(title=t, current=c, status=200, views=v) for t, c, v in renamed]
    for name, lines in (("views.jsonl", rows), ("views-renamed.jsonl", old)):
        (out / name).write_text("".join(json.dumps(x) + "\n" for x in lines), encoding="utf-8")
    return out


def month(i, start="2015-07"):
    return str(np.datetime64(start) + i)


# ---- nothing on or after the cut gets through
every = {month(i): 1000 + i for i in range(len(wp.MONTHS))}
f = folder({1: "A"}, {"A": every}, [("Old A", "A", every)])
for cut, last in (("2019-01-01", "2018-12"), ("2019-03-15", "2019-02"), ("2019-03-31", "2019-02"), ("2019-04-01", "2019-03")):
    w = wp.views_before(cut, folder=f)
    assert str(w["months"][-1]) == last and w["V"].shape[1] == len(w["months"]) == w["extra"].shape[1], (cut, w["months"][-1])
    n = len(w["months"])
    assert w["V"][0].tolist() == [2 * (1000 + i) for i in range(n)], "a later month's number got in"
assert wp.views_before("2015-07-31", folder=f)["V"].shape[1] == 0

# ---- old names are added month by month, and can be left out
f = folder({1: "A", 2: "B"}, {"A": {"2018-11": 5, "2018-12": 7}, "B": {"2018-12": 1}},
           [("A1", "A", {"2018-10": 2, "2018-11": 3}), ("A2", "A", {"2018-11": 4}), ("A1", "A", {"2018-10": 2, "2018-11": 3}),
            ("B", "B", {"2018-12": 100})])
assert wp.views_before("2019-01-01", folder=f)["V"][:, -3:].tolist() == [[2, 12, 7], [0, 0, 1]], "old names added once"
assert wp.views_before("2019-01-01", False, folder=f)["V"][:, -3:].tolist() == [[0, 5, 7], [0, 0, 1]]

# ---- each way of adding up, by hand
V = np.array([[9., 2, 4, 6, 40],    # full window: 2 4 6 40
              [0., 0, 0, 3, 5],     # new: first views in the second-last month
              [0., 0, 0, 0, 8],     # brand new: one month
              [6., 0, 0, 0, 0],     # old, nothing in the window
              [0., 0, 0, 0, 0]])    # never
want = dict(total=[13, 4, 8, 0, 0],            # per month: 52/4, 8/2, 8/1
            middle=[5, 4, 8, 0, 0],            # middle of 2 4 6 40 is 5
            capped=[6.75, 4, 8, 0, 0],         # 40 cut to 3 x 5 = 15, so (2+4+6+15)/4
            no_top=[4, 3, 8, 0, 0])            # without 40: 12/3; without 5: 3/1; one month is kept
for method, values in want.items():
    assert np.allclose(wp.scores(V, 4, method), values), (method, wp.scores(V, 4, method))
assert np.allclose(wp.scores(V, 0, "total"), [61 / 5, 4, 8, 6 / 5, 0]), "all months"
assert np.allclose(wp.scores(V, 24, "total"), wp.scores(V, 0, "total")), "a window longer than the data"
# one and two months: the rules that are the same are counted once
for method in wp.METHODS:
    assert np.allclose(wp.scores(V, 1, method), V[:, -1])
assert np.allclose(wp.scores(V, 2, "middle"), wp.scores(V, 2, "total")) and np.allclose(wp.scores(V, 2, "capped"), wp.scores(V, 2, "total"))
assert not np.allclose(wp.scores(V, 2, "no_top"), wp.scores(V, 2, "total"))
assert len(wp.cells()) == 21 and len(wp.cells((1, 2, 3))) == 7 and (1, "total") in wp.cells() and (1, "no_top") not in wp.cells()

# ---- a spike: the total is fooled, the other three are not
steady, spiky = [50.] * 12, [10.] * 11 + [900.]
pair = np.array([steady, spiky])
assert wp.scores(pair, 12, "total")[1] > wp.scores(pair, 12, "total")[0]
for method in ("middle", "capped", "no_top"):
    s = wp.scores(pair, 12, method)
    assert s[0] > s[1], (method, s)

# ---- a new film is judged on the months it has had
new = np.array([[100.] * 12, [0.] * 9 + [120.] * 3])
for method in wp.METHODS:
    s = wp.scores(new, 12, method)
    assert np.allclose(s, [100, 120]), (method, s)

# ---- no article, or no views before the cut, comes last, in a fixed order that ignores everything else
items = np.array([1, 2, 3, 4, 5])
f = folder({1: "A", 2: "", 3: "C", 4: ""}, {"A": {"2018-12": 1}, "C": {"2019-06": 999}})
x = wp.films("2019-01-01", items, folder=f)
assert x["article"].tolist() == [True, False, True, False, False] and x["seen"].tolist() == [True, False, False, False, False]
assert x["listed"].tolist() == [True, True, True, True, False], "film 5 was never listed: no article"
value = wp.wiki_value(x, items, (12, "total"))
tie = wp.tie_order(items)
assert value[0] == value.max() and len(set(value)) == 5
assert np.argsort(-value[1:]).tolist() == np.argsort(tie[1:]).tolist()
assert (wp.ranked(np.array([0., 9, 9, 9, 9]), x["seen"], tie) == value).all()

# ---- the pass rule, on both sides of both limits
assert wp.passes(0.29, 1e-6) and wp.passes(0.32, 0.01)
assert not wp.passes(0.2899, 0.01), "below 29.0%"
assert not wp.passes(0.32, 0.0) and not wp.passes(0.32, -1e-6), "the range must be wholly above zero"

# ---- planted checks, through liked_together's own split and rounds
cut = lt.stamp("2019-01-01")
films_n = 30
rows = []
for film in range(1, films_n + 1):   # film j is liked by j training people in the last year
    rows += [(1000 + k, film, 8, cut - (30 + k) * 86400) for k in range(film)]
    rows += [(2000 + k, film, 8, cut - 900 * 86400) for k in range(films_n - film)]  # long ago: the other way round
for person in range(1, 61):
    rng = np.random.default_rng(person)
    mine = rng.permutation(films_n) + 1
    rows += [(person, int(x), 8, cut - 100 * 86400) for x in mine[:5]]
    rows += [(person, int(x), 8, cut + 60 * 86400) for x in mine[5:11]]
u, m, r, t = (np.array(x) for x in zip(*rows))
table = np.ones((films_n + 1, 1), bool)
table[0] = False
D = lt.prepare(u, m, r, t, table, ["Drama"], cut, min_ratings=1)
assert len(D["people"]) == 60 and D["N"] == films_n
F = np.random.default_rng(0).random((films_n, 4)).astype(np.float32)
blocks, _ = lt.make_rounds(D, F / np.linalg.norm(F, axis=1, keepdims=True))
likes = D["counts"]["likes", 1]
assert len(set(likes)) == films_n, "no ties, so the two lists can be compared exactly"

popular = dict(kind="likes", window=1, shape="log", m=10, w=0.0)
movielens = lt.simple_picks(D, blocks, {"popular": popular}, "popular")
titles = {int(film): f"F{film}" for film in D["items"]}
planted = {f"F{film}": {month(i, "2018-01"): int(n) for i in range(12)} for film, n in zip(D["items"], likes)}


def wikipedia(views, cell, when="2019-01-01"):
    x = wp.films(when, D["items"], folder=folder(titles, views))
    return wp.listed(blocks, wp.wiki_value(x, D["items"], cell)), wp.scores(x["V"], *cell)


who = np.concatenate([b["rows"] for b in blocks])
for method in wp.METHODS:
    picks, _ = wikipedia(planted, (12, method))
    assert (picks == movielens).all(), f"views equal to last year's likes must give the popularity list ({method})"
    assert lt.person_mean(lt.hits(blocks, picks).any(1), who, 60) == lt.person_mean(lt.hits(blocks, movielens).any(1), who, 60)
T = lt.rounds_table(D, blocks)
assert np.allclose(lt.measure(T, picks)["hit3"], lt.measure(T, movielens)["hit3"])
assert wp.shared(picks, movielens) == 3

# views that spike only after the cut change nothing, for any window or method
later = {title: dict(v, **{month(i, "2019-01"): 10 ** 9 // (int(title[1:]) ** 3) for i in range(6)}) for title, v in planted.items()}
for cell in wp.cells():
    a, sa = wikipedia(planted, cell)
    b, sb = wikipedia(later, cell)
    assert (a == b).all() and (sa == sb).all(), f"a month after the cut changed something {cell}"
assert (wikipedia(later, (3, "total"), "2019-07-01")[0] != movielens).any(), "and the spike is real once the cut moves"

# limiting to some films keeps only their targets, and drops rounds left with none
keep = D["items"] <= 10
some = wp.restrict(blocks, keep)
assert 0 < sum(len(b["rows"]) for b in some) <= len(who)
for b in some:
    assert not b["loved"][:, ~keep[b["items"]]].any() and not b["open"][:, ~keep[b["items"]]].any() and b["loved"].any(1).all()

tmp.cleanup()
print("wikipedia-popularity ok")
