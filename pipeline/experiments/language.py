"""Is a film's original language a preference of its own? Films only. docs/research/language-preference.md

    python -X utf8 pipeline/experiments/language.py fetch   original languages from Wikidata (P364), cached
    python -X utf8 pipeline/experiments/language.py         the tests; writes docs/research/language-preference-results.txt
    node pipeline/experiments/language.js                   the two simulated versions (needs the line above first)
    python -X utf8 pipeline/experiments/language.py         again, to put the simulation into the results file

Needs web/more-films.js, Node, raw/ml-32m and raw/wikipedia. Nothing from MovieLens goes into web/. One process.

DECLARED BEFORE THE FIRST LOOK
Language of a film: Wikidata P364. If any value has preferred rank, only those count. Dialects are folded (English;
Chinese = Mandarin, Cantonese and the like). NON-ENGLISH = English is not among them. A film in English and another
language counts as English. A film is "in language L" if L is among its values and English is not. No value: left out.
Sensitivity: non-English = any value other than English.

Hypotheses
  H1 (watching)  A person's past lean to non-English films, beyond what the fame, genre and era of their films give,
                 predicts which non-English films they rate later, over fame, quality, genre, era, their own past leans
                 to fame, quality, year and genres, and the app's taste match.
  H2 (languages) The same for single languages with 25+ candidate films.
  H3 (enjoyment) People differ in how much they enjoy non-English films, by more than chance.
  H4 (vectors)   The app's vectors do not already hold language.

People
  H1, H2, H4: 20+ catalog films rated before 1 January 2020 and 3+ candidate films rated 30+ days after it.
  H3: 30+ catalog films rated (any date), of whom 30,000 drawn with a fixed seed.
  Halves: liked_together.half_of. Models are fitted on half 0 and judged on half 1.

Models (H1). Conditional logit: one later-rated film against 5 films the person never rated, of the same main genre,
era, fame quarter and quality third. At most 40 later films a person. "Main genre" is the first in film_facts.TELLING.
  BASE   fame, log of earlier MovieLens ratings, quality, year, genres, non-English
  PAST   BASE + each of fame, popularity, quality, year and genres times the person's past lean to it
  MATCH  PAST + cosine to the taste the app would build from their file
  LANG   MATCH + non-English times the person's past language lean
The lean is sum(is non-English - share expected in its cell) / (films + 20). Cell: main genre, era, popularity third,
shares taken over everyone's ratings before the date.

"MEANINGFUL"
  Watching: LANG has lower held-out log loss than MATCH (95% range over people above 0) AND someone at the 90th
  percentile of the lean has at least 1.5 times the odds, against the median person, of taking a non-English film over
  an otherwise equal English one.
  Enjoyment: split-half reliability of a person's non-English effect is 0.3 or more, above every placebo, AND its true
  spread between people is 0.2 stars or more.
  Yes: both. Unclear: one. No: neither.
A version for the app (language.js) may cost at most 0.5 point of hits and add at most 1 point of disliked picks.

ADDED AFTER THE FIRST RESULTS: the placebos for H1, and the counts of languages too small to test.
"""
import json, os, pathlib, sys, time, urllib.parse, urllib.request, urllib.error

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path[:0] = [str(HERE), str(HERE.parent)]
WORK = ROOT / "raw" / "films"
CACHE = WORK / "languages.json"
AGENT = "SofaSays/1.0 (https://github.com/shehzanwar)"
BATCH = 400


def film_ids():
    import subprocess
    got = subprocess.run(["node", str(HERE / "app_picks.js"), "--list"], capture_output=True, check=True).stdout
    return [f["id"] for f in json.loads(got.decode("utf-8")) if f["id"]]


def sparql(query):
    req = urllib.request.Request("https://query.wikidata.org/sparql",
                                 data=urllib.parse.urlencode({"query": query, "format": "json"}).encode(),
                                 headers={"User-Agent": AGENT, "Accept": "application/sparql-results+json"})
    for attempt in range(4):
        try:
            with urllib.request.urlopen(req, timeout=90) as r:
                return json.load(r)["results"]["bindings"]
        except urllib.error.HTTPError as e:
            if e.code not in (429, 500, 502, 503, 504) or attempt == 3:
                raise
            wait = int(e.headers.get("Retry-After") or 30)
            print("waiting", wait, "s after", e.code, flush=True)
            time.sleep(wait)


def fetch():
    """{imdb id: {wikidata item: [[language label, rank]]}}. Only asks for ids not yet saved."""
    saved = json.loads(CACHE.read_text(encoding="utf-8")) if CACHE.exists() else {}
    todo = [i for i in film_ids() if i not in saved]
    print(len(todo), "ids to ask for", flush=True)
    for a in range(0, len(todo), BATCH):
        ids = todo[a:a + BATCH]
        q = ("SELECT ?imdb ?item ?label ?rank WHERE { VALUES ?imdb { " + " ".join(f'"{i}"' for i in ids) + " } "
             "?item wdt:P345 ?imdb . OPTIONAL { ?item p:P364 ?s . ?s ps:P364 ?lang ; wikibase:rank ?rank . "
             'OPTIONAL { ?lang rdfs:label ?en . FILTER(LANG(?en) = "en") } BIND(COALESCE(?en, STR(?lang)) AS ?label) } }')
        got = {i: {} for i in ids}
        for b in sparql(q):
            item = got[b["imdb"]["value"]].setdefault(b["item"]["value"].rsplit("/", 1)[1], [])
            if "label" in b:
                item.append([b["label"]["value"], b["rank"]["value"].rsplit("#", 1)[1].replace("Rank", "")])
        saved.update(got)
        part = CACHE.with_suffix(".part")
        part.write_text(json.dumps(saved, ensure_ascii=False), encoding="utf-8")
        os.replace(part, CACHE)
        print(f"{min(a + BATCH, len(todo))}/{len(todo)}", flush=True)
        time.sleep(2)


if __name__ == "__main__" and sys.argv[1:] == ["fetch"]:
    fetch()
    sys.exit()


import collections, subprocess
import app_picks as ap  # imports liked_together first, which limits the maths threads
import liked_together as lt
import numpy as np
from film_facts import TELLING

OUT = ROOT / "docs" / "research" / "language-preference-results.txt"
DIR = WORK / "language"
SEED, CUT, NEG, MAXPOS, SHRINK, ENJOY_PEOPLE = 11, "2020-01-01", 5, 40, 20, 30000
CHINESE = ("Chinese", "Mandarin", "Cantonese", "Putonghua", "Hokkien")
NONE = ("no linguistic", "silent", "multiple languages", "intertitle", "undetermined", "no language")
ERAS, ERA_NAMES = (1980, 1995, 2005, 2015), ("before 1980", "1980-94", "1995-2004", "2005-14", "2015 on")
LINES = []


def say(text=""):
    print(text, flush=True)
    LINES.append(text)


def pc(x):
    return f"{100 * x:.1f}%"


def family(label):
    if "English" in label:
        return "English"
    if any(c in label for c in CHINESE):
        return "Chinese"
    for x in ("French", "Spanish", "German", "Portuguese", "Arabic", "Greek"):
        if x in label:
            return x
    return label


def languages(films):
    """For each film: the set of language families, or None if Wikidata gives none."""
    saved = json.loads(CACHE.read_text(encoding="utf-8"))
    wd = json.loads((WORK / "wikidata.json").read_text(encoding="utf-8"))["films"]
    out, several_items = [], 0
    for f in films:
        items = saved.get(f["id"] or "", {})
        if len(items) > 1:
            several_items += 1
            known = [q for q in items if q in wd]
            items = {q: items[q] for q in (known or items)}
        values = [v for item in items.values() for v in item if v[1] != "Deprecated"]
        best = [v for v in values if v[1] == "Preferred"] or values
        got = {family(label) for label, _ in best if not any(n in label.lower() for n in NONE)}
        out.append(got or None)
    return out, several_items


def catalog():
    films = ap.film_list()
    js = ("const A=require('./pipeline/experiments/app_picks.js'),E=require('./web/engine.js');const f=A.longList();"
          "E.prepare(f);console.log(JSON.stringify(f.map(x=>({u:Array.from(x.u),r:x.r??x.q}))))")
    got = json.loads(subprocess.run(["node", "-e", js], cwd=ROOT, capture_output=True, check=True).stdout)
    for f, g in zip(films, got):
        f["r"] = g["r"]
    U = np.array([g["u"] for g in got], np.float32)
    lang, several_items = languages(films)
    n = len(films)
    C = dict(films=films, U=U, lang=lang, n=n, several_items=several_items,
             known=np.array([x is not None for x in lang]),
             ne=np.array([x is not None and "English" not in x for x in lang]),
             ne_any=np.array([x is not None and x != {"English"} for x in lang]),
             suggest=np.array([not f["teach"] for f in films]), k=np.array([f["k"] for f in films]),
             r=np.array([f["r"] for f in films]), q=np.array([f["q"] for f in films]),
             year=np.array([f["y"] for f in films]),
             G=np.array([[g in f["g"] for g in ap.GENRES] for f in films], float))
    C["main"] = np.array([next((TELLING.index(g) for g in TELLING if g in f["g"]), len(TELLING)) for f in films])
    C["era"] = np.searchsorted(ERAS, C["year"], side="right")
    C["of"] = {L: np.array([x is not None and L in x and "English" not in x for x in lang])
               for L in sorted({l for x in lang if x for l in x} - {"English"})}
    return C


# ---------------------------------------------------------------- A. the catalog

def part_a(C):
    S = np.flatnonzero(C["suggest"])
    films, ne = C["films"], C["ne"]
    say("A. THE CATALOG")
    say(f"Films in the list {C['n']:,}, suggestable {len(S):,}. No language on Wikidata: {(~C['known']).sum():,} of all "
        f"({pc(C['known'].mean())} covered), {(~C['known'][S]).sum()} of the suggestable ({pc(C['known'][S].mean())} covered). "
        f"IMDb ids on more than one Wikidata item: {C['several_items']}.")
    multi = np.array([x is not None and len(x) > 1 for x in C["lang"]])
    mixed_en = np.array([bool(m and "English" in x) for m, x in zip(multi, C["lang"])])
    say(f"Several languages: {multi.sum():,} of all, {multi[S].sum():,} of the suggestable. With English among them "
        f"(counted as English): {mixed_en.sum():,} of all, {mixed_en[S].sum():,} of the suggestable.")
    say(f"Non-English: {pc(ne[C['known']].mean())} of all, {ne[S].sum():,} suggestable ({pc(ne[S].mean())}); "
        f"counting any other language, {C['ne_any'][S].sum():,} ({pc(C['ne_any'][S].mean())}).")
    top = collections.Counter({L: int(v[S].sum()) for L, v in C["of"].items()})
    say("Suggestable films by language (English absent): " + ", ".join(f"{L} {c}" for L, c in top.most_common(12)))

    def shares(title, groups):
        say(f"\n  {title:<22}{'suggestable':>12}{'non-English':>13}{'share':>8}")
        for name, m in groups:
            say(f"  {name:<22}{m.sum():>12,}{ne[m].sum():>13,}{pc(ne[m].mean()) if m.any() else '-':>8}")
    s = C["suggest"]
    k, r = C["k"], C["r"]
    bands = [(0, .35), (.35, .5), (.5, .65), (.65, .8), (.8, 1.01)]
    shares("fame (k)", [(f"{a:.2f} to {min(b, 1):.2f}", s & (k >= a) & (k < b)) for a, b in bands])
    cuts = np.quantile(r[S], [.25, .5, .75])
    qb = np.searchsorted(cuts, r, side="right")
    shares("quality (r), quarters", [(f"quarter {i + 1}", s & (qb == i)) for i in range(4)])
    shares("genre (any listed)", [(g, s & (C["G"][:, j] > 0)) for j, g in enumerate(ap.GENRES)])
    shares("era", [(name, s & (C["era"] == i)) for i, name in enumerate(ERA_NAMES)])

    med = np.median(k[S])
    say(f"\nTangle. Median fame of suggestable films: English {np.median(k[S][~ne[S]]):.2f}, non-English "
        f"{np.median(k[S][ne[S]]):.2f}. Correlation of non-English with fame {np.corrcoef(k[S], ne[S])[0, 1]:+.2f}, "
        f"with quality {np.corrcoef(r[S], ne[S])[0, 1]:+.2f}, with year {np.corrcoef(C['year'][S], ne[S])[0, 1]:+.2f}.")
    say(f"Chance a non-English film is better known than an English one (0.5 = no tangle): {auc(k[S], ne[S]):.2f}.")
    say(f"\nFor a second blind test (overall median fame {med:.2f}). Cells: suggestable films.")
    hi = np.quantile(k[S], .75)
    say(f"  {'':<34}{'English':>9}{'non-English':>13}")
    for name, m in ((f"lesser known (k < {med:.2f})", k < med), (f"well known (k >= {med:.2f})", k >= med),
                    (f"top quarter fame (k >= {hi:.2f})", k >= hi), ("k < 0.35", k < .35), ("k >= 0.80", k >= .8)):
        say(f"  {name:<34}{(s & m & ~ne & C['known']).sum():>9,}{(s & m & ne).sum():>13,}")
    good = r >= np.median(r[S])
    say(f"  with quality at or above the median: lesser-known English {(s & (k < med) & good & ~ne & C['known']).sum():,}, "
        f"well-known non-English {(s & (k >= med) & good & ne).sum():,}.")
    say("  Well-known non-English (top 15 by fame): " + "; ".join(
        f"{films[i]['t']} ({films[i]['y']})" for i in sorted(S[ne[S]], key=lambda i: -k[i])[:15]))


def spot_check(C):
    rng = np.random.default_rng(SEED)
    S = C["suggest"]
    multi = np.array([x is not None and len(x) > 1 and "English" in x for x in C["lang"]])
    say("\nSpot check, 20 suggestable films drawn with a fixed seed: 10 non-English, 5 mixed with English, 5 English only.")
    for m, n in ((S & C["ne"], 10), (S & multi, 5), (S & C["known"] & ~C["ne"] & ~multi, 5)):
        for i in rng.choice(np.flatnonzero(m), n, replace=False):
            say(f"  {C['films'][i]['t']} ({C['films'][i]['y']}): {', '.join(sorted(C['lang'][i]))}")


# ---------------------------------------------------------------- maths

def auc(score, label):
    order = np.argsort(score, kind="stable")
    ranks = np.empty(len(score))
    _, first, count = np.unique(score[order], return_index=True, return_counts=True)
    ranks[order] = np.repeat(first + (count + 1) / 2, count)
    n1 = label.sum()
    return (ranks[label.astype(bool)].sum() - n1 * (n1 + 1) / 2) / (n1 * (len(label) - n1))


def logistic(X, y, lam=1.0):
    w = np.zeros(X.shape[1])
    for _ in range(25):
        p = 1 / (1 + np.exp(-np.clip(X @ w, -30, 30)))
        H = (X * (p * (1 - p))[:, None]).T @ X + lam * np.eye(len(w))
        step = np.linalg.solve(H, X.T @ (y - p) - lam * w)
        w += step
        if np.abs(step).max() < 1e-7:
            break
    return w


def clogit(X, lam=1.0, steps=30):
    """X: sets x (1 + NEG) x features, the chosen film first. Returns weights."""
    w = np.zeros(X.shape[2])
    for _ in range(steps):
        e = X @ w
        p = np.exp(e - e.max(1, keepdims=True))
        p /= p.sum(1, keepdims=True)
        mean = np.einsum("sa,saf->sf", p, X)
        grad = (X[:, 0] - mean).sum(0) - lam * w
        H = lam * np.eye(len(w))
        for a in range(X.shape[1]):
            d = X[:, a] - mean
            H += (d * p[:, a:a + 1]).T @ d
        step = np.linalg.solve(H, grad)
        w += step
        if np.abs(step).max() < 1e-7:
            break
    return w


def losses(X, w):
    """(log loss per set, share of the other films ranked below the chosen one)."""
    e = X @ w
    top = e.max(1, keepdims=True)
    loss = np.log(np.exp(e - top).sum(1)) + top[:, 0] - e[:, 0]
    above = (e[:, :1] > e[:, 1:]).mean(1) + .5 * (e[:, :1] == e[:, 1:]).mean(1)
    return loss, above


def by_person(v, who, n):
    return np.bincount(who, weights=v, minlength=n) / np.maximum(np.bincount(who, minlength=n), 1)


def boot(v, draws=1000):
    rng = np.random.default_rng(SEED)
    got = np.array([v[rng.integers(0, len(v), len(v))].mean() for _ in range(draws)])
    return np.quantile(got, [.025, .975])


def span(v, fmt="{:+.4f}"):
    lo, hi = boot(v)
    return f"{fmt.format(v.mean())} [{fmt.format(lo)}, {fmt.format(hi)}]"


# ---------------------------------------------------------------- people at the date

def people_data(C):
    """Everyone's catalog ratings, and for B the people with enough before and after."""
    u, m, r, t = lt.load_ratings()
    F = ap.films_at(CUT, C["films"], say)
    at = np.full(int(max(m.max(), max(F["of_movie"]))) + 1, -1)
    for movie, i in F["of_movie"].items():
        at[movie] = i
    i = at[m]
    keep = i >= 0
    u, i, r, t = u[keep], i[keep], r[keep].astype(np.float32), t[keep]
    order = np.argsort(u, kind="stable")
    return F, u[order], i[order].astype(np.int32), r[order], t[order]


def history_facts(C, F, u, i, t):
    """Popularity on MovieLens before the date, its third, and each film's expected non-English share."""
    early = t < lt.stamp(CUT)
    count = np.bincount(i[early], minlength=C["n"]).astype(float)
    pop = np.log10(1 + count)
    # thirds by ratings, not by films: a third of all watching falls on each
    order = np.argsort(count, kind="stable")
    third = np.empty(C["n"], int)
    third[order] = np.minimum((np.cumsum(count[order]) / count.sum() * 3).astype(int), 2)
    cell = (C["main"] * 100 + C["era"] * 10 + third)
    return pop, cell


def expected(C, cell, i_early, flag):
    """Share of ratings in the film's cell that are of flagged films, pulled toward the overall share."""
    use = C["known"][i_early]
    c = cell[i_early][use]
    size = int(cell.max()) + 1
    n, x = np.bincount(c, minlength=size), np.bincount(c, weights=flag[i_early][use].astype(float), minlength=size)
    all_share = x.sum() / n.sum()
    return ((x + 20 * all_share) / (n + 20))[cell]


def build_sets(C, F, u, i, r, t, pop, cell, langs):
    stamp = lt.stamp(CUT)
    early, late = t < stamp, t >= stamp + 30 * lt.DAY
    cand = F["cand"] & C["known"]
    size = int(u.max()) + 1
    n_early = np.bincount(u[early], minlength=size)
    n_late = np.bincount(u[late & cand[i]], minlength=size)
    who = np.flatnonzero((n_early >= 20) & (n_late >= 3))
    fame = F["fame"]
    famec = np.searchsorted(np.quantile(fame[cand], [.25, .5, .75]), fame, side="right")
    qualc = np.searchsorted(np.quantile(C["r"][cand], [1 / 3, 2 / 3]), C["r"], side="right")
    strata = C["main"] * 1000 + C["era"] * 100 + famec * 10 + qualc
    pools = {s: np.flatnonzero(cand & (strata == s)) for s in np.unique(strata[cand])}

    flags = {"nonEng": C["ne"], **langs}
    expect = {L: expected(C, cell, i[early], f) for L, f in flags.items()}
    # the person's other leans: how far their films sit from everyone's, shrunk the same way
    traits = dict(fame=C["k"], pop=pop, quality=C["r"], year=C["year"] / 10.0)
    traits["fame"] = fame
    usual = {k: v[i[early]].mean() for k, v in traits.items()}
    usual["fame"] = .6  # fame is only known for candidates, so the fame lean is taken over those, from a middle value
    gshare = C["G"][i[early]].mean(0)

    rng = np.random.default_rng(SEED)
    a, b = np.searchsorted(u, who), np.searchsorted(u, who, side="right")
    sets, owner, lean, drop, total = [], [], collections.defaultdict(list), 0, 0
    for p, (x, y) in enumerate(zip(a, b)):
        films, rating, when = i[x:y], r[x:y], t[x:y]
        h = films[when < stamp]
        hk = h[C["known"][h]]
        for L, f in flags.items():
            lean[L].append((f[hk].sum() - expect[L][hk].sum()) / (len(hk) + SHRINK))
        for key, v in traits.items():
            use = h[F["cand"][h]] if key == "fame" else h
            lean[key].append((v[use] - usual[key]).sum() / (len(use) + SHRINK))
        lean["genre"].append((C["G"][h] - gshare).sum(0) / (len(h) + SHRINK))
        # the taste the app would build from this history
        score = rating[when < stamp]
        bar = max(lt.LIKE, min(float(score.mean()), 9))
        q = np.zeros(C["U"].shape[1], np.float32)
        for mask, w in ((score >= bar, .35), (score <= 4, -.2)):
            if mask.any():
                v = C["U"][h[mask]].mean(0)
                q += w * v / (np.linalg.norm(v) or 1)
        lean["taste"].append(q / (np.linalg.norm(q) or 1))
        rated = set(films.tolist())
        later = films[(when >= stamp + 30 * lt.DAY) & cand[films]]
        if len(later) > MAXPOS:
            later = rng.choice(later, MAXPOS, replace=False)
        for f in later:
            total += 1
            pool = pools[strata[f]]
            free = pool[[z not in rated for z in pool]]
            if not len(free):
                drop += 1
                continue
            sets.append(np.concatenate([[f], rng.choice(free, NEG, replace=len(free) < NEG)]))
            owner.append(p)
    lean = {k: np.array(v) for k, v in lean.items()}
    half = np.array([lt.half_of(int(x)) for x in who])
    return dict(who=who, sets=np.array(sets), owner=np.array(owner), lean=lean, half=half, cand=cand, fame=fame,
                dropped=drop, total=total, late=int(late.sum()))


def features(C, F, D, pop, flag, lean_name, model):
    s, who = D["sets"], D["owner"]
    L = D["lean"]
    cols = [D["fame"][s], pop[s], C["r"][s], C["year"][s] / 10.0] + [C["G"][s, j] for j in range(len(ap.GENRES))]
    cols.append(flag[s].astype(float))
    if model != "BASE":
        for key, v in (("fame", D["fame"]), ("pop", pop), ("quality", C["r"]), ("year", C["year"] / 10.0)):
            cols.append((v[s] - v[D["cand"]].mean()) * L[key][who][:, None])
        cols.append(np.einsum("saj,sj->sa", C["G"][s], L["genre"][who]))
    if model in ("MATCH", "LANG"):
        cols.append(np.einsum("saj,sj->sa", C["U"][s], L["taste"][who]))
    if model == "LANG":
        cols.append(flag[s].astype(float) * L[lean_name][who][:, None])
    X = np.stack(cols, axis=2)
    return X - X[:, :1]  # only differences within a set matter


def fit_and_judge(C, F, D, pop, flag, lean_name, models):
    train, test = D["half"][D["owner"]] == 0, D["half"][D["owner"]] == 1
    ids = np.unique(D["owner"][test])
    back = np.searchsorted(ids, D["owner"][test])
    out = {}
    for name in models:
        X = features(C, F, D, pop, flag, lean_name, name)
        scale = X[train].std(axis=(0, 1))
        scale[scale == 0] = 1
        w = clogit(X[train] / scale, lam=1.0)
        loss, above = losses(X[test] / scale, w)
        out[name] = dict(w=w / scale, loss=by_person(loss, back, len(ids)), auc=by_person(above, back, len(ids)),
                         setloss=loss)
    return out, ids


def odds(D, out, lean_name, half=1):
    """exp(b x (90th percentile lean - median lean)): how much more a strong leaner takes such a film."""
    lean = D["lean"][lean_name][D["half"] == half]
    b = out["LANG"]["w"][-1]
    p50, p90 = np.quantile(lean, [.5, .9])
    return np.exp(b * (p90 - p50)), p50, p90


def odds_range(C, F, D, pop, flag, lean_name, draws=200):
    """Bootstrap over fitting people: one Newton step from the fit, reweighted (the usual influence approximation)."""
    train = D["half"][D["owner"]] == 0
    X = features(C, F, D, pop, flag, lean_name, "LANG")[train]
    scale = X.std(axis=(0, 1))
    scale[scale == 0] = 1
    X = X / scale
    w = clogit(X)
    e = X @ w
    p = np.exp(e - e.max(1, keepdims=True))
    p /= p.sum(1, keepdims=True)
    mean = np.einsum("sa,saf->sf", p, X)
    H = np.eye(len(w))
    for a in range(X.shape[1]):
        d = X[:, a] - mean
        H += (d * p[:, a:a + 1]).T @ d
    g = X[:, 0] - mean
    _, back = np.unique(D["owner"][train], return_inverse=True)
    G = np.stack([np.bincount(back, weights=g[:, j]) for j in range(g.shape[1])], 1)
    infl = np.linalg.solve(H, G.T)[-1] / scale[-1]
    rng = np.random.default_rng(SEED)
    P = len(infl)
    bs = w[-1] / scale[-1] + np.array([((np.bincount(rng.integers(0, P, P), minlength=P) - 1) * infl).sum() for _ in range(draws)])
    lean = D["lean"][lean_name][D["half"] == 1]
    p50, p90 = np.quantile(lean, [.5, .9])
    return np.exp(np.quantile(bs, [.025, .975]) * (p90 - p50))


def part_b(C, F, D, pop):
    say(f"\n\nB. DOES LANGUAGE PREDICT WHAT SOMEONE WATCHES NEXT? Ratings before {CUT} are the history.")
    n0, n1 = int((D["half"] == 0).sum()), int((D["half"] == 1).sum())
    say(f"People {len(D['who']):,} (fitting {n0:,}, held out {n1:,}). Candidates {D['cand'].sum():,}, of them "
        f"non-English {(D['cand'] & C['ne']).sum():,}. Later-rated films used {len(D['sets']):,} of {D['total']:,} "
        f"(no matched unrated film for {D['dropped']:,}). Each against {NEG} matched films.")
    s, who = D["sets"], D["owner"]
    test = D["half"][who] == 1
    ne = C["ne"]
    say(f"Non-English share, held-out people: films they later rated {pc(ne[s[test, 0]].mean())}, matched films they "
        f"never rated {pc(ne[s[test, 1:]].mean())}.")
    lean = D["lean"]["nonEng"]
    cuts = np.quantile(lean[D["half"] == 1], [1 / 3, 2 / 3, .9])
    say(f"The lean (share above expected, shrunk): median {np.median(lean):+.3f}, 10th percentile "
        f"{np.quantile(lean, .1):+.3f}, 90th {np.quantile(lean, .9):+.3f}.")
    say(f"  {'held-out people by past lean':<30}{'people':>8}{'later films':>12}{'matched unrated':>17}{'ratio':>7}")
    groups = [("lowest third", lambda x: x < cuts[0]), ("middle third", lambda x: (x >= cuts[0]) & (x < cuts[1])),
              ("highest third", lambda x: x >= cuts[1]), ("top tenth", lambda x: x >= cuts[2])]
    for name, g in groups:
        people = (D["half"] == 1) & g(lean)
        m = people[who]
        a, b = ne[s[m, 0]].mean(), ne[s[m, 1:]].mean()
        say(f"  {name:<30}{people.sum():>8,}{pc(a):>12}{pc(b):>17}{a / b:>7.2f}")

    models = ("BASE", "PAST", "MATCH", "LANG")
    out, ids = fit_and_judge(C, F, D, pop, ne, "nonEng", models)
    say("\n  Held-out people. Log loss (lower is better) and AUC within a set of 1 + 5; chance: 1.792 and 0.500.")
    for name in models:
        say(f"  {name:<8}log loss {out[name]['loss'].mean():.4f}   AUC {out[name]['auc'].mean():.4f}")
    gain = out["MATCH"]["loss"] - out["LANG"]["loss"]
    say(f"  LANG against MATCH, loss saved per person: {span(gain)}")
    say(f"  LANG against MATCH, AUC gained:            {span(out['LANG']['auc'] - out['MATCH']['auc'])}")
    say(f"  MATCH against PAST, loss saved (for scale): {span(out['PAST']['loss'] - out['MATCH']['loss'])}")
    for third, g in zip(("lowest", "middle", "highest"), (g for _, g in groups[:3])):
        say(f"  LANG against MATCH, {third} third by lean: {span(gain[g(lean)[ids]])}")
    o, p50, p90 = odds(D, out, "nonEng")
    lo, hi = odds_range(C, F, D, pop, ne, "nonEng")
    say(f"  Odds of a non-English film, lean at the 90th percentile ({p90:+.3f}) against the median ({p50:+.3f}): "
        f"{o:.2f} times [{lo:.2f}, {hi:.2f}].")
    ok = bool(boot(gain)[0] > 0 and o >= 1.5)
    say(f"  Watching rule (range above 0 and odds 1.5 or more): {'MET' if ok else 'NOT MET'}.")

    anyne = C["ne_any"]
    lean_any = expected_lean(C, F, D, anyne)
    D["lean"]["any"] = lean_any
    out2, ids2 = fit_and_judge(C, F, D, pop, anyne, "any", ("MATCH", "LANG"))
    say(f"  Sensitivity, any other language counts: loss saved {span(out2['MATCH']['loss'] - out2['LANG']['loss'])}, "
        f"odds {odds(D, out2, 'any')[0]:.2f}.")
    # the same test on made-up 'languages': English films, as many in each genre, era and popularity cell
    cell = D["raw"][3]
    fakes = []
    for seed in range(3):
        g = np.random.default_rng([SEED, seed])
        fake = np.zeros(C["n"], bool)
        for c in np.unique(cell[C["ne"]]):
            pool = np.flatnonzero(C["known"] & ~C["ne"] & (cell == c))
            fake[g.choice(pool, min((C["ne"] & (cell == c)).sum(), len(pool)), replace=False)] = True
        D["lean"]["fake"] = expected_lean(C, F, D, fake)
        o3, _ = fit_and_judge(C, F, D, pop, fake, "fake", ("MATCH", "LANG"))
        fakes.append((odds(D, o3, "fake")[0], (o3["MATCH"]["loss"] - o3["LANG"]["loss"]).mean()))
    say("  Placebos (made-up 'languages' of English films): odds " + ", ".join(f"{a:.2f}" for a, _ in fakes)
        + "; loss saved " + ", ".join(f"{b:+.4f}" for _, b in fakes) + ".")
    return out, ok, o


def part_b_languages(C, F, D, pop, names):
    say(f"\nSingle languages (H2), the same models. {len(names)} tests, so read one range alone with care.")
    say(f"  {'language':<10}{'films':>6}{'later films':>12}{'odds p90 vs median':>20}  {'loss saved on held-out people':<34}"
        f"{'top tenth: later vs matched':>28}")
    got = {}
    s, who = D["sets"], D["owner"]
    for L in names:
        flag = C["of"][L]
        out, ids = fit_and_judge(C, F, D, pop, flag, L, ("MATCH", "LANG"))
        o = odds(D, out, L)[0]
        lean = D["lean"][L]
        top = ((D["half"] == 1) & (lean >= np.quantile(lean[D["half"] == 1], .9)))[who]
        gain = out["MATCH"]["loss"] - out["LANG"]["loss"]
        ok = bool(boot(gain)[0] > 0 and o >= 1.5)
        got[L] = (o, ok)
        say(f"  {L:<10}{int((flag & D['cand']).sum()):>6}{int(flag[s[:, 0]].sum()):>12,}{o:>20.2f}  {span(gain):<34}"
            f"{pc(flag[s[top, 0]].mean()) + ' vs ' + pc(flag[s[top, 1:]].mean()):>28}{'  met' if ok else ''}")
    say("  Not tested, under 25 candidate films: " + ", ".join(
        f"{L} {int((C['of'][L] & D['cand']).sum())}" for L in ("Korean", "Chinese", "Polish", "Danish")) + ".")
    j = C["of"]["Japanese"] & D["cand"]
    say(f"  Japanese candidates that are animation: {int((j & (C['G'][:, ap.GENRES.index('Animation')] > 0)).sum())} of {int(j.sum())}.")
    return got


def expected_lean(C, F, D, flag):
    u, i, t, cell = D["raw"]
    early = t < lt.stamp(CUT)
    want = expected(C, cell, i[early], flag)
    a, b = np.searchsorted(u, D["who"]), np.searchsorted(u, D["who"], side="right")
    out = []
    for x, y in zip(a, b):
        h = i[x:y][early[x:y]]
        h = h[C["known"][h]]
        out.append((flag[h].sum() - want[h].sum()) / (len(h) + SHRINK))
    return np.array(out)


# ---------------------------------------------------------------- C. enjoyment

def part_c(C, u, i, r):
    say("\n\nC. DOES LANGUAGE PREDICT ENJOYMENT? Stars out of 5, among films a person did rate.")
    use = C["known"][i]
    u, i, y = u[use], i[use], r[use] / 2.0
    counts = np.bincount(u)
    who = np.flatnonzero(counts >= 30)
    rng = np.random.default_rng(SEED)
    who = np.sort(rng.choice(who, min(ENJOY_PEOPLE, len(who)), replace=False))
    # film averages from everyone, then the sample's rows
    film_n = np.bincount(i, minlength=C["n"])
    m = np.isin(u, who)
    u, i, y = u[m], i[m], y[m]
    p = np.searchsorted(who, u)
    P = len(who)
    pn = np.bincount(p, minlength=P)
    fn = np.bincount(i, minlength=C["n"])
    ne = C["ne"][i].astype(float)

    def within(v):
        return v - (np.bincount(p, weights=v, minlength=P) / pn)[p]
    X = np.stack([ne, C["r"][i], C["k"][i], C["year"][i] / 10.0, C["suggest"][i].astype(float)]
                 + [C["G"][i, j] for j in range(len(ap.GENRES))], 1)
    X = np.stack([within(X[:, j]) for j in range(X.shape[1])], 1)
    yw = within(y)
    H = X.T @ X
    w = np.linalg.solve(H, X.T @ yw)
    # standard error clustered by person
    e = yw - X @ w
    S = np.stack([np.bincount(p, weights=X[:, j] * e, minlength=P) for j in range(X.shape[1])], 1)
    V = np.linalg.solve(H, np.linalg.solve(H, S.T @ S).T)
    se = np.sqrt(V[0, 0])
    say(f"People {P:,} (30+ catalog films rated), ratings {len(y):,}, non-English {pc(ne.mean())} of them.")
    raw = within(ne) @ yw / (within(ne) @ within(ne))
    say(f"Average effect, same person, non-English against English: raw {raw:+.3f} stars; with the app's quality, fame, "
        f"year, genres and whether it can be suggested held equal {w[0]:+.3f} [{w[0] - 1.96 * se:+.3f}, {w[0] + 1.96 * se:+.3f}].")

    # two-way: what is left after the film's own average and the person's own level
    film = np.zeros(C["n"])
    person = np.zeros(P)
    for _ in range(5):
        film = np.bincount(i, weights=y - person[p], minlength=C["n"]) / np.maximum(fn, 1)
        person = np.bincount(p, weights=y - film[i], minlength=P) / pn
    res = y - film[i] - person[p]
    Z = np.stack([C["r"][i] - .6, C["k"][i] - .6, (C["year"][i] - 2000) / 20.0]
                 + [C["G"][i, j] for j in range(len(ap.GENRES))], 1).astype(np.float32)
    start = np.searchsorted(p, np.arange(P + 1))
    order = np.argsort(p, kind="stable")
    assert (np.diff(p) >= 0).all()
    halfbit = rng.integers(0, 2, len(y))

    def effects(label):
        """Per person: the label's coefficient in each half of their ratings, with their own slopes on film traits."""
        got = []
        A = np.column_stack([label, np.ones(len(y)), Z]).astype(float)
        pen = np.diag([1e-6, 1e-6] + [10.0] * Z.shape[1])
        for q in range(P):
            a, b = start[q], start[q + 1]
            lab, h = label[a:b], halfbit[a:b]
            if min(((lab == 1) & (h == 0)).sum(), ((lab == 1) & (h == 1)).sum(),
                   ((lab == 0) & (h == 0)).sum(), ((lab == 0) & (h == 1)).sum()) < 5:
                continue
            row = [q]
            for side in (0, 1):
                M = A[a:b][h == side]
                row.append(np.linalg.solve(M.T @ M + pen, M.T @ res[a:b][h == side])[0])
            got.append(row)
        got = np.array(got)
        return got[:, 0].astype(int), got[:, 1], got[:, 2]

    def reliability(x, z):
        rho = np.corrcoef(x, z)[0, 1]
        n = len(x)
        bs = []
        g = np.random.default_rng(SEED)
        for _ in range(500):
            k = g.integers(0, n, n)
            bs.append(np.corrcoef(x[k], z[k])[0, 1])
        return rho, np.quantile(bs, [.025, .975]), np.sqrt(max(np.cov(x, z)[0, 1], 0))

    ids, d1, d2 = effects(ne)
    rho, ci, sd = reliability(d1, d2)
    full = 2 * rho / (1 + rho)
    say(f"Personal effect, with each person's own slopes on quality, fame, year and genres, from two random halves of "
        f"their ratings: {len(ids):,} people with 5+ non-English and 5+ English films in each half.")
    say(f"  split-half correlation {rho:.3f} [{ci[0]:.3f}, {ci[1]:.3f}] (for all a person's ratings together "
        f"{full:.2f}); true spread between people {sd:.3f} stars; mean {np.mean((d1 + d2) / 2):+.3f}.")
    # placebo: English films passed off as 'non-English', as many in each genre, era and fame band
    cell = C["main"] * 100 + C["era"] * 10 + np.searchsorted([.35, .65], C["k"], side="right")
    placebos = []
    rated = film_n > 0
    for seed in range(5):
        g = np.random.default_rng([SEED, seed])
        fake = np.zeros(C["n"])
        for c in np.unique(cell[C["ne"] & rated]):
            n = (C["ne"] & rated & (cell == c)).sum()
            pool = np.flatnonzero(~C["ne"] & C["known"] & rated & (cell == c))
            fake[g.choice(pool, min(n, len(pool)), replace=False)] = 1
        _, a, b = effects(fake[i])  # real non-English films sit with the rest
        placebos.append((np.corrcoef(a, b)[0, 1], np.sqrt(max(np.cov(a, b)[0, 1], 0)), len(a)))
    say("  placebo (made-up 'languages' of English films, matched on genre, era, fame): correlation "
        + ", ".join(f"{a:.3f}" for a, _, _ in placebos) + "; spread " + ", ".join(f"{b:.3f}" for _, b, _ in placebos)
        + "; people " + ", ".join(f"{n:,}" for _, _, n in placebos) + ".")
    ok = bool(rho >= .3 and rho > max(a for a, _, _ in placebos) and sd >= .2)
    say(f"  Enjoyment rule (correlation 0.3 or more, above every placebo, spread 0.2 stars or more): {'MET' if ok else 'NOT MET'}.")
    return ok, dict(zip(who[ids], (d1 + d2) / 2))


# ---------------------------------------------------------------- D. the vectors

def part_d(C):
    say("\n\nD. IS LANGUAGE ALREADY IN THE APP'S VECTORS? Can a film's 40 numbers tell that it isn't in English?")
    for name, m in (("all films with a language", C["known"]), ("suggestable", C["suggest"] & C["known"])):
        idx = np.flatnonzero(m)
        y = C["ne"][idx].astype(float)
        fold = np.random.default_rng(SEED).integers(0, 5, len(idx))
        meta = np.column_stack([C["k"][idx], C["r"][idx], (C["year"][idx] - 2000) / 20, C["G"][idx],
                                np.eye(len(ERA_NAMES))[C["era"][idx]]])
        U = C["U"][idx].astype(float)
        say(f"  {name} ({len(idx):,}), 5-fold cross-validated AUC:")
        for label, X in (("fame, quality, year, genres", meta), ("the vector alone", U), ("both", np.column_stack([U, meta]))):
            if name == "all films with a language" and label != "the vector alone":
                continue
            X = np.column_stack([np.ones(len(idx)), X])
            score = np.zeros(len(idx))
            for f in range(5):
                w = logistic(X[fold != f], y[fold != f], lam=0.3)
                score[fold == f] = X[fold == f] @ w
            say(f"    {label:<30}{auc(score, y):.3f}")


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    DIR.mkdir(parents=True, exist_ok=True)
    start = time.time()
    C = catalog()
    say("Printed by pipeline/experiments/language.py. What it was declared to do, from its top:\n")
    say(__doc__.strip() + "\n")
    part_a(C)
    spot_check(C)
    say()
    F, u, i, r, t = people_data(C)
    pop, cell = history_facts(C, F, u, i, t)
    names = [L for L, v in C["of"].items() if (v & F["cand"] & C["known"]).sum() >= 25]
    names.sort(key=lambda L: -(C["of"][L] & F["cand"]).sum())
    D = build_sets(C, F, u, i, r, t, pop, cell, {L: C["of"][L] for L in names})
    D["raw"] = (u, i, t, cell)
    out, watch_ok, o = part_b(C, F, D, pop)
    part_b_languages(C, F, D, pop, names)
    enjoy_ok, personal = part_c(C, u, i, r)
    both = [(D["lean"]["nonEng"][j], personal[x]) for j, x in enumerate(D["who"]) if x in personal]
    if len(both) > 50:
        a, b = np.array(both).T
        say(f"  Among {len(both):,} people in both B and C, watching lean and enjoyment effect correlate {np.corrcoef(a, b)[0, 1]:+.3f}.")
    part_d(C)
    say(f"\nANSWER by the declared rules: watching {'met' if watch_ok else 'not met'}, enjoyment "
        f"{'met' if enjoy_ok else 'not met'}: {'YES' if watch_ok and enjoy_ok else 'NO' if not (watch_ok or enjoy_ok) else 'UNCLEAR'}.")

    # what language.js needs: the films' flags, and the held-out people with their lean
    held = []
    stamp = lt.stamp(CUT)
    a, b = np.searchsorted(u, D["who"]), np.searchsorted(u, D["who"], side="right")
    for p in range(len(D["who"])):
        x, y = a[p], b[p]
        films, rating, when = i[x:y], r[x:y], t[x:y]
        early, late = when < stamp, when >= stamp + 30 * lt.DAY
        score = rating[early].astype(float)
        loved, disliked = ap.verdicts(score)
        later = lambda m: sorted({int(z) for z in films[late & m] if F["cand"][z]})
        held.append(dict(user=int(D["who"][p]), half=int(D["half"][p]), lean=float(D["lean"]["nonEng"][p]),
                         share=float(C["ne"][films[early][C["known"][films[early]]]].mean()),
                         seen=sorted({int(z) for z in films[early]}), loved=[int(z) for z in films[early][loved]],
                         disliked=[int(z) for z in films[early][disliked]], told=int(early.sum()),
                         later=later(rating >= lt.LIKE), later_disliked=later(rating <= lt.DISLIKE), later_rated=later(rating > 0)))
    (DIR / "people.json").write_text(json.dumps(dict(
        genres=ap.GENRES, out=[f["i"] for f in F["films"] if not f["teach"] and not F["cand"][f["i"]]],
        fame={int(z): round(float(F["fame"][z]), 4) for z in np.flatnonzero(F["cand"])},
        ne=[int(x) for x in C["ne"]], people=held)), encoding="utf-8")

    sim = DIR / "simulation.txt"
    if sim.exists():
        say("\n\n" + sim.read_text(encoding="utf-8").rstrip())
    OUT.write_text("\n".join(LINES) + "\n", encoding="utf-8")
    print(f"[{time.time() - start:.0f}s] wrote {OUT}", file=sys.stderr)


if __name__ == "__main__":
    main()
