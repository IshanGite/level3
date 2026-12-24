"""Publishes what the buyout engine learned at each quarter end, so the page can set its clock.

    python pipeline/buyout_build.py data/interim/buyout        writes data/public/listed/rule.parquet

params.txt comes from `buyout/build/fit freeze`. Numbers learned at quarter end t used nothing later than that day, so
they are dated that day.
"""
import pathlib
import sys

import duckdb

ROOT = pathlib.Path(__file__).resolve().parents[1]


def main(folder: pathlib.Path) -> None:
    day = {t: d for t, d, _ in (line.split() for line in (folder / "quarters.txt").read_text().splitlines())}
    rows = []
    for line in (folder / "params.txt").read_text().splitlines():
        t, name, *values = line.split()
        rows += [(day[t], name, i, float(v)) for i, v in enumerate(values)]
    con = duckdb.connect()
    con.execute("CREATE TABLE rule (known_since DATE, name VARCHAR, place SMALLINT, value DOUBLE)")
    con.executemany("INSERT INTO rule VALUES (?, ?, ?, ?)", rows)
    con.execute(f"COPY (SELECT * FROM rule ORDER BY known_since, name, place) TO '{ROOT / 'data/public/listed/rule.parquet'}' (FORMAT parquet, COMPRESSION zstd)")
    print(con.execute("SELECT count(*), count(DISTINCT known_since), min(known_since), max(known_since) FROM rule").fetchall()[0])


if __name__ == "__main__":
    main(pathlib.Path(sys.argv[1]))
