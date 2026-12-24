// The C++ engine as the browser runs it, and the TypeScript checker, on small random books where every choice can be tried.
import { readFileSync } from "node:fs";
import { beforeAll, expect, it } from "vitest";
import { Engine, K, SECTORS, STYLES, type Holding, type Market } from "./engine";
import { check, reaches, variance } from "./proof";

let e: Engine;
beforeAll(async () => { e = await Engine.start(readFileSync(new URL("./risk.wasm", import.meta.url))); });

function rng(seed: number) { let s = seed * 2654435761 + 1; return () => { s = (Math.imul(s ^ (s >>> 15), 2246822519) + 3266489917) | 0; return ((s ^ (s >>> 13)) >>> 0) / 2 ** 32; }; }
/** A covariance is made from random returns, so it is one. */
function market(r: () => number): Market {
  const days = Array.from({ length: 60 }, () => Array.from({ length: K }, () => r() - 0.5)), vol = Array.from({ length: K }, (_, k) => (k ? 0.004 : 0.012) * (0.5 + r()));
  const len = Array.from({ length: K }, (_, k) => Math.sqrt(days.reduce((a, d) => a + d[k] ** 2, 0))), corr: number[] = [];
  for (let i = 0; i < K; i++) for (let j = 0; j < i; j++) corr.push(days.reduce((a, d) => a + d[i] * d[j], 0) / len[i] / len[j]);
  return { day: "", vol, corr, loud: 1 };
}
function book(r: () => number, n: number, shorts: boolean): Holding[] {
  return Array.from({ length: n }, () => {
    const x = new Float64Array(K); x[0] = 1; x[1 + Math.floor(r() * SECTORS)] = 1;
    for (let j = 0; j < STYLES; j++) x[1 + SECTORS + j] = 4 * r() - 2;
    return { w: (0.02 + r() * 0.3) * (shorts && r() < 0.4 ? -1 : 1), own: (0.008 + 0.03 * r()) ** 2, x };
  });
}
/** The best that trading exactly these holdings can do, by plain bisection on each in turn. */
function best(m: Market, h: Holding[], set: number[]): number {
  const w = h.map((q) => q.w), v = () => variance(m, h, (i) => w[i]);
  for (let pass = 0; pass < 60; pass++) for (const i of set) {
    let lo = Math.min(h[i].w, 0), hi = Math.max(h[i].w, 0);
    for (let s = 0; s < 40; s++) { const a = lo + (hi - lo) / 3, b = hi - (hi - lo) / 3; w[i] = a; const va = v(); w[i] = b; if (va < v()) hi = b; else lo = a; }
    w[i] = (lo + hi) / 2;
  }
  return v();
}

it("splits a book's risk the way plain arithmetic does", () => {
  for (let seed = 1; seed <= 40; seed++) {
    const r = rng(seed), m = market(r), h = book(r, 1 + Math.floor(r() * 30), seed % 2 === 0), s = e.split(m, h), v = variance(m, h);
    expect(s.variance).toBeCloseTo(v, 12);
    expect(s.part.reduce((a, x) => a + x, 0)).toBeCloseTo(v, 12);
    expect(s.factor.reduce((a, x) => a + x, s.own)).toBeCloseTo(v, 12);
    expect(s.part.length).toBe(h.length);
  }
});

it("finds the fewest trades, and the separate checker agrees with each proof", () => {
  let hard = 0;
  for (let seed = 1; seed <= 24; seed++) {
    const r = rng(seed + 100), m = market(r), h = book(r, 6, seed % 3 === 0), now = variance(m, h), target = now * [0.75, 0.5, 0.3][seed % 3], t = e.trim(m, h, target);
    expect(t.found && t.proven).toBe(true);
    expect(reaches(m, h, t.trades, target)).toBe(true);
    const k = t.trades.length;
    expect(t.least).toBe(k);
    for (let mask = 1; mask < 64; mask++) { const set = [0, 1, 2, 3, 4, 5].filter((i) => mask & (1 << i)); if (set.length === k - 1) expect(best(m, h, set)).toBeGreaterThan(target); }
    expect(check(m, h, target, k - 1, t.proof)).toMatchObject({ ok: true });
    if (k < 2) continue;
    hard++;
    expect(check(m, h, target, k, t.proof).ok).toBe(false);                     // it must not prove what is false
    const cut = t.proof.slice(0, -1);
    expect(check(m, h, target, k - 1, cut).ok).toBe(false);
  }
  expect(hard).toBeGreaterThan(12);
}, 60_000);

it("refuses trades that add to a holding, flip it, or repeat it", () => {
  const r = rng(7), m = market(r), h = book(r, 4, false), big = 1;
  expect(reaches(m, h, [[0, h[0].w * 1.1]], big)).toBe(false);
  expect(reaches(m, h, [[0, -0.01]], big)).toBe(false);
  expect(reaches(m, h, [[0, 0], [0, 0]], big)).toBe(false);
  expect(reaches(m, h, [[0, 0]], big)).toBe(true);
});
