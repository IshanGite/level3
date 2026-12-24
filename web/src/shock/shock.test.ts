// The browser's engine and the browser's checker, on small random markets where every set can be tried.
import { readFileSync } from "node:fs";
import { beforeAll, expect, it } from "vitest";
import { Engine, type Book } from "./engine";
import { breaks, check } from "./proof";
import { parse, shockText } from "../commands";

let wasm: Buffer;
beforeAll(() => { wasm = readFileSync(new URL("./shock.wasm", import.meta.url)); });

function rng(seed: number) { let s = seed * 2654435761 + 1; return () => { s = (Math.imul(s ^ (s >>> 15), 2246822519) + 3266489917) | 0; return ((s ^ (s >>> 13)) >>> 0) / 2 ** 32; }; }
function market(seed: number, funds = 5, names = 9): Book {
  const r = rng(seed), fund: number[] = [], name: number[] = [], dollars: number[] = [];
  for (let i = 0; i < funds; i++) for (let j = 0; j < names; j++) if (r() < 0.6) { fund.push(i); name.push(j); dollars.push(Math.round(5e6 + r() * 9e7)); }
  const assets = new Float64Array(funds), debt = new Float64Array(funds), equity = new Float64Array(funds);
  fund.forEach((i, p) => { assets[i] += dollars[p]; });
  for (let i = 0; i < funds; i++) { debt[i] = Math.round(assets[i] * (0.35 + 0.25 * r())); equity[i] = assets[i] - debt[i]; }
  return { funds, names, assets, equity, debt, fund: Uint32Array.from(fund), name: Uint32Array.from(name), dollars: Float64Array.from(dollars) };
}
const setOf = (mask: number) => Array.from({ length: 31 }, (_, j) => j).filter((j) => mask & (1 << j));
function finish(e: Engine, recovery: number, k: number) { let f = e.ask(recovery, k); while (!f.done) f = e.step(50); return f; }

it("finds the fewest failures, and the separate checker agrees with each proof", async () => {
  let solved = 0, impossible = 0;
  for (let seed = 1; seed <= 60; seed++) {
    const b = market(seed), e = await Engine.start(wasm, b), recovery = [0, 0.4, 0.8][seed % 3], k = 1 + (seed % 4);
    let least = Infinity;
    for (let mask = 0; mask < 1 << b.names; mask++) { const s = setOf(mask); if (s.length < least && breaks(b, recovery, k, s)) least = s.length; }
    const f = finish(e, recovery, k);
    if (least === Infinity) { expect(f.impossible).toBe(true); impossible++; continue; }
    expect(f.set.length).toBe(least);
    expect(breaks(b, recovery, k, f.set)).toBe(true);
    expect(check(b, recovery, k, least, e.proof())).toMatchObject({ ok: true, cases: f.inProof });
    expect(check(b, recovery, k, least + 1, e.proof()).ok).toBe(false);     // it must not prove what is false
    solved++;
  }
  expect(solved).toBeGreaterThan(30);
  expect(impossible).toBeGreaterThan(3);
});

it("refuses a damaged proof", async () => {
  // Look for a market whose proof needs at least three cases, so that there is something to remove.
  for (let seed = 1; ; seed++) {
    const b = market(seed, 9, 14), e = await Engine.start(wasm, b), f = finish(e, 0, 4);
    if (f.impossible || f.inProof < 3) { expect(seed).toBeLessThan(400); continue; }
    const p = e.proof(), claim = f.set.length, first = 1 + p[0] * b.funds;
    expect(check(b, 0, 4, claim, p).ok).toBe(true);
    const missing = Float64Array.from([...p.slice(0, first), ...p.slice(first + 2 + p[first + 1])]);
    expect(check(b, 0, 4, claim, missing)).toMatchObject({ ok: false, why: "the cases leave a possibility out" });
    const bent = p.slice(); bent[1] = -1;
    expect(check(b, 0, 4, claim, bent).ok).toBe(false);
    expect(check(b, 0, 4, claim, p.slice(0, p.length - 1)).ok).toBe(false);
    const light = p.slice(); for (let i = 1; i < first; i++) light[i] = 0;
    expect(check(b, 0, 4, claim, light).ok).toBe(false);
    return;
  }
});

it("spreads a failure the way the hand-worked case does", async () => {
  // One fund: 100 of loans, 60 of debt, so 40 of equity and room for 10. It loses 20: equity 20, floor 30.
  // It must sell 60 - 2 x 20 = 20 of its 80 left, a quarter. With no price impact that ends it.
  const one = { funds: 1, names: 2, assets: Float64Array.of(100), equity: Float64Array.of(40), debt: Float64Array.of(60), fund: Uint32Array.of(0, 0), name: Uint32Array.of(0, 1), dollars: Float64Array.of(20, 80) };
  const e = await Engine.start(wasm, one), s = e.spread(Float64Array.of(0, 1), 0);
  expect(s.settled).toBe(true);
  expect(s.share[0]).toBeCloseTo(0.25, 12);
  expect(s.equity[0]).toBe(20);
  expect(e.spread(Float64Array.of(0, 1), 0.5).equity[0]).toBeLessThan(20);
  expect(e.spread(Float64Array.of(1, 1), 0.5).rounds[0].breached).toBe(0);
});

it("a SHOCK command reads back as it was written", () => {
  for (const c of [{ k: 5, names: [], left: 0, impact: 0.4 }, { k: 12, names: [], left: 0.35, impact: 0 }, { k: 5, names: ["zendesk", "ares specialty 2"], left: 0.9, impact: 0.55 }] as const) {
    const cmd = { verb: "SHOCK" as const, ...c, names: [...c.names] };
    expect(parse(shockText(cmd))).toMatchObject({ cmd });
  }
  expect(parse("SHOCK")).toMatchObject({ cmd: { k: 5, names: [], left: 0, impact: 0.4 } });
  expect(parse("SHOCK 0")).toHaveProperty("error");
  expect(parse("SHOCK 3 LEFT 99")).toHaveProperty("error");
});
