"""Does "people who liked these also liked" beat popular and well-rated films after one tap?

    python pipeline/experiments/liked_together.py                  # tune, final run, then the two other cuts
    python pipeline/experiments/liked_together.py --cut 2016-01-01 # one cut, with the settings chosen at 2019

Settings are chosen on the tuning half of the test people at the 2019 cut. Nothing else is tuned.
Slow steps are kept in raw/ml-32m/cache/. Delete that folder after changing how they are made.
"""
import os
for v in ("OPENBLAS_NUM_THREADS", "OMP_NUM_THREADS", "MKL_NUM_THREADS"):
    os.environ.setdefault(v, "4")  # two worker processes, four threads each

import argparse, hashlib, itertools, pathlib, pickle, time
from concurrent.futures import ProcessPoolExecutor
import numpy as np, pandas as pd
from scipy import sparse
from scipy.linalg import lapack
from scipy.sparse.linalg import svds

ROOT = pathlib.Path(__file__).resolve().parents[2]
RAW = ROOT / "raw" / "ml-32m"
CACHE = RAW / "cache"
DAY, LIKE, DISLIKE, SEED = 86400, 8, 5, 7          # ratings are stars times 2
MAIN_CUT, OTHER_CUTS = "2019-01-01", ("2016-01-01", "2021-01-01")
LEVELS = {"a": 0, "b": 3, "c": 20}                 # earlier likes known besides the 3 tapped posters
# Share of the simple list in a blend; 0 = alone. Fine steps near 1, because neighbour scores have long tails.
BLEND = (0, .05, .1, .2, .3, .4, .5, .6, .7, .8, .9, .93, .95, .97, .98, .99, .995)
GRIDS = {
    "knn": [dict(shrink=s, k=k) for s in (0, 10, 100, 300, 1000, 3000) for k in (20, 50, 200, 1000, 0)],  # k=0: all
    "ease": [dict(lam=l) for l in (25, 50, 100, 200, 400, 800, 1600, 3200, 6400)],
    "tags": [dict(k=k) for k in (20, 50, 200, 0)],
}
MS = (10, 50, 100, 250, 500, 1000, 2500, 10000, 25000, 100000)    # pull toward the mean, in ratings


def stamp(date):
    return int(np.datetime64(date, "s").astype(np.int64))


def cached(name, make):
    path = CACHE / (name + ".pkl")
    if path.exists():
        with open(path, "rb") as f:
            return pickle.load(f)
    value = make()
    CACHE.mkdir(parents=True, exist_ok=True)
    with open(path.with_suffix(".part"), "wb") as f:
        pickle.dump(value, f, protocol=4)
    path.with_suffix(".part").replace(path)
    return value


# ---------------------------------------------------------------- split and training data

def split(u, r, t, cut):
    """Test people (5+ likes before the cut, 1+ like 30+ days after it) and the rows anyone may train on."""
    like = r >= LIKE
    n = int(u.max()) + 1
    before = np.bincount(u[like & (t < cut)], minlength=n)
    later = np.bincount(u[like & (t >= cut + 30 * DAY)], minlength=n)
    test = (before >= 5) & (later >= 1)
    return np.flatnonzero(test), (t < cut) & ~test[u]


def half_of(user):
    return hashlib.md5(f"split:{user}".encode()).digest()[0] & 1  # 0 tuning, 1 final


def draw_genres(user, likes_per_genre):
    """Up to 3 genres, in proportion to earlier likes."""
    have = np.flatnonzero(likes_per_genre)
    if not len(have):
        return []
    p = likes_per_genre[have] / likes_per_genre[have].sum()
    return list(np.random.default_rng([SEED, int(user)]).choice(have, size=min(3, len(have)), replace=False, p=p))


def prepare(u, m, r, t, movie_genres, genre_names, cut, min_ratings=20, leak=False):
    """Everything later steps need. movie_genres is a bool table, movie id by genre."""
    test_ids, train = split(u, r, t, cut)
    is_test = np.zeros(int(u.max()) + 1, bool)
    is_test[test_ids] = True
    assert not is_test[u[train]].any(), "a test person is in training"
    assert t[train].max() < cut, "a rating after the cut is in training"
    n_all = np.bincount(m[train], minlength=len(movie_genres))
    items = np.flatnonzero(n_all >= min_ratings)
    index = np.full(len(movie_genres), -1)
    index[items] = np.arange(len(items))
    N = len(items)

    tu, ti, tr, tt = u[train], index[m[train]], r[train], t[train]
    keep = ti >= 0
    tu, ti, tr, tt = tu[keep], ti[keep], tr[keep], tt[keep]
    liked = tr >= LIKE
    counts = {}
    for years in (1, 2, 5, 0):
        recent = tt >= (cut - int(years * 365.25 * DAY) if years else 0)
        counts["ratings", years] = np.bincount(ti[recent], minlength=N)
        counts["likes", years] = np.bincount(ti[recent & liked], minlength=N)
    total_r = np.bincount(ti, weights=tr, minlength=N)

    if leak:  # only for the sanity check: test people's ratings, before and after the cut, go into training
        extra = is_test[u] & (r >= LIKE) & (index[m] >= 0)
        lu, li = np.concatenate([tu[liked], u[extra]]), np.concatenate([ti[liked], index[m[extra]]])
    else:
        lu, li = tu[liked], ti[liked]
    X = sparse.csr_matrix((np.ones(len(lu), np.float32), (np.unique(lu, return_inverse=True)[1], li)), shape=(len(np.unique(lu)), N))

    people = []
    mine = is_test[u]
    order = np.lexsort((m[mine], -t[mine], u[mine]))  # by person, newest first
    pu, pm, pr, pt = u[mine][order], m[mine][order], r[mine][order], t[mine][order]
    starts = np.searchsorted(pu, test_ids)
    ends = np.searchsorted(pu, test_ids, side="right")
    for user, a, b in zip(test_ids, starts, ends):
        mm, rr, when = pm[a:b], pr[a:b], pt[a:b]
        early, late = when < cut, when >= cut + 30 * DAY
        early_likes = mm[early & (rr >= LIKE)]
        cand = lambda x: index[x][index[x] >= 0]
        people.append(dict(user=int(user), half=half_of(user), n_likes=len(early_likes),
                           seen=cand(mm[early]), recent=cand(early_likes),
                           loved=cand(mm[late & (rr >= LIKE)]), disliked=cand(mm[late & (rr <= DISLIKE)]), rated=cand(mm[late]),
                           genres=draw_genres(user, movie_genres[early_likes].sum(0))))
    return dict(cut=cut, items=items, N=N, genre=movie_genres[items], genre_names=list(genre_names), counts=counts,
                total_r=total_r, prior=float(tr.mean()), X=X, people=people, train_rows=int(keep.sum()), train_latest=int(tt.max()))


# ---------------------------------------------------------------- the tap

def item_factors(X, dims=64):
    k = min(dims, min(X.shape) - 1)
    _, s, vt = svds(X, k=k, v0=np.ones(min(X.shape), np.float32))
    V = vt.T * s
    return (V / np.maximum(np.linalg.norm(V, axis=1, keepdims=True), 1e-9)).astype(np.float32)


def three_groups(F, pool, known):
    """k-means on the pool, as engine.js does it: several starts, keep the most even split."""
    P = F[pool]
    unit = lambda v: v / max(np.linalg.norm(v), 1e-9)
    best, even = None, -1
    for start in range(min(6, len(pool))):
        centres = [P[start]]
        while len(centres) < 3:
            centres.append(P[np.argmin(np.max(P @ np.array(centres).T, axis=1))])
        C = np.array(centres)
        for _ in range(8):
            own = np.argmax(P @ C.T, axis=1)
            C = np.array([unit(P[own == j].mean(0)) if (own == j).any() else C[j] for j in range(3)])
        small = np.bincount(own, minlength=3).min()
        if small > even:
            even, best = small, (C, own)
    C, own = best
    posters = []
    for j in range(3):
        members = np.flatnonzero(own == j)
        typical = P[members] @ C[j] + 0.5 * known[pool[members]]
        posters.append(pool[members[np.argsort(-typical, kind="stable")[:3]]])
    return C, posters


def make_rounds(D, F, pool_size=300):
    """One block of person-genre rounds per genre, the same for every method."""
    N, pop = D["N"], D["counts"]["ratings", 0]
    known = pd.Series(pop).rank(pct=True).to_numpy()
    blocks, left_out, total = [], 0, 0
    wanted = {}
    for p, person in enumerate(D["people"]):
        for g in person["genres"]:
            wanted.setdefault(int(g), []).append(p)
    for g, who in sorted(wanted.items()):
        items = np.flatnonzero(D["genre"][:, g])
        total += len(who)
        if len(items) < 9:
            left_out += len(who)
            continue
        pool = items[np.argsort(-pop[items], kind="stable")[:pool_size]]
        C, posters = three_groups(F, pool, known)
        nine = np.concatenate(posters)
        where = np.full(N, -1)
        where[items] = np.arange(len(items))
        rows = []
        for p in who:
            loved = D["people"][p]["loved"]
            if np.any((where[loved] >= 0) & ~np.isin(loved, nine)):
                rows.append(p)
            else:
                left_out += 1
        if not rows:
            continue
        R = len(rows)
        b = dict(genre=g, items=items, rows=np.array(rows), posters=posters, assign=np.argmax(F[items] @ C.T, axis=1),
                 top50=pool[:50], tap=np.zeros(R, int), random_tap=np.zeros(R, int))
        for name in ("open", "loved", "disliked", "rated"):
            b[name] = np.zeros((R, len(items)), bool)
        b["open"][:] = True
        for i, p in enumerate(rows):
            person = D["people"][p]
            gone = np.concatenate([person["seen"], nine])
            b["open"][i, where[gone][where[gone] >= 0]] = False
            for name in ("loved", "disliked", "rated"):
                at = where[person[name]]
                b[name][i, at[at >= 0]] = True
            if len(person["recent"]):
                b["tap"][i] = np.argmax(C @ F[person["recent"]].mean(0))
            b["random_tap"][i] = np.random.default_rng([SEED, 1, person["user"], g]).integers(3)
        for name in ("loved", "disliked", "rated"):
            b[name] &= b["open"]
        blocks.append(b)
    return blocks, dict(total=total, left_out=left_out)


def known_matrix(D, b, level, tap="tap"):
    """Rounds by films: 1 where the app knows the person likes the film."""
    rows, cols = [], []
    for i, p in enumerate(b["rows"]):
        three = b["posters"][b[tap][i]]
        recent = D["people"][p]["recent"]
        extra = recent[~np.isin(recent, three)][:LEVELS[level]]
        both = np.concatenate([three, extra])
        rows += [i] * len(both)
        cols += list(both)
    return sparse.csr_matrix((np.ones(len(rows), np.float32), (rows, cols)), shape=(len(b["rows"]), D["N"]))


# ---------------------------------------------------------------- film-to-film weights

def keep_strongest(W, k):
    """Keep each film's k strongest links by size, sign kept."""
    if not k or k >= W.shape[1]:
        return W
    out = np.zeros_like(W)
    for a in range(0, len(W), 1000):
        part = W[a:a + 1000]
        at = np.argpartition(-np.abs(part), k - 1, axis=1)[:, :k]
        np.put_along_axis(out[a:a + 1000], at, np.take_along_axis(part, at, axis=1), axis=1)
    return out


def to_bytes(W):
    """Round weights to one signed byte, with one scale per film."""
    scale = np.maximum(np.abs(W).max(axis=1, keepdims=True), 1e-12) / 127
    return (np.round(W / scale) * scale).astype(np.float32)


def shipped_bytes(n_films, k):
    return n_films * (k * 3 + 4)  # 2 bytes id + 1 byte weight per link, plus a 4-byte scale per film


def gram(X):
    N = X.shape[1]
    G = np.zeros((N, N), np.float32)
    XT = X.T.tocsr()
    for a in range(0, N, 1000):
        G[:, a:a + 1000] = (XT @ X[:, a:a + 1000]).toarray()
    return G


def knn_weights(G, shrink, k):
    n = np.sqrt(np.maximum(np.diag(G), 1))
    W = G / (np.outer(n, n).astype(np.float32) + np.float32(shrink))
    np.fill_diagonal(W, 0)
    return keep_strongest(W, k)


def ease_weights(G, lam):
    """EASE: B = -P / diag(P), P = inverse of (G + lam I)."""
    A = np.array(G, np.float32, order="F")
    A[np.diag_indices_from(A)] += lam
    c, info = lapack.spotrf(A, lower=0, clean=0, overwrite_a=1)
    assert info == 0
    P, info = lapack.spotri(c, lower=0, overwrite_c=1)
    assert info == 0
    for a in range(0, len(P), 1000):  # fill the lower half from the upper one
        for i in range(a, min(a + 1000, len(P))):
            P[i, :i] = P[:i, i]
    d = np.diag(P).copy()
    P /= -d
    np.fill_diagonal(P, 0)
    return np.ascontiguousarray(P)


def tag_weights(T, k):
    W = (T @ T.T).toarray().astype(np.float32)
    np.fill_diagonal(W, 0)
    return keep_strongest(W, k)


def tag_vectors(D, tags, test_users):
    """TF-IDF over tags written before the cut by people who are not test people."""
    t = tags[(tags.timestamp < D["cut"]) & ~tags.userId.isin(test_users) & tags.tag.notna()]
    assert t.timestamp.max() < D["cut"]
    index = pd.Series(np.arange(D["N"]), index=D["items"])
    t = t.assign(i=t.movieId.map(index), word=t.tag.str.strip().str.lower()).dropna(subset=["i"])
    n = t.groupby(["i", "word"]).size().reset_index(name="n")
    words, w = np.unique(n.word.to_numpy(str), return_inverse=True)
    df = np.bincount(w, minlength=len(words))
    val = np.log1p(n.n.to_numpy()) * np.log(n.i.nunique() / df[w])
    T = sparse.csr_matrix((val.astype(np.float32), (n.i.astype(int), w)), shape=(D["N"], len(words)))
    norm = np.sqrt(np.asarray(T.multiply(T).sum(1)).ravel())
    return sparse.diags(1 / np.maximum(norm, 1e-9)).astype(np.float32) @ T


# ---------------------------------------------------------------- scores, picks, hits

def zscore(a):
    a = a - a.mean(-1, keepdims=True)
    return a / np.maximum(a.std(-1, keepdims=True), 1e-9)


def top3(score, open_):
    """Column numbers of the best 3 open films in each row, best first. -1 where there are fewer."""
    s = np.where(open_, score, -np.inf).astype(np.float32)
    k = min(3, s.shape[1])
    at = np.argpartition(-s, k - 1, axis=1)[:, :k]
    v = np.take_along_axis(s, at, 1)
    order = np.argsort(-v, axis=1, kind="stable")
    at, v = np.take_along_axis(at, order, 1), np.take_along_axis(v, order, 1)
    return np.where(np.isfinite(v), at, -1)


def got(flags, at):
    return np.where(at >= 0, np.take_along_axis(flags, np.maximum(at, 0), 1), False)


def person_mean(values, who, n_people):
    """Average within a person, then across people."""
    n = np.bincount(who, minlength=n_people)
    return float((np.bincount(who, weights=values, minlength=n_people)[n > 0] / n[n > 0]).mean())


def simple_score(D, cfg):
    """Popularity and pulled-toward-the-mean rating, standardised later within the genre."""
    n = D["counts"][cfg["kind"], cfg["window"]]
    pop = np.log1p(n) if cfg["shape"] == "log" else pd.Series(n).rank(pct=True).to_numpy()
    all_n = D["counts"]["ratings", 0]
    rated = (D["total_r"] + cfg["m"] * D["prior"]) / (all_n + cfg["m"])
    return pop.astype(np.float32), rated.astype(np.float32)


def mix(parts, items, w):
    pop, rated = parts
    return ((1 - w) * zscore(pop[items]) + w * zscore(rated[items])).astype(np.float32)


def picks_of(blocks, block_score, open_of=None):
    """Film numbers of the three picks for every round, block after block."""
    out = []
    for j, b in enumerate(blocks):
        open_ = b["open"] if open_of is None else open_of(b)
        at = top3(np.broadcast_to(block_score(j, b), open_.shape), open_)
        out.append(np.where(at >= 0, b["items"][np.maximum(at, 0)], -1))
    return np.concatenate(out)


def in_tapped_group(tap="tap"):
    return lambda b: b["open"] & (b["assign"][None, :] == b[tap][:, None])


def hits(blocks, picks):
    out, a = [], 0
    for b in blocks:
        R = len(b["rows"])
        where = {f: i for i, f in enumerate(b["items"])}
        at = np.array([[where.get(f, -1) for f in row] for row in picks[a:a + R]])
        out.append(got(b["loved"], at))
        a += R
    return np.concatenate(out)


# ---------------------------------------------------------------- jobs run in worker processes

def load_ratings():
    z = np.load(RAW / "ratings.npz")
    return z["u"], z["m"], z["r"], z["t"]


def load_movies():
    movies = pd.read_csv(RAW / "movies.csv")
    names = sorted({g for row in movies.genres for g in row.split("|")} - {"(no genres listed)", "IMAX"})
    u_max = int(np.load(RAW / "ratings.npz")["m"].max())
    table = np.zeros((max(u_max, movies.movieId.max()) + 1, len(names)), bool)
    for mid, row in zip(movies.movieId, movies.genres):
        for g in row.split("|"):
            if g in names:
                table[mid, names.index(g)] = True
    return table, names


def setup(cut):
    """Training data, rounds, co-like counts and tag vectors for one cut."""
    def data():
        table, names = load_movies()
        return prepare(*load_ratings(), table, names, stamp(cut))

    def rest():
        D = load(cut, "data")
        F = item_factors(D["X"])
        blocks, stats = make_rounds(D, F)
        return dict(blocks=blocks, stats=stats)

    cached(f"{cut}-data", data)
    cached(f"{cut}-rounds", rest)
    if not (CACHE / f"{cut}-gram.npy").exists():
        np.save(CACHE / f"{cut}-gram.npy", gram(load(cut, "data")["X"]))

    def tags():
        D = load(cut, "data")
        t = pd.read_csv(RAW / "tags.csv", usecols=["userId", "movieId", "tag", "timestamp"])
        return tag_vectors(D, t, [p["user"] for p in D["people"]])

    cached(f"{cut}-tags", tags)


_loaded = {}


def load(cut, what):
    if (cut, what) not in _loaded:
        _loaded[cut, what] = cached(f"{cut}-{what}", lambda: None)
        assert _loaded[cut, what] is not None
    return _loaded[cut, what]


def data_for(cut, half):
    """The data and only those rounds whose person is in the given half."""
    D, R = load(cut, "data"), load(cut, "rounds")
    halves = np.array([p["half"] for p in D["people"]])
    blocks = []
    for b in R["blocks"]:
        keep = halves[b["rows"]] == half
        if keep.any():
            c = dict(b)
            for k in ("rows", "tap", "random_tap", "open", "loved", "disliked", "rated"):
                c[k] = b[k][keep]
            blocks.append(c)
    return D, blocks


def weights(cut, method, cfg):
    if method == "tags":
        return tag_weights(load(cut, "tags"), **cfg)
    G = np.load(CACHE / f"{cut}-gram.npy")
    return knn_weights(G, **cfg) if method == "knn" else ease_weights(G, **cfg)


def neighbour_scores(D, blocks, W, level, tap="tap"):
    for b in blocks:
        S = np.asarray(known_matrix(D, b, level, tap) @ W, np.float32)
        yield S[:, b["items"]], S


def blend_picks(D, blocks, scores, parts, w_simple, a):
    """a = share of the simple list. A trace of it always breaks ties."""
    def one(j, b):
        s = mix(parts, b["items"], w_simple)
        return (1 - a) * zscore(scores[j]) + (a + 1e-6) * s
    return picks_of(blocks, one)


def tune_job(cut, method, cfg, simple_cfg, extra=""):
    """hit@3 on the tuning half for one weight table, at every level and blend."""
    def run():
        D, blocks = data_for(cut, 0)
        W = weights(cut, method, cfg) if not extra else None
        if extra.startswith("cut"):  # a shortened list: keep k links, weights in one byte
            W = to_bytes(keep_strongest(weights(cut, method, cfg), int(extra[3:])))
        parts = simple_score(D, simple_cfg)
        who = np.concatenate([b["rows"] for b in blocks])
        out = {}
        for level in LEVELS:
            scores = [s for s, _ in neighbour_scores(D, blocks, W, level)]
            for a in BLEND:
                p = blend_picks(D, blocks, scores, parts, simple_cfg["w"], a)
                out[level, a] = person_mean(hits(blocks, p).any(1), who, len(D["people"]))
        return out

    tag = "-".join(f"{k}{v}" for k, v in cfg.items())
    base = "-".join(f"{v}" for v in simple_cfg.values())
    return cached(f"{cut}-tune-{method}-{tag}-{base}{extra}", run)


def tune_simple(cut):
    """Every mix of popularity and rating, over the whole genre and inside the tapped group."""
    def run():
        D, blocks = data_for(cut, 0)
        who = np.concatenate([b["rows"] for b in blocks])
        out = {"whole": {}, "group": {}}
        ws = sorted({i / 10 for i in range(11)} | {.02, .05, .15})
        for kind, window, shape, m in itertools.product(("ratings", "likes"), (1, 2, 5, 0), ("log", "rank"), MS):
            cfg = dict(kind=kind, window=window, shape=shape, m=m)
            parts = simple_score(D, cfg)
            for w in ws:
                for scope, open_of in (("whole", None), ("group", in_tapped_group())):
                    key = (kind, window, shape, m, w)
                    out[scope][key] = fast_hit(D, blocks, parts, w, open_of, who)
        return out

    return cached(f"{cut}-tune-simple", run)


def fast_hit(D, blocks, parts, w, open_of, who):
    """hit@3 for a list that is the same for everyone: walk down it until 3 open films are found."""
    res = []
    for b in blocks:
        order = np.argsort(-mix(parts, b["items"], w), kind="stable")
        open_ = b.get("group_open") if open_of else b["open"]
        if open_ is None:
            open_ = b["group_open"] = open_of(b)
        out = np.zeros(len(b["rows"]), bool)
        todo, width = np.arange(len(b["rows"])), 100
        while len(todo):
            cols = order[:width]
            sub = open_[np.ix_(todo, cols)]
            done = (sub.sum(1) >= 3) | (width >= len(order))
            first = sub & (np.cumsum(sub, 1, dtype=np.int16) <= 3)
            out[todo[done]] = (first[done] & b["loved"][np.ix_(todo[done], cols)]).any(1)
            todo, width = todo[~done], width * 8
        res.append(out)
    return person_mean(np.concatenate(res), who, len(D["people"]))


# ---------------------------------------------------------------- choosing settings

def choose(cut, pool):
    simple = tune_simple(cut)
    keys = ("kind", "window", "shape", "m", "w")
    best = lambda table, ok: dict(zip(keys, max((k for k in table if ok(k)), key=table.get)))
    S = dict(popular=best(simple["whole"], lambda k: k[4] == 0), rated=best(simple["whole"], lambda k: k[4] == 1),
             mix=best(simple["whole"], lambda k: True), group=best(simple["group"], lambda k: True))
    S["tune"] = {n: simple["group" if n == "group" else "whole"][tuple(S[n].values())] for n in ("popular", "rated", "mix", "group")}
    base = S["mix"]

    # one of each kind in turn, so the two workers rarely invert two big matrices at once
    order = [x for row in itertools.zip_longest(*[[(m, c) for c in GRIDS[m]] for m in ("ease", "knn", "tags")]) for x in row if x]
    jobs = [pool.submit(tune_job, cut, meth, cfg, base) for meth, cfg in order]
    done = [j.result() for j in jobs]
    for meth in GRIDS:
        for level in LEVELS:
            for label, blends in (("alone", (0,)), ("blend", BLEND[1:])):
                score, i, a = max((done[i][level, a], i, a) for i, (m, _) in enumerate(order) if m == meth for a in blends)
                S[meth, label, level] = dict(cfg=order[i][1], a=a, tune=score)
    short = {}
    for level in LEVELS:
        meth, label = max(((m, l) for m in ("knn", "ease") for l in ("alone", "blend")), key=lambda x: S[x[0], x[1], level]["tune"])
        S["best", level] = (meth, label)
        for k in (20, 50, 100):
            short[level, k] = pool.submit(tune_job, cut, meth, S[meth, label, level]["cfg"], base, f"cut{k}")
    for (level, k), job in short.items():
        res = job.result()
        a = max(BLEND[1:] if S["best", level][1] == "blend" else (0,), key=lambda a: res[level, a])
        S["short", level, k] = dict(a=a, tune=res[level, a])
    return S


# ---------------------------------------------------------------- the final run

def final_weights_job(cut, method, cfg, uses, simple_cfg, rated_m):
    """Picks on the final half for every use of one weight table."""
    def run():
        D, blocks = data_for(cut, 1)
        full = weights(cut, method, cfg)
        parts = simple_score(D, simple_cfg)
        out = {}
        for short in sorted({u[2] for u in uses}):
            W = to_bytes(keep_strongest(full, short)) if short else full
            for level in sorted({u[0] for u in uses if u[2] == short}):
                for tap in ("tap", "random_tap"):
                    pairs = list(neighbour_scores(D, blocks, W, level, tap))
                    scores = [s for s, _ in pairs]
                    for u in uses:
                        if u[0] != level or u[2] != short:
                            continue
                        out[u + (tap,)] = blend_picks(D, blocks, scores, parts, simple_cfg["w"], u[1])
                        if tap == "tap" and not short:
                            out[u + ("app",)] = app_shape(D, blocks, [p for _, p in pairs], parts, simple_cfg["w"], u[1], rated_m)
        return out

    key = hashlib.md5(repr((method, cfg, sorted(uses), simple_cfg, rated_m)).encode()).hexdigest()[:10]
    return cached(f"{cut}-final-{method}-{key}", run)


def app_shape(D, blocks, full_scores, parts, w_simple, a, rated_m):
    """Safe bet, Bridge and Dare, following picks() in engine.js, with the method's score as the match."""
    pop = D["counts"]["ratings", 0]
    known = pd.Series(pop).rank(pct=True).to_numpy()
    q = np.clip(((D["total_r"] + rated_m * D["prior"]) / (pop + rated_m) - 4.5) / 4, 0, 1)
    simple_all = None
    out, at_row = [], 0
    for j, b in enumerate(blocks):
        items = b["items"]
        for i, p in enumerate(b["rows"]):
            person = D["people"][p]
            gs = mix(parts, items, w_simple)
            # one scale for the whole catalogue, taken from the genre's films
            pp, rr = parts
            s_all = ((1 - w_simple) * (pp - pp[items].mean()) / max(pp[items].std(), 1e-9)
                     + w_simple * (rr - rr[items].mean()) / max(rr[items].std(), 1e-9))
            if full_scores is None:
                score = s_all
            else:
                n = full_scores[j][i]
                score = (1 - a) * (n - n[items].mean()) / max(n[items].std(), 1e-9) + (a + 1e-6) * s_all
            open_all = np.ones(D["N"], bool)
            open_all[person["seen"]] = False
            open_all[np.concatenate(b["posters"])] = False
            home = items[b["open"][i]]
            safe = home[np.argmax(score[home])] if len(home) else -1
            out_genre = np.flatnonzero(open_all & ~D["genre"][:, b["genre"]])
            bridge = out_genre[np.argmax(score[out_genre])]
            match = score[items]
            ranked = np.sort(match)
            n_items = len(items)
            low, high = (-np.inf, np.inf) if n_items < 6 else (ranked[int(np.ceil(n_items / 3))], ranked[n_items - n_items // 3])
            good = home[(q[home] >= 0.75) & (score[home] >= low) & (home != safe)]
            middle = good[score[good] < high]
            pool = middle if len(middle) else good
            dare = pool[np.argmax(q[pool] - 0.5 * known[pool] + 0.001 * score[pool])] if len(pool) else -1
            out.append((safe, bridge, dare))
    return np.array(out)


def rounds_table(D, blocks):
    """Per-round things every measure needs."""
    who = np.concatenate([b["rows"] for b in blocks])
    loved = [set(D["people"][p]["loved"]) - set(np.concatenate(b["posters"])) for b in blocks for p in b["rows"]]
    rated = [set(D["people"][p]["rated"]) - set(np.concatenate(b["posters"])) for b in blocks for p in b["rows"]]
    disliked = [set(D["people"][p]["disliked"]) - set(np.concatenate(b["posters"])) for b in blocks for p in b["rows"]]
    top50 = [set(b["top50"]) for b in blocks for _ in b["rows"]]
    pop = D["counts"]["ratings", 0]
    rank = np.empty(D["N"], int)
    rank[np.argsort(-pop, kind="stable")] = np.arange(1, D["N"] + 1)
    return dict(who=who, loved=loved, rated=rated, disliked=disliked, top50=top50, rank=rank, n_people=len(D["people"]))


def measure(T, picks):
    R = len(picks)
    hit3, hit1, deep = np.zeros(R), np.zeros(R), np.zeros(R)
    rated, disliked, loved = np.zeros(R), np.zeros(R), np.zeros(R)
    for i, row in enumerate(picks):
        row = [f for f in row if f >= 0]
        hit3[i] = any(f in T["loved"][i] for f in row)
        hit1[i] = picks[i][0] in T["loved"][i]
        deep[i] = any(f in T["loved"][i] and f not in T["top50"][i] for f in row)
        rated[i] = sum(f in T["rated"][i] for f in row)
        disliked[i] = sum(f in T["disliked"][i] for f in row)
        loved[i] = sum(f in T["loved"][i] for f in row)
    real = picks[picks >= 0]
    who, n = T["who"], T["n_people"]
    have = np.bincount(who, minlength=n) > 0
    per = lambda v: np.bincount(who, weights=v, minlength=n)[have]
    count = np.bincount(who, minlength=n)[have]
    return dict(hit3=per(hit3) / count, hit1=per(hit1) / count, deep=per(deep) / count,
                rated=per(rated), disliked=per(disliked), loved=per(loved), slots=3 * count,
                median_rank=float(np.median(T["rank"][real])), different=int(len(np.unique(real))))


def draws(n, seed=SEED, n_draws=2000):
    return np.random.default_rng(seed).integers(0, n, (n_draws, n))


def gain(a, b, boot):
    d = a - b
    lo, hi = np.percentile(d[boot].mean(1), [2.5, 97.5])
    return d.mean(), lo, hi


def share_gap(a, b, boot, key):
    """Difference in disliked (or loved) share among rated picks, resampling people."""
    f = lambda x, i: x[key][i].sum(-1) / np.maximum(x["rated"][i].sum(-1), 1)
    every = np.arange(len(a["rated"]))
    lo, hi = np.percentile(f(a, boot) - f(b, boot), [2.5, 97.5])
    return f(a, every) - f(b, every), lo, hi


pc = lambda x: f"{100 * x:5.1f}%"
pts = lambda g: f"{100 * g[0]:+5.1f} [{100 * g[1]:+5.1f},{100 * g[2]:+5.1f}]"
NAMES = [("popular", "1 most popular"), ("rated", "2 best rated"), ("mix", "3 best mix of 1 and 2"), ("group", "4 mix, tapped group only"),
         (("knn", "alone"), "5 neighbours alone"), (("knn", "blend"), "5 neighbours + mix"), (("ease", "alone"), "6 EASE alone"),
         (("ease", "blend"), "6 EASE + mix"), (("tags", "alone"), "7 similar tags alone"), (("tags", "blend"), "7 similar tags + mix")]


def simple_picks(D, blocks, S, name, tap="tap"):
    cfg = S[name]
    parts = simple_score(D, cfg)
    open_of = in_tapped_group(tap) if name == "group" else None
    return picks_of(blocks, lambda j, b: mix(parts, b["items"], cfg["w"]), open_of)


def final_run(cut, S, pool, full_report):
    D, blocks = data_for(cut, 1)
    R = load(cut, "rounds")
    T = rounds_table(D, blocks)
    base, rated_m = S["mix"], S["rated"]["m"]

    uses = {}  # weight table -> the (level, blend, shortened to) it is needed for
    for level in LEVELS:
        for meth in GRIDS:
            for label in ("alone", "blend"):
                c = S[meth, label, level]
                uses.setdefault((meth, tuple(c["cfg"].items())), set()).add((level, c["a"], 0))
        meth, label = S["best", level]
        for k in (20, 50, 100):
            key = (meth, tuple(S[meth, label, level]["cfg"].items()))
            uses[key].add((level, S["short", level, k]["a"], k))
    jobs = {key: pool.submit(final_weights_job, cut, key[0], dict(key[1]), sorted(u), base, rated_m) for key, u in uses.items()}
    res = {key: j.result() for key, j in jobs.items()}

    def picks(name, level, what="tap", short=0):
        if isinstance(name, str):
            return app_shape(D, blocks, None, simple_score(D, S[name]), S[name]["w"], 0, rated_m) if what == "app" \
                else simple_picks(D, blocks, S, name, what)
        c = S[name[0], name[1], level]
        a = S["short", level, short]["a"] if short else c["a"]
        return res[name[0], tuple(c["cfg"].items())][level, a, short, what]

    M = {}
    for level in LEVELS:
        for name, _ in NAMES:
            M[name, level] = measure(T, picks(name, level))
    boot = draws(len(M["mix", "a"]["hit3"]))
    simple_names = ("popular", "rated", "mix")
    on_tune = max(simple_names, key=S["tune"].get)
    on_final = max(simple_names, key=lambda n: M[n, "a"]["hit3"].mean())
    bs = on_tune if M[on_tune, "a"]["hit3"].mean() >= M[on_final, "a"]["hit3"].mean() else on_final
    B = M[bs, "a"]

    n_final = len(boot[0])
    print(f"\n{'=' * 100}\nCUT {cut}: final half. {D['N']:,} candidate films, {D['train_rows']:,} training ratings on them.")
    print(f"Test people: {len(D['people']):,} (both halves). Person-genre rounds drawn: {R['stats']['total']:,}; "
          f"left out for no loved target in the genre: {R['stats']['left_out']:,}.")
    print(f"Final half: {n_final:,} people, {len(T['who']):,} rounds. Best simple list: {bs} (chosen on tuning half: {on_tune}).")

    print(f"\nhit@3, and gain in points over the best simple list [95% range]")
    print(f"{'method':<27}" + "".join(f"{'(' + l + ') hit@3   gain [range]':<34}" for l in LEVELS))
    for name, label in NAMES:
        row = f"{label:<27}"
        for level in LEVELS:
            row += f"{pc(M[name, level]['hit3'].mean())}  {pts(gain(M[name, level]['hit3'], B['hit3'], boot)):<26}"
        print(row)

    meth_of = {level: S["best", level] for level in LEVELS}
    print("\nBetter of 5 and 6, chosen on the tuning half:", {l: " ".join(v) for l, v in meth_of.items()})

    print("\nThe four rules")
    for level in LEVELS:
        m = M[meth_of[level], level]
        g = gain(m["hit3"], B["hit3"], boot)
        print(f" ({level}) rule 1{' and 2' if level == 'a' else ''}: gain {pts(g)} -> {'PASS' if g[1] > 0 else 'FAIL'}")
    for level in LEVELS:
        m = M[meth_of[level], level]
        g = share_gap(m, B, boot, "disliked")
        verdict = "PASS" if g[0] <= 0 else "FAIL (more often, clear)" if g[1] > 0 else "FAIL (more often, but within noise)"
        print(f" ({level}) rule 3: disliked share of rated picks {pc(m['disliked'].sum() / max(m['rated'].sum(), 1))} against "
              f"{pc(B['disliked'].sum() / max(B['rated'].sum(), 1))}, gap {pts(g)} -> {verdict}")

    print("\nRule 4 and the shortened list (weights rounded to 1 byte)")
    for level in LEVELS:
        name = meth_of[level]
        full, low, _ = gain(M[name, level]["hit3"], B["hit3"], boot)
        for k in (20, 50, 100):
            s = measure(T, picks(name, level, short=k))
            g = gain(s["hit3"], B["hit3"], boot)
            if low > 0:  # rule 4 only means something where rule 1 found a gain
                kept, verdict = f"{g[0] / full:5.0%}", "PASS" if g[0] >= 0.9 * full else "FAIL"
            else:
                kept, verdict = "  n/a", "(no clear gain to keep)"
            print(f" ({level}) top {k:>3}: hit@3 {pc(s['hit3'].mean())}  gain {pts(g)}  share of full gain kept {kept} {verdict}"
                  f"   file {shipped_bytes(D['N'], k) / 1e6:.2f} MB")

    if not full_report:
        return

    print("\nMore measures")
    print(f"{'level method':<32}{'hit@1':>7}{'gain over best simple':>24}{'rated':>8}{'disliked':>10}{'loved':>8}{'med.pop rank':>14}{'films':>7}{'hit@3 outside top 50':>24}")
    for level in LEVELS:
        for name, label in NAMES:
            m = M[name, level]
            rated = max(m["rated"].sum(), 1)
            print(f"({level}) {label:<28}{pc(m['hit1'].mean()):>7}{pts(gain(m['hit1'], B['hit1'], boot)):>24}{pc(m['rated'].sum() / m['slots'].sum()):>8}"
                  f"{pc(m['disliked'].sum() / rated):>10}{pc(m['loved'].sum() / rated):>8}{m['median_rank']:>14.0f}{m['different']:>7}"
                  f"{pc(m['deep'].mean()):>8} {pts(gain(m['deep'], B['deep'], boot))}")

    print("\nTrue tap against random tap (hit@3)")
    for level in LEVELS:
        for name, label in NAMES:
            if name in simple_names:
                continue
            r = measure(T, picks(name, level, "random_tap"))
            print(f"({level}) {label:<28} true {pc(M[name, level]['hit3'].mean())}  random {pc(r['hit3'].mean())}  "
                  f"true minus random {pts(gain(M[name, level]['hit3'], r['hit3'], boot))}")

    print("\nThe app's shape (Safe bet, Bridge, Dare) against three from the best simple list")
    shape_simple = measure(T, picks(bs, "a", "app"))
    print(f"      simple list in the app's shape: hit@3 {pc(shape_simple['hit3'].mean())}  gain {pts(gain(shape_simple['hit3'], B['hit3'], boot))}")
    for level in LEVELS:
        for name in (("knn", "blend"), ("ease", "blend"), meth_of[level]) if meth_of[level][1] == "alone" else (("knn", "blend"), ("ease", "blend")):
            shaped = picks(name, level, "app")
            s = measure(T, shaped)
            slot = [np.mean([shaped[i][j] in T["loved"][i] for i in range(len(shaped))]) for j in range(3)]
            print(f"  ({level}) {' '.join(name):<12} shape hit@3 {pc(s['hit3'].mean())}  gain {pts(gain(s['hit3'], B['hit3'], boot))}  "
                  f"against same method's top 3 {pts(gain(s['hit3'], M[name, level]['hit3'], boot))}  "
                  f"disliked {pc(s['disliked'].sum() / max(s['rated'].sum(), 1))}  per slot (rounds) safe {pc(slot[0])} bridge {pc(slot[1])} dare {pc(slot[2])}")

    print("\nBy number of earlier likes (hit@3, gain over best simple)")
    likes = np.array([p["n_likes"] for p in D["people"]])[np.unique(T["who"])]
    for title, group in (("few (5-19)", (likes >= 5) & (likes < 20)), ("middle (20-99)", (likes >= 20) & (likes < 100)), ("many (100+)", likes >= 100)):
        if not group.any():
            continue
        bb = draws(int(group.sum()))
        print(f" {title}: {group.sum():,} people; best simple {pc(B['hit3'][group].mean())}")
        for level in LEVELS:
            m = M[meth_of[level], level]["hit3"]
            print(f"    ({level}) {' '.join(meth_of[level])}: {pc(m[group].mean())}  gain {pts(gain(m[group], B['hit3'][group], bb))}")


# ---------------------------------------------------------------- sanity checks

def sanity(cut, S):
    print("\nSanity checks")
    D, blocks = data_for(cut, 1)
    test = {p["user"] for p in D["people"]}
    u, m, r, t = load_ratings()
    ids, train = split(u, r, t, stamp(cut))
    assert set(ids) == test and not np.isin(u[train], ids).any()
    print(f" test people in training: 0 of {len(test):,}. Latest training rating: "
          f"{np.datetime64(D['train_latest'], 's')} (cut {cut}).")
    assert D["train_latest"] < stamp(cut)
    del u, m, r, t, train

    who = np.concatenate([b["rows"] for b in blocks])
    n = len(D["people"])
    rng = np.random.default_rng(SEED)
    rand = hits(blocks, picks_of(blocks, lambda j, b: rng.random(b["open"].shape))).any(1)
    chance = []
    for b in blocks:
        G, L = b["open"].sum(1).astype(float), b["loved"].sum(1).astype(float)
        chance.append(1 - np.clip(G - L, 0, None) * np.clip(G - L - 1, 0, None) * np.clip(G - L - 2, 0, None) / (G * (G - 1) * (G - 2)))
    print(f" random list hit@3 {pc(person_mean(rand, who, n))}; chance says {pc(person_mean(np.concatenate(chance), who, n))}")
    oracle = hits(blocks, picks_of(blocks, lambda j, b: b["loved"].astype(np.float32))).any(1)
    assert oracle.all()
    print(f" oracle that knows the targets: {pc(person_mean(oracle, who, n))}")

    # neighbours alone: a blend that is nearly all popularity could not show a leak
    cfg = S["knn", "alone", "c"]["cfg"]
    clean_W = weights(cut, "knn", cfg)
    table, names = load_movies()
    leaky = prepare(*load_ratings(), table, names, stamp(cut), leak=True)
    G = gram(leaky["X"])
    del leaky
    leaky_W = knn_weights(G, **cfg)
    del G
    parts = simple_score(D, S["mix"])
    for level in LEVELS:
        out = []
        for W in (clean_W, leaky_W):
            scores = [s for s, _ in neighbour_scores(D, blocks, W, level)]
            out.append(person_mean(hits(blocks, blend_picks(D, blocks, scores, parts, S["mix"]["w"], 0)).any(1), who, n))
        print(f" leak check ({level}), neighbours alone with test people left in training: {pc(out[1])} against {pc(out[0])} clean "
              f"-> {'leak seen' if out[1] > out[0] else 'LEAK NOT SEEN'}")


def show_settings(S):
    print("Settings chosen on the tuning half at the 2019 cut (tuning hit@3)")
    for n in ("popular", "rated", "mix", "group"):
        c = S[n]
        print(f" {n:<8} count={c['kind']} window={c['window'] or 'all'}{' years' if c['window'] else ''} popularity={c['shape']} "
              f"pull={c['m']} share of rating={c['w']}  ({pc(S['tune'][n])})")
    table = cached(f"{MAIN_CUT}-tune-simple", lambda: None)["whole"]
    by_window = {w: max(v for k, v in table.items() if k[1] == w and k[4] == 0) for w in (1, 2, 5, 0)}
    print(" popularity alone, best by window: " + ", ".join(f"{f'last {w} years' if w else 'all time'} {pc(v).strip()}" for w, v in by_window.items()))
    for level in LEVELS:
        for meth in GRIDS:
            for label in ("alone", "blend"):
                c = S[meth, label, level]
                print(f" ({level}) {meth:<5}{label:<6} {c['cfg']} share of simple list={c['a']}  ({pc(c['tune'])})")
        print(f" ({level}) shortened {' '.join(S['best', level])}: " +
              ", ".join(f"top {k} share={S['short', level, k]['a']} ({pc(S['short', level, k]['tune'])})" for k in (20, 50, 100)))


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--cut", help="run one cut only (default: 2019 in full, then 2016 and 2021)")
    cut = ap.parse_args().cut
    start = time.time()

    def clock(what):
        print(f"[{time.time() - start:6.0f}s] {what}", flush=True)

    with ProcessPoolExecutor(2) as pool:
        pool.submit(setup, MAIN_CUT).result()
        clock("2019 data ready")
        S = cached("settings", lambda: choose(MAIN_CUT, pool))
        clock("settings chosen")
        show_settings(S)
        if cut in (None, MAIN_CUT):
            final_run(MAIN_CUT, S, pool, True)
            clock("2019 final run done")
    if cut in (None, MAIN_CUT):
        sanity(MAIN_CUT, S)
        clock("sanity checks done")
    others = OTHER_CUTS if cut is None else [] if cut == MAIN_CUT else [cut]
    if others:
        with ProcessPoolExecutor(2) as pool:
            list(pool.map(setup, others))
            clock("other cuts ready")
            for c in others:
                final_run(c, S, pool, False)
                clock(f"{c} done")
    clock("finished")


if __name__ == "__main__":
    main()
