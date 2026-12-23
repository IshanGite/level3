// The command language. Every panel is one command; the command line edits the focused panel.
//
//   REWIND                     the whole private market on any day; press play
//   FIRST                      one lender cuts a loan alone: do the others follow?
//   WORTH <company>            what your private-company shares are worth to the funds that own them
//   BOOK <name>                every holder's value as a resting order: depth over time, ladder now
//   WALL [LOAN | BANK]         a whole market at once, one row per borrower or bank
//   CROSS                      every lender against every other; what if one of them is right?
//   BANK [ALL | MIN 10B]       banks ranked by bond losses against equity
//   MARK <name>                one asset: every holder's value (a bank shows its quarters)
//   DEAL <company> [AT 7B]     who gets what, worked out from the contracts themselves
//   GAP LOAN | SHARE           where holders disagree most (a place to dig, not a signal)
//   FUND <name>                one lender group or fund against everyone else
//   TAPE [BANK|LOAN|SHARE]     every claim public by the clock, newest first
//   REPLAY [BANK|LOAN]         rank five with the future hidden, then roll the clock
//   STOCK | FA | VALUE | PEERS | OWN | INSIDE | DEFAULT | OPTION <company>    one listed company, by ticker or name
//   SCREEN <rule> [BY field [ASC]]   every listed company against a rule, now and at every month end since 2019
//   CURVE                      the Treasury curve on the clock's day
//   BOND [1.5%] [10] [BOUGHT <yyyy-mm-dd>]   a Treasury bond, and what it did after the day it was bought
//   CROSSOVER                  what private funds said a company was worth, against what the market then paid
//   HELP
//
// Any command may end with ASOF <yyyy-mm-dd>, which moves the shared clock.

export type Verb = "FIRST" | "WORTH" | "REWIND" | "BOOK" | "WALL" | "CROSS" | "BANK" | "MARK" | "DEAL" | "GAP" | "FUND" | "TAPE" | "REPLAY" | "HELP"
  | Firm | "SCREEN" | "CURVE" | "BOND" | "CROSSOVER";
/** Commands about one listed company. */
export type Firm = "STOCK" | "FA" | "VALUE" | "PEERS" | "OWN" | "INSIDE" | "DEFAULT" | "OPTION";
export const FIRMS: string[] = ["STOCK", "FA", "VALUE", "PEERS", "OWN", "INSIDE", "DEFAULT", "OPTION"];
export type Cmd =
  | { verb: "BANK"; minAssets: number }
  | { verb: "MARK"; query: string }
  | { verb: "BOOK"; query: string }
  | { verb: "WALL"; kind: "loan" | "bank" }
  | { verb: "CROSS" }
  | { verb: "REWIND" }
  | { verb: "FIRST" }
  | { verb: "WORTH"; query: string }
  | { verb: "DEAL"; query: string; at: number | null }
  | { verb: "GAP"; kind: "loan" | "share" }
  | { verb: "FUND"; query: string }
  | { verb: "TAPE"; kind: "all" | "bank" | "loan" | "share" }
  | { verb: "REPLAY"; kind: "bank" | "loan" }
  | { verb: "HELP" }
  | { verb: Firm; query: string }
  | { verb: "SCREEN"; rule: string; by: string; up: boolean }
  | { verb: "CURVE" }
  | { verb: "BOND"; coupon: number | null; years: number; bought: string | null }
  | { verb: "CROSSOVER" };

export type Parsed = { cmd: Cmd; asof?: string; text: string } | { error: string };

export const VERBS: { verb: Verb; args: string; does: string }[] = [
  { verb: "REWIND", args: "", does: "The whole private market on any day since 2022, typically rebuilt in under a millisecond" },
  { verb: "FIRST", args: "", does: "One lender cuts a loan alone. Do the others follow?" },
  { verb: "WORTH", args: "<company>", does: "You own shares in a private company: what do the funds that own it say they are worth?" },
  { verb: "BOOK", args: "<name>", does: "An order book built from opinions: every holder's value as a resting order" },
  { verb: "WALL", args: "[LOAN | BANK]", does: "Every private loan, or every large bank, on one screen" },
  { verb: "CROSS", args: "", does: "Every lender against every other, and what it costs if one is right" },
  { verb: "BANK", args: "[ALL | MIN 10B]", does: "Banks ranked by held-to-maturity bond losses against equity" },
  { verb: "MARK", args: "<name>", does: "One asset: what each holder says it is worth" },
  { verb: "DEAL", args: "<company> [AT 7B]", does: "Who gets what in a sale or IPO, computed from the wording of the contracts" },
  { verb: "GAP", args: "LOAN | SHARE", does: "Where holders disagree most: a place to dig, not a signal" },
  { verb: "FUND", args: "<name>", does: "One lender group or fund against everyone else's value" },
  { verb: "TAPE", args: "[BANK | LOAN | SHARE]", does: "Every claim public by the clock, newest filing first" },
  { verb: "REPLAY", args: "[BANK | LOAN]", does: "Rank five with the future hidden, then roll the clock forward" },
  { verb: "STOCK", args: "<company>", does: "A listed company's price, and its valuation from the accounts public each day" },
  { verb: "FA", args: "<company>", does: "Its accounts, line by line. Click a figure for the filing; restated ones are marked" },
  { verb: "VALUE", args: "<company>", does: "What it is worth from its cash flows, and the growth its price assumes" },
  { verb: "PEERS", args: "<company>", does: "Its closest companies by industry and size, side by side" },
  { verb: "OWN", args: "<company>", does: "Its largest holders, and who bought or sold" },
  { verb: "INSIDE", args: "<company>", does: "Shares its directors and executives bought or sold on the market" },
  { verb: "DEFAULT", args: "<company>", does: "The chance it defaults, worked out from its share price and debt" },
  { verb: "OPTION", args: "<company>", does: "Price an option on it: every price, every day to expiry" },
  { verb: "SCREEN", args: "<rule> [BY field]", does: "Any rule, compiled in your browser and replayed over the market since 2019" },
  { verb: "CROSSOVER", args: "", does: "What funds said a private company was worth, against what the market then paid" },
  { verb: "CURVE", args: "", does: "The Treasury curve on any day, with zero and forward rates" },
  { verb: "BOND", args: "[1.5%] [10] [BOUGHT 2021-06-30]", does: "Price a Treasury bond, or follow one from the day it was bought" },
  { verb: "HELP", args: "", does: "Commands and keys" },
];

const DATE = /^\d{4}-\d{2}-\d{2}$/;

function money(s: string): number | null {
  const m = /^(\d+(?:\.\d+)?)([KMBT]?)$/i.exec(s);
  if (!m) return null;
  return Number(m[1]) * ({ "": 1, K: 1e3, M: 1e6, B: 1e9, T: 1e12 } as Record<string, number>)[m[2].toUpperCase()];
}

export function parse(input: string): Parsed {
  let words = input.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return { error: "Type a command, e.g. STOCK NVDA or MARK medallia" };
  let asof: string | undefined;
  const at = words.findIndex((w) => w.toUpperCase() === "ASOF");
  if (at >= 0) {
    asof = words[at + 1];
    if (!asof || !DATE.test(asof) || Number.isNaN(Date.parse(asof))) return { error: "ASOF needs a date like 2023-03-09" };
    words = words.slice(0, at);
  }
  if (!words.length) return { cmd: { verb: "HELP" }, asof, text: "" };   // bare "ASOF <day>" only moves the clock
  const verb = words[0].toUpperCase();
  const rest = words.slice(1);
  const arg = rest.join(" ");
  const up = arg.toUpperCase();
  let cmd: Cmd;
  switch (verb) {
    case "BANK": {
      if (!rest.length) cmd = { verb, minAssets: 50e9 };
      else if (up === "ALL") cmd = { verb, minAssets: 0 };
      else if (rest[0].toUpperCase() === "MIN" && rest[1] && money(rest[1]) !== null) cmd = { verb, minAssets: money(rest[1])! };
      else return { error: "BANK takes nothing, ALL, or MIN 10B" };
      break;
    }
    case "WALL":
      if (!["", "LOAN", "BANK"].includes(up)) return { error: "WALL LOAN or WALL BANK" };
      cmd = { verb, kind: up === "BANK" ? "bank" : "loan" };
      break;
    case "CROSS":
      if (arg) return { error: "CROSS takes nothing: click a lender inside it" };
      cmd = { verb };
      break;
    case "FIRST":
      if (arg) return { error: "FIRST takes nothing" };
      cmd = { verb };
      break;
    case "REWIND":
      if (arg) return { error: "REWIND takes nothing: press play, or add ASOF 2025-03-31" };
      cmd = { verb };
      break;
    case "WORTH":
    case "BOOK":
    case "MARK":
    case "FUND":
      if (!arg) return { error: `${verb} needs a name, e.g. ${verb === "FUND" ? "FUND blackstone" : `${verb} databricks`}` };
      cmd = { verb, query: arg };
      break;
    case "DEAL": {
      const cut = rest.findIndex((w) => w.toUpperCase() === "AT");
      const query = (cut >= 0 ? rest.slice(0, cut) : rest).join(" ");
      const at = cut >= 0 ? money(rest.slice(cut + 1).join("")) : null;
      if (!query || (cut >= 0 && !at)) return { error: "DEAL needs a company, e.g. DEAL servicetitan or DEAL servicetitan AT 7B" };
      cmd = { verb, query, at };
      break;
    }
    case "GAP":
      if (up !== "LOAN" && up !== "SHARE" && up !== "") return { error: "GAP LOAN or GAP SHARE" };
      cmd = { verb, kind: up === "SHARE" ? "share" : "loan" };
      break;
    case "TAPE":
      if (!["", "ALL", "BANK", "LOAN", "SHARE"].includes(up)) return { error: "TAPE, TAPE BANK, TAPE LOAN or TAPE SHARE" };
      cmd = { verb, kind: (up.toLowerCase() || "all") as "all" | "bank" | "loan" | "share" };
      break;
    case "REPLAY":
      if (!["", "BANK", "LOAN"].includes(up)) return { error: "REPLAY BANK or REPLAY LOAN" };
      cmd = { verb, kind: up === "LOAN" ? "loan" : "bank" };
      break;
    case "STOCK": case "FA": case "VALUE": case "PEERS": case "OWN": case "INSIDE": case "DEFAULT": case "OPTION":
      if (!arg) return { error: `${verb} needs a company, e.g. ${verb} NVDA` };
      cmd = { verb, query: arg };
      break;
    case "SCREEN": {
      const m = /^(.*?)(?:\s+by\s+([a-z_]+)(?:\s+(asc|desc))?)?$/i.exec(arg)!;
      cmd = { verb, rule: m[1].trim() || "cap > 10B", by: (m[2] ?? "cap").toLowerCase(), up: m[3]?.toLowerCase() === "asc" };
      break;
    }
    case "CURVE":
    case "CROSSOVER":
      if (arg) return { error: `${verb} takes nothing` };
      cmd = { verb };
      break;
    case "BOND": {
      const cut = rest.findIndex((w) => w.toUpperCase() === "BOUGHT"), bought = cut >= 0 ? rest[cut + 1] ?? "" : null;
      const nums = cut >= 0 ? rest.slice(0, cut) : rest, coupon = nums.find((w) => w.endsWith("%")), years = nums.find((w) => /^\d+(\.5)?$/.test(w));
      if (nums.length !== +!!coupon + +!!years || (coupon && !/^\d+(\.\d+)?%$/.test(coupon)) || (years && !(Number(years) >= 1 && Number(years) <= 30)) || (bought !== null && (!DATE.test(bought) || Number.isNaN(Date.parse(bought)))))
        return { error: "BOND 1.5% 10 or BOND 1.5% 10 BOUGHT 2021-06-30 (1 to 30 years)" };
      cmd = { verb, coupon: coupon ? parseFloat(coupon) / 100 : null, years: years ? Number(years) : 10, bought };
      break;
    }
    case "HELP":
    case "?":
      cmd = { verb: "HELP" };
      break;
    default:
      return { error: `Unknown command ${words[0]}. Try REWIND, WORTH, FIRST, BOOK, WALL, CROSS, BANK, MARK, DEAL, GAP, FUND, TAPE, REPLAY, STOCK, FA, VALUE, PEERS, OWN, INSIDE, DEFAULT, OPTION, SCREEN, CROSSOVER, CURVE, BOND or HELP` };
  }
  return { cmd, asof, text: [words[0].toUpperCase(), ...rest].join(" ") };
}

// ------------------------------------------------------------------ name search

export type Entry = { key: string; name: string; kind: string; size: number };

const norm = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, " ").trim();

/** Rank directory entries against a typed name: exact key, then prefix, then word prefix, then substring. */
export function search(entries: Entry[], query: string, limit = 8): Entry[] {
  const q = norm(query.replace(/^(bank|loan|share|firm|series):/i, ""));
  if (!q) return [];
  const exact = entries.find((e) => e.key.toLowerCase() === query.toLowerCase());
  const scored: [number, Entry][] = [];
  for (const e of entries) {
    const n = norm(e.name);
    const k = norm(e.key.split(":").slice(1).join(":"));
    let s = -1;
    if (n === q || k === q) s = 0;
    else if (n.startsWith(q) || k.startsWith(q)) s = 1;
    else if ((" " + n).includes(" " + q)) s = 2;
    else if (n.includes(q) || k.includes(q)) s = 3;
    if (s >= 0) scored.push([s, e]);
  }
  scored.sort((a, b) => a[0] - b[0] || b[1].size - a[1].size || a[1].name.localeCompare(b[1].name));
  const out = scored.slice(0, limit).map((x) => x[1]);
  return exact ? [exact, ...out.filter((e) => e !== exact)].slice(0, limit) : out;
}
