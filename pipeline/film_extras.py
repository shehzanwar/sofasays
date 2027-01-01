"""Fame, posters and TMDB scores for the films worth suggesting. Safe to stop and run again.

    python pipeline/film_extras.py views      Wikipedia page views: slow on purpose, about 20 minutes
    python pipeline/film_extras.py pictures   posters and scores, from two Hugging Face datasets of TMDB data
    python pipeline/film_extras.py            both, then the report
    python pipeline/film_extras.py report     the report alone, from what is saved

Reads raw/film-tone and raw/films/wikidata.json (film_facts.py makes it), and writes under raw/films/.
Posters and scores are matched by TMDB id, never by name, and are for display only.
IMDb's ratings and vote counts, which one dataset also holds, are never read.
"""
import collections, datetime, json, re, sys, time, urllib.error, urllib.parse
from concurrent.futures import ThreadPoolExecutor
import numpy as np

from film_facts import facts, read, save, ROOT
# Wikimedia requests, contact address and all, go through the page view collector.
import wikipedia_views as W
from build_posters import EXTRA, MAIN, SMALL, dataset_rows, fetch, filter_rows, norm
from build_scores import MIN_VOTES
from film_tone import column, given_words, hand_films, load

FILMS = ROOT / "raw" / "films"
PICTURES = FILMS / "pictures.json"
VIEWS = ("https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article/en.wikipedia/all-access/user/"
         "{}/monthly/{}01/{}")
MAIN_ROWS = 30000   # the first dataset is in order of votes, and has about 435,000 rows
KEPT = ("id", "poster_path", "vote_average", "vote_count", "title", "release_date")


# ---------------------------------------------------------------- who

def wanted(rows, measured, known, hand):
    """The films to gather fame and pictures for: those that may be suggested, and our hand-tagged ones.

    To be suggested a film needs an IMDb id, a TMDB id, a genre, a known place in any series, at least
    one word, and quality: better than average if measured, 0.75 or more if estimated.
    Ours need only the TMDB id. rows, measured: load(). known: facts(). hand: hand_films(rows).
    """
    good = column(rows, "quality", measured)
    enough = np.where(measured, good > good.mean(), good >= .75)
    worded = np.any([s > 0 for s in given_words(rows, measured, hand, known).values()], axis=0)
    ours = {f["i"]: f for f in hand}
    out = []
    for i, r in enumerate(rows):
        f = known.get(r["wikidata_id"], {})
        passes = (f.get("imdb") and f.get("genres") and f.get("series") != "unknown" and enough[i] and worded[i])
        if f.get("tmdb") and (passes or i in ours):
            out.append({"i": i, "id": r["wikidata_id"], "title": r["title"], "year": int(r["year"]), "imdb": f["imdb"],
                        "tmdb": f["tmdb"], "article": f["article"], "ours": i in ours,
                        "k": ours[i]["k"] if i in ours else None})
    return out


# ---------------------------------------------------------------- fame

# The year of page views, December 2025 to November 2026. Move it by hand when refreshing: everything is asked again.
MONTHS = ["2025-12"] + [f"2026-{m:02d}" for m in range(1, 12)]


def views_path(months):
    return FILMS / f"views-{months[0]}_{months[-1]}.jsonl"


def underscored(article):
    return article.replace(" ", "_")


def views_url(name, months):
    start, end = months[0].replace("-", ""), months[-1].replace("-", "")
    last = datetime.date(int(end[:4]) + int(end[4:]) // 12, int(end[4:]) % 12 + 1, 1) - datetime.timedelta(1)
    return VIEWS.format(urllib.parse.quote(name, safe=""), start, f"{end}{last.day}")


def collect_views(films, months, client=None):
    """One request for each article not yet answered, then the old names of any that were renamed."""
    client = client or W.Client()
    path = views_path(months)
    have = W.saved_views(path)
    todo = [t for t in dict.fromkeys(underscored(f["article"]) for f in films if f["article"]) if t not in have]
    print(f"{len(todo):,} articles to ask about, {W.estimate(len(todo))}", flush=True)
    lock = W.lock_file(FILMS / "views.lock")
    if todo:
        W.collect(client, [(t, {}) for t in todo], path, url=lambda t: views_url(t, months))
    collect_old(films, months, client)
    lock.close()


# An article renamed during the year has its earlier views under the old name, so it looks little read.

def jumped(got, months):
    """True if one month has over ten times the views of a low one (a quarter of the way up), as after a rename."""
    full = [got.get(m, 0) for m in months]
    return max(full) > 10 * np.percentile(full, 25)


def old_names_of(film):
    """The names a film's article may have had."""
    here = underscored(film["article"])
    bases = [re.sub(r" \([^()]*(?:film|movie)\)$", "", film["article"]), film["title"]]
    ends = ["", " (film)", *[f" ({film['year'] + d} film)" for d in (0, -1, 1)], " (movie)"]
    names = [underscored(b[:1].upper() + b[1:] + end) for b in bases if not re.search(r"[#<>\[\]{}|]", b) for end in ends]
    return [n for n in dict.fromkeys(names) if n != here]


def old_path(months):
    return FILMS / f"old-names-{months[0]}_{months[-1]}.jsonl"


def collect_old(films, months, client):
    """For each film whose views jump: was another name moved to its article this year? Then count that one too."""
    got = {t: r["views"] for t, r in W.saved_views(views_path(months)).items()}
    have = W.saved_views(old_path(months))
    todo = {underscored(f["article"]): f for f in films
            if f["article"] and jumped(got.get(underscored(f["article"]), {}), months)}
    todo = [(here, f) for here, f in todo.items() if here not in have]
    print(f"{len(todo):,} articles whose views jump: looking for old names", flush=True)
    if not todo:
        return
    log, progress = W.Log(old_path(months)), W.Progress(len(todo))
    for here, f in todo:
        add, names, whole = collections.Counter(), [], True
        for name in old_names_of(f):
            moves, _ = W.move_log(client, name)
            if moves is None:
                whole = False
                continue
            until = max((when[:7] for when, target in moves if target == here and when[:7] >= months[0]), default=None)
            if until is None:
                continue
            status, answer = client.ask(views_url(name, months), "views")
            whole &= status in (200, 404)
            names.append(name)
            for item in (answer or {}).get("items", []):
                month = f"{item['timestamp'][:4]}-{item['timestamp'][4:6]}"
                if month <= until:
                    add[month] += item["views"]
        if whole:   # otherwise it is asked again next time
            log.add({"title": here, "status": 200, "views": add, "from": names})
        progress.tick()
    log.close()


def saved_counts(months):
    """{article: {month: views}} for every answered article, old names' views included."""
    old = W.saved_views(old_path(months))
    return {t: dict(collections.Counter(r["views"]) + collections.Counter(old.get(t, {}).get("views", {})))
            for t, r in W.saved_views(views_path(months)).items()}


def middle_month(got, months):
    """The middle of the monthly views, counted from the first month that has any. 0 if none has.

    A film released during the year isn't little read for the months before it had a page.
    """
    some = [got.get(m, 0) for m in months]
    first = next((i for i, n in enumerate(some) if n), None)
    return 0.0 if first is None else float(np.median(some[first:]))


def fame(films, counts=None, months=None):
    """{wikidata id: 0.2 to 1}, from the middle month of a year's page views (middle_month), on a log scale.

    A straight line puts the middle of our best known films (k = 1) at 0.95, and the 10th percentile
    of all these films at 0.2. No article means 0.2. Quality plays no part.
    """
    months = months or MONTHS
    counts = saved_counts(months) if counts is None else counts
    level = {}
    for f in films:
        if f["article"]:
            got = counts[underscored(f["article"])]   # a KeyError here means `views` hasn't finished
            level[f["id"]] = float(np.log10(1 + middle_month(got, months)))
    high = np.median([level[f["id"]] for f in films if f["id"] in level and f["ours"] and f["k"] == 1])
    low = np.percentile(list(level.values()), 10)
    return {f["id"]: float(np.clip(.2 + .75 * (level[f["id"]] - low) / (high - low), .2, 1)) if f["id"] in level else .2
            for f in films}


# ---------------------------------------------------------------- pictures

def slim(rows):
    """The six fields we need from dataset rows. Nothing else is kept."""
    return [[r["row"].get(k) for k in KEPT] for r in rows]


def empty_cache():
    return {"main": {}, "extra": {}, "filtered": [], "asked": [], "images": {}}


def read_cache():
    return json.loads(PICTURES.read_text(encoding="utf-8")) if PICTURES.exists() else empty_cache()


def agrees(film, title, date):
    """False only when the dataset's title and year are both clearly another film's: a wrong id on Wikidata."""
    year = str(date or "")[:4]
    return norm(title or "") == norm(film["title"]) or not year.isdigit() or abs(int(year) - film["year"]) <= 1


def rows_by_id(cache):
    """{tmdb id: rows}, the first dataset's before the second's, and the most voted first within each."""
    out = {}
    for source in (cache.get("main", {}).values(), [cache.get("filtered", [])], cache.get("extra", {}).values()):
        rows = sorted((r for page in source for r in page), key=lambda r: -(r[3] or 0))
        for r in rows:
            out.setdefault(str(r[0]), []).append(r)
    return out


def matched(films, cache):
    """({tmdb id: (poster path or None, score or None)}, [(film, title, date) that disagreed])."""
    rows, out, wrong = rows_by_id(cache), {}, []
    for f in films:
        mine = [r for r in rows.get(f["tmdb"], []) if agrees(f, r[4], r[5])]
        other = [r for r in rows.get(f["tmdb"], []) if not agrees(f, r[4], r[5])]
        if other and not mine:
            wrong.append((f, other[0][4], other[0][5]))
        if mine:
            path = next((r[1] for r in mine if r[1]), None)
            score = next((round(r[2], 1) for r in mine if r[2] and (r[3] or 0) >= MIN_VOTES), None)
            out[f["tmdb"]] = (path, score)
    return out, wrong


def pictures(films, cache=None):
    """{tmdb id: (poster path, score or None)} for the films whose poster answers."""
    cache = read_cache() if cache is None else cache
    return {i: (path, score) for i, (path, score) in matched(films, cache)[0].items() if cache["images"].get(path)}


def page_all(cache):
    """Both datasets, 100 rows a request, 5 at once. Saved every 25 pages."""
    with ThreadPoolExecutor(5) as pool:
        for name, source in (("main", MAIN), ("extra", EXTRA)):
            end = MAIN_ROWS if name == "main" else dataset_rows(source, 0, tries=8)["num_rows_total"]
            todo = [o for o in range(0, end, 100) if str(o) not in cache[name]]
            for start in range(0, len(todo), 25):
                some = todo[start:start + 25]
                try:
                    for offset, got in zip(some, pool.map(lambda o: dataset_rows(source, o, tries=8), some)):
                        cache[name][str(offset)] = slim(got["rows"])
                finally:
                    save(cache, PICTURES)
                print(f"{name}: {start + len(some)} of {len(todo)} pages", flush=True)


def look_up_missing(films, cache, patience=240):
    """Ask the first dataset by id for films with no poster yet. Gives up if its index won't load."""
    found = matched(films, cache)[0]
    asked = set(cache["asked"])
    todo = sorted({f["tmdb"] for f in films if not found.get(f["tmdb"], (None,))[0]} - asked, key=int)
    print(f"{len(todo):,} ids still without a poster, to ask for by id", flush=True)
    began = time.monotonic()
    for start in range(0, len(todo), 25):
        some = todo[start:start + 25]
        where = " or ".join(f'"id"={int(i)}' for i in some)
        while True:
            try:
                got = filter_rows(MAIN, where, tries=2)
                break
            except OSError as e:
                if time.monotonic() - began > patience:
                    print(f"The id lookup gave up after {patience} s ({e}). Run again later to try the rest.")
                    return
                time.sleep(15)
        cache["filtered"] += slim(got["rows"])
        cache["asked"] += some
        save(cache, PICTURES)
        began = time.monotonic()   # it answers, so patience starts over


def answers(path):
    """True if the image is there, False if it isn't, None if we couldn't tell."""
    try:
        fetch(SMALL["movie"] + path, head=True, pause=2)
        return True
    except urllib.error.HTTPError as e:
        return False if e.code == 404 else None
    except OSError:
        return None


def check_images(films, cache):
    todo = sorted({p for p, _ in matched(films, cache)[0].values() if p} - set(cache["images"]))
    print(f"{len(todo):,} images to ask", flush=True)
    with ThreadPoolExecutor(5) as pool:
        for start in range(0, len(todo), 100):
            some = todo[start:start + 100]
            cache["images"].update({p: ok for p, ok in zip(some, pool.map(answers, some)) if ok is not None})
            save(cache, PICTURES)
            if start % 500 == 0:
                print(f"images: {start + len(some):,} of {len(todo):,}", flush=True)
    left = len(set(todo) - set(cache["images"]))
    if left:
        print(f"{left} images gave no clear answer. Run again to ask them again.")


def gather_pictures(films):
    cache = read_cache()
    page_all(cache)
    look_up_missing(films, cache)
    check_images(films, cache)


# ---------------------------------------------------------------- report

def report(films, months):
    cache = read_cache()
    counts = saved_counts(months)
    famed = fame(films, counts, months)
    (found, wrong), shown = matched(films, cache), pictures(films, cache)
    poster = lambda f: f["tmdb"] in shown
    score = lambda f: found.get(f["tmdb"], (None, None))[1] is not None
    middle = lambda f: middle_month(counts.get(underscored(f["article"]), {}), months) if f["article"] else 0

    ours = [f for f in films if f["ours"]]
    print(f"wanted {len(films):,}: {len(films) - len(ours):,} that may be suggested and {len(ours)} of ours")
    print(f"views of {months[0]} to {months[-1]}")
    groups = collections.defaultdict(list)
    for f in films:
        groups[f"{f['year'] // 10 * 10}s"].append(f)
    groups = dict(sorted(groups.items()), **{"2024 on": [f for f in films if f["year"] >= 2024], "all": films})
    print(f"{'':10}{'wanted':>8}{'article':>9}{'poster':>8}{'score':>7}")
    for name, some in groups.items():
        print(f"{name:10}{len(some):>8}{sum(bool(f['article']) for f in some):>9}{sum(map(poster, some)):>8}{sum(map(score, some)):>7}")

    renamed = [t for t, r in W.saved_views(old_path(months)).items() if r["from"]]
    print(f"\narticles renamed in these months, old name counted too: {len(renamed)}")
    for t in renamed:
        print(f"  {t.replace('_', ' ')}: {', '.join(n.replace('_', ' ') for n in W.saved_views(old_path(months))[t]['from'])}")

    print("\nfame across the range (middle month of views):")
    ordered = sorted(films, key=lambda f: (famed[f["id"]], f["id"]))
    for n in np.linspace(len(ordered) - 1, 0, 15).astype(int):
        f = ordered[n]
        print(f"  {famed[f['id']]:.2f} {middle(f):>9,.0f}  {f['title']} ({f['year']})")
    print(f"correlation with our hand k: {np.corrcoef([famed[f['id']] for f in ours], [f['k'] for f in ours])[0, 1]:.2f}")
    for k in sorted({f["k"] for f in ours}, reverse=True):
        print(f"  k {k}: middle fame {np.median([famed[f['id']] for f in ours if f['k'] == k]):.2f}, {sum(f['k'] == k for f in ours)} films")

    print(f"\ntitle and year disagreements ({len(wrong)}):")
    for f, title, date in wrong:
        print(f"  {f['title']} ({f['year']}), {f['id']}, TMDB {f['tmdb']} is {title!r} ({date})")
    lacking = [f for f in films if not poster(f)]
    print(f"\nwanted films with no poster: {len(lacking)}. The 20 most famous:")
    for f in sorted(lacking, key=lambda f: -famed[f["id"]])[:20]:
        path = found.get(f["tmdb"], (None,))[0]
        why = "not in either dataset" if f["tmdb"] not in found else "no poster path" if not path else \
            "image missing" if cache["images"].get(path) is False else "image not checked"
        print(f"  {famed[f['id']]:.2f}  {f['title']} ({f['year']}), TMDB {f['tmdb']}: {why}")


def main(argv):
    sys.stdout.reconfigure(encoding="utf-8")
    rows, measured = load()
    films = wanted(rows, measured, facts(), hand_films(rows))
    months = MONTHS
    step = argv[0] if argv else "all"
    try:
        if step in ("all", "views"):
            collect_views(films, months)
        if step in ("all", "pictures"):
            gather_pictures(films)
        if step in ("all", "report"):
            report(films, months)
    except W.Stop as e:
        sys.exit(str(e))


if __name__ == "__main__":
    main(sys.argv[1:])
