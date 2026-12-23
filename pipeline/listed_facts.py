"""Financial statement lines for every company, from the SEC's bulk companyfacts file.

Each figure keeps the day its filing arrived. A later filing that repeats a figure adds nothing and is dropped;
one that changes it is kept as a second version, which is how the terminal shows restatements.
"""
import json
import multiprocessing as mp
import zipfile

import polars as pl

from fetch_listed import RAW, ROOT

OUT = ROOT / "data/interim/listed"
# line: tags in order of preference. Companies differ in which tag they use for the same line.
FLOWS = {
    "revenue": ["RevenueFromContractWithCustomerExcludingAssessedTax", "Revenues", "SalesRevenueNet", "RevenuesNetOfInterestExpense", "RevenueFromContractWithCustomerIncludingAssessedTax", "RegulatedAndUnregulatedOperatingRevenue"],
    "cogs": ["CostOfRevenue", "CostOfGoodsAndServicesSold", "CostOfGoodsSold"],
    "gross": ["GrossProfit"],
    "rd": ["ResearchAndDevelopmentExpense", "ResearchAndDevelopmentExpenseExcludingAcquiredInProcessCost"],
    "sga": ["SellingGeneralAndAdministrativeExpense"],
    "ebit": ["OperatingIncomeLoss"],
    "interest": ["InterestExpense", "InterestExpenseNonoperating", "InterestExpenseDebt", "InterestAndDebtExpense"],
    "interest_paid": ["InterestPaidNet", "InterestPaid"],
    "pretax": ["IncomeLossFromContinuingOperationsBeforeIncomeTaxesExtraordinaryItemsNoncontrollingInterest", "IncomeLossFromContinuingOperationsBeforeIncomeTaxesMinorityInterestAndIncomeLossFromEquityMethodInvestments"],
    "tax": ["IncomeTaxExpenseBenefit"],
    "net": ["NetIncomeLoss", "ProfitLoss", "NetIncomeLossAvailableToCommonStockholdersBasic"],
    "cfo": ["NetCashProvidedByUsedInOperatingActivities", "NetCashProvidedByUsedInOperatingActivitiesContinuingOperations"],
    "capex": ["PaymentsToAcquirePropertyPlantAndEquipment", "PaymentsToAcquireProductiveAssets"],
    "da": ["DepreciationDepletionAndAmortization", "DepreciationAmortizationAndAccretionNet", "DepreciationAndAmortization"],
    "dep": ["Depreciation"],                          # many large companies never tag the two together
    "amort": ["AmortizationOfIntangibleAssets", "AdjustmentForAmortization"],
    "sbc": ["ShareBasedCompensation"],
    "buyback": ["PaymentsForRepurchaseOfCommonStock"],
    "dividends": ["PaymentsOfDividendsCommonStock", "PaymentsOfDividends"],
}
AVERAGES = {"diluted": ["WeightedAverageNumberOfDilutedSharesOutstanding", "WeightedAverageNumberOfShareOutstandingBasicAndDiluted", "WeightedAverageNumberOfSharesOutstandingBasic"]}
STOCKS = {
    "cash": ["CashAndCashEquivalentsAtCarryingValue", "CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents", "CashAndDueFromBanks"],
    "sti": ["ShortTermInvestments", "MarketableSecuritiesCurrent", "AvailableForSaleSecuritiesDebtSecuritiesCurrent", "DebtSecuritiesCurrent",
            "HeldToMaturitySecuritiesCurrent", "DebtSecuritiesHeldToMaturityAmortizedCostAfterAllowanceForCreditLossCurrent", "OtherShortTermInvestments"],
    "receivables": ["AccountsReceivableNetCurrent", "ReceivablesNetCurrent"],
    "inventory": ["InventoryNet"],
    "current_assets": ["AssetsCurrent"],
    "assets": ["Assets"],
    "current_liabs": ["LiabilitiesCurrent"],
    "debt_current": ["LongTermDebtCurrent", "LongTermDebtAndCapitalLeaseObligationsCurrent", "ConvertibleNotesPayableCurrent", "NotesPayableCurrent"],
    "debt_now": ["DebtCurrent"],                      # everything due within a year, so it replaces debt_current and short_debt
    "debt_long": ["LongTermDebtNoncurrent", "LongTermDebtAndCapitalLeaseObligations", "ConvertibleLongTermNotesPayable", "ConvertibleDebtNoncurrent", "SeniorLongTermNotes", "LongTermNotesPayable", "LongTermNotesAndLoans"],
    "short_debt": ["ShortTermBorrowings", "CommercialPaper"],
    "debt_total": ["LongTermDebt", "DebtLongtermAndShorttermCombinedAmount"],
    "debt_notes": ["NotesPayable"],                   # all debt for some companies, one part of it for others
    "liabs": ["Liabilities"],
    "equity": ["StockholdersEquity", "StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest"],
    "goodwill": ["Goodwill"],
}
SINCE = "2017-10-01"
# PepsiCo and others report in blocks of 12 or 16 weeks, so a "half" can be 24 weeks and "nine months" 36.
SPANS = {"3M": (80, 115), "6M": (165, 200), "9M": (250, 285), "12M": (350, 380)}
# A company reorganised under a new holding company files under a new number: old number -> new.
SUCCESSOR = {34088: 2115436}        # Exxon Mobil Corporation -> ExxonMobil Holdings, 2026


def span(start: str, end: str) -> str | None:
    d = (dt(end) - dt(start)).days + 1
    return next((k for k, (a, b) in SPANS.items() if a <= d <= b), None)


def dt(s: str):
    import datetime
    return datetime.date.fromisoformat(s)


def company(blob: bytes, wanted: set[int]):
    j = json.loads(blob)
    cik = int(j.get("cik") or 0)
    for tax, tags in GAPS.get(str(cik), {}).items():     # reports the bulk file leaves out (listed_gaps.py)
        for tag, v in tags.items():
            for unit, more in v["units"].items():
                j["facts"].setdefault(tax, {}).setdefault(tag, {"units": {}})["units"].setdefault(unit, []).extend(more)
    name = None if cik in SUCCESSOR else j.get("entityName")
    cik = SUCCESSOR.get(cik, cik)
    if cik not in wanted:
        return cik, None, []
    gaap, dei = j["facts"].get("us-gaap", {}), j["facts"].get("dei", {})
    rows = []
    groups = [(k, tags, "USD", gaap) for k, tags in (FLOWS | STOCKS).items()] + [(k, t, "shares", gaap) for k, t in AVERAGES.items()]
    groups += [("shares", ["EntityCommonStockSharesOutstanding"], "shares", dei), ("shares_bs", ["CommonStockSharesOutstanding"], "shares", gaap)]
    for line, tags, unit, src in groups:
        best: dict = {}                       # (period, filing) -> preferred tag's value
        for rank, tag in enumerate(tags):
            for x in src.get(tag, {}).get("units", {}).get(unit, []):
                if x["end"] < SINCE or not x["form"].startswith(("10-K", "10-Q", "8-K", "20-F", "40-F", "S-1", "S-4", "10-KT", "424B")):
                    continue
                s = span(x["start"], x["end"]) if x.get("start") else "AT"
                if s is None or x["filed"] < x["end"]:       # a period that ends after its own filing is a typing error
                    continue
                k = (s, x["end"], x["filed"], x["accn"])
                if k not in best or rank < best[k][0]:
                    best[k] = (rank, float(x["val"]), x["form"])
        last: dict = {}
        for (s, end, filed, accn), (rank, val, form) in sorted(best.items(), key=lambda i: (i[0][2], i[0][3], i[0][1])):
            if last.get((s, end)) == val:
                continue
            last[(s, end)] = val
            rows.append((cik, line, s, end, val, filed, accn, form))
    # The split ratios companies state themselves, used to confirm a jump in the price.
    for x in gaap.get("StockholdersEquityNoteStockSplitConversionRatio1", {}).get("units", {}).get("pure", []):
        if x["end"] >= "2018-06-01" and x["val"]:
            rows.append((cik, "split", "ANY", x["end"], float(x["val"]), x["filed"], x["accn"], x["form"]))
    return cik, name, rows


def work(names: list[str]):
    z = zipfile.ZipFile(RAW / "companyfacts.zip")
    out = []
    for n in names:
        try:
            out.append(company(z.read(n), WANT))
        except (KeyError, json.JSONDecodeError):
            continue
    return out


def init(w, gaps):
    global WANT, GAPS
    WANT, GAPS = w, gaps


def main() -> None:
    want = set(pl.read_parquet(OUT / "prices.parquet", columns=["cik"])["cik"].unique())
    names = [n for n in zipfile.ZipFile(RAW / "companyfacts.zip").namelist() if n.startswith("CIK") and SUCCESSOR.get(int(n[3:13]), int(n[3:13])) in want]
    gaps = json.loads((OUT / "gaps.json").read_text()) if (OUT / "gaps.json").exists() else {}
    print(len(names), "companies with a price and tagged filings", flush=True)
    chunks = [names[i:i + 40] for i in range(0, len(names), 40)]
    parts, who = [], []
    schema = {"cik": pl.Int64, "line": pl.String, "span": pl.String, "period": pl.String, "value": pl.Float64, "filed": pl.String, "accession": pl.String, "form": pl.String}
    with mp.Pool(8, init, (want, gaps)) as pool:
        for i, res in enumerate(pool.imap_unordered(work, chunks)):
            for cik, name, rows in res:
                if rows:
                    who += [(cik, name)] if name else []
                    parts.append(pl.DataFrame(rows, schema=schema, orient="row"))
            if i % 40 == 0:
                print(i, "of", len(chunks), flush=True)
    f = pl.concat(parts).with_columns(pl.col("period").str.to_date(), pl.col("filed").str.to_date()).sort("cik", "line", "span", "period", "filed", "accession")
    f.write_parquet(OUT / "facts.parquet")
    pl.DataFrame(who, schema=["cik", "name"], orient="row").sort("cik").write_parquet(OUT / "names.parquet")
    print(f.shape, len(who))


if __name__ == "__main__":
    main()
