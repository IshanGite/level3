// What the guide says. Every step is written twice: once for someone who has never heard of any of this, once for someone who works with it.
import type { Verb } from "../commands";
import { count, price } from "../format";
import type { Voice } from "../desk/ui";
import type { Facts, Name } from "./scenes";

export type Said = { title: string; body: (d: Facts) => string[]; /** Words a newcomer may not know. */ words?: [string, string][] };
export type Try = { say: string; cmd?: string; desk?: string; day?: string };
export type Step = { id: Name; short: string; uses: Verb[]; tries: Try[] } & Record<Voice, Said>;

export const STEPS: Step[] = [
  {
    id: "tag", short: "The idea", uses: ["MARK"], tries: [{ say: "See every value for this loan", cmd: "MARK medallia" }],
    plain: { title: "Some things have a price. Some only have an opinion.",
      body: () => ["Apple shares are bought and sold all day, so anyone can look up what one costs.", "Now think of a loan made privately to a company, or a slice of a startup. Those are almost never sold, so nobody knows the price. The fund that owns one has to **write down what it thinks it is worth**, and in the US many of these funds must publish that.",
        `Level 3 gathers those opinions, **${count(182631)}** of them, and puts them beside the ordinary stock market. It is free and runs inside this web page.`],
      words: [["Level 3", "The accounting name for something with no market price. Level 1 is something you can look up, like a share."], ["Fund", "A pot of money from many people, looked after by a manager."], ["Private loan", "Money lent to a company by a fund instead of a bank. It is not sold on any exchange."]] },
    pro: { title: "One table of claims about assets nobody trades",
      body: () => [`An asset is Level 3 under ASC 820 when its fair value rests on inputs nobody can observe. Business development companies list each loan at fair value every quarter; registered funds report private shares on Form N-PORT; banks disclose the fair value of bonds they carry at cost.`,
        `Here all of that is one table of **${count(182631)} claims**: who said it, about what, as of when, and the day it became public. Listed companies, their accounts, owners and Treasury yields sit next to it, so a private mark can be read against a public one.`, "Every figure opens the SEC filing it came from."] },
  },
  {
    id: "voices", short: "One loan", uses: ["GAP", "FUND"], tries: [{ say: "Where lenders disagree most", cmd: "GAP LOAN" }, { say: "One lender against the rest", cmd: "FUND kkr" }],
    plain: { title: "Four lenders, one loan, four answers",
      body: (d) => { const m = d.medallia.marks; return [`These lenders all own part of the **same loan**. Each one was owed $100 for every $100 it lent. The highest answer says **$${price(m[0].v)}** of that is left, the lowest says **$${price(m[m.length - 1].v)}**.`,
        "They are not lying. There is no market to check against, so each one makes its own estimate. Seeing them side by side tells you what one report on its own cannot: how unsure everybody is."]; },
      words: [["Lender", "Whoever gave the loan and is waiting to be paid back."], ["Marked at 50", "The lender thinks $50 is left of each $100 it is owed."]] },
    pro: { title: "Same loan, same quarter, different marks",
      body: (d) => { const m = d.medallia.marks; return [`Medallia's loan is held by ${m.length} lender groups at **${m.map((k) => price(k.v)).join(", ")}** cents on the dollar. **GAP** ranks every shared loan and private share by that spread. **FUND** takes one manager and sets each of its marks against everyone else holding the same thing.`,
        "Differences can come from the tranche, the date or the model as well as judgement. A gap is a question to ask, not a trade."]; } },
  },
  {
    id: "everyone", short: "The market", uses: ["MARKET", "WALL"], tries: [{ say: "Open the market page", cmd: "MARKET" }, { say: "Watch every loan over time", cmd: "WALL LOAN" }],
    plain: { title: "Now look at every loan at once",
      body: (d) => { const n = d.week.rows.filter((r) => !Number.isNaN(r.now)).length; return [`Each column is one company's loan. On the left are the healthy ones, worth about what was lent. On the right the line drops away: **${d.under} of ${n}** are thought to be worth less than $90 for each $100.`, "This is the picture the front page draws as falling threads. The **MARKET** page shows it live, and you can click any loan to see who holds it."]; },
      words: [["Healthy loan", "One the lender still expects to be paid back in full, so it is worth close to 100."]] },
    pro: { title: "The whole private loan market on one ladder",
      body: (d) => [`Every loan that ${d.lenders} lender groups value today, ranked by its median mark, with the full range between lenders. **${d.under}** sit under 90.`, "**MARKET** adds the trend, the largest falls and how each lender leans. **WALL** lays the same loans out week by week, with sorting and filters; **WALL BANK** does it for banks' unbooked bond losses."] },
  },
  {
    id: "clock", short: "The clock", uses: ["REWIND", "REPLAY", "TAPE"], tries: [{ say: "Press play on the past", cmd: "REWIND" }, { say: "Play the guessing game", cmd: "REPLAY LOAN" }],
    plain: { title: "Turn the clock back to any day",
      body: () => ["Looking back, everything seems obvious. So Level 3 has a **clock** across the top. Drag it to a day in the past and every screen forgets what came later: you see only what was public **on that day**.", "Drag the slider under the picture and watch loans appear and sink. **REPLAY** makes it a game: rank five loans with the future hidden, then find out how you did."],
      words: [["Filing", "A report a company or fund has to send to the government, which then publishes it."], ["SEC", "The US agency that collects those reports and polices the markets."]] },
    pro: { title: "Point-in-time by construction, and tested",
      body: () => ["Each claim carries two dates: the one it describes and the one it became public. Every screen is a SQL file that can only read through that day's clock, so there is no look-ahead to remember to avoid. Accounts are kept **as first filed**, with later restatements beside them.",
        "A test multiplies every future claim by 1,000 and requires each screen's answer to stay the same. Copies of the screens with the clock taken out must fail it, which shows the test can catch a leak. **REWIND** replays the days from its own compressed file; its books matched SQL on 221,012 instrument-days."] },
  },
  {
    id: "lean", short: "Who is strict", uses: ["CROSS", "FIRST"], tries: [{ say: "Every lender against every other", cmd: "CROSS" }, { say: "Who cut first?", cmd: "FIRST" }],
    plain: { title: "Some lenders are stricter than others",
      body: (d) => { const f = d.file.first, solo = (f.followed ?? 0) + (f.alone ?? 0) + (f["too early"] ?? 0); return ["When lenders share a loan you can compare them, like two teachers marking the same essay. Dots to the left mean this lender gave a **lower** value than the others did.", `So who spots trouble first? Level 3 looked. In **${solo}** loans one lender cut its value while the rest still called the loan healthy. In **${f.followed}** of those, another lender later did the same. That is too few cases to call anyone a better judge, and the page says so.`]; } },
    pro: { title: "Relative marking, lender by lender",
      body: (d) => { const f = d.file.first, solo = (f.followed ?? 0) + (f.alone ?? 0) + (f["too early"] ?? 0); return ["Each shared loan is compared with the median of the **other** holders, so a lender is never measured against itself. **CROSS** is the full matrix; click a lender to see what the rest would lose if its marks were right.", `**FIRST** finds loans cut below 90 by exactly one holder: ${solo} cases. ${f.followed} were followed, ${f.alone} were not, ${f["too early"]} are too recent. It counts the misses too, and it is far too small a sample to be a signal.`]; } },
  },
  {
    id: "book", short: "Order books", uses: ["BOOK", "CROSSOVER"], tries: [{ say: "Open the Databricks book", cmd: "BOOK databricks" }, { say: "What happened when companies listed", cmd: "CROSSOVER" }],
    plain: { title: "A price list made of opinions",
      body: (d) => { const p = d.brick.map((b) => b.price); return [`Databricks is a private company, so you cannot look up its share price. But many funds own some, and each one files a value. Pile the money up at the price each owner filed, and you get this picture: **$${(d.held / 1e9).toFixed(1)}bn** of shares, valued from **$${Math.round(Math.min(...p))}** to **$${Math.round(Math.max(...p))}** each.`,
        "Are such values any good? Sometimes a private company starts selling shares to the public and we find out. **CROSSOVER** compares the two. Of 12 companies, 11 had been valued below their first day's price."]; },
      words: [["Share", "A small slice of a company."], ["Private company", "One whose shares the public cannot buy on an exchange."], ["Listing", "The day a company's shares first go on sale to everyone. Also called an IPO."]] },
    pro: { title: "Filed marks, treated as resting orders",
      body: (d) => [`A fund's mark enters the book the day it is public and rests at its price until the same holder files again, or 200 days pass. For Databricks that is **$${(d.held / 1e9).toFixed(1)}bn** across ${d.brick.length} holdings. Funds of one manager often share a price, so there are fewer opinions than rows.`,
        "**CROSSOVER** sets the last private marks against the first public close: 341 marks on 12 companies, 11 of them marked below it. All 12 made it to a listing, so it says nothing about the ones that did not."] },
  },
  {
    id: "sale", short: "Who is paid", uses: ["DEAL", "WORTH"], tries: [{ say: "A real one: ServiceTitan", cmd: "DEAL servicetitan AT 7B", day: "2024-11-20" }, { say: "I own startup shares", cmd: "WORTH databricks" }],
    plain: { title: "When a company is sold, there is a queue",
      body: () => ["Move the slider to change the sale price. The **lender** is paid first. The **investors** come next. The **founders and staff** share what is left, and if the price is low that can be nothing at all.", "So a headline like “sold for $100m” does not say who got rich. **DEAL** works this out from a real company's own contract. **WORTH** is for someone who owns shares or options in a startup: type in what you have, and see what funds say a share is worth. What you type never leaves your browser."],
      words: [["Investor", "Someone who gave the company money in return for a share of it."], ["Option", "The right to buy a share later at a price fixed today. Startups often pay staff with them."]] },
    pro: { title: "Liquidation preferences, executed as code",
      body: () => ["Charters are contracts, so **DEAL** compiles them: preferences, conversion, participation, caps and listing protection, solved at any exit value for a sale or an IPO. It removes each sentence in turn to price it, tests whether funds' marks on different classes can all be right at once, and builds the highest bid a buyout could pay.", "At ServiceTitan's $71 listing price it gives the same share counts as the prospectus for all four classes it states. Three companies are encoded. **WORTH** starts from the holder's side: common or options, against what funds file for the preferred."] },
  },
  {
    id: "next", short: "The next filing", uses: ["TODAY"], tries: [{ say: "What each holder should file next", cmd: "TODAY databricks" }, { say: "All private loans", cmd: "TODAY LOAN" }],
    plain: { title: "Guessing the next report before it arrives",
      body: () => ["Funds report months late, and not on the same day. So when one lender has just cut a loan, you can already guess what the others are about to say.", "**TODAY** makes that guess for every holder, with a range. We finished building it, locked it, and only then tested it on a year of reports it had never seen. For loans it missed by about a third less than guessing “no change”."],
      words: [["Range", "Two numbers the answer should fall between, 8 times out of 10."]] },
    pro: { title: "A nowcast of marks nobody has filed yet",
      body: () => ["Holders of one asset file on different days. **TODAY** updates each holder's expected next mark from the others' as they arrive. Settings were frozen before scoring. Private loans: **36.4%** lower error than no change (95% range 31.0 to 40.9), the 80% band held 74.8% of the time.", "Private shares: 21.0% lower across 30,733 filings, but only 5.0% when each company counts once, so a few widely held names do most of the work. When nobody else has filed it adds nothing. It predicts filings, not tradable prices."] },
  },
  {
    id: "chain", short: "Chain reaction", uses: ["SHOCK"], tries: [{ say: "Run it yourself", cmd: "SHOCK 5" }, { say: "Pick who fails", cmd: "SHOCK medallia + zendesk" }],
    plain: { title: "If a few companies fail, who falls with them?",
      body: (d) => { const s = d.file.shock; return [`The ring is **${s.funds.length} funds** that lend money. The middle is the companies they lend to. Many funds have borrowed too, and the law says they must own at least $1.50 for every $1 they borrow, or they may not borrow more.`, `Level 3 asked: what is the **smallest** number of failures that pushes ${s.k} of these funds under that line? The answer is **${s.failed.length}** companies out of ${count(s.borrowers)}. It is a what-if, not a forecast.`]; },
      words: [["Failure", "Here: the company pays back nothing at all, the worst case."]] },
    pro: { title: "The smallest set of defaults that breaks K funds",
      body: (d) => { const s = d.file.shock; return [`A business development company needs 150% asset coverage to take on debt or pay a dividend. **SHOCK ${s.k}** finds the fewest borrowers whose failure, at zero recovery, takes ${s.k} funds through it: **${s.failed.length} of ${count(s.borrowers)}**, found by branch and bound and proven minimal. The proof is checked in your browser in whole numbers by code that shares nothing with the search.`, "Set the recovery with LEFT 40%, or name the borrowers. The second round, where funds under the floor sell loans and push prices down, is our assumption: the rule itself does not force a sale."]; } },
  },
  {
    id: "rates", short: "Interest rates", uses: ["CURVE", "BOND"], tries: [{ say: "Rates on any day", cmd: "CURVE" }, { say: "A bond bought in 2021", cmd: "BOND 1.5% 10 BOUGHT 2021-06-30", day: "2023-03-09" }],
    plain: { title: "Interest rates pull on everything",
      body: () => ["Each line shows what the US government paid to borrow, from three months on the left to thirty years on the right. Rates were near zero in 2020, then climbed fast.", "Why it matters: suppose you own a bond that pays 1.5% a year. If new ones start paying 4%, nobody wants yours at full price. **When rates rise, old bonds lose value.** Watch the number at the top as the months go by."],
      words: [["Bond", "A loan you can buy and sell. It pays a fixed amount each year, then gives the money back."], ["Yield", "What a bond pays you each year, given the price you paid."]] },
    pro: { title: "Curves and bonds on any date",
      body: () => ["**CURVE** gives the Treasury par curve each day, with the zero and forward rates inside it. The curve passes through every published yield and reprices each of those bonds at exactly 100.", "**BOND** prices any Treasury on any day since it was bought: clean and dirty price, duration, convexity, and the gain or loss since purchase. Example: 1.5% ten-years bought in June 2021, on the day before Silicon Valley Bank was closed."] },
  },
  {
    id: "banks", short: "Hidden losses", uses: ["BANK"], tries: [{ say: "See this day in the terminal", desk: "SVB 2022" }],
    plain: { title: "The loss that was in the small print",
      body: (d) => ["Banks buy bonds too. When rates jumped in 2022 those bonds lost value, but banks were allowed to keep part of that loss off the main page and mention it in a note.", `On 30 November 2022 the note at Silicon Valley Bank added up to **${Math.round(d.svb * 100)}%** of the bank's own money: count the loss, and nothing was left. It failed 100 days later. This is hindsight. Level 3 did not predict it, but it shows the figure was public.`],
      words: [["A bank's own money", "What would be left for its owners after it paid everyone back. Also called equity."]] },
    pro: { title: "Held-to-maturity losses against equity",
      body: (d) => [`Bonds held to maturity are carried at cost, with fair value in the notes. **BANK** ranks banks by that gap over equity, as known on the day. On 30 November 2022 Silicon Valley Bank came first of ${d.file.banks.rows.length} banks above $50bn, at **${Math.round(d.svb * 100)}%**; the next was ${Math.round(d.file.banks.rows[1][1] * 100)}%.`, "It is a hindsight example and it ignores deposits, hedges and tax. **BANK MIN 10B** lowers the size floor."] },
  },
  {
    id: "listed", short: "Public companies", uses: ["STOCK", "FA", "PEERS", "OWN", "INSIDE", "SCREEN"], tries: [{ say: "Nvidia in four panels", desk: "COMPANY" }, { say: "Write your own rule", desk: "SCREEN" }],
    plain: { title: "The ordinary stock market is here too",
      body: () => ["To judge something without a price you compare it with things that have one. So Level 3 also covers **7,571 public companies**: price, sales and profit, who owns them, and whether their bosses are buying shares with their own money.", "You can also write a rule in one line, such as “good profits, low debt”. **SCREEN** finds every company that fits, then shows how the same rule would have done each month since 2019. A rule that worked in the past may not work again."],
      words: [["Sales", "Everything customers paid the company, before any costs."], ["Public company", "One whose shares anyone can buy."]] },
    pro: { title: "7,571 listed companies, as reported at the time",
      body: () => ["**STOCK** shows price with P/E, EV/EBITDA and cash-flow yield using only accounts public that day. **FA** is the three statements, quarterly or yearly, with restatements flagged. **PEERS**, **OWN** and **INSIDE** cover the industry, 13F holders and insiders' own trades.", "**SCREEN** compiles your rule to WebAssembly and runs it over 419,776 company-months. Failed and acquired companies are in the test while they traded. Prices are daily closes taken from the SEC's fails-to-deliver files, so they arrive weeks late and some days are missing. Returns leave out dividends, costs and tax."] },
  },
  {
    id: "futures", short: "What could happen", uses: ["DEFAULT", "OPTION", "VALUE"], tries: [{ say: "What must Nvidia do to earn its price?", cmd: "VALUE nvda" }, { say: "Price an option", cmd: "OPTION nvda" }, { say: "Chance of failing", cmd: "DEFAULT nvda" }],
    plain: { title: "Nobody knows the future, so draw many",
      body: () => ["Here is one company living through 200 possible futures. The orange line is what it owes. Futures that end below it are ones where it **cannot pay its debts**. Make the company jumpier and count again.", "Three screens use this idea. **DEFAULT**: how likely is it to fail? **OPTION**: what is it worth to be allowed to buy later at today's price? **VALUE**: how fast must the company grow to deserve its price?"],
      words: [["Default", "Not paying back what you owe."], ["Jumpy", "How much a price tends to move about. The proper word is volatility."]] },
    pro: { title: "Merton, option trees and a reverse DCF",
      body: () => ["**DEFAULT** is Merton's 1974 model: equity as a call on the assets, struck at the debt, solved weekly from price and past volatility. **OPTION** prices American and European contracts with Greeks, implied volatility and a profit map over price and time.", "**VALUE** runs the cash flow backwards: the growth and margin that today's price already assumes, 1,215 cases as a landscape and 20,000 random futures. Option quotes are licensed, so volatility comes from past prices."] },
  },
  {
    id: "buyout", short: "Buyouts", uses: ["LBO", "DEALS"], tries: [{ say: "Buy Kohl's with borrowed money", desk: "BUYOUT" }, { say: "Real deals and what they paid", cmd: "DEALS" }],
    plain: { title: "Buying a whole company with borrowed money",
      body: () => ["Think of buying a house with a mortgage. If you put down little and the house goes up, you do very well. If it goes down, you can lose everything you put in.", "Some firms buy entire companies this way. Slide the borrowed part up: the typical future gets **better**, and more futures end in **loss**. **LBO** does it for a real company, and **DEALS** lists real buyouts and what was paid."],
      words: [["Buyout", "Buying all of a company, often with mostly borrowed money. Also called an LBO."], ["$2 back for each $1", "You put in $1 of your own and ended with $2."]] },
    pro: { title: "An LBO with a distribution, not a base case",
      body: () => ["**LBO** builds sources and uses, a term loan with cash sweep, junior debt, the interest-deduction cap in force that day and a fitted exit multiple, then lives through **32,768 futures**. It gives the return range, the chance of running out of cash, the most you could pay for a target return, and an Excel file with live formulas.",
        "On sealed 2026 data the 80% ranges held 78 to 87% of the time, but the central value forecast was no better than no change, so read the range and not the middle. It cannot pick targets. **DEALS** reruns real take-privates as they looked the day before the news."] },
  },
  {
    id: "risk", short: "Bad days", uses: ["PORT", "MANAGERS"], tries: [{ say: "Berkshire's book", cmd: "PORT berkshire" }, { say: "Type your own", cmd: "PORT NVDA 40, AAPL 30, GME -20" }],
    plain: { title: "How bad can a bad day be?",
      body: () => ["Every grain is a real day on the US stock market since 2019. Most sit in the middle: up a bit, down a bit. The orange ones on the left are the days people remember.", "**PORT** does this for any list of shares, yours or a famous investor's. It says what a bad day could cost, what causes it, how the list would have fared in past crashes, and which few trades would make it calmer. **MANAGERS** lists the big investors whose holdings are public."],
      words: [["Portfolio", "Everything one investor owns."], ["Crash", "A sudden, large fall in the whole market."]] },
    pro: { title: "Factor risk from prices with holes in them",
      body: () => ["Free closes cover about a third of companies on a given day, so **PORT** uses a 28-factor model whose filter handles missing prices exactly. It gives 95% and 99% loss limits, a split by factor, past crashes, and the fewest trades to a risk target.", "Out of sample on 20,671 fund-days of real 13F books, losses passed the 95% limit 5.55% of the time and the 99% limit 1.60%. It is too tight on pure style spreads (8.28% and 2.51%) and no clear gain over a market-beta model on real books."] },
  },
  {
    id: "map", short: "The map", uses: ["UNIVERSE"], tries: [{ say: "Fly through the real one", desk: "UNIVERSE" }],
    plain: { title: "The whole market as a map",
      body: (d) => [`Each dot is a company, and there are **${count(d.file.stars.all)}** in the full map. Two dots sit close together when the **same investors own both**. Nobody told it which companies make drugs or lend money, yet those end up as neighbourhoods.`, "Drag the picture to turn it. In the terminal you can click a dot to see its neighbours, light up everything one investor owns, or press play to watch it change from 2018."] },
    pro: { title: "Companies placed by common ownership",
      body: (d) => [`Each of ${count(d.file.stars.all)} assets is described by how far each 13F manager, fund or lender overweights it against the market, so index funds say nothing. That is reduced by a randomised SVD and laid out by exact 3-D t-SNE, each quarter starting from the last.`, "Closeness does carry over to returns, weakly: with the market removed, the nearest six move together at 0.088, against 0.047 for a random name in the same sector and 0.002 for any two. A way to explore, not a signal."] },
  },
  {
    id: "screen", short: "Driving it", uses: ["HELP"], tries: [{ say: "Open the terminal", desk: "MARKET" }],
    plain: { title: "How to use it, in five moves",
      body: () => ["**1.** Press a number key, **1** to **0**, for a ready-made screen.", "**2.** Press **/** and type anything: a company, a fund, a loan, a question word.", "**3.** Drag the **clock** to travel back in time.", "**4.** Click any row, bar or dot to go deeper. Point at things to read them.", "**5.** Lost? Every panel has a **?** that opens this guide at the right page. The address in your browser always holds exactly what you see, so you can send it to a friend."] },
    pro: { title: "Keyboard first, panels everywhere",
      body: () => ["**1** to **0** load desks. **/** or ⌘K opens the command line: Enter runs in this panel, Shift+Enter beside it. **[** and **]** move the clock a month, **{** and **}** a year. Any command takes **ASOF 2023-03-09**.", "Panels with the same letter follow one company. Split, drag, resize, fill the screen, undo, and save layouts by name. Tables export to Excel and CSV. The URL holds the day and the layout, so a link reopens the exact view. **?** lists every key."] },
  },
  {
    id: "mark", short: "What it is not", uses: [], tries: [],
    plain: { title: "What to keep in mind",
      body: () => ["**It is not live.** Loan and share values run to the end of September 2026, stock prices to 27 November 2026.", "**Values are opinions.** When two funds disagree that is something to look into, not free money.", "**It is not advice.** Nothing here tells you what to buy.", "Everything comes from free public US government files, and all of it runs inside your browser: no account, no tracking of what you type. Below is **every command**. Click one to try it."] },
    pro: { title: "Limits, and how it is built",
      body: () => ["**Not a feed.** Filings run to 30 September 2026 for loans and shares and 18 December for banks; closes to 27 November. No quotes, news or chat: those are licensed.", "**Survivorship and tagging.** Accounts are as good as companies' own tags; blanks stay blank. The buyout model learned from companies that survived, so it understates risk.", "**Built from** SQL behind one clock (DuckDB), five Rust engines and three in C++, all compiled to WebAssembly and running in this tab with no server. Every engine is checked against SQL, a textbook answer or a second implementation. Below is **every command**."] },
  },
];

/** One line for each command, in everyday words. */
export const EASY: Record<Verb, string> = {
  MARKET: "Every private loan, how it is doing, and what changed", WALL: "All loans or banks over time, worst at the top", BOOK: "Who owns something, and what each owner says it is worth", MARK: "One loan, share or bank, followed over time",
  GAP: "Where owners disagree most", CROSS: "Every lender compared with every other", FIRST: "Who spotted trouble before the others", FUND: "One fund compared with everyone else", TODAY: "What each owner will probably report next", SHOCK: "How few failures would bring lenders down",
  WORTH: "What your startup shares may be worth", DEAL: "Who is paid what when a startup is sold", CROSSOVER: "What funds said, against the first public price", TAPE: "The newest reports, one by one",
  STOCK: "One company's share price and whether it looks dear", FA: "Its sales, costs, profit and debts", VALUE: "How fast it must grow to deserve its price", PEERS: "The company beside its rivals", OWN: "The big investors who own it", INSIDE: "What its own bosses bought and sold", DEFAULT: "How likely it is to fail on its debts", OPTION: "What the right to buy or sell later is worth",
  LBO: "Buy the whole company with borrowed money", DEALS: "Real buyouts and what was paid", SCREEN: "Find companies with a rule you write", UNIVERSE: "The whole market as a map you can fly through", PORT: "What a list of shares could lose on a bad day", MANAGERS: "Big investors and what they hold", BANK: "Banks with the largest hidden losses",
  CURVE: "US interest rates on any day", BOND: "What a government bond was worth on any day", REWIND: "Play the past like a film", REPLAY: "A guessing game against the past", HELP: "All the commands",
};
