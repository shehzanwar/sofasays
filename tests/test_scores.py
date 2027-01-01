"""python tests/test_scores.py   Checks how build_scores.py matches titles. No network."""
import json, pathlib, sys, tempfile
ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "pipeline"))
import build_scores
from build_scores import film_score, show_score, slim

rows = [["Dune", "2021", 7.8, 13000], ["Dune", "1984", 6.2, 3300], ["Tiny", "2020", 9.9, 12]]
assert film_score(rows, "Dune", 2021) == 7.8
assert film_score(rows, "Dune", 1984) == 6.2
assert film_score(rows, "Tiny", 2020) is None
assert film_score(rows, "Missing", 2020) is None
assert film_score([["Up", "2009", 7.949, 100]], "Up", 2009) == 7.9, "one decimal, and 100 votes is enough"
shows = [{"show": {"name": "Broadchurch", "premiered": "2013-03-04", "weight": 98, "rating": {"average": 8.4}}},
         {"show": {"name": "Gracepoint", "premiered": "2014-10-02", "weight": 40, "rating": {"average": None}}}]
assert show_score(shows, "Broadchurch", 2013) == 8.4
assert show_score(shows, "Gracepoint", 2014) is None

# IMDb's columns come with the dataset's rows and must not be kept
row = {"title": "Up", "release_date": "2009-05-28", "vote_average": 7.9, "vote_count": 500, "averageRating": 1.0, "numVotes": 2}
assert slim([{"row": row}]) == [["Up", "2009", 7.9, 500]]

# a lookup that fails leaves the old file as it was
tmp = pathlib.Path(tempfile.mkdtemp())
build_scores.OUT, build_scores.CACHE = tmp / "scores.js", tmp / "raw" / "cache.json"
build_scores.OUT.write_text("old", encoding="utf-8")


def down(*a, **k):
    raise OSError("offline")


build_scores.fetch = down
try:
    build_scores.main()
except OSError:
    pass
else:
    raise AssertionError("a failed lookup must stop the run")
assert build_scores.OUT.read_text(encoding="utf-8") == "old"
print("scores ok")
