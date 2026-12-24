// The pricing engine: Rust compiled to WebAssembly. Numbers go in through one shared buffer and come back the same way.
import url from "./pricer.wasm?url";

type Exports = { memory: WebAssembly.Memory; buffer(): number; run(job: number, n: number): number };
let module: Promise<WebAssembly.Module> | null = null;
let live: Exports | null = null;

export async function start(): Promise<void> {
  if (live) return;
  module ??= fetch(url).then((r) => r.arrayBuffer()).then((b) => WebAssembly.compile(b));
  live = (await WebAssembly.instantiate(await module, {})).exports as unknown as Exports;
}
/** Once started, a job is an ordinary function call. Null means no answer. */
function run(job: number, input: number[]): Float64Array | null {
  if (!live) return null;
  try {
    new Float64Array(live.memory.buffer, live.buffer(), input.length).set(input);
    const n = live.run(job, input.length);
    return n ? new Float64Array(live.memory.buffer, live.buffer(), n).slice() : null;
  } catch (e) {
    live = null;                                               // a crashed instance is not reused
    void start();
    throw e;
  }
}

export type Option = { s: number; k: number; t: number; r: number; q: number; vol: number; call: boolean; american: boolean };
const opt = (o: Option) => [o.s, o.k, o.t, o.r, o.q, o.vol, +o.call, +o.american];
export function option(o: Option) {
  const x = run(1, opt(o));
  return x && { price: x[0], delta: x[1], gamma: x[2], vega: x[3], theta: x[4], rho: x[5] };
}
export const impliedVol = (o: Option, price: number): number | null => run(2, [...opt(o), price])?.[0] ?? null;
/** Rows of time (now to expiry), columns of share price. */
export const optionGrid = (o: Option, lo: number, hi: number, cols: number, rows: number) => run(3, [...opt(o), lo, hi, cols, rows]);

export type Curve = { years: number[]; yields: number[] };     // yields as fractions
/** The yield at any length, read off the straight line between the two nearest points. */
export function yieldAt(c: Curve, years: number): number {
  const n = c.years.length;
  if (years <= c.years[0]) return c.yields[0];
  for (let i = 1; i < n; i++) if (years <= c.years[i]) { const f = (years - c.years[i - 1]) / (c.years[i] - c.years[i - 1]); return c.yields[i - 1] + f * (c.yields[i] - c.yields[i - 1]); }
  return c.yields[n - 1];
}
const cur = (c: Curve) => [c.years.length, ...c.years, ...c.yields];
export function curvePoints(c: Curve): { t: number; zero: number; forward: number }[] {
  const x = run(4, cur(c));
  return x ? Array.from({ length: x.length / 2 }, (_, i) => ({ t: (i + 1) / 2, zero: x[2 * i], forward: x[2 * i + 1] })) : [];
}
export type Bond = { coupon: number; years: number; freq: number };
export function bond(c: Curve, b: Bond, given: { price: number } | { spread: number }) {
  const at = "price" in given, x = run(5, [...cur(c), b.coupon, b.years, b.freq, +at, at ? given.price : given.spread]);
  return x && { clean: x[0], accrued: x[1], yld: x[2], spread: x[3], duration: x[4], convexity: x[5], dv01: x[6], keys: Array.from(x.slice(7)) };
}
export function merton(equity: number, vol: number, debt: number, r: number, t: number) {
  const x = run(6, [equity, vol, debt, r, t]);
  return x && { assets: x[0], vol: x[1], distance: x[2], default: x[3], spread: x[4] };
}

export type Plan = { revenue: number; margin: number; growth: number; target: number; tax: number; turns: number; wacc: number; forever: number; debt: number; shares: number };
const plan = (p: Plan) => [p.revenue, p.margin, p.growth, p.target, p.tax, p.turns, p.wacc, p.forever, p.debt, p.shares];
export function value(p: Plan, price: number) {
  const x = run(7, [...plan(p), price]);
  if (!x) return null;
  const years = Array.from({ length: (x.length - 5) / 6 }, (_, i) => { const y = x.slice(5 + i * 6); return { revenue: y[0], ebit: y[1], tax: y[2], reinvest: y[3], cash: y[4], pv: y[5] }; });
  return { share: x[0], firm: x[1], equity: x[2], end: x[3], implied: Number.isNaN(x[4]) ? null : x[4], years };
}
export function simulate(p: Plan, price: number, runs: number, spread: { growth: number; margin: number; wacc: number }, bins: number) {
  const x = run(8, [...plan(p), price, runs, spread.growth, spread.margin, spread.wacc, 7, bins]);
  return x && { above: x[0], p5: x[1], p25: x[2], p50: x[3], p75: x[4], p95: x[5], lo: x[6], hi: x[7], bins: Array.from(x.slice(8)) };
}
