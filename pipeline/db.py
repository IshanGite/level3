"""Run the screen SQL from sql/ in Python, exactly as the browser runs it.

Screens use named parameters (:day, :asset). bind() turns them into positional ?s,
the only kind DuckDB-WASM's prepared statements accept, so both runtimes share one file.
web/src/sql.ts has the same binder; tests check that the two agree.
"""
from __future__ import annotations

import pathlib
import re

import duckdb

ROOT = pathlib.Path(__file__).resolve().parents[1]
SQL = ROOT / "sql"
PARAM = re.compile(r"(?<![:\w]):([a-z_][a-z0-9_]*)")
SCREENS = sorted(p.stem for p in SQL.glob("*.sql") if p.stem != "visible")


def bind(sql: str, params: dict) -> tuple[str, list]:
    """Replace :name with ? and return the values in order. Text inside quotes or comments is left alone."""
    out, values, i = [], [], 0
    for m in re.finditer(r"'(?:[^']|'')*'|--[^\n]*|" + PARAM.pattern, sql):
        if m.group(1) is None:
            continue
        out.append(sql[i:m.start()] + "?")
        values.append(params[m.group(1)])
        i = m.end()
    out.append(sql[i:])
    return "".join(out), values


# Which files under data/public/listed fill which table. web/src/db.ts loads the same files, one slice at a time.
LISTED = {"t_close": "price-*", "t_fact": "facts-*", "t_owner": "owners-*", "t_metric": "metrics", "t_month": "months", "t_curve": "curve", "t_cross": "crossover",
          "t_lender": "lender", "t_position": "position", "t_book": "book-*", "t_quarter": "quarter", "t_volume": "volume", "t_factor": "factor", "t_trait": "trait-*",
          "t_manager": "manager", "t_alike": "alike", "t_rule": "rule", "t_loan": "terms", "t_deal": "deal", "t_star": "star"}


def connect(claims: str | pathlib.Path | None = None, listed: str | pathlib.Path | None = None) -> duckdb.DuckDBPyConnection:
    """Open the claims file and, when a folder is given, the listed-company files in it."""
    con = duckdb.connect()
    path = pathlib.Path(claims or ROOT / "data/public/claims.parquet")
    con.execute(f"CREATE VIEW claims AS SELECT * FROM read_parquet('{path.as_posix()}')")
    con.execute((SQL / "visible.sql").read_text())
    for table, name in LISTED.items() if listed else ():
        con.execute(f"INSERT INTO {table} BY NAME SELECT * FROM read_parquet('{pathlib.Path(listed).as_posix()}/{name}.parquet')")
    return con


def screen(con: duckdb.DuckDBPyConnection, name: str, **params):
    sql, values = bind((SQL / f"{name}.sql").read_text(), params)
    return con.execute(sql, values)
