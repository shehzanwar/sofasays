"""How much of "quality mixed with Wikipedia views" should be quality? Chosen fairly this time.

    python pipeline/experiments/mix_share.py

wikipedia_popularity.py chose the share at 2019, when film-tone's quality already knew the future. Here it is chosen
on half the people at January 2022, on measured films, and checked on the other half there and at January 2023.
Uses liked_together.py's cached settings. The first run for a date takes a few seconds more.
"""
import pathlib, pickle, sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import liked_together as lt  # before numpy: it limits the maths threads
import numpy as np
import wikipedia_popularity as wp

CHOOSE, CHECK, CELL = "2022-01-01", ("2022-01-01", "2023-01-01"), (1, "total")
OUT = lt.ROOT / "docs" / "research" / "mix-share-results.txt"


def look(cut, half, measured_only):
    D, blocks = lt.data_for(cut, half)
    f = wp.films(cut, D["items"])
    quality, measured = wp.tone_for(f)
    if measured_only:
        blocks = wp.restrict(blocks, measured & np.isfinite(quality))
        quality = np.where(measured, quality, np.nan)
    return D, blocks, f, quality


def main():
    lines = []

    def say(text=""):
        print(text, flush=True)
        lines.append(text)

    with open(lt.CACHE / "settings.pkl", "rb") as file:
        mix_cfg = pickle.load(file)["mix"]
    for cut in CHECK:
        wp.build(cut)
    D, blocks, f, quality = look(CHOOSE, 0, True)
    who = np.concatenate([b["rows"] for b in blocks])
    on_tune = {a: lt.person_mean(lt.hits(blocks, wp.mixed_picks(blocks, f, CELL, quality, D["items"], a)).any(1), who, len(D["people"]))
               for a in wp.MIXES}
    best = max(on_tune, key=on_tune.get)
    say(f"Tuning half at {CHOOSE}, measured films only. hit@3 by share of quality:")
    say("  " + ", ".join(f"{a}: {lt.pc(v).strip()}" for a, v in on_tune.items()))
    say(f"  Chosen: {best}")
    for cut in CHECK:
        for only in (True, False):
            D, blocks, f, quality = look(cut, 1, only)
            say(f"\n{cut}, other half, " + ("measured films only" if only else
                "all films. NOT QUITE FAIR: estimates were made from today's Wikipedia text"))
            mix = {f"mix, {a} quality": wp.mixed_picks(blocks, f, CELL, quality, D["items"], a) for a in (best, 0.4)}
            wp.compare(say, D, blocks, {
                **mix, "quality": wp.listed(blocks, wp.quality_value(quality, np.ones(D["N"], bool), D["items"])),
                **wp.movielens_lists(D, blocks, mix_cfg)}, f"mix, {best} quality")
    OUT.write_text("\n".join(lines) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
