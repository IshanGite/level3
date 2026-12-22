// DEAL: who gets what, worked out from the wording of a company's contracts.
// The clock picks the contract: the newest one public by that day, never a later one.
import { useEffect, useMemo, useState, type ReactNode } from "react";
import type { Cmd } from "../commands";
import { useScreen } from "../state";
import { Payoff } from "../charts/Payoff";
import { ask, type Bid, type ClausePrice, type Deal, type Move, type Verdict } from "../waterfall/engine";
import { count, edgar, longDate, money, num, pct, sharePrice, signedPct, str, SERIES, STATUS } from "../format";

type Entry = {
  asset: string; name: string; cik: number; start: number;
  contracts: { known: string; file: string; form: string }[];
  ended?: { day: string; known: string; why: string };
  filed?: { known: string; price: number; on: string; accession: string; rows: { name: string; classes: string[]; count: number; within: number }[]; note: string };
  buyout: { revenue: number; source: string };
};
const TABS = ["PAYOUT", "SENTENCES", "MARKS", "BUYOUT", "CONTRACT"] as const;
type Tab = (typeof TABS)[number];
const CLAUSE: Record<string, string> = {
  pays: "gets its money back first", accrues: "its claim grows every year", "at-least": "gets a minimum multiple", protected: "gets extra shares if new ones sell cheaper",
  ratchet: "promised a minimum value at an IPO", participates: "gets its money back and a share of the rest",
};
const TERM: Record<string, string> = { pays: "Money-back amount", accrues: "Yearly growth rate", converts: "Conversion price", ratchet: "IPO promise rate", strike: "Exercise price" };
const signedMoney = (v: number) => (Math.abs(v) < 500 ? "–" : `${v > 0 ? "+" : ""}${money(v)}`);

let index: Promise<Entry[]> | null = null;
const file = (name: string) => fetch(new URL(`data/deals/${name}`, document.baseURI)).then((r) => { if (!r.ok) throw new Error(`${name}: ${r.status}`); return r; });
export const loadIndex = (): Promise<Entry[]> => (index ??= file("index.json").then((r) => r.json()));

/** Rerun when anything in `key` changes, keep the last good answer meanwhile, ignore late replies. */
function useAnswer<T>(key: string, get: (() => Promise<T>) | null): { data: T | null; error: string } {
  const [s, setS] = useState<{ data: T | null; error: string }>({ data: null, error: "" });
  useEffect(() => {
    if (!get) return;
    let on = true;
    const t = setTimeout(() => get().then((data) => on && setS({ data, error: "" }), (e) => on && setS((o) => ({ data: o.data, error: e instanceof Error ? e.message : String(e) }))), 0);
    return () => { on = false; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return s;
}

type Props = { day: string; setMeta: (m: string) => void; self: (cmd: string) => void; cmd: Extract<Cmd, { verb: "DEAL" }> };

export function DealScreen({ day, setMeta, self, cmd }: Props) {
  const idx = useAnswer<Entry[]>("index", loadIndex);
  const q = cmd.query.toLowerCase().replace(/^share:/, "");
  // A company is findable only once its first contract is public.
  const open = (idx.data ?? []).filter((e) => e.contracts[0].known <= day);
  const entry = open.find((e) => e.name.toLowerCase().startsWith(q));
  if (!idx.data) return <div className="empty">{idx.error || "Loading…"}</div>;
  if (!entry) return <div className="empty">No contracts for <b>{cmd.query}</b> are on file by {longDate(day)}.<br />{open.length ? <>Try DEAL {open[0].name.toLowerCase()}.</> : "Move the clock later."}</div>;
  return <DealView entry={entry} day={day} setMeta={setMeta} self={self} at={cmd.at} />;
}

function DealView({ entry, day, setMeta, self, at }: { entry: Entry; day: string; setMeta: Props["setMeta"]; self: Props["self"]; at: number | null }) {
  const contract = entry.contracts.filter((c) => c.known <= day).pop()!;
  const ended = entry.ended && entry.ended.known <= day && entry.ended.day <= day ? entry.ended : null;
  const on = ended ? ended.day : day;                       // rights stop accruing when they stop existing
  const filed = entry.filed && entry.filed.known <= day ? entry.filed : null;
  const original = useAnswer(contract.file, () => file(contract.file).then((r) => r.text()));
  const [draft, setDraft] = useState<{ file: string; text: string } | null>(null);
  const text = draft?.file === contract.file ? draft.text : original.data;
  const edited = text != null && original.data != null && text !== original.data;
  const [value, setValue] = useState(at ?? entry.start);
  useEffect(() => { if (at) setValue(at); }, [at]);
  const [tab, setTab] = useState<Tab>("PAYOUT");
  const [exit, setExit] = useState<"sale" | "ipo">("sale");
  const [cls, setCls] = useState<string | null>(null);
  const [sigma, setSigma] = useState(60);
  const [ipo, setIpo] = useState(50);
  const model = { day: on, value, sigma: sigma / 100, ipo: ipo / 100, years: 1 };
  const max = Math.max(1.5e10, value);
  const deal = useAnswer<Deal>(text ? `${text}|${JSON.stringify(model)}|${max}` : "", text ? () => ask("deal", { ...model, to: max }, text) : null);
  const d = deal.data;
  const save = (v = value) => self(`DEAL ${entry.name.toLowerCase()} AT ${(v / 1e6).toFixed(0)}M`);
  const go = (v: number) => { setValue(v); save(v); };
  useEffect(() => setMeta(d ? `${d.classes.length} classes${edited ? " · contract edited" : ""}` : "…"), [setMeta, d, edited]);
  const url = edgar(entry.cik, d?.accession);

  return (
    <>
      <div className="note">
        <b>{entry.name}</b>, from its {contract.form} filed {longDate(contract.known)}{url && <> (<a href={url} target="_blank" rel="noreferrer">open filing ↗</a>)</>}.
        {ended && <> These rights ended on {longDate(ended.day)}, when {ended.why}; figures are as of that day.</>}
        {edited && <b style={{ color: STATUS.warning }}> ● You have edited the contract.</b>}
      </div>
      <div className="tabs" role="tablist">
        {TABS.map((t) => <button key={t} role="tab" aria-selected={t === tab} onClick={() => setTab(t)}>{t}</button>)}
        <label className="val">Company worth <output>{money(value)}</output>
          <input type="range" min={5e7} max={max} step={1e7} value={value} aria-label="Company value"
            onChange={(e) => setValue(Number(e.target.value))} onPointerUp={() => save()} onKeyUp={() => save()} />
        </label>
      </div>
      {deal.error && tab !== "CONTRACT" ? <div className="note" style={{ color: STATUS.warning }}>▲ {deal.error}</div> : null}
      {!d || !text ? (tab === "CONTRACT" && text ? null : <div className="empty">{original.error || deal.error || "Reading the contract…"}</div>) : (
        <div className="deal">
          {tab === "PAYOUT" && <Payout {...{ d, text, model, exit, setExit, value, setValue, go, cls, setCls }} />}
          {tab === "SENTENCES" && <Sentences {...{ d, text, model, sigma, setSigma, ipo, setIpo }} />}
          {tab === "MARKS" && <Marks {...{ d, text, day, entry, sigma, ipo }} />}
          {tab === "BUYOUT" && <Buyout {...{ d, text, on, entry, go }} />}
          {tab === "CONTRACT" && <Contract {...{ text, error: deal.error, edited, filed, d, go, reset: () => setDraft(null), change: (t: string) => setDraft({ file: contract.file, text: t }) }} />}
        </div>
      )}
      {tab === "CONTRACT" && !d && text && <div className="deal"><textarea value={text} onChange={(e) => setDraft({ file: contract.file, text: e.target.value })} /></div>}
    </>
  );
}

type Model = { day: string; value: number; sigma: number; ipo: number; years: number };

function Payout({ d, text, model, exit, setExit, value, setValue, go, cls, setCls }: {
  d: Deal; text: string; model: Model; exit: "sale" | "ipo"; setExit: (e: "sale" | "ipo") => void; value: number;
  setValue: (v: number) => void; go: (v: number) => void; cls: string | null; setCls: (c: string | null) => void;
}) {
  // Colour follows the class: common first, then the convertible classes with the largest claims.
  const shown = useMemo(() => {
    const pref = d.classes.map((c, i) => ({ c, i })).filter((x) => x.c.converts != null).sort((a, b) => b.c.owed - a.c.owed).slice(0, 4).sort((a, b) => a.i - b.i);
    const common = d.classes.findIndex((c) => c.kind === "Common");
    return [{ c: d.classes[common], i: common }, ...pref];
  }, [d]);
  const curve = exit === "sale" ? d.saleCurve : d.ipoCurve;
  const lines = shown.map((x, k) => ({ label: x.c.name, color: SERIES[k], ys: curve.map((row) => row[x.i]) }));
  const pick = cls == null ? -1 : d.classes.findIndex((c) => c.name === cls);
  const diff = d.classes.map((c) => (c.sale - c.ipo) * c.count);
  const winner = diff.reduce((a, v, i) => (v > diff[a] ? i : a), 0), loser = diff.reduce((a, v, i) => (v < diff[a] ? i : a), 0);
  return (
    <>
      <div className="seg">
        <button aria-pressed={exit === "sale"} onClick={() => setExit("sale")}>If it is sold</button>
        <button aria-pressed={exit === "ipo"} onClick={() => setExit("ipo")}>If it lists</button>
        <span>A common share gets <b>{sharePrice(exit === "sale" ? d.salePrice : d.ipoPrice)}</b>. Drag on the chart to change the company's value.</span>
      </div>
      <Payoff xs={d.xs} lines={lines} value={value} onValue={setValue} onDone={go} />
      <div className="legend">{lines.map((l) => <span key={l.label}><i style={{ background: l.color }} />{l.label}</span>)}</div>
      {!d.solvent && <div className="say" style={{ color: STATUS.critical }}>▲ Not enough to cover everyone who must be paid first. Common stock gets nothing in a sale.</div>}
      {diff[winner] > 1e6 && (
        <div className="say">At {money(value)}, <b>{d.classes[winner].name}</b> is {money(diff[winner])} better off in a sale; <b>{d.classes[loser].name}</b> is {money(-diff[loser])} better off in an IPO. Same company, same price, opposite votes.</div>
      )}
      <table className="dt">
        <thead><tr><th>Class</th><th>Shares</th><th>Sale, each</th><th>IPO, each</th><th>Sale minus IPO</th><th title="Average over many possible values a year from now">Worth now, each</th></tr></thead>
        <tbody>
          {d.classes.map((c, i) => (
            <tr key={c.name} className={i === pick ? "on" : ""} tabIndex={0} onClick={() => setCls(i === pick ? null : c.name)} onKeyDown={(e) => { if (e.key === "Enter") setCls(i === pick ? null : c.name); }}>
              <td>{c.name}</td><td>{c.kind === "Debt" ? "–" : count(c.count)}</td>
              <td>{c.kind === "Debt" ? money(c.sale) : sharePrice(c.sale)}</td><td>{c.kind === "Debt" ? money(c.ipo) : sharePrice(c.ipo)}</td>
              <td>{signedMoney(diff[i])}</td><td>{c.kind === "Debt" ? money(c.now) : sharePrice(c.now)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {pick >= 0 && <Moves d={d} text={text} model={model} pick={pick} />}
      <div className="say dim">Select a class to see its source and what moves it. The IPO column counts new shares at the offer price and ignores the underwriters' fee as a cost to holders.</div>
    </>
  );
}

function Moves({ d, text, model, pick }: { d: Deal; text: string; model: Model; pick: number }) {
  const r = useAnswer<{ moves: Move[] }>(`${text}|${JSON.stringify(model)}|${pick}`, () => ask("moves", { ...model, class: pick }, text));
  const c = d.classes[pick];
  return (
    <div className="box">
      <h4>{c.name.toUpperCase()}</h4>
      <p>{c.owed > 0 ? <>Must be paid {c.kind === "Debt" ? money(c.owed) : `${sharePrice(c.owed)} a share`} before classes behind it. </> : null}
        {c.converts != null ? <>Each share converts into {c.converts.toFixed(4)} common shares. </> : null}Source: {c.source}.</p>
      <p>If one written number were 1% higher, a share worth {sharePrice(c.now)} today would change by:</p>
      <table className="dt small"><tbody>
        {(r.data?.moves ?? []).filter((m) => Math.abs(m.per1pct) >= 0.0005).slice(0, 6).map((m) => (
          <tr key={`${m.class}${m.term}`}><td>{d.classes[m.class].name}: {TERM[m.term].toLowerCase()} ({m.at < 1 && (m.term === "accrues" || m.term === "ratchet") ? pct(m.at) : m.class === 0 ? money(m.at) : `$${m.at}`})</td>
            <td>{m.per1pct > 0 ? "+" : "−"}${Math.abs(m.per1pct).toFixed(3)}</td></tr>
        ))}
      </tbody></table>
      {r.error && <p style={{ color: STATUS.warning }}>▲ {r.error}</p>}
    </div>
  );
}

function Slide({ label, value, set, min, max, step = 1, suffix = "%" }: { label: string; value: number; set: (v: number) => void; min: number; max: number; step?: number; suffix?: string }) {
  return <label className="sl"><span>{label}</span><input type="range" {...{ min, max, step, value }} onChange={(e) => set(Number(e.target.value))} /><output>{value}{suffix}</output></label>;
}

function Sentences({ d, text, model, sigma, setSigma, ipo, setIpo }: { d: Deal; text: string; model: Model; sigma: number; setSigma: (v: number) => void; ipo: number; setIpo: (v: number) => void }) {
  const r = useAnswer<{ clauses: ClausePrice[] }>(`${text}|${JSON.stringify(model)}`, () => ask("clauses", model, text));
  const rows = (r.data?.clauses ?? []).filter((c) => d.classes[c.class]).map((c) => ({ ...c, own: c.gain[c.class], payer: c.gain.reduce((a, v, i) => (v < c.gain[a] ? i : a), 0) }))
    .filter((c) => Math.abs(c.own) >= 1e4).sort((a, b) => Math.abs(b.own) - Math.abs(a.own)).slice(0, 14);
  const top = Math.max(1, ...rows.map((x) => Math.abs(x.own)));
  return (
    <>
      <div className="say">Each sentence is deleted in turn while the company stays worth <b>{money(model.value)}</b>. The difference is what those words are worth, and who pays for them.</div>
      <div className="sliders">
        <Slide label="Yearly uncertainty" value={sigma} set={setSigma} min={10} max={150} />
        <Slide label="Chance the exit is an IPO" value={ipo} set={setIpo} min={0} max={100} />
      </div>
      <table className="dt">
        <thead><tr><th>Sentence</th><th>Worth to its owner</th><th>Pays most</th></tr></thead>
        <tbody>{rows.map((x) => (
          <tr key={`${x.class}${x.clause}`}>
            <td><b>{d.classes[x.class].name}</b> {CLAUSE[x.clause] ?? x.clause}<i className="bar" style={{ width: `${(Math.abs(x.own) / top) * 100}%` }} /></td>
            <td>{signedMoney(x.own)}</td><td>{d.classes[x.payer].name} {signedMoney(x.gain[x.payer])}</td>
          </tr>))}</tbody>
      </table>
      {r.error && <div className="say" style={{ color: STATUS.warning }}>▲ {r.error}</div>}
      <div className="say dim">Uncertainty and the IPO chance are assumptions you control, not figures from the filing. The exit is one year away.</div>
    </>
  );
}

/** "SERVICETITAN INC SR A 1 CVT PF" -> "Series A-1". Null when the filer's label does not say. */
export function classOf(label: string): string | null {
  const m = /\b(?:ser\.?|sr\.?|series)\s+([a-h])(?:[\s-]?(\d))?\b/i.exec(label);
  return m ? `Series ${m[1].toUpperCase()}${m[2] ? `-${m[2]}` : ""}` : null;
}

function Marks({ d, text, day, entry, sigma, ipo }: { d: Deal; text: string; day: string; entry: Entry; sigma: number; ipo: number }) {
  const res = useScreen("dealmarks", ["share"], { day, asset: entry.asset });
  const funds = useMemo(() => {
    const by = new Map<string, { name: string; asOf: string; known: string; cik: unknown; accession: unknown; marks: Map<number, { value: number; shares: number }>; unread: number }>();
    for (const r of res?.frame?.rows() ?? []) {
      const id = `${str(r.holder)}|${str(r.as_of)}`;
      if ([...by.keys()].some((k) => k.startsWith(`${str(r.holder)}|`) && k !== id)) continue;      // newest report only
      const f = by.get(id) ?? { name: str(r.holder_name), asOf: str(r.as_of), known: str(r.known_since), cik: r.cik, accession: r.accession, marks: new Map(), unread: 0 };
      const name = classOf(str(r.detail)) ?? classOf(str(r.asset));
      const i = name ? d.classes.findIndex((c) => c.name === name) : -1;
      if (i >= 0) f.marks.set(i, { value: num(r.value)!, shares: num(r.weight) ?? 0 }); else f.unread++;
      by.set(id, f);
    }
    return [...by.values()].filter((f) => f.marks.size > 0);
  }, [res, d]);
  if (!res?.frame) return <div className="empty">{res?.error ?? "Loading…"}</div>;
  if (!funds.length) return <div className="empty">No fund had published a value naming one of these classes by {longDate(day)}.</div>;
  return (
    <>
      <div className="say">Funds must publish what they think each class is worth. Here each fund's values are tested against the contract: could they <b>all</b> be right at once?</div>
      {funds.map((f) => <Fund key={f.name} {...{ f, d, text, sigma, ipo }} />)}
    </>
  );
}

function Fund({ f, d, text, sigma, ipo }: { f: { name: string; asOf: string; known: string; cik: unknown; accession: unknown; marks: Map<number, { value: number; shares: number }>; unread: number }; d: Deal; text: string; sigma: number; ipo: number }) {
  const list = [...f.marks].sort((a, b) => a[0] - b[0]);
  const p = { day: f.asOf, sigma: sigma / 100, ipo: ipo / 100, years: 1, marks: list.map(([i, m]) => `${i}=${m.value}`).join(",") };
  const r = useAnswer<Verdict>(`${text}|${JSON.stringify(p)}`, () => ask("marks", p, text));
  const v = r.data?.proof.length === list.length ? r.data : null;
  const url = edgar(f.cik, f.accession);
  // Scale the proof to 1,000 of its largest leg so it reads as a trade.
  const unit = v && v.gap > 0 ? 1000 / Math.max(...v.proof.map(Math.abs)) : 0;
  const legs = v ? v.proof.map((q, k) => ({ q: q * unit, name: d.classes[list[k][0]].name })).filter((x) => Math.abs(x.q) > 0.05) : [];
  const say = (sign: number) => legs.filter((x) => x.q * sign > 0).map((x) => `${count(Math.round(Math.abs(x.q) * 10) / 10)} ${x.name}`).join(" and ");
  const held = list.reduce((a, [, m]) => a + m.value * m.shares, 0);
  return (
    <div className="box">
      <h4>{f.name}</h4>
      <p>Values at {longDate(f.asOf)}, public since {longDate(f.known)}. Holds {money(held)} of these classes. {url && <a href={url} target="_blank" rel="noreferrer">Open filing ↗</a>}</p>
      {v ? (v.gap === 0
        ? <p><b style={{ color: STATUS.good }}>✓ Possible.</b> {list.length === 1 ? "One value alone cannot contradict itself." : "Some set of futures supports all of these values together."}</p>
        : <>
          <p><b style={{ color: STATUS.warning }}>● These values cannot all be right.</b> Take {say(1)}, and give up {say(-1)}. At the fund's own values you are <b>paid {money(-v.cost * unit)}</b> to do it. Yet in all {count(v.endings)} endings checked it never loses{v.worst * unit > 0.01 ? ` and pays at least ${money(v.worst * unit)}` : ""}.</p>
          <p className="dim">This is a warning, not a trade: these are opinions, and the shares cannot be freely bought. The gap also disappears if the fund quotes prices per common share after conversion, which its filing does not say.</p>
        </>) : <p>{r.error || "Checking…"}</p>}
      <table className="dt small">
        <thead><tr><th>Class</th><th>Fund says</th><th>Nearest possible</th><th title="Under your uncertainty and IPO assumptions">Company value this implies</th></tr></thead>
        <tbody>{list.map(([i, m], k) => <tr key={i}><td>{d.classes[i].name}</td><td>{sharePrice(m.value)}</td><td>{v ? (v.gap === 0 ? sharePrice(m.value) : sharePrice(v.nearest[k])) : "…"}</td><td>{v ? money(v.implied[k]) : "…"}</td></tr>)}</tbody>
      </table>
      {f.unread > 0 && <p className="dim">{f.unread} more holding{f.unread > 1 ? "s" : ""} left out: the filing does not name the class.</p>}
    </div>
  );
}

function Buyout({ d, text, on, entry, go }: { d: Deal; text: string; on: string; entry: Entry; go: (v: number) => void }) {
  const [a, setA] = useState({ growth: 20, exitMargin: 25, multiple: 20, target: 20, leverage: 1, interest: 10, hold: 5 });
  const set = (k: keyof typeof a) => (v: number) => setA({ ...a, [k]: v });
  // Debt is set against sales: a company with no profit yet has no profit multiple to borrow against.
  const p = {
    revenue: entry.buyout.revenue, growth: a.growth / 100, margin_now: 0.05, margin_exit: a.exitMargin / 100, multiple: a.multiple, target: a.target / 100,
    leverage: a.leverage / 0.05, interest: a.interest / 100, hold: a.hold, tax: 0.25, capex: 0.03, fees: 0.02,
  };
  const r = useAnswer<Bid>(JSON.stringify(p), () => ask("bid", p));
  const b = r.data;
  const s = useAnswer<Deal>(b && b.price > 0 ? `${text}|${on}|${b.price}` : "", b && b.price > 0 ? () => ask("deal", { day: on, value: b.price, futures: 64 }, text) : null);
  const x = s.data;
  const under = x ? x.classes.filter((c) => c.converts != null && c.sale <= c.owed * (1 + 1e-9)) : [];
  const worst = b ? Math.max(...b.years.map((y) => y.debt)) : 0;
  return (
    <>
      <div className="say">The most a buyout fund could pay and still earn its target, then who at {d.company} would accept it. Every slider is <b>your assumption</b>; only the starting revenue ({money(entry.buyout.revenue)}) is from the filing.</div>
      <div className="sliders">
        <Slide label="Sales growth a year" value={a.growth} set={set("growth")} min={0} max={50} />
        <Slide label="Profit margin at exit" value={a.exitMargin} set={set("exitMargin")} min={5} max={50} />
        <Slide label="Sold for, × yearly profit" value={a.multiple} set={set("multiple")} min={5} max={40} suffix="×" />
        <Slide label="Return the fund wants" value={a.target} set={set("target")} min={5} max={40} />
        <Slide label="Borrowed, × yearly sales" value={a.leverage} set={set("leverage")} min={0} max={3} step={0.1} suffix="×" />
        <Slide label="Interest rate" value={a.interest} set={set("interest")} min={3} max={16} />
        <Slide label="Years held" value={a.hold} set={set("hold")} min={2} max={10} suffix="" />
      </div>
      {b && (
        <div className="box">
          <h4>HIGHEST BID {money(b.price)}</h4>
          <p>{money(b.debt)} borrowed plus {money(b.equity)} of the fund's money, which becomes {money(b.exitEquity)} after {a.hold} years. Debt peaks at {money(Math.max(worst, b.debt))}{b.years.some((y) => y.cash < 0) && b.debt > 0 ? <b style={{ color: STATUS.warning }}>. ● In some years cash does not cover interest, so the plan needs to borrow more</b> : null}.</p>
          {x && <p>At that price a common share gets <b>{sharePrice(x.salePrice)}</b>. {under.length ? <>{under.map((c) => c.name).join(", ")} would take {under.length > 1 ? "their" : "its"} money back instead of converting.</> : "Every convertible class would convert."}</p>}
          <button className="btn" disabled={b.price < 5e7} onClick={() => go(b.price)}>Use this price</button>
        </div>
      )}
      {b && <table className="dt small"><thead><tr><th>Year</th><th>Sales</th><th>Profit (EBITDA)</th><th>Interest</th><th>Tax</th><th>Cash left</th><th>Debt</th></tr></thead>
        <tbody>{b.years.map((y, i) => <tr key={i}><td>{i + 1}</td><td>{money(y.revenue)}</td><td>{money(y.ebitda)}</td><td>{money(y.interest)}</td><td>{money(y.tax)}</td><td>{money(y.cash)}</td><td>{y.debt < 0 ? `${money(-y.debt)} cash` : money(y.debt)}</td></tr>)}</tbody></table>}
      {(r.error || s.error) && <div className="say" style={{ color: STATUS.warning }}>▲ {r.error || s.error}</div>}
      <div className="say dim">Also assumed: 5% margin today, 25% tax, 3% of sales spent on equipment, 2% fees.</div>
    </>
  );
}

function Contract({ text, error, edited, filed, d, go, change, reset }: { text: string; error: string; edited: boolean; filed: Entry["filed"] | null; d: Deal; go: (v: number) => void; change: (t: string) => void; reset: () => void }) {
  const l = useAnswer<{ value: number; shares: (number | null)[] }>(filed ? text : "", filed ? () => ask("listing", { price: filed.price, on: filed.on }, text) : null);
  let status: ReactNode = <span style={{ color: STATUS.good }}>✓ Reads cleanly</span>;
  if (error) status = <span style={{ color: STATUS.warning }}>▲ {error}</span>;
  return (
    <>
      <div className="say">The company's rights in a small language the engine reads. Change any number and every tab recalculates. Text after | says where the figure comes from.</div>
      <textarea value={text} spellCheck={false} aria-label="Contract" onChange={(e) => change(e.target.value)} />
      <div className="actions">{status}{edited && <button className="btn" onClick={reset}>Restore the filing</button>}</div>
      {filed && l.data && (
        <div className="box">
          <h4>CHECKED AGAINST THE PROSPECTUS</h4>
          <p>At the {`$${filed.price}`} IPO price, how many common shares does the preferred stock become? The company published its answer; this is the engine's, worked out from the contract. {filed.note}</p>
          <table className="dt small"><thead><tr><th>Class</th><th>Company says</th><th>Engine says</th><th></th></tr></thead>
            <tbody>{filed.rows.map((row) => {
              const each = row.classes.map((name) => l.data!.shares[d.classes.findIndex((c) => c.name === name)]);
              const got = each.every((x) => x != null) ? each.reduce<number>((t, x) => t + x!, 0) : null, want = row.count;
              const ok = got != null && Math.abs(got - want) <= row.within;
              return <tr key={row.name}><td>{row.name}</td><td>{count(want)}</td><td>{got == null ? "–" : count(Math.round(got))}</td><td style={{ color: ok ? STATUS.good : STATUS.warning }}>{ok ? (row.within <= 1 ? "✓ match" : `✓ within ${count(row.within)}`) : got == null ? "" : `● ${signedPct(got / want - 1, 2)}`}</td></tr>;
            })}</tbody></table>
          <button className="btn" onClick={() => go(l.data!.value)}>Show the payout at ${filed.price}</button>
        </div>
      )}
    </>
  );
}
