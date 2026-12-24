// The command language. Every panel is one command; the command line edits the focused panel.
//
//   MARKET                     private credit and private shares now, on one linked page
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
//   SHOCK [5 | name + name] [LEFT 40%] [IMPACT 40%]   the fewest failures that break that many lending funds, proven
//   TODAY [LOAN | SHARE | name]   what each fund's next filing should say, from what the others have filed
//   PORT <manager> | NVDA 40, AAPL 30, GME -20 [ON 10M] [CUT 20%]   what a book of shares can lose, why, and the fewest trades that fix it
//   MANAGERS                   every manager that files its holdings: size, risk, crowding, how fast it could sell
//   LBO <company> [BID 30%] [DEBT 6X | DEBT 2.65B] [JUNIOR 1X] [YEARS 5] …   buy it with borrowed money: every way that could go
//   DEALS                      real cash buyouts of listed companies, each one replayable the day before the news
//   UNIVERSE [company | manager]   every company and private asset in three dimensions, placed by who owns it
//   HELP
//
// Any command may end with ASOF <yyyy-mm-dd>, which moves the shared clock.

export type Verb = "MARKET" | "FIRST" | "WORTH" | "REWIND" | "BOOK" | "WALL" | "CROSS" | "BANK" | "MARK" | "DEAL" | "GAP" | "FUND" | "TAPE" | "REPLAY" | "HELP"
  | Firm | "SCREEN" | "CURVE" | "BOND" | "CROSSOVER" | "SHOCK" | "TODAY" | "PORT" | "MANAGERS" | "DEALS" | "UNIVERSE";
/** Commands about one listed company. */
export type Firm = "STOCK" | "FA" | "VALUE" | "PEERS" | "OWN" | "INSIDE" | "DEFAULT" | "OPTION" | "LBO";
export const FIRMS: string[] = ["STOCK", "FA", "VALUE", "PEERS", "OWN", "INSIDE", "DEFAULT", "OPTION", "LBO"];
export type Cmd =
  | { verb: "BANK"; minAssets: number }
  | { verb: "MARK"; query: string }
  | { verb: "BOOK"; query: string }
  | { verb: "WALL"; kind: "loan" | "bank" }
  | { verb: "MARKET" }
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
  | { verb: Exclude<Firm, "LBO">; query: string }
  | { verb: "LBO"; query: string; set: LboSet }
  | { verb: "SCREEN"; rule: string; by: string; up: boolean }
  | { verb: "CURVE" }
  | { verb: "BOND"; coupon: number | null; years: number; bought: string | null }
  | { verb: "CROSSOVER" }
  | Shock
  | { verb: "TODAY"; kind: "loan" | "share" | ""; query: string }
  | Port
  | { verb: "MANAGERS" }
  | { verb: "DEALS" }
  | { verb: "UNIVERSE"; query: string };
/** What was changed about a buyout. DEBT and JUNIOR are loans in years of EBITDA, LOAN is dollars, YEARS is years, the rest are fractions. */
export type LboSet = Partial<Record<"BID" | "DEBT" | "LOAN" | "JUNIOR" | "YEARS" | "GROWTH" | "MARGIN" | "RATES" | "SPREAD" | "SELL", number>>;
const LBO_RANGE: Record<string, [number, number]> = { BID: [0, 1], DEBT: [0, 40], JUNIOR: [0, 40], YEARS: [1, 7], GROWTH: [-0.1, 0.15], MARGIN: [-0.1, 0.3], RATES: [-0.03, 0.06], SPREAD: [0.02, 0.1], SELL: [-0.3, 0.5] };
const tidy = (v: number, d: number) => String(Number(v.toFixed(d)));
export const lboText = (query: string, c: LboSet) => ["LBO", query, ...Object.entries(c).filter(([, v]) => v != null).map(([k, v]) => k === "LOAN" ? `DEBT ${tidy(v / 1e6, 0)}M` : k === "DEBT" || k === "JUNIOR" ? `${k} ${tidy(v, 2)}X` : k === "YEARS" ? `YEARS ${v}` : `${k} ${tidy(v * 100, 2)}%`)].join(" ");
/** A manager by name, or a typed `list` of companies with percent of capital, negative for a short. `size` is the capital behind a list. */
export type Port = { verb: "PORT"; query: string; list: [string, number][]; size: number; cut: number };
export const portText = (c: Port) => ["PORT", c.list.length ? c.list.map(([n, w]) => `${n} ${w}`).join(", ") : c.query, c.list.length && c.size !== 1e6 ? `ON ${c.size}` : "", c.cut !== 0.2 ? `CUT ${Math.round(c.cut * 100)}%` : ""].filter(Boolean).join(" ");
/** `left`: what a failed loan is still worth. `impact`: how far a loan's price falls if every fund sells all of it. Both from 0 to 1. */
export type Shock = { verb: "SHOCK"; k: number; names: string[]; left: number; impact: number };
export const shockText = (c: Shock) => ["SHOCK", c.names.length ? c.names.join(" + ") : String(c.k), c.left ? `LEFT ${Math.round(c.left * 100)}%` : "", c.impact !== 0.4 ? `IMPACT ${Math.round(c.impact * 100)}%` : ""].filter(Boolean).join(" ");

export type Parsed = { cmd: Cmd; asof?: string; text: string } | { error: string };

export const VERBS: { verb: Verb; args: string; does: string }[] = [
  { verb: "MARKET", args: "", does: "Private credit and private shares now: every shared loan, who values it high or low, and what just moved" },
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
  { verb: "TODAY", args: "[LOAN | SHARE | name]", does: "What each fund's next filing should say, from what the others have already filed" },
  { verb: "SHOCK", args: "[5 | name + name]", does: "The fewest borrowers whose failure breaks that many lending funds, with a proof" },
  { verb: "PORT", args: "<manager> | NVDA 40, AAPL 30, GME -20", does: "What a book of shares can lose and why, how it fares in past crashes, and the fewest trades that cut its risk" },
  { verb: "LBO", args: "<company> [BID 30%] [DEBT 6X]", does: "Buy a listed company with borrowed money: 32,768 futures, what each side makes, and the most you could pay" },
  { verb: "DEALS", args: "", does: "Real buyouts of listed companies, what they paid, each replayable the day before the news" },
  { verb: "MANAGERS", args: "", does: "Every fund that files its holdings, by size, risk, crowding and how fast it could sell" },
  { verb: "UNIVERSE", args: "[company | manager]", does: "The whole market in three dimensions, every company placed by who owns it" },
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
    case "MARKET":
      if (arg) return { error: "MARKET takes nothing: point at a loan or a lender inside it" };
      cmd = { verb };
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
    case "LBO": {
      // Options are read off the end, so a company's own name can hold any word.
      let query = arg;
      const given: LboSet = {}, bad = { error: "LBO needs a company, then any of BID 30% DEBT 6X (or 2.65B) JUNIOR 1X YEARS 5 GROWTH 2% MARGIN 3% RATES 1% SPREAD 5% SELL 10%" };
      for (let m; (m = /^(.*?)\s+(BID|DEBT|JUNIOR|YEARS|GROWTH|MARGIN|RATES|SPREAD|SELL)\s+([-+]?[\d.]+)([%XKMB]?)$/i.exec(query)); query = m[1]) {
        const k = m[2].toUpperCase() as keyof LboSet, unit = m[4].toUpperCase(), n = Number(m[3]), loan = k === "DEBT" || k === "JUNIOR";
        if (k === "DEBT" && /[KMB]/.test(unit)) { given.LOAN = money(m[3] + unit) ?? NaN; if (!(given.LOAN >= 0)) return bad; continue; }
        const v = loan || k === "YEARS" ? n : n / 100, [lo, hi] = LBO_RANGE[k];
        if (!(v >= lo && v <= hi) || (loan ? !["", "X"].includes(unit) : k === "YEARS" ? unit || !Number.isInteger(n) : !["", "%"].includes(unit))) return bad;
        given[k] = v;
      }
      if (!query || /^(BID|DEBT|JUNIOR|YEARS|GROWTH|MARGIN|RATES|SPREAD|SELL)(\s+[-+\d]|$)/i.test(query)) return bad;
      cmd = { verb, query, set: given };
      break;
    }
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
    case "SHOCK": {
      const m = /^(.*?)(?:\s*\bLEFT\s+(\d+)%?)?(?:\s*\bIMPACT\s+(\d+)%?)?$/i.exec(arg)!, what = m[1].trim(), left = Number(m[2] ?? 0) / 100, impact = Number(m[3] ?? 40) / 100;
      const names = /^\d*$/.test(what) ? [] : what.split("+").map((x) => x.trim()).filter(Boolean), k = names.length ? 5 : Number(what || 5);
      if (left > 0.95 || impact > 0.95 || k < 1 || k > 60) return { error: "SHOCK 5 LEFT 40% IMPACT 40%, or SHOCK medallia + zendesk (1 to 60 funds, up to 95%)" };
      cmd = { verb, k, names, left, impact };
      break;
    }
    case "TODAY":
      cmd = /^(loan|share)s?$/i.test(arg) ? { verb, kind: up.startsWith("LOAN") ? "loan" : "share", query: "" } : { verb, kind: "", query: arg };
      break;
    case "UNIVERSE":
      cmd = { verb, query: arg };
      break;
    case "DEALS": case "MANAGERS":
      if (arg) return { error: "MANAGERS takes nothing. For one of them: PORT berkshire" };
      cmd = { verb };
      break;
    case "PORT": {
      const m = /^(.*?)(?:\s+ON\s+\$?(\S+))?(?:\s+CUT\s+(\d+)%?)?$/i.exec(arg)!, what = m[1].trim(), size = m[2] ? money(m[2]) : 1e6, cut = Number(m[3] ?? 20) / 100;
      const parts = what.split(",").map((x) => /^(.*\S)\s+([-−+]?\d+(?:\.\d+)?)%?$/.exec(x.trim())), typed = !/^mgr:/i.test(what) && parts.every(Boolean);
      const list = typed ? parts.map((x) => [x![1], Number(x![2].replace("−", "-"))] as [string, number]) : [];
      if (!what || !size || cut < 0.01 || cut > 0.95 || (!typed && what.includes(",") && parts.some(Boolean)) || list.some(([, w]) => !w || Math.abs(w) > 1000))
        return { error: "PORT berkshire, or PORT NVDA 40, AAPL 30, GME -20 ON 10M (percent of capital, minus for a short), CUT 20%" };
      cmd = { verb, query: typed ? "" : what, list, size, cut };
      break;
    }
    case "HELP":
    case "?":
      cmd = { verb: "HELP" };
      break;
    default:
      return { error: `Unknown command ${words[0]}. Try MARKET, REWIND, WORTH, FIRST, BOOK, WALL, CROSS, BANK, MARK, DEAL, GAP, FUND, TAPE, REPLAY, STOCK, FA, VALUE, PEERS, OWN, INSIDE, DEFAULT, OPTION, SCREEN, CROSSOVER, SHOCK, TODAY, PORT, MANAGERS, UNIVERSE, CURVE, BOND or HELP` };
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
