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


def connect(claims: str | pathlib.Path | None = None) -> duckdb.DuckDBPyConnection:
    con = duckdb.connect()
    path = pathlib.Path(claims or ROOT / "data/public/claims.parquet")
    con.execute(f"CREATE VIEW claims AS SELECT * FROM read_parquet('{path.as_posix()}')")
    con.execute((SQL / "visible.sql").read_text())
    return con


def screen(con: duckdb.DuckDBPyConnection, name: str, **params):
    sql, values = bind((SQL / f"{name}.sql").read_text(), params)
    return con.execute(sql, values)
