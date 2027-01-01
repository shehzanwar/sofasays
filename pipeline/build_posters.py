"""Look up a poster for every sample film and show, and write web/posters.js.

    python pipeline/build_posters.py

Films come from two Hugging Face datasets of TMDB data, shows from TVmaze's search.
Lookups are kept in raw/posters-cache.json, so a second run only checks the images.
Delete that file to look everything up again. If anything is missing, nothing is written.
"""
import json, pathlib, re, subprocess, sys, threading, time, unicodedata
import urllib.error, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor

# Where a source files a title under another name or year. Key: (kind, "our title|our year").
#   "title": the name to look for.  "year": the year the source gives.  "path": use this poster.
ALIASES = {
    ("movie", "Glass Onion|2022"): {"title": "Glass Onion: A Knives Out Mystery"},
    ("movie", "Dune: Part One|2021"): {"title": "Dune"},
    ("movie", "WALL-E|2008"): {"title": "WALL·E"},
    ("tv", "Arcane|2021"): {"title": "Arcane: League of Legends"},
    ("tv", "Daredevil|2015"): {"title": "Marvel's Daredevil"},
    # We say stop after season 1, so season 1 art rather than the current season's.
    ("tv", "True Detective|2014"): {"path": "13/34831.jpg"},
}

ROOT = pathlib.Path(__file__).resolve().parent.parent
CACHE = ROOT / "raw" / "posters-cache.json"
OUT = ROOT / "web" / "posters.js"
AGENT = {"User-Agent": "poster-builder/1.0"}
HF = "https://datasets-server.huggingface.co/"
MAIN = {"dataset": "HenryWaltson/TMDB-IMDB-Movies-Dataset", "config": "default", "split": "train"}
EXTRA = {"dataset": "lavinal712/tmdb-poster", "config": "movie", "split": "train"}
TVMAZE_IMAGES = "https://static.tvmaze.com/uploads/images/"
SMALL = {"movie": "https://image.tmdb.org/t/p/w342", "tv": TVMAZE_IMAGES + "medium_portrait/"}


def fetch(url, tries=4, pause=5, head=False):
    """The body of url (or b"" for a HEAD request). Raises after the last try."""
    for n in range(tries):
        try:
            req = urllib.request.Request(url, headers=AGENT, method="HEAD" if head else "GET")
            with urllib.request.urlopen(req, timeout=30) as r:
                return r.read()
        except urllib.error.HTTPError as e:
            if n == tries - 1 or e.code == 404:
                raise
        except OSError:
            if n == tries - 1:
                raise
        time.sleep(pause * (n + 1))


def dataset_rows(source, offset, tries=4, get=None):
    """One page of 100 rows of a dataset, as the datasets server sends it. get: what fetches, fetch if None."""
    url = HF + "rows?" + urllib.parse.urlencode(dict(source, offset=offset, length=100))
    return json.loads((get or fetch)(url, tries=tries))


def filter_rows(source, where, tries=4, get=None):
    """The first 100 rows of a dataset that fit a condition."""
    url = HF + "filter?" + urllib.parse.urlencode(dict(source, where=where, length=100))
    return json.loads((get or fetch)(url, tries=tries))


def norm(title):
    s = unicodedata.normalize("NFKD", title).encode("ascii", "ignore").decode().lower().replace("&", "and")
    return " ".join(re.sub(r"[^a-z0-9 ]", "", s.replace("-", " ")).split())


def samples():
    js = ("require('./web/sample-catalog.js');require('./web/sample-tv.js');"
          "const f=a=>a.map(s=>[s.t,s.y]);"
          "console.log(JSON.stringify({movie:f(SAMPLE_CATALOG),tv:f(SAMPLE_TV)}))")
    out = subprocess.run(["node", "-e", js], cwd=ROOT, capture_output=True, check=True).stdout
    return json.loads(out.decode("utf-8"))


def slim(rows):
    """Keep what we need from dataset rows."""
    return [[r["row"]["title"], str(r["row"]["release_date"])[:4], r["row"]["poster_path"], r["row"]["vote_count"] or 0]
            for r in rows if r["row"].get("title") and r["row"].get("poster_path")]


def best(rows, title, year):
    """The poster of the most voted film with this title, the exact year first, then a year either side."""
    near = [(abs(int(y) - year), -votes, path) for t, y, path, votes in rows
            if norm(t) == norm(title) and y.isdigit() and abs(int(y) - year) <= 1]
    return min(near)[2] if near else None


def film_paths(wanted, cache):
    """wanted: {key: (title, year)}. Returns {key: poster path}."""
    pages = cache.setdefault("pages", {})
    queries = cache.setdefault("queries", {})

    def page(offset):
        pages[str(offset)] = slim(dataset_rows(MAIN, offset)["rows"])

    def search(source, title):
        key = source["dataset"] + "|" + title
        if key not in queries:
            quoted = title.replace("'", "''")
            where = "\"title\"='" + quoted + "'"
            try:
                queries[key] = slim(filter_rows(source, where, tries=8)["rows"])
            except OSError as e:
                print(f"  lookup failed for {title!r}: {e}")
                return []
        return queries[key]

    todo = [o for o in range(0, 2500, 100) if str(o) not in pages]
    with ThreadPoolExecutor(5) as pool:
        list(pool.map(page, todo))
    top = [row for p in pages.values() for row in p]
    found = {k: best(top, *v) for k, v in wanted.items()}
    for source in (MAIN, EXTRA):
        missing = [k for k, p in found.items() if not p]
        with ThreadPoolExecutor(5) as pool:
            for k, rows in zip(missing, pool.map(lambda k: search(source, wanted[k][0]), missing)):
                found[k] = best(rows, *wanted[k])
    return found


def show_paths(wanted, cache):
    searches = cache.setdefault("shows", {})
    found = {}
    for key, (title, year) in wanted.items():
        if title not in searches:
            url = "https://api.tvmaze.com/search/shows?" + urllib.parse.urlencode({"q": title})
            results = json.loads(fetch(url, pause=10))
            searches[title] = [[r["show"]["name"], (r["show"]["premiered"] or "")[:4],
                                (r["show"].get("image") or {}).get("medium"), r["show"].get("weight") or 0]
                               for r in results]
            time.sleep(0.6)  # the limit is 20 calls per 10 seconds
        near = [(abs(int(y) - year), -weight, image) for name, y, image, weight in searches[title]
                if image and y and norm(name) == norm(title) and abs(int(y) - year) <= 1]
        image = min(near)[2] if near else None
        found[key] = image.split("/medium_portrait/")[1] if image and "/medium_portrait/" in image else None
    return found


def answers(url):
    try:
        fetch(url, head=True, pause=2)
        return True
    except OSError:
        return False


def main():
    CACHE.parent.mkdir(exist_ok=True)
    cache = json.loads(CACHE.read_text(encoding="utf-8")) if CACHE.exists() else {}
    titles = samples()
    posters, missing = {}, []
    for kind, look_up in (("movie", film_paths), ("tv", show_paths)):
        keys = [f"{t}|{y}" for t, y in titles[kind]]
        stale = [a for k, a in ALIASES if k == kind and a not in keys]
        if stale:
            sys.exit(f"ALIASES names titles that are not in the sample: {stale}")
        fixed, wanted = {}, {}
        for (t, y), key in zip(titles[kind], keys):
            alias = ALIASES.get((kind, key), {})
            if "path" in alias:
                fixed[key] = alias["path"]
            else:
                wanted[key] = (alias.get("title", t), alias.get("year", y))
        try:
            found = {**look_up(wanted, cache), **fixed}
        finally:
            CACHE.write_text(json.dumps(cache, ensure_ascii=False), encoding="utf-8")
        with ThreadPoolExecutor(5) as pool:
            ok = list(pool.map(lambda k: bool(found[k]) and answers(SMALL[kind] + found[k]), keys))
        posters[kind] = {k: found[k] for k, good in zip(keys, ok) if good}
        missing += [f"{kind}: {k}" + (f"  (image did not answer: {found[k]})" if found[k] else "")
                    for k, good in zip(keys, ok) if not good]
        print(f"{kind}: {len(posters[kind])} of {len(keys)}")
    if missing:
        print("No poster for:", *missing, sep="\n  ")
        sys.exit(1)
    body = json.dumps(posters, ensure_ascii=False, indent=1)
    OUT.write_text(
        "/* Written by pipeline/build_posters.py. Do not edit by hand.\n"
        "   Film paths are from TMDB (via Hugging Face datasets), show paths from TVmaze (CC BY-SA).\n"
        "   For display only: none of this reaches the engines. */\n"
        "(function (root) {\n"
        f"  root.POSTERS = {body};\n"
        "  if (typeof module !== 'undefined') module.exports = root.POSTERS;\n"
        "})(typeof window === 'undefined' ? globalThis : window);\n",
        encoding="utf-8", newline="\n")
    print("wrote", OUT.relative_to(ROOT))


if __name__ == "__main__":
    main()
