import { useEffect, useRef, useState } from "react";

/** The one number in a text, with what stands around it. A second number (a range, a date) means there is no single one to count. */
export function parts(s: string): { before: string; value: number; places: number; after: string; commas: boolean } | null {
  const m = s.match(/\d[\d,]*(?:\.\d+)?/g);
  if (!m || m.length !== 1) return null;
  const i = s.indexOf(m[0]), raw = m[0].replaceAll(",", "");
  return { before: s.slice(0, i), value: Number(raw), places: raw.split(".")[1]?.length ?? 0, after: s.slice(i + m[0].length), commas: m[0].includes(",") };
}

/** A figure that counts to its new value, and is tinted for a moment by the way it went. */
export function Roll({ v }: { v: string }) {
  const [shown, setShown] = useState(v), from = useRef(v), way = useRef(0);
  useEffect(() => {
    const a = parts(from.current), b = parts(v), last = from.current;
    from.current = v;
    if (last === v) return;
    if (!a || !b || a.before !== b.before || a.after !== b.after || a.value === b.value || matchMedia("(prefers-reduced-motion: reduce)").matches) { way.current = 0; setShown(v); return; }
    way.current = (b.value > a.value ? 1 : -1) * (/[−-]$/.test(b.before) ? -1 : 1);
    let id = 0, t0 = 0;
    const go = (t: number) => {
      t0 ||= t; const k = Math.min(1, (t - t0) / 320), x = a.value + (b.value - a.value) * (1 - (1 - k) ** 3);
      setShown(k < 1 ? b.before + x.toLocaleString("en-US", { minimumFractionDigits: b.places, maximumFractionDigits: b.places, useGrouping: b.commas }) + b.after : v);
      if (k < 1) id = requestAnimationFrame(go);
    };
    id = requestAnimationFrame(go);
    const end = setTimeout(() => setShown(v), 600);
    return () => { cancelAnimationFrame(id); clearTimeout(end); };
  }, [v]);
  return <b key={v} className={way.current > 0 ? "rose" : way.current < 0 ? "fell" : undefined}>{shown}</b>;
}
