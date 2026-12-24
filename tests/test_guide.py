"""The guide's pictures are drawn from a saved file. Each figure in it is worked out again here, another way."""
from __future__ import annotations

import datetime as dt
import json
import re
from fractions import Fraction

import pytest

import db
from snapshot import DAY

LISTED = db.ROOT / "data/public/listed"
G = json.loads((db.ROOT / "data/public/guide.json").read_text())
WORDS = (db.ROOT / "web/src/guide/words.ts").read_text()


@pytest.fixture(scope="module")
def con():
    return db.connect(listed=LISTED)


def rows(con, name, **p):
    cur = db.screen(con, name, **p)
    names = [d[0] for d in cur.description]
    return [dict(zip(names, r)) for r in cur.fetchall()]


@pytest.mark.parametrize("name,cik,saved,start", [("apple", 320193, G["apple"], "2022-10-01"), ("nvidia", 1045810, G["nvidia"]["weeks"], "2019-01-01")])
def test_weekly_prices(con, name, cik, saved, start):
    """Day by day in Python: the last close of each week, on today's share count. The newest is the close as filed."""
    days = con.execute("SELECT known_since, close, factor FROM t_close WHERE cik = ? AND known_since >= CAST(? AS DATE) ORDER BY 1", [cik, start]).fetchall()
    last = {}
    for d, close, factor in days:
        last[d.isocalendar()[:2]] = (str(d), close * factor / days[-1][2])
    assert [d for d, _ in saved] == [d for d, _ in last.values()]
    assert all(abs(p - q) < 0.006 for (_, p), (_, q) in zip(saved, last.values()))
    assert saved[-1][1] == round(days[-1][1], 2)


def test_four_quarters_make_a_year(con):
    """No quarter is skipped, and any four in a row add up to the year filed on its own."""
    year = dict(con.execute("SELECT as_of, arg_max(value, known_since) FROM t_fact WHERE cik = 1045810 AND line = 'revenue' AND span = '12M' GROUP BY 1").fetchall())
    q = [(dt.date.fromisoformat(a), v) for a, _, v in G["nvidia"]["sales"]]
    assert all(84 <= (b[0] - a[0]).days <= 98 for a, b in zip(q, q[1:])) and q[-1][0] == dt.date(2026, 10, 25)
    sums = {q[i][0]: sum(v for _, v in q[i - 3:i + 1]) / year[q[i][0]] for i in range(3, len(q)) if q[i][0] in year}
    assert len(sums) == 8 and all(abs(x - 1) < 0.002 for x in sums.values())
    assert all(known > as_of for as_of, known, _ in G["nvidia"]["sales"])


def test_the_failures_break_five_funds_and_none_can_be_spared(con):
    """In whole fractions, straight from the filed holdings, with no part of the engine."""
    s = G["shock"]
    failed = {s["dots"][i][0] for i in s["failed"]}
    funds = {r["cik"]: r for r in rows(con, "lenders", day=DAY) if r["kept"]}
    held = rows(con, "holdings", day=DAY)
    floor = Fraction(3, 2)

    def broken(names):
        lost = dict.fromkeys(funds, Fraction(0))
        for h in held:
            if h["borrower"] in names:
                lost[h["cik"]] += Fraction(h["value"])
        out = set()
        for cik, r in funds.items():
            if r["debt"]:
                net, debt = Fraction(r["assets"]) - Fraction(r["liabs"]) + Fraction(r["debt"]), Fraction(r["debt"])
                if net >= floor * debt > net - lost[cik]:
                    out.add(r["name"])
        return out

    assert len(failed) == 9 and len(broken(failed)) == s["k"] == 5
    assert all(len(broken(failed - {one})) < 5 for one in failed)
    assert s["borrowers"] == len({h["borrower"] for h in held}) and s["funds"] == [r["name"] for r in funds.values()]
    assert {s["funds"][f] for f, _, _ in s["links"]} >= broken(failed)


def test_banks_and_rates_are_the_filed_ones(con):
    top, share = G["banks"]["rows"][0]
    assert "Silicon Valley" in top and round(share * 100) == 103 and len(G["banks"]["rows"]) == 30
    terms = G["curve"]["terms"]
    filed = {(str(d), m): y for d, m, y in con.execute('SELECT known_since, months, yield FROM t_curve').fetchall()}
    for day, *ys in G["curve"]["rows"]:
        assert ys == [filed[day, round(t * 12)] for t in terms]
        assert not any((day[:7], round(t * 12)) == (d[:7], m) and d > day for t in terms[:1] for d, m in filed)     # the last day of its month
    assert len({r[0][:7] for r in G["curve"]["rows"]}) == len(G["curve"]["rows"])


def test_days_and_map(con):
    days = {d: v for d, v in G["days"]}
    assert min(days, key=days.get) == "2020-03-16" and len(days) == con.execute("SELECT count(*) - 1 FROM t_factor").fetchone()[0]
    stars = rows(con, "stars", day=DAY)
    where = {(round(s["x"], 3), round(s["y"], 3), round(s["z"], 3)) for s in stars}
    assert G["stars"]["all"] == len(stars) and all((round(x, 3), round(y, 3), round(z, 3)) in where for x, y, z, *_ in G["stars"]["rows"])


def test_who_cut_first(con):
    """Its own count of what FIRST shows."""
    seen = {}
    for r in rows(con, "first", day=DAY):
        seen[r["asset"]] = r["outcome"]
    assert G["first"] == {k: list(seen.values()).count(k) for k in set(seen.values())}


def test_figures_written_in_the_words(con):
    one = lambda sql: con.execute(sql).fetchone()[0]
    typed = lambda pattern: {int(x.replace(",", "")) for x in re.findall(pattern, WORDS)}
    assert typed(r"([\d,]+) (?:public|listed) companies") == {one("SELECT count(DISTINCT cik) FROM t_close")}
    assert typed(r"([\d,]+) marks on 12 companies") == {one("SELECT count(*) FROM t_cross")}
    first = con.execute("SELECT asset, any_value(open), median(value / shares) FROM (SELECT * FROM t_cross QUALIFY as_of = max(as_of) OVER (PARTITION BY asset)) GROUP BY 1").fetchall()
    assert len(first) == 12
    assert (dt.date(2023, 3, 10) - dt.date(2022, 11, 30)).days == 100 and "failed 100 days later" in WORDS
    # A share price needs a trade somebody failed to settle that day, so about a third of active companies have one.
    seen, active = con.execute("""SELECT avg(n), any_value(a) FROM (SELECT known_since, count(*) n FROM t_close WHERE known_since >= '2026-01-01' GROUP BY 1),
        (SELECT count(DISTINCT cik) a FROM t_close WHERE known_since >= '2026-01-01')""").fetchone()
    assert 0.25 < seen / active < 0.42 and "about a third of companies on a given day" in WORDS
