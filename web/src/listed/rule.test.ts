import { expect, test } from "vitest";
import { columnsOf, compile, parseRule, RuleError, Sheet, type Expr } from "./rule";

const COLS = new Set(["pe", "roe", "cap", "growth"]);
/** The slow, obvious way to work out a rule, to hold the compiler to. */
function slow(e: Expr, row: Record<string, number>): number | boolean {
  switch (e.t) {
    case "num": return e.v;
    case "col": return row[e.name];
    case "neg": return -(slow(e.a, row) as number);
    case "math": { const a = slow(e.a, row) as number, b = slow(e.b, row) as number; return e.op === "+" ? a + b : e.op === "-" ? a - b : e.op === "*" ? a * b : a / b; }
    case "call": return (Math[e.fn] as (...a: number[]) => number)(...(e.args.map((x) => slow(x, row)) as number[]));
    case "cmp": { const a = slow(e.a, row) as number, b = slow(e.b, row) as number; return e.op === "<" ? a < b : e.op === "<=" ? a <= b : e.op === ">" ? a > b : e.op === ">=" ? a >= b : e.op === "=" ? a === b : a < b || a > b; }
    case "both": { const a = slow(e.a, row), b = slow(e.b, row); return e.op === "and" ? !!a && !!b : !!a || !!b; }
    case "known": return Number.isNaN(slow(e.a, row)) === e.no;
  }
}
// A small repeatable random source.
let seed = 7;
const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff), pick = <T,>(a: readonly T[]) => a[Math.floor(rnd() * a.length)];
const number = (d: number): string => d <= 0 || rnd() < 0.3 ? (rnd() < 0.6 ? pick([...COLS]) : pick(["15", "20%", "1.5", "0", "3K"]))
  : pick([() => `(${number(d - 1)} ${pick(["+", "-", "*", "/"])} ${number(d - 1)})`, () => `-${number(d - 1)}`, () => `abs(${number(d - 1)})`, () => `sqrt(${number(d - 1)})`, () => `${pick(["min", "max"])}(${number(d - 1)}, ${number(d - 1)})`])();
const rule = (d: number): string => d <= 0 || rnd() < 0.3 ? `${number(2)} ${pick(["<", "<=", ">", ">=", "=", "!="])} ${number(2)}`
  : pick([() => `(${rule(d - 1)}) ${pick(["and", "or"])} (${rule(d - 1)})`, () => `not (${rule(d - 1)})`, () => `known(${number(1)})`])();

test("compiled rules agree with a plain interpreter on random rules and rows, gaps included", () => {
  const n = 300, cols = new Map([...COLS].map((c) => [c, Float32Array.from({ length: n }, () => (rnd() < 0.15 ? NaN : pick([0, 1, -1, 15, rnd() * 40 - 10])))]));
  const sheet = new Sheet(cols, new Array(n).fill(0), new Array(n).fill(1));
  let hits = 0;
  for (let k = 0; k < 600; k++) {
    const src = rule(4), r = parseRule(src, COLS), got = sheet.test(r);
    const want = Array.from({ length: n }, (_, i) => Number(slow(r.test, Object.fromEntries([...cols].map(([c, v]) => [c, v[i]])))));
    expect([...got.pass], src).toEqual(want);
    expect(got.hits).toBe(want.reduce((a, b) => a + b, 0));
    hits += got.hits;
  }
  expect(hits).toBeGreaterThan(10_000);           // the random rules are not all empty
});

test("a figure never filed passes no comparison, even under not", () => {
  const s = new Sheet(new Map([["pe", Float32Array.from([10, 20, NaN])]]), [0, 0, 0], [1, 1, 1]), c = new Set(["pe"]);
  const run = (x: string) => [...s.test(parseRule(x, c)).pass];
  expect(run("pe < 15")).toEqual([1, 0, 0]);
  expect(run("not pe < 15")).toEqual([0, 1, 0]);
  expect(run("pe != 10")).toEqual([0, 1, 0]);
  expect(run("not known(pe)")).toEqual([0, 0, 1]);
  expect(run("5 < pe < 15")).toEqual([1, 0, 0]);
});

test("rank and medians look across one month at a time", () => {
  const s = new Sheet(new Map([["pe", Float32Array.from([1, 2, 3, NaN, 10, 20])]]), [0, 0, 0, 0, 1, 1], [7, 7, 7, 7, 7, 7]), c = new Set(["pe"]);
  const run = (x: string) => [...s.test(parseRule(x, c)).pass];
  expect(run("rank(pe) = 1")).toEqual([0, 0, 1, 0, 0, 1]);
  expect(run("rank(pe) = 0.5")).toEqual([0, 1, 0, 0, 0, 0]);
  expect(run("pe < median(pe)")).toEqual([1, 0, 0, 0, 1, 0]);
  expect(run("known(industry(pe))")).toEqual([0, 0, 0, 0, 0, 0]);          // three companies are too few
  expect(run("rank(pe / median(pe)) = 0")).toEqual([1, 0, 0, 0, 1, 0]);    // one inside another
});

test("units, order of operations, and errors that point at the problem", () => {
  expect(parseRule("cap > 1.5B", COLS).test).toMatchObject({ b: { v: 1.5e9 } });
  expect(parseRule("roe > 20%", COLS).test).toMatchObject({ b: { v: 0.2 } });
  expect(slow(parseRule("pe + 2 * 3 = 7 or pe = 99 and pe = 98", COLS).test, { pe: 1 })).toBe(true);
  expect(columnsOf(parseRule("pe < 1 and roe > pe", COLS).test)).toEqual(["pe", "roe"]);
  const at = (s: string) => { try { parseRule(s, COLS); } catch (e) { return [(e as RuleError).at, (e as RuleError).message]; } return null; };
  expect(at("pe < 15 and wat > 2")).toEqual([12, "no figure called wat"]);
  expect(at("pe")![1]).toMatch(/compare/);
  expect(at("pe < 15 roe > 2")![0]).toBe(8);
  expect(at("(pe < 15")![1]).toMatch(/expected \)/);
  expect(at("pe < 15 $")![0]).toBe(8);
  expect(at("(pe < 3) + 1 > 2")![1]).toMatch(/cannot be used as a number/);
  expect(at("min(pe) > 2")![1]).toMatch(/takes 2/);
  for (const s of ["", "and", "pe <", "not", "((((", "rank(", "abs()", "1 2"]) expect(at(s), s).not.toBeNull();
});

test("every module it writes is valid WebAssembly", () => {
  for (let k = 0; k < 200; k++) expect(WebAssembly.validate(compile(parseRule(rule(5), COLS).test).bytes)).toBe(true);
});
