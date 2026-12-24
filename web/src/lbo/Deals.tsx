// DEALS: listed companies that were really bought for cash, read from the merger papers. Any of them opens in LBO as it stood the day before the news.
import { orb, plate } from "../viz/light";
import { useEffect, useMemo, useRef, useState } from "react";
import { lboText } from "../commands";
import { set, took, useScreen } from "../state";
import { Note } from "../Note";
import { Grid, type Col } from "../grid/Grid";
import { Cell } from "../viz/Book";
import { clip, FONT, INK, median, ms, niceTicks, timeTicks, useBox, useDraw } from "../viz/canvas";
import { Wait, type Common } from "../listed/parts";
import { count, longDate, money, num, pct, SERIES, sharePrice, signedPct, str } from "../format";
import type { Row } from "../db";

const FIRST = "2020-12-31";                                       // the engine's first rules
export function DealsScreen({ day, open, setMeta }: Common) {
  const res = useScreen("deals", ["deal"], { day }), f = res?.frame, [sel, setSel] = useState<number | null>(null), [who, setWho] = useState(0);
  const rows = useMemo(() => f?.rows() ?? [], [f]);
  useEffect(() => setMeta(f ? `${count(f.n)} deals · ${took(res!.ms)}` : ""), [f, res, setMeta]);
  const keep = useMemo(() => rows.map((_, i) => i).filter((i) => !who || (who === 1) === !!rows[i].buyer), [rows, who]);
  const shown = useMemo(() => (f ? { ...f, n: keep.length, get: (r: number, c: number) => f.get(keep[r], c), floats: (name: string) => { const a = f.floats(name); return Float32Array.from(keep, (i) => a[i]); }, rows: () => keep.map((i) => rows[i]) } as typeof f : null), [f, keep, rows]);
  const cols = useMemo((): Col[] => [
    { key: "known_since", label: "Filed", width: 84, sort: "text" }, { key: "ticker", label: "Ticker", width: 62, sort: "text" }, { key: "name", label: "Company", width: 220, sort: "text" },
    { key: "buyer", label: "Fund that bought it", width: 210, sort: "text", fmt: (v) => (v == null ? "" : str(v)) },
    { key: "was", label: "Was", width: 72, align: "right", fmt: sharePrice }, { key: "offer", label: "Paid", width: 72, align: "right", fmt: sharePrice },
    { key: "premium", label: "Above", width: 86, align: "right", fmt: (v) => signedPct(Number(v), 0), bar: (v) => ({ frac: Math.max(0, Number(v)) / 1.5, color: SERIES[0] }) },
    { key: "bill", label: "Whole bill", width: 82, align: "right", fmt: (v) => (v == null ? "–" : money(v)) }, { key: "ebitda", label: "EBITDA", width: 78, align: "right", fmt: (v) => (v == null ? "–" : money(v)) },
    { key: "equity", label: "Buyer's money", width: 104, align: "right", fmt: (v) => (v == null ? "" : money(v)) }, { key: "debt", label: "Loans", width: 74, align: "right", fmt: (v) => (v == null ? "" : money(v)) },
  ], []);
  if (!f || !shown) return <Wait res={res} />;
  if (!f.n) return <div className="empty">No cash buyout of a listed company in our data was public by {longDate(day)}. Move the clock forward.</div>;
  const go = (r: Row) => { if (str(r.eve) < FIRST) { open(`STOCK ${str(r.ticker)}`); return; } open(lboText(str(r.ticker), { BID: Math.max(0, Math.min(1, Number(r.premium))), LOAN: num(r.debt) ?? undefined })); set({ day: str(r.eve) }); };
  const funds = rows.filter((r) => r.buyer), mid = (a: Row[]) => (a.length ? median(a.map((r) => Number(r.premium))) : NaN), big = rows.reduce((a, r) => (Number(r.bill) > Number(a.bill) ? r : a));
  return (
    <>
      <Note><b>Listed companies bought whole, for cash, from the papers sent to their shareholders. Open one to stand where the buyer stood, the day before the news.</b>{" "}
        LBO then draws its futures using only what was public that evening. The price before the news comes from the papers or the last close before them. “Above” is what the buyer paid over that price.
        {" "}A program read these papers, so some details may be wrong, and deals it could not read with confidence are left out: this is a sample, not every deal. A fund is named only where the papers name one clearly. The split between loans and the buyer's own money is public for few of them.</Note>
      <div className="tele">
        <Cell big k="Deals" v={count(f.n)} note={`${count(funds.length)} by buyout funds`} /><Cell k="Middle price, funds" v={signedPct(mid(funds), 0)} note="over the share price" /><Cell k="Middle price, others" v={signedPct(mid(rows.filter((r) => !r.buyer)), 0)} />
        <Cell k="Largest" v={money(big.bill)} note={str(big.name)} />
      </div>
      <div className="two mgrs">
        <Sky rows={shown.rows()} onPick={go} />
        <section className="col"><div className="seg">{["All", "Buyout funds", "Other cash buyers"].map((t, i) => <button key={t} aria-pressed={who === i} onClick={() => { setWho(i); setSel(null); }}>{t}</button>)}<span>double-click a deal to replay it</span></div>
          <Grid key={who} frame={shown} cols={cols} selected={sel} onSelect={setSel} onOpen={(r) => go(shown.rows()[r])} initialSort={{ key: "known_since", desc: true }} /></section>
      </div>
    </>
  );
}

const L = 46, R = 14, T = 22, B = 22, LO = -0.25, HI = 1.5;
function Sky({ rows, onPick }: { rows: Row[]; onPick: (r: Row) => void }) {
  const [box, { w, h }] = useBox<HTMLDivElement>(), cv = useRef<HTMLCanvasElement>(null), [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const dots = useMemo(() => rows.map((r) => ({ r, x: ms(r.known_since), y: Math.max(LO, Math.min(HI, Number(r.premium))), v: Number(r.bill) || 0, fund: !!r.buyer })).sort((a, b) => b.v - a.v), [rows]);
  const [a, b] = useMemo(() => { const x = dots.map((d) => d.x), lo = Math.min(...x), hi = Math.max(...x), p = Math.max(864e5 * 20, (hi - lo) * 0.03); return [lo - p, hi + p]; }, [dots]);
  const X = (x: number) => L + ((x - a) / (b - a)) * (w - L - R), Y = (y: number) => h - B - ((y - LO) / (HI - LO)) * (h - T - B), size = (v: number) => Math.max(2.5, Math.min(26, Math.sqrt(v / 1e9) * 3.2));
  const over = useMemo(() => {
    if (!at) return null;
    let best = null as (typeof dots)[number] | null, d0 = 12;
    for (const d of dots) { const e = Math.max(0, Math.hypot(X(d.x) - at.x, Y(d.y) - at.y) - size(d.v)); if (e < d0 || (e === d0 && best && d.v < best.v)) { d0 = e; best = d; } }
    return best;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [at, dots, w, h]);
  useDraw(cv, w, h, (g) => {
    g.font = `11px ${FONT}`; g.lineWidth = 1;
    for (const y of niceTicks(LO, HI, Math.max(3, h / 45))) { const p = Math.round(Y(y)) + 0.5; g.strokeStyle = y === 0 ? INK.axis : INK.line; g.beginPath(); g.moveTo(L, p); g.lineTo(w - R, p); g.stroke(); g.textAlign = "right"; g.fillStyle = INK.low; g.fillText(y >= HI ? "+150%+" : signedPct(y, 0), L - 5, p); }
    for (const t of timeTicks(a, b, w - L - R)) { const p = Math.round(X(t.t)) + 0.5; if (p < L || p > w - R) continue; g.strokeStyle = INK.line; g.beginPath(); g.moveTo(p, T); g.lineTo(p, h - B); g.stroke(); g.textAlign = "center"; g.fillStyle = t.year ? INK.mid : INK.low; g.fillText(t.label, p, h - 9); }
    let lx = L; g.textAlign = "left";
    for (const [i, t] of ["bought by a buyout fund", "other cash buyers"].entries()) { g.fillStyle = SERIES[i ? 0 : 1]; g.beginPath(); g.arc(lx + 4, 9, 4, 0, 7); g.fill(); g.fillStyle = INK.mid; g.fillText(t, lx + 13, 9); lx += g.measureText(t).width + 30; }
    if (w - lx > 250) g.fillText(clip(g, "PAID ABOVE THE SHARE PRICE    dot size: whole bill", w - lx), lx, 9);
    for (const d of dots) { const c = SERIES[d.fund ? 1 : 0]; orb(g, X(d.x), Y(d.y), size(d.v), c); }
    g.globalAlpha = 1;
    const used: [number, number, number][] = [];
    for (const d of dots.slice(0, 24)) { const x = X(d.x) + size(d.v) + 3, y = Y(d.y), t = str(d.r.ticker), tw = g.measureText(t).width; if (x + tw > w || used.some(([p, q, r]) => Math.abs(q - y) < 11 && x < p + r + 4 && p < x + tw + 4)) continue; used.push([x, y, tw]); g.fillStyle = INK.ink; g.fillText(t, x, y); }
    if (!over) return;
    const r = over.r, x = X(over.x), y = Y(over.y); g.strokeStyle = "#fff"; g.lineWidth = 1.5; g.beginPath(); g.arc(x, y, size(over.v) + 2, 0, 7); g.stroke(); g.lineWidth = 1;
    const lines = [str(r.name), r.buyer ? `bought by ${str(r.buyer)}` : "", `${sharePrice(r.offer)} a share, ${signedPct(Number(r.premium), 0)}`, over.v ? `${money(over.v)} whole bill` : "", Number(r.ebitda) > 0 && over.v ? `${(over.v / Number(r.ebitda)).toFixed(1)}× EBITDA` : "", `filed ${str(r.known_since)}`, "click to replay"].filter(Boolean);
    g.font = `12px ${FONT}`; const tw = Math.min(w - 8, Math.max(...lines.map((s) => g.measureText(s).width)) + 16), th = lines.length * 15 + 8, tx = Math.max(4, x + 14 + tw > w ? x - 14 - tw : x + 14), ty = Math.max(2, Math.min(y + 10, h - th - 4));
    plate(g, tx, ty, tw, th); g.lineWidth = 1; g.textAlign = "left"; lines.forEach((s, i) => { g.fillStyle = i ? INK.ink : INK.hi; g.fillText(clip(g, s, tw - 12), tx + 8, ty + 12 + i * 15); });
  }, [dots, over, a, b]);
  return <div className="viz pick" ref={box} role="img" aria-label={`${rows.length} buyouts by date and by price paid above the market; median ${pct(median(dots.map((d) => d.y)))}`} onPointerLeave={() => setAt(null)} onClick={() => over && onPick(over.r)}
    onPointerMove={(e) => { const r = box.current!.getBoundingClientRect(); setAt({ x: e.clientX - r.left, y: e.clientY - r.top }); }}><canvas ref={cv} /></div>;
}
