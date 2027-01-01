"""The people for history_rank.js, with every early rating kept on a scale of 10. docs/research/history-ranking.md

    python pipeline/experiments/history_rank.py      a few minutes; writes raw/films/history-rank/

tune.json: app_picks.py's tuning people (half 0 of liked_together's test people at January 2022).
fresh.json: people who were in NEITHER app_picks test. They are test people at January 2020 (5+ likes before, a like
30+ days after) and are not test people at January 2022 or January 2023, so no choice about the app's three picks was
ever made or checked on them. Films, fame and dates are app_picks.py's. Nothing from MovieLens goes into web/.
"""
import json, pathlib, sys

HERE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE.parent))
import app_picks as ap  # imports liked_together first, which limits the maths threads
import liked_together as lt
import numpy as np

OUT = lt.ROOT / "raw" / "films" / "history-rank"
TUNE_CUT, FRESH_CUT = "2022-01-01", "2020-01-01"
OLDER = ("2016-01-01", "2017-07-01", "2019-01-01", "2021-01-01")  # cuts other experiments judged people at


def people_at(cut, who, F, ratings):
    u, m, r, t = ratings
    keep = np.isin(u, who)
    u, m, r, t = u[keep], m[keep], r[keep], t[keep]
    order = np.argsort(u, kind="stable")
    u, m, r, t = u[order], m[order], r[order], t[order]
    at = np.full(int(max(m.max(), max(F["of_movie"]))) + 1, -1)
    for movie, i in F["of_movie"].items():
        at[movie] = i
    stamp = lt.stamp(cut)
    out = []
    for user, a, b in zip(who, np.searchsorted(u, who), np.searchsorted(u, who, side="right")):
        films, rating, when = at[m[a:b]], r[a:b].astype(float), t[a:b]
        early, late = when < stamp, when >= stamp + 30 * lt.DAY
        later = lambda x: sorted({int(i) for i in films[late & x] if i >= 0 and F["cand"][i]})
        here = early & (films >= 0)
        out.append(dict(user=int(user), seen=[int(i) for i in films[here]], ratings=[float(x) for x in rating[here]],
                        avg=float(rating[early].mean()), told=int(early.sum()), later=later(rating >= lt.LIKE),
                        later_disliked=later(rating <= lt.DISLIKE), later_rated=later(rating > 0)))
    return out


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    ratings = lt.load_ratings()
    u, _, r, t = ratings
    ids = {c: lt.split(u, r, t, lt.stamp(c))[0] for c in (TUNE_CUT, ap.FINAL[0], FRESH_CUT) + OLDER}
    tune = np.array([x for x in ids[TUNE_CUT] if lt.half_of(int(x)) == 0])
    engine = np.union1d(ids[TUNE_CUT], ids[ap.FINAL[0]])
    fresh = np.setdiff1d(ids[FRESH_CUT], engine)
    older = np.unique(np.concatenate([ids[c] for c in OLDER]))
    never = np.setdiff1d(fresh, older)
    assert not np.intersect1d(fresh, engine).size
    films = ap.film_list()
    for name, cut, who in (("tune", TUNE_CUT, tune), ("fresh", FRESH_CUT, fresh)):
        F = ap.films_at(cut, films, print)
        people = people_at(cut, who, F, ratings)
        if name == "fresh":
            n = set(never.tolist())
            for p in people:
                p["never"] = p["user"] in n
        candidates = np.flatnonzero(F["cand"])
        (OUT / f"{name}.json").write_text(json.dumps(dict(
            cut=cut, genres=ap.GENRES, out=[f["i"] for f in F["films"] if not f["teach"] and not F["cand"][f["i"]]],
            fame={int(i): round(float(F["fame"][i]), 4) for i in candidates}, people=people)), encoding="utf-8")
        print(f"{name}: {len(people):,} people, ratings before {cut}.")
    print(f"Of the fresh people, {len(never):,} were never test people at any cut any experiment used.")


if __name__ == "__main__":
    main()
