"""FIRST: when one lender cuts a loan alone, do the others follow? Recounted here without SQL."""
import collections, sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).parents[1] / "pipeline"))
import db


@pytest.mark.parametrize("day", ["2024-03-01", "2025-07-01", "2026-12-21"])
def test_outcomes_recounted_by_hand(day):
    con = db.connect()
    cur = db.screen(con, "first", day=day)
    names = [c[0] for c in cur.description]
    got, drawn = collections.defaultdict(set), {}
    for r in cur.fetchall():
        r = dict(zip(names, r))
        got[r["asset"]].add(r["outcome"])
        drawn[r["asset"], r["holder"]] = [p.split(":") for p in r["path"].split(" ")]
    raw = con.execute("""SELECT asset, holder, as_of, value, weight FROM claims
        WHERE kind = 'loan' AND measure = 'price' AND weight > 0 AND known_since <= CAST(? AS DATE)""", [day]).fetchall()
    sums = collections.defaultdict(lambda: [0.0, 0.0])
    for a, h, q, v, w in raw:
        s = sums[a, h, q]; s[0] += v * w; s[1] += w
    loans = collections.defaultdict(lambda: collections.defaultdict(dict))
    for (a, h, q), (vw, w) in sums.items():
        loans[a][h][q] = vw / w
    want = {}
    for a, lenders in loans.items():
        low = {h: min((q for q, p in path.items() if p < 90), default=None) for h, path in lenders.items()}
        cuts = [q for q in low.values() if q]
        if len(lenders) < 2 or not cuts:
            continue
        q0 = min(cuts)
        there = [h for h in lenders if q0 in lenders[h]]
        first = [h for h in there if lenders[h][q0] < 90]
        others = [h for h in lenders if h not in first]
        changed = lambda h: low[h] is not None and min(lenders[h]) < low[h]
        want[a] = ("one quote" if len(there) < 2 else "together" if len(first) > 1 else "already low" if not changed(first[0])
                   else "followed" if any(changed(h) for h in others) else "alone" if any(max(lenders[h]) > q0 for h in others) else "too early")
    assert {a: {o} for a, o in want.items()} == dict(got)
    for (a, h), path in drawn.items():                       # the threads on the screen are every value that lender filed, in order
        assert [q for q, _ in path] == [str(q) for q in sorted(loans[a][h])]
        assert all(abs(float(p) - loans[a][h][q]) <= 0.0051 for (_, p), q in zip(path, sorted(loans[a][h])))
    print(day, collections.Counter(want.values()))
