"""What the buyout engine in buyout/ learns from: every non-financial company at each quarter end, seen as it was seen then.

    python pipeline/buyout_inputs.py data/interim/buyout

Each row is one company on one quarter end: what the market paid for a dollar of its sales, and the accounts already public.
The engine joins a company to itself one year later to learn how sales, margins and prices really move. panel.txt has one
line per row:  quarter  company  sector  price(log EV/sales)  margin  growth  stock-pay  capex  da  working-capital  log-sales
and quarters.txt the day of each quarter end with that day's five-year Treasury yield.
"""
import json
import pathlib
import sys

import db
from risk_inputs import sector

ROOT = pathlib.Path(__file__).resolve().parents[1]
SKIP = (0, 1, 2)          # banks, insurers and property: debt is their raw material, so a buyout model says nothing about them

ROWS = """
WITH m AS (
    SELECT * FROM metrics(CAST($day AS DATE)) WHERE known_since > CAST($day AS DATE) - 500 AND as_of > CAST($day AS DATE) - 500
    QUALIFY row_number() OVER (PARTITION BY cik ORDER BY known_since DESC, as_of DESC) = 1
), p AS (
    SELECT cik, arg_max(paid, known_since) AS paid, arg_max(factor, known_since) AS factor
    FROM months(CAST($day AS DATE)) WHERE known_since > CAST($day AS DATE) - 100 GROUP BY cik
), j AS (
    SELECT m.*, co.sector, paid * shares * factor / shares_factor + debt - cash AS ev FROM m JOIN p USING (cik) JOIN co USING (cik)
)
SELECT cik, sector, ln(ev / revenue), least(greatest(ebitda / revenue, -1), 0.9), least(greatest(ln(revenue / revenue_prior), -1), 1),
       least(coalesce(sbc, 0) / revenue, 0.5), least(greatest(coalesce(capex, 0) / revenue, 0), 0.5), least(greatest(coalesce(da, 0) / revenue, 0), 0.5),
       least(greatest(coalesce((current_assets - cash - current_liabs) / revenue, 0), -0.3), 0.3), ln(revenue)
FROM j WHERE revenue > 5e7 AND revenue_prior > 2e7 AND ev > 5e7 AND ebitda IS NOT NULL ORDER BY cik
"""


def main(out: pathlib.Path) -> None:
    out.mkdir(parents=True, exist_ok=True)
    listed = ROOT / "data/public/listed"
    con = db.connect(listed=listed)
    con.execute("CREATE TABLE co (cik INTEGER, sector INTEGER)")
    con.executemany("INSERT INTO co VALUES (?, ?)", [(r[0], s) for r in json.loads((listed / "companies.json").read_text())["rows"] if (s := sector(r[3])) not in SKIP])
    days = [r[0] for r in con.execute("SELECT max(known_since) FROM t_close WHERE known_since >= '2019-03-01' GROUP BY date_trunc('quarter', known_since) ORDER BY 1").fetchall()]
    n = 0
    with open(out / "panel.txt", "w") as f, open(out / "quarters.txt", "w") as q:
        for t, day in enumerate(days):
            five = con.execute("SELECT arg_max(yield, known_since) FROM curves(CAST(? AS DATE)) WHERE months = 60", [str(day)]).fetchone()[0]
            q.write(f"{t} {day} {five / 100:.5f}\n")
            for r in con.execute(ROWS, {"day": str(day)}).fetchall():
                f.write(f"{t} {r[0]} {r[1]} " + " ".join(f"{v:.5f}" for v in r[2:]) + "\n")
                n += 1
    print(n, "rows,", len(days), "quarter ends,", days[0], "to", days[-1])


if __name__ == "__main__":
    main(pathlib.Path(sys.argv[1]))
