import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { lboText, parse } from "../commands";
import { workbook } from "./workbook";
import { capOnEbit, Engine, FEES, FOLD, In, mostTurns, terms, usual, type Firm, type Loans, type Play, type Rules, type World } from "./engine";

const src = (f: string) => readFileSync(new URL(f, import.meta.url), "utf8");
// A made-up company worth $1bn: 200m of cash, 300m of debt, 1bn of sales.
const firm: Firm = { asOf: "2026-09-30", filed: "2026-11-05", priced: "2026-11-27", price: 10, cap: 9e8, debt: 3e8, cash: 2e8, revenue: 1e9, ebitda: 1.1e8, sbc: 1e7, tax: 0.21, s: 0, m: 0.11, g: 0.04, b: 0.01, x: 0.03, da: 0.03, w: 0.1, r: Math.log(1e9), worth: 1e9, earns: 1.2e8 } as Firm;
const loans: Loans = { n: 3000, known: true, spread: 0.05, low: 0.04, high: 0.06, discount: 0.01, floor: 0.0075 } as Loans;
const curve: World["curve"] = { years: [1 / 12, 1, 5, 10], yields: [0.043, 0.0476, 0.0486, 0.0502] };

describe("the industry fold", () => {
  it("is the one the engine learned with, in Python", () => {
    const py = src("../../../pipeline/risk_inputs.py"), body = /FOLD = (\[[\s\S]*?\)\])/.exec(py)![1];
    const nums = (s: string) => (s.match(/\d+/g) ?? []).map(Number);
    expect(nums(body).length).toBeGreaterThan(20);
    expect(FOLD.flat()).toEqual(nums(body));
  });
});

describe("commands", () => {
  it("round-trip through text", () => {
    for (const t of ["LBO AAPL", "LBO AAPL BID 30%", "LBO dell technologies BID 25% DEBT 6.5X JUNIOR 1X YEARS 4 GROWTH -2% MARGIN 3.5% RATES 1.25% SPREAD 5% SELL -10%"]) {
      const p = parse(t); if ("error" in p || p.cmd.verb !== "LBO") throw new Error(t);
      const again = parse(lboText(p.cmd.query, p.cmd.set)); if ("error" in again || again.cmd.verb !== "LBO") throw new Error(t);
      expect(again.cmd.query).toBe(p.cmd.query);
      for (const [k, v] of Object.entries(p.cmd.set)) expect(again.cmd.set[k as "BID"]).toBeCloseTo(v, 6);
    }
  });
  it("reads dollars of debt, and refuses nonsense", () => {
    const p = parse("LBO KSS DEBT 2.65B"); if ("error" in p || p.cmd.verb !== "LBO") throw new Error();
    expect(p.cmd.set.LOAN).toBe(2.65e9);
    for (const bad of ["LBO", "LBO BID 30%", "LBO AAPL BID 300%", "LBO AAPL YEARS 9", "LBO AAPL YEARS 2.5", "LBO AAPL DEBT 6%", "LBO AAPL BID 3X"]) expect(parse(bad)).toHaveProperty("error");
  });
});

describe("the engine", () => {
  let e: Engine, w: World, rules: Rules, play: Play;
  beforeAll(async () => {
    e = await Engine.start(await WebAssembly.compile(readFileSync(new URL("./buyout.wasm", import.meta.url))));
    rules = JSON.parse(src("./rules.fixture.json")) as Rules;
    w = { firm, loans, curve, day: "2026-12-21" }; e.company(firm, 5, rules); play = e.play(terms(w, usual(firm, loans)));
  });
  it("counts every dollar in: price, old debt, fees, discount, less the cash above what the company keeps", () => {
    const p = usual(firm, loans), t = terms(w, p), u = firm.worth, loan = p.senior * firm.earns;
    const need = firm.cap * (1 + p.bid) + firm.debt - (firm.cash - 0.02 * firm.revenue) + FEES * (firm.cap * (1 + p.bid) + firm.debt) + loans.discount * loan - loan;
    expect(t[In.PRICE] * u).toBeCloseTo(firm.cap * (1 + p.bid), 0);
    expect(play.putIn * u / need).toBeCloseTo(1, 2);
  });
  it("orders its ranges, and the lender's risk rises with the loan", () => {
    for (const y of play.years) for (let i = 1; i < 7; i++) expect(y.q[i]).toBeGreaterThanOrEqual(y.q[i - 1]);
    const loose = e.play(terms(w, { ...usual(firm, loans), senior: 1 })), tight = e.play(terms(w, { ...usual(firm, loans), senior: 7 }));
    expect(tight.lenderLoses).toBeGreaterThan(loose.lenderLoses); expect(tight.years[4].short).toBeGreaterThan(loose.years[4].short);
  });
  it("answers its own question: the price it names earns the target", () => {
    const p = usual(firm, loans), a = e.solve(terms(w, p), 0.12, 0.1), bid = (a.price * firm.worth) / firm.cap - 1, q = e.play(terms(w, { ...p, bid }));
    expect(Math.abs(q.years[4].q[3] ** 0.2 - 1 - 0.12)).toBeLessThan(0.006);
  });
  it("allows no loan without profit, and knows when the tax law changed", () => {
    expect(mostTurns({ ...firm, earns: -1 })).toBe(0);
    expect(usual({ ...firm, earns: -1, ebitda: -2 }, loans).senior).toBe(0);
    expect(capOnEbit("2025-07-03")).not.toEqual(capOnEbit("2025-07-04"));
  });
  it("exports a workbook whose formulas give the engine's own answer", () => {
    for (const more of [{}, { junior: 1.5, senior: 6 }, { senior: 0.5, margin: 0.1, years: 7 }, { senior: 7.5, junior: 2, margin: -0.05, growth: -0.05, base: 0.03, exit: -0.2, years: 3 }]) for (const day of ["2026-12-21", "2024-03-28"]) {
      const p = { ...usual(firm, loans), ...more }, at = { ...w, day }, q = e.play(terms(at, p)), base = e.books(firm.worth), b = workbook("Test & Co", "TST", at, p, base, q);
      expect(b.file().length).toBeGreaterThan(5000);
      const find = (sheet: string, label: string) => { for (const [k, c] of b.sheets.find((s) => s.name === sheet)!.cells) if (c.v === label) return k.slice(1); throw new Error(label); };
      const model = (label: string, h: number) => b.value("Model", String.fromCharCode(66 + h) + find("Model", label));
      expect(b.value("Deal", "B15") * 1e6 / (q.putIn * firm.worth)).toBeCloseTo(1, 6);
      base.years.forEach((y, i) => {
        for (const [label, v] of [["Sales", y.sales], ["EBITDA after stock pay", y.ebitda], ["Interest paid", y.interest], ["Tax paid", y.tax], ["First lien, net of cash", y.senior], ["Junior balance", y.junior], ["After the cost of selling", y.worth]] as const) expect(Math.abs(model(label, i + 1) - v / 1e6), `${label} ${i + 1}`).toBeLessThan(0.01);
        expect(Math.abs(model("Check: opening less cash flow less closing", i + 1))).toBeLessThan(1e-6);
      });
      expect(Math.abs(b.value("Returns", "B16"))).toBeLessThan(1e-6); expect(Math.abs(b.value("Deal", `B${find("Deal", "Check: sources less uses")}`))).toBeLessThan(1e-9);
      // The sale-year table's middle row is the model's own line.
      for (let h = 1; h <= p.years; h++) expect(b.value("Returns", `${"ABCDEFGH"[h]}21`)).toBeCloseTo(model("IRR", h), 9);
    }
  });
});
