"""Check the written lines in pipeline/written/ and pack them into web/words.js, for reasons on screen.

    python pipeline/build_words.py

An entry, keyed "Title|Year":
  about    what the title is, in a sentence of 5 to 14 words
  brief    the same for Compare, in at most 10 words
  aside    why to consider it: a second sentence or two, true whatever was tapped
  wink     the aside for Compare, in at most 8 words
  stop     only for a show with a stopping point: why it is a good one, without giving anything away
  stopBrief  the same for Compare
  source   the exact version of the page the facts were read from
  checked  the day they were read
film-tone's own numbers go in too, for measured films only, so that "as tense as" can be checked on the spot. A film that
isn't there has estimates, and is never compared. Neither engine reads this file, so a written line can't win a pick.
"""
import base64, csv, json, re, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WRITTEN, OUT, TONE = ROOT / "pipeline/written", ROOT / "web/words.js", ROOT / "raw/film-tone/film-tone.csv"
# The scales a reason may speak of. Each agrees with the hand tags: see tests/test_words.py.
SCALES = ["bleak", "tense", "scary", "violent", "warm", "sad", "sentimental", "funny", "romantic", "surreal", "meditative"]
BANNED = re.compile(r"worth the gamble|must[- ]watch|unforgettable|journey|masterpiece|\bnever\b|\balways\b|you('ll| will) (love|cry|laugh|like)|hooks you", re.I)


def words(text):
    return len(text.split())


def problems(entries, known):
    out = []
    for key, e in entries.items():
        say = lambda what: out.append(f"{key}: {what}")
        about, brief, aside, wink, stop, short = (e.get(k) or "" for k in ("about", "brief", "aside", "wink", "stop", "stopBrief"))
        if key not in known: say("not a title the app can suggest")
        if not 5 <= words(about) <= 14: say(f"about has {words(about)} words")
        if not 3 <= words(brief) <= 11: say(f"brief has {words(brief)} words")
        if aside and words(about) + words(aside) > 24: say("about and aside pass 24 words")
        if words(about) + words(stop) > 24 or words(brief) + words(short) > 17 or bool(stop) != bool(short): say("stop is too long, or half missing")
        if stop and not re.search(r"[Ss]easons? \d", stop): say("stop doesn't say which season")
        if not aside or not wink or words(wink) > 8 or words(brief) + words(wink) > 17: say("wink is missing or too long")
        for text in filter(None, (about, brief, aside, wink, stop, short)):
            if BANNED.search(text): say(f"banned wording: {text}")
            if re.search(r"[<>|{}]", text) or not re.search(r"[.?!]$", text): say(f"stray mark or no full stop: {text}")
        if not re.match(r"https://[\w.]+/", e.get("source", "")) or not re.match(r"\d{4}-\d\d-\d\d$", e.get("checked", "")): say("no source or date")
    return out


def repeats(entries):
    """Lines that end or begin like too many others, so the collection doesn't settle into one shape."""
    import collections
    out = []
    for field in ("aside", "wink"):
        for name, part in (("begins", lambda t: " ".join(t.split()[:3])), ("ends", lambda t: " ".join(t.split()[-3:]))):
            n = collections.Counter(part(e[field]) for e in entries if e.get(field) and words(e[field]) > 3)
            out += [f"{field} {name} '{p}' {c} times" for p, c in n.items() if c > max(3, len(entries) // 25)]
    return out


def catalog():
    """{"Title|Year": IMDb id} for every film the app can suggest, and the same keys for shows."""
    text = (ROOT / "web/more-films.js").read_text(encoding="utf-8")
    data, _ = json.JSONDecoder().raw_decode(text, text.index("root.MORE_FILMS = ") + len("root.MORE_FILMS = "))
    lines = [x.split("|") for x in data["films"].split("\n")]
    # The sample's films come first and carry only an id. A film that only teaches has no fame either, but comes later.
    first = next(i for i, p in enumerate(lines) if p[4])
    shows = re.findall(r"^(.+?) *\| *(\d{4})[^|\n]*\|.*\|", (ROOT / "web/sample-tv.js").read_text(encoding="utf-8").split("LINES = `")[1].split("`")[0], re.M)
    return {f"{p[0]}|{p[1]}": p[2] for i, p in enumerate(lines) if p[4] or i < first}, {f"{t}|{y}" for t, y in shows}


def measured(films):
    """{IMDb id: 11 signed bytes in tenths}, for measured films that can be suggested."""
    import film_facts
    of = {row["wikidata_id"]: row for row in csv.DictReader(TONE.open(encoding="utf-8")) if row["basis"] == "measured"}
    wanted, out = set(films.values()), {}
    for q, f in film_facts.facts().items():
        if f.get("imdb") in wanted and q in of:
            out[f["imdb"]] = base64.b64encode(bytes(max(-127, min(127, round(float(of[q][s]) * 10))) & 255 for s in SCALES)).decode()
    return out


def also(films):
    """{"Title|Year": genres} that Wikidata gives one of our hand-tagged films and we don't, so no reason says it isn't one."""
    import subprocess
    import film_facts
    code = "require('./web/sample-catalog.js');console.log(JSON.stringify(SAMPLE_CATALOG.map(f=>[f.t+'|'+f.y,f.g])))"
    ours = dict(json.loads(subprocess.run(["node", "-e", code], cwd=ROOT, capture_output=True, encoding="utf-8", check=True).stdout))
    theirs = {f["imdb"]: f["genres"] for f in film_facts.facts().values()}
    out = {k: [g for g in theirs.get(films[k]) or [] if g not in mine] for k, mine in ours.items()}
    return {k: v for k, v in out.items() if v}


def main():
    films, shows = catalog()
    written = {k: json.loads((WRITTEN / f"{k}.json").read_text(encoding="utf-8")) for k in ("films", "shows")}
    wrong = problems(written["films"], films) + problems(written["shows"], shows) + repeats([*written["films"].values(), *written["shows"].values()])
    if wrong: sys.exit("\n".join(wrong))
    pack = lambda some: {k: [e["about"], e["brief"], e["aside"], e["wink"], *([e["stop"], e["stopBrief"]] if e.get("stop") else [])] for k, e in some.items()}
    data = {"movie": pack(written["films"]), "tv": pack(written["shows"]), "also": also(films), "scales": {"names": SCALES, "films": measured(films)}}
    OUT.write_text("/* What each title is, written by hand and checked, with film-tone's numbers for comparing measured films.\n"
                   "   Written by pipeline/build_words.py: change pipeline/written/, not this. Only web/next/reason.js reads it, never an engine. */\n"
                   "(function (root) {\n  root.WORDS = " + json.dumps(data, ensure_ascii=False, separators=(",", ":")) +
                   ";\n  if (typeof module !== 'undefined') module.exports = root.WORDS;\n})(typeof window === 'undefined' ? globalThis : window);\n", encoding="utf-8", newline="\n")
    print(f"{len(data['movie'])} films and {len(data['tv'])} shows have a line. {len(data['scales']['films'])} measured films. {OUT.stat().st_size:,} bytes")


if __name__ == "__main__":
    main()
