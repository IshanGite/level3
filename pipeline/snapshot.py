"""Answers for the opening screen, worked out ahead of time with the same SQL files the browser runs.

The database engine is about 8 MB to download. With this file the first screen paints without it.
tests/test_screens.py checks that every saved answer equals a live run.
"""
from __future__ import annotations

import datetime as dt
import json
import re

import db

STATE = (db.ROOT / "web/src/desk/desks.ts").read_text()
DAY = re.search(r'TODAY = "([\d-]+)"', STATE).group(1)
OUT = db.ROOT / "data/public/boot.json"
OPENING = [
    ("wall", {}), ("cross", {}), ("ticker", dict(limit=60)), ("book", dict(asset="share:databricks")),
]


def cell(v):
    if isinstance(v, (dt.date, dt.datetime)):
        return v.isoformat()[:10]
    return v


def answer(con, name, params):
    cur = db.screen(con, name, **params)
    names = [d[0] for d in cur.description]
    rows = cur.fetchall()
    return {"names": names, "cols": [[cell(r[i]) for r in rows] for i in range(len(names))]}


def key(name, params):
    return name + "|" + json.dumps(dict(sorted(params.items())), separators=(",", ":"))


def build():
    con = db.connect()
    screens = {}
    for name, extra in OPENING:
        p = dict(day=DAY, **extra)
        screens[key(name, p)] = answer(con, name, p)
    # Counts of figures made public each week: the clock's skyline. Counts only, never values.
    weeks = con.execute("""SELECT kind, strftime(date_trunc('week', known_since), '%Y-%m-%d'), count(*)
                           FROM claims WHERE known_since >= DATE '2019-01-01' GROUP BY ALL ORDER BY ALL""").fetchall()
    newest = con.execute("SELECT max(known_since)::DATE::VARCHAR FROM claims").fetchone()[0]
    return {"day": DAY, "newest": newest, "weeks": weeks, "claims": con.execute("SELECT count(*) FROM claims").fetchone()[0], "screens": screens}


if __name__ == "__main__":
    OUT.write_text(json.dumps(build(), separators=(",", ":")))
    print(OUT, OUT.stat().st_size)
