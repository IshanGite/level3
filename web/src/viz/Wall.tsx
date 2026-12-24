// WALL: a whole market as a ledger. One readable row per borrower (or bank): its history hangs below par, its number stands beside it.
// The strip on the right is every row at once, and says which ones are on screen.
import { useEffect, useMemo, useRef, useState } from "react";
import { took, useScreen } from "../state";
import type { Open } from "../screens/Screens";
import { count, longDate, pct, price } from "../format";
import { clip, FONT, INK, iso, median, ms, timeTicks, useBox, useDraw } from "./canvas";
import { useCursor, useGrow } from "./cursor";
import { brackets, orb, rgba, veil } from "./light";
import { banks, loans, WEEK, type Line } from "./market";

const ICE = "#5cb6f0", PALE = "#d3dde3", EMBER = "#ff8a4a", RH = 30, MAP = 40;
export type Order = "worst" | "fell" | "rose" | "name";
/** The rows to list: `low` means a small number is the bad end (a loan's value), not a large one (a bank's loss). Rows no longer valued always come last. */
export function arrange(rows: Line[], order: Order, low: boolean, worse: number | null, find: string): Line[] {
  const want = find.trim().toLowerCase(), s = low ? 1 : -1, end = (v: number) => (Number.isNaN(v) ? Infinity : v);
  const out = rows.filter((r) => (!want || r.name.toLowerCase().includes(want)) && (worse === null || (low ? r.now < worse : r.now >= worse)));
  if (order === "worst") return out;                                       // already worst first
  if (order === "name") return out.sort((a, b) => a.name.localeCompare(b.name));
  const way = order === "fell" ? s : -s;
  return out.sort((a, b) => { const x = end((a.now - a.year) * way), y = end((b.now - b.year) * way); return x === y ? 0 : x - y; });
}

export function WallScreen({ day, kind, open, setMeta }: { day: string; kind: "loan" | "bank"; open: Open; setMeta: (m: string) => void }) {
  const loan = kind === "loan", res = useScreen(loan ? "wall" : "wallbank", [kind], loan ? { day } : { day, min_assets: 10e9 }), now = ms(res?.day || day);
  const [box, { w, h }] = useBox<HTMLDivElement>(), cv = useRef<HTMLCanvasElement>(null), [top, setTop] = useState(0), [on, setOn] = useState(-1), [at, setAt] = useCursor(true);
  const [order, setOrder] = useState<Order>("worst"), [worse, setWorse] = useState<number | null>(null), [find, setFind] = useState("");
  const data = useMemo(() => { const f = res?.frame; return !f || !f.n ? null : loan ? loans(f.rows(), now) : banks(f.rows(), now); }, [res, now, loan]);
  const alive = useMemo(() => data?.rows.filter((r) => !Number.isNaN(r.now)) ?? [], [data]), rows = useMemo(() => (data ? arrange(data.rows, order, loan, worse, find) : []), [data, order, loan, worse, find]);
  useEffect(() => setMeta(res?.frame ? `${count(alive.length)} valued now, ${count((data?.rows.length ?? 0) - alive.length)} no longer · ${took(res.ms)}` : ""), [res, data, alive, setMeta]);
  useEffect(() => { box.current?.scrollTo({ top: 0 }); setTop(0); setOn(-1); }, [order, worse, find, box]);
  const grow = useGrow(!!data && w > 0, 900), cuts = loan ? [90, 70] : [0.25, 1];

  const narrow = w < 430, NAME = Math.min(230, Math.max(112, w * 0.29)), NUM = narrow ? 58 : 118, HEAD = 62, x0 = NAME + 8, pw = Math.max(10, w - x0 - NUM - MAP), N = data?.N ?? 2, t0 = data?.t0 ?? 0;
  const X = (i: number) => x0 + (i / (N - 1)) * pw, bad = (v: number) => (loan ? Math.max(0, Math.min(1, (100 - v) / 60)) : Math.max(0, Math.min(1, v))) ** 0.72;
  const fmt = (v: number) => (Number.isNaN(v) ? "–" : loan ? price(v) : pct(v)), tone = (v: number) => (Number.isNaN(v) ? "#6f7c87" : loan ? (v < 90 ? EMBER : v < 97 ? PALE : ICE) : v >= 0.25 ? EMBER : v >= 0.1 ? PALE : ICE);
  const wk = at !== null && data ? Math.round((at - t0) / WEEK) : -1, then = wk >= 0 && wk < N - 1;             // the week under the pointer; the numbers follow it
  const tall = Math.max(0, h - HEAD), full = rows.length * RH + 6, MAPX = w - MAP + 10, mapH = Math.max(1, tall - 10), step = mapH / Math.max(1, rows.length);
  useDraw(cv, w, h, (g) => {
    if (!data) return;
    const { share } = data, ticks = timeTicks(t0, now, pw).filter((k) => k.year), xt = (t: number) => x0 + ((t - t0) / (now - t0)) * pw;
    const first = Math.max(0, Math.floor(top / RH)), end = Math.min(rows.length, Math.ceil((top + tall) / RH)), wide = grow * pw;
    g.save(); g.beginPath(); g.rect(0, HEAD, w, tall); g.clip();
    for (const k of ticks) { g.fillStyle = "#1b2126"; g.fillRect(Math.round(xt(k.t)), HEAD, 1, tall); }
    for (let q = first; q < end; q++) {
      const r = rows[q], y = HEAD + q * RH - top, par = y + 6, deep = RH - 9, hot = q === on, mid = y + RH / 2 + 1, v = then ? r.vals[wk] : r.now;
      // The history: threads hanging from par to that week's value, and the value itself as a lit edge coloured by how bad it is.
      const ink = g.createLinearGradient(0, par, 0, par + deep); ink.addColorStop(0, "#3f7ea8"); ink.addColorStop(0.24, PALE); ink.addColorStop(0.42, EMBER); ink.addColorStop(1, "#ffd9b0");
      const line = new Path2D(), hang = new Path2D(); let open_ = false;
      r.vals.forEach((u, i) => { if (Number.isNaN(u) || X(i) - x0 > wide) { open_ = false; return; } const x = X(i), yy = par + bad(u) * deep; if (open_) line.lineTo(x, yy); else line.moveTo(x, yy); open_ = true; });
      for (let x = x0; x <= x0 + wide; x += 4) { const u = r.vals[Math.round(((x - x0) / pw) * (N - 1))]; if (u === undefined || Number.isNaN(u)) continue; const d = bad(u) * deep; if (d > 2) hang.rect(Math.round(x), par, 1, d); }
      g.globalAlpha = hot ? 0.75 : 0.4; g.fillStyle = ink; g.fill(hang); g.globalAlpha = 1;
      g.fillStyle = hot ? "#7b8892" : "#323b42"; g.fillRect(x0, Math.round(par), pw, 1);
      g.strokeStyle = ink; g.lineWidth = hot ? 2 : 1.5; g.lineJoin = "round"; g.stroke(line);
      if (grow >= 1 && !Number.isNaN(r.now)) orb(g, x0 + pw, par + bad(r.now) * deep, 2.6, tone(r.now));
      if (then && !Number.isNaN(v)) orb(g, X(wk), par + bad(v) * deep, 2.4, "#ffffff");
      if (hot) brackets(g, 2, y + 1, w - MAP - 2, RH - 1, 6);
      g.textAlign = "left"; g.font = `${hot ? 600 : 500} 13px ${FONT}`; g.fillStyle = Number.isNaN(r.now) ? INK.mid : hot ? "#fff" : INK.ink; g.fillText(clip(g, r.name.replace(/\s*\(.*\)$/, ""), NAME - 14), 12, mid);
      g.textAlign = "right"; g.font = `600 14px ${FONT}`; g.fillStyle = Number.isNaN(v) ? INK.low : "#fff"; g.fillText(fmt(v), x0 + pw + 54, mid);
      const d = r.now - r.year; g.font = `500 12.5px ${FONT}`;
      if (!narrow) { if (Number.isNaN(r.now)) { g.fillStyle = INK.low; g.fillText("ended", w - MAP - 6, mid); } else if (!Number.isNaN(d)) { const flat = Math.abs(d) < (loan ? 0.05 : 0.005); g.fillStyle = flat ? INK.low : (loan ? d < 0 : d > 0) ? "#ffb274" : "#8acbf1"; g.fillText(flat ? "0" : `${d > 0 ? "+" : "−"}${loan ? Math.abs(d).toFixed(1) : `${(Math.abs(d) * 100).toFixed(0)} pts`}`, w - MAP - 6, mid); } }
    }
    if (then) { g.fillStyle = "#ffffff66"; g.fillRect(Math.round(X(wk)), HEAD, 1, tall); }
    // Every row at once, one hair each, as long as it is bad. The bracket is the part on screen.
    rows.forEach((r, i) => { if (rows.length > mapH && Math.floor(i * step) === Math.floor((i - 1) * step)) return; const u = Number.isNaN(r.now) ? 0 : bad(r.now), y = HEAD + 5 + (i + 0.5) * step; g.fillStyle = i === on ? "#fff" : rgba(tone(r.now), Number.isNaN(r.now) ? 0.35 : 0.85); g.fillRect(MAPX, Math.round(y), 3 + u * (MAP - 20), 1); });
    if (full > tall) brackets(g, MAPX - 5, HEAD + 4 + (top / full) * mapH, MAP - 9, Math.max(8, (tall / full) * mapH), 5);
    g.restore();
    // The head: how much of the market is in trouble, on the same clock as the rows.
    g.fillStyle = "#000"; g.fillRect(0, 0, w, HEAD);
    const seen = share.filter((v) => !Number.isNaN(v)), most = Math.max(0.05, ...seen), sy = (v: number) => 36 - (v / most) * 28, shape = new Path2D(), edge = new Path2D(); let from = -1, lx = 0;
    share.forEach((v, i) => { if (Number.isNaN(v) || X(i) - x0 > wide) return; const x = X(i); if (from < 0) { from = x; shape.moveTo(x, 38); edge.moveTo(x, sy(v)); } else edge.lineTo(x, sy(v)); shape.lineTo(x, sy(v)); lx = x; });
    if (from >= 0) { shape.lineTo(lx, 38); shape.closePath(); veil(g, shape, from, lx, 6, 38, EMBER, 0.6); g.strokeStyle = "#ffa470"; g.lineWidth = 1.4; g.stroke(edge); }
    const sv = share[then ? wk : N - 1]; if (then && !Number.isNaN(sv)) orb(g, X(wk), sy(sv), 3, "#ffffff");
    g.textAlign = "left"; g.fillStyle = INK.ink; g.font = `500 12px ${FONT}`; g.fillText(clip(g, loan ? "Share valued under 90" : "Share down over 25%", NAME - 14), 12, 24); g.textAlign = "right"; g.fillStyle = "#fff"; g.font = `600 14px ${FONT}`; g.fillText(Number.isNaN(sv) ? "–" : pct(sv, 1), x0 + pw + 54, 24);
    g.font = `500 11px ${FONT}`; g.fillStyle = INK.mid; g.textAlign = "center"; if (!then) for (const k of ticks) g.fillText(k.label, xt(k.t), 52); else { g.fillStyle = "#fff"; const s = longDate(iso(t0 + wk * WEEK)), tw = g.measureText(s).width / 2; g.fillText(s, Math.min(x0 + pw - tw, Math.max(x0 + tw, X(wk))), 52); }
    g.textAlign = "right"; g.fillStyle = then ? "#fff" : INK.mid; g.fillText(then ? "Then" : loan ? "Now" : "Loss", x0 + pw + 54, 52); g.fillStyle = INK.mid; if (!narrow) g.fillText("In a year", w - MAP - 6, 52);
    g.fillStyle = INK.axis; g.fillRect(0, HEAD - 1, w, 1);
  }, [data, rows, w, h, top, on, wk, grow, then]);

  if (res?.error) return <div className="empty"><b>Query failed.</b><br />{res.error}</div>;
  const under = cuts.map((c) => alive.filter((r) => (loan ? r.now < c : r.now >= c)).length), mids = alive.length ? fmt(median(alive.map((r) => r.now))) : "–";
  const spot = (e: React.PointerEvent | React.MouseEvent) => { const r = box.current!.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }, onMap = (x: number) => x > w - MAP;
  const slide = (y: number) => box.current!.scrollTo({ top: ((y - HEAD - 5) / mapH) * full - tall / 2 });
  const act = () => { if (rows[on]) open(`${loan ? "BOOK" : "MARK"} ${rows[on].key}`); };
  return (
    <>
      <div className="ledger">
        <div className="picks" role="group" aria-label="Which rows">
          {[null, ...cuts].map((c, i) => <button key={i} aria-pressed={worse === c} onClick={() => setWorse(c)}><b>{count(i ? under[i - 1] : alive.length)}</b><span>{i === 0 ? (loan ? "loans" : "banks") : loan ? `under ${c}` : `down ${c! * 100}%+`}</span></button>)}
          <p>{loan ? <>Typical loan <b>{mids}</b> per 100 owed</> : <>Typical loss <b>{mids}</b> of equity</>}</p>
        </div>
        <div className="sorts"><span>Order</span>{([["worst", "Worst"], ["fell", "Got worse"], ["rose", "Got better"], ["name", "A–Z"]] as [Order, string][]).map(([k, t]) => <button key={k} aria-pressed={order === k} onClick={() => setOrder(k)}>{t}</button>)}
          <input value={find} onChange={(e) => setFind(e.target.value)} onKeyDown={(e) => { if (e.key === "Escape") { setFind(""); e.currentTarget.blur(); } }} placeholder={loan ? "Borrower" : "Bank"} aria-label="Filter by name" spellCheck={false} /></div>
      </div>
      <div className="viz ledger-body" ref={box} tabIndex={0} role="listbox" aria-label={`${rows.length} rows, as of ${longDate(day)}. Up and down arrows choose, Enter opens.`} aria-activedescendant={on >= 0 ? "ledger-row" : undefined}
        onScroll={(e) => setTop(e.currentTarget.scrollTop)} onPointerLeave={() => { setOn(-1); setAt(null); }}
        onPointerMove={(e) => { const p = spot(e); if (onMap(p.x)) { setAt(null); setOn(p.y > HEAD ? Math.max(0, Math.min(rows.length - 1, Math.floor((p.y - HEAD - 5) / step))) : -1); if (e.buttons & 1) slide(p.y); return; } const i = Math.floor((p.y - HEAD + top) / RH); setOn(p.y > HEAD && i < rows.length ? i : -1); setAt(p.x >= x0 && p.x <= x0 + pw ? t0 + ((p.x - x0) / pw) * (N - 1) * WEEK : null); }}
        onKeyDown={(e) => { const d = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0; if (e.key === "Enter" && on >= 0) { e.preventDefault(); act(); } else if (d && !e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey) { e.preventDefault(); const i = Math.max(0, Math.min(rows.length - 1, on < 0 ? Math.ceil(top / RH) : on + d)); setOn(i); const y = i * RH; if (y < top) box.current!.scrollTo({ top: y }); else if (y + RH > top + tall) box.current!.scrollTo({ top: y + RH - tall + 6 }); } }}
        onClick={(e) => { const p = spot(e); if (onMap(p.x)) slide(p.y); else act(); }}>
        <div className="stay" style={{ height: h }}><canvas ref={cv} />{on >= 0 && rows[on] && <span id="ledger-row" role="option" aria-selected="true" className="unseen">{rows[on].name}, {fmt(rows[on].now)}</span>}</div><div style={{ height: Math.max(0, full - tall) }} />
        {!res && <div className="empty">Reading filings…</div>}
        {res && !data && <div className="empty">Nothing public by {longDate(day)}.</div>}
        {data && !rows.length && <div className="empty">No {loan ? "loan" : "bank"} matches.</div>}
      </div>
    </>
  );
}
