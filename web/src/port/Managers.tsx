// MANAGERS: every fund that files its holdings, side by side: how big, how risky, how concentrated, how fast it could get out.
import { orb, plate } from "../viz/light";
import { useEffect, useMemo, useRef, useState } from "react";
import { took, useScreen } from "../state";
import { Note } from "../Note";
import { Grid, type Col } from "../grid/Grid";
import { Cell } from "../viz/Book";
import { FONT, INK, clip, logTicks, niceTicks, useBox, useDraw } from "../viz/canvas";
import { Wait, type Common } from "../listed/parts";
import { companyOf, useCompanies } from "../listed/companies";
import { count, longDate, money, pct, str } from "../format";
import type { Frame } from "../db";
import { BAD, SECTOR, YEAR } from "./book";

export function ManagersScreen({ day, open, setMeta }: Common) {
  const res = useScreen("managers", ["manager"], { day }), f = res?.frame, names = useCompanies(), [sel, setSel] = useState<number | null>(null), [find, setFind] = useState("");
  useEffect(() => setMeta(f?.n ? `${count(f.n)} managers · ${took(res!.ms)}` : ""), [f, res, setMeta]);
  const sum = useMemo(() => {
    if (!f?.n) return null;
    const v = f.floats("value"), vol = f.floats("vol"), own = f.floats("top10"), days = Array.from({ length: f.n }, (_, i) => str(f.get(i, f.idx("as_of"))));
    const mid = (a: Float32Array) => { const s = Array.from(a).filter((x) => !Number.isNaN(x)).sort((x, y) => x - y); return s[s.length >> 1]; };
    const newest = days.reduce((a, b) => (a > b ? a : b));
    return { total: v.reduce((a, x) => a + (x || 0), 0), vol: mid(vol), top: mid(own), newest, fresh: days.filter((d) => d === newest).length };
  }, [f]);
  const shown = useMemo(() => {
    if (!f || !find.trim()) return f ?? null;
    const k = f.idx("holder"), q = find.trim().toLowerCase(), keep = Array.from({ length: f.n }, (_, i) => i).filter((i) => str(f.get(i, k)).toLowerCase().includes(q));
    return { ...f, n: keep.length, get: (r: number, c: number) => f.get(keep[r], c), floats: (name: string) => { const a = f.floats(name); return Float32Array.from(keep, (i) => a[i]); }, rows: () => { const a = f.rows(); return keep.map((i) => a[i]); } } as Frame;
  }, [f, find]);
  const cols = useMemo((): Col[] => [
    { key: "holder", label: "Manager", width: 250, sort: "text" }, { key: "value", label: "Book", width: 78, align: "right", fmt: (v) => money(v) }, { key: "names", label: "Companies", width: 80, align: "right", fmt: (v) => count(v) },
    { key: "vol", label: "Moves a year", width: 92, align: "right", fmt: (v) => (v == null ? "–" : pct(Number(v) * YEAR, 1)), bar: (v) => ({ frac: (Number(v) * YEAR) / 0.6, color: "#d65f1f" }) },
    { key: "beta", label: "Per 1% market", width: 98, align: "right", fmt: (v) => (v == null ? "–" : `${Number(v).toFixed(2)}%`) },
    { key: "own", label: "Risk of its own", width: 118, align: "right", fmt: (v) => pct(v) }, { key: "top10", label: "In 10 largest", width: 106, align: "right", fmt: (v) => pct(v) },
    { key: "largest", label: "Largest", width: 70, sort: "text", fmt: (v) => companyOf(Number(v))?.ticker ?? "" }, { key: "sector", label: "Main sector", width: 158, fmt: (v) => (v == null ? "" : SECTOR[Number(v)]) },
    { key: "day1", label: "Sells in a day", width: 112, align: "right", fmt: (v) => pct(v) }, { key: "turnover", label: "Traded, 1 quarter", width: 132, align: "right", fmt: (v) => pct(v) },
    { key: "as_of", label: "List for", width: 84, sort: "text" }, { key: "known_since", label: "Public", width: 84, sort: "text" },
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [names]);
  if (!f) return <Wait res={res}>Reading every fund's list…</Wait>;
  if (!f.n || !sum || !shown) return <div className="empty">The lists of holdings start with the last quarter of 2024 and became public from early 2025. Move the clock forward.</div>;
  const go = (id: unknown) => open(`PORT mgr:${id}`);
  return (
    <>
      <Note><b>Every manager with over $100 million in US-listed shares must publish what it holds, 45 days after each quarter. This measures all of them the same way.</b>{" "}
        “Moves a year” is the usual size of a year's ups and downs, from the risk model on PORT at the quarter's end. “Risk of its own” is the part that comes from its companies, not from the market, sectors or styles: high means it is picking, low means it is close to an index.
        {" "}“Sells in a day” counts only holdings it could sell completely in one day at a fifth of the trading on US exchanges, among those with volume figures. “Traded” is the smaller of what it bought and sold. Shorts, most options, bonds, foreign listings and cash are not in these lists, so a hedge fund's real risk can be very different. A few managers file wrong numbers; they are shown as filed.</Note>
      <div className="tele">
        <Cell big k="In these books" v={money(sum.total)} note={`${count(f.n)} managers`} /><Cell k="Typical moves a year" v={pct(sum.vol * YEAR, 1)} /><Cell k="Typical bad day, 1 in 20" v={pct(sum.vol * BAD, 1)} />
        <Cell k="Typical share in 10 largest" v={pct(sum.top)} /><Cell k={`Filed for ${sum.newest}`} v={count(sum.fresh)} note={`of ${count(f.n)}`} />
      </div>
      <div className="two mgrs">
        <Sky f={shown} onPick={go} />
        <section className="col"><div className="seg"><label>find <input value={find} onChange={(e) => { setFind(e.target.value); setSel(null); }} aria-label="Find a manager" /></label><span>{longDate(day)} · double-click a manager to open its book</span></div>
          {shown.n ? <Grid key={find} frame={shown} cols={cols} selected={sel} onSelect={setSel} onOpen={(r) => go(shown.get(r, shown.idx("manager")))} initialSort={{ key: "value", desc: true }} /> : <div className="empty">No manager matches “{find}”.</div>}</section>
      </div>
    </>
  );
}

const L = 46, R = 12, T = 20, B = 30;
/** Every manager as a dot: across, how much of the risk is its own; up, how much the book moves; size, money. */
function Sky({ f, onPick }: { f: Frame; onPick: (id: unknown) => void }) {
  const [box, { w, h }] = useBox<HTMLDivElement>(), cv = useRef<HTMLCanvasElement>(null), [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const dots = useMemo(() => {
    const own = f.floats("own"), vol = f.floats("vol"), v = f.floats("value"), k = f.idx("holder");
    return Array.from({ length: f.n }, (_, i) => ({ i, own: own[i], vol: vol[i] * YEAR, v: v[i], name: str(f.get(i, k)) })).filter((d) => d.vol > 0 && d.v > 0).sort((a, b) => b.v - a.v);
  }, [f]);
  const lo = 0.08, hi = 1, X = (x: number) => L + x * (w - L - R), Y = (y: number) => h - B - (Math.log(Math.max(lo, Math.min(hi, y)) / lo) / Math.log(hi / lo)) * (h - T - B), size = (v: number) => Math.max(1.3, Math.min(20, Math.sqrt(v / 1e9) * 0.42));
  const over = useMemo(() => {
    if (!at) return null;
    let best = null as (typeof dots)[number] | null, d0 = 12;
    for (const d of dots) { const e = Math.max(0, Math.hypot(X(d.own) - at.x, Y(d.vol) - at.y) - size(d.v)); if (e < d0 || (e === d0 && best && d.v < best.v)) { d0 = e; best = d; } }
    return best;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [at, dots, w, h]);
  useDraw(cv, w, h, (g) => {
    g.font = `11px ${FONT}`; g.lineWidth = 1;
    for (const y of [...logTicks(lo, hi)]) { const p = Math.round(Y(y)) + 0.5; g.strokeStyle = INK.line; g.beginPath(); g.moveTo(L, p); g.lineTo(w - R, p); g.stroke(); g.textAlign = "right"; g.fillStyle = INK.low; g.fillText(pct(y), L - 6, p); }
    for (const x of niceTicks(0, 1, Math.max(2, w / 110))) { const p = Math.round(X(x)) + 0.5; g.strokeStyle = INK.line; g.beginPath(); g.moveTo(p, T); g.lineTo(p, h - B); g.stroke(); g.textAlign = "center"; g.fillStyle = INK.low; g.fillText(pct(x), p, h - B + 10); }
    g.textAlign = "left"; g.fillStyle = INK.mid; g.fillText(clip(g, "BOOK MOVES A YEAR    dot size: money", w - L), L, 8); g.textAlign = "right"; g.fillText(clip(g, "RISK FROM ITS OWN COMPANIES, NOT THE MARKET OR SECTORS →", w - L), w - R, h - 7);
    for (const d of dots) { const r = size(d.v); orb(g, X(d.own), Y(d.vol), r, "#338ced", r > 3 ? 1 : 0.7); }
    g.globalAlpha = 1;
    // Names for the largest, where they fit.
    const used: [number, number, number][] = []; g.textAlign = "left";
    for (const d of dots.slice(0, 60)) { const x = X(d.own) + size(d.v) + 3, y = Y(d.vol), t = clip(g, d.name.replace(/,? (inc|llc|ltd|l\.?p\.?|corp|co|company|management|group)\b\.?/gi, "").trim(), 130), tw = g.measureText(t).width; if (x + tw > w || used.some(([a, b, c]) => Math.abs(b - y) < 11 && x < a + c && x + tw > a)) continue; used.push([x, y, tw]); g.lineWidth = 3; g.strokeStyle = "#000"; g.strokeText(t, x, y); g.fillStyle = INK.hi; g.fillText(t, x, y); if (used.length > 14) break; }
    if (!over) return;
    const x = X(over.own), y = Y(over.vol); g.strokeStyle = "#fff"; g.lineWidth = 1.5; g.beginPath(); g.arc(x, y, size(over.v) + 2, 0, 7); g.stroke();
    const lines = [over.name, `${money(over.v)} book`, `moves ${pct(over.vol, 1)} a year`, `${pct(over.own)} of that is its own companies`]; g.font = `12px ${FONT}`;
    const tw = Math.min(w - 8, Math.max(...lines.map((s) => g.measureText(s).width)) + 16), tx = Math.max(4, Math.min(x + 14, w - tw - 4)), ty = Math.max(2, Math.min(y + 14, h - 72));
    plate(g, tx, ty, tw, 68); g.lineWidth = 1; lines.forEach((s, i) => { g.fillStyle = i ? INK.ink : INK.hi; g.fillText(clip(g, s, tw - 12), tx + 8, ty + 12 + i * 15); });
  }, [dots, over]);
  return <div className="viz pick" ref={box} role="img" aria-label="Every manager by how much its book moves and how much of that is its own" onPointerLeave={() => setAt(null)} onClick={() => over && onPick(f.get(over.i, f.idx("manager")))}
    onPointerMove={(e) => { const r = box.current!.getBoundingClientRect(); setAt({ x: e.clientX - r.left, y: e.clientY - r.top }); }}><canvas ref={cv} /></div>;
}
