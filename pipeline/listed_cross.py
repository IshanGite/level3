"""What was a fund's private stake worth, per public share, just before the company listed?

A private mark cannot be set beside a market price directly: preferred stock converts on listing and companies split their shares
on the way. The terms are rarely in structured data, but the funds give the answer away. The same fund files what its whole stake
was worth before the listing and how many ordinary shares it held after, so value before / shares after is its private price in
public shares, with no conversion terms needed.

That only holds for a fund that did not trade in between. Each fund's shares after are divided by its shares before (classes
weighted by their marks); a fund counts only if at least one other fund got the same number, or if its share count did not move
by a single share. Trades scatter, conversions agree.

Reads every N-PORT holding of the matched companies at any fair-value level. Writes data/public/listed/crossover.parquet.
"""
import pathlib
import re
import tempfile
import zipfile
from collections import defaultdict
from statistics import median

import polars as pl

from fetch_nport import OUT as INTERIM, QUARTERS, RAW as NPORT, tsv
from listed_match import IN, key

HELD = INTERIM / "listed/fund_holdings.parquet"


def holdings(cusips: set[str], names: set[str]) -> pl.DataFrame:
    out = []
    for q in QUARTERS:
        with tempfile.TemporaryDirectory(dir=NPORT) as tmp, zipfile.ZipFile(NPORT / f"{q}_nport.zip") as zf:
            for n in ("FUND_REPORTED_HOLDING.tsv", "SUBMISSION.tsv", "FUND_REPORTED_INFO.tsv"):
                zf.extract(n, tmp)
            t = pathlib.Path(tmp)
            h = (tsv(t / "FUND_REPORTED_HOLDING.tsv")
                 .filter(pl.col("ASSET_CAT").is_in(["EC", "EP"]) & (pl.col("UNIT") == "NS") & (pl.col("PAYOFF_PROFILE") == "Long"))
                 .select("ACCESSION_NUMBER", "ISSUER_NAME", "ISSUER_TITLE", pl.col("ISSUER_CUSIP").str.slice(0, 6).alias("issuer"), "FAIR_VALUE_LEVEL",
                         pl.col("BALANCE").cast(pl.Float64), pl.col("CURRENCY_VALUE").cast(pl.Float64))
                 .collect(engine="streaming"))
            by = {n: key(n or "") for n in h["ISSUER_NAME"].unique()}
            hit = [n for n, k in by.items() if k in names]
            h = h.filter(pl.col("ISSUER_NAME").is_in(hit) | pl.col("issuer").is_in(list(cusips)))
            sub = tsv(t / "SUBMISSION.tsv").select("ACCESSION_NUMBER", "FILING_DATE", "REPORT_DATE").collect()
            info = tsv(t / "FUND_REPORTED_INFO.tsv").select("ACCESSION_NUMBER", "SERIES_ID", "SERIES_NAME").collect()
            out.append(h.join(sub, on="ACCESSION_NUMBER").join(info, on="ACCESSION_NUMBER", how="left"))
            print(q, h.height, flush=True)
    return pl.concat(out)


LOCKED = re.compile(r"LOCK|144A?|RESTRICT|TEMP|\bPP\b", re.I)


def main() -> None:
    m = pl.read_parquet(IN / "matches.parquet")
    everything = pl.read_parquet(IN / "closes.parquet").join(m, on="cik").filter(pl.col("day") >= pl.col("listed"))
    cus = {a: set(c) for a, c in everything.group_by("asset").agg(pl.col("cusip").str.slice(0, 6).unique()).iter_rows()}
    mine = pl.read_parquet(CLAIMS).filter((pl.col("kind") == "share") & pl.col("asset").is_in(m["asset"].to_list()))
    names = {}
    for a, n in mine.select("asset", "asset_name").unique().iter_rows():
        names[key(n)] = names[key(a.split(":")[1])] = a
    if not HELD.exists():
        holdings(set().union(*cus.values()), set(names)).write_parquet(HELD)
    issuer = {c: a for a, cs in cus.items() for c in cs}
    listed = dict(m.select("asset", "listed").iter_rows())
    cik = dict(m.select("asset", "cik").iter_rows())
    close = defaultdict(list)
    for a, d, c in everything.sort("day").select("asset", "day", "price").iter_rows():
        close[a].append((d, c))
    factor = {a: f for a, f in everything.sort("day").group_by("asset", maintain_order=True).agg(pl.col("factor").first()).iter_rows()}

    def market(a, day):
        near = [c for d, c in close[a] if abs((d - day).days) <= 7]
        return median(near) if near else None

    # (asset, fund) -> report day -> the latest filing for that day
    book, fund = defaultdict(dict), {}
    for r in pl.read_parquet(HELD).sort("FILING_DATE", "ACCESSION_NUMBER").with_columns(pl.col("REPORT_DATE", "FILING_DATE").str.to_date("%d-%b-%Y")).sort("FILING_DATE", "ACCESSION_NUMBER").iter_rows(named=True):
        a = issuer.get(r["issuer"]) or names.get(key(r["ISSUER_NAME"] or ""))
        if not a or not r["BALANCE"] or not r["CURRENCY_VALUE"] or not r["SERIES_ID"]:
            continue
        k, day = (a, r["SERIES_ID"]), r["REPORT_DATE"]
        if day >= listed[a]:                                 # after listing keep only ordinary shares: priced near the market, not at Level 3
            px = market(a, day)
            if r["FAIR_VALUE_LEVEL"] == "3" or not px or not 0.7 < r["CURRENCY_VALUE"] / r["BALANCE"] / px < 1.3:
                continue
        f = book[k].get(day)
        if not f or f["acc"] != r["ACCESSION_NUMBER"]:
            f = book[k][day] = dict(acc=r["ACCESSION_NUMBER"], filed=r["FILING_DATE"], lots=[])
        f["lots"].append((r["BALANCE"], r["CURRENCY_VALUE"], bool(LOCKED.search(r["ISSUER_TITLE"] or ""))))
        fund[r["SERIES_ID"]] = r["SERIES_NAME"]

    cases = defaultdict(list)
    for (a, s), days in book.items():
        before, after = [d for d in days if d < listed[a]], [d for d in days if d >= listed[a]]
        if not before or not after or (min(after) - max(before)).days > 200:
            continue
        b, z = days[max(before)], days[min(after)]
        # Converted shares stay locked up for months while shares bought in the offering do not. Where a fund labels them, count only those.
        locked = [x for x in z["lots"] if x[2]] or z["lots"]
        value, shares = sum(x[1] for x in b["lots"]), sum(x[0] for x in locked)
        unit = min(x[1] / x[0] for x in b["lots"])
        cases[a].append(dict(series=s, k=shares / (value / unit), entry=value / shares, day=max(before), b=b, z=z, after=min(after), shares=shares, value=value, days=days))
    rows = []
    for a, cs in cases.items():
        good = [c for c in cs if sum(abs(o["k"] / c["k"] - 1) < 0.01 for o in cs) >= 2 or abs(c["k"] - 1) < 1e-6]
        print(f"{a[6:36]:31}{listed[a]}  open {close[a][0][1]:<8.2f} funds agreeing {len(good):>2} of {len(cs):<3}",
              "k", sorted({round(c["k"], 2) for c in good})[:6], "entry", sorted({round(c["entry"], 1) for c in good})[:8])
        for c in good:
            last = sorted(x[0] for x in c["b"]["lots"])
            for day, f in sorted(c["days"].items()):
                if day >= listed[a]:
                    continue
                # Earlier filings count while the stake was the same one: every lot unchanged, or all common split by one whole number.
                lots = sorted(x[0] for x in f["lots"])
                if day != c["day"] and (len(lots) != len(last) or any(min(x / y - round(x / y), 1) if y <= 0 else abs(x / y - round(x / y)) > 1e-3 or round(x / y) < 1 for x, y in zip(last, lots))):
                    continue
                value = sum(x[1] for x in f["lots"])
                rows.append((a, cik[a], listed[a], c["series"], fund[c["series"]], day, f["filed"], value, c["shares"], value / c["shares"], c["after"], c["z"]["filed"], f["acc"], c["z"]["acc"], close[a][0][1], factor[a]))
    t = pl.DataFrame(rows, orient="row", schema={"asset": pl.String, "cik": pl.Int32, "listed": pl.Date, "holder": pl.String, "holder_name": pl.String, "as_of": pl.Date, "filed": pl.Date,
                     "value": pl.Float64, "shares": pl.Float64, "entry": pl.Float64, "after": pl.Date, "known_since": pl.Date, "accession": pl.String, "accession_after": pl.String, "open": pl.Float32, "open_factor": pl.Float32})
    t.sort("asset", "holder", "as_of").write_parquet(PUBLIC / "crossover.parquet")
    m.select("asset", "cik", "listed").sort("listed").write_parquet(PUBLIC / "listed.parquet")
    print(t.height, "marks,", t["asset"].n_unique(), "companies,", t["holder"].n_unique(), "funds")


CLAIMS = INTERIM.parents[1] / "data/public/claims.parquet"
PUBLIC = INTERIM.parents[1] / "data/public/listed"

if __name__ == "__main__":
    main()
