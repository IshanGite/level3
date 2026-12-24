// One listed company, seen nine ways. The strip at the top flips between them without losing the company.
import { useEffect, useMemo, useState } from "react";
import { FIRMS, type Cmd } from "../commands";
import { set, took, useScreen } from "../state";
import { Note } from "../Note";
import { Cell } from "../viz/Book";
import { before, Plot, type Dot } from "../viz/Plot";
import { iso, median, ms } from "../viz/canvas";
import { companyOf, findCompany, industry, shard, useCompanies } from "./companies";
import { Stock } from "./Stock";
import { Fa } from "./Fa";
import { Value } from "./Value";
import { Default, OptionView } from "./Risk";
import { Lbo } from "../lbo/Lbo";
import { broken, times, useStock, Wait, type Common, type FirmProps } from "./parts";
import { count, edgar, longDate, money, pct, SERIES, sharePrice, signedPct, str } from "../format";
import type { Row } from "../db";

const VIEW = { STOCK: Stock, FA: Fa, VALUE: Value, PEERS: Peers, OWN: Own, INSIDE: Inside, DEFAULT: Default, OPTION: OptionView, LBO: null };
const NAME: Record<string, string> = { STOCK: "Price", FA: "Accounts", VALUE: "Value", PEERS: "Peers", OWN: "Owners", INSIDE: "Insiders", DEFAULT: "Default risk", OPTION: "Options", LBO: "Buyout" };

export function FirmScreen({ cmd, ...p }: Common & { cmd: Extract<Cmd, { query: string }> & { verb: keyof typeof VIEW } }) {
  const ready = useCompanies(), c = ready ? findCompany(p.day, cmd.query) : null, View = cmd.verb === "LBO" ? null : VIEW[cmd.verb];
  useEffect(() => { if (!c) p.setMeta(""); }, [c]);
  if (!ready) return <div className="empty">Loading the list of companies…</div>;
  if (!c) return <div className="empty">No listed company called <b>{cmd.query}</b> had filed accounts or traded by {longDate(p.day)}.<br />Try a ticker, or a later day. Private companies are under BOOK and MARK.</div>;
  return (
    <>
      <nav className="tabs firm" aria-label="Views of this company"><b title={`${c.name}. Names and tickers are the latest ones.`}>{c.ticker}</b>
        {FIRMS.map((v) => <button key={v} aria-selected={v === cmd.verb} onClick={() => p.self(`${v} ${cmd.query}`)}>{NAME[v]}</button>)}</nav>
      {View ? <View key={c.cik} {...p} c={c} /> : <Lbo key={c.cik} {...p} c={c} given={cmd.verb === "LBO" ? cmd.set : {}} />}
    </>
  );
}

// ---------------------------------------------------------------- PEERS

type Ratio = { k: string; label: string; fmt: (v: number) => string; good: 1 | -1 | 0 };
const RATIOS: Ratio[] = [
  { k: "cap", label: "Market value", fmt: money, good: 0 }, { k: "pe", label: "P/E", fmt: times, good: 0 }, { k: "ev_ebitda", label: "EV/EBITDA", fmt: times, good: 0 }, { k: "ps", label: "P/S", fmt: times, good: 0 },
  { k: "growth", label: "Growth", fmt: (v) => signedPct(v, 0), good: 1 }, { k: "gross_margin", label: "Gross margin", fmt: pct, good: 1 }, { k: "margin", label: "Op. margin", fmt: pct, good: 1 }, { k: "roe", label: "ROE", fmt: pct, good: 1 },
  { k: "fcf_yield", label: "FCF yield", fmt: (v) => pct(v, 1), good: 1 }, { k: "leverage", label: "Debt/EBITDA", fmt: times, good: -1 }, { k: "ret", label: "One year", fmt: (v) => signedPct(v, 0), good: 1 }];

function Peers({ day, open, setMeta, c }: FirmProps) {
  const res = useScreen("universe", ["metrics", "months"], { day });
  const [by, setBy] = useState("cap");
  const got = useMemo(() => {
    const f = res?.frame;
    if (!f) return null;
    const k = f.idx("cik"), cap = f.idx("cap"), me = Array.from({ length: f.n }, (_, i) => i).find((i) => f.get(i, k) === c.cik), size = me == null ? 0 : Number(f.get(me, cap) ?? 0);
    // Same four-digit industry; too few, then the same three digits.
    const rows = (d: number) => Array.from({ length: f.n }, (_, i) => i).filter((i) => { const o = companyOf(Number(f.get(i, k))); return o && c.sic > 0 && Math.floor(o.sic / d) === Math.floor(c.sic / d) && Number(f.get(i, cap) ?? 0) > 0; });
    let near = rows(1), wide = false;
    if (near.length < 8) { near = rows(10); wide = true; }
    const pool = near.length, far = (i: number) => Math.abs(Math.log(Number(f.get(i, cap)) / (size || 1e9)));
    near = near.filter((i) => i !== me).sort((a, b) => far(a) - far(b)).slice(0, 15);
    if (me != null) near.push(me);
    return { list: near.map((i) => ({ cik: Number(f.get(i, k)), v: Object.fromEntries(RATIOS.map((r) => { const x = f.get(i, f.idx(r.k)); return [r.k, x == null ? NaN : Number(x)]; })) as Record<string, number> })), pool, wide };
  }, [res?.frame, c]);
  useEffect(() => setMeta(res?.frame ? `${got?.pool ?? 0} in the industry · ${took(res.ms)}` : ""), [res, got, setMeta]);
  if (!got) return <Wait res={res}>Loading every company's accounts (10 MB, once)…</Wait>;
  const me = got.list.find((x) => x.cik === c.cik), rows = [...got.list].sort((a, b) => (Number.isNaN(a.v[by]) ? 1 : Number.isNaN(b.v[by]) ? -1 : b.v[by] - a.v[by]));
  if (rows.length < 2) return <div className="empty">No other listed company shared this industry code on {longDate(day)}.</div>;
  const mid = (k: string) => median(got.list.filter((x) => x.cik !== c.cik).map((x) => x.v[k]).filter((v) => !Number.isNaN(v)));
  return (
    <>
      <Note><b>The {rows.length - (me ? 1 : 0)} companies closest in size to {c.name} with the same industry code{got.wide ? " (first three digits, because few share all four)" : ""}.</b> The SEC assigns the codes and some are decades old, so check that a peer is really a peer. A P/E is blank when there is no profit. Click a heading to sort, a company to open it.</Note>
      {!me && <div className="note warn">▲ {c.name} itself has no recent accounts and price on this day, so only the others are shown.</div>}
      <div className="scroll sheet"><table className="dt tight">
        <thead><tr><th>{industry(c.sic)}</th>{RATIOS.map((r) => <th key={r.k}><button aria-pressed={by === r.k} onClick={() => setBy(r.k)}>{r.label}{by === r.k ? " ↓" : ""}</button></th>)}</tr></thead>
        <tbody>
          <tr className="mid"><td>Middle of the others</td>{RATIOS.map((r) => <td key={r.k}>{r.fmt(mid(r.k))}</td>)}</tr>
          {me && <tr className="mid"><td>{c.ticker} against the middle</td>{RATIOS.map((r) => { const a = me.v[r.k], b = mid(r.k), share = ["cap", "pe", "ev_ebitda", "ps", "leverage"].includes(r.k); return <td key={r.k}>{Number.isNaN(a) || Number.isNaN(b) ? "–" : share ? (b > 0 && a > 0 ? times(a / b) : "–") : `${a >= b ? "+" : "−"}${Math.abs((a - b) * 100).toFixed(r.k === "fcf_yield" ? 1 : 0)} pts`}</td>; })}</tr>}
          {rows.map((x) => { const o = companyOf(x.cik)!, max = Math.max(...rows.map((y) => Math.abs(y.v[by]) || 0)); return (
            <tr key={x.cik} className={x === me ? "on" : ""} tabIndex={0} onClick={() => open(`STOCK ${o.ticker}`)} onKeyDown={(e) => { if (e.key === "Enter") open(`STOCK ${o.ticker}`); }}>
              <td title={o.name}><b className="tk">{o.ticker}</b> {o.name}</td>{RATIOS.map((r) => <td key={r.k}>{Number.isNaN(x.v[r.k]) ? "–" : r.fmt(x.v[r.k])}{r.k === by && !Number.isNaN(x.v[by]) && <i className="bar" style={{ width: `${(Math.abs(x.v[by]) / max) * 100}%`, background: x.v[by] < 0 ? SERIES[1] : undefined }} />}</td>)}</tr>); })}
        </tbody></table></div>
    </>
  );
}

// ---------------------------------------------------------------- OWN

function Own({ day, open, setMeta, c }: FirmProps) {
  const s = shard(c.cik), res = useScreen("own", [`owners-${s}`], { day, cik: c.cik }), { t } = useStock(day, c);
  const rows = useMemo(() => res?.frame?.rows() ?? [], [res?.frame]);
  useEffect(() => setMeta(res?.frame ? `${rows.length} holders · ${took(res.ms)}` : ""), [res, rows, setMeta]);
  if (!res?.frame) return <Wait res={res} />;
  if (!rows.length) return <div className="empty">No manager's holding of <b>{c.name}</b> was public by {longDate(day)}.</div>;
  const n = (v: unknown) => (v == null ? NaN : Number(v)), top = n(rows[0].shares), z = t ? t.n - 1 : -1;
  // Share count on the latest day, in that day's shares. A split between the quarter end and now would spoil the percentage, so it is only shown without one.
  const asOf = str(rows[0].as_of), shares = t && z >= 0 && t.close[z] > 0 ? t.cap[z] / t.close[z] : NaN, held = rows.reduce((a, r) => a + n(r.shares), 0);
  const sane = shares > 0 && held / shares < 1.1, had = rows.filter((r) => r.before != null), before = had.length ? str(had[0].before_as_of) : "";
  const net = had.reduce((a, r) => a + n(r.shares) - n(r.before), 0);
  return (
    <>
      <Note><b>The largest managers holding {c.name} at the end of {asOf}</b>, from the 13F filings every US manager with over $100 million must make. They are due 45 days after the quarter ends, so this is what they held then, not now. Up to 25 are kept. Short positions are not reported. Big totals belong to index funds, which do not choose.</Note>
      <div className="tele">
        <Cell k="Largest holder" v={str(rows[0].holder).slice(0, 26)} big /><Cell k="Held by those shown" v={sane ? pct(held / shares) : count(Math.round(held))} note={sane ? "of the company" : "shares"} />
        <Cell k="Worth then" v={money(rows.reduce((a, r) => a + n(r.value), 0))} />
        {before && <Cell k={`Net change since ${before}`} v={signedPct(net / had.reduce((a, r) => a + n(r.before), 0))} />}
        <Cell k="Added / cut" v={`${had.filter((r) => n(r.shares) > n(r.before)).length} / ${had.filter((r) => n(r.shares) < n(r.before)).length}`} />
      </div>
      <div className="scroll"><table className="dt"><thead><tr><th>Manager</th><th>Shares</th>{sane && <th>Of company</th>}<th>Worth then</th><th>Change</th><th>Filing</th></tr></thead><tbody>
        {rows.map((r, i) => { const url = edgar(r.filer, r.accession), was = n(r.before), move = n(r.shares) / was - 1; return (
          <tr key={i}><td>{str(r.holder)}</td><td>{count(Math.round(n(r.shares)))}<i className="bar" style={{ width: `${(n(r.shares) / top) * 100}%` }} /></td>{sane && <td>{pct(n(r.shares) / shares, 1)}</td>}<td>{money(r.value)}</td>
            <td>{Number.isNaN(was) ? "not in the last list" : Math.abs(move) < 0.0005 ? "same" : <><i className={move > 0 ? "up" : "dn"}>{move > 0 ? "▲" : "▼"}</i> {signedPct(move)}</>}</td>
            <td>{url ? <a href={url} target="_blank" rel="noreferrer">{str(r.filed)} ↗</a> : str(r.filed)}</td></tr>); })}</tbody></table>
        <p className="say dim"><button className="btn" onClick={() => open(`INSIDE ${c.ticker}`)}>What its own executives did</button></p></div>
    </>
  );
}

// ---------------------------------------------------------------- INSIDE

function Inside({ day, setMeta, c }: FirmProps) {
  const s = shard(c.cik), res = useScreen("inside", [`owners-${s}`], { day, cik: c.cik }), { t } = useStock(day, c);
  const [buys, setBuys] = useState(false);
  const rows = useMemo(() => res?.frame?.rows() ?? [], [res?.frame]);
  useEffect(() => setMeta(res?.frame ? `${rows.length} trades · ${took(res.ms)}` : ""), [res, rows, setMeta]);
  const line = useMemo(() => (t?.n ? [{ id: "p", label: "Close", color: SERIES[0], ...broken(t.x, t.close) }] : []), [t]);
  const show = useMemo(() => (buys ? rows.filter((r) => r.side === "P") : rows), [rows, buys]);
  const dots = useMemo((): Dot[] => {
    if (!t?.n) return [];
    // One mark a month for each side: executives of large companies sell most weeks, and hundreds of marks hide the line.
    const by = new Map<string, Row[]>(); for (const r of show) { const k = `${str(r.traded).slice(0, 7)}${str(r.side)}`; by.set(k, [...(by.get(k) ?? []), r]); }
    const all = [...by.values()].map((rows) => ({ rows, sum: rows.reduce((a, r) => a + (Number(r.value) || 0), 0), x: median(rows.map((r) => ms(r.traded))) })), big = Math.max(...all.map((g) => g.sum), 1);
    return all.map(({ rows, sum, x }) => { const buy = rows[0].side === "P", who = new Set(rows.map((r) => str(r.holder))), i = Math.max(0, before(t.x, x));
      return { x, y: t.close[i], r: 3.5 + 7 * Math.sqrt(sum / big), color: buy ? SERIES[2] : SERIES[1], up: buy, text: `${who.size === 1 ? [...who][0] : `${who.size} people`} ${buy ? "bought" : "sold"} ${money(sum)} in ${longDate(iso(x)).replace(/^\d+ /, "")}` }; });
  }, [show, t]);
  if (!res?.frame) return <Wait res={res} />;
  const year = rows.filter((r) => ms(r.traded) > ms(day) - 365 * 864e5), sum = (side: string) => year.filter((r) => r.side === side).reduce((a, r) => a + (Number(r.value) || 0), 0), people = (side: string) => new Set(year.filter((r) => r.side === side).map((r) => str(r.holder))).size;
  return (
    <>
      <Note><b>Shares {c.name}'s directors, executives and large holders bought or sold on the open market.</b> They must report within two business days, on Form 4. Gifts, option exercises and shares withheld for tax are left out. Selling says little: people sell to pay tax, buy houses, or on a schedule set months before. <b>Buying with their own money is the rarer event.</b></Note>
      <div className="tele"><Cell k="Bought, last year" v={money(sum("P"))} note={`${people("P")} people`} big /><Cell k="Sold, last year" v={money(sum("S"))} note={`${people("S")} people`} /><Cell k="Trades on record" v={count(rows.length)} /><Cell k="Purchases" v={count(rows.filter((r) => r.side === "P").length)} /></div>
      <div className="seg"><button aria-pressed={!buys} onClick={() => setBuys(false)}>All trades</button><button aria-pressed={buys} onClick={() => setBuys(true)}>Purchases only</button></div>
      <Plot lines={line} dots={dots} dotKey={["bought", "sold"]} time log fmt={sharePrice} title="Close, log scale" onPick={(x) => set({ day: iso(x) })} label="Insider trades on the share price" />
      <div className="scroll sheet"><table className="dt tight"><thead><tr><th>Who</th><th>Role</th><th>Trade</th><th>Shares</th><th>Price</th><th>Amount</th><th>Traded</th><th>Filed</th></tr></thead><tbody>
        {show.slice(0, 200).map((r: Row, i) => { const url = edgar(r.filer, r.accession); return (
          <tr key={i}><td title={str(r.holder)}>{str(r.holder)}</td><td className="cut" title={str(r.role)}>{str(r.role)}</td><td><i className={r.side === "P" ? "up" : "dn"}>{r.side === "P" ? "▲" : "▼"}</i> {r.side === "P" ? "bought" : "sold"}</td><td>{count(Math.round(Number(r.shares)))}</td><td>{sharePrice(r.price)}</td><td>{money(r.value)}</td><td>{str(r.traded)}</td><td>{url ? <a href={url} target="_blank" rel="noreferrer">{str(r.filed)} ↗</a> : str(r.filed)}</td></tr>); })}</tbody></table>
        {!show.length && <p className="say dim">{buys ? "No open-market purchase" : "No open-market trade"} was public by {longDate(day)}.</p>}
        {show.length > 200 && <p className="say dim">Showing the newest 200 of {count(show.length)}.</p>}</div>
    </>
  );
}
