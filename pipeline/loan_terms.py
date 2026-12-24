"""What private lenders charged on new loans, from the holdings tables funds file with the SEC.

    python pipeline/loan_terms.py ../trapdoor-marks/data/bdc/panel      writes data/public/listed/terms.parquet

A loan counts as new in the first report where a fund shows it with at least four and a half years left to run, bought near
face value. Each row is one such loan with first claim on the borrower: known_since is the day that report was filed.
"""
import pathlib
import sys

import duckdb

ROOT = pathlib.Path(__file__).resolve().parents[1]


def main(panel: str) -> None:
    con = duckdb.connect()
    con.execute(f"""CREATE TABLE seen AS
        SELECT cik, ident, facility_class AS kind, period AS as_of, filed AS known_since, spread, floor, cost / principal AS paid, date_diff('month', period, maturity) AS months, principal
        FROM read_parquet('{panel}/*.parquet', union_by_name = true)
        WHERE is_loan_row AND NOT is_rollup AND NOT is_lookthrough AND NOT is_cash AND ddate = period AND principal > 1e6""")
    con.execute("""CREATE TABLE fresh AS
        SELECT * FROM (SELECT *, min(known_since) OVER (PARTITION BY cik) AS joined FROM seen QUALIFY row_number() OVER (PARTITION BY cik, ident ORDER BY known_since, as_of) = 1)
        WHERE spread BETWEEN 0.02 AND 0.14 AND paid BETWEEN 0.9 AND 1.02 AND months BETWEEN 54 AND 96 AND known_since > joined""")
    print(con.execute("SELECT kind, count(*), median(spread) FROM fresh GROUP BY 1 ORDER BY 2 DESC LIMIT 12").fetchall())
    con.execute(f"""COPY (
        SELECT known_since, as_of, spread::FLOAT AS spread, CASE WHEN floor BETWEEN 0 AND 0.05 THEN floor END::FLOAT AS floor, paid::FLOAT AS paid, months::SMALLINT AS months
        FROM fresh WHERE NOT regexp_matches(lower(coalesce(kind, '') || ' ' || ident), 'second.lien|2nd lien|junior|subordinat|mezz') ORDER BY known_since, spread, paid) TO '{ROOT / "data/public/listed/terms.parquet"}' (FORMAT parquet, COMPRESSION zstd)""")
    for r in con.execute(f"""SELECT date_trunc('quarter', known_since)::DATE, count(*), round(median(spread), 4), round(median(floor), 4), round(median(paid), 4)
            FROM '{ROOT / "data/public/listed/terms.parquet"}' GROUP BY 1 ORDER BY 1""").fetchall():
        print(*r)


if __name__ == "__main__":
    main(sys.argv[1])
