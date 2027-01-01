"""New people for settings_check.js: nobody any earlier experiment judged. docs/research/settings-check.md

    python pipeline/experiments/settings_check.py      under a minute; writes raw/films/settings-check/

A test person at a date has 5+ likes before it and a like 30+ days after it. Everyone who was a test person at any
date an earlier experiment used is left out. The rest are taken at six other dates, each person once, at the latest
of those dates where they qualify (then the next). Dates before 2017 are not used: fame needs a year of page views.
Nothing from MovieLens goes into web/.
"""
import json, pathlib, sys

HERE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE.parent))
import history_rank as hr  # imports app_picks and liked_together first, which limits the maths threads
import numpy as np
ap, lt = hr.ap, hr.lt

OUT = lt.ROOT / "raw" / "films" / "settings-check"
USED = ("2016-01-01", "2017-07-01", "2019-01-01", "2020-01-01", "2021-01-01", "2022-01-01", "2023-01-01")
CUTS = ("2021-07-01", "2020-07-01", "2019-07-01", "2018-07-01", "2018-01-01", "2017-01-01")


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    ratings = lt.load_ratings()
    u, _, r, t = ratings
    ids = lambda c: lt.split(u, r, t, lt.stamp(c))[0]
    gone = np.unique(np.concatenate([ids(c) for c in USED]))
    films, total = ap.film_list(), 0
    for cut in CUTS:
        who = np.setdiff1d(ids(cut), gone)
        gone = np.union1d(gone, who)
        total += len(who)
        F = ap.films_at(cut, films, lambda *_: None)
        people = hr.people_at(cut, who, F, ratings)
        candidates = np.flatnonzero(F["cand"])
        (OUT / f"new-{cut}.json").write_text(json.dumps(dict(
            cut=cut, genres=ap.GENRES, out=[f["i"] for f in F["films"] if not f["teach"] and not F["cand"][f["i"]]],
            fame={int(i): round(float(F["fame"][i]), 4) for i in candidates}, people=people)), encoding="utf-8")
        print(f"new-{cut}: {len(people):,} people, {len(candidates):,} films open at the date.")
    print(f"{total:,} new people in all.")


if __name__ == "__main__":
    main()
