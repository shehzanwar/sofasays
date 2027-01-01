"""python tests/test_wikipedia_views.py   The page view collector, with a fake clock and no network."""
import gzip, json, pathlib, sys, tempfile, threading, time
import pandas as pd
ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "pipeline" / "experiments"))
import wikipedia_views as W

tmp = pathlib.Path(tempfile.mkdtemp())


class Clock:
    def __init__(self): self.t, self.lock = 1000.0, threading.Lock()
    def __call__(self): return self.t
    def sleep(self, s):
        with self.lock: self.t += s


def client(answer):
    """answer(url, data) -> (status, headers, object). Records when each request started."""
    clock, sent = Clock(), []
    def send(url, data, headers):
        assert headers["User-Agent"] == W.AGENT and headers["Accept-Encoding"] == "gzip"
        sent.append((clock(), url))
        status, got, body = answer(url, data)
        return status, got, json.dumps(body).encode()
    c = W.Client(W.Limiter(clock, clock.sleep), send)
    c.clock, c.sent = clock, sent
    return c


def stops(run):
    try: run()
    except W.Stop as e: return str(e)
    raise AssertionError("should have stopped")


OK = (200, {}, {"items": [{"timestamp": "2016030100", "views": 12}]})

# titles are fully percent-encoded
for title, want in [("Face/Off", "Face%2FOff"), ("O_Brother,_Where_Art_Thou?", "O_Brother%2C_Where_Art_Thou%3F"),
                    ("Amélie", "Am%C3%A9lie"), ("Love+Sex", "Love%2BSex"), ("8½", "8%C2%BD"), ("100%_Wolf#1", "100%25_Wolf%231")]:
    assert W.views_url(title).split("/user/")[1] == want + "/monthly/2015070100/2023093000", title
assert W.title_of(W.ARTICLE + "Am%C3%A9lie_%281%29") == "Amélie_(1)"
assert "outside Wikimedia" in stops(lambda: client(lambda *a: OK).ask("https://example.com/", "x"))
assert W.NoRedirect().redirect_request() is None

# films without an article or an item stay in; several items are settled by the fixed rule
films = pd.DataFrame({"movieId": [1, 2, 3, 4], "imdb": ["tt0000001", "tt0000002", "tt0000003", "tt0000004"]})
def row(imdb, q, article=None, lang=None):
    b = {"imdb": {"value": imdb}, "item": {"value": f"http://www.wikidata.org/entity/Q{q}"}}
    if article: b["article"] = {"value": W.ARTICLE + article}
    if lang: b.update(language={"value": "http://www.wikidata.org/entity/Q150"}, languageLabel={"value": lang})
    return b
bindings = [row("tt0000001", 5), row("tt0000001", 90, "Zed"), row("tt0000001", 40, "None", "French"), row("tt0000002", 7)]
wiki = client(lambda url, data: (200, {}, {"results": {"bindings": bindings}}))
out = tmp / "match"
report = W.match(wiki, films, out)
table = W.read_articles(out)
assert list(table.movieId) == ["1", "2", "3", "4"] and list(table.imdb)[0] == "tt0000001"
assert list(table.title) == ["None", "", "", ""] and list(table.wikidata) == ["Q40", "Q7", "", ""]
assert table.language[0] == "French"
assert report["ids with several items"] == 1 and report["ids with several articles"] == 1
assert len(wiki.sent) == 1
W.match(wiki, films, out)
assert len(wiki.sent) == 1, "a rerun asks nothing"
assert "not written" in stops(lambda: W.match(client(lambda *a: (500, {}, {})), films, tmp / "failed"))
assert not (tmp / "failed" / "articles.csv").exists()

# redirects follow "continue", and map normalised titles back
def pages(url, data):
    later = b"rdcontinue" in data
    return 200, {}, {**({} if later else {"continue": {"rdcontinue": "9", "continue": "||"}}), "query": {
        "normalized": [{"from": "A_b", "to": "A b"}],
        "pages": [{"title": "A b", "redirects": [{"title": "Old two" if later else "Old one"}]}]}}
assert W.redirects_of(client(pages), ["A_b", "C"]) == ({"A_b": ["Old_one", "Old_two"], "C": []}, 200)

# 404 is saved and not asked again; a failure is tried 3 times, recorded, and asked again later
path = tmp / "views.jsonl"
def answer(url, data):
    if "Gone" in url: return 404, {}, {}
    if "Broken" in url: return 500, {}, {}
    return OK
c = client(answer)
jobs = [(t, {}) for t in ("Gone", "Broken", "Fine")]
W.collect(c, jobs, path)
got = {r["title"]: r for r in W.lines(path)}
assert got["Gone"] == {"title": "Gone", "status": 404, "views": {}} and got["Broken"]["status"] == 500
assert got["Fine"]["views"] == {"2016-03": 12} and len(c.sent) == 5
assert set(W.saved_views(path)) == {"Gone", "Fine"}

# resuming, with a half-written last line
with open(path, "ab") as f: f.write(b'{"title": "Half", "status": 200, "views": {"2016-01": 3, "x\xc3')
assert set(W.saved_views(path)) == {"Gone", "Fine"}
pd.DataFrame({"movieId": range(5), "imdb": "", "wikidata": "", "title": ["Gone", "Broken", "Fine", "Half", ""],
              "language": ""}).to_csv(tmp / "articles.csv", index=False)
c = client(lambda *a: OK)
W.views(c, tmp, dry_run=True)
assert not c.sent
W.views(c, tmp)
assert sorted(u.split("/user/")[1].split("/")[0] for _, u in c.sent) == ["Broken", "Half"]
assert set(W.saved_views(path)) == {"Gone", "Fine", "Broken", "Half"}, "the new lines must not join the broken one"
W.views(c, tmp)
assert len(c.sent) == 2

# 429 with Retry-After: everyone waits that long, then the same title is asked again
replies = [(429, {"Retry-After": "30"}, {}), OK]
c = client(lambda *a: replies.pop(0))
assert c.ask(W.views_url("A"), "views")[0] == 200 and c.sent[1][0] - c.sent[0][0] >= 30
c.limiter.slow_down(60)
began = c.clock()
c.limiter.start("other"); c.limiter.done("other")
assert c.clock() - began >= 60, "the pause holds every kind of request"
# without the header the wait grows, and the fifth in a row ends the run
c = client(lambda *a: (503, {}, {}))
assert "5 times" in stops(lambda: c.ask(W.views_url("A"), "views"))
gaps = [b[0] - a[0] for a, b in zip(c.sent, c.sent[1:])]
assert len(c.sent) == 5 and all(g >= w - 0.01 for g, w in zip(gaps, [5, 10, 20, 40])), gaps
c = client(lambda *a: (403, {}, {}))
assert "403" in stops(lambda: W.collect(c, [(str(i), {}) for i in range(20)], tmp / "no.jsonl"))
assert len(c.sent) <= 3
replies = [(200, {"Retry-After": "8"}, {"error": {"code": "maxlag"}}), (200, {}, {})]
c = client(lambda *a: replies.pop(0))
assert c.ask(W.API, "api")[0] == 200 and c.sent[1][0] - c.sent[0][0] >= 8

# gzip is unpacked
class Reply:
    status, headers = 200, {"Content-Encoding": "gzip"}
    def __enter__(self): return self
    def __exit__(self, *a): pass
    def read(self): return gzip.compress(b'{"a": 1}')
real, W.OPENER = W.OPENER, type("O", (), {"open": lambda self, *a, **k: Reply()})()
assert W.transport(W.API, None, {})[2] == b'{"a": 1}'
W.OPENER = real

# never over 150 a minute or 3 at once
running, most = [0], [0]
guard = threading.Lock()
def slow(url, data):
    with guard: running[0] += 1; most[0] = max(most[0], running[0])
    time.sleep(0.002)
    with guard: running[0] -= 1
    return OK
c = client(slow)
W.collect(c, [(str(i), {}) for i in range(400)], tmp / "rate.jsonl")
starts = sorted(t for t, _ in c.sent)
assert len(starts) == 400 and 1 <= most[0] <= 3, most
assert all(sum(a <= b <= a + 60 for b in starts) <= 150 for a in starts)
assert min(b - a for a, b in zip(starts, starts[1:])) >= 0.4
# one kind with a gap, such as Wikidata's 2 seconds, waits that long after the last answer
c = client(lambda *a: OK)
c.ask(W.SPARQL, "wikidata", gap=2); c.ask(W.SPARQL, "wikidata", gap=2)
assert c.sent[1][0] - c.sent[0][0] >= 2 - 1e-5
clock = Clock()
held = W.Limiter(clock, clock.sleep)
for _ in range(3): held.start("x")
assert not held.slots.acquire(blocking=False)

# the choice of old names
plain = W.plain_titles("Matrix, The (1999)", "The_Matrix")
for good in ["The_Matrix", "The_matrix", "The_Matrix_(film)", "The_Matrix_(1999_film)", "The_Matrix_(movie)"]:
    assert W.is_old_name(good, plain), good
for bad in ["Matrix", "The_Matrix_(franchise)", "The_Matrix_(soundtrack)", "Neo_(The_Matrix)", "The_Matrix_2"]:
    assert not W.is_old_name(bad, plain), bad
assert {"seven", "se7en"} <= W.plain_titles("Seven (a.k.a. Se7en) (1995)", "Seven_(1995_film)")
assert "le fabuleux destin d'amélie poulain" in W.plain_titles("Amelie (Fabuleux destin d'Amélie Poulain, Le) (2001)", "Amélie")
assert W.release_year("Seven (a.k.a. Se7en) (1995) ") == 1995 and W.release_year("No year") is None

# rule 2's names: only for a bracketed article, never today's or a redirect
got = W.names_to_check("Her (2013)", "Her_(2013_film)", ["Her_(movie)"])
assert got == ["Her", "Her_(film)"], got
assert W.names_to_check("Matrix, The (1999)", "The_Matrix", []) == []

# the move log: periods
def history(name, today, logs): return W.history(name, today, logs, W.arrivals(logs))
T = "2024-12-24T19:44:56Z"
logs = {"Her_(film)": [(T, "Her_(2013_film)")], "Her_(2013_film)": []}
assert history("Her_(film)", "Her_(2013_film)", logs) == ([(None, T)], [], set())
assert history("Her_(film)", "Her_(2013_film)", {"Her_(film)": logs["Her_(film)"]})[2] == {"Her_(2013_film)"}
d = [f"20{y}-05-15T00:00:00Z" for y in (16, 18, 20, 22)]
# two steps: A -> B -> today
chain = {"A": [(d[0], "B")], "B": [(d[1], "C")], "C": []}
assert history("A", "C", chain)[0] == [(None, d[0])] and history("B", "C", chain)[0] == [(d[0], d[1])]
assert history("A", "C", {"A": chain["A"]})[2] == {"B"}, "the middle name is asked for"
# away and back, then on to today's name: two periods, and no loop
away = {"N": [(d[0], "M"), (d[2], "T")], "M": [(d[1], "N")], "T": []}
assert history("N", "T", away)[0] == [(None, d[0]), (d[1], d[2])] and history("M", "T", away)[0] == [(d[0], d[1])]
# the name went to another film afterwards, or belonged to one before
later = {"N": [(d[0], "Mine"), (d[2], "Theirs")], "Mine": [], "Theirs": []}
assert history("N", "Mine", later)[:2] == ([(None, d[0])], [(d[0], d[2])])
assert history("N", "Theirs", later)[:2] == ([(d[0], d[2])], [(None, d[0])])
# moved on from the name it was moved to: not this article's after all
gone = {"N": [(d[0], "T")], "T": [(d[1], "Elsewhere")], "Elsewhere": []}
assert history("N", "T", gone)[0] == []

# trimming: only complete months before a move in the middle of a month
months = {m: 1 for m in ("2024-10", "2024-11", "2024-12", "2025-01")}
assert list(W.trim(months, dict(rule=2, periods=[(None, T)]))) == ["2024-10", "2024-11"]
assert list(W.trim(months, dict(rule=2, periods=[("2024-10-02T00:00:00Z", T)]))) == ["2024-11"]
assert list(W.trim(months, dict(rule=1, left_out=[(None, "2024-11-03T00:00:00Z")]))) == ["2024-12", "2025-01"]
assert W.month_bounds("2023-12") == ("2023-12-01T00:00:00Z", "2024-01-01T00:00:00Z")

# two films of one year: the name redirects to one now and was the other's before
films = [("Now_(film)", "X (1995)", ["X_(1995_film)"]), ("X_(Indian_film)", "X (1995)", [])]
was = {"X_(1995_film)": [(d[1], "X_(Indian_film)")], "X_(Indian_film)": []}
info = {n: dict(now=n, exists=n == "X_(1995_film)") for f in films for n in W.names_to_check(f[1], f[0], f[2])}
jobs = W.old_names(films, info, was)[0]
mine = jobs["X_(Indian_film)", "X_(1995_film)"]["periods"]
assert mine == [(None, d[1])] and jobs["Now_(film)", "X_(1995_film)"]["left_out"] == mine
# a period with no complete month is not asked for
short = {"X_(1995_film)": [("2018-05-20T00:00:00Z", "X_(Indian_film)")], "X_(Indian_film)": [],
         "Other": [("2018-05-02T00:00:00Z", "X_(1995_film)")]}
assert W.old_names(films[1:], info, short)[0] == {}

# the two steps end to end: Her, a redirect covered by rule 1, a shared name, no double counting
out = tmp / "moves"; out.mkdir()
pd.DataFrame({"movieId": [1, 2, 3], "title": ["Her (2013)", "Matrix, The (1999)", "Her (1998)"]}).to_csv(out / "movies.csv", index=False)
pd.DataFrame({"movieId": [1, 2, 3], "imdb": "", "wikidata": "", "title": ["Her_(2013_film)", "The_Matrix", "Her_(1998_film)"],
              "language": ""}).to_csv(out / "articles.csv", index=False)
(out / "redirects.jsonl").write_text("".join(json.dumps(r) + "\n" for r in [
    {"title": "Her_(2013_film)", "redirects": ["Her_(movie)"]},
    {"title": "The_Matrix", "redirects": ["The_Matrix_(film)", "The_Matrix_(1999_film)", "Neo"]},
    {"title": "Her_(1998_film)", "redirects": []}]), encoding="utf-8")
before = "2017-03-10T00:00:00Z"   # the 1998 film had "Her (film)" until then, the 2013 film after
wikilog = {"Her (film)": [(before, "Her (1998 film)"), (T, "Her (2013 film)")]}
def wikipedia(url, data):
    if data is None:  # views
        return 200, {}, {"items": [{"timestamp": f"{m}0100", "views": 5} for m in ("201601", "201703", "201801", "202101")]}
    q = dict(W.urllib.parse.parse_qsl(data.decode()))
    if q.get("prop") == "info":
        titles = q["titles"].split("|")
        there = {"Her (film)": {"redirect": True}, "Her": {}}
        return 200, {}, {"query": {"normalized": [{"from": t, "to": t.replace("_", " ")} for t in titles],
            "pages": [{"title": n, **there.get(n, {"missing": True})} for n in (t.replace("_", " ") for t in titles)]}}
    found = wikilog.get(q["letitle"].replace("_", " "), [])
    return 200, {}, {"query": {"logevents": [{"timestamp": t, "params": {"target_title": to}} for t, to in found]}}
c = client(wikipedia)
W.moves(c, out, out, dry_run=True); W.renamed(c, out, out, dry_run=True)
assert not c.sent and not (out / "moves.jsonl").exists()
W.moves(c, out, out)
asked = len(c.sent)
assert all(b[0] - a[0] >= W.SPACING - 1e-5 for a, b in zip(c.sent, c.sent[1:])), "under 150 a minute"
W.moves(c, out, out)
assert len(c.sent) == asked, "a rerun asks nothing"
W.renamed(c, out, out)
saved = {(r["current"], r["title"]): r for r in W.lines(out / "views-renamed.jsonl")}
assert set(saved) == {("Her_(2013_film)", "Her_(movie)"), ("The_Matrix", "The_Matrix_(film)"), ("The_Matrix", "The_Matrix_(1999_film)"),
                      ("Her_(2013_film)", "Her_(film)"), ("Her_(1998_film)", "Her_(film)")}, set(saved)
new, old = saved["Her_(2013_film)", "Her_(film)"], saved["Her_(1998_film)", "Her_(film)"]
assert (new["rule"], new["from"], new["until"]) == (2, before, T) and list(new["views"]) == ["2018-01", "2021-01"]
assert (old["from"], old["until"]) == (None, before) and list(old["views"]) == ["2016-01"], "no month goes to two films"
assert saved["The_Matrix", "The_Matrix_(film)"]["rule"] == 1 and len(saved["The_Matrix", "The_Matrix_(film)"]["views"]) == 4
assert sum("Her_%28film%29" in u for _, u in c.sent) == 1, "one request for a shared name"
asked = len(c.sent)
W.renamed(c, out, out)
assert len(c.sent) == asked

# one copy at a time, and the lock goes with the process that held it
first = W.lock_file(tmp / "lock")
assert "already running" in stops(lambda: W.lock_file(tmp / "lock"))
first.close()
W.lock_file(tmp / "lock").close()
print("wikipedia views ok")
