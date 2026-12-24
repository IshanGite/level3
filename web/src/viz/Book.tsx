// BOOK: "Level 3" market data shows every order resting in an exchange's book. These assets have no
// exchange, so this builds the book from the only quotes that exist: what each holder filed.
// A value rests from the day it is public until its holder files again, and fades as it ages.
import { beam, brackets, column, plate } from "./light";
import { Roll } from "../Roll";
import { means } from "../glossary";
import { useEffect, useMemo, useRef, useState } from "react";
import { took, useScreen } from "../state";
import { findAsset } from "../directory";
import { Proof } from "../Proof";
import { Note } from "../Note";
import { count, longDate, money, price, sharePrice, signedPct, str } from "../format";
import { Surface } from "./Surface";
import { rgb, clip, DAY, FONT, ICE, INK, iso, isUnitPrice, median, ms, logTicks, niceTicks, timeTicks, useBox, useDraw } from "./canvas";

type Order = {
  holder: string; name: string; line: string; cls: string; v: number; qty: number; usd: number;
  from: number; to: number; asOf: string; known: string; cik: unknown; acc: unknown; form: unknown;
};
const L = 52, B = 18, FLOW = 30, STALE = 200;

export function BookScreen({ day, query, setMeta }: { day: string; query: string; setMeta: (m: string) => void }) {
  const hit = findAsset(day, query);
  const kind = hit?.key.split(":")[0] as "loan" | "share" | "bank" | undefined;
  const res = useScreen(hit && kind !== "bank" ? "book" : null, [kind === "loan" ? "loan" : "share"], { day, asset: hit?.key ?? "" });
  useEffect(() => setMeta(res?.frame ? `${count(res.frame.n)} orders · ${took(res.ms)}` : res?.error ? "error" : ""), [res, setMeta]);
  const orders = useMemo<Order[]>(() => (res?.frame?.rows() ?? []).map((r) => ({
    holder: str(r.holder), name: str(r.holder_name), line: str(r.line), cls: str(r.class), v: Number(r.value), qty: Number(r.weight), usd: Number(r.dollars),
    from: ms(r.known_since), to: ms(r.rests_until), asOf: str(r.as_of), known: str(r.known_since), cik: r.cik, acc: r.accession, form: r.form,
  })), [res]);
  if (!hit) return <div className="empty">Nothing called <b>{query}</b> is public by {longDate(day)}.</div>;
  if (kind === "bank") return <div className="empty">A bank files one figure for itself, so there is no book. Try <b>MARK {hit.name}</b>.</div>;
  if (res?.error) return <div className="empty"><b>Query failed.</b><br />{res.error}</div>;
  if (!res) return <div className="empty">Reading filings…</div>;
  if (!orders.length) return <div className="empty">No holder had filed a value for <b>{hit.name}</b> by {longDate(day)}.</div>;
  return <BookView orders={orders} day={res.day} name={hit.name} loan={kind === "loan"} />;
}

function BookView({ orders, day, name, loan }: { orders: Order[]; day: string; name: string; loan: boolean }) {
  const [box, { w, h }] = useBox<HTMLDivElement>();
  const base = useRef<HTMLCanvasElement>(null), over = useRef<HTMLCanvasElement>(null);
  const [zoom, setZoom] = useState<[number, number] | null>(null);
  const [mouse, setMouse] = useState<{ x: number; y: number } | null>(null);
  const [level, setLevel] = useState<number | null>(null);     // a price the reader clicked
  const [proof, setProof] = useState<Order | null>(null);
  const [solid, setSolid] = useState(true);
  const fmt = loan ? (v: number) => price(v) : sharePrice;

  const now = ms(day), first = Math.min(...orders.map((o) => o.from));
  const t0 = Math.min(first, now - 120 * DAY), t1 = now;
  const LAD = Math.min(250, Math.max(150, w * 0.3));
  const pw = Math.max(10, w - L - LAD), ph = Math.max(10, h - B - FLOW - 8);

  const live = useMemo(() => orders.filter((o) => o.from <= now && o.to > now), [orders, now]);
  const sorted = useMemo(() => {                              // what sets the scale: real prices only
    const s = orders.map((o) => o.v).sort((a, b) => a - b), m = median(s);
    return loan ? s : s.filter((v) => !isUnitPrice(v, m));
  }, [orders, loan]);
  const stats = useMemo(() => {
    const all = live.map((o) => o.v), m = median(all), v = loan ? all : all.filter((x) => !isUnitPrice(x, m));
    const usd = live.reduce((a, o) => a + o.usd, 0);
    const by = new Map<string, number>();
    live.forEach((o) => by.set(o.name, (by.get(o.name) ?? 0) + o.usd));
    const top = [...by].sort((a, b) => b[1] - a[1])[0];
    const old = median(live.map((o) => (now - ms(o.asOf)) / DAY));
    return { hi: Math.max(...v), lo: Math.min(...v), mid: median(v), usd, holders: new Set(live.map((o) => o.holder)).size, top, old };
  }, [live, now, loan]);

  // Share classes can convert at different rates (SpaceX preferred: ten common shares each) and stocks
  // split, so filed prices can sit whole multiples apart. Then the axis is logarithmic, and the
  // high-low spread is not shown, because it would compare unlike things.
  const log = useMemo(() => {
    const s = sorted;
    return !loan && s[Math.floor(s.length * 0.98)] / Math.max(1e-9, s[Math.floor(s.length * 0.02)]) > 6;
  }, [sorted, loan]);
  const mixed = !loan && stats.hi / stats.lo > 3;
  const f = (v: number) => (log ? Math.log(Math.max(v, 1e-9)) : v), inv = (u: number) => (log ? Math.exp(u) : u);

  // Price window: the middle 98% of all values, so one misprint cannot squash the picture.
  const auto = useMemo<[number, number]>(() => {
    const s = sorted;
    let lo = s[Math.floor(s.length * 0.01)], hi = s[Math.min(s.length - 1, Math.floor(s.length * 0.99))];
    if (log) return [lo / 1.15, hi * 1.15];
    const pad = Math.max((hi - lo) * 0.08, Math.abs(hi) * 0.01, 1e-9);
    lo -= pad; hi += pad;
    return [Math.max(0, lo), hi];
  }, [sorted, log]);
  const [lo, hi] = zoom ?? auto;
  const frac = (v: number) => (f(hi) - f(v)) / (f(hi) - f(lo)), unfrac = (u: number) => inv(f(hi) - u * (f(hi) - f(lo)));   // 0 at the top
  const X = (t: number) => L + ((t - t0) / (t1 - t0)) * pw, Y = (v: number) => 4 + frac(v) * ph;
  const V = (y: number) => unfrac((y - 4) / ph), T = (x: number) => t0 + ((x - L) / pw) * (t1 - t0);

  // The ladder: live orders in price buckets, aligned with the chart's own axis.
  const rung = 15, rungs = Math.max(1, Math.floor(ph / rung));
  const ladder = useMemo(() => {
    const out = Array.from({ length: rungs }, () => ({ usd: 0, orders: [] as Order[] }));
    for (const o of live) {
      const k = Math.floor(frac(o.v) * rungs);
      if (k >= 0 && k < rungs) { out[k].usd += o.usd; out[k].orders.push(o); }
    }
    return out;
  }, [live, lo, hi, rungs]);
  const midRung = Math.floor(frac(stats.mid) * rungs);

  // Per half-pixel column: dollars at each price, and the high, median and low value on that day.
  const field = useMemo(() => {
    const C = Math.max(2, Math.ceil(pw / 2)), R = Math.max(2, Math.ceil(ph / 2));
    const a = new Float32Array(C * R), cols: number[][] = Array.from({ length: C }, () => []);
    const kernel = [0.25, 0.75, 1, 0.75, 0.25];
    for (const o of orders) {
      const x0 = Math.max(0, Math.floor(((o.from - t0) / (t1 - t0)) * C)), x1 = Math.min(C, Math.ceil(((o.to - t0) / (t1 - t0)) * C));
      const y = Math.round(frac(o.v) * (R - 1)), born = ms(o.asOf);
      for (let x = x0; x < x1; x++) {
        cols[x].push(o.v);
        const t = t0 + (x / C) * (t1 - t0), fade = 1 - 0.65 * Math.min(1, (t - born) / (STALE * DAY));
        for (let k = -2; k <= 2; k++) { const r = y + k; if (r >= 0 && r < R) a[r * C + x] += o.usd * fade * kernel[k + 2]; }
      }
    }
    const nz = Array.from(a).filter((v) => v > 0).sort((x, y) => x - y);
    const top = nz.length ? nz[Math.floor(nz.length * 0.995)] : 1, floor = nz.length ? Math.max(top / 3000, nz[Math.floor(nz.length * 0.03)]) : 1;
    return { C, R, a, top, floor, line: cols.map((c) => (c.length ? [Math.max(...c), median(c), Math.min(...c)] : null)) };
  }, [orders, pw, ph, lo, hi, t0, t1]);

  useDraw(base, w, h, (g) => {
    g.fillStyle = INK.bg; g.fillRect(0, 0, w, h);
    const { C, R, a, top, floor, line } = field;
    const img = new ImageData(C, R), span = Math.log(top / floor) || 1;
    for (let i = 0; i < a.length; i++) {
      const t = a[i] <= 0 ? 0 : Math.min(1, 0.16 + 0.84 * Math.max(0, Math.log(a[i] / floor) / span)), k = Math.round(t * 255) * 3;
      img.data[i * 4] = ICE[k]; img.data[i * 4 + 1] = ICE[k + 1]; img.data[i * 4 + 2] = ICE[k + 2]; img.data[i * 4 + 3] = t ? 255 : 0;
    }
    const tmp = new OffscreenCanvas(C, R);
    tmp.getContext("2d")!.putImageData(img, 0, 0);
    g.font = `11px ${FONT}`;
    for (const v of log ? logTicks(lo, hi) : niceTicks(lo, hi, Math.max(3, ph / 46))) {
      g.fillStyle = INK.line; g.fillRect(L, Math.round(Y(v)), pw, 1);
      g.fillStyle = INK.mid; g.textAlign = "right"; g.fillText(fmt(v), L - 6, Y(v));
    }
    for (const k of timeTicks(t0, t1, pw)) {
      g.fillStyle = k.year ? INK.axis : INK.line; g.fillRect(Math.round(X(k.t)), 4, 1, ph + FLOW + 4);
      g.fillStyle = k.year ? INK.ink : INK.low; g.textAlign = "left"; g.fillText(k.label, X(k.t) + 3, h - 8);
    }
    g.imageSmoothingEnabled = false;
    g.drawImage(tmp, L, 4, pw, ph);
    // Highest, median and lowest value on each day.
    [0, 2, 1].forEach((j) => {
      g.strokeStyle = j === 1 ? "#ffffff" : "#ffffff55"; g.lineWidth = j === 1 ? 1.5 : 1;
      g.beginPath();
      let on = false;
      line.forEach((c, x) => {
        if (!c) { on = false; return; }
        const px = L + (x / C) * pw, py = Math.max(4, Math.min(4 + ph, Y(c[j])));
        if (on) g.lineTo(px, py); else g.moveTo(px, py);
        on = true;
      });
      g.stroke();
    });
    // Filings per week.
    const per = new Map<number, number>();
    orders.forEach((o) => { const k = Math.floor((o.from - t0) / (7 * DAY)); per.set(k, (per.get(k) ?? 0) + 1); });
    const most = Math.max(...per.values()), fy = 8 + ph + FLOW, bw = Math.max(1, (pw * 7 * DAY) / (t1 - t0) - 1);
    per.forEach((n, k) => { const bh = Math.max(3, Math.sqrt(n / most) * (FLOW - 4)), x = X(t0 + k * 7 * DAY); column(g, x, Math.max(1, Math.min(bw, L + pw - x, 5)), fy, fy - bh, "#338ced"); });
    g.fillStyle = INK.axis; g.fillRect(L, fy, pw, 1);
    g.fillStyle = INK.low; g.textAlign = "right"; g.fillText("FILED", L - 6, fy - 6);
    // The ladder.
    const lx = L + pw, most$ = Math.max(1, ...ladder.map((r) => r.usd)), barMax = LAD - 118;
    g.fillStyle = "#ffffff"; g.fillRect(lx, 4, 1, ph);
    ladder.forEach((r, k) => {
      const y = 4 + (k * ph) / rungs, rh = ph / rungs, mid = k === midRung;
      if (mid) { brackets(g, lx + 3, y, LAD - 5, rh, 5); }
      else if (r.orders.length) { g.fillStyle = "#1c2227"; g.fillRect(lx + 60, Math.round(y + rh) - 1, LAD - 66, 1); }
      g.textAlign = "right";
      g.fillStyle = mid ? INK.hi : r.orders.length ? INK.ink : "#39424a";
      g.fillText(fmt(mid ? stats.mid : unfrac((k + 0.5) / rungs)), lx + 54, y + rh / 2 + 0.5);
      if (!r.orders.length) return;
      beam(g, lx + 60, lx + 60 + Math.max(3, (r.usd / most$) * barMax), y + rh / 2, Math.max(3, Math.min(9, rh - 7)), mid ? "#8acbf1" : "#338ced");
      g.fillStyle = mid ? INK.hi : INK.mid;
      g.fillText(money(r.usd).replace("$", ""), lx + LAD - 6, y + rh / 2 + 0.5);
    });
    g.fillStyle = INK.low; g.textAlign = "right";
    g.fillText("PRICE", lx + 54, 4 + ph + 12); g.fillText("$ HELD", lx + LAD - 6, 4 + ph + 12);
  }, [field, ladder, midRung, lo, hi]);

  // The same book as a landscape: time across, price into the page, dollars as height. Each filing is smoothed over a few price steps.
  const land = useMemo(() => {
    const C = Math.max(24, Math.min(132, Math.round((t1 - t0) / (6 * DAY)))), R = 56, v = new Float32Array(C * R), wide = 1.5, days: number[][] = Array.from({ length: C }, () => []);
    for (const o of orders) {
      const y = (1 - frac(o.v)) * (R - 1), born = ms(o.asOf);
      if (y < -3 || y > R + 2) continue;
      for (let c = Math.max(0, Math.ceil(((o.from - t0) / (t1 - t0)) * (C - 1))); c < C; c++) {
        const t = t0 + (c / (C - 1)) * (t1 - t0);
        if (t >= o.to) break;
        days[c].push(o.v);
        const usd = o.usd * (1 - 0.65 * Math.min(1, Math.max(0, t - born) / (STALE * DAY)));
        for (let r = Math.max(0, Math.floor(y - 5)); r <= Math.min(R - 1, Math.ceil(y + 5)); r++) v[r * C + c] += (usd * Math.exp(-(((r - y) / wide) ** 2) / 2)) / (wide * Math.sqrt(2 * Math.PI));
      }
    }
    const top = v.reduce((a, b) => Math.max(a, b), 0) || 1;
    const x = timeTicks(t0, t1, 900).filter((k) => k.year || k.label === "JUL").map((k) => ({ at: ((k.t - t0) / (t1 - t0)) * (C - 1) + 0.5, label: k.year ? k.label : `Jul ${new Date(k.t).getUTCFullYear()}` }));
    const y = (log ? logTicks(lo, hi) : niceTicks(lo, hi, 5)).map((q) => ({ at: (1 - frac(q)) * (R - 1) + 0.5, label: fmt(q) }));
    return { C, R, v, top, x, y, path: { pts: days.map((d, c): [number, number] => [c + 0.5, d.length ? (1 - frac(median(d))) * (R - 1) + 0.5 : NaN]), label: "median" },
      rise: (q: number) => Math.sqrt(Math.max(0, q) / top), color: (q: number) => rgb(ICE, 0.05 + 0.87 * Math.sqrt(Math.max(0, q) / top)), z: [0, 0.1, 0.25, 0.5, 1].map((f) => ({ at: Math.sqrt(f), label: f ? money(f * top) : "0" })) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orders, lo, hi, t0, t1, log]);

  // The crosshair is on its own layer, so moving the mouse never redraws the book.
  const inPlot = mouse && mouse.x > L && mouse.x < L + pw && mouse.y > 4 && mouse.y < 4 + ph ? mouse : null;
  const near = useMemo(() => {
    if (!inPlot) return [];
    const t = T(inPlot.x);
    return orders.filter((o) => o.from <= t && o.to > t).map((o) => ({ o, d: Math.abs(Y(o.v) - inPlot.y) })).filter((x) => x.d < 7).sort((a, b) => b.o.usd - a.o.usd).map((x) => x.o);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mouse, field]);
  useDraw(over, w, h, (g) => {
    if (level != null) {
      g.strokeStyle = "#ffffff"; g.setLineDash([2, 3]); g.beginPath(); g.moveTo(L, Y(level)); g.lineTo(w, Y(level)); g.stroke(); g.setLineDash([]);
    }
    if (!mouse || mouse.y > 4 + ph) return;
    g.font = `11px ${FONT}`;
    g.fillStyle = "#ffffff66";
    g.fillRect(L, Math.round(mouse.y), w - L, 1);
    if (inPlot) g.fillRect(Math.round(mouse.x), 4, 1, ph + FLOW + 4);
    plate(g, 0, mouse.y - 9, L - 2, 18); g.lineWidth = 1;
    g.fillStyle = "#fff"; g.textAlign = "right"; g.fillText(fmt(V(mouse.y)), L - 7, mouse.y + 0.5);
    if (!inPlot) return;
    const d = iso(T(mouse.x)), dx = Math.min(w - 40, mouse.x); plate(g, dx - 39, h - B + 1, 78, 17); g.lineWidth = 1;
    g.fillStyle = "#fff"; g.textAlign = "center"; g.fillText(d, dx, h - B + 10);
    if (!near.length) return;
    const lines = near.slice(0, 5), tw = 268, th = 24 + lines.length * 13;
    const tx = mouse.x + tw + 16 > L + pw ? mouse.x - tw - 12 : mouse.x + 12, ty = Math.min(Math.max(6, mouse.y - th / 2), 4 + ph - th);
    plate(g, tx, ty, tw, th); g.lineWidth = 1;
    g.textAlign = "left"; g.fillStyle = INK.mid;
    g.fillText(`${near.length} RESTING HERE · ${money(near.reduce((a, o) => a + o.usd, 0))}`, tx + 8, ty + 11);
    lines.forEach((o, i) => {
      g.fillStyle = INK.hi; g.textAlign = "left"; g.fillText(clip(g, o.name, 146), tx + 8, ty + 25 + i * 13);
      g.textAlign = "right"; g.fillText(fmt(o.v), tx + 206, ty + 25 + i * 13); g.fillStyle = INK.mid; g.fillText(money(o.usd), tx + tw - 8, ty + 25 + i * 13);
    });
  }, [mouse, near, level, lo, hi]);

  // Wheel zooms the price axis around the cursor. Registered by hand because React's wheel listener is passive.
  const zoomer = useRef<(e: WheelEvent) => void>(() => {});
  zoomer.current = (e) => {
    e.preventDefault();
    const v = V(e.clientY - box.current!.getBoundingClientRect().top), k = Math.exp(Math.max(-60, Math.min(60, e.deltaY)) * 0.004);
    const a = inv(f(v) - (f(v) - f(lo)) * k), b = inv(f(v) + (f(hi) - f(v)) * k), size = (f(b) - f(a)) / (f(auto[1]) - f(auto[0]));
    if (size > 0.02 && size < 4) setZoom([Math.max(0, a), b]);
  };
  useEffect(() => {
    const el = box.current!, on = (e: WheelEvent) => zoomer.current(e);
    el.addEventListener("wheel", on, { passive: false });
    return () => el.removeEventListener("wheel", on);
  }, [box]);

  const picked = level == null ? [] : live.filter((o) => Math.abs(Y(o.v) - Y(level)) <= rung / 2).sort((a, b) => b.usd - a.usd);
  const pos = (e: React.MouseEvent) => { const r = box.current!.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  return (
    <>
      <Note>
        {log && <><b>Prices are per share as filed.</b> Share classes that convert at different rates, and stock splits, put them whole multiples apart, so the scale is logarithmic. </>}
        <b>An order book for something that does not trade.</b> Every holder's filed value rests at its price until that holder files again, or for {STALE} days. Higher and brighter is more money, fading with age. The white line is the median.
        In 3D, drag to turn and scroll to zoom. In the flat view, scroll to zoom the price, double-click to reset, and click a level to see who is there.
      </Note>
      <div className="tele">
        <Cell k={name} v={live.length ? fmt(stats.mid) : "–"} big note="median" />
        <Cell k="High" v={live.length ? fmt(stats.hi) : "–"} /><Cell k="Low" v={live.length ? fmt(stats.lo) : "–"} />
        <Cell k="Spread" v={mixed ? "n/a" : live.length ? signedPct(stats.hi / stats.lo - 1).replace("+", "") : "–"} />
        <Cell k="Holders" v={count(stats.holders)} /><Cell k={loan ? "Loan value" : "Value held"} v={money(stats.usd)} />
        <Cell k="Biggest" v={stats.top ? `${((stats.top[1] / stats.usd) * 100).toFixed(0)}%` : "–"} note={stats.top?.[0]} />
        <Cell k="Typical age" v={live.length ? `${stats.old.toFixed(0)}d` : "–"} />
      </div>
      <div className="surf">
        {solid && <Surface only cols={land.C} rows={land.R} v={land.v} color={land.color} lift={land.rise} z={land.z} fmt={money} rings={16} every={[Math.max(2, Math.round(land.C / 26)), 4]} x={land.x} y={land.y} path={land.path}
          title="Time across, price into the page, height is money at that price" label={`${name}: money at each price through time`}
          tip={(c, r, q) => [`${money(q)} around ${fmt(unfrac(1 - r / (land.R - 1)))}`, iso(t0 + (c / (land.C - 1)) * (t1 - t0)), "click for who is there"]} onPick={(_, r) => { setLevel(unfrac(1 - r / (land.R - 1))); setSolid(false); }} />}
      <div className="viz" ref={box} style={solid ? { visibility: "hidden", position: "absolute", inset: 0 } : undefined} role="img" aria-label={`${name}: ${stats.holders} holders between ${fmt(stats.lo)} and ${fmt(stats.hi)}, median ${fmt(stats.mid)}`}
        onMouseMove={(e) => setMouse(pos(e))} onMouseLeave={() => setMouse(null)} onDoubleClick={() => { setZoom(null); setLevel(null); }}
        onClick={(e) => { const p = pos(e); if (p.x > L && p.y < 4 + ph) setLevel(p.x > L + pw ? unfrac((Math.floor((p.y - 4) / (ph / rungs)) + 0.5) / rungs) : V(p.y)); }}>
        <canvas ref={base} /><canvas ref={over} />
      </div>
        <div className="turn">{(["3D", "Flat"] as const).map((k) => <button key={k} aria-pressed={(k === "3D") === solid} onClick={() => setSolid(k === "3D")}>{k}</button>)}</div>
      </div>
      {level != null && !proof && (
        <div className="lvl">
          <header><b>{fmt(level)}</b> {picked.length ? `${picked.length} order${picked.length > 1 ? "s" : ""} resting here now` : "nothing resting here now"}<button onClick={() => setLevel(null)} aria-label="Close">✕</button></header>
          {picked.slice(0, 40).map((o, i) => <button key={i} onClick={() => setProof(o)}><span>{o.name}</span><span>{o.line || o.cls}</span><span>{fmt(o.v)}</span><span>{money(o.usd)}</span><span>{o.known}</span></button>)}
        </div>
      )}
      {proof && <Proof onClose={() => setProof(null)} p={{
        title: `${proof.name} on ${name}`,
        lines: [["As filed", proof.line || name], [loan ? "Face amount held" : "Shares held", loan ? money(proof.qty) : count(proof.qty)], ["Value reported", money(proof.usd)]],
        result: [loan ? "Value ÷ face × 100" : "Value ÷ shares", fmt(proof.v)], cik: proof.cik, accession: proof.acc, filed: proof.known, form: proof.form, asOf: proof.asOf, filer: proof.name,
      }} />}
    </>
  );
}

export function Cell({ k, v, note, big }: { k: string; v: string; note?: string; big?: boolean }) {
  const plain = means(k);
  return <div className={big ? "big" : ""} title={plain}><span className={plain ? "term" : ""}>{k}</span><Roll v={v} />{note && <i title={note}>{note}</i>}</div>;
}
