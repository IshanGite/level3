"""Packs every loan and share value into the time-travel engine's file: data/public/tape.l3t.gz.

Run after claims.py:  .venv/bin/python pipeline/tape.py   (needs cargo)
The database hands over plain rows; the Rust crate in rewind/ does the packing and reads the result back.
"""
from __future__ import annotations

import gzip
import pathlib
import subprocess
import sys
import tempfile

import db

OUT = db.ROOT / "data/public/tape.l3t.gz"
CRATE = db.ROOT / "rewind"

# Filing order: the day it became public, then accession number. The engine breaks ties the same way.
# A holder keeps the name on its earliest filing, so no name comes from the future.
ROWS = """
SELECT kind, asset, asset_name, class, holder, arg_min(holder_name, (known_since, accession)) OVER (PARTITION BY holder),
       value, weight, as_of, known_since, cik, accession
FROM claims WHERE measure = 'price' AND kind IN ('loan', 'share') AND weight > 0
ORDER BY known_since, accession, asset, class, holder, detail, as_of, value, weight
"""


def cargo() -> pathlib.Path:
    subprocess.run(["cargo", "build", "--release", "--quiet"], cwd=CRATE, check=True)
    return CRATE / "target/release/rewind"


def main() -> None:
    rows = db.connect().execute(ROWS).fetchall()
    with tempfile.TemporaryDirectory() as tmp:
        tsv, raw = pathlib.Path(tmp, "rows.tsv"), pathlib.Path(tmp, "tape")
        # repr() of a float is the shortest text that reads back as the same 64 bits.
        text = "\n".join("\t".join(repr(c) if isinstance(c, float) else str(c) for c in r) for r in rows)
        if text.count("\t") != len(rows) * 11 or text.count("\n") != len(rows) - 1:
            sys.exit("a name contains a tab or a line break")
        tsv.write_text(text, encoding="utf-8")
        subprocess.run([cargo(), "build", tsv, raw], check=True)
        OUT.write_bytes(gzip.compress(raw.read_bytes(), 9, mtime=0))
    print(f"{len(rows):,} values, {OUT.stat().st_size:,} bytes compressed")


if __name__ == "__main__":
    main()
