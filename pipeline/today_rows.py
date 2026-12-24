"""The rows behind TODAY, for the scorer in today/, through the same SQL the screen runs.

    python pipeline/today_rows.py 2026-09-30 /tmp/rows.txt
    cd today && cargo run --release -- /tmp/rows.txt 2465 9999 L frozen     # L loans, S shares; day 2465 is 2025-10-01

A line a filing: L or S, asset, line, class, firm, the day it describes, the day it became public (days since 2019),
log of the value, log of the size, and the day the holder's next filing should describe.
"""
import datetime as dt
import math
import pathlib
import sys

import db

ZERO = dt.date(2019, 1, 1)


def write(until: str, out: pathlib.Path) -> int:
    cur = db.screen(db.connect(), "today", day=until, asset="")
    at = {c[0]: i for i, c in enumerate(cur.description)}
    rows = cur.fetchall()
    days = lambda r, c: (r[at[c]] - ZERO).days  # noqa: E731
    out.write_text("".join(
        f"{'L' if r[at['kind']] == 'loan' else 'S'} {r[at['asset_id']]} {r[at['line_id']]} {r[at['class_id']]} {r[at['firm_id']]} "
        f"{days(r, 'as_of')} {days(r, 'known_since')} {math.log(r[at['value']]):.9g} {math.log(r[at['weight']]):.6g} {days(r, 'next')}\n"
        for r in rows))
    return len(rows)


if __name__ == "__main__":
    print(write(sys.argv[1], pathlib.Path(sys.argv[2])), "rows")
