# Level 3

**A financial terminal for the whole market, including the part that has no price.** Shares, accounts, valuation, screening, options,
bonds and yield curves for 7,571 US-listed companies, joined to the side of the market that never trades: what private funds, lenders
and banks *say* their unpriced assets are worth. Every screen shows only what the public could have known on the day you pick.

### [Open the live terminal →](https://ishangite.github.io/level3/)

No install, no login, no server, no licence fee: three Rust engines, a small compiler and a SQL database run inside your browser tab.

![One company: price, accounts, a valuation you can argue with, and its owners](docs/img/company.jpg)

"Level 3" is the accounting term for assets with no observable price: private loans, startup shares, bonds a bank holds to maturity.
They only have *claims*. A fund says a share is worth $223, a lender says a loan is worth 68 cents on the dollar, a bank mentions a
hidden loss in a footnote. It is also the name of the market-data feed that shows every order in a book. These assets have no order
book, so this builds one out of 182,631 claims their owners filed.

## Things to try

**What makes it different**

| Key or command | What you get |
|---|---|
| [`CROSSOVER`](https://ishangite.github.io/level3/#d=2026-12-21&f=p1&l=p1:CROSSOVER) | Funds say what a private company is worth. Then it lists, and the market answers. 341 fund values against the first public close of 12 companies: 11 were marked below it. The middle fund had Figma at 23% of its first close |
| `6` **REWIND** | Every loan value in the data since October 2022, and private-share value since October 2024, on any day. Press play and watch a market nobody can see arrive, move and expire |
| [`SCREEN roe > 20% and leverage < 1`](https://ishangite.github.io/level3/#d=2026-12-21&f=p1&l=p1:SCREEN%20roe%20%3E%2020%25%20and%20leverage%20%3C%201) | Type any rule. It is compiled in your browser and tested on every company at every month end since 2019, 419,805 company-months, using only what had been filed by then |
| [`WORTH databricks`](https://ishangite.github.io/level3/#d=2026-12-21&f=p1&l=p1:WORTH%20databricks) | You own shares or options in a private company. What do the funds that hold it tell the SEC one share is worth? What you type stays in your browser |
| [`FIRST`](https://ishangite.github.io/level3/#d=2026-12-21&f=p1&l=p1:FIRST) | One lender cuts a loan while every other lender still calls it healthy. Did they follow? |
| [`BOOK medallia`](https://ishangite.github.io/level3/#d=2026-12-21&f=p1&l=p1:BOOK%20medallia) | An order book made of opinions: each filed value rests at its price until that holder files again |
| [`DEAL chime ASOF 2025-06-12`](https://ishangite.github.io/level3/#d=2025-06-12&f=p1&l=p1:DEAL%20chime) | Who gets what when a startup is sold or listed, computed from its charter, with every sentence priced |
| `4` **SVB 2022** | Large banks ranked by hidden bond losses on 30 November 2022. Silicon Valley Bank is first of 30, at 103% of its equity. It failed 100 days later |

**What an analyst expects to be there**

| Command | What you get |
|---|---|
| `STOCK nvidia` | Price since 2019, and the P/E, EV/EBITDA or cash-flow yield each day *using the accounts public that day* |
| `FA` | Quarterly and yearly accounts. Every figure opens its filing, and figures a company later changed are marked |
| `VALUE` | A discounted cash flow with sliders, 1,215 cases as a map, 20,000 random futures, and the growth the price already assumes |
| `PEERS` `OWN` `INSIDE` | The closest companies by size, the largest managers each quarter, and insiders' own market trades |
| `DEFAULT` | How likely the share market thinks bankruptcy is (Merton's model) |
| `OPTION` | American and European options, the Greeks, implied volatility, and a map of profit by price and time |
| `CURVE` `BOND 1.5% 10 BOUGHT 2021-06-30` | The Treasury curve on any day, and what a bond bought in 2021 was worth when rates rose |

![What private funds said against what the market paid, beside a rule tested on eight years of the whole market](docs/img/crossover.jpg)

`/` opens the command line, `0`–`9` switch desks, and the address bar always holds the exact view, so any link reopens it.

The bank desk is hindsight: it shows what was public, it did not forecast the failure.

## The engineering

```mermaid
flowchart LR
  L[Company accounts, prices,<br/>owners, insider trades,<br/>Treasury yields] --> M[(256 small files,<br/>fetched per company)]
  A[SEC filings<br/>bank reports, fund holdings,<br/>lender schedules, prospectuses] --> B[Python + Polars<br/>one row per claim,<br/>stamped with the day<br/>it became public]
  B --> C[(claims.parquet<br/>2.8 MB)]
  B --> D[(tape.l3t<br/>1.05 MB)]
  E[Deal contracts<br/>in a small language] --> F
  subgraph Browser
    C --> G[DuckDB, WebAssembly<br/>SQL behind one clock]
    D --> H[Rewind, Rust<br/>time-travel engine]
    F[Waterfall, Rust<br/>contract engine]
    M --> G
    G --> P[Pricer, Rust<br/>options, bonds, value]
    G --> Q[Rule compiler<br/>text to WebAssembly]
    P --> I
    Q --> I
    G --> I[React + canvas]
    H --> J[WebGL2]
    F --> I
  end
  G <-. same answer, two ways .-> H
```

### One clock, proven not to leak

Every claim carries the day it became public, and every screen is a SQL file that can only read the data through that day's clock. The test copies
each claim to the day after the clock, multiplies its value by 1,000 and requires every screen's answer to stay the same.
Then it runs copies of the screens with the clock removed, which **must fail**. That proves the test can catch a leak.

Past accounts are stored as first filed, with every later change kept beside them, so a screen run "in 2020" sees 2020's figures and
not the corrected ones. Companies that later failed or were bought are in the test while they traded. A pick with no
price a month later is left out, and the screen says how many there were.

### A compiler for one line of text

A `SCREEN` rule such as `rank(fcf_yield) > 0.9 and not leverage > 3` is parsed, type-checked and turned directly into the bytes of a
WebAssembly module, with no compiler library. The browser then runs it down whole columns: 419,805 company-months in about a
millisecond on an Apple M4. It is tested against a plain interpreter on random rules and random data with gaps. A figure a company never filed passes no
comparison, not even under `not`.

### Pricer: options, bonds, value and default

Rust, no dependencies, 70 KB. American options use a smoothed tree; the profit map solves the pricing equation once on a grid
instead of 2,880 separate trees, which took it from 278 ms to 5 ms. Discount curves pass through every published Treasury yield and
reprice each of those bonds at exactly 100. Checked against published textbook examples, put-call parity, a much larger tree, and
numerical bumps of every Greek and bond sensitivity.

### Prices without a licence

Exchange prices cost money and cannot be republished. The SEC, however, prints the previous day's closing price beside every
stock in its fails-to-deliver files, so those files become a free, official price history: 3,559,024 closes. Days with no
failed trades have no price, and that gap is left as a gap.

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

![Every private loan and share value on one day, beside two order books built from filings](docs/img/rewind.jpg)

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
.venv/bin/python -m pytest -q            # 207 tests, 1 skipped without the raw SEC files; needs Rust
cd web && npm test && npm run engine     # browser tests, the three Rust crates' tests, WebAssembly builds
```

| Folder | What is in it |
|---|---|
| `pipeline/` | SEC filings to one table. Loan values come from my earlier project, [trapdoor-marks](https://github.com/IshanGite/trapdoor-marks). Rebuilding from scratch needs that repository and about 3.4 GB of SEC downloads; the finished data is included here |
| `pipeline/*listed*` | The listed companies, from another 3.2 GB of SEC downloads. Run in this order: `fetch_listed`, `listed_prices`, `listed_owners`, `listed_facts`, `listed_gaps`, `listed_facts` again, `listed_build`, `listed_covers`, `listed_build` again, `listed_match`, `listed_cross` |
| `sql/` | The screens. The same files run in the browser and in the tests |
| `rewind/`, `engine/`, `pricer/` | The three Rust engines |
| `web/` | The terminal |
| `tests/` | The clock test, engine against SQL, recounts of screens without SQL |

## Limits

- This is not a live feed. Listed prices end on 27 November 2026 and reach the SEC's files weeks late. Real-time quotes, dealer
  prices, news and trader chat are licensed or private, and are not here.
- Tickers and names are today's. `SCREEN` returns are price only: no dividends, trading costs or tax. A rule picked because it did well
  in the past usually does worse next.
- Accounts are only as good as companies' own tagging. Where a figure cannot be told, such as total debt for GM and Ford, it is left
  blank rather than shown as zero.
- `VALUE`, `DEFAULT` and `OPTION` are textbook models. Volatility comes from past prices, because option quotes are licensed.
- `CROSSOVER` has only 12 companies, all of which made it to a listing, so it says nothing about the ones that did not.
- Filed values are opinions. A contradiction is a question to ask, not free money.
- Loan and share filings run to the end of September 2026, bank filings to 18 December 2026. The terminal does not update itself.
- About half of the private-share holdings name no share class. Funds of one manager often share one price, so 84 funds are fewer
  than 84 opinions.
- Some funds put dollars where the share count goes, which makes every "share" worth exactly $1. Those rows stay in the data but do
  not set prices in `BOOK` or `WORTH`.
- `DEAL` covers three companies. Uncertainty, the chance of a listing and the buyout plan are assumptions the reader sets.
- The first visit downloads roughly 12 MB: 8 MB of database engine, 2.6 MB of claims. The opening screen appears before that finishes.
  Opening a listed company adds about 1.2 MB, and `SCREEN` about 12.
- Tested in Chrome. Nothing here is investment advice.

Licensed under [MIT](LICENSE-MIT) or [Apache-2.0](LICENSE-APACHE), at your option. SEC filings are public records.
