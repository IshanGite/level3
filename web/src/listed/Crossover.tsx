// CROSSOVER: a private company's value is an opinion until the day it lists. Then the market answers.
// Every fund's private price, turned into public shares by what the stake became, against that first close.
import { brackets, orb } from "../viz/light";
import { useEffect, useMemo, useRef, useState } from "react";
import { set, took, useScreen } from "../state";
import { nameOf } from "../directory";
import { Note } from "../Note";
import { Cell } from "../viz/Book";
import { Plot } from "../viz/Plot";
import { FONT, INK, iso, median, ms, clip, useBox, useDraw } from "../viz/canvas";
import { companyOf, useCompanies, type Company } from "./companies";
import { broken, times, useStock, Wait, type Common } from "./parts";
import { count, edgar, longDate, money, SERIES, sharePrice, signedPct, str } from "../format";
import type { Row } from "../db";

type Deal = { asset: string; cik: number; name: string; listed: string; open: number; last: number; lastDay: string; rows: Row[]; final: Row[]; mid: number };
const n = (v: unknown) => (v == null ? NaN : Number(v));

export function CrossoverScreen({ day, open, setMeta }: Common) {
  const res = useScreen("crossover", ["crossover", "months"], { day, asset: "" }), ready = useCompanies(), [pick, setPick] = useState("");
  const deals = useMemo(() => {
    const by = new Map<string, Row[]>();
    for (const r of res?.frame?.rows() ?? []) { const k = str(r.asset); by.set(k, [...(by.get(k) ?? []), r]); }
    return [...by].map(([asset, rows]): Deal => {
      const final = [...new Map([...rows].sort((a, b) => str(a.as_of).localeCompare(str(b.as_of))).map((r) => [str(r.holder), r])).values()], r = rows[0];
      return { asset, cik: n(r.cik), name: companyOf(n(r.cik))?.name ?? nameOf(asset), listed: str(r.listed), open: n(r.open), last: n(r.last), lastDay: str(r.last_day), rows, final, mid: median(final.map((x) => n(x.entry))) / n(r.open) };
    }).sort((a, b) => a.mid - b.mid);
  }, [res?.frame, ready]);
  useEffect(() => setMeta(res?.frame ? `${count(res.frame.n)} private values · ${took(res.ms)}` : ""), [res, setMeta]);
  if (!res?.frame || !ready) return <Wait res={res} />;
  if (!deals.length) return <div className="empty">By {longDate(day)} no fund had filed again after one of its private companies listed, so there is nothing to compare yet.</div>;
  const d = deals.find((x) => x.asset === pick) ?? deals.find((x) => x.asset === "share:spacex") ?? deals[deals.length - 1], c = companyOf(d.cik), under = deals.filter((x) => x.mid < 1).length;
  return (
    <>
      <Note>
        <b>Private funds publish what they think a private company is worth. When it lists, the market gives its own answer, and the two can be compared.</b> Preferred shares rarely turn into ordinary ones one for one, so the screen reads the ratio off the filings: the shares a fund held before the listing against the shares it held after.
        Only stakes where that ratio is clear are kept, so this is {deals.length} companies, not every listing. A low mark is not proof of a mistake: the last one may be months old, and shares often jump on their first day.
      </Note>
      <div className="tele"><Cell k="Companies" v={String(deals.length)} big /><Cell k="Marked below the first close" v={`${under} of ${deals.length}`} /><Cell k="Middle company: mark ÷ first close" v={times(median(deals.map((x) => x.mid)), 2)} /><Cell k="Funds" v={count(new Set(deals.flatMap((x) => x.rows.map((r) => str(r.holder)))).size)} /></div>
      <div className="two side">
        <Ladder deals={deals} on={d} onPick={setPick} />
        <section className="col">{c ? <Path key={d.asset} day={day} d={d} c={c} open={open} /> : <div className="empty">{d.name} has no share price in the data.</div>}</section>
      </div>
      <div className="scroll low"><table className="dt"><thead><tr><th>{d.name}, last private value from each fund</th><th>As of</th><th>Per public share</th><th>Against first close</th><th>Stake then</th><th>Shares before</th><th>Next filing</th></tr></thead><tbody>
        {[...d.final].sort((a, b) => n(b.entry) - n(a.entry)).map((r, i) => { const a = edgar(r.holder, r.accession), b = edgar(r.holder, r.accession_after); return (
          <tr key={i}><td>{str(r.holder_name)}</td><td>{str(r.as_of)}</td><td>{sharePrice(r.entry)}</td><td>{signedPct(n(r.entry) / d.open - 1, 0)}</td><td>{money(r.value)}</td>
            <td>{count(Math.round(n(r.shares)))} {a && <a href={a} target="_blank" rel="noreferrer" aria-label="Filing before listing">↗</a>}</td><td>{str(r.after)} {b && <a href={b} target="_blank" rel="noreferrer" aria-label="Filing after listing">↗</a>}</td></tr>); })}</tbody></table></div>
    </>
  );
}

/** One row a company: each fund's last private value as a multiple of the first public close, on a log axis. */
function Ladder({ deals, on, onPick }: { deals: Deal[]; on: Deal; onPick: (a: string) => void }) {
  const [box, { w, h }] = useBox<HTMLDivElement>(), cv = useRef<HTMLCanvasElement>(null), [hot, setHot] = useState(-1);
  const L = Math.round(Math.min(190, Math.max(120, w * 0.28))), R = 14, T = 34, B = 18, all = deals.flatMap((d) => [...d.final.map((r) => n(r.entry) / d.open), d.last / d.open]).filter((v) => v > 0), lo = Math.min(0.2, ...all) * 0.9, hi = Math.max(2, ...all) * 1.1;
  const row = (h - T - B) / deals.length, X = (v: number) => L + (Math.log(v / lo) / Math.log(hi / lo)) * (w - L - R);
  useDraw(cv, w, h, (g) => {
    if (w < 200 || h < 80) return;
    g.font = `11px ${FONT}`; g.lineWidth = 1;
    let end = -1; for (const t of [0.1, 0.25, 0.5, 1, 2, 4, 8]) { if (t < lo || t > hi) continue; const p = Math.round(X(t)) + 0.5; g.strokeStyle = t === 1 ? "#fff" : INK.line; g.beginPath(); g.moveTo(p, T - 4); g.lineTo(p, h - B); g.stroke(); g.fillStyle = t === 1 ? INK.hi : INK.low; g.textAlign = "center"; if (p - 14 > end) { g.fillText(`${t}×`, p, h - 8); end = p + 14; } }
    g.textAlign = "left"; g.fillStyle = INK.mid; g.fillText("Last private value ÷ first public close, log scale", 8, 8);
    g.fillStyle = SERIES[0]; g.fillRect(8, 17, 8, 8); g.fillStyle = INK.mid; g.fillText("a fund", 20, 21); g.fillStyle = "#fff"; g.fillRect(66, 16, 2, 10); g.fillStyle = INK.mid; g.fillText("their middle", 72, 21); g.strokeStyle = SERIES[1]; g.lineWidth = 1.5; g.strokeRect(156, 17, 7, 7); g.fillText("share price since", 168, 21);
    deals.forEach((d, i) => {
      const y = T + row * (i + 0.5); if (d === on || i === hot) { brackets(g, 1, T + row * i, w - 2, row, 5, d === on ? "#fff" : "#6f7c87"); }
      g.fillStyle = d === on ? INK.hi : INK.ink; g.fillText(clip(g, d.name, L - 16), 8, y);
      const m = X(d.mid); g.strokeStyle = SERIES[0]; g.globalAlpha = 0.5; g.lineWidth = 1; g.beginPath(); g.moveTo(m, y); g.lineTo(X(1), y); g.stroke();
      g.fillStyle = SERIES[0]; for (const r of d.final) { orb(g, X(n(r.entry) / d.open), y, 4.5, SERIES[0]); } g.globalAlpha = 1;
      if (d.last > 0) { g.strokeStyle = SERIES[1]; g.lineWidth = 1.5; g.strokeRect(X(d.last / d.open) - 3.5, y - 3.5, 7, 7); }
      g.fillStyle = "#fff"; g.fillRect(m - 1, y - 6, 2, 12);
    });
  }, [deals, on, hot]);
  const at = (e: { clientY: number }) => { const i = Math.floor((e.clientY - box.current!.getBoundingClientRect().top - T) / row); return i >= 0 && i < deals.length ? i : -1; };
  return <div className="viz pick" ref={box} role="img" aria-label="Private values against the first public price" onPointerMove={(e) => setHot(at(e))} onPointerLeave={() => setHot(-1)} onClick={(e) => { const i = at(e); if (i >= 0) onPick(deals[i].asset); }}><canvas ref={cv} /></div>;
}

/** Private opinions, then the public price, on one line of time. */
function Path({ day, d, c, open }: { day: string; d: Deal; c: Company; open: Common["open"] }) {
  const { res, t } = useStock(day, c);
  const lines = useMemo(() => {
    if (!t?.n) return null;
    const by = new Map<string, Row[]>(); for (const r of d.rows) by.set(str(r.as_of), [...(by.get(str(r.as_of)) ?? []), r]);
    const days = [...by.keys()].sort(), k = d.last / t.close[t.n - 1], from = t.day.findIndex((x) => x >= d.listed);
    const pub = broken(t.x.slice(Math.max(0, from)), t.close.slice(Math.max(0, from)).map((v) => v * (k > 0 ? k : 1)));
    const one = (id: string, label: string, i: number, f: (a: number[]) => number) => ({ id, label, color: SERIES[i], x: days.map(ms), y: days.map((x) => f(by.get(x)!.map((r) => n(r.entry)))) });
    return [{ ...one("m", "middle fund", 0, median), step: true }, { ...one("h", "highest", 2, (a) => Math.max(...a)), thin: true, step: true }, { ...one("l", "lowest", 6, (a) => Math.min(...a)), thin: true, step: true }, { id: "p", label: "public", color: SERIES[1], ...pub }];
  }, [t, d]);
  if (!lines) return <Wait res={res} />;
  return (
    <>
      <div className="seg"><span><b>{d.name}</b> listed {d.listed} at {sharePrice(d.open)}{d.last > 0 && <> · now {sharePrice(d.last)}</>}</span><button onClick={() => open(`BOOK ${d.asset}`)}>Every mark ↗</button><button onClick={() => open(`STOCK ${c.ticker}`)}>The share ↗</button></div>
      <Plot lines={lines} time log marks={[{ x: ms(d.listed), label: "", text: "listed" }]} fmt={sharePrice} title="Per public share" onPick={(x) => set({ day: iso(x) })} label={`${d.name}: private values, then the public price`} />
    </>
  );
}
