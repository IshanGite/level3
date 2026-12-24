"""The past-year change is a year long: it ends at the last price, not at the clock, which can be weeks later."""
import statistics

import pytest

import db


@pytest.fixture(scope="module")
def con():
    return db.connect(listed=db.ROOT / "data/public/listed")


@pytest.mark.parametrize("day", ["2021-03-15", "2024-06-17", "2026-12-21"])
@pytest.mark.parametrize("name", ["universe", "stars"])
def test_past_year_matches_the_daily_prices(con, name, day):
    cur = db.screen(con, name, day=day)
    cols = [c[0] for c in cur.description]
    key, ret = cols.index("cik" if name == "universe" else "asset"), cols.index("ret")
    said = {int(r[key]): r[ret] for r in cur.fetchall() if str(r[key]).isdigit() and r[ret] is not None}
    true = dict(con.execute("""
        WITH m AS (SELECT cik, max(known_since) AS last FROM t_month WHERE known_since <= CAST($day AS DATE) GROUP BY cik)
        SELECT cik, arg_max(close * factor, known_since) / arg_max(close * factor, known_since) FILTER (WHERE known_since <= last - 365) - 1
        FROM t_close JOIN m USING (cik) WHERE known_since <= last AND known_since > last - 380 GROUP BY cik""", {"day": day}).fetchall())
    gaps = [abs(v - true[c]) for c, v in said.items() if true.get(c) is not None]
    assert len(gaps) > 2_000
    assert statistics.median(gaps) < 0.03
