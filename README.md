# Level 3

**A terminal for assets that have no market price.** Bloomberg shows what things trade at. Private loans, startup shares and the
bonds a bank holds to maturity don't trade. They only have *claims*: a fund says a share is worth $223, a lender says a loan is
worth 68 cents on the dollar, a bank mentions a hidden loss in a footnote. Level 3 collects 182,631 of those claims from SEC
filings and rebuilds what the public could have known on any day.

### [Open the live terminal →](https://ishangite.github.io/level3/)

No install, no login, no server: two Rust engines and a SQL database run inside your browser tab.

![Every private loan and share value on one day, beside two order books built from filings](docs/img/rewind.jpg)

"Level 3" is the accounting term for assets with no observable price. It is also the name of the market-data feed that shows
every order in a book. These assets have no order book, so this builds one out of what their owners filed.

## Six things to try

| Key or command | What you get |
|---|---|
| `6` **REWIND** | Every loan value in the data since October 2022, and private-share value since October 2024, on any day you choose. Press play and watch a market that nobody can see arrive, move and expire. **CHECK AGAINST SQL** rebuilds the day a second way and compares every figure |
| [`WORTH databricks`](https://ishangite.github.io/level3/#d=2026-12-21&f=p1&l=p1:WORTH%20databricks) | You own shares or options in a private company. What do the funds that hold it tell the SEC one share is worth? What you type stays in your browser |
| [`FIRST`](https://ishangite.github.io/level3/#d=2026-12-21&f=p1&l=p1:FIRST) | One lender cuts a loan while every other lender still calls it healthy. Did they follow? |
| [`BOOK medallia`](https://ishangite.github.io/level3/#d=2026-12-21&f=p1&l=p1:BOOK%20medallia) | An order book made of opinions: each filed value rests at its price until that holder files again |
| [`DEAL chime ASOF 2025-06-12`](https://ishangite.github.io/level3/#d=2025-06-12&f=p1&l=p1:DEAL%20chime) | Who gets what when a startup is sold or listed, computed from its charter, with every sentence priced |
| `4` **SVB 2022** | Large banks ranked by hidden bond losses on 30 November 2022. Silicon Valley Bank is first of 30, at 103% of its equity. It failed 100 days later |

`/` opens the command line, `1`–`7` switch desks, and the address bar always holds the exact view, so any link reopens it.

The bank desk is hindsight: it shows what was public, it did not forecast the failure.

## The engineering

```mermaid
flowchart LR
  A[SEC filings<br/>bank reports, fund holdings,<br/>lender schedules, prospectuses] --> B[Python + Polars<br/>one row per claim,<br/>stamped with the day<br/>it became public]
  B --> C[(claims.parquet<br/>2.8 MB)]
  B --> D[(tape.l3t<br/>1.05 MB)]
  E[Deal contracts<br/>in a small language] --> F
  subgraph Browser
    C --> G[DuckDB, WebAssembly<br/>SQL behind one clock]
    D --> H[Rewind, Rust<br/>time-travel engine]
    F[Waterfall, Rust<br/>contract engine]
    G --> I[React + canvas]
    H --> J[WebGL2]
    F --> I
  end
  G <-. same answer, two ways .-> H
```

### One clock, proven not to leak

Every claim carries the day it became public, and every screen is a SQL file that can only read `visible(:day)`. The test copies
each claim to the day after the clock, multiplies its value by 1,000 and requires every screen's answer to stay the same.
Then it runs copies of the screens with the clock removed, which **must fail**. That proves the test can catch a leak.

### Rewind: a time-travel engine

A custom compressed file and an index of changes, so moving the clock applies only the net difference between two days, in either
direction. Totals are kept in whole cents with 128-bit integers, so a million steps back and forth accumulate no rounding error,
and each state has a hash. The same markets are computed independently in SQL: **221,012 instrument-days over 89 days, all equal**.

Measured on an Apple M4, native, single thread:

| | Real data, 83,016 values | 100 copies, 8.3 million values |
|---|---:|---:|
| One day forward, 99th percentile | 0.25 ms | 21 ms |
| Jump to a random day, median | 0.7 ms | 77 ms |
| Jump to a random day, 99th percentile | 1.6 ms | 146 ms |
| All 1,437 days in order | 16 ms | 1.6 s |

Most days have no filings, so a *median* one-day step (0.2 microseconds) flatters the engine; use the 99th percentile. The
packed file is about the size of the same rows in Parquet. The gain is speed, not space.

### Waterfall: a contract engine

Startup share classes are contracts: who is paid first, who converts, who is protected if the listing price is low. Waterfall
(Rust, no dependencies, 81 KB compressed) reads them in a small language and:

- pays every class at any company value, in a sale or a listing;
- deletes each sentence in turn, to show what those words are worth and who pays for them;
- tests whether a fund's published values can all be right at once and, if not, shows the combination that proves it;
- builds the highest bid a buyout fund could afford.

Checked against what the companies later published: ServiceTitan's prospectus states how many common shares four of its classes
receive at the $71 listing price, and the engine gives the same number for all four. Chime's total conversion comes out two shares
short of 258,667,836.

![What a private share is worth to the funds that own it, and which lender cut a loan first](docs/img/worth.jpg)

## What FIRST found

With everything filed so far, 65 of 330 shared loans had been cut below 90. In 17, exactly one lender cut alone. In 10 of those another
lender later followed, in 3 nobody has, and 4 are too recent to tell. The rest were cut together, were already low when first seen,
or had only one quote. That is far too few cases to say any lender is better at this, and it is not a trading signal.

## Run it

```sh
cd web && npm install && npm run dev     # Node 24
```

```sh
python -m venv .venv && .venv/bin/pip install -r requirements.txt
.venv/bin/python -m pytest -q            # 145 tests, 1 skipped without the raw SEC files; needs Rust
cd web && npm test && npm run engine     # browser tests, both Rust crates' tests, WebAssembly builds
```

| Folder | What is in it |
|---|---|
| `pipeline/` | SEC filings to one table. Loan values come from my earlier project, [trapdoor-marks](https://github.com/IshanGite/trapdoor-marks). Rebuilding from scratch needs that repository and about 3.4 GB of SEC downloads; the finished data is included here |
| `sql/` | The screens. The same files run in the browser and in the tests |
| `rewind/`, `engine/` | The two Rust engines |
| `web/` | The terminal |
| `tests/` | The clock test, engine against SQL, recounts of screens without SQL |

## Limits

- Filed values are opinions. A contradiction is a question to ask, not free money.
- Loan and share filings run to the end of September 2026, bank filings to 18 December 2026. The terminal does not update itself.
- About half of the private-share holdings name no share class. Funds of one manager often share one price, so 84 funds are fewer
  than 84 opinions.
- Some funds put dollars where the share count goes, which makes every "share" worth exactly $1. Those rows stay in the data but do
  not set prices in `BOOK` or `WORTH`.
- `DEAL` covers three companies. Uncertainty, the chance of a listing and the buyout plan are assumptions the reader sets.
- The first visit downloads roughly 12 MB: 8 MB of database engine, 2.6 MB of claims. The opening screen appears before that finishes.
- Tested in Chrome. Nothing here is investment advice.

Licensed under [MIT](LICENSE-MIT) or [Apache-2.0](LICENSE-APACHE), at your option. SEC filings are public records.
