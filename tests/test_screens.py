"""The bank gate, the shared parameter binder, and a reproducible build."""
from __future__ import annotations

import hashlib
import json
import pathlib
import re

import pytest

import claims
import db

HERE = pathlib.Path(__file__).parent


def rows(con, name, **params):
    cur = db.screen(con, name, **params)
    cols = [c[0] for c in cur.description]
    return [dict(zip(cols, r)) for r in cur.fetchall()]


def test_bank_gate():
    """30 November 2022, banks with $50bn+ of assets: Silicon Valley Bank first, at 103%, of 30.
    (It failed on 10 March 2023. This is hindsight: the screen is a lens, not a forecast.)"""
    r = rows(db.connect(), "bank", day="2022-11-30", max_age_days=200, min_assets=50e9)
    assert len(r) == 30
    top = r[0]
    assert top["asset"] == "bank:719739"
    assert round(top["loss_to_equity"] * 100) == 103
    assert top["accession"] == "0000719739-22-000081"       # the 10-Q for 30 September 2022
    assert str(top["known_since"]) == "2022-11-07"
    assert r[1]["loss_to_equity"] < 0.5                       # nobody else was close
    for x in r:                                               # every row opens its filing
        assert re.fullmatch(r"\d{10}-\d{2}-\d{6}", x["accession"])
        assert x["cik"] == int(x["asset"].split(":")[1])


def test_bank_gate_needs_the_filing():
    """The day before SVB's 10-Q was filed, its newest quarter was June, with a lower ratio."""
    r = rows(db.connect(), "bank", day="2022-11-06", max_age_days=200, min_assets=50e9)
    svb = next(x for x in r if x["asset"] == "bank:719739")
    assert str(svb["as_of"]) == "2022-06-30"


@pytest.mark.parametrize("case", json.loads((HERE / "bind_cases.json").read_text()))
def test_bind(case):
    assert db.bind(case["sql"], case["params"]) == (case["text"], case["values"])


def test_bind_missing_parameter():
    with pytest.raises(KeyError):
        db.bind("SELECT :day", {})


@pytest.mark.skipif(not (db.ROOT.parent / "trapdoor-marks/data/bdc").exists() or not (db.ROOT / "data/interim").exists(),
                    reason="needs the raw SEC downloads, which are not in the repository")
def test_build_is_reproducible(tmp_path):
    a = claims.build()
    b = claims.build()
    assert a.equals(b)
    for i, d in enumerate((a, b)):
        d.write_parquet(tmp_path / f"{i}.parquet", compression="zstd", compression_level=19,
                        row_group_size=16_384, statistics=True)
    h = [hashlib.sha256((tmp_path / f"{i}.parquet").read_bytes()).hexdigest() for i in (0, 1)]
    assert h[0] == h[1]


@pytest.mark.parametrize("title, issuer, want", [
    ("CHECKR INC SER E PREF", "CHECKR INC", "Series E"),
    ("CHECKR, INC. PREFERRED A-1   /", "CHECKR", "Series A-1"),
    ("OPENAI GROUP PBC A-2 PC PP", "OPENAI GROUP PBC", "Series A-2"),
    ("OPENAI GROUP PBC CL A-2 CV PFD (DRS)", "OPENAI GROUP PBC", "Series A-2"),
    ("Common Equity, Class A-2", None, "Common A-2"),
    ("TC0RNCX31", "CHECKR CVT PFD SR C PP", "Series C"),       # the title is an internal code
    ("CONVERTIBLE PREFERRED STOCK", "Acme Inc", ""),           # says preferred, not which
    ("Boxabl, Inc.", "Boxabl, Inc.", ""),
])
def test_share_class(title, issuer, want):
    assert claims.share_class(title, issuer) == want


def test_one_company_whatever_the_class_wording():
    names = ("CHECKR INC", "CHECKR CVT PFD SR C PP", "CHECKR INC. PP", "Checkr, Inc., Series E")
    assert {claims.issuer_key(n) for n in names} == {"checkr"}


def test_share_prices_are_prices():
    """A fund stake filed as one unit is not a $5m share, and a warrant is not a share."""
    con = db.connect()
    r = rows(con, "gap", day="2024-12-12", kind="share", min_holders=2, limit=5000)
    assert len(r) > 50
    assert all(x["class"] for x in r)
    tape = rows(con, "tape", day="2024-12-12", kind="share")
    assert len(tape) > 1000
    assert not [x["asset_name"] for x in tape if x["weight"] <= 1 and x["value"] > 1000]
    assert not [x["detail"] for x in tape if re.search(r"(?i)\bwts\b", x["detail"] or "")]


def test_saved_answers_equal_live_ones():
    """The first screen is painted from boot.json. It must say what the engine would have said."""
    import sys
    sys.path.insert(0, str(db.ROOT / "pipeline"))
    import snapshot
    assert json.loads(snapshot.OUT.read_text()) == json.loads(json.dumps(snapshot.build()))
