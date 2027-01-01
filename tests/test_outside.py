"""python tests/test_outside.py   Checks what build_outside.py takes and what it leaves out. No network."""
import datetime, json, pathlib, subprocess, sys, tempfile
ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "pipeline"))
import build_outside as B


def refuses(call, *args):
    try:
        call(*args)
    except ValueError:
        return True
    return False


# IMDb's file: only wanted ids, at least 100 votes, one decimal, and never the vote count
rows = ["tconst\taverageRating\tnumVotes\n", "tt1\t8.4\t5000\n", "tt2\t9.9\t99\n", "tt3\t7\t100\n", "tt4\t6.1\t800\n"]
assert B.imdb_scores(rows, {"tt1", "tt2", "tt3", "tt5"}) == {"tt1": 8.4, "tt3": 7.0}
assert refuses(B.imdb_scores, ["tt1\t11.0\t500\n"], {"tt1"}), "out of range"


def said(value, *dates, rank="NormalRank"):
    return {"value": value, "rank": rank, "dates": list(dates)}


film = datetime.date(2020, 1, 1)
assert B.critics([said("92%", "2021-03-04")], film, 2020)[0] == 92
assert B.critics([said("0%", "2021-03-04")], film, 2020)[0] == 0, "0% is a score"
for bad in ("92/100", "9.2", "101%", "92.5%", ""):
    assert B.critics([said(bad, "2021-03-04")], film, 2020) is None, bad
assert B.critics([said("92%")], film, 2020) is None, "undated"
assert B.critics([said("50%", "2021-01-01"), said("70%", "2022-01-01")], film, 2020) == (70, "2022-01-01")
assert B.critics([said("50%", "2021-01-01", "2023-05-05"), said("70%", "2022-01-01")], film, 2020) == (50, "2023-05-05"), "the later of the two dates"
assert B.critics([said("50%", "2021-01-01", rank="PreferredRank"), said("70%", "2022-01-01")], film, 2020)[0] == 50
assert B.critics([said("50%", "2021-01-01", rank="DeprecatedRank")], film, 2020) is None
assert B.critics([said("92%", "2020-03-30")], film, 2020) is None, "89 days after release"
assert B.critics([said("92%", "2020-03-31")], film, 2020)[0] == 92, "90 days after release"
assert B.critics([said("92%", "2020-12-31")], None, 2020) is None, "no release date: a later year"
assert B.critics([said("92%", "2021-01-01")], None, 2020)[0] == 92

# the Rotten Tomatoes page
assert B.page_id([["m/heat", "NormalRank"]], "m") == "m/heat"
assert B.page_id([["tv/heat", "NormalRank"]], "m") is None
assert B.page_id([["tv/the-wire/s01", "NormalRank"]], "tv") == "tv/the-wire/s01"
assert B.page_id([["m/a", "NormalRank"], ["m/b", "PreferredRank"]], "m") == "m/b"
assert B.page_id([["m/a", "NormalRank"], ["m/b", "NormalRank"]], "m") is None, "two and neither preferred"
assert B.page_id([["m/a", "DeprecatedRank"]], "m") is None
for bad in ('m/a"><script>', "m/a b", "https://x.test/m/a", "m/a/b", "m/"):
    assert B.page_id([[bad, "NormalRank"]], "m") is None, bad

# TVmaze's search, then Wikidata must agree
found = [{"show": {"id": 7, "name": "Broadchurch", "premiered": "2013-03-04", "weight": 9, "externals": {"imdb": "tt2249364"}}},
         {"show": {"id": 8, "name": "Gracepoint", "premiered": "2014-10-02", "weight": 4, "externals": {"imdb": None}}}]
assert B.tvmaze_show(found, "Broadchurch", 2013) == (7, "tt2249364")
assert B.tvmaze_show(found, "Gracepoint", 2014) == (8, None)
assert B.tvmaze_show(found, "Missing", 2014) is None
assert B.same_show("tt1", 7, {7: {"tt1"}}, {}, "A", 2013)
assert not B.same_show("tt1", 7, {7: {"tt2"}}, {"tt1": [("A", 2013)]}, "A", 2013), "Wikidata has another id for this TVmaze show"
assert B.same_show("tt1", 7, {}, {"tt1": [("A", 2013)]}, "A", 2013)
assert not B.same_show("tt1", 7, {}, {"tt1": [("A", 1999)]}, "A", 2013)
assert not B.same_show("tt1", 7, {}, {"tt1": [("B", 2013)]}, "A", 2013)
assert not B.same_show("tt1", 7, {}, {}, "A", 2013)

# running times, from Wikidata: the median of the sensible ones, and none where they differ by more than 10 minutes
def one(*minutes, rank="Normal"):
    return {"imdb": [["tt1", rank]], "minutes": list(minutes)}
for minutes, want in (([120, 128, 125], 125), ([100, 110], 105), ([90, 93], 92), ([150, 12, 900], 150), ([40], 40), ([360], 360),
                      ([100, 111], None), ([165, 202], None), ([119, 144], None), ([39, 361], None), ([], None)):
    assert B.running_times({"Q1": one(*minutes)}).get("tt1") == want, minutes
assert B.running_times({"Q1": one(90, rank="DeprecatedRank")}) == {}
# two Wikidata items with one IMDb id count together
assert B.running_times({"Q1": one(100), "Q2": one(104)}) == {"tt1": 102}
assert B.running_times({"Q1": one(40), "Q2": one(360)}) == {}

# the file
data = {"films": {"tt1": [8.4, 92, "m/heat", 170, 949], "tt2": [None, 0, "m/x", None, None]},
        "shows": {"Broadchurch|2013": ["tt2249364", 8.3, None, None, 7]},
        "ids": {"Heat|1995": "tt1"}}
B.check(data, 1)
assert refuses(B.check, data, 2), "1 of 2 films with an IMDb score is under 90%"
for bad in ([10.5, None, None, None, 1], [8.0, 101, "m/a", None, 1], [8.0, -1, "m/a", None, 1], [8.0, 9.5, "m/a", None, 1], [8.0, 90, "x", None, 1], [8.0, 90, None, None, 1],
            [8.0, None, None, 39, 1], [8.0, None, None, 361, 1], [8.0, None, None, 90.5, 1], [8.0, None, None, 90, 0], [8.0, None, None, 90, "949"]):
    assert refuses(B.check, {"films": {"tt1": bad}, "shows": {}, "ids": {}}, 1), bad
text = B.render(data, "2026-12-31")
for word in ("build_outside.py", "IMDb", "Wikidata", "TVmaze", "2026-12-31", "display only: the engines never read this"):
    assert word in text.split("(function")[0], word
tmp = pathlib.Path(tempfile.mkdtemp()) / "outside.js"
tmp.write_text(text, encoding="utf-8")
got = subprocess.run(["node", "-e", "console.log(JSON.stringify(require(process.argv[1])))", str(tmp)], capture_output=True, check=True).stdout
assert json.loads(got) == data

# every request names a generic client, and only the three sources
assert B.AGENT == "film-list-builder/1.0"
assert refuses(B.get, "https://www.imdb.com/title/tt1/")
assert refuses(B.get, "https://www.rottentomatoes.com/m/heat")
print("ok")
