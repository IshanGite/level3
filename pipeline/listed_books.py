"""Whole fund books, and how much of each stock changes hands.

  book-NN       every share position of every manager with $250m or more in listed companies (form 13F), at most the 500 largest
                each quarter; one file per 64th of the managers
  quarter       each company's price at a quarter's end, the middle of what the managers' own filings imply; shares times this is the value
  volume        shares of each company traded on exchanges in a typical day of each quarter

A manager's options, bonds, shorts and foreign shares are not here: the form does not ask for shorts, and options are left out
because it gives the shares under them, not what they are worth. Late lists of single holdings kept secret at first are not here either.
"""
import datetime as dt
import re
import zipfile

import polars as pl

from fetch_listed import RAW, ROOT
from listed_owners import books
from listed_prices import tsv

IN, OUT = ROOT / "data/interim/listed", ROOT / "data/public/listed"
SMALLEST, MOST = 2.5e8, 500


def totals() -> pl.DataFrame:
    """What each filing says it adds up to, so a screen can say how much of it is missing here."""
    parts = []
    for f in sorted((RAW / "form13f").glob("*.zip")):
        z = zipfile.ZipFile(f)
        name = next(n for n in z.namelist() if n.endswith("SUMMARYPAGE.tsv"))
        parts.append(tsv(z, name, ["ACCESSION_NUMBER", "TABLEVALUETOTAL"]).with_columns(pl.col("TABLEVALUETOTAL").cast(pl.Float64, strict=False)))
    return pl.concat(parts).unique("ACCESSION_NUMBER")


def positions() -> tuple[pl.DataFrame, pl.DataFrame]:
    d = books().group_by("ACCESSION_NUMBER", "manager", "as_of", "known_since", "cik").agg(pl.col("holder").first().str.strip_chars(), pl.col("shares").sum(), pl.col("value").sum(), pl.col("scale").first())
    by = d.group_by("ACCESSION_NUMBER", "manager", "as_of", "known_since").agg(pl.col("holder").first(), pl.col("value").sum(), pl.len().alias("names"), pl.col("scale").first())
    # Of two full lists filed on one day, the later one.
    by = by.sort("ACCESSION_NUMBER").unique(["manager", "as_of", "known_since"], keep="last", maintain_order=True)
    by = by.filter(pl.col("value") >= SMALLEST).join(totals(), on="ACCESSION_NUMBER", how="left")
    by = by.filter(pl.len().over("as_of") > 1000)                    # a few managers file lists for quarters years back
    by = by.with_columns((pl.col("TABLEVALUETOTAL") * pl.when(pl.col("scale").is_between(0.0008, 0.0012)).then(1000).otherwise(1)).alias("stated"))
    d = d.join(by.select("ACCESSION_NUMBER"), on="ACCESSION_NUMBER").filter(pl.col("value").rank("ordinal", descending=True).over("ACCESSION_NUMBER") <= MOST)
    return d.select("ACCESSION_NUMBER", "manager", "as_of", "known_since", "cik", "shares", "value"), by.select("manager", "holder", "as_of", "known_since", "value", "stated", "names", pl.col("ACCESSION_NUMBER").alias("accession"))


def volume() -> pl.DataFrame:
    """The SEC counts trades on each exchange. Trades matched elsewhere, a large part of the total, are not in its files."""
    px = pl.read_parquet(IN / "closes.parquet").select("cik", "day", "symbol", pl.col("factor").cast(pl.Float64))
    parts = []
    for f in sorted((RAW / "volume").glob("*.zip")):
        year, q = map(int, re.match(r"(\d+)_q(\d)", f.name).groups())
        z = zipfile.ZipFile(f)
        m = next(i for i in z.infolist() if i.filename.endswith(".csv"))
        v = pl.read_csv(z.read(m), columns=["Date", "Security", "Ticker", "LitVol('000)", "HiddenVol('000)"], schema_overrides={"Date": pl.String, "LitVol('000)": pl.Float64, "HiddenVol('000)": pl.Float64})
        v = v.filter(pl.col("Security") == "Stock").select(pl.col("Date").str.to_date("%Y%m%d").alias("day"), pl.col("Ticker").str.replace_all(r"[^A-Z0-9]", "").alias("symbol"),
                                                           (1000 * (pl.col("LitVol('000)").fill_null(0) + pl.col("HiddenVol('000)").fill_null(0))).alias("n"))
        end = dt.date(year + q // 4, q % 4 * 3 + 1, 1) - dt.timedelta(days=1)
        whose = px.filter((pl.col("day") > end - dt.timedelta(days=95)) & (pl.col("day") <= end))
        last = whose.sort("day").group_by("cik", maintain_order=True).agg(pl.col("factor").last().alias("now"))
        who = whose.sort("day").unique("symbol", keep="last").select("symbol", "cik")
        v = v.join(who, on="symbol").sort("day").join_asof(whose.sort("day").select("cik", "day", "factor"), on="day", by="cik", strategy="nearest", check_sortedness=False).join(last, on="cik")
        parts.append(v.with_columns((pl.col("n") * pl.col("now") / pl.col("factor")).alias("n")).group_by("cik", "day").agg(pl.col("n").sum(), pl.col("now").first()).group_by("cik").agg(pl.col("n").median().alias("shares"), pl.col("now").first().alias("factor"), pl.len().alias("days"))
                     .filter(pl.col("days") >= 20).with_columns(pl.lit(end).alias("as_of"), pl.lit(dt.date(*m.date_time[:3])).alias("known_since")))
    return pl.concat(parts).select("cik", "as_of", "known_since", pl.col("shares").cast(pl.Float32), pl.col("factor").cast(pl.Float32)).sort("cik", "as_of")


def main() -> None:
    v = volume()
    v.write_parquet(OUT / "volume.parquet", compression="zstd", compression_level=19)
    d, by = positions()
    by.write_parquet(IN / "filings13f.parquet")
    px = d.group_by("cik", pl.col("as_of").alias("known_since")).agg((pl.col("value") / pl.col("shares")).median().cast(pl.Float32).alias("px")).sort("cik", "known_since")
    off = d.join(px, left_on=["cik", "as_of"], right_on=["cik", "known_since"]).group_by("ACCESSION_NUMBER").agg(((pl.col("shares") * pl.col("px")).sum() / pl.col("value").sum() - 1).abs().alias("off"))["off"]
    print("whole books off by more than 1% when rebuilt from shares and one price:", round((off > 0.01).mean(), 4))
    px.with_columns(pl.col("cik").cast(pl.Int32)).write_parquet(OUT / "quarter.parquet", compression="zstd", compression_level=19)
    d = d.select(pl.col("manager").cast(pl.Int32), "as_of", "known_since", pl.col("cik").cast(pl.Int32), pl.col("shares").round(0).cast(pl.Int64))
    for old in OUT.glob("book-*.parquet"):
        old.unlink()
    size = 0
    for (n,), g in d.with_columns((pl.col("manager") % 64).alias("n")).partition_by("n", as_dict=True).items():
        p = OUT / f"book-{n:02d}.parquet"
        g.drop("n").sort("manager", "as_of", "known_since", "cik").write_parquet(p, compression="zstd", compression_level=19)
        size += p.stat().st_size
    print("volume", v.height, "filings", by.height, "positions", d.height, f"{size / 1e6:.1f} MB")


if __name__ == "__main__":
    main()
