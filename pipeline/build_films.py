"""Writes the bigger film list, web/more-films.js, and pipeline/film-keys.csv.

    python pipeline/build_films.py

Needs Node, raw/film-tone, and what film_facts.py and film_extras.py saved in raw/films. Asks the network for nothing.
It refuses to write if a title already in film-keys.csv has gone or changed film, if two films share the app's
32-bit code, if a line doesn't fit the format, or if one of the sample's films can't be found.
Under 1,500 films to suggest, or under 20% of them from 2014 on, it reports and writes nothing.
web/load-catalog.js (unpackMore) reads the list. Fame and quality are kept apart, and TMDB's poster and score
are matched by id, for display only.
"""
import base64, collections, csv, json, pathlib, re, subprocess, sys, unicodedata
import numpy as np

from film_extras import MONTHS, fame, middle_month, pictures, saved_counts, underscored, wanted
from film_facts import GENRES, facts
from film_tone import SPREAD, WORDS, app_quality, column, given_words, hand_films, load

ROOT = pathlib.Path(__file__).resolve().parents[1]
OUT = ROOT / "web" / "more-films.js"
KEYS = ROOT / "pipeline" / "film-keys.csv"
DIGITS = "0123456789abcdefghijklmnopqrstuvwxyz"
LEAST, RECENT, RECENT_SHARE = 1500, 2014, .2
LIMIT = 650 * 1024
TOP = .75   # stretched quality at or above this is the top quarter
LONGEST = 360  # minutes: a longer film only teaches
LINE = re.compile(r"[^|\r\n]+\|\d{4}\|(tt\d+)?\|[0-9a-z]*\|(100|[1-9]?\d)?\|(100|[1-9]?\d|\d{2,3}~)?\|([0-9a-z][1-9])*"
                  r"\|([^|\r\n]+:\d+)?\|(/[^|\r\n]+)?\|(\d+(\.\d)?)?")


# ---------------------------------------------------------------- rules

def may_suggest(film):
    """None if this film may be suggested, else the first rule it misses, in the order of the design's table.

    film: imdb, tmdb, genres, minutes (None if unknown), series (a name, "unknown" or None), earlier (every film
    before it in the series is in the list), poster, words, quality (stretched film-tone), measured, average (of all quality).
    Fame is not asked about.
    """
    if not film["imdb"]:
        return "no IMDb id"
    if not film["tmdb"]:
        return "no TMDB id"
    if not film["genres"]:
        return "no genre"
    if (film.get("minutes") or 0) > LONGEST:
        return "too long for one evening"
    if film["series"] == "unknown":
        return "order in series unknown"
    if not film["earlier"]:
        return "an earlier film of the series is missing"
    if not film["poster"]:
        return "no poster"
    if len(film["words"]) < 2 and not (film["words"] and film["quality"] >= TOP):
        return "too few feel words"
    if not (film["quality"] > film["average"] if film["measured"] else film["quality"] >= TOP):
        return "quality"
    return None


def earlier_present(series, number, places):
    """places: the (series, number) of every film in the list."""
    return not series or number is None or all((series, n) in places for n in range(1, number))


def name_key(title):
    """A title as web/importers.js keys it, which is what a saved film's code is made from."""
    plain = re.sub("[\u0300-\u036f]", "", unicodedata.normalize("NFKD", title)).lower().replace("&", "and")
    return "".join(c for c in plain if unicodedata.category(c)[0] in "LN") or title


def without_twins(films):
    """(kept, left out): of films with one name and year, only the best known stays. Ours (ours=True) always stay,
    and no other film of their name and year does.

    films: t, y, ours, views (middle month, or None if never gathered), measured, quality, and
    for ours also_t and also_y where film-tone's name or year differs from the sample's.
    """
    key = lambda f: (name_key(f["t"]), f["y"])
    best = lambda f: (f["ours"], f["views"] is not None, f["views"] or 0, f["measured"], f["quality"])
    taken, stays = set(), set()
    for f in sorted(films, key=best, reverse=True):
        names = {key(f)} | ({(name_key(f.get("also_t", f["t"])), f.get("also_y", f["y"]))} if f["ours"] else set())
        if f["ours"] or not names & taken:
            stays.add(id(f))
            taken |= names
    return [f for f in films if id(f) in stays], [f for f in films if id(f) not in stays]


def check_keys(old, new):
    """old, new: (title, year, imdb). Every saved title must still be there, and be the same film."""
    now = {(t, str(y)): i for t, y, i in new}
    wrong = [f"{t} ({y}): " + ("gone" if (t, str(y)) not in now else f"was {i}, now {now[t, str(y)]}")
             for t, y, i in old if now.get((t, str(y))) != i]
    if wrong:
        sys.exit(f"Not written: {len(wrong)} saved titles would be lost or changed.\n  " + "\n  ".join(wrong[:40]))


def check_codes(titles):
    """titles: (title, year). Asks web/next/films.js for each one's 32-bit code; no two may match."""
    js = ("const F=require('./web/next/films.js');let s='';process.stdin.on('data',d=>s+=d).on('end',()=>"
          "console.log(JSON.stringify(JSON.parse(s).map(([t,y])=>F.code('movie',{t,y})))))")
    got = subprocess.run(["node", "-e", js], cwd=ROOT, input=json.dumps(titles).encode(), capture_output=True, check=True)
    seen = {}
    for (title, year), code in zip(titles, json.loads(got.stdout)):
        if code in seen:
            sys.exit(f"Not written: {seen[code]} and {title} ({year}) have the same code.")
        seen[code] = f"{title} ({year})"


def check_lines(lines):
    for line in lines:
        if not LINE.fullmatch(line):
            sys.exit(f"Not written: a line doesn't fit the format: {line!r}")


# ---------------------------------------------------------------- putting it together

def sample():
    js = "require('./web/sample-catalog.js');console.log(JSON.stringify(SAMPLE_CATALOG.map(({t,y,g,k,q,s,n})=>({t,y,g,k,q,s,n}))))"
    got = subprocess.run(["node", "-e", js], cwd=ROOT, capture_output=True, check=True)
    return json.loads(got.stdout.decode("utf-8"))


def gather():
    """(films in the list's order, twins left out, how many film-tone films have no IMDb id, film-tone's rows, replaced text).

    Each film has all may_suggest asks for, plus t, y, fame, score, why (may_suggest's answer), row and ours.
    """
    rows, measured = load()
    known, hand = facts(), hand_films(rows)
    good = column(rows, "quality", measured)
    words = given_words(rows, measured, hand, known)
    ours, mine = sample(), {f["i"]: f for f in hand}
    by_name = {(f["t"], f["y"]): f["i"] for f in hand}
    missing = [f"{f['t']} ({f['y']})" for f in ours if (f["t"], f["y"]) not in by_name]
    if missing or len(mine) != len(ours):
        sys.exit("Not written: the sample's films changed. Not found once each in film-tone: " + ", ".join(missing))

    counts = saved_counts(MONTHS)
    sought = wanted(rows, measured, known, hand)
    famed, shown = fame(sought, counts, MONTHS), pictures(sought)
    searched = {f["i"] for f in sought}
    replaced = []

    def clean(text):
        out = re.sub(r"[|\r\n]+", "/", text)
        if out != text:
            replaced.append(text)
        return out

    def film(i):
        r, f = rows[i], known.get(rows[i]["wikidata_id"], {})
        article = underscored(f["article"]) if f.get("article") else None
        path, score = shown.get(f.get("tmdb"), (None, None)) if i in searched else (None, None)
        series = f.get("series")
        out = {"row": i, "ours": i in mine, "t": clean(r["title"]), "y": int(r["year"]), "imdb": f.get("imdb"),
               "tmdb": f.get("tmdb"), "genres": f.get("genres", []), "minutes": f.get("minutes"), "poster": path, "score": score,
               "series": clean(series) if series else None, "number": f.get("number"), "measured": bool(measured[i]),
               "quality": float(good[i]), "average": float(good.mean()), "fame": famed.get(r["wikidata_id"]),
               "views": middle_month(counts[article], MONTHS) if article in counts else None, "searched": i in searched,
               "words": [(w, int(s[i])) for w, s in words.items() if s[i]]}
        return out

    first = []
    for s in ours:  # the sample's own title, year, genres, series and scores: the reader keeps its own film anyway
        i = by_name[s["t"], s["y"]]
        x = film(i)
        first.append({**x, "t": s["t"], "y": s["y"], "also_t": x["t"], "also_y": x["y"], "genres": s["g"],
                      "series": s.get("s"), "number": s.get("n"), "fame": s["k"], "app_q": s["q"], "words": [],
                      "poster": None, "score": None})
    rest = [film(i) for i in range(len(rows)) if i not in mine]
    no_id = sum(not f["imdb"] for f in rest)
    if any(not f["imdb"] for f in first):
        sys.exit("Not written: one of the sample's films has no IMDb id.")
    films, twins = without_twins(first + [f for f in rest if f["imdb"]])

    # the order of a series is what the app will see: ours keep the sample's series, so theirs is what counts
    places = {(f["series"], f["number"]) for f in films}
    for f in films:
        f["earlier"] = earlier_present(f["series"], f["number"], places) if f["series"] != "unknown" else True
        f["why"] = None if f["ours"] else may_suggest(f)
    return films, twins, no_id, rows, replaced


def line(f):
    teach = f["why"] is not None
    percent = lambda v: str(int(round(100 * v)))
    # A guess keeps the stretched line past 100, so the app can read the model's own number back and the best
    # guesses aren't all tied. load-catalog.js caps it at 100 for the mark a film passes by.
    if f["ours"]:
        quality = percent(f["app_q"])
    elif f["measured"]:
        quality = percent(float(app_quality(np.float64(f["quality"]))))
    else:
        quality = percent(max(.2, .6 + .2 * f["quality"])) + "~"
    number = f["number"]
    return "|".join([
        f["t"], str(f["y"]), f["imdb"], "".join(DIGITS[GENRES.index(g)] for g in f["genres"]),
        "" if teach else percent(f["fame"]), "" if teach else quality,
        "" if teach else "".join(DIGITS[list(WORDS).index(w)] + DIGITS[s] for w, s in f["words"]),
        f"{f['series']}:{number}" if f["series"] not in (None, "unknown") and isinstance(number, int) else "",
        "" if teach or not f["poster"] else f["poster"],
        "" if teach or f["score"] is None else f"{f['score']:g}"])


def scales(rows, films, times=15):
    """40 signed bytes a film: film-tone's scales, estimates stretched, each of mean 0 and spread 1 over the list."""
    measured = np.array([r["basis"] == "measured" for r in rows])
    columns = list(rows[0])[5:]
    assert len(columns) == 40, columns
    x = np.array([column(rows, c, measured) for c in columns]).T[[f["row"] for f in films]]
    x = (x - x.mean(0)) / x.std(0)
    return np.rint(np.clip(x, -4, 4) * times).astype(np.int8)


def script(films, packed, mid):
    """mid: film-tone's own average quality over its estimated films."""
    data = {"v": 1, "words": list(WORDS), "genres": GENRES, "films": "\n".join(map(line, films)),
            "guess": {"mid": round(.6 + .2 * mid, 4), "spread": SPREAD},
            "scales": base64.b64encode(packed.tobytes()).decode()}
    body = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    return ("/* Written by pipeline/build_films.py. Do not edit by hand.\n"
            "   How films feel is from film-tone (CC BY-NC 3.0), made from MovieLens' Tag Genome 2021. Ids, genres and\n"
            f"   series are from Wikidata (CC0). Fame is from Wikipedia page views (CC0), {MONTHS[0]} to {MONTHS[-1]}.\n"
            "   Poster paths and scores are from TMDB (via Hugging Face datasets), for display only: none of them reaches\n"
            "   the engines.\n"
            "   A film a line: title|year|IMDb id|genres|fame|quality|words|series:number|poster|score. Fame and quality are\n"
            "   percents, both empty for a film that only teaches. Quality ending in ~ is a guess, on the line that was\n"
            "   stretched to pass the mark, and may be over 100: the app reads q = the number, at most 1, and\n"
            "   r = guess.mid + guess.spread * (number - guess.mid), which is the model's own narrower number. */\n"
            "(function (root) {\n"
            f"  root.MORE_FILMS = {body};\n"
            "  if (typeof module !== 'undefined') module.exports = root.MORE_FILMS;\n"
            "})(typeof window === 'undefined' ? globalThis : window);\n")


def sizes(text):
    """(gzip, brotli) bytes, by Node's zlib."""
    js = ("const z=require('zlib'),b=require('fs').readFileSync(0);"
          "console.log(z.gzipSync(b,{level:9}).length,z.brotliCompressSync(b).length)")
    got = subprocess.run(["node", "-e", js], input=text.encode("utf-8"), capture_output=True, check=True)
    return tuple(map(int, got.stdout.split()))


def same_neighbours(a, b, n=20):
    """How many of each film's n nearest are the same in two packings, on average. As the engine compares films."""
    def nearest(packed):
        u = packed.astype(np.float32)
        u -= u.mean(0)
        u /= np.linalg.norm(u, axis=1, keepdims=True) + 1e-9
        out = []
        for start in range(0, len(u), 1000):
            near = u[start:start + 1000] @ u.T
            near[np.arange(len(near)), np.arange(start, start + len(near))] = -2
            out += [set(row) for row in np.argpartition(-near, n, axis=1)[:, :n].tolist()]
        return out
    return float(np.mean([len(x & y) for x, y in zip(nearest(a), nearest(b))]))


# ---------------------------------------------------------------- report

def report(films, twins, no_id):
    may = [f for f in films if f["why"] is None]
    recent = sum(f["y"] >= RECENT for f in may)
    print(f"known {len(films):,}, suggested {len(may):,}, of them ours {sum(f['ours'] for f in films)}; "
          f"left out: {no_id} with no IMDb id, {len(twins)} twins")
    print(f"suggested from {RECENT} on: {recent:,} ({100 * recent / len(may):.1f}%)")
    print(f"\n{'':8}{'known':>16}{'':>4}{'suggested':>16}\n{'decade':8}{'measured':>10}{'estimated':>11}{'measured':>11}{'estimated':>11}")
    decades = collections.defaultdict(list)
    for f in films:
        decades[f"{f['y'] // 10 * 10}s"].append(f)
    for name, some in sorted(decades.items()) + [(f"{RECENT} on", [f for f in films if f["y"] >= RECENT]), ("all", films)]:
        n = [sum(f["measured"] == m and (not s or f["why"] is None) for f in some) for s in (False, True) for m in (True, False)]
        print(f"{name:8}{n[0]:>10,}{n[1]:>11,}{n[2]:>11,}{n[3]:>11,}")
    print(f"\n{'genre':12}{'known':>8}{'suggested':>11}")
    for g in GENRES:
        print(f"{g:12}{sum(g in f['genres'] for f in films):>8,}{sum(g in f['genres'] for f in may):>11,}")
    print("\nturned away, each at the first rule it misses:")
    for why, n in collections.Counter(f["why"] for f in films if f["why"]).most_common():
        print(f"  {why}: {n:,}")
    unsought = sum(f["why"] == "no poster" and not f["searched"] for f in films)
    print(f"  (of 'no poster', {unsought:,} were never looked up: they miss the words or quality rule as well)")


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    films, twins, no_id, rows, replaced = gather()
    report(films, twins, no_id)
    if replaced:
        print("\ntext with | or a line break, replaced with /:", sorted(set(replaced)))

    packed = scales(rows, films)
    mid = float(np.mean([float(r["quality"]) for r in rows if r["basis"] != "measured"]))
    text = script(films, packed, mid)
    gz, br = sizes(text)
    print(f"\nsize: {len(text.encode('utf-8')) / 1024:,.0f} KB, gzip {gz / 1024:,.0f} KB, brotli {br / 1024:,.0f} KB")
    if gz > LIMIT:
        smaller = scales(rows, films, 8)
        gz8, br8 = sizes(script(films, smaller, mid))
        print(f"over {LIMIT // 1024} KB with scales times 15. Times 8: gzip {gz8 / 1024:,.0f} KB, brotli {br8 / 1024:,.0f} KB, "
              f"and of each film's nearest 20, {same_neighbours(packed, smaller):.1f} stay the same")
        text = script(films, smaller, mid)

    lines = [line(f) for f in films]
    check_lines(lines)
    check_codes([(f["t"], f["y"]) for f in films])
    keys = [(f["t"], str(f["y"]), f["imdb"]) for f in films]
    if KEYS.exists():
        with open(KEYS, encoding="utf-8", newline="") as old:
            check_keys([tuple(row) for row in list(csv.reader(old))[1:]], keys)

    may = [f for f in films if f["why"] is None]
    if len(may) < LEAST or sum(f["y"] >= RECENT for f in may) < RECENT_SHARE * len(may):
        sys.exit(f"Not written: fewer than {LEAST:,} to suggest, or under {RECENT_SHARE:.0%} from {RECENT} on.")
    with open(KEYS, "w", encoding="utf-8", newline="") as new:
        out = csv.writer(new, lineterminator="\n")
        out.writerow(["title", "year", "imdb"])
        out.writerows(keys)
    OUT.write_text(text, encoding="utf-8", newline="\n")
    print("wrote", OUT.name, "and", KEYS.name)


if __name__ == "__main__":
    main()