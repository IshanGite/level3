// FA: a company's accounts as filed. Every figure opens the filing it came from, and one that was later changed says so.
import { useEffect, useMemo, useState } from "react";
import { took, useScreen } from "../state";
import { Note } from "../Note";
import { Proof, type ProofSpec } from "../Proof";
import { Plot } from "../viz/Plot";
import { ms } from "../viz/canvas";
import { shard } from "./companies";
import { quarter, type Fig } from "./quarter";
import { Wait, type FirmProps } from "./parts";
import { daysBetween, longDate, money, pct, SERIES, sharePrice, signedPct, str } from "../format";
import type { Row } from "../db";

const FLOW: [string, string][] = [["revenue", "Sales"], ["cogs", "Cost of sales"], ["gross", "Gross profit"], ["rd", "Research and development"], ["sga", "Selling and admin"], ["ebit", "Operating income"], ["interest", "Interest"], ["pretax", "Profit before tax"], ["tax", "Tax"], ["net", "Net profit"], ["diluted", "Diluted shares"]];
const CASH: [string, string][] = [["cfo", "Cash from operations"], ["capex", "Capital spending"], ["da", "Depreciation and amortization"], ["dep", "Depreciation"], ["amort", "Amortization of intangibles"], ["sbc", "Stock pay"], ["buyback", "Buybacks"], ["dividends", "Dividends"]];
const STOCK: [string, string][] = [["cash", "Cash"], ["sti", "Short-term investments"], ["receivables", "Receivables"], ["inventory", "Inventory"], ["current_assets", "Current assets"], ["assets", "Total assets"], ["goodwill", "Goodwill"], ["current_liabs", "Current liabilities"], ["debt_now", "All debt due within a year"], ["debt_current", "Long-term debt due within a year"], ["debt_total", "Total debt"], ["debt_long", "Long-term debt"], ["liabs", "Total liabilities"], ["equity", "Equity"], ["shares", "Shares outstanding"]];
export function Fa({ day, setMeta, c }: FirmProps) {
  const res = useScreen("fa", [`facts-${shard(c.cik)}`], { day, cik: c.cik });
  const [yearly, setYearly] = useState(false), [line, setLine] = useState("revenue"), [proof, setProof] = useState<ProofSpec | null>(null);
  const book = useMemo(() => {
    const rows = res?.frame?.rows();
    if (!rows) return null;
    const at = new Map(rows.map((r) => [`${r.line}|${r.span}|${r.as_of}`, r]));
    const get = (l: string, s: string, e: string) => at.get(`${l}|${s}|${e}`);
    const spans = yearly ? ["12M"] : ["3M", "6M", "9M", "12M"], ends = new Set<string>();
    for (const r of rows) if (["revenue", "net", "cfo"].includes(str(r.line)) && spans.includes(str(r.span))) ends.add(str(r.as_of));
    const cols = [...ends].sort().filter((e, i, a) => i + 1 === a.length || daysBetween(e, a[i + 1]) > (yearly ? 300 : 60));
    const flow = (l: string, e: string): Fig | null => { if (!yearly) return quarter(get, l, e); const r = get(l, "12M", e); return r ? { v: Number(r.value), row: r } : null; };
    const point = (l: string, e: string): Fig | null => { const r = get(l, "AT", e); return r ? { v: Number(r.value), row: r } : null; };
    const make = (l: string, how: string, f: (e: string) => number | null) => ({ l, how, cells: cols.map((e): Fig | null => { const v = f(e); return v == null || !Number.isFinite(v) ? null : { v, row: null, made: how }; }) });
    const val = (l: string, e: string) => flow(l, e)?.v ?? null, share = (a: number | null, b: number | null) => (a != null && b != null && b > 0 ? a / b : null);
    const body = [
      { head: "Income", rows: FLOW.map(([k, name]) => ({ k, name, cells: cols.map((e) => flow(k, e)) })) },
      { head: "Ratios, worked out here", rows: [
        { k: "=growth", name: "Sales growth on a year", ...make("growth", "Sales ÷ sales of the same period a year before − 1", (e) => { const p = cols.find((x) => Math.abs(daysBetween(x, e) - 365) < 12); return p ? (share(val("revenue", e), val("revenue", p)) ?? NaN) - 1 : null; }) },
        { k: "=gm", name: "Gross margin", ...make("gm", "Gross profit ÷ sales", (e) => share(val("gross", e), val("revenue", e))) },
        { k: "=om", name: "Operating margin", ...make("om", "Operating income ÷ sales", (e) => share(val("ebit", e), val("revenue", e))) },
        { k: "=nm", name: "Net margin", ...make("nm", "Net profit ÷ sales", (e) => share(val("net", e), val("revenue", e))) },
        { k: "=tr", name: "Tax rate", ...make("tr", "Tax ÷ profit before tax", (e) => share(val("tax", e), val("pretax", e))) }] },
      { head: "Cash", rows: [...CASH.map(([k, name]) => ({ k, name, cells: cols.map((e) => flow(k, e)) })),
        { k: "fcf", name: "Free cash flow", ...make("fcf", "Cash from operations less capital spending", (e) => { const a = val("cfo", e); return a == null ? null : a - (val("capex", e) ?? 0); }) }] },
      { head: "Balance sheet", rows: STOCK.map(([k, name]) => ({ k, name, cells: cols.map((e) => point(k, e)) })) },
    ].map((g) => ({ ...g, rows: g.rows.filter((r) => r.cells.some(Boolean)) })).filter((g) => g.rows.length);
    return { cols, body, changed: rows.filter((r) => r.versions && moved(r)).length, rows: rows.length };
  }, [res?.frame, yearly]);
  useEffect(() => setMeta(res?.frame && book ? `${book.rows.toLocaleString("en-US")} figures · ${took(res.ms)}` : ""), [res, book, setMeta]);
  if (!book) return <Wait res={res} />;
  if (!book.cols.length) return <div className="empty"><b>{c.name}</b> had filed no accounts in a form a computer can read by {longDate(day)}.</div>;

  const show = book.cols.slice(yearly ? -8 : -12), skip = book.cols.length - show.length;
  const all = book.body.flatMap((g) => g.rows), sel = all.find((r) => r.k === line) ?? all[0];
  const fmt = (k: string) => (v: number) => (k[0] === "=" ? pct(v, 1) : ["shares", "diluted"].includes(k) ? money(v).replace("$", "") : money(v));
  const points = sel.cells.map((f, i) => ({ x: ms(book.cols[i]), y: f?.v ?? NaN }));
  const look = (name: string, k: string, f: Fig, end: string) => {
    if (!f.row) { setProof(null); return; }
    const r = f.row, was = moved(r);
    setProof({
      title: `${c.name} · ${name}, ${yearly ? "year" : "quarter"} to ${end}`,
      lines: [...(f.made ? [["Worked out from", f.made] as [string, string]] : []), ["As filed, latest", exact(r.value, k)], ...(was ? [["First filed", `${exact(r.first_value, k)} on ${str(r.first_filed)}`] as [string, string], ["Changed by", signedPct(Number(r.value) / Number(r.first_value) - 1, 2)] as [string, string]] : []), ["Filings that state it", String(r.versions)]],
      result: f.made ? ["Three months", exact(f.v, k)] : undefined,
      why: was ? "The company has since reported a different figure for this period. Set the clock before the later filing to see the first one." : undefined,
      cik: c.cik, accession: r.accession, filed: r.filed, form: r.form, asOf: r.as_of,
    });
  };
  return (
    <>
      <Note>
        <b>The accounts {c.name} had filed by {longDate(day)}.</b> Click a figure for its filing, a line's name to chart it. <b>▲ marks a figure the company later changed.</b>
        {" "}Figures in italics are worked out: companies file the year, not the last quarter, so the fourth quarter is the year less nine months. Lines follow the company's own tags, so one company's may cover a little more than another's.
      </Note>
      <div className="seg">
        <button aria-pressed={!yearly} onClick={() => setYearly(false)}>Quarters</button><button aria-pressed={yearly} onClick={() => setYearly(true)}>Years</button>
        <span>{book.changed ? <><b>{book.changed}</b> of {book.rows.toLocaleString("en-US")} figures were later changed</> : "No figure was later changed"}{skip > 0 && ` · ${skip} earlier ${yearly ? "years" : "quarters"} are in the chart`}</span>
      </div>
      <div className="cap"><Plot lines={[{ id: sel.k, label: sel.name, color: SERIES[0], x: points.map((p) => p.x), y: points.map((p) => p.y), area: true }]} time zero fmt={fmt(sel.k)} title={`${sel.name}, each ${yearly ? "year" : "quarter"}`} label={`${sel.name} through time`} /></div>
      <div className="scroll sheet"><table className="dt"><thead><tr><th>{yearly ? "Year to" : "Quarter to"}</th>{show.map((e) => <th key={e}>{e}</th>)}</tr></thead>
        {book.body.map((g) => <tbody key={g.head}><tr className="grp"><td colSpan={show.length + 1}>{g.head}</td></tr>
          {g.rows.map((r) => <tr key={r.k} className={r === sel ? "on" : ""}><td><button onClick={() => setLine(r.k)}>{r.name}</button></td>
            {r.cells.slice(-show.length).map((f, i) => <td key={i} className={f?.made ? "made" : ""}>{!f ? "–" : f.row
              ? <button title={f.made ?? "Open the filing"} onClick={() => look(r.name, r.k, f, show[i])}>{moved(f.row) && <i className="chg">▲</i>}{fmt(r.k)(f.v)}</button> : <span title={f.made}>{fmt(r.k)(f.v)}</span>}</td>)}</tr>)}</tbody>)}
      </table></div>
      {proof && <Proof p={proof} onClose={() => setProof(null)} />}
    </>
  );
}
const moved = (r: Row) => Number(r.first_value) !== 0 && Math.abs(Number(r.value) / Number(r.first_value) - 1) > 0.0005;
const exact = (v: unknown, k: string) => (Math.abs(Number(v)) < 1000 && !["shares", "diluted"].includes(k) ? sharePrice(v) : `${["shares", "diluted"].includes(k) ? "" : "$"}${Number(v).toLocaleString("en-US")}`);
