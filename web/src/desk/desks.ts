// Desks: whole layouts on one key. Each opens on a day that shows what it is for.
import type { Verb } from "../commands";

export const FIRST_DAY = "2019-01-01";
export const TODAY = "2026-12-21";

export type Desk = { key: string; name: string; group: string; what: string; day: string; layout: string };
const SCREEN = encodeURIComponent("SCREEN cap > 1B and roe > 15% and rank(fcf_yield) > 0.8").replace("(", "%28").replace(")", "%29");
export const DESKS: Desk[] = [
  { key: "1", name: "MARKET", group: "Private markets", what: "Private credit and private shares, now", day: TODAY,
    layout: "p1:MARKET" },
  { key: "2", name: "UNIVERSE", group: "Whole market", what: "Every company and private asset, placed by who owns it", day: TODAY,
    layout: "p1:UNIVERSE" },
  { key: "3", name: "CREDIT", group: "Private markets", what: "One troubled loan and everyone who holds it", day: TODAY,
    layout: "R36(p1~a:WALL%20LOAN,C52(p2~a:BOOK%20medallia,R50(p3~a:MARK%20medallia,p4~a:GAP%20LOAN)))" },
  { key: "4", name: "CONTAGION", group: "Private markets", what: "The fewest failures that break the lending funds, and what each fund should file next", day: TODAY,
    layout: "R56(p1:SHOCK%205,p2:TODAY%20LOAN)" },
  { key: "5", name: "VENTURE", group: "Private markets", what: "Four private companies as order books", day: TODAY,
    layout: "R50(C50(p1:BOOK%20anthropic,p2:BOOK%20databricks),C50(p3:BOOK%20stripe,p4:BOOK%20canva))" },
  { key: "6", name: "COMPANY", group: "Listed companies", what: "One listed company in four linked panels: price, accounts, value and owners", day: TODAY,
    layout: "R52(C56(p1~a:STOCK%20NVDA,p2~a:FA%20NVDA),C56(p3~a:VALUE%20NVDA,p4~a:OWN%20NVDA))" },
  { key: "7", name: "BUYOUT", group: "Listed companies", what: "Buy a listed company with borrowed money, next to every real deal", day: TODAY,
    layout: "R64(p1~a:LBO%20KSS,C55(p2~a:DEALS,p3~a:STOCK%20KSS))" },
  { key: "8", name: "RISK", group: "Whole market", what: "What a manager's book can lose, against every other manager", day: TODAY,
    layout: "R60(p1~a:PORT%20berkshire,p2~a:MANAGERS)" },
  { key: "9", name: "SCREEN", group: "Listed companies", what: "Type a rule and replay it over every listed company since 2019", day: TODAY,
    layout: `p1:${SCREEN}` },
  { key: "0", name: "RATES", group: "Whole market", what: "The bonds that sank Silicon Valley Bank, priced any day", day: "2023-03-09",
    layout: "R50(p1:CURVE,C50(p2:BOND%201.5%25%2010%20BOUGHT%202021-06-30,p3:MARK%20bank%3A719739))" },
  { key: "", name: "LENDERS", group: "Private markets", what: "Every loan over time, one order book, and lender against lender", day: TODAY,
    layout: "R40(p1:WALL%20LOAN,C54(p2:BOOK%20databricks,p3:CROSS))" },
  { key: "", name: "SVB 2022", group: "Replays", what: "Banks, 100 days before Silicon Valley Bank failed", day: "2022-11-30",
    layout: "R42(p1~a:WALL%20BANK,C50(p2~a:BANK,p3~a:MARK%20bank%3A719739))" },
  { key: "", name: "REWIND", group: "Replays", what: "Press play: four years of private-market opinions arriving", day: TODAY,
    layout: "R66(p1:REWIND,C50(p2:BOOK%20databricks,p3:BOOK%20medallia))" },
  { key: "", name: "CONTRACT", group: "Private markets", what: "A startup's payout, worked out from its charter", day: "2024-11-20",
    layout: "R58(p1:DEAL%20servicetitan%20AT%207B,C55(p2:BOOK%20servicetitan,p3:MARK%20servicetitan))" },
  { key: "", name: "WORTH", group: "Private markets", what: "You own shares in a private company: what are they worth?", day: TODAY,
    layout: "R50(p1:WORTH%20databricks,p2:FIRST)" },
];

/** The commands by the question they answer, in the order a desk would ask. */
export const SHELVES: { name: string; verbs: Verb[] }[] = [
  { name: "Private markets", verbs: ["MARKET", "WALL", "BOOK", "MARK", "GAP", "CROSS", "FIRST", "FUND", "TODAY", "SHOCK", "WORTH", "DEAL", "CROSSOVER", "TAPE"] },
  { name: "Listed companies", verbs: ["STOCK", "FA", "VALUE", "PEERS", "OWN", "INSIDE", "DEFAULT", "OPTION", "LBO", "DEALS", "SCREEN"] },
  { name: "Whole market", verbs: ["UNIVERSE", "PORT", "MANAGERS", "BANK", "CURVE", "BOND"] },
  { name: "Replays", verbs: ["REWIND", "REPLAY"] },
];
