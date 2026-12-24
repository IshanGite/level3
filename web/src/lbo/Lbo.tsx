// LBO: what a fund could earn by buying this company with borrowed money. Not one spreadsheet, but every future at once.
import { useEffect, useMemo, useState } from "react";
import { lboText, type LboSet } from "../commands";
import { set, took, useScreen } from "../state";
import { Note } from "../Note";
import { Cell } from "../viz/Book";
import { Surface } from "../viz/Surface";
import { EMBER, rgb, swing } from "../viz/canvas";
import { industry, shard } from "../listed/companies";
import { Bench, Slide, times, useRates, Wait, type FirmProps } from "../listed/parts";
import { count, daysBetween, edgar, longDate, money, num, pct, sharePrice, signedPct, str } from "../format";
import { SECTOR } from "../port/book";
import type { Frame } from "../db";
import { billOf, Engine, EXTRA_JUNIOR, FEES, firmOf, forwards, In, loansOf, mostTurns, PATHS, rulesOf, sector, terms, usual, yearly, type Answers, type Plan, type Play, type Rules, type World } from "./engine";
import { Futures } from "./Futures";
import { Schedule, Tables, Uses } from "./Model";
import { workbook } from "./workbook";
import { saveFile } from "../xlsx";
import url from "./buyout.wasm?url";

let code: Promise<WebAssembly.Module> | null = null;
/** One engine a panel: it holds one company's futures, 34 MB of them. */
function useEngine(): { e: Engine | null; error: string } {
  const [e, setE] = useState<Engine | null>(null), [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    code ??= fetch(url).then((r) => r.arrayBuffer()).then((b) => WebAssembly.compile(b));
    code.then(Engine.start).then((x) => { if (live) setE(x); }, (x) => { code = null; if (live) setError(String(x)); });
    return () => { live = false; };
  }, []);
  return { e, error };
}

export function Lbo({ day, c, given, ...p }: FirmProps & { given: LboSet }) {
  const s = shard(c.cik), res = useScreen("lbo", [`metric-${s}`, "months"], { day }), ru = useScreen("rules", ["rule"], { day }), te = useScreen("terms", ["terms"], { day }), de = useScreen("deals", ["deal"], { day });
  const { res: cu, rates } = useRates(day), { e, error } = useEngine();
  const firm = useMemo(() => (res?.frame ? firmOf(res.frame, c.cik) : null), [res?.frame, c.cik]), rules = useMemo(() => (ru?.frame ? rulesOf(ru.frame) : null), [ru?.frame]), loans = useMemo(() => (te?.frame ? loansOf(te.frame) : null), [te?.frame]);
  const k = sector(c.sic);
  if (k <= 2) return <div className="empty"><b>{c.name} is {k === 0 ? "a bank" : k === 1 ? "an insurer or a broker" : "a property company"}.</b><br />Borrowing is part of what it sells, so the arithmetic of a buyout does not describe it. Try LBO on a company that makes or sells things.</div>;
  if (error) return <div className="empty"><b>The buyout engine did not start.</b><br />{error}</div>;
  const broken = [res, ru, te, cu, de].find((x) => x?.error);
  if (broken) return <Wait res={broken} />;
  if (!res?.frame || !ru?.frame || !loans || !rates || !de?.frame || !e) return <Wait res={null}>Drawing its futures…</Wait>;
  if (!rules) return <div className="empty">The engine needs two years of the market to learn from, so it starts on 31 December 2020. Move the clock forward.</div>;
  if (!firm) return <div className="empty"><b>{c.name} cannot be measured on {longDate(day)}.</b><br />It needs a share price from the last three months, two years of accounts, and more than $50 million of sales.</div>;
  return <Work key={`${c.cik} ${firm.priced} ${firm.filed} ${rules.day} ${loans.n}`} {...p} day={day} c={c} e={e} w={{ firm, loans, curve: rates.curves[rates.curves.length - 1], day }} rules={rules} deals={de.frame} ms={res.ms} given={given} />;
}

type Extra = { a: Answers; lean: Float64Array; middle: Float64Array; short: Float64Array; ms: number };
const COLS = 25, ROWS = 21, SHOW = ["Drivers", "Value bridge", "What moves it"] as const, VIEWS = ["Returns", "Model", "Sensitivity"] as const;
const planOf = (w: World, g: LboSet): Plan => {
  const first = usual(w.firm, w.loans, g.BID, g.YEARS), most = mostTurns(w.firm), turns = (v: number) => Math.max(0, Math.min(most, v));
  return { ...first, senior: g.LOAN != null && w.firm.earns > 0 ? turns(g.LOAN / w.firm.earns) : g.DEBT != null ? turns(g.DEBT) : first.senior, junior: turns(g.JUNIOR ?? 0), growth: g.GROWTH ?? 0, margin: g.MARGIN ?? 0, base: g.RATES ?? 0, spread: g.SPREAD ?? first.spread, exit: g.SELL ?? 0 };
};

function Work({ day, c, e, w, rules, deals, ms, given, self, setMeta }: Omit<FirmProps, "open"> & { e: Engine; w: World; rules: Rules; deals: Frame; ms: number; given: LboSet }) {
  const f = w.firm, told = JSON.stringify(given);
  const [plan, setPlan] = useState(() => planOf(w, given)), [target, setTarget] = useState(0.2), [pick, setPick] = useState<[number, number] | null>(null), [show, setShow] = useState(0), [risk, setRisk] = useState(false), [extra, setExtra] = useState<Extra | null>(null), [view, setView] = useState<(typeof VIEWS)[number]>("Returns");
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => setPlan(planOf(w, given)), [told]);
  const drawn = useMemo(() => { const t0 = performance.now(); e.company(f, sector(c.sic), rules); return performance.now() - t0; }, [e, f, c.sic, rules]);
  const t = useMemo(() => terms(w, plan), [w, plan]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const [play, took1] = useMemo(() => { const t0 = performance.now(), v = e.play(t); return [v, performance.now() - t0] as const; }, [e, t, drawn]);
  const n = plan.years, ok = play.years.length > 0, most = mostTurns(f), u = f.worth, turn = f.earns / u;
  const why = useMemo(() => (ok ? e.why(...(pick ?? [0, 0.99999])) : null), [e, play, pick, ok]);
  const books = useMemo(() => (ok && view === "Model" ? e.books(u, pick) : null), [e, play, pick, ok, view, u]);
  // The slower questions wait until the slider rests.
  useEffect(() => {
    if (!ok) { setExtra(null); return; }
    const id = setTimeout(() => {
      const t0 = performance.now(), a = e.solve(t, target, 0.1), lean = e.lean(t), m = most > 0 ? e.map(t, { term: In.PRICE, from: f.cap / u, to: (2 * f.cap) / u, n: ROWS }, { term: In.SENIOR, from: 0, to: most * turn, n: COLS }) : { middle: new Float64Array(), short: new Float64Array() };
      setExtra({ a, lean, ...m, ms: performance.now() - t0 });
    }, 110);
    return () => clearTimeout(id);
  }, [e, t, target, ok, most, turn, u, f.cap]);
  useEffect(() => setMeta(ok ? `${count(PATHS)} futures in ${took1.toFixed(0)} ms · ${took(ms)}` : ""), [ok, took1, ms, setMeta]);

  const change = (v: Partial<Plan>) => setPlan({ ...plan, ...v });
  const text = (v: Plan) => { const d = usual(f, w.loans, v.bid); return lboText(c.ticker, { BID: v.bid, DEBT: v.senior === d.senior ? undefined : v.senior, JUNIOR: v.junior || undefined, YEARS: v.years === 5 ? undefined : v.years, GROWTH: v.growth || undefined, MARGIN: v.margin || undefined, RATES: v.base || undefined, SPREAD: v.spread === d.spread ? undefined : v.spread, SELL: v.exit || undefined }); };
  const keep = () => self(text(plan)), go = (v: Partial<Plan>) => { const next = { ...plan, ...v }; setPlan(next); self(text(next)); };

  const bill = billOf(f, plan.bid), senior = plan.senior * f.earns, junior = plan.junior * f.earns, putIn = play.putIn * u, end = ok ? play.years[n - 1] : null, mid = end?.q[3] ?? NaN;
  const rate1 = Math.max(w.loans.floor, t[15] + plan.base) + plan.spread, interest = senior * rate1;
  const known = deals.rows().find((r) => Number(r.cik) === c.cik), top = useMemo(() => deals.rows().reduce<{ bill: number; name: string; buyer: string }>((a, r) => (r.buyer && Number(r.bill) > a.bill ? { bill: Number(r.bill), name: str(r.name), buyer: str(r.buyer) } : a), { bill: 0, name: "", buyer: "" }), [deals]);
  const path = useMemo(() => {
    if (!extra?.middle.length) return undefined;
    const pts: [number, number][] = [], want = (1 + target) ** n;
    for (let k = 0; k < COLS; k++) {
      let at = NaN;
      for (let r = 1; r < ROWS; r++) { const a = extra.middle[(r - 1) * COLS + k], b = extra.middle[r * COLS + k]; if (a >= want && b < want) { at = r - 1 + (a - want) / (a - b) + 0.5; break; } }
      pts.push([k + 0.5, at]);
    }
    return { pts, label: `${pct(target)} a year` };
  }, [extra, target, n]);
  const turns = (k: number) => (most * k) / (COLS - 1), bids = (r: number) => r / (ROWS - 1);
  const xt = useMemo(() => Array.from({ length: Math.floor(most) + 1 }, (_, i) => ({ at: (i / most) * (COLS - 1) + 0.5, label: `${i}×` })), [most]), yt = useMemo(() => [0, 0.2, 0.4, 0.6, 0.8, 1].map((v) => ({ at: v * (ROWS - 1) + 0.5, label: `+${Math.round(v * 100)}%` })), []);
  const colour = useMemo(() => (risk ? (v: number) => rgb(EMBER, Math.min(1, v * 1.6)) : (v: number) => swing(Math.max(-1, Math.min(1, yearly(v, n) / 0.3)))), [risk, n]);

  const a = extra?.a, share = a ? (a.price * u) / f.cap - 1 : NaN;
  return (
    <>
      <Note><b>Suppose a fund bought {c.name} today, mostly with loans, and sold it in {n} years. Each line is one way that could go.</b>{" "}
        A C++ engine learned how sales, margins and price levels move from every listed company since 2019, using only what was public by {longDate(rules.day)}, and draws {count(PATHS)} futures for this one. In each, the company earns, pays tax and interest, repays its loans, and is sold.
        {" "}<b>How far to trust it.</b> It was tested once, on 2026, which it had never seen. The ranges it called 80% sure held 78% to 87% of company values one to five years later. It beat “nothing changes” by 11% to 21% on margins, but on what a company is worth it was between 3% worse and 3% better. So read the spread of the cloud, not the line in the middle.
        {" "}It cannot say who will be bought: on 50 real fund deals its favourites did no better than chance, so there is no list of targets here.
        {" "}<b>Our assumptions:</b> the whole market earns the five-year Treasury yield plus 5% a year; interest rates follow the Treasury curve, give or take 1.4 points a year; fees are {pct(FEES)} of the purchase; loans cost the same however much is borrowed; a junior loan costs {pct(EXTRA_JUNIOR)} more than the first and adds its interest to the debt; and the lender waits if cash runs short. Companies that vanished from the market are missing from what it learned, which flatters it a little. This describes a deal; it is not advice.</Note>
      {f.earns <= 0 && <div className="note warn">▲ {c.name} made no profit before interest, tax, depreciation and stock pay last year. These lenders lend against that profit, so the buyer pays for everything itself.</div>}
      {!w.loans.known && <div className="note warn">▲ {w.loans.n ? `Only ${count(w.loans.n)}` : "No"} new private loans with terms were public in the half year before {longDate(day)}, too few to price one. 5.5% over the base rate is our assumption.</div>}
      {top.bill > 0 && bill > top.bill && <div className="note warn">▲ This would cost {money(bill)}. The biggest fund buyout in our filings by this day is {top.buyer} buying {top.name}, {money(top.bill)}.</div>}
      {daysBetween(f.asOf, day) > 270 && <div className="note warn">▲ Its latest public accounts end {longDate(f.asOf)}.</div>}
      {known && <div className="note deal1">{known.buyer ? str(known.buyer) : "A buyer"} agreed to buy it at {sharePrice(known.offer)} a share, {signedPct(known.premium, 0)}, in papers filed {longDate(str(known.known_since))}.{" "}
        <button className="link" onClick={() => { set({ day: str(known.eve) }); self(lboText(c.ticker, { BID: Number(known.premium), LOAN: num(known.debt) ?? undefined })); }}>See the deal as it looked the day before the news</button>{" "}
        {edgar(c.cik, known.accession) && <a className="link" href={edgar(c.cik, known.accession)!} target="_blank" rel="noreferrer">the filing ↗</a>}</div>}
      <Bench rail={<><div className="tele">
        <Cell big k="Median IRR" v={ok ? signedPct(yearly(mid, n), 1) : "–"} note={ok ? `${times(mid, 2)} MOIC` : ""} />
        {end && <Cell k="Middle half" v={`${times(end.q[2], 1)} to ${times(end.q[4], 1)}`} />}
        {end && <Cell k="P(loss)" v={pct(end.loss)} />}
        {end && <Cell k="P(shortfall)" v={pct(end.short, end.short < 0.095 ? 1 : 0)} />}
        {end && senior > 0 && <Cell k="P(lender loss)" v={pct(play.lenderLoses, play.lenderLoses < 0.095 ? 1 : 0)} note={play.lenderLoses > 0 ? `loses ${pct(play.lenderLoss)}` : ""} />}
        <Cell k="Entry" v={f.earns > 0 ? times((f.cap * (1 + plan.bid) + f.debt - f.cash) / f.earns) : "n.m."} note="EV / EBITDA" />
        <Cell k="Total uses" v={money(bill)} note={`${sharePrice(f.price * (1 + plan.bid))} a share`} />
        <Cell k="Sponsor equity" v={putIn > 0 ? money(putIn) : "none"} note={putIn > 0 ? pct(putIn / (putIn + senior + junior)) : ""} />
        <Cell k="Debt" v={money(senior + junior)} note={f.earns > 0 ? `${times(plan.senior + plan.junior)} EBITDA` : ""} />
        {senior > 0 && <Cell k="Interest cover" v={times(f.earns / interest)} note={`at ${pct(rate1, 1)}`} />}
        {w.loans.known && <Cell k="Direct lending" v={`base + ${pct(w.loans.spread, 2)}`} note={`${count(w.loans.n)} loans`} />}
        <Cell k="Priced" v={f.priced} />
      </div>
      <div className="sliders tight" onPointerUp={keep} onKeyUp={keep}>
        <Slide label="Premium" value={plan.bid} min={0} max={1} step={0.01} fmt={(v) => signedPct(v, 0)} onChange={(bid) => change({ bid })} />
        {most > 0 && <Slide label="First lien" value={plan.senior} min={0} max={most} step={0.1} fmt={(v) => times(v)} onChange={(v) => change({ senior: v })} />}
        {most > 0 && <Slide label="Junior PIK" value={plan.junior} min={0} max={Math.min(4, most)} step={0.1} fmt={(v) => (v ? times(v) : "none")} onChange={(v) => change({ junior: v })} />}
        <Slide label="Exit" value={plan.years} min={1} max={7} step={1} fmt={(v) => `${v} year${v > 1 ? "s" : ""}`} onChange={(years) => { setPick(null); change({ years }); }} />
        <Slide label="Growth" value={plan.growth} min={-0.1} max={0.15} step={0.005} fmt={(v) => (v ? signedPct(v) : "none")} onChange={(growth) => change({ growth })} />
        <Slide label="Margin" value={plan.margin} min={-0.1} max={0.3} step={0.005} fmt={(v) => (v ? signedPct(v) : "none")} onChange={(margin) => change({ margin })} />
        <Slide label="Base rate" value={plan.base} min={-0.03} max={0.06} step={0.0025} fmt={(v) => (v ? signedPct(v, 2) : "0")} onChange={(base) => change({ base })} />
        <Slide label="Spread" value={plan.spread} min={0.02} max={0.1} step={0.0025} fmt={(v) => pct(v, 2)} onChange={(spread) => change({ spread })} />
        <Slide label="Exit multiple" value={plan.exit} min={-0.3} max={0.5} step={0.01} fmt={(v) => (v ? signedPct(v, 0) : "no")} onChange={(exit) => change({ exit })} />
      </div>
      <div className="ask">
        <Slide label="Hurdle" value={target} min={0.05} max={0.35} step={0.01} fmt={(v) => `${pct(v)} IRR`} onChange={setTarget} />
        {a && ok && <>
          <button disabled={!(share >= 0 && share <= 1)} onClick={() => go({ bid: Math.floor(share * 100) / 100 })}><span>Max bid</span><b>{Number.isFinite(share) ? sharePrice(f.price * (1 + share)) : "–"}</b><i>{Number.isFinite(share) ? (share < 0 ? `${pct(-share)} below the price today` : `${signedPct(share, 0)} on today`) : "no price does it"}</i></button>
          <button disabled={!(a.margin <= 0.3 && a.margin >= -0.1)} onClick={() => go({ margin: Math.ceil((plan.margin + a.margin) * 200) / 200 })}><span>or margin</span><b>{Number.isFinite(a.margin) ? points(a.margin) : "–"}</b><i>{Number.isFinite(a.margin) ? `from ${pct(f.m, 1)} of sales` : "over 60 points"}</i></button>
          <button disabled={!(plan.growth + a.growth <= 0.15 && plan.growth + a.growth >= -0.1)} onClick={() => go({ growth: Math.ceil((plan.growth + a.growth) * 200) / 200 })}><span>or growth</span><b>{Number.isFinite(a.growth) ? points(a.growth) : "–"}</b><i>{Number.isFinite(a.growth) ? "every year" : "over 40 points"}</i></button>
          {most > 0 && <button disabled={!Number.isFinite(a.debt)} onClick={() => go({ senior: Math.min(most, Math.floor((a.debt / turn) * 10) / 10), junior: 0 })}><span>Debt capacity, 10% shortfall</span><b>{Number.isFinite(a.debt) ? times(a.debt / turn) : "–"}</b><i>{Number.isFinite(a.debt) ? money(a.debt * u) : "any size, or none"}</i></button>}</>}
      </div></>}>
      <div className="views" role="tablist">{VIEWS.map((v) => <button key={v} role="tab" aria-selected={view === v} onClick={() => setView(v)}>{v}</button>)}
        <button className="excel" disabled={!ok} title="Blue inputs, black formulas, no circular reference" onClick={() => { e.play(t); saveFile(`${c.ticker}-lbo-${day}.xlsx`, workbook(c.name, c.ticker, w, plan, e.books(u), play).file()); }}>Excel model ↓</button></div>
      {!ok ? <div className="empty"><b>The loans cover the whole bill, so nobody is buying anything.</b><br />Lower the loans or raise the price.</div> : view === "Sensitivity" ? <Tables e={e} w={w} plan={plan} t={t} target={target} go={go} /> : view === "Model" && books ? (
        <div className="deskview"><Uses w={w} plan={plan} putIn={putIn} />
          <div className="seg"><span>Case</span>{endings(end!).map(([name, r]) => <button key={name} aria-pressed={same(pick, r)} onClick={() => setPick(r)}>{name === "all" ? "Base: no surprises" : name}</button>)}{pick && <span>the average of {count(books.n)} futures, so every column still adds up</span>}</div>
          <Schedule books={books} w={w} plan={plan} putIn={putIn} start={Number(day.slice(0, 4))} of={pick ? "average of the futures picked" : "base case"} /></div>
      ) : (
        <div className="two side lbo">
          <section className="col">
            <Futures e={e} play={play} pick={pick} onPick={setPick} target={target} start={Number(day.slice(0, 4))} />
            <div className="seg"><span>pick endings: drag up or down the chart, or</span>
              {endings(end!).map(([name, r]) => <button key={name} aria-pressed={same(pick, r)} onClick={() => setPick(r)}>{name}</button>)}</div>
          </section>
          <section className="col">
            {most > 0 && <><div className="seg"><button aria-pressed={!risk} onClick={() => setRisk(false)}>Median IRR</button><button aria-pressed={risk} onClick={() => setRisk(true)}>P(shortfall)</button><span>click to try a deal{extra ? ` · ${count(COLS * ROWS)} deals in ${extra.ms.toFixed(0)} ms` : ""}</span></div>
              {extra?.middle.length ? <Surface fmt={(q) => (risk ? pct(q) : times(q))} cols={COLS} rows={ROWS} v={risk ? extra.short : extra.middle} color={colour} x={xt} y={yt} title={risk ? "Premium by first lien leverage · brighter: more often short" : "Premium by first lien leverage · blue: earns, orange: loses"} here={{ c: (plan.senior / most) * (COLS - 1) + 0.5, r: plan.bid * (ROWS - 1) + 0.5 }} path={risk ? undefined : path}
                tip={(k, r) => { const m = extra.middle[r * COLS + k]; return Number.isNaN(m) ? ["No buyer's money left in it"] : [`Pay ${signedPct(bids(r), 0)}, borrow ${times(turns(k))}`, `middle ${times(m, 2)}, ${signedPct(yearly(m, n))} a year`, `${pct(extra.short[r * COLS + k])} run short of cash`]; }}
                onPick={(k, r) => go({ bid: Math.round(bids(r) * 100) / 100, senior: Math.round(turns(k) * 10) / 10 })} label="Middle yearly return for every price and loan size" /> : <div className="empty">Trying every deal…</div>}</>}
            <div className="tabs lbotabs" role="tablist">{SHOW.map((s, i) => <button key={s} role="tab" aria-selected={show === i} onClick={() => setShow(i)}>{s}</button>)}</div>
            <div className="lboy">{show === 0 ? <Reasons why={why!} pick={pick} n={n} m0={f.m} /> : show === 1 ? <Bridge b={play.bridge} u={u} putIn={putIn} n={n} /> : extra ? <Levers lean={extra.lean} mid={mid} n={n} price={t[In.PRICE]} turn={turn} loan={plan.senior} /> : null}</div>
          </section>
        </div>)}
      </Bench>
      <p className="foot">{industry(c.sic)}, priced like {SECTOR[sector(c.sic)].toLowerCase()} · EBITDA {money(f.earns)} before {money(f.sbc)} of stock pay · sales {money(f.revenue)} · old debt {money(f.debt)}, cash {money(f.cash)} · accounts to {f.asOf}, public {f.filed} · base rate path {forwards(w.curve).slice(0, n).map((v) => pct(v, 1)).join(", ")}</p>
    </>
  );
}
const endings = (y: Play["years"][number]): [string, [number, number] | null][] => [["all", null], ["losses", [0, 0.99999]], ["worst tenth", [0, y.q[1]]], ["best tenth", [y.q[5], Infinity]]];
const same = (a: [number, number] | null, b: [number, number] | null) => a?.[0] === b?.[0] && a?.[1] === b?.[1];
const points = (v: number) => `${v < 0 ? "−" : "+"}${Math.abs(v * 100).toFixed(1)} pts`;

/** What the picked futures have in common, against all of them. */
function Reasons({ why, pick, n, m0 }: { why: ReturnType<Engine["why"]>; pick: [number, number] | null; n: number; m0: number }) {
  const g = (v: number) => signedPct(Math.exp(v) - 1, 0);
  const rows: [string, { here: number; all: number; sd: number }, (v: number) => string][] = [[`Sales after ${n} years`, why.sales, g], ["Margin that year", why.margin, (v) => pct(v, 1)], ["Price of each dollar of sales", why.level, g], ["Interest rates against the curve", why.base, points]];
  const of = why.n / PATHS;
  return (
    <>
      <p className="say">{pick ? <><b>{pct(of, of < 0.1 ? 1 : 0)} of futures end there.</b> What sets them apart from the rest:</> : <><b>{pct(of)} of futures lose money.</b> What sets them apart. Drag on the chart to ask about other endings.</>}</p>
      {rows.map(([name, v, fmt]) => { const z = v.sd > 0 ? (v.here - v.all) / v.sd : 0; return (
        <div className="reason" key={name}><span>{name}</span><i><em style={z >= 0 ? { left: "50%", width: `${Math.min(50, z * 25)}%` } : { right: "50%", width: `${Math.min(50, -z * 25)}%` }} className={z < 0 ? "less" : ""} /></i><b>{fmt(v.here)}</b><small>{`usually ${fmt(v.all)}`}</small></div>); })}
      <p className="foot">The bar is how unusual that is. {pct(why.short)} of these ran short of cash. The margin today is {pct(m0, 1)}.</p>
    </>
  );
}
/** The middle outcome taken apart, from what the company is worth today to what the owner is left with. */
function Bridge({ b, u, putIn, n }: { b: { sales: number; margin: number; level: number; debt: number; beyond: number }; u: number; putIn: number; n: number }) {
  const sold = 1 + b.sales + b.margin + b.level, left = sold - b.debt + b.beyond, steps: [string, number, number, boolean][] = [["Worth on the market today", 0, 1, true], ["Sales change", 1, 1 + b.sales, false], ["Margins change", 1 + b.sales, 1 + b.sales + b.margin, false], ["Price level changes", 1 + b.sales + b.margin, sold, false], [`Sold for, year ${n}`, 0, sold, true], ["Loans still owed", sold, sold - b.debt, false], ["Left for the buyer", 0, left, true]];
  const all = steps.flatMap((s) => [s[1], s[2]]), lo = Math.min(0, ...all), hi = Math.max(...all), X = (v: number) => ((v - lo) / (hi - lo)) * 100;
  return (
    <>
      <p className="say"><b>The futures around the middle, averaged.</b> The buyer put in {money(putIn)} and is left with {money(left * u)}.</p>
      {steps.map(([name, from, to, whole]) => <div className="reason" key={name}><span>{name}</span><i><em style={{ left: `${X(Math.min(from, to))}%`, width: `${Math.max(0.4, X(Math.max(from, to)) - X(Math.min(from, to)))}%` }} className={whole ? "whole" : to < from ? "loss" : ""} /></i><b>{whole ? money(to * u) : `${to < from ? "−" : "+"}${money(Math.abs(to - from) * u)}`}</b></div>)}
    </>
  );
}
/** What one small change does to the middle yearly return: exact slopes, from one backward pass through the simulation. */
function Levers({ lean, mid, n, price, turn, loan }: { lean: Float64Array; mid: number; n: number; price: number; turn: number; loan: number }) {
  const rows = ([["Pay 5% more for the shares", In.PRICE, 0.05 * price], ["Borrow one more year of EBITDA", In.SENIOR, turn > 0 ? turn : 0], ["Sales grow 1 point faster a year", In.GROWTH, 0.01], ["Margins 1 point higher", In.MARGIN, 0.01], ["Interest rates 1 point higher", In.BASE, loan ? 0.01 : 0], ["Loan 1 point dearer", In.SPREAD, loan ? 0.01 : 0], ["Sell 5% above the market", In.EXIT, Math.log(1.05)], ["Spend 1 point of sales more on equipment", In.CAPEX, 0.01], ["Tax rate 5 points higher", In.TAX, 0.05]] as [string, In, number][])
    .filter((r) => r[2]).map(([name, k, by]) => ({ name, d: yearly(mid + lean[k] * by, n) - yearly(mid, n) })).sort((a, b) => Math.abs(b.d) - Math.abs(a.d)), top = Math.max(...rows.map((r) => Math.abs(r.d)), 1e-6);
  return (
    <>
      <p className="say"><b>What one change does to the middle return, in points a year.</b> Everything else stays put.</p>
      {rows.map((r) => <div className="reason" key={r.name}><span>{r.name}</span><i><em style={r.d >= 0 ? { left: "50%", width: `${(r.d / top) * 50}%` } : { right: "50%", width: `${(-r.d / top) * 50}%` }} className={r.d < 0 ? "loss" : ""} /></i><b>{Math.abs(r.d) < 5e-4 ? "0" : points(r.d)}</b></div>)}
    </>
  );
}
