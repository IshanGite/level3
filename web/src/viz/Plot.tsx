// A line plot for dense series: thousands of points on a canvas, one axis, a reading under the mouse.
// Lines break where a value is missing, because a gap in the record is a fact worth seeing.
import { useMemo, useRef, useState } from "react";
import { clip, FONT, INK, iso, logTicks, niceTicks, timeTicks, useBox, useDraw } from "./canvas";
import { beam, lattice, lit, plate, rgba, veil } from "./light";
import { useCursor, useGrow } from "./cursor";

export type Line = { id: string; label: string; color: string; x: ArrayLike<number>; y: ArrayLike<number>; area?: boolean; step?: boolean; dash?: boolean; thin?: boolean };
export type Mark = { x: number; label: string; text: string };
export type Dot = { x: number; y: number; r: number; color: string; up: boolean; text: string };
type Props = {
  lines: Line[];
  dots?: Dot[];                                                  // events on the chart: a triangle up or down
  dotKey?: [string, string];                                     // what up and down mean
  fmt: (v: number) => string;
  title?: string;                                                // names the measure, drawn top left
  time?: boolean;                                                // x is milliseconds
  xFmt?: (x: number) => string;
  xTicks?: { x: number; label: string }[];
  log?: boolean;
  zero?: boolean;                                                // keep zero in view
  x0?: number; x1?: number;
  marks?: Mark[];                                                // ticks along the bottom: filings, trades
  refs?: { y: number; label: string }[];
  more?: (x: number) => [string, string][];                      // extra lines in the reading
  onPick?: (x: number) => void;
  label: string;                                                 // for screen readers
};
const L = 52, T = 20, B = 18;

/** Index of the last x at or before v. */
export function before(x: ArrayLike<number>, v: number): number {
  let a = 0, b = x.length;
  while (a < b) { const m = (a + b) >> 1; if (x[m] <= v) a = m + 1; else b = m; }
  return a - 1;
}
const nearest = (x: ArrayLike<number>, v: number) => { const i = before(x, v); return i < 0 ? 0 : i + 1 < x.length && x[i + 1] - v < v - x[i] ? i + 1 : i; };

export function Plot({ lines, dots, dotKey, fmt, title, time, xFmt, xTicks, log, zero, x0, x1, marks, refs, more, onPick, label }: Props) {
  const [box, { w, h }] = useBox<HTMLDivElement>();
  const cv = useRef<HTMLCanvasElement>(null);
  const [mx, setMx] = useState<number | null>(null);
  const v = useMemo(() => {
    let a = x0 ?? Infinity, b = x1 ?? -Infinity, lo = Infinity, hi = -Infinity;
    for (const l of lines) if (l.x.length) { if (x0 == null) a = Math.min(a, l.x[0]); if (x1 == null) b = Math.max(b, l.x[l.x.length - 1]); }
    for (const l of lines) for (let i = 0; i < l.x.length; i++) {
      const y = l.y[i];
      if (l.x[i] < a || l.x[i] > b || Number.isNaN(y) || (log && y <= 0)) continue;
      if (y < lo) lo = y; if (y > hi) hi = y;
    }
    for (const r of refs ?? []) if (!log || r.y > 0) { lo = Math.min(lo, r.y); hi = Math.max(hi, r.y); }
    if (zero && !log) { lo = Math.min(lo, 0); hi = Math.max(hi, 0); }
    if (lo === hi) { const d = Math.abs(lo) * 0.05 || 1; lo -= d; hi += d; }
    else if (log) { const k = (hi / lo) ** 0.04; lo /= k; hi *= k; }
    else { const d = (hi - lo) * 0.05; if (!(zero && lo === 0)) lo -= d; if (!(zero && hi === 0)) hi += d; }
    return { a, b, lo, hi, ok: hi > lo && b > a };
  }, [lines, x0, x1, log, zero, refs]);
  const R = time && lines.length < 6 && w > 330 ? 58 : 12;          // room for the last figure of each line
  const [far, point] = useCursor(!!time), grow = useGrow(v.ok && w > 80);
  const X = (x: number) => L + ((x - v.a) / (v.b - v.a)) * (w - L - R);
  const Y = (y: number) => { const f = log ? Math.log(y / v.lo) / Math.log(v.hi / v.lo) : (y - v.lo) / (v.hi - v.lo); return h - B - f * (h - B - T); };
  const cx = mx == null || !v.ok || w < 80 ? null : v.a + ((Math.max(L, Math.min(w - R, mx)) - L) / (w - L - R)) * (v.b - v.a);
  const base = lines.find((l) => l.x.length);
  const snap = cx == null || !base ? null : base.x[nearest(base.x, cx)];

  useDraw(cv, w, h, (g) => {
    g.font = `11px ${FONT}`;
    if (!v.ok) { g.fillStyle = INK.low; g.textAlign = "center"; g.fillText("No figures by this date", w / 2, h / 2); return; }
    g.lineWidth = 1;
    const yt = log && v.hi / v.lo > 4 ? logTicks(v.lo, v.hi) : niceTicks(v.lo, v.hi, Math.max(2, (h - T - B) / 34));
    let lastY = Infinity; const rowsAt: number[] = [], colsAt: number[] = [];
    for (const y of yt) {
      const p = Math.round(Y(y)) + 0.5; if (lastY - p < 13) continue; lastY = p;
      rowsAt.push(p); if (y === 0) { g.strokeStyle = INK.axis; g.beginPath(); g.moveTo(L, p); g.lineTo(w - R, p); g.stroke(); }
      g.fillStyle = INK.low; g.textAlign = "right"; g.fillText(Number.isInteger(y) ? fmt(y).replace(/\.0+(?=\D*$)/, "") : fmt(y), L - 6, p);
    }
    const xt = xTicks ? xTicks.map((t) => ({ t: t.x, label: t.label, year: false })) : time ? timeTicks(v.a, v.b, w - L - R) : niceTicks(v.a, v.b, (w - L - R) / 70).map((t) => ({ t, label: xFmt ? xFmt(t) : String(t), year: false }));
    let lastX = -Infinity;
    g.textAlign = "center";
    for (const t of xt) {
      const p = Math.round(X(t.t)) + 0.5, half = g.measureText(t.label).width / 2;
      if (t.t < v.a || t.t > v.b || p - half < lastX + 6 || p + half > w) continue; lastX = p + half;
      colsAt.push(p); g.fillStyle = INK.axis; g.fillRect(p - 0.5, h - B, 1, 3);
      g.fillStyle = t.year ? INK.mid : INK.low; g.fillText(t.label, p, h - 8);
    }
    lattice(g, [...colsAt, w - R], rowsAt.length ? rowsAt : [h - B]);
    const ends: { y: number; color: string; text: string; x: number }[] = [];
    g.save(); g.beginPath(); g.rect(L, T - 6, (w - L - R) * grow, h - T - B + 8); g.clip();
    for (const l of lines) {
      const path = new Path2D(), floor = Y(log ? v.lo : Math.max(v.lo, Math.min(v.hi, 0)));
      let from = Math.max(0, before(l.x, v.a)), pen = false, start = 0, px = 0, py = 0;
      const fill = new Path2D();
      const shut = () => { if (pen && l.area) { fill.lineTo(px, floor); fill.lineTo(start, floor); fill.closePath(); } };
      for (let i = from; i < l.x.length && l.x[i] <= v.b; i++) {
        const y = l.y[i];
        if (Number.isNaN(y) || (log && y <= 0)) { shut(); pen = false; continue; }
        const x = X(l.x[i]), q = Y(y);
        if (!pen) { path.moveTo(x, q); fill.moveTo(x, q); start = x; pen = true; if (Number.isNaN(l.y[i + 1] ?? NaN)) path.lineTo(x + 1.5, q); }
        else { if (l.step) { path.lineTo(x, py); fill.lineTo(x, py); } path.lineTo(x, q); fill.lineTo(x, q); }
        px = x; py = q;
      }
      shut();
      if (l.area) veil(g, fill, L, w - R, T, floor, l.color, 0.55);
      // Oldest figures recede; the newest are at full strength. Where the pointer is, what comes after it recedes instead.
      const ink = g.createLinearGradient(L, 0, w - R, 0), cut = snap == null ? 1 : Math.max(0.001, Math.min(0.999, (X(snap) - L) / (w - L - R)));
      ink.addColorStop(0, rgba(l.color, 0.55)); ink.addColorStop(cut, snap == null ? lit(l.color, 0.18) : lit(l.color, 0.3)); if (snap != null) { ink.addColorStop(Math.min(1, cut + 0.001), rgba(l.color, 0.35)); ink.addColorStop(1, rgba(l.color, 0.35)); }
      g.lineJoin = "round"; if (!l.thin) { g.strokeStyle = "#000000b0"; g.lineWidth = 4.5; g.stroke(path); }
      g.strokeStyle = ink; g.lineWidth = l.thin ? 1 : 1.7; g.setLineDash(l.dash ? [4, 3] : []); g.stroke(path); g.setLineDash([]);
      if (pen && px > L) { let i = l.x.length - 1; while (i > 0 && (l.x[i] > v.b || Number.isNaN(l.y[i]))) i--; ends.push({ x: px, y: py, color: l.color, text: fmt(l.y[i]) }); }
    }
    g.restore();
    // Where each line stands now: a ringed point, and its figure at the edge.
    if (grow === 1) {
      const tagged = R > 20 ? [...ends].sort((a, b) => a.y - b.y) : []; let low = T - 8;
      for (const e of ends) { g.beginPath(); g.arc(e.x, e.y, 5, 0, 7); g.fillStyle = "#000"; g.fill(); g.strokeStyle = rgba(e.color, 0.8); g.lineWidth = 1; g.stroke(); g.beginPath(); g.arc(e.x, e.y, 2, 0, 7); g.fillStyle = lit(e.color); g.fill(); }
      for (const e of tagged) { const y = Math.max(low + 13, Math.min(h - B - 4, e.y)); low = y; g.strokeStyle = rgba(e.color, 0.7); g.beginPath(); g.moveTo(e.x + 6, e.y); g.lineTo(w - R + 5, y); g.stroke(); g.textAlign = "left"; g.fillStyle = INK.hi; g.fillText(clip(g, e.text, R - 9), w - R + 8, y); }
    }
    for (const r of refs ?? []) {
      const p = Math.round(Y(r.y)) + 0.5;
      g.strokeStyle = INK.mid; g.lineWidth = 1; g.setLineDash([2, 3]); g.beginPath(); g.moveTo(L, p); g.lineTo(w - R, p); g.stroke(); g.setLineDash([]);
      const tw = g.measureText(r.label).width; g.fillStyle = "#000"; g.fillRect(w - R - tw - 6, p - 13, tw + 6, 12); g.fillStyle = INK.ink; g.textAlign = "right"; g.fillText(r.label, w - R - 3, p - 7);
    }
    let hot: Dot | null = null, hd = 14;
    for (const d of dots ?? []) {
      if (d.x < v.a || d.x > v.b || (log && d.y <= 0)) continue;
      const x = X(d.x), y = Y(Math.max(v.lo, Math.min(v.hi, d.y))), k = d.up ? 1 : -1;
      g.beginPath(); g.moveTo(x, y - k * d.r); g.lineTo(x + d.r, y + k * d.r * 0.8); g.lineTo(x - d.r, y + k * d.r * 0.8); g.closePath();
      g.fillStyle = "#000"; g.fill(); g.strokeStyle = lit(d.color, 0.25); g.lineWidth = 1.2; g.stroke(); g.fillStyle = rgba(d.color, 0.45); g.fill();
      if (mx != null) { const far = Math.abs(x - mx); if (far < hd) { hd = far; hot = d; } }
    }
    let near: Mark | null = null;
    for (const m of marks ?? []) {
      if (m.x < v.a || m.x > v.b) continue;
      const p = X(m.x); g.fillStyle = INK.mid; g.fillRect(p - 0.5, h - B - 5, 1, 5);
      if (snap != null && Math.abs(p - X(snap)) < 5 && (!near || Math.abs(m.x - snap) < Math.abs(near.x - snap))) near = m;
    }
    // Legend: the measure, then every line when there are two or more.
    let lx = L; g.textAlign = "left"; g.font = `11px ${FONT}`;
    // In a narrow panel the names of the lines matter more than the title, which the panel's own heading already gives.
    const need = lines.length > 1 ? lines.reduce((a, l) => a + g.measureText(l.label).width + 28, 0) : 0;
    if (title && (!need || lx + g.measureText(title).width + need < w)) { g.fillStyle = INK.mid; g.fillText(title, lx, 8); lx += g.measureText(title).width + 14; }
    if (lines.length > 1) for (const l of lines) {
      const tw = g.measureText(l.label).width; if (lx + tw + 14 > w) break;
      g.strokeStyle = l.color; g.lineWidth = 2; g.setLineDash(l.dash ? [4, 2] : []); g.beginPath(); g.moveTo(lx, 8); g.lineTo(lx + 11, 8); g.stroke(); g.setLineDash([]);
      g.fillStyle = INK.mid; g.fillText(l.label, lx + 15, 8); lx += tw + 28;
    }
    if (dotKey && dots?.length) for (const [i, k] of dotKey.entries()) {
      const c = dots.find((d) => d.up === !i)?.color; if (!c) continue;
      g.fillStyle = c; g.fillText(i ? "▼" : "▲", lx, 8); g.fillStyle = INK.mid; g.fillText(k, lx + 12, 8); lx += g.measureText(k).width + 26;
    }
    if (snap == null) {
      // Another chart is being read: the same day here, without the box.
      if (far == null || far < v.a || far > v.b) return;
      const p = Math.round(X(far)) + 0.5; g.strokeStyle = INK.low; g.setLineDash([1, 3]); g.beginPath(); g.moveTo(p, T); g.lineTo(p, h - B); g.stroke(); g.setLineDash([]);
      for (const l of lines) { const i = before(l.x, far), y = l.y[i]; if (i < 0 || y == null || Number.isNaN(y) || (log && y <= 0)) continue; g.fillStyle = "#000"; g.beginPath(); g.arc(p, Y(y), 4, 0, 7); g.fill(); g.fillStyle = lit(l.color); g.beginPath(); g.arc(p, Y(y), 2.2, 0, 7); g.fill(); if (lines.length < 4) { const s = fmt(y), left = p + g.measureText(s).width + 12 > w - R; g.textAlign = left ? "right" : "left"; g.fillStyle = "#000b"; g.fillRect(left ? p - g.measureText(s).width - 9 : p + 5, Y(y) - 14, g.measureText(s).width + 4, 12); g.fillStyle = INK.hi; g.fillText(s, p + (left ? -7 : 7), Y(y) - 8); } }
      return;
    }
    const sx = Math.round(X(snap)) + 0.5;
    g.strokeStyle = INK.mid; g.lineWidth = 1; g.beginPath(); g.moveTo(sx, T); g.lineTo(sx, h - B); g.stroke();
    const rows: [string, string, string][] = [];
    for (const l of lines) {
      const i = l.step ? before(l.x, snap) : nearest(l.x, snap); if (i < 0 || !l.x.length) continue;
      const y = l.y[i]; if (Number.isNaN(y) || (log && y <= 0)) continue;
      const span = v.b - v.a; if (!l.step && Math.abs(l.x[i] - snap) > span * 0.03) continue;
      g.fillStyle = "#000"; g.beginPath(); g.arc(X(l.x[i]), Y(y), 4.5, 0, 7); g.fill(); g.fillStyle = l.color; g.beginPath(); g.arc(X(l.x[i]), Y(y), 3, 0, 7); g.fill();
      rows.push([l.label, fmt(y), l.color]);
    }
    for (const [k, t] of more?.(snap) ?? []) rows.push([k, t, ""]);
    const head = time ? iso(snap) : xFmt ? xFmt(snap) : String(snap);
    const foot = hot ? (hot as Dot).text : near ? (near as Mark).text : "";
    const kw = Math.max(0, ...rows.map((r) => g.measureText(r[0]).width)), vw = Math.max(0, ...rows.map((r) => g.measureText(r[1]).width));
    const tw = Math.min(w - 8, Math.max(kw + vw + 34, g.measureText(head).width + 16, g.measureText(foot).width + 16)), th = 20 + rows.length * 13 + (foot ? 14 : 0);
    const tx = sx + 12 + tw > w ? Math.max(4, sx - 12 - tw) : sx + 12, ty = T + 2;
    plate(g, tx, ty, tw, th);
    g.textAlign = "left"; g.fillStyle = INK.hi; g.fillText(head, tx + 8, ty + 11);
    rows.forEach((r, i) => {
      const y = ty + 25 + i * 13;
      if (r[2]) { beam(g, tx + 7, tx + 16, y, 5, r[2]); }
      g.textAlign = "left"; g.fillStyle = INK.mid; g.fillText(r[0], tx + 20, y); g.textAlign = "right"; g.fillStyle = INK.hi; g.fillText(r[1], tx + tw - 8, y);
    });
    if (foot) { g.textAlign = "left"; g.fillStyle = INK.ink; g.fillText(clip(g, foot, tw - 14), tx + 8, ty + th - 9); }
  }, [lines, dots, mx, v, snap, marks, refs, title, more, fmt, far, grow]);

  return (
    <div className={`viz${onPick ? " pick" : ""}`} ref={box} role="img" aria-label={label}
      onPointerMove={(e) => { const p = e.clientX - box.current!.getBoundingClientRect().left; setMx(p); if (v.ok) point(v.a + (Math.max(0, Math.min(w - L - R, p - L)) / (w - L - R)) * (v.b - v.a)); }} onPointerLeave={() => { setMx(null); point(null); }} onClick={() => { if (onPick && snap != null) onPick(snap); }}>
      <canvas ref={cv} />
    </div>
  );
}
