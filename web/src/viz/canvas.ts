// Shared drawing helpers: a crisp canvas that follows its box, colour ramps, and date maths.
import { useEffect, useLayoutEffect, useRef, useState } from "react";

export const FONT = "ui-monospace, 'SF Mono', 'Cascadia Mono', Menlo, Consolas, monospace";
export const INK = { hi: "#f4f7f9", ink: "#d5dce1", mid: "#93a0aa", low: "#6f7c87", line: "#1c2227", axis: "#39424a", bg: "#000000" };
export const DAY = 864e5;
export const ms = (d: unknown) => Date.parse(String(d).slice(0, 10) + "T00:00:00Z");
export const iso = (t: number) => new Date(t).toISOString().slice(0, 10);

export type RGB = [number, number, number];
const hex = (h: string): RGB => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as RGB;

/** 256 colours between stops: one hue, dark to light, so brighter always means more. */
function ramp(stops: [number, string][]): Uint8Array {
  const out = new Uint8Array(256 * 3);
  for (let i = 0; i < 256; i++) {
    const t = i / 255;
    const k = Math.max(1, stops.findIndex((s) => s[0] >= t));
    const [t0, c0] = stops[k - 1], [t1, c1] = stops[k];
    const f = (t - t0) / (t1 - t0), a = hex(c0), b = hex(c1);
    for (let j = 0; j < 3; j++) out[i * 3 + j] = a[j] + (b[j] - a[j]) * f;
  }
  return out;
}
/** Money: how many dollars sit here. */
export const ICE = ramp([[0, "#000000"], [0.12, "#06182a"], [0.38, "#0c4470"], [0.64, "#2784c4"], [0.85, "#8acbf1"], [1, "#f3fbff"]]);
/** Distress: how far below par, or how much equity is gone. */
export const EMBER = ramp([[0, "#0c0a09"], [0.18, "#2c1309"], [0.42, "#74290c"], [0.68, "#d65f1f"], [0.87, "#ffb274"], [1, "#fff3e6"]]);
export const rgb = (r: Uint8Array, t: number): RGB => {
  const i = Math.max(0, Math.min(255, Math.round(t * 255))) * 3;
  return [r[i], r[i + 1], r[i + 2]];
};
export const at = (r: Uint8Array, t: number) => `rgb(${rgb(r, t).join()})`;
/** Gain or loss from -1 to 1: blue above, ember below, black at nothing. */
export const swing = (t: number): RGB => (t >= 0 ? rgb(ICE, t * 0.85) : rgb(EMBER, -t * 0.85));

export function useBox<T extends HTMLElement>(): [React.RefObject<T | null>, { w: number; h: number }] {
  const ref = useRef<T>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = ref.current!;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, size];
}

/** Redraw once per animation frame whenever `draw` changes. */
export function useDraw(ref: React.RefObject<HTMLCanvasElement | null>, w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, deps: unknown[]) {
  useEffect(() => {
    if (w < 2 || h < 2) return;
    const id = requestAnimationFrame(() => {
      const cv = ref.current;
      if (!cv) return;
      const dpr = window.devicePixelRatio || 1, W = Math.round(w * dpr), H = Math.round(h * dpr);
      if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
      const g = cv.getContext("2d")!;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, w, h);
      g.textBaseline = "middle";
      draw(g);
    });
    return () => cancelAnimationFrame(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [w, h, ...deps]);
}

/** Some funds put dollars where the share count goes, so each "share" works out at exactly $1. Kept in the data, but not a price. */
export const isUnitPrice = (v: number, mid: number) => Math.abs(v - 1) < 1e-9 && mid > 3;
export function median(a: number[]): number {
  if (!a.length) return NaN;
  const s = [...a].sort((x, y) => x - y), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Year and month marks along a time axis. */
export function timeTicks(t0: number, t1: number, px: number): { t: number; label: string; year: boolean }[] {
  const months = (t1 - t0) / (30.4 * DAY), step = [1, 3, 6, 12].find((s) => (px / months) * s >= 46) ?? 12;
  const out: { t: number; label: string; year: boolean }[] = [];
  for (let y = new Date(t0).getUTCFullYear(); y <= new Date(t1).getUTCFullYear(); y++) for (let m = 0; m < 12; m += step) {
    const t = Date.UTC(y, m, 1);
    if (t < t0 || t > t1) continue;
    out.push({ t, year: m === 0, label: m ? new Date(t).toLocaleString("en-GB", { month: "short", timeZone: "UTC" }).toUpperCase() : String(y) });
  }
  return out;
}
export function niceTicks(lo: number, hi: number, n: number): number[] {
  const raw = (hi - lo) / n, p = 10 ** Math.floor(Math.log10(raw)), f = raw / p;
  const step = (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p, out: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(v);
  return out;
}
export function clip(g: CanvasRenderingContext2D, s: string, w: number): string {
  if (g.measureText(s).width <= w) return s;
  let n = Math.max(1, Math.floor((s.length * w) / g.measureText(s).width) - 1);
  while (n > 1 && g.measureText(s.slice(0, n) + "…").width > w) n--;
  return s.slice(0, n) + "…";
}
/** 1, 2, 5, 10, 20, 50 … between two values; only the powers of ten once there are many. */
export function logTicks(lo: number, hi: number): number[] {
  const steps = hi / lo > 2000 ? [1] : [1, 2, 5];
  const out: number[] = [];
  for (let e = Math.floor(Math.log10(lo)); 10 ** e <= hi; e++) for (const m of steps) { const v = m * 10 ** e; if (v >= lo && v <= hi) out.push(v); }
  return out;
}
