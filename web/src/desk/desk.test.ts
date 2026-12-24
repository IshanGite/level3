import { describe, expect, it } from "vitest";
import { decodeLayout, dock, drop, dropAt, encodeLayout, freeId, insert, isSplit, neighbour, panels, rects, resizeAt, swap, type Node } from "./layout";
import { about, follow, subjectOf } from "./link";
import { commandOf, look, type Around, type Sources } from "./find";
import { DESKS, SHELVES, TODAY } from "./desks";
import { parse, VERBS } from "../commands";

const D = (s: string) => decodeLayout(s), ids = (n: Node) => panels(n).map((p) => p.id).join();
const four = "R40(p1:BANK,C50(p2:CROSS,R30(p3:FIRST,p4:CURVE)))";

describe("layout", () => {
  it("writes and reads itself, links, brackets and old addresses included", () => {
    for (const s of [four, "p1~b:SCREEN%20rank%28roe%29%20%3E%200.8", ...DESKS.map((d) => d.layout)]) expect(encodeLayout(D(s))).toBe(s);
    for (const bad of ["", "R40(p1:A)", "p1:A,", "R0(p1:A,p2:B)", "R40(p1:A,p1:B)", "p1~z:A", "RNaN(p1:A,p2:B)"]) expect(() => D(bad), bad).toThrow();
  });
  it("covers the desk exactly, in whole pixels, with one-pixel lines", () => {
    let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let t = 0; t < 200; t++) {
      let n: Node = { id: "p1", cmd: "BANK" };
      for (let k = 0; k < 6; k++) { const all = panels(n); n = insert(n, all[Math.floor(rnd() * all.length)].id, { id: freeId(n), cmd: "BANK" }, (["left", "right", "top", "bottom"] as const)[Math.floor(rnd() * 4)]); }
      const w = 1200 + Math.floor(rnd() * 400), h = 900 + Math.floor(rnd() * 300), { boxes, gutters } = rects(n, w, h);
      const all = [...boxes.values(), ...gutters];
      expect(all.every((b) => [b.x, b.y, b.w, b.h].every((v) => Number.isInteger(v) && v >= 0))).toBe(true);
      expect(all.reduce((a, b) => a + b.w * b.h, 0)).toBe(w * h);
      expect(boxes.size).toBe(7);
    }
  });
  it("moves a panel without losing or copying one", () => {
    const n = D(four);
    expect(encodeLayout(dock(n, "p4", "p1", "top"))).toBe("R40(C50(p4:CURVE,p1:BANK),C50(p2:CROSS,p3:FIRST))");
    expect(encodeLayout(dock(n, "p1", null, "right"))).toBe("R66(C50(p2:CROSS,R30(p3:FIRST,p4:CURVE)),p1:BANK)");
    expect(ids(swap(n, "p1", "p4"))).toBe("p4,p2,p3,p1");
    expect(dock(n, "p1", "p1", "left")).toBe(n); expect(dock(n, "p9", "p1", "left")).toBe(n);
    expect(ids(drop(n, "p2")!)).toBe("p1,p3,p4"); expect(drop(D("p1:BANK"), "p1")).toBeNull();
    const small = resizeAt(n, "bb", 0.01); expect(isSplit(small) && encodeLayout(small)).toContain("R15(p3");
  });
  it("finds the panel beside this one", () => {
    const n = D(four);
    expect([neighbour(n, "p1", "right"), neighbour(n, "p2", "bottom"), neighbour(n, "p4", "left"), neighbour(n, "p3", "left"), neighbour(n, "p4", "top"), neighbour(n, "p1", "left")]).toEqual(["p2", "p3", "p3", "p1", "p2", null]);
  });
  it("reads a drop as an edge, a side or a swap", () => {
    const n = D("R50(p1:BANK,p2:CROSS)"), at = (x: number, y: number) => dropAt(n, "p1", 1001, 600, x, y);
    expect(at(750, 300)).toMatchObject({ at: "p2", side: "swap" });
    expect(at(980, 300)).toMatchObject({ at: "p2", side: "right" });
    expect(at(750, 60)).toMatchObject({ at: "p2", side: "top", box: { x: 501, w: 500, h: 300 } });
    expect(at(998, 300)).toMatchObject({ at: null, side: "right" });
    expect(at(200, 300)).toBeNull(); expect(at(-5, 300)).toBeNull();
  });
});

describe("links", () => {
  it("turns a whole group to one company and leaves the rest alone", () => {
    const n = D("R52(C56(p1~a:STOCK%20NVDA,p2~a:FA%20NVDA),C56(p3~b:VALUE%20NVDA,p4~a:CURVE))"), r = follow(n, "a", "STOCK AAPL");
    expect(r.moved).toBe(2);
    expect(panels(r.layout).map((p) => p.cmd)).toEqual(["STOCK AAPL", "FA AAPL", "VALUE NVDA", "CURVE"]);
    expect(follow(r.layout, "a", "INSIDE AAPL").moved).toBe(0);              // nothing left to turn: the click opens a panel instead
  });
  it("keeps the settings of the screen that was opened", () => {
    const r = follow(D("R64(p1~a:LBO%20KSS,p2~a:STOCK%20KSS)"), "a", "LBO JWN BID 42% YEARS 5");
    expect(panels(r.layout).map((p) => p.cmd)).toEqual(["LBO JWN BID 42% YEARS 5", "STOCK JWN"]);
  });
  it("never hands a panel something it cannot show", () => {
    expect(about("BOOK medallia", { kind: "asset", name: "bank:719739" })).toBeNull();
    expect(about("MARK medallia", { kind: "asset", name: "bank:719739" })).toBe("MARK bank:719739");
    expect(about("PORT berkshire", { kind: "company", name: "NVDA" })).toBeNull();
    expect(about("STOCK NVDA", { kind: "asset", name: "loan:medallia" })).toBeNull();
    expect(subjectOf("PORT NVDA 40, AAPL 30")).toBeNull(); expect(subjectOf("nonsense")).toBeNull();
  });
});

describe("desks", () => {
  it("open real commands, on their own keys", () => {
    for (const d of DESKS) for (const p of panels(D(d.layout))) expect("error" in parse(p.cmd), `${d.name}: ${p.cmd}`).toBe(false);
    const keys = DESKS.map((d) => d.key).filter(Boolean); expect(new Set(keys).size).toBe(keys.length); expect(keys.join("")).toBe("1234567890");
    expect(new Set(DESKS.map((d) => d.name)).size).toBe(DESKS.length);
  });
  it("shelve every command once", () => expect(SHELVES.flatMap((s) => s.verbs).sort()).toEqual(VERBS.map((v) => v.verb).filter((v) => v !== "HELP").sort()));
});

describe("the finder", () => {
  const has = <T extends { name: string; key: string }>(all: T[]) => (q: string, n: number) => all.filter((x) => `${x.key} ${x.name}`.toLowerCase().includes(q.toLowerCase())).slice(0, n);
  const from: Sources = {
    companies: has([{ key: "NVDA", ticker: "NVDA", name: "NVIDIA Corp", kind: "listed", size: 4e12, industry: "Chips" }, { key: "DBX", ticker: "DBX", name: "Dropbox", kind: "listed", size: 1e10, industry: "Software" }]),
    assets: has([{ key: "share:databricks", name: "Databricks", kind: "share", size: 90, label: "share", first: "2021-01-01" }, { key: "bank:719739", name: "SVB Financial", kind: "bank", size: 9, label: "bank", first: "2019-05-01" }]),
    holders: has([{ key: "firm:blackstone", name: "Blackstone", kind: "firm", size: 50, label: "lender", first: "2020-01-01" }]),
    managers: has([{ key: "mgr:1", name: "Berkshire Hathaway", kind: "manager", size: 3e11, last: "2026-09-30" }]),
  };
  const at: Around = { verb: "CURVE", desks: DESKS, saved: [{ name: "Morning", day: TODAY, layout: "p1:BANK" }], recent: ["CURVE"], actions: [{ id: "full", label: "Fill the screen", key: "F" }], first: "2019-01-01", last: TODAY };
  const top = (q: string, a = at) => { const i = look(q, from, a)[0]; return i && (commandOf(i) ?? i.day ?? i.id); };
  it("takes a name, a command, or a name and then a function", () => {
    expect(top("nvidia")).toBe("STOCK NVDA"); expect(top("nvda lbo")).toBe("LBO NVDA"); expect(top("LBO nvda")).toBe("LBO NVDA");
    expect(top("databricks")).toBe("BOOK share:databricks"); expect(top("worth databricks")).toBe("WORTH share:databricks"); expect(top("svb")).toBe("MARK bank:719739");
    expect(top("berkshire")).toBe("PORT mgr:1"); expect(top("blackstone")).toBe("FUND firm:blackstone"); expect(top("curve")).toBe("CURVE");
    expect(top("LBO NVDA BID 40%")).toBe("LBO NVDA BID 40%"); expect(top("PORT NVDA 40, DBX 20")).toBe("PORT NVDA 40, DBX 20");
  });
  it("puts a private loan before the shares it had before it was bought", () => {
    const both = (ended?: string): Sources => ({ ...from, companies: has([{ key: "MDLA", ticker: "MDLA", name: "Medallia, Inc.", kind: "listed", size: 5e9, industry: "Software", ended }]), assets: has([{ key: "loan:medallia", name: "Medallia", kind: "loan", size: 9, label: "loan", first: "2022-11-14" }]) });
    const first = (s: Sources, q: string) => commandOf(look(q, s, at)[0]);
    expect(first(both("2021-10-29"), "medallia")).toBe("BOOK loan:medallia"); expect(first(both(), "medallia")).toBe("STOCK MDLA"); expect(first(both("2021-10-29"), "mdla")).toBe("STOCK MDLA");
  });
  it("opens the kind of screen you are already in", () => expect(top("nvidia", { ...at, verb: "VALUE" })).toBe("VALUE NVDA"));
  it("reads dates and never leaves the calendar", () => {
    expect(top("2023-03-09")).toBe("2023-03-09"); expect(top("2022")).toBe("2022-12-31"); expect(top("2040-01-01")).toBe(TODAY);
    expect(look("2023-02-31", from, at).some((i) => i.day)).toBe(false);
  });
  it("finds desks, layouts and actions, and says what is wrong otherwise", () => {
    expect(top("contagion")).toBe("d:CONTAGION"); expect(top("morning")).toBe("s:Morning"); expect(top("fill")).toBe("a:full");
    expect(look("zzzz", from, at)[0]).toMatchObject({ id: "run", tag: "" }); expect(look("", from, at)[0].cmd).toBe("CURVE");
  });
});
