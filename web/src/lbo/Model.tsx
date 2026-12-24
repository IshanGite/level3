// The deal as a deal team lays it out: sources and uses, the operating model, the debt schedule, credit and returns.
import { useEffect, useMemo, useState } from "react";
import { count, money, pct, sharePrice, signedPct } from "../format";
import { times } from "../listed/parts";
import { swing, EMBER, rgb } from "../viz/canvas";
import { billOf, Engine, FEES, In, mostTurns, PATHS, yearly, YEAR, type Account, type Axis, type Books, type Plan, type World } from "./engine";

const css = (c: string | readonly number[]) => (typeof c === "string" ? c : `rgb(${c.join(",")})`);
const big = (v: number, unit: number) => { const x = v / unit, s = Math.abs(x) >= 1000 ? Math.abs(x).toLocaleString("en-US", { maximumFractionDigits: 0 }) : Math.abs(x).toFixed(1); return Math.abs(x) < 0.05 ? "–" : x < 0 ? `(${s})` : s; };

export function Uses({ w, plan, putIn }: { w: World; plan: Plan; putIn: number }) {
  const c = w.firm, price = c.cap * (1 + plan.bid), senior = plan.senior * c.earns, junior = plan.junior * c.earns, cash = c.cash - 0.02 * c.revenue, total = billOf(c, plan.bid) + cash + w.loans.discount * senior;
  const x = (v: number) => (c.earns > 0 ? times(v / c.earns) : "–"), part = (v: number) => pct(v / total, 1);
  const uses: [string, number, string][] = [["Purchase of equity", price, `${sharePrice(c.price * (1 + plan.bid))} a share`], ["Refinance existing debt", c.debt, ""], ["Fees and expenses", FEES * (price + c.debt), pct(FEES)], ["Original issue discount", w.loans.discount * senior, w.loans.discount ? pct(w.loans.discount, 1) : ""]];
  const from: [string, number, string][] = [["First lien term loan", senior, `base + ${pct(plan.spread, 2)}`], ["Junior PIK notes", junior, junior ? `+ ${pct(plan.spread + 0.04, 2)} PIK` : ""], ["Cash on balance sheet", cash, "above 2% of sales"], ["Sponsor equity", putIn, ""]];
  const side = (title: string, rows: [string, number, string][], sum: string) => (
    <table className="desk"><thead><tr><th>{title}</th><th>$</th><th>%</th><th>× EBITDA</th><th className="l">Terms</th></tr></thead>
      <tbody>{rows.map(([k, v, note]) => <tr key={k} className={v ? "" : "nil"}><td>{k}</td><td>{v ? money(v) : "–"}</td><td>{v ? part(v) : "–"}</td><td>{v ? x(v) : "–"}</td><td className="l">{v ? note : ""}</td></tr>)}
        <tr className="sum"><td>{sum}</td><td>{money(total)}</td><td>100%</td><td>{x(total)}</td><td /></tr></tbody></table>);
  const bar = from.filter((f) => f[1] > 0);
  return <div className="uses">{side("Sources", from, "Total sources")}{side("Uses", uses, "Total uses")}
    <div className="stack" aria-hidden="true">{bar.map(([k, v]) => <i key={k} className={k.split(" ")[0].toLowerCase()} style={{ flexGrow: v }}><span>{k}</span><b>{part(v)}</b></i>)}</div></div>;
}

type Line = { k: string; f: (y: Account, was: Account | null, h: number) => string; tone?: "sum" | "sub"; bad?: (y: Account) => boolean };
export function Schedule({ books, w, plan, putIn, start, of }: { books: Books; w: World; plan: Plan; putIn: number; start: number; of: string }) {
  const c = w.firm, u = Math.max(c.revenue, c.worth) >= 2e10 ? 1e9 : 1e6, m = (v: number) => big(v, u);
  const earns = (y: Account) => y.ebitda + c.b * y.sales, equity = (y: Account) => Math.max(0, y.worth - y.senior - y.junior);
  const open: Account = { sales: c.revenue, ebitda: c.ebitda, da: c.da * c.revenue, capex: c.x * c.revenue, working: 0, interest: 0, tax: 0, senior: plan.senior * c.earns - 0.02 * c.revenue, junior: plan.junior * c.earns, base: 0, worth: c.cap * (1 + plan.bid) + c.debt - c.cash };
  const flow = (f: (y: Account) => number): Line["f"] => (y, was) => (was ? m(f(y)) : "");
  const groups: [string, Line[]][] = [
    ["Operations", [{ k: "Sales", f: (y) => m(y.sales), tone: "sum" }, { k: "growth", f: (y, was) => (was ? signedPct(y.sales / was.sales - 1, 1) : signedPct(Math.exp(c.g) - 1, 1)), tone: "sub" }, { k: "Adjusted EBITDA", f: (y) => m(earns(y)), tone: "sum" }, { k: "margin", f: (y) => pct(earns(y) / y.sales, 1), tone: "sub" }]],
    ["Cash flow", [{ k: "Stock pay, counted as cash", f: flow((y) => -c.b * y.sales) }, { k: "Capex", f: flow((y) => -y.capex) }, { k: "Change in working capital", f: flow((y) => -y.working) }, { k: "Cash interest", f: flow((y) => -y.interest) }, { k: "Cash tax", f: flow((y) => -y.tax) }, { k: "Free cash flow to debt", f: flow((y) => y.ebitda - y.capex - y.working - y.interest - y.tax), tone: "sum" }]],
    ["Debt", [{ k: "First lien, net of cash", f: (y) => m(y.senior) }, { k: "Junior PIK", f: (y) => m(y.junior) }, { k: "Net debt / adj. EBITDA", f: (y) => (earns(y) > 0 ? times((y.senior + y.junior) / earns(y)) : "n.m."), tone: "sum", bad: (y) => earns(y) <= 0 || (y.senior + y.junior) / earns(y) > 7 }, { k: "Adj. EBITDA / interest", f: (y, was) => (!was ? "" : y.interest > 0 ? times(earns(y) / y.interest) : "none"), bad: (y) => y.interest > 0 && earns(y) / y.interest < 1.5 }, { k: "First lien rate", f: (y, was) => (was ? pct(y.base + plan.spread, 1) : ""), tone: "sub" }]],
    ["If sold at year end", [{ k: "EV, after costs", f: (y) => m(y.worth) }, { k: "EV / adj. EBITDA", f: (y) => (earns(y) > 0 ? times(y.worth / earns(y)) : "n.m."), tone: "sub" }, { k: "Equity value", f: (y, was) => m(was ? equity(y) : putIn), tone: "sum" }, { k: "MOIC", f: (y, was) => (was ? times(equity(y) / putIn, 2) : "") }, { k: "IRR", f: (y, was, h) => (was ? signedPct(yearly(equity(y) / putIn, h), 1) : ""), tone: "sum", bad: (y) => equity(y) < putIn }]],
  ];
  const all = [open, ...books.years];
  return (
    <div className="sheetbox"><table className="desk model"><thead><tr><th>{u === 1e9 ? "$ billions" : "$ millions"} · {of}</th><th>Close</th>{books.years.map((_, i) => <th key={i}>{start + i + 1}E</th>)}</tr></thead>
      {groups.map(([name, lines]) => <tbody key={name}><tr className="group"><td colSpan={all.length + 1}>{name}</td></tr>
        {lines.map((l) => <tr key={l.k} className={l.tone ?? ""}><td>{l.k}</td>{all.map((y, h) => <td key={h} className={h && l.bad?.(y) ? "bad" : ""}>{l.f(y, h ? all[h - 1] : null, h)}</td>)}</tr>)}</tbody>)}
    </table></div>);
}

type Tab = { title: string; up: Axis & { name: string; fmt: (v: number) => string; set: (v: number) => Partial<Plan>; now: number }; over: Axis & { name: string; fmt: (v: number) => string; set: (v: number) => Partial<Plan>; now: number } };
const SEE = ["IRR", "MOIC", "P(shortfall)"] as const;
/** Four two-way tables. Each cell is the median of 2,048 futures, the same ones in every cell, so neighbours compare fairly. */
export function Tables({ e, w, plan, t, target, go }: { e: Engine; w: World; plan: Plan; t: Float64Array; target: number; go: (v: Partial<Plan>) => void }) {
  const [see, setSee] = useState<(typeof SEE)[number]>("IRR"), c = w.firm, u = c.worth, most = mostTurns(c), turn = c.earns / u;
  const tabs = useMemo<Tab[]>(() => {
    const round = (v: number, s: number) => Math.round(v / s) * s, clampMid = (v: number, half: number, lo: number, hi: number) => Math.max(lo + half, Math.min(hi - half, v));
    const bid0 = clampMid(round(plan.bid, 0.05), 0.2, 0, 1), d0 = clampMid(round(plan.senior, 0.5), 1.5, 0, Math.max(3, Math.floor(most * 2) / 2)), g0 = clampMid(round(plan.growth, 0.01), 0.04, -0.1, 0.15), m0 = clampMid(round(plan.margin, 0.01), 0.04, -0.1, 0.3), r0 = clampMid(round(plan.base, 0.01), 0.02, -0.03, 0.06), x0 = clampMid(round(plan.exit, 0.1), 0.2, -0.3, 0.5);
    const bid = { name: "Premium", term: In.PRICE, from: (c.cap * (1 + bid0 - 0.2)) / u, to: (c.cap * (1 + bid0 + 0.2)) / u, n: 9, fmt: (v: number) => signedPct((v * u) / c.cap - 1, 0), set: (v: number) => ({ bid: round((v * u) / c.cap - 1, 0.01) }), now: (c.cap * (1 + plan.bid)) / u };
    const debt = { name: "First lien, × EBITDA", term: In.SENIOR, from: (d0 - 1.5) * turn, to: (d0 + 1.5) * turn, n: 7, fmt: (v: number) => times(v / turn), set: (v: number) => ({ senior: round(v / turn, 0.1) }), now: plan.senior * turn };
    const year = { name: "Exit year", term: YEAR, from: 1, to: 7, n: 7, fmt: (v: number) => `Y${v}`, set: (v: number) => ({ years: v }), now: plan.years };
    const exit = { name: "Exit multiple", term: In.EXIT, from: 1 + x0 - 0.2, to: 1 + x0 + 0.2, n: 9, fmt: (v: number) => signedPct(v - 1, 0), set: (v: number) => ({ exit: round(v - 1, 0.01) }), now: 1 + plan.exit };
    const grow = { name: "Extra growth a year", term: In.GROWTH, from: g0 - 0.03, to: g0 + 0.03, n: 7, fmt: (v: number) => signedPct(v, 0), set: (v: number) => ({ growth: round(v, 0.005) }), now: plan.growth };
    const margin = { name: "Extra margin", term: In.MARGIN, from: m0 - 0.04, to: m0 + 0.04, n: 9, fmt: (v: number) => signedPct(v, 0), set: (v: number) => ({ margin: round(v, 0.005) }), now: plan.margin };
    const base = { name: "Base rate shift", term: In.BASE, from: r0 - 0.02, to: r0 + 0.02, n: 9, fmt: (v: number) => signedPct(v, 1), set: (v: number) => ({ base: round(v, 0.0025) }), now: plan.base };
    const out: Tab[] = [{ title: "Exit multiple × exit year", up: exit, over: year }, { title: "Margin × growth", up: margin, over: grow }];
    return most > 0 ? [{ title: "Premium × leverage", up: bid, over: debt }, out[0], out[1], { title: "Base rate × leverage", up: base, over: debt }] : [{ title: "Premium × exit year", up: bid, over: year }, ...out];
  }, [plan, c, u, most, turn]);
  const quick = useMemo(() => { const t0 = performance.now(), v = tabs.map((x) => e.map(t, x.up, x.over)); return { v, ms: performance.now() - t0, all: false }; }, [e, t, tabs]);
  // A sixteenth of the futures while a slider moves; once it rests, all of them, a table at a time, so the cells agree with the headline.
  const [full, setFull] = useState<{ of: typeof quick; v: typeof quick.v; ms: number; all: boolean } | null>(null);
  useEffect(() => {
    const v: typeof quick.v = []; let ms = 0, timer = 0;
    const next = () => { const t0 = performance.now(), x = tabs[v.length]; v.push(e.map(t, x.up, x.over, PATHS)); ms += performance.now() - t0; if (v.length < tabs.length) timer = window.setTimeout(next, 16); else setFull({ of: quick, v, ms, all: true }); };
    timer = window.setTimeout(next, 260);
    return () => clearTimeout(timer);
  }, [e, t, tabs, quick]);
  const got = full?.of === quick ? full : quick;
  const value = (a: Axis, i: number) => { const v = a.from + ((a.to - a.from) * i) / (a.n - 1); return Math.abs(v) < 1e-9 ? 0 : v; };
  return (
    <>
      <div className="seg">{SEE.map((s) => <button key={s} aria-pressed={see === s} onClick={() => setSee(s)}>{s === "P(shortfall)" ? s : `Median ${s}`}</button>)}<span>click a cell to load that deal · bold clears the {pct(target)} hurdle · {count(tabs.reduce((s, x) => s + x.up.n * x.over.n, 0))} deals × {count(got.all ? PATHS : 2048)} futures in {got.ms.toFixed(0)} ms</span></div>
      <div className="grids">{tabs.map((x, k) => {
        const near = (a: Tab["up"]) => { const s = (a.to - a.from) / (a.n - 1), i = Math.round((a.now - a.from) / s); return Math.abs(value(a, i) - a.now) < s * 0.02 ? i : -1; }, hr = near(x.up), hc = near(x.over);
        return (
          <table className="desk sens" key={x.title}><caption>{x.title}</caption><thead><tr><th className="l">{x.up.name}</th>{Array.from({ length: x.over.n }, (_, j) => <th key={j} className={j === hc ? "on" : ""} title={x.over.name}>{x.over.fmt(value(x.over, j))}</th>)}</tr></thead>
            <tbody>{Array.from({ length: x.up.n }, (_, i) => <tr key={i}><th className={i === hr ? "on" : ""}>{x.up.fmt(value(x.up, i))}</th>
              {Array.from({ length: x.over.n }, (_, j) => {
                const at = i * x.over.n + j, moic = got.v[k].middle[at], short = got.v[k].short[at], n = x.over.term === YEAR ? value(x.over, j) : plan.years, irr = yearly(moic, n), bidHere = x.up.term === In.PRICE ? (value(x.up, i) * u) / c.cap - 1 : plan.bid;
                const thin = 1 - ((x.over.term === In.SENIOR ? value(x.over, j) * u : plan.senior * c.earns) + plan.junior * c.earns) / billOf(c, bidHere) < 0.15, none = Number.isNaN(moic) || thin;
                const back = none ? "transparent" : css(see === "P(shortfall)" ? rgb(EMBER, Math.min(0.62, short * 1.4)) : swing(Math.max(-0.62, Math.min(0.62, irr / 0.4))));
                return <td key={j} className={`${i === hr && j === hc ? "here" : ""} ${!none && irr >= target ? "over" : ""}`} style={{ background: back }}><button tabIndex={-1} disabled={none} title={thin ? "Less than 15% equity: not a deal a lender would sign" : undefined} onClick={() => go({ ...x.up.set(value(x.up, i)), ...x.over.set(value(x.over, j)) })}>{none ? "–" : see === "IRR" ? pct(irr, 1) : see === "MOIC" ? times(moic, 2) : pct(short, short < 0.1 ? 1 : 0)}</button></td>;
              })}</tr>)}</tbody></table>);
      })}</div>
    </>);
}
