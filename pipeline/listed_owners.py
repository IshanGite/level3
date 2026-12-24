"""Who owns listed companies: the 25 largest managers each quarter (form 13F), and insiders' own market trades (form 4)."""
import zipfile

import polars as pl

from fetch_listed import RAW, ROOT
from listed_facts import SUCCESSOR
from listed_prices import tsv

OUT = ROOT / "data/interim/listed"
DAY = "%d-%b-%Y"
TOP = 25


def cusips() -> pl.DataFrame:
    """Security number -> company, for the one share class whose price the terminal follows."""
    p = pl.read_parquet(OUT / "prices.parquet", columns=["cik", "cusip", "day"])
    return p.sort("day").unique("cusip", keep="last").select("cusip", "cik")


def books() -> pl.DataFrame:
    """Every share position every manager reported, one row per company, quarter, manager and filing."""
    parts, ids = [], cusips()
    for f in sorted((RAW / "form13f").glob("*.zip")):
        z = zipfile.ZipFile(f)
        name = {n.rsplit("/", 1)[-1]: n for n in z.namelist()}
        sub = tsv(z, name["SUBMISSION.tsv"], ["ACCESSION_NUMBER", "FILING_DATE", "SUBMISSIONTYPE", "CIK", "PERIODOFREPORT"])
        cov = tsv(z, name["COVERPAGE.tsv"], ["ACCESSION_NUMBER", "AMENDMENTTYPE", "FILINGMANAGER_NAME"])
        s = (sub.filter(pl.col("SUBMISSIONTYPE").str.starts_with("13F-HR")).join(cov, on="ACCESSION_NUMBER")
             # An amendment that adds holdings is not a full list, so it cannot replace one. Some first filings tick that box by mistake.
             .filter(~(pl.col("SUBMISSIONTYPE").str.ends_with("/A") & pl.col("AMENDMENTTYPE").fill_null("").str.contains("NEW")))
             .select("ACCESSION_NUMBER", pl.col("CIK").cast(pl.Int64).alias("manager"), pl.col("FILINGMANAGER_NAME").alias("holder"),
                     pl.col("FILING_DATE").str.to_date(DAY).alias("known_since"), pl.col("PERIODOFREPORT").str.to_date(DAY).alias("as_of")))
        t = tsv(z, name["INFOTABLE.tsv"], ["ACCESSION_NUMBER", "CUSIP", "VALUE", "SSHPRNAMT", "SSHPRNAMTTYPE", "PUTCALL"])
        t = (t.filter((pl.col("SSHPRNAMTTYPE") == "SH") & (pl.col("PUTCALL").fill_null("") == ""))
             .with_columns(pl.col("CUSIP").str.to_uppercase().str.zfill(9).alias("cusip")).join(ids, on="cusip")
             .group_by("ACCESSION_NUMBER", "cik").agg(pl.col("SSHPRNAMT").cast(pl.Float64, strict=False).sum().alias("shares"), pl.col("VALUE").cast(pl.Float64, strict=False).sum().alias("value")))
        parts.append(t.join(s, on="ACCESSION_NUMBER"))
        print(f.name, parts[-1].height, flush=True)
    d = pl.concat(parts).filter((pl.col("shares") > 0) & (pl.col("known_since") > pl.col("as_of")))
    # A few managers still report in thousands. Compare each filing's implied prices with the crowd's and rescale.
    d = d.with_columns((pl.col("value") / pl.col("shares")).alias("px"))
    d = d.with_columns((pl.col("px") / pl.col("px").median().over("cik", "as_of")).alias("rel"))
    d = d.with_columns(pl.col("rel").median().over("ACCESSION_NUMBER").alias("scale"))
    d = d.with_columns(pl.when(pl.col("scale").is_between(0.0008, 0.0012)).then(pl.col("value") * 1000).otherwise(pl.col("value")).alias("value"))
    d = d.filter((pl.col("value") / pl.col("shares") / pl.col("px").median().over("cik", "as_of")).is_between(0.5, 2))
    return d


def managers() -> pl.DataFrame:
    d = books()
    keep = d.sort("known_since").unique(["cik", "as_of", "manager"], keep="last")
    keep = keep.filter(pl.col("value").rank("ordinal", descending=True).over("cik", "as_of") <= TOP).select("cik", "as_of", "manager")
    return (d.join(keep, on=["cik", "as_of", "manager"]).sort("cik", "as_of", "value", descending=[False, False, True])
            .select("cik", "as_of", "known_since", "manager", pl.col("holder").str.strip_chars(), "shares", "value", pl.col("ACCESSION_NUMBER").alias("accession")))


def insiders() -> pl.DataFrame:
    parts = []
    for f in sorted((RAW / "form345").glob("*.zip")):
        z = zipfile.ZipFile(f)
        s = tsv(z, "SUBMISSION.tsv", ["ACCESSION_NUMBER", "FILING_DATE", "DOCUMENT_TYPE", "ISSUERCIK"]).filter(pl.col("DOCUMENT_TYPE") == "4")
        t = tsv(z, "NONDERIV_TRANS.tsv", ["ACCESSION_NUMBER", "TRANS_DATE", "TRANS_CODE", "TRANS_SHARES", "TRANS_PRICEPERSHARE"]).filter(pl.col("TRANS_CODE").is_in(["P", "S"]))
        o = (tsv(z, "REPORTINGOWNER.tsv", ["ACCESSION_NUMBER", "RPTOWNERNAME", "RPTOWNER_RELATIONSHIP", "RPTOWNER_TITLE"])
             .unique("ACCESSION_NUMBER", keep="first", maintain_order=True))          # a joint filing is one trade
        n = pl.col("TRANS_SHARES").cast(pl.Float64, strict=False)
        t = (t.with_columns(n.alias("shares"), pl.col("TRANS_PRICEPERSHARE").cast(pl.Float64, strict=False).alias("price"), pl.col("TRANS_DATE").str.to_date(DAY, strict=False).alias("as_of"))
             .drop_nulls(["shares", "price", "as_of"]).filter((pl.col("shares") > 0) & (pl.col("price") > 0))
             .group_by("ACCESSION_NUMBER", "as_of", pl.col("TRANS_CODE").alias("side")).agg((pl.col("shares") * pl.col("price")).sum().alias("value"), pl.col("shares").sum()))
        role = pl.coalesce(pl.col("RPTOWNER_TITLE").str.strip_chars().replace("", None),
                           pl.when(pl.col("RPTOWNER_RELATIONSHIP").str.contains("Director")).then(pl.lit("Director")).when(pl.col("RPTOWNER_RELATIONSHIP").str.contains("Ten")).then(pl.lit("Owner of 10% or more")).otherwise(pl.lit("Insider")))
        parts.append(t.join(s, on="ACCESSION_NUMBER").join(o, on="ACCESSION_NUMBER")
                     .select(pl.col("ISSUERCIK").cast(pl.Int64).replace(SUCCESSOR).alias("cik"), "as_of", pl.col("FILING_DATE").str.to_date(DAY).alias("known_since"), pl.col("RPTOWNERNAME").alias("holder"), role.alias("role"),
                             "side", "shares", "value", pl.col("ACCESSION_NUMBER").alias("accession")))
    d = pl.concat(parts).filter((pl.col("known_since") >= pl.col("as_of")) & (pl.col("as_of") >= pl.date(2018, 6, 1)))
    return d.sort("cik", "known_since", "accession", "as_of", "side")


if __name__ == "__main__":
    i = insiders(); i.write_parquet(OUT / "insiders.parquet"); print("insiders", i.shape)
    m = managers(); m.write_parquet(OUT / "managers.parquet"); print("managers", m.shape, m["cik"].n_unique())
    print(m.filter((pl.col("cik") == 320193) & (pl.col("as_of") == pl.date(2026, 9, 30))).head(5))
