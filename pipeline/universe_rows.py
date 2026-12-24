"""Who held what, each quarter since 2018: the raw material for the UNIVERSE map.

Two kinds of holder can sit in one table, because both list what they own:
  managers   form 13F, every quarter, due 45 days after it ends: listed shares only
  funds      form N-PORT, for every fund that holds a private share: its listed shares and its private ones
Private loans come from the lenders' own schedules (the terminal's claims).

A quarter's table holds only what was public LAG days after the quarter ended, so the map drawn from it can be shown from that day on
without knowing anything it should not. Weights are shares of the holder's own book, so a filing in thousands of dollars changes nothing.

Writes data/interim/universe/<quarter end>.parquet (holder, asset, weight, value) and funds.parquet.
"""
import datetime as dt
import math
import pathlib
import sys
import tempfile
import zipfile
from concurrent.futures import ProcessPoolExecutor

import polars as pl

from fetch_listed import RAW, ROOT
from fetch_nport import QUARTERS, RAW as NPORT, tsv as scan
from listed_owners import DAY, cusips
from listed_prices import tsv

OUT = ROOT / "data/interim/universe"
CLAIMS = ROOT / "data/public/claims.parquet"
LAG = dt.timedelta(days=48)       # 45 days to file, and up to three more when that falls on a weekend and a holiday
DOLLARS = dt.date(2022, 12, 31)    # 13F values are in dollars from this quarter on, and in thousands before
FRESH = dt.timedelta(days=200)      # how old a fund's or lender's last filing may be
FEWEST = 5                          # a holder with fewer positions says nothing about which companies go together


def ends() -> list[dt.date]:
    return [e for y in range(2018, 2027) for e in (dt.date(y, 3, 31), dt.date(y, 6, 30), dt.date(y, 9, 30), dt.date(y, 12, 31)) if dt.date(2018, 9, 30) <= e <= dt.date(2026, 9, 30)]


def filings(path: pathlib.Path) -> pl.DataFrame:
    """One 13F data set: the share positions of every full holdings report in it."""
    z = zipfile.ZipFile(path)
    name = {n.rsplit("/", 1)[-1]: n for n in z.namelist()}
    sub = tsv(z, name["SUBMISSION.tsv"], ["ACCESSION_NUMBER", "FILING_DATE", "SUBMISSIONTYPE", "CIK", "PERIODOFREPORT"])
    cov = tsv(z, name["COVERPAGE.tsv"], ["ACCESSION_NUMBER", "AMENDMENTTYPE"])
    s = (sub.filter(pl.col("SUBMISSIONTYPE").str.starts_with("13F-HR")).join(cov, on="ACCESSION_NUMBER")
         .filter(~(pl.col("SUBMISSIONTYPE").str.ends_with("/A") & pl.col("AMENDMENTTYPE").fill_null("").str.contains("NEW")))
         .select("ACCESSION_NUMBER", pl.concat_str(pl.lit("m"), pl.col("CIK").cast(pl.Int64)).alias("holder"),
                 pl.col("FILING_DATE").str.to_date(DAY).alias("known_since"), pl.col("PERIODOFREPORT").str.to_date(DAY).alias("as_of"))
         .filter(pl.col("as_of").is_in(ends()) & (pl.col("known_since") <= pl.col("as_of") + LAG)))
    t = tsv(z, name["INFOTABLE.tsv"], ["ACCESSION_NUMBER", "NAMEOFISSUER", "CUSIP", "VALUE", "SSHPRNAMT", "SSHPRNAMTTYPE", "PUTCALL"])
    return (t.filter((pl.col("SSHPRNAMTTYPE") == "SH") & (pl.col("PUTCALL").fill_null("") == ""))
            .with_columns(pl.col("CUSIP").str.to_uppercase().str.zfill(9).alias("cusip")).join(cusips(), on="cusip")
            .group_by("ACCESSION_NUMBER", "cik").agg(pl.col("VALUE").cast(pl.Float64, strict=False).sum().alias("value"), pl.col("SSHPRNAMT").cast(pl.Float64, strict=False).sum().alias("shares"),
                                                     pl.col("NAMEOFISSUER").first().alias("name"))
            .join(s, on="ACCESSION_NUMBER").select("holder", "as_of", "known_since", pl.col("cik").cast(pl.String).alias("asset"), "value", "shares", "name"))


def dollars(m: pl.DataFrame) -> pl.DataFrame:
    """Puts every report in dollars. A report whose prices are a thousand times off everyone else's used the wrong unit."""
    m = m.filter((pl.col("value") > 0) & (pl.col("shares") > 0)).with_columns((pl.col("value") / pl.col("shares")).log(10).alias("px"))
    # One step at a time: polars gives a wrong answer, silently, for one .over() inside another.
    m = m.with_columns((pl.col("px") - pl.col("px").median().over("as_of", "asset")).alias("off"))
    m = m.with_columns(pl.col("off").median().over("holder", "as_of").alias("unit"))
    m = m.with_columns(pl.when(pl.col("unit") > 2).then(-3).when(pl.col("unit") < -2).then(3).otherwise(0).alias("unit"))
    m = m.filter((pl.col("off") + pl.col("unit")).abs() < math.log10(2))          # a row priced at half or twice everyone else's is a mistake
    return m.with_columns(pl.col("value") * 10.0 ** pl.col("unit") * pl.when(pl.col("as_of") < DOLLARS).then(1e3).otherwise(1.0)).drop("px", "off", "unit", "shares")


def funds(q: str) -> pl.DataFrame:
    """One N-PORT data set: the listed shares held by every fund that also holds a private one."""
    mine = pl.read_parquet(CLAIMS).filter(pl.col("kind") == "share")["holder"].unique().str.strip_prefix("series:").to_list()
    with tempfile.TemporaryDirectory(dir=NPORT) as tmp, zipfile.ZipFile(NPORT / f"{q}_nport.zip") as zf:
        t = pathlib.Path(tmp)
        for n in ("SUBMISSION.tsv", "FUND_REPORTED_INFO.tsv", "FUND_REPORTED_HOLDING.tsv"):
            zf.extract(n, tmp)
        sub = scan(t / "SUBMISSION.tsv").select("ACCESSION_NUMBER", "FILING_DATE", "REPORT_DATE").collect()
        info = scan(t / "FUND_REPORTED_INFO.tsv").select("ACCESSION_NUMBER", "SERIES_ID").collect().filter(pl.col("SERIES_ID").is_in(mine))
        who = info.join(sub, on="ACCESSION_NUMBER")
        h = (scan(t / "FUND_REPORTED_HOLDING.tsv").filter((pl.col("ASSET_CAT") == "EC") & (pl.col("PAYOFF_PROFILE") == "Long"))
             .select("ACCESSION_NUMBER", pl.col("ISSUER_CUSIP").str.to_uppercase().alias("cusip"), pl.col("CURRENCY_VALUE").cast(pl.Float64, strict=False).alias("value"))
             .filter(pl.col("ACCESSION_NUMBER").is_in(who["ACCESSION_NUMBER"].to_list())).collect(engine="streaming"))
    return (h.join(cusips(), on="cusip").join(who, on="ACCESSION_NUMBER").group_by("SERIES_ID", "FILING_DATE", "REPORT_DATE", "cik").agg(pl.col("value").sum())
            .select(pl.concat_str(pl.lit("f"), pl.col("SERIES_ID")).alias("holder"), pl.col("REPORT_DATE").str.to_date(DAY).alias("as_of"),
                    pl.col("FILING_DATE").str.to_date(DAY).alias("known_since"), pl.col("cik").cast(pl.String).alias("asset"), "value"))


def private() -> pl.DataFrame:
    c = pl.read_parquet(CLAIMS).filter(pl.col("kind").is_in(["share", "loan"]) & (pl.col("weight") > 0) & (pl.col("value") > 0))
    # A share claim is a price and a number of shares; a loan claim is a percentage of face and the face.
    return (c.with_columns(pl.when(pl.col("kind") == "loan").then(pl.col("value") * pl.col("weight") / 100).otherwise(pl.col("value") * pl.col("weight")).alias("worth"),
                           pl.concat_str(pl.when(pl.col("kind") == "loan").then(pl.lit("l")).otherwise(pl.lit("f")), pl.col("holder").str.replace("^(series|firm):", "")).alias("h"))
            .group_by(pl.col("h").alias("holder"), "as_of", "known_since", "asset").agg(pl.col("worth").sum().alias("value")))


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    zips = sorted((RAW / "form13f_old").glob("*.zip")) + sorted((RAW / "form13f").glob("*.zip"))
    with ProcessPoolExecutor(4) as pool:
        if not (OUT / "funds.parquet").exists():
            pl.concat(pool.map(funds, QUARTERS)).write_parquet(OUT / "funds.parquet")
            print("funds done", flush=True)
        m = pl.concat(pool.map(filings, zips))
    # The last full report a manager had filed by the cut-off stands.
    m = m.filter(pl.col("known_since") == pl.col("known_since").max().over("holder", "as_of"))
    # What filers call each company, for the few the terminal has no name for.
    m.group_by("asset").agg(pl.col("name").mode().sort().first(), pl.col("as_of").max().alias("last")).sort("asset").write_parquet(OUT / "names.parquet")
    m = dollars(m.drop("name"))
    rest = pl.concat([pl.read_parquet(OUT / "funds.parquet"), private()])
    for q in ends():
        seen = rest.filter((pl.col("known_since") <= q + LAG) & (pl.col("as_of") > q + LAG - FRESH))
        # A fund's listed and private rows come from the same report; take its newest one.
        seen = seen.filter(pl.col("as_of") == pl.col("as_of").max().over("holder"))
        d = (pl.concat([m.filter(pl.col("as_of") == q).select("holder", "asset", "value"), seen.select("holder", "asset", "value")])
             .group_by("holder", "asset").agg(pl.col("value").sum()).filter(pl.col("value") > 0)
             .with_columns((pl.col("value") / pl.col("value").sum().over("holder")).alias("weight"), pl.len().over("holder").alias("n"))
             .filter((pl.col("n") >= FEWEST) | pl.col("holder").str.starts_with("l")).drop("n")
             # A listed company nearly nobody reports holding has no place; a private one is often held by a single fund.
             .filter((pl.len().over("asset") >= FEWEST) | pl.col("asset").str.contains(":")).sort("holder", "asset"))
        d.write_parquet(OUT / f"{q}.parquet")
        a = d["asset"].unique()
        print(q, f"{d.height:,} rows, {d['holder'].n_unique():,} holders, {a.len():,} assets, {a.str.starts_with('share:').sum()} private shares, {a.str.starts_with('loan:').sum()} private loans, ${d.filter(pl.col('holder').str.starts_with('m'))['value'].sum() / 1e12:.1f}tn listed", flush=True)


if __name__ == "__main__":
    sys.exit(main())
