"""The clock cannot leak.

Every screen reads claims only through visible(day). These tests prove that nothing filed
after the day can change a screen's answer:

  1. Run each screen on day D against the real file plus "poison": a copy of every claim,
     dated one day after D, with its value multiplied by 1,000 and a new accession.
     The answer must equal the same screen run on a file physically cut at D.
  2. A lint: no screen may name the claims table directly.

REPLAY builds its rounds from these screens, so this is also the proof that no round can
see a later filing.
"""
from __future__ import annotations

import datetime as dt
import math
import pathlib
import re

import duckdb
import pytest

import db

CLAIMS = db.ROOT / "data/public/claims.parquet"
LISTED = db.ROOT / "data/public/listed"
CLOCKS = ("visible", "closes", "months", "facts", "owners", "metrics", "curves", "crossed", "lenders", "positions",
          "books", "quarters", "volumes", "factors", "traits", "managers", "alikes", "rules", "loans", "deals", "stars")
DAYS = ["2022-11-30", "2023-03-09", "2024-06-28", "2025-09-30", "2026-06-30"]

PARAMS = {
    "bank": [dict(max_age_days=200, min_assets=50e9), dict(max_age_days=200, min_assets=0)],
    "mark": [dict(asset=a) for a in ("bank:719739", "loan:medallia", "share:databricks", "loan:zendesk")],
    "history": [dict(asset=a) for a in ("loan:medallia", "share:databricks")],
    "today": [dict(asset=""), dict(asset="share:databricks"), dict(asset="loan:medallia")],
    "gap": [dict(kind=k, min_holders=2, limit=50) for k in ("loan", "share")],
    "assets": [dict()],
    "fund": [dict(holder=h) for h in ("firm:Blackstone", "series:0001678124")],
    "dealmarks": [dict(asset="share:servicetitan"), dict(asset="share:databricks")],
    "bankhist": [dict(asset=a) for a in ("bank:719739", "bank:70858")],
    "tape": [dict(kind=k) for k in ("all", "bank")],
    "holders": [dict()],
    "book": [dict(asset=a) for a in ("loan:medallia", "share:databricks", "loan:zendesk")],
    "wall": [dict()],
    "market": [dict()],
    "wallbank": [dict(min_assets=10e9)],
    "cross": [dict()],
    "first": [dict()],
    "ticker": [dict(limit=60)],
    "replay": [dict(kind="bank", round=0), dict(kind="loan", round=0), dict(kind="bank", round=1)],
    "outcome": [dict(kind="bank", assets="bank:719739,bank:70858"), dict(kind="loan", assets="loan:medallia,loan:zendesk")],
}


# Screens over the listed-company tables: Apple (4:1 split in 2020), Nvidia (10:1 in 2024), Silicon Valley Bank (failed March 2023).
FIRMS = [320193, 1045810, 719739]
FUNDS = [1067983, 1336528, 1167483]          # Berkshire Hathaway, Pershing Square, Tiger Global
LISTED_PARAMS = {
    "panel": [{}],
    "stock": [dict(cik=c) for c in FIRMS],
    "fa": [dict(cik=c) for c in FIRMS],
    "own": [dict(cik=c) for c in FIRMS],
    "inside": [dict(cik=c) for c in FIRMS],
    "universe": [dict()],
    "curve": [dict()],
    "crossover": [dict(asset=""), dict(asset="share:figma")],
    "lenders": [dict()],
    "holdings": [dict()],
    "portfolio": [dict(manager=m, custom="") for m in FUNDS] + [dict(manager=0, custom="1045810:40,320193:-25.5")],
    "market_risk": [dict()],
    "factor_path": [dict()],
    "managers": [dict()],
    "alike": [dict(manager=m) for m in FUNDS],
    "lbo": [dict()],
    "rules": [dict()],
    "terms": [dict()],
    "deals": [dict()],
    "stars": [dict()],
    "lit": [dict(manager=m) for m in FUNDS],
}


def test_every_screen_is_covered():
    assert set(PARAMS) | set(LISTED_PARAMS) == set(db.SCREENS)
    assert not set(PARAMS) & set(LISTED_PARAMS)


@pytest.mark.parametrize("name", db.SCREENS)
def test_screens_read_only_through_the_clock(name):
    sql = re.sub(r"--[^\n]*", "", (db.SQL / f"{name}.sql").read_text())
    assert re.search(rf"\b({'|'.join(CLOCKS)})\(:day\)", sql)
    assert not re.search(r"\b(from|join)\s+(claims|t_\w+)\b", sql, re.I), "screen reads a table without the clock"
    assert not re.search(rf"\b({'|'.join(CLOCKS)})\((?!:day\))", sql), "the clock must be set to the day asked for"
    assert "read_parquet" not in sql


def canon(rows):
    """Order-insensitive, float-tolerant form of a result (parallel sums can differ in the last bit)."""
    def cell(v):
        if isinstance(v, float):
            return None if math.isnan(v) else float(f"{v:.9g}")
        return v
    return sorted((tuple(cell(v) for v in r) for r in rows), key=repr)


def run(con, name, **params):
    cur = db.screen(con, name, **params)
    return [c[0] for c in cur.description], cur.fetchall()


@pytest.fixture(scope="module")
def files(tmp_path_factory):
    tmp = tmp_path_factory.mktemp("clock")
    con = duckdb.connect()
    out = {}
    for d in DAYS:
        cut, poisoned = tmp / f"cut-{d}.parquet", tmp / f"poison-{d}.parquet"
        con.execute(f"COPY (SELECT * FROM '{CLAIMS}' WHERE known_since <= DATE '{d}') TO '{cut}'")
        con.execute(f"""COPY (
            SELECT * FROM '{CLAIMS}'
            UNION ALL
            SELECT * REPLACE (value * 1000 AS value, DATE '{d}' + 1 AS known_since,
                              'poison-' || accession AS accession)
            FROM '{CLAIMS}' WHERE as_of <= DATE '{d}'
        ) TO '{poisoned}'""")
        out[d] = (cut, poisoned)
    return out


@pytest.mark.parametrize("day", DAYS)
@pytest.mark.parametrize("name", sorted(PARAMS))
def test_no_screen_sees_a_later_filing(files, name, day):
    cut, poisoned = files[day]
    a, b = db.connect(cut), db.connect(poisoned)
    for p in PARAMS[name]:
        cols_a, rows_a = run(a, name, day=day, **p)
        cols_b, rows_b = run(b, name, day=day, **p)
        assert cols_a == cols_b
        assert canon(rows_a) == canon(rows_b), f"{name} {p} on {day} changed when later filings were added"


@pytest.mark.parametrize("name", ["mark", "gap", "bank", "replay"])
def test_the_check_has_teeth(files, name):
    """The same screen with the clock removed must fail the comparison above."""
    day = "2025-09-30"
    cut, poisoned = files[day]
    leaky = (db.SQL / f"{name}.sql").read_text().replace("visible(:day)", "claims")
    p = PARAMS[name][{"mark": 1, "replay": 1}.get(name, 0)]
    results = []
    for f in (cut, poisoned):
        con = db.connect(f)
        sql, values = db.bind(leaky, {"day": day, **p})
        results.append(canon(con.execute(sql, values).fetchall()))
    assert results[0] != results[1]


# The same proof for listed companies: every table cut at the day, against the cut plus wrong rows dated the day after.
WRONG = {
    "t_close": "close * 1000 AS close, factor * 7 AS factor",
    "t_month": "close * 1000 AS close, factor * 7 AS factor",
    "t_fact": "value * 1000 AS value, 'poison-' || accession AS accession",
    "t_owner": "shares * 1000 AS shares, 'poison-' || accession AS accession",
    "t_metric": "revenue * 1000 AS revenue, shares * 1000 AS shares, shares_factor * 7 AS shares_factor",
    "t_curve": "yield + 50 AS yield",
    "t_cross": "entry * 1000 AS entry, 'poison-' || accession_after AS accession_after",
    "t_lender": "debt * 1000 AS debt, 'poison-' || accession AS accession",
    "t_position": "value * 1000 AS value",
    "t_book": "shares * 1000 AS shares",
    "t_quarter": "px * 1000 AS px",
    "t_volume": "shares * 1000 AS shares",
    "t_factor": "pace * 1000 AS pace, list_transform(fresh, lambda x: x * 9) AS fresh, list_transform(settled, lambda x: x * 9) AS settled",
    "t_trait": "own * 1000 AS own",
    "t_manager": "value * 1000 AS value, 'poison-' || accession AS accession",
    "t_alike": "overlap + 2 AS overlap",
    "t_rule": "value + 9 AS value",
    "t_loan": "spread * 1000 AS spread",
    "t_deal": "offer * 1000 AS offer, 'poison-' || accession AS accession",
    "t_star": "holders + 9 AS holders, value * 1000 AS value",
}


@pytest.fixture(scope="module")
def tables():
    con = db.connect(CLAIMS, LISTED)
    for t in ("t_close", "t_fact", "t_owner"):
        con.execute(f"DELETE FROM {t} WHERE cik NOT IN (SELECT unnest(?))", [FIRMS])
    con.execute("DELETE FROM t_book WHERE manager NOT IN (SELECT unnest(?))", [FUNDS])
    con.execute("CREATE SCHEMA full_copy")
    for t in db.LISTED:
        con.execute(f"CREATE TABLE full_copy.{t} AS SELECT * FROM main.{t}")
    return con


def listed_answers(con, name, day, poison, sql=None):
    for t in db.LISTED:
        con.execute(f"TRUNCATE main.{t}")
        con.execute(f"INSERT INTO main.{t} SELECT * FROM full_copy.{t} WHERE known_since <= DATE '{day}'")
        if poison:
            con.execute(f"INSERT INTO main.{t} SELECT * REPLACE (DATE '{day}' + 1 AS known_since, {WRONG[t]}) FROM full_copy.{t}")
    out = []
    for p in LISTED_PARAMS[name]:
        q, values = db.bind(sql or (db.SQL / f"{name}.sql").read_text(), {"day": day, **p})
        out.append(canon(con.execute(q, values).fetchall()))
    return out


@pytest.mark.parametrize("day", DAYS)
@pytest.mark.parametrize("name", sorted(LISTED_PARAMS))
def test_no_listed_screen_sees_a_later_filing(tables, name, day):
    assert listed_answers(tables, name, day, False) == listed_answers(tables, name, day, True)


@pytest.mark.parametrize("name", sorted(LISTED_PARAMS))
def test_the_listed_check_has_teeth(tables, name):
    """Move the clock on one day and the wrong rows must show."""
    leaky = re.sub(r"\(:day\)", "(CAST(:day AS DATE) + 1)", (db.SQL / f"{name}.sql").read_text())
    assert listed_answers(tables, name, "2025-09-30", False, leaky) != listed_answers(tables, name, "2025-09-30", True, leaky)


def test_no_claim_is_public_before_its_date():
    con = duckdb.connect()
    assert con.execute(f"SELECT count(*) FROM '{CLAIMS}' WHERE known_since < as_of").fetchone()[0] == 0
    assert con.execute(f"SELECT max(known_since) FROM '{CLAIMS}'").fetchone()[0] <= dt.date.today()


# A replay round is the question screen run at its own day. Check every quarter-end the data
# covers, both kinds, three shuffles each: none may change when later filings are added.
ROUND_DAYS = [d.isoformat() for d in (dt.date(y, m, 1) - dt.timedelta(days=1)
              for y in range(2022, 2027) for m in (1, 4, 7, 10)) if d <= dt.date(2026, 10, 1)]


@pytest.fixture(scope="module")
def round_files(tmp_path_factory):
    tmp = tmp_path_factory.mktemp("rounds")
    con = duckdb.connect()
    out = {}
    for d in ROUND_DAYS:
        cut, poisoned = tmp / f"cut-{d}.parquet", tmp / f"poison-{d}.parquet"
        con.execute(f"COPY (SELECT * FROM '{CLAIMS}' WHERE known_since <= DATE '{d}') TO '{cut}'")
        con.execute(f"""COPY (
            SELECT * FROM '{CLAIMS}'
            UNION ALL
            SELECT * REPLACE (value * 1000 AS value, DATE '{d}' + 1 AS known_since, 'poison-' || accession AS accession)
            FROM '{CLAIMS}' WHERE as_of <= DATE '{d}'
        ) TO '{poisoned}'""")
        out[d] = (cut, poisoned)
    return out


def test_no_replay_round_sees_a_later_filing(round_files):
    played = 0
    for day, (cut, poisoned) in round_files.items():
        a, b = db.connect(cut), db.connect(poisoned)
        for kind in ("bank", "loan"):
            for rnd in range(3):
                cols, rows_a = run(a, "replay", day=day, kind=kind, round=rnd)
                _, rows_b = run(b, "replay", day=day, kind=kind, round=rnd)
                assert canon(rows_a) == canon(rows_b), f"replay {kind} round {rnd} on {day} saw a later filing"
                known = cols.index("known_since")
                assert all(r[known] <= dt.date.fromisoformat(day) for r in rows_b)
                played += len(rows_b) == 5
    assert played >= 2 * 3 * 12, played      # most quarters must actually produce a full round
