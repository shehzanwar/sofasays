"""python tests/test_liked_together.py   Checks the offline test on a tiny made-up dataset."""
import pathlib, sys
import numpy as np
ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "pipeline" / "experiments"))
import liked_together as lt

cut = lt.stamp("2019-01-01")
before, soon, later = cut - 86400, cut + 10 * 86400, cut + 40 * 86400

# the split: person 1 qualifies; 2 has only 4 earlier likes; 3 comes back too soon
rows = [(1, f, 8, before) for f in range(1, 6)] + [(1, 6, 8, later), (1, 7, 4, later)]
rows += [(2, f, 8, before) for f in range(1, 5)] + [(2, 6, 8, later)]
rows += [(3, f, 8, before) for f in range(1, 6)] + [(3, 6, 8, soon)]
u, m, r, t = (np.array(x) for x in zip(*rows))
test, train = lt.split(u, r, t, cut)
assert list(test) == [1], test
assert not np.isin(u[train], test).any() and t[train].max() < cut
assert lt.half_of(12) == lt.half_of(12) and {lt.half_of(i) for i in range(50)} == {0, 1}

# nothing from a test person or from after the cut reaches the training data
table = np.ones((8, 1), bool)
D = lt.prepare(u, m, r, t, table, ["Drama"], cut, min_ratings=1)
assert D["X"].shape[0] == 2 and D["train_rows"] == 9, "only people 2 and 3, only before the cut"
assert 6 not in D["items"] and D["counts"]["ratings", 0].sum() == 9
person = D["people"][0]
assert list(D["items"][person["loved"]]) == [] and person["n_likes"] == 5, "film 6 has no training rating, so it is no candidate"
assert len(D["items"][person["seen"]]) == 5
more = (np.append(u, 2), np.append(m, 6), np.append(r, 10), np.append(t, later))
again = lt.prepare(*more, table, ["Drama"], cut, min_ratings=1)
assert again["train_rows"] == 9 and again["X"].nnz == D["X"].nnz, "a later rating must change nothing"
assert lt.prepare(u, m, r, t, table, ["Drama"], cut, min_ratings=1, leak=True)["X"].shape[0] == 3

# hit@3 by hand: two rounds over five films
items = np.array([10, 11, 12, 13, 14])
block = dict(items=items, rows=np.array([0, 0]), open=np.array([[1, 1, 1, 1, 1], [0, 1, 1, 1, 1]], bool),
             loved=np.array([[0, 0, 1, 0, 0], [0, 0, 0, 0, 1]], bool))
score = np.array([5, 4, 3, 2, 1], float)
picks = lt.picks_of([block], lambda j, b: score)
assert picks.tolist() == [[10, 11, 12], [11, 12, 13]]
assert lt.hits([block], picks).any(1).tolist() == [True, False]
assert lt.hits([block], picks)[:, 0].tolist() == [False, False]
assert lt.person_mean(np.array([1., 0., 1.]), np.array([0, 0, 1]), 2) == 0.75, "average within a person, then across"
few = dict(block, open=np.array([[1, 0, 0, 0, 0]] * 2, bool))
assert lt.picks_of([few], lambda j, b: score).tolist() == [[10, -1, -1]] * 2

# the shortened list: strongest by size, sign kept, then one byte per weight
W = np.array([[0, .5, -.9, .1], [.2, 0, .3, -.4], [1, -1.5, 0, 2], [0, 0, 0, 0]], np.float32)
S = lt.keep_strongest(W, 2)
assert np.allclose(S[:3], [[0, .5, -.9, 0], [0, 0, .3, -.4], [0, -1.5, 0, 2]]) and not S[3].any()
B = lt.to_bytes(S)
assert np.abs(B - S).max() <= np.abs(S).max() / 254 + 1e-6 and (np.sign(B) == np.sign(S)).all()
assert lt.shipped_bytes(1000, 100) == 304_000

# EASE against its own formula
G = np.array([[4, 2, 1], [2, 5, 0], [1, 0, 3]], np.float32)
P = np.linalg.inv(G + 2 * np.eye(3))
want = -P / np.diag(P)
np.fill_diagonal(want, 0)
assert np.allclose(lt.ease_weights(G, 2), want, atol=1e-5)
print("liked-together ok")
