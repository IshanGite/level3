"""TODAY: the published score comes out again from the shipped data, the shipped SQL and the frozen model."""
import datetime as dt
import pathlib
import re
import shutil
import subprocess

import pytest

import today_rows

ROOT = pathlib.Path(__file__).resolve().parents[1]
RECORD = (ROOT / "web/src/today/record.ts").read_text()


def said(kind, field):
    block = re.search(rf"^  {kind}: \{{(.*?)\}},$", RECORD, re.S | re.M)[1]
    return float(re.search(rf"\b{field}: (-?[\d.]+)", block)[1])


@pytest.fixture(scope="module")
def scorer(tmp_path_factory):
    if not shutil.which("cargo"):
        pytest.skip("needs Rust")
    subprocess.run(["cargo", "build", "--release", "--quiet"], cwd=ROOT / "today", check=True)
    rows = tmp_path_factory.mktemp("today") / "rows.txt"
    assert today_rows.write("2026-09-30", rows) > 80_000
    start = (dt.date.fromisoformat(re.search(r'TEST_FROM = "(.*?)"', RECORD)[1]) - today_rows.ZERO).days
    return lambda kind, how: subprocess.run([ROOT / "today/target/release/fit", rows, str(start), "99999", kind, how], capture_output=True, text=True, check=True).stdout


@pytest.mark.parametrize("kind,letter", [("loan", "L"), ("share", "S")])
def test_the_published_score_comes_out_again(scorer, kind, letter):
    # "frozen" scores the model; "now" scores the calls the screen itself makes. They must be the same calls.
    n, same, other, model, better = re.search(r"given: (\d+) filings, error no change ([\d.]+), other holder ([\d.]+), model ([\d.]+), better by ([\d.]+)%", scorer(letter, "frozen")).groups()
    assert (int(n), float(same), float(other), float(model)) == tuple(said(kind, f) for f in ("filings", "same", "other", "model"))
    assert float(better) == pytest.approx(100 * said(kind, "better"))
    n2, same2, model2 = re.search(r"own calls: (\d+) filings, error no change ([\d.]+), .*?model ([\d.]+)", scorer(letter, "now")).groups()
    assert (n2, same2, model2) == (n, same, model)
