"""Monthly English Wikipedia page views for the films in MovieLens. Slow on purpose, and safe to stop.

    python pipeline/experiments/wikipedia_views.py match          # IMDb id -> article, through Wikidata
    python pipeline/experiments/wikipedia_views.py redirects      # other names of each article
    python pipeline/experiments/wikipedia_views.py views          # one request per article
    python pipeline/experiments/wikipedia_views.py moves --dry-run             # old names, from the move log
    python pipeline/experiments/wikipedia_views.py moves
    python pipeline/experiments/wikipedia_views.py views --renamed --dry-run   # then without --dry-run

Writes under raw/wikipedia/. A rerun asks only for what isn't saved. The method was
fixed before any views were collected.
"""
import argparse, email.utils, gzip, http.client, json, os, pathlib, re, sys, threading, time
import urllib.error, urllib.parse, urllib.request
import numpy as np, pandas as pd

ROOT = pathlib.Path(__file__).resolve().parents[2]
RAW = ROOT / "raw" / "ml-32m"
OUT = ROOT / "raw" / "wikipedia"

# The owner approved this contact link for Wikimedia sites only. HOSTS keeps it there.
AGENT = "film-popularity-study-bot/0.1 (https://github.com/shehzanwar) python-urllib/3.12"
HOSTS = {"query.wikidata.org", "en.wikipedia.org", "wikimedia.org"}
SPARQL = "https://query.wikidata.org/sparql"
API = "https://en.wikipedia.org/w/api.php"
VIEWS = ("https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article/en.wikipedia/all-access/user/"
         "{}/monthly/2015070100/2023093000")
ARTICLE = "https://en.wikipedia.org/wiki/"
SPACING = 0.405   # seconds between any two requests: under 150 a minute
AT_ONCE = 3
CUT = int(np.datetime64("2022-01-01", "s").astype(np.int64))
COLUMNS = ["movieId", "imdb", "wikidata", "title", "language"]


class Stop(Exception):
    """End the whole run."""


# ---------------------------------------------------------------- asking politely

class Limiter:
    """One for the whole program. Spaces request starts, caps how many run, and holds everyone when told to."""

    def __init__(self, clock=time.monotonic, sleep=time.sleep):
        self.clock, self.sleep = clock, sleep
        self.lock = threading.Lock()
        self.slots = threading.Semaphore(AT_ONCE)
        self.next_start = self.pause_until = 0.0
        self.last_end = {}
        self.strikes = self.failures = 0
        self.stopped = None

    def start(self, kind, gap=0):
        """Wait for a turn. `gap` is the least time since the last answer of the same kind."""
        self.slots.acquire()
        while True:
            with self.lock:
                if self.stopped:
                    self.slots.release()
                    raise Stop(self.stopped)
                now = self.clock()
                when = max(self.next_start, self.pause_until, self.last_end.get(kind, -1e18) + gap)
                if when - now <= 1e-6:
                    self.next_start = now + SPACING
                    return
            self.sleep(min(when - now, 1.0))

    def done(self, kind):
        with self.lock:
            self.last_end[kind] = self.clock()
        self.slots.release()

    def stop(self, why):
        with self.lock:
            self.stopped = self.stopped or why

    def slow_down(self, retry_after):
        with self.lock:
            self.strikes += 1
            if self.strikes >= 5:
                self.stopped = self.stopped or "Told to slow down 5 times in a row. Stopped. Wait an hour or more before running again."
                return
            wait = max(5.0, retry_after) if retry_after is not None else 5.0 * 2 ** (self.strikes - 1)
            self.pause_until = max(self.pause_until, self.clock() + wait)
        print(f"Asked to slow down. Everything waits {wait:.0f} s.", flush=True)


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None  # a redirect would skip the limiter, and could leave Wikimedia


OPENER = urllib.request.build_opener(NoRedirect)


def transport(url, data, headers):
    """(status, headers, body). Certificate checks are urllib's defaults."""
    try:
        with OPENER.open(urllib.request.Request(url, data=data, headers=headers), timeout=90) as r:
            status, got, body = r.status, r.headers, r.read()
    except urllib.error.HTTPError as e:
        status, got, body = e.code, e.headers, e.read()
    if (got.get("Content-Encoding") or "").lower() == "gzip":
        body = gzip.decompress(body)
    return status, got, body


def seconds(value):
    """A Retry-After header: a number of seconds or an HTTP date."""
    if not value:
        return None
    try:
        return float(value)
    except ValueError:
        try:
            return email.utils.parsedate_to_datetime(value).timestamp() - time.time()
        except (TypeError, ValueError):
            return None


class Client:
    def __init__(self, limiter=None, send=transport):
        self.limiter, self.send = limiter or Limiter(), send

    def ask(self, url, kind, form=None, gap=0, accept="application/json"):
        """(200, parsed JSON), (404, None), or (error, None) after 3 tries. Raises Stop."""
        if urllib.parse.urlsplit(url).hostname not in HOSTS:
            raise Stop("Refusing to send a request outside Wikimedia: " + url)
        headers = {"User-Agent": AGENT, "Accept-Encoding": "gzip", "Accept": accept}
        data = urllib.parse.urlencode(form).encode() if form else None
        limit, tries = self.limiter, 0
        while True:
            answer, error = None, None
            limit.start(kind, gap)
            try:  # everything the other workers must see happens before the slot is freed
                try:
                    status, got, body = self.send(url, data, headers)
                    if status == 200:
                        answer = json.loads(body)
                except (OSError, EOFError, ValueError, http.client.HTTPException) as e:
                    status, got, error = None, {}, type(e).__name__
                problem = answer.get("error") if isinstance(answer, dict) else None
                if status in (429, 503) or (problem and problem.get("code") == "maxlag"):
                    limit.slow_down(seconds(got.get("Retry-After")))
                    continue
                if status == 403:
                    limit.stop(f"403 Forbidden from {urllib.parse.urlsplit(url).hostname}. Stopped. Don't run again until you know why.")
                    raise Stop(limit.stopped)
                if status is not None:
                    limit.strikes = 0
                if status == 404 or (status == 200 and answer is not None and not problem):
                    limit.failures = 0
                    return status, answer
            finally:
                limit.done(kind)
            tries += 1
            if tries == 3:
                limit.failures += 1
                if limit.failures >= 20:
                    limit.stop("20 requests in a row failed. Stopped. Check the connection, then run again.")
                    raise Stop(limit.stopped)
                return (error or (problem or {}).get("code") or status), None
            limit.sleep(2 * tries)


class Progress:
    def __init__(self, total, clock=time.monotonic):
        self.total, self.clock, self.began, self.done = total, clock, clock(), 0
        self.lock = threading.Lock()

    def tick(self):
        with self.lock:
            self.done += 1
            if self.done % 500 == 0:
                left = (self.clock() - self.began) / self.done * max(self.total - self.done, 0)
                print(f"{self.done:,} of {self.total:,}, about {left / 60:.0f} min left", flush=True)


# ---------------------------------------------------------------- files

def lines(path):
    """Every complete record. A half-written line is skipped."""
    if not path.exists():
        return
    with open(path, encoding="utf-8", errors="replace") as f:
        for line in f:
            try:
                yield json.loads(line)
            except ValueError:
                pass


class Log:
    """Appends one JSON record a line and flushes it."""

    def __init__(self, path):
        path.parent.mkdir(parents=True, exist_ok=True)
        torn = False
        if path.exists() and path.stat().st_size:
            with open(path, "rb") as f:
                f.seek(-1, os.SEEK_END)
                torn = f.read(1) != b"\n"
        self.file = open(path, "a", encoding="utf-8", newline="\n")
        self.lock = threading.Lock()
        if torn:
            self.file.write("\n")  # so the next record doesn't join the broken one

    def add(self, record):
        with self.lock:
            self.file.write(json.dumps(record, ensure_ascii=False) + "\n")
            self.file.flush()

    def close(self):
        self.file.close()


def lock_file(path):
    """An operating-system lock, so a copy that died leaves nothing stale behind. Keep the result open."""
    path.parent.mkdir(parents=True, exist_ok=True)
    f = open(path, "a+")
    try:
        f.seek(0)
        if os.name == "nt":
            import msvcrt
            msvcrt.locking(f.fileno(), msvcrt.LK_NBLCK, 1)
        else:
            import fcntl
            fcntl.flock(f.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError:
        f.close()
        raise Stop("Another copy is already running (" + str(path) + " is locked).")
    return f


def read_articles(out):
    path = out / "articles.csv"
    if not path.exists():
        raise Stop(f"No {path}. Run `match` first.")
    # keep_default_na: a film called "None" or "NaN" is still a title
    return pd.read_csv(path, dtype=str, keep_default_na=False, encoding="utf-8")


# ---------------------------------------------------------------- 1. match

def wanted_films(raw, only=None):
    z = np.load(raw / "ratings.npz")
    counts = np.bincount(z["m"][z["t"] < CUT])
    ids = np.flatnonzero(counts >= 20)
    links = pd.read_csv(raw / "links.csv", usecols=["movieId", "imdbId"], dtype={"imdbId": str})  # never tmdbId
    links = links[links.movieId.isin(ids if only is None else np.intersect1d(ids, only))]
    return pd.DataFrame({"movieId": links.movieId, "imdb": "tt" + links.imdbId})


def query(ids):
    values = " ".join(f'"{i}"' for i in ids)
    return f"""SELECT ?imdb ?item ?article ?language ?languageLabel WHERE {{
  VALUES ?imdb {{ {values} }}
  ?item wdt:P345 ?imdb .
  OPTIONAL {{ ?article schema:about ?item ; schema:isPartOf <https://en.wikipedia.org/> . }}
  OPTIONAL {{ ?item wdt:P364 ?language .
             OPTIONAL {{ ?language rdfs:label ?languageLabel . FILTER(LANG(?languageLabel) = "en") }} }}
}}"""


def qnumber(uri):
    return int(uri.rsplit("/Q", 1)[1])


def title_of(url):
    return urllib.parse.unquote(url[len(ARTICLE):]).replace(" ", "_")


def choose(films, bindings):
    """One row a film. Fixed rule: an item with an article beats one without, then the lowest Q number."""
    found = {}  # imdb -> item -> (articles, languages)
    for b in bindings:
        item = found.setdefault(b["imdb"]["value"], {}).setdefault(qnumber(b["item"]["value"]), (set(), {}))
        if "article" in b:
            item[0].add(title_of(b["article"]["value"]))
        if "language" in b:
            code = b["language"]["value"].rsplit("/", 1)[1]
            item[1][code] = b.get("languageLabel", {}).get("value", code)
    rows, report = [], {"films": len(films), "with an item": 0, "with an article": 0,
                        "ids with several items": 0, "ids with several articles": 0}
    for movie, imdb in zip(films.movieId, films.imdb):
        items = found.get(imdb, {})
        row = dict.fromkeys(COLUMNS, "")
        row.update(movieId=movie, imdb=imdb)
        if items:
            best = min(items, key=lambda q: (not items[q][0], q))
            articles, languages = items[best]
            row.update(wikidata=f"Q{best}", title=min(articles) if articles else "",
                       language=";".join(sorted(set(languages.values()))))
        report["with an item"] += bool(items)
        report["with an article"] += bool(row["title"])
        report["ids with several items"] += len(items) > 1
        report["ids with several articles"] += len(set().union(*[a for a, _ in items.values()]) if items else ()) > 1
        rows.append(row)
    table = pd.DataFrame(rows, columns=COLUMNS)
    titles = table.title[table.title != ""]
    report["films sharing an article with another"] = int(titles.duplicated(keep=False).sum())
    return table, report


def match(client, films, out, batch=300):
    path = out / "wikidata.jsonl"
    saved = lambda: {i for r in lines(path) if "answer" in r for i in r["ids"]}
    have = saved()
    todo = [i for i in films.imdb if i not in have]
    if todo:
        log, progress = Log(path), Progress((len(todo) + batch - 1) // batch)
        for start in range(0, len(todo), batch):
            ids = todo[start:start + batch]
            status, answer = client.ask(SPARQL, "wikidata", {"query": query(ids), "format": "json"},
                                        gap=2.0, accept="application/sparql-results+json")
            log.add({"ids": ids, "answer": answer} if status == 200 else {"ids": ids, "error": status})
            progress.tick()
        log.close()
    missing = set(films.imdb) - saved()
    if missing:
        raise Stop(f"{len(missing):,} ids got no answer, so articles.csv was not written. Run `match` again.")
    bindings = [b for r in lines(path) if "answer" in r for b in r["answer"]["results"]["bindings"]]
    table, report = choose(films, bindings)
    out.mkdir(parents=True, exist_ok=True)
    table.to_csv(out / "articles.csv.part", index=False, encoding="utf-8")
    os.replace(out / "articles.csv.part", out / "articles.csv")
    for name, n in report.items():
        print(f"{name}: {n:,}")
    return report


# ---------------------------------------------------------------- 2. redirects

def underscored(title):
    return title.replace(" ", "_")


def redirects_of(client, titles):
    """{title: [other names]} for up to 50 titles, following "continue". None if a request failed."""
    base = {"action": "query", "prop": "redirects", "rdnamespace": "0", "rdlimit": "max",
            "titles": "|".join(titles), "format": "json", "formatversion": "2", "maxlag": "5"}
    more, names, normal = {}, {}, {}
    while True:
        status, answer = client.ask(API, "api", {**base, **more}, gap=1.0)
        if status != 200:
            return None, status
        got = answer.get("query", {})
        normal.update({n["from"]: n["to"] for n in got.get("normalized", [])})
        for page in got.get("pages", []):
            names.setdefault(page["title"], []).extend(underscored(r["title"]) for r in page.get("redirects", []))
        if "continue" not in answer:
            return {t: names.get(normal.get(t, t), []) for t in titles}, 200
        more = answer["continue"]


def redirects(client, out):
    path = out / "redirects.jsonl"
    have = {r["title"] for r in lines(path) if "redirects" in r}
    titles = [t for t in dict.fromkeys(read_articles(out).title) if t and t not in have]
    print(f"{len(titles):,} articles to ask about", flush=True)
    if not titles:
        return
    log, progress = Log(path), Progress((len(titles) + 49) // 50)
    for start in range(0, len(titles), 50):
        some = titles[start:start + 50]
        got, status = redirects_of(client, some)
        for t in some:
            log.add({"title": t, "redirects": got[t]} if got is not None else {"title": t, "error": status})
        progress.tick()
    log.close()


# ---------------------------------------------------------------- 3. views

def views_url(title):
    return VIEWS.format(urllib.parse.quote(title, safe=""))


def saved_views(path):
    """{title: record} for answered requests (200 or 404). Failed ones are asked again."""
    return {r["title"]: r for r in lines(path) if r.get("status") in (200, 404)}


def collect(client, jobs, path, records=None, url=views_url):
    """jobs: [(title, extra)]. One request each, at most 3 at once.
    records(title, extra, status, months) makes the lines to save; by default one, with the extra fields.
    url(title) is what is asked for; by default the study's own months."""
    log, progress = Log(path), Progress(len(jobs))
    queue, taking, errors = iter(jobs), threading.Lock(), []
    records = records or (lambda title, extra, status, months:
                          [{"title": title, **extra, "status": status, "views": months}])

    def work():
        try:
            while True:
                with taking:
                    job = next(queue, None)
                if job is None:
                    return
                title, extra = job
                status, answer = client.ask(url(title), "views")
                months = {f"{i['timestamp'][:4]}-{i['timestamp'][4:6]}": i["views"]
                          for i in (answer or {}).get("items", [])}
                for record in records(title, extra, status, months):
                    log.add(record)
                progress.tick()
        except BaseException as e:
            errors.append(e)
            client.limiter.stop(str(e) or type(e).__name__)

    workers = [threading.Thread(target=work, daemon=True) for _ in range(AT_ONCE)]
    for w in workers:
        w.start()
    try:
        for w in workers:
            while w.is_alive():
                w.join(0.2)  # short, so Ctrl+C gets through on Windows
    finally:
        if any(w.is_alive() for w in workers):
            client.limiter.stop("Interrupted.")
    log.close()
    if errors:
        raise errors[0]
    failed = sum(r.get("status") not in (200, 404) for r in lines(path))
    if failed:
        print(f"{failed:,} failed lines in {path.name}. A rerun asks for any still missing.")


def estimate(n):
    return f"about {n * SPACING / 60:.0f} min"


def views(client, out, dry_run=False):
    path = out / "views.jsonl"
    have = saved_views(path)
    titles = [t for t in dict.fromkeys(read_articles(out).title) if t and t not in have]
    print(f"{len(titles):,} requests, {estimate(len(titles))}", flush=True)
    if titles and not dry_run:
        collect(client, [(t, {}) for t in titles], path)


def release_year(title):
    found = re.search(r"\((\d{4})(?:[-–]\d{0,4})?\)\s*$", title)
    return int(found[1]) if found else None


def plain_forms(movie_title, article, bracket=r"(?:film|movie)"):
    """The names a film goes by: MovieLens's title and its bracketed others, and the article's without "(... film)"."""
    text = re.sub(r"\s*\(\d{4}(?:[-–]\d{0,4})?\)\s*$", "", movie_title.strip())
    main, _, rest = text.partition(" (")
    others = re.findall(r"\(((?:[^()]|\([^()]*\))*)\)", " (" + rest) if rest else []
    names = [main] + [re.sub(r"^a\.k\.a\.\s*", "", o) for o in others]
    names.append(re.sub(r"\s*\([^()]*" + bracket + r"\)$", "", article.replace("_", " ")))
    out = []
    for n in names:
        # "Matrix, The" -> "The Matrix"
        moved = re.match(r"^(.*), (The|A|An|La|Le|Les|L'|Il|El|Los|Las|Der|Die|Das)$", n.strip())
        if moved:
            n = moved[2] + ("" if moved[2].endswith("'") else " ") + moved[1]
        if n.strip() and n.strip() not in out:
            out.append(n.strip())
    return out


def plain_titles(movie_title, article):
    return {n.casefold() for n in plain_forms(movie_title, article)}


def is_old_name(redirect, plain):
    name = redirect.replace("_", " ").casefold()
    return name in plain or re.sub(r" \((?:film|\d{4} film|movie)\)$", "", name) in plain


def names_to_check(movie_title, article, redirected):
    """Rule 2's names, for an article with a bracketed ending: not today's, and not a redirect to it."""
    if not article.endswith(")"):
        return []
    years = [release_year(movie_title)]
    found = re.search(r"\((\d{4}) [^()]*\)$", article.replace("_", " "))
    years.append(int(found[1]) if found else None)
    out = {}
    for base in plain_forms(movie_title, article, bracket=""):
        if re.search(r"[#<>\[\]{}|]", base):
            continue  # not allowed in a page name
        base = underscored(base[:1].upper() + base[1:])
        for end in ["", "_(film)", *[f"_({y}_film)" for y in years if y], "_(movie)"]:
            out[base + end] = None
    return [n for n in out if n != article and n not in set(redirected)]


# ---------------------------------------------------------------- the move log

DATA_MONTHS = {str(m): 1 for m in np.arange(np.datetime64("2015-07"), np.datetime64("2023-10"))}


def move_data(path):
    """(info, logs) from moves.jsonl: {name asked: record}, {name: [(timestamp, target)] oldest first}."""
    info, logs = {}, {}
    for r in lines(path):
        if "exists" in r:
            info[r["title"]] = r
        elif "moves" in r:
            logs[r["title"]] = sorted((t, to) for t, to in r["moves"])
    return info, logs


def arrivals(logs):
    into = {}
    for moves in logs.values():
        for when, target in moves:
            into.setdefault(target, []).append(when)
    return into


def history(name, today, logs, into):
    """When `name` was the name of the article now at `today`, and when it was another page's.

    (mine, other, need): lists of (from, until), None being open, and the names whose log isn't saved yet.
    A period begins at the last move before it into or out of the name, as far as the saved logs show.
    """
    if name not in logs:
        return [], [], {name}
    mine, other, need = [], [], set()
    for when, target in logs[name]:
        left = [t for t, _ in logs[name] if t < when] + [t for t in into.get(name, []) if t < when]
        held = [(name, max(left, default=None), when)]
        at, since = target, when
        while True:
            if at not in logs:
                need.add(at)
                break
            step = next(((t, to) for t, to in logs[at] if t > since), None)  # time only goes forward: no loops
            if step is None:
                if at == today:
                    mine += [(a, b) for n, a, b in held if n == name]
                else:
                    other.append(held[0][1:])
                break
            held.append((at, since, step[0]))
            since, at = step
    order = lambda p: p[1]  # by when it ended
    return sorted(set(mine), key=order), sorted(set(other), key=order), need


def films_of(raw, out):
    """[(article, MovieLens title, redirects or None)] for every film with an article."""
    movies = pd.read_csv(raw / "movies.csv", usecols=["movieId", "title"], encoding="utf-8", keep_default_na=False)
    titles = dict(zip(movies.movieId, movies.title))
    names = {r["title"]: r["redirects"] for r in lines(out / "redirects.jsonl") if "redirects" in r}
    articles = read_articles(out)
    return [(a, titles[int(m)], names.get(a)) for m, a in zip(articles.movieId, articles.title) if a]


def redirect_names(movie_title, article, redirected):
    """Rule 1's names."""
    plain = plain_titles(movie_title, article)
    return [r for r in redirected if r != article and is_old_name(r, plain)]


def names_wanted(films):
    """(rule 2 names to look up, rule 1 names whose log could show another owner)."""
    second, first = {}, {}
    for article, title, redirected in films:
        if redirected is None:
            continue
        second.update(dict.fromkeys(names_to_check(title, article, redirected)))
        for name in redirect_names(title, article, redirected):
            # "X (1995 film)" with the film's own year was never anything else
            if not name.endswith(f"_({release_year(title)}_film)"):
                first[name] = None
    return list(second), list(first)


def logs_needed(films, info, logs):
    """Every name whose log is still to be asked, going by what is saved."""
    second, first = names_wanted(films)
    into, need = arrivals(logs), {}
    canonical = [info[n]["now"] for n in second if n in info and info[n]["exists"]]
    for name in canonical:
        if name not in logs:
            need[name] = None
    wanted = set(canonical) | set(first)  # rule 1 names aren't asked about, but a saved log is used
    for article, title, redirected in films:
        if redirected is None:
            continue
        mine = [info[n]["now"] for n in names_to_check(title, article, redirected) if n in info and info[n]["exists"]]
        for name in mine + redirect_names(title, article, redirected):
            if name in wanted and name in logs:
                need.update(dict.fromkeys(sorted(history(name, article, logs, into)[2])))
    return list(need)


def look_up(client, titles):
    """prop=info for up to 50 names: {asked: (name as Wikipedia writes it, exists, is a redirect)}."""
    status, answer = client.ask(API, "api", {"action": "query", "prop": "info", "titles": "|".join(titles),
                                             "format": "json", "formatversion": "2", "maxlag": "5"}, gap=1.0)
    if status != 200:
        return None, status
    got = answer.get("query", {})
    normal = {n["from"]: n["to"] for n in got.get("normalized", [])}
    pages = {p["title"]: p for p in got.get("pages", [])}
    out = {}
    for asked in titles:
        now = normal.get(asked, asked.replace("_", " "))
        page = pages.get(now, {"missing": True})
        exists = not (page.get("missing") or page.get("invalid"))
        out[asked] = (underscored(now), exists, bool(page.get("redirect")))
    return out, 200


def move_log(client, title):
    """[[timestamp, target]] for every move away from this name. None if a request failed."""
    base = {"action": "query", "list": "logevents", "letype": "move", "letitle": title,
            "leprop": "title|timestamp|details", "lelimit": "max", "format": "json", "formatversion": "2", "maxlag": "5"}
    more, found = {}, []
    while True:
        # still one at a time, and the shared limiter keeps it under 150 a minute
        status, answer = client.ask(API, "api", {**base, **more})
        if status != 200:
            return None, status
        for e in answer.get("query", {}).get("logevents", []):
            target = e.get("params", {}).get("target_title")
            if target:  # hidden entries have none
                found.append([e["timestamp"], underscored(target)])
        if "continue" not in answer:
            return found, 200
        more = answer["continue"]


API_SECONDS = 0.5   # the shared limiter, or a slow answer


def how_long(n):
    return f"about {n * API_SECONDS / 60:.0f} min"


def moves(client, raw, out, dry_run=False):
    films = films_of(raw, out)
    path = out / "moves.jsonl"
    info, logs = move_data(path)
    second, _ = names_wanted(films)
    ask = [n for n in second if n not in info]
    bracketed = sum(a.endswith(")") for a, _, r in films if r is not None)
    print(f"{bracketed:,} films with a bracketed article; {len(second):,} rule 2 names")
    print(f"{len(ask):,} names to look up in {(len(ask) + 49) // 50:,} requests, {how_long((len(ask) + 49) // 50)}")
    waiting = len(logs_needed(films, info, logs))
    print(f"{waiting:,} move logs wanted so far, {how_long(waiting)}" +
          ("; more once the names are looked up" if ask else ""), flush=True)
    unasked = sum(r is None for _, _, r in films)
    if unasked:
        print(f"{unasked:,} films left out: run `redirects` to the end first")
    if dry_run:
        return
    log, failed = Log(path), set()
    try:
        progress = Progress((len(ask) + 49) // 50)
        for start in range(0, len(ask), 50):
            some = ask[start:start + 50]
            got, status = look_up(client, some)
            for n in some:
                if got is None:
                    log.add({"title": n, "error": status})
                else:
                    info[n] = dict(title=n, now=got[n][0], exists=got[n][1], redirect=got[n][2])
                    log.add(info[n])
            progress.tick()
        todo = logs_needed(films, info, logs)
        exist = sum(info[n]["exists"] for n in second if n in info)
        print(f"{exist:,} rule 2 names exist; {len(todo):,} move logs to ask, {how_long(len(todo))}", flush=True)
        progress = Progress(len(todo))
        while todo:  # each round may show middle names that need their own log
            for name in todo:
                found, status = move_log(client, name)
                if found is None:
                    failed.add(name)
                    log.add({"title": name, "error": status})
                else:
                    logs[name] = sorted((t, to) for t, to in found)
                    log.add({"title": name, "moves": found})
                progress.tick()
            todo = [n for n in logs_needed(films, info, logs) if n not in failed]
            progress.total += len(todo)
    finally:
        log.close()
    if failed or len(info) < len(second):
        print(f"{len(failed):,} logs failed. Run `moves` again for anything missing.")


# ---------------------------------------------------------------- old names

def month_bounds(month):
    y, m = int(month[:4]), int(month[5:])
    after = f"{y + m // 12}-{m % 12 + 1:02d}"
    return month + "-01T00:00:00Z", after + "-01T00:00:00Z"


def trim(months, job):
    """Rule 2 keeps complete months inside a period. Rule 1 drops months that another page had the name."""
    out = {}
    for month, n in months.items():
        first, after = month_bounds(month)
        if job["rule"] == 2:
            keep = any((a is None or first >= a) and after <= b for a, b in job["periods"])
        else:
            keep = not any((a is None or after > a) and first < b for a, b in job["left_out"])
        if keep:
            out[month] = n
    return out


def old_names(films, info, logs):
    """({(article, name): job}, films not ready, names skipped as another film's article today)."""
    into = arrivals(logs)
    today = {a for a, _, _ in films}
    jobs, unready, taken = {}, set(), set()
    for article, title, redirected in films:
        if redirected is None:
            unready.add(article)
            continue
        found, ready = {}, True
        for name in redirect_names(title, article, redirected):
            other = []
            if name in logs:  # rule 1 names' logs aren't asked for, but are used when rule 2 has saved them
                _, other, need = history(name, article, logs, into)
                ready = ready and not need
            found[name] = dict(rule=1, left_out=other)
        for name in names_to_check(title, article, redirected):
            if name not in info:
                ready = False
                continue
            now = info[name]["now"]
            if not info[name]["exists"] or now == article or now in redirected:
                continue
            mine, _, need = history(now, article, logs, into)
            ready = ready and not need
            # no request for a period without one complete month of views
            mine = [p for p in mine if trim(DATA_MONTHS, {"rule": 2, "periods": [p]})]
            if mine and now in today:
                taken.add((article, now))  # its months are already counted, whole, for the other film
            elif mine:
                found[now] = dict(rule=2, periods=mine)
        if ready:
            jobs.update({(article, name): job for name, job in found.items()})
        else:
            unready.add(article)
    return jobs, unready, taken


def stamps(job):
    """The fields saved with the views."""
    if job["rule"] == 1:
        return {"rule": 1, "from": None, "until": None, "left_out": [list(p) for p in job["left_out"]]}
    periods = sorted(job["periods"], key=lambda p: p[1])
    return {"rule": 2, "from": periods[0][0], "until": periods[-1][1], "periods": [list(p) for p in periods]}


def renamed(client, raw, out, dry_run=False):
    films = films_of(raw, out)
    jobs, unready, taken = old_names(films, *move_data(out / "moves.jsonl"))
    path = out / "views-renamed.jsonl"
    have = {(r["current"], r["title"]): r for r in lines(path) if r.get("status") in (200, 404)}
    todo = {}  # name -> [(article, job)]: one request a name, however many films
    for (article, name), job in jobs.items():
        fields = stamps(job)
        old = have.get((article, name))
        if old is None or any(old.get(k) != v for k, v in fields.items()):
            todo.setdefault(name, []).append((article, job))
    for rule, what in ((1, "redirects"), (2, "the move log")):
        helped = {a for (a, _), j in jobs.items() if j["rule"] == rule}
        print(f"rule {rule} ({what}): {len(helped):,} films, {sum(j['rule'] == rule for j in jobs.values()):,} names")
    print(f"{len(todo):,} requests, {estimate(len(todo))}", flush=True)
    if taken:
        print(f"{len(taken):,} old names are another film's article today; not added, so no month counts twice")
    if unready:
        print(f"{len(unready):,} films left out: run `redirects` and `moves` to the end first")
    if todo and not dry_run:
        collect(client, [(name, pairs) for name, pairs in todo.items()], path,
                lambda name, pairs, status, months:
                    [{"title": name, "current": a, "status": status, "views": trim(months, j), **stamps(j)}
                     for a, j in pairs])


# ----------------------------------------------------------------

def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("step", choices=["match", "redirects", "moves", "views"])
    ap.add_argument("--renamed", action="store_true", help="views: collect old names")
    ap.add_argument("--dry-run", action="store_true", help="moves, views: count the requests, send none")
    ap.add_argument("--films", help="match: only these movieIds, comma separated, for a trial")
    ap.add_argument("--out", type=pathlib.Path, default=OUT, help="where to write (default raw/wikipedia)")
    a = ap.parse_args(argv)
    if (a.renamed and a.step != "views") or (a.dry_run and a.step not in ("moves", "views")):
        ap.error("--renamed goes with `views`, --dry-run with `moves` or `views`")
    client = Client()
    try:
        # one lock whatever --out is: the limit is per machine. A dry run sends nothing and needs none.
        held = None if a.dry_run else lock_file(OUT / "lock")
        if a.step == "match":
            only = [int(x) for x in a.films.split(",")] if a.films else None
            match(client, wanted_films(RAW, only), a.out)
        elif a.step == "redirects":
            redirects(client, a.out)
        elif a.step == "moves":
            moves(client, RAW, a.out, a.dry_run)
        elif a.renamed:
            renamed(client, RAW, a.out, a.dry_run)
        else:
            views(client, a.out, a.dry_run)
        if held:
            held.close()
    except Stop as e:
        sys.exit(str(e))
    except KeyboardInterrupt:
        sys.exit("Stopped. Everything answered so far is saved.")


if __name__ == "__main__":
    main()
