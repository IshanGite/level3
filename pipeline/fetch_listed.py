"""Download the official files behind the listed-company screens. All of them are free public records.

  companyfacts   every figure companies tagged in 10-K and 10-Q filings, with the day each was filed
  ftd            SEC fails-to-deliver files: they print each stock's previous closing price
  form345        insider trades, and which ticker each company used at the time
  form13f        what large investment managers hold
  volume         shares traded per stock and day, from the SEC's market structure files
  curve          US Treasury par yields, one file per year
  industry       each company's industry code, read out of the quarterly statement data sets

Needs SEC_USER_AGENT in the environment (SEC asks for a contact). Files already on disk are skipped.
"""
import datetime as dt
import io
import os
import pathlib
import re
import sys
import time
import urllib.error
import urllib.request
import zipfile

ROOT = pathlib.Path(__file__).resolve().parents[1]
RAW = ROOT / "data/raw/listed"
SEC = "https://www.sec.gov"
PAGES = SEC + "/data-research/sec-markets-data/"
FIRST_YEAR = 2019
LAST_13F = 8          # quarters of holdings to keep
LAST_VOLUME = 9       # quarters of trading volume to keep


def fetch(url: str, dest: pathlib.Path) -> pathlib.Path:
    if dest.exists():
        return dest
    ua = os.environ.get("SEC_USER_AGENT")
    if not ua:
        sys.exit("set SEC_USER_AGENT first")
    # The contact goes to the SEC only; Treasury gets a generic name.
    agent = ua if url.startswith(("https://www.sec.gov/", "https://data.sec.gov/")) else "Mozilla/5.0 (level3 data build)"
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_name(dest.name + ".part")
    for attempt in range(5):
        time.sleep(0.2 + 2 ** attempt - 1)
        try:
            req = urllib.request.Request(url, headers={"User-Agent": agent, "Accept-Encoding": "identity"})
            with urllib.request.urlopen(req, timeout=120) as r, open(tmp, "wb") as f:
                size = int(r.headers.get("Content-Length") or 0)
                while chunk := r.read(1 << 20):
                    f.write(chunk)
            if size and tmp.stat().st_size != size:
                raise OSError(f"short read {tmp.stat().st_size} of {size}")
            tmp.rename(dest)
            return dest
        except (urllib.error.URLError, OSError) as e:
            print("retry", url, e, flush=True)
    raise RuntimeError(f"failed: {url}")


def links(page: str, pattern: str) -> list[str]:
    html = fetch(PAGES + page, RAW / f"index-{page}.html").read_text(errors="replace")
    return list(dict.fromkeys(re.findall(rf'href="([^"]*{pattern}[^"]*\.zip)"', html)))


class Remote(io.RawIOBase):
    """A file on the SEC's server read piece by piece, so one small member of a large zip costs little."""
    def __init__(self, url: str):
        self.url, self.at = url, 0
        with self.ask("bytes=0-0") as r:
            self.size = int(r.headers["Content-Range"].rsplit("/", 1)[1])

    def ask(self, span: str):
        time.sleep(0.2)
        return urllib.request.urlopen(urllib.request.Request(self.url, headers={"User-Agent": os.environ["SEC_USER_AGENT"], "Range": span}), timeout=120)

    def seekable(self): return True
    def readable(self): return True
    def tell(self): return self.at

    def seek(self, n, whence=0):
        self.at = n + (0, self.at, self.size)[whence]
        return self.at

    def readinto(self, b):
        n = min(len(b), self.size - self.at)
        if n <= 0:
            return 0
        with self.ask(f"bytes={self.at}-{self.at + n - 1}") as r:
            data = r.read()
        b[:len(data)] = data
        self.at += len(data)
        return len(data)


def industries() -> None:
    html = fetch(PAGES + "financial-statement-data-sets", RAW / "index-statements.html").read_text(errors="replace")
    for u in dict.fromkeys(re.findall(r'href="([^"]*/20(?:19|2\d)q[1-4][^"/]*\.zip)"', html)):
        dest = RAW / "industry" / (u.rsplit("/", 1)[1][:6] + ".tsv")
        if not dest.exists():
            dest.parent.mkdir(exist_ok=True)
            with zipfile.ZipFile(io.BufferedReader(Remote(SEC + u), 1 << 20)) as z:
                dest.write_bytes(z.read("sub.txt"))
    print("industry", len(list((RAW / "industry").glob("*.tsv"))), flush=True)


def main() -> None:
    fetch(SEC + "/files/company_tickers.json", RAW / "company_tickers.json")
    for y in range(FIRST_YEAR, dt.date.today().year + 1):
        fetch("https://home.treasury.gov/resource-center/data-chart-center/interest-rates/daily-treasury-rates.csv/"
              f"{y}/all?type=daily_treasury_yield_curve&field_tdr_date_value={y}&page&_format=csv", RAW / f"curve/{y}.csv")
    for kind, page, pattern in [("ftd", "fails-deliver-data", "cnsfails"), ("form345", "insider-transactions-data-sets", "form345")]:
        got = [u for u in links(page, pattern) if int(re.search(r"(20\d\d)(?=\d\d[ab]|q\d)", u.rsplit("/", 1)[1]).group(1)) >= FIRST_YEAR]
        for u in got:
            fetch(SEC + u, RAW / kind / u.rsplit("/", 1)[1])
        print(kind, len(got), flush=True)
    for u in links("form-13f-data-sets", "form13f")[:LAST_13F]:
        fetch(SEC + u, RAW / "form13f" / u.rsplit("/", 1)[1])
    print("form13f done", flush=True)
    y, q = dt.date.today().year, (dt.date.today().month - 1) // 3        # the last quarter that has ended; 0 is last year's fourth
    for back in range(LAST_VOLUME):
        n = y * 4 + q - 1 - back
        name = f"{n // 4}_q{n % 4 + 1}.zip"
        fetch(SEC + "/files/opa/data/market-structure/metrics-individual-security/individual_security_" + name, RAW / "volume" / name)
    print("volume done", flush=True)
    industries()
    fetch(SEC + "/Archives/edgar/daily-index/xbrl/companyfacts.zip", RAW / "companyfacts.zip")
    print("all done", flush=True)


if __name__ == "__main__":
    main()
