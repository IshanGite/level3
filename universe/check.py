"""Does closeness on the UNIVERSE map mean anything? Tested only on what happened afterwards.

For each quarter's map: weekly returns over the 26 weeks after the day it became public, with the average move of all companies taken out.
Then the average correlation of a company with (a) the six whose owners are most like its own, (b) the six nearest it in the 3D picture,
(c) six at random from its own sector, (d) those of (a) that are in another sector, (e) six at random. Only companies with a price nearly
every week can be counted. Needs numpy as well as polars:   python universe/check.py
"""
import json
import pathlib
import re

import numpy as np
import polars as pl

ROOT = pathlib.Path(__file__).resolve().parents[1]
FOLD = [tuple(map(int, m)) for m in re.findall(r"\((\d+), (\d+)\)", re.search(r"FOLD = (\[[\s\S]*?\)\])", (ROOT / "pipeline/risk_inputs.py").read_text())[1])]
WEEKS, OTHER = 26, 14


def sector(sic: int | None) -> int:
    return next((s for a, s in reversed(FOLD) if a <= (sic or 0)), OTHER)


def main() -> None:
    star = pl.read_parquet(ROOT / "data/public/listed/star.parquet")
    sic = {str(r[0]): r[3] for r in json.loads((ROOT / "data/public/listed/companies.json").read_text())["rows"]}
    px = (pl.read_parquet(ROOT / "data/interim/listed/prices.parquet", columns=["cik", "day", "price", "cusip"]).with_columns(pl.col("cik").cast(pl.String))
          .filter(pl.col("cik").is_in(list(sic))).sort("cusip").unique(["cik", "day"], keep="first"))
    days, firms, rng, rows = px["day"].unique().sort(), px["cik"].unique().sort().to_list(), np.random.default_rng(1), []
    # Every price once, days down and companies across; a gap of up to a week keeps the last one.
    grid = np.full((len(days), len(firms)), np.nan)
    grid[days.search_sorted(px["day"]).to_numpy(), px["cik"].replace_strict({c: i for i, c in enumerate(firms)}).to_numpy()] = px["price"].to_numpy()
    for (quarter,), g in star.group_by(["as_of"], maintain_order=True):
        start = days.search_sorted(g["known_since"][0], side="right")
        x = grid[start:start + WEEKS * 5 + 1].copy()
        if len(x) < 60:
            continue
        for back in range(1, 6):
            old = grid[start:start + len(x) - back]
            x[back:] = np.where(np.isnan(x[back:]), old, x[back:])
        a = np.diff(np.log(x[::5])[1:], axis=0)
        at = {s: i for i, s in enumerate(g["asset"])}
        use = np.array([c in at for c in firms]) & np.isfinite(a).all(0) & (a.std(0) > 1e-4)
        names = [c for c, u in zip(firms, use) if u]
        a = np.clip(a[:, use], -.3, .3)
        a -= a.mean(0)
        m = a.mean(1)
        a -= np.outer(m, m @ a / (m @ m))
        a /= np.sqrt((a * a).sum(0))
        c, n, spot = a.T @ a, len(names), {s: i for i, s in enumerate(names)}
        asset = dict(zip(g["id"], g["asset"]))
        near = [[spot[asset[j]] for j in g["near"][at[s]] if asset[j] in spot] for s in names]
        p = np.stack([g[k].to_numpy()[[at[s] for s in names]] for k in "xyz"], 1).astype(float)
        d = ((p[:, None] - p[None]) ** 2).sum(2)
        np.fill_diagonal(d, np.inf)
        close, sec = np.argpartition(d, 6, axis=1)[:, :6], np.array([sector(sic[s]) for s in names])
        out = [[] for _ in range(5)]
        for i in range(n):
            if sec[i] == OTHER:
                continue
            peers = np.flatnonzero((sec == sec[i]) & (np.arange(n) != i))
            other = [j for j in near[i] if sec[j] != sec[i]]
            some = rng.integers(0, n, 7)
            for k, js in enumerate((near[i], close[i], rng.choice(peers, min(6, len(peers)), replace=False) if len(peers) else [], other, some[some != i][:6])):
                if len(js):
                    out[k].append(c[i, js].mean())
        rows.append((str(quarter), n, *(float(np.mean(o)) for o in out)))
    t = pl.DataFrame(rows, schema=["quarter", "companies", "near", "picture", "sector", "near_other_sector", "random"], orient="row")
    print(f"{t.height} maps, {t['companies'].min()} to {t['companies'].max()} companies; most alike beat same sector in {(t['near'] > t['sector']).sum()}, in another sector too in {(t['near_other_sector'] > t['sector']).sum()}")
    print({k: round(t[k].mean(), 3) for k in t.columns[2:]})


if __name__ == "__main__":
    main()
