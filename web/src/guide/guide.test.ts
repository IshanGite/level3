import { describe, expect, it } from "vitest";
import { parse, VERBS } from "../commands";
import { DESKS, SHELVES } from "../desk/desks";
import { EXAMPLE, LONG } from "../desk/help";
import { back, bond, deals, draws, LENT, OWED, paid, PATHS, PUT_IN, SPAN, STEPS as MOVES, tail, worth } from "./sums";
import { EASY, STEPS } from "./words";

const verbs = VERBS.map((v) => v.verb), sd = (v: number[]) => { const m = v.reduce((a, b) => a + b, 0) / v.length; return Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / v.length); };

describe("the guide covers the terminal", () => {
  it("explains every command, in both tabs, and lists it", () => {
    const explained = new Set(STEPS.flatMap((s) => s.uses as string[])), shelved = SHELVES.flatMap((s) => s.verbs as string[]);
    for (const v of verbs) {
      expect(explained.has(v), `${v} is on no page`).toBe(true);
      if (v !== "HELP") { expect(LONG[v as keyof typeof LONG], v).toBeTruthy(); expect(EASY[v as keyof typeof EASY], v).toBeTruthy(); expect(shelved, v).toContain(v); }
    }
    expect(new Set(STEPS.map((s) => s.id)).size).toBe(STEPS.length);
  });
  it("offers only commands and desks that exist", () => {
    for (const c of [...Object.values(EXAMPLE), ...STEPS.flatMap((s) => s.tries.flatMap((t) => (t.cmd ? [t.cmd] : [])))]) expect("cmd" in parse(c!), c).toBe(true);
    for (const t of STEPS.flatMap((s) => s.tries)) { expect(!!t.cmd !== !!t.desk, t.say).toBe(true); if (t.desk) expect(DESKS.map((d) => d.name), t.say).toContain(t.desk); }
  });
});

describe("the guide's made-up examples", () => {
  it("shares out a sale in full, in the order of the queue", () => {
    for (let sale = 0; sale <= 300; sale += 5) {
      const p = paid(sale); expect(p.loan + p.investors + p.founders).toBeCloseTo(sale, 9); expect(Math.min(p.loan, p.investors, p.founders)).toBeGreaterThanOrEqual(0);
      if (sale <= LENT) expect(p.investors + p.founders).toBe(0); if (sale <= LENT + PUT_IN) expect(p.founders).toBe(0);
    }
    expect(paid(120)).toEqual({ loan: 60, investors: 40, founders: 20 }); expect(paid(220).investors).toBeCloseTo(64, 9);   // 40% of 160 beats 40 back
  });
  it("prices a bond as the closed formula does", () => {
    for (const y of [0.005, 0.015, 0.04, 0.08]) { const d = (1 + y / 2) ** -20; expect(bond(y)).toBeCloseTo(100 * d + (1.5 / y) * (1 - d), 9); }
    expect(bond(0.015)).toBeCloseTo(100, 9);
  });
  it("draws futures as wide as the setting says, and averaging today's worth", () => {
    const w = draws(), end = Array.from({ length: PATHS }, (_, i) => w[i * (MOVES + 1) + MOVES]), many = Array.from({ length: 60 }, (_, s) => { const q = draws(s + 1); return Array.from({ length: PATHS }, (_, i) => worth(q[i * (MOVES + 1) + MOVES], MOVES, 0.35)); }).flat();
    expect(sd(end)).toBeGreaterThan(Math.sqrt(SPAN) * 0.88); expect(sd(end)).toBeLessThan(Math.sqrt(SPAN) * 1.12);
    expect(many.reduce((a, b) => a + b, 0) / many.length).toBeGreaterThan(98); expect(many.reduce((a, b) => a + b, 0) / many.length).toBeLessThan(102);
    const short = (vol: number) => end.filter((x) => worth(x, MOVES, vol) < OWED).length; expect(short(0.1)).toBeLessThan(short(0.35)); expect(short(0.35)).toBeLessThan(short(0.8));
  });
  it("pays a buyer more in the middle and loses more often as the loan grows", () => {
    const all = deals(), at = (b: number) => all.map((f) => back(b, f)).sort((x, y) => x - y), lost = (b: number) => at(b).filter((x) => x < 1).length, mid = (b: number) => at(b)[200];
    expect(mid(0.7)).toBeGreaterThan(mid(0.3)); expect(lost(0.7)).toBeGreaterThan(lost(0.3));
    expect(back(0, { growth: 0, price: 10 })).toBeCloseTo(1, 9);
  });
  it("reads the worst days by counting them", () => {
    const v = Array.from({ length: 1000 }, (_, i) => (i - 500) / 1000); expect(tail(v, 0.95)).toEqual({ line: 0.451, mean: expect.closeTo(0.4755, 9), n: 50 });
  });
});
