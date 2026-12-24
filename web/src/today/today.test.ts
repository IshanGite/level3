// The browser's forecasts, on a small made-up market.
import { readFileSync } from "node:fs";
import { beforeAll, expect, it } from "vitest";
import { Engine } from "./engine";
import { parse } from "../commands";

let wasm: BufferSource;
beforeAll(() => { wasm = readFileSync(new URL("./today.wasm", import.meta.url)); });
/** asset, is share, line, class, firm, as of, known, next, value, size */
const row = (asset: number, line: number, asOf: number, known: number, v: number, w = 1e6) => [asset, 1, line, 0, line, asOf, known, asOf + 91, Math.log(v), Math.log(w)];
const pack = (...r: number[][]) => Float64Array.from(r.flat());

it("moves a holder when another firm files, and leaves a lone holder where it was", async () => {
  const e = await Engine.start(wasm, pack(
    row(0, 0, 100, 150, 10), row(0, 1, 100, 151, 10), row(0, 0, 191, 240, 10), row(0, 1, 191, 241, 10), row(0, 1, 282, 330, 15),
    row(1, 0, 100, 150, 10), row(1, 0, 191, 240, 12)));
  expect(e.assets).toBe(2);
  const [a, b] = e.now(0), [alone] = e.now(1);
  expect([a.row, a.news, a.blank]).toEqual([2, 2, 0]);
  expect(Math.exp(a.guess)).toBeGreaterThan(11);
  expect(Math.exp(a.guess)).toBeLessThan(15.1);
  expect([b.row, b.news]).toEqual([4, 0]);
  expect([alone.row, alone.news]).toEqual([6, 0]);
  expect(Math.abs(alone.guess - alone.last)).toBeLessThan(0.01);  // almost: the past rise and its two parameter sets leave a trace
  expect(a.band).toBeGreaterThan(0);
});
it("traces one holder to the same answer as now, a day at a time", async () => {
  const e = await Engine.start(wasm, pack(row(0, 0, 100, 150, 10), row(0, 1, 100, 151, 10), row(0, 0, 191, 240, 10), row(0, 1, 191, 241, 10), row(0, 1, 282, 330, 15)));
  const steps = e.path(0, 0), { day, ...end } = steps[steps.length - 1];
  expect(steps.map((s) => s.day / 864e5)).toEqual([150, 151, 240, 241, 330]);
  expect(end).toEqual(e.now(0)[0]);
  expect(day).toBe(330 * 864e5);
  expect(e.past(0).map((c) => c.row)).toEqual([2, 3, 4]);
});
it("reads old prices in today's shares after a split", async () => {
  const e = await Engine.start(wasm, pack(row(0, 0, 100, 150, 100, 1e6), row(0, 0, 191, 240, 10, 1e7)));
  expect(e.shifts(0).get(0)).toBeCloseTo(-Math.log(10), 9);
  expect(e.shifts(0).get(1)).toBe(0);
  expect(e.past(0)).toEqual([]);
});
it("reads the TODAY command", () => {
  expect(parse("today")).toMatchObject({ cmd: { verb: "TODAY", kind: "", query: "" } });
  expect(parse("TODAY loans")).toMatchObject({ cmd: { verb: "TODAY", kind: "loan", query: "" } });
  expect(parse("TODAY share")).toMatchObject({ cmd: { verb: "TODAY", kind: "share", query: "" } });
  expect(parse("TODAY loan:medallia")).toMatchObject({ cmd: { verb: "TODAY", kind: "", query: "loan:medallia" } });
});
