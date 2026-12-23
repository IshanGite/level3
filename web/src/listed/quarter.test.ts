import { expect, test } from "vitest";
import { quarter } from "./quarter";
import type { Row } from "../db";

const book = (rows: [string, string, string, number][]) => {
  const at = new Map(rows.map(([line, span, as_of, value]) => [`${line}|${span}|${as_of}`, { line, span, as_of, value } as Row]));
  return (l: string, s: string, e: string) => at.get(`${l}|${s}|${e}`);
};
test("a quarter the company filed is used as filed", () => {
  const q = quarter(book([["revenue", "3M", "2024-03-31", 90], ["revenue", "6M", "2024-03-31", 200]]), "revenue", "2024-03-31");
  expect(q?.v).toBe(90); expect(q?.made).toBeUndefined();
});
test("a fourth quarter is the year less nine months, and says so", () => {
  const q = quarter(book([["revenue", "12M", "2024-12-31", 400], ["revenue", "9M", "2024-09-30", 290]]), "revenue", "2024-12-31");
  expect(q?.v).toBe(110); expect(q?.made).toContain("less 9 months to 2024-09-30");
});
test("nine months from the wrong year are never subtracted", () => {
  expect(quarter(book([["revenue", "12M", "2024-12-31", 400], ["revenue", "9M", "2023-09-30", 290]]), "revenue", "2024-12-31")).toBeNull();
});
test("an average share count is never made by subtraction", () => {
  expect(quarter(book([["diluted", "12M", "2024-12-31", 400], ["diluted", "9M", "2024-09-30", 290]]), "diluted", "2024-12-31")).toBeNull();
});
