// A surface as colour: one cell per pair of values, a reading under the mouse, a line where something changes sign.
import { useMemo, useRef, useState } from "react";
import { FONT, INK, useBox, useDraw, type RGB } from "./canvas";

export type Tick = { at: number; label: string };                // at: 0 is the first cell's left or bottom edge
type Props = {
  cols: number; rows: number;
  v: ArrayLike<number>;                                          // row by row, the first row at the bottom; NaN is left black
  color: (v: number) => RGB;
  x: Tick[]; y: Tick[];
  title: string;                                                 // what the axes and the colour are
  here?: { c: number; r: number };                               // the case the rest of the screen is showing
  path?: { pts: [number, number][]; label: string };             // a line in cell units, broken at NaN
  tip: (c: number, r: number, v: number) => string[];
  onPick?: (c: number, r: number) => void;
  label: string;
};
const L = 46, R = 10, T = 18, B = 18;

export function Heat({ cols, rows, v, color, x, y, title, here, path, tip, onPick, label }: Props) {
  const [box, { w, h }] = useBox<HTMLDivElement>();
  const cv = useRef<HTMLCanvasElement>(null);
  const [hot, setHot] = useState<{ c: number; r: number } | null>(null);
  const image = useMemo(() => {
    const c = document.createElement("canvas"); c.width = cols; c.height = rows;
    const g = c.getContext("2d")!, d = g.createImageData(cols, rows);
    for (let r = 0; r < rows; r++) for (let k = 0; k < cols; k++) {
      const z = v[r * cols + k], i = ((rows - 1 - r) * cols + k) * 4;
      if (!Number.isNaN(z)) { const p = color(z); d.data[i] = p[0]; d.data[i + 1] = p[1]; d.data[i + 2] = p[2]; }
      d.data[i + 3] = 255;
    }
    g.putImageData(d, 0, 0);
    return c;
  }, [cols, rows, v, color]);
  const pw = w - L - R, ph = h - T - B, X = (c: number) => L + (c / cols) * pw, Y = (r: number) => h - B - (r / rows) * ph;
  const cell = (e: { clientX: number; clientY: number }) => {
    const b = box.current!.getBoundingClientRect(), c = Math.floor(((e.clientX - b.left - L) / pw) * cols), r = Math.floor(((h - B - (e.clientY - b.top)) / ph) * rows);
    return c < 0 || r < 0 || c >= cols || r >= rows ? null : { c, r };
  };
  useDraw(cv, w, h, (g) => {
    if (pw < 20 || ph < 20) return;
    g.font = `10px ${FONT}`; g.imageSmoothingEnabled = false;
    g.drawImage(image, L, T, pw, ph);
    g.strokeStyle = INK.axis; g.strokeRect(L - 0.5, T - 0.5, pw + 1, ph + 1);
    g.fillStyle = INK.low; g.textAlign = "right";
    const used: number[] = [];
    for (const t of y) { const p = Math.max(T + 5, Math.min(h - B - 5, Y(t.at))); if (t.at < 0 || t.at > rows || used.some((u) => Math.abs(u - p) < 11)) continue; used.push(p); g.fillText(t.label, L - 5, p); }
    g.textAlign = "center"; let end = -1;
    for (const t of x) { const p = X(t.at), half = g.measureText(t.label).width / 2; if (t.at < 0 || t.at > cols || p - half < end + 5 || p + half > w) continue; end = p + half; g.fillText(t.label, p, h - 8); }
    g.textAlign = "left"; g.fillStyle = INK.mid; g.fillText(title, L, 8);
    if (path) {
      g.save(); g.beginPath(); g.rect(L, T, pw, ph); g.clip();
      const p = new Path2D(); let pen = false, tag: [number, number] | null = null;
      for (const [c, r] of path.pts) { if (Number.isNaN(r)) { pen = false; continue; } if (pen) p.lineTo(X(c), Y(r)); else p.moveTo(X(c), Y(r)); pen = true; if (r > rows * 0.1 && r < rows * 0.9 && c > cols * 0.55 && !tag) tag = [X(c), Y(r)]; }
      g.strokeStyle = "#000"; g.lineWidth = 3.5; g.stroke(p); g.strokeStyle = "#fff"; g.lineWidth = 1.5; g.stroke(p);
      if (tag) { const tw = g.measureText(path.label).width + 8; g.fillStyle = "#000"; g.fillRect(tag[0] + 5, tag[1] - 16, tw, 13); g.fillStyle = "#fff"; g.fillText(path.label, tag[0] + 9, tag[1] - 9); }
      g.restore();
    }
    if (here) {
      const a = Math.max(L + 6, Math.min(w - R - 6, X(here.c))), b = Math.max(T + 6, Math.min(h - B - 6, Y(here.r)));
      g.lineWidth = 3; g.strokeStyle = "#000"; g.strokeRect(a - 5, b - 5, 10, 10); g.lineWidth = 1.5; g.strokeStyle = "#fff"; g.strokeRect(a - 5, b - 5, 10, 10);
    }
    if (!hot) return;
    const text = tip(hot.c, hot.r, v[hot.r * cols + hot.c]), tw = Math.max(...text.map((t) => g.measureText(t).width)) + 16, th = text.length * 13 + 7;
    const px = X(hot.c + 0.5), py = Y(hot.r + 0.5), tx = px + 12 + tw > w ? Math.max(2, px - 12 - tw) : px + 12, ty = py + 10 + th > h ? Math.max(2, py - 10 - th) : py + 10;
    g.strokeStyle = "#fff"; g.lineWidth = 1; g.strokeRect(X(hot.c), Y(hot.r + 1), pw / cols, ph / rows);
    g.fillStyle = "#000"; g.fillRect(tx, ty, tw, th); g.strokeRect(tx + 0.5, ty + 0.5, tw - 1, th - 1);
    text.forEach((t, i) => { g.fillStyle = i ? INK.ink : INK.hi; g.fillText(t, tx + 8, ty + 10 + i * 13); });
  }, [image, hot, here?.c, here?.r, path, x, y, title]);
  return (
    <div className={`viz${onPick ? " pick" : ""}`} ref={box} role="img" aria-label={label} onPointerMove={(e) => setHot(cell(e))} onPointerLeave={() => setHot(null)}
      onClick={(e) => { const p = cell(e); if (p && onPick) onPick(p.c, p.r); }}>
      <canvas ref={cv} />
    </div>
  );
}
