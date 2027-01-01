"""Who each film in film-tone is, from Wikidata: ids, genres, series, article and length.

    python pipeline/film_facts.py    fetch what raw/films/wikidata.json lacks, then report

facts() only reads that file. A rerun asks for nothing it already has, so it is safe to stop.
"""
import collections, json, os, pathlib, re, sys, urllib.parse

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "pipeline"), str(ROOT / "pipeline" / "experiments")]
# Wikimedia requests go through the page view collector: its contact address, pauses and retry rules.
import wikipedia_views as W
from film_tone import hand_films, key, load

CACHE = ROOT / "raw" / "films" / "wikidata.json"
GENRES = "Horror Thriller Drama Comedy Sci-fi Action Crime Romance Animation Fantasy".split()
# The same ten, the one that says most about a film first. It settles which of equals are kept.
TELLING = "Animation Horror Sci-fi Fantasy Action Romance Comedy Crime Thriller Drama".split()

# A Wikidata genre label counts for each genre whose words it holds.
NAMED = {
    "Horror": r"horror|slasher|zombie|vampire|splatter|werewolf|giallo",
    "Thriller": r"thriller|suspense|\bspy\b",
    "Drama": r"drama|dramedy|tragicomedy",
    "Comedy": r"comedy|dramedy|parody|satir|farce|slapstick|screwball|mockumentary|spoof",
    "Sci-fi": r"science[ -]fiction|biopunk|dieselpunk|sci-fi|science fantasy|dystopi|cyberpunk|steampunk|time[ -](travel|loop)|space opera|alien invasion|post-apocalyptic",
    "Action": r"action|superhero|martial[ -]arts|kung fu|wuxia|swashbuckl|heroic bloodshed|girls with guns",
    "Crime": r"crime|heist|caper|gangster|mafia|yakuza|noir|detective|police",
    "Romance": r"\broman(ce|tic)\b",
    "Animation": r"animat|\banime\b|stop[ -]motion|cartoon",
    "Fantasy": r"fantasy|fairy[ -]tale|sword[ -]and[ -]sorcery",
}
# A "series" that is really a ranking or a studio's output. A place in one, or following another film there, means nothing.
LISTS = r"\blist\b|greatest|feature films?\b|productions\b|renaissance|original movies"
# These say less, so they count only for a film with none of the above.
WEAK = {
    "Drama": r"\bwar\b|western|biograph|biopic|histor|coming[ -]of[ -]age|melodrama|\bsports?\b|boxing|tragedy|trial|courtroom|legal|political|prison",
    "Thriller": r"mystery",
    "Action": r"adventure|disaster|samurai|pirate|vigilante|sword-and-sandal",
}


# ---------------------------------------------------------------- rules

def genres_of(labels):
    """Wikidata genre labels to at most three of our ten, the best supported first, returned in our order.

    Equals go to the most telling.

    Animation always keeps its place: cut for having one label, Frozen and Coco would not be cartoons.
    """
    strong, weak = collections.Counter(), collections.Counter()
    for label in {x.lower() for x in labels}:
        said = re.sub(r"live[ -]action|melodrama", " ", label)  # neither is action or plain drama
        strong.update(g for g, words in NAMED.items() if re.search(words, said))
        weak.update(g for g, words in WEAK.items() if re.search(words, label))
    count = strong or weak
    best = sorted(count, key=lambda g: (g != "Animation", -count[g], TELLING.index(g)))[:3]
    return sorted(best, key=GENRES.index)


def series_of(entries, follows):
    """(name, number) from the smallest series of 2 to 10 films that numbers this one.

    entries: (name, number or None, how many films it has). "unknown" if there is none but the
    film follows another, else None.
    """
    usable = [(size, name, n) for name, n, size in entries if isinstance(n, int) and 2 <= size <= 10]
    if usable:
        _, name, n = min(usable)
        return name, n
    return "unknown" if follows else None


def pick(values):
    """One id from [value, rank] pairs: the only one, or the only preferred one. Otherwise None."""
    live = {v for v, rank in values if rank != "Deprecated"}
    preferred = {v for v, rank in values if rank == "Preferred"}
    for found in (preferred, live):
        if len(found) == 1:
            return found.pop()
    return None


def entries_of(film, series):
    """series_of's entries for one film, named by series id."""
    said = {}
    for sid, number, rank in film["series"]:
        if rank != "Deprecated":
            said.setdefault(sid, []).append([number, rank])
    out = []
    for sid, values in said.items():
        if re.search(LISTS, series.get(sid, {}).get("name", ""), re.I):
            continue
        number = pick([v for v in values if v[0] is not None])
        whole = int(number) if number and number.isdigit() else None
        out.append((sid, whole, series.get(sid, {}).get("films", 0)))
    return out


def names_of(series):
    """Each series id's key: its name, with the id added where two series share a name."""
    used = collections.Counter(s["name"] for s in series.values())
    return {sid: s["name"] if used[s["name"]] == 1 else f"{s['name']} ({sid})" for sid, s in series.items()}


def chosen(film, series):
    """(series id, number), "unknown" or None."""
    follows = film["follows"] or any(not re.search(LISTS, series.get(s, {}).get("name", ""), re.I)
                                     for s in film.get("after_in", []))
    return series_of(entries_of(film, series), follows)


def our_series(rows=None):
    """{wikidata id: (series, number)} for our hand-tagged films. (None, None) for one with no series."""
    rows = rows or load()[0]
    return {rows[f["i"]]["wikidata_id"]: (f.get("s"), f.get("n")) for f in hand_films(rows)}


def joins(cache, hand):
    """{series id: {our series keys}} for every Wikidata series that one of our films sits in."""
    out = {}
    for qid, (ours, _) in hand.items():
        got = chosen(cache["films"][qid], cache["series"]) if ours and qid in cache["films"] else None
        if isinstance(got, tuple):
            out.setdefault(got[0], set()).add(ours)
    return out


def facts(cache=None, hand=None):
    """{wikidata id: {imdb, tmdb, genres, labels, series, number, article, minutes}} from the saved answers.

    series is our key where one of our films shares that series, else Wikidata's name, "unknown",
    or None. labels are Wikidata's genres and kinds of thing, in lower case. Where one of our films has
    a hand-written series and number, those win. One of ours with none takes Wikidata's place only if
    it is number 1 there, and otherwise has no series, so it stays free to be suggested on its own.
    """
    cache = cache or read(CACHE)
    hand = our_series() if hand is None else hand
    names = names_of(cache["series"])
    joined = {sid: min(keys) for sid, keys in joins(cache, hand).items()}
    out = {}
    for qid, film in cache["films"].items():
        got = chosen(film, cache["series"])
        series, number = (joined.get(got[0]) or names[got[0]], got[1]) if isinstance(got, tuple) else (got, None)
        if hand.get(qid, (None, None))[0]:
            series, number = hand[qid]
        elif qid in hand and number != 1:
            series, number = None, None
        out[qid] = {"imdb": pick(film["imdb"]), "tmdb": pick(film["tmdb"]), "genres": genres_of(film["genres"] + [t for t in film.get("types", [])
                                                                    if re.search(NAMED["Animation"], t.lower())]),
                    "labels": [x.lower() for x in film["genres"] + film.get("types", [])],
                    "series": series, "number": number, "article": film["article"],
                    # some running times were entered in seconds: nothing over 1000 is minutes
                    "minutes": min((round(m / 60) if m > 1000 else m for m in film["minutes"]), default=None)}
    return out


def twins(rows):
    """Groups of wikidata ids whose films share a name and a year, so a saved title can't tell them apart."""
    groups = {}
    for r in rows:  # a title with no Latin letters has no key, so its own letters stand in
        groups.setdefault((key(r["title"]) or r["title"].casefold(), str(r["year"])), []).append(r["wikidata_id"])
    return [ids for ids in groups.values() if len(ids) > 1]


# ---------------------------------------------------------------- asking Wikidata

def read(path):
    if not path.exists():
        return {"films": {}, "series": {}}
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def save(cache, path):
    path.parent.mkdir(parents=True, exist_ok=True)
    part = path.with_name(path.name + ".part")
    part.write_text(json.dumps(cache, ensure_ascii=False), encoding="utf-8")
    os.replace(part, path)


def values(ids):
    return " ".join("wd:" + i for i in ids)


def ids_query(ids):
    return f"""SELECT ?item ?kind ?value ?rank WHERE {{
  VALUES ?item {{ {values(ids)} }}
  {{ ?item p:P345 ?s . ?s ps:P345 ?value ; wikibase:rank ?rank . BIND("imdb" AS ?kind) }}
  UNION {{ ?item p:P4947 ?s . ?s ps:P4947 ?value ; wikibase:rank ?rank . BIND("tmdb" AS ?kind) }}
  UNION {{ ?item wdt:P2047 ?value . BIND("minutes" AS ?kind) }}
  UNION {{ ?value schema:about ?item ; schema:isPartOf <https://en.wikipedia.org/> . BIND("article" AS ?kind) }}
}}"""


def labels_query(prop, ids):
    """The English names of what each film has under one property: its genres, or what kind of thing it is."""
    return f"""SELECT ?item ?label WHERE {{
  VALUES ?item {{ {values(ids)} }}
  ?item wdt:{prop} ?what . ?what rdfs:label ?label . FILTER(LANG(?label) = "en")
}}"""


def series_query(ids):
    return f"""SELECT ?item ?kind ?series ?label ?n ?rank WHERE {{
  VALUES ?item {{ {values(ids)} }}
  {{ ?item p:P179 ?s . ?s ps:P179 ?series ; wikibase:rank ?rank . BIND("series" AS ?kind)
     OPTIONAL {{ ?s pq:P1545 ?n }}
     OPTIONAL {{ ?series rdfs:label ?en . FILTER(LANG(?en) = "en") }}
     OPTIONAL {{ ?series rdfs:label ?mul . FILTER(LANG(?mul) = "mul") }}
     BIND(COALESCE(?en, ?mul) AS ?label) }}
  UNION {{ ?item wdt:P155 ?before . BIND("follows" AS ?kind) }}
  UNION {{ ?item p:P179 ?s . ?s ps:P179 ?series ; pq:P155 ?before . BIND("after" AS ?kind) }}
}}"""


def counts_query(ids):
    """How many films each series has."""
    return f"""SELECT ?series (COUNT(DISTINCT ?film) AS ?n) WHERE {{
  VALUES ?series {{ {values(ids)} }}
  ?film p:P179 ?s . ?s ps:P179 ?series ; wikibase:rank ?rank . FILTER(?rank != wikibase:DeprecatedRank)
  ?film wdt:P31/wdt:P279* wd:Q11424 .
}} GROUP BY ?series"""


def qid(binding):
    return binding["value"].rsplit("/", 1)[1]


def ask(client, query, ids):
    """The bindings for these ids, asking for half as many at a time after a failure."""
    status, answer = client.ask(W.SPARQL, "wikidata", form={"query": query(ids), "format": "json"},
                                gap=2.0, accept="application/sparql-results+json")
    if status == 200:
        return answer["results"]["bindings"]
    if len(ids) == 1:
        raise W.Stop(f"Wikidata gave no answer for {ids[0]} ({status}). Run again later.")
    print(f"{len(ids)} ids failed ({status}), so halving them", flush=True)
    half = len(ids) // 2
    return ask(client, query, ids[:half]) + ask(client, query, ids[half:])


def films_of(client, ids):
    films = {i: {"imdb": [], "tmdb": [], "genres": [], "types": [], "series": [], "follows": False, "after_in": [], "minutes": [], "article": None}
             for i in ids}
    labels = {}
    for b in ask(client, ids_query, ids):
        film, kind, value = films[qid(b["item"])], b["kind"]["value"], b["value"]["value"]
        if kind in ("imdb", "tmdb"):
            film[kind].append([value, b["rank"]["value"].rsplit("#", 1)[1].replace("Rank", "")])
        elif kind == "minutes":
            film["minutes"].append(round(float(value)))
        else:
            film["article"] = urllib.parse.unquote(value[len(W.ARTICLE):]).replace("_", " ")
    for field, prop in (("genres", "P136"), ("types", "P31")):
        for b in ask(client, lambda part: labels_query(prop, part), ids):
            films[qid(b["item"])][field].append(b["label"]["value"])
    for b in ask(client, series_query, ids):
        film = films[qid(b["item"])]
        if b["kind"]["value"] == "follows":
            film["follows"] = True
            continue
        sid = qid(b["series"])
        if b["kind"]["value"] == "after":
            film["after_in"].append(sid)
            continue
        film["series"].append([sid, b["n"]["value"] if "n" in b else None,
                               b["rank"]["value"].rsplit("#", 1)[1].replace("Rank", "")])
        labels[sid] = b.get("label", {}).get("value", sid)
    return films, labels


def fetch(client, ids, path=CACHE, batch=350):
    """Ask for what the saved file lacks, saving after each batch. Returns the file's contents."""
    cache = read(path)
    todo = [i for i in ids if i not in cache["films"]]
    for start in range(0, len(todo), batch):
        films, labels = films_of(client, todo[start:start + batch])
        cache["films"].update(films)
        for sid, name in labels.items():
            cache["series"].setdefault(sid, {"name": name})
        save(cache, path)
        print(f"films: {min(start + batch, len(todo)):,} of {len(todo):,}", flush=True)
    todo = [sid for sid, s in cache["series"].items() if "films" not in s]
    for start in range(0, len(todo), batch):
        ids = todo[start:start + batch]
        found = {qid(b["series"]): int(b["n"]["value"]) for b in ask(client, counts_query, ids)}
        for sid in ids:
            cache["series"][sid]["films"] = found.get(sid, 0)
        save(cache, path)
        print(f"series counted: {min(start + batch, len(todo)):,} of {len(todo):,}", flush=True)
    return cache


# ---------------------------------------------------------------- report

def report(cache, rows):
    hand = our_series(rows)
    film = facts(cache, hand)
    name = {r["wikidata_id"]: f"{r['title']} ({r['year']})" for r in rows}
    names = names_of(cache["series"])
    n = len(rows)

    def share(label, count):
        print(f"{label}: {count:,} of {n:,} ({100 * count / n:.1f}%)")

    share("IMDb id", sum(bool(f["imdb"]) for f in film.values()))
    share("TMDB id", sum(bool(f["tmdb"]) for f in film.values()))
    share("one of our genres", sum(bool(f["genres"]) for f in film.values()))
    share("English article", sum(bool(f["article"]) for f in film.values()))
    share("length", sum(f["minutes"] is not None for f in film.values()))
    share("numbered series", sum(f["series"] not in (None, "unknown") for f in film.values()))
    share('"unknown" place', sum(f["series"] == "unknown" for f in film.values()))
    print("series keys:", len({f["series"] for f in film.values()} - {None, "unknown"}))
    for g in GENRES:
        share(g, sum(g in f["genres"] for f in film.values()))
    for kind in ("imdb", "tmdb"):
        several = [q for q, f in cache["films"].items() if f[kind] and not film[q][kind]]
        print(f"\n{kind}: several ids and none preferred, left empty ({len(several)}):")
        for q in several:
            print(f"  {q} {name[q]}: {', '.join(v for v, _ in cache['films'][q][kind])}")
        shared = collections.Counter(f[kind] for f in film.values() if f[kind])
        doubled = {v for v, c in shared.items() if c > 1}
        print(f"{kind}: ids held by two films ({len(doubled)}):")
        for v in sorted(doubled):
            print(f"  {v}: " + "; ".join(name[q] for q, f in film.items() if f[kind] == v))
    groups = twins(rows)
    print(f"\nsame name and year ({len(groups)} groups):")
    for ids in groups:
        print("  " + "; ".join(f"{name[q]} {q} {film[q]['imdb']}" for q in ids))

    print(f"\nour films found: {len(hand)}")
    joined = joins(cache, hand)
    for sid, keys in joined.items():
        others = [q for q, f in cache["films"].items() if q not in hand
                  and isinstance(chosen(f, cache["series"]), tuple) and chosen(f, cache["series"])[0] == sid]
        print(f"  {names[sid]} -> {'/'.join(sorted(keys))}: {len(others)} more films"
              + (" (CONFLICT: two of our keys)" if len(keys) > 1 else ""))
    print("\nwhere Wikidata disagrees with the hand-written series (hand wins):")
    for q, (ours, number) in hand.items():
        got = chosen(cache["films"][q], cache["series"])
        said = f"{names[got[0]]} #{got[1]}" if isinstance(got, tuple) else str(got)
        if ours and not (isinstance(got, tuple) and got[1] == number):
            print(f"  {name[q]}: ours {ours}:{number}, Wikidata {said}; all entries "
                  f"{[(names[s], k, size) for s, k, size in entries_of(cache['films'][q], cache['series'])]}")
        elif not ours and got:
            print(f"  {name[q]}: ours none, Wikidata {said}")
    places = {}
    for q, f in film.items():
        if f["series"] not in (None, "unknown"):
            places.setdefault((f["series"], f["number"]), []).append(name[q])
    print("\ntwo films in one place of a series:")
    for (series, number), films in sorted(places.items()):
        if len(films) > 1:
            print(f"  {series} #{number}: {'; '.join(films)}")


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    rows = load()[0]
    try:
        lock = W.lock_file(CACHE.parent / "lock")
        report(fetch(W.Client(), [r["wikidata_id"] for r in rows]), rows)
    except W.Stop as e:
        sys.exit(str(e))


if __name__ == "__main__":
    main()
