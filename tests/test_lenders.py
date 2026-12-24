"""The loan lists behind SHOCK. A heading read as a borrower would be the first thing a worst-case search picks."""
import sys
from pathlib import Path

import duckdb
import pytest

ROOT = Path(__file__).parents[1]
sys.path.insert(0, str(ROOT / "pipeline"))
from lenders import borrowers, ratio, spell  # noqa: E402

LISTED = ROOT / "data/public/listed"


@pytest.mark.parametrize("row", ["united states", "investments united states", "investment 1st lien debt", "non control non affiliate investments", "partnership interests",
                                 "household durables first debt", "short term investments", "investments in securities 193 86", "credit fund", "capital goods", "warrants"])
def test_a_heading_is_not_a_borrower(row):
    assert borrowers({row: 5e8, "medallia": 1e7}) == {"medallia": 1e7}


def test_one_borrower_under_its_labels_is_added_up():
    assert borrowers({"pfanstiehl": 20.0, "pfanstiehl common equity": 70.0, "sfeg common stock": 5.0, "sfeg term debt": 6.0}) == {"pfanstiehl": 90.0, "sfeg": 11.0}
    assert borrowers({"credit opportunities jv credit opportunities jv": 3.0, "h f z capital": 1.0, "hfz capital": 2.0}) == {"credit opportunities jv": 3.0, "hfz capital": 3.0}


def test_an_industry_is_cut_only_where_the_filing_writes_one_after_every_name():
    assert borrowers({"lexitas commercial professional services": 1.0, "lipari foods consumer staples distribution retail": 2.0}) == {"lexitas": 1.0, "lipari foods": 2.0}
    plain = {f"borrower {c}x": 1.0 for c in "abcdefghi"} | {"higginbotham insurance": 2.0}
    assert borrowers(plain) == plain


def test_the_same_dollars_under_a_longer_name_count_once():
    assert borrowers({"middle market lender": 190.5, "investment vehicle middle market lender": 190.5, "zendesk": 190.5}) == {"middle market lender": 190.5, "zendesk": 190.5}


def test_ratio_reads_every_way_filers_write_it():
    assert [ratio(x) for x in (1.88, 188, 1880, 0, None, 0.4)] == [1.88, 1.88, 1.88, None, None, None]


def test_names_are_spelled_as_the_funds_spell_them():
    assert spell("GLADSTONE INVESTMENT CORPORATION\\DE") == "Gladstone Investment Corporation"
    assert spell("WTI FUND XI, INC.") == "WTI Fund XI, Inc."


def test_every_kept_fund_adds_up_and_owes_less_than_it_owns():
    q = lambda s: duckdb.sql(s.replace("lender", f"'{LISTED}/lender.parquet'").replace("position", f"'{LISTED}/position.parquet'")).fetchall()  # noqa: E731
    assert q("SELECT count(*) FROM lender WHERE kept AND (share NOT BETWEEN 0.8 AND 1.05 OR debt < 0 OR liabs >= assets OR known_since <= as_of)") == [(0,)]
    assert q("SELECT count(*) FROM (SELECT cik, as_of FROM lender WHERE kept GROUP BY ALL HAVING count(*) > 1)") == [(0,)]
    off = q("SELECT max(abs(l.named - p.v)) FROM (SELECT * FROM lender WHERE kept) l JOIN (SELECT cik, as_of, known_since, sum(value) v FROM position GROUP BY ALL) p USING (cik, as_of, known_since)")
    assert off[0][0] < 1
    assert q("SELECT count(*) FROM (SELECT * FROM lender WHERE kept) l ANTI JOIN position p USING (cik, as_of, known_since)") == [(0,)]
