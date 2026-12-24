"""Daily closing prices for listed companies from the SEC's fails-to-deliver files.

Those files list shares that were not delivered on time. Beside each one the SEC prints the stock's closing price
on the previous trading day, so most stocks get a free official price on most days. A day with no fails has no
row, and that gap stays a gap. The first half of a month is published at its end and the second half about two
weeks later, but the closing price itself was public that evening, so known_since is the trading day.

Which company a ticker belonged to comes from insider filings, where each issuer states its own ticker, because
tickers are reused and renamed.
"""
import io
import json
import zipfile

import polars as pl

from fetch_listed import RAW, ROOT

OUT = ROOT / "data/interim/listed"
SPLITS = [1.25, 4 / 3, 1.5, 2, 2.5, 3, 4, 5, 6, 7, 8, 10, 12, 15, 16, 18, 20, 25, 30, 35, 40, 50, 60, 70, 75, 80, 90, 100, 120, 125, 150, 200, 250, 300, 400, 500]


def tsv(z: zipfile.ZipFile, name: str, cols: list[str]) -> pl.DataFrame:
    return pl.read_csv(z.read(name), separator="\t", quote_char=None, infer_schema=False, columns=cols, encoding="utf8-lossy", truncate_ragged_lines=True)


def fails() -> pl.DataFrame:
    parts = []
    for f in sorted((RAW / "ftd").glob("*.zip")):
        z = zipfile.ZipFile(f)
        d = pl.read_csv(io.BytesIO(z.read(z.namelist()[0])), separator="|", quote_char=None, infer_schema=False, encoding="utf8-lossy", truncate_ragged_lines=True)
        d.columns = ["settle", "cusip", "symbol", "qty", "name", "price"][: len(d.columns)]
        parts.append(d.select(pl.col("settle").str.to_date("%Y%m%d", strict=False), "cusip",
                              pl.col("symbol").str.replace_all(r"[^A-Z0-9]", ""), "name", pl.col("price").cast(pl.Float64, strict=False))
                     .drop_nulls(["settle", "symbol", "price"]).filter(pl.col("price") > 0))
    return pl.concat(parts)


def tickers() -> pl.DataFrame:
    """(symbol, quarter) -> company, as the companies themselves stated it."""
    parts = []
    for f in sorted((RAW / "form345").glob("*.zip")):
        s = tsv(zipfile.ZipFile(f), "SUBMISSION.tsv", ["FILING_DATE", "ISSUERCIK", "ISSUERTRADINGSYMBOL"])
        parts.append(s.select(pl.col("FILING_DATE").str.to_date("%d-%b-%Y", strict=False).alias("d"), pl.col("ISSUERCIK").cast(pl.Int64).alias("cik"),
                              pl.col("ISSUERTRADINGSYMBOL").str.to_uppercase().alias("raw")))
    s = pl.concat(parts).drop_nulls()
    # "NYSE: BRK.A, BRK.B" lists several; dots and dashes inside one ticker are not separators.
    s = (s.with_columns(pl.col("raw").str.replace_all(r"NYSE|NASDAQ|AMEX|OTCQB|OTCQX|OTC", " ").str.replace_all(r"[,;:/()\s\"']+", " ").str.split(" "))
         .explode("raw").with_columns(pl.col("raw").str.replace_all(r"[^A-Z0-9]", "").alias("symbol"))
         .filter(pl.col("symbol").str.len_chars().is_between(1, 6) & ~pl.col("symbol").is_in(["NONE", "NA", "N", "NOT", "TBD"])))
    now = json.loads((RAW / "company_tickers.json").read_text()).values()
    cur = pl.DataFrame([{"cik": x["cik_str"], "symbol": x["ticker"].replace("-", ""), "place": i} for i, x in enumerate(now)])
    q = s.with_columns(pl.col("d").dt.truncate("1q").alias("q")).group_by("symbol", "q", "cik").len()
    return q.sort("len", "cik", descending=[True, False]).unique(["symbol", "q"], keep="first", maintain_order=True), cur


def prices() -> pl.DataFrame:
    f = fails()
    days = f.select("settle").unique().sort("settle").with_columns(pl.col("settle").shift(1).alias("day"))
    f = f.join(days, on="settle").drop_nulls("day")
    said, cur = tickers()
    # A ticker's owner on a day: what was said in the nearest quarter within a year, else today's list for recent days.
    f = f.with_columns(pl.col("day").dt.truncate("1q").alias("q"))
    keys = f.select("symbol", "q").unique().sort("q")
    near = keys.join_asof(said.select("symbol", "q", "cik").sort("q"), on="q", by="symbol", strategy="nearest", tolerance="370d", check_sortedness=False)
    f = f.join(near.select("symbol", "q", "cik"), on=["symbol", "q"], how="left")
    # Some classes are never named in insider filings (Berkshire's B shares). Today's list gives their owner now,
    # and the security's own number (CUSIP) carries that back in time, which a reused ticker could not.
    now = f.filter(pl.col("day") >= pl.date(2026, 6, 1)).join(cur.select("symbol", pl.col("cik").alias("cur")).unique("symbol"), on="symbol")
    now = now.sort("day").unique(["symbol", "cusip"], keep="last").select("symbol", "cusip", "cur")
    f = f.join(now, on=["symbol", "cusip"], how="left").with_columns(pl.coalesce("cur", "cik").alias("cik")).drop_nulls("cik")
    # One line per company: today's first-listed ticker if it has one, else the ticker it stated most often.
    votes = said.group_by("cik", "symbol").agg(pl.col("len").sum())
    main = cur.sort("place").unique("cik", keep="first").select("cik", "symbol", pl.lit(10**9).alias("len"))
    votes = pl.concat([votes.select("cik", "symbol", pl.col("len").cast(pl.Int64)), main.select("cik", "symbol", pl.col("len").cast(pl.Int64))]).group_by("cik", "symbol").agg(pl.col("len").sum())
    f = f.join(votes, on=["cik", "symbol"], how="left").with_columns(pl.col("len").fill_null(0).alias("vote"))
    # The class is settled quarter by quarter, so a renamed ticker carries on under the same company.
    pick = f.group_by("cik", "q", "symbol").agg(pl.col("vote").max(), pl.len().alias("n")).sort("vote", "n", "symbol", descending=[True, True, False]).unique(["cik", "q"], keep="first")
    f = f.join(pick.select("cik", "q", "symbol"), on=["cik", "q", "symbol"])
    return no_placeholders(f.sort("cik", "day", "settle").group_by("cik", "day", maintain_order=True).agg(pl.col("price").last(), pl.col("symbol").last(), pl.col("cusip").last(), pl.col("name").last()))


def no_placeholders(p: pl.DataFrame) -> pl.DataFrame:
    """Drop the penny the files print in place of a price nobody had yet, mostly on a new share line's first day.

    A real one-cent stock has neighbours of a few cents. These sit beside prices of dollars: Organon "closed" at $0.01 on 2021-06-02
    and at $37.00 a day later.
    """
    real = pl.when(pl.col("price") > 0.01).then(pl.col("price"))
    beside = pl.min_horizontal(real.forward_fill().over("cik"), real.backward_fill().over("cik"))
    return p.sort("cik", "day").filter(~((pl.col("price") <= 0.01) & (beside > 0.08)))


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    p = prices()
    p.write_parquet(OUT / "prices.parquet")
    print(p.shape, p["cik"].n_unique(), p["day"].min(), p["day"].max())
    fails().select("cusip", "symbol").unique().write_parquet(OUT / "cusips.parquet")
    for c, s in [(320193, "AAPL"), (719739, "SIVB"), (1045810, "NVDA"), (1067983, "BRK"), (1326801, "META"), (1652044, "GOOG")]:
        x = p.filter(pl.col("cik") == c)
        print(s, x.height, x.group_by("symbol").len().rows())
