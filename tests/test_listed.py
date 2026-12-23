"""Listed-company figures against numbers known from outside this project."""
import datetime as dt

import pytest

import db

AAPL, NVDA, SVB = 320193, 1045810, 719739


@pytest.fixture(scope="module")
def con():
    return db.connect(None, db.ROOT / "data/public/listed")


def rows(con, name, **p):
    cur = db.screen(con, name, **p)
    cols = [c[0] for c in cur.description]
    return [dict(zip(cols, r)) for r in cur.fetchall()]


def test_silicon_valley_bank_last_close(con):
    last = rows(con, "stock", day="2023-03-09", cik=SVB)[-1]
    assert last["day"] == dt.date(2023, 3, 9) and last["close"] == pytest.approx(106.04, abs=0.005)


def test_a_split_does_not_reach_back(con):
    """Nvidia split 10:1 on 10 June 2024. Seen the week before, its price is still in the old shares."""
    before = {r["day"]: r for r in rows(con, "stock", day="2024-06-07", cik=NVDA)}
    after = {r["day"]: r for r in rows(con, "stock", day="2024-06-28", cik=NVDA)}
    day = max(d for d in before if d in after)
    assert before[day]["close"] == pytest.approx(before[day]["paid"])
    assert before[day]["close"] / after[day]["close"] == pytest.approx(10)
    assert before[day]["cap"] == pytest.approx(after[day]["cap"])          # market value never moves for a split


def test_apple_year(con):
    fa = {(r["line"], r["span"], r["as_of"]): r for r in rows(con, "fa", day="2026-12-21", cik=AAPL)}
    assert fa["revenue", "12M", dt.date(2023, 9, 30)]["value"] == 383_285e6
    assert fa["net", "12M", dt.date(2023, 9, 30)]["value"] == 96_995e6


def test_screen_covers_the_market_on_any_day(con):
    for day, most in (("2021-06-30", AAPL), ("2023-03-09", AAPL)):
        u = rows(con, "universe", day=day)
        assert len(u) > 4000 and u[0]["cik"] == most
        assert len({r["cik"] for r in u}) == len(u)


def test_figma_was_marked_at_a_quarter_of_its_first_close(con):
    x = [r for r in rows(con, "crossover", day="2026-12-21", asset="share:figma") if r["as_of"] == dt.date(2025, 6, 30)]
    assert x and all(r["entry"] == pytest.approx(27.86, abs=0.01) and r["open"] == pytest.approx(115.5) for r in x)
    assert not rows(con, "crossover", day="2025-08-01", asset="share:figma")      # not knowable until the funds filed again


def test_a_company_has_one_market_value_whichever_screen_shows_it(con):
    """Nvidia's accounts to October 2026 came out on 9 December, after its newest free price: both screens must use them."""
    listed = {r["cik"]: r for r in rows(con, "universe", day="2026-12-21")}
    for cik in (NVDA, 789019, 320193, 1341439):
        last = rows(con, "stock", day="2026-12-21", cik=cik)[-1]
        assert last["cap"] == pytest.approx(listed[cik]["cap"], rel=1e-5)
        assert last["revenue"] == pytest.approx(listed[cik]["revenue"])
