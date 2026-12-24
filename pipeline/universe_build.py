"""Draws the UNIVERSE map: runs the C++ layout over every quarter's holdings, oldest first, and writes data/public/listed/star.parquet.

A row is one asset in one quarter: where it sits (x, y, z), what the reporting holders had in it, how many they were, and the six assets
whose holders are most like its own. known_since is the day the last filing used was due, so the terminal shows a map only from then on.
"""
import datetime as dt
import json
import math
import pathlib
import struct
import subprocess
import sys

import polars as pl

from fetch_listed import ROOT
from universe_rows import LAG, OUT

DRAW = ROOT / "universe/build/draw"
TO = ROOT / "data/public/listed/star.parquet"
NAMES = ROOT / "data/public/listed/star-names.json"
SHOWN = 6


def pack(d: pl.DataFrame, number: pl.DataFrame, path: pathlib.Path) -> pl.DataFrame:
    """Writes one quarter for the engine and returns its assets in the order they were written."""
    size = d.group_by("holder").agg(pl.col("value").sum().alias("size"))
    who = d.select("holder").unique().sort("holder").with_row_index("h")
    # Managers report the whole market; the funds are inside some of their books, and are here for the private shares.
    a = (d.group_by("asset").agg(pl.col("value").sum().alias("all"),
                                 pl.col("value").filter(pl.col("holder").str.starts_with("m") | pl.col("asset").str.contains(":")).sum().alias("value"),
                                 pl.col("holder").filter(pl.col("holder").str.starts_with("m") | pl.col("asset").str.contains(":")).len().alias("holders"))
         .join(number, on="asset").sort("id").with_row_index("i"))
    r = d.join(who, on="holder").join(a.select("asset", "i"), on="asset").sort("i", "h")
    start = [0, *r.group_by("i", maintain_order=True).len()["len"].cum_sum().to_list()]
    with path.open("wb") as f:
        f.write(struct.pack("<3I", a.height, who.height, r.height))
        f.write(struct.pack(f"<{a.height}I", *a["id"].to_list()))
        f.write(struct.pack(f"<{a.height}f", *(a["all"] / size["size"].sum()).to_list()))
        f.write(struct.pack(f"<{len(start)}I", *start))
        f.write(struct.pack(f"<{r.height}I", *r["h"].to_list()))
        f.write(struct.pack(f"<{r.height}f", *r["weight"].to_list()))
    return a


def names(d: pl.DataFrame) -> int:
    """What the filings call the companies the terminal has no name for: ones that stopped filing accounts, and closed funds."""
    known = {str(r[0]) for f in ("companies", "others") for r in json.loads((ROOT / f"data/public/listed/{f}.json").read_text())["rows"]}
    said = dict(pl.read_parquet(OUT / "names.parquet").select("asset", "name").drop_nulls().iter_rows())
    rows = [[int(a), " ".join(said[a].split())] for a in d["asset"].unique().sort() if a.isdigit() and a not in known and a in said]
    NAMES.write_text(json.dumps({"columns": ["cik", "name"], "rows": rows}, separators=(",", ":")))
    return len(rows)


def turn(d: pl.DataFrame) -> pl.DataFrame:
    """The layout's own directions mean nothing, so face the listed companies' widest side, centred. One turn for all quarters: distances keep."""
    m = d.filter(~pl.col("asset").str.contains(":"))
    mid = [m[c].median() for c in "xyz"]
    cov = [[((m[a] - mid[i]) * (m[b] - mid[j])).mean() for j, b in enumerate("xyz")] for i, a in enumerate("xyz")]
    axes = []
    for _ in range(2):                                      # widest direction, then the widest at right angles to it, by repeated multiplication
        v = [1.0, 0.7, 0.4]
        for _ in range(500):
            v = [sum(cov[i][j] * v[j] for j in range(3)) for i in range(3)]
            for a in axes:
                dot = sum(p * q for p, q in zip(a, v))
                v = [p - dot * q for p, q in zip(v, a)]
            size = math.sqrt(sum(p * p for p in v))
            v = [p / size for p in v]
        axes.append(v)
    (a, b, c), (e, f, g) = axes
    axes.append([b * g - c * f, c * e - a * g, a * f - b * e])
    return d.with_columns(sum((pl.col(c) - mid[j]) * w[j] for j, c in enumerate("xyz")).cast(pl.Float32).alias(k) for k, w in zip("xyz", axes))


def main() -> None:
    quarters = sorted(p for p in OUT.glob("20*.parquet"))
    number = pl.concat([pl.read_parquet(p, columns=["asset"]).unique() for p in quarters]).unique().sort("asset").with_row_index("id")
    rows = [pack(pl.read_parquet(p), number, p.with_suffix(".bin")) for p in quarters]
    subprocess.run([DRAW, *(p.with_suffix(".bin") for p in quarters)], check=True)
    out = []
    for p, a in zip(quarters, rows):
        raw, n, day = p.with_suffix(".bin.out").read_bytes(), a.height, dt.date.fromisoformat(p.stem)
        at = struct.unpack(f"<{3 * n}f", raw[:12 * n])
        near = struct.unpack(f"<{SHOWN * n}I", raw[12 * n:])
        out.append(a.select("id", "asset", "value", "holders").with_columns(
            pl.lit(day).alias("as_of"), pl.lit(day + LAG).alias("known_since"),
            *(pl.Series(c, at[k::3], dtype=pl.Float32) for k, c in enumerate("xyz")),
            pl.Series("near", [near[i * SHOWN:(i + 1) * SHOWN] for i in range(n)], dtype=pl.List(pl.UInt32))))
        p.with_suffix(".bin").unlink(), p.with_suffix(".bin.out").unlink()
    d = turn(pl.concat(out))
    wide = max(d[c].abs().max() for c in "xyz")
    (d.with_columns((pl.col(c) / wide * 32000).round().cast(pl.Int16) for c in "xyz")
     .with_columns(pl.col("value").cast(pl.Float32), pl.col("holders").cast(pl.UInt16)).sort("as_of", "id")
     .select("id", "asset", "as_of", "known_since", "x", "y", "z", "value", "holders", "near")
     .write_parquet(TO, compression="zstd", compression_level=19, row_group_size=20000))
    print(f"{names(d)} names taken from filings")
    print(f"{d.height:,} rows, {number.height:,} assets, {TO.stat().st_size / 1e6:.1f} MB")


if __name__ == "__main__":
    sys.exit(main())
