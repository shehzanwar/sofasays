"""Does it know your taste? Hide your newest IMDb ratings, then see how high the ones you loved rank.

    python pipeline/backtest.py ratings.csv

Compares three rankings of every film you had not rated yet: most popular, best rated, and your taste.
0% means the hidden film was ranked first. 50% is what random guessing gives.
Two limits: today's vote counts already include what happened after you watched, which flatters the
popularity ranking, and you chose what to watch, so this measures "would have found it", not "would have liked it".
"""
import argparse, json, pathlib
import numpy as np, pandas as pd


def load(data):
    meta = json.loads((data / "catalog.json").read_text(encoding="utf-8"))
    v = np.frombuffer((data / "vectors.bin").read_bytes(), np.int8).reshape(len(meta["films"]), meta["dims"]).astype(np.float32)
    v /= np.maximum(np.linalg.norm(v, axis=1, keepdims=True), 1e-9)
    return pd.DataFrame(meta["films"], columns=["id", "title", "year", "genres", "known", "quality"]), v


def run(ratings_csv, data, holdout=0.2, seed=0):
    films, v = load(data)
    at = {t: i for i, t in enumerate(films.id)}
    mine = pd.read_csv(ratings_csv)
    mine["when"] = pd.to_datetime(mine["Date Rated"], errors="coerce")
    mine["i"] = mine["Const"].map(at)
    mine = mine.dropna(subset=["i", "when", "Your Rating"]).astype({"i": int}).sort_values("when", kind="stable")
    cut = int(len(mine) * (1 - holdout))
    past, future = mine.iloc[:cut], mine.iloc[cut:]
    loved = future[future["Your Rating"] >= 8]
    if len(past) < 20 or len(loved) < 5:
        raise SystemExit(f"Not enough to judge: {len(past)} older ratings and {len(loved)} newer loved films matched. Needs 20 and 5.")

    pull = past["Your Rating"].to_numpy(float); pull -= pull.mean()
    taste = pull @ v[past.i]; taste /= max(np.linalg.norm(taste), 1e-9)
    open_ = np.ones(len(films), bool); open_[past.i] = False
    scores = {"most popular": films.known.to_numpy(), "best rated": films.quality.to_numpy(),
              "your taste": v @ taste + 0.35 * films.quality.to_numpy()}
    rank = {n: np.array([(s[open_] > s[i]).mean() for i in loved.i]) for n, s in scores.items()}

    print(f"{len(past)} older ratings to learn from, {len(loved)} newer films you loved to find, {open_.sum():,} candidates\n")
    print(f"{'ranking':<14}{'typical position':>18}{'in top 100':>12}")
    for n, r in rank.items():
        print(f"{n:<14}{np.median(r):>17.1%}{(r * open_.sum() < 100).mean():>12.0%}")
    rng, d = np.random.default_rng(seed), rank["most popular"] - rank["your taste"]
    boot = np.median(d[rng.integers(0, len(d), (4000, len(d)))], axis=1)
    lo, hi = np.percentile(boot, [2.5, 97.5])
    verdict = "Taste beats popularity." if lo > 0 else "Popularity beats taste." if hi < 0 else "Too close to call."
    print(f"\nTypical gain over popularity: {np.median(d):+.1%} (95% range {lo:+.1%} to {hi:+.1%}). {verdict}")
    return rank


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("ratings", type=pathlib.Path)
    p.add_argument("--data", type=pathlib.Path, default=pathlib.Path("web/data"))
    a = p.parse_args()
    run(a.ratings, a.data)
