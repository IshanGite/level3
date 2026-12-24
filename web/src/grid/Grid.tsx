// A canvas grid: draws only the rows on screen, straight from the Arrow columns, so a panel
// can hold every claim in the file (or a million rows) and still scroll at display rate.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Frame } from "../db";
import { clip, FONT } from "../viz/canvas";
import { beam, brackets } from "../viz/light";

export type Col = {
  key: string;                       // column name in the frame
  label: string;
  width: number;
  align?: "left" | "right";
  fmt?: (v: unknown, row: number) => string;
  /** Draw a bar under the text: value in [0, 1+] of the cell width, and its colour. */
  bar?: (v: unknown, row: number) => { frac: number; color: string } | null;
  ink?: (v: unknown, row: number) => string | null;   // text colour override (status text only)
  sort?: "num" | "text";
};

type Props = {
  frame: Frame;
  cols: Col[];
  selected: number | null;            // a frame row index
  onSelect?: (row: number) => void;
  onOpen?: (row: number) => void;     // double-click or Enter
  onKey?: (e: React.KeyboardEvent, row: number | null) => boolean;
  initialSort?: { key: string; desc: boolean } | null;
  footer?: string;
};

const ROW = 22;
const MAX_SCROLL = 15_000_000;        // below every browser's maximum element height

export function Grid({ frame, cols: given, selected, onSelect, onOpen, onKey, initialSort = null, footer }: Props) {
  const scroller = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [sort, setSort] = useState(initialSort);
  const [hover, setHover] = useState<number | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const frameRef = useRef(0);

  // Spare width goes to the columns of names, which are the ones that get cut short.
  const cols = useMemo(() => {
    const need = given.reduce((a, c) => a + c.width, 0), spare = size.w - need, soft = given.filter((c) => c.align !== "right" && c.width >= 80);
    if (spare <= 0) return given;
    const pool = soft.length ? soft : given, each = pool.reduce((a, c) => a + c.width, 0);
    return given.map((c) => (pool.includes(c) ? { ...c, width: c.width + Math.floor((spare * c.width) / each) } : c));
  }, [given, size.w]);

  const colIdx = useMemo(() => cols.map((c) => frame.idx(c.key)), [cols, frame]);

  // Order of rows on screen (view index -> frame row). Identity unless sorted.
  const order = useMemo(() => {
    const n = frame.n;
    const ix = new Int32Array(n);
    for (let i = 0; i < n; i++) ix[i] = i;
    if (!sort) return ix;
    const c = frame.idx(sort.key);
    if (c < 0) return ix;
    const spec = cols.find((x) => x.key === sort.key);
    const asText = spec?.sort === "text";
    const keys: (number | string)[] = new Array(n);
    for (let i = 0; i < n; i++) {
      const v = frame.get(i, c);
      keys[i] = asText ? String(v ?? "") : v == null ? Number.NEGATIVE_INFINITY : typeof v === "string" ? v : Number(v);
    }
    const dir = sort.desc ? -1 : 1;
    const arr = Array.from(ix);
    arr.sort((a, b) => {
      const x = keys[a], y = keys[b];
      return (x < y ? -1 : x > y ? 1 : a - b) * dir;
    });
    return Int32Array.from(arr);
  }, [frame, sort, cols]);

  const viewOf = useMemo(() => {
    const m = new Int32Array(frame.n);
    order.forEach((r, v) => (m[r] = v));
    return m;
  }, [order, frame.n]);

  const total = frame.n * ROW;
  const scaled = Math.min(total, MAX_SCROLL);
  const firstRow = useCallback((top: number) => {
    const free = Math.max(1, scaled - size.h);
    const realFree = Math.max(0, total - size.h);
    return (top / free) * realFree / ROW;
  }, [scaled, total, size.h]);

  const draw = useCallback(() => {
    const cv = canvas.current, sc = scroller.current;
    if (!cv || !sc || !size.w) return;
    const dpr = window.devicePixelRatio || 1;
    if (cv.width !== Math.round(size.w * dpr) || cv.height !== Math.round(size.h * dpr)) {
      cv.width = Math.round(size.w * dpr); cv.height = Math.round(size.h * dpr);
      cv.style.width = `${size.w}px`; cv.style.height = `${size.h}px`;
    }
    const g = cv.getContext("2d")!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, size.w, size.h);
    const f = firstRow(sc.scrollTop);
    const start = Math.floor(f);
    const offset = -(f - start) * ROW;
    const left = sc.scrollLeft;
    g.font = `12px ${FONT}`;
    g.textBaseline = "middle";
    const rows = Math.ceil(size.h / ROW) + 1;
    for (let k = 0; k < rows; k++) {
      const v = start + k;
      if (v >= frame.n) break;
      const r = order[v];
      const y = offset + k * ROW;
      if (r === selected) { g.fillStyle = "#0f1c27"; g.fillRect(0, y, size.w, ROW); brackets(g, 1, y + 1, size.w - 2, ROW - 3, 5, "#8acbf1"); }
      else if (v === hover) { g.fillStyle = "#0b1014"; g.fillRect(0, y, size.w, ROW); g.fillStyle = "#8acbf1"; g.fillRect(0, y + 5, 2, ROW - 11); }
      let x = -left;
      for (let j = 0; j < cols.length; j++) {
        const c = cols[j];
        if (x + c.width > 0 && x < size.w) {
          const raw = colIdx[j] >= 0 ? frame.get(r, colIdx[j]) : null;
          const b = c.bar?.(raw, r);
          if (b && b.frac > 0) {
            const bw = Math.max(2, Math.min(1, b.frac) * (c.width - 16));
            const end = x + c.width - 8; beam(g, c.align === "right" ? end : x + 8, c.align === "right" ? end - bw : x + 8 + bw, y + ROW - 5, 3, b.color);
          }
          const text = c.fmt ? c.fmt(raw, r) : raw == null ? "" : String(raw);
          g.fillStyle = c.ink?.(raw, r) ?? (r === selected || v === hover ? "#ffffff" : j ? "#b9c3ca" : "#e6ecf0");
          const right = c.align === "right"; g.textAlign = right ? "right" : "left";
          g.fillText(clip(g, text, c.width - 13), right ? x + c.width - 8 : x + 8, y + (b ? ROW / 2 - 2.5 : ROW / 2));
        }
        x += c.width;
      }
      g.fillStyle = "#1a2025"; for (let d = 8 - (left % 4); d < size.w; d += 4) g.fillRect(d, y + ROW - 1, 1, 1);
    }
  }, [size, firstRow, frame, order, selected, hover, cols, colIdx]);

  // Redraw on any change, once per animation frame.
  const schedule = useCallback(() => {
    cancelAnimationFrame(frameRef.current);
    frameRef.current = requestAnimationFrame(draw);
  }, [draw]);
  useEffect(() => { schedule(); return () => cancelAnimationFrame(frameRef.current); }, [schedule]);

  useEffect(() => {
    const sc = scroller.current!;
    const ro = new ResizeObserver(() => setSize({ w: sc.clientWidth, h: sc.clientHeight }));
    ro.observe(sc);
    return () => ro.disconnect();
  }, []);

  const rowAt = (clientY: number): number | null => {
    const sc = scroller.current!;
    const y = clientY - sc.getBoundingClientRect().top;
    const v = Math.floor(firstRow(sc.scrollTop) + y / ROW);
    return v >= 0 && v < frame.n ? v : null;
  };

  const scrollToView = (v: number) => {
    const sc = scroller.current!;
    const f = firstRow(sc.scrollTop);
    const visible = size.h / ROW;
    let target = f;
    if (v < f) target = v;
    else if (v + 1 > f + visible) target = v + 1 - visible;
    if (target !== f) {
      const realFree = Math.max(1, total - size.h);
      sc.scrollTop = (target * ROW / realFree) * Math.max(1, scaled - size.h);
    }
  };

  const keyDown = (e: React.KeyboardEvent) => {
    const cur = selected == null ? null : viewOf[selected];
    if (onKey?.(e, selected)) return;
    let v: number | null = null;
    const page = Math.max(1, Math.floor(size.h / ROW) - 1);
    if (e.key === "ArrowDown" || e.key === "j") v = cur == null ? 0 : Math.min(frame.n - 1, cur + 1);
    else if (e.key === "ArrowUp" || e.key === "k") v = cur == null ? 0 : Math.max(0, cur - 1);
    else if (e.key === "PageDown") v = Math.min(frame.n - 1, (cur ?? 0) + page);
    else if (e.key === "PageUp") v = Math.max(0, (cur ?? 0) - page);
    else if (e.key === "Home") v = 0;
    else if (e.key === "End") v = frame.n - 1;
    else if (e.key === "Enter" && selected != null) { onOpen?.(selected); e.preventDefault(); return; }
    if (v != null && frame.n) { e.preventDefault(); onSelect?.(order[v]); scrollToView(v); }
  };

  const width = cols.reduce((a, c) => a + c.width, 0);
  return (
    <div className="grid" tabIndex={0} onKeyDown={keyDown} role="grid" aria-rowcount={frame.n}>
      <div className="hdr" style={{ transform: `translateX(${-(scroller.current?.scrollLeft ?? 0)}px)` }}>
        {cols.map((c) => (
          <div key={c.key + c.label} className={c.align === "right" ? "r" : ""} style={{ width: c.width }}
            onClick={() => setSort((s) => (s?.key === c.key ? (s.desc ? { key: c.key, desc: false } : null) : { key: c.key, desc: c.sort !== "text" }))}
            title="Sort">
            {c.label}{sort?.key === c.key && <svg className="dir" width="7" height="5" viewBox="0 0 7 5" aria-label={sort.desc ? "largest first" : "smallest first"}><path fill="currentColor" d={sort.desc ? "M0 0h7L3.5 5z" : "M0 5h7L3.5 0z"} /></svg>}
          </div>
        ))}
      </div>
      <div className="scroll" ref={scroller}
        onScroll={() => { schedule(); const h = scroller.current!.previousElementSibling as HTMLElement; h.style.transform = `translateX(${-scroller.current!.scrollLeft}px)`; }}
        onMouseMove={(e) => setHover(rowAt(e.clientY))} onMouseLeave={() => setHover(null)}
        onClick={(e) => { const v = rowAt(e.clientY); if (v != null) onSelect?.(order[v]); }}
        onDoubleClick={(e) => { const v = rowAt(e.clientY); if (v != null) onOpen?.(order[v]); }}>
        <canvas ref={canvas} />
        <div style={{ height: Math.max(0, scaled - size.h), width: Math.max(width, size.w) }} />
      </div>
      <div className="foot"><span>{frame.n.toLocaleString("en-US")} rows</span>{footer && <span>{footer}</span>}</div>
    </div>
  );
}
