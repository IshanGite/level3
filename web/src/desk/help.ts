// What each command is for, at the length the Help screen has room for, and one of each that is worth opening.
import type { Verb } from "../commands";

export const EXAMPLE: Partial<Record<Verb, string>> = {
  WALL: "WALL LOAN", BOOK: "BOOK databricks", MARK: "MARK medallia", GAP: "GAP LOAN", FUND: "FUND kkr", TODAY: "TODAY databricks", SHOCK: "SHOCK 5", WORTH: "WORTH databricks", DEAL: "DEAL chime", STOCK: "STOCK nvda", FA: "FA nvda", VALUE: "VALUE nvda", PEERS: "PEERS nvda", OWN: "OWN nvda", INSIDE: "INSIDE nvda",
  DEFAULT: "DEFAULT nvda", OPTION: "OPTION nvda", LBO: "LBO KSS BID 30%", SCREEN: "SCREEN cap > 1B and roe > 15% BY roe", PORT: "PORT berkshire", BOND: "BOND 1.5% 10 BOUGHT 2021-06-30", REPLAY: "REPLAY LOAN",
};

export const LONG: Record<Exclude<Verb, "HELP">, string> = {
  MARKET: "Every private loan that more than one lender values, as threads falling away from full price, with the biggest falls, who values things high or low, and what was filed last. Point at a thread to read it; click to keep it.",
  WALL: "A whole market on one screen, worst at the top, brighter means more trouble. Move the mouse to magnify, click to open a row. WALL BANK does the same for banks.",
  BOOK: "An order book built from opinions. Every value a holder filed rests at its price until that holder files again, and fades as it ages. Brighter means more dollars. Scroll to zoom the price, click a level to see who is there.",
  MARK: "One asset. A bank shows its quarters; a loan or share shows what every holder says it is worth, and how that moved.",
  GAP: "Where holders disagree most. A place to dig, not a signal.",
  CROSS: "Every lender against every other on the loans they share. Click a lender to see what the rest would lose if that lender is right.",
  FIRST: "One lender cuts a loan while the rest still call it healthy. Did they follow? Counts the calls nobody followed too.",
  FUND: "One lender group or fund against everyone else on the same assets.",
  TODAY: "Funds file months late, each on its own day. This estimates what every fund's next filing will say from what the others have already filed, with a range, and shows how it scored on 34,495 filings it had never seen. Name a company to see it holder by holder.",
  SHOCK: "The fewest borrowers whose failure would push that many lending funds under 150% coverage, with a proof that no smaller set can, checked in your browser by separate code. Or name the borrowers yourself: SHOCK medallia + zendesk.",
  WORTH: "You own shares or options in a private company: what do the funds that own it say one share is worth? What you type stays in your browser.",
  DEAL: "Who gets what when a startup is sold or listed, worked out from its contracts: every sentence priced, fund values tested, a buyout bid built. Try servicetitan, chime or circle.",
  CROSSOVER: "What funds said a private company was worth, against the price when it listed.",
  TAPE: "Every claim public by the clock, newest first.",
  STOCK: "A listed company's price, market value and multiples, using only the accounts filed by the clock. The tabs lead to the commands below.",
  FA: "Income statement, balance sheet and cash flow by quarter or year. A small triangle marks a figure the company later changed. Click any figure for the filing behind it.",
  VALUE: "What growth would today's price need? A cash-flow model you can move, solved for every growth and margin at once, and 20,000 random futures.",
  PEERS: "The company beside the closest ones in its industry, by size.",
  OWN: "The managers that hold it, and what they bought or sold last quarter.",
  INSIDE: "What its directors and executives bought or sold on the open market with their own money.",
  DEFAULT: "The chance it cannot pay its debts within a year, worked out from its share price, every week.",
  OPTION: "Price an option, see its profit at every share price and day, or type a price and read the volatility it assumes.",
  LBO: "Buy a listed company with borrowed money: sources and uses, the debt schedule, 32,768 futures, what each side makes and the most you could pay. The Excel button gives you the model with live formulas.",
  DEALS: "Real buyouts of listed companies and what they paid. Open one to run it as it looked the day before the news.",
  SCREEN: "Write any rule. It is compiled and tested on every company today, then replayed over every month end since 2019. A rule can compare with its industry: pe < industry(pe).",
  UNIVERSE: "The whole market in three dimensions. Two companies sit close when the same managers own both. Drag to turn, scroll or pinch to zoom, click a star for its neighbours, double-click to open it. PLAY runs it forward from 2018.",
  PORT: "What a book of shares can lose on a bad day and why, how it would have fared in past crashes, and the fewest trades that cut its risk.",
  MANAGERS: "Every fund that files its holdings, by size, risk, crowding and how fast it could sell. Click one to open its book.",
  BANK: "Banks ranked by hidden bond losses against equity. BANK ALL drops the $50B size floor; BANK MIN 10B sets it.",
  CURVE: "US Treasury yields on any day, with the zero and forward rates inside them.",
  BOND: "Any Treasury bond, priced on any day since it was bought.",
  REWIND: "Every filed loan and share value on any day since 2022. Press play to watch them arrive, move and expire. CHECK AGAINST SQL rebuilds the day a second way and compares every figure.",
  REPLAY: "Five assets with the future hidden. Rank them, lock it in, then roll the clock forward and score against a simple rule.",
};
