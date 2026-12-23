// The figures a rule can use. Both tables, one day's companies and every month's, carry all of them under these names.
import type { Frame } from "../db";
import { money, pct, sharePrice, signedPct } from "../format";
import { times } from "./parts";

export type Field = { k: string; label: string; what: string; fmt: (v: number) => string; log?: boolean };
const f = (k: string, label: string, what: string, fmt: (v: number) => string, log = false): Field => ({ k, label, what, fmt, log });
const share = (v: number) => pct(v, 1);
export const FIELDS: Field[] = [
  f("cap", "Market value", "price × shares", money, true), f("ev", "Enterprise value", "market value + debt − cash", money, true), f("price", "Price", "last close", sharePrice, true), f("ret", "One year", "price change over a year", (v) => signedPct(v, 0)),
  f("revenue", "Sales", "last twelve months", money, true), f("net", "Net profit", "last twelve months", money), f("ebit", "Operating income", "last twelve months", money), f("ebitda", "EBITDA", "operating income + depreciation and amortization", money), f("fcf", "Free cash flow", "cash from operations − capital spending", money),
  f("cash", "Cash", "and short-term investments", money, true), f("debt", "Debt", "long and short term", money, true), f("equity", "Equity", "assets − liabilities", money), f("assets", "Assets", "all of them", money, true),
  f("growth", "Sales growth", "on the year before", (v) => signedPct(v, 0)), f("gross_margin", "Gross margin", "gross profit ÷ sales", share), f("margin", "Operating margin", "operating income ÷ sales", share), f("net_margin", "Net margin", "net profit ÷ sales", share), f("rd", "R&D share", "research ÷ sales", share),
  f("pe", "P/E", "market value ÷ profit", times, true), f("ps", "P/S", "market value ÷ sales", times, true), f("pb", "P/B", "market value ÷ equity", times, true), f("ev_ebitda", "EV/EBITDA", "enterprise value ÷ EBITDA", times, true), f("ev_ebit", "EV/EBIT", "enterprise value ÷ operating income", times, true),
  f("fcf_yield", "FCF yield", "free cash flow ÷ market value", share), f("payout", "Payout yield", "dividends and buybacks ÷ market value", share), f("roe", "ROE", "profit ÷ equity", share),
  f("leverage", "Net debt/EBITDA", "years of EBITDA to repay net debt", times), f("cover", "Interest cover", "operating income ÷ interest", times, true), f("current", "Current ratio", "current assets ÷ current liabilities", times, true)];
export const FIELD = new Map(FIELDS.map((x) => [x.k, x]));
export const COLUMNS: ReadonlySet<string> = new Set(FIELDS.map((x) => x.k));
export const EXAMPLES: [string, string][] = [
  ["Good and cheap", "cap > 1B and roe > 15% and rank(fcf_yield) > 0.8"], ["Cheap for its industry", "cap > 2B and ev_ebitda < industry(ev_ebitda) / 2 and growth > 0"], ["Fast and profitable", "cap > 5B and growth > 30% and margin > 15%"],
  ["Rule of 40", "cap > 1B and growth + fcf / revenue > 40% and gross_margin > 60%"], ["Cannot pay its interest", "revenue > 500M and cover < 1 and leverage > 4"], ["Worth less than its cash", "cap < cash - debt and cap > 50M"]];

/** A table built in the page, in the shape a query returns, so the grid and the CSV button can use it. */
export function table(cols: Record<string, ArrayLike<unknown>>): Frame {
  const names = Object.keys(cols), v = Object.values(cols), n = v[0]?.length ?? 0, get = (r: number, c: number) => { const x = v[c][r]; return typeof x === "number" && Number.isNaN(x) ? null : x; };
  return { names, n, get, idx: (k) => names.indexOf(k), rows: () => Array.from({ length: n }, (_, r) => Object.fromEntries(names.map((k, c) => [k, get(r, c)]))),
    floats: (k) => Float32Array.from({ length: n }, (_, r) => Number(cols[k][r] ?? NaN)) };
}
