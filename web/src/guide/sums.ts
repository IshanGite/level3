// The small sums behind the guide's made-up examples. Kept apart from the drawing so they can be tested.

/** Repeatable random numbers, so every reader sees the same futures. */
export function dice(seed: number): () => number {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export function bell(u: () => number): () => number { return () => Math.sqrt(-2 * Math.log(1 - u())) * Math.cos(2 * Math.PI * u()); }

/** Who is paid what when a company is sold, in $m. The loan comes first. The investors then take the larger of their money back and their share of what is left. */
export const LENT = 60, PUT_IN = 40, OWN = 0.4;
export function paid(sale: number): { loan: number; investors: number; founders: number } {
  const loan = Math.min(sale, LENT), left = sale - loan, investors = Math.max(Math.min(PUT_IN, left), OWN * left);
  return { loan, investors, founders: left - investors };
}

/** What $100 of a bond is worth when new bonds pay `rate`: its coupons, twice a year, and the $100 at the end. All rates as fractions. */
export function bond(rate: number, coupon = 0.015, years = 10): number {
  const n = years * 2, d = 1 / (1 + rate / 2);
  let v = 100 * d ** n; for (let i = 1; i <= n; i++) v += (100 * coupon / 2) * d ** i;
  return v;
}

/** Futures of a company worth 100 today: `steps` moves over `years`, one row per future. Only the size of the moves changes with `vol`. */
export const PATHS = 200, STEPS = 48, SPAN = 3, OWED = 60;
export function draws(seed = 7): Float32Array {
  const z = bell(dice(seed)), out = new Float32Array(PATHS * (STEPS + 1));
  for (let i = 0; i < PATHS; i++) for (let j = 1; j <= STEPS; j++) out[i * (STEPS + 1) + j] = out[i * (STEPS + 1) + j - 1] + z() * Math.sqrt(SPAN / STEPS);
  return out;
}
export const worth = (walk: number, step: number, vol: number) => 100 * Math.exp(vol * walk - (vol * vol * SPAN * step) / STEPS / 2);

/** A buyout for 100, held five years, with `borrow` of the price lent at 9%. Returns the money back for each 1 put in, one per future. */
export const DEALS = 400;
export function deals(seed = 11): { growth: number; price: number }[] {
  const z = bell(dice(seed));
  return Array.from({ length: DEALS }, () => ({ growth: 0.04 + 0.055 * z(), price: 10 * Math.exp(0.2 * z()) }));
}
export function back(borrow: number, f: { growth: number; price: number }): number {
  let profit = 10, debt = 100 * borrow;
  for (let y = 0; y < 5; y++) { profit *= 1 + f.growth; const interest = debt * 0.09; debt -= (profit - interest) * 0.75 - profit * 0.2; if (debt < 0) debt = 0; }
  return Math.max(0, profit * f.price - debt) / (100 * (1 - borrow));
}

/** The loss that only `1 - sure` of days were worse than, and the average of those days. Both as positive fractions. */
export function tail(sorted: number[], sure: number): { line: number; mean: number; n: number } {
  const n = Math.max(1, Math.round(sorted.length * (1 - sure))), worst = sorted.slice(0, n);
  return { line: -worst[n - 1], mean: -worst.reduce((a, b) => a + b, 0) / n, n };
}
