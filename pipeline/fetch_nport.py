"""Download SEC Form N-PORT data sets and keep only private shares.

A mutual fund files N-PORT every quarter with every holding and a fair-value
level. Level 3 means the fund priced it with its own model because no market
price exists. We keep Level 3 common and preferred stock held in shares, so
that value / shares is the fund's price per share for a private company.

The holdings file is ~1 GB unzipped, so each quarter is streamed through
Polars and only the small result is kept in data/interim.
"""
import os, pathlib, subprocess, sys, zipfile, tempfile
import polars as pl

ROOT = pathlib.Path(__file__).resolve().parents[1]
RAW = ROOT / "data/raw/nport"
OUT = ROOT / "data/interim"
QUARTERS = ["2024q4", "2025q1", "2025q2", "2025q3", "2025q4", "2026q1", "2026q2", "2026q3"]
URL = "https://www.sec.gov/files/dera/data/form-n-port-data-sets/{q}_nport.zip"


def download(q: str) -> pathlib.Path:
    z = RAW / f"{q}_nport.zip"
    if not z.exists():
        ua = os.environ.get("SEC_USER_AGENT") or sys.exit("set SEC_USER_AGENT first")
        tmp = z.with_suffix(".part")
        subprocess.run(["curl", "-sSf", "-A", ua, "-o", str(tmp), URL.format(q=q)], check=True)
        tmp.rename(z)
    return z


def tsv(path, **kw) -> pl.LazyFrame:
    return pl.scan_csv(path, separator="\t", quote_char=None, infer_schema=False, **kw)


def extract(q: str) -> pathlib.Path:
    out = OUT / f"nport_{q}.parquet"
    if out.exists():
        return out
    z = download(q)
    with tempfile.TemporaryDirectory(dir=RAW) as tmp, zipfile.ZipFile(z) as zf:
        for n in ("FUND_REPORTED_HOLDING.tsv", "SUBMISSION.tsv", "REGISTRANT.tsv", "FUND_REPORTED_INFO.tsv"):
            zf.extract(n, tmp)
        t = pathlib.Path(tmp)
        h = (tsv(t / "FUND_REPORTED_HOLDING.tsv")
             .filter(pl.col("ASSET_CAT").is_in(["EC", "EP"]) & (pl.col("FAIR_VALUE_LEVEL") == "3")
                     & (pl.col("UNIT") == "NS") & (pl.col("PAYOFF_PROFILE") == "Long"))
             .select("ACCESSION_NUMBER", "HOLDING_ID", "ISSUER_NAME", "ISSUER_LEI", "ISSUER_TITLE", "ISSUER_CUSIP",
                     "ASSET_CAT", "CURRENCY_CODE", "INVESTMENT_COUNTRY",
                     pl.col("BALANCE").cast(pl.Float64), pl.col("CURRENCY_VALUE").cast(pl.Float64),
                     pl.col("EXCHANGE_RATE").cast(pl.Float64, strict=False)))
        sub = tsv(t / "SUBMISSION.tsv").select("ACCESSION_NUMBER", "FILING_DATE", "REPORT_DATE", "SUB_TYPE")
        reg = tsv(t / "REGISTRANT.tsv").select("ACCESSION_NUMBER", "CIK", "REGISTRANT_NAME")
        info = tsv(t / "FUND_REPORTED_INFO.tsv").select("ACCESSION_NUMBER", "SERIES_NAME", "SERIES_ID")
        d = (h.join(sub, on="ACCESSION_NUMBER").join(reg, on="ACCESSION_NUMBER", how="left")
             .join(info, on="ACCESSION_NUMBER", how="left").collect())
    d = d.with_columns(pl.lit(q).alias("dataset")).sort("ACCESSION_NUMBER", "HOLDING_ID")
    d.write_parquet(out)
    print(q, d.height, "rows", flush=True)
    return out


if __name__ == "__main__":
    for q in sys.argv[1:] or QUARTERS:
        extract(q)
