"""Build the claims table: one row per number someone filed about an asset.

A claim says: this holder stated this value for this asset, as of this date,
and the public could first read it on this date (`known_since`). Bank bond
losses, private loan values and private share prices all fit the same row, so
every screen is a query over one table, and one clock (`known_since <= day`)
hides everything that was not public yet.

Run:  python pipeline/claims.py          -> data/public/claims.parquet
Output is deterministic: the same raw files give the same bytes.
"""
from __future__ import annotations

import datetime as dt
import hashlib
import json
import pathlib
import re
import sys

import polars as pl

ROOT = pathlib.Path(__file__).resolve().parents[1]
RAW = ROOT / "data/raw"
OUT = ROOT / "data/public"
TRAPDOOR = ROOT.parent / "trapdoor-marks"

SCHEMA = {
    "kind": pl.String,          # bank | loan | share
    "asset": pl.String,         # stable id, e.g. bank:719739, loan:medallia, share:databricks
    "asset_name": pl.String,
    "holder": pl.String,        # who makes the claim: cik:<n>, firm:<name> or series:<id>
    "holder_name": pl.String,
    "grp": pl.String,           # manager firm (loans), fund family (shares), the bank (banks)
    "measure": pl.String,       # htm_loss, htm_cost, htm_fair, equity, assets, deposits, price
    "detail": pl.String,        # the holding as filed (shares) or the fund whose filing is cited (loans)
    "value": pl.Float64,
    "weight": pl.Float64,       # par owed (loans) or shares held (shares)
    "as_of": pl.Date,
    "known_since": pl.Date,     # SEC filing date: the first day the public could read it
    "cik": pl.Int64,            # filer
    "accession": pl.String,     # SEC accession number: opens the filing
    "form": pl.String,
    "class": pl.String,         # share class in one spelling, e.g. "Series E", "Common A"; empty when the filing names none
}

# ---------------------------------------------------------------- banks

BANK_TAGS = {
    "HeldToMaturitySecuritiesAccumulatedUnrecognizedHoldingLoss": "htm_loss",
    "HeldToMaturitySecurities": "htm_cost",
    "HeldToMaturitySecuritiesFairValue": "htm_fair",
    "StockholdersEquity": "equity",
    "StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest": "equity_nci",
    "Assets": "assets",
    "Deposits": "deposits",   # reported by deposit-taking filers: what makes a filer a bank here
}
FORMS = {"10-K", "10-Q", "10-K/A", "10-Q/A", "10-KT", "20-F", "20-F/A", "40-F"}
SHORT = {  # display names for the banks people will look for; everything else uses the SEC name
    # (First Republic and Signature reported to the FDIC, not the SEC, so they are not in this data.)
    719739: "Silicon Valley Bank (SVB Financial)", 70858: "Bank of America", 19617: "JPMorgan Chase",
    72971: "Wells Fargo", 831001: "Citigroup", 1137774: "Prudential Financial",
    316709: "Charles Schwab", 886982: "Goldman Sachs", 895421: "Morgan Stanley",
}


KEEP_UPPER = {"LLC", "LP", "PLC", "BDC", "II", "III", "IV", "US", "USA", "SVB", "ETF", "NA", "FS", "KKR", "HPS", "TCW", "BNY", "SLR", "MSD", "AB", "BC", "TPG", "PNC", "UBS", "HSBC", "BMO", "TD", "CIT",
              "UMB", "BOK", "FNB", "TCF", "TG", "CNB", "CVB", "MDB", "RBB", "REX", "NY"}
LOWER = {"of", "the", "and", "for", "in", "on", "a"}


def tidy(name: str) -> str:
    """SEC names are often ALL CAPS: make them readable without breaking acronyms."""
    s = re.sub(r"\s+", " ", name.replace("\xa0", " ")).strip()
    s = re.sub(r"\s*[\\/]\s*[A-Za-z]{2}[\\/]?$", "", s)   # SEC state suffixes: /DE/, \DE\, /MN
    if not s.isupper():
        return s
    out = []
    for i, w in enumerate(s.split(" ")):
        core = re.sub(r"[^A-Z0-9]", "", w)
        if core in KEEP_UPPER:
            out.append(w)
        elif i and core.lower() in LOWER:
            out.append(w.lower())
        else:
            out.append(w.capitalize() if "&" not in w else w)
    return " ".join(out)


def banks() -> pl.DataFrame:
    rows = []
    for f in sorted((RAW / "sec/concepts").glob("*.json")):
        if f.stat().st_size == 0:
            continue
        cik_s, tag, _ = f.name.split(".", 2)
        j = json.loads(f.read_text())
        name = SHORT.get(int(cik_s), tidy(j["entityName"]))
        for x in j["units"].get("USD", []):
            if x.get("form") not in FORMS or "start" in x:
                continue
            rows.append(("bank", f"bank:{cik_s}", name, f"cik:{cik_s}", name, name, BANK_TAGS[tag], None,
                         float(x["val"]), None, x["end"], x["filed"], int(cik_s), x["accn"], x["form"]))
    cols = {k: t for k, t in SCHEMA.items() if k != "class"} | {"as_of": pl.String, "known_since": pl.String}
    d = pl.DataFrame(rows, schema=cols, orient="row").with_columns(
        pl.col("as_of").str.to_date(), pl.col("known_since").str.to_date())
    # Each tag file carries its own copy of the entity name, and they can differ: use one per filer.
    one = pl.col("asset_name").min().over("asset")
    d = d.with_columns(asset_name=one, holder_name=one, grp=one)
    # A filing repeats earlier figures as comparatives. Keep each distinct value once, from the
    # first filing that made it public; a later filing that changes it becomes a new claim.
    return (d.sort("known_since", "accession")
             .unique(["asset", "measure", "as_of", "value"], keep="first", maintain_order=True))


# ---------------------------------------------------------------- loans

def loans() -> pl.DataFrame:
    """Lender groups' values for the same borrower, from Trapdoor's public loan explorer.

    Reuses Trapdoor's cleaned table (repaired name parsing, layered debt and one-off spikes removed,
    borrowers held by 3+ managers for 4+ quarters) instead of a second, weaker matcher. One claim per
    manager firm, borrower and quarter: total value / total owed across the firm's funds.

    Because the value pools several funds, it is public only once the last of them has filed:
    known_since is the latest filing date among the firm's funds that hold the loan that quarter,
    and the claim cites that filing. (Trapdoor's explorer cites the largest fund instead, which can
    date a pooled value before its last part was public, and breaks ties between equal positions
    arbitrarily.)"""
    sys.path.insert(0, str(TRAPDOOR / "python"))
    from trapdoor.forecast import explorer, positions
    from trapdoor.marks.cli import firm_map

    bdc = TRAPDOOR / "data/bdc"
    quality = pl.read_parquet(bdc / "quality" / "*.parquet").unique(["adsh", "ddate"])
    panel = pl.read_parquet(bdc / "panel" / "*.parquet")
    s = positions.schedules(panel, quality, positions.LAST_OPEN_DATE, row_keys=False)
    f, _ = explorer.table(s, firm_map())
    names = explorer.names(s, f["root"].unique().to_list())
    fm = firm_map()
    last = (s.select("cik", "root", "ddate", "adsh", "filed", "form", "name").unique()
             .with_columns(pl.col("cik").replace_strict(fm, default=None, return_dtype=pl.String)
                           .replace(explorer.LABELS).alias("firm"))
             .drop_nulls("firm")
             .sort("filed", "adsh", descending=True)
             .group_by("root", "firm", "ddate").agg(pl.all().first()))
    f = f.drop("adsh", "cik").join(last, on=["root", "firm", "ddate"], how="left")
    assert f["adsh"].null_count() == 0
    return f.select(
        pl.lit("loan").alias("kind"), ("loan:" + pl.col("root")).alias("asset"),
        pl.col("root").replace_strict(names, default=None).alias("asset_name"),
        ("firm:" + pl.col("firm")).alias("holder"), pl.col("firm").alias("holder_name"), pl.col("firm").alias("grp"),
        pl.lit("price").alias("measure"), pl.col("name").map_elements(tidy, return_dtype=pl.String).alias("detail"),
        pl.col("px").alias("value"), pl.col("par").alias("weight"), pl.col("ddate").alias("as_of"),
        pl.col("filed").alias("known_since"), pl.col("cik").cast(pl.Int64), pl.col("adsh").alias("accession"), "form")


# ---------------------------------------------------------------- private shares

SUFFIX = re.compile(r"\b(incorporated|inc|corporation|corp|company|co|llc|l l c|ltd|limited|plc|holdings?|group|lp|l p|sa|s a|ag|gmbh|bv|nv|pte|pty|pbc|private)\b")
CLASS = re.compile(r"\b(series|ser|class|cl|pref|preferred|pfd|cvt|pp|common|ordinary|shares?|stock|units?|warrants?|restricted|conv|convertible|non-?voting|voting)\b.*$")


# Same company, different spellings that the rules above cannot join. Every entry was checked by hand
# against the funds' filings; evals/share_names.csv records the audit.
ALIASES = {"space exploration technologies": "spacex", "x ai": "xai", "canva australia": "canva", "intelsat luxembourg": "intelsat"}
# Not a share in a going company: payouts from an acquisition (Abiomed went to J&J with a CVR; "contra"
# lines are contingent rights funds book after a takeover).
NOT_A_NAME = {"n a", "na", "none", "various", "other", "unknown", "abiomed"}
NOT_SHARES = re.compile(r"(?i)\b(cvr|contingent value|cvrs?|rights?|warrants?|wts?|escrow|earn-?out|litigation|liquidating trust)\b")


def issuer_key(name: str) -> str | None:
    s = name.lower().replace("&", " and ")
    s = re.sub(r"\((?:fka|dba|f/k/a|d/b/a|formerly)[^)]*\)", " ", s)
    s = re.sub(r"\([^)]*\)", " ", s)
    s = CLASS.sub(" ", s)
    s = re.sub(r"[^a-z0-9 ]", " ", s)
    s = SUFFIX.sub(" ", s)
    s = re.sub(r"\s+", " ", s).strip()
    s = ALIASES.get(s, s)
    return s if len(s) >= 3 and s not in NOT_A_NAME and not s.startswith("contra ") else None


# Two funds disagree only if they price the SAME class: a Series E and an A-1 carry different rights.
_LETTER = r"([a-z]{1,2})[ -]?(\d{1,2})?"
SERIES = re.compile(rf"\b(?:series|ser|sr|class|cl)\.? ?{_LETTER}\b(?!')")
PREF_THEN = re.compile(r"\b(?:preferred|pref|pfd)(?: (?:stock|shares?|stk))? ([a-z])(?:-?(\d{1,2}))?\b")
THEN_PREF = re.compile(r"\b([a-z])-?(\d{1,2})? (?:pc|cvt|cv|conv|convertible|preferred|pref|pfd)\b")
COMMON = re.compile(r"\b(common|com|ordinary|ord|cs)\b")
PREFERRED = re.compile(r"\b(preferred|pref|pfd|cvt|convertible|pc)\b")


def share_class(title: str | None, issuer: str | None) -> str:
    """The share class in one spelling, from the filing's title or, failing that, its issuer line."""
    for text in (title, issuer):
        t = re.sub(r"\s+", " ", (text or "").lower())
        m = SERIES.search(t) or PREF_THEN.search(t) or THEN_PREF.search(t)
        letter = f"{m[1].upper()}{'-' + m[2] if m[2] else ''}" if m else ""
        if COMMON.search(t) and not PREFERRED.search(t):
            return f"Common {letter}".strip()
        if m:   # "Class A" with no word for preferred is almost always common stock
            plain = re.match(r"(class|cl)\b", m[0]) and not PREFERRED.search(t)
            return f"{'Class' if plain else 'Series'} {letter}"
    return ""


def shares() -> pl.DataFrame:
    files = sorted((ROOT / "data/interim").glob("nport_*.parquet"))
    d = pl.concat([pl.read_parquet(f) for f in files])
    d = d.filter((pl.col("CURRENCY_CODE") == "USD") & (pl.col("BALANCE") > 0) & (pl.col("CURRENCY_VALUE") > 0)
                 # One unit worth thousands is a whole stake in a fund or partnership, not a price per share.
                 & ~((pl.col("BALANCE") <= 1) & (pl.col("CURRENCY_VALUE") / pl.col("BALANCE") > 1000))
                 & ~pl.col("ISSUER_NAME").str.contains(NOT_SHARES.pattern)
                 & ~pl.col("ISSUER_TITLE").fill_null("").str.contains(NOT_SHARES.pattern))
    keys = d.select("ISSUER_NAME").unique().with_columns(
        pl.col("ISSUER_NAME").map_elements(issuer_key, return_dtype=pl.String).alias("key"))
    d = d.join(keys, on="ISSUER_NAME").drop_nulls("key")
    d = d.with_columns(pl.struct("ISSUER_TITLE", "ISSUER_NAME").map_elements(
        lambda r: share_class(r["ISSUER_TITLE"], r["ISSUER_NAME"]), return_dtype=pl.String).alias("class"))
    # Show the company's name, not a filing line that carries a share class in it.
    names = (d.group_by("key", "ISSUER_NAME").len()
              .with_columns(pl.col("ISSUER_NAME").map_elements(lambda n: bool(CLASS.search(n.lower())), return_dtype=pl.Boolean).alias("wordy"))
              .sort("wordy", "len", "ISSUER_NAME", descending=[False, True, False])
              .unique("key", keep="first").select("key", pl.col("ISSUER_NAME").alias("asset_name")))
    date = lambda c: pl.col(c).str.to_date("%d-%b-%Y")
    # One claim per fund, company, share class and filing. A fund holding one class in two lots
    # files one price; if lots disagree the pooled price is value / shares.
    g = (d.group_by("SERIES_ID", "SERIES_NAME", "REGISTRANT_NAME", "CIK", "key", "ISSUER_TITLE", "class",
                    "ACCESSION_NUMBER", "REPORT_DATE", "FILING_DATE", "SUB_TYPE")
          .agg(pl.col("CURRENCY_VALUE").sum().alias("v"), pl.col("BALANCE").sum().alias("n"))
          .with_columns((pl.col("v") / pl.col("n")).alias("value"))
          .join(names, on="key"))
    holder = pl.coalesce(pl.col("SERIES_ID"), "CIK")
    return g.select(
        pl.lit("share").alias("kind"), ("share:" + pl.col("key")).alias("asset"), "asset_name",
        ("series:" + holder).alias("holder"),
        pl.coalesce("SERIES_NAME", "REGISTRANT_NAME").map_elements(tidy, return_dtype=pl.String).alias("holder_name"),
        pl.col("REGISTRANT_NAME").map_elements(tidy, return_dtype=pl.String).alias("grp"),
        pl.lit("price").alias("measure"), pl.col("ISSUER_TITLE").alias("detail"), "class",
        "value", pl.col("n").alias("weight"), date("REPORT_DATE").alias("as_of"), date("FILING_DATE").alias("known_since"),
        pl.col("CIK").cast(pl.Int64).alias("cik"), pl.col("ACCESSION_NUMBER").alias("accession"), pl.col("SUB_TYPE").alias("form"))


# ---------------------------------------------------------------- assemble

def build() -> pl.DataFrame:
    parts = [banks(), loans(), shares()]
    parts = [p if "class" in p.columns else p.with_columns(pl.lit("").alias("class")) for p in parts]
    d = pl.concat([p.select(list(SCHEMA)).cast(SCHEMA) for p in parts])
    d = d.filter(pl.col("known_since") >= pl.col("as_of"))  # a figure cannot be public before its date
    # Sorted by kind then filing date, so row-group statistics let the browser skip
    # whole blocks that the clock or the screen would throw away anyway.
    return d.sort("kind", "known_since", "asset", "holder", "measure", "as_of", "accession", "detail", "value", "class", "weight", nulls_last=True)


def directory(d: pl.DataFrame) -> dict:
    """Names for the command line's search, each with the day it first became public, so the
    browser can resolve "MARK databricks" without downloading every kind. The browser hides any
    entry whose first day is after the clock; values still come only from the screens."""
    def rows(key: str, name: str, where):
        g = (d.filter(where).group_by("kind", key)
              .agg(pl.col(name).sort_by("known_since", name).first(), pl.col("known_since").min(), pl.len())
              .sort("kind", key))
        return [[k, a, n, str(t), c, label(k, a)] for k, a, n, t, c in g.iter_rows()]
    takers = set(d.filter(pl.col("measure") == "deposits")["asset"].unique())
    def label(kind: str, key: str) -> str:   # a filer with bond losses is a bank only if it takes deposits
        return ("bank" if key in takers else "company") if kind == "bank" else {"loan": "loan", "share": "share"}.get(kind, "")
    return {"columns": ["kind", "key", "name", "first_public", "claims", "label"],
            "assets": rows("asset", "asset_name", pl.lit(True)),
            "holders": [r[:5] + [{"loan": "lender", "share": "fund"}[r[0]]] for r in rows("holder", "holder_name", pl.col("kind") != "bank")]}


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    d = build()
    path = OUT / "claims.parquet"
    d.write_parquet(path, compression="zstd", compression_level=19, row_group_size=16_384, statistics=True)
    sha = hashlib.sha256(path.read_bytes()).hexdigest()
    counts = {k: n for k, n in d.group_by("kind").len().sort("kind").iter_rows()}
    manifest = {"file": path.name, "rows": d.height, "bytes": path.stat().st_size, "sha256": sha, "by_kind": counts,
                "known_since": [str(d["known_since"].min()), str(d["known_since"].max())]}
    (OUT / "manifest.json").write_text(json.dumps(manifest, indent=1) + "\n")
    (OUT / "directory.json").write_text(json.dumps(directory(d), separators=(",", ":")) + "\n")
    print(json.dumps(manifest))


if __name__ == "__main__":
    main()
