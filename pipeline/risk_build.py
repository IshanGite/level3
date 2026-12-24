"""Run the risk engine over the whole history and keep what the screens need.

    python pipeline/risk_build.py        # needs risk/build/fit (sh risk/build.sh); about 30 seconds

  factor        one row a day: the 28 factor returns as they looked that evening, the returns of nine trading days earlier now that
                they are settled, and tomorrow's volatilities and correlations
  trait-YYYY    every company's scores and own volatility at each month end, plus the last month end of the year before
"""
import subprocess
import sys

import duckdb

import risk_inputs

ROOT = risk_inputs.ROOT
MID, OUT = ROOT / "data/interim/risk", ROOT / "data/public/listed"
STYLES = [*risk_inputs.STYLES, "beta", "volatility"]
K = 1 + len(risk_inputs.SECTORS) + len(STYLES)


def main() -> None:
    risk_inputs.main(MID)
    subprocess.run([ROOT / "risk/build/fit", "export", MID, MID], check=True)
    con = duckdb.connect()
    con.execute(f"CREATE TABLE d AS SELECT row_number() OVER () - 1 AS t, column0 AS day FROM read_csv('{MID}/days.txt', header=false, columns={{'column0': 'DATE'}})")
    con.execute(f"CREATE TABLE s AS SELECT row_number() OVER () - 1 AS i, column0 AS cik FROM read_csv('{MID}/stocks.txt', header=false, columns={{'column0': 'INTEGER'}})")
    n = 3 + 3 * K + K * (K - 1) // 2
    cols = lambda a, k, cast: "[" + ", ".join(f"c{a + j}::{cast}" for j in range(k)) + "]"  # noqa: E731
    types = "{" + ", ".join(f"'c{j}': 'DOUBLE'" for j in range(n)) + "}"
    save = "(FORMAT parquet, COMPRESSION zstd, COMPRESSION_LEVEL 19)"
    con.execute(f"""COPY (SELECT day AS known_since, c1::FLOAT AS pace, c2::FLOAT AS jumps, {cols(3, K, 'FLOAT')} AS fresh, {cols(3 + K, K, 'FLOAT')} AS settled, {cols(3 + 2 * K, K, 'FLOAT')} AS vol,
        [round(x * 10000)::SMALLINT FOR x IN {cols(3 + 3 * K, K * (K - 1) // 2, 'DOUBLE')}] AS corr
        FROM read_csv('{MID}/factor.txt', header=false, delim=' ', columns={types}) f JOIN d ON d.t = f.c0 ORDER BY day) TO '{OUT}/factor.parquet' {save}""")
    m = 5 + len(STYLES)
    types = "{" + ", ".join(f"'c{j}': 'DOUBLE'" for j in range(m)) + "}"
    con.execute(f"""CREATE TABLE tr AS SELECT s.cik, d.day AS known_since, c2::TINYINT AS sector, c3::FLOAT AS cap, c4::FLOAT AS own, {', '.join(f'round(c{5 + j} * 40)::TINYINT AS s{j}' for j in range(len(STYLES)))}
        FROM read_csv('{MID}/trait.txt', header=false, delim=' ', columns={types}) f JOIN d ON d.t = f.c0 JOIN s ON s.i = f.c1""")
    for old in OUT.glob("trait-*.parquet"):
        old.unlink()
    for (y,) in con.execute("SELECT DISTINCT year(known_since) FROM tr ORDER BY 1").fetchall():
        con.execute(f"COPY (SELECT * FROM tr WHERE year(known_since) = {y} OR known_since = (SELECT max(known_since) FROM tr WHERE year(known_since) = {y - 1}) ORDER BY known_since, sector, cik) TO '{OUT}/trait-{y}.parquet' {save}")
    print({p.name: p.stat().st_size // 1024 for p in sorted([OUT / 'factor.parquet', *OUT.glob('trait-*')])}, "KB")


if __name__ == "__main__":
    sys.exit(main())
