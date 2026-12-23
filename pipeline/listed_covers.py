"""Share counts by class, from the cover pages of companies whose bulk data has none.

SEC's bulk file leaves out any figure split by class of stock, so Visa, Hershey and Berkshire appear to have no shares.
Each filing's own cover page (R1.htm) lists them class by class. Writes data/interim/listed/covers.parquet.
Needs SEC_USER_AGENT. Pages are kept only as the lines used. Run after listed_build.py, then run listed_build.py again.
"""
import concurrent.futures as cf
import datetime as dt
import html
import os
import pathlib
import re
import threading
import time
import urllib.error
import urllib.request

import polars as pl

ROOT = pathlib.Path(__file__).resolve().parents[1]
IN, RAW = ROOT / "data/interim/listed", ROOT / "data/raw/listed/covers"
LOCK, NEXT = threading.Lock(), [0.0]


def get(url: str) -> str | None:
    for attempt in range(5):
        with LOCK:                                                  # SEC allows ten requests a second; this keeps to eight
            wait = NEXT[0] - time.monotonic()
            NEXT[0] = max(NEXT[0], time.monotonic()) + 0.125
        time.sleep(max(0, wait))
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": os.environ["SEC_USER_AGENT"]}), timeout=40) as r:
                return r.read().decode("utf8", "replace")
        except urllib.error.HTTPError as e:
            if e.code in (403, 404):
                return None
            time.sleep(2 ** attempt)
        except OSError:
            time.sleep(2 ** attempt)
    return None


def parse(page: str) -> list[tuple[str, str, float]]:
    """(class, as of, shares) for each class of stock on a cover page."""
    table = page.split("</table>")[0]
    rows = [[html.unescape(re.sub(r"<[^>]+>", "", c)).strip() for c in re.findall(r"(?s)<t[hd][^>]*>(.*?)</t[hd]>", r)] for r in re.findall(r"(?s)<tr[^>]*>(.*?)</tr>", table)]
    days = [d for r in rows[:2] for d in re.findall(r"[A-Z][a-z]{2}\. \d{2}, \d{4}", " ".join(r))]
    out, label, before = [], "", ""
    for r in rows:
        if not r:
            continue
        if "[Line Items]" in r[0]:
            label = before
        elif r[0].startswith("Entity Common Stock, Shares Outstanding"):
            for i, v in enumerate(r[1:]):
                if re.fullmatch(r"[\d,.]+", v):
                    day = days[i] if i < len(days) else ""
                    out.append((label, dt.datetime.strptime(day, "%b. %d, %Y").date().isoformat() if day else "", float(v.replace(",", ""))))
        before = r[0]
    return out


def main() -> None:
    RAW.mkdir(parents=True, exist_ok=True)
    m = pl.read_parquet(IN / "metrics.parquet")
    lacking = m.group_by("cik").agg(pl.col("shares").is_null().mean().alias("n")).filter(pl.col("n") > 0.3)["cik"].to_list()
    todo = pl.read_parquet(IN / "facts.parquet", columns=["cik", "accession", "form", "filed"]).filter(pl.col("form").is_in(["10-K", "10-Q"]) & pl.col("cik").is_in(lacking)).unique("accession").sort("cik", "filed")
    kept = RAW / "covers.tsv"
    done = {l.split("\t")[1] for l in kept.read_text().splitlines()} if kept.exists() else set()
    jobs = [r for r in todo.iter_rows(named=True) if r["accession"] not in done]
    print("companies", len(lacking), "covers to read", len(jobs), flush=True)

    def read(r):
        page = get(f"https://www.sec.gov/Archives/edgar/data/{r['cik']}/{r['accession'].replace('-', '')}/R1.htm")
        return r, parse(page) if page else []

    with cf.ThreadPoolExecutor(24) as pool, kept.open("a") as f:
        for n, (r, found) in enumerate(pool.map(read, jobs), 1):
            for label, day, shares in found or [("", "", 0.0)]:
                f.write(f"{r['cik']}\t{r['accession']}\t{r['filed']}\t{label}\t{day}\t{shares:.0f}\n")
            if n % 500 == 0:
                print(n, flush=True)
    print("done", flush=True)


if __name__ == "__main__":
    main()
