"""Real buyouts, read out of their own merger papers and checked against the market.

    python pipeline/buyout_deals.py            writes data/public/listed/deal.parquet

fetch_deals.py saved a merger proxy (or the target's reply to a tender offer) for each company that left the market at a
pinned price. From each paper this takes the cash price per share, the buyer, and the equity and debt promised to pay for it.
Nothing is trusted on its own: a price counts only if the share really traded within 3% of it at the end, and a financing
figure only if equity and debt together come to the bill. What fails is left empty, never guessed.
"""
import collections
import datetime
import html
import json
import math
import pathlib
import re

import duckdb

ROOT = pathlib.Path(__file__).resolve().parents[1]
L, RAW = ROOT / "data/public/listed", ROOT / "data/raw/deals"
FUNDS = """Thoma Bravo|Vista Equity|Silver Lake|Blackstone|KKR|Kohlberg Kravis|Apollo|Advent International|Permira|Hellman & Friedman|Francisco Partners|TPG|Bain Capital|Carlyle|
Clayton, Dubilier|Clearlake|EQT|Brookfield|Stone Point|Warburg Pincus|Platinum Equity|Sycamore|GTCR|Veritas Capital|Symphony Technology|STG Partners|Roark|One Rock|American Securities|Leonard Green|
Cerberus|Golden Gate|BC Partners|CVC|Cinven|Evergreen Coast|Elliott Investment|Siris|Marlin Equity|Centerbridge|Stonepeak|Global Infrastructure Partners|KPS|Atlas Holdings|New Mountain|Patient Square|
3G Capital|Nordic Capital|HGGC|TA Associates|Turn/River|Madison Dearborn|Charlesbank|Berkshire Partners|Investindustrial|Butterfly|PSG|Genstar|H.I.G.|Lone Star|L Catterton|Arsenal|Insight Partners|
Haveli|Bansk|ArcLight|I Squared|KSL|Starwood|Insight Venture|ZMC|Altaris|Ares|Oaktree|Fortress|AEA Investors|Wynnchurch|MidOcean|Kelso|Court Square|Lindsay Goldberg|Trive|Gores|American Industrial Partners|
K1 Investment|Accel-KKR|Great Hill|Summit Partners|Searchlight|Digital Colony|DigitalBridge|Colony Capital|EQT Infrastructure|Macquarie|Antin|Onex|Pamplona|Webster Equity|Frazier Healthcare|Consonance|Novacap|Triton|
Bridgepoint|Apax|Oak Hill|Crestview|Jordan Company|Tailwater|Quantum|EnCap|Riverstone|First Reserve|ArchiMed|Rubicon Technology|Sumeru|JMI|Battery Ventures|General Atlantic|Jana|Snow Phipps|Audax|Harvest Partners|
Aquiline|Reverence|Lightyear|Flexpoint|Parthenon|Corsair|Lovell Minnick|Aurora Capital|Odyssey|Vestar|Brynwood|Sun Capital|Tower Three|Regent|Hudson Executive|Koch Equity|Littlejohn|Monomoy|OpenGate|SK Capital|
Wind Point|Arlington Capital|AE Industrial|Liberty Hall|Greenbriar|Tiger Infrastructure|InfraBridge|Montagu|Astorg|PAI Partners|Ardian|Hg |HgCapital|IK Partners|Livingbridge|Partners Group|PIF|Public Investment Fund"""
FUND = re.compile("|".join(re.escape(f.strip()) for f in FUNDS.replace("\n", "").split("|")).replace(r"Hg\ ", r"\bHg "))
MONEY = r"\$\s?([\d,]+(?:\.\d+)?)\s?(million|billion)?"


def words(path: pathlib.Path) -> str:
    s = path.read_text("utf8", "ignore")
    s = re.sub(r"<(script|style|ix:header).*?</\1>", " ", s, flags=re.S | re.I)
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", s)))


def dollars(num: str, unit: str | None) -> float:
    return float(num.replace(",", "")) * {"million": 1e6, "billion": 1e9, None: 1}[unit]


def offers(t: str) -> collections.Counter:
    found = [m[1] for p in (r"\$\s?(\d[\d,]*\.?\d*)(?: per [Ss]hare)?,? (?:net )?(?:to [^.$]{0,40})?in cash", r"cash[^.$]{0,60}\$\s?(\d[\d,]*\.?\d*) per") for m in re.finditer(p, t)]
    return collections.Counter(float(f.replace(",", "").rstrip(".")) for f in found)


def commitments(t: str) -> tuple[float | None, float | None]:
    """The largest equity and debt promises stated, each read in the sentence that makes the promise."""
    equity, debt = [], []
    for s in re.split(r"(?<=[a-z\)])\. (?=[A-Z])", t):
        if len(s) > 1500 or "$" not in s:
            continue
        sums = [dollars(a, b or None) for a, b in re.findall(MONEY, s)]
        sums = [x for x in sums if x >= 2e7]
        if not sums or re.search(r"termination fee|limited guarant", s, re.I):
            continue
        if re.search(r"equity (?:commitment|financing|contribution)", s, re.I) and re.search(r"commit|purchase|contribut|fund", s, re.I) and not re.search(r"debt (?:commitment|financing)", s, re.I):
            equity.append(max(sums))
        elif re.search(r"debt (?:commitment|financing)|term loan|credit facilit", s, re.I) and re.search(r"commit(?:ted|ment)|provide|obtain|arrange", s, re.I) and re.search(r"[Pp]arent|[Mm]erger|[Pp]urchaser|[Bb]uyer", s) and "equity" not in s.lower():
            debt.append(max(sums))
    pick = lambda v: collections.Counter(v).most_common(1)[0][0] if v else None
    return pick(equity), pick(debt)


DAY = r"((?:January|February|March|April|May|June|July|August|September|October|November|December) \d{1,2}, 20\d\d)"


def eves(t: str, filed: str) -> datetime.date | None:
    """The last trading day before the news, as the paper dates it most often."""
    last = r"(?:last|final) (?:full |completed )?trading day (?:immediately )?(?:before|prior to|preceding)"
    found = [m[1] for p in (DAY + r"[^.$]{0,60}" + last, last + r"[^.$]{0,160}?\(" + DAY) for m in re.finditer(p, t)]
    days = [datetime.datetime.strptime(d, "%B %d, %Y").date() for d in found]
    days = [d for d in days if 5 < (datetime.date.fromisoformat(filed) - d).days < 500]
    return collections.Counter(days).most_common(1)[0][0] if days else None


SAME = {"Kohlberg Kravis": "KKR", "Insight Venture": "Insight Partners", "Clayton, Dubilier": "Clayton, Dubilier & Rice", "Digital Colony": "DigitalBridge", "Evergreen Coast": "Elliott Investment"}
# Two papers where a fund that already owned shares is named more often than the buyer, settled by reading them.
READ = {1664998: "Vista Equity", 1651052: "Clayton, Dubilier & Rice and Stone Point"}


def buyer(t: str) -> tuple[str | None, bool]:
    """The fund behind the buyer. It must be named in a sentence about the buyer's own company ("Parent is controlled by ...")
    and at least three times beside words of control or an equity promise; sellers and lenders fail the first test."""
    near, subject = collections.Counter(), collections.Counter()
    named = lambda text: {SAME.get(f[0].strip(), f[0].strip()) for f in FUND.finditer(text)}
    for m in re.finditer(r"(?:affiliate[sd]? (?:of|with)|controlled by|managed by|advised by|owned by|sponsored by|formed by|equity commitment letters?)", t):
        if re.search(r"Parent|Purchaser|Buyer|Merger Sub|equity commitment|Guarantor|investment fund|private equity", t[max(0, m.start() - 160) : m.end() + 160]):
            near.update(named(t[m.start() : m.end() + 160]))
    for m in re.finditer(r"\b(?:Parent|Purchaser|Buyer|Merger Sub|Holdings|Topco)\b[^.;]{0,120}?\b(?:is|are|was|were|be)\b[^.;]{0,120}?(?:affiliate[sd]?|controlled|managed|advised|owned|sponsored|formed)[^.;]{0,20}?(?:of|by|with)([^.;]{0,140})", t):
        subject.update(named(m[1]))
    funds = [f for f, n in subject.most_common() if near[f] >= 3]
    if not funds or len(re.findall(r"equity commitment", t, re.I)) < 3:
        return None, False
    lead = funds[0]
    return " and ".join([lead] + [f for f in funds[1:] if 2 * subject[f] >= subject[lead] and 2 * near[f] >= near[lead]][:1]), True


def main() -> None:
    con = duckdb.connect()
    con.execute(f"CREATE TABLE px AS SELECT cik, known_since AS day, close, factor FROM '{L}/price-*.parquet'")
    con.execute(f"CREATE TABLE m AS SELECT cik, known_since, shares, shares_factor, debt, cash, ebitda, revenue FROM '{L}/metrics.parquet'")
    out, why = [], collections.Counter()
    for cik, ticker, name, last, form, filed, acc, page in json.loads((RAW / "found.json").read_text()):
        t = words(RAW / page)
        px = con.execute("SELECT day, close FROM px WHERE cik = ? ORDER BY day", [cik]).fetchall()
        end = px[-1][1]
        near = [(n, p) for p, n in offers(t).items() if abs(math.log(p / end)) < 0.03] if end > 0 else []
        if not near:
            why["no cash price that matches the market"] += 1
            continue
        price = max(near)[1]
        # The day before the news: the paper names it. Where it does not, it is the day before the jump to the offer.
        year = [(d, c) for d, c in px if (px[-1][0] - d).days < 700 and str(d) < filed]
        eve = was = None
        if told := eves(t, filed):
            seen = [(d, c) for d, c in year if 0 <= (told - d).days <= 6]
            if seen:
                eve, was = told, seen[-1][1]
        else:
            jumps = [i for i, (d, c) in enumerate(year[:-1]) if math.log(year[i + 1][1] / c) > 0.04 and year[i + 1][1] > 0.93 * price and (year[i + 1][0] - d).days <= 6]
            if jumps:
                eve, was = year[max(jumps, key=lambda k: math.log(year[k + 1][1] / year[k][1]))]
        if not eve:
            why["no price just before the news"] += 1
            continue
        if not -0.35 < math.log(price / was) < 1.5:
            why["premium out of range"] += 1
            continue
        sponsor, private = buyer(t)
        if cik in READ:
            sponsor, private = READ[cik], True
        shares = con.execute("SELECT shares, debt, cash, ebitda, revenue FROM m WHERE cik = ? AND known_since <= ? ORDER BY known_since DESC, shares IS NULL LIMIT 1", [cik, eve]).fetchone()
        equity, debt = commitments(t) if private else (None, None)
        bill = price * shares[0] + (shares[1] or 0) if shares and shares[0] else None
        # Shown only when the two promises together pay the bill, fees included. One alone could be a misreading.
        if not (bill and equity and debt and 0.85 < (equity + debt) / bill < 1.3):
            equity = debt = None
        out.append((cik, ticker, name, eve, filed, was, price, sponsor, equity, debt, form, acc, bill, *(shares[3:] if shares else (None, None))))
    con.execute("""CREATE TABLE deal (cik INTEGER, ticker VARCHAR, name VARCHAR, eve DATE, known_since DATE, was FLOAT, offer FLOAT, buyer VARCHAR, equity DOUBLE, debt DOUBLE,
                   form VARCHAR, accession VARCHAR, bill DOUBLE, ebitda FLOAT, revenue FLOAT)""")
    con.executemany("INSERT INTO deal VALUES (" + ", ".join("?" * 15) + ")", out)
    con.execute(f"COPY (SELECT * FROM deal ORDER BY known_since, cik) TO '{L}/deal.parquet' (FORMAT parquet, COMPRESSION zstd)")
    print(len(out), "deals;", dict(why))
    print(con.sql("""SELECT count(*) n, count(buyer) funds, count(equity) equity, count(debt) debt, count(*) FILTER (equity > 0 AND debt > 0) AS pair,
                     round(median(offer / was - 1), 3) premium, round(median(offer / was - 1) FILTER (buyer IS NOT NULL), 3) fund_premium FROM deal"""))


if __name__ == "__main__":
    main()
