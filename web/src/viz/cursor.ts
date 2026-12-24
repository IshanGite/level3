// One moment, shared by every chart on the desk: point at a day in one and the others show the same day.
import { useEffect, useId, useState } from "react";
type At = { t: number; from: string } | null;
let now: At = null, waiting = 0;
const heard = new Set<(a: At) => void>();
const tell = (a: At) => { now = a; waiting ||= requestAnimationFrame(() => { waiting = 0; heard.forEach((f) => f(now)); }); };
/** `point(t)` says where this chart is being read, `null` that it no longer is. The first value is where another chart is. */
export function useCursor(on: boolean): [number | null, (t: number | null) => void] {
  const id = useId(), [t, set] = useState<number | null>(null);
  useEffect(() => { if (!on) return; const f = (a: At) => set(a && a.from !== id ? a.t : null); heard.add(f); return () => { heard.delete(f); if (now?.from === id) tell(null); }; }, [on, id]);
  return [t, (x) => { if (on && (x !== null || now?.from === id)) tell(x === null ? null : { t: x, from: id }); }];
}

const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches || document.hidden;
/** Runs once from 0 to 1 when `ready` first turns true: charts draw themselves on. */
export function useGrow(ready: boolean, time = 700): number {
  const [v, set] = useState(0);
  useEffect(() => {
    if (!ready) return;
    if (still()) { set(1); return; }
    let id = 0, t0 = 0;
    const go = (t: number) => { t0 ||= t; const k = Math.min(1, (t - t0) / time); set(1 - (1 - k) ** 3); if (k < 1) id = requestAnimationFrame(go); };
    id = requestAnimationFrame(go);
    const end = setTimeout(() => set(1), time + 400);            // a tab in the background draws no frames
    return () => { cancelAnimationFrame(id); clearTimeout(end); };
  }, [ready, time]);
  return v;
}
