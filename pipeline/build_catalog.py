"""Turn the Hugging Face plot embeddings plus IMDb's free files into a catalog small enough for a browser.

    pip install -r pipeline/requirements.txt
    python pipeline/build_catalog.py --download      # first time, roughly 600 MB
    python pipeline/build_catalog.py                 # rebuild from the files already in raw/

Writes web/data/catalog.json and web/data/vectors.bin. Then set CATALOG_URL = 'data' in web/load-catalog.js.
Genres, ratings and vote counts come from IMDb. The TMDB columns in the dataset are never read.
"""
import argparse, json, pathlib, urllib.request
import numpy as np, pandas as pd

HF = "https://huggingface.co/datasets/NiklasAbraham/MoviePlotEmbeddingsDataset/resolve/main/"
IMDB = "https://datasets.imdbws.com/"
FILES = {n: HF + n for n in ("final_dataset.csv", "final_dense_embeddings.npy", "final_dense_movie_ids.npy")}
FILES |= {n: IMDB + n for n in ("title.basics.tsv.gz", "title.ratings.tsv.gz")}


def download(raw):
    raw.mkdir(parents=True, exist_ok=True)
    for name, url in FILES.items():
        if (raw / name).exists():
            print("have", name); continue
        print("getting", name)
        part = raw / (name + ".part")
        urllib.request.urlretrieve(url, part)
        part.rename(raw / name)


def build(raw, out, size):
    films = pd.read_csv(raw / "final_dataset.csv", usecols=["movie_id", "imdb_id", "title", "year"], dtype=str)
    ids = np.load(raw / "final_dense_movie_ids.npy", allow_pickle=False).astype(str)
    vecs = np.load(raw / "final_dense_embeddings.npy", mmap_mode="r")
    if len(ids) != len(vecs):
        raise SystemExit(f"{len(ids)} ids but {len(vecs)} vectors: download the files again.")
    films = films.merge(pd.DataFrame({"movie_id": ids, "row": np.arange(len(ids))}), on="movie_id")
    films = films.dropna(subset=["imdb_id", "title", "year"]).drop_duplicates("imdb_id")

    ratings = pd.read_csv(raw / "title.ratings.tsv.gz", sep="\t")
    basics = pd.read_csv(raw / "title.basics.tsv.gz", sep="\t", usecols=["tconst", "titleType", "isAdult", "genres"],
                         dtype=str, na_values="\\N", quoting=3)
    basics = basics[(basics.titleType == "movie") & (basics.isAdult == "0") & basics.genres.notna()]
    films = films.merge(ratings, left_on="imdb_id", right_on="tconst").merge(basics, on="tconst")
    films = films.sort_values("numVotes", ascending=False).head(size).reset_index(drop=True)
    if films.empty:
        raise SystemExit("No films matched between the dataset and IMDb.")

    # Quality: IMDb's rating pulled toward the average when votes are few. 4.5 -> 0, 8.5 -> 1.
    prior, m = films.averageRating.mean(), 5000
    weighted = (films.averageRating * films.numVotes + prior * m) / (films.numVotes + m)
    quality = ((weighted - 4.5) / 4).clip(0, 1)
    known = np.log10(films.numVotes).rank(pct=True)

    # Subtract the average vector so films spread out, then store each number in one byte.
    v = np.asarray(vecs[np.sort(films.row.values)], dtype=np.float32)[np.argsort(np.argsort(films.row.values))]
    v -= v.mean(axis=0)
    v /= np.maximum(np.linalg.norm(v, axis=1, keepdims=True), 1e-9)
    packed = np.round(v / np.maximum(np.abs(v).max(axis=1, keepdims=True), 1e-9) * 127).astype(np.int8)

    rows = [[f.imdb_id, f.title, int(float(f.year)), f.genres.split(","), round(float(k), 3), round(float(q), 3)]
            for f, k, q in zip(films.itertuples(), known, quality)]
    out.mkdir(parents=True, exist_ok=True)
    (out / "catalog.json").write_text(json.dumps({"dims": int(v.shape[1]), "films": rows}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    (out / "vectors.bin").write_bytes(packed.tobytes())
    print(f"{len(rows):,} films, {packed.nbytes / 1e6:.1f} MB of vectors, years {min(r[2] for r in rows)} to {max(r[2] for r in rows)}")


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--raw", type=pathlib.Path, default=pathlib.Path("raw"))
    p.add_argument("--out", type=pathlib.Path, default=pathlib.Path("web/data"))
    p.add_argument("--size", type=int, default=10_000)
    p.add_argument("--download", action="store_true")
    a = p.parse_args()
    if a.download:
        download(a.raw)
    build(a.raw, a.out, a.size)
