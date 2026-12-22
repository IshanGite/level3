"""REWIND's Rust engine against plain SQL: same day, same market, to the last bit.

The engine keeps the market up to date by applying only what changed between two days. The SQL
rebuilds each day from nothing. They share no code, so agreement on every instrument is the proof.
"""
from __future__ import annotations

import datetime as dt
import gzip
import random
import shutil
import subprocess
from collections import defaultdict

import pytest

import db
import tape

FIRST, LAST = dt.date(2022, 10, 24), dt.date(2026, 12, 21)


def days() -> list[str]:
    """Quarter-ends and the busiest filing days, the ends of the file, and 60 random days, shuffled
    so the engine has to jump both ways."""
    con = db.connect()
    busy = [r[0] for r in con.execute("""SELECT known_since FROM claims WHERE kind IN ('loan', 'share')
        GROUP BY 1 ORDER BY count(*) DESC, 1 LIMIT 15""").fetchall()]
    r = random.Random(3)
    some = [FIRST + dt.timedelta(r.randrange((LAST - FIRST).days)) for _ in range(60)]
    every = sorted({FIRST, LAST, *busy, *(b - dt.timedelta(1) for b in busy), *some})
    r.shuffle(every)
    return [d.isoformat() for d in every]


@pytest.fixture(scope="module")
def engine(tmp_path_factory):
    if not shutil.which("cargo"):
        pytest.skip("needs cargo")
    raw = tmp_path_factory.mktemp("tape") / "t"
    raw.write_bytes(gzip.decompress(tape.OUT.read_bytes()))
    want = days()
    out = subprocess.run([tape.cargo(), "at", raw, *want], check=True, capture_output=True, text=True).stdout
    rows, totals = defaultdict(dict), {}
    for line in out.splitlines():
        day, key, *c = line.split("\t")
        if key.startswith("*"):
            totals[day, key[1:]] = tuple(map(int, c))
        else:
            cls, quotes, holders, median, low, high, cents = c
            rows[day][key, cls] = (int(quotes), int(holders), float(median), float(low), float(high), int(cents))
    return want, rows, totals


def test_every_instrument_equals_sql(engine):
    want, rows, totals = engine
    con, checked = db.connect(), 0
    for day in want:
        sql = db.screen(con, "market", day=day).fetchall()
        assert rows[day] == {(a, c): (q, h, m, lo, hi, int(usd)) for _, a, c, q, h, m, lo, hi, usd, _, _ in sql}, day
        for kind in ("loan", "share"):
            r = [x for x in sql if x[0] == kind]
            two = [x for x in r if x[4] > 1]
            assert totals[day, kind] == (
                sum(x[3] for x in r), len(r), sum(int(x[8]) for x in r), sum(int(x[9]) for x in r),
                len(two), sum(int(x[8]) for x in two), sum(int(x[10]) for x in two)), (day, kind)
        checked += len(sql)
    assert checked > 100_000     # enough instrument-days for agreement to mean something


def test_the_tape_is_current(tmp_path, monkeypatch):
    """The committed file is exactly what the pipeline makes from today's claims."""
    if not shutil.which("cargo"):
        pytest.skip("needs cargo")
    committed = gzip.decompress(tape.OUT.read_bytes())
    monkeypatch.setattr(tape, "OUT", tmp_path / "t.gz")
    tape.main()
    assert gzip.decompress((tmp_path / "t.gz").read_bytes()) == committed
