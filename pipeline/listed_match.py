"""Private companies that later listed: joins the funds' private marks to the public price.

A match needs the same name on both sides, a first closing price after the first private mark, and a mark
within 200 days before that price. Writes data/interim/listed/matches.parquet; every row is printed for reading.
"""
import json
import pathlib
import re

import duckdb
import polars as pl

ROOT = pathlib.Path(__file__).resolve().parents[1]
IN = ROOT / "data/interim/listed"
STOP = set("inc corp corporation co company ltd limited plc holdings holding group the technologies technology llc sa nv class lp".split())
# Same company, different names on the two sides. Checked by hand.
ALIAS = {"share:circle internet financial": "circle internet", "share:voyager space": "voyager"}
# Same name, different company or a listing that was not a first listing.
NOT = {f"share:{x}" for x in ("maxeon solar technologies", "nebius n v", "millrose properties", "qwest", "boxabl", "teamshares", "silverbox iv", "impact biomedical", "andretti acquisition ii", "wen acquisition")}


def key(s: str) -> str:
    return " ".join(w for w in re.sub(r"[^a-z0-9 ]+", " ", s.lower().replace("&", " and ")).split() if w not in STOP)


def main() -> None:
    db = duckdb.connect()
    first = db.execute(f"SELECT cik, min(day), arg_min(symbol, day) FROM '{IN}/closes.parquet' GROUP BY cik").fetchall()
    names = dict(pl.read_parquet(IN / "names.parquet").select("cik", "name").iter_rows())
    listed = {}
    for cik, day, sym in first:
        listed.setdefault(key(names.get(cik) or ""), []).append((cik, day, sym))
    marks = db.execute(f"""SELECT asset, min(asset_name), min(as_of), count(*) FROM '{ROOT}/data/public/claims.parquet'
                           WHERE kind = 'share' GROUP BY asset""").fetchall()
    rows = []
    for asset, name, start, n in marks:
        for k in {key(name), key(asset.split(":")[1]), ALIAS.get(asset, "")} - {""}:
            for cik, day, sym in listed.get(k, []):
                last = db.execute(f"SELECT max(as_of) FROM '{ROOT}/data/public/claims.parquet' WHERE asset = ? AND as_of < ?", [asset, day]).fetchone()[0]
                if day.year >= 2024 and last and (day - last).days <= 200 and asset not in NOT:
                    rows.append((asset, cik, day, sym, name, n))
    rows = sorted(set(rows), key=lambda r: r[2])
    for r in rows:
        print(*r, sep=" | ")
    pl.DataFrame([r[:3] for r in rows], schema=["asset", "cik", "listed"], orient="row").write_parquet(IN / "matches.parquet")


if __name__ == "__main__":
    main()
