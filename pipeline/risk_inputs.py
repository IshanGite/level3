"""What the risk engine in risk/ reads: every free close, and what was publicly known about every company at each month end.

    python pipeline/risk_inputs.py OUT      # writes OUT/{days,closes,traits,stocks}.txt

A company's traits come from sql/universe.sql, the query behind SCREEN, so they pass through the same clock: the row for a
month holds only accounts filed and prices printed by that day, and the engine uses it for the month after.
"""
import json
import pathlib
import re
import sys

import db

ROOT = pathlib.Path(__file__).resolve().parents[1]
# The 35 industry groups on the SCREEN screen, folded into 14 sectors large enough to have a return of their own on any day.
SECTORS = ["Banks", "Insurance and brokers", "Property", "Energy", "Materials", "Industry and transport", "Consumer goods", "Retail and leisure",
           "Software and internet", "Chips and hardware", "Drugs", "Health care", "Telecoms and media", "Utilities", "Other"]
FOLD = [(100, 6), (1000, 4), (1300, 3), (1400, 4), (1500, 5), (2000, 6), (2200, 6), (2400, 4), (2800, 4), (2833, 10), (2837, 4), (2900, 3), (3000, 4), (3500, 5), (3570, 9),
        (3580, 5), (3600, 9), (3700, 5), (3800, 11), (3860, 5), (3900, 6), (4000, 5), (4800, 12), (4900, 13), (5000, 5), (5200, 7), (6000, 0), (6200, 1), (6500, 2), (6770, 14),
        (6780, 2), (7000, 7), (7370, 8), (7380, 5), (7800, 12), (8000, 11), (8100, 5), (8731, 10), (8900, 5), (9000, 14)]
STYLES = ["size", "curve", "value", "momentum", "leverage", "growth", "profit", "loss", "china", "young"]


def sector(sic: int | None) -> int:
    g = [s for lo, s in FOLD if lo <= (sic or 0)]
    return g[-1] if g else 14


TRAITS = """
INSERT INTO tr WITH u AS ({universe}), old AS (
    SELECT cik, arg_max(paid * factor, known_since) FILTER (WHERE known_since <= CAST($day AS DATE) - 25) AS a,
           arg_max(paid * factor, known_since) FILTER (WHERE known_since <= CAST($day AS DATE) - 335) AS b
    FROM months(CAST($day AS DATE)) WHERE known_since > CAST($day AS DATE) - 425 GROUP BY cik
)
SELECT $t, u.cik, cap, ln(cap), (ln(cap) - avg(ln(cap)) OVER ())^2, equity / cap + 5 * net / cap, ln(a / b), debt / nullif(assets, 0), growth, net / nullif(assets, 0), (net < 0)::INT, china, percent_rank() OVER (ORDER BY u.cik)
FROM u LEFT JOIN old USING (cik) JOIN co ON co.cik = u.cik WHERE cap > 0
"""


def main(out: pathlib.Path) -> None:
    out.mkdir(parents=True, exist_ok=True)
    listed = ROOT / "data/public/listed"
    con = db.connect(listed=listed)
    con.execute("CREATE TABLE px AS SELECT cik, known_since AS day, ln(close::DOUBLE * factor) AS y FROM t_close")
    con.execute("CREATE TABLE cal AS SELECT day, row_number() OVER (ORDER BY day) - 1 AS t FROM (SELECT DISTINCT day FROM px)")
    con.execute("CREATE TABLE st AS SELECT cik, row_number() OVER (ORDER BY cik) - 1 AS i FROM (SELECT DISTINCT cik FROM px)")
    con.execute("CREATE TABLE co (cik INTEGER, sector INTEGER, china INTEGER)")
    con.executemany("INSERT INTO co VALUES (?, ?, ?)", [(r[0], sector(r[3]), int(r[4] in ("CN", "HK"))) for r in json.loads((listed / "companies.json").read_text())["rows"]])
    con.execute("CREATE TABLE tr (t INTEGER, cik INTEGER, cap DOUBLE, " + ", ".join(f"{s} DOUBLE" for s in STYLES) + ")")
    for t, day in con.execute("SELECT max(t), max(day) FROM cal GROUP BY date_trunc('month', day) ORDER BY 1").fetchall():
        q = (db.SQL / "universe.sql").read_text().split("\nORDER BY cap")[0]
        con.execute(TRAITS.format(universe=re.sub(r"(?<!:):day", "$day", q)), {"day": str(day), "t": t})
    put = lambda name, sql: con.execute(f"COPY ({sql}) TO '{out / name}.txt' (HEADER false, DELIMITER ' ', NULLSTR 'nan')")  # noqa: E731
    put("days", "SELECT day FROM cal ORDER BY t")
    put("closes", "SELECT i, t, round(y, 6) FROM px JOIN cal USING (day) JOIN st USING (cik) ORDER BY i, t")
    put("traits", "SELECT t, i, coalesce(sector, 14), round(cap), " + ", ".join(f"round(tr.{s}::DOUBLE, 5)" for s in STYLES) + " FROM tr JOIN st USING (cik) LEFT JOIN co USING (cik) ORDER BY t, i")
    put("stocks", "SELECT cik FROM st ORDER BY i")
    for name in ("px", "cal", "st", "tr"):
        print(name, con.execute(f"SELECT count(*) FROM {name}").fetchone()[0])


if __name__ == "__main__":
    main(pathlib.Path(sys.argv[1]))
