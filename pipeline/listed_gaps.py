"""Quarterly and annual reports missing from the SEC's bulk companyfacts file, read from the filings themselves.

The bulk file leaves out some reports, most often ones a parent files jointly with its subsidiaries (Duke Energy, NextEra, Citigroup).
For companies that still trade but whose tagged figures stop, this lists their recent reports, downloads the missing ones and keeps
the figures for the parent as a whole, in the shape companyfacts uses. Run after listed_facts.py, then run listed_facts.py again.
"""
import datetime as dt
import json
import re
import xml.etree.ElementTree as ET

import polars as pl

from fetch_listed import RAW, ROOT, fetch
from listed_facts import AVERAGES, FLOWS, STOCKS

OUT = ROOT / "data/interim/listed"
TAGS = {t for group in (FLOWS, AVERAGES, STOCKS) for tags in group.values() for t in tags} | {"CommonStockSharesOutstanding", "EntityCommonStockSharesOutstanding", "StockholdersEquityNoteStockSplitConversionRatio1"}
XBRLI = "{http://www.xbrl.org/2003/instance}"


def figures(blob: bytes, accn: str, form: str, filed: str) -> dict:
    """Undimensioned figures of one report: {taxonomy: {tag: {"units": {unit: [fact]}}}}."""
    root = ET.fromstring(blob)
    when, unit = {}, {}
    for c in root.iter(XBRLI + "context"):
        if c.find(f".//{XBRLI}segment") is not None or c.find(f".//{XBRLI}scenario") is not None:
            continue                                                     # a subsidiary, a segment or a share class
        p = {x.tag.removeprefix(XBRLI): (x.text or "").strip()[:10] for x in c.find(XBRLI + "period")}
        when[c.get("id")] = (p.get("startDate"), p.get("endDate") or p.get("instant"))
    for u in root.iter(XBRLI + "unit"):
        if u.find(XBRLI + "divide") is None:
            unit[u.get("id")] = (u.findtext(XBRLI + "measure") or "").split(":")[-1]
    out: dict = {}
    for e in root:
        space, _, tag = e.tag.rpartition("}")
        tax = "us-gaap" if "us-gaap" in space else "dei" if "/dei/" in space else None
        if not tax or tag not in TAGS or e.get("contextRef") not in when or e.get("unitRef") not in unit or not (e.text or "").strip():
            continue
        start, end = when[e.get("contextRef")]
        fact = {"end": end, "val": float(e.text), "accn": accn, "form": form, "filed": filed} | ({"start": start} if start else {})
        out.setdefault(tax, {}).setdefault(tag, {"units": {}})["units"].setdefault(unit[e.get("unitRef")], []).append(fact)
    return out


def main() -> None:
    facts = pl.scan_parquet(OUT / "facts.parquet")
    q = pl.col("form").str.starts_with("10-")
    last = facts.filter(q).group_by("cik").agg(pl.col("filed").max(), pl.col("period").max()).collect()
    px = pl.scan_parquet(OUT / "prices.parquet")
    newest = px.select(pl.col("day").max()).collect().item()
    live = px.filter(pl.col("day") > newest - dt.timedelta(days=30)).select("cik").unique().collect()
    # Anyone filing on time has reported in the 75 days before the newest price.
    todo = last.join(live, on="cik").filter(pl.col("filed") < newest - dt.timedelta(days=75)).sort("cik")
    have = dict(facts.filter(q).group_by("cik").agg(pl.col("accession").unique()).collect().iter_rows())
    out, n = {}, 0
    for cik, filed, _ in todo.iter_rows():
        s = json.loads(fetch(f"https://data.sec.gov/submissions/CIK{cik:010d}.json", RAW / f"gaps/{cik}.json").read_bytes())["filings"]["recent"]
        for accn, form, day, doc, xbrl in zip(s["accessionNumber"], s["form"], s["filingDate"], s["primaryDocument"], s["isInlineXBRL"]):
            if form not in ("10-Q", "10-K", "10-Q/A", "10-K/A") or not xbrl or day <= str(filed) or accn in have.get(cik, []):
                continue
            url = f"https://www.sec.gov/Archives/edgar/data/{cik}/{accn.replace('-', '')}/{re.sub(r'[.]htm$', '_htm.xml', doc)}"
            try:
                got = figures(fetch(url, RAW / f"gaps/{accn}.xml").read_bytes(), accn, form, day)
            except (RuntimeError, ET.ParseError) as e:
                print("skipped", cik, accn, e, flush=True)
                continue
            n += 1
            for tax, tags in got.items():
                for tag, v in tags.items():
                    mine = out.setdefault(str(cik), {}).setdefault(tax, {}).setdefault(tag, {"units": {}})["units"]
                    for u, rows in v["units"].items():
                        mine.setdefault(u, []).extend(rows)
    (OUT / "gaps.json").write_text(json.dumps(out))
    print("companies checked", todo.height, "reports read", n, "companies filled", len(out))


if __name__ == "__main__":
    main()
