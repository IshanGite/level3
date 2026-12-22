"""Download the SEC figures behind the bank screen.

Universe: every filer that tagged held-to-maturity unrealised losses
(HeldToMaturitySecuritiesAccumulatedUnrecognizedHoldingLoss) in any SEC
"frame" from 2021 Q1 to 2026 Q3. For each one we fetch the full history of a
few tags with the companyconcept API, which keeps every filing's version of a
figure together with the date it was filed. That date is what the clock uses.

Needs SEC_USER_AGENT in the environment (SEC asks for a contact). Re-running
skips files already on disk, so the raw folder is the cache.
"""
import json, os, pathlib, sys, threading, time, urllib.request, urllib.error
from concurrent.futures import ThreadPoolExecutor

ROOT = pathlib.Path(__file__).resolve().parents[1]
RAW = ROOT / "data/raw/sec"
TAGS = [
    "HeldToMaturitySecuritiesAccumulatedUnrecognizedHoldingLoss",
    "HeldToMaturitySecurities",            # amortised cost
    "HeldToMaturitySecuritiesFairValue",
    "StockholdersEquity",
    "StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest",
    "Deposits",
    "Assets",
]
QUARTERS = [f"CY{y}Q{q}I" for y in range(2021, 2027) for q in range(1, 5)][:-1]


_lock = threading.Lock()
_last = [0.0]


def _pace(gap: float = 0.15) -> None:
    """At most one request start every `gap` seconds across all threads (SEC allows 10 a second)."""
    with _lock:
        wait = _last[0] + gap - time.monotonic()
        if wait > 0:
            time.sleep(wait)
        _last[0] = time.monotonic()


def get(url: str, dest: pathlib.Path) -> bool:
    if dest.exists():
        return dest.stat().st_size > 0
    ua = os.environ.get("SEC_USER_AGENT")
    if not ua:
        sys.exit("set SEC_USER_AGENT first")
    req = urllib.request.Request(url, headers={"User-Agent": ua, "Accept-Encoding": "identity"})
    for attempt in range(4):
        _pace()
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                body = r.read()
            tmp = dest.with_suffix(".part")
            tmp.write_bytes(body)
            tmp.rename(dest)  # never leave a half-written file that a re-run would trust
            return True
        except urllib.error.HTTPError as e:
            if e.code == 404:
                dest.write_bytes(b"")  # tag never used by this filer
                return False
            time.sleep(2 ** attempt)
    raise RuntimeError(f"failed: {url}")


def universe() -> list[int]:
    ciks = set()
    for q in QUARTERS:
        f = RAW / "frames" / f"HTM.{q}.json"
        get(f"https://data.sec.gov/api/xbrl/frames/us-gaap/{TAGS[0]}/USD/{q}.json", f)
        ciks |= {x["cik"] for x in json.loads(f.read_text())["data"]}
    return sorted(ciks)


def main() -> None:
    ciks = universe()
    print(len(ciks), "filers")
    jobs = [(f"https://data.sec.gov/api/xbrl/companyconcept/CIK{cik:010d}/us-gaap/{tag}.json",
             RAW / "concepts" / f"{cik}.{tag}.json") for cik in ciks for tag in TAGS]
    with ThreadPoolExecutor(4) as ex:
        for i, _ in enumerate(ex.map(lambda j: get(*j), jobs)):
            if i % 300 == 0:
                print(i, "of", len(jobs), flush=True)


if __name__ == "__main__":
    main()
