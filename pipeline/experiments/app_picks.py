"""Are the app's three picks, from web/engine.js on the longer film list, as good as a simple list? On hidden ratings.

    python pipeline/experiments/app_picks.py           January 2022, tuning half: the list's share, the picks, the ablations
    python pipeline/experiments/app_picks.py --final   January 2023, the other half. Run once, after the settings are fixed.
    python pipeline/experiments/app_picks.py --quick   4,000 rounds of the tuning half, printed only: nothing is written

Both full runs answer every round, about 15,000.

People, halves, dates, hits, dislikes and the bootstrap are liked_together.py's. Views before a date and the list of
quality mixed with views are wikipedia_popularity.py's. The picks are made by app_picks.js, which runs the app's own
code. Needs web/more-films.js, raw/ml-32m (with liked_together.py's cached cuts), raw/wikipedia and raw/film-tone.
Writes raw/films/rounds.json and docs/research/app-picks-results.txt. Nothing from MovieLens goes into web/.
"""
import argparse, json, pathlib, subprocess, sys, time
from concurrent.futures import ThreadPoolExecutor

HERE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE.parent))
import liked_together as lt  # before numpy: it limits the maths threads
import numpy as np, pandas as pd
import wikipedia_popularity as wp
from film_extras import middle_month
from film_facts import GENRES, facts

ROOT = lt.ROOT
NODE = HERE / "app_picks.js"
WORK = ROOT / "raw" / "films"
OUT = ROOT / "docs" / "research" / "app-picks-results.txt"
SHARE = WORK / "app-picks-share.json"
TUNE, FINAL = ("2022-01-01", 0), ("2023-01-01", 1)
CAP = 4000          # rounds in a quick run
EVERY = 10 ** 9     # more rounds than there are
SHARES = (.4, .6)   # of quality in the list to beat
CELL = (1, "total")  # its views: the last full month, as mix_share.py had it
FAME_MONTHS, NEW_FROM, TOP, MANY = 12, 2014, 50, 20
ROLES = ("safe", "bridge", "dare")
WORKERS = 4         # node processes at once
ABLATIONS = [("app", "2. shared word first (the app)"), ("any", "1. any film, as before that"),
             ("lift05", "3. shared, dare fame +.05"), ("lift10", "4. shared, dare fame +.10"),
             ("cap05", "5. 3 without the genre's 30 best known"), ("cap10", "5. 4 without the genre's 30 best known"),
             ("words", "vectors from the feel words only"), ("nomatch", "match 0: quality and fame only"),
             ("before", "as it was before S8")]
BAR = "list to beat"


# ---------------------------------------------------------------- the engine

def answers(input_path, variant, out_path, cap=CAP, engine=None):
    job = out_path.with_suffix(".job.json")
    job.write_text(json.dumps(dict(input=str(input_path), variant=variant, cap=cap, engine=engine and str(engine))), encoding="utf-8")
    subprocess.run(["node", "--max-old-space-size=2048", str(NODE), str(job), str(out_path)], check=True)
    job.unlink()
    return json.loads(out_path.read_text(encoding="utf-8"))


def film_list():
    return json.loads(subprocess.run(["node", str(NODE), "--list"], capture_output=True, check=True).stdout.decode("utf-8"))


# ---------------------------------------------------------------- films at a date

def fame_at(levels, ours_top):
    """film_extras.fame's line. levels: log views per film, NaN for none. ours_top: our hand films with k = 1."""
    have = np.isfinite(levels)
    high = np.median(levels[have & ours_top])
    low = np.percentile(levels[have], 10)
    out = np.clip(.2 + .75 * (levels - low) / (high - low), .2, 1)
    return np.where(have, out, .2)


def films_at(cut, films, say):
    """The list's films matched to MovieLens, and what was known about each at the date."""
    n = len(films)
    links = pd.read_csv(lt.RAW / "links.csv", dtype={"imdbId": str})
    index = {f["id"]: f["i"] for f in films if f["id"]}
    of_movie = {int(m): index["tt" + i] for m, i in zip(links.movieId, links.imdbId) if "tt" + i in index}
    matched = np.zeros(n, bool)
    matched[list(of_movie.values())] = True
    suggested = np.array([not f["teach"] for f in films])
    year = np.array([f["y"] for f in films])
    out_by_then = year < int(cut[:4])
    cand = suggested & matched & out_by_then

    w = wp.views_before(cut)
    V = np.zeros((n, len(w["months"])))
    row_of = {}
    for row, movie in enumerate(w["movie"]):
        i = of_movie.get(int(movie))
        if i is not None and (i not in row_of or w["V"][row].sum() > w["V"][row_of[i]].sum()):
            row_of[i] = row  # a film listed twice: the article that is read more
    for i, row in row_of.items():
        V[i] = w["V"][row]
    months = [str(m) for m in w["months"][-FAME_MONTHS:]]
    middle = np.array([middle_month(dict(zip(months, v)), months) for v in V[:, -FAME_MONTHS:]])
    levels = np.where(cand & (middle > 0), np.log10(1 + middle), np.nan)
    sample_top = np.array([f["k"] == 1 and f["i"] < sample_size() for f in films])
    fame = fame_at(levels, sample_top)

    # film-tone's own quality and basis, found through Wikidata's IMDb ids
    qid = {f["imdb"]: q for q, f in facts().items() if f.get("imdb")}
    tone = pd.read_csv(wp.TONE, usecols=["wikidata_id", "basis", "quality"]).drop_duplicates("wikidata_id").set_index("wikidata_id")
    tone = tone.reindex([qid.get(f["id"], "") for f in films])
    quality = tone["quality"].to_numpy(float)
    basis = tone["basis"].fillna("").to_numpy(str)

    movie_of = np.zeros(n, int)
    for movie, i in of_movie.items():
        movie_of[i] = movie
    say(f"The list: {n:,} films, {suggested.sum():,} suggested. Matched to MovieLens by IMDb id: {(suggested & matched).sum():,} "
        f"of the suggested. Candidates at {cut} (suggested, matched, released before {cut[:4]}): {cand.sum():,}.")
    say(f"Candidates with no views in the {FAME_MONTHS} months before (fame 0.2, last in the list to beat): "
        f"{(cand & (middle == 0)).sum():,}. No film-tone quality: {(cand & ~np.isfinite(quality)).sum():,}. "
        f"Measured {(cand & (basis == 'measured')).sum():,}, estimated {(cand & (basis == 'estimated')).sum():,}.")
    return dict(n=n, of_movie=of_movie, movie_of=movie_of, cand=cand, fame=fame, V=V, seen=(V > 0).any(1), quality=quality,
                listq=np.array([f["q"] for f in films]), estimated=basis == "estimated", measured=basis == "measured",
                year=year, views=wp.scores(V, *CELL), films=films)


def sample_size():
    js = "require('./web/sample-catalog.js');console.log(SAMPLE_CATALOG.length)"
    return int(subprocess.run(["node", "-e", js], cwd=ROOT, capture_output=True, check=True).stdout)


# ---------------------------------------------------------------- people

def verdicts(ratings):
    """importers.verdict on a file's ratings out of 10: which are loved, which disliked."""
    bar = max(lt.LIKE, min(ratings.mean(), 9)) if len(ratings) else lt.LIKE
    return ratings >= bar, ratings <= 4


def people_at(cut, half, F, say):
    D = lt.load(cut, "data")
    who = [p["user"] for p in D["people"] if p["half"] == half]
    u, m, r, t = lt.load_ratings()
    keep = np.isin(u, who)
    u, m, r, t = u[keep], m[keep], r[keep], t[keep]
    order = np.argsort(u, kind="stable")
    u, m, r, t = u[order], m[order], r[order], t[order]
    at = np.full(int(max(m.max(), max(F["of_movie"]))) + 1, -1)
    for movie, i in F["of_movie"].items():
        at[movie] = i
    stamp = lt.stamp(cut)
    in_data = np.zeros(F["n"], bool)
    in_data[[F["of_movie"][int(x)] for x in D["items"] if int(x) in F["of_movie"]]] = True
    people, outside, loves = [], 0, 0
    lt_of = {p["user"]: p for p in D["people"]}
    for user, a, b in zip(who, np.searchsorted(u, who), np.searchsorted(u, who, side="right")):
        films, rating, when = at[m[a:b]], r[a:b], t[a:b]
        early, late = when < stamp, when >= stamp + 30 * lt.DAY
        before, score = films[early], rating[early].astype(float)
        loved, disliked = verdicts(score)
        later = lambda x: sorted({int(i) for i in films[late & x] if i >= 0 and F["cand"][i]})
        person = dict(user=user, seen=sorted({int(i) for i in before if i >= 0}),
                      loved=[int(i) for i in before[loved] if i >= 0], disliked=[int(i) for i in before[disliked] if i >= 0],
                      told=int(early.sum()), later=later(rating >= lt.LIKE), later_disliked=later(rating <= lt.DISLIKE),
                      later_rated=later(rating > 0))
        people.append(person)
        # the same definition as liked_together's, which only knows films with 20+ earlier ratings
        theirs = {F["of_movie"].get(int(x)) for x in D["items"][lt_of[user]["loved"]]}
        theirs = {i for i in theirs if i is not None and F["cand"][i]}
        assert theirs == {i for i in person["later"] if in_data[i]}, "loved films differ from liked_together's"
        loves += len(person["later"])
        outside += sum(not in_data[i] for i in person["later"])
    say(f"People: {len(people):,} (half {half} of liked_together's test people). Later-loved candidate films: {loves:,}, "
        f"of which {outside:,} have under 20 earlier ratings, so liked_together.py would not count them; they are counted here.")
    return people


def write_input(path, F, people):
    path.parent.mkdir(parents=True, exist_ok=True)
    out = [f["i"] for f in F["films"] if not f["teach"] and not F["cand"][f["i"]]]
    path.write_text(json.dumps(dict(genres=GENRES, out=out, people=people,
                                    fame={int(i): round(float(F["fame"][i]), 4) for i in np.flatnonzero(F["cand"])})), encoding="utf-8")


# ---------------------------------------------------------------- the lists to compare with

def skips_ahead(F):
    """{film: earlier films of its series}."""
    series = {}
    for f in F["films"]:
        if f["s"]:
            series.setdefault(f["s"], []).append(f)
    return {f["i"]: [x["i"] for x in some if x["n"] < f["n"]] for some in series.values() for f in some
            if any(x["n"] < f["n"] for x in some)}


def blocks_of(F, people, rounds, inside):
    """Rounds grouped by genre, as liked_together has them. inside: candidates in the genre, else those outside it."""
    has = {g: np.array([g in f["g"] for f in F["films"]]) for g in GENRES}
    out = []
    for g in GENRES:
        rows = [i for i, r in enumerate(rounds) if r["genre"] == g]
        if not rows:
            continue
        items = np.flatnonzero(F["cand"] & (has[g] if inside else ~has[g]))
        where = np.full(F["n"], -1)
        where[items] = np.arange(len(items))
        open_ = np.ones((len(rows), len(items)), bool)
        for k, i in enumerate(rows):
            person = people[rounds[i]["p"]]
            at = where[person["seen"] + rounds[i]["shown"]]
            open_[k, at[at >= 0]] = False
        out.append(dict(genre=g, items=items, rows=np.array(rows), open=open_))
    return out


def no_skipping(F, blocks, people, rounds, history, earlier):
    """The app's series rule, put on a simple list: no film whose series has an earlier one they haven't seen."""
    out = []
    for b in blocks:
        where = np.full(F["n"], -1)
        where[b["items"]] = np.arange(len(b["items"]))
        sequels = [(where[f], e) for f, e in earlier.items() if where[f] >= 0]
        open_ = b["open"].copy()
        for k, i in enumerate(b["rows"]):
            seen = set(people[rounds[i]["p"]]["seen"]) if history else set()
            open_[k, [at for at, e in sequels if not seen.issuperset(e)]] = False
        out.append(dict(b, open=open_))
    return out


def two_and_one(n_rounds, inner, outer, pick):
    """Safe = the best in the genre, bridge = the best outside it, dare = the second in the genre."""
    out = np.full((n_rounds, 3), -1)
    for blocks, columns in ((inner, (0, 2)), (outer, (1,))):
        flat = pick(blocks)
        rows = np.concatenate([b["rows"] for b in blocks])
        for place, column in enumerate(columns):
            if flat.shape[1] > place:
                out[rows, column] = flat[:, place]
    return out


def mixed(F, a, quality):
    """wikipedia_popularity's mix: (1 - a) log views + a quality, standardised over the films on offer."""
    f = dict(V=F["V"], seen=F["seen"])
    return lambda blocks: wp.mixed_picks(blocks, f, CELL, quality, F["movie_of"], a)


def movielens(F, D, cfg):
    """liked_together's last-year favourites, lined up with the list. A film it doesn't count has no ratings."""
    pop, rated = lt.simple_score(D, cfg)
    none = lt.simple_score(dict(D, counts={k: np.zeros(1) for k in D["counts"]}, total_r=np.zeros(1)), cfg)
    all_pop, all_rated = np.full(F["n"], none[0][0], np.float32), np.full(F["n"], none[1][0], np.float32)
    for j, movie in enumerate(D["items"]):
        i = F["of_movie"].get(int(movie))
        if i is not None:
            all_pop[i], all_rated[i] = pop[j], rated[j]
    parts = (all_pop, all_rated)
    return lambda blocks: lt.picks_of(blocks, lambda j, b: lt.mix(parts, b["items"], cfg["w"]))


def baselines(F, people, rounds, D, shares):
    """The simple lists' picks for these rounds. They are the same with history and without."""
    with open(lt.CACHE / "settings.pkl", "rb") as file:
        cfg = __import__("pickle").load(file)["mix"]
    inner, outer = blocks_of(F, people, rounds, True), blocks_of(F, people, rounds, False)
    n = len(rounds)
    rng = np.random.default_rng([lt.SEED, 3])
    listq = np.where(F["cand"], F["listq"], np.nan)
    out = {BAR: two_and_one(n, inner, outer, mixed(F, shares["tone"], F["quality"])),
           "same, with the list's own quality": two_and_one(n, inner, outer, mixed(F, shares["list"], listq)),
           "MovieLens last-year mix": two_and_one(n, inner, outer, movielens(F, D, cfg)),
           "random": two_and_one(n, inner, outer, lambda blocks: lt.picks_of(blocks, lambda j, b: rng.random(b["open"].shape)))}
    earlier = skips_ahead(F)
    by_history = {}
    for name, history in (("history", True), ("fresh", False)):
        a, b = (no_skipping(F, blocks, people, rounds, history, earlier) for blocks in (inner, outer))
        by_history[name] = {"list to beat, series in order": two_and_one(n, a, b, mixed(F, shares["tone"], F["quality"]))}
    return out, by_history


# ---------------------------------------------------------------- measuring

def check_picks(F, people, rounds, picks):
    """Whatever the list: only candidates, none already seen or shown, none twice."""
    for r, row in zip(rounds, picks):
        real = [int(f) for f in row if f >= 0]
        assert all(F["cand"][f] for f in real), "a film that is no candidate was picked"
        assert not set(real) & (set(people[r["p"]]["seen"]) | set(r["shown"])), "a film already seen or shown was picked"
        assert len(set(real)) == len(real), "one film picked twice"


def measure(F, people, rounds, picks, many=None):
    """Per person: how often one of the three was later loved, and sums for the shares. many: keep only these people."""
    who = np.array([r["p"] for r in rounds])
    R = len(rounds)
    loved, rated, disliked = (np.zeros((R, 3), bool) for _ in range(3))
    for i, row in enumerate(picks):
        person = people[who[i]]
        for j, f in enumerate(row):
            if f >= 0:
                loved[i, j] = f in person["later"]
                rated[i, j] = f in person["later_rated"]
                disliked[i, j] = f in person["later_disliked"]
    real = picks >= 0
    at = np.maximum(picks, 0)
    top = {}
    for g in {r["genre"] for r in rounds}:
        pool = np.flatnonzero(F["cand"] & np.array([g in f["g"] for f in F["films"]]))
        top[g] = set(pool[np.argsort(-F["views"][pool], kind="stable")[:TOP]])
    overall = set(np.flatnonzero(F["cand"])[np.argsort(-F["views"][F["cand"]], kind="stable")[:TOP]])
    deep = np.array([[loved[i, j] and picks[i, j] not in overall for j in range(3)] for i in range(R)])
    deep_genre = np.array([[loved[i, j] and picks[i, j] not in top[rounds[i]["genre"]] for j in range(3)] for i in range(R)])
    measured, estimated = F["measured"][at] & real, F["estimated"][at] & real

    keep = np.ones(R, bool) if many is None else np.isin(who, many)
    ids, back = np.unique(who[keep], return_inverse=True)
    n = np.bincount(back)
    per = lambda v: np.bincount(back, weights=v[keep].astype(float), minlength=len(ids))
    mean = lambda v: per(v) / n
    out = dict(people=len(ids), rounds=int(keep.sum()), hit3=mean(loved.any(1)), deep=mean(deep.any(1)),
               deep_genre=mean(deep_genre.any(1)), hit3_measured=mean((loved & measured).any(1)),
               hit3_estimated=mean((loved & estimated).any(1)), rated=per(rated.sum(1)), disliked=per(disliked.sum(1)))
    for j, role in enumerate(ROLES):
        out["hit_" + role] = mean(loved[:, j])
        out["rated_" + role], out["disliked_" + role] = per(rated[:, j]), per(disliked[:, j])
        out["empty_" + role] = float((~real[keep, j]).mean())
        out["fame_" + role] = float(np.median(F["fame"][picks[keep, j][real[keep, j]]])) if real[keep, j].any() else float("nan")
    films, counts = np.unique(picks[keep][real[keep]], return_counts=True)
    out["films"], out["top"] = len(films), float(counts.max() / keep.sum()) if len(counts) else 0.0
    for kind, flag in (("measured", measured), ("estimated", estimated)):
        out["rated_" + kind], out["disliked_" + kind] = per((rated & flag).sum(1)), per((disliked & flag).sum(1))
    shown = real[keep].sum()
    out["new"] = float((F["year"][at][keep][real[keep]] >= NEW_FROM).sum() / max(shown, 1))
    out["guessed"] = float(estimated[keep].sum() / max(shown, 1))
    return out


def share(m, kind=""):
    tail = "_" + kind if kind else ""
    return m["disliked" + tail].sum() / max(m["rated" + tail].sum(), 1)


def share_gap(a, b, boot, kind=""):
    """lt.share_gap, for one pick or one kind of film."""
    tail = "_" + kind if kind else ""
    pick = lambda m: dict(rated=m["rated" + tail], disliked=m["disliked" + tail])
    return lt.share_gap(pick(a), pick(b), boot, "disliked")


HITS = [("hit@3", "hit3"), ("hit, safe pick", "hit_safe"), ("hit, bridge pick", "hit_bridge"), ("hit, dare pick", "hit_dare"),
        (f"hit@3 outside the {TOP} best known", "deep"), (f"hit@3 outside genre's {TOP} best", "deep_genre"),
        ("hit@3, measured films' hits only", "hit3_measured"), ("hit@3, estimated films' hits only", "hit3_estimated")]
DISLIKES = [("disliked, all picks", ""), ("disliked, safe pick", "safe"), ("disliked, bridge pick", "bridge"),
            ("disliked, dare pick", "dare"), ("disliked, measured films", "measured"), ("disliked, estimated films", "estimated")]


def table(say, title, M):
    """Every list's numbers, then the app minus each of the others with 95% ranges."""
    app = M["app"]
    boot = lt.draws(app["people"])
    say(f"\n{title}: {app['people']:,} people, {app['rounds']:,} rounds")
    names = list(M)
    say(f"  {'':<38}" + "".join(f"{('(' + str(i + 1) + ')'):>8}" for i in range(len(names))))
    say("  " + "   ".join(f"({i + 1}) {n}" for i, n in enumerate(names)))
    for label, key in HITS:
        say(f"  {label:<38}" + "".join(f"{lt.pc(M[n][key].mean()):>8}" for n in names))
    for label, kind in DISLIKES:
        say(f"  {label:<38}" + "".join(f"{lt.pc(share(M[n], kind)):>8}" for n in names))
    say(f"  {f'picks from {NEW_FROM} on':<38}" + "".join(f"{lt.pc(M[n]['new']):>8}" for n in names))
    say(f"  {'picks that are estimated films':<38}" + "".join(f"{lt.pc(M[n]['guessed']):>8}" for n in names))
    say("  app minus each, in points [95% range, resampling people]")
    say(f"  {'':<38}" + "".join(f"{'against (' + str(i + 1) + ')':<24}" for i in range(1, len(names))))
    for label, key in HITS:
        say(f"  {label:<38}" + "".join(f"{lt.pts(lt.gain(app[key], M[n][key], boot)):<24}" for n in names[1:]))
    for label, kind in DISLIKES:
        say(f"  {label:<38}" + "".join(f"{lt.pts(share_gap(app, M[n], boot, kind)):<24}" for n in names[1:]))


# ---------------------------------------------------------------- the run

def choose_shares(F, people, rounds):
    """40% or 60% quality for the list to beat, by its own hit@3 on these rounds."""
    inner, outer = blocks_of(F, people, rounds, True), blocks_of(F, people, rounds, False)
    out, seen = {}, {}
    for kind, quality in (("tone", F["quality"]), ("list", np.where(F["cand"], F["listq"], np.nan))):
        scores = {a: measure(F, people, rounds, two_and_one(len(rounds), inner, outer, mixed(F, a, quality)))["hit3"].mean()
                  for a in SHARES}
        out[kind] = max(scores, key=scores.get)
        seen[kind] = scores
    return out, seen


def run(cut, half, shares, variants, say, clock, cap=EVERY, keep=True):
    films = film_list()
    F = films_at(cut, films, say)
    people = people_at(cut, half, F, say)
    path = WORK / "rounds.json"
    write_input(path, F, people)
    clock("rounds input written")
    with ThreadPoolExecutor(WORKERS) as pool:
        done = dict(zip(variants, pool.map(lambda v: answers(path, v, WORK / f"app-picks-{v}.json", cap), variants)))
    clock("engine done")
    base = done["app"]
    rounds = base["rounds"]
    for v, d in done.items():
        assert [(r["p"], r["genre"]) for r in d["rounds"]] == [(r["p"], r["genre"]) for r in rounds], v
    say(f"Rounds (person x genre with a later-loved candidate that is no example poster): {base['eligible']:,}; "
        f"{len(rounds):,} of them answered{'' if len(rounds) == base['eligible'] else ', drawn with a fixed seed'}, the same for every list, scenario and variant.")
    for i, r in enumerate(rounds):
        r["shown"] = [int(x) for x in r["shown"]]
    if shares is None:
        shares, tried = choose_shares(F, people, rounds)
        for kind, label in (("tone", "film-tone's quality"), ("list", "the list's own quality")):
            say(f"List to beat, {label}: hit@3 by share of quality "
                + ", ".join(f"{a}: {lt.pc(v).strip()}" for a, v in tried[kind].items()) + f". Frozen: {shares[kind]}.")
        if keep:
            SHARE.write_text(json.dumps(shares), encoding="utf-8")
    else:
        say(f"List to beat, share of quality frozen at 2022: {shares['tone']} (with the list's own quality: {shares['list']}).")
    D = lt.load(cut, "data")
    same, by_history = baselines(F, people, rounds, D, shares)
    for d in done.values():  # each variant shows its own examples
        for s in ("history", "fresh"):
            check_picks(F, people, d["rounds"], np.array([r[s]["picks"] for r in d["rounds"]]))
    for picks in list(same.values()) + [p for some in by_history.values() for p in some.values()]:
        check_picks(F, people, rounds, picks)
    many = [p for p, person in enumerate(people) if len(person["loved"]) >= MANY]
    picks_of = lambda v, s: np.array([r[s]["picks"] for r in done[v]["rounds"]])

    for scenario, label in (("history", "WITH HISTORY (ratings before the date, imported as a file)"),
                            ("fresh", "NEW VISITOR (told 0, no history; films already seen left out of every list)")):
        lists = {"app": picks_of("app", scenario), BAR: same[BAR], **by_history[scenario],
                 **{n: p for n, p in same.items() if n != BAR}}
        say(f"\n{'=' * 100}\n{label}")
        table(say, "Everyone", {n: measure(F, people, rounds, p) for n, p in lists.items()})
        table(say, f"People with {MANY}+ loved films before the date",
              {n: measure(F, people, rounds, p, many) for n, p in lists.items()})
        m = measure(F, people, rounds, lists["app"])
        matches = [[r[scenario]["match"][j] for r in rounds if r[scenario]["match"][j] is not None] for j in range(3)]
        say("\n  The app's roles: empty " + ", ".join(f"{role} {lt.pc(m['empty_' + role]).strip()}" for role in ROLES)
            + ". Mean match (cosine to taste) " + ", ".join(f"{role} {np.mean(x):.3f}" for role, x in zip(ROLES, matches)) + ".")

    if len(variants) > 1:
        say(f"\n{'=' * 100}\nVARIANTS. Tuning half only.")
        for scenario, label in (("history", "with history"), ("fresh", "new visitor")):
            M = {v: measure(F, people, rounds, picks_of(v, scenario)) for v in variants}
            boot = lt.draws(M["app"]["people"])
            bar = measure(F, people, rounds, same[BAR])
            say(f"\n{label}. Each row minus the app, and minus the list to beat, in points [95% range]")
            say(f"  {'':<38}{'hit@3':>7}{'safe':>7}{'bridge':>7}{'dare':>7}{'disliked':>9}{'outside':>8}  "
                f"{'hit@3 minus app':<22}{'disliked minus app':<22}{'hit@3 minus list':<22}{'disliked minus list':<22}")
            for v, name in ABLATIONS:
                m = M[v]
                say(f"  {name:<38}{lt.pc(m['hit3'].mean()):>7}{lt.pc(m['hit_safe'].mean()):>7}{lt.pc(m['hit_bridge'].mean()):>7}"
                    f"{lt.pc(m['hit_dare'].mean()):>7}{lt.pc(share(m)):>9}{lt.pc(m['deep'].mean()):>8}  "
                    f"{lt.pts(lt.gain(m['hit3'], M['app']['hit3'], boot)):<22}{lt.pts(share_gap(m, M['app'], boot)):<22}"
                    f"{lt.pts(lt.gain(m['hit3'], bar['hit3'], boot)):<22}{lt.pts(share_gap(m, bar, boot)):<22}")
            say(f"\n{label}. Per pick: disliked, how varied, and each pick minus the list's in points [95% range]")
            say(f"  {'':<38}{'dis s':>6}{'dis b':>6}{'dis d':>6}{'films':>7}{'top':>5}{'dare fame':>10}  "
                f"{'safe minus list':<22}{'bridge minus list':<22}{'dare minus list':<22}")
            for v, name in [(BAR, "the list to beat")] + ABLATIONS:
                m = bar if v == BAR else M[v]
                say(f"  {name:<38}" + "".join(f"{lt.pc(share(m, r)):>6}" for r in ROLES)
                    + f"{m['films']:>7}{100 * m['top']:>4.0f}%{m['fame_dare']:>10.2f}  "
                    + ("" if v == BAR else "".join(f"{lt.pts(lt.gain(m['hit_' + r], bar['hit_' + r], boot)):<22}" for r in ROLES)))
    clock("measured")


NOTE = """Note: the feel and quality of estimated films were made by film-tone from later Wikipedia text, so their numbers
know something of the future. The same is true of the text behind every film's feel words and 40 scales. MovieLens
users are not the app's visitors, and a film someone never rated counts as a miss, however much they'd like it."""


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--final", action="store_true", help="January 2023 on the other half. Run once.")
    ap.add_argument("--quick", action="store_true", help=f"{CAP:,} rounds of the tuning half, printed only.")
    args = ap.parse_args()
    final = args.final
    if final and args.quick:
        raise SystemExit("The final look answers every round.")
    sys.stdout.reconfigure(encoding="utf-8")
    start, lines = time.time(), []

    def say(text=""):
        print(text, flush=True)
        lines.append(text)

    def clock(what):
        print(f"[{time.time() - start:5.0f}s] {what}", file=sys.stderr, flush=True)

    cut, half = FINAL if final else TUNE
    if final:
        if not SHARE.exists():
            raise SystemExit("Run without --final first: it freezes the list to beat.")
        say(f"\n\n{'#' * 100}\nFINAL LOOK: {cut}, the other half. Settings frozen on the 2022 tuning half.")
        run(cut, half, json.loads(SHARE.read_text(encoding="utf-8")), ["app"], say, clock)
        with open(OUT, "a", encoding="utf-8") as f:
            f.write("\n".join(lines) + "\n")
    else:
        say(f"TUNING HALF, {cut}. Not the final score: that is --final, at {FINAL[0]} on the other half.")
        say(NOTE)
        run(cut, half, None, [v for v, _ in ABLATIONS], say, clock, CAP if args.quick else EVERY, not args.quick)
        if args.quick:
            return
        old = OUT.read_text(encoding="utf-8") if OUT.exists() else ""
        kept = old[old.index("\n\n" + "#" * 100):] if "\nFINAL LOOK" in old else ""  # a final score is never written over
        OUT.write_text("\n".join(lines) + "\n" + kept, encoding="utf-8")
    clock(f"written to {OUT}")


if __name__ == "__main__":
    main()
