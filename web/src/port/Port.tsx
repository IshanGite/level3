// PORT: what a book of listed shares can lose, where that comes from, how it would have fared in past crashes, and the
// fewest trades that cut its risk, with a proof that fewer cannot. A fund's filed book, or a list typed on the command line.
import { useContext, useEffect, useMemo, useState } from "react";
import { Answers, set, took, useScreen } from "../state";
import { portText, type Port } from "../commands";
import type { Frame, Slice } from "../db";
import { Note } from "../Note";
import { Grid, type Col } from "../grid/Grid";
import { Cell } from "../viz/Book";
import { Plot } from "../viz/Plot";
import { ms } from "../viz/canvas";
import { companyOf, findCompany, useCompanies } from "../listed/companies";
import { table } from "../listed/fields";
import { Slide, Wait, type Common } from "../listed/parts";
import { addDays, count, daysBetween, edgar, longDate, money, pct, SERIES, signedPct, str } from "../format";
import { BAD, causes, CRASHES, hedge, ifMarket, read, replay, SECTOR, WORSE, worstDay, YEAR, type Path } from "./book";
import { Engine, type Market } from "./engine";
import { BookMap, type Tile } from "./Map";
import { findManager, otherOf, useManagers, type Manager } from "./directory";
import { check, reaches } from "./proof";
import url from "./risk.wasm?url";

let engine: Promise<Engine> | null = null;
export function useEngine(): { e: Engine | null; error: string } {
  const [e, setE] = useState<Engine | null>(null), [error, setError] = useState("");
  useEffect(() => { (engine ??= fetch(url).then((r) => r.arrayBuffer()).then(Engine.start)).then(setE, (x) => { engine = null; setError(String(x)); }); }, []);
  return { e, error };
}
export function marketOf(f: Frame | null | undefined): Market | null {
  if (!f?.n) return null;
  const g = (k: string) => f.get(0, f.idx(k));
  return { day: str(g("known_since")), loud: Number(g("pace")) * Number(g("jumps")), vol: (g("vol") as number[]).map(Number), corr: (g("corr") as number[]).map((x) => Number(x) / 10000) };
}
const few = (v: number) => (v >= 0.1 ? 0 : v >= 0.01 ? 1 : 2);
const longTime = (d: number) => (!Number.isFinite(d) ? "–" : d < 0.1 ? "minutes" : d < 1 ? "under 1" : d < 10 ? d.toFixed(1) : count(Math.round(d)));

export function PortScreen(p: Common & { cmd: Port }) {
  const names = useCompanies(), managers = useManagers(!p.cmd.list.length);
  if (!names || (!managers && !p.cmd.list.length)) return <Wait res={null} />;
  if (p.cmd.list.length) return <Book {...p} who={null} />;
  const who = findManager(p.day, p.cmd.query);
  if (who) return <Book key={who.id} {...p} who={who} />;
  return <div className="empty"><b>No fund manager matching “{p.cmd.query}” had a list of holdings here by {longDate(p.day)}.</b><br />The lists start with the last quarter of 2024, public from early 2025, and cover managers with over $100 million in US-listed shares. You can also type your own: PORT NVDA 40, AAPL 30, GME -20</div>;
}

function Book({ day, open, self, setMeta, cmd, who }: Common & { cmd: Port; who: Manager | null }) {
  const { list, bad } = useMemo(() => {
    const sum = new Map<number, number>(), bad: string[] = [];
    for (const [n, w] of cmd.list) { const c = findCompany(day, n); if (c) sum.set(c.cik, (sum.get(c.cik) ?? 0) + w / 100); else bad.push(n); }
    return { list: [...sum].map(([c, w]) => `${c}:${w}`).join(","), bad };
  }, [cmd.list, day]);
  const slices: Slice[] = ["months", "volume", `trait-${day.slice(0, 4)}`, ...(who ? (["quarter", `book-${String(who.id % 64).padStart(2, "0")}`] as Slice[]) : [])];
  const res = useScreen("portfolio", slices, { day, manager: who?.id ?? -1, custom: list }), mk = useScreen("market_risk", ["factor"], { day }), fp = useScreen("factor_path", ["factor"], { day });
  const near = useScreen(who ? "alike" : null, ["manager", "alike"], { day, manager: who?.id ?? -1 }), every = useScreen(who ? "managers" : null, ["manager"], { day });
  const { e, error } = useEngine(), answers = useContext(Answers), market = useMemo(() => marketOf(mk?.frame), [mk?.frame]);
  const [crash, setCrash] = useState(0), [move, setMove] = useState(-0.2), [cut, setCut] = useState(cmd.cut), [sel, setSel] = useState<number | null>(null);
  useEffect(() => setCut(cmd.cut), [cmd.cut]);

  const book = useMemo(() => {
    if (!res?.frame || !market || !e) return null;
    const b = read(res.frame, market, who ? null : cmd.size);
    if (!b.held.length) return { ...b, split: null, ms: 0 };
    const t0 = performance.now(), split = e.split(market, b.held);
    return { ...b, split, ms: performance.now() - t0 };
  }, [res?.frame, market, e, who, cmd.size]);
  const path = useMemo((): Path | null => {
    const f = fp?.frame;
    if (!f?.n) return null;
    const all = new Float64Array(f.n * 28), d: string[] = [];
    for (let r = 0; r < f.n; r++) { d.push(str(f.get(r, 0))); all.set((f.get(r, 1) as number[]).map(Number), r * 28); }
    return { day: d, f: all };
  }, [fp?.frame]);
  const crashes = useMemo(() => (path && book?.split ? CRASHES.map((c) => ({ ...c, run: replay(path, book.held, c.from, c.to) })).filter((c) => c.run) : []), [path, book]);
  const worst = useMemo(() => (path && book?.split ? worstDay(path, book.split.b) : null), [path, book]);
  const trim = useMemo(() => {
    if (!book?.split || !market || !e) return null;
    const target = book.split.variance * (1 - cut) ** 2, t0 = performance.now(), t = e.trim(market, book.held, target), t1 = performance.now();
    const k = t.trades.length, ok = reaches(market, book.held, t.trades, target), v = ok && t.proven ? check(market, book.held, target, k - 1, t.proof) : null;
    return { ...t, k, ok, proof: v, find: t1 - t0, verify: performance.now() - t1, to: new Map(t.trades) };
  }, [book, market, e, cut]);

  const grid = useMemo(() => {
    if (!book) return null;
    const rows = [...book.rows, ...book.gone], v = book.split?.variance ?? NaN;
    const part = rows.map((r) => (r.at >= 0 && book.split ? book.split.part[r.at] / v : NaN));
    return table({
      cik: rows.map((r) => r.cik), ticker: rows.map((r) => companyOf(r.cik)?.ticker ?? otherOf(r.cik)?.ticker ?? ""), name: rows.map((r) => companyOf(r.cik)?.name ?? otherOf(r.cik)?.name ?? `SEC number ${r.cik}`), sector: rows.map((r) => (r.sector < 0 ? "not measured" : SECTOR[r.sector])),
      value: rows.map((r) => r.value), weight: rows.map((r) => (who ? (Number.isNaN(r.shares) ? NaN : r.value / book.total) : r.w)), risk: part, alone: rows.map((r) => (r.at >= 0 && market ? alone(market, book.held[r.at]) * YEAR : NaN)),
      change: rows.map((r) => (!who ? NaN : Number.isNaN(r.shares) ? -1 : r.was > 0 ? r.shares / r.was - 1 : Infinity)), days: rows.map((r) => r.days),
    });
  }, [book, market, who]);
  useEffect(() => { if (grid) answers.set("portfolio", grid); }, [grid, answers]);
  useEffect(() => setMeta(book?.split && res ? `${count(book.held.length)} holdings · ${took(res.ms)} · risk ${book.ms < 1 ? "under 1" : book.ms.toFixed(0)} ms` : ""), [book, res, setMeta]);

  const tiles = useMemo((): Tile[] => {
    if (!book?.split || !market) return [];
    const gross = book.held.reduce((a, q) => a + Math.abs(q.w), 0), v = book.split.variance;
    return book.rows.filter((r) => r.at >= 0).slice(0, 900).map((r) => {
      const c = companyOf(r.cik), q = book.held[r.at], share = book.split!.part[r.at] / v, size = Math.abs(q.w) / gross, to = trim?.to.get(r.at);
      return { id: r.cik, label: c?.ticker ?? "?", name: c?.name ?? "", group: SECTOR[r.sector], size: Math.abs(q.w), short: q.w < 0, heat: share <= 0 ? -1 : Math.log2(share / size) / 1.6, cut: to == null ? 0 : 1 - to / q.w,
        lines: [`${pct(share, few(Math.abs(share)))} of risk`, `${money(r.value)}, ${pct(q.w, few(Math.abs(q.w)))} of the book`, `moves ${pct(alone(market, q) * YEAR)} a year on its own`, Number.isFinite(r.days) ? `${longTime(r.days)} trading days to sell` : "no trading volume here, so time to sell is unknown"] };
    });
  }, [book, market, trim]);

  if (error) return <div className="empty"><b>The risk engine did not start.</b><br />{error}</div>;
  if (!res?.frame || !mk?.frame) return <Wait res={res?.error ? res : mk?.error ? mk : null}>Measuring the book…</Wait>;
  if (!market) return <div className="empty">The risk model starts in January 2019. Move the clock forward.</div>;
  if (!book) return <Wait res={null}>Measuring the book…</Wait>;
  const missing = bad.length > 0 && <div className="note warn">Not found on {longDate(day)}: {bad.join(", ")}. The rest is measured without {bad.length > 1 ? "them" : "it"}. Index funds and most foreign shares are not covered.</div>;
  if (!book.split || !grid) return <>{missing}<div className="empty">None of these holdings can be measured on {longDate(day)}: a company needs a price and accounts from the last two months.</div></>;

  const s = book.split, daily = Math.sqrt(s.variance), h = hedge(market, s), base = who ? book.covered : cmd.size, why = causes(s).sort((a, b) => Math.abs(b.share) - Math.abs(a.share)), asOf = str(res.frame.get(0, res.frame.idx("as_of")));
  const first = every?.frame ? Array.from({ length: every.frame.n }, (_, i) => i).find((i) => Number(every.frame!.get(i, every.frame!.idx("manager"))) === who?.id) : undefined;
  const link = first == null ? null : edgar(who?.id, every!.frame!.get(first, every!.frame!.idx("accession")));
  // Only the 500 largest positions of a manager are kept here, so a very wide book is a little bigger than what is shown.
  const cell = (k: string) => (first == null ? NaN : Number(every!.frame!.get(first, every!.frame!.idx(k)))), names = cell("names"), small = names > book.rows.length, seen = small ? book.rows.reduce((a, r) => a + (r.filed || 0), 0) / cell("value") : 1;
  const inBook = who ? book.covered / book.total : 1;               // weights are of what is measured; people read them against the book
  const timed = book.rows.filter((r) => Number.isFinite(r.days) && r.value), known = timed.reduce((a, r) => a + Math.abs(r.value), 0), sold = (d: number) => timed.reduce((a, r) => a + Math.abs(r.value) * Math.min(1, d / r.days), 0) / known;
  const C = crashes[Math.min(crash, crashes.length - 1)], top = Math.max(...why.map((c) => Math.abs(c.share)));
  const nameOfRow = (at: number) => companyOf(book.rows.find((r) => r.at === at)!.cik), age = who ? daysBetween(asOf, day) : 0;
  const cols: Col[] = [
    { key: "ticker", label: "Ticker", width: 66, sort: "text" }, { key: "name", label: "Company", width: 210, sort: "text" }, { key: "sector", label: "Sector", width: 150, sort: "text" },
    { key: "value", label: "Value", width: 82, align: "right", fmt: (v) => money(v) }, { key: "weight", label: "Share of book", width: 108, align: "right", fmt: (v) => pct(v, 2), bar: (v) => ({ frac: Math.abs(Number(v)) / wide(grid, "weight"), color: "#2784c4" }) },
    { key: "risk", label: "Share of risk", width: 100, align: "right", fmt: (v) => pct(v, 2), bar: (v) => ({ frac: Math.abs(Number(v)) / wide(grid, "risk"), color: Number(v) < 0 ? "#2784c4" : "#d65f1f" }) },
    { key: "alone", label: "Moves a year", width: 92, align: "right", fmt: (v) => pct(v) },
    ...(who ? [{ key: "change", label: "Shares, 1 quarter", width: 132, align: "right" as const, fmt: (v: unknown) => (v == null || Number.isNaN(v) ? "" : v === Infinity ? "new" : v === -1 ? "sold all" : Math.abs(Number(v)) < 0.0005 ? "same" : signedPct(v, Math.abs(Number(v)) < 10 ? 1 : 0)) }] : []),
    { key: "days", label: "Days to sell", width: 92, align: "right", fmt: (v) => longTime(Number(v ?? NaN)) },
  ];
  return (
    <>
      <Note><b>{who ? <>What {who.name} filed for {longDate(asOf)}, at the latest month-end prices we have: how much it can lose, and why.</> : <>Your list, measured as a fund's risk desk would.</>}</b>{" "}
        Each share's return is split into forces it shares with others, the market, its sector and twelve styles, and a part that is its own. A C++ engine learned how those forces move and move together from every listed company since 2019, using only what was public on each day.
        {" "}A bad day is one the model expects to be beaten on 1 day in 20. Tested once on January 2025 to November 2026, days it had never seen, real fund books lost more on 5.6% of days, and more than the 1-in-100 limit on 1.6%. For books that bet one style against another the limits are too tight (8.3% and 2.5%).
        {" "}For ordinary funds it was not clearly better than a model that knows only each company's sensitivity to the market.{" "}
        {who && <><b>A filing leaves out shorts, most options, bonds, foreign listings, cash and holdings kept confidential, so this is not the whole fund.</b> Index funds and most foreign shares it does list cannot be measured here, and very wide books are cut to their 500 largest positions.{link && <> <a href={link} target="_blank" rel="noreferrer">Read the filing</a>.</>} </>}
        Selling time assumes a fifth of each day's trading on US exchanges, which leaves out off-exchange trades, so real selling could be faster. This describes risk; it does not say what to buy.</Note>
      {missing}
      {age > 200 && <div className="note warn">This list is for {longDate(asOf)}. {who!.name} has filed nothing newer under this name, so it has stopped, shrunk, or now files under another one.</div>}
      <div className="tele">
        <Cell big k="Bad day, 1 in 20" v={`−${money(base * daily * BAD)}`} note={pct(daily * BAD, 1)} />
        <Cell k="Terrible day, 1 in 100" v={`−${money(base * daily * WORSE)}`} note={pct(daily * WORSE, 1)} />
        <Cell k="Moves a year" v={pct(daily * YEAR)} note={`market ${pct(market.vol[0] * YEAR)}`} />
        <Cell k="If the market moves 1%" v={signedPct(h.beta / 100, 2)} />
        <Cell k={who ? "Book" : "Capital"} v={money(who ? book.total : cmd.size)} note={who ? (small ? `its ${count(book.rows.length)} largest of ${count(names)}` : `${count(book.rows.length)} companies`) : `${pct(book.held.reduce((a, q) => a + Math.abs(q.w), 0))} invested`} />
        {known > 0 && <Cell k="Could sell in a day" v={pct(sold(1))} note={`${pct(sold(20))} in 20${known / book.total < 0.995 ? `, ${pct(1 - known / book.total)} unknown` : ""}`} />}
        {(book.covered / book.total) * seen < 0.995 && <Cell k="Measured" v={pct((book.covered / book.total) * seen, 1)} note="of the money" />}
        {worst?.day && <Cell k="Worst day since 2019, this mix" v={signedPct(worst.move, 1)} note={worst.day} />}
        <Cell k="Market as of" v={market.day} />
      </div>
      <div className="port">
        <div className="portmap"><BookMap tiles={tiles} label="Holdings by size, coloured by the risk they bring" onPick={(c) => open(`STOCK ${companyOf(c)?.ticker ?? ""}`)} />
          <section className="col crash">
            {C?.run ? <><div className="pick" role="tablist">{crashes.map((c, i) => { const end = c.run!.book[c.run!.book.length - 1]; return <button key={c.name} role="tab" aria-selected={c === C} onClick={() => setCrash(i)} title={`${longDate(c.from)} to ${longDate(c.to)}`}><span>{c.name}</span><b>{signedPct(end, Math.abs(end) < 0.095 ? 1 : 0)}</b></button>; })}</div>
              <Plot time label={`${C.name}: this book against the market`} fmt={(v) => (Math.abs(v) < 0.0005 ? "0%" : signedPct(v, Math.abs(v) < 0.095 ? 1 : 0))} zero title={`This book held through ${C.title}`}
                lines={[{ id: "b", label: "this book", color: SERIES[0], x: C.run.day.map(ms), y: C.run.book }, { id: "m", label: "the market", color: SERIES[1], x: C.run.day.map(ms), y: C.run.market }]} />
              <p className="foot">Today's mix with what its companies share. News about one company alone is left out.</p></>
              : <div className="empty">{path ? "No past crash in the data before this day." : "Loading past crashes…"}</div>}
          </section></div>
        <div className="porttrio">
          <section><h4>Where the risk comes from</h4>{why.slice(0, 9).map((c) => <div className="why" key={c.name} title={Number.isNaN(c.tilt) ? "" : `The book has ${c.tilt.toFixed(2)} of it; the average company has none`}><span>{c.name}</span><i className={c.share < 0 ? "less" : ""} style={{ width: `${(Math.abs(c.share) / top) * 100}%` }} /><b>{pct(c.share, Math.abs(c.share) < 0.1 ? 1 : 0)}</b></div>)}
            <p className="foot">{why.some((c) => c.share < -0.005) ? "A blue bar offsets the others. " : ""}The bars, with a few too small to show, add up to 100%.</p></section>
          <section><h4>Fewest trades to cut the risk</h4>
            <div onPointerUp={() => cut !== cmd.cut && self(portText({ ...cmd, cut }))} onKeyUp={() => cut !== cmd.cut && self(portText({ ...cmd, cut }))}><Slide label="Cut risk by" value={cut} min={0.05} max={0.8} step={0.05} fmt={(v) => pct(v)} onChange={setCut} /></div>
            {trim?.ok ? <><p className="say"><b>{count(trim.k)} trade{trim.k === 1 ? "" : "s"}.</b> {trim.k === 1 ? "One is always the fewest." : trim.proof?.ok ? <>Proven: no {count(trim.k - 1)} can do it. <span title="Written separately in TypeScript; it shares no code with the C++ engine">A second program checked the proof</span> ({count(trim.proof.cases)} case{trim.proof.cases === 1 ? "" : "s"}, {Math.max(1, Math.round(trim.find + trim.verify))} ms).</> : <>Fewer than {count(trim.least)} is ruled out; between that and {count(trim.k)} is not settled.</>}</p>
              <div className="cuts">{trim.trades.slice(0, 40).map(([i, z]) => { const q = book.held[i], c = nameOfRow(i); return <button key={i} onClick={() => open(`STOCK ${c?.ticker ?? ""}`)}><span>{q.w < 0 ? "Buy back" : "Sell"} {c?.ticker}</span><span>{c?.name}</span><span>{pct(q.w * inBook, 1)} → {pct(z * inBook, 1)}</span><b>{money(Math.abs(q.w - z) * base)}</b></button>; })}</div>
              {trim.k > 40 && <p className="foot">The largest 40 are shown.</p>}</> : <p className="say">No answer found.</p>}</section>
          <section><h4>If the whole market moves</h4>
            <Slide label="Market moves" value={move} min={-0.5} max={0.3} step={0.01} fmt={(v) => signedPct(v, 0)} onChange={setMove} />
            <p className="say">This book should move about <b>{signedPct(ifMarket(market, book.held, move), 1)}</b>, or <b>{money(ifMarket(market, book.held, move) * base)}</b>, before anything of its own. {Math.abs(h.beta) > 0.02 && <>Hedging the market out completely takes a {h.beta > 0 ? "short" : "long"} position of <b>{pct(Math.abs(h.beta))}</b> of the book in it, and leaves moves of <b>{pct(h.left * YEAR)}</b> a year.</>}</p>
            {who && near?.frame && near.frame.n > 0 && <><h4>Books most like it</h4><div className="alike">{near.frame.rows().slice(0, 6).map((r) => <button key={str(r.other)} onClick={() => open(`PORT mgr:${r.other}`)}><span>{str(r.holder)}</span><span>{money(r.value)}</span><b>{pct(r.overlap)}</b></button>)}</div><p className="foot">The share of the two books that is the same.</p></>}</section>
        </div>
        <div className="portgrid"><Grid frame={grid} cols={cols} selected={sel} onSelect={setSel} onOpen={(r) => companyOf(Number(grid.get(r, 0))) && open(`STOCK ${str(grid.get(r, 1))}`)} initialSort={{ key: who ? "value" : "weight", desc: true }} footer="double-click a company to open it" /></div>
        {who && day > addDays(asOf, 140) && age <= 200 && <p className="foot">The next list should have been public by now but is not in the data. <button onClick={() => set({ day: addDays(asOf, 50) })}>set the clock to when this one was fresh</button></p>}
      </div>
    </>
  );
}

const widest = new WeakMap<Frame, Map<string, number>>();
function wide(f: Frame, name: string): number {
  let m = widest.get(f); if (!m) widest.set(f, (m = new Map()));
  let v = m.get(name);
  if (v == null) { v = 0; for (const x of f.floats(name)) if (Math.abs(x) > v) v = Math.abs(x); m.set(name, v || 1); }
  return v || 1;
}
/** One company's daily volatility, all of it. */
function alone(m: Market, q: { own: number; x: Float64Array }): number {
  let v = q.own;
  for (let i = 0, k = 0; i < 28; i++) { v += (q.x[i] * m.vol[i]) ** 2; for (let j = 0; j < i; j++) v += 2 * q.x[i] * q.x[j] * m.corr[k++] * m.vol[i] * m.vol[j]; }
  return Math.sqrt(v);
}
