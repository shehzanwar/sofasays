"""Which settings of the three picks could pass? Searched on the January 2022 tuning half only.

    python pipeline/experiments/app_tuning.py

Run before web/engine.js took setting S8, to choose it: its "now" is the app as it was (app_picks.js, OLD), and
docs/research/app-picks-tuning.txt is that record. A new run uses today's film list, so its numbers differ a little.

The tuning half's people are split in two by a fixed seed. Settings are tried on A; the shortlist, chosen from A's
numbers, is reported on B. The half kept for the final score is never read. Every setting is a copy of
web/engine.js with its weights as parameters (app_picks.js, `tuned`); nothing in web/ or in the film list changes.
Writes docs/research/app-picks-tuning.txt.
"""
import hashlib, json, pathlib, pickle, subprocess, sys, time
from concurrent.futures import ThreadPoolExecutor

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import app_picks as ap  # before numpy: it limits the maths threads
import numpy as np
import liked_together as lt
import wikipedia_popularity as wp
import film_tone

CUT, HALF = ap.TUNE
OUT = lt.ROOT / "docs" / "research" / "app-picks-tuning.txt"
WORK = ap.WORK / "tune"
WORKERS = 4
NOW = dict(rq="a", m=None, safeQ=.35, safeK=.1, bridgeK=0.0, dareC=.5, floor=0.0)
SCENARIOS = (("history", "WITH HISTORY"), ("fresh", "NEW VISITOR"))


def s(**changes):
    return {**NOW, **changes}


def name(setting):
    """Only what differs from the app now."""
    words = dict(rq="rank q", m="match", safeQ="safe q", safeK="safe fame", bridgeK="bridge fame", dareC="dare penalty", floor="dare floor")
    said = [f"{words[k]} {'z' if k == 'm' and v is not None else ''}{v}" for k, v in setting.items() if v != NOW[k]]
    return ", ".join(said) or "as the app was"


# ---------------------------------------------------------------- the data

def half_of_half(user):
    return hashlib.md5(f"ab:{lt.SEED}:{user}".encode()).digest()[0] & 1


def ranking_qualities(F):
    """a: the list's q. b: the same line without the upper clip. c: estimates keep film-tone's own, shrunk spread.
    d: both. Our hand-tagged films keep their hand scores in all four."""
    rows, measured = film_tone.load()
    stretched = film_tone.column(rows, "quality", measured)
    of_qid = {r["wikidata_id"]: i for i, r in enumerate(rows)}
    qid = {f["imdb"]: q for q, f in ap.facts().items() if f.get("imdb")}
    hand = ap.sample_size()
    out = {k: {} for k in "abcd"}
    for f in F["films"]:
        i, row = f["i"], of_qid.get(qid.get(f["id"]))
        if not F["cand"][i] or i < hand or row is None:
            continue
        wide, own = .6 + .2 * stretched[row], .6 + .2 * F["quality"][i]
        assert abs(np.clip(wide, .2, 1) - f["q"]) < .0051, ("the list's quality is not film_tone's line", f["t"])
        for k, v in (("a", f["q"]), ("b", max(.2, wide)), ("c", np.clip(own, .2, 1)), ("d", max(.2, own))):
            out[k][i] = round(float(v), 4)
    return out


def prepare(say):
    films = ap.film_list()
    F = ap.films_at(CUT, films, say)
    people = ap.people_at(CUT, HALF, F, say)
    rq = ranking_qualities(F)
    groups = {}
    WORK.mkdir(parents=True, exist_ok=True)
    for bit, letter in enumerate("AB"):
        some = [p for p in people if half_of_half(p["user"]) == bit]
        path = WORK / f"rounds-{letter}.json"
        ap.write_input(path, F, some)
        data = json.loads(path.read_text(encoding="utf-8"))
        path.write_text(json.dumps({**data, "rq": rq}), encoding="utf-8")
        groups[letter] = dict(people=some, path=path)
        say(f"Group {letter}: {len(some):,} people of the tuning half.")
    return F, groups


# ---------------------------------------------------------------- running settings

def run_settings(G, settings):
    """{key: (rounds, {scenario: picks})} for one group, kept on disk so a second run is quick."""
    stamp = hashlib.md5(G["path"].read_bytes() + (ap.ROOT / "web" / "engine.js").read_bytes() + ap.NODE.read_bytes()).hexdigest()[:10]
    cache_path = WORK / f"picks-{G['path'].stem}-{stamp}.pkl"
    done = pickle.loads(cache_path.read_bytes()) if cache_path.exists() else {}
    todo = list({json.dumps(x, sort_keys=True): x for x in settings if json.dumps(x, sort_keys=True) not in done}.values())

    def batch(k):
        job, out = WORK / f"job-{k}.json", WORK / f"out-{k}.json"
        job.write_text(json.dumps(dict(input=str(G["path"]), settings=todo[k::WORKERS], cap=ap.CAP)), encoding="utf-8")
        subprocess.run(["node", "--max-old-space-size=2048", str(ap.NODE), str(job), str(out)], check=True)
        got = json.loads(out.read_text(encoding="utf-8"))
        job.unlink()
        out.unlink()
        return got

    if todo:
        with ThreadPoolExecutor(WORKERS) as pool:
            for k, got in enumerate(pool.map(batch, range(min(WORKERS, len(todo))))):
                for setting, run in zip(todo[k::WORKERS], got["runs"]):
                    done[json.dumps(setting, sort_keys=True)] = (got["rounds"], {x: np.array(run[x]) for x, _ in SCENARIOS})
        cache_path.write_bytes(pickle.dumps(done))
    return [done[json.dumps(x, sort_keys=True)] for x in settings]


# ---------------------------------------------------------------- measuring

def measure(F, G, rounds, picks, many=None):
    """ap.measure, and how varied and how little known the picks are."""
    ap.check_picks(F, G["people"], rounds, picks)
    m = ap.measure(F, G["people"], rounds, picks, many)
    keep = np.ones(len(rounds), bool) if many is None else np.isin([r["p"] for r in rounds], many)
    kept = picks[keep]
    films, counts = np.unique(kept[kept >= 0], return_counts=True)
    m["films"], m["top"] = len(films), counts.max() / len(kept)
    for j, role in enumerate(ap.ROLES):
        real = kept[:, j][kept[:, j] >= 0]
        m["fame_" + role] = float(np.median(F["fame"][real]))
    return m


def the_list(F, G, rounds, share, known="views"):
    """The list to beat on these rounds. known="fame": the app's own year of views in place of last month's."""
    inner, outer = ap.blocks_of(F, G["people"], rounds, True), ap.blocks_of(F, G["people"], rounds, False)
    if known == "views":
        pick = ap.mixed(F, share, F["quality"])
    else:
        def one(j, b):
            at = b["items"]
            return (1 - share) * lt.zscore(F["fame"][at]) + share * lt.zscore(np.nan_to_num(F["quality"][at], nan=np.nanmean(F["quality"])))
        pick = lambda blocks: lt.picks_of(blocks, one)
    return ap.two_and_one(len(rounds), inner, outer, pick)


# ---------------------------------------------------------------- tables

COLUMNS = (f"  {'setting':<104}{'hit@3':>6}{'safe':>6}{'brdg':>6}{'dare':>6} |{'disl':>5}{'safe':>5}{'brdg':>5}{'dare':>5} |"
           f"{'out50':>6}{'2014+':>6}{'est':>5}{'films':>6}{'top':>5}{'fame s/b/d':>15} |{'hit-list':>9}{'disl-list':>10}")


def line(label, m, bar):
    pc = lambda x: f"{100 * x:.1f}"
    return (f"  {label:<104}" + "".join(f"{pc(m[k].mean()):>6}" for k in ("hit3", "hit_safe", "hit_bridge", "hit_dare")) + " |"
            + "".join(f"{pc(ap.share(m, k)):>5}" for k in ("", "safe", "bridge", "dare")) + " |"
            + f"{pc(m['deep'].mean()):>6}{100 * m['new']:>6.0f}{100 * m['guessed']:>5.0f}{m['films']:>6}{100 * m['top']:>5.0f}"
            + f"{m['fame_safe']:>6.2f}/{m['fame_bridge']:.2f}/{m['fame_dare']:.2f} |"
            + f"{100 * (m['hit3'].mean() - bar['hit3'].mean()):>+9.1f}{100 * (ap.share(m) - ap.share(bar)):>+10.1f}")


def screen_table(say, F, G, title, labelled, share, many=None):
    """One line per setting and scenario, against the list to beat (point values; ranges are for group B)."""
    got = run_settings(G, [x for _, x in labelled])
    out = {}
    for scenario, heading in SCENARIOS:
        say(f"\n{title}. {heading}")
        say(COLUMNS)
        rounds = got[0][0]
        bar = measure(F, G, rounds, the_list(F, G, rounds, share), many)
        say(line("THE LIST TO BEAT", bar, bar))
        for (label, setting), (rounds, picks) in zip(labelled, got):
            out[label, scenario] = m = measure(F, G, rounds, picks[scenario], many)
            say(line(label, m, bar))
    return out


# ---------------------------------------------------------------- what is tried

STRONG = dict(rq="c", m=.1, safeK=.8, safeQ=1.0, bridgeK=.8)  # the strongest of the one-lever settings, together
MATCHES = (None, 0.0, .1, .2, .35, .5, .7, 1.0)


def families():
    """One lever at a time, from the app as it is."""
    return {
        "1. Ranking quality (a now, b no upper clip, c estimates shrunk, d both)": [s(rq=k) for k in "abcd"],
        "2. Match (None: raw cosine as now; z: standardised in the pool, weight in units of 0.1)": [s(m=m) for m in MATCHES],
        "3. Safe: fame and quality weights": [s(safeK=k, safeQ=q) for q in (.35, .6, 1.0) for k in (.1, .2, .35, .5, .8)],
        "4. Bridge: fame weight": [s(bridgeK=k) for k in (0.0, .1, .2, .35, .5, .8)],
        "5. Hear Me Out: fame penalty when nothing is told (negative: a bonus), and a fame floor then":
            [s(dareC=c, floor=f) for c in (.5, .25, 0.0, -.1, -.2) for f in (0.0, .35, .5)],
    }


def combined():
    """The best of each family on A, together. Chosen by reading A's one-lever tables."""
    out = [s(rq=rq, m=m, safeK=k, safeQ=q, bridgeK=bk) for rq in ("a", "c") for m in (.1, .2, .35)
           for k, q in ((.5, .6), (.8, .6), (.8, 1.0)) for bk in (.35, .8)]
    out += [s(rq=rq, m=m, safeK=.8, safeQ=1.0, bridgeK=.8) for rq in ("a", "c") for m in (None, 0.0)]
    out += [s(**{**STRONG, "dareC": c, "floor": f}) for c, f in ((.25, 0.0), (.25, .5), (0.0, 0.0), (0.0, .5), (-.1, 0.0), (-.1, .5), (-.2, .5))]
    return out


def beyond():
    """Fame weighted past the range asked for, to see where it stops helping. A diagnostic, not on offer."""
    return [s(**{**STRONG, "safeK": k, "bridgeK": k, "m": m}) for m in (0.0, .1) for k in (1.5, 3.0)]


def shortlist():
    """Steps from the app as it is towards, and past, the list to beat. Chosen from A; B had not been looked at."""
    match = s(m=.1)
    quality = {**match, "rq": "c"}
    light = {**quality, "safeK": .2, "safeQ": .6, "bridgeK": .1}
    famed = {**quality, "safeK": .5, "safeQ": .6, "bridgeK": .35}
    return [("S0 the app as it was", s()),
            ("S1 match: small, standardised", match),
            ("S2 S1 + estimates' quality unstretched", quality),
            ("S3 S2 + a little fame on safe and bridge", light),
            ("S4 S2 + more fame on safe and bridge", famed),
            ("S5 S4 + dare: penalty .25, floor .5", {**famed, "dareC": .25, "floor": .5}),
            ("S6 S4 + dare: no penalty, floor .5", {**famed, "dareC": 0.0, "floor": .5}),
            ("S7 S4 + dare: bonus for fame .1", {**famed, "dareC": -.1}),
            ("S8 S6 with match .35 (more variety)", {**famed, "dareC": 0.0, "floor": .5, "m": .35})]


# ---------------------------------------------------------------- group B

KINDS = [("hit@3", "hit3", None), ("safe", "hit_safe", None), ("bridge", "hit_bridge", None), ("dare", "hit_dare", None),
         ("disliked", None, ""), ("dis. safe", None, "safe"), ("dis. bridge", None, "bridge"), ("dis. dare", None, "dare")]


def minus(m, other, boot, hit, dislike):
    return lt.pts(lt.gain(m[hit], other[hit], boot) if hit else ap.share_gap(m, other, boot, dislike))


def report_b(say, F, G, share, many=None, who="Everyone on B"):
    labelled = shortlist()
    got = run_settings(G, [x for _, x in labelled])
    for scenario, heading in SCENARIOS:
        rounds = got[0][0]
        bar = measure(F, G, rounds, the_list(F, G, rounds, share), many)
        M = [(label, measure(F, G, r, picks[scenario], many)) for (label, _), (r, picks) in zip(labelled, got)]
        say(f"\nB. {who}: {bar['people']:,} people, {bar['rounds']:,} rounds. {heading}")
        say(COLUMNS)
        say(line("THE LIST TO BEAT", bar, bar))
        for label, m in M:
            say(line(label, m, bar))
        say("  Minus the list to beat, in points [95% range, resampling people]")
        say(f"  {'':<44}" + "".join(f"{t:<22}" for t, _, _ in KINDS))
        boot = lt.draws(bar["people"])
        for label, m in M:
            say(f"  {label:<44}" + "".join(f"{minus(m, bar, boot, h, d):<22}" for _, h, d in KINDS))


def decompose(say, F, G, share, many):
    """Is the gap the match being weak, or fame weighted too little?"""
    raw, z, none = dict(m=None), dict(m=.1), dict(m=0.0)
    famed = dict(rq="c", safeK=.5, safeQ=.6, bridgeK=.35, dareC=0.0, floor=.5)
    rows = [("the app now (match raw, fame .1/0)", s()),
            ("match made small, nothing else", s(**z)),
            ("fame up, match as it was (raw)", s(**famed, **raw)),
            ("fame up and match small", s(**famed, **z)),
            ("fame up and no match", s(**famed, **none)),
            ("match small, no fame push", s(rq="c", **z)),
            ("no match, no fame push", s(rq="c", **none))]
    got = run_settings(G, [x for _, x in rows])
    for scenario, heading in SCENARIOS:
        for group, who in ((None, "everyone"), (many, f"people with {ap.MANY}+ loved films")):
            rounds = got[0][0]
            bar = measure(F, G, rounds, the_list(F, G, rounds, share), group)
            fame = measure(F, G, rounds, the_list(F, G, rounds, share, "fame"), group)
            boot = lt.draws(bar["people"])
            say(f"\nB. Where the gap comes from, {who}. {heading}")
            say(f"  {'':<52}{'hit@3':>7}   {'minus the list [95%]':<24}{'disliked':>9}")
            for label, m in [("the list to beat", bar), ("the list to beat, on the app's year of views", fame)] + [
                    (label, measure(F, G, r, picks[scenario], group)) for (label, _), (r, picks) in zip(rows, got)]:
                say(f"  {label:<52}{100 * m['hit3'].mean():>6.1f}%   {lt.pts(lt.gain(m['hit3'], bar['hit3'], boot)):<24}"
                    f"{100 * ap.share(m):>8.1f}%")


def match_question(say, F, G, many):
    """Does any use of the match beat the same setting without it?"""
    bases = [("weights as now", s()), ("weights as S4, dare as S6",
             s(rq="c", safeK=.5, safeQ=.6, bridgeK=.35, dareC=0.0, floor=.5))]
    forms = [("raw cosine", None)] + [(f"standardised, weight {m}", m) for m in MATCHES if m]
    say(f"\nB. People with {ap.MANY}+ loved films: each use of the match minus the same setting without it, in points [95% range]")
    say(f"  {'':<52}" + "".join(f"{h:<52}" for h in ("with history", "new visitor")))
    say(f"  {'':<52}" + "".join(f"{'hit@3':<24}{'disliked':<28}" for _ in SCENARIOS))
    for base_name, base in bases:
        got = run_settings(G, [{**base, "m": 0.0}] + [{**base, "m": m} for _, m in forms])
        say(f"  {base_name}")
        for (label, _), (rounds, picks) in zip(forms, got[1:]):
            row = f"    {label:<50}"
            for scenario, _ in SCENARIOS:
                without = measure(F, G, got[0][0], got[0][1][scenario], many)
                m = measure(F, G, rounds, picks[scenario], many)
                boot = lt.draws(m["people"])
                row += f"{lt.pts(lt.gain(m['hit3'], without['hit3'], boot)):<24}{lt.pts(ap.share_gap(m, without, boot)):<28}"
            say(row)


def repeated(say, F, G):
    say("\nB. The films shown most (share of rounds)")
    labelled = shortlist()
    got = run_settings(G, [x for _, x in labelled])
    for (label, _), (rounds, picks) in zip(labelled, got):
        for scenario, _ in SCENARIOS:
            films, counts = np.unique(picks[scenario][picks[scenario] >= 0], return_counts=True)
            top = np.argsort(-counts, kind="stable")[:4]
            say(f"  {label:<44}{scenario:<9}" + "; ".join(
                f"{F['films'][films[i]]['t']} ({F['films'][films[i]]['y']}) {100 * counts[i] / len(rounds):.0f}%" for i in top))


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    start, lines = time.time(), []

    def say(text=""):
        print(text, flush=True)
        lines.append(text)

    def clock(what):
        print(f"[{time.time() - start:5.0f}s] {what}", file=sys.stderr, flush=True)

    say(f"SEARCH FOR BETTER PICK SETTINGS. {CUT}, tuning half only. Settings tried on group A, shortlist reported on B.")
    say("Columns: hit@3 and hit per pick; disliked share of rated picks, all and per pick; hits outside the 50 best known;")
    say("share of picks from 2014 on and from estimated films; different films shown over all rounds; the share of rounds")
    say("with the most repeated film; median fame of each pick's films; then minus the list to beat, in points.")
    F, groups = prepare(say)
    A = groups["A"]

    # the list to beat's share, chosen again on A alone
    base_rounds = run_settings(A, [NOW])[0][0]
    tried = {a: measure(F, A, base_rounds, the_list(F, A, base_rounds, a))["hit3"].mean() for a in ap.SHARES}
    share = max(tried, key=tried.get)
    say("List to beat on A, hit@3 by share of quality: " + ", ".join(f"{a}: {100 * v:.1f}%" for a, v in tried.items()) + f". Used: {share}.")

    one_lever = families()
    for title, settings in one_lever.items():
        screen_table(say, F, A, "A. " + title, [(name(x), x) for x in settings], share)
    clock("families done")
    together = combined()
    screen_table(say, F, A, "A. 6. Combined", [(name(x), x) for x in together], share)
    past = beyond()
    screen_table(say, F, A, "A. 7. Past the asked range (diagnostic)", [(name(x), x) for x in past], share)
    steps = [x for _, x in shortlist()]
    screen_table(say, F, A, "A. 8. The shortlist", shortlist(), share)
    clock("combined done")

    distinct = {json.dumps(x, sort_keys=True) for some in one_lever.values() for x in some} | {json.dumps(x, sort_keys=True) for x in together + past + steps}
    say(f"\nSettings tried on A: {len(distinct)}.")

    B = groups["B"]
    many = [p for p, person in enumerate(B["people"]) if len(person["loved"]) >= ap.MANY]
    say(f"\n{'=' * 100}\nGROUP B")
    report_b(say, F, B, share)
    report_b(say, F, B, share, many, f"People on B with {ap.MANY}+ loved films")
    decompose(say, F, B, share, many)
    match_question(say, F, B, many)
    repeated(say, F, B)
    OUT.write_text("\n".join(lines) + "\n", encoding="utf-8")
    clock("written")


if __name__ == "__main__":
    main()
