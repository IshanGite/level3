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
DAYS = ["2022-11-30", "2023-03-09", "2024-06-28", "2025-09-30", "2026-06-30"]

PARAMS = {
    "bank": [dict(max_age_days=200, min_assets=50e9), dict(max_age_days=200, min_assets=0)],
    "mark": [dict(asset=a) for a in ("bank:719739", "loan:medallia", "share:databricks", "loan:zendesk")],
    "history": [dict(asset=a) for a in ("loan:medallia", "share:databricks")],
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


def test_every_screen_is_covered():
    assert set(PARAMS) == set(db.SCREENS)


@pytest.mark.parametrize("name", db.SCREENS)
def test_screens_read_only_through_the_clock(name):
    sql = re.sub(r"--[^\n]*", "", (db.SQL / f"{name}.sql").read_text())
    assert "visible(:day)" in sql
    assert not re.search(r"\b(from|join)\s+claims\b", sql, re.I), "screen reads claims without the clock"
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
@pytest.mark.parametrize("name", db.SCREENS)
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
