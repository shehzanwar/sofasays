"""python tests/test_app_picks.py   Checks the test of the app's three picks on invented films and people.

Needs node and the pipeline's Python packages, but none of the downloaded data and not the longer film list."""
import json, pathlib, subprocess, sys, tempfile
import numpy as np

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "pipeline" / "experiments"))
import app_picks as ap

# every variant still patches the engine as it is, and a changed engine fails loudly
node = lambda js: subprocess.run(["node", "-e", js], cwd=ROOT, capture_output=True, text=True)
assert subprocess.run(["node", str(ap.NODE), "--check"], capture_output=True).returncode == 0
broken = node("require('./pipeline/experiments/app_picks.js').patched('abc', [['xyz', '']])")
assert broken.returncode and "has changed" in broken.stderr
twice = node("require('./pipeline/experiments/app_picks.js').patched('aa', [['a', '']])")
assert twice.returncode and "found 2" in twice.stderr

# 20 dramas and 10 comedies; film 10 is the one to find, film 11 the one that will be disliked
films = [dict(i=i, t="target" if i == 10 else f"film {i}", y=2000, g=["Drama" if i < 20 else "Comedy"], k=.5, q=.8, tags=[],
              v=[float(x) for x in np.random.default_rng(i).normal(size=4)]) for i in range(30)]
people = [dict(user=u, seen=[0 if u else 12], loved=[0], disliked=[], told=1,
               later=[10], later_disliked=[11], later_rated=[10, 11]) for u in range(5)]

FAKE = """const E = require(%s);
module.exports = { ...E,
  groups: (films, genre) => films.filter(f => !f.teach && f.g.includes(genre)).slice(0, 3).map(f => ({ center: f.u, films: [f] })),
  picks: (films, o) => %s.map((t, j) => ({ role: ['safe', 'bridge', 'dare'][j], film: films.find(f => f.t === t) })) };
"""
F = dict(n=30, films=films, cand=np.ones(30, bool), measured=np.arange(30) % 2 == 0, estimated=np.arange(30) % 2 == 1,
         views=np.arange(30, 0, -1.0), year=np.full(30, 2000), fame=np.full(30, .5))

with tempfile.TemporaryDirectory() as tmp:
    tmp = pathlib.Path(tmp)
    (tmp / "rounds.json").write_text(json.dumps(dict(genres=["Drama", "Comedy"], out=[], fame={}, people=people, films=films)))

    def run(name, titles):
        engine = tmp / f"{name}.js"
        engine.write_text(FAKE % (json.dumps(str(ROOT / "web" / "engine.js")), json.dumps(titles)))
        got = ap.answers(tmp / "rounds.json", "app", tmp / f"{name}.json", engine=engine)
        assert got["eligible"] == 5 and {r["genre"] for r in got["rounds"]} == {"Drama"}
        return {s: ap.measure(F, people, got["rounds"], np.array([r[s]["picks"] for r in got["rounds"]])) for s in ("history", "fresh")}

    for s, m in run("finds", ["target", "film 20", "film 13"]).items():
        assert m["people"] == 5 and m["hit3"].mean() == 1 and m["hit_safe"].mean() == 1 and m["hit_dare"].mean() == 0
        assert ap.share(m) == 0 and m["rated"].sum() == 5
    for s, m in run("misses", ["film 14", "film 11", "nothing"]).items():
        assert m["hit3"].mean() == 0 and m["deep"].mean() == 0
        assert ap.share(m) == 1 and m["disliked"].sum() == 5 and m["disliked_bridge"].sum() == 5 and m["disliked_safe"].sum() == 0
        assert m["empty_dare"] == 1 and m["empty_safe"] == 0

    # the real engine answers invented rounds: three films, none of them one already seen or shown
    got = ap.answers(tmp / "rounds.json", "app", tmp / "real.json")
    for r in got["rounds"]:
        for s in ("history", "fresh"):
            assert r[s]["picks"][0] >= 0 and not set(r[s]["picks"]) & set(r["shown"] + people[r["p"]]["seen"])
    assert ap.answers(tmp / "rounds.json", "app", tmp / "again.json") == got, "the same answers on every run"

# the parameters of older settings: set as the app is they give the app's own picks, and each one does what it says
APP = dict(rq="own", m=.35, safeQ=.6, safeK=.5, bridgeQ=.3, bridgeK=.35, dareC=0, floor=.5)
with tempfile.TemporaryDirectory() as tmp:
    tmp = pathlib.Path(tmp)
    rng = np.random.default_rng(1)
    many = [dict(i=i, t=f"film {i}", y=2000, g=["Drama" if i < 40 else "Comedy"], k=round(float(rng.uniform(.2, 1)), 2),
                 q=round(float(rng.uniform(.7, 1)), 2), tags=[], v=[float(x) for x in rng.normal(size=6)]) for i in range(60)]
    folk = [dict(user=u, seen=[u], loved=[u], disliked=[], told=30, later=[10 + u], later_disliked=[], later_rated=[10 + u]) for u in range(8)]
    (tmp / "rounds.json").write_text(json.dumps(dict(genres=["Drama"], out=[], fame={}, people=folk, films=many,
                                                     rq=dict(flat={str(i): 1.0 for i in range(60)}))))
    base = ap.answers(tmp / "rounds.json", "any", tmp / "base.json")["rounds"]  # a setting takes any film, word or none
    settings = [APP, {**APP, "floor": .9}, {**APP, "dareC": -5}, {**APP, "m": 0, "safeK": 9, "bridgeK": 9, "safeQ": 0},
                {**APP, "rq": "flat", "m": 0, "safeK": 0}, {}]
    job = tmp / "job.json"
    job.write_text(json.dumps(dict(input=str(tmp / "rounds.json"), settings=settings, cap=100)))
    subprocess.run(["node", str(ap.NODE), str(job), str(tmp / "out.json")], check=True)
    got = json.loads((tmp / "out.json").read_text())["runs"]
    for s in ("history", "fresh"):
        assert got[0][s] == [r[s]["picks"] for r in base], "the app's own weights, as parameters, are the app"
    fame = lambda i: many[i]["k"]
    for r, floored, bonus, famous in zip(base, got[1]["fresh"], got[2]["fresh"], got[3]["fresh"]):
        left = lambda g: [f for f in many if g == f["g"][0] and f["i"] not in r["shown"] + [folk[r["p"]]["user"]]]
        assert fame(famous[1]) == max(f["k"] for f in left("Comedy")), "all weight on fame: the best known"
        if floored[2] >= 0 and fame(floored[2]) < .9:
            assert fame(bonus[2]) < .9, "under the floor only when nothing over it will do"
    assert got[1]["history"] == got[0]["history"], "the floor is only for someone who has told nothing"
    assert got[4]["fresh"] != got[0]["fresh"]
    assert got[5] != got[0], "the app as it was picks differently"

# the simple list's shape: two in the genre, the one outside it in the middle
block = lambda rows, items: [dict(rows=np.array(rows), items=np.array(items))]
picks = ap.two_and_one(2, block([0, 1], [1, 2, 3]), block([0, 1], [7, 8, 9]), lambda b: np.tile(b[0]["items"], (2, 1)))
assert picks.tolist() == [[1, 7, 2], [1, 7, 2]]
# a film with no views has the lowest fame, and fame rises with views
fame = ap.fame_at(np.array([1.0, 2, 3, np.nan]), np.array([False, False, True, False]))
assert fame[3] == .2 and fame[0] < fame[1] < fame[2] and abs(fame[2] - .95) < 1e-9
print("ok")
