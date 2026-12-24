"""Turn the listed-company tables into the files the browser loads, in data/public/listed/.

  price-NN    closing prices and a running split factor      one file per 64th of the companies, loaded when
  facts-NN    statement lines, every version as filed        a company from it is opened
  owners-NN   the largest managers, and insiders' trades
  metrics     twelve-month figures per company, one row per filing that changed them
  months      month-end closes for every company
  curve       the Treasury par curve, every day
  companies   the directory for the command line

Every row carries the day it became public. Nothing here is adjusted with later knowledge: prices are stored as
printed, and the split factor on a day is the product of the splits up to that day.
"""
from __future__ import annotations

import bisect
import csv
import datetime as dt
import json
import math
import multiprocessing as mp
import re
from collections import defaultdict

import polars as pl

from fetch_listed import RAW, ROOT
from listed_facts import AVERAGES, FLOWS, STOCKS, SUCCESSOR
from listed_prices import SPLITS

IN = ROOT / "data/interim/listed"
OUT = ROOT / "data/public/listed"
SHARDS = 64
D = dt.timedelta


# ---------------------------------------------------------------------- splits

def clean(r: float) -> float | None:
    """A ratio companies really use (2, 3-for-2, 1-for-15), or nothing: notes also tag odd conversion rates."""
    if r <= 0 or r == 1:
        return None
    n = r if r > 1 else 1 / r
    for m in (round(n), round(n * 2) / 2, round(n * 4) / 4, round(n * 3) / 3):
        if m >= 1.2 and abs(n / m - 1) < 0.005:
            return m
    return None


def splits(days, px, cusip, counts, stated) -> tuple[dict[int, float], int]:
    """{index of the first day at the new basis: ratio}. A jump alone is never enough: something else must say split.
    counts: [(as of, shares)] from filing covers; stated: [(filed, ratio)] from the notes."""
    out, jumps = {}, {}
    asofs = [c[0] for c in counts]
    for i in range(1, len(px)):
        if (days[i] - days[i - 1]).days > 60:
            continue
        jump = px[i - 1] / px[i]
        if not 1 / 1.15 < jump < 1.15:
            k = bisect.bisect_right(asofs, days[i - 1])
            # A cover dated days before the price moved can already count the new shares, so look two counts back.
            before = [c[1] for c in counts[max(0, k - 2):k] if (days[i] - c[0]).days < 300]
            later = [c[1] for c in counts[k:k + 2] if (c[0] - days[i]).days < 200]
            jumps[i] = (jump, before, later)

    def fits(i, n, up):
        """How far the price jump is from n, or None if it is too far or the share counts rule a split out."""
        jump, before, later = jumps[i]
        if (jump > 1) != up:
            return None
        off = abs(math.log((jump if up else 1 / jump) / n))
        if off > (0.1 if n < 3 else 0.35):
            return None
        if before and later:
            moved = [(a / b if up else b / a) for a in later for b in before]
            if max(moved) < 1 + (n - 1) * 0.35:
                return None
        return off

    # What the company says: each stated ratio is used on the one day that fits it best.
    for n in sorted({c for _, r in stated if (c := clean(r))}):
        when = [f for f, r in stated if clean(r) == n]
        while when:                                        # the same ratio again, years later, needs filings of its own
            best = min(((off, i) for i in jumps for up in (True, False) if i not in out and (off := fits(i, n, up)) is not None
                        and any(-60 <= (f - days[i]).days <= 460 for f in when)), default=None)
            if not best:
                break
            out[best[1]] = n if jumps[best[1]][0] > 1 else 1 / n
            when = [f for f in when if not -60 <= (f - days[best[1]]).days <= 1200]
    for i, (jump, before, later) in jumps.items():
        if i in out:
            continue
        up, size, best = jump > 1, max(jump, 1 / jump), None
        for a, b in ((a, b) for a in later for b in before):
            r = a / b if up else b / a                     # the count of shares moved by the same ratio
            for n in SPLITS:
                off = fits(i, n, up) if n >= 2 else None
                if off is not None and abs(math.log(r / n)) < (0.05 if up else 0.15):
                    best = min(best or (9, 0), (abs(math.log(r / n)), n))
        if best is None and not up and cusip[i] != cusip[i - 1] and size > 1.8:
            n = min(SPLITS, key=lambda n: abs(math.log(size / n)))      # a reverse split changes the security's number
            if n >= 2 and fits(i, n, up) is not None:
                best = (0, n)
        if best:
            out[i] = best[1] if up else 1 / best[1]
    odd = sum(1 for i, (jump, _, _) in jumps.items() if i not in out and max(jump, 1 / jump) > 2 and max(px[i], px[i - 1]) > 1)
    return out, odd


# --------------------------------------------------------------------- metrics

SPAN_DAYS = {"3M": 91, "6M": 182, "9M": 273}
FLOW_KEEP = ["revenue", "cogs", "gross", "rd", "ebit", "interest", "interest_paid", "pretax", "tax", "net", "cfo", "capex", "da", "dep", "amort", "sbc", "buyback", "dividends"]


def near(known: dict, day: dt.date, slack=12):
    for k in range(slack + 1):
        for s in (k, -k):
            v = known.get(day + D(s))
            if v is not None:
                return v
    return None


def twelve(known: dict[str, dict], end: dt.date):
    """Twelve months ending on `end`, from what is known: a full year, or last year plus this year so far less the same stretch last year."""
    v = near(known["12M"], end)
    if v is not None:
        return v
    for s in ("9M", "6M", "3M"):
        now = near(known[s], end)
        if now is None:
            continue
        year = near(known["12M"], end - D(SPAN_DAYS[s]), 25)
        then = near(known[s], end - D(364))
        if year is not None and then is not None:
            return year + now - then
    q = [near(known["3M"], end - D(91 * i)) for i in range(4)]
    return sum(q) if None not in q else None


def recent(known: dict[str, dict], end: dt.date):
    """Twelve months ending on `end`, or the last full year if quarters leave the line out. For small lines only."""
    v = twelve(known, end)
    if v is None:
        v = max(((p, x) for p, x in known["12M"].items() if 0 <= (end - p).days < 400), default=(None, None))[1]
    return v


def owed(points: dict[str, dict], end: dt.date, interest: float, assets: float):
    """All debt on the latest balance sheet. None when it cannot be told: a missing tag must not read as no debt."""
    day = end
    if near(points["debt_long"], end, 12) is None and near(points["debt_total"], end, 12) is None:
        # Some give the long part once a year. An old figure beats a partial one.
        day = max((p for k in ("debt_long", "debt_total") for p in points[k] if 0 <= (end - p).days < 400), default=end)
    notes = near(points["debt_notes"], end, 12) if not any(0 <= (end - p).days < 400 for k in ("debt_long", "debt_total") for p in points[k]) else None
    long, total, cur, short, now = (near(points[k], day, 12) for k in ("debt_long", "debt_total", "debt_current", "short_debt", "debt_now"))
    total = notes if total is None else total         # the last resort: only when nothing else gives the long part
    soon = now if now is not None else (cur or 0) + (short or 0) if cur is not None or short is not None else None
    # LongTermDebt normally includes the current part, so it is used only when the long part is not split out.
    debt = long + (soon or 0) if long is not None else total + (short or 0) if total is not None else soon
    if debt is None:
        return 0.0 if interest <= 0.001 * assets else None
    return None if interest > 0.3 * debt and interest > 0.005 * assets else debt      # paying far more interest than this debt could cost


def metrics(cik: int, rows: list[tuple], factor_at, lender: bool) -> list[tuple]:
    """One row per filing day: the company as it looked that day. rows: (filed, line, span, period, value, form)."""
    flows = {k: {s: {} for s in ("3M", "6M", "9M", "12M")} for k in FLOW_KEEP + ["diluted"]}
    points = {k: {} for k in list(STOCKS) + ["shares", "shares_bs"]}
    out, last, count = [], None, None
    by_day = defaultdict(list)
    for r in rows:
        by_day[r[0]].append(r)
    end = None
    for filed in sorted(by_day):
        for _, line, span, period, value, _ in by_day[filed]:
            if line in flows and span in flows[line]:
                flows[line][span][period] = value
            elif line in points and span == "AT":
                points[line][period] = value
        ends = [p for k in ("revenue", "net", "ebit", "cfo") for s in flows[k].values() for p in s]
        ends += list(points["assets"])
        if not ends:
            continue
        end = max(ends)
        if (filed - end).days > 500:
            continue
        def at(line, slack=12):
            return near(points[line], end, slack)
        f = {k: twelve(flows[k], end) for k in FLOW_KEEP}
        if f["da"] is None and f["dep"] is not None:
            f["da"] = f["dep"] + (recent(flows["amort"], end) or 0)
        # Some state no operating income. Profit before tax and interest is the same idea, except where interest is the business.
        due, before = recent(flows["interest"], end), f["ebit"]
        if before is None and not lender and f["pretax"] is not None and due is not None:
            before = f["pretax"] + due
        ebitda = before + f["da"] if before is not None and f["da"] is not None else None
        prior = twelve(flows["revenue"], end - D(364))
        cash, sti = at("cash"), at("sti")
        debt = owed(points, end, max(due or 0, recent(flows["interest_paid"], end) or 0), at("assets") or 0)
        gross = f["gross"] if f["gross"] is not None else (f["revenue"] - f["cogs"] if f["revenue"] is not None and f["cogs"] is not None else None)
        shares = max(((p, v) for p, v in points["shares"].items() if v > 0), default=None)
        if shares and shares != count:
            # A cover typed in thousands is out by 1,000. Refuse a count that neither the last good one nor the average supports.
            avg = max(((p, v) for s_ in flows["diluted"].values() for p, v in s_.items() if v > 0 and (filed - p).days < 300), default=None)
            seen = [(shares[1] / factor_at(shares[0])) / (x[1] / factor_at(x[0])) for x in (count, avg) if x]
            if seen and all(not 1 / 30 < r < 30 for r in seen):
                shares = count
            else:
                count = shares
        if shares and (filed - shares[0]).days > 200:
            shares = None
        if not shares or shares[1] <= 0:
            s = max(((p, v) for p, v in points["shares_bs"].items() if v > 0 and (filed - p).days < 330), default=None)   # some state it once a year; the third quarter is filed up to 320 days later
            d = max(((p, v) for s_ in flows["diluted"].values() for p, v in s_.items() if v > 0 and (filed - p).days < 300), default=None)
            shares = d if d and (not s or s[1] < d[1] * 0.7) else s       # one class alone would undercount
        row = (end, f["revenue"], prior, gross, f["rd"], f["ebit"], f["interest"], f["pretax"], f["tax"], f["net"], f["cfo"], f["capex"], f["da"], f["sbc"],
               f["buyback"], f["dividends"], ebitda, (cash + (sti or 0)) if cash is not None else None, debt, at("assets"), at("liabs"), at("equity"), at("current_assets"), at("current_liabs"),
               shares[1] if shares else None, shares[0] if shares else None)
        if row != last and (shares or any(v is not None for v in row[1:15])):   # a new listing has a market value before it has a full year
            out.append((cik, filed) + row)
            last = row
    return out


METRIC_COLS = ["cik", "known_since", "as_of", "revenue", "revenue_prior", "gross", "rd", "ebit", "interest", "pretax", "tax", "net", "cfo", "capex", "da", "sbc", "buyback", "dividends", "ebitda",
               "cash", "debt", "assets", "liabs", "equity", "current_assets", "current_liabs", "shares", "shares_day"]


# Splits too recent for a 10-Q to confirm, read from the company's own 8-K: (filed, ratio, filing).
RECENT = {
    2023554: [(dt.date(2026, 11, 19), 8.0, "0001628280-26-075127")],      # Sandisk
    88948: [(dt.date(2026, 11, 17), 5.0, "0001437749-26-037390")],        # Seneca Foods
}


def industries() -> pl.DataFrame:
    rows = pl.concat([pl.read_csv(f, separator="\t", quote_char=None, columns=["cik", "name", "sic", "countryba", "filed"], infer_schema=False, encoding="utf8-lossy") for f in sorted((RAW / "industry").glob("*.tsv"))])
    # The newest filing that states a code: a new holding company's first filings leave it blank.
    return rows.with_columns(pl.col("cik").cast(pl.Int64).replace(SUCCESSOR)).sort(pl.col("sic").is_not_null(), "filed").unique("cik", keep="last", maintain_order=True)


def one(job):
    cik, price, facts, lender = job
    counts, stated, seen = [], [(filed, n) for filed, n, _ in RECENT.get(cik, [])], {}
    for filed, line, span, period, value, form in facts:
        if line == "diluted" and value > 0:
            # After a split, the average share count of an old period is restated by exactly the ratio.
            old = seen.get((span, period))
            if old and (n := value / old) and not 0.75 < n < 1.3:
                m = min(SPLITS, key=lambda x: abs(math.log(max(n, 1 / n) / x)))
                if abs(math.log(max(n, 1 / n) / m)) < 0.012:
                    stated.append((filed, m))
            seen[span, period] = value
        if line == "shares" and value > 0:
            counts.append((period, value))
        elif line == "split":
            stated.append((filed, value))
    counts = sorted(dict(counts).items())
    days, px, cus = price
    sp, odd = splits(days, px, cus, counts, stated)
    factor, f = [], 1.0
    for i in range(len(px)):
        f *= sp.get(i, 1.0)
        factor.append(f)
    def factor_at(day):
        k = bisect.bisect_right(days, day) - 1
        return factor[k] if k >= 0 else 1.0
    m = metrics(cik, [x for x in facts if x[1] != "split"], factor_at, lender)
    # The share count is stated on some day; carry that day's split factor so it can be compared with any price.
    m2 = [r + (factor_at(r[-1]) if r[-1] else 1.0,) for r in m]
    return cik, factor, m2, odd, [(days[i], r) for i, r in sp.items()]


def curve() -> pl.DataFrame:
    names = {"1 Mo": 1, "1.5 Month": 1.5, "2 Mo": 2, "3 Mo": 3, "4 Mo": 4, "6 Mo": 6, "1 Yr": 12, "2 Yr": 24, "3 Yr": 36, "5 Yr": 60, "7 Yr": 84, "10 Yr": 120, "20 Yr": 240, "30 Yr": 360}
    rows = []
    for f in sorted((RAW / "curve").glob("*.csv")):
        for r in csv.DictReader(f.open()):
            day = dt.datetime.strptime(r["Date"], "%m/%d/%Y").date()
            rows += [(day, float(m), float(r[k])) for k, m in names.items() if r.get(k) not in (None, "", "N/A")]
    return pl.DataFrame(rows, schema=["known_since", "months", "yield"], orient="row").sort("known_since", "months")


# Classes that are worth more than one share of the class whose price is followed. Every other class is counted one for one.
# Berkshire: one A converts into 1,500 B. Visa: one C into 4 A; its B rate moves with litigation costs and has been near 1.55.
CLASS_RATIO = {1067983: [("Class A", 1500.0)], 1403161: [("Class C", 4.0), ("Class B", 1.55)]}


def covers(facts: pl.DataFrame, keep: pl.DataFrame) -> pl.DataFrame:
    """Share counts added up over the classes on each cover page (pipeline/listed_covers.py), as ordinary facts."""
    has = set(facts.filter(pl.col("line") == "shares")["accession"].to_list())
    form = dict(facts.select("accession", "form").unique("accession").iter_rows())
    total = defaultdict(float)
    ok = set(keep["cik"].to_list())
    pages = RAW / "covers/covers.tsv"                # absent on the very first build, which listed_covers.py needs
    for l in pages.read_text().splitlines() if pages.exists() else []:
        if l.count("\t") != 5:
            continue
        cik, acc, filed, label, day, n = l.split("\t")
        if day and int(cik) in ok and acc not in has:
            w = next((w for part, w in CLASS_RATIO.get(int(cik), []) if part.lower() in label.lower()), 1.0)
            total[int(cik), acc, dt.date.fromisoformat(filed), dt.date.fromisoformat(day)] += float(n) * w
    rows = [(cik, "shares", "AT", day, v, filed, acc, form.get(acc, "10-Q")) for (cik, acc, filed, day), v in total.items() if v > 0]
    return pl.DataFrame(rows, schema=["cik", "line", "span", "period", "value", "filed", "accession", "form"], orient="row").cast(dict(zip(facts.columns, facts.dtypes))).select(facts.columns)


SMALL = {"OF", "AND", "THE", "FOR", "IN", "DE"}
KEEP = {"INC": "Inc", "CORP": "Corp", "CO": "Co", "LTD": "Ltd", "PLC": "plc", "GROUP": "Group"}


# The SEC's list has many names in one case or the other. These words are written the way their owners write them.
OWN = {w.lower(): w for w in """JPMorgan KLA CME EOG MSCI CBRE DTE AES UMB TKO WEC IHS TE HCA AMETEK McDonald's PepsiCo CrowdStrike ServiceNow NextEra AutoZone DoorDash
    SharkNinja DexCom FirstEnergy CenterPoint MPLX IQVIA HEICO IDEXX SPDR iShares VMware McLennan ExxonMobil USA REIT ETF CRISPR CIIG FTAC FTAI SVB BOK FNB TCF TG LLC LP McKesson iRobot VanEck""".split()} | {"mcdonalds": "McDonald's"}
CALM = {"PROCTER", "GAMBLE", "EATON", "CORPORATION", "HEALTH", "ENERGY", "CARRIER", "GLOBAL", "CERNER", "DOVER", "CORP"}   # words left shouting inside a name that is otherwise written normally


def pretty(name: str) -> str:
    name = re.sub(r"\s+", " ", name.replace("\\", "/"))
    name = re.sub(r"\s*/\s*(?:[A-Za-z]{2,3}|new|Cayman(?: Islands)?|Marshall Islands|Delaware)?\s*/?\s*$", "", name).strip()
    if name == name.upper():
        name = cased(name)
    words = []
    for i, w in enumerate(name.split()):
        bare = w.strip(".,()"); own = OWN.get(bare.lower())
        if own: w = w.replace(bare, own)
        elif bare in CALM and any(c.islower() for c in name): w = w.replace(bare, KEEP.get(bare, bare.capitalize()))
        elif i and re.fullmatch(r"(?:Ii|Iii|Iv|Vi|Vii|Viii|Ix|Xi|Xii|Us|Sa|Ag|Nv|Uk)", bare): w = w.upper()
        elif not i and bare in ("Us", "Ge", "Ai"): w = w.upper()
        words.append(w)
    return " ".join(words)


def cased(name: str) -> str:
    words = []
    for i, w in enumerate(name.split()):
        bare = w.strip(".,")
        words.append(KEEP[bare] + w[len(bare):] if bare in KEEP and w.startswith(bare) else w if len(bare) <= 3 and bare not in SMALL and not re.search("[AEIOU]", bare) or "&" in w or re.search(r"\d", w)
                     else w.lower() if bare in SMALL and i else "-".join(p[:1] + p[1:].lower() for p in w.split("-")))
    return " ".join(words)


def stems(name: str) -> set[str]:
    return {w[:3] for w in re.sub(r"[^A-Z0-9 ]", " ", name.upper().replace("'", "")).split() if len(w) > 1 and w not in NOISE}


NOISE = {"INC", "CORP", "CO", "COM", "LTD", "PLC", "NEW", "THE", "CL", "HLDGS", "HOLDINGS", "GROUP", "TR", "TRUST", "ETF", "SHS", "ORD", "OF", "AND", "DE", "NV", "SA", "COMPANY", "CORPORATION", "HOLDING", "STK", "CLASS"}


def same_company(price: pl.DataFrame) -> pl.DataFrame:
    """Tickers get reused: SPCX was a fund of blank-cheque companies before it was SpaceX. A stretch under another issuer's
    security number is dropped when its name shares nothing with any name the company has filed under and another stretch's does."""
    names = defaultdict(set)
    for f in sorted((RAW / "industry").glob("*.tsv")):
        for cik, name in pl.read_csv(f, separator="\t", quote_char=None, columns=["cik", "name"], infer_schema=False, encoding="utf8-lossy").iter_rows():
            names[int(cik)] |= stems(name or "")
    for cik, name in pl.read_parquet(IN / "names.parquet").select("cik", "name").iter_rows():
        names[cik] |= stems(name or "")
    seg = price.with_columns(pl.col("cusip").str.slice(0, 6).alias("issuer")).group_by("cik", "issuer").agg(pl.col("name").unique(), pl.len(), pl.col("day").min().alias("a"), pl.col("symbol").last())
    seg = seg.with_columns(pl.Series("ok", [any(stems(n or "") & names[c] for n in ns) for c, ns in seg.select("cik", "name").iter_rows()]))
    some = seg.group_by("cik").agg(pl.col("ok").any().alias("some"))
    bad = seg.join(some, on="cik").filter((pl.col("some") & ~pl.col("ok")) | (pl.col("issuer") == "19423L"))      # the SPAC fund's name does look like "Space"
    print("stretches under someone else's name dropped:", bad.height, "closes", bad["len"].sum(), bad.sort("len", descending=True).select("symbol", "name", "a").head(25).rows())
    return price.with_columns(pl.col("cusip").str.slice(0, 6).alias("issuer")).join(bad.select("cik", "issuer"), on=["cik", "issuer"], how="anti").drop("issuer")


def main() -> None:
    price = same_company(pl.read_parquet(IN / "prices.parquet"))
    q = price.sort("cik", "day").with_columns(pl.col("price").shift(1).over("cik").alias("a"), pl.col("price").shift(-1).over("cik").alias("b"))
    spike = (((pl.col("price") / pl.col("a")).log().abs() > 0.7) & ((pl.col("price") / pl.col("b")).log().abs() > 0.7) & ((pl.col("a") / pl.col("b")).log().abs() < 0.25) & (pl.max_horizontal("a", "price") > 0.1)).fill_null(False)
    print("single-day misprints dropped:", q.filter(spike).height, "of", q.height)
    price = q.filter(~spike).drop("a", "b")

    facts = pl.read_parquet(IN / "facts.parquet")
    ok = facts.filter(pl.col("line").is_in(["revenue", "net", "assets"])).group_by("cik").agg(pl.col("filed").n_unique().alias("n")).filter(pl.col("n") >= 2)
    enough = price.group_by("cik").agg(pl.len().alias("n"), pl.col("price").max().alias("hi")).filter((pl.col("n") >= 40) & (pl.col("hi") >= 1))
    keep = ok.join(enough, on="cik", how="semi").select("cik").sort("cik")
    price, facts = price.join(keep, on="cik", how="semi").sort("cik", "day"), facts.join(keep, on="cik", how="semi")
    print("companies", keep.height, "closes", price.height, "facts", facts.height)

    pg = {k[0]: (g["day"].to_list(), g["price"].to_list(), g["cusip"].to_list()) for k, g in price.group_by(["cik"], maintain_order=True)}
    # Some filers type share counts in thousands. Nvidia has the most of any 10-K filer here, 24 billion, so more than 30 billion at over a dollar each is a slip.
    rich = price.group_by("cik").agg(pl.col("price").median().alias("mid")).filter(pl.col("mid") > 1)
    facts = facts.join(rich, on="cik", how="left").with_columns(pl.when(pl.col("line").is_in(["shares", "shares_bs", "diluted"]) & (pl.col("value") > 3e10) & pl.col("form").str.starts_with("10-") & pl.col("mid").is_not_null())
                                .then(pl.col("value") / 1000).otherwise(pl.col("value")).alias("value")).drop("mid")
    facts = pl.concat([facts, covers(facts, keep)])
    fg = {k[0]: list(zip(g["filed"].to_list(), g["line"].to_list(), g["span"].to_list(), g["period"].to_list(), g["value"].to_list(), g["form"].to_list()))
          for k, g in facts.sort("cik", "filed", "accession").group_by(["cik"], maintain_order=True)}
    lenders = set(industries().filter(pl.col("sic").str.contains(r"^6[0-4]\d\d$"))["cik"].to_list())
    factor, met, odd, found = {}, [], 0, []
    with mp.Pool(8) as pool:
        for cik, f, m, o, sp in pool.imap_unordered(one, ((c, pg[c], fg[c], c in lenders) for c in keep["cik"]), chunksize=20):
            factor[cik] = f; met += m; odd += o; found += [(cik, d, r) for d, r in sp]
    print("splits", len(found), "unexplained jumps over 2x", odd)
    pl.DataFrame(found, schema=["cik", "day", "ratio"], orient="row").sort("cik", "day").write_parquet(IN / "splits.parquet")
    price = price.with_columns(pl.Series("factor", [x for c in price["cik"].unique(maintain_order=True) for x in factor[c]]))
    m = pl.DataFrame(met, schema=METRIC_COLS + ["shares_factor"], orient="row", infer_schema_length=None)
    # A depositary share stands for some number of ordinary shares that is not in the data, so those get no market value.
    known = price.group_by("cik").agg(pl.col("name").unique().str.join(" ").alias("name"))
    foreign = facts.filter(pl.col("form").is_in(["20-F", "20-F/A"])).select("cik").unique().join(facts.filter(pl.col("form").is_in(["10-K", "10-Q"])).select("cik").unique(), on="cik", how="anti")
    ads = known.filter(pl.col("name").str.contains(r"\b(ADR|ADS|SPON\w*|DEPOSITARY|AMERICAN DEP\w*)\b|\bSPO?\s*$") |
                       # Names are cut at 30 letters, so a foreign filer counts as depositary unless its name says ordinary or common.
                       (pl.col("cik").is_in(foreign["cik"].to_list()) & ~pl.col("name").str.contains(r"\b(ORD\w*|COM|COMMON|SHS|SHARES|SHS?|CL)\b")))["cik"].to_list()
    print("depositary shares, no market value given:", len(ads))
    m = m.with_columns(pl.when(pl.col("cik").is_in(ads)).then(None).otherwise(pl.col("shares")).alias("shares"))

    # Managers' holdings cannot exceed the shares there are. Where they do, the share count is one class only or misreported.
    own = pl.read_parquet(IN / "managers.parquet").join(keep, on="cik", how="semi")
    held = own.group_by("cik", "as_of").agg(pl.col("shares").sum().alias("held")).sort("as_of")
    chk = m.filter(pl.col("shares").is_not_null()).select("cik", "known_since", "shares", "shares_factor", "shares_day").sort("known_since").join_asof(
        held.with_columns(pl.col("as_of").alias("held_day")).sort("as_of"), left_on="known_since", right_on="as_of", by="cik", check_sortedness=False)
    fac = price.select("cik", "day", "factor").sort("day")
    chk = chk.drop_nulls("held").sort("held_day").join_asof(fac.rename({"factor": "held_factor"}), left_on="held_day", right_on="day", by="cik", check_sortedness=False)
    bad = chk.filter(pl.col("held") / pl.col("held_factor") > 1.3 * pl.col("shares") / pl.col("shares_factor"))
    badc = bad["cik"].unique()
    print("companies whose managers hold more than the stated shares:", len(badc), badc.to_list()[:12])
    m = m.join(bad.select("cik", "known_since", pl.lit(True).alias("bad")), on=["cik", "known_since"], how="left").with_columns(
        pl.when(pl.col("bad")).then(None).otherwise(pl.col("shares")).alias("shares")).drop("bad")
    m.write_parquet(IN / "metrics.parquet")
    price.write_parquet(IN / "closes.parquet")
    own.write_parquet(IN / "own.parquet")
    export(price, facts, m, own, keep)


def put(df: pl.DataFrame, name: str) -> int:
    f = OUT / f"{name}.parquet"
    df.write_parquet(f, compression="zstd", compression_level=19, row_group_size=1 << 20, statistics=False)
    return f.stat().st_size


def export(price, facts, m, own, keep) -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    for name in ("price", "facts", "owners", "metric"):              # only what is written below: other scripts keep their files here too
        for old in OUT.glob(f"{name}-*.parquet"):
            old.unlink()
    i32 = pl.col("cik").cast(pl.Int32)
    size = defaultdict(int)
    ins = pl.read_parquet(IN / "insiders.parquet").join(keep, on="cik", how="semi")
    price = price.select(i32, pl.col("day").alias("known_since"), pl.col("price").cast(pl.Float32).alias("close"), pl.col("factor").cast(pl.Float32), "symbol")
    facts = facts.filter(pl.col("line") != "split").select(i32, "line", "span", pl.col("period").alias("as_of"), pl.col("filed").alias("known_since"), "value", "accession", "form")
    owners = pl.concat([
        own.select(i32, pl.lit("manager").alias("role"), pl.lit("H").alias("side"), "holder", "as_of", "known_since", pl.col("shares").cast(pl.Float64), pl.col("value").cast(pl.Float64), "accession", pl.col("manager").cast(pl.Int32).alias("filer")),
        ins.select(i32, "role", "side", "holder", "as_of", "known_since", pl.col("shares").cast(pl.Float64), pl.col("value").cast(pl.Float64), "accession", i32.alias("filer"))])
    for k in range(SHARDS):
        here = pl.col("cik") % SHARDS == k
        size["price"] += put(price.filter(here).sort("cik", "known_since"), f"price-{k:02}")
        size["facts"] += put(facts.filter(here).sort("cik", "line", "span", "as_of", "known_since", "accession"), f"facts-{k:02}")
        size["owners"] += put(owners.filter(here).sort("cik", "side", "as_of", "known_since", "holder", "value"), f"owners-{k:02}")
    floats = [c for c in m.columns if m[c].dtype == pl.Float64]
    figures = m.with_columns(pl.col(floats).round_sig_figs(5).cast(pl.Float32), i32).sort("cik", "known_since")
    size["metrics"] = put(figures, "metrics")
    for k in range(SHARDS):                              # the same rows again, so one company's page need not fetch them all
        size["metric shards"] += put(figures.filter(pl.col("cik") % SHARDS == k), f"metric-{k:02}")
    months = price.sort("cik", "known_since").group_by("cik", pl.col("known_since").dt.truncate("1mo").alias("m"), maintain_order=True).last().drop("m", "symbol")
    size["months"] = put(months.sort("cik", "known_since"), "months")
    size["curve"] = put(curve(), "curve")

    sic = industries()
    names = pl.read_parquet(IN / "names.parquet")
    last = price.group_by("cik").agg(pl.col("known_since").min().alias("first"), pl.col("known_since").max().alias("last"), pl.col("symbol").sort_by("known_since").last(), pl.col("symbol").unique().alias("all"), (pl.col("close")).sort_by("known_since").last(), pl.col("factor").sort_by("known_since").last()).with_columns(pl.col("cik").cast(pl.Int64))
    cap = m.filter(pl.col("shares").is_not_null()).sort("known_since").unique("cik", keep="last").select("cik", "shares", "shares_factor")
    seen = facts.group_by("cik").agg(pl.col("known_since").min().alias("filed")).with_columns(pl.col("cik").cast(pl.Int64))
    d = keep.join(last, on="cik").join(names, on="cik", how="left").join(sic.select("cik", "sic", "countryba"), on="cik", how="left").join(cap, on="cik", how="left").join(seen, on="cik")
    d = d.with_columns((pl.col("close") * pl.col("shares") * pl.col("factor") / pl.col("shares_factor")).fill_null(0).alias("cap")).sort("cap", "cik", descending=[True, False])
    rows = [[r["cik"], r["symbol"], pretty(r["name"] or r["symbol"]), int(r["sic"]) if (r["sic"] or "").isdigit() else 0, r["countryba"] or "", min(r["first"], r["filed"]).isoformat(), r["last"].isoformat(),
             float(f"{r['cap']:.3g}"), sorted(set(r["all"]) - {r["symbol"]})] for r in d.iter_rows(named=True)]
    (OUT / "companies.json").write_text(json.dumps({"columns": ["cik", "ticker", "name", "sic", "country", "first", "last", "size", "former"], "rows": rows}, separators=(",", ":")))
    size["companies"] = (OUT / "companies.json").stat().st_size
    print({k: f"{v / 1e6:.1f} MB" for k, v in size.items()}, "total", round(sum(size.values()) / 1e6, 1), "metrics rows", m.height, "months", months.height)
    big = m.sort("known_since").unique("cik", keep="last").filter(pl.col("shares").is_null() & (pl.col("known_since") > pl.date(2026, 6, 1))).join(names, on="cik").sort("revenue", descending=True, nulls_last=True)
    print("large companies without a market value:", big.height, big["name"].head(40).to_list())


if __name__ == "__main__":
    main()
