"""Gather IMDb and Rotten Tomatoes critics' scores, and write web/outside.js.

    python pipeline/build_outside.py

IMDb's scores are from its non-commercial file title.ratings.tsv.gz. The critics' scores and
Rotten Tomatoes page ids are what Wikidata records. A show's IMDb id is TVmaze's, kept only if
Wikidata agrees. Films also get their running time and TMDB id, from
what film_facts.py saved in raw/films/, and shows TVmaze's id, for links.
No page of IMDb or Rotten Tomatoes is ever asked for, and nothing is scraped.
Downloads and answers are kept in raw/. Delete raw/outside-cache.json and raw/title.ratings.tsv.gz
to gather them again. If a request fails, or the result looks wrong, nothing is written.
"""
import datetime, gzip, json, os, random, re, statistics, sys, time, urllib.error, urllib.parse, urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from build_posters import ALIASES, ROOT, norm, samples
from build_scores import closest
from film_facts import facts

AGENT = "film-list-builder/1.0"
HOSTS = {"datasets.imdbws.com", "query.wikidata.org", "api.tvmaze.com"}
RATINGS_URL = "https://datasets.imdbws.com/title.ratings.tsv.gz"
SPARQL = "https://query.wikidata.org/sparql"
RATINGS = ROOT / "raw" / "title.ratings.tsv.gz"
CACHE = ROOT / "raw" / "outside-cache.json"
OUT = ROOT / "web" / "outside.js"
MIN_VOTES = 100
MIN_SHARE = 0.9  # of films that must get an IMDb score
SETTLED = 90  # days after release before a critics' score means much
SHORTEST, LONGEST = 40, 360  # minutes: anything outside is a wrong entry or not a film night
SPREAD = 10  # minutes a film's times may differ by before none is shown
PAGE_ID = re.compile(r"(m|tv)/[\w-]+(/s\d+)?", re.ASCII)


# ---------------------------------------------------------------- rules

def imdb_scores(lines, wanted):
    """{id: score} for the wanted ids with enough votes, from the lines of title.ratings.tsv."""
    out = {}
    for line in lines:
        tt, score, votes = line.rstrip("\n").split("\t")
        if tt in wanted and int(votes) >= MIN_VOTES:
            if not 1 <= float(score) <= 10:
                raise ValueError(f"{tt} has an IMDb score of {score}")
            out[tt] = round(float(score), 1)
    return out


def running_times(films):
    """{IMDb id: minutes} from Wikidata's films: the median of the sensible times.

    Where they differ by more than SPREAD minutes they are different cuts, or one is wrong, and
    which one people will watch can't be told. The time is then left out.
    """
    found = {}
    for film in films.values():
        for tt, rank in film["imdb"]:
            if rank != "DeprecatedRank":
                found.setdefault(tt, []).extend(m for m in film["minutes"] if SHORTEST <= m <= LONGEST)
    return {tt: round(statistics.median(times)) for tt, times in found.items()
            if times and max(times) - min(times) <= SPREAD}


def critics(statements, released, year):
    """(percent, date) from Wikidata's Tomatometer statements, or None.

    statements: {value, rank, dates}. The preferred rank wins, then the newest date. An undated one
    is left out, and so is one from before reviews settled.
    """
    best = []
    for s in statements:
        m = re.fullmatch(r"(\d{1,3})%", s["value"])
        if m and int(m[1]) <= 100 and s["dates"] and s["rank"] != "DeprecatedRank":
            best.append((s["rank"] == "PreferredRank", max(d[:10] for d in s["dates"]), int(m[1])))
    if not best:
        return None
    _, date, value = max(best)
    if released:
        early = datetime.date.fromisoformat(date) < released + datetime.timedelta(days=SETTLED)
    else:
        early = int(date[:4]) <= year
    return None if early else (value, date)


def page_id(values, kind):
    """The one Rotten Tomatoes page from [id, rank] pairs: the only preferred one, or the only one."""
    live = [(v, rank) for v, rank in values
            if rank != "DeprecatedRank" and PAGE_ID.fullmatch(v) and v.startswith(kind + "/")]
    for found in ({v for v, rank in live if rank == "PreferredRank"}, {v for v, _ in live}):
        if len(found) == 1:
            return found.pop()
    return None


def tvmaze_show(results, title, year):
    """(TVmaze id, IMDb id or None) of the show of this name, from what TVmaze's search returns."""
    return closest([(s["name"], (s["premiered"] or "")[:4], s.get("weight") or 0,
                     (s["id"], (s.get("externals") or {}).get("imdb")))
                    for s in (r["show"] for r in results)], title, year)


def same_show(imdb, tvmaze, by_tvmaze, by_imdb, title, year):
    """Does Wikidata give this show the same IMDb id? by_tvmaze: {TVmaze id: {IMDb ids}}.
    by_imdb: {IMDb id: [(label, start year)]}, used only when Wikidata lacks the TVmaze id."""
    if by_tvmaze.get(tvmaze):
        return imdb in by_tvmaze[tvmaze]
    return any(norm(label) == norm(title) and abs(start - year) <= 1 for label, start in by_imdb.get(imdb, []))


def check(data, films):
    """Raise rather than write a file that is thin or holds a value that can't be right."""
    scored = sum(v[0] is not None for v in data["films"].values())
    if scored < MIN_SHARE * films:
        raise ValueError(f"Only {scored} of {films} films have an IMDb score. Nothing written.")
    for key, (_, _, _, minutes, page) in data["films"].items():
        if minutes is not None and not (type(minutes) is int and SHORTEST <= minutes <= LONGEST):
            raise ValueError(f"{key}: {minutes} minutes is out of range. Nothing written.")
    for key, page in [*((k, v[4]) for k, v in data["films"].items()), *((k, v[4]) for k, v in data["shows"].items())]:
        if page is not None and not (type(page) is int and page > 0):
            raise ValueError(f"{key}: {page!r} is not a TMDB or TVmaze id. Nothing written.")
    for key, values in [*((k, v[:3]) for k, v in data["films"].items()), *((k, v[1:4]) for k, v in data["shows"].items())]:
        imdb, percent, page = values
        ok = (imdb is None or 1 <= imdb <= 10) and \
             (percent is None or type(percent) is int and 0 <= percent <= 100 and bool(page and PAGE_ID.fullmatch(page)))
        if not ok:
            raise ValueError(f"{key}: {values} is out of range. Nothing written.")
    for tt in [*data["films"], *data["ids"].values(), *(v[0] for v in data["shows"].values())]:
        if not re.fullmatch(r"tt\d+", tt):
            raise ValueError(f"{tt!r} is not an IMDb id. Nothing written.")


def render(data, date):
    def block(entries):
        return ",\n".join(f"{json.dumps(k, ensure_ascii=False)}:{json.dumps(v, separators=(',', ':'))}"
                          for k, v in entries.items())
    # films are a line each, sorted, which is a tenth smaller once compressed than the same as JSON
    def cell(x):
        return "-" if x is None else str(x)
    films = "\n".join(f"{tt[2:]} {cell(imdb)} {cell(percent)} {cell(page and page[2:])} {cell(minutes)} {cell(tmdb)}"
                      for tt, (imdb, percent, page, minutes, tmdb) in sorted(data["films"].items()))
    body = ",\n".join(f'"{name}":{{\n{block(data[name])}\n}}' for name in ("shows", "ids"))
    return ("/* Written by pipeline/build_outside.py. Do not edit by hand.\n"
            "   IMDb scores: information courtesy of IMDb (title.ratings.tsv.gz). Critics' scores are Rotten\n"
            "   Tomatoes' Tomatometer, and its page ids, as recorded in Wikidata (CC0). Shows' IMDb ids are from\n"
            f"   TVmaze (CC BY-SA), checked against Wikidata. Gathered {date}.\n"
            "   This file is display only: the engines never read this.\n"
            "   films, a line each: IMDb id without tt, IMDb score, critics' percent, Rotten Tomatoes page\n"
            "   without m/, running time in minutes, TMDB id, with - for a missing one.\n"
            "   Read out as films[id] = [score, percent, page, minutes, TMDB id]. Running times and TMDB ids are from\n"
            "   Wikidata (CC0).\n"
            "   shows, by title|year: [IMDb id, IMDb score, critics' percent, Rotten Tomatoes page, TVmaze id]\n"
            "   ids: the IMDb ids of the app's own films, by title|year, for before the longer list arrives */\n"
            "(function (root) {\n"
            "  const films = {};\n"
            f"  for (const line of `\n{films}`.trim().split('\\n')) {{\n"
            "    const [id, score, percent, page, minutes, tmdb] = line.split(' ').map(x => x === '-' ? null : x);\n"
            "    films['tt' + id] = [score && +score, percent && +percent, page && 'm/' + page, minutes && +minutes, tmdb && +tmdb];\n"
            "  }\n"
            f"  root.OUTSIDE = {{ films,\n{body}\n}};\n"
            "  if (typeof module !== 'undefined') module.exports = root.OUTSIDE;\n"
            "})(typeof window === 'undefined' ? globalThis : window);\n")


# ---------------------------------------------------------------- asking

def get(url, form=None, tries=4):
    if urllib.parse.urlsplit(url).hostname not in HOSTS:
        raise ValueError("Refusing to send a request to " + url)
    headers = {"User-Agent": AGENT, "Accept": "application/sparql-results+json" if form else "*/*"}
    data = urllib.parse.urlencode(form).encode() if form else None
    for n in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, data, headers), timeout=90) as r:
                return r.read()
        except urllib.error.HTTPError as e:
            if n == tries - 1 or e.code in (403, 404):
                raise
        except OSError:
            if n == tries - 1:
                raise
        time.sleep(15 * (n + 1))


def sparql(query):
    time.sleep(2)
    rows = json.loads(get(SPARQL, {"query": query}))["results"]["bindings"]
    return [{k: v["value"] for k, v in row.items()} for row in rows]


def batches(ids, size=350):
    ids = sorted(ids)
    return [ids[i:i + size] for i in range(0, len(ids), size)]


def records(ids):
    """{IMDb id: {rt: [[id, rank]], critics: [statement]}} from Wikidata."""
    out = {i: {"rt": [], "critics": []} for i in ids}
    for n, part in enumerate(batches(ids), 1):
        rows = sparql(f"""SELECT ?id ?kind ?s ?value ?rank ?when ?seen WHERE {{
  VALUES ?id {{ {" ".join(json.dumps(i) for i in part)} }}
  ?item wdt:P345 ?id .
  {{ ?item p:P1258 ?s . ?s ps:P1258 ?value ; wikibase:rank ?rank . BIND("rt" AS ?kind) }}
  UNION {{ ?item p:P444 ?s . ?s ps:P444 ?value ; pq:P447 wd:Q105584 ; pq:P459 wd:Q108403393 ; wikibase:rank ?rank .
    BIND("critics" AS ?kind)
    OPTIONAL {{ ?s pq:P585 ?when }}
    OPTIONAL {{ {{ ?s pq:P813 ?seen }} UNION {{ ?s prov:wasDerivedFrom/pr:P813 ?seen }} }} }}
}}""")
        statements = {}
        for row in rows:
            rank = row["rank"].rsplit("#", 1)[1]
            if row["kind"] == "rt":
                out[row["id"]]["rt"].append([row["value"], rank])
                continue
            s = statements.get((row["id"], row["s"]))
            if not s:
                s = statements[row["id"], row["s"]] = {"value": row["value"], "rank": rank, "dates": []}
                out[row["id"]]["critics"].append(s)
            s["dates"] += [row[k] for k in ("when", "seen") if re.match(r"\d{4}-\d\d-\d\d", row.get(k, ""))]
        print(f"Wikidata: batch {n}", flush=True)
    return out


def save(cache):
    part = CACHE.with_name(CACHE.name + ".part")
    part.write_text(json.dumps(cache, ensure_ascii=False), encoding="utf-8")
    os.replace(part, CACHE)


def show_ids(wanted, cache):
    """{title|year: (IMDb id, TVmaze id)} for the shows where TVmaze and Wikidata agree. The rest are printed."""
    searches = cache.setdefault("tvmaze", {})
    for title, _ in wanted.values():
        if title not in searches:
            url = "https://api.tvmaze.com/search/shows?" + urllib.parse.urlencode({"q": title})
            searches[title] = [{"show": {k: r["show"].get(k) for k in ("id", "name", "premiered", "weight", "externals")}}
                               for r in json.loads(get(url))]
            save(cache)
            time.sleep(0.6)  # the limit is 20 calls per 10 seconds
    found = {key: tvmaze_show(searches[title], title, year) for key, (title, year) in wanted.items()}
    if "agree" not in cache:
        mazes = " ".join(f'"{f[0]}"' for f in found.values() if f)
        tts = " ".join(json.dumps(f[1]) for f in found.values() if f and f[1])
        cache["agree"] = {
            "tvmaze": sparql(f"SELECT ?tv ?id WHERE {{ VALUES ?tv {{ {mazes} }} ?item wdt:P8600 ?tv ; wdt:P345 ?id }}"),
            "imdb": sparql(f"""SELECT ?id ?label ?start WHERE {{ VALUES ?id {{ {tts} }}
  ?item wdt:P345 ?id ; rdfs:label ?label . FILTER(LANG(?label) IN ("en", "mul"))
  {{ ?item wdt:P580 ?start }} UNION {{ ?item wdt:P577 ?start }} }}""")}
        save(cache)
    by_tvmaze, by_imdb, out = {}, {}, {}
    for row in cache["agree"]["tvmaze"]:
        by_tvmaze.setdefault(int(row["tv"]), set()).add(row["id"])
    for row in cache["agree"]["imdb"]:
        by_imdb.setdefault(row["id"], []).append((row["label"], int(row["start"][:4])))
    for key, (title, year) in wanted.items():
        tvmaze, imdb = found[key] or (None, None)
        if imdb and same_show(imdb, tvmaze, by_tvmaze, by_imdb, title, year):
            out[key] = imdb, tvmaze
        else:
            print(f"Left out {key}: TVmaze {tvmaze} says {imdb}, Wikidata says "
                  f"{sorted(by_tvmaze.get(tvmaze, [])) or by_imdb.get(imdb) or 'nothing'}")
    return out


def more_films():
    """Every suggested film in web/more-films.js as (IMDb id, title, year), and the app's own films' ids."""
    text = (ROOT / "web" / "more-films.js").read_text(encoding="utf-8")
    start = text.index("root.MORE_FILMS = ") + len("root.MORE_FILMS = ")
    lines = [line.split("|") for line in json.JSONDecoder().raw_decode(text, start)[0]["films"].split("\n")]
    own = {f"{t}|{y}" for t, y in samples()["movie"]}
    return ([(p[2], p[0], int(p[1])) for p in lines if p[4] and p[2]],
            {f"{p[0]}|{p[1]}": p[2] for p in lines if f"{p[0]}|{p[1]}" in own and p[2]})


def release_dates():
    """{IMDb id: release date}, from what build_films.py's lookups left in raw/films/."""
    read = lambda name: json.loads((ROOT / "raw" / "films" / name).read_text(encoding="utf-8"))
    pictures = read("pictures.json")
    rows = [r for part in ("main", "extra") for page in pictures[part].values() for r in page] + pictures["filtered"]
    dates = {str(r[0]): r[5] for r in rows if re.match(r"\d{4}-\d\d-\d\d", str(r[5]))}
    out = {}
    for film in read("wikidata.json")["films"].values():
        for tt, _ in film["imdb"]:
            for tmdb, _ in film["tmdb"]:
                if tmdb in dates:
                    out[tt] = datetime.date.fromisoformat(dates[tmdb][:10])
    return out


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    CACHE.parent.mkdir(exist_ok=True)
    cache = json.loads(CACHE.read_text(encoding="utf-8")) if CACHE.exists() else {}
    # the day the lookups began, so a run from the cache doesn't claim to be newer
    gathered = cache.setdefault("date", datetime.date.today().isoformat())
    if not RATINGS.exists():
        part = RATINGS.with_name(RATINGS.name + ".part")
        part.write_bytes(get(RATINGS_URL))
        os.replace(part, RATINGS)
    films, ids = more_films()
    wanted = {}
    for t, y in samples()["tv"]:
        alias = ALIASES.get(("tv", f"{t}|{y}"), {})
        wanted[f"{t}|{y}"] = (alias.get("title", t), alias.get("year", y))
    shows = show_ids(wanted, cache)
    asked = {tt for tt, _, _ in films} | {tt for tt, _ in shows.values()}
    known = cache.setdefault("records", {})
    if asked - known.keys():
        known.update(records(asked - known.keys()))
        save(cache)
    with gzip.open(RATINGS, "rt", encoding="utf-8") as f:
        next(f)  # the column names
        imdb = imdb_scores(f, asked)

    released = release_dates()
    data, dated = {"films": {}, "shows": {}, "ids": ids}, {}

    def outside(tt, kind, released_on, year):
        record = known[tt]
        page = page_id(record["rt"], kind)
        got = page and critics(record["critics"], released_on, year)
        if got:
            dated[tt] = got
        return [imdb.get(tt), got[0] if got else None, page if got else None]

    minutes = running_times(json.loads((ROOT / "raw" / "films" / "wikidata.json").read_text(encoding="utf-8"))["films"])
    tmdb = {f["imdb"]: int(f["tmdb"]) for f in facts().values() if f["imdb"] and f["tmdb"]}
    for tt, title, year in films:
        values = [*outside(tt, "m", released.get(tt), year), minutes.get(tt), tmdb.get(tt)]
        if any(values[i] is not None for i in (0, 1, 3, 4)):
            data["films"][tt] = values
    for key, (tt, tvmaze) in shows.items():
        data["shows"][key] = [tt, *outside(tt, "tv", None, int(key.rsplit("|", 1)[1])), tvmaze]
    check(data, len(films))
    text = render(data, gathered)
    OUT.write_text(text, encoding="utf-8", newline="\n")

    name = {tt: f"{title} ({year})" for tt, title, year in films}
    print(f"films: IMDb {sum(v[0] is not None for v in data['films'].values())}, "
          f"critics {sum(v[1] is not None for v in data['films'].values())} of {len(films)}")
    print(f"shows: ids {len(shows)}, IMDb {sum(v[1] is not None for v in data['shows'].values())}, "
          f"critics {sum(v[2] is not None for v in data['shows'].values())} of {len(wanted)}")
    print(f"films: running time {sum(tt in minutes for tt, _, _ in films)}, TMDB id {sum(tt in tmdb for tt, _, _ in films)} of {len(films)}")
    print("\n40 films at random (IMDb, critics):")
    for tt, title, year in random.sample(films, 40):
        score, percent, *_ = data["films"].get(tt, [None] * 5)
        print(f"  {name[tt]}: {score if score is not None else '-'}, {f'{percent}%' if percent is not None else '-'}")
    print("\nOldest critics' scores:")
    for date, percent, tt in sorted((d, v, tt) for tt, (v, d) in dated.items() if tt in name)[:15]:
        print(f"  {date}: {name[tt]} {percent}%")
    print(f"\nwrote {OUT.name}: {len(text.encode()):,} bytes, {len(gzip.compress(text.encode(), 9)):,} gzipped")


if __name__ == "__main__":
    main()
