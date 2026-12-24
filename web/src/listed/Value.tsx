// VALUE: what a company is worth from the cash it could pay out, and the question turned round: what growth does the price assume?
import { grains } from "../viz/light";
import { useEffect, useMemo, useState } from "react";
import { took, useScreen } from "../state";
import { Note } from "../Note";
import { Cell } from "../viz/Book";
import { Surface } from "../viz/Surface";
import { simulate, start, value, type Plan } from "../pricer/engine";
import { FONT, INK, niceTicks, swing, useBox, useDraw } from "../viz/canvas";
import { industry, shard } from "./companies";
import { before } from "../viz/Plot";
import { Bench, Slide, useRates, useStock, Wait, yieldAt, type FirmProps } from "./parts";
import { longDate, money, pct, SERIES, sharePrice, signedPct } from "../format";
import { useRef } from "react";

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const RUNS = 20000, G = 45, M = 27;

/** Ready once the pricing engine has compiled. */
export function useEngine(): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => { let live = true; start().then(() => { if (live) setOn(true); }, () => {}); return () => { live = false; }; }, []);
  return on;
}

export function Value(p: FirmProps) {
  const { day, c, setMeta } = p, s = shard(c.cik), { res, t } = useStock(day, c), { rates } = useRates(day), engine = useEngine();
  const uni = useScreen("universe", [`metric-${s}`, "months"], { day });
  const row = useMemo(() => { const f = uni?.frame; if (!f) return null; const k = f.idx("cik"); for (let i = 0; i < f.n; i++) if (f.get(i, k) === c.cik) return Object.fromEntries(f.names.map((n, j) => [n, f.get(i, j)])); return undefined; }, [uni?.frame, c.cik]);
  useEffect(() => setMeta(res?.frame ? took(res.ms) : ""), [res, setMeta]);
  if (res?.error || uni?.error) return <Wait res={res?.error ? res : uni} />;
  if (!t || row === null || !rates || !engine) return <Wait res={null} />;
  const z = t.n - 1, ebit = Number(row?.ebit ?? (row?.ebitda != null && row.da != null ? Number(row.ebitda) - Number(row.da) : row?.pretax) ?? NaN), revenue = Number(row?.revenue ?? NaN), cap = z >= 0 ? t.cap[z] : NaN;
  if (!row || !(revenue > 0) || !(cap > 0) || Number.isNaN(ebit) || Number.isNaN(t.netDebt[z])) return <div className="empty"><b>{c.name}</b> cannot be valued on {longDate(day)}: its filings do not give {!row || !(cap > 0) ? "a share count beside a recent price" : !(revenue > 0) ? "a year of sales" : Number.isNaN(ebit) ? "an operating profit" : "all of its debt and cash"}.</div>;
  const ago = before(t.x, t.x[z] - 365 * 864e5), grew = ago >= 0 && t.revenue[ago] > 0 ? t.revenue[z] / t.revenue[ago] - 1 : NaN;
  const rf = yieldAt(rates.curves[rates.curves.length - 1], 10), tax = Number(row.tax) / Number(row.pretax);
  const invested = Number(row.equity ?? NaN) + t.netDebt[z];
  const first: Plan = {
    revenue, margin: ebit / revenue, target: clamp(ebit / revenue, 0.02, 0.6), growth: clamp(Number.isNaN(grew) ? 0.05 : grew / 2, 0, 0.25),
    tax: Number.isFinite(tax) && tax > 0.05 && tax < 0.4 ? tax : 0.21, turns: Number.isFinite(invested) && invested > 0 ? clamp(revenue / invested, 0.5, 4) : 1.5,
    wacc: Math.round((rf + 0.05) * 1000) / 1000, forever: clamp(Math.round(rf * 0.6 * 1000) / 1000, 0.01, 0.03), debt: t.netDebt[z], shares: cap / t.close[z],
  };
  // Moving the clock across a filing starts the sliders again from the new accounts.
  return <Work key={`${t.asOf[z]}|${t.filed[z]}`} {...p} first={first} price={t.close[z]} on={t.day[z]} grew={grew} rf={rf} stand={row.ebit != null ? "" : row.ebitda != null && row.da != null ? "profit before tax and interest" : "profit before tax"} />;
}

function Work({ c, first, price, on, grew, rf, stand }: FirmProps & { first: Plan; price: number; on: string; grew: number; rf: number; stand: string }) {
  const [plan, setPlan] = useState(first), up = (k: keyof Plan) => (v: number) => setPlan((o) => ({ ...o, [k]: v }));
  const live = { ...plan, debt: first.debt, shares: first.shares };
  const v = value(live, price)!;
  const sim = useMemo(() => { const t0 = performance.now(), x = simulate(live, price, RUNS, { growth: 0.04, margin: 0.03, wacc: 0.01 }, 60); return x && { ...x, ms: performance.now() - t0 }; }, [plan, price]);
  // The whole neighbourhood at once: every growth rate against every margin.
  const g0 = -0.1, g1 = Math.max(0.35, Math.ceil(((v.implied ?? 0) + 0.1) * 10) / 10), m1 = Math.max(0.4, Math.ceil((first.target + 0.12) * 10) / 10);
  const map = useMemo(() => {
    const t0 = performance.now(), out = new Float32Array(G * M), pts: [number, number][] = [];
    for (let r = 0; r < M; r++) {
      const target = ((r + 0.5) / M) * m1;
      for (let k = 0; k < G; k++) out[r * G + k] = value({ ...live, target, growth: g0 + ((k + 0.5) / G) * (g1 - g0) }, price)!.share;
      const need = value({ ...live, target }, price)!.implied; pts.push([need == null ? NaN : ((need - g0) / (g1 - g0)) * G, need == null ? NaN : r + 0.5]);
    }
    return { out, pts, ms: performance.now() - t0 };
  }, [plan.wacc, plan.forever, plan.turns, plan.tax, price, g0, g1, m1]);
  const color = useMemo(() => (z: number) => swing(clamp(Math.log2(Math.max(z, price / 16) / price) / 2, -1, 1)), [price]);
  // Height is how many times the price the shares would be worth: the price itself is half way up.
  const rise = useMemo(() => (q: number) => clamp(Math.log2(Math.max(q, price / 16) / price) / 4 + 0.5, 0, 1), [price]), marks = useMemo(() => [0.25, 0.5, 1, 2, 4].map((q) => ({ at: rise(q * price), label: q === 1 ? "price" : `${q}×` })), [rise, price]);
  const gap = v.share / price - 1, odd = ["Banks", "Insurance", "Brokers and funds", "Property"].includes(industry(c.sic));
  const xt = niceTicks(g0, g1, 6).map((g) => ({ at: ((g - g0) / (g1 - g0)) * G, label: pct(g) })), yt = niceTicks(0, m1, 4).map((m) => ({ at: (m / m1) * M, label: pct(m) }));
  return (
    <>
      <Note>
        <b>A discounted cash flow you can argue with: move any number.</b> Sales grow at your rate for five years, then slow to the final rate by year ten; margin moves to your target by year five; growth costs money at your sales per dollar invested; each year's cash is discounted back.
        The starting numbers come from {c.name}'s own filings and the ten-year Treasury ({pct(rf, 1)}) plus 5 points. Growth starts at half of last year's. They are a place to start, not a forecast. Information, not advice.
      </Note>
      {odd && <div className="note warn">▲ {industry(c.sic)}: debt is part of the business here, so a cash-flow value like this one means little.</div>}
      {stand && <div className="note warn">▲ {c.name} does not report operating income, so {stand} stands in for it.</div>}
      <Bench rail={<><div className="tele">
        <Cell k="Worth, per share" v={sharePrice(v.share)} big /><Cell k={`Price, ${on}`} v={sharePrice(price)} /><Cell k="Difference" v={signedPct(gap, 0)} />
        <Cell k="Growth the price assumes" v={v.implied == null ? "none fits" : `${pct(v.implied, 1)} a year`} /><Cell k="Sales grew last year" v={signedPct(grew)} />
        <Cell k="Business" v={money(v.firm)} /><Cell k={first.debt >= 0 ? "Net debt" : "Net cash"} v={money(Math.abs(first.debt))} /><Cell k="From after year ten" v={pct(v.end / v.firm)} />
      </div>
      <div className="sliders">
        <Slide label="Growth, five years" value={plan.growth} min={-0.2} max={Math.max(0.6, g1)} step={0.005} fmt={(x) => pct(x, 1)} onChange={up("growth")} />
        <Slide label="Margin, year five" value={plan.target} min={0} max={m1} step={0.005} fmt={(x) => pct(x, 1)} onChange={up("target")} />
        <Slide label="Discount rate" value={plan.wacc} min={0.05} max={0.18} step={0.001} fmt={(x) => pct(x, 1)} onChange={up("wacc")} />
        <Slide label="Growth after ten" value={plan.forever} min={0} max={0.04} step={0.001} fmt={(x) => pct(x, 1)} onChange={up("forever")} />
        <Slide label="Sales per $ put in" value={plan.turns} min={0.3} max={6} step={0.1} fmt={(x) => x.toFixed(1)} onChange={up("turns")} />
        <Slide label="Tax rate" value={plan.tax} min={0} max={0.4} step={0.005} fmt={(x) => pct(x, 1)} onChange={up("tax")} />
      </div>
      <div className="seg">
        {v.implied != null && <button onClick={() => up("growth")(v.implied!)}>Set growth to what the price assumes</button>}
        <button onClick={() => setPlan(first)}>Start again</button>
      </div>
      <p className="foot">{(G * M).toLocaleString("en-US")} valuations in {map.ms.toFixed(0)} ms, {RUNS.toLocaleString("en-US")} random futures in {sim ? sim.ms.toFixed(0) : "–"} ms</p></>}>
      <div className="two side">
        <Surface fmt={sharePrice} lift={rise} z={marks} cols={G} rows={M} v={map.out} color={color} x={xt} y={yt} title="Growth → margin ↑ · blue: worth more than the price" path={{ pts: map.pts, label: "what the price assumes" }}
          here={{ c: ((plan.growth - g0) / (g1 - g0)) * G, r: (plan.target / m1) * M }} onPick={(k, r) => setPlan((o) => ({ ...o, growth: g0 + ((k + 0.5) / G) * (g1 - g0), target: ((r + 0.5) / M) * m1 }))}
          tip={(k, r, z) => [`${sharePrice(z)} a share, ${signedPct(z / price - 1, 0)}`, `growth ${pct(g0 + ((k + 0.5) / G) * (g1 - g0), 1)}, margin ${pct(((r + 0.5) / M) * m1, 1)}`, "click to use these"]} label="Value per share for every growth rate and margin" />
        {sim && <Spread sim={sim} price={price} />}
      </div>
      <div className="scroll low"><table className="dt tight"><thead><tr><th>Year</th>{v.years.map((_, i) => <th key={i}>{i + 1}</th>)}<th>After</th></tr></thead><tbody>
        {([["Sales", "revenue"], ["Operating income", "ebit"], ["Reinvested", "reinvest"], ["Cash left", "cash"], ["Worth today", "pv"]] as const).map(([name, k]) => <tr key={k}><td>{name}</td>{v.years.map((y, i) => <td key={i}>{money(y[k])}</td>)}<td>{k === "pv" ? money(v.end) : ""}</td></tr>)}
      </tbody></table></div>
      </Bench>
    </>
  );
}

/** Twenty thousand futures as a histogram, with the price drawn through it. */
function Spread({ sim, price }: { sim: NonNullable<ReturnType<typeof simulate>>; price: number }) {
  const [box, { w, h }] = useBox<HTMLDivElement>(), cv = useRef<HTMLCanvasElement>(null), [mx, setMx] = useState<number | null>(null);
  useDraw(cv, w, h, (g) => {
    const L = 10, R = 10, T = 34, B = 18, lo = Math.min(sim.lo, price * 0.9), hi = Math.max(sim.hi, price * 1.1), n = sim.bins.length, step = (sim.hi - sim.lo) / n, top = Math.max(...sim.bins);
    const X = (v: number) => L + ((v - lo) / (hi - lo)) * (w - L - R); if (w < 80 || h < 70) return;
    g.font = `11px ${FONT}`;
    sim.bins.forEach((b, i) => {
      const a = sim.lo + i * step, x = X(a), bh = (b / top) * (h - T - B), on = mx != null && mx >= x && mx < X(a + step);
      grains(g, x, Math.max(3, X(a + step) - x), h - B, h - B - Math.max(b ? 4 : 0, bh), a + step / 2 >= price ? SERIES[0] : SERIES[1], on || mx == null ? 1 : 0.55);
      if (on) { g.fillStyle = INK.hi; g.textAlign = "left"; g.fillText(`${sharePrice(a)} to ${sharePrice(a + step)}: ${pct(b / RUNS, 1)} of futures`, L, 23); }
    });
    g.strokeStyle = INK.axis; g.beginPath(); g.moveTo(L, h - B + 0.5); g.lineTo(w - R, h - B + 0.5); g.stroke();
    g.fillStyle = INK.low; g.textAlign = "center"; for (const t of niceTicks(lo, hi, w / 80)) if (X(t) > 20 && X(t) < w - 20) g.fillText(sharePrice(t), X(t), h - 8);
    const p = Math.round(X(price)) + 0.5; g.strokeStyle = "#fff"; g.beginPath(); g.moveTo(p, T - 2); g.lineTo(p, h - B); g.stroke();
    g.fillStyle = "#fff"; g.textAlign = p > w - 60 ? "right" : p < 60 ? "left" : "center"; if (mx == null) g.fillText(`price ${sharePrice(price)}`, p, T - 9);
    g.textAlign = "left"; g.fillStyle = INK.mid; g.fillText(`${pct(sim.above)} of futures beat the price · middle ${sharePrice(sim.p50)}`, L, 8);
  }, [sim, price, mx]);
  return <div className="viz" ref={box} role="img" aria-label="Spread of values when growth, margin and discount rate vary" title="Growth varies by about 4 points, margin by 3 and the discount rate by 1, all at once" onPointerMove={(e) => setMx(e.clientX - box.current!.getBoundingClientRect().left)} onPointerLeave={() => setMx(null)}><canvas ref={cv} /></div>;
}
