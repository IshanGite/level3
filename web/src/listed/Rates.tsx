// CURVE and BOND: what the US government pays to borrow, and what that does to a bond someone already owns.
import { useEffect, useMemo, useState } from "react";
import { set, took } from "../state";
import type { Cmd } from "../commands";
import { Note } from "../Note";
import { Cell } from "../viz/Book";
import { Surface } from "../viz/Surface";
import { Plot } from "../viz/Plot";
import { ICE, ms, rgb } from "../viz/canvas";
import { bond, curvePoints } from "../pricer/engine";
import { useEngine } from "./Value";
import { Bench, Slide, useRates, Wait, yieldAt, type Common } from "./parts";
import { addDays, longDate, pct, SERIES, signedPct } from "../format";

const term = (y: number) => (y < 1 ? `${Math.round(y * 12)}m` : `${y}y`);
const points = (v: number) => `${v >= 0 ? "+" : "−"}${Math.abs(v * 100).toFixed(2)}`;
const root = (y: number) => Math.sqrt(y);                        // spreads out the short end, where most points are
const TERMS = [1 / 12, 0.25, 0.5, 1, 2, 3, 5, 7, 10, 20, 30];
const XT = [0.25, 1, 2, 3, 5, 7, 10, 20, 30].map((y) => ({ x: root(y), label: term(y) }));
/** The last month end at or before a day. */
const upTo = (days: string[], d: string) => { let i = -1; while (i + 1 < days.length && days[i + 1] <= d) i++; return i; };

export function CurveScreen({ day, open, setMeta }: Common) {
  const { res, rates } = useRates(day), engine = useEngine();
  useEffect(() => setMeta(res?.frame ? took(res.ms) : ""), [res, setMeta]);
  const view = useMemo(() => {
    if (!rates || !engine) return null;
    const z = rates.days.length - 1, now = rates.curves[z], a = upTo(rates.days, addDays(rates.days[z], -365)), old = a >= 0 ? rates.curves[a] : null, pts = curvePoints(now);
    const line = (id: string, label: string, i: number, x: number[], y: number[], dash = false) => ({ id, label, color: SERIES[i], x: x.map(root), y, dash });
    const curve = [line("now", rates.days[z], 0, now.years, now.yields), ...(old ? [line("old", rates.days[a], 1, old.years, old.yields)] : []),
      line("zero", "Zero rate", 2, pts.map((p) => p.t), pts.map((p) => p.zero), true), line("fwd", "Forward rate", 3, pts.map((p) => p.t - 0.25), pts.map((p) => p.forward), true)];
    const x = rates.days.map(ms), slope = rates.curves.map((c) => yieldAt(c, 10) - yieldAt(c, 2));
    const heat = new Float32Array(x.length * TERMS.length); let top = 0;
    TERMS.forEach((y, r) => rates.curves.forEach((c, k) => { const v = c.years[0] <= y + 0.01 ? yieldAt(c, y) : NaN; heat[r * x.length + k] = v; if (v > top) top = v; }));
    const years = rates.days.flatMap((d, i) => (d.slice(5, 7) === "01" ? [{ at: i, label: d.slice(0, 4) }] : []));
    let below = 0; for (let i = z; i >= 0 && slope[i] < 0; i--) below++;
    return { z, now, a, old, curve, slope: [{ id: "s", label: "10y − 2y", color: SERIES[0], x, y: slope, area: true }], ten: [{ id: "10", label: "10 years", color: SERIES[0], x, y: rates.curves.map((c) => yieldAt(c, 10)) }, { id: "2", label: "2 years", color: SERIES[1], x, y: rates.curves.map((c) => yieldAt(c, 2)) }],
      heat, top, years, gap: slope[z], below };
  }, [rates, engine]);
  const color = useMemo(() => (v: number) => rgb(ICE, 0.08 + 0.9 * (v / (view?.top || 1))), [view?.top]);
  if (!rates || !view) return <Wait res={res} />;
  const n = rates.days.length, dy = (y: number) => (view.old ? `${points(yieldAt(view.now, y) - yieldAt(view.old, y))} in a year` : undefined);
  return (
    <>
      <Note>
        <b>What the US Treasury paid to borrow, for one month to thirty years.</b> The solid lines are par yields as the Treasury published them. From them the screen works out the zero rate (one payment, no coupons) and the forward rate (what today's curve implies a six-month loan will cost later).
        When two years pay more than ten, lenders expect rates to fall. Every other screen discounts with this curve. The map shows every month end: <b>click one to move the clock there.</b>
      </Note>
      <div className="tele">
        {[0.25, 2, 10, 30].map((y, i) => <Cell key={y} k={y === 0.25 ? `3 months, ${rates.days[view.z]}` : `${y} years`} v={pct(yieldAt(view.now, y), 2)} note={dy(y)} big={!i} />)}
        <Cell k="10y − 2y, points" v={points(view.gap)} note={view.gap < 0 ? `below zero for ${view.below} month ends` : undefined} />
      </div>
      <div className="seg"><button onClick={() => open(`BOND ${(Math.round(yieldAt(view.now, 10) * 800) / 8).toFixed(3).replace(/\.?0+$/, "")}% 10`)}>Price a bond off this ↗</button></div>
      <div className="hero">
      <Surface fmt={(q) => pct(q)} every={[12, 1]} rings={18} cols={n} rows={TERMS.length} v={view.heat} color={color} x={view.years} y={TERMS.map((y, i) => ({ at: i + 0.5, label: term(y) }))} title={`Yield, month end by maturity`} here={{ c: view.z + 0.5, r: 8.5 }}
        tip={(k, r, v) => [`${pct(v, 2)} for ${term(TERMS[r])}`, rates.days[k], "click to go there"]} onPick={(k) => set({ day: rates.days[k] })} label="Every month end's yield curve" />
        <div className="heroside">
          <Plot lines={view.curve} xTicks={XT} xFmt={(x) => `${(x * x).toFixed(1)} years`} fmt={(v) => pct(v, 1)} title="Yield by years to maturity" label="Treasury yield curve" />
          <Plot lines={view.ten} time fmt={(v) => pct(v, 1)} title="Month ends" onPick={(x) => set({ day: new Date(x).toISOString().slice(0, 10) })} label="Two and ten year yields" />
          <Plot lines={view.slope} time zero fmt={points} title="10 years less 2, in points" onPick={(x) => set({ day: new Date(x).toISOString().slice(0, 10) })} label="Slope of the curve" />
        </div>
      </div>
    </>
  );
}

export function BondScreen({ day, open, self, setMeta, cmd }: Common & { cmd: Extract<Cmd, { verb: "BOND" }> }) {
  const { res, rates } = useRates(day), engine = useEngine(), [shift, setShift] = useState(0);
  useEffect(() => setMeta(res?.frame ? took(res.ms) : ""), [res, setMeta]);
  const view = useMemo(() => {
    if (!rates || !engine) return null;
    const z = rates.days.length - 1, buy = cmd.bought ? upTo(rates.days, addDays(cmd.bought, 4)) : z;
    if (buy < 0 || (cmd.bought && cmd.bought > day)) return "early" as const;
    const coupon = cmd.coupon ?? Math.round(yieldAt(rates.curves[buy], cmd.years) * 800) / 800, t0 = ms(rates.days[buy]);      // bonds are sold with coupons in eighths, near the going yield
    const left = (i: number) => cmd.years - (ms(rates.days[i]) - t0) / 864e5 / 365.25;
    if (left(z) <= 0.02) return "over" as const;
    const at = (i: number, spread = 0) => bond(rates.curves[i], { coupon, years: left(i), freq: 2 }, { spread });
    const x: number[] = [], y: number[] = [], yl: number[] = [];
    for (let i = buy; i <= z; i++) { const q = at(i); if (q) { x.push(ms(rates.days[i])); y.push(q.clean); yl.push(q.yld); } }
    const now = at(z)!, first = at(buy)!, moves = Array.from({ length: 61 }, (_, i) => i * 10 - 300), real = moves.map((b) => at(z, b / 1e4)?.clean ?? NaN), flat = moves.map((b) => now.clean - now.dv01 * b);
    return { z, coupon, left: left(z), now, first, bought: rates.days[buy], at, path: x.length > 1 ? { x, y, yl } : null, moves: [{ id: "r", label: "Real", color: SERIES[0], x: moves, y: real }, { id: "f", label: "By duration", color: SERIES[1], x: moves, y: flat, dash: true }] };
  }, [rates, engine, cmd.coupon, cmd.years, cmd.bought, day]);
  const hist = useMemo(() => (view && typeof view === "object" && view.path ? { p: [{ id: "p", label: "Price", color: SERIES[0], x: view.path.x, y: view.path.y, area: false }], refs: [{ y: 100, label: "paid back at 100" }] } : null), [view]);
  if (!rates || !view) return <Wait res={res} />;
  if (view === "early") return <div className="empty">On {longDate(day)} nobody had bought this bond yet: it was bought on <b>{cmd.bought}</b>. Move the clock past that day.</div>;
  if (view === "over") return <div className="empty">This bond had been paid back in full by {longDate(day)}.</div>;
  const { now, coupon, z } = view, moved = view.at(z, shift / 1e4), curve = rates.curves[z], big = Math.max(...now.keys.map(Math.abs));
  const c = `${+(coupon * 100).toFixed(3)}%`, whole = `BOND ${c} ${cmd.years}`;
  return (
    <>
      <Note>
        <b>A Treasury bond paying {c} a year for {cmd.years} years{cmd.bought ? `, bought on ${view.bought}` : ""}.</b> A bond's payments never change, so when new bonds pay more, nobody gives full price for the old one. Each payment is discounted on the curve of that day.
        {cmd.bought && " A bank may hold a bond like this and not show the loss, as long as it says it will never sell. Silicon Valley Bank had to sell."} Priced from the published curve, so it can differ a little from a real bond's quote.
      </Note>
      <Bench rail={<><div className="tele">
        <Cell k={`Price, ${rates.days[z]}`} v={now.clean.toFixed(2)} big /><Cell k={cmd.bought ? "Change since bought" : "Against 100"} v={signedPct(now.clean / (cmd.bought ? view.first.clean : 100) - 1)} />
        <Cell k="Yield" v={pct(now.yld, 2)} note={cmd.bought ? `was ${pct(view.first.yld, 2)}` : undefined} /><Cell k="Years left" v={view.left.toFixed(1)} /><Cell k="Duration" v={now.duration.toFixed(2)} note="years" /><Cell k="Convexity" v={now.convexity.toFixed(1)} />
        <Cell k="Lost per 0.01 point, on $1M" v={`$${(now.dv01 * 1e4).toFixed(0)}`} />
      </div>
      <div className="seg">
        {[2, 5, 10, 30].map((y) => <button key={y} aria-pressed={cmd.years === y} onClick={() => self(`BOND ${cmd.coupon == null ? "" : `${c} `}${y}${cmd.bought ? ` BOUGHT ${cmd.bought}` : ""}`)}>{y} years</button>)}<i className="gap" />
        {cmd.bought ? <button onClick={() => self(whole)}>Forget when it was bought</button> : <button onClick={() => { self(`BOND 1.5% 10 BOUGHT 2021-06-30`); }}>Bought in June 2021</button>}
        <button onClick={() => open("BANK")}>Banks holding losses like this ↗</button>
      </div>
      <div className="sliders"><Slide label="Yields move by, points" value={shift} min={-300} max={300} step={5} fmt={(v) => points(v / 1e4)} onChange={setShift} />
        <p className="say">{shift && moved ? <>Price <b>{moved.clean.toFixed(2)}</b>, {signedPct(moved.clean / now.clean - 1)}. Duration alone would say {signedPct((-now.dv01 * shift) / now.clean)}.</> : "Move the slider to shift the whole curve."}</p></div></>}>
      {hist && <Plot lines={hist.p} refs={hist.refs} time fmt={(v) => v.toFixed(0)} title="Price at each month end since it was bought" more={(x) => { const k = view.path!.x.indexOf(x); return k < 0 ? [] : [["yield", pct(view.path!.yl[k], 2)]]; }} onPick={(x) => set({ day: new Date(x).toISOString().slice(0, 10) })} label="Bond price since purchase" />}
      <div className="two side">
        <Plot lines={view.moves} fmt={(v) => v.toFixed(0)} xFmt={(x) => points(x / 1e4)} marks={[{ x: shift, label: "", text: "the slider" }]} title="If every yield moved" label="Price against a shift in yields" />
        <div className="scroll"><table className="dt"><thead><tr><th>Curve point</th><th>Yield</th><th>On $1M, per 0.01 point</th></tr></thead><tbody>
          {curve.years.map((y, i) => ({ y, i })).filter(({ i }) => Math.abs(now.keys[i]) > big * 0.002).map(({ y, i }) => <tr key={i}><td>{term(Math.round(y * 12) / 12)}</td><td>{pct(curve.yields[i], 2)}</td><td>{now.keys[i] < 0 ? "−" : "+"}${Math.abs(now.keys[i] * 1e4).toFixed(0)}<i className="bar" style={{ width: `${(Math.abs(now.keys[i]) / big) * 100}%`, background: now.keys[i] > 0 ? SERIES[1] : undefined }} /></td></tr>)}
        </tbody></table></div>
      </div>
      </Bench>
    </>
  );
}
