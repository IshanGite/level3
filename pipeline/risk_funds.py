"""Every fund filing, measured: how risky the book is, how fast it could be sold, how much of it is new, and whose book it resembles.

    python pipeline/risk_funds.py        # after listed_books.py and risk_build.py; about 6 seconds

  manager       one row a filing. Risk is measured at the quarter's end, with that day's market, so managers can be compared.
  alike         for each manager and quarter, the eight managers whose books have the most in common with it
  managers.json every manager by name, for the command line: number, name, the day its first list became public, its newest quarter, dollars
  others.json   names of what they hold that is not a company covered here: index funds and most foreign shares
"""
import json
import subprocess
import sys

import duckdb

from risk_inputs import ROOT

MID, IN, OUT = ROOT / "data/interim/risk", ROOT / "data/interim/listed", ROOT / "data/public/listed"
STYLES = 12


def main() -> None:
    con = duckdb.connect()
    con.execute(f"CREATE TABLE d AS SELECT row_number() OVER () - 1 AS t, column0 AS day FROM read_csv('{MID}/days.txt', header=false, columns={{'column0': 'DATE'}})")
    con.execute(f"CREATE TABLE s AS SELECT row_number() OVER () - 1 AS i, column0 AS cik FROM read_csv('{MID}/stocks.txt', header=false, columns={{'column0': 'INTEGER'}})")
    con.execute(f"""CREATE TABLE f AS SELECT row_number() OVER (ORDER BY as_of, manager, known_since) AS id, *,
        row_number() OVER (PARTITION BY manager, as_of ORDER BY known_since DESC) = 1 AS newest FROM '{IN}/filings13f.parquet'""")
    con.execute(f"""CREATE TABLE p AS SELECT f.id, b.manager, b.as_of, b.known_since, b.cik, b.shares, b.shares * q.px AS value
        FROM '{OUT}/book-*.parquet' b JOIN f USING (manager, as_of, known_since) JOIN '{OUT}/quarter.parquet' q ON q.cik = b.cik AND q.known_since = b.as_of""")
    con.execute("CREATE TABLE q AS SELECT as_of, row_number() OVER (ORDER BY as_of) AS n, (SELECT max(t) FROM d WHERE day <= as_of) AS t FROM (SELECT DISTINCT as_of FROM f)")
    con.execute(f"""COPY (SELECT p.id, q.n, q.t, f.newest::INT, coalesce(s.i, (SELECT count(*) FROM s) + dense_rank() OVER (ORDER BY p.cik)), round(p.value / sum(p.value) OVER (PARTITION BY p.id), 7)
        FROM p JOIN f USING (id) JOIN q ON q.as_of = p.as_of LEFT JOIN s USING (cik) ORDER BY p.id, p.cik) TO '{MID}/filings.txt' (HEADER false, DELIMITER ' ')""")
    subprocess.run([ROOT / "risk/build/books", MID, MID], check=True)
    names = ["id", "covered", "vol", "beta", "own", "sector", "sector_share", *(f"b{j}" for j in range(STYLES))]
    con.execute(f"CREATE TABLE r AS SELECT * FROM read_csv('{MID}/risk.txt', header=false, delim=' ', columns={{{', '.join(f"'{n}': 'DOUBLE'" for n in names)}}})")
    # Days to sell: a fifth of each day's exchange trading, the usual ceiling for not moving the price. The volume figures are the newest public when the filing was.
    con.execute(f"""CREATE TABLE sell AS SELECT id, coalesce(sum(value) FILTER (days <= 1), 0) / sum(value) AS day1, coalesce(sum(value) FILTER (days <= 20), 0) / sum(value) AS day20 FROM (
        SELECT p.id, p.value, p.shares / (0.2 * v.shares) AS days FROM p JOIN '{OUT}/volume.parquet' v ON v.cik = p.cik AND v.known_since <= p.known_since
        QUALIFY row_number() OVER (PARTITION BY p.id, p.cik ORDER BY v.as_of DESC) = 1) GROUP BY id""")
    con.execute("""CREATE TABLE big AS SELECT id, sum(w) FILTER (n <= 10) AS top10, 1 / sum(w * w) AS alike_names, arg_max(cik, w) AS largest, max(w) AS largest_share FROM (
        SELECT id, cik, value / sum(value) OVER (PARTITION BY id) AS w, row_number() OVER (PARTITION BY id ORDER BY value DESC) AS n FROM p) GROUP BY id""")
    # What was bought and sold since the quarter before, at this quarter's prices, as a share of the book: the smaller of the two, so money coming in or out is not trading.
    con.execute(f"""CREATE TABLE step AS SELECT f.id, g.id AS before FROM f JOIN q ON q.as_of = f.as_of JOIN q AS o ON o.n = q.n - 1 JOIN f AS g ON g.manager = f.manager AND g.as_of = o.as_of AND g.known_since <= f.known_since
        QUALIFY row_number() OVER (PARTITION BY f.id ORDER BY g.known_since DESC) = 1""")
    con.execute(f"CREATE TABLE k AS SELECT q.as_of, m.cik, arg_max(m.factor, m.known_since) AS factor FROM '{OUT}/months.parquet' m JOIN q ON m.known_since <= q.as_of GROUP BY ALL")
    con.execute("""CREATE TABLE y AS SELECT id, cik, sum(now) AS now, sum(was) AS was FROM (
        SELECT step.id, p.cik, p.shares AS now, 0 AS was FROM step JOIN p USING (id) UNION ALL
        SELECT o.id, p.cik, 0, p.shares * coalesce(b.factor / a.factor, 1) FROM (SELECT step.id, step.before, f.as_of FROM step JOIN f USING (id)) o JOIN p ON p.id = o.before
            LEFT JOIN k a ON a.cik = p.cik AND a.as_of = p.as_of LEFT JOIN k b ON b.cik = p.cik AND b.as_of = o.as_of) GROUP BY ALL""")
    con.execute(f"""CREATE TABLE turn AS SELECT id, least(sum(greatest(now - was, 0) * px), sum(greatest(was - now, 0) * px)) / sum(now * px) AS turnover
        FROM (SELECT y.*, f.as_of FROM y JOIN f USING (id)) z JOIN '{OUT}/quarter.parquet' q ON q.cik = z.cik AND q.known_since = z.as_of GROUP BY id""")
    f32 = lambda c: f"round({c}, 4)::FLOAT AS {c}"  # noqa: E731
    con.execute(f"""COPY (SELECT manager::INTEGER AS manager, trim(holder) AS holder, as_of, known_since, accession, value, stated, names::INTEGER AS names, largest, {f32('largest_share')}, {f32('top10')}, alike_names::FLOAT AS equal_names,
        {f32('covered')}, round(vol, 6)::FLOAT AS vol, {f32('beta')}, {f32('own')}, sector::TINYINT AS sector, {f32('sector_share')}, {f32('day1')}, {f32('day20')}, {f32('turnover')}, {', '.join(f32(f'b{j}') for j in range(STYLES))}
        FROM f LEFT JOIN r USING (id) LEFT JOIN sell USING (id) LEFT JOIN big USING (id) LEFT JOIN turn USING (id) ORDER BY as_of, manager, known_since) TO '{OUT}/manager.parquet' (FORMAT parquet, COMPRESSION zstd, COMPRESSION_LEVEL 19)""")
    con.execute(f"""COPY (SELECT a.manager::INTEGER AS manager, b.manager::INTEGER AS other, a.as_of, greatest(a.known_since, b.known_since) AS known_since, x.o::FLOAT AS overlap
        FROM read_csv('{MID}/alike.txt', header=false, delim=' ', columns={{'a': 'INTEGER', 'b': 'INTEGER', 'o': 'DOUBLE'}}) x JOIN f a ON a.id = x.a JOIN f b ON b.id = x.b ORDER BY ALL) TO '{OUT}/alike.parquet' (FORMAT parquet, COMPRESSION zstd, COMPRESSION_LEVEL 19)""")
    rows = con.execute(f"SELECT manager, rtrim(arg_max(holder, known_since), chr(92) || ' '), min(known_since), max(as_of), round(arg_max(value, (as_of, known_since))) FROM '{OUT}/manager.parquet' GROUP BY manager ORDER BY manager").fetchall()
    (OUT / "managers.json").write_text(json.dumps({"columns": ["manager", "name", "first", "last", "value"], "rows": [[m, n, str(a), str(b), int(v)] for m, n, a, b, v in rows]}, separators=(",", ":"), ensure_ascii=False) + "\n")
    ours = {r[0] for r in json.loads((OUT / "companies.json").read_text())["rows"]}
    held = {r[0] for r in con.execute("SELECT DISTINCT cik FROM p").fetchall()} - ours
    names = {}
    for c in json.loads((ROOT / "data/raw/listed/company_tickers.json").read_text()).values():
        if c["cik_str"] in held:
            names.setdefault(c["cik_str"], [c["cik_str"], c["ticker"], c["title"]])
    (OUT / "others.json").write_text(json.dumps({"columns": ["cik", "ticker", "name"], "rows": sorted(names.values())}, separators=(",", ":"), ensure_ascii=False) + "\n")
    print(f"{len(names)} of {len(held)} holdings outside the company list have a name")
    print({n: (OUT / f"{n}.parquet").stat().st_size // 1024 for n in ("manager", "alike")}, "KB")


if __name__ == "__main__":
    sys.exit(main())
