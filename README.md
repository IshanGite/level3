# Level 3

**A financial terminal for the whole market, including the part that has no price.** Shares, accounts, valuation, buyouts, risk,
options, bonds and yield curves for 7,571 US-listed companies, joined to the side of the market that never trades: what private funds,
lenders and banks *say* their unpriced assets are worth. Every screen shows only what the public could have known on the day you pick.

### [Open the live terminal →](https://ishangite.github.io/level3/)

No install, no login, no server, no licence fee. Seven engines written in Rust and C++, a small compiler and a SQL database run inside
your browser tab.

![The opening screen: every private loan as a thread, falling as its lenders mark it down](docs/img/landing.jpg)

"Level 3" is the accounting term for assets with no observable price: private loans, startup shares, bonds a bank holds to maturity.
They only have *claims*. A fund says a share is worth $223, a lender says a loan is worth 68 cents on the dollar, a bank mentions a
hidden loss in a footnote. It is also the name of the market-data feed that shows every order in a book. These assets have no order
book, so this builds one out of 182,631 claims their owners filed.

**New here?** The guide explains all of it with moving pictures, in two versions: [**no finance needed**](https://ishangite.github.io/level3/#guide=plain/tag)
and [**for people who know markets**](https://ishangite.github.io/level3/#guide=pro/tag). Inside the terminal, `G` opens it, `HELP`
lists every command, `?` shows the keys and `/` finds any company, fund, loan or command.

## Things to try

**What makes it different**

| Command | What you get |
|---|---|
| [`MARKET`](https://ishangite.github.io/level3/#d=2026-12-21&f=p1&l=p1:MARKET) | Every private loan that more than one lender values, on one screen, with the biggest falls and who values things high or low |
| [`SHOCK 5`](https://ishangite.github.io/level3/#d=2026-12-21&f=p1&l=p1:SHOCK%205) | The fewest borrowers whose failure would push five lending funds under their 150% coverage test. The answer is nine, and separate code in your browser checks the proof that eight cannot do it |
| [`TODAY databricks`](https://ishangite.github.io/level3/#d=2026-12-21&f=p1&l=p1:TODAY%20databricks) | Funds file months late, each on its own day. This estimates what each fund's next filing will say from what the others have already filed, with a range and its score on 34,495 filings it had never seen |
| [`UNIVERSE`](https://ishangite.github.io/level3/#d=2026-12-21&f=p1&l=p1:UNIVERSE) | 8,746 listed companies and private assets in three dimensions, placed only by who owns them. Press play to run it from 2018 |
| [`CROSSOVER`](https://ishangite.github.io/level3/#d=2026-12-21&f=p1&l=p1:CROSSOVER) | Funds say what a private company is worth. Then it lists, and the market answers. 341 fund values against the first public close of 12 companies: 11 were marked below it |
| [`BOOK medallia`](https://ishangite.github.io/level3/#d=2026-12-21&f=p1&l=p1:BOOK%20medallia) | An order book made of opinions: each filed value rests at its price until that holder files again |
| [`FIRST`](https://ishangite.github.io/level3/#d=2026-12-21&f=p1&l=p1:FIRST) | One lender cuts a loan while every other lender still calls it healthy. Did they follow? |
| [`REWIND`](https://ishangite.github.io/level3/#d=2026-12-21&f=p1&l=p1:REWIND) | Every loan value in the data since October 2022, and private-share value since October 2024, on any day. Press play and watch them arrive, move and expire |
| [`WORTH databricks`](https://ishangite.github.io/level3/#d=2026-12-21&f=p1&l=p1:WORTH%20databricks) | You own shares or options in a private company. What do the funds that hold it tell the SEC one share is worth? What you type stays in your browser |
| [`DEAL chime`](https://ishangite.github.io/level3/#d=2025-06-12&f=p1&l=p1:DEAL%20chime) | Who gets what when a startup is sold or listed, computed from its charter, with every sentence priced |

![The fewest failures that break five lending funds, with the proof beside them](docs/img/shock.jpg)

**What an analyst expects to be there**

| Command | What you get |
|---|---|
| [`STOCK nvda`](https://ishangite.github.io/level3/#d=2026-12-21&f=p1&l=p1:STOCK%20nvda) | Price since 2019, and the P/E, EV/EBITDA or cash-flow yield each day *using the accounts public that day* |
| `FA` | Quarterly and yearly accounts. Every figure opens its filing, and figures a company later changed are marked |
| `VALUE` | A discounted cash flow with sliders, 1,215 cases as a surface, 20,000 random futures, and the growth the price already assumes |
| [`LBO KSS BID 30%`](https://ishangite.github.io/level3/#d=2026-12-21&f=p1&l=p1:LBO%20KSS%20BID%2030%25) | A leveraged buyout of any listed non-financial company: sources and uses, debt schedule, 32,768 futures, 525 deal structures, and an Excel model with live formulas |
| [`DEALS`](https://ishangite.github.io/level3/#d=2026-12-21&f=p1&l=p1:DEALS) | 313 real cash buyouts read out of their merger papers. Open one to stand where the buyer stood, the day before the news |
| [`PORT berkshire`](https://ishangite.github.io/level3/#d=2026-12-21&f=p1&l=p1:PORT%20berkshire) | What a book of shares can lose on a bad day and why, how it would have fared in past crashes, and the fewest trades that cut its risk. Use a manager's filing or type your own |
| [`MANAGERS`](https://ishangite.github.io/level3/#d=2026-12-21&f=p1&l=p1:MANAGERS) | 4,063 fund managers measured the same way: size, risk, crowding, how fast they could sell, whose book is most like theirs |
| [`SCREEN roe > 20% and leverage < 1`](https://ishangite.github.io/level3/#d=2026-12-21&f=p1&l=p1:SCREEN%20roe%20%3E%2020%25%20and%20leverage%20%3C%201) | Any rule you type, tested on every company at every month end since 2019 using only what had been filed by then. A rule can compare with its industry: `pe < industry(pe)` |
| `PEERS` `OWN` `INSIDE` | The closest companies by size, the largest managers each quarter, and insiders' own market trades |
| `DEFAULT` `OPTION` | How likely the share market thinks bankruptcy is (Merton's model). American and European options, the Greeks, implied volatility, profit by price and time |
| `CURVE` [`BOND 1.5% 10 BOUGHT 2021-06-30`](https://ishangite.github.io/level3/#d=2026-12-21&f=p1&l=p1:BOND%201.5%25%2010%20BOUGHT%202021-06-30) | The Treasury curve on any day, and what a bond bought in 2021 was worth when rates rose |
| [`BANK` in November 2022](https://ishangite.github.io/level3/#d=2022-11-30&f=p1&l=p1:BANK) | Large banks ranked by hidden bond losses. Silicon Valley Bank is first of 30, at 103% of its equity. It failed 100 days later. This is hindsight: it shows what was public, it did not forecast the failure |

![A buyout of a listed company: 32,768 futures, the terms you can move, and what sets the losing ones apart](docs/img/buyout.jpg)

Ten desks sit on the number keys: `1` market, `2` universe, `3` credit, `4` contagion, `5` venture, `6` company, `7` buyout, `8` risk,
`9` screen, `0` rates. Panels split, resize and link, and their rows export to Excel or CSV. The address bar always holds the exact view, so any
link reopens it.

| | |
|---|---|
| ![One company: price, accounts, a valuation you can argue with, and its owners](docs/img/company.jpg) | ![The market placed by who owns it](docs/img/universe.jpg) |
| ![What Berkshire's filed book can lose, and why](docs/img/risk.jpg) | ![Who cut a loan first, and who followed](docs/img/first.jpg) |
| ![Private loans, worst first, beside an order book built from filings](docs/img/credit.jpg) | ![The guide, in the version that needs no finance](docs/img/guide.jpg) |

## What was tested, and what it showed

The settings of `TODAY`, `PORT` and `LBO` were frozen before they were scored on the periods in this table, and have not been changed since. Weak
results are listed with the good ones.

| Model | Scored on | Result |
|---|---|---|
| `TODAY`, private loans | 3,762 filings made public after 1 October 2025 | Average miss 36% smaller than "nothing changed" (95% range 31 to 41). Its 80% range held 75% of the time |
| `TODAY`, private shares | 30,733 filings, same period | 21% smaller (17.5 to 24.5). Only 5% if each company counts once instead of each filing. Its 80% range held 78% |
| `PORT`, daily loss limit | January 2025 to November 2026 | The 1-in-20 limit was passed on 4.2 to 5.0% of days for broad books and 5.6% for real fund books. The 1-in-100 limit: 0.9 to 1.3% and 1.6%. For real fund books it was **no clear improvement** on a simple market-beta model. It is **too tight** for books that bet one style against another (8.3% and 2.5%) and too wide for a single share (3.1% and 0.7%) |
| `LBO`, sale value | Outcomes in 2026, one to five years ahead | The value itself is **not predictable**: between 3.4% worse and 2.8% better than "no change". The 80% ranges held 78 to 87% of the time. Profit margins were 11 to 21% better |
| `LBO`, picking targets | 50 companies later bought by funds and 118 bought by others, ranked against every other company by the return the model expected at the time | **It cannot**: 0.52 and 0.53, where 0.50 is a coin toss |
| `UNIVERSE`, closeness | Share prices in the half year after each of 32 maps | Companies with the most similar owners moved together (correlation 0.12 after removing the market) more than companies in the same sector (0.05). That says they move together, not which way |

Things that went wrong, for the record:

- A leftover test build ran over the sealed `TODAY` filings with an idea I had already rejected, and scored 24.8% on shares. It is not used. The
  frozen model and its 21.0% stand.
- Before I sealed 2026 for `LBO`, one early script had read rough averages over all years including 2026.
- Building these screens turned up errors in the first public version, now fixed: placeholder prices of $0.01 treated as real, share splits read as gains,
  Exxon filed under the wrong industry, some large owners missing from `OWN`, and a "past year" return that covered about eleven months.

## What FIRST found

With everything filed so far, 65 of 330 shared loans had been cut below 90. In 17, exactly one lender cut alone. In 10 of those another
lender later followed, in 3 nobody has, and 4 are too recent to tell. The rest were cut together, were already low when first seen,
or had only one quote. That is far too few cases to say any lender is better at this, and it is not a trading signal.

## The engineering

```mermaid
flowchart LR
  L[Company accounts, prices,<br/>owners, insider trades,<br/>merger papers,<br/>Treasury yields] --> M[(Small files,<br/>fetched when needed)]
  A[SEC filings<br/>bank reports, fund holdings,<br/>lender schedules, prospectuses] --> B[Python + Polars<br/>one row per claim,<br/>stamped with the day<br/>it became public]
  B --> C[(claims.parquet<br/>2.8 MB)]
  B --> D[(tape.l3t<br/>1.05 MB)]
  M --> U[Universe, C++<br/>map layout, offline]
  U --> M
  E[Deal contracts<br/>in a small language] --> F
  subgraph Browser
    C --> G[DuckDB, WebAssembly<br/>SQL behind one clock]
    M --> G
    D --> H[Rewind, Rust<br/>time-travel engine]
    F[Waterfall, Rust<br/>contract engine]
    G --> P[Pricer, Rust<br/>options, bonds, value]
    G --> S[Shock, Rust<br/>search and proof]
    G --> T[Today, Rust<br/>next-filing model]
    G --> R[Risk, C++<br/>factor model, fewest trades]
    G --> O[Buyout, C++<br/>32,768 futures]
    G --> Q[Rule compiler<br/>text to WebAssembly]
    S --> K[Proof checker<br/>separate TypeScript]
    F & P & T & R & O & Q & K & G --> I[React, canvas, WebGL2]
    H --> I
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

### Shock: an answer with a proof

The network is 61 lending funds with $338 billion of assets and the 5,564 borrowers they name. Finding the fewest failures that break a given number of
funds is a hard search, so the Rust engine uses branch and bound and writes down why every branch it skipped could not win. A separate
checker, written in TypeScript and sharing no code with the search, verifies that certificate in whole numbers. Breaking five funds takes 351
search steps and under a second; seven takes 13,939 steps and about 13 seconds.

The coverage test itself only stops a fund from borrowing more or paying dividends. The second round, where funds sell loans and push
prices down, is my assumption, and the screen says so.

### Risk and buyout: C++ in the browser

`risk/` is a 28-factor model of US shares, estimated from the free price history. It also finds the *fewest* trades that bring a book's risk down to
a target, and in 900 small random books it matched trying every possible combination. `buyout/` runs the full debt schedule
through 32,768 futures in a few milliseconds, eight at a time, and gets exact sensitivities by reverse-mode differentiation, the
method banks use for their own risk. Both compile with Clang from a pinned Python wheel, so no system compiler is needed.

### A compiler for one line of text

A `SCREEN` rule such as `rank(fcf_yield) > 0.9 and not leverage > 3` is parsed, type-checked and turned directly into the bytes of a
WebAssembly module, with no compiler library. The browser then runs it down whole columns: 419,776 company-months in 1 to 3 ms
on an Apple M4, or 40 to 70 ms the first time a rule uses a ranking. It is tested against a plain interpreter on random rules and random data
with gaps. A figure a company never filed passes no comparison, not even under `not`.

### Pricer: options, bonds, value and default

Rust, no dependencies, 70 KB. American options use a smoothed tree; the profit map solves the pricing equation once on a grid
instead of 2,880 separate trees, which took it from 278 ms to 5 ms. Discount curves pass through every published Treasury yield and
reprice each of those bonds at exactly 100. Checked against published textbook examples, put-call parity, a much larger tree, and
numerical bumps of every Greek and bond sensitivity.

### Prices without a licence

Exchange prices cost money and cannot be republished. The SEC, however, prints the previous day's closing price beside every
stock in its fails-to-deliver files, so those files become a free, official price history: 3,558,804 closes. Days with no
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

## Run it

```sh
cd web && npm install && npm run dev     # Node 24
```

```sh
python -m venv .venv && .venv/bin/pip install -r requirements.txt
.venv/bin/python -m pytest -q            # 337 tests, 1 skipped without the raw SEC files; needs Rust
sh risk/build.sh && sh buyout/build.sh && sh universe/build.sh    # C++ engines and their checks
cd web && npm test && npm run engine     # 86 browser tests, the Rust engines' 53 tests, WebAssembly builds
```

| Folder | What is in it |
|---|---|
| `web/` | The terminal, the guide and the opening screen |
| `sql/` | The screens. The same files run in the browser and in the tests |
| `engine/` `rewind/` `pricer/` `shock/` `today/` | The Rust engines: contracts, time travel, pricing, contagion, next filings |
| `risk/` `buyout/` `universe/` | The C++ engines: share risk, buyouts, and the map's layout, which runs once offline |
| `pipeline/` | SEC filings to one table. Loan values come from my earlier project, [trapdoor-marks](https://github.com/IshanGite/trapdoor-marks). Rebuilding from scratch needs that repository and about 3.4 GB of SEC downloads; the finished data is included here |
| `pipeline/*listed*` | The listed companies, from another 3.2 GB of SEC downloads. Run in this order: `fetch_listed`, `listed_prices`, `listed_owners`, `listed_facts`, `listed_gaps`, `listed_facts` again, `listed_build`, `listed_covers`, `listed_build` again, `listed_match`, `listed_cross`, `listed_books` |
| The rest of `pipeline/` | After those: `risk_build`, `risk_funds`, `lenders`, `loan_terms`, `fetch_deals`, `buyout_deals`, `buyout_inputs`, `buyout_build`, `universe_build`, then `snapshot` and `guide`. Each file says what it needs and writes |
| `tests/` | The clock test, engine against SQL, recounts of screens without SQL |

## Limits

- This is not a live feed. Listed prices end on 27 November 2026 and reach the SEC's files weeks late. Real-time quotes, dealer
  prices, news and trader chat are licensed or private, and are not here.
- Loan and share filings run to the end of September 2026, bank filings to 18 December 2026. The terminal does not update itself.
- Filed values are opinions. A contradiction is a question to ask, not free money. `TODAY` predicts filings, not a price you could trade at,
  and adds nothing where nobody else has filed.
- `SHOCK` covers the 61 funds whose readable loans add up to their published assets: $338 billion of $528 billion. It says what would break them, not how likely that is.
- `LBO` learns from companies that were still listed a year later, which understates risk. It sets the average drift of prices so the market as a whole is
  fairly priced, which is an assumption.
- `PORT` knows only what is in a manager's quarterly US filing: long positions, the 500 largest, no shorts, cash or bonds.
- Tickers and names are today's. `SCREEN` returns are price only: no dividends, trading costs or tax. A rule picked because it did well
  in the past usually does worse next.
- Accounts are only as good as companies' own tagging. Where a figure cannot be told, such as total debt for GM and Ford, it is left
  blank rather than shown as zero.
- `VALUE`, `DEFAULT` and `OPTION` are textbook models. Volatility comes from past prices, because option quotes are licensed.
- `CROSSOVER` has only 12 companies, all of which made it to a listing, so it says nothing about the ones that did not.
- About half of the private-share holdings name no share class. Funds of one manager often share one price, so many funds are fewer
  opinions than they look.
- Some funds put dollars where the share count goes, which makes every "share" worth exactly $1. Those rows stay in the data but do
  not set prices in `BOOK` or `WORTH`.
- `DEAL` covers three companies. Uncertainty, the chance of a listing and the buyout plan are assumptions the reader sets.
- The first visit downloads roughly 12 MB: 8 MB of database engine, 2.6 MB of claims. The opening screen appears before that finishes.
  Opening a listed company adds about 0.3 MB, and `SCREEN` about 12.
- Tested in Chrome. Nothing here is investment advice.

Licensed under [MIT](LICENSE-MIT) or [Apache-2.0](LICENSE-APACHE), at your option. SEC filings are public records.
