"""Do Wikipedia page views work as "how popular is this film right now"?

    python pipeline/experiments/wikipedia_popularity.py          # the real views in raw/wikipedia/
    python pipeline/experiments/wikipedia_popularity.py --fake   # invented views, to check that it runs

The method and pass rule are fixed before any views were collected.
People, halves, genres, rounds and the bootstrap are liked_together.py's. Run that first: its
settings and cached cuts in raw/ml-32m/cache/ are read here.
Only a run on real views writes docs/research/wikipedia-popularity-results.txt.
"""
import argparse, functools, json, pathlib, pickle, sys, tempfile, time, warnings
from concurrent.futures import ProcessPoolExecutor

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import liked_together as lt  # before numpy: it limits the maths threads
import numpy as np, pandas as pd

WIKI = lt.ROOT / "raw" / "wikipedia"
TONE = lt.ROOT / "raw" / "film-tone" / "film-tone.csv"
OUT = lt.ROOT / "docs" / "research" / "wikipedia-popularity-results.txt"
MONTHS = np.arange(np.datetime64("2015-07"), np.datetime64("2023-10"))
MAIN, FROZEN, FAIR = "2019-01-01", ("2017-07-01", "2021-01-01"), "2022-01-01"
WINDOWS = (1, 3, 6, 12, 24, 0)  # months; 0 = everything since July 2015
METHODS = ("total", "middle", "capped", "no_top")
LABEL = dict(total="total", middle="middle month", capped="capped at 3x", no_top="without top month")
MIXES = (0, .02, .05, .1, .2, .3, .4, .5, .6, .7, .8, .9)  # share of quality in the mix
FEW_PEOPLE = 500  # under this, the fair look is called too small


# ---------------------------------------------------------------- the only reader of the views

def clean(title):
    return str(title).replace("_", " ").strip()


@functools.lru_cache(maxsize=None)
def _read(folder):
    """All months of all films. Private: only views_before may call it."""
    folder = pathlib.Path(folder)
    a = pd.read_csv(folder / "articles.csv", dtype=str, keep_default_na=False)
    a = a.drop_duplicates("movieId").reset_index(drop=True)
    titles = [clean(t) for t in a["title"]]
    column = {str(m): i for i, m in enumerate(MONTHS)}

    def lines(name):
        path = folder / name
        if not path.exists():
            return
        with open(path, encoding="utf-8") as f:
            for line in f:
                if line.strip():
                    yield json.loads(line)

    def series(views):
        v = np.zeros(len(MONTHS))
        for month, n in (views or {}).items():
            if month in column:
                v[column[month]] = n
        return v

    now, answered = {}, set()
    for x in lines("views.jsonl"):
        if x["status"] in (200, 404):
            answered.add(clean(x["title"]))
        if x["status"] == 200:
            now[clean(x["title"])] = series(x["views"])  # a title asked twice counts once
    old = {}
    for x in lines("views-renamed.jsonl") or ():
        title, current = clean(x["title"]), clean(x["current"])
        if x["status"] == 200 and title != current:
            old[current, title] = series(x["views"])
    main, extra = np.zeros((len(a), len(MONTHS))), np.zeros((len(a), len(MONTHS)))
    by_current = {}
    for (current, _), v in old.items():
        by_current[current] = by_current.get(current, 0) + v
    for i, t in enumerate(titles):
        if t:
            main[i] = now.get(t, 0)
            extra[i] = by_current.get(t, 0)
    asked = {t for t in titles if t}
    return dict(movie=a["movieId"].astype(int).to_numpy(), main=main, extra=extra,
                title=np.array(titles, object), language=a["language"].to_numpy(object),
                wikidata=a["wikidata"].to_numpy(object), asked=len(asked), unanswered=len(asked - answered))


def views_before(cut, old_names=True, folder=None):
    """Films by months, holding only the months that are completely before the cut."""
    data = _read(str(folder or WIKI))
    ends = (MONTHS + 1).astype("datetime64[D]")  # the first day after each month
    n = int((ends <= np.datetime64(cut, "D")).sum())
    months = MONTHS[:n].copy()
    extra = data["extra"][:, :n].copy()
    V = data["main"][:, :n] + (extra if old_names else 0)
    assert V.shape[1] == n and (not n or (months[-1] + 1).astype("datetime64[D]") <= np.datetime64(cut, "D")), \
        "a month on or after the cut got through"
    return dict(months=months, V=V, extra=extra, **{k: data[k] for k in
                ("movie", "title", "language", "wikidata", "asked", "unanswered")})


def films(cut, items, old_names=True, folder=None):
    """views_before, lined up with the candidate films. A film the collector never listed has no article."""
    w = views_before(cut, old_names, folder)
    row = pd.Series(np.arange(len(w["movie"])), index=w["movie"]).reindex(items).fillna(-1).astype(int).to_numpy()
    have = row >= 0
    out = dict(months=w["months"], listed=have)
    for k in ("V", "extra"):
        out[k] = np.zeros((len(items), len(w["months"])))
        out[k][have] = w[k][row[have]]
    for k in ("title", "language", "wikidata"):
        out[k] = np.full(len(items), "", object)
        out[k][have] = w[k][row[have]]
    out["article"] = out["title"] != ""
    out["seen"] = (out["V"] > 0).any(1)  # has views before the cut
    return out


# ---------------------------------------------------------------- adding up a window

def cells(windows=WINDOWS):
    """Every (window, method) that is a different rule. With 1 or 2 months some are the same as another:
    one month: all four are that month. Two months: total, middle month and capped are the same order
    (the middle of two is their mean, and no month can exceed 3 times it); only 'without top month' differs."""
    return [(w, m) for w in windows for m in METHODS
            if not (w == 1 and m != "total") and not (w == 2 and m in ("middle", "capped"))]


def scores(V, window, method):
    """One number per film, as views per month.

    A film whose first month with views falls inside the window is measured from that month on, and every
    result is a monthly figure. A plain sum would punish a film for months in which it did not exist yet;
    dividing by the months it had puts new and old films on one scale. For films with the full window it
    is the same order as the sum."""
    k = V.shape[1]
    w = k if not window else min(window, k)
    sub = V[:, k - w:]
    first = np.where((V > 0).any(1), (V > 0).argmax(1), 0)
    start = np.clip(first - (k - w), 0, w - 1)
    mask = np.arange(w)[None, :] >= start[:, None]
    length = mask.sum(1)
    x = np.where(mask, sub, 0.0)
    if method == "total":
        return x.sum(1) / length
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", RuntimeWarning)
        middle = np.nanmedian(np.where(mask, sub, np.nan), axis=1)
    if method == "middle":
        return middle
    if method == "capped":
        return np.minimum(x, 3 * middle[:, None]).sum(1) / length
    assert method == "no_top"
    # with one month there is nothing to set aside: removing it would score every brand-new film zero
    return np.where(length > 1, (x.sum(1) - x.max(1)) / np.maximum(length - 1, 1), x.sum(1))


def tie_order(items):
    """A fixed random number per film, the same at every cut. Never a MovieLens count."""
    return np.random.default_rng([lt.SEED, 99]).permutation(1_000_000)[items]


def ranked(score, seen, tie):
    """Scores turned into distinct places, higher is better. Films without views (no article, or none
    before the cut) come after all others, in the fixed random order."""
    order = np.lexsort((tie, -np.where(seen, score, 0), ~seen))
    value = np.empty(len(order), np.float32)
    value[order] = np.arange(len(order), 0, -1)
    return value


def wiki_value(f, items, cell):
    return ranked(scores(f["V"], *cell), f["seen"], tie_order(items))


def listed(blocks, value):
    """The three picks of a list that is the same for everyone."""
    return lt.picks_of(blocks, lambda j, b: value[b["items"]])


def passes(hit3, low):
    """The rule set beforehand: hit@3 at least 29.0%, and the whole 95% range of the gain over all-time likes above 0."""
    return bool(hit3 >= 0.29 and low > 0)


# ---------------------------------------------------------------- cuts and comparisons

def build(cut):
    """Data and rounds for one cut, as liked_together makes them. No film-to-film tables."""
    def data():
        table, names = lt.load_movies()
        return lt.prepare(*lt.load_ratings(), table, names, lt.stamp(cut))

    def rounds():
        D = lt.load(cut, "data")
        blocks, stats = lt.make_rounds(D, lt.item_factors(D["X"]))
        return dict(blocks=blocks, stats=stats)

    lt.cached(f"{cut}-data", data)
    lt.cached(f"{cut}-rounds", rounds)


def movielens_lists(D, blocks, mix_cfg):
    all_likes = dict(kind="likes", window=0, shape="log", m=10, w=0.0)
    rng = np.random.default_rng([lt.SEED, 2, D["cut"]])
    return {"MovieLens last-year mix": lt.simple_picks(D, blocks, {"x": mix_cfg}, "x"),
            "MovieLens all-time likes": lt.simple_picks(D, blocks, {"x": all_likes}, "x"),
            "random list": lt.picks_of(blocks, lambda j, b: rng.random(b["open"].shape))}


def restrict(blocks, keep):
    """The same rounds with only these films as candidates and targets. Rounds with no target left drop out."""
    out = []
    for b in blocks:
        open_ = b["open"] & keep[b["items"]][None, :]
        rows = (b["loved"] & open_).any(1)
        if not rows.any():
            continue
        c = dict(b, open=open_[rows])
        for k in ("rows", "tap", "random_tap"):
            c[k] = b[k][rows]
        for k in ("loved", "disliked", "rated"):
            c[k] = (b[k] & open_)[rows]
        out.append(c)
    return out


def shared(a, b):
    """How many of the three picks two lists have in common, on average."""
    return float(np.mean([len(set(x[x >= 0]) & set(y[y >= 0])) for x, y in zip(a, b)]))


def compare(say, D, blocks, lists, focus):
    """Every list on the same rounds, then the focus list's paired gain over each of the others."""
    if not blocks:
        say("  no rounds left")
        return {}
    T = lt.rounds_table(D, blocks)
    M = {n: lt.measure(T, p) for n, p in lists.items()}
    boot = lt.draws(len(M[focus]["hit3"]))
    mix = lists["MovieLens last-year mix"]
    say(f"  {len(M[focus]['hit3']):,} people, {len(T['who']):,} rounds")
    say(f"  {'':<34}{'hit@3':>7}{'hit@1':>7}{'disliked':>9}{'out. top50':>11}{'med. rank':>10}{'films':>7}{'same as mix':>12}")
    for n, m in M.items():
        say(f"  {n:<34}{lt.pc(m['hit3'].mean()):>7}{lt.pc(m['hit1'].mean()):>7}"
            f"{lt.pc(m['disliked'].sum() / max(m['rated'].sum(), 1)):>9}{lt.pc(m['deep'].mean()):>11}"
            f"{m['median_rank']:>10.0f}{m['different']:>7}{shared(lists[n], mix):>8.2f} of 3")
    say(f"  {focus} minus each, in points [95% range]")
    say(f"  {'':<34}{'hit@3':<22}{'hit@1':<22}{'outside top 50':<22}{'disliked':<22}")
    for n, m in M.items():
        if n == focus:
            continue
        cols = [lt.pts(lt.gain(M[focus][k], m[k], boot)) for k in ("hit3", "hit1", "deep")]
        cols.append(lt.pts(lt.share_gap(M[focus], m, boot, "disliked")))
        say(f"  {'against ' + n:<34}" + "".join(f"{c:<22}" for c in cols))
    M["_boot"] = boot
    return M


def coverage(say, D, R, f, title_year, detail):
    target = np.zeros(D["N"])  # how often each film is a loved target, over all rounds of both halves
    for b in R["blocks"]:
        np.add.at(target, b["items"], b["loved"].sum(0))
    no_article = ~f["article"]
    no_views = f["article"] & ~f["seen"]
    helped = (f["extra"] > 0).any(1)
    saved = helped & ~((f["V"] - f["extra"]) > 0).any(1)
    kinds = (("no article", no_article), ("article, no views before cut", no_views),
             ("old name added views", helped), ("views only from old name", saved))
    say(f"  {'':<34}{'candidate films':>16}{'loved targets':>15}")
    for name, flag in kinds:
        say(f"  {name:<34}{lt.pc(flag.mean()):>16}{lt.pc(target[flag].sum() / max(target.sum(), 1)):>15}")
    if not detail:
        return
    year = title_year
    decade = np.where(year > 0, year // 10 * 10, 0)
    language = np.array([x if x else "unknown" for x in f["language"]], object)
    common = pd.Series(language).value_counts().index[:10]
    language = np.where(np.isin(language, list(common)), language, "other")
    for title, group, order in (("decade", decade, sorted(set(decade))), ("language", language, list(common) + ["other"])):
        say(f"\n  by {title:<31}{'films':>7}{'no article':>12}{'no views':>10}{'old name':>10}{'  targets':>10}{'no article':>12}{'no views':>10}")
        for g in order:
            at = group == g
            if not at.any():
                continue
            t = max(target[at].sum(), 1)
            say(f"  {str(g) if g != 0 else 'unknown':<34}{at.sum():>7,}{lt.pc(no_article[at].mean()):>12}{lt.pc(no_views[at].mean()):>10}"
                f"{lt.pc(helped[at].mean()):>10}{int(target[at].sum()):>10,}{lt.pc(target[at & no_article].sum() / t):>12}"
                f"{lt.pc(target[at & no_views].sum() / t):>10}")


def tone_for(f):
    """film-tone quality per candidate film (NaN where it has none) and which of them were measured."""
    t = pd.read_csv(TONE, usecols=["wikidata_id", "basis", "quality"]).drop_duplicates("wikidata_id").set_index("wikidata_id")
    t = t.reindex(f["wikidata"])
    return t["quality"].to_numpy(float), (t["basis"] == "measured").to_numpy()


def quality_value(quality, use, items):
    return ranked(np.nan_to_num(quality), use & np.isfinite(quality), tie_order(items))


def mixed_picks(blocks, f, cell, quality, items, a):
    """(1 - a) log views + a quality, both standardised in the genre. No views still comes last;
    no quality score counts as average."""
    views, tie = np.log1p(scores(f["V"], *cell)), tie_order(items) / 1e6

    def one(j, b):
        at = b["items"]
        q = quality[at]
        have = np.isfinite(q)
        zq = np.zeros(len(at))
        if have.sum() > 1:
            zq[have] = (q[have] - q[have].mean()) / max(q[have].std(), 1e-9)
        s = (1 - a) * lt.zscore(views[at]) + a * zq
        return np.where(f["seen"][at], s, -1e6) + 1e-6 * tie[at]
    return lt.picks_of(blocks, one)


# ---------------------------------------------------------------- the run

def report(say, folder, clock):
    missing = [p for p in (folder / "articles.csv", folder / "views.jsonl") if not p.exists()]
    if missing:
        raise SystemExit(f"Not collected yet: {', '.join(map(str, missing))}")
    settings = lt.CACHE / "settings.pkl"
    if not settings.exists():
        raise SystemExit("Run liked_together.py first: its settings are not in the cache.")
    with open(settings, "rb") as f:
        mix_cfg = pickle.load(f)["mix"]

    cuts = (MAIN, *FROZEN, FAIR)
    todo = [c for c in cuts if not all((lt.CACHE / f"{c}-{x}.pkl").exists() for x in ("data", "rounds"))]
    if todo:
        with ProcessPoolExecutor(2) as pool:
            list(pool.map(build, todo))
        clock(f"built {', '.join(todo)}")

    w = views_before(MAIN, folder=folder)
    say(f"Titles asked about: {w['asked']:,}. With no answer in views.jsonl: {w['unanswered']:,}.")
    if w["unanswered"] > 0.01 * w["asked"]:
        raise SystemExit("Over 1% of the titles have no answer. Finish collecting first.")
    movies = pd.read_csv(lt.RAW / "movies.csv").set_index("movieId")
    years = movies["title"].str.extract(r"\((\d{4})\)\s*$")[0].fillna(0).astype(int)

    # ---- choose on the tuning half at 2019
    D, tune = lt.data_for(MAIN, 0)
    f = films(MAIN, D["items"], folder=folder)
    say(f"Candidate films at {MAIN}: {D['N']:,}, of which {int((~f['listed']).sum()):,} are not in articles.csv.")
    who = np.concatenate([b["rows"] for b in tune])
    grid = {}
    for cell in cells():
        value = wiki_value(f, D["items"], cell)
        grid[cell] = lt.fast_hit(D, tune, (value, value), 0.0, None, who)  # share 0: the first list alone
    cell = max(grid, key=grid.get)  # a tie goes to the shorter window, then the earlier method
    say(f"\n1. TUNING half at {MAIN}: hit@3 of every window and way of adding up. The choice is made here and only here.")
    say(f"  {'months':<8}" + "".join(f"{LABEL[m]:>20}" for m in METHODS))
    for win in WINDOWS:
        row = f"  {win or 'all':<8}"
        for m in METHODS:
            row += f"{lt.pc(grid[win, m]) if (win, m) in grid else '= total':>20}"
        say(row)
    say("  With a 1-month window all four ways are the same rule, so it is counted once. A film only 1 month old is scored\n"
        "  alike by all four in any window; one only 2 months old, alike by total, middle month and capped.")
    name = f"Wikipedia ({cell[0] or 'all'} months, {LABEL[cell[1]]})" if cell[0] != 1 else "Wikipedia (1 month)"
    say(f"  Chosen: {name}")
    clock("chosen")

    # ---- the final half
    D, final = lt.data_for(MAIN, 1)
    lists = {"Wikipedia": listed(final, wiki_value(f, D["items"], cell)), **movielens_lists(D, final, mix_cfg)}
    say(f"\n2. FINAL half at {MAIN}, scored with the choice. Old names included.")
    M = compare(say, D, final, lists, "Wikipedia")
    hit3 = M["Wikipedia"]["hit3"].mean()
    g = lt.gain(M["Wikipedia"]["hit3"], M["MovieLens all-time likes"]["hit3"], M["_boot"])
    say(f"\n{'PASS' if passes(hit3, g[1]) else 'FAIL'}: hit@3 {100 * hit3:.2f}% (needs 29.00% or more); gain over all-time "
        f"MovieLens likes {100 * g[0]:+.2f} points [{100 * g[1]:+.2f}, {100 * g[2]:+.2f}] (the whole range must be above 0).")

    kept = {MAIN: (D, final, f)}
    for cut in FROZEN:
        D2, blocks = lt.data_for(cut, 1)
        f2 = films(cut, D2["items"], folder=folder)
        kept[cut] = (D2, blocks, f2)
        say(f"\n3. FINAL half at {cut}, everything frozen.")
        compare(say, D2, blocks, {"Wikipedia": listed(blocks, wiki_value(f2, D2["items"], cell)),
                                  **movielens_lists(D2, blocks, mix_cfg)}, "Wikipedia")
    clock("three cuts scored")

    say("\n4. With and without old names (same settings, final half)")
    say(f"  {'cut':<12}{'hit@3 with':>12}{'without':>10}{'with minus without [95%]':>28}{'picks shared':>14}")
    for cut, (D2, blocks, f2) in kept.items():
        T = lt.rounds_table(D2, blocks)
        a = listed(blocks, wiki_value(f2, D2["items"], cell))
        b = listed(blocks, wiki_value(films(cut, D2["items"], False, folder), D2["items"], cell))
        ma, mb = lt.measure(T, a), lt.measure(T, b)
        say(f"  {cut:<12}{lt.pc(ma['hit3'].mean()):>12}{lt.pc(mb['hit3'].mean()):>10}"
            f"{lt.pts(lt.gain(ma['hit3'], mb['hit3'], lt.draws(len(ma['hit3'])))):>28}{shared(a, b):>9.2f} of 3")

    say("\n5. Coverage")
    for cut, (D2, _, f2) in kept.items():
        say(f"\n  cut {cut}")
        coverage(say, D2, lt.load(cut, "rounds"), f2, years.reindex(D2["items"]).to_numpy(), cut == MAIN)

    say("\n6. FLATTERING: only films with an article, as candidates and as targets. Every list limited alike. Not the test.")
    for cut, (D2, blocks, f2) in kept.items():
        say(f"\n  cut {cut}, final half")
        some = restrict(blocks, f2["article"])
        compare(say, D2, some, {"Wikipedia": listed(some, wiki_value(f2, D2["items"], cell)),
                                **movielens_lists(D2, some, mix_cfg)}, "Wikipedia")
    clock("coverage done")

    # ---- spikes: tuning half only, nothing is chosen from it
    D, tune = lt.data_for(MAIN, 0)
    say(f"\n7. Spikes: share of tuning rounds at {MAIN} where the three picks differ from the plain total's")
    say(f"  {'months':<8}" + "".join(f"{LABEL[m]:>20}" for m in METHODS[1:]))
    for win in WINDOWS:
        base = np.sort(listed(tune, wiki_value(f, D["items"], (win, "total"))), axis=1)
        row = f"  {win or 'all':<8}"
        for m in METHODS[1:]:
            if (win, m) in grid:
                other = np.sort(listed(tune, wiki_value(f, D["items"], (win, m))), axis=1)
                row += f"{lt.pc((other != base).any(1).mean()):>20}"
            else:
                row += f"{'= total':>20}"
        say(row)
    win = cell[0] if cell[0] not in (1, 2) else 12
    place = lambda m: (len(D["items"]) + 1 - wiki_value(f, D["items"], (win, m))).astype(int)
    a, b = place("total"), place("no_top")
    near = np.flatnonzero(f["seen"] & (np.minimum(a, b) <= 1000))
    near = near[np.argsort(-np.abs(b - a)[near], kind="stable")][:15]
    say(f"\n  The 15 films whose rank moves most when one month is set aside ({win or 'all'}-month window"
        f"{'' if win == cell[0] else ', because the chosen one is too short to show it'};\n"
        f"  among films in the top 1,000 either way). Read these: is the month real interest or a news event?")
    say(f"  {'film':<52}{'month':<10}{'views then':>12}{'usual month':>13}{'rank with':>11}{'without':>9}")
    k = f["V"].shape[1]
    lo = k - (min(win, k) if win else k)
    for i in near:
        v = f["V"][i, lo:]
        at = int(v.argmax())
        usual = np.median(f["V"][i, max(lo, int((f["V"][i] > 0).argmax())):])
        say(f"  {str(movies['title'].get(D['items'][i], D['items'][i]))[:50]:<52}{str(f['months'][lo + at]):<10}"
            f"{v[at]:>12,.0f}{usual:>13,.0f}{a[i]:>11,}{b[i]:>9,}")
    clock("spikes done")

    quality_report(say, kept, cell, mix_cfg, folder, clock)


def quality_report(say, kept, cell, mix_cfg, folder, clock):
    if not TONE.exists():
        say(f"\nfilm-tone: skipped, {TONE} is not there.")
        return
    say("\n8. film-tone quality. KNOWS THE FUTURE, NOT A FAIR TEST. It cannot affect PASS or FAIL.")
    say("  Built from later ratings and today's Wikipedia text.")
    for cut, (D, blocks, f) in kept.items():
        quality, measured = tone_for(f)
        say(f"\n  cut {cut}, final half. KNOWS THE FUTURE. Films with a score: {lt.pc(np.isfinite(quality).mean())}, "
            f"measured: {lt.pc(measured.mean())}")
        compare(say, D, blocks, {
            "quality, measured and estimated": listed(blocks, quality_value(quality, np.ones(D["N"], bool), D["items"])),
            "quality, measured films only": listed(blocks, quality_value(quality, measured, D["items"])),
            "Wikipedia": listed(blocks, wiki_value(f, D["items"], cell)),
            **movielens_lists(D, blocks, mix_cfg)}, "quality, measured and estimated")

    D, blocks = lt.data_for(FAIR, 1)
    f = films(FAIR, D["items"], folder=folder)
    quality, measured = tone_for(f)
    some = restrict(blocks, measured & np.isfinite(quality))
    say(f"\n9. The fair look for quality: cut {FAIR}, measured films only, every list limited to them, settings frozen.")
    say(f"  Before limiting: {D['N']:,} films, {len({p for b in blocks for p in b['rows']}):,} people, "
        f"{sum(len(b['rows']) for b in blocks):,} rounds (final half).")
    people = len({p for b in some for p in b["rows"]})
    targets = int(sum(b["loved"].sum() for b in some))
    say(f"  Limited: {int((measured & np.isfinite(quality)).sum()):,} films, {people:,} people, "
        f"{sum(len(b['rows']) for b in some):,} rounds, {targets:,} loved targets.")
    if people < FEW_PEOPLE:
        say(f"  TOO FEW: under {FEW_PEOPLE} people. Do not draw a conclusion from this.")
    compare(say, D, some, {"quality": listed(some, quality_value(quality, measured, D["items"])),
                           "Wikipedia": listed(some, wiki_value(f, D["items"], cell)),
                           **movielens_lists(D, some, mix_cfg)}, "quality")
    clock("quality done")

    D2, tune = lt.data_for(MAIN, 0)
    f2 = kept[MAIN][2]
    q2, _ = tone_for(f2)
    who = np.concatenate([b["rows"] for b in tune])
    on_tune = {a: lt.person_mean(lt.hits(tune, mixed_picks(tune, f2, cell, q2, D2["items"], a)).any(1), who, len(D2["people"]))
               for a in MIXES}
    a = max(on_tune, key=on_tune.get)
    say("\n10. MIX of Wikipedia and quality. NOT A FAIR TEST at 2017, 2019 and 2021 (quality knows the future), and")
    say("  the share was chosen with that knowledge. It cannot affect PASS or FAIL.")
    say("  Tuning half at 2019, hit@3 by share of quality: " + ", ".join(f"{k}: {lt.pc(v).strip()}" for k, v in on_tune.items()))
    say(f"  Chosen share of quality: {a}")
    looks = [(c, "KNOWS THE FUTURE", D3, blocks3, f3) for c, (D3, blocks3, f3) in kept.items()]
    looks.append((FAIR, "measured films only", D, some, f))
    for cut, label, D3, blocks3, f3 in looks:
        q3, measured3 = tone_for(f3)
        if cut == FAIR:
            q3 = np.where(measured3, q3, np.nan)
        say(f"\n  cut {cut}, final half, {label}")
        compare(say, D3, blocks3, {"mix": mixed_picks(blocks3, f3, cell, q3, D3["items"], a),
                                   "Wikipedia": listed(blocks3, wiki_value(f3, D3["items"], cell)),
                                   **movielens_lists(D3, blocks3, mix_cfg)}, "mix")
    clock("mix done")


# ---------------------------------------------------------------- invented views

def make_fake(folder, seed=1):
    """Invented views for the real film list, to check that everything runs. The numbers mean nothing."""
    rng = np.random.default_rng(seed)
    z = np.load(lt.RAW / "ratings.npz")
    m, t = z["m"], z["t"]
    n = np.bincount(m[t < lt.stamp(FAIR)])
    ids = np.flatnonzero(n >= 20)
    movies = pd.read_csv(lt.RAW / "movies.csv").set_index("movieId")
    years = movies["title"].str.extract(r"\((\d{4})\)\s*$")[0].fillna(0).astype(int).reindex(ids).to_numpy()
    qids = pd.read_csv(TONE, usecols=["wikidata_id"])["wikidata_id"].to_numpy() if TONE.exists() else np.array(["Q1"])
    qids = rng.permutation(qids)
    articles, views, renamed = [], [], []
    month = [str(x) for x in MONTHS]
    for i, film in enumerate(ids):
        title = "" if rng.random() < 0.05 else f"Film {film}"
        articles.append((film, "", qids[i % len(qids)], title, rng.choice(["en", "fr", "ja", "it", ""], p=[.7, .1, .08, .07, .05])))
        if not title or rng.random() < 0.005:
            if title:
                views.append(dict(title=title, status=404, views={}))
            continue
        v = 20 * n[film] ** 0.8 * rng.lognormal(0, 1) * rng.lognormal(0, 0.25, len(MONTHS))
        if rng.random() < 0.05:
            v[rng.integers(len(MONTHS))] *= rng.uniform(5, 40)
        if years[i] >= 2015:
            v[:max(0, (years[i] - 2015) * 12 - 6 + rng.integers(12))] = 0
        v = v.astype(int)
        if rng.random() < 0.03:
            at = rng.integers(12, 80)
            renamed.append(dict(title=f"Film {film} (old)", current=title, status=200,
                                views={month[j]: int(v[j]) for j in range(at) if v[j]}))
            v[:at] = 0
        views.append(dict(title=title, status=200, views={month[j]: int(v[j]) for j in range(len(MONTHS)) if v[j]}))
    folder = pathlib.Path(folder)
    pd.DataFrame(articles, columns=["movieId", "imdb", "wikidata", "title", "language"]).to_csv(folder / "articles.csv", index=False)
    for name, rows in (("views.jsonl", views), ("views-renamed.jsonl", renamed)):
        (folder / name).write_text("".join(json.dumps(x) + "\n" for x in rows), encoding="utf-8")


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--fake", action="store_true", help="invented views in a temporary folder; writes no results")
    fake = ap.parse_args().fake
    start, lines = time.time(), []

    def say(text=""):
        print(text, flush=True)
        lines.append(text)

    def clock(what):
        print(f"[{time.time() - start:5.0f}s] {what}", file=sys.stderr, flush=True)

    if fake:
        say("INVENTED VIEWS. Every Wikipedia and quality number below is meaningless.")
        with tempfile.TemporaryDirectory() as tmp:
            make_fake(tmp)
            clock("invented views made")
            report(say, pathlib.Path(tmp), clock)
    else:
        say("Do Wikipedia page views work as popularity? Real views from raw/wikipedia/.")
        report(say, WIKI, clock)
        OUT.write_text("\n".join(lines) + "\n", encoding="utf-8")
        clock(f"written to {OUT}")
    clock("finished")


if __name__ == "__main__":
    main()
