"""Merger papers of every listed company that left the market at a pinned price, from EDGAR.

    SEC_USER_AGENT="your name you@example.com" python pipeline/fetch_deals.py

A share about to be bought for cash stops moving: it sits just under the offer until it is delisted. That is how candidates
are found, with no list of deals. For each, the SEC's filing index gives the merger proxy or the target's reply to a tender
offer, and the first part of that document (where the price and the buyer are) is saved in data/raw/deals.
"""
import json
import os
import pathlib
import sys
import time
import urllib.error
import urllib.request

import duckdb

ROOT = pathlib.Path(__file__).resolve().parents[1]
L, RAW = ROOT / "data/public/listed", ROOT / "data/raw/deals"
FORMS = ["DEFM14A", "DEFM14C", "SC 14D9", "PREM14A", "PREM14C", "SC 13E3", "SC TO-T"]     # best first
KEEP = 900_000                                                                          # bytes of each document


def candidates() -> list[tuple]:
    con = duckdb.connect()
    con.execute("CREATE TABLE co (cik INTEGER, ticker VARCHAR, name VARCHAR, last DATE)")
    con.executemany("INSERT INTO co VALUES (?, ?, ?, ?)", [(r[0], r[1], r[2], r[6]) for r in json.loads((L / "companies.json").read_text())["rows"]])
    return con.execute(f"""
        WITH p AS (SELECT cik, known_since, close * factor AS v FROM '{L}/price-*.parquet'),
        gone AS (SELECT * FROM co WHERE last < (SELECT max(known_since) FROM p) - 25),
        t AS (SELECT g.cik, count(*) AS n, stddev(ln(v / z.fin)) AS wobble FROM p JOIN gone g USING (cik) JOIN (SELECT cik, arg_max(v, known_since) AS fin FROM p GROUP BY cik) z USING (cik)
              WHERE v > 0 AND z.fin > 0 AND known_since > g.last - 21 GROUP BY g.cik),
        size AS (SELECT cik, arg_max(revenue, known_since) AS revenue FROM '{L}/metrics.parquet' GROUP BY cik)
        SELECT g.cik, g.ticker, g.name, g.last, round(wobble, 4), revenue FROM gone g JOIN t USING (cik) JOIN size USING (cik)
        WHERE n >= 4 AND wobble < 0.02 AND revenue > 5e7 ORDER BY g.last""").fetchall()


last_call = [0.0]


def get(url: str, dest: pathlib.Path, limit: int | None = None) -> bool:
    if dest.exists():
        return True
    for attempt in range(4):
        time.sleep(max(0.0, last_call[0] + 0.15 - time.time()) + 2 ** attempt - 1)
        last_call[0] = time.time()
        try:
            req = urllib.request.Request(url, headers={"User-Agent": os.environ["SEC_USER_AGENT"], "Accept-Encoding": "identity"})
            with urllib.request.urlopen(req, timeout=60) as r:
                body = r.read(limit) if limit else r.read()
            tmp = dest.with_name(dest.name + ".part")
            tmp.write_bytes(body)
            tmp.rename(dest)
            return True
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return False
        except OSError:
            pass
    print("gave up on", url, flush=True)
    return False


def main() -> None:
    rows = candidates()
    print(len(rows), "companies left at a pinned price", flush=True)
    if "--count" in sys.argv:
        return
    if not os.environ.get("SEC_USER_AGENT"):
        sys.exit("set SEC_USER_AGENT first")
    RAW.mkdir(parents=True, exist_ok=True)
    out = []
    for i, (cik, ticker, name, last, wobble, _) in enumerate(rows):
        index = RAW / f"{cik}.json"
        if not get(f"https://data.sec.gov/submissions/CIK{cik:010d}.json", index):
            continue
        f = json.loads(index.read_text())["filings"]["recent"]
        near = [(FORMS.index(form), day, acc, doc) for form, day, acc, doc in zip(f["form"], f["filingDate"], f["accessionNumber"], f["primaryDocument"])
                if form in FORMS and doc and -500 < (time.mktime(time.strptime(day, "%Y-%m-%d")) - time.mktime(last.timetuple())) / 86400 < 20]
        if near:
            best = min(n[0] for n in near)
            _, day, acc, doc = max(n for n in near if n[0] == best)
            page = RAW / f"{cik}-{acc}.htm"
            if get(f"https://www.sec.gov/Archives/edgar/data/{cik}/{acc.replace('-', '')}/{doc}", page, KEEP):
                out.append([cik, ticker, name, str(last), FORMS[best], day, acc, page.name])
        if i % 50 == 49:
            print(i + 1, "looked at,", len(out), "with papers", flush=True)
    (RAW / "found.json").write_text(json.dumps(out, indent=0))
    print(len(out), "with papers")


if __name__ == "__main__":
    main()
