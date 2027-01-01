"""python tests/test_pipeline.py   Runs the pipeline on a tiny made-up dataset with the real files' layout."""
import gzip, json, pathlib, subprocess, sys, tempfile
import numpy as np, pandas as pd
ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "pipeline"))
import backtest, build_catalog

rng = np.random.default_rng(1)
n, dims = 1500, 64
tmp = pathlib.Path(tempfile.mkdtemp()); raw = tmp / "raw"; raw.mkdir(); out = tmp / "data"
kind = rng.integers(0, 6, n); centers = rng.normal(size=(6, dims))
vec = centers[kind] + rng.normal(size=(n, dims)) * 0.6 + 2; vec /= np.linalg.norm(vec, axis=1, keepdims=True)
qid = np.array([f"Q{i}" for i in range(n)]); tt = [f"tt{i:07d}" for i in range(n)]
order = rng.permutation(n)  # vectors are stored in a different order from the csv
np.save(raw / "final_dense_embeddings.npy", vec[order].astype(np.float16)); np.save(raw / "final_dense_movie_ids.npy", qid[order])
pd.DataFrame({"movie_id": qid, "imdb_id": tt, "title": [f'Film "{i}", part' for i in range(n)], "year": rng.integers(1930, 2025, n), "vote_count": 1}).to_csv(raw / "final_dataset.csv", index=False)
votes = (10 ** rng.uniform(2, 6, n)).astype(int)
g = ["Horror", "Comedy", "Drama", "Crime", "Sci-Fi", "Romance"]
with gzip.open(raw / "title.basics.tsv.gz", "wt") as f:
    f.write("tconst\ttitleType\tprimaryTitle\toriginalTitle\tisAdult\tstartYear\tendYear\truntimeMinutes\tgenres\n")
    for i in range(n): f.write(f'{tt[i]}\t{"tvMovie" if i < 10 else "movie"}\t"x\tx\t0\t2000\t\\N\t90\t{g[kind[i]] if i != 10 else chr(92) + "N"}\n')
with gzip.open(raw / "title.ratings.tsv.gz", "wt") as f:
    f.write("tconst\taverageRating\tnumVotes\n"); [f.write(f"{tt[i]}\t{rng.uniform(4, 9):.1f}\t{votes[i]}\n") for i in range(n)]

build_catalog.build(raw, out, 1000)
meta = json.loads((out / "catalog.json").read_text())
assert len(meta["films"]) == 1000 and (out / "vectors.bin").stat().st_size == 1000 * dims
assert not {r[0] for r in meta["films"]} & set(tt[:11]), "TV films and films with no genre must be left out"
films, v = backtest.load(out)
want = vec.astype(np.float16).astype(np.float32)[[int(x[2:]) for x in films.id]]; want -= want.mean(0); want /= np.linalg.norm(want, axis=1, keepdims=True)
assert (want * v).sum(1).min() > 0.999, "each film must keep its own vector"

def ratings(likes):
    take = films.sample(300, random_state=2); k = kind[[int(x[2:]) for x in take.id]]
    r = np.where(likes(k), 9, 4); p = tmp / "r.csv"
    pd.DataFrame({"Const": take.id, "Your Rating": r, "Date Rated": pd.date_range("2020-01-01", periods=300)}).to_csv(p, index=False); return p
real = backtest.run(ratings(lambda k: k == 1), out)
assert np.median(real["your taste"]) < 0.15 < np.median(real["most popular"]), "a clear taste should be found"
none = backtest.run(ratings(lambda k: rng.random(len(k)) < 0.3), out)
assert np.median(none["your taste"]) > 0.3, "random ratings must not look like a taste"

js = """const E=require('./web/engine.js'),C=require('./web/load-catalog.js'),fs=require('fs'),d=process.argv[1];
const F=E.prepare(C.unpack(JSON.parse(fs.readFileSync(d+'/catalog.json')),new Int8Array(fs.readFileSync(d+'/vectors.bin'))),false);
const g=E.groups(F,'Comedy');const p=E.picks(F,{genre:'Comedy',people:[{group:g[0].center}],anchors:g[0].films});if(g.length!==3||p.length!==3)process.exit(1);console.log(p.map(x=>x.role+': '+x.film.t+' - '+x.why).join('\\n'))"""
print(subprocess.run(["node", "-e", js, str(out)], cwd=ROOT, check=True, capture_output=True, text=True).stdout)
print("pipeline ok")
