"""The figures behind the pictures in the guide, taken from the same tables and engines as the screens they explain.

The guide opens before the database engine has loaded, so it reads these few hundred kilobytes instead.
tests/test_guide.py works each one out again and compares.
"""
from __future__ import annotations

import json
import subprocess
import tempfile
from collections import Counter
from pathlib import Path

import db
from snapshot import DAY

OUT = db.ROOT / "data/public/guide.json"
LISTED = db.ROOT / "data/public/listed"
APPLE, NVIDIA = 320193, 1045810
FAIL, STARS, DOTS = 5, 2600, 1100        # funds to break; companies on the map; borrowers drawn
SVB_DAY = "2022-11-30"


def rows(con, name, **p):
    cur = db.screen(con, name, **p)
    names = [d[0] for d in cur.description]
    return [dict(zip(names, r)) for r in cur.fetchall()]


def weekly(con, cik, start):
    """The last close of each week, in today's shares."""
    return [[str(d), round(p, 2)] for d, p in con.execute(
        """SELECT max(known_since), arg_max(close * factor, known_since) / (SELECT arg_max(factor, known_since) FROM t_close WHERE cik = $cik)
           FROM t_close WHERE cik = $cik AND known_since >= $start GROUP BY date_trunc('week', known_since) ORDER BY 1""",
        {"cik": cik, "start": start}).fetchall()]


def shock(con):
    """The fewest borrowers whose failure breaks FAIL funds: the engine's own answer to SHOCK 5, nothing got back."""
    funds = [r for r in rows(con, "lenders", day=DAY) if r["kept"]]
    held = rows(con, "holdings", day=DAY)
    names = sorted({h["borrower"] for h in held})
    fund, name = {r["cik"]: i for i, r in enumerate(funds)}, {n: i for i, n in enumerate(names)}
    sheet = [(r["assets"] or 0, (r["assets"] or 0) - (r["liabs"] or 0), r["debt"] or 0) for r in funds]
    text = [f"{len(funds)} {len(names)}"] + [f"{a!r} {e!r} {d!r}" for a, e, d in sheet] + [f"{fund[h['cik']]} {name[h['borrower']]} {h['value']!r}" for h in held]
    with tempfile.TemporaryDirectory() as tmp:
        book = Path(tmp) / "book.txt"
        book.write_text("\n".join(text))
        said = subprocess.run([db.ROOT / "shock/target/release/break", book, "0", str(FAIL), "60"], capture_output=True, text=True, check=True).stdout
    if "done true" not in said:
        raise SystemExit("the search did not finish:\n" + said)
    failed = json.loads(next(x for x in said.splitlines() if x.startswith("set: ")).removeprefix("set: "))
    lost = [0.0] * len(funds)
    for h in held:
        if name[h["borrower"]] in failed:
            lost[fund[h["cik"]]] += h["value"]
    # Assets for each dollar of debt, before and after. The law stops a fund borrowing more under 1.5.
    cover = [[round(a and (e + d) / d, 4), round((e + d - lost[i]) / d, 4)] if d else [None, None] for i, (a, e, d) in enumerate(sheet)]
    total, count = Counter(), Counter()
    for h in held:
        total[h["borrower"]] += h["value"]
        count[h["borrower"]] += 1
    shown = [n for n, _ in total.most_common(DOTS)]
    shown += [names[j] for j in failed if names[j] not in shown]
    at = {n: i for i, n in enumerate(shown)}
    home = {}                                # the fund with the most in it, so a dot can sit near its main lender
    for h in held:
        if h["borrower"] in at and h["value"] > home.get(h["borrower"], (0, 0))[0]:
            home[h["borrower"]] = (h["value"], fund[h["cik"]])
    return {"k": FAIL, "funds": [r["name"] for r in funds], "cover": cover, "borrowers": len(names),
            "dots": [[n, round(total[n] / 1e6, 1), count[n], home[n][1]] for n in shown], "failed": [at[names[j]] for j in failed],
            "links": [[fund[h["cik"]], at[h["borrower"]], round(h["value"] / 1e6, 2)] for h in held if name[h["borrower"]] in failed]}


def stars(con):
    """The companies with the most money in them on the newest map, and every private one."""
    all_ = rows(con, "stars", day=DAY)
    known = {r[0]: r for r in json.loads((LISTED / "companies.json").read_text())["rows"]}
    label = {a[1]: a[2] for a in json.loads((db.ROOT / "data/public/directory.json").read_text())["assets"]}
    out = []
    for s in sorted(all_, key=lambda s: -(s["value"] or 0)):
        listed = s["asset"].isdigit()
        c = known.get(int(s["asset"])) if listed else None
        if (listed and not c) or not s["value"]:
            continue                         # index funds and foreign listings have no industry to colour by
        out.append([s["x"], s["y"], s["z"], c[2] if c else label.get(s["asset"], s["asset"]), c[1] if c else "", c[3] if c else (-1 if s["asset"].startswith("share:") else -2), s["holders"]])
    listed = [r for r in out if r[5] >= 0][:STARS - 400]
    private = [r for r in out if r[5] < 0][:STARS - len(listed)]
    return {"all": len(all_), "rows": listed + private}


def build():
    con = db.connect(listed=LISTED)
    seen = {r["asset"]: r["outcome"] for r in rows(con, "first", day=DAY)}
    months = con.execute("SELECT DISTINCT months FROM t_curve ORDER BY 1").fetchall()
    terms = [m for (m,) in months if m in (3, 6, 12, 24, 36, 60, 84, 120, 240, 360)]
    curve = con.execute(f"""SELECT known_since, {', '.join(f'max(yield) FILTER (months = {m})' for m in terms)} FROM t_curve
        WHERE known_since IN (SELECT max(known_since) FROM t_curve GROUP BY date_trunc('month', known_since)) GROUP BY 1 ORDER BY 1""").fetchall()
    days = con.execute("SELECT known_since, fresh[1] FROM t_factor WHERE known_since > (SELECT min(known_since) FROM t_factor) ORDER BY 1").fetchall()
    # A fourth quarter is never filed on its own: it is the year less the nine months before it, as FA works it out.
    sales = con.execute("""WITH f AS (SELECT span, as_of, min(known_since) AS known, arg_max(value, known_since) AS value FROM t_fact
            WHERE cik = ? AND line = 'revenue' GROUP BY ALL)
        SELECT as_of, known, value FROM f WHERE span = '3M'
        UNION ALL SELECT y.as_of, y.known, y.value - n.value FROM f y JOIN f n ON y.span = '12M' AND n.span = '9M' AND y.as_of - n.as_of BETWEEN 84 AND 98
        WHERE NOT EXISTS (FROM f q WHERE q.span = '3M' AND q.as_of = y.as_of) ORDER BY 1""", [NVIDIA]).fetchall()
    return {
        "day": DAY,
        "apple": weekly(con, APPLE, "2022-10-01"),
        "nvidia": {"weeks": weekly(con, NVIDIA, "2019-01-01"), "sales": [[str(a), str(k), v] for a, k, v in sales]},
        "first": dict(sorted(Counter(seen.values()).items())),
        "shock": shock(con),
        "banks": {"day": SVB_DAY, "rows": [[r["asset_name"], round(r["loss_to_equity"], 4)] for r in rows(con, "bank", day=SVB_DAY, max_age_days=200, min_assets=50e9)]},
        "curve": {"terms": [m / 12 for m in terms], "rows": [[str(r[0]), *r[1:]] for r in curve]},
        "days": [[str(d), round(v, 5)] for d, v in days],
        "stars": stars(con),
    }


if __name__ == "__main__":
    OUT.write_text(json.dumps(build(), separators=(",", ":"), ensure_ascii=False))
    print(OUT, OUT.stat().st_size)
