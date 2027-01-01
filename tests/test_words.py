"""python tests/test_words.py   Checks the written lines and the file made from them. No network."""
import csv, json, pathlib, re, subprocess, sys
ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "pipeline"), str(ROOT / "pipeline" / "experiments")]
import build_words as B

good = {"about": "A man does one thing after another.", "brief": "A man does things.", "aside": "It's good.", "wink": "Good.", "source": "https://en.wikipedia.org/w/index.php?oldid=1", "checked": "2026-12-31"}
wrong = lambda **k: B.problems({"Up|2009": {**good, **k}}, {"Up|2009": "tt1"})
assert not wrong()
assert B.problems({"Up|2008": good}, {"Up|2009": "tt1"}), "a title the app can't suggest"
assert wrong(about="Too short.") and wrong(about="word " * 15 + "end.")
assert wrong(wink="") and wrong(aside="") and wrong(stop="Season 1 is enough.") and wrong(stop="That is enough.", stopBrief="Enough.")
assert not wrong(stop="Season 1 is enough.", stopBrief="Season 1 is enough.")
for text in ("It is a must-watch for a quiet evening.", "You will cry at the very end.", "A man finds <b>one</b> thing and another.", "A man does one thing after another"):
    assert wrong(about=text), text
assert wrong(source="") and wrong(checked="today")

films, shows = B.catalog()
assert len(films) == 2082 and len(shows) == 88
written = {k: json.loads((ROOT / f"pipeline/written/{k}.json").read_text(encoding="utf-8")) for k in ("films", "shows")}
assert not B.problems(written["films"], films) + B.problems(written["shows"], shows)
text = (ROOT / "web/words.js").read_text(encoding="utf-8")
data, _ = json.JSONDecoder().raw_decode(text, text.index("root.WORDS = ") + len("root.WORDS = "))
assert {k: v["about"] for k, v in written["films"].items()} == {k: v[0] for k, v in data["movie"].items()}, "rebuild web/words.js"
assert {k: v["about"] for k, v in written["shows"].items()} == {k: v[0] for k, v in data["tv"].items()}, "rebuild web/words.js"

# neither engine may know about the lines
for engine in ("engine.js", "tv-engine.js"):
    assert "WORDS" not in (ROOT / "web" / engine).read_text(encoding="utf-8")
# the two lists of scales agree
spoken = re.search(r"const SCALE = \{(.*?)\n  \};", (ROOT / "web/next/reason.js").read_text(encoding="utf-8"), re.S)[1]
assert set(re.findall(r"(\w+): \[", spoken)) == set(B.SCALES) == set(data["scales"]["names"])

# a scale is only spoken of if it tells our hand-tagged films apart
if B.TONE.exists():
    WORD = {"bleak": "dark", "surreal": "weird", "meditative": "slow-burning", "sentimental": "warm"}
    code = "require('./web/sample-catalog.js');console.log(JSON.stringify(SAMPLE_CATALOG.map(f=>[f.t,String(f.y),f.tags])))"
    ours = json.loads(subprocess.run(["node", "-e", code], cwd=ROOT, capture_output=True, encoding="utf-8", check=True).stdout)
    tone = {(r["title"], r["year"]): r for r in csv.DictReader(B.TONE.open(encoding="utf-8")) if r["basis"] == "measured"}
    for scale in B.SCALES:
        have, lack = [], []
        for t, y, tags in ours:
            if (t, y) not in tone: continue
            strength = dict(tags).get(WORD.get(scale, scale), 0)
            if strength != 1: (have if strength else lack).append(float(tone[t, y][scale]))
        right = sum(a > b for a in have for b in lack) / (len(have) * len(lack))
        assert right >= 0.8, (scale, right)
print("ok")
