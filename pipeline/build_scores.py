"""Look up a public score for every sample film and show, and write web/scores.js.

    python pipeline/build_scores.py

Films come from two Hugging Face datasets of TMDB data, shows from TVmaze's search.
Lookups are kept in raw/scores-cache.json. Delete that file to look everything up again.
If a request fails, nothing is written. A title with no score is named and left out.
IMDb's ratings and vote counts, which one dataset also holds, are never read.
"""
import datetime, json, sys, time, urllib.parse
from concurrent.futures import ThreadPoolExecutor

from build_posters import ALIASES, EXTRA, MAIN, ROOT, dataset_rows, fetch, filter_rows, norm, samples

CACHE = ROOT / "raw" / "scores-cache.json"
OUT = ROOT / "web" / "scores.js"
MIN_VOTES = 100  # fewer than this says more about who voted than about the film


def slim(rows):
    """Title, year, TMDB score and TMDB votes from dataset rows. Nothing else is kept."""
    return [[r["row"]["title"], str(r["row"]["release_date"])[:4], r["row"]["vote_average"], r["row"]["vote_count"] or 0]
            for r in rows if r["row"].get("title")]


def closest(found, title, year):
    """found: (name, year, weight, value). The value of the heaviest title of this name,
    the exact year first, then a year either side."""
    near = [(abs(int(y) - year), -weight, n, value) for n, (name, y, weight, value) in enumerate(found)
            if norm(name) == norm(title) and y.isdigit() and abs(int(y) - year) <= 1]
    return min(near)[3] if near else None


def film_score(rows, title, year):
    """rows: [title, year, vote_average, vote_count]."""
    match = closest([(t, y, votes, (score, votes)) for t, y, score, votes in rows], title, year)
    return round(match[0], 1) if match and match[0] and match[1] >= MIN_VOTES else None


def show_score(results, title, year):
    """results: what TVmaze's search returns."""
    return closest([(s["name"], (s["premiered"] or "")[:4], s.get("weight") or 0, s["rating"]["average"])
                    for s in (r["show"] for r in results)], title, year)


def film_scores(wanted, cache):
    """wanted: {key: (title, year)}. Returns {key: score or None}."""
    pages = cache.setdefault("pages", {})
    queries = cache.setdefault("queries", {})

    def page(offset):
        pages[str(offset)] = slim(dataset_rows(MAIN, offset, tries=8, get=fetch)["rows"])

    def search(source, title):
        key = source["dataset"] + "|" + title
        if key not in queries:
            quoted = title.replace("'", "''")
            where = "\"title\"='" + quoted + "'"
            queries[key] = slim(filter_rows(source, where, tries=8, get=fetch)["rows"])
        return queries[key]

    with ThreadPoolExecutor(5) as pool:
        list(pool.map(page, [o for o in range(0, 2500, 100) if str(o) not in pages]))
    top = [row for p in pages.values() for row in p]
    found = {k: film_score(top, *v) for k, v in wanted.items()}
    # the second dataset only fills gaps: its votes are older
    for source in (MAIN, EXTRA):
        missing = [k for k, s in found.items() if s is None]
        with ThreadPoolExecutor(5) as pool:
            for k, rows in zip(missing, pool.map(lambda k: search(source, wanted[k][0]), missing)):
                found[k] = film_score(rows, *wanted[k])
    return found


def show_scores(wanted, cache):
    searches = cache.setdefault("shows", {})
    found = {}
    for key, (title, year) in wanted.items():
        if title not in searches:
            url = "https://api.tvmaze.com/search/shows?" + urllib.parse.urlencode({"q": title})
            results = json.loads(fetch(url, pause=10))  # waits longer each time it is told to slow down
            searches[title] = [{"show": {"name": s["name"], "premiered": (s["premiered"] or "")[:4],
                                         "weight": s.get("weight"), "rating": {"average": s["rating"]["average"]}}}
                               for s in (r["show"] for r in results)]
            time.sleep(0.6)  # the limit is 20 calls per 10 seconds
        found[key] = show_score(searches[title], title, year)
    return found


def main():
    CACHE.parent.mkdir(exist_ok=True)
    cache = json.loads(CACHE.read_text(encoding="utf-8")) if CACHE.exists() else {}
    # the day the lookups began, so a run from the cache doesn't claim to be newer
    gathered = cache.setdefault("date", datetime.date.today().isoformat())
    titles = samples()
    scores, missing = {}, []
    for kind, look_up in (("movie", film_scores), ("tv", show_scores)):
        wanted = {}
        for t, y in titles[kind]:
            alias = ALIASES.get((kind, f"{t}|{y}"), {})
            wanted[f"{t}|{y}"] = (alias.get("title", t), alias.get("year", y))
        try:
            found = look_up(wanted, cache)
        finally:
            CACHE.write_text(json.dumps(cache, ensure_ascii=False), encoding="utf-8")
        scores[kind] = {k: s for k, s in found.items() if s is not None}
        missing += [f"{kind}: {k}" for k, s in found.items() if s is None]
        print(f"{kind}: {len(scores[kind])} of {len(wanted)}")
    if missing:
        print("No score for:", *missing, sep="\n  ")
    body = json.dumps(scores, ensure_ascii=False, indent=1)
    OUT.write_text(
        "/* Written by pipeline/build_scores.py. Do not edit by hand.\n"
        "   Film scores are from TMDB (via Hugging Face datasets), show scores from TVmaze (CC BY-SA).\n"
        f"   Gathered {gathered}. For display only: none of this reaches the engines. */\n"
        "(function (root) {\n"
        f"  root.SCORES = {body};\n"
        "  if (typeof module !== 'undefined') module.exports = root.SCORES;\n"
        "})(typeof window === 'undefined' ? globalThis : window);\n",
        encoding="utf-8", newline="\n")
    print("wrote", OUT.name)


if __name__ == "__main__":
    sys.exit(main())
