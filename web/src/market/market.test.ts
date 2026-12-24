import { describe, expect, it, vi } from "vitest";
import { parts } from "../Roll";
import { camera, level, project } from "../landing/threads";
import { shared as overlap } from "../shock/Ring";
import { DAY, iso } from "../viz/canvas";
import { loans, WEEK, type Line } from "../viz/market";
import { arrange } from "../viz/Wall";
import { leaning, lens, pulse, shared } from "./pulse";
// The screens these come from read the page's address as they load, and there is no page here.
vi.hoisted(() => { Object.assign(globalThis, { document: { baseURI: "http://localhost/" }, location: { hash: "" }, window: { addEventListener() {}, setTimeout, clearTimeout } }); });

const T = Date.UTC(2026, 11, 21), day = (ago: number) => iso(T - ago * DAY), claim = (asset: string, holder: string, value: number, from: number, asOf = from + 40) => ({ asset, asset_name: asset.toUpperCase(), holder, holder_name: holder, value, weight: 10, known_since: day(from), as_of: day(asOf) });

describe("the loan market, week by week", () => {
  it("shows a value from the day it is public until it is 200 days old, and never before", () => {
    const w = loans([claim("a", "x", 95, 300), claim("a", "x", 80, 100), claim("a", "y", 90, 100), claim("b", "x", 99, 390)], T), a = w.rows.find((r) => r.key === "a")!, b = w.rows.find((r) => r.key === "b")!, at = (ago: number) => w.N - 1 - Math.round((ago * DAY) / WEEK);
    expect(a.now).toBe(85); expect([a.lo[w.N - 1], a.hi[w.N - 1], a.held[w.N - 1]]).toEqual([80, 90, 2]);
    expect(a.vals[at(200)]).toBe(95); expect(a.held[at(200)]).toBe(1); expect(a.vals[at(320)]).toBeNaN();
    expect(b.now).toBeNaN(); expect(w.rows[0].key).toBe("a");                // no longer valued comes last
  });
  it("sorts and cuts the wall without losing a row", () => {
    const line = (name: string, now: number, year: number) => ({ key: name, name, now, year }) as Line, rows = [line("Low", 40, 90), line("Mid", 80, 70), line("Top", 100, 100), line("Gone", NaN, 50)], names = (...a: Parameters<typeof arrange>) => arrange(...a).map((r) => r.name).join();
    expect(names(rows, "worst", true, null, "")).toBe("Low,Mid,Top,Gone"); expect(names(rows, "fell", true, null, "")).toBe("Low,Top,Mid,Gone"); expect(names(rows, "rose", true, null, "")).toBe("Mid,Top,Low,Gone");
    expect(names(rows, "name", true, null, "")).toBe("Gone,Low,Mid,Top"); expect(names(rows, "worst", true, 90, "")).toBe("Low,Mid"); expect(names(rows, "worst", true, null, " mI ")).toBe("Mid"); expect(names(rows, "worst", false, 80, "")).toBe("Mid,Top");
  });
  it("sets each lender against the middle of the others, not of itself", () => {
    const rows = Array.from({ length: 8 }, (_, i) => [claim(`l${i}`, "strict", 90, 50), claim(`l${i}`, "kind", 100, 50), claim(`l${i}`, "even", 95, 50)]).flat(), all = shared(rows, null), who = Object.fromEntries(leaning(all).map((l) => [l.id, l.mid]));
    expect(all[0]).toMatchObject({ mid: 95, lo: 90, hi: 100, face: 30 }); expect(who).toEqual({ kind: 7.5, even: 0, strict: -7.5 }); expect(leaning(all, 9)).toEqual([]);
  });
  it("says nothing about a market of fewer than 20 loans", () => {
    const many = (n: number) => pulse(loans(Array.from({ length: n }, (_, i) => [claim(`l${i}`, "x", i < 5 ? 80 : 100, 60), claim(`l${i}`, "y", i < 5 ? 80 : 100, 60)]).flat(), T)), last = (v: number[]) => v[v.length - 1];
    expect(last(many(19).alive)).toBeNaN(); expect(last(many(25).alive)).toBe(25); expect(last(many(25).typical)).toBe(100); expect(last(many(25).under)).toBeCloseTo(20, 9); expect(last(many(25).gap)).toBe(0);
  });
  it("magnifies without moving the ends or folding over", () => {
    for (const at of [null, 0, 0.5, 1]) { const x = lens(251, 1000, at, 24); expect(x[0]).toBe(0); expect(x[251]).toBeCloseTo(1000, 6); for (let i = 0; i < 251; i++) expect(x[i + 1]).toBeGreaterThan(x[i]); }
  });
});

describe("pictures", () => {
  it("puts lower values lower, and what the camera looks at in the middle", () => {
    for (let v = 1; v < 100; v++) expect(level(v)).toBeLessThan(level(v + 1)); expect(level(100)).toBe(0);
    const m = camera([1, 2, 5], [0, 0, 0], 0.7, 16 / 9, 0, 0), [x, y] = project(m, 0, 0, 0, 1600, 900); expect(x).toBeCloseTo(800, 2); expect(y).toBeCloseTo(450, 2);
    expect(project(m, 0, 1, 0, 1600, 900)[1]).toBeLessThan(450);
  });
  it("counts what two funds have in the same borrowers once, by the smaller side", () => {
    const book = { funds: 3, names: 2, fund: [0, 1, 1, 2, 0], name: [0, 0, 1, 1, 0], dollars: [10, 4, 6, 9, 2] } as unknown as Parameters<typeof overlap>[0];
    expect(overlap(book)).toEqual([{ a: 1, b: 2, usd: 6 }, { a: 0, b: 1, usd: 4 }]);
  });
  it("rolls a figure only when there is exactly one", () => {
    expect(parts("−$1,234.50 a year")).toEqual({ before: "−$", value: 1234.5, places: 2, after: " a year", commas: true }); expect(parts("2 of 9")).toBeNull(); expect(parts("none")).toBeNull();
  });
});
