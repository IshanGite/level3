// What the screens about listed companies share: the price table, the Treasury curve, sliders and waiting.
import { means } from "../glossary";
import { useMemo, type CSSProperties, type ReactNode } from "react";
import { useScreen, type Result } from "../state";
import { shard, type Company } from "./companies";
import type { Open } from "../screens/Screens";
import type { Curve } from "../pricer/engine";
import { ms } from "../viz/canvas";
import { str } from "../format";

export type Common = { day: string; open: Open; setMeta: (m: string) => void; self: (cmd: string) => void };
export type FirmProps = Common & { c: Company };

export function Wait({ res, children }: { res: Result | null; children?: ReactNode }) {
  if (res?.error) return <div className="empty"><b>This did not load.</b><br />{res.error}</div>;
  return <div className="empty">{children ?? "Loading…"}</div>;
}

export type Table = {
  n: number; day: string[]; x: Float64Array; close: Float32Array; cap: Float32Array; revenue: Float32Array; net: Float32Array; ebitda: Float32Array; fcf: Float32Array;
  netDebt: Float32Array; debt: Float32Array; dividends: Float32Array; asOf: string[]; filed: string[];
};
/** Every close up to the clock, with the accounts that were public that day. */
export function useStock(day: string, c: Company): { res: Result | null; t: Table | null } {
  const s = shard(c.cik), res = useScreen("stock", [`price-${s}`, `metric-${s}`], { day, cik: c.cik });
  const t = useMemo(() => {
    const f = res?.frame;
    if (!f) return null;
    const text = (name: string) => { const k = f.idx(name); return Array.from({ length: f.n }, (_, i) => str(f.get(i, k))); };
    const days = text("day");
    return { n: f.n, day: days, x: Float64Array.from(days, ms), close: f.floats("close"), cap: f.floats("cap"), revenue: f.floats("revenue"), net: f.floats("net"), ebitda: f.floats("ebitda"),
      fcf: f.floats("fcf"), netDebt: f.floats("net_debt"), debt: f.floats("debt"), dividends: f.floats("dividends"), asOf: text("as_of"), filed: text("filed") };
  }, [res?.frame]);
  return { res, t };
}

const DAY = 864e5;
/** Yearly volatility from closes in the window ending at row `i`. Days are missing from the record, so each move is spread over the days it took. */
export function realised(t: Table, i = t.n - 1, window = 365): number {
  let sum = 0, days = 0, n = 0;
  for (let k = i; k > 0 && t.x[k - 1] >= t.x[i] - window * DAY; k--) {
    const gap = (t.x[k] - t.x[k - 1]) / DAY, r = Math.log(t.close[k] / t.close[k - 1]);
    if (gap > 14 || !Number.isFinite(r)) continue;
    sum += r * r; days += gap; n++;
  }
  return n >= 40 ? Math.sqrt((sum / days) * 365) : NaN;
}
/** The same line with a break wherever the record stops for more than three weeks. */
export function broken(x: ArrayLike<number>, y: ArrayLike<number>): { x: number[]; y: number[] } {
  const a: number[] = [], b: number[] = [];
  for (let i = 0; i < x.length; i++) { if (i && x[i] - x[i - 1] > 21 * DAY) { a.push(x[i - 1] + DAY); b.push(NaN); } a.push(x[i]); b.push(y[i]); }
  return { x: a, y: b };
}

export type Rates = { days: string[]; curves: Curve[] };
/** The Treasury curve at each month end up to the clock, and on the latest day. */
export function useRates(day: string): { res: Result | null; rates: Rates | null } {
  const res = useScreen("curve", ["curve"], { day });
  const rates = useMemo(() => {
    const f = res?.frame;
    if (!f) return null;
    const days: string[] = [], curves: Curve[] = [];
    for (let i = 0; i < f.n; i++) {
      const d = str(f.get(i, 0));
      if (d !== days[days.length - 1]) { days.push(d); curves.push({ years: [], yields: [] }); }
      const c = curves[curves.length - 1]; c.years.push(Number(f.get(i, 1)) / 12); c.yields.push(Number(f.get(i, 2)) / 100);
    }
    return days.length ? { days, curves } : null;
  }, [res?.frame]);
  return { res, rates };
}
export { yieldAt } from "../pricer/engine";

/** A tool: its readings and controls down one side, and what they do filling the rest. */
export function Bench({ rail, children }: { rail: ReactNode; children: ReactNode }) {
  return <div className="bench"><aside className="rail" aria-label="Controls">{rail}</aside><div className="stage">{children}</div></div>;
}

export function Slide({ label, value, min, max, step, fmt, onChange }: { label: string; value: number; min: number; max: number; step: number; fmt: (v: number) => string; onChange: (v: number) => void }) {
  return <label className="sl" title={means(label)} style={{ "--at": `${((value - min) / (max - min || 1)) * 100}%` } as CSSProperties}><span>{label}</span><input type="range" min={min} max={max} step={step} value={value} aria-label={label} onChange={(e) => onChange(Number(e.target.value))} /><output>{fmt(value)}</output></label>;
}
export const times = (v: number, digits = 1) => (Number.isFinite(v) ? `${v.toFixed(v >= 100 ? 0 : digits)}×` : "–");
/** Net of nothing: a ratio only where the bottom is positive. */
export const over = (a: number, b: number) => (b > 0 ? a / b : NaN);
