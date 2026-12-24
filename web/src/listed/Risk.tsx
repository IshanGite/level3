// DEFAULT and OPTION: two uses of one idea. A share is an option on the company; an option is a bet on the share.
import { useEffect, useMemo, useState } from "react";
import { set, took } from "../state";
import { labelOf } from "../directory";
import { Note } from "../Note";
import { Cell } from "../viz/Book";
import { Surface } from "../viz/Surface";
import { Plot } from "../viz/Plot";
import { iso, niceTicks, swing } from "../viz/canvas";
import { impliedVol, merton, option, optionGrid, type Option } from "../pricer/engine";
import { industry } from "./companies";
import { useEngine } from "./Value";
import { Bench, over, realised, Slide, useRates, useStock, Wait, yieldAt, type FirmProps } from "./parts";
import { before } from "../viz/Plot";
import { count, longDate, money, pct, SERIES, sharePrice, signedPct } from "../format";

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const FLOOR = 1e-5;                                             // below this the model is only saying "safe"
const chance = (v: number) => (v < 0.0001 ? "under 0.01%" : pct(v, v < 0.01 ? 2 : 1));
const odds = (v: number) => (v <= FLOOR ? "under 0.001%" : `${+(v * 100).toPrecision(2)}%`);

export function Default({ day, open, setMeta, c }: FirmProps) {
  const { res, t } = useStock(day, c), { res: rr, rates } = useRates(day), engine = useEngine();
  const run = useMemo(() => {
    if (!t?.n || !rates || !engine) return null;
    const x: number[] = [], odds: number[] = [], gap: number[] = [], lever: number[] = [], when = rates.days.map((d) => Date.parse(d)), t0 = performance.now();
    let last = -Infinity;
    for (let i = 0; i < t.n; i++) {
      if (i < t.n - 1 && t.x[i] - last < 7 * 864e5) continue;    // one reading a week, and the newest
      const vol = realised(t, i), debt = t.debt[i], k = before(when, t.x[i]);
      if (!(vol > 0) || !(debt > 0) || !(t.cap[i] > 0) || k < 0) continue;
      const m = merton(t.cap[i], vol, debt, yieldAt(rates.curves[k], 1), 1); if (!m) continue;
      if (last > 0 && t.x[i] - last > 40 * 864e5) { x.push(last + 864e5); odds.push(NaN); gap.push(NaN); lever.push(NaN); }
      last = t.x[i]; x.push(last); odds.push(Math.max(m.default, FLOOR)); gap.push(m.distance); lever.push(debt / m.assets);
    }
    const z = t.n - 1, vol = realised(t);
    return { x, odds, gap, lever, ms: performance.now() - t0, vol, now: x.length && last === t.x[z] ? merton(t.cap[z], vol, t.debt[z], yieldAt(rates.curves[rates.curves.length - 1], 1), 1) : null };
  }, [t, rates, engine]);
  useEffect(() => setMeta(res?.frame && run ? `${run.x.length} weeks solved in ${run.ms.toFixed(0)} ms` : ""), [res, run, setMeta]);
  const lines = useMemo(() => run && { odds: [{ id: "o", label: "Chance", color: SERIES[1], x: run.x, y: run.odds, area: true }], gap: [{ id: "g", label: "Distance", color: SERIES[0], x: run.x, y: run.gap }] }, [run]);
  if (rr?.error) return <Wait res={rr} />;
  if (!t || !run || !lines) return <Wait res={res} />;
  if (!run.x.length) return <div className="empty"><b>{c.name}</b> cannot be worked out on {longDate(day)}: it needs a year of prices, a share count and some debt on the balance sheet.</div>;
  const z = t.n - 1, m = run.now, high = run.odds.reduce((a, v, i) => (v > (run.odds[a] || 0) ? i : a), 0), go = (x: number) => set({ day: iso(x) });
  return (
    <>
      <Note>
        <b>Merton's 1974 model.</b> Shareholders own what is left after the debt, so a share is an option on the whole company. From the market value, how much it moves, and the debt, the model works back to the value of the business and how many typical yearly moves it is from being worth less than it owes.
        It knows only the share price and reported debt: no covenants, no maturities, no fraud. <b>It is good at ranking companies and poor at the exact chance</b>, which it puts too low for safe ones. Click a day to move the clock.
      </Note>
      {["Banks", "Insurance", "Brokers and funds"].includes(industry(c.sic)) && <div className="note warn">▲ {industry(c.sic)}: deposits and policies are not in the debt figure, so the model sees far too little owed. {labelOf(`bank:${c.cik}`) === "bank" && <button className="link" onClick={() => open(`MARK bank:${c.cik}`)}>Its bond losses say more ↗</button>}</div>}
      <div className="tele">
        <Cell k="Chance of default, one year" v={m ? chance(m.default) : "–"} big /><Cell k="Distance to default" v={m ? `${m.distance.toFixed(1)} moves` : "–"} />
        <Cell k="Debt" v={money(t.debt[z])} /><Cell k="Market value" v={money(t.cap[z])} /><Cell k="Business, worked back" v={m ? money(m.assets) : "–"} />
        <Cell k="Share moves in a year" v={pct(run.vol)} /><Cell k="Business moves in a year" v={m ? pct(m.vol) : "–"} />
        <Cell k="Highest so far" v={`${chance(run.odds[high])} · ${iso(run.x[high])}`} />
      </div>
      <div className="two">
        <Plot lines={lines.odds} time log fmt={odds} title="Chance of default within a year, log scale" onPick={go} label="Chance of default through time" />
        <Plot lines={lines.gap} time zero fmt={(v) => v.toFixed(1)} title="Distance to default, in yearly moves of the business" onPick={go} label="Distance to default through time" />
      </div>
    </>
  );
}

const C = 72, R = 40;
export function OptionView(p: FirmProps) {
  const { day, c, setMeta } = p, { res, t } = useStock(day, c), { res: rr, rates } = useRates(day), engine = useEngine();
  useEffect(() => setMeta(res?.frame ? took(res.ms) : ""), [res, setMeta]);
  if (rr?.error) return <Wait res={rr} />;
  if (!t || !rates || !engine) return <Wait res={res} />;
  const z = t.n - 1, vol = realised(t);
  if (z < 0 || Number.isNaN(vol)) return <div className="empty"><b>{c.name}</b> needs a year of prices before {longDate(day)} to price an option.</div>;
  const q = over(t.dividends[z], t.cap[z]);
  return <Pricer key={t.day[z]} s={t.close[z]} on={t.day[z]} vol={vol} q={Number.isNaN(q) ? 0 : clamp(q, 0, 0.12)} rate={(years) => yieldAt(rates.curves[rates.curves.length - 1], years)} />;
}

function Pricer({ s, on, vol: past, q, rate }: { s: number; on: string; vol: number; q: number; rate: (years: number) => number }) {
  const [o, setO] = useState({ k: s, days: 91, vol: clamp(Math.round(past * 100) / 100, 0.05, 2), call: true, american: true }), [paid, setPaid] = useState("");
  const full: Option = { s, k: o.k, t: o.days / 365, r: rate(o.days / 365), q, vol: o.vol, call: o.call, american: o.american };
  const v = option(full)!, typed = Number(paid), iv = paid && typed > 0 ? impliedVol(full, typed) : null, cost = paid && typed > 0 ? typed : v.price;
  const lo = s * Math.max(0.1, 1 - 2.2 * o.vol * Math.sqrt(full.t)), hi = s * (1 + 2.6 * o.vol * Math.sqrt(full.t));
  const map = useMemo(() => { const t0 = performance.now(), g = optionGrid(full, lo, hi, C, R); return { g, ms: performance.now() - t0 }; }, [o, s, q]);
  const gain = useMemo(() => map.g && Float32Array.from(map.g, (x) => x - cost), [map, cost]);
  const color = useMemo(() => (x: number) => swing(clamp(x > 0 ? x / (cost * 3) : x / cost, -1, 1)), [cost]);
  const at = (x: number) => ((x - lo) / (hi - lo)) * C, even = o.call ? o.k + cost : o.k - cost, step = s > 200 ? 1 : s > 20 ? 0.5 : 0.05;
  // Where a sale would break even, row by row.
  const path = useMemo((): [number, number][] => gain ? Array.from({ length: R }, (_, r) => {
    for (let k = 0; k + 1 < C; k++) { const a = gain[r * C + k], b = gain[r * C + k + 1]; if (a < 0 !== b < 0) return [k + 0.5 + a / (a - b), r + 0.5]; } return [NaN, NaN]; }) : [], [gain]);
  const up = <K extends keyof typeof o>(k: K) => (x: (typeof o)[K]) => setO((y) => ({ ...y, [k]: x }));
  return (
    <>
      <Note>
        <b>What an option on this share should cost, if the share moves as you say.</b> The volatility starts at the last year's, measured from the closes. Real option prices are exchange data and are not here: type one you have seen and the screen works out the volatility it assumes.
        American options, which can be used early, are priced on a tree and mapped by stepping the Black–Scholes equation back from expiry; European ones have a formula. Dividends are spread evenly through the year at last year's rate ({pct(q, 1)}). Information, not advice.
      </Note>
      <Bench rail={<><div className="tele">
        <Cell k={`${o.call ? "Call" : "Put"}, per share`} v={sharePrice(v.price)} big /><Cell k="One contract, 100 shares" v={money(v.price * 100)} /><Cell k={`Share, ${on}`} v={sharePrice(s)} />
        <Cell k="Breaks even at expiry" v={even > 0 ? `${sharePrice(even)} (${signedPct(even / s - 1)})` : "–"} />
        <Cell k="Delta" v={v.delta.toFixed(2)} note="per $1 on the share" /><Cell k="Gamma" v={v.gamma.toFixed(4)} /><Cell k="Theta" v={v.theta.toFixed(3)} note="a day" /><Cell k="Vega" v={v.vega.toFixed(3)} note="per point of vol" /><Cell k="Rho" v={v.rho.toFixed(3)} note="per point of rates" />
      </div>
      <div className="seg">
        <button aria-pressed={o.call} onClick={() => up("call")(true)}>Call</button><button aria-pressed={!o.call} onClick={() => up("call")(false)}>Put</button><i className="gap" />
        <button aria-pressed={o.american} onClick={() => up("american")(true)}>American</button><button aria-pressed={!o.american} onClick={() => up("american")(false)}>European</button><i className="gap" />
        <label>A price you saw <input inputMode="decimal" value={paid} placeholder={v.price.toFixed(2)} aria-label="Option price you have seen" onChange={(e) => setPaid(e.target.value.replace(/[^\d.]/g, ""))} /></label>
        <span>{paid && typed > 0 ? iv != null ? <>assumes <b>{pct(iv, 1)}</b> volatility, against {pct(past, 1)} last year</> : "no volatility gives that price" : `${count(C * R)} prices in ${map.ms.toFixed(0)} ms`}</span>
        {iv != null && <button onClick={() => up("vol")(clamp(iv, 0.02, 3))}>Use it</button>}
      </div>
      <div className="sliders">
        <Slide label="Strike" value={o.k} min={Math.ceil((s * 0.4) / step) * step} max={Math.ceil((s * 1.8) / step) * step} step={step} fmt={sharePrice} onChange={up("k")} />
        <Slide label="Days to expiry" value={o.days} min={7} max={730} step={1} fmt={String} onChange={up("days")} />
        <Slide label="Volatility" value={o.vol} min={0.05} max={Math.max(1.5, past * 1.5)} step={0.01} fmt={(x) => pct(x)} onChange={up("vol")} />
      </div></>}>
      {gain ? <Surface fmt={(q) => `${q < 0 ? "−" : ""}${sharePrice(Math.abs(q))}`} cols={C} rows={R} v={gain} color={color} x={niceTicks(lo, hi, 8).map((x) => ({ at: at(x), label: sharePrice(x) }))} y={[0, 0.25, 0.5, 0.75, 1].map((f) => ({ at: f * R, label: `${Math.round(o.days * (1 - f))}d` }))}
        title="Share price → days left ↑ · blue is profit, ember is loss" here={{ c: at(s), r: 0 }} path={{ pts: path, label: "break even" }}
        tip={(k, r, x) => { const share = lo + (k / (C - 1)) * (hi - lo); return [`${x >= 0 ? "+" : "−"}${sharePrice(Math.abs(x))} a share, ${signedPct(x / cost, 0)}`, `share at ${sharePrice(share)} (${signedPct(share / s - 1, 0)})`, `${Math.round(o.days * (1 - r / (R - 1)))} days left`]; }} label="Profit or loss for every share price and day" />
        : <div className="empty">No price for these inputs.</div>}
      </Bench>
    </>
  );
}
