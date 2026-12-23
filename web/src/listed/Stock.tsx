// STOCK: a price, and under it what the market was paying for the business that day, using only accounts already public.
// Clicking a day moves the shared clock there, so every other panel goes back with it.
import { useEffect, useMemo, useState } from "react";
import { set, took } from "../state";
import { labelOf } from "../directory";
import { Note } from "../Note";
import { Cell } from "../viz/Book";
import { before, Plot, type Mark } from "../viz/Plot";
import { iso, ms } from "../viz/canvas";
import { industry } from "./companies";
import { broken, over, realised, times, useStock, Wait, type FirmProps, type Table } from "./parts";
import { daysBetween, longDate, money, pct, SERIES, sharePrice, signedPct } from "../format";

const SPANS = [["1Y", 365], ["3Y", 1096], ["5Y", 1826], ["All", 0]] as const;
type Measure = { id: string; label: string; what: string; get: (t: Table, i: number) => number; fmt: (v: number) => string; log?: boolean };
const MEASURES: Measure[] = [
  { id: "pe", label: "P/E", what: "Market value ÷ last twelve months' profit", get: (t, i) => over(t.cap[i], t.net[i]), fmt: (v) => times(v) },
  { id: "ev", label: "EV/EBITDA", what: "Market value plus net debt ÷ EBITDA", get: (t, i) => over(t.cap[i] + t.netDebt[i], t.ebitda[i]), fmt: (v) => times(v) },
  { id: "ps", label: "P/S", what: "Market value ÷ last twelve months' sales", get: (t, i) => over(t.cap[i], t.revenue[i]), fmt: (v) => times(v) },
  { id: "fcf", label: "FCF yield", what: "Free cash flow ÷ market value", get: (t, i) => over(t.fcf[i], t.cap[i]), fmt: (v) => pct(v, 1) },
  { id: "cap", label: "Market value", what: "Market value", get: (t, i) => t.cap[i], fmt: money, log: true },
];

export function Stock({ day, open, setMeta, c }: FirmProps) {
  const { res, t } = useStock(day, c);
  const [span, setSpan] = useState<(typeof SPANS)[number][0]>("All");
  const [pick, setPick] = useState("pe");
  const view = useMemo(() => {
    if (!t?.n) return null;
    const p = broken(t.x, t.close), marks: Mark[] = [];
    for (let i = 1; i < t.n; i++) if (t.filed[i] && t.filed[i] !== t.filed[i - 1]) marks.push({ x: t.x[i], label: "", text: `Accounts to ${t.asOf[i]} filed ${t.filed[i]}` });
    const of = (m: Measure) => broken(t.x, Float32Array.from({ length: t.n }, (_, i) => m.get(t, i)));
    return { price: [{ id: "p", label: "Close", color: SERIES[0], ...p, area: true }], marks, multiples: Object.fromEntries(MEASURES.map((m) => [m.id, [{ id: m.id, label: m.label, color: SERIES[1], ...of(m) }]])) };
  }, [t]);
  useEffect(() => setMeta(res?.frame ? `${res.frame.n.toLocaleString("en-US")} closes · ${took(res.ms)}` : ""), [res, setMeta]);
  if (!t || !view) return t ? <div className="empty">No price for <b>{c.name}</b> had been recorded by {longDate(day)}.</div> : <Wait res={res} />;

  const z = t.n - 1, ago = before(t.x, t.x[z] - 365 * 864e5), past = ago >= 0 && t.x[z] - t.x[ago] < 380 * 864e5 ? ago : -1;
  const has = MEASURES.filter((m) => view.multiples[m.id][0].y.some((v) => !Number.isNaN(v)));
  const m = has.find((x) => x.id === pick) ?? has[0];
  const x0 = span === "All" ? undefined : Math.max(t.x[0], t.x[z] - SPANS.find((s) => s[0] === span)![1] * 864e5);
  const stale = daysBetween(t.day[z], day), bank = `bank:${c.cik}`, isBank = labelOf(bank) === "bank" || labelOf(bank) === "company";
  const go = (x: number) => set({ day: iso(x) });
  return (
    <>
      <Note>
        <b>{c.name} · {industry(c.sic)}.</b> The lower chart divides each day's market value by the accounts that were public that day, not by figures published later, so it shows what investors were looking at.
        <b> Click any day to move the whole terminal there.</b> Prices are the closes in the SEC's fails-to-deliver files, adjusted for splits known by the clock. The SEC posts those files weeks late, so the newest price here is weeks old. Days with no fails have no price.
      </Note>
      {stale > 45 && <div className="note warn">▲ The last price is from {longDate(t.day[z])}, {stale} days before the clock.</div>}
      <div className="tele">
        <Cell k={`Close, ${t.day[z]}`} v={sharePrice(t.close[z])} big />
        <Cell k="One year" v={past >= 0 ? signedPct(t.close[z] / t.close[past] - 1) : "–"} />
        <Cell k="Market value" v={money(t.cap[z])} />
        <Cell k="P/E" v={times(over(t.cap[z], t.net[z]))} /><Cell k="EV/EBITDA" v={times(over(t.cap[z] + t.netDebt[z], t.ebitda[z]))} />
        <Cell k="Sales growth" v={past >= 0 && t.revenue[past] > 0 ? signedPct(t.revenue[z] / t.revenue[past] - 1) : "–"} />
        <Cell k="FCF yield" v={pct(over(t.fcf[z], t.cap[z]), 1)} /><Cell k="Volatility" v={pct(realised(t))} />
        <Cell k="Accounts to" v={t.asOf[z] || "–"} />
      </div>
      <div className="seg">
        {SPANS.map(([k]) => <button key={k} aria-pressed={k === span} onClick={() => setSpan(k)}>{k}</button>)}
        <i className="gap" />
        {has.map((x) => <button key={x.id} aria-pressed={x === m} title={x.what} onClick={() => setPick(x.id)}>{x.label}</button>)}
        {isBank && <button onClick={() => open(`MARK ${bank}`)}>Bond losses ↗</button>}
        {c.first > "2019-06-01" && <button onClick={() => open("CROSSOVER")}>Private marks ↗</button>}
      </div>
      <div className="two">
        <Plot lines={view.price} time x0={x0} x1={Math.max(t.x[z], ms(day) - 45 * 864e5)} log fmt={sharePrice} title="Close, log scale" marks={view.marks} onPick={go} label={`${c.name} closing price`} />
        {m && <Plot lines={view.multiples[m.id]} time x0={x0 ?? t.x[0]} x1={Math.max(t.x[z], ms(day) - 45 * 864e5)} log={m.log} fmt={m.fmt} title={`${m.what}, as known that day`} onPick={go} label={`${c.name} ${m.label} through time`} />}
      </div>
    </>
  );
}
