import { describe, expect, it } from "vitest";
import type { Frame } from "../db";
import { MOST, workbook } from "./export";

const frame = (names: string[], rows: unknown[][]) => ({ names, n: rows.length, get: (r: number, c: number) => rows[r][c] }) as unknown as Frame;
// The file is a zip whose parts are stored as they are, so its text can be read straight out of the bytes.
const text = (answers: [string, Frame][]) => new TextDecoder("latin1").decode(workbook("GAP LOAN", "2026-12-21", new Map(answers)));

describe("the Excel file behind a panel", () => {
  it("keeps filed text that looks like a formula as text", () => {
    const t = text([["gap", frame(["name", "value"], [["=1+1", 4], ["a & b", null]])]]);
    expect(t).toContain("=1+1"); expect(t).not.toContain("<f>"); expect(t).toContain("a &amp; b");
  });
  it("says when a long table was cut, and never writes a figure that is not a number", () => {
    const t = text([["long", frame(["v"], Array.from({ length: MOST + 5 }, (_, i) => [i === 0 ? NaN : i]))]]);
    expect(t).toContain("20,005 rows, first 20,000 kept"); expect(t).not.toContain("NaN");
  });
  it("gives every sheet its own name", () => {
    const one = frame(["a"], [[1]]), t = text([["same-name", one], ["same name", one], ["SAME NAME", one]]);
    const names = [...t.matchAll(/<sheet name="([^"]+)"/g)].map((m) => m[1].toLowerCase()); expect(names.length).toBe(4); expect(new Set(names).size).toBe(4);
  });
});
