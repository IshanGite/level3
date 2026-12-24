"""Every readable loan portfolio of every lending fund, beside the balance sheet in the same filing.

SHOCK needs whole portfolios fund by fund. The loan claims cannot supply them: those pool a firm's funds and keep
only borrowers that several firms share. This reads the fund-level schedules instead.

A fund's quarter is kept only if the borrowers we could name add up to its published total assets, within limits.
A schedule whose names cannot be read is left out and counted, never guessed.

    data/public/listed/lender.parquet    one row per fund and quarter: assets, liabilities, debt, and which figure debt came from.
                                         Funds left out are here too, with kept = false, so the screen can say who is missing
    data/public/listed/position.parquet  one row per fund, quarter and borrower: fair value
"""
import json
import re
import sys
import zipfile

import polars as pl

from claims import ROOT, TRAPDOOR, tidy

OUT = ROOT / "data/public/listed"
FACTS = ROOT / "data/raw/listed/companyfacts.zip"
RATIO = "InvestmentCompanySeniorSecurityIndebtednessAssetCoverageRatio"
DEBT = ["LongTermDebt", "DebtInstrumentCarryingAmount", "LineOfCredit", "SecuredDebt"]
LOW, HIGH = 0.80, 1.05
# Subtotals, column headings, cash and government bills that the schedule parser reads as borrowers. A search for the
# worst case goes straight to such a row, because it is the largest "loan" a fund has, so these rules are strict.
NOT_A_BORROWER = (r"^(net assets|liabilities.*|total.*|cash.*|other.*|unfunded.*|derivatives?.*)$|\btotal investments\b|net asset value at fair value"
                  r"|\bmember$|money market|treasury (bill|obligation|fund|portfolio|note)|government (fund|portfolio|obligation)"
                  r"|^(portfolio )?(debt|equity|warrant) (securities|investments)\b|^(first|second|1st|2nd) lien\b|^senior secured\b|^unsecured\b|^subordinated\b|^preferred (stock|equity)\b|^common (stock|equity)\b")
GENERIC = set("""investment investments nvestments portfolio company companies non control controlled affiliate affiliated affiliates total net asset assets value
    at fair in of the and debt equity lien first second 1st 2nd senior secured unsecured subordinated common preferred stock stocks loan loans credit fund funds
    partnership interest interests security securities other joint venture units unit shares warrant warrants note notes bond bonds corporate term backed private
    foreign domestic short long i ii iii iv""".split())
PLACE = re.compile(r"\b(united states|united kingdom|canada|germany|france|netherlands|australia|ireland|luxembourg|sweden|spain|italy|israel|india|europe|north america|cayman islands|bermuda|switzerland|singapore|japan|belgium|denmark|norway|finland|new zealand)\b")
# The industry names funds file under, as the parser writes them (no "and", no punctuation).
INDUSTRY = set("""energy|energy equipment services|oil gas consumable fuels|oil gas|materials|chemicals|construction materials|containers packaging|metals mining|paper forest products|capital goods|aerospace defense|building products
    |construction engineering|electrical equipment|industrial conglomerates|machinery|trading companies distributors|commercial professional services
    |commercial services supplies|professional services|transportation|transportation infrastructure|air freight logistics|airlines|marine|road rail|automobiles components|automobiles
    |auto components|automotive|consumer durables apparel|household durables|leisure products|textiles apparel luxury goods|consumer services|diversified consumer services|hotels restaurants leisure
    |media entertainment|media|entertainment|interactive media services|consumer discretionary distribution retail|consumer staples distribution retail|retailing|specialty retail|distributors|distribution
    |food staples retailing|food beverage tobacco|food beverage|food products|beverages|household personal products|household products|personal products|health care equipment services|health care equipment supplies
    |health care providers services|health care technology|healthcare|health care|healthcare pharmaceuticals|pharmaceuticals biotechnology life sciences|pharmaceuticals|biotechnology|life sciences tools services
    |banks|banking|financial services|diversified financials|diversified financial services|consumer finance|capital markets|financials|insurance|insurance services|software services|software|it services|application software
    |technology hardware equipment|electronic equipment instruments components|high tech industries|semiconductors semiconductor equipment|telecommunication services|telecommunications|communications equipment
    |wireless telecommunication services|utilities|electric utilities|independent power renewable electricity producers|gas utilities|water utilities|real estate|real estate management development|equity real estate investment trusts
    |business services|services business|services consumer|environmental industries|asset backed finance|private asset backed investment|internet software services|hospitality|multifamily|industrial|office|retail|education|manufacturing""".replace("\n    ", "").split("|"))
SECURITY = re.compile(r"( (class|series) \w{1,2}( \d)?)?( (term|secured|unsecured|subordinated|line credit) (debt|loan)| line credit| (common|preferred|ordinary|equity|partnership|membership|llc|lp|voting|profits)( equity)? (stock|stocks|shares|units?|interests?)"
                      r"| (common|preferred) equity( units?)?| (fixed |floating )?(rate|corporate) bond| (first|second|1st|2nd) (lien.*|debt)| other equity( securities)?| (a |b |c )?(units|shares|warrants))$")
PREFIX = re.compile(r"^((non )?controlled |(non )?control |(non )?affiliated? )+(investments? |portfolio companies )+")
LABELLED = 0.2     # a filing where a fifth of the names end in an industry writes the industry after every name


def ending(name: str) -> str | None:
    w = name.split()
    return next((t for k in range(min(7, len(w)), 0, -1) if (t := " ".join(w[-k:])) in INDUSTRY), None)


def borrowers(raw: dict[str, float]) -> dict[str, float]:
    """One filing's rows as {borrower: dollars}: labels cut from the ends of names, headings and exact repeats dropped."""
    labelled = sum(ending(n) is not None and ending(n) != n for n in raw) >= LABELLED * len(raw)
    out: dict[str, float] = {}
    for name, value in raw.items():
        while (cut := SECURITY.sub("", name)) != name or (labelled and (e := ending(name)) and (cut := name[:-len(e)].strip())):
            name = cut
        name = re.sub(r"\b(?:\w ){2,}\w\b", lambda m: m[0].replace(" ", ""), PREFIX.sub("", name))     # "h f z capital" is "hfz capital"
        half = name.split()
        if len(half) > 1 and half[:len(half) // 2] * 2 == half:        # "credit opportunities jv credit opportunities jv"
            name = " ".join(half[:len(half) // 2])
        if name and name not in INDUSTRY and not {w for w in PLACE.sub(" ", name).split() if not w.isdigit()} <= GENERIC:
            out[name] = out.get(name, 0) + value
    same: dict[float, list[str]] = {}
    for name, value in out.items():
        same.setdefault(value, []).append(name)
    for names in same.values():          # the same dollars under "x" and "investment funds x" is one row read twice
        for long in names:
            if any(long != n and (long.startswith(n + " ") or long.endswith(" " + n)) for n in names):
                del out[long]
    return out


# How these funds write their own names, where the SEC's capitals hide it.
WORDS = {w.lower(): w for w in "AGL APS BCP BlackRock BSP CIFC CION DL HC LGAM MidCap MSC NexPoint NMF OFS OHA OLP PennantPark PGIM PhenixFIN PIMCO SCP SLF StepStone TCP TriplePoint WhiteHorse WTI VII VIII IX XI".split()}


def spell(name: str) -> str:
    s = re.sub(r"(?<=Corporation)de$", "", tidy(name)).replace("(u)", "(U)").replace("(ul)", "(UL)").replace("Fund-l", "Fund-L").replace("Fund a LLC", "Fund A LLC")
    return re.sub(r"[A-Za-z]+", lambda m: WORDS.get(m[0].lower(), m[0]), s)


def schedules() -> pl.DataFrame:
    sys.path.insert(0, str(TRAPDOOR / "python"))
    from trapdoor.forecast import positions
    bdc = TRAPDOOR / "data/bdc"
    quality = pl.read_parquet(bdc / "quality" / "*.parquet").unique(["adsh", "ddate"])
    panel = pl.read_parquet(bdc / "panel" / "*.parquet")
    return positions.schedules(panel, quality, positions.LAST_OPEN_DATE, row_keys=False).with_columns(pl.col("cik").cast(pl.Int64))


def ratio(x: float | None) -> float | None:
    """Coverage as a multiple. Filers write 188%, 1.88 or 1880 (dollars per $1,000 of debt) for the same thing."""
    if not x or x <= 0:
        return None
    for scale in (1, 100, 1000):
        if 1.05 < x / scale < 12:
            return x / scale
    return None


def debt(assets: float, liabs: float, tags: dict, published: float | None) -> tuple[float, str]:
    """Borrowings, and where the figure came from. The fund's own published coverage ratio settles it when there is one."""
    if published:
        implied = (assets - liabs) / (published - 1)
        if implied <= liabs * 1.05:
            return implied, "ratio"
    for t in DEBT:
        if tags.get(t) and tags[t] <= liabs * 1.05:
            return tags[t], "tag"
    return liabs, "liabilities"      # everything owed: the cautious reading


def sheets(keys: pl.DataFrame) -> pl.DataFrame:
    """Balance sheet lines for each (cik, accession, day), read from that very filing and no other."""
    want, rows = {}, []
    for cik, adsh, day in keys.iter_rows():
        want.setdefault(cik, []).append((adsh, str(day)))
    with zipfile.ZipFile(FACTS) as z:
        names = set(z.namelist())
        for cik, filings in want.items():
            if (f := f"CIK{cik:010d}.json") not in names:
                continue
            gaap = json.loads(z.read(f))["facts"].get("us-gaap", {})
            at: dict = {}
            for tag in ["Assets", "Liabilities", RATIO, *DEBT]:
                for unit in gaap.get(tag, {}).get("units", {}).values():
                    for x in unit:
                        if "start" not in x or tag == RATIO:
                            at.setdefault((x["accn"], x["end"]), {})[tag] = float(x["val"])
            for adsh, day in filings:
                t = at.get((adsh, day), {})
                a, l = t.get("Assets"), t.get("Liabilities")
                if not a or l is None or l >= a:
                    continue
                pub = ratio(t.get(RATIO))
                d, src = debt(a, l, t, pub)
                rows.append((cik, adsh, a, l, d, src, pub))
    return pl.DataFrame(rows, orient="row", schema={"cik": pl.Int64, "accession": pl.String, "assets": pl.Float64, "liabs": pl.Float64,
                                                   "debt": pl.Float64, "debt_from": pl.String, "published": pl.Float64})


def build() -> tuple[pl.DataFrame, pl.DataFrame, pl.DataFrame]:
    s = schedules()
    keys = s.select("cik", "adsh", "ddate").unique().sort("cik", "ddate", "adsh")
    b = sheets(keys)
    p = (s.filter(~pl.col("root").str.contains(NOT_A_BORROWER) & (pl.col("fair_value") > 0))
          .group_by("cik", "adsh", "ddate", "root").agg(pl.col("fair_value").sum().alias("value")).sort("cik", "adsh", "ddate", "root"))
    p = pl.DataFrame([(*k, n, v) for k, g in p.group_by(["cik", "adsh", "ddate"], maintain_order=True) for n, v in borrowers(dict(g.select("root", "value").iter_rows())).items()],
                     orient="row", schema={"cik": pl.Int64, "adsh": p.schema["adsh"], "ddate": p.schema["ddate"], "root": pl.String, "value": pl.Float64})
    head = s.group_by("cik", "adsh", "ddate").agg(pl.col("name").first(), pl.col("filed").first(), pl.col("form").first())
    f = (head.join(p.group_by("adsh", "ddate").agg(pl.col("value").sum().alias("named"), pl.len().alias("borrowers")), on=["adsh", "ddate"], how="left")
         .join(b, left_on=["cik", "adsh"], right_on=["cik", "accession"], how="left")
         .with_columns((pl.col("named") / pl.col("assets")).alias("share")))
    f = f.with_columns(pl.col("share").is_between(LOW, HIGH).fill_null(False).alias("kept"),
                       pl.col("name").map_elements(spell, return_dtype=pl.String))
    f = f.rename({"adsh": "accession", "ddate": "as_of", "filed": "known_since"}).sort("cik", "as_of")
    good = f.filter("kept")
    p = p.rename({"adsh": "accession", "ddate": "as_of", "root": "borrower"}).join(good.select("accession", "as_of", "known_since"), on=["accession", "as_of"])
    return f, good, p.sort("as_of", "cik", "borrower").select("cik", "as_of", "known_since", "borrower", "value")


def main() -> None:
    every, lender, position = build()
    assert lender.select((pl.col("known_since") > pl.col("as_of")).all()).item(), "a schedule was public before its own date"
    assert not lender.select(pl.struct("cik", "as_of").is_duplicated().any()).item()
    every.filter(pl.col("known_since") > pl.col("as_of")).write_parquet(OUT / "lender.parquet", compression="zstd", compression_level=19)
    position.write_parquet(OUT / "position.parquet", compression="zstd", compression_level=19)
    with pl.Config(tbl_rows=30):
        print(every.group_by("as_of").agg(pl.len().alias("filed"), pl.col("kept").sum(), (pl.col("assets").sum() / 1e9).round(0).alias("assets_bn"),
              (pl.col("assets").filter("kept").sum() / 1e9).round(0).alias("kept_bn")).sort("as_of"))
        print(lender["debt_from"].value_counts())
        print("biggest names", position.filter(pl.col("as_of") == pl.col("as_of").max()).group_by("borrower").agg(pl.len(), pl.col("value").sum() / 1e9).sort("value", descending=True).head(12).rows())


if __name__ == "__main__":
    main()
