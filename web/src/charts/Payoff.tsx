// What one share of each class gets as the company's value rises. Click or drag to choose a value.
import { useLayoutEffect, useRef, useState } from "react";
import { money, sharePrice } from "../format";

export type PayLine = { label: string; color: string; ys: number[] };
const M = { l: 48, r: 14, t: 12, b: 24 };

export function Payoff({ xs, lines, value, onValue, onDone }: { xs: number[]; lines: PayLine[]; value: number; onValue: (v: number) => void; onDone: (v: number) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 500, h: 200 });
  const [hx, setHx] = useState<number | null>(null);
  useLayoutEffect(() => {
    const el = box.current!;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const { w, h } = size;
  const max = xs[xs.length - 1];
  const top = Math.max(1, ...lines.flatMap((l) => l.ys)) * 1.05;
  const X = (v: number) => M.l + (Math.min(v, max) / max) * (w - M.l - M.r);
  const Y = (v: number) => M.t + (1 - v / top) * (h - M.t - M.b);
  const at = (px: number) => Math.max(max / 1000, Math.min(max, ((px - M.l) / (w - M.l - M.r)) * max));
  const px = (e: React.PointerEvent) => e.clientX - box.current!.getBoundingClientRect().left;
  const step = [10, 20, 25, 50, 100, 200, 500, 1000, 5000].find((s) => top / s <= 5) ?? top / 4;
  const ticks = Array.from({ length: Math.floor(top / step) + 1 }, (_, i) => i * step);
  const hi = hx == null ? null : Math.round((at(hx) / max) * (xs.length - 1));
  return (
    <div className="chart payoff" ref={box}
      onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); onValue(at(px(e))); }}
      onPointerMove={(e) => { setHx(px(e)); if (e.currentTarget.hasPointerCapture(e.pointerId)) onValue(at(px(e))); }}
      onPointerUp={(e) => onDone(at(px(e)))} onPointerLeave={() => setHx(null)}>
      <svg role="img" aria-label={`Dollars per share against company value for ${lines.map((l) => l.label).join(", ")}`}>
        {ticks.map((v) => <g key={v}><line x1={M.l} x2={w - M.r} y1={Y(v)} y2={Y(v)} stroke="#1c2227" /><text x={M.l - 6} y={Y(v) + 3} textAnchor="end">${v}</text></g>)}
        {[0, 0.2, 0.4, 0.6, 0.8, 1].map((f) => <text key={f} x={X(f * max)} y={h - 8} textAnchor={f === 1 ? "end" : "middle"}>{f ? money(f * max) : "$0"}</text>)}
        <line x1={M.l} x2={w - M.r} y1={h - M.b} y2={h - M.b} stroke="#39424a" />
        {lines.map((l) => <path key={l.label} d={l.ys.map((y, i) => `${i ? "L" : "M"}${X(xs[i]).toFixed(1)},${Y(y).toFixed(1)}`).join("")} fill="none" stroke={l.color} strokeWidth={1.5} strokeLinejoin="round" />)}
        <line x1={X(value)} x2={X(value)} y1={M.t} y2={h - M.b} stroke="#ffffff" strokeWidth={1.5} />
        {hi != null && <line x1={X(xs[hi])} x2={X(xs[hi])} y1={M.t} y2={h - M.b} stroke="#93a0aa" strokeDasharray="2 3" />}
      </svg>
      {hi != null && (
        <div className="tip" style={{ left: Math.max(0, Math.min(X(xs[hi]) + 10, w - 190)), top: 8 }}>
          <div style={{ color: "#93a0aa", marginBottom: 3 }}>Company worth {money(xs[hi])}</div>
          {lines.map((l) => <div key={l.label}><i style={{ background: l.color }} />{l.label}: {sharePrice(l.ys[hi])}</div>)}
        </div>
      )}
    </div>
  );
}
