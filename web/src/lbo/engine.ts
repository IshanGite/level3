// The buyout engine (C++, buyout/src) seen from the page, and the deal it is asked about.
//
// Inside the engine money is counted in units of what the company was worth on the market before the bid, debt included.
// Here a Plan is what a person sets with the sliders, and `terms` turns it into the 36 numbers the engine reads.
import type { Frame } from "../db";
import { yieldAt, type Curve } from "../pricer/engine";
import { num, str } from "../format";

export const YEARS = 7, PATHS = 32768;
const INS = 15, KEPT = 0.02;
export enum In { PRICE, OLD_DEBT, CASH, SENIOR, JUNIOR, SPREAD, JUNIOR_RATE, DISCOUNT, FEES, GROWTH, MARGIN, BASE, EXIT, CAPEX, TAX }

// The engine learned one price level for each of 15 groups of SEC industry codes. Same list as pipeline/risk_inputs.py; a test compares them.
export const FOLD: [number, number][] = [[100, 6], [1000, 4], [1300, 3], [1400, 4], [1500, 5], [2000, 6], [2200, 6], [2400, 4], [2800, 4], [2833, 10], [2837, 4], [2900, 3], [3000, 4], [3500, 5], [3570, 9], [3580, 5], [3600, 9],
  [3700, 5], [3800, 11], [3860, 5], [3900, 6], [4000, 5], [4800, 12], [4900, 13], [5000, 5], [5200, 7], [6000, 0], [6200, 1], [6500, 2], [6770, 14], [6780, 2], [7000, 7], [7370, 8], [7380, 5], [7800, 12], [8000, 11], [8100, 5],
  [8731, 10], [8900, 5], [9000, 14]];
export function sector(sic: number | null): number {
  let at = 14;
  for (const [low, k] of FOLD) { if (low > (sic ?? 0)) break; at = k; }
  return at;
}

export type Firm = {
  asOf: string; filed: string; priced: string; price: number; cap: number; debt: number; cash: number; revenue: number; ebitda: number; sbc: number; tax: number;
  s: number; m: number; g: number; b: number; x: number; da: number; w: number; r: number;
  worth: number;                                                 // shares plus debt less cash: the engine's unit of money
  earns: number;                                                 // EBITDA before stock pay, the figure lenders lend against
};
export function firmOf(f: Frame, cik: number): Firm | null {
  const k = f.idx("cik"), i = Array.from({ length: f.n }, (_, r) => r).find((r) => Number(f.get(r, k)) === cik);
  if (i == null) return null;
  const v = (name: string) => num(f.get(i, f.idx(name))) ?? 0, t = (name: string) => str(f.get(i, f.idx(name)));
  const cap = v("cap"), debt = v("debt"), cash = v("cash"), ebitda = v("ebitda"), sbc = v("sbc");
  return { asOf: t("as_of"), filed: t("filed"), priced: t("priced"), price: v("price"), cap, debt, cash, revenue: v("revenue"), ebitda, sbc, tax: v("tax"), s: v("s"), m: v("m"), g: v("g"), b: v("b"), x: v("x"), da: v("da"), w: v("w"), r: v("r"),
    worth: cap + debt - cash, earns: ebitda + sbc };
}

/** What the engine had learned by the last quarter end before the clock. */
export type Rules = { day: string; beta: number[]; shared: number[]; sales: number[]; margin: number[]; premium: number[]; level: number[] };
export function rulesOf(f: Frame): Rules | null {
  if (!f.n) return null;
  const out: Rules = { day: str(f.get(0, 0)), beta: [], shared: [], sales: [], margin: [], premium: [], level: [] };
  for (let r = 0; r < f.n; r++) (out[str(f.get(r, 1)) as Exclude<keyof Rules, "day">] ??= [])[Number(f.get(r, 2))] = Number(f.get(r, 3));
  return out;
}

/** What private lenders charged on new loans in the half year before the clock. Too few loans before mid-2023, so a stated guess stands in. */
export type Loans = { n: number; known: boolean; spread: number; low: number; high: number; discount: number; floor: number };
export function loansOf(f: Frame): Loans {
  const i = f.n - 1, v = (k: string) => num(f.get(i, f.idx(k)));
  const n = i >= 0 && f.get(i, f.idx("latest")) ? v("loans") ?? 0 : 0;
  if (n < 100) return { n, known: false, spread: 0.055, low: 0.045, high: 0.07, discount: 0.02, floor: 0.0075 };
  return { n, known: true, spread: v("spread")!, low: v("low")!, high: v("high")!, discount: Math.max(0, 1 - (v("paid") ?? 0.99)), floor: v("floor") ?? 0.0075 };
}

export type Plan = {
  bid: number;                                                   // paid above the last share price: 0.3 is 30%
  senior: number; junior: number;                                // loans, as multiples of a year's EBITDA before stock pay
  years: number; growth: number; margin: number; base: number; spread: number; exit: number;
};
export const FEES = 0.02, EXTRA_JUNIOR = 0.04;
/** Everything the buyer must pay for, in money: shares, old debt less spare cash, and fees. */
export const billOf = (c: Firm, bid: number) => { const buy = c.cap * (1 + bid) + c.debt; return buy * (1 + FEES) - (c.cash - KEPT * c.revenue); };
export const mostTurns = (c: Firm) => (c.earns > 0 ? Math.min(12, Math.floor((0.9 * billOf(c, 0)) / c.earns * 10) / 10) : 0);
/** A common shape of deal: a 30% premium, and loans of 45% of the bill but never above six years of EBITDA. */
export function usual(c: Firm, l: Loans, bid = 0.3, years = 5): Plan {
  const senior = c.earns > 0 ? Math.max(0, Math.min(6, Math.floor((0.45 * billOf(c, bid)) / c.earns * 10) / 10)) : 0;
  return { bid, senior, junior: 0, years, growth: 0, margin: 0, base: 0, spread: l.spread, exit: 0 };
}

/** Interest above 30% of profit does not cut a US company's tax bill. Which profit is the law as it stood on the clock's day. */
export function capOnEbit(day: string): number[] {
  const start = Number(day.slice(0, 4)) + (Number(day.slice(5, 7)) - 1) / 12;
  return Array.from({ length: YEARS }, (_, h) => (day < "2025-07-04" && Math.floor(start + h + 0.5) >= 2022 ? 1 : 0));
}
/** The Treasury curve's own path for the one-year rate, year by year. */
export const forwards = (c: Curve) => Array.from({ length: YEARS }, (_, i) => { const h = i + 1, a = yieldAt(c, h), b = i ? yieldAt(c, i) : 0; return (1 + a) ** h / (1 + b) ** i - 1; });

export type World = { firm: Firm; loans: Loans; curve: Curve; day: string };
export function terms(w: World, p: Plan): Float64Array {
  const c = w.firm, u = c.worth, base = forwards(w.curve), out = new Float64Array(36), mid = base.slice(0, p.years).reduce((a, v) => a + v, 0) / p.years;
  out[In.PRICE] = (c.cap * (1 + p.bid)) / u; out[In.OLD_DEBT] = c.debt / u; out[In.CASH] = (c.cash - KEPT * c.revenue) / u;      // some cash stays in the tills
  out[In.SENIOR] = (p.senior * c.earns) / u; out[In.JUNIOR] = (p.junior * c.earns) / u;
  out[In.SPREAD] = p.spread; out[In.JUNIOR_RATE] = Math.max(0, mid + p.base) + p.spread + EXTRA_JUNIOR; out[In.DISCOUNT] = w.loans.discount; out[In.FEES] = FEES;
  out[In.GROWTH] = p.growth; out[In.MARGIN] = p.margin; out[In.BASE] = p.base; out[In.EXIT] = Math.log(1 + p.exit); out[In.CAPEX] = c.x; out[In.TAX] = c.tax;
  out.set(base, INS); out.set(capOnEbit(w.day), INS + YEARS);
  out.set([w.loans.floor, KEPT, 0.01, 0.15, 0.01, 0.014, p.years], INS + 2 * YEARS);
  return out;
}

export type Year = { q: number[]; loss: number; short: number };  // seven points of the multiple, 5 10 25 50 75 90 95%; shares of futures
export type Play = {
  putIn: number;                                                 // the buyer's own money; at or below zero there is nothing to simulate
  lenderLoses: number; lenderLoss: number; years: Year[];
  bridge: { sales: number; margin: number; level: number; debt: number; beyond: number };
};
export type Why = { n: number; short: number; sales: Mean; margin: Mean; level: Mean; base: Mean };
export type Mean = { here: number; all: number; sd: number };
export type Answers = { price: number; margin: number; growth: number; debt: number };

type Exports = {
  memory: WebAssembly.Memory; _initialize(): void; input(n: number): number; output(): number; begin(n: number): void; company(): void; play(n: number): number; future(h: number): number; short_of_cash(): number;
  why(lo: number, hi: number): number; lean(n: number): number; solve(target: number, risk: number, n: number): number; map(up: number, u0: number, u1: number, high: number, over: number, o0: number, o1: number, wide: number, n: number): number; books(lo: number, hi: number): number;
};
export class Engine {
  private n = 0;
  private constructor(private x: Exports) {}
  static async start(wasm: BufferSource | WebAssembly.Module): Promise<Engine> {
    const mod = wasm instanceof WebAssembly.Module ? wasm : await WebAssembly.compile(wasm), none = () => 0;
    const x = (await WebAssembly.instantiate(mod, { wasi_snapshot_preview1: { fd_close: none, fd_seek: none, fd_write: none } })).exports as unknown as Exports;
    x._initialize();
    return new Engine(x);
  }
  private put(v: ArrayLike<number>) { const at = this.x.input(v.length); new Float64Array(this.x.memory.buffer, at, v.length).set(v); }
  private take(n: number) { return new Float64Array(this.x.memory.buffer, this.x.output(), n).slice(); }

  /** Draws every future of one company, before anybody buys it. */
  company(c: Firm, sectorNo: number, r: Rules, paths = PATHS) {
    this.n = paths & ~7;
    this.x.begin(paths);
    this.put([sectorNo, c.s, c.m, c.g, c.b, c.x, c.da, c.w, c.r, ...r.beta, ...r.shared, r.sales.length, r.margin.length, r.premium.length, ...r.level, ...r.sales, ...r.margin, ...r.premium]);
    this.x.company();
  }
  play(t: Float64Array): Play {
    this.put(t);
    const v = this.take(this.x.play(this.n)), years: Year[] = [];
    if (v.length < 2) return { putIn: v[0], lenderLoses: NaN, lenderLoss: NaN, years, bridge: { sales: NaN, margin: NaN, level: NaN, debt: NaN, beyond: NaN } };
    let at = 3;
    for (let h = 0; h < t[35]; h++, at += 9) years.push({ q: Array.from(v.subarray(at, at + 7)), loss: v[at + 7], short: v[at + 8] });
    return { putIn: v[0], lenderLoses: v[1], lenderLoss: v[2], years, bridge: { sales: v[at], margin: v[at + 1], level: v[at + 2], debt: v[at + 3], beyond: v[at + 4] } };
  }
  /** The engine's own memory, good until the next call: every future's multiple after year `h`, from 1. */
  future(h: number): Float32Array { return new Float32Array(this.x.memory.buffer, this.x.future(h), this.n); }
  short(): Float32Array { return new Float32Array(this.x.memory.buffer, this.x.short_of_cash(), this.n); }
  /** What the futures ending between two multiples have in common, for the deal played last. */
  why(lo: number, hi: number): Why {
    const v = this.take(this.x.why(lo, hi)), m = (k: number): Mean => ({ here: v[1 + 3 * k], all: v[2 + 3 * k], sd: v[3 + 3 * k] });
    return { n: v[0], sales: m(0), margin: m(1), level: m(2), base: m(3), short: v[13] };
  }
  lean(t: Float64Array, paths = 4096): Float64Array { this.put(t); return this.take(this.x.lean(Math.min(paths, this.n))); }
  solve(t: Float64Array, target: number, risk: number, paths = 4096): Answers {
    this.put(t);
    const v = this.take(this.x.solve(target, risk, Math.min(paths, this.n)));
    return { price: v[0], margin: v[1], growth: v[2], debt: v[3] };
  }
  /** Middle multiple and chance of running short for any two terms against each other, in the engine's units. `YEAR` is the year of sale. */
  map(t: Float64Array, up: Axis, over: Axis, paths = 2048): { middle: Float64Array; short: Float64Array } {
    this.put(t);
    const v = this.take(this.x.map(up.term, up.from, up.to, up.n, over.term, over.from, over.to, over.n, Math.min(paths, this.n))), n = up.n * over.n;
    return { middle: v.slice(0, n), short: v.slice(n) };
  }
  /** The accounts of the deal played last, in units of `u`: averaged over the futures ending in a range, or with no surprises at all. */
  books(u: number, range?: [number, number] | null): Books {
    const v = this.take(range ? this.x.books(range[0], range[1]) : this.x.books(1, 0)), years: Account[] = [];
    for (let i = 1; i < v.length; i += LINES.length) years.push(Object.fromEntries(LINES.map((k, j) => [k, v[i + j] * (k === "base" ? 1 : u)])) as Account);
    return { n: v[0], years };
  }
}
export const YEAR = INS;
export type Axis = { term: number; from: number; to: number; n: number };
const LINES = ["sales", "ebitda", "da", "capex", "working", "interest", "tax", "senior", "junior", "base", "worth"] as const;
/** A year of the deal: flows during it, balances at its end. EBITDA is after stock pay, senior is net of cash, worth is after the cost of selling. */
export type Account = Record<(typeof LINES)[number], number>;
export type Books = { n: number; years: Account[] };
/** A multiple earned over some years, as a yearly rate. */
export const yearly = (multiple: number, years: number) => Math.max(multiple, 0) ** (1 / years) - 1;
