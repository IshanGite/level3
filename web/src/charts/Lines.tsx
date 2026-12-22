// Value over time, one line per holder, with the clock drawn as a vertical rule.
// Hover shows every series at the nearest date. Colours follow the series' identity, which
// the caller fixes (first-public order), so a holder keeps its colour as the clock moves.
import { useMemo, useRef, useState, useLayoutEffect } from "react";
import { longDate } from "../format";

export type Point = { t: string; v: number; note?: string };
export type Series = { id: string; label: string; color: string; points: Point[] };

type Props = {
  series: Series[];
  day: string;                 // the clock
  from?: string;               // x-axis start (defaults to first point)
  to?: string;                 // x-axis end (defaults to the clock)
  fmt: (v: number) => string;
  refLine?: { v: number; label: string };
  yMin?: number;
  band?: { t: string; lo: number; hi: number }[];   // shaded range under the first series
};

const M = { l: 52, r: 14, t: 10, b: 22 };
const ms = (d: string) => Date.parse(d + "T00:00:00Z");

export function Lines({ series: given, day, from, to, fmt, refLine, yMin, band }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(400);
  const [h, setH] = useState(200);
  const [hx, setHx] = useState<number | null>(null);
  useLayoutEffect(() => {
    const el = box.current!;
    const ro = new ResizeObserver(() => { setW(el.clientWidth); setH(el.clientHeight); });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const series = useMemo(() => (from ? given.map((s) => ({ ...s, points: s.points.filter((p) => p.t >= from) })) : given), [given, from]);
  const all = series.flatMap((s) => s.points);
  const t0 = ms(from ?? (all.length ? all.reduce((a, p) => (p.t < a ? p.t : a), all[0].t) : day));
  const t1 = Math.max(ms(to ?? day), t0 + 864e5 * 30);
  const vals = all.map((p) => p.v).concat(refLine ? [refLine.v] : [], (band ?? []).flatMap((b) => [b.lo, b.hi]));
  let lo = Math.min(yMin ?? Infinity, ...vals), hi = Math.max(...vals);
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) { lo = 0; hi = 1; }
  if (hi - lo < 1e-9) { hi += 1; lo -= 1; }
  const pad = (hi - lo) * 0.08;
  lo -= pad; hi += pad;
  if (yMin !== undefined) lo = Math.max(lo, yMin);
  const X = (t: number) => M.l + ((t - t0) / (t1 - t0)) * (w - M.l - M.r);
  const Y = (v: number) => M.t + (1 - (v - lo) / (hi - lo)) * (h - M.t - M.b);

  const yTicks = useMemo(() => {
    const step = niceStep((hi - lo) / 4);
    const out: number[] = [];
    for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) out.push(v);
    return out;
  }, [lo, hi]);
  const xTicks = useMemo(() => {
    const out: number[] = [];
    const y0 = new Date(t0).getUTCFullYear(), y1 = new Date(t1).getUTCFullYear();
    const span = (t1 - t0) / 864e5;
    for (let y = y0; y <= y1 + 1; y++) for (const m of span > 900 ? [0] : span > 400 ? [0, 6] : [0, 3, 6, 9]) {
      const t = Date.UTC(y, m, 1);
      if (t >= t0 && t <= t1) out.push(t);
    }
    return out;
  }, [t0, t1]);

  // Nearest date to the cursor across all series, for the tooltip.
  const dates = useMemo(() => [...new Set(all.map((p) => p.t))].sort(), [all]);
  let hover: string | null = null;
  if (hx != null && dates.length) {
    let best = Infinity;
    for (const d of dates) { const dx = Math.abs(X(ms(d)) - hx); if (dx < best) { best = dx; hover = d; } }
    if (best > 40) hover = null;
  }

  return (
    <div className="chart" ref={box} onMouseMove={(e) => setHx(e.clientX - box.current!.getBoundingClientRect().left)} onMouseLeave={() => setHx(null)}>
      <svg role="img" aria-label={`${series.map((s) => s.label).join(", ")} over time`}>
        {yTicks.map((v) => (
          <g key={v}>
            <line x1={M.l} x2={w - M.r} y1={Y(v)} y2={Y(v)} stroke="#1c2227" strokeWidth={1} />
            <text x={M.l - 6} y={Y(v) + 3} textAnchor="end">{fmt(v)}</text>
          </g>
        ))}
        {xTicks.map((t) => (
          <text key={t} x={X(t)} y={h - 6} textAnchor="middle">
            {new Date(t).getUTCMonth() === 0 ? new Date(t).getUTCFullYear() : new Date(t).toLocaleString("en-GB", { month: "short", timeZone: "UTC" })}
          </text>
        ))}
        <line x1={M.l} x2={w - M.r} y1={h - M.b} y2={h - M.b} stroke="#39424a" />
        {refLine && refLine.v >= lo && refLine.v <= hi && (
          <g>
            <line x1={M.l} x2={w - M.r} y1={Y(refLine.v)} y2={Y(refLine.v)} stroke="#dc3c3d" strokeDasharray="4 3" />
            <text x={w - M.r - 2} y={Y(refLine.v) - 4} textAnchor="end" style={{ fill: "#efefef" }}>{refLine.label}</text>
          </g>
        )}
        {band && band.length > 1 && (
          <path fill={series[0]?.color ?? "#338ced"} fillOpacity={0.16}
            d={band.map((b, i) => `${i ? "L" : "M"}${X(ms(b.t)).toFixed(1)},${Y(b.hi).toFixed(1)}`).join("") +
               [...band].reverse().map((b) => `L${X(ms(b.t)).toFixed(1)},${Y(b.lo).toFixed(1)}`).join("") + "Z"} />
        )}
        {series.map((s) => (
          <g key={s.id}>
            <path d={s.points.map((p, i) => `${i ? "L" : "M"}${X(ms(p.t)).toFixed(1)},${Y(p.v).toFixed(1)}`).join("")}
              fill="none" stroke={s.color} strokeWidth={1.5} strokeLinejoin="round" />
            {s.points.map((p) => (
              <circle key={p.t} cx={X(ms(p.t))} cy={Y(p.v)} r={hover === p.t ? 4 : 2.5} fill={s.color} stroke="#000000" strokeWidth={1} />
            ))}
          </g>
        ))}
        <line x1={X(ms(day))} x2={X(ms(day))} y1={M.t} y2={h - M.b} stroke="#ffffff" strokeWidth={1.5} />
        {hover && <line x1={X(ms(hover))} x2={X(ms(hover))} y1={M.t} y2={h - M.b} stroke="#93a0aa" strokeDasharray="2 3" />}
      </svg>
      {hover && (
        <div className="tip" style={{ left: Math.min(X(ms(hover)) + 10, w - 220), top: 8 }}>
          <div style={{ color: "#93a0aa", marginBottom: 3 }}>{longDate(hover)}</div>
          {series.map((s) => {
            const p = s.points.find((q) => q.t === hover);
            return p ? <div key={s.id}><i style={{ background: s.color }} />{s.label}: {fmt(p.v)}{p.note ? ` · ${p.note}` : ""}</div> : null;
          })}
          {(() => { const b = band?.find((q) => q.t === hover); return b ? <div style={{ color: "#93a0aa" }}>Range: {fmt(b.lo)} – {fmt(b.hi)}</div> : null; })()}
        </div>
      )}
    </div>
  );
}

function niceStep(raw: number): number {
  const p = Math.pow(10, Math.floor(Math.log10(Math.max(raw, 1e-12))));
  const f = raw / p;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p;
}

export function Legend({ series }: { series: Series[] }) {
  if (series.length < 2) return null;
  return (
    <div className="legend">
      {series.map((s) => <span key={s.id}><i style={{ background: s.color }} />{s.label}</span>)}
    </div>
  );
}
