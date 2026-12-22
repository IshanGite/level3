// WALL: a whole market on one screen. One row per borrower (or bank), worst at the top, time across.
// A lens magnifies the rows under the cursor so 300 names stay readable without scrolling.
import { useEffect, useMemo, useRef, useState } from "react";
import { took, useScreen } from "../state";
import type { Open } from "../screens/Screens";
import { count, longDate, pct, price, str } from "../format";
import { at, clip, DAY, EMBER, FONT, INK, iso, median, ms, timeTicks, useBox, useDraw } from "./canvas";
import { Cell } from "./Book";
import { Note } from "../Note";

type Row = { key: string; name: string; vals: Float32Array; now: number; year: number };
const TOP = 58, B = 18, WEEK = 7 * DAY;

export function WallScreen({ day, kind, open, setMeta }: { day: string; kind: "loan" | "bank"; open: Open; setMeta: (m: string) => void }) {
  const loan = kind === "loan";
  const res = useScreen(loan ? "wall" : "wallbank", [kind], loan ? { day } : { day, min_assets: 10e9 });
  const [box, { w, h }] = useBox<HTMLDivElement>();
  const cv = useRef<HTMLCanvasElement>(null);
  const [mouse, setMouse] = useState<{ x: number; y: number } | null>(null);
  const now = ms(res?.day || day);

  const data = useMemo(() => {
    const f = res?.frame;
    if (!f || !f.n) return null;
    const by = new Map<string, Record<string, unknown>[]>();
    let t0 = Infinity;
    for (const r of f.rows()) { (by.get(str(r.asset)) ?? by.set(str(r.asset), []).get(str(r.asset))!).push(r); t0 = Math.min(t0, ms(r.known_since)); }
    t0 = Math.max(t0, now - (loan ? 5 : 7) * 365 * DAY);
    const N = Math.max(2, Math.ceil((now - t0) / WEEK) + 1);
    const rows: Row[] = [];
    for (const [key, claims] of by) {
      // Each holder's newest public value, week by week, dropped at 200 days old: the BOOK's rule.
      const who = new Map<string, { from: number; asOf: number; v: number }[]>();
      for (const c of claims) { const id = str(c.holder); (who.get(id) ?? who.set(id, []).get(id)!).push({ from: ms(c.known_since), asOf: ms(c.as_of), v: Number(c.value) }); }
      const vals = new Float32Array(N).fill(NaN);
      for (let i = 0; i < N; i++) {
        const t = i === N - 1 ? now : t0 + i * WEEK, got: number[] = [];
        for (const list of who.values()) {
          let best: { asOf: number; v: number } | null = null;
          for (const o of list) if (o.from <= t && t - o.asOf <= 200 * DAY && (!best || o.asOf >= best.asOf)) best = o;
          if (best) got.push(best.v);
        }
        if (got.length) vals[i] = median(got);
      }
      if (vals.some((v) => !Number.isNaN(v))) rows.push({ key, name: str(claims[0].asset_name), vals, now: vals[N - 1], year: vals[Math.max(0, N - 53)] });
    }
    const rank = (r: Row) => (Number.isNaN(r.now) ? 1e9 : loan ? r.now : -r.now);
    rows.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
    const line = loan ? 90 : 0.25;
    const share = Array.from({ length: N }, (_, i) => {
      let n = 0, bad = 0;
      for (const r of rows) if (!Number.isNaN(r.vals[i])) { n++; if (loan ? r.vals[i] < line : r.vals[i] >= line) bad++; }
      return n >= 20 ? bad / n : NaN;
    });
    return { rows, N, t0, share };
  }, [res, now, loan]);
  const alive = data?.rows.filter((r) => !Number.isNaN(r.now)) ?? [];
  useEffect(() => setMeta(res?.frame ? `${count(alive.length)} live of ${count(data?.rows.length ?? 0)} · ${took(res.ms)}` : ""), [res, data, alive.length, setMeta]);

  const heat = (v: number) => (loan ? Math.max(0, Math.min(1, (100 - v) / 45)) ** 0.75 : Math.max(0, Math.min(1, v)) ** 0.7);
  const fmt = (v: number) => (Number.isNaN(v) ? "–" : loan ? price(v) : pct(v));
  const NAME = Math.min(172, w * 0.32), NUM = loan ? 88 : 84, pw = Math.max(10, w - NAME - NUM), ph = Math.max(10, h - TOP - B);

  // The lens: rows near the focus get up to 15 px, the rest share what is left.
  const n = data?.rows.length ?? 0;
  const ys = useMemo(() => {
    const y = new Float64Array(n + 1);
    if (!n) return y;
    const thin = ph / n, full = 15;
    if (thin >= full) { for (let i = 0; i <= n; i++) y[i] = i * full; return y; }
    const f = mouse ? Math.max(0, Math.min(1, (mouse.y - TOP) / ph)) * (n - 1) : 0;
    const room = Math.min(mouse ? 17 : 24, (ph * 0.62) / full), sig = room / 2;
    const wt = Array.from({ length: n }, (_, i) => { const d = Math.abs(i - f) / sig; return d < 1 ? 1 : Math.exp(-((d - 1) ** 2) * 3); });
    const extra = wt.reduce((a, b) => a + b, 0), small = Math.max(0.3, (ph - extra * full) / Math.max(1, n - extra));
    let sum = 0;
    const hs = wt.map((k) => { const v = small + (full - small) * k; sum += v; return v; });
    for (let i = 0; i < n; i++) y[i + 1] = y[i] + (hs[i] * ph) / sum;
    return y;
  }, [n, ph, mouse?.y]);
  let on = -1;
  if (mouse && mouse.y > TOP && mouse.y < TOP + ys[n]) { on = 0; while (on < n - 1 && ys[on + 1] <= mouse.y - TOP) on++; }

  // Time-by-borrower colours are drawn once into a small bitmap; the lens only stretches it.
  const bitmap = useMemo(() => {
    if (!data) return null;
    const { rows, N } = data, img = new ImageData(N, rows.length);
    rows.forEach((r, y) => r.vals.forEach((v, x) => {
      if (Number.isNaN(v)) return;
      const k = Math.round(heat(v) * 255) * 3, i = (y * N + x) * 4;
      img.data[i] = EMBER[k]; img.data[i + 1] = EMBER[k + 1]; img.data[i + 2] = EMBER[k + 2]; img.data[i + 3] = 255;
    }));
    const c = new OffscreenCanvas(N, rows.length);
    c.getContext("2d")!.putImageData(img, 0, 0);
    return c;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  useDraw(cv, w, h, (g) => {
    g.fillStyle = "#000"; g.fillRect(0, 0, w, h);
    if (!data || !bitmap) return;
    const { rows, N, t0, share } = data, X = (t: number) => NAME + ((t - t0) / (now - t0)) * pw;
    g.font = `10px ${FONT}`;
    // Share of the market in trouble, on its own scale above the wall.
    const most = Math.max(0.05, ...share.filter((v) => !Number.isNaN(v))), sy = (v: number) => TOP - 8 - (v / most) * (TOP - 22);
    g.beginPath(); let last = -1;
    share.forEach((v, i) => { if (Number.isNaN(v)) return; const x = NAME + (i / (N - 1)) * pw; if (last < 0) g.moveTo(x, TOP - 8); g.lineTo(x, sy(v)); last = x; });
    if (last >= 0) { g.lineTo(last, TOP - 8); g.fillStyle = "#74290c"; g.fill(); }
    g.fillStyle = INK.mid; g.textAlign = "left";
    g.fillText(loan ? "BELOW 90" : "LOSS OVER 25%", 6, TOP - 34); g.fillText(loan ? "share of loans" : "share of banks", 6, TOP - 21);
    g.fillStyle = INK.hi; g.font = `600 13px ${FONT}`; g.textAlign = "right"; g.fillText(pct(share[N - 1], 1), w - 6, TOP - 22); g.font = `10px ${FONT}`;
    for (const k of timeTicks(t0, now, pw)) {
      g.fillStyle = k.year ? INK.axis : INK.line; g.fillRect(X(k.t), 8, 1, h - B - 6);
      g.fillStyle = k.year ? INK.ink : INK.low; g.textAlign = "left"; g.fillText(k.label, X(k.t) + 3, h - 8);
    }
    g.imageSmoothingEnabled = false;
    rows.forEach((r, i) => {
      const y = TOP + ys[i], rh = ys[i + 1] - ys[i];
      g.drawImage(bitmap, 0, i, N, 1, NAME, y, pw, rh > 6 ? rh - 1 : rh + 0.3);
      if (rh < 8.5) return;
      const hot = i === on, cy = y + rh / 2, size = Math.min(11, Math.max(7, rh - 3));
      if (hot) { g.fillStyle = "#fff"; g.fillRect(0, y, NAME - 4, rh - 1); g.fillRect(w - NUM + 4, y, NUM, rh - 1); }
      g.font = `${size}px ${FONT}`;
      g.globalAlpha = Math.min(1, (rh - 7) / 6);
      g.textAlign = "left"; g.fillStyle = hot ? "#000" : INK.ink; g.fillText(clip(g, r.name, NAME - 14), 6, cy);
      g.textAlign = "right"; g.fillStyle = hot ? "#000" : INK.hi; g.fillText(fmt(r.now), w - NUM + 44, cy);
      const d = r.now - r.year;
      g.fillStyle = hot ? "#000" : INK.mid;
      if (!Number.isNaN(d)) g.fillText(`${d >= 0 ? "+" : "−"}${loan ? Math.abs(d).toFixed(1) : (Math.abs(d) * 100).toFixed(0)}`, w - 6, cy);
      g.globalAlpha = 1;
    });
    if (mouse && on >= 0 && mouse.x > NAME && mouse.x < NAME + pw) {
      const i = Math.min(N - 1, Math.max(0, Math.round(((mouse.x - NAME) / pw) * (N - 1)))), v = rows[on].vals[i];
      g.font = `10px ${FONT}`; g.fillStyle = "#ffffff77"; g.fillRect(mouse.x, 8, 1, h - B - 6);
      const s = `${iso(t0 + i * WEEK)}  ${fmt(v)}`, tw = g.measureText(s).width + 12, tx = Math.min(mouse.x + 10, NAME + pw - tw);
      const ty = TOP + ys[on] - 18;
      g.fillStyle = "#fff"; g.fillRect(tx, ty, tw, 15); g.fillStyle = "#000"; g.textAlign = "left"; g.fillText(s, tx + 6, ty + 8);
    }
  }, [data, bitmap, ys, on, mouse?.x]);

  if (res?.error) return <div className="empty"><b>Query failed.</b><br />{res.error}</div>;
  const bad = alive.filter((r) => (loan ? r.now < 90 : r.now >= 0.25)).length, dire = alive.filter((r) => (loan ? r.now < 70 : r.now >= 1)).length;
  return (
    <>
      <Note>{loan ? <>One row per borrower held by two or more lenders; colour is the median lender's value as a share of what is owed. <b>Brighter is worse.</b></> : <>One row per bank; colour is the fall in value of bonds it reports at cost, as a share of its equity. <b>Brighter is worse</b>; at 100% the losses equal everything the shareholders own.</>} Move the mouse to magnify. Click a row to open it.</Note>
      <div className="tele">
        <Cell big k={loan ? "Private loans" : "Banks over $10B"} v={count(alive.length)} note="live" />
        <Cell k={loan ? "Median" : "Median loss / equity"} v={alive.length ? fmt(median(alive.map((r) => r.now))) : "–"} />
        <Cell k={loan ? "Below 90" : "Over 25%"} v={count(bad)} /><Cell k={loan ? "Below 70" : "Over 100%"} v={count(dire)} />
        <div className="key"><span>{loan ? "100" : "0%"}</span><em style={{ background: `linear-gradient(90deg, ${Array.from({ length: 9 }, (_, i) => at(EMBER, heat(loan ? 100 - (i * 45) / 8 : i / 8))).join()})` }} /><span>{loan ? "≤55" : "≥100%"}</span></div>
      </div>
      <div className="viz pick" ref={box} role="img" aria-label={`${alive.length} rows, worst first, as of ${longDate(day)}`}
        onMouseMove={(e) => { const r = box.current!.getBoundingClientRect(); setMouse({ x: e.clientX - r.left, y: e.clientY - r.top }); }}
        onMouseLeave={() => setMouse(null)} onClick={() => { if (data && on >= 0) open(`${loan ? "BOOK" : "MARK"} ${data.rows[on].key}`); }}>
        <canvas ref={cv} />
        {!res && <div className="empty">Reading filings…</div>}
        {res && !data && <div className="empty">Nothing public by {longDate(day)}.</div>}
      </div>
    </>
  );
}
